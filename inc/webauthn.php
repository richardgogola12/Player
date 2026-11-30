<?php
/**
 * Minimalistická serverová časť WebAuthn (passkeys / odtlačok prsta / Face ID / Windows Hello).
 * Podporuje algoritmy ES256 (-7) a RS256 (-257), attestation "none".
 * Bez externých knižníc, potrebuje len rozšírenie openssl.
 */
declare(strict_types=1);

function b64u_enc(string $bin): string
{
    return rtrim(strtr(base64_encode($bin), '+/', '-_'), '=');
}

function b64u_dec(string $s): string
{
    $s = strtr($s, '-_', '+/');
    $pad = strlen($s) % 4;
    if ($pad) {
        $s .= str_repeat('=', 4 - $pad);
    }
    $out = base64_decode($s, true);
    if ($out === false) {
        throw new RuntimeException('Neplatné base64url dáta');
    }
    return $out;
}

/** Jednoduchý CBOR dekodér (RFC 8949) – len to, čo WebAuthn potrebuje. */
final class Cbor
{
    public static function decode(string $data, int &$offset = 0)
    {
        if ($offset >= strlen($data)) {
            throw new RuntimeException('CBOR: neočakávaný koniec dát');
        }
        $ib = ord($data[$offset++]);
        $major = $ib >> 5;
        $info = $ib & 0x1f;

        if ($major === 7) {
            switch ($info) {
                case 20: return false;
                case 21: return true;
                case 22: case 23: return null;
                case 25: $v = unpack('n', substr($data, $offset, 2))[1]; $offset += 2; return self::half($v);
                case 26: $v = unpack('G', substr($data, $offset, 4))[1]; $offset += 4; return $v;
                case 27: $v = unpack('E', substr($data, $offset, 8))[1]; $offset += 8; return $v;
                default: throw new RuntimeException('CBOR: nepodporovaná jednoduchá hodnota');
            }
        }

        $len = self::length($data, $offset, $info);
        switch ($major) {
            case 0: return $len;
            case 1: return -1 - $len;
            case 2:
            case 3:
                $v = substr($data, $offset, $len);
                if (strlen($v) !== $len) {
                    throw new RuntimeException('CBOR: krátky reťazec');
                }
                $offset += $len;
                return $v;
            case 4:
                $arr = [];
                for ($i = 0; $i < $len; $i++) {
                    $arr[] = self::decode($data, $offset);
                }
                return $arr;
            case 5:
                $map = [];
                for ($i = 0; $i < $len; $i++) {
                    $k = self::decode($data, $offset);
                    $map[$k] = self::decode($data, $offset);
                }
                return $map;
            case 6:
                return self::decode($data, $offset); // tag – ignorujeme
        }
        throw new RuntimeException('CBOR: neznámy typ');
    }

    private static function length(string $d, int &$o, int $info): int
    {
        if ($info < 24) return $info;
        if ($info === 24) return ord($d[$o++]);
        if ($info === 25) { $v = unpack('n', substr($d, $o, 2))[1]; $o += 2; return $v; }
        if ($info === 26) { $v = unpack('N', substr($d, $o, 4))[1]; $o += 4; return $v; }
        if ($info === 27) { $v = unpack('J', substr($d, $o, 8))[1]; $o += 8; return $v; }
        throw new RuntimeException('CBOR: nepodporovaná dĺžka');
    }

    private static function half(int $h): float
    {
        $exp = ($h >> 10) & 0x1f;
        $mant = $h & 0x3ff;
        $val = $exp === 0 ? $mant * 2 ** -24 : ($exp !== 31 ? ($mant + 1024) * 2 ** ($exp - 25) : ($mant ? NAN : INF));
        return ($h & 0x8000) ? -$val : $val;
    }
}

/** Pevne nastavená adresa aplikácie pre WebAuthn (alebo null, ak ešte nie je). */
function webauthn_pinned_origin(): ?string
{
    $url = trim((string)(player_config()['app_url'] ?? ''));
    if ($url !== '' && ($p = parse_url($url)) && !empty($p['host'])) {
        return strtolower(($p['scheme'] ?? 'https') . '://' . $p['host'] . (isset($p['port']) ? ':' . $p['port'] : ''));
    }
    $s = trim((string)setting('webauthn_origin', ''));
    return $s !== '' ? $s : null;
}

final class WebAuthn
{
    public function __construct(private string $rpId, private string $origin)
    {
    }

    /**
     * Adresa (origin) aplikácie sa neberie z hlavičky Host, ktorú ovláda klient, ale:
     *  1. z config.php ('app_url'), alebo
     *  2. z adresy uloženej pri prvom použití odtlačku prsta (Administrácia → Nastavenia ju vie vynulovať).
     */
    public static function fromRequest(): self
    {
        $origin = webauthn_pinned_origin() ?? self::requestOrigin();
        if (strcasecmp($origin, self::requestOrigin()) !== 0) {
            throw new HttpError('Odtlačok prsta funguje len na adrese ' . $origin . '. Otvorte prehrávač cez túto adresu.', 400);
        }
        return new self(strtolower((string)parse_url($origin, PHP_URL_HOST)), $origin);
    }

    public static function requestOrigin(): string
    {
        $host = strtolower(preg_replace('/[^A-Za-z0-9.:\[\]-]/', '', $_SERVER['HTTP_HOST'] ?? 'localhost'));
        return (is_https() ? 'https://' : 'http://') . $host;
    }

    /** Po úspešnom overení si adresu zapamätáme – neskôr sa už nedá podvrhnúť inou hlavičkou Host. */
    public function pin(): void
    {
        if (webauthn_pinned_origin() === null) {
            set_setting('webauthn_origin', $this->origin);
        }
    }

    public function rpId(): string
    {
        return $this->rpId;
    }

    public static function challenge(): string
    {
        return random_bytes(32);
    }

    /**
     * Overí registráciu. Vráti ['credential_id' => b64u, 'public_key' => PEM, 'sign_count' => int]
     */
    public function verifyRegistration(string $clientDataJSON, string $attestationObject, string $expectedChallenge): array
    {
        $this->checkClientData($clientDataJSON, 'webauthn.create', $expectedChallenge);

        $off = 0;
        $att = Cbor::decode($attestationObject, $off);
        if (!is_array($att) || !isset($att['authData'])) {
            throw new RuntimeException('Neplatný attestationObject');
        }
        $auth = $this->parseAuthData($att['authData']);
        if (!($auth['flags'] & 0x40) || empty($auth['credentialId'])) {
            throw new RuntimeException('Chýbajú údaje o kľúči');
        }
        return [
            'credential_id' => b64u_enc($auth['credentialId']),
            'public_key' => $this->coseToPem($auth['coseKey']),
            'sign_count' => $auth['signCount'],
            'user_verified' => (bool)($auth['flags'] & 0x04),
        ];
    }

    /** Overí prihlásenie (assertion). Vráti nový sign count. */
    public function verifyAssertion(string $clientDataJSON, string $authenticatorData, string $signature, string $expectedChallenge, string $publicKeyPem, int $storedCount): int
    {
        $this->checkClientData($clientDataJSON, 'webauthn.get', $expectedChallenge);
        $auth = $this->parseAuthData($authenticatorData);

        $signed = $authenticatorData . hash('sha256', $clientDataJSON, true);
        $key = openssl_pkey_get_public($publicKeyPem);
        if (!$key || openssl_verify($signed, $signature, $key, OPENSSL_ALGO_SHA256) !== 1) {
            throw new RuntimeException('Podpis nie je platný');
        }
        if ($storedCount > 0 && $auth['signCount'] > 0 && $auth['signCount'] <= $storedCount) {
            throw new RuntimeException('Počítadlo podpisov nesedí – kľúč mohol byť naklonovaný');
        }
        return $auth['signCount'];
    }

    private function checkClientData(string $json, string $type, string $expectedChallenge): void
    {
        $cd = json_decode($json, true);
        if (!is_array($cd)) {
            throw new RuntimeException('Neplatné clientDataJSON');
        }
        if (($cd['type'] ?? '') !== $type) {
            throw new RuntimeException('Nesprávny typ operácie');
        }
        if (!hash_equals(b64u_enc($expectedChallenge), (string)($cd['challenge'] ?? ''))) {
            throw new RuntimeException('Challenge nesedí alebo vypršal');
        }
        if (rtrim((string)($cd['origin'] ?? ''), '/') !== $this->origin) {
            throw new RuntimeException('Origin nesedí (' . ($cd['origin'] ?? '?') . ')');
        }
    }

    private function parseAuthData(string $ad): array
    {
        if (strlen($ad) < 37) {
            throw new RuntimeException('authData je príliš krátke');
        }
        $rpIdHash = substr($ad, 0, 32);
        if (!hash_equals(hash('sha256', $this->rpId, true), $rpIdHash)) {
            throw new RuntimeException('RP ID nesedí');
        }
        $flags = ord($ad[32]);
        if (!($flags & 0x01)) {
            throw new RuntimeException('Používateľ nepotvrdil prítomnosť');
        }
        $out = ['flags' => $flags, 'signCount' => unpack('N', substr($ad, 33, 4))[1]];
        if ($flags & 0x40) {
            $pos = 37 + 16; // aaguid
            $len = unpack('n', substr($ad, $pos, 2))[1];
            $pos += 2;
            $out['credentialId'] = substr($ad, $pos, $len);
            $pos += $len;
            $out['coseKey'] = Cbor::decode($ad, $pos);
        }
        return $out;
    }

    private function coseToPem(array $cose): string
    {
        $kty = $cose[1] ?? null;
        $alg = $cose[3] ?? null;
        if ($kty === 2 && $alg === -7) {
            if (($cose[-1] ?? null) !== 1) {
                throw new RuntimeException('Podporovaná je len krivka P-256');
            }
            $x = $cose[-2];
            $y = $cose[-3];
            if (strlen($x) !== 32 || strlen($y) !== 32) {
                throw new RuntimeException('Neplatný EC kľúč');
            }
            $der = hex2bin('3059301306072a8648ce3d020106082a8648ce3d030107034200') . "\x04" . $x . $y;
        } elseif ($kty === 3 && $alg === -257) {
            $n = $cose[-1];
            $e = $cose[-2];
            $rsa = self::seq(self::int($n) . self::int($e));
            $algId = self::seq(hex2bin('06092a864886f70d010101') . "\x05\x00");
            $der = self::seq($algId . "\x03" . self::len(strlen($rsa) + 1) . "\x00" . $rsa);
        } else {
            throw new RuntimeException('Nepodporovaný typ kľúča (alg ' . var_export($alg, true) . ')');
        }
        return "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($der), 64, "\n") . "-----END PUBLIC KEY-----\n";
    }

    private static function len(int $l): string
    {
        if ($l < 128) {
            return chr($l);
        }
        $b = ltrim(pack('N', $l), "\x00");
        return chr(0x80 | strlen($b)) . $b;
    }

    private static function seq(string $c): string
    {
        return "\x30" . self::len(strlen($c)) . $c;
    }

    private static function int(string $c): string
    {
        $c = ltrim($c, "\x00");
        if ($c === '' || (ord($c[0]) & 0x80)) {
            $c = "\x00" . $c;
        }
        return "\x02" . self::len(strlen($c)) . $c;
    }
}
