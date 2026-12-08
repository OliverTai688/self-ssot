/**
 * 畫面的寫入入口跟伺服器同一套規則（PLN-077 · SSOT-10，審查決定 D19）。
 *
 *   npx tsx scripts/check-write-permissions-ui.mts
 *
 * 伺服器端的規則由 ops:roundtrip 驗（operating-commands.service.ts）。這一支驗畫面：
 * 伺服器會擋的寫入，成員在畫面上就拿不到入口，不用填完才被拒絕。
 *   A. # 選單：成員看不到「交易」（帳本只有負責人記），負責人看得到。
 *   B. 不參與的專案：期與階段的狀態、新增階段、整理專案硬碟都直接說明原因。
 *   C. 自己帶的專案：期的狀態照常可以改。
 *   D. 出勤（SSOT-14，D18）：負責人看得到「鎖定本月」；鎖定的月份裡成員沒有輸入框、也沒有「更正」。
 * 被拒之後換回伺服器內容、合併不把別人的列算成自己的，由 check-operating-persistence 驗。
 */
import { operatingToday } from '../src/lib/ui-data/yuanzhan/v5-state'
import { mountAll } from './operating-runtime-harness'

let pass = 0
let fail = 0
function check(label: string, ok: unknown, detail?: unknown) {
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === undefined ? '' : '   → ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))}`)
}
const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))
const text = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()
type Root = HTMLElement
type Mounted = { root: Root; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void } }

function polyfill() {
  const g = globalThis as unknown as Record<string, unknown>
  const win = g.window as Record<string, unknown>
  for (const key of ['NodeFilter', 'InputEvent', 'Range']) if (win[key] && !g[key]) g[key] = win[key]
  g.innerHeight = 900
  g.innerWidth = 1400
  const range = (win.Range as { prototype: Record<string, unknown> }).prototype
  if (!range.getBoundingClientRect) range.getBoundingClientRect = () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0 })
  ;((win.Element as { prototype: Record<string, unknown> }).prototype).scrollIntoView = function () {}
  const proto = (globalThis as unknown as { HTMLElement: { prototype: object } }).HTMLElement.prototype
  if (Object.getOwnPropertyDescriptor(proto, 'innerText')) return
  Object.defineProperty(proto, 'innerText', {
    configurable: true,
    get(this: HTMLElement) { return this.textContent || '' },
    set(this: HTMLElement, value: string) { this.textContent = value },
  })
}

function typeInto(target: HTMLElement, value: string) {
  const doc = target.ownerDocument
  const win = doc.defaultView!
  target.dispatchEvent(new win.Event('focusin', { bubbles: true }))
  target.textContent = value
  const range = doc.createRange()
  range.selectNodeContents(target)
  range.collapse(false)
  const sel = doc.getSelection()!
  sel.removeAllRanges()
  sel.addRange(range)
  target.dispatchEvent(new win.Event('input', { bubbles: true }))
}

const all = (root: Root, sel: string) => Array.from(root.querySelectorAll(sel)) as HTMLElement[]
const toasts = (root: Root) => all(root.ownerDocument.body as unknown as Root, '.toast').map((el) => text(el)).join(' | ')
/** 第 37 輪 G-20：權限的拒絕卡（貼著剛按的按鈕，不是 toast）。 */
const refusals = (root: Root) => all(root, '[data-g20-refuse]').map((el) => text(el)).join(' | ')
async function click(el: HTMLElement | null | undefined) {
  if (!el) throw new Error('找不到要點的元素')
  el.click()
  await tick(5)
}
async function tab(root: Root, name: string) {
  await click(all(root, '#tabs .tab').find((el) => text(el).includes(name)))
}

/* ------------------------------------------------------------------ */
/* A. # 選單                                                           */
/* ------------------------------------------------------------------ */
async function summonItems(me: 'yz' | 'lily') {
  const r = (await mountAll('showcase', process.env.UI_RUNTIME || undefined, (state) => {
    polyfill()
    ;(state.data as Record<string, unknown>).me = me
  }, { walk: false })) as unknown as Mounted
  r.workbench.navigate('journal', 0)
  await tick(10)
  // 成員那一天已經寫了字，沒有空行；任何一行都可以打 #。
  const lines = all(r.root, '#doc .eb-tx[data-id]')
  const line = lines.find((el) => !(el.textContent || '').trim()) || lines[lines.length - 1]
  if (line) typeInto(line, '#')
  await tick(10)
  const items = all(r.root, '#summonList .summon-i').map((el) => text(el))
  const errors = r.errors.slice()
  r.workbench.destroy()
  return { items, opened: !!line, errors }
}
{
  const owner = await summonItems('yz')
  const member = await summonItems('lily')
  check('A · 負責人的 # 選單有「交易」', owner.items.some((t) => t.includes('交易')), owner.items)
  check('A · 成員的 # 選單打得開', member.opened && member.items.length > 0, member.items)
  // assert-change: Owner 2026-12-06 決定 #39「成員可以在日誌用 # 召喚交易，先成待確認、負責人在金流核准才入帳」，原斷言要求成員沒有交易；伺服器守門（成員不能直接入帳）由 roundtrip 與第 27 輪檢查驗。
  check('A · 成員的 # 選單有「交易」且標待確認（Owner #39）', member.items.some((t) => /交易.*待確認/.test(t)), member.items)
  check('A · 全程沒有 runtime 錯誤', owner.errors.length + member.errors.length === 0, [...owner.errors, ...member.errors].slice(0, 3))
}

/* ------------------------------------------------------------------ */
/* B／C. 專案的期、階段與專案硬碟                                        */
/* ------------------------------------------------------------------ */
async function projectAsMember(leads: boolean) {
  const r = (await mountAll('showcase', process.env.UI_RUNTIME || undefined, (state) => {
    polyfill()
    const data = state.data as Record<string, unknown> & { projects: Array<Record<string, unknown>>; issues: Array<Record<string, unknown>> }
    data.me = 'lily'
    // 第二個專案（示範資料有兩期、七個階段）：lily 只在 leads 為 true 時帶它，其餘工作都不是她的。
    // 第一個專案的示範任務會指派給 lily（pmSeedDemo），所以不用它。
    data.projects.forEach((p, i) => { p.owner = leads && i === 1 ? 'lily' : 'yz' })
    data.issues.forEach((t) => { if (t.owner === 'lily') t.owner = 'yz' })
  }, { walk: false })) as unknown as Mounted
  r.workbench.navigate('project', 0)
  await tick(5)
  const select = r.root.querySelector('.pm-ph-switch select') as HTMLSelectElement | null
  const second = select ? Array.from(select.options)[1] : null
  if (select && second) {
    select.value = second.value
    select.dispatchEvent(new (r.root.ownerDocument.defaultView as unknown as { Event: typeof Event }).Event('change', { bubbles: true }))
    await tick(5)
  }
  return r
}
{
  const r = await projectAsMember(false)
  await tab(r.root, '計劃')
  const cycleChip = r.root.querySelector('.pm-pl-cycle-h .pm-stc') as HTMLElement | null
  const stageChip = r.root.querySelector('.pm-pl-stage-h .pm-stc') as HTMLElement | null
  check('B · 夾具裡有期與階段可以點', !!cycleChip && !!stageChip)
  await click(cycleChip)
  // assert-change: after G-20 錯誤與權限不走 toast（第 37 輪）——權限的拒絕改成貼著按鈕的拒絕卡 [data-g20-refuse]；改驗新位置，並驗 toast 裡沒有它
  check('B · 不帶這個專案：點期的狀態直接說明，不打開選單', /只有專案負責人/.test(refusals(r.root)) && !/只有專案負責人/.test(toasts(r.root)) && !r.root.querySelector('.pm-pop-o'), refusals(r.root) || toasts(r.root))
  await click(stageChip)
  // assert-change: after G-20 錯誤與權限不走 toast（第 37 輪）——權限的拒絕改成貼著按鈕的拒絕卡 [data-g20-refuse]；改驗新位置，並驗 toast 裡沒有它
  check('B · 不參與這個專案：點階段的狀態直接說明', /只有參與這個專案的人/.test(refusals(r.root)) && !/只有參與這個專案的人/.test(toasts(r.root)) && !r.root.querySelector('.pm-pop-o'), refusals(r.root) || toasts(r.root))
  const addStage = all(r.root, '.pm-pl-cycle-h button').find((b) => text(b).includes('階段'))
  if (addStage) await click(addStage)
  // assert-change: 第 26 輪補缺 26h——不能整理的人「＋階段」整顆不畫（原本畫了、按了才擋）；改驗沒有按鈕，且仍沒有打開表單（更嚴）
  check('B · 不參與這個專案：「＋階段」不畫、也沒有表單', !addStage && !r.root.querySelector('[id="f_label"]'), toasts(r.root))
  await tab(r.root, '檔案')
  // 檔案分頁預設是雲端資料夾（只在正式資料顯示）；專案硬碟在「系統上傳」。
  // 第 10 輪（P-11／P-13）：切換鈕合進檔案左樹；不參與的專案整頁不顯示檔案（伺服器 drive:read 同一條）。
  const sysNode = r.root.querySelector('[data-pmf-node="system"]') as HTMLElement | null
  if (sysNode) await click(sysNode)
  const addFolder = all(r.root, 'button').find((b) => text(b) === '資料夾' || text(b).endsWith(' 資料夾') || /啟用並建立預設資料夾/.test(text(b)))
  if (addFolder) {
    await click(addFolder)
    // assert-change: after G-20 錯誤與權限不走 toast（第 37 輪）——權限的拒絕改成貼著按鈕的拒絕卡 [data-g20-refuse]；改驗新位置，並驗 toast 裡沒有它
    check('B · 不參與這個專案：整理專案硬碟直接說明', /只有參與這個專案的人可以整理專案硬碟|請專案負責人建立/.test(refusals(r.root)) && !r.root.querySelector('[id="f_name"]'), refusals(r.root) || toasts(r.root))
  } else
    check(
      'B · 不參與這個專案：檔案頁只說明「只給參與的人」，沒有整理入口、也沒有檔案資料（第 10 輪）',
      /只給參與這個專案的人/.test(text(r.root.querySelector('.pm-view-drive'))) && !r.root.querySelector('[data-ssot-tbl="pmfCloud"],[data-ssot-tbl="pmfInbox"],[data-pmf-drop]'),
      text(r.root.querySelector('#inner')).slice(0, 200),
    )
  check('B · 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}
{
  const r = await projectAsMember(true)
  await tab(r.root, '計劃')
  await click(r.root.querySelector('.pm-pl-cycle-h .pm-stc') as HTMLElement | null)
  // assert-change: after G-20 錯誤與權限不走 toast（第 37 輪）——權限的拒絕改成貼著按鈕的拒絕卡 [data-g20-refuse]；改驗新位置，並驗 toast 裡沒有它
  check('C · 自己帶的專案：期的狀態照常打開選單', !!r.root.querySelector('.pm-pop-o') && !/只有專案負責人/.test(refusals(r.root) + toasts(r.root)), refusals(r.root) || toasts(r.root))
  check('C · 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* D. 出勤鎖定                                                         */
/* ------------------------------------------------------------------ */
async function timesheetAs(me: 'yz' | 'lily', lockedMonth: boolean) {
  // showcase 的「今天」是固定的示範日（state.referenceDate），出勤頁預設看那個月。
  const today = String((await import('../src/lib/ui-data/yuanzhan/v5-state')).createV5State('showcase').referenceDate || operatingToday())
  const ym = today.slice(0, 7)
  // 這個月 15 日所在那一週的週一：整週都在這個月裡。
  const mid = new Date(`${ym}-15T00:00:00Z`)
  mid.setUTCDate(mid.getUTCDate() - ((mid.getUTCDay() + 6) % 7))
  const from = mid.toISOString().slice(0, 10)
  const r = (await mountAll('showcase', process.env.UI_RUNTIME || undefined, (state) => {
    polyfill()
    const data = state.data as Record<string, unknown>
    data.me = me
    data.timesheet = {
      lily: [
        { wk: 'W-confirmed', from, days: [480, 480, 0, 0, 0, 0, 0], est: Array(7).fill(0), st: 'confirmed', conf: today, alloc: {} },
      ],
      __settings: { published: true, publishedAt: today, normal: { lily: 130 }, ...(lockedMonth ? { locks: { [ym]: { at: today, by: 'yz' } } } : {}) },
    }
  }, { walk: false })) as unknown as Mounted
  r.workbench.navigate('capacity', 3)
  await tick(10)
  return r
}
{
  const owner = await timesheetAs('yz', false)
  check('D · 負責人在出勤頁看得到「鎖定」', all(owner.root, '#inner button').some((b) => /^鎖定 \d+ 月$/.test(text(b))), all(owner.root, '#inner button').map(text).slice(0, 12))
  check('D · 全程沒有 runtime 錯誤（負責人）', owner.errors.length === 0, owner.errors.slice(0, 3))
  owner.workbench.destroy()

  const open = await timesheetAs('lily', false)
  check('D · 沒鎖定時，成員已確認的週有「更正」', all(open.root, '#inner button').some((b) => text(b) === '更正'), all(open.root, '#inner button').map(text).slice(0, 12))
  open.workbench.destroy()

  const shut = await timesheetAs('lily', true)
  const body = text(shut.root.querySelector('#inner'))
  check('D · 鎖定的月份：成員看到「已鎖定」', /已鎖定/.test(body), body.slice(0, 200))
  check('D · 鎖定的月份：沒有「更正」', !all(shut.root, '#inner button').some((b) => text(b) === '更正'), all(shut.root, '#inner button').map(text).slice(0, 12))
  check('D · 鎖定的月份：沒有可以輸入的時間格', all(shut.root, '#inner table input').length === 0)
  check('D · 全程沒有 runtime 錯誤（成員）', shut.errors.length + open.errors.length === 0, [...open.errors, ...shut.errors].slice(0, 3))
  shut.workbench.destroy()
}

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
