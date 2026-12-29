import assert from 'node:assert/strict';
import { generateKeyPairSync, privateDecrypt } from 'node:crypto';
import { scenario } from '../Support/scenario.mjs';
import { render } from '../Support/server.mjs';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });

const pem = publicKey.export({ format: 'pem', type: 'spki' });

const [login] = render({ result: { path: '/done' }, template: 'backend/login-form.twig' });

const options = { pages: { '/done': '<title>done</title>', '/files/rsa-public-key': pem, '/login': login }, ready: false, url: '/login' };

const fill = (page) => page.run(() => {
    $('input[name=username]').val('admin');
    $('input[name=password]').val('密碼 & "x"');
    $('button[type=submit]').click();
});

/** 登入送的是一般表單，金鑰由頁面新產生，所以不用 Server 的解密。 */
const capture = (page, reply) => {
    const seen = [];
    const { http: server } = page.server;
    const [original] = server.listeners('request');

    server.removeAllListeners('request');
    server.on('request', async (request, response) => {
        if (request.method !== 'POST') {
            original(request, response);
            return;
        }

        let body = '';

        for await (const chunk of request) {
            body += chunk;
        }

        seen.push({ body: new URLSearchParams(body), url: request.url });
        response.writeHead(reply.status ?? 200, { 'Content-Type': 'application/json' }).end(JSON.stringify(reply));
    });

    return seen;
};

scenario('登入：帳密以新金鑰加密送出，成功後前往原本的頁面', options, async (page) => {
    const seen = capture(page, { success: true });
    const before = await page.run(() => localStorage.MATRIX_AES);

    await fill(page);
    await page.wait(() => document.title === 'done');

    assert.equal(seen.length, 1);
    assert.equal(seen[0].url, '/backend/user/login');

    const aes = JSON.parse(privateDecrypt({ key: privateKey, oaepHash: 'sha1' }, Buffer.from(seen[0].body.get('KEY'), 'base64')).toString());

    assert.notEqual(JSON.stringify(aes), before);

    const bytes = Buffer.from(seen[0].body.get('DATA'), 'base64');
    const key = await crypto.subtle.importKey('raw', Buffer.from(aes.key, 'base64'), 'AES-GCM', false, ['decrypt']);
    const data = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ iv: bytes.subarray(0, 12), name: 'AES-GCM' }, key, bytes.subarray(12))));

    assert.equal(data.username, 'admin');
    assert.equal(data.password, '密碼 & "x"');
    assert.ok(Math.abs(Date.now() - data.timestamp) < 60000);
});

scenario('登入：失敗時顯示訊息並可再試', options, async (page) => {
    const seen = capture(page, { error: 'error.x', message: '帳號或密碼錯誤' });

    await fill(page);
    await page.wait(() => $('.toast-message').text() === '帳號或密碼錯誤' && $('.overlay-wrapper').is(':hidden'));
    await fill(page);
    await page.until(() => seen.length === 2, () => '沒有送出第二次');
});

scenario('登入：連按只送出一次', options, async (page) => {
    const seen = capture(page, { error: 'error.x' });

    await page.run(() => { $('form').submit().submit(); });
    await page.wait(() => $('.toast').length > 0);
    assert.equal(seen.length, 1);
});

scenario('登入：取不到公鑰時提示錯誤並可再試', { ...options, pages: { ...options.pages, '/files/rsa-public-key': 'not a key' } }, async (page) => {
    await fill(page);
    await page.wait(() => $('.toast').length === 1 && $('.overlay-wrapper').is(':hidden'));
});
