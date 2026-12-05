# ECO-2 物件登錄與覆蓋率檢查 — 證據報告（2026-12-05）

## 觸發與對應

- Owner：「開始 ECO-2」（RES-046 §11）。
- 對應：RES-046 §3 的共同病因是網站與 AI 各寫一套 loader，網站長了 AI 跟不上。§6 物件登錄規格 v0 的第一步，就是讓「模組要登記才算完工」變成可以自動檢查的規則。

## 改了什麼

| 檔案 | 內容 |
|---|---|
| `src/lib/ai/object-registry/index.ts`（新） | `OBJECT_REGISTRY`：7 種物件型別的 storeKey、模組、資料等級、`sharedOk`、`toCorpus`。`corpusObjectsFromStore()`。`STORE_COVERAGE`：store 44 格分成 object／toolset／attached／excluded／not_yet，每格附理由或說明 |
| `src/lib/ai/journal-ai/corpus-loader.ts` | 物件段落改呼叫 `corpusObjectsFromStore(store, { companyOnly })`，拿掉寫死的七段迴圈與 `docObjectText` |
| `scripts/check-object-coverage.mts`（新） | C1～C5 檢查，並印出覆蓋率表 |
| `package.json` | 新增 `ops:object-coverage:check`，並加進 `ops:check` |
| AGENTS.md §9 | 新規則：store 欄位沒分類，模組就不算完工 |

沒有改的：工具定義、`OBJECT_TYPES`（search_objects 的 enum）、系統提示。所以快取前綴不變，舊對話照樣接得上。也沒有 schema 變更和 UI 變更。

## 覆蓋率（store 44 格）

物件 7、工具組 8、附在物件上 1、刻意不給 7、還沒接 21。

還沒接的 21 格：
- 日誌：行留言、日誌留言、今日議題
- 專案：目標、里程碑底下的目標、資料夾
- 營運日曆：三格
- 承諾：三格
- 金流：合約、期款、發票
- 容量：週配置
- 其他：文件庫內文、?@ 請求、專案聊天兩格、證據庫

這 21 格就是之後補 AI 能力的待辦清單。

## 驗證

- `pnpm exec tsc --noEmit`：exit 0
- `tsx scripts/check-object-coverage.mts`：9/9 PASS
- 突變測試：在 store 加一個 `brandNewModule` 欄位，C1 回 FAIL 並指出缺哪一格（改動已還原）
- `tsx scripts/check-journal-ai.mts`：90/90
- `tsx scripts/check-private-doc-objects.mts`：26/26
- `tsx scripts/check-store-scope.mts`：17/17

## NANDA／AgentFacts-lite

- 公司 AI 的能力沒有變，manifest 的 `skills[]` 也不變。
- 這次的產出是登錄契約：`OBJECT_REGISTRY`＋`STORE_COVERAGE`。之後 ECO-3 抽套件時，它就是 `object-registry` 套件的第一個實作。
- `externalRegisterable: false` 維持不變。

## 不採用的做法

- **從登錄表產生 `OBJECT_TYPES`**：會讓 corpus.ts 和 registry 互相引用；而且 enum 是工具定義的一部分，應該固定。改由檢查 C4 確保兩邊順序一致。
- **連資料庫列出 store 欄位**：檢查就不能在 `ops:check` 裡靜態跑。改成從原始碼解析，讀到少於 30 格就當解析失敗。
- **這次就加深連結和自動產生工具**：會動到工具定義和快取前綴，留給 ECO-3。

## 風險與下一步

- 解析依賴 `const store: OperatingStore = {` 這一行和四格縮排。若有人重構 store 的寫法，檢查會大聲失敗（少於 30 格），不會默默通過。
- 下一步：ECO-3 抽套件。或者先從「還沒接」裡挑高價值的格子補上，例如營運日曆、文件庫內文、?@ 請求。專案聊天要先定 LINE 客戶訊息的邊界。

## 第二輪（ECO-2b）：補上還沒接的格子

Owner 說「先補還沒接的」。以下分成這一輪接上的，和這一輪先不接的。

**接上的**：
- 活動（`occasions`）→ 物件 `occasion`，引用開 `formOccasion`
- 節律（`rhythms`）→ 物件 `rhythm`，引用開 `formRhythm`
- 文件庫（`files`）→ 物件 `library_file`，引用開文件庫抽屜（會自動切換到該檔案所在的空間）
- 里程碑目標（`objectives`）→ 併進 `project.get` 的里程碑

**先不接，以及原因**：
- 承諾（`docs`／`commitments`）、議題串（`threads`）：工作台沒有可開啟的抽屜。接了之後引用會點不開，要先補畫面。
- ?@ 請求（`requests`）：store 用 `{ workspaceId }` 全部讀出來，沒有依席位區分。給 AI 之前要先確認 UI 上誰看得到哪些請求。
- 專案聊天（`chatChannels`／`chatMessages`）：裡面有 LINE 客戶訊息的鏡像，要先定邊界。
- 合約、期款、發票：屬於金流高風險，目前只經封帳快照間接讀到。
- 節律場次（`sessions`）：沒有 id，之後併進節律的全文。
- 公司目標、資料夾、週配置、證據庫、日誌留言、今日議題：價值較低，留到下一輪。

**設計選擇**：新型別不加進 `search_objects` 的 enum。TL1 用雜湊釘住了工具定義，改 enum 會讓快取失效。實際影響是模型不能「只搜活動」，但不指定型別時找得到，搜尋結果也會標「活動」「節律」「文件庫」。等下次刻意升級工具定義時，再一併加進 enum。

**驗證**：
- `tsc` 通過。
- object-coverage 15/15（新增 C6：三種型別的全文、文件庫只取最新版本、共享對話不帶私人文件、目標掛到里程碑）。
- journal-ai 90/90（含 TL1 工具定義雜湊不變）。
- private-doc-objects 31/31。
- store-scope 17/17。
- operating-runtime 雙模式全分頁可渲染。

**沒有驗證到的**：還沒在登入後的正式站實際問 AI、點新型別的引用膠囊。

## 第三輪（ECO-2c）：承諾、承諾文件、議題串

Owner 說「先補承諾抽屜」。

**先查了現況**：
- 承諾頁已經存在：`VIEWS.commit`，在專案底下有「內部承諾」「外部承諾」兩頁，左邊是文件、中間是條文、右邊是履行證據。
- 議題串頁也已經存在：專案 · 對話 · 議題串。
- 訊號裡的「承諾落後」「Thread 有結論未回寫」，原本就是開這兩頁並選到那一筆。

上一輪我寫「工作台沒有可開啟的抽屜」，這說法不準確：沒有抽屜，但有可以開啟的頁面。

**決定**：不另做抽屜，引用直接開原頁並選到那一筆。另做抽屜會和原頁重複，也不符合 2026-12-05「工作台不要多餘的面」的方向。

**改了什麼**：
- object-registry：加入 `commitment`、`commit_doc`、`thread` 三種型別（只進語料）。
- obj-names.source.js：三種型別的膠囊、彈窗與開啟。
- 新檢查 `scripts/check-ai-object-refs.mts`，已加進 `ops:check`。

**驗證**：
- tsc 通過。
- object-coverage 19/19。
- ai-object-refs 26/26：JSDOM 掛上 showcase 工作台，對承諾、承諾文件、議題串、活動、節律五種型別逐一點膠囊、看彈窗、按開啟，確認選到的那一列；過程中沒有 runtime 錯誤。
- journal-ai 90/90。
- operating-runtime 通過。

**沒有驗證到的**：還沒在登入後的正式站實際讓 AI 引用承諾。

## 第四輪（ECO-2d）：?@ 請求的可見度

**查到的現況**（replies.source.js）：
- 收件匣、訊號頁、通知匣只列 `rqInvolves`，也就是自己發出或收到的請求。
- `ebHtml` 在公司日誌（`space==='team'`）那一行，對任何檢視者顯示標籤和決策紀錄；有回覆時連對話串都展開。
- 私人日誌第三人看不到，所以私人日誌裡的請求，第三人在畫面上也看不到。
- 但 `loadOperatingStore` 用 `{ workspaceId }` 讀出全部請求，送進每個席位的瀏覽器。

**Owner 決定**：與畫面一致。

**實作**：
- `classifyRequestScope`：那一行在公司日誌或公司可見物件的區塊裡，就是 `company`；其他是 `personal`。
- `hideOthersPersonalRequests`：檢視者只留 `company`，加上自己是當事人的那些；負責人也不例外。
- `companyCommonStore`：共享對話只留 `company`。
- 寫回走 `mergeRequestPayload` 的白名單，`scope` 欄位不會寫進資料庫。

**驗證**：
- `scripts/check-request-scope.mts` 15/15。
- `scripts/verify-request-scope.mts`：拋棄式 Postgres、三人，9/9。
- 既有 `verify-private-doc-objects` 24/24。
- ai-object-refs 31/31。

**限制**：
- `ACTOR_IDS` 只有 yz、lily，共用帳號算 yz。所以第三人是用沒有席位的 profile 代表「之後加入的席位」。今天兩人之間沒有差別，實際生效的是共享對話。
- 分享前清單只對公司日誌找那一行。寫在公司物件裡的請求，也會被列成「不在公司日誌上」，屬於寧可多提醒一筆的保守做法。
- 沒有在正式站登入後實測。
