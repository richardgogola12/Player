<?php
/** Streamovanie skladby s podporou HTTP Range (pretáčanie). Súbory nie sú verejne dostupné. */
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/library.php';

$user = current_user();
session_write_close(); // neblokovať ostatné požiadavky počas streamu
if (!$user) {
    http_response_code(401);
    exit;
}
$id = (int)($_GET['id'] ?? 0);
$sql = 'SELECT * FROM ' . t('tracks') . ' WHERE id = ?' . ($user['is_admin'] ? '' : ' AND user_id = ' . (int)$user['id']);
$st = db()->prepare($sql);
$st->execute([$id]);
$track = $st->fetch();
$path = $track ? track_path($track) : '';
if (!$track || !is_file($path)) {
    http_response_code(404);
    exit;
}

$size = filesize($path);
$start = 0;
$end = $size - 1;
$status = 200;

if (isset($_SERVER['HTTP_RANGE']) && preg_match('/bytes=(\d*)-(\d*)/', $_SERVER['HTTP_RANGE'], $m)) {
    if ($m[1] === '' && $m[2] !== '') {
        $start = max(0, $size - (int)$m[2]);
    } else {
        $start = (int)$m[1];
        if ($m[2] !== '') {
            $end = min((int)$m[2], $size - 1);
        }
    }
    if ($start > $end || $start >= $size) {
        header('Content-Range: bytes */' . $size);
        http_response_code(416);
        exit;
    }
    $status = 206;
}

while (ob_get_level()) {
    ob_end_clean();
}
http_response_code($status);
header('Content-Type: ' . ($track['mime'] ?: 'application/octet-stream'));
header('Accept-Ranges: bytes');
header('Content-Length: ' . ($end - $start + 1));
header('Cache-Control: private, max-age=86400');
header('ETag: "' . md5($track['file_name'] . $size) . '"');
if ($status === 206) {
    header("Content-Range: bytes $start-$end/$size");
}
if (!empty($_GET['download'])) {
    $name = ($track['artist'] ? $track['artist'] . ' - ' : '') . $track['title'] . '.' . $track['format'];
    $safe = preg_replace('/[^\w\s.\-()]/u', '_', $name);
    header('Content-Disposition: attachment; filename="' . str_replace('"', '', $safe) . '"; filename*=UTF-8\'\'' . rawurlencode($name));
}
if ($_SERVER['REQUEST_METHOD'] === 'HEAD') {
    exit;
}

set_time_limit(0);
$fp = fopen($path, 'rb');
fseek($fp, $start);
$left = $end - $start + 1;
while ($left > 0 && !feof($fp) && !connection_aborted()) {
    $chunk = fread($fp, (int)min(262144, $left));
    if ($chunk === false) {
        break;
    }
    echo $chunk;
    flush();
    $left -= strlen($chunk);
}
fclose($fp);
