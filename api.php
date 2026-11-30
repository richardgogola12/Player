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
        login_user((int)$cred['user_id']);
        json_out(['ok' => true, 'redirect' => base_path()]);
    }

    // ---------- Odtiaľto len pre prihlásených ----------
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

        case 'lyrics_get':
            session_write_close();
            $id = (int)($_GET['id'] ?? 0);
            own_track($uid, $id);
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
            own_track($uid, $id);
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
            json_out(['playlists' => $lists]);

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
            json_out(['ok' => true]);

        case 'playlist_add':
            need_post($method);
            $pid = own_playlist($uid, (int)($input['id'] ?? 0));
            $added = playlist_add($uid, $pid, array_map('intval', (array)($input['track_ids'] ?? [])));
            json_out(['added' => $added]);

        case 'playlist_set':
            // Uloží celé poradie skladieb (preusporiadanie / odstránenie).
            need_post($method);
            $pid = own_playlist($uid, (int)($input['id'] ?? 0));
            $ids = array_values(array_filter(array_map('intval', (array)($input['track_ids'] ?? []))));
            $pdo = db();
            $pdo->beginTransaction();
            $pdo->prepare('DELETE FROM ' . t('playlist_tracks') . ' WHERE playlist_id = ?')->execute([$pid]);
            playlist_add($uid, $pid, $ids);
            $pdo->commit();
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
