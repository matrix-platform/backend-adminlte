import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

function run(source) {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'adminlte-completion-'));
    const file = path.join(folder, 'sample.test.mjs');
    const { NODE_TEST_CONTEXT, ...env } = process.env;

    fs.writeFileSync(file, `import { test } from 'node:test';\n${source}`);

    try {
        return spawnSync('node', [`--import=${path.resolve(import.meta.dirname, '../Support/completion.mjs')}`, '--test', file], { env }).status;
    } finally {
        fs.rmSync(folder, { recursive: true });
    }
}

test('守門：測試中途結束行程，即使結束碼是 0 也算失敗', () => {
    assert.equal(run("test('a', () => { process.exit(0); });\ntest('b', () => {});\n"), 1);
});

test('守門：全部執行完的測試不受影響', () => {
    assert.equal(run("test('a', () => {});\ntest('b', async () => {});\n"), 0);
});
