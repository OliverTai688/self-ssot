# RES-042 公司 AI 工具庫：訪談 AI、日誌、專案作為可被識別的工具

- 狀態：提案（2026-12-04 起草）。**Q1 已採納（2026-12-04）**：一個公司 AI＋工具庫。**Q2 已採納（2026-12-04）**：研究類（IRB）訪談一律不給公司 AI。**Q3～Q6 已採納（2026-12-05）**，見 §9。TL-1、TL-2、TL-2b、TL-3、IA-M2M-1 已完成並部署，正式站的公司 AI 已接上訪談 AI（2026-12-05，§7）；工具庫頁仍要先有 REF-003 UI ID
- 編號說明：`main` 已有 RES-037～040（日誌 AI 系列），`claude/external-login` 另有一份未提交的 RES-040（公司 AI／個人分身），`codex/gate-loop-release-baseline-20260831` 有另一份 RES-041。本文取 RES-042 避開兩邊。external-login 合併時要在 MAN-001 一併整理 RES-040 撞號。
- 上游文件：RES-037（日誌 AI）、RES-038（AI 團隊分享與提案）、RES-039（Claude／OpenAI 切換）、RES-040 federation（阿麒式預算）、RES-040 company-ai（公司 AI 與個人分身，外部 worktree）、ARC-028（AgentFacts-lite）
- 外部 repo：`interview-ai`（FastAPI，HEAD `c6618c4`，2026-12-01）

---

## 1. 一句話

把「AI 團隊」從「每個模組一個助理」改成「一個公司 AI ＋ 一座工具庫」。日誌、專案、金流是**內建工具組**；訪談 AI 是第一個**外部服務工具**。助理名稱（日誌助理、專案助理…）保留，但只是工具組的預設組合與入口，不再是各自獨立的 agent。

## 2. 現況盤點（跨 session 與兩個 repo）

### 2.1 公司 AI 端（Personal OS）

| 已經有的 | 位置 | 對工具庫的意義 |
|---|---|---|
| 日誌 AI 已上線（JAI-S1～S6，2026-12-04 部署） | `src/lib/ai/journal-ai/*`、`operating-ai.service.ts` | 工具迴圈、引用檢查、提案流程都已驗證，是工具庫的雛形 |
| 工具定義：zod `INPUTS` → Anthropic `strict` tool schema，`runTool()` 回 `ToolOutcome{content,isError,refs,step,blocks?,proposal?}` | `tools.ts:40-213` | 直接升格為工具庫的統一回傳形狀 |
| 7 支日誌工具：`search_journal`、`read_journal_day`、`search_objects`、`get_object`、`list_activity`、`read_file`、`propose_item` | `tools.ts` | 第一批內建工具，只需改成命名空間 `journal.*` |
| 助理名單 `AI_AGENTS_LIVE = {"journal"}`；UI `JA_TEAM` 列出日誌（上線）、金流、專案（規劃中） | `operating-ai.service.ts:183`、`journal-ai.source.js:729-733` | 改成「工具組預設」後，金流／專案助理不必各寫一個 agent |
| 引用文法 `<ty>:<rid>`、`line:<day>:<seat>:<blockId>`、`asset:<ref>#p<n>`；伺服器只允許模型引用它給過的 ref | `corpus.ts:54-61`、`citations.ts` | 工具庫的定址方式。外部工具沿用同一套，新增 `interview:` 命名空間 |
| 日誌「引用物件」：`refs=[{ty,rid}]` 膠囊，`@` 選單共用 | `obj-names.source.js` | 訪談可以成為能被 `@` 的物件 |
| RES-040 公司 AI 設計：四層（平台轉接 → 身分 → 守門 → agent），守門的最後一步是「**依場合 × 身分 × 區域選工具組**」 | external-login worktree | 工具庫就是這一步要選的東西。本文補上 RES-040 沒有寫的「工具從哪裡來、長什麼樣」 |
| AgentFacts-lite manifest（`skills`、`capabilities` 欄位） | ARC-028、`agent-registry/journal-assistant.agentfacts-lite.json` | 工具庫的清單可以直接產出 manifest 的 `skills[]` |

缺的：
- 沒有伺服器端的日誌／專案寫入 API。所有寫入都是瀏覽器算 row diff 後走 `applyOperatingCommands`，所以 AI 寫入一律維持「提案 → 人在瀏覽器確認」。
- 沒有專案工具。專案資料雖然在日誌 corpus 裡，但只到 `project:<rid>` 這一層，沒有階段、里程碑、工作、延誤。
- 沒有任何外部服務工具，也沒有 MCP。

### 2.2 訪談 AI 端（`interview-ai` repo）

跨 session 整理（「訪談AI」、「介面重新設計與路由規劃」、「Life Story Interview 介面設計」、「知情同意書 UI 設計與實作」、「訪談追問模組設計」、「訪談AI｜自用｜訪談連線中斷」，以及舊版 `gemini-lsi-interview`）：

- **用途**：研究訪談工具。自訂題綱 → 三種主持（Gemini Live 語音、AI 打字主持、真人主持＋AI 追問建議）→ 錄音、逐字稿、附引用的摘要 → 依「類型」模板出報告、跨訪談洞察、問答、匯出。內建生命故事訪談（LSI）引擎，題綱已對齊輔大 IRB 核定版本。
- **兩端**：研究者端要登入；受訪者端 `/p/:token` 免登入，含同意書、篩選題、撤回碼。
- **最接近「工具」的端點**：`POST /api/ask`（跨訪談問答，回 answer＋sources）、`POST /api/insights`（結構化主題與引述）、`GET /api/interviews/{id}`（摘要、逐字稿 messages）、`POST /api/guides/generate-questions`（AI 出題）、`POST /api/links`（產生受訪者網址）、`POST /api/reports`。AI 輸出已有 JSON Schema（`app/ai.py` 的 `SUMMARY_SCHEMA`、`INSIGHTS_SCHEMA`、`ASK_SCHEMA`），可直接當工具的輸出 schema。
- **儲存**：本機 SQLite＋檔案；線上 Cloudflare D1＋R2，沒設時退回 `/tmp`（重啟就消失）。
- **部署**：本機 `run.sh`（8765 研究者、8766 受訪者閘道）；Cloud Run（Vertex 語音 relay）；Vercel（不能長連 WebSocket）。repo 裡找不到正式網址。
- **自己的 AI 預算硬上限**：超過回 402。

整合前必須先處理（都在 interview-ai repo）：

| # | 問題 | 影響 |
|---|---|---|
| IA-1 | **沒有機器對機器認證**，只有單一共用密碼＋cookie；改密碼會讓所有 session 失效 | 公司 AI 無法安全呼叫 |
| IA-2 | 單一租戶，沒有 owner 欄位 | 權限隔離要在 Personal OS 端做 |
| IA-3 | **隱私缺口**：撤回與刪除訪談都沒刪 `engine_state`，LSI 筆記（人名、地點、事件）在撤回後仍可從 `GET /api/interviews/{id}/engine` 讀到 | 與整合無關也該修；整合前必修（**2026-12-04 已修**：interview-ai `20fcbee`，Cloud Run revision `interview-ai-00008-6l8`） |
| IA-4 | 逐段刪除只設 `delete_requested` 旗標，`interviews.transcript` 純文字仍含被刪段落 | 對外只能讀 messages 並過濾旗標，不能讀純文字逐字稿 |
| IA-5 | 撤回沒有對外通知 | Personal OS **不可存副本**，每次即時讀取 |
| IA-6 | 同意書寫明「只用於這個研究」「只有研究團隊能看到原始資料」，IRB 說明書要求一字不漏 | 研究類訪談的逐字稿不能進公司 AI；見 §5 |

## 3. 工具庫的形狀

### 3.1 一支工具的定義

```ts
// src/lib/ai/tool-library/types.ts（提案）
type ToolDef<I, Ctx> = {
  id: string                 // 命名空間：journal.search、project.risks、interview.ask
  toolset: ToolsetId         // journal | project | cashflow | interview | objects
  label: string              // 給人看的名字（工具庫頁、步驟列）
  description: string        // 給模型看的說明
  input: ZodType<I>          // 轉成 Anthropic strict JSON schema；執行前再用 zod 檢一次（沿用 tools.ts）
  kind: "read" | "propose" | "external_read" | "external_propose"
  risk: "low" | "medium" | "high"
  dataClass: "company" | "private" | "research_participant"
  requires: { seats?: SeatKey[]; principals?: ("company" | "avatar")[]; areas?: Area[] }
  availability: (env) => { status: "live" | "mock" | "unavailable"; reason?: string }
  citeNamespace: string[]    // 這支工具會產生哪些 ref 前綴，例如 ["interview"]
  run: (ctx: Ctx, input: I) => Promise<ToolOutcome>   // ToolOutcome 沿用日誌 AI 的形狀
}
```

`ToolOutcome` 不改形狀，所以引用檢查、步驟列、提案卡全部照舊。外部工具的 `run` 是 async（日誌工具目前是同步純函式，包一層即可）。

### 3.2 工具組（toolset）

| 工具組 | 類型 | 工具 | 狀態 |
|---|---|---|---|
| `objects` 共用 | 內建 | `objects.search`、`objects.get`、`files.read` | 從日誌工具拆出 |
| `journal` 日誌 | 內建 | `journal.search`、`journal.read_day`、`journal.activity`、`journal.propose_item` | 已上線，只改名 |
| `project` 專案 | 內建 | `project.list`、`project.get`（期、階段、里程碑、工作、狀態）、`project.risks`（逾期、進行太久、卡點、無負責人、階段逾期、里程碑沒日期，**規則算，不用模型**）、`project.propose_task`、`project.propose_status`（倒退／結案／取消要附理由，沿用 `pmStatusMust` 規則） | TL-2 完成 |
| `cashflow` 金流 | 內建、高風險 | 先不開；只讀摘要也要等金流三面定案 | 不在本輪 |
| `interview` 訪談 AI | 外部服務 | 見 §4 | 新做 |

### 3.3 誰拿到哪些工具（接 RES-040 的守門）

`selectToolset({principal, seat, channel, area, session})`：

- 公司 AI（公司主體）：`objects` + `journal`（只 company 可見）+ `project` + `interview`（只限 §5 允許的類型）
- 個人分身：再加本人的 private 日誌；`interview` 依本人是不是研究者決定
- 外部頻道（LINE／Discord 群組）：只有 read 類，提案也只出草稿（RES-040 Q6）
- 「日誌助理」「專案助理」等入口：只是預設把對應工具組排在前面、系統提示換重點，**同一個 runner**。`AI_AGENTS_LIVE` 改成「哪些預設開放」，不再是「哪些 agent 存在」。

模型每次只看到被選中的工具（Anthropic tool use 的工具越少越準，也省 token）。

### 3.4 工具庫頁

一頁列出所有工具：名稱、屬於哪組、讀什麼／能做什麼、風險、狀態（上線／示範／不可用＋原因）、哪些主體與座位能用；owner 可以逐組開關。這是目前 `JA_TEAM` 那張表的延伸。**注意**：依 AGENTS.md §15，任何產品畫面要 Product Owner 先指定 REF-003 的 UI ID 並核准提案才能動，所以這頁排在最後一期。

### 3.5 工具 id 與模型看到的名字（TL-1 定案）

- 工具庫裡的 id 有命名空間（`journal.search`、`objects.get`、`files.read`…），給人看、給稽核與工具庫頁用。
- 送給模型的名字（`definition.name`）**上線後不改**：日誌工具仍是 `search_journal`、`get_object` 等。理由有三：Anthropic 的工具名不允許 `.`；舊對話裡存的 `tool_use` 用的是舊名字；工具定義在快取前綴最前面，改一個字整段快取就失效。
- `ops:journal-ai:check` 的 TL1 用雜湊鎖住日誌助理送出的工具定義；要改得先確定是故意的再更新雜湊。
- 實作上 `selectToolset` 叫 `toolsForPreset(presetId)`：未知或還沒有工具的預設一律退回日誌那一組（最保守、早已上線）；`AI_AGENTS_LIVE` 改由 `livePresetIds()` 產生。

### 3.6 專案助理（TL-2 定案）

- 「專案助理」是工具庫預設 `project`：專案五支工具在前，日誌與物件七支工具照樣帶著（專案的脈絡常在日誌裡），系統提示 `PROJECT_AI_SYSTEM`。日誌助理那一組不變（既有對話的快取不變）。
- 引用：專案 `project:<id>`、工作 `issue:<id>`（與日誌引用的工作同一種，畫面本來就認得）。里程碑 `milestone:<id>`、期 `cycle:<id>`、階段 `phase:<id>`（TL-2b）：引用膠囊認得這三種，彈出來看得到所屬專案、日期、狀態，「開啟」跳到該專案的計劃頁。
- 提案：`project_task`（掛專案、可掛里程碑）與 `status_change`（專案、期、里程碑、工作；階段要改日期、審核任務要審核人，不能提案）。按「建立」走專案頁行內新增同一種列，按「套用」走 `pmStatusApply`：理由規則、專案頻道的狀態紀錄、稽核都一樣；套用前若狀態已經變了就不套用。
- 示範模式（沒接模型）會用規則跑一次專案風險。
- 稽核分類維持「日誌 AI」（預算提示也照這個查），標籤前加入口名稱，例如「專案助理 · 對話 ab12cd34」。

## 4. 訪談 AI 作為工具

### 4.1 工具清單

| 工具 | kind | 打哪支 API | 回什麼 | 人要不要確認 |
|---|---|---|---|---|
| `interview.list` | external_read | `GET /api/interviews?category_id&status=completed&q` | 標題、類型、日期、one_liner、tags（不含逐字稿） | 否 |
| `interview.get` | external_read | `GET /api/interviews/{id}` | 摘要 `summary_json` 與 messages（**過濾 `delete_requested`、不讀 transcript 純文字、不讀 engine**） | 否 |
| `interview.ask` | external_read | `POST /api/ask` | answer＋sources，sources 轉成 `interview:<iid>#m<msgId>` 引用 | 否（會花 interview-ai 的預算） |
| `interview.insights` | external_read | `GET /api/insights`（讀已產生的）；產生新的走提案 | 主題與引述 | 讀否；產生要確認 |
| `interview.draft_guide` | external_propose | `POST /api/guides/generate-questions` | 題綱草稿，顯示成提案卡 | 是：按下才 `POST /api/guides` |
| `interview.propose_invite` | external_propose | 不直接呼叫 | 「邀請連結」提案卡：題綱、類型、主持方式、期限、名額 | 是：**按下才 `POST /api/links`**；產生的是對外網址，屬公開輸出（AGENTS.md §11） |

不做：開始訪談、代為主持、刪除、撤回、匯出、改同意書。

### 4.2 呼叫路徑

```
公司 AI runner ─tool_use→ interview.* (ToolDef.run)
  → src/lib/integrations/interview-ai/client.ts（server-only）
     · base URL 與 API key 只在伺服器 env（INTERVIEW_AI_BASE_URL、INTERVIEW_AI_API_KEY）
     · 逾時 15s、402（對方預算用完）與 5xx 轉成工具錯誤，不讓整輪掛掉
     · 回傳先過 zod，再丟掉不允許的欄位（engine、transcript、audio、withdraw_code、visitor）
  → interview-ai /api/m2m/*（新，見 4.3）
```

- 沒設 env：`availability` 回 `mock`，用固定 fixture（兩場假訪談）跑，對齊日誌 AI 的「示範模式」。
- **不同步副本**：不把訪談資料整批同步進 Personal OS；結果只出現在那一輪對話的 tool_result 裡，並隨對話原樣保存（Q5，Owner 2026-12-05 決定存原始資料；撤回後的處理見 TL-7）。
- 引用：新增 `interview:<iid>`、`interview:<iid>#m<msgId>` 進 `citations.ts` 的允許集合；UI 上點了開 interview-ai 的研究者頁（新分頁）。

### 4.2b 開放條件與合約（TL-3 定案）

- 開放：`INTERVIEW_AI_BASE_URL`＋`INTERVIEW_AI_API_KEY` 都有 → live；`INTERVIEW_AI_MODE=mock` → 示範資料（只給本機與驗收）；都沒有 → 模型拿不到訪談工具（正式站現況）。
- 只加在專案助理，接在既有工具之後；沒接上時專案助理的工具與系統提示一字不變。接上時系統提示多一段「訪談」規則。
- 引用：整場 `interview:<id>`、原話 `interview:<id>#m<訊息 id>`。工作台沒有訪談的副本，引用膠囊只顯示伺服器給的名稱，不可點開。
- 這一端的防線（就算 interview-ai 漏了也擋）：只收合約欄位（zod 會丟掉其他欄位）、**`research: true` 的訪談不收（Q2）**、撤回的訪談不收、`delete_requested` 的段落與指向它的摘要引用都拿掉；401／402／格式錯誤／連不上都轉成講清楚但不洩漏的工具錯誤；逾時 15 秒。

IA-M2M-1 要提供的端點（`Authorization: Bearer <key>`）：

| 端點 | 回傳 |
|---|---|
| `GET /api/m2m/interviews?status=completed&q=&category=` | `{ interviews: [{ id, title, category, interviewee, status, research, date, one_liner, tags }] }`，只含 `ai_share` 允許的類型；`research` 是布林，研究類一律不該出現（出現了這一端也會丟掉） |
| `GET /api/m2m/interviews/{id}` | 上面欄位＋`summary: { points: [{ text, cites: [msgId] }], quotes: [{ text, msg_id }] }`＋`messages: [{ id, speaker, content, kind, topic, delete_requested }]`；不給、撤回或不存在回 404 |
| `POST /api/m2m/ask` `{ question, ids, category }` | `{ answer, sources: [{ interview_id, msg_id, interviewee, text }] }` |
| `POST /api/m2m/interviews/status` `{ items: [{ id, msg_ids }] }`（TL-7，最多 100 場） | `{ items: [{ id, share: none｜metadata｜full, gone_msg_ids }] }`；只回 id，不回內容；撤回、刪除、研究類、找不到一律 `none` |

**撤回同步（TL-7，2026-12-05）**：`/api/cron/interview-redact` 每小時第 17 分跑（`CRON_SECRET`；沒接上訪談 AI 或只是示範資料就不做）。找出內容裡有 `interview:` 引用的訊息列，只送 id 問 `status`，再由 `src/lib/ai/tool-library/interview-redact.ts` 改寫：
- `share = none` → 整場的工具結果換成說明、清單裡那一行拿掉、引用它的回答句子換成說明；`metadata` → 單場內容與原話拿掉，清單那一行留著；`gone_msg_ids` → 那幾段原話、引述、只從它整理出來的摘要重點、引用它的句子拿掉。
- 跨訪談問答的結果只要有一個來源不能給，答案整段換掉（答案可能轉述了），留下還能給的來源。
- 引用與「送出了什麼」的標籤換成「訪談 · 已撤回」（標籤裡有受訪者原話的前 24 字）；來源被撤回的草稿，說明換掉。
- **受影響的對話拿掉所有推理區塊**（Claude thinking、OpenAI 推理項目與 `_oa` 原始輸出）：Claude 的 preserved thinking 會檢查之前的對話一字不差，改了工具結果，之後的 thinking 就失效；全部拿掉是 API 允許的做法，對話之後還能接著問。
- 正在回答中的對話這一輪跳過；`status` 查不到（interview-ai 出錯）的場次不動。每改一個對話記一筆稽核（只記數量）。
- 已知限制：模型沒附引用就轉述的話認不出來；從「全部」改成「只給清單」時，以整場引用寫的回答句子會留著（撤回不受影響，撤回是 `none`）。

### 4.3 interview-ai 要補的（在那個 repo 做）

1. **API key 認證**：參考 `gemini-lsi-interview` 的做法——key 只存 sha256、可撤銷、可輪替，帶 scope（`read`、`ask`、`guides:write`、`links:write`）。與研究者密碼脫鉤，改密碼不影響 key。
2. **`/api/m2m/*` 薄層**：只開 §4.1 需要的幾支，回傳已過濾 `delete_requested`、排除 engine／錄音／撤回碼；只回「允許公司 AI 讀取」的類型。
3. **類型新增旗標** `ai_share: none | metadata | full`，預設 `none`。研究類（LSI 引擎題綱、IRB 同意書）**固定 `none`、不能改**（Q2），每場訪談在 m2m 回傳 `research: true|false`。
4. ~~修 IA-3~~ 已完成（2026-12-04）：撤回與刪除時一併刪 `engine_state`；撤回後不能再寫回；`/engine` 對撤回的訪談回 `{}`；啟動時清掉修正前留下的殘留。
5. 正式環境確認 D1／R2 已設（`/api/status` 不能是 `sqlite-ephemeral`），並定下正式網址。

## 5. 資料邊界：哪些訪談可以給公司 AI

| 訪談類型 | 例子 | 建議 `ai_share` | 理由 |
|---|---|---|---|
| 研究（IRB） | 輔大 LSI 生命故事訪談 | **`none`（Q2 採納，2026-12-04）**：連場數也不給 | 同意書限「只用於本研究、只有研究團隊看得到原始資料」；要擴大就得改同意書並重送 IRB |
| 商務需求訪談 | 客戶導入前的需求訪談（如鑫判、千向曜帆） | `full` | 本來就是為了公司專案；建議受訪者同意書加一條「會由公司內部 AI 協助整理」 |
| 內部訪談 | 同仁回饋、面談、內部員工月訪談 | **`full`（Owner 2026-12-05 確認）** | 原建議 `metadata` 起步；Owner 確認內部員工月訪談也全文給公司 AI，所有能用公司 AI 的座位都問得到。個人分身邊界（RES-040 Q3）定了之後再看要不要按座位收窄 |

另外：公司 AI 用 Claude（Anthropic），在現行同意書「逐字稿只送 Anthropic 和 Google」的範圍內；但「用途」與「誰能看」仍受限，所以靠類型旗標擋，不靠供應商。

## 6. 跨模組情境（驗收時要跑的）

1. 「整理上週三場 X 客戶需求訪談的共同痛點，掛到 X 專案」→ `interview.list` → `interview.ask` → `project.get` → `journal.propose_item`／`project.propose_task`，每點都有可點的引用。
2. 「下週要訪 Y 公司三位主管，幫我準備題綱和邀請連結」→ `interview.draft_guide` → 人確認 → `interview.propose_invite` → 人確認 → 回傳網址。
3. 「Z 專案哪裡卡住？」→ `project.risks`（規則算）→ `project.get` → 回答＋提案。
4. 在日誌打 `@`，能選到一場訪談（`interview:<iid>` 膠囊），點開看摘要。
5. 撤回一場訪談後，以上任何工具都讀不到它，也沒有殘留引用可點開內容。

## 7. 分期與任務

| 期 | ID | repo | 範圍 | 驗收 | 依賴 |
|---|---|---|---|---|---|
| 0 | IA-PRIV-1 | interview-ai | 修 IA-3：撤回／刪除一併刪 `engine_state` | **完成 2026-12-04**（`20fcbee`、`tests/test_withdraw_engine_state.py`，已部署 Cloud Run `00008-6l8`） | 無 |
| 1 | TL-1 | self-stucture | 工具庫骨架：`ToolDef`、registry、`selectToolset`；日誌 7 支工具改註冊進去，**行為不變** | **完成並部署 2026-12-04**（`8810cc850e`，正式站真 Claude 經工具庫回答附引用）：`src/lib/ai/tool-library/`（`types.ts`、`registry.ts`）；`ops:journal-ai:check` 85/85（TL1～TL10）、`ops:tool-library:check`（假 Claude 端點跑完整一輪）、tsc 0。工具 id 用 `journal.*`，但模型看到的名字不改（見 §3.5） | 無 |
| 2 | TL-2 | self-stucture | `project.*` 五支工具；「專案助理」以預設工具組開放；引用文法見 §3.6 | **完成並部署 2026-12-04**（`535ce206c6`，正式站真 Claude 經規則風險回答附引用）：`ops:project-tools:check` 40/40；本機拋棄式 DB＋假 Claude 端點在畫面上建立專案工作、套用狀態變更，資料、專案頻道狀態紀錄、稽核都寫入 | TL-1 |
| 2 | TL-2b | self-stucture | 里程碑、期、階段成為可引用、可點開的物件（`milestone:`／`cycle:`／`phase:` 膠囊） | **完成 2026-12-04**：`obj-names.source.js` 認得三種型別（名稱、圖示、彈出內容、開啟跳計劃頁）；專案工具與風險改引用它們自己；本機畫面實測 | TL-2 |
| 2 | IA-M2M-1 | interview-ai | API key（hash、scope、撤銷）＋ `/api/m2m/*` ＋ `ai_share` 旗標 | **完成並部署 2026-12-05**（interview-ai `08d8a91`，Cloud Run revision `interview-ai-00013-rg6`）：`tests/test_m2m.py` 4 項全過；本機真的 interview-ai 對 Personal OS 正式 client 8/8；設定頁「公司 AI 連線」管理金鑰、類型頁設定分享與研究類 | IA-PRIV-1 |
| 3 | TL-3 | self-stucture | `interview.*` 只讀三支（list、get、ask）＋ server-only client＋示範 client；開放條件見 §4.2 | **完成 2026-12-04**：`ops:interview-tools:check` 26/26（含對假 interview-ai 的正式 client）；本機示範模式畫面實測。正式站沒有設定，模型拿不到訪談工具。草擬題綱、邀請連結見 TL-6 | TL-1；真環境要 IA-M2M-1 |
| 4 | TL-4 | self-stucture | 訪談成為可 `@` 的物件 | 情境 4 | TL-3 |
| 4 | TL-5 | self-stucture | 工具庫頁 | 要先有 REF-003 UI ID 與核准 | TL-1、Owner 指定畫面 |
| 5 | TL-6 | 兩邊 | AI 協助產生受訪者邀請（Q3）：公司 AI 草擬題綱與邀請、出提案卡，owner 按下才由 interview-ai 產生連結 | 待做。interview-ai 要新增 `invite` scope 與建立邀請的 m2m 端點（IA-M2M-2）；專案助理已用滿 16 個 union 參數，新工具一律用空字串／空陣列，或放進另一個預設 | IA-M2M-1 |
| 5 | TL-7 | 兩邊 | 撤回同步（Q5 的後續）：受訪者撤回或要求刪除後，已存對話裡那場訪談或那幾段的內容換成說明 | **完成 2026-12-05**（Owner：「要，做 TL-7」）：interview-ai `POST /api/m2m/interviews/status`（`tests/test_m2m.py` 5/5）；Personal OS `interview-redact.ts`＋`interview-redaction.service.ts`＋`/api/cron/interview-redact`（每小時）；`ops:interview-redact:check` 33/33；拋棄式 Postgres 跑真的服務 12/12；本機真的 interview-ai 撤回前後的 `status` 對得上。見 §4.2b | TL-3、IA-M2M-1 |
| 5 | TL-8 | self-stucture | 訪談工具呼叫記進公司 AI 用量（Q6）：記次數，花費由 interview-ai 上限擋 | **完成 2026-12-05**：從每則回答存下的步驟數（不新增欄位）——成功的 `ask_interviews` 算「問答」（花訪談 AI 的額度）、清單與單場算「讀取」；工具錯誤的步驟標 `failed` 不算。本月用量面板多一行「訪談 AI 問答 N 次 · 讀取 M 次」（有才顯示），每則回答的稽核附上次數；公司 AI 的金額與上限不變。`ops:interview-tools:check` 35/35；拋棄式 DB 畫面實測 | TL-3 |

TL-1 與 IA-PRIV-1、IA-M2M-1 在不同 repo，可以同時進行；TL-3 可以先用 mock 做，不必等 interview-ai。

## 8. NANDA／AgentFacts-lite

- 工具庫 registry 產出 `journal-assistant.agentfacts-lite.json` 的 `skills[]`（改名為 company-ai manifest），每支工具一筆 `{id, source, riskLevel, requiresHumanApproval}`。
- 訪談 AI 在 manifest 裡是 `provider` 為外部服務的 capability，`externalRegisterable: false`。
- 不把 Personal OS 的工具開放給外部 agent；interview-ai 只當被呼叫方。

## 9. 待 Owner 決定

| # | 問題 | 建議 |
|---|---|---|
| Q1 | 「AI 團隊」改成一個公司 AI＋工具庫、助理只是預設組合？ | **已採納（Owner 2026-12-04）**：一個公司 AI＋工具庫；日誌助理、專案助理等只是工具組預設與入口，共用同一個 runner、同一套預算與稽核 |
| Q2 | 哪些訪談類型可給公司 AI？研究（IRB）類是否一律 `none`？ | **已採納（Owner 2026-12-04）**：研究類一律不給。**2026-12-05 確認**：內部員工月訪談、官網白名單搜集、使用者研究、專家訪談四類都是 `full`（§5） |
| Q3 | 公司 AI 可以「提案」產生受訪者邀請連結嗎（人按下才產生）？ | **已採納（Owner 2026-12-05）**：AI 可以協助產生——草擬題綱與邀請、出提案卡，owner 座位按下才真的產生連結（TL-6） |
| Q4 | interview-ai 正式環境用哪個（Cloud Run／Vercel），D1／R2 是否已開？ | **已採納（2026-12-05）**：Cloud Run，D1／R2 已開；Vercel 舊站只做轉址 |
| Q5 | 對話保存時，訪談內容存多少？ | **Owner 2026-12-05 決定：跟著存原始資料**（不採原建議的 300 字摘錄）。現況本來就是這樣：一輪對話的 `turn`（含 tool_result）原樣存進資料庫、下次原樣送回模型。代價：受訪者撤回或刪除後，已存的對話裡仍有原文——見 TL-7 |
| Q6 | `interview.ask` 花的是 interview-ai 的預算，公司 AI 預算要不要也記一筆？ | **已採納（Owner 2026-12-05）**：兩邊都記，公司 AI 記工具呼叫次數，花費由 interview-ai 的上限擋（TL-8） |

## 10. 不採用的做法

- **把 interview-ai 包成 MCP server 再接**：Personal OS 現在是伺服器端 Anthropic tool use，自己執行工具；多一層 MCP transport 沒有好處，還要處理 MCP 的認證。`ToolDef` 保持 `{name, description, inputSchema}` 形狀，之後要開 MCP 再轉即可。
- **把訪談資料同步進 Personal OS 的 DB**：撤回沒有通知，同步副本會讓撤回失效，也超出同意書。改成即時讀、不存副本。
- **每個模組各一個 agent**（現在 `JA_TEAM` 的方向）：跨模組問題（情境 1）要在 agent 之間傳話，預算與稽核各一套；工具庫讓一個 runner 拿到需要的工具即可。
- **讓公司 AI 直接寫日誌／專案**：伺服器端沒有網域寫入 API，`applyComment` 的作者還是從 payload 取；維持提案、人在瀏覽器確認。

## 11. 風險與停止條件

- ~~interview-ai 的 API key 尚未上線前，不接真環境，只做 mock。~~ 2026-12-05 金鑰已上線、正式站已接上。接下來：金鑰外洩或要停用時，在 interview-ai 設定頁「公司 AI 連線」撤銷，公司 AI 會回「拒絕存取」，不影響其他工具。
- 若 Owner 決定研究類訪談也要給公司 AI，停：要先改同意書與 IRB。
- ~~`loadOperatingStore` 讀 `operatingProjectProfile` 沒有 workspace 過濾~~ TL-2 已修：改成 `where: { project: { workspaceId } }`。所有建立營運專案的路徑（`applyProject`、`import-workspace-projects.mjs`）都寫 workspace，同一支程式讀工作、階段、里程碑本來就這樣篩，所以不會藏掉既有專案。
- RES-040 撞號未整理前，本文引用 RES-040 時一律寫全名。
