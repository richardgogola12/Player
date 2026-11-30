<?php
/** Práca s hudobnou knižnicou: skladby, súbory, obaly, playlisty. */
declare(strict_types=1);

final class HttpError extends RuntimeException
{
}

function music_dir(): string
{
    return PLAYER_STORAGE . '/music';
}

function cover_dir(): string
{
    return PLAYER_STORAGE . '/covers';
}

function track_path(array $track): string
{
    return music_dir() . '/' . $track['file_name'];
}

function ini_bytes(string $v): int
{
    $v = trim($v);
    if ($v === '') {
        return 0;
    }
    $n = (int)$v;
    switch (strtolower(substr($v, -1))) {
        case 'g': $n *= 1024;
        // no break
        case 'm': $n *= 1024;
        // no break
        case 'k': $n *= 1024;
    }
    return $n;
}

function upload_limit_bytes(): int
{
    $limits = array_filter([
        ini_bytes((string)ini_get('upload_max_filesize')),
        ini_bytes((string)ini_get('post_max_size')),
        (int)player_config()['max_upload_mb'] * 1024 * 1024,
    ]);
    return $limits ? min($limits) : 0;
}

/** Doplňujúce údaje skladby: vyrovnanie hlasitosti a text (s = synchronizovaný .lrc, t = obyčajný text). */
const TRACK_META_COLS = "m.gain AS m_gain, CASE WHEN m.lyrics IS NULL OR m.lyrics = '' THEN NULL WHEN m.lyrics REGEXP '\\\\[[0-9]+:[0-9]' THEN 's' ELSE 't' END AS has_lyrics";

function track_row(array $r): array
{
    return [
        'id' => (int)$r['id'],
        'title' => $r['title'],
        'artist' => $r['artist'],
        'album' => $r['album'],
        'genre' => $r['genre'],
        'year' => $r['year'] !== null ? (int)$r['year'] : null,
        'track_no' => $r['track_no'] !== null ? (int)$r['track_no'] : null,
        'duration' => (float)$r['duration'],
        'size' => (int)$r['file_size'],
        'format' => $r['format'],
        'mime' => $r['mime'],
        'cover' => $r['cover'] ? substr((string)$r['cover'], 0, 10) : null,
        'plays' => (int)$r['play_count'],
        'last_played' => $r['last_played'],
        'added' => $r['created_at'],
        'fav' => !empty($r['fav']),
        'note' => !empty($r['has_note']),
        'gain' => isset($r['m_gain']) && $r['m_gain'] !== null ? (float)$r['m_gain'] : null,
        'lyrics' => !empty($r['has_lyrics']) ? (str_contains((string)$r['has_lyrics'], 's') ? 'sync' : 'text') : null,
    ];
}

function list_tracks(int $uid): array
{
    $st = db()->prepare('SELECT t.*, (f.track_id IS NOT NULL) AS fav, (n.track_id IS NOT NULL) AS has_note, ' . TRACK_META_COLS . ' FROM ' . t('tracks') . ' t
        LEFT JOIN ' . t('favorites') . ' f ON f.track_id = t.id AND f.user_id = t.user_id
        LEFT JOIN ' . t('notes') . ' n ON n.track_id = t.id
        LEFT JOIN ' . t('track_meta') . ' m ON m.track_id = t.id
        WHERE t.user_id = ? ORDER BY t.artist, t.album, t.track_no, t.title');
    $st->execute([$uid]);
    return array_map('track_row', $st->fetchAll());
}

function get_track(int $uid, int $id): array
{
    $st = db()->prepare('SELECT t.*, (f.track_id IS NOT NULL) AS fav, (n.track_id IS NOT NULL) AS has_note, ' . TRACK_META_COLS . ' FROM ' . t('tracks') . ' t
        LEFT JOIN ' . t('favorites') . ' f ON f.track_id = t.id AND f.user_id = t.user_id
        LEFT JOIN ' . t('notes') . ' n ON n.track_id = t.id
        LEFT JOIN ' . t('track_meta') . ' m ON m.track_id = t.id WHERE t.id = ? AND t.user_id = ?');
    $st->execute([$id, $uid]);
    $r = $st->fetch();
    if (!$r) {
        throw new HttpError('Skladba neexistuje.', 404);
    }
    return track_row($r);
}

/** Uloží doplňujúce údaje skladby (len zadané stĺpce). */
function track_meta_set(int $id, array $fields): void
{
    $cols = array_keys($fields);
    $sql = 'INSERT INTO ' . t('track_meta') . ' (track_id, ' . implode(', ', $cols) . ', updated_at) VALUES (?' . str_repeat(', ?', count($cols)) . ', NOW())
        ON DUPLICATE KEY UPDATE ' . implode(', ', array_map(fn($c) => "$c = VALUES($c)", $cols)) . ', updated_at = NOW()';
    db()->prepare($sql)->execute(array_merge([$id], array_values($fields)));
}

function own_track(int $uid, int $id): array
{
    $st = db()->prepare('SELECT * FROM ' . t('tracks') . ' WHERE id = ? AND user_id = ?');
    $st->execute([$id, $uid]);
    $r = $st->fetch();
    if (!$r) {
        throw new HttpError('Skladba neexistuje.', 404);
    }
    return $r;
}

function own_playlist(int $uid, int $id): int
{
    $st = db()->prepare('SELECT id FROM ' . t('playlists') . ' WHERE id = ? AND user_id = ?');
    $st->execute([$id, $uid]);
    if (!$st->fetchColumn()) {
        throw new HttpError('Playlist neexistuje.', 404);
    }
    return $id;
}

function playlist_add(int $uid, int $pid, array $trackIds): int
{
    if (!$trackIds) {
        return 0;
    }
    $st = db()->prepare('SELECT COALESCE(MAX(position), 0) FROM ' . t('playlist_tracks') . ' WHERE playlist_id = ?');
    $st->execute([$pid]);
    $pos = (int)$st->fetchColumn();
    $check = db()->prepare('SELECT COUNT(*) FROM ' . t('tracks') . ' WHERE id = ? AND user_id = ?');
    $ins = db()->prepare('INSERT INTO ' . t('playlist_tracks') . ' (playlist_id, track_id, position) VALUES (?, ?, ?)');
    $n = 0;
    foreach ($trackIds as $tid) {
        $check->execute([$tid, $uid]);
        if ($check->fetchColumn()) {
            $ins->execute([$pid, $tid, ++$pos]);
            $n++;
        }
    }
    db()->prepare('UPDATE ' . t('playlists') . ' SET updated_at = NOW() WHERE id = ?')->execute([$pid]);
    return $n;
}

function upload_error_message(int $code): string
{
    return match ($code) {
        UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE => 'Súbor je väčší, ako server povoľuje (' . format_bytes(upload_limit_bytes()) . ').',
        UPLOAD_ERR_PARTIAL => 'Súbor sa nahral len čiastočne.',
        UPLOAD_ERR_NO_FILE => 'Nebol vybraný žiadny súbor.',
        UPLOAD_ERR_NO_TMP_DIR, UPLOAD_ERR_CANT_WRITE => 'Server nemôže uložiť súbor.',
        default => 'Nahrávanie zlyhalo (kód ' . $code . ').',
    };
}

/** Z názvu súboru "Interpret - Názov.mp3" vytiahne interpreta a názov. */
function guess_from_filename(string $name): array
{
    $base = pathinfo($name, PATHINFO_FILENAME);
    $base = trim(preg_replace('/[_]+/', ' ', $base));
    $base = preg_replace('/^\d{1,3}[\s.\-]+/', '', $base); // číslo stopy
    if (str_contains($base, ' - ')) {
        [$a, $t] = array_map('trim', explode(' - ', $base, 2));
        return ['artist' => $a, 'title' => $t];
    }
    return ['artist' => '', 'title' => $base !== '' ? $base : $name];
}

function ffprobe_info(string $file): array
{
    $ff = ffmpeg_path();
    if (!$ff) {
        return [];
    }
    $probe = dirname($ff) . '/ffprobe';
    if (!is_executable($probe)) {
        return [];
    }
    $out = [];
    @exec(escapeshellarg($probe) . ' -v quiet -print_format json -show_format ' . escapeshellarg($file), $out);
    $j = json_decode(implode("\n", $out), true);
    if (!is_array($j)) {
        return [];
    }
    $tags = array_change_key_case($j['format']['tags'] ?? [], CASE_LOWER);
    return [
        'duration' => (float)($j['format']['duration'] ?? 0),
        'title' => $tags['title'] ?? '',
        'artist' => $tags['artist'] ?? ($tags['album_artist'] ?? ''),
        'album' => $tags['album'] ?? '',
        'genre' => $tags['genre'] ?? '',
        'year' => (int)substr((string)($tags['date'] ?? ($tags['year'] ?? '')), 0, 4),
        'track_no' => (int)($tags['track'] ?? 0),
    ];
}

/** Kvóta miesta: 0 = bez obmedzenia. Platí vlastná kvóta používateľa, inak spoločná z nastavení. */
function user_quota_bytes(int $uid): int
{
    $own = setting('quota_' . $uid, '');
    $mb = $own !== '' && $own !== null ? (float)$own : (float)setting('quota_mb', '0');
    return $mb > 0 ? (int)($mb * 1048576) : 0;
}

function user_used_bytes(int $uid): int
{
    $st = db()->prepare('SELECT COALESCE(SUM(file_size), 0) FROM ' . t('tracks') . ' WHERE user_id = ?');
    $st->execute([$uid]);
    return (int)$st->fetchColumn();
}

function user_quota_info(int $uid): array
{
    return ['limit' => user_quota_bytes($uid), 'used' => user_used_bytes($uid), 'perHour' => (int)setting('uploads_per_hour', '300')];
}

/** Kontrola pred uložením: kvóta miesta a počet nahratí za hodinu. */
function upload_allowed(int $uid, int $size): void
{
    $perHour = (int)setting('uploads_per_hour', '300');
    if ($perHour > 0) {
        $st = db()->prepare('SELECT COUNT(*) FROM ' . t('tracks') . ' WHERE user_id = ? AND created_at > (NOW() - INTERVAL 1 HOUR)');
        $st->execute([$uid]);
        if ((int)$st->fetchColumn() >= $perHour) {
            throw new HttpError('Dosiahli ste limit ' . $perHour . ' nahratých skladieb za hodinu. Skúste neskôr.', 429);
        }
    }
    $limit = user_quota_bytes($uid);
    if ($limit > 0 && user_used_bytes($uid) + $size > $limit) {
        throw new HttpError('Nedostatok miesta – vaša kvóta je ' . format_bytes($limit) . ' (použité ' . format_bytes(user_used_bytes($uid)) . ').', 413);
    }
}

function handle_upload(int $uid, ?array $file, array $in, ?array $coverFile): array
{
    if (!$file || !isset($file['error'])) {
        throw new HttpError('Chýba súbor (možno prekročil limit ' . format_bytes(upload_limit_bytes()) . ').', 422);
    }
    if ($file['error'] !== UPLOAD_ERR_OK) {
        throw new HttpError(upload_error_message((int)$file['error']), 422);
    }
    $original = (string)preg_replace('~^.*[/\\\\]~u', '', (string)$file['name']);
    $ext = strtolower(pathinfo($original, PATHINFO_EXTENSION));
    if (!isset(PLAYER_FORMATS[$ext])) {
        throw new HttpError('Formát .' . $ext . ' nie je podporovaný.', 422);
    }
    if ($file['size'] > upload_limit_bytes()) {
        throw new HttpError('Súbor je príliš veľký.', 422);
    }
    upload_allowed($uid, (int)$file['size']);
    $mime = (new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']) ?: '';
    if (!preg_match('#^(audio/|video/|application/(ogg|octet-stream)$)#', $mime)) {
        throw new HttpError('Súbor nevyzerá ako zvuková nahrávka (' . $mime . ').', 422);
    }

    $dir = music_dir() . '/' . $uid;
    if (!is_dir($dir) && !mkdir($dir, 0775, true)) {
        throw new HttpError('Nedá sa vytvoriť priečinok na hudbu.', 500);
    }
    $name = bin2hex(random_bytes(12));
    $dest = "$dir/$name.$ext";
    if (!move_uploaded_file($file['tmp_name'], $dest)) {
        throw new HttpError('Nepodarilo sa uložiť súbor.', 500);
    }

    $probe = ffprobe_info($dest);
    $format = $ext;
    $outMime = PLAYER_FORMATS[$ext]['mime'];

    // Formáty, ktoré prehliadače nevedia prehrať, prekonvertujeme do MP3 (ak je k dispozícii ffmpeg).
    if (!PLAYER_FORMATS[$ext]['native'] && ($ff = ffmpeg_path())) {
        $mp3 = "$dir/$name.mp3";
        $cmd = escapeshellarg($ff) . ' -y -loglevel error -i ' . escapeshellarg($dest) . ' -vn -map_metadata 0 -codec:a libmp3lame -q:a 2 ' . escapeshellarg($mp3) . ' 2>&1';
        @exec($cmd, $o, $code);
        if ($code === 0 && is_file($mp3) && filesize($mp3) > 0) {
            $format = 'mp3';
            $outMime = 'audio/mpeg';
        } else {
            @unlink($mp3);
        }
    }

    $guess = guess_from_filename($original);
    $title = in_str_lib($in, 'title') ?: ($probe['title'] ?? '') ?: $guess['title'];
    $artist = in_str_lib($in, 'artist') ?: ($probe['artist'] ?? '') ?: $guess['artist'];
    $album = in_str_lib($in, 'album') ?: ($probe['album'] ?? '');
    $genre = mb_substr(in_str_lib($in, 'genre') ?: ($probe['genre'] ?? ''), 0, 100);
    $year = (int)($in['year'] ?? 0) ?: (int)($probe['year'] ?? 0);
    $trackNo = (int)($in['track_no'] ?? 0) ?: (int)($probe['track_no'] ?? 0);
    $duration = (float)($probe['duration'] ?? 0) ?: (float)($in['duration'] ?? 0);

    $cover = null;
    if ($coverFile && !empty($coverFile['tmp_name']) && $coverFile['error'] === UPLOAD_ERR_OK) {
        $cover = save_cover_upload($coverFile);
    }
    if (!$cover && ($ff = ffmpeg_path())) {
        $cover = extract_cover_ffmpeg($ff, $dest);
    }

    if ($format !== $ext) {
        @unlink($dest);
        $ext = $format;
        $dest = "$dir/$name.$ext";
    }

    db()->prepare('INSERT INTO ' . t('tracks') . ' (user_id, title, artist, album, genre, year, track_no, duration, file_name, original_name, file_size, mime, format, cover, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())')->execute([
        $uid, mb_substr($title, 0, 255), mb_substr($artist, 0, 255), mb_substr($album, 0, 255), $genre,
        $year > 0 && $year < 3000 ? $year : null, $trackNo > 0 && $trackNo < 10000 ? $trackNo : null,
        round($duration, 2), "$uid/$name.$ext", mb_substr($original, 0, 255), filesize($dest), $outMime, $format, $cover,
    ]);
    return get_track($uid, (int)db()->lastInsertId());
}

function in_str_lib(array $in, string $k): string
{
    return mb_substr(trim((string)($in[$k] ?? '')), 0, 255);
}

/** Uloží obal (zmenšený na max. 600 px, JPEG). Rovnaké obrázky sa ukladajú len raz. */
function save_cover_image(string $bytes): ?string
{
    if (strlen($bytes) > 15 * 1024 * 1024 || !@getimagesizefromstring($bytes)) {
        return null;
    }
    if (!is_dir(cover_dir())) {
        @mkdir(cover_dir(), 0775, true);
    }
    $name = sha1($bytes) . '.jpg';
    $path = cover_dir() . '/' . $name;
    if (is_file($path)) {
        return $name;
    }
    if (function_exists('imagecreatefromstring') && ($img = @imagecreatefromstring($bytes))) {
        $w = imagesx($img);
        $h = imagesy($img);
        $max = 600;
        $scale = min(1, $max / max($w, $h));
        $nw = max(1, (int)round($w * $scale));
        $nh = max(1, (int)round($h * $scale));
        $dst = imagecreatetruecolor($nw, $nh);
        imagefill($dst, 0, 0, imagecolorallocate($dst, 20, 20, 24));
        imagecopyresampled($dst, $img, 0, 0, 0, 0, $nw, $nh, $w, $h);
        imagejpeg($dst, $path, 85);
        imagedestroy($img);
        imagedestroy($dst);
        return is_file($path) ? $name : null;
    }
    $info = getimagesizefromstring($bytes);
    if (($info['mime'] ?? '') === 'image/jpeg') {
        file_put_contents($path, $bytes);
        return $name;
    }
    return null;
}

function save_cover_upload(array $f): ?string
{
    if (($f['error'] ?? 1) !== UPLOAD_ERR_OK || !is_uploaded_file($f['tmp_name'])) {
        return null;
    }
    return save_cover_image((string)file_get_contents($f['tmp_name']));
}

function extract_cover_ffmpeg(string $ff, string $src): ?string
{
    $tmp = PLAYER_STORAGE . '/tmp/' . bin2hex(random_bytes(8)) . '.jpg';
    @exec(escapeshellarg($ff) . ' -y -loglevel error -i ' . escapeshellarg($src) . ' -an -frames:v 1 ' . escapeshellarg($tmp) . ' 2>&1', $o, $code);
    $name = null;
    if ($code === 0 && is_file($tmp) && filesize($tmp) > 0) {
        $name = save_cover_image((string)file_get_contents($tmp));
    }
    @unlink($tmp);
    return $name;
}

function delete_cover_if_unused(?string $cover, int $exceptTrackId = 0): void
{
    if (!$cover) {
        return;
    }
    $st = db()->prepare('SELECT COUNT(*) FROM ' . t('tracks') . ' WHERE cover = ? AND id <> ?');
    $st->execute([$cover, $exceptTrackId]);
    if (!$st->fetchColumn()) {
        @unlink(cover_dir() . '/' . basename($cover));
    }
}

/** Zmaže skladbu (aj súbor). $uid = null => admin môže mazať čokoľvek. */
function delete_track(int $id, ?int $uid): bool
{
    $sql = 'SELECT * FROM ' . t('tracks') . ' WHERE id = ?' . ($uid !== null ? ' AND user_id = ?' : '');
    $st = db()->prepare($sql);
    $st->execute($uid !== null ? [$id, $uid] : [$id]);
    $tr = $st->fetch();
    if (!$tr) {
        return false;
    }
    db()->prepare('DELETE FROM ' . t('tracks') . ' WHERE id = ?')->execute([$id]);
    @unlink(track_path($tr));
    delete_cover_if_unused($tr['cover'], $id);
    return true;
}
