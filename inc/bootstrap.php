<?php
/**
 * Spoločný štart aplikácie: konfigurácia, izolovaná session, DB, pomocné funkcie.
 */
declare(strict_types=1);

define('PLAYER_ROOT', dirname(__DIR__));
define('PLAYER_VERSION', '1.29.4');

/** Formáty, ktoré prijímame pri uploade. native = väčšina prehliadačov ich prehrá bez konverzie. */
const PLAYER_FORMATS = [
    'mp3'  => ['mime' => 'audio/mpeg',  'native' => true],
    'm4a'  => ['mime' => 'audio/mp4',   'native' => true],
    'mp4'  => ['mime' => 'audio/mp4',   'native' => true],
    'aac'  => ['mime' => 'audio/aac',   'native' => true],
    'ogg'  => ['mime' => 'audio/ogg',   'native' => true],
    'oga'  => ['mime' => 'audio/ogg',   'native' => true],
    'opus' => ['mime' => 'audio/ogg',   'native' => true],
    'wav'  => ['mime' => 'audio/wav',   'native' => true],
    'flac' => ['mime' => 'audio/flac',  'native' => true],
    'webm' => ['mime' => 'audio/webm',  'native' => true],
    'weba' => ['mime' => 'audio/webm',  'native' => true],
    // Tieto väčšina prehliadačov nevie prehrať natívne -> ak je na serveri ffmpeg, skonvertujú sa do MP3.
    'aiff' => ['mime' => 'audio/aiff',  'native' => false],
    'aif'  => ['mime' => 'audio/aiff',  'native' => false],
    'wma'  => ['mime' => 'audio/x-ms-wma', 'native' => false],
    'ape'  => ['mime' => 'audio/x-ape', 'native' => false],
    'alac' => ['mime' => 'audio/mp4',   'native' => false],
    'amr'  => ['mime' => 'audio/amr',   'native' => false],
];

function player_config(): array
{
    static $cfg = null;
    if ($cfg === null) {
        $file = PLAYER_ROOT . '/config.php';
        $cfg = is_file($file) ? (require $file) : [];
        $cfg += [
            'db_host' => 'localhost', 'db_name' => '', 'db_user' => '', 'db_pass' => '', 'db_port' => 3306,
            'db_prefix' => 'player_', 'app_name' => 'Player', 'session_name' => 'PLAYER_SID',
            'secret' => '', 'max_upload_mb' => 200, 'allow_registration' => true,
            // voliteľné: priečinok na dáta mimo webového koreňa a pevná adresa aplikácie (pre odtlačok prsta)
            'storage_path' => '', 'app_url' => '',
        ];
    }
    return $cfg;
}

// Dáta (hudba, obaly, sessions, zálohy). Bezpečnejšie je mať ich mimo webového koreňa – nastaví sa v config.php ('storage_path').
define('PLAYER_STORAGE', (function () {
    $p = rtrim(str_replace('\\', '/', (string)(player_config()['storage_path'] ?? '')), '/');
    return $p !== '' && is_dir($p) ? $p : PLAYER_ROOT . '/storage';
})());

function player_installed(): bool
{
    return is_file(PLAYER_ROOT . '/config.php');
}

/** Základná URL cesta aplikácie (napr. "/player/"), všetky vstupné súbory sú v koreni projektu. */
function base_path(): string
{
    $cfg = player_config();
    if (!empty($cfg['base_path'])) {
        return rtrim($cfg['base_path'], '/') . '/';
    }
    $dir = str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/'));
    return rtrim($dir, '/') . '/';
}

function is_https(): bool
{
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https')
        || (($_SERVER['SERVER_PORT'] ?? '') == 443);
}

/**
 * Session izolovaná od ostatných aplikácií na serveri:
 *  - vlastný názov cookie, cookie platná len pre cestu tejto aplikácie
 *  - vlastný adresár na session súbory (storage/sessions)
 *  - všetky dáta pod kľúčom $_SESSION['player']
 */
function player_session_start(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    $cfg = player_config();
    $dir = PLAYER_STORAGE . '/sessions';
    if (is_dir($dir) && is_writable($dir)) {
        session_save_path($dir);
        ini_set('session.gc_probability', '1');
        ini_set('session.gc_divisor', '100');
    }
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    ini_set('session.gc_maxlifetime', (string)session_idle_seconds());
    session_name(preg_replace('/[^A-Za-z0-9_]/', '', $cfg['session_name']) ?: 'PLAYER_SID');
    session_set_cookie_params([
        'lifetime' => session_idle_seconds(),
        'path'     => base_path(),
        'secure'   => is_https(),
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_start();
    if (!isset($_SESSION['player']) || !is_array($_SESSION['player'])) {
        $_SESSION['player'] = [];
    }
}

function sess_get(string $key, $default = null)
{
    return $_SESSION['player'][$key] ?? $default;
}

function sess_set(string $key, $value): void
{
    $_SESSION['player'][$key] = $value;
}

function sess_del(string $key): void
{
    unset($_SESSION['player'][$key]);
}

function db(): PDO
{
    static $pdo = null;
    if ($pdo === null) {
        $c = player_config();
        $dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $c['db_host'], (int)$c['db_port'], $c['db_name']);
        $pdo = new PDO($dsn, $c['db_user'], $c['db_pass'], [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
    }
    return $pdo;
}

/** Názov tabuľky s prefixom, napr. t('users') => player_users */
function t(string $name): string
{
    $prefix = preg_replace('/[^A-Za-z0-9_]/', '', player_config()['db_prefix']);
    return '`' . $prefix . $name . '`';
}

function e(?string $s): string
{
    return htmlspecialchars((string)$s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function csrf_token(): string
{
    $tok = sess_get('csrf');
    if (!$tok) {
        $tok = bin2hex(random_bytes(32));
        sess_set('csrf', $tok);
    }
    return $tok;
}

function csrf_check(?string $token): bool
{
    $tok = sess_get('csrf');
    return $tok && is_string($token) && hash_equals($tok, $token);
}

/** Neaktivita, po ktorej sa prihlásenie zruší (predvolene 14 dní, nastaviteľné v Administrácii). */
function session_idle_seconds(): int
{
    $cfg = player_config();
    $days = (float)($cfg['session_idle_days'] ?? 0);
    if ($days <= 0 && player_installed()) {
        $days = (float)setting('session_idle_days', '14');
    }
    return (int)(max(0.05, min(365, $days ?: 14)) * 86400);
}

/** Najdlhšia platnosť jedného prihlásenia bez ohľadu na aktivitu (predvolene 60 dní). */
function session_max_seconds(): int
{
    return (int)(max(1, min(3650, (float)setting('session_max_days', '60'))) * 86400);
}

function session_hash(string $token): string
{
    return hash('sha256', $token);
}

/** Zaznamená nové prihlásenie (zariadenie) do zoznamu aktívnych prihlásení. */
function session_track_new(int $uid): void
{
    $token = bin2hex(random_bytes(32));
    sess_set('sid_token', $token);
    $ua = mb_substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 255);
    db()->prepare('INSERT INTO ' . t('user_sessions') . ' (id, user_id, created_at, last_seen, ip, user_agent) VALUES (?, ?, NOW(), NOW(), ?, ?)')
        ->execute([session_hash($token), $uid, client_ip(), $ua]);
}

/** Predĺži platnosť cookie (pri aktivite) – inak by cookie vypršala presne N dní po prihlásení. */
function session_refresh_cookie(): void
{
    if (headers_sent()) {
        return;
    }
    $p = session_get_cookie_params();
    setcookie(session_name(), session_id(), [
        'expires' => time() + session_idle_seconds(), 'path' => $p['path'], 'secure' => $p['secure'],
        'httponly' => true, 'samesite' => $p['samesite'] ?: 'Lax',
    ]);
}

/** Overí, že prihlásenie nebolo odhlásené na inom zariadení a nevypršalo. */
function session_validate(int $uid): bool
{
    $token = sess_get('sid_token');
    try {
        if (!$token) {
            // prihlásenie spred verzie 1.7 – zaradíme ho do zoznamu
            session_track_new($uid);
            return true;
        }
        $st = db()->prepare('SELECT user_id, UNIX_TIMESTAMP(created_at) c, UNIX_TIMESTAMP(last_seen) l FROM ' . t('user_sessions') . ' WHERE id = ?');
        $st->execute([session_hash($token)]);
        $row = $st->fetch();
        if (!$row || (int)$row['user_id'] !== $uid) {
            return false;
        }
        $now = time();
        if ($now - (int)$row['l'] > session_idle_seconds() || $now - (int)$row['c'] > session_max_seconds()) {
            db()->prepare('DELETE FROM ' . t('user_sessions') . ' WHERE id = ?')->execute([session_hash($token)]);
            return false;
        }
        if ($now - (int)$row['l'] > 60) {
            db()->prepare('UPDATE ' . t('user_sessions') . ' SET last_seen = NOW(), ip = ? WHERE id = ?')->execute([client_ip(), session_hash($token)]);
            session_refresh_cookie();
        }
        return true;
    } catch (Throwable $e) {
        // tabuľka ešte neexistuje (prebieha aktualizácia) – nevyhadzovať používateľov
        return true;
    }
}

function current_session_id(): string
{
    $t = sess_get('sid_token');
    return $t ? session_hash($t) : '';
}

/** Odhlási používateľa na všetkých zariadeniach (okrem $exceptId). */
function sessions_revoke_user(int $uid, string $exceptId = ''): int
{
    $st = db()->prepare('DELETE FROM ' . t('user_sessions') . ' WHERE user_id = ? AND id <> ?');
    $st->execute([$uid, $exceptId]);
    return $st->rowCount();
}

function current_user(): ?array
{
    static $user = false;
    if ($user !== false) {
        return $user;
    }
    $id = sess_get('uid');
    if (!$id) {
        return $user = null;
    }
    $st = db()->prepare('SELECT id, username, email, email_verified, is_admin, created_at FROM ' . t('users') . ' WHERE id = ?');
    $st->execute([$id]);
    $user = $st->fetch() ?: null;
    if ($user && !session_validate((int)$user['id'])) {
        $user = null;
        $_SESSION['player'] = [];
        return null;
    }
    if (!$user) {
        sess_del('uid');
    }
    return $user;
}

function login_user(int $id, string $method = 'heslo'): void
{
    session_regenerate_id(true);
    sess_set('uid', $id);
    sess_set('csrf', bin2hex(random_bytes(32)));
    sess_set('auth_at', time());
    session_track_new($id);
    db()->prepare('UPDATE ' . t('users') . ' SET last_login = NOW() WHERE id = ?')->execute([$id]);
    // zapamätanie zariadenia + upozornenie e-mailom pri novom zariadení
    require_once __DIR__ . '/secmail.php';
    security_after_login($id, $method);
}

function logout_user(): void
{
    if ($t = sess_get('sid_token')) {
        try {
            db()->prepare('DELETE FROM ' . t('user_sessions') . ' WHERE id = ?')->execute([session_hash($t)]);
        } catch (Throwable $e) {
        }
    }
    $_SESSION['player'] = [];
    session_regenerate_id(true);
}

/** Citlivé akcie (admin, správa kľúčov) vyžadujú heslo zadané v posledných 15 minútach. */
const REAUTH_SECONDS = 900;

function recent_auth(): bool
{
    return time() - (int)sess_get('auth_at', 0) < REAUTH_SECONDS;
}

/** Overí heslo prihláseného používateľa (s ochranou proti hádaniu). */
function reauth_with_password(int $uid, string $password): bool
{
    $st = db()->prepare('SELECT username, password_hash FROM ' . t('users') . ' WHERE id = ?');
    $st->execute([$uid]);
    $row = $st->fetch();
    if (!$row || too_many_attempts($row['username'])) {
        return false;
    }
    if (password_verify($password, $row['password_hash'])) {
        sess_set('auth_at', time());
        return true;
    }
    log_attempt($row['username'], false);
    usleep(300000);
    return false;
}

function require_login(): array
{
    $u = current_user();
    if (!$u) {
        header('Location: ' . base_path() . 'login.php');
        exit;
    }
    return $u;
}

function client_ip(): string
{
    return $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';
}

/**
 * Ochrana proti hádaniu hesla:
 *  - max 8 neúspešných pokusov za 15 minút z jednej IP adresy,
 *  - max 10 neúspešných pokusov za 15 minút na jeden účet (z akýchkoľvek IP adries).
 */
function too_many_attempts(?string $username = null): bool
{
    $st = db()->prepare('SELECT COUNT(*) FROM ' . t('login_attempts') . ' WHERE ip = ? AND success = 0 AND attempted_at > (NOW() - INTERVAL 15 MINUTE)');
    $st->execute([client_ip()]);
    if ((int)$st->fetchColumn() >= 8) {
        return true;
    }
    if ($username !== null && $username !== '') {
        $st = db()->prepare('SELECT COUNT(*) FROM ' . t('login_attempts') . ' WHERE username = ? AND success = 0 AND attempted_at > (NOW() - INTERVAL 15 MINUTE)');
        $st->execute([mb_substr($username, 0, 64)]);
        if ((int)$st->fetchColumn() >= 10) {
            return true;
        }
    }
    return false;
}

function log_attempt(string $username, bool $ok): void
{
    db()->prepare('INSERT INTO ' . t('login_attempts') . ' (ip, username, success, attempted_at) VALUES (?, ?, ?, NOW())')
        ->execute([client_ip(), mb_substr($username, 0, 64), $ok ? 1 : 0]);
}

function setting(string $key, $default = null)
{
    static $cache = null;
    if ($cache === null) {
        $cache = [];
        try {
            foreach (db()->query('SELECT k, v FROM ' . t('settings')) as $r) {
                $cache[$r['k']] = $r['v'];
            }
        } catch (Throwable $e) {
        }
    }
    return $cache[$key] ?? $default;
}

function set_setting(string $key, string $value): void
{
    db()->prepare('INSERT INTO ' . t('settings') . ' (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)')->execute([$key, $value]);
}

/** Režim registrácie: open (ktokoľvek), invite (len s pozvánkou), closed (vypnutá). */
function registration_mode(): string
{
    $m = (string)setting('registration_mode', '');
    if (!in_array($m, ['open', 'invite', 'closed'], true)) {
        $m = setting('allow_registration', '1') === '1' ? 'open' : 'closed';
    }
    return $m;
}

function registration_open(): bool
{
    return registration_mode() !== 'closed';
}

/** Platná pozvánka (alebo null). */
function invite_find(string $code): ?array
{
    if (!preg_match('/^[A-Za-z0-9]{8,40}$/', $code)) {
        return null;
    }
    $st = db()->prepare('SELECT * FROM ' . t('invites') . ' WHERE code = ? AND uses < max_uses AND (expires_at IS NULL OR expires_at > NOW())');
    $st->execute([$code]);
    return $st->fetch() ?: null;
}

function ffmpeg_path(): ?string
{
    static $path = false;
    if ($path !== false) {
        return $path;
    }
    $path = null;
    if (!function_exists('exec') || in_array('exec', array_map('trim', explode(',', (string)ini_get('disable_functions'))), true)) {
        return null;
    }
    $out = [];
    @exec('command -v ffmpeg 2>/dev/null', $out);
    if (!empty($out[0]) && is_executable($out[0])) {
        $path = $out[0];
    }
    return $path;
}

function format_bytes(float $b): string
{
    $u = ['B', 'KB', 'MB', 'GB', 'TB'];
    $i = 0;
    while ($b >= 1024 && $i < count($u) - 1) {
        $b /= 1024;
        $i++;
    }
    return round($b, $i ? 1 : 0) . ' ' . $u[$i];
}

function json_out($data, int $code = 200): void
{
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

/** Náhodná hodnota pre povolené vložené skripty (Content-Security-Policy). */
function csp_nonce(): string
{
    static $n = null;
    return $n ??= rtrim(strtr(base64_encode(random_bytes(18)), '+/', '-_'), '=');
}

function send_security_headers(): void
{
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: same-origin');
    header('X-Frame-Options: SAMEORIGIN');
    header('Cross-Origin-Opener-Policy: same-origin');
    header('Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()');
    // Skripty len z vlastného servera (+ vložené skripty s nonce) – zablokuje väčšinu XSS útokov.
    header("Content-Security-Policy: default-src 'self'; script-src 'self' 'nonce-" . csp_nonce() . "'; style-src 'self' 'unsafe-inline'; "
        . "img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; "
        . "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'");
    if (is_https()) {
        header('Strict-Transport-Security: max-age=31536000');
    }
}

/** Po aktualizácii kódu automaticky doplní nové tabuľky. */
function player_migrate(): void
{
    require_once __DIR__ . '/schema.php';
    if ((int)setting('schema_version', '0') >= PLAYER_SCHEMA_VERSION) {
        return;
    }
    try {
        player_schema_apply(db(), player_config()['db_prefix']);
        set_setting('schema_version', (string)PLAYER_SCHEMA_VERSION);
    } catch (Throwable $e) {
        error_log('[player] migrácia zlyhala: ' . $e->getMessage());
    }
}

// --- štart ---
send_security_headers();
if (!player_installed()) {
    $script = basename($_SERVER['SCRIPT_NAME'] ?? '');
    if ($script !== 'install.php') {
        header('Location: ' . base_path() . 'install.php');
        exit;
    }
} else {
    player_session_start();
    player_migrate();
}
