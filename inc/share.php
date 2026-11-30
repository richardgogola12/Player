<?php
/**
 * Zdieľanie skladieb a playlistov verejným odkazom (bez prihlásenia) a podpísané dočasné odkazy
 * na stream (pre Chromecast / AirPlay, ktoré nemajú prihlasovaciu cookie).
 */
declare(strict_types=1);

function shares_enabled(): bool
{
    return setting('allow_shares', '1') === '1';
}

/** Platné zdieľanie podľa tokenu (alebo null). */
function share_find(string $token): ?array
{
    if (!shares_enabled() || !preg_match('/^[A-Za-z0-9]{16,40}$/', $token)) {
        return null;
    }
    $st = db()->prepare('SELECT * FROM ' . t('shares') . ' WHERE token = ? AND (expires_at IS NULL OR expires_at > NOW())');
    $st->execute([$token]);
    return $st->fetch() ?: null;
}

/** Skladby (riadky z tabuľky tracks), ktoré zdieľanie sprístupňuje – v poradí. */
function share_tracks(array $share): array
{
    if ($share['kind'] === 'track') {
        $st = db()->prepare('SELECT * FROM ' . t('tracks') . ' WHERE id = ? AND user_id = ?');
        $st->execute([(int)$share['ref_id'], (int)$share['user_id']]);
    } else {
        $st = db()->prepare('SELECT t.* FROM ' . t('playlist_tracks') . ' pt JOIN ' . t('playlists') . ' p ON p.id = pt.playlist_id JOIN ' . t('tracks') . ' t ON t.id = pt.track_id
            WHERE p.id = ? AND p.user_id = ? AND t.user_id = p.user_id ORDER BY pt.position, pt.id LIMIT 500');
        $st->execute([(int)$share['ref_id'], (int)$share['user_id']]);
    }
    return $st->fetchAll();
}

function share_has_track(array $share, int $trackId): ?array
{
    foreach (share_tracks($share) as $t) {
        if ((int)$t['id'] === $trackId) {
            return $t;
        }
    }
    return null;
}

/** Tajný kľúč na podpisy (z config.php, inak sa raz vygeneruje a uloží). */
function app_secret(): string
{
    $s = (string)(player_config()['secret'] ?? '');
    if (strlen($s) >= 16) {
        return $s;
    }
    $s = (string)setting('app_secret', '');
    if ($s === '') {
        $s = bin2hex(random_bytes(32));
        set_setting('app_secret', $s);
    }
    return $s;
}

/** Podpísaná adresa streamu platná obmedzený čas (Chromecast/AirPlay si skladbu sťahujú samy, bez cookie). */
function signed_stream_url(int $trackId, int $uid, int $ttl = 21600): string
{
    $exp = time() + $ttl;
    $sig = hash_hmac('sha256', "stream|$trackId|$uid|$exp", app_secret());
    return base_path() . 'stream.php?id=' . $trackId . '&u=' . $uid . '&exp=' . $exp . '&sig=' . substr($sig, 0, 40);
}

function signed_stream_valid(int $trackId, int $uid, int $exp, string $sig): bool
{
    if ($exp < time() || strlen($sig) !== 40) {
        return false;
    }
    return hash_equals(substr(hash_hmac('sha256', "stream|$trackId|$uid|$exp", app_secret()), 0, 40), $sig);
}
