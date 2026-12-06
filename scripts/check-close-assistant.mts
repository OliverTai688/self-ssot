/**
 * 月結助理（RES-044 FIN-11）：盤點清洗、模型輸出驗證、規則版流程，以及工作台上「開始 → 上傳 → 回答 → 確認並完成」。
 *
 *   npx tsx scripts/check-close-assistant.mts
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


/* ---------- 月結助理（FIN-11） ---------- */
import { enforceCloseLists, LEDGER_CATEGORIES, mockReply, parseDay, sanitizeState, validateReply, type CloseState } from '../src/lib/finance/close-assistant'
import { readFileSync } from 'node:fs'

type Row = Record<string, unknown>

async function main() {
  // ── 純函式 ──────────────────────────────────────────
  const base: CloseState = sanitizeState({
    month: M, today: d(5), locked: false,
    checks: [{ l: '所有交易附原始憑證', n: 1, of: 1, ok: true }],
    findings: [{ id: 'A1:B2', rule: 'A1', sev: 'high', title: '銀行有、內帳無：不明匯款', amount: -999, answer: '' }, { id: 'A10:收入', rule: 'A10', sev: 'low', title: '收入差很多', amount: 1, answer: '' }],
    paper: [{ id: 'T2', d: d(2), t: '印刷', amt: -800 }],
    uploads: { bank: 2, purchase: 0, sales: 0, monthEnded: false },
    bankSuggest: [{ bankId: 'B1', txnId: 'T1', label: 'x', amount: 1 }], invoiceSuggest: [], usage: [], vat: null, lateMilestones: [],
  })!
  check('盤點清洗：月份、異常、紙本都在', base.month === M && base.findings.length === 2 && base.paper.length === 1)
  check('盤點清洗：壞資料回 null', sanitizeState({ month: 'x' }) === null)
  const v = validateReply({ say: 'hi', questions: [{ id: 'q', text: '問', kind: 'text', findingId: 'NOPE' }], uploads: [], actions: [{ type: 'answer', findingId: 'A1:B2', text: '手續費' }, { type: 'answer', findingId: 'FAKE', text: 'x' }, { type: 'accept_bank', bankId: 'B1', txnId: 'T9' }, { type: 'accept_bank', bankId: 'B1', txnId: 'T1' }, { type: 'mail', txnIds: ['T2', 'T999'], sentOn: 'bad' }, { type: 'vat', sales: 1 }], done: true }, base)
  check('模型編的 id 一律丟掉', v.actions.length === 3 && !JSON.stringify(v.actions).includes('FAKE') && !JSON.stringify(v.actions).includes('T999') && !JSON.stringify(v.actions).includes('T9"'), JSON.stringify(v.actions))
  check('沒有 401 月份就不收 vat', !v.actions.some((a) => a.type === 'vat'))
  check('日期壞掉時寄件日用今天', (v.actions.find((a) => a.type === 'mail') as { sentOn: string }).sentOn === d(5))
  check('問題裡不存在的異常 id 拿掉', !('findingId' in v.questions[0]))
  check('沒有 lock 就不能 done', v.done === false)
  check('日期解析：12/3、今天', parseDay('12/3 寄了', '2026-12-05') === '2026-12-03' && parseDay('今天寄出', '2026-12-05') === '2026-12-05')
  const r1 = mockReply(base, { text: '' })
  check('規則版：先問高嚴重度的異常，一次一題', r1.questions.length === 1 && r1.questions[0].findingId === 'A1:B2', JSON.stringify(r1.questions))
  check('規則版：建議配對直接放進清單', r1.actions.some((a) => a.type === 'accept_bank'))
  check('規則版：缺發票匯出檔就請上傳', r1.uploads.some((u) => u.kind === 'invoice'))
  const r2 = mockReply(base, { text: '銀行手續費退回', findingId: 'A1:B2', kind: 'text' })
  check('規則版：回答變成說明動作，接著問紙本', r2.actions.some((a) => a.type === 'answer' && a.text === '銀行手續費退回') && r2.questions[0]?.kind === 'mail')

  // 第 31 輪：補入帳的類別只能是帳本清單裡的（第 14 輪交辦，伺服器端）
  const runtimeCats = readFileSync('src/components/yuanzhan/v5/runtime.js', 'utf8').match(/const CATS = (\[[^\]]*\]);/)?.[1]
  check('R31 · 補入帳類別清單與工作台 CATS 同一份', !!runtimeCats && JSON.stringify(JSON.parse(runtimeCats.replace(/'/g, '"'))) === JSON.stringify(LEDGER_CATEGORIES), String(runtimeCats))
  const withBank: CloseState = { ...base, bankOnly: [{ bankId: 'B2', d: d(2), t: '不明匯款', amt: -999 }] }
  const vCat = validateReply({ say: '', questions: [], uploads: [], actions: [{ type: 'adopt_bank', bankId: 'B2', category: '銀行手續費', title: 'x' }, { type: 'adopt_bank', bankId: 'B2', category: '<b>任意</b>', title: 'x' }] }, withBank)
  check('R31 · 模型給清單外的類別：補入帳動作直接拒絕', !vCat.actions.some((a) => a.type === 'adopt_bank'), JSON.stringify(vCat.actions))
  const vOk = validateReply({ say: '', questions: [], uploads: [], actions: [{ type: 'adopt_bank', bankId: 'B2', category: '金流', title: '手續費' }] }, withBank)
  check('R31 · 清單內的類別照收', vOk.actions.length === 1 && (vOk.actions[0] as { category: string }).category === '金流', JSON.stringify(vOk.actions))
  const r3 = mockReply(withBank, { text: '銀行手續費退回', findingId: 'A1:B2', kind: 'text' })
  const adopt3 = r3.actions.find((a) => a.type === 'adopt_bank') as { category: string } | undefined
  check('R31 · 規則版補入帳的類別也在清單內（手續費→金流）', adopt3?.category === '金流', JSON.stringify(r3.actions))
  const forged = enforceCloseLists({ say: '', questions: [], uploads: [], done: false, actions: [{ type: 'adopt_bank', bankId: 'B2', category: '退款', title: 'x' }, { type: 'lock' }] })
  check('R31 · 伺服器最後一道：清單外的補入帳拿掉，其他動作不動', forged.actions.length === 1 && forged.actions[0].type === 'lock', JSON.stringify(forged.actions))

  // ── 工作台：開始、上傳、回答、確認並完成 ────────────────
  const m = await mount(OWNER, {
    txns: [txn('T1', 1, '顧問費', 50000, { v: ['合約'] }), txn('T2', 2, '印刷', -800, { cat: '印刷', v: ['收據'] })],
    bank: [bank('B1', 1, '匯入 顧問費', 50000, 'T1'), bank('B2', 2, '不明匯款', -999)],
    periods: [],
  })
  const calls: Row[] = []
  ;(globalThis as unknown as { fetch: unknown }).fetch = async (url: string, init?: { method?: string; body?: string }) => {
    if (String(url).includes('/api/company/operating/ai/close')) {
      const body = JSON.parse(init?.body || '{}')
      calls.push(body)
      const state = sanitizeState(body.state)!
      return { ok: true, status: 200, json: async () => ({ reply: mockReply(state, body), mock: true, sessionId: 's' }) }
    }
    return { ok: true, status: 200, json: async () => ({ version: 0, applied: [], rejected: [] }) }
  }
  await m.go(0)
  await m.click(m.button('帳務', '.cf-faces'))
  await m.click(m.button('月結', '.cf-subtabs'))
  check('月結頁最上方有月結助理', m.text().includes('月結助理') && !!m.button('讓 AI 帶我結'))
  await m.click(m.button('讓 AI 帶我結'))
  await tick(20)
  check('開始後送出盤點，盤點裡有異常與紙本', calls.length === 1 && Boolean((calls[0].state as Row).findings) && ((calls[0].state as Row).paper as unknown[]).length === 1)
  check('助理問第一題：不明匯款', m.text().includes('不明匯款') && m.text().includes('這是什麼'), m.text().slice(0, 200))
  // 上傳一份 Simpany 進項匯出檔
  // 第 14 輪 F-17：上傳區是右側月結助理分頁裡的一塊（必要／選填），點整塊選檔
  await m.click(m.root.querySelector('[data-fx-up]') as HTMLElement | null)
  const csv = `發票日期,發票號碼,發票狀態,賣方統編,賣方名稱,明細,未稅金額,稅額,含稅金額,課稅別,發票用途\n${d(2)},GR56362740,開立,27357360,印刷行,打樣,800,40,840,應稅,非必填`
  await m.feedFile('進項.csv', csv, 'text/csv')
  await tick(40)
  check('上傳的匯出檔直接匯入，不用再按一次', (m.db().invoices as Row[]).length === 1, JSON.stringify(m.db().invoices))
  check('上傳之後助理再看一次盤點', calls.length === 2 && String(calls[1].uploaded).includes('進項發票 1 張'))
  // 回答
  // 第 14 輪：月結頁本身也有異常說明表（同一個異常的輸入框），助理的題卡在右側月結助理分頁
  const q = m.all('[data-fx-side-close] input').find((i) => (i.getAttribute('aria-label') || '').includes('不明匯款')) as HTMLInputElement
  q.value = '銀行手續費退回'
  await m.click(q.parentElement?.querySelector('button.pri'))
  await tick(20)
  check('回答後接著問紙本', m.text().includes('紙本收據要寄給 Simpany'))
  await m.click(m.button('今天寄出'))
  await tick(20)
  const planText = m.text()
  check('清單列出說明、補入帳、寄件、發票勾稽、用途', ['說明「銀行有、內帳無：不明匯款」', '補入帳：不明匯款', '紙本憑證標記為', '發票勾稽', '發票用途'].every((s) => planText.includes(s)), planText.slice(0, 400))
  check('清單上已經有的事不會再問一次', !m.text().includes('不明匯款（-999）——這是什麼'))
  check('還沒按確認之前沒有寫入月結', !(m.db().periods as Row[]).some((p) => (p.findings as unknown[] || []).length))
  await m.click(m.button('確認並完成'))
  await tick(30)
  const p = (m.db().periods as Row[]).find((x) => x.id === M) as Row
  check('確認後寫入說明與寄件', ((p?.findings || []) as Row[]).some((f) => f.answer === '銀行手續費退回') && ((p?.mailing as Row)?.batches as unknown[])?.length === 1, JSON.stringify(p).slice(0, 200))
  const inv = (m.db().invoices as Row[])[0]
  check('確認後發票對到交易，用途填好', inv.m === 'T2' && String(inv.usage).includes('印刷'), JSON.stringify(inv))
  // 銀行 B2（不明匯款）帳本沒有：說明之後依銀行明細補入帳、勾稽，於是可以一起鎖帳
  const adopted = (m.db().txns as Row[]).find((t) => t.amt === -999)
  check('R31 · 補入帳寫進帳本的類別在清單內', !!adopted && (LEDGER_CATEGORIES as readonly string[]).includes(String(adopted.cat)), String(adopted?.cat))
  check('銀行有、帳本沒有的明細依說明補入帳', !!adopted && (adopted.v as string[]).includes('銀行對帳單') && (m.db().bank as Row[]).find((b) => b.id === 'B2')?.m === adopted.id, JSON.stringify(adopted))
  check('補入帳後檢查都過，一次確認就鎖帳並存快照', p.st === 'closed' && ((p.snapshots || []) as unknown[]).length === 1, String(p.st))
  m.wb.destroy()

  // ── 什麼都齊了：一次確認就鎖帳 ───────────────────────────
  const m2 = await mount(OWNER, {
    txns: [txn('T1', 1, '顧問費', 50000, { v: ['合約'] }), txn('T2', 2, '文具', -500, { v: ['收據'] })],
    bank: [bank('B1', 1, '匯入 顧問費', 50000, 'T1'), bank('B2', 2, '文具', -500)],
    periods: [],
  })
  ;(globalThis as unknown as { fetch: unknown }).fetch = async (url: string, init?: { body?: string }) => {
    if (String(url).includes('/ai/close')) { const body = JSON.parse(init?.body || '{}'); return { ok: true, status: 200, json: async () => ({ reply: mockReply(sanitizeState(body.state)!, body), mock: true }) } }
    return { ok: true, status: 200, json: async () => ({ version: 0, applied: [], rejected: [] }) }
  }
  await m2.go(0)
  await m2.click(m2.button('帳務', '.cf-faces'))
  await m2.click(m2.button('月結', '.cf-subtabs'))
  await m2.click(m2.button('讓 AI 帶我結'))
  await tick(20)
  await m2.click(m2.button('今天寄出'))
  await tick(20)
  check('都齊了：清單最後一項是鎖帳', m2.text().includes('鎖定') && m2.text().includes('存一份月結報告'), m2.text().slice(0, 300))
  await m2.click(m2.button('確認並完成'))
  await tick(30)
  const p2 = (m2.db().periods as Row[]).find((x) => x.id === M) as Row
  check('一次確認：勾稽、寄件、鎖帳、快照都完成', p2?.st === 'closed' && ((p2.snapshots || []) as unknown[]).length === 1 && (m2.db().bank as Row[]).every((b) => b.m), JSON.stringify(p2).slice(0, 160))
  m2.wb.destroy()

  // ── 成員看不到 ─────────────────────────────────────────
  const m3 = await mount(MEMBER, { txns: [], periods: [] })
  await m3.go(5)
  check('成員的月結頁沒有月結助理', !m3.text().includes('讓 AI 帶我結'))
  m3.wb.destroy()

  console.log(`\n${checks - failed}/${checks} passed`)
  if (failed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
