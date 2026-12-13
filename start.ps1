param(
    [string]$ListenAddress = "127.0.0.1"
)

Set-Location $PSScriptRoot

$credential = Import-Clixml "$env:LOCALAPPDATA\REMS\db-credentials.xml"

$env:REMS_DB_DSN = 'mysql:host=127.0.0.1;port=3306;dbname=rems_test_db;charset=utf8mb4'
$env:REMS_DB_USER = $credential.UserName
$env:REMS_DB_PASSWORD = $credential.GetNetworkCredential().Password

php -r "require 'modules/shared/backend/database.php'; echo remsDatabase()->query('SELECT DATABASE()')->fetchColumn(), PHP_EOL;"

if ($LASTEXITCODE -ne 0) {
    throw "Database connection failed."
}

# Email notification configuration
Remove-Item Env:REMS_MAIL_USER -ErrorAction SilentlyContinue
Remove-Item Env:REMS_MAIL_PASSWORD -ErrorAction SilentlyContinue
Remove-Item Env:REMS_MAIL_CA -ErrorAction SilentlyContinue
$mailPath = "$env:LOCALAPPDATA\REMS\mail-credentials.xml"

if (Test-Path $mailPath) {
    try {
        $mailCredential = Import-Clixml $mailPath -ErrorAction Stop
        if ($mailCredential -isnot [System.Management.Automation.PSCredential] -or
            $mailCredential.UserName -notmatch '^[^\s@]+@gmail\.com$' -or
            $mailCredential.GetNetworkCredential().Password.Replace(' ', '').Length -ne 16 -or
            !(Test-Path 'C:\laragon\etc\ssl\cacert.pem')) {
            throw 'Invalid mail configuration.'
        }

        $env:REMS_MAIL_USER = $mailCredential.UserName

        $env:REMS_MAIL_PASSWORD = $mailCredential.GetNetworkCredential().Password.Replace(" ", "")

        $env:REMS_MAIL_CA = "C:\laragon\etc\ssl\cacert.pem"

        Write-Host "REMS Email Service Configured" -ForegroundColor Green
    } catch {
        Remove-Item Env:REMS_MAIL_USER -ErrorAction SilentlyContinue
        Remove-Item Env:REMS_MAIL_PASSWORD -ErrorAction SilentlyContinue
        Remove-Item Env:REMS_MAIL_CA -ErrorAction SilentlyContinue
        Write-Warning "Email configuration unavailable."
    }
}

. (Join-Path $PSScriptRoot "services/notifications/load-sms-config.ps1")
php -S "${ListenAddress}:8081" router.php