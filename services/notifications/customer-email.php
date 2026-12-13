<?php
declare(strict_types=1);

require_once __DIR__ . '/email.php';

function remsCustomerGmail(mixed $value): ?string
{
    if (!is_string($value) || strlen($value) > 150) return null;
    $email = strtolower(trim($value));
    return filter_var($email, FILTER_VALIDATE_EMAIL) && preg_match('/@gmail\.com$/i', $email)
        ? $email : null;
}

// Reserve an email request under the existing storage transaction. No SMTP inside the transaction.
function remsReserveOtpRate(array &$data, string $username, string $email, int $now): array
{
    $rates = $data['mailOtpRate'] ?? [];
    foreach ($rates as $key => $entry) {
        if (($entry['until'] ?? 0) <= $now) unset($rates[$key]);
    }
    $limits = [
        'account:' . hash('sha256', strtolower($username)) => 5,
        'email:' . hash('sha256', $email) => 3,
        'global' => 30,
    ];
    foreach ($limits as $key => $limit) {
        $entry = $rates[$key] ?? ['count' => 0, 'last' => 0, 'until' => $now + 3600];
        if ($entry['count'] >= $limit || ($key !== 'global' && $now - $entry['last'] < 60)) {
            return ['allowed' => false];
        }
    }
    foreach ($limits as $key => $limit) {
        $entry = $rates[$key] ?? ['count' => 0, 'last' => 0, 'until' => $now + 3600];
        $entry['count']++;
        $entry['last'] = $now;
        $rates[$key] = $entry;
    }
    $data['mailOtpRate'] = $rates;
    return ['allowed' => true];
}

function remsRequestCustomerEmailOtp(string $username): never
{
    $input = shopInput('contact', 1000);
    $email = remsCustomerGmail($input['email'] ?? null);
    if ($email === null) authResponse(422, 'Enter a valid Gmail address.');
    $now = time();
    $rate = withShopData(true, static function (array &$data) use ($username, $email, $now): array {
        return remsReserveOtpRate($data, $username, $email, $now);
    });
    if (!$rate['allowed']) authResponse(429, 'Please wait before requesting another code. Email verification has a request limit.');

    unset($_SESSION['remsPetEmailOtp']);
    $code = (string) random_int(100000, 999999);
    $sent = remsSendEmail($email, 'REMS Email Verification Code',
        "Your REMS verification code is: $code\n\nThis code expires in 5 minutes. Do not share it. If you did not request this code, ignore this email.");
    if (!$sent) authResponse(503, 'Unable to send the code. Check your email address or try again later.');
    $_SESSION['remsPetEmailOtp'] = [
        'username' => strtolower($username), 'email' => $email,
        'hash' => password_hash($code, PASSWORD_DEFAULT), 'expires' => time() + 300, 'attempts' => 0,
    ];
    authResponse(200, '', ['notice' => 'Verification code sent. Check your Gmail inbox or Spam.']);
}

// Validate an OTP, but consume it only after the pet write commits successfully.
function remsCheckCustomerEmailOtp(string $username, string $email, mixed $code): void
{
    $otp = $_SESSION['remsPetEmailOtp'] ?? null;
    if (!is_array($otp) || $otp['username'] !== strtolower($username) ||
        $otp['email'] !== remsCustomerGmail($email) || $otp['expires'] <= time() || $otp['attempts'] >= 5) {
        authResponse(422, 'Request a new email verification code first.');
    }
    $_SESSION['remsPetEmailOtp']['attempts']++;
    if (!is_string($code) || !preg_match('/\A[0-9]{6}\z/', $code) || !password_verify($code, $otp['hash'])) {
        authResponse(422, 'Incorrect verification code. Try again or request a new code.');
    }
}

function remsVerifiedPetEmail(array $data, string $username, string $pet): ?string
{
    $contact = $data['customerAccounts'][strtolower($username)]['petNotifications'][strtolower($pet)] ?? [];
    if (($contact['method'] ?? '') !== 'email' || ($contact['verified'] ?? false) !== true) return null;
    return remsCustomerGmail($contact['email'] ?? null);
}

function remsPetRegistrationMail(string $email, string $pet): array
{
    return ['recipient' => $email, 'subject' => 'REMS Pet Registration Confirmation',
        'body' => "Good day!\n\nYour pet $pet has been successfully registered in REMS. Your email notification contact is verified.\n\nThank you,\nREMS Pet Supplies"];
}

function remsAppointmentConfirmationMail(string $email, array $row): array
{
    require_once __DIR__ . '/booking-pdf.php';
    $hotel = $row[1] === 'Pet Hotel Check-in';
    $reference = (string) $row[6];
    $pet = (string) $row[0];
    $date = remsBookingDateLabel((string) $row[2], (string) $row[3]);
    $subject = $hotel ? 'REMS - Pet Hotel Reservation Confirmation' : 'REMS - Grooming Appointment Confirmation';
    $body = "Good day!\n\n" . ($hotel
        ? "Your pet hotel reservation for $pet has been confirmed."
        : "Your grooming appointment for $pet has been confirmed.");
    $body .= "\n\nBooking reference: $reference";
    if ($hotel) {
        $checkout = remsBookingDateLabel((string) $row[8]['checkoutDate']);
        $nights = (int) $row[8]['nights'];
        $body .= "\nCheck-in: $date (Philippine time)\nCheck-out: $checkout\nDuration: $nights" . ($nights === 1 ? ' night' : ' nights');
    } else {
        $body .= "\nAppointment: $date (Philippine time)";
    }
    $body .= "\n\nYour booking confirmation is attached as a PDF. Please keep a copy for your reference and present it " . ($hotel ? 'upon check-in.' : 'upon arrival.');
    $body .= "\n\nThank you for choosing REMS Pet Supplies!";
    return ['recipient' => $email, 'subject' => $subject, 'body' => $body, 'booking' => $row];
}
