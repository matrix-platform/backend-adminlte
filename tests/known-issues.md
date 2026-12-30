# 已知問題

主程式的 bug 不在測試裡修。測試斷言正確行為，並標上 `BUG: <編號> …` 略過（PHP 為第一行 `markTestSkipped`，瀏覽器測試為 `scenario.skip`）；修好後拿掉略過就是回歸測試，並把該列移到「已修正」。

## 未修正

（無）

## 已修正

| 編號 | 嚴重度 | 問題 | 修法 | 回歸測試 |
|---|---|---|---|---|
| T-1 | 嚴重 | 查詢視窗的 `next-path` 由瀏覽器送來，core 的 `search.php` 原樣放進 `action.path`，清單再以沒有沙箱的 `template_from_string` 執行。能使用任一查詢視窗的登入者可執行系統指令 | picker 的 `path` 改在沙箱內執行，且只提供清單上完整顯示的欄位與 `id`；core 補上 `use` 的執行期檢查 | `ListTemplateTest::testNextPathCannotRunArbitraryTwig`、`testNextPathOnlySeesDisplayedColumns` |
| T-2 | 高 | 清單的選項標題以 `raw` 輸出。關聯資料的名稱（例如會員姓名）可夾帶 HTML，在其他管理者的畫面執行 | 標題先跳脫，`separator` 維持可用 HTML | `ComponentTemplateTest::testOptionTitlesAreEscapedInReadonlyComponents` |
| T-3 | 高 | core 的 `url` 驗證器接受 `javascript://`，樣板直接輸出成連結或 iframe | core 的驗證器拒絕 `javascript`、`data`、`vbscript`；樣板遇到這些網址只顯示文字 | `ComponentTemplateTest::testReadonlyUrlDoesNotLinkToScripts`、`testEmbeddedUrlDoesNotLoadScripts`、core 的 `ValidatorTest` |
| T-4 | 中 | `<script>` 內以 HTML 跳脫輸出網址，`&` 變成 `&amp;`。登入後回到原頁面、查詢視窗的 `next-path` 都會遺失第二個以後的參數 | 改以 `json_encode` 輸出 | `PageTemplateTest::testLoginKeepsEveryParameterOfTheRequestedPage`、`testSearchModalKeepsNextPathParameters` |
| T-5 | 中 | 標籤編輯開啟期間換頁，關閉時新載入的標籤全部被清空，要重新整理才恢復 | 只還原被標籤編輯處理過的元素 | `navigation.test.mjs`「標籤編輯：開啟期間換頁…」 |
| T-6 | 中 | 檔案過大的提示把檔名當成 HTML，選到檔名含標籤的檔案會執行其中的程式 | 檔名先跳脫，三處共用 `oversized` | `form.test.mjs`「檔案：過大提示…」 |
| T-7 | 低 | 核取方塊群組與排序選項不理會 `disabled`，唯讀欄位看起來可以修改 | 核取方塊加上 `disabled`；排序選項停用時只顯示已選項目 | `ComponentTemplateTest::testDisabledCheckboxGroupCannotBeChanged`、`testDisabledSortableOptionsCannotBeChanged`、`form.test.mjs`「停用的排序選項…」 |
| T-8 | 低 | 清單的多圖欄位只顯示第一張：判斷用了不存在的變數 `multiple`，應為 `column.multiple` | 改用 `column.multiple` | `ComponentTemplateTest::testReadonlyMultipleImagesAreAllListed` |
| T-9 | 中 | 沒有值的單選欄位會預先選取鍵為 0 的選項（`0 == null`），直接儲存就寫入 0 | 鍵轉成字串再比較 | `ComponentTemplateTest::testRadioWithoutValueChecksNothing` |
| T-10 | 中 | 清單網址沒有參數時，帶 `parameters` 又不是 `least`、`upload` 的自訂控制項讓整頁出錯（`merge(null)`） | 兩邊都允許沒有值 | `ListTemplateTest::testControlParametersWorkWithoutBackward` |
| T-11 | 低 | `timestamp` 誤拼為 `timestame`，時間區間篩選在小螢幕不會換行 | 修正拼字 | `ListTemplateTest::testTimestampRangeStacksOnSmallScreens` |
| T-12 | 低 | 標籤內容含 `]]>` 時回應不是合法的 XML，已存檔但畫面沒有反應 | `response.twig` 的三個區段都拆開 `]]>`，不限標籤 | `PageTemplateTest::testUpdatedLabelMayContainACdataTerminator` |
| T-13 | 低 | 換頁時以加號編碼的空白變成 `%2B`（伺服器的 `build()` 以加號編碼空白） | 解碼前先把加號換成空白 | `navigation.test.mjs`「分頁選單：以加號編碼…」 |
| T-14 | 低 | 檔名只處理雙引號。含 `&copy` 之類的檔名會送出不同的名稱，含雙引號的檔名顯示成 `&quot;` | 檔名以 `_.escape` 跳脫 | `form.test.mjs`「檔案：檔名的 & 與雙引號…」 |
| T-15 | 低 | 標籤欄位只有一個純數字選項時，jQuery 把 `data-options` 轉成數字，`split` 丟例外，後面的欄位都不會初始化 | 直接讀取屬性，不經 jQuery 轉型 | `form.test.mjs`「標籤欄位：只有一個純數字選項」 |
| T-16 | 低 | `backend.folder` 含連字號時，CKEditor 欄位的 `baseHref` 比對失敗而丟例外，後面的欄位都不會初始化 | 改以 `new URL("..", …)` 取上層網址 | `form.test.mjs`「CKEditor：後台資料夾名稱含連字號」 |
| T-17 | 中 | 登入時取不到公鑰或加密失敗，沒有處理錯誤，畫面永遠停在讀取中 | 失敗時顯示錯誤並關閉遮罩 | `login.test.mjs`「登入：取不到公鑰…」 |
| T-18 | 中 | `data-format="color"` 被 colorpicker 當成格式設定，開啟表單就把 `#ff0000` 改寫成 `rgb(255, 0, 0)`，沒有修改也會存成不同的值 | 沒有修改時維持原值；修改後送出色碼，含透明度時送出 `rgba()` | `form.test.mjs` 的「色彩：…」各項 |
| T-19 | 低 | `destroy` 以 `div[data-format=tag]` 找標籤欄位，實際是 `textarea`，Tagify 不會被釋放 | 選擇器改為 `textarea` | `form.test.mjs`「標籤欄位：換頁時釋放」 |
| T-20 | 低 | Twig 3.28.0 之前的版本會把檔名跳脫兩次，`&` 顯示成 `&amp;`。core 允許 3.11.3 以上，PHP 7.4 只能裝舊版 | 檔名樣板執行時不跳脫，輸出時才跳脫一次 | `ComponentTemplateTest::testFileNameIsEscapedOnlyOnce`（只有在 Twig 3.28.0 之前的版本才抓得到） |
| T-21 | 低 | 停用的多檔欄位仍可拖曳排序，送出的順序會改變 | 停用時不建立 Sortable | `form.test.mjs`「停用的多檔欄位…」 |
| T-22 | 低 | 表單初始化中斷後（例如 Google Maps 沒有載入）換頁，遮罩一直蓋著 | 沒有載入時略過地圖；`destroy` 只處理已初始化的欄位 | `form.test.mjs`「換頁：欄位沒有初始化…」、「地圖：Google Maps 沒有載入…」 |
| T-23 | 低 | 內容含 XML 不允許的控制字元時，回應無法解析，畫面沒有反應 | `response.twig` 移除這些字元 | `PageTemplateTest::testControlCharactersKeepTheResponseValid` |
| T-24 | 低 | 路徑樣板帶入含 `&` 的資料時跳脫兩次 | 執行時不跳脫，輸出時才跳脫一次 | `ListTemplateTest::testPathDataIsEscapedOnlyOnce` |
| T-25 | 低 | 網址含不合法的 `%` 時，換頁沒有反應 | 無法解碼時保留原文 | `navigation.test.mjs`「分頁選單：網址含不合法的百分號…」 |
| T-26 | 低 | 匯入選到過大的檔案後，再選同一個檔案沒有反應 | 選檔後一律清空欄位 | `form.test.mjs`「匯入按鈕：超過上限…」 |
| T-27 | 低 | 後台網址含語系（`/en/backend/`）時，CKEditor 的樣式檔 404 | `baseHref` 改用網站的根目錄，由腳本的網址取得 | `form.test.mjs`「CKEditor：網址含語系…」 |
| T-28 | 高 | 管理者點別人給的連結，後台首次載入時直接執行網址指向的動作 | 首次開啟網址的請求帶 `Matrix-Entry`，由 core 決定照常開啟、先詢問（`entry-confirmation.twig`）或不執行；拒絕與取消後網址與歷史都回到首頁；伺服器以 `location` 指示的換頁不加標記 | `navigation.test.mjs`「由網址開啟：…」各項 |
| T-29 | 中 | 子清單的標題放在 JS 的反引號字串內，標籤內容含 `${…}` 時會被當成程式執行 | 改以 `json_encode` 輸出 | `ListTemplateTest::testSublistTitleCannotRunScripts` |
