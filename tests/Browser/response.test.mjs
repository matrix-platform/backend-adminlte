import assert from 'node:assert/strict';
import { content, scenario } from '../Support/scenario.mjs';

const crumbs = (href) => `<h1></h1><ol><li class="breadcrumb-item"><a data-ajax href="${href}">上層</a></li></ol>`;

/** 送出 action 並回傳指定的 JSON。 */
const reply = (json, routes = {}) => ({ routes: { action: json, ...routes } });

const act = async (page, data = {}) => {
    await page.run((parameters) => { perform('action', parameters); }, data);

    return page.request('action');
};

scenario('message：顯示訊息，modal 決定是否關閉視窗', { routes: { action: { message: '完成', type: 'message' }, close: { message: '關閉', modal: true, type: 'message' } } }, async (page) => {
    await page.openModal();
    await act(page);
    await page.idle();
    assert.deepEqual(await page.toasts(), ['完成']);
    await page.modals(1);

    await page.run(() => { perform('close', {}); });
    await page.request('close');
    await page.idle();
    await page.modals(0);
});

scenario('refresh：重新載入目前頁面', reply({ message: '已刪除', modal: true, type: 'refresh' }), async (page) => {
    await page.request('overview');
    await act(page);
    await page.request('overview');
    assert.deepEqual(await page.toasts(), ['已刪除']);
});

scenario('refresh：子清單只重新載入該分頁', reply({ sublist: 1, type: 'refresh' }, {
    'order/7/item': content(''),
    overview: content('<a class="active sublist" data-path="order/7/item?sublist=1"></a><a class="sublist" data-path="order/7/log?sublist=1"></a>'),
}), async (page) => {
    await act(page);
    await page.request('order/7/item?sublist=1');
    await page.idle();
    assert.equal(page.server.requests.length, 3);
});

scenario('redirect：關閉視窗後換頁', reply({ message: '前往', path: 'order/7', type: 'redirect' }, { 'order/7': content('') }), async (page) => {
    await page.openModal();
    await act(page);
    await page.request('order/7');
    assert.equal(await page.run(() => location.pathname), '/backend/order/7');
    await page.modals(0);
});

scenario('backward：回到上層並帶回清單的參數', reply({ backward: Buffer.from('p=2&q=x').toString('base64url'), message: '儲存成功', type: 'backward' }, {
    order: content(''),
    overview: content(crumbs('order')),
}), async (page) => {
    await act(page);
    await page.request('order?p=2&q=x');
    assert.deepEqual(await page.toasts(), ['儲存成功']);
});

scenario('backward：沒有參數時回到上層', reply({ type: 'backward' }, { order: content(''), overview: content(crumbs('order')) }), async (page) => {
    await act(page);
    await page.request('order');
});

scenario('validation：只在送出的表單顯示錯誤，且不當成 HTML', reply({ errors: [{ message: '<b>必填</b>', name: 'name' }], type: 'validation' }, {
    overview: content('<div id="a"><span class="invalid-feedback" data-name="name"></span></div><div id="b"><span class="invalid-feedback" data-name="name"></span></div>'),
}), async (page) => {
    await act(page, { 'form-id': '#a' });
    await page.wait(() => $('#a .invalid-feedback').text() === '<b>必填</b>' && $('#a .invalid-feedback').is(':visible'));
    assert.equal(await page.run(() => $('#b .invalid-feedback').text()), '');
});

scenario('錯誤：顯示訊息，沒有訊息時顯示代碼', { routes: { action: { error: 'error.x', message: '失敗' }, code: { error: 'error.y' } } }, async (page) => {
    await act(page);
    await page.run(() => { perform('code', {}); });
    await page.request('code');
    await page.idle();
    assert.deepEqual((await page.toasts()).sort(), ['error.y', '失敗']);
});

scenario('錯誤：伺服器失敗時顯示狀態並關閉遮罩', { routes: { action: { status: 503, statusText: 'Service Unavailable' } } }, async (page) => {
    await act(page);
    await page.idle();
    assert.deepEqual(await page.toasts(), ['Service Unavailable']);
    await page.expectRejectedRequest();
});

scenario('錯誤：401 時重新載入整頁，由伺服器導向登入', { routes: { action: { status: 401, statusText: 'Unauthorized' } } }, async (page) => {
    await page.run(() => { window.before = true; });
    await act(page);
    await page.wait(() => window.before === undefined && document.readyState === 'complete');
    await page.expectRejectedRequest();
});

scenario('location 與 reload', { pages: { '/other': '<title>other</title>' }, routes: { action: { type: 'reload' }, leave: { path: '/other', type: 'location' } } }, async (page) => {
    await page.run(() => { window.before = true; });
    await act(page);
    await page.wait(() => window.before === undefined && window.perform && document.readyState === 'complete');
    await page.run(() => { perform('leave', {}); });
    await page.wait(() => document.title === 'other');
});

scenario('open：另開視窗', reply({ path: '/other', type: 'open' }), async (page) => {
    await page.run(() => { window.open = (url) => { window.opened = url; }; });
    await act(page);
    await page.wait(() => window.opened === '/other');
});

scenario('download：以指定的檔名與內容下載', reply({ content: Buffer.from([0, 1, 254, 255]).toString('base64'), contentType: 'application/pdf', filename: '報表.pdf', refresh: true, type: 'download' }), async (page) => {
    await page.request('overview');
    await page.run(() => {
        const create = URL.createObjectURL;

        URL.createObjectURL = (blob) => {
            blob.arrayBuffer().then((buffer) => { window.saved = { bytes: Array.from(new Uint8Array(buffer)), type: blob.type }; });

            return create(blob);
        };
        document.getElementById('download-anchor').addEventListener('click', (event) => {
            window.filename = event.currentTarget.download;
            event.preventDefault();
        });
    });
    await act(page);

    assert.deepEqual(await page.wait(() => window.saved), { bytes: [0, 1, 254, 255], type: 'application/pdf' });
    assert.equal(await page.run(() => window.filename), '報表.pdf');
    await page.request('overview');
});

scenario('file-info：更新檔案與圖片的名稱及說明', reply({ description: '說明', id: 11, message: '儲存成功', name: '<新>.png', type: 'file-info' }, {
    overview: content(`
        <div class="attachment-wrapper file-wrapper"><a download="old">old</a><button data-ajax="file-info/11"></button></div>
        <div class="attachment-wrapper picture-wrapper"><a data-toggle="lightbox"><img alt="old"></a><a download="old"></a><button data-ajax="file-info/11"></button></div>
        <div class="attachment-wrapper file-wrapper" id="other"><a download="old">old</a><button data-ajax="file-info/12"></button></div>`),
}), async (page) => {
    await act(page);
    await page.wait(() => $('.file-wrapper a').first().text() === '<新>.png');

    assert.deepEqual(await page.run(() => [
        $('.file-wrapper a').first().attr('title'),
        $('.picture-wrapper img').attr('alt'),
        $('.picture-wrapper a[download]').attr('download'),
        $('.picture-wrapper a[data-toggle]').attr('title'),
        $('#other a').text(),
    ]), ['說明', '<新>.png', '<新>.png', '說明', 'old']);
});

scenario('畫面片段：依序執行前置、替換內容、後置', { routes: { action: '<response><target>#box</target><preprocess>$(".content-wrapper").append("&lt;div id=box&gt;old&lt;/div&gt;")</preprocess><html>&lt;b&gt;新&lt;/b&gt;</html><postprocess>window.seen = $("#box").html()</postprocess></response>' } }, async (page) => {
    await act(page);
    assert.equal(await page.wait(() => window.seen), '<b>新</b>');
});

scenario('畫面片段：找不到目標時不執行後置', { routes: { action: '<response><target>#missing</target><preprocess/><html>x</html><postprocess>window.seen = true</postprocess></response>' } }, async (page) => {
    await act(page);
    await page.idle();
    assert.equal(await page.run(() => window.seen), undefined);
});

scenario('遮罩：請求進行中顯示，全部結束才關閉', { routes: { fast: { success: true }, slow: () => new Promise((resolve) => { setTimeout(() => resolve({ success: true }), 200); }) } }, async (page) => {
    await page.run(() => { perform('slow', {}); perform('fast', {}); });
    await page.request('fast');
    await page.wait(() => $.active === 1);
    assert.equal(await page.run(() => $('.overlay-wrapper').is(':visible')), true);
    await page.idle();
});
