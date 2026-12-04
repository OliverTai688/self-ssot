# Agent Loop Evidence Report

## Task

FIN-11 月結助理。Owner 2026-12-05 的要求：「我希望是 AI 問我問題我回答，並給必要上傳的項目後，剩下就都幫我完成。」

## Scope

- **新增**
  - `src/lib/finance/close-assistant.ts`：純函式，包含資料格式、`sanitizeState`、`validateReply`、規則版 `mockReply`、模型的工具定義與系統提示。
  - `src/lib/services/finance-close-ai.service.ts`：只有負責人能用；檢查預算；寫對話紀錄；呼叫 Claude 並強制用工具回覆；驗證回覆。
  - `/api/company/operating/ai/close` 路由。
  - `finance-close-ai.source.js`：月結頁的助理面板，負責盤點、上傳與匯入、清單，以及「確認並完成」。
  - `scripts/check-close-assistant.mts`（28 項），加進 `ops:check`。
- **修改**
  - `operating-ai.service.ts`：匯出 `assertAiBudget`。
  - `cashflow-faces.source.js`：月結頁最上方放助理面板；鎖帳時保留所有已寫的異常說明。
  - generator 的 extension 清單、`runtime.js`。
  - RES-044 §18、PBK-003、PLN-060。
- 沒有 migration。

## NANDA / Agent Protocol

- 這是內部執行，只有負責人看得到，`externalRegisterable: false`。
- 模型輸出只是「提案」，必須經負責人一次確認才寫入。
- 對話與用量記在 AI 團隊的金流助理。

## Verification

- `tsc`、`eslint`：PASS。
- `check-close-assistant`：28/28，涵蓋：
  - 盤點清洗。
  - 模型編的 id 一律丟掉。
  - 規則版的提問順序（一次一題；建議配對確認後會消失的異常不問；清單上已經有的不再問）。
  - 工作台流程：開始 → 上傳 Simpany 匯出檔、直接匯入 → 回答 → 清單 → 確認前不寫入 → 確認後寫入。
  - 銀行有、帳本沒有的明細依說明補入帳並勾稽 → 一次確認就鎖帳並存快照。
  - 成員看不到助理。
- 其他檢查：check-fin 43/43、cashflow-faces 72/72、contract-cashflow 48/48、runtime 錯誤 0、store-scope 17/17、journal-ai 90/90。
- **拋棄式 Postgres、真路由（規則版，`JOURNAL_AI_PROVIDER=mock`）**：
  - 負責人在畫面上開始 → 回答「銀行手續費」→ 按「今天寄出」→ 確認並完成。
  - DB 結果：12 月 closed、快照 1 份、說明 1 則、寄件日期；−999 補入帳，類別是銀行手續費，憑證是銀行對帳單。
  - AI 團隊多了一個「月結 2026-12」（cashflow）對話，問答都記下來了。
  - 成員呼叫路由回 409「月結助理只有負責人能用」。

## Risks / Not Done

- **真的 Claude 回覆只能在正式站驗證**：本機沒有 Claude 金鑰，正式站用的是身份聯合。`validateReply` 會擋掉不存在的 id，也會把 `done` 限制在清單裡有 lock 的時候。
- 401 PDF 的數字由 AI 讀出來，放進清單，負責人確認時看得到；讀錯的話，可以在月結頁的 401 面板改。
- 上傳的銀行檔和發票檔會直接匯入，不再另外按確認：上傳這個動作本身就是負責人的操作，而且匯入只新增、不覆蓋，已經存在的會略過。
