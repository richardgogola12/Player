<?php
// Vzor konfigurácie. Skutočný config.php vytvorí install.php – ten sa do gitu nedáva.
return [
    'db_host' => 'localhost',
    'db_port' => 3306,
    'db_name' => 'nazov_databazy',
    'db_user' => 'pouzivatel',
    'db_pass' => 'heslo',
    'db_prefix' => 'player_',
    'app_name' => 'Player',
    // Unikátny názov session cookie – oddelí prihlásenie od iných aplikácií na serveri.
    'session_name' => 'PLAYER_XXXXXXXX',
    'secret' => 'nahodny-retazec',
    'max_upload_mb' => 200,
    // 'base_path' => '/player/', // voliteľné, ak automatická detekcia cesty nefunguje
    // 'app_url' => 'https://www.example.sk/player/', // voliteľné: pevná adresa aplikácie (odtlačok prsta)
    // 'storage_path' => '/home/ucet/player-data', // voliteľné: dáta mimo webového koreňa (presuňte tam obsah storage/)
];
