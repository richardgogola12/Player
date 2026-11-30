<?php
declare(strict_types=1);

function asset(string $path): string
{
    $file = PLAYER_ROOT . '/' . $path;
    $v = is_file($file) ? substr(md5((string)filemtime($file)), 0, 8) : PLAYER_VERSION;
    return base_path() . $path . '?v=' . $v;
}

function page_head(string $title, string $bodyClass = ''): void
{
    $app = e(player_config()['app_name'] ?? 'Player');
    $bp = e(base_path());
    ?><!doctype html>
<html lang="sk" data-bs-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title><?= e($title) ?> · <?= $app ?></title>
<meta name="theme-color" content="#0f1115">
<meta name="color-scheme" content="dark light">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="<?= $app ?>">
<link rel="manifest" href="<?= $bp ?>manifest.php">
<link rel="icon" href="<?= $bp ?>assets/icons/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="<?= $bp ?>assets/icons/apple-touch-icon.png">
<link rel="stylesheet" href="<?= e(asset('assets/vendor/bootstrap/bootstrap.min.css')) ?>">
<link rel="stylesheet" href="<?= e(asset('assets/vendor/bootstrap-icons/bootstrap-icons.min.css')) ?>">
<link rel="stylesheet" href="<?= e(asset('assets/css/app.css')) ?>">
<script>
  (function(){try{var t=localStorage.getItem('player.theme');if(t){document.documentElement.setAttribute('data-bs-theme',t);}}catch(e){}})();
  window.PLAYER_BASE = <?= json_encode(base_path()) ?>;
</script>
</head>
<body class="<?= e($bodyClass) ?>">
<?php
}

function page_foot(array $scripts = []): void
{
    ?>
<script src="<?= e(asset('assets/vendor/bootstrap/bootstrap.bundle.min.js')) ?>"></script>
<script src="<?= e(asset('assets/js/common.js')) ?>"></script>
<?php foreach ($scripts as $s): ?>
<script src="<?= e(asset($s)) ?>"></script>
<?php endforeach; ?>
</body>
</html>
<?php
}

function flash(string $type, string $msg): void
{
    $f = sess_get('flash', []);
    $f[] = [$type, $msg];
    sess_set('flash', $f);
}

function render_flash(): void
{
    foreach (sess_get('flash', []) as [$type, $msg]) {
        echo '<div class="alert alert-' . e($type) . ' alert-dismissible fade show" role="alert">' . e($msg)
            . '<button type="button" class="btn-close" data-bs-dismiss="alert" aria-label="Zavrieť"></button></div>';
    }
    sess_del('flash');
}
