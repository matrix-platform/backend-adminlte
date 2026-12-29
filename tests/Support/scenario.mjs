import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { Chrome } from './chrome.mjs';
import * as coverage from './coverage.mjs';
import { KEY, Server, render } from './server.mjs';

const TIMEOUT = 5000;

const INDEX = { max_file_uploads: 5, nodes: {}, post_max_size: 1 << 20, upload_max_filesize: 1 << 16 };

let chrome;

after(async () => { await (await chrome)?.close(); });

export class Page {
    constructor(server) {
        this.server = server;
        this.errors = [];
        this.outbound = [];
        this.folder = fs.mkdtempSync(path.join(os.tmpdir(), 'adminlte-files-'));
    }

    async open(url, { init = '' } = {}) {
        // 有測試要用才開啟：檔案內沒有符合篩選的測試時，node 不會執行 after
        chrome ??= Chrome.launch();
        this.tab = await (await chrome).attach((method, params) => this.receive(method, params));

        await Promise.all([
            this.tab.send('Page.enable'),
            this.tab.send('Runtime.enable'),
            this.tab.send('Network.enable'),
            // Bootstrap 依此關掉動畫，不必等轉場
            this.tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }),
            this.tab.send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Taipei' }),
            this.tab.send('Page.addScriptToEvaluateOnNewDocument', {
                source: `localStorage.MATRIX_AES ??= ${JSON.stringify(JSON.stringify({ key: KEY.toString('base64') }))};\n${init}`,
            }),
        ]);

        if (coverage.enabled) {
            await this.tab.send('Profiler.enable');
            await this.tab.send('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
        }

        await this.tab.send('Page.navigate', { url: this.server.origin + url });
        await this.wait(() => document.readyState === 'complete');
    }

    receive(method, params) {
        if (method === 'Runtime.exceptionThrown') {
            const { exception, text } = params.exceptionDetails;

            this.errors.push(exception?.description ?? text);
        } else if (method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(params.type)) {
            this.errors.push(`console.${params.type}: ${params.args.map((arg) => arg.value ?? arg.description).join(' ')}`);
        } else if (method === 'Network.requestWillBeSent' && !/^(about|blob|data):/.test(params.request.url) && !params.request.url.startsWith(`${this.server.origin}/`)) {
            this.outbound.push(params.request.url);
        }
    }

    /** 在頁面執行函式並取回可序列化的結果。 */
    async run(callback, ...args) {
        const { exceptionDetails, result } = await this.tab.send('Runtime.evaluate', {
            awaitPromise: true,
            expression: `(${callback})(...${JSON.stringify(args)})`,
            returnByValue: true,
            userGesture: true,
        });

        if (exceptionDetails) {
            throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
        }

        return result.value;
    }

    async until(probe, describe) {
        const deadline = Date.now() + TIMEOUT;

        for (;;) {
            const value = await probe();

            if (value) {
                return value;
            }

            if (Date.now() > deadline) {
                throw new Error(`逾時：${describe()}\n頁面錯誤：${JSON.stringify(this.errors)}\n收到的請求：${JSON.stringify(this.server.requests.map(({ path: name }) => name))}\n未預期的請求：${JSON.stringify(this.server.unexpected)}`);
            }

            await new Promise((resolve) => { setTimeout(resolve, 10); });
        }
    }

    wait(callback, ...args) {
        // 換頁途中執行環境會消失，等新頁面就緒後再試
        return this.until(() => this.run(callback, ...args).catch((error) => {
            if (/context|navigat/i.test(error.message)) {
                return false;
            }

            throw error;
        }), () => String(callback));
    }

    /** 等下一個送往 name、還沒取過的請求。 */
    async request(name) {
        this.taken ??= new Set();

        const found = await this.until(
            () => this.server.requests.find((item) => item.path === name && !this.taken.has(item)),
            () => `沒有收到 ${name} 的請求`,
        );

        this.taken.add(found);

        return found;
    }

    /** 等進行中的請求與畫面更新都結束。 */
    async idle() {
        await this.wait(() => new Promise((resolve) => {
            setTimeout(() => resolve($.active === 0 && $('.overlay-wrapper').is(':hidden')), 30);
        }));
    }

    async click(selector) {
        await this.run((target) => {
            const elements = document.querySelectorAll(target);

            if (elements.length !== 1) {
                throw new Error(`${target} 有 ${elements.length} 個`);
            }

            elements[0].click();
        }, selector);
    }

    /** 開啟一個內容為 html 的視窗，等它完全顯示；顯示途中 Bootstrap 會忽略關閉的要求。 */
    async openModal(html = '') {
        await this.run((body) => new Promise((resolve) => {
            $(`<div class="fade modal" id="dialog"><div class="modal-dialog">${body}</div></div>`).appendTo('body').on('shown.bs.modal', () => resolve()).modal();
        }), html);
    }

    /** 等畫面上的視窗剩下 count 個。 */
    async modals(count) {
        await this.wait((expected) => $('.modal.show').length === expected && $('.modal-backdrop').length === expected, count);
    }

    /** perform() 的呼叫端都不處理失敗的請求，瀏覽器會多記一筆未處理的 rejection。 */
    async expectRejectedRequest() {
        await this.expectError(/^Object$/);
    }

    toasts() {
        return this.run(() => $('.toast-message').map((ignore, element) => element.textContent).get());
    }

    /** 建立實際的檔案並放進檔案欄位，效果等同使用者選檔。 */
    async choose(selector, files) {
        const paths = files.map(({ name, text }) => {
            const file = path.join(this.folder, name);

            fs.writeFileSync(file, text);

            return file;
        });
        const { result } = await this.tab.send('Runtime.evaluate', { expression: `document.querySelector(${JSON.stringify(selector)})` });

        await this.tab.send('DOM.setFileInputFiles', { files: paths, objectId: result.objectId });
    }

    /** 測試預期會發生的錯誤；沒有發生也算失敗。 */
    async expectError(pattern) {
        await this.until(() => this.errors.some((error) => pattern.test(error)), () => `沒有出現錯誤 ${pattern}`);

        this.errors = this.errors.filter((error) => !pattern.test(error));
    }

    verify() {
        assert.deepEqual(this.outbound, [], '測試不可連到外部');
        assert.deepEqual(this.errors, [], '頁面有未處理的錯誤');
        assert.deepEqual(this.server.unexpected, [], '有沒設定回應的請求');
    }

    async close() {
        if (coverage.enabled && this.tab) {
            coverage.record((await this.tab.send('Profiler.takePreciseCoverage')).result);
        }

        await this.tab?.close();
        await this.server.close();
        fs.rmSync(this.folder, { force: true, recursive: true });
    }
}

/**
 * templates 的每一項會先渲染成回應，以相同的鍵成為路徑；routes 是直接指定的回應。
 */
async function prepare({ cfg = {}, folder = 'backend', index = {}, pages = {}, routes = {}, templates = {} }) {
    const names = Object.keys(templates);
    const [indexPage, locale, ...rendered] = render([
        { cfg: { 'backend.editor': null, 'backend.folder': folder, ...cfg }, controller: index.controller, result: { ...INDEX, ...index.result }, template: 'backend/index.twig' },
        { result: { locale: LOCALE }, template: 'backend/locale.js.twig' },
        ...names.map((name) => templates[name]),
    ]);
    const server = new Server({
        [`/${folder}/`]: indexPage,
        [`/${folder}/locale.js`]: locale,
        ...pages,
    }, { ...Object.fromEntries(names.map((name, i) => [name, rendered[i]])), ...routes });

    await server.listen();

    return server;
}

const LOCALE = {
    fileCount: '檔案數 {{ count }} 超過 {{ max }}',
    fileSize: '{{ name }} 大小 {{ size }} 超過 {{ max }}',
    postSize: '總量 {{ size }} 超過 {{ max }}',
};

function define(run) {
    return (name, options, callback) => run(name, async () => {
        const page = new Page(await prepare(options));

        try {
            const url = options.url ?? `/${options.folder ?? 'backend'}/`;

            await page.open(url, options);

            if (options.ready !== false) {
                await page.wait(() => window.perform && $('.content-wrapper').length === 1 && $.active === 0);
                await page.idle();
            }

            await callback(page);
            page.verify();
        } finally {
            await page.close();
        }
    });
}

/** scenario(名稱, { cfg, folder, index, init, pages, ready, routes, templates, url }, async (page) => {}) */
export const scenario = define(test);

scenario.skip = define(test.skip);

/** 直接替換內容區的回應，用在不需要完整樣板的測試。 */
export const content = (html, postprocess = '') => `<?xml version="1.0"?><response><target>.content-wrapper</target><preprocess/><html><![CDATA[${html}]]></html><postprocess><![CDATA[${postprocess}]]></postprocess></response>`;
