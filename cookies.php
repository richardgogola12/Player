<?php
/** Informácie o cookies a údajoch uložených v prehliadači (verejná stránka). */
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/layout.php';

$cfg = player_config();
$sess = preg_replace('/[^A-Za-z0-9_]/', '', (string)($cfg['session_name'] ?? '')) ?: 'PLAYER_SID';
$user = current_user();
page_head('Súkromie a cookies', 'cookie-body');
?>
<main class="cookie-page">
  <a href="<?= e(base_path()) ?>" class="btn btn-sm btn-outline-secondary btn-pill mb-3"><i class="bi bi-arrow-left"></i> <?= $user ? 'Späť do prehrávača' : 'Prihlásenie' ?></a>
  <h1 class="h3"><i class="bi bi-cookie"></i> Súkromie a cookies</h1>
  <p class="lead">Tento prehrávač používa <b>len nevyhnutné cookies</b> – na prihlásenie a bezpečnosť. Nepoužíva žiadne reklamné, analytické ani sledovacie cookies a nenačítava nič od cudzích firiem (Google, Facebook a pod.).</p>
  <div class="alert alert-success small"><i class="bi bi-shield-check"></i> Nevyhnutné cookies podľa pravidiel EÚ (smernica ePrivacy) a slovenského zákona o elektronických komunikáciách (č. 452/2021 Z. z.) nepotrebujú súhlas. Preto tu nie je lišta „Súhlasím“, len táto informácia.</div>

  <h2 class="h5 mt-4">Cookies</h2>
  <div class="table-responsive"><table class="table table-sm">
    <thead><tr><th>Názov</th><th>Načo slúži</th><th>Platnosť</th></tr></thead>
    <tbody>
      <tr><td><code><?= e($sess) ?></code></td><td>Prihlásenie (session). Bez neho by ste sa museli prihlasovať pri každom kliknutí. Obsahuje len náhodný identifikátor, nie meno ani heslo. Chránený príznakmi <i>HttpOnly</i> a <i>SameSite</i>, platí len pre adresu <code><?= e(base_path()) ?></code>.</td><td>Do odhlásenia alebo nečinnosti</td></tr>
      <tr><td><code>pl_dev</code></td><td>Rozpoznanie vášho zariadenia – keď sa niekto prihlási z nového zariadenia, môže vám prísť upozornenie e-mailom. Náhodná hodnota, <i>HttpOnly</i>.</td><td>5 rokov</td></tr>
    </tbody></table></div>

  <h2 class="h5 mt-4">Údaje uložené v prehliadači (nie sú to cookies)</h2>
  <p>Aby prehrávač fungoval rýchlo a aj bez internetu, ukladá do vášho zariadenia:</p>
  <ul>
    <li><b>Local storage</b> – vaše nastavenia (téma, ekvalizér, vzhľad, klávesové skratky), stav prehrávania (fronta, pozícia, hlasitosť), rozpracované veci (neodoslané zmeny bez internetu), budík a podobne. Kľúče začínajú <code>player.</code>.</li>
    <li><b>Cache (Service Worker)</b> – súbory aplikácie, posledná známa knižnica a skladby, ktoré si uložíte na počúvanie offline.</li>
    <li><b>IndexedDB</b> – rozpracované nahrávanie a hudba „zo zariadenia“, ktorú prehrávate bez nahrania na server.</li>
    <li><b>Session storage</b> – posledný otvorený zoznam (zmaže sa po zatvorení karty).</li>
  </ul>
  <p>Tieto údaje zostávajú vo vašom zariadení a nikam sa neposielajú. Pri odhlásení sa súkromné údaje (knižnica, offline skladby) z prehliadača vymažú.</p>

  <h2 class="h5 mt-4">Čo sa ukladá na serveri</h2>
  <p>Váš účet (meno, e-mail, ak ste ho zadali, odtlačok hesla – nie heslo samotné), nahratá hudba, playlisty, poznámky, texty, história prehrávania, nastavenia a záznamy o prihláseniach kvôli bezpečnosti. Server patrí prevádzkovateľovi tejto inštalácie a údaje nikomu nepredáva ani neposiela.</p>

  <h2 class="h5 mt-4">Internetové služby (len keď ich použijete)</h2>
  <p>Prehliadač komunikuje <b>iba s týmto serverom</b>. Keď použijete niektorú z funkcií nižšie, server sa spojí so službou za vás (vaša IP adresa sa tak k nej nedostane):</p>
  <ul class="small">
    <li><b>Internetové rádiá a podcasty</b> – stream a RSS kanál zo servera, ktorý ste pridali; katalógy radio-browser.info a Apple Podcasts (posiela sa len hľadaný text).</li>
    <li><b>Hľadanie obalov</b> – iTunes a MusicBrainz / Cover Art Archive (interpret a album).</li>
    <li><b>Texty piesní</b> – LRCLIB (interpret a názov skladby).</li>
    <li><b>Párty odkaz</b> – hostia vidia len názvy skladieb, ktoré ste sprístupnili, a navrhujú pod menom, ktoré sami napíšu. Návrhy sa po skončení párty už nezobrazujú.</li>
  </ul>

  <h2 class="h5 mt-4">Vymazanie údajov z tohto zariadenia</h2>
  <p class="small">Vymaže nastavenia uložené v tomto prehliadači, cache, offline skladby a hudbu zo zariadenia. Údaje na serveri (účet, hudba, playlisty) ostanú.</p>
  <button class="btn btn-outline-danger btn-pill" id="clear-local"><i class="bi bi-trash"></i> Vymazať údaje v tomto prehliadači</button>
  <span class="small ms-2" id="clear-out"></span>
  <p class="small text-body-secondary mt-4 mb-0">Cookies môžete zmazať aj v nastaveniach prehliadača. Ak zmažete prihlasovaciu cookie, budete odhlásený.</p>
</main>
<?php
page_foot(['assets/js/cookies.js']);
