// r26m：載入期間 CPU profile，依檔案／函式彙總 self time 與「mountV5 底下的總時間」。只對本機。
import { chromium } from "playwright"
const url = process.argv[2] ?? "http://127.0.0.1:3211/company/operating"
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(url)) throw new Error("只量本機")
const browser = await chromium.launch({ channel: "chrome" })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
await ctx.addCookies([{ name: "personal_os_demo_email", value: "test%40yzedtech.com", url: new URL(url).origin }])
const page = await ctx.newPage()
const cdp = await ctx.newCDPSession(page)
await cdp.send("Profiler.enable")
await cdp.send("Profiler.setSamplingInterval", { interval: 100 })
await cdp.send("Profiler.start")
await page.goto(url, { waitUntil: "load", timeout: 120000 })
await page.waitForTimeout(3000)
const { profile } = (await cdp.send("Profiler.stop")) as any
await browser.close()
const nodes = new Map<number, any>(profile.nodes.map((n: any) => [n.id, n]))
const parent = new Map<number, number>()
for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id)
const self = new Map<number, number>()
for (let i = 0; i < profile.samples.length; i++) self.set(profile.samples[i], (self.get(profile.samples[i]) ?? 0) + (profile.timeDeltas[i] ?? 0))
const byFile = new Map<string, number>(), byFn = new Map<string, number>()
let underMount = 0, underRsc = 0
const ancestorIs = (id: number, pred: (n: any) => boolean) => { let cur: number | undefined = id; while (cur !== undefined) { if (pred(nodes.get(cur))) return true; cur = parent.get(cur) } return false }
for (const [id, us] of self) {
  const n = nodes.get(id); const f = n.callFrame
  const file = (f.url || "(native/" + f.functionName + ")").split("/").pop()
  byFile.set(file, (byFile.get(file) ?? 0) + us)
  const fn = `${file}:${f.functionName || "(anon)"}:${f.lineNumber}`
  byFn.set(fn, (byFn.get(fn) ?? 0) + us)
  if (ancestorIs(id, x => x.callFrame.functionName === "mountV5")) underMount += us
  if (ancestorIs(id, x => /JSON\.parse|parse$/.test(x.callFrame.functionName) && !x.callFrame.url)) underRsc += us
}
const top = (m: Map<string, number>, k: number) => [...m].sort((a, b) => b[1] - a[1]).slice(0, k).map(([n, us]) => `  ${(us / 1000).toFixed(1).padStart(8)}ms  ${n}`).join("\n")
console.log("self time by file:\n" + top(byFile, 10))
console.log("self time by function:\n" + top(byFn, 20))
console.log(`mountV5 底下合計 ${(underMount / 1000).toFixed(1)}ms；JSON.parse 類 ${(underRsc / 1000).toFixed(1)}ms`)
