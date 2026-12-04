# Agent Loop Evidence Report

## Task

`FIN-9`：讓出勤紀錄可以發布給成員（`RES-044` §13.2）。Owner 2026-12-04 回覆 Q2：「可以，但是也要把成員打開的工時功能用好讓我發布」；之後指示「修改工時的修好讓我發」。這句指示視為 Owner 核准修改 `UI-088` 的「容量 → 出勤紀錄」分頁。

## Source Docs Read

- 設計：`RES-044`（§9 人力成本、§13.1 回覆、§13.2 現況與缺口）、`AGENTS.md` §12.1（v5 workbench 的修改方式）。
- 程式：`runtime.js` 的 `timesheetView`／`setDay`／`confirmWeek`／`doConfirmWeek`／`amendWeek`／`tsMonth`／`hoursUsed`；`extensions.source.js` 的出勤補丁；`operating-store.service.ts`；`operating-commands.service.ts` 的 `applyTimesheet`；`operating-commands.ts`（keyed collection diff）；`v5-state.ts`。

## Scope

- **新增**
  - `src/components/yuanzhan/v5/timesheet.source.js`：team-owned extension，整頁接手出勤分頁。
  - `docs/04_playbook/PBK-002_attendance-record-guide.md`：從頁面移出來的法規說明。
- **修改**
  - `scripts/generate-yuanzhan-v5.mjs`：把新 extension 登記到最後一個。
  - `extensions.source.js`：拿掉會覆蓋第一張 KPI 的舊補丁。
  - `operating-commands.service.ts`：`applyTimesheet` 加上權限與資料形狀檢查。
  - `v5-state.ts`：為每個人補上空的 capacity 與 timesheet。
  - 生成物 `runtime.js`。
- **沒有 migration**。設定存在同一張 `OperatingTimesheet` 表的保留鍵 `__settings`。

## Strategic Review

更真的事：成員出勤從「寫死給 Lily 看的原型」變成「Owner 可以設定、發布，成員可以填寫、確認、分配到專案」的實際功能。專案人力成本（FIN-5）和政府版報告（RES-044 §8.4）要用的「分專案工時」，從這一輪開始有資料來源。

## What Changed

1. **發布開關**
   - 負責人頁首可以「發布給成員」或「撤回發布」。
   - 未發布時，成員的「容量」不顯示出勤分頁；直接進到該分頁會看到「出勤紀錄尚未開放」。
2. **工時設定**
   - 每個人的約定月工時改成可設定，取代寫死的 `lily`／130h／143h。
   - 警戒線是約定工時的 110%；空白表示不設上限。
3. **月份**
   - 預設顯示今天所在的月份，可以切到上一個月或下一個月，取代寫死的 `2026-09`。
   - 月累計改成逐日判斷。原型只要週次碰到該月，就把整週時數算進去，跨月的週會被算兩次。
4. **專案分配**
   - 每週可以把時間分到自己參與的專案，存在 `w.alloc = { 專案id: 分鐘 }`；沒分配的時間算公司層級。
   - 合計超過該週時數會擋下。
   - 新增 `tsProjectMinutes(who, ym)`，依該週落在各月的比例攤提，給 FIN-5 使用。
5. **頁面清理**
   - 法規長文移到 PBK-002，頁面只留一行說明。
   - 拿掉無效的「從 Issue 事件流重新推估」按鈕和推估提示值。
   - 確認後的連動文字不再寫死 `NT$230.77` 加班費率。
6. **首頁工時 KPI**：改成顯示目前登入的人和他的約定工時，不再寫死 Lily。
7. **伺服器權限**：`applyTimesheet` 原本沒有任何檢查，任何席位都能寫任何人的出勤。現在的規則：
   - 成員只能寫自己的紀錄。
   - `__` 開頭的保留鍵只有負責人能寫。
   - 寫入的資料形狀不對就擋下。
8. **修好原本就存在的錯誤**：資料庫模式下，沒有資料列的人的 capacity 和 timesheet 是 `undefined`。成員一進「容量」，週配置（`vAlloc`）就報錯，出勤分頁的隱藏也因此失效。`v5-state.ts` 現在為每個人補上空陣列。

保留不變：分鐘粒度、本人確認、確認前可以更正並留紀錄、鎖定的狀態、不監控滑鼠鍵盤、出勤與容量分析分開。

## Verification

- `node scripts/generate-yuanzhan-v5.mjs`：PASS，790 handler templates。
- `pnpm exec tsc --noEmit --pretty false`：PASS。
- `npm run ui:yuanzhan:check`：PASS。
- `check-operating-runtime.ts`：PASS。showcase 24 個分頁、empty 29 個分頁，錯誤 0、可疑數值 0。
  - `npm run ops:runtime:check` 在這台機器上直接跑會遇到 tsx 的 CJS 與 top-level await 錯誤，主 checkout 也一樣，跟這次的改動無關。所以暫時複製成 `.mts` 執行，執行完已刪除。
- **拋棄式本機 Postgres**（port 5546），`ops:proof:migrate` 套用全部 migration，mock 登入，兩個席位（`yz` 負責人、`lily` 成員）：
  - 負責人：設定 Lily 130h → 發布。DB 出現 `__settings = {normal:{lily:130}, published:true, …}`。
  - 負責人：建立專案「測試專案 A」，負責人設為 Lily。
  - 成員 Lily：
    - 看得到已發布的分頁。新增 2026-11-30 這一週，填入 37.5h。
    - 分配 50h 時被擋下（「分配合計 50:00 超過這週的 37:30」）。改成分配 20:30。
    - 確認後，DB 的 `lily` 列是 `st:confirmed`、`alloc:{PRJ…:1230}`。
    - 12 月累計 29.5h：週一 11/30 的 8h 不算進 12 月，正確。
  - 成員用 API 直接寫 `yz` 的紀錄：回 `forbidden`「出勤紀錄只能由本人填寫。」
  - 成員用 API 直接寫 `__settings`：回 `forbidden`「出勤設定由負責人處理。」
  - 把 `published` 改回 false 後重新整理：成員的出勤分頁隱藏，週配置正常渲染。
  - 成員逐一點過容量、營運、金流、專案的所有分頁：console 沒有錯誤。
  - 1440 寬與 375 手機寬都截圖確認過。手機上表格可以左右捲動。
- 新檔案 grep 過，沒有 hex 色碼、沒有 emoji；顏色都走 `var(--…)`。

## Risks / Not Done

- 2026-12-05 已推上 main（`7de9d61f24`）並部署（Vercel success，無 migration）。Owner 在正式站按「工時設定 → 發布給成員」後才算真正發布；正式站登入後的畫面還沒有人實際看過。
- `loadOperatingStore` 會把**所有人**的出勤和 `__settings` 都送到每個成員的瀏覽器。畫面只顯示本人的資料，伺服器也已經擋下寫入，但資料本身仍然看得到。要在讀取端依席位過濾，另開任務處理。
- 原型的「發薪後鎖定」沒有任何地方真的會把週次設成 `locked`。要等薪資發放流程（FIN 系列之外）接上。
- 沒有用 WebKit（iPhone Safari）測，只用 Chromium 的手機寬度測過。

## Next Decision

推上 main 並部署後，由 Owner 發布給成員。下一個 FIN 任務照 RES-044 的順序是 FIN-1（封帳加異常問答）。
