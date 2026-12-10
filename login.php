<?php
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/layout.php';
require __DIR__ . '/inc/mail.php';

if (current_user()) {
    header('Location: ' . base_path());
    exit;
}

$error = null;
$username = '';
// prihlásenie jednorazovým odkazom z e-mailu
if (isset($_GET['magic'])) {
    require_once __DIR__ . '/inc/secmail.php';
    if (too_many_attempts()) {
        $error = 'Príliš veľa neúspešných pokusov. Skúste to o 15 minút.';
    } else {
        $m = email_token_use((string)$_GET['magic'], 'login');
        $mu = $m ? user_row((int)$m['user_id']) : null;
        if ($mu && (int)$mu['email_verified'] && strcasecmp((string)$mu['email'], (string)$m['email']) === 0) {
            log_attempt($mu['username'], true);
            login_user((int)$mu['id'], 'odkaz z e-mailu');
            header('Location: ' . base_path());
            exit;
        }
        log_attempt('magic-link', false);
        $error = 'Prihlasovací odkaz je neplatný, už bol použitý alebo mu vypršala platnosť.';
    }
}
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $username = trim((string)($_POST['username'] ?? ''));
    $password = (string)($_POST['password'] ?? '');
    if (!csrf_check($_POST['csrf'] ?? null)) {
        $error = 'Platnosť formulára vypršala, skúste to znova.';
    } elseif (too_many_attempts()) {
        $error = 'Príliš veľa neúspešných pokusov. Skúste to o 15 minút.';
    } else {
        $st = db()->prepare('SELECT id, username, password_hash FROM ' . t('users') . ' WHERE username = ? OR email = ? LIMIT 1');
        $st->execute([$username, $username]);
        $row = $st->fetch();
        // pokusy počítame aj na účet (nie len na IP), aby sa heslo nedalo hádať z mnohých adries
        $account = $row ? $row['username'] : $username;
        if (too_many_attempts($account)) {
            $error = 'Účet je kvôli veľa neúspešným pokusom dočasne zablokovaný. Skúste to o 15 minút alebo sa prihláste odtlačkom prsta.';
        } elseif ($row && password_verify($password, $row['password_hash'])) {
            if (password_needs_rehash($row['password_hash'], PASSWORD_DEFAULT)) {
                db()->prepare('UPDATE ' . t('users') . ' SET password_hash = ? WHERE id = ?')
                    ->execute([password_hash($password, PASSWORD_DEFAULT), $row['id']]);
            }
            log_attempt($account, true);
            login_user((int)$row['id']);
            header('Location: ' . base_path());
            exit;
        } else {
            log_attempt($account, false);
            if ($row) {
                require_once __DIR__ . '/inc/secmail.php';
                notify_admins_lock($account);
            }
            usleep(random_int(200000, 500000));
            $error = 'Nesprávne meno alebo heslo.';
        }
    }
}

page_head('Prihlásenie', 'auth-page');
?>
<main class="auth-wrap">
  <div class="auth-card card shadow-lg">
    <div class="card-body p-4 p-md-5">
      <div class="text-center mb-4">
        <img src="<?= e(base_path()) ?>assets/icons/icon.svg" width="64" height="64" alt="">
        <h1 class="h3 mt-3 mb-1"><?= e(player_config()['app_name']) ?></h1>
        <p class="text-body-secondary">Prihláste sa a púšťajte si svoju hudbu</p>
      </div>
      <?php render_flash(); ?>
      <?php if ($error): ?><div class="alert alert-danger"><?= e($error) ?></div><?php endif; ?>
      <div id="wa-error" class="alert alert-danger d-none"></div>

      <button type="button" id="wa-login" class="btn btn-outline-primary btn-lg w-100 mb-3 d-none">
        <i class="bi bi-fingerprint"></i> Prihlásiť odtlačkom prsta
      </button>
      <div id="wa-sep" class="divider d-none"><span>alebo heslom</span></div>

      <form method="post" class="mt-2">
        <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>">
        <div class="form-floating mb-2">
          <input class="form-control" id="username" name="username" value="<?= e($username) ?>" autocomplete="username webauthn" required autofocus>
          <label for="username">Meno alebo e-mail</label>
        </div>
        <div class="form-floating mb-3">
          <input class="form-control" id="password" name="password" type="password" autocomplete="current-password" required>
          <label for="password">Heslo</label>
        </div>
        <button class="btn btn-primary btn-lg w-100"><i class="bi bi-box-arrow-in-right"></i> Prihlásiť sa</button>
      </form>
      <?php if (mail_enabled()): ?>
        <p class="text-center mt-3 mb-0 small"><a href="<?= e(base_path()) ?>forgot.php">Zabudli ste heslo?</a> · <a href="<?= e(base_path()) ?>forgot.php?mode=link">Prihlásiť sa odkazom z e-mailu</a></p>
      <?php endif; ?>
      <?php if (registration_mode() === 'open'): ?>
        <p class="text-center mt-4 mb-0">Nemáte účet? <a href="<?= e(base_path()) ?>register.php">Zaregistrujte sa</a></p>
      <?php endif; ?>
    </div>
  </div>
<p class="text-center small mt-2 mb-4"><a class="link-secondary" href="<?= e(base_path()) ?>cookies.php"><i class="bi bi-cookie"></i> Súkromie a cookies</a></p>
</main>
<script nonce="<?= e(csp_nonce()) ?>">window.PLAYER_CSRF = <?= json_encode(csrf_token()) ?>;</script>
<?php page_foot(['assets/js/auth.js']); ?>
