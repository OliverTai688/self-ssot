# GD-6a 資料庫每日備份＋GD-2 專案 ↔ 雲端資料夾與機密等級（RES-043）

- 日期：2026-12-05
- 觸發：GD-1 完成後，Owner 說「都做」：資料庫每日備份（GD-6a）與專案對應雲端（GD-2）兩個都做
- 分支：`claude/drive-vault`

## 1. GD-6a 資料庫每日備份

| 項目 | 內容 |
|---|---|
| 排程 | `.github/workflows/db-backup.yml`，每天台灣時間 02:30，也可以手動觸發 |
| 流程 | `pg_dump --schema=public`（postgres:17 容器，正式庫是 PG 17.6）→ 還原到 Actions 裡臨時的 PG17 → 每張表的筆數要落在 dump 前後兩次計數之間 → age 公鑰加密 → 上傳 `backup/db/YYYY/MM/<時間>.pgc.age` 與 manifest → 從 R2 讀回比對 sha256 |
| 金鑰 | age 1.4 後量子金鑰。私鑰只在 Owner 電腦 `~/.config/personal-os/db-backup-age-key.txt`；GitHub 只有公鑰 variable。CI 用官方 age 1.4.0 釋出檔，釘住 sha256 |
| 公開 repo | `OliverTai688/self-ssot` 是公開的，Actions 紀錄任何人都看得到，所以只印摘要，不印表名、資料或連線字串 |
| 設定 | `scripts/setup-db-backup.sh`（Owner 執行）：裝 age、產生金鑰、從 `.env.local` 設 5 個 secrets 與 1 個 variable |
| 演練 | `scripts/restore-drill.sh`（Owner 每月執行）：下載最新備份 → 比對 sha256 → 私鑰解密 → 還原到本機 PG17 容器 → 表數與總筆數對照 manifest |
| 保留鎖 | Cloudflare 規則 `db-backup-90d`，前綴 `backup/db/`，90 天 |

本機演練找出兩個還原細節，已寫進 workflow：
- `--schema=public` 不會匯出擴充。所以要先建 `btree_gist`（建在 public，`occasions` 的排他索引要用），以及 `pgcrypto`、`uuid-ossp`（建在 extensions）。
- dump 自帶 `CREATE SCHEMA public`，用 `pg_restore -L` 從還原清單略過。

**驗證：**
- 本機拋棄式 Postgres 演練：88/88 張表還原。dump 當下插入一筆不會誤判；故意竄改筆數會被抓到。
- 第一次執行（run 47388409846）：dump 1.1 MB，還原驗證 89 張表、8,425 筆通過。加密失敗，因為 Ubuntu 套件的舊版 age 不認得 `age1pq` 後量子公鑰；改裝 age 1.4.0（`981096629e`）。
- 第二次執行（run 47388877144）：**成功**。還原驗證 89 張表、8,429 筆；上傳 `backup/db/2026/12/2026-12-04T173807Z.pgc.age`（1,133,925 bytes）；讀回比對 sha256 一致。
- 保留鎖：`backup/db/_lock-probe/…` 刪除被拒（`ObjectLockedByBucketPolicy`）。保險庫的 365 天鎖也再確認一次，刪除照樣被拒。

**過程中的錯誤（如實記錄）：** agent 用 `run_in_terminal` 替 Owner 啟動 `setup-db-backup.sh`。這支腳本不需要輸入，所以在中止前已經做了三件事：用 Homebrew 裝了 age、產生了金鑰、設了 1 個 secret（`BACKUP_DATABASE_URL`）。這違反「憑證不由 agent 轉存」的規則。中止後已告知 Owner，Owner 自己重跑腳本完成全部設定，也覆蓋了那一個 secret。之後凡是會寫入憑證的腳本，一律由 Owner 自己在終端機執行。

**待 Owner：**
- 把私鑰存一份到密碼管理器。
- 跑一次 `bash ../self-stucture-v1-drive-vault/scripts/restore-drill.sh`，確認私鑰真的解得開。

## 2. GD-2 專案 ↔ 雲端資料夾與機密等級

這一輪**不改任何人看得到什麼**。雲端檔案仍然只有 Owner 席位讀得到。依專案權限與機密等級開放給成員是 GD-2b，要等 Owner 指定 REF-003 畫面並核准。

| 項目 | 內容 |
|---|---|
| Migration | `20261205100000_drive_project_links`（純新增）：新表 `project_drive_links`（PROPOSED／CONFIRMED／REJECTED，AUTO／HUMAN，role，score，reason）；`operating_assets` 加 `sensitivity`、`sensitivity_source`、`sensitivity_reason` |
| 機密等級 | `src/lib/drive/drive-sensitivity.ts`：依從根到檔案的資料夾名稱與**原始**檔名取最高等級。機密是財務、獎金、股東、人事，以及全形或半形的 `＄＄＄`；內部是報價、合約、合作、NDA、MOU。人工設定（`human`）不被覆蓋。每輪同步有變動時自動重算 |
| 對應提案 | `src/lib/drive/drive-project-match.ts`：<br>• `legacyFolderNo` 對 `0_工作區/NN.`；在封存資料夾底下的配給已結案的專案。<br>• 根目錄 `[ PROJECT ]` 資料夾和含「共用」的資料夾，用名稱相似度比對（Dice 與重疊係數平均，門檻 0.3）。<br>• 每個資料夾最多配給一個專案。 |
| 服務與 CLI | `src/lib/services/drive-projects.service.ts`；`pnpm ops:drive-vault -- --classify`、`--propose-links`、`--list-links`、`--confirm-links`、`--reject-links`、`--add-link` |

**用正式資料只讀預覽的結果（修正全形 ＄ 之前）：**
- 14 筆依編號、5 筆依名稱。
- 機密等級：一般 383、內部 85、機密 7。修正後財務試算表也會標成機密。
- 雲端有、系統沒有對應專案的資料夾 16 個：13～15 號、`人資系統`、`誠問AI`、`記憶力課程`、`音樂商城`、`BNI成長系統計算`、三個共用資料夾等。
- 名稱相似但沒過門檻的：`幸福產業CRM - 文齡`、`AI公司登記導入 - 又帆`、`AI導入 - 泓睿`。這些用 `--add-link` 讓 Owner 決定。

**驗證：** `ops:drive-vault:check` 77/77（新增機密等級 9 項、比對 12 項，用實際的資料夾名稱）；`ops:drive-vault:proof` 67/67（新增：報價單資料夾的檔標成內部、每個檔都有等級、人工設定不被覆蓋）；`tsc` 0；eslint 0；`pnpm build` 通過。

## 3. 對應

- RES-043 §7（備份與還原集中在 R2）、§8.3（機密等級）、§10 GD-2、GD-6a。
- NANDA：沒有新增 AI 工具；`kb.*` 屬於 GD-3，屆時依 `sensitivity` 過濾。

## 4. 下一步

1. Owner 確認對應提案（`--confirm-links`），並決定未對應的 16 個資料夾：連到既有專案（`--add-link`），或之後建新專案。
2. GD-2b：依專案權限與機密等級開放給成員，加上專案頁的「雲端資料夾」區塊。需要 Owner 指定 REF-003 畫面 ID。
3. GD-1b：補備份那 3 份超過匯出上限的大型 Google 文件。
