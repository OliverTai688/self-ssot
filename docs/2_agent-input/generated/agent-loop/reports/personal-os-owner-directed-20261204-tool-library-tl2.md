# Agent Loop Evidence Report

## Task

`TL-2`：公司 AI 的專案工具與專案助理（`RES-042` §3.6、§7）。Owner 2026-12-04：「開始 TL-2」。

## Source Docs Read

- `RES-042`、`RES-035`（專案狀態與 CRUD）、`RES-038`（提案）、`ARC-028`。
- 程式：`operating-store.service.ts`、`operating-commands.service.ts`（`applyProject`、`applyIssue`、`rowUuid`）、`pm-status.source.js`（`PM_ST`、`pmStatusMust`、`pmStatusApply`、`pmQuickKey`）、`pm-shell.source.js`（`pmStageState`）、`journal-ai.source.js`、`obj-names.source.js`、`citations.ts`、`import-workspace-projects.mjs`。

## Scope

- 新增：`src/lib/ai/tool-library/project-data.ts`、`toolsets/project.ts`、`src/lib/ai/journal-ai/system-prompt.ts`、`scripts/check-project-tools.mts`、`project-assistant.agentfacts-lite.json`。
- 修改：`registry.ts`、`types.ts`、`corpus.ts`、`corpus-loader.ts`、`runner.ts`、`operating-ai.service.ts`、`operating-store.service.ts`、`journal-ai.source.js`／`.css`＋生成物、`check-journal-ai.mts`、`package.json`、文件。沒有 migration。

## Strategic Review

更真的事：成員可以直接問「哪個專案卡住了」，答案來自規則而不是模型猜測，每一點都能點開；也可以叫 AI 在專案裡加工作、改狀態，按一下就走專案頁本來的寫入路徑（理由、狀態紀錄、稽核都一樣），AI 本身仍然寫不了任何東西。

## Design Decisions

- 專案助理＝工具庫預設，不是新 agent（RES-042 Q1）：專案工具在前，日誌與物件工具照帶；日誌助理的工具定義不變（TL1 雜湊）。
- 引用：工作用既有的 `issue:`；里程碑、期、階段暫不成為 cite，回答引用所屬專案，ref 只用在提案參數。可點開的里程碑膠囊拆成 `TL-2b`。
- 狀態變更不做階段（要改日期）、不做審核任務（要審核人決定）；選項與理由規則照專案頁。套用前比對狀態，已變就不套用。
- workspace 過濾：所有建立營運專案的路徑都帶 workspace，同一支程式讀工作、階段、里程碑本來就這樣篩。想用唯讀 SQL 再確認正式庫時被權限擋下，改以程式路徑確認。
- 否決：把專案工具直接加進日誌助理（既有對話快取全部失效）；在伺服器端替 AI 寫入（沒有網域寫入 API，且違反提案原則）。

## NANDA / Agent Protocol Alignment

新增 `project-assistant.agentfacts-lite.json`（0.1.0）：工具庫預設 `project`、四項能力、十二個 skills 指向工具庫；`externalRegisterable: false`。`journal-assistant` 的 lifecycle 更新為日誌與專案預設皆開放。

## Verification

| 指令／動作 | 結果 |
|---|---|
| `tsx scripts/check-project-tools.mts` | 40/40 |
| `tsx scripts/check-journal-ai.mts` | 85/85 |
| `check-tool-library-runner.mts`（假 Claude） | 7/7 |
| `tsc --noEmit`、eslint | 0、0（既有 `triage.ts` 一個 warning） |
| `node scripts/generate-yuanzhan-v5.mjs` | PASS（790） |
| `next build --webpack` | PASS |
| `ops:check` 各項 | 其餘 PASS；`check-operating-runtime`、`check-operating-canvas`（top-level await）、`check-journal-space-switch`、`check-reply-jump` 在 main（`90a959404c`）上一樣失敗 |
| 本機拋棄式 Postgres＋mock 登入＋假 Claude 串流端點（畫面） | AI 團隊表專案助理「運作中」、對話數分開；標頭「專案助理」；回答附專案引用；兩張提案卡。按「建立」→ `project_tasks` 新增「補驗收清單」（MS-1、12/12）；按「套用」→「設計稿第一版」Doing、開始日今天、`project_chat_messages` 一則 SYSTEM 狀態訊息、`operating_command_logs` 兩筆；提案 accepted |

第一次實測按「建立」出現「未保存」：測試資料直接用 SQL 塞，專案主鍵不是工作台推算的 UUIDv5，伺服器拒絕。改用推算的 id 重建後通過；這是測試資料問題。它也顯示一個既有限制：寫入被拒時提案仍會記成 accepted（日誌提案相同，寫入是樂觀更新）。

正式站：正式站驗證（2026-12-04，`535ce206c6`，Vercel Production success）：Owner 帳號在 AI 團隊頁從專案助理開新對話，問「現在哪些專案有逾期或卡住的工作？」→ Claude Sonnet 5.5（身份聯合）呼叫 project_risks（22 筆），回答附已驗證的專案引用：兩個進行中專案的階段過了結束日仍有里程碑未達成、九個里程碑沒有日期；約 US$0.02，沒有提案或寫入。回答曾提到工具名稱，系統提示補上「不要提工具名稱」。

## Remaining Risks

- 寫入被伺服器拒絕時，提案已記成 accepted（既有行為）。
- 里程碑、期、階段沒有自己的膠囊（`TL-2b`）。

## Next Decision

`TL-2b` 或 `TL-3`。`RES-042` Q2～Q6 仍待 Owner。
