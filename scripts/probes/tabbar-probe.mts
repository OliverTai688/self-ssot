/**
 * 手機底部分頁探針（26i fix2）：375 寬，負責人與成員，每個模組，底部分頁每一顆按鈕的中心點
 * 用 elementFromPoint 點下去要命中它自己——任何底部抽屜（實況收合條、模組檢查器、#drawer）都不得蓋住換模組的路。
 *
 * 對示範站（showcase）跑；成員用帳號選單「用 Lily 的視角看」（共用帳號）切過去。
 * 每個模組都從底部分頁點進去（不是左軌），再加有底部列／浮鈕的頁與抽屜情境：
 *   營運「今天」（實況收合條）、金流「收件匣」（#fcDock 相簿＋拍照，約 1.5 秒後才出現）、「我的報帳」、負責人「帳本」、
 *   「打開設定」「用 × 關掉設定」「設定開著時點另一個分頁（真的滑鼠點一下就要切過去）」。
 *   - 每個情境先等畫面穩定（至少 2 秒、等已知的延遲元素、連續兩次量到的版面一樣）再量；
 *   - 每一顆分頁的中心點命中自己；亮起的分頁＝目前的模組（設定開著時是「設定」）。
 * fix3 起抓漏範圍：任何 position:fixed 貼底的東西（fc-dock、浮鈕、toast、sheet）蓋到分頁列都會在這裡 FAIL。
 *
 * 用法：pnpm ops:probes:tabbar -- --url http://127.0.0.1:3171/company/operating [--shots <目錄>]
 * 結束碼：0 PASS、1 FAIL、2 無法執行。
 */
import fs from "node:fs"
import path from "node:path"

import { chromium, type Browser, type Page } from "playwright"

import { parseArgs } from "./probe-env.mjs"

const args = parseArgs()
const URL_ = String(args.url ?? "")
if (!URL_) {
  console.error("缺少 --url（示範站的 /company/operating 網址）")
  process.exit(2)
}
const shots = typeof args.shots === "string" ? args.shots : ""
if (shots) fs.mkdirSync(shots, { recursive: true })

async function launch(): Promise<Browser> {
  try {
    return await chromium.launch()
  } catch {
    return await chromium.launch({ channel: "chrome" })
  }
}
const inRoot = <T,>(page: Page, body: string, arg?: unknown) =>
  page.evaluate(
    ([b, a]) => {
      const host = [...document.querySelectorAll("*")].find((e) => e.shadowRoot && e.shadowRoot.querySelector(".rail-i"))
      return new Function("r", "a", b)(host?.shadowRoot ?? document, a)
    },
    [body, arg] as const,
  ) as Promise<T>

/** 等畫面穩定：至少 minMs；有指定延遲元素就等它出現（最多 6 秒）；再等連續兩次量到的「元素數＋底部固定元素的位置」一樣。 */
async function settle(page: Page, minMs = 2000, waitFor = "") {
  await page.waitForTimeout(minMs)
  if (waitFor) await page.waitForFunction((sel) => [...document.querySelectorAll("*")].some((e) => e.shadowRoot && e.shadowRoot.querySelector(sel)), waitFor, { timeout: 6000 }).catch(() => {})
  let last = ""
  for (let i = 0; i < 30; i++) {
    const now = await inRoot<string>(page, "const fx = [...r.querySelectorAll('*')].filter((e) => { const s = getComputedStyle(e); return s.position === 'fixed' && e.getClientRects().length }).map((e) => { const b = e.getBoundingClientRect(); return Math.round(b.top) + ',' + Math.round(b.bottom) }).join(';'); return r.querySelectorAll('*').length + '|' + fx")
    if (now === last) break
    last = now
    await page.waitForTimeout(250)
  }
}

type Probe = { tabs: Array<{ wb: string; label: string; hitSelf: boolean; by: string }>; on: string[] }
const PROBE = `
  const out = { tabs: [], on: [] }
  for (const t of r.querySelectorAll('.g22-tabs .g22-t')) {
    const b = t.getBoundingClientRect()
    if (!t.getClientRects().length || b.width < 1) continue
    const hit = r.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)
    // next dev 的開發指示器（nextjs-portal，在 shadow root 外、正式站沒有）不算
    const ok = !!hit && (hit === t || t.contains(hit) || hit.tagName === 'NEXTJS-PORTAL')
    out.tabs.push({ wb: t.dataset.g22Tab, label: (t.textContent || '').replace(/\\s+/g, '').replace(/\\d+$/, ''), hitSelf: ok, by: ok || !hit ? '' : hit.tagName.toLowerCase() + (hit.id ? '#' + hit.id : '') + [...hit.classList].slice(0, 2).map((c) => '.' + c).join('') })
    if (t.classList.contains('on')) out.on.push(t.dataset.g22Tab)
  }
  return out`

async function main() {
  const browser = await launch()
  const fails: string[] = []
  let cases = 0
  try {
    for (const role of ["owner", "member"] as const) {
      const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
      await ctx.addInitScript({ content: "window.__name = (f) => f" })
      const page = await ctx.newPage()
      await page.goto(URL_, { waitUntil: "domcontentloaded", timeout: 180_000 })
      await page.waitForFunction(() => [...document.querySelectorAll("*")].some((e) => e.shadowRoot && e.shadowRoot.querySelector(".g22-tabs .g22-t")), null, { timeout: 120_000 })
      await settle(page)
      if (role === "member") {
        await inRoot(page, "r.querySelector('#userBtn')?.click()")
        await page.waitForTimeout(300)
        const switched = await inRoot<boolean>(page, "const b = [...r.querySelectorAll('.acct-i')].find((x) => /用 Lily 的視角看/.test(x.textContent || '')); if (!b) return false; b.click(); return true")
        await settle(page)
        if (!switched) {
          console.error("成員視角：帳號選單沒有「用 Lily 的視角看」（這個探針要對共用帳號的示範站跑）")
          process.exitCode = 2
          return
        }
      }
      const node = async (sel: string, waitFor = "") => {
        await inRoot(page, "r.querySelector(a)?.click()", sel)
        await settle(page, 2000, waitFor)
      }
      const check = async (name: string, expectOn: string) => {
        cases++
        const p = await inRoot<Probe>(page, PROBE)
        if (shots) await page.screenshot({ path: path.join(shots, `tabbar-${role}-${name}.png`) })
        if (!p.tabs.length) fails.push(`${role} ${name}：看不到底部分頁`)
        for (const t of p.tabs) if (!t.hitSelf) fails.push(`${role} ${name}：底部分頁「${t.label}」被 ${t.by} 蓋住`)
        if (expectOn && p.on.join(",") !== expectOn) fails.push(`${role} ${name}：亮起的分頁是「${p.on.join(",") || "沒有"}」，應該是 ${expectOn}`)
        console.log(`${role.padEnd(6)} ${name.padEnd(14)} ${p.tabs.map((t) => (t.hitSelf ? "" : "✗") + t.label).join(" ")}  亮：${p.on.join(",")}`)
      }
      const wbs = await inRoot<string[]>(page, "return [...r.querySelectorAll('.g22-tabs [data-g22-tab]')].map((b) => b.dataset.g22Tab)")
      for (const wb of wbs.filter((w) => w !== "settings" && w !== "journal")) {
        await inRoot(page, "r.querySelector('[data-g22-tab=\"' + a + '\"]')?.click()", wb)
        await settle(page)
        await check(wb, wb)
        if (wb === "operating") {
          // 營運「今天」：實況欄（手機是底部收合條）
          await node('[data-om-node="today"]')
          await check("operating-today", "operating")
        }
        if (wb === "money") {
          // 收單面：#fcDock（從相簿選多張＋拍照）約 1.5 秒後才掛上；我的報帳；負責人另外量帳本
          await node('[data-cf-node="inbox"]', "#fcDock")
          await check("money-inbox", "money")
          await node('[data-cf-node="mine"]')
          await check("money-mine", "money")
          if (role === "owner") {
            await node('[data-cf-node="ledger"]')
            await check("money-ledger", "money")
          }
        }
      }
      // 設定：打開時亮「設定」；關掉後回到目前的模組
      await inRoot(page, "r.querySelector('[data-g22-tab=\"project\"]')?.click()")
      await settle(page)
      await inRoot(page, "r.querySelector('[data-g22-tab=\"settings\"]')?.click()")
      await settle(page)
      await check("settings-open", "settings")
      await inRoot(page, "(r.querySelector('#drawer .dr-top button[title^=\"關閉\"]') || {}).click?.()")
      await settle(page)
      await check("settings-closed", "project")
      // 設定開著時，用真的滑鼠點「AI」一下：就要關掉設定並切到 AI（不能要點兩次）
      await inRoot(page, "r.querySelector('[data-g22-tab=\"settings\"]')?.click()")
      await settle(page)
      const at = await inRoot<{ x: number; y: number } | null>(page, "const b = r.querySelector('[data-g22-tab=\"ai\"]'); if (!b) return null; const q = b.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2 }")
      if (at) {
        await page.mouse.click(at.x, at.y)
        await settle(page)
        cases++
        const st = await inRoot<{ drawer: boolean; on: string }>(page, "return { drawer: !!r.querySelector('#drawer.on'), on: [...r.querySelectorAll('.g22-tabs .on')].map((b) => b.dataset.g22Tab).join(',') }")
        if (st.drawer || st.on !== "ai") fails.push(`${role} settings→ai：設定開著點「AI」一下沒有切過去（抽屜${st.drawer ? "還開著" : "關了"}、亮：${st.on || "沒有"}）`)
        console.log(`${role.padEnd(6)} settings→ai    ${st.drawer || st.on !== "ai" ? "✗" : ""}抽屜${st.drawer ? "開" : "關"}、亮：${st.on}`)
        await check("ai-after-settings", "ai")
      }
      // 日誌照 J-17 有自己的底部列（全域分頁收起），只確認進得去
      await inRoot(page, "r.querySelector('[data-g22-tab=\"journal\"]')?.click()")
      await settle(page)
      const jx = await inRoot<boolean>(page, "return !!r.querySelector('.jx-mob')")
      cases++
      if (!jx) fails.push(`${role} journal：日誌沒有進到手機日誌（J-17）`)
      console.log(`${role.padEnd(6)} journal        ${jx ? "日誌（J-17 自己的底部列）" : "✗ 沒進到日誌"}`)
      await ctx.close()
    }
  } finally {
    await browser.close()
  }
  console.log(`\n情境 ${cases}；問題 ${fails.length}`)
  for (const f of fails) console.log("  FAIL " + f)
  console.log(`\nTABBAR: ${fails.length ? "FAIL" : "PASS"}`)
  process.exitCode = fails.length ? 1 : 0
}

main().catch((error) => {
  console.error("底部分頁探針執行失敗：", error)
  process.exitCode = 2
})
