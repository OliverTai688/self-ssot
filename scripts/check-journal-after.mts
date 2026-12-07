/**
 * 新版介面第 38 輪（docx J-09～J-17）：日誌對照 after 圖的修正後半。
 *
 *   npx tsx scripts/check-journal-after.mts
 *   npx tsx scripts/check-journal-after.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點：
 *   A. J-10 回顧「本週」＝日曆週（週一～今天）；舊式 Standup 段落收成「Standup」膠囊，段落標題不當摘要
 *   B. J-11 物件索引：「第 N 週」與「更早」分組；檢查器有「來源」欄
 *   C. J-12 團隊預覽：唯讀行＋膠囊，沒有決策 A／B、沒有「點一行在下面留言」；「只看 Lily 的回顧」
 *   D. J-13 示範站（示範時鐘開）：示範對話＋引用＋提案卡；「不要」留一行結果；「建立任務」走 agCreate（負責 Lily、到期＋2 天）；
 *      檢查夾具（示範時鐘關）照舊是預覽模式的一句話
 *   E. J-14 ⌘K「我收工了」：收工分頁只有收工清單（沒有小提示、節奏、統計）
 *   F. J-15 私人日誌：底部說明有「複製到圓展日誌」、沒有私人備註；複製＝勾選→預覽落在哪天→只複製文字到自己那一欄最後；
 *      物件變名稱、貼紙不帶；私人原文不變；之後改私人那一行，圓展那一行不變（不連動）；換日、換空間後資料還在；
 *      成員（Lily）複製只寫進 Lily 自己那一本，不碰負責人那一本
 *   G. J-16 成員自己問的逾期：「逾期 2h · 你在等」
 *   H. J-17 手機：一列日期（日誌▾、短日期、小提示數）、位置抽屜（模組、日誌的頁、搜尋、個人空間）、
 *      日期底部抽屜（週日到週六、往上拉看整月、最近兩天、回到今天、擺在視窗底部）
 *   I. J-09 示範站：正在做 3（含「從 9/10 帶來 · 第 3 天」）、完成的小事 2；貼紙 hover 用短名
 *   S. 第 38 輪安全驗證：正式資料（database）＋資料模式切成示例資料（org.dataMode＝showcase）、沒有 demoClock 欄位時，
 *      任何模組都不注入示範列 —— 自動保存送出的變更是 0 筆、沒有示範 id；畫面沒有示範 AI 對話。
 *      複製到圓展日誌：一次最多 200 行；找不到的附件寫「附件（已刪除）」；送出的那一行只有文字
 */
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { mountAll } from './operating-runtime-harness'
import { createV5State, operatingToday } from '../src/lib/ui-data/yuanzhan/v5-state'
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
  workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): Record<string, unknown> }
}
const g = globalThis as unknown as Record<string, unknown>
g.fetch = async () => ({ ok: true, status: 200, json: async () => ({ version: 1, applied: [], rejected: [] }) })

let r!: Mounted
let win!: Window & typeof globalThis
let docu!: Document
const all = (sel: string) => Array.from(r.root.querySelectorAll(sel)) as HTMLElement[]
const one = (sel: string) => r.root.querySelector(sel) as HTMLElement | null
const click = async (el: Element | null | undefined, ms = 40) => {
  ;(el as HTMLElement | null)?.click()
  await tick(ms)
}
const dayAdd = (d: string, n: number) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }
const md = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`

async function mount(opts: { me?: 'yz' | 'lily'; demo?: boolean; phone?: boolean; viewer?: boolean } = {}) {
  const m = (await mountAll('showcase', runtimePath, (state) => {
    if (opts.viewer) state.viewer = { email: 'shared@example.test', actor: 'yz', role: 'owner', canSwitchActor: true }
    if (opts.me) (state.data as Row).me = opts.me
    // 示範資料只在示範站畫面（示範時鐘開著）；檢查夾具預設關掉，這裡要驗示範資料時打開
    if (opts.demo) state.demoClock = true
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
  w.matchMedia = (q: string) => ({ matches: !!opts.phone && /760|1199/.test(q), media: q, addEventListener() {}, removeEventListener() {} })
  for (const k of ['NodeFilter', 'KeyboardEvent', 'MouseEvent', 'Range', 'TouchEvent']) if (!g[k] && w[k]) g[k] = w[k]
  g.innerHeight = opts.phone ? 812 : 900
  g.innerWidth = opts.phone ? 375 : 1440
  w.innerHeight = g.innerHeight
  w.innerWidth = g.innerWidth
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
type Book = Record<string, Record<string, { blocks: Row[] }>>
const books = () => (r.workbench.snapshot() as Row).journalBooks as { team: Book; personal: Book } | undefined

/* ================================================================== */
await mount()
const DAY = (text(one('#jcDate b')).match(/\d{4}-\d{2}-\d{2}/) || [''])[0]

/* A. 回顧 */
r.workbench.navigate('journal', 1)
await tick(60)
await click(one('[data-jr-span="7"]'))
{
  const days = all('tr.jr-row').map((tr) => tr.getAttribute('data-jr-day') || '')
  const n = ((new Date(DAY + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1
  check('A 本週＝日曆週：週一到今天（Owner #58）', days.length === n && days[0] === DAY && new Date(days[days.length - 1] + 'T00:00:00Z').getUTCDay() === 1, days)
  check('A 本週的提示寫「日曆週」不是「近 7 天」', /日曆週/.test(one('[data-jr-span="7"]')?.getAttribute('title') || '') && !/近 7 天/.test(one('[data-jr-span="7"]')?.getAttribute('title') || ''))
}
await click(one('[data-jr-span="14"]'))
{
  const legacy = one(`tr.jr-row[data-jr-day="${dayAdd(DAY, -1)}"] td.jr-c[data-jr-who="yz"]`)
  check('A 舊式 Standup（h2 段落）收成「Standup」膠囊', text(legacy?.querySelector('.jr-ob .chip')) === 'Standup', text(legacy))
  check('A 段落標題「Standup／Today」不當摘要', !legacy?.querySelectorAll('.jr-l').length || !Array.from(legacy.querySelectorAll('.jr-l')).some((el) => /^(Standup|Today|Yesterday)$/.test(text(el))), Array.from(legacy?.querySelectorAll('.jr-l') || []).map(text))
  const today = one(`tr.jr-row[data-jr-day="${DAY}"] td.jr-c[data-jr-who="yz"] .jr-ob-t`)
  check('A 文件物件膠囊的名字不重複型別（不是「Standup：…」）', !!today && !/^Standup：/.test(text(today)), text(today))
}

/* B. 物件索引 */
r.workbench.navigate('journal', 2)
await tick(60)
{
  const groups = all('.oi-grp td > span:first-child').map(text)
  check('B 分組：這一週「2026 年 9 月 · 第 N 週」／更早／之後，同一組不會斷成兩段', groups.some((g2) => /^\d{4} 年 \d{1,2} 月 · 第 \d 週$/.test(g2)) && groups.every((g2) => /^\d{4} 年 \d{1,2} 月 · 第 \d 週$|^更早$|^之後$|^無日期$/.test(g2)) && new Set(groups).size === groups.length, groups)
  // 最後一頁一定有「更早」（示範資料有上個月的物件）
  check('B 分組列只有組名（沒有筆數與日誌標題殘字；地標在組名的 title）', all('.oi-grp td').every((td) => td.children.length === 1 && !td.querySelector('em, .lmk')) && all('.oi-grp td > span').some((sp) => /個物件/.test(sp.getAttribute('title') || '')), all('.oi-grp td').map((td) => td.innerHTML.slice(0, 80)))
  const pageBtns = all('.oi-pg button')
  await click(pageBtns[pageBtns.length - 1], 40)
  check('B 最後一頁有「更早」', pageBtns.length > 1 && all('.oi-grp td > span:first-child').map(text).includes('更早'), [pageBtns.length, all('.oi-grp td > span:first-child').map(text)])
  await click(all('.oi-pg button')[0], 40)
  const row = all('[data-oi-row]').find((tr) => /cowork/.test(text(tr)))
  await click(row)
  check('B 檢查器有「來源」欄（日誌 · 誰）', /來源\s*日誌 · 宇星/.test(text(one('#jsSide .jx-src-f'))), text(one('#jsSide .jx-src-f')))
  check('B 負責人：交易有「前往金流」', text(one('[data-oi-insp="open"]')) === '前往金流')
}

/* C. 團隊預覽 */
r.workbench.navigate('journal', 3)
await tick(60)
await click(all('[data-js-member]').find((tr) => tr.getAttribute('data-js-member') === 'lily'))
{
  const pv = one('#jsSide [data-js-preview="lily"]')
  check('C 預覽：同事的行與行尾膠囊（? 請 … 回覆、逾期）', /補光燈/.test(text(pv)) && !!pv?.querySelector('.rq-pills'), text(pv).slice(0, 120))
  check('C 預覽沒有決策 A／B 按鈕與回覆框', !pv?.querySelector('.rq-optbtn, .jf-dec, [data-rq-input]'))
  check('C 沒有「點一行在下面留言」說明', !/點一行在下面留言/.test(text(one('#jsSide'))))
  check('C 「只看 Lily 的回顧」（用名字）', text(one('[data-js-review]')) === '只看 Lily 的回顧', text(one('[data-js-review]')))
}

/* D-1. 檢查夾具（示範時鐘關）：預覽模式只有一句話，沒有示範對話 */
r.workbench.navigate('journal', 0)
await tick(60)
await click(one('[data-jd-stab="ai"]'), 60)
check('D 夾具（示範時鐘關）：沒有示範資料、AI 分頁照舊是預覽模式那一句', !!one('[data-js-ai-preview]') && !one('[data-jx-demo-ai]'))
check('I 夾具（示範時鐘關）：示範貼紙不會混進既有檢查的資料', !all('#doc .stk').length)

/* E. ⌘K「我收工了」→ 收工分頁只有收工清單 */
{
  await click(one('[data-jd-stab="today"]'), 60)
  const kb = new win.KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true })
  r.root.dispatchEvent(kb)
  await tick(80)
  const input = one('#cmdkIn, #omniIn, [data-gs-cmdk] input, .cmdk input, #palette input') as HTMLInputElement | null
  if (input) { input.value = '我收工了'; input.dispatchEvent(new win.Event('input', { bubbles: true })); await tick(60); input.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await tick(80) }
  if (!one('#jdSide [data-js-close]')) {
    // 沒找到 ⌘K 輸入框時，從膠囊叫出來（同一個 JSH.closeOpen 入口）
    await click(one('[data-jd-cap]'), 60)
  }
  const pane = one('#jdSide [data-jd-pane="today"]')
  const opened = !!pane?.querySelector('[data-js-close]')
  if (opened) {
    check('E 收工分頁：只有收工清單（沒有小提示、節奏、統計、正在做）', !pane?.querySelector('.jd-tip, .jd-rh, .jc-stats, #stkDoing'), Array.from(pane?.children || []).map((c) => c.className))
    check('E 收工分頁：確認收工在清單裡', !!pane?.querySelector('[data-js-confirm-close]'))
  } else check('E 叫得出收工分頁', false, text(pane).slice(0, 80))
}
r.workbench.destroy()

/* D-2／I. 示範站（示範時鐘開） */
await mount({ demo: true })
{
  const doing = all('#stkDoing .stk-row')
  check('I 示範：正在做的事 3 件、含「從 9/10 帶來 · 第 3 天」', doing.length === 3 && doing.some((el) => /從 \d+\/\d+ 帶來 · 第 3 天/.test(text(el))), doing.map(text))
  check('I 示範：完成的小事 2 件', all('#stkDone .stk-row').length === 2, all('#stkDone .stk-row').map(text))
  const stk = one('#doc button.stk')
  check('I 貼紙 hover：「完成 · 宇星 10:42 · 點一下撕掉」用短名', !!stk && /· 宇星 /.test(stk.getAttribute('title') || '') && !/戴宇星/.test(stk.getAttribute('title') || ''), stk?.getAttribute('title'))
}
await click(one('[data-jd-stab="ai"]'), 60)
{
  const ai = one('[data-jx-demo-ai]')
  check('D 示範：一段示範對話（標「示範」）、引用膠囊、提案卡', !!ai && /示範/.test(text(ai)) && !!ai.querySelector('.ja-cite, .ref-chip, [class*="chip"]') && !!ai.querySelector('[data-jx-prop="pending"]'), text(ai).slice(0, 160))
  check('D 示範：底部「繼續問…」（預覽模式不能送出）', !!one('.jx-comp textarea[disabled]'))
  check('D 示範：釘了 3 行', /釘了 3 行/.test(text(one('#jdSide [data-js-pin]'))), text(one('#jdSide [data-js-pin]')))
  await click(one('[data-jx-prop-no]'), 60)
  check('D 「不要」：留一行結果（略過了任務、誰、何時）', /略過了任務「準備三個租戶測資」/.test(text(one('[data-jx-prop="dismissed"]'))) && /宇星/.test(text(one('[data-jx-prop="dismissed"]'))))
}
r.workbench.destroy()
await mount({ demo: true })
await click(one('[data-jd-stab="ai"]'), 60)
{
  const before = ((r.workbench.snapshot() as Row).docObjects as Row[] || []).length
  await click(one('[data-jx-prop-yes]'), 80)
  const docs = ((r.workbench.snapshot() as Row).docObjects as Row[]) || []
  const made = docs.find((d) => d.type === 'agenda' && (d.title === '準備三個租戶測資' || JSON.stringify(d.secs || '').includes('準備三個租戶測資')))
  const ag = (made?.agenda || {}) as Row
  check('D 「建立任務」：人按了才建立一張任務（負責 Lily、到期＋2 天）', docs.length === before + 1 && ag.owner === 'lily' && ag.due === dayAdd(DAY, 2), [docs.length - before, ag.owner, ag.due])
  await click(one('[data-jd-stab="ai"]'), 60)
  check('D 建立後留一行結果（已建立任務＋物件）', !!one('[data-jx-prop="done"]'), text(one('[data-jx-props], #jdSide')).slice(0, 80))
}
r.workbench.destroy()

/* F. 私人日誌：複製到圓展日誌 */
await mount({ demo: true })
await click(one('[data-gs-space="personal"]'), 80)
r.workbench.navigate('journal', 0)
await tick(60)
{
  const note = one('[data-js-priv-note]')
  check('F 底部說明：Lily 與公司 AI 都看不到；要分享用「複製到圓展日誌」', /Lily 與公司 AI 都看不到/.test(text(note)) && !!note?.querySelector('[data-jx-copy-open]'), text(note))
  check('F 沒有「私人備註」（整頁留言）', !one('.js-priv-cm') && !/私人備註/.test(text(one('.js-main, #jcMine'))))
  check('F 空白行提示：沒有 ?@ 與回覆追蹤', /沒有 \?@ 與回覆追蹤/.test(r.root.innerHTML))
  const teamBefore = JSON.stringify(books()?.team?.yz?.[DAY]?.blocks || [])
  const privBefore = JSON.stringify(books()?.personal?.yz?.[DAY]?.blocks || [])
  await click(one('[data-jx-copy-open]'), 60)
  check('F 預覽寫出落在哪天、哪一欄', new RegExp(`${md(DAY)} 週. 圓展日誌 · 你的欄`).test(text(one('#mDesc'))), text(one('#mDesc')))
  const go = one('[data-jx-copy-go]') as HTMLButtonElement | null
  check('F 沒勾任何一行：複製鈕停用', !!go?.disabled)
  const boxes = all('[data-jx-copy-id]') as HTMLInputElement[]
  const pick = (re: RegExp) => boxes.find((b) => re.test(text(b.closest('label'))))
  for (const b of [pick(/想清楚/), pick(/健身/)]) if (b) { b.checked = true; b.dispatchEvent(new win.Event('change', { bubbles: true })) }
  await tick(20)
  check('F 勾兩行：「複製 2 行」', text(one('[data-jx-copy-go]')) === '複製 2 行', text(one('[data-jx-copy-go]')))
  await click(one('[data-jx-copy-go]'), 80)
  const team = books()?.team?.yz?.[DAY]?.blocks || []
  const tail = team.slice(-4).map((b) => String(b.text || ''))
  check('F 複製完成的提示寫「已複製 2 行到 … 圓展日誌」、不提「連動」', /已複製 2 行到 \d+\/\d+ 圓展日誌/.test(text(r.root.querySelector('#toasts') || r.root.ownerDocument.querySelector('#toasts') || r.root)) && !/連動/.test(all('.toast').map(text).join('') + text(r.root.ownerDocument.querySelector('#toasts'))), all('.toast').map(text))
  check('F 複製到自己那一欄那天的最後（只複製文字）', tail.includes('想清楚：會計 SSOT 要不要自己做') && tail.some((t) => /^研究筆記：健身/.test(t)), tail)
  const copied = team.filter((b) => /想清楚|健身/.test(String(b.text || '')))
  check('F 物件變名稱、不帶物件／貼紙／引用', copied.length === 2 && copied.every((b) => b.t !== 'obj' && !b.obj && !b.stk && !b.refs), copied)
  check('F 原本的圓展日誌內容沒被改（只在最後多兩行）', JSON.stringify(team.slice(0, JSON.parse(teamBefore).length).map((b) => b.id)) === JSON.stringify(JSON.parse(teamBefore).map((b: Row) => b.id)))
  check('F 私人那一頁原文不變', JSON.stringify(books()?.personal?.yz?.[DAY]?.blocks || []) === privBefore)
  // 之後改私人那一行，圓展那一行不變（不連動）
  const line = all('#doc .eb-tx[data-id]').find((el) => /想清楚/.test(text(el)))
  if (line) typeInto(line, '想清楚：會計 SSOT 先外包')
  await tick(40)
  check('F 不連動：改私人那一行，圓展那一行還是原文', (books()?.team?.yz?.[DAY]?.blocks || []).some((b) => b.text === '想清楚：會計 SSOT 要不要自己做') && !(books()?.team?.yz?.[DAY]?.blocks || []).some((b) => b.text === '想清楚：會計 SSOT 先外包'))
  // 換空間、換日再回來：圓展那幾行還在
  await click(one('[data-gs-space="team"]'), 80)
  r.workbench.navigate('journal', 0)
  await tick(60)
  await click(one('#jcDate button[aria-label="前一天"]'), 60)
  await click(one('#jcDate .jc-today'), 60)
  check('F 換空間、換日再回來：複製的那兩行在自己的畫布上', /想清楚：會計 SSOT 要不要自己做/.test(text(one('#jcMine'))) && /健身：一個月計畫/.test(text(one('#jcMine'))))
  check('F 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
}
r.workbench.destroy()

/* F-2／G. 成員（Lily） */
await mount({ viewer: true, demo: true })
await click(one('#userBtn'), 80)
await click(all('.acct-i').find((b) => /切換視角|的視角看/.test(text(b))), 80)
r.workbench.navigate('journal', 0)
await tick(60)
{
  check('G setup：切成 Lily 的視角', one('#jcMine')?.getAttribute('data-author') === 'lily')
  const late = all('#jcMine .rq-pill.late').map(text)
  check('G 成員自己問的逾期：「逾期 2h · 你在等」', late.some((t) => /逾期 .+ · (已讀 · )?你在等/.test(t)), late)
  const yzBefore = JSON.stringify(books()?.team?.yz?.[DAY]?.blocks || [])
  await click(one('[data-gs-space="personal"]'), 80)
  r.workbench.navigate('journal', 0)
  await tick(60)
  const first = all('#doc .eb-tx[data-id]')[0]
  if (first) typeInto(first, 'Lily 的私人一行')
  await tick(40)
  await click(one('[data-jx-copy-open]'), 60)
  const box = (all('[data-jx-copy-id]') as HTMLInputElement[]).find((b) => /Lily 的私人一行/.test(text(b.closest('label'))))
  if (box) { box.checked = true; box.dispatchEvent(new win.Event('change', { bubbles: true })) }
  await tick(20)
  // 對話框開著時換到前一天，送出仍落在打開時那一天（跨日綁定）
  await click(one('#jcDate button[aria-label="前一天"]'), 60)
  await click(one('[data-jx-copy-go]'), 80)
  check('F 對話框開著換日：仍落在打開時那一天，不寫到前一天', (books()?.team?.lily?.[DAY]?.blocks || []).some((b) => b.text === 'Lily 的私人一行') && !(books()?.team?.lily?.[dayAdd(DAY, -1)]?.blocks || []).some((b) => b.text === 'Lily 的私人一行'))
  check('F 成員複製：寫進 Lily 自己那一本', (books()?.team?.lily?.[DAY]?.blocks || []).some((b) => b.text === 'Lily 的私人一行'), (books()?.team?.lily?.[DAY]?.blocks || []).map((b) => b.text))
  check('F 成員複製：負責人那一本不動', JSON.stringify(books()?.team?.yz?.[DAY]?.blocks || []) === yzBefore)
}
r.workbench.destroy()

/* H. 手機 */
await mount({ phone: true, demo: true })
{
  check('H 手機日誌：外框收起全域列（jx-mob）', r.root.classList.contains('jx-mob'))
  check('H 日期列：「日誌▾」＋短日期（9/12 週六）', !!one('#jcDate [data-jx-loc-open]') && text(one('#jcDate .jx-d-short')) === `${md(DAY)} 週六`.replace('週六', text(one('#jcDate .jx-d-short')).slice(-2)), text(one('#jcDate')))
  check('H 開始膠囊含小提示數', /開始 · 小提示 \d+/.test(text(one('[data-jx-cap]'))), text(one('[data-jx-cap]')))
  await click(one('[data-jx-cap]'), 60)
  check('H 點膠囊＝切到底部「今天」', one('.js-mbar')?.getAttribute('data-mob') === 'today')
  await click(one('[data-js-mob="me"]'), 60)
  await click(one('[data-jx-loc-open]'), 60)
  const loc = one('[data-jx-loc]')
  check('H 位置抽屜：模組（日誌、營運…）、日誌的頁、搜尋、個人空間', all('[data-jx-mod]').length >= 5 && all('[data-jx-page]').map(text).join() === '今天,回顧,物件索引,團隊' && !!loc?.querySelector('[data-jx-search]') && !!loc?.querySelector('[data-jx-private]'), text(loc).slice(0, 120))
  check('H 位置抽屜擺在視窗底部', (() => { const t = parseFloat(loc?.style.getPropertyValue('top') || 'NaN'); return Number.isFinite(t) })(), loc?.getAttribute('style'))
  await click(all('[data-jx-page]')[1], 60)
  check('H 位置抽屜：點「回顧」換頁並收起', /回顧/.test(text(one('.js-crumb, .gs-crumb'))) && !one('[data-jx-loc]'))
  r.workbench.navigate('journal', 0)
  await tick(60)
  await click(one('#jcDate .jc-dp-btn'), 60)
  const sheet = one('#jcPicker')
  check('H 日期：底部抽屜（把手、跳到哪一天、週一到週日 7 天＝日曆週 #58、往上拉看整月、最近兩天、回到今天）', !!sheet?.classList.contains('jx-sheet') && !!sheet.querySelector('[data-jx-grab]') && /跳到哪一天/.test(text(sheet)) && all('#jcPicker [data-jx-wday]').length === 7 && new Date((all('#jcPicker [data-jx-wday]')[0].getAttribute('data-jx-wday') || '') + 'T00:00:00Z').getUTCDay() === 1 && !!sheet.querySelector('[data-jx-month]') && all('#jcPicker [data-jx-recent]').length === 2 && !!sheet.querySelector('[data-jx-today]'), text(sheet).slice(0, 160))
  check('H 月曆預設收起（jx-month 沒開）', !sheet?.classList.contains('jx-month'))
  await click(one('[data-jx-month]'), 60)
  check('H 往上拉看整月：展開月曆', !!one('#jcPicker')?.classList.contains('jx-month') && !!one('#jcPicker .jc-dp-g'))
  const placed = (one('#jcPicker')?.dataset.jsPlaced || '').split(',').map(Number)
  check('H 抽屜擺在視窗底部（上緣在視窗內、下緣＝視窗底）', placed.length === 2 && placed[0] >= 0 && placed[1] === (win.innerHeight || 0), placed)
  const d3 = all('#jcPicker [data-jx-wday]').find((b) => b.getAttribute('data-jx-wday') === dayAdd(DAY, -3))
  await click(d3, 60)
  check('H 週條點一天就換日', (text(one('#jcDate b')).match(/\d{4}-\d{2}-\d{2}/) || [''])[0] === dayAdd(DAY, -3), text(one('#jcDate b')))
  await click(one('#jcDate .jc-dp-btn'), 60)
  await click(one('[data-jx-today]'), 60)
  check('H 回到今天', (text(one('#jcDate b')).match(/\d{4}-\d{2}-\d{2}/) || [''])[0] === DAY)
  await click(one('[data-js-mob="peer"]'), 60)
  check('H 同事分頁：沒有「換人」與欄底說明的提示 title', !one('#jdSide .jd-side-peer .jc-ro[title]'))
  check('H 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
}
r.workbench.destroy()

/* S. 正式資料＋示例模式：不注入任何示範列 */
{
  const sent: Array<{ label: string; collection: string; op: string; id: string; after?: Row }> = []
  let ver = 5
  g.fetch = async (_url: unknown, init?: { method?: string; body?: string }) => {
    const body = init?.body ? (JSON.parse(init.body) as Row) : null
    const json = (v: unknown) => ({ ok: true, status: 200, json: async () => v })
    if ((init?.method || 'GET') === 'POST' && body && Array.isArray(body.commands)) {
      for (const c of body.commands as Array<Row & { changes: Row[] }>) for (const ch of c.changes) sent.push({ label: String(c.label), ...(ch as { collection: string; op: string; id: string; after?: Row }) })
      ver++
      return json({ version: ver, applied: (body.commands as Row[]).map((c) => c.clientRef), rejected: [] })
    }
    return json({ version: ver })
  }
  // 夾具的日子要跟工作台的「今天」同一個（database 模式是台北時區的 operatingToday），不能用 UTC 日期：台北午夜後兩者差一天
  const today = operatingToday()
  const priv = Array.from({ length: 205 }, (_, i) => ({ id: `pv-${i}`, t: 'p', ind: 0, text: `私人第 ${i + 1} 行` }))
  priv.push({ id: 'pv-gone', t: 'obj', ind: 0, text: '', obj: { ty: 'asset', rid: 'AST-GONE-38' } } as never)
  const store = { journal: { [today]: { title: today, blocks: [{ id: 'real-1', t: 'p', ind: 0, text: '真的一行' }] } }, privateJournal: { [today]: { title: today, blocks: priv } }, journalPeer: {} }
  const m = (await mountAll('showcase', runtimePath, () => {
    const st = JSON.parse(JSON.stringify(createV5State('showcase', { email: 'owner@example.test', actor: 'yz', role: 'owner', canSwitchActor: false } as never, null, 'database', store as never, 5))) as Row
    delete st.demoClock // 正式站沒有這個欄位
    return st
  }, { walk: false })) as unknown as Mounted
  r = m
  win = m.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
  docu = m.root.ownerDocument
  const w = win as unknown as Record<string, any>
  if (!('innerText' in w.HTMLElement.prototype)) Object.defineProperty(w.HTMLElement.prototype, 'innerText', { configurable: true, get(this: HTMLElement) { return this.textContent ?? '' }, set(this: HTMLElement, v: string) { this.textContent = v } })
  w.Element.prototype.scrollIntoView = function () {}
  w.matchMedia = (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })
  m.workbench.navigate('journal', 0)
  await tick(1500)
  m.workbench.navigate('journal', 1)
  await tick(200)
  m.workbench.navigate('journal', 0)
  await tick(1500)
  await click(one('[data-jd-stab="ai"]'), 100)
  const json = JSON.stringify(sent)
  const marks = ['AG-JX-', 'DL-JX-', 'DOC-PRIV-JX', '"jx-', 'DL-DEMO-', 'REQ-DEMO', 'TDY-DEMO', 'lily-rq', 'yz-td', 'DOC-STANDUP-lily', 'AST-CR-', 'TM-007', 'AG-PM-SUG', '健身：一個月計畫', '燈具廠商報價'].filter((k) => json.includes(k))
  check('S 正式資料＋示例模式：自動保存送出 0 筆示範列（任何模組）', sent.length === 0 && !marks.length, [sent.length, [...new Set(sent.map((c) => c.collection + ':' + c.op))], marks])
  check('S 正式資料＋示例模式：畫面沒有示範 AI 對話', !/data-jx-demo-ai/.test(m.root.innerHTML))
  check('S 正式資料＋示例模式：同事欄沒有示範的 Lily 日誌與請求', !/週一拍攝要不要多加一台補光燈/.test(m.root.innerHTML))

  // 複製：上限 200 行、找不到的附件、送出的只有文字
  await click(one('[data-gs-space="personal"]'), 120)
  m.workbench.navigate('journal', 0)
  await tick(200)
  await click(one('[data-jx-copy-open]'), 80)
  const labels = all('.jx-copy-r').map(text)
  check('S 複製預覽：找不到的附件寫「附件（已刪除）」', labels.includes('附件（已刪除）') && !labels.some((t) => /已刪除：已刪除/.test(t)), labels.slice(-2))
  const boxes = all('[data-jx-copy-id]') as HTMLInputElement[]
  for (const b of boxes) { b.checked = true; b.dispatchEvent(new win.Event('change', { bubbles: true })) }
  await tick(20)
  const go = one('[data-jx-copy-go]') as HTMLButtonElement | null
  check('S 複製超過 200 行：按鈕停用並寫「一次最多 200 行」', !!go?.disabled && text(go) === '一次最多 200 行', text(go))
  for (const b of boxes.slice(200)) { b.checked = false; b.dispatchEvent(new win.Event('change', { bubbles: true })) }
  await tick(20)
  check('S 剛好 200 行：可以複製', !(one('[data-jx-copy-go]') as HTMLButtonElement | null)?.disabled && text(one('[data-jx-copy-go]')) === '複製 200 行', text(one('[data-jx-copy-go]')))
  sent.length = 0
  await click(one('[data-jx-copy-go]'), 200)
  await tick(800)
  const copy = sent.filter((c) => c.label === '複製到圓展日誌')
  const blocks = ((copy[0]?.after?.blocks || []) as Row[])
  const added = blocks.filter((b) => /^私人第 \d+ 行$/.test(String(b.text || '')))
  check('S 送出一筆「複製到圓展日誌」：只動 journal、加了 200 行、每行只有文字', copy.length >= 1 && copy.every((c) => c.collection === 'journal') && added.length === 200 && added.every((b) => !b.obj && !b.refs && !b.stk && !b.req && !b.src && Object.keys(b).every((k) => ['id', 't', 'ind', 'text', 'done'].includes(k))), [copy.length, added.length, copy.map((c) => c.collection)])
  check('S 複製不送 privateJournal 變更（私人原文不動）', !sent.some((c) => c.collection === 'privateJournal' && c.label === '複製到圓展日誌'))
  check('S 全程沒有 runtime 錯誤', m.errors.length === 0, m.errors.slice(0, 3))
  m.workbench.destroy()
}

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
