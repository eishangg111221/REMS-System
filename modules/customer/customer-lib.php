<?php
// Customer portal endpoints
declare(strict_types=1);

require_once __DIR__ . '/../../services/notifications/customer-email.php';
require_once __DIR__ . '/../../services/notifications/sms.php';

const CUSTOMER_SLOTS = ['09:00', '10:00', '11:00', '13:00', '14:00'];
const DAILY_BOOKING_LIMIT = 5;
const APPOINTMENTS = 'Grooming & Pet Hotel';
const CUSTOMER_PET_SPECIES = ['Dog', 'Cat', 'Bird', 'Rabbit'];

// Manila time
function manilaNow(): DateTimeImmutable
{
    return new DateTimeImmutable('now', new DateTimeZone('Asia/Manila'));
}

// Booking count
function bookingCounts(array $appointments): array
{
    $days = [];

    foreach ($appointments as $row) {
        if (($row[1] ?? '') === 'Pet Hotel Check-in') continue;
        if (!isset($row[2], $row[3]) || in_array($row[4] ?? '', ['Cancelled', 'Rejected', 'Request expired', 'Cancelled - No-show'], true)) continue;

        $date = $row[2];
        $time = $row[3];

        $days[$date]['total'] = ($days[$date]['total'] ?? 0) + 1;
        $days[$date]['slots'][$time] = ($days[$date]['slots'][$time] ?? 0) + 1;
    }

    return $days;
}

// Check appointment changes
function checkAppointmentChanges(array $old, array $new): void
{
    $managed = static function (array $rows): array {
        $result = [];

        foreach ($rows as $row) {
            if (!empty($row[7])) $result[$row[6]] = array_slice($row, 1);
        }

        ksort($result);
        return $result;
    };

    if ($managed($old) !== $managed($new)) {
        authResponse(409, 'Use the appointment actions to update online bookings.');
    }

    // Protect hotel stays from legacy manual schedule edits
    $manualHotel = static function (array $rows): array {
        $result = [];
        foreach ($rows as $row) {
            if (($row[1] ?? '') === 'Pet Hotel Check-in' && empty($row[7])) {
                $result[] = json_encode(array_slice($row, 1), JSON_THROW_ON_ERROR);
            }
        }
        sort($result);
        return $result;
    };
    if ($manualHotel($old) !== $manualHotel($new)) {
        authResponse(409, 'Manual Pet Hotel changes are unavailable until hotel management is updated.');
    }

    $before = bookingCounts($old);

    foreach (bookingCounts($new) as $date => $day) {

        if ($day['total'] > max(DAILY_BOOKING_LIMIT, $before[$date]['total'] ?? 0)) {
            authResponse(409, 'That day already has five appointments. Choose another date.');
        }

        foreach ($day['slots'] as $time => $count) {
            if ($count > max(1, $before[$date]['slots'][$time] ?? 0)) {
                authResponse(409, 'That time is already booked. Choose another time.');
            }
        }
    }
}

// Customer identity
function customerIdentity(array &$data, string $username): array
{
    $key = strtolower($username);
    $account = $data['customerAccounts'][$key];
    $records = &$data['shop']['records']['Customers'];
    $id = 'CUST-WEB-' . $key;
    $email = $account['email'];

    foreach ($records as $row) {
        if (($row[8] ?? null) === $id) return $row;

        if ($account['email'] !== '' && strcasecmp($row[2] ?? '', $account['email']) === 0) {
            $email = '';
        }
    }

    $name = $account['name'];

    $names = array_map(
        static fn(array $row): string => strtolower($row[0]),
        $records
    );

    if (in_array(strtolower($name), $names, true)) {
        $name .= ' (' . $username . ')';
    }

    if (in_array(strtolower($name), $names, true)) {
        authResponse(409, 'Ask the shop to resolve this duplicate customer name.');
    }

    $row = [
        $name,
        '',
        $email,
        '',
        'Active',
        0,
        '',
        manilaNow()->format('Y-m-d'),
        $id
    ];

    array_unshift($records, $row);

    return $row;
}

// Product label
function customerProductLabel(array $product): string
{
    $unit = $product[8]['unit'] ?? '';

    return $unit === ''
        ? $product[0]
        : $product[0] . ' · ' . $unit;
}

// Check pet registration
function customerPetRegistered(array $pet): bool
{
    return ($pet[3] ?? '') !== '' &&
           ($pet[5] ?? '') !== '' &&
           ($pet[6] ?? '') !== '';
}

// Customer portal
function customerPortal(array $data, string $username, bool $includePetPhotos = false): array
{
    $shop = $data['shop'];
    $now = manilaNow();
    $base = $now->setTime(0, 0);

    $appointments = $shop['records'][APPOINTMENTS] ?? [];

    $bookings = array_values(array_filter(
        $appointments,
        static fn(array $row): bool => ($row[7] ?? '') === $username
    ));

    $counts = bookingCounts($appointments);
    $days = [];

    for ($i = 0; $i < 60; $i++) {

        $date = $base->modify('+' . $i . ' days')->format('Y-m-d');

        $day = $counts[$date] ?? [
            'total' => 0,
            'slots' => []
        ];

        $full = $day['total'] >= DAILY_BOOKING_LIMIT;

        $days[] = [
            'date' => $date,
            'remaining' => max(0, DAILY_BOOKING_LIMIT - $day['total']),
            'slots' => array_map(
                static fn(string $time): array => [
                    'time' => $time,
                    'available' => !$full &&
                        !isset($day['slots'][$time]) &&
                        ($date . ' ' . $time) > $now->format('Y-m-d H:i'),
                ],
                CUSTOMER_SLOTS
            ),
        ];
    }

    // Separate hotel availability by night
    $hotelCapacity = hotelCapacity();
    $hotelDays = [];
    for ($i = 0; $i < 60; $i++) {
        $date = $base->modify('+' . $i . ' days')->format('Y-m-d');
        $remaining = max(0, $hotelCapacity - hotelOccupiedOn($appointments, $date, $now));
        $hotelDays[] = [
            'date' => $date,
            'remaining' => $remaining,
            'slots' => array_map(
                static fn(string $time): array => [
                    'time' => $time,
                    'available' => $remaining > 0 && ($date . ' ' . $time) > $now->format('Y-m-d H:i')
                ],
                CUSTOMER_SLOTS
            )
        ];
    }

    $owner = null;

    foreach ($shop['records']['Customers'] ?? [] as $row) {
        if (($row[8] ?? '') === 'CUST-WEB-' . strtolower($username)) {
            $owner = $row[0];
        }
    }

    return [
        'ready' => $shop !== null,

        'ownerEmail' => $data['customerAccounts'][strtolower($username)]['email'] ?? '',
        'pausedModules' => pausedModules(
            maintenanceSettings($data)
        ),

        'products' => array_map(
            static fn(array $row): array => [
                'id' => $row[6],
                'name' => customerProductLabel($row),
                'productName' => $row[0],
                'unit' => $row[8]['unit'] ?? '',
                'category' => $row[1],
                'price' => $row[2],
                'stock' => $row[3],
                'expiryDate' => $row[8]['expiryDate'] ?? '',
                'icon' => $row[4] ?? '🐾',
                'photo' => $row[5] ?? '',
            ],
            $shop['products'] ?? []
        ),

        'days' => $days,
        'hotelCapacity' => $hotelCapacity,
        'hotelDays' => $hotelDays,
        'hotelMaxCheckoutDate' => $base->modify('+60 days')->format('Y-m-d'),

        'pets' => array_map(
            static fn(array $row): array => [
                'name' => $row[0],
                'species' => $row[2],
                'breed' => $row[3] ?? '',
                'marking' => $row[6] ?? '',
                'ownerEmail' => $data['customerAccounts'][strtolower($username)]
                    ['petEmails'][strtolower($row[0])]
                    ?? $data['customerAccounts'][strtolower($username)]['email']
                    ?? '',
                'notificationMethod' => $data['customerAccounts'][strtolower($username)]
                    ['petNotifications'][strtolower($row[0])]['method'] ?? 'email',
                'ownerPhone' => $data['customerAccounts'][strtolower($username)]
                    ['petNotifications'][strtolower($row[0])]['phone'] ?? '',
                'notificationVerified' => remsVerifiedPetEmail($data, $username, $row[0]) !== null || remsVerifiedPetPhone($data, $username, $row[0]) !== null,
                'photo' => $includePetPhotos ? ($row[5] ?? '') : '',
            ],
            array_values(array_filter(
                $shop['records']['Pets'] ?? [],
                static fn(array $row): bool =>
                    $owner !== null && $row[1] === $owner
            ))
        ),

        'bookings' => $bookings,

        'bookingNotices' => customerBookingNotices(
            $bookings,
            $now,
            $data['customerAccounts'][strtolower($username)]['readBookingNotices'] ?? []
        ),

        'orders' => array_map(
            'displayPickupOrder',
            array_values(array_filter(
                $data['customerOrders'],
                static fn(array $row): bool => $row['username'] === $username
            ))
        ),
    ];
}

// Verify Customer login
function verifyCustomer(string $username, string $password): ?array
{
    return withShopData(
        false,
        static function (array $data) use ($username, $password): array {

            $account = $data['customerAccounts'][strtolower($username)] ?? null;

            if (!$account || !password_verify($password, $account['hash'])) {
                return [];
            }

            return [
                'username' => $account['username'],
                'name' => $account['name']
            ];
        }
    ) ?: null;
}

// Customer registration
function handleCustomerSignup(): never
{
    $username = $_POST['username'] ?? '';
    $password = $_POST['password'] ?? '';

    if (!is_string($username) || !is_string($password) || strlen($password) > 72 || str_contains($password, "\0")) {
        authResponse(422, 'Enter a valid username and password.');
    }

    $username = trim($username);
    $key = strtolower($username);

    $name = $_POST['full_name'] ?? '';
    $email = $_POST['email'] ?? '';

    validateNewCredentials($username, $password);

    if (!is_string($name) || trim($name) === '' || strlen($name) > 100 ||
        !is_string($email) || strlen($email) > 150 || !filter_var(trim($email), FILTER_VALIDATE_EMAIL)) {

        authResponse(422, 'Enter your name and a valid email address.');
    }

    // Check duplicate username across all roles
    if (remsUsernameInUse($username)) {
        authResponse(409, 'That username is already used.');
    }

    $account = withShopData(
        true,
        static function (array &$data) use ($key, $username, $password, $name, $email): array {

            if (isset($data['customerAccounts'][$key])) {
                authResponse(409, 'That customer username is already in use.');
            }

            foreach ($data['customerAccounts'] as $existing) {
                if (strcasecmp($existing['email'], trim($email)) === 0) {
                    authResponse(409, 'That customer email is already registered.');
                }
            }

            // Save Customer account
            $data['customerAccounts'][$key] = [
                'username' => $username,
                'name' => trim($name),
                'email' => trim($email),
                'hash' => password_hash($password, PASSWORD_DEFAULT),
                'created' => gmdate('c'),
            ];

            if ($data['shop'] !== null) {
                customerIdentity($data, $username);
                $data['revision']++;
            }

            return [
                'username' => $username,
                'name' => trim($name)
            ];
        }
    );

    if (!session_regenerate_id(true)) {
        throw new RuntimeException('Cannot rotate customer session.');
    }

    $_SESSION = [
        'customer' => $account,
        'csrf' => bin2hex(random_bytes(32))
    ];

    authResponse(200);
}

// Pet registration
function registerCustomerPet(array &$data, string $username, ?array &$mail = null): string
{
    $input = shopInput('pet', 460_000);

    // Verify email before accepting a new email notification contact.
    $method = $input['notificationMethod'] ?? 'email';
    if (!in_array($method, ['email', 'sms'], true)) {
        authResponse(422, 'Choose Email or SMS.');
    }
    $ownerEmail = '';
    $ownerPhone = '';
    if ($method === 'email') {
        $email = $input['ownerEmail'] ?? '';
        if (!is_string($email) || strlen($email) > 150 ||
            !filter_var(trim($email), FILTER_VALIDATE_EMAIL) ||
            !preg_match('/@gmail\.com$/i', trim($email))) {
            authResponse(422, 'Please enter a valid Gmail address.');
        }
        $ownerEmail = remsCustomerGmail($email);
        remsCheckCustomerEmailOtp($username, $ownerEmail, $input['emailOtp'] ?? null);
    } else {
        $phone = $input['ownerPhone'] ?? '';
        if (!is_string($phone) || strlen($phone) > 30) {
            authResponse(422, 'Enter a valid Philippine mobile number.');
        }
        $phone = preg_replace('/[\s-]+/', '', trim($phone));
        if (!preg_match('/\A(?:\+63|63|0)?(9[0-9]{9})\z/', $phone, $parts)) {
            authResponse(422, 'Enter a valid Philippine mobile number.');
        }
        $ownerPhone = '+63' . $parts[1];
        remsCheckCustomerSmsOtp($username, $ownerPhone, $input['emailOtp'] ?? null);
    }
    $notification = ['method' => $method, 'email' => $ownerEmail,
        'phone' => $ownerPhone, 'verified' => true];

    foreach (['name', 'breed', 'marking'] as $field) {
        $value = $input[$field] ?? '';

        if (!is_string($value) || !preg_match('/\A.{1,100}\z/us', trim($value))) {
            authResponse(422, 'Enter a pet name, breed, and marking of up to 100 characters each.');
        }

        $input[$field] = trim($value);
    }

    if (!in_array($input['species'] ?? '', CUSTOMER_PET_SPECIES, true)) {
        authResponse(422, 'Choose a valid species.');
    }

    $photo = $input['photo'] ?? '';

    if (!is_string($photo) || strlen($photo) > 450_000 ||
        !preg_match('/\Adata:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+\/]+=*)\z/', $photo, $parts)) {
        authResponse(422, 'Choose a valid picture of your pet.');
    }

    $bytes = base64_decode($parts[2], true);

    $image = $bytes === false || $bytes === ''
        ? false
        : @getimagesizefromstring($bytes);

    if ($image === false || $image['mime'] !== $parts[1] || max($image[0], $image[1]) > 480) {
        authResponse(422, 'Choose a valid picture of your pet.');
    }

    $owner = customerIdentity($data, $username)[0];
    $pets = &$data['shop']['records']['Pets'];

    // Complete existing pet registration
    foreach ($pets as $index => $pet) {
        if (strcasecmp($pet[0], $input['name']) !== 0) continue;

        if ($pet[1] !== $owner) {
            authResponse(409, 'That pet name is already in use. Try adding your surname.');
        }

        if (customerPetRegistered($pet)) {
            authResponse(409, 'This pet is already registered.');
        }

        $pets[$index] = [
            $pet[0],
            $owner,
            $input['species'],
            $input['breed'],
            $pet[4] ?? '',
            $photo,
            $input['marking']
        ];

        // Save owner email
        $data['customerAccounts'][strtolower($username)]
            ['petEmails'][strtolower($pet[0])] = $ownerEmail;
        $data['customerAccounts'][strtolower($username)]
            ['petNotifications'][strtolower($pet[0])] = $notification;

        $data['revision']++;

        if ($method === 'email') $mail = remsPetRegistrationMail($ownerEmail, $pet[0]);
        else $mail = remsPetRegistrationSms($ownerPhone, $pet[0]);
        return $method === 'email' ? 'Pet registration completed. Email verified.' : 'Pet registration completed. Mobile number verified.';
    }

    // Save new pet
    $pets[] = [
        $input['name'],
        $owner,
        $input['species'],
        $input['breed'],
        '',
        $photo,
        $input['marking']
    ];

    // Save owner email
    $data['customerAccounts'][strtolower($username)]
        ['petEmails'][strtolower($input['name'])] = $ownerEmail;
    $data['customerAccounts'][strtolower($username)]
        ['petNotifications'][strtolower($input['name'])] = $notification;

    $data['revision']++;

    if ($method === 'email') $mail = remsPetRegistrationMail($ownerEmail, $input['name']);
    else $mail = remsPetRegistrationSms($ownerPhone, $input['name']);
    return $method === 'email' ? 'Pet registered successfully. Email verified.' : 'Pet registered successfully. Mobile number verified.';
}

// Verify an existing pet's saved email without changing its registration.
function remsVerifyExistingPetEmail(array &$data, string $username): string
{
    $input = shopInput('contact', 1500);
    $pet = $input['pet'] ?? null;
    if (!is_string($pet) || strlen($pet) > 400) authResponse(422, 'Choose a registered pet.');
    $owner = customerIdentity($data, $username)[0];
    $found = false;
    foreach ($data['shop']['records']['Pets'] ?? [] as $row) {
        if (($row[1] ?? null) === $owner && ($row[0] ?? null) === $pet) { $found = true; break; }
    }
    if (!$found) authResponse(404, 'Pet not found in your account.');
    $account = &$data['customerAccounts'][strtolower($username)];
    $key = strtolower($pet);
    $contact = $account['petNotifications'][$key] ?? ['method' => 'email'];
    $email = remsCustomerGmail($contact['email'] ?? $account['petEmails'][$key] ?? $account['email'] ?? null);
    if (($contact['method'] ?? '') !== 'email' || $email === null) authResponse(422, 'This pet does not have a valid saved Gmail contact.');
    remsCheckCustomerEmailOtp($username, $email, $input['code'] ?? null);
    $account['petNotifications'][$key] = ['method' => 'email', 'email' => $email, 'phone' => '', 'verified' => true];
    $account['petEmails'][$key] = $email;
    $data['revision']++;
    return 'Pet email verified successfully.';
}

// Customer booking
function bookCustomerAppointment(array &$data, string $username, ?array &$mail = null, ?array $staffInput = null): string
{
    $input = $staffInput ?? shopInput('booking', 3000);
    $date = $input['date'] ?? '';
    $time = $input['time'] ?? '';
    $service = $input['service'] ?? '';
    $pet = $input['pet'] ?? '';
    $checkout = $input['checkoutDate'] ?? '';

    if (!is_string($date) || !preg_match('/\A\d{4}-\d{2}-\d{2}\z/', $date) ||
        !in_array($time, CUSTOMER_SLOTS, true) ||
        !in_array($service, ['Grooming', 'Pet Hotel Check-in'], true) ||
        !is_string($pet) || !preg_match('/\A.{1,100}\z/us', trim($pet))) {
        authResponse(422, 'Choose a valid date, time, service and pet.');
    }

    $now = manilaNow();
    $parsed = DateTimeImmutable::createFromFormat('!Y-m-d', $date, $now->getTimezone());
    if (!$parsed || $parsed->format('Y-m-d') !== $date ||
        $date > $now->modify('+59 days')->format('Y-m-d') ||
        $date . ' ' . $time <= $now->format('Y-m-d H:i')) {
        authResponse(422, 'Choose an available future appointment.');
    }

    $appointments = &$data['shop']['records'][APPOINTMENTS];
    // Rescheduling uses the same transaction and availability validation as a new booking.
    $rescheduleRef = $input['rescheduleRef'] ?? '';
    $rescheduleIndex = null;
    $availableAppointments = $appointments;
    if ($rescheduleRef !== '') {
        if (!is_string($rescheduleRef) || !preg_match('/\ABK-[A-Z0-9]+\z/', $rescheduleRef)) {
            authResponse(422, 'Choose a valid booking reference.');
        }
        foreach ($appointments as $index => $existing) {
            if (($existing[6] ?? '') !== $rescheduleRef || ($existing[7] ?? '') !== $username) continue;
            $rescheduleIndex = $index;
            break;
        }
        if ($rescheduleIndex === null) authResponse(404, 'Booking not found.');
        $existing = $appointments[$rescheduleIndex];
        if (($existing[4] ?? '') !== 'Scheduled' || ($existing[2] . ' ' . $existing[3]) <= $now->format('Y-m-d H:i')) {
            authResponse(409, 'Only upcoming confirmed bookings can be rescheduled.');
        }
        if ($existing[1] !== $service || strcasecmp($existing[0], trim($pet)) !== 0) {
            authResponse(422, 'The pet and service cannot be changed when rescheduling.');
        }
        if (($input['expectedDate'] ?? '') !== $existing[2] || ($input['expectedTime'] ?? '') !== $existing[3] ||
            ($input['expectedCheckout'] ?? '') !== ($existing[8]['checkoutDate'] ?? '')) {
            authResponse(409, 'This booking has changed. Refresh and try again.');
        }
        if ($date === $existing[2] && $time === $existing[3] && ($service === 'Grooming' || $checkout === ($existing[8]['checkoutDate'] ?? ''))) {
            authResponse(422, 'Choose a different schedule.');
        }
        unset($availableAppointments[$rescheduleIndex]);
    }
    $owner = customerIdentity($data, $username)[0];
    $registeredPet = null;
    foreach ($data['shop']['records']['Pets'] as $row) {
        if ($row[1] === $owner && strcasecmp($row[0], trim($pet)) === 0) {
            $registeredPet = $row[0];
            break;
        }
    }
    if ($registeredPet === null) {
        authResponse(422, 'Choose a pet registered in your account.');
    }

    $metadata = [
        'decision' => 'approved',
        'decidedAt' => $now->format(DATE_ATOM),
        'confirmedBy' => 'system'
    ];

    if ($service === 'Grooming') {
        // Grooming slots only
        $day = bookingCounts($availableAppointments)[$date] ?? ['total' => 0, 'slots' => []];
        if ($day['total'] >= DAILY_BOOKING_LIMIT || isset($day['slots'][$time])) {
            authResponse(409, 'That date or time is full. Pick another available slot.');
        }
    } else {
        // Hotel capacity must be configured first
        $capacity = hotelCapacity();
        if ($capacity < 1) {
            authResponse(409, 'Pet Hotel booking is not available yet.');
        }
        $end = hotelDate($checkout);
        if ($end === null || $end <= $parsed || $end > $now->setTime(0, 0)->modify('+60 days')) {
            authResponse(422, 'Choose a valid check-out date after check-in within the booking period.');
        }

        // Check the same pet for every night
        $petBookings = array_filter($availableAppointments, static fn(array $row): bool =>
            strcasecmp((string) ($row[0] ?? ''), $registeredPet) === 0);
        for ($night = $parsed; $night < $end; $night = $night->modify('+1 day')) {
            if (hotelOccupiedOn($petBookings, $night->format('Y-m-d'), $now) > 0) {
                authResponse(409, 'This pet already has a hotel stay during the selected dates.');
            }
        }
        // Check all nights under the existing write lock
        if (!hotelStayAvailable($availableAppointments, $date, $checkout, $now, $capacity)) {
            authResponse(409, 'Pet Hotel is full on one or more selected nights.');
        }
        $metadata['checkoutDate'] = $checkout;
        $metadata['nights'] = $parsed->diff($end)->days;
    }

    // Save confirmed booking
    $id = $rescheduleIndex === null ? 'BK-' . strtoupper(bin2hex(random_bytes(5))) : $rescheduleRef;
    if ($rescheduleIndex !== null) {
        $metadata['rescheduledAt'] = $now->format(DATE_ATOM);
        $metadata['rescheduleCount'] = (int)($existing[8]['rescheduleCount'] ?? 0) + 1;
    }
    $row = [$registeredPet, $service, $date, $time, 'Scheduled', '', $id, $username, $metadata];
    if ($rescheduleIndex === null) {
        $appointments[] = $row;
    } else {
        $appointments[$rescheduleIndex] = $row;
        // Reset inbox read state for the new schedule.
        unset($data['customerAccounts'][strtolower($username)]['readBookingNotices'][$id . ':decision']);
        unset($data['customerAccounts'][strtolower($username)]['readBookingNotices'][$id . ':reminder']);
    }
    $email = remsVerifiedPetEmail($data, $username, $registeredPet);
    if ($email !== null) {
        $mail = remsAppointmentConfirmationMail($email, $row);
        if ($rescheduleIndex !== null) {
            $mail['subject'] = $service === 'Grooming' ? 'REMS - Grooming Appointment Rescheduled' : 'REMS - Pet Hotel Reservation Rescheduled';
            $mail['body'] = str_replace('has been confirmed.', 'has been rescheduled and confirmed.', $mail['body']);
            $mail['body'] = str_replace('Your booking confirmation is attached', 'Your updated booking confirmation is attached', $mail['body']);
        }
    }
    $phone = remsVerifiedPetPhone($data, $username, $registeredPet);
    if ($phone !== null) $mail = remsBookingSms($phone, $row, $rescheduleIndex !== null);
    $data['revision']++;
    $method = $data['customerAccounts'][strtolower($username)]['petNotifications'][strtolower($registeredPet)]['method'] ?? 'email';
    $start = $parsed->setTime((int) substr($time, 0, 2), (int) substr($time, 3, 2));
    $message = $service === 'Grooming'
        ? 'Your grooming appointment has been confirmed!'
        : 'Your pet hotel reservation has been confirmed!';
    if ($rescheduleIndex !== null) $message = $service === 'Grooming' ? 'Your grooming appointment has been rescheduled!' : 'Your pet hotel reservation has been rescheduled!';
    $message .= "\nReference: " . $id;
    if ($service === 'Grooming') {
        $message .= "\nAppointment: " . $start->format('M j, Y, g:i A') . ' (Philippine time)';
    } else {
        $message .= "\nCheck-in: " . $start->format('M j, Y, g:i A') . ' (Philippine time)';
        $message .= "\nCheck-out: " . $end->format('M j, Y');
        $message .= "\nDuration: " . $metadata['nights'] . ($metadata['nights'] === 1 ? ' night' : ' nights');
    }
    if ($method === 'sms') {
        if ($phone === null) $message .= "\n\nVerify your pet's mobile number to receive SMS confirmations.";
    } elseif ($email === null) {
        $message .= "\n\nVerify your pet's email address to receive future confirmations.";
    }
    return $message; 
}

// Customer order
function placeCustomerOrder(array &$data, string $username): string
{
    $input = shopInput('cart', 20000);

    $lines = $input['lines'] ?? [];
    $checkout = $input['checkout'] ?? '';

    if (!is_string($checkout) ||
        !preg_match('/\A[a-zA-Z0-9-]{8,64}\z/', $checkout) ||
        !is_array($lines) ||
        !$lines ||
        count($lines) > 50) {

        authResponse(422, 'Add products to your cart before checking out.');
    }

    foreach ($data['customerOrders'] as $order) {

        if ($order['username'] === $username && ($order['checkout'] ?? '') === $checkout) {

            return 'Reservation ' .
                $order['id'] .
                ' · ' .
                displayPickupOrder($order)['status'] .
                '.';
        }
    }

    $items = [];
    $seen = [];
    $total = 0;

    $products = &$data['shop']['products'];

    // Validate FEFO allocation
    remsValidateFefo($products, $lines);

    foreach ($lines as $line) {

        if (!is_array($line) ||
            !isset($line[0], $line[1], $line[2]) ||
            !is_string($line[0]) ||
            !is_int($line[1]) ||
            $line[1] < 1 ||
            $line[1] > 1000 ||
            !is_int($line[2]) ||
            isset($seen[$line[0]])) {

            authResponse(422, 'One of the cart quantities or prices is invalid.');
        }

        [$id, $quantity, $quotedPrice] = $line;

        $seen[$id] = true;

        $index = array_search(
            $id,
            array_column($products, 6),
            true
        );

        if ($index === false || $products[$index][3] < $quantity) {

            authResponse(
                409,
                'Stock changed. Review your cart before ordering.'
            );
        }

        $product = &$products[$index];

        // Check expiration date
        $expiryDate = $product[8]['expiryDate'] ?? '';

        $today = manilaNow()->format('Y-m-d');

        // Prevent expired reservation
        if ($expiryDate !== '' && $expiryDate < $today) {

            authResponse(
                422,
                'Cannot reserve ' . $product[0] .
                ' because this product is already expired.'
            );
        }

        // Check product price
        $price = (int) round($product[2] * 100);

        if ($price !== $quotedPrice) {

            authResponse(
                409,
                'A product price changed. Review your cart before ordering.'
            );
        }

        // Calculate total
        $total += $price * $quantity;

        // Save reserved batch
        $items[] = [
            'id' => $id,
            'name' => customerProductLabel($product),
            'quantity' => $quantity,
            'price' => $price / 100,
            'expiryDate' => $expiryDate
        ];

        // Deduct reserved stock
        $product[3] -= $quantity;

        unset($product);
    }

    $customer = customerIdentity($data, $username);

    $id = 'ORD-' . strtoupper(bin2hex(random_bytes(5)));

    // Save reservation
    $data['customerOrders'][] = [
        'id' => $id,
        'username' => $username,
        'customer' => $customer[0],
        'customerId' => $customer[8],
        'items' => $items,
        'total' => $total / 100,
        'status' => 'Pending acceptance',
        'created' => gmdate('c'),
        'checkout' => $checkout
    ];

    $data['revision']++;

    return 'Reservation sent for staff acceptance. Reference ' . $id . '.';
}

// Handle Customer requests
function handleCustomerPortal(string $action): never
{
    $account = currentAccount();

    if (!$account) {
        authResponse(403, 'Sign in to continue.');
    }

    $requiredRole = match ($action) {
        'customer_admin_list' => 'admin',

        'customer_booking_status',
        'customer_order_list',
        'customer_order_status' => 'staff',

        default => 'customer',
    };

    if ($account['role'] !== $requiredRole) {
        authResponse(403, 'This action is unavailable for your account.');
    }

    if ($action === 'customer_email_otp') remsRequestCustomerEmailOtp($account['username']);
    if ($action === 'customer_sms_otp') remsRequestCustomerSmsOtp($account['username']);

    refreshBookingDeadlines();

    $write = in_array($action, [
        'customer_register_pet',
        'customer_verify_pet_email',
        'customer_verify_pet_sms',
        'customer_book',
        'customer_order',
        'customer_order_status',
        'customer_booking_status',
        'customer_read_notifications'
    ], true);

    $result = withShopData(
        $write,
        static function (array &$data) use ($action, $account, $write): array {

            // Maintenance
            if (in_array($action, [
                'customer_book',
                'customer_booking_status'
            ], true)) {
                requireModuleOnline($data, 'booking');
            }

            if (in_array($action, [
                'customer_order',
                'customer_order_status'
            ], true)) {
                requireModuleOnline($data, 'pickup');
            }

            if ($write && $data['shop'] === null && $action !== 'customer_read_notifications') {
                authResponse(409, 'The shop is getting ready. Try again later.');
            }

            $previousRevision = $data['revision'];
            $message = '';
            $mail = null;

            if ($action === 'customer_register_pet') {
                $message = registerCustomerPet($data, $account['username'], $mail);
            }

            if ($action === 'customer_verify_pet_email') {
                $message = remsVerifyExistingPetEmail($data, $account['username']);
            }
            if ($action === 'customer_verify_pet_sms') {
                $message = remsVerifyExistingPetSms($data, $account['username']);
            }

            if ($action === 'customer_book') {
                $message = bookCustomerAppointment($data, $account['username'], $mail);
            }

            if ($action === 'customer_order') {
                $message = placeCustomerOrder($data, $account['username']);
            }

            if ($action === 'customer_order_status') {
                $message = resolveCustomerOrder($data);
            }

            if ($action === 'customer_booking_status') {
                if (($_POST['status'] ?? '') === 'Reschedule') {
                    $id = $_POST['id'] ?? '';
                    $requested = shopInput('booking', 3000);
                    $existing = null;
                    foreach ($data['shop']['records'][APPOINTMENTS] as $row) {
                        if (($row[6] ?? '') === $id && !empty($row[7])) { $existing = $row; break; }
                    }
                    if ($existing === null) authResponse(404, 'Booking not found.');
                    // Derive owner, pet and service from the stored booking, never from staff input.
                    $input = [
                        'rescheduleRef' => $id,
                        'pet' => $existing[0], 'service' => $existing[1],
                        'date' => $requested['date'] ?? '', 'time' => $requested['time'] ?? '',
                        'checkoutDate' => $requested['checkoutDate'] ?? '',
                        'expectedDate' => $requested['expectedDate'] ?? '',
                        'expectedTime' => $requested['expectedTime'] ?? '',
                        'expectedCheckout' => $requested['expectedCheckout'] ?? '',
                    ];
                    $message = bookCustomerAppointment($data, $existing[7], $mail, $input);
                } else {
                    if (($_POST['status'] ?? '') === 'Reschedule') {
                    $id = $_POST['id'] ?? '';
                    $requested = shopInput('booking', 3000);
                    $existing = null;
                    foreach ($data['shop']['records'][APPOINTMENTS] as $row) {
                        if (($row[6] ?? '') === $id && !empty($row[7])) { $existing = $row; break; }
                    }
                    if ($existing === null) authResponse(404, 'Booking not found.');
                    // Derive owner, pet and service from the stored booking, never from staff input.
                    $input = [
                        'rescheduleRef' => $id,
                        'pet' => $existing[0], 'service' => $existing[1],
                        'date' => $requested['date'] ?? '', 'time' => $requested['time'] ?? '',
                        'checkoutDate' => $requested['checkoutDate'] ?? '',
                        'expectedDate' => $requested['expectedDate'] ?? '',
                        'expectedTime' => $requested['expectedTime'] ?? '',
                        'expectedCheckout' => $requested['expectedCheckout'] ?? '',
                    ];
                    $message = bookCustomerAppointment($data, $existing[7], $mail, $input);
                } else {
                    $message = resolveCustomerBooking($data);
                }
                }
            }

            // Notifications
            if ($action === 'customer_read_notifications') {

                $ids = shopInput('notifications', 1_000_000);

                $submitted = array_flip(
                    array_filter($ids, 'is_string')
                );

                $username = $account['username'];

                $bookings = array_values(array_filter(
                    $data['shop']['records'][APPOINTMENTS] ?? [],
                    static fn(array $row): bool =>
                        ($row[7] ?? '') === $username
                ));

                foreach (customerBookingNotices($bookings, manilaNow()) as $notice) {

                    if (isset($submitted[$notice['id']])) {

                        $data['customerAccounts'][strtolower($username)]
                            ['readBookingNotices'][$notice['id']] = true;
                    }
                }

                return [
                    'notice' => 'Notifications marked as read.'
                ];
            }

            // Audit log
            if ($data['revision'] !== $previousRevision) {

                if ($action === 'customer_order_status' && $_POST['status'] === 'Completed') {

                    $data['transactionDetails'][$_POST['id']] = [
                        'processedBy' => $account['username'],
                        'timestamp' => gmdate('c')
                    ];
                }

                $area = match ($action) {
                    'customer_register_pet', 'customer_verify_pet_email', 'customer_verify_pet_sms' => 'Pets',

                    'customer_book',
                    'customer_booking_status' => 'Booking',

                    default => 'Pickup Orders',
                };

                $activity = in_array($action, [
                    'customer_order_status',
                    'customer_booking_status'
                ], true)
                    ? $message . ' ' . $_POST['id']
                    : $message;

                recordShopAudit(
                    $data,
                    $account,
                    $area,
                    $activity
                );
            }

            // Customer response
            if ($account['role'] === 'customer') {

                $includePetPhotos = in_array($action, ['customer_register_pet', 'customer_verify_pet_email', 'customer_verify_pet_sms'], true) ||
                    ($_POST['includePetPhotos'] ?? '') === 'true';

                return [
                    'notice' => $message,
                    '_email' => $mail,
                    'portal' => customerPortal(
                        $data,
                        $account['username'],
                        $includePetPhotos
                    )
                ];
            }

            if ($action === 'customer_booking_status') {
                return [
                    'notice' => $message,
                    '_email' => $mail
                ] + shopResult($data, false);
            }

            // Staff response
            if ($account['role'] === 'staff') {

                return [
                    'notice' => $message,
                    'orders' => array_map(
                        'displayPickupOrder',
                        array_reverse($data['customerOrders'])
                    )
                ];
            }

            // Admin response
            $accounts = array_map(
                static fn(array $row): array => [
                    'username' => $row['username'],
                    'name' => $row['name'],
                    'email' => $row['email'],
                    'created' => $row['created'],
                ],
                array_values($data['customerAccounts'])
            );

            return [
                'notice' => $message,
                'accounts' => $accounts
            ];
        }
    );

    // The database write has committed. SMTP cannot undo a saved pet or appointment.
    $mail = $result['_email'] ?? null;
    unset($result['_email']);
    if (($action === 'customer_register_pet' && $mail !== null) || $action === 'customer_verify_pet_email') {
        unset($_SESSION['remsPetEmailOtp']);
    }
    if (($action === 'customer_register_pet' && ($mail['channel'] ?? '') === 'sms') || $action === 'customer_verify_pet_sms') unset($_SESSION['remsPetSmsOtp']);
    if (($mail['channel'] ?? '') === 'sms') {
        $status = remsSubmitSms($mail['recipient'], $mail['body']);
        $result['smsStatus'] = $status;
        $result['notice'] .= $status === 'queued' ? "\n\nConfirmation SMS submitted for sending." : "\n\nSaved successfully. SMS delivery could not be confirmed. Check your portal.";
    } elseif ($mail !== null) {
        $sent = remsSendEmail($mail['recipient'], $mail['subject'], $mail['body'], $mail['booking'] ?? null);
        $result['emailStatus'] = $sent ? 'sent' : 'failed';
        if ($action === 'customer_book') {
            $result['notice'] .= $sent
                ? "\n\nA confirmation email has been sent to your registered email address."
                : "\n\nYour booking is confirmed, but the confirmation email could not be sent.";
        } else {
            $result['notice'] .= $sent ? ' Confirmation email sent.' : ' Saved successfully, but confirmation email could not be sent.';
        }
    } elseif ($action === 'customer_book') {
        $result['emailStatus'] = 'not_sent';
        // The booking response already explains the unavailable contact channel.
    }
    authResponse(200, '', $result);
}

// Update Customer order
function resolveCustomerOrder(array &$data): string
{
    $id = $_POST['id'] ?? '';
    $status = $_POST['status'] ?? '';

    if (!in_array($status, ['Accepted', 'Completed', 'Cancelled'], true)) {
        authResponse(422, 'Choose a valid order status.');
    }

    $index = array_search(
        $id,
        array_column($data['customerOrders'], 'id'),
        true
    );

    $current = $index === false
        ? null
        : displayPickupOrder($data['customerOrders'][$index])['status'];

    $allowed = match ($current) {
        'Pending acceptance' => ['Accepted', 'Cancelled'],
        'Accepted' => ['Completed', 'Cancelled'],
        default => [],
    };

    if (!in_array($status, $allowed, true)) {

        if ($current === 'Pending acceptance' && $status === 'Completed') {
            authResponse(409, 'Accept this reservation before completing pickup.');
        }

        authResponse(409, 'This order has already been updated or no longer exists.');
    }

    $order = &$data['customerOrders'][$index];

    // Check expiry before accepting or completing pickup
    if (in_array($status, ['Accepted', 'Completed'], true)) {

        $today = manilaNow()->format('Y-m-d');

        $productsById = array_column(
            $data['shop']['products'] ?? [],
            null,
            6
        );

        foreach ($order['items'] as $line) {

            $product = $productsById[$line['id']] ?? null;

            if ($product === null) {
                authResponse(
                    409,
                    'A reserved product is missing.'
                );
            }

            $expiryDate = $product[8]['expiryDate'] ?? '';

            if ($expiryDate !== '' && $expiryDate < $today) {
                authResponse(
                    422,
                    'This reservation contains an expired product. Please cancel the order.'
                );
            }
        }
    }

    // Cancel order
    if ($status === 'Cancelled') {

        $products = &$data['shop']['products'];

        foreach ($order['items'] as $line) {

            $product = array_search(
                $line['id'],
                array_column($products, 6),
                true
            );

            if ($product === false) {
                authResponse(409, 'A product is missing. Restore it before cancelling this order.');
            }

            // Return stock
            $products[$product][3] += $line['quantity'];
        }

    } elseif ($status === 'Completed') {

        $records = &$data['shop']['records'];

        $date = manilaNow()->format('Y-m-d');
        $name = $order['customer'];

        foreach ($records['Customers'] as &$customer) {

            if (($customer[8] ?? null) !== $order['customerId']) continue;

            $name = $customer[0];

            $customer[5] = round(
                ($customer[5] ?? 0) + $order['total'],
                2
            );

            $customer[6] = $date;

            break;
        }

        unset($customer);

        $details = implode(
            ', ',
            array_map(
                static fn(array $line): string =>
                    $line['quantity'] . ' × ' . $line['name'],
                $order['items']
            )
        );

        // Save sales report
        array_unshift($records['Reports'], [
            $id,
            $name,
            $date,
            $details,
            $order['total']
        ]);
    }

    $order['status'] = $status;

    $data['revision']++;

    return 'Order ' . strtolower($status) . '.';
}

function displayPickupOrder(array $order): array
{
    if ($order['status'] === 'Awaiting pickup') {
        $order['status'] = 'Pending acceptance';
    }

    return $order;
}
