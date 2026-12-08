/**
 * 收據本機辨識的瀏覽器端（第 26 輪補缺 26d · Owner #81，比照實況訪談的離線 Whisper）。
 *
 *   - 收據照依 #44 不送 AI、不接任何辨識服務、不記 AI 帳本：影像在本人的瀏覽器裡用 tesseract.js 辨識（繁中＋英文）。
 *   - 只有在本人按「辨識金額日期」時才動態載入這個模組與 tesseract.js（不進主 bundle）；辨識在 tesseract.js 的 Web Worker 裡跑。
 *   - worker、辨識核心（wasm）與辨識模型權重（traineddata）都由自己的網域提供（建置時 scripts/copy-tesseract.mjs
 *     放到 public/vendor/；權重鎖 @tesseract.js-data 的版本並比對 SHA-256，第 26 輪補缺 26e NB2）。辨識時沒有任何對外請求；
 *     第一次先顯示大小、可以取消，之後讀瀏覽器快取。
 *   - 辨識結果只當預填：放進本人的金額、日期欄位，本人確認或修改後才存。辨識不到或跑不動就照舊手填。
 */
import { parseReceiptText, type ReceiptGuess } from "./parse"

/** 和 scripts/copy-tesseract.mjs 複製的版本一致（檢查腳本會比對 package 版本）。 */
export const TESSERACT_VERSION = "7.0.0"
export const TESSERACT_CORE_VERSION = "7.0.0"
/** 辨識模型權重 @tesseract.js-data/{chi_tra,eng} 的版本（和 scripts/copy-tesseract.mjs 的 DATA_VERSION 一致）。 */
export const OCR_DATA_VERSION = "1.0.0"
export const OCR_LANGS = ["chi_tra", "eng"] as const
/** 第一次要下載的大小：模型權重（繁中約 1.7 MB、英文約 3 MB，gzip）＋辨識核心約 3.9 MB，都從自家網域。 */
export const OCR_DOWNLOAD_MB = 9
const READY_KEY = `receipt-ocr-ready-${TESSERACT_VERSION}`

export function ocrSupported(): boolean {
  return typeof Worker !== "undefined" && typeof WebAssembly !== "undefined"
}
/** 模型權重已經在這個瀏覽器（tesseract.js 用 IndexedDB 快取）：不用再問大小。 */
export function ocrReady(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(READY_KEY) === "1"
  } catch {
    return false
  }
}

type TesseractWorker = { recognize: (image: Blob, options?: { rotateAuto?: boolean }) => Promise<{ data: { text: string } }>; terminate: () => Promise<unknown> }
let worker: TesseractWorker | null = null
let loading: Promise<TesseractWorker> | null = null

/** 停掉辨識（本人取消，或載入失敗）。 */
export async function stopOcr() {
  const w = worker
  worker = null
  loading = null
  if (w) await w.terminate().catch(() => undefined)
}

async function ensureWorker(onProgress: (ratio: number, status: string) => void, signal?: AbortSignal): Promise<TesseractWorker> {
  if (worker) return worker
  if (!loading) {
    loading = (async () => {
      // tesseract.js 是 CommonJS：不同打包器的動態載入可能把匯出放在 default 底下
      const lib = (await import("tesseract.js")) as unknown as { createWorker?: typeof import("tesseract.js").createWorker; default?: { createWorker?: typeof import("tesseract.js").createWorker } }
      const createWorker = lib.createWorker ?? lib.default?.createWorker
      if (!createWorker) throw new Error("辨識引擎載入失敗")
      const origin = typeof location !== "undefined" ? location.origin : ""
      const w = (await createWorker([...OCR_LANGS], 1 /* OEM.LSTM_ONLY */, {
        workerPath: `${origin}/vendor/tesseract/${TESSERACT_VERSION}/worker.min.js`,
        corePath: `${origin}/vendor/tesseract-core/${TESSERACT_CORE_VERSION}/`,
        langPath: `${origin}/vendor/tesseract-data/${OCR_DATA_VERSION}`,
        workerBlobURL: false,
        logger: (m: { status?: string; progress?: number }) => onProgress(typeof m.progress === "number" ? m.progress : 0, String(m.status ?? "")),
      })) as unknown as TesseractWorker
      return w
    })()
  }
  const onAbort = () => void stopOcr()
  signal?.addEventListener("abort", onAbort, { once: true })
  try {
    worker = await loading
    if (signal?.aborted) {
      await stopOcr()
      throw new Error("canceled")
    }
    try {
      localStorage.setItem(READY_KEY, "1")
    } catch {
      /* 私密瀏覽不能寫：下次再問一次大小 */
    }
    return worker
  } catch (error) {
    await stopOcr()
    throw error
  } finally {
    signal?.removeEventListener("abort", onAbort)
  }
}

/**
 * 手機照片先整理再辨識（實測：傾斜、陰影、深色桌面的照片，直接辨識幾乎讀不到字）：
 * 縮放到長邊約 2400、灰階、除以模糊過的背景（去掉不均勻的光，收據以外的桌面變白）。
 * 全部在本機 canvas 做；瀏覽器不支援 canvas 濾鏡（例如舊版 Safari）就用原圖，不會更糟。
 */
export const PREP_LONG_SIDE = 2400
export async function prepareReceiptImage(image: Blob): Promise<Blob> {
  try {
    if (typeof OffscreenCanvas === "undefined" || typeof createImageBitmap !== "function") return image
    const bmp = await createImageBitmap(image)
    const s = Math.min(3, PREP_LONG_SIDE / Math.max(bmp.width, bmp.height))
    const w = Math.max(1, Math.round(bmp.width * s))
    const h = Math.max(1, Math.round(bmp.height * s))
    const canvas = new OffscreenCanvas(w, h)
    const g = canvas.getContext("2d", { willReadFrequently: true })
    const bgCanvas = new OffscreenCanvas(w, h)
    const gb = bgCanvas.getContext("2d", { willReadFrequently: true })
    if (!g || !gb || !("filter" in g)) return image
    g.filter = "grayscale(1)"
    g.drawImage(bmp, 0, 0, w, h)
    gb.filter = `grayscale(1) blur(${Math.round(Math.max(w, h) / 80)}px)`
    gb.drawImage(bmp, 0, 0, w, h)
    bmp.close?.()
    const px = g.getImageData(0, 0, w, h)
    const bg = gb.getImageData(0, 0, w, h).data
    const d = px.data
    for (let i = 0; i < d.length; i += 4) {
      const v = Math.min(255, (d[i] / Math.max(1, bg[i])) * 255)
      d[i] = d[i + 1] = d[i + 2] = v
      d[i + 3] = 255
    }
    g.putImageData(px, 0, 0)
    return await canvas.convertToBlob({ type: "image/png" })
  } catch {
    return image
  }
}

/** 辨識一張收據照片：回傳原始文字與金額、日期的預填猜測（不送出任何東西）。 */
export async function recognizeReceipt(image: Blob, onProgress: (ratio: number, status: string) => void, signal?: AbortSignal): Promise<{ text: string; guess: ReceiptGuess }> {
  const w = await ensureWorker(onProgress, signal)
  const ready = await prepareReceiptImage(image)
  if (signal?.aborted) throw new Error("canceled")
  // rotateAuto：照片歪幾度也讀得到（實測傾斜 4° 的照片沒有它讀不到字）
  const { data } = await w.recognize(ready, { rotateAuto: true })
  if (signal?.aborted) throw new Error("canceled")
  const text = String(data?.text ?? "")
  return { text, guess: parseReceiptText(text) }
}
