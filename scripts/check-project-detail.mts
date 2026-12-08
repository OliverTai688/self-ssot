/**
 * 新版介面第 9 輪（PLN-077 · docx 第 7 章 P-06／P-08／P-09／P-10）：專案總覽、工作項檢查器、計劃（樹狀表＋甘特）、里程碑。
 *
 *   npx tsx scripts/check-project-detail.mts
 *   npx tsx scripts/check-project-detail.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點：
 *   0. 分頁辨識：8 個專案分頁各自只套用自己的掛勾（議題串附檔只在 對話›議題串、Evidence 檔案點擊只在 檔案›Evidence Repo）；
 *      extensions 不再寫死 S.tab===n
 *   A. P-06 總覽：麵包屑、下一步就地改、五個數字（系統試算）、期階梯細條、「現在要處理」就地動作、最近發生、時間流、檢查器、加備註
 *   B. P-08 工作項檢查器：審核條、標為完成、屬性就地改、子任務勾選、自訂欄位加改刪、關聯連反向刪、活動、刪除；
 *      檢查器開著換一筆，舊欄位送出仍寫回原本那一筆（跨物件綁定）
 *   C. P-09 計劃：樹狀表（期／階段／里程碑／任務、進度、列下 Enter 新增、審核種類）、階段檢查器（就地改、起訖驗證、權限）、甘特
 *   D. P-10 里程碑：表格（鎖頭、待補、補掛目標）、檢查器、「標為已達成」確認浮層（會一起發生、取消不動、確認才改）、推導的只能標記
 *   E. 成員視角：不參與的專案看不到毛利、備註、獎金金額（不在 DOM）；不能改階段、別人的任務只能看
 */
import fs from 'node:fs'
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
const K = 'PRJ-2026-011' // 會計 SSOT（商機）

async function mount(me: 'yz' | 'lily', tweak?: (data: Record<string, unknown>) => void) {
  const r = (await mountAll(
    'showcase',
    runtimePath,
    (state) => {
      const data = state.data as Record<string, unknown>
      data.me = me
      // 條文推導的「柏翰案驗收到期」帶里程碑獎金（MS-A-* 是執行期才種的示範資料，這裡碰不到）。
      for (const m of data.milestones as Row[]) if (m.id === 'MS-E3') m.bonus = 3400
      tweak?.(data)
      return state
    },
    { walk: false },
  )) as unknown as Mounted
  const win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
  ;(win.Element.prototype as unknown as { scrollIntoView(): void }).scrollIntoView = function () {}
  return r
}

let r = await mount('yz')
let win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
const db = () => r.workbench.snapshot()
const ISS = (id: string) => db().issues.find((i) => i.id === id) as Row | undefined
const MS = (id: string) => db().milestones.find((i) => i.id === id) as Row | undefined
const PH = (id: string) => db().phases.find((i) => i.id === id) as Row | undefined
const P = (id: string) => db().projects.find((p) => p.id === id) as Row | undefined
const all = (sel: string) => Array.from(r.root.querySelectorAll(sel)) as HTMLElement[]
const one = (sel: string) => r.root.querySelector(sel) as HTMLElement | null
const click = async (el: Element | null | undefined, ms = 30) => {
  ;(el as HTMLElement | null)?.click()
  await tick(ms)
}
const key = async (el: Element | null | undefined, k: string) => {
  el?.dispatchEvent(new win.KeyboardEvent('keydown', { key: k, bubbles: true }))
  await tick()
}
const setVal = async (el: Element | null | undefined, v: string, ev = 'change') => {
  if (!el) return
  ;(el as HTMLInputElement).value = v
  el.dispatchEvent(new win.Event(ev, { bubbles: true }))
  await tick(40)
}
const tab = async (k: string) => click(one(`.pm-tree [data-pm-tree-tab="${k}"]`), 50)
const sub = async (label: string) => click(all('.pm-subnav button').find((b) => text(b) === label), 50)
const openA = async () => {
  r.workbench.navigate('project', 0)
  await tick(40)
  await click(one(`.pm-tree [data-pm-tree-proj="${A}"]`), 60)
}
const toasts = () => text(one('#toasts'))

/* 0. 分頁辨識 ------------------------------------------------------- */
{
  const ext = fs.readFileSync('src/components/yuanzhan/v5/extensions.source.js', 'utf8')
  check('0 extensions 不再寫死專案分頁索引（S.wb===project&&S.tab===n）', !/S\.wb==='project'&&S\.tab===\d/.test(ext) && /pmFaceIs\('chat','threads'\)/.test(ext) && /pmFaceIs\('drive','evidence'\)/.test(ext))
  await openA()
  const faces: string[] = []
  const attachOn: string[] = []
  for (const k of ['overview', 'tasks', 'plan', 'drive', 'meeting', 'chat', 'finance', 'notes']) {
    await tab(k)
    const subs = all('.pm-subnav button').map(text)
    for (const s of subs.length ? subs : ['']) {
      if (s) await sub(s)
      faces.push(k + (s ? '/' + s : ''))
      if (all('.composer button').some((b) => text(b) === '附檔')) attachOn.push(k + '/' + s)
    }
  }
  check('0 八個分頁都走得到（總覽、任務、計劃、檔案、會議、對話、財務、備註）', ['overview', 'tasks', 'plan', 'drive', 'meeting', 'chat', 'finance', 'notes'].every((k) => faces.some((f) => f.startsWith(k))), faces)
  check('0 議題串的「附檔」只在 對話 › 議題串 套用', attachOn.length === 1 && /^chat\/議題(串)?$/.test(attachOn[0]), attachOn)
  await tab('drive')
  // 第 10 輪：Evidence Repo 與雲端資料夾改成檔案左樹的節點（P-11），步驟改點樹，斷言不變。
  await click(one('[data-pmf-node="evidence"]'), 50)
  const evidence = all('.tree .f').length
  await click(one('[data-pmf-node="cloud"]'), 50)
  check('0 Evidence Repo 的檔案樹只在 檔案 › Evidence Repo（專案硬碟那一面不套）', evidence > 0 && all('.tree .f').length === 0, evidence)
}

/* A. P-06 總覽 ------------------------------------------------------ */
await openA()
check('A 麵包屑：專案 › 柏翰 › 總覽', /^專案\s*›\s*柏翰\s*›\s*總覽$/.test(text(one('.pmd-crumb'))), text(one('.pmd-crumb')))
// 第 24 輪 G-01：麵包屑那一行由外殼畫，視圖列在外殼右上（.gs-hr）
check('A 視圖列：總覽｜時間流，放在麵包屑那一行右邊', all('.gs-hr .pm-subnav button').map(text).join('|') === '總覽|時間流')
check('A 下一步一行，有「點一下修改」', /下一步\s*還沒寫下一步/.test(text(one('[data-pmd-next]'))) && !!one('[data-pmd-next-edit]'))
await click(one('[data-pmd-next-edit]'), 40)
const nextIn = one('[data-pmd-next-in]') as HTMLInputElement | null
check('A 點了變成就地輸入框', !!nextIn)
if (nextIn) nextIn.value = '9/15 前客戶簽回驗收單'
await key(nextIn, 'Enter')
check('A Enter 存下一步（一筆 commit），回到一行', P(A)?.next === '9/15 前客戶簽回驗收單' && !one('[data-pmd-next-in]') && /9\/15 前客戶簽回驗收單/.test(text(one('[data-pmd-next]'))), P(A)?.next)
const nums = all('[data-pmd-num]').map((n) => text(n.querySelector('.pmd-num-k')))
check('A 五個數字：目前階段、里程碑、待處理任務、待整理檔案、可分配毛利', nums.join('|') === '目前階段|里程碑|待處理任務|待整理檔案|可分配毛利', nums)
check('A 目前階段＝一期 · 驗收；里程碑 2 / 7', /一期 · 驗收/.test(text(one('[data-pmd-num="stage"]'))) && /2 \/ 7/.test(text(one('[data-pmd-num="ms"]'))))
check('A 可分配毛利標「系統試算」、hover 說明組成', /系統試算/.test(text(one('[data-pmd-num="gross"]'))) && /收入－/.test(one('[data-pmd-num="gross"]')?.getAttribute('title') || ''))
check('A 待處理任務 hover 看組成（來源、逾期、等審核）', /計劃 \d/.test(one('[data-pmd-num="todo"]')?.getAttribute('title') || ''), one('[data-pmd-num="todo"]')?.getAttribute('title'))
const steps = all('.pmd-ladder .pmd-step')
check('A 期階梯細條：五段，完成綠、進行藍', steps.length === 5 && steps.slice(0, 3).every((s) => s.classList.contains('done')) && steps[3].classList.contains('now') && /驗收/.test(text(steps[3])), steps.map((s) => s.className))
const nowRows = () => all('[data-ssot-tbl="pmdNow"] tr.ssot-r')
const nowRow = (t: string) => nowRows().find((x) => text(x).includes(t))
{
  // V25：「待處理任務」的數字跟「現在要處理」表上的任務列是同一份（收件匣、會議缺結論那兩種不是任務）
  const n = Number(text(one('[data-pmd-num="todo"] .pmd-num-v')))
  const taskRows = nowRows().filter((r) => !r.querySelector('.pmd-ck-ic')).length
  const allOpen = (one('[data-pmd-num="todo"]')?.getAttribute('title') || '')
  check('A V25 「待處理任務」數字＝「現在要處理」表上的任務列（同一份定義；一週內不到期的寫在 hover）', n === taskRows && n > 0, { n, taskRows, allOpen })
}
check('A 「現在要處理」表：事項、從哪裡來、誰、狀態、動作', all('[data-ssot-tbl="pmdNow"] thead th').map(text).slice(1, 5).join('|') === '事項|從哪裡來|誰|狀態')
check('A 列：審核（通過｜退回）、已退回（看原因）、收件匣（歸檔）、會議（寫結論）', /通過\s*\|\s*退回/.test(text(nowRow('驗收報告送審'))) && /看原因/.test(text(nowRow('教育訓練簡報定稿'))) && /歸檔/.test(text(nowRow('收件匣'))) && /寫結論/.test(text(nowRow('缺結論'))), nowRows().map(text))
await click(nowRow('教育訓練簡報定稿')?.querySelector('[data-pmd-act="看原因"]'), 40)
check('A 看原因：右側檢查器開那一件，頂端是退回原因', /已退回：第 3 節/.test(text(one('.pmd-insp [data-pmd-bar]'))) && !!one('.pmd-insp [data-pmd-issue="ISS-PM-3"]'))
await click(one('[data-pmd-back]'), 40)
check('A 「回到專案」回專案檢查器', !!one('[data-pmd-ov-side="insp"]'))
await click(nowRow('驗收報告送審')?.querySelector('[data-pmd-act="通過"]'), 40)
check('A 列上直接按「通過」：審核通過、任務完成、從表上消失', ISS('ISS-PM-2')?.reviewResult === 'PASSED' && ISS('ISS-PM-2')?.st === 'Done' && !nowRow('驗收報告送審'))
await click(nowRow('收件匣')?.querySelector('[data-pmd-act="歸檔"]'), 60)
check('A 「歸檔」跳到檔案的收件匣，留回返脈絡', /檔案/.test(text(one('#tabs .tab.on'))) && /回到 總覽/.test(text(one('.pm-back'))), text(one('.pm-back')))
await click(one('.pm-back'), 60)
check('A 最近發生 3 件＋「時間流 ›」', all('[data-pmd-recent] .pmd-rc').length === 3 && !!one('[data-pmd-flow-link]'))
await click(one('[data-pmd-flow-link]'), 50)
check('A 時間流：完整時間序（視圖列「時間流」）', !!one('#pmOvFlow') && /時間流/.test(text(one('.pm-subnav button.on'))))
await sub('總覽')
const insp = text(one('[data-pmd-ov-side="insp"]'))
check('A 檢查器：狀態、負責人、客戶、類型、重要度、對齊目標、期、成員（第 11 輪 P-03：成員是「成員與權限」段）', ['狀態', '負責人', '客戶', '類型', '重要度', '對齊目標', '期'].every((k) => all('[data-pmd-ov-side="insp"] dt').map(text).includes(k)) && !!one('[data-pmd-ov-side="insp"] [data-pmr-members]') && /Q4 新增付費客戶 3 家/.test(insp), insp.slice(0, 200))
check('A 成員段列出負責人；調整成員、編輯在標題列（每個分頁都有），檢查器不重複放', /Lily\s*帶領這個專案/.test(text(one('[data-pmr-member="lily"]'))) && all('.pm-ph-act button').map(text).join('|') === '成員|編輯' && !one('.pmd-insp .btn'))
const noteIn = one('[data-pmd-note-in]') as HTMLTextAreaElement | null
if (noteIn) noteIn.value = '驗收單簽回就轉結案'
await key(noteIn, 'Enter')
check('A 加備註：寫進專案備註串（沿用留言）、最新備註看得到', db().objectComments.some((c) => c.parent === A && c.x === '驗收單簽回就轉結案') && /驗收單簽回就轉結案/.test(text(one('[data-pmd-notes]'))))
check('A 舊「跨資源待辦／五大資源／交付標準」區塊不再佔版面', !one('#pmOvTodo') && !one('.pm-res') && !/交付標準/.test(text(one('.pm-view-overview .ssot-main'))))

/* B. P-08 工作項檢查器 --------------------------------------------- */
await tab('tasks')
await click(all('.ssot-filters .ssot-fc').find((b) => /^全部/.test(text(b))))
const tkRow = (t: string) => all('[data-ssot-tbl="pmTk"] tr.ssot-r').find((x) => text(x).includes(t))
check('B 任務表的篩選多「沒有目標」（取代補掛目標清單）', all('.ssot-filters .ssot-fc').some((b) => /^沒有目標\s*\d/.test(text(b))), all('.ssot-filters .ssot-fc').map(text))
await click(tkRow('彙整導入後 30 日成效數據'), 40)
await click(all('.pm-side-seg button').find((b) => text(b) === '檢查器'), 40)
const issue = () => one('.pm-tk-side [data-pmd-issue]')
check('B 選到計劃任務：右側只有工作項檢查器（沒有外層關聯｜檢查器）', !one('.pm-tk-side > .pm-side-seg') && !!one('.pm-tk-side [data-pmd-to-link]'))
check('B 表下提示 J／K 換上下一筆、Esc 關閉', /J \/ K 換上下一筆/.test(text(one('.pmd-jk'))))
check('B 選一列：右側檢查器分頁 屬性｜子任務｜關聯｜活動', !!issue() && all('.pmd-itabs [data-pmd-itab]').map((b) => text(b).replace(/\s*\d+$/, '')).join('|') === '屬性|子任務|關聯|活動', all('.pmd-itabs button').map(text))
check('B TODO：頂端「標為完成」主按鈕＋「開始做」以外的推進', !!one('[data-pmd-done]') && /進行中/.test(text(one('[data-pmd-bar]'))))
const dts = all('.pm-tk-side .pmd-kv dt').map(text)
check('B 屬性：專案、來源、負責人、種類、審核人、狀態、期限、優先級、里程碑、Size、開始/完成、Age、完成的樣子、Blocker、證據', ['專案', '來源', '負責人', '種類', '審核人', '狀態', '期限', '優先級', '里程碑', 'Size', '開始 / 完成', 'Age', '完成的樣子', 'Blocker', '證據'].every((k) => dts.includes(k)), dts)
check('B 來源一行：計劃 · M03 內部驗收', /計劃.*M03 內部驗收/.test(text(one('[data-pmd-src]'))))
check('B Size hover：同尺寸 n／P50／P85', /同尺寸 n=\d+ · P50/.test(one('[data-pmd-age]')?.getAttribute('title') || ''))
check('B 證據 0 項紅字「完成前要附」', /完成前要附/.test(text(one('[data-pmd-ev]'))))
const dueIn = one('.pm-tk-side [data-pmd-f="due"]') as HTMLInputElement | null
// 跨物件綁定：檢查器開著換一筆，舊欄位送出仍寫回原本那一筆。
await click(tkRow('教育訓練簡報定稿'), 40)
await setVal(dueIn, '2026-09-25')
check('B 檢查器開著換到別筆，原欄位送出仍寫回原本那一筆', ISS('ISS-PM-1')?.due === '2026-09-25' && ISS('ISS-PM-3')?.due === '2026-09-16', [ISS('ISS-PM-1')?.due, ISS('ISS-PM-3')?.due])
await click(tkRow('彙整導入後 30 日成效數據'), 40)
await setVal(one('.pm-tk-side [data-pmd-f="pri"]'), '1')
await setVal(one('.pm-tk-side [data-pmd-f="ev"]'), '2')
await setVal(one('.pm-tk-side [data-pmd-f="exp"]'), '報告含 28 帳號導入數據')
await setVal(one('.pm-tk-side [data-pmd-f="blocker"]'), '等客戶給問卷')
await click(all('.pm-tk-side [data-pmd-size] button').find((b) => text(b) === 'L'))
const t1 = ISS('ISS-PM-1')
check('B 就地改：優先級、證據數、完成的樣子、Blocker、Size 各一筆 commit', t1?.pri === 1 && t1?.ev === 2 && t1?.exp === '報告含 28 帳號導入數據' && t1?.blocker === '等客戶給問卷' && t1?.size === 'L', t1)
check('B 不再需要「編輯任務」視窗（沒有鉛筆）', !one('.pm-tk-side .mini') && !one('#formModalWrap.on'))
const cfk = one('.pm-tk-side [data-pmd-cfk]') as HTMLInputElement | null
const cfv = one('.pm-tk-side [data-pmd-cfv]') as HTMLInputElement | null
if (cfk) cfk.value = '客戶窗口'
if (cfv) cfv.value = '陳經理'
await click(one('[data-pmd-cf-add]'))
check('B 自訂欄位：加', (ISS('ISS-PM-1')?.cf as Row)?.['客戶窗口'] === '陳經理')
await setVal(one('.pm-tk-side [data-pmd-cf="客戶窗口"] input'), '陳協理')
check('B 自訂欄位：改', (ISS('ISS-PM-1')?.cf as Row)?.['客戶窗口'] === '陳協理')
await click(one('.pm-tk-side [data-pmd-cf="客戶窗口"] .pmd-x'))
check('B 自訂欄位：刪', !('客戶窗口' in ((ISS('ISS-PM-1')?.cf as Row) || {})))
await click(one('[data-pmd-itab="sub"]'))
const subIn = () => one('.pm-tk-side [data-pmd-sub-in]') as HTMLInputElement | null
for (const s of ['整理問卷', '跑數據']) {
  const el = subIn()
  if (el) el.value = s
  await key(el, 'Enter')
}
check('B 子任務：Enter 連續新增', JSON.stringify(ISS('ISS-PM-1')?.sub) === JSON.stringify(['整理問卷', '跑數據']), ISS('ISS-PM-1')?.sub)
await click(one('.pm-tk-side [data-pmd-sub="0"] input'))
check('B 子任務：勾完成（存成 {t,done}，沒勾的維持字串）', JSON.stringify(ISS('ISS-PM-1')?.sub) === JSON.stringify([{ t: '整理問卷', done: true }, '跑數據']) && one('.pm-tk-side [data-pmd-sub="0"]')?.classList.contains('done'), ISS('ISS-PM-1')?.sub)
await click(one('.pm-tk-side [data-pmd-sub="1"] .pmd-x'))
check('B 子任務：刪', (ISS('ISS-PM-1')?.sub as unknown[])?.length === 1)
await click(one('[data-pmd-itab="rel"]'))
await click(one('.pm-tk-side [data-pmd-rel-add]'), 40)
await click(Array.from(r.root.querySelectorAll('[id="f_ty"] button')).find((b) => (b as HTMLElement).dataset.value === 'block'))
const relTarget = one('[id="f_target"]') as HTMLSelectElement | null
if (relTarget) relTarget.value = 'ISS-PM-3'
await click(one('#fmFoot .btn.pri'), 40)
check('B ＋關聯：擋住了，對方自動加反向「等待中」', (ISS('ISS-PM-1')?.rel as Row[])?.[0]?.id === 'ISS-PM-3' && (ISS('ISS-PM-3')?.rel as Row[])?.some((x) => x.id === 'ISS-PM-1' && x.ty === 'wait'), [ISS('ISS-PM-1')?.rel, ISS('ISS-PM-3')?.rel])
check('B 關聯：hover 看對方狀態', /進行中|待辦|審核中/.test(one('.pm-tk-side [data-pmd-rel="0"] .pmd-rel-t')?.getAttribute('title') || ''), one('.pm-tk-side [data-pmd-rel="0"] .pmd-rel-t')?.getAttribute('title'))
await click(one('.pm-tk-side [data-pmd-rel="0"] .pmd-x'))
check('B 刪關聯：反向那一條一起刪（Owner #11）', (ISS('ISS-PM-1')?.rel as unknown[])?.length === 0 && (ISS('ISS-PM-3')?.rel as unknown[])?.length === 0, [ISS('ISS-PM-1')?.rel, ISS('ISS-PM-3')?.rel])
await click(one('[data-pmd-itab="act"]'))
check('B 活動：狀態紀錄與留言', !!one('.pm-tk-side [data-pmd-log]') && !!one('.pm-tk-side [data-ssot-notes="ISS-PM-1"]'))
await click(one('[data-pmd-itab="attr"]'))
await click(one('[data-pmd-done]'), 40)
check('B 「標為完成」：狀態 Done、有完成日，沒證據時提醒', ISS('ISS-PM-1')?.st === 'Done' && !!ISS('ISS-PM-1')?.done && /已完成/.test(text(one('.pm-tk-side [data-pmd-bar]'))))
win.document.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
await tick(40)
check('B Esc 關閉檢查器（回到關聯面板）', !one('.pm-tk-side [data-pmd-issue]') && !!one('.pm-tk-side .pm-side-seg'))
await click(tkRow('教育訓練簡報定稿'), 40)
check('B 審核任務已退回：頂端寫退回原因＋重新送審', /已退回：/.test(text(one('.pm-tk-side [data-pmd-bar]'))) && !!one('.pm-tk-side [data-pmd-submit]'))
await click(one('.pm-tk-side [data-pmd-del]'), 40)
// assert-change: Owner #66 刪除改用貼著按鈕的確認
check('B 底部「刪除這個任務」：先確認（貼著按鈕的確認浮層、30 天內可還原，不是置中彈窗）', !!one('.gs-pop.if-confirm') && /刪除/.test(text(one('.gs-pop.if-confirm'))) && /30 天內可以從「紀錄」還原/.test(text(one('.gs-pop.if-confirm'))) && !one('#modalWrap.on'), text(one('.gs-pop.if-confirm')))
// assert-change: Owner #66 刪除改用貼著按鈕的確認
await click(one('.gs-pop.if-confirm [data-if-ok]'), 40)
check('B 確認後刪除', !ISS('ISS-PM-3'))

/* C. P-09 計劃 ------------------------------------------------------ */
await tab('plan')
check('C 計劃視圖列：樹狀表｜甘特｜里程碑（看板保留；「工作」與任務重複拿掉）', all('.gs-hr .pm-subnav button').map(text).join('|') === '樹狀表|甘特|里程碑|看板 · 表格 · 日曆')
const trow = (k: string) => one(`[data-pmd-tree] [data-pmd-row="${k}"]`)
check('C 樹狀表：期（粗體、進度）→ 階段 → 里程碑（◇）→ 任務', !!trow('cy:CYC-A-1') && /%/.test(text(trow('cy:CYC-A-1'))) && !!trow('ph:PH-A-4') && !!trow('ms:MS-A-3')?.querySelector('.pmd-dia') && !!trow('tk:ISS-PM-1'))
check('C 期列、階段列的狀態都可以點（沿用狀態小視窗）', !!one('[data-pmd-tree] .pm-pl-cycle-h .pm-stc') && !!one('[data-pmd-tree] .pm-pl-stage-h .pm-stc'))
check('C 預設選目前階段，右側階段檢查器', /階段 · 驗收/.test(text(one('[data-pmd-stage]'))) && trow('ph:PH-A-4')?.classList.contains('on'))
const sdt = all('[data-pmd-stage] dt').map(text)
check('C 階段檢查器：種類、顯示名稱、所屬期、起訖、狀態（推導）、里程碑、任務', ['種類', '顯示名稱', '所屬期', '起訖', '狀態', '里程碑', '任務'].every((k) => sdt.includes(k)) && /推導/.test(text(one('[data-pmd-stage]'))) && /開始日已過＝進行中/.test(text(one('[data-pmd-stage] .pmd-rule'))))
check('C 完成這個階段、刪除階段、權限說明', !!one('[data-pmd-stage-close]') && !!one('[data-pmd-stage-del]') && /只有專案負責人/.test(text(one('[data-pmd-stage] .pmd-perm'))))
await setVal(one('[data-pmd-stage] [data-pmd-f="label"]'), '內部驗收')
check('C 階段名稱就地改', PH('PH-A-4')?.label === '內部驗收')
await setVal(one('[data-pmd-stage] [data-pmd-f="endOn"]'), '2026-09-01')
check('C 起訖驗證：結束早於開始不存', PH('PH-A-4')?.endOn === '2026-09-28' && /結束日不能早於開始日/.test(toasts()), PH('PH-A-4')?.endOn)
await setVal(one('[data-pmd-stage] [data-pmd-f="endOn"]'), '2026-09-30')
check('C 起訖就地改', PH('PH-A-4')?.endOn === '2026-09-30')
const msQ = one('[data-pmq="ms:PH-A-4"]') as HTMLInputElement | null
if (msQ) msQ.value = 'M04 結案報告'
msQ?.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
await tick(40)
check('C 選到的階段下：新增里程碑，Enter 建立', db().milestones.some((m) => m.title === 'M04 結案報告' && m.phaseId === 'PH-A-4'))
await click(trow('ms:MS-A-3'), 40)
check('C 選里程碑：檢查器換成里程碑，列下出現新增任務', !!one('[data-pmd-pl-side="ms:MS-A-3"]') && !!one('[data-pmd-q="task:MS-A-3"]'))
await click(all('.pmd-qk button').find((b) => text(b) === '審核'))
const tq = one('[data-pmd-q="task:MS-A-3"]') as HTMLInputElement | null
if (tq) tq.value = '結案報告送審'
await key(tq, 'Enter')
const rv = db().issues.find((i) => i.t === '結案報告送審')
check('C 快速列「審核」種類：建審核任務，審核人預設專案負責人', rv?.kind === 'REVIEW' && rv?.reviewer === 'lily' && rv?.msId === 'MS-A-3' && rv?.reviewResult === 'PENDING', rv)
await click(all('.pmd-qk button').find((b) => text(b) === 'TODO'))
const tq2 = one('[data-pmd-q="task:MS-A-3"]') as HTMLInputElement | null
if (tq2) tq2.value = '印驗收單'
await key(tq2, 'Enter')
check('C 快速列 TODO：Enter 建立，游標留在原地', db().issues.some((i) => i.t === '印驗收單' && i.kind === 'TODO' && i.msId === 'MS-A-3') && r.root.ownerDocument.activeElement !== null)
check('C 未分階段的里程碑分組（可拖進階段）、未掛里程碑的任務', /未分階段的里程碑 · \d+/.test(text(one('[data-pmd-grp="grp:ms"]'))) && /拖進階段/.test(text(one('[data-pmd-grp="grp:ms"]'))) && /未掛里程碑的任務/.test(text(one('[data-pmd-grp="grp:task"]'))))
await click(one('[data-pmd-grp="grp:ms"] .pmd-fold'))
check('C 分組展開', !!trow('ms:MS-E3'))
await click(trow('cy:CYC-A-1'), 40)
check('C 期檢查器：狀態、起訖、預算（參與者）、＋階段、編輯這一期', !!one('[data-pmd-cycle] .pm-stc') && !!one('[data-pmd-cycle] [data-pmd-f="startOn"]') && all('[data-pmd-cycle] dt').map(text).includes('預算'))
check('C 右上主按鈕「新增一期」', !!one('[data-pmd-new-cycle]'))
await sub('甘特')
check('C 甘特：階段橫條、里程碑菱形、今天紅線、月份', all('[data-pmd-gantt] .pmd-gbar').length >= 6 && all('[data-pmd-gantt] .pmd-gdia').length >= 3 && !!one('[data-pmd-gantt] .pmd-today') && /今天/.test(text(one('.pmd-today'))) && /9 月/.test(text(one('.pmd-ghead'))))
check('C 甘特橫條 hover：起訖與里程碑數', /→ .* · \d+\/\d+ 里程碑/.test(one('[data-pmd-gbar="ph:PH-A-4"]')?.getAttribute('title') || ''), one('[data-pmd-gbar="ph:PH-A-4"]')?.getAttribute('title'))
check('C 甘特預設整版寬（沒選東西不開檢查器）', !one('.pmd-gv .pmd-insp'))
await click(one('[data-pmd-gbar="ph:PH-A-4"]'), 40)
check('C 點橫條開那個階段的檢查器（可改起訖）', !!one('.pmd-gv [data-pmd-stage="PH-A-4"] [data-pmd-f="startOn"]'))

/* D. P-10 里程碑 ---------------------------------------------------- */
await sub('里程碑')
const msRow = (t: string) => all('[data-ssot-tbl="pmdMs"] tr.ssot-r').find((x) => text(x).includes(t))
// assert-change: Owner #63（第 42 輪）：里程碑有自己的負責人欄（預設帶領人），排在期限後面；其餘欄位與順序照舊
check('D 里程碑表：里程碑、階段、期限、負責、任務、對齊目標、狀態', all('[data-ssot-tbl="pmdMs"] thead th').map(text).join('|') === '里程碑|階段|期限|負責|任務|對齊目標|狀態')
check('D 條文推導的有鎖頭', /契約 §13\.2/.test(text(msRow('柏翰案驗收到期')?.querySelector('.ssot-lock'))))
check('D 日期待補紅字「待補」', /待補/.test(text(msRow('2 小時教育訓練'))) && !!msRow('2 小時教育訓練')?.querySelector('.pmd-late'))
check('D 對齊目標欄：沒有目標的「補掛目標」', !!msRow('M03 內部驗收')?.querySelector('[data-pmd-goal-add]'))
check('D 舊交付標準併進表（已遷成里程碑的不重複）', all('[data-ssot-tbl="pmdMs"] tr.ssot-r').length === db().milestones.filter((m) => m.projectId === A).length)
await click(msRow('M03 內部驗收'), 40)
check('D 選列、檢查器開著時，表格仍有「對齊目標」欄（after 圖）', all('[data-ssot-tbl="pmdMs"] thead th').map(text).includes('對齊目標') && !!msRow('M03 內部驗收')?.querySelector('[data-col="goal"]'))
const mdt = all('[data-pmd-ms-side] dt').map(text)
check('D 檢查器：名稱、階段、期限、驗收方式、交付夾、提醒、對齊目標＋任務 n/m', ['名稱', '階段', '期限', '驗收方式', '交付夾', '提醒', '對齊目標'].every((k) => mdt.includes(k)) && /任務 \d+ \/ \d+/.test(text(one('[data-pmd-ms-side]'))))
await setVal(one('[data-pmd-ms-side] [data-pmd-f="accept"]'), '14 日內無重大問題（書面）')
check('D 驗收方式就地改', MS('MS-A-3')?.accept === '14 日內無重大問題（書面）')
const logBefore = db().changelog.length
await click(one('[data-pmd-ms-done]'), 40)
check('D 達成確認是貼著按鈕的小浮層（不是檢查器裡的區塊、不變暗）', !!one('[data-pmd-ms-anchor] [data-pmd-confirm].pmd-pop') && one('[data-pmd-confirm]')?.getAttribute('aria-modal') === 'false' && one('[data-pmd-confirm]')?.parentElement === one('[data-pmd-ms-done]')?.parentElement && !one('#scrim.on'))
const conf = text(one('[data-pmd-confirm]'))
check('D 「標為已達成」先開確認：會一起發生（月結以獎金單確認、日曆），還沒改狀態', /確認 M03 內部驗收 已達成/.test(conf) && /沒有設定獎金/.test(conf) && /月結時以獎金單確認後才算數/.test(conf) && /日曆與甘特/.test(conf) && MS('MS-A-3')?.state !== 'done', conf)
await click(one('[data-pmd-ms-cancel]'), 40)
check('D 取消：狀態不動、確認收起、沒有寫入', MS('MS-A-3')?.state !== 'done' && !one('[data-pmd-confirm]') && db().changelog.length === logBefore)
await click(one('[data-pmd-ms-done]'), 40)
await key(one('[data-pmd-confirm]'), 'Escape')
check('D 浮層 Esc 關掉、不寫入', !one('[data-pmd-confirm]') && MS('MS-A-3')?.state !== 'done' && db().changelog.length === logBefore)
await click(msRow('M03 內部驗收')?.querySelector('[data-pmd-msc]'), 40)
check('D 狀態欄點「未達成」也是先確認', !!one('[data-pmd-confirm="MS-A-3"]'))
await click(one('[data-pmd-ms-ok]'), 40)
check('D 確認：已達成＋狀態紀錄', MS('MS-A-3')?.state === 'done' && db().chatMessages.some((m) => m.type === 'status' && (m.meta as Row)?.ref === 'MS-A-3'))
await click(msRow('柏翰案驗收到期'), 40)
check('D 推導的里程碑：名稱、期限不能改（沒有輸入框），可以標記達成', !one('[data-pmd-ms-side] [data-pmd-f="title"]') && !one('[data-pmd-ms-side] [data-pmd-f="dueOn"]') && !!one('[data-pmd-ms-done]') && !one('[data-pmd-ms-del]'))
await click(one('[data-pmd-ms-done]'), 40)
const conf2 = text(one('[data-pmd-confirm]'))
check('D 有獎金的里程碑：計入負責人的里程碑獎金（系統試算 3,400）、逾期清單一句', /計入 Lily 的里程碑獎金（系統試算 3,400）/.test(conf2), conf2)
await click(one('[data-pmd-ms-ok]'), 40)
check('D 推導的里程碑可以標為已達成（伺服器只擋名稱與日期）', MS('MS-E3')?.state === 'done')
await click(msRow('M01 帳號盤點')?.querySelector('[data-pmd-msc]'), 40)
check('D 已達成改回：走狀態小視窗（要寫理由）', !!one('#pmPopWrap.on') && !!one('#pmPopReason'))
await click(one('#pmPop .btn:not(.pri)'))
// 舊抽屜（工作子視圖、其他模組還在用）讀得懂勾過的子任務
await sub('看板 · 表格 · 日曆')
const legacyOpen = all('#inner [onclick], #inner .row, #inner .kb-card, #inner tr').find((el) => text(el).includes('彙整導入後 30 日成效數據'))
await click(legacyOpen, 40)
check('D 舊抽屜也看得懂勾完成的子任務（不會出現 [object Object]）', /整理問卷（已完成）/.test(text(one('#drBody'))) && !/object Object/.test(text(one('#drBody'))), text(one('#drBody')).slice(0, 160))
await key(one('#drawer'), 'Escape')
// 資料不遺失：換分頁再回來，剛才的修改都還在
await tab('overview')
await tab('plan')
check('D 換分頁再回來：改過的資料都在（階段名稱、里程碑、子任務、自訂欄位刪除）', PH('PH-A-4')?.label === '內部驗收' && MS('MS-A-3')?.state === 'done' && (ISS('ISS-PM-1')?.sub as unknown[])?.length === 1 && db().milestones.some((m) => m.title === 'M04 結案報告'))
r.workbench.navigate('project', 1)
await tick(60)
check('D 舊深連結 nav(project,1)「工作」：退回計劃樹狀表，不空白、不報錯', /計劃/.test(text(one('#tabs .tab.on'))) && !!one('[data-pmd-tree]') && text(one('.gs-hr .pm-subnav button.on')) === '樹狀表')
check('D 全程沒有 runtime 錯誤（負責人）', r.errors.length === 0, r.errors.slice(0, 3))
r.workbench.destroy()

/* E. 成員視角 -------------------------------------------------------- */
// Lily 不帶也不參與 K；柏翰改成戴宇星帶、Lily 只「檢視」，M03 有獎金。
r = await mount('lily', (data) => {
  for (const p of data.projects as Row[]) if (p.id === A) Object.assign(p, { owner: 'yz', members: { lily: 'view' } })
  for (const i of data.issues as Row[]) if (i.p === A && i.owner === 'lily') i.owner = 'yz'
})
win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
r.workbench.navigate('project', 0)
await tick(40)
// 第 11 輪（P-20）：成員的左樹只列參與的專案，K 沒有入口（新斷言）；原本的守門斷言照舊，改從 ⌘K 進 K。
check('E 不參與的專案：左樹沒有入口（P-20）', !one(`.pm-tree [data-pm-tree-proj="${K}"]`))
{
  const docu = r.root.ownerDocument
  ;(docu.activeElement as HTMLElement | null)?.blur?.()
  docu.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }))
  await tick(40)
  const input = one('#cmdkInput') as HTMLInputElement | null
  if (input) { input.value = '會計 SSOT'; input.dispatchEvent(new win.Event('input', { bubbles: true })) }
  await tick(40)
  ;(input || docu).dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  await tick(80)
}
check('E ⌘K 還是進得到 K（深連結）', /會計 SSOT/.test(text(one('.pm-ph'))), text(one('.pm-ph')).slice(0, 80))
// assert-change: 第 26 輪補缺 26h 畫面驗證——毛利格不再只放「—」與 hover：改成看得到的「限參與者」鎖；仍驗沒有數字、沒有「系統試算」、title 仍寫限參與者（更嚴）
check('E 不參與的專案：毛利寫出「限參與者」鎖、沒有數字、不在 DOM', /限參與者/.test(text(one('[data-pmd-num="gross"] [data-pmd-num-lock]'))) && !/\d/.test(text(one('[data-pmd-num="gross"]'))) && !/系統試算/.test(text(one('[data-pmd-num="gross"]'))) && /限參與者/.test(one('[data-pmd-num="gross"]')?.getAttribute('title') || ''))
check('E 不參與的專案：看不到備註段、沒有「備註」分段', !one('[data-pmd-notes]') && !all('.pmd-insp .pm-side-seg button').some((b) => text(b) === '備註'))
check('E 不是 Owner：標題列沒有「成員」', !all('.pm-ph-act button').some((b) => text(b) === '成員'))
await click(one(`.pm-tree [data-pm-tree-proj="${A}"]`), 60)
await tab('plan')
// assert-change: 第 26 輪補缺 26h 畫面驗證——檢視成員的權限說明改成照實際做得到的寫（「檢視」：看得到、可以標完成與寫備註，不能新增或調整），取代籠統的「你目前只能看」；輸入框仍不得出現
check('E 只「檢視」：階段檢查器沒有輸入框、說明照「檢視」寫（不能新增或調整）', !!one('[data-pmd-stage]') && !one('[data-pmd-stage] input,[data-pmd-stage] select') && /「檢視」/.test(text(one('[data-pmd-stage] .pmd-perm'))) && /不能新增或調整/.test(text(one('[data-pmd-stage] .pmd-perm'))) && !/參與這個專案的人/.test(text(one('[data-pmd-stage] .pmd-perm'))))
await tab('tasks')
await click(all('.ssot-filters .ssot-fc').find((b) => /^全部/.test(text(b))))
await click(all('[data-ssot-tbl="pmTk"] tr.ssot-r').find((x) => text(x).includes('成效報告初稿')), 40)
await click(all('.pm-side-seg button').find((b) => text(b) === '檢查器'), 40)
check('E 沒有刪除權限（不是 Owner、負責人、專案負責人）：看不到「刪除這個任務」', !!one('[data-pmd-issue="GWS-018"]') && !one('[data-pmd-del]'))
check('E 別人的任務：檢查器只能看（沒有輸入框、說明誰能改）', !!one('[data-pmd-issue="GWS-018"]') && !one('[data-pmd-issue] .pmd-title-in') && !one('[data-pmd-issue] [data-pmd-f]') && /只能看與留言/.test(text(one('.pmd-ifoot'))))
await tab('plan')
await sub('里程碑')
await click(all('[data-ssot-tbl="pmdMs"] tr.ssot-r').find((x) => text(x).includes('柏翰案驗收到期')), 40)
await click(one('[data-pmd-ms-done]'), 40)
const html = r.root.innerHTML
// assert-change: Owner #79：連有沒有獎金都不透露——沒權限的人一律看到「里程碑獎金只有本人與負責人看得到」（不說是否計入獎金）
check('E 獎金金額只給負責人與本人：成員看到說明、金額不在 DOM／屬性裡', /里程碑獎金只有本人與負責人看得到/.test(text(one('[data-pmd-confirm]'))) && !/計入|沒有設定獎金/.test(text(one('[data-pmd-confirm]'))) && !html.includes('3,400') && !html.includes('3400'))
check('E 參與（檢視）的人可以標記里程碑（Owner 決定：獎金只是參考）', !!one('[data-pmd-ms-ok]'))
check('E 全程沒有 runtime 錯誤（成員）', r.errors.length === 0, r.errors.slice(0, 3))
r.workbench.destroy()

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
