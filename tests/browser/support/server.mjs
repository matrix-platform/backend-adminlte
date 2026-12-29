import { spawnSync } from 'node:child_process';
import { createDecipheriv } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const TYPES = { '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

/** 固定的 AES 金鑰，頁面與測試共用，才能解開頁面送出的內容。 */
export const KEY = Buffer.alloc(32, 7);

function findAdminlte() {
    const candidates = process.env.ADMINLTE_VENDOR
        ? [process.env.ADMINLTE_VENDOR]
        : [path.join(root, 'vendor/almasaeed2010/adminlte'), path.join(root, '../ckl/vendor/almasaeed2010/adminlte')];
    const found = candidates.find((folder) => fs.existsSync(path.join(folder, 'plugins/jquery/jquery.min.js')));

    if (!found) {
        throw new Error('找不到 AdminLTE；請在 tests/local.env 設定 ADMINLTE_VENDOR=<almasaeed2010/adminlte 的路徑>');
    }

    return found;
}

/** 以真正的 Twig 樣板產生回應，瀏覽器測試才會在樣板與腳本不一致時失敗。 */
export function render(items) {
    const { status, stderr, stdout } = spawnSync(process.env.PHP || 'php', [path.join(root, 'tests/php/support/render.php')], {
        encoding: 'utf8',
        input: JSON.stringify([].concat(items)),
        maxBuffer: 1 << 26,
    });

    if (status !== 0) {
        throw new Error(`樣板渲染失敗：${stderr || stdout}`);
    }

    return JSON.parse(stdout);
}

function decrypt(text) {
    const bytes = Buffer.from(text, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', KEY, bytes.subarray(0, 12));

    decipher.setAuthTag(bytes.subarray(-16));

    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString());
}

/** 假的後台：靜態檔來自本套件與 AdminLTE，POST 依 routes 回應並記錄。 */
export class Server {
    constructor(pages, routes) {
        this.pages = pages;
        this.routes = { overview: '<response><target>.content-wrapper</target><html/><postprocess/></response>', ...routes };
        this.requests = [];
        this.unexpected = [];
        this.adminlte = findAdminlte();
    }

    async listen() {
        this.http = http.createServer((request, response) => {
            this.handle(request, response).catch((error) => {
                this.unexpected.push(`${request.method} ${request.url}: ${error.stack}`);
                response.writeHead(500).end();
            });
        });

        await new Promise((resolve) => { this.http.listen(0, '127.0.0.1', resolve); });

        this.origin = `http://127.0.0.1:${this.http.address().port}`;
    }

    async handle(request, response) {
        const { pathname, search } = new URL(request.url, this.origin);

        if (request.method === 'POST') {
            await this.post(request, response, pathname.replace(/^\/(en\/)?[^/]+\//, ''), search);
        } else if (pathname in this.pages) {
            response.writeHead(200, { 'Content-Type': `${pathname.endsWith('.js') ? 'text/javascript' : 'text/html'}; charset=utf-8` }).end(this.pages[pathname]);
        } else {
            this.file(response, pathname);
        }
    }

    file(response, pathname) {
        const file = pathname.startsWith('/adminlte/')
            ? path.join(this.adminlte, pathname.slice('/adminlte/'.length))
            : path.join(root, 'www', pathname);

        if (fs.existsSync(file) && fs.statSync(file).isFile()) {
            response.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
        } else if (['/css/backend-custom.css', '/favicon.ico'].includes(pathname)) {
            response.writeHead(200).end();
        } else {
            this.unexpected.push(`GET ${pathname}`);
            response.writeHead(404).end();
        }
    }

    async post(request, response, name, search) {
        const chunks = [];

        for await (const chunk of request) {
            chunks.push(chunk);
        }

        const form = await new Response(Buffer.concat(chunks), { headers: { 'Content-Type': request.headers['content-type'] } }).formData();
        const files = {};

        for (const [key, value] of form.entries()) {
            if (typeof value !== 'string') {
                (files[key] ??= []).push({ name: value.name, text: await value.text() });
            }
        }

        const record = { data: decrypt(form.get('DATA')), files, path: name + search };

        this.requests.push(record);

        let route = this.routes[name + search] ?? this.routes[name];

        if (typeof route === 'function') {
            route = await route(record);
        }

        if (route === undefined) {
            this.unexpected.push(`POST ${name}${search}`);
            response.writeHead(500).end();
        } else if (route.status) {
            response.writeHead(route.status, route.statusText).end();
        } else if (typeof route === 'string') {
            response.writeHead(200, { 'Content-Type': 'text/xml; charset=utf-8' }).end(route.trim());
        } else {
            response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(route));
        }
    }

    async close() {
        this.http.closeAllConnections();
        await new Promise((resolve) => { this.http.close(resolve); });
    }
}
