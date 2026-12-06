/**
 * 新版介面第 14 輪（PLN-077 · docx 第 7 章 F-13～F-18）：銀行對帳、銀行明細匯入、發票、月結、月結助理、401。
 *
 *   npx tsx scripts/check-finance-close.mts
 *   npx tsx scripts/check-finance-close.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點（database 模式的載入路徑；最後一段用 showcase 示範資料）：
 *   A. 對帳（F-13）：一張表＋「對到的帳本列」欄（建議／已勾稽／帳本沒有這筆）、三色進度、確認 N 筆建議（一次 commit）、
 *      右側常駐調節表（差額）、差異列就地補入帳（類別只能清單內）、帳本有銀行沒有小表、最後一列新增、解除要確認、已結帳月份唯讀
 *   B. 匯入（F-14）：整頁預覽、欄位對應 chip、新增／重複（日期＋金額＋餘額）／被擋（已結帳）、建議配對、
 *      每批 150 列、一次 commit、餘額存進銀行明細、格式記住（不含帳號）、第二次匯入顯示「已記住」、換對應會重算
 *   C. 發票（F-15）：建議配對（規則）、用途建議（同供應商上次，紫色）、確認 N 筆配對一起寫用途、檢查器、匯出用途 CSV 在更多選單
 *   D. 月結（F-16）：8 項條件表＋去處理、收件／代墊／待歸帳不重算、異常說明就地寫（換月再回來還在）、高嚴重度沒寫不能鎖、
 *      右側紀錄與報告、解鎖要原因、紙本寄件與 401 不在這頁
 *   E. 月結助理（F-17）：題卡一次兩張＋「還有 N 題排隊」、需要上傳（必要／選填）、確認後會做的事、補入帳類別只能清單內
 *   F. 401（F-18）：五列對照、原因 chip 就地寫、確認 401 數字（AI 待確認 → 確認）、讀取介接點、節奏表進入
 *   G. 成員：樹上沒有對帳與月結，直接導到也不在 DOM
 *   H. 示範資料：showcase 看得到 after 圖上的內容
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
const addM = (m: string, n: number) => { const [y, mo] = m.split('-').map(Number); const t = new Date(Date.UTC(y, mo - 1 + n, 1)); return t.getUTCFullYear() + '-' + String(t.getUTCMonth() + 1).padStart(2, '0') }
const PREV = addM(M, -1)
const d = (day: number, m = M) => `${m}-${String(day).padStart(2, '0')}`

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

const txn = (id: string, day: number, t: string, amt: number, extra: Row = {}, m = M) =>
  ({ id, d: d(day, m), t, p: '公司層級', cat: amt > 0 ? '收入' : '工具', amt, pass: false, v: ['發票'], files: [], note: '', ...extra })
const bank = (id: string, day: number, t: string, amt: number, mm = '', bal?: number, m = M) => ({ id, d: d(day, m), t, amt, m: mm, ...(bal == null ? {} : { bal }) })
const inv = (id: string, dir: string, no: string, day: number, party: string, total: number, extra: Row = {}, m = M) => { const net = Math.round(total / 1.05); return { id, dir, no, d: d(day, m), st: 'valid', taxType: '應稅', taxId: '00000000', party, detail: '', net, tax: total - net, total, usage: '', m: '', ...extra } }

function store(): Record<string, unknown> {
  return {
    projects: [{ id: 'PRJ-B01', t: '柏翰 · Google Workspace 導入', client: '示範', owner: 'lily', status: '進行中', rate: 10, cap: 20, budget: 90000, start: d(1), delivery: [] }],
    issues: [],
    txns: [
      txn('T1', 2, '雲端主機 Supabase', -4200, { ledgerRow: 1 }),
      txn('T2', 5, '外包 UI 設計', -28000, { p: 'PRJ-B01', cat: '外包', ledgerRow: 2 }),
      txn('T3', 8, '柏翰 服務收入', 120000, { p: 'PRJ-B01', cat: '收入', ledgerRow: 3 }),
      txn('T4', 9, 'cowork 咖啡', -260, { cat: '場地', v: [], note: '現金付款', ledgerRow: 4 }),
      txn('T6', 11, '金流手續費', -1800, { cat: '金流', ledgerRow: 5 }),
      txn('T7', 11, '素材授權費', -22200, { p: 'PRJ-B01', cat: '素材', ledgerRow: 6 }),
      txn('T8', 12, 'Claude 用量', -6800, { ledgerRow: 7 }),
      txn('T9', 20, '外包 文案', -18000, { cat: '外包', ledgerRow: 8 }, PREV),
    ],
    bank: [
      bank('BK1', 2, '跨行轉出 SUPABASE', -4200, 'T1', 995800),
      bank('BK2', 5, '匯出 UI 設計', -28000, 'T2', 967800),
      bank('BK3', 8, '匯入 柏翰科技', 120000, 'T3', 1087800),
      bank('BK4', 11, '跨行手續費', -1800, '', 1086000),
      bank('BK5', 11, '利息存入', 38, '', 1086038),
      bank('BK6', 11, '匯出 素材授權', -22200, 'T7', 1063838),
      bank('BK7', 12, 'ATM 轉出 ANTHROPIC', -6800, '', 1057038),
    ],
    invoices: [
      inv('I1', 'purchase', 'XY00000211', 11, '素材公司', 22200),
      inv('I2', 'purchase', 'XY00000310', 10, '文具店', 215),
      inv('I3', 'sales', 'XY00000108', 8, '柏翰科技', 120000, { m: 'T3' }),
      inv('I4', 'purchase', 'XY00000103', 3, '餐廳', 1200, { st: 'void' }),
      inv('I9', 'purchase', 'XY00000820', 20, '素材公司', 18200, { usage: '素材・柏翰' }, PREV),
    ],
    periods: [{ id: PREV, st: 'closed', by: 'yz', at: 1, checklist: [], findings: [], mailing: {}, reports: [], vat: {}, snapshots: [{ v: 1, at: Date.UTC(2026, 8, 8, 9), by: 'yz', data: { kpi: { income: 0, expense: 0, net: 0, passThrough: 0, txCount: 0 }, cash: null, receivables: { open: 0, overdue: 0 }, projects: [], findings: [], checks: [], discipline: { onTimeRate: 100, voucherRate: 100, reconDiffRate: 0, vatExplainedRate: null, collectDays: null, reopenCount: 0 }, vat: null } }], log: [{ action: 'close', by: 'yz', at: Date.UTC(2026, 8, 8, 9) }] }],
    reimb: [{ id: 'R1', who: 'lily', t: 'cowork 場地費 ×4', amt: 1840, st: '已送', d: d(9) }],
    intake: [{ id: 'X1', who: 'lily', t: 'cowork 場地費 ×4', amt: 1840, d: d(9), p: '公司層級', st: 'draft', file: null, reimb: 'R1', txn: '' }],
  }
}
const bankOf = (m: { db: () => Record<string, Row[]> }, id: string) => (m.db().bank || []).find((b) => b.id === id) as Row | undefined

async function main() {
  /* ── A. 對帳（F-13） ─────────────────────────────── */
  {
    const m = await mount(OWNER, store())
    await m.money()
    await m.node('recon')
    const page = m.one('[data-fx-page="bank"]')
    check('A 對帳是一張表＋右側常駐調節表（不是四塊面板）', !!page && !!m.one('table[data-fx-recon]') && !!m.one('[data-fx-side-recon] [data-fx-adjust]') && !m.all('.panel').length, flat(page).slice(0, 80))
    const heads = m.all('table[data-fx-recon] thead th').map((th) => flat(th))
    check('A 欄位：日期／銀行摘要／金額／對到的帳本列／狀態', heads.join('|') === '日期|銀行摘要|金額|對到的帳本列|狀態', heads)
    check('A 標題「7 筆銀行明細，還差 3 筆」', /7 筆銀行明細，還差 3 筆/.test(m.text('[data-fx-page="bank"] .om-title')), m.text('[data-fx-page="bank"] .om-title'))
    check('A 三色進度條＋已勾稽／建議／差異 chip', m.all('[data-fx-bar] i').length === 3 && /已勾稽 4/.test(m.text('.fx-prog')) && /建議 2/.test(m.text('.fx-prog')) && /差異 1/.test(m.text('.fx-prog')), m.text('.fx-prog'))
    check('A 建議列：對到的帳本列＋「建議 · 同額 0 天」（hover 寫規則、不是 AI）', /5 金流手續費/.test(m.text('[data-fx-bank="BK4"]')) && /建議 · 同額 0 天/.test(m.text('[data-fx-bank="BK4"]')) && /規則/.test(m.one('[data-fx-bank="BK4"] .fx-chip.sug')?.getAttribute('title') || ''), m.text('[data-fx-bank="BK4"]'))
    check('A 差異列：「帳本沒有這筆」＋補入帳', /帳本沒有這筆/.test(m.text('[data-fx-bank="BK5"]')) && !!m.one('[data-fx-adopt="BK5"]'), m.text('[data-fx-bank="BK5"]'))
    check('A 已勾稽分組在待處理之後（預設顯示前 4 筆）', /已勾稽 · 4/.test(m.text('table[data-fx-recon]')) && m.all('table[data-fx-recon] tr.fx-br.done').length === 4)
    check('A 帳本有、銀行沒有的小表：現金付款 → 改記到現金帳戶', /帳本有、銀行沒有/.test(m.text('[data-fx-lonly]')) && /cowork 咖啡/.test(m.text('[data-fx-lonly]')) && /現金付款 → 改記到現金帳戶/.test(m.text('[data-fx-lonly]')), m.text('[data-fx-lonly]'))
    const diff0 = m.one('[data-fx-diff]')?.getAttribute('data-fx-diff')
    check('A 調節表：銀行帳面餘額（對帳單最後一列的餘額）、在途、未兌現、帳本沒有的銀行項目、調節後、帳本餘額、差額', /銀行帳面餘額（9\/12）|銀行帳面餘額（\d+\/\d+）/.test(m.text('[data-fx-adjust]')) && /1,057,038/.test(m.text('[data-fx-adjust]')) && /調節後餘額/.test(m.text('[data-fx-adjust]')) && /帳本餘額/.test(m.text('[data-fx-adjust]')) && diff0 === '0', [m.text('[data-fx-adjust]'), diff0])
    // 補入帳：右側就地填類別與歸屬（類別只能清單）
    await m.click(m.one('[data-fx-adopt="BK5"]'), 20)
    check('A 點「補入帳」→ 右側就地補入帳卡（類別、歸屬）', /補入帳：利息存入 \+38/.test(m.text('[data-fx-adoptcard="BK5"]')) && /收入/.test(m.text('[data-fx-adoptcard="BK5"]')) && /公司層級/.test(m.text('[data-fx-adoptcard="BK5"]')), m.text('[data-fx-adoptcard="BK5"]'))
    await m.click(m.one('[data-fx-cat="BK5"]'), 20)
    const cats = m.all('#fbPop [data-fb-cat]').map((b) => b.getAttribute('data-fb-cat'))
    check('A 類別浮層只列固定清單', cats.length === 8 && cats.includes('收入') && cats.includes('其他'), cats)
    await m.click(m.one('#fbPop [data-fb-cat="其他"]'), 20)
    const cl0 = (m.db().changelog || []).length
    await m.click(m.one('[data-fx-adoptgo]'), 20)
    const b5 = bankOf(m, 'BK5'), made = (m.db().txns || []).find((t) => t.id === b5?.m) as Row | undefined
    check('A 補入帳寫一筆交易並勾稽（一個 changelog、類別是選的那個）', !!made && made.cat === '其他' && made.amt === 38 && (m.db().changelog || []).length === cl0 + 1, [b5?.m, made?.cat])
    // 確認 2 筆建議
    const all2 = m.one('[data-fx-acceptall]')
    check('A 主按鈕「確認 2 筆建議」', /確認 2 筆建議/.test(flat(all2)), flat(all2))
    const cl1 = (m.db().changelog || []).length
    await m.click(all2, 20)
    check('A 一次確認兩筆建議（一個 changelog）', bankOf(m, 'BK4')?.m === 'T6' && bankOf(m, 'BK7')?.m === 'T8' && (m.db().changelog || []).length === cl1 + 1, [bankOf(m, 'BK4')?.m, bankOf(m, 'BK7')?.m])
    check('A 全部勾稽後標題改「全部勾稽」、差額 0', /全部勾稽/.test(m.text('[data-fx-page="bank"] .om-title')) && m.one('[data-fx-diff]')?.getAttribute('data-fx-diff') === '0', [m.text('[data-fx-page="bank"] .om-title'), m.one('[data-fx-diff]')?.getAttribute('data-fx-diff')])
    // 解除要確認
    await m.click(m.button('已勾稽', '[data-fx-page="bank"] .ssot-filters'), 20)
    await m.click(m.one('[data-fx-bank="BK1"] td'), 20)
    await m.click(m.one('[data-fx-unmatch]'), 20)
    check('A 解除勾稽先問一次（還沒解除）', bankOf(m, 'BK1')?.m === 'T1' && !!m.one('[data-fx-unok]'))
    await m.click(m.one('[data-fx-unok]'), 20)
    check('A 確認後才解除', bankOf(m, 'BK1')?.m === '')
    // 最後一列新增
    await m.click(m.button('全部', '[data-fx-page="bank"] .ssot-filters'), 20)
    await m.click(m.one('[data-fx-addbank]'), 20)
    m.setVal(m.one('[data-fx-add="t"]'), '手續費退回')
    m.setVal(m.one('[data-fx-add="amt"]'), '15')
    m.key(m.one('[data-fx-add="amt"]'), 'Enter')
    await tick(20)
    check('A 表格最後一列新增銀行明細（Enter 送出，繼續下一列）', (m.db().bank || []).some((b) => b.t === '手續費退回' && b.amt === 15) && !!m.one('[data-fx-add="t"]'))
    // 已結帳月份唯讀
    await m.period(PREV)
    check('A 已結帳月份：沒有匯入、確認、補入帳、新增', !m.one('[data-fx-import]') && !m.one('[data-fx-acceptall]') && !m.one('[data-fx-adopt]') && !m.one('[data-fx-addbank]'))
    m.wb.destroy()
  }

  /* ── B. 匯入（F-14） ─────────────────────────────── */
  {
    const settings = { basic: {}, personal: {}, org: {}, catalog: [], orgEditable: true, degraded: false }
    const m = await mount(OWNER, store(), settings)
    await m.money()
    await m.node('recon')
    const csv = [
      '玉山銀行 存款交易明細', '帳號,0123-456-789012', '',
      '交易日,摘要,支出,存入,餘額,備註',
      `${d(2).replace(/-/g, '/')},跨行轉出 SUPABASE,4200,,995800,`,
      `${d(12).replace(/-/g, '/')},ATM 轉出 ANTHROPIC,6800,,1057038,`,
      `${d(13).replace(/-/g, '/')},匯入 測試客戶,,5000,1062038,`,
      `${d(13).replace(/-/g, '/')},匯入 測試客戶,,5000,1062038,`,
      `${d(28, PREV).replace(/-/g, '/')},利息存入,,41,900000,`,
      `${d(14).replace(/-/g, '/')},跨行轉出 Claude,6800,,1055238,`,
    ].join('\n')
    await m.click(m.one('[data-fx-import]'), 10)
    const fed = await m.feedCsv(csv, 'bank_2026-09.csv')
    check('B 匯入是整頁預覽（不是 modal）', fed && !!m.one('[data-fx-page="import"]') && !m.one('#modalWrap.on'), m.text('[data-fx-page="import"] .om-title'))
    check('B 標題：檔名 · 銀行（帳號只露末四碼）· N 列', /bank_2026-09\.csv · 玉山 \*\*\*\*9012 · 6 列/.test(m.text('[data-fx-page="import"] .om-title')), m.text('[data-fx-page="import"] .om-title'))
    const chips = m.all('[data-fx-mapbar] [data-fx-map]').map((b) => flat(b))
    check('B 欄位對應 chip：交易日→日期、摘要→摘要、支出／存入→金額、餘額→對帳用', chips.some((c) => /交易日 → 日期/.test(c)) && chips.some((c) => /支出 → 金額/.test(c)) && chips.some((c) => /存入 → 金額/.test(c)) && chips.some((c) => /餘額 → 對帳用餘額/.test(c)), chips)
    check('B 新格式：「匯入時記住」', m.one('[data-fx-fmt]')?.getAttribute('data-fx-fmt') === 'new', m.text('[data-fx-fmt]'))
    const res = m.all('[data-fx-imptbl] tbody tr[data-fx-imp]').map((tr) => tr.getAttribute('data-fx-imp'))
    check('B 每列結果：重複（日期＋金額＋餘額）、新增、同檔兩筆一樣的都算新增（不自動吃掉）、被擋（已結帳）', res.join(',') === 'dup,dup,new,new,block,new', res)
    check('B 重複寫原因（日期＋金額＋餘額相同），hover 看對到哪一筆', /上次匯入已有（日期＋金額＋餘額相同）/.test(m.text('[data-fx-imptbl]')) && /對到/.test(m.one('[data-fx-imp="dup"] .fx-why')?.getAttribute('title') || ''))
    check('B 被擋寫原因（N 月已結帳，這列不匯入）', new RegExp(`${Number(PREV.slice(5))} 月已結帳，這列不匯入`).test(m.text('[data-fx-imp="block"]')), m.text('[data-fx-imp="block"]'))
    check('B 新增列附上建議配對（同額、日期差 3 日內）', /建議對到 7 Claude 用量/.test(m.text('[data-fx-imp="new"]:last-of-type')) || /建議對到 7 Claude 用量/.test(m.text('[data-fx-imptbl]')), m.text('[data-fx-imptbl]').slice(-120))
    check('B 每批最多 150 列；撤銷時整次一起回復', /每批最多 150 列；撤銷時整次匯入一起回復/.test(m.text('.fx-impsum')))
    check('B 主按鈕「匯入 3 筆」', /匯入 3 筆/.test(flat(m.one('[data-fx-impgo]'))), flat(m.one('[data-fx-impgo]')))
    const cl0 = (m.db().changelog || []).length, n0 = (m.db().bank || []).length
    await m.click(m.one('[data-fx-impgo]'), 40)
    const added = (m.db().bank || []).slice(n0)
    check('B 一次 commit 寫入 3 列（撤銷整次）', added.length === 3 && (m.db().changelog || []).length === cl0 + 1, added.length)
    check('B 餘額存進銀行明細（bal）', added.every((b) => typeof b.bal === 'number') && added.some((b) => b.bal === 1062038), added.map((b) => b.bal))
    const patch = fetchLog.filter((f) => /\/api\/company\/settings/.test(f.url)).pop()
    const saved = patch ? JSON.parse(patch.body) : null
    check('B 欄位對應記在個人設定 finance.bankFormats', saved?.key === 'finance.bankFormats' && /交易日/.test(saved.value) && /玉山/.test(saved.value), saved)
    check('B 記住的格式不含帳號數字', saved && !/0123|456|789012|9012/.test(saved.value), saved?.value)
    // 第二次匯入同一家：已記住
    await m.click(m.one('[data-fx-import]'), 10)
    await m.feedCsv(csv, 'bank_2026-09b.csv')
    check('B 第二次匯入同格式：「已記住」', m.one('[data-fx-fmt]')?.getAttribute('data-fx-fmt') === 'known', m.text('[data-fx-fmt]'))
    check('B 剛匯入的列這次是重複', m.all('[data-fx-imptbl] tbody tr[data-fx-imp="new"]').length === 0, m.all('[data-fx-imptbl] tbody tr[data-fx-imp]').map((tr) => tr.getAttribute('data-fx-imp')))
    // 換對應會重算：餘額改成不用 → 重複改用摘要判斷
    await m.click(m.one('[data-fx-map="bal"]'), 20)
    await m.click(m.button('不用這一欄', '#fbPop'), 20)
    check('B 改對應（餘額不用）→ 預覽重算、沒有餘額欄', !m.one('[data-fx-mapbar] [data-fx-map="bal"]:not(.off)') && /—/.test(m.text('[data-fx-imptbl] tbody tr')))
    await m.click(m.one('[data-fx-impcancel]'), 10)
    check('B 取消回到對帳', !!m.one('[data-fx-page="bank"]'))
    // 超過 150 列不收
    await m.click(m.one('[data-fx-import]'), 10)
    const big = ['日期,摘要,金額,餘額', ...Array.from({ length: 151 }, (_, i) => `${d(20)},大量 ${i},-${i + 1},${1000000 - i}`)].join('\n')
    await m.feedCsv(big, 'big.csv')
    check('B 超過 150 列：主按鈕停用、寫清楚要分兩段', m.one('[data-fx-impgo]')?.hasAttribute('disabled') && /超過每批 150 列/.test(m.text('.fx-impsum')), m.text('.fx-impsum'))
    m.wb.destroy()
  }

  /* ── B2. 匯入去重（多重集合）、手動改判、帳號遮蔽（第 14 輪驗證修正） ─────────────────────────────── */
  {
    const st = store()
    ;(st.bank as Row[]).push(bank('BKF', 1, '手續費', -15))
    const m = await mount(OWNER, st)
    await m.money()
    await m.node('recon')
    await m.click(m.one('[data-fx-import]'), 10)
    const csv = ['交易日,摘要,支出,存入,餘額', `${d(1)},手續費,15,,100000`, `${d(1)},手續費,15,,99985`, `${d(13)},轉帳 0912345678901,500,,99485`].join('\n')
    await m.feedCsv(csv, '玉山_0912345678901_202612.csv')
    const res = m.all('[data-fx-imptbl] tbody tr[data-fx-imp]').map((tr) => tr.getAttribute('data-fx-imp'))
    check('B2 舊資料只有 1 筆同日同額同摘要：檔案裡 2 筆只抵掉 1 筆，另一筆照匯（多重集合）', res.join(',') === 'dup,new,new', res)
    check('B2 畫面標題不顯示帳號明文（檔名遮成末四碼）', !/0912345678901/.test(m.text('[data-fx-page="import"]')) && /\*\*\*\*8901/.test(m.text('[data-fx-page="import"] .om-title')), m.text('[data-fx-page="import"] .om-title'))
    await m.click(m.one('[data-fx-flip="0"]'), 20)
    check('B2 每列可以手動改判：重複 → 要匯入', m.one('[data-fx-impi="0"]')?.getAttribute('data-fx-imp') === 'new' && /匯入 3 筆/.test(flat(m.one('[data-fx-impgo]'))), flat(m.one('[data-fx-impgo]')))
    await m.click(m.one('[data-fx-flip="2"]'), 20)
    check('B2 也可以把新增改成略過', m.one('[data-fx-impi="2"]')?.getAttribute('data-fx-imp') === 'dup' && /匯入 2 筆/.test(flat(m.one('[data-fx-impgo]'))))
    await m.click(m.one('[data-fx-flip="2"]'), 20)
    const n0 = (m.db().bank || []).length
    await m.click(m.one('[data-fx-impgo]'), 40)
    const added = (m.db().bank || []).slice(n0)
    check('B2 改判後照判斷寫入 3 筆（兩筆手續費都進來）', added.length === 3 && added.filter((b) => b.t === '手續費').length === 2, added.map((b) => b.t))
    const log = (m.db().changelog || []) as Row[]
    const last = JSON.stringify(log[0] || {})
    check('B2 紀錄標題用「銀行 月份 匯入 N 列」，不含原始檔名與帳號', /玉山 \d+ 月 匯入 3 列/.test(last) && !/0912345678901|\.csv/.test(last), last.slice(0, 200))
    check('B2 寫進資料的摘要遮掉連續數字（帳號只留末四碼）', added.some((b) => b.t === '轉帳 ****8901') && !JSON.stringify(m.db().bank).includes('0912345678901'), added.map((b) => b.t))
    m.wb.destroy()
  }

  /* ── C. 發票（F-15） ─────────────────────────────── */
  {
    const m = await mount(OWNER, store())
    await m.money()
    await m.node('recon')
    await m.click(m.button('發票', '[data-fx-recon-seg]'), 20)
    check('C 發票頁：表格＋右側檢查器', !!m.one('[data-fx-page="inv"] table[data-fx-invtbl]') && !!m.one('[data-fx-side-inv]'))
    const heads = m.all('table[data-fx-invtbl] thead th').map((th) => flat(th))
    check('C 欄位：日期／方向／號碼／對象／含稅／對到帳本／用途', heads.join('|') === '日期|方向|號碼|對象|含稅|對到帳本|用途', heads)
    check('C 標題「發票：3 張中 1 張已對到帳本」', /發票：3 張中 1 張已對到帳本/.test(m.text('[data-fx-page="inv"] .om-title')), m.text('[data-fx-page="inv"] .om-title'))
    check('C 建議配對分組（金額相同、日期差 7 日內），對到帳本欄是規則連結', /建議配對 · 1（金額相同、日期差 7 日內）/.test(m.text('table[data-fx-invtbl]')) && !!m.one('[data-fx-inv="I1"] .fx-led.rule'), m.text('table[data-fx-invtbl]').slice(0, 120))
    const sug = m.one('[data-fx-usesug="I1"]')
    check('C 用途建議（紫色）：同供應商上次的用途', /素材・柏翰/.test(flat(sug)) && /同供應商上次/.test(sug?.getAttribute('title') || ''), [flat(sug), sug?.getAttribute('title')])
    check('C 作廢發票：灰字＋作廢 chip', m.one('[data-fx-inv="I4"]')?.classList.contains('void') && /作廢/.test(m.text('[data-fx-inv="I4"]')))
    await m.click(m.one('[data-fx-inv="I1"] td'), 20)
    const insp = m.text('[data-fx-side-inv]')
    check('C 檢查器：對象（統編幾碼）、未稅、稅額、含稅、來源、建議對到、用途輸入', /統編 8 碼/.test(insp) && /未稅/.test(insp) && /稅額/.test(insp) && /電子進項管家/.test(insp) && /建議對到/.test(insp) && /6 素材授權費/.test(insp) && !!m.one('[data-fx-use="I1"]'), insp.slice(0, 160))
    check('C 檢查器不顯示完整統編', !/00000000/.test(insp))
    const cl0 = (m.db().changelog || []).length
    await m.click(m.one('[data-fx-invall]'), 20)
    const i1 = (m.db().invoices || []).find((i) => i.id === 'I1') as Row
    check('C 「確認 1 筆配對」：勾稽＋用途一起寫入（一個 changelog）', i1?.m === 'T7' && i1?.usage === '素材・柏翰' && (m.db().changelog || []).length === cl0 + 1, [i1?.m, i1?.usage])
    await m.click(m.one('[data-fx-invmore]'), 20)
    check('C 「匯出用途 CSV」在更多選單', !!m.button('匯出用途 CSV', '#fbPop'))
    await m.click(m.button('匯出用途 CSV', '#fbPop'), 20)
    const csv = lastBlob ? await new Promise<string>((r) => { const fr = new dom.window.FileReader(); fr.onload = () => r(String(fr.result)); fr.readAsText(lastBlob as unknown as Blob) }) : ''
    check('C 匯出的 CSV 有用途與狀態（已確認／建議）', /發票用途/.test(csv) && /狀態/.test(csv) && /已確認/.test(csv), csv.slice(0, 160))
    m.wb.destroy()
  }

  /* ── D. 月結（F-16） ─────────────────────────────── */
  {
    const m = await mount(OWNER, store())
    await m.money()
    await m.node('close')
    const page = m.one('[data-fx-page="close"]')
    check('D 月結一屏：條件表＋異常說明＋右側「紀錄｜月結助理」', !!page && !!m.one('table[data-fx-checks]') && !!m.one('[data-fx-finds]') && !!m.one('[data-fx-side="cSide:log"]') && !!m.one('[data-fx-side="cSide:ai"]'))
    const rows = m.all('table[data-fx-checks] tbody tr')
    check('D 8 項條件，每項有進度、狀態、去處理', rows.length === 8 && rows.every((r) => !!r.querySelector('.fx-chip')) && m.all('table[data-fx-checks] .fx-go').length >= 6, rows.map((r) => flat(r)).slice(0, 3))
    check('D 「收件、代墊、待歸帳都處理完」同一張單只算一次（收件＋它的報帳＝1）', /收件、代墊、待歸帳都處理完\s*還有 1 筆/.test(m.text('table[data-fx-checks]')), m.all('table[data-fx-checks] tr').map((r) => flat(r)).find((t) => /收件/.test(t)))
    check('D 標題「鎖帳前還差 N 項」＋「鎖定 M 月（還差 N）」停用＋「讓 AI 帶我結」', /鎖帳前還差 \d 項/.test(m.text('[data-fx-page="close"] .om-title')) && m.one('[data-fx-lock]')?.hasAttribute('disabled') && /還差/.test(flat(m.one('[data-fx-lock]'))) && !!m.one('[data-fx-aistart]'))
    check('D 紙本寄件與 401 不在月結頁（移到節奏與 F-18）', !/紙本憑證寄給 Simpany/.test(m.text('[data-fx-page="close"] .ssot-main')) && !/401 勾稽/.test(m.text('[data-fx-page="close"] .ssot-main')))
    const high = m.all('[data-fx-find]').find((r) => /高/.test(flat(r.querySelector('.fx-chip'))))
    const hid = high?.getAttribute('data-fx-find') || ''
    check('D 異常說明：高嚴重度就地寫（輸入框在列上）', !!high && !!high.querySelector('[data-fx-ansin]'), flat(high))
    const inp = high?.querySelector('[data-fx-ansin]') as HTMLInputElement
    m.setVal(inp, '利息收入，補入帳')
    m.key(inp, 'Enter')
    await tick(20)
    const rec = (m.db().periods || []).find((p) => p.id === M) as Row | undefined
    check('D Enter 記下說明（寫進月結紀錄）', ((rec?.findings as Row[]) || []).some((f) => f.id === hid && f.answer === '利息收入，補入帳'), rec?.findings)
    await m.period(PREV)
    await m.period(M)
    check('D 換月再回來，說明還在（顯示成一句話）', /利息收入，補入帳/.test(m.text(`[data-fx-find="${hid}"]`)), m.text(`[data-fx-find="${hid}"]`))
    check('D 右側紀錄：鎖定之後、月結紀錄（N 月 鎖定 · 快照 v1）、月結報告（列印／PDF）', /鎖定之後/.test(m.text('[data-fx-side-close]')) && new RegExp(`${Number(PREV.slice(5))} 月 鎖定`).test(m.text('[data-fx-log]')) && /快照 v1/.test(m.text('[data-fx-log]')) && !!m.one(`[data-fx-report="${PREV}:1"]`), m.text('[data-fx-side-close]').slice(0, 160))
    // 解鎖要原因
    await m.period(PREV)
    await m.click(m.one('[data-fx-reopen]'), 20)
    await m.click(m.one('[data-fx-reopenok]'), 20)
    check('D 解鎖沒寫原因 → 不解鎖', ((m.db().periods || []).find((p) => p.id === PREV) as Row)?.st === 'closed')
    m.setVal(m.one('#cfReopenWhy'), '補 401 差異')
    await m.click(m.one('[data-fx-reopenok]'), 20)
    const prev = (m.db().periods || []).find((p) => p.id === PREV) as Row
    check('D 寫了原因才解鎖，原因進月結紀錄', prev?.st === 'open' && ((prev.log as Row[]) || []).some((l) => l.action === 'reopen' && l.reason === '補 401 差異'), prev?.log)
    check('D 右側紀錄出現「解鎖 · 原因」', /解鎖/.test(m.text('[data-fx-log]')) && /原因：補 401 差異/.test(m.text('[data-fx-log]')), m.text('[data-fx-log]'))
    m.wb.destroy()
  }

  /* ── D2. 月結紀錄的時間壞掉也能鎖帳（第 14 輪驗證修正） ─────────────────────────────── */
  {
    const m = await mount(OWNER, {
      txns: [txn('T1', 1, '顧問費', 50000, { v: ['發票'], ledgerRow: 1 })],
      bank: [bank('B1', 1, '匯入 顧問費', 50000, 'T1')],
      periods: [{ id: PREV, st: 'closed', by: 'yz', at: 1, checklist: [], findings: [], mailing: {}, reports: [], vat: {}, snapshots: [], log: [{ action: 'close', by: 'yz', at: 'not-a-date' }] }],
    })
    await m.money()
    await m.node('close')
    check('D2 時間壞掉的紀錄照樣列出、標「時間不明」', /時間不明/.test(m.text('[data-fx-log]')), m.text('[data-fx-log]'))
    await m.click(m.one('[data-fx-lock]'), 20)
    await m.click(m.one('[data-fx-lockok]'), 30)
    const p = (m.db().periods || []).find((x) => x.id === M) as Row | undefined
    check('D2 另一個月的紀錄時間壞掉，這個月仍然鎖得起來並存快照', p?.st === 'closed' && ((p?.snapshots as Row[]) || []).length === 1, String(JSON.stringify(p)).slice(0, 160))
    m.wb.destroy()
  }

  /* ── W. 類別清單與欄寬（第 14 輪驗證修正） ─────────────────────────────── */
  {
    const fs = await import('node:fs')
    const { LEDGER_CATEGORIES } = await import('../src/lib/finance/ledger-categories')
    const rt = fs.readFileSync(new URL(runtimePath, import.meta.url), 'utf8')
    const cats = (rt.match(/const CATS = (\[[^\]]*\])/) || [])[1]
    check('W 工作台的類別清單（CATS）和伺服器的清單（LEDGER_CATEGORIES）一字不差', !!cats && JSON.stringify(JSON.parse(cats.replace(/'/g, '"'))) === JSON.stringify(LEDGER_CATEGORIES), cats)
    const css = fs.readFileSync(new URL('../src/components/yuanzhan/v5/styles.ts', import.meta.url), 'utf8')
    check('W 主要文字欄不會被擠到 0：表格有最小寬度、框內橫捲；1360 以下右側面板疊到下方', /\[data-fx-recon\]\.fx-fixed\{min-width:640px\}/.test(css) && /\[data-fx-invtbl\]\.fx-fixed\{min-width:700px\}/.test(css) && /\.fx-checks\.fx-fixed\{min-width:600px\}/.test(css) && /max-width:1359px\)\{\.fx-page\.ssot-split\.open\{grid-template-columns:minmax\(0,1fr\)\}/.test(css))
    const m = await mount(OWNER, store())
    await m.money()
    await m.node('recon')
    check('W 被截斷的主要文字有 hover 全文（銀行摘要）', m.one('[data-fx-bank="BK7"] td.k')?.getAttribute('title') === 'ATM 轉出 ANTHROPIC')
    await m.node('close')
    check('W 鎖帳條件名稱有 hover 全文', m.all('table[data-fx-checks] td.k').every((td) => !!td.getAttribute('title')))
    m.wb.destroy()
  }

  /* ── E. 月結助理（F-17） ─────────────────────────────── */
  {
    const reply = {
      say: '9 月還差 4 項。我先把能做的排進清單，有 2 題要問你（還有 2 題排隊）。',
      questions: [
        { id: 'q1', kind: 'yesno', text: '9/11 利息存入 +38 帳本沒有｜要補一筆「收入 · 公司層級」嗎？' },
        { id: 'mail', kind: 'mail', text: '紙本憑證 3 張寄了嗎？' },
        { id: 'q3', kind: 'text', text: '第三題' },
        { id: 'q4', kind: 'text', text: '第四題' },
      ],
      uploads: [{ kind: 'bank', text: '9 月銀行對帳單 CSV' }, { kind: 'vat401', text: '（選填）401 PDF' }],
      actions: [{ type: 'accept_bank', bankId: 'BK4', txnId: 'T6' }, { type: 'adopt_bank', bankId: 'BK5', category: '利息收入', title: '利息存入' }],
      done: false,
    }
    fetchReply = (url) => (/ai\/close/.test(url) ? { reply } : null)
    const m = await mount(OWNER, store())
    await m.money()
    await m.node('close')
    await m.click(m.one('[data-fx-aistart]'), 60)
    check('E 「讓 AI 帶我結」切到右側月結助理分頁並開始（走既有 /api/company/operating/ai/close）', m.one('[data-fx-side="cSide:ai"]')?.classList.contains('on') && fetchLog.some((f) => /ai\/close/.test(f.url)))
    check('E 題卡一次兩張，其餘「還有 2 題排隊」', m.all('[data-fx-q]').length === 2 && /還有 2 題排隊/.test(m.text('[data-fx-side-close]')), m.all('[data-fx-q]').length)
    check('E 快速回答按鈕：是／否、今天寄出／還沒寄', !!m.one('[data-fx-q="q1"] [data-fx-quick="是"]') && !!m.one('[data-fx-q="mail"] [data-fx-quick="今天寄出"]'))
    check('E 需要上傳：必要與選填分開寫', /需要你上傳：9 月銀行對帳單 CSV（必要）/.test(m.text('[data-fx-up]')) && /401 PDF（選填）/.test(m.text('[data-fx-up]')), m.text('[data-fx-up]'))
    check('E 「確認後會做的事 · 2 項（現在還沒寫進帳）」＋「確認並完成（2 項）」', /確認後會做的事 · 2 項（現在還沒寫進帳）/.test(m.text('[data-fx-plan]')) && /確認並完成（2 項）/.test(flat(m.one('[data-fx-apply]'))), m.text('[data-fx-plan]'))
    check('E 補入帳的類別先對應到清單（模型說「利息收入」→ 收入），可改', flat(m.one('[data-fx-plancat="BK5"]')) === '收入', flat(m.one('[data-fx-plancat="BK5"]')))
    check('E 每個待辦 hover 顯示依據', /依據：銀行明細/.test(m.all('[data-fx-plan] .fx-pi')[0]?.getAttribute('title') || ''))
    fetchReply = (url) => (/ai\/close/.test(url) ? { reply: { ...reply, questions: [], actions: [] } } : null)
    await m.click(m.one('[data-fx-apply]'), 80)
    const b5 = bankOf(m, 'BK5'), t5 = (m.db().txns || []).find((t) => t.id === b5?.m) as Row | undefined
    check('E 確認並完成：補入帳類別是清單內的（收入），勾稽也寫了', !!t5 && t5.cat === '收入' && bankOf(m, 'BK4')?.m === 'T6', [t5?.cat, bankOf(m, 'BK4')?.m])
    fetchReply = null
    m.wb.destroy()
  }

  /* ── F. 401（F-18） ─────────────────────────────── */
  {
    const VM = Number(M.slice(5)) % 2 === 0 ? addM(M, -2) : addM(M, -1)
    const s = store()
    ;(s.periods as Row[]).push({ id: VM, st: VM === PREV ? 'closed' : 'open', by: 'yz', at: 1, checklist: [], findings: [], mailing: {}, reports: [], snapshots: [], log: [], vat: { notes: {}, ai: { confirmed: false, at: 1, values: { sales: 120000, salesTax: 6000, purchase: 50000, purchaseTax: 2500, payable: 3500 }, cites: { sales: { page: 1, quote: '銷售額合計 120,000', box: [0.6, 0.2, 0.2, 0.03] }, payable: { page: 2, quote: '本期應納稅額', box: null } } } } })
    if (VM === PREV) (s.periods as Row[]).shift()
    ;(s.finRuns as unknown) = [{ id: 'FR-vat|' + VM, rule: 'FR-vat', period: VM, st: 'uploaded', on: d(12), at: 1, by: 'yz', note: '', file: { name: '401.pdf', type: 'application/pdf', bytes: 1000, at: d(12) + ' 08:50', by: 'yz' } }]
    const m = await mount(OWNER, s)
    await m.money()
    await m.node('rhythm')
    const vatRow = m.all('[data-ssot-tbl="frMaster"] tr[data-ssot-key]').find((tr) => /401/.test(flat(tr)))
    check('F 節奏表有 401 那一列', !!vatRow)
    // 從節奏表的「401 勾稽」進入
    const go = vatRow ? [...vatRow.querySelectorAll('button')].find((b) => /401 勾稽/.test(flat(b))) : null
    await m.click(go, 30)
    check('F 從節奏表進入 401 勾稽（月結 › 401）', !!m.one('[data-fx-page="vat"]'), m.text('#inner').slice(0, 80))
    const rows = m.all('table[data-fx-vattbl] tbody tr').map((r) => flat(r.querySelector('td')))
    check('F 五列：銷售額、銷項稅額、進項、進項稅額、應納（退）稅額', rows.join('|') === '銷售額（未稅）|銷項稅額|進項（未稅）|進項稅額|應納（退）稅額', rows)
    check('F 401 表欄：AI 讀到的數字標紫色（待確認）＋說明 chip', !!m.one('[data-fx-vat="sales"] .fx-vin.ai') && /AI 讀取 · 待確認/.test(m.text('[data-fx-page="vat"]')))
    check('F 右側 401 表：紫框＝可信位置；位置不可信改顯示頁碼＋原文引句（#49）', !!m.one('[data-fx-pdf="sales"] b.box') && !m.one('[data-fx-pdf="payable"] b.box') && /第 2 頁：「本期應納稅額」/.test(m.text('[data-fx-pdf="payable"]')), m.text('[data-fx-pdfform]').slice(0, 120))
    const diffRow = m.all('table[data-fx-vattbl] tbody tr.diff')[0]
    check('F 有差異的列出現原因 chip（開票時間差／代收付／其他…）', !!diffRow && !!diffRow.querySelector('[data-fx-reason$=":開票時間差"]') && !!diffRow.querySelector('[data-fx-reason$=":other"]'), flat(diffRow))
    const key = diffRow?.getAttribute('data-fx-vat') || ''
    await m.click(diffRow?.querySelector('[data-fx-reason$=":開票時間差"]'), 20)
    const recv = (m.db().periods || []).find((p) => p.id === VM) as Row
    check('F 點原因 chip 就地記下', ((recv?.vat as Row)?.notes as Row)?.[key] === '開票時間差', (recv?.vat as Row)?.notes)
    check('F 資料庫裡的 401 數字還沒確認前不變（AI 只是待確認）', (recv?.vat as Row)?.sales == null)
    // 手改一格，不整頁重畫
    const inp = m.one('[data-fx-vatin="purchase"]') as HTMLInputElement
    m.setVal(inp, '48000')
    check('F 手改數字：差異欄就地更新、輸入框沒有被重畫', m.one('[data-fx-vatin="purchase"]') === inp && /48,000|—|一致|[+−]/.test(m.text('[data-fx-vat="purchase"] [data-fx-vdiff]')))
    await m.click(m.one('[data-fx-vatok]'), 20)
    const rv = (m.db().periods || []).find((p) => p.id === VM) as Row
    const vat = rv?.vat as Row
    check('F 「確認 401 數字」：手改的值優先、其餘用 AI 讀到的；AI 標記為已確認', vat?.purchase === 48000 && vat?.sales === 120000 && (vat?.ai as Row)?.confirmed === true, vat)
    const run = ((m.db().finRuns || []) as Row[]).find((r) => r.id === 'FR-vat|' + VM)
    check('F 同一筆命令把節奏那一期標完成', run?.st === 'done', run?.st)
    check('F 介接點：AI 讀取還沒接上時按鈕停用（不呼叫模型）', await (async () => { await m.click(m.one('[data-fx-side="vSide:ai"]'), 20); return m.one('[data-fx-vatread]')?.hasAttribute('disabled') })())
    m.wb.destroy()
  }

  /* ── G. 成員 ─────────────────────────────── */
  {
    const m = await mount(MEMBER, store())
    await m.money()
    check('G 成員的樹沒有對帳與月結', !m.one('[data-cf-tree] [data-cf-node="recon"]') && !m.one('[data-cf-tree] [data-cf-node="close"]'))
    m.wb.navigate('money', 4)
    await tick(30)
    const html = m.root.innerHTML
    check('G 成員直接導到對帳：銀行明細、調節表、發票都不在 DOM', !/ANTHROPIC|調節表|XY00000211|利息存入/.test(html))
    m.wb.navigate('money', 5)
    await tick(30)
    check('G 成員直接導到月結：條件表與異常不在 DOM', !m.one('[data-fx-checks]') && !m.one('[data-fx-finds]') && !/利息存入/.test(m.root.innerHTML))
    m.wb.destroy()
  }

  /* ── H. 示範資料 ─────────────────────────────── */
  {
    const m = await mount(OWNER, null)
    await m.money()
    await m.node('recon')
    check('H 示範：對帳有建議、帳本沒有這筆、已勾稽、現金付款判斷', !!m.one('.fx-chip.sug') && /帳本沒有這筆/.test(m.text('table[data-fx-recon]')) && /已勾稽/.test(m.text('table[data-fx-recon]')) && /現金付款/.test(m.text('[data-fx-lonly]')))
    check('H 示範：調節表用對帳單餘額，差額 0', /銀行帳面餘額（9\/12）/.test(m.text('[data-fx-adjust]')) && m.one('[data-fx-diff]')?.getAttribute('data-fx-diff') === '0', m.text('[data-fx-adjust]'))
    await m.click(m.button('發票', '[data-fx-recon-seg]'), 20)
    check('H 示範：發票有建議配對與紫色用途建議', !!m.one('.fx-led.rule') && !!m.one('.fx-use.sug'))
    await m.node('close')
    check('H 示範：月結紀錄有鎖定／解鎖／再鎖定，報告有 v1、v2', /7 月 解鎖/.test(m.text('[data-fx-log]')) && /7 月 再鎖定/.test(m.text('[data-fx-log]')) && /8 月 鎖定/.test(m.text('[data-fx-log]')) && !!m.one('[data-fx-report="2026-07:2"]'), m.text('[data-fx-log]'))
    check('H 示範：異常有高嚴重度（可能重複付款 Notion）', /可能重複付款：Notion/.test(m.text('[data-fx-finds]')), m.text('[data-fx-finds]').slice(0, 200))
    await m.click(m.one('[data-fx-aistart]'), 40)
    check('H 示範（預覽模式不連伺服器）：題卡與清單照樣排出來、標「示範」', m.all('[data-fx-q]').length >= 1 && /示範/.test(m.text('[data-fx-side-close]')) && !!m.one('[data-fx-plan]'), m.text('[data-fx-side-close]').slice(0, 160))
    const sendRaw = JSON.stringify(m.db())
    check('H 示範原話不含帳號', !/\d{3}-\d{3}-\d{6}|\d{10,}/.test(sendRaw.replace(/"at":\d+|"bal":\d+|"Date\.UTC[^"]*"|\d{13}/g, '')))
    m.wb.destroy()
  }

  console.log(`\n${pass} passed, ${fail} failed`)
  if (fail) process.exit(1)
}

main().catch((e) => { console.error(e); process.exit(1) })
