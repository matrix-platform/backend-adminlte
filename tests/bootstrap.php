<?php

$adminlte = dirname(__DIR__) . '/';
$core = rtrim(getenv('MATRIX_CORE') ?: dirname($adminlte) . '/core', '/') . '/';

if (!is_file("{$core}tests/bootstrap.php")) {
    fwrite(STDERR, "MATRIX_CORE must point to matrix-platform/core (tried {$core})\n");
    exit(1);
}

define('ADMINLTE_HOME', $adminlte);
define('MATRIX_CORE', $core);
define('RESOURCE_FOLDERS', ['backend-adminlte' => $adminlte, 'core' => $core]);

require "{$core}tests/bootstrap.php";
