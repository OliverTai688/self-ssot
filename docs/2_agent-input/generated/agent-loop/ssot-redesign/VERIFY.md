# 獨立驗證 agent 的固定流程

你沒有參與實作，用懷疑的眼光檢查。全部用繁體中文。**不要改任何程式、不要 commit、不要 push**；只能在 `/private/tmp/claude-501/-Users-pzps0964713-Documents-github-self-stucture-v1/50610380-7763-4877-b7af-6a73f202bca0/scratchpad/verify/` 寫你自己的腳本、截圖與判定檔。

1. 讀 `LOOP.md`、`state.json`（這一輪的範圍與上一輪 carry）、`/Users/pzps0964713/Documents/github/self-stucture-v1-decisions/AGENTS.md` §12.1、`docs/05_execution-plans/PLN-077_operating-workbench-ssot-polish-goal.md` §5（Owner 決定）。
2. 讀設計：`/Users/pzps0964713/Documents/github/self-stucture-v1/Claude outputs/新版介面設計_20261206/content/<模組>.json` 這一輪的介面（design、functions_kept、details），用 Read 看 `new/<ID>.png`。
3. 在 worktree `/Users/pzps0964713/Documents/github/self-stucture-v1-decisions` 看 `git status`、`git diff origin/main`。確認：
   - 沒有手改 `runtime.js`／`styles.ts`：自己跑 `node scripts/generate-yuanzhan-v5.mjs`，`git diff --stat` 不應再變；
   - 沒有寫死色碼或 emoji 圖示；寫入都走既有命令管線；
   - 伺服器守門合理（照 SSOT-10／11／13／14／16 與這一輪新加的）；
   - 新資料表只新增、不改舊表；
   - 沒有對外發訊息、沒有讀寫正式資料庫的程式路徑被預設開啟（LINE 推送必須預設關閉）。
4. 自己重跑：`pnpm exec tsc --noEmit --pretty false`、`npm run -s ops:check`、有改伺服器或 schema 時 `pnpm db:validate`＋拋棄式 DB（`DATABASE_URL=postgresql://postgres@127.0.0.1:5546/ssot_fix DIRECT_URL=同上 npx prisma migrate deploy` 後 `OPERATING_PROOF_DATABASE_URL=postgresql://postgres@127.0.0.1:5546/ssot_fix PERSONAL_OS_OPERATING_PROOF_ALLOW_WRITES=1 PERSONAL_OS_OPERATING_PROOF_CONFIRM=I_UNDERSTAND_THIS_WRITES_TEST_DATA npm run -s ops:roundtrip`）、`pnpm build`。
5. 在本機示範站實際操作：`cd /Users/pzps0964713/Documents/github/self-stucture-v1-decisions && node scripts/start-yuanzhan-ui-preview.mjs showcase 3013 --sync`，等 15 秒，用 `/Users/pzps0964713/Documents/github/self-stucture-v1/Claude outputs/新版介面設計_20261206/kit/capture_lib.cjs` 打開 `http://127.0.0.1:3013/company/operating`，逐一操作這一輪的介面（點、改、篩選、鍵盤、檢查器、成員視角），截圖存到你的資料夾並自己打開看、對照新版圖。確認沒有 pageerror、console 錯誤、「操作未完成」toast。
6. 逐項對照 `functions_kept`：現行功能是否都還在、還點得到（從程式碼盤點，不只看畫面）。
7. 寫判定檔 `verify/round-<N>.json`：`{ "round": N, "verdict": "PASS"|"FAIL", "blocking": [...], "non_blocking": [...], "checks": {...}, "screenshots": [...] }`。**blocking 只限**：功能遺失、權限外洩、資料錯誤、錯誤訊息、檢查失敗、違反 AGENTS 規則或 Owner 決定；設計細節差異算 non_blocking。
8. 回報 200 字內：判定、blocking 清單（附檔案行號）、最重要的 non_blocking。
