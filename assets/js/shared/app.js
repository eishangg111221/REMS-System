/* Dashboard navigation, inventory forms, barcode generation and profile settings. */

const admin = document.querySelector('#admin');
const productDialog = document.querySelector('#product-dialog');
const productForm = document.querySelector('#product-form');
const rows = document.querySelector('#product-rows');
const category = document.querySelector('#category');
const search = document.querySelector('#search');
const filter = document.querySelector('#filter');
const itemDialog = document.querySelector('#inventory-item-dialog');
const itemForm = document.querySelector('#inventory-item-form');
const itemError = document.querySelector('#inventory-item-error');
const itemSave = document.querySelector('#save-inventory-item');
const inventoryMessage = document.querySelector('#inventory-message');
const inventoryPdfButton = document.querySelector('#download-inventory-pdf');
const unitSelect = productForm.elements.unit;
const sellingAmount = productForm.elements.price;

const productUnitGroups = new Map(
    [...unitSelect.querySelectorAll('optgroup')].map(group =>
        [group.label, [...group.children].map(option => option.value)]
    )
);

const unitGroupsByCategory = new Map([
    ['Pet Food', ['Weight']],
    ['Grooming', ['Volume', 'Count']],
    ['Accessories', ['Count']],
    ['Toys', ['Count']],
    ['Hygiene', ['Volume', 'Weight', 'Count']],
]);

const sampleProducts = JSON.parse(
    document.querySelector('#initial-products').textContent
);

const storageKey = 'rems-demo-products';
let products = sampleProducts.map(product => [...product]);

try {
    const saved = JSON.parse(localStorage.getItem(storageKey));

    if (Array.isArray(saved)) {
        products = saved;
    }
} catch {
    // Use sample products
}

let productIndex = -1;
let unitPriceBasis = null;
let page = 1;
let productPhoto = '';
let pendingPhoto = null;

const photoPreview = document.querySelector('#product-photo-preview');
const photoField = productForm.elements.photo;
const photoError = document.querySelector('#product-error');
const removePhoto = document.querySelector('#remove-product-photo');

let previousAdminPage = 'Dashboard';

const adminHistoryPages = [
    'Transaction History',
    'Audit Logs'
];

// Navigation
function showSection(name) {
    if (
        admin.dataset.role === 'admin' &&
        [
            'Point of Sale',
            'Booking',
            'Reservation',
            'Pets',
            'Grooming & Pet Hotel'
        ].includes(name)
    ) return;

    if (
        admin.dataset.role === 'staff' &&
        [
            'Reports',
            'User Management',
            ...adminHistoryPages
        ].includes(name)
    ) return;

    const currentPage = admin.dataset.page;

    if (
        name === 'Settings' &&
        currentPage &&
        currentPage !== 'Settings'
    ) {
        previousAdminPage = currentPage;
    }

    document.querySelector('#profile-settings').hidden =
        name !== 'Settings';

    document.querySelector('#dashboard').hidden =
        name !== 'Dashboard';

    document.querySelector('#inventory').hidden =
        name !== 'Inventory';

    document.querySelector('#operations').hidden = [
        'Dashboard',
        'Inventory',
        'Point of Sale',
        'Customers',
        'Settings',
        'Reservation',
        ...adminHistoryPages
    ].includes(name);

    const reservationPage =
        document.querySelector('#reservation-page');

    if (reservationPage) {
        reservationPage.hidden = name !== 'Reservation';
    }

    document.querySelectorAll('[data-admin-history]').forEach(section => {
        section.hidden = section.dataset.adminHistory !== name;
    });

    document.querySelector('#pos').hidden =
        name !== 'Point of Sale';

    document.querySelector('#customers-page').hidden =
        name !== 'Customers';

    const modules = {
        Inventory: ['inventory', '#inventory'],
        'Point of Sale': ['pos', '#pos'],
        Booking: ['booking', '#operations'],
        'Grooming & Pet Hotel': ['booking', '#operations']
    };

    const module = modules[name];

    const paused = module &&
        JSON.parse(admin.dataset.pausedModules).includes(module[0]);

    const maintenanceNotice =
        document.querySelector('#shop-maintenance-notice');

    maintenanceNotice.hidden = !paused;

    maintenanceNotice.textContent = paused
        ? name + ' is under maintenance. Please try again later.'
        : '';

    if (paused) {
        document.querySelector(module[1]).hidden = true;
    }

    admin.dataset.page = name;

    document.querySelectorAll('.sidebar [data-section]').forEach(button => {
        if (button.dataset.section === name) {
            button.setAttribute('aria-current', 'page');
        } else {
            button.removeAttribute('aria-current');
        }
    });

    if (name === 'Inventory') {
        renderProducts();
    }

    document.dispatchEvent(
        new CustomEvent('rems:section', { detail: name })
    );
}

// Close dialogs
document.querySelectorAll('dialog .close').forEach(button => {
    button.addEventListener('click', () => {
        button.closest('dialog').close();
    });
});

// Initialize
document.addEventListener('DOMContentLoaded', () => initializeShop());

document.querySelectorAll('[data-section]').forEach(button => {
    button.addEventListener('click', () => {
        if (button.closest('.low')) {
            filter.setAttribute('aria-pressed', 'true');
            category.value = '';
            search.value = '';
            page = 1;
        }

        showSection(button.dataset.section);
    });
});

// Table cell
function appendCell(row, value, className = '') {
    const cell = row.insertCell();

    cell.className = className;
    cell.textContent = value;

    return cell;
}

// Low stock
function isLowStock(product) {
    return product[3] > 0 &&
        product[3] <= (product[8]?.minimumStock ?? 5);
}

// Check duplicate product batch
function sameProductVariant(
    product,
    name,
    category,
    unit,
    expiryDate
) {
    return (
        product[0].trim().toLowerCase() ===
            name.trim().toLowerCase() &&

        product[1].trim().toLowerCase() ===
            category.trim().toLowerCase() &&

        (product[8]?.unit ?? '') === unit &&

        (product[8]?.expiryDate ?? '') === expiryDate
    );
}

// Product label
function productLabel(product) {
    return product[8]?.unit
        ? product[0] + ' · ' + product[8].unit
        : product[0];
}

// Product barcodes
function productBarcodes(product) {
    return [
        product[7],
        ...(product[8]?.itemBarcodes ?? [])
    ].filter(Boolean);
}

// Barcode check digit
function barcodeCheckDigit(body) {
    const sum = [...body].reduce(
        (total, digit, index) =>
            total + Number(digit) * (index % 2 === 0 ? 1 : 3),
        0
    );

    return String((10 - sum % 10) % 10);
}

// Validate barcode
function validItemBarcode(barcode) {
    return typeof barcode === 'string' &&
        /^\d{13}$/.test(barcode) &&
        barcode[12] === barcodeCheckDigit(barcode.slice(0, 12));
}

// Generate barcode
function generateItemBarcode() {
    const used = new Set(products.flatMap(productBarcodes));

    let barcode;

    do {
        const random = crypto.getRandomValues(
            new Uint32Array(2)
        );

        const body = '29' + [...random]
            .map(value =>
                String(value % 100000).padStart(5, '0')
            )
            .join('');

        barcode = body + barcodeCheckDigit(body);

    } while (used.has(barcode));

    return barcode;
}

// Draw barcode
function drawItemBarcode(canvas, barcode) {
    canvas.hidden = !barcode;

    if (!barcode) return;

    const digitPatterns = [
        '0001101',
        '0011001',
        '0010011',
        '0111101',
        '0100011',
        '0110001',
        '0101111',
        '0111011',
        '0110111',
        '0001011'
    ];

    const parity = [
        'LLLLLL',
        'LLGLGG',
        'LLGGLG',
        'LLGGGL',
        'LGLLGG',
        'LGGLLG',
        'LGGGLL',
        'LGLGLG',
        'LGLGGL',
        'LGGLGL'
    ][Number(barcode[0])];

    const flip = bits =>
        bits.replace(/[01]/g, bit =>
            bit === '1' ? '0' : '1'
        );

    const left = [...barcode.slice(1, 7)]
        .map((digit, index) => {
            const bits = digitPatterns[digit];

            return parity[index] === 'L'
                ? bits
                : [...flip(bits)].reverse().join('');
        }).join('');

    const right = [...barcode.slice(7)]
        .map(digit => flip(digitPatterns[digit]))
        .join('');

    const bars = '101' + left + '01010' + right + '101';

    const context = canvas.getContext('2d');

    context.fillStyle = '#fff';

    context.fillRect(
        0,
        0,
        canvas.width,
        canvas.height
    );

    context.fillStyle = '#000';

    for (const [index, bar] of [...bars].entries()) {
        if (bar === '1') {
            context.fillRect(
                24 + index * 2,
                4,
                2,
                canvas.height - 8
            );
        }
    }
}

// Validate expiry date
function validExpiryDate(date) {
    if (date === '') {
        return true;
    }

    if (
        typeof date !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date)
    ) {
        return false;
    }

    const value = new Date(date + 'T00:00:00Z');

    return Number.isFinite(value.getTime()) &&
        value.toISOString().slice(0, 10) === date;
}

// Check if expired ang product
function validProductExpiry(date, before, stock) {
    if (!validExpiryDate(date)) {
        return false;
    }

    // Optional expiry date
    if (date === '') {
        return true;
    }

    // Check Manila date
    if (date >= localDate()) {
        return true;
    }

    // Retain existing expired records
    if (
        before &&
        before[8]?.expiryDate === date &&
        Number(stock) <= Number(before[3])
    ) {
        return true;
    }

    return false;
}

// Measurement
const measurementInput =
    productForm.elements.measurementValue;

const measurementSelect =
    productForm.elements.measurementUnit;

const measurementGroups = {
    Weight: ['g', 'kg'],
    Volume: ['mL', 'L'],
    Count: ['Piece', 'Pair', 'Pack', 'Box', 'Set']
};

const measurementLabels = {
    g: 'Gram (g)',
    kg: 'Kilogram (kg)',
    mL: 'Milliliter (mL)',
    L: 'Liter (L)',
    Piece: 'Piece',
    Pair: 'Pair',
    Pack: 'Pack',
    Box: 'Box',
    Set: 'Set'
};

// Available units
function unitsForCategory(category) {
    const groups = unitGroupsByCategory.get(category)
        ?? Object.keys(measurementGroups);

    return groups.flatMap(
        group => measurementGroups[group]
    );
}

// Check measurement unit
function isMeasuredUnit(unit) {
    return ['g', 'kg', 'mL', 'L'].includes(unit);
}

// Validate combined unit
function validProductUnit(category, unit) {
    if (
        typeof unit !== 'string' ||
        unit.length > 24
    ) {
        return false;
    }

    const allowed = unitsForCategory(category);

    if (measurementGroups.Count.includes(unit)) {
        return allowed.includes(unit);
    }

    const match =
        /^(\d+(?:\.\d+)?) (g|kg|mL|L)$/.exec(unit);

    return Boolean(
        match &&
        allowed.includes(match[2]) &&
        unitMeasurement(unit)
    );
}

// Combine measurement and unit
function syncMeasurementUnit() {
    const unit = measurementSelect.value;
    const measured = isMeasuredUnit(unit);

    measurementInput.required = measured;
    measurementInput.disabled = !measured;

    measurementInput.setCustomValidity('');

    let combined = '';

    if (measured) {
        const largeUnit =
            unit === 'kg' || unit === 'L';

        measurementInput.min =
            largeUnit ? '0.001' : '1';

        measurementInput.step =
            largeUnit ? '0.001' : '1';

        const amount = Number(measurementInput.value);

        if (
            measurementInput.value !== '' &&
            amount > 0
        ) {
            combined = amount + ' ' + unit;
        }

        if (
            measurementInput.value !== '' &&
            !validProductUnit(
                productForm.elements.category.value,
                combined
            )
        ) {
            measurementInput.setCustomValidity(
                'Enter a valid positive measurement.'
            );

            combined = '';
        }

    } else if (measurementGroups.Count.includes(unit)) {
        measurementInput.value = '1';
        combined = unit;

    } else {
        measurementInput.value = '';
    }

    // Retain database format
    unitSelect.replaceChildren(
        new Option(
            combined || 'Choose a unit',
            combined
        )
    );

    unitSelect.value = combined;
}

// Update product units
function updateProductUnits(selectedUnit, readOnly = false) {
    const allowed = unitsForCategory(
        productForm.elements.category.value
    );

    measurementSelect.replaceChildren(
        new Option('Choose a unit', ''),
        ...allowed.map(unit =>
            new Option(measurementLabels[unit], unit)
        )
    );

    measurementInput.value = '';
    measurementSelect.value = '';

    measurementSelect.disabled = false;
    unitSelect.disabled = false;

    // Load saved measurement
    if (selectedUnit) {
        const match =
            /^(\d+(?:\.\d+)?) (g|kg|mL|L)$/
                .exec(selectedUnit);

        if (match && allowed.includes(match[2])) {
            measurementInput.value = match[1];
            measurementSelect.value = match[2];

        } else if (allowed.includes(selectedUnit)) {
            measurementSelect.value = selectedUnit;
        }
    }

    syncMeasurementUnit();

    // Show older saved units
    if (readOnly && selectedUnit && !unitSelect.value) {
        measurementSelect.add(
            new Option(selectedUnit, selectedUnit)
        );

        measurementSelect.value = selectedUnit;

        unitSelect.replaceChildren(
            new Option(selectedUnit, selectedUnit)
        );

        measurementInput.setCustomValidity('');
    }

    // Disable fields in View mode
    if (readOnly) {
        measurementInput.disabled = true;
        measurementSelect.disabled = true;
        unitSelect.disabled = true;
    }
}

// Convert measurement
function unitMeasurement(unit) {
    const match =
        /^(\d+(?:\.\d+)?) (mL|L|g|kg)$/.exec(unit);

    if (!match) return null;

    const [, amount, symbol] = match;

    const kind = symbol === 'L' || symbol === 'mL'
        ? 'volume'
        : 'weight';

    const digits = symbol === 'L' || symbol === 'kg'
        ? 3
        : 0;

    const [whole, fraction = ''] = amount.split('.');

    if (/[1-9]/.test(fraction.slice(digits))) {
        return null;
    }

    const quantity =
        BigInt(whole) * BigInt(10 ** digits) +
        BigInt(
            fraction
                .slice(0, digits)
                .padEnd(digits, '0') || '0'
        );

    if (
        quantity <= 0n ||
        quantity > BigInt(Number.MAX_SAFE_INTEGER)
    ) {
        return null;
    }

    return {
        kind,
        quantity: Number(quantity)
    };
}

// Calculate price
function priceForUnit(basis, unit) {
    if (
        !basis ||
        !Number.isSafeInteger(basis.cents) ||
        basis.cents < 0
    ) {
        return null;
    }

    if (unit === basis.unit) {
        return basis.cents;
    }

    const original = unitMeasurement(basis.unit);
    const target = unitMeasurement(unit);

    if (
        !original ||
        !target ||
        original.kind !== target.kind
    ) {
        return null;
    }

    const divisor = BigInt(original.quantity);

    const rounded = (
        BigInt(basis.cents) *
        BigInt(target.quantity) +
        divisor / 2n
    ) / divisor;

    return rounded <= BigInt(Number.MAX_SAFE_INTEGER)
        ? Number(rounded)
        : null;
}

// Pricing basis
function enteredUnitPrice(unit, amount) {
    return unit && validMoney(amount)
        ? {
            unit,
            cents: Math.round(Number(amount) * 100)
        }
        : null;
}

// Update selling price
function updatePriceForSelectedUnit() {
    const unit = unitSelect.value;

    if (!unit) return;

    if (!unitPriceBasis) {
        unitPriceBasis = enteredUnitPrice(
            unit,
            sellingAmount.value
        );

        return;
    }

    const amount = priceForUnit(
        unitPriceBasis,
        unit
    );

    sellingAmount.value = amount === null
        ? ''
        : (amount / 100).toFixed(2);
}

// Category change
productForm.elements.category.addEventListener('change', () => {
    updateProductUnits(unitSelect.value);
    updatePriceForSelectedUnit();
});

// Measurement change
measurementInput.addEventListener('input', () => {
    syncMeasurementUnit();
});

measurementInput.addEventListener('change', () => {
    syncMeasurementUnit();
    updatePriceForSelectedUnit();
});

// Unit change
measurementSelect.addEventListener('change', () => {
    if (
        measurementInput.disabled &&
        isMeasuredUnit(measurementSelect.value)
    ) {
        measurementInput.value = '';
    }

    syncMeasurementUnit();
    updatePriceForSelectedUnit();
});

// Selling price change
sellingAmount.addEventListener('input', () => {
    unitPriceBasis = enteredUnitPrice(
        unitSelect.value,
        sellingAmount.value
    );
});

// Inventory filtering
function matchingInventoryProducts() {
    const query = search.value.trim().toLowerCase();

    const lowOnly =
        filter.getAttribute('aria-pressed') === 'true';

    return products
        .map((product, index) => ({ product, index }))
        .filter(({ product }) =>
            productLabel(product)
                .toLowerCase()
                .includes(query) &&

            (!category.value ||
                product[1] === category.value) &&

            (!lowOnly || isLowStock(product))
        );
}

// Stock status
function inventoryStockStatus(product) {
    return product[3] === 0
        ? 'out'
        : isLowStock(product)
            ? 'low'
            : 'in';
}

const stockStatusLabels = {
    out: 'Out of Stock',
    low: 'Low Stock',
    in: 'In Stock'
};

// Render inventory
function renderProducts() {
    const matching = matchingInventoryProducts();

    if (inventoryPdfButton) {
        inventoryPdfButton.disabled =
            !matching.length || shopRevision === null;
    }

    const pageCount = Math.max(
        1,
        Math.ceil(matching.length / 5)
    );

    page = Math.min(page, pageCount);

    const start = (page - 1) * 5;

    rows.replaceChildren();

    matching.slice(start, start + 5)
        .forEach(({ product, index }) => {
            const [, group, price, stock, icon] = product;

            const row = rows.insertRow();

            const nameCell = appendCell(row, '');

            const item = document.createElement('div');

            item.className = 'product-name';

            const thumbnail =
                document.createElement('span');

            thumbnail.className = 'product-image';
            thumbnail.textContent = icon;

            thumbnail.setAttribute(
                'aria-hidden',
                'true'
            );

            showRecordPhoto(
                thumbnail,
                product[5],
                icon
            );

            const productText =
                document.createElement('span');

            const brand =
                product[8]?.brand ?? '';

            const productName =
                product[8]?.productName ?? product[0];

            const unit =
                product[8]?.unit ?? '';

            // Bold brand
            if (brand) {
                const brandText =
                    document.createElement('strong');

                brandText.textContent = brand;
                brandText.style.fontWeight = '700';

                productText.append(brandText, ' ');
            }

            // Normal product name
            productText.append(productName);

            // Measurement
            if (unit) {
                productText.append(' · ' + unit);
            }

            // Expiration date display
            const expiry =
                product[8]?.expiryDate ?? '';

            if (expiry && validExpiryDate(expiry)) {
                const expiryText =
                    document.createElement('small');

                const expired = expiry < localDate();

                const formattedDate = new Date(
                    expiry + 'T00:00:00+08:00'
                ).toLocaleDateString('en-US', {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                    timeZone: 'Asia/Manila'
                });

                expiryText.textContent = expired
                    ? 'Expired: ' + formattedDate
                    : 'Expiry: ' + formattedDate;

                expiryText.style.cssText = `
                    display: block;
                    font-size: 11px;
                    font-weight: 500;
                    margin-top: 4px;
                    color: ${expired ? '#dc2626' : '#827166'};
                `;

                productText.append(expiryText);
            }

            item.append(thumbnail, productText);

            nameCell.append(item);

            appendCell(row, group);

            appendCell(
                row,
                '₱' + Number(price).toFixed(2)
            );

            const status = inventoryStockStatus(product);

            // Stock per batch
const stockCell = appendCell(
    row,
    stock,
    'stock-' + status
);

// Find matching product batches
const matchingBatches = products.filter(entry =>
    entry[0].trim().toLowerCase() ===
        product[0].trim().toLowerCase() &&

    entry[1].trim().toLowerCase() ===
        product[1].trim().toLowerCase() &&

    (entry[8]?.unit ?? '') ===
        (product[8]?.unit ?? '')
);

// Calculate combined stock
const totalStock = matchingBatches.reduce(
    (total, entry) => total + Number(entry[3]),
    0
);

// Display combined stock
if (matchingBatches.length > 1) {

    const totalText = document.createElement('small');

    totalText.textContent = 'Total: ' + totalStock;

    totalText.style.cssText = `
        display: block;
        font-size: 11px;
        font-weight: 500;
        color: #827166;
        margin-top: 5px;
        white-space: nowrap;
    `;

    stockCell.append(totalText);
}

            const badge =
                document.createElement('span');

            badge.className =
                'status ' + status + '-stock';

            badge.textContent =
                '● ' + stockStatusLabels[status];

            appendCell(row, '').append(badge);

            const actions = appendCell(row, '');

            for (
                const [label, mode] of isStaff
                    ? [['◉ View', 'view']]
                    : [
                        ['◉ View', 'view'],
                        ['Edit', 'edit']
                    ]
            ) {
                const button =
                    document.createElement('button');

                button.className = mode === 'edit'
                    ? 'row-action row-action-edit'
                    : 'row-action';

                button.textContent = label;

                button.addEventListener('click', () => {
                    openProduct(mode, index);
                });

                actions.append(button);
            }

            if (!isStaff) {
                const remove = retailButton(
                    'Delete',
                    () => deleteProduct(product, remove),
                    'row-action row-action-delete'
                );

                remove.setAttribute(
                    'aria-label',
                    'Delete ' + productLabel(product)
                );

                actions.append(remove);
            }
        });

    if (matching.length === 0) {
        appendCell(
            rows.insertRow(),
            'No products found.'
        ).colSpan = 6;
    }

    document.querySelector('#product-count').textContent =
        matching.length

            ? 'Showing ' +
                (start + 1) +
                '–' +
                Math.min(start + 5, matching.length) +
                ' of ' +
                matching.length +
                ' products'

            : 'Showing 0 products';

    const pagination =
        document.querySelector('#pagination');

    pagination.replaceChildren();

    for (const [label, target] of [
        ['‹', page - 1],
        [page, page],
        ['›', page + 1]
    ]) {
        const button =
            document.createElement('button');

        button.textContent = label;

        button.disabled =
            target < 1 || target > pageCount;

        if (target === page) {
            button.setAttribute(
                'aria-current',
                'page'
            );
        }

        button.addEventListener('click', () => {
            page = target;
            renderProducts();
        });

        pagination.append(button);
    }
}

// Inventory PDF
async function downloadInventoryPdf(inventory, date) {

    const pdf = new window.jspdf.jsPDF({
        unit: 'pt',
        format: 'a4'
    });

    const margin = 40;

    const pageWidth =
        pdf.internal.pageSize.getWidth();

    const columns = [
        'Product',
        'Category',
        'Selling Price',
        'Stock',
        'Status'
    ];

    const widths = [
        205,
        95,
        90,
        45,
        80
    ];

    const tableWidth = widths.reduce(
        (total, width) => total + width,
        0
    );

    const pageBottom =
        pdf.internal.pageSize.getHeight() - margin;

    const lineHeight = 13;

    let y;

    // Official logo
    const reportLogo = await getRemsReportLogo();

    const logoSize = fitRemsReportLogo(
        reportLogo,
        220,
        90
    );

    const generatedBy =
        admin.dataset.username || 'Admin';

    const generatedAt =
        new Intl.DateTimeFormat('en-PH', {
            dateStyle: 'long',
            timeStyle: 'medium',
            timeZone: 'Asia/Manila'
        }).format(new Date());

    // Report header
    const drawHeader = () => {

        pdf.addImage(
            reportLogo.dataUrl,
            'PNG',
            (pageWidth - logoSize.width) / 2,
            25,
            logoSize.width,
            logoSize.height
        );

        y = 25 + logoSize.height + 20;

        // Report title
        pdf.setFillColor(184, 75, 41);

        pdf.rect(
            margin,
            y,
            tableWidth,
            30,
            'F'
        );

        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(16);
        pdf.setTextColor(255, 255, 255);

        pdf.text(
            'INVENTORY REPORT',
            pageWidth / 2,
            y + 20,
            { align: 'center' }
        );

        y += 47;

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(10);
        pdf.setTextColor(73, 51, 40);

        pdf.text(
            'Report Date: ' + formatDay(date),
            margin,
            y
        );

        y += 16;

        pdf.text(
            'Total Product Records: ' + inventory.length,
            margin,
            y
        );

        y += 12;

        // Table header
        pdf.setFillColor(184, 75, 41);

        pdf.rect(
            margin,
            y,
            tableWidth,
            24,
            'F'
        );

        pdf.setFont('helvetica', 'bold');
        pdf.setTextColor(255, 255, 255);

        let x = margin;

        columns.forEach((label, index) => {

            pdf.text(
                label,
                x + 7,
                y + 16
            );

            x += widths[index];
        });

        pdf.setFont('helvetica', 'normal');
        pdf.setTextColor(73, 51, 40);

        y += 24;
    };

    drawHeader();

    // Inventory records
    inventory.forEach((product, index) => {

        const expiryDate =
            product[8]?.expiryDate ?? '';

        const productName =
            productLabel(product) +
            (expiryDate
                ? '\nExpiry: ' + formatDay(expiryDate)
                : '');

        const values = [
            productName,
            product[1],
            'PHP ' + Number(product[2]).toFixed(2),
            String(product[3]),
            stockStatusLabels[
                inventoryStockStatus(product)
            ]
        ];

        const lines = values.map(
            (value, column) =>
                pdf.splitTextToSize(
                    value,
                    widths[column] - 14
                )
        );

        const lineCount = Math.max(
            ...lines.map(cell => cell.length)
        );

        let offset = 0;

        while (offset < lineCount) {

            const remaining = Math.floor(
                (pageBottom - y - 10) /
                lineHeight
            );

            if (remaining < 1) {

                pdf.addPage();

                drawHeader();

                continue;
            }

            const count = Math.min(
                lineCount - offset,
                remaining
            );

            const height =
                count * lineHeight + 10;

            // Row colors
            pdf.setFillColor(
                ...(index % 2 === 0
                    ? [255, 243, 232]
                    : [255, 255, 255])
            );

            pdf.rect(
                margin,
                y,
                tableWidth,
                height,
                'F'
            );

            let x = margin;

            lines.forEach((cell, column) => {

                cell.slice(
                    offset,
                    offset + count
                ).forEach((line, row) => {

                    pdf.text(
                        line,
                        x + 7,
                        y + 14 + row * lineHeight
                    );
                });

                x += widths[column];
            });

            pdf.setDrawColor(226, 212, 200);

            pdf.line(
                margin,
                y + height,
                margin + tableWidth,
                y + height
            );

            y += height;

            offset += count;
        }
    });

    // Total stock
    const totalStock = inventory.reduce(
        (total, product) =>
            total + Number(product[3]),
        0
    );

    // Footer space
    if (y + 100 > pageBottom) {

        pdf.addPage();

        drawHeader();
    }

    y += 15;

    pdf.setFillColor(184, 75, 41);

    pdf.rect(
        margin,
        y,
        tableWidth,
        28,
        'F'
    );

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12);
    pdf.setTextColor(255, 255, 255);

    pdf.text(
        'TOTAL STOCK',
        margin + 8,
        y + 18
    );

    pdf.text(
        String(totalStock),
        margin + tableWidth - 8,
        y + 18,
        { align: 'right' }
    );

    y += 48;

    // Generated by
    pdf.setFont('helvetica', 'italic');
    pdf.setFontSize(10);
    pdf.setTextColor(73, 51, 40);

    pdf.text(
        'Generated by: ' + generatedBy,
        margin,
        y
    );

    y += 15;

    pdf.text(
        'Date and time generated: ' + generatedAt,
        margin,
        y
    );

    y += 15;

    pdf.text(
        'Time zone: Asia/Manila',
        margin,
        y
    );

    // Page numbers
    const totalPages = pdf.getNumberOfPages();

    for (
        let page = 1;
        page <= totalPages;
        page++
    ) {

        pdf.setPage(page);

        const pageHeight =
            pdf.internal.pageSize.getHeight();

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(9);
        pdf.setTextColor(73, 51, 40);
        pdf.setDrawColor(226, 212, 200);

        pdf.line(
            margin,
            pageHeight - 30,
            margin + tableWidth,
            pageHeight - 30
        );

        pdf.text(
            'System-generated report - REMS',
            margin,
            pageHeight - 17
        );

        pdf.text(
            'Page ' + page + ' of ' + totalPages,
            margin + tableWidth,
            pageHeight - 17,
            { align: 'right' }
        );
    }

    // Download PDF
    pdf.save(
        'rems-inventory-' + date + '.pdf'
    );
}

// Download inventory
inventoryPdfButton?.addEventListener(
    'click',
    async () => {

        const matching =
            matchingInventoryProducts();

        if (!matching.length) return;

        inventoryPdfButton.disabled = true;

        inventoryMessage.textContent =
            'Generating inventory report...';

        try {

            await downloadInventoryPdf(
                matching.map(({ product }) => product),
                localDate()
            );

            inventoryMessage.textContent =
                'Inventory PDF downloaded successfully.';

        } catch (error) {

            console.error(error);

            inventoryMessage.textContent =
                'Could not export PDF: ' +
                error.message;

        } finally {

            renderProducts();
        }
    }
);

// Reset page
function resetPage() {
    page = 1;
    renderProducts();
}

// Delete product
async function deleteProduct(product, button) {
    const name = productLabel(product);

    if (
        !window.confirm(
            'Delete ' + name + ' from inventory?'
        )
    ) return;

    if (!products.includes(product)) {
        renderProducts();

        inventoryMessage.textContent =
            'The product list changed. Select the product again.';

        return;
    }

    button.disabled = true;

    inventoryMessage.textContent = '';

    try {
        await storeShop(
            products.filter(entry => entry !== product),
            records
        );

        renderProducts();

        refreshDashboard();

        inventoryMessage.textContent =
            'Deleted ' + name + '.';

    } catch (error) {
        inventoryMessage.textContent =
            error.message;

        button.disabled = false;
    }
}

search.addEventListener('input', resetPage);

category.addEventListener('change', resetPage);

filter.addEventListener('click', () => {
    filter.setAttribute(
        'aria-pressed',
        filter.getAttribute('aria-pressed') !== 'true'
    );

    resetPage();
});

// Add, Edit and View Product
function openProduct(mode, index = -1) {
    if (isStaff && mode !== 'view') return;

    productIndex = index;

    const product = products[index];

    const specs = product?.[8];

    const readOnly = mode === 'view';

    productForm.reset();

    pendingPhoto = null;

    photoError.textContent = '';

    productPhoto = product?.[5] ?? '';

    document.querySelector('#product-photo-field').hidden =
        readOnly;

    updatePhotoPreview(readOnly);

    document.querySelector('#product-title').textContent = {
        add: 'Add Product',
        edit: 'Edit Product',
        view: 'Product Details'
    }[mode];

    const fields = {
        brand: specs?.brand ?? '',
        product: specs?.productName ?? product?.[0],
        category: product?.[1],
        retailAmount: specs?.retailAmount,
        price: product?.[2],
        stock: product?.[3],
        minimumStock: specs?.minimumStock,
        expiryDate: specs?.expiryDate,
    };

    for (const [key, value] of Object.entries(fields)) {
        const field = productForm.elements[key];

        field.disabled = readOnly;

        if (value !== undefined) {
            field.value = value;
        }
    }

    updateProductUnits(
        specs?.unit,
        readOnly
    );

    unitPriceBasis = specs?.pricingBasis ??
        enteredUnitPrice(
            specs?.unit,
            product?.[2]
        );

    const submit =
        productForm.querySelector(
            'button:not([type="button"])'
        );

    submit.hidden = readOnly;

    submit.textContent = 'Save Product';

    productDialog.showModal();
}

// Photo preview
function updatePhotoPreview(readOnly = false) {
    photoPreview.hidden = !productPhoto;

    removePhoto.hidden = readOnly || !productPhoto;

    if (productPhoto) {
        photoPreview.src = productPhoto;

    } else {
        photoPreview.removeAttribute('src');
    }
}

// Validate price
function validMoney(value) {
    const text = String(value ?? '');

    return /^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(text) &&

        Number.isSafeInteger(
            Math.round(Number(text) * 100)
        );
}

// Display product photo
function showRecordPhoto(frame, photo, fallback) {
    frame.textContent = fallback;

    if (!photo) return;

    const image =
        document.createElement('img');

    image.alt = '';

    image.addEventListener('error', () => {
        frame.textContent = fallback;
    });

    image.src = photo;

    frame.replaceChildren(image);
}

// Upload photo
photoField.addEventListener('change', async () => {
    const file = photoField.files[0];

    if (!file) return;

    photoError.textContent = '';

    const loading = prepareRecordPhoto(file);

    pendingPhoto = loading;

    try {
        const picture = await loading;

        if (pendingPhoto !== loading) return;

        productPhoto = picture;

        updatePhotoPreview();

    } catch (error) {
        if (pendingPhoto !== loading) return;

        photoField.value = '';

        photoError.textContent =
            error instanceof DOMException
                ? 'This picture could not be opened.'
                : error.message;

    } finally {
        if (pendingPhoto === loading) {
            pendingPhoto = null;
        }
    }
});

// Remove photo
removePhoto.addEventListener('click', () => {
    pendingPhoto = null;

    productPhoto = '';

    photoField.value = '';

    photoError.textContent = '';

    updatePhotoPreview();
});

// Add Product button
document.querySelector('#add-product')
    .addEventListener('click', () => {
        openProduct('add');
    });

// Save Product
productForm.addEventListener('submit', async event => {
    event.preventDefault();

    if (isStaff) return;

    if (pendingPhoto) {
        photoError.textContent =
            'Wait for the picture preview before saving.';

        return;
    }

    const data = new FormData(productForm);

    const brand =
        String(data.get('brand') ?? '').trim();

    const productName =
        String(data.get('product') ?? '').trim();

    // Validate product name
    if (!productName) {
        photoError.textContent =
            'Enter a product name.';

        productForm.elements.product.focus();

        return;
    }

    // Validate brand
    if (brand.length > 100) {
        photoError.textContent =
            'Brand name is too long.';

        return;
    }

    // Combine brand and product name
    const name = [brand, productName]
        .filter(Boolean)
        .join(' ');

    const before = products[productIndex];

    const group = data.get('category');

    const price = data.get('price');

    const stock = data.get('stock');

    const retailAmount = data.get('retailAmount');

    const minimumStock = data.get('minimumStock');

    const unit = data.get('unit');

    const expiryDate = data.get('expiryDate');

    // Prevent expired products
    if (!validProductExpiry(expiryDate, before, stock)) {
        photoError.textContent =
            'Please select a valid expiration date.';

        const notice = document.createElement('dialog');

        notice.setAttribute(
            'aria-labelledby',
            'expiry-notice-title'
        );

        notice.style.cssText = `
            width: 380px;
            max-width: calc(100% - 32px);
            padding: 30px;
            border: 1px solid #eadbd1;
            border-radius: 18px;
            background: #fffaf5;
            color: #382418;
            text-align: center;
            box-shadow: 0 15px 45px rgba(0, 0, 0, 0.22);
            box-sizing: border-box;
            font-family: inherit;
        `;

        notice.innerHTML = `
            <div style="
                width: 72px;
                height: 72px;
                margin: 0 auto 20px;
                border-radius: 50%;
                background: #f9e0d5;
                color: #b84b29;
                display: flex;
                align-items: center;
                justify-content: center;
            ">
                <svg width="36" height="36"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.8"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true">

                    <path d="M10.3 3.9L2.5 18
                        A2 2 0 0 0 4.2 21H19.8
                        A2 2 0 0 0 21.5 18L13.7 3.9
                        A2 2 0 0 0 10.3 3.9Z"/>

                    <path d="M12 9V13"/>
                    <circle cx="12" cy="17" r="0.6"/>
                </svg>
            </div>

            <h2 id="expiry-notice-title" style="
                font-size: 24px;
                font-weight: 700;
                margin: 0 0 12px;
                color: #382418;
            ">
                Expired Product
            </h2>

            <p style="
                font-size: 15px;
                color: #796659;
                line-height: 1.6;
                margin: 0 0 12px;
            ">
                This product cannot be saved because
                its expiration date is not allowed.
            </p>

            <p style="
                font-size: 13px;
                color: #796659;
                line-height: 1.6;
                margin: 0 0 24px;
            ">
                Please select a valid expiration date
                to continue.
            </p>

            <button type="button" style="
                width: 100%;
                padding: 13px 16px;
                border: none;
                border-radius: 9px;
                background: #b84b29;
                color: white;
                font-size: 14px;
                font-weight: 600;
                cursor: pointer;
            ">
                Change Expiration Date
            </button>
        `;

        document.body.appendChild(notice);

        const closeButton =
            notice.querySelector('button');

        closeButton.addEventListener('click', () => {
            notice.close();
        });

        notice.addEventListener('close', () => {
            notice.remove();

            productForm.elements.expiryDate.focus();

        }, { once: true });

        notice.showModal();

        closeButton.focus();

        return;
    }

    // Validate product details
    if (
        !Array.from(
            productForm.elements.category.options
        ).some(option => option.value === group) ||

        !validMoney(price) ||

        !validMoney(retailAmount) ||

        ![stock, minimumStock].every(value =>
            /^\d+$/.test(value) &&
            Number.isSafeInteger(Number(value))
        ) ||

        !validProductUnit(group, unit) ||

        !validExpiryDate(expiryDate)
    ) {
        photoError.textContent =
            'Check the category, amounts, stock quantities, unit, and expiry date.';

        return;
    }

    // Prevent duplicate batches
    if (
        products.some((entry, index) =>
            index !== productIndex &&

            sameProductVariant(
                entry,
                name,
                group,
                unit,
                expiryDate
            )
        )
    ) {
        photoError.textContent =
            'This product already has the same unit and expiration date. Edit the existing batch instead.';

        return;
    }

    const enteredPrice =
        enteredUnitPrice(unit, price);

    const pricingBasis =
        priceForUnit(unitPriceBasis, unit) === enteredPrice.cents
            ? unitPriceBasis
            : enteredPrice;

    // Product details
    const specs = {
        ...before?.[8],
        brand: brand,
        productName: productName,
        retailAmount: Number(retailAmount),
        minimumStock: Number(minimumStock),
        unit,
        expiryDate,
        pricingBasis
    };

    const product = [
        name,
        group,
        Number(price),
        Number(stock),
        before?.[4] ?? '📦',
        productPhoto,
        before?.[6] ?? newRetailId(),
        before?.[7] ?? '',
        specs
    ];

    const next = [...products];

    if (productIndex === -1) {
        next.unshift(product);

    } else {
        next[productIndex] = product;
    }

    try {
        await storeShop(
            next,
            records
        );

    } catch (error) {
        photoError.textContent =
            error.message;

        return;
    }

    productDialog.close();

    refreshDashboard();

    resetPage();
});

// Check expired batch
function isExpiredStockBatch(product) {

    const expiryDate = product[8]?.expiryDate ?? '';

    return expiryDate !== '' &&
        (!validExpiryDate(expiryDate) ||
        expiryDate < localDate());
}

// Add Stock
let addingStock = false;

// Display selected product
function updateStockDetails() {

    const product = products.find(entry =>
        entry[6] === itemForm.elements.productId.value
    );

    const quantity = Number(
        itemForm.elements.quantity.value
    );

    const currentStock = product
        ? Number(product[3])
        : 0;

    const updatedStock = currentStock + quantity;

    itemForm.elements.measurement.value =
        product ? product[8]?.unit ?? '' : '';

    itemForm.elements.expiryDate.value =
        product
            ? product[8]?.expiryDate || 'No expiry date'
            : '';

    itemForm.elements.sellingPrice.value =
        product ? pesos(product[2]) : '';

    itemForm.elements.currentStock.value =
        product ? currentStock : '';

    // Validate quantity
    const validQuantity =
        Number.isSafeInteger(quantity) &&
        quantity > 0 &&
        Number.isSafeInteger(updatedStock);

    itemForm.elements.updatedStock.value =
        product && validQuantity
            ? updatedStock
            : product ? currentStock : '';

    const expired = product
        ? isExpiredStockBatch(product)
        : false;

    itemSave.disabled =
        addingStock ||
        !product ||
        expired ||
        !validQuantity;

    itemError.textContent = expired
        ? 'Cannot add stock to an expired batch.'
        : '';
}

// Product selection
itemForm.elements.productId.addEventListener(
    'change',
    updateStockDetails
);

// Quantity change
itemForm.elements.quantity.addEventListener(
    'input',
    updateStockDetails
);

// Open Add Stock
document.querySelector('#add-item')
    .addEventListener('click', () => {

        if (isStaff || addingStock) return;

        itemForm.reset();

        itemForm.elements.productId.replaceChildren(

            new Option('Choose a product', ''),

            ...products.map(product => {

                const expiryDate =
                    product[8]?.expiryDate ?? '';

                const expired =
                    isExpiredStockBatch(product);

                const label =
                    productLabel(product) +
                    ' · ' +
                    product[1] +
                    (expiryDate
                        ? ' · Expiry: ' + expiryDate
                        : ' · No expiry date') +
                    (expired ? ' (Expired)' : '');

                const option = new Option(
                    label,
                    product[6]
                );

                option.disabled = expired;

                return option;
            })
        );

        updateStockDetails();

        if (!products.length) {

            itemError.textContent =
                'Add a product first.';
        }

        itemDialog.showModal();
    });

// Save additional stock
itemForm.addEventListener('submit', async event => {

    event.preventDefault();

    if (isStaff || addingStock) return;

    const index = products.findIndex(entry =>
        entry[6] === itemForm.elements.productId.value
    );

    const before = products[index];

    const quantity = Number(
        itemForm.elements.quantity.value
    );

    // Check product
    if (!before) {

        itemError.textContent =
            'Please select a product.';

        return;
    }

    // Check expiration date
    if (isExpiredStockBatch(before)) {

        itemError.textContent =
            'Cannot add stock to an expired batch.';

        return;
    }

    // Validate quantity
    if (
        !Number.isSafeInteger(quantity) ||
        quantity <= 0
    ) {

        itemError.textContent =
            'Enter a valid additional quantity.';

        return;
    }

    const newStock =
        Number(before[3]) + quantity;

    if (!Number.isSafeInteger(newStock)) {

        itemError.textContent =
            'Invalid stock quantity.';

        return;
    }

    // Update selected batch
    const updated = [...before];

    updated[3] = newStock;

    const next = [...products];

    next[index] = updated;

    addingStock = true;

    itemSave.disabled = true;

    itemForm.elements.productId.disabled = true;

    itemForm.elements.quantity.disabled = true;

    itemError.textContent = '';

    try {

        await storeShop(next, records);

    } catch (error) {

        itemError.textContent = error.message;

        return;

    } finally {

        addingStock = false;

        itemForm.elements.productId.disabled = false;

        itemForm.elements.quantity.disabled = false;

        itemSave.disabled = false;
    }

    itemDialog.close();

    // Refresh inventory
    refreshDashboard();

    resetPage();

    inventoryMessage.textContent =
        'Successfully added ' +
        quantity +
        ' stock to ' +
        productLabel(before) +
        '. Updated stock: ' +
        newStock +
        '.';
});

// Profile settings
const profileMenu =
    document.querySelector('#profile-menu');

const profileTrigger =
    profileMenu.querySelector('summary');

const settingsPage =
    document.querySelector('#profile-settings');

const quickTheme =
    document.querySelector('#quick-theme');

const appearanceChoices =
    settingsPage.querySelectorAll(
        'input[name="appearance"]'
    );

const deviceTheme =
    window.matchMedia(
        '(prefers-color-scheme: dark)'
    );

const themeStorageKey =
    'rems-appearance';

let appearance = 'light';

try {
    const savedTheme =
        localStorage.getItem(themeStorageKey);

    if (
        ['light', 'dark', 'system'].includes(savedTheme)
    ) {
        appearance = savedTheme;
    }

} catch {
    // Use default theme
}

// Apply appearance
function applyAppearance() {
    const dark =
        appearance === 'dark' ||

        (
            appearance === 'system' &&
            deviceTheme.matches
        );

    document.documentElement.dataset.theme =
        dark ? 'dark' : 'light';

    quickTheme.setAttribute(
        'aria-checked',
        String(dark)
    );

    document.querySelector('#quick-theme-label').textContent =
        dark
            ? 'Switch to light mode'
            : 'Switch to dark mode';

    appearanceChoices.forEach(input => {
        input.checked =
            input.value === appearance;
    });
}

// Change appearance
function chooseAppearance(theme) {
    appearance = theme;

    try {
        localStorage.setItem(
            themeStorageKey,
            theme
        );

    } catch {
        // Use current theme
    }

    applyAppearance();
}

appearanceChoices.forEach(input => {
    input.addEventListener('change', () => {
        chooseAppearance(input.value);
    });
});

deviceTheme.addEventListener(
    'change',
    applyAppearance
);

applyAppearance();

// Profile menu
document.addEventListener('click', event => {
    if (
        profileMenu.open &&
        !profileMenu.contains(event.target)
    ) {
        profileMenu.open = false;
    }
});

profileMenu.addEventListener('keydown', event => {
    if (
        event.key === 'Escape' &&
        profileMenu.open
    ) {
        event.preventDefault();

        profileMenu.open = false;

        profileTrigger.focus();
    }
});

document.addEventListener('rems:section', () => {
    profileMenu.open = false;
});

// Dark mode
quickTheme.addEventListener('click', () => {
    chooseAppearance(
        document.documentElement.dataset.theme === 'dark'
            ? 'light'
            : 'dark'
    );
});

// Display name
const displayNameInput =
    document.querySelector('#profile-display-name');

const profileName =
    profileTrigger.querySelector('.profile-name');

const profileSaveStatus =
    document.querySelector('#profile-save-status');

const displayNameKey =
    admin.dataset.role === 'staff'
        ? 'rems-display-name:' + admin.dataset.username
        : 'rems-display-name';

const defaultDisplayName =
    profileName.textContent;

// Show display name
function showDisplayName(name) {
    profileName.textContent = name;

    profileTrigger.setAttribute(
        'aria-label',
        name + ' profile menu'
    );

    displayNameInput.value = name;
}

let displayName = defaultDisplayName;

try {
    displayName =
        localStorage.getItem(displayNameKey) ||
        defaultDisplayName;

    if (
        admin.dataset.role === 'admin' &&

        [
            'System Administrator',
            'Admin Dashboard'
        ].includes(displayName)
    ) {
        displayName = defaultDisplayName;
    }

} catch {
    // Use default name
}

showDisplayName(displayName);

// Save profile
document.querySelector('#profile-form')
    .addEventListener('submit', event => {
        event.preventDefault();

        const name =
            displayNameInput.value.trim();

        if (!name) {
            profileSaveStatus.textContent =
                'Enter a display name.';

            displayNameInput.focus();

            return;
        }

        showDisplayName(name);

        try {
            localStorage.setItem(
                displayNameKey,
                name
            );

            profileSaveStatus.textContent =
                'Display name saved.';

        } catch {
            profileSaveStatus.textContent =
                'Display name updated for this visit.';
        }
    });

// Settings
document.addEventListener('rems:section', event => {
    if (event.detail !== 'Settings') return;

    displayNameInput.value =
        profileName.textContent;

    profileSaveStatus.textContent = '';

    document.querySelector('#settings-title').focus();
});

// Back
document.querySelector('#settings-back')
    .addEventListener('click', () => {
        showSection(previousAdminPage);
    });

// Logout
for (const selector of [
    '#profile-logout',
    '#settings-logout'
]) {
    document.querySelector(selector)
        .addEventListener('click', () => {
            profileMenu.open = false;

            document.querySelector('#logout').click();
        });
}