<?php
/** Administrácia: prehľad, používatelia, skladby, upratovanie projektu, nastavenia. */
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/layout.php';
require __DIR__ . '/inc/library.php';
require_once __DIR__ . '/inc/schema.php';
require __DIR__ . '/inc/cleanup.php';
require __DIR__ . '/inc/updater.php';
require __DIR__ . '/inc/security.php';
require __DIR__ . '/inc/export.php';
require __DIR__ . '/inc/mail.php';

$me = require_login();
if (!$me['is_admin']) {
    http_response_code(403);
    exit('Prístup zamietnutý.');
}
$tab = preg_replace('/[^a-z]/', '', (string)($_GET['tab'] ?? 'dashboard')) ?: 'dashboard';

function admin_log(string $action, string $details = ''): void
{
    db()->prepare('INSERT INTO ' . t('admin_log') . ' (user_id, action, details, created_at) VALUES (?, ?, ?, NOW())')
        ->execute([current_user()['id'] ?? null, $action, mb_substr($details, 0, 2000)]);
}

function back(string $tab, string $extra = ''): void
{
    header('Location: ' . base_path() . 'admin.php?tab=' . $tab . $extra);
    exit;
}

/** Akcie, pri ktorých treba znova zadať heslo (ak od posledného zadania ubehlo viac ako 15 minút). */
const ADMIN_SENSITIVE = ['toggle_admin', 'reset_password', 'delete_user', 'delete_passkeys', 'delete_tracks', 'settings', 'security_settings',
    'update_settings', 'update_apply', 'update_rollback', 'backup_restore', 'wa_reset_origin', 'user_quota', 'revoke_user_sessions', 'db_dump', 'mail_settings', 'mail_test', 'send_reset', 'user_email'];

/** Stránka „Potvrďte heslo“ – po zadaní hesla sa pôvodná akcia vykoná bez ďalšieho klikania. */
function admin_reauth_page(?string $error): void
{
    page_head('Potvrdenie hesla', 'auth-page');
    $fields = '';
    foreach ($_POST as $k => $v) {
        if (in_array($k, ['csrf', 'reauth_password'], true)) {
            continue;
        }
        foreach ((is_array($v) ? $v : [$v]) as $item) {
            if (is_array($item)) {
                continue;
            }
            $fields .= '<input type="hidden" name="' . e(is_array($v) ? $k . '[]' : $k) . '" value="' . e((string)$item) . '">';
        }
    }
    ?>
<main class="auth-wrap"><div class="auth-card card shadow-lg"><div class="card-body p-4 p-md-5">
  <h1 class="h4 mb-2"><i class="bi bi-shield-lock"></i> Potvrďte heslo</h1>
  <p class="text-body-secondary">Táto akcia je citlivá. Pre istotu zadajte svoje heslo (platí 15 minút).</p>
  <?php if ($error): ?><div class="alert alert-danger"><?= e($error) ?></div><?php endif; ?>
  <form method="post">
    <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><?= $fields ?>
    <input type="text" name="username" value="<?= e(current_user()['username'] ?? '') ?>" autocomplete="username" hidden>
    <div class="form-floating mb-3"><input class="form-control" type="password" id="reauth_password" name="reauth_password" autocomplete="current-password" required autofocus><label for="reauth_password">Heslo</label></div>
    <div class="d-flex gap-2"><button class="btn btn-primary">Potvrdiť a pokračovať</button><a class="btn btn-outline-secondary" href="<?= e(base_path()) ?>admin.php?tab=<?= e((string)($_GET['tab'] ?? 'dashboard')) ?>">Zrušiť</a></div>
  </form>
</div></div></main>
<?php
    page_foot();
}

// ---------------- POST akcie ----------------
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!csrf_check($_POST['csrf'] ?? null)) {
        flash('danger', 'Platnosť formulára vypršala.');
        back($tab);
    }
    $do = (string)($_POST['do'] ?? '');
    if (in_array($do, ADMIN_SENSITIVE, true) && !recent_auth()) {
        $pw = (string)($_POST['reauth_password'] ?? '');
        if ($pw === '' || !reauth_with_password((int)$me['id'], $pw)) {
            admin_reauth_page($pw !== '' ? (too_many_attempts($me['username']) ? 'Príliš veľa pokusov, skúste o 15 minút.' : 'Nesprávne heslo.') : null);
            exit;
        }
    }
    try {
        switch ($do) {
            case 'cleanup':
                $tasks = (array)($_POST['tasks'] ?? []);
                $msgs = [];
                foreach (cleanup_tasks() as $key => $task) {
                    if (in_array($key, $tasks, true)) {
                        $n = $task['run']();
                        $msgs[] = $task['label'] . ': ' . $n;
                    }
                }
                if ($msgs) {
                    admin_log('cleanup', implode('; ', $msgs));
                    flash('success', 'Upratané – ' . implode(' · ', $msgs));
                } else {
                    flash('warning', 'Nevybrali ste žiadnu úlohu.');
                }
                back('cleanup');

            case 'toggle_admin':
                $id = (int)$_POST['id'];
                if ($id === (int)$me['id']) {
                    flash('warning', 'Sami sebe admin práva odobrať nemôžete.');
                    back('users');
                }
                db()->prepare('UPDATE ' . t('users') . ' SET is_admin = 1 - is_admin WHERE id = ?')->execute([$id]);
                admin_log('toggle_admin', "user #$id");
                flash('success', 'Práva zmenené.');
                back('users');

            case 'reset_password':
                $id = (int)$_POST['id'];
                $pass = substr(strtr(base64_encode(random_bytes(12)), '+/', 'xy'), 0, 14);
                db()->prepare('UPDATE ' . t('users') . ' SET password_hash = ? WHERE id = ?')->execute([password_hash($pass, PASSWORD_DEFAULT), $id]);
                sessions_revoke_user($id);
                admin_log('reset_password', "user #$id");
                flash('success', "Nové heslo používateľa #$id: $pass (zobrazí sa len raz)");
                back('users');

            case 'send_reset':
                $id = (int)$_POST['id'];
                $st = db()->prepare('SELECT username, email FROM ' . t('users') . ' WHERE id = ?');
                $st->execute([$id]);
                $u = $st->fetch();
                if (!$u || !filter_var((string)$u['email'], FILTER_VALIDATE_EMAIL)) {
                    flash('warning', 'Používateľ nemá zadaný e-mail.');
                } elseif (!mail_enabled()) {
                    flash('warning', 'Odosielanie e-mailov nie je zapnuté (Nastavenia → E-maily).');
                } else {
                    password_reset_request((string)$u['username']);
                    admin_log('send_reset', "user #$id");
                    flash('success', 'Odkaz na obnovu hesla odoslaný na ' . $u['email'] . ' (ak to limit dovolil – max. 3 za hodinu).');
                }
                back('users');

            case 'user_email':
                $id = (int)$_POST['id'];
                $em = trim((string)($_POST['email'] ?? ''));
                if ($em !== '' && !filter_var($em, FILTER_VALIDATE_EMAIL)) {
                    flash('warning', 'Neplatný e-mail.');
                    back('users');
                }
                $st = db()->prepare('SELECT COUNT(*) FROM ' . t('users') . ' WHERE email = ? AND id <> ?');
                $st->execute([$em, $id]);
                if ($em !== '' && (int)$st->fetchColumn() > 0) {
                    flash('warning', 'Tento e-mail už má iný účet.');
                    back('users');
                }
                require_once __DIR__ . '/inc/secmail.php';
                $msg = user_email_set($id, $em);
                admin_log('user_email', "user #$id");
                flash('success', $msg);
                back('users');

            case 'mail_settings':
                set_setting('mail_on', !empty($_POST['mail_on']) ? '1' : '0');
                set_setting('mail_method', ($_POST['mail_method'] ?? '') === 'smtp' ? 'smtp' : 'mail');
                $from = trim((string)($_POST['mail_from'] ?? ''));
                set_setting('mail_from', filter_var($from, FILTER_VALIDATE_EMAIL) ? $from : '');
                set_setting('mail_from_name', mb_substr(trim(str_replace(["\r", "\n"], ' ', (string)($_POST['mail_from_name'] ?? ''))), 0, 80));
                set_setting('mail_smtp_host', preg_replace('/[^A-Za-z0-9.-]/', '', (string)($_POST['mail_smtp_host'] ?? '')));
                set_setting('mail_smtp_port', (string)max(1, min(65535, (int)($_POST['mail_smtp_port'] ?? 587))));
                set_setting('mail_smtp_secure', in_array($_POST['mail_smtp_secure'] ?? '', ['ssl', 'tls', 'none'], true) ? $_POST['mail_smtp_secure'] : 'tls');
                set_setting('mail_smtp_user', mb_substr(trim((string)($_POST['mail_smtp_user'] ?? '')), 0, 190));
                if (!empty($_POST['mail_smtp_pass_clear'])) {
                    set_setting('mail_smtp_pass', '');
                } elseif ((string)($_POST['mail_smtp_pass'] ?? '') !== '') {
                    set_setting('mail_smtp_pass', mail_secret_encrypt((string)$_POST['mail_smtp_pass']));
                }
                set_setting('notify_register', !empty($_POST['notify_register']) ? '1' : '0');
                set_setting('notify_lock', !empty($_POST['notify_lock']) ? '1' : '0');
                $url = trim((string)($_POST['mail_app_url'] ?? ''));
                set_setting('mail_app_url', preg_match('#^https?://[^/\s]+(/\S*)?$#i', $url) ? rtrim($url, '/') . '/' : '');
                if (!filter_var($from, FILTER_VALIDATE_EMAIL) && !empty($_POST['mail_on'])) {
                    flash('warning', 'Zadajte platnú adresu odosielateľa – bez nej sa e-maily neposielajú.');
                }
                admin_log('mail_settings', 'on=' . (!empty($_POST['mail_on']) ? 1 : 0) . ', method=' . (($_POST['mail_method'] ?? '') === 'smtp' ? 'smtp' : 'mail'));
                flash('success', 'Nastavenia e-mailov uložené.');
                back('settings', '#mail');

            case 'mail_test':
                $to = trim((string)($_POST['to'] ?? '')) ?: (string)($me['email'] ?? '');
                try {
                    $app = player_config()['app_name'] ?? 'Player';
                    $intro = 'Toto je testovací e-mail z aplikácie ' . $app . '. Ak ste ho dostali, odosielanie funguje a obnova hesla e-mailom je pripravená.';
                    send_mail($to, "Test e-mailu – $app", $intro, mail_html('Test e-mailu', $intro));
                    flash('success', 'Testovací e-mail odoslaný na ' . $to . '. Ak nedorazí, pozrite priečinok Spam.');
                } catch (Throwable $ex) {
                    flash('danger', 'E-mail sa nepodarilo odoslať: ' . $ex->getMessage());
                }
                admin_log('mail_test');
                back('settings', '#mail');

            case 'delete_user':
                $id = (int)$_POST['id'];
                if ($id === (int)$me['id']) {
                    flash('warning', 'Nemôžete zmazať sami seba.');
                    back('users');
                }
                $st = db()->prepare('SELECT id FROM ' . t('tracks') . ' WHERE user_id = ?');
                $st->execute([$id]);
                foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $tid) {
                    delete_track((int)$tid, null);
                }
                @rmdir(music_dir() . '/' . $id);
                db()->prepare('DELETE FROM ' . t('users') . ' WHERE id = ?')->execute([$id]);
                admin_log('delete_user', "user #$id");
                flash('success', 'Používateľ a jeho hudba boli zmazaní.');
                back('users');

            case 'revoke_user_sessions':
                $id = (int)$_POST['id'];
                $n = sessions_revoke_user($id, $id === (int)$me['id'] ? current_session_id() : '');
                admin_log('revoke_sessions', "user #$id, $n");
                flash('success', "Odhlásené zariadenia: $n");
                back('users');

            case 'user_quota':
                $id = (int)$_POST['id'];
                $q = trim((string)($_POST['quota'] ?? ''));
                set_setting('quota_' . $id, $q === '' ? '' : (string)max(0, (float)$q));
                admin_log('user_quota', "user #$id: " . ($q === '' ? 'spoločná' : $q . ' MB'));
                flash('success', 'Kvóta uložená.');
                back('users');

            case 'delete_passkeys':
                $id = (int)$_POST['id'];
                db()->prepare('DELETE FROM ' . t('webauthn') . ' WHERE user_id = ?')->execute([$id]);
                admin_log('delete_passkeys', "user #$id");
                flash('success', 'Odtlačky/passkeys používateľa boli odstránené.');
                back('users');

            case 'delete_tracks':
                $ids = array_map('intval', (array)($_POST['ids'] ?? []));
                $n = 0;
                foreach ($ids as $tid) {
                    $n += delete_track($tid, null) ? 1 : 0;
                }
                admin_log('delete_tracks', "$n skladieb");
                flash('success', "Zmazané skladby: $n");
                back('tracks', isset($_POST['q']) ? '&q=' . urlencode((string)$_POST['q']) : '');

            case 'settings':
                $mode = in_array($_POST['registration_mode'] ?? '', ['open', 'invite', 'closed'], true) ? $_POST['registration_mode'] : 'closed';
                set_setting('registration_mode', $mode);
                set_setting('allow_registration', $mode === 'closed' ? '0' : '1');
                admin_log('settings', 'registration=' . $mode);
                flash('success', 'Nastavenia uložené.');
                back('settings');

            case 'security_settings':
                $idle = max(0.05, min(365, (float)($_POST['session_idle_days'] ?? 14)));
                $max = max(1, min(3650, (float)($_POST['session_max_days'] ?? 60)));
                set_setting('session_idle_days', (string)$idle);
                set_setting('session_max_days', (string)max($max, ceil($idle)));
                set_setting('quota_mb', (string)max(0, (float)($_POST['quota_mb'] ?? 0)));
                set_setting('uploads_per_hour', (string)max(0, (int)($_POST['uploads_per_hour'] ?? 300)));
                set_setting('allow_shares', !empty($_POST['allow_shares']) ? '1' : '0');
                admin_log('security_settings', "idle=$idle d, max=$max d, quota=" . (float)($_POST['quota_mb'] ?? 0) . ' MB');
                flash('success', 'Bezpečnostné nastavenia uložené.');
                back('settings');

            case 'wa_reset_origin':
                set_setting('webauthn_origin', '');
                admin_log('wa_reset_origin');
                flash('success', 'Adresa pre odtlačok prsta bola vynulovaná – uloží sa pri ďalšom použití odtlačku.');
                back('settings');

            case 'invite_create':
                $code = substr(strtr(base64_encode(random_bytes(18)), '+/', 'Ab'), 0, 20);
                $code = preg_replace('/[^A-Za-z0-9]/', 'x', $code);
                $days = (int)($_POST['days'] ?? 7);
                db()->prepare('INSERT INTO ' . t('invites') . ' (code, created_by, note, max_uses, expires_at, created_at) VALUES (?, ?, ?, ?, ' . ($days > 0 ? 'NOW() + INTERVAL ' . min(365, $days) . ' DAY' : 'NULL') . ', NOW())')
                    ->execute([$code, (int)$me['id'], mb_substr(trim((string)($_POST['note'] ?? '')), 0, 120), max(1, min(1000, (int)($_POST['max_uses'] ?? 1)))]);
                admin_log('invite_create', mb_substr(trim((string)($_POST['note'] ?? '')), 0, 120));
                flash('success', 'Pozvánka vytvorená – skopírujte odkaz nižšie.');
                back('settings');

            case 'invite_delete':
                db()->prepare('DELETE FROM ' . t('invites') . ' WHERE code = ?')->execute([(string)($_POST['code'] ?? '')]);
                admin_log('invite_delete');
                flash('success', 'Pozvánka zrušená.');
                back('settings');

            case 'update_settings':
                set_setting('update_repo', trim((string)($_POST['repo'] ?? '')) ?: UPDATE_DEFAULT_REPO);
                set_setting('update_branch', trim((string)($_POST['branch'] ?? '')) ?: UPDATE_DEFAULT_BRANCH);
                if (!empty($_POST['clear_token'])) {
                    set_setting('update_token', '');
                } elseif (trim((string)($_POST['token'] ?? '')) !== '') {
                    set_setting('update_token', trim((string)$_POST['token']));
                }
                flash('success', 'Nastavenia aktualizácie uložené.');
                back('update');

            case 'update_apply':
                $r = update_apply();
                admin_log('update', 'commit ' . substr($r['commit']['sha'], 0, 7) . ', zmenených súborov: ' . $r['changed'] . ', záloha ' . $r['backup'] . ($r['rolledBack'] ? ', VRÁTENÉ: ' . implode('; ', $r['problems']) : ''));
                if ($r['rolledBack']) {
                    flash('danger', 'Nová verzia neprešla kontrolou (' . implode('; ', array_slice($r['problems'], 0, 5)) . '), preto bola automaticky vrátená predchádzajúca verzia. Nič sa nepokazilo.');
                } elseif ($r['errors']) {
                    flash('warning', 'Aktualizácia prebehla, ale niektoré súbory sa nepodarilo zapísať (skontrolujte práva): ' . implode(', ', array_slice($r['errors'], 0, 10)));
                } else {
                    flash('success', 'Aktualizované na verziu ' . substr($r['commit']['sha'], 0, 7) . ' (' . $r['commit']['message'] . '). Zmenených súborov: ' . $r['changed'] . '. Záloha: ' . $r['backup']);
                }
                back('update');

            case 'update_rollback':
                $name = (string)setting('last_update_backup', '');
                if ($name === '' || !is_file(backup_dir() . '/' . basename($name))) {
                    flash('warning', 'Záloha pred poslednou aktualizáciou sa nenašla.');
                    back('update');
                }
                $r = backup_restore($name);
                set_setting('installed_commit', (string)setting('previous_commit', ''));
                set_setting('last_update_backup', '');
                admin_log('update_rollback', $name);
                flash($r['errors'] ? 'warning' : 'success', 'Vrátená verzia spred poslednej aktualizácie. Zmenených súborov: ' . $r['changed']);
                back('update');

            case 'db_dump':
                admin_log('db_dump', '');
                db_dump_stream();

            case 'backup_create':
                $name = create_backup('rucna');
                admin_log('backup', $name);
                flash('success', 'Záloha vytvorená: ' . $name);
                back('update');

            case 'backup_restore':
                $r = backup_restore((string)($_POST['name'] ?? ''));
                admin_log('restore', (string)$_POST['name']);
                flash($r['errors'] ? 'warning' : 'success', 'Záloha obnovená, zmenených súborov: ' . $r['changed'] . ($r['errors'] ? '. Nezapísané: ' . implode(', ', array_slice($r['errors'], 0, 10)) : ''));
                back('update');

            case 'backup_delete':
                $name = basename((string)($_POST['name'] ?? ''));
                if (preg_match('/^code-[\w-]+\.zip$/', $name)) {
                    @unlink(backup_dir() . '/' . $name);
                    admin_log('backup_delete', $name);
                }
                flash('success', 'Záloha zmazaná.');
                back('update');

            case 'repair_schema':
                player_schema_apply(db(), player_config()['db_prefix']);
                admin_log('repair_schema');
                flash('success', 'Tabuľky skontrolované / doplnené.');
                back('settings');
        }
    } catch (Throwable $ex) {
        flash('danger', 'Chyba: ' . $ex->getMessage());
        back($tab);
    }
}

// ---------------- dáta pre zobrazenie ----------------
$stats = [
    'users' => (int)db()->query('SELECT COUNT(*) FROM ' . t('users'))->fetchColumn(),
    'tracks' => (int)db()->query('SELECT COUNT(*) FROM ' . t('tracks'))->fetchColumn(),
    'size' => (float)db()->query('SELECT COALESCE(SUM(file_size),0) FROM ' . t('tracks'))->fetchColumn(),
    'duration' => (float)db()->query('SELECT COALESCE(SUM(duration),0) FROM ' . t('tracks'))->fetchColumn(),
    'playlists' => (int)db()->query('SELECT COUNT(*) FROM ' . t('playlists'))->fetchColumn(),
    'plays' => (int)db()->query('SELECT COUNT(*) FROM ' . t('history'))->fetchColumn(),
];

page_head('Administrácia', 'admin-page');
$bp = e(base_path());
$tabs = ['dashboard' => ['bi-speedometer2', 'Prehľad'], 'users' => ['bi-people', 'Používatelia'], 'tracks' => ['bi-music-note-list', 'Skladby'],
    'cleanup' => ['bi-stars', 'Upratovanie'], 'update' => ['bi-cloud-download', 'Aktualizácia'], 'settings' => ['bi-gear', 'Nastavenia'], 'log' => ['bi-journal-text', 'Záznam']];
?>
<nav class="navbar sticky-top">
  <div class="container-xl">
    <a class="navbar-brand d-flex align-items-center gap-2 fw-bold" href="<?= $bp ?>"><img src="<?= $bp ?>assets/icons/icon.svg" width="28" height="28" alt=""> Administrácia</a>
    <a class="btn btn-sm btn-outline-secondary btn-pill" href="<?= $bp ?>"><i class="bi bi-arrow-left"></i> Späť do prehrávača</a>
  </div>
</nav>
<div class="container-xl py-4">
  <ul class="nav nav-pills mb-4 flex-nowrap overflow-auto pb-1">
    <?php foreach ($tabs as $k => [$icon, $label]): ?>
      <li class="nav-item"><a class="nav-link text-nowrap <?= $tab === $k ? 'active' : '' ?>" href="?tab=<?= $k ?>"><i class="bi <?= $icon ?>"></i> <?= $label ?></a></li>
    <?php endforeach; ?>
  </ul>
  <?php render_flash(); ?>

<?php if ($tab === 'dashboard'): ?>
  <?php
    $disk = @disk_free_space(PLAYER_STORAGE);
    $preview = cleanup_preview();
    $junk = array_sum(array_column($preview, 'count'));
  ?>
  <div class="row g-3 mb-4">
    <?php foreach ([['Používatelia', $stats['users']], ['Skladby', $stats['tracks']], ['Úložisko hudby', format_bytes($stats['size'])],
        ['Hudba spolu', $stats['duration'] >= 3600 ? round($stats['duration'] / 3600, 1) . ' h' : round($stats['duration'] / 60) . ' min'], ['Playlisty', $stats['playlists']], ['Prehratí', $stats['plays']]] as [$l, $v]): ?>
      <div class="col-6 col-md-4 col-xl-2"><div class="stat"><div class="v"><?= e((string)$v) ?></div><div class="l"><?= e($l) ?></div></div></div>
    <?php endforeach; ?>
  </div>
  <div class="row g-3">
    <div class="col-lg-6">
      <div class="card h-100"><div class="card-body">
        <h2 class="h5">Systém</h2>
        <table class="table table-sm mb-0">
          <tr><th>Verzia aplikácie</th><td><?= PLAYER_VERSION ?></td></tr>
          <tr><th>PHP</th><td><?= PHP_VERSION ?></td></tr>
          <tr><th>MySQL</th><td><?= e((string)db()->query('SELECT VERSION()')->fetchColumn()) ?></td></tr>
          <tr><th>Max. upload</th><td><?= format_bytes(upload_limit_bytes()) ?> <small class="text-body-secondary">(upload_max_filesize=<?= e(ini_get('upload_max_filesize')) ?>, post_max_size=<?= e(ini_get('post_max_size')) ?>)</small></td></tr>
          <tr><th>ffmpeg</th><td><?= ffmpeg_path() ? '<span class="text-success">áno</span> – WMA/AIFF/APE sa konvertujú do MP3' : '<span class="text-warning">nie</span> – nenatívne formáty sa nekonvertujú' ?></td></tr>
          <tr><th>Voľné miesto</th><td><?= $disk !== false && $disk !== null ? format_bytes((float)$disk) : '?' ?></td></tr>
          <tr><th>Session</th><td><code><?= e(session_name()) ?></code>, cesta <code><?= e(base_path()) ?></code></td></tr>
          <tr><th>HTTPS</th><td><?= is_https() ? '<span class="text-success">áno</span>' : '<span class="text-danger">nie – odtlačok prsta funguje len cez HTTPS</span>' ?></td></tr>
        </table>
      </div></div>
    </div>
    <div class="col-lg-6">
      <div class="card h-100"><div class="card-body">
        <h2 class="h5">Stav projektu</h2>
        <?php if (is_file(PLAYER_ROOT . '/install.php')): ?>
          <div class="alert alert-warning py-2"><i class="bi bi-exclamation-triangle"></i> Súbor <code>install.php</code> stále existuje. Zmažte ho v <a href="?tab=cleanup">Upratovaní</a>.</div>
        <?php endif; ?>
        <?php $exp = storage_exposure(); if ($exp['state'] === 'exposed' || $exp['state'] === 'unknown'): ?>
          <div class="alert <?= $exp['state'] === 'exposed' ? 'alert-danger' : 'alert-warning' ?> py-2 small"><?= storage_exposure_html($exp) ?></div>
        <?php endif; ?>
        <?php if (registration_mode() === 'open'): ?>
          <div class="alert alert-info py-2 small"><i class="bi bi-person-plus"></i> Registrácia je otvorená pre kohokoľvek. Odporúčame <a href="?tab=settings">registráciu len s pozvánkou</a>.</div>
        <?php endif; ?>
        <?php if ($junk > 0): ?>
          <div class="alert alert-info py-2"><i class="bi bi-stars"></i> Položky na upratanie: <strong><?= $junk ?></strong>. <a href="?tab=cleanup">Upratať</a></div>
        <?php else: ?>
          <div class="alert alert-success py-2"><i class="bi bi-check-circle"></i> Projekt je upratený.</div>
        <?php endif; ?>
        <h3 class="h6 mt-3">Top používatelia podľa miesta</h3>
        <ul class="list-group list-group-flush">
          <?php foreach (db()->query('SELECT u.username, COUNT(t.id) c, COALESCE(SUM(t.file_size),0) s FROM ' . t('users') . ' u LEFT JOIN ' . t('tracks') . ' t ON t.user_id = u.id GROUP BY u.id ORDER BY s DESC LIMIT 5') as $r): ?>
            <li class="list-group-item d-flex justify-content-between"><span><?= e($r['username']) ?></span><span class="text-body-secondary"><?= (int)$r['c'] ?> skl. · <?= format_bytes((float)$r['s']) ?></span></li>
          <?php endforeach; ?>
        </ul>
      </div></div>
    </div>
  </div>

<?php elseif ($tab === 'users'): ?>
  <?php $users = db()->query('SELECT u.*, (SELECT COUNT(*) FROM ' . t('tracks') . ' t WHERE t.user_id = u.id) tracks,
      (SELECT COALESCE(SUM(file_size),0) FROM ' . t('tracks') . ' t WHERE t.user_id = u.id) size,
      (SELECT COUNT(*) FROM ' . t('webauthn') . ' w WHERE w.user_id = u.id) keys_count,
      (SELECT COUNT(*) FROM ' . t('user_sessions') . ' s WHERE s.user_id = u.id) sess_count
      FROM ' . t('users') . ' u ORDER BY u.created_at')->fetchAll(); ?>
  <div class="card"><div class="card-body table-responsive">
    <table class="table align-middle">
      <thead><tr><th>Používateľ</th><th>Skladby</th><th>Miesto / kvóta</th><th><i class="bi bi-fingerprint"></i></th><th title="Prihlásené zariadenia"><i class="bi bi-phone"></i></th><th>Registrovaný</th><th>Posledné prihlásenie</th><th class="text-end">Akcie</th></tr></thead>
      <tbody>
      <?php foreach ($users as $u): ?>
        <tr>
          <td><strong><?= e($u['username']) ?></strong> <?= $u['is_admin'] ? '<span class="badge text-bg-primary">admin</span>' : '' ?><div class="small text-body-secondary"><?= e($u['email'] ?? '') ?><?= $u['email'] ? ((int)$u['email_verified'] ? ' <i class="bi bi-patch-check-fill text-success" title="Overený e-mail"></i>' : ' <span class="badge text-bg-warning" title="E-mail ešte nie je overený">neoverený</span>') : '' ?></div></td>
          <td><?= (int)$u['tracks'] ?></td>
          <td><?= format_bytes((float)$u['size']) ?>
            <?php $uq = (string)setting('quota_' . $u['id'], ''); $ql = user_quota_bytes((int)$u['id']); ?>
            <form method="post" class="d-flex gap-1 mt-1 quota-form"><input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><input type="hidden" name="do" value="user_quota"><input type="hidden" name="id" value="<?= (int)$u['id'] ?>">
              <input class="form-control form-control-sm" style="width:90px" type="number" min="0" name="quota" value="<?= e($uq) ?>" placeholder="<?= $ql ? round($ql / 1048576) : '∞' ?> MB" title="Kvóta v MB (prázdne = spoločná, 0 = bez limitu)" aria-label="Kvóta v MB">
              <button class="btn btn-sm btn-outline-secondary" aria-label="Uložiť kvótu"><i class="bi bi-check"></i></button></form>
            <?php if ($ql): ?><div class="progress mt-1" style="height:4px"><div class="progress-bar <?= $u['size'] > $ql * .9 ? 'bg-danger' : '' ?>" style="width:<?= min(100, round($u['size'] / $ql * 100)) ?>%"></div></div><?php endif; ?></td>
          <td><?= (int)$u['keys_count'] ?></td>
          <td><?= (int)$u['sess_count'] ?></td>
          <td class="small"><?= e($u['created_at']) ?></td>
          <td class="small"><?= e($u['last_login'] ?? '–') ?></td>
          <td class="text-end">
            <div class="dropdown">
              <button class="btn btn-sm btn-outline-secondary" data-bs-toggle="dropdown" data-bs-popper-config='{"strategy":"fixed"}' aria-label="Akcie"><i class="bi bi-three-dots"></i></button>
              <div class="dropdown-menu dropdown-menu-end shadow">
                <?php foreach ([['toggle_admin', $u['is_admin'] ? 'Odobrať admin práva' : 'Urobiť adminom', 'bi-shield', ''],
                    ['reset_password', 'Vygenerovať nové heslo', 'bi-key', 'Vygenerovať nové heslo?'],
                    ...($u['email'] && mail_enabled() ? [['send_reset', 'Poslať e-mail na obnovu hesla', 'bi-envelope', 'Poslať odkaz na obnovu hesla na ' . $u['email'] . '?']] : []),
                    ['delete_passkeys', 'Odstrániť odtlačky (passkeys)', 'bi-fingerprint', 'Odstrániť všetky passkeys používateľa?'],
                    ['revoke_user_sessions', 'Odhlásiť zo všetkých zariadení', 'bi-box-arrow-right', 'Odhlásiť používateľa zo všetkých zariadení?'],
                    ['delete_user', 'Zmazať používateľa aj s hudbou', 'bi-trash text-danger', 'Naozaj zmazať používateľa a všetku jeho hudbu?']] as [$do, $label, $icon, $confirm]): ?>
                  <form method="post" class="m-0" <?= $confirm ? 'data-confirm="' . e($confirm) . '"' : '' ?>>
                    <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><input type="hidden" name="do" value="<?= $do ?>"><input type="hidden" name="id" value="<?= (int)$u['id'] ?>">
                    <button class="dropdown-item"><i class="bi <?= $icon ?>"></i> <?= $label ?></button>
                  </form>
                <?php endforeach; ?>
                <div class="dropdown-divider"></div>
                <form method="post" class="px-3 pb-2 user-email-form">
                  <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><input type="hidden" name="do" value="user_email"><input type="hidden" name="id" value="<?= (int)$u['id'] ?>">
                  <label class="small text-body-secondary mb-1" for="ue-<?= (int)$u['id'] ?>">E-mail (pre obnovu hesla)</label>
                  <div class="input-group input-group-sm"><input class="form-control" type="email" id="ue-<?= (int)$u['id'] ?>" name="email" value="<?= e($u['email'] ?? '') ?>" placeholder="bez e-mailu"><button class="btn btn-outline-primary" aria-label="Uložiť e-mail"><i class="bi bi-check"></i></button></div>
                </form>
              </div>
            </div>
          </td>
        </tr>
      <?php endforeach; ?>
      </tbody>
    </table>
  </div></div>

<?php elseif ($tab === 'tracks'): ?>
  <?php
    $q = trim((string)($_GET['q'] ?? ''));
    $page = max(1, (int)($_GET['p'] ?? 1));
    $per = 50;
    $where = '';
    $params = [];
    if ($q !== '') {
        $where = 'WHERE t.title LIKE ? OR t.artist LIKE ? OR t.album LIKE ? OR u.username LIKE ? OR t.original_name LIKE ?';
        $params = array_fill(0, 5, '%' . $q . '%');
    }
    $st = db()->prepare('SELECT COUNT(*) FROM ' . t('tracks') . ' t JOIN ' . t('users') . " u ON u.id = t.user_id $where");
    $st->execute($params);
    $total = (int)$st->fetchColumn();
    $st = db()->prepare('SELECT t.*, u.username FROM ' . t('tracks') . ' t JOIN ' . t('users') . " u ON u.id = t.user_id $where ORDER BY t.created_at DESC LIMIT $per OFFSET " . (($page - 1) * $per));
    $st->execute($params);
    $rows = $st->fetchAll();
    $pages = max(1, (int)ceil($total / $per));
  ?>
  <form class="input-group mb-3" method="get"><input type="hidden" name="tab" value="tracks">
    <input class="form-control" name="q" value="<?= e($q) ?>" placeholder="Hľadať podľa názvu, interpreta, albumu, používateľa…"><button class="btn btn-primary"><i class="bi bi-search"></i></button></form>
  <form method="post" data-confirm="Zmazať vybrané skladby aj so súbormi?">
    <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><input type="hidden" name="do" value="delete_tracks"><input type="hidden" name="q" value="<?= e($q) ?>">
    <div class="card"><div class="card-body table-responsive">
      <div class="d-flex justify-content-between mb-2"><span class="text-body-secondary"><?= $total ?> skladieb</span><button class="btn btn-sm btn-outline-danger"><i class="bi bi-trash"></i> Zmazať vybrané</button></div>
      <table class="table table-sm align-middle">
        <thead><tr><th><input type="checkbox" class="form-check-input" data-check-all=".tr-cb" aria-label="Vybrať všetko"></th><th>Názov</th><th>Interpret</th><th>Používateľ</th><th>Formát</th><th>Veľkosť</th><th>Prehratí</th><th>Pridané</th></tr></thead>
        <tbody>
        <?php foreach ($rows as $r): ?>
          <tr><td><input type="checkbox" class="form-check-input tr-cb" name="ids[]" value="<?= (int)$r['id'] ?>" aria-label="Vybrať"></td>
            <td><?= e($r['title']) ?><div class="small text-body-secondary"><?= e($r['original_name']) ?><?= is_file(track_path($r)) ? '' : ' <span class="badge text-bg-danger">chýba súbor</span>' ?></div></td>
            <td><?= e($r['artist']) ?></td><td><?= e($r['username']) ?></td><td><?= e(strtoupper($r['format'])) ?></td>
            <td><?= format_bytes((float)$r['file_size']) ?></td><td><?= (int)$r['play_count'] ?></td><td class="small"><?= e($r['created_at']) ?></td></tr>
        <?php endforeach; ?>
        </tbody>
      </table>
      <?php if ($pages > 1): ?>
        <nav><ul class="pagination pagination-sm flex-wrap">
          <?php for ($i = 1; $i <= $pages; $i++): ?>
            <li class="page-item <?= $i === $page ? 'active' : '' ?>"><a class="page-link" href="?tab=tracks&q=<?= urlencode($q) ?>&p=<?= $i ?>"><?= $i ?></a></li>
          <?php endfor; ?>
        </ul></nav>
      <?php endif; ?>
    </div></div>
  </form>

<?php elseif ($tab === 'cleanup'): ?>
  <?php $preview = cleanup_preview(); ?>
  <div class="card"><div class="card-body">
    <h2 class="h5"><i class="bi bi-stars"></i> Upratovanie projektu</h2>
    <p class="text-body-secondary">Najprv sa zobrazí, koľko položiek sa nájde. Nič sa nezmaže, kým nekliknete na „Upratať vybrané“.</p>
    <form method="post" data-confirm="Spustiť vybrané upratovacie úlohy?">
      <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><input type="hidden" name="do" value="cleanup">
      <div class="list-group mb-3">
        <?php foreach ($preview as $key => $p): ?>
          <label class="list-group-item d-flex gap-3 align-items-start">
            <input class="form-check-input mt-1" type="checkbox" name="tasks[]" value="<?= e($key) ?>" <?= $p['count'] > 0 ? 'checked' : '' ?>>
            <span class="flex-grow-1"><strong><?= e($p['label']) ?></strong><br><small class="text-body-secondary"><?= e($p['desc']) ?></small></span>
            <span class="badge rounded-pill <?= $p['count'] > 0 ? 'text-bg-warning' : 'text-bg-secondary' ?>"><?= e((string)$p['count']) ?><?= !empty($p['size']) ? ' · ' . format_bytes((float)$p['size']) : '' ?></span>
          </label>
        <?php endforeach; ?>
      </div>
      <button class="btn btn-primary btn-pill"><i class="bi bi-stars"></i> Upratať vybrané</button>
    </form>
  </div></div>

<?php elseif ($tab === 'settings'): ?>
  <div class="row g-3">
    <?php
      $origin = (is_https() ? 'https://' : 'http://') . ($_SERVER['HTTP_HOST'] ?? '');
      $invites = db()->query('SELECT i.*, u.username FROM ' . t('invites') . ' i LEFT JOIN ' . t('users') . ' u ON u.id = i.created_by ORDER BY i.created_at DESC LIMIT 50')->fetchAll();
      $mode = registration_mode();
      require_once __DIR__ . '/inc/webauthn.php';
    ?>
    <div class="col-lg-6"><div class="card h-100"><div class="card-body">
      <h2 class="h5"><i class="bi bi-person-plus"></i> Registrácia a pozvánky</h2>
      <form method="post" class="mb-3">
        <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><input type="hidden" name="do" value="settings">
        <?php foreach (['open' => 'Otvorená – zaregistrovať sa môže ktokoľvek', 'invite' => 'Len s pozvánkou (odporúčané)', 'closed' => 'Vypnutá'] as $k => $l): ?>
          <div class="form-check"><input class="form-check-input" type="radio" name="registration_mode" id="rm-<?= $k ?>" value="<?= $k ?>" <?= $mode === $k ? 'checked' : '' ?>><label class="form-check-label" for="rm-<?= $k ?>"><?= $l ?></label></div>
        <?php endforeach; ?>
        <button class="btn btn-primary btn-pill mt-2">Uložiť</button>
      </form>
      <h3 class="h6">Nová pozvánka</h3>
      <form method="post" class="row g-2 align-items-end mb-3">
        <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><input type="hidden" name="do" value="invite_create">
        <div class="col-12 col-sm-5"><label class="small w-100">Pre koho (poznámka)<input class="form-control form-control-sm" name="note" maxlength="120"></label></div>
        <div class="col-6 col-sm-3"><label class="small w-100">Použití<input class="form-control form-control-sm" type="number" name="max_uses" value="1" min="1" max="1000"></label></div>
        <div class="col-6 col-sm-2"><label class="small w-100">Dní<input class="form-control form-control-sm" type="number" name="days" value="7" min="0" max="365" title="0 = bez obmedzenia"></label></div>
        <div class="col-12 col-sm-2"><button class="btn btn-sm btn-outline-primary w-100"><i class="bi bi-plus-lg"></i> Vytvoriť</button></div>
      </form>
      <?php if ($invites): ?>
        <ul class="list-group list-group-flush small invite-list">
          <?php foreach ($invites as $iv):
              $valid = $iv['uses'] < $iv['max_uses'] && (!$iv['expires_at'] || strtotime($iv['expires_at']) > time());
              $link = $origin . base_path() . 'register.php?invite=' . rawurlencode($iv['code']); ?>
            <li class="list-group-item px-0">
              <div class="d-flex justify-content-between gap-2 align-items-center">
                <span><?= $valid ? '<span class="badge text-bg-success">platná</span>' : '<span class="badge text-bg-secondary">neplatná</span>' ?> <?= e($iv['note'] ?: 'bez poznámky') ?>
                  <span class="text-body-secondary">· použitá <?= (int)$iv['uses'] ?>/<?= (int)$iv['max_uses'] ?><?= $iv['expires_at'] ? ' · do ' . e(date('d.m.Y H:i', strtotime($iv['expires_at']))) : '' ?></span></span>
                <form method="post" class="m-0" data-confirm="Zrušiť pozvánku?"><input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><input type="hidden" name="do" value="invite_delete"><input type="hidden" name="code" value="<?= e($iv['code']) ?>">
                  <button class="btn btn-sm btn-outline-danger" aria-label="Zrušiť"><i class="bi bi-x-lg"></i></button></form>
              </div>
              <?php if ($valid): ?><input class="form-control form-control-sm mt-1 font-monospace" readonly value="<?= e($link) ?>" data-select-all aria-label="Odkaz na pozvánku"><?php endif; ?>
            </li>
          <?php endforeach; ?>
        </ul>
      <?php endif; ?>
    </div></div></div>

    <div class="col-lg-6"><div class="card h-100"><div class="card-body">
      <h2 class="h5"><i class="bi bi-shield-lock"></i> Bezpečnosť</h2>
      <form method="post" class="row g-2 mb-3">
        <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><input type="hidden" name="do" value="security_settings">
        <div class="col-6"><label class="small w-100">Odhlásiť po neaktivite (dní)<input class="form-control form-control-sm" type="number" step="0.5" min="0.05" max="365" name="session_idle_days" value="<?= e((string)setting('session_idle_days', '14')) ?>"></label></div>
        <div class="col-6"><label class="small w-100">Najdlhšie prihlásenie (dní)<input class="form-control form-control-sm" type="number" min="1" max="3650" name="session_max_days" value="<?= e((string)setting('session_max_days', '60')) ?>"></label></div>
        <div class="col-6"><label class="small w-100">Kvóta miesta na používateľa (MB, 0 = bez limitu)<input class="form-control form-control-sm" type="number" min="0" name="quota_mb" value="<?= e((string)setting('quota_mb', '0')) ?>"></label></div>
        <div class="col-6"><label class="small w-100">Max. nahratí za hodinu (0 = bez limitu)<input class="form-control form-control-sm" type="number" min="0" name="uploads_per_hour" value="<?= e((string)setting('uploads_per_hour', '300')) ?>"></label></div>
        <div class="col-12"><div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="allow-shares" name="allow_shares" value="1" <?= setting('allow_shares', '1') === '1' ? 'checked' : '' ?>><label class="form-check-label small" for="allow-shares">Povoliť zdieľanie skladieb a playlistov verejným odkazom</label></div></div>
        <div class="col-12"><button class="btn btn-primary btn-pill btn-sm">Uložiť</button></div>
      </form>
      <h3 class="h6">Odtlačok prsta (WebAuthn)</h3>
      <?php $pinned = webauthn_pinned_origin(); ?>
      <p class="small mb-2">Adresa: <?= $pinned ? '<code>' . e($pinned) . '</code>' . (!empty(player_config()['app_url']) ? ' (z config.php)' : ' (uložená pri prvom použití)') : '<span class="text-body-secondary">zatiaľ neuložená – uloží sa pri prvom použití odtlačku</span>' ?></p>
      <?php if ($pinned && empty(player_config()['app_url'])): ?>
        <form method="post" data-confirm="Vynulovať adresu? Použite len ak ste prehrávač presunuli na inú doménu – staré odtlačky na novej adrese fungovať nebudú."><input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><input type="hidden" name="do" value="wa_reset_origin">
          <button class="btn btn-sm btn-outline-secondary">Vynulovať adresu</button></form>
      <?php endif; ?>
      <h3 class="h6 mt-3">Ochrana priečinka s dátami</h3>
      <?php $exp = storage_exposure(isset($_GET['probe'])); ?>
      <p class="small mb-1"><?= storage_exposure_html($exp) ?></p>
      <a class="btn btn-sm btn-outline-secondary" href="?tab=settings&amp;probe=1"><i class="bi bi-arrow-repeat"></i> Overiť znova</a>
    </div></div></div>
    <div class="col-lg-6" id="mail"><div class="card h-100"><div class="card-body">
      <?php $mc = mail_conf(); $pub = app_public_url(); $sugg = (is_https() ? 'https://' : 'http://') . ($_SERVER['HTTP_HOST'] ?? '') . base_path(); ?>
      <h2 class="h5"><i class="bi bi-envelope"></i> E-maily a obnova hesla</h2>
      <p class="small mb-2"><?= mail_enabled() ? '<span class="badge text-bg-success">zapnuté</span> Na prihlasovacej stránke je odkaz „Zabudli ste heslo?“.' : '<span class="badge text-bg-secondary">vypnuté</span> Zapnite, vyplňte odosielateľa a pošlite si testovací e-mail.' ?></p>
      <form method="post" class="row g-2 mb-3" autocomplete="off">
        <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><input type="hidden" name="do" value="mail_settings">
        <div class="col-12"><div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="mail-on" name="mail_on" value="1" <?= $mc['on'] ? 'checked' : '' ?>><label class="form-check-label small" for="mail-on">Povoliť obnovu hesla e-mailom</label></div></div>
        <div class="col-sm-6"><label class="small w-100">Odosielateľ (e-mail)<input class="form-control form-control-sm" type="email" name="mail_from" value="<?= e($mc['from']) ?>" placeholder="noreply@<?= e(preg_replace('/^www\./', '', (string)($_SERVER['HTTP_HOST'] ?? 'domena.sk'))) ?>"></label></div>
        <div class="col-sm-6"><label class="small w-100">Meno odosielateľa<input class="form-control form-control-sm" name="mail_from_name" value="<?= e($mc['from_name']) ?>"></label></div>
        <div class="col-12"><label class="small w-100">Adresa aplikácie v odkazoch<?php if (!empty(player_config()['app_url'])): ?> <span class="text-body-secondary">(z config.php)</span><?php endif; ?>
          <input class="form-control form-control-sm" name="mail_app_url" value="<?= e($mc['app_url'] ?: $sugg) ?>" <?= !empty(player_config()['app_url']) ? 'disabled' : '' ?>></label>
          <div class="form-text">Odkaz v e-maile sa nikdy neberie z požiadavky (ochrana proti podvrhnutej doméne).</div></div>
        <div class="col-12"><label class="small w-100">Spôsob odosielania
          <select class="form-select form-select-sm" name="mail_method" data-native id="mail-method">
            <option value="mail" <?= $mc['method'] === 'mail' ? 'selected' : '' ?>>PHP mail() – server hostingu (najjednoduchšie)</option>
            <option value="smtp" <?= $mc['method'] === 'smtp' ? 'selected' : '' ?>>SMTP – vlastná schránka (spoľahlivejšie, menej spamu)</option>
          </select></label></div>
        <div class="col-sm-8"><label class="small w-100">SMTP server<input class="form-control form-control-sm" name="mail_smtp_host" value="<?= e($mc['host']) ?>" placeholder="smtp.domena.sk"></label></div>
        <div class="col-sm-4"><label class="small w-100">Port<input class="form-control form-control-sm" type="number" name="mail_smtp_port" value="<?= (int)$mc['port'] ?>"></label></div>
        <div class="col-sm-4"><label class="small w-100">Zabezpečenie
          <select class="form-select form-select-sm" name="mail_smtp_secure" data-native>
            <?php foreach (['tls' => 'STARTTLS (587)', 'ssl' => 'SSL (465)', 'none' => 'žiadne'] as $k => $l): ?><option value="<?= $k ?>" <?= $mc['secure'] === $k ? 'selected' : '' ?>><?= $l ?></option><?php endforeach; ?>
          </select></label></div>
        <div class="col-sm-8"><label class="small w-100">Používateľ (zvyčajne celý e-mail)<input class="form-control form-control-sm" name="mail_smtp_user" value="<?= e($mc['user']) ?>" autocomplete="off"></label></div>
        <div class="col-12"><label class="small w-100">Heslo k SMTP<input class="form-control form-control-sm" type="password" name="mail_smtp_pass" autocomplete="new-password" placeholder="<?= $mc['has_pass'] ? '•••••••• (uložené – nechajte prázdne)' : '' ?>"></label>
          <?php if ($mc['has_pass']): ?><div class="form-check"><input class="form-check-input" type="checkbox" id="mail-pass-clear" name="mail_smtp_pass_clear" value="1"><label class="form-check-label small" for="mail-pass-clear">Vymazať uložené heslo</label></div><?php endif; ?>
          <div class="form-text">Heslo je v databáze zašifrované.</div></div>
        <div class="col-12"><div class="small fw-semibold mt-1">Upozornenia pre adminov (na overený e-mail)</div>
          <div class="form-check"><input class="form-check-input" type="checkbox" id="n-reg" name="notify_register" value="1" <?= setting('notify_register', '0') === '1' ? 'checked' : '' ?>><label class="form-check-label small" for="n-reg">Nová registrácia</label></div>
          <div class="form-check"><input class="form-check-input" type="checkbox" id="n-lock" name="notify_lock" value="1" <?= setting('notify_lock', '0') === '1' ? 'checked' : '' ?>><label class="form-check-label small" for="n-lock">Účet zablokovaný pre veľa nesprávnych hesiel</label></div></div>
        <div class="col-12"><button class="btn btn-primary btn-pill btn-sm">Uložiť</button></div>
      </form>
      <form method="post" class="d-flex gap-2 align-items-end">
        <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><input type="hidden" name="do" value="mail_test">
        <label class="small flex-grow-1">Testovací e-mail na<input class="form-control form-control-sm" type="email" name="to" value="<?= e((string)($me['email'] ?? '')) ?>" required></label>
        <button class="btn btn-sm btn-outline-primary"><i class="bi bi-send"></i> Poslať test</button>
      </form>
    </div></div></div>
    <div class="col-lg-6"><div class="card h-100"><div class="card-body">
      <h2 class="h5"><i class="bi bi-database"></i> Databáza</h2>
      <p class="small text-body-secondary">Tabuľky s prefixom <code><?= e(player_config()['db_prefix']) ?></code>. Ak nejaká chýba (napr. po aktualizácii), dá sa doplniť.</p>
      <ul class="small">
        <?php
          $existing = db()->query("SHOW TABLES LIKE '" . str_replace('_', '\\_', player_config()['db_prefix']) . "%'")->fetchAll(PDO::FETCH_COLUMN);
          foreach (player_table_names() as $tn):
              $full = player_config()['db_prefix'] . $tn; ?>
          <li><code><?= e($full) ?></code> <?= in_array($full, $existing, true) ? '<i class="bi bi-check text-success"></i>' : '<span class="text-danger">chýba</span>' ?></li>
        <?php endforeach; ?>
      </ul>
      <form method="post"><input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><input type="hidden" name="do" value="repair_schema">
        <button class="btn btn-outline-secondary btn-pill"><i class="bi bi-wrench"></i> Skontrolovať a doplniť tabuľky</button></form>
    </div></div></div>
  </div>

<?php elseif ($tab === 'update'): ?>
  <?php
    $latest = null; $checkError = null;
    if (isset($_GET['check'])) {
        try { $latest = update_check(); } catch (Throwable $ex) { $checkError = $ex->getMessage(); }
    }
    $installed = (string)setting('installed_commit', '');
    $hasToken = trim((string)setting('update_token', '')) !== '';
  ?>
  <div class="row g-3">
    <div class="col-lg-7">
      <div class="card mb-3"><div class="card-body">
        <h2 class="h5"><i class="bi bi-cloud-download"></i> Aktualizácia z GitHubu</h2>
        <table class="table table-sm">
          <tr><th>Verzia aplikácie</th><td><?= PLAYER_VERSION ?></td></tr>
          <tr><th>Nainštalovaný commit</th><td><?= $installed ? '<code>' . e(substr($installed, 0, 7)) . '</code>' : '<span class="text-body-secondary">neznámy (nahraté ručne)</span>' ?></td></tr>
          <tr><th>Posledná aktualizácia</th><td><?= e((string)setting('updated_at', '–')) ?></td></tr>
          <tr><th>Zdroj</th><td><a href="https://github.com/<?= e(update_repo()) ?>" target="_blank" rel="noopener"><?= e(update_repo()) ?></a>, vetva <code><?= e(update_branch()) ?></code></td></tr>
        </table>
        <?php if ($checkError): ?>
          <div class="alert alert-danger"><?= e($checkError) ?></div>
        <?php elseif ($latest): ?>
          <?php $same = $installed !== '' && $installed === $latest['sha']; ?>
          <div class="alert <?= $same ? 'alert-success' : 'alert-info' ?>">
            Najnovšia verzia: <code><?= e(substr($latest['sha'], 0, 7)) ?></code> – <?= e($latest['message']) ?>
            <div class="small"><?= e($latest['date']) ?></div>
            <?= $same ? '<div class="mt-1"><strong>Máte najnovšiu verziu.</strong></div>' : '' ?>
          </div>
          <?php if (!$same): $log = []; try { $log = update_changelog($installed, $latest['sha']); } catch (Throwable $ex) { } ?>
            <?php if ($log): ?>
              <h3 class="h6">Čo je nové (<?= count($log) ?>)</h3>
              <ul class="small changelog mb-3">
                <?php foreach ($log as $c): ?>
                  <li><strong><?= e($c['title']) ?></strong> <span class="text-body-secondary">· <?= e($c['sha']) ?></span>
                    <?php if ($c['body']): ?><ul class="text-body-secondary"><?php foreach ($c['body'] as $l): ?><li><?= e(ltrim($l, '-* ')) ?></li><?php endforeach; ?></ul><?php endif; ?></li>
                <?php endforeach; ?>
              </ul>
            <?php elseif ($installed === ''): ?>
              <p class="small text-body-secondary">Zoznam zmien sa zobrazí po prvej aktualizácii cez web (nainštalovaná verzia zatiaľ nie je známa).</p>
            <?php endif; ?>
          <?php endif; ?>
        <?php endif; ?>
        <div class="d-flex gap-2 flex-wrap">
          <a class="btn btn-outline-secondary btn-pill" href="?tab=update&check=1"><i class="bi bi-arrow-repeat"></i> Skontrolovať aktualizácie</a>
          <form method="post" data-confirm="Stiahnuť a nainštalovať najnovšiu verziu? Pred aktualizáciou sa vytvorí záloha." data-busy="Aktualizujem…">
            <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><input type="hidden" name="do" value="update_apply">
            <button class="btn btn-primary btn-pill"><i class="bi bi-download"></i> Aktualizovať teraz</button>
          </form>
        </div>
        <?php if (setting('last_update_backup', '') !== '' && is_file(backup_dir() . '/' . basename((string)setting('last_update_backup', '')))): ?>
          <form method="post" class="mt-3" data-confirm="Vrátiť aplikáciu do stavu pred poslednou aktualizáciou?"><input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><input type="hidden" name="do" value="update_rollback">
            <button class="btn btn-sm btn-outline-warning btn-pill"><i class="bi bi-arrow-counterclockwise"></i> Vrátiť poslednú aktualizáciu</button></form>
        <?php endif; ?>
        <p class="small text-body-secondary mt-3 mb-0">Pred inštaláciou sa nová verzia skontroluje (chyby v kóde) a po inštalácii sa overí, že sa prehrávač načíta – ak nie, automaticky sa vráti predchádzajúca verzia.
        Aktualizácia prepíše len súbory aplikácie. Hudba, obaly, používatelia, playlisty a <code>config.php</code> zostanú nedotknuté. Tabuľky v databáze sa po aktualizácii automaticky doplnia.</p>
      </div></div>

      <div class="card"><div class="card-body">
        <div class="d-flex justify-content-between align-items-center mb-2">
          <h2 class="h5 mb-0"><i class="bi bi-archive"></i> Zálohy kódu</h2>
          <form method="post"><input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><input type="hidden" name="do" value="backup_create">
            <button class="btn btn-sm btn-outline-secondary btn-pill"><i class="bi bi-plus-lg"></i> Vytvoriť zálohu</button></form>
        </div>
        <?php $backups = list_backups(); ?>
        <?php if (!$backups): ?><p class="text-body-secondary small mb-0">Zatiaľ žiadne zálohy.</p><?php endif; ?>
        <ul class="list-group">
          <?php foreach ($backups as $b): ?>
            <li class="list-group-item d-flex justify-content-between align-items-center gap-2 flex-wrap">
              <span><code class="small"><?= e($b['name']) ?></code><br><small class="text-body-secondary"><?= date('d.m.Y H:i', $b['time']) ?> · <?= format_bytes((float)$b['size']) ?></small></span>
              <span class="d-flex gap-1">
                <form method="post" data-confirm="Obnoviť túto zálohu kódu? Aktuálny stav sa najprv zálohuje."><input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><input type="hidden" name="do" value="backup_restore"><input type="hidden" name="name" value="<?= e($b['name']) ?>">
                  <button class="btn btn-sm btn-outline-primary"><i class="bi bi-arrow-counterclockwise"></i> Obnoviť</button></form>
                <form method="post" data-confirm="Zmazať zálohu?"><input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><input type="hidden" name="do" value="backup_delete"><input type="hidden" name="name" value="<?= e($b['name']) ?>">
                  <button class="btn btn-sm btn-outline-danger" aria-label="Zmazať"><i class="bi bi-trash"></i></button></form>
              </span>
            </li>
          <?php endforeach; ?>
        </ul>
      </div></div>
    </div>
    <div class="col-lg-5">
      <div class="card mb-3"><div class="card-body">
        <h2 class="h5"><i class="bi bi-database-down"></i> Záloha databázy</h2>
        <p class="small text-body-secondary">Stiahne kompletnú SQL zálohu všetkých tabuliek prehrávača (používatelia, skladby, playlisty, poznámky, nastavenia<?= function_exists('deflate_init') ? ', komprimované .sql.gz' : '' ?>).
          Obnovíte ju importom napr. cez phpMyAdmin. Hudobné súbory a obaly nie sú v SQL – zálohujte priečinok <code>storage</code> (alebo si každý používateľ stiahne ZIP v Nastaveniach → Export).</p>
        <p class="small text-warning-emphasis mb-2"><i class="bi bi-shield-lock"></i> Súbor obsahuje hashe hesiel, e-maily a nastavenia – uchovávajte ho bezpečne.</p>
        <form method="post"><input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><input type="hidden" name="do" value="db_dump">
          <button class="btn btn-outline-primary btn-pill"><i class="bi bi-download"></i> Stiahnuť zálohu databázy</button></form>
      </div></div>
      <div class="card"><div class="card-body">
        <h2 class="h5"><i class="bi bi-gear"></i> Zdroj aktualizácií</h2>
        <form method="post" class="vstack gap-2">
          <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><input type="hidden" name="do" value="update_settings">
          <label class="small">Repozitár (vlastník/názov)<input class="form-control" name="repo" value="<?= e(update_repo()) ?>"></label>
          <label class="small">Vetva<input class="form-control" name="branch" value="<?= e(update_branch()) ?>"></label>
          <label class="small">GitHub token (len pre súkromný repozitár)<input class="form-control" name="token" type="password" autocomplete="off" placeholder="<?= $hasToken ? 'uložený – nechajte prázdne' : 'nepovinné' ?>"></label>
          <?php if ($hasToken): ?><label class="form-check small"><input class="form-check-input" type="checkbox" name="clear_token" value="1"> Odstrániť uložený token</label><?php endif; ?>
          <button class="btn btn-outline-primary btn-pill align-self-start">Uložiť</button>
        </form>
        <hr>
        <ul class="small text-body-secondary mb-0">
          <li>curl: <?= function_exists('curl_init') ? '<span class="text-success">áno</span>' : '<span class="text-warning">nie</span>' ?></li>
          <li>PHP zip: <?= class_exists('ZipArchive') ? '<span class="text-success">áno</span>' : '<span class="text-danger">nie – aktualizácia nepôjde</span>' ?></li>
          <li>Zápis do priečinka aplikácie: <?= is_writable(PLAYER_ROOT) ? '<span class="text-success">áno</span>' : '<span class="text-danger">nie</span>' ?></li>
        </ul>
      </div></div>
    </div>
  </div>

<?php elseif ($tab === 'log'): ?>
  <div class="card"><div class="card-body table-responsive">
    <h2 class="h5">Záznam administrátorských akcií</h2>
    <table class="table table-sm">
      <thead><tr><th>Čas</th><th>Admin</th><th>Akcia</th><th>Detaily</th></tr></thead>
      <tbody>
      <?php foreach (db()->query('SELECT l.*, u.username FROM ' . t('admin_log') . ' l LEFT JOIN ' . t('users') . ' u ON u.id = l.user_id ORDER BY l.id DESC LIMIT 100') as $r): ?>
        <tr><td class="small text-nowrap"><?= e($r['created_at']) ?></td><td><?= e($r['username'] ?? '–') ?></td><td><?= e($r['action']) ?></td><td class="small"><?= e($r['details']) ?></td></tr>
      <?php endforeach; ?>
      </tbody>
    </table>
    <h2 class="h5 mt-4">Posledné prihlásenia</h2>
    <table class="table table-sm">
      <thead><tr><th>Čas</th><th>IP</th><th>Meno</th><th>Výsledok</th></tr></thead>
      <tbody>
      <?php foreach (db()->query('SELECT * FROM ' . t('login_attempts') . ' ORDER BY id DESC LIMIT 50') as $r): ?>
        <tr><td class="small text-nowrap"><?= e($r['attempted_at']) ?></td><td class="small"><?= e($r['ip']) ?></td><td><?= e($r['username']) ?></td>
          <td><?= $r['success'] ? '<span class="text-success">OK</span>' : '<span class="text-danger">neúspech</span>' ?></td></tr>
      <?php endforeach; ?>
      </tbody>
    </table>
  </div></div>
<?php endif; ?>
</div>
<?php page_foot(); ?>
