# Agent Loop Evidence Report

## Task

`TL-8`：訪談 AI 用量記帳（`RES-042` Q6）。

- Q6 的決定（Owner 2026-12-05：「都沒問題」，採納建議）：兩邊都記。公司 AI 記呼叫次數，花費由 interview-ai 的上限擋。
- Owner 隨後指示：「開始 TL-8」。

## Scope

- `src/lib/ai/tool-library/types.ts`：`ToolStep.failed?`；`toolError` 的步驟會標上 `failed: true`。
- `src/lib/ai/tool-library/toolsets/interview.ts`：`interviewCallsOf(steps)`。
- `src/lib/services/operating-ai.service.ts`：
  - `spendBetween` 多讀 `steps`；
  - `usageSummary` 回傳 `interviewAsks`、`interviewReads`；
  - 每則回答的稽核附上次數。
- `src/components/yuanzhan/v5/journal-ai.source.js`：用量面板多一行，`runtime.js` 重新生成。
- `scripts/check-interview-tools.mts`：新增 B1～B4。
- project-assistant manifest 0.3.0。
- 沒有 migration，沒有新的環境變數。

## Design Decisions

- **從既有的 `steps` 數**：每則回答本來就存了工具步驟，不用新增欄位，舊回答也能算到。
- **只算成功的呼叫**：工具錯誤（例如訪談 AI 預算用完回 402、找不到、連不上）的步驟標 `failed`。只標錯誤的那一步，成功的步驟形狀不變，舊資料和畫面都不受影響。
- **分兩種**：問答會花訪談 AI 自己的 AI 額度；讀取（清單、單場）不花 AI 的錢。
- **公司 AI 的金額與上限都不動**：照 Q6 的決定，花費由 interview-ai 自己的上限擋。它回 402 時，工具已經會說「訪談 AI 這個月的預算用完了」。
- **全公司的月合計**：只有次數，沒有內容。有呼叫才顯示這一行，維持精簡（RES-045）。
- **否決的做法**：
  - 把訪談 AI 的花費換算成美元加進公司 AI 的上限：要 interview-ai 回報費用，Q6 也說不用。
  - 新增欄位或資料表：沒有必要。
  - 分席位顯示：需求沒提，先不做。

## NANDA / Agent Protocol Alignment

project-assistant manifest 0.3.0 的 `observability.telemetryClaims` 補上兩項：

- 訪談 AI 呼叫次數（TL-8）；
- 撤回同步（TL-7）。

`trust.attestations` 也補上兩輪的驗證紀錄。`externalRegisterable: false` 不變，interview-ai 仍只是被呼叫方。

## Verification

| 指令／動作 | 結果 |
|---|---|
| `tsx scripts/check-interview-tools.mts` | 35/35（B1 錯誤步驟標 failed、B2 成功步驟沒有 failed、B3 只算成功的：問答 1／讀取 2、B4 亂資料當 0） |
| project-tools／journal-ai／interview-redact／tool-library | 41/41、90/90、33/33、7/7 |
| `tsc --noEmit`、eslint（改到的檔案） | 0、0 |
| 拋棄式 Postgres＋mock 登入（本機 :3017，`INTERVIEW_AI_MODE=mock`），種入一段專案助理對話：兩則回答共 1 次清單、1 次單場、2 次成功問答、1 次 402 失敗問答 | `/api/company/operating/ai/usage` 回 `interviewAsks: 2`、`interviewReads: 2`、`spentUsd: 0.06`（只有 Claude 的費用）；AI 頁的本月用量面板最下面顯示「訪談 AI 問答 2 次 · 讀取 2 次」；主控台沒有錯誤 |

## Remaining Risks

- 次數是全公司的月合計，看不出是誰問的。要分席位時再加。
- 沒有跑完整的 `next build`；這次只改了既有的函式與生成的 runtime。

## Next Decision

推上並部署：只有 Personal OS，interview-ai 不用動。RES-042 剩下的工作：

- TL-6（AI 協助產生邀請）：要在 interview-ai 新增 invite scope 與端點。
- TL-4（訪談可 `@`）。
- TL-5（工具庫頁）：要 Owner 指定 UI ID。

## Deployment (2026-12-05)

`9edd6b7e44` 推上 main，Vercel Production success。正式站（負責人登入）：`/api/company/operating/ai/usage` 回 `interviewAsks: 0`、`interviewReads: 2`（12 月稍早兩次「看訪談清單」）；AI 頁本月用量面板顯示「訪談 AI 問答 0 次 · 讀取 2 次」。
