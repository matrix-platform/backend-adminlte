# 測試

## 執行

```bash
bash tests/run.sh                              # 全部
bash tests/run.sh js                           # 加密與 token 腳本（Node，不開瀏覽器）
bash tests/run.sh php                          # Twig 樣板與加密互通
bash tests/run.sh php --filter ListTemplate    # 參數直接傳給 PHPUnit
bash tests/run.sh browser                      # 後台腳本在真正的瀏覽器執行
bash tests/run.sh browser form                 # 只跑檔名含 form 的瀏覽器測試
```

需要：

- PHP 7.4 或 8.x，以及旁邊的 `core`（先跑一次 core 的 `tests/run.sh`，會安裝 PHPUnit 與相依套件）。
- Node 22 以上。沒有 `package.json`，不需要安裝 npm 套件。
- 瀏覽器測試另需 Chrome 與 AdminLTE。找不到時會直接失敗，不會略過。

路徑與預設不同時寫在 `tests/local.env`（不進版控）：

| 變數 | 預設 |
|---|---|
| `MATRIX_CORE` | `../core` |
| `CHROME` | Playwright 快取中最新的 headless shell，其次是系統的 Chrome |
| `ADMINLTE_VENDOR` | `vendor/almasaeed2010/adminlte`，其次是 `../ckl/vendor/almasaeed2010/adminlte` |

## 內容

| 位置 | 測什麼 |
|---|---|
| `js/` | `matrix-crypto.js`、`matrix-token.js` |
| `php/*TemplateTest.php` | 樣板輸出的欄位名稱、值、網址、跳脫，以及編譯與沙箱 |
| `php/CryptoInteropTest.php` | 瀏覽器與 core 的加解密互通 |
| `browser/` | `backend-adminlte.js`、`label-editor.js`、登入頁 |

瀏覽器測試的頁面與回應都由 `php/support/render.php` 以真正的樣板產生，搭配真正的 jQuery、AdminLTE 與外掛；樣板和腳本對不起來時會失敗。送出的內容以固定金鑰加密，由 `browser/support/server.mjs` 解開後斷言。

## 規則

依據 qa-kit 的 `testing/principles.md` 與 `testing/frontend-principles.md`（草案）中與框架無關的部分。

- 不連外部網路。瀏覽器只能連到測試自己的本機伺服器，其他網域無法解析；有連外的請求，該測試就失敗。
- 頁面有未處理的例外、`console.error`、`console.warn`，或送出沒有設定回應的請求，該測試就失敗。預期會發生的用 `page.expectError()` 取走。`browser/guard.test.mjs` 是這些守門的反向測試。
- 每個瀏覽器測試有自己的伺服器與 browser context，互不影響。
- 不用固定的等待時間，以 `page.wait()`、`page.request()` 等條件成立。
- 資料一律虛構，網域用 `example.test`，IP 用 `192.0.2.0/24`。
- 主程式的 bug 記在 [known-issues.md](known-issues.md)，測試標 `BUG: <編號>`。
- `php/ConventionCheckTest.php` 檢查測試的位置與檔名、`only`／`todo`、Skip 與 known-issues 的雙向對照。

## 替身

| 替身 | 理由 |
|---|---|
| 後台伺服器 | 只回應測試指定的內容；core 的行為由 core 的測試負責 |
| Google Maps | 不連外 |
| CKEditor | 不在本套件與 AdminLTE 內，只確認傳給它的設定 |
| 樣板的 `controller` | `php/support/Renderer.php`，只有樣板用到的屬性與方法 |

## 偏離基準

本套件是 jQuery 與 Twig 的主題，qa-kit 沒有對應的範本。

| 項目 | 現況 |
|---|---|
| 測試工具 | 沿用既有的 `node --test` 與 PHPUnit，不用 Vitest。瀏覽器以 DevTools 協定操作，不需要 npm 套件 |
| 執行入口 | 沿用 `tests/run.sh`，沒有報告檔與 `summary.md`，以結束碼判定 |
| 覆蓋率 | 沒有收集，沒有基準 |

## 沒涵蓋的部分

- 版面與樣式（`www/css`），以及 Chrome 以外的瀏覽器。
- 真正的 CKEditor 與 Google Maps；瀏覽器定位（`navigator.geolocation`）。
- 上傳進度的百分比、燈箱的開啟、浮動捲軸。
- `cfg/` 的按鈕與圖示樣式；`doc/install-backend.sh`。
- 與 core 的整段流程（登入、權限、存檔後的資料）。
