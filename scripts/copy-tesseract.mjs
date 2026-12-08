/**
 * 收據本機辨識的執行檔由自己的網域提供（第 26 輪補缺 26d · Owner #81，比照 copy-ort-wasm.mjs）。
 *
 * tesseract.js 預設從 cdn.jsdelivr.net 載入 worker 與辨識核心（wasm）。這支在建置前把
 *   - tesseract.js 的 worker（dist/worker.min.js）→ public/vendor/tesseract/<tesseract.js 版本>/
 *   - 只跑 LSTM 的三種核心（一般、SIMD、relaxed SIMD；瀏覽器依支援程度挑一種）→ public/vendor/tesseract-core/<core 版本>/
 * 複製過去，ocr-client.ts 指向這兩個路徑。
 *
 * 辨識模型權重（繁中、英文 traineddata，第 26 輪補缺 26e NB2）也在建置時放到 public/vendor/tesseract-data/<版本>/，
 * 執行期瀏覽器只從自家網域載，不再連 jsDelivr：
 *   - 來源鎖在 @tesseract.js-data/<語言>@<版本> 這一版（npm 已發佈的版本內容不可改），
 *     下載後比對寫死在這裡的 SHA-256，不符就讓建置失敗（不會把被換掉的權重發出去）。
 *   - 下載過的放在 node_modules/.cache/tesseract-data/（Vercel 的建置快取會保留），雜湊對得上就不再下載。
 * 這三個目錄都不進 git（.gitignore），每次建置重新複製。
 *
 * 本機開發（pnpm dev、示範站 start-yuanzhan-ui-preview）也先跑這支（第 26i 輪 #9：dev 直接按辨識不再 404）：
 *   node scripts/copy-tesseract.mjs --soft
 * --soft：權重取不到（離線）只警告、不擋 dev 啟動；建置不帶 --soft，取不到仍然中止。
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"

const SOFT = process.argv.includes("--soft")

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

/* ---------- 辨識模型權重：鎖版本＋SHA-256 ---------- */
// 和 ocr-client.ts 的 OCR_DATA_VERSION 一致（check-receipt-ocr 會比對）。雜湊取自 npm registry 的
// @tesseract.js-data/{chi_tra,eng}@1.0.0 套件內 4.0.0_best_int/*.traineddata.gz（jsDelivr、unpkg 同一份）。
const DATA_VERSION = "1.0.0"
const WEIGHTS = [
  { lang: "chi_tra", bytes: 1656239, sha256: "11fe2610dab05d8a880d02f193ce70203f4c4bbe061b987d5529a2c038a22743" },
  { lang: "eng", bytes: 2952873, sha256: "45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91" },
]
const MIRRORS = [
  (lang) => `https://cdn.jsdelivr.net/npm/@tesseract.js-data/${lang}@${DATA_VERSION}/4.0.0_best_int/${lang}.traineddata.gz`,
  (lang) => `https://unpkg.com/@tesseract.js-data/${lang}@${DATA_VERSION}/4.0.0_best_int/${lang}.traineddata.gz`,
]
const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex")
const okFile = (file, w) => fs.existsSync(file) && sha256(fs.readFileSync(file)) === w.sha256
const out3 = path.join(process.cwd(), "public", "vendor", "tesseract-data", DATA_VERSION)
const cacheDir = path.join(process.cwd(), "node_modules", ".cache", "tesseract-data", DATA_VERSION)
fs.mkdirSync(out3, { recursive: true })
fs.mkdirSync(cacheDir, { recursive: true })
let fetched = 0
const skipped = []
for (const w of WEIGHTS) {
  const name = `${w.lang}.traineddata.gz`
  const dest = path.join(out3, name)
  const cached = path.join(cacheDir, name)
  if (!okFile(cached, w)) {
    let got = null
    const tried = []
    let badHash = false
    for (const url of MIRRORS.map((m) => m(w.lang))) {
      try {
        const res = await fetch(url, { redirect: "follow" })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const buf = Buffer.from(await res.arrayBuffer())
        const hash = sha256(buf)
        if (hash !== w.sha256) {
          badHash = true
          throw new Error(`SHA-256 不符（${hash}，${buf.length} bytes）`)
        }
        got = buf
        break
      } catch (error) {
        tried.push(`${url} → ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    if (!got) {
      if (SOFT) {
        // 雜湊不符的檔一樣不寫入（快取與 public/vendor 都不放）；只是不擋 dev 啟動
        const why = badHash ? "雜湊不符（下載到的檔跟鎖定的 SHA-256 不一樣，沒有寫入）" : "取不到（離線或來源暫時不通）"
        console.warn(`辨識模型權重 ${name}@${DATA_VERSION} ${why}；本機開發先略過，收據辨識要等這個檔補上：\n  ${tried.join("\n  ")}`)
        skipped.push(`${name}（${badHash ? "雜湊不符" : "取不到"}）`)
        continue
      }
      console.error(`辨識模型權重 ${name}@${DATA_VERSION} 取不到或雜湊不符，建置中止：\n  ${tried.join("\n  ")}`)
      process.exit(1)
    }
    fs.writeFileSync(cached, got)
    fetched += got.length
  }
  if (!okFile(dest, w)) fs.copyFileSync(cached, dest)
  // 複製後再比一次：public/vendor 裡的那一份才是會發出去的
  if (!okFile(dest, w)) {
    console.error(`辨識模型權重 ${name} 複製後雜湊不符，建置中止`)
    process.exit(1)
  }
}
if (skipped.length) console.warn(`辨識模型權重 @tesseract.js-data@${DATA_VERSION}：略過 ${skipped.join("、")}（--soft）；其餘 ${WEIGHTS.length - skipped.length} 個已放到 public/vendor/tesseract-data/`)
else console.log(`辨識模型權重 @tesseract.js-data/{chi_tra,eng}@${DATA_VERSION} → public/vendor/tesseract-data/（SHA-256 相符${fetched ? `，下載 ${(fetched / 1048576).toFixed(1)} MB` : "，讀快取"}）`)
