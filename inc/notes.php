<?php
/** Poznámky ku skladbám: bezpečné HTML s obrázkami. */
declare(strict_types=1);

function notes_dir(int $uid): string
{
    $d = PLAYER_STORAGE . '/notes/' . $uid;
    if (!is_dir($d)) {
        @mkdir($d, 0775, true);
    }
    return $d;
}

/** Prečistí HTML z editora – povolí len základné formátovanie, odkazy a vlastné obrázky. */
/** Z atribútu style ponechá len color a background-color s platnou farbou (#hex, rgb(), rgba()). */
function note_color_style(string $style, string $fontColor = ''): string
{
    $ok = fn(string $v) => preg_match('~^(#[0-9a-f]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\))$~i', $v);
    $out = [];
    foreach (explode(';', $style) as $decl) {
        [$k, $v] = array_map('trim', explode(':', $decl, 2) + [1 => '']);
        $k = strtolower($k);
        if (($k === 'color' || $k === 'background-color') && $ok($v)) {
            $out[$k] = $k . ': ' . strtolower($v);
        }
    }
    if ($fontColor !== '' && !isset($out['color']) && $ok(trim($fontColor))) {
        $out['color'] = 'color: ' . strtolower(trim($fontColor));
    }
    return implode('; ', $out);
}

function sanitize_note(string $html, int $uid): string
{
    $html = trim($html);
    if ($html === '' || mb_strlen($html) > 500000) {
        return mb_strlen($html) > 500000 ? '' : '';
    }
    $allowed = ['p', 'br', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote', 'a', 'img', 'hr', 'pre', 'code', 'div', 'mark', 'sub', 'sup', 'span', 'font'];
    $doc = new DOMDocument();
    libxml_use_internal_errors(true);
    $doc->loadHTML('<?xml encoding="utf-8"?><div id="__root">' . $html . '</div>', LIBXML_HTML_NOIMPLIED | LIBXML_HTML_NODEFDTD | LIBXML_NONET);
    libxml_clear_errors();
    $root = $doc->getElementById('__root') ?? $doc->documentElement;
    $imgPrefix = 'note_image.php?f=' . $uid . '/';

    $walk = function (DOMNode $node) use (&$walk, $allowed, $doc, $imgPrefix) {
        for ($i = $node->childNodes->length - 1; $i >= 0; $i--) {
            $child = $node->childNodes->item($i);
            if ($child instanceof DOMElement) {
                $tag = strtolower($child->tagName);
                if (in_array($tag, ['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'textarea', 'select', 'svg', 'math', 'link', 'meta'], true)) {
                    $node->removeChild($child);
                    continue;
                }
                $walk($child);
                if (!in_array($tag, $allowed, true)) {
                    // neznámy tag nahradíme jeho obsahom
                    while ($child->firstChild) {
                        $node->insertBefore($child->firstChild, $child);
                    }
                    $node->removeChild($child);
                    continue;
                }
                $keep = [];
                if ($tag === 'span' || $tag === 'font') {
                    // farba textu a zvýraznenia – len bezpečné hodnoty farieb
                    $css = note_color_style($child->getAttribute('style'), $tag === 'font' ? $child->getAttribute('color') : '');
                    if ($css === '') {
                        while ($child->firstChild) {
                            $node->insertBefore($child->firstChild, $child);
                        }
                        $node->removeChild($child);
                        continue;
                    }
                    if ($tag === 'font') {
                        $span = $doc->createElement('span');
                        while ($child->firstChild) {
                            $span->appendChild($child->firstChild);
                        }
                        $node->replaceChild($span, $child);
                        $child = $span;
                    }
                    $keep = ['style' => $css];
                } elseif ($tag === 'a') {
                    $href = trim($child->getAttribute('href'));
                    if (preg_match('~^(https?://|mailto:)~i', $href)) {
                        $keep = ['href' => $href, 'target' => '_blank', 'rel' => 'noopener noreferrer'];
                    }
                } elseif ($tag === 'img') {
                    $src = trim($child->getAttribute('src'));
                    $rel = preg_replace('~^.*?(note_image\.php\?f=)~', '$1', $src);
                    if (!str_starts_with($rel, $imgPrefix) || !preg_match('~^note_image\.php\?f=\d+/[a-f0-9]{40}\.(jpg|png|gif|webp)$~', $rel)) {
                        $node->removeChild($child);
                        continue;
                    }
                    $keep = ['src' => $rel, 'alt' => mb_substr($child->getAttribute('alt'), 0, 200), 'loading' => 'lazy'];
                }
                while ($child->attributes->length) {
                    $child->removeAttribute($child->attributes->item(0)->nodeName);
                }
                foreach ($keep as $k => $v) {
                    $child->setAttribute($k, $v);
                }
            } elseif ($child instanceof DOMComment || $child instanceof DOMProcessingInstruction) {
                $node->removeChild($child);
            }
        }
    };
    $walk($root);
    $out = '';
    foreach ($root->childNodes as $c) {
        $out .= $doc->saveHTML($c);
    }
    $plain = trim(strip_tags(str_replace(['<img', '<hr'], ['x<img', 'x<hr'], $out)));
    return $plain === '' ? '' : $out;
}

function save_note_image(int $uid, array $f): string
{
    if (($f['error'] ?? 1) !== UPLOAD_ERR_OK || !is_uploaded_file($f['tmp_name'])) {
        throw new HttpError('Obrázok sa nepodarilo nahrať.', 422);
    }
    if ($f['size'] > 15 * 1024 * 1024) {
        throw new HttpError('Obrázok je väčší ako 15 MB.', 422);
    }
    $bytes = (string)file_get_contents($f['tmp_name']);
    $info = @getimagesizefromstring($bytes);
    $types = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/gif' => 'gif', 'image/webp' => 'webp'];
    if (!$info || !isset($types[$info['mime']])) {
        throw new HttpError('Podporované sú obrázky JPG, PNG, GIF a WEBP.', 422);
    }
    $ext = $types[$info['mime']];
    // veľké fotky zmenšíme (max 1600 px), GIF necháme kvôli animácii
    if ($ext !== 'gif' && max($info[0], $info[1]) > 1600 && function_exists('imagecreatefromstring') && ($img = @imagecreatefromstring($bytes))) {
        $scale = 1600 / max($info[0], $info[1]);
        $dst = imagecreatetruecolor((int)round($info[0] * $scale), (int)round($info[1] * $scale));
        if ($ext === 'png' || $ext === 'webp') {
            imagealphablending($dst, false);
            imagesavealpha($dst, true);
        }
        imagecopyresampled($dst, $img, 0, 0, 0, 0, imagesx($dst), imagesy($dst), $info[0], $info[1]);
        ob_start();
        match ($ext) {
            'png' => imagepng($dst, null, 6),
            'webp' => imagewebp($dst, null, 85),
            default => imagejpeg($dst, null, 85),
        };
        $bytes = (string)ob_get_clean();
    }
    $name = sha1($bytes) . '.' . $ext;
    $path = notes_dir($uid) . '/' . $name;
    if (!is_file($path)) {
        file_put_contents($path, $bytes);
    }
    return 'note_image.php?f=' . $uid . '/' . $name;
}

/** Obrázky poznámok, na ktoré už žiadna poznámka neodkazuje. */
function orphan_note_images(): array
{
    $used = [];
    $rows = db()->query('SELECT content FROM ' . t('notes'))->fetchAll();
    try {
        $rows = array_merge($rows, db()->query('SELECT content FROM ' . t('item_notes'))->fetchAll());
    } catch (Throwable $e) {
        return []; // tabuľka ešte neexistuje – radšej nič nemazať
    }
    foreach ($rows as $r) {
        if (preg_match_all('~note_image\.php\?f=(\d+/[a-f0-9]{40}\.\w+)~', $r['content'], $m)) {
            foreach ($m[1] as $f) {
                $used[$f] = true;
            }
        }
    }
    $out = [];
    foreach (glob(PLAYER_STORAGE . '/notes/*/*') ?: [] as $f) {
        $rel = basename(dirname($f)) . '/' . basename($f);
        // čerstvé obrázky (posledná hodina) nechávame – poznámka sa možno práve píše
        if (!isset($used[$rel]) && filemtime($f) < time() - 3600) {
            $out[] = $f;
        }
    }
    return $out;
}
