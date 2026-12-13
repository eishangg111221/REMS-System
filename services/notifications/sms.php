<?php
declare(strict_types=1);

function remsMobile(mixed $value): ?string {
    if (!is_string($value) || strlen($value) > 30) return null;
    $value = preg_replace('/[\s-]+/', '', trim($value));
    return preg_match('/\A(?:\+63|63|0)?(9[0-9]{9})\z/', $value, $m) ? '+63'.$m[1] : null;
}
function remsSmsConfigured(): bool {
    return function_exists('curl_init') && (bool)getenv('REMS_SMS_URL') && (bool)getenv('REMS_SMS_USER') && (bool)getenv('REMS_SMS_PASSWORD');
}
// queued means accepted by the gateway, not delivered. Never retry uncertain POSTs automatically.
function remsSubmitSms(string $phone, string $text, int $ttl = 3600): string {
    if (!remsSmsConfigured() || remsMobile($phone) !== $phone) return 'failed';
    $url = rtrim((string)getenv('REMS_SMS_URL'), '/');
    $parts = parse_url($url);
    $ip = $parts['host'] ?? '';
    if (($parts['scheme'] ?? '') !== 'http' || !filter_var($ip,FILTER_VALIDATE_IP,FILTER_FLAG_IPV4) || !preg_match('/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2[0-9]|3[01])\.)/', $ip) || ($parts['port'] ?? 0) !== 8080 || isset($parts['user'],$parts['pass']) || !empty($parts['path']) || isset($parts['query']) || isset($parts['fragment'])) return 'failed';
    try {
        $ch = curl_init($url.'/message');
        curl_setopt_array($ch, [CURLOPT_POST=>true,CURLOPT_RETURNTRANSFER=>true,CURLOPT_CONNECTTIMEOUT=>4,CURLOPT_TIMEOUT=>10,CURLOPT_FOLLOWLOCATION=>false,CURLOPT_PROXY=>'',CURLOPT_HTTPAUTH=>CURLAUTH_BASIC,CURLOPT_USERPWD=>getenv('REMS_SMS_USER').':'.getenv('REMS_SMS_PASSWORD'),CURLOPT_HTTPHEADER=>['Content-Type: application/json'],CURLOPT_POSTFIELDS=>json_encode(['textMessage'=>['text'=>$text],'phoneNumbers'=>[$phone],'ttl'=>$ttl,'withDeliveryReport'=>true],JSON_THROW_ON_ERROR)]);
        $response = curl_exec($ch); $status = curl_getinfo($ch,CURLINFO_RESPONSE_CODE); curl_close($ch);
        if ($response === false) return 'unknown';
        if ($status >= 400 && $status < 500) return 'failed';
        if ($status < 200 || $status >= 300) return 'unknown';
        $result = json_decode($response,true);
        if (!is_array($result) || empty($result['id'])) return 'unknown';
        return in_array($result['state'] ?? '', ['Pending','Processed','Sent','Delivered'],true) ? 'queued' : 'failed';
    } catch (Throwable $e) { return 'unknown'; }
}
function remsRequestCustomerSmsOtp(string $username): never {
    $input = shopInput('contact',1000); $phone = remsMobile($input['phone'] ?? null);
    if ($phone === null) authResponse(422,'Enter a valid Philippine mobile number.');
    if (!remsSmsConfigured()) authResponse(503,'SMS verification is unavailable. Please use email or try again later.');
    $now = time();
    $rate = withShopData(true, static function(array &$data) use ($username,$phone,$now): array { return remsReserveOtpRate($data,$username,'sms:'.$phone,$now); });
    if (!$rate['allowed']) authResponse(429,'Please wait before requesting another verification code.');
    unset($_SESSION['remsPetSmsOtp']);
    $code = (string)random_int(100000,999999);
    $status = remsSubmitSms($phone,"REMS verification code: $code. Valid for 5 minutes. Do not share this code.",300);
    if ($status !== 'queued') authResponse(503,'SMS submission could not be confirmed. Please try again later or use email.');
    $_SESSION['remsPetSmsOtp'] = ['username'=>strtolower($username),'phone'=>$phone,'hash'=>password_hash($code,PASSWORD_DEFAULT),'expires'=>time()+300,'attempts'=>0];
    authResponse(200,'',['notice'=>'SMS code requested. Check your phone. If it does not arrive, try again after 60 seconds.']);
}
function remsCheckCustomerSmsOtp(string $username,string $phone,mixed $code): void {
    $otp = $_SESSION['remsPetSmsOtp'] ?? null;
    if (!is_array($otp) || $otp['username'] !== strtolower($username) || $otp['phone'] !== $phone || $otp['expires'] <= time() || $otp['attempts'] >= 5) authResponse(422,'Request a new SMS verification code first.');
    $_SESSION['remsPetSmsOtp']['attempts']++;
    if (!is_string($code) || !preg_match('/\A[0-9]{6}\z/',$code) || !password_verify($code,$otp['hash'])) authResponse(422,'Incorrect SMS verification code.');
}
function remsVerifiedPetPhone(array $data,string $username,string $pet): ?string {
    $contact = $data['customerAccounts'][strtolower($username)]['petNotifications'][strtolower($pet)] ?? [];
    return ($contact['method'] ?? '') === 'sms' && ($contact['verified'] ?? false) === true ? remsMobile($contact['phone'] ?? null) : null;
}
function remsVerifyExistingPetSms(array &$data,string $username): string {
    $input = shopInput('contact',1500); $pet = $input['pet'] ?? null;
    if (!is_string($pet) || strlen($pet)>400) authResponse(422,'Choose a registered pet.');
    $owner = customerIdentity($data,$username)[0]; $found = false;
    foreach ($data['shop']['records']['Pets'] ?? [] as $row) if (($row[1]??null)===$owner && ($row[0]??null)===$pet) { $found=true; break; }
    if (!$found) authResponse(404,'Pet not found in your account.');
    $account = &$data['customerAccounts'][strtolower($username)]; $key=strtolower($pet);
    $contact=$account['petNotifications'][$key]??[]; $phone=remsMobile($contact['phone']??null);
    if (($contact['method']??'')!=='sms' || $phone===null) authResponse(422,'This pet has no valid saved mobile number.');
    remsCheckCustomerSmsOtp($username,$phone,$input['code']??null);
    $account['petNotifications'][$key]['verified']=true; $data['revision']++;
    return 'Pet mobile number verified successfully.';
}
function remsPetRegistrationSms(string $phone,string $pet): array {
    return ['channel'=>'sms','recipient'=>$phone,'body'=>"REMS: Your pet $pet has been registered. Your mobile number is verified."];
}
function remsBookingSms(string $phone,array $row,bool $rescheduled): array {
    $service=$row[1]==='Pet Hotel Check-in'?'Pet Hotel':'Grooming';
    $body='REMS: '.$service.($rescheduled?' rescheduled and confirmed.':' confirmed.').' Ref: '.$row[6].'. '.$row[2].' '.$row[3].' (PH time).';
    if ($service==='Pet Hotel' && !empty($row[8]['checkoutDate'])) $body.=' Check-out: '.$row[8]['checkoutDate'].'.';
    return ['channel'=>'sms','recipient'=>$phone,'body'=>$body];
}
