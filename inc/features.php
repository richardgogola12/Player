<?php
/**
 * Podcasty (RSS), texty piesní z internetu (LRCLIB), párty odkaz pre hostí a bezpečné sťahovanie z internetu.
 */
declare(strict_types=1);

// ---------------------------------------------------------------- bezpečné sťahovanie

/**
 * Stiahne adresu z internetu: len verejné adresy (nie vnútorná sieť servera), presmerovania sa overujú
 * jednotlivo, veľkosť je obmedzená. Vráti [status, telo, content-type, konečná adresa].
 */
function safe_fetch(string $url, int $maxBytes = 5_000_000, int $timeout = 15, array $headers = []): array
{
    if (!function_exists('curl_init')) {
        throw new HttpError('Na serveri chýba rozšírenie PHP curl.', 501);
    }
    for ($hop = 0; $hop < 6; $hop++) {
        [, $host, $ip, $port] = radio_check_url($url);
        $status = 0;
        $loc = '';
        $ctype = '';
        $body = '';
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RESOLVE => ["$host:$port:" . (str_contains($ip, ':') ? "[$ip]" : $ip)],
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
            CURLOPT_CONNECTTIMEOUT => 8,
            CURLOPT_TIMEOUT => $timeout,
            CURLOPT_ENCODING => '',
            CURLOPT_USERAGENT => 'Player/' . PLAYER_VERSION . ' (podcast reader)',
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_HEADERFUNCTION => function ($ch, $line) use (&$status, &$loc, &$ctype) {
                if (preg_match('#^HTTP/\S+\s+(\d{3})#i', $line, $m)) {
                    $status = (int)$m[1];
                    $loc = '';
                } elseif (preg_match('/^Location:\s*(\S+)/i', $line, $m)) {
                    $loc = trim($m[1]);
                } elseif (preg_match('/^Content-Type:\s*([^;\r\n]+)/i', $line, $m)) {
                    $ctype = strtolower(trim($m[1]));
                }
                return strlen($line);
            },
            CURLOPT_WRITEFUNCTION => function ($ch, $data) use (&$body, $maxBytes) {
                $body .= $data;
                return strlen($body) > $maxBytes ? 0 : strlen($data);
            },
        ]);
        curl_exec($ch);
        $err = curl_errno($ch);
        curl_close($ch);
        if ($status >= 300 && $status < 400 && $loc !== '') {
            $url = abs_url($url, $loc);
            continue;
        }
        if ($err && $status === 0) {
            throw new HttpError('Server sa nepodarilo kontaktovať.', 502);
        }
        if (strlen($body) > $maxBytes) {
            throw new HttpError('Odpoveď je príliš veľká.', 502);
        }
        return [$status, $body, $ctype, $url];
    }
    throw new HttpError('Príliš veľa presmerovaní.', 502);
}

/** Relatívna adresa z presmerovania → absolútna. */
function abs_url(string $base, string $loc): string
{
    if (preg_match('#^https?://#i', $loc)) {
        return $loc;
    }
    $p = parse_url($base);
    $root = ($p['scheme'] ?? 'https') . '://' . ($p['host'] ?? '') . (isset($p['port']) ? ':' . $p['port'] : '');
    if (str_starts_with($loc, '//')) {
        return ($p['scheme'] ?? 'https') . ':' . $loc;
    }
    if (str_starts_with($loc, '/')) {
        return $root . $loc;
    }
    $dir = preg_replace('#/[^/]*$#', '/', $p['path'] ?? '/');
    return $root . $dir . $loc;
}

/** Text z cudzieho zdroja: bez HTML, správne kódovanie, skrátený. */
function clean_text(?string $s, int $max): string
{
    $s = (string)$s;
    if ($s !== '' && !mb_check_encoding($s, 'UTF-8')) {
        $s = mb_convert_encoding($s, 'UTF-8', 'Windows-1250');
    }
    $s = html_entity_decode(strip_tags(preg_replace('#<(br|/p|/li)\b[^>]*>#i', "\n", $s) ?? ''), ENT_QUOTES | ENT_HTML5, 'UTF-8');
    $s = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $s) ?? '';
    $s = preg_replace("/[ \t]+/", ' ', $s) ?? '';
    $s = preg_replace("/\n\s*\n+/", "\n\n", $s) ?? '';
    return trim(mb_substr(trim($s), 0, $max));
}

// ---------------------------------------------------------------- podcasty

function podcast_dir(): string
{
    $d = PLAYER_STORAGE . '/podcasts';
    if (!is_dir($d)) {
        @mkdir($d, 0775, true);
    }
    return $d;
}

/** Dĺžka epizódy z itunes:duration (sekundy alebo hh:mm:ss). */
function podcast_duration(string $v): int
{
    $v = trim($v);
    if ($v === '') {
        return 0;
    }
    if (ctype_digit($v)) {
        return (int)$v;
    }
    $parts = array_map('intval', explode(':', $v));
    $s = 0;
    foreach ($parts as $p) {
        $s = $s * 60 + $p;
    }
    return max(0, $s);
}

/** Rozparsuje RSS podcastu. */
function podcast_parse(string $xml): array
{
    libxml_use_internal_errors(true);
    $x = simplexml_load_string($xml, 'SimpleXMLElement', LIBXML_NONET | LIBXML_NOCDATA);
    if (!$x || !isset($x->channel)) {
        throw new HttpError('Na adrese nie je RSS kanál podcastu.', 422);
    }
    $ITN = 'http://www.itunes.com/dtds/podcast-1.0.dtd';
    $ch = $x->channel;
    $it = $ch->children($ITN);
    $img = '';
    if (isset($it->image)) {
        $img = (string)$it->image->attributes()['href'];
    }
    if ($img === '' && isset($ch->image->url)) {
        $img = (string)$ch->image->url;
    }
    $out = [
        'title' => clean_text((string)$ch->title, 255) ?: 'Podcast',
        'author' => clean_text((string)($it->author ?? ''), 255),
        'image' => preg_match('#^https?://#i', $img) ? mb_substr($img, 0, 500) : '',
        'description' => clean_text((string)($ch->description ?: ($it->summary ?? '')), 3000),
        'episodes' => [],
    ];
    foreach ($ch->item as $item) {
        $enc = $item->enclosure;
        if (!$enc) {
            continue;
        }
        $a = $enc->attributes();
        $url = trim((string)($a['url'] ?? ''));
        $type = strtolower(trim((string)($a['type'] ?? '')));
        if (!preg_match('#^https?://#i', $url) || ($type !== '' && !preg_match('#^(audio/|video/mp4|application/octet-stream)#', $type))) {
            continue;
        }
        $iit = $item->children($ITN);
        $guid = trim((string)$item->guid) ?: $url;
        $ts = strtotime((string)$item->pubDate);
        $out['episodes'][] = [
            'guid' => sha1($guid),
            'title' => clean_text((string)$item->title, 255) ?: 'Epizóda',
            'url' => mb_substr($url, 0, 1000),
            'mime' => mb_substr($type, 0, 60),
            'size' => max(0, (int)($a['length'] ?? 0)),
            'duration' => podcast_duration((string)($iit->duration ?? '')),
            'description' => clean_text((string)($item->description ?: ($iit->summary ?? '')), 2000),
            'pub_at' => $ts ? date('Y-m-d H:i:s', $ts) : null,
        ];
        if (count($out['episodes']) >= 500) {
            break;
        }
    }
    return $out;
}

function own_podcast(int $uid, int $pid): array
{
    $st = db()->prepare('SELECT * FROM ' . t('podcasts') . ' WHERE id = ? AND user_id = ?');
    $st->execute([$pid, $uid]);
    $r = $st->fetch();
    if (!$r) {
        throw new HttpError('Podcast neexistuje.', 404);
    }
    return $r;
}

/** Stiahne RSS a uloží nové epizódy. Vráti počet nových. */
function podcast_refresh(int $uid, int $pid, ?array $feed = null): int
{
    $pod = own_podcast($uid, $pid);
    if ($feed === null) {
        [$status, $body] = safe_fetch($pod['url'], 8_000_000, 20, ['Accept: application/rss+xml, application/xml, text/xml, */*']);
        if ($status !== 200) {
            throw new HttpError('RSS kanál vrátil chybu ' . $status . '.', 502);
        }
        $feed = podcast_parse($body);
    }
    db()->prepare('UPDATE ' . t('podcasts') . ' SET title = ?, author = ?, image = ?, description = ?, checked_at = NOW() WHERE id = ?')
        ->execute([$feed['title'], $feed['author'], $feed['image'], $feed['description'], $pid]);
    $ins = db()->prepare('INSERT IGNORE INTO ' . t('podcast_episodes') . ' (podcast_id, guid_hash, title, url, mime, size, duration, description, pub_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())');
    $n = 0;
    foreach ($feed['episodes'] as $e) {
        $ins->execute([$pid, $e['guid'], $e['title'], $e['url'], $e['mime'], $e['size'], $e['duration'], $e['description'], $e['pub_at']]);
        $n += $ins->rowCount();
    }
    // obrázok sa stiahne znova
    @unlink(podcast_dir() . "/$pid.img");
    return $n;
}

function podcast_row(array $r): array
{
    return [
        'id' => (int)$r['id'], 'url' => $r['url'], 'title' => $r['title'], 'author' => $r['author'], 'hasImage' => $r['image'] !== '',
        'description' => (string)$r['description'], 'checked' => $r['checked_at'],
        'count' => (int)($r['cnt'] ?? 0), 'unplayed' => (int)($r['unplayed'] ?? 0), 'latest' => $r['latest'] ?? null,
    ];
}

function podcast_list(int $uid): array
{
    $E = t('podcast_episodes');
    $st = db()->prepare('SELECT p.*, (SELECT COUNT(*) FROM ' . $E . ' e WHERE e.podcast_id = p.id) cnt,
        (SELECT COUNT(*) FROM ' . $E . ' e WHERE e.podcast_id = p.id AND e.done = 0 AND e.pos IS NULL) unplayed,
        (SELECT MAX(pub_at) FROM ' . $E . ' e WHERE e.podcast_id = p.id) latest
        FROM ' . t('podcasts') . ' p WHERE p.user_id = ? ORDER BY latest DESC, p.title');
    $st->execute([$uid]);
    return array_map('podcast_row', $st->fetchAll());
}

function episode_row(array $r): array
{
    return [
        'id' => (int)$r['id'], 'pid' => (int)$r['podcast_id'], 'title' => $r['title'], 'duration' => (int)$r['duration'], 'size' => (int)$r['size'],
        'description' => (string)$r['description'], 'pub' => $r['pub_at'], 'pos' => $r['pos'] === null ? null : (int)$r['pos'], 'done' => (bool)$r['done'],
    ];
}

function own_episode(int $uid, int $eid): array
{
    $st = db()->prepare('SELECT e.*, p.title AS pod_title FROM ' . t('podcast_episodes') . ' e JOIN ' . t('podcasts') . ' p ON p.id = e.podcast_id WHERE e.id = ? AND p.user_id = ?');
    $st->execute([$eid, $uid]);
    $r = $st->fetch();
    if (!$r) {
        throw new HttpError('Epizóda neexistuje.', 404);
    }
    return $r;
}

/** Vyhľadanie podcastov v katalógu Apple Podcasts (verejné API, len názvy a adresy RSS). */
function podcast_search(string $q): array
{
    $ch = curl_init('https://itunes.apple.com/search?' . http_build_query(['media' => 'podcast', 'limit' => 25, 'term' => $q]));
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 10, CURLOPT_USERAGENT => 'Player/' . PLAYER_VERSION, CURLOPT_FOLLOWLOCATION => false]);
    $body = curl_exec($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    $j = $code === 200 ? json_decode((string)$body, true) : null;
    if (!is_array($j)) {
        throw new HttpError('Katalóg podcastov je teraz nedostupný – adresu RSS môžete zadať ručne.', 502);
    }
    $out = [];
    foreach ((array)($j['results'] ?? []) as $r) {
        if (!is_array($r) || empty($r['feedUrl'])) {
            continue;
        }
        $out[] = ['title' => clean_text((string)($r['collectionName'] ?? ''), 200), 'author' => clean_text((string)($r['artistName'] ?? ''), 200),
            'url' => (string)$r['feedUrl'], 'genre' => clean_text((string)($r['primaryGenreName'] ?? ''), 60), 'count' => (int)($r['trackCount'] ?? 0)];
    }
    return $out;
}

// ---------------------------------------------------------------- texty piesní z internetu (LRCLIB)

function lyrics_api_base(): string
{
    $b = (string)setting('lyrics_api', '');
    return preg_match('#^https?://[\w.:-]+$#', $b) ? $b : 'https://lrclib.net';
}

/** Nájde texty (aj synchronizované .lrc) v otvorenej databáze LRCLIB. */
function lyrics_find(string $artist, string $title, string $album, int $duration): array
{
    if (!function_exists('curl_init')) {
        throw new HttpError('Na serveri chýba rozšírenie PHP curl.', 501);
    }
    $get = function (array $q) {
        $ch = curl_init(lyrics_api_base() . '/api/search?' . http_build_query($q));
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 10, CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_USERAGENT => 'Player/' . PLAYER_VERSION . ' (https://github.com/richardgogola12/Player)']);
        $body = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        if ($code !== 200) {
            throw new HttpError('Databáza textov je teraz nedostupná.', 502);
        }
        $j = json_decode((string)$body, true);
        return is_array($j) ? $j : [];
    };
    $title = trim(preg_replace('/\s*[\[(].*?(remaster|live|edit|version|verzia|bonus|feat).*?[\])]/i', '', $title) ?? $title);
    $res = $get(array_filter(['track_name' => $title, 'artist_name' => $artist]));
    if (!$res) {
        $res = $get(['q' => trim("$artist $title")]);
    }
    $out = [];
    foreach ($res as $r) {
        if (!is_array($r) || (empty($r['plainLyrics']) && empty($r['syncedLyrics']))) {
            continue;
        }
        $d = (int)round((float)($r['duration'] ?? 0));
        $out[] = [
            'id' => (int)($r['id'] ?? 0), 'title' => clean_text((string)($r['trackName'] ?? ''), 200), 'artist' => clean_text((string)($r['artistName'] ?? ''), 200),
            'album' => clean_text((string)($r['albumName'] ?? ''), 200), 'duration' => $d,
            'synced' => mb_substr((string)($r['syncedLyrics'] ?? ''), 0, 100000), 'plain' => mb_substr((string)($r['plainLyrics'] ?? ''), 0, 100000),
            'score' => (!empty($r['syncedLyrics']) ? 3 : 0) - ($duration && $d ? min(10, abs($d - $duration) / 3) : 2)
                + ($album !== '' && mb_strtolower((string)($r['albumName'] ?? '')) === mb_strtolower($album) ? 2 : 0),
        ];
    }
    usort($out, fn($a, $b) => $b['score'] <=> $a['score']);
    return array_slice($out, 0, 8);
}

// ---------------------------------------------------------------- párty – hostia navrhujú skladby

function party_active(int $uid): ?array
{
    $st = db()->prepare('SELECT * FROM ' . t('parties') . ' WHERE user_id = ? AND closed_at IS NULL AND expires_at > NOW() ORDER BY id DESC LIMIT 1');
    $st->execute([$uid]);
    return $st->fetch() ?: null;
}

function party_by_token(string $token): ?array
{
    if (!preg_match('/^[a-f0-9]{32}$/', $token)) {
        return null;
    }
    $st = db()->prepare('SELECT p.*, u.username FROM ' . t('parties') . ' p JOIN ' . t('users') . ' u ON u.id = p.user_id WHERE p.token = ? AND p.closed_at IS NULL AND p.expires_at > NOW()');
    $st->execute([$token]);
    return $st->fetch() ?: null;
}

function party_public_url(string $token): string
{
    $origin = webauthn_pinned_origin() ?? WebAuthn::requestOrigin();
    return $origin . base_path() . 'party.php?t=' . $token;
}

function party_row(?array $p): ?array
{
    if (!$p) {
        return null;
    }
    return ['id' => (int)$p['id'], 'name' => $p['name'], 'url' => party_public_url($p['token']), 'playlist' => $p['playlist_id'] ? (int)$p['playlist_id'] : null,
        'auto' => (bool)$p['auto_ok'], 'expires' => $p['expires_at']];
}

/** Skladby, z ktorých môžu hostia vyberať (celá knižnica alebo jeden playlist). */
function party_tracks_sql(array $p): array
{
    if ($p['playlist_id']) {
        return ['SELECT t.id, t.title, t.artist, t.album, t.duration FROM ' . t('playlist_tracks') . ' pt JOIN ' . t('tracks') . ' t ON t.id = pt.track_id WHERE pt.playlist_id = ? AND t.user_id = ?', [(int)$p['playlist_id'], (int)$p['user_id']]];
    }
    return ['SELECT t.id, t.title, t.artist, t.album, t.duration FROM ' . t('tracks') . ' t WHERE t.user_id = ?', [(int)$p['user_id']]];
}

function party_requests(int $partyId, ?int $status = 0): array
{
    $st = db()->prepare('SELECT r.id, r.track_id, r.guest, r.status, r.created_at, t.title, t.artist FROM ' . t('party_requests') . ' r JOIN ' . t('tracks') . ' t ON t.id = r.track_id
        WHERE r.party_id = ?' . ($status === null ? '' : ' AND r.status = ' . (int)$status) . ' ORDER BY r.id LIMIT 200');
    $st->execute([$partyId]);
    return array_map(fn($r) => ['id' => (int)$r['id'], 'track' => (int)$r['track_id'], 'guest' => $r['guest'], 'status' => (int)$r['status'], 'at' => $r['created_at'],
        'title' => $r['title'], 'artist' => $r['artist']], $st->fetchAll());
}
