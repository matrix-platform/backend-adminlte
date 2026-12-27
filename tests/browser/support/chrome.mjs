import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function findChrome() {
    if (process.env.CHROME) {
        return process.env.CHROME;
    }

    const caches = [path.join(os.homedir(), 'Library/Caches/ms-playwright'), path.join(os.homedir(), '.cache/ms-playwright')];
    const candidates = [];

    for (const cache of caches) {
        if (!fs.existsSync(cache)) {
            continue;
        }

        const revisions = fs.readdirSync(cache)
            .filter((name) => name.startsWith('chromium_headless_shell-'))
            .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));

        for (const revision of revisions) {
            for (const folder of fs.readdirSync(path.join(cache, revision))) {
                candidates.push(path.join(cache, revision, folder, 'chrome-headless-shell'), path.join(cache, revision, folder, 'headless_shell'));
            }
        }
    }

    candidates.push(
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/usr/bin/google-chrome',
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
    );

    const found = candidates.find((file) => fs.existsSync(file));

    if (!found) {
        throw new Error('找不到 Chrome；請在 tests/local.env 設定 CHROME=<執行檔路徑>');
    }

    return found;
}

/** 以 DevTools 協定操作的無頭 Chrome，不需要任何 npm 套件。 */
export class Chrome {
    static async launch() {
        const chrome = new Chrome();

        chrome.profile = fs.mkdtempSync(path.join(os.tmpdir(), 'adminlte-chrome-'));
        chrome.process = spawn(findChrome(), [
            '--headless',
            '--remote-debugging-port=0',
            `--user-data-dir=${chrome.profile}`,
            '--disable-background-networking',
            '--disable-component-update',
            '--disable-default-apps',
            '--disable-extensions',
            '--disable-gpu',
            '--disable-sync',
            '--no-first-run',
            '--no-default-browser-check',
            // 第二道防線：就算測試沒注意到，外部網域也解析不了
            '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1',
            'about:blank',
        ], { stdio: ['ignore', 'ignore', 'pipe'] });

        const endpoint = await new Promise((resolve, reject) => {
            let output = '';

            chrome.process.stderr.on('data', (chunk) => {
                output += chunk;

                const match = output.match(/DevTools listening on (ws:\S+)/);

                if (match) {
                    resolve(match[1]);
                }
            });
            chrome.process.once('error', reject);
            chrome.process.once('exit', (code) => reject(new Error(`Chrome 結束（${code}）：${output}`)));
        });

        chrome.pending = new Map();
        chrome.listeners = new Map();
        chrome.sequence = 0;
        chrome.socket = new WebSocket(endpoint);
        chrome.socket.addEventListener('message', ({ data }) => chrome.receive(JSON.parse(data)));

        await new Promise((resolve, reject) => {
            chrome.socket.addEventListener('open', resolve, { once: true });
            chrome.socket.addEventListener('error', reject, { once: true });
        });

        return chrome;
    }

    receive({ error, id, method, params, result, sessionId }) {
        if (id) {
            const { reject, resolve } = this.pending.get(id);

            this.pending.delete(id);

            if (error) {
                reject(new Error(error.message));
            } else {
                resolve(result);
            }
        } else {
            this.listeners.get(sessionId)?.(method, params);
        }
    }

    send(method, params = {}, sessionId = undefined) {
        this.sequence += 1;

        const id = this.sequence;

        return new Promise((resolve, reject) => {
            this.pending.set(id, { reject, resolve });
            this.socket.send(JSON.stringify({ id, method, params, sessionId }));
        });
    }

    /** 每個分頁用獨立的 browser context，localStorage 與 cookie 互不影響。 */
    async attach(listener) {
        const { browserContextId } = await this.send('Target.createBrowserContext');
        const { targetId } = await this.send('Target.createTarget', { browserContextId, url: 'about:blank' });
        const { sessionId } = await this.send('Target.attachToTarget', { flatten: true, targetId });

        this.listeners.set(sessionId, listener);

        return {
            close: () => this.send('Target.disposeBrowserContext', { browserContextId }),
            send: (method, params) => this.send(method, params, sessionId),
        };
    }

    async close() {
        const exited = new Promise((resolve) => { this.process.once('exit', resolve); });

        this.socket.close();
        this.process.kill();
        await exited;
        fs.rmSync(this.profile, { force: true, maxRetries: 5, recursive: true, retryDelay: 100 });
    }
}
