/**
 * 新版介面第 36 輪（PLN-077 · docx 第 7 章 O-08～O-12）：營運總表的後半——節奏規則、節奏的每一次、活動、承諾、快速新增。
 *
 *   npx tsx scripts/check-ops-desk.mts
 *   npx tsx scripts/check-ops-desk.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 伺服器端（純函式／原始碼，不碰資料庫）：
 *   S1 每月第 N 個星期幾：RRULE BYDAY=+3FR／-1FR 展開正確（不改表）
 *   S2 停用帶 until：until 以前照舊展開（過去紀錄與履行率保留），之後不再產生；舊式停用（沒 until）照舊不展開
 *   S3 改過規則：舊規則下已跑的紀錄照舊算進來（不消失、不算斷層）
 *   S4 /待決、/落後原因：只對活動／承諾開放；一定要附日誌來源；示範模式挑 Need Decision 段
 *   S5 節奏紀錄草稿：引用的行要在清單裡；示範模式附來源
 *   S6 快速新增看懂：日期、專案、@人、★、類別；模型給清單外的專案或人一律丟掉
 *   S7 原始碼：每次呼叫模型先佔帳（advisory lock＋每日次數同一交易）、不自動重試、送 AI 前確認 store 過了可見性關卡；
 *      新路由都包 withViewerGate＋gateJson；停用／結束日沒帶就不動（OP-15）；有資料夾的活動不能換專案（OP-14）；
 *      不是參與者不能改規則、不能記每一次
 * 畫面（jsdom 真的點；負責人＋成員）：
 *   A O-08 節奏規則檢查器：第 N 個星期幾、星期圓鈕、接下來三次；改一欄只動那一欄；停用是獨立動作、過去紀錄保留；
 *      完整表單存檔不會把停用改回啟用
 *   B O-09 列內展開：沒標的那一次突出、AI 從當天日誌帶入草稿（附來源）、沒改過不給存、改過 Enter 存並跳到下一個；
 *      別人的紀錄不被清掉；改期要選日期
 *   C O-10 活動檢查器：就地改地點只動那一欄、有會議資料夾時連結專案唯讀帶鎖、活動結束前不要求回顧、/待決 只在活動出現
 *   D O-11 承諾檢查器：條文引用、近 8 週履行格、補一筆紀錄狀態重算、刪紀錄；成員看沒參與專案的承諾只有名稱與狀態
 *   E O-12 快速新增：一句話看懂、右側草稿、Enter 建立（人按了才寫）、同時補里程碑日期、承諾導到條文、成員的任務只能選參與的專案
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { commandAllowed, mockCommand, validateCommandOutput, type NoteCommandTarget } from '../src/lib/ai/note-commands/note-commands'
import { parseQuickText, validateQuickParse } from '../src/lib/ai/note-commands/quick-add'
import { mockSessionDraft, validateSessionDraft } from '../src/lib/ai/note-commands/session-draft'
import { buildSpine, expandRule, parseRule } from '../src/lib/ui-data/yuanzhan/operating-spine'
import { mountAll } from './operating-runtime-harness'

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

/* ================================================================== */
/* 伺服器端                                                              */
/* ================================================================== */
{
  check('S1 每月第三個週五（+3FR）：9/18、10/16、11/20', expandRule('FREQ=MONTHLY;BYDAY=+3FR', '2026-06-19', { from: '2026-09-01', to: '2026-11-30' }).join(',') === '2026-09-18,2026-10-16,2026-11-20', expandRule('FREQ=MONTHLY;BYDAY=+3FR', '2026-06-19', { from: '2026-09-01', to: '2026-11-30' }))
  check('S1 每月最後一個週五（-1FR）：9/25、10/30', expandRule('FREQ=MONTHLY;BYDAY=-1FR', '2026-06-19', { from: '2026-09-01', to: '2026-10-31' }).join(',') === '2026-09-25,2026-10-30')
  const p = parseRule('FREQ=MONTHLY;BYDAY=+2TU')
  check('S1 解析：序數進 bynth、不混進每週的 byday', p.bynth.length === 1 && p.bynth[0].n === 2 && p.bynth[0].day === 'TU' && p.byday.length === 0, p)
  check('S1 每月幾號照舊', expandRule('FREQ=MONTHLY;BYMONTHDAY=15', '2026-06-15', { from: '2026-09-01', to: '2026-10-31' }).join(',') === '2026-09-15,2026-10-15')

  const store = (r: Row, sessions: Row[] = []) => ({ rhythms: [{ id: 'R', title: '測試節奏', kind: 'ritual', scope: 'company', ownerIds: ['yz'], ...r }], sessions }) as never
  const items = (st: never) => buildSpine(st, { from: '2026-08-01', to: '2026-10-31' }, '2026-09-12', { refTypes: ['session'] })
  const off = items(store({ rrule: 'FREQ=WEEKLY;BYDAY=MO', dtstart: '2026-08-03', active: false, until: '2026-08-31' }, [{ rhythmId: 'R', occurrenceDate: '2026-08-10', state: 'done' }]))
  check('S2 停用（帶 until）：until 以前的每一次照舊展開、已跑的紀錄還在', off.length === 5 && off.some((i) => i.refId === 'R|2026-08-10' && i.state === 'done'), off.map((i) => i.date))
  check('S2 停用（帶 until）：之後不再產生新的一次', off.every((i) => i.date <= '2026-08-31'))
  check('S2 舊式停用（沒 until）照舊整個不展開', items(store({ rrule: 'FREQ=WEEKLY;BYDAY=MO', dtstart: '2026-08-03', active: false })).length === 0)
  const moved = items(store({ rrule: 'FREQ=MONTHLY;BYDAY=+3FR', dtstart: '2026-09-12' }, [{ rhythmId: 'R', occurrenceDate: '2026-08-10', state: 'done' }, { rhythmId: 'R', occurrenceDate: '2026-08-17', state: 'skip' }]))
  check('S3 改過規則：舊規則下已跑／跳過的紀錄照舊算進來', moved.some((i) => i.refId === 'R|2026-08-10' && i.state === 'done') && moved.some((i) => i.refId === 'R|2026-08-17' && i.state === 'skipped'), moved.map((i) => [i.date, i.state]))
  check('S3 改過規則：新規則從開始日起才有，開始日以前不出現「沒跑」', !moved.some((i) => i.state === 'missed'))

  check('S4 /待決 只對活動、/落後原因 只對承諾；其他指令照舊', commandAllowed('decisions', 'occasions') && !commandAllowed('decisions', 'issues') && commandAllowed('reason', 'commitments') && !commandAllowed('reason', 'occasions') && commandAllowed('summary', 'commitments'))
  const t = (o: Partial<NoteCommandTarget>): NoteCommandTarget => ({ collection: 'occasions', id: 'OC-1', name: '會計 SSOT 會面', due: '2026-09-16', dueEditable: true, state: '', project: '會計 SSOT', ...o })
  const lines = [
    { day: '2026-09-11', author: 'yz', authorName: '戴宇星', line: 3, blockId: 'b3', text: '整理報價', section: 'Today', sectionLine: 1 },
    { day: '2026-09-12', author: 'yz', authorName: '戴宇星', line: 6, blockId: 'b6', text: '要不要帶價格表', section: 'Need Decision', sectionLine: 1 },
  ]
  check('S4 /待決：模型沒引用日誌的行就不收（一定要有來源）', validateCommandOutput({ body: '建議會前決定', line: '', quote: '', due: '' }, 'decisions', t({}), lines, '2026-09-12') === null)
  const v = validateCommandOutput({ body: '建議會前決定', line: 'L2', quote: '要不要帶價格表', due: '2026-09-20' }, 'decisions', t({}), lines, '2026-09-12')
  check('S4 /待決：來源帶段落（Need Decision 第 1 行）、不收建議日期', v?.source?.kind === 'journal' && (v.source as Row).section === 'Need Decision' && (v.source as Row).sectionLine === 1 && v.suggest === null, v)
  const mk = mockCommand('decisions', t({}), [], lines, '2026-09-12')
  check('S4 示範模式 /待決：挑 Need Decision 段的那一行、附來源', /要不要帶價格表/.test(mk.body) && (mk.source as Row | null)?.section === 'Need Decision', mk)
  check('S4 示範模式 /落後原因：沒有日誌行 → 沒有來源', mockCommand('reason', t({ collection: 'commitments' }), [], [], '2026-09-12').source === null)

  check('S5 草稿：引用的行不在清單 → 不收', validateSessionDraft({ draft: '談了權限', line: 'L9', quote: '' }, lines) === null)
  const sd = validateSessionDraft({ draft: '談了權限', line: 'L1', quote: '捏造' }, lines)
  check('S5 草稿：收下、引句換成原文、附段落', sd?.draft === '談了權限' && sd.source?.quote === '整理報價' && (sd.source as Row).section === 'Today', sd)
  const ms = mockSessionDraft('學習日', '2026-09-11', lines)
  check('S5 示範模式：草稿與來源；沒有日誌回空草稿', !!ms.draft && !!ms.source && mockSessionDraft('學習日', '2026-09-11', []).draft === '')

  const ctx = { today: '2026-09-12', kind: 'occasion' as const, projects: [{ id: 'P1', name: '柏翰・Google Workspace 導入' }, { id: 'P2', name: '會計 SSOT' }], people: [{ key: 'yz', name: '戴宇星' }, { key: 'lily', name: 'Lily' }] }
  const q = parseQuickText('9/30 柏翰 2 小時教育訓練 @Lily ★', ctx)
  check('S6 看懂：名稱、日期、專案、@人、★、類別（有專案＝客戶會議）', q.title === '2 小時教育訓練' && q.date === '2026-09-30' && q.projectId === 'P1' && q.who.join() === 'lily' && q.star && q.cat === '客戶會議', q)
  check('S6 節奏：「每月第三個週五」看成 BYDAY=+3FR', parseQuickText('月營運會議 每月第三個週五 14:00', { ...ctx, kind: 'session' }).rrule === 'FREQ=MONTHLY;BYDAY=+3FR')
  const vq = validateQuickParse({ title: 'x', date: '2026-13-40', time: '', project: 'P-HIDDEN', who: ['kai', 'yz'], star: false }, '9/30 柏翰 x', ctx)
  check('S6 模型給清單外的專案、人、不合法日期 → 丟掉（回規則版）', vq.projectId === 'P1' && vq.who.join() === 'yz' && vq.date === '2026-09-30', vq)

  const svc = fs.readFileSync('src/lib/services/operating-note-command.service.ts', 'utf8')
  const body = (fn: string) => {
    const i = svc.indexOf(`export async function ${fn}`)
    const j = svc.indexOf('\nexport ', i + 10)
    return i < 0 ? '' : svc.slice(i, j < 0 ? undefined : j)
  }
  check('S7 帳本：佔位與每日次數在同一個交易、用 advisory lock 排隊', /pg_advisory_xact_lock/.test(svc) && /async function reserveCall[\s\S]*?\$transaction[\s\S]*?count\([\s\S]*?create\(/.test(svc))
  check('S7 帳本：呼叫模型不自動重試（一列對一次呼叫）、失敗也記一筆', /maxRetries: 0/.test(svc) && /failed: true/.test(svc))
  for (const fn of ['runNoteCommand', 'suggestRhythmAgenda', 'draftSessionNote', 'parseQuickAdd']) {
    const b = body(fn)
    check(`S7 ${fn}：送 AI 前確認 store 過了可見性關卡（assertGated）`, /assertGated\(store\)/.test(b), fn)
    if (fn !== 'runNoteCommand') check(`S7 ${fn}：先佔帳再呼叫模型`, b.indexOf('reserveCall(') >= 0 && b.indexOf('reserveCall(') < b.indexOf('structured('), fn)
  }
  check('S7 runNoteCommand：先佔帳再呼叫模型', body('runNoteCommand').indexOf('reserveCall(') < body('runNoteCommand').indexOf('structured('))
  check('S7 關卡：assertGated 用 wasPresented（presentStoreForViewer 的那一份）', /wasPresented\(store\)/.test(svc))
  for (const r of ['session-draft', 'quick-parse', 'note-command', 'rhythm-agenda']) {
    const src = fs.readFileSync(`src/app/api/company/operating/ai/${r}/route.ts`, 'utf8')
    check(`S7 路由 ${r}：包 withViewerGate、回應走 gateJson("ai.note")`, /export const POST = withViewerGate\(/.test(src) && /gateJson\("ai\.note"/.test(src) && !/NextResponse\.json\(/.test(src))
  }
  const cmd = fs.readFileSync('src/lib/services/operating-commands.service.ts', 'utf8')
  check('S7 OP-15：節奏存檔沒帶 active／until 就不動', /"until" in row \|\| !existing \? \{ until: toDateOnly\(row\.until\) \} : \{\}/.test(cmd) && /"active" in row \|\| !existing \? \{ active: row\.active !== false \} : \{\}/.test(cmd))
  check('S7 OP-14：有會議資料夾的活動不能換專案', /existing\?\.folderId && "projectId" in data/.test(cmd))
  check('S7 不是參與者不能改節奏規則、不能記每一次', /只有這個節奏的參與者能改它的規則/.test(cmd) && /只有這個節奏的參與者能記這一次/.test(cmd))
  {
    // 第 36 輪安全驗證：刪除也在參與者守門之後；承諾只有負責人或承諾負責人；來源文件只有負責人；docs 跟著承諾的可見性
    const rh = cmd.slice(cmd.indexOf('async function applyRhythm('), cmd.indexOf('async function applySession('))
    check('S7 節奏刪除在參與者守門之後（不能先 return）', rh.indexOf('只有這個節奏的參與者能改它的規則') > 0 && rh.indexOf('只有這個節奏的參與者能改它的規則') < rh.indexOf('change.op === "delete"'))
    const cm = cmd.slice(cmd.indexOf('async function applyCommitment('), cmd.indexOf('async function applyThread('))
    check('S7 承諾：非負責人且不是承諾負責人 → 改、補紀錄、刪都擋；負責人不能改成別人', /existingCommit\.ownerKey !== ctx\.actorKey/.test(cm) && /承諾的負責人不能改成別人/.test(cm) && cm.indexOf('只有這個承諾的負責人能改它') < cm.indexOf('change.op === "delete"'))
    const dc = cmd.slice(cmd.indexOf('async function applyDocument('), cmd.indexOf('async function applyCommitment('))
    check('S7 承諾的來源文件：只有負責人能寫（含刪除）', dc.indexOf('if (!isOwnerActor(ctx)) throw') > 0 && dc.indexOf('if (!isOwnerActor(ctx)) throw') < dc.indexOf('change.op === "delete"'))
    const vg = fs.readFileSync('src/lib/services/viewer-gate.ts', 'utf8')
    check('S7 關卡：docs 跟著承諾（child-of:commitments），排在 commitments 之後', /docs: "child-of:commitments"/.test(vg) && /"commitments", "docs"/.test(vg))
  }
}

/* ================================================================== */
/* 畫面                                                                  */
/* ================================================================== */
type DBish = {
  rhythms: Array<Row & { id: string; title: string; rrule: string; active?: boolean; until?: string | null; dtstart: string; ownerIds?: string[] }>
  sessions: Array<Row & { rhythmId: string; occurrenceDate: string; state: string; note?: string; movedTo?: string }>
  occasions: Array<Row & { id: string; title: string; place?: string; at?: string; projectId?: string; folderId?: string; onDate: string; recap?: string }>
  commitments: Array<Row & { id: string; t: string; logs: Row[]; st: string }>
  milestones: Array<Row & { id: string; title: string; dueOn: string }>
  issues: Array<Row & { id: string; t: string; p: string }>
  objectComments: Array<Row>
  projects: Array<Row & { id: string; t: string; owner?: string; members?: Row }>
}
type Mounted = { root: HTMLElement; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): DBish } }

let hiddenProject = ''
async function mount(me: 'yz' | 'lily') {
  return (await mountAll(
    'showcase',
    runtimePath,
    (state) => {
      const data = state.data as Row
      data.me = me
      // 沒參與專案的承諾（成員只看名稱與狀態）：挑一個 lily 沒帶、沒工作、沒被加成員的專案
      const projects = data.projects as Array<Row & { id: string }>
      const issues = data.issues as Row[]
      const px = projects.find((p) => p.owner !== 'lily' && !issues.some((i) => i.p === p.id && i.owner === 'lily') && !((p.members as Row | undefined) || {}).lily)
      hiddenProject = px ? px.id : ''
      ;(data.commitments as Row[]).push({ id: 'C-R36X', doc: 'D1', clause: 'C3', dir: '內部', t: 'R36 沒參與的承諾', owner: 'yz', st: '落後', due: '每週', projectId: hiddenProject, logs: [{ d: '2026-09-08', t: 'R36機密紀錄', src: '手動', ok: false }] })
      return state
    },
    { walk: false },
  )) as unknown as Mounted
}

const r = await mount('yz')
const win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
const db = () => r.workbench.snapshot()
const q = (sel: string, root: ParentNode = r.root) => root.querySelector(sel) as HTMLElement | null
const qa = (sel: string, root: ParentNode = r.root) => Array.from(root.querySelectorAll(sel)) as HTMLElement[]
const rows = (root: ParentNode = r.root) => qa('[data-ssot-tbl="opMaster"] tr.ssot-r', root)
const rowOf = (title: string, root: ParentNode = r.root) => rows(root).find((x) => text(x.querySelector('.ssot-t1')).includes(title))
const node = async (label: string, root: ParentNode = r.root) => {
  ;(qa('.om-tree .om-ti', root).find((b) => text(b.querySelector('span')) === label && !b.classList.contains('om-crumb')))?.click()
  await tick()
}
const fire = (el: Element | null | undefined, type: string, extra?: Row) => {
  if (!el) return
  const ev = new win.Event(type, { bubbles: true, cancelable: true })
  if (extra) for (const [k, v] of Object.entries(extra)) Object.defineProperty(ev, k, { value: v })
  el.dispatchEvent(ev)
}
const key = (el: Element | null | undefined, k: string, extra?: Row) => {
  if (!el) return
  el.dispatchEvent(new win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...(extra || {}) }))
}
const pick = async (v: string) => {
  ;(q(`#ssotPop .ssot-po[data-v="${v}"]`))?.click()
  await tick()
}
const rh = (title: string) => db().rhythms.find((x) => x.title === title)!
const TODAY = '2026-09-12'

r.workbench.navigate('operating', 0)
await tick(80)

/* A O-08 ------------------------------------------------------------- */
await node('節奏')
rowOf('月營運會議')?.click()
await tick()
const insp = () => q('[data-om-rh-rule]')
check('A 節奏列開的是節奏規則檢查器（不是表單）', !!insp() && !q('#formModalWrap.on, #drawer.on'))
check('A 每月「第三個」＋星期圓鈕「五」亮著', (q('[data-om-nth]') as HTMLSelectElement | null)?.value === '3' && !!q('[data-om-wd="FR"].on'), [(q('[data-om-nth]') as HTMLSelectElement | null)?.value, qa('[data-om-wd].on').map((b) => b.dataset.omWd)])
check('A 接下來三次：9/18、10/16、11/20，註明只影響未來', qa('[data-om-next]').map(text).join(' ') === '9/18 五 10/16 五 11/20 五' && /改規則只影響未來/.test(text(q('[data-om-next-list]'))), qa('[data-om-next]').map(text))
const before = { ...rh('月營運會議') }
const sesBefore = db().sessions.length
q('[data-om-wd="TH"]')?.click()
await tick()
const afterWd = rh('月營運會議')
check('A 點「四」：規則改成第三個週四，其他欄位（停用、結束日、名稱、參與）不動', afterWd.rrule === 'FREQ=MONTHLY;BYDAY=+3TH' && afterWd.active !== false && (afterWd.until ?? null) === (before.until ?? null) && afterWd.title === before.title && JSON.stringify(afterWd.ownerIds) === JSON.stringify(before.ownerIds), afterWd)
check('A 改規則只影響未來：開始日在今天以前就從今天起生效、已跑的紀錄一筆不少', afterWd.dtstart >= TODAY && db().sessions.length === sesBefore, [afterWd.dtstart, db().sessions.length, sesBefore])
check('A 改完留一則變更紀錄', db().objectComments.some((n) => n.parent === afterWd.id && n.kind === 'change' && /規則改為「每月第三個週四」/.test(String(n.x))))
;(q('[data-om-rh-off]'))?.click()
await tick()
check('A 「停用…」是獨立動作：浮層寫明過去紀錄與履行率保留', /停用這個節奏/.test(text(q('#ssotPop'))) && /過去的紀錄與履行率保留/.test(text(q('#ssotPop'))))
await pick('off')
const offR = rh('月營運會議')
check('A 停用：寫 active=false、until=今天；紀錄一筆不少', offR.active === false && offR.until === TODAY && db().sessions.length === sesBefore, [offR.active, offR.until])
check('A 停用之後檢查器寫「已停用」、可以恢復', /已停用/.test(text(q('[data-om-rh-rule] .ssot-insp-crumb'))) && !!q('[data-om-rh-on]'))
// ⋯ 不放「開完整表單」（欄位都在檢查器裡，第 36 輪畫面驗證）；別處仍開得到的完整表單也只送改動欄位、不動停用（OP-15）
check('A ⋯ 只有刪除，沒有「開完整表單」（不放重複入口）', !qa('[data-om-rh-rule] .om-ms-menu button').some((b) => text(b) === '開完整表單'))
const formsSrc = fs.readFileSync('src/components/yuanzhan/v5/operating-forms.source.js', 'utf8')
check('A OP-15：完整表單（物件索引等別的入口）存檔不送 active／until、規則沒動就保留原規則', /const \{ until, active, \.\.\.rest \} = body/.test(formsSrc) && /if \(ruleSame\) rest\.rrule = e\.rrule/.test(formsSrc) && /Object\.assign\(e, rest\)/.test(formsSrc))
const formR = rh('月營運會議')
check('A 停用後仍是停用、結束日還在', formR.active === false && formR.until === TODAY)
await node('節奏')
check('A 停用的節奏在類型＝節奏裡是「已停用」，未完成裡看不到', /已停用/.test(text(rowOf('月營運會議')?.querySelector('[data-col="st"]'))))
await node('總表')
check('A 總表（未完成）不列停用的節奏', !rowOf('月營運會議'))

/* B O-09 ------------------------------------------------------------- */
await node('節奏')
const learn = rh('公司學習日')
const missed = (() => {
  const all = expandRule(learn.rrule, learn.dtstart, { from: '2026-05-01', to: '2026-09-11' })
  return all.filter((d) => !db().sessions.some((s) => s.rhythmId === learn.id && s.occurrenceDate === d)).pop() || ''
})()
;(rowOf('公司學習日')?.querySelector('[data-om-rx-tg]') as HTMLElement | null)?.click()
await tick()
const rx = () => q(`[data-om-rx="${learn.id}"]`)
check('B 列內展開「每一次」：表格裡，不開表單', !!rx() && !q('#formModalWrap.on, #drawer.on') && !!rx()?.closest('[data-ssot-tbl="opMaster"]'))
check('B 沒標記的那一次突出（紅色「該跑沒跑」）並展開編輯', !!q(`[data-om-rx-d="${missed}"].miss.open`) && /該跑沒跑/.test(text(q(`[data-om-rx-d="${missed}"]`))) && !!q('[data-om-rx-ed]'), missed)
check('B 分段鈕：已跑／跳過／改期到…；錄音檔名不顯示', qa('[data-om-rx-mark]').map(text).join('|') === '已跑|跳過|改期到…' && !/錄音|\.m4a|\.mp3/.test(text(rx())))
const otherNotes = db().sessions.filter((s) => s.rhythmId === learn.id).map((s) => [s.occurrenceDate, s.note])
q('[data-om-rx-draft]')?.click()
await tick(60)
const ta = () => q('#omRxNote') as HTMLTextAreaElement | null
check('B AI 從當天日誌帶入草稿（附來源：日誌・段落・第幾行）', !!ta()?.value && /學習日|Workspace/.test(ta()!.value) && /來源：日誌 .* Today 第 \d 行/.test(text(q('[data-om-rx-src]'))), [ta()?.value, text(q('[data-om-rx-src]'))])
key(ta(), 'Enter')
await tick()
check('B 草稿沒改過不給存（人改過才存）', !db().sessions.some((s) => s.rhythmId === learn.id && s.occurrenceDate === missed))
ta()!.value = ta()!.value + '（確認過）'
fire(ta(), 'input')
key(ta(), 'Enter')
await tick()
const saved = db().sessions.find((s) => s.rhythmId === learn.id && s.occurrenceDate === missed)
check('B 改過按 Enter：這一次存成「已跑」＋紀錄', saved?.state === 'done' && /確認過/.test(String(saved.note)), saved)
check('B 別的紀錄沒被清掉或改掉', otherNotes.every(([d, n]) => db().sessions.find((s) => s.rhythmId === learn.id && s.occurrenceDate === d)?.note === n))
check('B 存了之後履行數更新、那一次變「已跑」', /已跑/.test(text(q(`[data-om-rx-d="${missed}"]`))))
// 改期要選日期
const shoot = rh('週一拍攝前確認')
;(rowOf('週一拍攝前確認')?.querySelector('[data-om-rx-tg]') as HTMLElement | null)?.click()
await tick()
const anyPast = qa(`[data-om-rx="${shoot.id}"] [data-om-rx-d]`).find((x) => !x.querySelector('button')?.hasAttribute('disabled'))
;(anyPast?.querySelector('button') as HTMLElement | null)?.click()
await tick()
const shootDate = anyPast?.getAttribute('data-om-rx-d') || ''
const shootBefore = { ...(db().sessions.find((s) => s.rhythmId === shoot.id && s.occurrenceDate === shootDate) || {}) }
;(qa('[data-om-rx-mark]').find((b) => text(b) === '改期到…'))?.click()
await tick()
;(q('[data-om-rx-save]'))?.click()
await tick()
check('B 改期沒選日期 → 不存、原紀錄不動', JSON.stringify(db().sessions.find((s) => s.rhythmId === shoot.id && s.occurrenceDate === shootDate) || {}) === JSON.stringify(shootBefore))
key(ta() || q('[data-om-rx-ed]'), 'Escape')
q('[data-om-rx-tg].on')?.click()
await tick()

/* C O-10 ------------------------------------------------------------- */
await node('活動')
rowOf('會計 SSOT 會面')?.click()
await tick()
const oc = () => q('[data-om-oc]')
const occ0 = { ...db().occasions.find((o) => o.title === '會計 SSOT 會面')! }
check('C 活動檢查器：類別、日期、時間、地點、參與、重要、連結專案、提醒、事後回顧、備註串', !!oc() && ['類別', '日期', '時間', '地點', '參與', '重要', '連結專案', '提醒'].every((k) => qa('dt', oc()!).some((d) => text(d) === k)) && /事後回顧/.test(text(oc())), qa('dt', oc() || r.root).map(text))
check('C 活動還沒結束：回顧框停用、寫「活動結束後才會要你寫」', (q('.om-oc-recap', oc()!) as HTMLTextAreaElement | null)?.disabled === true && /活動結束後才會要你寫/.test(text(oc())))
const placeIn = qa('input', oc()!).find((i) => i.getAttribute('aria-label') === '地點') as HTMLInputElement | undefined
placeIn!.value = 'R36 測試地點'
fire(placeIn, 'change')
await tick()
const occ1 = db().occasions.find((o) => o.id === occ0.id)!
check('C 就地改地點：只動那一欄（標題、日期、專案、參與、回顧不變）', occ1.place === 'R36 測試地點' && occ1.title === occ0.title && occ1.onDate === occ0.onDate && occ1.projectId === occ0.projectId && JSON.stringify(occ1.actorIds) === JSON.stringify(occ0.actorIds) && (occ1.recap || '') === (occ0.recap || ''), occ1)
check('C 備註串有 /待決 的 AI 備註，附 Need Decision 來源', /Need Decision 第 1 行/.test(text(oc())) && /要不要帶價格表/.test(text(oc())))
const tan = q('#ssotNoteIn') as HTMLTextAreaElement | null
tan!.value = '/'
tan!.setSelectionRange(1, 1)
fire(tan, 'input')
await tick()
check('C 活動的「/」選單有 /待決，沒有 /落後原因', qa('#ssotMention.om-slash button').some((b) => /\/待決/.test(text(b))) && !qa('#ssotMention.om-slash button').some((b) => /\/落後原因/.test(text(b))), qa('#ssotMention button').map(text))
tan!.value = ''
fire(tan, 'input')
await node('活動')
const withFolder = db().occasions.find((o) => o.folderId && o.projectId)!
rowOf(withFolder.title)?.click()
await tick()
check('C 有會議資料夾：連結專案唯讀帶鎖、寫「會議資料夾在這個專案」、沒有改專案的按鈕', !!q('[data-om-oc-lock]', oc()!) && /會議資料夾在這個專案/.test(text(q('[data-om-oc-lock]'))) && !q('[data-pm-link]', oc()!), text(oc()).slice(0, 200))
check('C 有會議資料夾：右上「開會議資料夾」', !!q('[data-om-oc-folder]', oc()!))
check('C ⋯ 沒有「開完整表單」（欄位都在檢查器裡）', !qa('button', oc()!).some((b) => text(b) === '開完整表單'))

/* D O-11 ------------------------------------------------------------- */
await node('承諾')
rowOf('cowork')?.click()
await tick()
const cm = () => q('[data-om-cm]')
check('D 承諾檢查器：條文引用（文件名＋條號＋原文）與「看條文全文」', /Lily 部分工時勞動契約 v1/.test(text(q('[data-om-clause]'))) && /每週現場 cowork/.test(text(q('[data-om-clause]'))) && !!q('[data-om-cm-clause]'))
check('D 狀態「落後」由最近一筆紀錄算出；近 8 週履行格', /落後/.test(text(cm())) && /由最近的紀錄算出/.test(text(cm())) && qa('.om-cmw i', cm()!).length === 8 && qa('.om-cmw i.bad', cm()!).length >= 1)
check('D 備註串有 /落後原因 的 AI 備註（附 Yesterday 來源）', /Yesterday 第 2 行/.test(text(cm())))
// 補一筆「沒做到」：狀態依最近的紀錄重算（履行中 → 落後）
await node('承諾')
rowOf('1:1 檢核')?.click()
await tick()
const cmId = db().commitments.find((c) => /1:1 檢核/.test(c.t))!.id
const logsBefore = db().commitments.find((c) => c.id === cmId)!.logs.length
check('D 先是「履行中」', db().commitments.find((c) => c.id === cmId)!.st === '履行中')
q('[data-om-cm-addb]')?.click()
await tick()
;(qa('[data-om-cm-add] .ssot-seg button').find((b) => text(b) === '沒做到'))?.click()
await tick()
const tIn = q('#omCmT') as HTMLInputElement | null
tIn!.value = '本月 1:1 延期'
fire(tIn, 'input')
key(q('#omCmT'), 'Enter')
await tick()
const cmAfter = db().commitments.find((c) => c.id === cmId)!
check('D 補一筆紀錄（一行）：多一筆「沒做到」、狀態重算成落後', cmAfter.logs.length === logsBefore + 1 && cmAfter.logs[0].t === '本月 1:1 延期' && cmAfter.logs[0].ok === false && cmAfter.st === '落後', [cmAfter.logs.length, cmAfter.st, cmAfter.logs[0]])
check('D 補的紀錄標來源（手動 · 營運總表）', /手動 · 營運總表/.test(String(cmAfter.logs[0].src)))
;(q('[data-om-cml-del="0"]'))?.click()
await tick()
// assert-change: 第 49b 輪 C-07 刪一筆履行紀錄從狀態浮層的「刪除／取消」改成貼著按鈕的確認浮層；只是承諾裡的一項（不是整列），所以寫「10 分鐘內可以按「復原」」而不是 30 天
{
  const conf = q('.gs-pop.if-confirm')
  check('D 刪一筆紀錄先貼著按鈕確認（不是置中彈窗、寫得出能不能還原）', !!conf && /刪除這筆紀錄/.test(conf!.textContent || '') && /10 分鐘內可以按「復原」/.test(conf!.textContent || '') && !/30 天/.test(conf!.textContent || '') && !q('#modalWrap.on'), conf && conf.textContent)
  ;(conf?.querySelector('[data-if-ok]') as HTMLElement | null)?.click()
  await tick()
}
check('D 刪一筆紀錄：回到原本筆數、狀態依剩下的重算（履行中）', db().commitments.find((c) => c.id === cmId)!.logs.length === logsBefore && db().commitments.find((c) => c.id === cmId)!.st === '履行中')

/* E O-12 ------------------------------------------------------------- */
await node('總表')
q('[data-om-new]')?.click()
await tick()
const qIn = () => q('#omQaIn') as HTMLInputElement | null
check('E 右上「新增」打開表格第一列的快速新增（不開表單）', !!qIn() && !!qIn()!.closest('[data-ssot-tbl="opMaster"]') && !q('#formModalWrap.on, #drawer.on'))
qIn()!.value = '9/30 柏翰 2 小時教育訓練 @Lily ★'
fire(qIn(), 'input')
await tick(320)
check('E 一句話看懂：日期、專案、負責、★', /日期 9\/30（三）/.test(text(q('[data-om-qa]'))) && /專案 柏翰/.test(text(q('[data-om-qa]'))) && /負責 Lily/.test(text(q('[data-om-qa]'))) && /★ 關鍵/.test(text(q('[data-om-qa]'))), text(q('[data-om-qa]')))
const draft = () => q('[data-om-qa-draft]')
check('E 草稿面板沒有多餘說明行', !/AI 只填草稿/.test(text(draft())))
check('E 右側草稿（還沒建立）：名稱、類別、日期、連結專案、參與、重要；只有一個主按鈕「建立」', /草稿（還沒建立）/.test(text(draft())) && (q('[data-om-qa-f="title"]') as HTMLInputElement | null)?.value === '2 小時教育訓練' && qa('.btn.pri', draft()!).length === 1 && /建立活動/.test(text(q('[data-om-qa-create]'))))
const occN = db().occasions.length
check('E 打字、看懂都不寫資料（AI 只填草稿）', db().occasions.length === occN && !db().occasions.some((o) => o.title === '2 小時教育訓練'))
const relMs = db().milestones.find((m) => m.title === '2 小時教育訓練')
check('E 提醒相關項目：同名里程碑日期待補，可一起補', !!q('[data-om-qa-rel]') && /日期待補/.test(text(q('[data-om-qa-rel]'))) && !!q('[data-om-qa-fix]') && !!relMs && !relMs.dueOn)
q('[data-om-qa-fix]')?.click()
await tick()
key(qIn(), 'Enter')
await tick()
const made = db().occasions.find((o) => o.title === '2 小時教育訓練')
check('E Enter 建立：活動（9/30、柏翰、Lily、★、客戶會議）', !!made && made.onDate === '2026-09-30' && JSON.stringify(made.actorIds) === '["lily"]' && made.star === true && made.cat === '客戶會議' && !!made.projectId, made)
check('E 同時補里程碑日期：里程碑設成 9/30', db().milestones.find((m) => m.id === relMs?.id)?.dueOn === '2026-09-30')
check('E 建立後開那一筆的檢查器、快速新增列收起', !!q('[data-om-oc]') && !qIn())
// 日曆與甘特工具列的「新增」也開快速新增（O-12），日曆帶入選到的那一天
r.workbench.navigate('operating', 2)
await tick(60)
;(qa('#inner .btn').find((b) => text(b).includes('新增')))?.click()
await tick()
check('E 日曆工具列「新增」：開總表第一列的快速新增（不開舊選擇器）', !!qIn() && !q('#formModalWrap.on, #drawer.on'))
key(qIn(), 'Escape')
await tick()
r.workbench.navigate('operating', 3)
await tick(60)
;(qa('#inner .btn').find((b) => text(b).includes('新增')))?.click()
await tick()
check('E 甘特工具列「新增」：同樣開快速新增', !!qIn() && !q('#formModalWrap.on, #drawer.on'))
key(qIn(), 'Escape')
await tick()
r.workbench.navigate('operating', 0)
await tick(60)
q('[data-om-new]')?.click()
await tick()
;(q('[data-om-qa-kind]'))?.click()
await tick()
check('E 類型浮層：任務／里程碑／節奏／活動／承諾，每種一句定義與快捷鍵', qa('#ssotPop .ssot-po').map((b) => b.getAttribute('data-v')).join(',') === 'task,milestone,session,occasion,commitment' && /從條文來的約定/.test(text(q('#ssotPop'))) && / · T/.test(text(q('#ssotPop'))))
await pick('commitment')
check('E 選「承諾」：不在這裡建立，導到專案條文', !qIn() && /承諾要從條文建立/.test(text(q('#toasts'))))

/* D／E 成員 ------------------------------------------------------------ */
const m = await mount('lily')
const mq = (sel: string) => m.root.querySelector(sel) as HTMLElement | null
const mqa = (sel: string) => Array.from(m.root.querySelectorAll(sel)) as HTMLElement[]
m.workbench.navigate('operating', 0)
await tick(80)
await node('承諾', m.root)
rowOf('R36 沒參與的承諾', m.root)?.click()
await tick()
const mcm = mq('[data-om-cm]')
check('D 成員看沒參與專案的承諾：有名稱與狀態', !!hiddenProject && !!mcm && /R36 沒參與的承諾/.test(text(mcm)) && /落後/.test(text(mcm)), hiddenProject)
check('D 成員看沒參與專案的承諾：不顯示條文原文、紀錄、看條文全文、補紀錄', !mq('[data-om-clause]') && !/每週現場 cowork 二（2）次/.test(text(mcm)) && !/R36機密紀錄/.test(m.root.innerHTML.slice(m.root.innerHTML.indexOf('data-om-cm'))) && !mq('[data-om-cm-clause]') && !mq('[data-om-cm-addb]'))
check('D 成員：那一列的狀態不給改', !rowOf('R36 沒參與的承諾', m.root)?.querySelector('.ssot-stb'))
rowOf('會計 SSOT 月結對帳', m.root)?.click()
await tick()
check('D 示範站本身有掛在成員沒參與專案的承諾（C-016）：成員只看名稱與狀態', /會計 SSOT 月結對帳/.test(text(mq('[data-om-cm]'))) && !/8 月月結對帳完成/.test(text(mq('[data-om-cm]'))) && !mq('[data-om-cm-addb]'))
await node('總表', m.root)
mq('[data-om-new]')?.click()
await tick()
;(mq('[data-om-qa-kind]'))?.click()
await tick()
;(mq('#ssotPop .ssot-po[data-v="task"]'))?.click()
await tick()
const mIn = mq('#omQaIn') as HTMLInputElement | null
mIn!.value = '整理問卷回收'
fire(mIn, 'input')
await tick(320)
const projOpts = mqa('[data-om-qa-draft] select[data-om-qa-f="projectId"] option').map((o) => o.getAttribute('value')).filter(Boolean)
check('E 成員新增任務：專案只能選參與的（沒參與的不在清單）', projOpts.length > 0 && !projOpts.includes(hiddenProject), projOpts)
const issN = m.workbench.snapshot().issues.length
key(mq('#omQaIn'), 'Enter')
await tick()
check('E 成員沒選專案按建立：不寫（任務要屬於參與的專案）', m.workbench.snapshot().issues.length === issN)

check('沒有執行期錯誤', r.errors.length === 0 && m.errors.length === 0, [...r.errors, ...m.errors].slice(0, 3))
r.workbench.destroy()
m.workbench.destroy()
console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
