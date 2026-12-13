import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loadBrowser } from './browser.mjs';

function load(protocol) {
    const handlers = [];
    const cookies = [];
    const document = {};

    Object.defineProperty(document, 'cookie', {
        get: () => cookies.map((cookie) => cookie.split(';')[0]).join('; '),
        set: (value) => cookies.push(value),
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

    return { cookies, document, handlers, send };
}

const cookieToken = (cookie) => /^matrix-token=([^;]*)/.exec(cookie)?.[1];

describe('matrix-token.js', () => {
    test('registers exactly one ajaxSend handler on document', () => {
        const { document, handlers } = load('https:');

        assert.equal(handlers.length, 1);
        assert.equal(handlers[0].target, document);
    });

    test('each AJAX request sets a matrix-token header equal to the matrix-token cookie', () => {
        const { cookies, send } = load('https:');

        for (const type of ['POST', 'GET']) {
            const headers = send({ type });

            assert.deepEqual(Object.keys(headers), ['matrix-token']);
            assert.equal(cookieToken(cookies.at(-1)), headers['matrix-token']);
        }
    });

    test('token is 48 lowercase hex characters (24 random bytes) and changes on every request', () => {
        const { send } = load('https:');
        const tokens = new Set();

        for (let i = 0; i < 200; i++) {
            const token = send()['matrix-token'];

            assert.match(token, /^[0-9a-f]{48}$/);
            tokens.add(token);
        }

        assert.equal(tokens.size, 200);
    });

    test('over https the cookie is path=/, samesite=strict and secure', () => {
        const { cookies, send } = load('https:');
        const token = send()['matrix-token'];

        assert.equal(cookies.at(-1), `matrix-token=${token}; path=/; samesite=strict; secure`);
    });

    test('over http the cookie is only path=/ (no secure flag, which browsers would drop)', () => {
        const { cookies, send } = load('http:');
        const token = send()['matrix-token'];

        assert.equal(cookies.at(-1), `matrix-token=${token}; path=/`);
    });

    test('no cookie is written until a request is sent', () => {
        const { cookies } = load('https:');

        assert.deepEqual(cookies, []);
    });
});
