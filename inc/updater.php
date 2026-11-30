<?php
/**
 * Aktualizácia aplikácie cez web z GitHub repozitára.
 * Pred každou aktualizáciou sa vytvorí záloha kódu (bez hudby, config.php a storage/).
 */
declare(strict_types=1);

const UPDATE_DEFAULT_REPO = 'richardgogola12/Player';
const UPDATE_DEFAULT_BRANCH = 'main';

function backup_dir(): string
{
    $d = PLAYER_STORAGE . '/backups';
    if (!is_dir($d)) {
        @mkdir($d, 0775, true);
    }
    return $d;
}

function update_repo(): string
{
    $r = trim((string)setting('update_repo', UPDATE_DEFAULT_REPO));
    return preg_match('~^[\w.-]+/[\w.-]+$~', $r) ? $r : UPDATE_DEFAULT_REPO;
}

function update_branch(): string
{
    $b = trim((string)setting('update_branch', UPDATE_DEFAULT_BRANCH));
    return preg_match('~^[\w./-]+$~', $b) ? $b : UPDATE_DEFAULT_BRANCH;
}

/** HTTP GET (curl alebo file_get_contents). Ak je $toFile, uloží telo do súboru. */
function http_get(string $url, ?string $toFile = null): array
{
    $headers = ['User-Agent: Player-Updater', 'Accept: application/vnd.github+json'];
    $token = trim((string)setting('update_token', ''));
    if ($token !== '') {
        $headers[] = 'Authorization: Bearer ' . $token;
    }
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        $fp = $toFile ? fopen($toFile, 'wb') : null;
        curl_setopt_array($ch, [
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS => 5,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_CONNECTTIMEOUT => 15,
            CURLOPT_TIMEOUT => 240,
            CURLOPT_FAILONERROR => false,
        ]);
        if ($fp) {
            curl_setopt($ch, CURLOPT_FILE, $fp);
        } else {
            curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        }
        $body = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $err = curl_error($ch);
        curl_close($ch);
        if ($fp) {
            fclose($fp);
            $body = '';
        }
        if ($code === 0) {
            throw new RuntimeException('Server sa nevie pripojiť na GitHub: ' . $err);
        }
        return [$code, (string)$body];
    }
    if (!ini_get('allow_url_fopen')) {
        throw new RuntimeException('Na serveri chýba curl a allow_url_fopen je vypnuté – aktualizácia cez web nie je možná.');
    }
    $ctx = stream_context_create(['http' => ['header' => implode("\r\n", $headers), 'timeout' => 240, 'ignore_errors' => true, 'follow_location' => 1]]);
    $body = @file_get_contents($url, false, $ctx);
    $code = 0;
    foreach ($http_response_header ?? [] as $h) {
        if (preg_match('~^HTTP/\S+\s+(\d+)~', $h, $m)) {
            $code = (int)$m[1];
        }
    }
    if ($body === false) {
        throw new RuntimeException('Server sa nevie pripojiť na GitHub.');
    }
    if ($toFile) {
        file_put_contents($toFile, $body);
        $body = '';
    }
    return [$code, $body];
}

/** Najnovší commit v repozitári. */
function update_check(): array
{
    [$code, $body] = http_get('https://api.github.com/repos/' . update_repo() . '/commits/' . rawurlencode(update_branch()));
    if ($code === 404) {
        throw new RuntimeException('Repozitár alebo vetva sa nenašli (ak je repozitár súkromný, zadajte GitHub token).');
    }
    if ($code === 403) {
        throw new RuntimeException('GitHub dočasne obmedzil požiadavky, skúste o chvíľu.');
    }
    $j = json_decode($body, true);
    if ($code !== 200 || !is_array($j) || empty($j['sha'])) {
        throw new RuntimeException('Neočakávaná odpoveď z GitHubu (HTTP ' . $code . ').');
    }
    return [
        'sha' => $j['sha'],
        'message' => trim(strtok((string)($j['commit']['message'] ?? ''), "\n")),
        'date' => $j['commit']['committer']['date'] ?? '',
        'url' => $j['html_url'] ?? '',
    ];
}

/** Zoznam zmien (commity) medzi nainštalovanou a najnovšou verziou. */
function update_changelog(string $from, string $to): array
{
    if ($from === '' || $from === $to) {
        return [];
    }
    [$code, $body] = http_get('https://api.github.com/repos/' . update_repo() . '/compare/' . rawurlencode($from) . '...' . rawurlencode($to));
    $j = json_decode($body, true);
    if ($code !== 200 || !is_array($j)) {
        return [];
    }
    $out = [];
    foreach (array_reverse($j['commits'] ?? []) as $c) {
        $msg = trim((string)($c['commit']['message'] ?? ''));
        $lines = array_values(array_filter(array_map('trim', explode("\n", $msg)), fn($l) => $l !== '' && !preg_match('/^(Co-Authored-By|Claude-Session|Signed-off-by):/i', $l)));
        $out[] = ['sha' => substr((string)$c['sha'], 0, 7), 'title' => $lines[0] ?? '', 'body' => array_slice($lines, 1, 12), 'date' => $c['commit']['committer']['date'] ?? ''];
    }
    return array_slice($out, 0, 50);
}

/**
 * Kontrola po aktualizácii: všetky dôležité súbory existujú a PHP súbory nemajú syntaktickú chybu.
 * Vráti zoznam problémov (prázdny = OK).
 */
function update_self_test(): array
{
    $problems = [];
    foreach (['index.php', 'api.php', 'login.php', 'admin.php', 'stream.php', 'inc/bootstrap.php', 'inc/layout.php', 'inc/library.php', 'inc/updater.php',
        'assets/js/app.js', 'assets/js/common.js', 'assets/css/app.css', 'sw.js'] as $f) {
        if (!is_file(PLAYER_ROOT . '/' . $f) || filesize(PLAYER_ROOT . '/' . $f) === 0) {
            $problems[] = "chýba $f";
        }
    }
    foreach (code_files(PLAYER_ROOT) as $rel) {
        if (!str_ends_with($rel, '.php')) {
            continue;
        }
        try {
            token_get_all((string)file_get_contents(PLAYER_ROOT . '/' . $rel), TOKEN_PARSE);
        } catch (ParseError $e) {
            $problems[] = "$rel: chyba na riadku " . $e->getLine();
        }
    }
    // stránka prihlásenia sa musí dať načítať (ak sa server vie pripojiť sám na seba)
    if (!$problems && function_exists('curl_init')) {
        $url = (is_https() ? 'https://' : 'http://') . preg_replace('/[^A-Za-z0-9.:\[\]-]/', '', $_SERVER['HTTP_HOST'] ?? 'localhost') . base_path() . 'login.php';
        $ch = curl_init($url);
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 3, CURLOPT_TIMEOUT => 10, CURLOPT_HTTPHEADER => ['User-Agent: Player-SelfCheck']]);
        curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        curl_close($ch);
        if ($code >= 500) {
            $problems[] = "login.php vracia chybu HTTP $code";
        }
    }
    return $problems;
}

/** Zoznam súborov kódu aplikácie (relatívne cesty), bez dát a konfigurácie. */
function code_files(string $root): array
{
    $out = [];
    $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS));
    foreach ($it as $f) {
        if (!$f->isFile()) {
            continue;
        }
        $rel = ltrim(str_replace('\\', '/', substr($f->getPathname(), strlen($root))), '/');
        if (update_skip($rel)) {
            continue;
        }
        $out[] = $rel;
    }
    sort($out);
    return $out;
}

/** Súbory, ktoré aktualizácia nikdy neprepíše. */
function update_skip(string $rel): bool
{
    if ($rel === 'config.php' || str_starts_with($rel, '.git/') || $rel === '.git') {
        return true;
    }
    if (str_starts_with($rel, 'storage/')) {
        // z priečinka storage berieme len ochranné súbory
        return !in_array(basename($rel), ['.htaccess', 'index.php', '.gitkeep'], true);
    }
    return false;
}

function create_backup(string $label = 'zaloha'): string
{
    if (!class_exists('ZipArchive')) {
        throw new RuntimeException('Na serveri chýba PHP rozšírenie zip.');
    }
    $name = 'code-' . date('Ymd-His') . '-' . preg_replace('/[^a-z0-9-]/', '', $label) . '.zip';
    $zip = new ZipArchive();
    if ($zip->open(backup_dir() . '/' . $name, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
        throw new RuntimeException('Nedá sa vytvoriť záloha.');
    }
    foreach (code_files(PLAYER_ROOT) as $rel) {
        $zip->addFile(PLAYER_ROOT . '/' . $rel, $rel);
    }
    $zip->addFromString('.player-backup', json_encode(['created' => date('c'), 'version' => PLAYER_VERSION, 'commit' => setting('installed_commit', '')]));
    $zip->close();
    return $name;
}

function list_backups(): array
{
    $out = [];
    foreach (glob(backup_dir() . '/code-*.zip') ?: [] as $f) {
        $out[] = ['name' => basename($f), 'size' => filesize($f), 'time' => filemtime($f)];
    }
    usort($out, fn($a, $b) => $b['time'] <=> $a['time']);
    return $out;
}

function rrmdir(string $dir): void
{
    if (!is_dir($dir)) {
        return;
    }
    $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST);
    foreach ($it as $f) {
        $f->isDir() ? @rmdir($f->getPathname()) : @unlink($f->getPathname());
    }
    @rmdir($dir);
}

/** Skopíruje strom súborov do aplikácie. Vráti [počet, chyby]. */
function install_tree(string $src): array
{
    $n = 0;
    $errors = [];
    foreach (code_files($src) as $rel) {
        $dst = PLAYER_ROOT . '/' . $rel;
        $dir = dirname($dst);
        if (!is_dir($dir) && !@mkdir($dir, 0775, true)) {
            $errors[] = $rel;
            continue;
        }
        $new = file_get_contents($src . '/' . $rel);
        if (is_file($dst) && @file_get_contents($dst) === $new) {
            continue;
        }
        $tmp = $dst . '.upd' . bin2hex(random_bytes(3));
        if (@file_put_contents($tmp, $new) === false || !@rename($tmp, $dst)) {
            @unlink($tmp);
            $errors[] = $rel;
            continue;
        }
        $n++;
    }
    return [$n, $errors];
}

function after_code_change(): void
{
    if (function_exists('opcache_reset')) {
        @opcache_reset();
    }
    // inštalátor je zamknutý, po aktualizácii ho znova odstránime
    if (is_file(PLAYER_STORAGE . '/install.lock') && is_file(PLAYER_ROOT . '/install.php')) {
        @unlink(PLAYER_ROOT . '/install.php');
    }
}

/** Stiahne a nainštaluje najnovšiu verziu. */
function update_apply(): array
{
    @set_time_limit(600);
    if (!class_exists('ZipArchive')) {
        throw new RuntimeException('Na serveri chýba PHP rozšírenie zip.');
    }
    $latest = update_check();
    $work = PLAYER_STORAGE . '/tmp/update-' . bin2hex(random_bytes(4));
    @mkdir($work, 0775, true);
    try {
        $zipFile = $work . '/src.zip';
        [$code] = http_get('https://api.github.com/repos/' . update_repo() . '/zipball/' . rawurlencode(update_branch()), $zipFile);
        if ($code !== 200 || !is_file($zipFile) || filesize($zipFile) < 1000) {
            throw new RuntimeException('Stiahnutie zlyhalo (HTTP ' . $code . ').');
        }
        $zip = new ZipArchive();
        if ($zip->open($zipFile) !== true) {
            throw new RuntimeException('Stiahnutý súbor nie je platný ZIP.');
        }
        $zip->extractTo($work . '/x');
        $zip->close();
        $dirs = glob($work . '/x/*', GLOB_ONLYDIR) ?: [];
        $src = count($dirs) === 1 ? $dirs[0] : $work . '/x';
        if (!is_file($src . '/index.php') || !is_file($src . '/inc/bootstrap.php')) {
            throw new RuntimeException('Stiahnutý balík neobsahuje aplikáciu Player.');
        }
        // nová verzia musí prejsť kontrolou syntaxe ešte pred inštaláciou
        foreach (code_files($src) as $rel) {
            if (str_ends_with($rel, '.php')) {
                try {
                    token_get_all((string)file_get_contents($src . '/' . $rel), TOKEN_PARSE);
                } catch (ParseError $e) {
                    throw new RuntimeException("Nová verzia obsahuje chybu v súbore $rel (riadok {$e->getLine()}) – aktualizácia sa nevykonala.");
                }
            }
        }
        $prev = (string)setting('installed_commit', '');
        $backup = create_backup('pred-aktualizaciou');
        set_setting('last_update_backup', $backup);
        set_setting('previous_commit', $prev);
        [$n, $errors] = install_tree($src);
        set_setting('installed_commit', $latest['sha']);
        set_setting('updated_at', date('Y-m-d H:i:s'));
        after_code_change();
        $problems = update_self_test();
        $rolledBack = false;
        if ($problems) {
            // niečo sa pokazilo – automaticky vrátime predchádzajúcu verziu
            backup_restore($backup);
            set_setting('installed_commit', $prev);
            $rolledBack = true;
        }
        return ['changed' => $n, 'errors' => $errors, 'backup' => $backup, 'commit' => $latest, 'problems' => $problems, 'rolledBack' => $rolledBack];
    } finally {
        rrmdir($work);
    }
}

function backup_restore(string $name): array
{
    $name = basename($name);
    $file = backup_dir() . '/' . $name;
    if (!preg_match('/^code-[\w-]+\.zip$/', $name) || !is_file($file)) {
        throw new RuntimeException('Záloha neexistuje.');
    }
    $work = PLAYER_STORAGE . '/tmp/restore-' . bin2hex(random_bytes(4));
    @mkdir($work, 0775, true);
    try {
        $zip = new ZipArchive();
        if ($zip->open($file) !== true) {
            throw new RuntimeException('Záloha je poškodená.');
        }
        $zip->extractTo($work);
        $zip->close();
        $meta = json_decode((string)@file_get_contents($work . '/.player-backup'), true) ?: [];
        @unlink($work . '/.player-backup');
        create_backup('pred-obnovou');
        [$n, $errors] = install_tree($work);
        set_setting('installed_commit', (string)($meta['commit'] ?? ''));
        after_code_change();
        return ['changed' => $n, 'errors' => $errors];
    } finally {
        rrmdir($work);
    }
}
