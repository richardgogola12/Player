<?php
/**
 * Diagnostika inštalácie: overí súbory, PHP rozšírenia, práva a databázu.
 * Nezobrazuje žiadne heslá. Funguje aj bez načítaných CSS/JS (štýly sú priamo tu).
 */
declare(strict_types=1);

$root = __DIR__;

// Po inštalácii vidí podrobnosti (verzie, adresy, cesty) len prihlásený administrátor. Ostatní vidia len, čo je v poriadku a čo nie.
$configuredEarly = is_file($root . '/config.php');
$isAdmin = false;
if ($configuredEarly && is_file($root . '/inc/bootstrap.php')) {
    try {
        require $root . '/inc/bootstrap.php';
        $cu = current_user();
        $isAdmin = $cu && !empty($cu['is_admin']);
    } catch (Throwable $e) {
        $isAdmin = false;
    }
}
$full = !$configuredEarly || $isAdmin;
$required = [
    'index.php', 'api.php', 'login.php', 'register.php', 'logout.php', 'stream.php', 'cover.php', 'admin.php',
    'manifest.php', 'sw.js', 'offline.html', '.htaccess',
    'inc/bootstrap.php', 'inc/layout.php', 'inc/library.php', 'inc/webauthn.php', 'inc/schema.php', 'inc/cleanup.php', 'inc/updater.php', 'inc/notes.php', 'inc/security.php', 'inc/share.php', 'inc/covers.php', 'inc/export.php', 'share.php', 'note_image.php',
    'assets/css/app.css', 'assets/js/common.js', 'assets/js/app.js', 'assets/js/auth.js', 'assets/js/visual.js', 'assets/js/offline.js',
    'assets/vendor/bootstrap/bootstrap.min.css', 'assets/vendor/bootstrap/bootstrap.bundle.min.js',
    'assets/vendor/bootstrap-icons/bootstrap-icons.min.css', 'assets/vendor/bootstrap-icons/fonts/bootstrap-icons.woff2',
    'assets/vendor/bootstrap-icons/fonts/bootstrap-icons.woff', 'assets/vendor/jsmediatags/jsmediatags.min.js',
    'assets/icons/icon.svg', 'assets/icons/icon-192.png', 'assets/icons/icon-512.png', 'assets/icons/cover-default.svg',
    'storage/.htaccess', 'inc/.htaccess',
];
$rows = [];
$problems = 0;
$add = function (string $group, string $label, bool $ok, string $info = '', bool $warnOnly = false) use (&$rows, &$problems) {
    $rows[$group][] = [$label, $ok ? 'ok' : ($warnOnly ? 'warn' : 'bad'), $info];
    if (!$ok && !$warnOnly) {
        $problems++;
    }
};

foreach ($required as $f) {
    $p = $root . '/' . $f;
    $exists = is_file($p);
    $size = $exists ? filesize($p) : 0;
    $add('Súbory', $f, $exists && $size > 0, $exists ? ($size > 0 ? number_format($size / 1024, 1, ',', ' ') . ' KB' : 'PRÁZDNY súbor – nahrajte znova') : 'CHÝBA – nahrajte ho na server');
}

$add('PHP', 'Verzia PHP ' . PHP_VERSION, version_compare(PHP_VERSION, '8.0.0', '>='), 'potrebné 8.0+');
foreach (['pdo_mysql', 'openssl', 'mbstring', 'fileinfo', 'json', 'session'] as $ext) {
    $add('PHP', "Rozšírenie $ext", extension_loaded($ext));
}
$add('PHP', 'Rozšírenie gd (obaly)', extension_loaded('gd'), '', true);
$add('PHP', 'Rozšírenie zip (aktualizácia cez web)', class_exists('ZipArchive'), '', true);
$add('PHP', 'curl (aktualizácia cez web)', function_exists('curl_init'), '', true);
$add('PHP', 'upload_max_filesize', true, (string)ini_get('upload_max_filesize'));
$add('PHP', 'post_max_size', true, (string)ini_get('post_max_size'));

$add('Práva', 'Zápis do priečinka aplikácie', is_writable($root) || is_file($root . '/config.php'), 'kvôli config.php pri inštalácii');
foreach (['storage', 'storage/music', 'storage/covers', 'storage/sessions', 'storage/tmp', 'storage/notes', 'storage/backups'] as $d) {
    $add('Práva', "Zápis do $d/", is_dir("$root/$d") && is_writable("$root/$d"), is_dir("$root/$d") ? '' : 'priečinok chýba');
}

$scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https') ? 'https' : 'http';
$base = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/')), '/') . '/';
$add('Server', 'Adresa aplikácie', true, $scheme . '://' . ($_SERVER['HTTP_HOST'] ?? '?') . $base);
$add('Server', 'HTTPS (potrebné pre odtlačok prsta)', $scheme === 'https', '', true);
$add('Server', 'Webový server', true, (string)($_SERVER['SERVER_SOFTWARE'] ?? '?'));

$configured = is_file($root . '/config.php');
$add('Inštalácia', 'config.php', $configured, $configured ? 'existuje' : 'chýba – spustite install.php', !$configured);
if ($configured) {
    $c = require $root . '/config.php';
    try {
        $pdo = new PDO(sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $c['db_host'], (int)($c['db_port'] ?? 3306), $c['db_name']),
            $c['db_user'], $c['db_pass'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_TIMEOUT => 5]);
        $add('Inštalácia', 'Pripojenie k databáze', true);
        $prefix = preg_replace('/[^A-Za-z0-9_]/', '', $c['db_prefix'] ?? 'player_');
        $tables = $pdo->query("SHOW TABLES LIKE '" . str_replace('_', '\\_', $prefix) . "%'")->fetchAll(PDO::FETCH_COLUMN);
        foreach (['users', 'webauthn', 'tracks', 'playlists', 'playlist_tracks', 'favorites', 'history', 'login_attempts', 'settings', 'admin_log', 'notes', 'user_sessions', 'invites', 'track_meta', 'shares'] as $t) {
            $add('Inštalácia', "Tabuľka {$prefix}{$t}", in_array($prefix . $t, $tables, true));
        }
    } catch (Throwable $e) {
        $add('Inštalácia', 'Pripojenie k databáze', false, 'nepodarilo sa pripojiť (skontrolujte údaje v config.php)');
    }
}

if ($isAdmin && is_file($root . '/inc/security.php')) {
    try {
        require_once $root . '/inc/security.php';
        $exp = storage_exposure();
        $add('Server', 'Priečinok storage/ nie je dostupný z webu', $exp['state'] !== 'exposed',
            ['outside' => 'mimo webového koreňa', 'safe' => 'zablokovaný', 'exposed' => 'DOSTUPNÝ – zablokujte ho (Administrácia → Nastavenia)', 'unknown' => 'nedá sa overiť'][$exp['state']], $exp['state'] === 'unknown');
    } catch (Throwable $e) {
    }
}
if (!$full) {
    // bez prihlásenia: skryjeme verzie, adresy a podrobnosti
    unset($rows['Server']);
    foreach ($rows as $g => $items) {
        $rows[$g] = array_values(array_filter(array_map(fn($r) => [$r[0], $r[1], ''], $items), fn($r) => $r[1] !== 'ok' || $g !== 'PHP'));
        if ($g === 'PHP') {
            $rows[$g] = array_map(fn($r) => [preg_replace('/\d+\.\d+\.\d+.*/', '', $r[0]), $r[1], ''], $rows[$g]);
        }
        if (!$rows[$g]) {
            unset($rows[$g]);
        }
    }
}
$labels = ['ok' => '✔', 'warn' => '!', 'bad' => '✘'];
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
?><!doctype html>
<html lang="sk">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Diagnostika · Player</title>
<style>
  :root { color-scheme: light dark; --bg:#f6f7fb; --card:#fff; --fg:#1d1f27; --mut:#6b7280; --bd:#e5e7eb; }
  @media (prefers-color-scheme: dark) { :root { --bg:#0f1115; --card:#161920; --fg:#e7e9ee; --mut:#9aa0aa; --bd:#262a33; } }
  body { margin:0; background:var(--bg); color:var(--fg); font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; padding:16px; }
  main { max-width:760px; margin:0 auto; }
  h1 { font-size:1.5rem; margin:.5rem 0 1rem; }
  .sum { padding:12px 16px; border-radius:12px; margin-bottom:16px; font-weight:600; }
  .sum.ok { background:rgba(34,197,94,.15); } .sum.bad { background:rgba(239,68,68,.15); }
  section { background:var(--card); border:1px solid var(--bd); border-radius:14px; padding:6px 16px; margin-bottom:14px; }
  h2 { font-size:1rem; margin:10px 0 4px; }
  .row { display:flex; gap:10px; align-items:baseline; padding:7px 0; border-top:1px solid var(--bd); }
  .row:first-of-type { border-top:0; }
  .st { width:20px; font-weight:700; text-align:center; flex-shrink:0; }
  .ok .st { color:#22c55e; } .warn .st { color:#f59e0b; } .bad .st { color:#ef4444; }
  .lbl { flex:1; word-break:break-all; } .inf { color:var(--mut); font-size:.85rem; text-align:right; }
  .bad .inf { color:#ef4444; font-weight:600; }
  a { color:#7c5cff; }
</style>
</head>
<body>
<main>
  <h1>Diagnostika prehrávača</h1>
  <?php if (!$full): ?><p class="inf" style="text-align:left">Podrobnosti (verzie, adresy, nastavenia) vidí len <a href="login.php">prihlásený administrátor</a>.</p><?php endif; ?>
  <div class="sum <?= $problems ? 'bad' : 'ok' ?>"><?= $problems ? "Našlo sa problémov: $problems (červené riadky nižšie)." : 'Všetko je v poriadku.' ?></div>
  <?php foreach ($rows as $group => $items): ?>
    <section>
      <h2><?= htmlspecialchars($group) ?></h2>
      <?php foreach ($items as [$label, $st, $info]): ?>
        <div class="row <?= $st ?>"><span class="st"><?= $labels[$st] ?></span><span class="lbl"><?= htmlspecialchars($label) ?></span><span class="inf"><?= htmlspecialchars($info) ?></span></div>
      <?php endforeach; ?>
    </section>
  <?php endforeach; ?>
  <p><a href="./">Otvoriť prehrávač</a><?= $configured ? '' : ' · <a href="install.php">Spustiť inštaláciu</a>' ?></p>
</main>
</body>
</html>
