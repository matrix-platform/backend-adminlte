// 以 --import 載入。測試中途呼叫 process.exit(0) 時，node 仍判定該檔通過，剩下的測試都不會執行；改成失敗。
import { after } from 'node:test';

if (process.env.NODE_TEST_CONTEXT) {
    let completed = false;

    after(() => { completed = true; });

    process.on('exit', () => {
        if (!completed) {
            console.error('測試沒有執行完就結束');
            process.exitCode = 1;
        }
    });
}
