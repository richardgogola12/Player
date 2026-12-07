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
<?php
    // Vlastné CSS vkladáme priamo do stránky – dizajn funguje aj vtedy, keď sa súbor nenahrá alebo ho server zablokuje.
    $css = @file_get_contents(PLAYER_ROOT . '/assets/css/app.css');
    if ($css !== false && $css !== '') {
        echo "<style id=\"app-css\">\n" . $css . "\n</style>\n";
    } else {
        echo '<link rel="stylesheet" href="' . e(asset('assets/css/app.css')) . '">' . "\n";
    }
    ?>
<script nonce="<?= e(csp_nonce()) ?>">
  window.PLAYER_BASE = <?= json_encode(base_path()) ?>;
  // Téma: "auto" (podľa systému), "light" alebo "dark".
  (function () {
    var mode = 'auto';
    try { mode = localStorage.getItem('player.theme') || 'auto'; } catch (e) {}
    var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    function apply() {
      var m = mode === 'auto' ? (mq && !mq.matches ? 'light' : 'dark') : mode;
      document.documentElement.setAttribute('data-bs-theme', m);
      document.documentElement.setAttribute('data-theme-mode', mode);
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.content = m === 'light' ? '#f6f7fb' : '#0f1115';
    }
    window.PLAYER_THEME = {
      get: function () { return mode; },
      set: function (m) { mode = m; try { localStorage.setItem('player.theme', m); } catch (e) {} apply(); document.dispatchEvent(new CustomEvent('player:theme')); }
    };
    if (mq && mq.addEventListener) mq.addEventListener('change', function () { if (mode === 'auto') apply(); });
    apply();
  })();
</script>
</head>
<body class="<?= e($bodyClass) ?>">
<?php if (strpos($bodyClass, 'app-page') === false): ?>
<div class="theme-float"><?php theme_switch(); ?></div>
<?php endif; ?>
<?php
}

/** Prepínač témy: svetlá / podľa systému / tmavá. */
function theme_switch(string $extra = ''): void
{
    ?><div class="theme-switch <?= e($extra) ?>" role="group" aria-label="Téma">
  <button type="button" data-set-theme="light" title="Svetlá téma" aria-label="Svetlá téma"><i class="bi bi-sun"></i></button>
  <button type="button" data-set-theme="auto" title="Podľa systému" aria-label="Téma podľa systému"><i class="bi bi-circle-half"></i></button>
  <button type="button" data-set-theme="dark" title="Tmavá téma" aria-label="Tmavá téma"><i class="bi bi-moon-stars"></i></button>
</div><?php
}

function page_foot(array $scripts = []): void
{
    ?>
<script src="<?= e(asset('assets/vendor/bootstrap/bootstrap.bundle.min.js')) ?>"></script>
<script src="<?= e(asset('assets/js/common.js')) ?>"></script>
<script src="<?= e(asset('assets/js/combo.js')) ?>"></script>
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
