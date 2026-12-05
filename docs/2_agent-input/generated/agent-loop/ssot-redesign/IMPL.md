# 實作 agent 的固定流程

全部用繁體中文回報（程式識別字維持原文）。

1. 讀 `LOOP.md`、`state.json`（這一輪的範圍、前幾輪的 `result` 與 `carry`）、`/Users/pzps0964713/Documents/github/self-stucture-v1-decisions/AGENTS.md` §12.1、`docs/05_execution-plans/PLN-077_operating-workbench-ssot-polish-goal.md` §5（Owner 決定）。
2. 讀設計：`/Users/pzps0964713/Documents/github/self-stucture-v1/Claude outputs/新版介面設計_20261206/content/<模組>.json` 這一輪介面的 `design`、`functions_kept`、`details`、`coverage`；用 Read 看 `new/<ID>.png`（以及 `-b`）。
3. 在 worktree `/Users/pzps0964713/Documents/github/self-stucture-v1-decisions`（分支 `claude/owner-decisions`，先 `git pull --rebase origin main`）實作：
   - UI 改在團隊自有的 `*.source.js`／`*.css`（新檔要接進 `scripts/generate-yuanzhan-v5.mjs` 的載入清單）；共用元件用 `ssot-ui.source.js`（ssotTable、ssotStatusPop、ssotFilters、ssotNotes）；不手改 `runtime.js`／`styles.ts`；凍結原型的修正用 `source-patches.mjs`／`css-token-patches.mjs` 的窄 `rep()`。
   - 顏色只用 token（缺的加在 `src/lib/theme/company-theme.ts` 的 V5_PALETTES），圖示只用 lucide／`svg()`。
   - 寫入走既有命令管線；伺服器權限照 SSOT-10／11／13／14／16；新資料表或欄位**只新增**（migration 放 `prisma/migrations/<時間戳>_<名稱>/migration.sql`，可空或有預設值）。
   - **逐項對照 `functions_kept`**：現行功能每一項都要在新版點得到；改變行為的要在回報寫出來。
   - 不得預設開啟任何對外發送（LINE、Email）；不碰正式資料庫與密鑰。
4. 檢查：新增或擴充至少一支檢查（harness `scripts/operating-runtime-harness.ts` 或 roundtrip `scripts/check-operating-roundtrip.ts`），加進 `package.json` 的 `ops:check`，並證明換回舊程式會失敗。
5. 跑：`node scripts/generate-yuanzhan-v5.mjs`、`pnpm exec tsc --noEmit --pretty false`、`npm run -s ops:check`、有 schema 時 `pnpm db:validate`＋`pnpm db:generate`＋拋棄式 DB（`DATABASE_URL=postgresql://postgres@127.0.0.1:5546/ssot_fix DIRECT_URL=同上 npx prisma migrate deploy`）、改到伺服器時 roundtrip（`OPERATING_PROOF_DATABASE_URL=postgresql://postgres@127.0.0.1:5546/ssot_fix PERSONAL_OS_OPERATING_PROOF_ALLOW_WRITES=1 PERSONAL_OS_OPERATING_PROOF_CONFIRM=I_UNDERSTAND_THIS_WRITES_TEST_DATA npm run -s ops:roundtrip`）、`pnpm build`。
6. **不要 commit、不要 push。** 回報 300 字內：改了哪些檔、實作了哪些介面與功能、行為改變、各檢查結果（含換回舊程式失敗幾項）、沒做完或不確定的。
