# RES-046 組織 AI 生態圈參考架構：知識層、結構層、模組主次與共用套件

- 日期：2026-12-05
- 觸發：Owner 2026-12-04：「跨 session 看一下春嬌在地政士、圓展公司 AI 和阿麒在商會，我想做一個專案，讓不同組織的 AI 可以模組化、共同補上彼此的優點……幫助下一個公司組織的導入，工具庫有些可以共用，大幅降低下一個公司導入企業 SSOT 和 AI 的門檻。」2026-12-05：「另外各自的網站是那個 AI 的可利用資源，但現在好像有斷層」「回來生態這邊要補上整體規劃，從知識層、結構層，到有多少 features、模組，再考慮模組的主次、如何互動關聯。」
- 狀態：**§2 四項決定 Owner 已採納（2026-12-05）**。ECO-1（建立 `yz-ecosystem-kit`）、ECO-2（圓展物件登錄與覆蓋率檢查，2b～2d 補上活動、節律、文件庫、承諾、議題串、請求）、ECO-3 第一批（budget、citations、tool-library、object-registry 四個套件，圓展改用）、ECO-5 第一刀（鑫判底座＋確認機制，`xinpan-ai-ops`）、ECO-3 第二批的 `write-protocol`（自鑫判抽出，鑫判沿用比例 18% → 約 40%）已完成（2026-12-05）；ECO-7 參與協議草稿待律師；其餘是提案。**發布方式改為同步進使用方 repo**（見 §11 ECO-3 註），不走 GitHub Packages。
- 範圍：圓展的三個組織 AI——阿麒（`take-seat`，BNI 長冠軍分會）、春嬌（`project-rag`，地政士事務所）、圓展公司 AI（本 repo），以及三個客戶導入 repo——鑫判（`xinpan-ai-onboarding`）、摸摸寵物（`momo-pet-ai-ops`）、又帆會計（`yufan-cpa-ai-ops`）。
- 上游：RES-040（Claude 身份聯合與阿麒式預算；另有 external-login 分支上的同號 RES-040：公司 AI 與個人分身）、RES-042（公司 AI 工具庫）、RES-043（文件系統）、ARC-028（AgentFacts-lite）。
- 新 repo：`OliverTai688/yz-ecosystem-kit`（私有），放共用套件與規格。

---

## 1. 一句話

三個 AI 的強項互補：**阿麒強在通道與互動，春嬌強在治理與可信度，圓展強在工具與單一資料來源**。三邊共同缺的是「結構層」：網站和 AI 各自讀資料，沒有共用一份物件定義，所以網站越長，AI 越跟不上。生態圈先補結構層，再把主幹抽成共用套件，各組織獨立部署、共用套件與技能庫。

## 2. Owner 已決定（2026-12-05）

| # | 問題 | 決定 |
|---|---|---|
| D1 | 多租戶平台，還是各家獨立部署＋共用套件？ | **各家獨立部署＋共用套件**。客戶資料自主（鑫判金流必須在本機）、客製多、目前只有五家。到 8～10 家再評估 |
| D2 | 新客戶統一技術棧？ | **是**：Next.js 16＋Prisma＋Postgres（Supabase）＋Claude（Vercel OIDC 身份聯合）。阿麒（MongoDB）與春嬌（OpenAI）不強迫改，套件留轉接層 |
| D3 | 客戶案子裡長出的技能，能不能進共用庫？ | **客戶簽約同意加入生態圈**，使用圓展開發的共用工具庫；去識別化後的通用技能可回流（條款要點見 §9） |
| D4 | 共用套件放哪裡？ | **另開新的私有 repo**：`yz-ecosystem-kit` |

## 3. 現況：三個 AI 與各自網站的結合度（2026-12-04～05 盤點）

| | 網站功能區 | AI 讀得到 | AI 能提案 | 成員在網站上能對話 |
|---|---|---|---|---|
| 阿麒 | 約 18 | 6 區（例會、座位、接龍、提醒、群組訊息、記憶） | 座位、接龍、提醒、記憶 | 否（`/me/ai` 寫「AI 還沒有接上」） |
| 春嬌 | 約 22 | 完整 6、部分 7 | 正式路徑沒有（多步驟工具 `FIXTURE_ONLY_UNTIL_G0`） | 是（工作區側欄、案件頁） |
| 圓展 | 約 17 | 7 種物件；TL-1～3 後專案到階段、里程碑 | 議題、任務、專案狀態 | 是（AI 模組、日誌、物件彈窗） |

修復已分派（ECO-0，見 §11）：春嬌 PR #160（100 件上限 503、貸款、總覽表、讀不到就說讀不到）；阿麒 PR #4（工作室讀知識檔與燈號，排除 rapport）；圓展 `2cb2f6a188`（私人日誌誕生的物件只有作者看得到、共享對話不帶交易）。

**共同病因**：網站走「畫面 → BFF → 資料表」，AI 另寫一支 loader（阿麒 `studio-tools.ts`、春嬌 `prisma-pilot-ai-repository.ts`、圓展 `corpus-loader.ts`）。模組上線時沒有「也要給 AI」的步驟。反例是圓展 FIN-10：頁面、/store、AI 語料用同一份資料，一處修好三處生效。結構層就是把這個做法變成規格。

## 4. 分層

沿用寫給又帆的 L1–L5（提案需求書 2.3 節），補 L0，並把 L1 拆成知識與結構：

| 層 | 內容 | 三邊誰最成熟 |
|---|---|---|
| 生態圈 | 共用技能庫、共享服務、AI 登錄（AgentFacts-lite）、跨組織協作（後期） | 無，新做 |
| L5 介面 | 網站工作台、通訊軟體（LINE／Telegram／Discord）、MCP 入口、成員自助 | 阿麒（LINE 回覆）、春嬌（當事人入口） |
| L4 代理 | 單一執行器、閘門（政策、預算、工具組）、規則先答、引用與提案 | 圓展（執行器）、春嬌（規則先答）、阿麒（預算分份） |
| L3 技能 | 工具（程式）、技能（SKILL.md）、規則引擎 | 圓展 ToolDef、阿麒技能頁、春嬌宣告式技能 |
| **L2 結構** | **物件型別、關聯、動作、可見度** | **三邊都缺** |
| L1 知識 | 事實紀錄、來源證據、經驗與教材 | 見 §5 |
| L0 身分 | 組織與席位、外部帳號、AI 主體（公司 AI／個人分身） | 阿麒 `MemberIdentity`、春嬌 `Membership`／`Role` |
| 治理（橫切） | 政策版本、評測與發布、稽核、預算 | 春嬌（不可變政策、release pin）、阿麒（eval） |

參考：Palantir Ontology 把組織資料分成語意（物件、屬性、關聯）與動能（動作、函式、權限）兩半，應用與 agent 都只對物件，不對資料表。本文的 L2 取同一個想法，但只做中小企業需要的最小版本，不做資料管線。

## 5. 知識層：三種知識，處理方式不同

| 種類 | 例子 | 進 AI 的方式 | 底本 |
|---|---|---|---|
| 事實 | 案件、會員、專案、交易 | 由 L2 物件產生的讀取工具查詢；不塞進提示 | 圓展語料＋引用 |
| 來源證據 | 文件、LINE 訊息、訪談 | 即時讀取、保留出處；撤回或刪除時連帶清除（TL-7 模式） | 圓展 RES-043、春嬌證據鏈（`SourceRecord`、`LineageEdge`） |
| 經驗 | 教材、記憶、日誌裡的做法 | 候選 → 人審 → 生效；可升格成技能 | 春嬌教材（審核、去識別化、注入掃描） |

規則：
- 阿麒「100 條記憶全部注入提示」只當過渡；遷移時改成記憶也是物件、用工具查。
- 檢索先用詞彙比對（春嬌 bigram、圓展現行搜尋），等真的有召回問題再加 pgvector 混合檢索，不預先做。
- 每筆知識帶 `dataClass`：`company`、`private`、`financial`、`personal_data`、`research_participant`。`research_participant` 永遠不出組織（RES-042 Q2）。

## 6. 結構層：物件登錄規格 v0

每個模組上線時，登記它的物件型別一次；平台由此自動產生讀取工具、引用命名空間、深連結、可見度過濾與覆蓋率報表。

```ts
// yz-ecosystem-kit: packages/object-registry（提案）
defineObjectType({
  type: "project",                          // 也是引用命名空間：project:<id>
  label: "專案",
  module: "projects",                       // 屬於哪個網站模組（覆蓋率報表用）
  dataClass: "company",
  // 與網站頁面共用同一個服務；已依席位過濾（FIN-10 模式）
  list: (ctx, q) => projectService.list(ctx, q),
  get: (ctx, id) => projectService.get(ctx, id),
  visible: (ctx, obj) => boolean,           // 單一來源：頁面、/store、AI 都呼叫它
  aiFields: { pick: [...], redact: [...] }, // AI 看得到哪些欄位、哪些要遮
  links: { tasks: "task[]", client: "person", milestones: "milestone[]" },
  deepLink: (obj) => `/…`,                  // 引用點下去開到正確分頁
  actions: [                                // 只有 propose；人確認後由網站 server action 套用
    { id: "project.propose_status", input: zodSchema, risk: "medium" },
  ],
})
```

自動產生：
- `<type>.search`、`<type>.get` 兩支工具（套進既有 ToolDef／ToolOutcome 形狀，RES-042 §3.1）。
- 引用允許集合與深連結。
- **覆蓋率報表**：網站模組 × 物件型別 × 讀／提案。沒登記物件型別的模組，不算完工（寫進 AGENTS.md 的完工定義，見 ECO-2）。

限制：
- Claude strict tool 一次請求最多 16 個 nullable／union 參數（專案工具組已用滿）。自動產生的工具必須依場合挑選，不能全部送出；`search` 的參數保持非 nullable。
- 動作一律是提案。寫入仍走各組織自己的 server action 與稽核（春嬌寫入協定：預覽 → expected revision → idempotency → 理由 → 稽核）。

## 7. 技能規格 v0

- 格式採 [Agent Skills 開放標準](https://agentskills.io/)：一個資料夾，裡面一份 `SKILL.md`（必填 `name`、`description`，加上說明），可附 scripts、references、assets。這個標準已由 Anthropic 捐給 Agentic AI Foundation，超過 70 個平台支援。
- 圓展自己的欄位放在 frontmatter 的 `metadata`：

| 欄位 | 意義 | 對應現況 |
|---|---|---|
| `tools` | 引用的已註冊工具 id | 春嬌「技能只能引用已註冊工具」 |
| `places` | group／direct／studio／web | 阿麒 `A_QI_SKILLS.places` |
| `risk` | low／medium／high | ToolDef.risk |
| `dataClass` | 最高會碰到的資料等級 | §5 |
| `level` | personal → team → org → ecosystem | 又帆提案 2.4 節的升格 |
| `origin` | 來源組織代號（雜湊，不寫客戶名） | 新增 |
| `version`、`evalSet` | 版本與評測集 | 春嬌 release pin、阿麒 eval |

- 升格到 `ecosystem` 的條件：去識別化（阿麒匯出時把姓名換成「某某」的做法）＋人審＋評測通過＋來源組織的合約允許（§9）。

## 8. 模組清單與主次

約 23 個共用模組，另加產業包。主幹 8 個是生態圈能不能成立的關鍵；其餘依導入順序加入。

| 級別 | 模組 | 抽出時的底本 |
|---|---|---|
| **主幹** | ① 身分與席位 ② 物件登錄 ③ 寫入協定（提案 → 確認 → 稽核） ④ 執行器（模型轉接、身份聯合、prompt cache） ⑤ 閘門（政策版本、預算分份與預約、每人限額、工具組選擇） ⑥ 工具庫＋技能庫 ⑦ 引用與證據（null 不是 0） ⑧ 評測與發布 | ①阿麒＋春嬌 ②新做，先在圓展驗證 ③春嬌 ④圓展 `journal-ai`、阿麒 `run-agent.ts` ⑤春嬌政策＋阿麒兩份預算 ⑥圓展 ToolDef＋阿麒技能頁與匯出 ⑦圓展 `citations.ts`＋春嬌 `firm-risk-contract` ⑧阿麒 `a-qi-eval`＋春嬌 acceptance |
| **知識入口** | ⑨ 文件庫 ⑩ 日誌／工作紀錄 ⑪ 記憶與教材 ⑫ 對話收件 ⑬ 規則庫 | ⑨⑩圓展 ⑪春嬌 ⑫阿麒（回覆）＋春嬌（加密收件） ⑬春嬌期限規則、阿麒座位規則 |
| **通用業務** | ⑭ 專案／案件 ⑮ 人與關係 ⑯ 行事曆與提醒 ⑰ 收料與表單 ⑱ 報表與對外輸出 ⑲ 工時 ⑳ 金流（高風險） | ⑭圓展階段里程碑＋春嬌流程引擎 ⑮阿麒 MemberProfile ⑯阿麒提醒 ⑰鑫判收料清單 ⑱春嬌當事人入口、圓展 FIN-7 ⑲⑳圓展 FIN |
| **共享服務** | ㉑ 訪談 AI ㉒ 文件歸檔 AI ㉓ 通訊閘道 | 已存在或進行中（RES-042、RES-043、RES-040） |
| **產業包** | 地政（稅務、貸款、代償、履保）、商會（座位、接龍、燈號、一對一）、會計（申報年曆、記帳）、門市（庫存、發票、多店）、品牌顧問（收款到薪獎） | 留在各自 repo，只依賴套件 |

規模估計（粗估，ECO-2 後依實際登記數修正）：主幹約 40 個 feature；全部共用模組約 100～130 個。

依賴順序：① → ② → ③ → ④⑤ → ⑥⑦ → ⑧；知識入口依賴 ①②③；業務模組依賴 ② 並各自登記物件型別；⑳ 金流最後，而且每家都要 Owner 逐項核准。

## 9. 模組怎麼互動：閉環

```
收件（LINE、文件、訪談、表單）
  → 日誌與訊號分流
  → 落成物件（專案、人、事件）               L2
  → 規則算期限、提醒、風險（能用規則就不用模型）L3
  → AI 查詢、引用、提出草稿                   L4
  → 人確認 → 網站 server action 寫回 → 稽核    L2＋治理
  → 學習候選 → 人審 → 技能                     L1 經驗 → L3
  → 去識別化 → 生態圈技能庫                    生態圈
  → 下一家導入時挑用
```

最後三步是「下一家門檻變低」的來源；沒有合約同意（D3），這三步不能跑。

**生態圈參與條款要點**（不是法律意見，正式條文請律師或 Owner 確認）。2026-12-05 Owner 決定做成**獨立協議**給不同參與方簽，不改各家服務合約：草稿在 `yz-ecosystem-kit/docs/agreements/YZ-AG_圓展AI生態圈參與協議_範本_Rev01.docx`（13 條＋技能回流確認表）。它明訂：就技能回流與共用工具庫二事優先於服務合約的資料所有權條款（例如鑫判合約第十條第一項「甲方同仁撰寫之技能歸甲方」），回流採逐項明示同意、未表示視為不同意。要點：
1. 客戶的原始資料、物件、文件**永遠不離開客戶的部署**；生態圈只交換技能（說明與流程）與工具程式。
2. 回流的只有去識別化後的通用技能；回流前客戶可以檢視、可以拒絕單一技能。
3. 客戶可使用圓展共用工具庫與技能庫的更新。
4. 客戶可以退出；退出後已回流且已去識別化的技能保留，未回流的不再取用。
5. 研究受試者資料（IRB）與個資永遠不回流。

## 10. 跨組織共享的四種方式

| 方式 | 內容 | 何時 |
|---|---|---|
| 共用程式套件 | 主幹 8 模組 | ECO-3 |
| 共用技能 | Agent Skills 格式＋§7 metadata | ECO-4 |
| 共用服務 | 機器對機器 API key、不存副本（RES-042 訪談 AI 模式） | 已在做 |
| 跨組織 AI 協作 | A2A（Agent Card 探索、Task 委派）；MCP 管工具 | 等 AI 登錄、信任政策、Owner 核准後；`externalRegisterable: false` 不變 |

## 11. 分期與任務

| ID | repo | 範圍 | 驗收 | 依賴 |
|---|---|---|---|---|
| ECO-0a | project-rag | 100 件上限 503、貸款、總覽表、讀不到就說讀不到 | PR #160；正式站三題實測（待 Owner 登入） | — |
| ECO-0b | take-seat | 工作室讀知識檔（排除 rapport）與燈號（群組不能看別人） | PR #4；eval 36/36；待 Owner 合併 | — |
| ECO-0c | self-stucture-v1 | 私人日誌誕生的物件只有作者看得到；共享對話不帶交易 | `2cb2f6a188` 已部署；孤兒物件需 schema 欄位，待 Owner 核准 | — |
| ECO-1 | 新 `yz-ecosystem-kit` | 建立私有 repo；放本文規格摘要、物件登錄與技能規格草稿 | repo 存在、README 指向本文 | D4 |
| ECO-2 | self-stucture-v1 | **先在圓展做物件登錄**：把 `corpus-loader.ts` 改成由登錄表產生；產出覆蓋率報表；AGENTS.md 加「模組要登記物件型別才算完工」 | 既有日誌 AI 測試全過；覆蓋率報表列出所有 `Operating*` 模組；行為不變 | ECO-0c |
| ECO-3 | yz-ecosystem-kit | 從圓展抽主幹。**第一批已完成（2026-12-05）**：budget、citations、tool-library、object-registry。**第二批的 write-protocol 已完成（2026-12-05，自鑫判抽出）**：角色（同仁／AI）、以誰的身分開交易、修改紀錄與版本觸發器、提案檢查、確認與退回，SQL 以帶 sha256 的區塊放進使用方 migration，每家只寫 5 個 hook 與 RLS policy。第二批其餘：執行器與身份聯合（`claude-auth`、runner）、閘門（政策版本、預約、每人限額）、寫入協定 helper、評測骨架 | 圓展改用套件後測試全過（第一批：通過） | ECO-2 |
| ECO-4 | kit＋take-seat | 技能格式定版；阿麒 SKILL.md 匯出對齊；升格流程（候選 → 審 → 評測 → 發布）；去識別化檢查 | 阿麒一個技能匯出後能被圓展讀進技能庫 | ECO-3 |
| ECO-5 | `xinpan-ai-ops`（程式，私有）；導入文件仍在 xinpan-ai-onboarding | 鑫判以套件為底導入第二階段（公司主要 AI）；量測實際沿用比例。**第一刀已完成（2026-12-05）**：2-1 底座＋2-5 確認機制，權限與修改紀錄在資料庫（RLS、觸發器、確認函式），驗收 43/43 | 沿用比例報告（目標 ≥70%，先前估 40–50%）。第一刀實測：kit 約占執行期 18%，缺的是寫入協定；抽出 `write-protocol` 後約 40%（扣掉表格約 50%） | ECO-3、合約 |
| ECO-6 | self-stucture-v1 | 生態圈總控台：各組織 AI 的 AgentFacts-lite、技能、用量、版本；**只讀中繼資料，不碰客戶資料** | Owner 指定 REF-003 UI ID 並核准提案後才動畫面 | ECO-3 |
| ECO-7 | 合約範本 | 主約加入 §9 生態圈參與條款 | Owner／律師確認 | D3 |
| ECO-8 | 各 repo | 阿麒、春嬌逐步改用套件（轉接層，不強迫重寫） | 依各自 backlog | ECO-3 |

建議順序：ECO-0（進行中）→ ECO-1 → ECO-2 → ECO-3 → ECO-7 與 ECO-4 並行 → ECO-5 → ECO-6 → ECO-8。

**ECO-3 發布方式的改變（2026-12-05）**：原本寫 GitHub Packages。動手時發現私有 registry 要在**每一個部署**（圓展的 Vercel、之後每家客戶的部署）設一把讀取金鑰，客戶的工程師也要有；這和 D1「各家獨立部署」相衝。改成同步：kit 的 `scripts/sync-into.mjs` 把套件原始碼寫進使用方 `src/vendor/yz-kit/<套件>/index.ts`，`VERSION.json` 記 kit commit 與每個檔的 sha256；使用方的 `ops:kit-vendor:check` 比對，手改就失敗。使用方一律 `import … from "@yz-kit/<套件>"`（tsconfig paths），之後要換成 registry 只改 paths 一行。代價：升級要跑一次同步並 commit；套件之間目前沒有互相依賴，同步不需要處理依賴順序。

## 12. 不採用的做法

- **多租戶平台**（D1 否決）：資料自主與客製需求優先；春嬌雖是多租戶 SaaS，但 `Project` 寬表與地政流程耦合太深，不適合當通用底座。
- **先抽套件、再做物件登錄**：沒有結構層，套件只是把三套各自的 loader 搬家。先在圓展把登錄做出來、證明網站與 AI 共用一份，才抽。
- **讓 AI 彼此直接讀資料**：會繞過各組織的權限與資料自主；跨組織只交換技能與服務。
- **預先做向量檢索**：目前問題是「讀不到」，不是「找不準」。
- **把三個 AI 合成一個大 AI**：各組織的人設、範圍、預算、合約都不同；共用的是骨架與技能，不是人格。

## 13. 風險與停止條件

- ECO-2 會動到日誌 AI 的工具定義，prompt cache 前綴會失效一次；工具名稱若改變，舊對話重播要相容（TL-1 已有前例）。
- 自動產生工具要守 16 個 nullable／union 參數上限。
- 套件化後，任何一家的修正都會影響其他家：套件要有版本、各家固定版本升級。
- 技能回流前沒有合約（ECO-7）就不能回流。
- 任何 schema 變更、對外輸出、跨組織存取 → 停下來問 Owner（AGENTS.md §11）。

## 14. NANDA／AgentFacts-lite

- 每個組織 AI 一份 AgentFacts-lite manifest，`skills[]` 由技能庫產生，`provider` 寫各自部署。
- ECO-6 總控台就是內部登錄；`externalRegisterable: false` 全部維持。
- 未來開 A2A 時，Agent Card 由同一份 manifest 轉出。

## 15. 參考來源

- Agent Skills 標準：https://agentskills.io/ ；捐贈公告：https://www.anthropic.com/news/donating-agent-skills-to-the-agentic-ai-foundation
- Palantir Ontology：https://palantir.com/docs/foundry/ontology/overview/ ；https://palantir.com/docs/foundry/architecture-center/ontology-system/
- A2A v1.0：https://aaif.io/blog/a2a-v1-0-a-builder-s-guide-part-1-discovery-tasks-and-clients
- Salesforce Agentforce（規則與模型分工）：https://architect.salesforce.com/docs/architect/fundamentals/guide/hybrid-reasoning-agentforce-builder-agent-script ；https://www.salesforce.com/agentforce/levels-of-determinism/
- 本地：take-seat `src/server/agent/*`、`src/server/a-qi/*`；project-rag `src/server/bff/internal/agent/*`、`docs/08-research/RES-029`、`RES-046`（八週導入）、`docs/07-contracts/ACC-001`；本 repo RES-040、RES-042、RES-043、ARC-028；又帆提案需求書 2.3–2.4 節；鑫判 `docs/claude-chats/2026-11-18_專案導入三階段規劃.md`。
