# RES-040 AI 團隊直接接 Claude：沿用阿麒的接法（Vercel OIDC 身份聯合）與預算設計（JAI-S6）

- 日期：2026-12-04
- 觸發：Owner：「幫我換成直接接 Claude API」「然後幫我用跟阿麒一樣的接法和阿麒的結構與預算設計，你可以跨 session 分析」
- 畫面：`UI-088` 圓展營運工作台 · AI 模組（模型選單、本月用量、AI 團隊分頁）
- 前置：[`RES-037`](RES-037_journal-ai-assistant-multi-session-research.md)（D5 每月上限）、[`RES-039`](RES-039_ai-model-provider-switching-claude-openai.md)（Claude／OpenAI 切換）
- 參考：take-seat repo 的阿麒（`src/server/agent/*`、`ARC-009 §8`、AQ-002／AQ-003 報告，以及「阿麒預算規劃」等工作階段的紀錄）
- 狀態：已部署並在正式站驗證（2026-12-04，`845f5f03ed`；§6 的設定已完成，見 §10）

---

## 1. 一句話

Claude 改用跟阿麒一樣的方式登入：伺服器不放 Claude 金鑰，每次用這次 Vercel 部署的 OIDC token 換一張短期的 Claude token（工作負載身份聯合）。預算沿用阿麒的設計：台灣時間的每月上限、負責人保留一份同事吃不到、送出前預留 US$0.50、用完的那一份每月記一次。預設模型改為 Sonnet 5.5（阿麒幹部工作用的模型），選單加 Haiku 5.5。OpenAI 的程式留著，但正式站不設 `OPENAI_API_KEY` 就不會出現。

## 2. 為什麼

- 2026-11-24 設了 OpenAI 金鑰，但重新部署一直沒到正式站；到 2026-12-04 正式站仍是示範模式（usage `providers: []`）。
- Owner 的 Claude Console（Oliver's Individual Org）已經為阿麒建好 Vercel 的身份聯合 issuer（`vercel-oliver-tais-projects`，team 模式），在 2026-12-02 正式驗證通過。這個專案（Vercel 專案 `self-ssot`，同一個 team）只要再加一條規則。
- 身份聯合不需要把長期金鑰放進 Vercel；Claude token 只活幾分鐘，規則只認 `self-ssot` 的 production 部署。

## 3. 接法（與阿麒相同，多一步預先換 token）

| | 阿麒（take-seat） | 這裡 |
|---|---|---|
| 登入方式 | `ANTHROPIC_API_KEY` 優先；沒有就用 `ANTHROPIC_FEDERATION_RULE_ID`＋`ANTHROPIC_ORGANIZATION_ID`（`SERVICE_ACCOUNT_ID`、`WORKSPACE_ID` 可選） | 相同（`claude-auth.ts` `claudeAuthMode()`） |
| 換 token | SDK `oidcFederationProvider`＋`@vercel/oidc` `getVercelOidcToken({ audience: "https://api.anthropic.com", skipCache: true })` | 相同 |
| 在哪裡跑模型 | 在請求裡直接等回覆，不在 `after()` 裡跑（`after()` 能不能拿到 Vercel 請求 token 沒有文件保證） | 回答必須在 `after()` 跑（畫面關掉也要跑完），所以路由在回應前先呼叫 `warmClaudeAuth()`，在請求當下換好 Claude token 快取起來；快取剩不到 6 分鐘才重換（一輪最長 300 秒） |
| 拒答備援 | `fallbacks: "default"`（beta `server-side-fallback-2026-07-01`） | 原本就有，不變 |
| 錯誤 | 身份聯合、拿不到 OIDC token、金鑰、權限分開說明 | 相同，顯示在那一則回答上（`describeClaudeAuthError`） |

`@vercel/oidc` 4.x 拿不到請求 token 時丟的是 `VercelOidcTokenError`（舊版叫 `AccessTokenMissingError`），兩種都認。

## 4. 預算（阿麒 ARC-009 §8.1 的對應）

| 阿麒 | 這裡 |
|---|---|
| 每月上限 `AGENT_MONTHLY_BUDGET_USD`（50） | `JOURNAL_AI_MONTHLY_CAP_USD`（150，D5 不變） |
| 行政保留 `AGENT_ADMIN_RESERVE_USD`（15）：夥伴聊天最多用「上限 − 保留」 | 負責人保留 `JOURNAL_AI_OWNER_RESERVE_USD`（預設 45，上限的 30%）：同事最多用 105 |
| 誰花哪一份：沒有幹部職務的夥伴＝chat，其他＝admin | 負責人席位（`yz`）＝owner，其他席位＝team。依「誰問的」（`authorKey`）算，不是依對話是誰建的：同事在共享對話裡接著問，花的是同事那一份 |
| 月份用台灣時間 | 相同（原本是 UTC 月份） |
| 預留 US$0.50 | 相同 |
| 總額到上限：所有人都停；chat 到它那一份：只有 chat 停 | 相同 |
| 用完時每月在交流區發一次、寫 OperationLog | 每月在稽核軌跡（`operating_command_logs`）記一次；AI 團隊分頁的用量面板顯示 |
| 狀態頁：本月、chat、admin、上個月；兩個月都到 80% 提示 | 用量面板：本月、同事那一份、負責人保留、上個月、登入方式；兩個月都到 80% 提示（只有負責人看得到） |
| 每日 token 上限（只擋排程工作） | 不做：這裡沒有自動跑模型的排程（清除排程不呼叫模型） |
| Anthropic Console 另設同額 spend limit | 建議 Owner 在 Console 為這個工作區設 US$150 spend limit（§6） |

純邏輯在 `budget.ts`，驗收腳本 B1–B8。

## 5. 模型

| 模型 | 用途 | 價格（$／百萬 token：輸入／快取讀／輸出） |
|---|---|---|
| Claude Sonnet 5.5 | **預設**（阿麒的 studio 模型） | 2／0.10／10 |
| Claude Opus 5.5 | 跨很多文件、跨月份的問題 | 4／0.20／20 |
| Claude Haiku 5.5 | 簡單查詢（阿麒的夥伴聊天模型） | 0.10／0.01／0.50 |

- 阿麒依「問了什麼」自動選模型（`lineRoute()`）。這裡每個對話由人選，不自動分流：日誌問答要引用正確，Haiku 在阿麒的比較裡會漏細節；要自動分流，應先像阿麒一樣用真實問題比較（§8）。
- Haiku 5.5 提示超過 100K token 時牌價是 $0.50／$2.50，價目表沒算進去：長對話（壓縮門檻 120K）用 Haiku 時會低估。
- 既有對話保留自己的模型；預設只影響新對話。

## 6. Owner 要做的設定（我做不了：需要 Owner 的 Claude Console 與 Vercel 帳號）

1. **Claude Console**（Oliver's Individual Org → Workload identity）：
   - Issuer：沿用 `vercel-oliver-tais-projects`（`https://oidc.vercel.com/oliver-tais-projects`）。
   - 新增 Rule：`sub` 完全比對 `owner:oliver-tais-projects:project:self-ssot:environment:production`；audience 用預設（`https://api.anthropic.com`）；工作區選要計費的那一個。建議 token 期限 10 分鐘以上（一輪最長 5 分鐘）。
   - Service account：新建一個（例如 `self-ssot-journal-ai`），只加入那個工作區。
   - 建議：在該工作區設 US$150 的 spend limit，當最後保險。
2. **Vercel**（專案 `self-ssot` → Settings → Environment Variables，Production）：
   - `ANTHROPIC_FEDERATION_RULE_ID`、`ANTHROPIC_ORGANIZATION_ID`、`ANTHROPIC_SERVICE_ACCOUNT_ID`、`ANTHROPIC_WORKSPACE_ID`（都不是秘密）。
   - 不要設 `ANTHROPIC_API_KEY`（有金鑰會優先用金鑰）。`OPENAI_API_KEY` 若設過，要拿掉，否則 OpenAI 也會出現在選單。
   - 選填：`JOURNAL_AI_OWNER_RESERVE_USD`（預設 45）、`JOURNAL_AI_MODEL`（預設 `claude-sonnet-5-5`）。
   - 確認 Settings → Security 的 OIDC Federation 是開的（team 模式；新專案預設開）。
3. 部署後：AI 團隊分頁的用量面板顯示「Claude 登入：身份聯合（Vercel OIDC）」；問一題，Claude Console 的規則頁會出現一筆交換紀錄。

## 7. 選定與否決

- **選定**：身份聯合優先、金鑰可選（與阿麒相同的判斷順序）；在請求當下預先換 token，回答仍在 `after()` 跑。
- 否決「像阿麒一樣在請求裡等回覆」：這裡的回答要在畫面關掉後照樣跑完、存檔（RES-037 §6.4）。
- 否決「把 OpenAI 的程式刪掉」：沒設金鑰就不會出現，刪掉反而失去日後切換的選項；需要時再拿掉。
- 否決「依問題自動選 Haiku／Sonnet」：先要有真實問題的比較（阿麒是做了 20 題比較才採用）。
- 否決「每日 token 上限」：沒有自動跑模型的工作。

## 8. 停止條件與下一步

- 身份聯合規則的範圍（`workspace:developer`）比「只能呼叫模型」大，是 Console 精靈的限制（阿麒同樣）；若 Console 提供只呼叫模型的範圍，改用它。
- 自動分流（Haiku 處理簡單問題）：先用 20 則真實提問比較 Sonnet 與 Haiku 的引用正確率與費用，再決定。
- 任何讓外部 agent 讀資料或把對話留在供應者那邊的需求 → 回 Owner。

## 9. 驗收

見 `ACC-002`「Claude 身份聯合與兩份預算（JAI-S6）」一節；機檢 `pnpm ops:journal-ai:check` M19、B1–B8。

## 10. 正式站設定與驗證（2026-12-04）

正式站驗證（2026-12-04）：Claude Console 規則 `self-ssot-production`（`fdrl_01Bcuv1GA1wwzFw9ufXgxDCd`）＋服務帳號 `self-ssot-journal-ai`（Default 工作區、`workspace:developer`、600 秒）；Vercel Production 設四個 `ANTHROPIC_*`（Config），刪除 `OPENAI_API_KEY`；重新部署 `dpl_5zR57BNyZX8BRZE9mmghcV6xHxjf`（`845f5f03ed`）。用量回傳登入方式「身份聯合（Vercel OIDC）」、只有三個 Claude 模型、預設 Sonnet、上限 150／同事 105／保留 45；問「最近報價怎麼付款？」→ Claude Sonnet 5.5 26 秒完成、兩次搜尋日誌、3 個驗證過的引用（2 個標 ⟦?⟧ 未驗證）、US$0.02 記在負責人那一份；Claude Console 驗證事件 15:17:43（台灣）成功，規則 self-ssot-production → self-ssot-journal-ai。

- Vercel 的「Redeploy」要輸入驗證器 App 的 6 位數碼；11/24 那次重新部署沒有完成，所以 `OPENAI_API_KEY` 一直沒有生效。
- GitHub 的 deployments API 沒有記錄 12/04 的部署；要看部署狀態請看 Vercel 的 Deployments 頁。
- 30 天清除排程：`CRON_SECRET` 已設定（2026-12-04，Vercel Production、Secret；Owner 自己產生並貼上，值不在任何文件或對話裡）。重新部署（`dee578c4c5` 的 redeploy）後，`/api/cron/journal-ai-purge` 不帶或帶錯的 Bearer 都回 401（之前 503 `not_configured`）；Vercel Cron Jobs 頁顯示這條排程 Active、每天 19:00 UTC（台灣 03:00），首次執行在 2026-12-05 03:00（台灣）。Vercel 已把這種 Cron Jobs 標為 Legacy、建議改用 Schedules；目前照常運作。
- 同日稍後 Owner 改為永久保存刪除的對話，排程與清除路由已拿掉（RES-037 D6 附註）；`CRON_SECRET` 不再使用。
