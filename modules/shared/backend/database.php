<?php
// Optional MySQL persistence for the admin, staff and shop state groups.
declare(strict_types=1);

// Database connection
function remsDatabase(): ?PDO
{
    static $database = null;
    $dsn = getenv('REMS_DB_DSN');
    if ($dsn === false || $dsn === '') return null;

    return $database ??= new PDO(
        $dsn,
        getenv('REMS_DB_USER') ?: '',
        (string) getenv('REMS_DB_PASSWORD'),
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_EMULATE_PREPARES => false]
    );
}

// Database state
function withDatabaseState(PDO $database, string $name, bool $write, callable $import, callable $operation): mixed
{
    $exists = $database->prepare('SELECT 1 FROM rems_state WHERE name = ?');
    $exists->execute([$name]);
    $initialized = $exists->fetchColumn() !== false;
    $exists->closeCursor();

    if (!$initialized) {
        $seed = $database->prepare('INSERT INTO rems_state (name, payload) VALUES (?, ?) ON DUPLICATE KEY UPDATE name = name');
        $seed->execute([$name, json_encode($import(), JSON_THROW_ON_ERROR)]);
    }

    // Transaction
    $database->beginTransaction();

    try {
        $select = $database->prepare('SELECT payload FROM rems_state WHERE name = ? FOR UPDATE');
        $select->execute([$name]);
        $payload = $select->fetchColumn();
        $select->closeCursor();

        if ($payload === false) throw new RuntimeException('Database state is missing.');

        $state = json_decode($payload, true, 512, JSON_THROW_ON_ERROR);
        $result = $operation($state);

        if ($write) {
            $update = $database->prepare('UPDATE rems_state SET payload = ? WHERE name = ?');
            $update->execute([json_encode($state, JSON_THROW_ON_ERROR), $name]);

            // Sync additional Admin accounts
            if ($name === 'admin' && is_array($state) && isset($state['additional'])) {
                syncAdditionalAdmins($database, $state);
            }
        }

        $database->commit();
        return $result;

    } catch (Throwable $error) {
        if ($database->inTransaction()) $database->rollBack();
        throw $error;
    }
}

// Multiple Admin accounts
function syncAdditionalAdmins(PDO $database, array $state): void
{
    $accounts = $state['additional'] ?? [];

    if (!is_array($accounts)) {
        throw new RuntimeException('Invalid administrator account data.');
    }

    // Retain original Admin
    $database->exec('DELETE FROM admin_accounts WHERE source_row > 1');

    $insert = $database->prepare('INSERT INTO admin_accounts (source_row, username) VALUES (?, ?)');

    foreach (array_values($accounts) as $index => $admin) {
        if (!is_array($admin) || !isset($admin['username']) || !is_string($admin['username']) || trim($admin['username']) === '') {
            throw new RuntimeException('Invalid administrator username.');
        }

        $insert->execute([
            $index + 2,
            $admin['username']
        ]);
    }
}