/**
 * 行內事件處理器檢查（第 26 輪補缺 26g）。
 *
 *   node scripts/check-inline-handlers.mjs [--runtime <path-to-runtime.js>]
 *
 * runtime 的函式都在 mountV5() 裡面；畫面上的 onclick="…"／ondragover="…" 這類行內屬性在瀏覽器裡是在「全域」執行，
 * 找不到那些函式（2026-12-08 日誌拖曳移行：pageerror「dragOver is not defined」，拖曳整個壞掉）。
 * 產生器（scripts/generate-yuanzhan-v5.mjs）會把模板字串裡「前面有空白」的 on*="…" 編成 bind() 閉包；
 * 寫在模板最前面（沒有前導空白）的那幾個比對不到、留成全域字串。
 *
 * 這支掃 runtime.js 裡還留著的行內 on*= 屬性：裡面呼叫了任何「不是方法呼叫」的函式（例如 dragOver(…)、jaStartRename(…)），
 * 就 FAIL —— 那個名字在全域不存在。只呼叫方法（event.stopPropagation()、this.classList.remove(…)）的照過。
 */
import fs from 'node:fs'
import path from 'node:path'

const args = process.argv.slice(2)
const at = args.indexOf('--runtime')
const file = at >= 0 ? path.resolve(args[at + 1]) : path.join('src', 'components', 'yuanzhan', 'v5', 'runtime.js')
const src = fs.readFileSync(file, 'utf8')

// 瀏覽器全域本來就有的函式（行內呼叫它們沒問題）
const GLOBAL_OK = new Set(['alert', 'confirm', 'prompt', 'setTimeout', 'clearTimeout', 'encodeURIComponent', 'decodeURIComponent', 'String', 'Number', 'Boolean', 'parseInt', 'parseFloat', 'if', 'for', 'while', 'switch', 'return', 'function', 'typeof'])

const found = []
const ATTR = /(?<![\w$.-])(on[a-z]+)=(["'])([\s\S]*?)\2/g
for (const m of src.matchAll(ATTR)) {
  const [, name, , code] = m
  const calls = [...code.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)\s*\(/g)].map((x) => x[1]).filter((n) => !GLOBAL_OK.has(n))
  if (!calls.length) continue
  const line = src.slice(0, m.index).split('\n').length
  found.push({ line, attr: name, calls: [...new Set(calls)], text: m[0].slice(0, 80) })
}

let failures = 0
function check(label, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === undefined ? '' : '   → ' + JSON.stringify(detail).slice(0, 600)}`)
  if (!ok) failures += 1
}
check('runtime.js 沒有留在全域執行、卻呼叫 mountV5 內部函式的行內 on* 屬性（全部編成 bind() 閉包）', found.length === 0, found)
check('拖曳移行的 dragover 已編成閉包（不是 ondragover="dragOver(…)"）', !/ondragover="dragOver\(/.test(src) && /bind\("dragover"|bind\('dragover'/.test(src))

console.log(failures ? `\n${failures} failing` : '\ninline handlers: all checks passed')
process.exit(failures ? 1 : 0)
