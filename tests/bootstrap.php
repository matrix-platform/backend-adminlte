<?php

$core = rtrim(getenv('MATRIX_CORE'), '/') . '/';

define('ADMINLTE_HOME', dirname(__DIR__) . '/');
define('RESOURCE_FOLDERS', ['backend-adminlte' => ADMINLTE_HOME, 'core' => $core]);

// 守門元件、錯誤處理與相依套件都由 core 的 bootstrap 載入
require "{$core}tests/bootstrap.php";

spl_autoload_register(function ($name) {
    $prefix = 'BackendAdminlte\\Tests\\Support\\';

    if (strncmp($name, $prefix, strlen($prefix)) === 0) {
        require __DIR__ . '/Support/' . substr($name, strlen($prefix)) . '.php';
    }
});
