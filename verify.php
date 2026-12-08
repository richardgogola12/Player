<?php
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/layout.php';
require __DIR__ . '/inc/secmail.php';

header('Referrer-Policy: no-referrer');
header('Cache-Control: no-store');
$u = null;
$error = null;
if (too_many_attempts()) {
    $error = 'Príliš veľa neúspešných pokusov. Skúste to o 15 minút.';
} else {
    $u = email_verify_complete((string)($_GET['token'] ?? ''));
    if (!$u) {
        log_attempt('verify-token', false);
    }
}
page_head('Overenie e-mailu', 'auth-page');
?>
<main class="auth-wrap">
  <div class="auth-card card shadow-lg">
    <div class="card-body p-4 p-md-5 text-center">
      <img src="<?= e(base_path()) ?>assets/icons/icon.svg" width="64" height="64" alt="">
      <h1 class="h3 mt-3 mb-3">Overenie e-mailu</h1>
      <?php if ($u): ?>
        <div class="alert alert-success"><i class="bi bi-patch-check-fill"></i> E-mail <b><?= e((string)$u['email']) ?></b> je overený. Odteraz naň vieme poslať obnovenie hesla aj prihlasovací odkaz.</div>
      <?php else: ?>
        <div class="alert alert-warning"><?= e($error ?? 'Odkaz je neplatný, už bol použitý alebo mu vypršala platnosť. Nový pošlete v Nastavenia → Účet.') ?></div>
      <?php endif; ?>
      <a class="btn btn-primary w-100" href="<?= e(base_path()) ?>"><i class="bi bi-music-note-beamed"></i> Do prehrávača</a>
    </div>
  </div>
</main>
<?php page_foot();
