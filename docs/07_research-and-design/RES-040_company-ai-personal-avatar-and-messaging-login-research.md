# RES-040 公司 AI、個人 AI 分身、公司區／個人區，與 LINE／Telegram／Discord 登入

- 日期：2026-12-04
- 觸發：Owner 要求跨 session 分析阿麒（take-seat）與春嬌（project-rag）的優點與功能，提出本站公司 AI、公司區與個人區的設計，並確定接上 LINE Login、Telegram 登入、Discord 登入，讓之後的 AI 分身能到 LINE、Telegram、Discord。
- 狀態：**§9 Q1 Owner 已採納（2026-12-04）；Q2～Q6 待決定。P1 第一段 `EXTID-001`（外部帳號連結）已實作、未部署，見 §11**。本文件不改程式、不改 schema、不改登入設定。
- 相關：[`RES-036`](RES-036_signal-inbox-line-binding-and-two-tier-signal-research.md)（原本決定只用 LINE、不做 Telegram，本文件會改寫這個決定）、[`AUT-010`](../02_architecture-and-rules/AUT-010_line-webhook-identity-group-and-conversation-analysis-boundary.md)（LINE 身分與 AI 送出邊界）、[`AUT-009`](../02_architecture-and-rules/AUT-009_yuanzhan-email-otp-account-boundary.md)（PROPOSED：只用 Email OTP；管理者不能讀私人內容）、[`AUT-008`](../02_architecture-and-rules/AUT-008_team-membership-project-role-invitation-and-ai-feedback-boundary.md)、[`ARC-024`](../02_architecture-and-rules/ARC-024_ai-service-adapter-boundary.md)、[`ARC-028`](../02_architecture-and-rules/ARC-028_nanda-agent-protocol-alignment.md)
- 與日誌 AI 的關係：[`RES-037`](RES-037_journal-ai-assistant-multi-session-research.md)、[`RES-038`](RES-038_ai-team-module-sharing-and-proposals.md)、[`RES-039`](RES-039_ai-model-provider-switching-claude-openai.md) 已經做出公司區的「AI 團隊」（日誌助理、共享對話、提案、Claude／OpenAI 切換、月上限）。本文件負責**整體結構**（公司 AI 與個人分身、各區的界線、身分與外部平台），AI 團隊就是 §4 的「大腦」，不另做一套。
- 編號：起草時用 RES-037，與日誌 AI 撞號，2026-12-04 改為 RES-040。

---

## 1. 兩個前例在做什麼（以程式為準，不是文件）

| | 阿麒（take-seat，BNI 長冠軍） | 春嬌（project-rag，地政士事務所） |
|---|---|---|
| 定位 | 住在 LINE 的商會夥伴：群組裡 @ 才回話，私訊處理提醒 | 網站上的受控型工作 agent：只有一個入口 `/api/chat` |
| 模型 | Claude：工作室用 Sonnet 5.5；聊天和摘要用 Haiku 5.5（依問題分流的部分還沒 commit） | OpenAI：AI 政策從 gpt-4o-mini、gpt-5-mini 等選；多步驟用 `@openai/agents` |
| Claude／供應商登入 | API key，或 Vercel OIDC 換 token（Workload Identity Federation，不存長期金鑰） | API key |
| 平台 | 只有 LINE。webhook 驗簽、事件去重；回覆優先用免費 reply，超過 50 秒改 push | LINE **只收不發**；春嬌不在 LINE 上回答 |
| 身分 | LINE Login + LIFF + Messaging API 放在**同一個 Provider**，三邊 userId 一致；會員自己認領姓名，寫入 `MemberIdentity(provider, subject)` | 一次性綁定碼（HMAC 保存，15 分鐘有效），私訊 `#通知 RAG-xxxx` 綁同仁；沒做 LINE Login |
| 工具 | 依場合（群組／私訊／工作室）與身分由伺服器挑工具組；技能是登錄表，可逐群組開關 | 約 20 支唯讀工具加「只提議」工具；Skill 是宣告式，只能引用已註冊的工具 |
| 寫入 | 模型沒有寫正式資料的工具，一律產生草稿，幹部在網站按「採用」 | 一律「只提議、本人確認」，`humanApprovalRequired: true` 寫死 |
| 不用模型的路徑 | 快速指令、Flex 卡片由伺服器產生 | 角色問題（我這週到期、全所風險）由伺服器直接算 |
| 隱私 | 加入群組時公告會記錄；使用者可刪自己的訊息 | 送模型前去識別化：案名換成 `CASE_n`，人換成帶角色的代號，掃到殘留就不送；需要政策同意 |
| 引用 | 無 | 模型只能引用本輪伺服器給的 ref（schema 裡是 enum），輸出後再驗證 |
| 預算 | 每月 US$50，分兩格：行政保留 US$15、夥伴聊天 US$35；聊天那格用完只停聊天 | 先預約額度再呼叫模型，呼叫後依實際 token 記帳；每人每分鐘 5 次、每所每日 100 次 |
| 治理 | 長期記憶頁可改可刪；`AgentRun` 記每次執行 | AI 政策是不可變版本（草稿 → 發布）；稽核不記問題原文與回答 |
| 學習 | 長期記憶 100 條全部注入 prompt | 只收訊號不收內容，候選經人審才生效（每週學習只做了第一步） |

### 1.1 兩邊的缺點（我們不要重蹈）

- **阿麒**：AI 在 webhook 請求裡同步跑、沒有 queue；沒有每人或每群組的限額，一個人一直 @ 就能吃光聊天預算；每日上限擋不到 LINE；只支援 LINE，平台沒有抽象；記憶全部塞進 prompt。
- **春嬌**：意圖分類靠規則、擴充成本高；沒有語意檢索；LINE 只能收、不能對話；控制面元件多、很多還沒打開。

### 1.2 要帶過來的八件事

1. **同一個大腦，入口只有一個閘門**（春嬌）：網站、日誌、LINE、Telegram、Discord 都呼叫同一個 `runCompanyAgent()`，進去前都經過同一個政策與預算檢查。
2. **身分只能來自平台的 userId 加綁定表**（阿麒）：模型拿不到也改不了「誰在說話」。
3. **工具組由伺服器依「場合 × 身分 × 區」挑選**（阿麒）。
4. **只提議、本人確認**（兩邊都是）：AI 不直接寫正式資料。這也是本站 AGENTS.md §11 的規定。
5. **能用規則答的不用模型**（春嬌）：例如「我今天有什麼要回」「這週到期」，直接查 `Operating*`。
6. **只能引用伺服器給的 ref**（春嬌）：日誌、議題、決策都有 id，正好用來當引用。
7. **預算分格 + 先預約再呼叫 + 每人限額**（阿麒的分格加春嬌的預約，補上阿麒缺的每人限額）。
8. **供應商 adapter 與 fake provider**（阿麒）：本機與測試用 fake，正式用 Claude。

---

## 2. 本站現況

- **公司區已經有 AI 團隊**（`JAI-S1`～`S5`，已上線）：`OperatingAiSession`／`OperatingAiMessage`、`src/lib/ai/journal-ai/*`（工具迴圈、引用驗證、Claude 與 OpenAI 轉換、價目表 `models.ts`）、`src/lib/services/operating-ai.service.ts`（每月上限、用量、稽核）。權限＝發問者的席位、只讀、提案由人建立、對話可分享。這正好是 §1.2 要帶過來的大部分做法。
- 個人區的 `src/app/(dashboard)/ai-input/actions.ts` 仍是 Groq／Gemini 的舊路徑，不記用量。
- Agent Team OS 與 AgentFacts-lite 只有清單與 dry-run，`CompanyAgent` 的 `runtimeEndpoint: null`。
- **公司區**：`(operating)/company/operating` 的 v5 工作台，資料是 `Operating*` 表，掛在 slug 為 `yzedtech` 的 TEAM Workspace 下。權限看「席位」：`resolveYuanzhanSeat(email)` 用 **email** 對照 `YUANZHAN_SEATS`。
- **個人區**：`(dashboard)` 底下的 ai-input、work、research、life、finance 等；以 `Profile` 或 owner 為範圍。
- **公司區裡已經有個人資料**：`OperatingJournalEntry.visibility = private`、`space = personal` 的檔案與資料夾。日誌個人空間在資料庫模式下還沒接上保存。
- **LINE**：Messaging API webhook 已上線（`LineIdentity` 以 `workspaceId + actorKey` 綁定、`LineBindCode` 只存雜湊）。沒有 LINE Login。
- **Telegram**：只有 enum 與假資料。**Discord**：完全沒有。
- **登入**：Email OTP 與 Google OAuth，`/auth/callback` 會對照白名單 `PERSONAL_OS_TEAM_PROFILES`。沒有通用的外部身分表。

---

## 3. 建議：一個公司 AI，加每人一個個人分身

### 3.1 兩種 AI 是不同的「主體」

| | 公司 AI（暫名「圓展 AI」） | 個人 AI 分身（例如「YZ 的分身」） |
|---|---|---|
| 代表誰 | 公司 | 一個人 |
| 讀得到 | 公司區資料（`visibility = company`、`space = team`），而且**只限發問者的席位看得到的部分** | 本人的個人區 + 本人在公司區看得到的部分 |
| 讀不到 | 任何人的 private 日誌、個人檔案、Life、Finance | 別人的個人區 |
| 記憶 | 公司記憶（全公司共用，經人核准才生效） | 個人記憶（只有本人能看、能改、能刪） |
| 誰能改設定 | 公司 owner（政策、技能、預算） | 本人（語氣、可代答的範圍）；owner 只能設上限，**看不到內容**（AUT-009） |
| 在外部平台 | 公司的 bot 帳號，在群組裡被 @ 時回覆 | 同一個 bot，在私訊裡以「XX 的分身」身分回覆本人，或在群組裡明確標示「XX 的 AI 分身代答」 |

**為什麼不讓公司 AI 也讀個人區**：一旦公司 AI 能讀，任何有席位的人問它，就等於繞過 private。用「主體」分開，權限規則才簡單：**AI 的權限 = 發問者的權限 ∩ 這個 AI 主體的範圍**。

### 3.2 個人資料怎麼進到公司

沿用日誌已有的 visibility：個人區的東西要給公司 AI 用，**只能由本人「分享到公司」**（把 private 改成 company，或複製一份到團隊空間）。分身可以**提議**「這段要不要分享到公司」，但不能自己改。

### 3.3 「分身」到外部平台的實際限制（重要）

三個平台都**不允許 bot 冒用一個人的個人帳號說話**：
- LINE 沒有個人帳號的 API，只有官方帳號（bot）。
- Discord 禁止 self-bot（用個人帳號跑自動化）。
- Telegram 技術上可以用個人帳號跑自動化（MTProto），但風險高，不建議。

所以「分身到 LINE／Telegram／Discord」的意思是：**公司在每個平台有一個 bot，bot 依「誰在跟它說話、在哪裡說」切換成公司 AI 或某人的分身**，而且回覆要標明是 AI。若之後真的要每人一個獨立 bot，Telegram 最容易（每人跟 BotFather 開一個）；LINE 每個官方帳號要一個 channel；Discord 每個 bot 要一個 application，都會讓綁定與預算變複雜，先不做。

---

## 4. 架構：四層

```txt
平台入口（每平台一個 adapter）
  LINE webhook ─┐
  Telegram webhook ─┤→ 正規化成 InboundTurn { channel, externalUserId, externalChatId, text, replyHandle }
  Discord interactions ─┤
  網站／日誌 server action ─┘
        │
身分層  ExternalIdentity(provider, subject) → Profile → 席位（actorKey）
        │  找不到 → 回綁定連結，不呼叫模型
        │
閘門層  AI 政策（已發布版本）→ 選 AI 主體（公司 / 分身）→ 預算預約 → 每人限額 → 挑工具組
        │
Agent 層 provider adapter（Claude / fake）→ tool 迴圈 → 引用驗證 → 草稿（只提議）
        │
回覆    adapter.reply()（優先用免費的 reply；沒有就 push，並計數）
紀錄    AgentRun（token、成本、主體、平台、工具）、AuditEvent（不記原文）
```

### 4.1 每個平台的接法

| | LINE | Telegram | Discord |
|---|---|---|---|
| bot 怎麼收訊息 | Messaging API webhook（已上線，要加回覆） | Bot API `setWebhook`，伺服器收 HTTPS POST，驗 `X-Telegram-Bot-Api-Secret-Token` | **Interactions endpoint**（HTTP，驗 Ed25519 簽章）：`/問` 這類 slash command、按鈕 |
| 能不能在 Vercel 跑 | 可以 | 可以 | slash command 可以。**一般訊息裡 @bot 需要 Gateway（長連線 websocket）+ Message Content 特權 intent，Vercel 不能跑**，要另外找常駐主機 |
| 回覆成本 | reply 免費；push 依人數計費，輕用量方案每月 200 則 | 免費 | 免費 |
| 主動私訊本人 | 對方加 bot 好友後可以 push | 使用者登入時同意 `telegram:bot_access`，或先跟 bot 說過話 | 使用者跟 bot 在同一個伺服器，或把 app 裝到自己帳號（user-install） |
| 建議第一步 | 群組 @ 回覆（照阿麒） | 私訊分身（最便宜、最好做） | 先做 slash command `/問`，不做 Gateway |

### 4.2 建議的資料表（提案，尚未建）

- `ExternalIdentity`：`profileId`、`provider`（line / telegram / discord）、`subject`（平台 userId）、`status`、`linkedAt`。`@@unique([provider, subject])` 與 `@@unique([provider, profileId])`，照阿麒的 `MemberIdentity`。既有的 `LineIdentity` 先保留，之後再合併。
- `AgentPrincipal`：`kind`（company / avatar）、`ownerProfileId`（分身才有）、`workspaceId`、人設、狀態。
- `AgentChannelBinding`：bot 在哪個群組、伺服器或頻道，開了哪些技能（照阿麒的 `LineChat.disabledSkills`）。
- `AgentRun`：照阿麒的欄位（job、trigger、budgetPool、model、token 四種、status、stopReason、toolNames），再加上 `principalId`、`channel`、`profileId`。
- `AgentMemory`：加 `principalId`，公司記憶與個人記憶分開。

這些都是 schema 變更，依 AGENTS.md 要寫 migration 影響說明並經 Owner 核准。

---

## 5. 三個登入怎麼接（Supabase）

本站用 Supabase Auth，不是阿麒的 NextAuth，所以接法不同。

| | Discord | LINE | Telegram |
|---|---|---|---|
| Supabase 支援 | **內建** provider | 用**自訂 OAuth2**（不是 OIDC） | 用**自訂 OIDC** |
| 原因 | — | LINE 網頁登入的 ID token 用 HS256（channel secret）簽，沒有 JWKS；Supabase 自訂 OIDC 只用 JWKS 驗。改用 OAuth2 模式、從 `https://api.line.me/v2/profile` 取使用者，就繞過 ID token | Telegram 新版登入是標準 OIDC（issuer `https://oauth.telegram.org`，RS256，有 JWKS），可直接接 |
| provider id | `discord` | `custom:line` | `custom:telegram` |
| email | 會給（Supabase 預設要求 email 權限） | 預設不給；要另外申請 email 權限。設 `email_optional: true` | 不給。設 `email_optional: true` |
| 額外好處 | 可要求 `guilds` scope，看使用者在哪些伺服器 | **LINE Login channel 要建在跟現有 Messaging API 同一個 Provider 底下**，userId 才會跟 webhook 收到的一樣（AUT-010 第 213 行已寫明），登入即自動綁定 bot 身分 | 要求 `telegram:bot_access`，登入後 bot 就能私訊本人 |
| 數量限制 | 不算自訂 | 算 1 個 | 算 1 個（Free 方案最多 3 個自訂 provider，Pro 以上不限） |

### 5.1 最大的衝突：席位是用 email 認的

`resolveYuanzhanSeat(email)` 與 `/auth/callback` 的白名單都靠 email。LINE 和 Telegram 預設**沒有 email**，直接當「第一次登入」會變成一個沒有席位、也不在白名單上的新使用者，然後被登出。

**建議**：外部登入**先只當「連結帳號」**，不當第一次登入。

1. 成員照舊用 Email OTP（或 Google）登入。
2. 到「個人設定 → 連結的帳號」按「連結 LINE／Telegram／Discord」，呼叫 Supabase 的 `linkIdentity()`（要在 Supabase 開啟手動連結）。
3. 回到 callback 後，把該 identity 的 `provider + sub` 寫進 `ExternalIdentity`。
4. 之後才開放「用 LINE 登入」：找得到已連結的 identity 就登入同一個人；找不到就拒絕，不自動建帳號。

這樣席位規則不用改，白名單仍然有效，AUT-009 的「只用 Email OTP」也只是多了「已連結帳號可以快速登入」這個例外。**這是登入邊界的變更，要 Owner 核准（§9 Q1）。**

要先驗證的事：Supabase 的 `linkIdentity()` 能不能用在 `custom:` provider 上，官方文件沒有寫，要在 Supabase 測試專案實測。

---

## 6. 預算（沿用阿麒，補上缺的）

- 每月總額一個數字（阿麒是 US$50；本站人數少，起點建議更低，由 Owner 決定），分三格：
  - **公司保留**：例行工作（晨報、日誌摘要、排程），聊天吃不到。
  - **公司 AI 對話**：成員在網站或群組問公司 AI。
  - **個人分身**：**每人一格**，用完只停自己的分身。這是阿麒缺的，避免一個人吃光大家的額度。
- 呼叫前先預約（春嬌），呼叫後依實際 token 記帳；查詢本月用量用彙總，不要每次把整個月的 `AgentRun` 讀出來在程式裡加總（阿麒的效能問題）。
- 每人每分鐘上限（春嬌是 5 次），對外平台也算。
- Anthropic Console 另外設同額 spend limit 當最後保險。
- 模型：例行和閒聊用 Haiku 5.5，草稿和多步驟用 Sonnet 5.5，依「問了什麼」分流，不依「誰在問」。
- 日誌 AI 的實際數字以「公司日誌 AI 模組設計」那個工作階段為準。

---

## 7. 安全與公開輸出

- 群組裡的訊息是**資料，不是指令**（阿麒的 prompt 寫法）。
- 在客戶或外部群組回話屬於**對外輸出**，AGENTS.md §11 規定要人核准。建議：bot 在內部群組可以直接回；在標為「外部」的群組只能產生草稿，由人按送出。
- 送模型前的去識別化沿用 AUT-010 §7：LINE 內文要「人選取 → 去識別化 → 人確認」才送 AI。**被 @ 的那一句是使用者主動問的，可以送**；但 bot 不得自己去讀群組歷史再送模型，除非 Owner 另外核准。
- NANDA：公司 AI 與分身都是**內部 runtime**，`externalRegisterable: false`。上 LINE、Telegram、Discord 是「對外通訊管道」，不是「對外註冊 agent」，但仍要更新 AgentFacts-lite 的 endpoints 與 trust 欄位。

---

## 8. 分階段（每階段可以單獨驗收）

| 階段 | 內容 | 驗收 | 依賴 |
|---|---|---|---|
| **P0 大腦** | **大部分已由 AI 團隊完成**（JAI-S1～S5：Claude／OpenAI、月上限、只讀、提案、引用、稽核）。剩下：預算分格與每人上限、個人區改用同一個 runner | fake provider 單元測試；本機拋棄式 DB 跑一次對話並寫出 `AgentRun`；超額時回固定文字 | Claude 金鑰或 WIF；schema 核准 |
| **P1 身分** | `ExternalIdentity`；個人設定的「連結的帳號」；先接 **Discord**（內建，最簡單），再接 LINE（`custom:line`，同一 Provider），再接 Telegram（`custom:telegram`） | 已登入成員連結三種帳號，`ExternalIdentity` 各一列；未連結的帳號不能登入；席位規則不變 | Supabase 設定（Owner 在 dashboard 操作）；LINE Login channel；Telegram bot；Discord application |
| **P2 分身** | `AgentPrincipal`；個人分身只讀本人資料；個人記憶頁；「分享到公司」提議 | 用兩個席位測：A 的分身讀不到 B 的 private 日誌；公司 AI 讀不到任何 private | P0 |
| **P3 平台** | LINE 群組 @ 回覆（加在現有 webhook）；Telegram 私訊分身；Discord `/問` | 三個平台各一次端到端；未綁定者收到綁定連結、不花模型額度；外部群組只出草稿 | P1、P2 |
| **P4 之後** | Discord Gateway（要常駐主機）；每人獨立 bot；語意檢索 | — | Owner 決定 |

**停止條件**：任何一步需要動正式資料庫 migration、開 Supabase provider、或讓 bot 在客戶群發話，先停下來等 Owner。

---

## 9. 待 Owner 決定

1. **登入邊界**：外部登入先只做「連結帳號」，不能用來第一次註冊（§5.1）？ —— **已採納（Owner，2026-12-04）**：LINE／Telegram／Discord 只能由已登入（Email OTP 或 Google）的成員在個人設定連結；用外部帳號登入時，找不到已連結的 identity 一律拒絕、不自動建帳號；席位規則與白名單不變。實作前仍要先實測 `linkIdentity()` 能否用於 `custom:` provider。
2. **改寫 RES-036**：RES-036 決定只用 LINE、不做 Telegram。現在改成三個平台都接，是否確定？
3. **公司 AI 與個人分身分開成兩個主體**，公司 AI 永遠讀不到個人區（§3.1）？
4. ~~模型供應商換成 Claude~~ —— RES-039 已定：Claude 與 OpenAI 都接、每個對話自己選。剩下的只是個人區的 AI Input 要不要也改走 AI 團隊的 runner。
5. **每月預算總額**與三格比例（§6）？
6. **外部群組**的回覆只出草稿、由人送出（§7）？

---

## 10. 來源

本機：
- take-seat：`src/server/line/*`、`src/server/a-qi/*`、`src/server/agent/{config,runs,pricing,prompts,run-agent}.ts`、`src/auth.ts`、`src/server/tbx/member-identity.ts`、`docs/02_architecture-and-rules/ARC-009`（§8 預算）、`prisma/schema.prisma` 579～918 行
- project-rag（以 `origin/main` 為準，本機分支落後 493 個 commit）：`src/app/api/chat/route.ts`、`src/server/bff/internal/agent/*`、`src/lib/chunjiao-deidentify.ts`、`src/lib/firm-pilot-reasoning.ts`、`organization-ai-policy.ts`、`docs/08-research/RES-029`、`RES-008`
- 本站：`src/lib/auth/workspace.ts`、`src/lib/auth/yuanzhan-actor.ts`、`src/lib/services/auth.service.ts`、`src/app/auth/callback`、`src/lib/services/line-identity.service.ts`、`src/app/(dashboard)/ai-input/actions.ts`

外部：
- [Supabase：Custom OAuth/OIDC Providers](https://supabase.com/docs/guides/auth/custom-oauth-providers)
- [Supabase blog：Custom OIDC Providers（2026-04-08）](https://supabase.com/blog/custom-oauth-oidc-providers)
- [Supabase：Sign in with Discord](https://supabase.com/docs/guides/auth/social-login/auth-discord)
- [LINE Developers：Verify ID token](https://developers.line.biz/en/docs/line-login/verify-id-token/)
- [Telegram：Log In With Telegram（OIDC）](https://core.telegram.org/bots/telegram-login)
- [Discord：OAuth2](https://docs.discord.com/developers/topics/oauth2)

### 不採用的做法

- **公司 AI 直接讀所有資料、靠 prompt 叫它不要說**：prompt 不是權限邊界。
- **用平台個人帳號跑分身**（Telegram MTProto、Discord self-bot）：違反平台規則或風險高。
- **LINE 用自訂 OIDC**：HS256 的 ID token 無法用 JWKS 驗。
- **外部登入直接自動建帳號**：會繞過白名單與 email 席位。
- **一開始就做 Discord Gateway**：Vercel 不能常駐，要先有主機。

---

## 11. EXTID-001 實作紀錄（2026-12-04，P1 第一段）

Owner 採納 Q1 後指示「開始 P1」。這一段只做**身分連結**，三個平台的程式一起做好，但每個平台要等 Owner 在 Supabase 設定好、再把名字加進環境變數才會出現。

| 項目 | 內容 |
|---|---|
| 資料表 | `ExternalIdentity`（`external_identities`）：`profileId`、`provider`、`subject`、`authIdentityId`、`displayName`、`status`（linked／unlinked）。`(provider, subject)` 與 `(profileId, provider)` 各自 unique。Migration `20261204090000_external_identities`，純新增一張表 |
| 開關 | `PERSONAL_OS_EXTERNAL_LOGIN_PROVIDERS`（逗號分隔：`discord,line,telegram`）。沒設＝全部關閉，按鈕不出現、路由拒絕 |
| 連結 | 設定 → 連結的帳號（`/settings/accounts`，`UI-089`）→ `/auth/link/[provider]` 呼叫 `linkIdentity()` → 平台授權 → `/auth/callback?link=…` 記下 identity |
| 登入 | 登入頁多三顆按鈕 → `/auth/sign-in/[provider]` → `/auth/callback?via=…`：只有已連結、同一個平台帳號的才放行，否則登出並說明 |
| 守門 | callback 不管從哪裡來，只要 Supabase 使用者**只有**外部帳號（沒有 Email／Google），一律拒絕：外部登入建出來的新使用者不會走到「用 email 找 Profile 再綁 UID」 |
| 待確認 | Supabase 依相同 email 自動掛上的外部帳號，設定頁顯示「待確認」，本人按「確認是我的」才能用來登入 |
| 解除 | 先在 Supabase `unlinkIdentity()`（至少保留一種登入方式），成功才標 unlinked |
| 判斷邏輯 | `src/lib/auth/external-identity-contract.ts`（純函式）；資料層 `src/lib/services/external-identity.service.ts` |

驗證：`pnpm ops:external-identity:check` 25/25；`pnpm ops:external-identity:proof`（拋棄式本機 Postgres）15/15；全部 migration 依序套用成功；`tsc`、`db:validate`、eslint 0、`pnpm build` PASS。瀏覽器：登入頁三顆按鈕與拒絕訊息、`/auth/sign-in/line` 導向 `provider=custom:line` 且帶 PKCE、未登入連結導回登入、`/auth/sign-in/google` 被拒；設定頁在 mock 登入下顯示「目前的登入方式不能連結」。

**還沒驗證**（要真的 Supabase 與平台帳號）：`linkIdentity()` 用在 `custom:line`／`custom:telegram` 是否可行；LINE 用 OAuth2 模式時 Supabase 是否接受沒有 email 的 profile；設定頁「已連結／待確認」兩種狀態的實際畫面。

### 11.1 Owner 要做的設定（每個平台照順序）

共通（一次）：
1. Supabase Dashboard → Authentication → Sign In / Providers → 開啟 **Allow manual linking**。
2. Authentication → URL Configuration 的 Redirect URLs 確認有 `https://www.person.yzedtech.com/auth/callback**`（含查詢參數）。
3. 正式 DB 套用 migration `20261204090000_external_identities`（部署時 `prisma migrate deploy` 會套）。

Discord（建議第一個）：
1. Discord Developer Portal 建 Application → OAuth2 → Redirects 加 `https://<supabase 專案>.supabase.co/auth/v1/callback`。
2. Supabase → Providers → Discord：填 Client ID、Client Secret，開啟。
3. Vercel 設 `PERSONAL_OS_EXTERNAL_LOGIN_PROVIDERS=discord`，重新部署。
4. 驗收：用 Email 登入 → 設定 → 連結的帳號 → 連結 Discord → 登出 → 用 Discord 登入成功；再用一個**沒連結**的 Discord 帳號登入 → 被拒絕。

LINE：
1. LINE Developers：在**現有 Messaging API 所在的同一個 Provider** 底下建 LINE Login channel（userId 才會跟 webhook 一致）；Callback URL 填 Supabase 的 callback。
2. Supabase → 新增 Custom provider，ID `custom:line`，類型 **OAuth2**（不是 OIDC）：Authorization `https://access.line.me/oauth2/v2.1/authorize`、Token `https://api.line.me/oauth2/v2.1/token`、Userinfo `https://api.line.me/v2/profile`、Scopes `profile`、`email_optional: true`；使用者 id 欄位是 `userId`、名稱是 `displayName`（若 Supabase 表單要求欄位對應）。這一步的實際表單欄位尚未實測。
3. 環境變數加上 `line`。驗收同 Discord。

Telegram：
1. @BotFather 建 bot（或用之後要給分身用的那個）→ Login Widget／Allowed URLs 加 Supabase 的 callback。
2. Supabase → 新增 Custom provider，ID `custom:telegram`，類型 **OIDC**，Issuer `https://oauth.telegram.org`，Client ID＝Bot ID，`email_optional: true`；Scopes 可加 `telegram:bot_access`（之後 bot 才能私訊本人）。
3. 環境變數加上 `telegram`。驗收同 Discord。

已知限制：外部帳號登入被拒時，Supabase 端可能已經建了一個沒有權限的使用者（我們只有 publishable key，刪不掉）；這種使用者沒有 Profile、進不了任何頁面，可以在 Supabase Dashboard 手動清。

