import assert from 'node:assert/strict';
import { content, scenario } from '../Support/scenario.mjs';

const columns = [
    { column: { i18n: 'backend.username' }, name: 'name', readonly: true, type: 'text' },
];

const rows = [{ '.visible': true, id: 7, name: '甲' }, { '.visible': false, id: 8, name: '乙' }, { '.visible': true, id: 9, name: '丙' }];

const list = (result = {}, controller = {}) => ({
    controller,
    result: {
        actions: {}, breadcrumbs: [], buttons: [], controls: {}, count: 3, data: rows, filters: [], orders: {}, page: 1, parameters: {}, path: 'overview', size: 10, styles: columns, switches: {}, ...result,
    },
    template: 'backend/list.twig',
});

const controls = {
    delete: { least: 1, path: 'product/delete', ranking: 1 },
    export: { least: 0, parameters: { export: 1 }, path: 'product', ranking: 2 },
    merge: { least: 2, path: 'product/merge', ranking: 3 },
};

const disabled = (page) => page.run(() => $('button[data-least]').map((ignore, element) => element.disabled).get());

const check = (page, id) => page.run((value) => { $(`input[data-id="${value}"]`).click(); }, id);

scenario('勾選：達到最少筆數才能按，並送出勾選的編號', { routes: { 'product/delete': content('') }, templates: { overview: list({ controls }) } }, async (page) => {
    assert.deepEqual(await disabled(page), [true, false, true]);

    await check(page, 7);
    assert.deepEqual(await disabled(page), [false, false, true]);

    await check(page, 9);
    assert.deepEqual(await disabled(page), [false, false, false]);

    await page.click('button[data-ajax="product/delete"]');
    assert.deepEqual((await page.request('product/delete')).data, { args: [7, 9], refresh: true });
});

scenario('勾選：全選與逐筆勾選互相同步', { templates: { overview: list({ controls }) } }, async (page) => {
    const all = () => page.run(() => $('input[data-all]').prop('checked'));
    const count = () => page.run(() => $('input[data-id]:checked').length);

    await page.click('input[data-all]');
    assert.equal(await count(), 3);

    await check(page, 8);
    assert.equal(await all(), false);

    await check(page, 8);
    assert.equal(await all(), true);

    await page.click('input[data-all]');
    assert.equal(await count(), 0);
    assert.deepEqual(await disabled(page), [true, false, true]);
});

const switches = { visible: { ranking: 1 } };

scenario('開關：成功時保留新狀態，期間不可再按', { routes: { 'set-visible': () => new Promise((resolve) => { setTimeout(() => resolve({ success: true }), 100); }) }, templates: { overview: list({ switches }) } }, async (page) => {
    await page.click('input[id="visible:product/8"]');
    assert.equal(await page.run(() => $('input[data-switch]').get(1).disabled), true);
    assert.deepEqual((await page.request('set-visible')).data, { id: 'visible:product/8', value: true });
    await page.wait(() => !$('input[data-switch]').get(1).disabled);
    assert.equal(await page.run(() => $('input[data-switch]').get(1).checked), true);
});

scenario('開關：失敗時恢復原狀態', { routes: { 'set-visible': { error: 'error.x' } }, templates: { overview: list({ switches }) } }, async (page) => {
    await page.click('input[id="visible:product/7"]');
    await page.request('set-visible');
    await page.wait(() => !$('input[data-switch]').get(0).disabled);
    assert.equal(await page.run(() => $('input[data-switch]').get(0).checked), true);
});

scenario('開關：伺服器出錯時恢復原狀態', { routes: { 'set-visible': { status: 500, statusText: 'Internal Server Error' } }, templates: { overview: list({ switches }) } }, async (page) => {
    await page.click('input[id="visible:product/7"]');
    await page.request('set-visible');
    await page.wait(() => !$('input[data-switch]').get(0).disabled);
    assert.equal(await page.run(() => $('input[data-switch]').get(0).checked), true);
    assert.deepEqual(await page.toasts(), ['Internal Server Error']);
});

scenario('每頁筆數：送出選擇的筆數', { routes: { 'user/change-page-size': { type: 'refresh' } }, templates: { overview: list({ count: 100 }) } }, async (page) => {
    await page.request('overview');
    await page.run(() => { $('select[name=s]').val('50').trigger('change'); });
    assert.deepEqual((await page.request('user/change-page-size')).data, { s: '50' });
    await page.request('overview');
});

scenario('排序與換頁：連結使用樣板產生的網址', { routes: { 'overview?p=2': content('') }, templates: { overview: list({ count: 100 }) } }, async (page) => {
    await page.click('ul.pagination a[href="overview?p=2"]');
    await page.request('overview?p=2');
});

scenario('清單編輯：以編號分組送出，並帶上錯誤顯示的對象', { routes: { 'product/save': { success: true } }, templates: { overview: list({
    buttons: [{ path: 'product/save', type: 'update' }],
    styles: [{ column: { i18n: 'backend.username' }, name: 'name', type: 'text' }, { column: { i18n: 'backend.password', options: { a: { title: 'A' }, b: { title: 'B' } } }, name: 'tags', type: 'checkbox-group' }],
}) } }, async (page) => {
    const id = await page.run(() => $('table').attr('id'));

    await page.run(() => {
        $('input[name="name@8"]').val('新');
        $('input[name="tags@8"][value=b]').prop('checked', true);
    });
    await page.click('button[data-ajax="product/save"]');

    const { data } = await page.request('product/save');

    assert.equal(data['form-id'], `#${id}`);
    assert.deepEqual(data.list['8'], { id: '8', name: '新', tags: [null, 'b'] });
    assert.equal(data.list['7'].name, '甲');
    assert.equal(data['name@7'], undefined);
});

const filters = [
    { column: { i18n: 'backend.username' }, name: 'name', search: 'like', type: 'text' },
    { column: { i18n: 'backend.password', options: { 1: { title: '紅' }, 2: { title: '綠' } } }, name: 'color', search: null, type: 'select' },
];

const query = (page) => page.run(() => {
    const q = new URLSearchParams(location.search).get('q');

    return q && JSON.parse(atob(q.replace(/-/g, '+').replace(/_/g, '/')));
});

const product = { controller: { args: ['product'] } };

scenario('篩選：條件編碼到網址，去掉空白欄位與頁碼', { index: product, templates: { product: list({ filters, parameters: { o: 'name', p: 3 } }) }, url: '/backend/?o=name&p=3' }, async (page) => {
    await page.run(() => {
        $('input[name=name]').val(' 甲 & 乙 ');
        $('form[data-search] button').click();
    });
    await page.wait(() => location.search.includes('q='));

    assert.deepEqual(await query(page), { name: encodeURIComponent('甲 & 乙') });
    assert.deepEqual(await page.run(() => Array.from(new URLSearchParams(location.search).keys())), ['o', 'q']);
});

scenario('篩選：多選條件以陣列送出，清空後移除條件', { index: product, templates: { product: list({ filters }) } }, async (page) => {
    await page.run(() => {
        $('select[name=color]').val(['1', '2']).trigger('change');
        $('form[data-search] button').click();
    });
    await page.wait(() => location.search.includes('q='));
    assert.deepEqual(await query(page), { color: ['1', '2'] });
    await page.idle();

    await page.run(() => {
        $('select[name=color]').val([]).trigger('change');
        $('form[data-search] button').click();
    });
    await page.wait(() => location.search === '');
});

scenario('簡易篩選：切換欄位時清空其他欄位', { templates: { overview: list({ simple_filters: [{ ...filters[0], selected: true }, filters[1]] }) } }, async (page) => {
    const visible = () => page.run(() => $('[data-name]').filter(':visible').map((ignore, element) => $(element).data('name')).get());

    assert.deepEqual(await visible(), ['name']);

    await page.run(() => {
        $('input[name=name]').val('甲');
        $('select[data-search]').val('color').trigger('change');
    });
    assert.deepEqual(await visible(), ['color']);
    assert.equal(await page.run(() => $('input[name=name]').val()), '');
});

scenario('刪除確認：確定後送出勾選的編號，完成後重新載入', {
    routes: { 'product/delete': { message: '已刪除', modal: true, type: 'refresh' } },
    templates: {
        ask: { controller: { node: 'product/delete' }, result: { args: ['7', '9'] }, template: 'backend/delete-confirmation.twig' },
        overview: list({ controls }),
    },
}, async (page) => {
    await page.request('overview');
    await page.run(() => { perform('ask', {}); });
    await page.modals(1);
    await page.wait(() => $('.confirmation-wrapper [data-submit]').is(':visible'));
    await page.click('.confirmation-wrapper [data-submit]');

    assert.deepEqual((await page.request('product/delete')).data, { args: ['7', '9'], confirm: 1 });
    await page.request('overview');
    await page.wait(() => $('.confirmation-wrapper').length === 0);
});

const search = { column: { i18n: 'backend.username', path: 'member', title: 'member.name' }, name: 'member_id', type: 'search' };

const picker = {
    'member/search': {
        controller: { node: 'member' },
        form: { 'form-id': '#pending' },
        result: { actions: { picker: { path: '', picker: true, ranking: 1 } }, data: [{ '.title': '王 "小" 明', id: 5, name: '王' }], styles: columns },
        template: 'backend/search-list.twig',
    },
    overview: { form: {}, result: { breadcrumbs: [], data: { id: 1 }, styles: [search] }, template: 'backend/form.twig' },
    'search-modal': { form: { path: 'member/search' }, result: {}, template: 'backend/search-modal.twig' },
};

/** search-list 的目標編號由請求決定，樣板事先渲染時還不知道。 */
const patch = (page) => {
    const xml = page.server.routes['member/search'];

    page.server.routes['member/search'] = ({ data }) => xml.replace('#pending', data['form-id']);
};

scenario('查詢視窗：開啟後自動查詢，選取後填回名稱與編號', { templates: picker }, async (page) => {
    patch(page);
    await page.click('button[data-ajax="search-modal?path=member"]');

    const { data } = await page.request('member/search');

    assert.equal(data.keyword, null);
    await page.wait(() => $('a[data-picker]').length === 1 && $('.modal.show').length === 1);
    await page.run(() => { $('input[name=member_id]').on('change', () => { window.changed = true; }); });
    await page.wait(() => $('a[data-picker]').is(':visible'));
    await page.click('a[data-picker]');

    assert.deepEqual(await page.run(() => [$('input[data-node=member]').val(), $('input[name=member_id]').val(), window.changed]), ['王 "小" 明', '5', true]);
    await page.modals(0);
    await page.wait(() => $('.search-wrapper').length === 0);
});
