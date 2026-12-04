# Agent Loop Evidence Report

## Task

RES-044 的 FIN-1 到 FIN-8 全部實作。Owner 在 2026-12-05 指示「做全部實作部署上」，同時回覆：紙本憑證是寄給 Simpany。

## Source Docs Read

- RES-044（§5～§14、§13.1 回覆、§13.3 Simpany 查證）
- RES-032
- RES-042
- AGENTS.md §11、§12.1

程式：
- `cashflow-faces.source.js`（月結、對帳、洞察）
- `cashflow-contract.source.js`（期款、現金燈）
- `timesheet.source.js`（FIN-9 的專案分配）
- `operating-store.service.ts`
- `operating-commands.service.ts`
- `operating-commands.ts`
- uploads 路由
- 公司 AI 工具庫（registry、project 工具組、corpus-loader）

## Scope

- **Schema**：migration `20261205090000_fin_credibility`，只有新增。
  - `operating_periods` 加 `findings`、`snapshots`、`mailing`、`vat`、`reports`（Json）。
  - `operating_transactions.tax_amount`。
  - `operating_project_profiles.product_line`。
  - `operating_assets.credit_category`。
  - 新表 `operating_invoices`。
- **伺服器**
  - store 載入上述欄位與 `invoices`。
  - `applyPeriod`：新欄位、快照只新增（改寫或刪除就 forbidden）。
  - `applyTransaction`：`tax`（沒帶就不動）。
  - `applyProject`：`line`。
  - 新的 `applyInvoice`：只有負責人能寫。
  - uploads PATCH：`creditCategory`（只有負責人）。
  - `invoices` 加進持久化、可寫入、高風險三份集合清單。
- **前端（v5，team-owned extension）**
  - `finance-close.source.js`：FIN-1、FIN-3、FIN-4、紙本寄件。
  - `finance-invoices.source.js`：FIN-2。
  - `finance-insight.source.js`：FIN-5～FIN-8。
  - `cashflow-faces.source.js` 的掛點：檢查項、鎖帳快照、月結面板、「報告」分頁。
  - `journal-ai.source.js`：金流助理只有負責人能開新對話。
  - 生成物 `runtime.js`。
- **AI**
  - `tool-library/toolsets/finance.ts`：三支唯讀工具，只讀封帳快照。
  - `cashflow` 預設開放。
  - 只有負責人、而且不是共享對話時，語料才帶金流資料。
  - `createSession` 擋下成員開金流助理。
- **檢查**
  - 新增 `scripts/check-fin.ts`（43 項），並加進 `ops:check`。
  - `check-contract-cashflow.ts`：洞察的分頁數從 4 改成 5。
  - `check-journal-ai.mts`：TL4、TL5 改成新狀態，另加 FIN1～FIN5。
- **文件**
  - RES-044 §17、PBK-003（每月封帳操作說明）
  - PLN-060、MAN-001、RPT-007

## Strategic Review

更真的事：「負責人每月丟兩個檔、回答幾題，系統就產出可信的文件」從設計變成可以操作的流程。

- 異常有固定規則、要有說明；說明會跟著封帳定版。
- 每次封帳都留一份不能改寫的快照。
- 401 改成拿 Simpany 的申報結果來勾稽。
- 發票匯入 Simpany 的匯出檔。
- 專案看得到毛利，以及錢跟進度是否對得上。
- 銀行版、政府版報告要負責人核准才能匯出。

## Design Decisions

- **快照只新增**：伺服器比對新陣列是否以資料庫既有的快照開頭、一字不差。前端也只在 `snapshots` 後面附加。
- **不產伺服器端 PDF**：報告是用快照組出的可列印 HTML，由瀏覽器「列印 → 存成 PDF」。這樣不需要新增套件，也不需要伺服器端排版。代價是沒有存進 R2；但快照已在資料庫裡、只新增，報告隨時可以重現。
- **XLSX 不加套件**：用 `DecompressionStream('deflate-raw')` 解壓，`DOMParser` 讀 sharedStrings 和 sheet1。不支援的瀏覽器會請使用者改存成 CSV。
- **報告色彩**：獨立的列印頁不在主題系統裡，改用 CSS 系統色（CanvasText、Canvas、GrayText），不寫死色碼。
- **人力成本**：月薪 ÷ 約定月工時。缺任一個就顯示「尚未設定」，不推測。
- **完成度**：里程碑有對應期款時，依期款金額加權；沒有就用個數平分；兩者都沒有就顯示「—」。
- **被否決的做法**
  - 用 AI 解析 401 PDF：容易錯，而且只有 4～5 個數字，手動填更可靠。
  - 自動寄送或公開連結：屬於對外輸出，需要人核准。
  - 新開一個設定表存發布或費率：沒有必要；費率直接從薪資試算算出來。

## NANDA / Agent Protocol Alignment

- 金流助理是內部執行，只有負責人看得到。
- 三支工具都是 `kind: read`、`risk: medium`、`dataClass: company`。
- `externalRegisterable: false`；沒有寫入工具。
- 共享對話不帶金流資料。

## Verification

- `pnpm exec tsc --noEmit`：PASS。
- `prisma validate`：PASS。
- `check-prisma-structure`、`check-migration-coverage`（88 張表）、`check-operating-command-fields`（364 項）、`check-operating-persistence`：PASS。
- `check-operating-commands`：44/44。
- `check-operating-runtime`：兩種資料模式、全部分頁，錯誤 0。
- `check-cashflow-faces`：72/72。
- `check-contract-cashflow`：48/48。
- **`check-fin`：43/43**，涵蓋：
  - 異常 A1、A3（含 1 萬元門檻）、A4、A5、A9。
  - 說明存進月結紀錄、寄件批次、401 數字與差異原因。
  - CSV 進項（含作廢）、XLSX 銷項（只有含稅時拆 5%）、重複匯入略過、建議配對與稅額、建議用途。
  - 完成度 50%、收款 50%、人力成本 4,000（10 小時）、產品線。
  - 紙本沒寄出前不能鎖帳；鎖帳產生 v1；重封產生 v2，v1 不變。
  - 報告頁沒有色碼；銀行版草稿有浮水印，核准後匯出；政府版；成員看到邊界說明。
- `check-journal-ai`：90/90（含 FIN1～FIN5）。
- `check-tool-library-runner`：PASS。
- tsx 在這台機器把 `.ts` 當 CJS 跑，遇到 top-level await 會失敗，所以上面的 `.ts` 腳本都是暫時複製成 `.mts` 執行，執行完已刪除。
- **原本就失敗、和這次無關**（在未修改的 main 上跑結果相同）：
  - `check-journal-space-switch`：7/9。
  - `check-reply-jump`：21/22。
  - `check-operating-canvas`：「新增…應該開啟抽屜」。
- **拋棄式本機 Postgres**（port 5547），`ops:proof:migrate` 套用 `20261205090000_fin_credibility` 成功：
  - 負責人在真實資料庫模式下的月結：挑出 A1、A3、A5、A10、A11；回答 A1、標記 2 張紙本寄出、填 401 → DB 的 `findings`、`mailing.batches`、`vat` 都正確。
  - 發票：用 API 寫入一張進項 → 畫面出現建議配對 → 確認 → DB 的 `matched_ref=TXN-F2`，交易的 `tax_amount=400`。
  - 快照：建立 v1 → 改寫回 forbidden、刪除回 forbidden、附加 v2 成功。
  - 成員：寫發票 forbidden；改月結 forbidden；開金流助理回 409「金流助理只有負責人能用」；報告分頁顯示邊界說明。
  - 報告分頁的截圖已確認。

## Risks / Not Done

- **Simpany 實際的匯出檔還沒拿來測**。解析器依欄名比對，對不上時會明確報錯。第一次匯入時要看結果。
- 401 是手動填數字，沒有解析 PDF。
- 報告的 PDF 是瀏覽器列印出來的，不是伺服器端產生的檔案，也沒有存進 R2。
- 成員的瀏覽器仍然會收到全部的交易、薪資試算、出勤與發票資料（store 沒有依席位過濾）。畫面與寫入都有擋，但資料本身拿得到。這是原本就存在的問題，要另開任務在讀取端過濾。
- 銀行明細的寫入（`applyBankEntry`）原本就沒有檢查負責人身分；這次沒改。
- 第一次用金流助理時，要先有封帳快照；過去已經封帳的月份沒有快照，要解鎖再鎖一次才會產生。

## Deployment

2026-12-05 推上 main（`2b853ae607`），Vercel Production 部署成功。

- 正式 DB 的 `migrate status` 回報 26 個 migration、schema up to date。
- 正式站未登入探測：頁面 307，commands API 與 AI sessions API 都是 401。
- 正式站登入後的畫面還沒有人實際看過。

## Next Decision

推上 main。Vercel 的 build 會跑 `prisma migrate deploy`，套用這次的 migration。部署後，由 Owner 照 PBK-003 走一次 11 月的封帳，並匯入 Simpany 的真實匯出檔。
