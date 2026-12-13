<?php

namespace BackendAdminlte\Tests;

use BackendAdminlte\Tests\Support\RequestHandlerStub;
use PHPUnit\Framework\TestCase;
use RuntimeException;

require_once __DIR__ . '/support/RequestHandlerStub.php';

class CryptoInteropTest extends TestCase {

    private const LOGIN = ['username' => 'admin', 'password' => 'p@ss 中文 "\'<>', 'timestamp' => 1700000000000];

    private const FOLLOW_UP = ['title' => '第二個請求', 'list' => [1, 2, 3]];

    private const MALFORMED = [
        'DATA without KEY and without session',
        'KEY not decryptable by RSA',
        'KEY wrapped with another RSA key',
        'KEY is an array',
        'KEY content is not JSON',
        'KEY content has no key',
        'KEY content key is not a string',
        'KEY content key is not base64',
        'KEY content key is 16 bytes',
        'DATA under another key than KEY',
        'tampered DATA',
        'truncated DATA',
        'empty DATA',
        'DATA is an array',
        'DATA under a foreign key',
        'DATA from old JS without IV prefix',
        'DATA is not JSON after decryption',
        'session key has wrong length',
    ];

    private static $privateKey;

    private static $publicKey;

    private static $login;

    private static function spawn($command, $input) {
        $process = proc_open($command, [['pipe', 'r'], ['pipe', 'w'], ['pipe', 'w']], $pipes);

        fwrite($pipes[0], json_encode($input));
        fclose($pipes[0]);

        $output = stream_get_contents($pipes[1]);
        $error = stream_get_contents($pipes[2]);
        $code = proc_close($process);
        $json = json_decode($output, true);

        if (!is_array($json)) {
            throw new RuntimeException("Subprocess failed ({$code}): {$output}\n{$error}");
        }

        return $json + ['exitCode' => $code, 'stderr' => $error];
    }

    private static function browser($ops, $storage = null) {
        $command = [getenv('NODE') ?: 'node', ADMINLTE_HOME . 'tests/js/cli.mjs'];

        return self::spawn($command, [
            'publicKey' => self::$publicKey,
            'storage' => $storage === null ? null : ['MATRIX_AES' => json_encode($storage)],
            'ops' => $ops,
        ]);
    }

    private static function request($form, $session = null) {
        $command = [PHP_BINARY, ADMINLTE_HOME . 'tests/php/support/decrypt.php'];

        return self::spawn($command, [
            'privateKey' => self::$privateKey,
            'session' => $session,
            'form' => $form,
        ]);
    }

    private static function rsa($data) {
        openssl_public_encrypt($data, $encrypted, self::$publicKey, OPENSSL_PKCS1_OAEP_PADDING);

        return base64_encode($encrypted);
    }

    private static function storageKey($result) {
        return json_decode($result['storage']['MATRIX_AES'], true)['key'];
    }

    public static function setUpBeforeClass(): void {
        $key = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);

        openssl_pkey_export($key, self::$privateKey);

        self::$publicKey = openssl_pkey_get_details($key)['key'];

        self::$login = self::browser([
            ['renew', null],
            ['encrypt', json_encode(self::LOGIN)],
            ['wrapKey', null],
            ['encrypt', json_encode(self::FOLLOW_UP)],
            ['encrypt', json_encode(self::FOLLOW_UP)],
        ], ['key' => base64_encode(random_bytes(32))]);
    }

    protected function setUp(): void {
        file_put_contents(APP_DATA . 'rsa-private-key', self::$privateKey);
    }

    public function testLoginPayloadIsDecryptedAndOnlyTheKeyIsKeptInSession() {
        list(, $data, $wrapped) = self::$login['results'];
        $handler = new RequestHandlerStub();

        $form = $handler->decryptForm(['DATA' => $data, 'KEY' => $wrapped, 'username' => 'spoofed', 'remember' => '1']);

        $this->assertSame(['username' => 'admin', 'remember' => '1'] + self::LOGIN, $form);
        $this->assertSame(['key'], array_keys($handler->session['MATRIX_AES']));
        $this->assertSame(base64_decode(self::storageKey(self::$login)), $handler->session['MATRIX_AES']['key']);
        $this->assertSame(['key'], array_keys(json_decode(self::$login['storage']['MATRIX_AES'], true)));
    }

    public function testFollowUpRequestsAreDecryptedWithTheSessionKey() {
        list(, $data, $wrapped, $first, $second) = self::$login['results'];
        $handler = new RequestHandlerStub();

        $handler->decryptForm(['DATA' => $data, 'KEY' => $wrapped]);

        $this->assertSame(self::FOLLOW_UP, $handler->decryptForm(['DATA' => $first]));
        $this->assertSame(['id' => '9'] + self::FOLLOW_UP, $handler->decryptForm(['DATA' => $second, 'id' => '9']));
        $this->assertNotSame($first, $second);
        $this->assertNotSame(substr(base64_decode($first), 0, 12), substr(base64_decode($second), 0, 12));
    }

    public function testUrlSafeDataIsAccepted() {
        list(, , , $first) = self::$login['results'];
        $handler = new RequestHandlerStub();

        $handler->session['MATRIX_AES'] = ['key' => base64_decode(self::storageKey(self::$login))];

        $this->assertSame(self::FOLLOW_UP, $handler->decryptForm(['DATA' => rtrim(strtr($first, '+/', '-_'), '=')]));
    }

    public function testFormsWithoutDataAreUntouched() {
        $handler = new RequestHandlerStub();

        $this->assertSame(['other' => 1, 'KEY' => 'ignored'], $handler->decryptForm(['other' => 1, 'KEY' => 'ignored']));
        $this->assertSame([], $handler->session);
    }

    public function testPhpEncryptedDataIsDecryptedByBrowser() {
        $key = random_bytes(32);
        $texts = ['從 PHP 來', '', str_repeat('長', 5000)];
        $ops = array_map(fn ($text) => ['decrypt', base64_encode(aes_encrypt($text, $key))], $texts);

        $result = self::browser($ops, ['key' => base64_encode($key)]);

        $this->assertSame($texts, $result['results']);
    }

    public function testSessionAndStorageFromBeforeDeployKeepWorking() {
        $key = random_bytes(32);
        $old = ['iv' => base64_encode(random_bytes(12)), 'key' => base64_encode($key)];

        $result = self::browser([['encrypt', '{"title":"reloaded tab"}']], $old);
        $handler = new RequestHandlerStub();

        $handler->session['MATRIX_AES'] = ['iv' => base64_decode($old['iv']), 'key' => $key];

        $this->assertSame(['title' => 'reloaded tab'], $handler->decryptForm(['DATA' => $result['results'][0]]));
        $this->assertSame(json_encode($old), $result['storage']['MATRIX_AES']);
    }

    public function testSubprocessReturnsForValidRequest() {
        list(, $data, $wrapped, $first) = self::$login['results'];

        $login = self::request(['DATA' => $data, 'KEY' => $wrapped]);

        $this->assertSame('returned', $login['status']);
        $this->assertSame(self::LOGIN, $login['form']);
        $this->assertSame(['key' => self::storageKey(self::$login)], $login['session']);

        $follow = self::request(['DATA' => $first], $login['session']);

        $this->assertSame('returned', $follow['status']);
        $this->assertSame(self::FOLLOW_UP, $follow['form']);
    }

    private static function malformed($case) {
        list(, $data, $wrapped, $first) = self::$login['results'];
        $key = base64_decode(self::storageKey(self::$login));
        $session = ['key' => base64_encode($key)];
        $foreign = random_bytes(32);
        $flip = function ($text, $index) {
            $raw = base64_decode($text);
            $raw[$index] = chr(ord($raw[$index]) ^ 1);

            return base64_encode($raw);
        };

        switch ($case) {
        case 'DATA without KEY and without session':
            list($form, $session) = [['DATA' => $first], null];
            break;
        case 'KEY not decryptable by RSA':
            $form = ['DATA' => $data, 'KEY' => base64_encode(random_bytes(256))];
            break;
        case 'KEY wrapped with another RSA key':
            $other = openssl_pkey_get_details(openssl_pkey_new(['private_key_bits' => 2048]))['key'];
            openssl_public_encrypt(json_encode($session), $encrypted, $other, OPENSSL_PKCS1_OAEP_PADDING);
            $form = ['DATA' => $data, 'KEY' => base64_encode($encrypted)];
            break;
        case 'KEY is an array':
            $form = ['DATA' => $data, 'KEY' => [$wrapped]];
            break;
        case 'KEY content is not JSON':
            $form = ['DATA' => $data, 'KEY' => self::rsa('not json')];
            break;
        case 'KEY content has no key':
            $form = ['DATA' => $data, 'KEY' => self::rsa('{"iv":"AAAA"}')];
            break;
        case 'KEY content key is not a string':
            $form = ['DATA' => $data, 'KEY' => self::rsa('{"key":123}')];
            break;
        case 'KEY content key is not base64':
            $form = ['DATA' => $data, 'KEY' => self::rsa('{"key":"!!!!"}')];
            break;
        case 'KEY content key is 16 bytes':
            $short = random_bytes(16);
            $form = ['DATA' => base64_encode(openssl_encrypt('{}', 'aes-128-gcm', $short, OPENSSL_RAW_DATA, $iv = random_bytes(12), $tag) . $tag), 'KEY' => self::rsa(json_encode(['key' => base64_encode($short)]))];
            break;
        case 'DATA under another key than KEY':
            $form = ['DATA' => base64_encode(aes_encrypt('{}', $foreign)), 'KEY' => $wrapped];
            break;
        case 'tampered DATA':
            $form = ['DATA' => $flip($first, 20)];
            break;
        case 'truncated DATA':
            $form = ['DATA' => base64_encode(substr(base64_decode($first), 0, -1))];
            break;
        case 'empty DATA':
            $form = ['DATA' => ''];
            break;
        case 'DATA is an array':
            $form = ['DATA' => [$first]];
            break;
        case 'DATA under a foreign key':
            $form = ['DATA' => base64_encode(aes_encrypt('{"a":1}', $foreign))];
            break;
        case 'DATA from old JS without IV prefix':
            $iv = random_bytes(12);
            $session = ['iv' => base64_encode($iv), 'key' => base64_encode($key)];
            $form = ['DATA' => base64_encode(openssl_encrypt('{"a":1}', 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag) . $tag)];
            break;
        case 'DATA is not JSON after decryption':
            $form = ['DATA' => base64_encode(aes_encrypt('not json', $key))];
            break;
        case 'session key has wrong length':
            $session = ['key' => base64_encode(substr($key, 0, 16))];
            $form = ['DATA' => $first];
            break;
        }

        return [$form, $session];
    }

    public function testMalformedRequestsAreRejectedWith400() {
        $results = [];

        foreach (self::MALFORMED as $case) {
            list($form, $session) = self::malformed($case);

            $result = self::request($form, $session);

            $results[$case] = $result['exitCode'] === 0 && !isset($result['form']) ? $result['status'] : $result;
        }

        $this->assertSame(array_fill_keys(self::MALFORMED, 400), $results);
    }

}
