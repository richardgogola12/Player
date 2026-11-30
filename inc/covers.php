<?php
/**
 * Vyhľadanie a stiahnutie obalov albumov z verejných katalógov (iTunes, MusicBrainz / Cover Art Archive).
 * Sťahuje sa len cez HTTPS a len z povolených domén, aby sa server nedal zneužiť na požiadavky inam.
 */
declare(strict_types=1);

const COVER_HOSTS = ['mzstatic.com', 'coverartarchive.org', 'archive.org', 'itunes.apple.com', 'musicbrainz.org'];
const COVER_UA = 'Player/' . PLAYER_VERSION . ' (+https://github.com/richardgogola12/Player)';

function cover_host_allowed(string $url): bool
{
    $p = parse_url($url);
    if (!$p || ($p['scheme'] ?? '') !== 'https' || empty($p['host']) || isset($p['user']) || isset($p['port'])) {
        return false;
    }
    $h = strtolower($p['host']);
    foreach (COVER_HOSTS as $ok) {
        if ($h === $ok || str_ends_with($h, '.' . $ok)) {
            return true;
        }
    }
    return false;
}

/** GET s ručným sledovaním presmerovaní (každý krok musí byť na povolenej doméne) a limitom veľkosti. */
function cover_http(string $url, int $maxBytes = 8_000_000): array
{
    if (!function_exists('curl_init')) {
        throw new HttpError('Na serveri chýba rozšírenie curl – vyhľadávanie obalov nie je dostupné.', 501);
    }
    for ($hop = 0; $hop < 5; $hop++) {
        if (!cover_host_allowed($url)) {
            throw new HttpError('Nepovolený zdroj obrázka.', 422);
        }
        $buf = '';
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_HTTPHEADER => ['User-Agent: ' . COVER_UA, 'Accept: application/json, image/*'],
            CURLOPT_CONNECTTIMEOUT => 8,
            CURLOPT_TIMEOUT => 20,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
            CURLOPT_HEADER => false,
            CURLOPT_WRITEFUNCTION => function ($ch, $chunk) use (&$buf, $maxBytes) {
                $buf .= $chunk;
                return strlen($buf) > $maxBytes ? 0 : strlen($chunk);
            },
        ]);
        curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $loc = (string)curl_getinfo($ch, CURLINFO_REDIRECT_URL);
        $err = curl_error($ch);
        curl_close($ch);
        if ($code >= 300 && $code < 400 && $loc !== '') {
            $url = $loc;
            continue;
        }
        if ($code === 0) {
            throw new HttpError('Katalóg obalov je nedostupný: ' . $err, 502);
        }
        return [$code, $buf];
    }
    throw new HttpError('Príliš veľa presmerovaní.', 502);
}

/** Návrhy obalov pre interpreta + album. Vracia [{source, title, artist, year, genre, thumb, url}]. */
function cover_search(string $artist, string $album): array
{
    $out = [];
    $term = trim($artist . ' ' . $album);
    if ($term === '') {
        return [];
    }
    try {
        [$code, $body] = cover_http('https://itunes.apple.com/search?' . http_build_query(['term' => $term, 'entity' => 'album', 'limit' => 12]), 2_000_000);
        $j = $code === 200 ? json_decode($body, true) : null;
        foreach ($j['results'] ?? [] as $r) {
            if (empty($r['artworkUrl100'])) {
                continue;
            }
            $thumb = (string)$r['artworkUrl100'];
            $out[] = [
                'source' => 'iTunes', 'title' => (string)($r['collectionName'] ?? ''), 'artist' => (string)($r['artistName'] ?? ''),
                'year' => isset($r['releaseDate']) ? (int)substr((string)$r['releaseDate'], 0, 4) : null,
                'genre' => (string)($r['primaryGenreName'] ?? ''),
                'thumb' => $thumb, 'url' => preg_replace('~/\d+x\d+bb\.(jpg|png)$~', '/600x600bb.jpg', $thumb),
            ];
        }
    } catch (Throwable $e) {
        // pokračujeme druhým zdrojom
    }
    if (count($out) < 4 && $album !== '') {
        try {
            $q = 'releasegroup:"' . addcslashes($album, '"\\') . '"' . ($artist !== '' ? ' AND artist:"' . addcslashes($artist, '"\\') . '"' : '');
            [$code, $body] = cover_http('https://musicbrainz.org/ws/2/release-group/?' . http_build_query(['query' => $q, 'fmt' => 'json', 'limit' => 6]), 2_000_000);
            $j = $code === 200 ? json_decode($body, true) : null;
            foreach ($j['release-groups'] ?? [] as $r) {
                $id = (string)($r['id'] ?? '');
                if (!preg_match('~^[0-9a-f-]{36}$~', $id)) {
                    continue;
                }
                $out[] = [
                    'source' => 'MusicBrainz', 'title' => (string)($r['title'] ?? ''), 'artist' => (string)($r['artist-credit'][0]['name'] ?? ''),
                    'year' => !empty($r['first-release-date']) ? (int)substr((string)$r['first-release-date'], 0, 4) : null, 'genre' => '',
                    'thumb' => "https://coverartarchive.org/release-group/$id/front-250", 'url' => "https://coverartarchive.org/release-group/$id/front-500",
                ];
            }
        } catch (Throwable $e) {
            // nič
        }
    }
    return array_slice($out, 0, 16);
}

/** Stiahne obrázok z povoleného zdroja a uloží ho medzi obaly. Vracia názov súboru. */
function cover_download(string $url): string
{
    [$code, $body] = cover_http($url);
    if ($code !== 200 || $body === '') {
        throw new HttpError('Obal sa nepodarilo stiahnuť (HTTP ' . $code . ').', 502);
    }
    $name = save_cover_image($body);
    if (!$name) {
        throw new HttpError('Stiahnutý súbor nie je platný obrázok.', 422);
    }
    return $name;
}

/** Nastaví obal skupine skladieb používateľa a uprace nepoužívané staré obaly. */
function set_tracks_cover(int $uid, array $ids, string $cover): int
{
    $n = 0;
    foreach ($ids as $id) {
        $id = (int)$id;
        $st = db()->prepare('SELECT cover FROM ' . t('tracks') . ' WHERE id = ? AND user_id = ?');
        $st->execute([$id, $uid]);
        $old = $st->fetchColumn();
        if ($old === false) {
            continue;
        }
        db()->prepare('UPDATE ' . t('tracks') . ' SET cover = ? WHERE id = ?')->execute([$cover, $id]);
        if ($old && $old !== $cover) {
            delete_cover_if_unused((string)$old, 0);
        }
        $n++;
    }
    return $n;
}
