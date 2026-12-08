<?php
/** Obal albumu ku skladbe. Ak obal chýba, vráti predvolený obrázok. */
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/library.php';

require __DIR__ . '/inc/share.php';

$user = current_user();
session_write_close();
$id = (int)($_GET['id'] ?? 0);
$cover = null;
if ($user && $id) {
    $sql = 'SELECT cover FROM ' . t('tracks') . ' WHERE id = ?' . ($user['is_admin'] ? '' : ' AND user_id = ' . (int)$user['id']);
    $st = db()->prepare($sql);
    $st->execute([$id]);
    $cover = $st->fetchColumn() ?: null;
    if (!$cover && !$user['is_admin']) {
        // skladba iného člena spoločného playlistu
        require_once __DIR__ . '/inc/extra.php';
        $tr = track_access((int)$user['id'], $id);
        $cover = $tr ? ($tr['cover'] ?: null) : null;
    }
} elseif ($id && isset($_GET['share']) && ($share = share_find((string)$_GET['share'])) && ($tr = share_has_track($share, $id))) {
    $cover = $tr['cover'] ?: null;
} elseif ($id && isset($_GET['sig']) && signed_stream_valid($id, (int)($_GET['u'] ?? 0), (int)($_GET['exp'] ?? 0), (string)$_GET['sig'])) {
    $st = db()->prepare('SELECT cover FROM ' . t('tracks') . ' WHERE id = ? AND user_id = ?');
    $st->execute([$id, (int)($_GET['u'] ?? 0)]);
    $cover = $st->fetchColumn() ?: null;
}
$path = $cover ? cover_dir() . '/' . basename($cover) : null;
if ($path && is_file($path)) {
    $etag = '"' . basename($cover, '.jpg') . '"';
    header('Cache-Control: private, max-age=604800');
    header('ETag: ' . $etag);
    if (($_SERVER['HTTP_IF_NONE_MATCH'] ?? '') === $etag) {
        http_response_code(304);
        exit;
    }
    header('Content-Type: image/jpeg');
    header('Content-Length: ' . filesize($path));
    readfile($path);
    exit;
}
header('Content-Type: image/svg+xml');
header('Cache-Control: private, max-age=86400');
readfile(__DIR__ . '/assets/icons/cover-default.svg');
