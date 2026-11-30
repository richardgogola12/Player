<?php
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';

// Odhlásenie len cez POST s CSRF tokenom (ochrana pred odhlásením cez cudzí odkaz).
if ($_SERVER['REQUEST_METHOD'] === 'POST' && csrf_check($_POST['csrf'] ?? null)) {
    logout_user();
}
header('Location: ' . base_path() . 'login.php');
