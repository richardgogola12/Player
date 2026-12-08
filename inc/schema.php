<?php
/** Definícia tabuliek. Všetky majú prefix (predvolene player_). */
declare(strict_types=1);

function player_schema(string $p): array
{
    $opt = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
    return [
        "CREATE TABLE IF NOT EXISTS `{$p}users` (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            username VARCHAR(50) NOT NULL UNIQUE,
            email VARCHAR(190) NULL UNIQUE,
            password_hash VARCHAR(255) NOT NULL,
            is_admin TINYINT(1) NOT NULL DEFAULT 0,
            created_at DATETIME NOT NULL,
            last_login DATETIME NULL
        ) $opt",
        "CREATE TABLE IF NOT EXISTS `{$p}webauthn` (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            user_id INT UNSIGNED NOT NULL,
            credential_id VARCHAR(512) NOT NULL,
            public_key TEXT NOT NULL,
            sign_count INT UNSIGNED NOT NULL DEFAULT 0,
            name VARCHAR(100) NOT NULL DEFAULT '',
            created_at DATETIME NOT NULL,
            last_used DATETIME NULL,
            UNIQUE KEY uq_cred (credential_id(255)),
            KEY idx_user (user_id),
            CONSTRAINT `fk_{$p}wa_user` FOREIGN KEY (user_id) REFERENCES `{$p}users`(id) ON DELETE CASCADE
        ) $opt",
        "CREATE TABLE IF NOT EXISTS `{$p}tracks` (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            user_id INT UNSIGNED NOT NULL,
            title VARCHAR(255) NOT NULL,
            artist VARCHAR(255) NOT NULL DEFAULT '',
            album VARCHAR(255) NOT NULL DEFAULT '',
            genre VARCHAR(100) NOT NULL DEFAULT '',
            year SMALLINT UNSIGNED NULL,
            track_no SMALLINT UNSIGNED NULL,
            duration DECIMAL(10,2) NOT NULL DEFAULT 0,
            file_name VARCHAR(255) NOT NULL,
            original_name VARCHAR(255) NOT NULL DEFAULT '',
            file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
            mime VARCHAR(100) NOT NULL DEFAULT '',
            format VARCHAR(10) NOT NULL DEFAULT '',
            cover VARCHAR(255) NULL,
            play_count INT UNSIGNED NOT NULL DEFAULT 0,
            last_played DATETIME NULL,
            created_at DATETIME NOT NULL,
            KEY idx_user (user_id),
            KEY idx_artist (user_id, artist(100)),
            KEY idx_album (user_id, album(100)),
            CONSTRAINT `fk_{$p}tr_user` FOREIGN KEY (user_id) REFERENCES `{$p}users`(id) ON DELETE CASCADE
        ) $opt",
        "CREATE TABLE IF NOT EXISTS `{$p}playlists` (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            user_id INT UNSIGNED NOT NULL,
            name VARCHAR(120) NOT NULL,
            created_at DATETIME NOT NULL,
            updated_at DATETIME NOT NULL,
            KEY idx_user (user_id),
            CONSTRAINT `fk_{$p}pl_user` FOREIGN KEY (user_id) REFERENCES `{$p}users`(id) ON DELETE CASCADE
        ) $opt",
        "CREATE TABLE IF NOT EXISTS `{$p}playlist_tracks` (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            playlist_id INT UNSIGNED NOT NULL,
            track_id INT UNSIGNED NOT NULL,
            position INT UNSIGNED NOT NULL DEFAULT 0,
            KEY idx_pl (playlist_id, position),
            CONSTRAINT `fk_{$p}pt_pl` FOREIGN KEY (playlist_id) REFERENCES `{$p}playlists`(id) ON DELETE CASCADE,
            CONSTRAINT `fk_{$p}pt_tr` FOREIGN KEY (track_id) REFERENCES `{$p}tracks`(id) ON DELETE CASCADE
        ) $opt",
        "CREATE TABLE IF NOT EXISTS `{$p}favorites` (
            user_id INT UNSIGNED NOT NULL,
            track_id INT UNSIGNED NOT NULL,
            created_at DATETIME NOT NULL,
            PRIMARY KEY (user_id, track_id),
            CONSTRAINT `fk_{$p}fav_user` FOREIGN KEY (user_id) REFERENCES `{$p}users`(id) ON DELETE CASCADE,
            CONSTRAINT `fk_{$p}fav_tr` FOREIGN KEY (track_id) REFERENCES `{$p}tracks`(id) ON DELETE CASCADE
        ) $opt",
        "CREATE TABLE IF NOT EXISTS `{$p}history` (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            user_id INT UNSIGNED NOT NULL,
            track_id INT UNSIGNED NOT NULL,
            played_at DATETIME NOT NULL,
            KEY idx_user (user_id, played_at),
            CONSTRAINT `fk_{$p}h_user` FOREIGN KEY (user_id) REFERENCES `{$p}users`(id) ON DELETE CASCADE,
            CONSTRAINT `fk_{$p}h_tr` FOREIGN KEY (track_id) REFERENCES `{$p}tracks`(id) ON DELETE CASCADE
        ) $opt",
        "CREATE TABLE IF NOT EXISTS `{$p}login_attempts` (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            ip VARCHAR(45) NOT NULL,
            username VARCHAR(64) NOT NULL DEFAULT '',
            success TINYINT(1) NOT NULL DEFAULT 0,
            attempted_at DATETIME NOT NULL,
            KEY idx_ip (ip, attempted_at)
        ) $opt",
        "CREATE TABLE IF NOT EXISTS `{$p}settings` (
            k VARCHAR(64) NOT NULL PRIMARY KEY,
            v TEXT NOT NULL
        ) $opt",
        "CREATE TABLE IF NOT EXISTS `{$p}notes` (
            track_id INT UNSIGNED NOT NULL PRIMARY KEY,
            user_id INT UNSIGNED NOT NULL,
            content MEDIUMTEXT NOT NULL,
            updated_at DATETIME NOT NULL,
            KEY idx_user (user_id),
            CONSTRAINT `fk_{$p}n_tr` FOREIGN KEY (track_id) REFERENCES `{$p}tracks`(id) ON DELETE CASCADE,
            CONSTRAINT `fk_{$p}n_user` FOREIGN KEY (user_id) REFERENCES `{$p}users`(id) ON DELETE CASCADE
        ) $opt",
        "CREATE TABLE IF NOT EXISTS `{$p}user_sessions` (
            id CHAR(64) NOT NULL PRIMARY KEY,
            user_id INT UNSIGNED NOT NULL,
            created_at DATETIME NOT NULL,
            last_seen DATETIME NOT NULL,
            ip VARCHAR(45) NOT NULL DEFAULT '',
            user_agent VARCHAR(255) NOT NULL DEFAULT '',
            KEY idx_user (user_id),
            CONSTRAINT `fk_{$p}us_user` FOREIGN KEY (user_id) REFERENCES `{$p}users`(id) ON DELETE CASCADE
        ) $opt",
        "CREATE TABLE IF NOT EXISTS `{$p}invites` (
            code VARCHAR(40) NOT NULL PRIMARY KEY,
            created_by INT UNSIGNED NULL,
            note VARCHAR(120) NOT NULL DEFAULT '',
            max_uses INT UNSIGNED NOT NULL DEFAULT 1,
            uses INT UNSIGNED NOT NULL DEFAULT 0,
            expires_at DATETIME NULL,
            created_at DATETIME NOT NULL
        ) $opt",
        "CREATE TABLE IF NOT EXISTS `{$p}track_meta` (
            track_id INT UNSIGNED NOT NULL PRIMARY KEY,
            gain DECIMAL(6,2) NULL,
            peak DECIMAL(7,4) NULL,
            lyrics MEDIUMTEXT NULL,
            updated_at DATETIME NOT NULL,
            CONSTRAINT `fk_{$p}tm_tr` FOREIGN KEY (track_id) REFERENCES `{$p}tracks`(id) ON DELETE CASCADE
        ) $opt",
        "CREATE TABLE IF NOT EXISTS `{$p}shares` (
            token VARCHAR(40) NOT NULL PRIMARY KEY,
            user_id INT UNSIGNED NOT NULL,
            kind VARCHAR(16) NOT NULL,
            ref_id INT UNSIGNED NOT NULL,
            allow_download TINYINT(1) NOT NULL DEFAULT 0,
            views INT UNSIGNED NOT NULL DEFAULT 0,
            expires_at DATETIME NULL,
            created_at DATETIME NOT NULL,
            KEY idx_user (user_id),
            CONSTRAINT `fk_{$p}sh_user` FOREIGN KEY (user_id) REFERENCES `{$p}users`(id) ON DELETE CASCADE
        ) $opt",
        "CREATE TABLE IF NOT EXISTS `{$p}profiles` (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            user_id INT UNSIGNED NOT NULL,
            name VARCHAR(80) NOT NULL,
            data MEDIUMTEXT NOT NULL,
            created_at DATETIME NOT NULL,
            updated_at DATETIME NOT NULL,
            KEY idx_user (user_id),
            CONSTRAINT `fk_{$p}pr_user` FOREIGN KEY (user_id) REFERENCES `{$p}users`(id) ON DELETE CASCADE
        ) $opt",
        "CREATE TABLE IF NOT EXISTS `{$p}item_notes` (
            user_id INT UNSIGNED NOT NULL,
            kind CHAR(1) NOT NULL,
            ref VARCHAR(64) NOT NULL,
            content MEDIUMTEXT NOT NULL,
            updated_at DATETIME NOT NULL,
            PRIMARY KEY (user_id, kind, ref),
            CONSTRAINT `fk_{$p}in_user` FOREIGN KEY (user_id) REFERENCES `{$p}users`(id) ON DELETE CASCADE
        ) $opt",
        "CREATE TABLE IF NOT EXISTS `{$p}track_trim` (
            track_id INT UNSIGNED NOT NULL PRIMARY KEY,
            start_at DECIMAL(10,3) NOT NULL DEFAULT 0,
            end_at DECIMAL(10,3) NULL,
            fade_in DECIMAL(5,2) NOT NULL DEFAULT 0,
            fade_out DECIMAL(5,2) NOT NULL DEFAULT 0,
            updated_at DATETIME NOT NULL,
            CONSTRAINT `fk_{$p}tt_tr` FOREIGN KEY (track_id) REFERENCES `{$p}tracks`(id) ON DELETE CASCADE
        ) $opt",
        "CREATE TABLE IF NOT EXISTS `{$p}password_resets` (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            user_id INT UNSIGNED NULL,
            token_hash CHAR(64) NOT NULL,
            ip VARCHAR(45) NOT NULL DEFAULT '',
            created_at DATETIME NOT NULL,
            expires_at DATETIME NOT NULL,
            used_at DATETIME NULL,
            UNIQUE KEY uq_token (token_hash),
            KEY idx_ip (ip, created_at),
            KEY idx_user (user_id, created_at),
            CONSTRAINT `fk_{$p}pwr_user` FOREIGN KEY (user_id) REFERENCES `{$p}users`(id) ON DELETE CASCADE
        ) $opt",
        "CREATE TABLE IF NOT EXISTS `{$p}admin_log` (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            user_id INT UNSIGNED NULL,
            action VARCHAR(100) NOT NULL,
            details TEXT NULL,
            created_at DATETIME NOT NULL
        ) $opt",
    ];
}

const PLAYER_SCHEMA_VERSION = 9;

function player_table_names(): array
{
    return ['users', 'webauthn', 'tracks', 'playlists', 'playlist_tracks', 'favorites', 'history', 'login_attempts', 'settings', 'admin_log', 'notes', 'user_sessions', 'invites', 'track_meta', 'shares', 'profiles', 'item_notes', 'track_trim', 'password_resets'];
}
