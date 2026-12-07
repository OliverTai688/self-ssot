/**
 * 離線語音辨識的執行檔改由自己的網域提供（第 44 輪 · Owner #76 補充）。
 *
 * transformers.js 預設從 cdn.jsdelivr.net 下載 onnxruntime-web 的 .wasm／.mjs。這支在建置前把
 * 「transformers.js 實際用的那一版 onnxruntime-web」裡，我們用得到的唯一一種變體
 * （ort-wasm-simd-threaded：只跑 WASM、不用 WebGPU，最小的一種）複製到
 * public/vendor/onnxruntime-web/<版本>/，worker 再把 wasmPaths 指過來。
 * 執行期對外只剩下載模型權重（huggingface.co）。這個目錄不進 git（.gitignore），每次建置重新複製。
 */
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"

const require = createRequire(import.meta.url)
const fromTransformers = createRequire(require.resolve("@huggingface/transformers"))
let dir = path.dirname(fromTransformers.resolve("onnxruntime-web"))
while (!fs.existsSync(path.join(dir, "package.json")) || JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")).name !== "onnxruntime-web") {
  const up = path.dirname(dir)
  if (up === dir) throw new Error("找不到 onnxruntime-web 的 package.json")
  dir = up
}
const { version } = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"))
const out = path.join(process.cwd(), "public", "vendor", "onnxruntime-web", version)
fs.mkdirSync(out, { recursive: true })
let total = 0
for (const f of ["ort-wasm-simd-threaded.wasm", "ort-wasm-simd-threaded.mjs"]) {
  fs.copyFileSync(path.join(dir, "dist", f), path.join(out, f))
  total += fs.statSync(path.join(out, f)).size
}
console.log(`onnxruntime-web ${version} → public/vendor/onnxruntime-web/${version}/（${(total / 1048576).toFixed(1)} MB）`)
