<?php
/**
 * Bezpečnostné e-maily: overenie e-mailu, upozornenie na prihlásenie z nového zariadenia,
 * upozornenia pre adminov (nová registrácia, zablokovaný účet), prihlásenie jednorazovým odkazom.
 */
declare(strict_types=1);

require_once __DIR__ . '/mail.php';

const DEVICE_COOKIE = 'pl_dev';

function app_name(): string
{
    return (string)(player_config()['app_name'] ?? 'Player');
}

function user_row(int $uid): ?array
{
    $st = db()->prepare('SELECT id, username, email, email_verified, is_admin FROM ' . t('users') . ' WHERE id = ?');
    $st->execute([$uid]);
    return $st->fetch() ?: null;
}

/** Jednorazový token do e-mailu (overenie / prihlásenie). Vráti token (v DB je len jeho hash). */
function email_token_create(int $uid, string $kind, string $email, int $minutes): string
{
    $token = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
    db()->prepare('INSERT INTO ' . t('email_tokens') . " (user_id, kind, email, token_hash, ip, created_at, expires_at) VALUES (?, ?, ?, ?, ?, NOW(), NOW() + INTERVAL $minutes MINUTE)")
        ->execute([$uid, $kind, $email, hash('sha256', $token), client_ip()]);
    return $token;
}

function email_token_use(string $token, string $kind): ?array
{
    if (!preg_match('/^[A-Za-z0-9_-]{40,60}$/', $token)) {
        return null;
    }
    $st = db()->prepare('SELECT * FROM ' . t('email_tokens') . ' WHERE token_hash = ? AND kind = ? AND used_at IS NULL AND expires_at > NOW() LIMIT 1');
    $st->execute([hash('sha256', $token), $kind]);
    $r = $st->fetch();
    if (!$r) {
        return null;
    }
    $up = db()->prepare('UPDATE ' . t('email_tokens') . ' SET used_at = NOW() WHERE id = ? AND used_at IS NULL');
    $up->execute([$r['id']]);
    return $up->rowCount() ? $r : null;
}

/** Počet tokenov daného druhu za poslednú hodinu (limit proti zneužitiu). */
function email_token_recent(int $uid, string $kind): int
{
    $st = db()->prepare('SELECT COUNT(*) FROM ' . t('email_tokens') . ' WHERE user_id = ? AND kind = ? AND created_at > NOW() - INTERVAL 1 HOUR');
    $st->execute([$uid, $kind]);
    return (int)$st->fetchColumn();
}

// ---------------------------------------------------------------- overenie e-mailu

/** Nastaví e-mail používateľa (neoverený) a pošle overovací odkaz. Vráti text pre používateľa. */
function user_email_set(int $uid, string $email, bool $send = true): string
{
    $u = user_row($uid);
    if (!$u) {
        return '';
    }
    $same = $email !== '' && strcasecmp((string)$u['email'], $email) === 0;
    if ($same && (int)$u['email_verified'] === 1) {
        return 'E-mail je overený.';
    }
    db()->prepare('UPDATE ' . t('users') . ' SET email = ?, email_verified = 0 WHERE id = ?')->execute([$email !== '' ? $email : null, $uid]);
    if ($email === '') {
        return 'E-mail odstránený.';
    }
    if (!$send || !mail_enabled()) {
        return 'E-mail uložený.';
    }
    return email_verify_send($uid) ? 'E-mail uložený – poslali sme naň overovací odkaz.' : 'E-mail uložený, overovací e-mail sa nepodarilo poslať.';
}

function email_verify_send(int $uid): bool
{
    $u = user_row($uid);
    if (!$u || !filter_var((string)$u['email'], FILTER_VALIDATE_EMAIL) || !mail_enabled() || email_token_recent($uid, 'verify') >= 5) {
        return false;
    }
    $token = email_token_create($uid, 'verify', (string)$u['email'], 24 * 60);
    $url = app_public_url() . 'verify.php?token=' . $token;
    $intro = "Dobrý deň, {$u['username']},\n\npotvrďte, prosím, že táto adresa patrí k vášmu účtu v aplikácii " . app_name() . '. Len na overený e-mail vám vieme poslať obnovenie hesla alebo prihlasovací odkaz. Odkaz platí 24 hodín.';
    try {
        send_mail((string)$u['email'], 'Overenie e-mailu – ' . app_name(), $intro . "\n\n" . $url, mail_html('Overenie e-mailu', $intro, 'Overiť e-mail', $url, 'Ak ste o nič nežiadali, e-mail ignorujte.'));
        return true;
    } catch (Throwable $e) {
        error_log('[player] overovací e-mail: ' . $e->getMessage());
        return false;
    }
}

function email_verify_complete(string $token): ?array
{
    $r = email_token_use($token, 'verify');
    if (!$r) {
        return null;
    }
    $st = db()->prepare('UPDATE ' . t('users') . ' SET email_verified = 1 WHERE id = ? AND email = ?');
    $st->execute([$r['user_id'], $r['email']]);
    return $st->rowCount() || (($u = user_row((int)$r['user_id'])) && $u['email'] === $r['email'] && $u['email_verified']) ? user_row((int)$r['user_id']) : null;
}

// ---------------------------------------------------------------- nové zariadenie

function device_cookie_hash(): ?string
{
    $c = (string)($_COOKIE[DEVICE_COOKIE] ?? '');
    return preg_match('/^[A-Za-z0-9_-]{30,60}$/', $c) ? hash('sha256', $c) : null;
}

function device_cookie_ensure(): string
{
    $h = device_cookie_hash();
    if ($h) {
        return $h;
    }
    $v = rtrim(strtr(base64_encode(random_bytes(24)), '+/', '-_'), '=');
    setcookie(DEVICE_COOKIE, $v, ['expires' => time() + 5 * 365 * 86400, 'path' => base_path(), 'secure' => is_https(), 'httponly' => true, 'samesite' => 'Lax']);
    $_COOKIE[DEVICE_COOKIE] = $v;
    return hash('sha256', $v);
}

function ua_short(string $ua): string
{
    $b = preg_match('/Edg\//', $ua) ? 'Edge' : (preg_match('/OPR\//', $ua) ? 'Opera' : (preg_match('/Firefox\//', $ua) ? 'Firefox' : (preg_match('/Chrome\//', $ua) ? 'Chrome' : (preg_match('/Safari\//', $ua) ? 'Safari' : 'Prehliadač'))));
    $os = preg_match('/Android/', $ua) ? 'Android' : (preg_match('/iPhone|iPad/', $ua) ? 'iOS' : (preg_match('/Windows/', $ua) ? 'Windows' : (preg_match('/Mac OS X/', $ua) ? 'macOS' : (preg_match('/Linux/', $ua) ? 'Linux' : ''))));
    return trim("$b $os");
}

/** Po každom prihlásení: zapamätá zariadenie; ak je nové, pošle upozornenie (ak to používateľ nevypol). */
function security_after_login(int $uid, string $method = 'heslo'): void
{
    try {
        $h = device_cookie_ensure();
        $ua = mb_substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 255);
        $st = db()->prepare('SELECT COUNT(*) FROM ' . t('known_devices') . ' WHERE user_id = ?');
        $st->execute([$uid]);
        $any = (int)$st->fetchColumn() > 0;
        $st = db()->prepare('SELECT 1 FROM ' . t('known_devices') . ' WHERE user_id = ? AND dev_hash = ?');
        $st->execute([$uid, $h]);
        $known = (bool)$st->fetchColumn();
        db()->prepare('INSERT INTO ' . t('known_devices') . ' (user_id, dev_hash, user_agent, ip, first_at, last_at) VALUES (?, ?, ?, ?, NOW(), NOW())
            ON DUPLICATE KEY UPDATE last_at = NOW(), ip = VALUES(ip), user_agent = VALUES(user_agent)')->execute([$uid, $h, $ua, client_ip()]);
        if ($known || !$any || setting('notify_device_' . $uid, '1') !== '1') {
            return;
        }
        $u = user_row($uid);
        if (!$u || !(int)$u['email_verified'] || !mail_enabled()) {
            return;
        }
        $when = date('d.m.Y H:i');
        $intro = "Dobrý deň, {$u['username']},\n\ndo vášho účtu v aplikácii " . app_name() . " sa práve niekto prihlásil z nového zariadenia.\n\nZariadenie: " . (ua_short($ua) ?: 'neznáme') . "\nSpôsob: $method\nČas: $when\nIP adresa: " . client_ip();
        $outro = "Ak ste to boli vy, nemusíte nič robiť.\nAk nie, otvorte Nastavenia → Účet, odhláste všetky ostatné zariadenia a zmeňte si heslo.";
        send_mail((string)$u['email'], 'Prihlásenie z nového zariadenia – ' . app_name(), $intro . "\n\n" . $outro, mail_html('Prihlásenie z nového zariadenia', $intro, 'Otvoriť nastavenia účtu', app_public_url() . '#settings', $outro));
    } catch (Throwable $e) {
        error_log('[player] upozornenie na nové zariadenie: ' . $e->getMessage());
    }
}

// ---------------------------------------------------------------- upozornenia pre adminov

function notify_admins(string $setting, string $subject, string $text): void
{
    if (setting($setting, '0') !== '1' || !mail_enabled()) {
        return;
    }
    $rows = db()->query('SELECT email FROM ' . t('users') . " WHERE is_admin = 1 AND email_verified = 1 AND email IS NOT NULL AND email <> ''")->fetchAll(PDO::FETCH_COLUMN);
    foreach ($rows as $em) {
        try {
            send_mail((string)$em, $subject . ' – ' . app_name(), $text, mail_html($subject, $text, 'Otvoriť administráciu', app_public_url() . 'admin.php?tab=users'));
        } catch (Throwable $e) {
            error_log('[player] upozornenie adminovi: ' . $e->getMessage());
        }
    }
}

function notify_admins_register(string $username, string $email): void
{
    notify_admins('notify_register', 'Nová registrácia', "Zaregistroval sa nový používateľ.\n\nMeno: $username\nE-mail: " . ($email ?: '–') . "\nIP adresa: " . client_ip() . "\nČas: " . date('d.m.Y H:i'));
}

/** Volá sa po neúspešnom pokuse; upozorní adminov raz za 15 minút na účet, keď sa práve zablokoval. */
function notify_admins_lock(string $account): void
{
    if ($account === '' || !too_many_attempts($account)) {
        return;
    }
    $key = 'lock_notified_' . substr(hash('sha256', mb_strtolower($account)), 0, 16);
    if ((int)setting($key, '0') > time() - 900) {
        return;
    }
    set_setting($key, (string)time());
    notify_admins('notify_lock', 'Zablokovaný účet', "Účet „{$account}“ bol na 15 minút zablokovaný kvôli veľa nesprávnym heslám.\n\nPosledná IP adresa: " . client_ip() . "\nČas: " . date('d.m.Y H:i') . "\n\nAk to nebol používateľ, niekto možno skúša uhádnuť heslo.");
}

// ---------------------------------------------------------------- prihlásenie odkazom

const MAGIC_TTL_MIN = 15;

function magic_link_request(string $login): void
{
    $login = trim($login);
    if ($login === '' || !mail_enabled()) {
        return;
    }
    $st = db()->prepare('SELECT COUNT(*) FROM ' . t('email_tokens') . " WHERE kind = 'login' AND ip = ? AND created_at > NOW() - INTERVAL 1 HOUR");
    $st->execute([client_ip()]);
    if ((int)$st->fetchColumn() >= 5) {
        return;
    }
    $st = db()->prepare('SELECT id, username, email, email_verified FROM ' . t('users') . ' WHERE username = ? OR email = ? LIMIT 1');
    $st->execute([$login, $login]);
    $u = $st->fetch();
    if (!$u || !(int)$u['email_verified'] || !filter_var((string)$u['email'], FILTER_VALIDATE_EMAIL) || email_token_recent((int)$u['id'], 'login') >= 3) {
        return;
    }
    $token = email_token_create((int)$u['id'], 'login', (string)$u['email'], MAGIC_TTL_MIN);
    $url = app_public_url() . 'login.php?magic=' . $token;
    $intro = "Dobrý deň, {$u['username']},\n\nprihláste sa do aplikácie " . app_name() . ' kliknutím na odkaz nižšie – bez hesla. Odkaz platí ' . MAGIC_TTL_MIN . ' minút a dá sa použiť len raz.';
    $outro = "Ak ste o prihlásenie nežiadali, e-mail ignorujte.\nŽiadosť prišla z IP adresy " . client_ip() . '.';
    try {
        send_mail((string)$u['email'], 'Prihlasovací odkaz – ' . app_name(), $intro . "\n\n" . $url . "\n\n" . $outro, mail_html('Prihlásenie odkazom', $intro, 'Prihlásiť sa', $url, $outro));
    } catch (Throwable $e) {
        error_log('[player] prihlasovací odkaz: ' . $e->getMessage());
    }
}
