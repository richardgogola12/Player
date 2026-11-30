<?php
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';

$bp = base_path();
header('Content-Type: application/manifest+json; charset=utf-8');
header('Cache-Control: public, max-age=3600');
$name = player_config()['app_name'] ?? 'Player';
echo json_encode([
    'id' => $bp,
    'name' => $name,
    'short_name' => mb_substr($name, 0, 12),
    'description' => 'Osobný hudobný prehrávač',
    'lang' => 'sk',
    'start_url' => $bp . '#library',
    'scope' => $bp,
    'display' => 'standalone',
    'display_override' => ['window-controls-overlay', 'standalone'],
    'orientation' => 'any',
    'background_color' => '#0f1115',
    'theme_color' => '#0f1115',
    'categories' => ['music', 'entertainment'],
    'icons' => [
        ['src' => $bp . 'assets/icons/icon-192.png', 'sizes' => '192x192', 'type' => 'image/png'],
        ['src' => $bp . 'assets/icons/icon-512.png', 'sizes' => '512x512', 'type' => 'image/png'],
        ['src' => $bp . 'assets/icons/maskable-512.png', 'sizes' => '512x512', 'type' => 'image/png', 'purpose' => 'maskable'],
        ['src' => $bp . 'assets/icons/icon.svg', 'sizes' => 'any', 'type' => 'image/svg+xml'],
    ],
    'shortcuts' => [
        ['name' => 'Obľúbené', 'url' => $bp . '#favorites'],
        ['name' => 'Nahrať hudbu', 'url' => $bp . '#upload'],
    ],
], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
