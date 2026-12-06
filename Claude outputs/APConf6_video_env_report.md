# 影片環境配置報告

日期：2026-10-28　·　狀態：**已配置完成，可立即生產**

---

## 一、先說為什麼現在的片子無聊

不是素材不好，是**手法只有一種**。六個具體問題：

| # | 問題 | 現況 |
|---|---|---|
| 1 | **沒有攝影機** | Ken Burns 只是縮放，沒有視差。眼睛讀到的是投影片翻頁，不是鏡頭 |
| 2 | **節奏完全平均** | 每一段都 5–7 秒。沒有長短對比就沒有張力 |
| 3 | **字在做圖該做的事** | 每個論點都靠疊字講，畫面只是背景 |
| 4 | **沒有聲音** | 無聲會讓 2 分鐘感覺像 5 分鐘 |
| 5 | **沒有調色** | 原始 JPEG 直出，看起來像簡報不像影片 |
| 6 | **唯一的人是靜止的** | 耆老那張是全片情感支點，卻定在那裡不動 |

---

## 二、已經裝好、而且實測過的東西

全部在這個容器裡跑通了，不是「應該可以」：

| 能力 | 版本／來源 | 實測結果 |
|---|---|---|
| **WebGL 2.0** | Chromium ＋ SwiftShader（軟體算圖） | ✅ 免加參數即可用 |
| **Three.js** | 0.186.1（npm） | ✅ 1080p **244 ms/幀** → 2 分鐘的片約 **15 分鐘**算完 |
| **GSAP** | 3.15.0（含 CustomEase） | ✅ 真正的時間軸與緩動曲線 |
| **MiDaS 深度估計** | model-small.onnx（GitHub release, 66 MB） | ✅ **已跑出六張照片的深度圖** |
| **2.5D 視差** | 深度圖 → 頂點位移 shader | ✅ **已出測試片，視差是真的** |
| d3 / simplex-noise | 7.9.0 / 4.0.3 | ✅ 有機的程序化運動（潮水、粒子） |
| **ffmpeg 調色** | 6.1.1 | ✅ curves / vignette / grain / unsharp / eq 全在 |
| **程序化配樂** | numpy 2.5.3 ＋ scipy 1.18.1 | ✅ 已合成 6 秒海浪＋低音 pad，轉 AAC 成功 |

### 視差測試結果

拿 `weir_wall.jpg`（石滬牆向遠處延伸）跑 MiDaS，深度圖正確分離了**天空（遠）／堆石牆（近）／水道**。
再把深度圖餵進頂點 shader 讓平面依深度位移，攝影機橫移＋推進 —— **石牆與背景的相對位置真的在變**，不是縮放。

> 這一項是「不無聊」最大的單一槓桿。你現在的空拍照會變成**飛越鏡頭**，石滬牆會變成**走進去的鏡頭**。

---

## 三、拿不到的東西（已逐一實測）

這個容器的網路代理把素材站全部擋掉了：

| 主機 | 結果 |
|---|---|
| `pexels.com` · `videos.pexels.com` · `pixabay.com` · `cdn.pixabay.com` | ❌ 全部不通 |
| `freesound.org` · `archive.org` | ❌ 不通 |
| `upload.wikimedia.org` · `commons.wikimedia.org` | ❌ 不通 |
| `cdn.jsdelivr.net` · `unpkg.com` · `fonts.gstatic.com` | ❌ 不通 |
| `registry.npmjs.org` | ✅ 通 |
| `github.com` · `raw.githubusercontent.com` · GitHub release 附件 | ✅ 通（實測下載 116 MB 成功） |

**結論**：**沒有任何合法的免費影片素材與配樂來源**。GitHub 通，所以模型與開源資產拿得到；商業素材庫一個都拿不到。

另外：**這個 session 沒有任何圖片生成或影片生成工具**（已確認）。

---

## 四、建議你接上的 connector（三個，都還沒安裝）

我查了 connector registry，有三個真的對得上：

### 1　HyperFrames by HeyGen　★最直接
> *Build animated slides and motion graphics with HTML*　·　工具：`compose`、`render_video`

**跟我現在的管線是同一件事，但是託管的。** 我把 HTML 動畫交給它算，省掉本地 SwiftShader 的速度限制，而且它的 motion 模板水準比我手刻高。**如果只裝一個，裝這個。**

### 2　AI Producer by OpusClip　★解決素材荒
> *Edit videos with AI*　·　工具含 **`find_broll`**、`build_captions`、`enhance_voice`

`find_broll` 直接解決「沒有影片素材」這個死結 —— 它去找 b-roll，不用我翻牆。`enhance_voice` 則讓你可以自己錄旁白再修。

### 3　Moda — Slides and Designs
> *Fully editable PowerPoints, Meta ads, motion graphics & social*

社群版本的切版（直式、方形）會用得上，優先度最低。

> 三個都是 `not_installed`。要裝的話在 claude.ai 的 connector 設定裡連，我這邊沒辦法替你安裝。

---

## 五、我建議的升級版做法（不裝任何 connector 也能做）

把六個問題一個一個修掉：

| 問題 | 做法 |
|---|---|
| 沒有攝影機 | **全部空拍改成 Three.js 3D 鏡頭**；地面照用 MiDaS 深度做 2.5D 推軌 |
| 節奏平均 | 重寫時間軸：**長鏡頭 8 秒 → 快切 1.2 秒 ×3 → 留白 5 秒**。在「AI will describe your heritage」那句前面放 0.8 秒全黑 |
| 字在做圖的事 | **Match cut**：石滬的弧線直接變形成概念圖的連線。這是全片最該有的一顆鏡頭 —— 石滬的形狀本來就是一張關係圖 |
| 沒有聲音 | 程序化合成：**海浪（濾波噪音＋0.11 Hz 湧動）＋ 低音 pad**。我自己合成的，沒有授權問題。不是流行配樂，但比無聲好非常多，而且氣質對 |
| 沒有調色 | ffmpeg 統一調色：壓一點高光、加藍青色調、輕微 vignette 與顆粒。**六百年的石頭不該看起來像手機快照** |
| 人是靜止的 | 耆老那張用深度做慢推，臉與背景分離。只要 3 秒，但那 3 秒會被記住 |

### 新增的一顆鏡頭：Match cut

```
空拍石滬的弧線　→　弧線被描成線條　→　線條分裂成節點　→　CIDOC-CRM 概念圖
```

這顆鏡頭把全片的論證變成一個視覺動作：**石滬本來就是一張關係圖，我們只是把它記下來。**
我用 SVG path morphing 做，3 秒，技術上沒有風險。

---

## 六、算圖預算

| 片段 | 幀數 | 估時 |
|---|---|---|
| Three.js 3D／2.5D 鏡頭（約 60 秒） | 1800 | ~7.5 分 |
| HTML/GSAP 圖形段（約 60 秒） | 1800 | ~2.5 分 |
| 調色 ＋ 混音 ＋ 編碼 | — | ~2 分 |
| **Master 2:00 合計** | 3600 | **約 12–15 分鐘** |

Talk cut 從 Master 剪，不用重算。

---

## 七、要你決定

1. **先做不接 connector 的升級版**（我現在就能動工），還是**先去接 HyperFrames／OpusClip** 再做？
2. **程序化配樂可以接受嗎**？還是你要自己找一首授權乾淨的？
3. 耆老、修滬工班那幾張要做 2.5D 推軌，**肖像使用有徵得同意嗎**？宣傳片比研討會簡報流傳得遠，這點要先確認。

第 3 題我希望你認真想一下。簡報放在會議室是一回事，宣傳片掛在網站上招募是另一回事 —— 而這個專案的主張正好是 FPIC。

---

**環境已就緒的實體**

```
/home/claude/vidlib/        three.module.js · gsap · d3 · simplex-noise · render.js
/home/claude/models/        midas_small.onnx（深度估計）
/home/claude/depth/         weir_wall · aerial_hero · repair_carry · elders · sunset · aerial_heart 的深度圖
/home/claude/pix/           32 張你的照片
/home/claude/vid/           v1/v2/v3 現有影片 ＋ ambient_test.m4a（配樂原型）
```
