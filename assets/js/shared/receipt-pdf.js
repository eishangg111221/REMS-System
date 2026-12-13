
// Load official REMS logo
function loadReceiptLogo() {

    return new Promise((resolve, reject) => {

        const image = new Image();

        image.onload = () => resolve(image);

        image.onerror = () => reject(
            new Error('Could not load the REMS logo.')
        );

        image.src = 'assets/rems-logo.png';
    });
}

// Download receipt PDF
async function downloadReceiptPdf(title, details, filename) {

    try {

        const { jsPDF } = window.jspdf;

        const pdf = new jsPDF({
            unit: 'pt',
            format: 'a4'
        });

        const margin = 42;
        const lineHeight = 17;

        const pageWidth =
            pdf.internal.pageSize.getWidth();

        const pageHeight =
            pdf.internal.pageSize.getHeight();

        const contentWidth =
            pageWidth - margin * 2;

        const bottom = pageHeight - 65;

        // Theme
        const brown = [184, 75, 41];
        const cream = [255, 243, 232];
        const dark = [73, 51, 40];
        const border = [226, 212, 200];

        // Official logo
        const image = await loadReceiptLogo();

        const scale = Math.min(
            240 / image.naturalWidth,
            110 / image.naturalHeight
        );

        const logoWidth =
            image.naturalWidth * scale;

        const logoHeight =
            image.naturalHeight * scale;

        // Prepare logo
        const canvas = document.createElement('canvas');

        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;

        const ctx = canvas.getContext('2d');

        ctx.drawImage(image, 0, 0);

        const logo = canvas.toDataURL('image/png');

        let y;

        // Receipt header
        function drawHeader() {

            pdf.addImage(
                logo,
                'PNG',
                (pageWidth - logoWidth) / 2,
                25,
                logoWidth,
                logoHeight
            );

            y = 25 + logoHeight + 18;

            // Receipt title
            pdf.setFillColor(...brown);

            pdf.rect(
                margin,
                y,
                contentWidth,
                32,
                'F'
            );

            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(16);
            pdf.setTextColor(255, 255, 255);

            pdf.text(
                String(title).toUpperCase(),
                pageWidth / 2,
                y + 21,
                { align: 'center' }
            );

            y += 52;

            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(11);
            pdf.setTextColor(...dark);
        }

        // First page
        drawHeader();

        // Fix currency symbol
        const cleanDetails = String(details ?? '')
            .replaceAll('â‚±', 'PHP ')
            .replaceAll('₱', 'PHP ');

        // Wrap receipt details
        const lines = pdf.splitTextToSize(
            cleanDetails,
            contentWidth - 24
        );

        // Receipt details
        for (const line of lines) {

            if (y + lineHeight > bottom) {

                pdf.addPage();

                drawHeader();
            }

            const importantLine =
                /^(?:grand\s+total|order\s+total|total|amount\s+due|cash\s+received|payment|change)\b/i
                    .test(line.trim());

            if (importantLine) {

                pdf.setFillColor(...cream);

                pdf.rect(
                    margin,
                    y - 12,
                    contentWidth,
                    18,
                    'F'
                );

                pdf.setFont('helvetica', 'bold');
                pdf.setTextColor(...brown);

            } else {

                pdf.setFont('helvetica', 'normal');
                pdf.setTextColor(...dark);
            }

            pdf.text(
                line,
                margin + 12,
                y
            );

            y += lineHeight;
        }

        // Footer space
        if (y + 70 > bottom) {

            pdf.addPage();

            drawHeader();
        }

        y += 15;

        pdf.setDrawColor(...border);

        pdf.line(
            margin,
            y,
            pageWidth - margin,
            y
        );

        // Thank-you message
        if (/receipt/i.test(title + ' ' + filename)) {

            y += 25;

            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(12);
            pdf.setTextColor(...brown);

            pdf.text(
                'Thank you for choosing Rem\'s!',
                pageWidth / 2,
                y,
                { align: 'center' }
            );

            y += 18;

            pdf.setFont('helvetica', 'italic');
            pdf.setFontSize(10);
            pdf.setTextColor(...dark);

            pdf.text(
                'Quality goodies for your furbabies!',
                pageWidth / 2,
                y,
                { align: 'center' }
            );
        }

        // Page numbers
        const totalPages = pdf.getNumberOfPages();

        for (
            let page = 1;
            page <= totalPages;
            page++
        ) {

            pdf.setPage(page);

            pdf.setDrawColor(...border);

            pdf.line(
                margin,
                pageHeight - 42,
                pageWidth - margin,
                pageHeight - 42
            );

            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(9);
            pdf.setTextColor(...dark);

            pdf.text(
                'System-generated document - REMS',
                margin,
                pageHeight - 25
            );

            pdf.text(
                'Page ' + page + ' of ' + totalPages,
                pageWidth - margin,
                pageHeight - 25,
                { align: 'right' }
            );
        }

        // Save PDF
        pdf.save(filename);

    } catch (error) {

        console.error(error);

        alert(
            'Could not download PDF: ' +
            error.message
        );
    }
}
