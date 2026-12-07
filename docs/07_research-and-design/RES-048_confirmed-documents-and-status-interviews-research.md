# RES-048 確認文件（Artifacts）與實況訪談：讓系統跟著真實情境同步

- 日期：2026-12-05
- 狀態：**研究完成，提案 B 建議採用；資料表變更與幾項邊界待 Owner 決定（§9）**。本文件不改程式、不建資料表。
- 依據：Owner 2026-12-05 對「原型遷移問題清單」10 項的回覆與追加指示
  - 2「計入獎金也會是參考，真正決定獎金的會是現在還沒開發的功能 Artifacts，也就是我這邊公司文件產製的獎金單為主，這些產製的文件上傳上去選定一個確認的文件的話，網頁所顯示的資料要能更新同步」
  - 3「一樣會連到 Artifacts……預算單為主」
  - 10「WIP 應該要用 AI 訪談的方式，用訪談文字來進行情況同步的判斷，很多公司其他要評估實際狀況的，應該都要用 AI 訪談的方式集中記錄分析，才能跟著時序去走，然後還有日誌的文字也是一層很重要的」
  - 追加：「這才是真正去更新系統各種細節，降低管理時間的方法，也是系統與真實情境同步的方式」
- 相關：`RES-042`（公司 AI 工具庫、訪談 AI）、`RES-043`（公司文件系統、R2 只新增）、`RES-044`（財務可信度、FIN-10、FIN-11 月結助理）、`RES-046`（write-protocol 修改確認機制）、`RES-047`（專案雲端資料夾）、`PLN-077`（工作台改版）、原型遷移清單（`Claude outputs/原型遷移問題清單_20261205.xlsx`）

---

## 1. 問題：系統的數字與實況各走各的

今天系統裡的「管理數字」有三種來源，但畫面上看不出差別：

| 數字 | 現在怎麼來 | 問題 |
|---|---|---|
| 專案獎金 | 瀏覽器用帳本算可分配毛利 × min(獎金率, 上限)（`runtime.js:349-362`）；里程碑獎金在標記「已達成」時計入（`cashflow-contract.source.js:630-638`） | 真正發的是 Owner 做的獎金單，系統數字與它沒有關係；獎金單抽屜還寫死 `BS-2026-09-003`（`runtime.js:5910-5935`），結算閘門寫死 `PRJ-2026-004`（`runtime.js:416-419`） |
| 預算 | 專案預算 `budgetAmount` 與每期 `budgetAmount` 都是人填（`schema.prisma:1807-1810, 3066`），毛利與異常 A8 只讀專案預算 | 真正的預算在預算單；兩條預算線互不相通 |
| 實況（WIP、卡點、進度） | WIP 是「Doing＋Review 件數」，卡點是任務的 `blocker` 文字欄，老化風險由規則算（`runtime.js:390-397`） | 件數不是實況；人真正說的情況在日誌、Standup、對話裡，沒有被收進來 |

而且多數「系統算的」數字在瀏覽器裡算（封帳快照、獎金、毛利），伺服器只檢查「只能新增」，不重算。

Owner 的方向是：**事實來源是人確認過的東西——確認的文件、本人確認過的訪談——系統算的只是參考**。這同時是降低管理時間的方法：系統先把文件與訪談準備好，人只做確認，不再到處改數字、開進度會議。

---

## 2. 現有可以沿用的（盤點，附出處）

1. **確認文件的家**：`OperatingAsset`（`schema.prisma:2376-2465`）是專案檔案唯一的家（RES-033 OD-E、RES-043 §3.2），有永不重生的 `refCode`、`projectId`、`contentHash`、`extractedText`、機密等級；`OperatingAssetVersion`（`:2472-2502`）只新增、`onDelete: Restrict`、帶 `sha256` 與 `seq`。「確認的是哪一版」可以精確指到 `assetId + seq + sha256`。**缺的是「確認」本身**：文件類型、對象、確認狀態、確認人。
2. **「AI 讀文件 → 人一次確認 → 寫回」已經有範本**：FIN-11 月結助理（`finance-close-ai.source.js:105-199`、`finance-close-ai.service.ts:28-112`；RES-044 §18）：上傳 401 PDF → AI 讀出數字 → 過濾 → 負責人按一次才寫入。
3. **「提案 → 確認」的資料形狀**：`ProjectDriveLink` 的 PROPOSED／CONFIRMED＋`decidedBy/At`（`schema.prisma:2536-2562`）；kit 的 write-protocol（冪等、版本不同標 stale、修改紀錄帶提案編號；`yz-ecosystem-kit/packages/write-protocol`，本 repo 尚未同步）。
4. **只新增的守門寫法**：`applyPeriod` 的快照前段比對（`operating-commands.service.ts:1748-1757`）。
5. **獎金、預算的權限已就位**：FIN-10（只有負責人寫、成員只看參與專案）、SSOT-10 伺服器守門、SSOT-13 專案參與者。
6. **訪談的接法**：RES-042 的工具庫、`interview.*` 三支只讀工具（`toolsets/interview.ts`）、研究類雙層阻擋、撤回同步排程、預算分份。
7. **日誌的時序資料**：`OperatingDayLog.occurredAt`、`OperatingTodayIssue`（標記、完成、延後）、`OperatingRequest` 回覆追蹤、`OperatingDecision`、承諾履行紀錄、`ProjectTask.blocker/startedOn`；Standup 與 1:1 的「阻礙、需要支持」目前是自由文字（`runtime.js:276-279, 3858-3864`）。

**缺的**：確認文件登記、欄位抽取與確認值、確認值與系統試算並存的讀取規則、伺服器端的參考值計算、文件產生器（FIN-3 原設計要伺服器產 PDF、存 R2，實作時略過）、訪談實體與時序表、實況訊號。

---

## 3. 外部參考（取什麼、不取什麼）

| 來源 | 取的 | 不取的 |
|---|---|---|
| [docxtemplater](https://docxtemplater.com/pricing/)（核心 MIT／GPLv3） | Word 範本由人維護、`{tag}` 不執行程式；免費的迴圈與條件足夠管理文件 | 付費模組（圖片、HTML、子範本）——Logo 直接放範本 |
| [docx-templates](https://github.com/guigrpa/docx-templates)（MIT） | 次選 | 範本可執行 JS，官方說 `vm` 沙箱不是安全機制 |
| [Gotenberg](https://github.com/gotenberg/gotenberg)（MIT） | docx → PDF 轉換器，另外架、自建映像加 Noto CJK | 不能放 Vercel；沒裝中文字型會靜默缺字 |
| Carbone、docassemble、pandoc、react-pdf、Typst | docassemble 的「先問答再組文件」流程；Typst 之後做不需人改的月報 | Carbone 授權不是 OSI 開源；docassemble 要 Python＋Docker；react-pdf 中文斷行要自己寫、產出不能讓人改 |
| [Accord Project](https://www.npmjs.com/package/@accordproject/cicero-core) | 每份範本都有欄位 schema，抽取結果對 schema 驗證 | 整套導入太重 |
| DocuSign Agreement Manager、PandaDoc（概念層） | 欄位目錄有版本、可重跑抽取；產生時注入的欄位完成後讀回 | 不爬、不抄商業產品內容 |
| [Documenso](https://github.com/documenso/documenso)、[OpenSign](https://github.com/OpenSignLabs/OpenSign)（AGPL） | 完成證書＋稽核軌跡的概念 | AGPL 程式碼不嵌入；2～10 人內部確認不需要電子簽 |
| [Paperless-ngx](https://github.com/paperless-ngx/paperless-ngx)（GPL-3.0） | 欄位是附在文件上的 metadata | 另一套 Django 系統 |
| [Anthropic Interviewer](https://www.anthropic.com/research/anthropic-interviewer) | 人寫目標 → AI 擬指南、人審定 → 10～15 分鐘適應式訪談 → 人與 AI 一起分析並附原話；作者自列限制：自述與實際行為有落差 | — |
| [Wuttke 等 2024](https://arxiv.org/abs/2410.01824) | AI 訪談者遵守指南的程度與人類訪談員相當，回答更長 | — |
| [arXiv 2509.12709](https://arxiv.org/html/2509.12709v1) | 追問可能流於表面、可能誤解：保留完整紀錄、追問設上限 | — |
| [Braun & Clarke](https://www.sfu.ca/~palys/Braun&Clarke-2021-ReflexiveThematicAnalysis.pdf)、[Dunivin 2025](https://par.nsf.gov/servlets/purl/10639622)、[Zhang 2024](https://arxiv.org/abs/2403.06607) | 歸納主題由人做；AI 只做固定 codebook 的演繹式編碼，κ 約 0.46～0.74、很依賴設計，要定期抽樣複核 | 讓 AI 自己「發現主題」 |
| [The Progress Principle](https://www.library.hbs.edu/working-knowledge/how-small-wins-unleash-creativity) | 題目聚焦「進展」與「卡點」 | 情緒分數 |
| [Atlassian Health Monitor](https://www.atlassian.com/team-playbook/health-monitor/project-teams) | 士氣只在團隊層級、先各自評再收斂 | 個人分數 |
| [ICO 員工監控指引](https://ico.org.uk/about-the-ico/media-centre/news-and-blogs/2023/10/ico-publishes-guidance-to-ensure-lawful-monitoring-in-the-workplace)、[EU AI Act 第 5(1)(f) 條](https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-5) | 事前告知、讓成員參與；不推論情緒（台灣不直接適用，當設計紅線） | 文字情緒推論 |
| [Formbricks](https://formbricks.com/docs/api-reference)、Standup Raven 等 | 問卷定義、作答、聯絡人屬性分開的資料模型；作答窗與提醒 | 導入整套（AGPL open-core） |
| [Claude Citations](https://platform.claude.com/docs/en/build-with-claude/citations) | `cited_text` 保證指向原文，用來讓每個抽出的欄位附原文位置 | 研究回報指出 citations 不能與 structured outputs 同時用，實作前要再對官方文件確認；保守做法是兩步：先帶引用抽取，再用自己的 schema 驗證 |

---

## 4. 三提案

### 提案 A：最小補洞

- 文件：在專案檔案上加一個「設為確認文件」的勾選，旁邊手填確認金額；系統試算照舊。
- 實況：沿用外部 interview-ai 的月訪談，AI 只讀。
- 優點：一兩輪就能做完，不動資料表太多。
- 缺點：確認值仍是人手抄，文件與數字沒有綁定；訪談沒有時序、沒有和日誌交叉比對；管理時間沒有真的變少。**否決**：沒有回答 Owner「系統與真實情境同步」的核心。

### 提案 B：一個「確認層」，兩條管線（建議）

所有管理數字分成三種來源，畫面一律標示：**已確認（文件或本人）／系統試算（參考）／沒有資料**。兩條管線都只產「待確認」，人確認後才寫進確認層。

1. **確認文件管線（Artifacts）**：範本產生（系統把已知數字填好）→ 人在 Word 或雲端修改 → 上傳定稿 → 抽取欄位（Word 內容控制項確定性讀回，讀不到才用 AI 並附原文位置）→ 逐欄確認 → 寫入確認層。
2. **實況訪談管線**：每週 3～5 分鐘文字 check-in（固定四題＋最多兩次追問）＋日誌文字＋任務狀態 → AI 以固定 codebook 編碼成「實況觀察」草稿 → **本人**確認、修改或隱藏 → 才進專案的實況與訊號。

- 優點：文件與訪談都成為可追溯的事實來源；系統負責「準備」，人只負責「確認」；確認層讓畫面上每個數字都說得出來源。
- 缺點：要新增資料表（要 Owner 核准）；要先修兩個前置缺陷（§7）。

### 提案 C：導入外部平台

- 文件管理導入 Paperless-ngx 或電子簽（Documenso），問卷導入 Formbricks，資料倉儲做事件溯源。
- 優點：功能完整。
- 缺點：三套另外的系統（Django、AGPL、自架），資料要同步進來，權限邊界變複雜，對 2～10 人公司過重。**否決**。

**選 B**，理由：沿用既有的檔案家（OperatingAsset）、確認範本（FIN-11）、權限（FIN-10、SSOT-10、SSOT-13），新增的只有「確認層」與「訪談」兩組表；兩條管線共用同一個讀取規則，畫面只要改一處就能標示來源。

---

## 5. 設計：確認層

### 5.1 讀取規則（全站同一條）

```
有效值 = 最新一筆未被取代的「已確認」值
         沒有 → 系統試算值（標「參考」）
         也沒有 → 「沒有資料」
```

- 畫面同時顯示：`已確認（獎金單 v3）52,000 ｜ 系統試算 48,000 ｜ 差 +4,000`；差額小於容差（可設定，預設 1%）只顯示確認值。
- 確認之後系統試算又變動 → 顯示「確認後有變動」並產生訊號；**絕不自動改掉已確認值**。
- 系統試算值改在伺服器算（至少在確認當下算一次並存快照），不再只靠瀏覽器。

### 5.2 確認文件狀態機

```
DRAFT（範本產生 v1）
  → IN_REVIEW ⇄ CHANGES_REQUESTED（每次修改都是新版本）
  → FINAL_UPLOADED（定稿，雜湊鎖定）
  → EXTRACTED（每欄附讀取方式與原文位置）
  → CONFIRMED（有權限的人逐欄核可）
  → SUPERSEDED（新版確認後自動轉入）｜VOIDED（原因必填）
```

- 同一個（文件類型、對象、期間）最多一份 CONFIRMED。
- 金額類：上傳的人不能自己確認（maker-checker）；兩人公司允許負責人自核，但標「自核」（待 Owner 決定，§9 Q2）。
- 所有事件寫進只新增的稽核紀錄（沿用 `OperatingAuditEvent`）。

### 5.3 第一批文件類型與綁定

| 文件 | 對象 | 綁定的欄位 | 誰看得到確認值 |
|---|---|---|---|
| 獎金單 | 專案 × 結算期 × 人 | 每人獎金、里程碑獎金、閘門是否達成 | 負責人全部；成員只看自己那一列（待 Q3） |
| 預算單 | 專案（＋每一期） | 專案預算、每期預算、成本類別上限 | 負責人；參與者照 FIN-10 |

之後可以加：報價單、驗收單、月報（月報可以改由 Typst 產、不需人改）。

### 5.4 資料表草案（**提案，不建；要 Owner 核准**）

| 表 | 用途 | 關鍵欄位 |
|---|---|---|
| `ArtifactTemplate` | 範本與欄位 schema（有版本） | `kind`、`version`、`fieldSchema`（key、型別、單位、綁定目標、必填）、`templateAssetId` |
| `Artifact` | 一份確認文件 | `kind`、`subjectType/subjectId/period`、`status`、`assetId`（→ OperatingAsset）、`confirmedVersionSeq`、`supersededById`、`voidReason` |
| `ArtifactExtraction` | 某一版抽出的欄位 | `artifactId`、`versionSeq`、`fields[]`（key、value、method: sdt｜ai、locator／cited_text、confidence） |
| `ConfirmedFact` | 確認層（只新增） | `subjectType/subjectId`、`field`、`value`、`unit`、`sourceKind`（artifact｜interview）、`sourceId`、`versionSeq`、`systemValueAtConfirm`、`confirmedBy/At`、`supersededAt`、`visibility` |

### 5.5 管理時間怎麼變少

- 產生：系統把專案、帳本、里程碑已知的數字預填進範本，人只改差異。
- 抽取：產生時欄位包在 Word 內容控制項，上傳後確定性讀回；Google Docs 編輯後可能被剝掉，才用 AI 抽取並附原文位置。
- 確認：一個檢查器裡逐欄打勾，像 FIN-11 一樣一次寫入；確認後相關畫面（專案財務、薪資試算、月結異常）自動改讀確認值。

---

## 6. 設計：實況訪談

### 6.1 和研究訪談分開

RES-042 的研究訪談（IRB）永遠不給公司 AI，這一點不變。本文件的是**內部實況訪談**：公司自己的營運資料，存在 Personal OS，但**本人確認前只有本人看得到**。

### 6.2 節奏與題型

- **每週** check-in，3～5 分鐘、作答窗 48 小時，可以跳過、不追討；出現在訊號「待處理」與右側 AI 分段。
  - 固定四題（每週重問才能看趨勢）：本週完成了什麼／現在卡在哪（類型＋等誰）／下週要做什麼／進度信心 1～5。
  - 一題選答的團隊狀態自評（只在團隊層級彙總）。
  - AI 依回答追問，每題最多 1～2 次。
- **里程碑**：10 分鐘回顧（做得好的、意外、風險、需要的支援）。
- **每月**：人看歸納主題；AI 只做固定 codebook 的編碼，每月抽樣複核。
- 題庫先找 1～2 人試訪再上線。

### 6.3 從文字到實況

```
訪談回答 ┐
日誌文字 ├→ AI 依 codebook 編碼（WIP、卡點類型、等誰、風險、進度信心）
任務狀態 ┘      每筆附原話、日期、來源連結、信心
                 → 強度：單一來源＝線索；兩個以上來源互相印證＝訊號；來源矛盾＝需要對話
                 → 本人確認／修改／隱藏
                 → 專案「實況」時間軸、訊號、WIP
```

- 日誌只讀圓展空間；私人日誌只給本人自己的實況草稿，永遠不進專案視圖。
- WIP 改成「本人說正在做的＋任務狀態」交叉比對，不再只數件數。
- 不做個人分數、不做排名、不從文字推論情緒；士氣只有本人自評、團隊層級彙總。
- 主管（負責人）只看到本人確認過的觀察。

### 6.4 資料表草案（**提案，不建；要 Owner 核准**）

| 表 | 用途 | 關鍵欄位 |
|---|---|---|
| `StatusInterviewTemplate` | 題目與 codebook（有版本） | `kind`（weekly｜milestone）、`version`、`questions`、`codebook` |
| `StatusInterviewSession` | 一次訪談 | `seat`、`projectId?`、`week`、`status`（open｜answered｜skipped｜expired）、`opensAt/closesAt` |
| `StatusAnswer` | 原始回答與追問（有保留期限） | `sessionId`、`questionKey`、`text`、`followups`、`purgeAfter` |
| `StatusObservation` | 實況觀察（時序） | `seat`、`projectId`、`code`、`value`、`quotes[]`（來源、位置）、`strength`、`confidence`、`personState`（pending｜confirmed｜edited｜hidden）、`observedOn` |

本人確認的觀察中，需要成為「數字」的（例如某專案的進度信心）同樣寫進 `ConfirmedFact`（`sourceKind: interview`），走同一條讀取規則。

### 6.5 保留與告知

- ~~原始逐字稿保留 90 天（待 Q5），之後只留本人確認過的觀察。~~
- **Owner 決定（2026-12-06，Q5）：訪談原文一直保留，90 天後進入封存（不刪）。** 封存後本人與負責人仍看得到原本看得到的內容；AI 不再讀封存的原文。實作：`status_answers.archived_at`、`status_interview_sessions.archived_at`，排程 `/api/cron/status-interview` 只標封存、沒有刪除路徑（PLN-077 第 23 輪）。
- 上線前告知成員：問什麼、誰看得到、留多久、怎麼隱藏或刪除。

---

## 7. 前置條件（先做，不然會出事）

1. **AI-02**：AI 對話分享前的檢查不含金流資料，`setShared` 也不擋金流助理。獎金單、預算單一旦進 AI，分享出去就外洩。**要先修**（權限類，Owner 核准）。
2. **系統試算移到伺服器**：至少在確認當下由伺服器算一次參考值並存快照，否則「差額」不可信。
3. **`reports` 整包覆寫**：月結報告的「已核准」伺服器沒有保護；確認層上線前補上只新增或核准鎖定。
4. **JRN-12**：日誌物件、留言、請求的伺服器權限，在日誌文字進入實況管線前要補（Owner 核准）。

---

## 8. 實作切片（依序；每一片都能單獨驗證）

| 編號 | 內容 | 驗收 | 驗證 | 需要 Owner |
|---|---|---|---|---|
| ART-0 | 前置：AI-02、伺服器參考值、`reports` 保護 | 分享金流對話被擋；參考值伺服器可重算 | roundtrip 新案例（修正前會失敗） | AI-02 核准 |
| ART-1 | 資料表：Artifact、ArtifactTemplate、ArtifactExtraction、ConfirmedFact | migration 只新增；讀取規則純函式 | db:validate、純函式檢查、拋棄式 DB | 資料表核准 |
| ART-2 | 產生器：docxtemplater 核心＋獎金單、預算單範本；產出進 R2／OperatingAsset | 下載的 docx 欄位正確、中文正常 | 產生檢查腳本、實際開檔 | 範本內容 |
| ART-3 | 上傳定稿＋抽取（內容控制項讀回，退路 AI＋原文位置）＋逐欄確認 | 一次確認寫入確認層；maker-checker | roundtrip、harness | Q2 |
| ART-4 | 讀取改走確認層：專案財務、薪資試算、月結異常顯示「已確認／試算／差」；移除寫死的 BS-2026-09-003、PRJ-2026-004 | 成員只看自己的確認值 | store-scope 檢查、harness | Q3 |
| ART-5 | 取代、作廢、確認後變動提醒（進訊號） | 不自動改確認值 | harness | — |
| ART-6 | PDF：Drive 匯出或 Gotenberg | 中文不缺字 | 實際轉檔 | Q1 |
| ITV-1 | 資料表：訪談四張表 | migration 只新增 | db:validate、拋棄式 DB | 資料表核准 |
| ITV-2 | 每週 check-in：訊號「待處理」＋右側 AI 分段作答，追問上限 2 | 可跳過；48 小時窗 | harness、AI 回應檢查 | Q4 |
| ITV-3 | 編碼成實況觀察草稿，本人確認／修改／隱藏 | 未確認的負責人看不到 | 權限檢查 | — |
| ITV-4 | 交叉比對日誌（圓展空間）與任務 → 線索／訊號／需要對話；專案「實況」時間軸 | 每筆附原話與來源 | 抽樣人工複核 | JRN-12 核准 |
| ITV-5 | WIP 改用訪談＋任務；里程碑回顧訪談 | WIP 來源可追溯 | harness | — |
| ITV-6 | 保留期限排程、告知頁、每月抽樣複核 | ~~期限到自動清除原文~~ → 原文一直保留，90 天後只進入封存、不刪；封存後 AI 不讀（Owner 2026-12-06 決定） | cron 檢查 | Q5（已決定） |

畫面相關切片動工前，依 AGENTS.md §15 由 Owner 指定 REF-003 的 UI ID。

---

## 9. 待 Owner 決定

| # | 問題 | 建議 |
|---|---|---|
| Q1 | PDF 定稿用 Google 雲端匯出，還是另外架 Gotenberg？ | 先用雲端匯出（不多架服務），版面不行再架 Gotenberg |
| Q2 | 金額類文件要不要「上傳的人不能自己確認」？ | 要，但兩人公司允許負責人自核並標「自核」 |
| Q3 | 成員看得到自己的獎金確認值嗎？ | 只看自己那一列，看不到別人 |
| Q4 | 每週 check-in 的四題與時間（例如週五下午開、週日晚上關）？ | 照 §6.2 四題，週五開、48 小時 → **2026-12-06 定案：台灣時間週五 09:00 開到週日 09:00** |
| Q5 | 訪談原文保留多久？ | 90 天，之後只留本人確認的觀察 → **Owner 2026-12-06 決定：原文一直保留，90 天後進入封存（不刪）** |
| Q6 | 資料表變更（ART-1、ITV-1）是否核准？ | 核准，只新增欄位與表 |
| Q7 | 第一批文件是獎金單與預算單嗎？要先給範本 Word 檔 | 是；請提供目前用的獎金單、預算單 |
| Q8 | AI-02、JRN-12 這兩個權限修正是否核准先做？ | 核准，列為 ART-0 |

---

## 10. NANDA Agent Protocol Gate（ARC-028）

會新增兩個內部 AI 能力：**文件欄位抽取**（`artifact.extract`，propose 類）與**實況訪談者**（`status.interview`、`status.code`，propose 類）。

- 身分與提供者：公司 AI（Claude），走 RES-042 的工具庫，各自是工具組預設，不是獨立 agent。
- 能力與權限：只讀被授權的文件與本人的回答；輸出一律是「待確認」提案，不能直接寫確認層。
- 可觀測性：每次抽取與編碼都記錄 `sentRefs`、引用、用量（沿用 `OperatingAiMessage`）。
- 狀態：internal runtime（尚未實作）；`externalRegisterable: false`；不對外註冊、不給外部 agent 任何私人資料。

---

## 11. 被否決的做法

- 讓 AI 抽出的數字直接寫回（一律逐欄確認並附原文位置）。
- 確認後覆寫系統試算值（並列顯示、保留差異）。
- docx-templates 開放一般使用者上傳範本（範本可執行 JS）；docxtemplater 付費模組；嵌入 AGPL 程式碼。
- 從文字推論士氣或情緒、個人分數或排名、主管比本人先看到。
- 只有單一來源就下結論。
- 導入外部平台（提案 C）。

## 12. 預期效益（待量測，量法已定）

| 效益 | 指標 | 量法 |
|---|---|---|
| 管理時間 | 每月做獎金單、預算單的時間；每週進度會議時間 | 上線前後各記兩週 |
| 數字可信度 | 管理畫面上「已確認」來源的數字比例；確認後漂移次數 | 確認層統計 |
| 實況同步 | WIP 與卡點有原話來源的比例；本人確認率；從卡點出現到被處理的天數 | 實況觀察時序 |
| 負擔 | check-in 完成率、平均作答時間、跳過率 | 訪談場次統計 |

## 13. 延後項的 Owner 決定與實作（2026-12-07 #68～#71 · PLN-077 第 44 輪）

| # | 項目 | 決定 | 實作位置 |
|---|---|---|---|
| #68 | 錄音 | 節奏紀錄與活動的錄音：R2、可播放與下載、不做逐字稿、AI 不讀；上傳者、該節奏或活動的參與者、負責人（一律）可聽；個人節奏只有本人與負責人；只有上傳者能刪，30 天內可還原、之後封存（列與 R2 檔案都不刪）；只收音訊、單檔 200 MB（伺服器驗副檔名、MIME，完成時向 R2 對大小與型別） | `src/lib/operating-media/media-rules.ts`、`operating-media.service.ts`、`/api/company/operating/media`、`operating-media.source.js` |
| #69 | 里程碑回顧訪談 | 標已達成時，該專案每位參與者各開一場（打開營運才建立、不寄信）；§6.2 四題、可跳過、7 天、追問上限 2；另一組 codebook（做得好、意外、風險、需要支援）；本人確認後負責人才看得到；明文不進獎金、確認層、考核 | `project_milestones.completed_at`、`status_interview_sessions.subject_ref`（week 存 `M-<id>`，沿用既有唯一鍵）、`status_observations.kind` |
| #70 | 每月抽樣複核 | 負責人複核；只抽上月本人已確認或修改的觀察；每月 10 筆、每分類至少 1 筆、系統固定抽；只判分類對錯；結果只有分類層級的正確率與本人修改／隱藏率；不分人、不排名、不送 AI | `status_coding_reviews`（外鍵 RESTRICT）、`drawSample`、`codingSummary` |
| #71 | 團隊狀態自評 | 每週第 5 題，1～5、可不答、不收文字、不送 AI、不編碼；全員看同一份分布，即使只有 2 人也顯示（Owner 接受兩人時看得到對方分數）；旁邊一行「目前 N 人回答」 | `WEEKLY_QUESTIONS` 第 5 題（範本第 2 版）、`teamPulseOf` |

另外：模型已計費但我方逾時或丟錯時，帳本保留預留時的估價並標 `estimated`（不記 0）；`client_refs` 只保留最近 64 個；1181～1300 寬時今天表格收掉「類型」「日期」兩欄，讓實況欄留在可見範圍。

### 13.1 看著題目錄音回答＋狀態更新建議（Owner 2026-12-07 #74～#76）

| # | 決定 | 實作 |
|---|---|---|
| #74 | 訪談主要模式改成看著文字題目、一題錄一段（或幾段）音；錄音是訪談原文：只有本人可聽、永久保存、90 天後封存、不刪 | `status_answer_recordings`（外鍵 RESTRICT、沒有刪除路徑）；`recStart`／`recFinish`、`GET ?rec=`（只有本人，負責人也是 404） |
| #75 | Claude Messages API 不收音訊（官方 Messages API 參考頁的內容區塊只有文字、圖片、文件等），不換供應者；AI 只讀本人確認過的文字，產生「狀態更新建議」，每筆附題號、錄音段、原話；本人確認才寫入。寫回範圍由伺服器判斷：本人只寫本人的（自己任務的卡點、自己帶的專案的里程碑風險、狀態觀察），負責人另可改專案健康；金額、獎金、確認層一律不寫 | `status_suggestions`；建議產生在送出時（佔帳 step=suggest、上限 1；模型沒接上走規則版）；寫回在 `status-suggestion.service.ts`，套用時再查一次權限 |
| #76 | 轉文字用瀏覽器裡的離線 Whisper（音檔不離開裝置）；第一次載入前顯示模型大小、可取消；輸出轉成繁體（台灣字形，只換字不換詞）；文字先給本人看、可改，確認後才交 Claude；跑不動就打字或用系統聽寫；不用 Web Speech API、不接雲端轉寫 | `@huggingface/transformers` 4.3.2（Apache-2.0）在 Web Worker 跑 `onnx-community/whisper-small`（q8，約 250 MB，電腦預設）或 `whisper-base`（q8，約 77 MB，手機預設）；`opencc-js` 1.4.2（MIT／Apache-2.0）cn→tw；只在按「轉成文字」時動態載入 |

實測（Mac，合成的台灣口音國語 4 句，各加一份加噪版本，字錯率 CER）：whisper-small q8 3.7%／3.9%、whisper-base q8 14%／17%、whisper-tiny q8 18%／25%。Chromium（WASM）速度：base 約 0.75 倍即時、small 約 1.3 倍即時（一分鐘錄音約 80 秒）；模型第一次下載 base 約 36 秒、small 約 110 秒，之後讀快取 2 秒內。手機沒有實機可測，列為驗收時要實測的項目。

安全驗證第一次修正（2026-12-07）：團隊自評只有 1 人回答時伺服器不給分布、畫面寫「回答人數不足，暫不顯示」（2 人以上照 #71 顯示）；轉文字提示改成「轉文字在這台裝置上進行，不會把聲音送到其他服務」（錄音本身依 #74 存在公司空間）；套用建議寫回卡點與里程碑風險改以本人名義走命令管線（同一套守門、命令紀錄、版本號），專案健康在一個交易裡寫健康、備註與稽核；寫回前核對建議種類與對象代號前綴（tk:／ms:／pj:）；隱私探針加入本輪的錄音、建議、團隊自評原文、里程碑回顧原文與節奏紀錄錄音標記。
