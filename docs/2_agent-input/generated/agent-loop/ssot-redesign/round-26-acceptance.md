# 第 26 輪 全站最終驗收

- 結果：PASS 28／PARTIAL 8／FAIL 0（共 36）；第一段為 PASS 19／PARTIAL 14／FAIL 3
- 基準：V01、V06～V36 在 bf1a47d1fd 走；26g 上線後（origin/main 44c7441631，26g 只動日誌合併）V02～V05 與 26g 使用者情境已補跑
- 環境：DB 模式 3162（拋棄式庫 r26_final，ssot_fix 複製＋migrate deploy；負責人帳號、Lily 帳號 各起一次）；示範站 3161（獨立 TMPDIR、拋棄式庫 r26_final_s 供 mock 登入）；node_modules 借用 decisions-f（有 tesseract.js）；本機無 R2／Drive／模型金鑰，上傳成功、雲端資料夾、AI 回答屬示範模式。
- V02～V05（日誌相關）先於 26g 前走過，26g 上線後（44c7441631）已補跑，結果見第四節。

## 一、驗證情境表

| 編號 | 情境 | 角色 | 目標步數 | 實際步數 | 第一段 | 判定 | 驗法 | 達成 | 缺口／備註 | 補於 | 截圖 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| V01 | 早上回覆宇星問的事 | Lily | 3 | 2 | PASS | **PASS** | DB | Lily 選列就地回覆送出，列變「已回覆 · 我」。 | 期限欄時長已改天數（「花 368 天」）。 | 26c（#23） | scratchpad/verify/r26/final/V01.png |
| V02 | 寫日誌時看 Standup 物件細節 | 宇星 | 1 | 1 | PARTIAL | **PASS** | DB（26g 版 44c7441631 補跑） | 點 Standup 標題→右側檢查器有作者／更新／同步／嵌在 L2；在文件頁按 Esc 直接回日誌，游標落回原行行尾（selection 在原行 @10）。 | 中間畫布仍切成文件頁（J-08 設計）。 | 26b（#13） | scratchpad/verify/r26/final/V02.png<br>scratchpad/verify/r26/final/V02-esc.png |
| V03 | 斷網時打字，再連線 | 任何人 | 0 | 0 | PASS | **PASS** | DB | 離線顯示「離線 · 改動留在這台電腦／未保存：連線中斷，稍後自動重試」；連線 2.5 秒內變已保存（26g 版補跑同結果），重新整理內容完整。 | — | — | scratchpad/verify/r26/final/V03-offline.png<br>scratchpad/verify/r26/final/V03.png |
| V04 | 兩台裝置同一天寫日誌 | 宇星 | 0 | 0 | PASS | **PASS** | DB | 第二台約 14.1 秒（26g 版）出現「已保存：已同步其他裝置的更新」，兩邊各自打的字都保留。 | — | — | scratchpad/verify/r26/final/V04.png |
| V05 | 打注音時右側在更新 | 任何人 | 0 | 0 | FAIL | **PASS** | DB（CDP 組字） | 26g 版連跑 3 次（每次另一台同時寫入）組字全程不被打斷，「注音」都寫進並存檔，重新整理後都在（含前次共 7/7）；兩分頁「一邊行首補『前綴』、另一邊同行組字」3/3 順序正確（前綴＋基底＋注音單行）。 | 第一段的間歇性資料遺失 26g 前後共 7/7 未重現；26g-sec 回報的順序亂掉已修。 | 26a＋26g | scratchpad/verify/r26/final/V05.png |
| V06 | 成員打開金流 | Lily | 1 | 1 | PASS | **PASS** | DB | 成員只見 收單／收件匣／我的報帳／我的憑證／洞察／我的專案／我的薪資；帳本、月結、財務節奏、公司、人事、報帳進度都找不到。 | 左樹「我的憑證」與頁面選單「憑證庫」用字仍不一致。 | 未補 | scratchpad/verify/r26/final/V06.png |
| V07 | 帳本貼上 Excel 十列 | 宇星 | 2 | 2 | PASS | **PASS** | DB | 貼上 10 列→預覽 2 列「要修」→一次「新增 8 列」，重新整理後在。點摘要格再離開不再送出空的「更新」命令（POST 只剩那一筆新增）。 | 「點格子後立刻貼上」的路徑仍有 pageerror：Failed to set innerHTML…moved in a blur event handler（單純點進再離開已無）。錯誤列仍是橘色「要修」。 | 26c（#15）部分 | scratchpad/verify/r26/final/V07.png<br>scratchpad/verify/r26/final/V07-after.png |
| V08 | 月結鎖帳後改 9 月交易 | 宇星 | 1 | 1 | PASS | **PASS** | 示範站 | 8 月已結帳：六欄唯讀，只能加註與補憑證；「要改金額：到月結解鎖，必填原因並留紀錄」。 | — | — | scratchpad/verify/r26/final/V08.png |
| V09 | 一次寫入超過上限 | 宇星 | 0 | 0 | FAIL | **PASS** | DB | 150 列（約 554 KB）貼上被切成多個請求（200／200）都收下，之後在營運加備註 2.5 秒內已保存，重新整理後備註還在；toast 說明「這次變更較大、分成幾批…不能一鍵復原」。 | — | 26a | scratchpad/verify/r26/final/V09.png |
| V10 | 處理訊號下一件 | 任何人 | 每件 1 鍵 | 每件 1 | PARTIAL | **PASS** | 示範站 | 處理後選取自動移到下一件；標頭「問我的」由 4 降為 1（只算未處理）；左軌紅點與收工提示同步。 | 已回覆的列移到列表底部「今天已回覆」，長列表時看不到（toast 有復原）。 | 26b（#9） | scratchpad/verify/r26/final/V10.png<br>scratchpad/verify/r26/final/V10-b.png |
| V11 | 下班前收工檢查 | 任何人 | 每件 1 鍵 | 每件 1 | PASS | **PASS** | 示範站 | 收工檢查只在訊號一處（訊號 › 收工檢查），擋收工 1 件與日誌小提示一致。 | — | — | scratchpad/verify/r26/final/V11.png |
| V12 | 從日誌點交易物件 | 宇星／Lily | 1 | 1 | PASS | **PASS** | 示範站（含 Lily 視角） | 負責人：檢查器開交易細節，「前往交易」才到帳本。成員：膠囊寫「交易 · 你沒有權限看這筆」，點了檢查器沒有任何「前往」鈕。 | 遮罩檢查器的「前往交易」鈕已移除。 | 26c（#16） | scratchpad/verify/r26/final/V12-owner.png<br>scratchpad/verify/r26/final/V12-member.png |
| V13 | 用舊分頁名稱找功能 | 任何人 | 2 | 2 | PASS | **PASS** | 示範站 | ⌘K 打「容量／時間線／工作台」第一列「舊名稱 → 新位置」，Enter 直達；Lily 搜「薪資／月結／席位／鎖帳」找不到負責人頁面。無結果時建立任務改為 ⌘Enter，預覽與動作一致，Enter 預設不再一鍵建立。 | 用頁名（「帳本」）仍不是直達頁面，只出現新增報帳。 | 26b（#14） | scratchpad/verify/r26/final/V13.png<br>scratchpad/verify/r26/final/V13-member.png |
| V14 | Esc 一路退回 | 任何人 | 每層 1 鍵 | 每層 1 | PARTIAL | **PASS** | 示範站 | Esc 關浮層後焦點回到該表格（activeElement=TABLE.ssot-tbl），選取列維持；不再是 null。 | 焦點是回到表格而非原本那顆狀態鈕；焦點落在檢查器拖拉條時 Esc 仍不關（既有）。 | 26b | scratchpad/verify/r26/final/V14.png<br>scratchpad/verify/r26/final/V14-full.png |
| V15 | 收合左右面板 | 任何人 | 1 鍵 | 1 | PASS | **PASS** | 示範站 | 快捷鍵表只有一組：⌘\ 收合右側檢查器，沒有重複的鍵。 | 左樹沒有快捷鍵（只有按鈕）。 | — | scratchpad/verify/r26/final/V15.png<br>scratchpad/verify/r26/final/V15-help.png |
| V16 | 平板看帳本、手機寫日誌 | 任何人 | 0 | 0 | PASS | **PASS** | DB | 768 帳本中間可用不需橫捲（scrollW=768）；390 寫日誌那一行不被蓋住（covered=false）。 | 768 財務節奏狀態膠囊壓到「⋯」本輪沒有逐項重驗（寬度抽查 0 溢出）。 | — | scratchpad/verify/r26/final/V16.png<br>scratchpad/verify/r26/final/V16-768.png<br>scratchpad/verify/r26/final/V16-390.png |
| V17 | 看板拖卡改狀態 | 參與者 | 1 拖 | 1 拖＋1 確認 | PASS | **PASS** | DB | 拖到「驗收中」→改狀態小視窗（預選）→更新；欄計數 37/0→36/1，toast「連動 3 處 復原」，重新整理保留。 | 比通過條件多一步確認（設計如此）。 | — | scratchpad/verify/r26/final/V17-dialog2.png<br>scratchpad/verify/r26/final/V17.png |
| V18 | 成員打開沒參與專案的雲端資料夾 | Lily | — | — | PASS | **PASS** | check-project-members 30/30＋DB | harness 30/30；Lily 看得到專案列但金額格「限參與者」；沒參與專案的總覽不再出現「開始設定這個專案」引導卡；專案檔案 API 回 404（不是 403）。 | 本機沒有 Drive，UI 無法實點資料夾。 | 26c（#16） | scratchpad/verify/r26/final/V18.png<br>scratchpad/verify/r26/final/V18-proj.png |
| V19 | 發薪後鎖定出勤、更正已確認的週 | 宇星／Lily | 1＋理由 | 1＋理由 | PASS | **PASS** | 示範站 | 已鎖定唯讀；更正 W37 要必填理由、退回填寫中；有更正與鎖定紀錄。 | — | — | scratchpad/verify/r26/final/V19.png |
| V20 | 帳本跨列公式 | 宇星 | — | — | PASS | **PASS** | check-owner-decisions 14/14＋示範站 | 舊跨列公式不重算；打 =F1+F2 被擋（金額請填數字）。 | — | — | scratchpad/verify/r26/final/V20.png |
| V21 | 上傳獎金單定稿並確認 | Lily 上傳、宇星確認 | 上傳 1＋確認 1 | — | PARTIAL | **PARTIAL** | check-finance-confirm 109/109 | harness 全過。 | 本機沒有 R2，上傳 500，無法實機走上傳→確認。 | 環境限制 | —（harness） |
| V22 | 每週實況 check-in | Lily | 3 分鐘內 | — | PARTIAL | **PARTIAL** | check-status-interview 157/157＋DB | harness 全過。 | 不在開放時段、本庫無訪談資料，未實機作答；⌘K 搜「實況」仍找不到入口（無「實況」頁名或動作）。 | 未補（建議 ⌘K 加「實況」入口） | scratchpad/verify/r26/final/V22-cmdk.png |
| V23 | 處理專案實況的卡點 | 宇星 | 1 | — | PARTIAL | **PARTIAL** | 示範站 | 實況面板列卡點並同時標「任務進行中，訪談說在等設計稿」與「實況訪談 W37 · 第 1、2、4 題」來源。 | 來源文字仍不能點回原話（連結數 0）。 | 未補 | scratchpad/verify/r26/final/V23.png |
| V24 | 成員看 AI 對話 | Lily | — | — | PASS | **PASS** | DB | Lily 的 AI 列表與 API 看不到宇星的對話與私人記憶（memories 空、sessions 全是自己的）。 | 複製來的舊資料裡 Lily 仍有 6 筆以上空白「新對話」；新建空對話是否不落庫本輪未逐次驗證。 | 26c（#20）部分／舊資料 | scratchpad/verify/r26/final/V24.png |
| V25 | 在專案裡問 AI 並採用提案 | 參與者 | 2 | — | PARTIAL | **PASS** | DB（示範模式，無模型） | 專案總覽右側 AI 分頁現在有輸入框，可問並釘上專案（POST ai/objects objectType=project）；任務也可問。 | 無模型，提案卡無法驗；專案總覽「待處理任務 1」與「現在要處理：目前沒有需要處理的事」仍不一致。 | 26b（#10） | scratchpad/verify/r26/final/V25.png<br>scratchpad/verify/r26/final/V25-a.png |
| V26 | 營運總表篩出逾期、就地改狀態並加備註 | 宇星 | 2 | 3～4 | PARTIAL | **PASS** | DB | 狀態膠囊就地改（審核中）當場存；加備註後「最新備註」欄顯示剛寫的人工備註（重新整理後仍在），不再被待套用 AI 備註蓋掉。 | 加備註仍要在檢查器／列內輸入列，步數 3 步。 | 26b（#8） | scratchpad/verify/r26/final/V26.png<br>scratchpad/verify/r26/final/V26-statuspop.png<br>scratchpad/verify/r26/final/V26-notepop.png |
| V27 | 在專案總表看某專案待處理的相關任務 | 宇星 | 1 | 1 | PASS | **PASS** | 示範站 | 點「N 件」列內展開：計劃、營運活動、會議來的任務都在，狀態就地可改。 | 1440＋檢查器的列尾遮擋：負責人版面探針專案頁未再出現。 | 26c（#25） | scratchpad/verify/r26/final/V27.png<br>scratchpad/verify/r26/final/V27-b.png |
| V28 | 在系統內預覽雲端資料夾裡已備份到 R2 的 PDF | Lily | 1 | 1 | FAIL | **PARTIAL** | DB | 公司層級 PDF 按「預覽」不再回 400「缺少專案代號」，改走不掛專案的路徑；現在顯示「AI 讀不到預覽，請再試一次 重試」。 | 本機沒有 R2，實際預覽打開無法驗；專案資料夾內的檔也無法驗。 | 26b（#7） | scratchpad/verify/r26/final/V28.png |
| V29 | 月初看財務節奏：上傳 401、寄紙本打勾 | 宇星 | 1～2 | — | PARTIAL | **PARTIAL** | DB＋示範站 | 上傳失敗現在顯示「上傳沒有成功，請再試一次 重試」，不再靜默。 | 本機無 R2，無法驗上傳成功；寄紙本兩期都不可打勾（12 月未到、11 月已完成），未到期方框點了仍沒說明。 | 26b（#11）部分 | scratchpad/verify/r26/final/V29.png<br>scratchpad/verify/r26/final/V29-401.png |
| V30 | 現場連拍 8 張收據，回座位一次處理 | Lily | 連拍不中斷＋一次確認 | — | PARTIAL | **PARTIAL** | DB（Chromium 手機模擬） | 一次選 8 張→「8 張已收進收件匣，背景上傳中，可以先離開」，每張失敗顯示「沒傳上去 重試」。 | 本機無 R2 全部失敗，26d 的本機辨識（tesseract 預填金額日期）沒有機會驗到。 | 26d 未驗 | scratchpad/verify/r26/final/V30.png<br>scratchpad/verify/r26/final/rc1.png |
| V31 | 篩「我提的」看還有誰沒回 | 宇星 | 1 | 1 | PASS | **PASS** | 示範站 | 來源、向誰、一次性／持續討論都在列上。 | — | — | scratchpad/verify/r26/final/V31.png |
| V32 | LINE 群請 AI 設提醒，在提醒表改時間 | Lily | 1 | — | PARTIAL | **PARTIAL** | check-signal-line 90/90 | 伺服器 harness 全過。 | 未執行：需 Owner 核准＋LINE 沙盒。 | 外部服務 | —（harness） |
| V33 | AI 工作模式連結專案雲端資料夾，產生報價單草稿 | 宇星 | 3 | — | PARTIAL | **PARTIAL** | DB（無 Drive／模型） | 按「連結資料夾」後不再無限「讀取資料夾…」，20 秒內顯示「沒有連結資料夾：連一次，AI 就知道專案有哪些檔案與版本」；對話可切成工作。 | 無 Drive／模型，實際連結與產生草稿無法驗。 | 26b（#11） | scratchpad/verify/r26/final/V33.png<br>scratchpad/verify/r26/final/V33-final.png |
| V34 | 在 AI 右側修改一條長期記憶 | 宇星 | 2 | 3 | PARTIAL | **PASS** | DB | 新增記憶標「你在 12/08 說的」；按鉛筆開編輯浮層，現在落在視窗內（x=951–1289）；改內容存檔後保留、來源不變。 | 右側只列本次對話用到的記憶，要改得到「全部記憶」頁；無模型無法驗「之後回答照新記憶」。 | 26c（#12） | scratchpad/verify/r26/final/V34-edit.png<br>scratchpad/verify/r26/final/V34.png |
| V35 | 日誌並排看 Lily 今天，再跳到 9/24 某一行 | 宇星 | 2 | 2～3 | PARTIAL | **PASS** | 示範站 | ⌘K 打「地政士」「租戶」「成效報告」「Standup」都找得到日誌行（「跳到 9/12 那一天，標出第 3 行」），Enter 後閃標該行；日曆跳到 9/3 一步到那天。 | — | 26b（#14） | scratchpad/verify/r26/final/V35.png<br>scratchpad/verify/r26/final/V35-cal.png<br>scratchpad/verify/r26/final/V35-cmdk.png |
| V36 | 日誌回顧切換敘事流／雙軌／任務 | 任何人 | 1 | 1 | PASS | **PASS** | check-journal-review-switch 11/11 | 切換正常、不報錯。 | — | — | —（harness） |

## 二、與第一段比較

### 由 FAIL／PARTIAL 變 PASS（9 條）

- V02（PARTIAL→PASS，26b（#13））寫日誌時看 Standup 物件細節：點 Standup 標題→右側檢查器有作者／更新／同步／嵌在 L2；在文件頁按 Esc 直接回日誌，游標落回原行行尾（selection 在原行 @10）。
- V05（FAIL→PASS，26a＋26g）打注音時右側在更新：26g 版連跑 3 次（每次另一台同時寫入）組字全程不被打斷，「注音」都寫進並存檔，重新整理後都在（含前次共 7/7）；兩分頁「一邊行首補『前綴』、另一邊同行組
- V09（FAIL→PASS，26a）一次寫入超過上限：150 列（約 554 KB）貼上被切成多個請求（200／200）都收下，之後在營運加備註 2.5 秒內已保存，重新整理後備註還在；toast 說明「這次變更較
- V10（PARTIAL→PASS，26b（#9））處理訊號下一件：處理後選取自動移到下一件；標頭「問我的」由 4 降為 1（只算未處理）；左軌紅點與收工提示同步。
- V14（PARTIAL→PASS，26b）Esc 一路退回：Esc 關浮層後焦點回到該表格（activeElement=TABLE.ssot-tbl），選取列維持；不再是 null。
- V25（PARTIAL→PASS，26b（#10））在專案裡問 AI 並採用提案：專案總覽右側 AI 分頁現在有輸入框，可問並釘上專案（POST ai/objects objectType=project）；任務也可問。
- V26（PARTIAL→PASS，26b（#8））營運總表篩出逾期、就地改狀態並加備註：狀態膠囊就地改（審核中）當場存；加備註後「最新備註」欄顯示剛寫的人工備註（重新整理後仍在），不再被待套用 AI 備註蓋掉。
- V34（PARTIAL→PASS，26c（#12））在 AI 右側修改一條長期記憶：新增記憶標「你在 12/08 說的」；按鉛筆開編輯浮層，現在落在視窗內（x=951–1289）；改內容存檔後保留、來源不變。
- V35（PARTIAL→PASS，26b（#14））日誌並排看 Lily 今天，再跳到 9/24 某一行：⌘K 打「地政士」「租戶」「成效報告」「Standup」都找得到日誌行（「跳到 9/12 那一天，標出第 3 行」），Enter 後閃標該行；日曆跳到 9/3 

### 仍未過（8 條，全為 PARTIAL，無 FAIL）

- V21 上傳獎金單定稿並確認：環境：沒有 R2，無法實機上傳
- V22 每週實況 check-in：未開放時段／無訪談資料；⌘K 找不到「實況」入口未補
- V23 處理專案實況的卡點：卡點來源不能點回原話，沒有任何一輪補
- V28 在系統內預覽雲端資料夾裡已備份到 R2 的 PDF：預覽改道已補，但沒有 R2／Drive 無法驗實際開得起來
- V29 月初看財務節奏：上傳 401、寄紙本打勾：上傳失敗提示已補；紙本打勾規則與 R2 上傳成功未驗
- V30 現場連拍 8 張收據，回座位一次處理：沒有 R2；26d 本機辨識未實測
- V32 LINE 群請 AI 設提醒，在提醒表改時間：需 Owner 核准＋LINE 沙盒
- V33 AI 工作模式連結專案雲端資料夾，產生報價單草稿：失敗狀態已補；Drive／模型實際流程未驗

### 第一段 PASS 但有殘留缺口

- V06 左樹「我的憑證」與頁面「憑證庫」用字不一致（未補）。
- V07 「點格子後立刻貼上」仍有 blur 的 pageerror（單純點進再離開已修）。
- V24 舊資料裡仍有 6 筆以上空白「新對話」。
- V25 專案總覽「待處理任務 1」與「現在要處理：沒有」不一致（第一段補缺 #24，未補）。
- 第一段補缺清單 #26（375 手機模組切換列）：寬度抽查顯示仍未補。

### 寬度抽查與版面探針

- 1440／1180／1024／820／375 × 負責人／成員 × 日誌、營運、專案、金流、訊號、AI、設定：pageerror 0、document 無橫向溢出；375 的 AI／設定模組抽屜切不到（同第一段）。
- 探針（成員，DB 3162）：LAYOUT: PASS（新增 2 筆注意：日誌 Yesterday/Today 起手鈕 820／375 被截；嚴重 0）
- 探針（負責人，DB 3162）：LAYOUT: FAIL（新增嚴重 2：營運/總表 @1024＋檢查器「套用」被備註輸入框蓋住——26b-ui 已記錄的既有問題；金流/帳本 @375＋檢查器公式碼「= -108」被擠成 2 行——與我貼上的測試列有關）
- 探針（示範站 3161）：LAYOUT: PASS（7 頁×5 寬度，問題 0、新增 0；與第一段相同，final/layout-showcase.json）。
- pageerror：寬度抽查 0；唯一 pageerror 為 V07 貼上時（見上）。

### harness

check-ai-object-refs 31/31、check-finance-capture 120/120、check-finance-confirm 109/109、check-journal-autosave-merge 10/10、check-journal-review-switch 11/11、check-journal-union-merge exit 0、check-owner-decisions 14/14、check-project-members 30/30、check-project-r42 56/56、check-signal-desk 83/83、check-signal-line 90/90、check-status-interview 157/157

## 三、Owner 待決事項彙整

（已解決：「日誌同一行兩分頁只留一邊／注音順序亂」已由 26g 解決，不再是待決事項。）
1. 【權限】「金額限參與者」是否也要涵蓋憑證？目前成員對「不參與・可看進度」專案的交易憑證仍可下載（uploads?key 200）；另 26b/26d 提到成員拿到負責人收據 key 的下載授權與一般檔案路徑不同源。
2. 【權限】專案硬碟 drive 權限（workspace capability）與「參與等級」是兩套模型，檢視成員 drive/uploads 403、/uploads 200；共用席位（多帳號同為 lily）時前端、下載授權、寫入三處「帶領人」判斷不同源。要統一成哪一套？
3. 【權限】可編輯成員能把負責人文件庫（團隊空間、不掛專案）的檔歸進自己可整理的專案；成員可對看得到的收據問公司 AI（與個人 AI「金流排除」不一致）。是否允許？
4. 【導覽】375 手機的非日誌模組位置抽屜仍看不到模組切換列（寬度抽查：Lily 與負責人 375 在 AI／設定都停在訊號），需 Owner／D 線確認是否要模組列。
5. 【導覽】⌘K：無結果時建立任務已改為 ⌘Enter、Enter 為寫進日誌（26b）；請 Owner 確認預設動作。⌘K 仍沒有「實況」入口、頁名（帳本）不直達。
6. 【資料】定稿確認文件原檔只存雜湊、沒存 R2（爭議時無法重現）；是否存保險庫（儲存成本）。
7. 【資料／對外】reports/pdf 的 HTML 由瀏覽器送來、沒綁核准快照（對外輸出）；參與者可刪另一位參與者記的那一次（規則待定）。
8. 【環境】保險庫用 NODE_ENV 判斷，Vercel 預覽也可能寫正式 R2——需確認 Preview 環境沒有正式 R2 金鑰、改用 VERCEL_ENV==="production"。
9. 【財務】寄紙本憑證打勾：未到期（12 月）與已完成（11 月）都不能打勾，是否允許提前打勾／補打勾？
10. 【AI／供應鏈】26d 本機辨識模型權重曾由 CDN 取得且未鎖版本（26e 改自家提供）；請確認正式站實際使用自家權重，再驗 V30 本機辨識。
11. 【驗收】V21／V30／V28／V29／V33 需要 R2、Drive、模型金鑰才能實機驗；V32 需 LINE 沙盒＋核准。請 Owner 在正式或有金鑰的環境做一次實機走查。

## 四、26g 上線後補跑與使用者情境（origin/main 44c7441631）

V02、V03、V04、V05 已在 26g 版重跑，皆 PASS（判定與總數不變：PASS 28／PARTIAL 8／FAIL 0）。26g 使用者情境：
- 兩分頁同改一行不重疊 2/2 OK（兩邊的字都在、游標不跳、提示 0 個）
- 兩分頁同改一行重疊 2/2 OK（拆成兩行不掉字、提示恰 1 個）
- 刪除後按提示「復原」，期間另一帳號（Lily，另一個伺服器同庫）寫入：2/2 OK（按鈕）＋1/1 OK（⌘Z），畫面、伺服器、重新整理一致，Lily 的寫入未受影響
- 兩分頁＋注音順序 3/3 OK；兩分頁另一台寫入時組字 3/3 OK
- 另一頁新增一行併入後本頁補字再 ⌘Z×3，乙行仍在 3/3 OK
- 單人：刪除（選取／退格／選單）各 2 次三處（畫面、伺服器、重新整理）一致，刪掉的行不復活；提示「復原」與 ⌘Z 都能還原；打字後歷史仍在
- 非阻擋：⇧⌘Z（重做）沒有重新刪除（與 26g-ui 回報相同）；「復原」提示約數秒後消失，之後只能 ⌘Z
