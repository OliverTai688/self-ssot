/**
 * 新版介面第 21 輪（PLN-077 · docx 第 7 章 O-03～O-07，並補 O-01／O-02 對照稽核）：營運總表的看法。
 *
 *   npx tsx scripts/check-ops-views.mts
 *   npx tsx scripts/check-ops-views.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 伺服器端（純函式，不碰資料庫）：
 *   S1 實況只有一個來源（第 23 輪 /status-interview）：store 不另帶 liveStatus
 *   S2 未確認的實況訪談 AI 備註只給本人（負責人也看不到）；已確認的照物件權限
 *   S3 里程碑獎金：成員只拿到參與專案的 bonus；沒參與的拿掉；負責人完整
 *   S4 「/ 叫 AI」：建議日期只收 /下一步、日期能改、不早於今天；引句一定是原文；示範模式規則
 *   S6 寫入端：成員送來的里程碑沒有 bonus（或不是負責人）就沿用資料庫的值
 * 畫面（jsdom 真的點；負責人＋成員）：
 *   A 右上視圖切換「表格｜日曆｜甘特｜節奏」；檢查器開著才收成重點欄（留備註數）；勾選多列不收欄
 *   B 最新備註 hover 浮層（原文、來源、開來源、套用）；AI 備註「本人已確認」、建議卡「不要」
 *   C 「/ 叫 AI」：選單有 /摘要 /找來源 /下一步 與 @人；/下一步 寫回 AI 備註（附來源、建議日期），按套用才改
 *   D 今天：過去／現在·每個人（實況 WIP）／接下來分組，同一件只出現一次；實況欄；右側實況面板
 *   E 日曆：衝期紅旗、右側當天清單與建議「套用」；拖曳改日期（寫進備註串、可復原）；推導與節奏不給拖
 *   F 甘特：專案可展開、菱形 hover 卡、推導菱形不給拖、日期待補就地設日期
 *   G 節奏：點格子補記（不刪紀錄）、節奏檢查器、AI 會議議題只建議不寫入
 *   H 里程碑檢查器：分段鈕誰都能按、改回進行中要寫原因、獎金參考（試算、不入帳）、推導鎖、⋯ 選單
 *   I 成員：別人的工作不給拖、拖了也不改；實況只看到自己
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { mockCommand, validateCommandOutput, type NoteCommandTarget } from '../src/lib/ai/note-commands/note-commands'
import { mockAgenda } from '../src/lib/ai/note-commands/rhythm-agenda'
import { aiContextNotes, scopeOperatingStore, visibleInterviewNote } from '../src/lib/services/operating-store-scope'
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
/* 伺服器端（純函式）                                                    */
/* ================================================================== */
{

  const note = (o: Row) => ({ parent: 'ISS-1', w: 'ai', x: 'n', ts: '1', aiNote: true, ...o })
  const unconf = note({ source: { kind: 'interview', ref: 'W37' }, subject: 'lily' })
  const conf = note({ source: { kind: 'interview', ref: 'W37' }, subject: 'lily', confirmed: true })
  const journal = note({ source: { kind: 'journal', ref: 'yz', day: '2026-09-11' } })
  check('S2 未確認的訪談 AI 備註：負責人看不到、本人看得到', !visibleInterviewNote(unconf, ['yz']) && visibleInterviewNote(unconf, ['lily']))
  check('S2 已確認的、日誌來的 AI 備註：照物件權限（不受這條影響）', visibleInterviewNote(conf, ['yz']) && visibleInterviewNote(journal, ['kai']))
  {
    // 第 21 輪安全驗證：/ 叫 AI 的上下文不論誰叫都不含未確認的訪談 AI 備註（本人叫也不行，結果會寫成一般 AI 備註）
    const ctx = aiContextNotes([unconf, conf, journal, note({ kind: 'change' }), note({ parent: 'ISS-2' })], 'ISS-1')
    check('S2 送 AI 的備註：不含未確認訪談、變更紀錄與別的物件；已確認與日誌來的照送', ctx.length === 2 && ctx.includes(conf as never) && ctx.includes(journal as never) && !ctx.includes(unconf as never), ctx.length)
  }
  const store = {
    projects: [{ id: 'P-IN', owner: 'lily', t: '參與' }, { id: 'P-OUT', owner: 'yz', t: '沒參與', budget: 9, rate: 5, cap: 10 }],
    issues: [{ id: 'ISS-1', p: 'P-IN', owner: 'lily' }],
    milestones: [{ id: 'MS-IN', projectId: 'P-IN', bonus: 5000 }, { id: 'MS-OUT', projectId: 'P-OUT', bonus: 87654 }],
    objectComments: [unconf, conf, journal],
  }
  const fullView = scopeOperatingStore(store as Row, { full: true, seatKeys: ['yz'] }) as typeof store
  check('S2 負責人拿到的 store：未確認的訪談備註被拿掉', (fullView.objectComments as Row[]).length === 2 && !(fullView.objectComments as Row[]).includes(unconf))
  check('S1 實況只有一個來源（第 23 輪 /status-interview）：營運 store 不另帶 liveStatus', !('liveStatus' in fullView) && !/liveStatus/.test(fs.readFileSync('src/lib/services/operating-store.service.ts', 'utf8')))
  const memView = scopeOperatingStore(store as Row, { full: false, seatKeys: ['lily'] }) as typeof store
  const ms = (id: string) => (memView.milestones as Row[]).find((m) => m.id === id)!
  check('S3 成員：參與專案的里程碑獎金留著', ms('MS-IN').bonus === 5000)
  check('S3 成員：沒參與專案的里程碑獎金拿掉（整份回應找不到那個數字）', !('bonus' in ms('MS-OUT')) && !JSON.stringify(memView).includes('87654'), ms('MS-OUT'))
  check('S3 負責人：獎金完整', (fullView.milestones as Row[]).find((m) => m.id === 'MS-OUT')!.bonus === 87654)

  const t = (o: Partial<NoteCommandTarget>): NoteCommandTarget => ({ collection: 'issues', id: 'ISS-1', name: '驗收報告送審', due: '2026-09-05', dueEditable: true, state: 'Doing', project: '柏翰', ...o })
  const lines = [{ day: '2026-09-11', author: 'lily', line: 1, blockId: 'b1', text: '驗收報告送審：客戶說週三前簽回' }]
  const today = '2026-09-12'
  const v1 = validateCommandOutput({ body: '建議改期', line: 'L1', quote: '客戶說週三前簽回', due: '2026-09-23' }, 'next', t({}), lines, today)
  check('S4 /下一步：日期能改 → 帶建議（到期改 9/23）、來源是那一行、引句是原文', v1?.suggest?.value === '2026-09-23' && v1?.suggest?.label === '到期改 9/23' && v1?.source?.kind === 'journal' && v1.source.quote === '客戶說週三前簽回', v1)
  check('S4 /摘要 不收建議日期', validateCommandOutput({ body: 'x', line: '', quote: '', due: '2026-09-23' }, 'summary', t({}), lines, today)?.suggest === null)
  check('S4 推導（日期不能改）不收建議日期', validateCommandOutput({ body: 'x', line: '', quote: '', due: '2026-09-23' }, 'next', t({ dueEditable: false }), lines, today)?.suggest === null)
  check('S4 早於今天的日期不收', validateCommandOutput({ body: 'x', line: '', quote: '', due: '2026-09-01' }, 'next', t({}), lines, today)?.suggest === null)
  check('S4 引句不是原文：換成那一行的原文', validateCommandOutput({ body: 'x', line: 'L1', quote: '捏造的句子', due: '' }, 'sources', t({}), lines, today)?.source?.quote === lines[0].text)
  check('S4 行號不在清單：沒有來源；內容空：不寫', validateCommandOutput({ body: 'x', line: 'L9', quote: '', due: '' }, 'sources', t({}), lines, today)?.source === null && validateCommandOutput({ body: ' ', line: '', quote: '', due: '' }, 'summary', t({}), lines, today) === null)
  const mk = mockCommand('next', t({}), [], lines, today)
  check('S4 示範模式 /下一步：逾期且日期能改 → 建議第二個工作天（9/12 週六 → 9/15 週二）、附來源', mk.suggest?.value === '2026-09-15' && !!mk.source, mk)
  check('S4 示範模式 /找來源：沒有提到 → 沒有來源', mockCommand('sources', t({}), [], [], today).source === null)
  check('S4 會議議題（示範）：同日兩個里程碑、卡點、逾期都會列成議題、附來源', (() => { const a = mockAgenda({ late: [{ id: 'I', name: '邀請函', due: '2026-09-05' }], blocked: [{ id: 'B', name: '驗收', blocker: '等客戶' }], milestones: [{ id: 'M1', name: 'M03', due: '2026-09-28' }, { id: 'M2', name: '驗收到期', due: '2026-09-28' }] }, today); return a.length >= 3 && /撞在同一天/.test(a[0].text) && a.some((x) => /卡在/.test(x.text)) && a.some((x) => /已過到期日/.test(x.text)) && a.every((x) => x.source.label.startsWith('總表')) })())


  const cmd = fs.readFileSync('src/lib/services/operating-commands.service.ts', 'utf8')
  check('S6 寫入端：里程碑獎金只有負責人送來而且帶了 bonus 才改，否則沿用資料庫的值', /bonusAmount: isOwnerActor\(ctx\) && "bonus" in row \? Math\.max\(0, toAmount\(row\.bonus\)\) : \(existing\?\.bonusAmount \?\? 0\)/.test(cmd))
}

/* ================================================================== */
/* 畫面                                                                  */
/* ================================================================== */
type DBish = {
  issues: Array<Row & { id: string; st: string; due?: string; owner?: string; t: string }>
  milestones: Array<Row & { id: string; title: string; state: string; dueOn: string; derivedFrom?: string; bonus?: number }>
  sessions: Array<Row & { rhythmId: string; occurrenceDate: string; state: string; note?: string }>
  rhythms: Array<Row & { id: string; title: string }>
  objectComments: Array<Row>
  changelog: Array<{ op: string; ent: string; label: string }>
}
type Mounted = { root: HTMLElement; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): DBish } }

async function mount(me: 'yz' | 'lily') {
  return (await mountAll(
    'showcase',
    runtimePath,
    (state) => {
      const data = state.data as Row
      data.me = me
      // O-07 獎金參考：測試資料自己設（柏翰案驗收到期 · NT$ 5,000），示範資料不動（專案詳情的檢查以 M03 沒有獎金為準）
      const e3 = (data.milestones as Row[]).find((x) => x.id === 'MS-E3')
      if (e3) e3.bonus = 5000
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
const cols = (root: ParentNode = r.root) => qa('[data-ssot-tbl="opMaster"] thead th', root).map((th) => th.getAttribute('data-col') || '').filter(Boolean)
const node = async (label: string, root: ParentNode = r.root) => {
  ;(qa('.om-tree .om-ti', root).find((b) => text(b.querySelector('span')) === label && !b.classList.contains('om-crumb')))?.click()
  await tick()
}
const view = async (label: string, root: ParentNode = r.root) => {
  ;(qa('.gs-views button', root).find((b) => text(b) === label) || qa('#tabs .tab', root).find((b) => text(b) === label))?.click()
  await tick(60)
}
const fire = (el: Element | null | undefined, type: string, extra?: Row) => {
  if (!el) return
  const ev = new win.Event(type, { bubbles: true, cancelable: true })
  if (extra) for (const [k, v] of Object.entries(extra)) Object.defineProperty(ev, k, { value: v })
  el.dispatchEvent(ev)
}
const iss = (t: string) => db().issues.find((i) => i.t === t)!
const msOf = (t: string) => db().milestones.find((m) => m.title === t)!

r.workbench.navigate('operating', 0)
await tick(80)

/* A ------------------------------------------------------------------ */
check('A 右上視圖切換是「表格｜日曆｜甘特｜節奏」', qa('.gs-views [data-gs-view]').map(text).join('|') === '表格|日曆|甘特|節奏', qa('.gs-views button').map(text))
check('A 總表完整欄位：類型、最新備註都在', ['kind', 'note'].every((k) => cols().includes(k)), cols())
rowOf('驗收報告送審')?.click()
await tick()
check('A 檢查器開著：收成重點欄（沒有類型、最新備註），留「備註」數', !cols().includes('kind') && !cols().includes('note') && cols().includes('notec') && /3/.test(text(rowOf('驗收報告送審')?.querySelector('[data-col="notec"]'))), cols())
check('A 麵包屑：營運 › 總表 › 驗收報告送審', /營運\s*›\s*總表\s*›\s*驗收報告送審/.test(text(q('.gs-crumb'))), text(q('.gs-crumb')))
;(q('.om-insp .ssot-insp-crumb button[aria-label="關閉檢查器"]'))?.click()
await tick()
;(rowOf('develop interface')?.querySelector('.ssot-pick') as HTMLElement | null)?.click()
await tick()
check('A 勾選多列：表格欄位不變（類型、最新備註還在），右側是批次', cols().includes('kind') && cols().includes('note') && !!q('.om-batch'), cols())
;(q('.om-batch .ssot-insp-crumb button'))?.click()
await tick()

/* B ------------------------------------------------------------------ */
fire(rowOf('邀請函模組')?.querySelector('.om-nc'), 'mouseover')
await tick()
const pop = () => q('#omPop:not([hidden])')
check('B hover 人寫的最新備註：浮層有作者、「人」、內容、開檢查器', /人/.test(text(pop())) && /設計稿週一到/.test(text(pop())) && qa('button', pop() || r.root).some((b) => text(b) === '開檢查器'), text(pop()))
fire(rowOf('驗收報告送審')?.querySelector('.om-nc'), 'mouseover')
await tick()
check('B AI 建議的浮層：原文引句、「套用：到期改 …」', /原文/.test(text(pop())) && /驗收單客戶說週三前簽回/.test(text(pop())) && qa('button', pop() || r.root).some((b) => /^套用：到期改/.test(text(b))), text(pop()))
const dueBefore = iss('驗收報告送審').due
;(qa('button', pop() || r.root).find((b) => /^套用：/.test(text(b))))?.click()
await tick()
check('B 在浮層按「套用」才改：到期日改了、留下採用紀錄', iss('驗收報告送審').due !== dueBefore && db().objectComments.some((n) => n.parent === iss('驗收報告送審').id && n.verdict === 'applied'), [dueBefore, iss('驗收報告送審').due])
rowOf('驗收報告送審')?.click()
await tick()
const aiItems = () => qa('.om-insp [data-note-kind="ai"]')
check('B 實況訪談來的 AI 備註標「本人已確認」、附訪談來源、不給套用／改寫', aiItems().some((x) => /本人已確認/.test(text(x)) && /實況訪談 W37/.test(text(x)) && !x.querySelector('.ssot-n-acts')), aiItems().map(text))
check('B AI 建議卡標「AI 建議」、淡紫底（om-sug）', aiItems().some((x) => x.classList.contains('om-sug') && /AI 建議/.test(text(x))))
;(q('.om-insp .ssot-insp-crumb button[aria-label="關閉檢查器"]'))?.click()
await tick()
rowOf('邀請函模組')?.click()
await tick()

/* C ------------------------------------------------------------------ */
const ta = () => q('#ssotNoteIn') as HTMLTextAreaElement | null
check('C 備註輸入框提示「@ 提及、/ 叫 AI」', /\/ 叫 AI/.test(ta()?.getAttribute('placeholder') || ''))
ta()!.value = '/'
ta()!.setSelectionRange(1, 1)
fire(ta(), 'input')
await tick()
const menu = () => qa('#ssotMention.om-slash button').map(text)
check('C 打「/」：選單有 /摘要、/找來源、/下一步（各一行說明）與 @人', ['/摘要', '/找來源', '/下一步'].every((c) => menu().some((m) => m.startsWith(c))) && menu().some((m) => m.startsWith('@Lily')), menu())
const notesBefore = db().objectComments.filter((n) => n.parent === iss('邀請函模組').id).length
ta()!.value = '/下一步'
ta()!.setSelectionRange(4, 4)
fire(ta(), 'input')
await tick()
ta()!.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
await tick(80)
const cmdNote = db().objectComments.filter((n) => n.parent === iss('邀請函模組').id && n.command === 'next').pop()
check('C /下一步：寫回一則 AI 備註（逾期 → 建議到期日；有日誌提到時附來源，沒有就附備註串）', db().objectComments.filter((n) => n.parent === iss('邀請函模組').id).length === notesBefore + 1 && !!cmdNote && cmdNote.aiNote === true && !!(cmdNote.suggest as Row)?.value && !!cmdNote.source, cmdNote)
check('C AI 備註寫回後資料還沒改（要按套用）', iss('邀請函模組').due === '2026-09-05', iss('邀請函模組').due)
const applyBtn = qa('.om-insp [data-note-kind="ai"] button').find((b) => /^套用：到期改/.test(text(b)))
applyBtn?.click()
await tick()
check('C 按「套用」才改到期日', iss('邀請函模組').due === (cmdNote?.suggest as Row)?.value, iss('邀請函模組').due)
;(q('.om-insp .ssot-insp-crumb button[aria-label="關閉檢查器"]'))?.click()
await tick()

/* D ------------------------------------------------------------------ */
await node('今天')
const groups = qa('[data-ssot-tbl="opMaster"] tr.ssot-g').map(text)
check('D 今天：分組是 過去 · 未收尾 → 現在 · 每個人（實況 WIP）→ 接下來', /^過去 · 未收尾/.test(groups[0] || '') && groups.some((g) => /^現在 · 戴宇星\s*實況 WIP/.test(g)) && groups.some((g) => /^現在 · Lily\s*實況 WIP/.test(g)), groups)
const keys = rows().map((x) => x.getAttribute('data-ssot-key'))
// 每一列屬於哪一組（往上找最近的分組標題）
const groupOf = (x: Element) => {
  let el = x.previousElementSibling
  while (el && !el.classList.contains('ssot-g')) el = el.previousElementSibling
  return text(el)
}
const lateInNow = rows().filter((x) => /^現在/.test(groupOf(x)) && /逾期/.test(text(x.querySelector('.ssot-st'))))
check('D 同一件只出現一次；逾期的歸「過去」、不會又出現在「現在」', keys.length === new Set(keys).size && !lateInNow.length && rows().filter((x) => /^過去/.test(groupOf(x))).length > 0, { keys, lateInNow: lateInNow.map((x) => text(x).slice(0, 20)) })
check('D 最後一欄是「實況（訪談＋日誌）」：訪談說正在做（綠勾）、還沒寫回顧（旗）', cols().includes('live') && /宇星說正在做/.test(text(rowOf('develop interface')?.querySelector('[data-col="live"]'))) && /還沒寫回顧/.test(text(rowOf('驗收前確認')?.querySelector('[data-col="live"]'))), cols())
const live = q('.sitv-side [data-sitv-view]')
check('D 右側「實況」（第 23 輪的面板，只有一份）：每人 WIP、信心、一致／卡點／等外部、本人已確認', qa('.sitv-side').length === 1 && /本週實況 · /.test(text(live)) && /信心 3 \/ 5/.test(text(live)) && /卡點/.test(text(live)) && /等外部/.test(text(live)) && /本人已確認/.test(text(live)), text(live).slice(0, 200))
check('D WIP 上限只是參考、寫出下一次訪談、看全部實況紀錄', /上限 3 是約定的參考，不擋任何操作/.test(text(live)) && /訪談/.test(text(q('.sitv-next'))) && !!q('.sitv-all'))
check('D 右側分段：檢查器｜實況（只有一排）', qa('.sitv-seg').length === 1 && qa('.sitv-seg button').map(text).join('|') === '檢查器|實況')
check('D 實況欄只有一欄', cols().filter((c) => c === 'live').length === 1, cols())
check('D 麵包屑：營運 › 今天', /營運\s*›\s*今天/.test(text(q('.gs-crumb'))), text(q('.gs-crumb')))

/* E ------------------------------------------------------------------ */
await view('日曆')
check('E 日曆：月格 42 天、週一開頭', qa('.om-cal [data-om-day]').length === 42 && text(q('.om-cal .om-cw')) === '週一')
const clashDay = q('[data-om-day="2026-09-28"]')
check('E 衝期日標紅旗（同一天兩個 ★）', !!clashDay?.querySelector('.om-cflag') && /同一天有 2 個關鍵節點/.test(clashDay.querySelector('.om-cflag')?.getAttribute('title') || ''))
clashDay?.click()
await tick()
const side = () => q('[data-om-day-side]')
check('E 右側當天：衝期說明＋建議＋規則來源、當天清單、在這一天新增', /同一天有 2 個關鍵節點/.test(text(side())) && /衝期規則 · 同日 2 個 ★ 節點/.test(text(side())) && /M03 內部驗收/.test(text(side())) && /在 9\/28 新增/.test(text(side())), text(side()).slice(0, 200))
const derivedChip = q('[data-om-cal-item^="ms:"][title*="條文推導"]')
check('E 條文推導的節點：日期鎖住，不能拖', !!derivedChip && derivedChip.getAttribute('draggable') !== 'true')
const sessChip = q('[data-om-cal-item^="rh:"]')
check('E 節奏的日期由規則決定：不能拖', !!sessChip && sessChip.getAttribute('draggable') !== 'true')
const m03Before = msOf('M03 內部驗收').dueOn
;(qa('button', side() || r.root).find((b) => /^套用：/.test(text(b))))?.click()
await tick()
const m03 = msOf('M03 內部驗收')
check('E 按「套用」才改：M03 改到前一個沒有 ★ 的工作天、寫進備註串（附規則）', m03Before === '2026-09-28' && m03.dueOn === '2026-09-25' && db().objectComments.some((n) => n.parent === m03.id && /套用衝期建議/.test(String(n.x)) && /衝期規則/.test(String(n.x))), m03.dueOn)
const chip = q('[data-om-cal-item][draggable="true"]')
const key = chip?.getAttribute('data-om-cal-item') || ''
const taskTitle = text(chip)
fire(chip, 'dragstart', { dataTransfer: { setData() {}, effectAllowed: '' } })
const target = q('[data-om-day="2026-09-24"]')
fire(target, 'dragover', { dataTransfer: {} })
check('E 拖到別天：hover 提示「拖到 9/24：…改 9/24（可復原）」', /拖到 9\/24：.*改 9\/24（可復原）/.test(target?.getAttribute('data-om-hint') || ''), target?.getAttribute('data-om-hint'))
fire(target, 'drop', { dataTransfer: {} })
await tick()
const all = [...db().issues.map((i) => ({ key: 'tk:' + i.id, id: i.id, due: i.due })), ...db().milestones.map((x) => ({ key: 'ms:' + x.id, id: x.id, due: x.dueOn })), ...((db() as unknown as { occasions: Row[] }).occasions || []).map((o) => ({ key: 'oc:' + String(o.id), id: String(o.id), due: String(o.onDate) }))]
const moved = all.find((x) => x.key === key) || null
check('E 放下即改日期：走 commit、寫進備註串', !!moved && moved.due === '2026-09-24' && db().objectComments.some((n) => n.parent === moved.id && /拖曳改日期/.test(String(n.x))), [key, taskTitle, moved?.due])
check('E toast 帶「復原」', /復原|undo/i.test(r.root.querySelector('#toasts')?.innerHTML || ''))

/* F ------------------------------------------------------------------ */
await view('甘特')
check('F 甘特：專案列可展開（有收合鈕）、今天線、週次表頭', qa('.om-gx').length > 0 && !!q('.om-gtoday') && qa('.om-gwk').length > 3)
const derivedMs = db().milestones.find((m) => m.derivedFrom && m.dueOn)!
const dEl = q(`[data-om-gms="${derivedMs.id}"]`)
check('F 推導的菱形：不能拖（沒有拖曳把手）、有鎖', !!dEl && !dEl.hasAttribute('data-om-drag') && !!dEl.querySelector('svg'))
fire(q(`[data-om-gms="${msOf('M03 內部驗收').id}"]`), 'mouseover')
await tick()
check('F hover 菱形：名稱與日期、驗收方式、底下工作、提示可拖曳', /M03 內部驗收 · 9\/25/.test(text(pop())) && /底下工作/.test(text(pop())) && /拖曳菱形改日期/.test(text(pop())), text(pop()))
// 第一次修正（畫面驗證：甘特點兩下開檢查器後卡死）：開 → × → 再開 → × → 設日期，每一步都要重畫
const gms = () => q(`[data-om-gms="${msOf('M03 內部驗收').id}"]`)
const gantt = () => q('.om-gantt')
const g0 = gantt()
fire(gms(), 'dblclick')
await tick()
check('F 甘特點兩下：開里程碑檢查器、甘特重畫', !!q('.om-ms') && gantt() !== g0, !!q('.om-ms'))
;(q('.om-ms .ssot-insp-crumb button[aria-label="關閉檢查器"]'))?.click()
await tick()
check('F 甘特的檢查器按 × 關得掉', !q('.om-ms') && !!gantt())
gms()?.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
await tick()
check('F 再開一次（Enter）也開得了', !!q('.om-ms'))
;(q('.om-ms .ssot-insp-crumb button[aria-label="關閉檢查器"]'))?.click()
await tick()
{
  const src = fs.readFileSync('src/components/yuanzhan/v5/operating-views.source.js', 'utf8')
  // 被點的元素在 render() 換掉 #inner 時會收到 blur；blur 處理器跑完的 wire() 會清掉還沒綁的事件（新畫面全部失效）
  check('F 會被重畫掉的甘特菱形與備註格不綁 blur／focus／mouseenter／mouseleave（改用委派的 focusin／mouseover／mouseout）', !/bind\('(blur|focus|mouseenter|mouseleave)'/.test(src) && /listen\('focusin'/.test(src) && /listen\('mouseover'/.test(src))
}
const pend = db().milestones.find((m) => !m.dueOn)!
check('F 日期待補表：列出沒有日期的里程碑與說明句', !!q(`[data-om-pend="${pend.id}"]`) && /填了日期才上日曆與甘特/.test(text(q('[data-om-pending]'))))
;(q(`[data-om-setdate="${pend.id}"]`))?.click()
await tick()
const din = q('.om-setd') as HTMLInputElement | null
if (din) {
  din.value = '2026-10-05'
  fire(din, 'change')
}
await tick()
check('F 就地設日期：寫進里程碑、甘特重畫（日期待補少一筆、甘特多一個菱形）', db().milestones.find((m) => m.id === pend.id)?.dueOn === '2026-10-05' && !q(`[data-om-pend="${pend.id}"]`) && !!q(`[data-om-gms="${pend.id}"]`))

/* G ------------------------------------------------------------------ */
await view('節奏')
check('G 節奏：節奏（會議／習慣）、行政週期、專案負載、活動佔用、圖例', ['節奏（會議／習慣）', '行政週期（只提醒，不算履行率）', '專案負載', '活動佔用'].every((s) => text(q('.om-rh')).includes(s)) && /該跑沒跑（斷層）/.test(text(q('.om-rh .om-leg'))))
const missCell = q('.om-hc.miss[data-om-rh-cell]')
const [rid, mdate] = (missCell?.getAttribute('data-om-rh-cell') || '|').split('|')
check('G 紅格 hover：哪一天、哪個節奏、沒有標記、點格子補記', /沒有標記 · 點格子補記/.test(missCell?.getAttribute('title') || ''), missCell?.getAttribute('title'))
const sessBefore = db().sessions.length
missCell?.click()
await tick()
;(q(`[data-om-rh-fill="${rid}|${mdate}"] [data-om-rh-mark="done"]`))?.click()
await tick()
check('G 點格子 → 列內補記「已跑」：多一筆紀錄', db().sessions.length === sessBefore + 1 && db().sessions.some((s) => s.rhythmId === rid && s.occurrenceDate === mdate && s.state === 'done'))
const doneCell = q(`.om-hc.done[data-om-rh-cell^="${rid}|"]`)
const [, ddate] = (doneCell?.getAttribute('data-om-rh-cell') || '|').split('|')
const kept = db().sessions.find((s) => s.rhythmId === rid && s.occurrenceDate === ddate)
doneCell?.click()
await tick()
;(q(`[data-om-rh-fill="${rid}|${ddate}"] [data-om-rh-mark="skip"]`))?.click()
await tick()
const after = db().sessions.find((s) => s.rhythmId === rid && s.occurrenceDate === ddate)
check('G 已跑改跳過：只改狀態，紀錄原文還在（從不刪紀錄）', !!kept && after?.state === 'skip' && after?.note === kept.note && db().sessions.filter((s) => s.rhythmId === rid && s.occurrenceDate === ddate).length === 1)
;(qa('[data-om-rh] .om-rh-l').find((x) => /月營運會議/.test(text(x))))?.click()
await tick()
const ri = q('[data-om-rh-insp]')
check('G 節奏檢查器：規則、參與、記錄、履行、最近幾次、編輯規則', ['規則', '參與', '記錄', '履行'].every((k) => qa('dt', ri || r.root).some((d) => text(d) === k)) && /最近幾次/.test(text(ri)) && /編輯規則/.test(text(ri)))
const before = JSON.stringify([db().rhythms, db().sessions])
;(q('[data-om-agenda] button'))?.click()
await tick(60)
check('G AI 會議議題：列出建議（附來源）、只是建議不寫入', qa('[data-om-agenda] .om-ag-t').length > 0 && /只是建議，不會寫進節奏或紀錄/.test(text(q('[data-om-agenda]'))) && JSON.stringify([db().rhythms, db().sessions]) === before, text(q('[data-om-agenda]')).slice(0, 160))

/* H ------------------------------------------------------------------ */
await view('表格')
await node('里程碑')
rowOf('M03 內部驗收')?.click()
await tick()
const mi = () => q('.om-ms')
check('H 里程碑檢查器：分段鈕「進行中｜已達成」、誰都可以按', qa('[data-om-ms-st]', mi() || r.root).map(text).join('|') === '進行中|已達成' && /誰都可以按/.test(text(mi())))
check('H 欄位：目標日、驗收方式、負責、提醒、進度（工作 x / y）', ['目標日', '驗收方式', '負責', '提醒', '進度'].every((k) => qa('dt', mi() || r.root).some((d) => text(d) === k)) && /工作 \d+ \/ \d+/.test(text(mi())))
// assert-change: Owner 2026-12-06 FIDELITY（after 有的元素要補；第 42 輪畫面驗證 O-07）：獎金參考一直在，沒設獎金時寫「沒有設獎金」、不出現任何金額
check('H 沒有設獎金的里程碑：獎金參考只寫「沒有設獎金」、沒有金額', !!q('[data-om-bonus-none]') && /沒有設獎金/.test(text(q('[data-om-bonus]'))) && !/NT\$/.test(text(q('[data-om-bonus]'))))
;(q('[data-om-ms-st="done"]'))?.click()
await tick()
check('H 按「已達成」一次就標好', msOf('M03 內部驗收').state === 'done')
;(q('[data-om-ms-st="open"]'))?.click()
await tick()
check('H 改回進行中：先要原因，沒寫不改', msOf('M03 內部驗收').state === 'done' && !!q('#omMsWhy'))
;(q('#omMsWhy') as HTMLInputElement).value = '客戶要求重驗'
;(qa('.om-ms-why button').find((b) => text(b) === '改回進行中'))?.click()
await tick()
check('H 寫了原因才改回，原因寫進備註串', msOf('M03 內部驗收').state === 'open' && db().objectComments.some((n) => n.parent === msOf('M03 內部驗收').id && /客戶要求重驗/.test(String(n.x))))
check('H ⋯ 選單有刪除（非推導）', qa('.om-ms-menu button').some((b) => text(b) === '刪除里程碑'))
rowOf('柏翰案驗收到期')?.click()
await tick()
check('H O-07-b 推導：頂端寫出來源條文、名稱與目標日鎖住、不能刪', /推導/.test(text(q('[data-om-derived]'))) && /名稱與日期跟著條文/.test(text(q('[data-om-derived]'))) && !mi()?.querySelector('input[type="date"]') && !qa('.om-ms-menu button').some((b) => text(b) === '刪除里程碑') && /推導紀錄不能刪除/.test(text(mi())))
check('H O-07-b 推導的也能標已達成、提醒仍可改', !!q('[data-om-ms-st="done"]') && !!mi()?.querySelector('select[aria-label="提醒"]'))
check('H 獎金參考：金額、參考 · 試算、不入帳說明、連到金流 › 獎金、hover 寫確認單狀態', /NT\$ 5,000/.test(text(q('[data-om-bonus]'))) && /試算/.test(text(q('[data-om-bonus]'))) && /不因按「已達成」自動入帳；以獎金確認單為準/.test(text(q('[data-om-bonus]'))) && /金流 › 獎金/.test(text(q('[data-om-bonus]'))) && /確認單/.test(q('[data-om-bonus]')?.getAttribute('title') || ''), text(q('[data-om-bonus]')))
check('全程沒有 runtime 錯誤（負責人）', r.errors.length === 0, r.errors.slice(0, 3))
r.workbench.destroy()

/* I 成員 --------------------------------------------------------------- */
const m = await mount('lily')
const mdb = () => m.workbench.snapshot()
m.workbench.navigate('operating', 2)
await tick(80)
const other = mdb().issues.find((i) => i.owner === 'yz' && i.due && i.due >= '2026-09-01' && i.due <= '2026-09-30' && i.st !== 'Done')!
const oChip = q(`[data-om-cal-item="tk:${other.id}"]`, m.root)
check('I 成員：別人負責的工作不給拖（hover 說明你不能改）', !!oChip && oChip.getAttribute('draggable') !== 'true' && /你不能改這一項的日期/.test(oChip.getAttribute('title') || ''), oChip?.getAttribute('title'))
m.workbench.navigate('operating', 0)
await tick(60)
;(qa('.om-tree .om-ti', m.root).find((b) => text(b.querySelector('span')) === '今天'))?.click()
await tick(60)
const mlive = q('[data-sitv-view]', m.root)
check('I 成員的實況面板（我的實況）：只有自己，畫面沒有負責人的實況', !!mlive && !/戴宇星 實況 WIP|本週實況/.test(text(mlive)) && !q('[data-sitv-seat="yz"]', m.root), text(mlive).slice(0, 160))
check('全程沒有 runtime 錯誤（成員）', m.errors.length === 0, m.errors.slice(0, 3))
m.workbench.destroy()

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
