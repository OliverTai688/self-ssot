# Agent Loop Evidence Report

## Task

`AIINPUT-LEGACY-1`。Owner 2026-12-05：「做 AIINPUT-LEGACY-1，個人區 AI 應該會是另外一個獨立的 AI」。

這等於回答了 RES-040（external-login 分支上的「公司 AI 與個人分身」）§9 的第 3、4 題：公司 AI 與個人 AI 是兩個主體；個人區改走公司 AI 的執行器。

## Findings

- `src/app/(dashboard)/ai-input/actions.ts` 直接呼叫 Groq（`llama-3.3-70b-versatile`），失敗退 Gemini。沒有用量紀錄、稽核、上限；Gemini 的金鑰放在網址參數。
- 畫面端在任何錯誤時改用 `generateAIResponse()` 的罐頭句子，看起來像 AI 回答。
- `/ai-input` 自 RES-045 第 2 輪起由 `next.config.ts` 導回 `/company/operating`，畫面打不開；但伺服器動作仍然存在，登入者帶著動作代號仍可呼叫。
- 現成可以沿用的：`journal-ai/runner.ts`（Claude／OpenAI、身份聯合、錯誤分類）、`models.ts`（價目表、`costMicroUsd`）、`budget.ts`（台灣時間月份）。

## Design Decisions

- **獨立主體，共用執行器**：個人 AI 只共用「怎麼呼叫模型」。自己的系統提示、沒有語料、沒有工具，所以讀不到任何公司資料。對話內容不進資料庫，公司 AI 也讀不到它。
- **預算**：每人一格（RES-040 §6「用完只停自己的分身」）。`PERSONAL_AI_MONTHLY_CAP_USD`，預設 US$20／人／月，`PERSONAL_AI_PER_MINUTE`，預設 5 次。送出前預留 US$0.50（同公司 AI）；進行中的呼叫超過 10 分鐘不再佔預留。不算進公司 AI 的 `JOURNAL_AI_MONTHLY_CAP_USD`。
- **用量帳兼稽核**：新表 `personal_ai_runs`，只記 profile、模式、模型、供應者、狀態、擋下原因、四種 token、費用、送出與回答的字數、耗時、錯誤說明。對話留在使用者自己的瀏覽器（與舊版相同）。
- **示範帳號**（AUTH-013 公開試用）不呼叫模型，回示範說明，費用 0。
- **錯誤照實說**：伺服器動作回傳 `{ ok, text }` 或 `{ ok: false, reason, message }`，不丟例外（正式環境的例外會被遮成通用訊息）；畫面不再用罐頭句子頂替。
- **執行器小改**：沒有工具時不送 `tools`（兩家都是）；新增可選的 `maxTokens`，個人 AI 壓在 4000。公司 AI 行為不變（沒給就是原本的 16000、原本的工具）。
- 頁面 `maxDuration = 120`；服務在 110 秒自己中止並收尾，這一列不會停在 running。

Rejected alternatives:

- 沿用 `OperatingAiSession`／`OperatingAiMessage`（agent = personal）：那是公司工作區的表，有分享功能、用量算進公司預算、要席位；個人 AI 會被當成公司 AI 的一種。
- 把對話存進資料庫：這次的待辦只要求用量、稽核、上限；存內容會多一份私人資料要保護，等畫面入口與資料範圍定了再談。
- 只寫 `OperatingCommandLog`：那是公司工作區的稽核，個人 AI 不屬於任何工作區。
- 個人 AI 直接讀私人日誌：屬資料範圍決定，留給 AIINPUT-LEGACY-2 問 Owner。

## Schema／Migration 影響

- `20261205170000_personal_ai_runs`：純新增一張表與一個索引，不動既有資料表與資料。
- 回滾：刪表即可，沒有其他表參照它。
- 正式部署由 `vercel.json` 的 buildCommand 跑 `prisma migrate deploy`。

## Verification

| 指令 | 結果 |
|---|---|
| `pnpm exec tsc --noEmit --pretty false` | 0 錯誤 |
| `pnpm db:validate`、`check-migration-coverage` | 通過（91 張表都由 migration 建立） |
| eslint（新檔與 actions、runner） | 0 |
| `pnpm ops:personal-ai:check`（新，已加進 `ops:check`） | 19/19 |
| `scripts/verify-personal-ai.mts`（拋棄式 Postgres＋腳本自己起的假 Claude 服務，不打外部 API） | 16/16：回答、請求沒有 tools、系統提示、輸出上限、角色交錯、用量與費用（1000／200 token → 4000 micro USD）、不存內容、模型錯誤照實說並記一列、每分鐘上限、月上限、上個月不算、別人用完不影響、示範帳號不呼叫、不進公司 AI 的表 |
| `pnpm ops:check` | 通過（exit 0） |
| check-journal-ai／project-tools／interview-tools（執行器有改） | 90/90、41/41、35/35 |
| `pnpm build`（`next build --webpack`） | 通過 |

畫面實測：`/ai-input` 會被導回工作台，沒有入口可以從瀏覽器點到；伺服器動作本身已由上面的服務實測涵蓋。

## NANDA Agent Protocol Gate

- 新的 AI 主體：`PERSONAL_AI_FACTS`（`src/lib/ai/personal-ai/personal-ai.ts`）。AgentFacts-lite 欄位：identity（kind = personal，每位登入者一個）、provider（共用執行器）、lifecycle（internal_runtime）、endpoints（伺服器動作，`requireUser()`）、protocols、capabilities（conversation）、skills（無）、dataScope、auth、trust（不寫入、不提案、不對外輸出）、observability（`personal_ai_runs`、上限）、registry（internal，`externalRegisterable: false`）。
- 狀態：internal runtime，只有本人可用。`check-personal-ai.mts` 檢查 `externalRegisterable === false` 與不讀公司資料。

## Remaining Risks

- **沒有畫面入口**：`/ai-input` 已下架。工作台個人空間的「AI」入口、以及個人 AI 能不能讀本人的私人日誌與個人檔案，列為 AIINPUT-LEGACY-2，需 Owner 決定。
- 預設上限 US$20／人／月是起點，Owner 可用環境變數調；Anthropic Console 的 spend limit 仍是最後保險。
- 個人 AI 不串流（與舊版相同）；長回答要等整段完成。

## Next Decision

- Owner：個人 AI 的入口放在工作台個人空間嗎？它可以讀本人的私人日誌與個人檔案嗎？
