<?php
/** Administrácia: prehľad, používatelia, skladby, upratovanie projektu, nastavenia. */
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/layout.php';
require __DIR__ . '/inc/library.php';
require_once __DIR__ . '/inc/schema.php';
require __DIR__ . '/inc/cleanup.php';
require __DIR__ . '/inc/updater.php';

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

// ---------------- POST akcie ----------------
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!csrf_check($_POST['csrf'] ?? null)) {
        flash('danger', 'Platnosť formulára vypršala.');
        back($tab);
    }
    $do = (string)($_POST['do'] ?? '');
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
                admin_log('reset_password', "user #$id");
                flash('success', "Nové heslo používateľa #$id: $pass (zobrazí sa len raz)");
                back('users');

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
                set_setting('allow_registration', !empty($_POST['allow_registration']) ? '1' : '0');
                admin_log('settings', 'registration=' . (!empty($_POST['allow_registration']) ? 'on' : 'off'));
                flash('success', 'Nastavenia uložené.');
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
                admin_log('update', 'commit ' . substr($r['commit']['sha'], 0, 7) . ', zmenených súborov: ' . $r['changed'] . ', záloha ' . $r['backup']);
                if ($r['errors']) {
                    flash('warning', 'Aktualizácia prebehla, ale niektoré súbory sa nepodarilo zapísať (skontrolujte práva): ' . implode(', ', array_slice($r['errors'], 0, 10)));
                } else {
                    flash('success', 'Aktualizované na verziu ' . substr($r['commit']['sha'], 0, 7) . ' (' . $r['commit']['message'] . '). Zmenených súborov: ' . $r['changed'] . '. Záloha: ' . $r['backup']);
                }
                back('update');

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
                foreach (player_schema(player_config()['db_prefix']) as $sql) {
                    db()->exec($sql);
                }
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
        <?php if (!is_file(PLAYER_STORAGE . '/.htaccess')): ?>
          <div class="alert alert-danger py-2">Chýba <code>storage/.htaccess</code> – hudba môže byť verejne dostupná!</div>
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
      (SELECT COUNT(*) FROM ' . t('webauthn') . ' w WHERE w.user_id = u.id) keys_count
      FROM ' . t('users') . ' u ORDER BY u.created_at')->fetchAll(); ?>
  <div class="card"><div class="card-body table-responsive">
    <table class="table align-middle">
      <thead><tr><th>Používateľ</th><th>Skladby</th><th>Miesto</th><th><i class="bi bi-fingerprint"></i></th><th>Registrovaný</th><th>Posledné prihlásenie</th><th class="text-end">Akcie</th></tr></thead>
      <tbody>
      <?php foreach ($users as $u): ?>
        <tr>
          <td><strong><?= e($u['username']) ?></strong> <?= $u['is_admin'] ? '<span class="badge text-bg-primary">admin</span>' : '' ?><div class="small text-body-secondary"><?= e($u['email'] ?? '') ?></div></td>
          <td><?= (int)$u['tracks'] ?></td>
          <td><?= format_bytes((float)$u['size']) ?></td>
          <td><?= (int)$u['keys_count'] ?></td>
          <td class="small"><?= e($u['created_at']) ?></td>
          <td class="small"><?= e($u['last_login'] ?? '–') ?></td>
          <td class="text-end">
            <div class="dropdown">
              <button class="btn btn-sm btn-outline-secondary" data-bs-toggle="dropdown" aria-label="Akcie"><i class="bi bi-three-dots"></i></button>
              <div class="dropdown-menu dropdown-menu-end shadow">
                <?php foreach ([['toggle_admin', $u['is_admin'] ? 'Odobrať admin práva' : 'Urobiť adminom', 'bi-shield', ''],
                    ['reset_password', 'Vygenerovať nové heslo', 'bi-key', 'Vygenerovať nové heslo?'],
                    ['delete_passkeys', 'Odstrániť odtlačky (passkeys)', 'bi-fingerprint', 'Odstrániť všetky passkeys používateľa?'],
                    ['delete_user', 'Zmazať používateľa aj s hudbou', 'bi-trash text-danger', 'Naozaj zmazať používateľa a všetku jeho hudbu?']] as [$do, $label, $icon, $confirm]): ?>
                  <form method="post" class="m-0" <?= $confirm ? 'onsubmit="return confirm(' . e(json_encode($confirm)) . ')"' : '' ?>>
                    <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><input type="hidden" name="do" value="<?= $do ?>"><input type="hidden" name="id" value="<?= (int)$u['id'] ?>">
                    <button class="dropdown-item"><i class="bi <?= $icon ?>"></i> <?= $label ?></button>
                  </form>
                <?php endforeach; ?>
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
  <form method="post" onsubmit="return confirm('Zmazať vybrané skladby aj so súbormi?')">
    <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><input type="hidden" name="do" value="delete_tracks"><input type="hidden" name="q" value="<?= e($q) ?>">
    <div class="card"><div class="card-body table-responsive">
      <div class="d-flex justify-content-between mb-2"><span class="text-body-secondary"><?= $total ?> skladieb</span><button class="btn btn-sm btn-outline-danger"><i class="bi bi-trash"></i> Zmazať vybrané</button></div>
      <table class="table table-sm align-middle">
        <thead><tr><th><input type="checkbox" class="form-check-input" onclick="document.querySelectorAll('.tr-cb').forEach(c=>c.checked=this.checked)" aria-label="Vybrať všetko"></th><th>Názov</th><th>Interpret</th><th>Používateľ</th><th>Formát</th><th>Veľkosť</th><th>Prehratí</th><th>Pridané</th></tr></thead>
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
    <form method="post" onsubmit="return confirm('Spustiť vybrané upratovacie úlohy?')">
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
    <div class="col-lg-6"><div class="card h-100"><div class="card-body">
      <h2 class="h5">Registrácia</h2>
      <form method="post">
        <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><input type="hidden" name="do" value="settings">
        <div class="form-check form-switch mb-3"><input class="form-check-input" type="checkbox" id="reg" name="allow_registration" value="1" <?= registration_open() ? 'checked' : '' ?>>
          <label class="form-check-label" for="reg">Povoliť registráciu nových používateľov</label></div>
        <button class="btn btn-primary btn-pill">Uložiť</button>
      </form>
    </div></div></div>
    <div class="col-lg-6"><div class="card h-100"><div class="card-body">
      <h2 class="h5">Databáza</h2>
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
        <?php endif; ?>
        <div class="d-flex gap-2 flex-wrap">
          <a class="btn btn-outline-secondary btn-pill" href="?tab=update&check=1"><i class="bi bi-arrow-repeat"></i> Skontrolovať aktualizácie</a>
          <form method="post" onsubmit="this.querySelector('button').disabled=true;this.querySelector('button').innerHTML='Aktualizujem…';return confirm('Stiahnuť a nainštalovať najnovšiu verziu? Pred aktualizáciou sa vytvorí záloha.')">
            <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><input type="hidden" name="do" value="update_apply">
            <button class="btn btn-primary btn-pill"><i class="bi bi-download"></i> Aktualizovať teraz</button>
          </form>
        </div>
        <p class="small text-body-secondary mt-3 mb-0">Aktualizácia prepíše len súbory aplikácie. Hudba, obaly, používatelia, playlisty a <code>config.php</code> zostanú nedotknuté. Tabuľky v databáze sa po aktualizácii automaticky doplnia.</p>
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
                <form method="post" onsubmit="return confirm('Obnoviť túto zálohu kódu? Aktuálny stav sa najprv zálohuje.')"><input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><input type="hidden" name="do" value="backup_restore"><input type="hidden" name="name" value="<?= e($b['name']) ?>">
                  <button class="btn btn-sm btn-outline-primary"><i class="bi bi-arrow-counterclockwise"></i> Obnoviť</button></form>
                <form method="post" onsubmit="return confirm('Zmazať zálohu?')"><input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>"><input type="hidden" name="do" value="backup_delete"><input type="hidden" name="name" value="<?= e($b['name']) ?>">
                  <button class="btn btn-sm btn-outline-danger" aria-label="Zmazať"><i class="bi bi-trash"></i></button></form>
              </span>
            </li>
          <?php endforeach; ?>
        </ul>
      </div></div>
    </div>
    <div class="col-lg-5">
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
