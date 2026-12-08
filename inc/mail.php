<?php
/**
 * Odosielanie e-mailov (obnova hesla, upozornenia).
 * Spôsob: SMTP (vlastný jednoduchý klient – SSL/STARTTLS + AUTH LOGIN) alebo PHP mail().
 * Heslo k SMTP je v databáze zašifrované kľúčom odvodeným zo „secret“ v config.php.
 */
declare(strict_types=1);

function mail_conf(): array
{
    return [
        'on' => setting('mail_on', '0') === '1',
        'method' => setting('mail_method', 'mail') === 'smtp' ? 'smtp' : 'mail',
        'from' => (string)setting('mail_from', ''),
        'from_name' => (string)setting('mail_from_name', player_config()['app_name'] ?? 'Player'),
        'host' => (string)setting('mail_smtp_host', ''),
        'port' => (int)setting('mail_smtp_port', '587'),
        'secure' => in_array(setting('mail_smtp_secure', 'tls'), ['ssl', 'tls', 'none'], true) ? (string)setting('mail_smtp_secure', 'tls') : 'tls',
        'user' => (string)setting('mail_smtp_user', ''),
        'has_pass' => (string)setting('mail_smtp_pass', '') !== '',
        'app_url' => (string)setting('mail_app_url', ''),
    ];
}

/** Obnova hesla e-mailom je zapnutá a nastavená (odosielateľ + adresa aplikácie). */
function mail_enabled(): bool
{
    $c = mail_conf();
    return $c['on'] && filter_var($c['from'], FILTER_VALIDATE_EMAIL) && app_public_url() !== null
        && ($c['method'] === 'mail' || $c['host'] !== '');
}

/**
 * Verejná adresa aplikácie pre odkazy v e-mailoch. Nikdy sa neberie z hlavičky Host požiadavky
 * (útočník by si inak mohol nechať poslať odkaz na svoju doménu a ukradnúť token).
 */
function app_public_url(): ?string
{
    foreach ([player_config()['app_url'] ?? '', setting('mail_app_url', '')] as $u) {
        $u = trim((string)$u);
        if ($u !== '' && preg_match('#^https?://[^/\s]+#i', $u)) {
            return rtrim($u, '/') . '/';
        }
    }
    return null;
}

function mail_key(): string
{
    return hash('sha256', 'player-mail|' . (string)(player_config()['secret'] ?? '') . '|' . (player_config()['session_name'] ?? ''), true);
}

function mail_secret_encrypt(string $plain): string
{
    if ($plain === '') {
        return '';
    }
    $iv = random_bytes(12);
    $tag = '';
    $c = openssl_encrypt($plain, 'aes-256-gcm', mail_key(), OPENSSL_RAW_DATA, $iv, $tag);
    return 'g1:' . base64_encode($iv . $tag . $c);
}

function mail_secret_decrypt(string $enc): string
{
    if (!str_starts_with($enc, 'g1:')) {
        return '';
    }
    $raw = base64_decode(substr($enc, 3), true);
    if ($raw === false || strlen($raw) < 29) {
        return '';
    }
    $p = openssl_decrypt(substr($raw, 28), 'aes-256-gcm', mail_key(), OPENSSL_RAW_DATA, substr($raw, 0, 12), substr($raw, 12, 16));
    return $p === false ? '' : $p;
}

function mail_header_encode(string $s): string
{
    $s = str_replace(["\r", "\n"], ' ', $s);
    return preg_match('/[^\x20-\x7e]/', $s) ? '=?UTF-8?B?' . base64_encode($s) . '?=' : $s;
}

/**
 * Pošle e-mail (text + HTML). Pri chybe vyhodí RuntimeException s popisom (pre test v administrácii).
 */
function send_mail(string $to, string $subject, string $text, ?string $html = null): void
{
    $c = mail_conf();
    if (!filter_var($to, FILTER_VALIDATE_EMAIL)) {
        throw new RuntimeException('Neplatná adresa príjemcu.');
    }
    if (!filter_var($c['from'], FILTER_VALIDATE_EMAIL)) {
        throw new RuntimeException('Nie je nastavená adresa odosielateľa.');
    }
    $domain = substr(strrchr($c['from'], '@'), 1);
    $boundary = 'b' . bin2hex(random_bytes(12));
    $headers = [
        'From' => mail_header_encode($c['from_name']) . ' <' . $c['from'] . '>',
        'Reply-To' => $c['from'],
        'Date' => date('r'),
        'Message-ID' => '<' . bin2hex(random_bytes(16)) . '@' . $domain . '>',
        'MIME-Version' => '1.0',
        'Auto-Submitted' => 'auto-generated',
    ];
    $part = fn(string $type, string $body) => "Content-Type: $type; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" . rtrim(chunk_split(base64_encode($body), 76, "\r\n")) . "\r\n";
    if ($html !== null) {
        $headers['Content-Type'] = 'multipart/alternative; boundary="' . $boundary . '"';
        $body = "--$boundary\r\n" . $part('text/plain', $text) . "--$boundary\r\n" . $part('text/html', $html) . "--$boundary--\r\n";
    } else {
        $headers['Content-Type'] = 'text/plain; charset=UTF-8';
        $headers['Content-Transfer-Encoding'] = 'base64';
        $body = rtrim(chunk_split(base64_encode($text), 76, "\r\n")) . "\r\n";
    }
    $subj = mail_header_encode($subject);

    if ($c['method'] === 'mail') {
        if (!function_exists('mail')) {
            throw new RuntimeException('Funkcia mail() je na serveri vypnutá – použite SMTP.');
        }
        $h = '';
        foreach ($headers as $k => $v) {
            $h .= "$k: $v\r\n";
        }
        if (!@mail($to, $subj, $body, rtrim($h), '-f' . $c['from'])) {
            if (!@mail($to, $subj, $body, rtrim($h))) {
                throw new RuntimeException('Server e-mail neprijal (mail() vrátil chybu). Skúste SMTP.');
            }
        }
        return;
    }
    $h = 'To: ' . $to . "\r\nSubject: " . $subj . "\r\n";
    foreach ($headers as $k => $v) {
        $h .= "$k: $v\r\n";
    }
    smtp_send($c, $to, $h . "\r\n" . $body);
}

/** Minimálny SMTP klient. */
function smtp_send(array $c, string $to, string $data): void
{
    $host = $c['host'];
    $port = $c['port'] ?: ($c['secure'] === 'ssl' ? 465 : 587);
    $ctx = stream_context_create(['ssl' => ['verify_peer' => true, 'verify_peer_name' => true, 'peer_name' => $host]]);
    $err = 0;
    $errstr = '';
    $fp = @stream_socket_client(($c['secure'] === 'ssl' ? 'ssl://' : 'tcp://') . $host . ':' . $port, $err, $errstr, 15, STREAM_CLIENT_CONNECT, $ctx);
    if (!$fp) {
        throw new RuntimeException("Nepodarilo sa pripojiť na SMTP $host:$port ($errstr).");
    }
    stream_set_timeout($fp, 20);
    $read = function () use ($fp): array {
        $lines = '';
        while (($l = fgets($fp, 1024)) !== false) {
            $lines .= $l;
            if (strlen($l) < 4 || $l[3] !== '-') {
                break;
            }
        }
        return [(int)substr($lines, 0, 3), trim($lines)];
    };
    $cmd = function (string $line, array $ok, string $what) use ($fp, $read): string {
        if ($line !== '') {
            fwrite($fp, $line . "\r\n");
        }
        [$code, $msg] = $read();
        if (!in_array($code, $ok, true)) {
            throw new RuntimeException("SMTP chyba pri „{$what}“: " . mb_substr($msg, 0, 200));
        }
        return $msg;
    };
    try {
        $cmd('', [220], 'pripojenie');
        $me = preg_replace('/[^A-Za-z0-9.-]/', '', (string)(parse_url((string)app_public_url(), PHP_URL_HOST) ?: 'localhost')) ?: 'localhost';
        $ehlo = $cmd('EHLO ' . $me, [250], 'EHLO');
        if ($c['secure'] === 'tls') {
            if (stripos($ehlo, 'STARTTLS') === false) {
                throw new RuntimeException('SMTP server nepodporuje STARTTLS – skúste zabezpečenie SSL (port 465).');
            }
            $cmd('STARTTLS', [220], 'STARTTLS');
            if (!@stream_socket_enable_crypto($fp, true, STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT | (defined('STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT') ? STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT : 0))) {
                throw new RuntimeException('Nepodarilo sa zapnúť šifrovanie TLS (certifikát servera?).');
            }
            $cmd('EHLO ' . $me, [250], 'EHLO');
        }
        if ($c['user'] !== '') {
            $pass = mail_secret_decrypt((string)setting('mail_smtp_pass', ''));
            $cmd('AUTH LOGIN', [334], 'prihlásenie');
            $cmd(base64_encode($c['user']), [334], 'prihlásenie (meno)');
            $cmd(base64_encode($pass), [235], 'prihlásenie (heslo)');
        }
        $cmd('MAIL FROM:<' . $c['from'] . '>', [250], 'odosielateľ');
        $cmd('RCPT TO:<' . $to . '>', [250, 251], 'príjemca');
        $cmd('DATA', [354], 'DATA');
        $data = preg_replace('/^\./m', '..', str_replace(["\r\n", "\n"], ["\n", "\r\n"], $data));
        $cmd($data . "\r\n.", [250], 'odoslanie');
        @fwrite($fp, "QUIT\r\n");
    } finally {
        fclose($fp);
    }
}

/** Jednoduchá HTML šablóna e-mailu s tlačidlom. */
function mail_html(string $title, string $intro, ?string $btnText = null, ?string $btnUrl = null, string $outro = ''): string
{
    $app = e(player_config()['app_name'] ?? 'Player');
    $btn = $btnUrl ? '<p style="margin:24px 0"><a href="' . e($btnUrl) . '" style="background:#7c5cff;color:#fff;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:600;display:inline-block">' . e((string)$btnText) . '</a></p>'
        . '<p style="font-size:13px;color:#666">Ak tlačidlo nefunguje, skopírujte do prehliadača:<br><span style="word-break:break-all">' . e($btnUrl) . '</span></p>' : '';
    return '<!doctype html><html><body style="margin:0;background:#f4f4f7;font-family:Segoe UI,Roboto,Arial,sans-serif;color:#222">'
        . '<div style="max-width:520px;margin:0 auto;padding:24px"><div style="background:#fff;border-radius:14px;padding:28px">'
        . '<div style="font-weight:700;font-size:18px;margin-bottom:16px">♫ ' . $app . '</div>'
        . '<h1 style="font-size:20px;margin:0 0 12px">' . e($title) . '</h1>'
        . '<p style="line-height:1.5">' . nl2br(e($intro)) . '</p>' . $btn
        . ($outro !== '' ? '<p style="font-size:13px;color:#666;line-height:1.5">' . nl2br(e($outro)) . '</p>' : '')
        . '</div></div></body></html>';
}

// ---------------------------------------------------------------- obnova hesla

const RESET_TTL_MIN = 60;

/**
 * Požiadavka na obnovu hesla. Vždy sa správa rovnako (neprezradí, či účet existuje).
 * Limity: 5 žiadostí za hodinu z jednej IP, 3 za hodinu na jeden účet.
 */
function password_reset_request(string $login): void
{
    $login = trim($login);
    $T = t('password_resets');
    $st = db()->prepare("SELECT COUNT(*) FROM $T WHERE ip = ? AND created_at > NOW() - INTERVAL 1 HOUR");
    $st->execute([client_ip()]);
    $ipCount = (int)$st->fetchColumn();
    // záznam aj bez účtu (kvôli limitu z IP)
    if ($ipCount >= 5 || $login === '') {
        return;
    }
    $st = db()->prepare('SELECT id, username, email, email_verified FROM ' . t('users') . ' WHERE username = ? OR email = ? LIMIT 1');
    $st->execute([$login, $login]);
    $u = $st->fetch();
    // len na overený e-mail (aby odkaz nešiel na adresu s preklepom)
    if (!$u || !(int)$u['email_verified'] || !filter_var((string)$u['email'], FILTER_VALIDATE_EMAIL)) {
        db()->prepare("INSERT INTO $T (user_id, token_hash, ip, created_at, expires_at) VALUES (NULL, ?, ?, NOW(), NOW())")
            ->execute([hash('sha256', random_bytes(16)), client_ip()]);
        return;
    }
    $st = db()->prepare("SELECT COUNT(*) FROM $T WHERE user_id = ? AND created_at > NOW() - INTERVAL 1 HOUR");
    $st->execute([$u['id']]);
    if ((int)$st->fetchColumn() >= 3) {
        return;
    }
    $token = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
    db()->prepare("INSERT INTO $T (user_id, token_hash, ip, created_at, expires_at) VALUES (?, ?, ?, NOW(), NOW() + INTERVAL " . RESET_TTL_MIN . ' MINUTE)')
        ->execute([$u['id'], hash('sha256', $token), client_ip()]);
    $url = app_public_url() . 'reset.php?token=' . $token;
    $app = player_config()['app_name'] ?? 'Player';
    $intro = "Dobrý deň, {$u['username']},\n\nniekto (pravdepodobne vy) požiadal o obnovenie hesla k účtu v aplikácii $app. Nové heslo si nastavíte cez odkaz nižšie. Odkaz platí " . RESET_TTL_MIN . ' minút a dá sa použiť len raz.';
    $outro = "Ak ste o obnovu nežiadali, e-mail ignorujte – heslo ostane bez zmeny.\nŽiadosť prišla z IP adresy " . client_ip() . '.';
    try {
        send_mail((string)$u['email'], "Obnovenie hesla – $app", $intro . "\n\n" . $url . "\n\n" . $outro, mail_html('Obnovenie hesla', $intro, 'Nastaviť nové heslo', $url, $outro));
    } catch (Throwable $e) {
        error_log('[player] e-mail na obnovu hesla sa nepodarilo poslať: ' . $e->getMessage());
    }
}

/** Platný (nepoužitý, neexpirovaný) token → riadok s user_id, inak null. */
function password_reset_find(string $token): ?array
{
    if (!preg_match('/^[A-Za-z0-9_-]{40,60}$/', $token)) {
        return null;
    }
    $st = db()->prepare('SELECT r.id, r.user_id, u.username, u.email FROM ' . t('password_resets') . ' r JOIN ' . t('users') . ' u ON u.id = r.user_id
        WHERE r.token_hash = ? AND r.used_at IS NULL AND r.expires_at > NOW() LIMIT 1');
    $st->execute([hash('sha256', $token)]);
    return $st->fetch() ?: null;
}

/** Nastaví nové heslo, zneplatní všetky odkazy aj prihlásenia používateľa a pošle upozornenie. */
function password_reset_complete(array $r, string $password): void
{
    $uid = (int)$r['user_id'];
    db()->prepare('UPDATE ' . t('users') . ' SET password_hash = ? WHERE id = ?')->execute([password_hash($password, PASSWORD_DEFAULT), $uid]);
    db()->prepare('UPDATE ' . t('password_resets') . ' SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL')->execute([$uid]);
    sessions_revoke_user($uid);
    // odomknúť účet zablokovaný kvôli neúspešným pokusom
    db()->prepare('DELETE FROM ' . t('login_attempts') . ' WHERE username = ? AND success = 0')->execute([mb_substr((string)$r['username'], 0, 64)]);
    if (filter_var((string)$r['email'], FILTER_VALIDATE_EMAIL)) {
        $app = player_config()['app_name'] ?? 'Player';
        $intro = "Dobrý deň, {$r['username']},\n\nheslo k vášmu účtu v aplikácii $app bolo práve zmenené cez odkaz na obnovenie hesla. Všetky zariadenia boli odhlásené.";
        $outro = 'Ak ste to neboli vy, okamžite si heslo obnovte znova a kontaktujte správcu. IP adresa: ' . client_ip() . '.';
        try {
            send_mail((string)$r['email'], "Heslo bolo zmenené – $app", $intro . "\n\n" . $outro, mail_html('Heslo bolo zmenené', $intro, null, null, $outro));
        } catch (Throwable $e) {
            error_log('[player] upozornenie o zmene hesla sa nepodarilo poslať: ' . $e->getMessage());
        }
    }
}
