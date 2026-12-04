# 營運工作台精簡化 第 2 輪（PLN-077 · RES-045 §7 · 提案 B2）— 2026-12-05

## 任務
Owner：推上 main；B 全部照建議做；每個路徑看一遍後綜合規劃介面、再更新個別介面；公司與個人一起優化，可大改，經三提案決定後實作；一律直接推 main。

## 決定
三提案 A2／B2／C2，選 **B2 一個工作台**（RES-045 §7.2）。

## 產品變化
- 公司側欄 6 個模組：容量 → 營運分頁、承諾 → 專案總表分頁、文件庫 → 專案總表按鈕、通知鈴 → 訊號 · 待處理、AI 團隊 → 新對話選助理
- 共用元件規則：一層框、統計列一個框、說明框只留警告、說明句移除、單一分頁不顯示分頁列
- 個人空間私人日誌**真的保存**（之前資料庫模式下不保存）；側欄接上「工作」
- Next 舊站：登入落點改為工作台；mock 與 readiness 路由導回工作台；`/work` 只留標題、主要動作與清單

## 驗證
| 項目 | 結果 |
|---|---|
| `tsc --noEmit` | 0 錯誤 |
| `prisma validate`、migration coverage（88 表） | 通過 |
| `check-operating-persistence`、`check-operating-command-fields` 364、`check-operating-commands` 44、`check-journal-autosave-merge` 10/10、`check-journal-ai` 90/90、`check-contract-cashflow` 48/48、`check-cashflow-faces` 72/72、`check-audit-trail` 33/33 | 通過 |
| `pnpm build` | 通過（第 2 輪第一批與最終各一次） |
| 拋棄式 DB 瀏覽器實測 | 私人日誌打字 → `operating_journal_entries` 多一列 `visibility=private`，與同一天的 company 列並存；重新整理後團隊日誌看不到私人內容、個人空間只看到私人內容 |
| showcase 逐路徑量測 | 巢狀框：日誌回顧 10→0（內嵌物件改底色）、訊號 7→0（候選與請求改列）、金流專案洞察與合約金流 4→0；說明句由開頭比對移除 |
| 第二個席位讀取 | 以 Lily 的 profile 呼叫 `loadOperatingStore`：`privateJournal` 空、整份資料不含「private line one」、對方團隊日誌在 `journalPeer` |
| 舊路由 | `/dashboard` 等導回 `/company/operating`；`/work`、`/api/*`、`/company/operating` 不受影響（子代理以 Next 路徑比對與 curl 驗證） |

## 風險
- migration `20261205120000_private_journal_book` 會在部署時套用到正式庫：只放寬唯一鍵，既有列全部符合。回滾時若已有同一天的 private 與 company 兩列，舊唯一鍵會建不起來，要先處理那些列
- 沒有席位的帳號登入後會停在「沒有營運工作台席位」，只能去 `/work`
- `/work/[projectId]` 只做了型別檢查，沒有在瀏覽器裡開過（拋棄式 DB 沒有專案）

## 下一步
SSOT-5（Drive 上傳逾時與取消、`wire()` 全掃）、SSOT-6（同一天逐區塊合併）、SSOT-7（既有失敗的檢查）；Next 舊頁確認沒人需要後刪除程式。
