<?php

use BackendAdminlte\Tests\Support\RequestHandlerStub;

require dirname(__DIR__, 2) . '/bootstrap.php';
require __DIR__ . '/RequestHandlerStub.php';

$input = json_decode(stream_get_contents(STDIN), true);
$done = false;

register_shutdown_function(function () use (&$done) {
    if (!$done) {
        echo json_encode(['status' => http_response_code()]);
    }
});

if (isset($input['privateKey'])) {
    file_put_contents(APP_DATA . 'rsa-private-key', $input['privateKey']);
}

$handler = new RequestHandlerStub();

if (isset($input['session'])) {
    $handler->session['MATRIX_AES'] = array_map('base64_decode', $input['session']);
}

$form = $handler->decryptForm($input['form']);
$session = $handler->session['MATRIX_AES'] ?? null;

$done = true;

echo json_encode([
    'status' => 'returned',
    'form' => $form,
    'session' => $session === null ? null : array_map('base64_encode', $session),
]);
