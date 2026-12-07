/**
 * 新版介面第 2 輪（PLN-077 · docx 第 7 章 O-01／O-02）：營運總表＋項目檢查器。
 *
 *   npx tsx scripts/check-ops-master.mts
 *   npx tsx scripts/check-ops-master.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點：
 *   A. 總表一張表放五種類型（任務、里程碑、節奏、活動、承諾），左樹第一個是「總表」
 *   B. 左樹的今天／我的／待收尾／日期待補與類型是存好的篩選；篩選列有狀態、類型、專案、負責、日期
 *   C. 狀態浮層的選項依類型不同（#22），就地改狀態走 commit()，變更寫進備註串
 *   D. 逾期的任務改成審核中之後仍看得出逾期；條文推導的里程碑能標狀態、不能改日期
 *   E. 勾選多列 → 批次改狀態、日期、同一則備註；每一項各一筆變更紀錄，一次 commit
 *   F. 檢查器：欄位就地改、AI 建議要按「套用」才改資料、開完整工作
 *   G. 成員視角：只有能改的列有狀態下拉；批次改到別人的任務會略過
 *   H. 舊連結：流量指標／預測（容量 1、2）與工作台流程健康轉到總表；時間線轉日曆
 */
import path from 'node:path'
import { pathToFileURL } from 'node:url'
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
type DBish = {
  issues: Array<Row & { id: string; st: string; due?: string; owner?: string }>
  milestones: Array<Row & { id: string; state: string; dueOn: string; derivedFrom?: string }>
  sessions: Array<Row & { rhythmId: string; occurrenceDate: string; state: string }>
  occasions: Array<Row & { id: string; recap?: string }>
  commitments: Array<Row & { id: string; logs: Row[] }>
  objectComments: Array<Row>
  changelog: Array<{ op: string; ent: string; label: string }>
}
type Mounted = {
  root: HTMLElement
  errors: string[]
  workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): DBish }
}

async function mount(me: 'yz' | 'lily') {
  const r = (await mountAll(
    'showcase',
    runtimePath,
    (state) => {
      const data = state.data as Record<string, unknown>
      data.me = me
      // 第 2 輪驗證 B1／B2／B3 用的資料：寫了回顧的活動、有質性紀錄的節奏紀錄、有獎金的里程碑。
      ;(data.occasions as Row[]).push({ id: 'OC-T1', title: '週會回顧測試', cat: '客戶會議', onDate: '2026-09-10', endOn: '2026-09-10', actorIds: ['yz'], recap: '客戶同意 9/30 前交付', star: false, prep: [] })
      ;(data.sessions as Row[]).push({ id: 'SE-T1', rhythmId: 'RH-E6', occurrenceDate: '2026-10-15', state: 'skip', movedTo: '', note: '質性紀錄原文', audio: 'x.m4a', author: 'yz' })
      const ms = (data.milestones as Row[]).find((x) => x.id === 'MS-E3')
      if (ms) ms.bonus = 30000
      // 第 21 輪（O-07 獎金參考）：沒參與的專案的里程碑也帶獎金，驗證成員看不到
      const other = (data.milestones as Row[]).find((x) => x.title === '介面 refactor')
      if (other) other.bonus = 45000
      data.objectComments = [
        {
          parent: 'LAND-012',
          w: 'ai',
          x: '客戶說週三前簽回；沒簽回就建議到期改 9/23。',
          ts: '09:00:00',
          day: '2026-09-11',
          aiNote: true,
          source: { kind: 'journal', ref: 'yz', day: '2026-09-11', line: 1 },
          suggest: { field: 'due', value: '2026-09-23', label: '到期改 9/23' },
        },
      ]
      return state
    },
    { walk: false },
  )) as unknown as Mounted
  return r
}

const r = await mount('yz')
const win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
const db = () => r.workbench.snapshot()
const rows = (root = r.root) => Array.from(root.querySelectorAll('[data-ssot-tbl="opMaster"] tr.ssot-r')) as HTMLElement[]
const rowOf = (title: string, root = r.root) => rows(root).find((x) => text(x.querySelector('.ssot-t1')).includes(title))
const kindOf = (x: Element) => text(x.querySelector('.ssot-ic'))
const stOf = (x: Element | undefined) => text(x?.querySelector('.ssot-st'))
const popOpts = () => Array.from(r.root.querySelectorAll('#ssotPop .ssot-po')).map((b) => text(b.querySelector('.ssot-st')))
const popPick = async (label: string) => {
  ;(Array.from(r.root.querySelectorAll('#ssotPop .ssot-po')).find((b) => text(b.querySelector('.ssot-st')) === label) as HTMLElement | undefined)?.click()
  await tick()
  // 有原因欄：第一下先選起來，Enter 才套用。
  const reason = r.root.querySelector('#ssotPopReason')
  if (reason && r.root.querySelector('#ssotPopWrap.on')) {
    reason.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await tick()
  }
}
const node = async (label: string, root = r.root) => {
  ;(Array.from(root.querySelectorAll('.om-tree .om-ti')).find((b) => text(b.querySelector('span')) === label) as HTMLElement | undefined)?.click()
  await tick()
}
const drop = (nm: string) => Array.from(r.root.querySelectorAll('.ssot-fd')).find((b) => text(b).startsWith(nm)) as HTMLElement | undefined
const filterBy = async (nm: string, label: string) => {
  drop(nm)?.click()
  await tick()
  ;(Array.from(r.root.querySelectorAll('#ssotPop .ssot-po')).find((b) => text(b.querySelector('.ssot-st')) === label) as HTMLElement | undefined)?.click()
  await tick()
}
const openStatus = async (title: string) => {
  ;(rowOf(title)?.querySelector('.ssot-stb') as HTMLElement | null)?.click()
  await tick()
}
const closePop = async () => {
  const w = r.root.querySelector('#ssotPopWrap.on') as HTMLElement | null
  w?.click()
  await tick()
}

r.workbench.navigate('operating', 0)
await tick(80)

/* A. 一張表、五種類型 ------------------------------------------------- */
const tabs = Array.from(r.root.querySelectorAll('#tabs .tab')).map((t) => text(t))
// assert-change: 第 21 輪 O-03～O-06 照 after 圖：右上視圖切換是「表格｜日曆｜甘特｜節奏」，原「熱力」改名「節奏」排最後；
// 「今天」留在分頁 1 給舊連結（進來就轉成總表的今天看法）。分頁順序換了，斷言跟著新設計，不是放寬。
check('營運第一個分頁是「總表」，今天（舊連結）／日曆／甘特／節奏（原熱力）是看法', JSON.stringify(tabs.slice(0, 5)) === JSON.stringify(['總表', '今天', '日曆', '甘特', '節奏']), tabs)
check('「清單」併進總表（分頁列沒有清單）', !tabs.includes('清單'), tabs)
check('總表是型別化表格', !!r.root.querySelector('[data-ssot-tbl="opMaster"]'))
const kinds = new Set(rows().map(kindOf))
check('同一張表有任務、里程碑、節奏、活動、承諾', ['任務', '里程碑', '節奏', '活動', '承諾'].every((k) => kinds.has(k)), [...kinds])
const tree = text(r.root.querySelector('.om-tree'))
check('左樹第一個是總表，接著今天／我的／待收尾／日期待補', /^營運\s*總表\s*\d+\s*今天\s*\d+\s*我的\s*\d+\s*待收尾\s*!?\d+\s*日期待補\s*\d+/.test(tree), tree.slice(0, 120))
check('左樹有類型節點與「人與時間」（配置、出勤）', /類型\s*任務\s*\d+\s*里程碑\s*\d+\s*節奏\s*\d+\s*活動\s*\d+\s*承諾\s*\d+/.test(tree) && /人與時間\s*配置\s*出勤/.test(tree), tree)
check('承諾列（#18）：每週的承諾在日期欄寫節奏', text(rowOf('每週現場 cowork')?.querySelector('.ssot-date')) === '每週')
check('推導的列有鎖與條文編號', !!rowOf('柏翰案驗收到期')?.querySelector('.ssot-lock'))
check('「新增」還在（新增…三軌選擇器）', Array.from(r.root.querySelectorAll('#inner .btn')).some((b) => text(b).includes('新增')))

/* B. 存好的篩選與篩選列 --------------------------------------------- */
await node('日期待補')
check('左樹「日期待補」：只剩沒有日期的列', rows().length > 0 && rows().every((x) => text(x.querySelector('.ssot-d-date')) === '—'), rows().map((x) => text(x).slice(0, 30)))
await node('承諾')
// assert-change: 第 36 輪畫面驗證要求示範站補一筆「掛在 Lily 沒參與專案」的承諾（成員只看名稱與狀態），承諾從 5 筆變 6 筆；
// 改成跟示範資料的承諾筆數比（同樣要求「只剩承諾、一筆不少」），不是放寬。
check('左樹類型「承諾」：只剩承諾、類型篩選變藍', rows().length === (r.workbench.snapshot() as unknown as { commitments: unknown[] }).commitments.length && rows().length >= 5 && rows().every((x) => kindOf(x) === '承諾') && /類型：承諾/.test(text(drop('類型'))), rows().length)
await node('待收尾')
const wrapLabels = rows().map(stOf)
check('左樹「待收尾」：逾期、沒跑、待回顧、落後', wrapLabels.length > 0 && wrapLabels.every((l) => /逾期|沒跑|待回顧|落後/.test(l)), wrapLabels)
await node('我的')
check('左樹「我的」：負責欄都是自己', rows().length > 0 && rows().every((x) => /戴宇星|兩人/.test(text(x.querySelector('.ssot-who')))), rows().map((x) => text(x.querySelector('.ssot-who'))))
await node('總表')
check('篩選列：狀態、類型、專案、負責、日期', ['狀態', '類型', '專案', '負責', '日期'].every((nm) => !!drop(nm)), Array.from(r.root.querySelectorAll('.ssot-fd')).map(text))
check('總表預設：狀態未完成、日期本月起', /狀態：未完成/.test(text(drop('狀態'))) && /日期：本月起/.test(text(drop('日期'))))
await filterBy('負責', 'Lily')
check('負責篩選：只剩 Lily 的列', rows().length > 0 && rows().every((x) => /Lily|兩人/.test(text(x.querySelector('.ssot-who')))))
await filterBy('負責', '全部')
await filterBy('專案', '會計 SSOT')
check('專案篩選：只剩這個專案的列', rows().length > 0 && rows().every((x) => text(x).includes('會計 SSOT')), rows().map((x) => text(x).slice(0, 40)))
await node('總表')
await filterBy('類型', '節奏')
check('類型＝節奏時出現「歸屬」篩選（原左軌道的公司／個人）', !!drop('歸屬'))
await node('總表')

/* C. 狀態選項依類型（#22），就地改走 commit ---------------------------- */
await openStatus('月營運會議')
check('節奏：待跑／已跑／跳過／改期', JSON.stringify(popOpts()) === JSON.stringify(['待跑', '已跑', '跳過', '改期']), popOpts())
await popPick('已跑')
const sess = db().sessions.find((s) => s.rhythmId === 'RH-E2' && s.occurrenceDate === '2026-09-18')
check('節奏標「已跑」：落一筆 session、狀態欄變已跑（剛改的列留在「未完成」裡）', sess?.state === 'done' && stOf(rowOf('月營運會議')) === '已跑', stOf(rowOf('月營運會議')))
check('節奏改狀態走 commit()', db().changelog[0]?.ent === '節奏紀錄', db().changelog[0])
await openStatus('驗收前確認')
check('過去的活動：待回顧／已完成（已經到了不能選未到）', JSON.stringify(popOpts()) === JSON.stringify(['待回顧', '已完成']), popOpts())
await popPick('已完成')
check('活動列可以改狀態：標已完成 → 有回顧、狀態欄已完成', !!db().occasions.find((o) => o.id === 'OC-E9' || String(o.title) === '驗收前確認')?.recap && stOf(rowOf('驗收前確認')) === '已完成')
await openStatus('會計 SSOT 會面')
check('未到的活動：未到／已完成（還沒到不能待回顧）', JSON.stringify(popOpts()) === JSON.stringify(['未到', '已完成']), popOpts())
await closePop()

/* B1：已經寫了回顧的活動，改狀態不能清掉回顧 */
await node('活動')
if (rowOf('週會回顧測試')?.querySelector('.ssot-stb')) {
  await openStatus('週會回顧測試')
  await popPick('待回顧')
}
check('B1 已有回顧的活動：沒有會清掉回顧的狀態選項，回顧原文還在', !rowOf('週會回顧測試')?.querySelector('.ssot-stb') && db().occasions.find((o) => o.id === 'OC-T1')?.recap === '客戶同意 9/30 前交付', db().occasions.find((o) => o.id === 'OC-T1')?.recap)

/* B2：有質性紀錄的節奏紀錄，改狀態不能刪紀錄（單筆與批次） */
await node('節奏')
await openStatus('勞健保繳費')
const sessOpts = popOpts()
if (sessOpts.includes('待跑')) await popPick('待跑')
else await closePop()
const keptSess = () => db().sessions.find((s) => s.rhythmId === 'RH-E6' && s.occurrenceDate === '2026-10-15')
check('B2 已有紀錄的這一次：沒有「待跑」、紀錄與質性紀錄都還在', !sessOpts.includes('待跑') && keptSess()?.note === '質性紀錄原文' && keptSess()?.audio === 'x.m4a', { sessOpts, kept: keptSess() })
;(rowOf('勞健保繳費')?.querySelector('.ssot-pick') as HTMLElement | null)?.click()
await tick()
const bst = r.root.querySelector('#omBatchSt') as HTMLSelectElement | null
const batchHasPlanned = !!bst && Array.from(bst.options).some((o) => o.value === 'planned')
if (bst) bst.value = 'planned'
;(r.root.querySelector('.om-batch [data-om-batch-apply]') as HTMLElement | null)?.click()
await tick()
check('B2 批次也不能把節奏改回待跑（不刪紀錄）', !batchHasPlanned && keptSess()?.note === '質性紀錄原文', { batchHasPlanned, kept: keptSess() })
;(r.root.querySelector('.om-batch .ssot-insp-crumb button') as HTMLElement | null)?.click()
await tick()
await node('總表')
await openStatus('每週現場 cowork')
check('承諾：履行中／落後／已完成', JSON.stringify(popOpts()) === JSON.stringify(['履行中', '落後', '已完成']), popOpts())
const logsBefore = db().commitments.find((c) => c.id === 'C-011')!.logs.length
await popPick('履行中')
const c011 = db().commitments.find((c) => c.id === 'C-011')!
check('承諾標「履行中」：補一筆已履行的紀錄（同「補 log」），狀態照規則重算', c011.logs.length === logsBefore + 1 && c011.logs[0].ok === true && /落後|履行中/.test(stOf(rowOf('每週現場 cowork'))), c011.logs[0])
await openStatus('邀請函模組')
check('任務：待辦／進行中／審核中／完成', JSON.stringify(popOpts()) === JSON.stringify(['待辦', '進行中', '審核中', '完成']), popOpts())
await popPick('審核中')

/* D. 逾期仍看得出來；推導的里程碑只能標狀態 ----------------------------- */
check('逾期任務改成審核中：仍寫「逾期 N 天 · 審核中」、紅字', /^逾期 \d+ 天 · 審核中$/.test(stOf(rowOf('邀請函模組'))) && !!rowOf('邀請函模組')?.querySelector('.ssot-st.danger'), stOf(rowOf('邀請函模組')))
const change = db().objectComments.find((n) => n.parent === 'BA-031' && n.kind === 'change' && String(n.x).startsWith('狀態「進行中」→「審核中」'))
check('狀態變更自動寫進這一項的備註串（誰、從什麼改成什麼）', !!change && change.w === 'yz', change)
await openStatus('柏翰案驗收到期')
check('條文推導的里程碑：照樣有狀態下拉（進行中／已達成）', JSON.stringify(popOpts()) === JSON.stringify(['進行中', '已達成']), popOpts())
await popPick('已達成')
check('推導的里程碑標「已達成」', db().milestones.find((m) => m.id === 'MS-E3')?.state === 'done')
rowOf('柏翰案驗收到期')?.click()
await tick()
const insp = () => r.root.querySelector('.ssot-insp')
check('負責人看得到里程碑獎金（參考）', /30,000/.test(text(insp())), text(insp()).slice(0, 200))
check('推導的里程碑：檢查器寫明只能標狀態、日期不能改', /只能標狀態/.test(text(insp())) && !insp()?.querySelector('input[type="date"]'), text(insp()).slice(0, 200))
await openStatus('柏翰案驗收到期')
await popPick('進行中')
check('已達成改回進行中要寫原因（沒寫就不改）', db().milestones.find((m) => m.id === 'MS-E3')?.state === 'done')

/* E. 批次修改 -------------------------------------------------------- */
;(insp()?.querySelector('.ssot-insp-crumb button[aria-label="關閉檢查器"]') as HTMLElement | null)?.click()
await tick()
const pick = async (title: string) => {
  ;(rowOf(title)?.querySelector('.ssot-pick') as HTMLElement | null)?.click()
  await tick()
}
await pick('develop interface')
await pick('10 月發表計劃')
await pick('nuva 網站文字')
const batch = () => r.root.querySelector('.om-batch')
check('勾選三列：右側變成批次修改「已選 3 項」', /已選 3 項/.test(text(batch())), text(batch()).slice(0, 80))
const setVal = (id: string, v: string) => {
  const el = r.root.querySelector('#' + id) as HTMLInputElement | HTMLSelectElement | null
  if (el) el.value = v
}
setVal('omBatchSt', 'Doing')
setVal('omBatchShift', '2')
setVal('omBatchNote', '等客戶回覆，整批延後')
const logLen = db().changelog.length
;(batch()?.querySelector('[data-om-batch-apply]') as HTMLElement | null)?.click()
await tick()
const iss = (id: string) => db().issues.find((i) => i.id === id)!
check('批次改狀態：三項都變進行中', ['LAND-012', 'OCE-004', 'NUV-003'].every((id) => iss(id).st === 'Doing'), ['LAND-012', 'OCE-004', 'NUV-003'].map((id) => iss(id).st))
check('批次往後移 2 天：有日期的往後移、沒日期的不動', iss('LAND-012').due === '2026-09-20' && iss('OCE-004').due === '2026-09-22' && !iss('NUV-003').due, [iss('LAND-012').due, iss('OCE-004').due])
check('批次：一次 commit', db().changelog.length === logLen + 1 && db().changelog[0]?.ent === '批次修改', db().changelog[0])
const notesFor = (id: string) => db().objectComments.filter((n) => n.parent === id)
check('每一項各有變更紀錄與同一則備註', ['LAND-012', 'OCE-004', 'NUV-003'].every((id) => notesFor(id).some((n) => n.kind === 'change') && notesFor(id).some((n) => n.x === '等客戶回覆，整批延後')))
check('套用後清掉選取', !batch())
check('最新備註欄不顯示變更紀錄（顯示人寫的那則）', /等客戶回覆/.test(text(rowOf('develop interface')?.querySelector('.ssot-note'))), text(rowOf('develop interface')?.querySelector('.ssot-d-note')))
await pick('develop interface')
await pick('會計 SSOT 會面')
check('類型不同時不能一次改狀態（負責、日期、備註仍可）', /類型不同時不能一次改狀態/.test(text(batch())) && !!batch()?.querySelector('#omBatchWho'))
;(batch()?.querySelector('.ssot-insp-crumb button') as HTMLElement | null)?.click()
await tick()

/* F. 檢查器：就地改、AI 建議、開完整工作 -------------------------------- */
rowOf('develop interface')?.click()
await tick()
check('檢查器：任務的負責、到期、大小、卡點', ['狀態', '負責', '到期', '大小', '卡點'].every((k) => Array.from(insp()?.querySelectorAll('dt') || []).some((d) => text(d) === k)))
const dateIn = insp()?.querySelector('input[type="date"]') as HTMLInputElement | null
if (dateIn) {
  dateIn.value = '2026-09-25'
  dateIn.dispatchEvent(new win.Event('change', { bubbles: true }))
}
await tick()
check('就地改到期：走 commit、寫變更紀錄', iss('LAND-012').due === '2026-09-25' && notesFor('LAND-012').some((n) => String(n.x).includes('→ 9/25')))
const changeLines = insp()?.querySelectorAll('[data-note-kind="change"]') || []
check('變更紀錄在備註串顯示成一行', changeLines.length >= 2)
const apply = Array.from(insp()?.querySelectorAll('[data-note-kind="ai"] button') || []).find((b) => text(b).startsWith('套用')) as HTMLElement | undefined
check('AI 建議卡：附來源、按鈕寫要套用什麼', !!apply && text(apply) === '套用：到期改 9/23' && /日誌 9\/11/.test(text(insp()?.querySelector('[data-note-kind="ai"] .ssot-src'))))
check('AI 建議還沒套用：資料不動', iss('LAND-012').due === '2026-09-25')
apply?.click()
await tick()
check('按「套用」才改資料：到期改成 9/23、留下採用紀錄', iss('LAND-012').due === '2026-09-23' && notesFor('LAND-012').some((n) => n.verdict === 'applied'))
const full = Array.from(insp()?.querySelectorAll('button') || []).find((b) => text(b).startsWith('開完整工作')) as HTMLElement | undefined
full?.click()
await tick()
check('「開完整工作」開原本的工作抽屜', !!r.root.querySelector('#drawer.on'))

/* H. 舊連結 ---------------------------------------------------------- */
const where = () => [text(r.root.querySelector('#wbName')), text(r.root.querySelector('#tabs .tab.on'))].join('/')
r.workbench.navigate('capacity', 1)
await tick(60)
check('舊連結：流量指標 → 營運總表', where() === '營運/總表' && !!r.root.querySelector('[data-ssot-tbl="opMaster"]'), where())
r.workbench.navigate('capacity', 2)
await tick(60)
check('舊連結：預測 → 營運總表', where() === '營運/總表', where())
r.workbench.navigate('desk', 1)
await tick(60)
check('舊連結：工作台流程健康 → 營運總表', where() === '營運/總表', where())
r.workbench.navigate('timeline', 0)
await tick(60)
// assert-change: 第 21 輪 O-04 日曆改成總表的看法（.om-cal 月格），舊的 .cal 版面不在了；仍要求轉到營運 › 日曆且畫出月格。
check('舊連結：時間線 → 營運日曆', where() === '營運/日曆' && !!r.root.querySelector('#inner .om-cal [data-om-day]'), where())
r.workbench.navigate('desk', 0)
await tick(60)
// assert-change: 第 21 輪 O-03「今天」是總表的看法（左樹存好的篩選），不是獨立分頁：舊連結轉到總表、左樹亮「今天」、表格依時序分組。
check('舊連結：工作台時序 → 營運今天（總表的今天看法）', where() === '營運/總表' && text(r.root.querySelector('.om-tree .om-ti.on:not(.om-crumb)')).startsWith('今天') && /過去 · 未收尾/.test(text(r.root.querySelector('[data-ssot-tbl="opMaster"]'))), [where(), text(r.root.querySelector('.om-tree .om-ti.on'))])
r.workbench.navigate('operating', 0)
await tick(40)
await node('配置')
check('左樹「配置」：到容量配置（人與時間）', /營運/.test(where()) && /配置/.test(text(r.root.querySelector('#tabs .tab.on'))), where())
check('全程沒有 runtime 錯誤（負責人）', r.errors.length === 0, r.errors.slice(0, 3))
r.workbench.destroy()

/* G. 成員視角 -------------------------------------------------------- */
const m = await mount('lily')
const mdb = () => m.workbench.snapshot()
m.workbench.navigate('operating', 0)
await tick(80)
const has = (title: string) => !!rowOf(title, m.root)?.querySelector('.ssot-stb')
check('成員：別人負責的任務沒有狀態下拉', !!rowOf('邀請函模組', m.root) && !has('邀請函模組'))
check('成員：自己帶的專案裡的任務有下拉', has('驗收報告送審'))
check('成員：里程碑誰都能按（有下拉）', has('柏翰案驗收到期'))
check('成員：別人的承諾沒有下拉、自己的有', !has('每週現場 cowork') && has('上線後 90 日'))
;(rowOf('邀請函模組', m.root)?.querySelector('.ssot-pick') as HTMLElement | null)?.click()
await tick()
const mb = m.root.querySelector('.om-batch')
const mst = mb?.querySelector('#omBatchSt') as HTMLSelectElement | null
if (mst) mst.value = 'Done'
;(mb?.querySelector('[data-om-batch-apply]') as HTMLElement | null)?.click()
await tick()
check('成員批次改別人的任務：略過、資料不動', mdb().issues.find((i) => i.id === 'BA-031')?.st === 'Doing' && /略過/.test(text(m.root.querySelector('#toasts'))), text(m.root.querySelector('#toasts')).slice(-80))
rowOf('邀請函模組', m.root)?.click()
await tick()
const minsp = m.root.querySelector('.ssot-insp')
check('成員：別人的任務在檢查器裡沒有就地改的輸入框', !!minsp && !minsp.querySelector('input[type="date"], select'))
check('成員：備註照樣可以寫', !!minsp?.querySelector('#ssotNoteIn'))
rowOf('柏翰案驗收到期', m.root)?.click()
await tick()
const msInsp = m.root.querySelector('.ssot-insp')
// assert-change: 預檢第 21 輪 B3（Owner #9、RES-048 Q3）：獎金參考「成員只在自己參與的專案看得到」。柏翰是 Lily 帶的專案，
// 所以看得到（標「參考 · 試算」、不入帳）；沒參與的專案（AI landoffice）一律看不到 —— 斷言改成兩邊都驗。
check('B3 成員：參與的專案看得到獎金參考（試算、不入帳）', !!msInsp && /柏翰案驗收到期/.test(text(msInsp)) && /30,000/.test(text(msInsp)) && /試算/.test(text(msInsp)) && /不因按「已達成」自動入帳/.test(text(msInsp)), text(msInsp).slice(0, 200))
await (async () => {
  const mrow = (t: string) => rows(m.root).find((x) => text(x.querySelector('.ssot-t1')).includes(t))
  ;(Array.from(m.root.querySelectorAll('.om-tree .om-ti')).find((b) => text(b.querySelector('span')) === '日期待補') as HTMLElement | undefined)?.click()
  await tick()
  mrow('介面 refactor')?.click()
  await tick()
})()
const otherInsp = m.root.querySelector('.ssot-insp')
// assert-change: Owner #79：沒權限的人看到同一句「里程碑獎金只有本人與負責人看得到」（不再整格拿掉，但沒有金額、分不出有沒有獎金）
check('B3 成員：沒參與的專案的里程碑看不到獎金', !!otherInsp && /介面 refactor/.test(text(otherInsp)) && !/45,000/.test(text(otherInsp)) && !otherInsp.querySelector('[data-om-bonus]:not([data-om-bonus-hidden])') && /里程碑獎金只有本人與負責人看得到/.test(text(otherInsp.querySelector('[data-om-bonus-hidden]'))), text(otherInsp).slice(0, 200))
check('全程沒有 runtime 錯誤（成員）', m.errors.length === 0, m.errors.slice(0, 3))
m.workbench.destroy()

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
