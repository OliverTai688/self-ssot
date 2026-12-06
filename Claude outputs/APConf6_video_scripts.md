# APCONF6 三支影片腳本（待你確認後生成）

版本：2026-10-28　·　對應簡報：`APConf_StoneWeirs_EN.pptx`（第 3、17、18 頁）／`APConf_StoneWeirs_ZH.pptx`

---

## 先講三件事

**一、網路上找不到可以合法嵌入的新屋石滬影片。**

我查到四個來源，沒有一個可以用：

| 來源 | 內容 | 為什麼不能用 |
|---|---|---|
| [台灣千里步道協會《榮譽步道師：桃園石滬協會》](https://www.youtube.com/watch?v=r-d0krs4ls4) | 桃園石滬協會，**已有中英字幕** | YouTube 向我的擷取器回傳機器人驗證頁，**授權無法確認**；YouTube 預設為標準授權＝不得再利用 |
| [BenQ 明基基金會《大地志工小旅行 NO.2》](https://www.youtube.com/watch?v=u_y0mEoW4s0) | 企業志工實際參與修滬 | 同上 |
| [公視《我們的島》Podcast EP.59](https://news.pts.org.tw/video/2986) | 石滬專題 | **講的是澎湖，不是新屋**；頁尾明載 All Rights Reserved |
| [1817BOX 部落格空拍紀錄](https://1817box.tw/xinwu-shihu/) | 新屋石滬群空拍 | 個人部落格，未聲明授權 |

> 第一支那部**有中英字幕、而且主角就是桃園石滬協會**，是你最值得去要授權的一支。協會是你的在地夥伴，去信千里步道協會索取研討會播放同意，成功率不低。但在拿到書面同意之前，不要放進檔案。

**所以第一支改用你自己的空拍照做動態。** 零授權風險，而且我現在就能生成。

**二、三支影片的總長度要控制。** 15 分鐘的場子，影片超過 2 分 15 秒就開始排擠口說。下面的配置是 **35 + 45 + 70 = 150 秒（16.7%）**，而且第三支是**取代**第 18 頁的口說內容，不是額外增加 —— 它買回你原本要講那一頁的時間。

**三、全部用 HTML + Playwright 逐幀擷取 → ffmpeg 轉 MP4（H.264）生成**，在這個容器裡做得出來，不需要外部素材或剪輯軟體。

---

# 腳本一　The Weir Surfaces　石滬浮出水面

**位置**　第 3 頁　·　**長度**　35 秒　·　**無旁白，你現場口說**
**素材**　`pix/aerial_hero.jpg`、`aerial_hook.jpg`、`aerial_heart.jpg`、`weir_wall.jpg`、`carry_two.jpg`（全部是你自己的）

| 時間 | 畫面 | 疊字（上下同時） |
|---|---|---|
| 0:00–0:06 | `aerial_hero` 緩慢推進，從海平線往下帶到石滬群 | — |
| 0:06–0:08 | 疊黑 0.4 秒 | — |
| 0:08–0:15 | `aerial_hook` 橫移，弧線從左掃到右 | **The arc is the trap.**　弧線就是陷阱 |
| 0:15–0:22 | `aerial_heart` 緩慢拉遠，露出整個雙環 | **About 90 survive along this coast.**　這段海岸現存約九十座 |
| 0:22–0:29 | `weir_wall` 推進到砌石特寫 | **No mortar. Only the angle at which stones bite.**　沒有水泥，只有咬合的角度 |
| 0:29–0:35 | `carry_two` 定格，緩慢推進，末 1 秒漸暗 | **Visible twice a day.**　一天只出現兩次 |

**它要證明的事**　尺度與時間性。你講 "a semicircular wall of boulders"，聽眾腦中是一道矮牆；這 35 秒讓他們看到幾百公尺的弧、幾十座連成一片、而且**一天只出現兩次**。最後那句「一天只出現兩次」是第 12 頁「兩個潮汐之間的工作時間」的前置 —— 兩頁之間的鉤子就埋在這裡。

**口說建議**（影片播放時）
> "A stone weir is a wall of boulders built without mortar, held by the angle at which the stones bite. Fish swim in at high tide and are left behind as it falls. You can only see them twice a day."

**技術**　Ken Burns（緩慢推進／橫移）+ 交叉淡出，1920×1080、30fps、H.264。疊字用簡報同一組字（Cambria/Calibri、白字、左下）。

⚠️ `aerial_hero.jpg` 只有 1024×693，放大到 1080p 會軟。**如果你有原始檔（手機或空拍機匯出的全尺寸），給我，畫質差很多。**

---

# 腳本二　Tool 1: a story becomes a concept map

**位置**　第 17 頁　·　**長度**　45 秒　·　**無旁白**

### ⚠️ 這支有一個誠實問題，先決定再做

你的網站**是活的**（我看到 Tool 2 的畫面了）。所以有兩條路：

**路線 A（建議）**　你自己螢幕錄影，兩分鐘的事。用 QuickTime 或 OBS 錄 `stone-weirs-commons.vercel.app` 的 Tool 1，走一次完整流程，檔案給我，我剪進去。**這是真的，沒有任何疑慮。**

**路線 B**　我用 HTML 重建介面做動畫。**那就必須在畫面左上角掛一行字：`Interface animation — pilot build, not a screen capture`。**

不掛這行字我不做。原因你比我清楚 —— 整場報告的主軸是「AI 會編造看起來合理的細節」，如果你用一段動畫冒充實機畫面被抓到，那不只是失誤，是**當場示範了你正在批評的那件事**。第 15 頁你誠實列出「還不能主張什麼」所累積的可信度，會在這一秒全部歸零。

下面的腳本兩條路線通用。

| 時間 | 畫面 | 說明 |
|---|---|---|
| 0:00–0:05 | 空白訪談介面，游標停在輸入框 | 標題列：`Tool 1 · Story → Concept map` |
| 0:05–0:12 | AI 提問逐字打出：**"Who built this weir, and when?"** | 打字速度 55 字/分，像真的 |
| 0:12–0:22 | 使用者回答逐字打出：**"My grandfather and three neighbours, some time after the war. They used stone from the beach here, not coral from Penghu."** | 口語、不工整，這點很重要 |
| 0:22–0:30 | 右側畫布長出第一個節點 `E22 Kejian Weir No. 2`，接著 `E39 Hakka fishers`、`E53 Xinwu coast`，連線逐條畫出 | 節點用簡報的藍，動畫 0.4 秒淡入 |
| 0:30–0:38 | AI 追問：**"Where did the stone come from?"** → 自動長出 `E53 local cobble beach` 並標紅 **"not Penghu coral"** | 呼應第 5 頁「從哪裡來」 |
| 0:38–0:45 | 畫面下方滑出治理列：`FPIC: assumed · Licence: CC BY-NC · Geo-privacy: generalised · Reviewer: local holder`，末 1 秒漸暗 | 這一格是全片重點 |

**它要證明的事**　「門檻降到會講自己的故事就夠了」不是口號。受訪者說的是**口語**，長出來的是**標準本體論**，而且治理欄位是**自動掛上去的** —— 這正是第 14 頁那句「把人每次都要判斷一次，變成機器讀一次就知道」。

最後 7 秒的治理列不能省。沒有它，這支只是一個好看的 NLP demo；有了它，它才是你的論文。

---

# 腳本三　After governance: what becomes possible

**位置**　第 18 頁（**取代**現有的展場導覽構想）　·　**長度**　70 秒　·　**無旁白，你現場口說**

### 為什麼換掉原本那支

原本第三支是「展場導覽試用片段」。它要證明的事，第 10 頁的長條圖已經證明過了 —— 重複，而且弱。

你提的這個方向強得多：**它是全場唯一一次把視野從「石滬」拉到「所以呢」**。而且它給了你一個收尾的理由，不然第 18 頁只是在介紹第二個產品。

### 理論錨點（已查證）

**Narayanan, A. & Kapoor, S. (2025). *AI as Normal Technology*. Knight First Amendment Institute, Columbia University.**

他們的核心主張，對你的論證幾乎是量身訂做的：

- AI 是**一般用途技術**，該用電力和網際網路的尺度去想，不是用核武
- **方法進步以年計，應用落地以十年計** —— 多數 AI 社會影響的討論，錯在假設影響會跟技術一樣快到
- AI 不會自動化一切；它會**創造一類新的人類工作：監督、驗證、查核 AI**

第三點就是你的論文。**治理不是 AI 的煞車，是讓 AI 變成「正常技術」的那層基礎建設。**

> 口說時建議加一句誠實補充：這篇不是沒有爭議，它把軍事用途排除在外，而且「漸進擴散」的論點有人反對。你引它是因為它說中了你的處境，不是因為它是定論。

### 分鏡

| 時間 | 畫面 | 疊字 |
|---|---|---|
| 0:00–0:10 | 黑底，一行字淡入 | **"AI as Normal Technology"**<br><span style="font-size:smaller">Narayanan & Kapoor, Knight First Amendment Institute, 2025</span> |
| 0:10–0:20 | 兩條時間軸：上方 `METHODS` 快速推進，下方 `APPLICATIONS` 慢很多，兩者差距拉開 | **Methods advance in years.　Applications take decades.** |
| 0:20–0:28 | 差距中間浮現一行紅字 | **The bottleneck is not model capability.　It is the substrate.** |
| 0:28–0:36 | 第 4 頁那張概念圖淡入，治理欄位一個一個掛上 | **Governance-first is not a brake on AI.<br>It is what lets AI be normal.** |
| 0:36–1:02 | **六扇門**，每扇約 4.3 秒，從同一個受治理知識庫輻射出去 | 見下表 |
| 1:02–1:10 | 六扇門縮小回同一個節點，收束 | **None of these needs a better model.<br>All of them need a governed record.** |

### 六扇門（每扇一行標題＋一行具體事例）

| # | 門 | 疊字 |
|---|---|---|
| 1 | **Education**　教育 | 學生問系統，每個答案都指回一筆紀錄；老師因此看得見哪些紀錄還是空的<br>*Students ask; every answer cites a record. Teachers see which records are thin.* |
| 2 | **Programme design**　活動設計 | 志工小旅行的行前簡報、安全須知、潮汐時程、工法步驟，全部出自同一個底<br>*Briefing, safety notes, tide table and craft steps from one governed base.* |
| 3 | **Corporate sustainability**　企業永續 | 企業志工日的 ESG 報告可以引用紀錄編號，而不是只附幾張照片<br>*An ESG report can cite record IDs, not just photographs.* |
| 4 | **International exchange**　國際交流 | 日本石干見、澎湖、桃園在概念層級對照，不必合併資料庫<br>*Japan, Penghu and Taoyuan compare at concept level — no merged database.* |
| 5 | **Preserving what is true**　真實保存 | 最後一位匠師走了之後，留下來的不是一段影片，是那些關係<br>*When the last builder is gone, what survives is the relations, not a video.* |
| 6 | **Community data sovereignty**　社區自主管理 | FPIC、授權、地理隱私留在社區手上；探索可以共享，保管權不必交出去<br>*Discovery is federated. Custody is not surrendered.* |

**第 4 和第 6 扇門是為這個場子挑的。** APCONF6 的主題是 "Traditions and Trajectories: Maritime Heritage and Blue Economies in Asia-Pacific" —— 第 4 扇門直接回應「Asia-Pacific」，第 6 扇門直接回應 CARE。這兩扇講慢一點。

**它要證明的事**　這篇論文不是一個石滬的個案研究。它是一個**基礎建設的提案**，而石滬是第一個證明它可行的地方。

**口說建議**（最後 8 秒，影片收束時）
> "None of these needs a better model. All of them need a governed record. That is the whole argument."

然後直接進第 19 頁結尾。

---

## 需要你決定的三件事

1. **腳本二走路線 A 還是 B？** A 要你錄 2 分鐘；B 我現在做，但畫面要掛「animation, not a screen capture」。
2. **有沒有全尺寸的空拍原始檔？** 有的話腳本一的畫質差很多。
3. **要不要去要千里步道協會那支的授權？** 有中英字幕、主角是桃園石滬協會，是唯一值得去要的一支。要的話我可以幫你擬信。

確認後我直接生成三支 MP4，並嵌進中英兩版簡報、設成點擊播放，另外出一版抽格的 PDF 備援。

---

**Sources**：[台灣千里步道協會影片](https://www.youtube.com/watch?v=r-d0krs4ls4) · [BenQ 明基基金會影片](https://www.youtube.com/watch?v=u_y0mEoW4s0) · [公視我們的島 EP.59](https://news.pts.org.tw/video/2986) · [1817BOX 空拍紀錄](https://1817box.tw/xinwu-shihu/) · [MIT Technology Review 對 AI as Normal Technology 的報導](https://www.technologyreview.com/2025/04/29/1115928/is-ai-normal/) · [國家文化記憶庫：新屋蚵間石滬群](https://tcmb.culture.tw/zh-tw/detail?id=699952&indexCode=Culture_Place)
