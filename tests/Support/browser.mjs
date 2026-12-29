import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import * as coverage from './coverage.mjs';

if (coverage.enabled) {
    coverage.collect();
}

export const root = path.resolve(import.meta.dirname, '../..');

export function createStorage(initial = {}) {
    const data = new Map(Object.entries(initial));

    return {
        data,
        getItem: (key) => (data.has(key) ? data.get(key) : null),
        setItem: (key, value) => data.set(key, String(value)),
        removeItem: (key) => data.delete(key),
    };
}

export function loadBrowser(scripts, globals = {}) {
    const window = {
        crypto: globalThis.crypto,
        TextEncoder,
        TextDecoder,
        atob,
        btoa,
        console,
        localStorage: createStorage(),
        ...globals,
    };

    window.window = window;

    const context = vm.createContext(window);

    for (const script of [].concat(scripts)) {
        const file = path.join(root, 'www/js', script);

        vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
    }

    return window;
}

export const toBase64 = (bytes) => Buffer.from(bytes).toString('base64');

export const fromBase64 = (text) => new Uint8Array(Buffer.from(text, 'base64'));

export function toPem(spki) {
    const body = Buffer.from(spki).toString('base64').match(/.{1,64}/g).join('\n');

    return `-----BEGIN PUBLIC KEY-----\n${body}\n-----END PUBLIC KEY-----\n`;
}

export function publicKeyFetch(pem) {
    const calls = [];
    const fetch = async (url) => {
        calls.push(url);

        return { text: async () => pem };
    };

    fetch.calls = calls;

    return fetch;
}
