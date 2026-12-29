import assert from 'node:assert/strict';
import { content, scenario } from '../Support/scenario.mjs';

const verdict = (page) => {
    try {
        page.verify();
    } catch (error) {
        return error.message;
    }

    return null;
};

scenario('守門：連外的請求會被擋下並讓測試失敗', {}, async (page) => {
    await page.run(() => fetch('https://example.test/x').catch(() => null));
    await page.run(() => new Promise((resolve) => { $('<img src="https://example.test/y.png">').on('error', resolve).appendTo('body'); }));

    assert.match(verdict(page), /不可連到外部/);
    assert.deepEqual(page.outbound, ['https://example.test/x', 'https://example.test/y.png']);

    page.outbound = [];
});

scenario('守門：未處理的例外與 console.error 會讓測試失敗', {}, async (page) => {
    await page.run(() => {
        setTimeout(() => { throw new Error('boom-exception'); });
        Promise.reject(new Error('boom-rejection'));
        console.error('boom-console');
    });
    await page.wait(() => new Promise((resolve) => { setTimeout(() => resolve(true), 20); }));

    assert.match(verdict(page), /未處理的錯誤/);
    await page.expectError(/boom-exception/);
    await page.expectError(/boom-rejection/);
    await page.expectError(/boom-console/);
});

scenario('守門：沒有設定回應的請求會讓測試失敗', {}, async (page) => {
    await page.run(() => { perform('no-such-route', {}); });
    await page.request('no-such-route');

    assert.match(verdict(page), /沒設定回應/);

    page.server.unexpected = [];
});

scenario('守門：伺服器解開的內容與頁面送出的相同', { routes: { echo: content('<p>ok</p>') } }, async (page) => {
    await page.run(() => { perform('echo', { text: '中文 & "引號" 😀' }); });

    assert.deepEqual((await page.request('echo')).data, { text: '中文 & "引號" 😀' });
    await page.wait(() => $('.content-wrapper p').text() === 'ok');
});
