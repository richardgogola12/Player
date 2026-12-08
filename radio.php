<?php
/**
 * Internetové rádio cez server: prehliadač dostane stream z vlastnej domény, takže funguje ekvalizér,
 * analyzátor aj VU meter (Web Audio) a nevadí ani http stream na https stránke.
 * Ochrana: len rádiá používateľa, len verejné adresy (nie vnútorná sieť servera), max. 3 presmerovania.
 */
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/library.php';
require __DIR__ . '/inc/extra.php';

$user = current_user();
session_write_close();
if (!$user) {
    http_response_code(401);
    exit;
}
$st = db()->prepare('SELECT url, name FROM ' . t('radios') . ' WHERE id = ? AND user_id = ?');
$st->execute([(int)($_GET['id'] ?? 0), (int)$user['id']]);
$row = $st->fetch() ?: ['url' => '', 'name' => ''];
$url = (string)$row['url'];
$needName = $url !== '' && radio_name_is_url((string)$row['name']);
$icyName = '';
if ($url === '' || !function_exists('curl_init')) {
    http_response_code($url === '' ? 404 : 501);
    exit;
}
@set_time_limit(0);
ignore_user_abort(false);
while (ob_get_level()) {
    ob_end_clean();
}
header('X-Accel-Buffering: no');
header('Cache-Control: no-store');

$sent = false;
for ($hop = 0; $hop < 4; $hop++) {
    try {
        [, $host, $ip, $port] = radio_check_url($url);
    } catch (Throwable $e) {
        http_response_code(403);
        exit;
    }
    $status = 0;
    $location = '';
    $ctype = 'audio/mpeg';
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RESOLVE => ["$host:$port:" . (str_contains($ip, ':') ? "[$ip]" : $ip)],
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_TIMEOUT => 0,
        CURLOPT_LOW_SPEED_LIMIT => 1,
        CURLOPT_LOW_SPEED_TIME => 30,
        CURLOPT_USERAGENT => 'Player/' . PLAYER_VERSION,
        CURLOPT_HTTPHEADER => ['Icy-MetaData: 0', 'Accept: audio/*,*/*'],
        CURLOPT_HEADERFUNCTION => function ($ch, $line) use (&$status, &$location, &$ctype, &$icyName) {
            if (preg_match('#^(HTTP/\S+|ICY)\s+(\d{3})#i', $line, $m)) {
                $status = (int)$m[2];
            } elseif (preg_match('/^Location:\s*(\S+)/i', $line, $m)) {
                $location = trim($m[1]);
            } elseif (preg_match('/^Content-Type:\s*([\w.+-]+\/[\w.+-]+)/i', $line, $m)) {
                $ctype = strtolower($m[1]);
            } elseif (preg_match('/^icy-name:\s*(.+)$/i', trim($line), $m)) {
                $icyName = trim($m[1]);
            }
            return strlen($line);
        },
        CURLOPT_WRITEFUNCTION => function ($ch, $data) use (&$status, &$ctype, &$sent, &$needName, &$icyName, $user) {
            if ($status >= 300 && $status < 400) {
                return strlen($data);
            }
            if (!$sent) {
                if ($status >= 400) {
                    return 0;
                }
                if (!preg_match('#^(audio/|application/ogg|application/octet-stream|video/mp2t)#', $ctype)) {
                    return 0; // nie je to zvuk (napr. HTML stránka)
                }
                header('Content-Type: ' . ($ctype === 'application/octet-stream' ? 'audio/mpeg' : $ctype));
                $sent = true;
                if ($needName) {
                    // rádio uložené len s adresou: doplní sa názov zo streamu (alebo z adresy)
                    $needName = false;
                    $n = $icyName !== '' && mb_check_encoding($icyName, 'UTF-8') && !preg_match('/^(no name|unnamed|stream)/i', $icyName) ? mb_substr(strip_tags($icyName), 0, 120) : radio_host_name((string)$GLOBALS['url']);
                    db()->prepare('UPDATE ' . t('radios') . ' SET name = ? WHERE id = ? AND user_id = ?')->execute([$n, (int)($_GET['id'] ?? 0), (int)$user['id']]);
                }
            }
            echo $data;
            flush();
            return connection_aborted() ? 0 : strlen($data);
        },
    ]);
    curl_exec($ch);
    curl_close($ch);
    if ($status >= 300 && $status < 400 && $location !== '' && !$sent) {
        $url = preg_match('#^https?://#i', $location) ? $location : (parse_url($url, PHP_URL_SCHEME) . '://' . parse_url($url, PHP_URL_HOST) . (parse_url($url, PHP_URL_PORT) ? ':' . parse_url($url, PHP_URL_PORT) : '') . '/' . ltrim($location, '/'));
        continue;
    }
    break;
}
if (!$sent && !headers_sent()) {
    http_response_code(502);
}
