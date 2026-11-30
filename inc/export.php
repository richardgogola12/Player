<?php
/**
 * Export a zálohy: JSON s údajmi používateľa (import späť), ZIP s hudbou + M3U playlisty, SQL záloha databázy pre admina.
 */
declare(strict_types=1);

const EXPORT_FORMAT = 'player-export';

function export_norm(string $s): string
{
    $s = mb_strtolower(trim($s));
    $t = @iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $s);
    return preg_replace('~[^a-z0-9]+~', '', $t !== false ? $t : $s);
}

/** Všetky údaje používateľa okrem samotných hudobných súborov. */
function user_export_data(int $uid): array
{
    $pdo = db();
    $q = function (string $sql, array $args = []) use ($pdo) {
        $st = $pdo->prepare($sql);
        $st->execute($args);
        return $st->fetchAll();
    };
    $tracks = [];
    foreach ($q('SELECT t.id, t.title, t.artist, t.album, t.genre, t.year, t.track_no, t.duration, t.original_name, t.format, t.file_size, t.created_at,
            m.lyrics, m.gain, m.peak, n.content AS note, (f.track_id IS NOT NULL) AS fav
            FROM ' . t('tracks') . ' t LEFT JOIN ' . t('track_meta') . ' m ON m.track_id = t.id LEFT JOIN ' . t('notes') . ' n ON n.track_id = t.id
            LEFT JOIN ' . t('favorites') . ' f ON f.track_id = t.id AND f.user_id = t.user_id WHERE t.user_id = ? ORDER BY t.id', [$uid]) as $r) {
        $tracks[] = [
            'id' => (int)$r['id'], 'title' => $r['title'], 'artist' => $r['artist'], 'album' => $r['album'], 'genre' => $r['genre'],
            'year' => $r['year'] !== null ? (int)$r['year'] : null, 'track_no' => $r['track_no'] !== null ? (int)$r['track_no'] : null,
            'duration' => (float)$r['duration'], 'original_name' => $r['original_name'], 'format' => $r['format'], 'size' => (int)$r['file_size'],
            'added' => $r['created_at'], 'fav' => (bool)$r['fav'],
            'lyrics' => $r['lyrics'], 'gain' => $r['gain'] !== null ? (float)$r['gain'] : null, 'peak' => $r['peak'] !== null ? (float)$r['peak'] : null,
            'note' => $r['note'],
        ];
    }
    $playlists = [];
    foreach ($q('SELECT id, name, created_at FROM ' . t('playlists') . ' WHERE user_id = ? ORDER BY id', [$uid]) as $p) {
        $ids = array_map('intval', array_column($q('SELECT track_id FROM ' . t('playlist_tracks') . ' WHERE playlist_id = ? ORDER BY position, id', [$p['id']]), 'track_id'));
        $playlists[] = ['name' => $p['name'], 'created' => $p['created_at'], 'tracks' => $ids];
    }
    $history = array_map(fn($r) => [(int)$r['track_id'], $r['played_at']],
        $q('SELECT track_id, played_at FROM ' . t('history') . ' WHERE user_id = ? ORDER BY played_at', [$uid]));
    $user = $q('SELECT username, email, created_at FROM ' . t('users') . ' WHERE id = ?', [$uid])[0] ?? [];
    return [
        'format' => EXPORT_FORMAT, 'version' => 1, 'app_version' => PLAYER_VERSION, 'exported_at' => date('c'),
        'user' => ['username' => $user['username'] ?? '', 'created' => $user['created_at'] ?? null],
        'prefs' => json_decode((string)setting('prefs_' . $uid, '{}'), true) ?: new stdClass(),
        'order' => array_values(array_filter(array_map('intval', explode(',', (string)setting('order_' . $uid, ''))))),
        'tracks' => $tracks, 'playlists' => $playlists, 'history' => $history,
    ];
}

/**
 * Import zo súboru exportu. Skladby sa párujú podľa ID (ak sedí názov) alebo podľa interpreta + názvu (+ dĺžky).
 * Nič sa nemaže – len dopĺňa. Vracia súhrn.
 */
function user_import_data(int $uid, array $data, array $opt): array
{
    if (($data['format'] ?? '') !== EXPORT_FORMAT || !is_array($data['tracks'] ?? null)) {
        throw new HttpError('Toto nie je súbor exportu z prehrávača.', 422);
    }
    $pdo = db();
    $local = $pdo->prepare('SELECT t.id, t.title, t.artist, t.album, t.genre, t.year, t.duration, m.lyrics, n.content AS note
        FROM ' . t('tracks') . ' t LEFT JOIN ' . t('track_meta') . ' m ON m.track_id = t.id LEFT JOIN ' . t('notes') . ' n ON n.track_id = t.id WHERE t.user_id = ?');
    $local->execute([$uid]);
    $byId = [];
    $byKey = [];
    foreach ($local->fetchAll() as $r) {
        $byId[(int)$r['id']] = $r;
        $byKey[export_norm($r['artist']) . '|' . export_norm($r['title'])][] = $r;
    }
    $map = [];
    $used = [];
    // najprv presné zhody podľa ID, aby ich nezabrali zhody podľa názvu
    $tracksIn = $data['tracks'];
    usort($tracksIn, fn($a, $b) => (int)!isset($byId[(int)($a['id'] ?? 0)]) <=> (int)!isset($byId[(int)($b['id'] ?? 0)]));
    foreach ($tracksIn as $x) {
        if (!is_array($x) || !isset($x['id'], $x['title'])) {
            continue;
        }
        $eid = (int)$x['id'];
        $l = $byId[$eid] ?? null;
        if ($l && empty($used[$eid]) && export_norm($l['title']) === export_norm((string)$x['title'])) {
            $map[$eid] = $l;
            $used[$eid] = true;
            continue;
        }
        $cands = $byKey[export_norm((string)($x['artist'] ?? '')) . '|' . export_norm((string)$x['title'])] ?? [];
        $dur = (float)($x['duration'] ?? 0);
        // prednostne ešte nepoužitá skladba (duplikáty v knižnici), potom najbližšia dĺžka
        usort($cands, fn($a, $b) => [!empty($used[(int)$a['id']]), abs((float)$a['duration'] - $dur)] <=> [!empty($used[(int)$b['id']]), abs((float)$b['duration'] - $dur)]);
        if ($cands && abs((float)$cands[0]['duration'] - $dur) < 5) {
            $map[$eid] = $cands[0];
            $used[(int)$cands[0]['id']] = true;
        }
    }
    $sum = ['matched' => count($map), 'total' => count($data['tracks']), 'favorites' => 0, 'notes' => 0, 'lyrics' => 0, 'tags' => 0, 'playlists' => 0, 'history' => 0, 'prefs' => false];
    $pdo->beginTransaction();
    try {
        foreach ($data['tracks'] as $x) {
            $l = $map[(int)($x['id'] ?? 0)] ?? null;
            if (!$l) {
                continue;
            }
            $tid = (int)$l['id'];
            if (!empty($x['fav'])) {
                $st = $pdo->prepare('INSERT IGNORE INTO ' . t('favorites') . ' (user_id, track_id, created_at) VALUES (?, ?, NOW())');
                $st->execute([$uid, $tid]);
                $sum['favorites'] += $st->rowCount();
            }
            if (!empty($x['note']) && is_string($x['note']) && trim((string)$l['note']) === '') {
                $html = sanitize_note($x['note'], $uid);
                if ($html !== '') {
                    $pdo->prepare('INSERT INTO ' . t('notes') . ' (track_id, user_id, content, updated_at) VALUES (?, ?, ?, NOW())
                        ON DUPLICATE KEY UPDATE content = VALUES(content), updated_at = NOW()')->execute([$tid, $uid, $html]);
                    $sum['notes']++;
                }
            }
            if (!empty($x['lyrics']) && is_string($x['lyrics']) && trim((string)$l['lyrics']) === '') {
                track_meta_set($tid, ['lyrics' => mb_substr(str_replace("\r", '', $x['lyrics']), 0, 100000)]);
                $sum['lyrics']++;
            }
            if (isset($x['gain']) && is_numeric($x['gain']) && abs((float)$x['gain']) < 60) {
                track_meta_set($tid, ['gain' => (float)$x['gain'], 'peak' => is_numeric($x['peak'] ?? null) ? (float)$x['peak'] : null]);
            }
            if (!empty($opt['tags'])) {
                $y = (int)($x['year'] ?? 0);
                $pdo->prepare('UPDATE ' . t('tracks') . ' SET title = ?, artist = ?, album = ?, genre = ?, year = ?, track_no = ? WHERE id = ? AND user_id = ?')->execute([
                    mb_substr((string)$x['title'], 0, 255) ?: $l['title'], mb_substr((string)($x['artist'] ?? ''), 0, 255), mb_substr((string)($x['album'] ?? ''), 0, 255),
                    mb_substr((string)($x['genre'] ?? ''), 0, 100), $y > 0 && $y < 3000 ? $y : null,
                    ($n = (int)($x['track_no'] ?? 0)) > 0 && $n < 10000 ? $n : null, $tid, $uid]);
                $sum['tags']++;
            }
        }
        // playlisty – existujúci playlist s rovnakým menom a obsahom sa preskočí
        $existing = [];
        $st = $pdo->prepare('SELECT id, name FROM ' . t('playlists') . ' WHERE user_id = ?');
        $st->execute([$uid]);
        foreach ($st->fetchAll() as $p) {
            $s2 = $pdo->prepare('SELECT track_id FROM ' . t('playlist_tracks') . ' WHERE playlist_id = ? ORDER BY position, id');
            $s2->execute([$p['id']]);
            $existing[mb_strtolower($p['name'])] = array_map('intval', $s2->fetchAll(PDO::FETCH_COLUMN));
        }
        foreach ((array)($data['playlists'] ?? []) as $p) {
            $name = mb_substr(trim((string)($p['name'] ?? '')), 0, 120);
            if ($name === '') {
                continue;
            }
            $ids = [];
            foreach ((array)($p['tracks'] ?? []) as $eid) {
                if (isset($map[(int)$eid])) {
                    $ids[] = (int)$map[(int)$eid]['id'];
                }
            }
            if (isset($existing[mb_strtolower($name)])) {
                if ($existing[mb_strtolower($name)] === $ids) {
                    continue;
                }
                $name = mb_substr($name, 0, 105) . ' (obnovený)';
            }
            $pdo->prepare('INSERT INTO ' . t('playlists') . ' (user_id, name, created_at, updated_at) VALUES (?, ?, NOW(), NOW())')->execute([$uid, $name]);
            $pid = (int)$pdo->lastInsertId();
            $ins = $pdo->prepare('INSERT INTO ' . t('playlist_tracks') . ' (playlist_id, track_id, position) VALUES (?, ?, ?)');
            foreach ($ids as $i => $tid) {
                $ins->execute([$pid, $tid, $i]);
            }
            $existing[mb_strtolower($name)] = $ids;
            $sum['playlists']++;
        }
        if (!empty($opt['history'])) {
            $have = [];
            $st = $pdo->prepare('SELECT track_id, played_at FROM ' . t('history') . ' WHERE user_id = ?');
            $st->execute([$uid]);
            foreach ($st->fetchAll() as $h) {
                $have[$h['track_id'] . '|' . $h['played_at']] = true;
            }
            $ins = $pdo->prepare('INSERT INTO ' . t('history') . ' (user_id, track_id, played_at) VALUES (?, ?, ?)');
            foreach (array_slice((array)($data['history'] ?? []), -50000) as $h) {
                if (!is_array($h) || !isset($map[(int)($h[0] ?? 0)]) || !preg_match('~^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$~', (string)($h[1] ?? ''))) {
                    continue;
                }
                $tid = (int)$map[(int)$h[0]]['id'];
                if (isset($have[$tid . '|' . $h[1]])) {
                    continue;
                }
                $ins->execute([$uid, $tid, $h[1]]);
                $have[$tid . '|' . $h[1]] = true;
                $sum['history']++;
            }
        }
        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }
    if (!empty($opt['prefs']) && is_array($data['prefs'] ?? null)) {
        $prefs = $data['prefs'];
        // inteligentné playlisty a poradie nie sú viazané na ID – OK; ostatné len prenesieme
        $json = json_encode($prefs, JSON_UNESCAPED_UNICODE);
        if ($json !== false && strlen($json) <= 16000) {
            set_setting('prefs_' . $uid, $json);
            $sum['prefs'] = true;
        }
    }
    return $sum;
}

/** Bezpečný názov súboru/priečinka v ZIP-e. */
function zip_safe(string $s, string $fallback = 'Neznáme'): string
{
    $s = trim(preg_replace('~[\x00-\x1f<>:"/\\\\|?*]+~u', ' ', $s));
    $s = trim(preg_replace('~\s+~u', ' ', $s), ' .');
    return mb_substr($s !== '' ? $s : $fallback, 0, 80);
}

/** Názvy súborov v ZIP-e pre zoznam skladieb (bez duplicít). $flat = všetko v jednom priečinku. */
function zip_names(array $tracks, bool $flat): array
{
    $used = [];
    $out = [];
    foreach ($tracks as $i => $t) {
        $ext = strtolower(pathinfo((string)$t['file_name'], PATHINFO_EXTENSION)) ?: 'mp3';
        if ($flat) {
            $base = sprintf('%02d - %s', $i + 1, zip_safe(($t['artist'] !== '' ? $t['artist'] . ' - ' : '') . $t['title'], 'Skladba'));
        } else {
            $base = zip_safe($t['artist'], 'Neznámy interpret') . '/' . ($t['album'] !== '' ? zip_safe($t['album']) . '/' : '')
                . ($t['track_no'] ? sprintf('%02d ', (int)$t['track_no']) : '') . zip_safe($t['title'], 'Skladba');
        }
        $name = "$base.$ext";
        for ($n = 2; isset($used[mb_strtolower($name)]); $n++) {
            $name = "$base ($n).$ext";
        }
        $used[mb_strtolower($name)] = true;
        $out[(int)$t['id']] = $name;
    }
    return $out;
}

function m3u_text(array $tracks, array $names, string $prefix = ''): string
{
    $s = "#EXTM3U\n";
    foreach ($tracks as $t) {
        if (!isset($names[(int)$t['id']])) {
            continue;
        }
        $s .= '#EXTINF:' . (int)round((float)$t['duration']) . ',' . ($t['artist'] !== '' ? $t['artist'] . ' - ' : '') . $t['title'] . "\n" . $prefix . $names[(int)$t['id']] . "\n";
    }
    return $s;
}

/**
 * Streamovaný ZIP (bez kompresie – hudba sa už nedá zmenšiť) priamo do výstupu, bez dočasného súboru.
 * $entries = [[názov, cesta k súboru | null, obsah | null], ...]
 */
function zip_stream(string $filename, array $entries): void
{
    $dosTime = function (int $ts): array {
        $d = getdate($ts);
        return [($d['hours'] << 11) | ($d['minutes'] << 5) | intdiv($d['seconds'], 2), (max(1980, $d['year']) - 1980 << 9) | ($d['mon'] << 5) | $d['mday']];
    };
    $list = [];
    $total = 22;
    foreach ($entries as [$name, $path, $content]) {
        $size = $path !== null ? (int)@filesize($path) : strlen((string)$content);
        if ($path !== null && !is_readable($path)) {
            continue;
        }
        $nlen = strlen($name);
        $total += 30 + $nlen + $size + 46 + $nlen;
        $list[] = [$name, $path, $content, $size, $path !== null ? (int)filemtime($path) : time()];
    }
    if ($total >= 0xFFFFFFFF || count($list) >= 0xFFFF) {
        throw new HttpError('Výber je príliš veľký na jeden ZIP (limit 4 GB / 65 000 súborov). Stiahnite ho po albumoch alebo playlistoch.', 413);
    }
    @set_time_limit(0);
    while (ob_get_level()) {
        ob_end_clean();
    }
    header('Content-Type: application/zip');
    header('Content-Length: ' . $total);
    $ascii = @iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $filename);
    header('Content-Disposition: attachment; filename="' . preg_replace('~[^A-Za-z0-9._-]+~', '_', $ascii !== false && $ascii !== '' ? $ascii : 'hudba.zip') . '"; filename*=UTF-8\'\'' . rawurlencode($filename));
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    $central = '';
    $offset = 0;
    foreach ($list as [$name, $path, $content, $size, $mtime]) {
        $crc = $path !== null ? (int)hexdec(hash_file('crc32b', $path)) : crc32((string)$content);
        [$tm, $dt] = $dosTime($mtime);
        $head = pack('VvvvvvVVVvv', 0x04034b50, 20, 0x0800, 0, $tm, $dt, $crc, $size, $size, strlen($name), 0) . $name;
        echo $head;
        if ($path !== null) {
            $fp = fopen($path, 'rb');
            while (!feof($fp)) {
                echo fread($fp, 262144);
                flush();
                if (connection_aborted()) {
                    fclose($fp);
                    exit;
                }
            }
            fclose($fp);
        } else {
            echo $content;
        }
        $central .= pack('VvvvvvvVVVvvvvvVV', 0x02014b50, 20, 20, 0x0800, 0, $tm, $dt, $crc, $size, $size, strlen($name), 0, 0, 0, 0, 0, $offset) . $name;
        $offset += strlen($head) + $size;
    }
    echo $central;
    echo pack('VvvvvVVv', 0x06054b50, 0, 0, count($list), count($list), strlen($central), $offset, 0);
    flush();
    exit;
}

/** SQL záloha všetkých tabuliek aplikácie (gzip, ak je k dispozícii zlib), streamovaná priamo do výstupu. */
function db_dump_stream(): void
{
    @set_time_limit(0);
    while (ob_get_level()) {
        ob_end_clean();
    }
    $gz = function_exists('deflate_init') ? deflate_init(ZLIB_ENCODING_GZIP, ['level' => 6]) : null;
    $file = 'player-db-' . date('Y-m-d-His') . '.sql' . ($gz ? '.gz' : '');
    header('Content-Type: ' . ($gz ? 'application/gzip' : 'application/sql; charset=utf-8'));
    header('Content-Disposition: attachment; filename="' . $file . '"');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    $out = function (string $s, bool $end = false) use ($gz) {
        echo $gz ? deflate_add($gz, $s, $end ? ZLIB_FINISH : ZLIB_NO_FLUSH) : $s;
    };
    $pdo = db();
    $pdo->setAttribute(PDO::MYSQL_ATTR_USE_BUFFERED_QUERY, false);
    $out("-- Player " . PLAYER_VERSION . " – záloha databázy " . date('c') . "\n-- Obnova: importujte tento súbor (napr. cez phpMyAdmin) do prázdnej databázy alebo databázy s rovnakými tabuľkami.\n"
        . "SET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS = 0;\n\n");
    foreach (player_table_names() as $name) {
        $table = t($name);
        try {
            $sc = $pdo->query('SHOW CREATE TABLE ' . $table);
            $create = $sc->fetch(PDO::FETCH_NUM)[1] ?? null;
            $sc->closeCursor();
        } catch (Throwable $e) {
            continue;
        }
        if (!$create) {
            continue;
        }
        $out("DROP TABLE IF EXISTS $table;\n$create;\n\n");
        $st = $pdo->query('SELECT * FROM ' . $table, PDO::FETCH_ASSOC);
        $batch = [];
        $cols = null;
        while ($row = $st->fetch()) {
            $cols ??= '(`' . implode('`, `', array_keys($row)) . '`)';
            $batch[] = '(' . implode(', ', array_map(fn($v) => $v === null ? 'NULL' : $pdo->quote((string)$v), $row)) . ')';
            if (count($batch) >= 200) {
                $out("INSERT INTO $table $cols VALUES\n" . implode(",\n", $batch) . ";\n");
                $batch = [];
            }
        }
        if ($batch) {
            $out("INSERT INTO $table $cols VALUES\n" . implode(",\n", $batch) . ";\n");
        }
        $st->closeCursor();
        $out("\n");
        flush();
    }
    $out("SET FOREIGN_KEY_CHECKS = 1;\n", true);
    flush();
    exit;
}
