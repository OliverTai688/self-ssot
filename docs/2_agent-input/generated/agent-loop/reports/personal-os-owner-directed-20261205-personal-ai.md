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

---

## 第二段：AIINPUT-LEGACY-2 入口放個人空間（2026-12-05）

Owner：「放個人空間」。

### Scope

- `src/components/yuanzhan/v5/personal-ai.source.js`、`personal-ai.css`（新，團隊自有檔，載入順序在公司 AI 之後、SSOT 精簡層之前）；`scripts/generate-yuanzhan-v5.mjs` 加入這兩個檔；已重新產生 runtime。
- `src/app/api/company/operating/personal-ai/route.ts`（新）：`requireUser()` → 席位 → 資料庫模式 → `askPersonalAi()`；Claude 身份聯合時先在請求裡換 token（同公司 AI 路由）。

### Design Decisions

- 側欄：個人空間是「私人日誌 → 工作 → 個人 AI」；圓展空間的側欄與 ⌘K 都拿掉它；重新整理落在圓展空間時退回日誌。
- 畫面沿用公司 AI 的對話樣式（`ja-*`），只有中間一欄；沒有對話清單、沒有「看過的資料」欄（個人 AI 不查資料）。空狀態一句話說明範圍；有對話時才出現「清除對話」。
- 對話存在這個瀏覽器的 localStorage，以席位分開（`personal-ai:v1:<席位>`），最多 80 則；讀寫都包在 try/catch，私密瀏覽時只留在記憶體。伺服器仍只記用量。
- 錯誤（額度、頻率、模型）與示範說明標記起來，下次送出時不當成 AI 說過的話。
- Modern Web Guidance：查了 `scroll-target-on-load`（`scroll-initial-target` 支援度有限，改用 JS 捲到底）與 `accessibility`；對話串用 `role="log"`，送出用 Enter、注音選字中的 Enter 不送出。

Rejected alternatives:

- 把個人 AI 掛成公司 AI 模組裡的一種助理：違反「獨立的 AI」，也會出現在圓展空間、可被分享。
- 對話存伺服器：會多一份要保護的私人內容；等資料範圍（AIINPUT-LEGACY-3）定了再一起決定。

### Verification

| 項目 | 結果 |
|---|---|
| `pnpm ops:personal-ai:check` | 23/23（新增：runtime 含個人 AI、圓展空間拿掉、錯誤不送回、`role="log"`） |
| 瀏覽器（拋棄式 DB＋本機假 Claude 服務 `ANTHROPIC_BASE_URL=127.0.0.1:4747`，lily 席位） | 圓展空間側欄沒有個人 AI；個人空間「私人日誌、工作、個人 AI」；送兩則：第二則請求帶到歷史（user→assistant→user）、沒有 tools、max_tokens 4000、系統提示是個人 AI；`personal_ai_runs` 兩列 done、800／120 token、2800 micro USD；重新整理後對話還在；手機寬度 375 正常；console 只有開發伺服器熱更新的連線訊息 |
| `pnpm exec tsc`、eslint、`pnpm ops:check`、`pnpm build` | 全部通過 |

### Remaining Risks

- 個人 AI 仍只看得到對話本身。讀本人的私人日誌與個人檔案列為 AIINPUT-LEGACY-3，需 Owner 決定。
- 對話存在瀏覽器：換裝置看不到，清瀏覽器資料就沒了。

---

## 第三段：AIINPUT-LEGACY-3 只讀本人的私人資料（2026-12-05）

Owner：「要，只讀本人的」。

### Design Decisions

- **語料**（`src/lib/ai/personal-ai/corpus.ts`）：日誌只查本人的私人日誌（`authorId`＝本人、`visibility`＝private）。物件從本人看得到的工作台資料（`loadOperatingStoreWithPrivacy`，和畫面同一份可見性）再收窄（`personalStoreSlice`，純函式）：
  - 文件物件只留本人私人日誌裡誕生的（沿用 CAI-PRIV-1／2 的主人判斷）；
  - 檔案、連結、文件庫只留個人空間、本人的；
  - 留言只留掛在這些物件上的。
  其餘（團隊物件、專案、議題、交易、決策、活動脈絡）一律不帶。**本人的團隊日誌也不帶**：那是公司的資料，問公司 AI。
- **工具**：五支唯讀（`journal.search`、`journal.read_day`、`objects.search`、`objects.get`、`files.read`），從公司 AI 的工具庫取用；沒有提案、沒有團隊活動。讀檔走原本的附件機制，伺服器端仍以本人席位再檢查一次檔案權限。
- **引用**：只承認這一輪工具真的回傳過的 cite（`verifyCitations`），換成「［名稱］」；沒查過的拿掉。畫面不做跳轉，對話仍以純文字存在瀏覽器。
- **提示**：接上資料時一份、沒接上時一份，都固定不變（吃得到快取）；今天的日期放在問題前面。
- **共用**：日誌列 → 語料行的拆法抽成 `linesFromJournalRows`（`journal-ai/corpus.ts`），公司 AI 與個人 AI 共用；公司 AI 行為不變（journal-ai 90/90）。
- 舊的 `/ai-input` 伺服器動作沒有接資料（頁面已下架）。

Rejected alternatives:

- 讓個人 AI 也讀本人的團隊日誌：本人寫的團隊日誌是公司資料，個人 AI 讀了會把公司資料帶到「只有本人」的對話外；Owner 說的是「只讀本人的」私人資料。
- 給個人 AI 提案工具：提案會寫進公司工作台（議題、任務），個人 AI 的 trust 是不寫入。

### Verification

| 項目 | 結果 |
|---|---|
| `pnpm ops:personal-ai:check` | 31/31（新增：personalStoreSlice 只留本人私人部分、工具只有讀、引用換名稱與拿掉、提示、AgentFacts 技能＝工具） |
| `scripts/verify-personal-ai.mts`（拋棄式 DB＋會呼叫工具的假 Claude） | 25/25。新增：lily 的語料有自己的私人日誌與私人會議紀錄；沒有自己的團隊日誌、yz 的私事與團隊日誌、公司會議紀錄、交易；yz 的語料沒有 lily 的；送出的工具只有讀的五支；問題前面有日期；回給模型的工具結果只有 lily 的私人日誌行；答案引用換成名稱、亂寫的引用被拿掉；兩次模型呼叫的 token 加總記在同一列 |
| dev server 路由實測（lily、yz 各一次） | 200，請求帶工具、系統提示是個人 AI |
| `pnpm exec tsc`、eslint、`pnpm ops:check`、journal-ai／project-tools／interview-tools、`pnpm build` | 全部通過（90/90、41/41、35/35） |

### NANDA

`PERSONAL_AI_FACTS` 更新：endpoints 加上工作台路由、capabilities 加 `read_own_private_journal`、`read_own_personal_files`，skills＝五支唯讀工具，dataScope 列出讀與不讀的範圍；仍是 internal、`externalRegisterable: false`、不寫入。

### Remaining Risks

- 物件清單取自整份工作台資料再收窄，每次問答會讀一次完整的工作台資料（與公司 AI 相同）；資料量大時再改成只查本人的私人列。
