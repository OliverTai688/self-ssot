# Agent Loop Evidence Report

## Task

FIN-10：讀取端的席位過濾。Owner 2026-12-05 指示「修好成員資料讀取端的過濾」。FIN 系列的證據報告列過這個風險：`loadOperatingStore()` 把整個工作區的金流與人事資料送進每一位成員的瀏覽器，畫面上只是藏起來。

## Scope

- 新增 `src/lib/services/operating-store-scope.ts`：純函式 `scopeOperatingStore(store, { full, seatKeys })`。
- `operating-store.service.ts`：判斷檢視者是不是負責人或可切換身分的共用帳號，在 `loadOperatingStore` 回傳前套用過濾。頁面、`/api/company/operating/store`、AI 語料（corpus-loader）都呼叫這個函式，所以三條路徑一次涵蓋。
- 新增 `scripts/check-store-scope.mts`，並加進 `ops:check` 與 `ops:store-scope:check`。

## 規則（與 runtime 的 myProjects()、canSeeTxn()、can() 一致）

| 集合 | 成員拿到的 |
|---|---|
| txns | 參與專案的交易（自己負責的專案，或專案裡有自己負責的工作）；公司層級的交易不給 |
| payroll、reimb、intake | 只有自己的 |
| contracts、terms | 只有參與的專案 |
| bank、accounts、invoices | 空陣列 |
| cashConfig | `{}` |
| periods | 只留 `id` 與 `st`（鎖帳狀態，已結帳月份的交易要唯讀）；說明、快照、401、寄件、報告、解鎖原因都拿掉 |
| timesheet | 只有自己的週次；`__settings` 只留 `published`、`publishedAt` 與自己的約定工時 |

負責人與共用帳號拿完整資料，回傳的是同一個物件、不經過任何處理。

寫入不受影響。寫入管線只比對瀏覽器載到的列，沒載到的列不會被當成刪除；這些集合的寫入權限本來就在 `operating-commands.service.ts` 擋了。

## Verification

- `tsc`：PASS。
- `check-store-scope`：14/14。
  - 規則 12 項。
  - 成員用過濾後的資料逐一打開各模組分頁，84 次切換沒有錯誤。
  - 成員的收件匣看得到自己的收據。
- 拋棄式本機 Postgres（5548），在同一份資料上對照負責人與成員：
  - 負責人打 `/store`：txns 3、payroll 2、bank 1、invoices 1、出勤兩個鍵、月結快照 1。
  - 成員打 `/store`：txns 只有 `TXN-L`；payroll 只有 lily；bank、invoices、accounts 都是 0；cashConfig `{}`；月結只有 `st`；出勤只有 `__settings`，裡面只有自己的約定工時。
  - 頁面 HTML（含伺服器序列化進去的初始狀態）不含「公司房租」、「機密說明」、`TXN-C`。
  - 成員逐一點過日誌、營運、專案、金流、容量、承諾、訊號的所有分頁，console 沒有錯誤。

## Risks / Not Done

- ~~專案列的 `budget`、`rate`、`cap` 仍然會給成員。~~ 2026-12-05 第二輪已修：
  - `applyProject` 只讓負責人寫這三欄，列裡沒帶就不動。
  - 非參與專案不再把這三欄給成員。
  - 拋棄式 DB 驗證：負責人的存檔沒帶預算，預算不變；成員送 0，負責人專案的預算仍是 880,000；成員送 1 到自己的專案，預算仍是 10,000；改名照常生效。
  - check-store-scope 17/17。
  - 行為變更：成員從此不能設定專案預算，連自己負責的專案也一樣。
- 容量配置（週配置百分比）仍然給所有人。這是原本的設計：週配置本來就是團隊共看的。
- 成員在專案頁看到的人力成本，只算得到自己的時數與費率，看不到同事的部分。這符合「不給他人薪資」的規則。
