import assert from 'node:assert/strict';
import { content, scenario } from '../Support/scenario.mjs';
import { render } from '../Support/server.mjs';

const crumbs = '<ol><li class="breadcrumb-item" data-menu="order"><a data-ajax href="order">訂單</a></li></ol>';

const pages = {
    order: content(`<h1>清單</h1><a data-ajax id="detail" href="order/7">7</a><a data-ajax id="self" href="order">重新整理</a><select name="p"><option>1</option><option>2</option></select>`),
    'order/7': content(`<h1>明細</h1><a data-ajax id="back" href="order">返回</a>`),
    overview: content('<h1>首頁</h1><a data-ajax id="order" href="order">訂單</a>'),
};

const title = (page, text) => page.wait((expected) => window.$ && $('.content-wrapper h1').text() === expected, text);

const location = (page) => page.run(() => window.location.pathname + window.location.search);

scenario('首次載入：沒有路徑時載入首頁，不留下多餘的歷史', { routes: pages }, async (page) => {
    await title(page, '首頁');

    assert.deepEqual(page.server.requests.map(({ path }) => path), ['overview']);
    assert.equal(await page.run(() => history.length), 2);
});

scenario('首次載入：網址帶有路徑與參數時載入該頁', { index: { controller: { args: ['order'] } }, pages: {}, routes: pages, url: '/backend/?p=2' }, async (page) => {
    await title(page, '清單');

    assert.equal((await page.request('order?p=2')).path, 'order?p=2');
    assert.equal(await location(page), '/backend/order?p=2');
});

const entered = (page) => page.server.requests.map(({ entry, path }) => [path, entry]);

const opened = { index: { controller: { args: ['order'] } }, routes: pages };

scenario('由網址開啟：第一次載入加上標記，之後的操作沒有', opened, async (page) => {
    await title(page, '清單');
    await page.click('#detail');
    await title(page, '明細');

    assert.deepEqual(entered(page), [['order', true], ['order/7', false]]);
});

scenario('由網址開啟：回到該頁時仍帶標記，不會略過確認', { ...opened }, async (page) => {
    await title(page, '清單');
    await page.click('#detail');
    await title(page, '明細');
    await page.run(() => { history.back(); });
    await title(page, '清單');

    assert.deepEqual(entered(page).at(-1), ['order', true]);
    assert.equal(await page.run(() => history.state.entry), true);
});

scenario('由網址開啟：沒有路徑時不加標記', { routes: pages }, async (page) => {
    await title(page, '首頁');

    assert.deepEqual(entered(page), [['overview', false]]);
});

scenario('由網址開啟：伺服器拒絕時回首頁，網址與歷史不留下原來的路徑', {
    index: { controller: { args: ['member', 'delete', '7'] } },
    routes: { ...pages, 'member/delete/7': { message: '不能直接開啟', type: 'home' } },
    url: '/backend/?confirm=1',
}, async (page) => {
    await title(page, '首頁');

    assert.deepEqual(entered(page), [['member/delete/7?confirm=1', true], ['overview', false]]);
    assert.equal(await location(page), '/backend/');
    assert.deepEqual(await page.run(() => history.state), { path: '' });
    assert.deepEqual(await page.toasts(), ['不能直接開啟']);
});

const confirmation = {
    index: { controller: { args: ['checkout', 'submit'] } },
    routes: { overview: pages.overview },
    templates: { 'checkout/submit': { controller: { path: '/backend/checkout/submit' }, result: { title: '結帳' }, template: 'backend/entry-confirmation.twig' } },
    url: '/backend/?year=2026',
};

/** 帶標記時顯示確認視窗，沒有標記就是執行。 */
const guarded = (page) => {
    const ask = page.server.routes['checkout/submit'];

    page.server.routes['checkout/submit'] = ({ entry }) => (entry ? ask : content('<h1>已執行</h1>'));
};

scenario('由網址開啟：自訂功能按繼續才執行，參數保留', confirmation, async (page) => {
    guarded(page);
    await page.wait(() => $('.confirmation-wrapper .modal.show').length === 1);
    assert.equal(await page.run(() => $('.confirmation-wrapper .modal-body').text().includes('結帳')), true);
    assert.equal(await page.run(() => $('.confirmation-wrapper .modal-body').text().includes('checkout/submit')), true);
    assert.deepEqual(entered(page), [['checkout/submit?year=2026', true]]);

    await page.click('.confirmation-wrapper [data-submit]');
    await title(page, '已執行');
    await page.modals(0);

    assert.deepEqual(entered(page).slice(1), [['checkout/submit?year=2026', false]]);
    assert.equal(await location(page), '/backend/checkout/submit?year=2026');
});

/** 網址對應的頁面，各自帶著自己的路徑。 */
const documents = (args) => render([{ cfg: { 'backend.editor': null }, controller: { args }, result: { max_file_uploads: 5, nodes: {}, post_max_size: 1 << 20, upload_max_filesize: 1 << 16 }, template: 'backend/index.twig' }])[0];

scenario('由網址開啟：操作後由伺服器指示前往的頁面不加標記，只放行該網址一次', {
    pages: { '/backend/stock/list': documents(['stock', 'list']) },
    routes: { ...pages, 'stock/list': content('<h1>庫存</h1>'), 'stock/submit': { path: 'stock/list?id=1', type: 'location' } },
}, async (page) => {
    await page.run(() => { perform('stock/submit', {}); });
    await title(page, '庫存');
    assert.deepEqual(entered(page).at(-1), ['stock/list?id=1', false]);

    // 之後再由連結開啟同一個網址
    const count = page.server.requests.length;

    await page.tab.send('Page.navigate', { url: `${page.server.origin}/backend/stock/list?id=1&again=1` });
    await page.until(() => page.server.requests.length > count, () => '沒有重新載入');
    await title(page, '庫存');
    assert.deepEqual(entered(page).at(-1), ['stock/list?id=1&again=1', true]);

    await page.tab.send('Page.navigate', { url: `${page.server.origin}/backend/stock/list?id=1` });
    await page.until(() => page.server.requests.length > count + 1, () => '沒有重新載入');
    await title(page, '庫存');
    assert.deepEqual(entered(page).at(-1), ['stock/list?id=1', true]);
});

scenario('由網址開啟：取消時回首頁，不執行', confirmation, async (page) => {
    await page.wait(() => $('.confirmation-wrapper .modal.show').length === 1);
    await page.click('.confirmation-wrapper .modal-footer [data-dismiss]');
    await title(page, '首頁');
    await page.modals(0);

    assert.deepEqual(entered(page), [['checkout/submit?year=2026', true], ['overview', false]]);
    assert.equal(await location(page), '/backend/');
    assert.equal(await page.run(() => $('.confirmation-wrapper').length), 0);
});

scenario('換頁：網址跟著改變，回到來源頁時使用瀏覽器的上一頁', { routes: pages }, async (page) => {
    await page.click('#order');
    await title(page, '清單');
    assert.equal(await location(page), '/backend/order');

    await page.click('#detail');
    await title(page, '明細');
    assert.equal(await location(page), '/backend/order/7');

    const length = await page.run(() => history.length);

    await page.click('#back');
    await title(page, '清單');
    assert.equal(await location(page), '/backend/order');
    assert.equal(await page.run(() => history.length), length);

    await page.run(() => { history.forward(); });
    await title(page, '明細');
});

scenario('換頁：點目前頁面的連結只重新載入', { routes: pages }, async (page) => {
    await page.click('#order');
    await title(page, '清單');
    await page.request('order');

    const length = await page.run(() => history.length);

    await page.click('#self');
    await page.request('order');
    assert.equal(await page.run(() => history.length), length);
});

scenario('換頁：視窗內的連結先關閉視窗', { routes: pages }, async (page) => {
    await page.openModal('<a data-ajax id="inside" href="order">訂單</a>');
    await page.click('#inside');
    await title(page, '清單');

    await page.modals(0);
});

scenario('換頁：上一頁會關閉開著的視窗', { routes: pages }, async (page) => {
    await page.click('#order');
    await title(page, '清單');
    await page.openModal();
    await page.run(() => { history.back(); });
    await title(page, '首頁');

    await page.modals(0);
});

scenario('分頁選單：保留其他參數並換頁', { index: { controller: { args: ['order'] } }, routes: pages, url: '/backend/?o=-id&p=1' }, async (page) => {
    await title(page, '清單');
    await page.run(() => { $('select[name=p]').val('2').trigger('change'); });
    await page.request('order?o=-id&p=2');

    assert.equal(await location(page), '/backend/order?o=-id&p=2');
});

scenario('分頁選單：以加號編碼的空白維持原意', { index: { controller: { args: ['order'] } }, routes: pages, url: '/backend/?name=a+b' }, async (page) => {
    await title(page, '清單');
    await page.run(() => { $('select[name=p]').val('2').trigger('change'); });
    await page.wait(() => window.location.search.includes('p=2'));

    assert.equal(await page.run(() => new URLSearchParams(window.location.search).get('name')), 'a b');
});

scenario('分頁選單：網址含不合法的百分號時仍可換頁', { index: { controller: { args: ['order'] } }, routes: pages, url: '/backend/?name=100%' }, async (page) => {
    await title(page, '清單');
    await page.run(() => { $('select[name=p]').val('2').trigger('change'); });
    await page.wait(() => new URLSearchParams(window.location.search).get('p') === '2');
    assert.equal(await page.run(() => new URLSearchParams(window.location.search).get('name')), '100%');
});

const menu = { index: { result: { nodes: {
    shop: { i18n: 'backend.password', nodes: { order: { i18n: 'backend.search', ranking: 1 } }, ranking: 1 },
    user: { i18n: 'backend.username', ranking: 2 },
} } } };

scenario('選單：依麵包屑標示目前位置並記住展開狀態', { ...menu, routes: { order: content(crumbs, 'toggleMenu();'), overview: content('') } }, async (page) => {
    await page.click('a[data-leaf][href=order]');
    await page.wait(() => $('a.active[data-leaf]').attr('href') === 'order');

    assert.equal(await page.run(() => $('a[data-branch=shop]').parent().hasClass('menu-open')), true);
    assert.deepEqual(await page.run(() => JSON.parse(localStorage.EXPANDED_MENUS)), ['shop']);
});

scenario('選單：重新開啟時還原展開狀態', { ...menu, init: 'localStorage.EXPANDED_MENUS = \'["shop"]\';' }, async (page) => {
    assert.equal(await page.run(() => $('a[data-branch=shop]').parent().hasClass('menu-open')), true);
});

scenario('語言選單：換語言時停留在同一頁', { cfg: { 'system.languages': 'en|tw' }, pages: { '/en/backend/order': '<title>english</title>' }, routes: pages }, async (page) => {
    await page.click('#order');
    await title(page, '清單');
    await page.click('button[data-path="/en/backend/"]');
    await page.wait(() => document.title === 'english');

    assert.equal(await location(page), '/en/backend/order');
});

const ctrl = (page, times, which = 17) => page.run((count, code) => {
    for (let i = 0; i < count; i += 1) {
        $(document).trigger($.Event('keyup', { which: code }));
    }
}, times, which);

const labels = content('<span data-edit="a.title">標題</span><span data-edit="a.empty"></span>');

scenario('標籤編輯：連按五次 Ctrl 才開啟，再按五次還原', { routes: { label: content(''), overview: labels } }, async (page) => {
    const texts = () => page.run(() => $('.content-wrapper [data-edit]').map((ignore, element) => element.textContent).get());

    await ctrl(page, 4);
    await ctrl(page, 1, 65);
    await ctrl(page, 4);
    assert.equal(await page.run(() => $('.editable-label').length), 0);

    await ctrl(page, 1);
    assert.deepEqual(await texts(), ['標題', '{a.empty}']);

    await ctrl(page, 5);
    assert.deepEqual(await texts(), ['標題', '']);
    assert.equal(await page.run(() => $('.editable-label').length), 0);
});

scenario('標籤編輯：點標籤開啟編輯視窗，關閉後不再攔截', { routes: { label: content(''), overview: labels } }, async (page) => {
    await ctrl(page, 5);
    await page.click('.content-wrapper [data-edit="a.title"]');
    assert.deepEqual((await page.request('label')).data, { name: 'a.title' });
});

scenario('標籤編輯：關閉後點標籤沒有作用', { routes: { overview: labels } }, async (page) => {
    await ctrl(page, 10);
    await page.click('.content-wrapper [data-edit="a.title"]');
    await page.idle();

    assert.deepEqual(page.server.requests.map(({ path }) => path), ['overview']);
});

scenario('標籤編輯：開啟期間換頁，關閉時保留新頁面的標籤', { routes: { overview: labels } }, async (page) => {
    await ctrl(page, 5);
    await page.run(() => { $('.content-wrapper').html('<span data-edit="b.title">新頁面</span>'); });
    await ctrl(page, 5);

    assert.equal(await page.run(() => $('[data-edit="b.title"]').text()), '新頁面');
});

scenario('標籤編輯：存檔後更新畫面上的文字', {
    routes: { overview: labels },
    templates: {
        label: { form: { name: 'backend.title' }, template: 'backend/label.twig' },
        'label/update': { form: { name: 'backend.title' }, template: 'backend/label-updated.twig' },
    },
}, async (page) => {
    await page.run(() => { $('.content-wrapper').html('<span data-edit="backend.title">舊文字</span>'); });
    await page.run(() => { editLabel('backend.title'); });
    await page.wait(() => $('.label-form-wrapper .modal.show').length === 1);
    await page.run(() => { $('.label-form-wrapper textarea').val('新文字'); });
    await page.click('button[data-ajax="label/update"]');

    const { data } = await page.request('label/update');

    assert.equal(data.name, 'backend.title');
    assert.equal(data.content, '新文字');
    await page.wait(() => $('.label-form-wrapper').length === 0 && $('.content-wrapper [data-edit]').text() !== '舊文字');
});
