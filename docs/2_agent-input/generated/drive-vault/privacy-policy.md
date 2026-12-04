# 隱私權政策（Owner 2026-12-04 審閱同意，已做成 `/privacy`）

> 用途：Google OAuth 應用程式「Personal OS 雲端連線」（GCP `spatial-flag-417210`）發布成正式版，需要一個公開的隱私權政策網址。
> 預計網址：`https://www.person.yzedtech.com/privacy`（同一個網域也要填進 Google 的「授權網域」：`yzedtech.com`）。
> 內容只寫系統**現在**和**已核准要做**的事（RES-043）。之後如果用途改變，例如開放外部客戶使用，這份政策要先改。
>
> Owner 2026-12-04：「照這樣做」。【】的地方照草稿預設定案：生效日 2026-12-04、AI 助理與 Anthropic 照寫、365 天、聯絡信箱 taioliver688@gmail.com。

---

## 圓展內部營運系統（Personal OS）隱私權政策

最後更新：2026 年 12 月 4 日

### 一、這是什麼服務

Personal OS 是圓展教育科技有限公司（以下稱「本公司」）**內部使用**的營運系統，用來管理公司專案、文件、日誌與工作紀錄。

只有本公司成員和受邀的合作夥伴可以登入，不對一般大眾提供服務。

### 二、我們會取得哪些 Google 資料

**1. 使用 Google 帳號登入時**

我們會取得你的電子郵件地址、姓名與大頭貼。這些資料只用來：

- 確認你是不是本公司允許登入的成員；
- 在系統裡顯示你是誰。

不在允許名單上的帳號會被直接登出，我們不會留下它的資料。

**2. 連線公司雲端硬碟時**

公司雲端硬碟只由本公司的團隊帳號授權一次，一般成員不需要、也無法授權。授權後，系統會讀取公司指定資料夾（目前是「2_2026 Projects」）裡的資料夾與檔案：

- 檔案的名稱、類型、大小、修改時間、擁有者與所在資料夾；
- 檔案內容。Google 文件、試算表、簡報會轉存成 Word、Excel、PowerPoint 格式。

指定資料夾以外的檔案，系統不會讀取或保存。

### 三、我們怎麼使用這些資料

1. **備份與還原**：每個檔案的每個版本保存一份副本，讓公司在誤刪、覆蓋或帳號出問題時可以還原。
2. **整理與搜尋**：建立公司文件清單，依專案整理資料夾和檔名。系統對雲端的改名、搬移，都要經本公司人員確認後才執行。系統不會刪除雲端檔案，也不會更改共用權限。
3. **內部 AI 助理**：本公司成員向系統內建的 AI 助理提問時，系統可能把相關文件內容交給 AI 模型服務處理，以產生回答，並附上來源。成員只能讓 AI 讀取自己有權限看的檔案。這項功能尚未開放；開放前會依本政策第五點的限制運作。

我們**不會**把 Google 使用者資料用在：

- 廣告，或任何個人化廣告；
- 出售或出租給任何人；
- 訓練、改進通用的 AI 或機器學習模型；
- 判斷信用、資格或其他與上述用途無關的目的。

### 四、資料存放在哪裡

| 資料 | 存放位置 |
|---|---|
| 檔案副本 | Cloudflare R2 物件儲存，非公開，只有系統伺服器能存取 |
| 檔案清單、名稱、版本紀錄 | 系統資料庫（Supabase 託管的 PostgreSQL） |
| Google 授權憑證 | 系統資料庫，以 AES-256-GCM 加密保存；解密金鑰另外存放，不在資料庫裡 |

系統部署在 Vercel。所有傳輸都經過 HTTPS 加密。

### 五、資料分享

我們只把資料交給替本系統提供服務的廠商，而且只用在提供本系統功能所必要的範圍：

- Vercel：網站主機；
- Supabase：資料庫；
- Cloudflare：檔案儲存；
- Anthropic：AI 模型服務，只在成員使用 AI 助理時處理相關內容。

除此之外，我們不會分享資料，除非是法律要求，或是為了處理資安事件。

本系統使用與傳輸從 Google API 取得的資料，遵守 [Google API 服務使用者資料政策](https://developers.google.com/terms/api-services-user-data-policy)，包括其中的「有限使用」（Limited Use）規定。

### 六、誰可以看到資料

- 系統管理者可以看到全部公司文件。
- 其他成員只看得到自己有權限的專案檔案。
- 機密等級的檔案（例如財務、人事）只有管理者看得到。
- 本公司人員只會為了提供功能、處理資安問題或遵守法律而查看資料。

### 七、保存期間與刪除

- 檔案副本採「只新增、不覆寫」的方式保存。為了防止誤刪或惡意刪除，每個版本至少保存365天，期間內任何人都無法刪除。
- 雲端上的檔案被刪除後，系統裡的副本仍依上述期間保存，供還原使用。
- 保存期滿後，可以由本公司申請刪除。
- 本公司停止使用本系統時，會刪除所有 Google 使用者資料。

### 八、撤銷授權

- 團隊帳號可以隨時到 [Google 帳戶的第三方存取權頁面](https://myaccount.google.com/connections) 移除「Personal OS 雲端連線」的存取權。移除後，系統就無法再讀取雲端硬碟。
- 已經保存的副本依第七點處理。

### 九、聯絡我們

對本政策或你的資料有疑問，請聯絡：taioliver688@gmail.com

### 十、政策變更

本政策如有修改，會更新本頁的「最後更新」日期。重大變更會在系統內通知成員。

---

## Personal OS Privacy Policy (English)

Last updated: December 4, 2026

**What this service is.** Personal OS is an internal operations system used only by 圓展教育科技有限公司 (Yuanzhan Education Technology Co., Ltd., "we") and invited partners. It is not offered to the public.

**Google data we access.**

- **Google Sign-In** gives us your email address, name and profile picture. We use them only to check that you are an allowed member and to show who you are. We discard sign-ins from accounts that are not on our allowlist.
- **Company Google Drive** is authorized once, by our team account only. The system reads the folders and files inside the company folder we designate: names, types, sizes, modified times, owners and parent folders, plus file content. Google Docs, Sheets and Slides are exported to Office formats. The system does not read anything outside that folder.

**How we use it.**

1. Backup and restore: we keep a copy of every version of each file.
2. Organization and search: we keep an index of company documents and reorganize names and folders by project. Every rename or move is approved by a person on our team. The system never deletes Drive files and never changes sharing settings.
3. Internal AI assistant: when a member asks a question, relevant document content may be sent to an AI model provider to produce an answer with citations. Members can only make the assistant read files they are allowed to see. Not yet enabled.

We do **not** use Google user data for advertising. We do not sell it, and we do not use it to train or improve generalized AI or machine-learning models.

**Where it is stored.**

- File copies: private Cloudflare R2 storage.
- Index and version history: a Supabase-hosted PostgreSQL database.
- The Google refresh token: encrypted with AES-256-GCM; the key is stored separately from the database.
- The app runs on Vercel, and all traffic uses HTTPS.

**Sharing.** We share data only with service providers, and only as needed to run the system: Vercel, Supabase, Cloudflare and Anthropic for the AI assistant. We also share data when the law requires it or to handle a security incident.

Our use and transfer of information received from Google APIs adheres to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.

**Retention and deletion.**

- File copies are append-only. Each version is kept for at least 365 days and cannot be deleted during that period.
- After that, we can delete copies on request.
- When we stop using the system, we delete all Google user data.

**Revoking access.** The team account can remove "Personal OS 雲端連線" at any time at [myaccount.google.com/connections](https://myaccount.google.com/connections).

**Contact:** taioliver688@gmail.com
