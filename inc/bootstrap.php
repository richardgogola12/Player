<?php
/**
 * Spoločný štart aplikácie: konfigurácia, izolovaná session, DB, pomocné funkcie.
 */
declare(strict_types=1);

define('PLAYER_ROOT', dirname(__DIR__));
define('PLAYER_STORAGE', PLAYER_ROOT . '/storage');
define('PLAYER_VERSION', '1.3.0');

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
        ];
    }
    return $cfg;
}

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
    ini_set('session.gc_maxlifetime', (string)(60 * 60 * 24 * 14));
    session_name(preg_replace('/[^A-Za-z0-9_]/', '', $cfg['session_name']) ?: 'PLAYER_SID');
    session_set_cookie_params([
        'lifetime' => 60 * 60 * 24 * 14,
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
    $st = db()->prepare('SELECT id, username, email, is_admin, created_at FROM ' . t('users') . ' WHERE id = ?');
    $st->execute([$id]);
    $user = $st->fetch() ?: null;
    if (!$user) {
        sess_del('uid');
    }
    return $user;
}

function login_user(int $id): void
{
    session_regenerate_id(true);
    sess_set('uid', $id);
    sess_set('csrf', bin2hex(random_bytes(32)));
    db()->prepare('UPDATE ' . t('users') . ' SET last_login = NOW() WHERE id = ?')->execute([$id]);
}

function logout_user(): void
{
    $_SESSION['player'] = [];
    session_regenerate_id(true);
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

/** Jednoduchá ochrana proti hádaniu hesla: max 8 neúspešných pokusov za 15 minút z jednej IP. */
function too_many_attempts(): bool
{
    $st = db()->prepare('SELECT COUNT(*) FROM ' . t('login_attempts') . ' WHERE ip = ? AND success = 0 AND attempted_at > (NOW() - INTERVAL 15 MINUTE)');
    $st->execute([client_ip()]);
    return (int)$st->fetchColumn() >= 8;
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

function registration_open(): bool
{
    return setting('allow_registration', '1') === '1';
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

function send_security_headers(): void
{
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: same-origin');
    header('X-Frame-Options: SAMEORIGIN');
}

/** Po aktualizácii kódu automaticky doplní nové tabuľky. */
function player_migrate(): void
{
    require_once __DIR__ . '/schema.php';
    if ((int)setting('schema_version', '0') >= PLAYER_SCHEMA_VERSION) {
        return;
    }
    try {
        foreach (player_schema(preg_replace('/[^A-Za-z0-9_]/', '', player_config()['db_prefix'])) as $sql) {
            db()->exec($sql);
        }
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
