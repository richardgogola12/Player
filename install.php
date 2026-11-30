<?php
/**
 * Inštalátor: overí požiadavky, vytvorí tabuľky (prefix player_), admin účet a zapíše config.php.
 * Po úspešnej inštalácii sa sám zamkne (existencia config.php + storage/install.lock).
 */
declare(strict_types=1);

require __DIR__ . '/inc/bootstrap.php';
require_once __DIR__ . '/inc/schema.php';
require __DIR__ . '/inc/layout.php';

$locked = player_installed() || is_file(PLAYER_STORAGE . '/install.lock');
player_session_start();

$checks = [
    'PHP 8.0 alebo novší' => version_compare(PHP_VERSION, '8.0.0', '>='),
    'Rozšírenie pdo_mysql' => extension_loaded('pdo_mysql'),
    'Rozšírenie openssl (odtlačok prsta)' => extension_loaded('openssl'),
    'Rozšírenie mbstring' => extension_loaded('mbstring'),
    'Rozšírenie fileinfo' => extension_loaded('fileinfo'),
    'Zapisovateľný priečinok aplikácie (config.php)' => is_writable(PLAYER_ROOT) || is_writable(PLAYER_ROOT . '/config.php'),
    'Zapisovateľný priečinok storage/' => is_dir(PLAYER_STORAGE) && is_writable(PLAYER_STORAGE),
];
$optional = [
    'Rozšírenie gd (obaly albumov)' => extension_loaded('gd'),
    'ffmpeg (konverzia WMA/AIFF/APE…)' => ffmpeg_path() !== null,
];
$allOk = !in_array(false, $checks, true);

$errors = [];
$done = false;
$v = [
    'db_host' => $_POST['db_host'] ?? 'localhost',
    'db_port' => $_POST['db_port'] ?? '3306',
    'db_name' => $_POST['db_name'] ?? '',
    'db_user' => $_POST['db_user'] ?? '',
    'app_name' => $_POST['app_name'] ?? 'Player',
    'admin_user' => $_POST['admin_user'] ?? 'admin',
    'admin_email' => $_POST['admin_email'] ?? '',
];
$v = array_map(fn($x) => is_string($x) ? trim($x) : '', $v);

if (!$locked && $_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!csrf_check($_POST['csrf'] ?? null)) {
        $errors[] = 'Platnosť formulára vypršala, skúste znova.';
    }
    $pass = (string)($_POST['admin_pass'] ?? '');
    if (!preg_match('/^[\p{L}\p{N}_.-]{3,50}$/u', $v['admin_user'])) {
        $errors[] = 'Používateľské meno admina: 3–50 znakov (písmená, čísla, _ . -).';
    }
    if (mb_strlen($pass) < 8) {
        $errors[] = 'Heslo admina musí mať aspoň 8 znakov.';
    }
    if ($v['admin_email'] !== '' && !filter_var($v['admin_email'], FILTER_VALIDATE_EMAIL)) {
        $errors[] = 'Neplatný e-mail.';
    }
    if (!$allOk) {
        $errors[] = 'Server nespĺňa požiadavky.';
    }

    if (!$errors) {
        $prefix = 'player_';
        try {
            $dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $v['db_host'], (int)$v['db_port'], $v['db_name']);
            $pdo = new PDO($dsn, $v['db_user'], (string)($_POST['db_pass'] ?? ''), [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
            foreach (player_schema($prefix) as $sql) {
                $pdo->exec($sql);
            }
            $st = $pdo->prepare("SELECT COUNT(*) FROM `{$prefix}users` WHERE username = ?");
            $st->execute([$v['admin_user']]);
            if ($st->fetchColumn()) {
                $pdo->prepare("UPDATE `{$prefix}users` SET password_hash = ?, is_admin = 1 WHERE username = ?")
                    ->execute([password_hash($pass, PASSWORD_DEFAULT), $v['admin_user']]);
            } else {
                $pdo->prepare("INSERT INTO `{$prefix}users` (username, email, password_hash, is_admin, created_at) VALUES (?, ?, ?, 1, NOW())")
                    ->execute([$v['admin_user'], $v['admin_email'] ?: null, password_hash($pass, PASSWORD_DEFAULT)]);
            }
            $pdo->exec("INSERT IGNORE INTO `{$prefix}settings` (k, v) VALUES ('allow_registration', '1'), ('installed_at', NOW())");
            $pdo->prepare("INSERT INTO `{$prefix}settings` (k, v) VALUES ('schema_version', ?) ON DUPLICATE KEY UPDATE v = VALUES(v)")->execute([(string)PLAYER_SCHEMA_VERSION]);

            $config = [
                'db_host' => $v['db_host'],
                'db_port' => (int)$v['db_port'],
                'db_name' => $v['db_name'],
                'db_user' => $v['db_user'],
                'db_pass' => (string)($_POST['db_pass'] ?? ''),
                'db_prefix' => $prefix,
                'app_name' => $v['app_name'] ?: 'Player',
                // Unikátny názov session cookie, aby sa nebil s inými aplikáciami na tom istom serveri.
                'session_name' => 'PLAYER_' . strtoupper(bin2hex(random_bytes(4))),
                'secret' => bin2hex(random_bytes(32)),
                'max_upload_mb' => 200,
            ];
            $php = "<?php\n// Vygenerované inštalátorom " . date('Y-m-d H:i') . ". NEPRIDÁVAJ do gitu!\nreturn " . var_export($config, true) . ";\n";
            if (file_put_contents(PLAYER_ROOT . '/config.php', $php, LOCK_EX) === false) {
                throw new RuntimeException('Nepodarilo sa zapísať config.php');
            }
            @chmod(PLAYER_ROOT . '/config.php', 0640);
            file_put_contents(PLAYER_STORAGE . '/install.lock', date('c'));
            // Dočasnú session inštalátora zrušíme, aplikácia použije vlastnú (unikátne pomenovanú).
            $_SESSION = [];
            session_destroy();
            setcookie(session_name(), '', ['expires' => time() - 3600, 'path' => base_path()]);
            $done = true;
            $locked = true;
        } catch (Throwable $ex) {
            $errors[] = 'Chyba: ' . $ex->getMessage();
        }
    }
}

page_head('Inštalácia', 'auth-page');
?>
<main class="auth-wrap">
  <div class="auth-card card shadow-lg" style="max-width:640px">
    <div class="card-body p-4 p-md-5">
      <div class="text-center mb-4">
        <img src="<?= e(base_path()) ?>assets/icons/icon.svg" width="64" height="64" alt="">
        <h1 class="h3 mt-3 mb-1">Inštalácia prehrávača</h1>
        <p class="text-body-secondary mb-0">Vytvorí tabuľky s prefixom <code>player_</code> a konfiguračný súbor.</p>
      </div>

      <?php if ($done): ?>
        <div class="alert alert-success">
          <h2 class="h5"><i class="bi bi-check-circle"></i> Hotovo!</h2>
          Inštalácia prebehla úspešne a inštalátor je teraz zamknutý.
          Odporúčame <strong>zmazať súbor install.php</strong> (dá sa to aj v administrácii → Upratovanie).
        </div>
        <a class="btn btn-primary w-100 btn-lg" href="<?= e(base_path()) ?>login.php">Prejsť na prihlásenie</a>
      <?php elseif ($locked): ?>
        <div class="alert alert-warning mb-3">
          <i class="bi bi-lock"></i> Aplikácia je už nainštalovaná, inštalátor je zamknutý.
          Ak chcete inštalovať znova, zmažte <code>config.php</code> a <code>storage/install.lock</code>.
        </div>
        <a class="btn btn-primary w-100" href="<?= e(base_path()) ?>">Otvoriť prehrávač</a>
      <?php else: ?>
        <h2 class="h6 text-uppercase text-body-secondary">Požiadavky</h2>
        <ul class="list-group mb-4">
          <?php foreach ($checks as $label => $ok): ?>
            <li class="list-group-item d-flex justify-content-between"><?= e($label) ?>
              <span class="<?= $ok ? 'text-success' : 'text-danger' ?>"><i class="bi <?= $ok ? 'bi-check-lg' : 'bi-x-lg' ?>"></i></span></li>
          <?php endforeach; ?>
          <?php foreach ($optional as $label => $ok): ?>
            <li class="list-group-item d-flex justify-content-between"><span><?= e($label) ?> <small class="text-body-secondary">voliteľné</small></span>
              <span class="<?= $ok ? 'text-success' : 'text-warning' ?>"><i class="bi <?= $ok ? 'bi-check-lg' : 'bi-dash-lg' ?>"></i></span></li>
          <?php endforeach; ?>
        </ul>

        <?php foreach ($errors as $err): ?>
          <div class="alert alert-danger"><?= e($err) ?></div>
        <?php endforeach; ?>

        <form method="post" autocomplete="off">
          <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>">
          <h2 class="h6 text-uppercase text-body-secondary">Databáza MySQL</h2>
          <div class="row g-2 mb-2">
            <div class="col-8 form-floating"><input class="form-control" id="db_host" name="db_host" value="<?= e($v['db_host']) ?>" required><label for="db_host">Host</label></div>
            <div class="col-4 form-floating"><input class="form-control" id="db_port" name="db_port" value="<?= e($v['db_port']) ?>" inputmode="numeric" required><label for="db_port">Port</label></div>
          </div>
          <div class="form-floating mb-2"><input class="form-control" id="db_name" name="db_name" value="<?= e($v['db_name']) ?>" required><label for="db_name">Názov databázy</label></div>
          <div class="form-floating mb-2"><input class="form-control" id="db_user" name="db_user" value="<?= e($v['db_user']) ?>" required><label for="db_user">Používateľ</label></div>
          <div class="form-floating mb-4"><input class="form-control" id="db_pass" name="db_pass" type="password"><label for="db_pass">Heslo</label></div>

          <h2 class="h6 text-uppercase text-body-secondary">Aplikácia a administrátor</h2>
          <div class="form-floating mb-2"><input class="form-control" id="app_name" name="app_name" value="<?= e($v['app_name']) ?>"><label for="app_name">Názov aplikácie</label></div>
          <div class="form-floating mb-2"><input class="form-control" id="admin_user" name="admin_user" value="<?= e($v['admin_user']) ?>" required><label for="admin_user">Admin – používateľské meno</label></div>
          <div class="form-floating mb-2"><input class="form-control" id="admin_email" name="admin_email" type="email" value="<?= e($v['admin_email']) ?>"><label for="admin_email">Admin – e-mail (nepovinné)</label></div>
          <div class="form-floating mb-4"><input class="form-control" id="admin_pass" name="admin_pass" type="password" minlength="8" required><label for="admin_pass">Admin – heslo (min. 8 znakov)</label></div>

          <button class="btn btn-primary btn-lg w-100" <?= $allOk ? '' : 'disabled' ?>><i class="bi bi-download"></i> Nainštalovať</button>
        </form>
      <?php endif; ?>
    </div>
  </div>
</main>
<?php page_foot(); ?>
