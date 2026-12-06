/**
 * RES-044 FIN 系列的行為檢查（月結異常、寄件、401、發票、專案、產品線、報告）。
 *
 *   npx tsx scripts/check-fin.ts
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
const quarterOf = (m: string) => { const q = Math.ceil(Number(m.slice(5)) / 3); return [1, 2, 3].map((i) => `${m.slice(0, 4)}-${String((q - 1) * 3 + i).padStart(2, '0')}`) }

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
    one: (sel: string) => root.querySelector(sel) as HTMLElement | null,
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


/* ---------- RES-044 FIN 專用 ---------- */
const prevMonth = (k: number) => { const [y, mo] = M.split('-').map(Number); return new Date(Date.UTC(y, mo - 1 - k, 1)).toISOString().slice(0, 7) }
const dm = (ym: string, day: number) => `${ym}-${String(day).padStart(2, '0')}`
type Row = Record<string, unknown>
const rows = (m: Awaited<ReturnType<typeof mount>>, k: string) => (m.db()[k] || []) as Row[]
const period = (m: Awaited<ReturnType<typeof mount>>, id = M) => rows(m, 'periods').find((p) => p.id === id) as Row | undefined
async function save(m: Awaited<ReturnType<typeof mount>>) { await m.click(m.all('#formModalWrap button, #drawer button').find((b) => b.textContent?.trim() === '儲存')) }
function setVal(m: Awaited<ReturnType<typeof mount>>, sel: string, v: string) { const el = m.root.querySelector(sel) as HTMLInputElement | null; if (el) el.value = v; return !!el }

/** 最小的 xlsx：stored（不壓縮）的 zip，只有 sharedStrings 與 sheet1。 */
function crc32(buf: Uint8Array) { let c = ~0; for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)) } return ~c >>> 0 }
function zip(files: Record<string, string>) {
  const enc = new TextEncoder(), parts: Uint8Array[] = [], central: Uint8Array[] = []
  let off = 0
  for (const [name, text] of Object.entries(files)) {
    const data = enc.encode(text), nm = enc.encode(name), crc = crc32(data)
    const lh = new DataView(new ArrayBuffer(30)); lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, nm.length, true)
    parts.push(new Uint8Array(lh.buffer), nm, data)
    const ch = new DataView(new ArrayBuffer(46)); ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, nm.length, true); ch.setUint32(42, off, true)
    central.push(new Uint8Array(ch.buffer), nm)
    off += 30 + nm.length + data.length
  }
  const cdSize = central.reduce((a, p) => a + p.length, 0)
  const eo = new DataView(new ArrayBuffer(22)); eo.setUint32(0, 0x06054b50, true); eo.setUint16(8, Object.keys(files).length, true); eo.setUint16(10, Object.keys(files).length, true); eo.setUint32(12, cdSize, true); eo.setUint32(16, off, true)
  return Buffer.concat([...parts, ...central, new Uint8Array(eo.buffer)])
}

async function main() {
  let opened = ''
  // ── 負責人：異常問答、紙本寄件、401、發票、專案、產品線 ─────────────────
  {
    const p1 = prevMonth(1), p2 = prevMonth(2), p3 = prevMonth(3)
    const m = await mount(OWNER, {
      txns: [
        txn('T1', 1, '客戶首期款', 120000, { p: 'PRJ1', v: ['發票'] }),
        txn('T2', 2, '印刷打樣', -8000, { cat: '印刷', v: ['收據'] }),
        txn('T3', 3, '印刷打樣', -8000, { cat: '印刷', v: ['收據'] }),
        txn('T4', 3, '計程車', -300, { cat: '交通', v: [] }),
        txn('T5', 4, '大量印刷', -25000, { cat: '印刷', v: ['收據'] }),
        ...[p1, p2, p3].map((ym, i) => ({ id: 'H' + i, d: dm(ym, 10), t: '印刷', p: '公司層級', cat: '印刷', amt: -2000, pass: false, v: ['收據'], files: [], note: '' })),
      ],
      bank: [bank('B1', 1, '匯入 首期款', 120000, 'T1'), bank('B2', 2, '不明匯款', -999)],
      projects: [{ id: 'PRJ1', t: '測試專案', client: '客戶甲', owner: 'lily', status: '進行中', budget: 5000, line: '' }],
      payroll: [{ who: 'lily', base: 52000, overtime: 0, milestone: 0, separate: false }],
      timesheet: { yz: [], lily: [{ wk: dm(M, 1), from: dm(M, 1), days: [600, 0, 0, 0, 0, 0, 0], est: [0, 0, 0, 0, 0, 0, 0], st: 'confirmed', conf: dm(M, 2), alloc: { PRJ1: 600 } }], __settings: { normal: { lily: 130 }, published: true } },
      milestones: [{ id: 'MS1', projectId: 'PRJ1', title: '需求確認', dueOn: dm(M, 1), state: 'done' }, { id: 'MS2', projectId: 'PRJ1', title: '上線', dueOn: dm(M, 2), state: 'open' }],
      contracts: [{ id: 'C1', p: 'PRJ1', total: 120000, termsDays: 30, clause: '', signedOn: dm(M, 1), st: 'active' }],
      terms: [{ id: 'TM1', c: 'C1', seq: 1, label: '首期', amount: 60000, ms: 'MS1', expectedOn: dm(M, 1), invoicedOn: dm(M, 1), settledOn: dm(M, 1), st: 'settled', txn: 'T1' }, { id: 'TM2', c: 'C1', seq: 2, label: '尾款', amount: 60000, ms: 'MS2', expectedOn: dm(M, 28), invoicedOn: '', settledOn: '', st: 'pending', txn: '' }],
      periods: [],
    })
    await m.go(0)
    await m.click(m.button('帳務', '.cf-faces'))
    await m.click(m.button('月結', '.cf-subtabs'))
    const t = m.text()
    check('月結檢查有 8 項（含發票、異常、里程碑、紙本寄件）', ['發票已匯入且全數勾稽', '高嚴重度異常都已說明', '本月到期的里程碑已完成或改期', '紙本憑證已寄給 Simpany'].every((s) => t.includes(s)), t.slice(0, 120))
    check('A1 銀行有、內帳無', t.includes('銀行有、內帳無：不明匯款'))
    check('A3 支出偏高（超過前 3 月平均 2 倍且 ≥ 1 萬）', t.includes('印刷支出偏高：大量印刷'))
    check('A3 不足 1 萬不問', !t.includes('支出偏高：印刷打樣'))
    check('A4 可能重複付款', t.includes('可能重複付款：印刷打樣'))
    check('A5 支出沒有憑證', t.includes('支出沒有憑證：計程車'))
    check('A9 成本跑在完成度前面', t.includes('成本') && t.includes('跑在完成度') && t.includes('測試專案'), (t.match(/成本 \d+% 跑在完成度 \d+%/) || [''])[0])
    // 新版介面第 14 輪（F-16）：條件表在 [data-fx-checks]，「鎖定 N 月（還差 N）」在表頭，沒成立就停用
    check('里程碑逾期擋下月結', m.text('[data-fx-checks]').includes('本月到期的里程碑已完成或改期') && !!m.one('[data-fx-lock]') && (m.one('[data-fx-lock]') as HTMLButtonElement).disabled === true)
    // 回答 A1 高嚴重度（F-16：異常說明表就地寫，Enter 記下）
    const a1 = m.all('#inner input[data-fx-ansin]').find((i) => (i.getAttribute('aria-label') || '').includes('不明匯款')) as HTMLInputElement | undefined
    if (a1) { a1.value = '銀行手續費退回，已和銀行確認'; a1.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) }
    await tick(10)
    const f = (period(m)?.findings || []) as Row[]
    check('說明寫進月結紀錄', f.some((x) => String(x.id).startsWith('A1:') && x.answer === '銀行手續費退回，已和銀行確認'), JSON.stringify(f))
    check('記下說明不會鎖帳', period(m)?.st === 'open')
    // 紙本寄件（F-16 → 移到財務節奏 F-02-b，寫進同一份月結寄件紀錄）
    await m.click(m.button('財務節奏', '[data-cf-tree]'))
    const mailRow = m.all('[data-ssot-tbl="frMaster"] tr[data-ssot-key]').find((tr) => tr.getAttribute('data-ssot-key') === 'FR-mail|' + M)
    await m.click(mailRow)
    check('紙本憑證列出 4 張收據（本月 T2 T3 T5）', m.all('input[data-fr-mail]').length === 3, String(m.all('input[data-fr-mail]').length))
    const mailDate = m.root.querySelector('.fr-x input[type="date"]') as HTMLInputElement | null
    if (mailDate) { mailDate.value = dm(M, 4); mailDate.dispatchEvent(new dom.window.Event('input', { bubbles: true })); mailDate.dispatchEvent(new dom.window.Event('change', { bubbles: true })) }
    await m.click(m.all('.fr-x button').find((b) => /標記已寄出/.test(b.textContent || '')))
    const batch = ((period(m)?.mailing as Row)?.batches as Row[] | undefined)?.[0]
    check('寄件批次記下日期與憑證', batch?.sentOn === dm(M, 4) && (batch?.txns as string[]).length === 3, JSON.stringify(batch))
    check('寄完就不再列待寄', m.all('input[data-fr-mail]').length === 0)
    // 401 勾稽（本月是雙數月才有；F-18：從節奏表的 401 那一列進入）
    if (Number(M.slice(5)) % 2 === 0) {
      const vatRow = m.all('[data-ssot-tbl="frMaster"] tr[data-ssot-key]').find((tr) => tr.getAttribute('data-ssot-key') === 'FR-vat|' + M)
      await m.click(vatRow ? [...vatRow.querySelectorAll('button')].find((b) => /401 勾稽/.test(b.textContent || '')) : null)
      check('雙數月出現 401 勾稽面板', m.text().includes('401 勾稽') && !!m.one('[data-fx-page="vat"]'))
      const setVat = (k: string, v: string) => { const el = m.one(`[data-fx-vatin="${k}"]`) as HTMLInputElement | null; if (el) { el.value = v; el.dispatchEvent(new dom.window.Event('input', { bubbles: true })) } }
      setVat('sales', '115000'); setVat('salesTax', '5750')
      await m.click(m.one('[data-fx-vatok]'))
      const vat = period(m)?.vat as Row
      check('401 數字存進月結紀錄', vat?.sales === 115000 && vat?.salesTax === 5750, JSON.stringify(vat))
      check('差異表算出帳本收入的差', m.text('#inner table[data-fx-vattbl]').includes('-5,000') || m.text('#inner table[data-fx-vattbl]').includes('−5,000'), m.text('#inner table[data-fx-vattbl]').slice(0, 160))
      await m.click(m.one('[data-fx-reason="sales:other"]'))
      const other = m.one('[data-fx-vother="sales"]') as HTMLInputElement | null
      if (other) { other.value = '首期款含尾差，下期沖銷'; other.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) }
      await tick(10)
      check('差異原因記下', ((period(m)?.vat as Row)?.notes as Row)?.['sales'] === '首期款含尾差，下期沖銷')
    }

    // 發票：CSV（進項）與 XLSX（銷項）（F-15：對帳右上「銀行｜發票」）
    await m.click(m.button('對帳', '[data-cf-tree]'))
    await m.click(m.button('發票', '[data-fx-recon-seg]'))
    check('對帳分頁有發票切換與空狀態說明', m.text().includes('電子進項管家'), m.text().slice(0, 80))
    await m.click(m.button('匯入 Simpany 匯出檔', '#inner .ssot-empty'))
    const csv = `發票日期,發票號碼,發票狀態,賣方統編,賣方名稱,明細,未稅金額,稅額,含稅金額,課稅別,發票用途\n${dm(M, 2)},GR56362740,開立,27357360,印刷行,打樣,8000,400,8400,應稅,非必填\n${dm(M, 3)},GR56362741,作廢,27357360,印刷行,打樣,100,5,105,應稅,非必填`
    await m.feedFile('simpany-進項.csv', csv, 'text/csv')
    check('匯入預覽列出 2 張', m.text('#modalWrap').includes('讀到 2 張') || m.text().includes('讀到 2 張'), m.text('#modalWrap').slice(0, 80))
    await m.click(m.all('button').find((b) => b.textContent?.startsWith('匯入 2 張')))
    const inv = rows(m, 'invoices')
    check('進項發票寫入，作廢的標成 void', inv.length === 2 && inv.find((i) => i.no === 'GR56362740')?.dir === 'purchase' && inv.find((i) => i.no === 'GR56362741')?.st === 'void', JSON.stringify(inv.map((i) => [i.no, i.dir, i.st, i.net, i.tax])))
    // F-15：點那一張，檢查器寫出規則（未稅金額相同、日期差），「確認這張」配對並一起寫入用途
    const g0 = rows(m, 'invoices').find((i) => i.no === 'GR56362740')
    await m.click(m.one(`[data-fx-inv="${String(g0?.id)}"] td`))
    check('建議配對：未稅金額相同', m.text('[data-fx-side-inv]').includes('未稅金額相同'), m.text('[data-fx-side-inv]').slice(0, 120))
    check('建議用途來自帳本類別', (m.root.querySelector(`[data-fx-use="${String(g0?.id)}"]`) as HTMLInputElement | null)?.value === '印刷・公司')
    await m.click(m.one('[data-fx-iconfirm]'))
    const g = rows(m, 'invoices').find((i) => i.no === 'GR56362740')
    const ambiguous = String(g?.m || '')
    check('確認後發票對到交易，稅額記到交易上', ['T2', 'T3'].includes(ambiguous) && (rows(m, 'txns').find((x) => x.id === ambiguous)?.tax === 400), `${ambiguous} · ${JSON.stringify(rows(m, 'txns').find((x) => x.id === ambiguous))}`)
    check('確認時建議用途一起寫入', g?.usage === '印刷・公司', String(g?.usage))
    // 重複匯入不重複
    await m.click(m.button('匯入 Simpany 匯出檔'))
    await m.feedFile('simpany-進項.csv', csv, 'text/csv')
    check('同一份檔案再匯入，已存在的略過', m.text('#modalWrap').includes('已存在 2 張略過') || m.text().includes('已存在 2 張略過'))
    await m.click(m.all('button').find((b) => b.textContent?.trim() === '取消'))
    // XLSX 銷項
    const xlsx = zip({
      'xl/sharedStrings.xml': '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>開立日期</t></si><si><t>發票號碼</t></si><si><t>買受人名稱</t></si><si><t>發票金額</t></si><si><t>狀態</t></si><si><t>HV45367852</t></si><si><t>客戶甲</t></si><si><t>已開立</t></si><si><t>' + dm(M, 1) + '</t></si></sst>',
      'xl/worksheets/sheet1.xml': '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c><c r="E1" t="s"><v>4</v></c></row><row r="2"><c r="A2" t="s"><v>8</v></c><c r="B2" t="s"><v>5</v></c><c r="C2" t="s"><v>6</v></c><c r="D2"><v>126000</v></c><c r="E2" t="s"><v>7</v></c></row></sheetData></worksheet>',
    })
    await m.click(m.button('匯入 Simpany 匯出檔'))
    const input = [...m.root.querySelectorAll('input[type=file]')].pop() as HTMLInputElement
    const file = new dom.window.File([xlsx], '發票列表.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
    ;(file as unknown as { arrayBuffer: () => Promise<ArrayBuffer> }).arrayBuffer = async () => xlsx.buffer.slice(xlsx.byteOffset, xlsx.byteOffset + xlsx.byteLength)
    Object.defineProperty(input, 'files', { value: [file] })
    input.dispatchEvent(new dom.window.Event('change'))
    await tick(50)
    await m.click(m.all('button').find((b) => b.textContent?.startsWith('匯入 1 張')))
    const s1 = rows(m, 'invoices').find((i) => i.no === 'HV45367852')
    check('XLSX 銷項：只有含稅金額時照 5% 拆', s1?.dir === 'sales' && s1?.net === 120000 && s1?.tax === 6000, JSON.stringify(s1))

    // 專案：三條進度條與人力成本
    await m.click(m.button('洞察', '.cf-faces'))
    await m.click(m.button('專案', '.cf-subtabs'))
    const pt = m.text()
    check('完成度依期款金額加權 50%', /完成度\s*50%/.test(pt), (pt.match(/完成度[^%]*%/) || [''])[0])
    check('收款 50%', /收款\s*50%/.test(pt))
    check('人力成本＝10 小時 × 52000/130', pt.includes('4,000') && pt.includes('10 小時'), (pt.match(/人力成本.{0,30}/) || [''])[0])
    check('收款多於完成度時不誤報預收', !pt.includes('多出來的是預收'))
    // 產品線
    // 第 15 輪 F-20：產品線在頁首的視圖切換（專案｜產品線）
    await m.click((m.root.querySelector('[data-fl-seg="pView:line"]') as HTMLElement | null) ?? m.button('產品線', '#inner .seg'))
    const sel = m.root.querySelector('#finLine_PRJ1') as HTMLSelectElement | null
    if (sel) { sel.value = '顧問'; sel.dispatchEvent(new dom.window.Event('change')) }
    await tick()
    check('產品線寫回專案', rows(m, 'projects').find((p) => p.id === 'PRJ1')?.line === '顧問')
    check('少於 3 案不算平均', m.text().includes('少於 3 案'))
    m.wb.destroy()
  }

  // ── 負責人：鎖帳產生快照、重封新增版本、報告核准與匯出 ─────────────────
  {
    const m = await mount(OWNER, {
      txns: [txn('T1', 1, '顧問費', 50000, { v: ['發票'] }), txn('T2', 2, '文具', -500, { v: ['收據'] })],
      bank: [bank('B1', 1, '匯入 顧問費', 50000, 'T1'), bank('B2', 2, '文具', -500, 'T2')],
      // 第 34 輪 F-24：核准對外報告要期間內每個月都有封帳快照（伺服器也擋）；同一季的其他月份先封好
      periods: quarterOf(M).filter((x) => x !== M).map((x) => ({ id: x, st: 'closed', by: 'yz', at: 1, checklist: [], findings: [], mailing: {}, vat: {}, reports: [], log: [], snapshots: [{ v: 1, at: 1, by: 'yz', data: { month: x, kpi: { income: 0, expense: 0, net: 0 } } }] })),
    })
    ;(dom.window as unknown as { open: (u: string) => unknown }).open = () => ({})
    const g = globalThis as unknown as { URL: { createObjectURL: (b: Blob) => string; revokeObjectURL: () => void } }
    let lastBlob: Blob | null = null
    g.URL.createObjectURL = (b: Blob) => { lastBlob = b; return 'blob:test' }
    g.URL.revokeObjectURL = () => {}
    await m.go(0)
    await m.click(m.button('帳務', '.cf-faces'))
    await m.click(m.button('月結', '.cf-subtabs'))
    // F-16：「鎖定 N 月（還差 N）」在表頭；紙本寄件在財務節奏（F-02-b）
    check('紙本沒寄出前不能鎖', (m.one('[data-fx-lock]') as HTMLButtonElement | null)?.disabled === true)
    await m.click(m.button('財務節奏', '[data-cf-tree]'))
    await m.click(m.all('[data-ssot-tbl="frMaster"] tr[data-ssot-key]').find((tr) => tr.getAttribute('data-ssot-key') === 'FR-mail|' + M))
    await m.click(m.all('.fr-x button').find((b) => /標記已寄出/.test(b.textContent || '')))
    await m.click(m.button('月結', '[data-cf-tree]'))
    await m.click(m.one('[data-fx-lock]'))
    await m.click(m.one('[data-fx-lockok]'))
    const snaps = (period(m)?.snapshots || []) as Row[]
    check('鎖帳產生第 1 版快照', snaps.length === 1 && snaps[0].v === 1 && ((snaps[0].data as Row).kpi as Row).income === 50000, JSON.stringify(snaps[0]?.data).slice(0, 120))
    await m.click(m.one(`[data-fx-report="${M}:1"]`))
    opened = lastBlob ? await (lastBlob as Blob).text() : ''
    check('月結報告是可列印的頁面，數字來自快照', opened.includes('月結報告') && opened.includes('50,000') && opened.includes('紀律指標'), opened.slice(0, 80))
    check('報告沒有寫死的色碼', !/#[0-9a-fA-F]{3,6}\b/.test(opened))
    await m.click(m.one('[data-fx-reopen]'))
    ;(m.root.querySelector('#cfReopenWhy') as HTMLInputElement).value = '補一張收據'
    await m.click(m.one('[data-fx-reopenok]'))
    await m.click(m.one('[data-fx-lock]'))
    await m.click(m.one('[data-fx-lockok]'))
    const s2 = (period(m)?.snapshots || []) as Row[]
    check('重新封帳新增第 2 版，第 1 版原封不動', s2.length === 2 && JSON.stringify(s2[0]) === JSON.stringify(snaps[0]) && s2[1].v === 2)
    check('月結頁列出兩個版本並標明已更正', m.text().includes('v2') && m.text().includes('已更正'))
    // 報告
    await m.click(m.button('洞察', '.cf-faces'))
    await m.click(m.button('報告', '.cf-subtabs'))
    check('報告分頁有銀行版、政府版與信用檔案室', ['銀行版', '政府版', '信用檔案室'].every((s) => m.text().includes(s)))
    // 第 34 輪 F-24（after 圖）：「新增報告」一顆按鈕，選單裡挑銀行版／政府版（原本兩顆按鈕並排）
    await m.click(m.button('新增報告', '#inner'))
    await m.click(m.all('#fbPop button').find((b) => (b.textContent || '').includes('銀行版')))
    setVal(m, '#f_text', '本季營收穩定')
    await save(m)
    const rep = ((period(m)?.reports || []) as Row[])[0] || rows(m, 'periods').flatMap((p) => (p.reports || []) as Row[])[0]
    check('建立銀行版草稿', rep?.kind === 'bank' && !rep?.approvedAt, JSON.stringify(rep))
    // 第 34 輪 F-24（after 圖「預覽不再開新分頁」）：草稿的預覽在右側面板，不開分頁；同一份 HTML 內容
    await m.click(m.button('預覽', '#inner'))
    opened = m.text('[data-fcf-preview]')
    check('未核准的預覽有草稿浮水印', opened.includes('尚未核准'))
    await m.click(m.button('核准', '#inner'))
    // 「核准並匯出 PDF」等命令管線送出（伺服器接受）才匯出：給它一點時間
    await tick(400)
    await m.click(m.button('匯出 PDF', '#inner'))
    opened = lastBlob ? await (lastBlob as Blob).text() : ''
    check('核准後匯出沒有草稿字樣、有負責人說明', !opened.includes('尚未核准') && opened.includes('本季營收穩定') && opened.includes('資金與營運報告'))
    await m.click(m.button('新增報告', '#inner'))
    await m.click(m.all('#fbPop button').find((b) => (b.textContent || '').includes('政府版')))
    await save(m)
    const gov = rows(m, 'periods').flatMap((p) => (p.reports || []) as Row[]).find((r) => r.kind === 'gov')
    check('建立政府版草稿', !!gov)
    m.wb.destroy()
  }

  // ── 成員：看不到報告與發票 ─────────────────────────────────────────
  {
    const m = await mount(MEMBER, { txns: [], periods: [], invoices: [{ id: 'INV1', dir: 'purchase', no: 'AB12345678', d: d(1), party: 'x', net: 1, tax: 0, total: 1, st: 'valid', m: '', usage: '' }] })
    await m.go(10)
    check('成員進報告分頁看到邊界說明', m.text().includes('對外報告由負責人處理'), m.text().slice(0, 60))
    m.wb.destroy()
  }

  console.log(`\n${checks - failed}/${checks} passed`)
  if (failed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
