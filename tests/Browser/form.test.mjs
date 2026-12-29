import assert from 'node:assert/strict';
import { content, scenario } from '../Support/scenario.mjs';

const color = { 1: { title: '紅' }, 2: { title: '綠' }, 3: { title: '藍' } };

const field = (type, column = {}, style = {}) => ({ column: { filename: '{{ _file.name }}', i18n: 'backend.username', ...column }, name: 'field', type, ...style });

/** 只有一個欄位的表單頁，按鈕送往 save。 */
const form = (styles, data = {}, extra = {}) => ({
    form: { r: '' },
    result: { breadcrumbs: [], buttons: { cancel: { ranking: 1 }, update: { path: 'save', ranking: 2 } }, data: { id: 7, ...data }, styles: [].concat(styles) },
    template: 'backend/form.twig',
    ...extra,
});

const one = (type, column, value, options = {}) => ({ ...options, routes: { save: { success: true }, ...options.routes }, templates: { overview: form(field(type, column), { field: value }) } });

const submit = async (page) => {
    await page.click('button[data-ajax=save]');

    return page.request('save');
};

const upload = { name: 'a.txt', text: 'hello' };

scenario('送出：各類欄位的值與空值', { routes: { save: { success: true } }, templates: { overview: form([
    field('text', {}, { name: 'text' }),
    field('text', {}, { name: 'blank' }),
    field('integer', {}, { name: 'zero' }),
    field('textarea', {}, { name: 'note' }),
    field('radio', { options: color }, { name: 'radio' }),
    field('select', { options: color }, { name: 'select' }),
    field('select', { multiple: true, options: color }, { name: 'multiple' }),
    field('checkbox-group', { options: color }, { name: 'group' }),
], { group: '1,3', multiple: '2,3', note: '一\n二', radio: 2, select: 3, text: '中文', zero: 0 }) } }, async (page) => {
    const id = await page.run(() => $('.form-wrapper').attr('id'));
    const { data } = await submit(page);

    assert.deepEqual(data, {
        blank: null, 'form-id': `#${id}`, group: ['1', null, '3'], multiple: ['2', '3'], note: '一\n二', r: null, radio: '2', select: '3', text: '中文', zero: '0',
    });
});

scenario('送出：再次送出前清除上次的錯誤', { routes: { save: { errors: [{ message: '必填', name: 'field' }], type: 'validation' } }, templates: { overview: form(field('text')) } }, async (page) => {
    await submit(page);
    await page.wait(() => $('.invalid-feedback').text() === '必填');
    await page.idle();

    page.server.routes.save = { success: true };
    await submit(page);
    assert.equal(await page.run(() => $('.invalid-feedback').text()), '');
});

scenario('取消：回到上層', { routes: { order: content('') }, templates: { overview: { ...form(field('text')), form: { r: Buffer.from('p=2').toString('base64url') }, result: { ...form(field('text')).result, breadcrumbs: [{ i18n: 'backend.username', path: 'order' }, { i18n: 'backend.password', path: 'order/7' }] } } } }, async (page) => {
    await page.click('button[data-backward]');
    await page.request('order?p=2');
});

scenario('檔案：選檔後顯示檔名並隨表單上傳', one('file'), async (page) => {
    await page.choose('input[type=file]', [upload]);

    assert.equal(await page.wait(() => $('.new-attachment a').text()), 'a.txt');
    assert.equal(await page.run(() => $('.attachment-picker').is(':visible')), false);

    const { data, files } = await submit(page);

    assert.match(data.field, /^blob:/);
    assert.equal(data['field#filename'], 'a.txt');
    // PHP 會把欄位名稱裡的點換成底線
    assert.deepEqual(files, { [data.field]: [{ name: 'a.txt', text: 'hello' }] });
});

scenario('檔案：移除後恢復選檔按鈕並送出空值', one('file'), async (page) => {
    await page.choose('input[type=file]', [upload]);
    await page.wait(() => $('.new-attachment').length === 1);
    await page.click('[data-remove-attachment]');

    assert.equal(await page.run(() => $('.attachment-picker').is(':visible')), true);

    const { data, files } = await submit(page);

    assert.deepEqual([data.field, data['field#filename'], files], [null, null, {}]);
});

scenario('檔案：移除既有檔案後送出空值', { routes: { save: { success: true } }, templates: { overview: { ...form(field('file'), { field: 'one.pdf' }), files: { 'one.pdf': { id: 11, name: 'one.pdf' } } } } }, async (page) => {
    await page.click('[data-remove-attachment]');

    const { data } = await submit(page);

    assert.deepEqual([data.field, data['field#filename']], [null, null]);
});

scenario('檔案：多檔欄位可加入多個檔案，移除其中一個', one('file', { multiple: true }), async (page) => {
    await page.choose('input[type=file]', [upload, { name: 'b.txt', text: 'b' }, { name: 'c.txt', text: 'c' }]);
    await page.wait(() => $('.new-attachment').length === 3);
    await page.run(() => { $('[data-remove-attachment]').get(1).click(); });

    const { data, files } = await submit(page);

    assert.deepEqual(data['field#filename'], ['a.txt', 'c.txt']);
    assert.deepEqual(Object.values(files).flat().map(({ text }) => text), ['hello', 'c']);
});

scenario('檔案：檔名不會被當成 HTML', one('file', { multiple: true }), async (page) => {
    await page.choose('input[type=file]', [{ name: `<img src=x onerror=window.hacked=1>'.txt`, text: 'x' }]);
    await page.wait(() => $('.new-attachment').length === 1);

    assert.equal(await page.run(() => $('.new-attachment a').text()), `<img src=x onerror=window.hacked=1>'.txt`);
    assert.equal(await page.run(() => $('.new-attachment img').length), 0);
    assert.equal((await submit(page)).data['field#filename'], `<img src=x onerror=window.hacked=1>'.txt`);
});

scenario('檔案：檔名的 & 與雙引號原樣顯示與送出', one('file'), async (page) => {
    await page.choose('input[type=file]', [{ name: 'a&lt;b&copy".txt', text: 'x' }]);
    await page.wait(() => $('.new-attachment').length === 1);

    assert.equal(await page.run(() => $('.new-attachment a').text()), 'a&lt;b&copy".txt');
    assert.equal((await submit(page)).data['field#filename'], 'a&lt;b&copy".txt');
});

const limits = (values) => ({ index: { result: values } });

scenario('檔案：超過單檔上限時提示且不加入', one('file', { multiple: true }, null, limits({ upload_max_filesize: 5 })), async (page) => {
    await page.choose('input[type=file]', [upload, { name: 'big.txt', text: '123456' }]);
    await page.wait(() => $('.new-attachment').length === 1);

    assert.deepEqual(await page.toasts(), ['big.txt 大小 6 超過 5']);
    assert.equal(await page.run(() => $('.new-attachment a').text()), 'a.txt');
});

scenario('檔案：過大提示的檔名不會被當成 HTML', one('file', {}, null, limits({ upload_max_filesize: 1 })), async (page) => {
    await page.choose('input[type=file]', [{ name: '<img src=x onerror=window.hacked=1>.txt', text: '123' }]);
    await page.wait(() => $('.toast').length === 1);

    assert.equal(await page.run(() => $('.toast img').length), 0);
});

scenario('送出：超過檔案數量上限時不送出', one('file', { multiple: true }, null, limits({ max_file_uploads: 1 })), async (page) => {
    await page.choose('input[type=file]', [upload, { name: 'b.txt', text: 'b' }]);
    await page.wait(() => $('.new-attachment').length === 2);
    await page.click('button[data-ajax=save]');
    await page.wait(() => $('.toast-message').text() === '檔案數 2 超過 1');

    assert.deepEqual(page.server.requests.map(({ path }) => path), ['overview']);
});

scenario('送出：超過總量上限時不送出', one('file', {}, null, limits({ post_max_size: 4096 })), async (page) => {
    await page.choose('input[type=file]', [{ name: 'big.txt', text: 'x'.repeat(3000) }]);
    await page.wait(() => $('.new-attachment').length === 1);
    await page.click('button[data-ajax=save]');
    await page.wait(() => /^總量 \d+ 超過 4096$/.test($('.toast-message').text()));

    assert.deepEqual(page.server.requests.map(({ path }) => path), ['overview']);
});

const drop = (page, files) => page.run((items) => {
    const transfer = new DataTransfer();

    items.forEach(({ name, type }) => transfer.items.add(new File(['x'], name, { type })));

    const picker = document.querySelector('.attachment-picker');

    picker.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer }));

    const highlighted = picker.classList.contains('highlight');

    picker.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));

    return [highlighted, picker.classList.contains('highlight')];
}, files);

scenario('圖片：拖放時只收圖片', one('image', { multiple: true }), async (page) => {
    assert.deepEqual(await drop(page, [{ name: 'a.png', type: 'image/png' }, { name: 'b.txt', type: 'text/plain' }]), [true, false]);
    assert.deepEqual(await page.run(() => $('.new-attachment img').map((ignore, element) => element.alt).get()), ['a.png']);
});

scenario('檔案：單檔欄位拖放多個檔案時只取第一個', one('file'), async (page) => {
    await drop(page, [{ name: 'a.txt', type: 'text/plain' }, { name: 'b.txt', type: 'text/plain' }]);
    assert.deepEqual(await page.run(() => $('.new-attachment a').map((ignore, element) => element.textContent).get()), ['a.txt']);
});

scenario('連動下拉：依上層過濾選項並保留原值', { routes: {
    overview: content(`<div id="f">
        <select class="select2bs4" data-cascade="city"><option value="1">北</option><option selected value="2">南</option></select>
        <select class="select2bs4" name="city"><option value="">-</option><option data-parent-id="1" value="11">台北</option><option data-parent-id="2" value="21">台南</option><option data-parent-id="2" selected value="22">高雄</option></select>
    </div>`, 'initForm($("#f"));'),
} }, async (page) => {
    const state = () => page.run(() => [$('select[name=city] option').map((ignore, element) => element.value).get(), $('select[name=city]').val()]);

    assert.deepEqual(await state(), [['', '21', '22'], '22']);

    await page.run(() => { $('select[data-cascade]').val('1').trigger('change'); });
    assert.deepEqual(await state(), [['', '11'], null]);
});

scenario('連動查詢：變更時送出欄位名稱與值', one('select', { options: color, reaction: 'reload-price' }, 1, { routes: { 'reload-price': { success: true } } }), async (page) => {
    await page.run(() => { $('select[name=field]').val('2').trigger('change'); });
    assert.deepEqual((await page.request('reload-price')).data, { field: '2' });
});

scenario('排序選項：點選加入、點叉移除，全部移除時送出空值', one('sortable-options', { options: color }, '3'), async (page) => {
    await page.run(() => { $('.options-unchecked > div').first().click(); });
    assert.deepEqual((await submit(page)).data.field, ['3', '1']);
    await page.idle();

    await page.run(() => { $('.options-checked i').get(0).click(); });
    assert.equal((await submit(page)).data.field, '1');
    await page.idle();

    await page.run(() => { $('.options-checked i').get(0).click(); });
    assert.equal((await submit(page)).data.field, null);
    assert.equal(await page.run(() => $('.options-unchecked > div').length), 3);
});

scenario('標籤欄位：以逗號分隔送出', one('tag', { options: color }, '紅,新標籤'), async (page) => {
    assert.equal((await submit(page)).data.field, '紅,新標籤');
});

scenario('標籤欄位：只有一個純數字選項', { ...one('tag', { options: { 1: { title: '2024' } } }) }, async (page) => {
    await page.wait(() => $('tags.tagify').length === 1);
});

scenario('標籤欄位：換頁時釋放', one('tag', { options: color }, '紅', { routes: { other: content('') } }), async (page) => {
    await page.run(() => {
        const tagify = $('textarea[data-format=tag]').data('tagify');
        const { destroy } = tagify;

        tagify.destroy = function () { window.destroyed = true; destroy.call(this); };
        redirect({ path: 'other' });
    });
    await page.request('other');
    await page.wait(() => window.destroyed === true && $('textarea').length === 0);
});

scenario('日期：選擇後依欄位格式填入', one('timestamp', { pattern: 'Y-m-d H:i:s' }), async (page) => {
    await page.run(() => {
        const input = $('input[name=field]');
        const picker = input.data('daterangepicker');

        input.trigger('click');
        picker.setStartDate('2020-01-02 03:04:05');
        picker.setEndDate('2020-01-02 03:04:05');
        picker.clickApply();
    });
    assert.equal((await submit(page)).data.field, '2020-01-02 03:04:05');
});

scenario('時間與色彩：帶出原值並可清空', { routes: { save: { success: true } }, templates: { overview: form([field('time', { pattern: 'H:i' }, { name: 'time' }), field('color', {}, { name: 'color' })], { color: '#ff0000', time: '03:04' }) } }, async (page) => {
    assert.equal(await page.run(() => $('.input-group-text').css('background-color')), 'rgb(255, 0, 0)');
    assert.equal((await submit(page)).data.time, '03:04');
    await page.idle();

    await page.run(() => { $('input[name=time], input[name=color]').val('').trigger('change'); });

    const { data } = await submit(page);

    assert.deepEqual([data.time, data.color], [null, null]);
    // colorpicker 在清空時固定會印出的警告
    await page.expectError(/The fallback color is invalid/);
});

scenario('色彩：沒有修改時原樣送出', one('color', {}, '#ff0000'), async (page) => {
    assert.equal(await page.run(() => $('.input-group-text').css('background-color')), 'rgb(255, 0, 0)');
    assert.equal((await submit(page)).data.field, '#ff0000');
});

scenario('色彩：簡寫與名稱不改寫，修改後送出色碼', { routes: { save: { success: true } }, templates: { overview: form([field('color', {}, { name: 'short' }), field('color', {}, { name: 'named' }), field('color', {}, { name: 'picked' })], { named: 'red', picked: '#ff0000', short: '#f00' }) } }, async (page) => {
    await page.run(() => { $('input[name=picked]').closest('[data-format=color]').colorpicker('setValue', '#00ff00'); });

    const { data } = await submit(page);

    assert.deepEqual([data.short, data.named, data.picked.toLowerCase()], ['#f00', 'red', '#00ff00']);
});

const pick = (page, value) => page.run((color) => { $('[data-format=color]').colorpicker('setValue', color); }, value);

scenario('色彩：保留透明度', one('color', {}, '#ff000080'), async (page) => {
    await page.run(() => { $('[data-format=color]').colorpicker('show'); });
    await page.wait(() => $('.colorpicker-alpha').is(':visible'));
    await pick(page, 'rgba(0, 0, 255, 0.5)');

    assert.equal(await page.run(() => $('.input-group-text').css('background-color')), 'rgba(0, 0, 255, 0.5)');
    assert.equal((await submit(page)).data.field, 'rgba(0, 0, 255, 0.5)');
    await page.idle();
    await pick(page, '#00ff00');
    assert.equal((await submit(page)).data.field.toLowerCase(), '#00ff00');
});

scenario('色彩：空欄位可輸入含透明度的顏色', one('color'), async (page) => {
    await page.run(() => { $('input[name=field]').val('rgba(0, 0, 255, 0.5)').trigger('change'); });
    assert.equal((await submit(page)).data.field, 'rgba(0, 0, 255, 0.5)');
    await page.expectError(/The fallback color is invalid/);
});

scenario('色彩：不認得的值經過欄位時不改寫，沒有井號的色碼仍顯示色塊', { routes: { save: { success: true } }, templates: { overview: form([field('color', {}, { name: 'odd' }), field('color', {}, { name: 'bare' })], { bare: 'ff0000', odd: 'nonsense' }) } }, async (page) => {
    await page.run(() => { $('[data-format=color] input').trigger('keyup').trigger('change'); });

    const { data } = await submit(page);

    assert.deepEqual([data.odd, data.bare], ['nonsense', 'ff0000']);
    assert.equal(await page.run(() => $('.input-group-text').last().css('background-color')), 'rgb(255, 0, 0)');
    await page.expectError(/The fallback color is invalid/);
});

scenario('停用的多檔欄位：不能拖曳排序', { templates: { overview: { ...form([field('file', { multiple: true }, { disabled: true, name: 'off' }), field('file', { multiple: true }, { name: 'on' })], { off: 'one.pdf', on: 'one.pdf' }), files: { 'one.pdf': { id: 11, name: 'one.pdf' } } } } }, async (page) => {
    assert.deepEqual(await page.run(() => $('.attachment-container').map((ignore, element) => Boolean(Sortable.get(element))).get()), [false, true]);
});

scenario('換頁：欄位沒有初始化時仍可離開', { routes: { other: content(''), overview: content(`<div class="attachment-container"></div><div data-format="color"></div><div data-format="time"></div>
    <input data-format="date"><textarea data-format="tag"></textarea><select class="select2bs4"></select>`) } }, async (page) => {
    await page.run(() => { redirect({ path: 'other' }); });
    await page.request('other');
    await page.wait(() => $('textarea').length === 0 && $('.overlay-wrapper').is(':hidden'));
});

scenario('地圖：Google Maps 沒有載入時，其他欄位仍可使用', { templates: { overview: form([field('place', {}, { name: 'place' }), field('tag', { options: color }, { name: 'tag' })], { latitude: 25.03, longitude: 121.5, place: '' }) } }, async (page) => {
    await page.wait(() => $('tags.tagify').length === 1);
});

scenario('停用的排序選項與核取方塊：不能修改，送出原值，換頁時不出錯', { routes: { other: content(''), save: { success: true } }, templates: { overview: form([
    field('sortable-options', { options: color }, { disabled: true, name: 'sorted' }),
    field('checkbox-group', { options: color }, { disabled: true, name: 'group' }),
], { group: '1', sorted: '3,1' }) } }, async (page) => {
    await page.run(() => { $('.options-checked i, .options-checked > div, .options-unchecked > div, input[type=checkbox]').each((ignore, element) => element.click()); });

    const { data } = await submit(page);

    assert.deepEqual([data.sorted, data.group], [['3', '1'], ['1', null, null]]);
    await page.idle();
    await page.run(() => { redirect({ path: 'other' }); });
    await page.request('other');
    await page.wait(() => $('.options-checked').length === 0);
});

const summernote = { cfg: { 'backend.editor': 'summernote' } };

scenario('網頁編輯器：送出內容，清空時送出空值', one('html', {}, '<p>內文</p>', summernote), async (page) => {
    assert.equal((await submit(page)).data.field, '<p>內文</p>');
    await page.idle();
    await page.run(() => { $('textarea[data-format=html]').summernote('code', '<p><br></p>'); });
    assert.equal((await submit(page)).data.field, null);
});

scenario('網頁編輯器：貼上的圖片先上傳再插入', one('html', {}, '<p>內文</p>', { ...summernote, routes: { 'file/upload-images': ({ data }) => ({ paths: ['/css/img/always-grey.png'], target: data.target, type: 'insert-images' }) } }), async (page) => {
    await page.run(() => {
        const editor = $('textarea[data-format=html]');

        editor.summernote('focus');
        editor.summernote('insertImagesOrCallback', [new File(['x'], 'a.png', { type: 'image/png' })]);
    });

    const { files } = await page.request('file/upload-images');

    assert.deepEqual(files['images[]'], [{ name: 'a.png', text: 'x' }]);
    await page.wait(() => $('.note-editable img[src="/css/img/always-grey.png"]').length === 1);
});

scenario('網頁編輯器：貼上過大的圖片時提示且不上傳', one('html', {}, '<p>內文</p>', { ...summernote, ...{ index: { result: { upload_max_filesize: 1 } } } }), async (page) => {
    await page.run(() => { $('textarea[data-format=html]').summernote('insertImagesOrCallback', [new File(['123'], '<b>a.png', { type: 'image/png' })]); });
    await page.wait(() => $('.toast-message').text() === '<b>a.png 大小 3 超過 1');
    assert.deepEqual(page.server.requests.map(({ path }) => path), ['overview']);
});

const ckeditor = {
    init: `window.CKEDITOR = { dtd: { $removeEmpty: {} }, ENTER_BR: 2, ENTER_P: 1 };
        document.addEventListener('DOMContentLoaded', () => {
            $.fn.ckeditor = function (config) { window.config = config; return this; };
            $.fn.ckeditorGet = function () { return { destroy() { window.destroyed = true; } }; };
        });`,
    routes: { other: content('') },
};

scenario('CKEditor：以網站根目錄為基準，換頁時釋放', one('html', {}, 'x', ckeditor), async (page) => {
    assert.match(await page.run(() => window.config.baseHref), /^http:\/\/127\.0\.0\.1:\d+\/$/);
    await page.run(() => { redirect({ path: 'other' }); });
    await page.request('other');
    await page.wait(() => window.destroyed === true);
});

scenario('CKEditor：後台資料夾名稱含連字號', one('html', {}, 'x', { ...ckeditor, folder: 'my-admin' }), async (page) => {
    assert.match(await page.run(() => window.config?.baseHref ?? ''), /^http:\/\/127\.0\.0\.1:\d+\/$/);
});

scenario('CKEditor：網址含語系時仍以網站根目錄為基準', one('html', {}, 'x', { ...ckeditor, folder: 'en/backend' }), async (page) => {
    assert.match(await page.run(() => document.baseURI), /\/en\/backend\/$/);
    assert.match(await page.run(() => window.config.baseHref), /^http:\/\/127\.0\.0\.1:\d+\/$/);
});

scenario('匯入按鈕：選檔後立即上傳', { routes: { 'product/import': { message: '完成', type: 'message' }, overview: content('<span><input class="d-none" data-ajax="product/import" type="file"><button data-upload></button></span>') } }, async (page) => {
    // 避免真的開啟選檔視窗
    await page.run(() => { $('input[type=file]').on('click', (event) => { event.preventDefault(); }); });
    await page.click('button[data-upload]');
    await page.click('button[data-upload]');
    await page.choose('input[type=file]', [upload]);

    assert.deepEqual((await page.request('product/import')).files, { file: [{ name: 'a.txt', text: 'hello' }] });
    await page.idle();
    assert.equal(page.server.requests.length, 2);
});

scenario('匯入按鈕：超過上限時提示且不上傳', { ...limits({ upload_max_filesize: 1 }), routes: { overview: content('<span><input class="d-none" data-ajax="product/import" type="file"><button data-upload></button></span>') } }, async (page) => {
    await page.run(() => { $('input[type=file]').on('click', (event) => { event.preventDefault(); }); });
    await page.click('button[data-upload]');
    await page.choose('input[type=file]', [upload]);
    await page.wait(() => $('.toast-message').text() === 'a.txt 大小 5 超過 1');
    assert.equal(await page.run(() => $('input[type=file]').val()), '');
    assert.equal(page.server.requests.length, 1);
});

const fragment = (target, html) => `<response><target>${target}</target><preprocess/><html>${html}</html><postprocess/></response>`;

scenario('子清單：開啟表單時載入第一個分頁，切換時清空前一個', { routes: { 'order/7/item': fragment('#sublist-order-7-item', '項目'), 'order/7/log': fragment('#sublist-order-7-log', '紀錄') }, templates: { overview: { ...form(field('text')), result: { ...form(field('text')).result, sublist: {
    'order/item': { i18n: 'backend.username', path: 'order/7/item?sublist=1', tab: 'order-7-item' },
    'order/log': { i18n: 'backend.password', path: 'order/7/log?sublist=1', tab: 'order-7-log' },
} } } } }, async (page) => {
    await page.request('order/7/item?sublist=1');
    await page.wait(() => $('#sublist-order-7-item').text() === '項目');
    await page.click('a[href="#sublist-order-7-log"]');
    await page.request('order/7/log?sublist=1');
    await page.wait(() => $('#sublist-order-7-log').text() === '紀錄');
    await page.click('a[href="#sublist-order-7-item"]');
    await page.wait(() => $('#sublist-order-7-item').text() === '項目');
    assert.equal(await page.run(() => $('#sublist-order-7-log').text()), '');
});

scenario('視窗表單：儲存後關閉並重新載入，不留下殘餘元素', { routes: { save: { message: '儲存成功', modal: true, type: 'refresh' } }, templates: { edit: { ...form([field('date', { pattern: 'Y-m-d' }, { name: 'date' }), field('select', { options: color }, { name: 'select' }), field('file', { multiple: true })]), form: { refresh: 1 }, template: 'backend/form/modal.twig' } } }, async (page) => {
    await page.request('overview');
    await page.run(() => { perform('edit', {}); });
    await page.modals(1);
    await page.wait(() => $('button[data-ajax=save]').is(':visible'));

    const { data } = await submit(page);

    assert.deepEqual([data['form-type'], data['refresh-after-save']], ['modal', '1']);
    await page.request('overview');
    await page.modals(0);
    await page.wait(() => $('.modal, .daterangepicker, .select2-container').length === 0);
});

scenario('連點：遮罩蓋住整個畫面，請求期間點不到按鈕', { routes: { save: () => new Promise((resolve) => { setTimeout(() => resolve({ success: true }), 200); }) }, templates: { overview: form(field('text')) } }, async (page) => {
    await submit(page);

    const covered = await page.run(() => {
        const { left, top } = document.querySelector('button[data-ajax=save]').getBoundingClientRect();

        return document.elementFromPoint(left + 5, top + 5).closest('.overlay-wrapper') !== null;
    });

    assert.equal(covered, true);
    await page.idle();
});

const map = {
    init: `window.google = { maps: {
        LatLng: function (lat, lng) { this.lat = () => Number(lat); this.lng = () => Number(lng); },
        Map: function (element, options) { this.center = options.center; this.setCenter = (position) => { this.center = position; }; },
        Marker: function (options) {
            let position = options.position; let changed = () => {};
            this.draggable = options.draggable;
            this.addListener = (name, callback) => { changed = callback; };
            this.getPosition = () => position;
            this.setPosition = (value) => { position = value; changed(); };
        },
        places: {
            PlacesService: function () { this.findPlaceFromQuery = ({ query }, callback) => callback(query === '找不到' ? [] : [{ geometry: { location: new google.maps.LatLng(22.6, 120.3) } }], 'OK'); },
            PlacesServiceStatus: { OK: 'OK' },
        },
    } };`,
};

const located = { ...map, routes: { save: { success: true } }, templates: { overview: form(field('place'), { field: '', latitude: 25.03, longitude: 121.5 }) } };

const find = (page, text) => page.run((value) => {
    $('input[name=field]').val(value);
    $('.search-place').click();

    return [$('input[name=latitude]').val(), $('input[name=longitude]').val()];
}, text);

scenario('地圖：以座標或地名定位，找不到時不變', located, async (page) => {
    assert.deepEqual(await find(page, '找不到'), ['25.03', '121.5']);
    assert.deepEqual(await find(page, ''), ['25.03', '121.5']);
    assert.deepEqual(await find(page, '-33.5,151.25'), ['-33.5', '151.25']);
    assert.deepEqual(await find(page, '高雄'), ['22.6', '120.3']);

    const { data } = await submit(page);

    assert.deepEqual([data.latitude, data.longitude], ['22.6', '120.3']);
});
