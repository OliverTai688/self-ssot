/**
 * 新版介面第 5 輪（PLN-077 · docx 第 7 章 F-01／F-02）：金流 › 財務節奏＋節奏項目檢查器，
 * 以及第 4 輪驗證找到的兩個隱私修正（LINE 原話不進任務留言）。
 *
 *   npx tsx scripts/check-finance-rhythm.mts
 *   npx tsx scripts/check-finance-rhythm.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點：
 *   A. 落點：負責人打開金流＝財務節奏（面切換器第一個是「節奏」）；成員照舊落在收件匣
 *   B. 既有項目全部在表上：鎖帳、紙本寄件、401、發薪、銀行對帳單、對外報告（銀行版／政府版）、收件匣、待歸帳、信用檔案
 *   C. 三種完成方式（上傳／打勾／系統判斷），欄名 hover 看說明；未完成排前面、逾期標紅
 *   D. 篩選：要上傳、要打勾、系統判斷、頻率
 *   E. 打勾（紙本寄件）：列內展開勾選＋寄出日＋備註 → 寫進月結的寄件紀錄 → 這一列變完成
 *   F. 打勾（自訂規則）：新增事項（規則）→ 列內完成 → DB.finRuns 一筆、節奏表即時更新；跳過要寫原因
 *   G. 上傳（401）：右側檢查器上傳 → 待確認 → 填數字、和帳並排 → 確認數字並完成（數字寫進月結 401、紀錄 done）
 *   H. 上傳（發薪）：傳了就完成；取消完成
 *   I. 系統判斷：檢查器顯示判斷依據（鎖帳清單）與「去處理」→ 跳到月結
 *   J. 規則：編輯規則（內建的只能改期限、負責、提醒、停用），期限跟著變
 *   K. 成員：面切換器沒有「節奏」、深連結轉回收件匣、DB 裡沒有規則與紀錄
 *   L. 伺服器純函式：成員讀不到規則與紀錄；LINE 原話（任務留言）只給當事人與負責人
 *   M. LINE 判讀「建成任務」「併入既有任務」：任務留言只寫摘要，原話放在 lineOrigin
 */
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { mountAll } from './operating-runtime-harness'
import { settled, trackTimers } from './runtime-test-wait'

// 穩定化：等待一律等「runtime 畫完」（短計時器跑完、DOM 不再變），不賭固定毫秒數；負載下也一樣。
trackTimers()
import { scopeOperatingStore } from '../src/lib/services/operating-store-scope'
import * as privateObjects from '../src/lib/services/operating-private-objects'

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
type DBish = Record<string, unknown> & { finRuns?: Row[]; finRhythms?: Row[]; periods: Row[]; objectComments: Row[]; changelog: Array<{ op: string; ent: string; label: string }> }
type Mounted = { root: HTMLElement; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): DBish } }

// 8 月有三張紙本憑證要寄（收據 ×2、紙本發票 ×1）
const PAPER = [
  { id: 'T-FR-P1', d: '2026-08-03', t: '影印 驗收文件', p: '公司層級', cat: '雜支', amt: -380, pass: false, v: ['收據'], note: '' },
  { id: 'T-FR-P2', d: '2026-08-06', t: '文具 釘書機', p: '公司層級', cat: '雜支', amt: -215, pass: false, v: ['收據'], note: '' },
  { id: 'T-FR-P3', d: '2026-08-28', t: '印刷 名片', p: '公司層級', cat: '雜支', amt: -1260, pass: false, v: ['紙本發票'], note: '' },
]

async function mount(me: 'yz' | 'lily') {
  return (await mountAll(
    'showcase',
    runtimePath,
    (state) => {
      const data = state.data as Record<string, unknown>
      data.me = me
      ;(data.txns as Row[]).push(...PAPER)
      return state
    },
    { walk: false },
  )) as unknown as Mounted
}

const r = await mount('yz')
const win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
const db = () => r.workbench.snapshot()
const all = (sel: string, scope: ParentNode | null = r.root) => (scope ? Array.from(scope.querySelectorAll(sel)) : []) as HTMLElement[]
const one = (sel: string, scope: ParentNode | null = r.root) => (scope ? scope.querySelector(sel) : null) as HTMLElement | null
const rows = () => all('[data-ssot-tbl="frMaster"] tr.ssot-r')
const rowText = (t: string | RegExp) => rows().find((x) => (typeof t === 'string' ? text(x).includes(t) : t.test(text(x))))
const groupLabels = () => all('[data-ssot-tbl="frMaster"] tr.ssot-g').map((g) => text(g.querySelector('span')))
const click = async (el: Element | null | undefined, ms = 40) => {
  ;(el as HTMLElement | null)?.click()
  await tick(ms)
}
const type = async (el: Element | null | undefined, value: string, ev = 'input') => {
  if (!el) return
  ;(el as HTMLInputElement).value = value
  el.dispatchEvent(new win.Event(ev, { bubbles: true }))
  await tick(10)
}
const chip = (label: string) => all('.ssot-filters .ssot-fc').find((b) => text(b).startsWith(label))
const btn = (scope: ParentNode | null, re: RegExp) => all('button', scope).find((b) => re.test(text(b)))
const lastLog = () => db().changelog[0]
const runs = () => (db().finRuns || []) as Row[]
const toMoney = async () => {
  r.workbench.navigate('money', 0)
  await tick(80)
}

/* A. 落點 ------------------------------------------------------------ */
await toMoney()
check('A 負責人打開金流＝財務節奏', !!one('[data-fr-page]'), text(one('#inner')).slice(0, 80))
check('A 面切換器第一個是「節奏」', text(one('#tabs .cf-face')).startsWith('節奏'), text(one('#tabs')).slice(0, 60))
check('A 標題回答「這個月還差幾件」', /這個月要做的事，還差 \d+ 件/.test(text(one('.fr-page .om-title'))), text(one('.fr-page .om-title')))
check('A 一張型別化表格', !!one('[data-ssot-tbl="frMaster"]') && rows().length >= 8, rows().length)
check('A 沒有錯誤', r.errors.length === 0, r.errors)

/* B. 既有項目全部在表上 ------------------------------------------------ */
// 已完成預設只顯示最近 2 筆：展開全部再數
await click(one('.fr-more'))
const allText = rows().map(text).join('\n')
const need: Array<[string, RegExp]> = [
  ['鎖帳（月結）', /鎖定 \d+ 月帳/],
  ['紙本寄給記帳士', /寄 \d+ 月紙本憑證給記帳士/],
  ['401', /上傳 401 表（\d+–\d+ 月）/],
  ['發薪', /發放 \d+ 月薪資/],
  ['銀行對帳單', /上傳 \d+ 月銀行對帳單/],
  ['銀行版對外報告', /銀行版對外報告 Q\d/],
  ['政府版對外報告', /政府版對外報告 (上|下)半年/],
  ['收件匣清空', /收件匣清空/],
  ['待歸帳入帳', /待歸帳入帳/],
  ['信用檔案', /更新信用檔案/],
]
for (const [label, re] of need) check(`B 既有項目在表上：${label}`, re.test(allText), allText.slice(0, 200))
await click(one('.fr-more'))
check('B 已完成預設只顯示最近 2 筆', rows().filter((x) => /完成|已完成/.test(text(x.querySelector('[data-col="st"]')))).length <= 2)

/* C. 三種完成方式、排序、逾期標紅 --------------------------------------- */
const hows = new Set(rows().map((x) => text(x.querySelector('[data-col="how"]')).split(' ')[0]))
check('C 「怎麼完成」只有上傳／打勾／系統判斷三種', [...hows].every((h) => /^(上傳|打勾|系統判斷)/.test(h)) && [...hows].some((h) => h.startsWith('上傳')) && [...hows].some((h) => h.startsWith('打勾')) && [...hows].some((h) => h.startsWith('系統判斷')), [...hows])
const tip = one('[data-ssot-tbl="frMaster"] th[data-col="how"] .fr-tip')
check('C 欄名 hover 看三種方式的說明', !!tip && /上傳.*傳一個檔就完成/.test(text(tip)) && /打勾.*勾選＋日期/.test(text(tip)) && /系統判斷.*由資料算完成度/.test(text(tip)), text(tip))
const g = groupLabels()
check('C 分組：逾期在最上面、已完成在最下面', g[0]?.startsWith('逾期') && /^已完成/.test(g[g.length - 1] || ''), g)
const late = rowText('寄 8 月紙本憑證給記帳士')
check('C 逾期標紅：狀態「逾期 N 天」、期限紅色', /逾期 \d+ 天/.test(text(late?.querySelector('[data-col="st"]'))) && !!late?.querySelector('.ssot-st.danger') && !!late?.querySelector('.ssot-date.danger'), text(late))
check('C 證據欄：3 張待寄：收據 ×2、紙本發票 ×1', /3 張待寄：收據 ×2、紙本發票 ×1/.test(text(late)), text(late))
check('C 系統判斷的鎖帳顯示完成度條', !!rowText(/鎖定 9 月帳/)?.querySelector('.fr-bar'))

/* D. 篩選 ------------------------------------------------------------ */
await click(chip('要上傳'))
check('D 要上傳：只剩上傳類', rows().length > 0 && rows().every((x) => text(x.querySelector('[data-col="how"]')).startsWith('上傳')), rows().map(text))
await click(chip('要打勾'))
check('D 要打勾：只剩打勾類', rows().length > 0 && rows().every((x) => text(x.querySelector('[data-col="how"]')).startsWith('打勾')), rows().map(text))
await click(chip('系統判斷'))
check('D 系統判斷：只剩系統判斷類', rows().length > 0 && rows().every((x) => text(x.querySelector('[data-col="how"]')).startsWith('系統判斷')))
await click(chip('全部'))

/* E. 打勾：紙本寄件在列內展開 -------------------------------------------- */
await click(rowText('寄 8 月紙本憑證給記帳士'))
const xm = one('tr.fr-x')
check('E 列內展開：勾選這次寄出的紙本憑證（3 張）', all('input[type="checkbox"]', xm).length === 3 && /勾選這次寄出的紙本憑證/.test(text(xm)), text(xm).slice(0, 120))
check('E 寄出日期＋寄件備註＋「標記已寄出（3 張）」', !!xm?.querySelector('input[type="date"]') && !!btn(xm, /標記已寄出（3 張）/))
check('E 不開右側檢查器（打勾類不換位置）', !one('[data-fr-insp]'))
await type(all('input[type="text"]', xm)[0], '中華郵政 掛號 12345')
await click(btn(one('tr.fr-x'), /標記已寄出/))
const aug = db().periods.find((p) => p.id === '2026-08') as Row | undefined
const batch = ((aug?.mailing as Row | undefined)?.batches as Row[] | undefined)?.[0]
check('E 寫進月結的寄件紀錄（同一份，月結檢查讀它）', !!batch && (batch.txns as string[]).length === 3 && batch.note === '中華郵政 掛號 12345' && lastLog()?.ent === '月結', [batch, lastLog()])
check('E 節奏表即時更新：這一列變完成', /完成/.test(text(rowText('寄 8 月紙本憑證給記帳士')?.querySelector('[data-col="st"]'))) || !rowText('寄 8 月紙本憑證給記帳士'))

/* E2. V29：這個月還沒過完、還沒有紙本憑證——方框畫成不可用、點開寫一句原因（不是點了沒反應） ---- */
{
  const fut = () => rows().find((x) => /寄 \d+ 月紙本憑證給記帳士/.test(text(x)) && /月底後看要寄哪些/.test(text(x)))
  const lock = fut()?.querySelector('[data-fr-lock]')
  check('E2 V29 還沒過完的月份：寄紙本的方框不可用，hover 有原因', !!lock && /月底後才知道要寄哪些紙本憑證，現在還不能打勾/.test(lock.getAttribute('title') || ''), fut() ? text(fut()) : 'no row')
  await click(fut())
  const why = one('tr.fr-x [data-fr-lock-why]')
  check('E2 V29 點開：列內寫同一句原因，沒有「標記已寄出」', /月底後才知道要寄哪些紙本憑證，現在還不能打勾/.test(text(why)) && !btn(one('tr.fr-x'), /標記已寄出/), text(one('tr.fr-x')))
  await click(fut())
}

/* F. 自訂打勾規則：新增 → 列內完成 → 紀錄 -------------------------------- */
await click(btn(one('.fr-page .om-head'), /新增事項/))
const editor = one('[data-fr-rule]')
check('F 新增事項：規則在右側編輯（頻率、期限、怎麼完成、負責、提醒）', !!editor && ['頻率', '期限', '怎麼完成', '負責', '提醒'].every((l) => text(editor).includes(l)), text(editor).slice(0, 120))
await type(one('input[aria-label="事項"]', editor), '確認 {期}固定支出都有入帳')
await click(btn(one('[data-fr-rule]'), /儲存/))
const custom = (db().finRhythms || []).find((x) => /固定支出/.test(String(x.t)))
check('F 規則存進 DB.finRhythms（走 commit()）', !!custom && custom.how === 'check' && custom.freq === 'monthly' && lastLog()?.ent === '財務節奏規則', [custom, lastLog()])
const crow = rowText('確認 9 月固定支出都有入帳')
check('F 新規則出現在表上（打勾）', !!crow && text(crow.querySelector('[data-col="how"]')).startsWith('打勾'), text(crow))
check('F 新規則不會一建立就把上一期列成逾期（從建立日之後到期的期間才算）', !rowText('確認 8 月固定支出都有入帳') && custom?.since === '2026-09-12', [custom?.since, rows().map(text).filter((t) => /固定支出/.test(t))])
await click(crow)
const xc = one('tr.fr-x')
check('F 打勾類列內展開：完成日期、備註、完成', !!xc?.querySelector('input[type="date"]') && !!btn(xc, /^完成$/))
await click(btn(xc, /跳過這一期/))
check('F 跳過一定要寫原因', !runs().some((x) => x.rule === custom?.id))
await type(all('input[type="text"]', one('tr.fr-x'))[0], '對照上月 6 筆')
await click(btn(one('tr.fr-x'), /^完成$/))
const run = runs().find((x) => x.rule === custom?.id)
check('F 完成寫一筆 DB.finRuns（規則|期間、done、日期、備註）', !!run && run.id === `${custom?.id}|2026-09` && run.st === 'done' && run.period === '2026-09' && run.note === '對照上月 6 筆' && lastLog()?.ent === '財務節奏', [run, lastLog()])
check('F 節奏表即時更新：變成完成', /完成/.test(text(rowText('確認 9 月固定支出都有入帳')?.querySelector('[data-col="st"]'))) || !rowText('確認 9 月固定支出都有入帳'))

/* G. 上傳：401 在右側檢查器 ---------------------------------------------- */
await click(rowText('上傳 401 表（7–8 月）'))
const ins = () => one('[data-fr-insp]')
check('G 上傳類在右側檢查器：規則、負責、上傳的檔', !!ins() && /規則/.test(text(ins())) && /上傳的檔/.test(text(ins())) && /雙月/.test(text(ins())), text(ins()).slice(0, 150))
check('G 沒上傳前「確認數字並完成」不能按', !!btn(ins(), /確認數字並完成/) && (btn(ins(), /確認數字並完成/) as HTMLButtonElement).disabled)
// 收件匣的上傳在 prototype 模式用 FileReader 存進頁面記憶體；harness 沒有把它掛到全域。
;(globalThis as Record<string, unknown>).FileReader = (win as unknown as Record<string, unknown>).FileReader
async function upload(scope: HTMLElement | null, name: string, mime: string) {
  await click(btn(scope, /選檔案/))
  const input = all('input[type="file"]').pop() as HTMLInputElement | undefined
  if (!input) return false
  const file = new win.File(['%PDF-1.4 test'], name, { type: mime })
  Object.defineProperty(input, 'files', { value: [file] })
  input.dispatchEvent(new win.Event('change', { bubbles: true }))
  await tick(200)
  await settled(win.document)
  return true
}
check('G 選檔案（沿用收件匣的上傳路徑）', await upload(ins(), '401_2026-07-08.pdf', 'application/pdf'))
const vrun = runs().find((x) => x.id === 'FR-vat|2026-08')
check('G 上傳後：紀錄是「待確認」、檔案座標存下', vrun?.st === 'uploaded' && (vrun?.file as Row | undefined)?.name === '401_2026-07-08.pdf', vrun)
check('G 狀態變「待確認」', /待確認/.test(text(rowText('上傳 401 表（7–8 月）')?.querySelector('[data-col="st"]'))))
check('G 檔案顯示在檢查器', /401_2026-07-08\.pdf/.test(text(ins())))
// 照真實的鍵盤順序：第一格打完按 Tab（change），接著打第二格，打完直接按確認（change 和 click 連著發生）。
const sales = one('input[aria-label="銷售額（未稅）"]', ins()) as HTMLInputElement | null
await type(sales, '1200000')
sales?.dispatchEvent(new win.Event('change', { bubbles: true }))
await tick(20)
// 等 change 引起的重畫真的跑完再看（負載下 20ms 不一定夠；整頁重畫的話這裡就會抓到）
await settled(win.document)
check('G 第一格按 Tab 之後焦點的那一格還在（不整頁重畫）', !!sales && sales.isConnected && one('input[aria-label="銷售額（未稅）"]', ins()) === sales)
const purchase = one('input[aria-label="進項金額（未稅）"]', ins()) as HTMLInputElement | null
await type(purchase, '318400')
check('G 打字時「差」就地更新', /1,200,000|一致|[+−-]/.test(text(sales?.closest('tr')?.querySelector('.fr-vat-d'))), text(sales?.closest('tr')))
check('G 數字和我們的帳並排（401 表／我們的帳／差）', /401 表\s*我們的帳\s*差/.test(text(ins()?.querySelector('.fr-vat thead'))))
const confirmBtn = btn(ins(), /確認數字並完成/)
purchase?.dispatchEvent(new win.Event('change', { bubbles: true }))
// 瀏覽器裡 change（離開欄位）比 click 先到：那一下如果整頁重畫，滑鼠底下的按鈕就換掉了，第一下被吃掉。
check('G 打完直接按確認：按鈕沒有被重畫換掉（按一次就到）', !!confirmBtn && confirmBtn.isConnected && purchase?.isConnected === true)
confirmBtn?.click()
await tick(40)
const aug2 = db().periods.find((p) => p.id === '2026-08') as Row | undefined
const vat = aug2?.vat as Row | undefined
check('G 連續輸入兩格再按確認：按一次就完成、兩個值都在（finVatRows 讀它）', vat?.sales === 1200000 && vat?.purchase === 318400, vat)
check('G 紀錄變 done', runs().find((x) => x.id === 'FR-vat|2026-08')?.st === 'done')
check('G 節奏表即時更新', !rowText('上傳 401 表（7–8 月）') || /完成/.test(text(rowText('上傳 401 表（7–8 月）')?.querySelector('[data-col="st"]'))))

/* H. 上傳：發薪傳了就完成；取消完成 --------------------------------------- */
await click(rowText('發放 8 月薪資'))
await upload(ins(), '匯款單_0905.pdf', 'application/pdf')
const prun = runs().find((x) => x.id === 'FR-payroll|2026-08')
check('H 發薪：上傳匯款單就完成', prun?.st === 'done' && (prun?.file as Row | undefined)?.name === '匯款單_0905.pdf', prun)
await click(one('[data-fr-insp] button[aria-label="關閉檢查器"]'))
await click(one('.fr-more'))
check('H 證據欄顯示檔名', /匯款單_0905\.pdf/.test(text(rowText('發放 8 月薪資'))))
await click(rowText('發放 8 月薪資'))
await click(btn(ins(), /取消完成/))
check('H 取消完成：紀錄拿掉、回到未完成', !runs().some((x) => x.id === 'FR-payroll|2026-08') && /逾期/.test(text(rowText('發放 8 月薪資')?.querySelector('[data-col="st"]'))))

/* I. 系統判斷：判斷依據＋去處理 ------------------------------------------- */
await click(rowText(/鎖定 8 月帳/))
check('I 系統判斷類：檢查器顯示判斷依據（鎖帳清單）', /判斷依據/.test(text(ins())) && /鎖帳清單/.test(text(ins())) && all('.fr-chk', ins()).length >= 8, text(ins()).slice(0, 160))
check('I 系統判斷類沒有打勾或上傳', !btn(ins(), /選檔案|^完成$/))
await click(btn(ins(), /去處理/))
// 第 14 輪 F-16：月結頁標題改成「N 月已鎖定／鎖帳前還差 N 項」，期間在標題上方的期間選單
check('I 「去處理」跳到月結（8 月）', !one('[data-fr-page]') && !!one('[data-fx-page="close"]') && (one('.cf-period select') as HTMLSelectElement | null)?.value === '2026-08' && /8 月已鎖定|鎖帳前還差/.test(text(one('[data-fx-page="close"] .om-title'))), text(one('#inner')).slice(0, 80))
await toMoney()

/* J. 規則：內建規則改期限 ------------------------------------------------ */
await click(btn(one('.fr-page .om-head'), /編輯規則/))
check('J 規則清單：內建＋自訂', all('.fr-rule').length >= 11, all('.fr-rule').length)
await click(all('.fr-rule').find((b) => /寄 紙本憑證給記帳士/.test(text(b))))
const ed = one('[data-fr-rule="FR-mail"]')
check('J 內建規則：頻率與完成方式鎖住', !!ed && (one('select[aria-label="freq"]', ed) as HTMLSelectElement | null)?.disabled === true && !one('select[aria-label="how"]', ed))
const daySel = one('select[aria-label="day"]', ed) as HTMLSelectElement | null
if (daySel) {
  daySel.value = '8'
  daySel.dispatchEvent(new win.Event('change', { bubbles: true }))
  await tick(30)
}
await click(btn(one('[data-fr-rule]'), /儲存/))
const mailRule = (db().finRhythms || []).find((x) => x.id === 'FR-mail')
check('J 改過的內建規則存一列（同一個 id 覆寫預設值）', mailRule?.day === 8 && mailRule?.sys === 'mail' && mailRule?.how === 'check', mailRule)
check('J 期限跟著變（10/8）', /10\/0?8/.test(text(rowText('寄 9 月紙本憑證給記帳士')?.querySelector('[data-col="due"]'))), text(rowText('寄 9 月紙本憑證給記帳士')))

/* K. 成員 ------------------------------------------------------------ */
r.workbench.destroy()
const m = await mount('lily')
const mOne = (sel: string) => m.root.querySelector(sel) as HTMLElement | null
m.workbench.navigate('money', 0)
await tick(80)
check('K 成員打開金流照舊落在收件匣', !mOne('[data-fr-page]') && /收件匣|收單/.test(text(mOne('#tabs'))), text(mOne('#tabs')).slice(0, 60))
check('K 成員的面切換器沒有「節奏」', !Array.from(m.root.querySelectorAll('#tabs .cf-face')).some((b) => text(b).startsWith('節奏')), text(mOne('#tabs')))
m.workbench.navigate('money', 11)
await tick(80)
check('K 成員走深連結也看不到財務節奏', !mOne('[data-fr-page]'))
check('K 成員沒有錯誤', m.errors.length === 0, m.errors)
m.workbench.destroy()

/* L. 伺服器純函式 ------------------------------------------------------ */
const store = {
  finRhythms: [{ id: 'FR-mail', t: '寄 {期}紙本憑證給記帳士', day: 8 }],
  finRuns: [{ id: 'FR-mail|2026-08', rule: 'FR-mail', period: '2026-08', st: 'done' }],
}
const member = scopeOperatingStore(store, { full: false, seatKeys: ['lily'] }) as typeof store
const owner = scopeOperatingStore(store, { full: true, seatKeys: ['yz'] }) as typeof store
check('L 成員讀不到節奏規則與每期紀錄（Owner #24）', member.finRhythms.length === 0 && member.finRuns.length === 0, member)
check('L 負責人讀得到', owner.finRhythms.length === 1 && owner.finRuns.length === 1)
const redact = (privateObjects as Record<string, unknown>).redactCommentLineOrigins as
  | ((s: Row, seats: string[], full: boolean) => { objectComments: Row[] })
  | undefined
const lo = { group: '柏翰客戶群', speaker: '王會計師', speakerKey: 'lily', quote: '報價單可以分兩期付嗎？', at: '2026-12-05 09:14' }
const cstore = { objectComments: [{ parent: 'ISS-1', w: 'yz', x: '來自 LINE〈柏翰客戶群〉王會計師：分兩期付款（原話只給當事人與負責人）', ts: '10:00', lineOrigin: lo }] }
const asOf = (seats: string[], full: boolean) => (redact ? (redact(cstore, seats, full).objectComments[0].lineOrigin as Row) : null)
check('L 任務留言的 LINE 原話：非當事人看不到', !!redact && asOf(['ming'], false)?.quote === '' && asOf(['ming'], false)?.redacted === true, asOf(['ming'], false))
check('L 說話的成員（speakerKey）看得到', asOf(['lily'], false)?.quote === lo.quote)
check('L 寫留言的人看得到', !!redact && redact({ objectComments: [{ ...cstore.objectComments[0], lineOrigin: { ...lo, speakerKey: '' } }] }, ['yz'], false).objectComments[0].lineOrigin && (redact({ objectComments: [{ ...cstore.objectComments[0], lineOrigin: { ...lo, speakerKey: '' } }] }, ['yz'], false).objectComments[0].lineOrigin as Row).quote === lo.quote)
check('L 負責人看得到', asOf([], true)?.quote === lo.quote)
const common = privateObjects.companyCommonStore({ objectComments: cstore.objectComments } as Row, new Map()) as { objectComments: Row[] }
check('L AI 共享對話的語料也遮掉', (common.objectComments[0]?.lineOrigin as Row | undefined)?.quote === '', common.objectComments[0])

const { mergeRequestPayload } = await import('../src/lib/services/operating-request-merge')
const rlo = { group: '柏翰客戶群', speaker: '王會計師', speakerKey: '', quote: '第一期 9 萬先匯到永豐', at: '2026-12-05 09:14' }
const merged1 = mergeRequestPayload({ replies: [] }, { replies: [{ w: 'yz', x: '摘要', note: true, at: 1, lineOrigin: rlo }] }, { from: 'yz', to: 'lily' })
const merged2 = mergeRequestPayload(merged1, { replies: [{ w: 'yz', x: '摘要', note: true, at: 1, lineOrigin: { ...rlo, quote: '', redacted: true } }] }, { from: 'yz', to: 'lily' })
const merged3 = mergeRequestPayload(merged1, { replies: [{ w: 'lily', x: '好', at: 2, lineOrigin: undefined }, { w: 'yz', x: '摘要', note: true, at: 1 }] }, { from: 'yz', to: 'lily' })
const loOfReply = (p: { replies: unknown[] }, at: number) => ((p.replies as Row[]).find((x) => x.at === at)?.lineOrigin as Row | undefined)?.quote
check('L 回覆上的 LINE 原話：建立時收', loOfReply(merged1, 1) === rlo.quote, merged1.replies)
check('L 遮蔽過的副本送回來不會洗掉原話', loOfReply(merged2, 1) === rlo.quote, merged2.replies)
check('L 沒帶原話的副本送回來也不會洗掉', loOfReply(merged3, 1) === rlo.quote, merged3.replies)
const rq = { requests: [{ id: 'R1', from: 'yz', to: 'lily', replies: [{ w: 'yz', x: '摘要', note: true, at: 1, lineOrigin: rlo }] }] }
const rqFor = (seats: string[], full: boolean) => ((privateObjects.redactRequestOrigins(rq, seats, full).requests[0].replies as Row[])[0].lineOrigin as Row)
check('L 併入私人詢問的原話：詢問的另一方（不是說話的人）只看摘要', rqFor(['lily'], false).quote === '' && rqFor(['lily'], false).redacted === true, rqFor(['lily'], false))
check('L 寫備註的人與負責人看得到原話', rqFor(['yz'], false).quote === rlo.quote && rqFor([], true).quote === rlo.quote)

/* M. LINE 判讀「建成任務」「併入既有任務」：留言只寫摘要 ------------------------ */
const s = await mount('yz')
const sAll = (sel: string, scope: ParentNode | null = s.root) => (scope ? Array.from(scope.querySelectorAll(sel)) : []) as HTMLElement[]
const sOne = (sel: string) => s.root.querySelector(sel) as HTMLElement | null
const sdb = () => s.workbench.snapshot()
s.workbench.navigate('signal', 0)
await tick(80)
await click(sAll('.ssot-filters .ssot-fc').find((b) => text(b).startsWith('待確認')))
const cands = sAll('[data-ssot-tbl="srMaster"] tr.ssot-r')
const quotes: string[] = []
await click(cands[0])
const c0 = sOne('[data-sr-cand]')
quotes.push(text(c0?.querySelector('.sr-ctx .sr-bub.hit')).replace(/^.*?：/, ''))
const beforeComments = sdb().objectComments.length
await click(sAll('.sr-acts .btn', c0).find((b) => /建成任務/.test(text(b))))
await click(sAll('button', sOne('[data-sr-cand]')).find((b) => /確定採納/.test(text(b))), 60)
const added = sdb().objectComments.slice(beforeComments) as Row[]
const taskNote = added[added.length - 1]
const quote0 = String((taskNote?.lineOrigin as Row | undefined)?.quote || '')
check('M 建成任務：任務留言有一則（走 commit()）', !!taskNote && sdb().objectComments.length === beforeComments + 1, added)
check('M 建成任務：留言本文沒有 LINE 原話', !!taskNote && quote0.length > 4 && !String(taskNote.x).includes(quote0) && /原話只給當事人與負責人/.test(String(taskNote.x)), taskNote)
const newTask = (sdb().issues as Row[] | undefined)?.find((i) => i.id === taskNote?.parent)
check('M 建成任務：任務標題不含 LINE 原話（用摘要）', !!newTask && quote0.length > 4 && !String(newTask.t).includes(quote0) && !String(newTask.t).includes(quote0.replace(/\s+/g, ' ').slice(0, 12)), newTask?.t)
check('M 建成任務：原話放在 lineOrigin（伺服器遮蔽）', !!quote0 && (taskNote?.lineOrigin as Row | undefined)?.group !== undefined, taskNote?.lineOrigin)
// 併入既有任務
const left = sAll('[data-ssot-tbl="srMaster"] tr.ssot-r')
if (left.length) {
  // 建成任務之後會自動展開下一則（S-03 ④）；沒有展開才點
  if (!sOne('[data-sr-cand]')) await click(left[0])
  const c1 = sOne('[data-sr-cand]')
  await click(sAll('.sr-acts .btn', c1).find((b) => /併入既有/.test(text(b))))
  const sel = sOne('[data-sr-merge]') as HTMLSelectElement | null
  const opt = sel ? Array.from(sel.options).find((o) => o.value.startsWith('i:')) : undefined
  if (sel && opt) sel.value = opt.value
  const before2 = sdb().objectComments.length
  await click(sAll('button', sOne('.sr-merge')).find((b) => /併入/.test(text(b))), 60)
  const merged = sdb().objectComments.slice(before2) as Row[]
  const mnote = merged[merged.length - 1]
  const mq = String((mnote?.lineOrigin as Row | undefined)?.quote || '')
  check('M 併入既有任務：留言本文沒有 LINE 原話、原話在 lineOrigin', !!mnote && mq.length > 4 && !String(mnote.x).includes(mq) && /原話只給當事人與負責人/.test(String(mnote.x)), mnote)
} else check('M 還有一則待確認可以併入', false)
// 併入「私人詢問」（不是向公司）：備註本文只寫摘要，原話另存在 lineOrigin（Owner #4，和建成任務同一套）
const left2 = sAll('[data-ssot-tbl="srMaster"] tr.ssot-r')
let privReq: Row | undefined
if (left2.length) {
  if (!sOne('[data-sr-cand]')) await click(left2[0])
  const c2 = sOne('[data-sr-cand]')
  await click(sAll('.sr-acts .btn', c2).find((b) => /併入既有/.test(text(b))))
  const sel2 = sOne('[data-sr-merge]') as HTMLSelectElement | null
  const reqs = (sdb().requests || []) as Row[]
  const opt2 = sel2 ? Array.from(sel2.options).find((o) => o.value.startsWith('r:') && reqs.find((q) => q.id === o.value.slice(2))?.to !== '*') : undefined
  privReq = opt2 ? reqs.find((q) => q.id === opt2.value.slice(2)) : undefined
  if (sel2 && opt2) sel2.value = opt2.value
  await click(sAll('button', sOne('.sr-merge')).find((b) => /併入/.test(text(b))), 60)
}
const pr = privReq && ((sdb().requests || []) as Row[]).find((q) => q.id === privReq!.id)
const pnote = pr && ((pr.replies as Row[]) || []).slice(-1)[0]
const pq = String((pnote?.lineOrigin as Row | undefined)?.quote || '')
check('M 併入私人詢問：備註本文沒有 LINE 原話、原話在 lineOrigin', !!privReq && privReq.to !== '*' && !!pnote && pnote.note === true && pq.length > 4 && !String(pnote.x).includes(pq) && /原話只給當事人與負責人/.test(String(pnote.x)), [privReq?.to, pnote])
check('M 沒有錯誤', s.errors.length === 0, s.errors)
s.workbench.destroy()

console.log(`\nfinance rhythm: ${pass} pass, ${fail} fail`)
process.exit(fail ? 1 : 0)
