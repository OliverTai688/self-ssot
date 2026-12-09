# 雙線並行與省 token 規則（2026-12-06 Owner：「全部套用」）

## 四條線（2026-12-06 Owner：開 C 線；再開 D 線專做外殼與介面對齊）

| 線 | worktree | 分支 | 示範站 | DB 模式 dev | 拋棄式 DB | 輪次 |
|---|---|---|---|---|---|---|
| A | `/Users/pzps0964713/Documents/github/self-stucture-v1-decisions` | `claude/owner-decisions` | `node scripts/start-yuanzhan-ui-preview.mjs showcase 3013 --sync` → 3013 | 3014 | `ssot_fix` | 11（專案）→ 21、36、22（營運，從 C 線移來）→ 23（實況訪談） |
| B | `/Users/pzps0964713/Documents/github/self-stucture-v1-decisions-b` | `claude/owner-decisions-b` | `TMPDIR=/private/tmp/claude-501/yzb node scripts/start-yuanzhan-ui-preview.mjs showcase 3015`（同步加 `--sync`）→ 3015 | 3016 | `ssot_fix_b` | 13、14、15（金流） |
| C | `/Users/pzps0964713/Documents/github/self-stucture-v1-decisions-c` | `claude/owner-decisions-c` | `TMPDIR=/private/tmp/claude-501/yzcc node scripts/start-yuanzhan-ui-preview.mjs showcase 3019`（同步加 `--sync`）→ 3019 | 3020 | `ssot_fix_c` | 19（AI 記憶）→ 39（可見性集中關卡）→ 20、35（AI） |
| D | `/Users/pzps0964713/Documents/github/self-stucture-v1-decisions-d` | `claude/owner-decisions-d` | `TMPDIR=/private/tmp/claude-501/yzd node scripts/start-yuanzhan-ui-preview.mjs showcase 3021`（同步加 `--sync`）→ 3021 | 3022 | `ssot_fix_d` | 24（BLOCKED）→ 33（全域外殼重做，已上線）→ 27（日誌對照修正）→ 25（設定與其他全域） |
| E | `/Users/pzps0964713/Documents/github/self-stucture-v1-decisions-e` | `claude/owner-decisions-e` | `TMPDIR=/private/tmp/claude-501/yze node scripts/start-yuanzhan-ui-preview.mjs showcase 3026` → 3026 | 3027 | `ssot_fix_e` | 32（成員與席位） |
| F | `/Users/pzps0964713/Documents/github/self-stucture-v1-decisions-f` | `claude/owner-decisions-f` | `TMPDIR=/private/tmp/claude-501/yzf node scripts/start-yuanzhan-ui-preview.mjs showcase 3028` → 3028 | 3029 | `ssot_fix_f` | 23（實況訪談） |

- 第 23 輪（實況訪談）等營運（C）與 AI（B）都做完再排；第 26 輪全站驗收最後跑，三條線都完成才開始。
- P-19 只在第 15 輪做（第 11 輪跳過）；第 15 輪要等 A 線第 11 輪推上 main 後才開始，否則 B 線先做 18（AI）。
- 每條線每次只有一輪在跑；各線各自「實作 → 驗證」。同時跑的實作或驗證 agent 以四條線各一個為上限；build 錯開。
- 檔案歸屬：A 線改 pm-*；D 線改全域外殼（source-patches.mjs、css-token-patches.mjs、additions.css、extensions.source.js 的全域部分、ssot-ui.*）與 journal-*；B 線改 finance-*／cashflow-*；C 線改 signal-*、replies.*、operating-master.*，以及 AI 相關（ai-inspector、operating-ai*、personal-ai、journal-ai 的伺服器端）。需要動別線檔案時只追加、並在回報寫出來。
- `pnpm build` 很吃資源：三線同時 build 明顯變慢時，主 agent 錯開派工。
- **只有主 agent commit／push，一次推一條**：先 `git pull --rebase origin main`；衝突在 `runtime.js`／`styles.ts` 一律取任一邊後 `node scripts/generate-yuanzhan-v5.mjs` 重產；`package.json` 的 `ops:check`、generator 載入清單、`company-theme.ts` 兩邊都保留；rebase 後重跑 `mech.sh`，MECH: PASS 才推。
- 實作與驗證 agent **不得改** `state.json`（正本在 scratchpad `loopkit/state.master.json`，推送時由主 agent 用 `sync_docs.sh` 放進 worktree）、`PLN-060`、`PLN-061`、`RPT-007`、這份 loop 文件；共用檔（generator 載入清單、`package.json`、`company-theme.ts`、`ssot-ui.*`）只能「追加」，不改既有內容。

## 省 token

1. 每輪開始前主 agent 跑 `python3 loopkit/slice.py <worktree> <輪次> loopkit/slices/round-<N>.json`，兩個 agent 只讀這個片段與裡面列的新版圖，不讀整份模組 JSON。
2. 機械檢查一支腳本：`loopkit/mech.sh <worktree> <標籤> [DB]`，只印摘要與 `MECH: PASS|FAIL`；完整記錄在 `scratchpad/mech/<標籤>/`，需要時再看尾段。實作 agent 交件前跑一次（標籤 `r<N>-impl`），驗證 agent 自己再跑一次（標籤 `r<N>-verify`）。
3. 實作 agent 交件前必須做完「自我檢查清單」（IMPL 附錄），把過去被驗證打回的錯誤類型在實作階段就抓掉。

## 與 after 圖一致（2026-12-06 Owner：「做好的和還沒做好的都要加上跟新版的介面比對」）

- 規則：`loopkit/FIDELITY.md`。實作 agent 交件前自己並排對照；驗證 agent 的判定檔必有 `fidelity` 欄位，「結構」「元素」差異是 blocking。
- 已上線的第 1～8 輪：在停在 main 的稽核示範站（worktree `self-stucture-v1-audit`，3017，`TMPDIR=/private/tmp/claude-501/yzc`）全部重新對照，清單在 `scratchpad/fidelity/`。日誌的差異由第 27 輪（A 線，排在第 9 輪後）修；O／P／S／F 的差異併進各模組下一輪（第 10、13、16、21 輪）。

- 第 24 輪（全域外殼）推上 main 之前，各輪 after 對照的「共用外殼」差異（頂列、模組大標題、分頁列、麵包屑）先記 non_blocking；推上之後就算 blocking。

- 新功能盤點：`scratchpad/fidelity/new-capabilities.json`／`.md` 列出 after 提到、專案原本沒有的能力，對應到輪次；沒對應到的由主 agent 新增輪次。
- **migration 時間戳**：各線同日新增 migration 會撞號（第 13 與 16 輪都用了 20261206150000）。新 migration 的時間戳必須大於 origin/main 上最後一個 migration，且各線用不同的小時：A 用 xx10、B 用 xx20、C 用 xx30、D 用 xx40 分鐘（例如 20261206211000）。主 agent 推送前檢查。
- **Vercel build 記憶體**（2026-12-06）：第 18 輪推上後 build OOM（runtime.js ≈2.46MB）。已在 `next.config.ts` 設 `memoryBasedWorkersCount: true`、`cpus: 1`（cpus 2 仍 OOM）。各線 rebase 時保留這兩行；之後若再 OOM，先看 runtime.js 大小，考慮把 v5 工作台拆成動態載入。
- **預覽分支也會對正式庫跑 `prisma migrate deploy`**（Vercel 預覽與正式共用 DATABASE_URL）。**不要把含新 migration、尚未驗證的分支推到 GitHub**；只推 main（驗證過）或不含 migration 的測試分支。
- 部署確認後要看 Vercel 狀態是 success；failure 時用 `vercel inspect <dpl> --logs` 查，migration 可能已套用但程式沒上線。

## 加速調整（2026-12-06 Owner：「可以而且用 vercel build 不用在本地 build」）

- 實作 agent 交件前：`MECH_SKIP_BUILD=1 loopkit/mech.sh ...`（或 `loopkit/ci-check.sh <worktree> <標籤>` 在 GitHub Actions 約 2 分鐘跑完全部檢查＋roundtrip＋Vercel 預覽 build）（不跑本機 build），並做自我檢查第 12 項（API 攻擊面與 DB 實測）。
- Vercel 預覽 build（`loopkit/vbuild.sh`）需要把未驗證程式推到暫時分支，**被 auto mode 權限擋下，暫停使用**，等 Owner 決定是否加權限規則。目前：實作 agent 用 `MECH_SKIP_BUILD=1`，驗證 agent 跑完整 mech（本機 build，已加鎖、同時只一個）。
- 若一定要本機 build，mech.sh 已加鎖，四條線同時只會有一個 build。
- 一輪最多 5 個介面，大輪已拆（15→15／34、20→20／35、21→21／36、25→25／37、27→27／38）。

## 第一次驗證就過（2026-12-06 Owner：「四項都做」）

1. **驗證清單前移**：主 agent 派實作時，把這輪要給驗證 agent 的「特別查」清單一起給實作 agent（實作 agent 交件前逐條自查並在回報對應）。
2. **品質探針**（`scripts/probes/`，工具 agent 製作中）：隱私探針（標記字串）、守門一致探針、版面探針（五種寬度＋檢查器開）、斷言守衛（與 main 比舊斷言）。完成後實作與驗證都必跑。
3. **base 檢查**：mech.sh 會檢查 HEAD 是否包含最新 origin/main、新 migration 時間戳是否大於 main 上最大的；不符就 MECH: FAIL。
4. **先修誤報檢查**：check-journal-desk（K 依真實時鐘、B 書寫區重建時序）、check-journal-objects（游標）、check-finance-rhythm（Tab 焦點）、check-ssot-ui（@ 提及）由工具 agent 一併穩定化（只改測試，不放寬斷言）。

## 推送與開工（2026-12-06 Owner：「照建議做」）
- **推送一律用 `loopkit/land.sh <worktree> <輪次> <拋棄式DB> <commit訊息檔> <紀錄JSON>`**：commit → rebase（只追加衝突自動解）→ migration 自動改名 → 重產 → mech（逐支 ops，已知誤報見 `loopkit/known-flaky.txt`）→ Vercel 預覽 build → 紀錄 → push → 等部署。
- **開工前先列設計疑點**：實作 agent 第一步只讀不寫，回報「這輪的設計疑點／after 與決定的矛盾」（沒有就寫「無」）後停止；主 agent 一次問 Owner 或依規則決定後，再請它開工。

## 再加速（2026-12-06 Owner：「還可不可以更快」）
- 不互相依賴的輪次另開線（E：第 32 輪；F：第 23 輪），各自獨立 worktree／DB／port。migration 分鐘：E 用 xx50、F 用 xx55（land.sh 推送時仍會自動排到 main 之後）。
- `loopkit/dbmode.sh <worktree> <port> <DB> [start|stop]` 一行起 DB 模式伺服器。
- 驗證分級：只改畫面的輪次走輕量驗證（after 對照＋版面探針＋mech）；動到伺服器、權限、資料表的輪次照完整驗證。

## 驗證拆兩半並行（2026-12-06 Owner：「兩項都套用」）
- 每輪交件後同時派兩個驗證 agent，**兩個都 PASS 才推**：
  - **安全驗證**（維持現行模型）：三種身分直接打 API、DB 實測與重新整理、權限與守門一致、migration、隱私探針、對外發送預設關閉、既有斷言是否放寬、套到最新 main 的 tsc／ops。
  - **畫面驗證**（`model: sonnet`）：after 並排對照（FIDELITY.md）與多出評估、五種寬度（負責人與成員）、版面探針、functions_kept 逐項點得到、示範站 pageerror／console。
- 兩邊判定檔分開：`verify/round-<N>-sec.json`、`verify/round-<N>-ui.json`。
- 修正範圍很窄（只動畫面或只動一處）的複驗，由對應那一半複驗即可；畫面類複驗用 sonnet。
- 實作、安全驗證、碰權限／金流／AI 的工作維持現行模型。

## Owner 優先（2026-12-06）：營運與日誌先上線
- A 線：11 → 21 → 36 → 22（營運）。D 線：27 → 38（日誌）→ 25 → 37。C 線：19 → 39（可見性關卡，品質優先）→ 20 → 35。
- 共用表格欄寬規則在 ssot-ui 統一修（工具 agent），之後各輪表格不各自處理 1180 欄寬。
- 剩餘輪次疑點一次預檢：`scratchpad/preflight/all.md`，Owner 一次回答後各輪開工不再停。

## 安全線與探針（2026-12-06）
- 探針已上 main（482f4b2abe）：`pnpm ops:probes:privacy --db <DB> --start --port <N>`、`ops:probes:guards`、`ops:probes:layout --url <示範站>`、`ops:probes:assert`。**安全驗證必跑 privacy、guards、assert；畫面驗證必跑 layout。**
- 第 39 輪改在安全線（worktree `self-stucture-v1-buildtest`、DB `ssot_probe`、port 3025）提前做；C 線第 19 輪之後接 20、35。
- known-flaky.txt 已清空（四支檢查已穩定化）；再失敗就是真的失敗。
- **GitHub Actions 已上 main**：`loopkit/ci-check.sh <worktree> <標籤>`（約 2 分鐘：generate＋tsc＋53 支 ops 分 6 組＋roundtrip＋Vercel 預覽狀態），最後一行 `CI: PASS|FAIL`。驗證與推送前優先用它取代本機 mech（本機只跑 DB 實測與探針）。注意 repo 是公開的，CI 紀錄公開：不得在檢查輸出印出任何真實資料或密鑰。

## pnpm 自動安裝（2026-12-06 第 21 輪驗證發現）
- pnpm 的 verifyDepsBeforeRun 會在跑 `pnpm <script>` 前自動安裝依賴，曾在 worktree 觸發安裝。所有 agent 跑 pnpm 腳本前先 `export npm_config_verify_deps_before_run=false`；tsc 用 `./node_modules/.bin/tsc`，探針可用 `npx tsx scripts/probes/...` 直跑。
- 探針 `ops:probes:layout --url` 一定要帶 `/company/operating`（根路徑 404 會等到逾時）。

## 共用拋棄式 Postgres（5546）——不可停（2026-12-06 曾被驗證 agent 誤停）
- 所有線的 ssot_fix*／ssot_probe 都在同一個 5546 上。**任何 agent 都不得停止、kill 或 pg_ctl stop 5546**；需要自己的 DB 就在 5546 上 `createdb` 複製庫（`createdb -T ssot_fix_x 新名`），用完 `dropdb`。
- 若發現 5546 沒在跑，回報主 agent；重啟指令（2026-12-09 起資料目錄搬到 ~/.cache，不再放 /private/tmp）：`LC_ALL=en_US.UTF-8 pg_ctl -D ~/.cache/ssot-pg5546 -l ~/.cache/pg-shared-5546.log -o "-p 5546 -c listen_addresses=127.0.0.1 -c unix_socket_directories=/tmp/pgs-ss" start`
- 停自己起的 dev server 只用 `dbmode.sh ... stop` 或 kill 自己記下的 PID，不要用「殺掉占用某 port 的程序」去碰別人的。

## 複本不得 pnpm install（2026-12-07 第 42 輪發現）
- 驗證 agent 把 worktree 複製或解快照到 scratchpad 時，node_modules 若是指回 worktree 的連結，**在複本跑 pnpm install 會改寫 worktree 本尊的 node_modules 連結**，複本刪掉後本尊全壞。任何 agent 都不得在複本或 worktree 跑 pnpm install；複本需要依賴時用 `ln -s <worktree>/node_modules` 唯讀使用。

## 2026-12-09：5546 已重建（Owner 准許停掉重建）
- 舊資料目錄在 /private/tmp，被 macOS 定期清理刪掉部分檔案而損壞；已停掉舊 postmaster。
- 新資料目錄 ~/.cache/ssot-pg5546（不受 /private/tmp 清理影響），同樣 port 5546、socket /tmp/pgs-ss、trust auth。
- 範本庫 ssot_fix 以 main 44c7441631 跑 prisma migrate deploy（55 個 migration）重建；ssot_fix_b～f、ssot_fix_h、ssot_probe 由 ssot_fix 複製。舊範本裡的累積測試資料不再存在（例如 ssot_fix_b 的 R15DB 殘留）。
- 恢復原規則：可在 5546 上 createdb -T ssot_fix_x，用完 dropdb；不得停止 5546。

## 2026-12-10 事故：驗證 agent 的 prisma 指令連上正式庫
- 在主 checkout（self-stucture-v1）當工作目錄跑 `prisma migrate deploy/status`，prisma.config.ts 讀到 .env.local 的正式庫 URL。回報未套用任何 migration（主 checkout 的 migrations 較舊），但確實連上並取了 advisory lock。
- **規則：任何 prisma／psql／腳本一律在 worktree 目錄下執行，且明確設定 DATABASE_URL、DIRECT_URL、DIRECT_DATABASE_URL 三個都指向 5546 拋棄式庫；不得以主 checkout 為工作目錄執行任何會連資料庫的指令。**
