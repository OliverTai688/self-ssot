/**
 * 新版介面第 3 輪（PLN-077 · docx 第 7 章 P-01／P-07／P-18）：專案總表、任務↔專案、專案備註串。
 *
 *   npx tsx scripts/check-project-master.mts
 *   npx tsx scripts/check-project-master.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點：
 *   A. 總表：左樹第一個是「總表」，所有專案一張表，依狀態分組；欄位、快速篩選、搜尋、表頭排序
 *   B. 就地改：狀態（小視窗＋理由＋會一起發生）、下一步（Enter 存）、重要度（點格子）；批次
 *   C. 待處理：列內展開，來源（計劃、營運、日誌、會議），就地勾完成、改狀態；非任務項目在最後一行
 *   D. 任務↔專案：營運檢查器、日誌議題頁、今日議題卡設定專案；專案「任務」有來源欄、關聯面板掛上／拿掉；快速新增 @ #
 *   E. 備註：人／AI／狀態紀錄同一串，AI 採用／修改／隱藏，釘選，總表最新備註
 *   F. 成員視角：只有自己帶的專案能就地改；不參與的專案看不到備註與財務欄位；只能掛到參與的專案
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
type DBish = Record<string, Array<Row & { id: string }>> & { changelog: Array<{ op: string; ent: string; label: string }> }
type Mounted = { root: HTMLElement; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): DBish } }

const A = 'PRJ-2026-004' // 柏翰（Lily 帶領）
const L = 'PRJ-2026-007' // AI landoffice（戴宇星帶領）
const K = 'PRJ-2026-011' // 會計 SSOT（商機）

async function mount(me: 'yz' | 'lily') {
  return (await mountAll(
    'showcase',
    runtimePath,
    (state) => {
      const data = state.data as Record<string, unknown>
      data.me = me
      data.todayIssues = [
        { id: 'TDY-P07', author: 'yz', day: '2026-09-11', blockId: 'b-p07', text: '補寄導入後問卷連結', at: 1, projectId: A },
        { id: 'TDY-FREE', author: 'yz', day: '2026-09-12', blockId: 'b-free', text: '還沒掛專案的今日議題', at: 2 },
      ]
      data.docObjects = [
        { id: 'AG-P07', type: 'agenda', title: '整理柏翰成效報告', titleAuto: false, author: 'yz', day: '2026-09-12', space: 'team', secs: [{ title: '內文', blocks: [] }, { title: '結論', blocks: [] }], agenda: { due: '2026-09-20', bornDay: '2026-09-12', carried: [], doneAt: 0, watcher: '', msgs: [], files: [], fileIds: [], issueId: '', owner: 'lily', projectId: A } },
        { id: 'AG-FREE', type: 'agenda', title: '還沒掛專案的議題', titleAuto: false, author: 'yz', day: '2026-09-12', space: 'team', secs: [{ title: '內文', blocks: [] }, { title: '結論', blocks: [] }], agenda: { due: '', bornDay: '2026-09-12', carried: [], doneAt: 0, watcher: '', msgs: [], files: [], fileIds: [], issueId: '', owner: '' } },
      ]
      data.objectComments = [
        { parent: A, w: 'ai', x: '「追客戶簽回驗收單」已逾期，建議改期限到 9/15。', ts: '08:00:00', day: '2026-09-12', aiNote: true, source: { kind: 'journal', ref: 'lily', day: '2026-09-11', line: 2 } },
        { parent: L, w: 'yz', x: 'L 專案的內部判斷', ts: '08:30:00', day: '2026-09-12' },
      ]
      // 營運的兩筆承諾直接掛在柏翰（C-002 已完成、C-007 履行中）
      for (const c of data.commitments as Row[]) if (c.id === 'C-002' || c.id === 'C-007') c.projectId = A
      return state
    },
    { walk: false },
  )) as unknown as Mounted
}

const r = await mount('yz')
const win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
const db = () => r.workbench.snapshot()
const P = (id: string) => db().projects.find((p) => p.id === id) as Row | undefined
const all = (sel: string) => Array.from(r.root.querySelectorAll(sel)) as HTMLElement[]
const one = (sel: string) => r.root.querySelector(sel) as HTMLElement | null
const rows = () => all('[data-ssot-tbl="pmMt"] tr.ssot-r')
const rowOf = (title: string) => rows().find((x) => text(x.querySelector('.pm-mt-name')).includes(title))
const groupLabels = () => all('[data-ssot-tbl="pmMt"] tr.ssot-g').map((g) => text(g.querySelector('span')))
const click = async (el: Element | null | undefined, ms = 30) => {
  ;(el as HTMLElement | null)?.click()
  await tick(ms)
}
const key = async (el: Element | null | undefined, k: string) => {
  el?.dispatchEvent(new win.KeyboardEvent('keydown', { key: k, bubbles: true }))
  await tick()
}
const popPick = async (label: string) => {
  await click(all('#ssotPop .ssot-po').find((b) => text(b.querySelector('.ssot-st')) === label))
}
const toIndex = async () => {
  r.workbench.navigate('project', 0)
  await tick(40)
  await click(one('.pm-tree [data-pm-tree="index"]'), 60)
}

/* A. 總表 ------------------------------------------------------------ */
await toIndex()
check('A 左樹第一個是「總表」，接著我的專案／承諾／文件庫', /^專案\s*總表\s*\d+\s*我的專案\s*\d+\s*承諾\s*\d+\s*文件庫/.test(text(one('.pm-tree'))), text(one('.pm-tree')).slice(0, 80))
check('A 左樹下段是依狀態分組的專案（取代切換專案下拉）', /進行中.*AI landoffice SSOT.*驗收中.*柏翰.*商機.*會計 SSOT/.test(text(one('.pm-tree'))), text(one('.pm-tree')))
check('A 所有專案一張型別化表格', !!one('[data-ssot-tbl="pmMt"]') && rows().length === 4, rows().length)
check('A 依狀態分組：進行中→驗收中→商機', JSON.stringify(groupLabels()) === JSON.stringify(['進行中', '驗收中', '商機']), groupLabels())
const heads = all('[data-ssot-tbl="pmMt"] thead th').map((th) => text(th))
check('A 欄位：專案·客戶、狀態、期·階段、負責、重要度、待處理、下一步、最新備註', ['專案 · 客戶', '狀態', '期 · 階段', '負責', '重要度', '待處理', '下一步', '最新備註'].every((h) => heads.includes(h)), heads)
check('A 負責人看得到財務欄（預算）', heads.includes('預算') && /90,000/.test(text(rowOf('柏翰'))), heads)
const chips = all('.ssot-filters .ssot-fc').map(text)
check('A 篩選列：進行與洽談／我的／有逾期／沒寫下一步／已結案／全部，帶計數', /進行與洽談\s*4/.test(chips[0]) && chips.some((c) => /^我的/.test(c)) && chips.some((c) => /^有逾期/.test(c)) && chips.some((c) => /^沒寫下一步\s*\d/.test(c)) && chips.some((c) => /^已結案\s*0/.test(c)) && chips.some((c) => /^全部/.test(c)), chips)
check('A 原數字列的「待處理」合計留在標題下', /待處理 \d+ 件/.test(text(one('.pm-mt .ssot-cap'))), text(one('.pm-mt .ssot-cap')))
check('A 6 個數字列不再佔一整排（合併進篩選計數）', !one('.pm-view-index .pm-rail') && !one('.pm-view-index [aria-label="專案總覽數字"]'))
// 第 11 輪（P-02／P-05 after）：文件庫入口在左樹，標題列只留「新專案」；斷言改成兩個入口都還在、位置照 after。
// assert-change: Owner 2026-12-07（第 42 輪 P-01 照 after）：標題列右上「文件庫」次要＋「新專案」主按鈕，左樹也有文件庫
check('A 文件庫、新專案按鈕還在', all('.pm-mt .om-head .btn').map(text).join('|') === '文件庫|新專案' && !!one('.pm-tree [data-pm-tree="files"]'))
const search = one('[data-ssot-search="pmMt"]') as HTMLInputElement | null
if (search) {
  search.value = '地政'
  search.dispatchEvent(new win.Event('input', { bubbles: true }))
  await tick(40)
}
check('A 搜尋專案、客戶、下一步', rows().length === 1 && !!rowOf('AI landoffice'), rows().map(text))
const s2 = one('[data-ssot-search="pmMt"]') as HTMLInputElement | null
if (s2) {
  s2.value = ''
  s2.dispatchEvent(new win.Event('input', { bubbles: true }))
  await tick(40)
}
await click(all('[data-ssot-tbl="pmMt"] thead .ssot-sort').find((b) => text(b) === '專案 · 客戶'))
const inProgress = rows().filter((x) => /進行中/.test(text(x.querySelector('.ssot-st')))).map((x) => text(x.querySelector('.pm-mt-name b')))
check('A 表頭可排序（名稱，組內）', inProgress.join('|') === [...inProgress].sort((a, b) => a.localeCompare(b, 'zh-Hant')).join('|') && !!one('[data-ssot-tbl="pmMt"] thead th[aria-sort]'), inProgress)
await click(all('.ssot-filters .ssot-fc').find((b) => /^已結案/.test(text(b))))
check('A 「已結案」篩選：沒有已結案的專案時是空狀態', rows().length === 0 && /已結案/.test(text(one('.ssot-empty'))), text(one('.ssot-empty')))
await click(one('.ssot-filters .ssot-fc:nth-child(1)'))

/* B. 就地改 ---------------------------------------------------------- */
await click(rowOf('會計 SSOT')?.querySelector('.ssot-stb'))
// assert-change: Owner #72（第 49 輪盤點 P-a，第 42 輪做）：專案狀態浮層改用營運同一個 ssotStatusPop（數字鍵直選），理由欄與「會一起發生」照舊驗
check('B 狀態欄點了開專案狀態小視窗（理由欄）', !!one('#ssotPopWrap.on') && !!one('#ssotPopReason'))
await click(all('#ssotPop .ssot-po').find((b) => text(b.querySelector('.ssot-st')) === '進行中'))
// assert-change: Owner #72（同上）：「會一起發生」在 ssotStatusPop 裡（[data-pma-fx]），選了才列
check('B 小視窗列出「會一起發生」', /會一起發生/.test(text(one('#ssotPop [data-pma-fx]'))), text(one('#ssotPop')))
const reason = one('#ssotPopReason') as HTMLInputElement | null
if (reason) {
  reason.value = '客戶週四確認報價'
  // assert-change: Owner #72（同上）：送出＝理由欄 Enter（或再點一次同一個選項），不再有「更新」鈕
  reason.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await tick(40)
}
check('B 就地改狀態：商機 → 進行中，不換頁', P(K)?.status === '進行中' && !!one('[data-ssot-tbl="pmMt"]'), P(K)?.status)
check('B 改狀態走 commit() 並寫一筆狀態紀錄（含理由）', db().changelog[0]?.ent === '專案' && db().chatMessages.some((m) => m.type === 'status' && (m.meta as Row)?.ref === K && (m.meta as Row)?.reason === '客戶週四確認報價'), db().changelog[0])
const next = one(`[data-pm-next="${L}"]`) as HTMLInputElement | null
if (next) next.value = '週五前完成 tenant 測試'
await key(next, 'Enter')
check('B 下一步就地輸入、Enter 存', P(L)?.next === '週五前完成 tenant 測試' && db().changelog[0]?.ent === '專案', P(L)?.next)
await click(rowOf('AI landoffice')?.querySelectorAll('.pm-tier-ed button')[3])
check('B 重要度點格子直接改', Number(P(L)?.tier) === 4, P(L)?.tier)
// 批次
await click(rowOf('AI landoffice')?.querySelector('.ssot-pick'))
await click(rowOf('AI BA')?.querySelector('.ssot-pick'))
check('B 勾選多個專案 → 右側批次修改', /已選 2 個專案/.test(text(one('.om-batch'))))
const bt = one('#pmBatchTier') as HTMLSelectElement | null
if (bt) bt.value = '2'
await click(one('[data-pm-batch-apply]'))
check('B 批次改重要度（一筆 commit）', Number(P(L)?.tier) === 2 && Number(P('PRJ-2026-009')?.tier) === 2 && db().changelog[0]?.ent === '批次修改', [P(L)?.tier, P('PRJ-2026-009')?.tier])

/* C. 待處理列內展開 --------------------------------------------------- */
const todoA = rowOf('柏翰')?.querySelector('.pm-mt-todo')
check('C 待處理欄是件數，hover 一行摘要', /\d+ 件/.test(text(todoA)) && /件：/.test(todoA?.getAttribute('title') || ''), todoA?.getAttribute('title'))
await click(todoA)
const x = one(`[data-pm-x-of="${A}"]`)
const xr = () => Array.from(r.root.querySelectorAll(`[data-pm-x-of="${A}"] .pm-x-r`)) as HTMLElement[]
const srcs = xr().map((tr) => text(tr.querySelector('.pm-src')))
check('C 點了在列下展開這個專案的待處理任務小表', !!x && xr().length >= 4, xr().map(text))
check('C 來源：計劃、計劃·審核、營運、日誌、會議都在', ['計劃', '計劃 · 審核', '營運 · 承諾', '日誌 9/11', '日誌 9/12', '會議 9/8'].every((s) => srcs.includes(s)), srcs)
check('C 非任務項目（檔案待整理、會議缺結論）在最後一行', /收件匣 2 個檔案待整理/.test(text(x?.querySelector('.pm-x-foot'))) && /驗收前確認缺結論/.test(text(x?.querySelector('.pm-x-foot'))), text(x?.querySelector('.pm-x-foot')))
const planRow = xr().find((tr) => /彙整導入後 30 日成效數據/.test(text(tr)))
await click(planRow?.querySelector('.pm-mt-ck'))
check('C 就地勾完成（計劃任務）', db().issues.find((i) => i.id === 'ISS-PM-1')?.st === 'Done', db().issues.find((i) => i.id === 'ISS-PM-1')?.st)
const todayRow = xr().find((tr) => /補寄導入後問卷連結/.test(text(tr)) && /日誌/.test(text(tr)))
await click(todayRow?.querySelector('.pm-mt-ck'))
check('C 就地勾完成（日誌的今日議題）', !!db().todayIssues.find((t) => t.id === 'TDY-P07')?.doneAt)
const reviewRow = xr().find((tr) => /驗收報告送審/.test(text(tr)))
await click(reviewRow?.querySelector('.ssot-stb'))
check('C 就地改狀態：審核任務走送審／通過／退回的小視窗', !!one('#pmPopWrap.on') && /審核/.test(text(one('#pmPop'))), text(one('#pmPop')).slice(0, 60))
await click(all('#pmPop .pm-pop-o').find((b) => text(b).startsWith('已通過')))
await click(one('#pmPopSave'))
check('C 審核通過 → 任務完成、從待處理消失', db().issues.find((i) => i.id === 'ISS-PM-2')?.reviewResult === 'PASSED' && !Array.from(r.root.querySelectorAll(`[data-pm-x-of="${A}"] .pm-x-r`)).some((tr) => /驗收報告送審/.test(text(tr))))
const cmRow = xr().find((tr) => /營運 · 承諾/.test(text(tr)))
await click(cmRow?.querySelector('.ssot-stb'))
check('C 營運來的項目沿用營運的狀態浮層（#22 用字）', all('#ssotPop .ssot-po').map((b) => text(b.querySelector('.ssot-st'))).join('|') === '履行中|落後|已完成')
await click(one('#ssotPopWrap.on'))
await click(one(`[data-pm-x-of="${A}"] .pm-x-all`), 60)
check('C 「在專案裡看全部」進到專案的任務', !!one('[data-ssot-tbl="pmTk"]') && /任務/.test(text(one('#tabs .tab.on'))), text(one('#tabs .tab.on')))

/* D. 任務↔專案 ------------------------------------------------------- */
const tkRows = () => all('[data-ssot-tbl="pmTk"] tr.ssot-r')
await click(all('.ssot-filters .ssot-fc').find((b) => /^全部/.test(text(b))))
const tkSrc = tkRows().map((tr) => text(tr.querySelector('.pm-src')))
check('D 專案「任務」一張表有來源欄（計劃、營運、日誌、會議）', ['計劃', '營運 · 承諾', '日誌 9/12', '會議 9/8'].every((s) => tkSrc.includes(s)), tkSrc)
check('D 任務分頁在總覽後面，最後是備註', all('#tabs .tab').map((b) => text(b).replace(/\d+$/, '')).join('|') === '總覽|任務|計劃|檔案|會議|對話|財務|備註', all('#tabs .tab').map(text))
check('D 左樹展開目前專案的分頁（總覽、任務…備註）', /總覽.*任務.*計劃.*備註/.test(text(one('.pm-tree-sub'))))
const quick = one('[data-pm-tk-quick]') as HTMLInputElement | null
if (quick) quick.value = '寄驗收單正本 @Lily #M03'
await key(quick, 'Enter')
const made = db().issues.find((i) => i.t === '寄驗收單正本')
check('D 快速新增：Enter 建立，@ 指派、# 掛里程碑', made?.owner === 'lily' && made?.msId === 'MS-A-3' && made?.p === A, made)
// 第 10 輪：關聯面板預設只列「可能屬於這裡」的比對結果；其他還沒掛的任務在下面搜尋找（步驟調整，斷言不變）。
{
  const find = one('[data-ssot-search="pmTkFind"]') as HTMLInputElement | null
  if (find) {
    find.value = '還沒掛'
    find.dispatchEvent(new win.Event('input', { bubbles: true }))
    await tick(40)
  }
}
check('D 關聯面板：從其他模組找還沒掛的任務', all('.pm-cand').length > 0 && all('.pm-cand').some((c) => /還沒掛專案的議題/.test(text(c))), all('.pm-cand').map(text))
await click(all('.pm-cand').find((c) => /還沒掛專案的議題/.test(text(c)))?.querySelector('.btn'))
const ag = db().docObjects.find((d) => d.id === 'AG-FREE') as Row
check('D 按「掛上」寫入 projectId（議題物件），兩邊同一筆', (ag?.agenda as Row)?.projectId === A && tkRows().some((tr) => /還沒掛專案的議題/.test(text(tr))))
await click(tkRows().find((tr) => /還沒掛專案的議題/.test(text(tr))))
await click(one('.pm-tk-side [data-pm-unlink]'))
check('D 檢查器「從這個專案拿掉」：projectId 清空，留在原模組', ((db().docObjects.find((d) => d.id === 'AG-FREE') as Row)?.agenda as Row)?.projectId === '' && !!db().docObjects.find((d) => d.id === 'AG-FREE'))
await click(tkRows().find((tr) => /整理柏翰成效報告/.test(text(tr))))
await click(all('.pm-tk-side .btn').find((b) => /開原本那一筆/.test(text(b))), 60)
check('D 日誌議題頁有「專案」欄（設定屬於哪個專案）', /柏翰/.test(text(one('[data-pm-link="agenda:AG-P07"]'))), text(one('.ag-fields')))
r.workbench.navigate('project', 0)
await tick(40)
// 從營運總表設定
r.workbench.navigate('operating', 0)
await tick(60)
const omRow = (t: string) => all('[data-ssot-tbl="opMaster"] tr.ssot-r').find((tr) => text(tr.querySelector('.ssot-t1')).includes(t))
await click(one('.om-tree [data-om-node="k:session"]'))
await click(omRow('月營運會議'))
await click(one('.om-insp [data-pm-link="rhythm:RH-E2"]'))
check('D 營運檢查器的「專案」欄開選專案的浮層', /屬於哪個專案/.test(text(one('#ssotPop'))) && all('#ssotPop .ssot-po').some((b) => /AI landoffice/.test(text(b))))
await popPick('AI landoffice SSOT')
check('D 從營運總表設定節奏屬於哪個專案（commit）', db().rhythms.find((x) => x.id === 'RH-E2')?.projectId === L && db().changelog[0]?.ent === '節奏', db().changelog[0])
check('D 營運總表的專案篩選看得到它', /AI landoffice/.test(text(omRow('月營運會議'))))
// 從日誌：議題頁、今日議題卡
r.workbench.navigate('journal', 0)
await tick(60)
await click(one('[data-pm-link="today:TDY-FREE"]'))
check('D 日誌今日議題卡可以設定專案', all('#ssotPop .ssot-po').some((b) => /柏翰/.test(text(b))), text(one('#ssotPop')))
await popPick('柏翰 · Google Workspace 導入')
check('D 今日議題掛上專案（commit）', db().todayIssues.find((t) => t.id === 'TDY-FREE')?.projectId === A && db().changelog[0]?.ent === '今日議題', db().changelog[0])
r.workbench.navigate('project', 0)
await tick(40)
await click(one(`.pm-tree [data-pm-tree-proj="${L}"]`), 60)
await click(all('#tabs .tab').find((b) => /^任務/.test(text(b))), 60)
await click(all('.ssot-filters .ssot-fc').find((b) => /^全部/.test(text(b))))
check('D 掛到專案的營運節奏出現在那個專案的任務（來源：營運 · 節奏）', tkRows().some((tr) => /月營運會議/.test(text(tr)) && /營運 · 節奏/.test(text(tr))), tkRows().map(text))

/* E. 備註 ------------------------------------------------------------ */
await click(one(`.pm-tree [data-pm-tree-proj="${A}"]`), 60)
await click(all('#tabs .tab').find((b) => /^備註/.test(text(b))), 60)
const items = () => all('.pm-nt .ssot-main [data-pm-note]')
check('E 備註串：AI 備註（待確認）與狀態紀錄同一串', items().some((i) => i.dataset.pmNote === 'ai' && /待確認/.test(text(i))) && (db().chatMessages.some((m) => m.type === 'status' && (m.meta as Row)?.ref === A) ? items().some((i) => i.dataset.pmNote === 'status') : true), items().map((i) => i.dataset.pmNote))
const ntChips = all('.pm-nt .ssot-fc').map(text)
check('E 篩選：全部、人寫的、AI、狀態紀錄、釘選', ['全部', '人寫的', 'AI', '狀態紀錄', '釘選'].every((c) => ntChips.some((x) => x.startsWith(c))), ntChips)
const ta = one('#ssotNoteIn') as HTMLTextAreaElement | null
if (ta) ta.value = '驗收單簽回就轉結案，尾款跟著開發票。'
;(one('#pmNtPin') as HTMLInputElement | null)?.click()
await click(one('.pm-nt-send'))
const mine = db().objectComments.find((n) => n.parent === A && n.w === 'yz' && /驗收單簽回/.test(String(n.x)))
check('E 寫一則人的備註（沿用留言，parent＝專案），可釘選', !!mine && mine.pin === true && !mine.aiNote, mine)
check('E 釘選的排在最前、標「釘選」', /驗收單簽回/.test(text(items()[0])) && /釘選/.test(text(items()[0])))
const aiItem = items().find((i) => i.dataset.pmNote === 'ai')
await click(Array.from(aiItem?.querySelectorAll('.btn') || []).find((b) => text(b) === '修改'))
const edit = one('#pmNtEdit') as HTMLTextAreaElement | null
if (edit) edit.value = '「追客戶簽回驗收單」改期限到 9/15，並通知 Owner。'
await click(all('.pm-nt-edit .btn').find((b) => text(b) === '修改後採用'))
const verdict = db().objectComments.find((n) => n.parent === A && n.aiRef && n.verdict === 'applied')
check('E AI 備註「修改」→ 寫一則自己的備註指回它（aiRef／採用），AI 原文不動', !!verdict && /9\/15，並通知/.test(String(verdict.x)) && db().objectComments.some((n) => n.aiNote && /建議改期限/.test(String(n.x))))
check('E 採用後 AI 備註標「已採用」、顯示修改後的內容', /已採用/.test(text(items().find((i) => i.dataset.pmNote === 'ai'))) && /並通知 Owner/.test(text(items().find((i) => i.dataset.pmNote === 'ai'))))
await toIndex()
check('E 總表「最新備註」欄顯示最新一則', /驗收單簽回/.test(text(rowOf('柏翰')?.querySelector('[data-col="note"]'))), text(rowOf('柏翰')?.querySelector('[data-col="note"]')))
check('E 沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
r.workbench.destroy()

/* F. 成員視角（Lily：帶領柏翰；不參與會計 SSOT） ------------------------- */
const m = await mount('lily')
const mAll = (sel: string) => Array.from(m.root.querySelectorAll(sel)) as HTMLElement[]
const mOne = (sel: string) => m.root.querySelector(sel) as HTMLElement | null
// 第 11 輪（P-20）：成員看的是「我參與的專案」表（pmMtMine）：只列參與的、沒有重要度與財務欄。
const mRow = (t: string) => mAll('[data-ssot-tbl="pmMtMine"] tr.ssot-r, [data-ssot-tbl="pmMt"] tr.ssot-r').find((x) => text(x.querySelector('.pm-mt-name')).includes(t))
m.workbench.navigate('project', 0)
await tick(40)
;(mOne('.pm-tree [data-pm-tree="index"]') as HTMLElement | null)?.click()
await tick(60)
check('F 成員：自己帶的專案可以就地改（狀態、下一步；重要度對成員不顯示 P-20）', !!mRow('柏翰')?.querySelector('.ssot-stb') && !!mRow('柏翰')?.querySelector('.pm-mt-in') && !mAll('.pmr-mine thead th').some((th) => /重要度/.test(text(th))))
check('F 成員：別人帶的專案只顯示、不給改', !mRow('會計 SSOT')?.querySelector('.ssot-stb') && !mRow('會計 SSOT')?.querySelector('.pm-mt-in') && !mRow('會計 SSOT')?.querySelector('.pm-tier-ed'))
const mm = m.workbench.snapshot()
const memberOf = (pid: string) => mm.issues.some((i) => i.p === pid && i.owner === 'lily') || mm.projects.find((p) => p.id === pid)?.owner === 'lily'
const kNote = text(mRow('會計 SSOT')?.querySelector('[data-col="note"]'))
// assert-change: Owner #77 成員總表照 after 列出看得到的專案——不參與的那一列會出現，改驗它沒有備註欄內容、金額格是鎖（備註與財務仍看不到）
check('F 成員：不參與的專案看不到備註與財務（列出名稱與狀態，沒有備註、金額格是鎖）', !memberOf(K) && (kNote === '—' || kNote === '') && !!mRow('會計 SSOT') && !mRow('會計 SSOT')?.querySelector('[data-col="note"] .ssot-note') && !!mRow('會計 SSOT')?.querySelector('td[data-col="g20rev"] .masked') && !/\d/.test(text(mRow('會計 SSOT')?.querySelector('td[data-col="g20rev"]'))), [kNote, text(mRow('會計 SSOT'))])
const kBudget = text(mRow('會計 SSOT')?.querySelector('[data-col="budget"]'))
check('F 成員：只看得到自己參與專案的財務（P-20：總表不放財務欄，財務在專案的財務分頁標來源）', (kBudget === '' || kBudget === '—') && !mAll('.pmr-mine thead th').some((th) => /預算|獎金/.test(text(th))) && !m.root.innerHTML.includes('90,000'), { kBudget })
;(mRow('會計 SSOT')?.querySelector('.ssot-pick') as HTMLElement | null)?.click()
await tick()
const mbt = mOne('#pmBatchTier') as HTMLSelectElement | null
const kTierBefore = mm.projects.find((p) => p.id === K)?.tier
if (mbt) mbt.value = '5'
;(mOne('[data-pm-batch-apply]') as HTMLElement | null)?.click()
await tick()
check('F 成員：批次改到別人帶的專案會略過', m.workbench.snapshot().projects.find((p) => p.id === K)?.tier === kTierBefore)
// 第 11 輪（P-20）：成員左樹沒有 K 的入口（新斷言）；原本的守門斷言照舊，改從 ⌘K 進 K。
check('F 成員：不參與的專案左樹沒有入口（P-20）', !mOne(`.pm-tree [data-pm-tree-proj="${K}"]`))
{
  const mWin = m.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
  const docu = m.root.ownerDocument
  ;(docu.activeElement as HTMLElement | null)?.blur?.()
  docu.dispatchEvent(new mWin.KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }))
  await tick(40)
  const input = mOne('#cmdkInput') as HTMLInputElement | null
  if (input) { input.value = '會計 SSOT'; input.dispatchEvent(new mWin.Event('input', { bubbles: true })) }
  await tick(40)
  ;(input || docu).dispatchEvent(new mWin.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  await tick(80)
}
;(mAll('#tabs .tab').find((b) => /^備註/.test(text(b))) as HTMLElement | undefined)?.click()
await tick(60)
check('F 成員：不參與的專案，備註分頁不給讀也不給寫', !mOne('#ssotNoteIn') && /只給參與這個專案的人/.test(text(mOne('#inner'))))
;(mAll('#tabs .tab').find((b) => /^任務/.test(text(b))) as HTMLElement | undefined)?.click()
await tick(60)
check('F 成員：不參與的專案不能把任務掛進來', !mOne('.pm-cand') && /沒有整理這個專案的權限/.test(text(mOne('.pm-tk-side'))))
m.workbench.navigate('operating', 0)
await tick(60)
;(mOne('.om-tree [data-om-node="k:occasion"]') as HTMLElement | null)?.click()
await tick()
// 第 36 輪（O-10，修 OP-14）：有會議資料夾的活動「連結專案」唯讀帶鎖（資料夾在原專案），選專案浮層改驗沒有資料夾的活動
const mOcc = mAll('[data-ssot-tbl="opMaster"] tr.ssot-r').find((tr) => (m.workbench.snapshot().occasions.find((o) => text(tr.querySelector('.ssot-t1')).includes(String(o.title)) && ((o.actorIds as string[]) || []).includes('lily') && !o.folderId)))
mOcc?.click()
await tick()
;(mOne('.om-insp [data-pm-link]') as HTMLElement | null)?.click()
await tick()
const opts = mAll('#ssotPop .ssot-po').map((b) => text(b.querySelector('.ssot-st')))
check('F 成員：選專案的浮層只列自己參與（可以整理）的專案', opts.length > 1 && !opts.includes('會計 SSOT') && opts.includes('柏翰 · Google Workspace 導入'), opts)
check('F 沒有 runtime 錯誤', m.errors.length === 0, m.errors.slice(0, 3))
m.workbench.destroy()

console.log(`\ncheck-project-master: ${pass} PASS, ${fail} FAIL`)
process.exit(fail ? 1 : 0)
