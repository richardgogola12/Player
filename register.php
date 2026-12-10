<?php
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/layout.php';

if (current_user()) {
    header('Location: ' . base_path());
    exit;
}

$errors = [];
$v = ['username' => '', 'email' => ''];
$mode = registration_mode();
$hasUsers = (int)db()->query('SELECT COUNT(*) FROM ' . t('users'))->fetchColumn() > 0;
if (!$hasUsers) {
    $mode = 'open'; // úplne prvý účet (administrátor)
}
$inviteCode = trim((string)($_POST['invite'] ?? ($_GET['invite'] ?? '')));
$invite = $inviteCode !== '' ? invite_find($inviteCode) : null;
$open = $mode === 'open' || ($mode === 'invite' && $invite);

if ($open && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $v['username'] = trim((string)($_POST['username'] ?? ''));
    $v['email'] = trim((string)($_POST['email'] ?? ''));
    $pass = (string)($_POST['password'] ?? '');
    $pass2 = (string)($_POST['password2'] ?? '');

    if (!csrf_check($_POST['csrf'] ?? null)) {
        $errors[] = 'Platnosť formulára vypršala, skúste to znova.';
    }
    if (too_many_attempts()) {
        $errors[] = 'Príliš veľa pokusov z vašej IP adresy. Skúste neskôr.';
    }
    if (!preg_match('/^[\p{L}\p{N}_.-]{3,50}$/u', $v['username'])) {
        $errors[] = 'Meno musí mať 3–50 znakov (písmená, čísla, _ . -).';
    }
    if ($v['email'] !== '' && !filter_var($v['email'], FILTER_VALIDATE_EMAIL)) {
        $errors[] = 'Neplatný e-mail.';
    }
    if (mb_strlen($pass) < 8) {
        $errors[] = 'Heslo musí mať aspoň 8 znakov.';
    }
    if ($pass !== $pass2) {
        $errors[] = 'Heslá sa nezhodujú.';
    }
    if (!$errors) {
        $st = db()->prepare('SELECT COUNT(*) FROM ' . t('users') . ' WHERE username = ? OR (email IS NOT NULL AND email = ?)');
        $st->execute([$v['username'], $v['email']]);
        if ($st->fetchColumn()) {
            $errors[] = 'Toto meno alebo e-mail už niekto používa.';
            log_attempt($v['username'], false);
        }
    }
    if (!$errors && $mode === 'invite') {
        // pozvánku „spotrebujeme“ atomicky, aby sa nedala použiť viackrát, než je povolené
        $st = db()->prepare('UPDATE ' . t('invites') . ' SET uses = uses + 1 WHERE code = ? AND uses < max_uses AND (expires_at IS NULL OR expires_at > NOW())');
        $st->execute([$inviteCode]);
        if ($st->rowCount() !== 1) {
            $errors[] = 'Pozvánka už nie je platná.';
        }
    }
    if (!$errors) {
        $isFirst = (int)db()->query('SELECT COUNT(*) FROM ' . t('users'))->fetchColumn() === 0;
        db()->prepare('INSERT INTO ' . t('users') . ' (username, email, password_hash, is_admin, created_at) VALUES (?, ?, ?, ?, NOW())')
            ->execute([$v['username'], $v['email'] ?: null, password_hash($pass, PASSWORD_DEFAULT), $isFirst ? 1 : 0]);
        $newId = (int)db()->lastInsertId();
        login_user($newId);
        require_once __DIR__ . '/inc/secmail.php';
        if ($v['email'] !== '') {
            email_verify_send($newId);
        }
        notify_admins_register($v['username'], $v['email']);
        sess_set('offer_passkey', true);
        header('Location: ' . base_path() . '#settings');
        exit;
    }
}

page_head('Registrácia', 'auth-page');
?>
<main class="auth-wrap">
  <div class="auth-card card shadow-lg">
    <div class="card-body p-4 p-md-5">
      <div class="text-center mb-4">
        <img src="<?= e(base_path()) ?>assets/icons/icon.svg" width="64" height="64" alt="">
        <h1 class="h3 mt-3 mb-1">Nový účet</h1>
        <p class="text-body-secondary">Po registrácii si môžete zapnúť prihlásenie odtlačkom prsta.</p>
      </div>
      <?php if (!$open && $mode === 'invite'): ?>
        <div class="alert alert-warning"><?= $inviteCode !== '' ? 'Pozvánka je neplatná, vypršala alebo už bola použitá.' : 'Registrácia je možná len s pozvánkou. Požiadajte administrátora o odkaz.' ?></div>
      <?php elseif (!$open): ?>
        <div class="alert alert-warning">Registrácia je momentálne vypnutá administrátorom.</div>
      <?php else: ?>
        <?php foreach ($errors as $err): ?><div class="alert alert-danger"><?= e($err) ?></div><?php endforeach; ?>
        <form method="post">
          <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>">
          <?php if ($invite): ?><input type="hidden" name="invite" value="<?= e($inviteCode) ?>"><div class="alert alert-success py-2 small"><i class="bi bi-envelope-check"></i> Registrujete sa s pozvánkou.</div><?php endif; ?>
          <div class="form-floating mb-2"><input class="form-control" id="username" name="username" value="<?= e($v['username']) ?>" autocomplete="username" required autofocus><label for="username">Používateľské meno</label></div>
          <div class="form-floating mb-2"><input class="form-control" id="email" name="email" type="email" value="<?= e($v['email']) ?>" autocomplete="email"><label for="email">E-mail (nepovinné)</label></div>
          <div class="form-floating mb-2"><input class="form-control" id="password" name="password" type="password" minlength="8" autocomplete="new-password" required><label for="password">Heslo (min. 8 znakov)</label></div>
          <div class="form-floating mb-3"><input class="form-control" id="password2" name="password2" type="password" minlength="8" autocomplete="new-password" required><label for="password2">Heslo znova</label></div>
          <button class="btn btn-primary btn-lg w-100"><i class="bi bi-person-plus"></i> Zaregistrovať sa</button>
        </form>
      <?php endif; ?>
      <p class="text-center mt-4 mb-0">Už máte účet? <a href="<?= e(base_path()) ?>login.php">Prihláste sa</a></p>
    </div>
  </div>
<p class="text-center small mt-2 mb-4"><a class="link-secondary" href="<?= e(base_path()) ?>cookies.php"><i class="bi bi-cookie"></i> Súkromie a cookies</a></p>
</main>
<?php page_foot(); ?>
