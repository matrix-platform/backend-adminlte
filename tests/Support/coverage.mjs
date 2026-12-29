import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { Session } from 'node:inspector';
import path from 'node:path';

/** 有 TEST_JS_COVERAGE 時，把執行到的行寫進該目錄，由 coverage-report.mjs 合併。 */
const folder = process.env.TEST_JS_COVERAGE;

export const enabled = Boolean(folder);

/** 計入的腳本，其餘是第三方套件。 */
export const SCRIPTS = ['backend-adminlte.js', 'label-editor.js', 'matrix-crypto.js', 'matrix-token.js'];

export const scripts = path.resolve(import.meta.dirname, '../../www/js');

/** 空行、註解與只有括號的行不計。 */
export function executable(source) {
    let offset = 0;

    return source.split('\n').flatMap((text, index) => {
        const start = offset + text.length - text.trimStart().length;

        offset += text.length + 1;

        return /^\s*(\/\/.*|\/?\*.*|[{}()[\];,]*)$/.test(text) ? [] : [{ line: index + 1, start }];
    });
}

/** V8 的區段由外而內排列，內層的次數蓋過外層。以每行第一個字元的次數判斷有沒有執行。 */
export function hits(source, functions) {
    const counts = new Uint32Array(source.length);

    for (const { ranges } of functions) {
        for (const { count, endOffset, startOffset } of ranges) {
            counts.fill(count, startOffset, endOffset);
        }
    }

    return executable(source).filter(({ start }) => counts[start] > 0).map(({ line }) => line);
}

/** result 是 Profiler.takePreciseCoverage 的結果。 */
export function record(result) {
    const lines = {};

    for (const { functions, url } of result) {
        const name = url.match(/\/js\/([\w-]+\.js)(\?|$)/)?.[1];

        if (SCRIPTS.includes(name)) {
            const source = fs.readFileSync(path.join(scripts, name), 'utf8');

            lines[name] = [...new Set([...(lines[name] ?? []), ...hits(source, functions)])];
        }
    }

    fs.writeFileSync(path.join(folder, `${randomBytes(12).toString('hex')}.json`), JSON.stringify(lines));
}

/** 收集在這個 Node 行程內執行的腳本。 */
export function collect() {
    const session = new Session();

    session.connect();
    session.post('Profiler.enable');
    session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: true });

    process.on('exit', () => {
        session.post('Profiler.takePreciseCoverage', (error, { result }) => { record(result); });
    });
}
