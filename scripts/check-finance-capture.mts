/**
 * 新版介面第 12 輪（PLN-077 · docx 第 7 章 F-03／F-04／F-05；Owner 決定 #23）：
 * 拍照收單——多檔批次上傳、連拍、拍完一次處理、桌面批次處理表的檢查器。
 *
 *   npx tsx scripts/check-finance-capture.mts
 *   npx tsx scripts/check-finance-capture.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點（database 模式，上傳走 presign → PUT → finalize 的假 fetch）：
 *   A. 上傳多張：一次選 4 個檔 → 2 張收進收件匣；超過 5 MB、格式不對的在上傳條標紅說明，不會無聲消失
 *   B. 拖放多檔：一次拖 3 張 → 3 筆收件（舊版只收第一個）
 *   C. 一次最多 30 張：選 32 張 → 收 30 張、2 張說明原因
 *   D. 連拍：按拍照直接開系統相機，拍完回到連拍面板「已存第 N 張」、縮圖堆計數；點縮圖堆刪掉剛拍的那張；
 *      完成 → 「N 張已收進收件匣」清單 → 現在處理
 *   E. 拍完一次處理：AI 讀到的金額／日期／品名是紫色；缺金額不能勾；沒有歸屬不能送出；
 *      歸屬一次套用 → 送出 N 筆 → 結果只留下要補的那張、送出的去哪了
 *   F. 逐張確認：三欄一次填；切到下一張再回來，剛打的金額還在（草稿綁在原本那一筆）；確認，下一張
 *   G. 桌面清單：點一列開檢查器；J／K 換列；Enter 確認並跳下一筆；Space 看大圖；批次列「送出 N 筆」
 *   H. 打字中背景上傳完成，不整頁重畫（輸入框還在、值沒被吃掉）；離開那一格才收進收件匣
 *   I. 成員視角：別人的收件不在 DOM；手機寬度落在拍照首頁（拍照鍵、從相簿選多張）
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
const d = (day: number) => `${M}-${String(day).padStart(2, '0')}`

let pass = 0
let fail = 0
function check(label: string, ok: unknown, detail?: unknown) {
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === undefined ? '' : '   → ' + JSON.stringify(detail).slice(0, 300)}`)
}
const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))
const setVal = (el: Element | null | undefined, v: string) => { if (el) (el as HTMLInputElement).value = v }
const flat = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()

let dom!: JSDOM
let narrow = false
function installGlobals(next: JSDOM) {
  dom = next
  const g = globalThis as unknown as Record<string, unknown>
  g.window = next.window
  g.document = next.window.document
  try {
    Object.defineProperty(g, 'navigator', { value: next.window.navigator, configurable: true })
  } catch {
    /* 唯讀 getter */
  }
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
  // 手機寬度：只有 I 段打開
  win.matchMedia = (q: string) => ({ matches: narrow && /max-width/.test(q), media: q, addEventListener() {}, removeEventListener() {} })
  g.fetch = (url: string, init?: { method?: string }) => {
    if (String(url).startsWith('/api/company/operating/uploads') && init?.method === 'POST') {
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ objectKey: 'operating/2026-12/r12.jpg', uploadUrl: 'https://r2.test/put' }) })
    }
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ version: 0, applied: [], rejected: [] }) })
  }
}

const OWNER: YuanzhanSeat = { email: 'taioliver688@gmail.com', actor: 'yz', role: 'owner', canSwitchActor: false }
const MEMBER: YuanzhanSeat = { email: 'lilyzuo405@gmail.com', actor: 'lily', role: 'member', canSwitchActor: false }
type Row = Record<string, unknown>

async function mount(seat: YuanzhanSeat, store: Record<string, unknown>) {
  installGlobals(new JSDOM('<!doctype html><html><body></body></html>'))
  const { createV5State } = await import('../src/lib/ui-data/yuanzhan/v5-state')
  const mod = await import(runtimePath)
  const mountV5 = mod.mountV5 as (root: unknown, state: unknown) => { destroy(): void; navigate(wb: string, tab?: number): void; snapshot(): Record<string, Row[]> }
  const base = { dayLogs: [], todayIssues: [], lineComments: [], journalComments: [], journalPeer: {}, txns: [], bank: [], periods: [], reimb: [], ...store }
  const state = createV5State('empty', seat, null, 'database', base)
  const root = dom.window.document.createElement('div')
  root.className = 'v5-root'
  dom.window.document.body.appendChild(root)
  const wb = mountV5(root, JSON.parse(JSON.stringify(state)))
  await tick()
  const all = (sel: string, scope: ParentNode = root) => [...scope.querySelectorAll(sel)] as HTMLElement[]
  const m = {
    root,
    wb,
    db: () => wb.snapshot(),
    intake: () => (wb.snapshot().intake || []) as Row[],
    inbox: async () => {
      wb.navigate('money', 0)
      await tick(20)
      // 負責人打開金流落在財務節奏（第 5 輪）：切到收單 › 收件匣
      ;([...root.querySelectorAll('.cf-faces button')].find((b) => flat(b).startsWith('收單')) as HTMLElement | undefined)?.click()
      await tick(20)
      ;([...root.querySelectorAll('.cf-subtabs button')].find((b) => flat(b) === '收件匣') as HTMLElement | undefined)?.click()
      await tick(20)
    },
    text: (sel = '#inner') => flat(root.querySelector(sel)),
    one: (sel: string) => root.querySelector(sel) as HTMLElement | null,
    all,
    button: (label: string | RegExp, scope = '') => all(`${scope} button`).find((b) => (typeof label === 'string' ? flat(b).includes(label) : label.test(flat(b)))) || null,
    click: async (el: Element | null | undefined, ms = 10) => { (el as HTMLElement | null)?.click(); await tick(ms) },
    lastInput: () => [...root.querySelectorAll('input[type=file]')].pop() as HTMLInputElement | undefined,
    file: (name: string, type = 'image/jpeg', size?: number) => {
      const f = new dom.window.File(['bytes-' + name], name, { type })
      if (size) Object.defineProperty(f, 'size', { value: size })
      return f
    },
    feed: async (files: File[], ms = 60) => {
      const input = [...root.querySelectorAll('input[type=file]')].pop() as HTMLInputElement | undefined
      if (!input) return false
      Object.defineProperty(input, 'files', { value: files })
      input.dispatchEvent(new dom.window.Event('change'))
      await tick(ms)
      return true
    },
    drop: async (files: File[], ms = 80) => {
      const deck = root.querySelector('.cf-deck')
      if (!deck) return false
      const ev = new dom.window.Event('drop', { bubbles: true, cancelable: true })
      Object.defineProperty(ev, 'dataTransfer', { value: { files } })
      deck.dispatchEvent(ev)
      await tick(ms)
      return true
    },
    key: async (key: string, ms = 20) => {
      dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true }))
      await tick(ms)
    },
  }
  return m
}

/* A／B／C／G／H：負責人桌面（清單） ---------------------------------- */
{
  const m = await mount(OWNER, {
    intake: [
      { id: 'IO1', who: 'yz', t: '高鐵 台北—台中', amt: 1490, d: d(10), p: '公司層級', st: 'draft', file: null, reimb: '', txn: '' },
      { id: 'IO2', who: 'yz', t: 'IMG_2303', amt: null, d: d(10), p: '', st: 'draft', file: null, reimb: '', txn: '', ai: { amt: 4320, d: d(9), t: 'Figma 年費', raw: 'Total US$138' } },
      { id: 'IO3', who: 'yz', t: '文具', amt: 215, d: d(11), p: '公司層級', st: 'draft', file: { name: 'r.jpg', type: 'image/jpeg', objectKey: 'operating/x/r.jpg' }, reimb: '', txn: '' },
    ],
  })
  await m.inbox()
  check('負責人收件匣預設是清單', !!m.one('table.cf-grid'), m.text().slice(0, 80))

  // A. 上傳多張
  const up = m.button('上傳多張', '#inner')
  check('A 有「上傳多張」按鈕', !!up)
  await m.click(up)
  const inp = m.lastInput()
  check('A 檔案選擇器可以多選', !!inp && inp.multiple === true, inp && inp.outerHTML)
  const before = m.intake().length
  await m.feed([m.file('IMG_2301.jpg'), m.file('IMG_2302.png', 'image/png'), m.file('大照片.jpg', 'image/jpeg', 6 * 1024 * 1024), m.file('筆記.txt', 'text/plain')], 120)
  check('A 一次選 4 個檔 → 2 張收進收件匣（不是只有第一張）', m.intake().length === before + 2, m.intake().map((x) => x.t))
  check('A 收進來的是 R2 參照', m.intake().filter((x) => /IMG_230[12]/.test(String(x.t))).every((x) => (x.file as Row | null)?.objectKey === 'operating/2026-12/r12.jpg'))
  const strip = m.text('.fc-strip')
  check('A 上傳條「剛加入 4 張 · 上傳 2 / 2」', /剛加入 4 張 · 上傳 2 \/ 2/.test(strip), strip)
  check('A 超過 5 MB 的標紅說明', /大照片\.jpg：超過 5 MB/.test(strip), strip)
  check('A 格式不對的標紅說明', /筆記\.txt：格式不支援/.test(strip), strip)

  // B. 拖放多檔
  const b0 = m.intake().length
  await m.drop([m.file('IMG_2304.jpg'), m.file('IMG_2305.jpg'), m.file('IMG_2306.pdf', 'application/pdf')], 160)
  check('B 一次拖 3 張 → 3 筆收件', m.intake().length === b0 + 3, m.intake().map((x) => x.t))

  // C. 一次最多 30 張
  await m.click(m.button('收起', '.fc-strip'))
  const c0 = m.intake().length
  await m.click(m.button('上傳多張', '#inner'))
  await m.feed(Array.from({ length: 32 }, (_, i) => m.file(`S${i + 1}.jpg`)), 600)
  check('C 選 32 張 → 收 30 張', m.intake().length === c0 + 30, m.intake().length - c0)
  check('C 多出來的 2 張說明原因', (m.text('.fc-strip').match(/一次最多 30 張/g) || []).length === 2, m.text('.fc-strip').slice(-200))
  await m.click(m.button('收起', '.fc-strip'))

  // G. 紫色 AI 值、檢查器、J／K／Enter／Space
  const aiRow = m.one('tr[data-fc-row="IO2"]')
  check('G AI 讀到的金額是紫色、hover 有原文', !!aiRow?.querySelector('.cf-amt.fc-ai') && /原文：Total US\$138/.test(aiRow?.querySelector('.cf-amt.fc-ai')?.getAttribute('title') || ''), aiRow?.innerHTML.slice(0, 300))
  check('G AI 讀到的品名、日期是紫色', /Figma 年費/.test(flat(aiRow?.querySelector('td.k .fc-ai'))) && !!aiRow?.querySelector('td.m .fc-ai'), flat(aiRow))
  await m.click(m.one('tr[data-fc-row="IO1"] td.m'))
  check('G 點一列開右側檢查器', m.one('[data-fc-insp]')?.getAttribute('data-fc-insp') === 'IO1', m.one('[data-fc-insp]')?.getAttribute('data-fc-insp'))
  check('G 檢查器有「確認，下一筆」與快捷鍵說明', !!m.button('確認，下一筆', '[data-fc-insp]') && /J 下一筆.*K 上一筆.*Enter 確認.*Space 看大圖/.test(m.text('.fc-keys')), m.text('[data-fc-insp]').slice(0, 120))
  const rowsOrder = m.all('tr[data-fc-row]').map((r) => r.getAttribute('data-fc-row'))
  const i1 = rowsOrder.indexOf('IO1')
  await m.key('j')
  check('G J 跳到下一筆', m.one('[data-fc-insp]')?.getAttribute('data-fc-insp') === rowsOrder[i1 + 1], [rowsOrder[i1 + 1], m.one('[data-fc-insp]')?.getAttribute('data-fc-insp')])
  await m.key('k')
  check('G K 回上一筆', m.one('[data-fc-insp]')?.getAttribute('data-fc-insp') === 'IO1')
  await m.key('Enter', 40)
  const io1 = m.intake().find((x) => x.id === 'IO1')
  check('G Enter 確認＝送出（負責人自核）', io1?.st === 'unfiled', io1)
  check('G 確認後檢查器跳到下一筆', !!m.one('[data-fc-insp]') && m.one('[data-fc-insp]')?.getAttribute('data-fc-insp') !== 'IO1', m.one('[data-fc-insp]')?.getAttribute('data-fc-insp'))
  await m.click(m.one('tr[data-fc-row="IO3"] td.m'))
  await m.key(' ', 30)
  check('G Space 看大圖（站內燈箱）', !!m.one('#modalWrap.on'), m.one('#modalWrap')?.className)
  await m.click(m.button('關閉', '#modalWrap'))
  // 批次列：勾 IO2（AI 金額，歸屬先一次指定）＋IO3
  await m.click(m.one('tr[data-fc-row="IO3"] .cf-ck'))
  await m.click(m.one('tr[data-fc-row="IO2"] .cf-ck'))
  check('G 批次列只算補齊的：「送出 1 筆」', !!m.button('送出 1 筆', '.cf-bulk'), m.text('.cf-bulk'))
  await m.click(m.button('一次指定歸屬', '.cf-bulk'))
  await m.click(m.button('公司層級', '.cf-bulkpick'))
  check('G 指定歸屬後「送出 2 筆」', !!m.button('送出 2 筆', '.cf-bulk'), m.text('.cf-bulk'))
  await m.click(m.button('送出 2 筆', '.cf-bulk'), 30)
  const io2 = m.intake().find((x) => x.id === 'IO2')
  check('G AI 讀到的金額、日期、品名跟著送出', io2?.st === 'unfiled' && io2?.amt === 4320 && io2?.d === d(9) && io2?.t === 'Figma 年費', io2)

  // H. 打字中背景上傳完成，不整頁重畫
  const gap = m.all('.cf-gap').find((b) => flat(b).includes('金額')) || null
  await m.click(gap, 10)
  const cell = m.one('input.cf-cellin') as HTMLInputElement | null
  cell?.focus()
  if (cell) cell.value = '77'
  const h0 = m.intake().length
  await m.drop([m.file('打字中.jpg')], 150)
  const still = m.one('input.cf-cellin') as HTMLInputElement | null
  check('H 打字中上傳完成：輸入框還在、值沒被吃掉', !!still && still === cell && still.value === '77', still?.value)
  check('H 打字中先不收（等離開那一格）', m.intake().length === h0, m.intake().length - h0)
  check('H 上傳條照樣更新進度', /上傳 1 \/ 1/.test(m.text('.fc-strip')), m.text('.fc-strip'))
  cell?.blur()
  cell?.dispatchEvent(new dom.window.Event('blur'))
  await tick(900)
  check('H 離開那一格後收進收件匣', m.intake().length === h0 + 1 && m.intake().some((x) => x.t === '打字中'), m.intake().length - h0)
  m.wb.destroy()
}

/* D／E／F／I：成員（Lily） --------------------------------------------- */
{
  const m = await mount(MEMBER, {
    intake: [
      { id: 'IL1', who: 'lily', t: 'IMG_2301', amt: null, d: d(9), p: '', st: 'draft', file: null, reimb: '', txn: '', ai: { amt: 1840, d: d(9), t: 'cowork 場地費 ×4', raw: '合計 1,840' } },
      { id: 'IL2', who: 'lily', t: '計程車', amt: 265, d: d(11), p: '', st: 'draft', file: null, reimb: '', txn: '' },
      { id: 'IL3', who: 'lily', t: 'IMG_2307', amt: null, d: d(11), p: '', st: 'draft', file: null, reimb: '', txn: '' },
      { id: 'IY9', who: 'yz', t: '老闆的私人收據', amt: 9999, d: d(11), p: '', st: 'draft', file: null, reimb: '', txn: '' },
    ],
  })
  await m.inbox()
  check('I 成員桌面預設是逐張卡片', !!m.one('.fc-card') && !m.one('table.cf-grid'))
  check('I 別人的收件不在 DOM', !m.root.innerHTML.includes('老闆的私人收據'))

  // D. 連拍
  const i0 = m.intake().length
  await m.click(m.button('拍照', '#inner'))
  check('D 按拍照開連拍面板', !!m.one('#fcCam'), m.root.innerHTML.slice(-200))
  const cam = m.lastInput()
  check('D 同時直接開系統相機（capture=environment）', !!cam && cam.getAttribute('capture') === 'environment')
  await m.feed([m.file('image.jpg')], 80)
  check('D 拍一張回來：已存第 1 張、不跳表單', /已存第 1 張/.test(m.text('#fcCam')) && /第 2 張/.test(m.text('.fc-cam-top')), m.text('#fcCam'))
  await m.click(m.one('.fc-cam-shutter'))
  await m.feed([m.file('image.jpg')], 80)
  await m.click(m.one('.fc-cam-shutter'))
  await m.feed([m.file('image.jpg')], 80)
  check('D 連拍三張：已存第 3 張、縮圖堆 3', /已存第 3 張/.test(m.text('#fcCam')) && m.text('.fc-cam-n') === '3', m.text('#fcCam'))
  check('D 三張都收進收件匣', m.intake().length === i0 + 3, m.intake().length - i0)
  check('D 系統相機的檔名換成看得出順序的名字', m.intake().filter((x) => /拍照 .* 第 \d 張/.test(String(x.t))).length === 3, m.intake().map((x) => x.t))
  await m.click(m.one('.fc-cam-stack'), 30)
  check('D 點縮圖堆刪掉剛拍的那張', /已存第 2 張/.test(m.text('#fcCam')) && m.intake().length === i0 + 2, [m.text('.fc-cam-pill'), m.intake().length - i0])
  await m.click(m.button('完成', '#fcCam'))
  check('D 完成 → 連拍面板收起', !m.one('#fcCam'))
  check('D 完成 → 「2 張已收進收件匣」', /2 張已收進收件匣/.test(m.text('[data-fc-sheet="list"]')), m.text().slice(0, 120))
  await m.click(m.button('現在處理', '[data-fc-sheet="list"]'))

  // E. 一次處理
  check('E 「處理 N 張」面板', /處理 \d+ 張/.test(m.text('[data-fc-sheet="proc"] .fc-sheet-h')), m.text('[data-fc-sheet="proc"]').slice(0, 80))
  const pr = (id: string) => m.one(`[data-fc-pr="${id}"]`)
  check('E AI 讀到的金額是紫色', /1,840/.test(flat(pr('IL1')?.querySelector('.fc-pr-n .fc-ai'))), pr('IL1')?.innerHTML.slice(0, 200))
  check('E AI 讀到的品名是紫色', /cowork 場地費/.test(flat(pr('IL1')?.querySelector('.fc-pr-m .fc-ai'))))
  check('E 讀不到的標「缺金額」、不能勾', /缺金額/.test(flat(pr('IL3'))) && (pr('IL3')?.querySelector('.cf-ck') as HTMLButtonElement)?.disabled === true, flat(pr('IL3')))
  check('E 有金額的預設勾起來', pr('IL1')?.querySelector('.cf-ck')?.getAttribute('aria-checked') === 'true' && pr('IL2')?.querySelector('.cf-ck')?.getAttribute('aria-checked') === 'true')
  // 拍照那兩張沒有金額，不在勾選裡；送出 2 筆
  const send = m.button(/送出 2 筆/, '[data-fc-sheet="proc"]')
  check('E 主按鈕「送出 2 筆」', !!send, m.text('[data-fc-sheet="proc"] .fc-foot'))
  await m.click(send, 20)
  check('E 沒有歸屬不能送出，說出還差什麼', /還差歸屬/.test(m.text('[data-fc-sheet="proc"] .cf-err')) && m.intake().find((x) => x.id === 'IL1')?.st === 'draft', m.text('.cf-err'))
  await m.click(m.button('公司層級', '.fc-apply'))
  await m.click(m.button(/送出 2 筆/, '[data-fc-sheet="proc"]'), 40)
  const il1 = m.intake().find((x) => x.id === 'IL1')
  const il2 = m.intake().find((x) => x.id === 'IL2')
  check('E 送出：AI 值跟著送出、歸屬一次套用', il1?.st === 'unfiled' && il1?.amt === 1840 && il1?.t === 'cowork 場地費 ×4' && il1?.p === '公司層級' && il2?.st === 'unfiled' && il2?.p === '公司層級', [il1, il2])
  check('E 成員送出建立報帳等核准', (m.db().reimb || []).filter((r) => r.who === 'lily' && r.st === '已送').length === 2)
  const done = m.text('[data-fc-sheet="done"]')
  check('E 結果：已送出 2 筆、合計', /已送出 2 筆/.test(done) && /合計 2,105/.test(done), done.slice(0, 80))
  check('E 結果只留下要補的那幾張（重拍、手填金額）', !!m.one('[data-fc-need="IL3"]') && /重拍/.test(flat(m.one('[data-fc-need="IL3"]'))) && /手填金額/.test(flat(m.one('[data-fc-need="IL3"]'))), done)
  check('E 送出的去哪了：等核准 2 筆', /等核准\s*2 筆/.test(m.text('.fc-where')), m.text('.fc-where'))
  check('E 狀態切換沒有刪掉任何一筆', m.intake().length === i0 + 2)

  // F. 逐張確認：IL3 與拍照的兩張
  await m.click(m.one('[data-fc-need="IL3"] .fc-need-a button:last-child'))
  check('F 逐張卡片：金額、日期、是什麼、歸屬一次出現', !!m.one('#fcAmt-IL3') && !!m.one('#fcDate-IL3') && !!m.one('#fcTitle-IL3') && !!m.one('.fc-fields .fc-projs'), m.text('.fc-card').slice(0, 120))
  setVal(m.one('#fcAmt-IL3'), '380')
  setVal(m.one('#fcTitle-IL3'), '影印 驗收文件')
  await m.click(m.button('確認，下一張', '.fc-card'))
  check('F 沒選歸屬：說出還差歸屬，剛打的金額還在', /還差歸屬/.test(m.text('.cf-err')) && (m.one('#fcAmt-IL3') as HTMLInputElement)?.value === '380', [(m.one('#fcAmt-IL3') as HTMLInputElement)?.value, m.text('.cf-err')])
  await m.click(m.button('公司層級', '.fc-fields'))
  check('F 選歸屬重畫後，金額與品名還在', (m.one('#fcAmt-IL3') as HTMLInputElement)?.value === '380' && (m.one('#fcTitle-IL3') as HTMLInputElement)?.value === '影印 驗收文件')
  await m.click(m.button('確認，下一張', '.fc-card'), 30)
  const il3 = m.intake().find((x) => x.id === 'IL3')
  check('F 確認＝送出那一筆（綁在原本的那一筆）', il3?.st === 'unfiled' && il3?.amt === 380 && il3?.t === '影印 驗收文件' && il3?.p === '公司層級', il3)
  check('F 指定的那幾張做完 → 結果頁', !!m.one('[data-fc-sheet="done"]'), m.text().slice(0, 80))
  // 跨物件綁定：兩張卡片之間切換，草稿留在各自那一筆
  const shots = m.intake().filter((x) => x.st === 'draft' && x.who === 'lily').map((x) => String(x.id))
  await m.click(m.button('回收件匣', '[data-fc-sheet="done"]'))
  await m.click(m.button(/處理 \d+ 張/, '#inner'))
  await m.click(m.button('逐張確認', '[data-fc-sheet="proc"]'))
  const first = m.one('[data-fc-card]')?.getAttribute('data-fc-card') || ''
  setVal(m.one(`#fcAmt-${first}`), '512')
  await m.click(m.button('晚點再說', '.fc-card'))
  const second = m.one('[data-fc-card]')?.getAttribute('data-fc-card') || ''
  check('F 晚點再說換到下一張', shots.length === 2 && second && second !== first, [first, second])
  await m.click(m.button('晚點再說', '.fc-card'))
  check('F 再按晚點再說，輪回剛才那一張，剛打的金額還在（草稿綁在原本那一筆）', m.one('[data-fc-card]')?.getAttribute('data-fc-card') === first && (m.one(`#fcAmt-${first}`) as HTMLInputElement)?.value === '512', (m.one(`#fcAmt-${first}`) as HTMLInputElement)?.value)
  check('F 成員視角從頭到尾沒看到別人的收件', !m.root.innerHTML.includes('老闆的私人收據') && !m.root.innerHTML.includes('9,999'))
  m.wb.destroy()
}

/* I. 手機寬度：成員落在拍照首頁 ------------------------------------------ */
{
  narrow = true
  const m = await mount(MEMBER, {
    intake: [
      { id: 'IM1', who: 'lily', t: 'cowork 場地費 ×4', amt: 1840, d: d(9), p: '公司層級', st: 'unfiled', file: null, reimb: 'RM1', txn: '' },
      { id: 'IM2', who: 'lily', t: 'IMG_2231', amt: null, d: d(11), p: '', st: 'draft', file: null, reimb: '', txn: '' },
    ],
    reimb: [{ id: 'RM1', who: 'lily', t: 'cowork 場地費 ×4', amt: 1840, st: '已送', d: d(9) }],
  })
  await m.inbox()
  check('I 手機成員打開收件匣＝拍照首頁', !!m.one('[data-fc-home]'), m.text().slice(0, 80))
  check('I 正中央拍照鍵、從相簿選多張（一次最多 30 張）', !!m.one('.fc-fab') && /從相簿選多張\s*一次最多 30 張/.test(m.text('.fc-album')))
  check('I 我的收單列出狀態（等待核准、缺金額）', /cowork 場地費 ×4\s*等待核准/.test(m.text('[data-fc-home] .fc-list')) && /IMG_2231\s*缺金額/.test(m.text('[data-fc-home] .fc-list')), m.text('[data-fc-home] .fc-list'))
  await m.click(m.all('[data-fc-home] .fc-hr').find((b) => flat(b).includes('IMG_2231')))
  check('入口・手機「我的收單」點待補那一張 → 逐張卡片', m.one('.fc-card')?.getAttribute('data-fc-card') === 'IM2', m.text().slice(0, 100))
  await m.click(m.button('首頁', '.cf-seg'))
  check('入口・手機可以切回拍照首頁', !!m.one('[data-fc-home]'))
  await m.click(m.one('.fc-album'))
  const inp = m.lastInput()
  check('I 從相簿選：可以多選', !!inp && inp.multiple === true)
  await m.feed([m.file('IMG_2401.jpg'), m.file('IMG_2402.jpg')], 120)
  check('I 相簿兩張 → 「2 張已收進收件匣」清單', /2 張已收進收件匣/.test(m.text('[data-fc-sheet="list"]')) && m.all('[data-fc-item]').length === 2, m.text().slice(0, 120))
  m.wb.destroy()
  narrow = false
}


/* K. 舊的一題一題逐筆過單已經移除（Owner 2026-12-06：收成一條） -------------- */
{
  const fs = await import('node:fs')
  const src = fs.readFileSync(new URL(runtimePath, import.meta.url), 'utf8')
  for (const gone of ['function cfAskStage', 'function cfFocusBody', 'function cfApproveStage', 'function cfAskNext', 'function cfRail', '這張多少錢？', '這筆算誰的？', '送出這一筆？']) {
    check(`K 舊逐筆過單不在程式裡：${gone}`, !src.includes(gone))
  }
  const m = await mount(MEMBER, { intake: [{ id: 'IK1', who: 'lily', t: '影印', amt: null, d: d(3), p: '', st: 'draft', file: null, reimb: '', txn: '' }] })
  await m.inbox()
  check('K 收件匣沒有舊入口（一題一題、下一題、逐筆）', !m.one('.cf-stagewrap') && !m.one('.cf-q') && !m.button('下一題') && !m.button(/^逐筆$/, '.cf-seg'), m.text('.cf-seg'))
  check('入口・成員打開收件匣 → 逐張卡片', m.one('.fc-card')?.getAttribute('data-fc-card') === 'IK1')
  await m.click(m.button('清單', '.cf-seg'))
  await m.click(m.button('逐張', '.cf-seg'))
  check('入口・從清單切「逐張」→ 逐張卡片', m.one('.fc-card')?.getAttribute('data-fc-card') === 'IK1')
  m.wb.navigate('journal', 0)
  await tick(20)
  m.wb.navigate('money', 0)
  await tick(30)
  check('入口・從別的模組回到金流（訊號、通知、指令都走這條）→ 逐張卡片', m.one('.fc-card')?.getAttribute('data-fc-card') === 'IK1', m.text().slice(0, 80))
  m.wb.destroy()
}

/* J. 對照表：舊逐筆過單的每一項都在逐張卡片上點得到（負責人） ------------ */
{
  const PRJ = Array.from({ length: 6 }, (_, i) => ({ id: `PRJ-J0${i + 1}`, t: `專案 ${i + 1}`, owner: 'yz', st: '進行中', members: [] }))
  const m = await mount(OWNER, {
    projects: PRJ,
    reimb: [{ id: 'RJ1', who: 'lily', t: '客戶餐敘', amt: 1200, st: '已送', d: d(4) }],
    intake: [
      { id: 'IJL', who: 'lily', t: '客戶餐敘', amt: 1200, d: d(4), p: '', st: 'draft', file: null, reimb: 'RJ1', txn: '' },
      { id: 'IJ1', who: 'yz', t: '計程車', amt: null, d: d(5), p: '', st: 'draft', file: { name: 'taxi.jpg', type: 'image/jpeg', objectKey: 'operating/x/taxi.jpg' }, reimb: '', txn: '' },
      { id: 'IJ2', who: 'yz', t: '文具', amt: 215, d: d(6), p: '', st: 'draft', file: null, reimb: '', txn: '' },
      { id: 'IJ3', who: 'yz', t: '壞掉的照片', amt: null, d: d(6), p: '', st: 'draft', file: null, reimb: '', txn: '' },
    ],
  })
  await m.inbox()
  // F-05 清單：欄位、分組、狀態、交件人篩選、列尾更多選單（after 圖）
  const heads = m.all('table.cf-grid thead th').map((th) => flat(th)).filter(Boolean)
  check('J 清單欄位＝憑證、日期、項目、金額、歸屬、交件、狀態', heads.join() === '憑證,日期,項目,金額,歸屬,交件,狀態', heads)
  check('J 清單分組：需要你核准（誰代墊）、要你補（空的組不畫）', /需要你核准 · 1（Lily 代墊）/.test(m.text('table.cf-grid')) && /要你補 · 3/.test(m.text('table.cf-grid')) && !/可以送出 · 0/.test(m.text('table.cf-grid')), m.all('.cf-grp').map((g) => flat(g)))
  check('J 狀態寫出缺什麼或可送出', /缺金額/.test(flat(m.one('tr[data-fc-row="IJ1"]'))) && /可送出/.test(flat(m.one('tr[data-fc-row="IJ2"]'))) === false && /缺歸屬/.test(flat(m.one('tr[data-fc-row="IJ2"]'))), [flat(m.one('tr[data-fc-row="IJ1"]')), flat(m.one('tr[data-fc-row="IJ2"]'))])
  check('J 沒有底部統計列與拖放說明列（after 沒有）', !m.one('.cf-foot') && !m.one('.cf-ghost'))
  const who = m.one('select[aria-label="交件人"]') as HTMLSelectElement | null
  check('J 交件人篩選', !!who)
  if (who) { who.value = 'lily'; who.dispatchEvent(new dom.window.Event('change', { bubbles: true })); await tick(20) }
  check('J 交件人＝Lily 只剩她的代墊', m.all('tr[data-fc-row]').map((r) => r.getAttribute('data-fc-row')).join() === 'RJ1', m.all('tr[data-fc-row]').map((r) => r.getAttribute('data-fc-row')))
  const who2 = m.one('select[aria-label="交件人"]') as HTMLSelectElement | null
  if (who2) { who2.value = ''; who2.dispatchEvent(new dom.window.Event('change', { bubbles: true })); await tick(20) }
  await m.click(m.one('tr[data-fc-row="IJ3"] .fc-more button'))
  check('J 列尾更多選單有「丟棄草稿」', !!m.button('丟棄草稿', 'tr[data-fc-row="IJ3"]'))
  await m.click(m.one('tr[data-fc-row="IJ3"] .fc-more button'))
  await m.click(m.button('逐張', '.cf-seg'))
  const cur = () => m.one('[data-fc-card]')?.getAttribute('data-fc-card')
  // 第 13 輪 F-06：進度寫成「第 i 張 / 共 n 張」＋進度點（同一個 i／n）
  check('J 進度：i / n', /^第 1 張 \/ 共 4 張/.test(m.text('.fc-card .fc-sheet-h h3')), m.text('.fc-card .fc-sheet-h'))
  check('J 隊列：待你核准的代墊排第一張', cur() === 'RJ1' && m.one('.fc-card')?.getAttribute('data-fc-kind') === 'appr', cur())
  await m.click(m.button('晚點再說', '.fc-card'))
  check('J 晚點再說：排到隊尾、換到下一張', cur() === 'IJ1' && /4 \/ 4|1 \/ 4/.test(m.text('.fc-card .fc-sheet-h')), cur())
  await m.click(m.button('上一張', '.fc-card'))
  check('J 上一張在第一張時不能按', cur() === 'IJ1' && (m.button('上一張', '.fc-card') as HTMLButtonElement | null)?.disabled === true)
  check('J 看憑證：照片在卡片上，按看大圖開站內燈箱', !!m.one('.fc-card .fc-card-shot .cf-hold, .fc-card .fc-card-shot img'), m.one('.fc-card-shot')?.innerHTML.slice(0, 120))
  await m.click(m.one('.fc-card .fc-zoom'))
  check('J 看大圖＝站內燈箱', !!m.one('#modalWrap.on'))
  await m.click(m.button('關閉', '#modalWrap'))
  check('J 缺什麼寫在卡片標題下', /缺金額、歸屬/.test(m.text('.fc-card-sub')) && m.all('.fc-card .fc-f.miss').length === 2, m.text('.fc-card-sub'))
  const chips = m.all('.fc-card .fc-fields [data-fc-proj]').map((b) => b.getAttribute('data-fc-proj'))
  check('J 歸屬只列可選專案（負責人＝全部專案＋公司層級）', chips.length === 7 && chips.includes('公司層級'), chips)
  const q = m.one('.fc-card .fc-pq') as HTMLInputElement | null
  check('J 歸屬超過 5 個可以打字篩選', !!q)
  if (q) { q.value = '專案 3'; q.dispatchEvent(new dom.window.Event('input', { bubbles: true })); await tick(10) }
  check('J 篩選不整頁重畫、只留符合的', m.one('.fc-card .fc-pq') === q && m.all('.fc-card .fc-fields [data-fc-proj]').filter((b) => !b.hidden).map((b) => b.getAttribute('data-fc-proj')).join() === '專案 3')
  await m.click(m.button('專案 3', '.fc-card .fc-fields'))
  setVal(m.one('#fcAmt-IJ1'), '180')
  setVal(m.one('#fcDate-IJ1'), d(7))
  setVal(m.one('#fcTitle-IJ1'), '計程車 回公司')
  ;(m.one('#fcTitle-IJ1') as HTMLElement | null)?.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await tick(30)
  const ij1 = m.intake().find((x) => x.id === 'IJ1')
  check('J 金額、日期、品名、歸屬一張卡片填完，Enter＝確認', ij1?.st === 'unfiled' && ij1?.amt === 180 && ij1?.d === d(7) && ij1?.t === '計程車 回公司' && ij1?.p === 'PRJ-J03', ij1)
  const r1 = (m.db().reimb || []).find((r) => r.t === '計程車 回公司')
  check('J 送出建立報帳，負責人自核＝已核', r1?.st === '已核', r1)
  check('J 確認後跳到下一張、進度跟著變', cur() === 'IJ2' && /共 3 張$/.test(m.text('.fc-card .fc-sheet-h h3')), [cur(), m.text('.fc-card .fc-sheet-h h3')])
  check('J 沒附檔：卡片上可以補上收據', !!m.button('補上收據', '.fc-card'))
  await m.click(m.button('補上收據', '.fc-card'))
  await m.feed([m.file('文具.jpg')], 60)
  check('J 補上收據寫回這一筆', !!(m.intake().find((x) => x.id === 'IJ2')?.file as Row | null)?.objectKey)
  await m.click(m.button('晚點再說', '.fc-card'))
  check('J 晚點再說後到「壞掉的照片」', cur() === 'IJ3', cur())
  await m.click(m.button('丟棄', '.fc-card'), 30)
  check('J 丟棄：那一筆從收件匣拿掉，換到下一張', !m.intake().some((x) => x.id === 'IJ3') && cur() !== 'IJ3', [cur(), m.intake().map((x) => x.id)])
  // 剩：RJ1（核准）、IJ2（缺歸屬）
  while (cur() && cur() !== 'RJ1') await m.click(m.button('晚點再說', '.fc-card'))
  check('J 待你核准的卡片顯示代墊人與金額', /需要你核准 · Lily 代墊/.test(m.text('.fc-card-sub')) && /1,200/.test(m.text('.fc-card .fc-fields')), m.text('.fc-card').slice(0, 120))
  await m.click(m.button('核准，下一張', '.fc-card'), 30)
  check('J 核准代墊 → 已核、進待歸帳', (m.db().reimb || []).find((r) => r.id === 'RJ1')?.st === '已核')
  await m.click(m.button('公司層級', '.fc-card .fc-fields'))
  await m.click(m.button('確認，下一張', '.fc-card'), 30)
  check('J 全部做完：成績單（收件匣清空了、本月交件、送出金額）', /收件匣清空了/.test(m.text('[data-fc-cleared]')) && /本月交件/.test(m.text('[data-fc-cleared]')), m.text().slice(0, 120))
  check('J 完成後去哪裡：送出的去哪了、最近送出、看我的報帳', /送出的去哪了/.test(m.text('[data-fc-cleared]')) && /最近送出/.test(m.text()) && !!m.button('看我的報帳', '[data-fc-cleared]'))
  m.wb.destroy()
}


/* L. 第 12 輪驗證 FAIL 修正：按鍵不搶、檢查器草稿不丟、手機首屏拍照鍵 ------------ */
{
  const PRJ = [{ id: 'PRJ-L01', t: '柏翰 GWS', owner: 'yz', st: '進行中', members: [] }]
  const m = await mount(OWNER, {
    projects: PRJ,
    intake: [
      { id: 'IL_READY', who: 'yz', t: '高鐵 台北—台中', amt: 1490, d: d(10), p: '公司層級', st: 'draft', file: null, reimb: '', txn: '' },
      { id: 'IL_OTHER', who: 'yz', t: '影印', amt: null, d: d(11), p: '', st: 'draft', file: null, reimb: '', txn: '' },
    ],
  })
  await m.inbox()
  await m.click(m.one('tr[data-fc-row="IL_READY"] td.m'))
  check('L 選了「可送出」那一列（檢查器開著）', m.one('[data-fc-insp]')?.getAttribute('data-fc-insp') === 'IL_READY')
  const st = () => m.intake().find((x) => x.id === 'IL_READY')?.st
  const press = async (el: Element | null, key: string) => {
    ;(el as HTMLElement | null)?.focus()
    const ev = new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, composed: true })
    el?.dispatchEvent(ev)
    await tick(30)
    return ev.defaultPrevented
  }
  const more = m.one('tr[data-fc-row="IL_OTHER"] .fc-more button')
  const prevEnter = await press(more, 'Enter')
  check('L 在別列「更多」按 Enter：不會送出選中那一列、不攔原生行為', st() === 'draft' && !prevEnter, [st(), prevEnter])
  const prevSpace = await press(m.one('tr[data-fc-row="IL_OTHER"] .fc-more button'), ' ')
  check('L 在別列「更多」按 Space：不開燈箱、不攔原生行為', !m.one('#modalWrap.on') && !prevSpace && st() === 'draft')
  const chip = m.all('[data-fc-insp] [data-fc-proj]').find((b) => b.getAttribute('data-fc-proj') === '柏翰 GWS') || null
  const prevChip = await press(chip, 'Enter')
  check('L 在檢查器的歸屬 chip 按 Enter：不送出、交給按鈕自己', st() === 'draft' && !prevChip, [st(), prevChip])
  ;(chip as HTMLElement | null)?.click() // 瀏覽器對按鈕的 Enter 原生就是 click
  await tick(20)
  check('L 歸屬 chip 的 Enter 選到那個歸屬', m.all('[data-fc-insp] [data-fc-proj]').find((b) => b.getAttribute('data-fc-proj') === '柏翰 GWS')?.getAttribute('aria-pressed') === 'true', m.text('[data-fc-insp] .fc-projs'))
  ;(dom.window.document.activeElement as HTMLElement | null)?.blur()
  await m.key('Enter', 30)
  check('L 焦點不在控制項上時 Enter 照樣確認選中那一列', st() === 'unfiled', st())

  // 檢查器打的字：換列、關掉再回來都還在
  await m.click(m.one('tr[data-fc-row="IL_OTHER"] td.m'))
  const amt = m.one('#fcAmt-IL_OTHER') as HTMLInputElement | null
  const ttl = m.one('#fcTitle-IL_OTHER') as HTMLInputElement | null
  if (amt) { amt.value = '380'; amt.dispatchEvent(new dom.window.Event('input', { bubbles: true })) }
  if (ttl) { ttl.value = '影印 驗收文件'; ttl.dispatchEvent(new dom.window.Event('input', { bubbles: true })) }
  await tick(10)
  m.wb.navigate('money', 0) // 背景重畫或換頁也一樣
  await m.inbox()
  await m.click(m.one('tr[data-fc-row="IL_OTHER"] td.m'))
  check('L 檢查器輸入金額、品名 → 換頁回來，值還在', (m.one('#fcAmt-IL_OTHER') as HTMLInputElement | null)?.value === '380' && (m.one('#fcTitle-IL_OTHER') as HTMLInputElement | null)?.value === '影印 驗收文件', [(m.one('#fcAmt-IL_OTHER') as HTMLInputElement | null)?.value, (m.one('#fcTitle-IL_OTHER') as HTMLInputElement | null)?.value])
  await m.click(m.button('', '[data-fc-insp] .ssot-insp-crumb'))
  check('L 關掉檢查器', !m.one('[data-fc-insp]'))
  await m.click(m.one('tr[data-fc-row="IL_OTHER"] td.m'))
  check('L 關掉再打開，值還在', (m.one('#fcAmt-IL_OTHER') as HTMLInputElement | null)?.value === '380', (m.one('#fcAmt-IL_OTHER') as HTMLInputElement | null)?.value)
  check('L 清單那一列也看到草稿金額', /380/.test(flat(m.one('tr[data-fc-row="IL_OTHER"]'))), flat(m.one('tr[data-fc-row="IL_OTHER"]')))
  m.wb.destroy()
}
/* L. 手機首屏：拍照鍵固定在下緣正中央（jsdom 沒有版面：驗 DOM 結構＋樣式規則；實際 375×812 量測見 evidence） */
{
  narrow = true
  const m = await mount(MEMBER, { intake: Array.from({ length: 8 }, (_, i) => ({ id: `IN${i}`, who: 'lily', t: `收據 ${i}`, amt: 100 + i, d: d(2), p: '公司層級', st: 'unfiled', file: null, reimb: '', txn: '' })) })
  await m.inbox()
  check('L 手機首頁：從相簿選多張＋拍照鍵在固定的底部列（掛在 root，不在有毛玻璃的主區裡）', !!m.one('#fcDock.fc-dock.fixed .fc-fab') && !!m.one('#fcDock .fc-album') && !m.one('#inner #fcDock'))
  const fs = await import('node:fs')
  const css = fs.readFileSync(new URL('../src/components/yuanzhan/v5/finance-capture.css', import.meta.url), 'utf8')
  check('L 手機寬度底部列是 position:fixed、貼齊下緣', /\.fc-dock\.fixed\{position:fixed;left:0;right:0;bottom:0/.test(css))
  await m.click(m.one('#fcDock .fc-fab'))
  check('L 底部拍照鍵＝開連拍；連拍時底部列收起', !!m.one('#fcCam') && !m.one('#fcDock'))
  await m.click(m.button('完成', '#fcCam'))
  m.wb.navigate('journal', 0)
  await tick(20)
  check('L 離開收件匣底部列就不在', !m.one('#fcDock'))
  m.wb.destroy()
  narrow = false
}

console.log(`\n${pass}/${pass + fail} passed`)
if (fail) process.exit(1)
