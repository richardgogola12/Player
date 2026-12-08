<?php
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/layout.php';
require __DIR__ . '/inc/mail.php';

if (current_user()) {
    header('Location: ' . base_path());
    exit;
}
header('Referrer-Policy: no-referrer');

$enabled = mail_enabled();
$sent = false;
$error = null;
$login = '';
if ($enabled && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $login = mb_substr(trim((string)($_POST['login'] ?? '')), 0, 190);
    if (!csrf_check($_POST['csrf'] ?? null)) {
        $error = 'Platnosť formulára vypršala, skúste to znova.';
    } elseif ($login === '') {
        $error = 'Zadajte meno alebo e-mail.';
    } else {
        $sent = true;
    }
}

page_head('Zabudnuté heslo', 'auth-page');
?>
<main class="auth-wrap">
  <div class="auth-card card shadow-lg">
    <div class="card-body p-4 p-md-5">
      <div class="text-center mb-4">
        <img src="<?= e(base_path()) ?>assets/icons/icon.svg" width="64" height="64" alt="">
        <h1 class="h3 mt-3 mb-1">Zabudnuté heslo</h1>
        <p class="text-body-secondary">Pošleme vám odkaz na nastavenie nového hesla</p>
      </div>
      <?php if (!$enabled): ?>
        <div class="alert alert-warning">Obnova hesla e-mailom nie je zapnutá. Požiadajte správcu, aby vám nastavil nové heslo.</div>
      <?php elseif ($sent): ?>
        <div class="alert alert-success"><i class="bi bi-envelope-check"></i> Ak účet „<?= e($login) ?>“ existuje a má zadaný e-mail, poslali sme naň odkaz na obnovenie hesla. Platí <?= RESET_TTL_MIN ?> minút.</div>
        <p class="small text-body-secondary">E-mail nedorazil? Pozrite aj priečinok Spam / Nevyžiadaná pošta. Ak účet nemá zadaný e-mail, heslo vám nastaví správca.</p>
      <?php else: ?>
        <?php if ($error): ?><div class="alert alert-danger"><?= e($error) ?></div><?php endif; ?>
        <form method="post">
          <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>">
          <div class="form-floating mb-3">
            <input class="form-control" id="login" name="login" value="<?= e($login) ?>" autocomplete="username" required autofocus>
            <label for="login">Meno alebo e-mail</label>
          </div>
          <button class="btn btn-primary btn-lg w-100"><i class="bi bi-envelope"></i> Poslať odkaz</button>
        </form>
      <?php endif; ?>
      <p class="text-center mt-4 mb-0"><a href="<?= e(base_path()) ?>login.php"><i class="bi bi-arrow-left"></i> Späť na prihlásenie</a></p>
    </div>
  </div>
</main>
<?php
page_foot();
// odoslanie až po odpovedi (ak to server vie), aby sa podľa času odpovede nedalo zistiť, či účet existuje
if ($sent) {
    if (function_exists('fastcgi_finish_request')) {
        fastcgi_finish_request();
    } elseif (function_exists('litespeed_finish_request')) {
        litespeed_finish_request();
    }
    session_write_close();
    password_reset_request($login);
}
