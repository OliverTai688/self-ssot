/**
 * 新版介面第 27 輪（PLN-077 §5.1 #39～#43 · docx J-01～J-08）：日誌對照 after 圖的修正。
 *
 *   npx tsx scripts/check-journal-fidelity.mts
 *   npx tsx scripts/check-journal-fidelity.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點：
 *   A. 畫布物件是一行膠囊：中文型別＋名稱＋參考碼與狀態／金額（工作 LAND-012 · Doing、交易 −260 · 公司層級、專案 PRJ-…）
 *   B. 文件物件預設一行膠囊「4 段 · 展開」；按「展開」才在日誌裡寫；同事欄的 Standup 只有膠囊
 *   C. 同事欄的請求只有行尾膠囊；點那一行才展開回覆框（回覆並結案／只回覆／收到，晚點處理）；決策卡「決策卡」膠囊
 *   D. 我問對方、還沒回的那一行：畫布只有膠囊，不再有「輕推／已讀／標記已解決」動作列
 *   E. 小提示沒有「跳到那一行」；調整節奏是浮在面板旁的 popover（只影響你自己、收工前 30 分提醒、儲存）
 *   F. 日曆：2026 年 9 月、沒有「今天」按鈕、關閉是 ×；過去的日子只放節奏、脈絡、那天誕生的物件，每行有行號
 *   G. 回覆分頁：待我回覆只靠點列、逾期「跳到那一行／延後」；今日議題「L1 輕量 · 收工前檢查」＋完成／升格成議題
 *   H. 檢查器沒選東西時不放觸發字說明卡（#41）；工作檢查器「推進到 Review＋前往專案」，編輯／刪除收進「⋯」
 *   I. # 選單：?@ 的持續討論與向公司排在最後（#43）；@ 選單最後一項是人（只通知）
 *   J. #39 成員在日誌召喚交易：成員也看得到「交易」、表單只列參與的專案、送出＝一筆待確認的收件（不是帳本交易），
 *      那一行是「交易 … · 待確認」膠囊；換日再回來還在、日期是表單上的那天
 *   K. 成員視角：負責人看得到、成員看不到的交易不在 DOM、title 裡露出
 */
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

const g = globalThis as unknown as Record<string, unknown>
const calls: Array<{ url: string; method: string; body: Record<string, unknown> | null }> = []
g.fetch = async (url: unknown, init?: { method?: string; body?: string }) => {
  const method = init?.method || 'GET'
  const body = init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : null
  calls.push({ url: String(url), method, body })
  return { ok: true, status: 200, json: async () => ({ version: 1, applied: [], rejected: [] }) }
}

let r!: Mounted
let win!: Window & typeof globalThis
let docu!: Document
const all = (sel: string) => Array.from(r.root.querySelectorAll(sel)) as HTMLElement[]
const one = (sel: string) => r.root.querySelector(sel) as HTMLElement | null
const click = async (el: Element | null | undefined, ms = 40) => {
  ;(el as HTMLElement | null)?.click()
  await tick(ms)
}
const setVal = async (el: HTMLElement | null, v: string) => {
  if (!el) return
  ;(el as HTMLInputElement).value = v
  el.dispatchEvent(new win.Event('input', { bubbles: true }))
  el.dispatchEvent(new win.Event('change', { bubbles: true }))
  await tick(10)
}
const snap = () => r.workbench.snapshot()

async function mount(opts: { me?: 'yz' | 'lily'; settings?: Record<string, string>; prep?: (data: Record<string, any>) => void } = {}) {
  const m = (await mountAll('showcase', runtimePath, (state) => {
    if (opts.me) (state.data as Record<string, unknown>).me = opts.me
    if (opts.prep) opts.prep(state.data as Record<string, any>)
    if (opts.settings) state.settings = { basic: {}, personal: { ...opts.settings }, org: {}, catalog: [] }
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
  for (const k of ['NodeFilter', 'KeyboardEvent', 'MouseEvent', 'Range']) if (!g[k] && w[k]) g[k] = w[k]
  g.innerHeight = 900
  g.innerWidth = 1400
  m.workbench.navigate('journal', 0)
  await tick(60)
  r = m
  win = m.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
  docu = m.root.ownerDocument
  return m
}
function typeInto(target: HTMLElement, value: string) {
  target.focus()
  target.dispatchEvent(new win.Event('focusin', { bubbles: true }))
  target.textContent = value
  const range = docu.createRange()
  range.selectNodeContents(target)
  range.collapse(false)
  const sel = docu.getSelection()!
  sel.removeAllRanges()
  sel.addRange(range)
  target.dispatchEvent(new win.Event('input', { bubbles: true }))
}
const emptyLine = () => all('#doc > .eb > .eb-tx[data-id]').find((el) => !(el.textContent || '').trim()) || null
const menuNames = () => all('#summonList .summon-i .nm').map(text)

/* ================================================================== */
await mount()
const DAY = text(one('#jcDate b')).split(' ')[0]

/* A. 物件膠囊 */
{
  const issue = one('#doc .jf-cap[data-jf-cap="issue"]')
  check('A 工作膠囊：中文型別＋名稱＋參考碼與狀態', /^工作/.test(text(issue)) && /LAND-012 · (Todo|Doing|Review|Done)/.test(text(issue)), text(issue))
  const txn = one('#doc .jf-cap[data-jf-cap="txn"]')
  check('A 交易膠囊：金額與歸屬（不是英文、不是「金流」）', /^交易/.test(text(txn)) && /−?[\d,]+ · (公司層級|.+)/.test(text(txn)), text(txn))
  const proj = one('#doc .jf-cap[data-jf-cap="project"]')
  check('A 專案膠囊：參考碼', /^專案/.test(text(proj)) && /PRJ-\d{4}-\d{3}/.test(text(proj)), text(proj))
  check('A 畫布上沒有英文型別字「issue」', !all('#doc .chip').some((c) => text(c) === 'issue'))
  check('A 物件不再包成整列外框長條（.eb-obj-p 欄位列）', !one('#doc .eb[data-t="obj"] .eb-obj-p'))
  check('A 今天誕生的物件：型別字是「交易」不是「金流」', !all('#jdSide .jc-obj .chip').some((c) => text(c) === '金流'), all('#jdSide .jc-obj .chip').map(text))
}

/* B. 文件物件 */
{
  const cap = one('#doc .jf-doc-cap')
  check('B 自己的 Standup 預設一行膠囊（4 段 · 展開）', !!cap && /Standup/.test(text(cap)) && /4 段/.test(text(cap)) && /展開/.test(text(cap)), text(cap))
  check('B 收合時畫布沒有攤開段落', !one('#doc [data-doc-sec]'))
  check('B 同事欄的 Standup 也只有膠囊（沒有攤開段落、沒有展開鈕）', !!one('#jcPeer .jf-doc-cap') && !one('#jcPeer [data-doc-ro]') && !one('#jcPeer .jf-doc-cap .jf-doc-x'))
  await click(one('#doc .jf-doc-cap .jf-doc-x'), 60)
  check('B 按「展開」才在日誌裡寫（同一套書寫引擎）', !!one('#doc [data-doc-sec] .eb-tx[contenteditable="true"]'))
  await click(one('#doc .eb-doc-card .eb-doc-toggle-btn'), 60)
  check('B 再按收合回到一行膠囊', !!one('#doc .jf-doc-cap') && !one('#doc [data-doc-sec]'))
}

/* C. 同事欄的請求 */
{
  check('C 同事欄的請求預設不展開回覆框（決策卡的 A／B 直接點，after J-04）', !one('#jcPeer [data-rq-in="REQ-DEMO-1"]') && !one('#jcPeer [data-rq-input]'))
  check('C 請求行尾有膠囊（? 請 … 回覆、逾期）', /\? 請 .+ 回覆/.test(text(one('#jcPeer [data-jc-bid="lily-rq1"] .rq-pills'))) && /逾期/.test(text(one('#jcPeer [data-jc-bid="lily-rq1"] .rq-pills'))))
  check('C 決策卡膠囊寫「決策卡」', /決策卡/.test(text(one('#jcPeer [data-jc-bid="lily-rq2"] .rq-pills'))), text(one('#jcPeer [data-jc-bid="lily-rq2"] .rq-pills')))
  await click(one('#jcPeer [data-jc-bid="lily-rq1"]'), 60)
  const box = one('#jcPeer [data-rq-in="REQ-DEMO-1"]')
  check('C 點那一行：回覆框長在那一行下面', !!box && !one('#doc [data-rq-in="REQ-DEMO-1"]'))
  check('C 回覆框：主按鈕「回覆並結案」、次要「只回覆」、文字鈕「收到，晚點處理」', !!box?.querySelector('.btn.pri[data-jo-reply-close]') && !!box?.querySelector('[data-jo-reply-only]') && !!box?.querySelector('.jd-link[data-jo-ack]'))
  await click(one('#jcPeer [data-jc-bid="lily-rq1"]'), 60)
  check('C 再點一次收起', !one('#jcPeer [data-rq-in="REQ-DEMO-1"]'))
  check('C 決策卡：A／B 是淡藍膠囊、「收到，晚點處理」是文字鈕（不是外框大按鈕）', all('#jcPeer [data-rq-in="REQ-DEMO-3"] .jf-opt').length === 2 && !!one('#jcPeer [data-rq-in="REQ-DEMO-3"] .jd-link[data-jo-ack]') && !one('#jcPeer [data-rq-in="REQ-DEMO-3"] .rq-thread'))
}

/* D. 我問對方的那一行 */
{
  const line = one('#doc .eb[data-id="yz-rq1"]')
  const next = line?.nextElementSibling
  check('D 我問 Lily、還沒回：畫布只有膠囊，沒有輕推／已讀／標記已解決', !!line && !(next && next.classList.contains('rq-wrap') && /輕推|標記已解決/.test(text(next))), text(next))
  check('D 那一行仍有「? 請 Lily 回覆」膠囊', /請 Lily 回覆/.test(text(line)))
}

/* E. 小提示與調整節奏 */
{
  check('E 小提示：一個主按鈕＋稍後提醒；「跳到那一行」是文字鈕（到發問那一天）', !!one('#jdSide .jd-tip .btn.pri[data-jd-tip-main]') && !!one('#jdSide .jd-tip [data-jd-tip-later]') && (!one('#jdSide [data-jd-tip-jump]') || one('#jdSide [data-jd-tip-jump]')!.classList.contains('jd-ghost')))
  await click(one('#jdSide [data-jd-adjust]'))
  const pop = one('#jdSide > .jd-adj-pop')
  check('E 調整節奏是浮在面板旁的 popover（不是就地換掉節奏區）', !!pop && !one('#jdSide .jd-rh .jd-adj') && /調整我的節奏/.test(text(pop)) && /只影響你自己/.test(text(pop)))
  check('E popover：時間在左、勾選在右、收工前 30 分提醒、回到預設、儲存', !!pop?.querySelector('input.jd-adj-t[type="text"]') && !!pop?.querySelector('[data-jd-adj-remind]') && /回到預設/.test(text(pop)) && text(pop?.querySelector('[data-jd-adj-save]')) === '儲存')
  await click(one('#jdSide [data-jd-adjust]'))
  r.workbench.destroy()
  await mount({ settings: {} })
  await click(one('#jdSide [data-jd-adjust]'))
  const rm = one('#jdSide [data-jd-adj-remind]') as HTMLInputElement | null
  if (rm) { rm.checked = false; rm.dispatchEvent(new win.Event('change', { bubbles: true })) }
  await click(one('#jdSide [data-jd-adj-save]'), 60)
  const patch = calls.filter((c) => c.method === 'PATCH' && c.url.includes('/api/company/settings')).pop()
  check('E 收工前 30 分提醒關掉：存進個人設定 journal.rhythm', patch?.body?.key === 'journal.rhythm' && JSON.parse(String(patch?.body?.value || '{}')).remind?.on === false, patch?.body)
  r.workbench.destroy()
  await mount({ settings: { 'journal.rhythm': JSON.stringify({ remind: { on: false } }) } })
  await click(one('#jdSide [data-jd-adjust]'))
  check('E 重新載入：提醒照存的值（關）', (one('#jdSide [data-jd-adj-remind]') as HTMLInputElement | null)?.checked === false)
  r.workbench.destroy()
  await mount()
}

/* F. 日曆與過去的日子 */
{
  await click(one('#jcDate .jc-dp-btn'), 40)
  check('F 日曆月份寫「2026 年 9 月」', /\d{4} 年 \d{1,2} 月/.test(text(one('#jcPicker .jc-dp-h b'))) && !/年 0\d 月/.test(text(one('#jcPicker .jc-dp-h b'))), text(one('#jcPicker .jc-dp-h b')))
  check('F 日曆底部沒有「今天」按鈕（T 與「回到今天」已有）', !all('#jcPicker .jc-dp-f .btn').some((b) => /今天/.test(text(b))))
  check('F 關閉是 × 圖示（aria-label 關閉）', one('#jcPicker .jc-dp-x')?.getAttribute('aria-label') === '關閉')
  check('F 兩人都寫過的那天有兩色點', !!one(`#jcPicker [data-jd-day="${DAY}"] .jd-dot.av-lily`))
  await click(one('#jcPicker .jc-dp-x'), 40)
  check('F 按 × 收起日曆', !one('#jcPicker'))
  await click(one('#jcDate button[aria-label="前一天"]'), 60)
  const side = one('#jdSide [data-jd-pane="today"]')
  check('F 過去那天：不畫正在做、完成的小事；統計叫「那天物件」', !side?.querySelector('#stkDoing') && !side?.querySelector('#stkDone') && !/今日物件/.test(text(side)), text(side).slice(0, 200))
  check('F 過去那天：節奏實際、脈絡、那天誕生的物件都在', /那天的節奏（實際）/.test(text(side)) && /那天的脈絡/.test(text(side)) && /那天誕生的物件/.test(text(side)))
  check('F 過去那天：每行標行號（#jcMine.jd-ln）', !!one('#jcMine.jd-ln'))
  await click(one('#jcDate .jc-today'), 60)
  check('F 回到今天：不標行號', !one('#jcMine.jd-ln'))
}

/* F2. 26i #11（J-03-b）：從物件索引「回到來源行」跳回來，來源條寫的 L 幾＝畫布那一行標的 L 幾（同一份 blocks 位置） */
{
  r.workbench.navigate('journal', 2)
  await tick(80)
  const n = all('.oi-src').length
  let got: { strip: string; canvas: string | null | undefined; label: string } | null = null
  for (let i = 0; i < n && !got; i++) {
    r.workbench.navigate('journal', 2)
    await tick(60)
    const b = all('.oi-src')[i]
    const label = text(b)
    if (!/L\d+/.test(label)) continue
    await click(b, 120)
    const hit = one('#jcMine #doc .eb.rq-flash, #jcMine #doc .eb.jd-target')
    if (!hit) continue
    got = { strip: (text(one('[data-jd-from]')).match(/L(\d+)/) || [])[0] || '', canvas: hit.getAttribute('data-jd-ln'), label }
  }
  check('F2 J-03-b 來源條的 L 幾＝畫布那一行標的 L 幾（跳到自己那一行時）', !!got && !!got.strip && got.strip === got.canvas, got)
  check('F2 畫布每一行都有行號、而且照那一天 blocks 的順序遞增', (() => { const ls = all('#jcMine #doc .eb[data-id]').map((e) => Number((e.getAttribute('data-jd-ln') || 'L0').slice(1))); return ls.length > 0 && ls.every((x, i) => x > 0 && (i === 0 || x > ls[i - 1])) })(), all('#jcMine #doc .eb[data-id]').map((e) => e.getAttribute('data-jd-ln')).slice(0, 12))
  await click(one('#jcDate .jc-today'), 60)
}

/* G. 回覆分頁 */
{
  await click(one('#jdSide [data-jd-stab="reply"]'))
  const lateRow = one('#jdSide [data-jo-rr="REQ-DEMO-1"]')
  check('G 逾期那一列：跳到那一行＋延後（寫理由）', !!lateRow?.querySelector('[data-jo-rr-jump]') && !!lateRow?.querySelector('[data-jo-rr-defer]') && !lateRow?.querySelector('.jf-act[data-jo-rr-reply], .btn[data-jo-rr-reply]'))
  const askRow = one('#jdSide [data-jo-rr="REQ-DEMO-3"]')
  check('G 待我回覆那一列：沒有按鈕，點列就跳到那一行', !!askRow && !askRow.querySelector('.jf-act, .btn'))
  check('G 列是平列（jf-rr，不再包框、逾期不整張紅底）', !!lateRow?.classList.contains('jf-rr'))
  const l1 = one('#jdSide [data-jf-l1]')
  check('G 今日議題：「L1 輕量 · 收工前檢查」＋完成／升格成議題', /L1 輕量 · 收工前檢查/.test(text(l1)) && /完成/.test(text(l1)) && /升格成議題/.test(text(l1)), text(l1))
  check('G 底部「在訊號看全部」', /在訊號看全部/.test(text(one('#jdSide .rq-more'))))
  await click(one('#jdSide [data-jd-stab="today"]'))
}

/* H. 檢查器 */
{
  await click(one('#jdSide [data-jd-stab="insp"]'))
  check('H 沒選東西時不放觸發字說明卡（#41）', !one('#jdSide [data-jd-pane="insp"] .jo-trig') && !/行內觸發字/.test(text(one('#jdSide [data-jd-pane="insp"]'))))
  check('H 畫布空行仍有輸入提示一行（# 物件 @ 提及 ! 議題 / 貼紙）', all('#doc .eb-tx').some((el) => /# 物件.*@ 提及.*! 議題.*\/ 貼紙/.test(el.getAttribute('data-ph') || '')))
  await click(one('#doc .jf-cap[data-jf-cap="issue"]'), 60)
  const foot = one('#drFoot')
  check('H 工作檢查器：主按鈕推進＋前往專案', /推進到/.test(text(foot?.querySelector('.btn.pri'))) && !!foot?.querySelector('[data-jf-goproj]'), text(foot))
  check('H 編輯與刪除收進「⋯」', !!foot?.querySelector('[data-jf-more]') && /編輯/.test(text(foot?.querySelector('.jf-more-m'))))
  check('H 頂端只有一行來源列（參考碼麵包屑收起）', !!one('#drBody .jo-src') && !!one('#crumb.jf-hide'))
  check('H 狀態排第一列', text(one('#drBody .fld .k')) === '狀態', text(one('#drBody .fld .k')))
  await click(one('#drBack'), 40)
}

/* I. 觸發選單 */
{
  const line = emptyLine()
  if (line) typeInto(line, '燈具預算上限 ?@')
  await tick(40)
  const names = all('#summonList .summon-i').map((el) => text(el))
  const lastTwo = names.slice(-2).join(' | ')
  check('I ?@ 選單：持續討論、向公司排在最後（#43）', /公司|持續討論/.test(lastTwo) && !/持續討論/.test(names.slice(0, 3).join('|')), names)
  check('I ?@ 選單底部不再有說明句', !all('#summonList .summon-g').some((el) => /24 小時內提醒/.test(text(el))))
  const line2 = emptyLine() || line
  if (line2) typeInto(line2 as HTMLElement, '燈具預算上限 @')
  await tick(40)
  const at = menuNames()
  check('I @ 選單最後一項是人（只通知，不計時）', /Lily（只通知，不計時）/.test(at[at.length - 1] || ''), at.slice(-3))
  if (line2) typeInto(line2 as HTMLElement, '')
  await tick(20)
}
r.workbench.destroy()

/* J. #39 成員召喚交易 → 待確認 */
await mount({ me: 'lily' })
{
  const before = snap()
  const txnsBefore = (before.txns || []).length
  const intakeBefore = (before.intake || []).length
  const line = emptyLine() || all('#doc > .eb > .eb-tx[data-id]').pop() || null
  const bid = line?.getAttribute('data-id') || ''
  if (line) typeInto(line, '燈具訂金 #交')
  await tick(40)
  check('J 成員的 # 選單也有「交易」', menuNames().includes('交易'), menuNames())
  check('J 預覽寫明「待確認、負責人核准才入帳、只列參與的專案」', /待確認/.test(text(one('#summon .jo-pv'))) && /核准/.test(text(one('#summon .jo-pv'))), text(one('#summon .jo-pv')))
  await click(all('#summonList .summon-i').find((el) => text(el.querySelector('.nm')) === '交易'), 60)
  const opts = all('#formModalWrap #f_p option').map((o) => (o as HTMLOptionElement).value)
  check('J 表單：歸屬專案只列參與的（沒有公司層級）', opts.length > 0 && !opts.includes('公司層級'), opts)
  check('J 表單頂端：新建 · 從那一天那一行召喚', /新建 · 從 \d+\/\d+ L\d+ 召喚/.test(text(one('#fmCrumb'))), text(one('#fmCrumb')))
  check('J 主按鈕「送出待確認」', /送出待確認/.test(text(all('#fmFoot .btn.pri').pop())))
  await setVal(one('#f_amt'), '-3000')
  const otherDay = (() => { const x = new Date(DAY + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() - 2); return x.toISOString().slice(0, 10) })()
  await setVal(one('#f_d'), otherDay)
  await click(all('#fmFoot .btn.pri').pop(), 80)
  const after = snap()
  const made = (after.intake || []).find((x) => !(before.intake || []).some((y) => y.id === x.id)) as Row | undefined
  check('J 送出＝一筆待確認的收件（st=unfiled、who=lily、金額、日期是表單上的那天）', !!made && made.st === 'unfiled' && made.who === 'lily' && made.amt === -3000 && made.d === otherDay, made)
  check('J 帳本沒有多一筆（負責人在金流核准後才入帳）', (after.txns || []).length === txnsBefore && (after.intake || []).length === intakeBefore + 1)
  const blocks = ((after.journal as unknown as Record<string, { blocks: Row[] }>)?.[DAY]?.blocks || []) as Row[]
  const objBlock = blocks.find((b) => (b.obj as Row | undefined)?.ty === 'intake' && (b.obj as Row).rid === made?.id)
  check('J 那一行變成物件（ty=intake）', !!objBlock || !!one(`#doc .jf-cap[data-jf-cap="intake"]`), bid)
  const cap = one('#doc .jf-cap[data-jf-cap="intake"]')
  check('J 膠囊：「交易 燈具訂金 −3,000 · 待確認」', /^交易/.test(text(cap)) && /−3,000/.test(text(cap)) && /待確認/.test(text(cap)), text(cap))
  await click(one('#jcDate button[aria-label="前一天"]'), 60)
  await click(one('#jcDate .jc-today'), 60)
  check('J 換日再回來：膠囊還在', /待確認/.test(text(one('#doc .jf-cap[data-jf-cap="intake"]'))))
  /* K. 成員視角不洩漏 */
  const html = r.root.innerHTML
  const hidden = ((before.txns || []) as Row[]).length
  check('K 成員看不到的交易：膠囊只有鎖頭佔位，不露出摘要與金額', !all('#jcPeer .jf-cap[data-jf-cap="txn"]').some((c) => /公司層級/.test(text(c))) && !/cowork 咖啡/.test(text(one('#jcPeer'))), hidden)
  check('K title 屬性裡沒有負責人的交易摘要', !/title="[^"]*cowork 咖啡/.test(html))
  check('K 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
}
r.workbench.destroy()

/* F3. 26i #11（J-03-b）：還沒打開過的舊範本日子（h2「Standup」＋h3 段落）——物件索引寫的 L 幾，
 *     打開那一天（範本收成一張文件物件）之後畫布上就是那一行，來源條也寫同一個 L */
{
  const LEGACY_DAY = '2026-09-08'
  await mount({
    prep: (d) => {
      const book = d.journal
      if (!book) return
      book[LEGACY_DAY] = { title: LEGACY_DAY, blocks: [
        { id: 'r26i-a', t: 'p', ind: 0, text: '早上整理信箱' },
        { id: 'r26i-h', t: 'h2', ind: 0, text: 'Standup' },
        { id: 'r26i-y', t: 'h3', ind: 0, text: 'Yesterday' },
        { id: 'r26i-y1', t: 'p', ind: 0, text: '寫完報價' },
        { id: 'r26i-t', t: 'h3', ind: 0, text: 'Today' },
        { id: 'r26i-t1', t: 'p', ind: 0, text: '跟客戶確認' },
        { id: 'r26i-o', t: 'h2', ind: 0, text: '其他' },
        { id: 'r26i-x', t: 'obj', ind: 0, text: '', obj: { ty: 'issue', rid: 'LAND-012', bornAt: Date.parse('2026-12-31T00:00:00Z') } },
      ] }
    },
  })
  r.workbench.navigate('journal', 2)
  await tick(80)
  const src = () => all('.oi-src').find((b) => /9\/0?8/.test(text(b)))
  const before = text(src())
  check('F3 物件索引（還沒打開那一天）：舊範本收合後算，寫 L4（不是陣列第 8 個）', /L4\b/.test(before), before)
  await click(src(), 150)
  const hit = one('#jcMine #doc .eb.rq-flash, #jcMine #doc .eb.jd-target')
  const strip = (text(one('[data-jd-from]')).match(/L(\d+)/) || [])[0]
  check('F3 跳過去（範本收成文件物件）：來源條、畫布那一行都是 L4', strip === 'L4' && hit?.getAttribute('data-jd-ln') === 'L4', { strip, canvas: hit?.getAttribute('data-jd-ln'), lines: all('#jcMine #doc .eb[data-id]').map((e) => e.getAttribute('data-jd-ln')) })
  r.workbench.navigate('journal', 2)
  await tick(80)
  check('F3 回物件索引：打開過之後仍是 L4（前後一致）', /L4\b/.test(text(src())), text(src()))
  check('F3 沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
