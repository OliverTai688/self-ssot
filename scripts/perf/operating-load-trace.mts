// r26m：單次載入的主執行緒 trace 摘要（哪段 script 的 compile／evaluate／函式呼叫最久）。只對本機。
import { chromium } from "playwright"
import fs from "node:fs"
const url = process.argv[2] ?? "http://127.0.0.1:3211/company/operating"
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(url)) throw new Error("只量本機")
const warm = process.argv.includes("--warm")
const browser = await chromium.launch({ channel: "chrome" })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
await ctx.addCookies([{ name: "personal_os_demo_email", value: "test%40yzedtech.com", url: new URL(url).origin }])
const page = await ctx.newPage()
if (warm) { await page.goto(url, { waitUntil: "load", timeout: 120000 }); await page.waitForTimeout(2000) }
const out = `/private/tmp/claude-501/r26m/trace-${Date.now()}.json`
await browser.startTracing(page, { path: out, categories: ["devtools.timeline", "v8.execute", "disabled-by-default-devtools.timeline", "blink.user_timing", "v8"] })
await page.goto(url, { waitUntil: "load", timeout: 120000 })
await page.waitForTimeout(3000)
await browser.stopTracing()
await browser.close()
const ev = JSON.parse(fs.readFileSync(out, "utf8")).traceEvents as any[]
const main = ev.filter(e => e.ph === "X" && e.dur)
const nav = ev.find(e => e.name === "navigationStart" || e.name === "TracingStartedInBrowser")?.ts ?? Math.min(...main.map(e => e.ts))
const pick = (name: string) => main.filter(e => e.name === name)
const show = (label: string, list: any[], key: (e: any) => string) => {
  const agg = new Map<string, { dur: number; n: number; first: number }>()
  for (const e of list) { const k = key(e); const a = agg.get(k) ?? { dur: 0, n: 0, first: Infinity }; a.dur += e.dur; a.n++; a.first = Math.min(a.first, e.ts); agg.set(k, a) }
  console.log(label)
  for (const [k, a] of [...agg].sort((x, y) => y[1].dur - x[1].dur).slice(0, 8)) console.log(`  ${(a.dur / 1000).toFixed(1).padStart(8)}ms ×${a.n} @${((a.first - nav) / 1000).toFixed(0)}ms  ${k.slice(-70)}`)
}
const short = (e: any) => String(e.args?.data?.url ?? e.args?.data?.functionName ?? e.args?.fileName ?? e.args?.data?.scriptName ?? "")
show("EvaluateScript（含 compile+執行頂層）", pick("EvaluateScript"), short)
show("v8.compile / v8.parseOnBackground", [...pick("v8.compile"), ...pick("V8.CompileCode"), ...pick("v8.parseOnBackground"), ...pick("V8.ParseOnBackground")], e => e.name + " " + short(e))
show("FunctionCall（最長）", pick("FunctionCall"), e => short(e) + ":" + (e.args?.data?.functionName ?? ""))
show("Layout / UpdateLayoutTree / Paint", [...pick("Layout"), ...pick("UpdateLayoutTree"), ...pick("Paint"), ...pick("ParseAuthorStyleSheet")], e => e.name)
show("ParseHTML", pick("ParseHTML"), () => "ParseHTML")
console.log("trace:", out)
