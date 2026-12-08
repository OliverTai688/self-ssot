# AUT-011 成員身分分開與「看其他成員的…」權限

- 狀態：第 26j 輪實作第一刀（以作者為界的檔案與收件）；其餘集合列為下一刀
- 來源決定：Owner #85（2026-12-09）「成員分開身分，先看不到但是負責人背後調權限就可以看到」
- 相關：PLN-077 決定表 #32（共用帳號）、#46／#52／#53（成員與席位第一版）、#84（檢視成員不看金額）；AUT-010 #2（共用帳號不代表任何一個人）
- 已知限制來源：26c non_blocking #4、26e non_blocking #3、26f non_blocking #2（「共用 lily 席位」）

## 1. 現況（本輪之前）

工作台身分（`actor`）只有兩個值：`yz`（負責人）與 `lily`（成員）。所有成員席位的 actor 都是 `lily`。
「以作者為界」的東西只記工作台身分：

| 集合 | 作者欄 | 「本人」怎麼判 |
|---|---|---|
| `operating_assets`（收據照片、上傳的檔、私人檔） | `author_key` | `author_key = 席位 actor` |
| `operating_intake_items`（收件） | `actor_key` | 同上 |
| `operating_library_files`（文件庫，含私人文件） | `author_key` | 同上 |

所以兩位成員彼此算「本人」：互看收據、收件、私人檔，能改對方的收件、能把對方的收據放進自己的收件。
另外寫入管線的 `buildActorMap()` 是「actor → 表上最後一位的 Profile」，同身分的成員 B 送出的命令會被當成 A
（帶領人判斷、「新專案的負責人只能是自己」、節奏紀錄人）。

為什麼正式站目前沒有出事：席位服務第一版擋住「同時兩位有效成員」（`member_seat_taken`）。但
(a) 環境變數 `YUANZHAN_SEATS` 可以列多位 `lily`；(b) 停用 A、再新增 B 時，B 直接繼承 A 的所有 `lily` 資料。

## 2. 身分模型

- **工作台身分（actor）維持是「角色」**：`yz`／`lily` 繼續決定畫面權限、專案參與（`memberAccess`、任務 `ownerKey`）、
  出勤與配置、薪資、提醒等（這些本輪不動，見 §7）。
- **個人身分＝Profile.id**：以作者為界的列另記上傳者／交件人的 Profile.id，「本人」以它判斷。
- 判斷規則（`src/lib/auth/author-identity.ts`，伺服器各點共用）：
  - 列上有 Profile.id → 只有那個 Profile 是本人。
  - 列上沒有（舊列）→ 退回工作台身分比對（＝遷移前的行為）。
- 共用帳號（#32）規則照舊：可切換視角、拿完整資料；它不代表任何一個人，不算進「這個身分只有一位」。
- 寫入管線：送出命令的人若是一般席位（不能切換視角），他自己的 actor 一律對到他自己的 Profile（`buildActorContext`）。
  負責人替成員建列（核准代墊建收件）時，只有在那個 actor 只有一位成員時才記 Profile，否則留空（不猜）。

## 3. 預設可見性矩陣

「其他成員」＝工作台身分也是成員、但 Profile 不同的人。負責人（yz）與共用帳號照舊拿完整資料。

| 東西 | 本人 | 其他成員（預設） | 其他成員（負責人打開後） | 負責人 |
|---|---|---|---|---|
| 收據照片（origin=cashflow，不在專案上） | 看、改名 | 看不到（store 不送、下載 404、AI 讀不到） | 只能看（`receipts`） | 全部 |
| 歸進專案的收據照片 | 看 | 照專案規則（#84：看得到金額的參與者） | 另加：只能看（`receipts`） | 全部 |
| 收件（intake） | 看、改、刪（未入帳） | 看不到 | 只能看（`receipts`），畫面不給改的入口 | 全部、可改 |
| 上傳的檔（專案上、自己沒參與的專案） | 看（「自己上傳的照給」） | 看不到 | 只能看（`uploads`） | 全部 |
| 團隊空間、不在專案上的一般檔 | 看 | 看（團隊共用，照舊） | 看 | 全部 |
| 私人空間的檔與私人文件庫檔（space=personal） | 看、改 | 看不到 | **仍看不到**（不可開，見 §4） | 看不到（照舊：私人只本人） |
| 專案內共用的東西 | 照專案規則（#84 等）不變 | 同左 | 同左 | 全部 |

「只能看」的列在成員拿到的 store 裡作者欄清空並標 `peer: true`，畫面不會把它當成自己的（不出現改、刪、送出）。

## 4. 負責人可開的權限

存在 `operating_seats.peer_access`（text[]，預設 `{}`）。設定 › 成員與席位，成員那一列的「可見範圍」。

| 值 | 畫面文字 | 放寬什麼 |
|---|---|---|
| `receipts` | 看得到其他成員的收據與收件 | 其他成員的收據照片、收件（含收件裡的舊式照片） |
| `uploads` | 看得到其他成員上傳的檔 | 其他成員在專案上傳、靠「上傳者本人」才看得到的檔（非機密） |

- 只有負責人席位能改（`POST /api/company/settings/seats { op:"access" }`，服務層 `setSeatPeerAccess` 再驗一次）；
  只能改成員席位；未知值整筆拒絕；每次變更寫 `operating_org_events`（`org.seat.access_changed`）。
- **只放寬讀取**：寫入守門（收件改刪、收件放照片 `ownUploadedAsset`、改檔名、私人檔公開、專案硬碟歸檔、上傳完成／取消）一律只認本人。
- **不可開**：私人空間的東西（負責人自己也看不到，不能替別人打開）、負責人自己的收據、機密檔。
- AI 附件換檔與共享對話遮名（`assetScopeViewerFromSeat`）從席位代號推不出是哪一位成員，所以這兩處**不吃**這個權限（失效即收緊）。

## 5. 資料表變更與 migration 影響

Migration：`prisma/migrations/20261209105500_member_identity_split/migration.sql`

| 變更 | 型別 | 影響 |
|---|---|---|
| `operating_assets.author_profile_id` | uuid NULL，無預設 | PostgreSQL 只改目錄，大表不重寫、不長鎖 |
| `operating_intake_items.actor_profile_id` | uuid NULL | 同上 |
| `operating_library_files.author_profile_id` | uuid NULL | 同上 |
| `operating_seats.peer_access` | text[] NOT NULL DEFAULT `{}` | PG 11+ 常數預設值不重寫；表只有幾列 |
| 回填 | 一段 `DO` 區塊 | 見 §6；只更新 NULL 的列，可重跑 |

- 全部 `IF NOT EXISTS`，可重跑；不刪、不改既有欄位或值。
- 空表、大表、既有 lily 資料都安全：沒有 NOT NULL 新欄位、沒有外鍵、沒有索引重建。
- **舊程式同時在跑**（Vercel 先跑 migration 再切流量）：舊 Prisma client 不選新欄位，讀寫不受影響；
  舊程式在這段時間新寫的列 `author_profile_id` 是 NULL → 依 §6 的退回規則處理（行為與遷移前相同）。
- **新程式但 migration 還沒套**（不應發生，Vercel build 先跑 migrate deploy）：讀席位表會因缺 `peer_access` 失敗 →
  席位讀取失敗即收緊（沒有人進得了工作台），不會放寬。
- 回滾：新欄位可留著不用；舊程式碼忽略它們。不需要 down migration。

## 6. 舊資料回填策略

Owner #91（2026-12-09）：舊的共用 lily 資料**歸給目前的成員**。

| 狀況 | 做法 | 結果 |
|---|---|---|
| 目前**有效**（ACTIVE）、actor=lily、非共用帳號的成員席位**恰好一位**，且對得到 Profile | 所有 `author_key／actor_key = 'lily'` 且 Profile 欄為 NULL 的列（**含已停用成員留下的**）歸給他 | 目前成員照舊看得到；之後新增的成員看不到 |
| 有效成員 **0 位**（全部停用，或從沒加過成員） | 不回填 | 舊列維持 NULL → 退回席位比對 → 之後拿到 lily 席位的人照舊看得到（與遷移前一樣）；要歸屬時另跑同一段 SQL（有效成員恰一位時才會動） |
| 那一位有效成員還沒有 Profile（從沒登入） | 不回填 | 同上 |
| 有效成員 **2 位以上**（目前席位服務不允許；只可能來自環境變數） | 不回填 | 同上 |
| 負責人（yz）的舊列、已經有 Profile 的列 | 不動 | 負責人拿完整資料；私人檔照舊只給 yz 席位 |

正式站預期：席位是「負責人＋一位有效成員＋共用帳號」→ 走第一列，舊的 lily 資料（含曾經停用的成員留下的）全部歸給現任成員。
回填只在 migration 跑一次；同一段 SQL 可以手動重跑（只更新仍為 NULL 的列，結果冪等；roundtrip (4) 實測跑兩次不變，`prisma migrate deploy` 連跑兩次第二次無動作）。

## 7. 本輪範圍與下一刀

本輪（26j）改用 Profile 判斷「本人」的授權點：
store 讀取（資產、文件庫、收件的查詢與 `scopeOperatingStore`）、下載授權（`resolveDownloadGrant` 的資產路徑與三條舊路徑、
`ownIntakeHasKey`）、`canSeatReadAsset`、`assetVisibleAtLevel`／`canSeeAsset` 的 isAuthor、專案硬碟（下載、資料夾列表、歸檔）、
專案文件搜尋、AI 附件換檔與共享對話遮名、收件寫入（交件人守門、`ownUploadedAsset`）、文件庫寫入與還原（`PRIVATE_ROWS`）、
需求書出處、改檔名與私人檔公開、專案硬碟上傳完成／取消（`uploadSettleDenial`）、寫入管線的 actor→Profile。

仍以工作台身分為界、留到下一刀（26k，需要 Owner 先決定是否開放第二位有效成員）：

| 集合 | 現在 | 下一刀 |
|---|---|---|
| 報帳（reimb）、薪資試算（payroll） | `who`＝actor | 加 Profile 欄；薪資本來就該一人一列 |
| 出勤（timesheet）、週配置（capacity） | 以 actor 為 key | 改以 Profile 為 key（畫面與 key 形狀都要改） |
| 今日脈絡（dayLogs）、私人連結、私人日誌裡誕生的物件、議題物件作者 | `actor_key／author_key` | 加 Profile 欄（私人日誌本身已是 Profile） |
| 專案參與（memberAccess、任務 ownerKey）、提醒、獎金確認值 | 以 actor 為 key | 參與名單改以人為單位 |
| AI 對話「誰問的」 | `author_key` | 已有 `author_id`，改用它 |
| 成員畫面看「其他成員的收件」 | store 有給（打開後），成員畫面只列自己的 | **第 26l 輪**：金流收件匣加「其他成員」唯讀分頁（Owner #92） |

在下一刀完成之前，**席位服務「同時只能有一位有效成員」的限制不放寬**：放寬後兩位成員會共用專案參與、出勤、薪資等。開放多位有效成員（Owner #90）與上面的下一刀一起排在**第 26l 輪**。

## 8. 風險

1. 遷移時有效成員 0 位（或沒有 Profile）就不回填：之後拿到 lily 席位的人仍繼承舊的 lily 資料（與遷移前相同，不是新增的洩漏）；正式站預期有一位有效成員，不會走到這裡。
2. 打開權限後，收件列以 `who:''`、`peer:true` 送到成員瀏覽器；目前沒有畫面列出它們（26l 補唯讀分頁，Owner #92），但 AI 語料、物件索引讀得到收據照片。
3. 寫入管線把「自己的 actor」對到自己：負責人新建的專案 `owner_id` 改成負責人本人的 Profile（以前可能是表上最後一位 yz，例如共用帳號）。畫面與權限都以 yz 判斷，不受影響。
4. AI 附件換檔不吃「看其他成員的…」：打開後 AI 可能在語料裡看到其他成員收據的名稱，但換不到內容（收緊方向）。

## 9. Owner 決定（2026-12-09，決定表 #90～#93）

1. #90 開放同時兩位以上有效成員：不在 26j，第 26l 輪與 §7 的下一刀一起做。
2. #91 舊的共用 lily 資料：歸給目前的成員（§6）。
3. #92 金流收件匣「其他成員」唯讀分頁：不在 26j，第 26l 輪。
4. #93 「看其他成員上傳的檔」不含機密檔（維持現狀：機密只給帶領人與負責人）。

## 10. 驗收

- `scripts/check-member-identity-roundtrip.ts`（`pnpm ops:roundtrip` 最後一支）：兩位成員＋負責人；預設互看不到（store、下載、搜尋、AI）、
  寫入互改不了、各自看得到自己的；負責人打開後看得到仍改不了、對方不受影響、成員自己改不了設定、變更有稽核；
  關掉後又看不到；回填：曾停用成員＋目前一位有效成員 → 舊列全歸目前成員，有效成員 0 位、沒有 Profile、2 位 → 不動，跑兩次結果不變。舊程式（main 0143540437）跑同一支：18 項 FAIL 後在 (2) 中止（舊程式沒有這個設定）。
- 隱私探針：另一位成員（同為 lily）的收據、上傳、私人檔、收件、私人文件庫檔帶標記，探針成員的所有 GET 都不得命中；探針成員自己的收據為對照（MYRCPT）。舊程式：5 種標記全部外洩（store、/company/operating、drive/search、ai/objects、personal-ai/attachables）。
- 守門一致探針：「改另一位成員的收件」前端拿不到列、伺服器拒（負責人：兩邊都可）。
