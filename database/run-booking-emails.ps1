param([string]$PhpExe = 'php.exe')
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$private = Join-Path $env:LOCALAPPDATA 'REMS'
$log = Join-Path $private 'booking-email-worker.log'
$lock = $null
$exitCode = 0
try {
    # Same Windows user as the existing DPAPI-encrypted credentials.
    $lock = [IO.File]::Open((Join-Path $private 'booking-email-worker.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
    $db = Import-Clixml (Join-Path $private 'db-credentials.xml')
    $mail = Import-Clixml (Join-Path $private 'mail-credentials.xml')
    if ($db -isnot [Management.Automation.PSCredential] -or $mail -isnot [Management.Automation.PSCredential]) { throw 'Invalid credentials' }
    $env:REMS_DB_DSN = 'mysql:host=127.0.0.1;port=3306;dbname=rems_test_db;charset=utf8mb4'
    $env:REMS_DB_USER = $db.UserName
    $env:REMS_DB_PASSWORD = $db.GetNetworkCredential().Password
    $env:REMS_MAIL_USER = $mail.UserName
    $env:REMS_MAIL_PASSWORD = $mail.GetNetworkCredential().Password.Replace(' ', '')
    $env:REMS_MAIL_CA = 'C:\laragon\etc\ssl\cacert.pem'
    if ($env:REMS_MAIL_PASSWORD.Length -ne 16 -or !(Test-Path $env:REMS_MAIL_CA)) { throw 'Invalid mail configuration' }
    $env:REMS_HOTEL_CAPACITY = '5'
    . (Join-Path (Get-Location).Path 'services/notifications/load-sms-config.ps1')
    $output = @(& $PhpExe 'database/process-booking-emails.php')
    if ($LASTEXITCODE -ne 0) { throw 'Worker failed' }
    $summary = @($output | Where-Object { $_ -match '^REMS booking email worker: sent=\d+ failed=\d+ smsQueued=\d+ smsUnknown=\d+$' })
    Set-Content -LiteralPath $log -Value "$(Get-Date -Format s) $summary"
    $summary
} catch {
    Write-Warning 'Booking email worker unavailable. Check MySQL, PHP and encrypted mail configuration.'
    $exitCode = 1
    if ($null -ne $lock) { Set-Content -LiteralPath $log -Value "$(Get-Date -Format s) Worker failed." -ErrorAction SilentlyContinue }
} finally {
    foreach ($name in @('REMS_DB_DSN','REMS_DB_USER','REMS_DB_PASSWORD','REMS_MAIL_USER','REMS_MAIL_PASSWORD','REMS_MAIL_CA','REMS_HOTEL_CAPACITY')) { Remove-Item "Env:$name" -ErrorAction SilentlyContinue }
    if ($null -ne $lock) { $lock.Dispose() }
}
exit $exitCode
