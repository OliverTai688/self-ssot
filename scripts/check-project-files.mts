/**
 * 新版介面第 10 輪（PLN-077 · docx 第 7 章 P-11／P-12／P-13，並補 P-01／P-07／P-18 稽核差異）。
 *
 *   npx tsx scripts/check-project-files.mts
 *   npx tsx scripts/check-project-files.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點（示範資料）：
 *   A. P-11 雲端資料夾：檔案左樹（雲端資料夾／系統上傳／Evidence Repo／這個專案）、麵包屑、表格欄位與 R2 備份欄、
 *      篩選、搜尋、縮圖；右側檔案面板（原始檔名、等級可改、系統編號、R2 sha、處理紀錄）；封存→從封存搬回；資料夾面板
 *   B. P-12 預覽：右側加寬 預覽｜資訊｜備註｜AI、從 R2 讀取、縮放、↑↓ 換檔、Google 原生檔只在雲端、
 *      對文件留言（掛在專案、refs asset），草稿跟著檔案走（換檔不串寫）、AI 未接上
 *   C. P-13 收件匣：待整理、從哪來、建議放到（hover 理由）、全部照建議歸檔、客戶可見資料夾先確認（取消不動）
 *   D. P-07：關聯只列可能屬於這裡的（附理由）、掛上、AI 分段、看板／日曆、里程碑只顯示代號
 *   E. P-01：表格｜看板｜時間軸；#36 結案理由可略過
 *   F. P-18：串｜表格、# 關聯檔案、/ 叫 AI（AI 未接上）
 *   G. 成員視角：只「檢視」的人沒有整理按鈕、看不到機密檔；沒參與的專案看不到檔案
 *   H. 伺服器（靜態＋純函式）：unarchive、set_sensitivity 只給負責人與帶領人、預覽 BFF、歸檔到客戶可見先確認（409）、預覽抽內容
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { mountAll } from './operating-runtime-harness'
import { PREVIEW_MAX_BYTES, parseCsv, previewFromBytes, previewKind, readPreviewBody } from '../src/lib/drive/file-preview'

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
const K = 'PRJ-2026-011' // 會計 SSOT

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
const key = async (el: Element | null | undefined, k: string) => {
  el?.dispatchEvent(new win.KeyboardEvent('keydown', { key: k, bubbles: true }))
  await tick(40)
}
const type = async (el: Element | null | undefined, v: string) => {
  if (!el) return
  ;(el as HTMLTextAreaElement).value = v
  try {
    ;(el as HTMLTextAreaElement).setSelectionRange(v.length, v.length)
  } catch {
    /* 有些輸入框不支援 */
  }
  el.dispatchEvent(new win.Event('input', { bubbles: true }))
  await tick(40)
}
const openA = async () => {
  r.workbench.navigate('project', 0)
  await tick(40)
  await click(one(`.pm-tree [data-pm-tree-proj="${A}"]`), 60)
}
const tab = async (k: string) => click(one(`.pm-tree [data-pm-tree-tab="${k}"]`), 60)
const rowOf = (tbl: string, t: string) => all(`[data-ssot-tbl="${tbl}"] tr.ssot-r`).find((tr) => text(tr).includes(t))
const popPick = async (label: string) => click(all('#ssotPop .ssot-po').find((b) => text(b).startsWith(label)), 40)
// assert-change: 第 49b 輪 C-07 封存與「客戶看得到」的確認改成貼著按鈕的浮層（.gs-pop.if-confirm），不再開置中的 #modalWrap；按的仍是同一顆主按鈕／取消
const modalOk = async () => click(one('.gs-pop.if-confirm [data-if-ok]'), 60)
const modalCancel = async () => click(one('.gs-pop.if-confirm [data-if-cancel]'), 60)

/* A. P-11 雲端資料夾 ------------------------------------------------- */
await openA()
await tab('drive')
const tree = text(one('.pmf-tree'))
check('A 進到檔案，左樹換成檔案樹：‹ 專案、雲端資料夾、系統上傳、Evidence Repo、這個專案', !!one('[data-pmf-back]') && /檔案\s*雲端資料夾/.test(tree) && !!one('[data-pmf-node="system"]') && !!one('[data-pmf-node="evidence"]') && /這個專案/.test(tree) && !!one('.pmf-tree [data-pm-tree-tab="tasks"]'), tree.slice(0, 200))
check('A 雲端資料夾下面是實際資料夾（[共用] 有人像、_封存）', !!one('[data-pmf-folder="GD-shared"]')?.querySelector('svg') && !!one('[data-pmf-folder="GD-arc"]') && /\[共用\] 共用資料夾/.test(tree))
check('A 「雲端資料夾｜系統上傳」切換鈕拿掉（合進左樹）', !one('.pmc-switch'))
check('A 麵包屑：專案 › 柏翰 › 檔案 › 雲端資料夾 › 里程碑交付', /^專案\s*›\s*柏翰\s*›\s*檔案\s*›\s*雲端資料夾\s*›\s*里程碑交付/.test(text(one('.pmf-top .pmd-crumb'))), text(one('.pmf-top .pmd-crumb')))
check('A 右上 清單｜縮圖', all('[data-pmf-view]').map(text).join('|') === '清單|縮圖')
check('A 標題下一行：位置 · Google 雲端 · N 分鐘前同步 · 重新整理', /專案硬碟 › 里程碑交付 · Google 雲端 · 3 分鐘前同步/.test(text(one('.pmf-sub'))) && /重新整理/.test(text(one('.pmf-sub'))), text(one('.pmf-sub')))
check('A 右上 新增資料夾（次要）＋上傳（主）', /新增資料夾/.test(text(one('.pmf-head .pm-mt-acts'))) && /上傳/.test(text(one('.pmf-head .btn.pri'))))
const heads = all('[data-ssot-tbl="pmfCloud"] thead th').map(text).filter(Boolean)
check('A 檔案表欄位：名稱、類型、等級、修改、擁有者、R2 備份', heads.join('|') === '名稱|類型|等級|修改|擁有者|R2 備份', heads)
const cloudRows = () => all('[data-ssot-tbl="pmfCloud"] tr.ssot-r').map(text)
check('A 子資料夾在前，再來是檔案（7 列）', cloudRows().length === 7 && /20260815_M01_帳號盤點/.test(cloudRows()[0]) && /20260905_M02_全員導入/.test(cloudRows()[1]), cloudRows())
check('A 名稱＝AI 名稱＋原始檔名；等級；R2 備份三態', /M02 驗收簽收單\s*原始：scan_0905\.pdf.*機密.*已備份/.test(text(rowOf('pmfCloud', 'M02 驗收簽收單'))) && /只在雲端/.test(text(rowOf('pmfCloud', '教育訓練簡報'))) && /稍後同步/.test(text(rowOf('pmfCloud', '客戶回饋_0905'))))
check('A hover 列有 預覽／複製連結／更多', !!rowOf('pmfCloud', '導入現場照片')?.querySelector('.pmf-acts [aria-label="預覽"]') && !!rowOf('pmfCloud', '導入現場照片')?.querySelector('[aria-label="複製連結"]') && !!rowOf('pmfCloud', '導入現場照片')?.querySelector('[data-pmf-more]'))
const chipTexts = all('.ssot-filters .ssot-fc').map(text)
check('A 篩選：全部 7、圖片、PDF、文件、只在雲端 1', /^全部\s*7/.test(chipTexts[0]) && chipTexts.some((c) => /^只在雲端\s*1/.test(c)) && ['圖片', 'PDF', '文件'].every((k) => chipTexts.some((c) => c.startsWith(k))), chipTexts)
await click(all('.ssot-filters .ssot-fc').find((b) => /^只在雲端/.test(text(b))))
check('A 「只在雲端」只剩 Google 原生檔', cloudRows().length === 1 && /教育訓練簡報/.test(cloudRows()[0]), cloudRows())
await click(all('.ssot-filters .ssot-fc').find((b) => /^全部/.test(text(b))))
await type(one('[data-ssot-search="pmfCloud"]'), '盤點會議')
check('A 「在這個專案找」跨資料夾', cloudRows().length === 1 && /盤點會議摘要/.test(cloudRows()[0]), cloudRows())
await type(one('[data-ssot-search="pmfCloud"]'), '')
await click(one('[data-pmf-view="grid"]'))
check('A 縮圖視圖：同一批項目變成格狀', all('.pmf-tile').length === 7)
await click(one('[data-pmf-view="list"]'))
// 選到資料夾本身（沒選檔案）：右側有改名、搬移、封存
check('A 沒選檔案時右側是這個資料夾：改名、搬移、封存、沒有刪除', /里程碑交付/.test(text(one('.pmf-side h4'))) && /改名.*搬移.*封存/.test(text(one('.pmf-side .pmf-acts-row'))) && /沒有刪除/.test(text(one('.pmf-side'))) && !/刪除/.test(text(one('.pmf-side .pmf-acts-row'))))
await click(rowOf('pmfCloud', 'M02 驗收簽收單'))
const side = text(one('.pmf-side'))
check('A 右側檔案面板：預覽縮圖、原始檔名、等級、擁有者、系統編號、R2 備份與 sha、處理紀錄', !!one('[data-pmf-thumb]') && /原始檔名\s*scan_0905\.pdf/.test(side) && /等級\s*機密/.test(side) && /擁有者\s*戴宇星/.test(side) && /系統編號\s*AST-0912-118/.test(side) && /R2 備份\s*已備份 09-05 · sha 3f9c…/.test(side) && /處理紀錄\s*2 筆/.test(side), side)
check('A 右側分頁：檔案｜備註｜AI', all('.pmf-side .pmf-seg button').map(text).join('|') === '檔案|備註|AI')
await click(one('[data-pmf-hist]'))
check('A 處理紀錄展開', all('.pmf-hist li').length === 2)
await click(one('[data-pmf-level]'), 40)
check('A 等級可改（浮層：一般／內部／機密）', all('#ssotPop .ssot-po').map((b) => text(b.querySelector('.ssot-st'))).join('|') === '一般|內部|機密', all('#ssotPop .ssot-po').map(text))
await popPick('內部')
check('A 等級改成內部（示範站只改畫面）', /等級\s*內部/.test(text(one('.pmf-side'))))
await click(one('[data-pmf-archive]'), 40)
// assert-change: 第 49b 輪 C-07 確認從置中的 #modalWrap 改成貼著按鈕的浮層（.gs-pop.if-confirm）；同一句話照樣要出現，另外多驗沒有置中彈窗
check('A 封存先問一次（不會刪除），貼著按鈕、不是置中彈窗', /不會刪除/.test(text(one('.gs-pop.if-confirm'))) && !one('#modalWrap.on'), text(one('.gs-pop.if-confirm')))
await modalOk()
check('A 封存＝搬到 _封存', !rowOf('pmfCloud', 'M02 驗收簽收單') && /_封存/.test(text(one('#toasts'))))
await click(one('[data-pmf-folder="GD-arc"]'), 50)
check('A 進到 _封存：看得到剛封存的檔', !!rowOf('pmfCloud', 'M02 驗收簽收單'))
await click(rowOf('pmfCloud', 'M02 驗收簽收單'))
await click(one('[data-pmf-unarchive]'), 50)
await click(one('[data-pmf-folder="GD-ms"]'), 50)
check('A 從封存搬回原本的資料夾', !!rowOf('pmfCloud', 'M02 驗收簽收單'), cloudRows())
check('A 底部拖放區：先存 Google 雲端，再備份到 R2；共用資料夾先問', /先存 Google 雲端，再備份到 R2/.test(text(one('[data-pmf-drop]'))) && /共用資料夾會先問一次/.test(text(one('[data-pmf-drop]'))))

/* B. P-12 預覽 ------------------------------------------------------- */
await click(rowOf('pmfCloud', 'M02 驗收簽收單'))
await click(one('[data-pmf-thumb]'), 50)
check('B 預覽：右側加寬、分頁 預覽｜資訊｜備註｜AI', !!one('.pmf-side.wide') && all('.pmf-side.wide .pmf-seg button').map(text).join('|') === '預覽|資訊|備註|AI' && !!one('.ssot-split.pmf-prev'))
check('B 標題列「從 R2 讀取」、PDF 逐頁（縮圖列＋頁面）', !!one('[data-pmf-r2]') && !!one('[data-pmf-pv="pdf"]') && /客戶簽章/.test(text(one('[data-pmf-pv="pdf"]'))) && all('.pmf-pv-t').length === 2)
check('B 麵包屑多一段「預覽」，中間收成名稱＋R2 兩欄', /›\s*預覽$/.test(text(one('.pmf-top .pmd-crumb'))) && all('[data-ssot-tbl="pmfCloud"] thead th').map(text).join('|') === '名稱|R2')
await click(one('[data-pmf-zoom-in]'))
check('B 縮放 100% → 125%', text(one('[data-pmf-zoom]')) === '125%')
check('B 底部：在雲端開啟、下載、複製參考碼；原始檔名與等級', /在雲端開啟.*下載.*複製參考碼/.test(text(one('.pmf-pv-foot'))) && /原始檔名 scan_0905\.pdf · 內部/.test(text(one('.pmf-pv-foot'))), text(one('.pmf-pv-foot')))
await key(one('[data-ssot-tbl="pmfCloud"]'), 'ArrowDown')
check('B ↓ 換下一個檔案，預覽跟著換（導入現場照片 → 圖片）', !!one('[data-pmf-pv="image"]') && /導入現場照片/.test(text(one('.pmf-pv-h'))), text(one('.pmf-pv-h')))
check('B 圖片可以旋轉', !!one('[data-pmf-rot]'))
await key(one('[data-ssot-tbl="pmfCloud"]'), 'ArrowDown')
check('B Google 原生檔只在雲端（不在系統內讀）', !!one('[data-pmf-only]') && /只在雲端/.test(text(one('.pmf-pv'))))
await key(one('[data-ssot-tbl="pmfCloud"]'), 'ArrowUp')
await key(one('[data-ssot-tbl="pmfCloud"]'), 'ArrowUp')
await click(one('[data-pmf-side="info"]'))
check('B 資訊分頁：系統編號、類型、擁有者、位置、R2 版本與 sha', /系統編號\s*AST-0912-118/.test(text(one('.pmf-pv'))) && /位置\s*里程碑交付/.test(text(one('.pmf-pv'))) && /sha 3f9c2be81d07/.test(text(one('.pmf-pv'))), text(one('.pmf-pv')))
await click(one('[data-pmf-side="notes"]'))
check('B 備註分頁：看得到這份文件的留言', /客戶章蓋在第 2 頁/.test(text(one('.pmf-notes'))))
await type(one('#pmfNoteIn'), '正本寄回後掃描一份')
await key(one('[data-ssot-tbl="pmfCloud"]'), 'ArrowDown')
check('B 草稿跟著檔案：換到別的檔，輸入框是空的', (one('#pmfNoteIn') as HTMLTextAreaElement | null)?.value === '')
await key(one('[data-ssot-tbl="pmfCloud"]'), 'ArrowUp')
check('B 回到原本的檔，草稿還在', (one('#pmfNoteIn') as HTMLTextAreaElement | null)?.value === '正本寄回後掃描一份')
await click(one('[data-pmf-note-send]'))
const fileNote = db().objectComments.find((n) => n.x === '正本寄回後掃描一份') as Row | undefined
check('B 對文件留言：掛在專案（參與者權限同一條）、refs 指到這份文件', fileNote?.parent === A && JSON.stringify(fileNote?.refs) === JSON.stringify([{ ty: 'asset', rid: 'AST-0912-118' }]), fileNote)
await click(one('[data-pmf-side="ai"]'))
check('B AI 分頁：第 30 輪的 AI 分段（物件型別 asset、代號＝這份檔的參考碼）', !!one('[data-pmf-ai="asset:AST-0912-118"] .aii-host[data-aii-type="asset"][data-aii-id="AST-0912-118"]'), one('.pmf-pv')?.innerHTML.slice(0, 200))
await click(one('[data-pmf-close]'))
check('B 關閉預覽回到檔案表', !one('.pmf-side.wide') && all('[data-ssot-tbl="pmfCloud"] thead th').length >= 6)

/* C. P-13 收件匣 ----------------------------------------------------- */
await click(one('[data-pmf-sys="FLD-A-inbox"]'), 50)
const inboxRows = () => all('[data-ssot-tbl="pmfInbox"] tr.ssot-r')
check('C 收件匣：標題＋「2 個待整理」、篩選 待整理｜今天上傳｜全部', /收件匣\s*2 個待整理/.test(text(one('.pmf-head .om-title'))) && all('.ssot-filters .ssot-fc').map((b) => text(b).replace(/\s*\d+$/, '')).join('|') === '待整理|今天上傳|全部')
check('C 欄位：名稱、從哪來、上傳、建議放到', all('[data-ssot-tbl="pmfInbox"] thead th').map(text).filter(Boolean).join('|') === '名稱|從哪來|上傳|建議放到')
const org = inboxRows().find((tr) => /客戶組織圖/.test(text(tr)))
check('C 名稱＝AI 名稱＋原始檔名；從哪來＝主頻道；另一個是上傳', /客戶組織圖\s*原始：客戶提供_組織圖\.png/.test(text(org)) && /主頻道/.test(text(org)) && /上傳/.test(text(inboxRows().find((tr) => /導入後問卷回收/.test(text(tr))))))
const sug = org?.querySelector('[data-pmf-sug]') as HTMLElement | null
check('C 建議放到：里程碑交付 › M03，hover 看理由', /里程碑交付 › M03/.test(text(sug)) && /里程碑交付 \/ 20260928_M03_內部驗收/.test(sug?.getAttribute("title") || "") && /進行中的里程碑「M03 內部驗收」/.test(sug?.getAttribute('title') || ''), [text(sug), sug?.getAttribute('title')])
check('C 下面是系統上傳的其他資料夾與可見性', /\[共用\] 共用資料夾\s*客戶可見/.test(text(one('[data-ssot-tbl="pmfSysFolders"]'))) && /帳號與金鑰\s*最高敏感/.test(text(one('[data-ssot-tbl="pmfSysFolders"]'))))
await click(org)
const iside = text(one('.pmf-side'))
check('C 右側：預覽、原始檔名、上傳、來源（連回訊息）、參考碼、全文索引、歸檔到', !!one('.pmf-side [data-pmf-thumb]') && /原始檔名\s*客戶提供_組織圖\.png/.test(iside) && !!one('[data-pmf-src]') && /參考碼\s*AST-DEMO-1/.test(iside) && /全文索引\s*可建立/.test(iside) && /歸檔到/.test(iside) && /只改位置紀錄/.test(iside), iside)
// 客戶可見：先確認，取消不動
await click(one('[data-pmf-to]'), 40)
await popPick('[共用] 共用資料夾')
await click(one('[data-pmf-file-one]'), 40)
// assert-change: 第 49b 輪 C-07 確認從置中的 #modalWrap 改成貼著按鈕的浮層（.gs-pop.if-confirm）；同一句話照樣要出現，另外多驗沒有置中彈窗
check('C 歸檔到客戶看得到的資料夾：先問一次（貼著按鈕）', /客戶看得到這裡/.test(text(one('.gs-pop.if-confirm'))) && !one('#modalWrap.on'), text(one('.gs-pop.if-confirm')))
await modalCancel()
check('C 取消 → 檔案還在收件匣', (db().assets.find((a) => a.id === 'AST-DEMO-1') as Row)?.folderId === 'FLD-A-inbox')
await click(one('[data-pmf-to]'), 40)
await popPick('里程碑交付')
// 全選 → 全部照建議歸檔
await click(one('[data-ssot-tbl="pmfInbox"] thead .ssot-pick'))
check('C 勾選後出現批次列：已選 2 個、全部照建議歸檔、選資料夾…', /已選 2 個/.test(text(one('[data-pmf-ibatch]'))) && !!one('[data-pmf-fileall]') && !!one('[data-pmf-pickfolder]'))
await click(one('[data-pmf-fileall]'), 120)
const a1 = db().assets.find((a) => a.id === 'AST-DEMO-1') as Row
const a2 = db().assets.find((a) => a.id === 'AST-DEMO-2') as Row
check('C 全部照建議歸檔：你改過的照你的、其他照建議；收件匣清空', a1?.folderId === 'FLD-A-ms' && a2?.folderId === 'FLD-A-m03' && !!a2?.filedAt && inboxRows().length === 0, [a1?.folderId, a2?.folderId])
await click(rowOf('pmfSysFolders', '合約與報價'), 40)
check('C 點其他資料夾 → 那一夾；右側資料夾有編輯、搬移、刪除', /合約與報價/.test(text(one('.pmf-head .om-title'))) && !!one('[data-pmf-fedit]') && !!one('[data-pmf-fdel]'))
check('C 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))

/* D. P-07 任務 ------------------------------------------------------- */
await tab('tasks')
check('D 右側 關聯｜檢查器｜AI', all('.pm-tk-side .pm-side-seg button').map(text).join('|') === '關聯|檢查器|AI')
const sugs = text(one('[data-pm-sugs]'))
check('D 關聯只列可能屬於這裡的，附理由', /整理柏翰成效報告與驗收資料\s*日誌 9\/12 · 提到「柏翰」「驗收」/.test(sugs) && /柏翰尾款發票\s*營運 · 活動 9\/30 · 客戶相同/.test(sugs) && !/月營運會議|發薪日/.test(sugs), sugs)
check('D 專案自己頻道裡的待辦訊息可以轉任務', /Lily：問卷回收.*可轉任務/.test(sugs))
await click(all('[data-pm-sugs] .pm-cand').find((c) => /整理柏翰成效報告/.test(text(c)))?.querySelector('.btn'))
const ag = db().docObjects.find((d) => d.id === 'AG-PM-SUG') as Row
check('D 按「掛上」才寫（議題物件 projectId）', (ag?.agenda as Row)?.projectId === A)
check('D 里程碑欄只顯示代號（M03）', all('[data-ssot-tbl="pmTk"] td[data-col="ms"]').map(text).includes('M03'))
await click(all('.pm-tk-side .pm-side-seg button').find((b) => text(b) === 'AI'))
check('D AI 分段：AI 未接上', text(one('[data-pm-tk-ai]')) === 'AI 未接上')
// 第 33 輪（全域外殼 G-01）：麵包屑那一行由外殼畫，視圖列在外殼右上（.gs-hr），同 check-project-detail
check('D 視圖列：表格｜看板｜日曆', all('.gs-hr .pm-subnav button').map(text).join('|') === '表格|看板|日曆')
await click(all('.ssot-filters .ssot-fc').find((b) => /^全部/.test(text(b))))
await click(all('.gs-hr .pm-subnav button').find((b) => text(b) === '看板'), 50)
check('D 看板四欄：未開始／進行中／審核中／已完成', all('[data-pm-kb-col] header .ssot-st').map(text).join('|') === '未開始|進行中|審核中|已完成')
const col = (k: string) => text(one(`[data-pm-kb-col="${k}"]`))
check('D 看板：審核中有送審與退回，已完成有成效報告初稿，營運逾期在未開始', /驗收報告送審/.test(col('review')) && /教育訓練簡報定稿\s*已退回 · 重新送審/.test(col('review')) && /成效報告初稿/.test(col('done')) && /追客戶簽回驗收單\s*營運 · 逾期 \d+ 天/.test(col('todo')), [col('todo'), col('review')])
check('D 看板卡片可拖曳', all('[data-pm-kb-card][draggable="true"]').length > 0)
await click(all('.gs-hr .pm-subnav button').find((b) => text(b) === '日曆'), 50)
check('D 日曆：這個月的格子、有期限的任務放進去', all('[data-pm-cal]').length >= 28 && /驗收報告送審/.test(text(one('[data-pm-cal="2026-09-18"]'))))

/* E. P-01 總表 ------------------------------------------------------- */
r.workbench.navigate('project', 0)
await tick(40)
await click(one('.pm-tree [data-pm-tree="index"]'), 50)
check('E 總表右上：表格｜看板｜時間軸', all('[data-pmm-view]').map(text).join('|') === '表格|看板|時間軸')
await click(one('[data-pmm-view="board"]'))
check('E 看板：依狀態分欄，卡片可拖', /進行中/.test(text(one('[data-pmm-col="進行中"]'))) && !!one(`[data-pmm-card="${A}"]`) && /驗收中/.test(text(one('[data-pmm-col="驗收中"]'))) && !!one('[data-pmm-card][draggable="true"]'))
await click(one('[data-pmm-view="time"]'))
check('E 時間軸：每個專案一列、每期一條、今天紅線', all('[data-pmm-tl]').length >= 3 && all('.pmm-tl-bar').length >= 2 && all('.pmm-tl-now').length >= 3)
await click(one('[data-pmm-view="table"]'))
const aRow = all('[data-ssot-tbl="pmMt"] tr.ssot-r').find((tr) => /柏翰/.test(text(tr)))
await click(aRow?.querySelector('.ssot-stb'))
// assert-change: Owner #72（第 49 輪盤點 P-a，第 42 輪做）：專案狀態改用 ssotStatusPop；選一次＝選起來，再點一次＝送出（理由照 #36 可略過）
const closeOpt = () => all('#ssotPop .ssot-po').find((b) => text(b.querySelector('.ssot-st')) === '已結案')
await click(closeOpt())
await click(closeOpt(), 40)
check('E #36 改成已結案：理由可略過', (db().projects.find((p) => p.id === A) as Row)?.status === '已結案', text(one('#ssotPop')))

/* F. P-18 備註 ------------------------------------------------------- */
await click(one(`.pm-tree [data-pm-tree-proj="${A}"]`), 60)
await tab('notes')
check('F 視圖列：串｜表格', all('.gs-hr .pm-subnav button').map(text).join('|') === '串|表格')
check('F 示範：人寫的（釘選）、AI 已採用、AI 待確認（採用／修改／隱藏）、狀態紀錄', /釘選/.test(text(one('.pm-nt-list'))) && /已採用/.test(text(one('.pm-nt-list'))) && /待確認/.test(text(one('.pm-nt-list'))) && all('[data-pm-note="status"]').length >= 1)
check('F 寫備註提示：@ 提及 · # 關聯任務／檔案 · / 叫 AI', text(one('.pm-nt-hint')) === '@ 提及 · # 關聯任務／檔案 · / 叫 AI')
const w = one('#ssotNoteIn')
await type(w, '請看 #M02')
check('F # 列出這個專案的任務與檔案', !(one('#pmNtMenu') as HTMLElement)?.hidden && /M02 驗收簽收單/.test(text(one('#pmNtMenu'))), text(one('#pmNtMenu')))
await key(w, 'Enter')
check('F 選了檔案：關於＝這份檔案', (one('#pmNtAbout') as HTMLSelectElement)?.value === 'asset:AST-0912-118')
await key(w, 'Enter')
const hn = db().objectComments.find((n) => /請看 #M02 驗收簽收單/.test(String(n.x))) as Row | undefined
check('F 送出：refs 指到檔案', JSON.stringify(hn?.refs) === JSON.stringify([{ ty: 'asset', rid: 'AST-0912-118' }]), hn)
await type(one('#ssotNoteIn'), '/')
check('F / 叫 AI：AI 未接上（不送出）', /AI 未接上/.test(text(one('#pmNtMenu'))) && /\/摘要/.test(text(one('#pmNtMenu'))))
await type(one('#ssotNoteIn'), '')
await click(all('.gs-hr .pm-subnav button').find((b) => text(b) === '表格'), 50)
check('F 表格視圖：同一批備註一列一則', all('[data-ssot-tbl="pmNtTbl"] tr.ssot-r').length >= 5 && all('[data-ssot-tbl="pmNtTbl"] thead th').map(text).join('|') === '時間|誰|類型|內容|關於|狀態')
check('D～F 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
r.workbench.destroy()

/* G. 成員視角 -------------------------------------------------------- */
r = await mount('lily', (data) => {
  for (const p of data.projects as Row[]) if (p.id === A) (p.owner = 'yz'), (p.members = { lily: 'view' })
  for (const t of data.issues as Row[]) if (t.owner === 'lily') t.owner = 'yz'
})
win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
await openA()
await tab('drive')
const html = r.root.innerHTML
check('G 只「檢視」：沒有新增資料夾、上傳、拖放區、更多、勾選', !!one('[data-ssot-tbl="pmfCloud"]') && !/新增資料夾/.test(text(one('.pmf-head'))) && !one('[data-pmf-drop]') && !one('[data-pmf-more]') && !one('[data-ssot-tbl="pmfCloud"] .ssot-pick'))
check('G 只「檢視」：看不到機密檔（不在 DOM、屬性裡）', !html.includes('M02 驗收簽收單') && !html.includes('scan_0905'))
await click(rowOf('pmfCloud', '導入現場照片'))
check('G 只「檢視」：右側沒有改名、搬移、封存、改等級', !one('[data-pmf-archive]') && !one('[data-pmf-level]') && !/改名/.test(text(one('.pmf-side .pmf-acts-row'))))
await click(one('[data-pmf-sys="FLD-A-inbox"]'), 50)
check('G 只「檢視」：收件匣沒有歸檔欄、沒有勾選與歸檔到', !all('[data-ssot-tbl="pmfInbox"] [data-pmf-file]').length && !one('[data-ssot-tbl="pmfInbox"] .ssot-pick') && !one('[data-pmf-to]'))
r.workbench.navigate('project', 0)
await tick(40)
// 第 11 輪（P-20）：成員左樹沒有 K 的入口（新斷言）；原本的守門斷言照舊，改從 ⌘K 進 K。
check('G 沒參與的專案：左樹沒有入口（P-20）', !one(`.pm-tree [data-pm-tree-proj="${K}"]`))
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
await tab('drive')
check('G 沒參與的專案：看不到檔案', /只給參與這個專案的人/.test(text(one('.pm-view-drive'))) && !one('[data-ssot-tbl="pmfCloud"]'))
check('G 全程沒有 runtime 錯誤（成員）', r.errors.length === 0, r.errors.slice(0, 3))
r.workbench.destroy()

/* H. 伺服器 ---------------------------------------------------------- */
const svc = fs.readFileSync('src/lib/services/drive-cloud.service.ts', 'utf8')
const route = fs.readFileSync('src/app/api/company/operating/drive/cloud/route.ts', 'utf8')
const drive = fs.readFileSync('src/lib/services/project-drive.service.ts', 'utf8')
const driveRoute = fs.readFileSync('src/app/api/company/operating/drive/route.ts', 'utf8')
check('H 從封存搬回：只收 _封存 裡的、回到封存前的資料夾（drive_actions）', /export async function unarchiveCloudItem/.test(svc) && /這個項目不在 _封存 裡/.test(svc) && /toParentId: parent, kind: \{ in: \["move_file", "move_folder"\] \}/.test(svc) && /case "unarchive"/.test(route))
check('H 改等級只給負責人與帶領人（canSeeConfidential），留稽核', /case "set_sensitivity":\s*\n\s*\/\/[^\n]*\n\s*if \(!canSeeConfidential\(level\)\) return driveErrorResponse\(403/.test(route) && /kind: "set_sensitivity"/.test(svc))
check('H 預覽 BFF：同一條範圍與機密規則、沒有 R2 備份回 cloud_only、媒體簽短效網址', /getCloudFilePreview/.test(route) && /includeConfidential === false && asset\.sensitivity === "confidential"\) throw new CloudScopeError\("not_found"/.test(svc.slice(svc.indexOf('export async function getCloudFilePreview'))) && /source: "cloud_only"/.test(svc) && /createDownloadUrl/.test(route))
check('H 歸檔到客戶可見資料夾：沒帶 confirmShared 回 409 needs_shared_confirmation', /folder\.visibility === "CLIENT_VISIBLE" && options\?\.confirmClientVisible !== true/.test(drive) && /"needs_shared_confirmation"/.test(drive) && /confirmClientVisible: body\?\.confirmShared === true/.test(driveRoute) && /"needs_shared_confirmation",\s*\n\s*\]/.test(driveRoute))
check('H 預覽格式：PDF／圖片／錄音用網址、xlsx／csv 表格、docx／md 文字、Google 原生只在雲端', previewKind('application/pdf', 'a.pdf') === 'pdf' && previewKind('image/jpeg', 'a.jpg') === 'image' && previewKind('audio/mp4', 'a.m4a') === 'audio' && previewKind(null, 'a.xlsx') === 'table' && previewKind('text/csv', 'a.csv') === 'table' && previewKind(null, 'a.docx') === 'office' && previewKind('text/markdown', 'a.md') === 'text' && previewKind('application/vnd.google-apps.document', 'a') === 'google')
const csv = parseCsv(['h1,h2', '"a,1","b ""q"""', ...Array.from({ length: 250 }, (_, i) => `r${i},x`)].join('\n'))
check('H CSV：引號與逗號正確、只取前 200 列', csv.rows.length === 200 && csv.truncated && csv.rows[1][0] === 'a,1' && csv.rows[1][1] === 'b "q"', csv.rows.slice(0, 2))
const md = previewFromBytes({ bytes: Buffer.from('# 標題\n內文'), contentType: 'text/markdown', name: 'x.md' })
check('H Markdown 抽出內文（唯讀）', md.kind === 'text' && /# 標題\n內文/.test((md as { text: string }).text))
check('H 壞掉的 Office 檔不會丟例外，回 unsupported', previewFromBytes({ bytes: Buffer.from('not a zip'), contentType: null, name: 'x.docx' }).kind === 'unsupported')

/* I. 第 10 輪修正：預覽讀取有上限 ------------------------------------ */
{
  const calls: Array<[string, string, number]> = []
  const read = async (b: string, k: string, m: number) => {
    calls.push([b, k, m])
    return Buffer.from('a,b\n1,2\n')
  }
  const big = await readPreviewBody({ bucket: 'vault', objectKey: 'k/big.csv', sizeBytes: 200 * 1024 * 1024, contentType: 'text/csv', name: 'big.csv', read })
  check('I 版本列記的大小超過上限：回 too_large、完全不讀', big.kind === 'too_large' && calls.length === 0, { big, calls })
  const small = await readPreviewBody({ bucket: 'vault', objectKey: 'k/s.csv', sizeBytes: 10, contentType: 'text/csv', name: 's.csv', read })
  check('I 小檔：讀取帶 20MB 上限（getObjectBytes 的 maxBytes）', small.kind === 'table' && calls.length === 1 && calls[0][2] === PREVIEW_MAX_BYTES && PREVIEW_MAX_BYTES === 20 * 1024 * 1024, calls)
  const over = await readPreviewBody({ bucket: 'vault', objectKey: 'k/x.md', sizeBytes: null, contentType: 'text/markdown', name: 'x.md', read: async () => { throw new Error('檔案超過可讀取的大小') } })
  check('I 實際大小超過上限（讀取端丟錯）：回 too_large', over.kind === 'too_large')
  const huge = previewFromBytes({ bytes: Buffer.alloc(PREVIEW_MAX_BYTES + 1, 97), contentType: 'text/plain', name: 'x.txt' })
  check('I previewFromBytes 本身也擋超過上限的位元組', huge.kind === 'too_large')
  const long = previewFromBytes({ bytes: Buffer.alloc(5 * 1024 * 1024, 97), contentType: 'text/plain', name: 'x.txt' }) as { kind: string; text: string; truncated: boolean }
  check('I 純文字只解碼開頭一段、字數有上限', long.kind === 'text' && long.text.length <= 60000 && long.truncated)
  const svcSrc = fs.readFileSync('src/lib/services/drive-cloud.service.ts', 'utf8')
  const routeSrc = fs.readFileSync('src/app/api/company/operating/drive/cloud/route.ts', 'utf8')
  const prev = svcSrc.slice(svcSrc.indexOf('export async function getCloudFilePreview'))
  check('I 伺服器預覽不再用 store.get 讀整個物件；route 用 getObjectBytes', !/store\.get\(/.test(prev.slice(0, prev.indexOf('\n}\n'))) && /readPreviewBody\(/.test(prev) && /read: \(bucket, key, maxBytes\) => getObjectBytes\(bucket, key, maxBytes\)/.test(routeSrc) && !/createR2VaultStore\(\),\s*\n\s*\/\/ 讀取/.test(routeSrc))
  check('I 雲端檔的可見性走 canSeeAsset（與 store、下載、AI 同一套），不另寫規則', /const includeConfidential = canSeeAsset\(\{ full: level === "owner", projectBound: true, level, confidential: true, isAuthor: false \}\)/.test(routeSrc) && !/const includeConfidential = canSeeConfidential/.test(routeSrc))
}
{
  r = await mount('yz')
  win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
  await openA()
  await tab('drive')
  await click(rowOf('pmfCloud', '帳號盤點表_v2'))
  await click(one('[data-pmf-thumb]'), 50)
  check('I 畫面：一般試算表照樣在系統內看（前 200 列）', !!one('[data-pmf-pv="table"]'))
  r.workbench.destroy()
}
/* J. 第 10 輪修正：中寬版面（真的瀏覽器；有給 PROJECT_FILES_LAYOUT_URL 才跑） --------- */
{
  const css = fs.readFileSync('src/components/yuanzhan/v5/pm-files.css', 'utf8')
  check('J 檔案表依主欄寬度分兩段收欄（≤560 收擁有者／上傳、≤480 再收類型／從哪來），名稱拿剩下的寬度', /container-type:inline-size/.test(css) && /@container pmfmain \(max-width:560px\)/.test(css) && /@container pmfmain \(max-width:480px\)/.test(css) && !/@container pmfmain \(max-width:640px\)/.test(css))
  const url = process.env.PROJECT_FILES_LAYOUT_URL
  if (!url) console.log('SKIP  J 真的瀏覽器版面（沒有給 PROJECT_FILES_LAYOUT_URL）')
  else {
    const { chromium } = await import('playwright')
    const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    const browser = await chromium.launch({ headless: true, ...(fs.existsSync(chrome) ? { executablePath: chrome } : {}) })
    {
      // 1440：面板開著（雲端選了檔／收件匣選了檔）與沒開（預覽收起、沒選檔）時，四欄都要在（after 同寬有）。
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
      await page.goto(url, { waitUntil: 'networkidle', timeout: 240000 })
      await page.waitForTimeout(1500)
      await page.locator('.rail-i', { hasText: '專案' }).first().click()
      await page.waitForTimeout(800)
      await page.locator(`[data-pm-tree-proj="${A}"]`).first().click()
      await page.waitForTimeout(800)
      await page.locator('[data-pm-tree-tab="drive"]').first().click()
      await page.waitForTimeout(800)
      const visible = (tbl: string) =>
        page.evaluate((t) => {
          const host = [...document.querySelectorAll('*')].find((e) => (e as HTMLElement).shadowRoot) as HTMLElement
          const root = host.shadowRoot as ShadowRoot
          return [...root.querySelectorAll(`[data-ssot-tbl="${t}"] thead th`)].filter((th) => getComputedStyle(th).display !== 'none').map((th) => th.getAttribute('data-col'))
        }, tbl)
      const c0 = await visible('pmfCloud')
      check('J 1440 沒選檔：雲端表有 類型、擁有者', c0.includes('kind') && c0.includes('owner'), c0)
      await page.locator('[data-ssot-tbl="pmfCloud"] tr.ssot-r', { hasText: 'M02 驗收簽收單' }).first().click()
      await page.waitForTimeout(400)
      const c1 = await visible('pmfCloud')
      check('J 1440 選了檔（面板開著）：雲端表仍有 類型、擁有者', c1.includes('kind') && c1.includes('owner'), c1)
      await page.locator('[data-pmf-sys="FLD-A-inbox"]').first().click()
      await page.waitForTimeout(400)
      const i0 = await visible('pmfInbox')
      check('J 1440 收件匣：有 從哪來、上傳', i0.includes('src') && i0.includes('who'), i0)
      await page.locator('[data-ssot-tbl="pmfInbox"] tr.ssot-r').first().locator('td[data-col="name"]').click()
      await page.waitForTimeout(400)
      const i1 = await visible('pmfInbox')
      check('J 1440 收件匣選了檔：仍有 從哪來、上傳', i1.includes('src') && i1.includes('who'), i1)
      await page.close()
    }
    for (const w of [1180, 1024, 820]) {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
      await page.goto(url, { waitUntil: 'networkidle', timeout: 240000 })
      await page.waitForTimeout(1500)
      await page.locator('.rail-i', { hasText: '專案' }).first().click()
      await page.waitForTimeout(800)
      await page.locator(`[data-pm-tree-proj="${A}"]`).first().click()
      await page.waitForTimeout(800)
      await page.locator('[data-pm-tree-tab="drive"]').first().click()
      await page.waitForTimeout(800)
      await page.setViewportSize({ width: w, height: 900 })
      await page.waitForTimeout(500)
      await page.locator('[data-ssot-tbl="pmfCloud"] tr.ssot-r', { hasText: 'M02 驗收簽收單' }).first().click()
      await page.waitForTimeout(500)
      const measure = (tbl: string) =>
        page.evaluate((t) => {
          const host = [...document.querySelectorAll('*')].find((e) => (e as HTMLElement).shadowRoot) as HTMLElement
          const root = host.shadowRoot as ShadowRoot
          const tr = root.querySelector(`[data-ssot-tbl="${t}"] tr.ssot-r`) as HTMLElement | null
          const name = tr?.querySelector('td[data-col="name"]') as HTMLElement | null
          const wrap = root.querySelector(`[data-ssot-tbl="${t}"]`)?.closest('.ssot-tbl-wrap') as HTMLElement | null
          const btn = tr?.querySelector('[data-pmf-file]') as HTMLElement | null
          const b = btn?.getBoundingClientRect()
          const wr = wrap?.getBoundingClientRect()
          return { name: name ? Math.round(name.getBoundingClientRect().width) : 0, scroll: wrap ? wrap.scrollWidth - wrap.clientWidth : -1, file: b ? { left: Math.round(b.left), right: Math.round(b.right), vw: innerWidth, wrapRight: Math.round(wr?.right || 0) } : null }
        }, tbl)
      const cloud = await measure('pmfCloud')
      check(`J ${w} 面板開著：雲端檔案表名稱欄 > 120px、不必橫捲`, cloud.name > 120 && cloud.scroll <= 1, cloud)
      await page.locator('[data-pmf-sys="FLD-A-inbox"]').first().click()
      await page.waitForTimeout(500)
      await page.locator('[data-ssot-tbl="pmfInbox"] tr.ssot-r').first().locator('td[data-col="name"]').click()
      await page.waitForTimeout(500)
      const inbox = await measure('pmfInbox')
      check(`J ${w} 面板開著：收件匣名稱欄 > 120px、「歸檔」在視窗與表格內`, inbox.name > 120 && inbox.scroll <= 1 && !!inbox.file && inbox.file.right <= inbox.file.vw && inbox.file.right <= inbox.file.wrapRight + 1, inbox)
      await page.close()
    }
    await browser.close()
  }
}

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
