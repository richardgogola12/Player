/* Návod k prehrávaču – podrobný popis všetkých funkcií s obrázkami. Načíta sa až pri otvorení stránky Návod. */
window.PlayerHelp = (function () {
  'use strict';
  // {{img:nazov|popis|phone}} = obrázok z assets/help/nazov.jpg ; {{k:Shift+Space}} = kláves
  const SECTIONS = [
    { id: 'start', icon: 'bi-rocket-takeoff', title: 'Začíname', html: `
      <p>Prehrávač je vaša vlastná hudobná knižnica na vlastnom serveri. Funguje v prehliadači na počítači aj v mobile, dá sa nainštalovať ako aplikácia a hrá aj bez internetu.</p>
      {{img:overview|Hlavná obrazovka na počítači: vľavo menu, hore hľadanie a stav prehrávania, v strede zoznam skladieb, dole prehrávač.}}
      <h3>Rozloženie obrazovky</h3>
      <ul>
        <li><b>Menu vľavo</b> (na mobile dole lišta a tlačidlo <i>Viac</i>) – Knižnica, Moja hudba, Prehľad a nástroje a vaše Playlisty. Skupiny sa dajú zbaliť kliknutím na nadpis, šírku menu zmeníte potiahnutím pravého okraja.</li>
        <li><b>Horná lišta</b> – hľadanie, <b>stav prehrávača</b> (Hrá / Pozastavené / Načítava / Čaká na internet) s názvom skladby a odkiaľ hrá. Kliknutím na stav prejdete na zoznam, z ktorého hudba hrá.</li>
        <li><b>Vizualizácia</b> nad zoznamom – analyzátor a VU meter. Dá sa pripnúť, zmenšiť alebo skryť.</li>
        <li><b>Prehrávač dole</b> – ovládanie, posuvník, hlasitosť, ekvalizér a <b>stavový pás</b> s čipmi (Po skladbe, Opakovanie, Náhodne, Koniec fronty, Zámok…).</li>
      </ul>
      {{img:mobile|Na mobile: zoznam, spodný prehrávač a navigácia. Ťuknutím na prehrávač sa otvorí na celú obrazovku.|phone}}
      <h3>Nainštalovanie ako aplikácia</h3>
      <ol class="help-steps"><li>Na počítači v Chrome / Edge kliknite v adresnom riadku na ikonu <i>Inštalovať</i>.</li><li>Na Androide: menu prehliadača ⋮ → <b>Pridať na plochu / Inštalovať aplikáciu</b>.</li><li>Na iPhone v Safari: <b>Zdieľať</b> → <b>Pridať na plochu</b>.</li></ol>
      <div class="help-tip"><i class="bi bi-lightbulb"></i> Prvé spustenie ukáže krátkeho sprievodcu. Znova ho otvoríte v menu <b>Viac → Sprievodca aplikáciou</b>.</div>` },

    { id: 'upload', icon: 'bi-cloud-arrow-up', title: 'Nahrávanie hudby', html: `
      {{img:upload|Stránka Nahrať hudbu – súbory alebo celé priečinky potiahnete do rámčeka.}}
      <ol class="help-steps"><li>Otvorte <b>Nahrať hudbu</b>.</li><li>Potiahnite súbory alebo <b>celý priečinok</b> do rámčeka, alebo kliknite na <i>Vybrať súbory / Vybrať priečinok</i>.</li>
      <li>V poli <b>Kam</b> môžete zvoliť playlist alebo zložku – skladby sa tam rovno pridajú (pri priečinku sa vytvoria aj podzložky).</li><li>Údaje (názov, interpret, album, obal) sa načítajú zo súborov automaticky.</li></ol>
      <ul><li>Podporované sú bežné formáty (MP3, M4A/AAC, FLAC, OGG, OPUS, WAV…). Súbory <b>.lrc</b> s rovnakým názvom sa nahrajú ako text piesne.</li>
      <li>Bez internetu sa nahrávanie uloží a dokončí samo, keď sa pripojenie vráti.</li>
      <li>Limit veľkosti a priestoru nastavuje administrátor.</li></ul>` },

    { id: 'library', icon: 'bi-music-note-list', title: 'Knižnica, hľadanie a zoradenie', html: `
      {{img:library|Zoznam skladieb s obalmi, hodnotením a dĺžkou. Hore tlačidlá Prehrať, Offline, Náhodne a zoradenie.}}
      <ul><li><b>Prehranie:</b> ťuknite na skladbu (dvojklik nevadí – skladbu nezastaví). Tlačidlo <b>Prehrať</b> spustí celý zoznam, <b>Náhodne</b> v náhodnom poradí.</li>
      <li><b>Zoradenie:</b> podľa interpreta, názvu, albumu, pridania, počtu prehratí, hodnotenia, dĺžky, roku, tempa (BPM), tóniny alebo <b>vlastné poradie</b> (potiahnutím).</li>
      <li><b>Hľadanie</b> hore prehľadáva názvy, interpretov aj albumy (bez ohľadu na diakritiku).</li>
      <li><b>Rýchle príkazy</b> {{k:Ctrl+K}} – nájdete skladbu, playlist aj príkaz (napr. „ekvalizér“, „offline“) a spustíte ho Enterom.</li>
      <li><b>Hromadný výber:</b> podržte prst / kliknite na obal skladby – vyberiete viac skladieb a s nimi naraz pridáte do playlistu, upravíte údaje, stiahnete…</li>
      <li>Interpreti, Albumy a Žánre sú ďalšie pohľady na tú istú knižnicu.</li></ul>
      <div class="help-tip"><i class="bi bi-lightbulb"></i> V Nastaveniach → Vzhľad zvolíte, ktoré údaje sa ukazujú (rok, žáner, číslo skladby…) a či sa dlhé názvy skracujú alebo zalamujú.</div>` },

    { id: 'player', icon: 'bi-play-circle', title: 'Prehrávanie a stavový pás', html: `
      {{img:player|Spodný prehrávač: obal a názov, ovládanie, posuvník so značkami, VU meter, nástroje a hlasitosť. Nad ním čipy stavového pásu.}}
      <h3>Tlačidlá</h3>
      <ul><li><i class="bi bi-shuffle"></i> náhodne · <i class="bi bi-skip-start-fill"></i> predošlá (do 3 s od začiatku; inak skočí na začiatok) · <i class="bi bi-play-fill"></i> hrať/pauza · <i class="bi bi-skip-end-fill"></i> ďalšia · <i class="bi bi-repeat"></i> opakovanie (vyp. / všetko / 1 skladba)</li>
      <li><i class="bi bi-volume-down"></i><b>↓ Plynulo stíšiť a zastaviť</b>, <i class="bi bi-three-dots"></i> <b>ďalšie nástroje</b> (A–B slučka, tempo a výška, režim vystúpenia, mini prehrávač, časovač, budík), <i class="bi bi-sliders2-vertical"></i> ekvalizér, <i class="bi bi-list-ol"></i> fronta, hlasitosť.</li></ul>
      <h3>Stavový pás (čipy)</h3>
      <ul><li><b>Hrá z:</b> zoznam, z ktorého hudba hrá – kliknutím naň prejdete.</li>
      <li><b>Po skladbe:</b> čo sa stane po dohraní – ďalšia, zastaviť, znova, alebo pokračovať knižnicou / podobnými / náhodnými… Dá sa nastaviť aj ako výnimka len pre jednu skladbu.</li>
      <li><b>Opakovanie, Náhodne, Koniec fronty</b> (čo hrať, keď fronta dohrá).</li>
      <li><b>Zámok</b> – kliknutím zamknete prehrávanie, podržaním odomknete (viac v časti <a href="#help/protect">Ochrana prehrávania</a>).</li>
      <li>Keď sú zapnuté, zobrazia sa aj: <b>Karaoke</b>, <b>časovač vypnutia</b>, <b>A–B slučka</b>, <b>Tempo</b>, <b>Budík</b>, <b>Párty</b>. Ťuknutím na čip ich zmeníte alebo vypnete.</li></ul>
      {{img:nowplaying|Prehrávač na celú obrazovku (mobil): veľký obal alebo poznámka, analyzátor, ovládanie, tempo, A–B, stíšenie, hlasitosť.|phone}}
      <div class="help-tip"><i class="bi bi-lightbulb"></i> Na mobile sa prehrávač na celú obrazovku zatvára potiahnutím nadol alebo tlačidlom Späť. Hudbu ovládate aj zo zamknutej obrazovky a slúchadiel.</div>` },

    { id: 'queue', icon: 'bi-list-ol', title: 'Fronta', html: `
      {{img:queue|Fronta – čo práve hrá a čo bude nasledovať. Poradie zmeníte potiahnutím.}}
      <ul><li>Fronta vznikne, keď spustíte zoznam (playlist, album, výsledky hľadania…).</li>
      <li>V menu skladby (⋯) zvolíte <b>Prehrať ako ďalšiu</b> alebo <b>Pridať do fronty</b>.</li>
      <li>Poradie meníte potiahnutím, skladbu odstránite krížikom. Fronta aj pozícia sa pamätajú aj po zatvorení aplikácie.</li></ul>` },

    { id: 'playlists', icon: 'bi-collection-play', title: 'Playlisty, zložky a inteligentné playlisty', html: `
      {{img:playlists|Stránka Playlisty: zložky, bežné aj inteligentné playlisty. V menu vľavo sú ako strom.}}
      <h3>Bežný playlist</h3>
      <ul><li>Nový: tlačidlo <i class="bi bi-plus-lg"></i> pri nadpise <b>Playlisty</b> v menu.</li><li>Skladby pridáte z menu skladby (⋯) → <b>Pridať do playlistu</b>, alebo potiahnutím.</li>
      <li>V playliste môžete vytvárať aj <b>vnútorné zložky</b> (napr. „1. polčas“, „Prídavky“).</li></ul>
      <h3>Zložky playlistov</h3>
      <p>Tlačidlo <i class="bi bi-folder-plus"></i> vytvorí zložku; playlisty do nej presuniete potiahnutím alebo cez menu. Zložka sa dá prehrať celá, uložiť offline aj <b>stiahnuť ako ZIP so zachovanou štruktúrou</b>.</p>
      <h3>Inteligentný playlist <i class="bi bi-magic"></i></h3>
      <p>Plní sa sám podľa pravidiel – napr. „žáner obsahuje rock a hodnotenie aspoň 4 ★“ alebo „pridané za posledných 30 dní“. Vytvoríte ho tlačidlom <i class="bi bi-magic"></i> pri nadpise Playlisty.</p>
      <h3>Spoločný playlist</h3>
      <p>V menu playlistu → <b>Spoločný playlist</b> pozvete iného používateľa. Uvidí ho v menu a s právom úprav doň môže pridávať aj vlastné skladby.</p>` },

    { id: 'menu', icon: 'bi-three-dots', title: 'Menu skladby a hodnotenie', html: `
      {{img:ctx|Menu skladby: rýchle tlačidlá, hviezdičky hodnotenia a skupiny príkazov, ktoré sa rozbaľujú.}}
      <ul><li><b>Rýchle tlačidlá</b> hore: prehrať ďalšiu, do fronty, do playlistu, obľúbené.</li>
      <li><b>Hviezdičky</b> (1–5) – vaše hodnotenie. Podľa neho môžete zoraďovať a robiť inteligentné playlisty (napr. „najlepšie“).</li>
      <li>Skupiny: <b>Prehrávanie</b>, <b>Poznámky a text</b>, <b>Úprava</b> (údaje, obal, strih, editor), <b>Audiokniha a záložky</b>, <b>Karaoke a tempo</b>, <b>Zdieľanie a sťahovanie</b>, <b>Offline</b>, <b>Odstrániť</b>.</li>
      <li>Naposledy otvorená skupina ostane otvorená aj nabudúce.</li></ul>` },

    { id: 'notes', icon: 'bi-journal-richtext', title: 'Poznámky a texty piesní', html: `
      {{img:notes|Panel poznámok vpravo: poznámka zoznamu a predošlej, hranej a nasledujúcej skladby.}}
      <h3>Poznámky</h3>
      <ul><li>Ku každej skladbe, playlistu aj zložke si môžete písať poznámky s formátovaním, farbami a obrázkami (akordy, postup, poznámky k vystúpeniu…).</li>
      <li>Panel vpravo ukazuje poznámky otvoreného zoznamu alebo toho, čo hrá – podľa <b>Nastavenia → Poznámky a texty</b>.</li>
      <li>Všetky poznámky nájdete na stránke <b>Poznámky</b>.</li></ul>
      <h3>Text piesne</h3>
      {{img:lyrics|Editor textu: Nájsť na internete, načítať .lrc, synchronizovať s hudbou.}}
      <ol class="help-steps"><li>Menu skladby → <b>Text piesne</b>.</li><li>Kliknite <b>Nájsť na internete</b> – prehrávač nájde text v otvorenej databáze LRCLIB, často aj <b>synchronizovaný</b> (s časmi).</li>
      <li>Vyberte výsledok (<i>Použiť s časmi</i> alebo <i>Len text</i>), skontrolujte a kliknite <b>Uložiť</b>.</li></ol>
      <ul><li>Text môžete aj vložiť, načítať zo súboru .lrc/.txt, alebo sami <b>synchronizovať</b>: pustíte pieseň a pri každom riadku ťuknete na <b>Teraz</b>.</li>
      <li>Synchronizovaný text sa počas prehrávania zvýrazňuje (karaoke štýl).</li>
      <li>V Nastaveniach → Poznámky a texty môžete zapnúť <b>automatické dopĺňanie chýbajúcich textov</b> z internetu.</li></ul>` },

    { id: 'sound', icon: 'bi-sliders2-vertical', title: 'Ekvalizér, vizualizácia a karaoke', html: `
      {{img:eq|10-pásmový parametrický ekvalizér s krivkou, predvoľbami a vlastnými nastaveniami.}}
      <ul><li><b>Ekvalizér</b> {{k:E}} – 10 pásiem; každému zmeníte frekvenciu, zosilnenie, šírku (Q) aj typ. Predvoľby (Basy, Hlas, Rock…) a vlastné uložené nastavenia. Pripnutý ekvalizér {{k:Shift+E}} je stále na očiach.</li>
      <li><b>Vyrovnanie hlasitosti</b> (ReplayGain), <b>prelínanie</b> skladieb a <b>bez medzier</b> – Nastavenia → Prehrávanie.</li>
      <li><b>Vizualizácia</b> {{k:V}} – analyzátor (stĺpce, LED, vlna, kruh…) a VU meter (LED, ručičky…), farby a citlivosť.</li>
      <li><b>Karaoke</b> – menu skladby → Karaoke potlačí spev v strede nahrávky. Vypnete ho čipom <b>Karaoke: vypnúť</b> alebo tlačidlom v prehrávači.</li></ul>
      {{img:vis|Stránka Vizualizácia – veľký analyzátor a VU meter s nastaveniami.}}` },

    { id: 'tempo', icon: 'bi-speedometer2', title: 'Tempo a výška tónu (transpozícia)', html: `
      {{img:tempo|Okno Tempo a výška tónu: tempo 50–150 %, transpozícia ±12 poltónov, zapamätanie pre skladbu.}}
      <p>Otvoríte ho tlačidlom s rýchlosťou v prehrávači na celú obrazovku, v ponuke <i class="bi bi-three-dots"></i> alebo klávesom {{k:Shift+R}}.</p>
      <ul><li><b>Tempo</b> spomalí alebo zrýchli hudbu bez zmeny výšky – ideálne na nácvik (75 %) alebo podcasty (125 %).</li>
      <li><b>Výška tónu</b> posunie pieseň vyššie alebo nižšie bez zmeny tempa – po poltónoch (aj po pol poltóne). Klávesy {{k:Shift+↑}} / {{k:Shift+↓}}.</li>
      <li><b>Ako gramofón</b> – výška sa mení spolu s tempom.</li>
      <li><b>Zapamätať pre túto skladbu</b> – pri tejto piesni sa tempo a výška nastavia vždy samé (napr. spevák ju spieva o 2 poltóny nižšie). Pri ostatných sa vráti pôvodné nastavenie.</li></ul>
      <div class="help-tip"><i class="bi bi-info-circle"></i> Keď je tempo alebo výška zmenená, ukazuje to čip <b>Tempo</b> v stavovom páse. Transpozícia nefunguje pri prehrávaní cez Chromecast/AirPlay.</div>` },

    { id: 'abloop', icon: 'bi-arrow-repeat', title: 'A–B slučka a plynulé stíšenie', html: `
      {{img:ab|A–B slučka: vyznačený úsek na posuvníku a čip A–B v stavovom páse.}}
      <h3>A–B slučka – opakovanie úseku</h3>
      <ol class="help-steps"><li>Na začiatku úseku stlačte {{k:A}} (alebo <i class="bi bi-three-dots"></i> → A–B slučka, alebo tlačidlo <b>A–B</b> v prehrávači na celú obrazovku) – nastaví sa bod A.</li>
      <li>Na konci úseku stlačte znova – bod B. Úsek sa začne opakovať a na posuvníku je vyznačený.</li><li>Tretím stlačením (alebo ťuknutím na čip <b>A–B</b>) slučku zrušíte. Zruší sa aj pri zmene skladby.</li></ol>
      <h3>Plynulo stíšiť a zastaviť</h3>
      <p>Tlačidlo <i class="bi bi-volume-down"></i>↓ alebo {{k:Shift+Space}} hudbu počas niekoľkých sekúnd plynulo stíši a zastaví – žiadne useknutie v polovici tónu. Druhé stlačenie počas stišovania zastaví hneď. Dĺžku (2–15 s) nastavíte v <b>Nastavenia → Prehrávanie</b>.</p>` },

    { id: 'stage', icon: 'bi-easel3', title: 'Režim vystúpenia', html: `
      {{img:stage|Režim vystúpenia: veľký zostávajúci čas, stav, veľké tlačidlá a program vpravo.}}
      <p>Pre koncerty, divadlo, tanečné vystúpenia, cvičenia či prezentácie – keď hudbu púšťate „na povel“.</p>
      <ol class="help-steps"><li>Pripravte program – spustite playlist alebo zoraďte skladby vo <b>fronte</b>.</li><li>Otvorte <b>Režim vystúpenia</b> (menu Prehľad a nástroje, <i class="bi bi-three-dots"></i> v prehrávači alebo {{k:Shift+V}}).</li>
      <li>Po každej skladbe sa prehrávanie zastaví a <b>pripraví ďalšia</b>. Tlačidlom <b>Spustiť</b> / {{k:Enter}} ju pustíte, keď je javisko pripravené.</li></ol>
      <ul><li>Obrazovka nezhasne, zobrazí sa na celú obrazovku. Posledných 10 sekúnd čas bliká na červeno.</li>
      <li>Klávesy: {{k:Space}} hrať/pauza, {{k:Enter}} / {{k:→}} spustiť ďalšiu, {{k:←}} pripraviť predošlú, {{k:F}} plynulo stíšiť, {{k:S}} zastaviť na začiatok, {{k:Esc}} zavrieť.</li>
      <li>Ťuknutím na skladbu v programe ju pripravíte ako ďalšiu.</li>
      <li>Voľbu <b>Zastaviť po každej skladbe</b> môžete vypnúť – potom hrá program plynule, ale s veľkým ovládaním.</li></ul>` },

    { id: 'car', icon: 'bi-car-front-fill', title: 'Režim do auta', html: `
      <p>Obrazovka len s tým podstatným a veľkými tlačidlami, aby sa dala ovládať aj počas jazdy jedným ťuknutím.</p>
      <ul><li>Otvorenie: tlačidlo <i class="bi bi-car-front-fill"></i> hore v prehrávači na celú obrazovku, menu ⋯ → Režim do auta, alebo stránka Režim do auta v menu.</li>
      <li>Veľké tlačidlá: predošlá, hrať / pauza, ďalšia, tichšie, obľúbená, hlasnejšie. Potiahnutím prsta doľava / doprava prepnete skladbu (pri rádiu stanicu).</li>
      <li>Hore sú hodiny a odkiaľ hrá hudba, prepínač svetlého / tmavého režimu (pamätá sa zvlášť pre auto) a celej obrazovky; obrazovka nezhasne, kým je režim otvorený.</li>
      <li>Zavriete ho krížikom alebo tlačidlom Späť.</li>
      <li>Nastavenia → Prehrávanie → „Prehrávač otvárať v režime do auta“: ťuknutie na prehrávač otvorí rovno tento režim. Ako úvodnú obrazovku si môžete zvoliť aj „Režim do auta“.</li></ul>` },
    { id: 'books', icon: 'bi-book', title: 'Audioknihy, záložky a kapitoly', html: `
      <ul><li>Menu skladby → <b>Audiokniha a záložky</b> → <b>Režim audioknihy</b>: prehrávač si pamätá pozíciu (aj pri prepnutí na inú skladbu či zatvorení).</li>
      <li><b>Záložky a kapitoly</b> sa zobrazujú ako značky na posuvníku; tlačidlami ⟨| |⟩ skáčete medzi nimi.</li>
      <li>Všetky audioknihy s priebehom nájdete na stránke <b>Audioknihy</b>.</li></ul>` },

    { id: 'radio', icon: 'bi-broadcast', title: 'Internetové rádiá', html: `
      {{img:radio|Rádiá: vaše stanice (hrajúca je zvýraznená aj s názvom práve hranej skladby) a hľadanie v katalógu.}}
      <ul><li><b>Pridať adresu</b> – vložte adresu streamu (aj .pls / .m3u). Názov sa zistí automaticky.</li>
      <li><b>Nájsť stanicu</b> – katalóg tisícov staníc podľa názvu a krajiny.</li>
      <li>Pri rádiu vidíte <b>čo práve hrá</b> (ak to stanica vysiela) – v prehrávači, v hornej lište aj na zamknutej obrazovke. Dole na stránke je zoznam <b>Naposledy hrali</b>.</li>
      <li>Rádio hrá cez váš server, takže funguje ekvalizér, vizualizácia, budík aj diaľkové ovládanie. Tlačidlá Ďalšia/Predošlá prepínajú stanice.</li></ul>` },

    { id: 'podcasts', icon: 'bi-mic', title: 'Podcasty', html: `
      {{img:podcasts|Podcasty: odoberané podcasty s počtom nových epizód a vyhľadávanie v katalógu.}}
      <ol class="help-steps"><li>Otvorte <b>Podcasty</b> a vyhľadajte podcast podľa názvu, alebo kliknite <b>Pridať adresu RSS</b>.</li><li>Kliknite <b>Odoberať</b> – načítajú sa epizódy.</li>
      <li>Epizódu spustíte tlačidlom ▶. Prehrávač si pamätá, kde ste skončili; vypočuté epizódy sa označia <i class="bi bi-check-circle-fill text-success"></i>.</li></ol>
      {{img:podcast|Epizódy podcastu: priebeh počúvania, popis, označenie vypočutých.}}
      <ul><li><b>Nové epizódy</b> skontrolujete tlačidlom <i class="bi bi-arrow-clockwise"></i>.</li><li>Podcasty si zrýchlite v okne <a href="#help/tempo">Tempo</a> (napr. 125 %) – hlas ostane prirodzený.</li>
      <li>Epizódy aj obrázky idú cez váš server – podcastové servery nevidia vašu IP adresu.</li></ul>` },

    { id: 'party', icon: 'bi-balloon-heart', title: 'Párty pre hostí (QR kód)', html: `
      {{img:party|Párty: QR kód pre hostí a vpravo ich návrhy so schválením.}}
      <ol class="help-steps"><li>Otvorte <b>Párty pre hostí</b>, napíšte názov a zvoľte, z čoho môžu hostia vyberať (celá knižnica alebo jeden playlist).</li>
      <li>Kliknite <b>Spustiť párty</b>. Zobrazí sa <b>QR kód</b> – ukážte ho hosťom (tlačidlom ho zväčšíte na celú obrazovku) alebo pošlite odkaz.</li>
      <li>Hostia mobilom naskenujú kód, napíšu meno, vyhľadajú skladbu a ťuknú <b>Navrhnúť</b>. Nepotrebujú účet ani aplikáciu.</li>
      <li>Vám príde upozornenie a v zozname návrhov zvolíte <b>Ďalšia</b> (zahrá hneď po aktuálnej), <b>Na koniec</b> fronty, alebo ✕.</li></ol>
      {{img:party-guest|Stránka pre hostí na mobile: čo práve hrá, hľadanie a stav ich návrhov.|phone}}
      <ul><li><b>Schvaľovať automaticky</b> – návrhy idú rovno na koniec fronty.</li><li>Čip <b>Párty: návrhy</b> v stavovom páse ukazuje nevybavené návrhy.</li>
      <li>Hostia hudbu nesťahujú ani neprehrávajú, vidia len názvy. Odkaz platí zvolený čas alebo kým párty neukončíte.</li></ul>` },

    { id: 'alarm', icon: 'bi-alarm', title: 'Budík a časovač vypnutia', html: `
      {{img:alarm|Budík: čas, dni, čo hrať, hlasitosť a postupné zosilnenie.}}
      <h3>Budík</h3>
      <ul><li>Nastavte čas, dni v týždni a čo má hrať (obľúbené, playlist, inteligentný playlist alebo rádio).</li>
      <li>Hudba začne potichu a počas zvoleného času (napr. 1 minúta) sa zosilní na nastavenú hlasitosť.</li>
      <li>Ráno sa zobrazí okno <b>Odložiť</b> / <b>Vypnúť</b>.</li></ul>
      <div class="help-tip help-warn"><i class="bi bi-exclamation-triangle"></i> Webová aplikácia sa nevie zobudiť sama: prehrávač musí byť <b>otvorený</b> a zariadenie nesmie zaspať (zapnite „Nechať obrazovku zapnutú“ v Nastaveniach a dajte mobil do nabíjačky). Vyskúšajte si to tlačidlom <b>Vyskúšať teraz</b>.</div>
      <h3>Časovač vypnutia</h3>
      <p>{{k:T}} alebo <i class="bi bi-three-dots"></i> → Časovač vypnutia: hudba sa zastaví o 15–90 minút alebo po dohraní skladby. Zostávajúci čas ukazuje čip 🌙.</p>` },

    { id: 'mini', icon: 'bi-pip', title: 'Mini prehrávač v okne', html: `
      <p><i class="bi bi-three-dots"></i> → <b>Mini prehrávač v okne</b> ({{k:Shift+M}}) otvorí malé okno, ktoré je stále navrchu – nad inými programami. Má obal, názov, posuvník a tlačidlá (obľúbené, predošlá, hrať, ďalšia, stíšiť).</p>
      <div class="help-tip"><i class="bi bi-info-circle"></i> Funguje v Chrome a Edge na počítači. Na mobile hudbu ovládate z oznámení a zamknutej obrazovky.</div>` },

    { id: 'offline', icon: 'bi-cloud-check', title: 'Offline – hudba bez internetu', html: `
      {{img:offline|Stránka Offline: uložené skladby, obsadené miesto a automatické udržiavanie.}}
      <ul><li>Tlačidlo <b>Offline</b> pri zozname (alebo menu skladby) uloží skladby do zariadenia.</li>
      <li><b>Automaticky offline</b>: obľúbené, vybrané playlisty a nedávno hrané sa udržiavajú samé (zelený obláčik v menu).</li>
      <li>Bez internetu sa zobrazí <i class="bi bi-wifi-off"></i> Offline a hrajú len uložené skladby. Zmeny (obľúbené, poznámky, hodnotenia…) sa odošlú po pripojení.</li>
      <li>Pri výpadku siete počas hrania prehrávač počká a pokračuje sám („Čaká na internet“).</li></ul>` },

    { id: 'local', icon: 'bi-hdd', title: 'Hudba zo zariadenia (bez nahrávania)', html: `
      <p>Stránka <b>Zo zariadenia</b> prehrá priečinok z počítača alebo mobilu priamo – nič sa nenahrá na server. V Chrome/Edge si priečinok zapamätá (pri ďalšom otvorení stačí potvrdiť prístup), v iných prehliadačoch si skladby uloží do zariadenia.</p>` },

    { id: 'share', icon: 'bi-share', title: 'Zdieľanie, sťahovanie a export', html: `
      <ul><li><b>Zdieľať odkazom</b> (menu skladby alebo playlistu) – verejná stránka na počúvanie bez účtu, s platnosťou a voliteľným sťahovaním. Existujúce odkazy upravíte alebo zrušíte v okne Zdieľať aj v Nastaveniach.</li>
      <li><b>Stiahnuť ZIP</b> – skladba, zoznam, playlist aj celá zložka so zachovanými podzložkami a playlistom .m3u8.</li>
      <li><b>Export / import</b> – Nastavenia → Údaje: zálohy playlistov, poznámok a nastavení.</li></ul>` },

    { id: 'remote', icon: 'bi-phone', title: 'Diaľkové ovládanie', html: `
      {{img:remote|Diaľkové ovládanie: mobil ovláda prehrávač na počítači.}}
      <ol class="help-steps"><li>Na zariadení, ktoré hrá (napr. počítač pri reproduktoroch), otvorte <b>Diaľkové ovládanie</b> a zapnite <b>Povoliť ovládanie</b>.</li>
      <li>Na mobile prihlásenom do toho istého účtu otvorte tú istú stránku a vyberte zariadenie.</li><li>Ovládate hranie, hlasitosť, frontu a môžete púšťať skladby aj rádiá.</li></ol>` },

    { id: 'tools', icon: 'bi-grid', title: 'Tempo a mix, duplicity, štatistiky', html: `
      <ul><li><b>Tempo a mix</b> – zmeria BPM a tóninu (v prehliadači) a zostaví <b>plynulý mix</b> s podobným tempom a harmonicky príbuznými tóninami.</li>
      <li><b>Duplicity</b> – nájde rovnaké skladby a zlúči ich (playlisty, hodnotenie, história aj poznámky sa prenesú).</li>
      <li><b>Štatistiky</b> a <b>Môj rok v hudbe</b> – čo počúvate najviac, kedy a koľko.</li></ul>` },

    { id: 'editor', icon: 'bi-scissors', title: 'Úprava skladby, strih a editor', html: `
      {{img:editor|Editor: vlna skladby, výber úseku a úpravy (strih, stlmenie, hlasitosť, prechody, rýchlosť…).}}
      <ul><li><b>Upraviť údaje</b> – názov, interpret, album, žáner, rok, obal (aj vyhľadanie obalu na internete). Hromadne pre viac skladieb.</li>
      <li><b>Orezať</b> – nastaví začiatok a koniec a prechody bez úpravy súboru (dá sa vrátiť).</li>
      <li><b>Editor</b> – skutočná úprava v prehliadači: vystrihnúť, ponechať, stlmiť, ticho, rozdeliť, hlasitosť, normalizovať, prechody, rýchlosť, mono… s krokmi späť. Výsledok uloží ako MP3 (nahradí pôvodný alebo ako nová skladba).</li></ul>` },

    { id: 'protect', icon: 'bi-lock', title: 'Ochrana prehrávania (zámok, PIN, kiosk)', html: `
      <ul><li><b>Zámok</b> (čip v stavovom páse alebo {{k:L}}) – nikto nezastaví, nepreskočí ani nezavrie hudbu. Odomknete podržaním čipu, prípadne PIN kódom.</li>
      <li><b>Ochrana po funkciách</b> (Nastavenia → Ochrana) – pre zastavenie, preskočenie, posun, ťuknutie na skladbu, tlačidlá slúchadiel, Späť a zatvorenie zvolíte: povoliť / potvrdiť / dvojité ťuknutie / zablokovať.</li>
      <li><b>Kiosk</b> – skryje nastavenia a nahrávanie (napr. pre tablet na akcii).</li></ul>` },

    { id: 'settings', icon: 'bi-gear', title: 'Nastavenia a profily', html: `
      {{img:settings|Nastavenia sú rozdelené do kategórií s vyhľadávaním.}}
      <ul><li>Kategórie: Vzhľad, Prehrávanie, Poznámky a texty, Vizualizácia, Ochrana, Klávesové skratky, Offline, Účet a bezpečnosť, Údaje…</li><li><b>Úvodná obrazovka</b> (Vzhľad): stránka, ktorá sa otvorí po spustení – ktorákoľvek stránka (napr. Rádiá, Podcasty, Fronta), konkrétny playlist alebo „Posledná otvorená stránka“.</li>
      <li><b>Hľadanie v nastaveniach</b> nájde voľbu podľa slova.</li>
      <li><b>Profily nastavení</b> – uložte si celé nastavenie (napr. „Doma“, „Vystúpenie“, „Auto“) a jedným klikom ho načítajte.</li>
      <li>Nastavenia sa synchronizujú medzi zariadeniami prihlásenými do účtu.</li></ul>` },

    { id: 'keys', icon: 'bi-keyboard', title: 'Klávesové skratky', html: `
      <p>Všetky skratky si môžete zmeniť v <b>Nastavenia → Klávesové skratky</b>.</p>
      <div class="help-keys">
        <div>{{k:Space}} hrať / pauza</div><div>{{k:N}} ďalšia · {{k:P}} predošlá</div><div>{{k:←}} {{k:→}} posun o 10 s</div><div>{{k:↑}} {{k:↓}} hlasitosť</div>
        <div>{{k:M}} stlmiť</div><div>{{k:S}} náhodne · {{k:R}} opakovanie</div><div>{{k:F}} obľúbené</div><div>{{k:/}} hľadať · {{k:Ctrl+K}} rýchle príkazy</div>
        <div>{{k:E}} ekvalizér · {{k:Shift+E}} pripnúť</div><div>{{k:O}} prehrávač na celú obrazovku</div><div>{{k:Q}} fronta · {{k:V}} vizualizácia</div><div>{{k:Shift+N}} poznámky skladby</div>
        <div>{{k:T}} časovač vypnutia</div><div>{{k:L}} zámok</div><div>{{k:Shift+Space}} plynulo stíšiť a zastaviť</div><div>{{k:A}} A–B slučka</div>
        <div>{{k:Shift+R}} tempo a výška</div><div>{{k:Shift+↑}} {{k:Shift+↓}} transpozícia</div><div>{{k:Shift+V}} režim vystúpenia</div><div>{{k:Shift+M}} mini prehrávač</div>
        <div>{{k:?}} / {{k:F1}} návod</div><div>{{k:,}} nastavenia</div><div>{{k:Shift+T}} téma</div></div>` },

    { id: 'account', icon: 'bi-shield-lock', title: 'Účet a bezpečnosť', html: `
      <ul><li><b>Odtlačok prsta / Face ID</b> (passkey) – Nastavenia → Účet: prihlásenie bez hesla.</li>
      <li><b>E-mail</b> – po overení môžete obnoviť zabudnuté heslo a prihlásiť sa <b>jednorazovým odkazom</b> („Prihlásiť sa odkazom z e-mailu“ na prihlasovacej stránke). Pri prihlásení z nového zariadenia príde upozornenie.</li>
      <li><b>Aktívne prihlásenia</b> – zoznam zariadení; každé môžete odhlásiť.</li>
      <li>Citlivé akcie (zmena hesla, e-mailu, odtlačkov) vyžadujú zadať heslo znova.</li></ul>` },

    { id: 'admin', icon: 'bi-shield-check', title: 'Administrácia', admin: true, html: `
      <ul><li><b>Aktualizácia</b> – Administrácia → Aktualizácia → <b>Aktualizovať teraz</b> stiahne novú verziu z GitHubu, urobí zálohu a pri chybe sa vráti späť. Potom obnovte stránku (Ctrl+F5).</li>
      <li><b>Používatelia</b> – pozvánky, limity miesta, zablokovanie, obnova hesla e-mailom.</li>
      <li><b>E-mail</b> – odosielanie cez PHP mail() alebo vlastný SMTP server, testovací e-mail.</li>
      <li><b>Upratovanie</b> – staré súbory, záznamy, zálohy, optimalizácia databázy.</li></ul>` },

    { id: 'privacy', icon: 'bi-cookie', title: 'Súkromie a cookies', html: `
      <p>Prehrávač používa len <b>nevyhnutné cookies</b> (prihlásenie a rozpoznanie zariadenia kvôli bezpečnosti). Žiadne reklamy ani sledovanie. Podrobnosti a tlačidlo na vymazanie údajov z prehliadača nájdete na stránke <a href="{{base}}cookies.php">Súkromie a cookies</a>.</p>` },

    { id: 'faq', icon: 'bi-life-preserver', title: 'Riešenie problémov', html: `
      <dl>
        <dt>Po aktualizácii vyzerá aplikácia staro</dt><dd>Stlačte Ctrl+F5 (na mobile zatvorte a znova otvorte aplikáciu).</dd>
        <dt>Skladba sa neprehrá</dt><dd>Formát nemusí prehliadač podporovať (napr. WMA, APE). Server bez ffmpeg ho nevie previesť – použite MP3/M4A/FLAC.</dd>
        <dt>Hudba sa zastavila v aute / pri výpadku siete</dt><dd>Prehrávač čaká na internet a pokračuje sám. Pre istotu si playlist uložte <b>Offline</b>.</dd>
        <dt>Nevidím ekvalizér / vizualizáciu pri Chromecaste</dt><dd>Pri prehrávaní na inom zariadení sa zvuk neupravuje v prehliadači.</dd>
        <dt>Budík nezazvonil</dt><dd>Aplikácia musela byť otvorená a zariadenie nespalo. Pozrite časť <a href="#help/alarm">Budík</a>.</dd>
        <dt>Rádio nezobrazuje, čo hrá</dt><dd>Nie každá stanica posiela názov skladby. Pri tých, čo ho posielajú, sa zobrazí do pár sekúnd.</dd>
      </dl>` },
  ];

  let lastQ = '';
  function render(view, arg, ctx) {
    const { BASE, esc, admin } = ctx;
    const secs = SECTIONS.filter(s => !s.admin || admin);
    const fill = (html) => html
      .replace(/\{\{img:([\w-]+)\|([^|}]*)(\|phone)?\}\}/g, (m, n, cap, ph) => `<figure class="help-fig${ph ? ' phone' : ''}"><img src="${BASE}assets/help/${n}.jpg" alt="${esc(cap)}" loading="lazy" data-help-img><figcaption>${esc(cap)}</figcaption></figure>`)
      .replace(/\{\{k:([^}]+)\}\}/g, (m, k) => k.split('+').map(x => `<kbd>${esc(x)}</kbd>`).join('+'))
      .replace(/\{\{base\}\}/g, BASE);
    view.innerHTML = `<div class="view-header"><div class="vh-text"><h1 class="vh-title"><i class="bi bi-question-circle"></i> Návod</h1><div class="vh-sub">Všetko, čo prehrávač vie – krok za krokom, s obrázkami</div>
      <div class="vh-actions"><input type="search" class="form-control help-search" id="help-q" placeholder="Hľadať v návode… (napr. budík, offline, text)" aria-label="Hľadať v návode" value="${esc(lastQ)}"></div></div></div>
      <div class="help-wrap"><nav class="help-toc" id="help-toc">${secs.map(s => `<a href="#help/${s.id}" data-help-toc="${s.id}"><i class="bi ${s.icon}"></i> ${esc(s.title)}</a>`).join('')}</nav>
      <div class="help-body" id="help-body">${secs.map(s => `<section class="help-sec" id="help-${s.id}" data-help-sec="${s.id}"><h2 class="h4"><i class="bi ${s.icon}"></i> ${esc(s.title)}</h2>${fill(s.html)}</section>`).join('')}
      <p class="small text-body-secondary">Nenašli ste, čo hľadáte? Skúste <kbd>Ctrl</kbd>+<kbd>K</kbd> – rýchle príkazy nájdu aj funkcie.</p></div></div>`;
    const q = view.querySelector('#help-q');
    const filter = () => {
      lastQ = q.value.trim();
      const n = lastQ.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      view.querySelectorAll('[data-help-sec]').forEach(sec => {
        const txt = sec.textContent.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const on = !n || txt.includes(n);
        sec.hidden = !on;
        const a = view.querySelector(`[data-help-toc="${sec.dataset.helpSec}"]`); if (a) a.hidden = !on;
      });
    };
    q.addEventListener('input', filter);
    if (lastQ) filter();
    view.querySelectorAll('[data-help-toc]').forEach(a => a.addEventListener('click', (e) => {
      e.preventDefault();
      const el = view.querySelector('#help-' + a.dataset.helpToc);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      history.replaceState(history.state, '', '#help/' + a.dataset.helpToc);
    }));
    view.querySelectorAll('[data-help-img]').forEach(img => {
      img.addEventListener('click', () => window.open(img.src, '_blank', 'noopener'));
      img.addEventListener('error', () => { const f = img.closest('figure'); if (f) f.hidden = true; });
    });
    if (window.IntersectionObserver) {
      const io = new IntersectionObserver((ents) => ents.forEach(en => { if (en.isIntersecting) view.querySelectorAll('[data-help-toc]').forEach(a => a.classList.toggle('active', a.dataset.helpToc === en.target.dataset.helpSec)); }), { rootMargin: '-20% 0px -70% 0px' });
      view.querySelectorAll('[data-help-sec]').forEach(s => io.observe(s));
    }
    if (arg) {
      // Obrázky nad sekciou sa načítavajú postupne a posúvajú obsah – kým používateľ sám neroluje, držíme sekciu hore.
      let stop = false; const t0 = Date.now();
      const go = () => { if (stop || Date.now() - t0 > 5000) return; const el = view.querySelector('#help-' + arg); if (el && el.isConnected) el.scrollIntoView({ block: 'start', behavior: 'instant' }); };
      const halt = () => { stop = true; ['wheel', 'touchstart', 'keydown'].forEach(ev => window.removeEventListener(ev, halt)); };
      ['wheel', 'touchstart', 'keydown'].forEach(ev => window.addEventListener(ev, halt, { passive: true }));
      view.addEventListener('load', (e) => { if (e.target.tagName === 'IMG') go(); }, true);
      [80, 400, 1000, 2000].forEach(ms => setTimeout(go, ms));
    }
  }
  return { render, sections: SECTIONS };
})();
