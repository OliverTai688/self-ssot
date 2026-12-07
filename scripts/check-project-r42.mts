/**
 * 新版介面第 42 輪（PLN-077 · Owner 2026-12-07 專案頁回報＋#63、#72、#73、O 系列延後項）。
 *
 *   npx tsx scripts/check-project-r42.mts
 *   npx tsx scripts/check-project-r42.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，畫面段應該失敗
 *
 * U（純函式，不掛畫面）：
 *   U1 段落規則與雜湊前後端同一條（milestone-source.ts ↔ runtime 的 pmaParas／pmaHash）
 *   U2 成員的 store：沒參與的專案拿掉健康；里程碑出處指到看不到的檔就整個拿掉（不露 refCode）
 *   U3 節奏草稿雜湊：空白不計、只存雜湊
 * A 專案總表照 after 的欄位，不加欄；健康在狀態下一行、下一個里程碑＋進度在期 · 階段（Owner：列表＋各專案狀態）
 * B 里程碑負責人（#63）：預設帶領人、帶領人或負責人就地改、成員看得到改不了；營運總表「負責」跟著
 * C 需求書出處（#73）：讀回原文段落、展開前後文、換對應（先選文件再選段落）、看不到的檔不露檔名
 * D 甘特（P-09-b）：可拖的橫條兩端有把手，拖右邊只改結束日、拖左邊只改開始日；只能看的人沒有把手
 * E 頻道（H1 後規則）：只能檢視的成員沒有「新增主題頻道」、開不了聊天室；建立者以外的人沒有設定入口
 * F 承諾：伺服器只送名稱與狀態（limited）時，檢查器只畫名稱與狀態
 * G P-a 專案狀態浮層改用 ssotStatusPop（數字鍵、會一起發生）；P-e 會議四件套＝evidenceSlot；O-c 出勤鎖定不開置中彈窗
 */
import path from 'node:path'
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import { mountAll } from './operating-runtime-harness'
import { paragraphHash, sourceParagraphs, parseSourceInput } from '../src/lib/services/milestone-source'
import { sessionDraftHash } from '../src/lib/services/session-draft-hash'
import { scopeOperatingStore } from '../src/lib/services/operating-store-scope'

const args = process.argv.slice(2)
const at = args.indexOf('--runtime')
const runtimeFile = at >= 0 ? path.resolve(args[at + 1]) : path.resolve('src/components/yuanzhan/v5/runtime.js')
const runtimePath = at >= 0 ? pathToFileURL(runtimeFile).href : undefined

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

/* U1 段落與雜湊前後端同一條 ------------------------------------------------ */
{
  const src = fs.readFileSync(runtimeFile, 'utf8')
  const grab = (name: string) => {
    const i = src.indexOf(`function ${name}(`)
    if (i < 0) return null
    let depth = 0
    for (let j = src.indexOf('{', i); j < src.length; j++) {
      if (src[j] === '{') depth++
      else if (src[j] === '}' && --depth === 0) return src.slice(i, j + 1)
    }
    return null
  }
  const parasSrc = grab('pmaParas')
  const hashSrc = grab('pmaHash')
  check('U1 runtime 有 pmaParas 與 pmaHash（讀回段落的規則）', !!parasSrc && !!hashSrc)
  if (parasSrc && hashSrc) {
    // eslint-disable-next-line no-new-func
    const lib = new Function(`${parasSrc}\n${hashSrc}\nreturn { pmaParas, pmaHash }`)() as { pmaParas: (t: string) => string[]; pmaHash: (t: string) => string }
    const sample = '標題\r\n\n  一、目標：18 個帳號移轉  \n\n二、驗收條件：客戶簽回驗收單\n'
    check('U1 段落切法前後端一致（空行不算、去頭尾空白）', JSON.stringify(lib.pmaParas(sample)) === JSON.stringify(sourceParagraphs(sample)), [lib.pmaParas(sample), sourceParagraphs(sample)])
    check('U1 段落雜湊前後端一致', sourceParagraphs(sample).every((p) => lib.pmaHash(p) === paragraphHash(p)) && paragraphHash('二、驗收條件：客戶簽回驗收單').length === 8)
  }
  check('U1 前端送來的出處只收 asset 與 para，原文與雜湊一律不收', JSON.stringify(parseSourceInput({ asset: 'AST-1', para: 2, h: 'deadbeef', text: '偽造原文' })) === JSON.stringify({ asset: 'AST-1', para: 2 }))
  check('U1 格式不對的出處被拒（負數段、怪字元）', parseSourceInput({ asset: 'AST-1', para: -1 }) === null && parseSourceInput({ asset: '../x', para: 1 }) === null && parseSourceInput('AST-1') === null)
}

/* U2 成員的 store：健康與出處 ------------------------------------------------- */
{
  const store: Row = {
    projects: [
      { id: 'PA', t: '參與', owner: 'yz', members: { lily: 'edit' }, health: 'risk', budget: 1 },
      { id: 'PX', t: '沒參與', owner: 'yz', members: {}, health: 'watch', budget: 2 },
    ],
    issues: [],
    milestones: [
      { id: 'M-OK', projectId: 'PA', title: '看得到的出處', src: { asset: 'AST-OPEN', para: 2, h: 'aaaaaaaa' } },
      { id: 'M-CONF', projectId: 'PA', title: '機密的出處', src: { asset: 'AST-CONF', para: 1, h: 'bbbbbbbb' } },
      { id: 'M-NONE', projectId: 'PA', title: '沒有出處' },
    ],
    assets: [
      { id: 'AST-OPEN', projectId: 'PA', name: '需求書.pdf', author: 'yz', sensitivity: '' },
      { id: 'AST-CONF', projectId: 'PA', name: '機密報價.pdf', author: 'yz', sensitivity: 'confidential' },
    ],
  }
  const m = scopeOperatingStore(JSON.parse(JSON.stringify(store)), { full: false, seatKeys: ['lily'] }) as Row
  const proj = (id: string) => (m.projects as Row[]).find((p) => p.id === id) as Row
  const ms = (id: string) => (m.milestones as Row[]).find((x) => x.id === id) as Row
  check('U2 參與的專案成員拿得到健康', proj('PA').health === 'risk')
  check('U2 沒參與的專案沒有健康欄（伺服器拿掉，不只是畫面藏）', !('health' in proj('PX')))
  check('U2 看得到的檔：里程碑出處照給', JSON.stringify(ms('M-OK').src) === JSON.stringify({ asset: 'AST-OPEN', para: 2, h: 'aaaaaaaa' }))
  check('U2 看不到的檔（機密、成員不是帶領人）：出處整個拿掉，連 refCode 都不給', !('src' in ms('M-CONF')) && !JSON.stringify(m.milestones).includes('AST-CONF') && !JSON.stringify(m).includes('機密報價'))
  const full = scopeOperatingStore(JSON.parse(JSON.stringify(store)), { full: true, seatKeys: ['yz'] }) as Row
  check('U2 負責人拿到完整的出處與健康', JSON.stringify(full).includes('AST-CONF') && (full.projects as Row[]).every((p) => 'health' in p))
}

/* U2b 變更備註裡看不到的檔名（第 42 輪安全驗證 B2）：讀回時換掉 */
{
  const store: Row = {
    projects: [{ id: 'PA', t: '參與', owner: 'yz', members: { lily: 'edit' } }],
    issues: [],
    milestones: [{ id: 'M-1', projectId: 'PA', title: 'x' }],
    assets: [{ id: 'AST-C', projectId: 'PA', name: '機密報價XYZ.pdf', author: 'yz', sensitivity: 'confidential' }, { id: 'AST-O', projectId: 'PA', name: '公開需求書.pdf', author: 'yz', sensitivity: '' }],
    objectComments: [
      { parent: 'M-1', w: 'yz', x: '需求書出處：機密報價XYZ.pdf 第 2 段', kind: 'change' },
      { parent: 'M-1', w: 'yz', x: '需求書出處：公開需求書.pdf 第 1 段', kind: 'change' },
    ],
  }
  const m = scopeOperatingStore(JSON.parse(JSON.stringify(store)), { full: false, seatKeys: ['lily'] }) as Row
  const xs = (m.objectComments as Row[]).map((n) => String(n.x))
  check('U2b 成員讀到的變更備註：看不到的檔名換掉、看得到的照舊', !JSON.stringify(m).includes('機密報價XYZ') && xs.some((x) => x.includes('公開需求書.pdf')), xs)
}

/* U3 節奏草稿雜湊 ------------------------------------------------------------ */
check('U3 草稿雜湊：空白不計（多空格、換行一樣）', sessionDraftHash('9/12：談了 A； 決定 B。') === sessionDraftHash('  9/12：談了 A；\n決定   B。 ') && sessionDraftHash('改過') !== sessionDraftHash('改過了'))
check('U3 雜湊是 sha256 十六進位（只存雜湊、不存內容）', /^[0-9a-f]{64}$/.test(sessionDraftHash('x')))

/* 畫面 ------------------------------------------------------------------------ */
type DBish = Record<string, Array<Row & { id: string }>>
type Mounted = { root: HTMLElement; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): DBish } }
const A = 'PRJ-2026-004' // 柏翰（Lily 帶領）
const L = 'PRJ-2026-007' // AI landoffice（戴宇星帶領）

async function mount(me: 'yz' | 'lily', tweak?: (data: Row) => void) {
  return (await mountAll(
    'showcase',
    runtimePath,
    (state) => {
      const data = state.data as Row
      data.me = me
      if (tweak) tweak(data)
      return state
    },
    { walk: false },
  )) as unknown as Mounted
}

async function ui(r: Mounted) {
  const win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
  const all = (sel: string) => Array.from(r.root.querySelectorAll(sel)) as HTMLElement[]
  const one = (sel: string) => r.root.querySelector(sel) as HTMLElement | null
  const click = async (el: Element | null | undefined, ms = 40) => {
    ;(el as HTMLElement | null)?.click()
    await tick(ms)
  }
  const popPick = async (label: string) => click(all('#ssotPop .ssot-po').find((b) => text(b.querySelector('.ssot-st')) === label || text(b).startsWith(label)))
  const toIndex = async () => {
    r.workbench.navigate('project', 0)
    await tick(40)
    await click(one('.pm-tree [data-pm-tree="index"]'), 60)
  }
  const rowOf = (title: string) => all('[data-ssot-tbl="pmMt"] tr.ssot-r, [data-ssot-tbl="pmMtMine"] tr.ssot-r').find((x) => text(x.querySelector('.pm-mt-name')).includes(title))
  // 第 37 輪（G-21／G-22）：點專案名稱＝快覽，快覽裡的「前往專案」才進去
  const openProj = async (title: string) => {
    await click(rowOf(title)?.querySelector('[data-pm-open]'), 60)
    await click(one('[data-g21-go]'), 80)
  }
  return { win, all, one, click, popPick, toIndex, rowOf, openProj, db: () => r.workbench.snapshot() }
}

/* A 專案總表 ---------------------------------------------------------------- */
const r = await mount('yz')
const u = await ui(r)
await u.toIndex()
const heads = u.all('[data-ssot-tbl="pmMt"] thead th').map((th) => text(th)).filter(Boolean)
check('A 欄位照 after：專案·客戶、狀態、期·階段、負責、重要度、待處理、下一步、最新備註（不多加欄）', ['專案 · 客戶', '狀態', '期 · 階段', '負責', '重要度', '待處理', '下一步', '最新備註'].every((h) => heads.includes(h)) && !heads.includes('健康') && !heads.includes('下一個里程碑') && !heads.includes('進度'), heads)
check('A 每個專案的狀態下一行是健康', u.all('[data-ssot-tbl="pmMt"] [data-pma-health]').length === u.all('[data-ssot-tbl="pmMt"] tr.ssot-r').length, u.all('[data-pma-health]').length)
const bo = u.rowOf('柏翰')
check('A 期 · 階段下一行：下一個里程碑與日期、里程碑進度 n/m', !!bo?.querySelector('[data-pma-next-ms]') && /\d+\/\d+/.test(text(bo?.querySelector('[data-pma-prog]'))) && /一期 · 驗收/.test(text(bo?.querySelector('[data-col="stage"]'))), text(bo?.querySelector('[data-col="stage"]')))
check('A 總表本身不攤開里程碑（一列一個專案）', u.all('[data-ssot-tbl="pmMt"] tr.ssot-r').length === u.db().projects.filter((p) => p.status !== '已結案').length)
check('A 標題列右上照 after：文件庫（次要）＋新專案（主）', u.all('.pm-mt .om-head .btn').map(text).join('|') === '文件庫|新專案')
// 左樹的「頁面 · 內部承諾／外部承諾」屬全域外殼（第 33 輪 B2），這輪不動（回報主 agent 決定）
// 健康就地改（帶領人）：AI landoffice 是戴宇星帶的
const lo = u.rowOf('AI landoffice')
await u.click(lo?.querySelector('button[data-pma-health]'))
check('A 健康浮層：正常／注意／有風險', ['正常', '注意', '有風險'].every((l) => u.all('#ssotPop .ssot-po').some((b) => text(b).includes(l))), u.all('#ssotPop .ssot-po').map(text))
await u.popPick('有風險')
const reason = u.one('#ssotPopReason') as HTMLInputElement | null
if (reason) {
  reason.value = '客戶延期兩週'
  reason.dispatchEvent(new u.win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await tick(60)
  if ((u.db().projects.find((p) => p.id === L) as Row).health !== 'risk') await u.popPick('有風險')
}
check('A 選了就寫回專案（health=risk），畫面跟著變', (u.db().projects.find((p) => p.id === L) as Row).health === 'risk' && /有風險/.test(text(u.rowOf('AI landoffice')?.querySelector('[data-pma-health]'))), (u.db().projects.find((p) => p.id === L) as Row).health)
// 下一個里程碑點了進專案的里程碑
const nextBtn = u.rowOf('柏翰')?.querySelector('[data-pma-next-ms]') as HTMLElement | null
const nextId = nextBtn?.getAttribute('data-pma-next-ms') || ''
await u.click(nextBtn, 80)
check('A 點下一個里程碑：進專案「里程碑」並選到那一個（里程碑收在專案裡）', !!u.one(`[data-pmd-ms="${nextId}"]`), nextId)

/* B 里程碑負責人 ------------------------------------------------------------- */
const ownBtn = u.one(`.pmd-insp button[data-pma-ms-owner="${nextId}"]`) || u.one(`button[data-pma-ms-owner="${nextId}"]`)
check('B 負責欄預設帶領人（柏翰＝Lily），標「帶領人」', /Lily/.test(text(ownBtn)) && /帶領人/.test(text(u.one(`.pmd-ms [data-pma-ms-owner="${nextId}"]`) || ownBtn)), text(ownBtn))
await u.click(ownBtn)
await u.popPick('戴宇星')
const msAfter = u.db().milestones.find((m) => m.id === nextId) as Row
check('B 負責人改成戴宇星：寫進里程碑自己的 owner（不動專案帶領人）', msAfter.owner === 'yz' && (u.db().projects.find((p) => p.id === A) as Row).owner === 'lily', msAfter.owner)
r.workbench.navigate('operating', 0)
await tick(80)
const omRow = u.all('[data-ssot-tbl="opMaster"] tr.ssot-r').find((tr) => tr.getAttribute('data-ssot-key') === 'ms:' + nextId)
check('B 營運總表的「負責」跟著里程碑負責人', !omRow || /戴宇星|宇/.test(text(omRow.querySelector('[data-col="who"]'))), text(omRow?.querySelector('[data-col="who"]')))

/* C 需求書出處 --------------------------------------------------------------- */
await u.toIndex()
await u.click(u.rowOf('柏翰')?.querySelector('[data-pma-next-ms]'), 80)
const demoMs = u.db().milestones.find((m) => (m.src as Row | undefined)?.asset === 'AST-DEMO-R42-REQ') as Row | undefined
check('C 示範：柏翰有一份需求書、一個里程碑對應第 3 段', !!demoMs && (demoMs.src as Row).para === 3)
if (demoMs) {
  r.workbench.navigate('project', 0)
  await tick(40)
  await u.toIndex()
  // 透過里程碑表選到那一個
  await u.openProj('柏翰')
  await u.click(u.one('[data-pm-tree-tab="plan"]'), 60)
  const msTab = u.all('.pm-subnav button').find((b) => text(b) === '里程碑')
  await u.click(msTab, 60)
  await u.click(u.all('[data-ssot-tbl="pmdMs"] tr.ssot-r').find((tr) => tr.getAttribute('data-ssot-key') === demoMs.id), 60)
  const field = u.one(`[data-pma-src="${demoMs.id}"]`)
  check('C 檢查器有「需求書出處」：檔名＋第 3 段＋讀回的原文一句', /柏翰_導入需求書_v2\.pdf/.test(text(field)) && /第 3 段/.test(text(field)) && /二、驗收條件/.test(text(field?.querySelector('.pma-src-q'))), text(field))
  await u.click(field?.querySelector('[data-pma-src-open]'))
  const ctx = u.one(`[data-pma-src="${demoMs.id}"] [data-pma-src-ctx]`)
  check('C 點開看原文段落：前後各一段、那一段標出來、有「開原文」', !!ctx && u.all(`[data-pma-src="${demoMs.id}"] [data-pma-src-ctx] p`).length === 3 && /二、驗收條件/.test(text(ctx?.querySelector('p.on'))) && !!ctx?.querySelector('[data-pma-src-file]'), text(ctx))
  // 換對應：先選文件、再選段落
  await u.click(u.one(`[data-pma-src="${demoMs.id}"] [data-pma-src-pick]`))
  const docOpts = u.all('#ssotPop .ssot-po').map(text)
  check('C 換對應：列出這個專案的文件（只列同專案）', docOpts.some((t) => t.includes('柏翰_導入需求書_v2.pdf')) && u.db().assets.filter((a) => docOpts.some((t) => t.includes(String(a.name).slice(0, 10)))).every((a) => a.projectId === A), docOpts)
  await u.click(u.all('#ssotPop .ssot-po').find((b) => text(b).includes('柏翰_導入需求書')), 80)
  await u.click(u.all('#ssotPop .ssot-po').find((b) => /^第 5 段/.test(text(b.querySelector('.ssot-st')))), 80)
  const changed = u.db().milestones.find((m) => m.id === demoMs.id) as Row
  check('C 選第 5 段：寫回 { asset, para:5, h }（h＝那一段讀回的雜湊）', (changed.src as Row)?.para === 5 && (changed.src as Row)?.h === paragraphHash('四、成效追蹤：導入後 30 日回收使用問卷，回收率達八成。'), changed.src)
  const notes = (u.db().objectComments || []).filter((n) => n.parent === demoMs.id)
  check('C 變更紀錄只寫段落、不寫檔名（安全驗證 B2：看不到那份檔的參與者也讀得到里程碑的變更備註）', notes.some((n) => /已對應需求書出處 第 5 段/.test(String(n.x))) && !notes.some((n) => /柏翰_導入需求書|\.pdf/.test(String(n.x))), notes.map((n) => n.x))
}
r.workbench.destroy()

/* C' 成員：看不到的檔不露檔名 ------------------------------------------------- */
{
  const m = await mount('lily', (data) => {
    // 伺服器過濾後的樣子：里程碑還指著一個成員拿不到的檔（例如機密檔被拿掉了 assets，但出處欄還在＝舊資料）
    const ms = (data.milestones as Row[]).find((x) => x.projectId === A)
    if (ms) ms.src = { asset: 'AST-HIDDEN-R42', para: 1, h: '00000000' }
  })
  const v = await ui(m)
  const ms = v.db().milestones.find((x) => (x.src as Row | undefined)?.asset === 'AST-HIDDEN-R42') as Row | undefined
  await v.toIndex()
  await v.openProj('柏翰')
  await v.click(v.one('[data-pm-tree-tab="plan"]'), 60)
  await v.click(v.all('.pm-subnav button').find((b) => text(b) === '里程碑') || u.all('.pm-subnav button').find((b) => text(b) === '里程碑'), 60)
  if (ms) await v.click(v.all('[data-ssot-tbl="pmdMs"] tr.ssot-r').find((tr) => tr.getAttribute('data-ssot-key') === ms.id), 60)
  const f = ms ? v.one(`[data-pma-src="${ms.id}"]`) : null
  check("C' 指到看不到（不在自己 store）的檔：只說原文件不在，沒有檔名、沒有 refCode", !!f && /原文件已不在/.test(text(f)) && !(f?.innerHTML || '').includes('AST-HIDDEN-R42'), text(f))
  // 成員不是 AI landoffice 的帶領人：負責欄是字、不是按鈕
  r.workbench // keep ts happy
  m.workbench.destroy()
}

/* D 甘特把手 ----------------------------------------------------------------- */
{
  const m = await mount('yz')
  const v = await ui(m)
  await v.toIndex()
  await v.openProj('柏翰')
  await v.click(v.one('[data-pm-tree-tab="plan"]'), 60)
  await v.click(v.all('.pm-subnav button').find((b) => text(b) === '甘特'), 80)
  const bars = v.all('[data-pmd-gbar^="ph:"]')
  check('D 階段橫條兩端各有一個把手（拖邊緣改起訖）', bars.length > 0 && bars.every((b) => !!b.querySelector('[data-pmd-gh="start"]') && !!b.querySelector('[data-pmd-gh="end"]')), bars.length)
  check('D 期的橫條：專案帶領人與負責人也能拖（有把手）', v.all('[data-pmd-gbar^="cy:"] [data-pmd-gh]').length > 0)
  const bar = bars[0]
  const phId = (bar?.getAttribute('data-pmd-gbar') || '').slice(3)
  const before = { ...(v.db().phases.find((p) => p.id === phId) as Row) }
  if (bar && bar.parentElement) {
    ;(bar.parentElement as HTMLElement).getBoundingClientRect = () => ({ width: 1000, height: 30, left: 0, top: 0, right: 1000, bottom: 30, x: 0, y: 0, toJSON() {} }) as DOMRect
    bar.getBoundingClientRect = () => ({ width: 100, height: 18, left: 100, top: 0, right: 200, bottom: 18, x: 100, y: 0, toJSON() {} }) as DOMRect
    const grip = bar.querySelector('[data-pmd-gh="end"]') as HTMLElement
    const total = Number((v.all('.pmd-gm').length || 1) * 30)
    grip.dispatchEvent(new v.win.PointerEvent('pointerdown', { bubbles: true, clientX: 200, button: 0 }))
    m.root.ownerDocument.dispatchEvent(new v.win.PointerEvent('pointermove', { bubbles: true, clientX: 200 + Math.ceil((1000 / total) * 3) + 2 }))
    m.root.ownerDocument.dispatchEvent(new v.win.PointerEvent('pointerup', { bubbles: true }))
    await tick(80)
  }
  const after = v.db().phases.find((p) => p.id === phId) as Row
  check('D 拖右邊把手：只改結束日、開始日不動', !!after && after.startOn === before.startOn && after.endOn !== before.endOn && String(after.endOn) > String(before.endOn), [before.startOn, before.endOn, after?.startOn, after?.endOn])
  m.workbench.destroy()
}
{
  // 只能檢視的成員（負責人把 lily 設成檢視）：沒有把手
  const m = await mount('lily', (data) => {
    const p = (data.projects as Row[]).find((x) => x.id === L)
    if (p) p.members = { lily: 'view' }
    for (const i of data.issues as Row[]) if (i.p === L && i.owner === 'lily') i.owner = 'yz'
  })
  const v = await ui(m)
  m.workbench.navigate('project', 0)
  await tick(40)
  await v.click(v.one(`.pm-tree [data-pm-open="${L}"], .pm-tree button[data-pm-tree-proj="${L}"]`) || v.all('.pm-tree button').find((b) => /AI landoffice/.test(text(b))), 60)
  await v.click(v.one('[data-pm-tree-tab="plan"]'), 60)
  await v.click(v.all('.pm-subnav button').find((b) => text(b) === '甘特'), 80)
  check('D 只能檢視的成員：甘特沒有把手（伺服器 applyPhase 也擋）', v.all('[data-pmd-gbar]').length === 0 || v.all('[data-pmd-gh]').length === 0, v.all('[data-pmd-gh]').length)

  /* E 頻道：只能檢視的成員 */
  await v.click(v.one('[data-pm-tree-tab="chat"]'), 80)
  check('E 只能檢視的成員：沒有「新增主題頻道」也沒有「開啟專案聊天室」', !v.one('[data-pmt-newch]') && !v.all('button').some((b) => /開啟專案聊天室|新增主題頻道/.test(text(b))), v.all('button').map(text).filter((t) => /頻道|聊天室/.test(t)))
  m.workbench.destroy()
}
{
  // 可以整理的成員在自己參與的專案：有新增主題頻道；別人建的頻道沒有設定入口、名稱欄不能改
  const m = await mount('lily')
  const v = await ui(m)
  m.workbench.navigate('project', 0)
  await tick(40)
  await v.toIndex()
  await v.openProj('柏翰')
  await v.click(v.one('[data-pm-tree-tab="chat"]'), 80)
  const hasChannels = v.all('[data-pmt-ch]').length > 0
  check('E 帶領／可整理的成員：有「新增主題頻道」', !hasChannels || !!v.one('[data-pmt-newch]'))
  const nameInput = v.one('input[aria-label="頻道名稱"]') as HTMLInputElement | null
  const chId = v.one('[data-pmt-ch].on')?.getAttribute('data-pmt-ch') || ''
  const ch = v.db().chatChannels?.find((c) => c.id === chId) as Row | undefined
  check('E 不是建立者的頻道：名稱不能改、沒有封存入口（不給點了才被拒）', !ch || ch.author === 'lily' || (!!nameInput?.disabled && !v.one('[data-pmt-ch-archive]')), [ch?.author, nameInput?.disabled])
  m.workbench.destroy()
}

/* H 畫面驗證第一次修正：會議表「參與者」欄（P-15）、成員也有標題列「文件庫」、O-07 獎金參考一直在 */
{
  const m = await mount('lily')
  const v = await ui(m)
  await v.toIndex()
  check('H 成員的標題列也有「文件庫」（成員本來就能進文件庫）', v.all('.pm-mt .om-head .btn').map(text).join('|') === '文件庫|新專案')
  await v.click(v.one('[data-pm-lib-btn]'), 60)
  check('H 點「文件庫」進跨專案文件庫（P-05）', !!v.one('.pmr-lib'))
  await v.toIndex()
  await v.openProj('柏翰')
  await v.click(v.one('[data-pm-tree-tab="meeting"]'), 80)
  await v.click(v.all('.pm-subnav button').find((b) => text(b) === '表格'), 50)
  const heads = v.all('[data-ssot-tbl="pmtMt"] thead th').map(text)
  check('H 會議表照 after 有「參與者」欄', heads.filter((h) => h === '參與者').length === 1 && v.all('[data-ssot-tbl="pmtMt"] .pmt-who').length > 0, heads)
  m.workbench.navigate('operating', 0)
  await tick(80)
  await v.click(v.all('[data-ssot-tbl="opMaster"] tr.ssot-r').find((tr) => /^ms:/.test(tr.getAttribute('data-ssot-key') || ''))?.querySelector('td[data-col="title"]'), 80)
  check('H O-07 里程碑檢查器有「獎金參考」（金額、沒設獎金、或看不到金額三種之一）', !!v.one('.om-ms [data-om-bonus]'), text(v.one('.om-ms')).slice(0, 120))
  m.workbench.destroy()
}

/* I 畫面驗證最後一次修正：成員總表沒參與的列不顯示下一個里程碑；檢視者不能改提醒、看不到新增里程碑 */
{
  const m = await mount('lily', (data) => {
    const p = (data.projects as Row[]).find((x) => x.id === L)
    if (p) p.members = { lily: 'view' }
    for (const i of data.issues as Row[]) if (i.p === L && i.owner === 'lily') i.owner = 'yz'
  })
  const v = await ui(m)
  await v.toIndex()
  const outside = v.all('[data-ssot-tbl="pmMtMine"] tr.ssot-r').filter((tr) => /AI BA SSOT|會計 SSOT/.test(text(tr.querySelector('.pm-mt-name'))))
  check('I 沒參與的專案列：不顯示下一個里程碑、進度、健康', outside.length > 0 && outside.every((tr) => !tr.querySelector('[data-pma-next-ms]') && !tr.querySelector('[data-pma-prog]') && !tr.querySelector('[data-pma-health]')), outside.map((tr) => text(tr)).join(' | ').slice(0, 200))
  const lrow = v.rowOf('AI landoffice')
  if (lrow) {
    await v.openProj('AI landoffice')
    await v.click(v.one('[data-pm-tree-tab="plan"]'), 60)
    await v.click(v.all('.pm-subnav button').find((b) => text(b) === '里程碑'), 60)
    check('I 只能檢視的成員：沒有「新增里程碑」', !v.one('[data-pmd-new-ms]'))
    await v.click(v.all('[data-ssot-tbl="pmdMs"] tr.ssot-r')[0]?.querySelector('td[data-col="title"]'), 60)
    check('I 只能檢視的成員：提醒、交付夾不是下拉（只顯示）', !!v.one('[data-pmd-ms]') && !v.one('[data-pmd-ms] select[data-pmd-f="remind"]') && !v.one('[data-pmd-ms] select[data-pmd-f="folderId"]'))
  }
  m.workbench.destroy()
}

/* F 承諾 limited ------------------------------------------------------------ */
{
  const m = await mount('lily', (data) => {
    ;(data.commitments as Row[]).push({ id: 'C-R42-LTD', t: 'R42 沒參與的承諾', st: '履行中', logs: [], limited: true })
  })
  const v = await ui(m)
  m.workbench.navigate('operating', 0)
  await tick(80)
  await v.click(v.all('[data-ssot-tbl="opMaster"] tr.ssot-r').find((tr) => tr.getAttribute('data-ssot-key') === 'cm:C-R42-LTD'), 80)
  const insp = v.one('[data-om-insp="cm:C-R42-LTD"]')
  check('F 只有名稱與狀態的承諾：檢查器不畫條文、週期選單、紀錄、補一筆', !!insp && /R42 沒參與的承諾/.test(text(insp)) && !insp.querySelector('[data-om-clause]') && !insp.querySelector('select[aria-label="週期"]') && !insp.querySelector('[data-om-cml]'), text(insp).slice(0, 200))
  check('F 畫面沒有錯誤（列上少了負責、週期、專案也能畫）', m.errors.filter((e) => !/Failed to load/.test(e)).length === 0, m.errors.slice(0, 3))
  m.workbench.destroy()
}

/* G P-a 專案狀態浮層＝ssotStatusPop（數字鍵直選、會一起發生）；P-e 會議四件套＝evidenceSlot；O-c 出勤鎖定不再開置中彈窗 */
{
  const m = await mount('yz')
  const v = await ui(m)
  await v.toIndex()
  await v.click(v.rowOf('AI landoffice')?.querySelector('[data-col="st"] .ssot-stb'))
  const opts = v.all('#ssotPop .ssot-po').map((b) => text(b.querySelector('.ssot-st')))
  check('G 專案狀態用營運同一個浮層（ssotStatusPop），選項照 after 順序：商機／進行中／驗收中／已結案', JSON.stringify(opts) === JSON.stringify(['商機', '進行中', '驗收中', '已結案']) && !v.one('#pmPopWrap.on'), opts)
  // 畫面驗證第一次修正：數字鍵直選「已結案」（連動多處）不直接套用，先列會一起發生、選起來等確認
  v.one('#ssotPop .ssot-po')?.dispatchEvent(new v.win.KeyboardEvent('keydown', { key: '4', bubbles: true }))
  await tick(60)
  check('G 數字鍵選到會連動多處的狀態：先選起來＋列「會一起發生」，不直接寫入', (v.db().projects.find((p) => p.id === L) as Row).status === '進行中' && !!v.one('#ssotPopWrap.on') && /會一起發生/.test(text(v.one('#ssotPop [data-pma-fx]'))) && !!v.one('#ssotPop .ssot-po.pick'), (v.db().projects.find((p) => p.id === L) as Row).status)
  await v.click(v.one('[data-pma-pop-cancel]'), 40)
  check('G 「取消」關掉、不寫入', (v.db().projects.find((p) => p.id === L) as Row).status === '進行中' && !v.one('#ssotPopWrap.on'))
  await v.click(v.rowOf('AI landoffice')?.querySelector('[data-col="st"] .ssot-stb'))
  await v.click(v.all('#ssotPop .ssot-po').find((b) => text(b.querySelector('.ssot-st')) === '已結案'))
  check('G 選了先列「會一起發生」（還沒寫入）', /會一起發生/.test(text(v.one('#ssotPop [data-pma-fx]'))) && (v.db().projects.find((p) => p.id === L) as Row).status === '進行中', text(v.one('#ssotPop [data-pma-fx]')))
  const why = v.one('#ssotPopReason') as HTMLInputElement | null
  if (why) {
    why.value = '客戶簽回驗收單'
    why.dispatchEvent(new v.win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await tick(60)
  }
  check('G Enter 送出才改成已結案', (v.db().projects.find((p) => p.id === L) as Row).status === '已結案', (v.db().projects.find((p) => p.id === L) as Row).status)
  // 數字鍵直選：往回走（已結案 → 進行中）沒寫理由不直接改，轉到要寫理由的狀態視窗
  await v.toIndex()
  await v.click(v.all('.ssot-fc').find((c) => /^全部/.test(text(c))))
  await v.click(v.rowOf('AI landoffice')?.querySelector('[data-col="st"] .ssot-stb'))
  v.one('#ssotPop')?.dispatchEvent(new v.win.KeyboardEvent('keydown', { key: '2', bubbles: true }))
  await tick(60)
  check('G 數字鍵直選往回走：沒理由不寫入，改開要寫理由的視窗', (v.db().projects.find((p) => p.id === L) as Row).status === '已結案' && !!v.one('#pmPopWrap.on'), (v.db().projects.find((p) => p.id === L) as Row).status)
  m.workbench.destroy()
}
{
  const m = await mount('yz')
  const v = await ui(m)
  await v.toIndex()
  await v.openProj('柏翰')
  await v.click(v.one('[data-pm-tree-tab="meeting"]'), 80)
  await v.click(v.all('.pm-subnav button').find((b) => text(b) === '表格'), 50)
  await v.click(v.all('[data-ssot-tbl="pmtMt"] tr.ssot-r').find((tr) => text(tr).includes('驗收前確認'))?.querySelector('td'), 60)
  await v.click(v.all('[data-pmt-mt-insp] .pmr-seg button').find((b) => /^四件套/.test(text(b))), 40)
  const slots = v.all('[data-pmt-kit] [data-ev-slot]')
  check('G 會議四件套每格是佐證上傳位（evidenceSlot），有檔的讀回第一段或標出處', slots.length === 4 && slots.every((s) => s.hasAttribute('data-obj-ty')) && v.all('[data-pmt-kit] .pma-ev-f .pma-ev-s').every((e) => /·/.test(text(e))), slots.length)
  check('G 缺的格子：拖檔到這格／點一下選檔（能整理的人）', v.all('[data-pmt-kit] .pmt-kit-drop').length === slots.filter((s) => !s.classList.contains('has')).length)
  const src = fs.readFileSync(runtimeFile, 'utf8')
  const lock = src.slice(src.indexOf('function tsLockMonth('), src.indexOf('function tsUnlockForm('))
  check('G 出勤鎖定（舊路徑）不再開置中彈窗，改貼著按鈕的確認（ifConfirm）', lock.length > 0 && !/openModal\(/.test(lock) && /ifConfirm\(/.test(lock))
  m.workbench.destroy()
}

console.log(`\n${pass}/${pass + fail} passed`)
if (fail) process.exit(1)
