/**
 * 新版介面第 45 輪（PLN-077 · 訊號／AI 延後項；盤點 S-a～S-e；Owner 2026-12-07 結案通知）。
 *
 *   npx tsx scripts/check-signal-r45.mts
 *   npx tsx scripts/check-signal-r45.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點：
 *   A. S-01 版面：來源欄短標（圖示說是日誌）＋完整標籤在 aria-label；原行刪掉寫「已刪除」；
 *      「誰 → 向誰」有完整的 title；LINE 待確認的回覆欄是短標（N 小時未回），完整一句在 title
 *   B. S-b：收工不再開對話框——個人空間、別頁呼叫都落在訊號 › 收工檢查分頁；收工檢查列內寫延後理由
 *   C. S-c：擋收工時「確認收工」停用而且說得出原因（哪幾件、怎麼解）；data-disabled-why 留給第 37 輪接手
 *   D. S-d：展開裡的回覆框是無框輸入列（不是另一層有底色、圓角的框）
 *   E. S-a／S-e：列帶 data-obj-ty／data-obj-id；詢問與通知的動作清單（依權限過濾）；標已讀／未讀、這類不再通知、恢復
 *   F. 結案通知：伺服器寫的 agenda.closedNotice 只給建立者、內容只有標題／誰結的／結論段有沒有寫；
 *      同一次結案不重複列兩則；打開就算讀過（寫回 closedNotice.seenAt）；其他成員看不到
 */
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { mountAll } from './operating-runtime-harness'
import { findSettingField, parseSettingValue } from '../src/lib/settings/operating-settings.catalog'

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
const tick = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms))
const text = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()
const HOUR = 3600e3
type Row = Record<string, unknown>
type Sources = { list(type: string, id: string): Array<{ id: string; label: string; key: string }>; run(type: string, id: string, action: string): boolean }
type Mounted = { root: HTMLElement & { uiActionSources?: Sources }; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): Row & { requests: Row[]; docObjects: Row[] } } }

const now = Date.now()
const base = (id: string, extra: Row): Row => ({ id, day: '', blockId: '', text: '', kind: 'ask', options: [], sentAt: now - 2 * HOUR, replies: [], nudges: [], pinged: {}, ...extra })
const ag = (id: string, title: string, author: string, extra: Row, conclusion = '') => ({
  id, type: 'agenda', subType: 'agenda', title, titleAuto: false, day: '2026-09-11', author, space: 'team', collapsed: true, createdAt: now, updatedAt: now,
  secs: [{ title: '內容', blocks: [{ id: id + '-b1', t: 'p', ind: 0, text: title }] }, { title: '結論', blocks: [{ id: id + '-c1', t: 'p', ind: 0, text: conclusion }] }],
  agenda: { due: '', bornDay: '2026-09-11', carried: [], doneAt: 0, watcher: '', msgs: [], files: [], fileIds: [], issueId: '', owner: '', ...extra },
})

async function mount(me: 'yz' | 'lily', prefs = '') {
  return (await mountAll(
    'showcase',
    runtimePath,
    (state) => {
      const data = state.data as Record<string, unknown>
      data.me = me
      if (prefs) (state as Record<string, unknown>).settings = { basic: {}, personal: { 'notice.prefs': prefs }, org: {}, catalog: [] }
      data.requests = [
        base('REQ-R45-LATE', { from: 'lily', to: 'yz', text: '週一拍攝要不要多加一台補光燈？', sentAt: now - 30 * HOUR }),
        base('REQ-R45-DEL', { from: 'lily', to: 'yz', text: '場地押金退了嗎？', blockId: 'gone-block-r45', day: '2026-09-11', sentAt: now - 3 * HOUR }),
        base('REQ-R45-ASK2', { from: 'lily', to: 'yz', text: '秋季展場地要選 A 還是 B？', sentAt: now - HOUR }),
        base('REQ-R45-MINE', { from: 'yz', to: 'lily', text: '週五的場勘可以改到下午嗎？', sentAt: now - 3 * HOUR }),
        base('REQ-R45-N1', { from: 'lily', to: 'yz', text: '燈具廠商我聯絡過了', kind: 'notice', sentAt: now - 5 * HOUR }),
        base('REQ-R45-N2', { from: 'yz', to: 'lily', text: '週會改到週四', kind: 'notice', sentAt: now - 4 * HOUR }),
      ]
      const docs = (data.docObjects as Row[] | undefined) || ((data.docObjects = []) as Row[])
      // Lily 建立、負責人宇星結案（伺服器寫 closedNotice；工作台也推導了 verdict close → 只列一則）
      docs.push(ag('AG-R45-LILY', '教育訓練教材放哪', 'lily', { doneAt: now - HOUR, closedBy: 'yz', verdict: { act: 'close', to: 'lily', by: 'yz', at: now - HOUR, seenAt: 0 }, closedNotice: { to: 'lily', by: 'yz', at: now - HOUR, seenAt: 0, conclusion: true } }, '放共用雲端'))
      // 沒寫結論就結（舊資料或例外）：通知寫「沒有寫結論」
      docs.push(ag('AG-R45-LILY2', '攝影棚押金', 'lily', { doneAt: now - 2 * HOUR, closedBy: 'yz', closedNotice: { to: 'lily', by: 'yz', at: now - 2 * HOUR, seenAt: 0, conclusion: false } }))
      // 給別人的結案通知：Lily 不應看到
      docs.push(ag('AG-R45-KEN', '別人的議題', 'ken', { doneAt: now - HOUR, closedBy: 'yz', closedNotice: { to: 'ken', by: 'yz', at: now - HOUR, seenAt: 0, conclusion: true } }))
      return state
    },
    { walk: false },
  )) as unknown as Mounted
}

const y = await mount('yz')
const one = (m: Mounted, sel: string) => m.root.querySelector(sel) as HTMLElement | null
const all = (m: Mounted, sel: string) => Array.from(m.root.querySelectorAll(sel)) as HTMLElement[]
const click = async (el: Element | null | undefined, ms = 50) => {
  ;(el as HTMLElement | null)?.click()
  await tick(ms)
}
const row = (m: Mounted, key: string) => one(m, `[data-ssot-key="${key}"]`)

y.workbench.navigate('signal', 0)
await tick(80)

/* A. S-01 版面 ------------------------------------------------------- */
const del = row(y, 'r:REQ-R45-DEL')?.querySelector('.sr-src') as HTMLElement | null | undefined
check('A 來源欄格子是短標（Lily 月/日 · …，圖示說是日誌），完整「日誌 · …」在 aria-label', !!del && /^Lily \d+\/\d+ · /.test(text(del.querySelector('.sr-src-t'))) && /^來源：日誌 · Lily \d+\/\d+ · /.test(del.getAttribute('aria-label') || ''), [text(del?.querySelector('.sr-src-t')), del?.getAttribute('aria-label')])
check('A 原行刪掉：格子寫「已刪除」，aria-label 仍是「原行已刪除」', /· 已刪除$/.test(text(del?.querySelector('.sr-src-t'))) && /原行已刪除/.test(del?.getAttribute('aria-label') || ''), [text(del?.querySelector('.sr-src-t')), del?.getAttribute('aria-label')])
const who = row(y, 'r:REQ-R45-MINE')?.querySelector('.sr-who') as HTMLElement | null | undefined
check('A 「誰 → 向誰」有完整的 title（長名字截掉時看得到全名）；向誰不截', who?.getAttribute('title') === '我 → Lily' && !!who?.querySelector('.sr-to'), who?.outerHTML.slice(0, 200))
const th = one(y, '[data-ssot-tbl="srMaster"] thead')?.innerHTML || ''
check('A 欄寬：誰 → 向誰 152、來源 152（1440 不截字）', /data-col="who" style="width:152px"/.test(th) && /data-col="src" style="width:152px"/.test(th))
const candRows = all(y, '[data-ssot-tbl="srMaster"] tr[data-ssot-key^="c:"]')
const candRp = candRows.map((tr) => tr.querySelector('.sr-rp') as HTMLElement | null).filter(Boolean) as HTMLElement[]
check('A LINE 待確認的回覆欄：短標「N 小時未回」，完整一句在 title', candRp.length > 0 && candRp.every((el) => /^(\d+ (小時|天)未回|我方未回)$/.test(text(el)) && /沒有我方發言/.test(el.getAttribute('title') || '')), candRp.map((el) => [text(el), el.getAttribute('title')]))

/* E. S-a 列標記與詢問動作 --------------------------------------------- */
const lateTr = row(y, 'r:REQ-R45-LATE')
check('E 詢問列帶 data-obj-ty="request" data-obj-id（第 49a 輪的動作核心讀這兩個）', lateTr?.dataset.objTy === 'request' && lateTr?.dataset.objId === 'REQ-R45-LATE')
const srcs = y.root.uiActionSources
const ids = (type: string, id: string) => (srcs ? srcs.list(type, id).map((a) => a.id) : [])
check('E 問我的（逾期）動作：回覆、收到晚點處理、延後、結案、跳到那一行；不出現輕推', JSON.stringify(ids('request', 'REQ-R45-DEL')) === JSON.stringify(['reply', 'ack', 'defer', 'resolve', 'jump', 'copy']), ids('request', 'REQ-R45-DEL'))
check('E 我提的：回覆、結案、輕推；沒有「收到晚點處理」「延後」（那是被問的人的）', JSON.stringify(ids('request', 'REQ-R45-MINE')) === JSON.stringify(['reply', 'resolve', 'nudge', 'copy']), ids('request', 'REQ-R45-MINE'))
check('E 只是通知（kind:notice）不是詢問：沒有詢問動作', ids('request', 'REQ-R45-N1').length === 0)
check('E 執行「延後」：展開那一列並打開延後理由（列內，不開對話框）', !!srcs?.run('request', 'REQ-R45-DEL', 'defer') && (await tick(80), !!one(y, '[data-sr-defer="REQ-R45-DEL"]')) && !one(y, '#modalWrap.on'))
check('E 不能做的動作執行不了（我提的不能「收到晚點處理」）', srcs?.run('request', 'REQ-R45-MINE', 'ack') === false && !(y.workbench.snapshot().requests.find((r) => r.id === 'REQ-R45-MINE')?.replies as Row[]).length)

/* E2. 接上第 49a 輪的動作核心：右鍵出的是本輪登記的那一份（request 蓋掉核心暫時版；notice 新登記） -------- */
{
  const w = y.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
  const menuActs = () => all(y, '.gs-pop.ui-menu .ui-mi').map((b) => b.getAttribute('data-ui-act') || '')
  const rc = async (el: Element | null) => { el?.dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 200 })); await tick(60) }
  const esc = async () => { (one(y, '.gs-pop.ui-menu') || y.root).dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, composed: true })); await tick(20) }
  await rc(row(y, 'r:REQ-R45-MINE')?.querySelector('td[data-col="text"]') ?? null)
  const mineActs = menuActs()
  check('E2 右鍵我提的詢問：本輪的清單（輕推在、沒有原行就不出現「跳到那一行」）', mineActs.includes('nudge') && !mineActs.includes('jump') && !mineActs.includes('ack'), mineActs)
  await esc()
}

/* D. S-d 無框輸入列 ------------------------------------------------- */
const style = String((await import(runtimePath ? runtimePath.replace(/runtime\.js$/, 'styles.ts') : '../src/components/yuanzhan/v5/styles.ts').catch(() => ({ v5Styles: '' }))).v5Styles || '')
const compose = style.match(/\.sr-compose\{[^}]*\}/)?.[0] || ''
check('D 展開裡的回覆框無框：沒有底色卡片、沒有圓角，只有上方一條線', /background:transparent/.test(compose) && !/border-radius/.test(compose) && /border-top:1px solid/.test(compose), compose)
check('E 通知表的未讀點有大小（span 在表格格子裡是 inline-block，after 的藍點）', /\[data-ssot-tbl="sdNotify"\] \.nt-dot\{display:inline-block/.test(style))
check('D 回覆框在展開列裡（點列在正下方展開）', !!one(y, '[data-sr-x="REQ-R45-DEL"] .sr-compose textarea'))

/* C2. S-07 窄版（1279 以下）：處理動作在列下方一行，不在表格欄裡橫捲 ---------------- */
{
  const w = y.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
  const realMM = w.matchMedia
  w.matchMedia = ((q: string) => ({ matches: /max-width: 1279px/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof w.matchMedia
  await click(one(y, '.sr-tree [data-sr-node="remind"]'), 60)
  await click(one(y, '.sr-tree [data-sr-node="close"]'), 80)
  const ar = one(y, '[data-sd-cl-ar="l:REQ-R45-LATE"]')
  check('C2 窄版：處理欄不在表格欄裡；那一列下方有一行處理（延後理由＋延後、現在回）', !one(y, '[data-ssot-tbl="sdClose"] th[data-col="act"]') && !!ar?.querySelector('[data-sd-defer="REQ-R45-LATE"]') && !!ar?.querySelector('[data-sd-reply="REQ-R45-LATE"]'))
  check('C2 一個畫面一顆實心主按鈕：擋收工時第一件「現在回」是 pri', (ar?.querySelector('[data-sd-reply="REQ-R45-LATE"]') as HTMLElement | null)?.classList.contains('pri') === true && all(y, '[data-ssot-tbl="sdClose"] .btn.pri').length === 1)
  w.matchMedia = realMM
  await click(one(y, '.sr-tree [data-sr-node="remind"]'), 60)
}

/* C3. 依表格容器的實際寬度（畫面複驗）：1280＋右側面板放不下處理欄 → 列下方一行；1440＋面板放得下 → 表格欄 ---- */
{
  const w = y.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
  const proto = w.HTMLElement.prototype as unknown as Record<string, unknown>
  const sw = Object.getOwnPropertyDescriptor(w.Element.prototype, 'scrollWidth')
  const cw = Object.getOwnPropertyDescriptor(w.Element.prototype, 'clientWidth')
  let box = 476
  const isWrap = (el: HTMLElement) => el.classList && el.classList.contains('ssot-tbl-wrap') && !!el.querySelector('[data-ssot-tbl="sdClose"]')
  // 量測替身：寬版（有處理欄）需要 577px，窄版 470px；容器寬度由 box 決定（1280＋面板＝476、1440＋面板＝900）
  Object.defineProperty(proto, 'scrollWidth', { configurable: true, get(this: HTMLElement) { return isWrap(this) ? (this.querySelector('th[data-col="act"]') ? 577 : 470) : (sw?.get?.call(this) as number) } })
  Object.defineProperty(proto, 'clientWidth', { configurable: true, get(this: HTMLElement) { return isWrap(this) ? box : (cw?.get?.call(this) as number) } })
  await click(one(y, '.sr-tree [data-sr-node="remind"]'), 60)
  await click(one(y, '.sr-tree [data-sr-node="close"]'), 120)
  const wrapOk = () => { const t = one(y, '[data-ssot-tbl="sdClose"]')?.closest('.ssot-tbl-wrap') as HTMLElement | null; return !!t && t.scrollWidth <= t.clientWidth }
  check('C3 1280＋右側面板（容器 476px）：放不下處理欄 → 列下方一行，表格不橫捲', !one(y, '[data-ssot-tbl="sdClose"] th[data-col="act"]') && !!one(y, '[data-sd-cl-ar="l:REQ-R45-LATE"] [data-sd-defer="REQ-R45-LATE"]') && wrapOk())
  box = 900
  await click(one(y, '.sr-tree [data-sr-node="remind"]'), 60)
  await click(one(y, '.sr-tree [data-sr-node="close"]'), 120)
  check('C3 1440＋右側面板（容器 900px）：放得下 → 處理欄回到表格欄，不橫捲', !!one(y, '[data-ssot-tbl="sdClose"] th[data-col="act"]') && !one(y, '[data-sd-cl-ar]') && wrapOk())
  delete proto.scrollWidth
  delete proto.clientWidth
  await click(one(y, '.sr-tree [data-sr-node="remind"]'), 60)
}

/* C. S-c 停用說明 ---------------------------------------------------- */
await click(one(y, '.sr-tree [data-sr-node="close"]'), 80)
const confirm = one(y, '[data-sd-confirm-close]') as HTMLButtonElement | null
const why = confirm?.closest('[data-disabled-why]') as HTMLElement | null | undefined
check('C 擋收工時「確認收工」停用，外層可聚焦並帶 data-disabled-why（第 37 輪接點）', !!confirm?.disabled && !!why && why.getAttribute('tabindex') === '0')
check('C 原因寫出擋著的是哪一件、怎麼解', /週一拍攝要不要多加一台補光燈/.test(why?.getAttribute('data-disabled-why') || '') && /回覆或寫延後理由/.test(text(why?.querySelector('[role="tooltip"]'))), why?.getAttribute('data-disabled-why'))
check('C 按鈕 aria-describedby 指到底部那一句', confirm?.getAttribute('aria-describedby') === 'sdCloseWhy' && /還差 \d+ 件才能收工/.test(text(one(y, '#sdCloseWhy'))))
check('E 收工檢查的逾期列也帶 data-obj-ty="request"', row(y, 'l:REQ-R45-LATE')?.dataset.objTy === 'request')

/* B. S-b 收工不開對話框 ----------------------------------------------- */
// 手機寬（journal-assist 不開右側分頁）時，⌘K「我收工了」以前會落到「收工前，還有 N 件」對話框；現在一律到收工分頁
const win = y.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
const realMM = win.matchMedia
win.matchMedia = ((q: string) => ({ matches: /max-width: 760px/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof win.matchMedia
y.workbench.navigate('journal', 0)
await tick(80)
y.root.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }))
await tick(60)
const cin = y.root.querySelector('#cmdkInput') as HTMLInputElement | null
if (cin) {
  cin.value = '我收工了'
  cin.dispatchEvent(new win.Event('input', { bubbles: true }))
  await tick(60)
  cin.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await tick(100)
}
check('B 手機日誌的「我收工了」→ 訊號 › 收工檢查分頁，不是「收工前，還有 N 件」對話框', !!cin && !!one(y, '[data-ssot-tbl="sdClose"]') && !one(y, '#modalWrap.on') && !/收工前，還有/.test(text(one(y, '#modalWrap'))))
check('B 收工檢查列內就能寫延後理由（不必等收工對話框）', !!one(y, '[data-sd-defer="REQ-R45-LATE"]'))
win.matchMedia = realMM

/* E. S-e 通知動作（負責人）-------------------------------------------- */
await click(one(y, '.sr-tree [data-sr-node="notify"]'), 80)
const ntTr = row(y, 'notice:REQ-R45-N1')
{
  const w = y.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
  row(y, 'notice:REQ-R45-N1')?.querySelector('td[data-col="title"]')?.dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 200 }))
  await tick(60)
  const nActs = all(y, '.gs-pop.ui-menu .ui-mi').map((b) => b.getAttribute('data-ui-act') || '')
  check('E2 右鍵通知列：標已讀／未讀、這類不再通知、開來源（第 49a 輪的選單）', ['seen', 'mute', 'open'].every((a) => nActs.includes(a)), nActs)
  ;(one(y, '.gs-pop.ui-menu') || y.root).dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, composed: true }))
  await tick(20)
}
check('E 通知列帶 data-obj-ty="notice" data-obj-id="種類:ref"', ntTr?.dataset.objTy === 'notice' && ntTr?.dataset.objId === 'notice:REQ-R45-N1')
check('E 通知動作（照 49a 的組排序：更新在前、導航在後）：標已讀／未讀、這類不再通知、開來源', JSON.stringify(ids('notice', 'notice:REQ-R45-N1')) === JSON.stringify(['seen', 'mute', 'open']), srcs?.list('notice', 'notice:REQ-R45-N1'))
srcs?.run('notice', 'notice:REQ-R45-N1', 'seen')
await tick(60)
const n1 = () => y.workbench.snapshot().requests.find((r) => r.id === 'REQ-R45-N1')
check('E 標為已讀：寫回那一則的 seenAt（走 commit）', !!n1()?.seenAt)
check('E 標為未讀：列上又有未讀點（只記在自己的通知設定，不清掉 seenAt）', (srcs?.run('notice', 'notice:REQ-R45-N1', 'seen'), await tick(60), !!row(y, 'notice:REQ-R45-N1')?.querySelector('.nt-dot')) && !!n1()?.seenAt)
const seenLabel = () => (srcs?.list('notice', 'notice:REQ-R45-N1') || []).find((a) => a.id === 'seen')?.label
check('E 標為未讀之後，選單改成「標為已讀」', seenLabel() === '標為已讀', srcs?.list('notice', 'notice:REQ-R45-N1'))
srcs?.run('notice', 'notice:REQ-R45-N1', 'seen')
await tick(60)
check('E 再按一次標回已讀：藍點消失、選單回到「標為未讀」（可以來回）', !row(y, 'notice:REQ-R45-N1')?.querySelector('.nt-dot') && seenLabel() === '標為未讀', seenLabel())
srcs?.run('notice', 'notice:REQ-R45-N1', 'seen')
await tick(60)
check('E 第二次來回：又是未讀、選單「標為已讀」', !!row(y, 'notice:REQ-R45-N1')?.querySelector('.nt-dot') && seenLabel() === '標為已讀', seenLabel())
const askKey = row(y, 'ask:REQ-R45-ASK2')?.querySelector('.nt-dot') ? 'ask:REQ-R45-ASK2' : ''
check('E 請你回覆的（還沒打開）：沒有「標為已讀」（要打開那一列才算，D1），也不能關掉這類', !!askKey && !ids('notice', askKey).includes('seen') && !ids('notice', askKey).includes('mute'), srcs?.list('notice', askKey))
srcs?.run('notice', 'notice:REQ-R45-N1', 'mute')
await tick(60)
check('E 這類不再通知：@ 我那一類從通知表消失，標題列出現「恢復」', !row(y, 'notice:REQ-R45-N1') && /恢復「@ 我」通知/.test(text(one(y, '[data-sd-nt-unmute]'))))
await click(one(y, '[data-sd-nt-unmute]'), 60)
check('E 按恢復：那一類回來', !!row(y, 'notice:REQ-R45-N1'))
check('F 負責人看不到給建立者的結案通知（只給 to 那一位）', !all(y, '[data-ssot-tbl="sdNotify"] tr[data-ssot-key^="agclosed:"]').length)
y.workbench.destroy()

/* F. 結案通知（建立者 Lily）------------------------------------------ */
const l = await mount('lily')
l.workbench.navigate('signal', 0)
await tick(80)
await click(one(l, '.sr-tree [data-sr-node="notify"]'), 80)
const closedRow = row(l, 'agclosed:AG-R45-LILY')
check('F 建立者收到「宇星 結案了你建立的議題」：標題、誰結的、結論段有寫', /結案了你建立的議題/.test(text(closedRow)) && /教育訓練教材放哪/.test(text(closedRow)) && /有寫結論/.test(text(closedRow)) && !!closedRow?.querySelector('.nt-dot'), text(closedRow))
check('F 通知不帶結論原文（內容留在議題裡）', !/放共用雲端/.test(text(one(l, '[data-ssot-tbl="sdNotify"]'))))
check('F 沒寫結論的那一則寫「沒有寫結論」', /沒有寫結論/.test(text(row(l, 'agclosed:AG-R45-LILY2'))))
check('F 同一次結案不重複：工作台推導的「結案了你建立的議題」（verdict）不另列一則', !row(l, 'agverdict:AG-R45-LILY'))
check('F 給別人的結案通知 Lily 看不到', !row(l, 'agclosed:AG-R45-KEN') && !/別人的議題/.test(text(one(l, '[data-ssot-tbl="sdNotify"]'))))
check('F 通知種類寫「議題結案」', /議題結案/.test(text(closedRow)))
await click(closedRow?.querySelector('td[data-col="title"]'), 100)
const doc = () => (l.workbench.snapshot().docObjects.find((d) => d.id === 'AG-R45-LILY') as Row & { agenda: Row & { closedNotice: Row } })
check('F 打開那一則：跳到議題、寫回 closedNotice.seenAt（伺服器只收本人寫的）', Number(doc()?.agenda.closedNotice.seenAt) > 0)
const closedAt = Number(doc()?.agenda.doneAt)
await click(all(l, 'button').find((b) => /重新開啟/.test(text(b))), 80)
const reo = doc()?.agenda as (Row & { doneAt?: number; reopenOf?: number; reopenedAt?: number }) | undefined
check('F 按「重新開啟」帶明確意圖：reopenOf＝那一次結案時間、reopenedAt，伺服器才不會把舊副本當重開', closedAt > 0 && reo?.doneAt === 0 && reo?.reopenOf === closedAt && Number(reo?.reopenedAt) > 0, { closedAt, reo: reo && { doneAt: reo.doneAt, reopenOf: reo.reopenOf, reopenedAt: reo.reopenedAt } })
await click(one(l, '.sr-tree [data-sr-node="notify"]'), 80)
check('F 議題重開後，建立者的通知列不再有這則結案通知（伺服器也會拿掉 closedNotice）', !row(l, 'agclosed:AG-R45-LILY') && !!row(l, 'agclosed:AG-R45-LILY2'))
check('F 議題重開後，工作台推導的「結案了你建立的議題」（verdict close）也不列', !row(l, 'agverdict:AG-R45-LILY') && !/教育訓練教材放哪/.test(text(one(l, '[data-ssot-tbl="sdNotify"]'))))
check('F 不走 LINE／Email（沒有任何對外請求的欄位被寫）', !('line' in (doc()?.agenda.closedNotice || {})) && !('email' in (doc()?.agenda.closedNotice || {})))
check('F 沒有 pageerror', !l.errors.some((e) => /TypeError|ReferenceError/.test(e)), l.errors.slice(0, 3))
l.workbench.destroy()

/* G. D1 縱深：mute 只認可以關掉的種類（畫面與伺服器） ---------------------- */
const field = findSettingField('notice.prefs')
const ok = (v: string) => !!field && parseSettingValue(field, v).ok
check('G 伺服器：notice.prefs 只收可以關掉的種類（mute:ask／remind／agclose 被拒；空值、可關的種類、未讀清單照收）', !!field && !ok('mute:ask|unread:') && !ok('mute:notice,remind|unread:') && !ok('mute:agclose|unread:') && !ok('亂寫') && ok('') && ok('mute:notice,line,reply,task,agverdict,agclosed|unread:notice:REQ-1,agclosed:AG-1'))
const g = await mount('yz', 'mute:ask,notice|unread:')
g.workbench.navigate('signal', 0)
await tick(80)
await click(one(g, '.sr-tree [data-sr-node="notify"]'), 80)
check('G 畫面：設定被改成 mute:ask 也不會把「請你回覆」藏起來；可關的種類（@ 我）照樣關掉', !!row(g, 'ask:REQ-R45-ASK2') && !row(g, 'notice:REQ-R45-N1'))
g.workbench.destroy()

/* H. 第 26 輪補缺 26g：打開通知匣＝讀過，未讀 >200 則也不被攔（database 模式、真的 runtime） ----------------- */
{
  const { createV5State } = await import('../src/lib/ui-data/yuanzhan/v5-state')
  const gg = globalThis as unknown as Record<string, unknown>
  const srv = { version: 7, requests: [] as Row[], posts: 0 }
  const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) })
  const prevFetch = gg.fetch
  gg.fetch = async (url: string, init?: { method?: string; body?: string }) => {
    if (init?.method === 'POST' && init.body) {
      const payload = JSON.parse(init.body) as { baseVersion: number; commands: { changes: { collection: string; id: string; op: string; after?: Row }[] }[] }
      if (payload.baseVersion !== srv.version) return json(409, { code: 'version_conflict', version: srv.version })
      srv.posts += 1
      for (const c of payload.commands) for (const x of c.changes) {
        if (x.collection !== 'requests' || x.op === 'delete') continue
        const at = srv.requests.findIndex((r) => r.id === x.id)
        if (at >= 0) srv.requests[at] = JSON.parse(JSON.stringify(x.after))
      }
      srv.version += 1
      return json(200, { version: srv.version, applied: payload.commands.map(() => 'ok'), rejected: [] })
    }
    if (String(url).includes('/store')) return json(200, { version: srv.version, store: { requests: JSON.parse(JSON.stringify(srv.requests)) } })
    if (String(url).includes('/settings')) return json(200, {})
    return json(200, { version: srv.version })
  }
  srv.requests = Array.from({ length: 250 }, (_, i) => base('REQ-26G-' + String(i).padStart(3, '0'), { from: 'lily', to: 'yz', text: '通知 ' + i, kind: 'notice', sentAt: now - (i + 1) * 60e3, seenAt: 0 }))
  const YZ = { email: 'yz@example.test', actor: 'yz', role: 'owner', canSwitchActor: false }
  const h = (await mountAll('empty', runtimePath, () => {
    const st = createV5State('empty', YZ as never, null, 'database', { requests: JSON.parse(JSON.stringify(srv.requests)) }, 7) as unknown as Record<string, unknown>
    st.demoClock = false
    return st
  }, { walk: false })) as unknown as Mounted
  await tick(80)
  ;(h.root.querySelector('#noticeBtn') as HTMLElement | null)?.click()
  await tick(2600)
  const badge = h.root.querySelector('#opSaveState') as HTMLElement | null
  const status = `${badge?.dataset.state || ''} ${badge?.textContent || ''}`
  const toasts = text(h.root.querySelector('#toasts'))
  const seenServer = srv.requests.filter((r) => Number(r.seenAt) > 0).length
  const seenLocal = (h.workbench.snapshot().requests || []).filter((r) => r.to === 'yz' && Number(r.seenAt) > 0).length
  check('H 未讀 250 則：打開通知＝讀過，250 則都存成已讀（伺服器）', seenServer === 250, { seenServer, posts: srv.posts })
  check('H 未讀 250 則：畫面上也還是已讀（沒有被換回未讀）', seenLocal === 250, seenLocal)
  check('H 未讀 250 則：沒有攔截提示、沒有「資料沒有載入完整」', !/沒有載入完整|攔下|沒存進去/.test(status + ' ' + toasts) && badge?.dataset.state !== 'error', { status, toasts })
  check('H 打開通知匣不跳「已更新」提示（標已讀是安靜的）', !/更新|通知已讀/.test(toasts), toasts)
  h.workbench.destroy()
  gg.fetch = prevFetch
}

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
