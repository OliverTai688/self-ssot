/**
 * 離線語音辨識的瀏覽器端（第 44 輪 · Owner #76）。v5 工作台在本人按「轉成文字」時才動態載入這個模組
 * （不進主 bundle）；辨識在 Web Worker 裡跑（不卡畫面），音檔不離開裝置。
 *
 *   - 模型：Hugging Face 的 onnx-community/whisper-small（多語、q8，約 250 MB，準確）或 whisper-base（約 77 MB，較快、準確度較低）。
 *     第一次用之前先讓本人看大小、可以取消；下載後存在瀏覽器快取，之後不再下載。
 *   - Whisper 常輸出簡體：轉出後用 OpenCC 轉成繁體（台灣字形，cn → tw；不做詞彙替換，免得把「窗口」改成「視窗」）。
 *   - 不用 Web Speech API、不接任何雲端轉寫服務。轉出的文字只放進本人的回答框，本人看過、改過才存。
 */
export type SttModelKey = "small" | "base"
export const STT_MODELS: Record<SttModelKey, { id: string; mb: number; label: string; hint: string }> = {
  small: { id: "onnx-community/whisper-small", mb: 250, label: "準確", hint: "約 250 MB，電腦建議用這個" },
  base: { id: "onnx-community/whisper-base", mb: 77, label: "較快", hint: "約 77 MB，手機建議用這個，錯字較多" },
}
const CACHE_NAME = "transformers-cache"

/** 手機或記憶體小的裝置建議用較小的模型。 */
export function recommendedModel(): SttModelKey {
  const nav = (typeof navigator !== "undefined" ? navigator : {}) as Navigator & { deviceMemory?: number; userAgentData?: { mobile?: boolean } }
  const mobile = nav.userAgentData?.mobile ?? /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent ?? "")
  return mobile || (nav.deviceMemory ?? 8) < 4 ? "base" : "small"
}

export function sttSupported(): boolean {
  return typeof Worker !== "undefined" && typeof WebAssembly !== "undefined" && typeof AudioContext !== "undefined" && typeof caches !== "undefined"
}

/** 這個模型的權重是不是已經在瀏覽器快取裡（是就不再問大小）。 */
export async function modelCached(key: SttModelKey): Promise<boolean> {
  try {
    const cache = await caches.open(CACHE_NAME)
    const reqs = await cache.keys()
    const id = STT_MODELS[key].id
    return reqs.some((r) => r.url.includes(id) && /encoder_model.*\.onnx/.test(r.url)) && reqs.some((r) => r.url.includes(id) && /decoder_model_merged.*\.onnx/.test(r.url))
  } catch {
    return false
  }
}

let worker: Worker | null = null
let readyModel = ""
let seq = 0

function ensureWorker(): Worker {
  if (!worker) worker = new Worker(new URL("./whisper.worker.ts", import.meta.url), { type: "module" })
  return worker
}

/** 停掉 worker（本人取消下載、或離開頁面）。 */
export function stopStt() {
  if (worker) worker.terminate()
  worker = null
  readyModel = ""
}

/** 載入模型（下載權重或讀快取）。onProgress 回報 0～1；signal 取消就停掉 worker。 */
export function loadModel(key: SttModelKey, onProgress: (ratio: number) => void, signal?: AbortSignal): Promise<void> {
  const id = STT_MODELS[key].id
  if (readyModel === id && worker) return Promise.resolve()
  const w = ensureWorker()
  const files = new Map<string, { loaded: number; total: number }>()
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      stopStt()
      reject(new Error("canceled"))
    }
    signal?.addEventListener("abort", onAbort, { once: true })
    w.onmessage = (e: MessageEvent<{ type: string; file?: string; loaded?: number; total?: number; error?: string }>) => {
      const m = e.data
      if (m.type === "progress" && m.file) {
        files.set(m.file, { loaded: m.loaded ?? 0, total: m.total ?? 0 })
        const all = [...files.values()]
        const total = all.reduce((a, f) => a + f.total, 0)
        if (total) onProgress(Math.min(1, all.reduce((a, f) => a + f.loaded, 0) / total))
      } else if (m.type === "ready") {
        readyModel = id
        signal?.removeEventListener("abort", onAbort)
        resolve()
      } else if (m.type === "error") {
        signal?.removeEventListener("abort", onAbort)
        stopStt()
        reject(new Error(m.error || "load_failed"))
      }
    }
    w.postMessage({ type: "load", model: id })
  })
}

/** 錄音 → 16 kHz 單聲道（Whisper 要的格式）。在瀏覽器裡解碼，不送出去。 */
export async function decodeTo16k(blob: Blob): Promise<Float32Array> {
  const buf = await blob.arrayBuffer()
  const ctx = new AudioContext()
  try {
    const decoded = await ctx.decodeAudioData(buf)
    const frames = Math.ceil(decoded.duration * 16000)
    const off = new OfflineAudioContext(1, Math.max(1, frames), 16000)
    const src = off.createBufferSource()
    src.buffer = decoded
    src.connect(off.destination)
    src.start()
    const out = await off.startRendering()
    return out.getChannelData(0)
  } finally {
    void ctx.close()
  }
}

type Converter = (s: string) => string
let toTw: Converter | null = null
/** 簡體 → 繁體（台灣字形）。只換字，不換詞。 */
export async function toTraditional(text: string): Promise<string> {
  if (!toTw) {
    const OpenCC = await import("opencc-js/cn2t")
    toTw = OpenCC.Converter({ from: "cn", to: "tw" }) as Converter
  }
  return toTw(text)
}

/** 轉一段錄音：解碼、辨識（worker）、轉繁體。模型要先 loadModel。 */
export async function transcribe(blob: Blob): Promise<string> {
  const audio = await decodeTo16k(blob)
  const w = ensureWorker()
  const id = ++seq
  const raw = await new Promise<string>((resolve, reject) => {
    w.onmessage = (e: MessageEvent<{ type: string; id?: number; text?: string; error?: string }>) => {
      const m = e.data
      if (m.id !== id) return
      if (m.type === "result") resolve(m.text ?? "")
      else if (m.type === "error") reject(new Error(m.error || "transcribe_failed"))
    }
    w.postMessage({ type: "transcribe", id, audio }, [audio.buffer])
  })
  return toTraditional(raw)
}
