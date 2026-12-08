/**
 * 新版介面第 41 輪（D 線）：日誌的行首把手選單、物件膠囊、正在做的事的動作與任務連動、#66 延後項。
 *
 *   npx tsx scripts/check-journal-actions.mts
 *   npx tsx scripts/check-journal-actions.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點：
 *   A. J-a 行首把手：點 ⠿ 開小選單（role=menu），不是置中彈窗；型別用中文；轉換型別 › 標題 1；Esc 關、焦點回把手
 *   B. J-b 空行提示只在游標所在的空行（CSS :focus）；範本段落各自的短提示不受影響
 *   C. J-c 同一個檔案膠囊：同一頁兩張只畫一張；行內引用重複只畫一顆；今天誕生的物件只列一次；同一檔案再插一次不多一張
 *   D. J-d 正在做的事：列上三顆（完成、改期、轉任務）；超過 7 天「該收尾了」；轉任務＝那一行留著、引用任務、負責人自己；
 *      列上「完成」＝那一行完成章＋任務結案（結論寫「在日誌標完成」）；別處結案的任務 → 那一行完成章（作者畫面補存）；
 *      重新開啟 → 回到進行中、到期日跟任務；改期 › 明天 → 那一行預定日；換日後資料還在；同事的列沒有動作
 *   E. J-e 右鍵：正在做的事列、物件膠囊開同一份清單；日誌編輯區（contenteditable）保留原生右鍵；Shift+F10 開選單
 *   F. 私人日誌：選單沒有「轉成」（不轉任務），有「複製到圓展日誌」
 *   G. #66：收工前 30 分自動換成的收工分頁只放收工清單；回顧／物件索引／團隊沒有日期列；物件索引「人工 · 宇星」；
 *      示範站 Lily 的節奏是自訂的（09:30 開始、沒有專案時段），檢查夾具（示範時鐘關）照預設
 *   H. J-i／J-j／C-11：數字列沒有隔線；小提示卡次要按鈕 link 級；貼紙按鈕有名稱
 *   I. 前端擋了伺服器也擋（payload 形狀）：lineLink 只有 day、bid 兩個欄位，送出的列不帶原文以外的欄位
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { mountAll } from './operating-runtime-harness'
import { freezeClockAtNoon } from './runtime-test-wait'

const args = process.argv.slice(2)
const at = args.indexOf('--runtime')
const runtimePath = at >= 0 ? pathToFileURL(path.resolve(args[at + 1])).href : undefined
const stylesPath = at >= 0 ? pathToFileURL(path.resolve(path.dirname(args[at + 1]), 'styles.ts')).href : '../src/components/yuanzhan/v5/styles'
const { v5Styles } = (await import(stylesPath)) as { v5Styles: string }

// 「今天」分頁的內容依幾點而變（收工前 30 分只剩收工清單，after J-14）：固定在中午量
freezeClockAtNoon()

let pass = 0
let fail = 0
function check(label: string, ok: unknown, detail?: unknown) {
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === undefined ? '' : '   → ' + JSON.stringify(detail).slice(0, 300)}`)
}
const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms))
const text = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()

type Row = Record<string, any>
type Mounted = {
  root: HTMLElement
  errors: string[]
  workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): Record<string, unknown> }
}
const g = globalThis as unknown as Record<string, unknown>
g.fetch = async () => ({ ok: true, status: 200, json: async () => ({ version: 1, applied: [], rejected: [] }) })

let r!: Mounted
let win!: Window & typeof globalThis
const all = (sel: string) => Array.from(r.root.querySelectorAll(sel)) as HTMLElement[]
const one = (sel: string) => r.root.querySelector(sel) as HTMLElement | null
const click = async (el: Element | null | undefined, ms = 40) => { ;(el as HTMLElement | null)?.click(); await tick(ms) }
const dayAdd = (d: string, n: number) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }
const md = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`
const menuLabels = () => all('.jrn-menu [role="menuitem"]').map((el) => text(el.querySelector('.jrn-ml')))
const menuItem = (label: string) => all('.jrn-menu [role="menuitem"]').find((el) => text(el.querySelector('.jrn-ml')) === label) || null

let TODAY = ''
const OLD = () => dayAdd(TODAY, -9)
function seed(data: Row) {
  TODAY = String(data.today)
  data.assets = [...(data.assets || []), { id: 'AST-R41', name: '報價單.pdf', kind: 'doc', bytes: 1200, mime: 'application/pdf', status: 'ready', space: 'team', author: 'yz', day: TODAY, bornAt: Date.now(), objectKey: '', data: '' }]
  const j = (data.journal ||= {})
  const page = (j[TODAY] ||= { title: TODAY, blocks: [] })
  page.blocks.push(
    { id: 'r41-a1', t: 'p', ind: 0, text: '準備報價單' },
    { id: 'r41-f1', t: 'obj', ind: 0, text: '', obj: { ty: 'asset', rid: 'AST-R41', bornAt: Date.now() } },
    { id: 'r41-f2', t: 'obj', ind: 0, text: '', obj: { ty: 'asset', rid: 'AST-R41', bornAt: Date.now() } },
    { id: 'r41-ref', t: 'p', ind: 0, text: '對照報價', refs: [{ ty: 'asset', rid: 'AST-R41' }, { ty: 'asset', rid: 'AST-R41' }] },
    { id: 'r41-d1', t: 'p', ind: 0, text: '整理報價比較表', stk: { k: 'doing', at: Date.now() - 6e5, by: 'yz' } },
    { id: 'r41-d2', t: 'p', ind: 0, text: '寄出驗收單', stk: { k: 'doing', at: Date.now() - 5e5, by: 'yz', task: 'AG-R41-CLOSED' } },
    { id: 'r41-d3', t: 'p', ind: 0, text: '更新場地平面圖', stk: { k: 'done', at: Date.now() - 4e5, by: 'yz', task: 'AG-R41-OPEN' } },
    { id: 'r41-e', t: 'p', ind: 0, text: '' },
  )
  j[OLD()] = { title: OLD(), blocks: [{ id: 'r41-old', t: 'p', ind: 0, text: '補齊合約附件', stk: { k: 'doing', at: Date.parse(OLD() + 'T09:00:00Z'), by: 'yz' } }] }
  const peer = (data.journalPeer ||= {})
  // 示範資料會蓋掉 Lily 的今天，所以放在前天（前幾天的進行中一樣帶到今天）
  const pp = (peer[dayAdd(TODAY, -2)] ||= { title: dayAdd(TODAY, -2), blocks: [] })
  pp.blocks.push({ id: 'r41-peer', t: 'p', ind: 0, text: 'Lily 的進行中', stk: { k: 'doing', at: Date.now() - 3e5, by: 'lily' } })
  const docs = (data.docObjects ||= [])
  const ag = (id: string, title: string, extra: Row) => ({
    id, type: 'agenda', subType: 'agenda', title, titleAuto: false, day: TODAY, author: 'yz', space: 'team', collapsed: true, createdAt: Date.now(), updatedAt: Date.now(),
    secs: [{ title: '內文', blocks: [{ id: id + '-b1', t: 'p', ind: 0, text: title }] }, { title: '結論', blocks: [{ id: id + '-c1', t: 'p', ind: 0, text: '' }] }],
    agenda: { due: '', bornDay: TODAY, carried: [], doneAt: 0, watcher: '', msgs: [], files: [], fileIds: [], issueId: '', owner: 'yz', ...extra },
  })
  docs.push(ag('AG-R41-CLOSED', '寄出驗收單', { doneAt: Date.now() - 1e5, closedBy: 'lily', concBy: 'yz', lineLink: { day: TODAY, bid: 'r41-d2' } }))
  docs.push(ag('AG-R41-OPEN', '更新場地平面圖', { due: '2026-09-20', lineLink: { day: TODAY, bid: 'r41-d3' } }))
}

async function mount(opts: { me?: 'yz' | 'lily'; demo?: boolean; rhythm?: string; noSeed?: boolean } = {}) {
  const m = (await mountAll('showcase', runtimePath, (state) => {
    if (opts.me) (state.data as Row).me = opts.me
    if (opts.demo) state.demoClock = true
    if (opts.rhythm) state.settings = { basic: {}, personal: { 'journal.rhythm': opts.rhythm }, org: {}, catalog: [] }
    if (!opts.noSeed) seed(state.data as Row)
    else TODAY = String((state.data as Row).today)
    return state
  }, { walk: false })) as unknown as Mounted
  const w = m.root.ownerDocument.defaultView as unknown as Record<string, any>
  if (!('innerText' in w.HTMLElement.prototype)) {
    Object.defineProperty(w.HTMLElement.prototype, 'innerText', { configurable: true, get(this: HTMLElement) { return this.textContent ?? '' }, set(this: HTMLElement, v: string) { this.textContent = v } })
  }
  w.Element.prototype.scrollIntoView = function () {}
  if (!w.Range.prototype.getBoundingClientRect) w.Range.prototype.getBoundingClientRect = () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0 })
  for (const k of ['NodeFilter', 'KeyboardEvent', 'MouseEvent', 'Range']) if (!g[k] && w[k]) g[k] = w[k]
  g.innerHeight = 900
  g.innerWidth = 1440
  w.innerHeight = 900
  w.innerWidth = 1440
  m.workbench.navigate('journal', 0)
  await tick(80)
  r = m
  win = m.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
  return m
}
const snap = () => r.workbench.snapshot() as Row
const myBlocks = (day = TODAY) => ((snap().journalBooks?.team?.yz?.[day]?.blocks) || []) as Row[]
const blk = (id: string, day = TODAY) => myBlocks(day).find((b) => b.id === id)
const docs = () => (snap().docObjects || []) as Row[]
const doingRow = (bid: string) => one(`#stkDoing [data-obj-ty="doing"][data-obj-id="${bid}"]`)
const key = (el: Element | null, k: string, extra: Row = {}) => el?.dispatchEvent(new win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, composed: true, ...extra }))

/* ================================================================== */
await mount()

/* A. 行首把手 ------------------------------------------------------- */
const handle = one('.eb[data-id="r41-a1"] > .eb-h')
check('A 每一行帶 data-obj-ty="block"／data-obj-id', one('.eb[data-id="r41-a1"]')?.getAttribute('data-obj-ty') === 'block' && one('.eb[data-id="r41-a1"]')?.getAttribute('data-obj-id') === 'r41-a1')
check('A 把手有名稱、宣告會開選單', /選單/.test(handle?.getAttribute('aria-label') || '') && handle?.getAttribute('aria-haspopup') === 'menu')
await click(handle)
check('A 點把手：開小選單（role=menu），不是置中彈窗', !!one('.jrn-menu[role="menu"]') && !one('#modalWrap.on') && !/區塊選項|目前型別/.test(text(r.root)), menuLabels())
check('A 選單：標完成、標進行中、轉成、留言、問 AI、轉換型別、複製這一行、刪除這一行', ['標完成', '標進行中', '轉成', '留言', '問 AI', '轉換型別', '複製這一行', '刪除這一行'].every((l) => menuLabels().includes(l)), menuLabels())
check('A 危險項在最後、紅字', menuLabels()[menuLabels().length - 1] === '刪除這一行' && !!one('.jrn-menu .jrn-mi.danger'))
await click(menuItem('轉換型別'))
const turnLabels = menuLabels()
check('A 轉換型別：中文（內文／標題 1／待辦…），不是 p／h1 代碼', ['內文', '標題 1', '標題 2', '待辦', '引言', '程式碼', '分隔線'].every((l) => turnLabels.includes(l)) && !turnLabels.some((l) => /^(p|h1|todo|obj)$/.test(l)), turnLabels)
check('A 子選單有「返回」', !!one('.jrn-menu [data-jrn-back]'))
await click(menuItem('標題 1'), 80)
check('A 轉成標題 1：那一行真的變成 h1、選單關掉', blk('r41-a1')?.t === 'h1' && !one('.jrn-menu'), blk('r41-a1'))
await click(one('.eb[data-id="r41-a1"] > .eb-h'))
key(one('.jrn-menu'), 'Escape')
await tick(30)
check('A Esc 關選單', !one('.jrn-menu'))
await click(one('.eb[data-id="r41-a1"] > .eb-h'))
key(one('.jrn-menu'), 'ArrowDown')
await tick(10)
check('A ↓ 移到下一項', (r.root as unknown as ShadowRoot).activeElement === all('.jrn-menu [role="menuitem"]')[1] || (r.root.ownerDocument.activeElement as HTMLElement)?.closest?.('.jrn-menu') !== null)
key(one('.jrn-menu'), 'Escape')
await tick(20)

/* B. 空行提示 ------------------------------------------------------- */
check('B 空行提示只在游標所在的空行（:focus）', v5Styles.includes('.eb-tx[data-ph^="寫點什麼…"]:empty:not(:focus)::before{content:none}'))

/* C. 膠囊去重 ------------------------------------------------------- */
const fileCards = all('.eb[data-obj-ref="asset:AST-R41"]')
check('C 同一頁兩張同一個檔案：只畫一張', fileCards.length === 2 && fileCards.filter((el) => !el.hidden && !el.hasAttribute('data-jrn-dup')).length === 1, fileCards.map((el) => el.hidden))
check('C 行內引用重複：只畫一顆', all('.eb[data-id="r41-ref"] .obj-ref').length === 1, all('.eb[data-id="r41-ref"] .obj-ref').length)
const bornRows = all('#jdSide .jc-sec .jc-obj[data-obj-ref="asset:AST-R41"]')
check('C 今天誕生的物件：同一個檔案只列一次（帶 data-obj-ty="chip"）', bornRows.length === 1 && bornRows[0].getAttribute('data-obj-ty') === 'chip', bornRows.length)
check('C 資料不動：兩張卡片仍在資料裡（只是不重複畫）', myBlocks().filter((b) => b.obj?.rid === 'AST-R41').length === 2)

/* D. 正在做的事 ----------------------------------------------------- */
const d1 = doingRow('r41-d1')
check('D 正在做的事列帶 data-obj-ty="doing"', !!d1 && !!doingRow('r41-old'))
check('D 自己的列：完成、改期、轉成任務三顆（有名稱）', !!d1 && ['完成', '改期', '轉成任務'].every((l) => Array.from(d1.querySelectorAll('.jrn-act')).some((b) => (b.getAttribute('aria-label') || '').startsWith(l))), Array.from(d1?.querySelectorAll('.jrn-act') || []).map((b) => b.getAttribute('aria-label')))
check('D 超過 7 天：「第 10 天 · 該收尾了」', /第 10 天/.test(text(doingRow('r41-old'))) && /該收尾了/.test(text(doingRow('r41-old'))) && !!doingRow('r41-old')?.querySelector('.jrn-stale'), text(doingRow('r41-old')))
check('D 同事的列沒有動作（只有本人能改自己的行）', !!doingRow('r41-peer') && !doingRow('r41-peer')?.querySelector('.jrn-act'))
// 別處結案的任務 → 那一行完成章（作者畫面補存）；重新開啟的任務 → 回到進行中、到期日跟任務
check('D 任務在別處結案：那一行不在「正在做」、畫完成章', !doingRow('r41-d2') && /done\.svg/.test(one('.eb[data-id="r41-d2"] .stk img')?.getAttribute('src') || ''))
check('D 作者自己的畫面把那一行補存成完成章', blk('r41-d2')?.stk?.k === 'done', blk('r41-d2')?.stk)
check('D 任務沒結案：那一行回到進行中（以任務為準）', !!doingRow('r41-d3') && blk('r41-d3')?.stk?.k === 'doing', blk('r41-d3')?.stk)
check('D 到期日跟任務（9/20）', blk('r41-d3')?.stk?.due === '2026-09-20' && /預定 9\/20/.test(text(doingRow('r41-d3'))), [blk('r41-d3')?.stk, text(doingRow('r41-d3'))])
// 轉任務
const before = docs().length
await click(d1?.querySelector('[data-jrn-act="task"]'), 80)
const made = docs().find((d) => d.agenda?.lineLink?.bid === 'r41-d1')
check('D 轉任務：建一張任務（負責人自己、標題是那一行）', docs().length === before + 1 && !!made && made.agenda.owner === 'yz' && made.type === 'agenda' && /整理報價比較表/.test(JSON.stringify(made.secs?.[0])), made && { owner: made.agenda.owner, type: made.type })
check('D 那一行留著（不換成卡片）、掛上任務與引用膠囊', blk('r41-d1')?.t === 'p' && blk('r41-d1')?.stk?.task === made?.id && (blk('r41-d1')?.refs || []).some((x: Row) => x.ty === 'doc_object' && x.rid === made?.id), blk('r41-d1'))
check('D lineLink 只有 day、bid 兩個欄位（不帶原文）', !!made && JSON.stringify(Object.keys(made.agenda.lineLink).sort()) === '["bid","day"]' && made.agenda.lineLink.day === TODAY)
check('D 轉任務後仍在「正在做」、列上寫「任務」、按鈕換成「打開任務」', /任務/.test(text(doingRow('r41-d1')?.querySelector('em'))) && (doingRow('r41-d1')?.querySelector('[data-jrn-act="task"]')?.getAttribute('aria-label') || '') === '打開任務')
// 列上完成 → 任務一起結案
await click(doingRow('r41-d1')?.querySelector('[data-jrn-act="done"]'), 80)
const closed = docs().find((d) => d.id === made?.id)
check('D 列上「完成」：那一行完成章、從「正在做」移走', blk('r41-d1')?.stk?.k === 'done' && !doingRow('r41-d1'), blk('r41-d1')?.stk)
check('D 連著的任務一起結案，結論寫「在日誌標完成」', !!closed && closed.agenda.doneAt > 0 && /在日誌標完成/.test(JSON.stringify(closed.secs?.[1])), closed?.agenda)
check('D 完成的小事列出這一行', /整理報價比較表/.test(text(one('#stkDone'))) || /完成的小事 · \d/.test(text(one('#stkDone'))))
// 改期（沒連任務的舊行）
await click(doingRow('r41-old')?.querySelector('[data-jrn-act="due"]'), 60)
check('D 改期：選單有今天、明天、下週一、3 天後、7 天後', ['今天', '明天', '下週一', '3 天後', '7 天後'].every((l) => menuLabels().includes(l)), menuLabels())
await click(menuItem('明天'), 80)
check('D 改期 › 明天：那一行（9 天前那一頁）記下預定日', blk('r41-old', OLD())?.stk?.due === dayAdd(TODAY, 1), blk('r41-old', OLD())?.stk)
check('D 列上顯示預定日', new RegExp('預定 ' + md(dayAdd(TODAY, 1))).test(text(doingRow('r41-old'))), text(doingRow('r41-old')))
// 換日再回來：資料還在
await click(one('#jcDate [aria-label="前一天"]'), 60)
await click(one('#jcDate [aria-label="後一天"]'), 80)
check('D 換日再回來：任務連動與預定日都在', blk('r41-d1')?.stk?.task === made?.id && blk('r41-old', OLD())?.stk?.due === dayAdd(TODAY, 1))

/* E. 右鍵與鍵盤 ----------------------------------------------------- */
const rc = (el: Element | null) => { const ev = new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, composed: true, clientX: 300, clientY: 300 }); el?.dispatchEvent(ev); return ev }
let ev = rc(doingRow('r41-old')?.querySelector('.jo-doing') || null)
await tick(20)
check('E 右鍵正在做的事：同一份清單（完成、改期、轉成任務、回到那一行）', ev.defaultPrevented && ['完成', '改期', '轉成任務', '回到那一行'].every((l) => menuLabels().includes(l)), menuLabels())
key(one('.jrn-menu'), 'Escape')
await tick(20)
ev = rc(one('.eb[data-id="r41-a1"] .eb-tx'))
await tick(20)
check('E 日誌編輯區右鍵：保留瀏覽器原生選單（不攔截、不開我們的選單）', !ev.defaultPrevented && !one('.jrn-menu'))
const chipEl = all('.eb[data-obj-ref="asset:AST-R41"]').find((el) => !el.hidden) || null
ev = rc(chipEl?.querySelector('.eb-obj, .jf-chip, [class*="obj"]') || chipEl)
await tick(20)
check('E 右鍵物件膠囊：開檢查器、複製參考碼、從這行移除', ev.defaultPrevented && ['開檢查器', '複製參考碼', '從這行移除'].every((l) => menuLabels().includes(l)), menuLabels())
key(one('.jrn-menu'), 'Escape')
await tick(20)
ev = rc(one('#stkDoing [data-obj-id="r41-peer"] .jo-doing'))
await tick(20)
check('E 同事的列右鍵：只有「回到那一行」（沒權限的不出現）', JSON.stringify(menuLabels()) === '["回到那一行"]', menuLabels())
key(one('.jrn-menu'), 'Escape')
await tick(20)
const doingBtn = doingRow('r41-old')?.querySelector('.jo-doing') as HTMLElement | null
doingBtn?.focus()
key(doingBtn, 'F10', { shiftKey: true })
await tick(20)
check('E 聚焦列按 Shift+F10：開同一份選單', menuLabels().includes('改期'))
key(one('.jrn-menu'), 'Escape')
await tick(20)

/* K. 第 41 輪畫面複驗：把手鍵盤、Shift+F10 的焦點、手機長按文件卡 -------------------------- */
{
  const h = one('.eb[data-id="r41-d1"] > .eb-h')
  check('K 行首把手可以 Tab 到（tabindex 0）', h?.getAttribute('tabindex') === '0')
  h?.focus()
  key(h, 'Enter')
  await tick(30)
  check('K 把手上按 Enter：開同一份選單', menuLabels().includes('轉換型別'), menuLabels())
  key(one('.jrn-menu'), 'Escape')
  await tick(20)
  const tx = one('.eb[data-id="r41-d1"] .eb-tx') as HTMLElement
  tx.focus()
  const rg = r.root.ownerDocument.createRange()
  rg.setStart(tx.firstChild || tx, 2)
  rg.collapse(true)
  const sel = r.root.ownerDocument.getSelection()!
  sel.removeAllRanges()
  sel.addRange(rg)
  key(tx, 'F10', { shiftKey: true })
  await tick(20)
  check('K 文字游標上按 Shift+F10：開這一行的選單', menuLabels().includes('轉換型別'))
  key(one('.jrn-menu'), 'Escape')
  await tick(20)
  const act = r.root.ownerDocument.activeElement
  // 游標落在第幾個字由瀏覽器實測（jsdom 的 Range 量不準）；這裡驗焦點回到那一行的文字，不是把手
  check('K Esc 之後焦點回到那一行的文字（不是把手）', act === tx && !(act as HTMLElement).classList.contains('eb-h') && sel.rangeCount === 1, [act === tx, (act as HTMLElement | null)?.className, sel.rangeCount])
}
check('K 手機動作表不顯示鍵盤字母', v5Styles.includes('.jrn-sheet .jrn-mi kbd{display:none}'))
{
  // 手機長按 Standup 文件卡（J-f 原案例）：500ms 開底部動作表；放開手指後補發的 mousedown／兩次 click 不打開文件頁
  const card = one('#jcMine .eb[data-obj-ref^="doc_object:"]')
  const title = (card?.querySelector('.eb-doc-bar-title, .jf-cap-t, .eb-doc-card') || card) as HTMLElement | null
  const T = (win as unknown as Record<string, any>).TouchEvent
  const fire = (type: string) => { const ev = T ? new T(type, { bubbles: true, cancelable: true, composed: true, touches: type === 'touchend' ? [] : [{ clientX: 40, clientY: 100, identifier: 1, target: title }] }) : Object.assign(new win.Event(type, { bubbles: true, composed: true }), { touches: type === 'touchend' ? [] : [{ clientX: 40, clientY: 100 }] }); title?.dispatchEvent(ev) }
  const stackBefore = all('#drawer.on, #drawer.open').length
  // assert-change: 第 49b 輪 長按改由 ui-actions 的共用委派偵測（pointerdown、pointerType=touch），journal-actions 不再自己聽 touchstart；斷言不變
  fire('touchstart')
  const pd = new win.MouseEvent('pointerdown', { bubbles: true, cancelable: true, composed: true, clientX: 40, clientY: 100 })
  Object.defineProperty(pd, 'pointerType', { value: 'touch' })
  title?.dispatchEvent(pd)
  await tick(620)
  fire('touchend')
  for (const t of ['mousedown', 'mouseup', 'click', 'click']) title?.dispatchEvent(new win.MouseEvent(t, { bubbles: true, cancelable: true, composed: true }))
  await tick(40)
  check('K 長按 Standup 文件卡：開動作表（物件的動作）', !!one('.jrn-menu') && menuLabels().includes('開檢查器'), menuLabels())
  check('K 放開手指後補發的兩次 click 不打開文件頁', all('#drawer.on, #drawer.open').length === stackBefore && !/獨立頁面/.test(text(one('#crumb'))), text(one('#crumb')))
  key(one('.jrn-menu'), 'Escape')
  // 放開手指後 650ms 內補發的滑鼠事件都不算；等它過去再做下一段
  await tick(700)
}
{
  // 日誌 compare-and-set：工作台算的雜湊與伺服器的 journalBlocksHash 一模一樣（不一樣就會一直 409）
  const { journalBlocksHash } = await import('../src/lib/services/journal-cas')
  const asrc = fs.readFileSync('src/components/yuanzhan/v5/journal-actions.source.js', 'utf8')
  const pick = (name: string) => { const i = asrc.indexOf('function ' + name + '('); return asrc.slice(i, asrc.indexOf('\n}\n', i) + 2) }
  const clientHash = new Function(`${pick('jrnCanon')}${pick('jrnCyrb53')}function jrnBlocksHash(blocks) { return jrnCyrb53(jrnCanon(Array.isArray(blocks) ? blocks : [])); }; return jrnBlocksHash;`)() as (b: unknown) => string
  const sample = [{ id: 'a', t: 'p', ind: 0, text: '中文 "引號" \\ 與 emoji 以外的字', stk: { k: 'doing', at: 1796000000000, by: 'yz', due: undefined } }, { text: '', id: 'b', t: 'todo', done: false, refs: [{ rid: 'X', ty: 'asset' }] }]
  const reordered = JSON.parse(JSON.stringify(sample)).map((b: Row) => Object.fromEntries(Object.entries(b).reverse()))
  check('K 工作台與伺服器算的日誌雜湊相同（鍵順序不同也相同）', clientHash(sample) === journalBlocksHash(sample) && clientHash(reordered) === journalBlocksHash(sample), [clientHash(sample), journalBlocksHash(sample)])
  check('K 內容不同雜湊就不同', clientHash(sample) !== clientHash([{ ...sample[0], text: '改了' }, sample[1]]))
}

/* L. 日誌 CAS 的重試計數：只算 journal_stale、不放棄比對；只有「合併後內容相同仍過期」連續兩次才停用 ---------------- */
{
  const asrc = fs.readFileSync('src/components/yuanzhan/v5/journal-actions.source.js', 'utf8')
  const i0 = asrc.indexOf('const JRN_CAS = '), i1 = asrc.indexOf('/** 日誌頁頂端一行')
  const warns: string[] = []
  const api = new Function('console', `${asrc.slice(i0, i1)}; return { JRN_CAS, after: jrnCasAfterFlush, on: jrnCasOn };`)({ warn: (m: string) => warns.push(m) }) as { JRN_CAS: Row; after: (c: string, ok: boolean) => boolean; on: () => boolean }
  let note = false
  for (let n = 0; n < 12; n++) note = api.after('version_conflict', false)
  check('L 別的物件造成的全公司版本號 409（version_conflict）不計入、不提示', api.JRN_CAS.stale === 0 && !note && api.on())
  for (let n = 0; n < 8; n++) note = api.after('journal_stale', false)
  check('L journal_stale 連續 8 次：不放棄比對（仍帶 baseHash），連續 3 次起提示', api.on() && api.JRN_CAS.stale === 8 && note)
  note = api.after('', true)
  check('L 合併後送成功：計數歸零、提示收起', api.JRN_CAS.stale === 0 && !note && api.on())
  api.JRN_CAS.lastSame = true
  api.after('journal_stale', false)
  check('L 合併後內容已與伺服器相同仍過期一次：還不停用（可能剛好又有人寫）', api.on())
  api.after('journal_stale', false)
  check('L 連續第二次：停用比對並 console.warn（雜湊算法不一致，否則永遠存不進去）', !api.on() && warns.length === 1)
}
{
  const css = v5Styles
  check('L 提示是一行文字、不是卡片', css.includes('.jrn-cas-note{display:flex') && !/\.jrn-cas-note\{[^}]*border/.test(css))
}

/* H. C-11、J-i、J-j ------------------------------------------------ */
check('H 貼紙按鈕有名稱', all('#jcMine button.stk').length > 0 && all('#jcMine button.stk').every((b) => /貼紙/.test(b.getAttribute('aria-label') || '')))
check('H 數字列沒有隔線', v5Styles.includes('.jd-side .jc-stats div+div{border-left:0'))
check('H 小提示卡：跳到那一行、稍後提醒是 link 級（沒有外框）', v5Styles.includes('.jd-tip-a [data-jd-tip-jump],.jd-tip-a [data-jd-tip-later]{background:transparent!important;border:0!important'))

/* G. #66 ------------------------------------------------------------ */
for (const [t, nm] of [[1, '回顧'], [2, '物件索引'], [3, '團隊']] as const) {
  r.workbench.navigate('journal', t)
  await tick(60)
  check(`G ${nm}：標題列沒有日期列（after J-10～J-12）`, !one('#jcDate') && /日誌/.test(text(one('.wbhead'))))
}
r.workbench.navigate('journal', 2)
await tick(60)
check('G 物件索引：不是日誌召喚的物件寫「人工 · 誰」', /人工( · \S+)?/.test(text(r.root)) && !/非日誌召喚/.test(text(r.root)))
{
  const manual = all('tr').find((tr) => /人工 · /.test(text(tr)))
  const rowId = manual?.getAttribute('data-oi-row') || ''
  await click(manual, 150)
  const picked = one(`tr[data-oi-row="${rowId}"]`)
  const srcF = all('.jx-src-f').map((el) => text(el))
  check('G 物件索引的檢查器「來源」：人工 · 誰', srcF.some((t) => /來源\s*人工 · \S+/.test(t)) && picked?.getAttribute('aria-selected') === 'true', [srcF, picked?.getAttribute('aria-selected'), rowId])
}
r.workbench.navigate('journal', 0)
await tick(60)
check('G 今天：日期列還在', !!one('#jcDate'))
check('A 沒有錯誤', r.errors.length === 0, r.errors.slice(0, 3))
r.workbench.destroy()

/* F. 私人日誌 -------------------------------------------------------- */
await mount({ noSeed: true })
await click(one('[data-gs-space="personal"]'), 80)
const privDoc = one('#doc')
const privTx = privDoc?.querySelector('.eb-tx') as HTMLElement | null
if (privTx) { privTx.focus(); privTx.textContent = '私人的一件事'; privTx.dispatchEvent(new win.Event('input', { bubbles: true })); await tick(40) }
await click(one('#doc .eb > .eb-h'))
check('F 私人日誌的把手選單：沒有「轉成」（不轉任務）', !!one('.jrn-menu') && !menuLabels().includes('轉成'), menuLabels())
check('F 私人日誌的把手選單：有「複製到圓展日誌」', menuLabels().includes('複製到圓展日誌'), menuLabels())
key(one('.jrn-menu'), 'Escape')
r.workbench.destroy()

/* G. 收工分頁、Lily 的節奏 --------------------------------------------- */
await mount({ noSeed: true, rhythm: JSON.stringify({ close: { t: '00:01' } }) })
check('G 收工前 30 分自動換成「收工」分頁：只有收工清單（沒有節奏、統計）', text(one('#jdSide [data-jd-stab="today"]')) === '收工' && !!one('#jdSide [data-js-close]') && !one('#jdSide .jd-rh, #jdSide [data-jd-slot]') && !one('#jdSide .jc-stats'))
r.workbench.destroy()
await mount({ noSeed: true, me: 'lily', demo: true })
const slots = all('#jdSide [data-jd-slot]').map((el) => text(el))
check('G 示範站 Lily：自訂節奏（09:30 開始一天、沒有專案時段）', slots.some((s) => /09:30\s*開始一天/.test(s)) && !one('#jdSide [data-jd-slot="project"]'), slots)
r.workbench.destroy()
await mount({ noSeed: true, me: 'lily' })
check('G 檢查夾具（示範時鐘關）Lily 照預設節奏（有專案時段）', !!one('#jdSide [data-jd-slot="project"]'))
r.workbench.destroy()

/* J. 兩分頁同時改同一天的不同行（Owner「日誌儲存不完整」）：逐行三方合併 ---------------- */
{
  const psrc = fs.readFileSync('src/components/yuanzhan/v5/operating-persistence.source.js', 'utf8')
  const p0 = psrc.indexOf('function opUnionJournalDay('), p1 = psrc.indexOf('\n}\n', p0) + 2
  const baseUnion = new Function(`${psrc.slice(p0, p1)}; return opUnionJournalDay;`)()
  const asrc = fs.readFileSync('src/components/yuanzhan/v5/journal-actions.source.js', 'utf8')
  const a0 = asrc.indexOf('const JRN_SEEN'), a1 = asrc.indexOf('/* 送出成功')
  const body = asrc.slice(a0, a1).replace(/if \(typeof OP_LIVE[^\n]*\n/, '')
  const b = (id: string, text: string) => ({ id, t: 'p', ind: 0, text })
  const texts0 = (s: string) => s.split('|').map((x) => x.slice(x.indexOf('=') + 1))
  const run = (orig: Row[], localEdit: (l: Row) => void, remote: Row, sent = false) => {
    const local = { title: 'd', blocks: JSON.parse(JSON.stringify(orig)) }
    const book: Row = { d: local }
    const api = new Function('opRead', 'baseUnion', `let opUnionJournalDay = baseUnion; function jrnBlocksHash() { return '' } ${body}; return { union: opUnionJournalDay, seenBook: jrnSeenBook, seenDay: jrnSeenDay };`)((c: string) => (c === 'journal' ? book : {}), baseUnion)
    api.seenBook('journal')
    localEdit(local)
    if (sent) api.seenDay('journal', 'd', JSON.parse(JSON.stringify(local)))
    api.union(local, remote)
    return local.blocks.map((x: Row) => x.id + '=' + x.text).join('|')
  }
  const orig = [b('a', '甲'), b('b', '乙'), b('c', '丙')]
  check('J 分頁 A 改第一行、分頁 B 改第二行：合併後兩行都在', run(orig, (l) => { l.blocks[1].text = '乙 B改' }, { blocks: [b('a', '甲 A改'), b('b', '乙'), b('c', '丙')] }) === 'a=甲 A改|b=乙 B改|c=丙')
  check('J 別處刪掉、本地沒動的行跟著刪', run(orig, (l) => { l.blocks[0].text = '甲 B改' }, { blocks: [b('a', '甲'), b('b', '乙')] }) === 'a=甲 B改|b=乙')
  // assert-change: 第 26 輪補缺 26g（Owner 指示）同一行兩邊都改不再「以本地為準」蓋掉另一邊：在同一處各打不同的字＝重疊 → 伺服器版留原位、本機版接下一行（新 id），兩版都在
  {
    const fork = run(orig, (l) => { l.blocks[2].text = '丙 本地' }, { blocks: [b('a', '甲'), b('b', '乙'), b('c', '丙 遠端')] })
    const ids = fork.split('|').map((x: string) => x.split('=')[0])
    check('J 同一行兩邊都在同一處改（重疊）：伺服器版留在原位、本機版接在下一行，兩版都在（不丟任何一邊）', texts0(fork).join('|') === '甲|乙|丙 遠端|丙 本地' && ids[2] === 'c' && ids[3] !== 'c' && new Set(ids).size === 4, fork)
  }
  // R1／R2：這一頁改過的行已經送出成功（伺服器收下），之後另一個分頁再改或刪掉它 → 合併採用伺服器的，不蓋回舊內容
  check('J R1 本頁改過且已存好的行，另一分頁刪掉：合併後不會「刪了又出現」', run(orig, (l) => { l.blocks[1].text = '乙 本頁改過' }, { blocks: [b('a', '甲'), b('c', '丙')] }, true) === 'a=甲|c=丙')
  check('J R2 本頁改過且已存好的行，另一分頁又改：採用另一分頁的新內容', run(orig, (l) => { l.blocks[1].text = '乙 本頁改過' }, { blocks: [b('a', '甲'), b('b', '乙 另一頁再改'), b('c', '丙')] }, true) === 'a=甲|b=乙 另一頁再改|c=丙')
  check('J R1 對照：還沒送出的修改仍以本地為準（不丟正在打的字）', run(orig, (l) => { l.blocks[1].text = '乙 還沒送' }, { blocks: [b('a', '甲'), b('b', '乙'), b('c', '丙')] }) === 'a=甲|b=乙 還沒送|c=丙')
  check('J 別處新增的行照舊補進來', run(orig, () => {}, { blocks: [b('a', '甲'), b('n', '新'), b('b', '乙'), b('c', '丙')] }) === 'a=甲|n=新|b=乙|c=丙')
  // 第 26 輪補缺 26a 修正 1：同一人兩個分頁幾乎同時在末尾各新增一行（同一個 base）。舊版 newBid 同一毫秒會給同一個 id，
  // journal_stale 之後以本地為準整份重送，另一行被蓋掉、永久遺失，畫面卻是「已保存」。兩行都要在。
  const texts = (s: string) => s.split('|').map((x) => x.slice(x.indexOf('=') + 1))
  const both = run(orig, (l) => { l.blocks.push(b('x', '分頁甲的新行')) }, { blocks: [...orig, b('x', '分頁乙的新行')] })
  check('J 兩分頁同 base 各在末尾加一行、id 撞在一起：兩行都在、順序是本地那行在前', texts(both).join('|') === '甲|乙|丙|分頁甲的新行|分頁乙的新行' && new Set(both.split('|').map((x: string) => x.split('=')[0])).size === 5, both)
  const diff = run(orig, (l) => { l.blocks.push(b('x1', '分頁甲的新行')) }, { blocks: [...orig, b('x2', '分頁乙的新行')] })
  check('J 兩分頁同 base 各在末尾加一行（id 不同）：兩行都在', texts(diff).includes('分頁甲的新行') && texts(diff).includes('分頁乙的新行'), diff)
  check('J 伺服器那一行是本地這一行較早送出的版本（打到一半）：不會多出一行', run(orig, (l) => { l.blocks.push(b('x', '打到一半再打完')) }, { blocks: [...orig, b('x', '打到一半')] }) === 'a=甲|b=乙|c=丙|x=打到一半再打完')
  check('J 另一邊同 id 是空行：不多出空行', run(orig, (l) => { l.blocks.push(b('x', '本地的字')) }, { blocks: [...orig, b('x', '')] }) === 'a=甲|b=乙|c=丙|x=本地的字')
  {
    // assert-change: 第 26 輪補缺 26g（協調者指示）原本「50 次不撞」是機率性的（3 碼亂數，約 2.6% 會撞、CI 偶發失敗）。亂數段加寬到 8 碼（crypto），
    // 斷言改成更嚴、而且決定性：注入固定的亂數源跑 10000 次全不同＋亂數段至少 8 碼；真的 crypto 也跑 10000 次全不同
    const asrc2 = fs.readFileSync('src/components/yuanzhan/v5/runtime.js', 'utf8')
    const i0 = asrc2.indexOf('let BSEQ = 0;'), i1 = asrc2.indexOf(';\n', asrc2.indexOf('const newBid = () =>', i0)) + 1
    const block = i0 >= 0 && i1 > i0 ? asrc2.slice(i0, i1) : ''
    // 兩個剛載入的分頁：序號都從 1 起、同一毫秒（每次新建一份 BSEQ＝0 的 newBid）
    const fresh = (g: unknown) => (block ? new Function('globalThis', block + '; return newBid;')(g) as () => string : null)
    let seq = 0
    const fakeCrypto = { crypto: { getRandomValues: (a: Uint32Array) => { for (let k = 0; k < a.length; k++) a[k] = (seq++ * 2654435761) >>> 0; return a } } }
    const det = new Set<string>(), real = new Set<string>()
    const t0 = Date.now
    Date.now = () => 1796000000000
    try {
      for (let k = 0; k < 10000; k++) { const f = fresh(fakeCrypto); if (f) det.add(f()) }
      for (let k = 0; k < 10000; k++) { const f = fresh(globalThis); if (f) real.add(f()) }
    } finally { Date.now = t0 }
    // assert-change: 原「50 次不同」換成下面兩條更嚴、決定性的斷言（10000 次、注入亂數源；亂數段 ≥8 碼）
    const shape = [...det, ...real].every((id) => /^blk1_[0-9a-z]{3}[0-9a-z]{8,}$/.test(id))
    check('J 新行 id：兩個剛載入的分頁同一毫秒也不會撞（注入亂數源 10000 次全不同、亂數段至少 8 碼）', !!block && det.size === 10000 && shape, { n: det.size, sample: [...det].slice(0, 3) })
    check('J 新行 id：真的 crypto 亂數 10000 次也全不同', !!block && real.size === 10000, { n: real.size, sample: [...real].slice(0, 3) })
  }
}

/* J2. 第 26 輪補缺 26g（Owner 2026-12-08）：兩分頁同時改「同一行」——三方合併，不丟任何一邊 -------------- */
{
  const psrc = fs.readFileSync('src/components/yuanzhan/v5/operating-persistence.source.js', 'utf8')
  const p0 = psrc.indexOf('function opUnionJournalDay('), p1 = psrc.indexOf('\n}\n', p0) + 2
  const baseUnion = new Function(`${psrc.slice(p0, p1)}; return opUnionJournalDay;`)()
  const asrc = fs.readFileSync('src/components/yuanzhan/v5/journal-actions.source.js', 'utf8')
  const a0 = asrc.indexOf('const JRN_SEEN'), a1 = asrc.indexOf('/* 送出成功')
  const body = asrc.slice(a0, a1).replace(/if \(typeof OP_LIVE[^\n]*\n/, '')
  const b = (id: string, text: string, extra: Row = {}) => ({ id, t: 'p', ind: 0, text, ...extra })
  /** 回傳合併後的行（id=字）與合併時記到的「兩個版本都留著」次數 */
  const run = (orig: Row[], localEdit: (l: Row) => void, remote: Row) => {
    const local = { title: 'd', blocks: JSON.parse(JSON.stringify(orig)) }
    const book: Row = { d: local }
    const api = new Function('opRead', 'baseUnion', `let opUnionJournalDay = baseUnion; function jrnBlocksHash() { return '' } ${body}; return { union: opUnionJournalDay, seenBook: jrnSeenBook, forks: () => typeof JRN_FORKS === 'number' ? JRN_FORKS : 0 };`)((c: string) => (c === 'journal' ? book : {}), baseUnion)
    api.seenBook('journal')
    localEdit(local)
    api.union(local, remote)
    return { s: local.blocks.map((x: Row) => x.id + '=' + x.text).join('|'), blocks: local.blocks as Row[], forks: api.forks() as number }
  }
  const texts = (s: string) => s.split('|').map((x) => x.slice(x.indexOf('=') + 1))
  const BASE_L = '今天和客戶開會討論報價'
  const orig = [b('a', '甲'), b('L', BASE_L), b('c', '丙')]
  const edit = (t: string) => (l: Row) => { l.blocks[1].text = t }
  const remote = (t: string, extra: Row[] = []) => ({ blocks: [b('a', '甲'), b('L', t), b('c', '丙'), ...extra] })

  const front = run(orig, edit('今天和客戶開會討論報價，結論下週回覆'), remote('早上，今天和客戶開會討論報價'))
  check('J2 不重疊（一邊在前面加字、一邊在後面加字）：字元級三方合併成一行，兩邊的字都在', front.s === 'a=甲|L=早上，今天和客戶開會討論報價，結論下週回覆|c=丙' && front.forks === 0, front.s)
  const segs = run(orig, edit('今天和廠商開會討論報價'), remote('今天和客戶開會討論合約'))
  check('J2 不重疊（改同一行的不同段）：兩邊的修改都在、只有一行', segs.s === 'a=甲|L=今天和廠商開會討論合約|c=丙' && segs.forks === 0, segs.s)
  const ovl = run(orig, edit('今天和客戶開會討論報價（本機補的）'), remote('今天和客戶開會討論報價（另一頁補的）'))
  const ovlIds = ovl.blocks.map((x) => x.id)
  check('J2 重疊（同一處各打不同的字）：伺服器版留在原位、本機版緊接下一行（新 id），只多一行', texts(ovl.s).join('|') === '甲|今天和客戶開會討論報價（另一頁補的）|今天和客戶開會討論報價（本機補的）|丙' && ovlIds[1] === 'L' && ovlIds[2] !== 'L' && new Set(ovlIds).size === 4 && ovl.blocks.length === 4, ovl.s)
  check('J2 重疊：記下一次「兩個版本都留著」（畫面提示用）', ovl.forks === 1, ovl.forks)
  const ovl2 = run(orig, edit('今天和廠商談'), remote('今天和客戶吃飯'))
  check('J2 重疊（同一段兩邊改成不同的字）：兩個版本都在', texts(ovl2.s).join('|') === '甲|今天和客戶吃飯|今天和廠商談|丙', ovl2.s)
  const same = run(orig, edit('今天和客戶開會討論報價，已寄出'), remote('今天和客戶開會討論報價，已寄出'))
  check('J2 兩邊改成一樣：只有一行', same.s === 'a=甲|L=今天和客戶開會討論報價，已寄出|c=丙' && same.forks === 0, same.s)
  const delLocal = run(orig, (l) => { l.blocks.splice(1, 1) }, remote('今天和客戶開會討論報價，另一頁改了'))
  check('J2 本機刪掉這一行、另一頁改了它：保留改過的那行', delLocal.s === 'a=甲|L=今天和客戶開會討論報價，另一頁改了|c=丙', delLocal.s)
  const delRemote = run(orig, edit('今天和客戶開會討論報價，本機改了'), { blocks: [b('a', '甲'), b('c', '丙')] })
  check('J2 另一頁刪掉這一行、本機改了它：保留改過的那行', delRemote.s === 'a=甲|L=今天和客戶開會討論報價，本機改了|c=丙', delRemote.s)
  const attrs = run(orig, (l) => { l.blocks[1].text = '今天和客戶開會討論報價，結論下週回覆' }, { blocks: [b('a', '甲'), b('L', '早上，今天和客戶開會討論報價', { t: 'todo', done: true }), b('c', '丙')] })
  check('J2 一邊改字、一邊把這行轉成待辦並勾選：字與型別都留著', attrs.blocks[1].text === '早上，今天和客戶開會討論報價，結論下週回覆' && attrs.blocks[1].t === 'todo' && attrs.blocks[1].done === true && attrs.blocks.length === 3, attrs.blocks[1])
  const emoji = run([b('L', '進度👍完成')], (l) => { l.blocks[0].text = '進度👍完成。明天驗收' }, { blocks: [b('L', '專案A：進度👍完成')] })
  check('J2 含 emoji（代理對）的行也照字元合併、不切壞字', emoji.s === 'L=專案A：進度👍完成。明天驗收', emoji.s)
  // 第 26 輪補缺 26g 修正 1：只開一個分頁，刪掉的行在合併重送後不會復活（伺服器那一行還是上次看到的樣子＝本機刪的）
  const del1 = run(orig, (l) => { l.blocks.splice(1, 1) }, remote(BASE_L))
  check('J2 本機刪掉一行、伺服器那一行沒動（別人寫了別的東西造成的合併）：不補回、不復活', del1.s === 'a=甲|c=丙', del1.s)
  const del2 = run(orig, (l) => { l.blocks.splice(1, 1) }, { blocks: [b('a', '甲 別人改的'), b('L', BASE_L), b('c', '丙')] })
  check('J2 本機刪掉一行、同一天別的行被別處改了：刪的那行不復活、別處的修改照收', del2.s === 'a=甲 別人改的|c=丙', del2.s)
  const del3 = run(orig, (l) => { l.blocks.splice(1, 1) }, { blocks: [b('a', '甲'), b('n', '別處新增的行'), b('L', BASE_L), b('c', '丙')] })
  check('J2 本機刪掉一行、別處同時新增一行：刪的那行不復活、別處新增的照補', del3.s === 'a=甲|n=別處新增的行|c=丙', del3.s)
  const del4 = run(orig, (l) => { l.blocks.splice(1, 1) }, remote(BASE_L + '，另一頁補了一句'))
  check('J2 本機刪掉一行、另一頁改了它（刪對改）：仍保留改過的那行', del4.s === 'a=甲|L=' + BASE_L + '，另一頁補了一句|c=丙', del4.s)
  const many = run(orig, edit('早上今天和客戶開會討論報價'), remote('今天和客戶開會討論報價晚上'))
  const again = run(many.blocks, () => {}, { blocks: many.blocks })
  check('J2 合併完再合併一次（伺服器已是合併後的樣子）：不會再多出行', again.s === many.s && again.blocks.length === 3, again.s)
}

/* J3. 第 26 輪補缺 26g 修正 2：JRN_SEEN 只代表伺服器上現在有的行；游標跟著合併插入的字移動 ------------------ */
{
  const psrc = fs.readFileSync('src/components/yuanzhan/v5/operating-persistence.source.js', 'utf8')
  const p0 = psrc.indexOf('function opUnionJournalDay('), p1 = psrc.indexOf('\n}\n', p0) + 2
  const baseUnion = new Function(`${psrc.slice(p0, p1)}; return opUnionJournalDay;`)()
  const asrc = fs.readFileSync('src/components/yuanzhan/v5/journal-actions.source.js', 'utf8')
  const a0 = asrc.indexOf('const JRN_SEEN'), a1 = asrc.indexOf('/* 送出成功')
  const body = asrc.slice(a0, a1).replace(/if \(typeof OP_LIVE[^\n]*\n/, '')
  const b = (id: string, text: string) => ({ id, t: 'p', ind: 0, text })
  const mk = (local: Row) => new Function('opRead', 'baseUnion', `let opUnionJournalDay = baseUnion; function jrnBlocksHash() { return '' } ${body}; return { union: opUnionJournalDay, seenBook: jrnSeenBook, seenDay: jrnSeenDay, mapCaret: typeof jrnMapCaret === 'function' ? jrnMapCaret : null };`)((c: string) => (c === 'journal' ? { d: local } : {}), baseUnion)
  const ids = (l: Row) => l.blocks.map((x: Row) => x.id + '=' + x.text).join('|')
  {
    // 刪掉一行 → 伺服器收下（送出成功）→ 按「復原」把那一行放回本地 → 送出撞 409、併回伺服器現況（伺服器上沒有那一行）
    const local = { title: 'd', blocks: [b('a', '甲'), b('X', '要刪的'), b('c', '丙')] }
    const api = mk(local)
    api.seenBook('journal')
    local.blocks.splice(1, 1)
    api.seenDay('journal', 'd', JSON.parse(JSON.stringify(local)))
    local.blocks.splice(1, 0, b('X', '要刪的'))
    api.union(local, { blocks: [b('a', '甲'), b('c', '丙')] })
    check('J3 刪除已存好、按復原放回、復原那次撞 409：行還在（不被當成「遠端刪掉」再刪一次）', ids(local) === 'a=甲|X=要刪的|c=丙', ids(local))
  }
  {
    const local = { title: 'd', blocks: [b('a', '甲'), b('X', '別處刪'), b('c', '丙'), b('n', '本地新打的')] }
    const api = mk(local)
    api.seenDay('journal', 'd', { blocks: [b('a', '甲'), b('X', '別處刪'), b('c', '丙')] })
    api.union(local, { blocks: [b('a', '甲'), b('c', '丙')] })
    check('J3 別處真的刪掉、本地沒動那一行：仍跟著刪（本地新打的行保留）', ids(local) === 'a=甲|c=丙|n=本地新打的', ids(local))
  }
  {
    const local = { title: 'd', blocks: [b('a', '甲'), b('X', '已存'), b('c', '丙')] }
    const api = mk(local)
    api.seenBook('journal')
    api.seenDay('journal', 'd', { blocks: [b('a', '甲'), b('c', '丙')] })
    local.blocks.splice(1, 1)
    api.union(local, { blocks: [b('a', '甲'), b('c', '丙'), b('z', '另一頁新增')] })
    check('J3 刪除已存好之後再合併：刪的行不復活、另一頁新增的照補', ids(local) === 'a=甲|c=丙|z=另一頁新增', ids(local))
  }
  {
    const api = mk({ blocks: [] })
    const m = api.mapCaret as null | ((f: string, t: string, c: number) => number)
    check('J3 游標跟著合併移動：另一頁在行首補了「甲前」，原本在「報告完成」第 4 字後的游標移到第 6 字後', !!m && m('報告完成', '甲前報告完成', 4) === 6 && m('報告', '甲前報告', 2) === 4, m && [m('報告完成', '甲前報告完成', 4), m('報告', '甲前報告', 2)])
    check('J3 游標跟著合併移動：插在游標後面的字不影響游標位置', !!m && m('報告完成', '報告完成，下週回覆', 2) === 2 && m('報告完成', '報告完成', 3) === 3, m && m('報告完成', '報告完成，下週回覆', 2))
  }
}

/* K. 26g 真的 runtime（database 模式）：409 journal_stale 重送與遠端合併兩條路徑 -------------------- */
{
  const { JSDOM } = await import('jsdom')
  const { createV5State } = await import('../src/lib/ui-data/yuanzhan/v5-state')
  const { operatingToday } = await import('../src/lib/ui-data/yuanzhan/v5-state')
  const { journalBlocksHash } = await import('../src/lib/services/journal-cas')
  const DAY = operatingToday()
  type Cmd = { changes: { collection: string; id: string; op: string; after?: Row; baseHash?: string }[] }
  const srv = { version: 7, journal: {} as Row, posts: [] as string[], undone: new Set<string>() }
  const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) })
  const fetchK = async (url: string, init?: { method?: string; body?: string }) => {
    if (init?.method === 'POST' && init.body) {
      const payload = JSON.parse(init.body) as { baseVersion: number; commands: Cmd[] }
      if (payload.baseVersion !== srv.version) { srv.posts.push('409 version'); return json(409, { code: 'version_conflict', version: srv.version }) }
      for (const c of payload.commands) for (const x of c.changes) {
        if (x.collection !== 'journal' || typeof x.baseHash !== 'string') continue
        const cur = srv.journal[x.id]
        if (x.baseHash !== (cur ? journalBlocksHash(cur.blocks) : '')) { srv.posts.push('409 journal_stale'); return json(409, { code: 'journal_stale', version: srv.version, applied: [] }) }
      }
      for (const c of payload.commands) for (const x of c.changes) if (x.collection === 'journal' && x.op !== 'delete') srv.journal[x.id] = JSON.parse(JSON.stringify(x.after))
      for (const c of payload.commands as (Cmd & { undoOf?: string })[]) if (c.undoOf) srv.undone.add(c.undoOf)
      srv.version += 1
      srv.posts.push('200')
      return json(200, { version: srv.version, applied: payload.commands.map(() => 'ok'), rejected: [] })
    }
    if (String(url).includes('/store')) return json(200, { version: srv.version, store: { journal: JSON.parse(JSON.stringify(srv.journal)) } })
    // 提示上的「復原」先問伺服器這一筆能不能復原（operating-undo）
    if (String(url).includes('/undo?refs=')) { const ref = decodeURIComponent(String(url).split('refs=')[1] || ''); return json(200, { items: [{ ref, status: srv.undone.has(ref) ? 'already_undone' : 'ok' }] }) }
    return json(200, { version: srv.version })
  }
  const BASE_TEXT = '今天和客戶開會討論報價'
  const day = (t: string, extra: Row[] = []) => ({ title: DAY, visibility: 'company', blocks: [{ id: 'k-a', t: 'p', ind: 0, text: '第一行' }, { id: 'k-L', t: 'p', ind: 0, text: t }, ...extra] })
  const YZ = { email: 'yz@example.test', actor: 'yz', role: 'owner', canSwitchActor: false }
  const mountK = async () => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true })
    const gg = globalThis as unknown as Record<string, unknown>
    gg.window = dom.window
    gg.document = dom.window.document
    const w = dom.window as unknown as Record<string, any>
    for (const k of ['Node', 'Element', 'HTMLElement', 'CustomEvent', 'Event', 'MutationObserver', 'AbortController', 'AbortSignal', 'DataTransfer', 'DOMParser', 'XMLSerializer', 'NodeFilter', 'KeyboardEvent', 'MouseEvent', 'Range']) if (w[k]) gg[k] = w[k]
    gg.getComputedStyle = dom.window.getComputedStyle
    gg.requestAnimationFrame = (fn: () => void) => setTimeout(fn, 0)
    gg.cancelAnimationFrame = (id: number) => clearTimeout(id)
    gg.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
    gg.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} }
    w.Element.prototype.scrollIntoView = function () {}
    if (!('innerText' in w.HTMLElement.prototype)) Object.defineProperty(w.HTMLElement.prototype, 'innerText', { configurable: true, get(this: HTMLElement) { return this.textContent ?? '' }, set(this: HTMLElement, v: string) { this.textContent = v } })
    gg.fetch = fetchK
    srv.version = 7
    srv.posts = []
    srv.journal = { [DAY]: day(BASE_TEXT) }
    const base = { journal: JSON.parse(JSON.stringify(srv.journal)), journalPeer: {}, dayLogs: [{ id: 'DL-start', day: DAY, w: 'yz', t: '09:00', kind: 'start', text: '開始一天' }], todayIssues: [], lineComments: [], journalComments: [], requests: [] }
    const state = createV5State('empty', YZ as never, null, 'database', base)
    const mod = await import(runtimePath || '../src/components/yuanzhan/v5/runtime.js')
    const root = dom.window.document.createElement('div')
    root.className = 'v5-root'
    dom.window.document.body.appendChild(root)
    const wb = mod.mountV5(root, JSON.parse(JSON.stringify(state))) as Mounted['workbench']
    await tick(60)
    wb.navigate('journal', 0)
    await tick(60)
    const lines = () => Array.from(root.querySelectorAll('#doc .eb-tx[data-id]')) as HTMLElement[]
    return {
      dom, root, wb,
      type(t: string) {
        const el = root.querySelector('#doc .eb-tx[data-id="k-L"]') as HTMLElement | null
        if (!el) throw new Error('找不到 k-L 那一行')
        el.focus()
        el.textContent = t
        el.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
      },
      screen: () => lines().map((el) => el.textContent || '').filter((t) => t && t !== '第一行'),
      toasts: () => (root.querySelector('#toasts')?.textContent || '').replace(/\s+/g, ' '),
      returnToTab: () => dom.window.document.dispatchEvent(new dom.window.Event('visibilitychange')),
    }
  }
  const saved = () => ((srv.journal[DAY]?.blocks || []) as Row[]).map((x) => String(x.text)).filter((t) => t !== '第一行')
  const tick2 = (ms: number) => new Promise((res) => setTimeout(res, ms))

  // K1：409 journal_stale 路徑、不重疊。另一個分頁已經存了「早上，」在前面（全公司版本號剛好沒動到 → 版本檢查通過、日誌比對不通過）
  let k = await mountK()
  srv.journal[DAY] = day('早上，' + BASE_TEXT)
  k.type(BASE_TEXT + '，結論下週回覆')
  await tick2(3200)
  check('K1 409 journal_stale 路徑（不重疊）：真的撞到 journal_stale 再重送成功', srv.posts.includes('409 journal_stale') && srv.posts.at(-1) === '200', srv.posts)
  check('K1 合併後第一次重送就帶著新的 baseHash（只撞一次 journal_stale，不多繞一圈）', srv.posts.filter((p) => p === '409 journal_stale').length === 1, srv.posts)
  check('K1 伺服器只有一行、兩邊的字都在', saved().join('|') === '早上，' + BASE_TEXT + '，結論下週回覆', saved())
  check('K1 畫面同一行、兩邊的字都在', k.screen().join('|') === '早上，' + BASE_TEXT + '，結論下週回覆', k.screen())
  k.wb.destroy()

  // K2：409 journal_stale 路徑、重疊。兩邊都在行尾各補了不同的字 → 伺服器版在原位、本機版下一行，一行提示
  k = await mountK()
  srv.journal[DAY] = day(BASE_TEXT + '（另一頁補的）')
  k.type(BASE_TEXT + '（本機補的）')
  await tick2(3200)
  check('K2 409 journal_stale 路徑（重疊）：伺服器上兩個版本都在、伺服器版在前、只多一行', saved().join('|') === BASE_TEXT + '（另一頁補的）|' + BASE_TEXT + '（本機補的）' && (srv.journal[DAY].blocks as Row[]).length === 3, saved())
  check('K2 畫面兩個版本都在（伺服器版在原位）', k.screen().join('|') === BASE_TEXT + '（另一頁補的）|' + BASE_TEXT + '（本機補的）', k.screen())
  check('K2 一行提示「另一個分頁也改了這一行，兩個版本都留著」', k.toasts().includes('另一個分頁也改了這一行，兩個版本都留著'), k.toasts())
  k.wb.destroy()

  // K3：遠端合併路徑（另一個分頁存了、版本前進；這一頁回到分頁時併回，打的字還沒自動保存）
  k = await mountK()
  k.type(BASE_TEXT + '，結論下週回覆')
  srv.journal[DAY] = day('早上，' + BASE_TEXT)
  srv.version += 1
  k.returnToTab()
  await tick2(2600)
  check('K3 遠端合併路徑（不重疊）：沒有撞 409、伺服器一行兩邊的字都在', !srv.posts.some((p) => p.startsWith('409')) && saved().join('|') === '早上，' + BASE_TEXT + '，結論下週回覆', { posts: srv.posts, saved: saved() })
  check('K3 畫面同一行、兩邊的字都在', k.screen().join('|') === '早上，' + BASE_TEXT + '，結論下週回覆', k.screen())
  k.wb.destroy()

  // K5／K6（26g 修正 1）：只開一個分頁刪掉一行。刪之前同公司有人寫了別的東西（版本號前進、這一天沒變）
  const delLine = async (kk: Awaited<ReturnType<typeof mountK>>) => {
    const h = kk.root.querySelector('.eb[data-id="k-L"] > .eb-h') as HTMLElement | null
    h?.click()
    await tick2(60)
    const it = Array.from(kk.root.querySelectorAll('.jrn-menu [role="menuitem"]')).find((el) => (el.querySelector('.jrn-ml')?.textContent || '').trim() === '刪除這一行') as HTMLElement | undefined
    it?.click()
    await tick2(60)
    return !!it
  }
  const hasL = () => ((srv.journal[DAY]?.blocks || []) as Row[]).some((x) => x.id === 'k-L')
  k = await mountK()
  srv.version += 1 // 別人寫了別的東西（409 version_conflict → 併回伺服器現況 → 重送）
  const menuOk5 = await delLine(k)
  await tick2(2500)
  check('K5 409 version_conflict 路徑：刪掉的行不復活（伺服器、畫面都沒有）', menuOk5 && srv.posts.includes('409 version') && !hasL() && !k.root.querySelector('#doc .eb-tx[data-id="k-L"]'), { menuOk5, posts: srv.posts, server: saved(), screen: k.screen() })
  k.wb.destroy()

  // K6：在書寫區把那一行清空、行首按 Backspace 刪掉（還沒自動保存），這時另一頁新增了一行、版本前進，接著回到分頁 → 遠端合併
  k = await mountK()
  k.type('')
  const elL = k.root.querySelector('#doc .eb-tx[data-id="k-L"]') as HTMLElement | null
  let menuOk6 = false
  if (elL) {
    const win6 = k.dom.window
    const range = win6.document.createRange()
    range.setStart(elL, 0)
    range.collapse(true)
    const sel = win6.getSelection()
    sel?.removeAllRanges()
    sel?.addRange(range)
    elL.dispatchEvent(new win6.KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }))
    await tick2(60)
    menuOk6 = !k.root.querySelector('#doc .eb-tx[data-id="k-L"]')
  }
  srv.version += 1
  srv.journal[DAY] = day(BASE_TEXT, [{ id: 'k-n', t: 'p', ind: 0, text: '另一頁新增的行' }])
  k.returnToTab()
  await tick2(2500)
  check('K6 遠端合併路徑（回到分頁）：刪掉的行不復活、別處新增的行照補', menuOk6 && !srv.posts.some((p) => p.startsWith('409')) && !hasL() && saved().join('|') === '另一頁新增的行' && k.screen().join('|') === '另一頁新增的行', { menuOk6, posts: srv.posts, server: saved(), screen: k.screen() })
  k.wb.destroy()

  // K7（修正 2 · B1）：刪掉一行（存好）→ 有人寫了別的東西 → 按提示的「復原」→ 復原那次撞 409 → 行要回來
  k = await mountK()
  const menuOk7 = await delLine(k)
  await tick2(800)
  const goneFirst = !hasL()
  srv.version += 1
  const undoBtn = k.root.querySelector('#toasts button.undo') as HTMLElement | null
  undoBtn?.click()
  await tick2(2500)
  check('K7 刪除後按「復原」、復原那次撞 409：行回到伺服器與畫面', menuOk7 && goneFirst && !!undoBtn && srv.posts.includes('409 version') && hasL() && !!k.root.querySelector('#doc .eb-tx[data-id="k-L"]'), { menuOk7, goneFirst, undoBtn: !!undoBtn, posts: srv.posts, server: saved(), screen: k.screen() })
  k.wb.destroy()

  // K8（修正 2 · B2）：書寫區按 Enter（留下 ⌘Z 快照）→ 另一頁新增 Z、這一頁回到分頁併進來 → ⌘Z 不能把 Z 刪掉
  k = await mountK()
  const elK = k.root.querySelector('#doc .eb-tx[data-id="k-L"]') as HTMLElement | null
  let snapOk = false
  if (elK) {
    const w8 = k.dom.window
    elK.focus()
    const rg = w8.document.createRange()
    rg.selectNodeContents(elK)
    rg.collapse(false)
    w8.getSelection()?.removeAllRanges()
    w8.getSelection()?.addRange(rg)
    elK.dispatchEvent(new w8.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    await tick2(60)
    snapOk = k.root.querySelectorAll('#doc .eb-tx').length >= 3
    await tick2(2200) // 新的空行存好
  }
  srv.version += 1
  ;(srv.journal[DAY].blocks as Row[]).push({ id: 'k-z', t: 'p', ind: 0, text: '另一頁新增的Z' })
  k.returnToTab()
  await tick2(1500)
  const zIn = !!k.root.querySelector('#doc .eb-tx[data-id="k-z"]')
  const anyLine = k.root.querySelector('#doc .eb-tx') as HTMLElement | null
  anyLine?.dispatchEvent(new k.dom.window.KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true, cancelable: true }))
  await tick2(2500)
  const zSrv = ((srv.journal[DAY]?.blocks || []) as Row[]).some((x) => x.id === 'k-z')
  check('K8 ⌘Z 快照在合併之前：⌘Z 不會把另一頁新增、已併進來的行刪掉（伺服器與畫面都還在）', snapOk && zIn && zSrv && !!k.root.querySelector('#doc .eb-tx[data-id="k-z"]'), { snapOk, zIn, zSrv, posts: srv.posts, server: saved(), screen: k.screen() })
  k.wb.destroy()

  // K4：遠端合併路徑、重疊
  k = await mountK()
  k.type(BASE_TEXT + '（本機補的）')
  srv.journal[DAY] = day(BASE_TEXT + '（另一頁補的）')
  srv.version += 1
  k.returnToTab()
  await tick2(2600)
  check('K4 遠端合併路徑（重疊）：伺服器與畫面兩個版本都在、只多一行', saved().join('|') === BASE_TEXT + '（另一頁補的）|' + BASE_TEXT + '（本機補的）' && k.screen().join('|') === saved().join('|'), { saved: saved(), screen: k.screen() })
  k.wb.destroy()
}

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
