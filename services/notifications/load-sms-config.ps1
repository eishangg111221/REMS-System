# Local SMSGate configuration; credentials stay outside the repository.
foreach ($name in @('REMS_SMS_URL','REMS_SMS_USER','REMS_SMS_PASSWORD')) { Remove-Item "Env:$name" -ErrorAction SilentlyContinue }
try {
    $private = Join-Path $env:LOCALAPPDATA 'REMS'
    $smsCredential = Import-Clixml (Join-Path $private 'sms-credentials.xml') -ErrorAction Stop
    $smsAddress = (Get-Content -LiteralPath (Join-Path $private 'sms-address.txt') -Raw -ErrorAction Stop).Trim()
    if ($smsCredential -isnot [Management.Automation.PSCredential] -or !$smsCredential.GetNetworkCredential().Password -or $smsAddress -notmatch '^http://(?:10\.|192\.168\.|172\.(?:1[6-9]|2[0-9]|3[01])\.)[0-9.]+:8080$') { throw 'Invalid SMS configuration' }
    $env:REMS_SMS_URL = $smsAddress
    $env:REMS_SMS_USER = $smsCredential.UserName
    $env:REMS_SMS_PASSWORD = $smsCredential.GetNetworkCredential().Password
    Write-Host 'REMS SMS Gateway Configured'
} catch { Write-Warning 'SMS configuration unavailable; email remains available.' }
