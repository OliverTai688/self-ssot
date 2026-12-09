// r26m：/company/operating 瀏覽器端載入量測（Playwright + Performance API + CDP）。只對本機伺服器。
// 用法：tsx scripts/perf/operating-load-browser.mts --url http://127.0.0.1:3211/company/operating --cookie name=value [--runs 3] [--cpu 1] [--net fast]
import { chromium } from "playwright"
const args = Object.fromEntries(process.argv.slice(2).map((a, i, all) => a.startsWith("--") ? [a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : "1"] : null).filter(Boolean) as [string, string][])
const url = new URL(args.url ?? "http://127.0.0.1:3211/company/operating")
if (!["127.0.0.1", "localhost"].includes(url.hostname)) throw new Error("只量本機")
const runs = Number(args.runs ?? 3)
const cpu = Number(args.cpu ?? 1)
const [cookieName, cookieValue] = String(args.cookie ?? "personal_os_demo_email=test%40yzedtech.com").split("=")
const NET: Record<string, { latency: number; downloadThroughput: number; uploadThroughput: number }> = {
  // 家用寬頻到 CDN：RTT 40ms、50 Mbps
  fast: { latency: 40, downloadThroughput: (50 * 1024 * 1024) / 8, uploadThroughput: (20 * 1024 * 1024) / 8 },
  // 行動網路：RTT 150ms、10 Mbps
  mobile: { latency: 150, downloadThroughput: (10 * 1024 * 1024) / 8, uploadThroughput: (5 * 1024 * 1024) / 8 },
}
const browser = await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch())

const INIT = () => {
  const w = window as any
  w.__perf = { longtasks: [] as any[], mount: 0, firstPaintInShadow: 0 }
  new PerformanceObserver(list => { for (const e of list.getEntries()) w.__perf.longtasks.push({ start: e.startTime, dur: e.duration }) }).observe({ type: "longtask", buffered: true })
  const orig = Element.prototype.attachShadow
  Element.prototype.attachShadow = function (init: ShadowRootInit) {
    const sr = orig.call(this, init)
    new MutationObserver(() => {
      const root = sr.querySelector(".v5-root")
      if (root && root.childElementCount > 0 && !w.__perf.mount) {
        w.__perf.mount = performance.now()
        requestAnimationFrame(() => setTimeout(() => { w.__perf.firstPaintInShadow = performance.now() }, 0))
      }
    }).observe(sr, { childList: true, subtree: true })
    return sr
  }
}

type Row = Record<string, number>
const rows: { cold: Row[]; warm: Row[] } = { cold: [], warm: [] }
for (let r = 0; r < runs; r++) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await ctx.addCookies([{ name: cookieName, value: cookieValue, url: url.origin }])
  await ctx.addInitScript(INIT)
  for (const kind of ["cold", "warm"] as const) {
    const page = await ctx.newPage()
    const cdp = await ctx.newCDPSession(page)
    await cdp.send("Performance.enable")
    if (cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu })
    if (args.net && NET[args.net]) { await cdp.send("Network.enable"); await cdp.send("Network.emulateNetworkConditions", { offline: false, ...NET[args.net] }) }
    await page.goto(url.href, { waitUntil: "commit", timeout: 120000 })
    await page.waitForFunction(() => (window as any).__perf?.firstPaintInShadow > 0, null, { timeout: 120000, polling: 50 })
    await page.waitForTimeout(2500)
    const m = await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming
      const res = performance.getEntriesByType("resource") as PerformanceResourceTiming[]
      const js = res.filter(x => x.initiatorType === "script" || x.name.endsWith(".js"))
      const big = js.sort((a, b) => b.decodedBodySize - a.decodedBodySize)[0]
      const p = (window as any).__perf
      const lts = p.longtasks as { start: number; dur: number }[]
      const after = lts.filter(t => t.start + t.dur >= 0)
      const lastLong = after.length ? Math.max(...after.map(t => t.start + t.dur)) : 0
      const tbt = lts.reduce((s, t) => s + Math.max(0, t.dur - 50), 0)
      const longest = lts.reduce((s, t) => Math.max(s, t.dur), 0)
      return {
        ttfb: nav.responseStart, htmlDone: nav.responseEnd, htmlTransfer: nav.transferSize, htmlDecoded: nav.decodedBodySize,
        dcl: nav.domContentLoadedEventEnd, load: nav.loadEventEnd,
        jsTransfer: js.reduce((s, x) => s + x.transferSize, 0), jsDecoded: js.reduce((s, x) => s + x.decodedBodySize, 0),
        bigChunkEnd: big?.responseEnd ?? 0, bigChunkDecoded: big?.decodedBodySize ?? 0,
        mount: p.mount, paint: p.firstPaintInShadow, interactive: Math.max(p.firstPaintInShadow, lastLong),
        tbt, longest, longtasks: lts.length,
      }
    })
    const metrics = Object.fromEntries(((await cdp.send("Performance.getMetrics")).metrics as { name: string; value: number }[]).map(x => [x.name, x.value]))
    rows[kind].push({ ...m, scriptMs: metrics.ScriptDuration * 1000, taskMs: metrics.TaskDuration * 1000, heapMB: metrics.JSHeapUsedSize / 1048576 })
    await page.close()
  }
  await ctx.close()
}
await browser.close()
const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]
const keys = Object.keys(rows.cold[0])
console.log(`runs=${runs} cpu=${cpu}x net=${args.net ?? "none"}  （中位數；ms／bytes）`)
console.log("metric".padEnd(18) + "cold".padStart(12) + "warm".padStart(12))
for (const k of keys) console.log(k.padEnd(18) + med(rows.cold.map(r => r[k])).toFixed(k.includes("MB") ? 1 : 0).padStart(12) + med(rows.warm.map(r => r[k])).toFixed(k.includes("MB") ? 1 : 0).padStart(12))
