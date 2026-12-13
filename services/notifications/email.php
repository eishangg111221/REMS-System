<?php
declare(strict_types=1);

// Send email notification
function remsSendEmail(
    string $recipient,
    string $subject,
    string $message,
    ?array $booking = null
): bool {
    if (!filter_var($recipient, FILTER_VALIDATE_EMAIL)) {
        return false;
    }

    $username = getenv('REMS_MAIL_USER');
    $password = getenv('REMS_MAIL_PASSWORD');
    $ca = getenv('REMS_MAIL_CA');

    if (!$username || !$password || !$ca || !is_file($ca)) {
        return false;
    }

    try {
        require_once dirname(__DIR__, 2) . '/vendor/autoload.php';

        $mail = new \PHPMailer\PHPMailer\PHPMailer(true);

        $mail->isSMTP();
        $mail->Host = 'smtp.gmail.com';
        $mail->SMTPAuth = true;
        $mail->Username = $username;
        $mail->Password = $password;
        $mail->SMTPSecure = 'tls';
        $mail->Port = 587;
        $mail->Timeout = 15;
        $mail->CharSet = 'UTF-8';

        $mail->SMTPOptions = [
            'ssl' => [
                'cafile' => $ca,
                'verify_peer' => true,
                'verify_peer_name' => true,
                'allow_self_signed' => false
            ]
        ];

        $mail->setFrom($username, 'REMS Pet Supplies');
        $mail->addAddress($recipient);

        $mail->isHTML(false);
        $mail->Subject = $subject;
        $mail->Body = $message;

        if ($booking !== null) {
            require_once __DIR__ . '/booking-pdf.php';
            $reference = (string) ($booking[6] ?? '');
            if (!preg_match('/\ABK-[A-Z0-9]+\z/', $reference)) {
                throw new RuntimeException('Invalid booking reference.');
            }
            if (!$mail->addStringAttachment(remsBookingPdf($booking), 'Booking-' . $reference . '.pdf', 'base64', 'application/pdf')) {
                throw new RuntimeException('Booking PDF attachment failed.');
            }
        }

        return $mail->send();

    } catch (Throwable $error) {
        error_log('REMS: Email notification delivery failed.');
        return false;
    }
}