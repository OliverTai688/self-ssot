# RES-043 公司文件系統：Google 雲端為工作面、R2 保險庫、AI 自動整理與公司知識

- 狀態：**第二版解決方案（2026-12-04）**。Owner 同日兩輪指示已併入：
  1. 第一輪：專案模組改為映射公司 Google 雲端，做資料夾式管理，加上 AI 命名等輔助工具，也幫忙管理雲端。
  2. 第二輪：依專案**自動**重整資料夾結構和檔名；每個檔案保留**原始檔名（輔）與 AI 檔名（主）**；維持 SSOT，**R2 也要存同一份檔案**並記下對應的雲端連結；公司資料的**備份與還原集中在同一處**；公司 Agent 可以**集中這些資料認識公司**，只供內部使用。
  
  **§11 全部照建議採納（Owner 2026-12-04）。** GD-1、GD-6a 可以開始寫程式；接正式雲端、正式 R2 和 GitHub 之前，要等 Owner 完成 GD-0 的操作（§11.1）。
- 第一版（同日早些時候）的「檔案只留在雲端、R2 不存」「不把內容存進 DB」兩點，已依第二輪指示推翻，改寫在 §3、§12。
- 會被改變的既有決定：RES-033 §9「從本機 `0_工作區` 搬檔進 R2」；PLN-060 `PROJIMP-B` 改為被 GD-1 取代（來源從本機副本改成雲端原件）。
- 上游文件：RES-018（雙命名）、RES-019（一個檔案只有一個家）、RES-022（R2）、RES-027（Drive 連線）、RES-028（雲端資料夾庫）、RES-033（五大資源、`0_工作區` 盤點）、RES-042（公司 AI 工具庫）、ARC-028（AgentFacts-lite）

---

## 1. 一句話

**每份公司文件只登記一次。** 系統裡的「文件登記簿」是唯一的真相：文件編號、名稱、屬於哪個專案、有哪些版本，都以它為準。同一份文件有兩個存放處，分工不同：

- **Google 雲端是工作面**：大家在這裡開檔、編輯，AI 也在這裡幫忙整理。
- **R2 是保險庫**：每個版本都存一份不可改的副本，作為備份、還原，以及公司 AI 讀取的來源。

資料只單向流動：雲端有變動，就存進 R2。唯一的反向是「還原」，而且還原一定是新增一個版本或一份新檔，不會覆蓋任何東西。

## 2. 實地盤點（2026-12-04，Owner 的 Chrome，只看名稱與結構）

### 2.1 `2_2026 Projects`（公司團隊帳號 edtech YZ 擁有，Owner 帳號從「與我共用」進入）

| 類型 | 內容 |
|---|---|
| 專案資料夾 16 個 | 命名 `[ PROJECT ] 名稱 - 負責人 N`、`[ PROJECT 未啟動 CLOSED ] …`、`[ SIDEPROJECT ] …`；尾碼 `N` 和 `0_工作區` 的 `- N` 是同一套分級（RES-033 建議先存 `priorityTier`，不解讀） |
| 公司層資料夾 | `會議記錄`：`YYYYMMDD - 主題（對象）`，同一份紀錄常有 docx 和 pdf 兩個檔 |
| 合作空間 | `與Lily的合作專案`（見 2.2） |
| 散檔 | `0_園展教育科技_HandBook`、`0_圓展教育科技_2026-2027年度營運計畫書 (1).pdf`、`圓展商城`、`專案結構設計` |

`專案結構設計` 文件已經定義了每個專案的五個分區：**合約、財務、目標與規格書、會議與更新 Logs、程式與商務筆記**。但現有的專案資料夾幾乎都沒有照這五區建：抽看的兩個專案，一個只有 1 份文件，另一個是 5 個檔案平放。

### 2.2 `與Lily的合作專案`（擁有者混合：團隊帳號和 Lily 的帳號）

| 子項 | 觀察 |
|---|---|
| `0_工作區` | **RES-033 盤點的就是它的本機副本，而本機那份已經過期。** 雲端版有 19 項：`00.`～`15.` 專案、`圓頭音樂`、`研究發表線`、`20260818股東會議`、`封存的專案`。本機盤點只到 `12.`，缺 `13. 品牌顧問鑫見康 MoU`、`14. 測評工具`、`15. 品牌顧問鑫判判判2.0`、`圓頭音樂` |
| 依文件類型分的公司資料夾 | `專案單`（每個專案一份「專案獎金確認單」）、`客戶回簽合約`（**目前是空的**）、`2_專案報價單（開給客戶過的報價單都在這）`、`1_合作文件`（MOU、NDA、Readme、Onboarding）、`每月回顧 1:1`、`潛在合作機會`、`3_行銷資料庫`、`2026 CIS 系統`、`圓展官網`、`圓展linkedin文章` |
| 已有的命名規則 | `報價單命名規則`：`報價日-專案類型-當日第幾張`，類型為 `web` 網頁、`ai` SSOT 系統、`edu` 教育、`mk` 行銷、`th` 其他；實際檔名例如 `20261118-mk-01 報價單 - <名稱>.pdf` |
| 散檔 | `同步Log`（一份 Google 文件，長期累積會議紀錄、計畫、待辦，還夾著一份問卷草稿）、`公會資訊`、一份財務試算表（Lily 擁有）、DM 印刷檔 |

### 2.3 盤點得出的五個設計限制

1. **一個專案有好幾個資料夾。** 同一個專案常常同時出現在 `[ PROJECT ] …` 和 `0_工作區/NN. …` 兩處，例如大考中心、又帆、文齡、泓睿、庭羽。所以專案和資料夾必須是一對多，而且每個連結要標角色。
2. **有兩個分類軸。** 有的資料夾依專案分，有的依文件類型分（報價單、專案單、合約、會議記錄）。專案頁要能把散在類型資料夾裡、屬於這個專案的檔案一起列出來，所以需要「檔案 → 專案」標記，不能只靠所在資料夾判斷。
3. **擁有者不只一人。** 團隊帳號和 Lily 的帳號都擁有檔案。用 API 改名或搬移時會碰到「不是擁有者」的限制（§4.3）。
4. **命名規則只有報價單寫成了文件。** 會議記錄（`YYYYMMDD - 主題（對象）`）和里程碑（`YYYYMMDD_Mnn_`，見 RES-033 §6）是實際在用、但沒寫下來的慣例。
5. **公司名稱不一致還在。** OD-A 已經定案為「圓展」，但 HandBook 檔名寫「園展」。這種情況正適合交給 AI 命名檢查。

## 3. 架構：一本登記簿、兩個存放處

```
            ┌──────────── 文件登記簿（Postgres，SSOT）────────────┐
            │ 文件編號 refCode · AI 檔名(主) · 原始檔名(輔) · 專案   │
            │ 分區 · 機密等級 · 版本清單 · 雲端位置 · 摘要卡         │
            └───────▲───────────────────────────▲──────────────┘
         變動偵測與登記 │                           │ 每個版本
 Google 雲端（工作面）──┴── changes 同步 ──▶ R2 保險庫（vault/，保留鎖）
         ▲                                          │
         └──────── 還原：新增版本或新檔，人按下 ◀──────┘
                                                    │
                              抽文字 → 摘要卡 → 公司知識（AI 讀取）
```

### 3.1 為什麼這樣仍然是 SSOT

RES-019 定的是「一個檔案只有一個家」，反對的是兩份**可以各自修改**的副本。這裡的 R2 副本**只能新增、不能修改**，也有保留鎖保護，不可能和雲端各改各的。所以：

- 真相只有一個，就是登記簿。
- 內容只有一個編輯入口，就是雲端。
- R2 是那個編輯入口每個版本的存證。

### 3.2 直接擴充 `OperatingAsset`，不另開一張登記表

RES-033 X2／OD-E 已經定案「`OperatingAsset` 是專案檔案唯一的家」。它也已經有 `refCode`（RES-018 系統編號）、`displayName`、`projectId`、`folderId`、`contentHash`、`extractedText`，而且已經接上 `@` 選單、物件索引和日誌 AI 的 `read_file`。擴充它，雲端檔案就能直接用上這些既有功能。

| 變更 | 內容 |
|---|---|
| `OperatingAsset` 加欄位 | `origin` 增加 `drive` 值；`driveFileId`（唯一）、`driveWebViewLink`、`driveParentId`、`driveOwnerEmail`；`originalName`（第一次看到時的檔名，永不改）；`nameSource`（`original`／`ai`／`human`）；`sensitivity`（§8）；`docDate`（文件本身的日期，命名用）；`summary`（摘要卡，§8） |
| 新表 `OperatingAssetVersion` | 每個版本一列：assetId、版本序號、sha256、size、R2 key、雲端 `version`／`md5Checksum`、匯出格式、capturedAt、狀態（`ok`／`too_large`／`failed`） |
| 新表 `DriveConnection`、`ProjectDriveLink`、`DriveActionBatch`／`DriveAction`、`NamingRule`、`ProjectTemplate` | 見 §4～§6 |

`objectKey` 一律指向最新版本，保持現有讀取路徑不變。

### 3.3 三個名稱

| 名稱 | 誰決定 | 用在哪裡 | 會不會變 |
|---|---|---|---|
| **AI 檔名（主）** | AI 依 `NamingRule` 產生，核准後套用 | 系統顯示名稱，**也是雲端上的實際檔名** | 規則或內容改了可以重新命名，舊名留在歷史 |
| **原始檔名（輔）** | 第一次同步時記下 | 系統裡顯示在主名稱下方、搜尋得到；雲端檔案的「說明」欄寫一行「原始檔名：…」，在 Drive 的詳細資料面板看得到 | 永不改 |
| 系統編號 | 伺服器指派（RES-018） | 引用、稽核、`@` | 永不改 |

另外會把 `refCode` 寫進雲端檔案的 `appProperties`。那是只有本應用程式讀得到的私有欄位，用途是：檔案被移出同步範圍再移回來時，仍然認得出是同一份。

## 4. 連線與權限

### 4.1 帳號限制（官方文件）

- 消費者帳號 `@gmail.com` **不能建立共用雲端硬碟（Shared Drive）**，只有 Google Workspace 可以。所以 `2_2026 Projects` 是團隊帳號「我的雲端硬碟」裡的共用資料夾。來源：[About shared drives](https://developers.google.com/workspace/drive/api/guides/about-shareddrives)
- **服務帳戶沒有儲存配額，也不能擁有檔案**；官方的替代方案是上傳到共用雲端硬碟，或用 OAuth 代表真人上傳。所以服務帳戶不能往這個資料夾新增檔案。它能不能在別人的我的雲端硬碟裡改名、讀取，文件沒有明說，需要實測。來源：同上
- 完整權限 scope `drive` 屬於**受限 scope**。正式發布要通過驗證，伺服器若保存資料還要做安全評估。例外：只有自己使用，或使用者少於 100 人、都能點過「未驗證應用程式」警告。測試狀態的外部應用程式，refresh token **7 天就過期**，不能拿來做背景同步。來源：[OAuth 2.0 refresh token expiration](https://developers.google.com/identity/protocols/oauth2#expiration)、[Drive API scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)、[Unverified apps](https://support.google.com/cloud/answer/13463073)、[OAuth verification exceptions](https://support.google.com/cloud/answer/13464323)
- 非敏感 scope `drive.file` 只能存取使用者用 Picker 選過、或由本應用程式建立的檔案。選了資料夾之後能不能存取裡面的檔案，文件沒寫，所以**不適合當主要方案**（要走訪整棵樹）。來源：[Google Picker overview](https://developers.google.com/workspace/drive/picker/guides/overview)
- 檔案 ID 在整個生命週期都不會變，改名也一樣，所以可以當主鍵。changes API 的用法：先用 `getStartPageToken` 取得起點，之後 `changes.list` 依序翻頁，最後一頁會給下一輪的起點。來源：[Retrieve changes](https://developers.google.com/workspace/drive/api/guides/manage-changes)、[About files](https://developers.google.com/workspace/drive/api/guides/about-files)


### 4.2 建議做法：一條公司連線

- **只用團隊帳號連一次 OAuth**：GCP 專案由團隊帳號建立，scope 用 `drive`，發布狀態設為「正式版」但不送驗證，依「少量已知使用者」例外使用。refresh token 加密存在伺服器。
- **誰能看到什麼由 Personal OS 決定**：沿用 `WorkspaceMembership`、`ProjectAccessGrant`、`project-capability.service.ts` 的拒絕優先規則，再加上 §8 的機密等級。
- 消費者帳號不能用服務帳戶上傳，所以「還原到雲端」和「系統上傳到雲端」也都走這條連線。

### 4.3 待實測（GD-1 的第一步）

1. 「未驗證＋正式版＋受限 scope」是不是只出現警告、可以點過，refresh token 是否不會在 7 天後失效。
2. 團隊帳號能不能用 API 改名、搬移 **Lily 擁有**的檔案。
3. 超過 10 MB 的 Google 文件，能不能用 `exportLinks` 匯出。
4. 寫入 `description` 和 `appProperties` 後，雲端的 `version` 會不會變。如果會，同步時要排除系統自己造成的變動，否則每次改名都會多存一個版本。
5. 別人擁有、分享給團隊帳號的檔案（例如 Lily 的），`changes.list` 會不會照樣回報變動。如果會漏報，就定期重跑完整抓取當對帳（GD-1 證據報告 §7）。

## 5. 自動整理：依專案重整結構與命名

### 5.1 整理依據都存成資料，不寫死在程式裡

- **`ProjectTemplate`**：預設用「專案結構設計」的五個分區：`01_合約`、`02_財務`、`03_目標與規格書`、`04_會議與更新Logs`、`05_程式與商務筆記`，另外加 `00_待整理`（收件匣）和 `[共用] 對客戶`。分區名稱和順序由 Owner 定（Q-D）。
- **`NamingRule`**：第一批規則：

| 文件類型 | 規則 | 來源 |
|---|---|---|
| 報價單 | `報價日-類型-當日序號 報價單 - 名稱`（類型為 web／ai／edu／mk／th） | 雲端 `報價單命名規則` 文件 |
| 會議紀錄 | `YYYYMMDD - 主題（對象）` | `會議記錄` 資料夾的實際慣例 |
| 里程碑交付 | `YYYYMMDD_Mnn_名稱` | RES-033 §6 |
| 其他（預設） | `YYYYMMDD_類型_主題（專案簡稱）` | 提案，Q-D 決定 |

日期優先用文件本身的日期（從內容抽出），抽不到才用建立日。專案簡稱寫進檔名，是因為放在依類型分的資料夾裡（例如報價單）時，光看檔名就要知道是哪個專案。

### 5.2 自動化分兩段：先整批核准，再讓它自動跑

1. **整理計畫（每個專案一次）**：AI 讀過該專案所有連結的資料夾，產生一份計畫，內容包括：
   - 要建立的分區資料夾
   - 每個檔案要搬到哪裡、新檔名是什麼、依據哪條規則、信心度
   - 哪些檔案不動，以及不動的原因
   
   畫面上用「現在 → 整理後」兩棵樹對照呈現。Owner 可以取消勾選個別項目，然後**一次核准整批**。
2. **執行**：伺服器用團隊帳號依序改名、搬移，每一步都寫進 `DriveAction`，記下原本的位置和檔名。整批可以一鍵復原，也可以只復原其中一筆。
3. **自動駕駛（每個專案各自開關，核准過整理計畫的專案才開得了）**：雲端出現新檔案時，系統會：
   - 先存進 R2
   - 判斷屬於哪個專案、哪個分區
   - 信心度高、而且有對應規則 → 直接改名歸檔，寫進每日摘要，附「復原」按鈕
   - 信心度不夠 → 進待確認清單

### 5.3 自動整理永遠不做的事

- 刪除檔案，或丟到垃圾桶。重複檔只會提議移到 `_重複待確認`。
- 改共用權限、對外公開。
- 動 `[共用]` 對客戶資料夾裡的檔案（客戶看得到，屬於對外輸出），只能提案。
- 動機密等級的檔案（§8），只能提案。
- **在 R2 還沒有這個檔案目前版本的副本之前，任何改名或搬移都不執行。** 先備份才整理，是硬規則。

## 6. 系統上傳的檔案

聊天附件、LINE 匯入的圖片、日誌上傳的檔案，都是先進 R2（現有流程）。如果屬於某個專案，就再上傳一份到該專案雲端的 `00_待整理`，並登記同一個 `refCode`。這樣大家在雲端也找得到，而登記簿裡仍然只有一筆。

## 7. 備份與還原：集中在 R2，同一個地方

### 7.1 存了什麼

| 內容 | 位置 | 頻率 | 保護 |
|---|---|---|---|
| 每份文件的每個版本 | `vault/{workspaceId}/{sha256}`（以內容雜湊為 key，同內容只存一次） | 雲端一變動就存（changes 同步，預設 10 分鐘一輪） | 保留鎖：建議 Age 365 天（Q-B） |
| Google 文件、試算表、簡報 | 匯出 docx／xlsx／pptx 存起來，另存一份 pdf 方便閱讀 | 同上，用雲端的 `version` 判斷有沒有變 | 同上 |
| 資料庫 | `backup/db/YYYY-MM-DD.dump`，加密 | 每天 | 保留鎖 Age 90 天 |
| 每日清單 | `backup/manifest/YYYY-MM-DD.json`：各專案的文件數、版本數、雜湊總表 | 每天 | 同上 |

R2 不支援物件版本控制，所以用「以內容雜湊當 key，只新增不覆寫」來做版本，再用 bucket lock 防止被刪或被蓋掉。現在全部檔案大約 0.5 GB，加上版本也還在 R2 免費額度（每月 10 GB）內，超過後每 GB 每月 US$0.015，下載免費。

資料庫備份分兩層：Supabase 本身的每日備份（Pro 方案保留 7 天，**不含 R2 的檔案**），加上我們自己每天把 dump 存進 R2。這樣備份就集中在同一個地方，也不綁死在 Supabase。dump 需要 `pg_dump`，Vercel 函式跑不了，建議用 GitHub Actions 排程（Q-C）。

### 7.2 還原的四種情況

| 情況 | 做法 | 會不會覆蓋 |
|---|---|---|
| 一份檔案要回到舊版本 | 一般檔案（pdf、docx…）：上傳成同一個雲端檔案的新版本；Google 文件：用舊版的 docx 轉成一份新的 Google 文件，放在原位置，檔名加「（還原自 v3）」 | 不會。Google 文件原本的留言和建議不會跟著還原，畫面上要講清楚 |
| 檔案被刪掉 | 從 R2 取最後一個版本，重建在原資料夾，接回同一個 `refCode` | 不會 |
| 一整個專案要回到某一天 | 在專案資料夾旁建 `_還原_YYYYMMDD`，依當天的清單重建整棵樹，人工比對後再決定怎麼處理 | 不會 |
| 災難：雲端帳號不見，或資料庫壞了 | 雲端：依登記簿和 R2 在新帳號重建整個資料夾樹；資料庫：用最近的 dump 還原到新的 Supabase 專案，R2 不受影響 | — |

還原一律由 admin 按下，寫進稽核紀錄。

### 7.3 還原演練

每月跑一次腳本，結果寫進證據報告：

- 隨機抽 20 個版本，從 R2 下載，比對 sha256。
- 把最新的 DB dump 還原到本機拋棄式 Postgres，比對各表筆數。

**沒演練過的備份，不算有備份。**

## 8. 公司知識：讓公司 AI 認識公司

### 8.1 四層

| 層 | 內容 | 產生方式 |
|---|---|---|
| L0 原件 | R2 裡的版本 | §7 |
| L1 文字 | 每個版本抽出的純文字，分段存放（`extractedText` 加上新的分段表），可以全文搜尋 | docx、pdf、xlsx、pptx 抽文字；Google 文件匯出 txt 或 csv；錄音的逐字稿屬於 RES-033 P3 |
| L2 文件摘要卡 | 每份文件一張：三句摘要、類型、日期、專案、相關的人與客戶、金額欄位（只標「有金額」，不抄數字） | Claude Haiku，跟著新版本更新 |
| L3 公司認識卡 | 公司簡介（服務線 web／ai／edu／mk、合作夥伴、規章 HandBook）、每個專案的總覽卡、客戶清單 | Claude 每週彙整；**Owner 確認後才成為正式版**，未確認的標「草稿」 |

### 8.2 公司 AI 怎麼用（接 RES-042 工具庫）

| 工具 | 說明 |
|---|---|
| `kb.search` | 搜尋 L1 和 L2，結果依呼叫者的專案權限和機密等級過濾 |
| `kb.read` | 讀單份文件的 L1 文字，引用格式 `doc:<refCode>@v<n>` |
| `kb.company` | 讀 L3 公司認識卡，作為公司 AI 的固定背景 |
| `drive.propose_*` | §5 的整理提案 |

第一期先用關鍵字搜尋（Postgres `pg_trgm`，對中文比內建全文搜尋穩），再搭配摘要卡讓 AI 找得到。語意搜尋需要 embedding，得另外找廠商（Anthropic 沒有自己的 embedding），先不做（Q-G）。

### 8.3 機密等級

| 等級 | 例子 | 誰的 AI 讀得到 |
|---|---|---|
| 一般 | 規格書、會議紀錄、行銷素材、HandBook | 有該專案權限的成員 |
| 內部 | 報價單、合作文件、MOU／NDA | 有該專案權限的成員 |
| 機密 | 財務試算表、`專案單` 的獎金確認單、股東會議、合約金額、人事 | 只有 Owner 和 admin |

等級預設依資料夾決定（例如 `專案單`、財務試算表直接是機密），AI 可以提議調整，由人確認。公司知識**只給內部用**，不開放給外部 agent，也不放進 Client Portal。

## 9. 和既有工作的關係

| 項目 | 處理 |
|---|---|
| `PROJIMP-B`（本機副本搬進 R2） | **被 GD-1 取代**：改成從雲端原件抓，本機副本不再使用 |
| `PROJIMP-A`（正式庫的 15 個專案） | 保留；GD-2 做「專案 ↔ 雲端資料夾」對應，由 Owner 確認 |
| `PROJIMP-C`（合約、期款） | 不變；收款狀態仍然不可由 AI 推測 |
| PROJMOD-S2（R2 專案硬碟、`ProjectFolder`） | `ProjectFolder` 改成雲端資料夾的鏡像（加上 `driveFolderId`）。里程碑和會議的 `folderId` 照用，不必另做一套 |
| RES-042 工具庫 TL-1 | `drive.*`、`kb.*` 是它的新工具組；GD-3 依賴 TL-1 |

## 10. 分期

| 期 | ID | 範圍 | 驗收 | 依賴 |
|---|---|---|---|---|
| 0 | GD-0 | Owner 回答 §11；用團隊帳號建 GCP 專案與 OAuth 用戶端；建 R2 保留鎖 | 決策紀錄 | — |
| 1 | GD-1 | **連線＋登記簿＋R2 保險庫**：admin 連線、加密 token；`OperatingAsset` 擴充欄位和 `OperatingAssetVersion`；第一次完整抓取，把每個檔案登記並存一份到 R2；changes 同步排程；**不寫雲端** | §4.3 四項實測有結果；對帳：雲端檔案數＝登記數＝有 R2 版本的數量，sha256 抽驗相符；雲端改一個檔案後，下一輪多一個版本；`verify-drive-vault` 腳本 | GD-0 |
| 1 | GD-6a | **資料庫每日備份到 R2**（GitHub Actions、加密、保留鎖）＋還原演練腳本 | 第一次 dump 還原到本機拋棄式 Postgres，筆數相符 | GD-0；可以和 GD-1 同時做 |
| 2 | GD-2 | 專案 ↔ 雲端資料夾對應、機密等級預設、權限過濾 | 15 個專案都有確認過的對應；沒有權限的成員，搜尋或 AI 都看不到別的專案和機密檔（腳本驗證） | GD-1 |
| 3 | GD-3 | **公司知識**：抽文字、分段、摘要卡、`kb.*` 工具；L3 公司認識卡草稿 | 公司 AI 回答「我們接過哪些 AI 導入案？」時，引用的都是 `doc:` 來源；機密檔不會出現在一般成員的回答裡 | GD-2、RES-042 TL-1 |
| 4 | GD-4 | **AI 命名＋整理計畫**：`NamingRule`、`ProjectTemplate`、兩棵樹對照、整批核准、執行、整批或單筆復原；原始檔名寫進說明欄 | 先在測試資料夾完成整理 → 全部復原，結果和原本完全相同；再拿一個真實專案跑，由 Owner 核准 | GD-1（先有備份）、GD-2 |
| 5 | GD-5 | 自動駕駛（每個專案各自開關）＋每日摘要 | 新檔案在一輪同步內完成歸檔或進待確認；每日摘要的每一筆都能復原 | GD-4 |
| 5 | GD-6b | 還原介面（admin）：單檔回到舊版本、重建被刪的檔案、專案回到某一天 | 四種情況（§7.2）各跑一次 | GD-1、GD-4 |

**順序的硬規則**：GD-1 的對帳通過之前，不做任何會寫雲端的功能。

UI 部分（GD-2 以後的專案頁、整理計畫、還原介面）動手前，要依 AGENTS.md §15 先取得 Owner 指定的 REF-003 UI ID，並核准畫面提案。

## 11. Owner 決定

**2026-12-04 Owner：「照建議採納」**——下表每一列都以「建議」欄為準。第一版的 Q1（採用雲端）已經由第二輪指示回答：雲端是工作面，同時 R2 存同一份。

| # | 問題 | 建議（已採納） |
|---|---|---|
| Q-A | 自動整理的方式：先整批核准每個專案的整理計畫，之後才開自動駕駛？ | 是；機密檔和 `[共用]` 資料夾永遠只提案 |
| Q-B | R2 保險庫的保留鎖要多久？ | 文件版本 365 天、DB dump 90 天。保留鎖期間任何人都刪不掉，包括 Owner；如果要永久保留，就是永遠刪不掉 |
| Q-C | Supabase 是哪個方案？DB 備份用 GitHub Actions 跑可以嗎？ | 用 GitHub Actions；需要在 GitHub 設定 DB 連線字串與加密金鑰（Owner 操作） |
| Q-D | 專案分區名稱和預設檔名規則（`YYYYMMDD_類型_主題（專案簡稱）`）？ | 照「專案結構設計」五區加上 `00_待整理`、`[共用] 對客戶` |
| Q-E | 機密等級的預設對應表（§8.3）？ | 照表；`專案單`、財務試算表、股東會議為機密 |
| Q-F | Lily 擁有的檔案：API 改不了的話，要不要轉移擁有權給團隊帳號？ | 要，人工在雲端操作；系統列出清單 |
| Q-G | 語意搜尋要不要另外接 embedding 廠商？ | 先不要，等 GD-3 用過關鍵字加摘要卡再看夠不夠 |
| Q2 | 用哪個帳號連線？ | 團隊帳號 edtech YZ |
| Q3 | 系統內的檔案權限？ | 依專案權限加機密等級；Owner 和 admin 看得到全部 |
| Q4 | AI 對雲端的寫入範圍？ | 改名、搬移、建資料夾（依 Q-A 的整批核准或自動駕駛）；刪除和改共用權限永遠不做 |

### 11.1 GD-0：Owner 要親自做的事

agent 不能代為操作，做完回報即可。

1. **Google Cloud**：用團隊帳號（edtech YZ）登入 Google Cloud Console，依序：
   - 建立專案，啟用 Google Drive API。
   - OAuth 同意畫面選「外部」，加入 `drive` scope，發布狀態設為「正式版」，不送驗證。
   - 建立網頁應用程式的 OAuth 用戶端，重新導向 URI 填正式站 `https://www.person.yzedtech.com/api/drive/oauth/callback`，本機測試另外加 `http://localhost:3000/api/drive/oauth/callback`。
   - 把 client ID 和 secret 設定到 Vercel 環境變數。名稱由 GD-1 定，屆時會列出來。
2. **R2 保留鎖**：GD-1 第一次抓取完成、對帳通過之後才設。Q-B 的期限一設下就刪不掉，所以不要提早。
3. **GitHub secrets**（GD-6a）：資料庫連線字串、備份加密金鑰、R2 寫入金鑰，在 GitHub 的 repo 設定裡新增。
4. **告訴 agent Supabase 是哪個方案**（Q-C 的前半）：決定我們自己的每日 dump 是主要備份，還是 Supabase 內建備份之外的第二層。

## 12. 不採用的做法

- **只留雲端、R2 不存（本文第一版）**：雲端帳號出事、有人誤刪或覆蓋時沒有退路，公司 AI 也得每次即時去雲端讀；Owner 第二輪已經否決。
- **雙向同步**：R2 副本只能新增，從源頭排除衝突；還原一律新增版本，不覆蓋。
- **把檔案搬進 R2、雲端改為只讀（RES-033 原路線）**：大家仍然在雲端工作，本機副本已經落後 4 個專案，說明「搬一次」一定會分家。
- **服務帳戶或共用雲端硬碟**：消費者帳號用不了。以後如果升級 Google Workspace，可以改用，登記簿和保險庫不必改。
- **把檔名或資料夾路徑放進 R2 key**：中文和全形字元在簽章時會出現原因不明的 403，而且 R2 不能改名。改用內容雜湊當 key，路徑和檔名只存在 DB。
- **整理全自動、不先核准**：第一次整理是大規模改動，同事看到的雲端會整個變樣；先整批核准一次，之後只對新檔案自動處理。

## 13. 風險與停止條件

- §4.3 的實測結果如果和文件推論不同：**停**，由 Owner 在「送 Google 驗證」和「升級 Workspace」之間選擇。
- 系統自己的改名造成雲端 `version` 變動、因此不斷產生新版本：GD-1 要先確認並排除，否則保險庫會被灌爆。
- 保留鎖一旦設下，期間內刪不掉，有人要求刪除時無法照辦。設定前 Owner 要知道這件事（Q-B）。
- 自動整理會改變同事每天看到的雲端。GD-4 第一次在真實專案執行前，Owner 要先通知同事。
- 公司知識裡有財務、人事資料：權限的腳本驗證沒過，GD-3 不上線。
- 只有 Owner 能操作 GCP、OAuth 同意畫面、GitHub secrets、R2 保留鎖；agent 不代為建立憑證或授權。

## 14. NANDA／AgentFacts-lite

- 公司 AI 的 manifest 加入兩組工具：
  - `kb.*` 讀取工具：`riskLevel: low`，輸出依權限與機密等級過濾。
  - `drive.propose_*`：`riskLevel: medium`，`requiresHumanApproval: true`。
- 自動駕駛的寫入，屬於人核准過整理計畫之後的伺服器規則動作，不是 AI 臨時決定的寫入；每一筆都記在 `DriveAction`，可以復原。
- `externalRegisterable: false`；不開放外部 agent 讀取公司知識或雲端清單。

## 15. 來源

- Google Drive API：[About shared drives](https://developers.google.com/workspace/drive/api/guides/about-shareddrives)、[Scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)、[Retrieve changes](https://developers.google.com/workspace/drive/api/guides/manage-changes)、[About files](https://developers.google.com/workspace/drive/api/guides/about-files)、[files resource（version、md5Checksum、appProperties）](https://developers.google.com/workspace/drive/api/reference/rest/v3/files)、[files.export（10 MB 上限）](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/export)、[Export formats](https://developers.google.com/workspace/drive/api/guides/ref-export-formats)、[Uploads／轉檔](https://developers.google.com/workspace/drive/api/guides/manage-uploads)、[Revisions](https://developers.google.com/workspace/drive/api/guides/manage-revisions)、[Downloads](https://developers.google.com/workspace/drive/api/guides/manage-downloads)、[Google Picker](https://developers.google.com/workspace/drive/picker/guides/overview)
- Google OAuth：[Refresh token expiration](https://developers.google.com/identity/protocols/oauth2#expiration)、[Unverified apps](https://support.google.com/cloud/answer/13463073)、[Verification exceptions](https://support.google.com/cloud/answer/13464323)
- Cloudflare R2：[Bucket locks](https://developers.cloudflare.com/r2/buckets/bucket-locks/)、[Pricing](https://developers.cloudflare.com/r2/pricing/)
- Supabase：[Database backups](https://supabase.com/docs/guides/platform/backups)
