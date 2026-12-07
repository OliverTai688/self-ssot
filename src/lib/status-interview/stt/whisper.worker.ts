/// <reference lib="webworker" />
/**
 * 離線語音辨識（第 44 輪 · Owner #76）：在本人的瀏覽器裡跑 Whisper，音檔不離開裝置。
 * 只從公開來源（Hugging Face）下載模型權重並快取在瀏覽器；辨識引擎的執行檔由自己的網域提供。不上傳任何音訊、不打任何雲端轉寫服務。
 * 在 worker 裡跑，不卡畫面。由 whisper-client.ts 建立；只在本人按「轉成文字」時才載入。
 */
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from "@huggingface/transformers"

env.allowLocalModels = false
env.useBrowserCache = true
// 辨識引擎的執行檔（onnxruntime-web）由自己的網域提供，不從公開 CDN 載入：
// 建置時 scripts/copy-ort-wasm.mjs 把同一版、只跑 WASM 的那一種變體複製到 public/vendor/onnxruntime-web/<版本>/。
// 執行期對外只剩下載模型權重（huggingface.co）。
{
  const onnx = env.backends.onnx as unknown as { versions?: { web?: string }; wasm?: { wasmPaths?: unknown } }
  const version = onnx.versions?.web
  if (onnx.wasm && version) {
    const base = new URL(`/vendor/onnxruntime-web/${version}/`, self.location.origin).href
    onnx.wasm.wasmPaths = { mjs: `${base}ort-wasm-simd-threaded.mjs`, wasm: `${base}ort-wasm-simd-threaded.wasm` }
  }
}

type In = { type: "load"; model: string } | { type: "transcribe"; id: number; audio: Float32Array }
let asr: AutomaticSpeechRecognitionPipeline | null = null
let loaded = ""

self.onmessage = async (e: MessageEvent<In>) => {
  const msg = e.data
  try {
    if (msg.type === "load") {
      if (asr && loaded === msg.model) return self.postMessage({ type: "ready" })
      asr = (await pipeline("automatic-speech-recognition", msg.model, {
        dtype: { encoder_model: "q8", decoder_model_merged: "q8" },
        device: "wasm",
        progress_callback: (p: { status?: string; file?: string; loaded?: number; total?: number }) => {
          if (p.status === "progress") self.postMessage({ type: "progress", file: p.file ?? "", loaded: p.loaded ?? 0, total: p.total ?? 0 })
        },
      })) as AutomaticSpeechRecognitionPipeline
      loaded = msg.model
      self.postMessage({ type: "ready" })
    } else if (msg.type === "transcribe") {
      if (!asr) throw new Error("model_not_loaded")
      const out = (await asr(msg.audio, { language: "chinese", task: "transcribe", chunk_length_s: 30, stride_length_s: 5 })) as { text?: string }
      self.postMessage({ type: "result", id: msg.id, text: String(out?.text ?? "").trim() })
    }
  } catch (error) {
    self.postMessage({ type: "error", id: (msg as { id?: number }).id ?? null, error: error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200) })
  }
}
