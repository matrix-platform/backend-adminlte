# 測試

## 執行

```bash
./test.sh                       # 全部：Unit、Browser，約 2 分鐘
./test.sh --layer Unit          # 只跑一層，約 10 秒，改樣板或加密時用
./test.sh --filter CKEditor     # 只跑名稱符合的測試，可與 --layer 一起用
./test.sh --coverage            # 同時收集 JS 覆蓋率，與下方的基準比對
./test.sh --detailed            # 印出完整輸出
```

需要 Docker，以及旁邊的 `../core`（在別處時以環境變數 `MATRIX_CORE` 指定）。第一次執行會建立測試映像 `matrix-core-test:*` 與 `matrix-adminlte-test:*`，要幾分鐘；`composer.json` 或 `tests/tools/` 有修改時會自動重建。提交前要跑全部。

結果寫在 `TestResults/<時間>/summary.md`，每個工作的完整輸出在同一目錄。結束碼：0 通過；1 測試失敗；2 參數錯誤或環境未就緒。

## 分層

| 層 | 位置 | 內容 | 工具 |
|---|---|---|---|
| Unit | `Unit/*TemplateTest.php` | 樣板輸出的欄位名稱、值、網址、跳脫，以及編譯與沙箱 | PHPUnit，PHP 7.4 與 8.5 |
| Unit | `Unit/CryptoInteropTest.php` | 瀏覽器與 core 的加解密互通 | PHPUnit，PHP 7.4 與 8.5 |
| Unit | `Unit/*.test.mjs` | `matrix-crypto.js`、`matrix-token.js` | `node --test`，不開瀏覽器 |
| Browser | `Browser/*.test.mjs` | `backend-adminlte.js`、`label-editor.js`、登入頁 | `node --test`，真正的 Chromium |

沒有 Http 與 E2E：與 core 的整段流程（登入、權限、存檔後的資料）由引用它的站台（hungtai、ckl）的測試涵蓋。

瀏覽器測試的頁面與回應都由 `Support/render.php` 以真正的樣板產生，搭配真正的 jQuery、AdminLTE 與外掛；樣板和腳本對不起來時會失敗。送出的內容以固定金鑰加密，由 `Support/server.mjs` 解開後斷言。

`Support/` 是共用元件：

| 檔案 | 用途 |
|---|---|
| `Renderer.php`、`TemplateTestCase.php` | 樣板測試的渲染與基底 |
| `scenario.mjs`、`server.mjs`、`chrome.mjs` | 瀏覽器測試的頁面操作、本機伺服器、DevTools 協定 |
| `completion.mjs` | 測試中途結束行程時判定失敗 |
| `coverage.mjs`、`coverage-report.mjs` | JS 覆蓋率 |
| `browser.mjs`、`cli.mjs`、`render.php`、`decrypt.php`、`RequestHandlerStub.php` | 在 Node 載入前端腳本；讓 PHP 與 Node 互相呼叫 |

映像的基礎、對外連線的守門、警告與棄用訊息的處理、結果判定，都使用 core 的 `tests/`。

## 隔離

- 每個工作在自己的容器內執行，程式唯讀掛載，結束後全部刪除，所以可以同時執行多次。每個工作最多 5 分鐘。
- 容器不接網路。瀏覽器另外設定成只能解析 `127.0.0.1`；有連外的請求，該測試就失敗。
- 每個瀏覽器測試有自己的伺服器與 browser context，互不影響。

## 規則

依據 qa-kit 的 `testing/frontend-principles.md` 與 `testing/laravel-principles.md`（草案）中與框架無關的部分。

- 頁面有未處理的例外、`console.error`、`console.warn`，或送出沒有設定回應的請求，該測試就失敗。預期會發生的用 `page.expectError()` 取走。`Browser/guard.test.mjs` 是這些守門的反向測試。
- 不用固定的等待時間，以 `page.wait()`、`page.request()` 等條件成立。
- 資料一律虛構，網域用 `example.test`，IP 用 `192.0.2.0/24`。
- 主程式的 bug 不在測試裡修，記在 [known-issues.md](known-issues.md)，測試標 `BUG: <編號>`。
- 沒有「環境不齊就略過」：需要的工具都在映像裡，缺少時測試失敗。
- `Unit/ConventionCheckTest.php` 檢查測試的位置與檔名、`only`／`todo`、略過與 known-issues 的雙向對照。

## 替身

| 替身 | 理由 |
|---|---|
| 後台伺服器 | 只回應測試指定的內容；core 的行為由 core 的測試負責 |
| Google Maps | 不連外 |
| CKEditor | 不在本套件與 AdminLTE 內，只確認傳給它的設定 |
| 樣板的 `controller` | `Support/Renderer.php`，只有樣板用到的屬性與方法 |

## 覆蓋率

以 V8 的執行次數計算 `www/js` 下四支自家腳本執行到的行，兩層合併；空行、註解與只有括號的行不計。第三方套件不計。Twig 樣板沒有行覆蓋率的工具，不計入。基準只能調高。

覆蓋率基準（行）：94%

重新載入整頁（`location.href`、`location.reload()`）會丟掉前一頁的紀錄，所以 `backend-adminlte.js` 的這幾行有測試，仍會列為未涵蓋。

## 未涵蓋

- 版面與樣式（`www/css`），以及 Chromium 以外的瀏覽器。
- 真正的 CKEditor 與 Google Maps；瀏覽器定位（`navigator.geolocation`）。
- 上傳進度的百分比、燈箱的開啟、浮動捲軸。
- `cfg/` 的按鈕與圖示樣式；`doc/install-backend.sh`。

## 與 qa-kit 不同的地方

本套件是 jQuery 與 Twig 的主題，qa-kit 沒有對應的範本。

| 規範 | 這裡的做法 | 原因 |
|---|---|---|
| Vitest、Playwright | `node --test`，以 DevTools 協定操作瀏覽器 | 本套件沒有 `package.json`，不需要安裝 npm 套件 |
| 瀏覽器執行的元件測試屬 Unit | 另立 Browser 層 | 需要的映像較大、時間較長，改樣板時可以只跑 Unit |
| 相依套件與 lock 檔一致 | 不鎖定，建立映像時安裝可用的最新版 | 本套件的實際版本由站台決定 |
| 執行鎖、`--slot` | 沒有 | 每次執行的容器都是獨立的 |
