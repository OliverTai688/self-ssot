# 雙線並行與省 token 規則（2026-12-06 Owner：「全部套用」）

## 兩條線

| 線 | worktree | 分支 | 示範站 | DB 模式 dev | 拋棄式 DB | 輪次 |
|---|---|---|---|---|---|---|
| A | `/Users/pzps0964713/Documents/github/self-stucture-v1-decisions` | `claude/owner-decisions` | `node scripts/start-yuanzhan-ui-preview.mjs showcase 3013 --sync` → 3013 | 3014 | `ssot_fix` | 8 → 9、10、11（專案）→ 21、22（營運）→ 24、25（全域） |
| B | `/Users/pzps0964713/Documents/github/self-stucture-v1-decisions-b` | `claude/owner-decisions-b` | `TMPDIR=/private/tmp/claude-501/yzb node scripts/start-yuanzhan-ui-preview.mjs showcase 3015`（同步加 `--sync`）→ 3015 | 3016 | `ssot_fix_b` | 12、13、14、15（金流）→ 16、17（訊號）→ 18、19、20（AI） |

- 第 23 輪（實況訪談）等兩條線都做完營運與 AI 再排；第 26 輪全站驗收最後跑，兩條線都完成才開始。
- P-19 只在第 15 輪做（第 11 輪跳過）；第 15 輪要等 A 線第 11 輪推上 main 後才開始，否則 B 線先做 16。
- 每條線每次只有一輪在跑；兩條線各自「實作 → 驗證」。
- **只有主 agent commit／push，一次推一條**：先 `git pull --rebase origin main`；衝突在 `runtime.js`／`styles.ts` 一律取任一邊後 `node scripts/generate-yuanzhan-v5.mjs` 重產；`package.json` 的 `ops:check`、generator 載入清單、`company-theme.ts` 兩邊都保留；rebase 後重跑 `mech.sh`，MECH: PASS 才推。
- 實作與驗證 agent **不得改** `state.json`、`PLN-060`、`PLN-061`、`RPT-007`、這份 loop 文件；共用檔（generator 載入清單、`package.json`、`company-theme.ts`、`ssot-ui.*`）只能「追加」，不改既有內容。

## 省 token

1. 每輪開始前主 agent 跑 `python3 loopkit/slice.py <worktree> <輪次> loopkit/slices/round-<N>.json`，兩個 agent 只讀這個片段與裡面列的新版圖，不讀整份模組 JSON。
2. 機械檢查一支腳本：`loopkit/mech.sh <worktree> <標籤> [DB]`，只印摘要與 `MECH: PASS|FAIL`；完整記錄在 `scratchpad/mech/<標籤>/`，需要時再看尾段。實作 agent 交件前跑一次（標籤 `r<N>-impl`），驗證 agent 自己再跑一次（標籤 `r<N>-verify`）。
3. 實作 agent 交件前必須做完「自我檢查清單」（IMPL 附錄），把過去被驗證打回的錯誤類型在實作階段就抓掉。
