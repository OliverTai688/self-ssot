# Agent Loop Evidence Report

## Task

`CAI-PRIV-1` 公司 AI 私人物件外洩修復（三個 AI 與網站結合度盤點的圓展公司 AI 修復計畫，Owner 2026-12-05 要求修好並部署）。

- P0：私人日誌裡誕生的文件物件（會議紀錄、議題、Standup…）對其他席位、對 AI 語料（含共享對話）外洩。
- P1：確認 FIN-10 之後，交易在共享對話的邊界。

對應：契約 §18（私人日誌只有作者讀得到）、RES-037 §1「AI 看得到的 ＝ 你看得到的」、RES-038 §4（共享對話只用公司看得到的資料）、RES-044 FIN-10（讀取端席位過濾）。

## Findings

1. `operating_doc_objects` 沒有可見度欄位，`loadOperatingStore()` 用 `{ workspaceId }` 整包讀；`corpus-loader.ts` 把 store 的 `docObjects` 全收進語料，`companyOnly` 也收。
   對照組（origin/main `0f831b29fd`，同一份拋棄式資料）：lily 的 store 讀得到 yz 私人會議紀錄的內文、議題、物件留言、行內留言、從私人日誌行標的今日議題；lily 問 AI 與 yz 在共享對話問，語料都有 yz 的私人會議紀錄。**7/14 項失敗**。
2. 可見度推得回來，不必加欄位：工作台在日誌召喚物件時（`createDocObject`），物件的 `author` ＝ 當下席位、`day` ＝ 那一本日誌的日期，同時在那一本日誌插一個 `{ t: 'obj', obj: { ty: 'doc_object', rid } }` 區塊；那一本日誌列有 `visibility` 與作者。
3. 共享對話用的是**發問者**的 store（`executeTurn` → `loadJournalCorpus(actor.profileId, companyOnly: !!session.sharedAt)`）。同事接著問時，語料是同事自己那份（FIN-10 已過濾），不會有公司層級交易。
   但**負責人在共享對話裡問**時，語料是完整的 store：公司層級交易、所有專案的預算／獎金率／上限（`objects` 迴圈把專案整包攤平）都會進語料，答案每個席位都讀得到。對照組確認 `TXN-COMPANY-LEVEL` 出現在 yz 的共享語料。

## Design Decisions

- **界線（新檔 `src/lib/services/operating-private-objects.ts`，純函式）**
  - 私人誕生 ＝ 被嵌（obj 區塊）在某一本私人日誌裡，且物件的作者與日期正好就是那一本的作者與日期；物件區段裡再召喚的子物件（會議紀錄裡開的議題）照同一條往下傳。
  - 只要被嵌在任何團隊日誌、或任何公司可見物件裡，就是公司的（作者自己搬到團隊日誌 ＝ 公開）。
  - 行內提及（`refs`）不算；把既有的公司物件嵌進私人日誌不會把它藏起來（日期對不上）。
  - 負責人也一樣套用：私人日誌連負責人都讀不到，從裡面長出來的物件也是。
- **讀取端過濾（`loadOperatingStore`）**：多讀一次別人的私人日誌（只拿 `authorId`、`onDate`、`blocks` 判斷，內容不進 store），拿掉別人的私人物件、掛在上面的物件留言、指向那些物件或別人私人日誌行的行內留言與今日議題，再交給 FIN-10 的席位過濾。畫面、/store、AI 語料走同一份。
- **共享對話（`companyCommonStore`）**：改用「沒有參與任何專案的成員」那一份 —— `scopeOperatingStore(store, { full: false, seatKeys: [] })`：交易全部不帶、專案拿掉預算／獎金率／上限；再拿掉所有私人誕生的物件（連提問者自己的）。負責人問也一樣。
- **分享前清單（`sharePreview`）**：引用過私人誕生的物件時列進「私人資料」，要建立者確認才分享。
- **續號下限（連帶風險，已修）**：成員端的物件代號 `{TYPE}-JRNL-{SEQ}-{DATE}` 從看得到的物件續號；藏掉別人的私人物件後，新物件可能撞到那個代號，存檔時 `upsert` 把別人的私人物件蓋掉。store 另給 `docRefFloor`（整個工作區用過的最大序號，只是一個數字），`template-objects.source.js` 的 `docObjectSeqFloor()` 從它起算；已重新產生 v5 runtime。

Rejected alternatives:

- 新增 `operating_doc_objects.visibility` 欄位：最根本，但要 migration 與舊資料回填，依任務規則需 Owner 核准；既有欄位推得出來，這次不做（見 Remaining Risks）。
- 共享對話只排除公司層級交易、保留專案交易：答案每個席位都讀得到，非參與者也會看到專案金額，與 FIN-10 不一致。
- 讓 client 自己藏：FIN-10 已說明藏起來不等於看不到。

## Verification

| 指令 | 結果 |
|---|---|
| `pnpm exec tsc --noEmit --pretty false` | 0 錯誤 |
| `pnpm ops:private-doc-objects:check`（新，`scripts/check-private-doc-objects.mts`，已加進 `ops:check`） | 26/26 |
| `scripts/verify-private-doc-objects.mts`（新，拋棄式 Postgres `127.0.0.1:5547`，`ops:proof:migrate` 全部 migration） | 15/15；對照組 origin/main 7/14 |
| dev server（拋棄式 DB、dev OTP cookie 切兩席位）`/api/company/operating/store`、`/company/operating` HTML | yz：自己的私人物件、留言、今日議題、公司層級交易都在；lily：yz 的 6 個私人標記全 0、公司會議紀錄在、自己的私人議題在、公司層級交易 0 |
| 瀏覽器以 lily 開工作台 | 正常畫出，console 無錯誤 |
| `pnpm ops:check` | 通過（exit 0） |
| `pnpm exec tsx scripts/check-journal-ai.mts` | 90/90 |
| `node scripts/generate-yuanzhan-v5.mjs` | 重新產生 runtime |
| `pnpm build`（`next build --webpack`） | 通過 |

AI 語料實測（拋棄式 DB，`loadJournalCorpus`）：

- lily 自己問：沒有 yz 的私人物件。
- lily 在共享對話問：沒有 yz 的，也沒有自己的私人議題與私人日誌行。
- yz 自己問：有自己的私人物件、有公司層級交易。
- yz 在共享對話問：沒有自己的私人物件與私人日誌、沒有交易；公司會議紀錄仍在。

## NANDA Agent Protocol Gate

AI 能力沒有新增或對外暴露；只收緊公司 AI 語料的資料界線（internal runtime，protected-owner visible）。`externalRegisterable` 不變（false）。Artifact：`companyCommonStore` 這條共享對話的資料政策 ＋ 檢查腳本。

## Remaining Risks

- **孤兒物件**：作者在私人日誌刪掉那一行 obj 區塊後，物件推不出出生地，照舊當公司物件。根治要在物件上存可見度：
  - 提案：`operating_doc_objects.visibility text not null default 'company'`；寫入端由工作台送 `space`（召喚時當下的日誌空間）。
  - 回填：依本次的規則（嵌在私人日誌、作者與日期對得上、沒有被團隊日誌或公司物件嵌入）一次性回填 `private`，其餘 `company`；孤兒維持 `company`，或由作者自己確認。
  - Owner 2026-12-05 核准，已在 CAI-PRIV-2 完成（[報告](personal-os-owner-directed-20261205-ai-private-doc-objects-v2.md)）。
- **行內提及**：團隊日誌的行內 `refs` 提到一個私人物件時，同事那邊是一個找不到的引用（顯示同已刪除物件），內容不外洩。
- **日誌層級留言（`journalComments`）** 沒有逐列判斷；私人日誌只有作者能開，這類留言只會是作者自己寫的。
- **`src/app/(dashboard)/ai-input/actions.ts`** 仍走 Groq／Gemini 舊路徑，沒有用量紀錄、稽核與上限。這次依指示**不改**：個人區的語料界線還沒定，記成待辦 `AIINPUT-LEGACY-1`。

## Next Decision

- Owner 決定是否核准 `visibility` 欄位與回填（關掉孤兒缺口）。
- 個人區 AI（`ai-input/actions.ts`）的語料界線與用量／稽核接法。
