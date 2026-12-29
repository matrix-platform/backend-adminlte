import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { createStorage, fromBase64, loadBrowser, publicKeyFetch, toBase64, toPem } from '../Support/browser.mjs';

const subtle = globalThis.crypto.subtle;

function load(initial) {
    const localStorage = createStorage(initial === undefined ? {} : { MATRIX_AES: initial });
    const window = loadBrowser('matrix-crypto.js', { localStorage });

    return { window, localStorage };
}

function stored(localStorage) {
    return JSON.parse(localStorage.getItem('MATRIX_AES'));
}

async function importKey(base64) {
    return subtle.importKey('raw', fromBase64(base64), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function decryptWith(base64Key, data) {
    const bytes = fromBase64(data);
    const plain = await subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, await importKey(base64Key), bytes.slice(12));

    return new TextDecoder().decode(plain);
}

async function encryptWith(base64Key, text, iv = crypto.getRandomValues(new Uint8Array(12))) {
    const encrypted = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, await importKey(base64Key), new TextEncoder().encode(text)));

    return toBase64([...iv, ...encrypted]);
}

const randomKey = () => toBase64(crypto.getRandomValues(new Uint8Array(32)));

describe('matrix-crypto.js', () => {
    test('exposes the four functions on window', () => {
        const { window } = load();

        for (const name of ['aesDecrypt', 'aesEncrypt', 'aesRenew', 'rsaEncrypt']) {
            assert.equal(typeof window[name], 'function', name);
        }
    });

    test('first use generates a key and stores only {key} in localStorage', async () => {
        const { window, localStorage } = load();

        assert.equal(localStorage.getItem('MATRIX_AES'), null);

        await window.aesEncrypt('x');

        const entry = stored(localStorage);

        assert.deepEqual(Object.keys(entry), ['key']);
        assert.equal(fromBase64(entry.key).length, 32);
    });

    test('an existing {key} entry is reused and left untouched', async () => {
        const key = randomKey();
        const raw = JSON.stringify({ key });
        const { window, localStorage } = load(raw);

        const data = await window.aesEncrypt('reuse');

        assert.equal(localStorage.getItem('MATRIX_AES'), raw);
        assert.equal(await decryptWith(key, data), 'reuse');
    });

    test('an old {iv,key} entry is accepted: its key is used and the entry is not rewritten', async () => {
        const key = randomKey();
        const raw = JSON.stringify({ iv: toBase64(crypto.getRandomValues(new Uint8Array(12))), key });
        const { window, localStorage } = load(raw);

        const data = await window.aesEncrypt('reloaded tab');

        assert.equal(await decryptWith(key, data), 'reloaded tab');
        assert.equal(localStorage.getItem('MATRIX_AES'), raw);
    });

    for (const [label, garbage] of [
        ['invalid JSON', 'not json'],
        ['JSON null', 'null'],
        ['missing key', '{"iv":"AAAA"}'],
        ['non-base64 key', '{"key":"!!!"}'],
        ['key of wrong length', JSON.stringify({ key: toBase64(new Uint8Array(7)) })],
        ['key is a number', '{"key":123}'],
    ]) {
        test(`garbage entry (${label}) is replaced by a fresh {key}`, async () => {
            const { window, localStorage } = load(garbage);

            const data = await window.aesEncrypt('recovered');
            const entry = stored(localStorage);

            assert.deepEqual(Object.keys(entry), ['key']);
            assert.equal(fromBase64(entry.key).length, 32);
            assert.equal(await decryptWith(entry.key, data), 'recovered');
            assert.equal(await window.aesDecrypt(data), 'recovered');
        });
    }

    test('aesEncrypt output is base64(iv[12] + ciphertext + tag[16]) with a fresh IV every call', async () => {
        const { window, localStorage } = load();
        const plain = '{"title":"第二個請求"}';
        const outputs = [];

        for (let i = 0; i < 20; i++) {
            outputs.push(await window.aesEncrypt(plain));
        }

        const { key } = stored(localStorage);
        const length = new TextEncoder().encode(plain).length;
        const ivs = new Set();

        for (const output of outputs) {
            assert.match(output, /^[A-Za-z0-9+/]+=*$/);

            const bytes = fromBase64(output);

            assert.equal(bytes.length, 12 + length + 16);
            ivs.add(toBase64(bytes.slice(0, 12)));
            assert.equal(await decryptWith(key, output), plain);
        }

        assert.equal(new Set(outputs).size, outputs.length);
        assert.equal(ivs.size, outputs.length);
    });

    test('aesDecrypt round trips unicode, empty and large payloads', async () => {
        const { window } = load();

        for (const text of ['', 'p@ss 中文 🔐', 'x'.repeat(100000), JSON.stringify({ a: [1, 2, { b: null }] })]) {
            assert.equal(await window.aesDecrypt(await window.aesEncrypt(text)), text);
        }
    });

    test('aesEncrypt handles payloads larger than ~125 KB', async () => {
        const { window } = load();

        for (const length of [0x8000 - 28, 0x8000 - 27, 0x10000 - 28, 300000, 2000000]) {
            const text = 'x'.repeat(length);

            assert.equal(await window.aesDecrypt(await window.aesEncrypt(text)), text);
        }
    });

    for (const [label, initial] of [['no stored key', undefined], ['a garbage entry', 'not json']]) {
        test(`concurrent first calls with ${label} all use the single key that ends up in localStorage`, async () => {
            const { window, localStorage } = load(initial);
            const writes = [];
            const setItem = localStorage.setItem;

            localStorage.setItem = (name, value) => {
                writes.push(value);
                setItem(name, value);
            };

            const outputs = await Promise.all(['a', 'b', 'c', 'd', 'e'].map((text) => window.aesEncrypt(text)));
            const { key } = stored(localStorage);

            assert.equal(writes.length, 1);

            for (const [index, output] of outputs.entries()) {
                assert.equal(await decryptWith(key, output), 'abcde'[index]);
            }
        });
    }

    test('a key renewed by another tab (re-login) is used by the next call', async () => {
        const first = randomKey();
        const { window, localStorage } = load(JSON.stringify({ key: first }));

        assert.equal(await decryptWith(first, await window.aesEncrypt('before')), 'before');

        const second = randomKey();

        localStorage.setItem('MATRIX_AES', JSON.stringify({ key: second }));

        const after = await window.aesEncrypt('after');

        assert.equal(await decryptWith(second, after), 'after');
        await assert.rejects(decryptWith(first, after));
        assert.equal(await window.aesDecrypt(await encryptWith(second, 'from server')), 'from server');
    });

    test('a key removed by another tab is regenerated instead of reusing the old one', async () => {
        const first = randomKey();
        const { window, localStorage } = load(JSON.stringify({ key: first }));

        await window.aesEncrypt('before');
        localStorage.removeItem('MATRIX_AES');

        const output = await window.aesEncrypt('after');
        const { key } = stored(localStorage);

        assert.notEqual(key, first);
        assert.equal(await decryptWith(key, output), 'after');
    });

    test('the stored key is imported once while it stays the same', async () => {
        const key = randomKey();
        const { window } = load(JSON.stringify({ key }));
        let imports = 0;
        const importKey = window.crypto.subtle.importKey.bind(window.crypto.subtle);

        window.crypto = {
            getRandomValues: (array) => globalThis.crypto.getRandomValues(array),
            subtle: new Proxy(globalThis.crypto.subtle, {
                get: (target, name) => (name === 'importKey'
                    ? (...args) => { imports += 1; return importKey(...args); }
                    : target[name].bind(target)),
            }),
        };

        for (let i = 0; i < 5; i++) {
            assert.equal(await decryptWith(key, await window.aesEncrypt(`n${i}`)), `n${i}`);
        }

        assert.equal(imports, 1);
    });

    test('aesDecrypt reads data produced by an independent AES-GCM implementation with the stored key', async () => {
        const key = randomKey();
        const { window } = load(JSON.stringify({ key }));

        assert.equal(await window.aesDecrypt(await encryptWith(key, '從外部來')), '從外部來');
    });

    test('aesDecrypt rejects tampered data and data under another key', async () => {
        const { window } = load();
        const data = fromBase64(await window.aesEncrypt('secret'));

        for (const index of [0, 11, 12, data.length - 1]) {
            const copy = data.slice();

            copy[index] ^= 1;
            await assert.rejects(window.aesDecrypt(toBase64(copy)));
        }

        await assert.rejects(window.aesDecrypt(await encryptWith(randomKey(), 'secret')));
    });

    test('aesRenew replaces the key in memory and in localStorage', async () => {
        const { window, localStorage } = load();
        const before = await window.aesEncrypt('before');
        const oldKey = stored(localStorage).key;

        await window.aesRenew();

        const newEntry = stored(localStorage);

        assert.deepEqual(Object.keys(newEntry), ['key']);
        assert.notEqual(newEntry.key, oldKey);
        assert.equal(fromBase64(newEntry.key).length, 32);

        const after = await window.aesEncrypt('after');

        assert.equal(await decryptWith(newEntry.key, after), 'after');
        await assert.rejects(decryptWith(oldKey, after));
        await assert.rejects(window.aesDecrypt(before));
    });

    test('aesRenew before any other call also works (login flow)', async () => {
        const old = randomKey();
        const { window, localStorage } = load(JSON.stringify({ key: old }));

        await window.aesRenew();

        const { key } = stored(localStorage);

        assert.notEqual(key, old);
        assert.equal(await decryptWith(key, await window.aesEncrypt('login')), 'login');
    });

    test('rsaEncrypt wraps data with RSA-OAEP/SHA-1 using files/rsa-public-key, fetched once', async () => {
        const pair = await subtle.generateKey(
            { name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-1' },
            true,
            ['encrypt', 'decrypt'],
        );
        const fetch = publicKeyFetch(toPem(await subtle.exportKey('spki', pair.publicKey)));
        const window = loadBrowser('matrix-crypto.js', { fetch });

        await window.aesRenew();

        const payload = window.localStorage.getItem('MATRIX_AES');
        const first = await window.rsaEncrypt(payload);
        const second = await window.rsaEncrypt(payload);

        assert.deepEqual(fetch.calls, ['files/rsa-public-key']);
        assert.notEqual(first, second);

        for (const wrapped of [first, second]) {
            const plain = await subtle.decrypt({ name: 'RSA-OAEP' }, pair.privateKey, fromBase64(wrapped));

            assert.equal(new TextDecoder().decode(plain), payload);
        }
    });

    test('rsaEncrypt accepts a PEM without trailing newline', async () => {
        const pair = await subtle.generateKey(
            { name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-1' },
            true,
            ['encrypt', 'decrypt'],
        );
        const pem = toPem(await subtle.exportKey('spki', pair.publicKey)).trimEnd();
        const window = loadBrowser('matrix-crypto.js', { fetch: publicKeyFetch(pem) });
        const plain = await subtle.decrypt({ name: 'RSA-OAEP' }, pair.privateKey, fromBase64(await window.rsaEncrypt('abc')));

        assert.equal(new TextDecoder().decode(plain), 'abc');
    });
});
