/**
 * 讀取端的席位過濾（operating-store-scope.ts）：規則單元檢查，加上成員用過濾後的資料開工作台不丟錯。
 *
 *   npx tsx scripts/check-store-scope.mts
 *
 * 走 database 模式的載入路徑（store → createV5State → mountV5），真的去點按鈕，
 * 斷言使用者講得出來的幾條線：
 *   - 負責人進來在帳務 · 帳本，成員進來在收單 · 收件匣；舊的分頁索引導到對的地方
 *   - 收件匣兩種檢視：成員預設逐筆過單（一次一題），負責人預設一張清單（就地補、可批次）
 *   - 成員交件 → 等核准 → 負責人核准 → 待歸帳 → 歸帳成交易（不再自動寫成「公司層級／場地」）
 *   - 對帳有建議配對、CSV 匯入；月結檢查沒過不能鎖，鎖了以後編輯變成加註，解鎖要原因
 *   - 洞察不顯示沒有來源的數字（Runway、應收未收）
 *   - 成員點進帳務看到的是邊界說明，不是空表格
 */
import { JSDOM } from 'jsdom'

import type { YuanzhanSeat } from '../src/lib/auth/yuanzhan-actor'
import { operatingToday } from '../src/lib/ui-data/yuanzhan/v5-state'

const M = operatingToday().slice(0, 7)
const d = (day: number) => `${M}-${String(day).padStart(2, '0')}`

let checks = 0
let failed = 0
function check(name: string, condition: boolean, detail = '') {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}${detail ? `   → ${detail}` : ''}`)
    return
  }
  failed += 1
  console.error(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`)
}

let dom: JSDOM
function installGlobals(next: JSDOM) {
  dom = next
  const g = globalThis as unknown as Record<string, unknown>
  g.window = next.window
  g.document = next.window.document
  try {
    Object.defineProperty(g, 'navigator', { value: next.window.navigator, configurable: true })
  } catch {
    /* 某些 node 版本的 navigator 是唯讀 getter */
  }
  const win = next.window as unknown as Record<string, unknown>
  for (const key of ['Node', 'Element', 'HTMLElement', 'CustomEvent', 'Event', 'MutationObserver', 'AbortController', 'AbortSignal', 'CSS', 'DOMParser', 'XMLSerializer', 'File', 'FileReader', 'Blob']) {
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
  // jsdom 的 Blob 沒有 text()；瀏覽器有。用 FileReader 補上，runtime 不必為測試改寫。
  const blobProto = next.window.Blob.prototype as unknown as { text?: () => Promise<string> }
  if (!blobProto.text) {
    blobProto.text = function (this: Blob) {
      return new Promise((resolve) => {
        const reader = new next.window.FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.readAsText(this)
      })
    }
  }
  // 上傳：預簽回一個假的 R2 key，PUT 直接成功；寫入管線回版本號。
  g.fetch = (url: string, init?: { method?: string }) => {
    if (String(url).startsWith('/api/company/operating/uploads') && init?.method === 'POST') {
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ objectKey: 'operating/2026-09/test.jpg', uploadUrl: 'https://r2.test/put' }) })
    }
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ version: 0, applied: [], rejected: [] }) })
  }
}

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))

const OWNER: YuanzhanSeat = { email: 'taioliver688@gmail.com', actor: 'yz', role: 'owner', canSwitchActor: false }
const MEMBER: YuanzhanSeat = { email: 'lilyzuo405@gmail.com', actor: 'lily', role: 'member', canSwitchActor: false }


async function mount(seat: YuanzhanSeat, store: Record<string, unknown>) {
  installGlobals(new JSDOM('<!doctype html><html><body></body></html>'))
  const { createV5State } = await import('../src/lib/ui-data/yuanzhan/v5-state')
  const mod = await import('../src/components/yuanzhan/v5/runtime.js')
  const mountV5 = mod.mountV5 as (root: unknown, state: unknown) => {
    destroy(): void; navigate(wb: string, tab?: number): void; snapshot(): Record<string, unknown[]>
  }
  const base = { dayLogs: [], todayIssues: [], lineComments: [], journalComments: [], journalPeer: {}, ...store }
  const state = createV5State('empty', seat, null, 'database', base)
  const root = dom.window.document.createElement('div')
  root.className = 'v5-root'
  dom.window.document.body.appendChild(root)
  const wb = mountV5(root, JSON.parse(JSON.stringify(state)))
  await tick()
  const flat = (el: Element | null) => (el?.textContent || '').replace(/\s+/g, ' ').trim()
  const all = (sel: string) => [...root.querySelectorAll(sel)] as HTMLElement[]
  const m = {
    root,
    wb,
    db: () => wb.snapshot(),
    go: async (tab?: number) => { wb.navigate('money', tab); await tick() },
    text: (sel = '#inner') => flat(root.querySelector(sel)),
    face: () => flat(root.querySelector('.cf-face.on b')),
    tab: () => flat(root.querySelector('.cf-subtabs .tab.on')),
    all,
    button: (label: string, scope = '') => all(`${scope} button`).find((b) => flat(b).includes(label)) || null,
    click: async (el: Element | null | undefined) => { (el as HTMLElement | null)?.click(); await tick() },
    toasts: () => flat(root.querySelector('#toasts')),
    /** 用 aria-label 找一個就地編輯的格子（可能是值、也可能是琥珀色空格）。 */
    cell: (label: string, scope = '') => all(`${scope} button, ${scope} input, ${scope} select`).find((e) => (e.getAttribute('aria-label') || '').includes(label)) || null,
    /** 點開一個格子、填值、收工。select 用 change，輸入框用 blur。 */
    fill: async (label: string, value: string, scope = '') => {
      const target = all(`${scope} button`).find((e) => (e.getAttribute('aria-label') || '').includes(label))
      if (!target) return false
      target.click()
      await tick()
      const el = root.querySelector('[data-tc-in]') as HTMLInputElement | HTMLSelectElement | null
      if (!el) return false
      el.value = value
      el.dispatchEvent(new dom.window.Event(el.tagName === 'SELECT' ? 'change' : 'blur'))
      await tick()
      return true
    },
    /** 找到 runtime 剛建立的 file input，塞一個檔案進去再觸發 change。 */
    feedFile: async (name: string, body: string, type: string) => {
      const input = [...root.querySelectorAll('input[type=file]')].pop() as HTMLInputElement | undefined
      if (!input) return false
      const file = new dom.window.File([body], name, { type })
      Object.defineProperty(input, 'files', { value: [file] })
      input.dispatchEvent(new dom.window.Event('change'))
      await tick(20)
      return true
    },
  }
  return m
}

const txn = (id: string, day: number, t: string, amt: number, extra: Record<string, unknown> = {}) =>
  ({ id, d: d(day), t, p: '公司層級', cat: amt > 0 ? '收入' : '工具', amt, pass: false, v: ['發票'], files: [], note: '', ...extra })
const bank = (id: string, day: number, t: string, amt: number, m = '') => ({ id, d: d(day), t, amt, m })


/* ---------- 讀取端的席位過濾 ---------- */
import { scopeOperatingStore } from '../src/lib/services/operating-store-scope'

type Row = Record<string, unknown>
const FULL: Record<string, unknown> = {
  projects: [{ id: 'PRJ-L', t: 'Lily 的專案', owner: 'lily', budget: 10000, rate: 10, cap: 20, status: '進行中' }, { id: 'PRJ-Y', t: '負責人的專案', owner: 'yz', budget: 880000, rate: 15, cap: 30, status: '進行中' }, { id: 'PRJ-I', t: '有 Lily 工作的專案', owner: 'yz', budget: 50000, rate: 5, cap: 10, status: '進行中' }],
  issues: [{ id: 'ISS-1', t: 'Lily 的工作', p: 'PRJ-I', owner: 'lily', st: 'Doing' }],
  txns: [txn('T1', 1, 'Lily 專案收入', 50000, { p: 'PRJ-L' }), txn('T2', 1, '負責人專案收入', 90000, { p: 'PRJ-Y' }), txn('T3', 2, '公司房租', -30000), txn('T4', 2, '工作專案支出', -1000, { p: 'PRJ-I' })],
  payroll: [{ who: 'lily', base: 52000, overtime: 0, milestone: 0, separate: false }, { who: 'yz', base: 90000, overtime: 0, milestone: 0, separate: false }],
  reimb: [{ id: 'R1', who: 'lily', t: '計程車', amt: 300, st: '已送', d: d(1) }, { id: 'R2', who: 'yz', t: '餐敘', amt: 3000, st: '已付', d: d(1) }],
  intake: [{ id: 'I1', who: 'lily', t: '收據', amt: 300, d: d(1), p: '', st: 'draft', file: null, reimb: '', txn: '' }, { id: 'I2', who: 'yz', t: '發票', amt: 100, d: d(1), p: '', st: 'unfiled', file: null, reimb: '', txn: '' }],
  contracts: [{ id: 'C-L', p: 'PRJ-L', total: 100000 }, { id: 'C-Y', p: 'PRJ-Y', total: 200000 }],
  terms: [{ id: 'TM-L', c: 'C-L', seq: 1, label: '首期', amount: 50000, expectedOn: d(1), invoicedOn: '', settledOn: '', st: 'pending', txn: '' }, { id: 'TM-Y', c: 'C-Y', seq: 1, label: '首期', amount: 100000, expectedOn: d(1), invoicedOn: '', settledOn: '', st: 'pending', txn: '' }],
  bank: [bank('B1', 1, '匯入', 90000, 'T2')],
  accounts: [{ id: 'ACC1', name: '台銀', kind: 'bank', opening: 1000000, asOf: d(1) }],
  cashConfig: { monthlyBurn: 200000 },
  invoices: [{ id: 'INV1', dir: 'purchase', no: 'AB12345678', d: d(1), party: 'x', net: 1, tax: 0, total: 1, st: 'valid', m: '', usage: '' }],
  periods: [{ id: '2026-11', st: 'closed', by: 'yz', at: 1, checklist: [{ l: 'x' }], log: [{ action: 'reopen', reason: '機密原因' }], findings: [{ answer: '機密說明' }], snapshots: [{ v: 1, data: { kpi: { income: 1 } } }], mailing: { batches: [] }, vat: { sales: 1 }, reports: [{ id: 'RPT1' }] }],
  timesheet: { yz: [{ wk: 'w', from: d(1), days: [60, 0, 0, 0, 0, 0, 0] }], lily: [{ wk: 'w', from: d(1), days: [120, 0, 0, 0, 0, 0, 0] }], __settings: { published: true, publishedAt: d(1), publishedBy: 'yz', normal: { lily: 130, yz: 160 }, locks: { '2026-09': { at: d(1), by: 'yz' } }, lockLog: [{ month: '2026-09', action: 'lock', at: d(1), by: 'yz' }] } },
}

async function main() {
  const owner = scopeOperatingStore(FULL, { full: true, seatKeys: ['yz'] })
  check('負責人拿完整資料（同一個物件）', owner === FULL)
  const m = scopeOperatingStore(FULL, { full: false, seatKeys: ['lily'] }) as Record<string, unknown>
  const ids = (k: string) => ((m[k] || []) as Row[]).map((r) => String(r.id ?? r.who))
  check('交易只有參與的專案（負責的專案＋有自己工作的專案）', JSON.stringify(ids('txns')) === JSON.stringify(['T1', 'T4']), ids('txns').join(','))
  check('公司層級交易不給成員', !ids('txns').includes('T3'))
  const pj = (id: string) => (m.projects as Row[]).find((p) => p.id === id) as Row
  check('專案清單照給', (m.projects as Row[]).length === 3)
  check('非參與專案拿掉預算、獎金率、上限', !('budget' in pj('PRJ-Y')) && !('rate' in pj('PRJ-Y')) && !('cap' in pj('PRJ-Y')) && pj('PRJ-Y').t === '負責人的專案')
  check('參與的專案保留預算', pj('PRJ-L').budget === 10000 && pj('PRJ-I').budget === 50000)
  check('薪資試算只有自己的', JSON.stringify(ids('payroll')) === JSON.stringify(['lily']))
  check('報帳、收件只有自己的', JSON.stringify(ids('reimb')) === JSON.stringify(['R1']) && JSON.stringify(ids('intake')) === JSON.stringify(['I1']))
  check('合約與期款只有參與的專案', JSON.stringify(ids('contracts')) === JSON.stringify(['C-L']) && JSON.stringify(ids('terms')) === JSON.stringify(['TM-L']))
  check('銀行、帳戶、發票、支出假設都不給', [m.bank, m.accounts, m.invoices].every((x) => Array.isArray(x) && x.length === 0) && JSON.stringify(m.cashConfig) === '{}')
  const p = (m.periods as Row[])[0]
  check('月結只留鎖帳狀態', p.id === '2026-11' && p.st === 'closed' && !JSON.stringify(p).includes('機密') && (p.snapshots as unknown[]).length === 0)
  const ts = m.timesheet as Record<string, unknown>
  check('出勤只有自己的', Object.keys(ts).sort().join(',') === '__settings,lily')
  check('出勤設定只留發布狀態、自己的約定工時與哪些月份已鎖定（不給鎖定紀錄）', JSON.stringify(ts.__settings) === JSON.stringify({ published: true, publishedAt: d(1), normal: { lily: 130 }, locks: { '2026-09': { at: d(1), by: 'yz' } } }), JSON.stringify(ts.__settings))
  check('原本的 store 沒被改到', (FULL.txns as Row[]).length === 4 && Object.keys(FULL.timesheet as object).length === 3)
  const nobody = scopeOperatingStore(FULL, { full: false, seatKeys: [] }) as Record<string, unknown>
  check('沒有席位的人什麼金流都拿不到', (nobody.txns as unknown[]).length === 0 && (nobody.payroll as unknown[]).length === 0 && Object.keys(nobody.timesheet as object).join(',') === '__settings' && JSON.stringify((nobody.timesheet as Row).__settings).includes('"normal":{}'))

  // 26h（Owner #84）：明確設成「檢視」的專案——進度、任務、文件照給；金額（交易、預算、獎金比例與上限、期的預算、
  // 合約與期款、預算確認值、歸進專案的收據照片）比照不參與。lily 在那個專案另有自己的工作：明確設定優先，仍是檢視。
  const VIEW: Record<string, unknown> = {
    projects: [{ id: 'PRJ-V', t: '檢視專案', owner: 'yz', members: { lily: 'view' }, budget: 7084001, rate: 17, cap: 23, health: 'ok', status: '進行中' }, { id: 'PRJ-E', t: '編輯專案', owner: 'yz', members: { lily: 'edit' }, budget: 7084011, rate: 17, cap: 23, status: '進行中' }],
    issues: [{ id: 'ISS-V', t: 'Lily 在檢視專案的工作', p: 'PRJ-V', owner: 'lily', st: 'Doing' }],
    milestones: [{ id: 'MS-V', projectId: 'PRJ-V', title: '檢視里程碑', bonus: 7084002 }, { id: 'MS-E', projectId: 'PRJ-E', title: '編輯里程碑', bonus: 7084012 }],
    phaseCycles: [{ id: 'CY-V', projectId: 'PRJ-V', ordinal: 1, budget: 7084003 }, { id: 'CY-E', projectId: 'PRJ-E', ordinal: 1, budget: 7084013 }],
    txns: [txn('TV', 1, '檢視專案支出', -7084005, { p: 'PRJ-V' }), txn('TE', 1, '編輯專案支出', -7084015, { p: 'PRJ-E' })],
    contracts: [{ id: 'C-V', p: 'PRJ-V', total: 7084004 }, { id: 'C-E', p: 'PRJ-E', total: 7084014 }],
    terms: [{ id: 'TM-V', c: 'C-V', seq: 1, amount: 7084006 }, { id: 'TM-E', c: 'C-E', seq: 1, amount: 7084016 }],
    facts: [{ id: 'F-V', f: 'budget.projectBudget', p: 'PRJ-V', value: 7084007 }, { id: 'F-E', f: 'budget.projectBudget', p: 'PRJ-E', value: 7084017 }],
    assets: [
      { id: 'A-VR', name: '檢視專案收據.jpg', projectId: 'PRJ-V', origin: 'cashflow', author: 'yz' },
      { id: 'A-VD', name: '檢視專案文件.pdf', projectId: 'PRJ-V', origin: 'library', author: 'yz' },
      { id: 'A-ER', name: '編輯專案收據.jpg', projectId: 'PRJ-E', origin: 'cashflow', author: 'yz' },
    ],
  }
  const v = scopeOperatingStore(VIEW, { full: false, seatKeys: ['lily'] }) as Record<string, unknown>
  const vIds = (k: string) => ((v[k] || []) as Row[]).map((r) => String(r.id))
  const vRow = (k: string, id: string) => ((v[k] || []) as Row[]).find((r) => r.id === id) as Row
  check('#84 檢視：專案、任務、里程碑、期、一般文件照給', !!vRow('projects', 'PRJ-V') && vIds('issues').includes('ISS-V') && vIds('milestones').includes('MS-V') && vIds('phaseCycles').includes('CY-V') && vIds('assets').includes('A-VD'))
  check('#84 檢視：專案的預算、獎金比例、上限拿掉（健康照給，不是金額）', !('budget' in vRow('projects', 'PRJ-V')) && !('rate' in vRow('projects', 'PRJ-V')) && !('cap' in vRow('projects', 'PRJ-V')) && vRow('projects', 'PRJ-V').health === 'ok')
  check('#84 檢視：交易、合約、期款、預算確認值、歸進專案的收據都不給；編輯照給', JSON.stringify([vIds('txns'), vIds('contracts'), vIds('terms'), vIds('facts')]) === JSON.stringify([['TE'], ['C-E'], ['TM-E'], ['F-E']]) && !vIds('assets').includes('A-VR') && vIds('assets').includes('A-ER'), JSON.stringify([vIds('txns'), vIds('contracts'), vIds('terms'), vIds('facts'), vIds('assets')]))
  check('#84 檢視：期的預算與里程碑獎金拿掉；編輯照給（獎金另由關卡只給帶領人）', !('budget' in vRow('phaseCycles', 'CY-V')) && !('bonus' in vRow('milestones', 'MS-V')) && vRow('phaseCycles', 'CY-E').budget === 7084013 && vRow('milestones', 'MS-E').bonus === 7084012)
  const vText = JSON.stringify(v)
  check('#84 檢視：store 裡沒有任何一個檢視專案的金額', ['7084001', '7084002', '7084003', '7084004', '7084005', '7084006', '7084007'].every((n) => !vText.includes(n)))

  // 26k（Owner #86）：財務類資料夾（用途合約／專案財務，或在它底下）裡的檔比照金額——「檢視」不給、「編輯」照給；
  // 一般資料夾照舊。舊程式（沒有 financeFolder 這一條）會把檢視專案「合約與報價」裡的報價單送出去。
  const FIN: Record<string, unknown> = {
    projects: [{ id: 'PRJ-V', t: '檢視專案', owner: 'yz', members: { lily: 'view' } }, { id: 'PRJ-E', t: '編輯專案', owner: 'yz', members: { lily: 'edit' } }],
    folders: [
      { id: 'FLD-VR', projectId: 'PRJ-V', parentId: '', kind: 'ROOT', name: '專案硬碟' },
      { id: 'FLD-VC', projectId: 'PRJ-V', parentId: 'FLD-VR', kind: 'CONTRACT', name: '合約與報價' },
      { id: 'FLD-VCS', projectId: 'PRJ-V', parentId: 'FLD-VC', kind: 'GENERIC', name: '回簽掃描' },
      { id: 'FLD-VF', projectId: 'PRJ-V', parentId: 'FLD-VR', kind: 'FINANCE', name: '專案財務' },
      { id: 'FLD-VG', projectId: 'PRJ-V', parentId: 'FLD-VR', kind: 'GENERIC', name: '會議' },
      { id: 'FLD-ER', projectId: 'PRJ-E', parentId: '', kind: 'ROOT', name: '專案硬碟' },
      { id: 'FLD-EC', projectId: 'PRJ-E', parentId: 'FLD-ER', kind: 'CONTRACT', name: '合約與報價' },
    ],
    assets: [
      { id: 'A-VQ', name: '報價單-7086001.pdf', projectId: 'PRJ-V', folderId: 'FLD-VC', origin: 'library', author: 'yz' },
      { id: 'A-VS', name: '回簽-7086002.pdf', projectId: 'PRJ-V', folderId: 'FLD-VCS', origin: 'library', author: 'yz' },
      { id: 'A-VB', name: '預算-7086003.xlsx', projectId: 'PRJ-V', folderId: 'FLD-VF', origin: 'library', author: 'yz' },
      { id: 'A-VG', name: '會議紀錄.docx', projectId: 'PRJ-V', folderId: 'FLD-VG', origin: 'library', author: 'yz' },
      { id: 'A-VM', name: '自己傳的報價.pdf', projectId: 'PRJ-V', folderId: 'FLD-VC', origin: 'library', author: 'lily' },
      { id: 'A-EQ', name: '編輯專案報價單.pdf', projectId: 'PRJ-E', folderId: 'FLD-EC', origin: 'library', author: 'yz' },
    ],
  }
  const fv = scopeOperatingStore(FIN, { full: false, seatKeys: ['lily'] }) as Record<string, unknown>
  const fIds = ((fv.assets || []) as Row[]).map((r) => String(r.id))
  check('#86 檢視：合約與報價、其子資料夾、專案財務裡的檔都不給', !fIds.includes('A-VQ') && !fIds.includes('A-VS') && !fIds.includes('A-VB'), fIds.join(','))
  check('#86 檢視：一般資料夾照給；自己上傳的照給（與收據同一條）', fIds.includes('A-VG') && fIds.includes('A-VM'), fIds.join(','))
  check('#86 編輯：合約與報價裡的檔照給', fIds.includes('A-EQ'), fIds.join(','))
  check('#86 檢視：store 裡沒有財務資料夾檔的名稱', !/7086001|7086002|7086003/.test(JSON.stringify(fv)))
  check('#86 資料夾本身照給（畫面標「限參與者」）', ((fv.folders || []) as Row[]).some((f) => f.id === 'FLD-VC'))
  const fo = scopeOperatingStore(FIN, { full: true, seatKeys: ['yz'] }) as Record<string, unknown>
  check('#86 負責人照全部', ((fo.assets || []) as Row[]).length === 6)
  const { financeFolderIds, isFinanceCloudFolder } = await import('../src/lib/services/project-member-access')
  const tree = financeFolderIds([{ id: 'a', parentId: null, own: false }, { id: 'b', parentId: 'a', own: true }, { id: 'c', parentId: 'b', own: false }, { id: 'd', parentId: 'c', own: false }, { id: 'x', parentId: 'y', own: false }, { id: 'y', parentId: 'x', own: false }])
  check('#86 財務類往下繼承（孫子也算），上層不受影響，環不會卡住', [...tree].sort().join() === 'b,c,d', [...tree].join())
  check('#86 雲端資料夾：名稱判斷、明確標記優先、專案資料夾本身不看名稱、_封存 算',
    isFinanceCloudFolder({ name: '合約 & 報價' }) && isFinanceCloudFolder({ name: '2026 預算' }) && !isFinanceCloudFolder({ name: '會議紀錄' }) &&
    !isFinanceCloudFolder({ name: '合約', financeLock: false }) && isFinanceCloudFolder({ name: '會議', financeLock: true }) &&
    !isFinanceCloudFolder({ name: '預算系統專案' }, { root: true }) && isFinanceCloudFolder({ name: '_封存' }))
  check('#86 雲端資料夾名稱：英文（不分大小寫）與經費、報帳、估價、付款、會計也算財務類',
    ['Contract', 'Quotes', 'QUOTATION', 'budget 2026', 'Invoices', 'Finance', 'financial', 'Billing', 'payment records', '經費', '報帳', '估價單', '付款', '會計'].every((n) => isFinanceCloudFolder({ name: n })) && !isFinanceCloudFolder({ name: 'Meeting notes' }) && !isFinanceCloudFolder({ name: 'Design' }))

  // 成員用過濾後的資料開工作台：每個模組的每個分頁都要畫得出來、不丟錯
  const member = await mount(MEMBER, JSON.parse(JSON.stringify(m)))
  const errors: string[] = []
  const origError = console.error
  console.error = (...a: unknown[]) => { errors.push(a.map(String).join(' ').slice(0, 160)); }
  const rail = ['journal', 'desk', 'project', 'money', 'capacity', 'commit', 'signal']
  let tabs = 0
  for (const wb of rail) {
    for (let i = 0; i < 12; i++) {
      try { member.wb.navigate(wb, i); await tick(); tabs++ } catch (e) { errors.push(`${wb}/${i}: ${String(e).slice(0, 120)}`) }
    }
  }
  console.error = origError
  check('成員用過濾後的資料逐一打開各模組分頁，沒有錯誤', errors.length === 0, errors.slice(0, 3).join(' | ') || `${tabs} 次切換`)
  await member.go(0)
  check('成員的收件匣看得到自己的收據', member.text().includes('收據'), member.text().slice(0, 80))
  member.wb.destroy()

  // 26h：「檢視」成員用過濾後的資料逐頁打開（專案頁、金流），不丟錯、不出現 NaN
  const viewer = await mount(MEMBER, JSON.parse(JSON.stringify(v)))
  const vErrors: string[] = []
  const vNaN: string[] = []
  const vOrig = console.error
  console.error = (...a: unknown[]) => { vErrors.push(a.map(String).join(' ').slice(0, 160)); }
  for (const wb of ['project', 'money']) {
    for (let i = 0; i < 12; i++) {
      try { viewer.wb.navigate(wb, i); await tick(); if (/NaN/.test(viewer.text())) vNaN.push(`${wb}/${i}`) } catch (e) { vErrors.push(`${wb}/${i}: ${String(e).slice(0, 120)}`) }
    }
  }
  console.error = vOrig
  check('#84 檢視成員逐一打開專案與金流分頁，沒有錯誤、沒有 NaN', vErrors.length === 0 && vNaN.length === 0, [...vErrors.slice(0, 3), ...vNaN].join(' | '))
  viewer.wb.destroy()

  // 26k 畫面驗證（Owner #88）：帶領人 Lily 的 store 看得到歸進專案的收據；公司 AI 的「引用」選單、起手問題、
  // 釘選晶片都不能列這個檔（伺服器也不讀）。負責人照常。舊程式會把「收據照片_L.jpg」列進引用選單與起手問題。
  for (const [who, seat] of [['lily', MEMBER], ['yz', OWNER]] as const) {
    const AI: Record<string, unknown> = {
      projects: [{ id: 'PRJ-L', t: 'Lily 帶的專案', owner: 'lily' }],
      assets: [
        { id: 'AST-RCPT-L', name: '收據照片_L.jpg', kind: 'image', projectId: 'PRJ-L', origin: 'cashflow', author: 'lily', status: 'ready', day: d(2), bornAt: 2 },
        { id: 'AST-CRED-1', name: '營業登記_信用.pdf', kind: 'pdf', origin: 'library', credit: 'company', author: 'yz', status: 'ready', day: d(2), bornAt: 3 },
        { id: 'AST-NORM-1', name: '會議紀錄_一般.pdf', kind: 'pdf', origin: 'journal', author: 'lily', status: 'ready', day: d(2), bornAt: 1 },
      ],
    }
    const v = await mount(seat, JSON.parse(JSON.stringify(AI)))
    try { v.wb.navigate('ai', 0) } catch { /* 沒有 AI 分頁也繼續 */ }
    await tick(50)
    try { v.wb.navigate('ai', 0) } catch { /* 對話清單讀完再畫一次 */ }
    await tick(50)
    // 起手問題在日誌右側的 AI 分頁（journal-assist）
    v.wb.navigate('journal', 0); await tick(50)
    const aiTab = v.all('[data-jd-stab="ai"]')
    for (const b of aiTab) { b.click(); await tick(50); if (v.all('.ja-q').length) break }
    const starters = v.all('.ja-q').map((b) => b.textContent || '').join(' | ')
    v.wb.navigate('ai', 0); await tick(50)
    const refBtn = v.all('button').find((b) => /^引用截圖/.test(b.getAttribute('title') || '') && !!b.closest('.ja, [class*="ja-"], #jaInput, form, div'))
    refBtn?.click()
    await tick(20)
    const picks = v.all('.rq-refpick-it').map((b) => (b.textContent || '').replace(/\s+/g, ' '))
    const mine = picks.join(' | ')
    if (who === 'lily') {
      check('#88 帶領人（非負責人）的公司 AI 引用選單：有一般檔、沒有收據與信用檔案', !!refBtn && picks.some((t) => t.includes('會議紀錄_一般')) && !/收據照片_L|營業登記_信用/.test(mine), mine.slice(0, 200) || 'no ref button')
      check('#88 帶領人的起手問題不拿收據當例子（改拿一般檔）', /會議紀錄_一般/.test(starters) && !/收據照片_L/.test(starters), starters.slice(0, 160))
    } else {
      check('#88 負責人的公司 AI 引用選單照常列出收據', !!refBtn && /收據照片_L/.test(mine), mine.slice(0, 200) || 'no ref button')
      check('#88 負責人的起手問題照常（第一個檔）', /收據照片_L/.test(starters), starters.slice(0, 160))
    }
    v.wb.destroy()
  }

  console.log(`\n${checks - failed}/${checks} passed`)
  if (failed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
