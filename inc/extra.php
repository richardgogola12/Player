<?php
/**
 * Spoločné playlisty, prístup k cudzím skladbám, ročný prehľad, zlúčenie duplicít,
 * internetové rádiá a diaľkové ovládanie.
 */
declare(strict_types=1);

// ---------------------------------------------------------------- spoločné playlisty

/** Smie používateľ prehrať skladbu? Vlastná, alebo je v playliste, ktorý vlastní alebo je mu zdieľaný. */
function track_access(int $uid, int $tid): ?array
{
    $st = db()->prepare('SELECT * FROM ' . t('tracks') . ' WHERE id = ?');
    $st->execute([$tid]);
    $tr = $st->fetch();
    if (!$tr) {
        return null;
    }
    if ((int)$tr['user_id'] === $uid) {
        return $tr;
    }
    $st = db()->prepare('SELECT 1 FROM ' . t('playlist_tracks') . ' pt JOIN ' . t('playlists') . ' p ON p.id = pt.playlist_id
        LEFT JOIN ' . t('playlist_members') . ' m ON m.playlist_id = p.id AND m.user_id = ?
        WHERE pt.track_id = ? AND (p.user_id = ? OR m.user_id IS NOT NULL) LIMIT 1');
    $st->execute([$uid, $tid, $uid]);
    return $st->fetchColumn() ? $tr : null;
}

/** Playlist, ktorý smie používateľ upravovať (vlastný alebo zdieľaný s právom úprav). */
function edit_playlist(int $uid, int $pid): int
{
    $st = db()->prepare('SELECT p.user_id, m.can_edit FROM ' . t('playlists') . ' p LEFT JOIN ' . t('playlist_members') . ' m ON m.playlist_id = p.id AND m.user_id = ? WHERE p.id = ?');
    $st->execute([$uid, $pid]);
    $r = $st->fetch();
    if (!$r || ((int)$r['user_id'] !== $uid && !(int)$r['can_edit'])) {
        throw new HttpError($r && $r['can_edit'] !== null ? 'Tento zdieľaný playlist môžete len počúvať.' : 'Playlist neexistuje.', $r ? 403 : 404);
    }
    return $pid;
}

/** Playlisty zdieľané s používateľom + ich členovia + cudzie skladby v nich. */
function shared_playlists_data(int $uid): array
{
    $P = t('playlists');
    $M = t('playlist_members');
    $st = db()->prepare("SELECT p.id, p.name, p.updated_at, u.username owner, m.can_edit FROM $M m JOIN $P p ON p.id = m.playlist_id JOIN " . t('users') . " u ON u.id = p.user_id WHERE m.user_id = ? ORDER BY p.name");
    $st->execute([$uid]);
    $shared = $st->fetchAll();
    $ids = array_map(fn($r) => (int)$r['id'], $shared);
    $tracksOf = [];
    if ($ids) {
        $in = implode(',', $ids);
        foreach (db()->query('SELECT playlist_id, track_id FROM ' . t('playlist_tracks') . " WHERE playlist_id IN ($in) ORDER BY playlist_id, position, id") as $r) {
            $tracksOf[(int)$r['playlist_id']][] = (int)$r['track_id'];
        }
    }
    foreach ($shared as &$s) {
        $s = ['id' => (int)$s['id'], 'name' => $s['name'], 'updated_at' => $s['updated_at'], 'owner' => $s['owner'], 'canEdit' => (bool)$s['can_edit'],
            'tracks' => $tracksOf[(int)$s['id']] ?? [], 'shared' => true];
        $s['count'] = count($s['tracks']);
    }
    unset($s);
    // členovia mojich playlistov
    $st = db()->prepare("SELECT m.playlist_id, u.id, u.username, m.can_edit FROM $M m JOIN $P p ON p.id = m.playlist_id JOIN " . t('users') . ' u ON u.id = m.user_id WHERE p.user_id = ? ORDER BY u.username');
    $st->execute([$uid]);
    $members = [];
    foreach ($st->fetchAll() as $r) {
        $members[(int)$r['playlist_id']][] = ['id' => (int)$r['id'], 'username' => $r['username'], 'canEdit' => (bool)$r['can_edit']];
    }
    // cudzie skladby v playlistoch, ku ktorým mám prístup
    $st = db()->prepare('SELECT DISTINCT t.*, u.username AS owner_name, 0 AS fav, 0 AS has_note, ' . TRACK_META_COLS . ' FROM ' . t('playlist_tracks') . " pt
        JOIN $P p ON p.id = pt.playlist_id
        LEFT JOIN $M mm ON mm.playlist_id = p.id AND mm.user_id = ?
        JOIN " . t('tracks') . ' t ON t.id = pt.track_id
        JOIN ' . t('users') . ' u ON u.id = t.user_id
        LEFT JOIN ' . t('track_meta') . ' m ON m.track_id = t.id
        LEFT JOIN ' . t('track_trim') . ' tt ON tt.track_id = t.id
        LEFT JOIN ' . t('track_ext') . ' x ON x.track_id = t.id
        WHERE (p.user_id = ? OR mm.user_id IS NOT NULL) AND t.user_id <> ?');
    $st->execute([$uid, $uid, $uid]);
    // hodnotenie, pozícia audioknihy a záložky vlastníka sú osobné – ostanú len kapitoly
    $foreign = array_map(fn($r) => ['rating' => 0, 'book' => false, 'pos' => null, 'marks' => array_values(array_filter(track_row($r)['marks'] ?? [], fn($m) => !empty($m['c'])))]
        + track_row($r) + ['owner' => $r['owner_name'], 'foreign' => true], $st->fetchAll());
    return ['shared' => $shared, 'members' => $members ?: new stdClass(), 'sharedTracks' => $foreign];
}

// ---------------------------------------------------------------- ročný prehľad

function year_recap(int $uid, int $year): array
{
    $H = t('history') . ' h JOIN ' . t('tracks') . ' t ON t.id = h.track_id';
    $w = 'h.user_id = ? AND h.played_at >= ? AND h.played_at < ?';
    $args = [$uid, "$year-01-01 00:00:00", ($year + 1) . '-01-01 00:00:00'];
    $q = function (string $sql) use ($args) {
        $st = db()->prepare($sql);
        $st->execute($args);
        return $st->fetchAll();
    };
    $tot = $q("SELECT COUNT(*) plays, COALESCE(SUM(t.duration), 0) secs, COUNT(DISTINCT h.track_id) tracks, COUNT(DISTINCT NULLIF(t.artist, '')) artists, COUNT(DISTINCT DATE(h.played_at)) days FROM $H WHERE $w")[0];
    $months = array_fill(1, 12, ['c' => 0, 's' => 0.0]);
    foreach ($q("SELECT MONTH(h.played_at) m, COUNT(*) c, COALESCE(SUM(t.duration), 0) s FROM $H WHERE $w GROUP BY MONTH(h.played_at)") as $r) {
        $months[(int)$r['m']] = ['c' => (int)$r['c'], 's' => (float)$r['s']];
    }
    $top = fn(string $col, int $n = 10) => array_map(fn($r) => ['k' => $r['k'], 'c' => (int)$r['c'], 's' => (float)$r['s'], 'id' => (int)$r['any_id']],
        $q("SELECT $col k, COUNT(*) c, COALESCE(SUM(t.duration), 0) s, MIN(t.id) any_id FROM $H WHERE $w AND $col IS NOT NULL AND $col <> '' GROUP BY $col ORDER BY c DESC, s DESC LIMIT $n"));
    $dates = array_column($q("SELECT DISTINCT DATE(h.played_at) d FROM $H WHERE $w ORDER BY d"), 'd');
    $streak = 0;
    $best = 0;
    $prev = null;
    foreach ($dates as $d) {
        $streak = $prev && (strtotime($d) - strtotime($prev)) === 86400 ? $streak + 1 : 1;
        $best = max($best, $streak);
        $prev = $d;
    }
    $busy = $q("SELECT DATE(h.played_at) d, COUNT(*) c, COALESCE(SUM(t.duration), 0) s FROM $H WHERE $w GROUP BY DATE(h.played_at) ORDER BY s DESC LIMIT 1")[0] ?? null;
    $hours = $q("SELECT HOUR(h.played_at) hr, COUNT(*) c FROM $H WHERE $w GROUP BY HOUR(h.played_at) ORDER BY c DESC LIMIT 1")[0] ?? null;
    $first = $q("SELECT h.played_at, t.id, t.title, t.artist FROM $H WHERE $w ORDER BY h.played_at LIMIT 1")[0] ?? null;
    $st = db()->prepare('SELECT COUNT(*) FROM ' . t('tracks') . ' WHERE user_id = ? AND created_at >= ? AND created_at < ?');
    $st->execute($args);
    $added = (int)$st->fetchColumn();
    $st = db()->prepare('SELECT DISTINCT YEAR(played_at) y FROM ' . t('history') . ' WHERE user_id = ? ORDER BY y DESC');
    $st->execute([$uid]);
    return [
        'year' => $year, 'years' => array_map('intval', $st->fetchAll(PDO::FETCH_COLUMN)),
        'totals' => ['plays' => (int)$tot['plays'], 'secs' => (float)$tot['secs'], 'tracks' => (int)$tot['tracks'], 'artists' => (int)$tot['artists'], 'days' => (int)$tot['days'], 'added' => $added, 'streak' => $best],
        'months' => array_values($months),
        'topTracks' => $top('h.track_id', 10), 'topArtists' => $top('t.artist', 10), 'topAlbums' => $top("CONCAT(t.album, ' · ', t.artist)", 6), 'topGenres' => $top('t.genre', 6),
        'busiestDay' => $busy ? ['d' => $busy['d'], 'c' => (int)$busy['c'], 's' => (float)$busy['s']] : null,
        'topHour' => $hours ? (int)$hours['hr'] : null,
        'first' => $first ? ['at' => $first['played_at'], 'id' => (int)$first['id'], 'title' => $first['title'], 'artist' => $first['artist']] : null,
    ];
}

// ---------------------------------------------------------------- zlúčenie duplicít

/**
 * Zlúči duplicitné skladby do $keep: playlisty, obľúbené, história, počty prehratí, poznámky, text, hodnotenie.
 * Ostatné skladby (aj súbory) zmaže. Vráti počet zmazaných.
 */
function tracks_merge(int $uid, int $keep, array $remove): int
{
    $k = own_track($uid, $keep);
    $remove = array_values(array_unique(array_filter(array_map('intval', $remove), fn($x) => $x > 0 && $x !== $keep)));
    $n = 0;
    $pdo = db();
    foreach ($remove as $rid) {
        own_track($uid, $rid);
        $pdo->beginTransaction();
        try {
            // playlisty: nahradiť odkaz (ak tam už „keep“ nie je)
            $pdo->prepare('UPDATE ' . t('playlist_tracks') . ' pt SET pt.track_id = ? WHERE pt.track_id = ? AND NOT EXISTS (SELECT 1 FROM (SELECT playlist_id FROM ' . t('playlist_tracks') . ' WHERE track_id = ?) x WHERE x.playlist_id = pt.playlist_id)')
                ->execute([$keep, $rid, $keep]);
            $pdo->prepare('INSERT IGNORE INTO ' . t('favorites') . ' (user_id, track_id, created_at) SELECT user_id, ?, created_at FROM ' . t('favorites') . ' WHERE track_id = ?')->execute([$keep, $rid]);
            $pdo->prepare('UPDATE ' . t('history') . ' SET track_id = ? WHERE track_id = ?')->execute([$keep, $rid]);
            $pdo->prepare('UPDATE ' . t('tracks') . ' k JOIN ' . t('tracks') . ' r ON r.id = ? SET k.play_count = k.play_count + r.play_count, k.last_played = GREATEST(COALESCE(k.last_played, r.last_played), COALESCE(r.last_played, k.last_played)) WHERE k.id = ?')->execute([$rid, $keep]);
            // poznámka: ak „keep“ nemá, prevezme; inak sa pripojí
            $st = $pdo->prepare('SELECT track_id, content FROM ' . t('notes') . ' WHERE track_id IN (?, ?)');
            $st->execute([$keep, $rid]);
            $notes = array_column($st->fetchAll(), 'content', 'track_id');
            if (!empty($notes[$rid])) {
                $html = empty($notes[$keep]) ? $notes[$rid] : $notes[$keep] . '<hr>' . $notes[$rid];
                $pdo->prepare('INSERT INTO ' . t('notes') . ' (track_id, user_id, content, updated_at) VALUES (?, ?, ?, NOW()) ON DUPLICATE KEY UPDATE content = VALUES(content), updated_at = NOW()')->execute([$keep, $uid, $html]);
            }
            $pdo->prepare('INSERT INTO ' . t('track_meta') . ' (track_id, lyrics, updated_at) SELECT ?, lyrics, NOW() FROM ' . t('track_meta') . " r WHERE r.track_id = ? AND r.lyrics IS NOT NULL AND r.lyrics <> ''
                ON DUPLICATE KEY UPDATE lyrics = COALESCE(NULLIF(" . t('track_meta') . ".lyrics, ''), VALUES(lyrics))")->execute([$keep, $rid]);
            $pdo->prepare('INSERT INTO ' . t('track_ext') . ' (track_id, rating, updated_at) SELECT ?, rating, NOW() FROM ' . t('track_ext') . ' r WHERE r.track_id = ? AND r.rating IS NOT NULL
                ON DUPLICATE KEY UPDATE rating = GREATEST(COALESCE(' . t('track_ext') . '.rating, 0), VALUES(rating))')->execute([$keep, $rid]);
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }
        if (delete_track($rid, $uid)) {
            $n++;
        }
    }
    return $n;
}

// ---------------------------------------------------------------- internetové rádiá

/**
 * Overí adresu streamu: len http/https, štandardné alebo vysoké porty, a host, ktorý nesmeruje do
 * vnútornej siete servera (ochrana proti SSRF). Vráti [url, host, ip, port] alebo vyhodí chybu.
 */
function radio_check_url(string $url): array
{
    $p = parse_url(trim($url));
    if (!$p || !in_array(strtolower($p['scheme'] ?? ''), ['http', 'https'], true) || empty($p['host']) || isset($p['user']) || isset($p['pass'])) {
        throw new HttpError('Zadajte adresu streamu začínajúcu http:// alebo https://', 422);
    }
    $host = strtolower($p['host']);
    $port = (int)($p['port'] ?? (strtolower($p['scheme']) === 'https' ? 443 : 80));
    if ($port < 1 || ($port < 1024 && !in_array($port, [80, 443], true))) {
        throw new HttpError('Nepovolený port streamu.', 422);
    }
    $ips = filter_var(trim($host, '[]'), FILTER_VALIDATE_IP) ? [trim($host, '[]')] : array_merge(
        array_column(@dns_get_record($host, DNS_A) ?: [], 'ip'),
        array_column(@dns_get_record($host, DNS_AAAA) ?: [], 'ipv6')
    );
    if (!$ips) {
        $ip4 = gethostbyname($host);
        if ($ip4 !== $host) {
            $ips = [$ip4];
        }
    }
    if (!$ips) {
        throw new HttpError('Server rádia sa nenašiel (DNS).', 422);
    }
    foreach ($ips as $ip) {
        if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) {
            throw new HttpError('Adresa smeruje do vnútornej siete – nepovolené.', 422);
        }
    }
    return [trim($url), $host, $ips[0], $port];
}

/** Ak je adresa playlist (.pls / .m3u), vráti prvú adresu streamu z neho. */
function radio_resolve(string $url): string
{
    if (!preg_match('/\.(pls|m3u8?)(\?|$)/i', parse_url($url, PHP_URL_PATH) . '?' . (parse_url($url, PHP_URL_QUERY) ?? '')) || preg_match('/\.m3u8(\?|$)/i', $url)) {
        return $url;
    }
    [, $host, $ip, $port] = radio_check_url($url);
    $ch = curl_init($url);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 8, CURLOPT_FOLLOWLOCATION => false, CURLOPT_RESOLVE => ["$host:$port:$ip"],
        CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS, CURLOPT_USERAGENT => 'Player/1.0', CURLOPT_RANGE => '0-65535']);
    $body = (string)curl_exec($ch);
    curl_close($ch);
    if (preg_match('/^\s*File\d+\s*=\s*(https?:\/\/\S+)/mi', $body, $m) || preg_match('/^\s*(https?:\/\/\S+)/m', $body, $m)) {
        return trim($m[1]);
    }
    return $url;
}

function radio_name_is_url(string $name): bool
{
    return (bool)preg_match('#^(https?://|www\.)#i', trim($name));
}

/** Náhradný názov z adresy: icecast.stv.livebox.sk/slovensko_128.mp3 → „slovensko 128 (icecast.stv.livebox.sk)“. */
function radio_host_name(string $url): string
{
    $host = (string)parse_url($url, PHP_URL_HOST);
    $file = trim(preg_replace('/[_\-]+/', ' ', pathinfo((string)parse_url($url, PHP_URL_PATH), PATHINFO_FILENAME)));
    return mb_substr($file !== '' && !preg_match('/^(stream|live|listen|;)$/i', $file) ? "$file ($host)" : $host, 0, 120);
}

/** Prečíta hlavičky streamu (icy-name, icy-genre, icy-url) – stiahne len začiatok, max. 6 s. */
function radio_probe(string $url): array
{
    $out = ['name' => '', 'genre' => '', 'url' => ''];
    if (!function_exists('curl_init')) {
        return $out;
    }
    for ($hop = 0; $hop < 4; $hop++) {
        try {
            [, $host, $ip, $port] = radio_check_url($url);
        } catch (Throwable $e) {
            return $out;
        }
        $h = [];
        $status = 0;
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RESOLVE => ["$host:$port:" . (str_contains($ip, ':') ? "[$ip]" : $ip)],
            CURLOPT_FOLLOWLOCATION => false, CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
            CURLOPT_CONNECTTIMEOUT => 5, CURLOPT_TIMEOUT => 6, CURLOPT_USERAGENT => 'Player/' . PLAYER_VERSION,
            CURLOPT_HTTPHEADER => ['Icy-MetaData: 1'],
            CURLOPT_HEADERFUNCTION => function ($ch, $line) use (&$h, &$status) {
                if (preg_match('#^(HTTP/\S+|ICY)\s+(\d{3})#i', $line, $m)) {
                    $status = (int)$m[2];
                    $h = [];
                } elseif (preg_match('/^([\w-]+):\s*(.*)$/', trim($line), $m)) {
                    $h[strtolower($m[1])] = trim($m[2]);
                }
                return strlen($line);
            },
            CURLOPT_WRITEFUNCTION => fn() => 0, // hlavičky stačia
        ]);
        curl_exec($ch);
        curl_close($ch);
        if ($status >= 300 && $status < 400 && !empty($h['location'])) {
            $loc = $h['location'];
            $url = preg_match('#^https?://#i', $loc) ? $loc : (parse_url($url, PHP_URL_SCHEME) . '://' . parse_url($url, PHP_URL_HOST) . (parse_url($url, PHP_URL_PORT) ? ':' . parse_url($url, PHP_URL_PORT) : '') . '/' . ltrim($loc, '/'));
            continue;
        }
        break;
    }
    $fix = function (string $v): string {
        if ($v !== '' && !mb_check_encoding($v, 'UTF-8')) {
            $v = mb_convert_encoding($v, 'UTF-8', 'Windows-1250');
        }
        return trim(preg_replace('/\s+/', ' ', strip_tags($v)));
    };
    $name = $fix($h['icy-name'] ?? $h['ice-name'] ?? '');
    if ($name !== '' && !preg_match('/^(no name|unnamed|stream|icecast|shoutcast)/i', $name)) {
        $out['name'] = mb_substr($name, 0, 120);
    }
    $out['genre'] = mb_substr($fix($h['icy-genre'] ?? ''), 0, 80);
    $u = $h['icy-url'] ?? '';
    $out['url'] = preg_match('#^https?://#i', $u) ? mb_substr($u, 0, 300) : '';
    return $out;
}

function radio_row(array $r): array
{
    return ['id' => (int)$r['id'], 'name' => $r['name'], 'url' => $r['url'], 'genre' => $r['genre'], 'homepage' => $r['homepage']];
}

// ---------------------------------------------------------------- diaľkové ovládanie

const REMOTE_CMDS = ['play', 'pause', 'toggle', 'next', 'prev', 'seek', 'vol', 'playIdx', 'playIds', 'shuffle', 'repeat', 'mute', 'radio'];

function remote_device_id(string $id): string
{
    if (!preg_match('/^[a-f0-9]{16}$/', $id)) {
        throw new HttpError('Neplatné zariadenie.', 422);
    }
    return $id;
}
