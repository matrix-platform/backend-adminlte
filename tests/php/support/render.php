<?php

/**
 * 供瀏覽器測試使用：由 stdin 讀 JSON 的樣板清單，渲染後以 JSON 陣列輸出。
 *
 * [{"template": "backend/list.twig", "controller": {}, "form": {}, "result": {}, "cfg": {"backend.editor": null}}]
 */

require dirname(__DIR__, 2) . '/bootstrap.php';
require __DIR__ . '/Renderer.php';

use BackendAdminlte\Tests\Support\Renderer;

set_cfg('system.image-optimization', false);

$output = [];

foreach (json_decode(file_get_contents('php://stdin'), true) as $item) {
    foreach ($item['cfg'] ?? [] as $token => $value) {
        set_cfg($token, $value);
    }

    foreach ($item['files'] ?? [] as $path => $info) {
        Renderer::storeFile($path, $info);
    }

    $output[] = Renderer::render($item['template'], ($item['context'] ?? []) + [
        'controller' => Renderer::controller($item['controller'] ?? []),
        'form' => $item['form'] ?? [],
        'result' => $item['result'] ?? [],
    ]);
}

echo json_encode($output, JSON_THROW_ON_ERROR);
