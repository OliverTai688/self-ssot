# GD-1 公司雲端連線＋文件登記簿＋R2 保險庫（RES-043）

- 日期：2026-12-04
- 觸發：Owner 對 RES-043 §11「照建議採納」，接著指示「開始 GD-1」
- 分支：`claude/drive-vault`（worktree `self-stucture-v1-drive-vault`，從 `origin/main` `0de9522138` 切出）
- 狀態：**已部署（2026-12-04，`c667d5809b`，Vercel Production success）**：正式庫 migration `20261204090000_drive_vault` 已套用，`migrate status` up to date；未登入打 `/api/drive/status`、`/api/drive/oauth/start` 都回 401；`/api/cron/drive-sync` 不帶或帶錯 Bearer 都回 401；`/privacy` 200；`pnpm ops:drive-vault -- --status` 回報尚未連線、0 筆。
- 授權：第一次誤選 Owner 個人帳號，改為只接受團隊帳號（`a8a887fe20`，login_hint＋回呼比對），Owner 以團隊帳號重新授權。
- **第一次完整抓取（2026-12-05，團隊帳號 team.yzedtech@gmail.com）**：146 個資料夾、477 個檔；472 個存進 R2、3 個超過 Google 匯出 10 MB 上限（宣傳片分鏡初步規劃、未來履歷書文件專區、Sitemap）、2 個捷徑略過，0 錯誤，21.5 分鐘。對帳通過：雲端 475＝登記 475，有保險庫版本 472，抽驗 20 個 sha256 全部相符。01:10 起排程增量同步接手（0 錯誤）。
- **R2 保留鎖（2026-12-05，Owner 確認）**：Cloudflare 主控台 bucket `self-ssot` 新增規則 `drive-vault-365d`，前綴 `operating/17b55404-f208-414b-bae5-598db92b0f05/vault/`，保留 365 天，已啟用。實測：保險庫內物件刪除、覆寫都被拒（`ObjectLockedByBucketPolicy`）；保險庫外照常可刪；設鎖後新增物件照常成功。測試物件 `vault/_lock-probe/2026-12-04T17-27-13-939Z`（10 bytes）會留 365 天。
- 還沒做：三份大型 Google 文件的備份（改用 exportLinks 或 PDF，另立工作）；§4.3 第 1 項（正式版未驗證的 token 7 天後是否仍有效）要等到 12/11 之後才能確認。

## 1. 這一輪做了什麼

| 項目 | 檔案 |
|---|---|
| Migration（全部 additive）：`OperatingAsset` 加 10 欄（雲端 ID、parent、MIME、連結、擁有者、版本、修改時間、移除時間、原始檔名、名稱來源）；新表 `operating_asset_versions`、`drive_connections`、`drive_folders` | `prisma/schema.prisma`、`prisma/migrations/20261204090000_drive_vault/` |
| refresh token 加密（AES-256-GCM，`v1.` 版本前綴） | `src/lib/crypto/secret-box.ts` |
| Drive REST 用戶端（**只讀**，7 個端點；不引入 googleapis 套件）＋OAuth 網址與換 token | `src/lib/drive/drive-api.ts` |
| 存檔規則：資料夾、下載、Google 文件匯出 docx/xlsx/pptx、表單不支援、捷徑略過、200 MiB 上限；卡片種類；保險庫 key；要不要重抓 | `src/lib/drive/drive-capture.ts` |
| 保險庫介面（只有 has／put／get，沒有刪除）：R2 版與本機資料夾版 | `src/lib/drive/vault-store.ts`、`src/lib/storage/r2-vault-store.ts` |
| 同步服務：完整抓取、增量同步（changes 游標、時間預算）、移除標記（資料夾移出範圍時整棵往下標）、同步租約、對帳 | `src/lib/services/drive-vault.service.ts` |
| 路由：`/api/drive/oauth/start`、`/api/drive/oauth/callback`、`/api/drive/status`（**只有 Owner 席位**）、`/api/cron/drive-sync`（`CRON_SECRET`） | `src/app/api/drive/**`、`src/app/api/cron/drive-sync/route.ts`、`src/lib/services/drive-route-actor.ts` |
| CLI：`--status`、`--dry-run`、`--full --apply`、`--incremental --apply`、`--reconcile` | `scripts/drive-vault-sync.ts`（`pnpm ops:drive-vault`） |
| 參考碼新增 `AST-DRV-…`；`nextRefSeq` 改為匯出 | `src/lib/ui-data/yuanzhan/operating-assets.ts`、`src/lib/services/operating-assets.service.ts` |

設計上的取捨：

- **保險庫 key** 是 `operating/{workspaceId}/vault/{assetId}/{sha256}`：
  - 同一份檔案內容沒變就不再存。
  - 內容相同的不同檔案各存一份，這樣 `operating_assets` 既有的 `(bucket, object_key)` 唯一約束不用改。
  - 放在 `operating/` 底下，既有的下載授權直接認得；R2 保留鎖之後只要鎖 `operating/{ws}/vault/` 這個前綴。
- **GD-2 權限做好之前，雲端檔案只有 Owner 席位看得到**（`space: personal`、`authorKey: yz`）。所以 Lily 的席位暫時看不到，GD-2 再依專案權限開放。
- **版本只新增**：版本表對資產的外鍵是 Restrict，有版本的資產不能被硬刪。
- **出錯時保守處理**：
  - 暫時性錯誤（網路、配額）不寫版本列，下一輪重試；太大和不支援才寫成永久狀態。
  - 完整抓取只要有一個檔出錯，就不做「沒看到＝已移除」的標記，游標也不前進，避免帶著缺口進入增量同步。
- **第一次完整抓取只由 CLI 執行**（沒有時間上限、人看著跑）；排程只做增量同步，而且只在完整抓取完成後才會動。

## 2. 驗證

| 指令 | 結果 |
|---|---|
| `pnpm exec tsc --noEmit --pretty false` | 0 錯誤 |
| `pnpm ops:drive-vault:check`（純函式） | **53/53**：加密往返、錯金鑰／竄改／格式錯都拒絕、各種檔案的存檔計畫、14 種 MIME 的卡片種類、保險庫 key 通過既有下載授權、重抓判斷 8 種情況、`AST-DRV` 參考碼、OAuth 網址帶 offline／consent／drive scope |
| `pnpm ops:drive-vault:proof`（本機拋棄式 Postgres＋假雲端樹＋本機保險庫） | **63/63**，見下 |
| `node scripts/check-migration-coverage.mjs` | 87 張表、68 個 enum 全部由 migration 建立 |
| 從頭重播所有 migration 到拋棄式資料庫，再和 schema 比對 | 新表、新欄位完全相符；唯一的差異是 13 個既有的 `*_workbench_ref_idx` 索引漂移，和本輪無關 |
| `pnpm ops:drive-vault -- --status`（對正式庫，唯讀） | 連得上正式庫，回報 `drive_connections` 不存在，符合預期（migration 還沒部署） |
| `pnpm build` | 通過；新增 `ƒ /api/cron/drive-sync`、`ƒ /api/drive/oauth/callback`、`ƒ /api/drive/oauth/start`、`ƒ /api/drive/status` |

假雲端樹是 `2_2026 Projects` 的縮小版：專案資料夾、`與Lily的合作專案`、`0_工作區`、報價單資料夾，加上 Lily 擁有的檔案、內容重複的兩個檔、Google 文件、匯出超過 10MB 的文件、表單、捷徑、300 MB 影片，以及範圍外的資料夾。實證的十段如下：

1. **連線**：token 只以密文存，解得回原本的值；狀態路由的輸出不含任何 token 欄位。
2. **租約**：第二個同步搶不到租約，釋放後才搶得到。
3. **順序**：還沒做完整抓取，增量同步一律拒絕。
4. **完整抓取**：
   - 6 個資料夾、9 個檔被登記：6 個存進保險庫，2 個太大，1 個不支援；捷徑和範圍外的檔都沒有登記。
   - 參考碼都是 `AST-DRV` 而且不重複，原始檔名等於雲端檔名。
   - 每個存進去的檔，sha256 都和保險庫裡的 bytes 相符。
   - Google 文件存成 docx；內容相同的兩個檔各存一份；Lily 是擁有者的檔有記下擁有者；太大的檔沒有被下載。
5. **重跑完整抓取**：沒有下載任何檔、沒有新版本，也沒有誤標移除。
6. **增量同步**：
   - 內容改了：多一版，第 1 版的 bytes 還在，登記指向最新版。
   - 只改檔名：不多存一版，顯示名稱跟著雲端改，原始檔名不變。
   - 丟進垃圾桶：標記為已移除，保險庫裡還在。
   - 整個 `0_工作區` 移出範圍：底下的檔和子資料夾都標記為已移除。
   - 整個資料夾搬進範圍：裡面的檔被登記。
   - 範圍外的變動：不登記。
   - 游標前進到最後。
7. **從垃圾桶救回**：取消移除標記，不多一版。
8. **時間預算用完**：游標不前進，下一輪補上。
9. **對帳**：有備份的加上沒備份的等於登記數，抽驗全部相符。
10. **只新增**：有版本的資產不能被硬刪。

結束後拋棄式資料庫裡這四張表都是 0 列。

## 3. 對應

- **RES-043**：§3（一本登記簿、兩個存放處）、§3.3（原始檔名）、§4.2（一條公司連線）、§7.1（保險庫、只新增）、§10 GD-1。
- **PLN-060 GD-1** 的驗收中，「§4.3 四項實測」和「雲端數＝登記數＝有保險庫版本的數量」要等連上正式雲端才能跑。實際的指令是 `--dry-run` → `--full --apply` → `--reconcile`。

## 4. NANDA／AgentFacts-lite

這一輪沒有新增 AI 工具；公司 AI 還讀不到雲端檔案，`kb.*` 屬於 GD-3。`externalRegisterable` 仍為 `false`。

## 5. 外部來源

- Google Drive API：[changes](https://developers.google.com/workspace/drive/api/guides/manage-changes)、[files（version、md5Checksum）](https://developers.google.com/workspace/drive/api/reference/rest/v3/files)、[files.export 10 MB](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/export)、[export 格式](https://developers.google.com/workspace/drive/api/guides/ref-export-formats)
- OAuth：[refresh token 與 offline access](https://developers.google.com/identity/protocols/oauth2#expiration)
- R2：[Bucket locks](https://developers.cloudflare.com/r2/buckets/bucket-locks/)

## 6. 部署前還缺什麼

1. **GCP**：專案 `spatial-flag-417210`（改名為 Personal OS Drive），由 agent 代操作，Owner 同意。
   - 已完成：Drive API 啟用；同意畫面（外部；使用者資料政策由 Owner 自己勾選）；`drive` 受限 scope；測試使用者 team.yzedtech@gmail.com；網頁 OAuth 用戶端（兩個重新導向網址）。用戶端密鑰顯示在建立後的對話框，agent 沒有讀取、沒有截圖。
   - **隱私權政策**：Owner 審閱草稿後說「照這樣做」。`/privacy` 頁已推上 main（`d5511b31f3`，分支 `claude/privacy-page`）。品牌頁已填首頁、隱私權政策網址與授權網域 `yzedtech.com`。正式站 `/privacy` 不登入即回 200 後，應用程式已**發布成正式版**（狀態「實際運作中」，沒有送驗證，上限 100 位使用者）。授權時會出現「未驗證的應用程式」警告，點「進階」→「繼續」即可。
   - 用戶端密鑰的對話框在 agent 切換頁面時被關掉了。Owner 如果沒有複製到，到「用戶端」頁面點這個用戶端，新增一組密鑰即可。
2. **Vercel 環境變數（Production）**：
   - `GOOGLE_DRIVE_CLIENT_ID`
   - `GOOGLE_DRIVE_CLIENT_SECRET`
   - `DRIVE_TOKEN_ENCRYPTION_KEY`（`openssl rand -base64 32`）
   
   本機 `.env.local` 也要同一組，CLI 才解得開 token。**金鑰要兩邊一致**，否則 CLI 解不開伺服器存的 token。
3. **`CRON_SECRET` 不要刪**：JAI-S6b 的紀錄說它「可以刪掉」，現在 `/api/cron/drive-sync` 會用到它。
4. **排程頻率**：已查 Vercel，團隊是 **Pro** 方案，`vercel.json` 加上 `/api/cron/drive-sync` 每 10 分鐘一次（`*/10 * * * *`）。第一次完整抓取完成前，排程每次只會回 `initial_crawl_required`，不做任何事。
5. **部署順序**：push → Vercel 跑 `migrate deploy` → Owner 打開 `/api/drive/oauth/start` 授權團隊帳號 → `pnpm ops:drive-vault -- --dry-run` → Owner 同意後 `--full --apply` → `--reconcile` → 通過後才設 R2 保留鎖（Q-B），同時把 cron 加回去。

## 7. 風險與下一步

- **連線授權的身分**：授權時要用團隊帳號（edtech YZ）登入 Google，不是 Owner 個人帳號，否則看到的雲端範圍不同。callback 會先確認讀得到根資料夾。
- **共用檔案的 changes 回報**：`changes.list` 對「別人擁有、分享給團隊帳號」的檔案（Lily 的）是否照樣回報變動，要在正式雲端實測。如果漏報，對策是定期重跑 `--full` 當對帳。這一項加進 RES-043 §4.3 的實測清單。
- **下一步**：Owner 完成 §6 第 1、2 項後，部署並跑第一次完整抓取。程式上的下一個切片是 GD-6a（資料庫每日備份到 R2），它和 GD-1 的正式化互不影響。
