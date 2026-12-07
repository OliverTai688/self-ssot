/**
 * 新版介面第 22 輪（PLN-077 · docx 第 7 章 O-13～O-16）：營運 › 人與時間——配置、出勤（負責人／本人）、成員視角。
 *
 *   npx tsx scripts/check-ops-people.mts
 *   npx tsx scripts/check-ops-people.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 伺服器端（純函式／原始碼，不碰資料庫）：
 *   S1 可見性關卡：成員只看自己的配置＋負責人那一列（§20.4），其他成員的配置與配置備註串（cap:<席位>）不給（預檢 B1）
 *   S2 AI 依日誌建議分配：清單外的專案、清單外的行丟掉；合計超過一週總數照比例縮；示範模式附來源；沒有日誌回空建議
 *   S3 原始碼：只讀本人的圓展空間日誌、送 AI 前過關卡、先佔帳再呼叫、路由包 withViewerGate＋gateJson；
 *      配置只能本人寫、出勤不能代填、配置備註只有本人與負責人能寫
 * 畫面（jsdom 真的點；負責人＋成員）：
 *   A O-13 負責人：別人的段落帶鎖沒有輸入格；自己的「目前」格合計 100% 才存；右側偏離、本月工時讀那個人的出勤；
 *      「帶到月營運會議」建議題物件（掛下一次月營運會議、不改承諾狀態、不寫比例數字）
 *   B O-13 成員：只看自己＋負責人；看不到其他成員的配置
 *   C O-14 負責人：依人分組一張表；別人的週唯讀；鎖定浮層列出沒確認的週、鎖定寫紀錄；解鎖要原因；工時設定浮層；
 *      右側更正紀錄（理由與更正前後）、鎖定紀錄；負責人不能代填（畫面擋）
 *   D O-15 本人：當週空白列填第一格才建立；Tab 下一格；主按鈕「確認 Wxx」；更正浮層（理由必填、退回填寫中）；
 *      AI 建議只填欄位、人按「存分配」才寫
 *   E O-15-c 未發布：左樹淡化、空狀態、沒有表格
 *   F O-16 成員總表：「我負責或參與」在前、別人的工作狀態帶鎖與 hover 說明
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { mockAttendanceAlloc, validateAttendanceAlloc } from '../src/lib/ai/note-commands/attendance-alloc'
import { presentStoreForViewer } from '../src/lib/services/viewer-gate'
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
type Row = Record<string, any>

/* ================================================================== */
/* 伺服器端                                                              */
/* ================================================================== */
{
  const store = (): Row => ({
    capacity: { yz: [['Product', 50, null]], lily: [['Client', 60, 70]], mia: [['Research', 100, null]] },
    objectComments: [
      { id: 'N-CAP-LILY', parent: 'cap:lily', x: 'lily 的配置備註' },
      { id: 'N-CAP-MIA', parent: 'cap:mia', x: 'mia 的配置機密備註' },
      { id: 'N-CAP-YZ', parent: 'cap:yz', x: '負責人的配置備註' },
    ],
  })
  const lily = presentStoreForViewer(store() as never, { full: false, seatKeys: ['lily'], org: { memberSeesOwnerCapacity: true }, ownerSeats: ['yz'] }) as Row
  check('S1 成員只看自己的配置＋負責人那一列，其他成員的換成空陣列', JSON.stringify(lily.capacity) === JSON.stringify({ yz: [['Product', 50, null]], lily: [['Client', 60, 70]], mia: [] }), lily.capacity)
  const ids = new Set((lily.objectComments as Row[]).map((n) => n.id))
  check('S1 配置備註串跟著本人：自己的照給，別人的（含負責人）不給', ids.has('N-CAP-LILY') && !ids.has('N-CAP-MIA') && !ids.has('N-CAP-YZ') && !JSON.stringify(lily).includes('mia 的配置機密備註'), [...ids])
  const owner = presentStoreForViewer(store() as never, { full: true, seatKeys: ['yz'] }) as Row
  check('S1 負責人照舊全部看得到（配置與備註）', JSON.stringify(owner.capacity) === JSON.stringify(store().capacity) && (owner.objectComments as Row[]).length === 3)

  const lines = [
    { day: '2026-09-14', author: 'lily', line: 2, blockId: 'b2', text: '寫柏翰驗收報告' },
    { day: '2026-09-15', author: 'lily', line: 1, blockId: 'b1', text: '整理桌面' },
  ]
  const projects = [{ id: 'P1', name: '柏翰 · Google Workspace 導入' }, { id: 'P2', name: 'AI landoffice SSOT' }]
  const v = validateAttendanceAlloc({ note: '日誌都在寫驗收', allocations: [{ project: 'P-HIDDEN', minutes: 60, line: 'L1', quote: '' }, { project: 'P1', minutes: 900, line: 'L9', quote: '' }, { project: 'P2', minutes: 600, line: 'L2', quote: '捏造' }, { project: 'P1', minutes: 900, line: 'L1', quote: '柏翰驗收' }] }, 1200, projects, lines)
  check('S2 清單外的專案、清單外的行丟掉；引句換成原文', v.suggestions.length === 2 && !v.suggestions.some((s) => s.projectId === 'P-HIDDEN') && v.suggestions.find((s) => s.projectId === 'P2')?.source.quote === '整理桌面' && v.suggestions.find((s) => s.projectId === 'P1')?.source.quote === '柏翰驗收', v)
  check('S2 合計超過這一週的總數：照比例縮到總數以內', v.suggestions.reduce((a, s) => a + s.minutes, 0) <= 1200, v.suggestions)
  const mk = mockAttendanceAlloc(1200, projects, lines)
  check('S2 示範模式：提到「柏翰」的行 → 建議分配柏翰、附來源（哪一天、第幾行）', mk.suggestions.length === 1 && mk.suggestions[0].projectId === 'P1' && mk.suggestions[0].source.kind === 'journal' && mk.suggestions[0].source.day === '2026-09-14' && /柏翰/.test(mk.note), mk)
  check('S2 沒有日誌 → 空建議（不編造）', mockAttendanceAlloc(1200, projects, []).suggestions.length === 0)

  const svc = fs.readFileSync('src/lib/services/operating-note-command.service.ts', 'utf8')
  const fn = svc.slice(svc.indexOf('export async function suggestAttendanceAlloc'))
  check('S3 AI 分配：送 AI 前確認 store 過了可見性關卡', /assertGated\(store\)/.test(fn))
  check('S3 AI 分配：只讀本人的圓展空間日誌（作者只有本人、讀回再過濾一次）', /profileIdsOf\(\[actor\.seatKey\]\)/.test(fn) && /\.filter\(\(l\) => l\.author === actor\.seatKey\)/.test(fn) && /async function companyLines[\s\S]*?visibility: "company"/.test(svc))
  check('S3 AI 分配：週只認本人的（timesheet[actor.seatKey]），別人的週 404', /\[actor\.seatKey\]\s*\n?\s*const week/.test(fn) || /\)\[actor\.seatKey\]/.test(fn))
  check('S3 AI 分配：月預算在呼叫前、先佔帳再呼叫模型；沒有日誌不呼叫', fn.indexOf('assertAiBudget(') > 0 && fn.indexOf('reserveCall(') > fn.indexOf('assertAiBudget(') && fn.indexOf('reserveCall(') < fn.indexOf('structured(') && fn.indexOf('if (!lines.length) return') < fn.indexOf('reserveCall('))
  const route = fs.readFileSync('src/app/api/company/operating/ai/attendance-alloc/route.ts', 'utf8')
  check('S3 路由：包 withViewerGate、回應走 gateJson("ai.note")', /export const POST = withViewerGate\(/.test(route) && /gateJson\("ai\.note"/.test(route) && !/NextResponse\.json\(/.test(route))
  const cmd = fs.readFileSync('src/lib/services/operating-commands.service.ts', 'utf8')
  check('S3 伺服器：配置只能本人寫（負責人也不能改別人的「目前」格，SSOT-9）', /週配置只能由本人調整/.test(cmd))
  check('S3 伺服器：出勤不能代填（負責人也不行）', /出勤紀錄只能由本人填寫/.test(cmd))
  check('S3 伺服器：配置的備註串只有本人與負責人能寫', /配置的備註只有本人與負責人能寫/.test(cmd))
}

/* ================================================================== */
/* 畫面                                                                  */
/* ================================================================== */
type Mounted = { root: HTMLElement; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): Row } }
async function mount(me: 'yz' | 'lily', prep?: (data: Row) => void) {
  return (await mountAll(
    'showcase',
    runtimePath,
    (state) => {
      const data = state.data as Row
      data.me = me
      if (prep) prep(data)
      return state
    },
    { walk: false },
  )) as unknown as Mounted
}
function helpers(r: Mounted) {
  const win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
  const q = (sel: string) => r.root.querySelector(sel) as HTMLElement | null
  const qa = (sel: string) => Array.from(r.root.querySelectorAll(sel)) as HTMLElement[]
  const fire = (el: Element | null | undefined, type: string) => el && el.dispatchEvent(new win.Event(type, { bubbles: true, cancelable: true }))
  const set = async (el: Element | null | undefined, value: string) => {
    if (!el) return
    ;(el as HTMLInputElement).value = value
    fire(el, 'change')
    await tick()
  }
  const key = (el: Element | null | undefined, k: string, extra?: Row) => el && el.dispatchEvent(new win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, composed: true, ...(extra || {}) }))
  const click = async (el: Element | null | undefined) => {
    ;(el as HTMLElement | null)?.click()
    await tick()
  }
  return { win, q, qa, fire, set, key, click, db: () => r.workbench.snapshot() }
}
const TODAY = '2026-09-12'

/* A O-13 負責人 ----------------------------------------------------- */
{
  const r = await mount('yz')
  const { q, qa, set, click, db } = helpers(r)
  r.workbench.navigate('capacity', 0)
  await tick(60)
  check('A 左樹「人與時間」：配置亮著，麵包屑是營運 › 配置', /人與時間\s*配置\s*出勤/.test(text(q('.om-tree'))) && text(q('.om-tree [data-opl-node="0"].on')) === '配置', text(q('.om-tree')).slice(-40))
  const lilySec = q('[data-opl-seat="lily"]')
  const yzSec = q('[data-opl-seat="yz"]')
  check('A 每人一段比例條＋類別表（約定｜目前｜差距｜來源）', !!lilySec?.querySelector('.opl-bar i') && !!yzSec?.querySelector('.opl-bar i') && /類別\s*約定\s*目前\s*差距\s*來源/.test(text(lilySec?.querySelector('thead'))))
  check('A 別人的段落帶鎖、沒有輸入格（只有 Lily 能調整）', !lilySec?.querySelector('input') && /只有 Lily 能調整/.test(text(lilySec)) && !!lilySec?.querySelector('.opl-lockn[title]'))
  check('A Lily 的 Client 偏離約定 −10 pt（紅）、來源是 C-014 條文', /−10 pt/.test(text(lilySec?.querySelector('.opl-d.danger'))) && /C-014/.test(text(lilySec)))
  check('A 右側預設是偏離最大那一格：Client Delivery 偏離約定 10 pt，依據 C-014', /Client Delivery 偏離約定 10 pt/.test(text(q('[data-opl-insp="cap:lily"] h4'))) && /C-014/.test(text(q('[data-opl-insp="cap:lily"]'))))
  check('A 本月工時讀 Lily 自己的出勤（OP-07：不是登入者的）', /本月工時\s*51\.3 h/.test(text(q('[data-opl-insp="cap:lily"]'))), text(q('[data-opl-insp="cap:lily"] dl')))
  // 改自己的「目前」格：合計不是 100% 不存
  const before = JSON.stringify(db().capacity.yz)
  await set(q('[data-opl-f="cap:yz:1"]'), '20')
  check('A 自己的「目前」格：合計不是 100% → 不存，畫面提示還差多少', JSON.stringify(db().capacity.yz) === before && /合計 90%/.test(text(q('[data-opl-seat="yz"] .opl-sum.warn'))))
  // 第一次修正：草稿（不到 100%）換頁再回來，清回已存的值
  r.workbench.navigate('capacity', 3)
  await tick(40)
  r.workbench.navigate('capacity', 0)
  await tick(40)
  check('A 沒存的草稿換頁回來清回已存的值（不會誤以為存了）', (q('[data-opl-f="cap:yz:1"]') as HTMLInputElement | null)?.value === '30' && !q('[data-opl-seat="yz"] .opl-sum.warn'), (q('[data-opl-f="cap:yz:1"]') as HTMLInputElement | null)?.value)
  await set(q('[data-opl-f="cap:yz:2"]'), '30')
  check('A 來源欄帶 title（窄時單行省略、容器窄時收起，原文 hover 看得到）', !!q('[data-opl-seat="lily"] td.opl-s[title*="C-014"]') && !!q('[data-opl-seat="lily"] th.opl-s'))
  await set(q('[data-opl-f="cap:yz:1"]'), '20')
  check('A 合計 100% → 存（Product 20、Research 30），提示消失', JSON.stringify(db().capacity.yz.map((x: unknown[]) => x[1])) === JSON.stringify([30, 20, 30, 10, 10]) && !q('[data-opl-seat="yz"] .opl-sum.warn'), db().capacity.yz)
  // 帶到月營運會議
  const cmBefore = (db().commitments as Row[]).find((c) => c.id === 'C-014')?.st
  await click(q('[data-opl-bring]'))
  const ag = (db().docObjects as Row[]).find((d) => d.type === 'agenda' && d.agenda?.from?.key === 'cap:lily:Client Delivery')
  check('A 「帶到月營運會議」：建一個議題物件，掛到下一次月營運會議（9/18）', !!ag && ag.agenda.meeting?.date === '2026-09-18' && ag.agenda.due === '2026-09-18' && /月營運會議/.test(ag.agenda.meeting?.title || ''), ag?.agenda)
  check('A 議題不寫比例數字（議題全公司看得到）', !!ag && !/\d+\s*%|\d+\s*pt/.test(JSON.stringify([ag.title, ag.secs])), ag?.title)
  check('A 不會自動改承諾狀態', (db().commitments as Row[]).find((c) => c.id === 'C-014')?.st === cmBefore)
  check('A 帶過之後按鈕變「已帶到 9/18」，不會重複建立', /已帶到 9\/18/.test(text(q('[data-opl-insp="cap:lily"] .opl-brought'))) && !q('[data-opl-bring]'))
  // 點別人的列：右側換成那一格
  await click(q('[data-opl-cap="lily|Marketing 方法資產"]'))
  check('A 點一列：右側換成那一格（Marketing 符合約定，沒有「帶到」）', /Marketing 方法資產 符合約定/.test(text(q('[data-opl-insp] h4'))) && !q('[data-opl-bring]'))
  check('A 全程沒有 runtime 錯誤（負責人）', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* B O-13 成員 ------------------------------------------------------- */
{
  const r = await mount('lily', (data) => {
    data.people = { ...data.people, mia: { n: 'Mia', s: 'M', cls: '' } }
    data.capacity = { ...data.capacity, mia: [['R22機密類別', 100, null]] }
  })
  const { q, qa, set, db } = helpers(r)
  r.workbench.navigate('capacity', 0)
  await tick(60)
  const seats = qa('[data-opl-seat]').map((s) => s.dataset.oplSeat)
  check('B 成員：只看自己＋負責人那一列（看不到其他成員）', JSON.stringify(seats) === JSON.stringify(['lily', 'yz']) && !/R22機密類別|Mia/.test(text(q('#inner'))), seats)
  check('B 成員左樹是「我的配置」「我的出勤」', /人與時間\s*我的配置\s*我的出勤/.test(text(q('.om-tree'))), text(q('.om-tree')).slice(-30))
  check('B 負責人的段落帶鎖、沒有輸入格', !q('[data-opl-seat="yz"] input') && /只有 戴宇星 能調整|只有 .* 能調整/.test(text(q('[data-opl-seat="yz"]'))))
  await set(q('[data-opl-f="cap:lily:0"]'), '70')
  await set(q('[data-opl-f="cap:lily:3"]'), '0')
  check('B 本人改自己的「目前」格，合計 100% 才存', JSON.stringify(db().capacity.lily.map((x: unknown[]) => x[1])) === JSON.stringify([70, 20, 10, 0]), db().capacity.lily)
  check('B 全程沒有 runtime 錯誤（成員）', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* C O-14 負責人 ----------------------------------------------------- */
{
  const r = await mount('yz', (data) => {
    // 宇星自己這週還在填（after O-14 ②）
    const yz = data.timesheet.yz as Row[]
    yz.push({ wk: '2026-W36', from: '2026-08-31', days: [360, 315, 345, 270, 210, 0, 0], est: Array(7).fill(0), st: 'confirmed', conf: '2026-09-06', alloc: {} })
    const w37 = yz.find((w) => w.from === '2026-09-07')!
    Object.assign(w37, { st: 'draft', conf: '', days: [330, 360, 375, 345, 0, 0, 0] })
  })
  const { q, qa, set, click, db } = helpers(r)
  r.workbench.navigate('capacity', 3)
  await tick(60)
  const groups = qa('.opl-tst tr.opl-g').map(text)
  check('C 一張表依人分組（宇星、Lily），分組標題有累計／約定', groups.length === 2 && /^戴宇星\s*9 月累計 [\d.]+ h/.test(groups[0]) && /^Lily\s*9 月累計 [\d.]+ h · 約定未設定/.test(groups[1]), groups)
  const lilyRows = qa('tr[data-opl-week^="lily|"]')
  check('C 別人的週唯讀：Lily 的列沒有輸入格；宇星填寫中的週有', lilyRows.length >= 3 && lilyRows.every((tr) => !tr.querySelector('input')) && !!q('tr[data-opl-week="yz|2026-09-07"] input'))
  check('C 已鎖定的週帶鎖', /已鎖定/.test(text(q('tr[data-opl-week="lily|2026-08-31"] .opl-stc'))))
  check('C 發布狀態膠囊與「負責人不能代填」說明', /尚未發布|已發布給成員/.test(text(q('.opl-pubrow'))) && /不能代填/.test(text(q('.opl-pubrow'))))
  // 點 Lily W37：右側只有本人能改、更正紀錄、鎖定紀錄
  await click(q('tr[data-opl-week="lily|2026-09-07"]'))
  const insp = () => q('[data-opl-insp^="ts:"]')
  check('C 右側：Lily · W37 · 29.3 h · 本人已確認、只有 Lily 能填寫確認更正分配', /W37 · 9\/07–9\/13/.test(text(insp()?.querySelector('.ssot-insp-crumb'))) && /29\.3 h · 本人已確認/.test(text(insp()?.querySelector('h4'))) && /只有 Lily 能填寫、確認、更正、分配/.test(text(insp())))
  check('C 右側：更正紀錄（理由＋更正前後）', /更正紀錄 1/.test(text(insp())) && /週三實際到 19:30/.test(text(insp())) && /週三 6:00 → 6:15/.test(text(insp())), text(insp()).slice(0, 300))
  check('C 右側：鎖定紀錄（8 月、7 月）', /鎖定紀錄\s*8 月.*鎖定\s*7 月/.test(text(insp())))
  check('C 右側：別人的週沒有分配輸入格、沒有「更正」', !insp()?.querySelector('input') && !qa('[data-opl-insp] button').some((b) => text(b) === '更正'))
  // 工時設定浮層
  await click(q('[data-opl-hours]'))
  check('C 工時設定是浮層（不開大視窗），每人一格', !!q('[data-opl-pop="hours"]') && qa('[data-opl-pop="hours"] input').length === 2 && !q('#formModalWrap.on, #modalWrap.on'))
  await set(q('[data-opl-f="hr:lily"]'), '130')
  check('C 工時設定：改了就存（Lily 130 h）', db().timesheet.__settings?.normal?.lily === 130)
  await set(q('[data-opl-f="hr:lily"]'), '999')
  check('C 工時設定：超過 400 不存', db().timesheet.__settings?.normal?.lily === 130)
  // 鎖定浮層
  await click(q('[data-opl-lock]'))
  const pop = text(q('[data-opl-pop="lock"]'))
  check('C 鎖定浮層：寫出還有幾週沒確認、哪幾週會一起凍結', /還有 2 週沒確認/.test(pop) && /戴宇星 W37/.test(pop) && /Lily W38/.test(pop) && !q('#modalWrap.on'), pop)
  const logBefore = (db().timesheet.__settings?.lockLog || []).length
  await click(q('[data-opl-lock-go]'))
  const cfg = db().timesheet.__settings
  check('C 仍然鎖定：9 月鎖定、鎖定紀錄多一筆、浮層收起', !!cfg.locks['2026-09'] && cfg.lockLog.length === logBefore + 1 && !q('[data-opl-pop]'))
  check('C 鎖定後主要動作變「解鎖 9 月」、自己的格子也不能填', /解鎖 9 月/.test(text(q('[data-opl-unlock]'))) && !q('tr[data-opl-week="yz|2026-09-07"] input'))
  await click(q('[data-opl-unlock]'))
  await click(Array.from(r.root.querySelectorAll('[data-opl-pop="unlock"] button')).find((b) => text(b) === '解鎖'))
  check('C 解鎖沒寫原因 → 不解鎖', !!db().timesheet.__settings.locks['2026-09'])
  ;(q('[data-opl-pop="unlock"] [data-opl-why]') as HTMLTextAreaElement).value = '9/23 漏登加班'
  await click(Array.from(r.root.querySelectorAll('[data-opl-pop="unlock"] button')).find((b) => text(b) === '解鎖'))
  const un = db().timesheet.__settings
  check('C 寫了原因 → 解鎖、紀錄留下原因', !un.locks['2026-09'] && un.lockLog[un.lockLog.length - 1].why === '9/23 漏登加班')
  // 負責人不能代填（畫面也擋）
  const lilyW38 = JSON.stringify((db().timesheet.lily as Row[]).find((w) => w.from === '2026-09-14'))
  check('C 負責人不能代填：Lily 的週沒有任何輸入格', !qa('tr[data-opl-week^="lily|"] input').length && JSON.stringify((db().timesheet.lily as Row[]).find((w) => w.from === '2026-09-14')) === lilyW38)
  // Esc 收浮層（document capture）
  await click(q('[data-opl-hours]'))
  const { win } = helpers(r)
  r.root.ownerDocument.body.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  await tick()
  check('C Esc 收起浮層（焦點在 body 也收得到）', !q('[data-opl-pop]'))
  check('C 全程沒有 runtime 錯誤（負責人出勤）', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* D O-15 本人 ------------------------------------------------------- */
{
  const r = await mount('lily', (data) => {
    data.timesheet.__settings = { published: true, publishedAt: '2026-09-12', normal: {} }
    // 當週（9/07）還沒建立：畫面是空白列
    data.timesheet.lily = (data.timesheet.lily as Row[]).filter((w) => w.from !== '2026-09-07')
    // 本人這週的圓展空間日誌（AI 只讀這一本）
    // 示範資料的本子依登入者綁定（extensions：DB.journal 是登入者的那一本）
    const day = { title: '0908', blocks: [{ id: 'r22a', t: 'p', ind: 0, text: '寫柏翰驗收報告' }, { id: 'r22b', t: 'p', ind: 0, text: '整理桌面' }] }
    data.journal = { ...(data.journal || {}), '2026-09-08': day }
  })
  const { q, qa, set, click, key, db } = helpers(r)
  r.workbench.navigate('capacity', 3)
  await tick(60)
  check('D 標題「我的出勤」、四個數字（累計、約定、待確認、已分配）', /我的出勤 · 2026 年 9 月/.test(text(q('.om-title'))) && /9 月累計.*約定.*待確認.*已分配到專案/.test(text(q('.opl-kpis'))))
  const blank = q('tr[data-opl-week="lily|2026-09-07"]')
  check('D 當週是畫面上的空白列（還沒有資料）', !!blank?.classList.contains('blank') && !(db().timesheet.lily as Row[]).some((w) => w.from === '2026-09-07'))
  await set(q('[data-opl-f="d:2026-09-07:0"]'), '6:15')
  const w37 = () => (db().timesheet.lily as Row[]).find((w) => w.from === '2026-09-07')
  check('D 填第一格才建立這一週（週一 6:15）', w37()?.days?.[0] === 375 && w37()?.st === 'draft', w37())
  // Tab 下一天：change 會重畫，焦點回到下一格
  const d1 = q('[data-opl-f="d:2026-09-07:1"]') as HTMLInputElement
  d1.focus()
  key(d1, 'Tab')
  await set(d1, '5.5')
  await tick(20)
  const active = (r.root.ownerDocument.activeElement as HTMLElement | null)?.getAttribute('data-opl-f')
  check('D Tab 下一天：存了之後焦點在週三那一格', active === 'd:2026-09-07:2' && w37()?.days?.[1] === 330, [active, w37()?.days])
  check('D 格子提示：週幾 · H:MM 或小時數 · Tab 下一天', /週二 · 填 H:MM 或小時數（6\.25）· Tab 下一天/.test(q('[data-opl-f="d:2026-09-07:1"]')?.closest('td')?.getAttribute('data-tip') || ''))
  await set(q('[data-opl-f="d:2026-09-07:2"]'), 'abc')
  check('D 格式不對不存', w37()?.days?.[2] === 0)
  // 主按鈕：確認 W37
  const primaries = qa('#inner .opl-head .btn.pri')
  check('D 一個主按鈕「確認 W37」', primaries.length === 1 && text(primaries[0]) === '確認 W37', primaries.map(text))
  // AI 依日誌建議分配：只填欄位，按「存分配」才寫
  await click(q('tr[data-opl-week="lily|2026-09-07"]'))
  await click(q('[data-opl-ai-ask]'))
  await tick(30)
  check('D AI 依本人日誌建議分配，附來源（日誌 9/08 · Lily · 第 1 行）', /柏翰/.test(text(q('[data-opl-ai]'))) && /日誌 9\/08 · Lily · 第 1 行/.test(text(q('[data-opl-ai]'))), text(q('[data-opl-ai]')))
  await click(q('[data-opl-ai-apply]'))
  const allocBefore = JSON.stringify(w37()?.alloc || {})
  check('D 套用：只填進欄位、還沒寫（人按「存分配」才寫）', JSON.stringify(w37()?.alloc || {}) === allocBefore && !!q('[data-opl-alloc-save]') && qa('[data-opl-alloc] input').some((i) => !!(i as HTMLInputElement).value))
  await click(q('[data-opl-alloc-save]'))
  const bh = Object.keys(w37()?.alloc || {})
  check('D 按「存分配」才寫進這一週', bh.length === 1 && (w37()!.alloc[bh[0]] as number) > 0 && !q('[data-opl-alloc-save]'), w37()?.alloc)
  check('D AI 區不放說明小字（說明在按鈕 title）', !q('.opl-aid') && /只填進上面的欄位/.test(q('[data-opl-ai-apply]')?.getAttribute('title') || '') || !q('[data-opl-ai-apply]'))
  await click(primaries[0])
  check('D 按「確認 W37」→ 本人已確認', w37()?.st === 'confirmed' && w37()?.conf === TODAY)
  check('D 確認的提示用「W37」（與畫面其他地方同一種寫法）', !/20\d\d-W\d/.test(qa('.toast, #toast').map(text).join(' ')) && /W37 已確認/.test(qa('.toast, #toast').map(text).join(' ')), qa('.toast, #toast').map(text))
  // 更正浮層
  await click(qa('[data-opl-row-amend]').find((b) => b.closest('tr')?.getAttribute('data-opl-week') === 'lily|2026-09-07'))
  check('D 更正是列下方的浮層，寫明更正前的時間與理由會保存', /更正 W37/.test(text(q('[data-opl-pop="amend"]'))) && /更正前的時間和理由會一起保存/.test(text(q('[data-opl-pop="amend"]'))) && !q('#formModalWrap.on'))
  await click(q('[data-opl-amend-go]'))
  check('D 沒寫理由不更正', w37()?.st === 'confirmed')
  ;(q('[data-opl-pop="amend"] [data-opl-why]') as HTMLTextAreaElement).value = '週二實際 6:00'
  await click(q('[data-opl-amend-go]'))
  check('D 寫了理由 → 退回填寫中、更正紀錄保存更正前的時間', w37()?.st === 'draft' && w37()?.amends?.length === 1 && w37()?.amends?.[0]?.days?.[1] === 330 && w37()?.amends?.[0]?.why === '週二實際 6:00')
  check('D 已鎖定的週（W36）沒有「更正」也沒有輸入格', !q('tr[data-opl-week="lily|2026-08-31"] input') && !q('tr[data-opl-week="lily|2026-08-31"] [data-opl-row-amend]'))
  check('D 表尾「補一週」', !!q('[data-opl-addweek]'))
  check('D 全程沒有 runtime 錯誤（成員出勤）', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* E O-15-c 未發布 --------------------------------------------------- */
{
  const r = await mount('lily')
  const { q } = helpers(r)
  r.workbench.navigate('capacity', 3)
  await tick(60)
  check('E 未發布：左樹「我的出勤」淡化（仍點得到）', !!q('.om-tree [data-opl-node="3"].opl-dim'))
  check('E 未發布：空狀態與說明，沒有表格', !!q('[data-opl-unpublished]') && /出勤紀錄還沒開放/.test(text(q('#inner'))) && !q('#inner table'))
  check('E 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* F O-16 成員總表 --------------------------------------------------- */
{
  const r = await mount('lily')
  const { q, qa } = helpers(r)
  r.workbench.navigate('operating', 0)
  await tick(60)
  const groups = qa('[data-ssot-tbl="opMaster"] tr.ssot-g').map(text)
  check('F 分組：「我負責或參與」在前、「別人的（只能看、加備註）」在後', groups.length === 2 && /^我負責或參與/.test(groups[0]) && /^別人的（只能看、加備註）/.test(groups[1]), groups)
  check('F 篩選列有「分組：我的優先」', /分組：我的優先/.test(text(q('.ssot-filters'))))
  const invite = qa('[data-ssot-tbl="opMaster"] tr.ssot-r').find((tr) => /邀請函模組/.test(text(tr)))
  check('F 別人的工作：狀態不給下拉、帶鎖，hover 說明誰能改', !!invite && !invite.querySelector('.ssot-stb') && /工作只有負責人、審核人、帶領人能改狀態；你可以加備註/.test(invite.querySelector('.opl-stlock')?.getAttribute('title') || ''))
  const mineRows = qa('[data-ssot-tbl="opMaster"] tr.ssot-r')
  const firstOther = mineRows.findIndex((tr) => /邀請函模組/.test(text(tr)))
  check('F 自己的工作排在別人的前面、仍有下拉', mineRows.slice(0, firstOther).some((tr) => /驗收報告送審/.test(text(tr)) && !!tr.querySelector('.ssot-stb')))
  const heads = qa('[data-ssot-tbl="opMaster"] thead th').map((th) => th.dataset.col).filter(Boolean)
  check('F 成員總表的欄照 after：項目｜類型｜負責｜狀態｜日期（類型不收，不放最新備註欄）', JSON.stringify(heads) === JSON.stringify(['title', 'kind', 'who', 'st', 'date']), heads)
  check('F 標題上方：Lily 的視角', /Lily 的視角/.test(text(q('.om-head .ssot-cap'))))
  check('F 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
