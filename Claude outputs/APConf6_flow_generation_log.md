# Google Flow 生成紀錄　Stone Weirs, Shared Futures

帳號：taioliver688@gmail.com　·　方案：PRO（每日 50 點，餘額 1035）
專案：https://flow.google.com/project/460fd7cd-4357-4e7c-ae61-d816ecae148f
模型：Omni 1.1 Flash　·　比例 16:9

本檔記錄每一次生成：時間、用途、prompt 全文、花費、採用與否。
片尾「圖片出處」頁會依此列出所有 AI 生成素材。

| # | 時間 | 用途 | 花費 | 結果 |
|---|---|---|---|---|
| 1 | 10-29 11:07 | 概念段底紋測試（抽象節點網） | 15 | 已生成，畫面正確，**未採用** |
| 2 | 10-29 11:20 | 六扇門連續推軌（發光拱門） | 15 | ✅ **已採用**，一支做出 35 秒 |

**累計花費 30 點**（餘額 1035 → 1005）。原估六扇門需 4 支（60 點），實測一支即可。

---

## 01　概念段底紋測試
**用途**　第三幕治理段底紋（測試用）
**Prompt**
> Abstract motion graphics backdrop: a slow network of thin luminous blue lines on a deep navy field, small nodes pulsing softly, drifting very slowly. Purely abstract and non-representational. No text, no letters, no people, no landscape, no water surface, no horizon, no buildings, no recognisable objects. Dark, minimal, cinematic, seamless.

**花費**　15 點　·　**判定**　畫面正確，但底紋效益低，暫不採用

## 02　六扇門連續推軌（關鍵測試）
**用途**　第四幕 1:12–1:46，取代原本的六塊方磚格子
**Prompt**
> Slow continuous forward dolly through a vast dark navy space. A series of tall luminous arches passes on either side, one after another, each lighting up softly as the camera moves through it and then falling behind. Thin cool blue light, deep shadow, volumetric haze. Entirely abstract and architectural. No text, no letters, no people, no sky, no landscape, no water, no coastline, no recognisable place. Very slow, steady camera, cinematic, dark, minimal.

**花費**　15 點　·　**判定**　✅ **已採用於宣傳片 1:12–1:46**

**實測結果**
- 單支長度 **10 秒**（1920×1080、24fps、含環境音軌，已捨棄）
- 編輯器時間軸末端有 ＋ 延伸鈕；下載有 270p GIF／720p 原始／1080p 升頻／4K（需升級）
- 調性正確：深藍、細光、反射地面、體積霧。**沒有變成科幻隧道**，拱形接近石滬弧

**不需要再生成**　量測後找到可接點（第 224 幀，與首幀差異 13.3，相鄰幀基線 1.5）。
以 0.7 秒交叉溶接將同一支重複四次 → **35.25 秒連續推軌，接縫目視不可辨**。
亮度分析顯示鏡頭每 2.6–3.4 秒穿過一道拱門，取其中六個波峰（2.3／8.3／14.4／19.6／25.6／31.6 秒）對上六扇門。

**取檔路徑（已打通）**　容器無法直接抓 `flow-content.google`（代理封鎖，HTTP 000）。
改由使用者在 Flow 按 ⬇ 下載到 ~/Downloads → `device_stage_files` 送進容器。已成功取得 720p 與 1080p 兩版，採用 1080p。

**揭露**　兩版簡報第 23 頁「圖片出處」已加一列，註明此段為 Google Flow AI 生成、純抽象、不描繪任何真實地點。

