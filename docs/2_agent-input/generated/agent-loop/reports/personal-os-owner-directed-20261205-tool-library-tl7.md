# Agent Loop Evidence Report

## Task

`TL-7` 訪談撤回同步，`RES-042` §4.2b、Q5。Owner 2026-12-05：Q5 決定「對話跟著存訪談原始資料」，看過撤回後原文仍留在對話裡的後果，回覆「要，做 TL-7」。

## Scope

- interview-ai（branch `claude/ia-m2m-status`，`9749463`）：`app/routes/m2m.py` 新增 `POST /api/m2m/interviews/status`；`tests/test_m2m.py` 新增 `test_status`；`docs/implementation-spec.md` §3.10。
- Personal OS：
  - `src/lib/ai/tool-library/interview-redact.ts`（新，純函式）
  - `src/lib/services/interview-redaction.service.ts`（新）
  - `src/app/api/cron/interview-redact/route.ts`（新）
  - `toolsets/interview.ts`（client 加 `status`）
  - `vercel.json`（每小時第 17 分）
  - `scripts/check-interview-redact.mts`（新）、`package.json`
- 沒有 migration，沒有新的環境變數（沿用 `CRON_SECRET`、`INTERVIEW_AI_BASE_URL`、`INTERVIEW_AI_API_KEY`）。

## Design Decisions

- **只送 id、只收 id**：Personal OS 把對話裡出現過的 `interview:<id>` 與 `#m<段落>` 送去問。interview-ai 只回分享程度與不能給的段落 id；撤回、刪除、研究類、找不到一律回 `none`，不透露存不存在。
- **改寫範圍**：
  - 訪談工具結果：清單、單場、問答。
  - 回答文字：引用到已撤回內容的句子。
  - compaction 摘要。
  - 引用與「送出了什麼」的標籤（標籤裡有原話前 24 字）。
  - 來源被撤回的草稿說明。
- **跨訪談問答**：只要有一個來源被撤回，答案整段換掉。答案可能轉述了被撤回的話，挑句子刪不乾淨。
- **Preserved thinking**：Claude 會檢查之前的對話一字不差，所以改了工具結果之後，後面的 thinking 區塊就失效。claude-api skill 的遷移說明（Opus 5.5／Fable 5.1，Breaking change 3）寫明，拿掉全部推理區塊是允許的。因此受影響的對話一律拿掉所有推理：Claude thinking、OpenAI 推理項目，以及 `_oa` 原始輸出（裡面有原文）。
- **安全的跳過條件**：
  - 對話正在回答中就跳過，交易裡寫入前再確認一次。
  - `status` 失敗時不動任何東西，寧可晚一輪也不誤刪。
  - 冪等：排程每小時跑，處理過的對話不會重寫，也不會重記稽核。
- **否決的做法**：
  - 讀取時即時查：interview-ai 冷啟動 5–7 秒，每開一個對話都要等。
  - 在對話保存時只存摘錄：Owner 已決定存原文。
  - 只改 tool_result、留著 thinking：在強制檢查的帳號上，下一則會 400。
  - 刪整個對話：連沒問題的內容也一起丟掉。

## NANDA / Agent Protocol Alignment

這一輪沒有新增能力，也沒有新的工具。interview-ai 仍只是被呼叫方，`externalRegisterable: false` 不變。新增的是資料生命週期控制：受訪者撤回時，Personal OS 存下的對話會跟著清掉。

## Verification

| 指令／動作 | 結果 |
|---|---|
| interview-ai `python -m unittest tests.test_m2m tests.test_withdraw_engine_state` | OK（`test_status`：無金鑰 401、空清單 422、full 只回刪除與不屬於這場的段落、metadata、研究類／不給／草稿／找不到都是 none、撤回後 none、回應裡沒有任何內容字串） |
| `pnpm ops:interview-redact:check` | 33/33 |
| 拋棄式 Postgres（migrate deploy）跑真的 `redactWithdrawnInterviews`（`tl7_db.mts`，scratchpad） | 12/12：只送 id；A 對話原文清掉、沒刪的還在、推理全拿掉、標籤換掉；B 不動；C 回答中跳過，回答完下一輪處理；稽核 1 筆只記數量；再跑不改；連不上不改 |
| 本機真的 interview-ai（status 分支）＋Personal OS 正式 client | 撤回前：刪除段落 `gone`、研究類 `none`；撤回後：整場 `none` |
| `tsc --noEmit`、eslint（新與改的檔案） | 0、0 |
| `next build --webpack` | 通過（`/api/cron/interview-redact` 在路由表） |
| interview-tools／project-tools／journal-ai／tool-library | 31/31、41/41、90/90、7/7 |

另外：interview-ai 的 `tests/test_live_relay.py` 在改動前就失敗（要連真的語音服務，`GoAway deadline exceeded`），跟這次無關。

## Remaining Risks

- **部署順序**：interview-ai 要先上。若 Personal OS 先上，排程會回 502，什麼都不改；interview-ai 上了之後下一輪就正常。
- 模型沒附引用就轉述的話認不出來。系統提示已經要求附引用。
- 分享程度從「全部」改成「只給清單」時，以整場引用寫的回答句子會留著。撤回不受影響，撤回是 `none`。
- 回答中跳過的檢查有極短的空窗：交易裡數完之後、提交之前，剛好有人送出新的一則。後果是那個對話下一則可能 400（「請求格式被模型拒絕」），一般使用不會碰到。
- 正式站目前 0 場訪談，所以第一次真的撤回，要等有商務訪談之後才會發生。

## Next Decision

推上並部署：interview-ai 先，用 no-traffic candidate 流程；然後 Personal OS。部署後手動打一次排程，確認回 200、`goneInterviews: 0`。

## Deployment (2026-12-05)

- interview-ai：`9749463` 推上 main → `app:v12` → 無流量的 candidate revision `interview-ai-00021-fom`（/login 200、新端點沒有金鑰或金鑰錯誤都回 401、日誌沒有錯誤）→ 100% LATEST，移除 candidate tag；正式網址的端點回 401。
- Personal OS：`025516a7fe` 推上 main，Vercel Production success；`/api/cron/interview-redact` 沒帶密鑰回 401（路由已上線）。第一次排程在 UTC 06:17（台灣 14:17）；這裡沒有 `CRON_SECRET`，沒有手動觸發。
