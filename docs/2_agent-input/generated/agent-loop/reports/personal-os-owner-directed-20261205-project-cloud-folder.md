# 專案頁的雲端資料夾（RES-047，UI-088 提案 C）

- 日期：2026-12-05
- 觸發：Owner 看了三個提案後選 C，並要求在專案頁也能新增、編輯、管理雲端，同步到 R2 與 Google 雲端
- 分支：`claude/drive-vault`
- 研究與決定：`docs/07_research-and-design/RES-047_project-page-cloud-folder-surface-research.md`（需求評分 74，四輪研究，D1～D5）
- 提案稿：https://claude.ai/artifact/GC1LRh7qQ275MjrgQ4cMt8

## 1. 做了什麼

| 項目 | 內容 |
|---|---|
| 資料 | 21 個專案改成對應重組後的專案資料夾（role MAIN、CONFIRMED）。舊對應都已經是空殼，28 筆標成 SUPERSEDED，紀錄保留 |
| 服務 | `src/lib/services/drive-cloud.service.ts`：<br>• 範圍：已確認對應的子樹<br>• 客戶共用判斷：資料夾名稱，或重組時整個搬到專案正下方、名稱沒改的資料夾，往下延伸<br>• 讀：樹、檔、紀錄<br>• 寫：`create_folder`、`rename`、`move`、`archive`、`upload_start`、`upload_finish` |
| 權限 | `resolveDriveMember`：只有 `yz`、`lily` 席位，資料來源要是 database，工作區由伺服器解析，前端送 workspaceId 回 400 |
| BFF | `/api/company/operating/drive/cloud`（GET、POST） |
| 上傳 | 先傳 Google，再備份 R2：<br>1. 伺服器開可續傳工作階段（帶 Origin）<br>2. 瀏覽器直接 PUT 到 Google<br>3. `upload_finish` 確認範圍，立刻登記並存入 R2（`captureOneDriveFile`） |
| 畫面 | `pm-cloud.source.js`、`pm-cloud.css`：<br>• 「雲端資料夾｜系統上傳」切換，原本的系統資料夾樹保留<br>• 資料夾樹、檔案表（AI 名稱主、原始檔名輔、等級）<br>• 右側檔案資訊與「備份與處理紀錄」<br>• 動作：資料夾、上傳、在雲端開啟、改名、搬移、封存 |
| 圖示 | 用 `source-patches.mjs` 補上 lucide 的 folder、folderPlus、upload、users、archive、external。folder 以前就有被引用，但不在圖示表裡，畫出來一直是空白 |
| 稽核 | 每個寫入一列 `drive_actions`（batchId `ui-YYYYMMDD`），註明是哪個席位在專案頁操作；自動建立的 `_封存` 也記 |

## 2. 安全邊界

- 不能刪除：「封存」是搬到專案資料夾裡的 `_封存`。
- 不改共用設定。
- 專案資料夾本身不能改名或搬移，也不能把資料夾搬進自己底下。
- 對客戶共用資料夾的寫入，沒帶 `confirmShared` 時伺服器回 409；畫面跳確認，按取消就不送。
- 範圍外的 id 一律回 404，不透露東西在別的專案。

## 3. 驗證

| 指令／實測 | 結果 |
|---|---|
| `pnpm ops:drive-cloud:proof`（假雲端＋本機拋棄式 PG） | 33/33。涵蓋：範圍只含這個專案、共用標記、不露 email、範圍外 not_found、根不能搬、不能搬進自己底下、建資料夾與同名擋下、改名補副檔名、手動名稱不被同步覆蓋、搬移一致、共用沒確認就擋且雲端沒動、確認後可改、上傳到共用要確認、封存建 `_封存` 且沿用、`_封存` 本身不能封存、每個寫入都有稽核、檔案紀錄、上傳工作階段與完成後備份、範圍外的上傳不登記、同步不誤標 |
| vault／reorg／naming 實證 | 79/79、59/59、41/41 |
| `pnpm ops:check` | 通過。`check-drive-upload-cancel` 改成先切到「系統上傳」：分頁預設改成雲端資料夾，這是預期的變化 |
| `tsc`、`pnpm build` | 0 錯誤、通過 |
| 本機瀏覽器對正式資料（mock 登入、Owner 席位） | 商會專案：11 個資料夾、12 個檔，共用資料夾有標記；右側資訊顯示兩次 R2 備份；共用檔改名跳出確認，按取消後沒有第二次請求 |
| Google 跨來源上傳探測 | 開工作階段 200；瀏覽器 PUT 查詢進度回 308，沒有被跨來源規則擋下，也沒有建立檔案 |

**未驗證**：正式環境還沒有真的從頁面上傳、建資料夾、搬移或封存（這些會改到公司雲端）。第一次真實使用後要看雲端、R2 與稽核三邊是否一致。
