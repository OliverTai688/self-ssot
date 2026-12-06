# 雙線並行與省 token 規則（2026-12-06 Owner：「全部套用」）

## 四條線（2026-12-06 Owner：開 C 線；再開 D 線專做外殼與介面對齊）

| 線 | worktree | 分支 | 示範站 | DB 模式 dev | 拋棄式 DB | 輪次 |
|---|---|---|---|---|---|---|
| A | `/Users/pzps0964713/Documents/github/self-stucture-v1-decisions` | `claude/owner-decisions` | `node scripts/start-yuanzhan-ui-preview.mjs showcase 3013 --sync` → 3013 | 3014 | `ssot_fix` | 10、11（專案） |
| B | `/Users/pzps0964713/Documents/github/self-stucture-v1-decisions-b` | `claude/owner-decisions-b` | `TMPDIR=/private/tmp/claude-501/yzb node scripts/start-yuanzhan-ui-preview.mjs showcase 3015`（同步加 `--sync`）→ 3015 | 3016 | `ssot_fix_b` | 13、14、15（金流） |
| C | `/Users/pzps0964713/Documents/github/self-stucture-v1-decisions-c` | `claude/owner-decisions-c` | `TMPDIR=/private/tmp/claude-501/yzcc node scripts/start-yuanzhan-ui-preview.mjs showcase 3019`（同步加 `--sync`）→ 3019 | 3020 | `ssot_fix_c` | 18（AI）→ 31（AI 每日備註）→ 19、20（AI）→ 21、22（營運，等第 24 輪全域外殼推上 main 後才開始） |
| D | `/Users/pzps0964713/Documents/github/self-stucture-v1-decisions-d` | `claude/owner-decisions-d` | `TMPDIR=/private/tmp/claude-501/yzd node scripts/start-yuanzhan-ui-preview.mjs showcase 3021`（同步加 `--sync`）→ 3021 | 3022 | `ssot_fix_d` | 24（BLOCKED）→ 33（全域外殼重做）→ 32（成員與席位）→ 27（日誌對照修正）→ 25（設定與其他全域） |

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

- 實作 agent 交件前：`MECH_SKIP_BUILD=1 loopkit/mech.sh ...`（不跑本機 build），並做自我檢查第 12 項（API 攻擊面與 DB 實測）。
- Vercel 預覽 build（`loopkit/vbuild.sh`）需要把未驗證程式推到暫時分支，**被 auto mode 權限擋下，暫停使用**，等 Owner 決定是否加權限規則。目前：實作 agent 用 `MECH_SKIP_BUILD=1`，驗證 agent 跑完整 mech（本機 build，已加鎖、同時只一個）。
- 若一定要本機 build，mech.sh 已加鎖，四條線同時只會有一個 build。
- 一輪最多 5 個介面，大輪已拆（15→15／34、20→20／35、21→21／36、25→25／37、27→27／38）。

## 第一次驗證就過（2026-12-06 Owner：「四項都做」）

1. **驗證清單前移**：主 agent 派實作時，把這輪要給驗證 agent 的「特別查」清單一起給實作 agent（實作 agent 交件前逐條自查並在回報對應）。
2. **品質探針**（`scripts/probes/`，工具 agent 製作中）：隱私探針（標記字串）、守門一致探針、版面探針（五種寬度＋檢查器開）、斷言守衛（與 main 比舊斷言）。完成後實作與驗證都必跑。
3. **base 檢查**：mech.sh 會檢查 HEAD 是否包含最新 origin/main、新 migration 時間戳是否大於 main 上最大的；不符就 MECH: FAIL。
4. **先修誤報檢查**：check-journal-desk（K 依真實時鐘、B 書寫區重建時序）、check-journal-objects（游標）、check-finance-rhythm（Tab 焦點）、check-ssot-ui（@ 提及）由工具 agent 一併穩定化（只改測試，不放寬斷言）。
