/**
 * 第 26 輪補缺 26d（Owner #81）：收據照不送 AI，改在瀏覽器本機辨識金額與日期，只當預填。
 *
 *   npx tsx scripts/check-receipt-ocr.mts
 *   npx tsx scripts/check-receipt-ocr.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 *   A. 預填解析：各種收據文字（電子發票、民國年、全形、千分位、NT$／NTD／新台幣、找零與稅額干擾）→ 金額日期；辨識不到退回 null
 *   B. 畫面（jsdom，真的點）：照片才有「辨識金額日期」；瀏覽器跑不動／載入失敗／辨識不到 → 一行「請手填」、欄位不動；
 *      第一次先顯示大小、可以取消；辨識到的只填進欄位（草稿），按「確認，下一張」才存；已經填的金額不覆蓋
 *   C. 靜態：辨識相關檔案沒有 AI 呼叫、AI 帳本、對外辨識服務；worker、核心與模型權重走自家網域（權重鎖版本＋SHA-256）；建置會複製；只在按下時動態載入
 *   D. 收據照片的可見性（26e NB1）：只有上傳者本人與負責人；store 過濾與下載授權同一條（DB 實測在 ops:roundtrip）
 *
 * 辨識引擎本身在 jsdom 裡跑不動：用 node 的 module.register 把 `tesseract.js` 換成假的 createWorker（只在這支檢查裡），
 * 正式程式碼沒有任何測試掛勾。
 */
import { readFileSync, realpathSync } from 'node:fs'
import { register } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'

import type { YuanzhanSeat } from '../src/lib/auth/yuanzhan-actor'
import { parseReceiptText } from '../src/lib/finance/receipt-ocr/parse'
import { operatingToday } from '../src/lib/ui-data/yuanzhan/v5-state'

const args = process.argv.slice(2)
const at = args.indexOf('--runtime')
const runtimePath = at >= 0 ? pathToFileURL(path.resolve(args[at + 1])).href : '../src/components/yuanzhan/v5/runtime.js'

let pass = 0
let fail = 0
function check(label: string, ok: unknown, detail?: unknown) {
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === undefined ? '' : '   → ' + JSON.stringify(detail).slice(0, 300)}`)
}
const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))
const flat = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()
/** 等到條件成立（動態載入辨識模組第一次要轉譯，時間不固定），最多 3 秒。 */
async function until(fn: () => unknown, ms = 3000) {
  for (let t = 0; t < ms && !fn(); t += 20) await tick(20)
}

/* ---------- A. 預填解析 ---------- */
const SAMPLES: Array<[string, string, number | null, string | null]> = [
  ['電子發票（西元時間戳、發票期別不當日期、隨機碼不當金額）', '全家便利商店\n電子發票證明聯\n115年11-12月\nAB-12345678\n2026-12-05 14:23:01\n隨機碼 1234 總計 1,280\n賣方 12345678', 1280, '2026-12-05'],
  ['民國年斜線、合計 NT$、現金與找零不當金額', '統一超商\n日期：115/12/05\n品名 數量 金額\n咖啡 2 120\n合計：NT$ 240\n現金 500\n找零 260', 240, '2026-12-05'],
  ['新台幣、千分位、中華民國年月日', '收據\n茲收到 新台幣 叁仟伍佰元整\nNT$3,500\n中華民國115年12月3日', 3500, '2026-12-03'],
  ['全形數字與全形逗號、全形斜線', 'ＡＢＣ餐廳\n日期 ２０２６／１２／０１\n總計 ＄１，２３４', 1234, '2026-12-01'],
  ['英文收據：點分隔日期、NTD、電話不當金額', 'Taxi Receipt\nDate: 2026.11.30\nTotal NTD 455\nTel 02-2345-6789', 455, '2026-11-30'],
  ['西元年月日、小計與營業稅不當總額', '文具店\n2026年12月2日\n小計 300\n營業稅 15\n應付金額 315 元', 315, '2026-12-02'],
  ['民國年點分隔、只有一個帶幣別的數字', '停車費\n民國115.12.4\n$ 60', 60, '2026-12-04'],
  ['小數點金額四捨五入成整數元', '咖啡館\n2026/12/06\nTotal $ 85.50', 86, '2026-12-06'],
  ['OCR 把千分位讀成「, 」', '餐費\n日期 2026-12-07\n合計 2, 450 元', 2450, '2026-12-07'],
  ['統編、電話、卡號旁的數字不當金額', '統一編號 24536806\n電話 (02)2771-1234\n卡號 4311-****-1234\n交易日期 2026/12/01\n實付金額 NT$ 1,099', 1099, '2026-12-01'],
  ['繁中辨識在漢字之間插空格（「總 計」）；同一行的隨機碼不當金額（Chrome 實測的原文）', '全 家 便利 商 店\n電子 發 栗 證 明 聯\n115 年 11-12 月\nAB-12345678\n2026-12-05 14:23:01\n隨機 碼 8391 總 計 1,280\n賣方 16740494 買 方 24536806\n禮券 xi 1155\n', 1280, '2026-12-05'],
  ['只有一行：隨機碼與總計同一行，取緊貼「總計」的那個', '2026-12-05\n隨機碼 8391 總計 1,280', 1280, '2026-12-05'],
  ['小計與服務費不當總額（實測原文）', '日 期 2026/12/01 桌 號 7\n小 計 1,120\n服務 費 10% 112\n\n總 計 1,232\n', 1232, '2026-12-01'],
  ['不存在的日期退回 null（2026/02/30）', '總計 500\n2026/02/30', 500, null],
  ['辨識不到：都退回 null', '無法辨識的模糊照片\n~~~ ### ...', null, null],
  ['空字串：都退回 null', '', null, null],
]
for (const [label, text, amount, date] of SAMPLES) {
  const r = parseReceiptText(text)
  check(`A 預填解析 · ${label}`, r.amount === amount && r.date === date, { amount: r.amount, date: r.date, want: { amount, date } })
}

/* ---------- B. 畫面（jsdom） ---------- */
// 只在這支檢查裡：把 tesseract.js 換成可控的假引擎（真的辨識在瀏覽器實測）
register(
  'data:text/javascript,' +
    encodeURIComponent(
      `export async function resolve(s, c, next) { if (s === 'tesseract.js') return { url: 'data:text/javascript,' + encodeURIComponent('export const createWorker = (...a) => globalThis.__roCreateWorker(...a)'), shortCircuit: true }; return next(s, c) }`,
    ),
)
type FakeWorker = { recognize: (b: Blob, o?: unknown) => Promise<{ data: { text: string } }>; terminate: () => Promise<void> }
const g = globalThis as unknown as Record<string, unknown>
const engine = { calls: [] as unknown[][], text: '', fail: '', recognized: 0, opts: [] as unknown[], onLoading: null as null | ((log: (m: { status: string; progress: number }) => void) => Promise<void>) }
g.__roCreateWorker = async (...a: unknown[]): Promise<FakeWorker> => {
  engine.calls.push(a)
  const opts = (a[2] || {}) as { logger?: (m: { status: string; progress: number }) => void }
  opts.logger?.({ status: 'loading language traineddata', progress: 0.5 })
  await tick(5)
  if (engine.onLoading && opts.logger) await engine.onLoading(opts.logger)
  if (engine.fail) throw new Error(engine.fail)
  return {
    recognize: async (_b: Blob, o?: unknown) => {
      engine.recognized++
      engine.opts.push(o)
      opts.logger?.({ status: 'recognizing text', progress: 0.3 })
      await tick(5)
      return { data: { text: engine.text } }
    },
    terminate: async () => {},
  }
}

let dom!: JSDOM
const requests: Array<{ url: string; method: string; body: string }> = []
const errors: string[] = []
const baseError = console.error
console.error = (...a: unknown[]) => { errors.push(a.map(String).join(' ')) }
process.on('unhandledRejection', (e) => { errors.push('unhandled: ' + String((e as Error)?.stack || e)) })
function installGlobals(next: JSDOM) {
  dom = next
  g.window = next.window
  g.document = next.window.document
  try {
    Object.defineProperty(g, 'navigator', { value: next.window.navigator, configurable: true })
  } catch {
    /* 唯讀 getter */
  }
  const win = next.window as unknown as Record<string, unknown>
  for (const key of ['Node', 'Element', 'HTMLElement', 'CustomEvent', 'Event', 'MutationObserver', 'AbortController', 'AbortSignal', 'CSS', 'DOMParser', 'XMLSerializer', 'File', 'FileReader', 'KeyboardEvent', 'StorageEvent']) {
    if (win[key]) g[key] = win[key]
  }
  const css = g.CSS as { escape?: (v: string) => string } | undefined
  if (!css || !css.escape) g.CSS = { escape: (v: string) => String(v).replace(/[^a-zA-Z0-9_-]/g, (c) => '\\' + c) }
  g.getComputedStyle = next.window.getComputedStyle
  g.requestAnimationFrame = (fn: () => void) => setTimeout(fn, 0)
  g.cancelAnimationFrame = (id: number) => clearTimeout(id)
  g.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
  g.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} }
  g.localStorage = next.window.localStorage
  g.location = next.window.location
  ;(next.window.Element.prototype as unknown as Record<string, unknown>).scrollIntoView = function () {}
  win.matchMedia = (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })
  g.fetch = (url: string, init?: { method?: string; body?: unknown }) => {
    const u = String(url)
    const method = init?.method || 'GET'
    requests.push({ url: u, method, body: typeof init?.body === 'string' ? init.body : init?.body ? '[binary]' : '' })
    const json = (v: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(v), blob: () => Promise.resolve(new Blob(['x'])) })
    if (u.startsWith('/api/company/operating/uploads?key=')) return json({ downloadUrl: 'https://r2.test/signed/receipt.jpg' })
    if (u === 'https://r2.test/signed/receipt.jpg') return Promise.resolve({ ok: true, status: 200, blob: () => Promise.resolve(new Blob(['jpeg-bytes'], { type: 'image/jpeg' })) })
    return json({ version: 0, applied: [], rejected: [] })
  }
}

const MEMBER: YuanzhanSeat = { email: 'lilyzuo405@gmail.com', actor: 'lily', role: 'member', canSwitchActor: false }
const TODAY = operatingToday()
const RECEIPT = '全家便利商店\n電子發票證明聯\n2026-12-05 14:23:01\n總計 1,280\n賣方 12345678'

async function mount(intake: Record<string, unknown>[]) {
  installGlobals(new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/company/operating' }))
  const { createV5State } = await import('../src/lib/ui-data/yuanzhan/v5-state')
  const mod = await import(runtimePath)
  const mountV5 = mod.mountV5 as (root: unknown, state: unknown) => { destroy(): void; navigate(wb: string, tab?: number): void; snapshot(): Record<string, Array<Record<string, unknown>>> }
  const base = { dayLogs: [], todayIssues: [], lineComments: [], journalComments: [], journalPeer: {}, txns: [], bank: [], periods: [], reimb: [], intake }
  const state = createV5State('empty', MEMBER, null, 'database', base)
  const root = dom.window.document.createElement('div')
  root.className = 'v5-root'
  dom.window.document.body.appendChild(root)
  const wb = mountV5(root, JSON.parse(JSON.stringify(state)))
  await tick()
  wb.navigate('money', 0)
  await tick(20)
  ;([...root.querySelectorAll('.cf-faces button')].find((b) => flat(b).startsWith('收單')) as HTMLElement | undefined)?.click()
  await tick(20)
  ;([...root.querySelectorAll('.cf-subtabs button')].find((b) => flat(b) === '收件匣') as HTMLElement | undefined)?.click()
  await tick(20)
  const one = (sel: string) => root.querySelector(sel) as HTMLElement | null
  return {
    root,
    wb,
    one,
    intake: () => (wb.snapshot().intake || []) as Array<Record<string, unknown>>,
    val: (sel: string) => (one(sel) as HTMLInputElement | null)?.value ?? null,
    click: async (el: Element | null | undefined, ms = 40) => {
      ;(el as HTMLElement | null)?.click()
      await tick(ms)
    },
    note: () => flat(one('[data-ro-note]')),
    button: (label: string, scope = '') => ([...root.querySelectorAll(`${scope} button`)] as HTMLElement[]).find((b) => flat(b).includes(label)) || null,
  }
}
const IMG = (id: string, extra: Record<string, unknown> = {}) => ({ id, who: 'lily', t: 'IMG_' + id, amt: null, d: TODAY, p: '公司層級', st: 'draft', file: { name: id + '.jpg', type: 'image/jpeg', bytes: 2048, objectKey: 'operating/2026-12/' + id + '.jpg' }, reimb: '', txn: '', ...extra })

{
  // B1：照片才有按鈕；PDF 沒有
  const m = await mount([IMG('R1'), { ...IMG('R2'), file: { name: 'invoice.pdf', type: 'application/pdf', bytes: 2048, objectKey: 'operating/2026-12/invoice.pdf' } }])
  check('B 收件匣逐張卡片：照片那一張有「辨識金額日期」', m.one('[data-fc-card="R1"]') && m.one('[data-ro-btn="R1"]') && /辨識金額日期/.test(flat(m.one('[data-ro-btn="R1"]'))), flat(m.one('.fc-card')).slice(0, 120))
  check('B 按鈕用 lucide 圖示（svg），不是 AI 的紫色星號', !!m.one('[data-ro-btn="R1"] svg') && !m.one('[data-ro] .fc-ai-tag'))
  await m.click(m.button('晚點再說', '.fc-card'))
  check('B PDF 那一張沒有辨識鈕', m.one('[data-fc-card="R2"]') && !m.one('[data-ro-btn]'), flat(m.one('.fc-card')).slice(0, 80))
  await m.click(m.button('晚點再說', '.fc-card'))
  check('B 再按晚點再說回到照片那一張', !!m.one('[data-fc-card="R1"]'))

  // B2：瀏覽器跑不動（沒有 Web Worker）
  delete g.Worker
  await m.click(m.one('[data-ro-btn="R1"]'))
  await until(() => m.note())
  check('B 瀏覽器跑不動：一行「請手填金額與日期」、欄位不動、沒有呼叫引擎', /跑不動本機辨識，請手填金額與日期/.test(m.note()) && m.val('#fcAmt-R1') === '' && engine.calls.length === 0, m.note())

  // B3：第一次先顯示大小、可以取消
  g.Worker = class {}
  await m.click(m.one('[data-ro-btn="R1"]'))
  await until(() => m.one('[data-ro-ask]'))
  check('B 第一次：先顯示下載大小（約 9 MB），說明照片不送出', !!m.one('[data-ro-ask="R1"]') && /約 9 MB/.test(flat(m.one('[data-ro-ask]'))) && /照片不會送到任何服務/.test(flat(m.one('[data-ro-ask]'))), flat(m.one('[data-ro-ask]')))
  await m.click(m.one('[data-ro-cancel]'))
  check('B 取消：對話收掉、沒有下載、沒有呼叫引擎', !m.one('[data-ro-ask]') && engine.calls.length === 0 && !requests.some((r) => r.url.includes('r2.test')))

  // B4：載入失敗
  engine.fail = '模擬核心載入失敗'
  await m.click(m.one('[data-ro-btn="R1"]'))
  await until(() => m.one('[data-ro-go]'))
  await m.click(m.one('[data-ro-go]'))
  await until(() => m.note())
  check('B 載入失敗：一行「辨識失敗，請手填金額與日期」、欄位不動', /辨識失敗，請手填金額與日期/.test(m.note()) && m.val('#fcAmt-R1') === '' && !m.one('[data-ro-run], [data-ro-ask]'), m.note())
  check('B 載入失敗後沒有記成「已下載」（下次還會問大小）', g.localStorage && (g.localStorage as Storage).getItem('receipt-ocr-ready-7.0.0') === null)

  // B5：辨識成功 → 只預填
  engine.fail = ''
  engine.text = RECEIPT
  const before = requests.length
  await m.click(m.one('[data-ro-btn="R1"]'))
  await until(() => m.one('[data-ro-go]'))
  await m.click(m.one('[data-ro-go]'))
  await until(() => m.note())
  const call = engine.calls[engine.calls.length - 1] || []
  const opts = (call[2] || {}) as Record<string, unknown>
  check('B 引擎：繁中＋英文、LSTM', JSON.stringify(call[0]) === JSON.stringify(['chi_tra', 'eng']) && call[1] === 1, call.slice(0, 2))
  // assert-change: 26e NB2（Owner #81 不用第三方）——模型權重改由自家網域提供，langPath 從「不設（jsDelivr）」改成必須是 /vendor/tesseract-data/<鎖定版本>
  check('B worker、辨識核心與模型權重都從自家網域（/vendor/…），不用 blob', opts.workerPath === 'http://localhost/vendor/tesseract/7.0.0/worker.min.js' && opts.corePath === 'http://localhost/vendor/tesseract-core/7.0.0/' && opts.workerBlobURL === false && opts.langPath === 'http://localhost/vendor/tesseract-data/1.0.0', opts)
  check('B 辨識時自動轉正（rotateAuto），歪掉的照片也讀得到', JSON.stringify(engine.opts[engine.opts.length - 1]) === JSON.stringify({ rotateAuto: true }), engine.opts)
  check('B 辨識到的金額、日期填進欄位', m.val('#fcAmt-R1') === '1280' && m.val('#fcDate-R1') === '2026-12-05', { amt: m.val('#fcAmt-R1'), d: m.val('#fcDate-R1') })
  check('B 一行提示：本機辨識、請核對後再確認', /本機辨識：金額 1,280、日期 2026-12-05（已填入，請核對後再確認）/.test(m.note()), m.note())
  check('B 只是預填：還沒存（收件那一筆金額仍是空的）', m.intake().find((x) => x.id === 'R1')?.amt == null, m.intake().find((x) => x.id === 'R1'))
  const sent = requests.slice(before)
  check('B 照片只從本人的短效網址拿回瀏覽器，沒有送到任何地方（只有 GET 本人的 uploads?key＝與短效網址，沒有 POST）', sent.length > 0 && sent.every((r) => r.method === 'GET' && (r.url === '/api/company/operating/uploads?key=operating%2F2026-12%2FR1.jpg' || r.url === 'https://r2.test/signed/receipt.jpg')) && sent.filter((r) => r.url === 'https://r2.test/signed/receipt.jpg').length === 1, sent)
  check('B 記住模型已下載（下次不再問大小）', (g.localStorage as Storage).getItem('receipt-ocr-ready-7.0.0') === '1')

  // B6：本人確認才存
  await m.click(m.button('確認，下一張', '.fc-card'), 80)
  const saved = m.intake().find((x) => x.id === 'R1')
  check('B 本人按「確認，下一張」才存：金額 1280、日期 2026-12-05', saved && Number(saved.amt) === 1280 && saved.d === '2026-12-05' && saved.st !== 'draft', saved)
  check('B 沒有寫任何 AI 讀取標記（ai 欄位）', saved && !saved.ai, saved)
  m.wb.destroy()
}

{
  // B7：已經填的金額不覆蓋；已下載就不再問；辨識不到 → 請手填
  const m = await mount([IMG('R3', { amt: 500 }), IMG('R4')])
  // 同一個瀏覽器：上面那次已經下載過（tesseract.js 的權重在 IndexedDB，這裡用旗標代表）
  ;(g.localStorage as Storage).setItem('receipt-ocr-ready-7.0.0', '1')
  engine.text = RECEIPT
  const n0 = engine.calls.length
  await m.click(m.one('[data-ro-btn="R3"]'))
  await until(() => m.note())
  check('B 已下載過：不再問大小，直接辨識', !m.one('[data-ro-ask]') && engine.recognized >= 2)
  check('B 已經填了金額：不覆蓋，提示辨識到多少', m.val('#fcAmt-R3') === '500' && /也辨識到 金額 1,280，和你填的不同，沒有覆蓋/.test(m.note()), { amt: m.val('#fcAmt-R3'), note: m.note() })
  check('B 引擎只建一次（同一頁再辨識沿用）', engine.calls.length - n0 <= 1, engine.calls.length - n0)
  await m.click(m.button('晚點再說', '.fc-card'))
  engine.text = '~~~ ### 模糊'
  await m.click(m.one('[data-ro-btn="R4"]'))
  await until(() => m.note())
  check('B 辨識不到：一行「照片裡找不到金額與日期，請手填金額與日期」、欄位不動', /照片裡找不到金額與日期，請手填金額與日期/.test(m.note()) && m.val('#fcAmt-R4') === '', m.note())
  m.wb.destroy()
}

{
  // B8（26e NB4）：辨識列緊接在日期之後（金額、日期旁邊），在「是什麼／歸屬」之前
  // B9（26e NB3）：第一次下載的進度只就地更新進度列：不重畫、縮圖的 uploads?key 不會跟著進度一直重抓
  ;(await import('../src/lib/finance/receipt-ocr/ocr-client')).stopOcr()
  ;(g.localStorage as Storage).removeItem('receipt-ocr-ready-7.0.0')
  const m = await mount([IMG('R5')])
  const at = (sel: string) => m.one(sel)
  const follows = (a: Element | null, b: Element | null) => !!a && !!b && !!(a.compareDocumentPosition(b) & 4 /* FOLLOWING */)
  const dateField = at('#fcDate-R5')?.closest('.fc-f') ?? null
  const titleField = at('#fcTitle-R5')?.closest('.fc-f') ?? null
  const row = at('[data-ro="R5"]')
  check('B 辨識列在日期之後、「是什麼」之前（不再排在歸屬晶片後面）', follows(dateField, row) && follows(row, titleField) && row?.parentElement?.matches('.fc-fields'), { date: !!dateField, row: !!row, title: !!titleField })
  engine.text = RECEIPT
  const seen: Array<{ same: boolean; label: string; width: string; keyReqs: number }> = []
  engine.onLoading = async (log) => {
    const box0 = at('[data-ro-run="R5"]')
    const keyReqs0 = requests.filter((r) => r.url.startsWith('/api/company/operating/uploads?key=')).length
    for (let i = 1; i <= 30; i++) {
      log({ status: 'loading language traineddata', progress: i / 30 })
      await tick(2)
      const box = at('[data-ro-run="R5"]')
      seen.push({
        same: box === box0 && !!box,
        label: flat(box?.querySelector('[data-ro-label]') ?? null),
        width: ((box?.querySelector('.ro-bar i') as HTMLElement | null)?.style.width) ?? '',
        keyReqs: requests.filter((r) => r.url.startsWith('/api/company/operating/uploads?key=')).length - keyReqs0,
      })
    }
  }
  await m.click(at('[data-ro-btn="R5"]'))
  await until(() => at('[data-ro-go]'))
  await m.click(at('[data-ro-go]'))
  await until(() => m.note())
  engine.onLoading = null
  const last = seen[seen.length - 1]
  check('B 下載進度 30 跳：進度列是同一個節點（沒有整頁重畫）', seen.length === 30 && seen.every((x) => x.same), seen.map((x) => x.same))
  check('B 下載進度就地更新：文字與寬度跟著走到 100%', /下載辨識模型 100%/.test(last?.label ?? '') && last?.width === '100%' && seen[9]?.width === '33%', { first: seen[0], tenth: seen[9], last })
  check('B 下載進度不會讓縮圖的 uploads?key 被重抓（30 跳期間 0 次）', seen.every((x) => x.keyReqs === 0), seen.map((x) => x.keyReqs))
  check('B 進度之後辨識照常完成、只預填', m.val('#fcAmt-R5') === '1280' && /本機辨識：金額 1,280/.test(m.note()), m.note())
  m.wb.destroy()
}

check('B 畫面沒有 runtime 錯誤', errors.length === 0, errors.slice(0, 3))
console.error = baseError

/* ---------- C. 靜態 ---------- */
const read = (p: string) => readFileSync(p, 'utf8')
const files = {
  client: read('src/lib/finance/receipt-ocr/ocr-client.ts'),
  parse: read('src/lib/finance/receipt-ocr/parse.ts'),
  ext: read('src/components/yuanzhan/v5/receipt-ocr.source.js'),
  css: read('src/components/yuanzhan/v5/receipt-ocr.css'),
}
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const AI_OR_SERVICE = /anthropic|openai|claude|gemini|\/api\/company\/operating\/(ai|personal-ai)\b|operating_ai|aiDraft|costMicroUsd|ledger|vision\.googleapis|ocr\.space|textract|cognitiveservices|azure|mistral|fc-ai|fcAi|sparkles/i
check('C 辨識相關檔案：沒有 AI 呼叫、AI 帳本、對外辨識服務、AI 標記', ![files.client, files.parse, files.ext].some((f) => AI_OR_SERVICE.test(code(f))), [files.client, files.parse, files.ext].map((f) => (code(f).match(AI_OR_SERVICE) || [''])[0]))
const fetches = [...code(files.ext).matchAll(/fetch\(([^)]*)\)/g)].map((x) => x[1])
check('C 擴充只取回本人的照片（uploads?key=、短效網址、本機 data:），沒有其他對外請求', fetches.length === 3 && fetches.every((a) => /^'\/api\/company\/operating\/uploads\?key='|^downloadUrl$|^f\.data$/.test(a.trim())), fetches)
check('C 照片前處理在本機 canvas；不支援濾鏡或出錯就用原圖', /prepareReceiptImage\(image\)/.test(files.client) && /OffscreenCanvas === "undefined"[^\n]*return image/.test(files.client) && /!\("filter" in g\)\) return image/.test(files.client) && /catch \{\n\s*return image/.test(files.client))
check('C 用戶端與解析沒有 fetch／XHR／sendBeacon', ![files.client, files.parse].some((f) => /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket/.test(code(f))))
// assert-change: 26e NB2——langPath 現在必須設、而且指向自家網域 /vendor/tesseract-data/<OCR_DATA_VERSION>；仍不准出現 CDN 網域
check('C worker、核心與模型權重走自家網域、不用 blob worker', /workerPath: `\$\{origin\}\/vendor\/tesseract\/\$\{TESSERACT_VERSION\}\/worker\.min\.js`/.test(files.client) && /corePath: `\$\{origin\}\/vendor\/tesseract-core\/\$\{TESSERACT_CORE_VERSION\}\/`/.test(files.client) && /workerBlobURL: false/.test(files.client) && /langPath: `\$\{origin\}\/vendor\/tesseract-data\/\$\{OCR_DATA_VERSION\}`/.test(files.client) && !/cdn\.jsdelivr|unpkg|https?:\/\//.test(code(files.client)))
const copyScript_ = () => read('scripts/copy-tesseract.mjs')
const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string>; dependencies: Record<string, string> }
const tjs = JSON.parse(read('node_modules/tesseract.js/package.json')) as { version: string; license: string }
const core = JSON.parse(read(path.join(realpathSync('node_modules/tesseract.js'), '..', 'tesseract.js-core', 'package.json'))) as { version: string; license: string }
check('C 版本一致：用戶端常數＝安裝的 tesseract.js／core（Apache-2.0）', files.client.includes(`TESSERACT_VERSION = "${tjs.version}"`) && files.client.includes(`TESSERACT_CORE_VERSION = "${core.version}"`) && pkg.dependencies['tesseract.js'] === tjs.version && tjs.license === 'Apache-2.0' && core.license === 'Apache-2.0', { tjs, core })
check('C 建置先把 worker 與核心複製到 public/vendor（不進 git）', /node scripts\/copy-tesseract\.mjs/.test(pkg.scripts.build) && /\/public\/vendor\/tesseract\//.test(read('.gitignore')) && /\/public\/vendor\/tesseract-core\//.test(read('.gitignore')))
// 26i #9：dev 與本機示範站啟動前也複製（同一支、讀 node_modules/.cache），離線時 --soft 只警告、不擋啟動；建置仍不帶 --soft
{
  const preview = read('scripts/start-yuanzhan-ui-preview.mjs')
  check('C 26i dev 啟動前也複製 worker、核心與權重（同一支 copy-tesseract.mjs --soft）', /^node scripts\/copy-tesseract\.mjs --soft && .*next dev$/.test(pkg.scripts.dev) && !/--soft/.test(pkg.scripts.build), pkg.scripts.dev)
  check('C 26i 本機示範站啟動前先跑 copy-tesseract，再複製 public', /copy-tesseract\.mjs/.test(preview) && preview.indexOf('copy-tesseract.mjs') < preview.indexOf('for (const name of ["src/components"'))
  check('C 26i --soft 只在「下載取不到或雜湊不符」時略過（不寫入）；複製後雜湊不符照樣中止', /if \(SOFT\) \{[\s\S]{0,900}?continue\s*\}/.test(copyScript_()) && /複製後雜湊不符，建置中止`\)\s*process\.exit\(1\)/.test(copyScript_()))
}
// 26i fix1：--soft 跳過權重時收尾不寫「SHA-256 相符」，警告分清「取不到」與「雜湊不符」；雜湊不符也不寫入（實際跑一次，fetch 換成假的）
{
  const { spawnSync } = await import('node:child_process')
  const os = await import('node:os')
  const fsx = await import('node:fs')
  const script = path.resolve('scripts/copy-tesseract.mjs')
  const run = (fetchJs: string) => {
    const dir = fsx.mkdtempSync(path.join(os.tmpdir(), 'r26i-ct-'))
    try {
      const r = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + fetchJs, script, '--soft'], { cwd: dir, encoding: 'utf8' })
      const files = ['public/vendor/tesseract-data/1.0.0', 'node_modules/.cache/tesseract-data/1.0.0'].flatMap((d) => (fsx.existsSync(path.join(dir, d)) ? fsx.readdirSync(path.join(dir, d)) : []))
      return { code: r.status, out: (r.stdout || '') + (r.stderr || ''), files }
    } finally {
      fsx.rmSync(dir, { recursive: true, force: true })
    }
  }
  const off = run('globalThis.fetch=async()=>{throw new Error("offline")}')
  check('C 26i --soft 離線：不擋啟動、警告寫「取不到」、收尾寫「略過」不寫「SHA-256 相符」', off.code === 0 && /取不到（離線/.test(off.out) && /略過 .*（取不到）/.test(off.out) && !/SHA-256 相符/.test(off.out) && off.files.length === 0, off.out.slice(-300))
  const bad = run('globalThis.fetch=async()=>new Response(new Uint8Array([1,2,3]))')
  check('C 26i --soft 雜湊不符：警告寫「雜湊不符」、不寫入快取與 public/vendor、收尾不寫「SHA-256 相符」', bad.code === 0 && /雜湊不符（下載到的檔跟鎖定的 SHA-256 不一樣，沒有寫入）/.test(bad.out) && /略過 .*（雜湊不符）/.test(bad.out) && !/SHA-256 相符/.test(bad.out) && bad.files.length === 0, [bad.out.slice(-300), bad.files])
}
// 26e NB2：模型權重也在建置時放到自家網域：鎖版本、寫死 SHA-256、不符就讓建置失敗；不進 git
const copyScript = read('scripts/copy-tesseract.mjs')
const dataVer = (files.client.match(/OCR_DATA_VERSION = "([^"]+)"/) || [])[1]
check('C 模型權重：用戶端與建置腳本鎖同一版（@tesseract.js-data@<版本>）', !!dataVer && copyScript.includes(`DATA_VERSION = "${dataVer}"`) && /@tesseract\.js-data\/\$\{lang\}@\$\{DATA_VERSION\}/.test(copyScript), dataVer)
const hashes = [...copyScript.matchAll(/lang: "(chi_tra|eng)", bytes: \d+, sha256: "([0-9a-f]{64})"/g)].map((x) => x[1])
check('C 模型權重：繁中、英文各寫死一個 SHA-256，下載與複製後都比對，不符 process.exit(1)', hashes.join(',') === 'chi_tra,eng' && /hash !== w\.sha256/.test(copyScript) && (copyScript.match(/process\.exit\(1\)/g) || []).length >= 2, hashes)
check('C 模型權重放 public/vendor/tesseract-data（不進 git）', /\/public\/vendor\/tesseract-data\//.test(read('.gitignore')) && /"public", "vendor", "tesseract-data"/.test(copyScript))
const rt = readFileSync(new URL(runtimePath, import.meta.url), 'utf8')
check('C 只在按下時動態載入（runtime 沒有靜態 import 辨識引擎）', rt.includes("import('@/lib/finance/receipt-ocr/ocr-client')") && !/^import .*(tesseract|receipt-ocr)/m.test(rt))
check('C 樣式只用主題 token（hex 只出現在 var() 的備援值）', !/#[0-9a-fA-F]{3,8}/.test(files.css.replace(/var\([^)]*\)/g, '')))
check('C 手機（≤820）可點範圍至少 --tap-min', /@media\(max-width:820px\)\{[^}]*min-height:var\(--tap-min,40px\)/.test(files.css.replace(/\s+/g, '')))

/* ---------- D. 收據照片的可見性（26e NB1；資料庫實測在 ops:roundtrip 的 NB1 段） ---------- */
{
  const { memberCanSeeAsset } = await import('../src/lib/services/operating-store-scope')
  const { canSeeAsset } = await import('../src/lib/services/project-member-access')
  const levels = new Map()
  const receipt = (author: string, extra: Record<string, unknown> = {}) => ({ id: 'AST-CASH-' + author, origin: 'cashflow', author, space: 'team', projectId: '', sensitivity: '', ...extra })
  check('D 成員的 store 不含負責人的收據照片（origin=cashflow）', !memberCanSeeAsset(receipt('yz'), levels, ['lily']))
  check('D 成員的 store 仍含自己上傳的收據照片', memberCanSeeAsset(receipt('lily'), levels, ['lily']))
  check('D 其他團隊檔（日誌／文件庫，不在專案上）照舊給成員', memberCanSeeAsset({ ...receipt('yz'), origin: 'journal' }, levels, ['lily']) && memberCanSeeAsset({ ...receipt('yz'), origin: 'library' }, levels, ['lily']))
  check('D 規則在 canSeeAsset：收據只給上傳者與負責人（full）', !canSeeAsset({ full: false, projectBound: false, level: 'none', confidential: false, isAuthor: false, receipt: true }) && canSeeAsset({ full: false, projectBound: false, level: 'none', confidential: false, isAuthor: true, receipt: true }) && canSeeAsset({ full: true, projectBound: false, level: 'none', confidential: false, isAuthor: false, receipt: true }))
  const svc = read('src/lib/services/operating-assets.service.ts')
  // assert-change: 26j（Owner #85 成員身分分開）「自己收件」改以交件人 Profile 判斷，ownIntakeHasKey 收檢視者（viewer）而不是席位代號；強度不變，實測在 check-member-identity-roundtrip
  check('D 下載授權：未歸專案的收據照片非本人非負責人回 404（AssetNotFoundError，不是 403）；例外只有看得到的交易憑證與自己收件的照片', /isReceiptAsset\(asset\) && !asset\.projectId && !params\.isOwnerSeat && !viewer\.full[^\n]*\n\s*if \(!\(await txnAttachmentVisible\(workspaceId, objectKey, viewer\)\) && !\(await ownIntakeHasKey\(workspaceId, objectKey, viewer\)\)\) \{\n\s*throw new AssetNotFoundError\(\)/.test(svc))
  const cmd = read('src/lib/services/operating-commands.service.ts')
  // assert-change: 26j（Owner #85）上傳者本人改以資產表的 Profile 判斷（舊列退回 authorKey），isOwnAuthor 規則見 author-identity.ts
  check('D 收件寫入：成員新放或換掉的照片 key 要是自己上傳的（資產表 authorKey），否則同一個訊息拒絕', /if \(nextKey && nextKey !== prevKey && !\(await ownUploadedAsset\(ctx, nextKey\)\)\) throw new ForbiddenChangeError\(INTAKE_FILE_NOT_YOURS\)/.test(cmd) && /return !!asset && !!asset\.authorKey && isOwnAuthor\(asset, \{ profileId: ctx\.profileId, seatKeys: \[ctx\.actorKey\] \}\)/.test(cmd))
  const drive = read('src/lib/services/project-drive.service.ts')
  check('D 專案硬碟歸檔、下載、列清單的查詢都帶 origin（收據規則在那裡也生效）', (drive.match(/origin: true/g) || []).length >= 3)
  // 26e 安全修正 NB-d：伺服器「以工作判參與」只有一個寫法（participatingTaskWhere），與 store 一樣排除無工作台編號的工作
  const pma = read('src/lib/services/project-member-access.ts')
  const taskSites = ['src/lib/services/asset-project-access.ts', 'src/lib/services/drive-route-actor.ts', 'src/lib/services/operating-commands.service.ts'].map((f) => read(f))
  // assert-change: 第 26l 輪 三個伺服器入口改呼叫同一個等級函式 loadProjectAccessLevel（project-access-level.ts），participatingTaskWhere 只在那裡用一次；規則更嚴（同源）
  const levelSrc = read('src/lib/services/project-access-level.ts')
  check('D 以工作判參與：共用 participatingTaskWhere（任務與專案都要有工作台編號），三個伺服器入口都經同一個等級函式、沒有各寫一套', /workbenchRef: \{ not: null \},\n\s*project: \{ operatingProfile: \{ is: \{ workbenchRef: \{ not: null \} \} \} \}/.test(pma) && /projectTask\.findFirst\(\{ where: participatingTaskWhere\(/.test(levelSrc) && taskSites.every((src) => /loadProjectAccessLevel\(/.test(src) && !/participatingTaskWhere\(/.test(src) && !/projectTask\.findFirst\(\{ where: \{ projectId, ownerKey/.test(src)))
}

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
