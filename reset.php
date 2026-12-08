<?php
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/layout.php';
require __DIR__ . '/inc/mail.php';

header('Referrer-Policy: no-referrer');
header('Cache-Control: no-store');

$token = (string)($_POST['token'] ?? $_GET['token'] ?? '');
$r = null;
$error = null;
if (too_many_attempts()) {
    $error = 'Príliš veľa neúspešných pokusov. Skúste to o 15 minút.';
} else {
    $r = password_reset_find($token);
    if (!$r && $token !== '') {
        log_attempt('reset-token', false);
    }
}

if ($r && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $p1 = (string)($_POST['password'] ?? '');
    $p2 = (string)($_POST['password2'] ?? '');
    if (!csrf_check($_POST['csrf'] ?? null)) {
        $error = 'Platnosť formulára vypršala, skúste to znova.';
    } elseif (mb_strlen($p1) < 8) {
        $error = 'Heslo musí mať aspoň 8 znakov.';
    } elseif ($p1 !== $p2) {
        $error = 'Heslá sa nezhodujú.';
    } elseif (mb_strtolower($p1) === mb_strtolower((string)$r['username'])) {
        $error = 'Heslo nesmie byť rovnaké ako meno.';
    } else {
        password_reset_complete($r, $p1);
        if (current_user()) {
            logout_user();
        }
        flash('success', 'Heslo bolo zmenené. Prihláste sa novým heslom.');
        header('Location: ' . base_path() . 'login.php');
        exit;
    }
}

page_head('Nové heslo', 'auth-page');
?>
<main class="auth-wrap">
  <div class="auth-card card shadow-lg">
    <div class="card-body p-4 p-md-5">
      <div class="text-center mb-4">
        <img src="<?= e(base_path()) ?>assets/icons/icon.svg" width="64" height="64" alt="">
        <h1 class="h3 mt-3 mb-1">Nové heslo</h1>
        <?php if ($r): ?><p class="text-body-secondary">Účet <b><?= e($r['username']) ?></b></p><?php endif; ?>
      </div>
      <?php if ($error): ?><div class="alert alert-danger"><?= e($error) ?></div><?php endif; ?>
      <?php if (!$r): ?>
        <?php if (!$error): ?><div class="alert alert-warning">Odkaz je neplatný, už bol použitý alebo mu vypršala platnosť.</div><?php endif; ?>
        <a class="btn btn-primary w-100" href="<?= e(base_path()) ?>forgot.php">Poslať nový odkaz</a>
      <?php else: ?>
        <form method="post">
          <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>">
          <input type="hidden" name="token" value="<?= e($token) ?>">
          <input type="text" name="username" value="<?= e($r['username']) ?>" autocomplete="username" hidden>
          <div class="form-floating mb-2">
            <input class="form-control" id="password" name="password" type="password" minlength="8" autocomplete="new-password" required autofocus>
            <label for="password">Nové heslo (min. 8 znakov)</label>
          </div>
          <div class="form-floating mb-3">
            <input class="form-control" id="password2" name="password2" type="password" minlength="8" autocomplete="new-password" required>
            <label for="password2">Nové heslo znova</label>
          </div>
          <button class="btn btn-primary btn-lg w-100"><i class="bi bi-check2"></i> Uložiť heslo</button>
          <p class="small text-body-secondary mt-3 mb-0">Po zmene budete odhlásený zo všetkých zariadení. Odtlačky prsta (passkeys) ostanú.</p>
        </form>
      <?php endif; ?>
      <p class="text-center mt-4 mb-0"><a href="<?= e(base_path()) ?>login.php"><i class="bi bi-arrow-left"></i> Späť na prihlásenie</a></p>
    </div>
  </div>
</main>
<?php page_foot();
