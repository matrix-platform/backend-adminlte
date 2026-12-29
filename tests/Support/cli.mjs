import fs from 'node:fs';
import { createStorage, loadBrowser, publicKeyFetch } from './browser.mjs';

const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const localStorage = createStorage(input.storage ?? {});
const window = loadBrowser('matrix-crypto.js', { localStorage, fetch: publicKeyFetch(input.publicKey ?? '') });
const results = [];

for (const [op, arg] of input.ops) {
    switch (op) {
    case 'renew':
        results.push(await window.aesRenew());
        break;
    case 'encrypt':
        results.push(await window.aesEncrypt(arg));
        break;
    case 'decrypt':
        results.push(await window.aesDecrypt(arg));
        break;
    case 'wrapKey':
        results.push(await window.rsaEncrypt(localStorage.getItem('MATRIX_AES')));
        break;
    default:
        throw new Error(`unknown op ${op}`);
    }
}

process.stdout.write(JSON.stringify({ results, storage: Object.fromEntries(localStorage.data) }));
