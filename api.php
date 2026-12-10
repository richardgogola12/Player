<?php
/**
 * JSON API pre aplikáciu. Volanie: api.php?action=...
 * POST požiadavky vyžadujú hlavičku X-CSRF-Token.
 */
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/webauthn.php';
require __DIR__ . '/inc/library.php';
require __DIR__ . '/inc/notes.php';
require __DIR__ . '/inc/share.php';
require __DIR__ . '/inc/covers.php';
require __DIR__ . '/inc/export.php';
require __DIR__ . '/inc/extra.php';
require __DIR__ . '/inc/features.php';

$action = (string)($_GET['action'] ?? '');
$method = $_SERVER['REQUEST_METHOD'];
$input = [];
if ($method === 'POST') {
    $ct = $_SERVER['CONTENT_TYPE'] ?? '';
    if (stripos($ct, 'application/json') !== false) {
        $input = json_decode((string)file_get_contents('php://input'), true) ?: [];
    } else {
        $input = $_POST;
    }
    $token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? ($input['csrf'] ?? null);
    if (!csrf_check(is_string($token) ? $token : null)) {
        json_out(['error' => 'Neplatný CSRF token – obnovte stránku.'], 419);
    }
}

function in_str(array $in, string $k, int $max = 255): string
{
    return mb_substr(trim((string)($in[$k] ?? '')), 0, $max);
}

/** Citlivá akcia: heslo musí byť zadané v posledných 15 minútach (inak klient zobrazí výzvu na heslo). */
function need_reauth(): void
{
    if (!recent_auth()) {
        json_out(['error' => 'Na túto akciu znova zadajte heslo.', 'reauth' => true], 403);
    }
}

/** Text piesne (obyčajný alebo .lrc s časmi) – len text, max. 200 kB. */
function lyrics_clean(string $s): string
{
    $s = str_replace(["\r\n", "\r"], "\n", $s);
    $s = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $s) ?? '';
    return trim(mb_substr($s, 0, 200000));
}

function share_public_url(string $token): string
{
    $origin = webauthn_pinned_origin() ?? WebAuthn::requestOrigin();
    return $origin . base_path() . 'share.php?t=' . rawurlencode($token);
}

function need_post(string $method): void
{
    if ($method !== 'POST') {
        json_out(['error' => 'Použite POST'], 405);
    }
}

try {
    // ---------- Akcie bez prihlásenia: prihlásenie odtlačkom prsta ----------
    if ($action === 'wa_login_options') {
        need_post($method);
        $wa = WebAuthn::fromRequest();
        $challenge = WebAuthn::challenge();
        sess_set('wa_login_challenge', [b64u_enc($challenge), time()]);
        $allow = [];
        $username = in_str($input, 'username', 190);
        if ($username !== '') {
            $st = db()->prepare('SELECT w.credential_id FROM ' . t('webauthn') . ' w JOIN ' . t('users') . ' u ON u.id = w.user_id WHERE u.username = ? OR u.email = ?');
            $st->execute([$username, $username]);
            foreach ($st->fetchAll() as $r) {
                $allow[] = ['type' => 'public-key', 'id' => $r['credential_id']];
            }
        }
        json_out(['publicKey' => [
            'challenge' => b64u_enc($challenge),
            'rpId' => $wa->rpId(),
            'timeout' => 60000,
            'userVerification' => 'required',
            'allowCredentials' => $allow,
        ]]);
    }

    if ($action === 'wa_login_verify') {
        need_post($method);
        if (too_many_attempts()) {
            json_out(['error' => 'Príliš veľa pokusov, skúste neskôr.'], 429);
        }
        [$chal, $ts] = sess_get('wa_login_challenge', [null, 0]);
        sess_del('wa_login_challenge');
        if (!$chal || time() - $ts > 120) {
            json_out(['error' => 'Výzva vypršala, skúste znova.'], 400);
        }
        $credId = (string)($input['id'] ?? '');
        $st = db()->prepare('SELECT * FROM ' . t('webauthn') . ' WHERE credential_id = ?');
        $st->execute([$credId]);
        $cred = $st->fetch();
        if (!$cred) {
            log_attempt('passkey', false);
            json_out(['error' => 'Tento kľúč nie je zaregistrovaný. Prihláste sa heslom a pridajte ho v Nastaveniach.'], 404);
        }
        try {
            $wa = WebAuthn::fromRequest();
            $count = $wa->verifyAssertion(
                b64u_dec((string)$input['clientDataJSON']),
                b64u_dec((string)$input['authenticatorData']),
                b64u_dec((string)$input['signature']),
                b64u_dec($chal),
                $cred['public_key'],
                (int)$cred['sign_count']
            );
        } catch (Throwable $ex) {
            log_attempt('passkey', false);
            json_out(['error' => 'Overenie zlyhalo: ' . $ex->getMessage()], 400);
        }
        db()->prepare('UPDATE ' . t('webauthn') . ' SET sign_count = ?, last_used = NOW() WHERE id = ?')->execute([$count, $cred['id']]);
        $wa->pin();
        log_attempt('passkey', true);
        login_user((int)$cred['user_id'], 'odtlačok prsta');
        json_out(['ok' => true, 'redirect' => base_path()]);
    }

    // ---------- Odtiaľto len pre prihlásených ----------
    if ($action === 'ping') {
        // test skutočného pripojenia (klient overuje, či je server dostupný)
        session_write_close();
        header('Cache-Control: no-store');
        json_out(['pong' => 1]);
    }
    $user = current_user();
    if (!$user) {
        json_out(['error' => 'Nie ste prihlásený.'], 401);
    }
    $uid = (int)$user['id'];

    switch ($action) {
        case 'state':
            session_write_close();
            json_out([
                'user' => $user,
                'csrf' => csrf_token(),
                'formats' => PLAYER_FORMATS,
                'ffmpeg' => ffmpeg_path() !== null,
                'maxUpload' => upload_limit_bytes(),
                'quota' => user_quota_info($uid),
                'offerPasskey' => (bool)sess_get('offer_passkey'),
                'prefs' => json_decode((string)setting('prefs_' . $uid, '{}'), true) ?: new stdClass(),
            ]);

        case 'prefs_save':
            need_post($method);
            $json = json_encode($input['prefs'] ?? [], JSON_UNESCAPED_UNICODE);
            if ($json === false || strlen($json) > 16000 || !is_array($input['prefs'] ?? null)) {
                json_out(['error' => 'Neplatné nastavenia.'], 422);
            }
            set_setting('prefs_' . $uid, $json);
            json_out(['ok' => true]);

        case 'profiles':
            // profily nastavení – uložené v účte, dajú sa načítať na ľubovoľnom zariadení
            session_write_close();
            $st = db()->prepare('SELECT id, name, created_at, updated_at, LENGTH(data) AS size FROM ' . t('profiles') . ' WHERE user_id = ? ORDER BY name');
            $st->execute([$uid]);
            json_out(['profiles' => array_map(fn($r) => ['id' => (int)$r['id'], 'name' => $r['name'], 'created_at' => $r['created_at'], 'updated_at' => $r['updated_at'], 'size' => (int)$r['size']], $st->fetchAll())]);

        case 'profile_get':
            session_write_close();
            $st = db()->prepare('SELECT id, name, data, updated_at FROM ' . t('profiles') . ' WHERE id = ? AND user_id = ?');
            $st->execute([(int)($_GET['id'] ?? 0), $uid]);
            $r = $st->fetch();
            if (!$r) {
                json_out(['error' => 'Profil neexistuje.'], 404);
            }
            json_out(['profile' => ['id' => (int)$r['id'], 'name' => $r['name'], 'updated_at' => $r['updated_at'], 'data' => json_decode($r['data'], true) ?: new stdClass()]]);

        case 'profile_save':
            need_post($method);
            $name = trim(mb_substr((string)($input['name'] ?? ''), 0, 80));
            $data = $input['data'] ?? null;
            $json = is_array($data) ? json_encode($data, JSON_UNESCAPED_UNICODE) : false;
            if ($name === '' || $json === false || strlen($json) > 200000) {
                json_out(['error' => 'Neplatný profil.'], 422);
            }
            $id = (int)($input['id'] ?? 0);
            $now = date('Y-m-d H:i:s');
            if ($id) {
                $st = db()->prepare('UPDATE ' . t('profiles') . ' SET name = ?, data = ?, updated_at = ? WHERE id = ? AND user_id = ?');
                $st->execute([$name, $json, $now, $id, $uid]);
                if (!$st->rowCount()) {
                    $chk = db()->prepare('SELECT 1 FROM ' . t('profiles') . ' WHERE id = ? AND user_id = ?');
                    $chk->execute([$id, $uid]);
                    if (!$chk->fetchColumn()) {
                        json_out(['error' => 'Profil neexistuje.'], 404);
                    }
                }
            } else {
                $cnt = db()->prepare('SELECT COUNT(*) FROM ' . t('profiles') . ' WHERE user_id = ?');
                $cnt->execute([$uid]);
                if ((int)$cnt->fetchColumn() >= 50) {
                    json_out(['error' => 'Môžete mať najviac 50 profilov.'], 422);
                }
                db()->prepare('INSERT INTO ' . t('profiles') . ' (user_id, name, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')->execute([$uid, $name, $json, $now, $now]);
                $id = (int)db()->lastInsertId();
            }
            json_out(['ok' => true, 'id' => $id]);

        case 'profile_delete':
            need_post($method);
            db()->prepare('DELETE FROM ' . t('profiles') . ' WHERE id = ? AND user_id = ?')->execute([(int)($input['id'] ?? 0), $uid]);
            json_out(['ok' => true]);

        case 'notes_all':
            // všetky poznámky skladieb naraz – aby panel poznámok fungoval aj bez internetu (ukladá ich service worker)
            session_write_close();
            $st = db()->prepare('SELECT n.track_id, n.content FROM ' . t('notes') . ' n JOIN ' . t('tracks') . ' t ON t.id = n.track_id WHERE t.user_id = ?');
            $st->execute([$uid]);
            $out = [];
            foreach ($st->fetchAll() as $r) {
                $out[(int)$r['track_id']] = $r['content'];
            }
            json_out(['notes' => (object)$out]);

        case 'note_get':
            session_write_close();
            $id = (int)($_GET['id'] ?? 0);
            own_track($uid, $id);
            $st = db()->prepare('SELECT content, updated_at FROM ' . t('notes') . ' WHERE track_id = ?');
            $st->execute([$id]);
            json_out(['note' => $st->fetch() ?: ['content' => '', 'updated_at' => null]]);

        case 'note_save':
            need_post($method);
            session_write_close();
            $id = (int)($input['id'] ?? 0);
            own_track($uid, $id);
            $html = sanitize_note((string)($input['content'] ?? ''), $uid);
            if ($html === '') {
                db()->prepare('DELETE FROM ' . t('notes') . ' WHERE track_id = ?')->execute([$id]);
            } else {
                db()->prepare('INSERT INTO ' . t('notes') . ' (track_id, user_id, content, updated_at) VALUES (?, ?, ?, NOW())
                    ON DUPLICATE KEY UPDATE content = VALUES(content), updated_at = NOW()')->execute([$id, $uid, $html]);
            }
            json_out(['ok' => true, 'content' => $html, 'has' => $html !== '']);

        case 'note_image':
            need_post($method);
            session_write_close();
            json_out(['url' => save_note_image($uid, $_FILES['image'] ?? [])]);

        case 'tracks':
            session_write_close();
            $order = array_values(array_filter(array_map('intval', explode(',', (string)setting('order_' . $uid, '')))));
            json_out(['tracks' => list_tracks($uid), 'order' => $order]);

        case 'order_save':
            // vlastné poradie skladieb v knižnici (potiahnutím myšou / prstom)
            need_post($method);
            $ids = [];
            foreach ((array)($input['track_ids'] ?? []) as $id) {
                $id = (int)$id;
                if ($id > 0) {
                    $ids[$id] = true;
                }
            }
            $str = implode(',', array_keys($ids));
            if (strlen($str) > 65000) {
                json_out(['error' => 'Knižnica je príliš veľká na vlastné poradie.'], 422);
            }
            set_setting('order_' . $uid, $str);
            json_out(['ok' => true]);

        case 'upload':
            need_post($method);
            session_write_close();
            $tr = handle_upload($uid, $_FILES['file'] ?? null, $input, $_FILES['cover'] ?? null);
            $lyr = lyrics_clean((string)($input['lyrics'] ?? ''));
            if ($lyr !== '') {
                track_meta_set($tr['id'], ['lyrics' => $lyr]);
                $tr = get_track($uid, $tr['id']);
            }
            json_out(['track' => $tr]);

        case 'track_gain':
            // výsledok merania hlasitosti (meria prehliadač) – na vyrovnanie hlasitosti skladieb
            need_post($method);
            $id = (int)($input['id'] ?? 0);
            own_track($uid, $id);
            $gain = max(-24, min(24, (float)($input['gain'] ?? 0)));
            $peak = max(0, min(10, (float)($input['peak'] ?? 0)));
            track_meta_set($id, ['gain' => round($gain, 2), 'peak' => round($peak, 4)]);
            json_out(['ok' => true]);

        // ----- orezanie skladby -----
        case 'track_ext':
            // hodnotenie, BPM/tónina, audiokniha (pozícia, záložky)
            need_post($method);
            $ids = isset($input['ids']) && is_array($input['ids']) ? array_slice(array_map('intval', $input['ids']), 0, 5000) : [(int)($input['id'] ?? 0)];
            $data = array_intersect_key($input, array_flip(['rating', 'bpm', 'key', 'book', 'pos', 'marks']));
            foreach ($ids as $id) {
                own_track($uid, $id);
                track_ext_save($id, $data);
            }
            json_out(['ok' => true]);

        case 'trim_save':
            // nedeštruktívne: uloží len začiatok, koniec a prechody, súbor ostane nezmenený
            need_post($method);
            $id = (int)($input['id'] ?? 0);
            $tr = own_track($uid, $id);
            if (!empty($input['clear'])) {
                db()->prepare('DELETE FROM ' . t('track_trim') . ' WHERE track_id = ?')->execute([$id]);
            } else {
                [$s, $e, $fi, $fo] = trim_values($input, (float)$tr['duration']);
                track_trim_save($id, (float)$tr['duration'], $s, $e, $fi, $fo);
            }
            json_out(['track' => get_track($uid, $id)]);

        case 'trim_cut':
            need_post($method);
            $mode = ($input['mode'] ?? '') === 'copy' ? 'copy' : 'replace';
            json_out(['track' => track_trim_cut($uid, (int)($input['id'] ?? 0), $input, $mode), 'mode' => $mode]);

        case 'trim_upload':
            // strih spravený v prehliadači – hotový MP3 súbor
            need_post($method);
            $mode = ($input['mode'] ?? '') === 'copy' ? 'copy' : 'replace';
            json_out(['track' => track_trim_upload($uid, (int)($input['id'] ?? 0), $_FILES['file'] ?? null, (float)($input['duration'] ?? 0), $mode, mb_substr(trim((string)($input['title'] ?? '')), 0, 255)), 'mode' => $mode]);

        // ----- zdieľanie odkazom -----
        case 'share_create':
            need_post($method);
            if (!shares_enabled()) {
                json_out(['error' => 'Zdieľanie vypol administrátor.'], 403);
            }
            $kind = ($input['kind'] ?? '') === 'playlist' ? 'playlist' : 'track';
            $ref = (int)($input['id'] ?? 0);
            $kind === 'playlist' ? own_playlist($uid, $ref) : own_track($uid, $ref);
            $days = (int)($input['days'] ?? 7);
            $token = substr(preg_replace('/[^A-Za-z0-9]/', '', base64_encode(random_bytes(30))), 0, 24);
            db()->prepare('INSERT INTO ' . t('shares') . ' (token, user_id, kind, ref_id, allow_download, expires_at, created_at) VALUES (?, ?, ?, ?, ?, '
                . ($days > 0 ? 'NOW() + INTERVAL ' . min(3650, $days) . ' DAY' : 'NULL') . ', NOW())')
                ->execute([$token, $uid, $kind, $ref, !empty($input['download']) ? 1 : 0]);
            json_out(['token' => $token, 'url' => share_public_url($token)]);

        case 'shares':
            session_write_close();
            $st = db()->prepare('SELECT s.token, s.kind, s.ref_id, s.allow_download, s.views, s.expires_at, s.created_at,
                    COALESCE(tr.title, pl.name) AS name, (s.expires_at IS NOT NULL AND s.expires_at <= NOW()) AS expired
                FROM ' . t('shares') . ' s
                LEFT JOIN ' . t('tracks') . " tr ON s.kind = 'track' AND tr.id = s.ref_id
                LEFT JOIN " . t('playlists') . " pl ON s.kind = 'playlist' AND pl.id = s.ref_id
                WHERE s.user_id = ? ORDER BY s.created_at DESC LIMIT 200");
            $st->execute([$uid]);
            $rows = array_map(fn($r) => $r + ['url' => share_public_url($r['token'])], $st->fetchAll());
            json_out(['shares' => $rows, 'enabled' => shares_enabled()]);

        case 'share_update':
            // zmena platnosti (od teraz) a povolenia sťahovania existujúceho odkazu
            need_post($method);
            $days = (int)($input['days'] ?? 7);
            $st = db()->prepare('UPDATE ' . t('shares') . ' SET allow_download = ?, expires_at = '
                . ($days > 0 ? 'NOW() + INTERVAL ' . min(3650, max(1, $days)) . ' DAY' : 'NULL') . ' WHERE token = ? AND user_id = ?');
            $st->execute([!empty($input['download']) ? 1 : 0, (string)($input['token'] ?? ''), $uid]);
            json_out(['ok' => true]);

        case 'share_delete':
            need_post($method);
            db()->prepare('DELETE FROM ' . t('shares') . ' WHERE token = ? AND user_id = ?')->execute([(string)($input['token'] ?? ''), $uid]);
            json_out(['ok' => true]);

        case 'cast_url':
            // dočasný odkaz pre Chromecast / AirPlay (zariadenie si skladbu stiahne samo, bez prihlásenia)
            need_post($method);
            $id = (int)($input['id'] ?? 0);
            own_track($uid, $id);
            $origin = WebAuthn::requestOrigin();
            json_out(['url' => $origin . signed_stream_url($id, $uid), 'cover' => $origin . str_replace('stream.php', 'cover.php', signed_stream_url($id, $uid))]);

        case 'lyrics_get':
            session_write_close();
            $id = (int)($_GET['id'] ?? 0);
            if (!track_access($uid, $id)) {
                throw new HttpError('Skladba neexistuje.', 404);
            }
            $st = db()->prepare('SELECT lyrics FROM ' . t('track_meta') . ' WHERE track_id = ?');
            $st->execute([$id]);
            json_out(['lyrics' => (string)($st->fetchColumn() ?: '')]);

        case 'lyrics_save':
            need_post($method);
            $id = (int)($input['id'] ?? 0);
            own_track($uid, $id);
            track_meta_set($id, ['lyrics' => lyrics_clean((string)($input['lyrics'] ?? '')) ?: null]);
            json_out(['ok' => true, 'track' => get_track($uid, $id)]);

        case 'track_update':
            need_post($method);
            $id = (int)($input['id'] ?? 0);
            $track = own_track($uid, $id);
            $year = (int)($input['year'] ?? 0);
            $no = (int)($input['track_no'] ?? 0);
            db()->prepare('UPDATE ' . t('tracks') . ' SET title = ?, artist = ?, album = ?, genre = ?, year = ?, track_no = ? WHERE id = ?')
                ->execute([in_str($input, 'title') ?: $track['title'], in_str($input, 'artist'), in_str($input, 'album'), in_str($input, 'genre', 100),
                    $year > 0 && $year < 3000 ? $year : null, $no > 0 && $no < 10000 ? $no : null, $id]);
            if (!empty($_FILES['cover']['tmp_name'])) {
                $cover = save_cover_upload($_FILES['cover']);
                if ($cover) {
                    delete_cover_if_unused($track['cover'], $id);
                    db()->prepare('UPDATE ' . t('tracks') . ' SET cover = ? WHERE id = ?')->execute([$cover, $id]);
                }
            }
            json_out(['track' => get_track($uid, $id)]);

        case 'tracks_bulk':
            need_post($method);
            $ids = $input['ids'] ?? [];
            if (is_string($ids)) {
                $ids = json_decode($ids, true) ?: [];
            }
            $ids = array_values(array_unique(array_filter(array_map('intval', (array)$ids))));
            if (!$ids || count($ids) > 5000) {
                throw new HttpError('Vyberte skladby.', 422);
            }
            $sets = [];
            $vals = [];
            foreach (['artist' => 255, 'album' => 255, 'genre' => 100] as $k => $max) {
                if (array_key_exists($k, $input) && $input[$k] !== null && (string)$input[$k] !== '__keep') {
                    $sets[] = "$k = ?";
                    $vals[] = in_str($input, $k, $max);
                }
            }
            if (array_key_exists('year', $input) && (string)$input['year'] !== '__keep') {
                $y = (int)$input['year'];
                $sets[] = 'year = ?';
                $vals[] = $y > 0 && $y < 3000 ? $y : null;
            }
            $cover = null;
            if (!empty($_FILES['cover']['tmp_name'])) {
                $cover = save_cover_upload($_FILES['cover']);
                if (!$cover) {
                    throw new HttpError('Obrázok obalu sa nepodarilo načítať.', 422);
                }
            } elseif (!empty($input['cover_url'])) {
                $cover = cover_download((string)$input['cover_url']);
            }
            $n = 0;
            $pdo = db();
            $pdo->beginTransaction();
            try {
                foreach (array_chunk($ids, 500) as $chunk) {
                    $ph = implode(',', array_fill(0, count($chunk), '?'));
                    if ($sets) {
                        $st = $pdo->prepare('UPDATE ' . t('tracks') . ' SET ' . implode(', ', $sets) . " WHERE user_id = ? AND id IN ($ph)");
                        $st->execute(array_merge($vals, [$uid], $chunk));
                    }
                    $st = $pdo->prepare('SELECT COUNT(*) FROM ' . t('tracks') . " WHERE user_id = ? AND id IN ($ph)");
                    $st->execute(array_merge([$uid], $chunk));
                    $n += (int)$st->fetchColumn();
                }
                $pdo->commit();
            } catch (Throwable $e) {
                $pdo->rollBack();
                throw $e;
            }
            if ($cover) {
                set_tracks_cover($uid, $ids, $cover);
            }
            $tracks = [];
            foreach ($ids as $id) {
                try {
                    $tracks[] = get_track($uid, $id);
                } catch (Throwable $e) {
                    // cudzia / zmazaná skladba
                }
            }
            json_out(['updated' => $n, 'tracks' => $tracks]);

        case 'cover_search':
            $artist = in_str($input ?: $_GET, 'artist', 120);
            $album = in_str($input ?: $_GET, 'album', 160);
            if ($artist === '' && $album === '') {
                throw new HttpError('Zadajte interpreta alebo album.', 422);
            }
            $now = time();
            $hits = array_filter((array)sess_get('cover_search', []), fn($t) => $t > $now - 60);
            if (count($hits) >= 20) {
                throw new HttpError('Príliš veľa hľadaní, skúste o chvíľu.', 429);
            }
            $hits[] = $now;
            sess_set('cover_search', array_values($hits));
            session_write_close();
            json_out(['results' => cover_search($artist, $album)]);

        case 'export_json':
            session_write_close();
            $data = user_export_data($uid);
            $json = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT | JSON_INVALID_UTF8_SUBSTITUTE);
            header('Content-Type: application/json; charset=utf-8');
            header('Content-Disposition: attachment; filename="player-export-' . date('Y-m-d') . '.json"');
            header('Cache-Control: no-store');
            echo $json;
            exit;

        case 'import_json':
            need_post($method);
            session_write_close();
            $f = $_FILES['file'] ?? null;
            if (!$f || ($f['error'] ?? 1) !== UPLOAD_ERR_OK || $f['size'] > 50 * 1024 * 1024) {
                throw new HttpError('Nahrajte súbor exportu (.json, max. 50 MB).', 422);
            }
            $data = json_decode((string)file_get_contents($f['tmp_name']), true);
            if (!is_array($data)) {
                throw new HttpError('Súbor nie je platný JSON.', 422);
            }
            $sum = user_import_data($uid, $data, ['tags' => !empty($input['tags']), 'history' => !empty($input['history']), 'prefs' => !empty($input['prefs'])]);
            json_out(['summary' => $sum]);

        case 'export_zip':
            need_post($method);
            session_write_close();
            $scope = (string)($input['scope'] ?? 'library');
            $label = 'Hudba';
            $flat = true;
            $playlistsM3u = [];
            if ($scope === 'tree') {
                // celá zložka / playlist so štruktúrou priečinkov (cesty pripraví prehliadač, server ich očistí)
                $tree = json_decode((string)($input['tree'] ?? ''), true);
                if (!is_array($tree)) {
                    throw new HttpError('Neplatný výber.', 422);
                }
                [$entries, $files] = zip_tree_entries($uid, $tree);
                if (!$files) {
                    throw new HttpError('Nie sú tu žiadne skladby.', 422);
                }
                $bytes = array_sum(array_map(fn($e) => (int)@filesize($e[1]), $files));
                if (!empty($input['dry'])) {
                    json_out(['count' => count($files), 'bytes' => $bytes, 'limit' => 0xFFFFFFFF - 1024 * 1024]);
                }
                zip_stream(zip_safe(in_str($input, 'name', 80), 'Hudba') . '.zip', $entries);
            }
            if ($scope === 'playlist') {
                $pid = own_playlist($uid, (int)($input['id'] ?? 0));
                $st = db()->prepare('SELECT t.* FROM ' . t('playlist_tracks') . ' pt JOIN ' . t('tracks') . ' t ON t.id = pt.track_id WHERE pt.playlist_id = ? AND t.user_id = ? ORDER BY pt.position, pt.id');
                $st->execute([$pid, $uid]);
                $rows = $st->fetchAll();
                $st = db()->prepare('SELECT name FROM ' . t('playlists') . ' WHERE id = ?');
                $st->execute([$pid]);
                $label = (string)$st->fetchColumn();
            } elseif ($scope === 'ids') {
                $ids = array_values(array_unique(array_filter(array_map('intval', explode(',', (string)($input['ids'] ?? ''))))));
                $rows = [];
                foreach (array_chunk($ids, 500) as $chunk) {
                    $st = db()->prepare('SELECT * FROM ' . t('tracks') . ' WHERE user_id = ? AND id IN (' . implode(',', array_fill(0, count($chunk), '?')) . ')');
                    $st->execute(array_merge([$uid], $chunk));
                    foreach ($st->fetchAll() as $r) {
                        $rows[(int)$r['id']] = $r;
                    }
                }
                $rows = array_values(array_filter(array_map(fn($id) => $rows[$id] ?? null, $ids)));
                $label = in_str($input, 'name', 80) ?: 'Výber';
            } else {
                $st = db()->prepare('SELECT * FROM ' . t('tracks') . ' WHERE user_id = ? ORDER BY artist, album, track_no, title');
                $st->execute([$uid]);
                $rows = $st->fetchAll();
                $flat = false;
                $label = 'Knižnica';
                $st = db()->prepare('SELECT id, name FROM ' . t('playlists') . ' WHERE user_id = ? ORDER BY name');
                $st->execute([$uid]);
                $playlistsM3u = $st->fetchAll();
            }
            if (!$rows) {
                throw new HttpError('Nie sú tu žiadne skladby.', 422);
            }
            $names = zip_names($rows, $flat);
            $bytes = array_sum(array_map(fn($r) => (int)$r['file_size'], $rows));
            if (!empty($input['dry'])) {
                json_out(['count' => count($rows), 'bytes' => $bytes, 'limit' => 0xFFFFFFFF - 1024 * 1024]);
            }
            $entries = [];
            foreach ($rows as $r) {
                $entries[] = [$names[(int)$r['id']], track_path($r), null];
            }
            $base = zip_safe($label, 'Hudba');
            if ($flat) {
                $entries[] = [$base . '.m3u8', null, m3u_text($rows, $names)];
            } else {
                $byId = [];
                foreach ($rows as $r) {
                    $byId[(int)$r['id']] = $r;
                }
                $usedPl = [];
                foreach ($playlistsM3u as $pl) {
                    $st = db()->prepare('SELECT track_id FROM ' . t('playlist_tracks') . ' WHERE playlist_id = ? ORDER BY position, id');
                    $st->execute([$pl['id']]);
                    $pts = array_values(array_filter(array_map(fn($id) => $byId[(int)$id] ?? null, $st->fetchAll(PDO::FETCH_COLUMN))));
                    $n = zip_safe((string)$pl['name'], 'Playlist');
                    for ($i = 2; isset($usedPl[mb_strtolower($n)]); $i++) {
                        $n = zip_safe((string)$pl['name'], 'Playlist') . " ($i)";
                    }
                    $usedPl[mb_strtolower($n)] = true;
                    $entries[] = ['Playlisty/' . $n . '.m3u8', null, m3u_text($pts, $names, '../')];
                }
            }
            zip_stream($base . '.zip', $entries);

        case 'cover_preview':
            session_write_close();
            $url = (string)($_GET['url'] ?? '');
            [$code, $body] = cover_http($url, 3_000_000);
            $info = $code === 200 ? @getimagesizefromstring($body) : false;
            if (!$info || !in_array($info['mime'], ['image/jpeg', 'image/png', 'image/webp', 'image/gif'], true)) {
                http_response_code(404);
                exit;
            }
            header('Content-Type: ' . $info['mime']);
            header('Cache-Control: private, max-age=86400');
            header('X-Content-Type-Options: nosniff');
            echo $body;
            exit;

        case 'track_delete':
            need_post($method);
            $ids = array_map('intval', (array)($input['ids'] ?? [$input['id'] ?? 0]));
            $n = 0;
            foreach ($ids as $id) {
                if ($id > 0 && delete_track($id, $uid)) {
                    $n++;
                }
            }
            json_out(['deleted' => $n]);

        case 'played':
            need_post($method);
            $id = (int)($input['id'] ?? 0);
            if (!track_access($uid, $id)) {
                throw new HttpError('Skladba neexistuje.', 404);
            }
            db()->prepare('UPDATE ' . t('tracks') . ' SET play_count = play_count + 1, last_played = NOW() WHERE id = ?')->execute([$id]);
            db()->prepare('INSERT INTO ' . t('history') . ' (user_id, track_id, played_at) VALUES (?, ?, NOW())')->execute([$uid, $id]);
            if (!empty($input['duration']) && (float)$input['duration'] > 0) {
                db()->prepare('UPDATE ' . t('tracks') . ' SET duration = ? WHERE id = ? AND duration = 0')->execute([round((float)$input['duration'], 2), $id]);
            }
            json_out(['ok' => true]);

        case 'favorite':
            need_post($method);
            $id = (int)($input['id'] ?? 0);
            own_track($uid, $id);
            if (!empty($input['on'])) {
                db()->prepare('INSERT IGNORE INTO ' . t('favorites') . ' (user_id, track_id, created_at) VALUES (?, ?, NOW())')->execute([$uid, $id]);
            } else {
                db()->prepare('DELETE FROM ' . t('favorites') . ' WHERE user_id = ? AND track_id = ?')->execute([$uid, $id]);
            }
            json_out(['ok' => true]);

        case 'history':
            session_write_close();
            $st = db()->prepare('SELECT h.track_id, h.played_at FROM ' . t('history') . ' h WHERE h.user_id = ? ORDER BY h.played_at DESC, h.id DESC LIMIT 200');
            $st->execute([$uid]);
            json_out(['history' => $st->fetchAll()]);

        case 'stats':
            // štatistiky počúvania za zvolené obdobie (0 = celé obdobie)
            session_write_close();
            $days = max(0, min(3650, (int)($_GET['days'] ?? 30)));
            $w = 'h.user_id = ?' . ($days ? ' AND h.played_at > (NOW() - INTERVAL ' . $days . ' DAY)' : '');
            $H = t('history') . ' h JOIN ' . t('tracks') . ' t ON t.id = h.track_id';
            $q = function (string $sql) use ($uid) { $st = db()->prepare($sql); $st->execute([$uid]); return $st->fetchAll(); };
            $tot = $q("SELECT COUNT(*) plays, COALESCE(SUM(t.duration), 0) secs, COUNT(DISTINCT h.track_id) tracks, COUNT(DISTINCT t.artist) artists, COUNT(DISTINCT DATE(h.played_at)) days FROM $H WHERE $w")[0];
            $span = $days ?: max(1, (int)($q("SELECT DATEDIFF(NOW(), MIN(h.played_at)) + 1 d FROM $H WHERE $w")[0]['d'] ?? 1));
            $perDay = $q("SELECT DATE(h.played_at) d, COUNT(*) c, COALESCE(SUM(t.duration), 0) s FROM $H WHERE $w AND h.played_at > (NOW() - INTERVAL " . min($span, 365) . " DAY) GROUP BY DATE(h.played_at) ORDER BY d");
            $perHour = $q("SELECT HOUR(h.played_at) hr, COUNT(*) c FROM $H WHERE $w GROUP BY HOUR(h.played_at)");
            $perDow = $q("SELECT WEEKDAY(h.played_at) wd, COUNT(*) c FROM $H WHERE $w GROUP BY WEEKDAY(h.played_at)");
            $top = fn(string $col, int $n = 10) => $q("SELECT $col k, COUNT(*) c, COALESCE(SUM(t.duration), 0) s, MIN(t.id) any_id FROM $H WHERE $w GROUP BY $col ORDER BY c DESC, s DESC LIMIT $n");
            json_out([
                'days' => $days, 'span' => min($span, 365), 'totals' => array_map('floatval', $tot),
                'perDay' => array_map(fn($r) => ['d' => $r['d'], 'c' => (int)$r['c'], 's' => (float)$r['s']], $perDay),
                'perHour' => array_column(array_map(fn($r) => [(int)$r['hr'], (int)$r['c']], $perHour), 1, 0),
                'perDow' => array_column(array_map(fn($r) => [(int)$r['wd'], (int)$r['c']], $perDow), 1, 0),
                'topTracks' => $top('h.track_id'), 'topArtists' => $top('t.artist'), 'topAlbums' => $top("CONCAT(t.album, ' · ', t.artist)"), 'topGenres' => $top('t.genre', 8),
            ]);

        case 'history_clear':
            need_post($method);
            db()->prepare('DELETE FROM ' . t('history') . ' WHERE user_id = ?')->execute([$uid]);
            json_out(['ok' => true]);

        // ----- playlisty -----
        case 'playlists':
            session_write_close();
            $st = db()->prepare('SELECT p.id, p.name, p.updated_at, (SELECT COUNT(*) FROM ' . t('playlist_tracks') . ' pt WHERE pt.playlist_id = p.id) AS count
                FROM ' . t('playlists') . ' p WHERE p.user_id = ? ORDER BY p.name');
            $st->execute([$uid]);
            $lists = $st->fetchAll();
            $st = db()->prepare('SELECT pt.playlist_id, pt.track_id FROM ' . t('playlist_tracks') . ' pt JOIN ' . t('playlists') . ' p ON p.id = pt.playlist_id WHERE p.user_id = ? ORDER BY pt.playlist_id, pt.position, pt.id');
            $st->execute([$uid]);
            $map = [];
            foreach ($st->fetchAll() as $r) {
                $map[$r['playlist_id']][] = (int)$r['track_id'];
            }
            foreach ($lists as &$l) {
                $l['id'] = (int)$l['id'];
                $l['count'] = (int)$l['count'];
                $l['tracks'] = $map[$l['id']] ?? [];
            }
            // poznámky k playlistom (p), zložkám (f) a inteligentným playlistom (s)
            $st = db()->prepare('SELECT kind, ref, content FROM ' . t('item_notes') . ' WHERE user_id = ?');
            $st->execute([$uid]);
            $notes = [];
            foreach ($st->fetchAll() as $r) {
                $notes[$r['kind'] . ':' . $r['ref']] = $r['content'];
            }
            json_out(['playlists' => $lists, 'item_notes' => $notes ?: new stdClass()] + shared_playlists_data($uid));

        case 'item_note_save':
            need_post($method);
            session_write_close();
            $kind = (string)($input['kind'] ?? '');
            $ref = (string)($input['ref'] ?? '');
            if (!in_array($kind, ['p', 'f', 's'], true) || !preg_match('/^[A-Za-z0-9_-]{1,64}$/', $ref)) {
                json_out(['error' => 'Neplatná položka.'], 422);
            }
            if ($kind === 'p') {
                own_playlist($uid, (int)$ref);
            }
            $html = sanitize_note((string)($input['content'] ?? ''), $uid);
            if ($html === '') {
                db()->prepare('DELETE FROM ' . t('item_notes') . ' WHERE user_id = ? AND kind = ? AND ref = ?')->execute([$uid, $kind, $ref]);
            } else {
                db()->prepare('INSERT INTO ' . t('item_notes') . ' (user_id, kind, ref, content, updated_at) VALUES (?, ?, ?, ?, NOW())
                    ON DUPLICATE KEY UPDATE content = VALUES(content), updated_at = NOW()')->execute([$uid, $kind, $ref, $html]);
            }
            json_out(['ok' => true, 'content' => $html, 'has' => $html !== '']);

        case 'playlist_create':
            need_post($method);
            $name = in_str($input, 'name', 120);
            if ($name === '') {
                json_out(['error' => 'Zadajte názov playlistu.'], 422);
            }
            db()->prepare('INSERT INTO ' . t('playlists') . ' (user_id, name, created_at, updated_at) VALUES (?, ?, NOW(), NOW())')->execute([$uid, $name]);
            $pid = (int)db()->lastInsertId();
            if (!empty($input['track_ids'])) {
                playlist_add($uid, $pid, array_map('intval', (array)$input['track_ids']));
            }
            json_out(['id' => $pid]);

        case 'playlist_rename':
            need_post($method);
            $pid = own_playlist($uid, (int)($input['id'] ?? 0));
            $name = in_str($input, 'name', 120);
            if ($name === '') {
                json_out(['error' => 'Zadajte názov.'], 422);
            }
            db()->prepare('UPDATE ' . t('playlists') . ' SET name = ?, updated_at = NOW() WHERE id = ?')->execute([$name, $pid]);
            json_out(['ok' => true]);

        case 'playlist_delete':
            need_post($method);
            $pid = own_playlist($uid, (int)($input['id'] ?? 0));
            db()->prepare('DELETE FROM ' . t('playlists') . ' WHERE id = ?')->execute([$pid]);
            db()->prepare('DELETE FROM ' . t('item_notes') . " WHERE user_id = ? AND kind = 'p' AND ref = ?")->execute([$uid, (string)$pid]);
            json_out(['ok' => true]);

        case 'playlist_add':
            need_post($method);
            $pid = edit_playlist($uid, (int)($input['id'] ?? 0));
            $added = playlist_add($uid, $pid, array_map('intval', (array)($input['track_ids'] ?? [])));
            json_out(['added' => $added]);

        case 'playlist_set':
            // Uloží celé poradie skladieb (preusporiadanie / odstránenie).
            need_post($method);
            $pid = edit_playlist($uid, (int)($input['id'] ?? 0));
            $ids = array_values(array_filter(array_map('intval', (array)($input['track_ids'] ?? []))));
            // prístup sa overí pred zmazaním (cudzie skladby v spoločnom playliste sú prístupné len cez tento playlist)
            $ids = array_values(array_filter($ids, fn($tid) => track_access($uid, $tid) !== null));
            $pdo = db();
            $pdo->beginTransaction();
            $pdo->prepare('DELETE FROM ' . t('playlist_tracks') . ' WHERE playlist_id = ?')->execute([$pid]);
            $ins = $pdo->prepare('INSERT INTO ' . t('playlist_tracks') . ' (playlist_id, track_id, position) VALUES (?, ?, ?)');
            foreach ($ids as $i => $tid) {
                $ins->execute([$pid, $tid, $i + 1]);
            }
            $pdo->prepare('UPDATE ' . t('playlists') . ' SET updated_at = NOW() WHERE id = ?')->execute([$pid]);
            $pdo->commit();
            json_out(['ok' => true]);

        case 'playlist_share':
            // spoločný playlist: pozvať používateľa podľa mena
            need_post($method);
            $pid = own_playlist($uid, (int)($input['id'] ?? 0));
            $st = db()->prepare('SELECT id FROM ' . t('users') . ' WHERE username = ?');
            $st->execute([trim((string)($input['username'] ?? ''))]);
            $mid = (int)$st->fetchColumn();
            if (!$mid || $mid === $uid) {
                json_out(['error' => $mid === $uid ? 'Playlist je váš – zadajte iného používateľa.' : 'Používateľ s takým menom neexistuje.'], 422);
            }
            db()->prepare('INSERT INTO ' . t('playlist_members') . ' (playlist_id, user_id, can_edit, added_at) VALUES (?, ?, ?, NOW()) ON DUPLICATE KEY UPDATE can_edit = VALUES(can_edit)')
                ->execute([$pid, $mid, !empty($input['can_edit']) ? 1 : 0]);
            json_out(['ok' => true] + shared_playlists_data($uid));

        case 'playlist_unshare':
            // vlastník odoberie člena, alebo člen opustí zdieľaný playlist
            need_post($method);
            $pid = (int)($input['id'] ?? 0);
            $mid = (int)($input['user_id'] ?? $uid);
            if ($mid !== $uid) {
                own_playlist($uid, $pid);
            }
            $st = db()->prepare('DELETE FROM ' . t('playlist_members') . ' WHERE playlist_id = ? AND user_id = ?');
            $st->execute([$pid, $mid]);
            if ($st->rowCount()) {
                // skladby, ktoré člen pridal, odídu s ním (inak by ostali prístupné cudziemu účtu)
                db()->prepare('DELETE pt FROM ' . t('playlist_tracks') . ' pt JOIN ' . t('tracks') . ' tr ON tr.id = pt.track_id JOIN ' . t('playlists') . ' p ON p.id = pt.playlist_id
                    WHERE pt.playlist_id = ? AND tr.user_id = ? AND p.user_id <> ?')->execute([$pid, $mid, $mid]);
            }
            json_out(['ok' => true]);

        // ----- ročný prehľad -----
        case 'year_recap':
            session_write_close();
            $y = (int)($_GET['year'] ?? date('Y'));
            json_out(year_recap($uid, max(2000, min(2100, $y))));

        // ----- duplicity -----
        case 'tracks_merge':
            need_post($method);
            $n = tracks_merge($uid, (int)($input['keep'] ?? 0), (array)($input['remove'] ?? []));
            json_out(['ok' => true, 'removed' => $n, 'track' => get_track($uid, (int)$input['keep'])]);

        // ----- internetové rádiá -----
        case 'radios':
            session_write_close();
            $st = db()->prepare('SELECT * FROM ' . t('radios') . ' WHERE user_id = ? ORDER BY name');
            $st->execute([$uid]);
            json_out(['radios' => array_map('radio_row', $st->fetchAll())]);

        case 'radio_save':
            need_post($method);
            $name = in_str($input, 'name', 120);
            $url = trim((string)($input['url'] ?? ''));
            if ($url === '') {
                json_out(['error' => 'Zadajte adresu streamu.'], 422);
            }
            radio_check_url($url);
            $url = mb_substr(radio_resolve($url), 0, 500);
            radio_check_url($url);
            $home = trim((string)($input['homepage'] ?? ''));
            $home = preg_match('#^https?://#i', $home) ? mb_substr($home, 0, 300) : '';
            $genre = in_str($input, 'genre', 80);
            if ($name === '' || radio_name_is_url($name)) {
                // názov (a žáner, web) zo stream hlavičiek icy-name / icy-genre / icy-url
                $info = radio_probe($url);
                $name = $info['name'] ?: radio_host_name($url);
                $genre = $genre ?: $info['genre'];
                $home = $home ?: $info['url'];
            }
            $id = (int)($input['id'] ?? 0);
            if ($id) {
                $st = db()->prepare('UPDATE ' . t('radios') . ' SET name = ?, url = ?, genre = ?, homepage = ? WHERE id = ? AND user_id = ?');
                $st->execute([$name, $url, $genre, $home, $id, $uid]);
            } else {
                $st = db()->prepare('SELECT COUNT(*) FROM ' . t('radios') . ' WHERE user_id = ?');
                $st->execute([$uid]);
                if ((int)$st->fetchColumn() >= 300) {
                    json_out(['error' => 'Môžete mať najviac 300 rádií.'], 422);
                }
                db()->prepare('INSERT INTO ' . t('radios') . ' (user_id, name, url, genre, homepage, created_at) VALUES (?, ?, ?, ?, ?, NOW())')->execute([$uid, $name, $url, $genre, $home]);
                $id = (int)db()->lastInsertId();
            }
            $st = db()->prepare('SELECT * FROM ' . t('radios') . ' WHERE id = ? AND user_id = ?');
            $st->execute([$id, $uid]);
            json_out(['radio' => radio_row($st->fetch())]);

        case 'radio_delete':
            need_post($method);
            db()->prepare('DELETE FROM ' . t('radios') . ' WHERE id = ? AND user_id = ?')->execute([(int)($input['id'] ?? 0), $uid]);
            json_out(['ok' => true]);

        case 'radio_search':
            // katalóg rádií radio-browser.info (verejná databáza staníc)
            session_write_close();
            $qs = trim((string)($_GET['q'] ?? ''));
            $country = preg_replace('/[^A-Z]/', '', strtoupper((string)($_GET['country'] ?? '')));
            if (mb_strlen($qs) < 2 && !$country) {
                json_out(['stations' => []]);
            }
            $params = ['limit' => 40, 'hidebroken' => 'true', 'order' => 'votes', 'reverse' => 'true'] + ($qs !== '' ? ['name' => $qs] : []) + ($country ? ['countrycode' => $country] : []);
            $out = null;
            foreach (['de1', 'fi1', 'at1', 'nl1'] as $srv) {
                $ch = curl_init("https://$srv.api.radio-browser.info/json/stations/search?" . http_build_query($params));
                curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 8, CURLOPT_USERAGENT => 'Player/' . PLAYER_VERSION, CURLOPT_FOLLOWLOCATION => true, CURLOPT_MAXREDIRS => 2]);
                $body = curl_exec($ch);
                $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
                curl_close($ch);
                if ($code === 200 && ($j = json_decode((string)$body, true)) !== null) {
                    $out = $j;
                    break;
                }
            }
            if ($out === null) {
                json_out(['error' => 'Katalóg rádií je teraz nedostupný – adresu streamu môžete zadať ručne.'], 502);
            }
            json_out(['stations' => array_values(array_map(fn($s) => [
                'name' => mb_substr(trim((string)($s['name'] ?? '')), 0, 120), 'url' => (string)($s['url_resolved'] ?: ($s['url'] ?? '')),
                'genre' => mb_substr(trim((string)($s['tags'] ?? '')), 0, 80), 'homepage' => (string)($s['homepage'] ?? ''),
                'country' => (string)($s['countrycode'] ?? ''), 'codec' => (string)($s['codec'] ?? ''), 'bitrate' => (int)($s['bitrate'] ?? 0),
            ], array_filter((array)$out, fn($s) => is_array($s) && !empty($s['url'])))) ]);

        // ----- rádio: čo práve hrá -----
        case 'radio_now':
            session_write_close();
            $st = db()->prepare('SELECT now_title, now_at FROM ' . t('radios') . ' WHERE id = ? AND user_id = ?');
            $st->execute([(int)($_GET['id'] ?? 0), $uid]);
            $r = $st->fetch() ?: ['now_title' => '', 'now_at' => null];
            json_out(['title' => (string)$r['now_title'], 'at' => $r['now_at']]);

        // ----- texty piesní z internetu -----
        case 'lyrics_find':
            session_write_close();
            $tr = track_access($uid, (int)($_GET['id'] ?? 0));
            if (!$tr) {
                throw new HttpError('Skladba neexistuje.', 404);
            }
            $artist = trim((string)($_GET['artist'] ?? '')) ?: (string)$tr['artist'];
            $title = trim((string)($_GET['title'] ?? '')) ?: (string)$tr['title'];
            json_out(['results' => lyrics_find(mb_substr($artist, 0, 200), mb_substr($title, 0, 200), (string)$tr['album'], (int)round((float)$tr['duration']))]);

        // ----- podcasty -----
        case 'podcasts':
            session_write_close();
            json_out(['podcasts' => podcast_list($uid)]);

        case 'podcast_search':
            session_write_close();
            $q = trim((string)($_GET['q'] ?? ''));
            json_out(['results' => mb_strlen($q) < 2 ? [] : podcast_search(mb_substr($q, 0, 100))]);

        case 'podcast_add':
            need_post($method);
            $url = trim((string)($input['url'] ?? ''));
            $url = preg_replace('#^(itpc|pcast|feed|podcast)://#i', 'https://', $url) ?? $url;
            if (!preg_match('#^https?://#i', $url) || mb_strlen($url) > 500) {
                json_out(['error' => 'Zadajte adresu RSS kanála (http:// alebo https://).'], 422);
            }
            $st = db()->prepare('SELECT id FROM ' . t('podcasts') . ' WHERE user_id = ? AND url = ?');
            $st->execute([$uid, $url]);
            if ($pid = (int)$st->fetchColumn()) {
                json_out(['id' => $pid, 'existing' => true]);
            }
            $st = db()->prepare('SELECT COUNT(*) FROM ' . t('podcasts') . ' WHERE user_id = ?');
            $st->execute([$uid]);
            if ((int)$st->fetchColumn() >= 200) {
                json_out(['error' => 'Môžete odoberať najviac 200 podcastov.'], 422);
            }
            [$status, $body] = safe_fetch($url, 8_000_000, 20, ['Accept: application/rss+xml, application/xml, text/xml, */*']);
            if ($status !== 200) {
                json_out(['error' => 'Adresa vrátila chybu ' . $status . '.'], 422);
            }
            $feed = podcast_parse($body);
            db()->prepare('INSERT INTO ' . t('podcasts') . ' (user_id, url, title, created_at) VALUES (?, ?, ?, NOW())')->execute([$uid, $url, $feed['title']]);
            $pid = (int)db()->lastInsertId();
            $n = podcast_refresh($uid, $pid, $feed);
            json_out(['id' => $pid, 'new' => $n]);

        case 'podcast_refresh':
            need_post($method);
            session_write_close();
            $ids = isset($input['id']) && (int)$input['id'] ? [(int)$input['id']] : array_column(podcast_list($uid), 'id');
            $new = 0;
            $errors = [];
            foreach (array_slice($ids, 0, 60) as $pid) {
                try {
                    $new += podcast_refresh($uid, (int)$pid);
                } catch (Throwable $e) {
                    $errors[] = $e->getMessage();
                }
            }
            json_out(['new' => $new, 'errors' => $errors, 'podcasts' => podcast_list($uid)]);

        case 'podcast_delete':
            need_post($method);
            $pid = (int)own_podcast($uid, (int)($input['id'] ?? 0))['id'];
            db()->prepare('DELETE FROM ' . t('podcasts') . ' WHERE id = ?')->execute([$pid]);
            @unlink(podcast_dir() . "/$pid.img");
            json_out(['ok' => true]);

        case 'podcast_episodes':
            session_write_close();
            $pod = own_podcast($uid, (int)($_GET['id'] ?? 0));
            $st = db()->prepare('SELECT * FROM ' . t('podcast_episodes') . ' WHERE podcast_id = ? ORDER BY pub_at DESC, id DESC LIMIT 500');
            $st->execute([(int)$pod['id']]);
            json_out(['podcast' => podcast_row($pod), 'episodes' => array_map('episode_row', $st->fetchAll())]);

        case 'episode_pos':
            need_post($method);
            $ep = own_episode($uid, (int)($input['id'] ?? 0));
            $pos = isset($input['pos']) && $input['pos'] !== null ? max(0, (int)$input['pos']) : null;
            $done = !empty($input['done']) ? 1 : 0;
            db()->prepare('UPDATE ' . t('podcast_episodes') . ' SET pos = ?, done = ? WHERE id = ?')->execute([$done ? null : $pos, $done, (int)$ep['id']]);
            json_out(['ok' => true]);

        // ----- párty: hostia navrhujú skladby -----
        case 'party_get':
            session_write_close();
            $p = party_active($uid);
            json_out(['party' => party_row($p), 'requests' => $p ? party_requests((int)$p['id'], null) : []]);

        case 'party_create':
            need_post($method);
            $hours = max(1, min(72, (int)($input['hours'] ?? 12)));
            $pl = (int)($input['playlist_id'] ?? 0);
            if ($pl) {
                own_playlist($uid, $pl);
            }
            db()->prepare('UPDATE ' . t('parties') . ' SET closed_at = NOW() WHERE user_id = ? AND closed_at IS NULL')->execute([$uid]);
            db()->prepare('INSERT INTO ' . t('parties') . ' (user_id, token, name, playlist_id, auto_ok, created_at, expires_at) VALUES (?, ?, ?, ?, ?, NOW(), DATE_ADD(NOW(), INTERVAL ? HOUR))')
                ->execute([$uid, bin2hex(random_bytes(16)), in_str($input, 'name', 120) ?: 'Párty', $pl ?: null, !empty($input['auto']) ? 1 : 0, $hours]);
            json_out(['party' => party_row(party_active($uid)), 'requests' => []]);

        case 'party_update':
            need_post($method);
            $p = party_active($uid);
            if (!$p) {
                throw new HttpError('Párty nie je spustená.', 404);
            }
            db()->prepare('UPDATE ' . t('parties') . ' SET auto_ok = ? WHERE id = ?')->execute([!empty($input['auto']) ? 1 : 0, (int)$p['id']]);
            json_out(['party' => party_row(party_active($uid))]);

        case 'party_close':
            need_post($method);
            db()->prepare('UPDATE ' . t('parties') . ' SET closed_at = NOW() WHERE user_id = ? AND closed_at IS NULL')->execute([$uid]);
            json_out(['ok' => true]);

        case 'party_poll':
            // prehrávač pošle, čo práve hrá (hostia to vidia), a dostane nové návrhy
            need_post($method);
            session_write_close();
            $p = party_active($uid);
            if (!$p) {
                json_out(['party' => null, 'requests' => []]);
            }
            db()->prepare('UPDATE ' . t('parties') . ' SET now_title = ? WHERE id = ?')->execute([in_str($input, 'now', 250), (int)$p['id']]);
            json_out(['party' => party_row($p), 'requests' => party_requests((int)$p['id'], 0)]);

        case 'party_decide':
            need_post($method);
            $p = party_active($uid);
            if (!$p) {
                throw new HttpError('Párty nie je spustená.', 404);
            }
            $ids = array_map('intval', (array)($input['ids'] ?? [$input['id'] ?? 0]));
            $ok = ($input['status'] ?? '') === 'ok' ? 1 : 2;
            $st = db()->prepare('UPDATE ' . t('party_requests') . ' SET status = ?, decided_at = NOW() WHERE id = ? AND party_id = ? AND status = 0');
            foreach (array_slice($ids, 0, 200) as $rid) {
                $st->execute([$ok, $rid, (int)$p['id']]);
            }
            json_out(['ok' => true]);

        // ----- diaľkové ovládanie -----
        case 'remote_sync':
            // prehrávač (napr. PC) pošle svoj stav a dostane príkazy z ovládača
            need_post($method);
            session_write_close();
            $dev = remote_device_id((string)($input['device'] ?? ''));
            $state = json_encode($input['state'] ?? new stdClass(), JSON_UNESCAPED_UNICODE);
            if (strlen((string)$state) > 60000) {
                $state = '{}';
            }
            $st = db()->prepare('SELECT user_id FROM ' . t('remote_devices') . ' WHERE id = ?');
            $st->execute([$dev]);
            $owner = $st->fetchColumn();
            if ($owner !== false && (int)$owner !== $uid) {
                json_out(['error' => 'Neplatné zariadenie.'], 403);
            }
            db()->prepare('INSERT INTO ' . t('remote_devices') . ' (id, user_id, name, state, seen_at) VALUES (?, ?, ?, ?, NOW()) ON DUPLICATE KEY UPDATE name = VALUES(name), state = VALUES(state), seen_at = NOW()')
                ->execute([$dev, $uid, in_str($input, 'name', 80), $state]);
            $st = db()->prepare('SELECT id, cmd FROM ' . t('remote_cmds') . ' WHERE device_id = ? ORDER BY id LIMIT 50');
            $st->execute([$dev]);
            $cmds = $st->fetchAll();
            if ($cmds) {
                db()->prepare('DELETE FROM ' . t('remote_cmds') . ' WHERE device_id = ? AND id <= ?')->execute([$dev, (int)end($cmds)['id']]);
            }
            json_out(['cmds' => array_map(fn($c) => json_decode($c['cmd'], true), $cmds)]);

        case 'remote_off':
            need_post($method);
            db()->prepare('DELETE FROM ' . t('remote_devices') . ' WHERE id = ? AND user_id = ?')->execute([(string)($input['device'] ?? ''), $uid]);
            json_out(['ok' => true]);

        case 'remote_devices':
            // ovládač: zoznam prehrávačov tohto účtu, ktoré boli aktívne v poslednej minúte
            session_write_close();
            $st = db()->prepare('SELECT id, name, state, TIMESTAMPDIFF(SECOND, seen_at, NOW()) ago FROM ' . t('remote_devices') . ' WHERE user_id = ? AND seen_at > NOW() - INTERVAL 60 SECOND ORDER BY seen_at DESC');
            $st->execute([$uid]);
            json_out(['devices' => array_map(fn($r) => ['id' => $r['id'], 'name' => $r['name'], 'ago' => (int)$r['ago'], 'state' => json_decode((string)$r['state'], true)], $st->fetchAll())]);

        case 'remote_cmd':
            need_post($method);
            session_write_close();
            $dev = remote_device_id((string)($input['device'] ?? ''));
            $st = db()->prepare('SELECT 1 FROM ' . t('remote_devices') . ' WHERE id = ? AND user_id = ?');
            $st->execute([$dev, $uid]);
            if (!$st->fetchColumn()) {
                json_out(['error' => 'Prehrávač nie je pripojený.'], 404);
            }
            $c = (string)($input['cmd'] ?? '');
            if (!in_array($c, REMOTE_CMDS, true)) {
                json_out(['error' => 'Neznámy príkaz.'], 422);
            }
            $arg = $input['arg'] ?? null;
            if (is_array($arg)) {
                $arg = array_slice(array_map('intval', $arg), 0, 2000);
            } elseif ($arg !== null) {
                $arg = is_numeric($arg) ? +$arg : mb_substr((string)$arg, 0, 40);
            }
            db()->prepare('INSERT INTO ' . t('remote_cmds') . ' (device_id, cmd, created_at) VALUES (?, ?, NOW())')->execute([$dev, json_encode(['cmd' => $c, 'arg' => $arg, 'at' => time()])]);
            db()->prepare('DELETE FROM ' . t('remote_cmds') . ' WHERE created_at < NOW() - INTERVAL 2 MINUTE')->execute();
            json_out(['ok' => true]);

        // ----- účet -----
        case 'change_password':
            need_post($method);
            $st = db()->prepare('SELECT password_hash FROM ' . t('users') . ' WHERE id = ?');
            $st->execute([$uid]);
            if (too_many_attempts($user['username'])) {
                json_out(['error' => 'Príliš veľa pokusov, skúste o 15 minút.'], 429);
            }
            if (!password_verify((string)($input['current'] ?? ''), (string)$st->fetchColumn())) {
                log_attempt($user['username'], false);
                json_out(['error' => 'Aktuálne heslo nie je správne.'], 422);
            }
            $new = (string)($input['new'] ?? '');
            if (mb_strlen($new) < 8) {
                json_out(['error' => 'Nové heslo musí mať aspoň 8 znakov.'], 422);
            }
            db()->prepare('UPDATE ' . t('users') . ' SET password_hash = ? WHERE id = ?')->execute([password_hash($new, PASSWORD_DEFAULT), $uid]);
            session_regenerate_id(true);
            sess_set('auth_at', time());
            // po zmene hesla odhlásime ostatné zariadenia (ak heslo niekto poznal, prestane mať prístup)
            $others = sessions_revoke_user($uid, current_session_id());
            json_out(['ok' => true, 'revoked' => $others]);

        case 'email_save':
            // e-mail pre obnovu hesla – zmena vyžaduje heslo
            need_post($method);
            if (!reauth_with_password($uid, (string)($input['password'] ?? ''))) {
                json_out(['error' => too_many_attempts($user['username']) ? 'Príliš veľa pokusov, skúste o 15 minút.' : 'Nesprávne heslo.'], 422);
            }
            $em = mb_substr(trim((string)($input['email'] ?? '')), 0, 190);
            if ($em !== '' && !filter_var($em, FILTER_VALIDATE_EMAIL)) {
                json_out(['error' => 'Neplatný e-mail.'], 422);
            }
            $st = db()->prepare('SELECT COUNT(*) FROM ' . t('users') . ' WHERE email = ? AND id <> ?');
            $st->execute([$em, $uid]);
            if ($em !== '' && (int)$st->fetchColumn() > 0) {
                json_out(['error' => 'Tento e-mail už používa iný účet.'], 422);
            }
            require_once __DIR__ . '/inc/secmail.php';
            $msg = user_email_set($uid, $em);
            $u2 = user_row($uid);
            json_out(['ok' => true, 'email' => $em, 'verified' => (bool)$u2['email_verified'], 'message' => $msg]);

        case 'email_verify_send':
            need_post($method);
            require_once __DIR__ . '/inc/secmail.php';
            if (!mail_enabled()) {
                json_out(['error' => 'Odosielanie e-mailov nie je zapnuté – požiadajte správcu.'], 422);
            }
            json_out(['ok' => email_verify_send($uid)]);

        case 'security_prefs':
            need_post($method);
            set_setting('notify_device_' . $uid, !empty($input['notify_device']) ? '1' : '0');
            json_out(['ok' => true]);

        case 'reauth':
            need_post($method);
            if (!reauth_with_password($uid, (string)($input['password'] ?? ''))) {
                json_out(['error' => too_many_attempts($user['username']) ? 'Príliš veľa pokusov, skúste o 15 minút.' : 'Nesprávne heslo.'], 422);
            }
            json_out(['ok' => true]);

        // ----- aktívne prihlásenia (zariadenia) -----
        case 'sessions':
            $st = db()->prepare('SELECT id, created_at, last_seen, ip, user_agent FROM ' . t('user_sessions') . ' WHERE user_id = ? ORDER BY last_seen DESC');
            $st->execute([$uid]);
            $cur = current_session_id();
            session_write_close();
            $rows = array_map(fn($r) => $r + ['current' => hash_equals($r['id'], $cur)], $st->fetchAll());
            json_out(['sessions' => $rows, 'idleDays' => round(session_idle_seconds() / 86400, 1)]);

        case 'session_revoke':
            need_post($method);
            $sid = (string)($input['id'] ?? '');
            if ($sid === 'others') {
                json_out(['revoked' => sessions_revoke_user($uid, current_session_id())]);
            }
            $st = db()->prepare('DELETE FROM ' . t('user_sessions') . ' WHERE id = ? AND user_id = ?');
            $st->execute([$sid, $uid]);
            json_out(['revoked' => $st->rowCount(), 'self' => hash_equals($sid, current_session_id())]);

        case 'wa_register_options':
            need_post($method);
            need_reauth();
            $wa = WebAuthn::fromRequest();
            $challenge = WebAuthn::challenge();
            sess_set('wa_reg_challenge', [b64u_enc($challenge), time()]);
            sess_del('offer_passkey');
            $st = db()->prepare('SELECT credential_id FROM ' . t('webauthn') . ' WHERE user_id = ?');
            $st->execute([$uid]);
            $exclude = array_map(fn($r) => ['type' => 'public-key', 'id' => $r['credential_id']], $st->fetchAll());
            json_out(['publicKey' => [
                'challenge' => b64u_enc($challenge),
                'rp' => ['name' => player_config()['app_name'], 'id' => $wa->rpId()],
                'user' => ['id' => b64u_enc('player-user-' . $uid), 'name' => $user['username'], 'displayName' => $user['username']],
                'pubKeyCredParams' => [['type' => 'public-key', 'alg' => -7], ['type' => 'public-key', 'alg' => -257]],
                'timeout' => 60000,
                'attestation' => 'none',
                'authenticatorSelection' => ['residentKey' => 'preferred', 'requireResidentKey' => false, 'userVerification' => 'required'],
                'excludeCredentials' => $exclude,
            ]]);

        case 'wa_register_verify':
            need_post($method);
            [$chal, $ts] = sess_get('wa_reg_challenge', [null, 0]);
            sess_del('wa_reg_challenge');
            if (!$chal || time() - $ts > 120) {
                json_out(['error' => 'Výzva vypršala, skúste znova.'], 400);
            }
            $wa = WebAuthn::fromRequest();
            try {
                $res = $wa->verifyRegistration(
                    b64u_dec((string)$input['clientDataJSON']),
                    b64u_dec((string)$input['attestationObject']),
                    b64u_dec($chal)
                );
            } catch (Throwable $ex) {
                json_out(['error' => 'Registrácia kľúča zlyhala: ' . $ex->getMessage()], 400);
            }
            $wa->pin();
            $name = in_str($input, 'name', 100) ?: 'Zariadenie ' . date('d.m.Y');
            db()->prepare('INSERT INTO ' . t('webauthn') . ' (user_id, credential_id, public_key, sign_count, name, created_at) VALUES (?, ?, ?, ?, ?, NOW())')
                ->execute([$uid, $res['credential_id'], $res['public_key'], $res['sign_count'], $name]);
            json_out(['ok' => true]);

        case 'wa_list':
            session_write_close();
            $st = db()->prepare('SELECT id, name, created_at, last_used FROM ' . t('webauthn') . ' WHERE user_id = ? ORDER BY created_at DESC');
            $st->execute([$uid]);
            json_out(['keys' => $st->fetchAll()]);

        case 'wa_delete':
            need_post($method);
            need_reauth();
            db()->prepare('DELETE FROM ' . t('webauthn') . ' WHERE id = ? AND user_id = ?')->execute([(int)($input['id'] ?? 0), $uid]);
            json_out(['ok' => true]);
    }

    json_out(['error' => 'Neznáma akcia'], 404);
} catch (HttpError $ex) {
    json_out(['error' => $ex->getMessage()], $ex->getCode() ?: 400);
} catch (Throwable $ex) {
    error_log('[player] ' . $ex);
    json_out(['error' => 'Chyba servera. Podrobnosti sú v error logu.'], 500);
}
