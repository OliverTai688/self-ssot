/**
 * 第 19 輪修正（畫面驗證 blocking）：全部記憶表的「改／看來源／更多」與工具庫的「開」在各寬度都點得到。
 *
 *   npx tsx scripts/check-ai-memory-layout.mts --url http://127.0.0.1:3025/company/operating
 *
 * 要一個 DB 模式、負責人登入的伺服器（記憶與工具庫要真資料；mock 登入）。用 Playwright 真的量：
 *   - 1440／1180／1024／820：每一列的動作按鈕在視窗內、也在表格的橫捲容器內，中心點 elementFromPoint 命中那顆按鈕
 *   - 工具庫的「開」開關同樣在視窗與容器內、命中
 *   - 375：兩張表是卡片列（表頭收起），動作與開關一樣點得到
 *   - 工作台裡沒有第二條麵包屑（只留外殼那一條），外殼麵包屑帶著「設定 › 長期記憶」
 * 不在 ops:check（要真的伺服器）；交件前與驗證時手動跑。
 */
import { chromium, type Browser, type Page } from "playwright"

const at = process.argv.indexOf("--url")
const URL_ = at >= 0 ? process.argv[at + 1] : ""
if (!URL_) {
  console.error("缺少 --url")
  process.exit(2)
}
let pass = 0
let fail = 0
function check(label: string, ok: unknown, detail?: unknown) {
  if (ok) pass++
  else fail++
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok || detail === undefined ? "" : "   → " + JSON.stringify(detail).slice(0, 400)}`)
}
async function launch(): Promise<Browser> {
  try {
    return await chromium.launch()
  } catch {
    return await chromium.launch({ channel: "chrome" })
  }
}

/** 在 shadow root 裡量：每個 sel 的元素是否在視窗內、在最近的橫捲容器內、中心點命中自己。 */
async function reach(p: Page, sel: string) {
  return p.evaluate((sel) => {
    const host = [...document.querySelectorAll("*")].find((e) => e.shadowRoot)!
    const sr = host.shadowRoot!
    const vw = innerWidth, vh = innerHeight
    const out: Array<{ ok: boolean; why: string }> = []
    for (const el of [...sr.querySelectorAll(sel)] as HTMLElement[]) {
      const tr = el.closest("tr")
      if (tr) tr.scrollIntoView({ block: "center" })
      const r = el.getBoundingClientRect()
      if (!r.width) { out.push({ ok: false, why: "寬度 0" }); continue }
      const wrap = el.closest(".ssot-tbl-wrap") as HTMLElement | null
      const w = wrap ? wrap.getBoundingClientRect() : { left: 0, right: vw }
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2
      const hit = sr.elementFromPoint(cx, cy)
      const inView = r.left >= 0 && r.right <= vw + 0.5 && r.top >= 0 && r.bottom <= vh
      const inWrap = r.left >= w.left - 0.5 && r.right <= w.right + 0.5
      const hits = !!hit && (hit === el || el.contains(hit))
      out.push({ ok: inView && inWrap && hits, why: `${Math.round(r.left)}-${Math.round(r.right)} 視窗${vw} 容器${Math.round(w.left)}-${Math.round(w.right)} 命中${hits}` })
    }
    return out
  }, sel)
}

async function openAi(p: Page) {
  p.setDefaultTimeout(180000)
  await p.goto(URL_, { waitUntil: "networkidle", timeout: 180000 })
  await p.waitForTimeout(2500)
  // 機器忙的時候頁面晚到：等左軌的 AI 出現再點，點了等 AI 的左樹出現
  const inShadow = (sel: string) => p.waitForFunction((sel) => { const h = [...document.querySelectorAll("*")].find((e) => e.shadowRoot); return !!h && !!h.shadowRoot!.querySelector(sel) }, sel, { timeout: 180000 })
  await inShadow(".rail-i")
  await p.evaluate(() => {
    const sr = [...document.querySelectorAll("*")].find((e) => e.shadowRoot)!.shadowRoot!
    ;([...sr.querySelectorAll(".rail-i")].find((b) => (b.textContent || "").trim().startsWith("AI")) as HTMLElement | undefined)?.click()
  })
  await inShadow(".aw-tree .aw-tr")
  await p.waitForTimeout(2000)
}
async function treeClick(p: Page, label: string, narrow: boolean) {
  void narrow
  await p.evaluate((label) => {
    const sr = [...document.querySelectorAll("*")].find((e) => e.shadowRoot)!.shadowRoot!
    ;([...sr.querySelectorAll(".aw-tr")].find((b) => (b.textContent || "").trim() === label) as HTMLElement | undefined)?.click()
  }, label)
  await p.waitForTimeout(1800)
}

const b = await launch()
for (const w of [1440, 1180, 1024, 820, 375]) {
  const p = await b.newPage({ viewport: { width: w, height: 900 } })
  await openAi(p)
  // 全部記憶表：右側「長期記憶」分頁的「全部記憶」（窄屏右側收起時，按鈕仍在 DOM 裡，直接點）
  for (const step of ["tab", "all"]) {
    await p.evaluate((step) => {
      const sr = [...document.querySelectorAll("*")].find((e) => e.shadowRoot)!.shadowRoot!
      const el = step === "tab" ? ([...sr.querySelectorAll(".aw-stabs button")].find((b) => (b.textContent || "").trim() === "長期記憶") as HTMLElement | undefined) : (sr.querySelector("[data-am-all]") as HTMLElement | null)
      el?.click()
    }, step)
    await p.waitForTimeout(1500)
  }
  await p.locator('[data-ssot-tbl="amMem"] tr.ssot-r').first().waitFor({ state: "attached", timeout: 90000 }).catch(() => undefined)
  const rows = await p.locator('[data-ssot-tbl="amMem"] tr.ssot-r').count()
  check(`${w}：全部記憶表有列`, rows > 0, rows)
  const acts = await reach(p, '[data-ssot-tbl="amMem"] .am-acts button:not([disabled])')
  check(`${w}：每一列的改／看來源／更多都在視窗與容器內、點得到（${acts.length} 顆）`, acts.length >= rows && acts.every((a) => a.ok), acts.filter((a) => !a.ok).slice(0, 3))
  const crumbs = await p.evaluate(() => {
    const sr = [...document.querySelectorAll("*")].find((e) => e.shadowRoot)!.shadowRoot!
    return { inner: sr.querySelectorAll(".aw-crumb").length, shell: (sr.querySelector(".gs-crumb")?.textContent || "").replace(/\s+/g, " ") }
  })
  check(`${w}：只有外殼那一條麵包屑（設定 › 長期記憶）`, crumbs.inner === 0 && /設定\s*›\s*長期記憶/.test(crumbs.shell), crumbs)
  if (w === 375) {
    const head = await p.evaluate(() => {
      const sr = [...document.querySelectorAll("*")].find((e) => e.shadowRoot)!.shadowRoot!
      const th = sr.querySelector('[data-ssot-tbl="amMem"] thead') as HTMLElement | null
      return th ? getComputedStyle(th).display : "none"
    })
    check("375：全部記憶表改成卡片列（表頭收起）", head === "none", head)
  }
  await treeClick(p, "工具庫", w <= 760)
  await p.locator('[data-ssot-tbl="amLib"] [data-am-org]').first().waitFor({ state: "attached", timeout: 90000 }).catch(() => undefined)
  const ons = await reach(p, '[data-ssot-tbl="amLib"] [data-am-org]')
  check(`${w}：工具庫每一組的「開」都在視窗與容器內、點得到（${ons.length} 顆）`, ons.length >= 3 && ons.every((a) => a.ok), ons.filter((a) => !a.ok).slice(0, 3))
  await p.close()
}
await b.close()
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
