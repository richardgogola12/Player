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
const TRACK_META_COLS = "m.gain AS m_gain, CASE WHEN m.lyrics IS NULL OR m.lyrics = '' THEN NULL WHEN m.lyrics REGEXP '\\\\[[0-9]+:[0-9]' THEN 's' ELSE 't' END AS has_lyrics, tt.start_at AS tr_s, tt.end_at AS tr_e, tt.fade_in AS tr_fi, tt.fade_out AS tr_fo, x.rating AS x_rating, x.bpm AS x_bpm, x.mkey AS x_key, x.book AS x_book, x.pos AS x_pos, x.marks AS x_marks";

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
        // verzia súboru – mení sa po strihu, aby prehliadač nepoužil starú kópiu z cache
        'v' => substr(md5($r['file_name'] . '|' . $r['file_size']), 0, 8),
        // nedeštruktívne orezanie: prehrávač začne na s, skončí na e (null = koniec súboru), fi/fo = dĺžka zosilnenia/stlmenia
        'trim' => isset($r['tr_s']) && $r['tr_s'] !== null ? [
            's' => (float)$r['tr_s'], 'e' => $r['tr_e'] !== null ? (float)$r['tr_e'] : null,
            'fi' => (float)$r['tr_fi'], 'fo' => (float)$r['tr_fo'],
        ] : null,
        'rating' => !empty($r['x_rating']) ? (int)$r['x_rating'] : 0,
        'bpm' => isset($r['x_bpm']) && $r['x_bpm'] !== null ? (float)$r['x_bpm'] : null,
        'key' => $r['x_key'] ?? null,
        'book' => !empty($r['x_book']),
        'pos' => isset($r['x_pos']) && $r['x_pos'] !== null ? (float)$r['x_pos'] : null,
        'marks' => !empty($r['x_marks']) ? (json_decode((string)$r['x_marks'], true) ?: []) : [],
    ];
}

/**
 * Doplnkové údaje skladby: hodnotenie 0–5, BPM, tónina, režim audioknihy, uložená pozícia, záložky/kapitoly.
 * Uloží len polia, ktoré sú v $in.
 */
function track_ext_save(int $id, array $in): void
{
    $set = [];
    if (array_key_exists('rating', $in)) {
        $set['rating'] = max(0, min(5, (int)$in['rating'])) ?: null;
    }
    if (array_key_exists('bpm', $in)) {
        $b = (float)$in['bpm'];
        $set['bpm'] = $b >= 30 && $b <= 300 ? round($b, 1) : null;
    }
    if (array_key_exists('key', $in)) {
        $k = (string)$in['key'];
        $set['mkey'] = preg_match('/^(1[0-2]|[1-9])[AB]$/', $k) ? $k : null;
    }
    if (array_key_exists('book', $in)) {
        $set['book'] = !empty($in['book']) ? 1 : 0;
    }
    if (array_key_exists('pos', $in)) {
        $p = $in['pos'];
        $set['pos'] = $p === null || (float)$p <= 0 ? null : round(min(864000, (float)$p), 2);
        $set['pos_at'] = date('Y-m-d H:i:s');
    }
    if (array_key_exists('marks', $in)) {
        $marks = [];
        foreach (array_slice(is_array($in['marks']) ? $in['marks'] : [], 0, 300) as $m) {
            if (!is_array($m) || !isset($m['t'])) {
                continue;
            }
            $marks[] = ['t' => round(max(0, (float)$m['t']), 2), 'l' => mb_substr(trim((string)($m['l'] ?? '')), 0, 120), 'c' => !empty($m['c']) ? 1 : 0];
        }
        usort($marks, fn($a, $b) => $a['t'] <=> $b['t']);
        $set['marks'] = $marks ? json_encode($marks, JSON_UNESCAPED_UNICODE) : null;
    }
    if (!$set) {
        return;
    }
    $cols = array_keys($set);
    $sql = 'INSERT INTO ' . t('track_ext') . ' (track_id, ' . implode(', ', $cols) . ', updated_at) VALUES (?' . str_repeat(', ?', count($cols)) . ', NOW())
        ON DUPLICATE KEY UPDATE ' . implode(', ', array_map(fn($c) => "$c = VALUES($c)", $cols)) . ', updated_at = NOW()';
    db()->prepare($sql)->execute(array_merge([$id], array_values($set)));
}

function list_tracks(int $uid): array
{
    $st = db()->prepare('SELECT t.*, (f.track_id IS NOT NULL) AS fav, (n.track_id IS NOT NULL) AS has_note, ' . TRACK_META_COLS . ' FROM ' . t('tracks') . ' t
        LEFT JOIN ' . t('favorites') . ' f ON f.track_id = t.id AND f.user_id = t.user_id
        LEFT JOIN ' . t('notes') . ' n ON n.track_id = t.id
        LEFT JOIN ' . t('track_meta') . ' m ON m.track_id = t.id
        LEFT JOIN ' . t('track_trim') . ' tt ON tt.track_id = t.id
        LEFT JOIN ' . t('track_ext') . ' x ON x.track_id = t.id
        WHERE t.user_id = ? ORDER BY t.artist, t.album, t.track_no, t.title');
    $st->execute([$uid]);
    return array_map('track_row', $st->fetchAll());
}

function get_track(int $uid, int $id): array
{
    $st = db()->prepare('SELECT t.*, (f.track_id IS NOT NULL) AS fav, (n.track_id IS NOT NULL) AS has_note, ' . TRACK_META_COLS . ' FROM ' . t('tracks') . ' t
        LEFT JOIN ' . t('favorites') . ' f ON f.track_id = t.id AND f.user_id = t.user_id
        LEFT JOIN ' . t('notes') . ' n ON n.track_id = t.id
        LEFT JOIN ' . t('track_meta') . ' m ON m.track_id = t.id
        LEFT JOIN ' . t('track_trim') . ' tt ON tt.track_id = t.id
        LEFT JOIN ' . t('track_ext') . ' x ON x.track_id = t.id WHERE t.id = ? AND t.user_id = ?');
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
    $ins = db()->prepare('INSERT INTO ' . t('playlist_tracks') . ' (playlist_id, track_id, position) VALUES (?, ?, ?)');
    $n = 0;
    if (!function_exists('track_access')) {
        require_once __DIR__ . '/extra.php';
    }
    foreach ($trackIds as $tid) {
        // vlastné skladby, alebo skladby iných členov, ktoré už sú v niektorom spoločnom playliste
        if (track_access($uid, (int)$tid)) {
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

/** Skontroluje a zaokrúhli hodnoty orezania podľa dĺžky skladby. */
function trim_values(array $in, float $duration): array
{
    $s = max(0, round((float)($in['start'] ?? 0), 3));
    $e = isset($in['end']) && $in['end'] !== '' && $in['end'] !== null ? round((float)$in['end'], 3) : 0.0;
    if ($duration > 0 && ($e <= 0 || $e > $duration)) {
        $e = $duration;
    }
    if ($e > 0 && $e - $s < 0.5) {
        throw new HttpError('Vybraný úsek je príliš krátky (min. 0,5 s).', 422);
    }
    $len = $e > 0 ? $e - $s : 3600;
    $fi = max(0, min(30, round((float)($in['fade_in'] ?? 0), 2), $len / 2));
    $fo = max(0, min(30, round((float)($in['fade_out'] ?? 0), 2), $len / 2));
    return [$s, $e, $fi, $fo];
}

/** Uloží nedeštruktívne orezanie (súbor ostane nezmenený). Bez zmeny oproti celej skladbe orezanie zruší. */
function track_trim_save(int $id, float $duration, float $s, float $e, float $fi, float $fo): void
{
    $full = $duration > 0 && $e >= $duration - 0.05;
    if ($s < 0.01 && ($e <= 0 || $full) && $fi <= 0 && $fo <= 0) {
        db()->prepare('DELETE FROM ' . t('track_trim') . ' WHERE track_id = ?')->execute([$id]);
        return;
    }
    db()->prepare('INSERT INTO ' . t('track_trim') . ' (track_id, start_at, end_at, fade_in, fade_out, updated_at) VALUES (?, ?, ?, ?, ?, NOW())
        ON DUPLICATE KEY UPDATE start_at = VALUES(start_at), end_at = VALUES(end_at), fade_in = VALUES(fade_in), fade_out = VALUES(fade_out), updated_at = NOW()')
        ->execute([$id, $s, $full || $e <= 0 ? null : $e, $fi, $fo]);
}

/** Kodek na prekódovanie pri strihu s prechodmi (rovnaký formát ako pôvodný súbor). */
function trim_codec_args(string $ext): ?string
{
    return [
        'mp3' => '-codec:a libmp3lame -q:a 2',
        'ogg' => '-codec:a libvorbis -q:a 6', 'oga' => '-codec:a libvorbis -q:a 6',
        'opus' => '-codec:a libopus -b:a 160k', 'webm' => '-codec:a libopus -b:a 160k',
        'm4a' => '-codec:a aac -b:a 224k', 'aac' => '-codec:a aac -b:a 224k', 'mp4' => '-codec:a aac -b:a 224k',
        'flac' => '-codec:a flac', 'wav' => '-codec:a pcm_s16le',
    ][$ext] ?? null;
}

/**
 * Skutočný strih súboru cez ffmpeg. $mode 'replace' = nahradí súbor skladby (id, playlisty a poznámky ostanú),
 * 'copy' = uloží orezanú verziu ako novú skladbu. Vráti upravenú alebo novú skladbu.
 */
function track_trim_cut(int $uid, int $id, array $in, string $mode): array
{
    $ff = ffmpeg_path();
    if (!$ff) {
        throw new HttpError('Server nemá ffmpeg, súbor sa nedá strihať. Použite uloženie orezania bez úpravy súboru.', 422);
    }
    $tr = own_track($uid, $id);
    $src = track_path($tr);
    if (!is_file($src)) {
        throw new HttpError('Súbor skladby chýba.', 404);
    }
    [$s, $e, $fi, $fo] = trim_values($in, (float)$tr['duration']);
    $ext = strtolower(pathinfo((string)$tr['file_name'], PATHINFO_EXTENSION));
    $len = ($e > 0 ? $e : (float)$tr['duration']) - $s;
    $af = [];
    if ($fi > 0) {
        $af[] = 'afade=t=in:st=0:d=' . $fi;
    }
    if ($fo > 0 && $len > 0) {
        $af[] = 'afade=t=out:st=' . round(max(0, $len - $fo), 3) . ':d=' . $fo;
    }
    $codec = $af ? trim_codec_args($ext) : '-c:a copy';
    if ($codec === null) {
        throw new HttpError('Prechody sa pre formát .' . $ext . ' nedajú uložiť do súboru.', 422);
    }
    if ($mode === 'copy') {
        upload_allowed($uid, (int)round((int)$tr['file_size'] * ($len / max(1, (float)$tr['duration']))));
    }
    $dir = music_dir() . '/' . $uid;
    $name = bin2hex(random_bytes(12));
    $dest = "$dir/$name.$ext";
    $cmd = escapeshellarg($ff) . ' -y -loglevel error -ss ' . $s . ($e > 0 ? ' -to ' . $e : '') . ' -i ' . escapeshellarg($src)
        . ' -map 0:a:0 -map_metadata 0 ' . ($af ? '-af ' . escapeshellarg(implode(',', $af)) . ' ' : '') . $codec . ' ' . escapeshellarg($dest) . ' 2>&1';
    $out = [];
    @exec($cmd, $out, $code);
    if ($code !== 0 || !is_file($dest) || filesize($dest) < 1000) {
        @unlink($dest);
        error_log('[player] strih zlyhal: ' . implode(' | ', array_slice($out, 0, 5)));
        throw new HttpError('Strih sa nepodaril (ffmpeg).', 500);
    }
    $probe = ffprobe_info($dest);
    return track_trim_store($uid, $tr, "$uid/$name.$ext", (float)($probe['duration'] ?? 0) ?: $len, $tr['mime'], $tr['format'], $mode);
}

/** Uloží orezaný súbor (už je v music_dir) – nahradí súbor skladby alebo vytvorí novú skladbu. */
function track_trim_store(int $uid, array $tr, string $file, float $dur, string $mime, string $format, string $mode, string $title = ''): array
{
    $title = trim($title) !== '' ? trim($title) : $tr['title'] . ' (orezané)';
    $path = music_dir() . '/' . $file;
    $dur = round($dur, 2);
    if ($mode === 'copy') {
        db()->prepare('INSERT INTO ' . t('tracks') . ' (user_id, title, artist, album, genre, year, track_no, duration, file_name, original_name, file_size, mime, format, cover, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())')->execute([
            $uid, mb_substr($title, 0, 255), $tr['artist'], $tr['album'], $tr['genre'], $tr['year'], $tr['track_no'],
            $dur, $file, $tr['original_name'], filesize($path), $mime, $format, $tr['cover'],
        ]);
        return get_track($uid, (int)db()->lastInsertId());
    }
    $id = (int)$tr['id'];
    db()->prepare('UPDATE ' . t('tracks') . ' SET file_name = ?, file_size = ?, duration = ?, mime = ?, format = ? WHERE id = ?')->execute([$file, filesize($path), $dur, $mime, $format, $id]);
    @unlink(track_path($tr));
    db()->prepare('DELETE FROM ' . t('track_trim') . ' WHERE track_id = ?')->execute([$id]);
    // hlasitosť treba po strihu zmerať znova
    db()->prepare('UPDATE ' . t('track_meta') . ' SET gain = NULL, peak = NULL WHERE track_id = ?')->execute([$id]);
    return get_track($uid, $id);
}

/** Strih spravený v prehliadači (bez ffmpeg na serveri): prehliadač pošle hotový MP3 súbor. */
function track_trim_upload(int $uid, int $id, ?array $file, float $dur, string $mode, string $title = ''): array
{
    $tr = own_track($uid, $id);
    if (!$file || ($file['error'] ?? 1) !== UPLOAD_ERR_OK || !is_uploaded_file($file['tmp_name'])) {
        throw new HttpError('Orezaný súbor sa nepodarilo nahrať' . ($file && ($file['error'] ?? 0) ? ' (' . upload_error_message((int)$file['error']) . ')' : '') . '.', 422);
    }
    $mime = (new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']) ?: '';
    if (!preg_match('#^audio/(mpeg|mp3|x-mpeg)$|^application/octet-stream$#', $mime)) {
        throw new HttpError('Orezaný súbor nie je MP3 (' . $mime . ').', 422);
    }
    upload_allowed($uid, $mode === 'copy' ? (int)$file['size'] : max(0, (int)$file['size'] - (int)$tr['file_size']));
    $dir = music_dir() . '/' . $uid;
    if (!is_dir($dir) && !mkdir($dir, 0775, true)) {
        throw new HttpError('Nedá sa vytvoriť priečinok na hudbu.', 500);
    }
    $name = bin2hex(random_bytes(12));
    if (!move_uploaded_file($file['tmp_name'], "$dir/$name.mp3")) {
        throw new HttpError('Nepodarilo sa uložiť súbor.', 500);
    }
    $probe = ffprobe_info("$dir/$name.mp3");
    $dur = (float)($probe['duration'] ?? 0) ?: $dur;
    return track_trim_store($uid, $tr, "$uid/$name.mp3", max(0, min(86400, $dur)), 'audio/mpeg', 'mp3', $mode, $title);
}
