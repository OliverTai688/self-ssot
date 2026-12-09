/**
 * 專案參與者與權限（Owner 2026-12-05 決定，原型遷移清單 PROJ-03）。
 *
 *   npx tsx scripts/check-project-members.mts
 *
 * 1. 規則（純函式）：負責人全部、帶領人全部、明確設定照設定、沒設定但有工作＝可以整理、其他看不到；機密只給負責人與帶領人。
 * 2. 讀取過濾：負責人明確加進來的專案，成員拿得到那個專案的交易與合約。
 * 3. 畫面：負責人在專案頁有「成員」，存檔寫進 projects.members；成員看不到這個入口；明確設成檢視的人不能整理專案硬碟。
 *
 * 伺服器寫入（只有負責人能改參與者、檢視者不能寫階段）由 ops:roundtrip 驗；雲端資料夾路由用同一條 projectAccessLevel。
 */
import { canEditProjectFiles, canSeeAsset, canSeeConfidential, canSeeProjectFinance, canViewProject, normalizeMemberAccess, projectAccessLevel } from '../src/lib/services/project-member-access'
import { scopeOperatingStore } from '../src/lib/services/operating-store-scope'
import { mountAll } from './operating-runtime-harness'

let pass = 0
let fail = 0
function check(label: string, ok: boolean, detail?: unknown) {
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === undefined ? '' : '   → ' + JSON.stringify(detail)}`)
}
const tick = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms))
const text = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()

/* 1. 規則 */
{
  check('只留 view／edit，丟掉怪值與不認得的席位', JSON.stringify(normalizeMemberAccess({ lily: 'edit', x: 'admin', 'A B': 'view', ken: 'view' }, ['yz', 'lily'])) === '{"lily":"edit"}')
  check('不是物件就是空的', JSON.stringify(normalizeMemberAccess(['lily'])) === '{}')
  const lv = (o: Partial<Parameters<typeof projectAccessLevel>[0]>) => projectAccessLevel({ isOwner: false, lead: false, hasTask: false, explicit: null, ...o })
  check('負責人＝owner', lv({ isOwner: true }) === 'owner')
  check('帶領人＝lead', lv({ lead: true, explicit: 'view' }) === 'lead')
  check('沒設定但有工作＝edit（沿用推導）', lv({ hasTask: true }) === 'edit')
  check('負責人設成檢視，就算有工作也只能看', lv({ hasTask: true, explicit: 'view' }) === 'view')
  check('沒參與＝none', lv({}) === 'none')
  check('檢視看得到、不能整理', canViewProject('view') && !canEditProjectFiles('view'))
  check('沒參與看不到', !canViewProject('none'))
  check('機密只給負責人與帶領人', canSeeConfidential('owner') && canSeeConfidential('lead') && !canSeeConfidential('edit') && !canSeeConfidential('view'))
}

/* 2. 讀取過濾 */
{
  // 26h（Owner #84）：「檢視」成員只看進度、任務、文件——交易、合約、預算比照不參與；「編輯」照給
  const store = {
    projects: [
      { id: 'P1', owner: 'yz', members: { lily: 'view' }, budget: 100, rate: 5, cap: 10 },
      { id: 'P2', owner: 'yz', members: {}, budget: 200 },
      { id: 'P3', owner: 'yz', members: { lily: 'edit' }, budget: 300 },
    ],
    issues: [],
    txns: [{ id: 'T1', p: 'P1' }, { id: 'T2', p: 'P2' }, { id: 'T3', p: 'P3' }],
    contracts: [{ id: 'C1', p: 'P1' }, { id: 'C2', p: 'P2' }, { id: 'C3', p: 'P3' }],
  }
  const scoped = scopeOperatingStore(store, { full: false, seatKeys: ['lily'] }) as typeof store
  const pj = (id: string) => scoped.projects.find((p) => p.id === id) as Record<string, unknown>
  // assert-change: Owner #84（2026-12-08）推翻舊規則——「檢視」成員不再拿得到交易、合約與預算（只看進度、任務、文件）；舊的三條改成相反方向，另加「編輯」對照組（參與者照常拿得到）
  check('#84 明確加入（檢視）的專案：成員拿不到交易；編輯拿得到', scoped.txns.map((t) => t.id).join() === 'T3', scoped.txns.map((t) => t.id).join())
  check('#84 明確加入（檢視）的專案：合約也拿不到；編輯拿得到', scoped.contracts.map((c) => c.id).join() === 'C3', scoped.contracts.map((c) => c.id).join())
  check('#84 檢視與沒加入的專案預算、獎金比例、上限都拿掉；編輯的預算照給', !('budget' in pj('P2')) && !('budget' in pj('P1')) && !('rate' in pj('P1')) && !('cap' in pj('P1')) && pj('P3').budget === 300)
  check('#84 檢視的專案本身照給（清單、成員設定）', !!pj('P1') && JSON.stringify(pj('P1').members) === JSON.stringify({ lily: 'view' }))
  check('#84 canSeeProjectFinance：負責人、帶領人、編輯；檢視與沒參與不行', canSeeProjectFinance('owner') && canSeeProjectFinance('lead') && canSeeProjectFinance('edit') && !canSeeProjectFinance('view') && !canSeeProjectFinance('none'))
  // 26k SEC4-PEER：本人＝真正的上傳者（isOwnAuthor）；負責人開的 peer（isAuthor 但不是本人）不放寬金額層
  const receipt = (level: Parameters<typeof canSeeAsset>[0]['level'], isAuthor = false) => canSeeAsset({ full: false, projectBound: true, level, confidential: false, isAuthor, isOwnAuthor: isAuthor, receipt: true })
  const doc = (level: Parameters<typeof canSeeAsset>[0]['level']) => canSeeAsset({ full: false, projectBound: true, level, confidential: false, isAuthor: false })
  check('#84 歸進專案的收據照片：檢視看不到、編輯看得到、上傳者本人照給；專案一般文件檢視照看', !receipt('view') && receipt('edit') && receipt('lead') && receipt('view', true) && doc('view') && !doc('none'))
  check('26k SEC4-PEER 歸進專案的收據與財務夾：peer 放寬的「本人」（不是真正的上傳者）檢視成員仍看不到',
    !canSeeAsset({ full: false, projectBound: true, level: 'view', confidential: false, isAuthor: true, isOwnAuthor: false, receipt: true }) &&
    !canSeeAsset({ full: false, projectBound: true, level: 'view', confidential: false, isAuthor: true, isOwnAuthor: false, financeFolder: true }) &&
    canSeeAsset({ full: false, projectBound: true, level: 'view', confidential: false, isAuthor: true, isOwnAuthor: true, financeFolder: true }) &&
    canSeeAsset({ full: false, projectBound: true, level: 'none', confidential: false, isAuthor: true, isOwnAuthor: false }))
}

/* 3. 畫面 */
type Mounted = { root: HTMLElement; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): Record<string, unknown> } }
{
  // 預設打開的是第一個專案：把負責人自己帶的排到最前面，表單裡才會列出 Lily（帶領人本人不列）
  const r = (await mountAll('showcase', undefined, (state) => {
    const data = state.data as { projects: Array<{ owner: string }> }
    data.projects.sort((x, y) => Number(y.owner === 'yz') - Number(x.owner === 'yz'))
  }, { walk: false })) as unknown as Mounted
  const snap = () => r.workbench.snapshot() as { projects: Array<{ id: string; owner: string; members?: Record<string, string> }> }
  const target = snap().projects.find((p) => p.owner === 'yz') || snap().projects[0]
  r.workbench.navigate('project', 0)
  await tick(120)
  const btn = Array.from(r.root.querySelectorAll('.pm-ph-act button')).find((b) => text(b) === '成員') as HTMLElement | undefined
  check('負責人在專案頁有「成員」', !!btn, text(r.root.querySelector('.pm-ph')).slice(0, 120))
  check('打開的是負責人帶的專案', new RegExp(target.id).test(r.root.innerHTML), target.id)
  btn?.click()
  await tick(120)
  // 第 11 輪（P-03）：「成員」不開視窗，打開總覽檢查器的「成員與權限」段；Lily 那一列的等級浮層選「檢視」。
  const lilyRow = r.root.querySelector('[data-pmr-lv="lily"], [data-pmr-add]') as HTMLElement | null
  check('成員表單列出 Lily', !!lilyRow)
  lilyRow?.click()
  await tick(80)
  ;(r.root.querySelector('[data-pmr-pop="lily"] [data-pmr-level="view"]') as HTMLElement | null)?.click()
  await tick(150)
  const after = snap().projects.find((p) => p.id === target.id)
  check('存檔後寫進 projects.members', after?.members?.lily === 'view', after?.members)
  check('專案標題列顯示成員', /成員 Lily（檢視）/.test(text(r.root.querySelector('.pm-ph'))), text(r.root.querySelector('.pm-ph-meta')))
  check('3 · 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* 4. 成員視角：沒有「成員」入口；負責人設成檢視不能調整階段，設成編輯可以 */
function polyfill() {
  const g = globalThis as unknown as Record<string, unknown>
  const win = g.window as Record<string, unknown>
  for (const key of ['NodeFilter', 'InputEvent', 'Range']) if (win[key] && !g[key]) g[key] = win[key]
  g.innerHeight = 900
  g.innerWidth = 1400
  ;((win.Element as { prototype: Record<string, unknown> }).prototype).scrollIntoView = function () {}
}
const all = (root: HTMLElement, sel: string) => Array.from(root.querySelectorAll(sel)) as HTMLElement[]
const toasts = (root: HTMLElement) => all(root.ownerDocument.body as unknown as HTMLElement, '.toast').map((el) => text(el)).join(' | ')
/** 第 37 輪 G-20：權限的拒絕卡（貼著剛按的按鈕，不是 toast）。 */
const refusals = (root: HTMLElement) => all(root, '[data-g20-refuse]').map((el) => text(el)).join(' | ')
async function memberOnSecond(level: 'view' | 'edit') {
  const r = (await mountAll('showcase', undefined, (state) => {
    polyfill()
    const data = state.data as Record<string, unknown> & { projects: Array<Record<string, unknown>>; issues: Array<Record<string, unknown>> }
    data.me = 'lily'
    data.projects.forEach((p, i) => { p.owner = 'yz'; if (i === 1) p.members = { lily: level } })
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
async function openTab(root: HTMLElement, name: string) {
  const t = all(root, '#tabs .tab, .pm-tabs button, [role="tab"]').find((b) => text(b).startsWith(name))
  t?.click()
  await tick(10)
}
for (const level of ['view', 'edit'] as const) {
  const r = await memberOnSecond(level)
  check(`4 · 成員（${level}）看不到「成員」入口`, !all(r.root, '.pm-ph-act button').some((b) => text(b) === '成員'))
  await openTab(r.root, '計劃')
  const stageChip = r.root.querySelector('.pm-pl-stage-h .pm-stc') as HTMLElement | null
  check(`4 · 夾具有階段可以點（${level}）`, !!stageChip)
  stageChip?.click()
  await tick(10)
  // assert-change: after G-20 錯誤與權限不走 toast（第 37 輪）——權限的拒絕改成貼著按鈕的拒絕卡 [data-g20-refuse]；改驗新位置，並驗 toast 裡沒有它
  const refused = /只有參與這個專案的人/.test(refusals(r.root))
  if (level === 'view') check('4 · 設成檢視：不能調整階段', refused && !/只有參與這個專案的人/.test(toasts(r.root)) && !r.root.querySelector('.pm-pop-o'), refusals(r.root) || toasts(r.root))
  else check('4 · 設成編輯：可以調整階段', !refused && !/只有參與這個專案的人/.test(toasts(r.root)) && !!r.root.querySelector('.pm-pop-o'), refusals(r.root) || toasts(r.root))
  check(`4 · 全程沒有 runtime 錯誤（${level}）`, r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
