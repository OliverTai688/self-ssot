/**
 * 新版介面第 15 輪（PLN-077 · docx F-19～F-22）＋確認層（RES-048 ART-1～4）。
 *
 *   npx tsx scripts/check-finance-lens.mts
 *   npx tsx scripts/check-finance-lens.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點：
 *   A. F-19 公司：一列五個數字（可點、hover 計算方式）、支出構成點一條開帳本篩選、近 6 月淨額＋鎖頭、數字從哪來
 *   B. F-20 專案：一張表＋預算欄（已確認 v2／試算／沒有資料）、選列三條線、右側瀑布與確認值對照（差 +30,000、待確認 17,600）、視圖產品線
 *   C. F-21 人事：專案獎金格 hover（試算｜讀到｜差）、獎金來源 chip、閘門、確認文件、逐欄確認（每欄打勾、自核必勾、人工值要原因）
 *      → 確認後格子改顯示確認值；換月份不會把確認寫到別份文件（跨物件綁定）；換頁回來資料還在
 *   D. F-22 合約與期款：依合約分組、推演到帳、逾期紅、檢查器（客戶習慣、條文、最近往來）、記一次催款（只追加）、看板＝原本的燈號與推演、時間軸
 *   E. 資料庫模式：確認只送 facts create（自核、對到文件版本），不送 artifacts create；上傳與產生打 /api/company/operating/artifacts
 *   F. 成員：樹沒有公司與合約；人事只有自己一列；沒有確認文件、產生、獎金單檔名；別人的獎金不在 DOM
 *   G. 已結帳月份：確認文件只能看、不能確認
 */
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'

import type { YuanzhanSeat } from '../src/lib/auth/yuanzhan-actor'
import { operatingToday } from '../src/lib/ui-data/yuanzhan/v5-state'

const args = process.argv.slice(2)
const at = args.indexOf('--runtime')
const runtimePath = at >= 0 ? pathToFileURL(path.resolve(args[at + 1])).href : '../src/components/yuanzhan/v5/runtime.js'
const M = operatingToday().slice(0, 7)

let pass = 0
let fail = 0
function check(label: string, ok: unknown, detail?: unknown) {
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === undefined ? '' : '   → ' + JSON.stringify(detail).slice(0, 300)}`)
}
const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))
const flat = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()

let dom!: JSDOM
let fetchReply: ((url: string, init?: { body?: string }) => unknown) | null = null
const fetchLog: Array<{ url: string; body: string }> = []
function installGlobals(next: JSDOM) {
  dom = next
  const g = globalThis as unknown as Record<string, unknown>
  g.window = next.window
  g.document = next.window.document
  try { Object.defineProperty(g, 'navigator', { value: next.window.navigator, configurable: true }) } catch { /* 唯讀 */ }
  const win = next.window as unknown as Record<string, unknown>
  for (const key of ['Node', 'Element', 'HTMLElement', 'CustomEvent', 'Event', 'MutationObserver', 'AbortController', 'AbortSignal', 'CSS', 'DOMParser', 'XMLSerializer', 'File', 'FileReader', 'Blob', 'KeyboardEvent']) {
    if (win[key]) g[key] = win[key]
  }
  const css = g.CSS as { escape?: (v: string) => string } | undefined
  if (!css || !css.escape) g.CSS = { escape: (v: string) => String(v).replace(/[^a-zA-Z0-9_-]/g, (c) => '\\' + c) }
  g.getComputedStyle = next.window.getComputedStyle
  g.requestAnimationFrame = (fn: () => void) => setTimeout(fn, 0)
  g.cancelAnimationFrame = (id: number) => clearTimeout(id)
  g.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
  g.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} }
  ;(next.window.Element.prototype as unknown as Record<string, unknown>).scrollIntoView = function () {}
  win.matchMedia = (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })
  g.fetch = (url: string, init?: { body?: string }) => {
    fetchLog.push({ url: String(url), body: String(init?.body || '') })
    const custom = fetchReply ? fetchReply(String(url), init) : null
    const body = custom ?? { version: 0, applied: [], rejected: [] }
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) })
  }
  const blobs: string[] = []
  ;(globalThis as unknown as { URL: { createObjectURL: (b: Blob) => string; revokeObjectURL: () => void } }).URL.createObjectURL = (b: Blob) => { blobs.push(String((b as unknown as { size: number }).size)); lastBlob = b; return 'blob:test' }
  ;(globalThis as unknown as { URL: { revokeObjectURL: () => void } }).URL.revokeObjectURL = () => {}
}
let lastBlob: Blob | null = null

const OWNER: YuanzhanSeat = { email: 'owner@example.test', actor: 'yz', role: 'owner', canSwitchActor: false }
const MEMBER: YuanzhanSeat = { email: 'member@example.test', actor: 'lily', role: 'member', canSwitchActor: false }
type Row = Record<string, unknown>

async function mount(seat: YuanzhanSeat, store: Record<string, unknown> | null, settings?: Record<string, unknown>) {
  installGlobals(new JSDOM('<!doctype html><html><body></body></html>'))
  const { createV5State } = await import('../src/lib/ui-data/yuanzhan/v5-state')
  const mod = await import(runtimePath)
  const mountV5 = mod.mountV5 as (root: unknown, state: unknown) => { destroy(): void; navigate(wb: string, tab?: number): void; snapshot(): Record<string, Row[]> }
  const state = store
    ? createV5State('empty', seat, null, 'database', { dayLogs: [], todayIssues: [], lineComments: [], journalComments: [], journalPeer: {}, txns: [], bank: [], periods: [], reimb: [], intake: [], invoices: [], finRuns: [], ...store })
    : createV5State('showcase', seat)
  const init = JSON.parse(JSON.stringify(state)) as Record<string, unknown>
  if (settings) init.settings = settings
  const root = dom.window.document.createElement('div')
  root.className = 'v5-root'
  dom.window.document.body.appendChild(root)
  const wb = mountV5(root, init)
  await tick()
  const all = (sel: string, scope: ParentNode = root) => [...scope.querySelectorAll(sel)] as HTMLElement[]
  return {
    root, wb,
    db: () => wb.snapshot(),
    one: (sel: string) => root.querySelector(sel) as HTMLElement | null,
    all,
    text: (sel = '#inner') => flat(root.querySelector(sel)),
    button: (label: string | RegExp, scope = '') => all(`${scope} button`).find((b) => (typeof label === 'string' ? flat(b).includes(label) : label.test(flat(b)))) || null,
    click: async (el: Element | null | undefined, ms = 10) => { (el as HTMLElement | null)?.click(); await tick(ms) },
    node: async (key: string) => { (root.querySelector(`[data-cf-tree] [data-cf-node="${key}"]`) as HTMLElement | null)?.click(); await tick(20) },
    money: async () => { wb.navigate('money', 0); await tick(20) },
    setVal: (el: Element | null | undefined, v: string, ev = 'input') => { if (!el) return; (el as HTMLInputElement).value = v; el.dispatchEvent(new dom.window.Event(ev, { bubbles: true })) },
    key: (el: Element | null | undefined, key: string) => el?.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true })),
    feedCsv: async (text: string, name = 'bank.csv') => {
      const input = root.querySelector('input[type="file"]') as HTMLInputElement | null
      if (!input) return false
      const f = new dom.window.File([text], name, { type: 'text/csv' })
      Object.defineProperty(input, 'files', { value: [f] })
      input.dispatchEvent(new dom.window.Event('change'))
      await tick(80)
      return true
    },
    period: async (m: string) => { const sel = root.querySelector('.cf-period select') as HTMLSelectElement | null; if (!sel) return; sel.value = m; sel.dispatchEvent(new dom.window.Event('change', { bubbles: true })); await tick(20) },
  }
}


const hover = async (m: { root: HTMLElement }, el: Element | null | undefined) => { el?.dispatchEvent(new dom.window.Event('mouseenter')); await tick(10) }
const tipText = (m: { root: HTMLElement }) => flat(m.root.querySelector('.fl-tip.on'))

function dbStore(): Record<string, unknown> {
  const P = 'PRJ-L15'
  return {
    projects: [{ id: P, t: '柏翰 · Google Workspace 導入', client: '柏翰', owner: 'lily', status: '進行中', rate: 50, cap: 50, budget: 320000, start: M + '-01', delivery: [] }],
    issues: [],
    txns: [
      { id: 'T1', d: M + '-02', t: '柏翰 收入', p: P, cat: '收入', amt: 210000, pass: false, v: ['發票'], files: [], note: '', ledgerRow: 1 },
      { id: 'T2', d: M + '-03', t: '外包', p: P, cat: '外包', amt: -114000, pass: false, v: ['發票'], files: [], note: '', ledgerRow: 2 },
    ],
    payroll: [{ who: 'lily', base: 42000, overtime: 1846, milestone: 0, separate: false }, { who: 'yz', base: 0, overtime: 0, milestone: 0, separate: true }],
    artifacts: [{ id: `BS-${M}-001`, kind: 'bonus', p: P, seat: 'lily', period: M, title: '柏翰 獎金單', st: 'extracted', v: 3,
      file: { name: '獎金單_v3.docx', sha: 'x', bytes: 1, at: M + '-11T07:00:00.000Z', by: 'yz' },
      ext: { v: 3, method: 'ai', fields: [{ key: 'amount', label: '獎金', value: 52000, method: 'ai', page: 1, quote: '獎金 52,000', confidence: 'medium' }, { key: 'note', label: '說明', value: '依毛利', method: 'ai', page: 1, quote: '說明 依毛利' }] },
      confirmedV: null, confirmedBy: '', confirmedAt: '', self: false, history: [] }],
    facts: [],
    contracts: [], terms: [], periods: [],
    milestones: [
      { id: 'MS-1', projectId: P, phaseId: '', title: '28 帳號導入完成', dueOn: M + '-05', state: 'done', accept: '', derivedFrom: '', remind: '', bonus: 5000 },
      { id: 'MS-2', projectId: P, phaseId: '', title: '成效報告', dueOn: M + '-25', state: 'open', accept: '', derivedFrom: '', remind: '', bonus: 5000 },
    ],
  }
}

async function main() {
  /* ── A. F-19 公司 ─────────────────────────────── */
  {
    const m = await mount(OWNER, null)
    await m.money()
    await m.node('company')
    const page = m.one('[data-fl-page="company"]')
    check('A F-19 新版頁面（一列數字＋支出構成＋近 6 月）', !!page)
    const kpis = m.all('[data-fl-kpi]').map((k) => k.getAttribute('data-fl-kpi'))
    check('A 五個數字：淨額、收入、支出、現金可撐、應收未收', kpis.join() === 'net,income,expense,cash,ar', kpis)
    check('A 標題「9 月淨額 +…，現金可撐 N 個月」', /9 月淨額 \+[\d,]+，現金可撐 [\d.]+ 個月/.test(m.text('[data-fl-page="company"] .om-title')), m.text('[data-fl-page="company"] .om-title'))
    check('A 應收未收接合約期款、逾期標出', /390,000/.test(m.text('[data-fl-kpi="ar"]')) && /1 筆逾期 7 天/.test(m.text('[data-fl-kpi="ar"]')), m.text('[data-fl-kpi="ar"]'))
    await hover(m, m.one('[data-fl-kpi="net"]'))
    check('A hover 數字顯示計算方式', /收入 − 支出/.test(tipText(m)), tipText(m))
    await hover(m, m.one('[data-fl-cat="素材"]'))
    check('A hover 長條顯示筆數與下鑽', /素材 22,200 · 1 筆 → 開帳本/.test(tipText(m)), tipText(m))
    await m.click(m.one('[data-fl-cat="素材"]'), 30)
    check('A 點一條 → 帳本、類別篩選＝素材', !!m.one('[data-fb-page="ledger"]') && /類別：素材/.test(m.text('[data-fb-page="ledger"]')), m.text('.ssot-filters'))
    await m.node('company')
    check('A 近 6 月淨額 6 欄、已結帳月份有鎖頭', m.all('[data-fl-month]').length === 6 && m.all('[data-fl-month] .fl-lock').length >= 1)
    check('A 數字從哪來：三組「系統試算」', m.all('[data-fl-sources] .fl-src.sys').length === 3)
    await m.click(m.one('[data-fl-seg="cSpan:six"]'), 20)
    check('A 視圖「近 6 月」：標題改成近 6 月淨額', /近 6 月淨額/.test(m.text('[data-fl-page="company"] .om-title')), m.text('[data-fl-page="company"] .om-title'))
    m.wb.destroy()
  }

  /* ── B. F-20 專案 ─────────────────────────────── */
  {
    const m = await mount(OWNER, null)
    await m.money()
    await m.node('project')
    check('B F-20 是一張表（不是切頁籤）', !!m.one('[data-fl-page="project"] table[data-ssot-tbl="flProj"]') && !m.one('[data-fl-page="project"] .seg'))
    const heads = m.all('table[data-ssot-tbl="flProj"] thead th').map((th) => flat(th))
    check('B 欄位：專案／合約／已收／成本／毛利率／預算', heads.join('|') === '專案|合約|已收|成本|毛利率|預算', heads)
    const chip = (id: string) => m.text(`table[data-ssot-tbl="flProj"] tr[data-ssot-key="${id}"] td[data-col="budget"]`)
    check('B 預算欄：已確認 v2（預算單）／試算／沒有資料', /已確認 v2/.test(chip('PRJ-2026-004')) && /試算/.test(chip('PRJ-2026-007')) && /沒有資料/.test(chip('PRJ-2026-011')), [chip('PRJ-2026-004'), chip('PRJ-2026-007'), chip('PRJ-2026-011')])
    check('B 選列看三條線（完成度、成本用掉對已確認預算、收款）', /三條線一起看/.test(m.text('[data-fl-lines]')) && /預算 120,000（已確認）/.test(m.text('[data-fl-lines]')) && /2 \/ 3 期已收/.test(m.text('[data-fl-lines]')), m.text('[data-fl-lines]'))
    const insp = m.text('[data-fl-insp="PRJ-2026-004"]')
    check('B 右側瀑布：已收→直接成本→人力成本→代收付→可分配毛利', m.all('[data-fl-insp] .fl-wf-c').length === 5 && /已收.*直接成本.*人力成本.*代收付.*可分配毛利/.test(insp), insp.slice(0, 200))
    check('B 預算：已確認 120,000｜系統試算 90,000｜差 +30,000', /已確認\s*120,000/.test(m.text('[data-fl-budget="confirmed"]')) && /90,000/.test(m.text('[data-fl-budget="system"]')) && /差 \+30,000/.test(m.text('[data-fl-budget="system"]')), [m.text('[data-fl-budget="confirmed"]'), m.text('[data-fl-budget="system"]')])
    check('B 專案獎金：系統試算 13,600 現在顯示｜獎金單 v3 讀到 17,600 待確認', /13,600\s*現在顯示/.test(m.text('[data-fl-bonus="system"]')) && /17,600/.test(m.text('[data-fl-bonus="pending"]')) && /獎金單 v3/.test(m.text('[data-fl-bonus="pending"]')), [m.text('[data-fl-bonus="system"]'), m.text('[data-fl-bonus="pending"]')])
    await m.click(m.one('table[data-ssot-tbl="flProj"] tr[data-ssot-key="PRJ-2026-007"]'), 20)
    check('B 選另一列 → 檢查器換成那個專案，預算只有試算', !!m.one('[data-fl-insp="PRJ-2026-007"]') && !m.one('[data-fl-budget="confirmed"]'))
    await m.click(m.one('[data-fl-seg="pView:line"]'), 20)
    check('B 視圖「產品線」：產品線彙總與專案分類', !!m.one('[data-fl-page="project-line"]') && /產品線彙總/.test(m.text('[data-fl-page="project-line"]')))
    m.wb.destroy()
  }

  /* ── C. F-21 人事＋逐欄確認 ─────────────────────────────── */
  {
    const m = await mount(OWNER, null)
    await m.money()
    await m.node('people')
    check('C F-21 薪資試算表＋右側獎金閘門', !!m.one('table[data-ssot-tbl="flPeople"]') && !!m.one('[data-fl-side="gate"]'))
    const heads = m.all('table[data-ssot-tbl="flPeople"] thead th').map((th) => flat(th))
    check('C 欄位：人員／固定／加班／專案獎金／里程碑／應付／獎金來源', heads.join('|') === '人員|固定|加班|專案獎金|里程碑|應付|獎金來源', heads)
    check('C 標題「Lily 應付 … · 專案獎金待確認」與「產生 9 月獎金單」', /應付 [\d,]+ · 專案獎金待確認/.test(m.text('[data-fl-page="people"] .om-title')) && /產生 9 月獎金單/.test(m.text('[data-fl-gen]')), m.text('[data-fl-page="people"] .om-title'))
    check('C 獎金來源 chip：試算 · v3 待確認；負責人報酬另計', /試算 · v3 待確認/.test(m.text('tr[data-ssot-key="lily"] td[data-col="src"]')) && /負責人報酬另計/.test(m.text('tr[data-ssot-key="yz"]')))
    check('C 專案獎金格先顯示系統試算 13,600', m.text('[data-fl-bonus-cell="lily"]') === '13,600', m.text('[data-fl-bonus-cell="lily"]'))
    await hover(m, m.one('[data-fl-bonus-cell="lily"]'))
    check('C hover：系統試算 13,600（現在顯示）｜待確認 17,600 獎金單 v3 · 差 +4,000', /系統試算\s*13,600\s*現在顯示/.test(tipText(m)) && /17,600\s*獎金單 v3 · 差 \+4,000/.test(tipText(m)) && /確認 v3 之後這格改顯示 17,600/.test(tipText(m)), tipText(m))
    check('C 固定、加班可就地改（tcCell）', !!m.one('tr[data-ssot-key="lily"] td[data-col="base"] .tc-v') && !!m.one('tr[data-ssot-key="lily"] td[data-col="ot"] .tc-v'))
    check('C 最後一列「新增或調整試算」', !!m.one('[data-fl-addpay]'))
    check('C 閘門 5 項、目前 N / 5', m.all('[data-fl-side="gate"] .fl-gr').length === 5 && /目前 \d \/ 5/.test(m.text('[data-fl-side="gate"]')))
    check('C 里程碑獎金表：未達成標不計入、金額就地改', /未達成 · 不計入/.test(m.text('[data-fl-ms]')) && !!m.one('[data-fl-ms] .tc-v'), m.text('[data-fl-ms]').slice(0, 120))
    check('C 確認文件卡：檔名＋「4 欄已抽出 · 待你逐欄確認」＋去確認 4 欄', /獎金單_2026Q3_柏翰_v3\.docx/.test(m.text('[data-fl-doc="BS-2026-09-003"]')) && /4 欄已抽出 · 待你逐欄確認/.test(m.text('[data-fl-doc="BS-2026-09-003"]')) && /去確認 4 欄/.test(m.text('[data-fl-goconfirm]')))
    await m.click(m.one('[data-fl-goconfirm]'), 20)
    const panel = () => m.one('[data-fl-confirm="BS-2026-09-003"]')
    const go = () => m.one('[data-fl-doconfirm]') as HTMLButtonElement | null
    check('C 去確認 → 右側逐欄確認（4 欄、讀回方式、試算差額）', !!panel() && m.all('[data-fl-confirm] [data-fl-field]').length === 4 && /內容控制項讀回/.test(flat(panel())) && /試算 13,600 · 差 \+4,000/.test(m.text('[data-fl-field="amount"]')), flat(panel()).slice(0, 160))
    check('C 沒有每欄打勾前不能確認', !!go() && go()!.disabled)
    for (const k of ['base', 'rate', 'amount', 'note']) { const cb = m.one(`[data-fl-field="${k}"] input[type="checkbox"]`) as HTMLInputElement | null; if (cb) { cb.checked = true; cb.dispatchEvent(new dom.window.Event('change')) } await tick(5) }
    check('C 全部勾了但自己上傳的要勾「自核」才能確認', !!go() && go()!.disabled && !!m.one('[data-fl-self]'))
    // 人工值要原因
    await m.click(m.one('[data-fl-src="amount:manual"]'), 10)
    const man = m.all('[data-fl-field="amount"] .fl-man input')
    m.setVal(man[0], '50000', 'change')
    const self = m.one('[data-fl-self]') as HTMLInputElement | null
    if (self) { self.checked = true; self.dispatchEvent(new dom.window.Event('change')) }
    await tick(10)
    const facts0 = (m.db().facts || []).length
    await m.click(go(), 20)
    check('C 人工值沒寫原因 → 不寫入', (m.db().facts || []).length === facts0 && !!panel())
    await m.click(m.one('[data-fl-src="amount:doc"]'), 10)
    await m.click(go(), 30)
    const f = (m.db().facts || []).find((x) => x.f === 'bonus.amount' && x.p === 'PRJ-2026-004') as Row | undefined
    const art = (m.db().artifacts || []).find((x) => x.id === 'BS-2026-09-003') as Row | undefined
    check('C 確認：寫一筆確認值（文件 v3、17,600、自核、試算快照 13,600），文件改已確認', !!f && f.value === 17600 && f.src === 'artifact' && f.v === 3 && f.self === true && f.sys === 13600 && art?.st === 'confirmed', f)
    check('C 確認後格子改顯示 17,600、來源「已確認 v3 · 自核」', m.text('[data-fl-bonus-cell="lily"]') === '17,600' && /已確認 v3 · 自核/.test(m.text('tr[data-ssot-key="lily"] td[data-col="src"]')), [m.text('[data-fl-bonus-cell="lily"]'), m.text('tr[data-ssot-key="lily"] td[data-col="src"]')])
    await m.node('company'); await m.node('people')
    check('C 換頁回來確認值還在（不會被重算蓋掉）', m.text('[data-fl-bonus-cell="lily"]') === '17,600')
    await m.node('project')
    check('C 專案頁的專案獎金也改讀確認值', /已確認\s*17,600/.test(m.text('[data-fl-bonus="confirmed"]')), m.text('[data-fl-insp]').slice(0, 300))
    m.wb.destroy()
  }
  /* 跨物件綁定：確認面板開著換月份，不會把勾選帶到別份 */
  {
    const m = await mount(OWNER, null)
    await m.money(); await m.node('people')
    await m.click(m.one('[data-fl-goconfirm]'), 20)
    await m.click(m.one('[data-fl-month="2026-08"]'), 20)
    check('C 確認面板開著換到 8 月：面板關掉、沒有任何確認被寫入', !m.one('[data-fl-confirm]') && !(m.db().facts || []).some((x) => x.f === 'bonus.amount'))
    m.wb.destroy()
  }

  /* ── D. F-22 合約與期款 ─────────────────────────────── */
  {
    const m = await mount(OWNER, null)
    await m.money()
    await m.node('contract')
    check('D 樹上「合約與期款」標逾期數 !1', /!1/.test(m.text('[data-cf-tree] [data-cf-node="contract"]')), m.text('[data-cf-tree] [data-cf-node="contract"]'))
    check('D 標題「期款：1 期逾期 7 天」、2 份合約 · 7 期', /期款：1 期逾期 7 天/.test(m.text('[data-fl-page="contract"] .om-title')) && /2 份合約 · 7 期/.test(m.text('[data-fl-page="contract"] .ssot-cap')))
    const heads = m.all('table[data-ssot-tbl="flTerms"] thead th').map((th) => flat(th))
    check('D 欄位：期／條件／金額／預計／推演到帳／狀態', heads.join('|') === '期|條件|金額|預計|推演到帳|狀態', heads)
    check('D 依合約分組，每組最後一列「新增第 N 期」', m.all('table[data-ssot-tbl="flTerms"] tr.ssot-g').length === 2 && m.all('[data-fl-addterm]').length === 2)
    const od = m.one('table[data-ssot-tbl="flTerms"] tr[data-ssot-key="TM-007-2"]')
    check('D 逾期列：推演到帳「逾期」（不平移）、狀態逾期 7 天', /逾期/.test(flat(od?.querySelector('[data-col="land"]'))) && /逾期 7 天/.test(flat(od?.querySelector('[data-col="st"]'))), flat(od))
    await hover(m, m.one('tr[data-ssot-key="TM-007-3"] .fl-land'))
    check('D hover 推演日期顯示平移依據', /預計 2026-11-15 ＋ \d+ 天/.test(tipText(m)), tipText(m))
    check('D 預設選逾期那一期；右側檢查器：金額占比、預計、客戶習慣、合約條文、最近往來', !!m.one('[data-fl-insp="TM-007-2"]') && /占 25%/.test(m.text('[data-fl-insp]')) && /客戶習慣/.test(m.text('[data-fl-insp]')) && /§9\.1/.test(m.text('[data-fl-insp]')) && /9\/10 已寄驗收紀錄/.test(m.text('[data-fl-insp]')), m.text('[data-fl-insp]').slice(0, 300))
    check('D 主按鈕標記收款、次要記一次催款', !!m.one('[data-fl-settle]') && !!m.one('[data-fl-dunbtn]'))
    check('D 條件、金額、預計可就地改（已收鎖定）', !!m.one('tr[data-ssot-key="TM-007-2"] td[data-col="amount"] .tc-v'))
    await m.click(m.one('[data-fl-dunbtn]'), 20)
    const ta = m.one('[data-fl-dun-input]')
    m.setVal(ta, '打電話給窗口，說下週一付款')
    const before = JSON.stringify(((m.db().terms || []).find((t) => t.id === 'TM-007-2') as Row).dunning)
    await m.click(m.one('[data-fl-dunsave]'), 20)
    const dun = ((m.db().terms || []).find((t) => t.id === 'TM-007-2') as Row).dunning as Row[]
    check('D 記一次催款：只追加一筆，原本那筆原樣保留', dun.length === 2 && JSON.stringify(dun.slice(0, 1)) === before && dun[1].text === '打電話給窗口，說下週一付款' && dun[1].by === 'yz', dun)
    await m.click(m.all('[data-fl-page="contract"] .ssot-filters .ssot-fc').find((b) => /^逾期/.test(flat(b))), 10)
    check('D 篩選「逾期」只剩那一期', m.all('table[data-ssot-tbl="flTerms"] tr.ssot-r').length === 1)
    await m.click(m.one('[data-fl-seg="kView:board"]'), 20)
    check('D 視圖「看板」：四欄 pipeline 與兩顆燈、推演（原功能保留）', !!m.one('[data-fl-page="contract-board"] .cc-lights') && /可挑戰|已接案/.test(m.text('[data-fl-page="contract-board"]')))
    await m.click(m.one('[data-fl-seg="kView:time"]'), 20)
    check('D 視圖「時間軸」：依月份列出每一期', !!m.one('[data-fl-time]') && m.all('[data-fl-time] .fl-ti').length === 7)
    m.wb.destroy()
  }

  /* ── E. 資料庫模式：寫入走命令管線 ─────────────────────────────── */
  {
    fetchLog.length = 0
    const m = await mount(OWNER, dbStore())
    await m.money(); await m.node('people')
    check('E 里程碑獎金：達成的計入（5,000）、未達成不計入', /已達成 · 計入/.test(m.text('[data-fl-ms]')) && /未達成 · 不計入/.test(m.text('[data-fl-ms]')) && m.text('tr[data-ssot-key="lily"] td[data-col="ms"]') === '5,000', m.text('[data-fl-ms]').slice(0, 160))
    await m.click(m.one('[data-fl-goconfirm]'), 20)
    check('E AI 讀回的欄位附頁碼＋原文引句（#49）', /AI · p\.1/.test(m.text('[data-fl-field="amount"]')) && /獎金 52,000/.test(m.text('[data-fl-field="amount"] .fl-quote')))
    for (const k of ['amount', 'note']) { const cb = m.one(`[data-fl-field="${k}"] input[type="checkbox"]`) as HTMLInputElement | null; if (cb) { cb.checked = true; cb.dispatchEvent(new dom.window.Event('change')) } await tick(5) }
    const self = m.one('[data-fl-self]') as HTMLInputElement | null
    if (self) { self.checked = true; self.dispatchEvent(new dom.window.Event('change')) }
    await tick(10)
    await m.click(m.one('[data-fl-doconfirm]'), 60)
    await tick(300)
    const posts = fetchLog.filter((x) => x.url.includes('/api/company/operating/commands') && x.body)
    const changes = posts.flatMap((x) => { try { return (JSON.parse(x.body).commands || []).flatMap((c: Row) => c.changes as Row[]) } catch { return [] } })
    const fc = changes.find((c) => c.collection === 'facts' && c.op === 'create') as Row | undefined
    const after = (fc?.after || {}) as Row
    check('E 確認送 facts create（文件 v3、52,000、自核、對到 BS 文件）', !!fc && after.value === 52000 && after.v === 3 && after.self === true && after.a === `BS-${M}-001` && after.src === 'artifact', changes.map((c) => c.collection + ':' + c.op))
    check('E 不送 artifacts create（確認文件只能由上傳建立）', !changes.some((c) => c.collection === 'artifacts' && c.op === 'create'))
    m.wb.destroy()
  }

  /* ── F. 成員 ─────────────────────────────── */
  {
    const m = await mount(MEMBER, null)
    await m.money()
    const nodes = m.all('[data-cf-tree] [data-cf-node]').map((b) => b.getAttribute('data-cf-node'))
    check('F 成員樹：沒有公司、合約與期款', !nodes.includes('company') && !nodes.includes('contract') && nodes.includes('people'), nodes)
    await m.node('people')
    check('F 人事只有自己一列、沒有「產生獎金單」、沒有確認文件分頁', m.all('table[data-ssot-tbl="flPeople"] tr.ssot-r').length === 1 && !m.one('[data-fl-gen]') && !m.one('[data-fl-seg="hSide:docs"]'))
    check('F DOM 沒有確認文件代號、檔名、讀回的值', !/BS-2026-09-003|獎金單_2026Q3|17,600/.test(m.root.innerHTML))
    m.wb.navigate('money', 6)
    await tick(30)
    check('F 成員直接導到公司：邊界說明，沒有公司數字', !m.one('[data-fl-kpi]'))
    m.wb.destroy()
  }

  /* ── G. 已結帳月份 ─────────────────────────────── */
  {
    const s = dbStore()
    ;(s.periods as Row[]).push({ id: M, st: 'closed', by: 'yz', at: 1, checklist: [], findings: [], mailing: {}, reports: [], vat: {}, snapshots: [], log: [] })
    const m = await mount(OWNER, s)
    await m.money(); await m.node('people')
    await m.click(m.one('[data-fl-goconfirm]'), 20)
    check('G 已結帳月份：確認文件只能看（沒有確認按鈕、勾選停用）', !!m.one('[data-fl-confirm]') && !m.one('[data-fl-doconfirm]') && /已結帳，不能確認/.test(m.text('[data-fl-confirm]')), m.text('[data-fl-confirm]').slice(0, 120))
    m.wb.destroy()
  }

  /* ── H. 上傳檔的守門（第 15 輪安全修正 B2、B3）：壓縮炸彈、惡意 XML 在上限內被拒，耗時與記憶體有界 ─── */
  {
    const zlib = await import('node:zlib')
    const docx = (await import(process.env.R15_DOCX_MODULE || '../src/lib/finance/artifact-docx')) as typeof import('../src/lib/finance/artifact-docx')
    /** 一個只有 word/document.xml 的 zip；declared 是寫進檔頭的「解壓後大小」（可以造假）。 */
    const zipOf = (xml: Buffer, declared?: number) => {
      const data = zlib.deflateRawSync(xml, { level: 9 })
      const name = Buffer.from('word/document.xml')
      const size = declared ?? xml.length
      const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(size, 22); local.writeUInt16LE(name.length, 26)
      const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(8, 10); cd.writeUInt32LE(data.length, 20); cd.writeUInt32LE(size, 24); cd.writeUInt16LE(name.length, 28); cd.writeUInt32LE(0, 42)
      const cdOff = 30 + name.length + data.length
      const eocd = Buffer.alloc(22); eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(1, 8); eocd.writeUInt16LE(1, 10); eocd.writeUInt32LE(46 + name.length, 12); eocd.writeUInt32LE(cdOff, 16)
      return Buffer.concat([local, name, data, cd, name, eocd])
    }
    const measure = (buf: Buffer) => {
      const r0 = process.memoryUsage().rss, t0 = Date.now()
      let err = ''
      try { docx.readArtifactDocx(buf) } catch (e) { err = (e as Error).message }
      return { ms: Date.now() - t0, mb: Math.round((process.memoryUsage().rss - r0) / 1e6), err }
    }
    const bomb = zipOf(Buffer.alloc(120 * 1024 * 1024, 0x20), 100)
    const b = measure(bomb)
    check('H 壓縮炸彈（宣告 100 B、實際 120 MB）：拒收、記憶體增加 < 64 MB、1 秒內', b.err.length > 0 && b.mb < 64 && b.ms < 1000 && bomb.length < 2 * 1024 * 1024, b)
    const p = '<w:p><w:r><w:t>獎金 '.repeat(60000)
    const sdt = '<w:sdt><w:sdtPr><w:tag w:val="yz:amount"/></w:sdtPr><w:sdtContent><w:r><w:t>1'.repeat(30000)
    for (const [lb, xml] of [['沒有結尾的段落', p], ['沒有結尾的內容控制項', sdt]] as const) {
      const r = measure(zipOf(Buffer.from('<w:document><w:body>' + xml)))
      check(`H 惡意 XML（${lb}，${Math.round(xml.length / 1e6 * 10) / 10} MB）：線性時間（< 1.5 秒）`, r.ms < 1500, r)
    }
    const many = '<w:p><w:r><w:t>x</w:t></w:r></w:p>'.repeat(30000)
    const m2 = measure(zipOf(Buffer.from('<w:document><w:body>' + many + '</w:body></w:document>')))
    check('H 段落數超過上限（30,000 > 20,000）被拒', /過多/.test(m2.err) && m2.ms < 1500, m2)
  }

  console.log(`\n${pass} passed, ${fail} failed`)
  if (fail) process.exit(1)
}

main().catch((e) => { console.error(e); process.exit(1) })
