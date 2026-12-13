<?php
declare(strict_types=1);

// Create a compact booking PDF in memory; no public files or payment claims.
function remsBookingPdfText(string $value): string
{
    $value = preg_replace('/[\x00-\x1f\x7f]/u', ' ', $value) ?? '';
    $encoded = function_exists('iconv') ? @iconv('UTF-8', 'Windows-1252//TRANSLIT', $value) : false;
    if ($encoded === false) $encoded = preg_replace('/[^\x20-\x7e]/u', '?', $value) ?? '';
    return $encoded;
}

function remsBookingDateLabel(string $date, ?string $time = null): string
{
    $tz = new DateTimeZone('Asia/Manila');
    $value = $time === null ? $date : $date . ' ' . $time;
    $format = $time === null ? '!Y-m-d' : '!Y-m-d H:i';
    $parsed = DateTimeImmutable::createFromFormat($format, $value, $tz);
    return $parsed === false ? $value : $parsed->format($time === null ? 'F j, Y' : 'F j, Y, g:i A');
}

function remsBookingPdf(array $row): string
{
    $hotel = ($row[1] ?? '') === 'Pet Hotel Check-in';
    $reference = (string) ($row[6] ?? '');
    $commands = [];
    $text = static function (float $x, float $y, string $value, int $size = 12, bool $bold = false, string $color = '0.16 0.20 0.17') use (&$commands): void {
        $value = str_replace(['\\', '(', ')'], ['\\\\', '\\(', '\\)'], remsBookingPdfText($value));
        $font = $bold ? 'F2' : 'F1';
        $commands[] = "BT /$font $size Tf $color rg 1 0 0 1 $x $y Tm ($value) Tj ET";
    };
    $rect = static function (int $x, int $y, int $w, int $h, string $color) use (&$commands): void {
        $commands[] = "$color rg $x $y $w $h re f";
    };
    $line = static function (int $y) use (&$commands): void {
        $commands[] = "0.86 0.88 0.85 RG 0.7 w 48 $y m 547 $y l S";
    };
    $rect(0, 834, 595, 8, '0.22 0.36 0.24');
    $text(48, 785, 'REMS PET SUPPLIES', 15, true, '0.22 0.36 0.24');
    $text(48, 743, 'Booking confirmation', 27, true);
    $text(48, 716, $hotel ? 'Pet Hotel Reservation' : 'Grooming Appointment', 13);
    $rect(48, 651, 499, 42, '0.91 0.95 0.90');
    $text(61, 675, 'CONFIRMED', 12, true, '0.22 0.36 0.24');
    $text(61, 660, 'Your reservation is confirmed.', 10);
    $text(345, 675, 'BOOKING REFERENCE', 9, true, '0.22 0.36 0.24');
    $text(345, 659, $reference, 12, true);
    $rows = ['Pet name' => (string) $row[0], 'Service' => $hotel ? 'Pet Hotel' : 'Grooming'];
    if ($hotel) {
        $rows['Check-in'] = remsBookingDateLabel((string) $row[2], (string) $row[3]);
        $rows['Check-out'] = remsBookingDateLabel((string) ($row[8]['checkoutDate'] ?? ''));
        $nights = (int) ($row[8]['nights'] ?? 0);
        $rows['Duration'] = $nights . ($nights === 1 ? ' night' : ' nights');
    } else {
        $rows['Appointment'] = remsBookingDateLabel((string) $row[2], (string) $row[3]);
    }
    $y = 620;
    foreach ($rows as $label => $value) {
        $text(48, $y, $label, 11, true, '0.34 0.39 0.34');
        // Conservative wrap for long pet names, including unbroken names.
        $lines = explode("\n", wordwrap(remsBookingPdfText($value), 28, "\n", true));
        foreach ($lines as $i => $part) {
            // The wrapped bytes are already WinAnsi; escape directly.
            $part = str_replace(['\\', '(', ')'], ['\\\\', '\\(', '\\)'], $part);
            $yy = $y - 17 * $i;
            $commands[] = "BT /F1 12 Tf 0.16 0.20 0.17 rg 1 0 0 1 205 $yy Tm ($part) Tj ET";
        }
        $y -= 17 * (count($lines) - 1) + 20;
        $line($y);
        $y -= 25;
    }
    $text(48, $y, 'All times are Philippine time (PHT).', 10, false, '0.34 0.39 0.34');
    $y -= 35;
    $text(48, $y, 'Before your visit', 13, true);
    $text(48, $y - 21, $hotel ? 'Please keep your booking reference available at check-in.' : 'Please keep your booking reference available upon arrival.', 11);
    $text(48, $y - 39, 'Check your REMS customer portal for the latest booking status.', 11);
    $line(100);
    $text(48, 78, 'Thank you for choosing REMS Pet Supplies.', 11, true, '0.22 0.36 0.24');
    $text(48, 59, 'This is a booking confirmation, not a payment receipt.', 10, false, '0.34 0.39 0.34');
    $stream = implode("\n", $commands) . "\n";
    $objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
        '<< /Length ' . strlen($stream) . ">>\nstream\n" . $stream . 'endstream',
    ];
    $pdf = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
    $offsets = [0];
    foreach ($objects as $index => $object) {
        $offsets[] = strlen($pdf);
        $number = $index + 1;
        $pdf .= "$number 0 obj\n$object\nendobj\n";
    }
    $xref = strlen($pdf);
    $pdf .= "xref\n0 " . count($offsets) . "\n0000000000 65535 f \n";
    foreach (array_slice($offsets, 1) as $offset) $pdf .= sprintf("%010d 00000 n \n", $offset);
    return $pdf . 'trailer << /Size ' . count($offsets) . " /Root 1 0 R >>\nstartxref\n$xref\n%%EOF\n";
}
