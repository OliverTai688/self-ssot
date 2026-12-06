# 新版介面實作 Loop（PLN-077 · docx 第 7 章）

- 開始：2026-12-06（Owner 授權：「完成就開始 loop，按照 docx 多階段實作，直到全部完成，期間操作經另一個 agent 驗證判斷沒問題就可以自動批准」）
- 目標：正式站（`/company/operating`）變成 docx 第 7 章的「新版」：134 個介面（J／O／P／F／S／A／G）全部落地，驗證情境 V01～V36 走得通。
- 進度：`state.json`（同資料夾）。每輪開始先讀它，結束更新它。

## 授權範圍（Owner 2026-12-06）

- 直接推 main 上正式站；**每輪必須由獨立的驗證 agent 判定 PASS 才推**。推完確認 Vercel 部署成功。
- 資料表只新增、不改舊表、不刪欄位（31 項決定第 31 項）。migration 先在拋棄式 Postgres（`postgresql://postgres@127.0.0.1:5546/ssot_fix`）套用並跑 roundtrip。
- LINE 主動推送：功能做好但**預設關閉**（環境變數或組織設定開關，預設 off），由 Owner 早上開。
- RES-048：PDF 用雲端匯出；負責人可自核並標「自核」；每週實況週五開 48 小時；**訪談原文一直保留，90 天後進入封存（不刪）**；獎金單、預算單先用系統預設範本。
- 31 項決定全文：`docs/05_execution-plans/PLN-077_operating-workbench-ssot-polish-goal.md` §5。
- AGENTS.md §15 的畫面代號：Owner 以 docx 的介面編號授權，每輪在證據裡寫明實作了哪些編號。

## 絕對不做

- 不讀寫正式資料庫、不碰正式環境變數與密鑰、不對外發訊息（LINE、Email）、不付款。
- 不刪除使用者資料；不 force push；不改別的工作階段的 worktree。
- 不手改 `runtime.js`、`styles.ts`（改 source.js／patches 後重新產生）。
- 驗證 agent 判 FAIL 就不推；同一輪修兩次還 FAIL，就還原這輪改動、在 state 標 BLOCKED 並寫原因，換下一輪。

## 設計素材（durable）

`/Users/pzps0964713/Documents/github/self-stucture-v1/Claude outputs/新版介面設計_20261206/`
- `content/<J|O|P|F|S|A|G>.json`：每個介面的三提案、選定設計、功能保留對照（`functions_kept`）、細節
- `new/<ID>.png`：新版設計圖；`cur/<ID>.png`：現行圖
- docx：`Claude outputs/圓展工作台改版_遷移共構議題與Loop開發計畫_20261205.docx` 第 7 章

## 每一輪

1. 主 agent 讀 `state.json`，取下一個 `todo` 輪次。
2. **實作 agent**（一個）：在 worktree `/Users/pzps0964713/Documents/github/self-stucture-v1-decisions`（分支 `claude/owner-decisions`，先 `git pull --rebase origin main`）實作該輪的介面編號：
   - 對照 `content/<模組>.json` 的 `design`、`functions_kept`（每一項現行功能都要有新位置，不能弄丟）、新版圖。
   - UI 改在團隊自有的 `*.source.js`／`*.css`；共用元件放新的 `ssot-ui.source.js`／`ssot-ui.css`；顏色只用 token、圖示只用 lucide／`svg()`。
   - 寫入一律走既有命令管線；伺服器權限照 SSOT-10／11／13／14／16。
   - 每輪新增或擴充至少一支檢查腳本（harness 或 roundtrip），並證明換回舊程式會失敗；加進 `ops:check`。
   - 跑 `node scripts/generate-yuanzhan-v5.mjs`、`pnpm exec tsc --noEmit --pretty false`、`npm run -s ops:check`、有 schema 時 `pnpm db:validate` ＋拋棄式 DB migrate ＋ `ops:roundtrip`、`pnpm build`。
   - 不 commit；交回改了哪些檔、哪些介面編號、檢查結果。
3. **驗證 agent**（另一個，獨立、沒看過實作過程）：讀這份 LOOP.md、該輪介面的設計 JSON 與新版圖、`git diff`，自己重跑檢查，並在本機示範站（`http://127.0.0.1:3013/company/operating`，先跑 `node scripts/start-yuanzhan-ui-preview.mjs showcase 3013 --sync`）用 Playwright 截圖、對照新版圖與 `functions_kept`、切成員視角檢查權限。輸出 PASS／FAIL 與具體理由。
4. PASS → 主 agent 更新 PLN-060／PLN-061／RPT-007、`state.json`、證據報告（`reports/`），commit（附 Co-Authored-By）、rebase、push main，確認 Vercel 部署成功。FAIL → 把理由交回實作 agent 修，最多兩次。
5. 排下一輪。

## 停止條件

`state.json` 全部 `done` 或 `blocked`，且最後一輪「全站驗收」跑完 V01～V36，更新 docx 的「after」截圖。最後通知 Owner。

## 2026-12-06 起：雙線並行與省 token（Owner：「全部套用」）

- 兩條線（A：`self-stucture-v1-decisions`；B：`self-stucture-v1-decisions-b`）各自「實作 → 驗證」，只有主 agent 一次推一條。分線、連接埠、拋棄式 DB、合併規則見 `loopkit/LANES.md`。
- 每輪設計片段用 `loopkit/slice.py` 切小檔；機械檢查用 `loopkit/mech.sh`（只印摘要與 `MECH: PASS|FAIL`）。
- 實作 agent 交件前必做 `loopkit/SELF-CHECK.md`。
- 執行時的工作副本在 session scratchpad 的 `loopkit/`；這裡是存檔副本。
