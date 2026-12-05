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
