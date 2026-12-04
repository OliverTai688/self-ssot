# Agent Loop Evidence Report

## Task

`JAI-S6`：AI 團隊直接接 Claude，沿用 take-seat 阿麒的接法（Vercel OIDC 身份聯合）與預算設計（`UI-088`，`RES-040`）。Owner 2026-12-04：「幫我換成直接接 Claude API」「然後幫我用跟阿麒一樣的接法和阿麒的結構與預算設計，你可以跨 session 分析」。

## Source Docs Read

- 本 repo：`RES-037`（D5）、`RES-039`、`ARC-028`、`runner.ts`、`models.ts`、`operating-ai.service.ts`、messages 路由、`journal-ai.source.js`。
- take-seat（阿麒）：`src/server/agent/config.ts`、`pricing.ts`、`provider.ts`、`providers/anthropic.ts`、`run-agent.ts`、`runs.ts`；`ARC-009 §8`（8.1 每月預算、8.2 降低聊天費用、8.4 依內容選模型）；報告 `a-qi-aq002-agent-core-20261126.md` §8（身份聯合設定與正式驗證）、`a-qi-aq003-studio-20261202.md`（不在 `after()` 裡跑模型的原因）；commit `b3cff56`、`9f0ee4b`、`2db0953`。
- 其他工作階段：搜尋「ANTHROPIC_FEDERATION_RULE_ID」「oidc.vercel.com」找到「阿麒預算規劃」與「AI agent 網站與 LINE 整合」兩個工作階段，內容與上列文件一致。
- SDK：`@anthropic-ai/sdk` 1.8.0 `lib/credentials/oidc-federation.d.ts`、`token-cache`、`client.js`（`credentials` 選項會包一層 TokenCache）；`@vercel/oidc` 4.0.9（`getVercelOidcToken` 從請求 context 的 `x-vercel-oidc-token` 取 token）。

## Scope

- 新增：`src/lib/ai/journal-ai/claude-auth.ts`（登入方式、身份聯合 credentials、`warmClaudeAuth`、共用 client、登入錯誤說明）、`budget.ts`（兩份額度純邏輯）、`RES-040`、依賴 `@vercel/oidc`。
- 修改：`runner.ts`（用共用 client、登入錯誤）、`models.ts`（預設 Sonnet、加 Haiku）、`operating-ai.service.ts`（台灣月份、兩份額度、依提問者計、用完每月記一次、用量回傳）、messages 路由（after() 前換 token）、`journal-ai.source.js`／`.css`（用量面板、選單補畫、登入方式）、生成物、檢查腳本、文件、manifest 0.6.0。
- 沒有 migration。已 commit（`845f5f03ed`）並部署。

## Strategic Review

更真的事：AI 團隊有一條不必把 Claude 金鑰放進 Vercel 的接法，而且 Owner 已經在阿麒驗證過同一個 Console issuer；設好一條規則就能讓正式站真的回答。預算與阿麒一致，同事用得再多也動不到負責人那一份。

## Research / Reference Basis

- 阿麒的實作與正式驗證（2026-12-02）是主要依據；SDK 與 `@vercel/oidc` 的型別與原始碼確認 API。
- 差異：阿麒不在 `after()` 裡跑模型；這裡必須在 `after()` 跑（RES-037 §6.4），所以在請求當下先換 token。
- 選定與否決見 `RES-040` §7。

## NANDA / Agent Protocol Alignment

`journal-assistant.agentfacts-lite.json` → 0.6.0：provider 加 `claudeAuth`（身份聯合或金鑰）、模型清單與預設改 Sonnet、auth 加「伺服器到 Claude 走只認 self-ssot production 的身份聯合規則」、attestations 加本次三項證明、sourceOfTruth 改 `RES-040`。能力、工具、可見性不變；仍 `externalRegisterable: false`。

## Verification

| 指令／動作 | 結果 |
|---|---|
| `pnpm ops:journal-ai:check` | 75/75（新增 M19：預設 Sonnet、選單順序、Haiku 計價；B1–B8：預設上限與保留、壞值、席位分份、同事那一份擋下但負責人照常、總額擋下所有人、同事吃不到保留、台灣月份邊界、兩個月 80%） |
| `tsc --noEmit`、eslint（`src/lib/ai/journal-ai`、AI service、AI 路由） | 0、0 |
| `node scripts/generate-yuanzhan-v5.mjs` | PASS（786） |
| 本機身份聯合（`node --conditions=react-server --import tsx`，假的 rule／org id） | 模式 `federation`、label「身份聯合（Vercel OIDC）」、Claude 算接上、預設 `claude-sonnet-5-5`；預先換 token 失敗只記錄不丟出；送出時錯誤 `VercelOidcTokenError` → 「身份聯合：拿不到 Vercel OIDC token（這個 Vercel 專案的 OIDC Federation 有開嗎？）」；模型請求 0 次；設了金鑰時改用金鑰 |
| 拋棄式 Postgres＋假 Claude 端點（API 金鑰模式） | usage：`claudeAuth`「API 金鑰」、上限 150、同事 105、負責人保留 45、三個 Claude 模型；新對話預設 Sonnet，兩步工具迴圈完成，US$0.05 記在負責人；請求帶 `fallbacks: default`、effort medium |
| 額度 | 把費用改到 US$149.6 → 兩次送出都 429「這個月的 AI 額度用完了，下個月 1 號（台灣時間）重新開始。」，稽核只記一筆「本月 AI 額度用完」；改成同事（lily）用了 US$104.6 → 負責人送出 200、完成，面板顯示同事 US$104.60 / 105 |
| 瀏覽器 | 用量面板顯示同事額度、負責人保留、上個月、席位；模型選單在用量載入後出現（修好 S5 起的時序問題）；AI 團隊狀態標籤 title「Claude 登入方式：API 金鑰」；手機寬度（375）選單不溢出 |

清理：暫加的 launch 設定已還原（主 checkout 與 worktree）；dev server、假端點、Postgres 已停止。沒有呼叫真正的模型服務，沒有碰正式 DB 或 R2。

## Production Verification

正式站驗證（2026-12-04）：Claude Console 規則 `self-ssot-production`（`fdrl_01Bcuv1GA1wwzFw9ufXgxDCd`）＋服務帳號 `self-ssot-journal-ai`（Default 工作區、`workspace:developer`、600 秒）；Vercel Production 設四個 `ANTHROPIC_*`（Config），刪除 `OPENAI_API_KEY`；重新部署 `dpl_5zR57BNyZX8BRZE9mmghcV6xHxjf`（`845f5f03ed`）。用量回傳登入方式「身份聯合（Vercel OIDC）」、只有三個 Claude 模型、預設 Sonnet、上限 150／同事 105／保留 45；問「最近報價怎麼付款？」→ Claude Sonnet 5.5 26 秒完成、兩次搜尋日誌、3 個驗證過的引用（2 個標 ⟦?⟧ 未驗證）、US$0.02 記在負責人那一份；Claude Console 驗證事件 15:17:43（台灣）成功，規則 self-ssot-production → self-ssot-journal-ai。

這一題的對話留在正式站（負責人的對話清單），可自行刪除。

## Remaining Risks

1. **正式站已驗證**（見下方「Production Verification」）；只驗了一題，長時間（接近 300 秒）的回答與 token 續換還沒在正式站遇到。
2. **`after()` 裡重新換 token**：預先換好的 token 夠一輪用（一輪最長 300 秒，剩不到 6 分鐘就重換）；若 Console 規則的 token 期限設得比 6 分鐘短，每次都會在請求當下重換，仍可運作。
3. **Haiku 長提示價格**：超過 100K token 的請求牌價是 5 倍，價目表沒算，會低估。
4. **正式站 OpenAI 金鑰**：如果 Vercel 裡留著 `OPENAI_API_KEY`，下次部署 OpenAI 也會出現在選單。
5. **規則範圍**：Console 精靈只提供 `workspace:developer`，比只呼叫模型的範圍大（阿麒同樣）。

## Final Status

`JAI-S6` DONE，已部署並在正式站驗證（2026-12-04，`845f5f03ed`）。
