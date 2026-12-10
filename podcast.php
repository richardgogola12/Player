<?php
/**
 * Podcasty cez server: epizóda (?ep=ID) sa streamuje s podporou pretáčania (HTTP Range),
 * obrázok podcastu (?img=ID) sa stiahne raz a uloží. Prehliadač tak komunikuje len s vlastnou doménou
 * (ekvalizér, analyzátor a CSP fungujú) a podcastové servery nevidia IP adresu poslucháča.
 */
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/library.php';
require __DIR__ . '/inc/extra.php';
require __DIR__ . '/inc/features.php';

$user = current_user();
session_write_close();
if (!$user) {
    http_response_code(401);
    exit;
}
$uid = (int)$user['id'];

// ---------------------------------------------------------------- obrázok
if (isset($_GET['img'])) {
    try {
        $pod = own_podcast($uid, (int)$_GET['img']);
    } catch (Throwable $e) {
        http_response_code(404);
        exit;
    }
    $file = podcast_dir() . '/' . (int)$pod['id'] . '.img';
    if (!is_file($file) && $pod['image'] !== '') {
        try {
            [$status, $body, $ctype] = safe_fetch($pod['image'], 3_000_000, 15);
            if ($status === 200 && preg_match('#^image/(jpeg|png|webp|gif)$#', $ctype)) {
                file_put_contents($file, $ctype . "\n" . $body);
            }
        } catch (Throwable $e) {
        }
    }
    if (!is_file($file)) {
        header('Location: ' . base_path() . 'assets/icons/cover-default.svg');
        exit;
    }
    $raw = (string)file_get_contents($file);
    [$ctype, $body] = explode("\n", $raw, 2) + ['', ''];
    header('Content-Type: ' . (preg_match('#^image/(jpeg|png|webp|gif)$#', $ctype) ? $ctype : 'image/jpeg'));
    header('Cache-Control: private, max-age=86400');
    header('X-Content-Type-Options: nosniff');
    echo $body;
    exit;
}

// ---------------------------------------------------------------- epizóda
try {
    $ep = own_episode($uid, (int)($_GET['ep'] ?? 0));
} catch (Throwable $e) {
    http_response_code(404);
    exit;
}
if (!function_exists('curl_init')) {
    http_response_code(501);
    exit;
}
@set_time_limit(0);
ignore_user_abort(false);
while (ob_get_level()) {
    ob_end_clean();
}
$range = preg_match('/^bytes=\d*-\d*$/', (string)($_SERVER['HTTP_RANGE'] ?? '')) ? (string)$_SERVER['HTTP_RANGE'] : '';
$url = (string)$ep['url'];
$sent = false;
for ($hop = 0; $hop < 8; $hop++) {
    try {
        [, $host, $ip, $port] = radio_check_url($url);
    } catch (Throwable $e) {
        http_response_code(403);
        exit;
    }
    $status = 0;
    $h = [];
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RESOLVE => ["$host:$port:" . (str_contains($ip, ':') ? "[$ip]" : $ip)],
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_TIMEOUT => 0,
        CURLOPT_LOW_SPEED_LIMIT => 1,
        CURLOPT_LOW_SPEED_TIME => 30,
        CURLOPT_USERAGENT => 'Player/' . PLAYER_VERSION . ' (podcast)',
        CURLOPT_HTTPHEADER => array_filter(['Accept: audio/*,*/*', $range ? 'Range: ' . $range : '']),
        CURLOPT_HEADERFUNCTION => function ($ch, $line) use (&$status, &$h) {
            if (preg_match('#^HTTP/\S+\s+(\d{3})#i', $line, $m)) {
                $status = (int)$m[1];
                $h = [];
            } elseif (preg_match('/^([\w-]+):\s*(.*)$/', trim($line), $m)) {
                $h[strtolower($m[1])] = trim($m[2]);
            }
            return strlen($line);
        },
        CURLOPT_WRITEFUNCTION => function ($ch, $data) use (&$status, &$h, &$sent) {
            if ($status >= 300 && $status < 400) {
                return strlen($data);
            }
            if (!$sent) {
                if ($status !== 200 && $status !== 206) {
                    return 0;
                }
                $ct = strtolower(explode(';', $h['content-type'] ?? 'audio/mpeg')[0]);
                if (!preg_match('#^(audio/|video/mp4|application/octet-stream|binary/octet-stream)#', $ct)) {
                    return 0;
                }
                http_response_code($status);
                header('Content-Type: ' . (str_starts_with($ct, 'audio/') || $ct === 'video/mp4' ? $ct : 'audio/mpeg'));
                header('Accept-Ranges: bytes');
                header('Cache-Control: private, no-store');
                header('X-Content-Type-Options: nosniff');
                foreach (['content-length' => 'Content-Length', 'content-range' => 'Content-Range'] as $k => $name) {
                    if (isset($h[$k]) && preg_match('#^[\d\s/*a-z=-]+$#i', $h[$k])) {
                        header($name . ': ' . $h[$k]);
                    }
                }
                $sent = true;
            }
            echo $data;
            flush();
            return connection_aborted() ? 0 : strlen($data);
        },
    ]);
    curl_exec($ch);
    curl_close($ch);
    if ($status >= 300 && $status < 400 && !empty($h['location']) && !$sent) {
        $url = abs_url($url, $h['location']);
        continue;
    }
    break;
}
if (!$sent && !headers_sent()) {
    http_response_code($status === 416 ? 416 : 502);
}
