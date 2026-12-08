<?php
/** Upratovacie úlohy pre administráciu. Každá úloha má náhľad (count/size) a spustenie (vráti počet). */
declare(strict_types=1);

/** Súbory hudby na disku, ku ktorým neexistuje záznam v DB. */
function orphan_music_files(): array
{
    $known = array_flip(db()->query('SELECT file_name FROM ' . t('tracks'))->fetchAll(PDO::FETCH_COLUMN));
    $out = [];
    if (!is_dir(music_dir())) {
        return $out;
    }
    $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator(music_dir(), FilesystemIterator::SKIP_DOTS));
    foreach ($it as $f) {
        if (!$f->isFile() || $f->getFilename()[0] === '.') {
            continue;
        }
        $rel = ltrim(str_replace('\\', '/', substr($f->getPathname(), strlen(music_dir()))), '/');
        if (!isset($known[$rel])) {
            $out[] = $f->getPathname();
        }
    }
    return $out;
}

function missing_file_tracks(): array
{
    $ids = [];
    foreach (db()->query('SELECT id, file_name FROM ' . t('tracks')) as $r) {
        if (!is_file(music_dir() . '/' . $r['file_name'])) {
            $ids[] = (int)$r['id'];
        }
    }
    return $ids;
}

function orphan_covers(): array
{
    $used = array_flip(array_filter(db()->query('SELECT DISTINCT cover FROM ' . t('tracks') . ' WHERE cover IS NOT NULL')->fetchAll(PDO::FETCH_COLUMN)));
    $out = [];
    foreach (glob(cover_dir() . '/*.jpg') ?: [] as $f) {
        if (!isset($used[basename($f)])) {
            $out[] = $f;
        }
    }
    return $out;
}

function old_files(string $dir, int $maxAge, string $pattern = '*'): array
{
    $out = [];
    foreach (glob($dir . '/' . $pattern) ?: [] as $f) {
        if (is_file($f) && basename($f)[0] !== '.' && filemtime($f) < time() - $maxAge) {
            $out[] = $f;
        }
    }
    return $out;
}

function files_size(array $files): float
{
    return (float)array_sum(array_map(fn($f) => @filesize($f) ?: 0, $files));
}

function unlink_all(array $files): int
{
    $n = 0;
    foreach ($files as $f) {
        $n += @unlink($f) ? 1 : 0;
    }
    return $n;
}

function empty_music_dirs(): array
{
    $out = [];
    foreach (glob(music_dir() . '/*', GLOB_ONLYDIR) ?: [] as $d) {
        if (count(scandir($d)) === 2) {
            $out[] = $d;
        }
    }
    return $out;
}

function cleanup_tasks(): array
{
    $sessLife = (int)ini_get('session.gc_maxlifetime') ?: 1209600;
    return [
        'orphan_music' => [
            'label' => 'Osirelé hudobné súbory',
            'desc' => 'Súbory v storage/music, ku ktorým neexistuje skladba v databáze (napr. po prerušenom uploade).',
            'preview' => function () { $f = orphan_music_files(); return ['count' => count($f), 'size' => files_size($f)]; },
            'run' => fn() => unlink_all(orphan_music_files()),
        ],
        'missing_files' => [
            'label' => 'Skladby bez súboru',
            'desc' => 'Záznamy v databáze, ktorých súbor na disku už neexistuje.',
            'preview' => fn() => ['count' => count(missing_file_tracks())],
            'run' => function () {
                $ids = missing_file_tracks();
                foreach ($ids as $id) {
                    delete_track($id, null);
                }
                return count($ids);
            },
        ],
        'orphan_covers' => [
            'label' => 'Nepoužívané obaly albumov',
            'desc' => 'Obrázky v storage/covers, ktoré už nepatria žiadnej skladbe.',
            'preview' => function () { $f = orphan_covers(); return ['count' => count($f), 'size' => files_size($f)]; },
            'run' => fn() => unlink_all(orphan_covers()),
        ],
        'note_images' => [
            'label' => 'Nepoužívané obrázky z poznámok',
            'desc' => 'Obrázky v storage/notes, ktoré už nie sú v žiadnej poznámke (staršie ako 1 hodina).',
            'preview' => function () { require_once __DIR__ . '/notes.php'; $f = orphan_note_images(); return ['count' => count($f), 'size' => files_size($f)]; },
            'run' => function () { require_once __DIR__ . '/notes.php'; return unlink_all(orphan_note_images()); },
        ],
        'tmp' => [
            'label' => 'Dočasné súbory',
            'desc' => 'Súbory v storage/tmp staršie ako 1 hodina.',
            'preview' => function () { $f = old_files(PLAYER_STORAGE . '/tmp', 3600); return ['count' => count($f), 'size' => files_size($f)]; },
            'run' => fn() => unlink_all(old_files(PLAYER_STORAGE . '/tmp', 3600)),
        ],
        'sessions' => [
            'label' => 'Expirované session',
            'desc' => 'Staré súbory prihlásení v storage/sessions (len tejto aplikácie, iné aplikácie na serveri sa nedotkne).',
            'preview' => function () use ($sessLife) { $f = old_files(PLAYER_STORAGE . '/sessions', $sessLife, 'sess_*'); return ['count' => count($f), 'size' => files_size($f)]; },
            'run' => fn() => unlink_all(old_files(PLAYER_STORAGE . '/sessions', $sessLife, 'sess_*')),
        ],
        'empty_dirs' => [
            'label' => 'Prázdne priečinky',
            'desc' => 'Prázdne priečinky používateľov v storage/music.',
            'preview' => fn() => ['count' => count(empty_music_dirs())],
            'run' => function () { $n = 0; foreach (empty_music_dirs() as $d) { $n += @rmdir($d) ? 1 : 0; } return $n; },
        ],
        'login_attempts' => [
            'label' => 'Staré pokusy o prihlásenie',
            'desc' => 'Záznamy prihlásení staršie ako 30 dní.',
            'preview' => fn() => ['count' => (int)db()->query('SELECT COUNT(*) FROM ' . t('login_attempts') . ' WHERE attempted_at < NOW() - INTERVAL 30 DAY')->fetchColumn()],
            'run' => fn() => db()->exec('DELETE FROM ' . t('login_attempts') . ' WHERE attempted_at < NOW() - INTERVAL 30 DAY'),
        ],
        'password_resets' => [
            'label' => 'Staré žiadosti o obnovu hesla',
            'desc' => 'Použité alebo expirované odkazy na obnovenie hesla staršie ako 7 dní.',
            'preview' => fn() => ['count' => (int)db()->query('SELECT COUNT(*) FROM ' . t('password_resets') . ' WHERE created_at < NOW() - INTERVAL 7 DAY')->fetchColumn()],
            'run' => fn() => db()->exec('DELETE FROM ' . t('password_resets') . ' WHERE created_at < NOW() - INTERVAL 7 DAY'),
        ],
        'email_tokens' => [
            'label' => 'Staré e-mailové odkazy',
            'desc' => 'Použité alebo expirované odkazy na overenie e-mailu a prihlásenie odkazom staršie ako 7 dní, staré značky upozornení na zablokovaný účet a neaktívne zariadenia diaľkového ovládania.',
            'preview' => fn() => ['count' => (int)db()->query('SELECT COUNT(*) FROM ' . t('email_tokens') . ' WHERE created_at < NOW() - INTERVAL 7 DAY')->fetchColumn()
                + (int)db()->query('SELECT COUNT(*) FROM ' . t('settings') . " WHERE k LIKE 'lock\\_notified\\_%'")->fetchColumn()
                + (int)db()->query('SELECT COUNT(*) FROM ' . t('remote_devices') . ' WHERE seen_at < NOW() - INTERVAL 30 DAY')->fetchColumn()],
            'run' => function () {
                db()->exec('DELETE FROM ' . t('email_tokens') . ' WHERE created_at < NOW() - INTERVAL 7 DAY');
                db()->prepare('DELETE FROM ' . t('settings') . " WHERE k LIKE 'lock\\_notified\\_%' AND CAST(v AS UNSIGNED) < ?")->execute([time() - 3600]);
                db()->exec('DELETE FROM ' . t('remote_devices') . ' WHERE seen_at < NOW() - INTERVAL 30 DAY');
            },
        ],
        'history' => [
            'label' => 'Stará história počúvania',
            'desc' => 'Záznamy histórie staršie ako 1 rok (počty prehratí pri skladbách zostanú).',
            'preview' => fn() => ['count' => (int)db()->query('SELECT COUNT(*) FROM ' . t('history') . ' WHERE played_at < NOW() - INTERVAL 1 YEAR')->fetchColumn()],
            'run' => fn() => db()->exec('DELETE FROM ' . t('history') . ' WHERE played_at < NOW() - INTERVAL 1 YEAR'),
        ],
        'admin_log' => [
            'label' => 'Starý záznam administrácie',
            'desc' => 'Záznamy administrátorských akcií staršie ako 1 rok.',
            'preview' => fn() => ['count' => (int)db()->query('SELECT COUNT(*) FROM ' . t('admin_log') . ' WHERE created_at < NOW() - INTERVAL 1 YEAR')->fetchColumn()],
            'run' => fn() => db()->exec('DELETE FROM ' . t('admin_log') . ' WHERE created_at < NOW() - INTERVAL 1 YEAR'),
        ],
        'empty_playlists' => [
            'label' => 'Prázdne playlisty',
            'desc' => 'Playlisty bez jedinej skladby, ktoré sa nezmenili 30 dní.',
            'preview' => fn() => ['count' => (int)db()->query('SELECT COUNT(*) FROM ' . t('playlists') . ' p WHERE NOT EXISTS (SELECT 1 FROM ' . t('playlist_tracks') . ' pt WHERE pt.playlist_id = p.id) AND p.updated_at < NOW() - INTERVAL 30 DAY')->fetchColumn()],
            'run' => fn() => db()->exec('DELETE p FROM ' . t('playlists') . ' p WHERE NOT EXISTS (SELECT 1 FROM ' . t('playlist_tracks') . ' pt WHERE pt.playlist_id = p.id) AND p.updated_at < NOW() - INTERVAL 30 DAY'),
        ],
        'durations' => [
            'label' => 'Doplniť chýbajúce dĺžky skladieb',
            'desc' => 'Pomocou ffprobe dopočíta dĺžku skladieb, ktoré ju nemajú.' . (ffmpeg_path() ? '' : ' (nedostupné – na serveri nie je ffmpeg)'),
            'preview' => fn() => ['count' => ffmpeg_path() ? (int)db()->query('SELECT COUNT(*) FROM ' . t('tracks') . ' WHERE duration = 0')->fetchColumn() : 0],
            'run' => function () {
                if (!ffmpeg_path()) {
                    return 0;
                }
                $n = 0;
                $up = db()->prepare('UPDATE ' . t('tracks') . ' SET duration = ? WHERE id = ?');
                foreach (db()->query('SELECT id, file_name FROM ' . t('tracks') . ' WHERE duration = 0')->fetchAll() as $r) {
                    $info = ffprobe_info(music_dir() . '/' . $r['file_name']);
                    if (!empty($info['duration'])) {
                        $up->execute([round($info['duration'], 2), $r['id']]);
                        $n++;
                    }
                }
                return $n;
            },
        ],
        'optimize' => [
            'label' => 'Optimalizovať tabuľky',
            'desc' => 'Spustí OPTIMIZE TABLE na všetkých tabuľkách s prefixom player_ (uvoľní miesto po mazaní).',
            'preview' => fn() => ['count' => 0],
            'run' => function () {
                $n = 0;
                foreach (player_table_names() as $tn) {
                    try {
                        db()->query('OPTIMIZE TABLE ' . t($tn))->fetchAll();
                        $n++;
                    } catch (Throwable $e) {
                    }
                }
                return $n;
            },
        ],
        'install_file' => [
            'label' => 'Zmazať install.php',
            'desc' => 'Inštalátor je zamknutý, ale po inštalácii ho je bezpečnejšie úplne odstrániť.',
            'preview' => fn() => ['count' => is_file(PLAYER_ROOT . '/install.php') ? 1 : 0],
            'run' => fn() => is_file(PLAYER_ROOT . '/install.php') && @unlink(PLAYER_ROOT . '/install.php') ? 1 : 0,
        ],
    ];
}

function cleanup_preview(): array
{
    $out = [];
    foreach (cleanup_tasks() as $k => $task) {
        try {
            $p = $task['preview']();
        } catch (Throwable $e) {
            $p = ['count' => 0];
        }
        $out[$k] = $p + ['label' => $task['label'], 'desc' => $task['desc']];
    }
    return $out;
}
