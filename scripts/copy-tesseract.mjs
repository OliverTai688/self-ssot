/**
 * 收據本機辨識的執行檔由自己的網域提供（第 26 輪補缺 26d · Owner #81，比照 copy-ort-wasm.mjs）。
 *
 * tesseract.js 預設從 cdn.jsdelivr.net 載入 worker 與辨識核心（wasm）。這支在建置前把
 *   - tesseract.js 的 worker（dist/worker.min.js）→ public/vendor/tesseract/<tesseract.js 版本>/
 *   - 只跑 LSTM 的三種核心（一般、SIMD、relaxed SIMD；瀏覽器依支援程度挑一種）→ public/vendor/tesseract-core/<core 版本>/
 * 複製過去，ocr-client.ts 指向這兩個路徑。執行期對外只剩下載辨識模型權重（繁中、英文 traineddata，公開來源）。
 * 這兩個目錄不進 git（.gitignore），每次建置重新複製。
 */
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"

const require = createRequire(import.meta.url)
const pkgDir = (name, from = require) => {
  let dir = path.dirname(from.resolve(name))
  while (!fs.existsSync(path.join(dir, "package.json")) || JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")).name !== name) {
    const up = path.dirname(dir)
    if (up === dir) throw new Error(`找不到 ${name} 的 package.json`)
    dir = up
  }
  return dir
}
const tjs = pkgDir("tesseract.js")
const core = pkgDir("tesseract.js-core", createRequire(path.join(tjs, "package.json")))
const tjsVersion = JSON.parse(fs.readFileSync(path.join(tjs, "package.json"), "utf8")).version
const coreVersion = JSON.parse(fs.readFileSync(path.join(core, "package.json"), "utf8")).version
const out1 = path.join(process.cwd(), "public", "vendor", "tesseract", tjsVersion)
const out2 = path.join(process.cwd(), "public", "vendor", "tesseract-core", coreVersion)
fs.mkdirSync(out1, { recursive: true })
fs.mkdirSync(out2, { recursive: true })
let total = 0
const copy = (from, to) => {
  fs.copyFileSync(from, to)
  total += fs.statSync(to).size
}
copy(path.join(tjs, "dist", "worker.min.js"), path.join(out1, "worker.min.js"))
for (const f of ["tesseract-core-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js", "tesseract-core-relaxedsimd-lstm.wasm.js"]) copy(path.join(core, f), path.join(out2, f))
console.log(`tesseract.js ${tjsVersion}／core ${coreVersion} → public/vendor/tesseract*/（${(total / 1048576).toFixed(1)} MB）`)
