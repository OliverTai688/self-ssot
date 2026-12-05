# PLN-077 營運工作台精簡化目標：專業 AI SSOT SaaS

- 日期：2026-12-05
- 依據：Owner 2026-12-05 指示（「觀察有在使用和沒有使用的介面，把奇怪多餘的介面刪掉，整體介面透過三提案實作方式實作優化，直到像專業的 AI SSOT SaaS 系統，不會有 nested card 或多餘的文字，超級簡約但明確；功能不能有 bug，像日誌儲存不完整或操作卡住」）
- 範圍：`/company/operating`（圓展營運工作台 v5，含個人空間）；第 2 輪起 Owner 指示 Personal OS 的 `(dashboard)` 舊頁面一起納入
- 三提案與選定方向：[`RES-045`](../07_research-and-design/RES-045_operating-workbench-ssot-polish-three-proposals.md)
- 狀態：**第 3 輪完成**（第 1 輪 A 外殼減法、第 2 輪 B2 一個工作台、第 3 輪收掉剩下的缺陷，皆已推上 main）。未完成：實際使用量只能從程式碼判斷（自動模式不允許從本機讀正式庫）

---

## 1. 目標的完成定義

一個新使用者打開任一模組的第一個畫面時：

| # | 條件 | 怎麼驗 |
|---|---|---|
| G1 | 標題列只有「模組名＋分頁」，沒有標語、沒有「主操作面：…」這類設計說明、沒有版本或開發字樣 | 逐模組截圖；搜尋 `#wbScn`／`#wbRule` 的顯示狀態 |
| G2 | 沒有「框裡再一個框」：一個區塊最多一層邊框；區塊之間用細線或留白分開 | 逐模組截圖；`getComputedStyle` 檢查巢狀邊框 |
| G3 | 空狀態只有一句話＋一個主要動作；不教語法、不說明歷史（「原本在…」「合併後…」） | 逐模組在空資料下截圖 |
| G4 | 用不到、重複或只是展示的介面已移除或收進 ⌘K | 盤點表（§3）每列都有處置 |
| G5 | 日誌輸入後換日、換模組、關分頁、斷網再連，內容都完整存在 | 自動檢查腳本＋本機拋棄式資料庫實測 |
| G6 | 任何按鈕送出後一定會結束（成功或明確錯誤），不會永遠轉圈或停在不能按 | 程式路徑檢查（每個 busy 旗標都有 `finally`、每個 fetch 都有逾時） |

## 2. 執行方式（三提案迴圈）

每一輪：

1. 盤點：用本機拋棄式資料庫＋mock 登入開 `/company/operating`，逐模組截圖，記錄多餘的字、巢狀框、用不到的入口。
2. 三提案：同一個問題給 A／B／C 三種做法，寫進 `RES-045` 的該輪段落，選一個並寫下為什麼不選另外兩個。
3. 實作：只改 `extensions.source.js`、`additions.css` 等團隊自有檔案，或在 `source-patches.mjs`／`css-token-patches.mjs` 加窄修正；重新產生 `runtime.js`。
4. 驗證：`tsc`、`ops:check`、`pnpm build`，瀏覽器逐模組截圖對照 G1～G6。
5. 記錄：本檔 §4 的輪次表、`RPT-007`、證據報告。

停止條件：G1～G6 全部通過，或遇到需要 Owner 決定的事（刪除有資料的模組、改資料結構、改權限）。

## 3. 介面盤點（第 1 輪，2026-12-05）

見 `RES-045` §2。G1、G3、G5、G6 第 1 輪達成（G6 的 Drive 上傳逾時除外）；G2 部分達成；G4 中需要 Owner 決定的合併列在 `RES-045` §5。

## 4. 輪次紀錄

| 輪次 | 日期 | 選定提案 | 內容 | 驗證 |
|---|---|---|---|---|
| 1 | 2026-12-05 | A（外殼減法） | 日誌保存 J1～J6、卡住 H1～H6、外殼減法（`RES-045` §3、§4.1） | tsc、build、persistence 與日誌檢查、拋棄式 DB 實測；[報告](../2_agent-input/generated/agent-loop/reports/personal-os-owner-directed-20261205-ssot-polish-round1.md) |
| 2 | 2026-12-05 | B2（一個工作台） | 公司側欄 6 模組、共用元件規則、個人私人日誌保存、Next 舊站退場（`RES-045` §7） | tsc、build、persistence／欄位契約／日誌檢查、拋棄式 DB 實測私人日誌隔離；[報告](../2_agent-input/generated/agent-loop/reports/personal-os-owner-directed-20261205-ssot-polish-round2.md) |
| 3 | 2026-12-05 | —（缺陷收尾） | 命令交易化、編輯少序列化、專案上傳取消、既有失敗檢查全綠、`/work/[id]` 實測（`RES-045` §8） | tsc、`ops:check` 全綠（含新 `check-drive-upload-cancel`）、roundtrip 39/39（新增交易回退 4 條，修正前會失敗）、build、拋棄式 DB 瀏覽器實測；[報告](../2_agent-input/generated/agent-loop/reports/personal-os-owner-directed-20261205-ssot-polish-round3.md) |
| 4 | 2026-12-05 | C（柔光） | 柔光佈景設為預設、Google 式外殼、字體、金流紅點修正（`RES-045` §9）；頁面結構另開「一次一個焦點」三提案 | tsc、`ops:check` 全綠、signal-inbox 92/92、journal-ai 90/90、stickers 50/50、close-assistant 28/28、build、瀏覽器逐模組與手機寬度、黑色佈景不變 |
