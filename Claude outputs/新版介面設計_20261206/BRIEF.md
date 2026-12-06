# 新版介面設計簡報（逐模組、逐子分頁）

你是負責一個模組的設計子 agent。全部輸出用繁體中文（程式識別字維持原文）。成果會被主 agent 編進給 Owner 的 docx（第 7 章「新版介面：逐模組、逐子分頁」），Owner 會用介面編號跟我們討論，所以**不能漏掉任何介面**。

## 0. 位置與工具

- 工作資料夾：`/private/tmp/claude-501/-Users-pzps0964713-Documents-github-self-stucture-v1/50610380-7763-4877-b7af-6a73f202bca0/scratchpad/redesign/`（以下稱 `R/`）
  - `R/cur/`：現行截圖、`R/new/`：新版設計圖、`R/content/<你的模組代號>.json`：文字內容、`R/work/<你的模組代號>/`：你的腳本。
- **現行系統**（本機示範資料，負責人視角）：`http://127.0.0.1:3013/company/operating`，已經在跑，不要停它、不要另外起伺服器。截圖用 `R/kit/capture_lib.cjs`（看檔頭用法；`node` 直接跑）。所有截圖 1440×900。
- **新版設計圖**：用 `R/kit/ui_kit.py`（看檔頭用法與每個元件的 docstring；`R/sample/sample.py` 是範例，`R/sample/sample.png` 是它的輸出）。Python 用 `/private/tmp/claude-501/-Users-pzps0964713-Documents-github-self-stucture-v1/0692548b-2fe3-4dea-97fd-7c48a25a2be6/scratchpad/venv/bin/python`。需要新元件就寫在你自己的腳本裡，**不要改 ui_kit.py**（其他模組同時在用）。
- 現行程式碼（只讀）：`/Users/pzps0964713/Documents/github/self-stucture-v1-decisions/`（main 最新）。v5 工作台在 `src/components/yuanzhan/v5/`（`runtime.js` 是產生出來的；各 `*.source.js` 是團隊檔、後載入覆寫）。
- 參考：原型遷移問題清單 `/Users/pzps0964713/Documents/github/self-stucture-v1/Claude outputs/原型遷移問題清單_20261205.md`（問題編號如 JRN-01、OP-05…）、RES-048（`docs/07_research-and-design/RES-048_confirmed-documents-and-status-interviews-research.md`：確認層、確認文件、每週實況訪談）。
- 不要改 repo、不要 commit、不要連資料庫、不要上網爬商業網站。設計參考只能用開源或公開設計系統（Material 3、Primer、Carbon、Radix、Apple HIG）的概念。

## 1. 黃金原則與設計原則（每個介面都要標它用了哪幾條）

Owner 原話：「並不是資訊越少就叫做越簡約，而是資訊符合工作中解決問題所需要的視窗大小在一介面才是黃金原則，然後一些細項作為輔助也很好在鄰近區域展開調閱或是善用 hover 和 pop up」。

| 代號 | 原則 |
|---|---|
| DP1 | **視窗即工作**：一個畫面剛好放得下解決這件事需要的資訊——不多也不少 |
| DP2 | **表格為主幹**：要比較、篩選、批次處理的東西用表格，欄位有型別，像試算表一樣操作 |
| DP3 | **鄰近展開**：細節在旁邊展開（列內展開、右側檢查器），不換頁、不開大視窗 |
| DP4 | **Hover 與 Popover**：次要資訊懸停即現、狀態與選項用小浮層，不佔版面 |
| DP5 | **一個主要動作**：每個視窗只有一個主按鈕，其他是次要 |
| DP6 | **就地修改**：狀態、勾選、備註、日期在列上直接改 |
| DP7 | **來源可見**：數字與備註標出是人或 AI、已確認或試算（RES-048） |
| DP8 | **位置一致**：左＝在哪（樹）、上＝怎麼看（視圖列＋篩選）、右＝發生什麼（檢查器／情境／AI） |
| DP9 | **連續不中斷**：批次處理、J／K、處理完自動下一筆、連拍不中斷 |
| DP10 | **權限即畫面**：只顯示這個人能用的（負責人 `yz`／成員 `lily`；伺服器規則見 SSOT-10、13、14） |

外觀：柔光佈景（ui_kit 已內建）；圖示只用 ui_kit 的 `icon()`（lucide 風格），不用 emoji；除表格外不用框線、不巢狀卡片。

## 2. 你要做的事

1. **盤點**你模組現行的**每一個介面**：每個分頁、子分頁、面、子視圖、抽屜／檢查器、表單、空狀態、成員視角有差異的畫面、手機特有的畫面。從程式碼（`WB` 的 tabs、各 source.js 的 view 函式）＋實際點開兩邊確認。列進 `coverage`，一個都不能少。
2. **編號**：你的模組代號開頭，兩位數流水號（例：`O-01`）。一個新版介面一個編號；現行多個分頁合併成一個新介面時，`coverage` 要寫清楚每個舊分頁去了哪個編號。新版新增、現行沒有的介面也要編號（現行圖用最接近的現行畫面，並在 `cur_note` 說明「現行沒有，最接近的是…」）。
3. **截圖**：每個編號截一張現行圖 `R/cur/<ID>.png`（必要時一個編號可以有 `<ID>-b.png` 第二張，例如抽屜打開後）。
4. **三提案**：每個編號都寫 A／B／C 三種做法（怎麼做、優點、缺點），選一個（可混合），寫為什麼、否決了什麼。三個提案要真的不同（例如：表格／看板／時間軸；列內展開／右側檢查器／浮層），不要湊數。
5. **新版設計圖**：每個編號畫一張 `R/new/<ID>.png`（用 ui_kit，1440×900）。需要說明互動（hover、popover、列內展開、手機連拍）時可以多畫 `R/new/<ID>-b.png`。圖上用 `marker()` 標 ①②③，文字說明對應。資料用網站示範資料的形狀（專案：柏翰 · Google Workspace 導入、AI landoffice SSOT、AI BA SSOT、會計 SSOT；人：戴宇星 `yz`、Lily `lily`），不要放真實客戶的私人資料。
6. **每張圖都自己打開看一次**（Read 圖檔），確認字沒有重疊、沒有被截斷到看不懂、版面符合 DP1～DP10。看不清楚就改。
7. **寫內容 JSON** `R/content/<代號>.json`（必須是合法 JSON）：

```json
{
  "module": "營運", "prefix": "O",
  "module_intro": "新版這個模組的整體結構（左樹有什麼、上方視圖、右側放什麼），150 字內",
  "owner_requirements": [ { "req": "Owner 要求的摘要", "answer": "新版怎麼做到", "ids": ["O-01"] } ],
  "interfaces": [ {
    "id": "O-01", "name": "總表", "old_location": "營運 › 清單（＋今天）", "new_location": "營運 › 總表",
    "cur_imgs": ["cur/O-01.png"], "cur_note": "",
    "new_imgs": [ { "file": "new/O-01.png", "caption": "一句話說明這張圖" } ],
    "job": "誰、在什麼時候、為了什麼用這個介面",
    "current": "現行怎麼做、有什麼問題（附問題清單編號）",
    "proposals": [ { "key": "A", "name": "", "how": "", "pros": "", "cons": "" }, { "key": "B", ... }, { "key": "C", ... } ],
    "chosen": "B", "why": "為什麼選它、為什麼不選另外兩個",
    "design": "新版介面說明；對應圖上的 ①②③",
    "principles": ["DP1", "DP2"],
    "functions_kept": [ { "feature": "現行功能", "new_place": "新版在哪", "status": "保留｜改位置｜合併｜新增｜移除（附理由）" } ],
    "ux": "比現行好在哪（具體：少幾步、少換幾次頁、哪個動作變成就地完成）",
    "glance": "打開第一眼就回答了什麼問題",
    "details": "細節怎麼鄰近展開（hover／popover／列內展開／檢查器各放什麼）"
  } ],
  "coverage": [ { "old": "現行的每個分頁／子視圖／抽屜／表單", "id": "O-03", "how": "保留｜合併進｜移到" } ]
}
```

`functions_kept` 要真的逐項對照現行功能（從程式碼盤點，不只看畫面），有移除的要寫理由；這是 Owner 問「具體有沒有保留完整的功能」的答案。

## 3. 完成條件

- `coverage` 涵蓋你模組現行每一個介面；每個編號都有現行圖、新版圖、三提案、選擇、說明。
- 回報 150 字內：編號範圍與數量、最重要的三個設計決定、你不確定或需要 Owner 決定的地方。
