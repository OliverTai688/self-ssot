/**
 * 斷言守衛（品質探針 4/4）：改既有檢查時不准偷偷刪掉或放寬斷言。
 *
 * 比對工作區與基準（預設 origin/main）的 scripts/check-*.{ts,mts,mjs}：
 *   - 基準裡的每一個斷言呼叫（check( / assert( / assert.xxx( / expect( / eq(），在工作區要原樣存在
 *     （空白與換行不計；搬位置可以）。
 *   - 不見了＝被刪掉或條件文字被改動。除非改動的那一段（git diff 的同一個區塊，前後 3 行內）
 *     有 `// assert-change: <理由>` 註記，否則 FAIL。
 *   - 整支檢查檔被刪掉也算 FAIL。
 *   - 新增斷言不受限。
 *
 * 用法：pnpm ops:probes:assert [-- --base origin/main] [--json <檔>]
 * 結束碼：0 PASS、1 FAIL、2 無法執行（基準 ref 不存在）。
 */
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..")
const argv = process.argv.slice(2)
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : fallback
}
const BASE = arg("base", "origin/main")
const JSON_OUT = arg("json", "")
const FILE_RE = /^scripts\/check-[^/]+\.(ts|mts|mjs)$/
const CALL_RE = /(?<![\w.$])(check|expect|eq|assert(?:\.[A-Za-z]+)?)\s*\(/g
const NOTE_RE = /\/\/\s*assert-change:\s*\S/

const git = (...a) => execFileSync("git", a, { cwd: REPO, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })

try {
  git("rev-parse", "--verify", `${BASE}^{commit}`)
} catch {
  console.error(`基準 ${BASE} 不存在（先 git fetch origin）`)
  process.exit(2)
}

function skipString(src, i) {
  const q = src[i]
  for (i++; i < src.length; i++) {
    if (src[i] === "\\") i++
    else if (src[i] === q) return i
  }
  return -1
}
function skipTemplate(src, i) {
  for (i++; i < src.length; i++) {
    const c = src[i]
    if (c === "\\") i++
    else if (c === "`") return i
    else if (c === "$" && src[i + 1] === "{") {
      i = matchParen(src, i + 1)
      if (i < 0) return -1
    }
  }
  return -1
}
/** 正規表示式字面值：前一個非空白字元是運算子或括號時，/ 開頭的是 regex，不是除號。 */
function skipRegex(src, i) {
  let inClass = false
  for (i++; i < src.length; i++) {
    const c = src[i]
    if (c === "\\") i++
    else if (c === "[") inClass = true
    else if (c === "]") inClass = false
    else if (c === "/" && !inClass) return i
    else if (c === "\n") return -1
  }
  return -1
}
/** 從 start（指向 ( [ {）往後找對應的結尾，略過字串、樣板字串、regex、註解。回傳結束位置（含）。 */
function matchParen(src, start) {
  let depth = 0
  for (let i = start; i < src.length; i++) {
    const c = src[i]
    const n = src[i + 1]
    if (c === "/" && n === "/") {
      i = src.indexOf("\n", i)
      if (i < 0) return -1
      continue
    }
    if (c === "/" && n === "*") {
      i = src.indexOf("*/", i + 2) + 1
      if (i <= 0) return -1
      continue
    }
    if (c === "/") {
      const prev = src.slice(0, i).trimEnd().slice(-1)
      if (!prev || "(,=:[!&|?{};+-*%<>~^".includes(prev)) {
        const j = skipRegex(src, i)
        if (j > 0) {
          i = j
          continue
        }
      }
      continue
    }
    if (c === '"' || c === "'") {
      i = skipString(src, i)
      if (i < 0) return -1
      continue
    }
    if (c === "`") {
      i = skipTemplate(src, i)
      if (i < 0) return -1
      continue
    }
    if (c === "(" || c === "[" || c === "{") depth++
    else if (c === ")" || c === "]" || c === "}") {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

/** 檔案裡的斷言呼叫：{ text（正規化）, line（1 起算）, label（第一個字串參數） } */
function assertions(src) {
  const out = []
  for (const m of src.matchAll(CALL_RE)) {
    const before = src.slice(Math.max(0, m.index - 12), m.index)
    if (/function\s+$/.test(before)) continue // function check(...) 的定義不是斷言
    const open = m.index + m[0].length - 1
    const close = matchParen(src, open)
    if (close < 0) continue
    const raw = src.slice(m.index, close + 1)
    // 換行與縮排不算改動；行尾逗號也不算
    const text = raw.replace(/\/\/[^\n]*\n/g, "\n").replace(/\s+/g, " ").replace(/,\s*\)$/, ")").trim()
    const line = src.slice(0, m.index).split("\n").length
    const label = (raw.match(/\(\s*(['"`])((?:\\.|(?!\1).)*)\1/) || [])[2] || ""
    out.push({ text, line, label })
  }
  return out
}

/** git diff -U0 的區塊：舊行範圍 → 新行範圍 */
function hunks(file) {
  let diff = ""
  try {
    diff = git("diff", "-U0", BASE, "--", file)
  } catch {
    return []
  }
  const out = []
  for (const m of diff.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)) {
    const os = Number(m[1])
    const oc = m[2] === undefined ? 1 : Number(m[2])
    const ns = Number(m[3])
    const nc = m[4] === undefined ? 1 : Number(m[4])
    out.push({ oldFrom: os, oldTo: os + Math.max(oc, 1) - 1, newFrom: ns, newTo: ns + Math.max(nc, 1) - 1 })
  }
  return out
}

const baseFiles = git("ls-tree", "-r", "--name-only", BASE, "scripts/").split("\n").filter((f) => FILE_RE.test(f))
const findings = []
let compared = 0
let totalOld = 0
for (const file of baseFiles) {
  const oldSrc = git("show", `${BASE}:${file}`)
  const abs = path.join(REPO, file)
  const old = assertions(oldSrc)
  totalOld += old.length
  if (!fs.existsSync(abs)) {
    if (old.length) findings.push({ file, kind: "file-deleted", line: 0, text: `整支檢查被刪掉（${old.length} 條斷言）`, noted: false })
    continue
  }
  const newSrc = fs.readFileSync(abs, "utf8")
  if (newSrc === oldSrc) continue
  compared++
  const now = assertions(newSrc)
  const pool = new Map()
  for (const a of now) pool.set(a.text, (pool.get(a.text) || 0) + 1)
  const missing = []
  for (const a of old) {
    const n = pool.get(a.text) || 0
    if (n > 0) pool.set(a.text, n - 1)
    else missing.push(a)
  }
  if (!missing.length) continue
  const newLines = newSrc.split("\n")
  const hs = hunks(file)
  for (const a of missing) {
    // 這條斷言所在的區塊對到工作區的哪幾行；在那附近找 assert-change 註記
    const h = hs.find((x) => a.line >= x.oldFrom - 1 && a.line <= x.oldTo + 1)
    let noted = false
    let reason = ""
    if (h) {
      const from = Math.max(0, h.newFrom - 4)
      const to = Math.min(newLines.length, h.newTo + 3)
      for (let i = from; i < to; i++) {
        if (NOTE_RE.test(newLines[i])) {
          noted = true
          reason = newLines[i].replace(/^.*assert-change:\s*/, "").trim()
          break
        }
      }
    }
    // 同一個標籤還在，只是條件不同＝改動；否則＝刪除
    const twin = a.label ? now.find((b) => b.label === a.label && !old.some((o) => o.text === b.text)) : null
    findings.push({ file, kind: twin ? "changed" : "deleted", line: a.line, text: a.text, now: twin?.text, noted, reason })
  }
}

const failing = findings.filter((f) => !f.noted)
console.log(`斷言守衛  基準 ${BASE}：檢查檔 ${baseFiles.length} 支（有改動 ${compared} 支）、基準斷言 ${totalOld} 條`)
for (const f of findings) {
  const where = `${f.file}${f.line ? `:${f.line}` : ""}`
  const head = f.noted ? `  註記 [${f.kind}] ${where}（assert-change：${f.reason}）` : `  FAIL [${f.kind}] ${where}`
  console.log(head)
  console.log(`       舊：${f.text.slice(0, 220)}`)
  if (f.now) console.log(`       新：${f.now.slice(0, 220)}`)
}
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify({ base: BASE, findings }, null, 2))
console.log(`\nASSERT: ${failing.length ? "FAIL" : "PASS"}${findings.length ? `（刪除／改動 ${findings.length} 條，其中未註記 ${failing.length} 條）` : ""}`)
process.exitCode = failing.length ? 1 : 0
