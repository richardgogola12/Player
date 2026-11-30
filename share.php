<?php
/** Verejná stránka zdieľanej skladby alebo playlistu (bez prihlásenia). */
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/layout.php';
require __DIR__ . '/inc/share.php';

header('X-Robots-Tag: noindex, nofollow');
$token = (string)($_GET['t'] ?? '');
$share = share_find($token);
$tracks = $share ? share_tracks($share) : [];

if (!$share || !$tracks) {
    http_response_code(404);
    page_head('Odkaz nie je platný', 'auth-page');
    ?>
<main class="auth-wrap"><div class="auth-card card shadow-lg"><div class="card-body p-4 p-md-5 text-center">
  <i class="bi bi-link-45deg display-4 text-body-secondary"></i>
  <h1 class="h4 mt-2">Odkaz nie je platný</h1>
  <p class="text-body-secondary mb-0">Zdieľanie vypršalo, bolo zrušené alebo skladba už neexistuje.</p>
</div></div></main>
<?php
    page_foot();
    exit;
}

// počítadlo zobrazení (raz za session)
$seen = sess_get('share_seen', []);
if (!in_array($token, $seen, true)) {
    db()->prepare('UPDATE ' . t('shares') . ' SET views = views + 1 WHERE token = ?')->execute([$token]);
    $seen[] = $token;
    sess_set('share_seen', array_slice($seen, -50));
}

$title = 'Zdieľaná hudba';
if ($share['kind'] === 'playlist') {
    $st = db()->prepare('SELECT name FROM ' . t('playlists') . ' WHERE id = ?');
    $st->execute([(int)$share['ref_id']]);
    $title = (string)$st->fetchColumn();
} else {
    $title = $tracks[0]['title'];
}
$owner = db()->prepare('SELECT username FROM ' . t('users') . ' WHERE id = ?');
$owner->execute([(int)$share['user_id']]);
$ownerName = (string)$owner->fetchColumn();
$bp = base_path();
$q = 'share=' . rawurlencode($token);
$list = array_map(fn($t) => [
    'id' => (int)$t['id'], 'title' => $t['title'], 'artist' => $t['artist'], 'album' => $t['album'], 'duration' => (float)$t['duration'],
    'src' => $bp . 'stream.php?id=' . (int)$t['id'] . '&' . $q,
    'cover' => $bp . 'cover.php?id=' . (int)$t['id'] . '&' . $q . '&v=' . substr((string)$t['cover'], 0, 10),
    'download' => !empty($share['allow_download']) ? $bp . 'stream.php?id=' . (int)$t['id'] . '&download=1&' . $q : null,
], $tracks);

page_head($title, 'share-page');
?>
<main class="share-wrap">
  <div class="share-card card shadow-lg">
    <div class="share-top">
      <img class="share-cover" id="sh-cover" src="<?= e($list[0]['cover']) ?>" alt="">
      <div class="overflow-hidden">
        <div class="small text-body-secondary text-uppercase"><?= $share['kind'] === 'playlist' ? 'Playlist' : 'Skladba' ?> · zdieľa <?= e($ownerName) ?></div>
        <h1 class="h3 mb-1 text-truncate"><?= e($title) ?></h1>
        <div class="text-body-secondary text-truncate" id="sh-sub"><?= e(trim($list[0]['artist'] . ($list[0]['album'] ? ' · ' . $list[0]['album'] : ''), ' ·')) ?></div>
      </div>
    </div>
    <div class="share-player">
      <button class="btn btn-primary share-play" id="sh-play" aria-label="Prehrať"><i class="bi bi-play-fill"></i></button>
      <div class="flex-grow-1">
        <div class="fw-semibold text-truncate" id="sh-now"><?= e($list[0]['title']) ?></div>
        <input type="range" class="form-range" id="sh-seek" min="0" max="1000" value="0" aria-label="Pozícia">
        <div class="d-flex justify-content-between small text-body-secondary"><span id="sh-cur">0:00</span><span id="sh-dur">0:00</span></div>
      </div>
    </div>
    <?php if (count($list) > 1): ?>
      <ol class="list-group list-group-flush share-list">
        <?php foreach ($list as $i => $t): ?>
          <li class="list-group-item d-flex align-items-center gap-2" data-i="<?= $i ?>">
            <span class="text-body-secondary small share-no"><?= $i + 1 ?></span>
            <span class="flex-grow-1 overflow-hidden"><span class="d-block text-truncate"><?= e($t['title']) ?></span><small class="text-body-secondary text-truncate d-block"><?= e($t['artist']) ?></small></span>
            <?php if ($t['download']): ?><a class="btn btn-sm btn-icon" href="<?= e($t['download']) ?>" download aria-label="Stiahnuť"><i class="bi bi-download"></i></a><?php endif; ?>
          </li>
        <?php endforeach; ?>
      </ol>
    <?php elseif ($list[0]['download']): ?>
      <div class="px-3 pb-3"><a class="btn btn-sm btn-outline-secondary btn-pill" href="<?= e($list[0]['download']) ?>" download><i class="bi bi-download"></i> Stiahnuť</a></div>
    <?php endif; ?>
  </div>
  <p class="text-center small text-body-secondary mt-3"><?= $share['expires_at'] ? 'Odkaz platí do ' . e(date('d.m.Y H:i', strtotime($share['expires_at']))) . ' · ' : '' ?><?= e(player_config()['app_name']) ?></p>
</main>
<audio id="sh-audio" preload="metadata"></audio>
<script nonce="<?= e(csp_nonce()) ?>">
(function () {
  var list = <?= json_encode($list, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG) ?>;
  var a = document.getElementById('sh-audio'), i = 0, seeking = false;
  var $ = function (id) { return document.getElementById(id); };
  var fmt = function (s) { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  function load(n, play) {
    i = n; var t = list[i];
    a.src = t.src; $('sh-now').textContent = t.title; $('sh-cover').src = t.cover;
    $('sh-sub').textContent = [t.artist, t.album].filter(Boolean).join(' · ');
    document.querySelectorAll('.share-list [data-i]').forEach(function (li) { li.classList.toggle('active', +li.dataset.i === i); });
    if (play) a.play().catch(function () {});
  }
  $('sh-play').addEventListener('click', function () { if (!a.src) load(0, true); else if (a.paused) a.play(); else a.pause(); });
  a.addEventListener('play', function () { $('sh-play').innerHTML = '<i class="bi bi-pause-fill"></i>'; });
  a.addEventListener('pause', function () { $('sh-play').innerHTML = '<i class="bi bi-play-fill"></i>'; });
  a.addEventListener('timeupdate', function () { if (seeking || !a.duration) return; $('sh-seek').value = a.currentTime / a.duration * 1000; $('sh-cur').textContent = fmt(a.currentTime); });
  a.addEventListener('loadedmetadata', function () { $('sh-dur').textContent = fmt(a.duration); });
  a.addEventListener('ended', function () { if (i + 1 < list.length) load(i + 1, true); });
  $('sh-seek').addEventListener('input', function () { seeking = true; });
  $('sh-seek').addEventListener('change', function () { if (a.duration) a.currentTime = this.value / 1000 * a.duration; seeking = false; });
  document.querySelectorAll('.share-list [data-i]').forEach(function (li) { li.addEventListener('click', function (e) { if (!e.target.closest('a')) load(+li.dataset.i, true); }); });
  load(0, false);
})();
</script>
<?php page_foot(); ?>
