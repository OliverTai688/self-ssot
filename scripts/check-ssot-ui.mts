/**
 * 新版介面第 1 輪（PLN-077 · docx 第 7 章）：共用元件 ssotTable／ssotStatusPop／ssotFilters／ssotNotes。
 *
 *   npx tsx scripts/check-ssot-ui.mts
 *   npx tsx scripts/check-ssot-ui.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 用營運 › 總表（第 2 輪起：清單併進總表 O-01）走一遍：
 *   - 表格渲染：型別化欄位（項目／類型／負責／狀態／日期／最新備註）、無舊的 .rows 列表
 *   - J／K／方向鍵移動選取列，Enter 開右側檢查器（檢查器開著時收起次要欄）
 *   - 狀態浮層：數字鍵直選；選項＋原因 → 狀態與原因備註都走 commit()
 *   - 備註串：人／AI 兩種分開顯示，AI 附來源、有「套用／不要」，回應寫成自己的備註（aiRef）
 *   - 篩選列：快速篩選籤、下拉篩選、搜尋
 */
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { mountAll } from './operating-runtime-harness'
import { settled, trackTimers } from './runtime-test-wait'

// 穩定化：等待一律等「runtime 畫完」（短計時器跑完、DOM 不再變），不賭固定毫秒數；負載下也一樣。
trackTimers()

const args = process.argv.slice(2)
const at = args.indexOf('--runtime')
const runtimePath = at >= 0 ? pathToFileURL(path.resolve(args[at + 1])).href : undefined

let pass = 0
let fail = 0
function check(label: string, ok: boolean, detail?: unknown) {
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === undefined ? '' : '   → ' + JSON.stringify(detail).slice(0, 300)}`)
}
const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms))
const text = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()

type DBish = {
  issues: Array<{ id: string; st: string }>
  objectComments: Array<Record<string, unknown>>
  changelog: Array<{ op: string; ent: string; label: string }>
}
type Mounted = {
  root: HTMLElement
  errors: string[]
  workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): DBish }
}

const TASK = 'BA-031' // 9/05 到期、進行中：在 9 月清單上，而且是逾期
const r = (await mountAll(
  'showcase',
  runtimePath,
  (state) => {
    const data = state.data as Record<string, unknown>
    data.objectComments = [
      { parent: TASK, w: 'ai', x: '宇星在 W37 實況訪談說：邀請函在等設計稿，預計 9/15 回來。', ts: '09:00:00', day: '2026-09-11', aiNote: true, source: { kind: 'journal', ref: 'yz', day: '2026-09-11', line: 2 } },
      { parent: TASK, w: 'lily', x: '設計稿我週一再追一次。', ts: '10:00:00', day: '2026-09-11' },
    ]
    return state
  },
  { walk: false },
)) as unknown as Mounted
const win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
const key = (el: Element | null, k: string) => el?.dispatchEvent(new win.KeyboardEvent('keydown', { key: k, bubbles: true }))
const db = () => r.workbench.snapshot()
const tbl = () => r.root.querySelector('[data-ssot-tbl="opMaster"]') as HTMLElement | null
const rows = () => Array.from(r.root.querySelectorAll('[data-ssot-tbl="opMaster"] tr.ssot-r')) as HTMLElement[]
const selectedIndex = () => rows().findIndex((x) => x.classList.contains('on'))
const taskRow = () => rows().find((x) => (x.getAttribute('data-ssot-key') || '').includes(TASK))

r.workbench.navigate('operating', 0)
await tick(80)

// ---- 表格渲染 ----
check('清單換成共用的型別化表格', !!tbl())
check('舊的 .rows 清單不在了', !r.root.querySelector('#inner .op-main .rows .row'))
const heads = Array.from(r.root.querySelectorAll('[data-ssot-tbl="opMaster"] th')).map((th) => text(th))
check('欄位：勾選／項目／類型／負責／狀態／日期／最新備註', JSON.stringify(heads) === JSON.stringify(['', '項目', '類型', '負責', '狀態', '日期', '最新備註']), heads)
check('9 月有多列', rows().length >= 5, rows().length)
const tr = taskRow()
check('逾期的任務在表上', !!tr)
check('逾期任務的狀態欄是可點的狀態籤，寫「逾期 N 天」', !!tr?.querySelector('.ssot-stb .ssot-st.danger') && /逾期 \d+ 天/.test(text(tr?.querySelector('.ssot-st'))), text(tr?.querySelector('.ssot-st')))
check('日期欄是 9/05、紅字', text(tr?.querySelector('.ssot-date')) === '9/05' && !!tr?.querySelector('.ssot-date.danger'))
check('最新備註欄顯示人寫的最新一則（灰色筆記）與備註數', !!tr?.querySelector('.ssot-note:not(.ai)') && text(tr?.querySelector('.ssot-note-n')) === '2', tr?.innerHTML.slice(-400))
check('推導的列有鎖與條文', rows().some((x) => !!x.querySelector('.ssot-lock')))

// ---- 狀態篩選（在改狀態之前：這時候 BA-031 還是逾期） ----
const drop = (nm: string) => Array.from(r.root.querySelectorAll('.ssot-fd')).find((b) => text(b).startsWith(nm)) as HTMLElement | undefined
const pickOpt = async (nm: string) => {
  ;(Array.from(r.root.querySelectorAll('#ssotPop .ssot-po')).find((b) => text(b.querySelector('.ssot-st')) === nm) as HTMLElement | undefined)?.click()
  await tick()
}
drop('狀態')?.click()
await tick()
await pickOpt('逾期')
const lateLabels = rows().map((x) => text(x.querySelector('.ssot-st')))
check('狀態篩選「逾期」：只剩逾期／沒跑／落後的列', lateLabels.length > 0 && lateLabels.every((l) => /逾期|沒跑|落後/.test(l)), lateLabels)
drop('狀態')?.click()
await tick()
await pickOpt('全部')
// ---- J／K 移動 ----
key(tbl(), 'j')
await tick()
check('J：選到第一列', selectedIndex() === 0, selectedIndex())
key(tbl(), 'j')
await tick()
check('J：再往下一列', selectedIndex() === 1, selectedIndex())
key(tbl(), 'ArrowDown')
await tick()
check('↓：再往下一列', selectedIndex() === 2, selectedIndex())
key(tbl(), 'k')
await tick()
check('K：往上一列', selectedIndex() === 1, selectedIndex())
check('移動不會開檢查器', !r.root.querySelector('.ssot-insp'))
key(tbl(), 'Enter')
await tick()
check('Enter：開右側檢查器', !!r.root.querySelector('.ssot-insp'))
// assert-change: 第 21 輪 O-02 照 after 圖：檢查器開著時收起類型與最新備註，但留一欄「備註」數（勾選＋項目／負責／狀態／日期／備註＝6 欄）。
check('檢查器開著時收起次要欄（類型、最新備註），留備註數', r.root.querySelectorAll('[data-ssot-tbl="opMaster"] th').length === 6 && !r.root.querySelector('[data-ssot-tbl="opMaster"] th[data-col="kind"]') && !r.root.querySelector('[data-ssot-tbl="opMaster"] th[data-col="note"]') && !!r.root.querySelector('[data-ssot-tbl="opMaster"] th[data-col="notec"]'))
check('檢查器有「開完整工作／表單」（原本點項目開表單的功能）', /開完整(工作|表單)/.test(text(r.root.querySelector('.ssot-insp'))))

// ---- 點列 → 檢查器裡的備註串（人／AI） ----
taskRow()?.click()
await tick()
const insp = () => r.root.querySelector('.ssot-insp')
check('點列：檢查器換成這一項', text(insp()?.querySelector('h4')).includes('邀請函模組'), text(insp()?.querySelector('h4')))
const aiNote = () => insp()?.querySelector('[data-note-kind="ai"]')
const humanNote = () => insp()?.querySelector('[data-note-kind="human"]')
check('AI 備註：紫色標「AI 備註」', !!aiNote() && text(aiNote()).includes('AI 備註') && !!aiNote()?.querySelector('.ssot-av.ai'))
check('AI 備註附來源連結（日誌 9/11 · 第 2 行）', /日誌 9\/11.*第 2 行/.test(text(aiNote()?.querySelector('.ssot-src'))), text(aiNote()?.querySelector('.ssot-src')))
check('AI 備註有「套用／不要」', /套用/.test(text(aiNote())) && /不要/.test(text(aiNote())))
check('人的備註：標「人」、顯示名字', !!humanNote() && text(humanNote()).includes('人') && text(humanNote()).includes('Lily'), text(humanNote()))
const seg = (nm: string) => Array.from(insp()?.querySelectorAll('.ssot-seg button') || []).find((b) => text(b) === nm) as HTMLElement | undefined
seg('AI')?.click()
await tick()
check('篩選 AI：只剩 AI 備註', !!aiNote() && !humanNote())
seg('人')?.click()
await tick()
check('篩選 人：只剩人的備註', !aiNote() && !!humanNote())
seg('全部')?.click()
await tick()

// ---- 不要：寫一則自己的備註指回 AI 備註，AI 備註本身不動 ----
const before = db().objectComments.length
const dismiss = Array.from(aiNote()?.querySelectorAll('button') || []).find((b) => text(b) === '不要') as HTMLElement | undefined
dismiss?.click()
await tick()
const after = db().objectComments
const verdict = after.find((n) => n.aiRef && n.verdict === 'dismissed')
check('按「不要」：多一則自己的備註（aiRef／verdict）', after.length === before + 1 && !!verdict && verdict.w === 'yz', after.slice(-1))
check('AI 備註本身沒被改', after.some((n) => n.aiNote === true && n.w === 'ai' && String(n.x).startsWith('宇星在 W37')))
check('AI 備註改顯示「已不要」、按鈕收起', text(aiNote()).includes('已不要') && !/套用/.test(text(aiNote())))
check('「不要」走 commit()', db().changelog[0]?.ent === '備註', db().changelog[0])

// ---- 狀態浮層 ----
const popOpen = () => r.root.querySelector('#ssotPopWrap')?.classList.contains('on')
const stBtn = () => taskRow()?.querySelector('.ssot-stb') as HTMLElement | null
stBtn()?.click()
await tick()
check('點狀態欄：開小浮層', !!popOpen())
const opts = Array.from(r.root.querySelectorAll('#ssotPop .ssot-po')).map((b) => text(b.querySelector('.ssot-st')))
check('任務的選項：待辦／進行中／審核中／完成', JSON.stringify(opts) === JSON.stringify(['待辦', '進行中', '審核中', '完成']), opts)
check('有原因欄（會存成備註）', !!r.root.querySelector('#ssotPopReason'))
const logBefore = db().changelog.length
key(r.root.querySelector('#ssotPop .ssot-po'), '3')
await tick()
check('數字鍵 3 直選：浮層關閉', !popOpen())
check('任務狀態改成 Review', db().issues.find((i) => i.id === TASK)?.st === 'Review', db().issues.find((i) => i.id === TASK))
check('改狀態走 commit()（寫進變更紀錄）', db().changelog.length === logBefore + 1 && db().changelog[0]?.ent === 'Issue 狀態', db().changelog[0])

stBtn()?.click()
await tick()
const done = Array.from(r.root.querySelectorAll('#ssotPop .ssot-po')).find((b) => b.getAttribute('data-v') === 'Done') as HTMLElement | undefined
done?.click()
await tick()
check('有原因欄時：點選項先選起來、浮層還開著', !!popOpen() && !!done?.classList.contains('pick'))
const reason = r.root.querySelector('#ssotPopReason') as HTMLInputElement | null
if (reason) reason.value = '客戶已驗收'
key(reason, 'Enter')
await tick()
check('Enter：套用完成', db().issues.find((i) => i.id === TASK)?.st === 'Done' && !popOpen())
const reasonNote = db().objectComments.find((n) => n.parent === TASK && String(n.x).includes('客戶已驗收'))
check('原因存成這一項的備註', !!reasonNote && reasonNote.w === 'yz' && String(reasonNote.x).includes('完成'), reasonNote)
check('原因備註跟狀態同一筆 commit()（變更紀錄寫進備註串）', db().changelog[0]?.ent === 'Issue 狀態' && reasonNote?.kind === 'change', db().changelog[0])

// ---- 備註輸入框：@ 提及與送出 ----
taskRow()?.click()
await tick()
await settled(r.root)
const box = () => r.root.querySelector('#ssotNoteIn') as HTMLTextAreaElement | null
const input = box()
if (input) {
  input.value = '請 @L'
  input.setSelectionRange(input.value.length, input.value.length)
  input.dispatchEvent(new win.Event('input', { bubbles: true }))
}
await tick()
await settled(r.root)
const mention = r.root.querySelector('#ssotMention') as HTMLElement | null
check('打 @ 出現提及候選', !!mention && !mention.hidden && text(mention).includes('Lily'), mention?.outerHTML)
key(box(), 'Enter')
await tick()
await settled(r.root)
check('Enter 選提及：換成「@Lily 」', box()?.value === '請 @Lily ', box()?.value)
if (box()) box()!.value = '請 @Lily 週一前回覆設計稿'
key(box(), 'Enter')
await tick()
const sent = db().objectComments.find((n) => n.parent === TASK && n.x === '請 @Lily 週一前回覆設計稿')
check('送出：多一則自己名義的人的備註', !!sent && sent.w === 'yz' && !sent.aiNote, sent)
check('送出走 commit()', db().changelog[0]?.ent === '備註')
check('檢查器的備註串立刻出現這則', text(insp()).includes('週一前回覆設計稿'))

// ---- 篩選列 ----
;(insp()?.querySelector('.ssot-insp-crumb button[aria-label="關閉檢查器"]') as HTMLElement | null)?.click()
await tick()
check('關閉檢查器', !insp())
const all = rows().length
drop('類型')?.click()
await tick()
const taskOpt = Array.from(r.root.querySelectorAll('#ssotPop .ssot-po')).find((b) => text(b.querySelector('.ssot-st')) === '任務') as HTMLElement | undefined
taskOpt?.click()
await tick()
const types = rows().map((x) => text(x.querySelector('.ssot-ic')))
check('下拉篩選「類型：任務」：只剩任務、篩選籤變藍', types.length > 0 && types.length < all && types.every((t) => t === '任務') && !!r.root.querySelector('.ssot-fd.on'), types)
const search = r.root.querySelector('[data-ssot-search="opMaster"]') as HTMLInputElement | null
if (search) {
  search.value = '邀請函'
  search.dispatchEvent(new win.Event('input', { bubbles: true }))
}
await tick()
check('搜尋：只剩符合的列', rows().length === 1 && !!taskRow(), rows().map((x) => text(x)))

check('全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
r.workbench.destroy()
console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
