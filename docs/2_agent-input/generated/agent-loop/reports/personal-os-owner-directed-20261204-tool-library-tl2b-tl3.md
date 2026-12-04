# Agent Loop Evidence Report

## Task

`TL-2b`（里程碑、期、階段成為可引用可點開的物件）與 `TL-3`（訪談 AI 只讀工具），`RES-042` §3.6、§4.2b。Owner 2026-12-04：「好都做，做好之後部署」。

## Scope

- TL-2b：`src/components/yuanzhan/v5/obj-names.source.js`（三種型別的名稱、圖示、彈出內容、開啟）、`src/lib/ai/tool-library/toolsets/project.ts`（cite 與風險引用、系統提示）、生成物、`scripts/check-project-tools.mts`。
- TL-3：`src/lib/ai/tool-library/toolsets/interview.ts`（新）、`registry.ts`（`external`、`presetRuntime`）、`types.ts`（`ToolContext.interview`）、`runner.ts`（`context`）、`operating-ai.service.ts`（`runtimeFor`）、`journal-ai.source.js`／`.css`（訪談引用膠囊）、`scripts/check-interview-tools.mts`（新）、`package.json`。
- 沒有 migration；正式站沒有新增環境變數。

## Design Decisions

- TL-3 只做只讀三支：草擬題綱、邀請連結（公開輸出）要等 `RES-042` Q3；訪談能給到什麼程度要等 Q2，所以只給專案助理。
- 正式站不設定 → 模型拿不到訪談工具，工具清單、系統提示、快取都不變；示範資料只能用 `INTERVIEW_AI_MODE=mock` 打開，正式站不會出現假訪談。
- 不存副本：訪談內容只在那一輪的 tool_result 裡；工作台的引用膠囊只顯示名稱。
- 這一端也擋撤回與刪除要求，不只信任 interview-ai。
- 否決：把示範資料直接開在正式站（會被當成真的訪談）；把訪談工具也給日誌助理（Q2 未定）。

## NANDA / Agent Protocol Alignment

`project-assistant.agentfacts-lite.json` → 0.2.0：加上三支訪談 skills（`availability: env-gated`）、能力「interview-read」（`dataVisibilityLevel` 受訪者資料、只在設定後開放）；`externalRegisterable: false`。interview-ai 仍只是被呼叫方。

## Verification

| 指令／動作 | 結果 |
|---|---|
| `tsx scripts/check-project-tools.mts` | 41/41（G3、G5、P3、R6 驗新 cite） |
| `tsx scripts/check-interview-tools.mts` | 26/26 |
| `tsx scripts/check-journal-ai.mts` | 85/85 |
| `check-tool-library-runner.mts` | 7/7 |
| `tsc --noEmit`、eslint（`src/lib/ai`、AI service） | 0、0（既有 `triage.ts` 一個 warning） |
| `next build --webpack` | PASS |
| 本機拋棄式 Postgres＋mock 登入＋假 Claude＋`INTERVIEW_AI_MODE=mock`（畫面） | 模型收到 15 支工具（訪談三支在最後）與訪談規則；回答出現里程碑「M05 設計稿」、階段「執行」、訪談原話三種膠囊；點里程碑彈出所屬專案、到期 11/28、逾期；「開啟」跳到「鑫判官網改版」計劃頁的里程碑・目標 |

正式站：正式站驗證（2026-12-04，`ed1adb4dbb`，Vercel Production success）：問專案助理「哪些里程碑逾期了？」→ Claude Sonnet 5.5 回答出現階段「接案」「執行」與里程碑「M01 需求書確認」「M09 一年維護起算」膠囊；點里程碑彈出所屬專案、到期「日期待補」、狀態「未達成」；結尾改成「要我看其中一個專案的細節嗎？」，不再提工具名稱。正式站沒有設定訪談 AI，回答沒有用到訪談工具。

## Remaining Risks

- 真的訪談 AI 還沒接：要 `IA-M2M-1`（合約在 `RES-042` §4.2b）與 Owner 的 Q2。
- 訪談引用膠囊不可點開（工作台沒有副本）；要不要連到 interview-ai 的研究者頁，等 `TL-4` 再定。

## Next Decision

`IA-M2M-1`；`RES-042` Q2～Q6。
