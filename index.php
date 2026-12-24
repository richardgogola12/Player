<?php
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/layout.php';

$user = require_login();
page_head('Prehrávač', 'app-page');
?>
<div class="app">
  <!-- Bočný panel (desktop) -->
  <aside class="sidebar d-none d-lg-flex flex-column">
    <a class="brand" href="#library"><img src="<?= e(base_path()) ?>assets/icons/icon.svg" alt="" width="32" height="32"> <span class="lbl"><?= e(player_config()['app_name']) ?></span></a>
    <div class="side-scroll">
      <div class="side-group" data-side-group="lib">
        <button type="button" class="side-section side-group-head" data-side-toggle="lib" title="Knižnica"><i class="bi bi-collection side-group-ico"></i><span class="lbl">Knižnica</span><i class="bi bi-chevron-down side-chev"></i></button>
        <nav class="nav flex-column side-nav side-group-body">
          <a class="nav-link" href="#library" data-nav="library" title="Skladby"><i class="bi bi-music-note-list"></i> <span class="lbl">Skladby</span></a>
          <a class="nav-link" href="#artists" data-nav="artists" title="Interpreti"><i class="bi bi-person-video2"></i> <span class="lbl">Interpreti</span></a>
          <a class="nav-link" href="#albums" data-nav="albums" title="Albumy"><i class="bi bi-disc"></i> <span class="lbl">Albumy</span></a>
          <a class="nav-link" href="#genres" data-nav="genres" title="Žánre"><i class="bi bi-tags"></i> <span class="lbl">Žánre</span></a>
          <a class="nav-link" href="#local" data-nav="local" title="Hudba zo zariadenia (bez nahrávania)"><i class="bi bi-hdd"></i> <span class="lbl">Zo zariadenia</span></a>
        </nav>
      </div>
      <div class="side-group" data-side-group="me">
        <button type="button" class="side-section side-group-head" data-side-toggle="me" title="Moja hudba"><i class="bi bi-person-heart side-group-ico"></i><span class="lbl">Moja hudba</span><i class="bi bi-chevron-down side-chev"></i></button>
        <nav class="nav flex-column side-nav side-group-body">
          <a class="nav-link" href="#favorites" data-nav="favorites" title="Obľúbené"><i class="bi bi-heart"></i> <span class="lbl">Obľúbené</span></a>
          <a class="nav-link" href="#recent" data-nav="recent" title="Nedávno hrané"><i class="bi bi-clock-history"></i> <span class="lbl">Nedávno hrané</span></a>
          <a class="nav-link" href="#queue" data-nav="queue" title="Fronta"><i class="bi bi-list-ol"></i> <span class="lbl">Fronta</span></a>
          <a class="nav-link" href="#notes" data-nav="notes" title="Poznámky"><i class="bi bi-journal-richtext"></i> <span class="lbl">Poznámky</span></a>
          <a class="nav-link" href="#offline" data-nav="offline" title="Offline"><i class="bi bi-cloud-check"></i> <span class="lbl">Offline</span></a>
          <a class="nav-link" href="#books" data-nav="books" title="Audioknihy"><i class="bi bi-book"></i> <span class="lbl">Audioknihy</span></a>
          <a class="nav-link" href="#radio" data-nav="radio" title="Internetové rádiá"><i class="bi bi-broadcast"></i> <span class="lbl">Rádiá</span></a>
          <a class="nav-link" href="#podcasts" data-nav="podcasts" title="Podcasty"><i class="bi bi-mic"></i> <span class="lbl">Podcasty</span></a>
        </nav>
      </div>
      <div class="side-group" data-side-group="tools">
        <button type="button" class="side-section side-group-head" data-side-toggle="tools" title="Prehľad a nástroje"><i class="bi bi-grid side-group-ico"></i><span class="lbl">Prehľad a nástroje</span><i class="bi bi-chevron-down side-chev"></i></button>
        <nav class="nav flex-column side-nav side-group-body">
          <a class="nav-link" href="#stats" data-nav="stats" title="Štatistiky"><i class="bi bi-graph-up"></i> <span class="lbl">Štatistiky</span></a>
          <a class="nav-link" href="#year" data-nav="year" title="Môj rok v hudbe"><i class="bi bi-calendar3"></i> <span class="lbl">Môj rok v hudbe</span></a>
          <a class="nav-link" href="#mix" data-nav="mix" title="Tempo, tónina a plynulý mix"><i class="bi bi-speedometer"></i> <span class="lbl">Tempo a mix</span></a>
          <a class="nav-link" href="#dupes" data-nav="dupes" title="Duplicitné skladby"><i class="bi bi-intersect"></i> <span class="lbl">Duplicity</span></a>
          <a class="nav-link" href="#remote" data-nav="remote" title="Diaľkové ovládanie z mobilu"><i class="bi bi-phone"></i> <span class="lbl">Diaľkové ovládanie</span></a>
          <a class="nav-link" href="#party" data-nav="party" title="Párty – hostia navrhujú skladby cez QR kód"><i class="bi bi-balloon-heart"></i> <span class="lbl">Párty pre hostí</span></a>
          <a class="nav-link" href="#alarm" data-nav="alarm" title="Budík – ráno pustí hudbu"><i class="bi bi-alarm"></i> <span class="lbl">Budík</span></a>
          <a class="nav-link" href="#stage" data-nav="stage" title="Režim vystúpenia – veľké ovládanie, zastaví po každej skladbe"><i class="bi bi-easel3"></i> <span class="lbl">Režim vystúpenia</span></a>
          <a class="nav-link" href="#car" data-nav="car" title="Režim do auta – len to podstatné, veľké tlačidlá"><i class="bi bi-car-front-fill"></i> <span class="lbl">Režim do auta</span></a>
          <a class="nav-link" href="#visualizer" data-nav="visualizer" title="Vizualizácia"><i class="bi bi-soundwave"></i> <span class="lbl">Vizualizácia</span></a>
          <a class="nav-link" href="#upload" data-nav="upload" title="Nahrať hudbu"><i class="bi bi-cloud-arrow-up"></i> <span class="lbl">Nahrať hudbu</span></a>
        </nav>
      </div>
      <div class="side-group" data-side-group="pl">
        <div class="side-section side-group-head d-flex align-items-center">
          <button type="button" class="side-group-btn" data-side-toggle="pl" title="Playlisty"><i class="bi bi-collection-play side-group-ico"></i><span class="lbl">Playlisty</span><i class="bi bi-chevron-down side-chev"></i></button>
          <span class="side-pl-tools ms-auto"><button class="btn btn-sm btn-link p-0" data-action="folder-new" data-id="" title="Nová zložka"><i class="bi bi-folder-plus"></i></button>
          <button class="btn btn-sm btn-link p-0 ms-2" data-action="new-smart" title="Nový inteligentný playlist (plní sa sám podľa pravidiel)"><i class="bi bi-magic"></i></button>
          <a class="btn btn-sm btn-link p-0 ms-2" href="#playlists" title="Všetky playlisty"><i class="bi bi-grid-3x3-gap"></i></a>
          <button class="btn btn-sm btn-link p-0 ms-2" data-action="new-playlist" title="Nový playlist"><i class="bi bi-plus-lg"></i></button></span>
        </div>
        <nav class="nav flex-column side-nav side-playlists side-group-body" id="side-playlists"></nav>
        <a class="nav-link side-mini-only" href="#playlists" data-nav="playlists" title="Playlisty"><i class="bi bi-collection-play"></i></a>
      </div>
    </div>
    <nav class="nav flex-column side-nav border-top pt-2">
      <a class="nav-link" href="#help" data-nav="help" title="Návod – ako používať prehrávač"><i class="bi bi-question-circle"></i> <span class="lbl">Návod</span></a>
      <a class="nav-link" href="#settings" data-nav="settings" title="Nastavenia"><i class="bi bi-gear"></i> <span class="lbl">Nastavenia</span></a>
      <?php if ($user['is_admin']): ?>
        <a class="nav-link" href="<?= e(base_path()) ?>admin.php" title="Administrácia"><i class="bi bi-shield-lock"></i> <span class="lbl">Administrácia</span></a>
      <?php endif; ?>
    </nav>
    <div class="side-resizer" id="side-resizer" title="Potiahnutím zmeníte šírku menu · dvojklik = pôvodná šírka" role="separator" aria-orientation="vertical"></div>
  </aside>

  <!-- Hlavný obsah -->
  <div class="main">
    <header class="topbar">
      <a class="brand d-lg-none" href="#library"><img src="<?= e(base_path()) ?>assets/icons/icon.svg" alt="" width="28" height="28"></a>
      <div class="search-box flex-grow-1">
        <i class="bi bi-search"></i>
        <input type="search" id="search" class="form-control" placeholder="Hľadať skladby, interpretov, albumy…" autocomplete="off" aria-label="Hľadať">
      </div>
      <div class="top-state" id="top-state" data-st="stop" role="status" aria-live="polite">
        <button type="button" class="ts-play" id="ts-play" aria-label="Prehrať / pozastaviť"><i class="bi bi-play-fill"></i></button>
        <button type="button" class="ts-main" data-action="go-source" title="Prejsť na zoznam, z ktorého hrá hudba">
          <span class="ts-badge"><span class="ts-dot"></span><span class="ts-label">Zastavené</span></span>
          <span class="ts-text"><b class="ts-title">Nič nehrá</b><small class="ts-src"></small></span>
          <span class="ts-time"></span>
        </button>
      </div>
      <button class="btn btn-icon" data-action="equalizer" title="Ekvalizér (E)" aria-label="Ekvalizér"><i class="bi bi-sliders2-vertical fs-5"></i></button>
      <button class="btn btn-icon d-none d-md-inline-flex" data-action="cmdk" title="Rýchle príkazy (Ctrl+K)" aria-label="Rýchle príkazy"><i class="bi bi-command fs-5"></i></button>
      <a href="#offline" class="net-badge" id="net-badge" hidden title="Offline režim"><i class="bi bi-wifi-off"></i><span class="d-none d-sm-inline"> Offline</span><span class="nb-pending" id="nb-pending"></span></a>
      <?php theme_switch('d-none d-sm-inline-flex'); ?>
      <button class="btn btn-icon d-sm-none" data-action="toggle-theme" aria-label="Prepnúť tému"><i class="bi bi-circle-half fs-5"></i></button>
      <div class="dropdown">
        <button class="btn btn-icon" data-bs-toggle="dropdown" aria-label="Účet"><i class="bi bi-person-circle fs-4"></i></button>
        <ul class="dropdown-menu dropdown-menu-end shadow">
          <li><h6 class="dropdown-header"><?= e($user['username']) ?></h6></li>
          <li><a class="dropdown-item" href="#settings"><i class="bi bi-gear"></i> Nastavenia</a></li>
          <li><a class="dropdown-item" href="#help"><i class="bi bi-question-circle"></i> Návod</a></li>
          <li><a class="dropdown-item" href="<?= e(base_path()) ?>cookies.php"><i class="bi bi-cookie"></i> Súkromie a cookies</a></li>
          <?php if ($user['is_admin']): ?><li><a class="dropdown-item" href="<?= e(base_path()) ?>admin.php" title="Administrácia"><i class="bi bi-shield-lock"></i> <span class="lbl">Administrácia</span></a></li><?php endif; ?>
          <li><button class="dropdown-item" data-action="toggle-theme"><i class="bi bi-circle-half"></i> Prepnúť tému</button></li>
          <li><hr class="dropdown-divider"></li>
          <li>
            <form method="post" action="<?= e(base_path()) ?>logout.php" class="m-0">
              <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>">
              <button class="dropdown-item text-danger"><i class="bi bi-box-arrow-right"></i> Odhlásiť sa</button>
            </form>
          </li>
        </ul>
      </div>
    </header>
    <section class="now-dock" id="now-dock" aria-label="Práve hrá">
      <div class="dock-vis">
        <canvas class="dock-an vis-an" data-vis="spec" data-action="go-visualizer" title="Analyzátor – kliknite pre ďalšie nastavenia"></canvas>
        <canvas class="dock-vu vis-vu" data-vis="vu" data-orient="v" title="VU meter (ľavý a pravý kanál)"></canvas>
        <div class="dock-idle"><i class="bi bi-soundwave"></i> Spustite skladbu</div>
        <div class="dock-tools">
          <button class="btn btn-icon btn-sm" data-action="dock-pin" id="dock-pin" title="Pripnúť – vizualizácia bude vždy viditeľná"><i class="bi bi-pin-angle"></i></button>
          <button class="btn btn-icon btn-sm" data-action="dock-size" title="Zmeniť výšku vizualizácie"><i class="bi bi-arrows-vertical"></i></button>
          <button class="btn btn-icon btn-sm" data-action="dock-hide" title="Skryť vizualizáciu (zapnete v Nastaveniach)"><i class="bi bi-x-lg"></i></button>
        </div>
      </div>
    </section>
    <section class="eq-dock" id="eq-dock" aria-label="Ekvalizér">
      <div class="eqd-head">
        <i class="bi bi-sliders2-vertical"></i><b class="eqd-title">Ekvalizér</b>
        <div class="form-check form-switch mb-0"><input class="form-check-input" type="checkbox" id="eqd-on" aria-label="Zapnúť ekvalizér"></div>
        <div class="eqd-preset"><select class="form-select form-select-sm" id="eqd-preset" aria-label="Predvoľba ekvalizéra"></select></div>
        <span class="flex-grow-1"></span>
        <button class="btn btn-icon btn-sm" data-action="equalizer" title="Podrobné nastavenie ekvalizéra" aria-label="Podrobné nastavenie"><i class="bi bi-arrows-angle-expand"></i></button>
        <button class="btn btn-icon btn-sm" data-action="eqd-collapse" title="Zbaliť / rozbaliť" aria-label="Zbaliť / rozbaliť"><i class="bi bi-chevron-up"></i></button>
        <button class="btn btn-icon btn-sm" data-action="eq-pin" title="Odopnúť ekvalizér" aria-label="Odopnúť"><i class="bi bi-pin-angle-fill"></i></button>
      </div>
      <div class="eqd-body"><canvas class="eqd-curve" id="eqd-curve" data-action="equalizer" title="Kliknite pre podrobné nastavenie"></canvas><div class="eq-sliders eqd-sliders" id="eqd-sliders"></div></div>
    </section>
    <section class="dock-note" id="dock-note" hidden aria-label="Poznámky">
      <div class="dock-note-head">
        <i class="bi bi-journal-richtext"></i>
        <b class="flex-grow-1" id="dock-note-title">Poznámky</b>
        <div class="note-tabs" id="note-tabs"></div>
        <button class="btn btn-sm btn-pill btn-outline-secondary" data-action="dock-note-edit"><i class="bi bi-pencil"></i><span class="d-none d-sm-inline"> Upraviť</span></button>
        <button class="btn btn-icon btn-sm" data-action="dock-note-collapse" title="Zbaliť / rozbaliť"><i class="bi bi-chevron-up"></i></button>
      </div>
      <div class="note-view dock-note-body" id="dock-note-body"></div>
    </section>
    <main id="view" class="view" tabindex="-1">
      <div class="text-center py-5 text-body-secondary"><div class="spinner-border"></div></div>
    </main>
  </div>
</div>

<!-- Prehrávač (spodná lišta) -->
<footer class="player-bar" id="player-bar">
  <div class="pb-status" id="pb-status" aria-label="Nastavenia prehrávania"></div>
  <div class="pb-progress-mobile d-md-none"><div class="pb-progress-fill" id="mini-progress"></div></div>
  <div class="pb-track" data-action="open-now-playing" role="button" aria-label="Otvoriť prehrávač">
    <img class="pb-cover" id="pb-cover" src="<?= e(base_path()) ?>assets/icons/cover-default.svg" alt="">
    <div class="pb-meta">
      <div class="pb-title text-truncate" id="pb-title">Nič nehrá</div>
      <div class="pb-artist text-truncate" id="pb-artist">Vyberte skladbu</div>
    </div>
  </div>
  <button class="btn btn-icon pb-fav d-none d-sm-inline-flex" id="pb-fav" data-action="fav-current" aria-label="Obľúbené"><i class="bi bi-heart"></i></button>
  <div class="pb-center">
    <div class="pb-controls">
      <button class="btn btn-icon d-none d-md-inline-flex" data-action="shuffle" id="btn-shuffle" title="Náhodne (S)"><i class="bi bi-shuffle"></i></button>
      <button class="btn btn-icon d-none d-md-inline-flex pb-chap" data-action="chap-prev" title="Predošlá kapitola / záložka" hidden><i class="bi bi-chevron-bar-left"></i></button>
      <button class="btn btn-icon d-none d-sm-inline-flex" data-action="prev" title="Predchádzajúca (P)"><i class="bi bi-skip-start-fill"></i></button>
      <button class="btn btn-play" data-action="toggle" id="btn-play" title="Prehrať / pauza (medzerník)"><i class="bi bi-play-fill"></i></button>
      <button class="btn btn-icon" data-action="next" title="Ďalšia (N)"><i class="bi bi-skip-end-fill"></i></button>
      <button class="btn btn-icon d-none d-md-inline-flex pb-chap" data-action="chap-next" title="Ďalšia kapitola / záložka" hidden><i class="bi bi-chevron-bar-right"></i></button>
      <button class="btn btn-icon d-none d-md-inline-flex" data-action="repeat" id="btn-repeat" title="Opakovanie (R)"><i class="bi bi-repeat"></i></button>
    </div>
    <div class="pb-seek d-none d-md-flex">
      <span class="time" id="t-cur">0:00</span>
      <div class="seek-wrap"><input type="range" class="form-range seek" id="seek" min="0" max="1000" value="0" step="1" aria-label="Pozícia"><div class="pb-marks" id="pb-marks"></div><div class="pb-ab" hidden></div></div>
      <span class="time" id="t-dur">0:00</span>
    </div>
  </div>
  <div class="pb-right d-none d-md-flex">
    <canvas class="pb-vu vis-vu" data-vis="vu" data-orient="v" role="button" data-action="go-visualizer" title="VU meter – kliknite pre vizualizáciu"></canvas>
    <button class="btn btn-icon d-none" data-action="cast" id="btn-cast" title="Prehrať na inom zariadení"><i class="bi bi-cast"></i></button>
    <button class="btn btn-sm btn-warning btn-pill kara-chip" data-action="karaoke-off" title="Vypnúť karaoke" hidden><i class="bi bi-mic-mute"></i> Karaoke</button>
    <button class="btn btn-icon" data-action="equalizer" title="Ekvalizér (E)" aria-label="Ekvalizér"><i class="bi bi-sliders2-vertical"></i></button>
    <button class="btn btn-icon" data-action="fade-stop" title="Plynulo stíšiť a zastaviť (Shift+medzerník)" aria-label="Plynulo stíšiť a zastaviť"><i class="bi bi-volume-down"></i><i class="bi bi-arrow-down-short fade-ico2"></i></button>
    <div class="dropup"><button class="btn btn-icon" data-bs-toggle="dropdown" data-bs-popper-config='{"strategy":"fixed"}' title="Ďalšie nástroje prehrávania" aria-label="Ďalšie nástroje"><i class="bi bi-three-dots"></i></button>
      <ul class="dropdown-menu dropdown-menu-end shadow">
        <li><button class="dropdown-item" data-action="fade-stop"><i class="bi bi-volume-down"></i> Plynulo stíšiť a zastaviť <kbd class="ms-2">Shift+medzerník</kbd></button></li>
        <li><button class="dropdown-item" data-action="ab-loop"><i class="bi bi-arrow-repeat"></i> A–B slučka (opakovať úsek) <kbd class="ms-2">A</kbd></button></li>
        <li><button class="dropdown-item" data-action="speed"><i class="bi bi-speedometer2"></i> Tempo a výška tónu</button></li>
        <li><button class="dropdown-item" data-action="stage-open"><i class="bi bi-easel3"></i> Režim vystúpenia</button></li>
          <li><button class="dropdown-item" data-action="car-open"><i class="bi bi-car-front-fill"></i> Režim do auta</button></li>
        <li><button class="dropdown-item" data-action="mini-player"><i class="bi bi-pip"></i> Mini prehrávač v okne</button></li>
        <li><hr class="dropdown-divider"></li>
        <li><button class="dropdown-item" data-action="sleep-timer"><i class="bi bi-moon-stars"></i> Časovač vypnutia</button></li>
        <li><a class="dropdown-item" href="#alarm"><i class="bi bi-alarm"></i> Budík</a></li>
        <li><a class="dropdown-item" href="#help"><i class="bi bi-question-circle"></i> Návod</a></li>
      </ul></div>
    <button class="btn btn-icon" data-action="go-queue" title="Fronta"><i class="bi bi-list-ol"></i></button>
    <button class="btn btn-icon" data-action="mute" id="btn-mute" title="Stlmiť (M)"><i class="bi bi-volume-up"></i></button>
    <input type="range" class="form-range volume" id="volume" min="0" max="1" step="0.01" value="1" aria-label="Hlasitosť">
  </div>
</footer>

<!-- Spodná navigácia (mobil) -->
<nav class="bottom-nav d-lg-none">
  <a href="#library" data-nav="library"><i class="bi bi-music-note-list"></i><span>Skladby</span></a>
  <a href="#albums" data-nav="albums"><i class="bi bi-disc"></i><span>Albumy</span></a>
  <a href="#playlists" data-nav="playlists"><i class="bi bi-collection-play"></i><span>Playlisty</span></a>
  <a href="#upload" data-nav="upload"><i class="bi bi-cloud-arrow-up"></i><span>Nahrať</span></a>
  <a href="#more" data-nav="more"><i class="bi bi-three-dots"></i><span>Viac</span></a>
</nav>

<!-- Celoobrazovkový prehrávač -->
<div class="now-playing" id="now-playing" aria-hidden="true">
  <div class="np-bg" id="np-bg"></div>
  <div class="np-inner">
    <div class="np-header">
      <button class="btn btn-icon" data-action="close-now-playing" aria-label="Zavrieť"><i class="bi bi-chevron-down fs-4"></i></button>
      <button class="btn btn-icon np-car-btn" data-action="car-open" title="Režim do auta – veľké tlačidlá" aria-label="Režim do auta"><i class="bi bi-car-front-fill fs-5"></i></button>
      <button type="button" class="np-context-btn small text-uppercase" id="np-context" data-action="go-source" title="Prejsť na zoznam, z ktorého hrá hudba">Práve hrá</button>
      <div class="dropdown">
        <button class="btn btn-icon" data-bs-toggle="dropdown" aria-label="Možnosti"><i class="bi bi-three-dots-vertical fs-5"></i></button>
        <ul class="dropdown-menu dropdown-menu-end shadow">
          <li><button class="dropdown-item" data-action="np-add-playlist"><i class="bi bi-plus-square"></i> Pridať do playlistu</button></li>
          <li><button class="dropdown-item" data-action="np-notes"><i class="bi bi-journal-richtext"></i> Poznámky</button></li>
          <li><button class="dropdown-item" data-action="np-edit"><i class="bi bi-pencil"></i> Upraviť údaje</button></li>
          <li><button class="dropdown-item" data-action="np-download"><i class="bi bi-download"></i> Stiahnuť</button></li>
          <li><hr class="dropdown-divider"></li>
          <li><button class="dropdown-item" data-action="fade-stop"><i class="bi bi-volume-down"></i> Plynulo stíšiť a zastaviť</button></li>
          <li><button class="dropdown-item" data-action="ab-loop"><i class="bi bi-arrow-repeat"></i> A–B slučka</button></li>
          <li><button class="dropdown-item" data-action="speed"><i class="bi bi-speedometer2"></i> Tempo a výška tónu</button></li>
          <li><button class="dropdown-item" data-action="stage-open"><i class="bi bi-easel3"></i> Režim vystúpenia</button></li>
          <li><button class="dropdown-item" data-action="car-open"><i class="bi bi-car-front-fill"></i> Režim do auta</button></li>
          <li><button class="dropdown-item" data-action="mini-player"><i class="bi bi-pip"></i> Mini prehrávač v okne</button></li>
          <li><button class="dropdown-item" data-action="sleep-timer"><i class="bi bi-moon-stars"></i> Časovač vypnutia</button></li>
          <li><button class="dropdown-item" data-action="equalizer"><i class="bi bi-sliders"></i> Ekvalizér</button></li>
          <li><button class="dropdown-item" data-action="go-visualizer"><i class="bi bi-soundwave"></i> Vizualizácia</button></li>
        </ul>
      </div>
    </div>
    <div class="np-cover-wrap"><img class="np-cover" id="np-cover" src="<?= e(base_path()) ?>assets/icons/cover-default.svg" alt=""><div class="np-note note-view" id="np-note-body"></div></div>
    <canvas class="np-analyzer vis-an" data-vis="spec" data-action="go-visualizer"></canvas>
    <canvas class="np-vu vis-vu" data-vis="vu"></canvas>
    <div class="np-info">
      <div class="flex-grow-1 overflow-hidden">
        <div class="np-title text-truncate" id="np-title">Nič nehrá</div>
        <div class="np-artist text-truncate" id="np-artist"></div>
        <div class="np-rating" id="np-rating" hidden></div>
      </div>
      <button class="btn btn-icon fs-4" data-action="np-note-toggle" id="np-note-btn" title="Poznámky / obal" hidden><i class="bi bi-journal-richtext"></i></button>
      <button class="btn btn-icon fs-4" data-action="equalizer" title="Ekvalizér" aria-label="Ekvalizér"><i class="bi bi-sliders2-vertical"></i></button>
      <button class="btn btn-icon fs-4" data-action="fav-current" id="np-fav" aria-label="Obľúbené"><i class="bi bi-heart"></i></button>
    </div>
    <div class="np-seek">
      <div class="seek-wrap"><input type="range" class="form-range seek" id="np-seek" min="0" max="1000" value="0" aria-label="Pozícia"><div class="pb-marks" id="np-marks"></div><div class="pb-ab" hidden></div></div>
      <div class="d-flex justify-content-between small opacity-75"><span id="np-cur">0:00</span><span id="np-dur">0:00</span></div>
    </div>
    <div class="np-controls">
      <button class="btn btn-icon fs-4" data-action="shuffle" id="np-shuffle" title="Náhodne"><i class="bi bi-shuffle"></i></button>
      <button class="btn btn-icon fs-1" data-action="prev" title="Predchádzajúca"><i class="bi bi-skip-start-fill"></i></button>
      <button class="btn btn-play btn-play-lg" data-action="toggle" id="np-play"><i class="bi bi-play-fill"></i></button>
      <button class="btn btn-icon fs-1" data-action="next" title="Ďalšia"><i class="bi bi-skip-end-fill"></i></button>
      <button class="btn btn-icon fs-4" data-action="repeat" id="np-repeat" title="Opakovanie"><i class="bi bi-repeat"></i></button>
    </div>
    <div class="pb-status np-status" aria-label="Nastavenia prehrávania"></div>
    <div class="np-extra">
      <button class="btn btn-sm btn-pill" data-action="speed" id="np-speed" title="Tempo a výška tónu">1×</button>
      <div class="d-flex align-items-center gap-2 flex-grow-1 mx-3">
        <i class="bi bi-volume-down"></i>
        <input type="range" class="form-range volume" id="np-volume" min="0" max="1" step="0.01" value="1" aria-label="Hlasitosť">
        <i class="bi bi-volume-up"></i>
      </div>
      <button class="btn btn-sm btn-pill" data-action="go-queue"><i class="bi bi-list-ol"></i> Fronta</button>
    </div>
    <div class="np-tools">
      <button class="btn btn-sm btn-pill" data-action="ab-loop" id="np-ab" title="A–B slučka – opakovať úsek"><i class="bi bi-arrow-repeat"></i> A–B</button>
      <button class="btn btn-sm btn-pill" data-action="fade-stop" title="Plynulo stíšiť a zastaviť"><i class="bi bi-volume-down"></i> Stíšiť</button>
      <button class="btn btn-sm btn-pill" data-action="stage-open" title="Režim vystúpenia"><i class="bi bi-easel3"></i> Vystúpenie</button>
      <button class="btn btn-sm btn-pill" data-action="sleep-timer" title="Časovač vypnutia"><i class="bi bi-moon-stars"></i></button>
    </div>
    <div class="text-center mt-2"><button class="btn btn-sm btn-pill d-none" data-action="cast" id="np-cast"><i class="bi bi-cast"></i> Prehrať na zariadení</button></div>
    <div class="small text-center opacity-75 mt-2" id="np-sleep"></div>
  </div>
</div>

<!-- Modálne okná -->
<div class="modal fade" id="modal-edit" tabindex="-1" aria-hidden="true">
  <div class="modal-dialog modal-dialog-centered modal-fullscreen-sm-down">
    <form class="modal-content" id="form-edit">
      <div class="modal-header"><h5 class="modal-title">Upraviť skladbu</h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Zavrieť"></button></div>
      <div class="modal-body">
        <input type="hidden" name="id">
        <div class="d-flex gap-3 mb-3 align-items-center">
          <img id="edit-cover" class="rounded" width="96" height="96" alt="" style="object-fit:cover">
          <div><label class="form-label small mb-1">Obal (obrázok)</label><input type="file" name="cover" accept="image/*" class="form-control form-control-sm"></div>
        </div>
        <div class="mb-2"><label class="form-label small mb-1">Názov</label><input class="form-control" name="title" required></div>
        <div class="mb-2"><label class="form-label small mb-1">Interpret</label><input class="form-control" name="artist" list="dl-artists"></div>
        <div class="mb-2"><label class="form-label small mb-1">Album</label><input class="form-control" name="album" list="dl-albums"></div>
        <div class="row g-2">
          <div class="col-6"><label class="form-label small mb-1">Žáner</label><input class="form-control" name="genre" list="dl-genres"></div>
          <div class="col-3"><label class="form-label small mb-1">Rok</label><input class="form-control" name="year" inputmode="numeric"></div>
          <div class="col-3"><label class="form-label small mb-1">Č. stopy</label><input class="form-control" name="track_no" inputmode="numeric"></div>
        </div>
        <div class="small text-body-secondary mt-3" id="edit-info"></div>
        <datalist id="dl-artists"></datalist><datalist id="dl-albums"></datalist><datalist id="dl-genres"></datalist>
      </div>
      <div class="modal-footer"><button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Zrušiť</button><button class="btn btn-primary">Uložiť</button></div>
    </form>
  </div>
</div>

<div class="modal fade" id="modal-playlist" tabindex="-1" aria-hidden="true">
  <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
    <div class="modal-content">
      <div class="modal-header"><h5 class="modal-title">Pridať do playlistu</h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Zavrieť"></button></div>
      <div class="modal-body">
        <form class="input-group mb-3" id="form-new-pl"><input class="form-control" name="name" placeholder="Nový playlist…" required><button class="btn btn-primary"><i class="bi bi-plus-lg"></i> Vytvoriť</button></form>
        <div class="list-group" id="pl-pick"></div>
      </div>
    </div>
  </div>
</div>

<div class="modal fade" id="modal-dialog" tabindex="-1" aria-hidden="true">
  <div class="modal-dialog modal-dialog-centered modal-sm">
    <form class="modal-content" id="form-dialog">
      <div class="modal-header"><h5 class="modal-title" id="dlg-title"></h5></div>
      <div class="modal-body"><p id="dlg-text" class="mb-2"></p><input class="form-control d-none" id="dlg-input"></div>
      <div class="modal-footer"><button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Zrušiť</button><button class="btn btn-primary" id="dlg-ok">OK</button></div>
    </form>
  </div>
</div>

<div class="modal fade" id="modal-eq" tabindex="-1" aria-hidden="true">
  <div class="modal-dialog modal-dialog-centered modal-lg modal-fullscreen-sm-down modal-dialog-scrollable">
    <div class="modal-content">
      <div class="modal-header gap-2">
        <h5 class="modal-title"><i class="bi bi-sliders"></i> Ekvalizér</h5>
        <div class="form-check form-switch mb-0 ms-auto"><input class="form-check-input" type="checkbox" id="eq-on"><label class="form-check-label" for="eq-on">Zapnutý</label></div>
        <button type="button" class="btn btn-sm btn-pill btn-outline-secondary" data-action="eq-pin" id="eq-pin-btn"><i class="bi bi-pin-angle"></i><span class="d-none d-sm-inline"> Pripnúť</span></button>
        <button type="button" class="btn-close ms-2" data-bs-dismiss="modal" aria-label="Zavrieť"></button>
      </div>
      <div class="modal-body">
        <div class="d-flex flex-wrap gap-2 mb-2">
          <select class="form-select flex-grow-1 w-auto" id="eq-preset" aria-label="Predvoľba"></select>
          <button type="button" class="btn btn-outline-primary btn-pill" id="eq-save"><i class="bi bi-bookmark-plus"></i> Uložiť</button>
          <button type="button" class="btn btn-outline-danger btn-pill" id="eq-del" hidden><i class="bi bi-trash"></i></button>
          <button type="button" class="btn btn-outline-secondary btn-pill" id="eq-reset" title="Všetky pásma na 0"><i class="bi bi-arrow-counterclockwise"></i></button>
        </div>
        <canvas class="eq-curve" id="eq-curve" aria-label="Frekvenčná charakteristika – body sa dajú ťahať"></canvas>
        <div class="small text-body-secondary mb-2">Body v krivke sa dajú ťahať (vodorovne frekvencia, zvisle zisk, kolieskom myši šírka pásma).</div>
        <div class="eq-sliders" id="eq-sliders"></div>
        <div class="eq-editor">
          <div class="d-flex align-items-center flex-wrap gap-2 mb-2">
            <button type="button" class="btn btn-icon btn-sm" id="eq-prev" aria-label="Predchádzajúce pásmo"><i class="bi bi-chevron-left"></i></button>
            <b class="text-nowrap">Pásmo <span id="eq-sel-n">1</span></b>
            <button type="button" class="btn btn-icon btn-sm" id="eq-next" aria-label="Ďalšie pásmo"><i class="bi bi-chevron-right"></i></button>
            <div class="form-check form-switch mb-0 ms-2"><input class="form-check-input" type="checkbox" id="eq-b-on"><label class="form-check-label" for="eq-b-on">Aktívne</label></div>
            <select class="form-select form-select-sm w-auto ms-auto" id="eq-b-type" aria-label="Typ filtra"></select>
            <button type="button" class="btn btn-sm btn-link" id="eq-b-reset">Pôvodné</button>
          </div>
          <div class="row g-2">
            <label class="col-sm-4 small">Frekvencia <b id="eq-b-f-out"></b><input type="range" class="form-range" id="eq-b-f" min="0" max="1000" step="1"></label>
            <label class="col-sm-4 small">Zisk <b id="eq-b-g-out"></b><input type="range" class="form-range" id="eq-b-g" min="-15" max="15" step="0.5"></label>
            <label class="col-sm-4 small">Šírka (Q) <b id="eq-b-q-out"></b><input type="range" class="form-range" id="eq-b-q" min="0" max="1000" step="1"></label>
          </div>
        </div>
        <div class="d-flex flex-wrap align-items-center gap-3 mt-2 small">
          <div class="form-check form-switch mb-0"><input class="form-check-input" type="checkbox" id="eq-auto"><label class="form-check-label" for="eq-auto">Automatické predzosilnenie (bez skreslenia)</label></div>
          <span class="text-body-secondary" id="eq-pre-info"></span>
          <label class="d-flex align-items-center gap-2 flex-grow-1">Predzosilnenie <input type="range" class="form-range flex-grow-1" id="eq-pre" min="-15" max="6" step="0.5"><b id="eq-pre-out" class="text-nowrap"></b></label>
        </div>
        <p class="small text-body-secondary mt-2 mb-0">Na iPhone môže zapnutý ekvalizér obmedziť prehrávanie na pozadí. Vlastné predvoľby sa ukladajú do účtu.</p>
      </div>
    </div>
  </div>
</div>

<div class="modal fade" id="modal-lyrics" tabindex="-1" aria-hidden="true" data-bs-backdrop="static">
  <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable modal-lg modal-fullscreen-sm-down">
    <div class="modal-content">
      <div class="modal-header">
        <div class="overflow-hidden"><h5 class="modal-title text-truncate"><i class="bi bi-music-note-list"></i> Text piesne</h5><div class="small text-body-secondary text-truncate" id="lyr-sub"></div></div>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Zavrieť"></button>
      </div>
      <div class="modal-body">
        <div class="d-flex flex-wrap gap-2 mb-2">
          <button type="button" class="btn btn-sm btn-primary btn-pill" data-lyr="find"><i class="bi bi-globe2"></i> Nájsť na internete</button>
          <button type="button" class="btn btn-sm btn-outline-secondary btn-pill" data-lyr="import"><i class="bi bi-file-earmark-arrow-up"></i> Načítať .lrc / .txt</button>
          <button type="button" class="btn btn-sm btn-outline-primary btn-pill" data-lyr="sync"><i class="bi bi-stopwatch"></i> Synchronizovať s hudbou</button>
          <button type="button" class="btn btn-sm btn-outline-secondary btn-pill" data-lyr="strip"><i class="bi bi-eraser"></i> Odstrániť časy</button>
          <input type="file" id="lyr-file" accept=".lrc,.txt,text/plain" hidden>
        </div>
        <div id="lyr-found" class="lyr-found" hidden></div>
        <div class="lyr-sync" id="lyr-sync" hidden>
          <div class="small text-body-secondary mb-1">Pustite skladbu a v momente, keď začne spievať riadok, ťuknite na <b>Teraz</b> (alebo stlačte Enter).</div>
          <div class="lyr-sync-now"><div class="small text-body-secondary" id="lyr-sync-prev"></div><div class="fw-bold fs-5" id="lyr-sync-line"></div><div class="small text-body-secondary" id="lyr-sync-next"></div></div>
          <div class="d-flex gap-2 mt-2 flex-wrap">
            <button type="button" class="btn btn-outline-secondary" data-lyr="restart"><i class="bi bi-skip-start-fill"></i> Od začiatku</button>
            <button type="button" class="btn btn-outline-secondary" data-lyr="undo"><i class="bi bi-arrow-counterclockwise"></i> Späť</button>
            <button type="button" class="btn btn-primary flex-grow-1" data-lyr="mark"><i class="bi bi-hand-index-thumb"></i> Teraz</button>
            <button type="button" class="btn btn-outline-secondary" data-lyr="sync-done">Hotovo</button>
          </div>
        </div>
        <textarea class="form-control font-monospace lyr-text" id="lyr-text" rows="14" placeholder="Vložte text piesne. Riadky s časom vo formáte [01:23.45] sa budú zvýrazňovať počas prehrávania."></textarea>
      </div>
      <div class="modal-footer justify-content-between">
        <button type="button" class="btn btn-outline-danger" data-lyr="delete"><i class="bi bi-trash"></i></button>
        <button type="button" class="btn btn-primary" data-lyr="save">Uložiť</button>
      </div>
    </div>
  </div>
</div>

<div class="modal fade" id="modal-trim" tabindex="-1" aria-hidden="true" data-bs-backdrop="static">
  <div class="modal-dialog modal-dialog-centered modal-xl modal-fullscreen-lg-down">
    <div class="modal-content">
      <div class="modal-header">
        <div class="overflow-hidden flex-grow-1"><h5 class="modal-title text-truncate"><i class="bi bi-scissors"></i> Úprava skladby</h5><div class="small text-body-secondary text-truncate" id="trim-sub"></div></div>
        <div class="btn-group me-2" role="group" aria-label="Späť a znova">
          <button type="button" class="btn btn-outline-secondary btn-sm" data-trim="undo" id="trim-undo" title="Späť (Ctrl+Z)" disabled><i class="bi bi-arrow-counterclockwise"></i></button>
          <button type="button" class="btn btn-outline-secondary btn-sm" data-trim="redo" id="trim-redo" title="Znova (Ctrl+Y)" disabled><i class="bi bi-arrow-clockwise"></i></button>
        </div>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Zavrieť"></button>
      </div>
      <div class="modal-body">
        <div class="trim-wave" id="trim-wave">
          <canvas id="trim-cv"></canvas>
          <div class="trim-shade" id="trim-shade-l"></div><div class="trim-shade" id="trim-shade-r"></div>
          <div class="trim-h" id="trim-h-s" data-h="s" title="Začiatok výberu – potiahnite"><span>[</span></div>
          <div class="trim-h" id="trim-h-e" data-h="e" title="Koniec výberu – potiahnite"><span>]</span></div>
          <div class="trim-ph" id="trim-ph"></div>
          <div class="trim-msg" id="trim-msg"><div class="spinner-border spinner-border-sm"></div> Načítavam zvukovú stopu…</div>
        </div>
        <div class="d-flex align-items-center gap-2 mt-1 small text-body-secondary">
          <span id="trim-view-a">0:00</span>
          <input type="range" class="form-range flex-grow-1" id="trim-scroll" min="0" max="1000" value="0" aria-label="Posun priblíženia" hidden>
          <span class="ms-auto" id="trim-view-b"></span>
        </div>
        <div class="trim-transport">
          <button type="button" class="btn btn-primary btn-pill" data-trim="play"><i class="bi bi-play-fill"></i> <span>Prehrať výber</span></button>
          <button type="button" class="btn btn-outline-secondary btn-pill" data-trim="play-cur" title="Prehrať od kurzora do konca"><i class="bi bi-play"></i> Od kurzora</button>
          <button type="button" class="btn btn-outline-secondary btn-pill" data-trim="loop" id="trim-loop" aria-pressed="false" title="Prehrávať výber dookola"><i class="bi bi-repeat"></i> Slučka</button>
          <span class="trim-cursor" title="Pozícia kurzora (kliknite do vlny)"><i class="bi bi-cursor-text"></i> <b id="trim-cur">0:00.0</b></span>
          <div class="btn-group ms-auto" role="group" aria-label="Priblíženie">
            <button type="button" class="btn btn-outline-secondary btn-sm" data-trim="zoom-out" title="Oddialiť"><i class="bi bi-zoom-out"></i></button>
            <button type="button" class="btn btn-outline-secondary btn-sm" data-trim="zoom-sel" title="Priblížiť na výber"><i class="bi bi-bounding-box"></i></button>
            <button type="button" class="btn btn-outline-secondary btn-sm" data-trim="zoom-fit" title="Celá skladba"><i class="bi bi-arrows-angle-expand"></i></button>
            <button type="button" class="btn btn-outline-secondary btn-sm" data-trim="zoom-in" title="Priblížiť okolo kurzora"><i class="bi bi-zoom-in"></i></button>
          </div>
        </div>
        <div class="trim-grid">
          <div class="trim-field">
            <label class="form-label small mb-1" for="trim-s">Začiatok výberu</label>
            <div class="input-group input-group-sm">
              <button type="button" class="btn btn-outline-secondary" data-trim="nudge" data-k="s" data-d="-0.1" title="−0,1 s">−</button>
              <input type="text" class="form-control text-center font-monospace" id="trim-s" inputmode="decimal" autocomplete="off">
              <button type="button" class="btn btn-outline-secondary" data-trim="nudge" data-k="s" data-d="0.1" title="+0,1 s">+</button>
              <button type="button" class="btn btn-outline-secondary" data-trim="set" data-k="s" title="Začiatok na kurzor (I)"><i class="bi bi-cursor-text"></i></button>
            </div>
          </div>
          <div class="trim-field">
            <label class="form-label small mb-1" for="trim-e">Koniec výberu</label>
            <div class="input-group input-group-sm">
              <button type="button" class="btn btn-outline-secondary" data-trim="nudge" data-k="e" data-d="-0.1" title="−0,1 s">−</button>
              <input type="text" class="form-control text-center font-monospace" id="trim-e" inputmode="decimal" autocomplete="off">
              <button type="button" class="btn btn-outline-secondary" data-trim="nudge" data-k="e" data-d="0.1" title="+0,1 s">+</button>
              <button type="button" class="btn btn-outline-secondary" data-trim="set" data-k="e" title="Koniec na kurzor (O)"><i class="bi bi-cursor-text"></i></button>
            </div>
          </div>
          <div class="trim-field trim-info small">
            <div>Výber: <b id="trim-len">–</b></div>
            <div>Skladba: <b id="trim-total">–</b></div>
            <button type="button" class="btn btn-link btn-sm p-0" data-trim="all">Vybrať všetko (A)</button>
          </div>
        </div>
        <div class="trim-tools">
          <div class="trim-tool-group"><div class="trim-tool-label">Strih</div>
            <button type="button" class="btn btn-sm btn-outline-secondary" data-op="keep" title="Ponechať len výber – zvyšok sa odstráni"><i class="bi bi-crop"></i> Ponechať výber</button>
            <button type="button" class="btn btn-sm btn-outline-secondary" data-op="cut" title="Vystrihnúť výber zo skladby (Delete)"><i class="bi bi-scissors"></i> Vystrihnúť výber</button>
            <button type="button" class="btn btn-sm btn-outline-secondary" data-op="mute" title="Nahradiť výber tichom"><i class="bi bi-volume-mute"></i> Stíšiť výber</button>
            <button type="button" class="btn btn-sm btn-outline-secondary" data-op="silence-in" title="Vložiť ticho na pozíciu kurzora"><i class="bi bi-plus-square"></i> Vložiť ticho</button>
            <button type="button" class="btn btn-sm btn-outline-secondary" data-op="trim-silence" title="Odstrániť ticho na začiatku a na konci"><i class="bi bi-magic"></i> Orezať ticho</button>
            <button type="button" class="btn btn-sm btn-outline-secondary" data-op="split" title="Rozdeliť skladbu na kurzore na dve nové skladby"><i class="bi bi-layout-split"></i> Rozdeliť na kurzore</button>
          </div>
          <div class="trim-tool-group"><div class="trim-tool-label">Hlasitosť</div>
            <button type="button" class="btn btn-sm btn-outline-secondary" data-op="gain" title="Zosilniť alebo zoslabiť výber"><i class="bi bi-volume-up"></i> Hlasitosť…</button>
            <button type="button" class="btn btn-sm btn-outline-secondary" data-op="normalize" title="Najhlasnejšie miesto výberu na −1 dB"><i class="bi bi-bar-chart-steps"></i> Normalizovať</button>
            <button type="button" class="btn btn-sm btn-outline-secondary" data-op="fade-in" title="Postupné zosilnenie počas výberu"><i class="bi bi-graph-up"></i> Zosilnenie (fade in)</button>
            <button type="button" class="btn btn-sm btn-outline-secondary" data-op="fade-out" title="Postupné stlmenie počas výberu"><i class="bi bi-graph-down"></i> Stlmenie (fade out)</button>
          </div>
          <div class="trim-tool-group"><div class="trim-tool-label">Efekty</div>
            <button type="button" class="btn btn-sm btn-outline-secondary" data-op="speed" title="Zrýchliť alebo spomaliť celú skladbu (mení aj výšku tónu)"><i class="bi bi-speedometer2"></i> Rýchlosť…</button>
            <button type="button" class="btn btn-sm btn-outline-secondary" data-op="eq" title="Natrvalo použiť aktuálne nastavenie ekvalizéra"><i class="bi bi-sliders2-vertical"></i> Použiť ekvalizér</button>
            <button type="button" class="btn btn-sm btn-outline-secondary" data-op="mono" title="Zlúčiť ľavý a pravý kanál"><i class="bi bi-circle"></i> Mono</button>
            <button type="button" class="btn btn-sm btn-outline-secondary" data-op="swap" title="Vymeniť ľavý a pravý kanál"><i class="bi bi-arrow-left-right"></i> Vymeniť kanály</button>
            <button type="button" class="btn btn-sm btn-outline-secondary" data-op="vocal" title="Potlačí spev v strede stereo obrazu (karaoke verzia)"><i class="bi bi-mic-mute"></i> Potlačiť spev</button>
            <button type="button" class="btn btn-sm btn-outline-secondary" data-op="reverse" title="Prehrať výber odzadu"><i class="bi bi-skip-backward"></i> Odzadu</button>
          </div>
        </div>
        <details class="trim-soft mt-2" id="trim-soft">
          <summary class="small fw-semibold">Orezanie bez úpravy súboru</summary>
          <div class="small text-body-secondary my-1" id="trim-soft-help">Súbor ostane celý, prehrávač len začne na začiatku výberu a skončí na jeho konci. Dá sa kedykoľvek zrušiť a funguje aj offline.</div>
          <div class="row g-2 align-items-end">
            <div class="col-6 col-md-3"><label class="form-label small mb-1" for="trim-fi">Zosilnenie na začiatku (s)</label><input type="number" class="form-control form-control-sm" id="trim-fi" min="0" max="30" step="0.5" value="0"></div>
            <div class="col-6 col-md-3"><label class="form-label small mb-1" for="trim-fo">Stlmenie na konci (s)</label><input type="number" class="form-control form-control-sm" id="trim-fo" min="0" max="30" step="0.5" value="0"></div>
            <div class="col-12 col-md-6 d-flex gap-2 flex-wrap">
              <button type="button" class="btn btn-sm btn-primary" data-trim="save" id="trim-save"><i class="bi bi-check2"></i> Uložiť orezanie</button>
              <button type="button" class="btn btn-sm btn-outline-danger" data-trim="clear" id="trim-clear" hidden><i class="bi bi-x-circle"></i> Zrušiť orezanie</button>
            </div>
          </div>
        </details>
        <div class="small text-body-secondary mt-2" id="trim-help"></div>
      </div>
      <div class="modal-footer justify-content-between">
        <div class="d-flex align-items-center gap-2 small">
          <label for="trim-kbps" class="text-body-secondary">Kvalita MP3</label>
          <select class="form-select form-select-sm w-auto" id="trim-kbps" data-native><option value="128">128 kb/s</option><option value="192">192 kb/s</option><option value="256">256 kb/s</option><option value="320">320 kb/s</option></select>
          <span class="text-warning" id="trim-dirty" hidden><i class="bi bi-pencil-fill"></i> Neuložené úpravy</span>
        </div>
        <div class="d-flex flex-wrap gap-2 ms-auto">
          <div class="dropdown">
            <button type="button" class="btn btn-outline-secondary dropdown-toggle" data-bs-toggle="dropdown"><i class="bi bi-download"></i> Stiahnuť</button>
            <ul class="dropdown-menu dropdown-menu-end shadow">
              <li><button type="button" class="dropdown-item" data-trim="dl" data-fmt="mp3"><i class="bi bi-file-earmark-music"></i> MP3</button></li>
              <li><button type="button" class="dropdown-item" data-trim="dl" data-fmt="wav"><i class="bi bi-file-earmark-binary"></i> WAV (bez straty kvality)</button></li>
            </ul>
          </div>
          <div class="dropdown" id="trim-cut-wrap">
            <button type="button" class="btn btn-primary dropdown-toggle" data-bs-toggle="dropdown" id="trim-cut-btn"><i class="bi bi-floppy"></i> Uložiť do knižnice</button>
            <ul class="dropdown-menu dropdown-menu-end shadow">
              <li><button type="button" class="dropdown-item" data-trim="cut" data-mode="replace"><i class="bi bi-file-earmark-break"></i> Nahradiť pôvodný súbor</button></li>
              <li><button type="button" class="dropdown-item" data-trim="cut" data-mode="copy"><i class="bi bi-files"></i> Uložiť ako novú skladbu</button></li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  </div>
</div>

<div class="modal fade" id="modal-note-view" tabindex="-1" aria-hidden="true">
  <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable modal-lg modal-fullscreen-sm-down">
    <div class="modal-content">
      <div class="modal-header">
        <div class="overflow-hidden"><h5 class="modal-title text-truncate" id="nv-title"></h5><div class="small text-body-secondary text-truncate" id="nv-sub"></div></div>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Zavrieť"></button>
      </div>
      <div class="modal-body"><div class="note-view" id="nv-body"></div></div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline-secondary btn-pill" data-action="nv-queue"><i class="bi bi-arrow-return-right"></i> Hrať ako ďalšiu</button>
        <button type="button" class="btn btn-outline-secondary btn-pill" data-action="nv-edit"><i class="bi bi-pencil"></i> Upraviť</button>
        <button type="button" class="btn btn-primary btn-pill" data-action="nv-play"><i class="bi bi-play-fill"></i> Prehrať</button>
      </div>
    </div>
  </div>
</div>

<div class="modal fade" id="modal-notes" tabindex="-1" aria-hidden="true" data-bs-backdrop="static">
  <div class="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable modal-fullscreen-md-down">
    <div class="modal-content">
      <div class="modal-header">
        <img id="note-cover" class="rounded me-3" width="44" height="44" alt="" style="object-fit:cover">
        <div class="flex-grow-1 overflow-hidden"><h5 class="modal-title text-truncate" id="note-title">Poznámky</h5><div class="small text-body-secondary text-truncate" id="note-sub"></div></div>
        <button type="button" class="btn-close" data-action="note-close" aria-label="Zavrieť"></button>
      </div>
      <div class="note-toolbar" id="note-toolbar">
        <button type="button" data-cmd="bold" title="Tučné (Ctrl+B)"><i class="bi bi-type-bold"></i></button>
        <button type="button" data-cmd="italic" title="Kurzíva (Ctrl+I)"><i class="bi bi-type-italic"></i></button>
        <button type="button" data-cmd="underline" title="Podčiarknuté (Ctrl+U)"><i class="bi bi-type-underline"></i></button>
        <button type="button" data-cmd="strikeThrough" title="Prečiarknuté"><i class="bi bi-type-strikethrough"></i></button>
        <span class="sep"></span>
        <button type="button" data-block="h2" title="Nadpis"><i class="bi bi-type-h2"></i></button>
        <button type="button" data-block="h3" title="Podnadpis"><i class="bi bi-type-h3"></i></button>
        <button type="button" data-block="p" title="Odsek"><i class="bi bi-paragraph"></i></button>
        <button type="button" data-block="blockquote" title="Citát"><i class="bi bi-quote"></i></button>
        <span class="sep"></span>
        <button type="button" data-cmd="insertUnorderedList" title="Odrážky"><i class="bi bi-list-ul"></i></button>
        <button type="button" data-cmd="insertOrderedList" title="Číslovaný zoznam"><i class="bi bi-list-ol"></i></button>
        <button type="button" data-note="color" title="Farba textu a zvýraznenie" aria-haspopup="true"><i class="bi bi-palette"></i><span class="note-color-bar" id="note-color-bar"></span></button>
        <button type="button" data-cmd="hiliteColor" title="Zvýrazniť"><i class="bi bi-highlighter"></i></button>
        <button type="button" data-cmd="insertHorizontalRule" title="Čiara"><i class="bi bi-hr"></i></button>
        <span class="sep"></span>
        <button type="button" data-note="link" title="Odkaz"><i class="bi bi-link-45deg"></i></button>
        <button type="button" data-note="image" title="Vložiť obrázok"><i class="bi bi-image"></i></button>
        <button type="button" data-note="time" title="Vložiť aktuálny čas skladby"><i class="bi bi-stopwatch"></i></button>
        <button type="button" data-cmd="removeFormat" title="Zrušiť formátovanie"><i class="bi bi-eraser"></i></button>
        <input type="file" id="note-file" accept="image/*" multiple hidden>
      </div>
      <div class="modal-body p-0">
        <div class="note-editor" id="note-editor" contenteditable="true" data-placeholder="Píšte poznámky… text piesne, akordy, spomienky, obrázky (môžete ich aj vložiť cez Ctrl+V alebo pretiahnuť)."></div>
      </div>
      <div class="modal-footer justify-content-between">
        <small class="text-body-secondary" id="note-status"></small>
        <div class="d-flex gap-2">
          <button type="button" class="btn btn-outline-danger" data-action="note-delete"><i class="bi bi-trash"></i></button>
          <button type="button" class="btn btn-primary" data-action="note-save-close">Uložiť a zavrieť</button>
        </div>
      </div>
    </div>
  </div>
</div>

<div class="drop-overlay" id="drop-overlay"><div><i class="bi bi-cloud-arrow-up"></i><div>Pustite súbory alebo priečinky na nahratie</div></div></div>
<div class="dl-pill" id="dl-pill" hidden><span class="spinner-border spinner-border-sm"></span> <span id="dl-text"></span></div>
<div class="toast-container position-fixed top-0 end-0 p-3" id="toasts"></div>
<audio id="audio" preload="metadata"></audio>

<script nonce="<?= e(csp_nonce()) ?>">
  window.PLAYER_CSRF = <?= json_encode(csrf_token()) ?>;
  window.PLAYER_USER = <?= json_encode(['id' => (int)$user['id'], 'username' => $user['username'], 'is_admin' => (bool)$user['is_admin'], 'email' => (string)($user['email'] ?? ''), 'verified' => !empty($user['email_verified']), 'notifyDevice' => setting('notify_device_' . (int)$user['id'], '1') === '1', 'mail' => (function () { require_once __DIR__ . '/inc/mail.php'; return mail_enabled(); })()], JSON_UNESCAPED_UNICODE) ?>;
</script>
<?php page_foot(['assets/vendor/jsmediatags/jsmediatags.min.js', 'assets/js/visual.js', 'assets/js/offline.js', 'assets/js/app.js']); ?>
