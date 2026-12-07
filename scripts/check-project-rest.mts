/**
 * 新版介面第 11 輪（PLN-077 · docx 第 7 章 P-02～P-05、P-14～P-17、P-20、P-21）。
 *
 *   npx tsx scripts/check-project-rest.mts
 *   npx tsx scripts/check-project-rest.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點（示範資料）：
 *   A. P-02 新專案＝總表草稿列＋右側新建檢查器（不開視窗）；建立後同一個檢查器是編輯狀態；專案內「編輯」＝總覽檢查器
 *   B. P-03 成員與權限：等級 chip 只負責人可點、小浮層、寫 projects.members、「成員能做什麼」表即時更新
 *   C. P-04 承諾：專案模組裡一張表、篩選、月格、檢查器、補一筆履行紀錄
 *   D. P-05 文件庫：跨專案、篩選、全文搜尋（檔名、內容）；成員只搜得到看得到的檔（不在 DOM、片段、計數）
 *   E. P-14 Evidence Repo：結構表、06_retro 缺紅字、結案檢查、凍結灰、待歸檔
 *   F. P-15 會議：表＋篩選、從摘要起草結論（草稿不寫入，採用才寫）、待辦 Enter 擋注音、新增會議＝檢查器新建
 *   G. P-16 聊天：左樹頻道、hover 工具列（轉任務／加備註／開議題）、頻道就地改名
 *   H. P-17 議題串：議題表、提醒、收尾五欄草稿、缺欄不收、收尾寫決策帳本
 *   I. P-20 成員總表＋我的待處理；P-20-b 成員財務只標來源、獎金比例鎖起來
 *   J. P-21 新專案設定清單、連結雲端資料夾、就地寫下一步、AI 起頭建議（依日誌原文）採用才寫
 *   K. 伺服器：全文搜尋先過 canSeeAsset 再算片段與筆數（純函式＋靜態）
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { mountAll } from './operating-runtime-harness'
import { escapeLike, librarySnippet, normalizeLibraryQuery, toLibraryHits } from '../src/lib/ui-data/yuanzhan/library-search'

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
type DBish = Record<string, Array<Row & { id: string }>>
type Mounted = { root: HTMLElement; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): DBish } }

const A = 'PRJ-2026-004' // 柏翰（Lily 帶領）
const L = 'PRJ-2026-007' // AI landoffice SSOT
const K = 'PRJ-2026-011' // 會計 SSOT（剛建的商機）

async function mount(me: 'yz' | 'lily', tweak?: (data: Record<string, unknown>) => void) {
  const r = (await mountAll(
    'showcase',
    runtimePath,
    (state) => {
      const data = state.data as Record<string, unknown>
      data.me = me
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
const all = (sel: string) => Array.from(r.root.querySelectorAll(sel)) as HTMLElement[]
const one = (sel: string) => r.root.querySelector(sel) as HTMLElement | null
const click = async (el: Element | null | undefined, ms = 30) => {
  ;(el as HTMLElement | null)?.click()
  await tick(ms)
}
const type = async (el: Element | null | undefined, v: string, ev = 'input') => {
  if (!el) return
  ;(el as HTMLInputElement).value = v
  el.dispatchEvent(new win.Event(ev, { bubbles: true }))
  await tick(40)
}
const keydown = async (el: Element | null | undefined, k: string, extra: Record<string, unknown> = {}) => {
  el?.dispatchEvent(new win.KeyboardEvent('keydown', { key: k, bubbles: true, ...extra }))
  await tick(40)
}
const formOpen = () => !!one('#formModalWrap')?.classList.contains('on')
const formCancel = async () => {
  const w = one('#formModalWrap')
  const b = w ? Array.from(w.querySelectorAll('button')).find((x) => text(x) === '取消') : null
  await click(b, 60)
}
const toIndex = async () => {
  r.workbench.navigate('project', 0)
  await tick(40)
  await click(one('.pm-tree [data-pm-tree="index"]'), 60)
}
const openP = async (pid: string) => {
  await toIndex()
  await click(one(`.pm-tree [data-pm-tree-proj="${pid}"]`), 60)
}
const tab = async (k: string) => click(one(`.pm-tree [data-pm-tree-tab="${k}"]`), 60)
// assert-change: 第 33 輪外殼把頁內視圖列（.pm-subnav）搬到右上 .gs-hr；同一組按鈕、同一個行為，兩個位置都認
const SUBNAV = '.gs-hr .pm-subnav button, .pmd-top .pm-subnav button'
const rowOf = (tbl: string, t: string) => all(`[data-ssot-tbl="${tbl}"] tr.ssot-r`).find((tr) => text(tr).includes(t))
const proj = (id: string) => (db().projects.find((p) => p.id === id) || {}) as Row

/* A. P-02 新增／編輯專案 ----------------------------------------------- */
await toIndex()
const before = db().projects.length
await click(all('.pm-mt-acts .btn.pri').find((b) => /新專案/.test(text(b))), 60)
check('A 新專案不開視窗（沒有 formModal）', !formOpen())
check('A 總表最上面插一列草稿並選取', !!one('tr[data-pmr-draft].on') && /新專案（草稿）/.test(text(one('tr[data-pmr-draft]'))))
const ed = one('[data-pmr-editor="new"]')
check('A 右側新建檢查器：基本（名稱、客戶、對齊目標、類型、負責人、狀態）、下一步與重要度', !!ed && ['專案名稱', '客戶', '對齊目標', '專案類型', '負責人', '狀態', '下一步', '重要度'].every((k) => text(ed).includes(k)), text(ed).slice(0, 200))
check('A 類型四個 chip，hover 有獎金規則', all('[data-pmr-type]').length === 4 && /上限 25%/.test(one('[data-pmr-type="行銷服務型"]')?.getAttribute('title') || ''))
check('A 負責人看得到「只有負責人看得到」段：獎金比例、上限、成本預算（沒有資料）', !!one('[data-pmr-owner-only]') && /獎金比例 %.*獎金上限 %.*成本預算/.test(text(one('[data-pmr-owner-only]'))) && /沒有資料/.test(one('[data-pmr-owner-only] input[aria-label="成本預算"]')?.getAttribute('placeholder') || ''))
check('A 底部：用範本初始化期與階段、取消、建立', !!one('[data-pmr-init]') && !!one('[data-pmr-cancel]') && !!one('[data-pmr-create]'))
await click(one('[data-pmr-create]'), 60)
check('A 名稱空白不建立', db().projects.length === before && /專案名稱/.test(text(one('#toasts'))))
await type(one('#pmrName'), '測試新案 · 第 11 輪')
await type(one('[data-pmr-editor="new"] input[aria-label="客戶"]'), '測試客戶')
await click(one('[data-pmr-type="產品交付型"]'), 40)
check('A 草稿列跟著名稱與類型（不送伺服器）', db().projects.length === before && one('[data-pmr-type="產品交付型"]')?.getAttribute('aria-checked') === 'true')
await click(one('[data-pmr-create]'), 80)
const created = db().projects.find((p) => p.t === '測試新案 · 第 11 輪') as Row | undefined
check('A 建立：專案多一筆，類型與客戶都在', db().projects.length === before + 1 && created?.type === '產品交付型' && created?.client === '測試客戶', created)
check('A 建立後同一個檢查器變成編輯狀態', !!one(`[data-pmr-editor="${created?.id}"]`) && !one('tr[data-pmr-draft]'))
await type(one(`[data-pmr-editor="${created?.id}"] input[aria-label="客戶"]`), '改過的客戶', 'change')
check('A 編輯狀態就地改、自動保存', proj(String(created?.id)).client === '改過的客戶')
await openP(L)
await click(all('.pm-ph-act .btn').find((b) => /編輯/.test(text(b))), 60)
check('A 專案標題列「編輯」＝總覽右側檢查器的編輯狀態（不開視窗）', !formOpen() && !!one(`.pmd-insp [data-pmr-editor="${L}"]`) && pmrNot(one('.pmd-insp'), '成員與權限'))
function pmrNot(el: Element | null, t: string) {
  return !!el && !text(el).includes(t)
}
await click(one('[data-pmr-edit-close]'), 40)

/* B. P-03 成員與權限 ---------------------------------------------------- */
check('B 總覽檢查器有「成員與權限」段，第二行是為什麼參與', /成員與權限/.test(text(one('[data-pmr-members]'))) && /可以全部調整/.test(text(one('[data-pmr-members]'))))
check('B 「成員」那一行換成成員段（不重複）', !/<dt>成員<\/dt>/.test(one('.pmd-insp')?.innerHTML || ''))
await click(one('[data-pmr-add]'), 40)
check('B 「加入」打開小浮層：自動／檢視／編輯／不參與＋只收負責人送的', !!one('[data-pmr-pop="lily"]') && /檢視.*編輯.*不參與/.test(text(one('[data-pmr-pop="lily"]'))) && /伺服器同樣只收負責人送的/.test(text(one('[data-pmr-pop="lily"]'))))
check('B 選了就打開「成員能做什麼」表', !!one('[data-pmr-perm]'))
await click(one('[data-pmr-pop="lily"] [data-pmr-level="edit"]'), 60)
check('B 選「編輯」：寫進 projects.members', (proj(L).members as Row)?.lily === 'edit', proj(L).members)
check('B 表格即時更新：Lily · 編輯 的雲端資料夾＝可以整理、獎金比例＝只有負責人', /可以整理/.test(text(one('[data-pmr-cell="lily:cloud"]'))) && /只有負責人/.test(text(one('[data-pmr-cell="lily:bonus"]'))) && /SSOT-13/.test(one('[data-pmr-cell="lily:cloud"]')?.getAttribute('title') || ''))
await click(one('[data-pmr-lv="lily"]'), 40)
await click(one('[data-pmr-pop="lily"] [data-pmr-level="view"]'), 60)
check('B 改成「檢視」：雲端資料夾＝看得到', (proj(L).members as Row)?.lily === 'view' && /看得到/.test(text(one('[data-pmr-cell="lily:cloud"]'))))
await click(one('[data-pmr-lv="lily"]'), 40)
await click(one('[data-pmr-pop="lily"] [data-pmr-level="none"]'), 60)
check('B 改成「不參與」：從成員清單與表格拿掉', !(proj(L).members as Row)?.lily && !one('[data-pmr-member="lily"]') && !one('[data-pmr-cell="lily:cloud"]'))
await openP(A)
check('B 帶領人的等級不可點（只顯示）', !!one('[data-pmr-member="lily"]') && !one('[data-pmr-lv="lily"]'))

/* C. P-04 承諾 ---------------------------------------------------------- */
await click(one('.pm-tree [data-pm-tree="commit"]'), 60)
check('C 左樹「承諾」留在專案模組（不跳到承諾模組）', !!one('.pmr-cm') && /我們答應了什麼、有沒有做到/.test(text(one('.pmr-cm'))))
const cmChips = all('.pmr-cm .ssot-filters .ssot-fc').map(text)
check('C 篩選：全部／內部／外部／這個月要履行／未建立承諾', ['全部', '內部', '外部', '這個月要履行', '未建立承諾'].every((k) => cmChips.some((c) => c.startsWith(k))), cmChips)
check('C 表格欄位：條文、對象、節奏、6–9 月履行、狀態', all('[data-ssot-tbl="pmrCm"] thead th').map(text).join('|').includes('條文') && /6–9 月履行/.test(text(one('[data-ssot-tbl="pmrCm"] thead'))))
check('C 文件分組列', /內部 · Lily 部分工時勞動契約 v1/.test(text(one('[data-ssot-tbl="pmrCm"]'))))
check('C 月格色塊（有未履行紅、hover 紀錄數）', !!one('.pmr-months i.bad') && /筆/.test(one('.pmr-months i.ok')?.getAttribute('title') || ''))
check('C 預設選到有未履行的那條：檢查器有條文全文、履行證據', /cowork/.test(text(one('[data-pmr-cm-insp]'))) && /履行證據/.test(text(one('[data-pmr-evidence]'))) && /有未履行/.test(text(one('[data-pmr-cm-insp]'))))
await click(one('[data-pmr-addlog]'), 60)
check('C 補一筆履行紀錄＝既有的補 log 表單', formOpen() && /補 log|月度回顧/.test(text(one('#formModalWrap'))))
await formCancel()
await click(all('.pmr-cm .ssot-filters .ssot-fc').find((b) => /^未建立承諾/.test(text(b))), 40)
check('C 「未建立承諾」只列沒有承諾的條文，檢查器可以從條文建立', all('[data-ssot-tbl="pmrCm"] tr.ssot-r').every((tr) => /未建立/.test(text(tr))) && !!one('[data-pmr-mkcommit]'))

/* D. P-05 文件庫 -------------------------------------------------------- */
await click(one('.pm-tree [data-pm-tree="files"]'), 60)
check('D 左樹「文件庫」＝跨專案一張表（不是空抽屜）', !!one('.pmr-lib') && all('[data-ssot-tbl="pmrLib"] tr.ssot-r').length >= 5)
const libChips = all('.pmr-lib .ssot-filters .ssot-fc').map(text)
check('D 篩選：全部／確認文件／合約／會議／我上傳的＋專案＋搜尋', ['全部', '確認文件', '合約', '會議', '我上傳的'].every((k) => libChips.some((c) => c.startsWith(k))) && /專案/.test(text(one('.pmr-lib .ssot-filters'))) && /內容或 AI 名稱/.test(one('[data-ssot-search="pmrLib"]')?.getAttribute('placeholder') || ''), libChips)
check('D 欄位：名稱、專案、類型、版本、來源', all('[data-ssot-tbl="pmrLib"] thead th').map(text).filter(Boolean).join('|') === '名稱|專案|類型|版本|來源', all('[data-ssot-tbl="pmrLib"] thead th').map(text))
await type(one('[data-ssot-search="pmrLib"]'), '依部門')
const hits = all('[data-ssot-tbl="pmrLib"] tr.ssot-r')
check('D 全文搜尋找得到內容（摘要裡的句子），列上顯示內容片段', hits.length === 1 && /驗收前確認_摘要/.test(text(hits[0])) && /內容：.*依部門/.test(text(hits[0])), hits.map(text))
await type(one('[data-ssot-search="pmrLib"]'), '組織圖')
check('D 搜尋檔名', all('[data-ssot-tbl="pmrLib"] tr.ssot-r').some((tr) => /客戶提供_組織圖/.test(text(tr))))
await click(all('[data-ssot-tbl="pmrLib"] tr.ssot-r')[0]?.querySelector('td'), 60)
check('D 右側預覽：預覽｜資訊｜AI（沒有備註）', !!one('[data-pmr-lib-side]') && all('[data-pmr-lib-side] .pmf-seg button').map(text).join('|') === '預覽|資訊|AI', all('[data-pmr-lib-side] .pmf-seg button').map(text))
await type(one('[data-ssot-search="pmrLib"]'), '')
check('D 視圖列 表格｜縮圖（照 after）', all('[data-pmr-lib-view]').map(text).join('|') === '表格|縮圖')
await click(one('[data-pmr-lib-view="grid"]'), 40)
check('D 縮圖：同一批檔案變格狀，點了開預覽', all('[data-pmr-tile]').length === all('[data-pmr-tile]').length && all('[data-pmr-tile]').length >= 5)
await click(one('[data-pmr-tile]'), 50)
check('D 縮圖點了開右側預覽', !!one('[data-pmr-lib-side]'))
await click(one('[data-pmr-lib-view="table"]'), 40)

/* E. P-14 Evidence ------------------------------------------------------ */
await openP(A)
await tab('drive')
await click(one('[data-pmf-node="evidence"]'), 60)
check('E 結構表：README、CHANGELOG、01～06', ['readme', 'changelog', '01_contract', '06_retro'].every((k) => !!one(`[data-pmt-ev="${k}"]`)))
check('E 06_retro 缺：紅字「還沒寫」＋缺', one('[data-pmt-ev="06_retro"]')?.classList.contains('pmt-miss') && /還沒寫.*缺/.test(text(one('[data-pmt-ev="06_retro"]'))))
check('E 右側結案檢查 4 / 5、凍結按鈕灰的', /結案檢查 4 \/ 5/.test(text(one('[data-pmt-ev-side]'))) && (one('[data-pmt-freeze]') as HTMLButtonElement)?.disabled === true && /還有 1 項未通過/.test(text(one('[data-pmt-freeze]'))))
check('E 待歸檔：一鍵歸檔', all('[data-pmt-archive]').length >= 1)
check('E 視圖列 結構｜版本、版本一行', all('[data-pmt-ev-view]').map(text).join('|') === '結構|版本' && /v0\.1.*v0\.9/.test(text(one('[data-pmt-ver]'))))
await click(one('[data-pmt-fix]'), 60)
check('E 「寫結案回顧」開表單', formOpen() && /結案回顧/.test(text(one('#formModalWrap'))))
await formCancel()
const pend = (db().repos as unknown as Record<string, { pending: Row[] }>)?.[A]?.pending?.length ?? -1
await click(one('[data-pmt-archive]'), 60)
check('E 歸檔：待歸檔少一筆', ((db().repos as unknown as Record<string, { pending: Row[] }>)?.[A]?.pending?.length ?? -1) === pend - 1, pend)

/* F. P-15 會議 ---------------------------------------------------------- */
await tab('meeting')
check('F 會議一張表：日期、會議、參與者、四件套、結論、待辦', all('[data-ssot-tbl="pmtMt"] thead th').map(text).filter(Boolean).join('|') === '日期|會議|參與者|四件套|結論|待辦', all('[data-ssot-tbl="pmtMt"] thead th').map(text))
const mtChips = all('.pmt-mt .ssot-filters .ssot-fc').map(text)
check('F 篩選：全部／缺結論／四件套不齊／有未完成待辦（含計數）', ['全部', '缺結論', '四件套不齊', '有未完成待辦'].every((k) => mtChips.some((c) => c.startsWith(k))), mtChips)
check('F 缺結論紅字', !!one('[data-pmt-norecap]'))
check('F 視圖列 表格｜時間軸（照 after）', all(SUBNAV).map(text).join('|') === '表格|時間軸', all(SUBNAV).map(text))
await click(all(SUBNAV).find((b) => text(b) === '時間軸'), 50)
check('F 時間軸：同一批會議排在一條線上（缺結論、有結論標示）', all('[data-pmt-tl]').length >= 3 && /缺結論/.test(text(one('[data-pmt-timeline]'))))
await click(all(SUBNAV).find((b) => text(b) === '表格'), 50)
await click(rowOf('pmtMt', '驗收前確認')?.querySelector('td'), 60)
check('F 右側 會議｜四件套｜待辦', all('[data-pmt-mt-insp] .pmr-seg button').map(text).join('|').startsWith('會議|四件套|待辦'))
const occ = () => (db().occasions.find((o) => o.id === 'OC-PM-2') || {}) as Row
await click(one('[data-pmt-draft]'), 60)
check('F 示範站沒有 AI：退回規則草稿並標明', one('[data-pmt-draft-src]')?.getAttribute('data-pmt-draft-src') === 'rule' && /AI 沒接上/.test(one('[data-pmt-draft-src]')?.getAttribute('title') || ''))
check('F 從摘要起草結論：紫色草稿，還沒寫入', /依部門分 5 群/.test(text(one('[data-pmt-draft-box]'))) && !occ().recap && /20260908_驗收前確認_摘要/.test(one('[data-pmt-draft-box]')?.getAttribute('title') || ''))
await click(one('[data-pmt-reject]'), 40)
check('F 「不要」不寫入', !occ().recap && !one('[data-pmt-draft-box]'))
await click(one('[data-pmt-draft]'), 40)
await click(one('[data-pmt-adopt]'), 60)
check('F 「採用」才寫入結論', /依部門分 5 群/.test(String(occ().recap || '')))
await click(all('[data-pmt-mt-insp] .pmr-seg button').find((b) => /^四件套/.test(text(b))), 40)
check('F 四件套四格，缺的「拖檔到這格」', all('[data-pmt-kit-i]').length === 4 && all('.pmt-kit-drop').length === 3)
await click(all('[data-pmt-mt-insp] .pmr-seg button').find((b) => /^待辦/.test(text(b))), 40)
const todoIn = one('#pmMtTodo')
const nTodo = ((occ().prep as Row[]) || []).length
;(todoIn as HTMLInputElement).value = '寄問卷'
await keydown(todoIn, 'Enter', { isComposing: true })
check('F 注音組字中的 Enter 不新增', ((occ().prep as Row[]) || []).length === nTodo)
;(one('#pmMtTodo') as HTMLInputElement).value = '寄問卷'
await keydown(one('#pmMtTodo'), 'Enter')
check('F Enter 新增會議待辦', ((occ().prep as Row[]) || []).length === nTodo + 1)
check('F 待辦可以轉任務', !!one('[data-pmt-promote]'))
const nOcc = db().occasions.length
await click(one('[data-pmt-mt-new]'), 40)
check('F 新增會議＝檢查器新建狀態（不開視窗）', !!one('[data-pmt-mt-newform]') && !formOpen())
await type(one('#pmtMtTitle'), '期中檢視')
await click(one('[data-pmt-mt-create]'), 60)
check('F 建立會議', db().occasions.length === nOcc + 1 && db().occasions.some((o) => o.title === '期中檢視' && o.projectId === A))

/* G. P-16 聊天 ---------------------------------------------------------- */
await tab('chat')
check('G 左樹「對話」下列頻道與 LINE 群（唯讀）', all('[data-pmt-ch]').length >= 2 && /LINE 群（唯讀）/.test(text(one('.pmt-ch-tree'))))
check('G 訊息 hover 工具列：轉任務、加備註、開議題', !!one('[data-pmt-promote-msg]') && !!one('[data-pmt-note-msg]') && !!one('[data-pmt-thread-msg]'))
check('G 視圖列 訊息｜檔案｜議題', all(SUBNAV).map(text).join('|') === '訊息|檔案|議題', all(SUBNAV).map(text))
check('G 右側 頻道｜附件｜AI；主頻道不能封存', all('[data-pmt-ch-side] .pmr-seg button').map(text).join('|') === '頻道|附件|AI' && /主頻道（不能封存）/.test(text(one('[data-pmt-ch-side]'))))
await type(one('[data-pmt-ch-side] input[aria-label="頻道名稱"]'), '專案主頻道（改）', 'change')
check('G 頻道名稱就地改', db().chatChannels.some((c) => c.name === '專案主頻道（改）'))
const notesBefore = (db().objectComments || []).length
await click(one('[data-pmt-note-msg]'), 60)
check('G 加備註：專案備註多一則（引用訊息）', (db().objectComments || []).length === notesBefore + 1)
await click(all(SUBNAV).find((b) => text(b) === '檔案'), 50)
check('G 「檔案」視圖：對話裡的附件一張表', /客戶提供_組織圖/.test(text(one('[data-pmt-ch-files]'))))
await click(all(SUBNAV).find((b) => text(b) === '訊息'), 50)
const thBefore = (db().threads || []).length
await click(one('[data-pmt-thread-msg]'), 60)
check('G 開議題：議題多一列，跳到議題視圖', (db().threads || []).length === thBefore + 1 && !!one('[data-ssot-tbl="pmtTh"]'))

/* H. P-17 議題串 -------------------------------------------------------- */
await click(rowOf('pmtTh', '導入設定討論')?.querySelector('td'), 60)
check('H 議題表：狀態、訊息、檔案、最後、提醒「有結論未回寫」', /有結論未回寫/.test(text(rowOf('pmtTh', '導入設定討論'))) && all('[data-ssot-tbl="pmtTh"] thead th').map(text).filter(Boolean).join('|') === '議題|狀態|訊息|檔案|最後|提醒')
check('H 右側 議題｜收尾｜AI，收尾有五欄', all('[data-pmt-th-side] .pmr-seg button').map(text).join('|') === '議題|收尾|AI' && all('[data-pmt-cf]').length === 5)
check('H 五欄先放草稿（紫色星號、hover 引用原話）', !!one('[data-pmt-cf="q"].ai') && /原話：/.test(one('[data-pmt-cf="q"]')?.getAttribute('title') || '') && /Evidence 03_delivery/.test((one('[data-pmt-cf="files"] input') as HTMLInputElement)?.value || ''))
const th3 = () => ((db().threads || []).find((t) => t.id === 'TH3') || {}) as Row
for (const k of ['q', 'dec', 'why', 'files', 'next']) await type(one(`[data-pmt-cf="${k}"] input`), '')
await click(one('[data-pmt-close]'), 60)
check('H 缺欄不收尾', !th3().closed && /還沒填/.test(text(one('#toasts'))))
await type(one('[data-pmt-cf="q"] input'), '28 個帳號的群組怎麼分')
await type(one('[data-pmt-cf="dec"] input'), '依部門分 5 群')
await type(one('[data-pmt-cf="why"] input'), '對應客戶組織圖')
await type(one('[data-pmt-cf="files"] input'), '3 個 → Evidence 03_delivery')
await type(one('[data-pmt-cf="next"] input'), '把群組寫進驗收報告')
const decs = (db().decisions || []).length
await click(one('[data-pmt-close]'), 60)
check('H 收尾並寫入決策帳本：議題 closed、決策 +1', th3().closed === true && (db().decisions || []).length === decs + 1 && (th3().close as Row)?.dec === '依部門分 5 群')
check('A～H 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
r.workbench.destroy()

/* I. P-20 成員視角（Lily） ---------------------------------------------- */
r = await mount('lily', (data) => {
  // 機密檔與別的專案的檔：成員不該看到
  const assets = (data.assets = (data.assets || []) as Row[])
  assets.push({ id: 'AST-SECRET-1', name: '別人的合約_機密.pdf', kind: 'pdf', status: 'ready', space: 'team', author: 'yz', projectId: 'PRJ-2026-009', text: '機密條款 依部門', bytes: 1, day: '2026-09-01', bornAt: 1 })
})
win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
await toIndex()
check('I 成員總表：我參與的專案、我的角色欄、沒有重要度與預算', /我參與的專案/.test(text(one('.pmr-mine'))) && !!one('[data-pmr-role]') && !all('.pmr-mine thead th').some((th) => /重要度|預算/.test(text(th))))
// assert-change: Owner #77 成員總表照 after 列出看得到的專案——原本驗「沒參與的不在表裡」，改驗沒參與的列在表裡但金額格是鎖、沒有數字
check('I 看得到的專案都列出（AI BA SSOT 在表裡），沒參與的金額格是鎖、沒有數字；參與的照常', !!rowOf('pmMtMine', 'AI BA SSOT') && !!rowOf('pmMtMine', '柏翰') && !!rowOf('pmMtMine', 'AI BA SSOT')?.querySelector('td[data-col="g20rev"] .masked') && !/\d/.test(text(rowOf('pmMtMine', 'AI BA SSOT')?.querySelector('td[data-col="g20rev"]'))) && !rowOf('pmMtMine', '柏翰')?.querySelector('td[data-col="g20rev"] .masked'))
// assert-change: Owner 2026-12-07（第 42 輪 P-01 照 after；第 49 輪盤點 P-b）：視圖切換由外殼搬到右上（與其他模組同一個位置），不再藏在頁內被隱藏的 .pmd-top；仍是 表格｜看板
check('I 成員總表視圖列 表格｜看板（照 after）', all('.gs-hr [data-pmm-view]').map(text).join('|') === '表格|看板')
await click(one('[data-pmm-view="board"]'), 50)
check('I 看板只放參與的專案', !!one('[data-pmm-board]') && !!one(`[data-pmm-card="${A}"]`) && !one('[data-pmm-card="PRJ-2026-009"]'))
await click(one('[data-pmm-view="table"]'), 50)
// assert-change: Owner #77 成員總表照 after 列出看得到的專案——說明改成實情：沒參與的只列名稱與狀態、金額格是鎖
check('I 一行鎖頭說明：沒有參與的只列名稱與狀態、金額伺服器不給', /沒有參與的專案只列名稱與狀態/.test(text(one('[data-pmr-lockline]'))) && /伺服器不給/.test(text(one('[data-pmr-lockline]'))))
check('I 左樹也只列參與的專案（AI BA SSOT 不在左樹）', !one('.pm-tree [data-pm-tree-proj="PRJ-2026-009"]') && !!one(`.pm-tree [data-pm-tree-proj="${A}"]`))
const todo = text(one('[data-pmr-mytodo]'))
check('I 右側「我的待處理」：被退回的（重新送審）、收件匣（歸檔）', /教育訓練簡報定稿/.test(todo) && /重新送審/.test(todo) && /收件匣/.test(todo) && /歸檔/.test(todo), todo.slice(0, 200))
await click(all('.pm-mt-acts .btn.pri').find((b) => /新專案/.test(text(b))), 60)
check('I 成員新建專案：沒有「只有負責人看得到」段（不在 DOM）', !!one('[data-pmr-editor="new"]') && !one('[data-pmr-owner-only]') && !r.root.innerHTML.includes('獎金比例 %'))
await click(one('[data-pmr-cancel]'), 40)
await click(one('.pm-tree [data-pm-tree="files"]'), 60)
const libHtml = r.root.innerHTML
check('I 成員的文件庫：看不到別的專案的檔（不在 DOM、title、片段）', !!one('.pmr-lib') && !libHtml.includes('別人的合約_機密') && !libHtml.includes('機密條款'))
await type(one('[data-ssot-search="pmrLib"]'), '機密')
check('I 成員搜「機密」：沒有結果、沒有計數洩漏', !all('[data-ssot-tbl="pmrLib"] tr.ssot-r').length && !r.root.innerHTML.includes('機密條款'))
check('I 成員看不到「承諾」（只給負責人）', !one('.pm-tree [data-pm-tree="commit"]'))
await openP(A)
await tab('finance')
const fin = text(one('[data-pmt-fin-table]'))
check('I P-20-b 成員財務：每列標來源、獎金等獎金單確認、比例與上限鎖起來', /未稅收入.*確認層/.test(fin) && /我的專案獎金.*等獎金單確認/.test(fin) && /只有負責人看得到.*FIN-10/.test(text(one('[data-pmt-fin="rate"]'))), fin)
check('I P-20-b 可分配毛利標「試算」、右側確認文件說明成員不能按確認', /試算/.test(text(one('[data-pmt-fin="gross"]'))) && /成員不能按「確認」/.test(text(one('[data-pmt-fin-side]'))))
await tab('overview')
check('I 成員看不到等級 chip 的可點狀態', !one('[data-pmr-lv]') && !one('[data-pmr-add]'))
check('I 全程沒有 runtime 錯誤（成員）', r.errors.length === 0, r.errors.slice(0, 3))
r.workbench.destroy()

/* I2. 只「檢視」的成員：沒有新增會議入口（伺服器同樣不收） ---------------- */
r = await mount('lily', (data) => {
  for (const p of data.projects as Row[]) if (p.id === A) Object.assign(p, { owner: 'yz', members: { lily: 'view' } })
  for (const i of data.issues as Row[]) if (i.p === A && i.owner === 'lily') i.owner = 'yz'
})
win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
await openP(A)
await tab('meeting')
check('I2 檢視等級：會議表看得到、沒有「新增會議」', !!one('[data-ssot-tbl="pmtMt"]') && !one('[data-pmt-mt-new]') && !one('[data-pmt-mt-newform]'))
check('I2 檢視等級：全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
r.workbench.destroy()

/* J. P-21 新專案設定 ---------------------------------------------------- */
r = await mount('yz')
win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
await openP(K)
check('J 新專案總覽：四件事一張表（寫下一步、用範本初始化、連結雲端資料夾、記第一場會議）', ['next', 'plan', 'drive', 'meeting'].every((k) => !!one(`[data-pmr-setup="${k}"]`)) && /連結雲端資料夾/.test(text(one('[data-pmr-setup-list]'))) && !/啟用專案硬碟/.test(text(one('[data-pmr-setup-list]'))))
check('J 還沒有的東西：任務、檔案、財務（沒有資料）', /任務.*檔案.*財務.*沒有資料/.test(text(one('[data-pmr-missing]'))))
check('J 右側 AI 起頭建議，依日誌原文、各有採用鈕', !!one('[data-pmr-start]') && all('[data-pmr-adopt]').length >= 1 && /日誌 .*週四會計 SSOT 要不要帶價格表/.test(one('[data-pmr-sug="next"]')?.getAttribute('title') || ''))
const kNext = () => String(proj(K).next || '')
check('J 建議還沒採用時不寫入', !kNext())
await click(one('[data-pmr-adopt="next"]'), 60)
check('J 採用才寫入下一步', /價格表/.test(kNext()), kNext())
await click(one('[data-pmr-setup-act="drive"]'), 40)
check('J 連結雲端資料夾：完整（含［共用］需負責人）／精簡', !!one('[data-pmr-drive="full"]') && !!one('[data-pmr-drive="min"]'))
await click(one('[data-pmr-drive="min"]'), 60)
check('J 連結後系統上傳一併啟用（ROOT＋收件匣）', db().folders.some((f) => f.projectId === K && f.kind === 'ROOT') && db().folders.some((f) => f.projectId === K && f.kind === 'INBOX'))
check('J 全程沒有 runtime 錯誤（P-21）', r.errors.length === 0, r.errors.slice(0, 3))
r.workbench.destroy()

/* K. 伺服器：全文搜尋 ----------------------------------------------------- */
const rows = [
  { refCode: 'AST-1', displayName: '啟動會議 摘要', originalName: '20260806_摘要.md', extractedText: '確認 28 個帳號分三批導入', kind: 'doc', projectRef: 'PRJ-1', folderId: null, origin: 'library', createdAt: new Date('2026-08-06') },
  { refCode: 'AST-2', displayName: '報價單_回簽', originalName: 'quote_v2_signed.pdf', extractedText: null, kind: 'pdf', projectRef: 'PRJ-1', folderId: null, origin: 'drive', createdAt: new Date('2026-08-02') },
]
check('K 片段只取命中前後一段', librarySnippet('前面很長的一段文字。確認 28 個帳號分三批導入，後面還有', '帳號') === '前面很長的一段文字。確認 28 個帳號分三批導入，後面還有' && librarySnippet('abc', 'zz') === '')
check('K 內容命中帶片段、檔名命中不帶', toLibraryHits(rows, '帳號')[0]?.field === 'content' && /帳號/.test(toLibraryHits(rows, '帳號')[0]?.snippet || '') && toLibraryHits(rows, 'quote')[0]?.field === 'original' && toLibraryHits(rows, 'quote')[0]?.snippet === '')
check('K 查詢字串正規化（空白、長度上限）', normalizeLibraryQuery('  a   b ') === 'a b' && normalizeLibraryQuery('x'.repeat(200)).length === 80)
const svc = fs.readFileSync('src/lib/services/project-library-search.service.ts', 'utf8')
const iSeat = svc.indexOf('canSeatReadAsset(row')
const iLevel = svc.indexOf('assetVisibleAtLevel(row')
const iHits = svc.indexOf('toLibraryHits(mapped')
check('K 服務：先過 canSeatReadAsset＋canSeeAsset（assetVisibleAtLevel），才產生片段與筆數', iSeat > 0 && iLevel > iSeat && iHits > iLevel && /total: hits\.length/.test(svc))
check('K 萬用字元跳脫：% _ \\ 變成字面', escapeLike('50%_a\\b') === '50\\%\\_a\\\\b', escapeLike('50%_a\\b'))
const iVis = svc.indexOf('await visibilityWhere(viewer')
const iTake = svc.indexOf('take: PAGE + 1')
check('K 權限條件進查詢本身（先篩再取）、分頁、跳脫萬用字元', iVis > 0 && iTake > iVis && /escapeLike\(q\)/.test(svc) && /skip: offset/.test(svc) && !/SCAN_MAX/.test(svc) && /sensitivity: null/.test(svc))
const route = fs.readFileSync('src/app/api/company/operating/drive/search/route.ts', 'utf8')
check('K 路由：登入→席位→資料來源→工作區；拒收 workspaceId；no-store；錯誤不帶查詢字串', /requireUser\(\)[\s\S]*resolveYuanzhanSeat[\s\S]*readOperatingDataSource[\s\S]*findOperatingWorkspaceId/.test(route) && /workspace_id_not_accepted/.test(route) && /no-store/.test(route) && !/error: .*\bq\b/.test(route))

const schema = fs.readFileSync('prisma/schema.prisma', 'utf8')
const cmds = fs.readFileSync('src/lib/services/operating-commands.service.ts', 'utf8')
const store = fs.readFileSync('src/lib/services/operating-store.service.ts', 'utf8')
check('K 會議時間有欄位：schema、migration（只加欄）、寫入（沒帶鍵不動）、store 回傳', /timeText\s+String\?\s+@map\("time_text"\)/.test(schema) && /ADD COLUMN "time_text" TEXT;/.test(fs.readFileSync('prisma/migrations/' + (fs.readdirSync('prisma/migrations').find((d) => d.endsWith('_project_meeting_time')) || 'missing') + '/migration.sql', 'utf8')) && /"at" in row \? \{ timeText/.test(cmds) && /at: row\.timeText/.test(store))
const rest = fs.readFileSync('src/components/yuanzhan/v5/pm-rest.source.js', 'utf8')
check('K AI 草稿走既有的物件 AI（不釘、新對話），沒有自己呼叫模型', /fetch\('\/api\/company\/operating\/ai\/objects'/.test(rest) && /pin: false, fresh: true/.test(rest) && !/anthropic|messages\.create/i.test(rest))

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
