<?php
declare(strict_types=1);

// CLI only. Uses the same booking state and verified per-pet email as the portal.
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }

function remsNoticeCandidate(array $data, array $row, DateTimeImmutable $now, int $since): ?array
{
    $ref = $row[6] ?? '';
    $user = $row[7] ?? '';
    if (!is_string($ref) || !preg_match('/\ABK-[A-Z0-9]+\z/', $ref) || !$user ||
        !in_array($row[1] ?? '', ['Grooming', 'Pet Hotel Check-in'], true)) return null;
    $start = appointmentStart($row);
    if ($start === null) return null;
    $email = remsVerifiedPetEmail($data, $user, (string)$row[0]);
    $phone = remsVerifiedPetPhone($data, $user, (string)$row[0]);
    if ($email === null && ($phone === null || !remsSmsConfigured())) return null;
    $status = $row[4] ?? '';
    $hotel = $row[1] === 'Pet Hotel Check-in';
    $service = $hotel ? 'pet hotel reservation' : 'grooming appointment';
    $details = 'Booking reference: ' . $ref . "\nPet: " . $row[0] . "\n" .
        ($hotel ? 'Check-in: ' : 'Appointment: ') . $start->format('F j, Y, g:i A') . ' (Philippine time)';
    if ($hotel && ($end = hotelCheckoutDate($row)) !== null) $details .= "\nCheck-out: " . $end->format('F j, Y');
    if ($status === 'Scheduled' && $now < $start && $now >= $start->modify('-2 hours')) {
        $kind = 'reminder';
        $event = $start->format(DATE_ATOM);
        $subject = 'REMS - ' . ($hotel ? 'Pet Hotel' : 'Grooming') . ' Reminder';
        $body = "Good day!\n\nThis is a reminder that your $service for {$row[0]} is coming up.\n\n$details\n\nPlease have your booking reference ready upon arrival.\n\nThank you,\nREMS Pet Supplies";
    } elseif (in_array($status, ['Cancelled', 'Cancelled - No-show'], true)) {
        $closed = $row[8]['closedAt'] ?? '';
        if (!is_string($closed) || $closed === '') return null;
        try { $when = new DateTimeImmutable($closed); } catch (Throwable $e) { return null; }
        if ($when->getTimestamp() < $since || $when > $now || $when < $now->modify('-24 hours')) return null;
        $kind = 'cancellation';
        $event = $when->format(DATE_ATOM);
        $subject = 'REMS - Booking Cancellation';
        $body = "Good day!\n\nYour $service for {$row[0]} has been cancelled.\n\n$details";
        if ($status === 'Cancelled - No-show') $body .= "\nReason: No check-in was recorded within the allowed time.";
        $body .= "\n\nYou may visit your REMS customer portal to make another booking.\n\nThank you,\nREMS Pet Supplies";
    } else return null;
    return ['key'=>hash('sha256', $ref . '|' . $kind . '|' . $event), 'email'=>$email, 'phone'=>$phone, 'subject'=>$subject, 'body'=>$body];
}

function remsClaimBookingNotice(DateTimeImmutable $now): array
{
    $due = withShopData(false, static function(array $data) use ($now): array {
        $t = $now->getTimestamp();
        foreach ($data['shop']['records'][APPOINTMENTS] ?? [] as $row) {
            $notice = remsNoticeCandidate($data, $row, $now, (int)($data['bookingEmailWorkerSince'] ?? $t));
            if ($notice === null) continue;
            $state = $data['bookingEmailDelivery'][$notice['key']] ?? [];
            if (empty($state['sent']) && ($state['next'] ?? 0) <= $t) return [true];
        }
        return [];
    });
    if (!$due) return [];
    return withShopData(true, static function(array &$data) use ($now): array {
        $t = $now->getTimestamp();
        $data['bookingEmailWorkerSince'] ??= $t;
        $data['bookingEmailDelivery'] ??= [];
        $delivery = &$data['bookingEmailDelivery'];
        foreach ($delivery as $key => $entry) {
            if (($entry['updated'] ?? 0) < $t - 7 * 86400) unset($delivery[$key]);
        }
        foreach ($data['shop']['records'][APPOINTMENTS] ?? [] as $row) {
            $notice = remsNoticeCandidate($data, $row, $now, (int)$data['bookingEmailWorkerSince']);
            if ($notice === null) continue;
            $key = $notice['key'];
            $state = $delivery[$key] ?? [];
            if (!empty($state['sent']) || ($state['next'] ?? 0) > $t) continue;
            $token = bin2hex(random_bytes(16));
            $delivery[$key] = ['token'=>$token, 'next'=>$t+600, 'updated'=>$t, 'attempts'=>($state['attempts'] ?? 0)+1];
            return $notice + ['token'=>$token];
        }
        return [];
    });
}

function remsFinishBookingNotice(array $notice, bool $sent, int $now): void
{
    withShopData(true, static function(array &$data) use ($notice, $sent, $now): array {
        $entry = &$data['bookingEmailDelivery'][$notice['key']];
        if (($entry['token'] ?? '') !== $notice['token']) return [];
        $entry['sent'] = $sent;
        $entry['updated'] = $now;
        $entry['next'] = $sent ? 0 : $now + min(1800, 300 * (2 ** min(3, max(0, $entry['attempts']-1))));
        unset($entry['token']);
        return [];
    });
}

// Loading this file in a test harness does not start the worker.
if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') !== __FILE__) return;
try {
    foreach (['REMS_DB_DSN','REMS_DB_USER','REMS_DB_PASSWORD','REMS_MAIL_USER','REMS_MAIL_PASSWORD','REMS_MAIL_CA'] as $name) {
        if (getenv($name) === false || getenv($name) === '') throw new RuntimeException('Missing runtime configuration.');
    }
    require_once __DIR__ . '/../modules/shared/backend/admin-auth.php';
    if (remsDatabase() === null || !function_exists('remsVerifiedPetEmail') || !function_exists('remsSendEmail')) throw new RuntimeException('Required services unavailable.');
    // Establish the cutoff before processing newly due no-shows. Do not mail historical cancellations.
    $initialized = withShopData(false, static fn(array $data): array => isset($data['bookingEmailWorkerSince']) ? [true] : []);
    if (!$initialized) withShopData(true, static function(array &$data): array {
        $data['bookingEmailWorkerSince'] ??= time();
        return [];
    });
    refreshBookingDeadlines();
    $sentCount = 0; $failedCount = 0; $smsQueued = 0; $smsUnknown = 0;
    for ($i=0; $i<5; $i++) {
        $notice = remsClaimBookingNotice(manilaNow());
        if (!$notice) break;
        if ($notice['phone'] !== null) {
            $status = remsSubmitSms($notice['phone'], 'REMS: ' . $notice['subject'] . '. ' . $notice['body'], 900);
            // Once submitted (or uncertain after POST), do not automatically submit again.
            remsFinishBookingNotice($notice, $status !== 'failed', time());
            if ($status === 'queued') $smsQueued++; elseif ($status === 'unknown') $smsUnknown++; else $failedCount++;
        } else {
            $sent = remsSendEmail($notice['email'], $notice['subject'], $notice['body']);
            remsFinishBookingNotice($notice, $sent, time());
            if ($sent) $sentCount++; else $failedCount++;
        }
    }
    echo "REMS booking email worker: sent=$sentCount failed=$failedCount smsQueued=$smsQueued smsUnknown=$smsUnknown\n";
} catch (Throwable $error) {
    // Do not log customer data, SMTP credentials or connection strings.
    fwrite(STDERR, "REMS booking email worker failed. Check local database and mail configuration.\n");
    exit(1);
}
