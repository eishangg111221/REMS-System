param([string]$PhpExe='php.exe')
$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$private=Join-Path $env:LOCALAPPDATA 'REMS'
$log=Join-Path $private 'booking-deadline-worker.log'
try {
    $db=Import-Clixml (Join-Path $private 'db-credentials.xml')
    if ($db -isnot [Management.Automation.PSCredential]) { throw 'Invalid database credentials.' }
    $env:REMS_DB_DSN='mysql:host=127.0.0.1;port=3306;dbname=rems_test_db;charset=utf8mb4'
    $env:REMS_DB_USER=$db.UserName
    $env:REMS_DB_PASSWORD=$db.GetNetworkCredential().Password
    & $PhpExe 'database/process-booking-deadlines.php'
    if ($LASTEXITCODE -ne 0) { throw 'Deadline processor failed.' }
    Set-Content -LiteralPath $log -Value "$(Get-Date -Format s) Deadline check successful."
} catch {
    Set-Content -LiteralPath $log -Value "$(Get-Date -Format s) Deadline check failed."
    exit 1
} finally {
    foreach ($name in @('REMS_DB_DSN','REMS_DB_USER','REMS_DB_PASSWORD')) { Remove-Item "Env:$name" -ErrorAction SilentlyContinue }
}

