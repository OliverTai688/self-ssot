# Agent Loop Evidence Report

## Task

`TL-1`：公司 AI 工具庫骨架（`RES-042` §7）。Owner 2026-12-04 採納 `RES-042` Q1「一個公司 AI＋工具庫」，之後指示「開始 TL-1」。

## Source Docs Read

- `RES-042`（本任務的設計）、`RES-037`、`RES-038`、`RES-039`、`RES-040`（claude federation）、`ARC-028`。
- 程式：`src/lib/ai/journal-ai/tools.ts`、`runner.ts`、`convert.ts`、`claude-auth.ts`、`src/lib/services/operating-ai.service.ts`、messages 路由、`scripts/check-journal-ai.mts`。

## Scope

- 新增：`src/lib/ai/tool-library/types.ts`、`registry.ts`；`scripts/check-tool-library-runner.mts`；`package.json` 的 `ops:tool-library:check`。
- 修改：`tools.ts`（每支工具一個執行函式＋登記資料；`runTool` 保留給 mock 與驗收腳本）、`runner.ts`（收 `tools`、經工具庫執行）、`operating-ai.service.ts`（依對話的 agent 取工具組、`AI_AGENTS_LIVE` 由預設產生）、`check-journal-ai.mts`（TL1–TL10）、manifest 0.7.0、`RES-042`、`PLN-060`、`PLN-061`、`RPT-007`。
- 沒有 migration、沒有畫面變動、沒有新的外部呼叫。

## Strategic Review

更真的事：AI 團隊從「日誌助理寫死的七支工具」變成「工具庫＋預設」。之後專案工具（TL-2）與訪談 AI（TL-3）只要登記進工具庫、放進某個預設，不必再寫新的 agent、新的 runner。行為與模型看到的東西都沒變，所以可以直接上線。

## Design Decisions

- **工具 id 與模型看到的名字分開**：id 有命名空間（`journal.search`），模型看到的名字不改（`search_journal`）。Anthropic 工具名不允許 `.`；舊對話的 `tool_use` 用舊名字；工具定義在快取前綴最前面。TL1 以雜湊鎖住。
- **退回規則**：未知、沒開放或還沒有工具的預設一律拿日誌那一組（最保守、已上線）。建立對話仍由 `AI_AGENTS_LIVE` 擋。
- **非同步**：外部服務工具會是非同步，runner 改成 `Promise.all` 後依呼叫順序組回結果；日誌工具仍同步，`runTool` 保留同步版本給 mock 與驗收腳本。
- 否決：把工具名改成 `journal__search` 之類（舊對話與快取接不上）；每個預設各自一份工具定義（重複、容易漂移）。

## NANDA / Agent Protocol Alignment

`journal-assistant.agentfacts-lite.json` → 0.7.0：每個 skill 加 `libraryId`、`toolset`、`registry`；lifecycle 註明一個公司 AI＋工具庫（`RES-042`）。能力、可見性、信任邊界不變；仍 `externalRegisterable: false`。

## Verification

| 指令／動作 | 結果 |
|---|---|
| 開工前 `tsx scripts/check-journal-ai.mts` | 75/75 |
| `tsx scripts/check-journal-ai.mts` | 85/85（新增 TL1–TL10） |
| `NODE_OPTIONS='--conditions react-server' tsx scripts/check-tool-library-runner.mts`（本機假 Claude 串流端點） | 7/7：兩輪請求；送出的工具定義與原本逐字相同；兩個 tool_result 依序；`search_journal` 經工具庫跑出結果；預設以外的 `delete_everything` 回錯誤；步驟列與 sentRefs；狀態 done |
| `JOURNAL_AI_TOOLS` 與 `INPUTS` 文字比對（改前 vs 改後） | 逐字相同 |
| `tsc --noEmit --pretty false` | 0 |
| eslint（`src/lib/ai/tool-library`、`tools.ts`、`runner.ts`、`operating-ai.service.ts`） | 0 |

正式站：正式站驗證（2026-12-04，`8810cc850e`，Vercel Production success）：Owner 帳號在 AI 模組開新對話問「這週日誌裡有哪些跟官網有關的事？」→ Claude Sonnet 5.5（身份聯合）經工具庫連續呼叫 search_journal、search_objects、list_activity、read_journal_day，回答附已驗證的引用（讀了 30 行日誌），US$0.06；未登入探測 sessions、usage 皆 401。

未驗：OpenAI 實機（正式站沒有設 OpenAI 金鑰）。

## Remaining Risks

- 這個 worktree 的 `node_modules` 連到 `self-stucture-v1-journal-ai` 的那一份。第一次用 `pnpm exec tsc` 時 pnpm 先跑了一次安裝與 `postinstall`（`prisma generate`），重新產生了那份 Prisma client；兩個 worktree 的 `prisma/schema.prisma` 相同，那邊的 `ops:journal-ai:check` 之後仍 75/75。之後改用 `./node_modules/.bin/tsc`。

## Next Decision

`TL-2` 專案工具（`RES-042` §7）。`RES-042` Q2～Q6 仍待 Owner。
