<?php
// Super Admin user management
if (empty($isSuperAdmin)) {
    http_response_code(404);
    exit;
}

$escape = static fn(string $value): string => htmlspecialchars($value, ENT_QUOTES, 'UTF-8');

try {
    $administrators = adminAccountRecords();
    $customers = withShopData(false, static fn(array $data): array => array_values($data['customerAccounts'] ?? []));
    usort($customers, static fn(array $left, array $right): int => strcasecmp($left['username'], $right['username']));
} catch (RuntimeException | JsonException $error) {
    error_log('REMS Super Admin user list: ' . $error->getMessage());
    $administrators = null;
    $customers = null;
}
?>

<h1>User Management</h1>

<?php require __DIR__ . '/../../shared/views/staff-accounts.php'; ?>
<?php require __DIR__ . '/../../shared/views/staff-account-dialog.php'; ?>

<!-- Administrator Accounts -->
<section class="staff-accounts" aria-labelledby="administrator-accounts-heading">

    <h2 id="administrator-accounts-heading">Administrator Accounts</h2>

    <div class="staff-account-row">
        <strong><?= $escape($account['username']) ?></strong>
        <span>Super Admin</span>
        <span class="operation-badge active">Active</span>
    </div>

    <?php if ($administrators === null): ?>

        <p role="alert">Administrator accounts are temporarily unavailable.</p>

    <?php else: ?>

        <?php foreach ($administrators as $administrator): ?>

            <div class="staff-account-row">
                <strong><?= $escape($administrator['username']) ?></strong>
                <span>Administrator</span>
                <span class="operation-badge active">Active</span>
            </div>

        <?php endforeach; ?>

        <?php if (!$administrators): ?>
            <p>No administrator accounts yet.</p>
        <?php else: ?>
            <button type="button" class="primary" id="open-admin-account">
                + Add Admin
            </button>
        <?php endif; ?>

    <?php endif; ?>

    <p id="admin-account-message" role="status"></p>

</section>

<!-- Add Admin Dialog -->
<dialog id="admin-account-dialog" aria-labelledby="admin-account-title">

    <button type="button" class="close" aria-label="Close">&times;</button>

    <h2 id="admin-account-title">Create Admin Account</h2>

    <form id="admin-account-form" method="post">

        <input type="hidden" name="csrf" value="<?= $escape((string) $_SESSION['csrf']) ?>">
        <input type="hidden" name="action" value="create_admin">

        <label>
            Username
            <input
                name="username"
                autocomplete="off"
                minlength="3"
                maxlength="32"
                pattern="[A-Za-z0-9._\-]+"
                placeholder="Enter username"
                required>
        </label>

        <label>
            Password
            <input
                name="password"
                type="password"
                autocomplete="new-password"
                minlength="12"
                maxlength="72"
                placeholder="Minimum 12 characters"
                required>
        </label>

        <label>
            Confirm Password
            <input
                name="confirmation"
                type="password"
                autocomplete="new-password"
                minlength="12"
                maxlength="72"
                placeholder="Confirm password"
                required>
        </label>

        <p id="admin-account-error" role="alert"></p>

        <button type="submit" class="primary">
            Create Admin Account
        </button>

    </form>

</dialog>

<!-- Customer Accounts -->
<section class="staff-accounts" aria-labelledby="customer-accounts-heading">

    <h2 id="customer-accounts-heading">Customer Accounts</h2>

    <?php if ($customers === null): ?>

        <p role="alert">Account details are temporarily unavailable.</p>

    <?php elseif (!$customers): ?>

        <p>No customer accounts yet.</p>

    <?php else: ?>

        <div class="maintenance-history-table">

            <table aria-labelledby="customer-accounts-heading">

                <thead>
                    <tr>
                        <th scope="col">Username</th>
                        <th scope="col">Name</th>
                        <th scope="col">Email</th>
                    </tr>
                </thead>

                <tbody>

                    <?php foreach ($customers as $customer): ?>

                        <tr>
                            <td><?= $escape($customer['username']) ?></td>
                            <td><?= $escape($customer['name']) ?></td>
                            <td><?= $escape($customer['email']) ?></td>
                        </tr>

                    <?php endforeach; ?>

                </tbody>

            </table>

        </div>

    <?php endif; ?>

</section>

<script src="assets/js/super-admin/admin-accounts.js" defer></script>