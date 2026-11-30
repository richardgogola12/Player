<?php
/** Obrázok z poznámky – dostupný len pre vlastníka. */
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';

$user = current_user();
session_write_close();
$f = (string)($_GET['f'] ?? '');
if (!$user || !preg_match('~^(\d+)/([a-f0-9]{40})\.(jpg|png|gif|webp)$~', $f, $m) || ((int)$m[1] !== (int)$user['id'] && !$user['is_admin'])) {
    http_response_code(404);
    exit;
}
$path = PLAYER_STORAGE . '/notes/' . $f;
if (!is_file($path)) {
    http_response_code(404);
    exit;
}
$types = ['jpg' => 'image/jpeg', 'png' => 'image/png', 'gif' => 'image/gif', 'webp' => 'image/webp'];
header('Content-Type: ' . $types[$m[3]]);
header('Content-Length: ' . filesize($path));
header('Cache-Control: private, max-age=31536000, immutable');
readfile($path);
