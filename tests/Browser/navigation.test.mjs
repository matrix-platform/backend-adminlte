import assert from 'node:assert/strict';
import { content, scenario } from '../Support/scenario.mjs';

const crumbs = '<ol><li class="breadcrumb-item" data-menu="order"><a data-ajax href="order">訂單</a></li></ol>';

const pages = {
    order: content(`<h1>清單</h1><a data-ajax id="detail" href="order/7">7</a><a data-ajax id="self" href="order">重新整理</a><select name="p"><option>1</option><option>2</option></select>`),
    'order/7': content(`<h1>明細</h1><a data-ajax id="back" href="order">返回</a>`),
    overview: content('<h1>首頁</h1><a data-ajax id="order" href="order">訂單</a>'),
};

const title = (page, text) => page.wait((expected) => $('.content-wrapper h1').text() === expected, text);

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
