<?php
/**
 * Párty odkaz: hostia bez účtu vyhľadajú skladbu v hudbe hostiteľa a navrhnú ju.
 * Hostiteľ návrh schváli (zaradí sa do fronty) alebo zamietne. Hostia nič nesťahujú ani neprehrávajú.
 */
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/layout.php';
require __DIR__ . '/inc/extra.php';
require __DIR__ . '/inc/features.php';

header('X-Robots-Tag: noindex, nofollow');
header('Referrer-Policy: no-referrer');
$token = (string)($_GET['t'] ?? '');
$party = party_by_token($token);
$api = (string)($_GET['api'] ?? '');

if ($api !== '') {
    session_write_close();
    header('Cache-Control: no-store');
    if (!$party) {
        json_out(['error' => 'Párty už skončila alebo odkaz nie je platný.', 'ended' => true], 404);
    }
    $pid = (int)$party['id'];
    $ipHash = sha1(client_ip() . '|' . $party['token']);
    $gk = preg_match('/^[a-z0-9]{16,40}$/', (string)($_GET['k'] ?? '')) ? sha1((string)$_GET['k']) : '';
    if ($api === 'search') {
        $q = trim((string)($_GET['q'] ?? ''));
        [$sql, $args] = party_tracks_sql($party);
        if (mb_strlen($q) >= 2) {
            $like = '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], mb_substr($q, 0, 60)) . '%';
            $sql .= ' AND (t.title LIKE ? OR t.artist LIKE ? OR t.album LIKE ?)';
            array_push($args, $like, $like, $like);
            $sql .= ' ORDER BY t.artist, t.title LIMIT 40';
        } else {
            $sql .= ' ORDER BY t.play_count DESC, t.id DESC LIMIT 20';
        }
        $st = db()->prepare($sql);
        $st->execute($args);
        json_out(['tracks' => array_map(fn($r) => ['id' => (int)$r['id'], 'title' => $r['title'], 'artist' => (string)$r['artist'], 'album' => (string)$r['album'], 'duration' => (int)round((float)$r['duration'])], $st->fetchAll())]);
    }
    if ($api === 'status') {
        $mine = [];
        if ($gk !== '') {
            $st = db()->prepare('SELECT r.status, t.title, t.artist FROM ' . t('party_requests') . ' r JOIN ' . t('tracks') . ' t ON t.id = r.track_id WHERE r.party_id = ? AND r.guest_key = ? ORDER BY r.id DESC LIMIT 20');
            $st->execute([$pid, $gk]);
            $mine = array_map(fn($r) => ['status' => (int)$r['status'], 'title' => $r['title'], 'artist' => (string)$r['artist']], $st->fetchAll());
        }
        json_out(['now' => (string)$party['now_title'], 'name' => $party['name'], 'mine' => $mine]);
    }
    if ($api === 'suggest') {
        if ($_SERVER['REQUEST_METHOD'] !== 'POST' || stripos((string)($_SERVER['CONTENT_TYPE'] ?? ''), 'application/json') === false) {
            json_out(['error' => 'Neplatná požiadavka.'], 400);
        }
        $in = json_decode((string)file_get_contents('php://input'), true) ?: [];
        $tid = (int)($in['track'] ?? 0);
        $guest = mb_substr(trim(strip_tags((string)($in['guest'] ?? ''))), 0, 40);
        $key = preg_match('/^[a-z0-9]{16,40}$/', (string)($in['key'] ?? '')) ? sha1((string)$in['key']) : '';
        [$sql, $args] = party_tracks_sql($party);
        $st = db()->prepare($sql . ' AND t.id = ?');
        $st->execute(array_merge($args, [$tid]));
        if (!$st->fetch()) {
            json_out(['error' => 'Skladba sa nenašla.'], 404);
        }
        $st = db()->prepare('SELECT COUNT(*) FROM ' . t('party_requests') . ' WHERE party_id = ? AND ip_hash = ? AND created_at > DATE_SUB(NOW(), INTERVAL 10 MINUTE)');
        $st->execute([$pid, $ipHash]);
        if ((int)$st->fetchColumn() >= 10) {
            json_out(['error' => 'Navrhli ste už veľa skladieb – skúste o chvíľu.'], 429);
        }
        $st = db()->prepare('SELECT COUNT(*) FROM ' . t('party_requests') . ' WHERE party_id = ? AND status = 0');
        $st->execute([$pid]);
        if ((int)$st->fetchColumn() >= 150) {
            json_out(['error' => 'Hostiteľ má veľa nevybavených návrhov – skúste neskôr.'], 429);
        }
        $st = db()->prepare('SELECT COUNT(*) FROM ' . t('party_requests') . ' WHERE party_id = ? AND track_id = ? AND status = 0');
        $st->execute([$pid, $tid]);
        if ((int)$st->fetchColumn()) {
            json_out(['ok' => true, 'dupe' => true]);
        }
        db()->prepare('INSERT INTO ' . t('party_requests') . ' (party_id, track_id, guest, guest_key, ip_hash, status, created_at) VALUES (?, ?, ?, ?, ?, 0, NOW())')
            ->execute([$pid, $tid, $guest, $key, $ipHash]);
        json_out(['ok' => true]);
    }
    json_out(['error' => 'Neznáma akcia.'], 400);
}

if (!$party) {
    http_response_code(404);
    page_head('Párty skončila', 'auth-page');
    ?>
<main class="auth-wrap"><div class="auth-card card shadow-lg"><div class="card-body p-4 p-md-5 text-center">
  <i class="bi bi-balloon display-4 text-body-secondary"></i>
  <h1 class="h4 mt-2">Párty už skončila</h1>
  <p class="text-body-secondary mb-0">Odkaz vypršal alebo ho hostiteľ zrušil.</p>
</div></div></main>
<?php
    page_foot();
    exit;
}
page_head($party['name'] ?: 'Párty', 'party-page');
?>
<main class="party-wrap" data-token="<?= e($party['token']) ?>">
  <header class="party-head">
    <i class="bi bi-balloon-heart"></i>
    <div><h1 class="h4 mb-0"><?= e($party['name'] ?: 'Párty') ?></h1><div class="small text-body-secondary">Hudbu púšťa <?= e($party['username']) ?> · navrhnite skladbu</div></div>
  </header>
  <div class="party-now card mb-3"><div class="card-body d-flex align-items-center gap-2"><i class="bi bi-music-note-beamed fs-4"></i><div class="overflow-hidden"><div class="small text-body-secondary">Práve hrá</div><b class="text-truncate d-block" id="party-now">–</b></div></div></div>
  <label class="form-label small mb-1" for="party-guest">Vaše meno (uvidí ho hostiteľ)</label>
  <input class="form-control mb-3" id="party-guest" maxlength="40" placeholder="napr. Zuzka" autocomplete="nickname">
  <div class="search-box mb-2"><i class="bi bi-search"></i><input type="search" class="form-control" id="party-q" placeholder="Hľadať skladbu alebo interpreta…" autocomplete="off" aria-label="Hľadať"></div>
  <div class="list-group party-results" id="party-results"></div>
  <h2 class="h6 mt-4">Moje návrhy</h2>
  <div class="list-group small" id="party-mine"><div class="list-group-item text-body-secondary">Zatiaľ nič.</div></div>
  <p class="small text-body-secondary mt-4 mb-0"><i class="bi bi-shield-check"></i> Táto stránka neukladá žiadne sledovacie cookies. Vaše meno a návrhy sa uložia v zariadení a u hostiteľa len počas párty. <a href="<?= e(base_path()) ?>cookies.php">Viac o cookies</a></p>
</main>
<?php
page_foot(['assets/js/party.js']);
