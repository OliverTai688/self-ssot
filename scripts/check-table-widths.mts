/* ==================================================================
   表格欄寬檢查（工具輪：共用表格欄寬規則）

   第 7、10、11、14 輪的驗證都抓到同一類問題：右側檢查器開著時，中等寬度下
   表格的主要欄被擠成 0、文字一字一行、末欄被裁。這支檢查用真的瀏覽器量：

     1440／1180／1024／820 四個寬度 × 日誌、營運、專案、金流、訊號每一個左側節點（或分頁）
     × 「剛進來」與「點了第一列（檢查器打開）」兩種狀態，
     畫面上每一張 table.ssot-tbl 的主要欄都要 ≥ 120px、看得到；其他內容欄（沒有固定寬度、不是
     序號／日期／金額／狀態這類短欄）也要 ≥ 120px，格子裡被截斷的字不能被擠到 < 60px。

   主要欄：th[data-primary]（ssotTable／ssotFit 標的）；舊版沒有這個標記時，用同一套規則推：
     第一個沒有固定寬度的文字欄 → 第一個沒有固定寬度的 text／html／note／tags 欄
     → （模組自己組的表）第一個沒有固定寬度、不是數字欄、表頭有字的欄。

   用法：
     tsx scripts/check-table-widths.mts http://127.0.0.1:3017/company/operating [1440,1180,1024,820]
     （或 TABLE_WIDTHS_URL=…）示範站要先用 start-yuanzhan-ui-preview.mjs --sync 同步。
   沒給網址就 SKIP（不算失敗），這樣放進 ops:check 也不會因為沒起示範站而壞。
   ================================================================== */
import fs from 'node:fs'

const url = process.argv[2] || process.env.TABLE_WIDTHS_URL || ''
const widths = (process.argv[3] || '1440,1180,1024,820').split(',').map(Number).filter(Boolean)
const MIN = 120
// TABLE_WIDTHS_ONLY=日誌,專案檔案 之類：只跑這幾個（除錯用；預設全部）
const ONLY = (process.env.TABLE_WIDTHS_ONLY || '').split(',').filter(Boolean)
const MODULES = ['日誌', '營運', '專案', '金流', '訊號'].filter((m) => !ONLY.length || ONLY.includes(m))
const FILES = !ONLY.length || ONLY.includes('專案檔案')

if (!url) {
  console.log('SKIP  表格欄寬（沒有給示範站網址；用法見檔頭）')
  process.exit(0)
}

const { chromium } = await import('playwright')
const chrome = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => fs.existsSync(p))
const browser = await chromium.launch(chrome ? { executablePath: chrome, headless: true } : { headless: true })

/** 模組自己組的表：這些表頭是序號、日期、金額、狀態之類的短欄，不會是主要欄（跟 ssot-ui 的 SSOT_FIT_META 同一份）。 */
const META = '/^(#|列|No\\.?|日期|時間|期限|到期|金額|含稅|未稅|狀態|結果|方向|號碼|型別|類別|種類|進度)$/'

/** 在 shadow root 裡量畫面上每一張 ssot-tbl 的主要欄。
 *  寫成字串交給瀏覽器跑：tsx 編譯過的函式會帶 __name 之類的輔助函式，瀏覽器裡沒有。 */
const PROBE = `((min) => {
  const host = [...document.querySelectorAll('*')].find((e) => e.shadowRoot)
  const sr = (host && host.shadowRoot) || document
  const out = { tables: 0, bad: [], narrowest: null, seen: [] }
  const META = ${META}
  const widthStyled = (el) => !!el && /(^|;)\\s*width\\s*:/.test(el.getAttribute('style') || '')
  for (const t of sr.querySelectorAll('table.ssot-tbl')) {
    if (!t.tHead || !t.tHead.rows.length) continue
    const r = t.getBoundingClientRect()
    if (!t.getClientRects().length || r.width === 0 || r.height === 0) continue
    const wrap = t.closest('.ssot-tbl-wrap')
    if (wrap && wrap.clientWidth === 0) continue
    const ths = [...t.tHead.rows[0].cells]
    if (ths.length < 2) continue
    const name = t.getAttribute('data-ssot-tbl') || t.getAttribute('aria-label') || String(t.className || '').replace(/\\s+/g, '.')
    let p = ths.findIndex((th) => th.hasAttribute('data-primary'))
    if (p < 0 && t.hasAttribute('data-ssot-tbl')) {
      p = ths.findIndex((th) => th.classList.contains('ssot-h-text') && !widthStyled(th))
      if (p < 0) p = ths.findIndex((th) => /\\bssot-h-(text|html|note|tags)\\b/.test(th.className) && !widthStyled(th))
      if (p < 0) p = ths.findIndex((th) => th.classList.contains('ssot-h-text'))
    }
    if (p < 0 && !t.hasAttribute('data-ssot-tbl')) {
      const cols = [...t.querySelectorAll(':scope > colgroup > col')]
      const meta = (th) => th.classList.contains('num') || META.test((th.textContent || '').trim()) || !(th.textContent || '').trim()
      p = ths.findIndex((th, i) => !meta(th) && !widthStyled(th) && !widthStyled(cols[i]) && (th.colSpan || 1) === 1)
      if (p < 0) p = ths.findIndex((th) => !meta(th))
    }
    if (p < 0) continue
    out.tables++
    const th = ths[p]
    const label = (th.textContent || '').trim().slice(0, 10) || th.getAttribute('data-col') || '#' + p
    const w = th.getClientRects().length ? Math.round(th.getBoundingClientRect().width) : 0
    out.seen.push(name + ':' + label + '=' + w)
    if (!out.narrowest || w < out.narrowest.w) out.narrowest = { tbl: name, w }
    if (!th.getClientRects().length) out.bad.push({ tbl: name, col: label, w: 0, why: '主要欄被收起' })
    else if (w < min) out.bad.push({ tbl: name, col: label, w, why: '主要欄 ' + w + 'px < ' + min + 'px' })
    // 內容欄（沒有固定寬度、不是序號／日期／金額／狀態這類短欄）：每一欄都要 ≥ min，
    // 而且格子裡被截斷的字不能被擠到 < 60px（例如日誌回顧的物件膠囊只剩「Sta…」）。
    const cols = [...t.querySelectorAll(':scope > colgroup > col')]
    const rows = [...t.querySelectorAll(':scope > tbody > tr')].filter((tr) => tr.cells.length === ths.length).slice(0, 30)
    const content = (c, i) => {
      if (i === p) return true
      const txt = (c.textContent || '').trim()
      if (!txt || c.classList.contains('num') || META.test(txt) || widthStyled(c) || widthStyled(cols[i]) || (c.colSpan || 1) !== 1) return false
      if (t.hasAttribute('data-ssot-tbl')) return /\\bssot-h-(text|html|note|tags)\\b/.test(c.className)
      // 模組自己組的表：格子裡真的有一段字（最長 ≥ 8 字）才算內容欄；「建立 9/12」「代收付」這類短欄不算
      return rows.some((tr) => tr.cells[i] && (tr.cells[i].textContent || '').replace(/\\s+/g, ' ').trim().length >= 8)
    }
    ths.forEach((c, i) => {
      if (!content(c, i) || !c.getClientRects().length) return
      const cw = Math.round(c.getBoundingClientRect().width)
      const cl = (c.textContent || '').trim().slice(0, 10) || '#' + i
      // 欄位自己宣告了最小寬度（ssotTable 的 minWidth → th[data-min]）就以它為準，例如金額欄 90px
      const need = c.hasAttribute('data-min') && i !== p ? Math.min(min, Number(c.getAttribute('data-min')) || min) : min
      if (i !== p && cw < need - 1) out.bad.push({ tbl: name, col: cl, w: cw, why: '內容欄 ' + cw + 'px < ' + need + 'px' })
      for (const tr of rows) {
        const td = tr.cells[i]
        if (!td || !td.getClientRects().length) continue
        // 4px 以下是給讀屏軟體的隱藏字（sr-only），不算
        const hit = [td, ...td.querySelectorAll('*')].find((el) => el.clientWidth >= 4 && el.clientWidth < 60 && el.scrollWidth > el.clientWidth + 1 && (el.textContent || '').trim().length > 2)
        if (hit) {
          out.bad.push({ tbl: name, col: cl, w: hit.clientWidth, why: '格子裡的字被擠到 ' + hit.clientWidth + 'px（' + (hit.textContent || '').trim().slice(0, 12) + '）' })
          break
        }
      }
    })
  }
  return out
})`

const NAV = `(() => {
  const sr = [...document.querySelectorAll('*')].find((e) => e.shadowRoot).shadowRoot
  const vis = (e) => e.getClientRects().length > 0
  // 每個節點用它自己的 data-* 屬性當選擇器（文字會有隱藏的同名分頁）；日期、人、其他專案這類重複的節點跳過
  const sel = (e) => { const a = [...e.attributes].find((x) => x.name.startsWith('data-') && !x.name.startsWith('data-v5-')); return a ? '[' + a.name + '="' + a.value + '"]' : '' }
  const skip = (s) => /data-pm-tree-proj|data-jd-tree="(d:|p:|private|pai)|data-js-tree="(work|files|team-space|pai)/.test(s)
  // 中等寬度以下左樹收起來（改用麵包屑下拉），樹上的節點還在 DOM 裡，照樣點得到
  return [...sr.querySelectorAll('.om-tree .om-ti'), ...[...sr.querySelectorAll('#tabs .tab')].filter(vis)]
    .map((e) => ({ sel: sel(e), text: (e.textContent || '').trim() }))
    .filter((x) => x.text && x.sel && !skip(x.sel)).slice(0, 16)
})()`

/** 點最大那張表的第一列（不點按鈕、勾選框）：多數表會打開右側檢查器。 */
const CLICK_ROW = `(() => {
  const sr = [...document.querySelectorAll('*')].find((e) => e.shadowRoot).shadowRoot
  const tbls = [...sr.querySelectorAll('table.ssot-tbl')].filter((t) => t.getClientRects().length && t.querySelector('tr.ssot-r'))
  tbls.sort((a, b) => b.getBoundingClientRect().width * b.rows.length - a.getBoundingClientRect().width * a.rows.length)
  const tr = tbls[0] && tbls[0].querySelector('tbody > tr.ssot-r')
  if (!tr) return false
  const td = [...tr.cells].find((c) => c.getClientRects().length && !c.querySelector('button,input,a,select,textarea')) || tr.cells[tr.cells.length - 1]
  td.click()
  return true
})()`

type Probe = { seen: string[]; tables: number; bad: { tbl: string; col: string; w: number; why: string }[]; narrowest: { tbl: string; w: number } | null }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const results: { w: number; where: string; p: Probe }[] = []
const errors: string[] = []

async function runWidth(w: number) {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } })
  page.on('pageerror', (e) => errors.push(`${w} pageerror ${String(e).slice(0, 160)}`))
  await page.goto(url, { waitUntil: 'networkidle', timeout: 240000 })
  await sleep(1500)
  const measure = async (where: string) => {
    await sleep(350)
    results.push({ w, where, p: (await page.evaluate(`${PROBE}(${MIN})`)) as Probe })
  }
  const navItems = async () => (await page.evaluate(NAV)) as { sel: string; text: string }[]
  const goModule = async (m: string) => {
    await page.locator('.rail-i').filter({ hasText: m }).first().click({ timeout: 8000 })
    await sleep(900)
  }
  /** 在 shadow root 裡點第一個符合的元素（看得到的優先；收起來的左樹節點也點得到）。 */
  const clickSel = async (sel: string, wait = 700) => {
    const ok = await page.evaluate(
      `(() => { const sr = [...document.querySelectorAll('*')].find((e) => e.shadowRoot).shadowRoot; const all = [...sr.querySelectorAll(${JSON.stringify(sel)})]; const el = all.find((e) => e.getClientRects().length) || all[0]; if (!el) return false; el.click(); return true })()`
    )
    if (!ok) throw new Error('找不到 ' + sel)
    await sleep(wait)
  }
  const goItem = (it: { sel: string; text: string }) => clickSel(it.sel)
  const clickFirstRow = async () => (await page.evaluate(CLICK_ROW)) as boolean

  for (const m of MODULES) {
    try {
      await goModule(m)
    } catch (e) {
      errors.push(`${w} ${m}：找不到模組（${String(e).slice(0, 80)}）`)
      continue
    }
    const scopes: { label: string; enter: () => Promise<void> }[] = [
      {
        label: m,
        enter: async () => {
          await goModule(m)
          // 日誌的左樹在中等寬度預設收起來
          if (m === '日誌' && !(await page.locator('.om-tree .om-ti >> visible=true').count())) {
            await clickSel('.jd-tree-b', 500).catch(() => {})
          }
        }
      }
    ]
    if (m === '專案') {
      // 專案細節（總覽、計劃、檔案…）要先點一個專案
      scopes.push({
        label: '專案細節',
        enter: async () => {
          await goModule(m)
          // 總表的專案名按鈕（[data-pm-open]）；新版改成左樹的專案節點
          await clickSel('[data-pm-open]', 900).catch(() => clickSel('[data-pm-tree-proj]', 900))
        }
      })
    }
    for (const sc of scopes) {
      try {
        await sc.enter()
      } catch (e) {
        errors.push(`${w} ${sc.label}：進不去（${String(e).slice(0, 80)}）`)
        continue
      }
      const items = await navItems()
      const list = items.length ? items : [{ sel: '', text: '' }]
      for (const it of list) {
        // 專案細節只走這個專案的分頁；總表那幾個節點在「專案」已經量過
        if (sc.label === '專案細節' && it.sel && !it.sel.includes('data-pm-tree-tab')) continue
        const where = `${sc.label}${it.text ? ' › ' + it.text.replace(/\s+/g, ' ').slice(0, 14) : ''}`
        try {
          await sc.enter()
          if (it.sel) await goItem(it)
          await measure(where)
          if (await clickFirstRow()) await measure(where + '（點第一列）')
          await page.keyboard.press('Escape').catch(() => {})
        } catch (e) {
          errors.push(`${w} ${where}：${String(e).slice(0, 80)}`)
        }
      }
    }
  }
  // 專案 › 檔案：示範雲端資料夾只掛在第一個示範專案上，逐個專案試；雲端資料夾與系統上傳（收件匣）各量一次
  if (FILES) try {
    await goModule('專案')
    const projs = (await page.evaluate(
      `(() => { const sr = [...document.querySelectorAll('*')].find((e) => e.shadowRoot).shadowRoot; return [...new Set([...sr.querySelectorAll('[data-pm-tree-proj]')].map((e) => e.getAttribute('data-pm-tree-proj')))] })()`
    )) as string[]
    for (const id of projs.slice(0, 4)) {
      for (const node of ['cloud', 'system']) {
        const where = `專案檔案 › ${id} › ${node === 'cloud' ? '雲端資料夾' : '系統上傳'}`
        try {
          // 檔案畫面的左樹換成資料夾樹；先按「＜ 專案名」回到專案樹
          await clickSel('.pmf-back', 500).catch(() => {})
          await clickSel(`[data-pm-tree-proj="${id}"]`, 600)
          await clickSel('[data-pm-tree-tab="drive"]')
          await clickSel(`[data-pmf-node="${node}"]`)
          await measure(where)
          // 雲端資料夾第一列通常是資料夾（點了進去），再點一次才是檔案（右側預覽面板打開）
          for (let n = 1; n <= (node === 'cloud' ? 2 : 1); n++) if (await clickFirstRow()) await measure(where + `（點第一列${n > 1 ? ' ×' + n : ''}）`)
          await page.keyboard.press('Escape').catch(() => {})
        } catch (e) {
          errors.push(`${w} ${where}：${String(e).slice(0, 80)}`)
        }
      }
    }
  } catch (e) {
    errors.push(`${w} 專案檔案：${String(e).slice(0, 80)}`)
  }
  await page.close()
}

for (const w of widths) await runWidth(w)
await browser.close()

let fail = 0
for (const w of widths) {
  const rs = results.filter((r) => r.w === w)
  const tables = rs.reduce((n, r) => n + r.p.tables, 0)
  const bad = rs.flatMap((r) => r.p.bad.map((b) => ({ ...b, where: r.where })))
  const seen = new Set<string>()
  const uniq = bad.filter((b) => (seen.has(b.where + b.tbl) ? false : (seen.add(b.where + b.tbl), true)))
  fail += uniq.length
  console.log(`${uniq.length ? 'FAIL' : 'PASS'}  ${w}px：${rs.length} 個畫面、${tables} 張表次${uniq.length ? `，${uniq.length} 個主要欄太窄` : ''}`)
  for (const b of uniq) console.log(`        ✗ ${b.where} · ${b.tbl} ·「${b.col}」${b.why}`)
}
if (process.env.TABLE_WIDTHS_VERBOSE) for (const r of results) console.log(`  ${r.w} ${r.where}: ${r.p.seen.join(' ')}`)
// 每個模組最窄的主要欄（修前／修後對照用）
const byModule = new Map<string, { w: number; tbl: string; where: string; vw: number }>()
for (const r of results) {
  if (!r.p.narrowest) continue
  const mod = r.where.split(' ')[0].replace('（點第一列）', '')
  const cur = byModule.get(mod)
  if (!cur || r.p.narrowest.w < cur.w) byModule.set(mod, { ...r.p.narrowest, where: r.where, vw: r.w })
}
for (const [mod, x] of byModule) console.log(`INFO  ${mod} 最窄主要欄 ${x.w}px（${x.vw}px · ${x.where} · ${x.tbl}）`)
for (const e of errors) console.log(`WARN  ${e}`)
const screens = results.length
if (!screens) {
  console.log('FAIL  一個畫面都沒量到（示範站沒起來或導覽變了）')
  process.exit(1)
}
console.log(fail ? `表格欄寬：${fail} 項失敗` : `表格欄寬：全部通過（${screens} 個畫面）`)
process.exit(fail ? 1 : 0)
