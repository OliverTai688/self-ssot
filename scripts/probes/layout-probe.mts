/**
 * 版面探針（品質探針 3/4）。
 *
 * 對任一示範站（--url，例如 http://127.0.0.1:3013/company/operating）用 Playwright 跑：
 *   - 六個模組（左軌每一項）的首頁，與每個模組第一個有表格的分頁（「主要表格頁」）；
 *   - 寬度 1440、1180、1024、820、375；
 *   - 表格頁點第一列：右側檢查器（停靠的 #drawer，或 1280 以下頁內的 aside.ssot-insp）打得開的話，「開」與「不開」各跑一次。
 *
 * 找三種問題：
 *   narrow   有文字、可見寬度 < 40px，而且被擠到（寬度 0、換成多行、或字被截）——欄寬變 0、一字一行。
 *   clipped  文字被截（overflow 隱藏或 ellipsis）而且自己與上三層都沒有 title／aria-label／data-tip 補救。
 *   button   主要按鈕（.btn.pri 等）捲到看得見的位置後仍在視窗外，或中心點被別的元素蓋住（elementFromPoint）；
 *            手機底部分頁（.g22-tabs）的每一顆按鈕中心點被蓋住也算（26i fix2：底部抽屜不得蓋住換模組的路）。
 * narrow、button、表格裡（td/th）的 clipped 是「嚴重」；其餘 clipped 是「注意」。
 *
 * 基準檔 scripts/probes/layout-baseline.json：main 的示範站上既有的問題。只有**新增**的嚴重問題才 FAIL。
 *
 * 用法：
 *   pnpm ops:probes:layout -- --url http://127.0.0.1:3013/company/operating
 *        [--widths 1440,1180] [--modules 日誌,金流] [--json <檔>] [--write-baseline] [--strict] [--shots <目錄>]
 *        [--actor member]  ← 共用帳號的示範站：每次載入後用帳號選單「用 X 的視角看」切成成員再量（26i fix3；26l 起不比名字，lily 同義；給名字則另外比對）
 * Playwright 快取的瀏覽器不在時自動改用系統 Chrome。
 */
import fs from "node:fs"
import path from "node:path"

import { chromium, type Browser, type Page } from "playwright"

import { REPO_ROOT, parseArgs } from "./probe-env.mjs"

const args = parseArgs()
const URL_ = String(args.url ?? "")
if (!URL_) {
  console.error("缺少 --url（示範站的 /company/operating 網址）")
  process.exit(2)
}
const WIDTHS = String(args.widths ?? "1440,1180,1024,820,375").split(",").map((w) => Number(w.trim())).filter(Boolean)
const ONLY_MODULES = typeof args.modules === "string" ? args.modules.split(",") : null
const HEIGHT = 900
const ACTOR = typeof args.actor === "string" ? args.actor : ""
const BASELINE = path.join(REPO_ROOT, "scripts/probes/layout-baseline.json")

type Issue = { kind: "narrow" | "clipped" | "button"; severe: boolean; sig: string; detail: string }
type Found = Issue & { page: string; width: number; insp: "closed" | "open"; key: string; count: number }

async function launch(): Promise<Browser> {
  try {
    return await chromium.launch()
  } catch {
    return await chromium.launch({ channel: "chrome" })
  }
}

/** 在頁面裡執行：找出這個畫面的版面問題。只看 v5 的 shadow root（沒有就看 document）。 */
function detect(): Issue[] {
  const host = [...document.querySelectorAll("*")].find((e) => e.shadowRoot && e.shadowRoot.querySelector(".rail-i"))
  const root: Document | ShadowRoot = host?.shadowRoot ?? document
  const W = window.innerWidth
  const H = window.innerHeight
  const issues: Issue[] = []
  const STATE = new Set(["on", "sel", "active", "hover", "open", "focus", "cur", "now", "today", "is-on", "selected"])
  const sigOf = (el: Element) => {
    const parts: string[] = []
    let cur: Element | null = el
    for (let i = 0; i < 3 && cur && cur !== (root as unknown as Element); i++) {
      const cls = [...cur.classList].filter((c) => !STATE.has(c) && !/\d{3,}/.test(c)).sort().slice(0, 3)
      parts.unshift(cur.tagName.toLowerCase() + (cls.length ? "." + cls.join(".") : ""))
      cur = cur.parentElement
    }
    return parts.join(">")
  }
  const norm = (t: string) => t.replace(/\s+/g, " ").trim().replace(/\d+/g, "#").slice(0, 16) // 連續數字收成一個 #：照真實時鐘算的「已 N 小時」位數變了，簽章也不變
  const ownText = (el: Element) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent || "").join("").replace(/\s+/g, " ").trim()
  const hidden = (el: Element) => !!el.closest("[hidden],[inert],[aria-hidden='true'],template,svg,style,script") || !!el.closest("#drawer:not(.on):not(.gs-docked)")
  const remedied = (el: Element) => {
    let cur: Element | null = el
    for (let i = 0; i < 4 && cur; i++) {
      if (cur.getAttribute("title") || cur.getAttribute("aria-label") || cur.getAttribute("data-tip") || cur.getAttribute("data-tooltip") || cur.getAttribute("data-title")) return true
      cur = cur.parentElement
    }
    return false
  }
  for (const el of root.querySelectorAll("*")) {
    if (hidden(el)) continue
    const tag = el.tagName
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "OPTION") continue
    const text = ownText(el)
    if (!text) continue
    const rects = el.getClientRects()
    if (!rects.length) continue
    const cs = getComputedStyle(el)
    if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0) continue
    const r = el.getBoundingClientRect()
    if (r.right < 0 || r.left > W || r.bottom < -H || r.top > H * 3) continue
    if (r.width <= 1 && r.height <= 1) continue // sr-only
    const he = el as HTMLElement
    const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.3 || 16
    const lines = Math.round(r.height / lh)
    const clippedX = he.scrollWidth > he.clientWidth + 1 && he.clientWidth > 0
    // narrow：可見寬度 < 40px，而且被擠到（寬 0、兩行以上、或字被截）
    if ([...text].length >= 2 && r.width < 40 && cs.display !== "inline" && (r.width < 1 || lines >= 2 || clippedX)) {
      issues.push({ kind: "narrow", severe: true, sig: `${sigOf(el)} "${norm(text)}"`, detail: `寬 ${r.width.toFixed(1)}px、${lines} 行：「${text.slice(0, 24)}」` })
      continue
    }
    // clipped：字被截而且沒有補救
    const cuts = cs.overflowX === "hidden" || cs.overflowX === "clip" || cs.textOverflow === "ellipsis" || cs.overflow === "hidden"
    const clippedY = cs.webkitLineClamp !== "none" && cs.webkitLineClamp !== "" && he.scrollHeight > he.clientHeight + 1
    if (cuts && (clippedX || clippedY) && !remedied(el)) {
      // 資料表格（.ssot-tbl／role=grid）裡的字被截是嚴重（金額、日期變「−6,8…」）；日曆格、卡片預覽只算注意
      const inTable = !!el.closest("td,th") && !!el.closest("table.ssot-tbl,table[role='grid'],table.tbl")
      issues.push({ kind: "clipped", severe: inTable, sig: `${sigOf(el)} "${norm(text)}"`, detail: `${clippedX ? `需要 ${he.scrollWidth}px、只有 ${he.clientWidth}px` : "多行被截"}：「${text.slice(0, 24)}」` })
    }
  }
  // 主要按鈕
  const primaries = [...root.querySelectorAll(".btn.pri, .gs-al-b.pri, button.pri")].filter((b) => !hidden(b) && b.getClientRects().length && !(b as HTMLButtonElement).disabled)
  for (const b of primaries) {
    const cs = getComputedStyle(b)
    if (cs.visibility === "hidden" || Number(cs.opacity) === 0) continue
    ;(b as HTMLElement).scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" as ScrollBehavior })
    const r = b.getBoundingClientRect()
    if (r.width < 1 || r.height < 1) continue
    const label = (b.textContent || b.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 20)
    const sig = `${sigOf(b)} "${norm(label)}"`
    if (r.left < -1 || r.right > W + 1 || r.top < -1 || r.bottom > H + 1) {
      issues.push({ kind: "button", severe: true, sig, detail: `「${label}」在視窗外（${Math.round(r.left)},${Math.round(r.top)}～${Math.round(r.right)},${Math.round(r.bottom)}，視窗 ${W}×${H}）` })
      continue
    }
    const cx = r.left + r.width / 2
    const cy = r.top + r.height / 2
    const hit = (root as ShadowRoot).elementFromPoint ? (root as ShadowRoot).elementFromPoint(cx, cy) : document.elementFromPoint(cx, cy)
    if (hit && hit !== b && !b.contains(hit)) {
      const by = `${hit.tagName.toLowerCase()}${hit.id ? "#" + hit.id : ""}${[...hit.classList].slice(0, 2).map((c) => "." + c).join("")}`
      issues.push({ kind: "button", severe: true, sig, detail: `「${label}」被 ${by} 蓋住` })
    }
  }
  // 手機底部分頁：看得到的話，每一顆的中心點都要點得到它自己
  for (const t of root.querySelectorAll(".g22-tabs .g22-t")) {
    if (hidden(t) || !t.getClientRects().length) continue
    const r = t.getBoundingClientRect()
    if (r.width < 1 || r.height < 1 || getComputedStyle(t).visibility === "hidden") continue
    const hit = (root as ShadowRoot).elementFromPoint ? (root as ShadowRoot).elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null
    // next dev 的開發指示器（nextjs-portal，正式站沒有）不算
    if (hit && hit !== t && !t.contains(hit) && hit.tagName !== "NEXTJS-PORTAL") {
      const label = (t.textContent || "").replace(/\s+/g, "").replace(/\d+$/, "")
      const by = `${hit.tagName.toLowerCase()}${hit.id ? "#" + hit.id : ""}${[...hit.classList].slice(0, 2).map((c) => "." + c).join("")}`
      issues.push({ kind: "button", severe: true, sig: `${sigOf(t)} "${norm(label)}"`, detail: `底部分頁「${label}」被 ${by} 蓋住` })
    }
  }
  return issues
}

const inRoot = <T,>(page: Page, fn: string, arg?: unknown) =>
  page.evaluate(
    ([body, a]) => {
      const host = [...document.querySelectorAll("*")].find((e) => e.shadowRoot && e.shadowRoot.querySelector(".rail-i"))
      const r = (host?.shadowRoot ?? document) as ShadowRoot
      return new Function("r", "a", body)(r, a)
    },
    [fn, arg] as const,
  ) as Promise<T>

const clean = (t: string) => t.replace(/\d+/g, "").replace(/\s+/g, "").trim()

async function settle(page: Page) {
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {})
  // 等動畫與重畫：連續兩次量到的 DOM 大小一樣就算穩定（不用固定延遲）
  let last = -1
  for (let i = 0; i < 20; i++) {
    const n = await inRoot<number>(page, "return r.querySelectorAll('*').length")
    if (n === last) break
    last = n
    await page.waitForTimeout(150)
  }
}

/**
 * 共用帳號切成成員的視角（帳號選單「用 X 的視角看」）；找不到就中止，免得用錯身分量出假的 PASS。
 * 第 26l 輪：成員改用席位的顯示名稱，不再一律叫「Lily」——`--actor lily`／`--actor member` 不比名字，
 * 直接按帳號選單裡唯一的切換鈕，切完以角色（右下帳號鈕顯示「員工」）確認；給其他值時另外要求按鈕上有那個名字。
 */
async function switchActor(page: Page) {
  const byName = ACTOR !== "lily" && ACTOR !== "member" ? ACTOR : ""
  await inRoot(page, "r.querySelector('#userBtn')?.click()")
  await page.waitForTimeout(250)
  await inRoot<boolean>(page, "const b = [...r.querySelectorAll('.acct-i')].find((x) => /用 .+ 的視角看/.test(x.textContent || '') && (!a || (x.textContent || '').includes(a))); if (!b) return false; b.click(); return true", byName)
  await settle(page)
  const ok = await inRoot<boolean>(page, "const t = r.querySelector('#userBtn')?.textContent || ''; return /員工|成員/.test(t) && (!a || t.includes(a))", byName)
  if (!ok) throw new Error(`切不到成員視角${byName ? "「" + byName + "」" : ""}（--actor 要對共用帳號的示範站跑）`)
}

async function main() {
  const browser = await launch()
  const found: Found[] = []
  const pagesSeen = new Set<string>()
  const runs: string[] = []
  const shotsDir = typeof args.shots === "string" ? args.shots : ""
  if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true })
  try {
    for (const width of WIDTHS) {
      const ctx = await browser.newContext({ viewport: { width, height: HEIGHT }, deviceScaleFactor: 1 })
      // tsx（esbuild keepNames）會在函式裡插 __name(...)；頁面裡沒有這個全域，補一個空的。
      await ctx.addInitScript({ content: "window.__name = (f) => f" })
      const page = await ctx.newPage()
      await page.goto(URL_, { waitUntil: "domcontentloaded", timeout: 180_000 })
      await page.waitForFunction(() => [...document.querySelectorAll("*")].some((e) => e.shadowRoot && e.shadowRoot.querySelector(".rail-i")), null, { timeout: 120_000 })
      const modules = await inRoot<string[]>(page, "return [...r.querySelectorAll('.rail-i')].map((e) => e.textContent || '')")
      for (let m = 0; m < modules.length; m++) {
        const mod = clean(modules[m])
        if (ONLY_MODULES && !ONLY_MODULES.includes(mod)) continue
        // 每個模組從乾淨的狀態開始
        await page.goto(URL_, { waitUntil: "domcontentloaded", timeout: 180_000 })
        await page.waitForFunction(() => [...document.querySelectorAll("*")].some((e) => e.shadowRoot && e.shadowRoot.querySelector(".rail-i")), null, { timeout: 120_000 })
        if (ACTOR) await switchActor(page)
        await inRoot(page, "r.querySelectorAll('.rail-i')[a].click()", m)
        await settle(page)
        const tabs = await inRoot<string[]>(page, "return [...r.querySelectorAll('#tabs .tab')].map((e) => e.textContent || '')")
        const homeTab = await inRoot<string>(page, "return (r.querySelector('#tabs .tab.on') || r.querySelector('#tabs .tab'))?.textContent || ''")
        const run = async (label: string, insp: "closed" | "open") => {
          const pageKey = `${mod}/${clean(label) || "首頁"}`
          pagesSeen.add(pageKey)
          runs.push(`${pageKey}@${width}${insp === "open" ? "＋檢查器" : ""}`)
          const issues = await page.evaluate(detect)
          if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `${pageKey.replace(/\//g, "_")}-${width}-${insp}.png`) })
          const byKey = new Map<string, Found>()
          for (const i of issues) {
            const key = `${pageKey}|${width}|${insp}|${i.kind}|${i.sig}`
            const prev = byKey.get(key)
            if (prev) prev.count++
            else byKey.set(key, { ...i, page: pageKey, width, insp, key, count: 1 })
          }
          found.push(...byKey.values())
        }
        await run(homeTab, "closed")
        // 主要表格頁：第一個有表格的分頁（首頁本身有表格就是它）
        // 先找資料表格（.ssot-tbl 有資料列），沒有才退回任何有列的表格（日曆之類的版面表格不算主要表格）
        let tableTab = -1
        let anyTable = -1
        for (let t = 0; t < tabs.length; t++) {
          await inRoot(page, "r.querySelectorAll('#tabs .tab')[a]?.click()", t)
          await settle(page)
          if (await inRoot<boolean>(page, "return [...r.querySelectorAll('#inner table.ssot-tbl tbody tr')].some((tr) => !tr.querySelector('td[colspan]'))")) {
            tableTab = t
            break
          }
          if (anyTable < 0 && (await inRoot<boolean>(page, "return !!r.querySelector('#inner table tbody tr')"))) anyTable = t
        }
        if (tableTab < 0) tableTab = anyTable
        if (tableTab >= 0) {
          await inRoot(page, "r.querySelectorAll('#tabs .tab')[a]?.click()", tableTab)
          await settle(page)
        }
        if (tableTab < 0) continue
        const tableLabel = tabs[tableTab]
        if (clean(tableLabel) !== clean(homeTab)) await run(tableLabel, "closed")
        // 右側檢查器：點第一列，打得開才跑「開」
        // 資料列（跳過分組標題列），點勾選框以外的格；用真的滑鼠點，跟使用者一樣
        const at = await inRoot<{ x: number; y: number } | null>(
          page,
          "const row = r.querySelector('#inner table tbody tr[data-ssot-key]') || [...r.querySelectorAll('#inner table tbody tr')].find((tr) => !tr.querySelector('td[colspan]')); const td = row && (row.querySelector('td:not(.ssot-d-pick)') || row); if (!td) return null; td.scrollIntoView({ block: 'center' }); const b = td.getBoundingClientRect(); return { x: b.x + Math.min(b.width / 2, 40), y: b.y + b.height / 2 }",
        )
        if (!at) continue
        await page.mouse.click(at.x, at.y)
        await settle(page)
        const open = await inRoot<boolean>(page, "const d = r.querySelector('#drawer'); const side = r.querySelector('aside.ssot-insp'); return (!!d && (d.classList.contains('on') || d.classList.contains('gs-docked'))) || (!!side && side.getClientRects().length > 0)")
        if (open) await run(tableLabel, "open")
      }
      await ctx.close()
    }
  } finally {
    await browser.close()
  }

  // ---- 基準與報表 ----
  const severe = found.filter((f) => f.severe)
  if (args["write-baseline"]) {
    const entries = found.map((f) => ({ key: f.key, severe: f.severe, detail: f.detail, count: f.count })).sort((a, b) => a.key.localeCompare(b.key))
    fs.writeFileSync(BASELINE, JSON.stringify({ note: "main 示範站上既有的版面問題（嚴重＋注意）。修好後移除；新增的問題不得加進來。", url: URL_, generatedAt: new Date().toISOString(), widths: WIDTHS, entries }, null, 2) + "\n")
    console.log(`寫入基準檔 ${path.relative(REPO_ROOT, BASELINE)}：${entries.length} 筆（嚴重 ${severe.length}）`)
  }
  const known = new Set<string>(fs.existsSync(BASELINE) ? (JSON.parse(fs.readFileSync(BASELINE, "utf8")).entries as Array<{ key: string }>).map((e) => e.key) : [])
  const fresh = found.filter((f) => !known.has(f.key))
  const freshSevere = fresh.filter((f) => f.severe)
  const gone = [...known].filter((k) => !found.some((f) => f.key === k) && WIDTHS.some((w) => k.includes(`|${w}|`)))

  console.log(`\n版面探針  ${URL_}\n頁面 ${pagesSeen.size}：${[...pagesSeen].join("、")}\n寬度 ${WIDTHS.join("、")}；量測 ${runs.length} 次（開檢查器 ${runs.filter((r) => r.includes("＋檢查器")).length} 次）`)
  const summary = (list: Found[]) => `narrow ${list.filter((f) => f.kind === "narrow").length}、clipped ${list.filter((f) => f.kind === "clipped").length}、button ${list.filter((f) => f.kind === "button").length}`
  console.log(`\n全部問題 ${found.length}（${summary(found)}）；基準檔既有 ${found.length - fresh.length}；新增 ${fresh.length}（嚴重 ${freshSevere.length}）`)
  if (fresh.length) {
    console.log("\n新增：")
    for (const f of fresh.sort((a, b) => Number(b.severe) - Number(a.severe))) console.log(`  ${f.severe ? "FAIL" : "注意"} [${f.kind}] ${f.page} @${f.width}${f.insp === "open" ? "＋檢查器" : ""}  ${f.detail}${f.count > 1 ? `（同樣 ${f.count} 處）` : ""}\n        ${f.sig}`)
  }
  if (gone.length) console.log(`\n基準檔裡已經不再出現 ${gone.length} 筆（修好了，可以從基準檔移除）`)
  if (typeof args.json === "string") fs.writeFileSync(args.json, JSON.stringify({ url: URL_, widths: WIDTHS, pages: [...pagesSeen], runs, found, fresh: fresh.map((f) => f.key), gone }, null, 2))
  const fail = args.strict ? severe.length > 0 : freshSevere.length > 0
  console.log(`\nLAYOUT: ${fail ? "FAIL" : "PASS"}`)
  process.exitCode = fail ? 1 : 0
}

main().catch((error) => {
  console.error("版面探針執行失敗：", error)
  process.exitCode = 2
})
