/**
 * 新版介面第 7 輪（PLN-077 · docx 第 7 章 J-04～J-09）：日誌 › 今天的物件、留言與回覆。
 *
 *   npx tsx scripts/check-journal-objects.mts
 *   npx tsx scripts/check-journal-objects.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的打字、點、按鍵：
 *   A. # 選單（J-05）：分組 物件 → 文件模板 → 格式；右邊預覽家在哪、按 Enter 會怎樣、會帶進表單的值、成員限制
 *   B. 召喚表單在右側（J-06）：那一行「建立中 · 右側填表」；右側「檢查器」分頁的新建表單（新建 · 從 M/D Ln 召喚、
 *      家在帳本、建立交易、日期欄）；不變暗；⌘Enter 建立走 commit、日期照表單；游標回到下一行
 *   C. Esc 取消：表單收起、那一行的字還在、游標回到原本那一行、沒有建出東西
 *   D. 注音不被打斷：表單裡選字中的 Enter／Esc 不建立、不取消；畫布選字中按 Esc 不關檢查器、不重畫 #doc
 *   E. 物件檢查器（J-07）：點物件開在右側（不變暗）、來源行、中文欄名、狀態就地改走 commit；
 *      hover 摘要卡、Space 開檢查器；Esc 在檢查器裡關掉並回到畫布
 *   F. 權限（SSOT-16）：成員看負責人的工作 —— 不能就地改狀態、編輯鈕停用；文件頁唯讀、沒有刪除；
 *      議題被指派的負責人可以改標題（內容仍唯讀）
 *   G. 文件物件的專屬畫布（J-08）：中間畫布切換、麵包屑「回到日誌 L1」、右側作者／同步／完成章／嵌在／按鈕；
 *      Esc 回到日誌那一行；段落裡 ⌘Z 只還原那一段（JRN-13）
 *   H. 回覆（J-04）：對方問我的回覆框長在對方那一行下面（不在我畫布底部重複）；回覆並結案；決策卡 A／B；
 *      右側回覆分頁分組、剩餘時間膠囊說明規則、延後寫理由；整頁留言；專注時退回原本的卡片
 *   I. 節奏格明細浮層（第 6 輪驗證）：點一下固定開著、Tab 進到浮層的按鈕、Esc 關並回到那一格；日曆兩人寫過的點加深
 *   J. 貼紙（J-09）：正在做的事兩人合併、標頭像；完成的小事可收合
 */
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { mountAll } from './operating-runtime-harness'
import { freezeClockAtNoon, settled, trackTimers } from './runtime-test-wait'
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

const g = globalThis as unknown as Record<string, unknown>
g.fetch = async () => ({ ok: true, status: 200, json: async () => ({ version: 1 }) })

let r!: Mounted
let win!: Window & typeof globalThis
let docu!: Document
const all = (sel: string) => Array.from(r.root.querySelectorAll(sel)) as HTMLElement[]
const one = (sel: string) => r.root.querySelector(sel) as HTMLElement | null
const click = async (el: Element | null | undefined, ms = 40) => {
  ;(el as HTMLElement | null)?.click()
  await tick(ms)
  await settled(r?.root)
}
const key = async (target: EventTarget | null | undefined, k: string, init: Record<string, unknown> = {}) => {
  ;(target || docu).dispatchEvent(new win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, composed: true, ...init }))
  await tick(40)
  await settled(r?.root)
}
const fire = async (el: Element | null | undefined, type: string, ms = 30) => {
  el?.dispatchEvent(new win.Event(type, { bubbles: true }))
  await tick(ms)
  await settled(r?.root)
}
const active = () => docu.activeElement as HTMLElement | null
const snap = () => r.workbench.snapshot()

async function mount(prepare?: (data: Record<string, unknown>, state: Record<string, unknown>) => void) {
  const m = (await mountAll('showcase', runtimePath, (state) => {
    if (prepare) prepare(state.data as Record<string, unknown>, state)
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
/** 把字放進那一行、游標放到行尾、送出 input —— 等於使用者剛打完這串字。 */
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
const lineTx = (id: string) => one(`#doc .eb[data-id="${id}"] .eb-tx`)
const setVal = async (el: HTMLElement | null, v: string) => {
  if (!el) return
  ;(el as HTMLInputElement).value = v
  el.dispatchEvent(new win.Event('input', { bubbles: true }))
  el.dispatchEvent(new win.Event('change', { bubbles: true }))
  await tick(10)
}
const sideTab = () => one('#jdSide .jd-stab[aria-selected="true"]')?.getAttribute('data-jd-stab')
const formOpen = () => !!one('#formModalWrap.on')
/** 在畫布的空行打 `字 #q`，從選單點名稱是 nm 的那一項。 */
async function summon(seed: string, q: string, nm: string) {
  const line = emptyLine()
  const id = line?.getAttribute('data-id') || ''
  if (line) typeInto(line, `${seed} #${q}`)
  await tick(30)
  const item = all('#summonList .summon-i').find((el) => text(el.querySelector('.nm')) === nm)
  return { id, item }
}

/* ================================================================== */
/* A～E：負責人（宇星）                                                 */
/* ================================================================== */
await mount((data) => {
  // 成員寫的一張文件物件：負責人席位可以改標題（伺服器 JRN-12 的規則）。
  const docs = (data.docObjects as Row[] | undefined) || ((data.docObjects = []) as Row[])
  docs.push({
    id: 'DOC-LILY-T1', type: 'meeting', subType: 'meeting', title: '會議紀錄：場地確認', titleAuto: false, day: '2026-09-12', author: 'lily', space: 'team',
    collapsed: true, createdAt: Date.now(), updatedAt: Date.now(),
    secs: [{ title: '出席', blocks: [{ id: 'ly-t-b1', t: 'p', ind: 0, text: '宇星、Lily' }] }],
  })
  // 介面示例的 Lily 那一本在掛載時才生成；這張嵌在負責人自己的日誌裡（作者仍是 Lily）。
  const mine = (data.journal as Record<string, { blocks: Row[] }>)['2026-09-12']
  mine.blocks.push({ id: 'lily-host', t: 'obj', ind: 0, text: '', obj: { ty: 'doc_object', rid: 'DOC-LILY-T1' } })
})
const DAY = text(one('#jcDate b')).split(' ')[0]
const MD = `${+DAY.slice(5, 7)}/${+DAY.slice(8, 10)}`
check('掛載沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 2))
check('右側面板多一個「檢查器」分頁', !!one('#jdSide [data-jd-stab="insp"]') && /檢查器/.test(text(one('#jdSide [data-jd-stab="insp"]'))))
await click(one('#jdSide [data-jd-stab="insp"]'))
// assert-change: Owner 2026-12-06 決定 #41「不放行內觸發字說明卡，只留畫布輸入提示一行」，原斷言要求說明卡存在，改驗說明卡不存在、檢查器分頁仍在。
check('檢查器沒選東西時：不放觸發字說明卡（Owner #41）', !one('#jdSide [data-jd-pane="insp"] .jo-trig') && /檢查器/.test(text(one('#jdSide [data-jd-pane="insp"]'))))
await click(one('#jdSide [data-jd-stab="today"]'))

/* A. # 選單 ---------------------------------------------------------- */
{
  const line = emptyLine()
  if (line) typeInto(line, '燈具訂金 #')
  await tick(30)
  const groups = all('#summonList .summon-g').map(text)
  check('A # 選單分三組，順序是 物件 → 文件模板 → 格式', groups.length >= 3 && /^物件/.test(groups[0]) && /^文件模板/.test(groups[1]) && /^格式/.test(groups[2]), groups)
  check('A 選單變成左清單右預覽', !!one('#summon.on.jo-wide .jo-pv'))
  const items = all('#summonList .summon-i')
  const txn = items.find((el) => text(el.querySelector('.nm')) === '交易')
  await fire(txn, 'mouseenter')
  const pv = text(one('#summon .jo-pv'))
  check('A hover「交易」：預覽說家在帳本、按 Enter 這一行先變建立中、右側檢查器開表單', /家在帳本/.test(pv) && /建立中/.test(pv) && /右側檢查器/.test(pv), pv)
  check('A 預覽列出會帶進表單的值：摘要＝這行字、日期＝這頁、來源行', /摘要\s*燈具訂金/.test(pv) && new RegExp(`日期\\s*${MD}`).test(pv) && /來源\s*宇星/.test(pv), pv)
  check('A 預覽寫出成員限制', /負責人記帳/.test(pv), pv)
  const std = items.find((el) => text(el.querySelector('.nm')) === 'Standup')
  await fire(std, 'mouseenter')
  check('A hover 文件模板：說明有自己的畫布與段落', /有自己的畫布/.test(text(one('#summon .jo-pv'))) && /Yesterday/.test(text(one('#summon .jo-pv'))), text(one('#summon .jo-pv')))
  await key(line, 'Escape')
  check('A Esc 收起選單', !one('#summon.on'))
  if (line) typeInto(line, '')
  await tick(20)
}

/* B. 召喚表單在右側 -------------------------------------------------- */
let txnLine = ''
{
  const docBefore = one('#doc')
  const { id, item } = await summon('燈具訂金', '交易', '交易')
  txnLine = id
  await click(item, 60)
  check('B 選了交易：表單開著，而且停靠在右側（不是置中視窗）', formOpen() && !!one('#formModalWrap.jo-dock'))
  check('B 不變暗：沒有遮罩、表單不是 modal', !one('#scrim.on') && one('#formModalWrap .fm')?.getAttribute('aria-modal') === 'false')
  check('B 右側切到「檢查器」分頁，格子是新建表單', sideTab() === 'insp' && !!one('#jdSide #joSlot[data-jo-slot="form"]'), sideTab())
  check('B 畫布還在（自己的書寫區、同事欄都在）', !!one('#jcMine #doc') && !!one('#jcPeer') && !!docBefore)
  check('B 檢查器頂端：新建 · 從 M/D Ln 召喚', new RegExp(`^新建 · 從 ${MD} L\\d+ 召喚$`).test(text(one('#fmCrumb'))), text(one('#fmCrumb')))
  check('B 型別與它的家：交易 · 家在帳本', /交易/.test(text(one('#fmTitle'))) && /家在帳本/.test(text(one('#fmTitle .jo-home'))), text(one('#fmTitle')))
  check('B 主按鈕「建立交易」，旁邊寫 ⌘ Enter／Esc', all('#fmFoot .btn.pri').some((b) => text(b) === '建立交易') && /⌘ Enter/.test(text(one('#fmFoot'))) && /Esc/.test(text(one('#fmFoot'))))
  check('B 摘要帶進這一行的字', (one('#f_t') as HTMLInputElement | null)?.value === '燈具訂金', (one('#f_t') as HTMLInputElement | null)?.value)
  check('B 交易表單多一個日期欄，預設這一頁', (one('#f_d') as HTMLInputElement | null)?.value === DAY, (one('#f_d') as HTMLInputElement | null)?.value)
  const pend = one(`#doc .eb[data-id="${id}"]`)
  check('B 那一行先變「交易 · 建立中 · 右側填表」', !!pend?.classList.contains('jo-pending') && /交易\s*建立中 · 右側填表/.test(text(pend?.querySelector('.jo-pend'))), text(pend))
  check('B 標記不在可編輯的字裡（那一行的字沒有被改）', text(lineTx(id)) === '燈具訂金' && !lineTx(id)?.querySelector('.jo-pend'), text(lineTx(id)))
  await tick(20)
  await settled(r.root)
  check('B 游標先到第一個還沒填的必填欄（金額）', active()?.id === 'f_amt', active()?.id)
  const before = (snap().txns || []).length
  const logBefore = (snap().changelog || []).length
  await setVal(one('#f_amt'), '-3000')
  await setVal(one('#f_d'), '2026-09-11')
  await key(one('#f_amt'), 'Enter', { metaKey: true })
  await tick(40)
  await settled(r.root)
  const txns = (snap().txns || []) as Row[]
  const made = txns.find((t) => t.t === '燈具訂金')
  check('B ⌘Enter 建立：帳本多一筆交易、金額照填', txns.length === before + 1 && made?.amt === -3000, made)
  check('B 交易日期照表單上的日期', made?.d === '2026-09-11', made?.d)
  const log = (snap().changelog || []) as Row[]
  check('B 建立走 commit（命令紀錄多一筆「交易（由 # 召喚）」）', log.length > logBefore && /交易/.test(String(log[0]?.ent)), log[0])
  check('B 建立之後表單收起、右側回到原本的分頁', !formOpen() && sideTab() === 'today', sideTab())
  const rows = all('#doc > .eb')
  const at = rows.findIndex((x) => x.getAttribute('data-id') === id)
  const obj = rows[at + 1]
  check('B 那一行後面嵌入新的交易物件', at >= 0 && obj?.getAttribute('data-t') === 'obj' && /燈具訂金/.test(text(obj)), text(obj))
  check('B 游標回到新物件的下一行繼續寫', !!active()?.closest?.('#doc') && active()?.getAttribute('data-id') === rows[at + 2]?.getAttribute('data-id'), [active()?.getAttribute('data-id'), rows[at + 2]?.getAttribute('data-id')])
  check('B 「建立中」標記清掉了', !one('.eb.jo-pending') && !one('.jo-pend'))
}

/* C. Esc 取消 -------------------------------------------------------- */
{
  const before = (snap().issues || []).length
  const { id, item } = await summon('整理租戶測資', 'issue', '工作項目 Issue')
  await click(item, 60)
  check('C 工作項目也開在右側檢查器，主按鈕「建立工作」', formOpen() && !!one('#formModalWrap.jo-dock') && all('#fmFoot .btn.pri').some((b) => text(b) === '建立工作'))
  /* D. 注音：表單裡選字中的 Enter／Esc */
  const title = one('#f_t')
  title?.focus()
  title?.dispatchEvent(new win.Event('compositionstart', { bubbles: true }))
  await key(title, 'Enter', { metaKey: true, isComposing: true })
  await key(title, 'Escape', { isComposing: true })
  check('D 表單裡注音選字中：⌘Enter 不建立、Esc 不取消', formOpen() && (snap().issues || []).length === before)
  title?.dispatchEvent(new win.Event('compositionend', { bubbles: true }))
  await key(title, 'Escape')
  check('C Esc：表單收起、沒有建出工作', !formOpen() && (snap().issues || []).length === before)
  check('C 那一行的字還在（# 字拿掉）', text(lineTx(id)) === '整理租戶測資', text(lineTx(id)))
  check('C 游標回到原本那一行', active()?.getAttribute('data-id') === id, active()?.getAttribute('data-id'))
  check('C 右側回到原本的分頁、沒有建立中標記', sideTab() === 'today' && !one('.eb.jo-pending'), sideTab())
}

/* E. 物件檢查器 ------------------------------------------------------ */
{
  const docNode = one('#doc')
  await click(one('#doc .eb[data-id="b7"] .eb-obj'), 60)
  check('E 點畫布裡的工作：右側檢查器（停靠、不變暗）', !!one('#drawer.on.jo-dock') && !one('#drawer.jo-canvas') && !one('#scrim.on') && one('#drawer')?.getAttribute('aria-modal') === 'false')
  check('E 右側切到「檢查器」，格子是物件', sideTab() === 'insp' && !!one('#jdSide #joSlot[data-jo-slot="drawer"]'), sideTab())
  check('E 畫布沒被重畫（#doc 還是同一個）', one('#doc') === docNode)
  check('E 頂端：工作 · 參考碼 · 來源行', new RegExp(`^工作 · LAND-012 · 來源 宇星 ${MD} L\\d+$`).test(text(one('#drBody .jo-src'))), text(one('#drBody .jo-src')))
  const keys = all('#drBody .fld .k').map(text)
  check('E 欄名是中文（專案、負責、狀態、優先、預期）', ['專案', '負責', '狀態', '優先', '預期'].every((k) => keys.includes(k)) && !keys.includes('Status'), keys)
  check('E 子任務、關聯、推進鈕都還在', /子任務/.test(text(one('#drBody'))) && /關聯/.test(text(one('#drBody'))) && /推進到/.test(text(one('#drFoot'))))
  const before = String((snap().issues as Row[]).find((i) => i.id === 'LAND-012')?.st)
  await click(one('#drBody [data-jo-status="LAND-012"]'))
  const opts = all('#ssotPop .ssot-po').map((b) => b.getAttribute('data-v'))
  check('E 點狀態膠囊：彈出 Todo／Doing／Review／Done', JSON.stringify(opts) === JSON.stringify(['Todo', 'Doing', 'Review', 'Done']), opts)
  const target = before === 'Review' ? 'Doing' : 'Review'
  const logBefore = (snap().changelog || []).length
  await click(all('#ssotPop .ssot-po').find((b) => b.getAttribute('data-v') === target), 60)
  const after = (snap().issues as Row[]).find((i) => i.id === 'LAND-012')
  check('E 就地改狀態：資料改了、走 commit', after?.st === target && (snap().changelog || []).length > logBefore, after?.st)
  check('E 改完檢查器還開著、狀態跟著變', !!one('#drawer.on.jo-dock') && text(one('#drBody [data-jo-status]')).includes(target), text(one('#drBody [data-jo-status]')))
  /* D. 畫布選字中按 Esc：不關檢查器、不重畫 */
  const tx = lineTx('b14')
  tx?.focus()
  tx?.dispatchEvent(new win.Event('compositionstart', { bubbles: true }))
  const docEl = one('#doc')
  await key(tx, 'Escape', { isComposing: true })
  await click(one('#jdSide [data-jd-stab="today"]'))
  await click(one('#jdSide [data-jd-stab="insp"]'))
  check('D 畫布注音選字中：Esc 不關檢查器、切右側分頁不重畫 #doc', !!one('#drawer.on.jo-dock') && one('#doc') === docEl && active() === tx)
  tx?.dispatchEvent(new win.Event('compositionend', { bubbles: true }))
  await tick(20)
  await key(tx, 'Escape')
  check('E 在畫布上按 Esc 不關掉旁邊的檢查器（Esc 留給書寫區）', !!one('#drawer.on.jo-dock'))
  const btn = one('#drFoot button')
  btn?.focus()
  await key(btn, 'Escape')
  check('E 在檢查器裡按 Esc：關掉、右側回到原本的分頁', !one('#drawer.on') && sideTab() !== 'insp', sideTab())
  check('E 關掉之後回到原本那一行（閃一下）', !!one('#doc .eb[data-id="b7"]')?.classList.contains('rq-flash'))
  /* hover 摘要卡＋Space */
  ;(active() as HTMLElement | null)?.blur?.()
  const txnRow = one('#doc .eb[data-id="b20"]')
  txnRow?.querySelector('.eb-obj')?.dispatchEvent(new win.MouseEvent('mouseover', { bubbles: true }))
  await tick(300)
  const card = text(one('#jdPop:not([hidden])'))
  check('E hover 交易：摘要卡（金額、類別、歸屬、憑證）', /金額/.test(card) && /−260/.test(card) && /類別/.test(card) && /歸屬/.test(card) && /憑證/.test(card), card)
  check('E 摘要卡提示 Space 開檢查器', /Space 開檢查器/.test(card))
  await key(docu.body, ' ')
  check('E 按 Space：交易在右側檢查器打開（不跳去金流）', !!one('#drawer.on.jo-dock') && /日誌/.test(text(one('#wbName'))) && /cowork/.test(text(one('#drawer'))), [one('#drawer')?.className, text(one('#drawer')).slice(0, 80)])
  await key(one('#drFoot button'), 'Escape')
  await click(one('#jdSide [data-jd-stab="today"]'))
  const objRow = all('#jdSide .jc-obj').find((b) => /cowork/.test(text(b)))
  await click(objRow, 60)
  check('E 右側「今天誕生的物件」點交易：也開檢查器，留在日誌', !!one('#drawer.on.jo-dock') && /日誌/.test(text(one('#wbName'))))
  await key(one('#drFoot button'), 'Escape')
}

/* G. 文件物件的專屬畫布 ---------------------------------------------- */
{
  await click(one('#doc .eb[data-id="b1"] .eb-doc-icon-btn'), 60)
  check('G Standup 的 ↗：中間畫布切成它自己的頁面（停靠在畫布上、不變暗）', !!one('#drawer.on.jo-dock.jo-canvas') && !one('#scrim.on'))
  check('G 麵包屑：回到日誌 L1 · 日誌 › M/D › Standup', /回到日誌 L1/.test(text(one('#crumb .jo-back'))) && new RegExp(`日誌 › ${MD} › Standup`).test(text(one('#crumb'))), text(one('#crumb')))
  const info = text(one('#jdSide [data-jd-pane="insp"]'))
  check('G 右側檢查器：作者、日期、更新、同步、完成章、嵌在', sideTab() === 'insp' && ['作者', '日期', '更新', '與日誌即時雙向', '完成章', '嵌在'].every((k) => info.includes(k)) && new RegExp(`宇星 ${MD} L1`).test(info), info)
  check('G 右側：完成並回到日誌、複製全文、刪除物件', !!one('#jdSide [data-jo-doc-done]') && !!one('#jdSide [data-jo-doc-copy]') && !!one('#jdSide [data-jo-doc-del]') && /完成並回到日誌/.test(text(one('#jdSide [data-jo-doc-done]'))))
  check('G 段落照常可以寫（同一套書寫引擎）', !!one('#drBody [data-doc-sec] .eb-tx[contenteditable="true"]'))
  /* JRN-13：段落 ⌘Z 只還原那一段 */
  const host = one('#drBody [data-doc-sec]')
  const docId = host?.getAttribute('data-doc-id') || ''
  const secIdx = Number(host?.getAttribute('data-sec-idx') || 0)
  const secLen = () => (((snap().docObjects as Row[]).find((d) => d.id === docId)?.secs as Row[] | undefined)?.[secIdx]?.blocks as Row[] | undefined)?.length ?? -1
  const journalJson = () => JSON.stringify(((snap().journal as unknown as Record<string, { blocks: Row[] }>)?.[DAY]?.blocks || []).map((b) => b.id))
  const before = secLen(), jBefore = journalJson()
  const tx = one('#drBody [data-doc-sec] .eb-tx[contenteditable="true"]')
  if (tx) {
    tx.focus()
    tx.dispatchEvent(new win.Event('focusin', { bubbles: true }))
    const range = docu.createRange(); range.selectNodeContents(tx); range.collapse(false)
    const sel = docu.getSelection()!; sel.removeAllRanges(); sel.addRange(range)
  }
  await key(tx, 'Enter')
  const grown = secLen()
  const tx2 = one('#drBody [data-doc-sec] .eb-tx[contenteditable="true"]')
  tx2?.focus()
  tx2?.dispatchEvent(new win.Event('focusin', { bubbles: true }))
  await key(tx2, 'z', { metaKey: true })
  check('G 段落按 Enter 多一行，⌘Z 只還原那一段、日誌不動', grown === before + 1 && secLen() === before && journalJson() === jBefore, { before, grown, after: secLen() })
  const inDoc = one('#drBody [data-doc-sec] .eb-tx') || one('#drFoot')
  inDoc?.focus()
  await key(inDoc, 'Escape')
  check('G Esc：回到日誌，那張卡片所在的那一行閃一下', !one('#drawer.on') && !!one('#doc .eb[data-id="b1"]')?.classList.contains('rq-flash'))
}

/* H. 回覆 ------------------------------------------------------------ */
{
  // 第 27 輪（after J-01 blocking、Owner #40）：同事欄請求不預設展開，點那一行才長出回覆框；只加操作，下面斷言不變。
  await click(one('#jcPeer [data-jc-bid="lily-rq1"]'), 60)
  await click(one('#jcPeer [data-jc-bid="lily-rq2"]'), 60)
  const box = one('#jcPeer [data-rq-in="REQ-DEMO-1"]')
  check('H 對方問我：回覆框長在對方那一行下面', !!box && !!box.previousElementSibling?.matches('[data-jc-bid="lily-rq1"]') || !!box?.closest('#jcPeer'))
  check('H 不在我畫布底部重複', !one('#doc [data-rq-in="REQ-DEMO-1"]'))
  check('H 三個動作：回覆並結案、只回覆、收到晚點處理', /回覆並結案/.test(text(box)) && /只回覆/.test(text(box)) && /收到，晚點處理/.test(text(box)))
  const dec = one('#jcPeer [data-rq-in="REQ-DEMO-3"]')
  check('H 決策卡：A／B 直接點', all('#jcPeer [data-rq-in="REQ-DEMO-3"] .rq-optbtn').length >= 2, text(dec))
  await click(one('#jdSide [data-jd-stab="reply"]'))
  const pane = text(one('#jdSide [data-jd-pane="reply"]'))
  check('H 回覆分頁分組：逾期、待我回覆、等 Lily 回覆、今日議題', ['逾期', '待我回覆', '等 Lily 回覆', '今日議題'].every((k) => pane.includes(k)), pane.slice(0, 160))
  const late = one('#jdSide [data-jo-rr="REQ-DEMO-1"]')
  check('H 逾期那一列：標題、方向與來源行、剩餘時間膠囊、動作在列上', /Lily → 你/.test(text(late)) && new RegExp(`${MD} L\\d+`).test(text(late)) && /逾期/.test(text(late?.querySelector('.jo-cap'))) && !!late?.querySelector('[data-jo-rr-jump]'), text(late))
  check('H hover 剩餘時間膠囊：提醒規則與已讀時間', /規則：16h 提醒、24h 逾期；逾期後每 4h 提醒雙方/.test(late?.querySelector('.jo-cap')?.getAttribute('title') || ''), late?.querySelector('.jo-cap')?.getAttribute('title'))
  check('H 等對方那一列可以輕推', !!one('#jdSide [data-jo-rr="REQ-DEMO-2"] [data-jo-rr-nudge]'))
  await click(late?.querySelector('[data-jo-rr-defer]'))
  const reason = one('#jdSide [data-jo-defer-in="REQ-DEMO-1"]')
  check('H 延後：列內展開理由欄', !!reason)
  await setVal(reason, '等廠商報價')
  await click(one('#jdSide [data-jo-defer-ok]'), 60)
  const req1 = (snap().requests as Row[]).find((q) => q.id === 'REQ-DEMO-1')
  check('H 延後理由存進那一筆請求', req1?.deferReason === '等廠商報價', req1?.deferReason)
  /* ⑤ 整頁留言 */
  const page = one('#jdSide #journalReply')
  check('H 整頁留言有入口（分頁底部一行輸入）', !!page && /兩人都看得到/.test(page.getAttribute('placeholder') || ''))
  await setVal(page, '今天拍攝順利')
  await key(page, 'Enter')
  const jc = (snap().journalComments || []) as Row[]
  check('H 整頁留言送出：掛在今天這一頁', jc.some((c) => c.parent === `team:page:${DAY}` && c.x === '今天拍攝順利'), jc.slice(-1))
  /* 回覆並結案 */
  const ta = one('#jcPeer [data-rq-input="REQ-DEMO-1"]')
  await setVal(ta, '要，我們租一台 120W')
  await click(one('#jcPeer [data-rq-in="REQ-DEMO-1"] [data-jo-reply-close]'), 60)
  const done = (snap().requests as Row[]).find((q) => q.id === 'REQ-DEMO-1')
  check('H 回覆並結案：回覆寫進那一筆、計時停止、結案', ((done?.replies as Row[]) || []).some((m) => m.x === '要，我們租一台 120W') && !!done?.firstReplyAt && !!done?.resolvedAt)
  check('H 結案之後對方那一行下面不再有回覆框', !one('[data-rq-in="REQ-DEMO-1"]'))
  /* 專注時退回原本的卡片 */
  await click(one('.jd-seg [data-jd-view="focus"]'), 60)
  check('H 專注（看不到對方那一行）：決策卡退回我畫布底部，不會不見', !!one('#doc [data-rq-in="REQ-DEMO-3"]'))
  await click(one('.jd-seg [data-jd-view="side"]'), 60)
}

/* I. 節奏格明細浮層 --------------------------------------------------- */
{
  await click(one('#jdSide [data-jd-stab="today"]'))
  const row = () => one('#jdSide [data-jd-slot="standup"]')
  const pop = () => one('#jdPop:not([hidden])')
  await fire(row(), 'focus')
  await click(row(), 40)
  check('I 點一下節奏格：明細固定開著（不會一點就關）', !!pop() && pop()?.getAttribute('data-for') === 'slot:standup')
  await fire(row(), 'mouseleave')
  await fire(row(), 'blur', 260)
  check('I 固定開著的浮層：滑鼠離開、失焦都不收', !!pop())
  await click(row(), 40)
  check('I 再點一下才收起', !pop())
  row()?.focus()
  await fire(row(), 'focus')
  await key(row(), 'Tab')
  check('I 鍵盤：Tab 從那一格進到浮層的按鈕', !!pop() && !!active()?.closest?.('#jdPop') && active()?.tagName === 'BUTTON', active()?.className)
  await key(active(), 'Escape')
  check('I 浮層裡 Esc：收起並回到那一格', !pop() && active()?.getAttribute('data-jd-slot') === 'standup', active()?.getAttribute('data-jd-slot'))
  await key(row(), 'Enter')
  check('I Enter：固定開著並把焦點放進浮層', !!pop() && !!active()?.closest?.('#jdPop'))
  await key(active(), 'Escape')
  await click(one('#jcDate .jc-dp-btn'), 40)
  check('I 日曆：兩人都寫過的那天，點加深（兩人點）', !!one(`#jcPicker [data-jd-day="${DAY}"] .jd-dots.both`))
  await click(one('#jcPicker .jc-dp-f .btn:last-child'), 40)
}

/* J. 貼紙 ------------------------------------------------------------ */
{
  const line = lineTx('b16')
  if (line) typeInto(line, '回 BNI 夥伴的引薦感謝 /done ')
  await tick(40)
  const head = text(one('#stkDoing .stk-sec-t'))
  check('J 正在做的事：標明「兩人」', /正在做的事/.test(head) && /兩人/.test(head), head)
  check('J 完成的小事列出剛蓋章的那一行、標時間', all('#stkDone .stk-row').some((x) => /回 BNI 夥伴的引薦感謝/.test(text(x)) && /\d\d:\d\d/.test(text(x))), [line?.getAttribute('data-id'), all('#stkDone .stk-row').map(text), text(line)])
  check('J 貼紙說明：不計時、不進回覆追蹤、不擋收工', /不計時、不進回覆追蹤、不擋收工/.test(text(one('#stkDone'))))
  await click(one('#stkDone [data-jo-done-toggle]'))
  check('J 完成的小事可以收合', !one('#stkDone .stk-row') && /展開/.test(text(one('#stkDone [data-jo-done-toggle]'))))
  await click(one('#stkDone [data-jo-done-toggle]'))
}
/* K. 平板寬度：停靠的檢查器夾在可視區裡、跟著捲動（驗證 B1） ---------- */
{
  await click(one('#doc .eb[data-id="b7"] .eb-obj'), 60)
  const stub = (el: HTMLElement | null, rect: Record<string, number>) => { if (el) (el as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = () => ({ x: rect.left, y: rect.top, width: rect.right - rect.left, height: rect.bottom - rect.top, ...rect, toJSON() { return rect } }) }
  g.innerHeight = 768
  // 1024 寬：整頁在 #surface 裡捲（可視 180～768），頁首到 196；右側面板比可視區高很多。
  stub(one('#surface'), { top: 180, bottom: 768, left: 0, right: 1024 })
  stub(one('.wbhead'), { top: 93, bottom: 196, left: 232, right: 1008 })
  stub(one('#joSlot'), { top: 300, bottom: 1500, left: 700, right: 1000 })
  one('#surface')?.dispatchEvent(new win.Event('scroll'))
  await tick(10)
  const st = () => ({ top: one('#drawer')?.style.getPropertyValue('top'), height: one('#drawer')?.style.getPropertyValue('height') })
  check('K 平板：檢查器高度不超出可視區（底部的推進／編輯／刪除看得到）', st().top === '300px' && st().height === '468px', st())
  stub(one('#joSlot'), { top: -200, bottom: 1000, left: 700, right: 1000 })
  one('#surface')?.dispatchEvent(new win.Event('scroll'))
  await tick(10)
  check('K 平板：面板捲動時檢查器跟著移動，而且不蓋到頁首', st().top === '196px' && st().height === '572px', st())
  g.innerHeight = 900
  await key(one('#drFoot button'), 'Escape')
}

/* L. 引用專案：表單文字照實際行為（引用，不是建立） ------------------- */
{
  const lastLine = () => all('#doc > .eb > .eb-tx[data-id]').pop() || null
  await click(one('#jcMine .jc-col-h button[aria-label="召喚"]'), 120)
  const line = lastLine()
  // 「召喚」鈕先放一個 # 並開選單；這裡改成自己打整行字，先把那張選單收掉（選單的起點要從新的 # 算）。
  await key(line, 'Escape')
  if (line) typeInto(line, '這週主要在推 #引用專案')
  await tick(30)
  const item = all('#summonList .summon-i').find((el) => text(el.querySelector('.nm')) === '引用專案')
  await fire(item, 'mouseenter')
  check('L 引用專案的預覽：挑既有專案、不建立新資料', /挑一個既有專案/.test(text(one('#summon .jo-pv'))) && /不建立新資料/.test(text(one('#summon .jo-pv'))), text(one('#summon .jo-pv')))
  await click(item, 60)
  check('L 引用專案：主按鈕寫「引用專案」、頂端寫引用、那一行寫引用中', all('#fmFoot .btn.pri').some((b) => text(b) === '引用專案') && /^引用 · 從/.test(text(one('#fmCrumb'))) && /引用中 · 右側選擇/.test(text(one('.jo-pend'))), [all('#fmFoot .btn.pri').map(text), text(one('#fmCrumb')), text(one('.jo-pend'))])
  await key(one('#formModalWrap select, #formModalWrap input') || active(), 'Escape')
}

/* M. 換日後建立：一定落在召喚的那一天那一行（驗證 B3） ---------------- */
{
  const lastLine = () => all('#doc > .eb > .eb-tx[data-id]').pop() || null
  await click(one('#jcMine .jc-col-h button[aria-label="召喚"]'), 120)
  const line = lastLine()
  // 「召喚」鈕先放一個 # 並開選單；這裡改成自己打整行字，先把那張選單收掉（選單的起點要從新的 # 算）。
  await key(line, 'Escape')
  const id = line?.getAttribute('data-id') || ''
  if (line) typeInto(line, '補光燈押金 #交易')
  await tick(30)
  await click(all('#summonList .summon-i').find((el) => text(el.querySelector('.nm')) === '交易'), 60)
  check('M 召喚交易：表單開著', formOpen())
  await click(one('#jcDate button[aria-label="前一天"]'), 60)
  const prev = text(one('#jcDate b')).split(' ')[0]
  check('M 表單停靠在旁邊時可以換到前一天，表單還在', prev !== DAY && formOpen(), prev)
  await setVal(one('#f_amt'), '-1200')
  await key(one('#f_amt'), 'Enter', { metaKey: true })
  await tick(60)
  const txAll = (snap().txns || []) as Row[]
  const books = (snap().journalBooks as unknown as { team: Record<string, Record<string, { blocks: Row[] }>> }).team.yz
  const today = books[DAY]?.blocks || [], before = books[prev]?.blocks || []
  const at = today.findIndex((b) => b.id === id)
  const obj = today[at + 1] as Row | undefined
  const made = txAll.find((t) => t.id === (obj?.obj as Row | undefined)?.rid) || txAll.find((t) => t.t === '補光燈押金')
  check('M 換日後建立：交易進帳本（摘要是那一行的字）', !!made && made.amt === -1200 && made.t === '補光燈押金', made)
  check('M 換日後建立：物件嵌在召喚那一天的那一行後面（帳本有、日誌也有）', at >= 0 && obj?.t === 'obj' && (obj.obj as Row)?.rid === made?.id, { at, obj })
  check('M 換到的那一天沒有被塞進這個物件', !before.some((b) => b.t === 'obj' && (b.obj as Row)?.rid === made?.id))
  check('M 畫面停在換到的那一天、表單收起', text(one('#jcDate b')).split(' ')[0] === prev && !formOpen())
  await click(one('#jcDate .jc-today'), 60)
}
/* F（負責人席位）：成員寫的文件，負責人可以改標題、不能改內容 ------------- */
{
  await click(one('#doc .eb[data-id="lily-host"] .eb-doc-icon-btn'), 60)
  check('F 負責人開成員的會議紀錄：標題可以改（伺服器：作者或負責人席位）', !!one('#drawer.on.jo-canvas') && !!one('#drawer .doc-page-title.ed[contenteditable="true"]'))
  check('F 內容仍只有作者能改', !one('#drBody [data-doc-sec] .eb-tx[contenteditable="true"]'))
  check('F 右側寫明：負責人席位可以改標題，內容只有作者能改', /你是負責人席位：可以改標題；內容只有作者能改/.test(text(one('#jdSide [data-jd-pane="insp"]'))), text(one('#jdSide [data-jd-pane="insp"]')))
  await click(one('#jdSide [data-jo-doc-done]'), 40)
}
check('A～M 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
r.workbench.destroy()

/* ================================================================== */
/* F. 權限：成員（Lily）                                                */
/* ================================================================== */
await mount((data) => {
  data.me = 'lily'
  const docs = (data.docObjects as Row[] | undefined) || ((data.docObjects = []) as Row[])
  docs.push({
    id: 'AG-T-1', type: 'agenda', subType: 'agenda', title: '燈具供應商要不要換', titleAuto: false, day: '2026-09-12', author: 'yz', space: 'team',
    collapsed: true, createdAt: Date.now(), updatedAt: Date.now(),
    secs: [{ title: '內容', blocks: [{ id: 'ag-t-b1', t: 'p', ind: 0, text: '先問兩家報價' }] }],
    agenda: { due: '', bornDay: '2026-09-12', carried: [], doneAt: 0, watcher: '', msgs: [], files: [], fileIds: [], issueId: '', owner: 'lily', assigner: 'yz', assignedAt: Date.now(), assignSeenAt: 0 },
  })
  // 書架照席位綁：Lily 登入時 DB.journal 是她自己的，負責人的那一本在 journalPeer。
  const yzBook = data.journal as Record<string, { blocks: Row[] }>
  data.journal = data.journalPeer || {}
  data.journalPeer = yzBook
  const book = yzBook['2026-09-12']
  book.blocks.push({ id: 'ag-host', t: 'obj', ind: 0, text: '', obj: { ty: 'doc_object', rid: 'AG-T-1' } })
  docs.push({
    id: 'DOC-ST-T1', type: 'standup', subType: 'standup', title: 'Standup：交付前整理', titleAuto: false, day: '2026-09-12', author: 'yz', space: 'team',
    collapsed: true, createdAt: Date.now(), updatedAt: Date.now(),
    secs: [{ title: 'Yesterday', blocks: [{ id: 'st-t-b1', t: 'p', ind: 0, text: '介面收斂草稿完成' }] }, { title: 'Today', blocks: [{ id: 'st-t-b2', t: 'p', ind: 0, text: '準備發布' }] }],
  })
  book.blocks.push({ id: 'st-host', t: 'obj', ind: 0, text: '', obj: { ty: 'doc_object', rid: 'DOC-ST-T1' } })
})
{
  check('F 成員：掛載沒有錯誤', r.errors.length === 0, r.errors.slice(0, 2))
  await click(one('#jcPeer [data-jc-bid="b7"] .eb-obj'), 60)
  check('F 成員點負責人日誌裡的工作：右側檢查器', !!one('#drawer.on.jo-dock') && sideTab() === 'insp')
  check('F 成員不能就地改別人的工作狀態', !one('#drBody [data-jo-status]'))
  const edit = all('#drFoot button').find((b) => /編輯/.test(text(b)))
  check('F 編輯鈕停用、寫明僅作者可編輯', !!edit && (edit as HTMLButtonElement).disabled && /僅作者/.test(edit.title), edit?.title)
  await key(one('#drFoot button'), 'Escape')
  await click(one('#jcPeer [data-jc-bid="st-host"] .eb-doc-icon-btn'), 60)
  check('F 成員開負責人的 Standup：中間畫布、標題不能改', !!one('#drawer.on.jo-canvas') && !one('#drawer .doc-page-title.ed'), [one('#drawer')?.className, !!one('#jcPeer [data-jc-bid="st-host"] .eb-doc-icon-btn'), text(one('#crumb'))])
  check('F 右側寫明唯讀、沒有刪除物件', /唯讀/.test(text(one('#jdSide [data-jd-pane="insp"]'))) && !one('#jdSide [data-jo-doc-del]'))
  check('F 段落不可編輯', !one('#drBody [data-doc-sec] .eb-tx[contenteditable="true"]'))
  await key(one('#jdSide [data-jo-doc-copy]') || docu.body, 'Escape')
  await click(one('#jdSide [data-jo-doc-done]'), 40)
  await click(one('#jcPeer [data-jc-bid="ag-host"] .eb-doc-icon-btn'), 60)
  check('F 議題被指派給成員：標題仍不能改（伺服器只准作者或負責人席位）', !!one('#drawer.on.jo-canvas') && !one('#drawer .doc-page-title.ed'), [one('#drawer')?.className, one('#drawer .doc-page-title')?.outerHTML.slice(0, 160)])
  check('F 議題內容仍只有作者能改', !one('#drBody [data-doc-sec] .eb-tx[contenteditable="true"]'))
  check('F 右側寫明：標題與內容只有作者能改，可以參與討論', /標題與內容只有作者能改；你可以參與討論/.test(text(one('#jdSide [data-jd-pane="insp"]'))), text(one('#jdSide [data-jd-pane="insp"]')))
  await click(one('#jdSide [data-jo-doc-done]'), 40)
  check('F 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
}
r.workbench.destroy()

/* ================================================================== */
/* N. 窄螢幕與手機的回覆（驗證 B2）                                       */
/* ================================================================== */
await mount()
{
  const w = win as unknown as { matchMedia: (q: string) => unknown }
  const media = (narrow: boolean, phone: boolean) => {
    w.matchMedia = (q: string) => ({ matches: /1199px/.test(q) ? narrow : /760px/.test(q) ? phone : false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
  }
  for (const [label, phone] of [['N 窄螢幕', false], ['N 手機', true]] as const) {
    media(true, phone)
    r.workbench.navigate('project', 0)
    await tick(40)
    r.workbench.navigate('journal', 0)
    await tick(60)
    await click(one('#jdSide [data-jd-stab="today"]'))
    check(`${label}：同事分頁沒打開時，回覆卡片留在畫布底部`, !!one('#doc [data-rq-in="REQ-DEMO-1"]') && !one('#jdSide [data-jd-pane="peer"] [data-rq-in="REQ-DEMO-1"]'))
    await click(one('#jdSide [data-jd-tip-main]'), 60)
    check(`${label}：小提示「回覆 Lily」聚焦到看得到的回覆框`, active()?.getAttribute('data-rq-input') === 'REQ-DEMO-1' && !!active()?.closest('#doc'), [active()?.tagName, active()?.getAttribute('data-rq-input')])
    await click(one('#jdSide [data-jd-stab="reply"]'))
    await click(one('#jdSide [data-jo-rr="REQ-DEMO-3"] [data-jo-rr-reply]'), 60)
    check(`${label}：回覆分頁的「回覆」落在畫布上看得到的決策卡`, !!one('#doc [data-rq-in="REQ-DEMO-3"] .rq-optbtn'))
  }
  media(true, false)
  await click(one('#jdSide [data-jd-stab="peer"]'))
  r.workbench.navigate('journal', 0)
  await tick(60)
  check('N 窄螢幕：打開同事分頁時，回覆框長在同事那一行下面，畫布不重複', !!one('#jdSide [data-jd-pane="peer"]:not([hidden]) [data-rq-in="REQ-DEMO-1"]') && !one('#doc [data-rq-in="REQ-DEMO-1"]'))
  check('N 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
}
r.workbench.destroy()

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
