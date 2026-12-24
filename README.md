# Player – webový hudobný prehrávač

Osobný hudobný prehrávač v **PHP + Bootstrap 5** s databázou **MySQL**. Funguje na počítači aj na mobile a dá sa nainštalovať ako aplikácia (PWA).

## Funkcie

- **Účty:** registrácia, prihlásenie heslom a **prihlásenie odtlačkom prsta** (passkeys / WebAuthn: Touch ID, Face ID, Android, Windows Hello, bezpečnostný kľúč), **obnova zabudnutého hesla e-mailom** (odkaz platí 60 minút a len raz, po zmene sa odhlásia všetky zariadenia a príde upozornenie; limity proti zneužitiu, neprezradí, či účet existuje). E-mail si používateľ nastaví v Nastavenia → Účet, správca v Administrácii. Odosielanie cez PHP mail() alebo SMTP (heslo k SMTP je v databáze zašifrované) – Administrácia → Nastavenia → E-maily, s testovacím e-mailom
- **Knižnica:** skladby, interpreti, albumy, žánre, obľúbené, nedávno hrané, najhranejšie, vyhľadávanie (bez diakritiky), triedenie
- **Prehrávanie:** fronta (prehrať ako ďalšie, pridať do fronty, presúvanie, uloženie ako playlist), náhodne, opakovanie (všetko/jedna), pretáčanie, hlasitosť, rýchlosť 0,75×–2×, **10-pásmový parametrický ekvalizér** (frekvencia, zisk, Q a typ filtra pre každé pásmo, ťahateľná krivka, automatické predzosilnenie, 28 predvolieb + vlastné predvoľby uložené v účte; otvorí sa odkiaľkoľvek – tlačidlo hore, v prehrávači, klávesa E, Ctrl+K – a dá sa pripnúť nad obsah každej stránky), **časovač vypnutia**, ovládanie zo zamknutej obrazovky a slúchadiel (Media Session), klávesové skratky, zapamätanie si poslednej skladby a pozície
- **Playlisty:** vytváranie, premenovanie, zmena poradia, mazanie, **zložky a podzložky** zobrazené ako strom (v bočnom paneli aj na stránke Playlisty), prehratie celej zložky; **zložky aj na skladby vnútri playlistu**
- **Upload:** viac súborov naraz aj celé priečinky (výberom aj pretiahnutím, vrátane podpriečinkov), drag & drop kamkoľvek do aplikácie; pustením na playlist (alebo jeho zložku) sa skladby rovno pridajú a podpriečinky sa stanú zložkami v playliste, pustením na zložku playlistov alebo stránku Playlisty sa z každého priečinka stane playlist a z nadradených priečinkov zložky (existujúce zložky a playlisty s rovnakým názvom sa použijú znova), automatické načítanie tagov (ID3, Vorbis, MP4) a obalu albumu, úprava údajov a obalu
- **Offline na 100 %:** skutočná kontrola internetu (nielen Wi-Fi), pri výpadku internetu počas prehrávania sa to zistí do pár sekúnd: hrá ďalej skladba uložená v zariadení, inak sa prehrávanie pozastaví (v hornej lište „Čaká na internet“) a po pripojení pokračuje samo od toho istého miesta, automatické udržiavanie obľúbených / vybraných playlistov / naposledy prehraných v zariadení (označené zelenou ikonkou obláčika v menu, v strome playlistov a v hlavičke zoznamu), nahrávanie bez internetu (súbory čakajú v zariadení aj po zatvorení aplikácie), kontrola pripravenosti s doplnením chýbajúcich častí; zmeny urobené bez internetu (obľúbené, poznámky, texty, orezanie, playlisty, nastavenia) ostanú viditeľné aj po obnovení stránky offline a uložené skladby, ktorých súbor sa na serveri zmenil (napr. po strihu), sa po pripojení stiahnu znova
- **Odolné prehrávanie:** pokračovanie po prerušení (telefonát, slúchadlá, iná aplikácia), strážca zaseknutia, zámok s PIN-om, režim kiosk, obrazovka nezhasne, ochrana proti nechcenému prepnutiu skladby (dvojité ťuknutie s nastaviteľným časom medzi ťuknutiami 0,4–5 s)
- **Rýchle ovládanie:** rýchle príkazy a hľadanie (Ctrl+K), gestá na mobile (potiahnutie skladby = do fronty / obľúbená, prehrávača nahor = celá obrazovka, do strán = ďalšia / predchádzajúca), farba prehrávača podľa obalu, sprievodca pri prvom spustení
- **Stav prehrávača v hornej lište:** vedľa hľadania je vždy vidieť, či hudba hrá (zelená), je pozastavená (oranžová), načítava sa, zastavená alebo nastala chyba, plus názov skladby, odkiaľ hrá a čas; tlačidlo prehrá / pozastaví, klik na text vráti na zoznam, z ktorého hrá
- **Odkiaľ hrá hudba:** prehrávač si pamätá zoznam (playlist, zložku, album, vyhľadávanie…), z ktorého hrá; čip „Hrá z:“ v prehrávači a nadpis celoobrazovkového prehrávača vrátia na ten zoznam a ukážu hranú skladbu; v menu je playlist označený animáciou a nadradené zložky bodkou
- **Vlastné klávesové skratky:** každá akcia (prehrávanie, hlasitosť, ekvalizér, fronta, zámok, téma…) môže mať viac skratiek aj s Ctrl/Alt/Shift; nastavenie sa uloží do účtu
- **Vyhľadávanie vo všetkých rozbaľovacích zoznamoch** (ako Select2, bez jQuery): písaním sa zoznam filtruje, ovládanie šípkami a Enterom
- **Profily nastavení:** celé nastavenie (vzhľad, téma, prehrávanie, ochrana, ekvalizér, vizualizácia, poznámky, hlasitosť, rozloženie okien a panelov) sa dá uložiť pod názvom do účtu na webe a neskôr alebo na inom zariadení načítať; nastavenia sú rozdelené do kategórií s vyhľadávaním
- **Zo zariadenia (bez nahrávania):** hudba z priečinka v PC (Chrome/Edge si priečinok zapamätá a nové skladby nájde sám) alebo vybraná v telefóne (uloží sa len v prehliadači), prehrávanie cez ten istý prehrávač, prechádzanie podpriečinkov, funguje aj offline; voliteľne „Nahrať do knižnice“
- **Cieľ nahrávania (aj na mobile):** na stránke Nahrať sa dá zvoliť, kam sa skladby zaradia – do playlistu (alebo jeho zložky), alebo ako playlisty podľa priečinkov do zložky playlistov; „Nahrať sem“ je aj v menu playlistu a zložky
- **Výber viacerých položiek:** tlačidlo „Vybrať“ (na mobile aj podržanie prsta na riadku) označí skladby v playliste alebo playlisty a zložky na stránke Playlisty a jedným ťuknutím ich presunie do zložky
- **Dizajn:** svetlá, tmavá alebo automatická téma (podľa systému) s prepínačom v hornej lište, mobilné ovládanie (spodná navigácia, celoobrazovkový prehrávač)
- **VU meter** (LED, plynulý pás, analógové ručičky) a **grafický analyzátor** (stĺpce, LED, zrkadlo, krivka, vlna, kruh, osciloskop) s nastaveniami farieb, počtu pásiem, citlivosti, plynulosti a špičiek, aj na celú obrazovku
- **Poznámky ku skladbám** s formátovaním (nadpisy, zoznamy, citáty, farba textu a farebné zvýraznenie čitateľné vo svetlej aj tmavej téme, odkazy) a obrázkami (vloženie, Ctrl+V aj pretiahnutie); poznámky majú aj playlisty a zložky (na ich stránke a v paneli poznámok, keď z nich hrá hudba – v Nastaveniach sa dá zvlášť zapnúť poznámka playlistu, zložky aj nadradených zložiek); panel vpravo sa riadi otvoreným zoznamom (jeho poznámka a – ak v ňom hrá hudba – predošlá, hraná a ďalšia skladba v jeho poradí; v zozname, kde nič nehrá, sú poznámky všetkých jeho skladieb; dá sa prepnúť na „čo hrá“), panel s poznámkami predošlej, aktuálnej a nasledujúcej skladby sa dá zobraziť vo všetkých zoznamoch, všade, len v hranom zozname alebo nikde; stránka Poznámky ich radí podľa toho, čo práve hrá (alebo podľa naposledy otvoreného zoznamu, interpreta či názvu), alebo ukáže len to, čo máte otvorené – poznámky otvoreného playlistu / zložky (aj nadradených zložiek) a jeho skladieb
- **Nastavenia vzhľadu:** farba aplikácie, hustota zoznamov, údaje v zozname skladieb (názov, interpret, album, žáner, rok, číslo stopy) – každý zvlášť skryť, skrátiť alebo zobraziť celý na viac riadkov; celé dlhé názvy aj v menu a prehrávači, veľkosť písma, obaly, animácie, úvodná obrazovka (ktorákoľvek stránka vrátane rádií a podcastov, konkrétny playlist alebo posledná otvorená stránka) – ukladajú sa k účtu
- **Koniec hudby:** zastaviť, opakovať frontu, pokračovať knižnicou, podobnými, náhodnými, obľúbenými alebo nepočúvanými skladbami
- **Prehrávanie bez prestávok:** prelínanie skladieb (crossfade), prechod bez medzier (gapless), vyrovnanie hlasitosti (ReplayGain – hlasitosť sa zmeria v prehliadači a uloží k skladbe)
- **Úprava skladby (editor v prehliadači, bez ffmpeg):** v menu skladby „Upraviť / orezať skladbu“ – vlna s priblížením a posunom, výber ťahaním značiek [ ] (alebo Shift + ťahanie), kurzor, náhľad výberu, od kurzora aj v slučke. Nástroje: ponechať výber, vystrihnúť výber (s jemným prelínaním v mieste strihu), stíšiť výber, vložiť ticho, orezať ticho na začiatku a konci, **rozdeliť skladbu na dve**, hlasitosť výberu v dB, normalizácia, zosilnenie / stlmenie (fade in/out), rýchlosť, natrvalo použiť ekvalizér, mono, výmena kanálov, prehratie odzadu. **Späť / Znova** (8 krokov, Ctrl+Z / Ctrl+Y), klávesy (medzerník, I, O, A, Delete, šípky, +/−), upozornenie pred zatvorením s neuloženými úpravami. Výsledok sa uloží ako nová skladba alebo nahradí súbor (MP3 128–320 kb/s, kóduje prehliadač pomocou LAME/lamejs, LGPL, assets/vendor/lamejs; ak má server ffmpeg, jednoduchý strih vie urobiť aj on), alebo sa stiahne ako MP3 / WAV. Orezanie **bez úpravy súboru** (prehrávač len preskočí začiatok a skončí skôr, so zosilnením a stlmením) funguje aj offline a dá sa zrušiť. Skladby uložené offline sa dajú upravovať a sťahovať aj bez internetu.
- **Texty piesní:** synchronizované (.lrc) aj obyčajné, zobrazenie počas prehrávania, editor so synchronizáciou ťuknutím, načítanie z .lrc súboru a ID3 tagov pri nahrávaní
- **Inteligentné playlisty:** plnia sa samy podľa pravidiel (žáner, rok, počet prehratí, naposledy hrané, obľúbené…)
- **Štatistiky:** počúvanosť po dňoch, hodinách a dňoch v týždni, top skladby, interpreti a albumy
- **Menu skladby po kategóriách:** hore rýchle tlačidlá (ako ďalšia, do fronty, do playlistu, obľúbiť) a hviezdičky, pod tým rozbaľovacie skupiny Prejsť na · Poznámky a text · Audiokniha a záložky · Upraviť · Súbor a zdieľanie · V tomto playliste (otvorená skupina sa pamätá)
- **Hodnotenie hviezdičkami (1–5):** v menu skladby aj v celoobrazovkovom prehrávači, zobrazenie v zozname, triedenie a pravidlá inteligentných playlistov
- **Audioknihy a dlhé nahrávky:** režim audioknihy si pamätá miesto, kde ste skončili (aj na inom zariadení), záložky a kapitoly (aj automaticky „každých X minút“), značky na lište priebehu a tlačidlá predošlá/ďalšia kapitola, stránka Audioknihy s priebehom
- **Internetové rádiá:** vlastné adresy streamov (aj .pls/.m3u) a vyhľadávanie v katalógu radio-browser.info; stream ide cez server (`radio.php`), takže funguje ekvalizér, analyzátor aj http stanice na https stránke; server pustí len verejné adresy (nie vnútornú sieť)
- **Tempo (BPM) a tónina:** meranie v prehliadači (bez ffmpeg), zobrazenie v Camelot zápise, triedenie, stránka Tempo a mix s „plynulým mixom“ (podobné tempo + harmonicky príbuzná tónina, s prelínaním)
- **Karaoke:** potlačenie spevu počas prehrávania (stred stereo obrazu, basy ostanú) spolu s textom piesne; v editore aj trvalá úprava „Potlačiť spev“
- **Duplicity:** nájdenie rovnakých skladieb (názov + interpret, voliteľne aj dĺžka), návrh najkvalitnejšej kópie a zlúčenie – playlisty, obľúbené, história, poznámky, texty a hodnotenie sa prenesú
- **Môj rok v hudbe:** ročný prehľad (hodiny, skladba a interpret roka, najdlhšia séria, mesiace, top zoznamy) s uložením top skladieb ako playlist
- **Spoločné playlisty:** pozvanie iných používateľov aplikácie (len počúvanie alebo aj pridávanie vlastných skladieb); člen môže playlist opustiť, jeho skladby z playlistu odídu s ním
- **Diaľkové ovládanie z mobilu:** zariadenie s hudbou (napr. PC) povolí ovládanie, druhé zariadenie v tom istom účte ho ovláda – prehrať/pauza, ďalšia, pretáčanie, hlasitosť, fronta, pustenie skladby alebo rádia
- **Režim vystúpenia (Shift+V):** celá obrazovka s veľkým názvom, časom a ďalšou skladbou; po skladbe zastaví a pripraví ďalšiu, Enter / medzerník ju spustí, Esc zavrie – na živé vystúpenia, divadlo, tanečné hodiny
- **Režim do auta:** obrazovka len s podstatným – veľké tlačidlá (predošlá, hrať/pauza, ďalšia, hlasitosť, obľúbená), gestá potiahnutím, hodiny, obrazovka nezhasne; voliteľne sa prehrávač otvára rovno v ňom
- **Plynulé stíšenie (Shift+medzerník):** zastavenie s postupným stíšením (dĺžka v Nastaveniach), opätovné ťuknutie zruší
- **A–B slučka (A):** opakovanie vybranej časti skladby (napr. na nácvik), značky na lište priebehu
- **Tempo a výška tónu (Shift+R):** rýchlosť 0,5–2× bez zmeny výšky a transpozícia ±12 poltónov (Shift+↑/↓), výška sa môže pamätať pre každú skladbu
- **Rádio bez výpadkov:** pri výpadku internetu, zaseknutí alebo ukončení spojenia serverom sa rádio samo znova pripojí k tej istej stanici; po pauze dlhšej ako 10 s hrá znova naživo (nie starý záznam z vyrovnávacej pamäte)
- **Rádio – teraz hrá:** názov práve hranej piesne zo streamu (ICY) v prehrávači a zoznam „Naposledy hrali“
- **Texty z internetu:** v okne textu tlačidlo „Nájsť na internete“ (LRCLIB, aj synchronizované), voliteľne automaticky
- **Budík:** zobudenie hudbou (obľúbené, playlist, rádio…) v zvolené dni s postupným zosilnením a odložením; funguje, keď je aplikácia otvorená
- **Mini prehrávač (Shift+M):** malé okno, ktoré zostane nad ostatnými oknami (Chrome/Edge)
- **Podcasty:** odber cez RSS alebo vyhľadanie, zoznam epizód, pamätanie miesta, kde ste skončili; epizódy idú cez server
- **Párty odkaz s QR kódom:** hostia bez účtu navrhujú skladby z vybraného playlistu, vy ich schvaľujete (hneď ako ďalšiu / do fronty / zamietnuť); obmedzenie počtu návrhov
- **Návod v aplikácii (? / F1):** podrobný návod s obrázkami a vyhľadávaním (menu → Návod)
- **Súkromie a cookies:** stránka s prehľadom cookies a údajov v prehliadači a tlačidlom na ich vymazanie; iba nevyhnutné cookies, bez sledovania
- **Zdieľanie odkazom:** verejný odkaz na skladbu alebo playlist (voliteľne so sťahovaním a dátumom platnosti), kedykoľvek zrušiteľný
- **Hromadná úprava:** interpret, album, žáner a rok naraz pre celý album, playlist alebo výber; **vyhľadanie obalu** na internete (iTunes, MusicBrainz / Cover Art Archive)
- **Export a záloha:** stiahnutie vlastných údajov (JSON) a ich obnova, stiahnutie hudby ako ZIP (celá knižnica po interpretoch/albumoch, album, playlist aj so zložkami v ňom, **celá zložka playlistov so všetkými podzložkami** – štruktúra priečinkov ostane zachovaná, názvy sa očistia od znakov nepovolených vo Windows/macOS/Androide) aj s playlistami .m3u8; admin si stiahne SQL zálohu databázy
- **Chromecast / AirPlay:** tlačidlo <i>cast</i> v prehrávači (zobrazí sa, len keď prehliadač nájde zariadenie) – pozri obmedzenia nižšie
- **PWA:** inštalácia na plochu, offline stránka, cache statických súborov a obalov
- **Administrácia:** **aktualizácia cez web z GitHubu so zálohou a obnovou**, prehľad, správa používateľov (admin práva, reset hesla, zmazanie), všetky skladby, **upratovanie projektu** (osirelé súbory, chýbajúce súbory, nepoužívané obaly, dočasné súbory, expirované session, staré záznamy, prázdne playlisty, optimalizácia tabuliek, zmazanie install.php), nastavenia registrácie, kontrola tabuliek, záznam akcií

## Podporované formáty

| Prehrávajú sa priamo v prehliadači | Bez konverzie väčšinou nehrajú |
|---|---|
| MP3, M4A/AAC/MP4, OGG/OGA, OPUS, WAV, FLAC, WEBM/WEBA | WMA, AIFF, APE, ALAC, AMR |

Ak je na serveri dostupný **ffmpeg** (a PHP funkcia `exec`), nenatívne formáty sa pri nahraní automaticky skonvertujú do MP3. Bez ffmpeg sa uložia, ale prehliadač ich nemusí prehrať (Safari zvládne AIFF a ALAC). FLAC a OPUS nemusia ísť na starších iPhonoch (iOS < 17).

## Chromecast a AirPlay – čo funguje a čo nie

Prehrávač používa štandardné **Remote Playback API** prehliadača. Zariadeniu (Chromecast, AirPlay reproduktor, Apple TV) sa pošle dočasný podpísaný odkaz na skladbu (platí 6 hodín) a zariadenie si ju stiahne priamo zo servera.

- **Funguje:** Chrome na Androide → Chromecast; Safari na iPhone/iPade/Macu → AirPlay. Tlačidlo sa ukáže len vtedy, keď prehliadač zariadenie v sieti nájde.
- **Chrome na počítači:** tlačidlo väčšinou neukáže nič – použite menu Chrome **⋮ → Prenášať… → Prenášať kartu**, ktoré pošle zvuk celej karty (aj s ekvalizérom).
- **Firefox:** cast nepodporuje.
- Na zariadení **nefungujú ekvalizér, prelínanie (crossfade), gapless ani vyrovnanie hlasitosti** – zariadenie prehráva pôvodný súbor. Vizualizácia v aplikácii beží ďalej, len potichu.
- Server musí byť dostupný zo siete zariadenia (verejná adresa s HTTPS je ideálna). Skladby uložené iba offline sa poslať nedajú.
- Formát musí podporovať aj zariadenie (MP3, AAC/M4A, FLAC, OGG, WAV bežne áno).
- Ovládanie (pauza, ďalšia, pretáčanie) ide z aplikácie; drobné oneskorenie (1–2 s) medzi aplikáciou a zariadením je normálne.

## Inštalácia

1. Nahrajte súbory na server (napr. do priečinka `/player/`).
2. Uistite sa, že PHP môže zapisovať do koreňa aplikácie (kvôli `config.php`) a do `storage/`.
3. Otvorte `https://vasa-domena.sk/player/install.php`, vyplňte údaje k MySQL a admin účet.
4. Ak niečo nefunguje, otvorte `check.php` – ukáže chýbajúce alebo prázdne súbory, práva, PHP rozšírenia a spojenie s databázou.
5. Inštalátor vytvorí tabuľky s prefixom `player_`, zapíše `config.php` a zamkne sa. Potom ho môžete zmazať v Administrácii → Upratovanie.

**Požiadavky:** PHP 8.0+, rozšírenia `pdo_mysql`, `openssl`, `mbstring`, `fileinfo` (odporúčané `gd`), MySQL 5.7+ / MariaDB 10.3+. Pre odtlačok prsta je nutné **HTTPS**.

Limit veľkosti uploadu nastavujú `.htaccess` (mod_php) a `.user.ini` (PHP-FPM) na 256 MB; hosting ho môže obmedziť.

## Bezpečnosť a viac aplikácií na jednom serveri

- Session má **vlastný unikátny názov** cookie (vygeneruje ho inštalátor), cookie platí **len pre cestu aplikácie**, session súbory sa ukladajú do vlastného `storage/sessions` a všetky dáta sú pod kľúčom `$_SESSION['player']`. Prihlásenie sa tak nebije s inými PHP aplikáciami na serveri.
- Heslá: `password_hash`, ochrana proti hádaniu (max. 8 neúspešných pokusov / 15 min / IP), CSRF tokeny, `session_regenerate_id` pri prihlásení.
- Hudba nie je verejne dostupná: `storage/` je zakázaný cez `.htaccess` a súbory sa streamujú cez `stream.php` len prihlásenému vlastníkovi (s podporou pretáčania – HTTP Range).
- `config.php` s heslom do databázy je v `.gitignore` – **nikdy ho necommitujte**. Vzor je v `config.example.php`.
- Content-Security-Policy (skripty len z vlastného servera), HSTS pri HTTPS, Permissions-Policy.
- Ochrana proti hádaniu hesla aj na **účet** (max. 10 neúspešných pokusov / 15 min z akýchkoľvek IP).
- Zoznam prihlásených zariadení, „odhlásiť všetky ostatné“, odhlásenie po neaktivite (nastaviteľné), po zmene hesla sa ostatné zariadenia odhlásia.
- Citlivé akcie (administrácia, pridanie/odstránenie odtlačku) vyžadujú heslo zadané v posledných 15 minútach.
- Adresa pre odtlačok prsta sa uloží pri prvom použití (alebo `'app_url'` v `config.php`), nedá sa podvrhnúť hlavičkou Host.
- Registrácia: otvorená / len s pozvánkou / vypnutá. Kvóta miesta a limit nahratí za hodinu.
- `check.php` ukazuje podrobnosti len prihlásenému administrátorovi.
- E-mail účtu sa overuje odkazom; obnova hesla a prihlásenie odkazom (platí 15 minút, raz) fungujú len na overený e-mail.
- Upozornenie e-mailom pri prihlásení z nového zariadenia (dá sa vypnúť v Nastavenia → Účet); administrátor môže dostávať e-mail pri novej registrácii a pri zablokovanom účte (Administrácia → Nastavenia → E-mail).
- Dáta môžu byť mimo webového koreňa: v `config.php` nastavte `'storage_path' => '/cesta/mimo/webu'` a presuňte tam obsah `storage/`. Administrácia → Nastavenia overí, či `storage/` nie je dostupný z webu.

### Nginx

Ak server beží na Nginx, `.htaccess` sa neuplatní. Pridajte:

```nginx
location ^~ /player/storage/ { deny all; }
location ^~ /player/inc/ { deny all; }
location = /player/config.php { deny all; }
client_max_body_size 260m;
```

## Štruktúra

```
index.php        aplikácia (SPA)          api.php      JSON API
login.php        prihlásenie              stream.php   streamovanie hudby
register.php     registrácia              cover.php    obaly albumov
forgot.php, reset.php, verify.php  e-mailové odkazy  radio.php  stream rádia cez server
podcast.php      epizódy a obrázky podcastov  party.php  stránka pre hostí párty
cookies.php      súkromie a cookies
admin.php        administrácia            manifest.php, sw.js  PWA
install.php      inštalátor               inc/         PHP knižnice (DB, session, WebAuthn, upratovanie)
assets/          CSS, JS, ikony, Bootstrap   storage/  hudba, obaly, session (mimo webu)
```
