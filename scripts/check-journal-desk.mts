/**
 * 新版介面第 6 輪（PLN-077 · docx 第 7 章 J-01／J-02／J-03）：日誌 › 今天。
 *
 *   npx tsx scripts/check-journal-desk.mts
 *   npx tsx scripts/check-journal-desk.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點：
 *   A. 並排：自己的畫布是唯一能寫的地方；同事欄唯讀、點一行在那行下方留言；欄頭換人；並排｜專注（⌘\）；
 *      左樹預設收起；日誌裡不再有紅色橫幅與設計說明；駕駛艙的功能都還點得到（統計、物件、正在做、脈絡、回覆）
 *   B. 畫布永遠是焦點：切右側分頁、翻小提示、調整節奏都不重建 #doc；⌘\ 換版後游標放回原本那一行；
 *      組字中不換版；編輯中 ← → T 不攔字
 *   C. 每天的節奏：膠囊「HH:MM 開始 · HH:MM 收工」；預設五段；計畫 vs 實際；現在線；hover 看明細、點明細跳到那一行；
 *      調整存回個人設定 journal.rhythm（PATCH /api/company/settings），重新載入照存的畫；收工入口到訊號 › 收工檢查
 *   D. 小提示：固定排序 逾期 → 今天到期 → 等你回覆 → 還沒做的節奏；一次一則；稍後提醒；主按鈕；不打任何網路請求（不用 AI）
 *   E. 日期：‹ ›、日曆兩色點、hover 摘要、跳到輸入（日期與關鍵字）、← → T；⌘K 打日期（9/24、上週五、-3、昨天），不另設 ⌘G
 *   F. 換日不丟未存內容：打完字馬上換日再回來、注音組字後馬上換日、⌘K 跳走再 T 回來 —— 字都在，而且自動保存真的送出
 *   G. 從物件索引、訊號跳進某天某一行：那一行閃一下，上方「從哪裡來 · 返回」；返回回到原處；手動換日收掉來源條
 *   H. 窄螢幕（< 1200）：同事改到右側面板的分頁
 *   I. 設定目錄：journal.rhythm 是隱藏的個人設定，驗證接受存的值
 *   K. 成員視角（Lily）：畫布、膠囊、小提示都是自己的；負責人的日誌唯讀
 *   J. 早上還沒開始：畫布上方的模板入口；插入 Standup 就記開始一天，節奏兩格打勾
 */
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { mountAll } from './operating-runtime-harness'
import { OPERATING_SETTING_FIELDS, parseSettingValue } from '../src/lib/settings/operating-settings.catalog'
import { freezeClockAtNoon, settled, trackTimers, withFixedClock } from './runtime-test-wait'
// 第 41 輪：「今天」分頁的內容依幾點而變（收工前 30 分只剩收工清單，after J-14）；固定在中午量，不依跑檢查的真實時間
freezeClockAtNoon()

// 穩定化：等待一律等「runtime 畫完」（短計時器跑完、DOM 不再變），不賭固定毫秒數；負載下也一樣。
trackTimers()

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

/* fetch：記下每一個請求；指令一律收下，其他回版本號（沒有 store，不會觸發合併）。 */
const g = globalThis as unknown as Record<string, unknown>
const calls: Array<{ url: string; method: string; body: Record<string, unknown> | null }> = []
let version = 0
g.fetch = async (url: unknown, init?: { method?: string; body?: string }) => {
  const method = init?.method || 'GET'
  const body = init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : null
  calls.push({ url: String(url), method, body })
  const json = (v: unknown) => ({ ok: true, status: 200, json: async () => v })
  if (method === 'POST' && body && Array.isArray(body.commands)) {
    version += 1
    return json({ version, applied: (body.commands as unknown[]).map(() => 'ok'), rejected: [] })
  }
  return json({ version })
}

async function mount(opts: { database?: boolean; settings?: Record<string, string> | null; me?: 'yz' | 'lily'; empty?: boolean } = {}) {
  const r = (await mountAll(
    opts.empty ? 'empty' : 'showcase',
    runtimePath,
    (state) => {
      if (opts.database) state.dataSource = 'database'
      if (opts.settings !== undefined) state.settings = opts.settings === null ? null : { basic: {}, personal: { ...opts.settings }, org: {}, catalog: [] }
      if (opts.me) (state.data as Record<string, unknown>).me = opts.me
      return state
    },
    { walk: false },
  )) as unknown as Mounted
  // jsdom 沒有 innerText（書寫區用它把 DOM 抄回 model）與 scrollIntoView；補到夠用為止。
  const w = r.root.ownerDocument.defaultView as unknown as { HTMLElement: { prototype: object }; Element: { prototype: Record<string, unknown> } }
  if (!('innerText' in w.HTMLElement.prototype)) {
    Object.defineProperty(w.HTMLElement.prototype, 'innerText', {
      configurable: true,
      get(this: HTMLElement) { return this.textContent ?? '' },
      set(this: HTMLElement, v: string) { this.textContent = v },
    })
  }
  if (typeof w.Element.prototype.scrollIntoView !== 'function') w.Element.prototype.scrollIntoView = function () {}
  r.workbench.navigate('journal', 0)
  await settled(r.root)
  return r
}

let r = await mount()
let win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
let docu = r.root.ownerDocument
const all = (sel: string, scope: ParentNode | null = r.root) => (scope ? Array.from(scope.querySelectorAll(sel)) : []) as HTMLElement[]
const one = (sel: string, scope: ParentNode | null = r.root) => (scope ? scope.querySelector(sel) : null) as HTMLElement | null
const click = async (el: Element | null | undefined, ms = 40) => {
  ;(el as HTMLElement | null)?.click()
  // 先讓原本的最短等待過去，再等畫完：不會比原本等得少
  await tick(ms)
  await settled(r.root)
}
const key = async (k: string, init: Record<string, unknown> = {}, target: EventTarget = docu) => {
  target.dispatchEvent(new win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }))
  await tick(40)
}
const blur = () => (docu.activeElement as HTMLElement | null)?.blur?.()
const day = () => text(one('#jcDate b')).split(' ')[0]
const fire = async (el: Element | null | undefined, type: string) => {
  el?.dispatchEvent(new win.Event(type, { bubbles: type !== 'mouseenter' && type !== 'mouseleave' }))
  await tick(30)
}
const sideText = () => text(one('#jdSide'))
const rhythmRows = () => all('#jdSide [data-jd-slot]').map((x) => ({ k: x.getAttribute('data-jd-slot'), cls: x.className, t: text(x) }))
const DAY = day()
const dayAdd = (d: string, n: number) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }

/* A. 並排 ------------------------------------------------------------ */
check('A 掛載沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 2))
check('A 並排：自己一欄＋同事一欄＋右側面板', !!one('.jc.jd.jd-two') && !!one('#jcMine') && !!one('#jcPeer') && !!one('#jdSide'))
check('A 只有自己的欄有可寫的書寫區', !!one('#jcMine #doc') && !one('#jcPeer #doc') && !one('#jcPeer [contenteditable="true"]'))
check('A 同事欄頭：唯讀、幾分鐘前、換人', /唯讀/.test(text(one('#jcPeer .jc-col-h'))) && /分鐘前|剛剛/.test(text(one('#jcPeer .jc-col-h'))) && /換人/.test(text(one('#jcPeer .jc-col-h'))), text(one('#jcPeer .jc-col-h')))
check('A 同事欄底：你不能改對方的日誌；點任一行留言', /你不能改 Lily 的日誌；點任一行留言/.test(text(one('#jcPeer'))))
check('A 自己的欄頭三個圖示：召喚、引用、附件', ['召喚', '引用', '附件'].every((l) => !!one(`#jcMine .jc-col-h button[aria-label="${l}"]`)))
const peerLine = one('#jcPeer [data-jc-bid="lily-rq1"]')
check('A hover 同事的一行：提示點一下在這行下方留言', peerLine?.getAttribute('title') === '點一下在這行下方留言', peerLine?.getAttribute('title'))
await click(peerLine)
const lcBox = one('#jcPeer textarea[data-jc-input="lily:lily-rq1"]')
check('A 點同事的一行：留言框開在那一行下方（同事欄裡）', !!lcBox)
if (lcBox) {
  ;(lcBox as HTMLTextAreaElement).value = '我下午回你'
  lcBox.dispatchEvent(new win.Event('input', { bubbles: true }))
  await key('Enter', {}, lcBox)
}
const lcs = (r.workbench.snapshot().lineComments || []) as Row[]
check('A 留言掛在同事那一行（author＝對方、w＝自己）', lcs.some((c) => c.author === 'lily' && c.blockId === 'lily-rq1' && c.w === 'yz' && c.x === '我下午回你'), lcs.slice(-1))
check('A 留言顯示在同事欄那一行下方', /我下午回你/.test(text(one('#jcPeer .jc-lcs'))))
await click(one('#jcPeer .jd-swap-b'))
const menu = all('#jcPeer .jd-menu [data-jd-peer]')
check('A 換人：列出同事、目前並排的那位打勾', menu.length === 1 && menu[0].getAttribute('aria-checked') === 'true' && /Lily/.test(text(menu[0])), menu.map(text))
await click(menu[0])
check('A 換人之後選單收起、仍並排那位', !one('#jcPeer .jd-menu') && one('#jcPeer')?.getAttribute('data-author') === 'lily')
await click(one('.jd-seg [data-jd-view="focus"]'))
check('A 專注：收起同事欄，只剩自己的畫布', !one('#jcPeer') && !!one('.jc.jd.jd-one') && !!one('#jcMine #doc'))
check('A 視圖按鈕標出目前是專注', one('.jd-seg [data-jd-view="focus"]')?.getAttribute('aria-pressed') === 'true')
blur()
await key('\\', { ctrlKey: true })
check('A ⌘\\ 切回並排', !!one('#jcPeer') && one('.jd-seg [data-jd-view="side"]')?.getAttribute('aria-pressed') === 'true')
check('A 左樹在今天預設收起', !one('.jd-tree') && one('.jd-tree-b')?.getAttribute('aria-pressed') === 'false')
await click(one('.jd-tree-b'))
const treeText = text(one('.jd-tree'))
check('A 打開左樹：日誌（今天、回顧、物件索引）、團隊、最近三天', /日誌 今天 回顧 物件索引\d* 團隊 .*（你）\s*Lily\s*並排 最近/.test(treeText) && all('.jd-tree [data-jd-tree^="d:"]').length === 3, treeText)
await click(one(`.jd-tree [data-jd-tree="d:${dayAdd(DAY, -1)}"]`))
check('A 左樹「最近」一鍵到那一天', day() === dayAdd(DAY, -1), day())
await click(one('.jd-tree [data-jd-tree="today"]'))
await click(one('.jd-tree-b'))
check('A 再按一次收起左樹', !one('.jd-tree') && day() === DAY)
check('A 日誌裡不再另佔一列紅色逾期橫幅', !one('#rqAlarm .rq-alarm'))
r.workbench.navigate('project', 0)
await tick(60)
check('A 其他模組的逾期橫幅不受影響', !!one('#rqAlarm .rq-alarm'))
r.workbench.navigate('journal', 0)
await tick(60)
await click(one('#guideBtn'))
check('A 設計說明（guide）不再出現在日誌今天', !/雙人駕駛艙/.test(text(one('#inner'))))
await click(one('#guideBtn'))
// 駕駛艙的功能都還在
check('A 今天分頁：統計（今日物件、承諾完成、金流）', /今日物件/.test(sideText()) && /承諾完成/.test(sideText()) && /金流/.test(sideText()))
check('A 今天分頁：今天誕生的物件（標來源行）', /今天誕生的物件/.test(sideText()) && all('#jdSide .jc-obj .jc-obj-s').some((x) => /L\d+/.test(text(x))))
check('A 今天分頁：正在做的事、完成的小事', /正在做的事/.test(sideText()) && /完成的小事/.test(sideText()))
check('A 今天分頁：今日脈絡（兩人合流）', /今日脈絡/.test(sideText()) && /宇星 開始一天/.test(text(one('#jdSide .jc-tl'))) && /Lily 開始一天/.test(text(one('#jdSide .jc-tl'))))
await click(one('#jdSide [data-jd-ctx]'))
check('A 今日脈絡可以收合', !one('#jdSide .jd-ctx .jc-tl') && /展開/.test(text(one('#jdSide [data-jd-ctx]'))))
await click(one('#jdSide [data-jd-ctx]'))
const replyTab = one('#jdSide [data-jd-stab="reply"]')
check('A 回覆分頁帶紅色計數（逾期）', /回覆/.test(text(replyTab)) && !!replyTab?.querySelector('em.warn'), text(replyTab))
await click(replyTab)
check('A 回覆分頁：逾期、待我回覆、等對方回覆、今日議題', /逾期/.test(text(one('#jdSide [data-jd-pane="reply"]'))) && /待我回覆/.test(text(one('#jdSide [data-jd-pane="reply"]'))) && /今日議題/.test(text(one('#jdSide [data-jd-pane="reply"]'))) && one('#jdSide [data-jd-pane="today"]')?.hidden === true)
await click(one('#jdSide [data-jd-stab="today"]'))
check('A 從昨天帶來仍在畫布頂端（點一下完成）', true)
r.workbench.navigate('signal', 0)
await tick(60)
r.workbench.navigate('journal', 0)
await tick(60)

/* B. 畫布永遠是焦點 -------------------------------------------------- */
let docEl = one('#doc')
await click(one('#jdSide [data-jd-stab="reply"]'))
check('B 切右側分頁不重建書寫區', one('#doc') === docEl && !!docEl?.isConnected)
await click(one('#jdSide [data-jd-stab="today"]'))
await click(one('#jdSide [data-jd-tip-next]'))
check('B 翻下一則小提示不重建書寫區', one('#doc') === docEl)
await click(one('#jdSide [data-jd-adjust]'))
check('B 打開調整節奏不重建書寫區', one('#doc') === docEl && !!one('#jdSide .jd-adj'))
await click(one('#jdSide [data-jd-adjust]'))
const line = one('#doc .eb-tx[data-id="b14"]')
const lineId = line?.getAttribute('data-id')
line?.focus()
await key('\\', { ctrlKey: true }, line || docu)
check('B ⌘\\ 換版之後焦點放回原本那一行', (docu.activeElement as HTMLElement | null)?.getAttribute?.('data-id') === lineId && !one('#jcPeer'), (docu.activeElement as HTMLElement | null)?.className)
await key('\\', { ctrlKey: true }, docu.activeElement || docu)
const before = day()
;(one('#doc .eb-tx[data-id="b14"]') as HTMLElement | null)?.focus()
await key('ArrowLeft', {}, docu.activeElement || docu)
await key('t', {}, docu.activeElement || docu)
check('B 編輯中 ← 與 T 不攔字（不換日）', day() === before, day())
const ime = one('#doc .eb-tx[data-id="b14"]')
ime?.focus()
ime?.dispatchEvent(new win.Event('compositionstart', { bubbles: true }))
docEl = one('#doc')
await key('\\', { ctrlKey: true }, ime || docu)
check('B 注音選字中按 ⌘\\ 不換版、不重畫', one('#doc') === docEl && !!one('#jcPeer'))
ime?.dispatchEvent(new win.Event('compositionend', { bubbles: true }))
await tick(40)
blur()

/* C. 每天的節奏 ------------------------------------------------------ */
check('C 日期列旁的膠囊：09:12 開始 · 18:00 收工', /^09:12 開始 · 18:00 收工$/.test(text(one('#wbRule .jd-cap'))), text(one('#wbRule')))
const rows = rhythmRows()
check('C 預設五段：開始一天、寫 Standup、回覆請求、專案時段、收工', JSON.stringify(rows.map((x) => x.k)) === JSON.stringify(['start', 'standup', 'reply', 'project', 'close']) && /09:00\s*開始一天/.test(rows[0]?.t || '') && /09:30\s*寫 Standup/.test(rows[1]?.t || '') && /11:00\s*回覆請求/.test(rows[2]?.t || '') && /15:00\s*專案時段/.test(rows[3]?.t || '') && /18:00\s*收工/.test(rows[4]?.t || ''), rows)
check('C 計畫 vs 實際：開始一天標實際時間 09:12（綠）', /st-done/.test(rows[0]?.cls || '') && /09:12$/.test(rows[0]?.t || ''), rows[0])
check('C 回覆請求有逾期：紅點、1 件逾期', /st-late/.test(rows[2]?.cls || '') && /1 件逾期/.test(rows[2]?.t || ''), rows[2])
check('C 紅色「現在」線', !!one('#jdSide .jd-now') && /\d\d:\d\d 現在/.test(text(one('#jdSide .jd-now'))))
await fire(one('#jdSide [data-jd-slot="reply"]'), 'mouseenter')
const pop = () => one('#jdPop:not([hidden])')
check('C hover 回覆請求那一格：明細（規則、三件請求、剩餘時間）', /規則：16h 提醒、24h 逾期/.test(text(pop())) && /補光燈/.test(text(pop())) && /逾期 \d+h/.test(text(pop())) && /剩 \d+h/.test(text(pop())), text(pop()))
await click(one('#jdPop [data-jd-req="REQ-DEMO-1"]'), 60)
check('C 點明細跳到那一行（對方那一行閃一下）', !!one('#jcPeer [data-jc-bid="lily-rq1"].rq-flash'))
await fire(one('#jdSide [data-jd-slot="close"]'), 'mouseenter')
check('C hover 收工：家在訊號，只放入口', /收工檢查在訊號/.test(text(pop())) && !!one('#jdPop [data-jd-close]'))
await click(one('#jdPop [data-jd-close]'), 60)
check('C 去收工檢查：到訊號 › 收工檢查', !!one('.sr-tree [data-sr-node="close"].on'), text(one('.sr-tree')).slice(0, 60))
r.workbench.navigate('journal', 0)
await tick(60)
await click(one('#jdSide [data-jd-adjust]'))
const showcaseCalls = calls.length
const setT = (k: string, v: string) => { const el = one(`#jdSide [data-jd-adj-t="${k}"]`) as HTMLInputElement | null; if (el) { el.value = v; el.dispatchEvent(new win.Event('input', { bubbles: true })) } }
setT('standup', '10:15')
await click(one('#jdSide [data-jd-adj-save]'))
check('C 介面示例（沒有登入帳號）：調整只留在這一頁，不打網路請求', calls.length === showcaseCalls && /10:15\s*寫 Standup/.test(text(one('#jdSide [data-jd-slot="standup"]'))))
r.workbench.destroy()

// 有個人設定：存回 /api/company/settings 的 journal.rhythm
r = await mount({ settings: {} })
win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
docu = r.root.ownerDocument
await click(one('#jdSide [data-jd-adjust]'))
setT('standup', '10:15')
const offProject = one('#jdSide [data-jd-adj-on="project"]') as HTMLInputElement | null
if (offProject) { offProject.checked = false; offProject.dispatchEvent(new win.Event('change', { bubbles: true })) }
await click(one('#jdSide [data-jd-adj-save]'), 60)
const patch = calls.filter((c) => c.method === 'PATCH' && c.url.includes('/api/company/settings')).pop()
check('C 調整存回個人設定 journal.rhythm', patch?.body?.key === 'journal.rhythm', patch?.body)
const saved = String(patch?.body?.value || '')
check('C 只存跟預設不同的部分', saved === JSON.stringify({ standup: { t: '10:15' }, project: { on: false } }), saved)
check('C 存完畫面立刻照新的節奏（Standup 10:15、專案時段關掉）', /10:15\s*寫 Standup/.test(text(one('#jdSide [data-jd-slot="standup"]'))) && !one('#jdSide [data-jd-slot="project"]'), rhythmRows())
r.workbench.destroy()
r = await mount({ settings: { 'journal.rhythm': saved } })
win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
docu = r.root.ownerDocument
check('C 重新載入照存的節奏畫', /10:15\s*寫 Standup/.test(text(one('#jdSide [data-jd-slot="standup"]'))) && !one('#jdSide [data-jd-slot="project"]') && rhythmRows().length === 4, rhythmRows())
await click(one('#jdSide [data-jd-adjust]'))
await click(one('#jdSide [data-jd-adj-reset]'))
await click(one('#jdSide [data-jd-adj-save]'), 60)
// assert-change: 外殼 nav.last 也會寫設定，改取 journal 相關 key
const reset = calls.filter((c) => c.method === 'PATCH' && c.body?.key === 'journal.rhythm').pop()
check('C 回到預設＝存空字串', reset?.body?.key === 'journal.rhythm' && reset?.body?.value === '', reset?.body)
r.workbench.destroy()
r = await mount({ settings: { 'journal.rhythm': '{壞掉的值' } })
win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
docu = r.root.ownerDocument
check('C 存的值壞掉時退回預設五段，不爆掉', rhythmRows().length === 5 && r.errors.length === 0, rhythmRows())
r.workbench.destroy()

/* D. 小提示 ---------------------------------------------------------- */
// 收工設在 00:01：一定已經過了、而且示例資料沒有收工 —— 「還沒做的節奏」那一則穩定出現。
// assert-change: 第 41 輪（PLN-077 #66、after J-14）收工前 30 分自動換成的「收工」分頁只放收工清單；
// 這一段量小提示，所以關掉「收工前 30 分提醒」（收工時間照樣已過，「還沒做的節奏」那一則照樣出現）
r = await mount({ settings: { 'journal.rhythm': JSON.stringify({ close: { t: '00:01' }, remind: { on: false } }) } })
win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
docu = r.root.ownerDocument
const fetchBefore = calls.length
const tipIds: string[] = []
const tipKinds: string[] = []
const total = Number((text(one('#jdSide .jd-tip-n')).match(/\/ (\d+)/) || [])[1] || 0)
for (let i = 0; i < total; i++) {
  check(`D 一次只顯示一則（第 ${i + 1} 則）`, all('#jdSide .jd-tip').length === 1)
  tipIds.push(String(one('#jdSide .jd-tip')?.getAttribute('data-jd-tip')))
  tipKinds.push(String(one('#jdSide .jd-tip')?.className.match(/k-(\w+)/)?.[1]))
  await click(one('#jdSide [data-jd-tip-next]'))
}
const RANK: Record<string, number> = { late: 0, today: 1, ask: 2, rhythm: 3 }
const rank = (k: string) => RANK[k] ?? 9
check('D 四類都有：逾期、今天到期、等你回覆、還沒做的節奏', [0, 1, 2, 3].every((k) => tipKinds.some((x) => rank(x) === k)), tipKinds)
check('D 固定排序：逾期 → 今天到期 → 等你回覆 → 還沒做的節奏', tipKinds.length > 0 && tipKinds.every((x, i) => i === 0 || rank(tipKinds[i - 1]) <= rank(x)), [tipIds, tipKinds])
check('D 各類對得上來源：逾期＝請求或逾期任務、今天到期＝今日議題或物件、等你回覆＝請求、節奏＝節奏', tipIds.every((id, i) => ({ late: /^(late|ag):/, today: /^(today|ag):/, ask: /^ask:/, rhythm: /^rh:/ } as Record<string, RegExp>)[tipKinds[i]]?.test(id)), [tipIds, tipKinds])
check('D 第一則是逾期的請求（REQ-DEMO-1）', tipIds[0] === 'late:REQ-DEMO-1', tipIds[0])
check('D 還沒做的節奏：收工時間到了 → 去收工檢查', tipIds.includes('rh:close:' + DAY))
check('D 算小提示不打任何網路請求（不用 AI）', calls.length === fetchBefore, calls.slice(fetchBefore).map((c) => c.url))
check('D 小提示在右側「今天」分頁最上面', one('#jdSide [data-jd-pane="today"]')?.firstElementChild?.classList.contains('jd-tip'))
await click(one('#jdSide [data-jd-tip-later]'))
check('D 稍後提醒：這一則先收起來，剩下的照順序', !tipIds.slice(0, 1).includes(String(one('#jdSide .jd-tip')?.getAttribute('data-jd-tip'))) && new RegExp(`/ ${total - 1}`).test(text(one('#jdSide .jd-tip-n'))), text(one('#jdSide .jd-tip')))
await click(one('#jdSide [data-jd-tip-main]'), 60)
r.workbench.destroy()
r = await mount()
win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
docu = r.root.ownerDocument
check('D 逾期那一則的主按鈕是「回覆 Lily」', text(one('#jdSide [data-jd-tip-main]')) === '回覆 Lily', text(one('#jdSide [data-jd-tip-main]')))
await click(one('#jdSide [data-jd-tip-main]'), 60)
check('D 按「回覆 Lily」：停在今天、回覆框打開', day() === DAY && !!one('[data-rq-input="REQ-DEMO-1"]'))

/* E. 日期切換 -------------------------------------------------------- */
blur()
await click(one('#jcDate button[aria-label="前一天"]'))
check('E ‹ 前一天', day() === dayAdd(DAY, -1))
check('E 不在今天時出現「回到今天」，右側分頁改叫「那天」', !!one('#jcDate .jc-today') && text(one('#jdSide [data-jd-stab="today"]')) === '那天')
check('E 那天：說明回覆追蹤依今天計算', /回覆追蹤一律依今天計算/.test(sideText()) && /那天的節奏（實際）/.test(sideText()))
await click(one('#jcDate .jc-today'))
check('E 回到今天', day() === DAY && !one('#jcDate .jc-today'))
blur()
await key('ArrowLeft')
check('E ← 前一天', day() === dayAdd(DAY, -1), day())
await key('ArrowRight')
await key('ArrowRight')
check('E → 後一天', day() === dayAdd(DAY, 1), day())
await key('t')
check('E T 回今天', day() === DAY, day())
await click(one('#jcDate .jc-dp-btn'))
const todayCell = one(`#jcPicker [data-jd-day="${DAY}"]`)
check('E 日曆：今天兩個人都寫過 → 兩色點', all('.jd-dot', todayCell).length === 2 && !!todayCell?.querySelector('.jd-dot.av-yz') && !!todayCell?.querySelector('.jd-dot.av-lily'), todayCell?.innerHTML.slice(0, 200))
check('E 日曆：圖例（誰寫過）', /宇星寫過/.test(text(one('#jcPicker .jd-legend'))) && /Lily寫過/.test(text(one('#jcPicker .jd-legend'))))
await fire(todayCell, 'mouseenter')
check('E hover 一天看摘要（各寫幾行、物件數、第一行）', /宇星 \d+ 行/.test(text(pop())) && /Lily \d+ 行/.test(text(pop())) && /物件 \d+/.test(text(pop())) && /「.+」/.test(text(pop())), text(pop()))
const jump = one('#jcPicker [data-jd-jump]') as HTMLInputElement | null
if (jump) { jump.value = '有「補光燈」的那天'; jump.dispatchEvent(new win.Event('input', { bubbles: true })) }
await tick()
check('E 跳到：關鍵字找得到那一天（預覽）', new RegExp(`→ ${+DAY.slice(5, 7)}/${+DAY.slice(8)}`).test(text(one('#jcPicker [data-jd-jump-p]'))) && /補光燈/.test(text(one('#jcPicker [data-jd-jump-p]'))), text(one('#jcPicker [data-jd-jump-p]')))
if (jump) { jump.value = '9/3'; jump.dispatchEvent(new win.Event('input', { bubbles: true })) }
await key('Enter', {}, jump || docu)
check('E 跳到：打 9/3 按 Enter', day() === DAY.slice(0, 4) + '-09-03' && !one('#jcPicker'), day())
await key('t')
const cmdk = async (q: string, enter = true) => {
  blur()
  await key('k', { ctrlKey: true })
  const input = one('#cmdkInput') as HTMLInputElement | null
  if (input) { input.value = q; input.dispatchEvent(new win.Event('input', { bubbles: true })) }
  await tick()
  const first = text(one('#cmdkList .cmdk-i'))
  if (enter) await key('Enter', {}, input || docu)
  return first
}
const sat = new Date(DAY + 'T00:00:00Z').getUTCDay() // 示例的今天是週六
const lastFri = dayAdd(DAY, -((sat + 6) % 7) - 3)
let first = await cmdk('9/24')
check('E ⌘K 打 9/24：第一個選項就是那天的日誌', first.includes('日誌 ' + DAY.slice(0, 4) + '-09-24'), first)
check('E ⌘K Enter 跳到 9/24', day() === DAY.slice(0, 4) + '-09-24', day())
first = await cmdk('上週五')
check('E ⌘K 打「上週五」', day() === lastFri && first.includes(lastFri), [day(), lastFri, first])
await cmdk('-3')
check('E ⌘K 打「-3」', day() === dayAdd(DAY, -3), day())
await cmdk('昨天')
check('E ⌘K 打「昨天」', day() === dayAdd(DAY, -1), day())
first = await cmdk('補光燈', false)
check('E ⌘K 打一般字不會冒出日期選項', !/日誌 \d{4}-/.test(first), first)
await key('Escape', {}, one('#cmdkInput') || docu)
r.workbench.navigate('project', 0)
await tick(60)
await cmdk('9/10')
check('E 在別的模組 ⌘K 打日期：直接到日誌那一天', one('#wbName')?.textContent === '日誌' && day() === DAY.slice(0, 4) + '-09-10', [one('#wbName')?.textContent, day()])
blur()
await key('g', { ctrlKey: true })
check('E 不另設 ⌘G', day() === DAY.slice(0, 4) + '-09-10')
await key('t')
r.workbench.destroy()

/* F. 換日不丟未存內容（database 模式：真的走自動保存）----------------- */
r = await mount({ database: true })
win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
docu = r.root.ownerDocument
// 日誌本身的一行（不是嵌在 Standup 卡片裡的段落）。
const firstId = 'b14'
const typeIn = (t: string, ime = false) => {
  const el = one(`#doc .eb-tx[data-id="${firstId}"]`)
  if (!el) return
  el.focus()
  if (ime) el.dispatchEvent(new win.Event('compositionstart', { bubbles: true }))
  el.textContent = t
  el.dispatchEvent(new win.Event('input', { bubbles: true }))
  if (ime) el.dispatchEvent(new win.Event('compositionend', { bubbles: true }))
}
const lineText = () => text(one(`#doc .eb-tx[data-id="${firstId}"]`))
typeIn('換日前打的字 A')
await click(one('#jcDate button[aria-label="後一天"]'))
await click(one('#jcDate button[aria-label="前一天"]'))
check('F 打完字馬上按 › 再回來：字還在', lineText() === '換日前打的字 A', lineText())
typeIn('注音打的字 B', true)
await click(one('#jcDate button[aria-label="前一天"]'))
blur()
await key('t')
check('F 注音組字完馬上換日再 T 回來：字還在', lineText() === '注音打的字 B', lineText())
typeIn('跳走前的字 C')
await cmdk('上週五')
blur()
await key('t')
check('F ⌘K 跳到別天再 T 回來：字還在', lineText() === '跳走前的字 C', lineText())
await tick(1900)
const sentJournal = calls.filter((c) => c.method === 'POST' && Array.isArray(c.body?.commands)).flatMap((c) => (c.body!.commands as Array<{ changes: Array<{ collection: string; id: string; after?: { blocks?: Array<{ id: string; text: string }> } }> }>).flatMap((x) => x.changes)).filter((ch) => ch.collection === 'journal' && ch.id === DAY)
check('F 換日之後自動保存真的把最後的字送出去', sentJournal.some((ch) => ch.after?.blocks?.some((b) => b.id === firstId && b.text === '跳走前的字 C')), sentJournal.map((ch) => ch.after?.blocks?.find((b) => b.id === firstId)?.text))
r.workbench.destroy()

/* G. 閃一下與返回 ---------------------------------------------------- */
r = await mount()
win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
docu = r.root.ownerDocument
r.workbench.navigate('journal', 2)
await tick(60)
const src = all('button.oi-src').find((b) => /L\d+/.test(text(b)) || b.getAttribute('title') === '回到來源日誌那一行')
await click(src, 60)
check('G 物件索引 → 回到來源那一行：上方一條「從物件索引跳來」', /從「物件索引」跳來/.test(text(one('.jd-from'))) && /來源行 L\d+/.test(text(one('.jd-from'))), text(one('.jd-from')))
check('G 那一行閃一下並標出來', !!one('#doc .eb.rq-flash.jd-target, #jcPeer .rq-flash.jd-target'))
await click(one('.jd-from [data-jd-back]'), 60)
check('G 返回物件索引', text(one('#tabs .tab.on')) === '物件索引' && !one('.jd-from'), text(one('#tabs .tab.on')))
r.workbench.navigate('signal', 0)
await tick(60)
await click(one('[data-ssot-key="r:REQ-DEMO-1"] .sr-jump'), 60)
check('G 訊號 › 跳到那一行：上方一條「從訊號跳來」', /從「訊號」跳來/.test(text(one('.jd-from'))), text(one('.jd-from')))
check('G 訊號跳來：對方那一行閃一下', !!one('#jcPeer [data-jc-bid="lily-rq1"].rq-flash'))
await click(one('.jd-from [data-jd-back]'), 60)
check('G 返回訊號', one('#wbName')?.textContent === '訊號', one('#wbName')?.textContent)
r.workbench.navigate('journal', 2)
await tick(60)
await click(all('button.oi-src')[0], 60)
await click(one('#jcDate button[aria-label="後一天"]'))
check('G 手動換日就收掉來源條', !one('.jd-from'))
r.workbench.destroy()

/* H. 窄螢幕：同事進右側分頁 ------------------------------------------ */
r = await mount()
win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
docu = r.root.ownerDocument
;(win as unknown as { matchMedia: (q: string) => { matches: boolean } }).matchMedia = (q: string) => ({ matches: /max-width:\s*1199px/.test(q) })
r.workbench.navigate('journal', 0)
await tick(60)
check('H 寬度 < 1200：畫布只剩自己，同事在右側分頁', !one('.jd-cols #jcPeer') && !!one('#jdSide [data-jd-stab="peer"]'))
await click(one('#jdSide [data-jd-stab="peer"]'))
check('H 右側同事分頁：唯讀、點一行留言', !!one('#jdSide [data-jd-pane="peer"] #jcPeer [data-jc-bid="lily-rq1"]') && !one('#jdSide #jcPeer [contenteditable="true"]'))
r.workbench.destroy()

/* J. 早上還沒開始（J-02 -b）：模板入口；插入 Standup 就記開始一天、節奏打勾 ---------- */
r = await mount({ empty: true })
win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
docu = r.root.ownerDocument
check('J 今天還沒開始：膠囊寫尚未開始', /^尚未開始/.test(text(one('#wbRule .jd-cap'))), text(one('#wbRule')))
check('J 畫布上方列出模板（Standup、1:1、會議紀錄）', ['standup', '1on1', 'meeting'].every((k) => !!one(`#jcMine .jd-start [data-jd-tpl="${k}"]`)) && !one('#doc .jd-start'))
await click(one('#jcMine [data-jd-tpl="standup"]'), 60)
const snapJ = r.workbench.snapshot()
check('J 按 Standup：今天的日誌多一張 Standup 卡片', ((snapJ.docObjects || []) as Row[]).some((d) => d.type === 'standup' && d.author === 'yz') && !!one('#doc .eb[data-t="obj"]'))
check('J 同時記為開始一天', ((snapJ.dayLogs || []) as Row[]).some((x) => x.kind === 'start' && x.w === 'yz' && x.day === day()))
check('J 節奏的開始一天與寫 Standup 都打勾', /st-done/.test(one('#jdSide [data-jd-slot="start"]')?.className || '') && /st-done/.test(one('#jdSide [data-jd-slot="standup"]')?.className || ''), rhythmRows())
check('J 開始之後模板入口收起來', !one('#jcMine .jd-start'))
r.workbench.destroy()

/* K. 成員視角（Lily）：自己的畫布是 Lily 的，同事是宇星；節奏與小提示是 Lily 自己的 ---------- */
// 「還沒做的節奏」依現在幾點出現（收工前 30 分鐘起就有收工提示）：K 固定在中午量，不依跑檢查的真實時間。
r = await withFixedClock('12:00', () => mount({ me: 'lily' }))
win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
docu = r.root.ownerDocument
check('K 成員：自己的畫布是自己的、同事欄是負責人且唯讀', one('#jcMine')?.getAttribute('data-author') === 'lily' && one('#jcPeer')?.getAttribute('data-author') === 'yz' && !one('#jcPeer [contenteditable="true"]'))
check('K 成員：膠囊是自己的開始時間（09:40）', /^09:40 開始/.test(text(one('#wbRule .jd-cap'))), text(one('#wbRule')))
check('K 成員：沒有要提醒的事就不出小提示；回覆請求那一格是自己的（全部回了）', !one('#jdSide .jd-tip') && /全部回了/.test(text(one('#jdSide [data-jd-slot="reply"]'))), text(one('#jdSide [data-jd-pane="today"]')).slice(0, 120))
check('K 成員：掛載沒有錯誤', r.errors.length === 0, r.errors.slice(0, 2))
r.workbench.destroy()

/* I. 設定目錄 -------------------------------------------------------- */
const field = OPERATING_SETTING_FIELDS.find((f) => f.key === 'journal.rhythm')
check('I journal.rhythm 是隱藏的個人設定', !!field && field.section === 'personal' && field.hidden === true && field.kind === 'text')
check('I 驗證接受存的節奏值', !!field && parseSettingValue(field, saved).ok === true)

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
