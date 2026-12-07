/**
 * 新版介面第 8 輪（PLN-077 · docx 第 7 章 J-10～J-17）：回顧、物件索引、團隊、日誌 AI、收工、私人日誌、成員、手機。
 *
 *   npx tsx scripts/check-journal-shell.mts
 *   npx tsx scripts/check-journal-shell.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點、打字、按鍵：
 *   A. 回顧（J-10）：分頁列收起、麵包屑「日誌 › 回顧」、日期列（第 6 輪 carry）、雙軌預設；一天一列兩人各一格、「沒有寫」；
 *      點一列＝右側「那天」唯讀預覽、日期列跟著換；有物件、搜尋、本週、成員篩選；到這一天；敘事流；
 *      任務：統計＋分組表、右側檢查器依角色「同意並結案／繼續討論」，同意後真的結案
 *   B. 物件索引（J-11）：型別 facet（0 筆淡化）、篩選列、點整列開右側檢查器（不離開）、列尾兩個目的地、
 *      回到來源那一行、只看那天、交易的「前往金流」、時間軸
 *   C. 團隊（J-12）：左樹「團隊」、今天大家的日誌（開始、行數、物件、等我回、我在等、最後更新、收工）、
 *      逾期紅色、週格點一格跳到那天那個人、右側預覽與「並排看」、本週
 *   D. 日誌 AI（J-13）：選取多行浮出一列（問 AI、留言、複製、轉成待辦、標議題、更多、N 行）；問 AI 留在日誌、
 *      右側 AI 分頁釘著那幾行；答案、引用、提案卡「建立任務／不要」；存進今天的日誌；
 *      上次停在金流助理的對話不會帶進日誌；轉成待辦、標議題真的改
 *   E. 收工（J-14）：收工時間前 30 分鐘「今天」分頁變「收工」；逾期擋住收工（停用＋原因）、寫延後理由（只能一次）；
 *      今日議題延到明天；帶到明天的預覽；確認收工寫進脈絡、收成一行；⌘K「我收工了」打開右側不是對話框；不發對外請求
 *   F. 私人日誌（J-15）：日誌左樹的「個人」入口 → 獨立個人空間；左樹、紫色「私人 · 不分享」、鎖頭與底部說明；
 *      右側只有「這頁物件｜個人 AI」（沒有公司 AI、回覆、同事欄）；回顧看不到圓展日誌；切回圓展空間
 *   G. 成員視角（J-16）：負責人日誌裡看不到的交易＝鎖頭佔位（不是已刪除）、金流統計「—（看不到）」、
 *      小提示方向相反（追蹤回覆）、物件索引不列看不到的交易
 *   H. 手機（J-17）：底部四段（我｜同事｜今天｜回覆）、一次一欄、鍵盤上方觸發字列、日期抽屜（週條、最近幾天）
 *   I. carry：journal-objects 舊 JSDoc 刪掉；那天的統計不叫「今日物件」
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { mountAll } from './operating-runtime-harness'
import { freezeClockAtNoon } from './runtime-test-wait'
// 第 41 輪：「今天」分頁的內容依幾點而變（收工前 30 分只剩收工清單，after J-14）；固定在中午量，不依跑檢查的真實時間
freezeClockAtNoon()

const args = process.argv.slice(2)
const at = args.indexOf('--runtime')
const runtimePath = at >= 0 ? pathToFileURL(path.resolve(args[at + 1])).href : undefined

let pass = 0
let fail = 0
function check(label: string, ok: unknown, detail?: unknown) {
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === undefined ? '' : '   → ' + JSON.stringify(detail).slice(0, 300)}`)
}
const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms))
const text = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()

type Row = Record<string, unknown>
type Mounted = {
  root: HTMLElement
  errors: string[]
  workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): Record<string, Array<Row & { id: string }>> }
}
type Call = { url: string; method: string; body: Record<string, unknown> | null }
const calls: Call[] = []
const g = globalThis as unknown as Record<string, unknown>

/* AI 的假伺服器：建立對話、送出一題（串流 meta → done）、提案紀錄；金流助理的舊對話只放在清單裡。 */
const SESSION = { id: 'S-J', agent: 'journal', title: '新對話', titleAuto: true, isOwner: true, archived: false, pinned: false, createdAt: new Date().toISOString() }
const CASH = { id: 'S-CASH', agent: 'cashflow', title: '九月月結', titleAuto: false, isOwner: true, archived: false, pinned: true, createdAt: new Date().toISOString() }
let answer: Row = {}
function stream(events: Array<[string, unknown]>) {
  const enc = new TextEncoder()
  return new ReadableStream({ start(c) { for (const [e, d] of events) c.enqueue(enc.encode(`event: ${e}\ndata: ${JSON.stringify(d)}\n\n`)); c.close() } })
}
g.fetch = async (url: string, init?: { method?: string; body?: string }) => {
  const method = init?.method || 'GET'
  const body = init?.body ? JSON.parse(init.body) : null
  calls.push({ url: String(url), method, body })
  const ok = (data: unknown) => ({ ok: true, status: 200, json: async () => data })
  const u = String(url)
  if (u.endsWith('/ai/sessions') && method === 'GET') return ok({ sessions: [CASH] })
  if (u.endsWith('/ai/sessions') && method === 'POST') return ok({ session: SESSION })
  if (u.includes('/ai/sessions/S-J/messages') && method === 'POST') {
    const user = { id: 'U1', role: 'user', text: body?.text, pins: body?.pins || [], citations: [], steps: [], status: 'done' }
    answer = { id: 'A1', role: 'assistant', text: '租戶隔離已經是 ⟦issue:LAND-012⟧ 的子任務；還缺「三個租戶測資」。', status: 'done', mock: true, steps: [], citations: [{ cite: 'issue:LAND-012', kind: 'object', ty: 'issue', rid: 'ISS-1', label: '工作 · develop' }], proposals: [{ id: 'P1', kind: 'task', title: '準備三個租戶測資', owner: 'lily', due: '2026-09-14', status: 'pending' }] }
    return { ok: true, status: 200, body: stream([['meta', { assistantId: 'A1', user }], ['done', { message: answer }]]), json: async () => ({}) }
  }
  if (u.includes('/ai/sessions/S-J/proposals')) {
    const m = { ...answer, proposals: [{ ...(answer.proposals as Row[])[0], status: body?.status }] }
    return ok({ message: m })
  }
  if (u.includes('/ai/sessions/S-CASH/messages')) return ok({ messages: [{ id: 'C1', role: 'assistant', text: '九月現金餘額 1,234,567', status: 'done' }], session: CASH })
  if (u.includes('/ai/usage')) return ok({})
  return ok({ version: 1 })
}

let r!: Mounted
let win!: Window & typeof globalThis
let docu!: Document
const all = (sel: string, scope?: Element | null) => Array.from((scope || r.root).querySelectorAll(sel)) as HTMLElement[]
const one = (sel: string, scope?: Element | null) => (scope || r.root).querySelector(sel) as HTMLElement | null
const click = async (el: Element | null | undefined, ms = 40) => {
  ;(el as HTMLElement | null)?.click()
  await tick(ms)
}
const key = async (k: string, init: Record<string, unknown> = {}, target?: EventTarget | null) => {
  ;(target || docu).dispatchEvent(new win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, composed: true, ...init }))
  await tick(40)
}
const pointer = async (el: Element | null | undefined) => {
  el?.dispatchEvent(new win.MouseEvent('pointerdown', { bubbles: true, cancelable: true, composed: true }))
  await tick(60)
}
const snap = () => r.workbench.snapshot()
const day = () => (text(one('#jcDate b')).match(/\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}/) || [''])[0]

async function mount(opts: { me?: 'yz' | 'lily'; database?: boolean; rhythm?: string; prepare?: (data: Row) => void; phone?: boolean; viewer?: boolean } = {}) {
  const m = (await mountAll('showcase', runtimePath, (state) => {
    // 共用帳號：可以從帳號選單「切換視角」看成員實際看得到什麼（示範帳號）
    if (opts.viewer) state.viewer = { email: 'shared@example.test', actor: 'yz', role: 'owner', canSwitchActor: true }
    if (opts.database) state.dataSource = 'database'
    if (opts.me) (state.data as Row).me = opts.me
    if (opts.rhythm) state.settings = { basic: {}, personal: { 'journal.rhythm': opts.rhythm }, org: {}, catalog: [] }
    if (opts.prepare) opts.prepare(state.data as Row)
    return state
  }, { walk: false })) as unknown as Mounted
  const w = m.root.ownerDocument.defaultView as unknown as Record<string, any>
  if (!('innerText' in w.HTMLElement.prototype)) {
    Object.defineProperty(w.HTMLElement.prototype, 'innerText', {
      configurable: true,
      get(this: HTMLElement) { return this.textContent ?? '' },
      set(this: HTMLElement, v: string) { this.textContent = v },
    })
  }
  w.Element.prototype.scrollIntoView = function () {}
  if (!w.Range.prototype.getBoundingClientRect) w.Range.prototype.getBoundingClientRect = () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0 })
  if (opts.phone) w.matchMedia = (q: string) => ({ matches: /760|1199/.test(q), media: q, addEventListener() {}, removeEventListener() {} })
  for (const k of ['NodeFilter', 'KeyboardEvent', 'MouseEvent', 'Range', 'ReadableStream']) if (!g[k] && w[k]) g[k] = w[k]
  g.innerHeight = 900
  g.innerWidth = opts.phone ? 375 : 1440
  m.workbench.navigate('journal', 0)
  await tick(60)
  r = m
  win = m.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
  docu = m.root.ownerDocument
  return m
}
const dayAdd = (d: string, n: number) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }

/* 議題與任務（任務視圖）：Lily 提出結論、等宇星決定的那一筆；逾期的任務；已結案的議題。 */
function seedAgenda(data: Row) {
  const docs = (data.docObjects as Row[] | undefined) || ((data.docObjects = []) as Row[])
  const ag = (id: string, title: string, author: string, extra: Row) => ({
    id, type: 'agenda', subType: 'agenda', title, titleAuto: false, day: '2026-09-11', author, space: 'team', collapsed: true, createdAt: Date.now(), updatedAt: Date.now(),
    secs: [{ title: '內容', blocks: [{ id: id + '-b1', t: 'p', ind: 0, text: title }] }, { title: '結論', blocks: [{ id: id + '-c1', t: 'p', ind: 0, text: '' }] }],
    agenda: { due: '', bornDay: '2026-09-11', carried: [], doneAt: 0, watcher: '', msgs: [], files: [], fileIds: [], issueId: '', owner: '', ...extra },
  })
  docs.push(ag('AG-PROP', '會計 SSOT 價格表', 'yz', { due: '2026-09-17', proposal: { by: 'lily', at: Date.now(), text: '先不帶價格表，週四只談範圍。', seenAt: 0 } }))
  docs.push(ag('AG-OVER', '燈具廠商報價', 'yz', { owner: 'lily', due: '2026-09-11' }))
  docs.push(ag('AG-DONE', '企業 QA 報名放哪', 'yz', { doneAt: Date.now() - 864e5, concBy: 'yz', closedBy: 'yz' }))
}

/* ================================================================== */
/* A. 回顧                                                              */
/* ================================================================== */
await mount({ prepare: seedAgenda })
const DAY = text(one('#jcDate b')).split(' ')[0]
const md = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`
r.workbench.navigate('journal', 1)
await tick(60)
check('A 分頁列收起，標題列是「日誌 › 回顧」', !!one('#tabs.js-hide') && text(one('.js-crumb')) === '› 回顧')
// assert-change: 第 41 輪（PLN-077 #66、after J-10～J-12）回顧／物件索引／團隊的標題列不放日期列；期間由篩選與「那天」預覽決定
check('A 標題列沒有日期列（after J-10）：期間看篩選', !one('#jcDate') && !!one('[data-jr-span]'))
check('A 視圖在標題列右邊：雙軌（預設）｜敘事流｜任務', all('[data-js-view]').map((b) => text(b)).join() === '雙軌,敘事流,任務' && one('[data-js-view="dual"]')?.classList.contains('on'))
check('A 保存狀態在標題列（示範環境照實說原型模式）', /原型模式/.test(text(one('.js-hr .jr-sync'))))
check('A 左樹：回顧亮起、物件索引帶數字、團隊、個人入口', !!one('.jd-tree [data-jd-tree="review"].on') && /\d+/.test(text(one('.jd-tree [data-jd-tree="index"] em'))) && !!one('.jd-tree [data-jd-tree="team"]') && !!one('.jd-tree [data-jd-tree="private"]'))
const rows = () => all('[data-jr-tbl="dual"] tr.jr-row')
check('A 雙軌：近 14 天一天一列', rows().length === 14, rows().length)
check('A 每列兩人各一格', rows().every((tr) => tr.querySelectorAll('td.jr-c').length === 2))
check('A 沒寫的那天顯示「沒有寫」', rows().some((tr) => /沒有寫/.test(text(tr))))
check('A 第一個物件膠囊與摘要', !!one('[data-jr-tbl="dual"] tr.jr-row .jr-ob .chip') && !!one('[data-jr-tbl="dual"] tr.jr-row .jr-l'))
check('A 選中那一列（今天）有「到這一天」', !!one(`tr.jr-row.on[data-jr-day="${DAY}"] [data-jr-go]`))
check('A 右側「那天」：唯讀預覽兩人', text(one('#jsSide .jd-stab.on')) === '那天' && /唯讀預覽/.test(text(one('#jsSide'))) && all('#jsSide [data-jr-pv]').length === 2)
const ydDay = rows().map((tr) => tr.getAttribute('data-jr-day') || '').find((d) => d !== DAY && !/沒有寫.*沒有寫/.test(text(one(`tr.jr-row[data-jr-day="${d}"]`)))) || dayAdd(DAY, -1)
await click(one(`tr.jr-row[data-jr-day="${ydDay}"]`))
// assert-change: 第 41 輪（#66）這三頁沒有日期列；「跟著換」改看右側那天的預覽
check('A 點一列：選中、右側換成那天', !!one(`tr.jr-row.on[data-jr-day="${ydDay}"]`) && !one('#jcDate') && text(one('#jsSide .js-src')).startsWith(md(ydDay)), [text(one('#jsSide .js-src'))])
check('A 點列不離開回顧', text(one('.js-crumb')) === '› 回顧')
await click(one('[data-jr-obj]'))
check('A 有物件：只剩有物件的日子', rows().length > 0 && rows().length < 14 && rows().every((tr) => !!tr.querySelector('.jr-ob')), rows().length)
await click(one('[data-jr-obj]'))
const q = one('[data-jr-q]') as HTMLInputElement | null
if (q) { q.value = '補光燈'; q.dispatchEvent(new win.Event('input', { bubbles: true })) }
await tick()
check('A 搜尋內文：只剩寫到「補光燈」的那幾天', rows().length >= 1 && rows().length < 14, rows().length)
const q2 = one('[data-jr-q]') as HTMLInputElement | null
if (q2) { q2.value = ''; q2.dispatchEvent(new win.Event('input', { bubbles: true })) }
await tick()
await click(one('[data-jr-span="7"]'))
// assert-change: Owner #58（PLN-077 §5.1，第 38 輪 A5）回顧「本週」由近 7 天改成日曆週（週一～週日）；還沒到的日子不列，所以是週一到今天
const wkN = ((new Date(DAY + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1
const wkRows = rows().map((tr) => tr.getAttribute('data-jr-day'))
check('A 本週（日曆週）：週一到今天，新的在上', wkRows.length === wkN && wkRows[0] === DAY && wkRows[wkRows.length - 1] === dayAdd(DAY, -(wkN - 1)) && new Date(wkRows[wkRows.length - 1] + 'T00:00:00Z').getUTCDay() === 1, [wkRows, wkN])
await click(one('[data-jr-span="14"]'))
await click(one('[data-jr-mem]'))
await click(one('[data-jr-who="lily"]'))
check('A 成員：只看 Lily → 每列一格', rows().every((tr) => tr.querySelectorAll('td.jr-c').length === 1) && /Lily/.test(text(one('[data-jr-tbl="dual"] thead'))))
await click(one('[data-jr-mem]'))
await click(one('[data-jr-who="all"]'))
await click(one('#jsSide [data-jr-goto]'), 60)
check('A 到這一天：回到「今天」分頁的那一天（可補記）', text(one('#tabs .tab.on')) === '今天' && day() === ydDay && !!one('#doc'), [text(one('#tabs .tab.on')), day()])
check('I 那天的統計不叫「今日物件」（第 6 輪 carry）', /那天物件/.test(text(one('#jdSide .jc-stats'))) && !/今日物件/.test(text(one('#jdSide .jc-stats'))), text(one('#jdSide .jc-stats')))
await click(one('#jcDate .jc-today'))
r.workbench.navigate('journal', 1)
await tick(60)
await click(one('[data-js-view="flow"]'))
check('A 敘事流：每天完整唯讀內容，每人一個「到這一天」', one('#inner [data-jr-page]')?.getAttribute('data-jr-page') === 'flow' && all('.jr-entry').length > 0 && all('.jr-entry .btn.sm').every((b) => /到這一天/.test(text(b))))
await click(one('[data-js-view="task"]'))
check('A 任務：統計（議題／任務、已結案、逾期任務、未排期）', /3\s*議題 \/ 任務/.test(text(one('.jr-kpi'))) && /1\s*已結案/.test(text(one('.jr-kpi'))) && /1\s*逾期任務/.test(text(one('.jr-kpi'))), text(one('.jr-kpi')))
check('A 任務：分組表（逾期與開放、已結案）與欄位', /逾期與開放/.test(text(one('[data-jr-tbl="task"]'))) && /已結案/.test(text(one('[data-jr-tbl="task"]'))) && /標題型別負責到期狀態結論來源/.test(text(one('[data-jr-tbl="task"] thead')).replace(/\s/g, '')))
check('A 任務：提出的結論顯示在結論欄', /Lily 提出：先不帶價格表/.test(text(one('[data-jr-task="AG-PROP"]'))))
check('A 任務：逾期的到期日標紅', !!one('[data-jr-task="AG-OVER"] .jr-bad'))
await click(one('[data-jr-task="AG-PROP"]'))
check('A 任務檢查器：欄位與結論（提案）', text(one('#jsSide .jd-stab.on')) === '檢查器' && /結論（提案）/.test(text(one('#jsSide'))) && /建立者/.test(text(one('#jsSide'))))
const accept = all('#jsSide button').find((b) => /同意並結案/.test(text(b)))
check('A 建立者看到「同意並結案」「繼續討論」', !!accept && all('#jsSide button').some((b) => /繼續討論/.test(text(b))))
await click(accept, 60)
const agProp = (snap().docObjects || []).find((d) => d.id === 'AG-PROP') as Row | undefined
check('A 同意並結案：真的結案、結論由 Lily 撰寫', !!(agProp?.agenda as Row | undefined)?.doneAt && (agProp?.agenda as Row).concBy === 'lily')
check('A 結案後移到「已結案」那一組', /已結案/.test(text(one('[data-jr-task="AG-PROP"]')) || '') || all('[data-jr-tbl="task"] tr').findIndex((tr) => tr.getAttribute('data-jr-task') === 'AG-PROP') > all('[data-jr-tbl="task"] tr.ssot-g').map((tr) => all('[data-jr-tbl="task"] tr').indexOf(tr)).pop()!)
await click(one('[data-js-view="dual"]'))

/* ================================================================== */
/* B. 物件索引                                                          */
/* ================================================================== */
r.workbench.navigate('journal', 2)
await tick(60)
check('B 標題列「日誌 › 物件索引」、視圖表格｜時間軸', text(one('.js-crumb')) === '› 物件索引' && all('[data-js-view]').map((b) => text(b)).join() === '表格,時間軸')
check('B 型別 facet：全部 N、0 筆淡化', /全部\s*\d+/.test(text(one('[data-oi-type=""]'))) && all('[data-oi-type].zero').length > 0 && all('[data-oi-type].zero').every((b) => /0$/.test(text(b))))
check('B 篩選列：僅日誌誕生、只看那天、排序、搜尋', !!one('[data-oi-jrnl]') && /只看 9\/12/.test(text(one('[data-oi-day]'))) && !!one('[data-oi-sort]') && !!one('#oiQ'))
const firstRow = one('[data-oi-row]')
check('B 預設選中第一列、右側檢查器是它', !!firstRow?.classList.contains('on') && one('[data-oi-insp-id]')?.getAttribute('data-oi-insp-id') === firstRow?.getAttribute('data-oi-row'))
const txnRow = all('[data-oi-row]').find((tr) => /交易/.test(text(tr.querySelector('td'))))
await click(txnRow)
check('B 點整列：右側檢查器換成那一筆，不離開索引', one('[data-oi-insp-id]')?.getAttribute('data-oi-insp-id') === txnRow?.getAttribute('data-oi-row') && text(one('.js-crumb')) === '› 物件索引')
check('B 交易：檢查器有金額欄與「前往金流」', /金額/.test(text(one('#jsSide'))) && text(one('[data-oi-insp="open"]')) === '前往金流')
check('B 列尾兩個目的地：回到來源那一行、開物件', all('[data-oi-row]').some((tr) => !!tr.querySelector('[data-oi-act="src"]') && !!tr.querySelector('[data-oi-act="open"]')))
const srcBtn = all('button.oi-src').find((b) => /L\d+/.test(text(b)))
check('B 來源日誌：日期、誰、第幾行', !!srcBtn && /\d+\/\d+ \S+ L\d+/.test(text(srcBtn)), text(srcBtn))
await click(one('[data-oi-day]'))
const dayRows = all('[data-oi-row]')
check('B 只看那天：只剩 9/12 誕生的', dayRows.length > 0 && all('button.oi-src').every((b) => /^9\/12/.test(text(b))), dayRows.length)
await click(one('[data-oi-day]'))
const withSrc = all('[data-oi-row]').find((tr) => !!tr.querySelector('[data-oi-act="src"]'))
await click(withSrc)
await click(one('[data-oi-insp="src"]'), 80)
check('B 檢查器主按鈕「回到來源那一行」：回到那一天、上方來源條', text(one('#tabs .tab.on')) === '今天' && /從「物件索引」跳來/.test(text(one('.jd-from'))))
r.workbench.navigate('journal', 2)
await tick(60)
await click(one('[data-js-view="timeline"]'))
check('B 時間軸視圖', !!one('.oi-tl') && one('#inner [data-oi-page]')?.getAttribute('data-oi-page') === 'timeline')
await click(one('[data-js-view="table"]'))

/* ================================================================== */
/* C. 團隊                                                              */
/* ================================================================== */
r.workbench.navigate('journal', 0)
await tick(60)
if (one('#jcDate .jc-today')) await click(one('#jcDate .jc-today'))
r.workbench.navigate('journal', 3)
await tick(60)
await click(one('.jd-tree [data-jd-tree="team"]'), 60)
check('C 左樹「團隊」→ 今天大家的日誌', text(one('.js-crumb')) === '› 團隊' && /今天大家的日誌/.test(text(one('#inner .js-h'))))
const teamHead = text(one('.js-team-tbl thead')).replace(/\s/g, '')
check('C 表：成員、開始、行數、物件、等我回、我在等、最後更新、收工', teamHead === '成員開始行數物件等我回我在等最後更新收工', teamHead)
check('C 一人一列', all('[data-js-member]').length === 2)
check('C 開始時間（今日脈絡）', /09:12/.test(text(one('[data-js-member="yz"]'))) && /09:40/.test(text(one('[data-js-member="lily"]'))))
check('C 逾期的回覆數字是紅色', !!one('[data-js-member="yz"] [data-js-req="to"].bad'), text(one('[data-js-member="yz"]')))
check('C 列尾：自己是「你」、同事是「並排看」', /你/.test(text(one('[data-js-member="yz"] td:last-child'))) && !!one('[data-js-member="lily"] [data-js-side-by]'))
check('C 右側預覽：同事那天（唯讀）與「並排看」', text(one('#jsSide .jd-stab.on')) === '預覽' && /Lily · 今天 · 唯讀/.test(text(one('#jsSide .js-src'))) && /並排看 Lily/.test(text(one('[data-js-sbs]'))))
check('C 這週格：每人 7 格', all('[data-js-cell^="yz:"]').length === 7 && all('[data-js-cell^="lily:"]').length === 7)
await click(one('[data-js-view="week"]'))
check('C 本週：這週大家的日誌、寫了幾天', /這週大家的日誌/.test(text(one('#inner .js-h'))) && /寫了幾天/.test(text(one('.js-team-tbl thead'))))
await click(one('[data-js-view="day"]'))
const lilyCell = all('[data-js-cell^="lily:"]').find((b) => b.classList.contains('has') && !b.getAttribute('data-js-cell')!.endsWith(DAY)) || one(`[data-js-cell="lily:${DAY}"]`)
const cellDay = (lilyCell?.getAttribute('data-js-cell') || '').split(':')[1]
await click(lilyCell, 60)
check('C 點一格：跳到那一天、並排那個人', text(one('#tabs .tab.on')) === '今天' && day() === cellDay && one('#jcPeer')?.getAttribute('data-author') === 'lily', [day(), cellDay])
await click(one('#jcDate .jc-today'))
r.workbench.navigate('journal', 3)
await tick(60)
await click(one('[data-js-sbs]'), 60)
check('C 並排看：回到今天、同事欄是 Lily', text(one('#tabs .tab.on')) === '今天' && one('#jcPeer')?.getAttribute('data-author') === 'lily')
r.workbench.destroy()

/* ================================================================== */
/* D. 日誌 AI（database 模式，假的 AI 伺服器）                           */
/* ================================================================== */
await mount({ database: true })
check('D 右側面板多一個「AI」分頁', !!one('#jdSide [data-jd-stab="ai"]'))
calls.length = 0
await click(one('#jdSide [data-jd-stab="ai"]'), 80)
check('D 打開 AI 分頁：日誌助理、讀得到什麼', /日誌助理 · 讀：日誌、物件、專案、決策/.test(text(one('#jdSide [data-jd-pane="ai"]'))))
check('D 上次停在金流助理的對話不會帶進日誌（不讀它的訊息）', !calls.some((c) => c.url.includes('S-CASH')) && !/1,234,567/.test(text(one('#jdSide'))), calls.map((c) => c.url))
await click(one('#jdSide [data-jd-stab="today"]'))
const lines = all('#doc > .eb[data-t="p"] > .eb-tx[data-id], #doc > .eb[data-t="todo"] > .eb-tx[data-id]').filter((el) => text(el))
const firstLine = lines[0]
firstLine?.focus()
const range = docu.createRange()
if (firstLine) range.selectNodeContents(firstLine)
const sel = docu.getSelection()!
sel.removeAllRanges()
sel.addRange(range)
await key('a', { metaKey: true }, firstLine)
const bar = one('#jsSelBar.on')
check('D 選取多行：浮動列（問 AI、留言、複製、轉成待辦、標議題、更多、N 行）', !!bar && ['ai', 'comment', 'copy', 'todo', 'issue', 'more'].every((k) => !!one(`#jsSelBar [data-js-sel="${k}"]`)) && /\d+ 行/.test(text(one('#jsSelBar .js-sel-n'))), text(bar))
await pointer(one('#jsSelBar [data-js-sel="ai"]'))
check('D 問 AI：留在日誌，右側換到 AI 分頁', text(one('#wbName')) === '日誌' && text(one('#jdSide .jd-stab.on')) === 'AI')
check('D 釘著選的那幾行（誰、哪天、第幾行）', /釘了 \d+ 行 · 宇星 9\/12 L\d+(–L\d+)?/.test(text(one('#jdSide [data-js-pin]'))), text(one('#jdSide [data-js-pin]')))
const input = one('#jdSide #jaInput') as HTMLTextAreaElement | null
if (input) { input.value = '這三行有沒有已經在專案裡的工作？還缺什麼？'; input.dispatchEvent(new win.Event('input', { bubbles: true })) }
await key('Enter', {}, input)
await tick(200)
check('D 送出走原本的 AI 路徑（建立對話、送出問題，帶著釘的行）', calls.some((c) => c.method === 'POST' && c.url.endsWith('/ai/sessions')) && calls.some((c) => c.url.includes('/S-J/messages') && Array.isArray(c.body?.pins) && (c.body!.pins as Row[]).some((p) => p.ty === 'line')))
check('D 答案在右側，旁邊就是原文（畫布還在）', /還缺「三個租戶測資」/.test(text(one('#jdSide [data-jd-pane="ai"] .ja-ans'))) && !!one('#doc'))
const prop = one('#jdSide [data-prop]')
check('D 提案卡：建立任務＋不要（人按了才寫）', !!prop && /建立任務/.test(text(prop)) && /不要/.test(text(prop)))
check('D 存進今天的日誌、複製', all('#jdSide button').some((b) => /存進今天的日誌/.test(text(b))) && all('#jdSide button').some((b) => /複製/.test(text(b))))
await click(all('#jdSide [data-prop] button').find((b) => text(b) === '不要'), 120)
check('D 按「不要」：記回對話、卡片收成一行', calls.some((c) => c.url.includes('/proposals') && c.body?.status === 'dismissed') && /略過了任務/.test(text(one('#jdSide'))))
await click(all('#jdSide button').find((b) => /存進今天的日誌/.test(text(b))), 80)
const yzToday = ((snap().journal || []) as Array<Row & { blocks?: Row[] }>).find((d) => d.id === DAY)
const saved = (yzToday?.blocks as Row[] | undefined) || (one('#doc') ? all('#doc .eb-tx').map((e) => ({ text: text(e) })) : [])
check('D 存進今天的日誌：標明是 AI 回答的一行＋引言', saved.some((b) => /^AI 回答/.test(String(b.text || ''))), saved.slice(-4))
check('D 有「在 AI 模組開啟」給完整功能', !!one('#jdSide [data-js-ai-full]'))
// 轉成待辦、標議題
const lines2 = all('#doc > .eb[data-t="p"] > .eb-tx[data-id]').filter((el) => text(el) && !/^AI 回答/.test(text(el)))
const a1 = lines2[lines2.length - 2], a2 = lines2[lines2.length - 1]
const ids = [a1?.getAttribute('data-id'), a2?.getAttribute('data-id')]
a1?.focus()
const rg = docu.createRange(); if (a1) rg.selectNodeContents(a1); sel.removeAllRanges(); sel.addRange(rg)
await key('a', { metaKey: true }, a1)
await pointer(one('#jsSelBar [data-js-sel="issue"]'))
const ti = (snap().todayIssues || []) as Row[]
check('D 標議題：選的行變成今日議題', ti.length > 0 && ti.some((t) => /.+/.test(String(t.text))))
r.workbench.destroy()

/* ================================================================== */
/* E. 收工                                                              */
/* ================================================================== */
await mount({ rhythm: JSON.stringify({ close: { t: '00:20' } }) })
calls.length = 0
check('E 收工前 30 分鐘：「今天」分頁變「收工」', text(one('#jdSide [data-jd-stab="today"]')) === '收工')
const closeBox = one('#jdSide [data-js-close]')
check('E 收工檢查在右側（不是對話框）', !!closeBox && !one('#modalWrap.on'))
check('E 收工前，還有 N 件事', /收工前，還有 \d+ 件事/.test(text(closeBox)))
check('E 逾期擋住收工：現在回覆、寫延後理由', !!one('[data-js-close-reply="REQ-DEMO-1"]') && !!one('[data-js-close-defer="REQ-DEMO-1"]') && /擋住收工/.test(text(one('[data-js-close-row="late"]'))))
check('E 有逾期時確認收工停用、寫原因', (one('[data-js-confirm-close]') as HTMLButtonElement | null)?.disabled === true && /先處理 1 件逾期/.test(text(one('[data-js-close-why]'))))
check('E 帶到明天的預覽', /帶到明天的預覽/.test(text(closeBox)))
await click(one('[data-js-close-defer="REQ-DEMO-1"]'))
const defer = one('[data-rq-defer="REQ-DEMO-1"]') as HTMLInputElement | null
if (defer) { defer.value = '等廠商報價'; defer.dispatchEvent(new win.Event('input', { bubbles: true })) }
await key('Enter', {}, defer)
const req = ((snap().requests || []) as Row[]).find((x) => x.id === 'REQ-DEMO-1')
check('E 延後理由寫進請求（只能延一次）', req?.deferReason === '等廠商報價' && /已延後：等廠商報價/.test(text(one('#jdSide'))))
check('E 處理完逾期，確認收工可以按', (one('[data-js-confirm-close]') as HTMLButtonElement | null)?.disabled === false)
const todayRow = one('[data-js-close-row="today"]')
if (todayRow) {
  await click(all('button', todayRow).find((b) => text(b) === '延到明天'))
  check('E 今日議題延到明天', !((snap().todayIssues || []) as Row[]).some((t) => t.day === DAY && !t.doneAt && t.author === 'yz'))
} else check('E 今日議題延到明天（示例資料沒有今日議題）', true)
await click(one('[data-js-confirm-close]'), 80)
const closeLog = ((snap().dayLogs || []) as Row[]).find((x) => x.kind === 'close' && x.w === 'yz' && x.day === DAY)
check('E 確認收工：收工時刻寫進今日脈絡（kind=close）', !!closeLog)
check('E 收工後收成一行「已於 HH:MM 收工 · 再檢查一次」', /已於 \d{2}:\d{2} 收工/.test(text(one('#jdSide [data-js-closed]'))) && text(one('#jdSide [data-jd-stab="today"]')) === '今天')
check('E 收工不發任何對外請求（LINE／Email）', !calls.some((c) => /line|mail|notify|push/i.test(c.url)), calls.map((c) => c.url))
r.workbench.destroy()
await mount()
const cmdk = async (qq: string) => {
  ;(docu.activeElement as HTMLElement | null)?.blur?.()
  await key('k', { ctrlKey: true })
  const box = one('#cmdkInput') as HTMLInputElement | null
  if (box) { box.value = qq; box.dispatchEvent(new win.Event('input', { bubbles: true })) }
  await tick()
  await key('Enter', {}, box || docu)
}
await cmdk('我收工了')
await tick(60)
check('E ⌘K「我收工了」：在日誌打開右側的收工分頁，不是蓋住日誌的對話框', text(one('#jdSide [data-jd-stab="today"]')) === '收工' && !!one('#jdSide [data-js-close]') && !one('#modalWrap.on'))
r.workbench.destroy()

/* ================================================================== */
/* F. 私人日誌                                                          */
/* ================================================================== */
await mount()
const teamText = text(one('#jcPeer')) + text(one('#doc'))
r.workbench.navigate('journal', 1)
await tick(60)
await click(one('.jd-tree [data-jd-tree="private"]'), 80)
check('F 日誌左樹「個人 › 私人日誌」→ 獨立個人空間', r.root.dataset.space === 'personal')
check('F 個人空間左樹：私人日誌、回顧、物件索引、個人 AI、工作 /work、文件、切回圓展空間', /個人空間 · 只有你看得到/.test(text(one('.js-priv-tree'))) && ['journal', 'review', 'index', 'pai', 'work', 'files', 'team-space'].every((k) => !!one(`.js-priv-tree [data-js-tree="${k}"]`)))
check('F 日期列旁紫色「私人 · 不分享」', /私人 · 不分享/.test(text(one('.js-private'))) && !!one('#jcDate'))
check('F 畫布：鎖頭、底部說明，沒有同事欄與回覆追蹤', !!one('[data-js-private] .js-lockic') && /只有你讀得到/.test(text(one('[data-js-priv-note]'))) && !one('#jcPeer') && !one('#jdSide'))
check('F 右側只有「這頁物件｜個人 AI」（沒有公司 AI）', all('#jsSide [data-js-stab]').map((b) => b.getAttribute('data-js-stab')).join() === 'main,pai' && text(one('#jsSide .jd-stab.on')) === '這頁物件')
const pline = one('#doc .eb-tx[data-id]')
if (pline) { pline.focus(); pline.textContent = '只寫給自己的一行'; pline.dispatchEvent(new win.Event('input', { bubbles: true })) }
await tick(60)
await click(one('.js-priv-tree [data-js-tree="review"]'), 60)
const privReview = text(one('#inner'))
check('F 私人回顧看得到自己寫的、看不到圓展日誌', /只寫給自己的一行/.test(privReview) && !/Standup：介面收斂草稿完成/.test(privReview) && !teamText.split(' ').slice(0, 1).every(() => /lily/i.test(privReview)), privReview.slice(0, 120))
await click(one('.js-priv-tree [data-js-tree="pai"]'), 60)
check('F 個人 AI 在右側分頁（示範環境照實說沒有接上）', text(one('#jsSide .jd-stab.on')) === '個人 AI' && /個人 AI · 只讀你的私人資料/.test(text(one('#jsSide'))))
await click(one('.js-priv-tree [data-js-tree="team-space"]'), 80)
check('F 切回圓展空間', r.root.dataset.space === 'team' && !!one('#jdSide'))
const teamBook = ((snap().journal || []) as Row[])
check('F 私人日誌的字沒有寫進圓展日誌', !JSON.stringify(teamBook).includes('只寫給自己的一行'))
r.workbench.destroy()
await mount({ database: true })
await click(one('.jd-tree-b'))
await click(one('.jd-tree [data-jd-tree="pai"]'), 80)
// assert-change: 第 35 輪 A-15（Owner #27）個人 AI 改存伺服器——「只存在這個瀏覽器最多 80 則」已不是事實，換成「存在伺服器 · 只有你看得到」；仍斷言對話串與輸入框，另加不得再寫只存在瀏覽器、要有開完整對話
check('F 個人 AI（正式環境）：對話串、輸入框、存在伺服器只有你看得到、能開完整對話', r.root.dataset.space === 'personal' && !!one('#jsSide #paiThread') && !!one('#jsSide #paiInput') && /存在伺服器 · 只有你看得到/.test(text(one('#jsSide'))) && !/只存在這個瀏覽器/.test(text(one('#jsSide'))) && !!one('#jsSide [data-pai-full]'))
r.workbench.destroy()

/* ================================================================== */
/* G. 成員視角（Lily）                                                  */
/* ================================================================== */
await mount({ viewer: true })
await click(one('#userBtn'), 80)
// 第 24 輪 G-06：帳號選單這一項改叫「用 Lily 的視角看」（共用帳號限定）
await click(all('.acct-i').find((b) => /切換視角|的視角看/.test(text(b))), 80)
r.workbench.navigate('journal', 0)
await tick(60)
const peer = one('#jcPeer')
check('G 成員：自己的畫布可寫、負責人唯讀並排', one('#jcMine')?.getAttribute('data-author') === 'lily' && peer?.getAttribute('data-author') === 'yz')
check('G 看不到的交易：鎖頭佔位「交易 · 你沒有權限看這筆（公司層級）」', !!one('#jcPeer [data-js-deny]') && /交易 · 你沒有權限看這筆（公司層級）/.test(text(one('#jcPeer [data-js-deny]'))))
check('G 不再顯示「已刪除」', !/已刪除/.test(text(peer)))
check('G 金流統計顯示「—（看不到）」', /金流（看不到）/.test(text(one('#jdSide .jc-stats'))), text(one('#jdSide .jc-stats')))
check('G 小提示方向相反：你問的逾期 → 追蹤回覆', text(one('#jdSide [data-jd-tip-main]')) === '追蹤回覆', text(one('#jdSide [data-jd-tip-main]')))
r.workbench.navigate('journal', 2)
await tick(60)
const txnFacet = text(one('[data-oi-type="txn"]'))
const all3 = (snap().txns || []) as Row[]
check('G 物件索引不列看不到的交易', Number((txnFacet.match(/(\d+)$/) || [])[1] || 0) < all3.length, [txnFacet, all3.length])
r.workbench.destroy()

/* ================================================================== */
/* H. 手機（375 寬）                                                    */
/* ================================================================== */
await mount({ phone: true })
r.workbench.navigate('journal', 0)
await tick(60)
check('H 底部四段：我｜同事｜今天｜回覆', all('[data-js-mnav] [data-js-mob]').map((b) => text(b).replace(/\s*\d+$/, '')).join() === '我,Lily,今天,回覆')
check('H 預設「我」：一次一欄（畫布）', one('.jc.jd')?.getAttribute('data-js-mob') === 'me' && one('.js-mbar')?.getAttribute('data-mob') === 'me')
check('H 鍵盤上方觸發字列：# @ ?@ ! / 附件', all('[data-js-mkeys] [data-js-key]').map((b) => b.getAttribute('data-js-key')).join() === '#,@,?@,!,/,file')
check('H 回覆有紅點（逾期合併進來）', !!one('[data-js-mob="reply"] em.warn'))
await click(one('[data-js-mob="peer"]'), 60)
check('H 換到 Lily：同事唯讀在右側面板、畫布收起', one('.jc.jd')?.getAttribute('data-js-mob') === 'peer' && !!one('#jdSide [data-jd-pane="peer"]:not([hidden]) #jcPeer'))
await click(one('[data-js-mob="reply"]'), 60)
check('H 回覆：回覆分頁', one('.jc.jd')?.getAttribute('data-js-mob') === 'reply' && !!one('#jdSide [data-jd-pane="reply"]:not([hidden])'))
await click(one('[data-js-mob="me"]'), 60)
const mline = all('#doc .eb-tx[data-id]').find((el) => !text(el)) || one('#doc .eb-tx[data-id]')
mline?.focus()
const mr = docu.createRange(); if (mline) { mr.selectNodeContents(mline); mr.collapse(false) } sel.removeAllRanges(); sel.addRange(mr)
const before = text(mline)
await click(one('[data-js-key="@"]'), 60)
check('H 點 @：插在游標那一行', text(one(`#doc .eb-tx[data-id="${mline?.getAttribute('data-id')}"]`)).endsWith('@') && text(one(`#doc .eb-tx[data-id="${mline?.getAttribute('data-id')}"]`)).length === before.length + 1, text(one(`#doc .eb-tx[data-id="${mline?.getAttribute('data-id')}"]`)))
await key('Escape')
await click(one('#jcDate .jc-dp-btn'), 60)
check('H 日期抽屜：跳到哪一天、週條、最近幾天、回到今天', /跳到哪一天/.test(text(one('#jcPicker'))) && all('#jcPicker [data-js-wday]').length === 7 && all('#jcPicker .js-recent').length === 3 && !!one('#jcPicker [data-jd-jump]'))
await click(one('#jcPicker [data-js-wday]'), 60)
check('H 週條點一天就換日', day() === dayAdd(DAY, -3), day())
r.workbench.destroy()

/* ================================================================== */
/* K. 版面（jsdom 能驗的那一半）：手機日期抽屜擺進可視範圍、右側面板不壓扁內容 */
/* ================================================================== */
await mount({ phone: true })
await click(one('#jcDate .jc-dp-btn'), 60)
const placed = (one('#jcPicker')?.dataset.jsPlaced || '').split(',').map(Number)
check('K 手機日期抽屜：算過位置，上下緣都在可視範圍內', placed.length === 2 && placed[0] >= 0 && placed[1] <= (win.innerHeight || 0) && placed[1] > placed[0], [placed, win.innerHeight])
check('K 手機日期抽屜：內部可捲（max-height 有給）', /px/.test((one('#jcPicker') as HTMLElement | null)?.style.getPropertyValue('max-height') || ''))
r.workbench.destroy()
const shellCss = fs.readFileSync(path.resolve('src/components/yuanzhan/v5/journal-shell.css'), 'utf8')
check('K 右側面板的內容不被壓扁（不再有 .js-side-b .doc{min-height:0}，子元素 flex-shrink:0）', !/\.js-side-b \.doc\{min-height:0\}/.test(shellCss) && /\.js-side-b>\*\{flex-shrink:0\}/.test(shellCss))

/* ================================================================== */
/* L. 版面（真的瀏覽器）：JOURNAL_LAYOUT_URL＝已同步的示範站時才跑      */
/*    例：JOURNAL_LAYOUT_URL=http://127.0.0.1:3013/company/operating      */
/* ================================================================== */
const layoutUrl = process.env.JOURNAL_LAYOUT_URL || ''
if (!layoutUrl) console.log('SKIP  L 真的瀏覽器版面（沒有給 JOURNAL_LAYOUT_URL）')
else {
  const { chromium } = await import('playwright')
  const chrome = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => fs.existsSync(p))
  const browser = await chromium.launch(chrome ? { executablePath: chrome } : {})
  /** 在 shadow root 裡找元素，回傳它中心點上最上層的元素是不是它自己（或它裡面的東西）、以及是否在視窗內。 */
  const hitScript = (sel: string, textRe?: string) => `(() => {
    const host = [...document.querySelectorAll('*')].find((e) => e.shadowRoot); const sr = host.shadowRoot
    const list = [...sr.querySelectorAll(${JSON.stringify(sel)})].filter((e) => ${textRe ? `new RegExp(${JSON.stringify(textRe)}).test(e.textContent || '')` : 'true'})
    const el = list[0]; if (!el) return { found: false }
    el.scrollIntoView({ block: 'nearest' })
    const b = el.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2
    const hit = sr.elementFromPoint(x, y)
    return { found: true, inView: b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth, hitsSelf: !!hit && (hit === el || el.contains(hit)), box: [Math.round(b.top), Math.round(b.bottom)], hit: hit ? hit.tagName + '.' + String(hit.className).slice(0, 30) : null }
  })()`
  const sr = (js: string) => `(() => { const host = [...document.querySelectorAll('*')].find((e) => e.shadowRoot); const sr = host.shadowRoot; ${js} })()`
  for (const [w, h] of [[1440, 900], [1180, 820], [1024, 768], [820, 1000]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h } })
    await page.goto(layoutUrl, { waitUntil: 'networkidle' })
    await page.waitForTimeout(1200)
    await page.evaluate(sr(`sr.querySelector('#tabs .tab:nth-child(4)').click()`))
    await page.waitForTimeout(500)
    await page.evaluate(sr(`sr.querySelector('[data-js-member="yz"]').click()`))
    await page.waitForTimeout(500)
    const own = await page.evaluate(hitScript('#jsSide .js-foot .btn.pri')) as Row
    const rev = await page.evaluate(hitScript('#jsSide [data-js-review]')) as Row
    check(`L ${w} 寬 團隊預覽（點自己那列）：主按鈕沒被文字蓋住`, own.found && own.hitsSelf, own)
    check(`L ${w} 寬 團隊預覽（點自己那列）：「只看…的回顧」沒被蓋住`, rev.found && rev.hitsSelf, rev)
    await page.evaluate(sr(`sr.querySelector('[data-js-member="lily"]').click()`))
    await page.waitForTimeout(400)
    const sbs = await page.evaluate(hitScript('#jsSide [data-js-sbs]')) as Row
    check(`L ${w} 寬 團隊預覽（同事）：「並排看」沒被蓋住`, sbs.found && sbs.hitsSelf, sbs)
    await page.evaluate(sr(`sr.querySelector('#jcDate .jc-dp-btn').click()`))
    await page.waitForTimeout(400)
    for (const [label, sel, re] of [['跳到輸入框', '#jcPicker [data-jd-jump]', ''], ['今天', '#jcPicker .jc-dp-f .btn', '今天'], ['關閉', '#jcPicker .jc-dp-f .btn', '關閉']] as const) {
      const hit = await page.evaluate(hitScript(sel, re || undefined)) as Row
      check(`L ${w} 寬 日期選擇：「${label}」在視窗內、點得到`, hit.found && hit.inView && hit.hitsSelf, hit)
    }
    await page.close()
  }
  // 成員視角：團隊預設預覽負責人
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await page.goto(layoutUrl, { waitUntil: 'networkidle' })
    await page.waitForTimeout(1200)
    await page.evaluate(sr(`sr.querySelector('#userBtn').click()`))
    await page.waitForTimeout(300)
    await page.evaluate(sr(`const b = [...sr.querySelectorAll('.acct-i')].find((x) => /切換視角/.test(x.textContent)); if (b) b.click()`))
    await page.waitForTimeout(600)
    await page.evaluate(sr(`sr.querySelector('#tabs .tab:nth-child(4)').click()`))
    await page.waitForTimeout(500)
    const m1 = await page.evaluate(hitScript('#jsSide [data-js-sbs]')) as Row
    const m2 = await page.evaluate(hitScript('#jsSide [data-js-review]')) as Row
    check('L 1440 寬 成員的團隊預覽（預設看負責人）：「並排看」「只看…的回顧」沒被蓋住', m1.found && m1.hitsSelf && m2.found && m2.hitsSelf, [m1, m2])
    await page.close()
  }
  // 手機 375×812：日期抽屜
  for (const banner of [true, false]) {
    const page = await browser.newPage({ viewport: { width: 375, height: 812 } })
    await page.goto(layoutUrl, { waitUntil: 'networkidle' })
    await page.waitForTimeout(1200)
    if (!banner) await page.evaluate(() => { const b = [...document.querySelectorAll('body *')].find((e) => !e.shadowRoot && e.getBoundingClientRect().top < 2 && e.getBoundingClientRect().height < 120 && /預覽模式/.test(e.textContent || '') && !e.querySelector('*[class*="shell"]')); if (b) (b as HTMLElement).style.display = 'none' })
    await page.waitForTimeout(300)
    await page.evaluate(sr(`sr.querySelector('#jcDate .jc-dp-btn').click()`))
    await page.waitForTimeout(500)
    const box = await page.evaluate(sr(`const b = sr.querySelector('#jcPicker').getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom), innerHeight]`)) as number[]
    check(`L 375×812${banner ? '' : '（拿掉示範站橫幅）'} 日期抽屜整個在視窗內`, box[0] >= 0 && box[1] <= box[2], box)
    for (const [label, sel, re] of [['跳到輸入框', '#jcPicker [data-jd-jump]', ''], ['月曆最後一列（30 號）', '#jcPicker [data-jd-day$="-30"]', ''], ['今天', '#jcPicker .jc-dp-f .btn', '今天'], ['關閉', '#jcPicker .jc-dp-f .btn', '關閉']] as const) {
      const hit = await page.evaluate(hitScript(sel, re || undefined)) as Row
      check(`L 375×812${banner ? '' : '（拿掉示範站橫幅）'} 日期抽屜「${label}」在視窗內、點得到`, hit.found && hit.inView && hit.hitsSelf, hit)
    }
    await page.close()
  }
  await browser.close()
}

/* ================================================================== */
/* I. carry                                                             */
/* ================================================================== */
const jo = fs.readFileSync(path.resolve('src/components/yuanzhan/v5/journal-objects.source.js'), 'utf8')
check('I journal-objects：舊 JSDoc「議題被指派的負責人也可以改標題」刪掉了', !jo.includes('議題被指派的負責人也可以改標題') && /\*\/\nfunction joDocTitleEditable/.test(jo))

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
