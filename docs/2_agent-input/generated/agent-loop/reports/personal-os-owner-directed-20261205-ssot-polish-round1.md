# 營運工作台精簡化 第 1 輪（PLN-077 · RES-045 提案 A）— 2026-12-05

## 任務
Owner 指示：建立目標，刪掉多餘介面，用三提案方式優化到像專業的 AI SSOT SaaS（沒有 nested card、沒有多餘文字），同時修好「日誌存不完整」「操作卡住」。

## 對應
- 目標與完成定義 G1～G6：`PLN-077`
- 盤點、缺陷、三提案與選擇：`RES-045`
- 分支：`claude/ssot-polish`（worktree `self-stucture-v1-ssot-polish`，基於 `origin/main` `7dd5664cca`）

## 產品變化
- 日誌：新的一天第一段字、關分頁前最後一段字、斷線後的編輯、被拒的列、載入時與上一頁寫入的競態——都會存下來（RES-045 §3.1 J1～J6）
- AI：回答不會永遠「回答中」；按停止立刻可以再問；輪詢不再打斷打字與注音（§3.2 H1～H4、H6）
- 保存：所有請求 20 秒逾時，失敗自動退避重送（H5）
- 介面：標題列只剩模組名與分頁；開發入口、教學空狀態、規劃中功能說明、巢狀框、英文表頭清掉；兩個只有原型資料的分頁收起（§4.1）

## 驗證
| 指令／方法 | 結果 |
|---|---|
| `pnpm exec tsc --noEmit --pretty false` | 0 錯誤 |
| `node scripts/check-operating-persistence.mjs` | 全部通過（stub 改為只把 POST 當送出：GET 現在也帶逾時 signal） |
| `check-journal-autosave-merge` 10/10、`check-journal-ai` 85/85、`check-journal-day-state` 34/34、`check-decision-reply` 36/36、`check-reply-stale-overwrite` 21/21、`check-audit-trail` 33/33、`check-cashflow-faces` 72/72、`check-contract-cashflow` 48/48、migration coverage | 通過 |
| `pnpm build`（指向拋棄式 DB） | 通過 |
| 拋棄式 Postgres＋mock 登入瀏覽器實測 | 空白日打一段不按 Enter → 重新整理仍在、DB 有該列；第二次編輯版本 1→2（條件式推進生效）；打字後 1.5 秒內立刻重新整理 → keepalive 落地（版本 +1），新頁約 3 秒內併入並顯示，DB 文字與畫面一致 |
| 逐模組截圖 | 標題列無標語與設計說明；側欄無「介面示例」；容量只剩週配置／出勤紀錄；訊號只剩待處理／已處理／來源與推播，回覆追蹤一層框 |

既有失敗（stash 後在未修改的 main 上同樣失敗，非本輪造成）：`ops:check` 裡 `check-operating-runtime.ts`／`check-operating-canvas.ts` 的 tsx 頂層 await 轉譯錯誤；`check-journal-space-switch` 7/9、`check-reply-jump` 21/22（依今天日期）；`check-journal-stickers`、`check-signal-inbox` 在 journal-ai 用量 `toFixed` 處當掉。`check-signal-inbox` 另外預期有「對話分析」分頁，本輪把它收起，修好當掉之後要同步更新預期。

## 沒有驗證到的
- AI 停止與逾時：本機沒有接模型，只做了程式碼路徑檢查與 `check-journal-ai`
- 正式資料庫的實際使用量：自動模式拒絕從本機連正式庫統計，盤點只用程式碼證據
- 手機 Safari 的 `pagehide`＋`keepalive`

## 風險
- `bumpVersion` 依賴 Prisma JSON `equals` 篩選；拋棄式 Postgres 上驗過 0→1→…→5
- 同一席位兩個分頁同時寫同一天，仍是整天那一列後寫贏（需要逐區塊合併，列入下一輪）
- 收起的分頁仍可從程式跳轉進入，會被導回第一頁

## 下一步
RES-045 §5 的 B 項都會移除有正式資料的入口，需要 Owner 決定；其餘下一輪：Drive 上傳逾時與取消、`wire()` 全掃、逐區塊合併、修好既有失敗的檢查腳本。
