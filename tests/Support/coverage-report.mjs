// 用法：node coverage-report.mjs <TEST_JS_COVERAGE 目錄> <輸出檔>
// 與 tests/README.md 的「覆蓋率基準（行）：N%」比對，低於基準時結束碼為 1。
import fs from 'node:fs';
import path from 'node:path';
import { SCRIPTS, executable, scripts } from './coverage.mjs';

const [folder, output] = process.argv.slice(2);
const hits = Object.fromEntries(SCRIPTS.map((name) => [name, new Set()]));

for (const file of fs.readdirSync(folder)) {
    for (const [name, lines] of Object.entries(JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8')))) {
        lines.forEach((line) => hits[name].add(line));
    }
}

let covered = 0;
let total = 0;
let table = '';

for (const name of SCRIPTS) {
    const lines = executable(fs.readFileSync(path.join(scripts, name), 'utf8')).map(({ line }) => line);
    const missed = lines.filter((line) => !hits[name].has(line));

    covered += lines.length - missed.length;
    total += lines.length;
    table += `| ${name} | ${lines.length - missed.length} / ${lines.length} | ${missed.join(' ')} |\n`;
}

const percent = Math.floor(covered / total * 1000) / 10;
const title = `覆蓋率（行）：${percent}%（${covered} / ${total}）`;
const baseline = fs.readFileSync(path.resolve(import.meta.dirname, '../README.md'), 'utf8').match(/^覆蓋率基準（行）：([\d.]+)%/m);

fs.writeFileSync(output, `${title}\n\n| 檔案 | 涵蓋 | 未涵蓋的行 |\n|---|---|---|\n${table}`);
console.log(title);

if (!baseline) {
    console.log('tests/README.md 沒有「覆蓋率基準（行）：N%」');
    process.exitCode = 1;
} else if (percent < Number(baseline[1])) {
    console.log(`低於基準 ${baseline[1]}%`);
    process.exitCode = 1;
}
