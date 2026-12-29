import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loadBrowser } from '../Support/browser.mjs';

function load(protocol, initial = {}) {
    const handlers = [];
    const writes = [];
    const jar = new Map(Object.entries(initial));
    const document = {};

    Object.defineProperty(document, 'cookie', {
        get: () => Array.from(jar, ([name, value]) => `${name}=${value}`).join('; '),
        set: (raw) => {
            const [pair] = raw.split(';');
            const index = pair.indexOf('=');

            writes.push(raw);
            jar.set(pair.slice(0, index), pair.slice(index + 1));
        },
    });

    const $ = (target) => ({
        ajaxSend(handler) {
            handlers.push({ target, handler });

            return this;
        },
    });

    loadBrowser('matrix-token.js', { $, document, location: { protocol } });

    const send = (settings = { type: 'POST' }) => {
        const headers = {};
        const request = { setRequestHeader: (name, value) => { headers[name] = value; } };

        for (const { handler } of handlers) {
            handler({ type: 'ajaxSend' }, request, settings);
        }

        return headers;
    };

    return { document, handlers, jar, send, writes };
}

const EXISTING = 'ab'.repeat(24);

describe('matrix-token.js', () => {
    test('registers exactly one ajaxSend handler on document', () => {
        const { document, handlers } = load('https:');

        assert.equal(handlers.length, 1);
        assert.equal(handlers[0].target, document);
    });

    test('writes the cookie once when the script loads, before any request', () => {
        const { jar, writes } = load('https:');

        assert.equal(writes.length, 1);
        assert.match(jar.get('matrix-token'), /^[0-9a-f]{48}$/);
    });

    test('each AJAX request sets a matrix-token header equal to the matrix-token cookie', () => {
        const { jar, send } = load('https:');

        for (const type of ['POST', 'GET']) {
            const headers = send({ type });

            assert.deepEqual(Object.keys(headers), ['matrix-token']);
            assert.equal(headers['matrix-token'], jar.get('matrix-token'));
        }
    });

    test('parallel requests reuse one token and never rewrite the cookie', () => {
        const { jar, send, writes } = load('https:');
        const token = jar.get('matrix-token');

        for (let i = 0; i < 50; i++) {
            assert.equal(send()['matrix-token'], token);
        }

        assert.equal(writes.length, 1);
        assert.equal(jar.get('matrix-token'), token);
    });

    test('an existing cookie from another tab is reused instead of replaced', () => {
        const { send, writes } = load('https:', { other: 'x', 'matrix-token': EXISTING });

        assert.equal(send()['matrix-token'], EXISTING);
        assert.deepEqual(writes, []);
    });

    test('a token rotated by another tab is picked up on the next request', () => {
        const { jar, send } = load('https:');

        jar.set('matrix-token', EXISTING);

        assert.equal(send()['matrix-token'], EXISTING);
    });

    test('a missing or malformed cookie is regenerated before the request', () => {
        const { jar, send, writes } = load('https:', { 'matrix-token': 'not-a-token' });

        assert.equal(writes.length, 1);

        jar.delete('matrix-token');

        const token = send()['matrix-token'];

        assert.match(token, /^[0-9a-f]{48}$/);
        assert.equal(jar.get('matrix-token'), token);
        assert.equal(writes.length, 2);
    });

    test('token is 48 lowercase hex characters (24 random bytes) and differs between browsers', () => {
        const tokens = new Set();

        for (let i = 0; i < 200; i++) {
            const token = load('https:').send()['matrix-token'];

            assert.match(token, /^[0-9a-f]{48}$/);
            tokens.add(token);
        }

        assert.equal(tokens.size, 200);
    });

    test('a cookie with a matching suffix in its name is not mistaken for the token', () => {
        const { send } = load('https:', { 'x-matrix-token': EXISTING });

        assert.notEqual(send()['matrix-token'], EXISTING);
    });

    test('over https the cookie is path=/, samesite=strict and secure', () => {
        const { jar, writes } = load('https:');

        assert.deepEqual(writes, [`matrix-token=${jar.get('matrix-token')}; path=/; samesite=strict; secure`]);
    });

    test('over http the cookie is only path=/ (no secure flag, which browsers would drop)', () => {
        const { jar, writes } = load('http:');

        assert.deepEqual(writes, [`matrix-token=${jar.get('matrix-token')}; path=/`]);
    });
});
