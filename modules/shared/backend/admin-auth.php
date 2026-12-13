<?php
declare(strict_types=1);

require_once __DIR__ . '/../../../modules/staff/staff-auth.php';
require_once __DIR__ . '/shop-data-lib.php';
require_once __DIR__ . '/../../../modules/customer/customer-lib.php';
require_once __DIR__ . '/booking-workflow.php';
require_once __DIR__ . '/database.php';
require_once __DIR__ . '/../../../modules/super-admin/super-admin.php';

const ADMIN_FILE = __DIR__ . '/../../../admin.credentials.php';
const ADMIN_FILE_HEADER = "<?php http_response_code(404); exit; __halt_compiler();\n";

// Read Admin
function readAdmin($file): ?array
{
    rewind($file);
    $content = stream_get_contents($file);

    if ($content === '') {
        return null;
    }

    if ($content === false || !str_starts_with($content, ADMIN_FILE_HEADER)) {
        throw new RuntimeException('Invalid admin credential file.');
    }

    $admin = json_decode(
        substr($content, strlen(ADMIN_FILE_HEADER)),
        true,
        512,
        JSON_THROW_ON_ERROR
    );

    if (
        !isset($admin['username'], $admin['hash']) ||
        !is_string($admin['username']) ||
        !is_string($admin['hash'])
    ) {
        throw new RuntimeException('Invalid admin credential data.');
    }

    return $admin;
}

// Session
function startAdminSession(): void
{
    $path = str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/index.php'));

    session_name('REMSADMIN');

    $started = session_start([
        'use_strict_mode' => true,
        'cookie_httponly' => true,
        'cookie_secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
        'cookie_samesite' => 'Strict',
        'cookie_path' => rtrim($path, '/') . '/',
    ]);

    if (!$started) {
        http_response_code(503);
        exit('The admin session could not start. Check the Laragon PHP configuration.');
    }

    header('Cache-Control: no-store');

    $_SESSION['csrf'] ??= bin2hex(random_bytes(32));
}

// Check Admin setup
function adminIsConfigured(): bool
{
    return adminCredentials() !== null;
}

// Admin credentials
function adminCredentials(): ?array
{
    $database = remsDatabase();

    if ($database !== null) {
        return withDatabaseState(
            $database,
            'admin',
            false,
            'fileAdminCredentials',
            static fn(?array $admin): ?array => $admin
        );
    }

    return fileAdminCredentials();
}

// Local credentials
function fileAdminCredentials(): ?array
{
    if (!is_file(ADMIN_FILE)) {
        return null;
    }

    $file = fopen(ADMIN_FILE, 'rb');

    if ($file === false) {
        throw new RuntimeException('Cannot read admin credentials.');
    }

    try {
        if (!flock($file, LOCK_SH)) {
            throw new RuntimeException('Cannot lock admin credentials.');
        }

        return readAdmin($file);

    } finally {
        fclose($file);
    }
}

// Create first Admin
function createAdmin(string $username, string $password): bool
{
    $database = remsDatabase();

    if ($database !== null) {
        return withDatabaseState(
            $database,
            'admin',
            true,
            'fileAdminCredentials',
            static function (?array &$admin) use ($username, $password): bool {
                if ($admin !== null) {
                    return false;
                }

                $admin = [
                    'username' => $username,
                    'hash' => password_hash($password, PASSWORD_DEFAULT)
                ];

                return true;
            }
        );
    }

    $file = fopen(ADMIN_FILE, 'c+b');

    if ($file === false) {
        throw new RuntimeException('Cannot open admin credentials.');
    }

    try {
        if (!flock($file, LOCK_EX)) {
            throw new RuntimeException('Cannot lock admin credentials.');
        }

        if (readAdmin($file) !== null) {
            return false;
        }

        $content = ADMIN_FILE_HEADER . json_encode([
            'username' => $username,
            'hash' => password_hash($password, PASSWORD_DEFAULT),
        ], JSON_THROW_ON_ERROR);

        if (fwrite($file, $content) !== strlen($content) || !fflush($file)) {
            ftruncate($file, 0);
            throw new RuntimeException('Cannot save admin credentials.');
        }

        return true;

    } finally {
        fclose($file);
    }
}

// Get all Admin accounts
function adminAccountRecords(): array
{
    $admin = adminCredentials();

    if ($admin === null) {
        return [];
    }

    return array_merge(
        [
            [
                'username' => $admin['username'],
                'hash' => $admin['hash']
            ]
        ],
        $admin['additional'] ?? []
    );
}

// Verify Admin login
function verifyAdmin(string $username, string $password): ?string
{
    foreach (adminAccountRecords() as $admin) {
        if (
            strcasecmp($admin['username'], $username) === 0 &&
            password_verify($password, $admin['hash'])
        ) {
            return $admin['username'];
        }
    }

    return null;
}

// Check duplicate username
function remsUsernameInUse(string $username): bool
{
    // Check Admin
    foreach (adminAccountRecords() as $admin) {
        if (strcasecmp($admin['username'], $username) === 0) {
            return true;
        }
    }

    // Check Staff
    if (isset(staffAccounts()[strtolower($username)])) {
        return true;
    }

    // Check Super Admin
    if (is_file(SUPER_ADMIN_FILE)) {

        $file = fopen(SUPER_ADMIN_FILE, 'rb');

        if ($file === false) {
            throw new RuntimeException('Cannot read Super Admin credentials.');
        }

        try {
            if (!flock($file, LOCK_SH)) {
                throw new RuntimeException('Cannot lock Super Admin credentials.');
            }

            $super = readAdmin($file);

            if (
                $super !== null &&
                strcasecmp($super['username'], $username) === 0
            ) {
                return true;
            }

        } finally {
            fclose($file);
        }
    }

    // Check Customer
    $result = withShopData(
        false,
        static function (array $data) use ($username): array {

            foreach ($data['customerAccounts'] ?? [] as $customer) {

                if (strcasecmp($customer['username'], $username) === 0) {
                    return ['used' => true];
                }
            }

            return ['used' => false];
        }
    );

    return $result['used'];
}

// Lock account creation
function lockRemsAccountCreation(): void
{
    $db = remsDatabase();

    if ($db === null) {
        return;
    }

    $result = $db->query(
        "SELECT GET_LOCK('REMS.account-creation', 10)"
    );

    $locked = (int) $result->fetchColumn() === 1;

    $result->closeCursor();

    if (!$locked) {
        authResponse(503, 'Account management is busy. Try again.');
    }

    register_shutdown_function(
        static function () use ($db): void {
            try {
                if ($db->inTransaction()) {
                    $db->rollBack();
                }

                $db->query(
                    "SELECT RELEASE_LOCK('REMS.account-creation')"
                )->closeCursor();

            } catch (Throwable $error) {
                error_log('REMS account lock: ' . $error->getMessage());
            }
        }
    );
}

// Add Admin
function handleAdditionalAdminRequest(): never
{
    // Super Admin only
    if (!isset($_SESSION['super_admin'])) {
        authResponse(403, 'Only the Super Admin can add administrators.');
    }

    $db = remsDatabase();

    if ($db === null) {
        authResponse(503, 'Start REMS with its MySQL connection.');
    }

    $username = $_POST['username'] ?? '';
    $password = $_POST['password'] ?? '';

    if (
        !is_string($username) ||
        !is_string($password) ||
        strlen($password) > 72 ||
        str_contains($password, "\0")
    ) {
        authResponse(422, 'Enter a valid username and password.');
    }

    $username = trim($username);

    validateNewCredentials($username, $password);

    // Check duplicate username
    if (remsUsernameInUse($username)) {
        authResponse(409, 'That username is already used.');
    }

    // Save new Admin
    $created = withDatabaseState(
        $db,
        'admin',
        true,
        'fileAdminCredentials',
        static function (?array &$admin) use ($username, $password): bool {

            if ($admin === null) {
                return false;
            }

            foreach (
                array_merge([$admin], $admin['additional'] ?? [])
                as $existing
            ) {
                if (strcasecmp($existing['username'], $username) === 0) {
                    return false;
                }
            }

            $admin['additional'][] = [
                'username' => $username,
                'hash' => password_hash($password, PASSWORD_DEFAULT)
            ];

            return true;
        }
    );

    if (!$created) {
        authResponse(
            409,
            'The original Admin must exist and the new username must be unique.'
        );
    }

    // Audit log
    try {
        withShopData(
            true,
            static function (array &$data) use ($username): array {

                recordShopAudit(
                    $data,
                    currentAccount(),
                    'User Management',
                    'Added administrator account ' . $username . '.'
                );

                return [];
            }
        );

    } catch (RuntimeException | JsonException $error) {
        error_log('REMS administrator audit: ' . $error->getMessage());
    }

    authResponse(200, 'Admin account created successfully.');
}

// JSON response
function authResponse(
    int $status,
    string $message = '',
    array $data = []
): never
{
    http_response_code($status);

    header('Content-Type: application/json; charset=utf-8');

    echo json_encode(
        ['message' => $message] + $data,
        JSON_THROW_ON_ERROR
    );

    exit;
}

// Validate credentials
function validateNewCredentials(string $username, string $password): void
{
    if (!preg_match('/\A[A-Za-z0-9._-]{3,32}\z/', $username)) {
        authResponse(
            422,
            'Use 3-32 letters, numbers, periods, underscores, or hyphens for the username.'
        );
    }

    if (preg_match_all('/./us', $password) < 12 || trim($password) === '') {
        authResponse(422, 'Choose a password with at least 12 characters.');
    }

    if ($password !== ($_POST['confirmation'] ?? '')) {
        authResponse(422, 'The passwords do not match.');
    }
}

// Authentication audit
function auditAuthentication(
    array $account,
    string $activity,
    string $status = 'Success'
): void
{
    try {
        withShopData(
            true,
            static function (array &$data) use ($account, $activity, $status): array {

                recordShopAudit(
                    $data,
                    $account,
                    'Authentication',
                    $activity,
                    $status
                );

                return [];
            }
        );

    } catch (RuntimeException | JsonException $error) {
        error_log('REMS sign-in audit: ' . $error->getMessage());
    }
}

// Handle requests
function handleAdminRequest(): void
{
    $action = $_POST['action'] ?? '';
    $csrf = $_POST['csrf'] ?? '';

    if (!is_string($csrf) || !hash_equals($_SESSION['csrf'], $csrf)) {
        authResponse(403, 'Your session expired. Refresh and try again.');
    }

    // Logout
    if ($action === 'logout') {
        $_SESSION = [];
        session_regenerate_id(true);

        header('Location: ./', true, 303);
        exit;
    }

    // Maintenance and account creation
    try {
        if ($action === 'set_maintenance') {
            handleMaintenanceChange();
        }

        if (in_array($action, [
            'setup',
            'create_admin',
            'create_staff',
            'customer_signup'
        ], true)) {
            lockRemsAccountCreation();
        }

        // Create Admin
        if ($action === 'create_admin') {
            handleAdditionalAdminRequest();
        }

        $staffAction = in_array($action, [
            'list_staff',
            'create_staff',
            'set_staff_status'
        ], true);

        if (isset($_SESSION['super_admin']) && !$staffAction) {
            authResponse(403, 'Use the Super Admin maintenance dashboard.');
        }

        if (
            $action !== 'login' &&
            !isset($_SESSION['super_admin']) &&
            maintenanceStatus()['system']['enabled']
        ) {
            authResponse(503, MAINTENANCE_NOTICE);
        }

    } catch (RuntimeException | JsonException $error) {

        error_log('REMS maintenance: ' . $error->getMessage());

        authResponse(
            503,
            'System maintenance controls are temporarily unavailable.'
        );
    }

    // Customer requests
    if (in_array($action, [
        'customer_signup',
        'customer_read',
        'customer_email_otp',
        'customer_verify_pet_email',
        'customer_sms_otp',
        'customer_verify_pet_sms',
        'customer_register_pet',
        'customer_book',
        'customer_order',
        'customer_admin_list',
        'customer_order_list',
        'customer_order_status',
        'customer_booking_status',
        'customer_read_notifications'
    ], true)) {

        try {
            if ($action === 'customer_signup') {
                handleCustomerSignup();
            }

            handleCustomerPortal($action);

        } catch (RuntimeException | JsonException | ValueError $error) {

            error_log('REMS customer portal: ' . $error->getMessage());

            authResponse(
                500,
                'The customer portal is temporarily unavailable.'
            );
        }
    }

    // Shop requests
    if (in_array($action, [
        'shop_read',
        'shop_status',
        'staff_record_save',
        'shop_save',
        'sale_complete',
        'sale_receipt_download',
        'audit_read'
    ], true)) {

        try {
            handleShopRequest($action);

        } catch (RuntimeException | JsonException | ValueError $error) {

            error_log('REMS shop data: ' . $error->getMessage());

            authResponse(
                500,
                'Shop records are temporarily unavailable.'
            );
        }
    }

    // Staff requests
    if ($staffAction) {

        try {
            handleStaffAccountRequest($action);

        } catch (RuntimeException | JsonException | ValueError $error) {

            error_log('REMS staff accounts: ' . $error->getMessage());

            authResponse(
                500,
                'Staff accounts are temporarily unavailable.'
            );
        }
    }

    if ($action !== 'login' && $action !== 'setup') {
        authResponse(400, 'Unknown sign-in action.');
    }

    $username = $_POST['username'] ?? '';
    $password = $_POST['password'] ?? '';

    if (
        !is_string($username) ||
        !is_string($password) ||
        strlen($password) > 72 ||
        str_contains($password, "\0")
    ) {
        authResponse(422, 'Enter a valid username and password.');
    }

    $username = trim($username);

    // Login
    try {
        $staff = null;
        $customer = null;
        $superAdmin = null;

        // First Admin setup
        if ($action === 'setup') {

            validateNewCredentials($username, $password);

            if (
                adminIsConfigured() ||
                remsUsernameInUse($username) ||
                !createAdmin($username, $password)
            ) {
                authResponse(
                    409,
                    'An admin already exists or the username is already used.'
                );
            }

        } else {

            $now = time();

            if (($_SESSION['retry_at'] ?? 0) > $now) {
                authResponse(
                    429,
                    'Too many attempts. Wait one minute and try again.'
                );
            }

            // Super Admin
            $superAdmin = verifySuperAdmin($username, $password);

            if (
                $superAdmin === null &&
                maintenanceStatus()['system']['enabled']
            ) {
                $_SESSION['attempts'] =
                    ($_SESSION['attempts'] ?? 0) + 1;

                if ($_SESSION['attempts'] >= 5) {

                    $_SESSION['attempts'] = 0;
                    $_SESSION['retry_at'] = $now + 60;
                }

                authResponse(503, MAINTENANCE_NOTICE);
            }

            // Admin
            $verified = $superAdmin ?? verifyAdmin(
                $username,
                $password
            );

            // Staff
            if ($verified === null) {

                $candidate =
                    staffAccounts()[strtolower($username)] ?? null;

                if (
                    $candidate &&
                    $candidate['active'] &&
                    password_verify($password, $candidate['hash'])
                ) {
                    $staff = $candidate;
                    $verified = $candidate['username'];
                }
            }

            // Customer
            if ($verified === null) {

                $customer = verifyCustomer(
                    $username,
                    $password
                );

                $verified = $customer['username'] ?? null;
            }

            // Invalid login
            if ($verified === null) {

                $_SESSION['attempts'] =
                    ($_SESSION['attempts'] ?? 0) + 1;

                if ($_SESSION['attempts'] >= 5) {

                    $_SESSION['attempts'] = 0;
                    $_SESSION['retry_at'] = $now + 60;

                    auditAuthentication(
                        [
                            'username' => 'System',
                            'role' => 'system'
                        ],
                        'Failed sign-in attempts reached the retry limit.',
                        'Warning'
                    );
                }

                authResponse(
                    401,
                    'The username or password is incorrect.'
                );
            }

            $username = $verified;
        }

        // Renew session
        if (!session_regenerate_id(true)) {
            throw new RuntimeException('Cannot rotate the admin session.');
        }

        $_SESSION = [
            'csrf' => bin2hex(random_bytes(32))
        ];

        // Assign role
        if ($superAdmin !== null) {

            $_SESSION['super_admin'] = $superAdmin;

        } elseif ($customer) {

            $_SESSION['customer'] = $customer;

        } elseif ($staff) {

            $_SESSION['staff'] = $staff['username'];
            $_SESSION['staff_version'] = $staff['version'];

        } else {

            $_SESSION['admin'] = $username;
        }

        auditAuthentication(
            currentAccount(),
            'Signed in successfully.'
        );

        authResponse(200);

    } catch (RuntimeException | JsonException | ValueError $error) {

        error_log('REMS authentication: ' . $error->getMessage());

        authResponse(
            500,
            'Sign-in is temporarily unavailable. Check the Laragon PHP logs.'
        );
    }
}