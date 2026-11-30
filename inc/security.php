<?php
/** Bezpečnostné kontroly pre administráciu a diagnostiku. */
declare(strict_types=1);

require_once __DIR__ . '/webauthn.php';

/** Je priečinok s dátami (hudba, sessions, zálohy) mimo webového koreňa aplikácie? */
function storage_outside_root(): bool
{
    $root = rtrim(str_replace('\\', '/', (string)realpath(PLAYER_ROOT)), '/') . '/';
    $st = rtrim(str_replace('\\', '/', (string)realpath(PLAYER_STORAGE)), '/') . '/';
    return !str_starts_with($st, $root);
}

/**
 * Overí, či sa dá súbor z priečinka storage/ stiahnuť cez web (napr. na Nginx sa .htaccess ignoruje).
 * Server sám sebe pošle požiadavku na dočasný testovací súbor. Výsledok sa pamätá 1 deň.
 * Vráti ['state' => outside|safe|exposed|unknown, 'url' => ..., 'time' => ...].
 */
function storage_exposure(bool $force = false): array
{
    if (storage_outside_root()) {
        return ['state' => 'outside', 'url' => '', 'time' => time()];
    }
    $cached = json_decode((string)setting('storage_probe', ''), true);
    if (!$force && is_array($cached) && time() - (int)($cached['time'] ?? 0) < 86400) {
        return $cached;
    }
    $dir = PLAYER_STORAGE . '/tmp';
    if (!is_dir($dir)) {
        @mkdir($dir, 0775, true);
    }
    $name = 'probe-' . bin2hex(random_bytes(6)) . '.txt';
    $token = bin2hex(random_bytes(16));
    $origin = webauthn_pinned_origin() ?? WebAuthn::requestOrigin();
    $url = $origin . base_path() . 'storage/tmp/' . $name;
    $state = 'unknown';
    if (@file_put_contents($dir . '/' . $name, $token) !== false && function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => false, CURLOPT_CONNECTTIMEOUT => 3, CURLOPT_TIMEOUT => 5,
            CURLOPT_HTTPHEADER => ['User-Agent: Player-SelfCheck']]);
        $body = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        curl_close($ch);
        if ($code > 0) {
            $state = ($code === 200 && is_string($body) && str_contains($body, $token)) ? 'exposed' : 'safe';
        }
    }
    @unlink($dir . '/' . $name);
    $res = ['state' => $state, 'url' => $origin . base_path() . 'storage/', 'time' => time()];
    set_setting('storage_probe', json_encode($res));
    return $res;
}

function storage_exposure_html(array $r): string
{
    $bp = base_path();
    switch ($r['state']) {
        case 'outside':
            return '<span class="text-success"><i class="bi bi-check-circle"></i> Dáta sú mimo webového koreňa – z webu nie sú dostupné.</span>';
        case 'safe':
            return '<span class="text-success"><i class="bi bi-check-circle"></i> Priečinok <code>storage/</code> nie je dostupný z webu.</span>';
        case 'exposed':
            return '<span class="text-danger fw-semibold"><i class="bi bi-exclamation-octagon"></i> POZOR: súbory v <code>storage/</code> sa dajú stiahnuť z webu!</span>'
                . '<br><span class="small">Na Nginx pridajte do konfigurácie servera: <code>location ^~ ' . e($bp) . 'storage/ { deny all; }</code> '
                . 'alebo v <code>config.php</code> nastavte <code>\'storage_path\' => \'/cesta/mimo/webu\'</code> a priečinok tam presuňte.</span>';
        default:
            return '<span class="text-warning"><i class="bi bi-question-circle"></i> Nedalo sa overiť automaticky (server sa nevie pripojiť sám na seba).</span>'
                . '<br><span class="small">Skúste otvoriť <code>' . e($r['url'] ?: $bp . 'storage/') . 'install.lock</code> – správne má zobraziť chybu 403/404.</span>';
    }
}
