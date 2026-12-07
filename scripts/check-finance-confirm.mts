/**
 * 新版介面第 34 輪（PLN-077 · docx F-23、F-24、F-25、F-26、P-19）＋確認層後半（RES-048 ART-4／ART-5）。
 *
 *   npx tsx scripts/check-finance-confirm.mts
 *   npx tsx scripts/check-finance-confirm.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點：
 *   A. F-23 現金與燈號：樹的位置、兩顆燈（hover 計算式）、帳戶只顯示末四碼、推演 3／6／12 個月、逾期不放進任何月、
 *      支出估值就地改（送 cashConfig）、門檻不合理被擋（不送）、名稱塞完整帳號被擋、說明分頁
 *   B. F-24 報告：報告表（來源快照、缺 N 月快照、草稿）、缺快照不能核准、右側預覽不開分頁、核准並匯出（送 periods、鎖快照版本）、
 *      信用檔案五類（報告＝自動）、信用檔案視圖
 *   C. F-25 確認文件：每一版一列（待確認／退回修改／已確認／已取代）、生命、逐欄確認（內容控制項先勾、AI 欄 hover 原文第 N 頁、
 *      沒勾完不能確認）→ facts create；換列再回來勾選不跟著跑（跨物件綁定）；退回修改／作廢要原因；版本比較；
 *      換頁回來狀態還在
 *   D. F-26 成員：樹只有收單與洞察（我的專案、我的薪資）；我的報帳一張表（在途／已付款／草稿、四顆點、現在在等）；
 *      薪資一列「試算（獎金單待確認）」；別人的薪資、確認文件不在 DOM；深連結到現金與燈號、確認文件被導回收件匣
 *   E. P-19 專案財務（負責人）：確認層表（已確認＋差 +5,000、試算、沒有資料 等獎金單、代收代付不計入）、篩選、
 *      右側確認文件 → 逐欄確認（確認並寫入確認層）、瀑布圖、交易唯讀；獎金單抽屜讀確認文件
 */
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'

import type { YuanzhanSeat } from '../src/lib/auth/yuanzhan-actor'
import { operatingToday } from '../src/lib/ui-data/yuanzhan/v5-state'

const args = process.argv.slice(2)
const at = args.indexOf('--runtime')
const runtimePath = at >= 0 ? pathToFileURL(path.resolve(args[at + 1])).href : '../src/components/yuanzhan/v5/runtime.js'
const TODAY = operatingToday()
const M = TODAY.slice(0, 7)
const monthAdd = (m: string, n: number) => { const d = new Date(m + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7) }
const quarterOf = (m: string) => { const q = Math.ceil(Number(m.slice(5)) / 3); return [1, 2, 3].map((i) => `${m.slice(0, 4)}-${String((q - 1) * 3 + i).padStart(2, '0')}`) }
const qLabel = (m: string) => `${m.slice(0, 4)} Q${Math.ceil(Number(m.slice(5)) / 3)}`
const PREV_Q = quarterOf(monthAdd(quarterOf(M)[0], -1))
const CUR_Q = quarterOf(M)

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
const fetchLog: Array<{ url: string; body: string }> = []
let lastBlob: Blob | null = null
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
  win.open = () => ({})
  g.fetch = (url: string, init?: { body?: string }) => {
    fetchLog.push({ url: String(url), body: String(init?.body || '') })
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ version: 0, applied: [], rejected: [] }) })
  }
  ;(globalThis as unknown as { URL: { createObjectURL: (b: Blob) => string; revokeObjectURL: () => void } }).URL.createObjectURL = (b: Blob) => { lastBlob = b; return 'blob:test' }
  ;(globalThis as unknown as { URL: { revokeObjectURL: () => void } }).URL.revokeObjectURL = () => {}
}
const blobText = (b: Blob | null) => new Promise<string>((resolve) => { if (!b) return resolve(''); const r = new dom.window.FileReader(); r.onload = () => resolve(String(r.result)); r.readAsText(b as unknown as globalThis.Blob) })

const OWNER: YuanzhanSeat = { email: 'owner@example.test', actor: 'yz', role: 'owner', canSwitchActor: false }
const MEMBER: YuanzhanSeat = { email: 'member@example.test', actor: 'lily', role: 'member', canSwitchActor: false }
type Row = Record<string, unknown>

async function mount(seat: YuanzhanSeat, store: Record<string, unknown> | null) {
  installGlobals(new JSDOM('<!doctype html><html><body></body></html>'))
  const { createV5State } = await import('../src/lib/ui-data/yuanzhan/v5-state')
  const mod = await import(runtimePath)
  const mountV5 = mod.mountV5 as (root: unknown, state: unknown) => { destroy(): void; navigate(wb: string, tab?: number): void; snapshot(): Record<string, Row[]> }
  const state = store
    ? createV5State('empty', seat, null, 'database', { dayLogs: [], todayIssues: [], lineComments: [], journalComments: [], journalPeer: {}, txns: [], bank: [], periods: [], reimb: [], intake: [], invoices: [], finRuns: [], ...store })
    : createV5State('showcase', seat)
  const init = JSON.parse(JSON.stringify(state)) as Record<string, unknown>
  const root = dom.window.document.createElement('div')
  root.className = 'v5-root'
  dom.window.document.body.appendChild(root)
  const wb = mountV5(root, init)
  await tick()
  const all = (sel: string, scope: ParentNode = root) => [...scope.querySelectorAll(sel)] as HTMLElement[]
  const m = {
    root, wb,
    db: () => wb.snapshot() as unknown as Record<string, unknown>,
    one: (sel: string) => root.querySelector(sel) as HTMLElement | null,
    all,
    text: (sel = '#inner') => flat(root.querySelector(sel)),
    toasts: () => all('.toast').map((t) => flat(t)).join(' | '),
    button: (label: string | RegExp, scope = '') => all(`${scope} button`).find((b) => (typeof label === 'string' ? flat(b).includes(label) : label.test(flat(b)))) || null,
    click: async (el: Element | null | undefined, ms = 15) => { (el as HTMLElement | null)?.click(); await tick(ms) },
    node: async (key: string) => { (root.querySelector(`[data-cf-tree] [data-cf-node="${key}"]`) as HTMLElement | null)?.click(); await tick(25) },
    money: async () => { wb.navigate('money', 0); await tick(25) },
    setVal: (el: Element | null | undefined, v: string, ev = 'input') => { if (!el) return; (el as HTMLInputElement).value = v; el.dispatchEvent(new dom.window.Event(ev, { bubbles: true })) },
    hover: async (el: Element | null | undefined) => { el?.dispatchEvent(new dom.window.Event('mouseenter')); await tick(10) },
    tip: () => flat(root.querySelector('.fl-tip.on')),
    /** 就地改一格：點、填、離開（blur 存檔）。 */
    edit: async (btn: Element | null | undefined, v: string) => {
      ;(btn as HTMLElement | null)?.click(); await tick(15)
      const inp = root.querySelector('[data-tc-in]') as HTMLInputElement | null
      if (!inp) return false
      inp.value = v
      inp.dispatchEvent(new dom.window.Event('blur'))
      await tick(30)
      return true
    },
  }
  return m
}
const commands = () => fetchLog.filter((x) => x.url.includes('/api/company/operating/commands') && x.body).flatMap((x) => { try { return (JSON.parse(x.body).commands || []).flatMap((c: Row) => c.changes as Row[]) } catch { return [] } }) as Row[]

/* ---------- 資料庫模式的資料（全部是測試用的假資料） ---------- */
const P = 'PRJ-C34'
const P2 = 'PRJ-C35'
function snapshot(m: string, v: number) { return { v, at: 1, by: 'yz', data: { month: m, kpi: { income: 100000 * v, expense: -40000, net: 100000 * v - 40000 } } } }
function store(): Record<string, unknown> {
  const prevHost = PREV_Q[2]
  const curHost = CUR_Q[2]
  const periods: Row[] = PREV_Q.map((m) => ({ id: m, st: 'closed', by: 'yz', at: 1, checklist: [], findings: [], mailing: {}, vat: {}, log: [], snapshots: m === prevHost ? [snapshot(m, 1), snapshot(m, 2)] : [snapshot(m, 1)], reports: m === prevHost ? [{ id: 'RPT-BANK-PREV', kind: 'bank', range: qLabel(prevHost), at: Date.UTC(2026, 0, 1), by: 'yz', text: '上一季資金說明', approvedAt: 0, approvedBy: '' }] : [] }))
  if (!periods.some((p) => p.id === curHost)) periods.push({ id: curHost, st: 'open', by: '', at: 0, checklist: [], findings: [], mailing: {}, vat: {}, log: [], snapshots: [], reports: [{ id: 'RPT-BANK-CUR', kind: 'bank', range: qLabel(curHost), at: Date.UTC(2026, 1, 1), by: 'yz', text: '', approvedAt: 0, approvedBy: '' }] })
  return {
    projects: [
      { id: P, t: '柏翰 · Google Workspace 導入', client: '柏翰', owner: 'lily', status: '驗收中', rate: 20, cap: 20, budget: 55000, start: M + '-01', delivery: [] },
      { id: P2, t: 'landoffice SSOT', client: 'landoffice', owner: 'yz', status: '進行中', rate: 10, cap: 10, budget: 0, start: M + '-01', delivery: [] },
    ],
    issues: [{ id: 'ISS-C34', t: '導入', p: P, owner: 'lily', st: 'Doing', pri: 2, size: 'M', rel: [], cf: {}, sub: [] }],
    txns: [
      { id: 'T1', d: M + '-02', t: '柏翰 收入', p: P, cat: '收入', amt: 120000, pass: false, v: ['發票'], files: [], note: '', ledgerRow: 1 },
      { id: 'T2', d: M + '-03', t: '外包 設計', p: P, cat: '外包', amt: -28000, pass: false, v: ['發票'], files: [], note: '', ledgerRow: 2 },
      { id: 'T3', d: M + '-04', t: '金流手續費', p: P, cat: '手續費', amt: -1800, pass: false, v: [], files: [], note: '', ledgerRow: 3 },
      { id: 'T4', d: M + '-05', t: '代收 授權費', p: P, cat: '外包', amt: -60000, pass: true, v: ['發票'], files: [], note: '', ledgerRow: 4 },
    ],
    bank: [{ id: 'B1', d: M + '-02', t: '匯入 柏翰', amt: 120000, m: 'T1' }],
    payroll: [{ who: 'lily', base: 42000, overtime: 1846, milestone: 0, separate: false }, { who: 'yz', base: 0, overtime: 0, milestone: 0, separate: true }],
    accounts: [{ id: 'ACC-1', name: '玉山 活存 1234567890123', kind: 'bank', opening: 1050000, asOf: M + '-01' }, { id: 'ACC-2', name: '舊帳戶 １２３４－５６７８－９０', kind: 'cash', opening: 5000, asOf: M + '-01' }],
    cashConfig: { monthlyBurn: 173000, runwayGreen: 6, runwayAmber: 3, coverageGreen: 1.2, coverageAmber: 0.8, overdueAmber: 14, overdueRed: 30, probCHALLENGEABLE: 0.2, probPROPOSED: 0.5 },
    contracts: [{ id: 'CT-1', p: P, total: 300000, termsDays: 30, clause: '§9.1', signedOn: M + '-01', st: 'active' }],
    terms: [
      { id: 'TM-1', c: 'CT-1', seq: 1, label: '簽約款', amount: 120000, pct: 40, trigger: 'date', ms: '', expectedOn: monthAdd(M, -1) + '-20', invoicedOn: monthAdd(M, -1) + '-15', settledOn: '', st: 'invoiced', txn: '' },
      { id: 'TM-2', c: 'CT-1', seq: 2, label: '驗收款', amount: 100000, pct: 33, trigger: 'milestone', ms: '驗收', expectedOn: monthAdd(M, 1) + '-10', invoicedOn: M + '-01', settledOn: '', st: 'invoiced', txn: '' },
      { id: 'TM-3', c: 'CT-1', seq: 3, label: '尾款', amount: 80000, pct: 27, trigger: 'milestone', ms: '結案', expectedOn: monthAdd(M, 2) + '-10', invoicedOn: '', settledOn: '', st: 'pending', txn: '' },
    ],
    periods,
    milestones: [],
    artifacts: [
      { id: `BS-${M}-001`, kind: 'bonus', p: P, seat: 'lily', period: M, title: '柏翰 獎金單', st: 'extracted', v: 3,
        file: { name: '獎金單_柏翰_v3.docx', sha: 'abc', bytes: 1, at: M + '-11T07:00:00.000Z', by: 'yz' },
        ext: { v: 3, method: 'sdt', fields: [
          { key: 'base', label: '獎金基數', value: 68000, method: 'sdt' },
          { key: 'rate', label: '分配比例（%）', value: 12, method: 'ai', page: 2, quote: '本季獎金率調整為 12%（見附件二）' },
          { key: 'amount', label: '獎金', value: 52000, method: 'sdt' },
          { key: 'note', label: '說明', value: '依可分配毛利', method: 'sdt' },
        ] },
        versions: [
          { v: 3, method: 'sdt', fields: [{ key: 'amount', label: '獎金', value: 52000 }, { key: 'rate', label: '分配比例（%）', value: 12 }], at: M + '-11T07:00:00.000Z', by: 'yz' },
          { v: 2, method: 'sdt', fields: [{ key: 'amount', label: '獎金', value: 50000 }, { key: 'rate', label: '分配比例（%）', value: 10 }], at: M + '-08T07:00:00.000Z', by: 'yz' },
        ],
        confirmedV: null, confirmedBy: '', confirmedAt: '', self: false, history: [
          { at: M + '-08T07:00:00.000Z', by: 'yz', status: 'extracted', versionSeq: 2, note: 'sdt 4 欄' },
          { at: M + '-09T07:00:00.000Z', by: 'yz', status: 'returned', versionSeq: 2, note: '比例要改' },
          { at: M + '-11T07:00:00.000Z', by: 'yz', status: 'extracted', versionSeq: 3, note: 'sdt 4 欄' },
        ] },
      { id: `BG-${M}-001`, kind: 'budget', p: P, seat: '', period: M, title: '柏翰 預算單', st: 'confirmed', v: 2,
        file: { name: '預算單_柏翰_v2.docx', sha: 'def', bytes: 1, at: M + '-03T07:00:00.000Z', by: 'yz' },
        ext: { v: 2, method: 'sdt', fields: [{ key: 'projectBudget', label: '專案預算', value: 60000, method: 'sdt' }] },
        confirmedV: 2, confirmedBy: 'yz', confirmedAt: M + '-03T08:00:00.000Z', self: true, history: [{ at: M + '-02T07:00:00.000Z', by: 'yz', status: 'extracted', versionSeq: 1, note: '' }, { at: M + '-03T08:00:00.000Z', by: 'yz', status: 'confirmed', versionSeq: 2, note: '' }] },
      { id: `BG-${M}-002`, kind: 'budget', p: P2, seat: '', period: M, title: 'landoffice 預算單', st: 'in_review', v: 0, file: null,
        ext: { v: 0, method: 'draft', fields: [{ key: 'projectBudget', label: '專案預算', value: 90000, method: 'draft' }] }, confirmedV: null, history: [{ at: M + '-05T07:00:00.000Z', by: 'yz', status: 'in_review', versionSeq: 0, note: 'AI 草稿' }] },
    ],
    facts: [{ id: 'CF-1', f: 'budget.projectBudget', p: P, seat: '', period: M, value: 60000, src: 'artifact', label: '預算單 v2', a: `BG-${M}-001`, v: 2, method: 'sdt', sys: 55000, by: 'yz', at: M + '-03T08:00:00.000Z', self: true, note: '', sup: '' }],
  }
}

async function main() {
  /* ── A. F-23 現金與燈號 ─────────────────────────────── */
  {
    fetchLog.length = 0
    const m = await mount(OWNER, store())
    await m.money()
    const ins = (() => { const head = m.all('[data-cf-tree] .om-th').find((h) => flat(h) === '洞察'); const out: string[] = []; for (let el = head?.nextElementSibling; el && !el.classList.contains('om-th'); el = el.nextElementSibling) out.push(flat(el).replace(/[!\d]+$/, '')); return out })()
    check('A 洞察樹：公司｜專案｜人事｜合約與期款｜現金與燈號｜報告｜確認文件', ins.join('|') === '公司|專案|人事|合約與期款|現金與燈號|報告|確認文件', ins)
    await m.node('cash')
    check('A F-23 新頁面：兩顆燈＋帳戶表＋推演', !!m.one('[data-fcf-page="cash"]') && m.all('[data-fcf-light]').length === 2 && !!m.one('[data-fcf-accounts]') && !!m.one('[data-fcf-forecast]'))
    check('A 標題是一句話（兩顆燈指向什麼）', /兩顆燈/.test(m.text('[data-fcf-page="cash"] .om-title')), m.text('[data-fcf-page="cash"] .om-title'))
    check('A 帳戶燈寫計算式（可動用現金 ÷ 每月支出）', /可動用現金 [\d,]+ ÷ 每月支出 173,000/.test(m.text('[data-fcf-light="account"]')), m.text('[data-fcf-light="account"]'))
    await m.hover(m.one('[data-fcf-light="term"]'))
    check('A hover 期款燈看計算方式（只認合約與客戶付款習慣）', /合約期款與客戶付款習慣/.test(m.tip()), m.tip())
    check('A 帳戶只顯示名稱與末四碼：完整帳號不在 DOM（全形、－ 分段的舊資料也遮）', !m.root.innerHTML.includes('1234567890123') && !m.root.innerHTML.includes('１２３４') && !m.root.innerHTML.includes('5678') && /玉山 活存 \*\*\*\*0123/.test(m.text('[data-fcf-accounts]')) && /舊帳戶 \*\*\*\*7890/.test(m.text('[data-fcf-accounts]')), m.text('[data-fcf-accounts]').slice(0, 120))
    check('A 推演預設 6 個月', m.all('[data-fcf-month]').length === 6)
    await m.click(m.one('[data-fcf-hz="12"]'))
    check('A 期間 12 個月 → 12 欄', m.all('[data-fcf-month]').length === 12)
    await m.click(m.one('[data-fcf-hz="3"]'))
    check('A 期間 3 個月 → 3 欄', m.all('[data-fcf-month]').length === 3)
    check('A 逾期的不放進任何一個月（只進催款與期款燈）', /逾期的 120,000 不放進任何一個月/.test(m.text('[data-fcf-odnote]')), m.text('[data-fcf-forecast]').slice(-80))
    await m.click(m.one('[data-fcf-seg="cView:table"]'))
    check('A 推演圖／表切換：表', m.one('[data-fcf-forecast]')?.getAttribute('data-fcf-forecast') === 'table' && !!m.one('[data-fcf-forecast] table'))
    await m.click(m.one('[data-fcf-seg="cView:chart"]'))
    // 每月支出估值就地改 → cashConfig
    fetchLog.length = 0
    const ok = await m.edit(m.one('[data-fcf-burn] .tc-v'), '180000')
    await tick(60)
    const cc = commands().find((c) => c.collection === 'cashConfig')
    if (process.env.DBG) console.log(JSON.stringify(fetchLog.map((f) => [f.url, f.body.slice(0, 300)])))
    check('A 每月支出估值點一格就改 → 送 cashConfig（180,000）', ok && ((m.db().cashConfig as Row).monthlyBurn === 180000) && !!cc && ((cc.after as Row).monthlyBurn === 180000), [ok, (m.db().cashConfig as Row).monthlyBurn, cc && cc.after])
    // 門檻：綠比黃小 → 擋
    fetchLog.length = 0
    const green = m.all('[data-fcf-side="th"] .tc-v')[0]
    await m.edit(green, '2')
    check('A 門檻不合理（綠 2 個月 < 黃 3）被擋：值不變、不送', (m.db().cashConfig as Row).runwayGreen === 6 && !commands().some((c) => c.collection === 'cashConfig') && /要大於等於/.test(m.toasts()), [(m.db().cashConfig as Row).runwayGreen, m.toasts()])
    // 帳戶名稱塞完整帳號 → 擋
    fetchLog.length = 0
    await m.edit(m.one('table[data-ssot-tbl="fcfAcct"] td[data-col="name"] .tc-v'), '台新 0123456789')
    check('A 帳戶名稱塞完整帳號被擋（不存、不送）', !JSON.stringify(m.db().accounts).includes('0123456789') && !commands().some((c) => c.collection === 'accounts'), m.toasts())
    // 第 34 輪安全修正 B1：繞法（全形數字、/、_、雙空白、全形－、en dash、* 分段、阿拉伯-印度數字）一律擋
    const tricks = ['玉山 １２３４５６７８９', '玉山 1234/5678/90', '玉山 1234_5678_90', '玉山 12  34  56', '玉山 1234－5678', '玉山 1234–5678', '玉山 12*34*56*78', '玉山 ١٢٣٤٥٦٧٨']
    const leaked: string[] = []
    for (const t of tricks) {
      fetchLog.length = 0
      await m.edit(m.one('table[data-ssot-tbl="fcfAcct"] td[data-col="name"] .tc-v'), t)
      if (commands().some((c) => c.collection === 'accounts') || JSON.stringify(m.db().accounts).includes(t)) leaked.push(t)
    }
    check('A 完整帳號的繞法（全形、/、_、雙空白、全形－、–、* 分段、阿拉伯-印度數字）都被擋：不存、不送', leaked.length === 0, leaked)
    const fs = await import('node:fs')
    const srvSrc = fs.readFileSync('src/lib/services/operating-commands.service.ts', 'utf8')
    const uiSrc = fs.readFileSync('src/components/yuanzhan/v5/finance-confirm.source.js', 'utf8')
    const pat = String.raw`/\p{Nd}(?:[^\p{L}\p{Nd}]{0,3}\p{Nd}){4,}/u`
    check('A 帳號規則：伺服器與畫面是同一條（先 NFKC）', srvSrc.includes('CASH_ACCOUNT_FULL_NUMBER = ' + pat) && uiSrc.includes('FCF_ACCOUNT_FULL_NUMBER = ' + pat) && srvSrc.includes('normalize("NFKC")') && uiSrc.includes("normalize('NFKC')"), pat)
    // 第 43 輪（第 34 輪複驗 carry）：零寬字元夾在數字中間、中文數字連串，畫面也擋（伺服器同一條，roundtrip R43 驗）
    const tricks43 = ['玉山 1\u200b2\u200b3\u200b4\u200b5\u200b6\u200b7\u200b8', '玉山 12\u200b\u200b\u200b\u200b34\u200b\u200b\u200b\u200b56\u200b\u200b\u200b\u200b78', '玉山 一二三四五六七八', '玉山 壹貳參肆伍陸柒捌', '玉山 〇八一二三四五', '玉山 1\u2060234-5\ufeff678']
    const leaked43: string[] = []
    for (const t of tricks43) {
      fetchLog.length = 0
      await m.edit(m.one('table[data-ssot-tbl="fcfAcct"] td[data-col="name"] .tc-v'), t)
      if (commands().some((c) => c.collection === 'accounts') || JSON.stringify(m.db().accounts).includes(t)) leaked43.push(JSON.stringify(t))
    }
    check('A 零寬字元與中文數字連串也算完整帳號：畫面不存、不送', leaked43.length === 0, leaked43)
    check('A 帳號規則：判定前兩邊都刪 \\p{Cf}、換中文數字（同一張對照表）', srvSrc.includes('.replace(/\\p{Cf}/gu, "")') && uiSrc.includes(".replace(/\\p{Cf}/gu, '')") && srvSrc.includes('壹: "1"') && uiSrc.includes("'壹': '1'") && srvSrc.includes('isFullAccountNumber = (name: string) => CASH_ACCOUNT_FULL_NUMBER.test(accountDigitsView(name))') && uiSrc.includes('FCF_ACCOUNT_FULL_NUMBER.test(fcfAccountDigits(name))'))
    await m.click(m.one('[data-fcf-seg="cSide:why"]'))
    check('A 右側「說明」：兩顆燈為什麼分開看', /兩顆燈為什麼分開看/.test(m.text('[data-fcf-side="why"]')) && /帳戶燈/.test(m.text('[data-fcf-side="why"]')))
    // 換頁回來資料還在
    await m.node('ledger'); await m.node('cash')
    check('A 換頁回來：支出估值仍是 180,000', /180,000/.test(m.text('[data-fcf-burn]')), m.text('[data-fcf-burn]'))
    m.wb.destroy()
  }

  /* ── B. F-24 對外報告與信用檔案 ─────────────────────────────── */
  {
    fetchLog.length = 0
    const m = await mount(OWNER, store())
    await m.money(); await m.node('report')
    check('B F-24 新頁面：報告表＋信用檔案室＋右側預覽', !!m.one('[data-fcf-page="report"] table[data-ssot-tbl="fcfReports"]') && !!m.one('[data-fcf-credit]') && !!m.one('[data-fcf-side="pre"]'))
    const st = (k: string) => m.text(`table[data-ssot-tbl="fcfReports"] tr[data-ssot-key$="${k}"] td[data-col="st"]`)
    check('B 狀態：本季缺月份快照、上一季草稿', /缺 .*月快照/.test(st('RPT-BANK-CUR')) && st('RPT-BANK-PREV') === '草稿', [st('RPT-BANK-CUR'), st('RPT-BANK-PREV')])
    check('B 來源快照寫在列上（每月版本；上一季最後一個月 v2）', new RegExp(`${Number(PREV_Q[2].slice(5))} 月 v2`).test(m.text(`tr[data-ssot-key$="RPT-BANK-PREV"] td[data-col="src"]`)), m.text(`tr[data-ssot-key$="RPT-BANK-PREV"] td[data-col="src"]`))
    await m.click(m.one(`tr[data-ssot-key$="RPT-BANK-CUR"]`))
    check('B 缺快照：「核准並匯出 PDF」不能按', (m.one('[data-fcf-approve]') as HTMLButtonElement | null)?.disabled === true && /封帳快照/.test(m.text('[data-fcf-side="pre"]')))
    await m.click(m.one(`tr[data-ssot-key$="RPT-BANK-PREV"]`))
    check('B 右側預覽（不開新分頁）：草稿浮水印、資金與營運報告、負責人說明', /尚未核准/.test(m.text('[data-fcf-preview]')) && /資金與營運報告/.test(m.text('[data-fcf-preview]')) && /上一季資金說明/.test(m.text('[data-fcf-preview]')) && lastBlob === null)
    fetchLog.length = 0
    await m.click(m.one('[data-fcf-approve]'))
    await tick(500)
    const pc = commands().find((c) => c.collection === 'periods' && c.id === PREV_Q[2])
    const rep = (((pc?.after as Row)?.reports || []) as Row[]).find((r) => r.id === 'RPT-BANK-PREV')
    check('B 核准並匯出 → 送 periods（核准、鎖住快照版本）', !!rep && Number(rep.approvedAt) > 0 && (rep.snaps as Row)?.[PREV_Q[2]] === 2, rep)
    const opened = await blobText(lastBlob)
    check('B 核准後才匯出：沒有草稿字樣', !!opened && !opened.includes('尚未核准') && opened.includes('資金與營運報告'), opened.slice(0, 80))
    check('B 已核准：狀態「已核准」、按鈕換成「匯出 PDF」', /已核准/.test(st('RPT-BANK-PREV')) && !!m.one('[data-fcf-export]'))
    check('B 沒有任何寄信或對外發送的請求', !fetchLog.some((x) => /mail|send|line|notify/i.test(x.url)), fetchLog.map((x) => x.url))
    await m.click(m.one('[data-fcf-seg="rSide:log"]'))
    check('B 紀錄：建立、核准（鎖住的版本）', /建立草稿/.test(m.text('[data-fcf-side="log"]')) && /核准（數字鎖在/.test(m.text('[data-fcf-side="log"]')))
    const credit = m.all('table[data-ssot-tbl="fcfCredit"] tr.ssot-r').map((tr) => flat(tr.querySelector('td[data-col="c"]')))
    check('B 信用檔案五類', credit.join('|') === '公司|稅務|銀行|合約|報告', credit)
    check('B 報告類＝自動（核准過的報告）', /自動/.test(m.text('table[data-ssot-tbl="fcfCredit"] tr[data-ssot-key="report"]')) && /已核准/.test(m.text('table[data-ssot-tbl="fcfCredit"] tr[data-ssot-key="report"]')))
    check('B 其他類列尾「上傳」＋更多選單', m.all('[data-fcf-credit-up]').length === 4 && m.all('[data-fcf-credit-more]').length === 4)
    await m.click(m.one('[data-fcf-seg="rView:credit"]'))
    check('B 視圖「信用檔案」', !!m.one('[data-fcf-page="credit"] table[data-ssot-tbl="fcfCredit"]'))
    m.wb.destroy()
  }

  {
    // 示範站（快照不一定帶 data.month）：點每一份報告都不丟錯，右側都換成那一份的預覽（第 34 輪畫面驗證 B1）
    const m = await mount(OWNER, null)
    await m.money(); await m.node('report')
    const errs: string[] = []
    dom.window.addEventListener('error', (e) => errs.push(String((e as ErrorEvent).message)))
    const origErr = console.error
    console.error = (...a: unknown[]) => { errs.push(a.map(String).join(' ')); }
    const keys = m.all('table[data-ssot-tbl="fcfReports"] tr.ssot-r').map((tr) => tr.getAttribute('data-ssot-key') || '')
    const seen: string[] = []
    for (const k of keys) {
      let threw = ''
      try { (m.one(`table[data-ssot-tbl="fcfReports"] tr[data-ssot-key="${k}"]`) as HTMLElement | null)?.click() } catch (e) { threw = String(e) }
      await tick(20)
      const range = m.text(`table[data-ssot-tbl="fcfReports"] tr[data-ssot-key="${k}"] td[data-col="range"]`)
      seen.push(`${k}:${threw ? 'THREW ' + threw : new RegExp(range.replace(/\s+/g, ' ')).test(m.text('[data-fcf-preview]')) ? 'ok' : 'nopreview'}`)
    }
    console.error = origErr
    check('B 示範站：點每一份報告（銀行版 Q3、Q2、政府版）都不丟錯，右側換成那一份的預覽', keys.length === 3 && seen.every((s) => s.endsWith(':ok')) && !errs.length, { seen, errs })
    await m.click(m.one('table[data-ssot-tbl="fcfReports"] tr[data-ssot-key$="RPT-2026Q3-BANK"]'))
    check('B 缺 9 月快照：預覽標「缺快照」、「核准並匯出 PDF」被擋', /9 月.*缺快照/.test(m.text('[data-fcf-preview]')) && (m.one('[data-fcf-approve]') as HTMLButtonElement | null)?.disabled === true, m.text('[data-fcf-preview]').slice(0, 200))
    await m.click(m.one('table[data-ssot-tbl="fcfReports"] tr[data-ssot-key$="RPT-2026Q2-BANK"]'))
    check('B 已核准的 Q2：預覽沒有草稿字樣、只剩「匯出 PDF」', !/尚未核准/.test(m.text('[data-fcf-preview]')) && /資金與營運報告/.test(m.text('[data-fcf-preview]')) && !!m.one('[data-fcf-export]') && !m.one('[data-fcf-approve]'))
    m.wb.destroy()
  }

  /* ── C. F-25 確認文件 ─────────────────────────────── */
  {
    fetchLog.length = 0
    const m = await mount(OWNER, store())
    await m.money(); await m.node('docs')
    check('C F-25 標題：確認文件 · 1 份待你確認', /確認文件 · 1 份待你確認/.test(m.text('[data-fcf-page="docs"] .om-title')), m.text('[data-fcf-page="docs"] .om-title'))
    const stOf = (k: string) => m.text(`table[data-ssot-tbl="fcfDocs"] tr[data-ssot-key="${k}"] td[data-col="st"]`)
    check('C 每一版一列：v3 待確認、v2 退回修改、預算單 v2 已確認、v1 已取代、AI 草稿 v0 修改中', stOf(`BS-${M}-001@3`) === '待確認' && stOf(`BS-${M}-001@2`) === '退回修改' && stOf(`BG-${M}-001@2`) === '已確認' && stOf(`BG-${M}-001@1`) === '已取代' && stOf(`BG-${M}-002@0`) === '修改中', [stOf(`BS-${M}-001@3`), stOf(`BS-${M}-001@2`), stOf(`BG-${M}-001@2`), stOf(`BG-${M}-001@1`), stOf(`BG-${M}-002@0`)])
    check('C 預算單期間寫「整案」', m.text(`tr[data-ssot-key="BG-${M}-001@2"] td[data-col="period"]`) === '整案')
    check('C 一份文件的生命：選到待確認 → 走到「已抽出」', m.all('[data-fcf-life] .fcf-step.on').length === 4 && flat(m.one('[data-fcf-life] .fcf-step.now')) === '已抽出')
    const cb = (k: string) => m.one(`[data-fcf-field="${k}"] input[type="checkbox"]`) as HTMLInputElement | null
    check('C 逐欄確認：內容控制項讀回的先勾、AI 讀的沒勾', cb('amount')?.checked === true && cb('rate')?.checked === false)
    check('C 文件值 vs 系統試算並列（獎金 52,000）', /52,000/.test(m.text('[data-fcf-field="amount"]')))
    await m.hover(m.one('[data-fcf-field="rate"] [data-fcf-quote]'))
    check('C hover AI 讀的欄：原文引句＋第 2 頁', /本季獎金率調整為 12%/.test(m.tip()) && /第 2 頁/.test(m.tip()), m.tip())
    // assert-change: Owner #64 部分確認：勾幾欄確認幾欄，不再要求每欄都勾完；按鈕寫勾了幾欄、旁邊寫還有幾欄沒勾
    check('C 沒勾完也能確認勾了的（確認 3 欄・還有 1 欄沒勾）', /確認 3 欄/.test(m.text('[data-fcf-confirm]')) && /還有 1 欄沒勾/.test(m.text('[data-fcf-side="cf"]')), m.text('[data-fcf-side="cf"]').slice(0, 200))
    // 跨物件綁定：勾了 rate 換到另一列，再回來不帶著勾選；確認寫回原本那份
    const t1 = cb('rate'); if (t1) { t1.checked = true; t1.dispatchEvent(new dom.window.Event('change')) }
    await tick(10)
    await m.click(m.one(`table[data-ssot-tbl="fcfDocs"] tr[data-ssot-key="BG-${M}-001@2"]`))
    check('C 換到另一份：右側換成那一份（預算單）', /預算單_柏翰_v2/.test(m.text('[data-fcf-side="cf"]')))
    await m.click(m.one(`table[data-ssot-tbl="fcfDocs"] tr[data-ssot-key="BS-${M}-001@3"]`))
    check('C 換回來：勾選回到預設（不跟著別份跑）', cb('rate')?.checked === false)
    const t2 = cb('rate'); if (t2) { t2.checked = true; t2.dispatchEvent(new dom.window.Event('change')) }
    await tick(10)
    check('C 上傳的人自己確認要勾「自核」', (m.one('[data-fcf-confirm]') as HTMLButtonElement | null)?.disabled === true && !!m.one('[data-fl-self]'))
    const self = m.one('[data-fl-self]') as HTMLInputElement | null
    if (self) { self.checked = true; self.dispatchEvent(new dom.window.Event('change')) }
    await tick(10)
    fetchLog.length = 0
    await m.click(m.one('[data-fcf-confirm]'), 60)
    await tick(200)
    const fc = commands().find((c) => c.collection === 'facts' && c.op === 'create')
    const after = (fc?.after || {}) as Row
    check('C 確認 → facts create（52,000、文件 v3、自核、對到 BS 文件）', !!fc && after.value === 52000 && after.v === 3 && after.self === true && after.a === `BS-${M}-001` && after.p === P && after.seat === 'lily', after)
    check('C 不送 artifacts create（確認文件只能由上傳建立）', !commands().some((c) => c.collection === 'artifacts' && c.op === 'create'))
    await m.node('company'); await m.node('docs')
    check('C 換頁回來：那一版變「已確認」', stOf(`BS-${M}-001@3`) === '已確認', stOf(`BS-${M}-001@3`))
    // 版本比較
    await m.click(m.one('[data-fcf-seg="dSide:ver"]'))
    check('C 版本分頁：比較 v2 與 v3（50,000 → 52,000）', /比較 v2 與 v3/.test(m.text('[data-fcf-side="ver"]')) && /50,000/.test(m.text('[data-fcf-side="ver"]')) && /52,000/.test(m.text('[data-fcf-side="ver"]')))
    m.wb.destroy()
  }
  {
    // 退回修改／作廢要寫原因
    fetchLog.length = 0
    const m = await mount(OWNER, store())
    await m.money(); await m.node('docs')
    await m.click(m.one('[data-fcf-return]'))
    await m.click(m.one('[data-fcf-reason-ok]'))
    check('C 退回修改沒寫原因：擋下、不送', /要寫原因/.test(m.toasts()) && !commands().some((c) => c.collection === 'artifacts'))
    m.setVal(m.one('.fcf-reason'), '比例寫錯，請改回 10%')
    await m.click(m.one('[data-fcf-reason-ok]'), 60)
    await tick(150)
    const ac = commands().find((c) => c.collection === 'artifacts' && c.op === 'update')
    check('C 退回修改 → 送 artifacts（returned＋原因）', !!ac && (ac.after as Row).st === 'returned' && (ac.after as Row).returnReason === '比例寫錯，請改回 10%', ac && ac.after)
    check('C 退回後那一版顯示「退回修改」、不能再確認', m.text(`table[data-ssot-tbl="fcfDocs"] tr[data-ssot-key="BS-${M}-001@3"] td[data-col="st"]`) === '退回修改' && !m.one('[data-fcf-confirm]'))
    fetchLog.length = 0
    await m.click(m.one('[data-fcf-void]'))
    await m.click(m.one('[data-fcf-reason-ok]'))
    check('C 作廢沒寫原因：擋下、不送', !commands().some((c) => c.collection === 'artifacts'))
    m.wb.destroy()
  }

  /* ── D. F-26 成員 ─────────────────────────────── */
  {
    const m = await mount(MEMBER, null)
    await m.money()
    const nodes = m.all('[data-cf-tree] [data-cf-node]').map((b) => b.getAttribute('data-cf-node'))
    check('D 成員樹只有收單與洞察（沒有帳本、對帳、月結、現金與燈號、報告、確認文件）', nodes.join(',') === 'inbox,mine,vault,project,people', nodes)
    check('D 收起來的面切換器上，成員的「面」沒有帳務（外框左樹不會補出「帳務」入口）', !m.all('#tabs .cf-face').some((b) => /帳務/.test(flat(b))) && m.all('#tabs .cf-face').length >= 2, m.all('#tabs .cf-face').map((b) => flat(b)))
    await m.node('mine')
    check('D 我的報帳：一張表＋標題「還有 N 沒拿回」＋拍照', !!m.one('[data-fcf-page="mine"] table[data-ssot-tbl="fcfMine"]') && /我的報帳：還有 [\d,]+ 沒拿回|都拿回來了/.test(m.text('[data-fcf-page="mine"] .om-title')) && !!m.one('[data-fcf-camera]'), m.text('[data-fcf-page="mine"] .om-title'))
    check('D 分組：在途／已付款／草稿（有資料的才出現）', m.all('table[data-ssot-tbl="fcfMine"] tr.ssot-g').length >= 1 && m.all('table[data-ssot-tbl="fcfMine"] tr.ssot-g').every((g) => /在途|已付款|草稿/.test(flat(g))))
    const dotsOf = (label: string) => { const tr = m.all('table[data-ssot-tbl="fcfMine"] tr.ssot-r').find((r) => /等宇星核准|已核准 · 等付款|已付款/.test(flat(r.querySelector('td[data-col="wait"]'))) && flat(r.querySelector('td[data-col="wait"]')).startsWith(label)); return tr ? [...tr.querySelectorAll('.fcf-dots i')].map((i) => (i.classList.contains('done') ? 'd' : i.classList.contains('now') ? 'n' : '_')).join('') : '' }
    check('D 四顆點：等核准＝●●◉○、等付款＝●●●◉、已付款＝●●●●', dotsOf('等宇星核准') === 'ddn_' && dotsOf('已核准') === 'dddn' && dotsOf('已付款') === 'dddd', [dotsOf('等宇星核准'), dotsOf('已核准'), dotsOf('已付款')])
    check('D 四顆點與「現在在等」', m.all('table[data-ssot-tbl="fcfMine"] .fcf-dots').length >= 1 && m.all('table[data-ssot-tbl="fcfMine"] td[data-col="wait"] .ssot-st').length >= 1)
    await m.hover(m.one('table[data-ssot-tbl="fcfMine"] .fcf-dots'))
    check('D hover 狀態點看每一步', /狀態軸/.test(m.tip()) && /已送/.test(m.tip()), m.tip())
    check('D 我的薪資試算一列：專案獎金標「試算（獎金單待確認）」', m.all('[data-fcf-mypay] table[data-ssot-tbl="flPeople"] tr.ssot-r').length === 1 && /試算（獎金單待確認）/.test(m.text('[data-fcf-mypay]')), m.text('[data-fcf-mypay]').slice(0, 160))
    check('D DOM 沒有確認文件代號、檔名、讀回的值、別人的薪資列', !/BS-2026-09-003|獎金單_2026Q3|17,600|data-ssot-key="yz"/.test(m.root.innerHTML))
    check('D 沒有確認、退回、作廢、產生範本的入口', !m.one('[data-fcf-confirm], [data-fcf-return], [data-fcf-void], [data-fcf-gen], [data-fcf-up]'))
    await m.node('people')
    check('D 我的薪資：只有自己一列', m.all('table[data-ssot-tbl="flPeople"] tr.ssot-r').length === 1 && !!m.one('[data-fcf-page="mypay"]'))
    // 深連結：分頁索引 12＝現金與燈號、13＝確認文件（往後加，不動既有索引）→ 成員回收件匣
    m.wb.navigate('money', 13)
    await tick(40)
    check('D 成員深連結到「確認文件」被導回收件匣（沒有那一頁）', !m.one('[data-fcf-page="docs"]') && !m.one('[data-fcf-page="cash"]'))
    m.wb.navigate('money', 12)
    await tick(40)
    check('D 成員深連結到「現金與燈號」被導回收件匣', !m.one('[data-fcf-page="cash"]') && !/可存活月數/.test(m.root.innerHTML))
    m.wb.destroy()
  }

  /* ── E. P-19 專案財務（負責人） ─────────────────────────────── */
  {
    fetchLog.length = 0
    const m = await mount(OWNER, store())
    const s = (m.wb as unknown as { navigate(wb: string, tab?: number): void })
    s.navigate('project', 0)
    await tick(30)
    // 進柏翰、切到「財務」分頁
    const tabBtn = m.all('#tabs .tab').find((b) => flat(b).startsWith('財務'))
    ;(m.root.querySelector('[data-pm-pick], .pm-picker') as HTMLElement | null)
    await m.click(tabBtn, 40)
    let page = m.one('[data-fcf-page="pfin"]')
    if (!page || !/柏翰/.test(m.text('.pm-head'))) {
      // 預設專案不是柏翰：在總表點柏翰再切財務
      ;(m.wb as unknown as { navigate(wb: string, tab?: number): void }).navigate('project', 0)
      await tick(20)
    }
    page = m.one('[data-fcf-page="pfin"]')
    check('E P-19 新頁面：確認層表＋右側確認文件；專案名稱只在專案頁頭出現一次', !!page && !!m.one('table[data-ssot-tbl="fcfLayer"]') && !!m.one('[data-fcf-side="docs"]') && !m.one('[data-fcf-page="pfin"] .om-title'))
    const cell = (label: string, col: string) => { const tr = m.all('table[data-ssot-tbl="fcfLayer"] tr.ssot-r').find((r) => flat(r.querySelector('td[data-col="l"]')) === label); return flat(tr?.querySelector(`td[data-col="${col}"]`)) }
    check('E 未稅收入：試算 120,000（帳本 1 筆）', /試算 120,000/.test(cell('未稅收入', 'eff')) && /帳本 1 筆/.test(cell('未稅收入', 'src')), [cell('未稅收入', 'eff'), cell('未稅收入', 'src')])
    check('E 代收代付（排除）：不計入、標 §9.3', /-?−?60,000 不計入|60,000 不計入/.test(cell('代收代付（排除）', 'eff')) && /§9.3/.test(cell('代收代付（排除）', 'src')), cell('代收代付（排除）', 'eff'))
    check('E 專案預算：已確認 60,000、試算 55,000、差 +5,000、來源預算單 v2', /已確認 60,000/.test(cell('專案預算', 'eff')) && /55,000/.test(cell('專案預算', 'sys')) && cell('專案預算', 'diff') === '+5,000' && /預算單 v2/.test(cell('專案預算', 'src')), [cell('專案預算', 'eff'), cell('專案預算', 'diff'), cell('專案預算', 'src')])
    check('E 專案獎金 · Lily：沒有資料 等獎金單、系統試算並列', /沒有資料 等獎金單/.test(cell('專案獎金 · Lily', 'eff')) && /[\d,]+/.test(cell('專案獎金 · Lily', 'sys')) && /獎金單 v3 待確認/.test(cell('專案獎金 · Lily', 'src')), [cell('專案獎金 · Lily', 'eff'), cell('專案獎金 · Lily', 'src')])
    const chips = m.all('[data-fcf-pf]').map((b) => flat(b))
    check('E 篩選：全部／已確認／系統試算／沒有資料／確認後有變動（帶數字）', chips.length === 5 && /已確認 1/.test(chips[1]) && /沒有資料 1/.test(chips[3]), chips)
    await m.click(m.one('[data-fcf-pf="confirmed"]'))
    check('E 篩選「已確認」只剩專案預算', m.all('table[data-ssot-tbl="fcfLayer"] tr.ssot-r').length === 1 && /專案預算/.test(m.text('table[data-ssot-tbl="fcfLayer"]')))
    await m.click(m.one('[data-fcf-pf="all"]'))
    check('E 表格下一行：交易在金流、這裡只讀；獎金乘在可分配毛利（§9、§10）', /交易在金流新增與鎖帳；這裡只讀/.test(m.text('[data-fcf-pnote]')) && /§9、§10/.test(m.text('[data-fcf-pnote]')))
    check('E 右側確認文件：預算單 v2 已確認、獎金單 v3 審核中', /預算單 · 整案\s?v2 已確認/.test(m.text('[data-fcf-side="docs"]')) && /獎金單 · .*\s?v3 審核中/.test(m.text('[data-fcf-side="docs"]')), m.text('[data-fcf-side="docs"]').slice(0, 200))
    check('E 選了待審的獎金單：逐欄確認、主按鈕「確認並寫入確認層」、退回修改、下載範本', /逐欄確認：抽取值 vs 系統試算/.test(m.text('[data-fcf-side="docs"]')) && /確認並寫入確認層/.test(m.text('[data-fcf-confirm]')) && !!m.one('[data-fcf-side="docs"] [data-fcf-return]') && /下載範本（已預填專案與帳本數字）/.test(m.text('[data-fcf-side="docs"]')))
    check('E maker-checker 說明', /maker-checker/.test(m.text('[data-fcf-side="docs"]')))
    await m.click(m.one('[data-fcf-seg="pView:wf"]'))
    check('E 視圖「瀑布圖」：可分配毛利怎麼來（每根柱子來自帳本）', !!m.one('[data-fcf-wf] .fl-wf'))
    await m.click(m.one('[data-fcf-seg="pView:tx"]'))
    check('E 視圖「交易」：唯讀表（4 筆）、沒有新增交易，只有到金流的連結', m.all('table[data-ssot-tbl="fcfPTx"] tr.ssot-r').length === 4 && !m.one('[data-fcf-page="pfin"] .tc-v, [data-fcf-page="pfin"] .cf-gap') && !!m.one('[data-fcf-toledger]') && !/新增交易/.test(m.text('[data-fcf-page="pfin"] .ssot-main').replace('到金流帳本新增交易', '')))
    await m.click(m.one('[data-fcf-toledger]'), 40)
    check('E 到金流帳本（篩這個專案）', !!m.one('[data-fb-page="ledger"]'))
    m.wb.destroy()
  }
  {
    // 獎金單抽屜讀確認文件（不再寫死 BS-2026-09-003）
    const m = await mount(OWNER, store())
    const src = (await import('node:fs')).readFileSync(new URL(runtimePath, import.meta.url).pathname.startsWith('/') ? new URL(runtimePath, import.meta.url) : runtimePath, 'utf8') as string
    check('E 原型寫死的「獎金單 BS-2026-09-003」連動與抽屜都改讀確認文件', !src.includes("peek('bonus','PRJ-2026-004')") && !/sub: 'BS-2026-09-003 · 附件二'/.test(src.slice(src.lastIndexOf('DRAWERS.bonus'))))
    m.wb.destroy()
  }


  /* ── G. 第 43 輪（Owner #64／#65／#67；RES-048 ART-6）：部分確認、報價單與驗收單、雲端轉 PDF ── */
  {
    // #64 部分確認：只勾內容控制項讀回的 3 欄（不勾 AI 讀的比例）→ 確認 3 欄 → 「部分確認」；再勾剩下 1 欄 → 「已確認」
    fetchLog.length = 0
    const m = await mount(OWNER, store())
    await m.money(); await m.node('docs')
    const cb = (k: string) => m.one(`[data-fcf-field="${k}"] input[type="checkbox"]`) as HTMLInputElement | null
    const self = m.one('[data-fl-self]') as HTMLInputElement | null
    if (self) { self.checked = true; self.dispatchEvent(new dom.window.Event('change')) }
    await tick(10)
    check('G 勾 3 欄（AI 讀的沒勾）：主按鈕「確認 3 欄」可以按', /確認 3 欄/.test(m.text('[data-fcf-confirm]')) && (m.one('[data-fcf-confirm]') as HTMLButtonElement | null)?.disabled === false && cb('rate')?.checked === false)
    await m.click(m.one('[data-fcf-confirm]'), 60)
    await tick(200)
    const facts1 = commands().filter((c) => c.collection === 'facts' && c.op === 'create')
    const art1 = commands().find((c) => c.collection === 'artifacts' && c.op === 'update')
    const req1 = ((art1?.after as Row)?.confirmReq || {}) as Row
    check('G 確認 3 欄 → 確認層只寫勾了的那一欄（獎金 52,000），其他兩欄交給伺服器記在文件歷程（confirmReq）', facts1.length === 1 && (facts1[0].after as Row).value === 52000 && req1.v === 3 && JSON.stringify([...(req1.keys as string[] || [])].sort()) === JSON.stringify(['base', 'note']) && req1.self === true, { facts1: facts1.map((c) => (c.after as Row).f), req1 })
    const stOf = (k: string) => m.text(`table[data-ssot-tbl="fcfDocs"] tr[data-ssot-key="${k}"] td[data-col="st"]`)
    await m.node('company'); await m.node('docs')
    check('G 沒勾完：那一版標「部分確認」（不是已確認）；換頁回來還在', stOf(`BS-${M}-001@3`) === '部分確認', stOf(`BS-${M}-001@3`))
    check('G 部分確認的文件：已確認的 3 欄打勾鎖住、標「已確認」；剩下 1 欄可勾', m.all('[data-fcf-done]').length === 3 && (m.one('[data-fcf-field="amount"] input') as HTMLInputElement | null)?.disabled === true && cb('rate')?.disabled === false && /部分確認：3 \/ 4 欄已確認/.test(m.text('[data-fcf-side="cf"]')), m.text('[data-fcf-side="cf"]').slice(0, 240))
    check('G 生命：部分確認仍停在「已抽出」（全部確認完才到「已確認」）', flat(m.one('[data-fcf-life] .fcf-step.now')) === '已抽出')
    const r = cb('rate'); if (r) { r.checked = true; r.dispatchEvent(new dom.window.Event('change')) }
    const self2 = m.one('[data-fl-self]') as HTMLInputElement | null
    if (self2) { self2.checked = true; self2.dispatchEvent(new dom.window.Event('change')) }
    await tick(10)
    check('G 再勾剩下 1 欄：「確認 1 欄」', /確認 1 欄/.test(m.text('[data-fcf-confirm]')))
    fetchLog.length = 0
    await m.click(m.one('[data-fcf-confirm]'), 60)
    await tick(200)
    const art2 = commands().find((c) => c.collection === 'artifacts' && c.op === 'update')
    check('G 第二次只送剩下那一欄（rate），不重送已確認的欄、不再寫確認值', JSON.stringify(((art2?.after as Row)?.confirmReq as Row)?.keys) === JSON.stringify(['rate']) && !commands().some((c) => c.collection === 'facts'), art2 && (art2.after as Row).confirmReq)
    await m.node('company'); await m.node('docs')
    check('G 全部欄位確認完：標「已確認」', stOf(`BS-${M}-001@3`) === '已確認', stOf(`BS-${M}-001@3`))
    m.wb.destroy()
  }
  {
    // #65 報價單、驗收單：產生範本選單四種、驗收單要選里程碑；P-19 右側四種都有；只顯示對照與差額
    const s43 = store()
    s43.milestones = [{ id: 'MS-C43', projectId: P, title: '驗收會議', state: 'open', dueOn: M + '-20' }]
    s43.terms = (s43.terms as Row[]).map((t) => (t.id === 'TM-2' ? { ...t, ms: 'MS-C43' } : t))
    ;(s43.artifacts as Row[]).push(
      { id: `QT-${M}-001`, kind: 'quote', p: P, seat: '', item: '', period: M, title: '柏翰 報價單', st: 'confirmed', v: 2, ck: ['subtotal', 'tax', 'total', 'deposit', 'final', 'terms'], files: [2],
        file: { name: '報價單_柏翰_v2.docx', sha: 'q2', bytes: 1, at: M + '-02T07:00:00.000Z', by: 'yz' },
        ext: { v: 2, method: 'sdt', fields: [{ key: 'subtotal', label: '未稅總價', value: 320000, method: 'sdt' }] }, confirmedV: 2, confirmedBy: 'yz', confirmedAt: M + '-02T08:00:00.000Z', self: true, history: [] },
      { id: `AC-${M}-001`, kind: 'acceptance', p: P, seat: '', item: 'MS-C43', period: M, title: '柏翰 驗收單', st: 'partial', v: 1, ck: ['amount'], files: [1],
        file: { name: '驗收單_柏翰_v1.docx', sha: 'a1', bytes: 1, at: M + '-12T07:00:00.000Z', by: 'yz' },
        ext: { v: 1, method: 'sdt', fields: [{ key: 'acceptedOn', label: '驗收日期', value: M + '-12', method: 'sdt' }, { key: 'result', label: '驗收結果', value: '通過', method: 'sdt' }, { key: 'amount', label: '驗收金額', value: 90000, method: 'sdt' }] }, confirmedV: null, self: false, history: [{ at: M + '-12T08:00:00.000Z', by: 'yz', status: 'partial', versionSeq: 1, keys: ['amount'], note: '' }] },
    )
    ;(s43.facts as Row[]).push(
      { id: 'CF-Q', f: 'quote.subtotal', p: P, seat: '', item: '', period: M, value: 320000, src: 'artifact', label: '報價單 v2', a: `QT-${M}-001`, v: 2, method: 'sdt', sys: 300000, by: 'yz', at: M + '-02T08:00:00.000Z', self: true, note: '', sup: '' },
      { id: 'CF-A', f: 'acceptance.amount', p: P, seat: '', item: 'MS-C43', period: M, value: 90000, src: 'artifact', label: '驗收單 v1', a: `AC-${M}-001`, v: 1, method: 'sdt', sys: 100000, by: 'yz', at: M + '-12T08:00:00.000Z', self: true, note: '', sup: '' },
    )
    fetchLog.length = 0
    const m = await mount(OWNER, s43)
    await m.money(); await m.node('docs')
    await m.click(m.one('[data-fcf-gen]'))
    const kinds = m.all('select[data-fcf-pick="kind"] option').map((o) => flat(o))
    check('G 產生範本：四種（獎金單、預算單、報價單、驗收單）', kinds.join('|') === '獎金單|預算單|報價單|驗收單', kinds)
    const kindSel = m.one('select[data-fcf-pick="kind"]') as HTMLSelectElement | null
    if (kindSel) { kindSel.value = 'acceptance'; kindSel.dispatchEvent(new dom.window.Event('change', { bubbles: true })) }
    await tick(15)
    const pSel = m.one('select[data-fcf-pick="p"]') as HTMLSelectElement | null
    if (pSel) { pSel.value = P; pSel.dispatchEvent(new dom.window.Event('change', { bubbles: true })) }
    await tick(15)
    check('G 驗收單：要選里程碑（列出這個專案的里程碑）', m.all('select[data-fcf-pick="item"] option').map((o) => flat(o)).join('|') === '驗收會議')
    const subj = m.text(`table[data-ssot-tbl="fcfDocs"] tr[data-ssot-key="AC-${M}-001@1"] td[data-col="subj"]`)
    check('G 確認文件表：驗收單的對象寫出里程碑；狀態「部分確認」', /驗收會議/.test(subj) && m.text(`table[data-ssot-tbl="fcfDocs"] tr[data-ssot-key="AC-${M}-001@1"] td[data-col="st"]`) === '部分確認', subj)
    check('G 報價單期間寫「整案」', m.text(`table[data-ssot-tbl="fcfDocs"] tr[data-ssot-key="QT-${M}-001@2"] td[data-col="period"]`) === '整案')
    await m.click(m.one(`table[data-ssot-tbl="fcfDocs"] tr[data-ssot-key="QT-${M}-001@2"]`))
    await m.click(m.one('[data-fcf-seg="dSide:ver"]'))
    check('G 版本分頁：有原檔的版本可以下載（v2）', !!m.one('[data-fcf-orig="2"]'))
    fetchLog.length = 0
    await m.click(m.one('[data-fcf-orig="2"]'), 40)
    check('G 下載原檔走 /artifacts/file（帶文件代號與版本）', fetchLog.some((x) => x.url.includes('/api/company/operating/artifacts/file?') && x.url.includes(`ref=QT-${M}-001`) && x.url.includes('v=2')), fetchLog.map((x) => x.url))
    // P-19
    ;(m.wb as unknown as { navigate(wb: string, tab?: number): void }).navigate('project', 0)
    await tick(30)
    await m.click(m.all('#tabs .tab').find((b) => flat(b).startsWith('財務')), 40)
    const cell = (label: string, col: string) => { const tr = m.all('table[data-ssot-tbl="fcfLayer"] tr.ssot-r').find((r) => flat(r.querySelector('td[data-col="l"]')) === label); return flat(tr?.querySelector(`td[data-col="${col}"]`)) }
    const side = m.text('[data-fcf-side="docs"]')
    check('G P-19 右側四種都有：預算單、報價單、獎金單、驗收單', /預算單 ·/.test(side) && /報價單 · 整案/.test(side) && /獎金單 ·/.test(side) && /驗收單 · .*驗收會議/.test(side), side.slice(0, 300))
    check('G 報價（未稅）：已確認 320,000、對照合約總額 300,000、差 +20,000、來源報價單 v2', /已確認 320,000/.test(cell('報價（未稅）', 'eff')) && /300,000/.test(cell('報價（未稅）', 'sys')) && cell('報價（未稅）', 'diff') === '+20,000' && /報價單 v2/.test(cell('報價（未稅）', 'src')), [cell('報價（未稅）', 'eff'), cell('報價（未稅）', 'diff')])
    await m.hover(m.all('table[data-ssot-tbl="fcfLayer"] tr.ssot-r').find((tr) => flat(tr.querySelector('td[data-col="l"]')) === '報價（未稅）')?.querySelector('td[data-col="diff"] .fcf-diff'))
    check('G 報價差額 hover：也對照已確認預算（60,000）', /對已確認預算 60,000/.test(m.tip()), m.tip())
    check('G 驗收 · 驗收會議：已確認 90,000、期款 100,000、差 −10,000、里程碑未完成標出（不自動改里程碑）', /已確認 90,000/.test(cell('驗收 · 驗收會議', 'eff')) && /里程碑未完成/.test(cell('驗收 · 驗收會議', 'eff')) && /100,000/.test(cell('驗收 · 驗收會議', 'sys')) && /-10,000|−10,000/.test(cell('驗收 · 驗收會議', 'diff')), [cell('驗收 · 驗收會議', 'eff'), cell('驗收 · 驗收會議', 'diff')])
    const db = m.db() as Record<string, Row[]>
    check('G 只顯示對照：合約總額、期款金額、里程碑狀態都沒被改', (db.contracts || []).find((c) => c.id === 'CT-1')?.total === 300000 && (db.terms || []).find((t) => t.id === 'TM-2')?.amount === 100000 && (db.milestones || []).find((x) => x.id === 'MS-C43')?.state === 'open')
    check('G 沒有任何寫入命令（只是看對照）', !commands().length, commands().map((c) => c.collection))
    m.wb.destroy()
  }
  {
    // 報價、驗收的確認值成員看不到：成員畫面不出現報價／驗收字樣（伺服器 store 本來就不給，這裡驗畫面不從別處拼出來）
    const m = await mount(MEMBER, { ...store(), artifacts: [], facts: [] })
    await m.money()
    check('G 成員：沒有報價單、驗收單、確認文件入口', !/報價單|驗收單/.test(m.text('#inner')) && !m.one('[data-cf-node="docs"]'))
    m.wb.destroy()
  }
  {
    // ART-6 雲端轉 PDF：成功 → 下載 PDF、標「公司雲端轉檔、只下載」；503 → 退回瀏覽器列印並標示；都不寄出
    const prev = store()
    ;((prev.periods as Row[]).find((x) => x.id === PREV_Q[2])!.reports as Row[])[0].approvedAt = Date.UTC(2026, 0, 2)
    const m = await mount(OWNER, prev)
    await m.money(); await m.node('report')
    await m.click(m.one(`tr[data-ssot-key$="RPT-BANK-PREV"]`))
    const g = globalThis as unknown as { fetch: unknown }
    const orig = g.fetch
    const pdfCalls: Row[] = []
    let mode: 'ok' | 'down' = 'ok'
    g.fetch = (url: string, init?: { body?: string }) => {
      fetchLog.push({ url: String(url), body: String(init?.body || '') })
      if (String(url).includes('/api/company/operating/reports/pdf')) {
        pdfCalls.push(JSON.parse(String(init?.body || '{}')))
        if (mode === 'down') return Promise.resolve({ ok: false, status: 503, json: () => Promise.resolve({ code: 'drive_unavailable', error: '雲端轉檔不可用，改用瀏覽器列印。' }) })
        const blob = new dom.window.Blob(['%PDF-1.4 test'], { type: 'application/pdf' })
        return Promise.resolve({ ok: true, status: 200, blob: () => Promise.resolve(blob), headers: { get: (k: string) => (k === 'X-Temp-Trashed' ? '1' : k === 'Content-Disposition' ? "attachment; filename*=UTF-8''%E9%8A%80%E8%A1%8C%E7%89%88.pdf" : null) } })
      }
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ version: 0, applied: [], rejected: [] }) })
    }
    lastBlob = null
    await m.click(m.one('[data-fcf-export]'), 60)
    await tick(100)
    check('G 匯出 PDF：送核准版的 HTML 給雲端轉檔（帶報告代號與期間）', pdfCalls.length === 1 && pdfCalls[0].id === 'RPT-BANK-PREV' && pdfCalls[0].host === PREV_Q[2] && /資金與營運報告/.test(String(pdfCalls[0].html)) && !/尚未核准/.test(String(pdfCalls[0].html)), pdfCalls.map((x) => ({ id: x.id, host: x.host })))
    const got = await blobText(lastBlob)
    check('G 雲端轉檔成功：下載 PDF、標「公司雲端轉檔、只下載到這台電腦」', got.startsWith('%PDF') && m.one('[data-fcf-pdfvia="drive"]') !== null, got.slice(0, 10))
    mode = 'down'; lastBlob = null
    await m.click(m.one('[data-fcf-export]'), 60)
    await tick(100)
    const opened = await blobText(lastBlob)
    check('G 雲端不可用（503）：退回瀏覽器列印（開核准版 HTML）並在預覽下方標示', /資金與營運報告/.test(opened) && /雲端轉檔不可用/.test(m.text('[data-fcf-pdfvia="print"]')), m.text('[data-fcf-side="pre"]').slice(-160))
    check('G 匯出不寄出、不分享：沒有寄信或通知請求', !fetchLog.some((x) => /mail|send|line|notify|share|permission/i.test(x.url)), fetchLog.map((x) => x.url))
    g.fetch = orig
    m.wb.destroy()
  }

  console.log(`\n${pass} passed, ${fail} failed`)
  if (fail) process.exit(1)
}

main().catch((e) => { console.error(e); process.exit(1) })
