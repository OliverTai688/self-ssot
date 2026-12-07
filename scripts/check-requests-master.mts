/**
 * 新版介面第 4 輪（PLN-077 · docx 第 7 章 S-01／S-02／S-03）：訊號 › 詢問與回覆。
 *
 *   npx tsx scripts/check-requests-master.mts
 *   npx tsx scripts/check-requests-master.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點：
 *   A. 左樹與總表：詢問與回覆是第一個節點；七個欄位；依處理順序分組；@ 提及（notice）與舊的已結案不進表
 *   B. 篩選：我提的、問我的、逾期、待確認、討論中；來源、向誰、類型、搜尋；左樹來源節點＝來源篩選
 *   C. 來源欄：hover 看原行前後各一行、跳到那一行；向公司顯示「公司」
 *   D. 已讀（SSOT-12）：打開頁面、J／K 移動不算；點開那一筆才寫 seenAt
 *   E. 列內展開回覆：Enter 送出走 commit()、選字中的 Enter 不送出；決策選項、延後（一次、要理由）、輕推都走 commit()
 *   F. 持續討論：只有發起人看得到「確認結論並結案」；結論寫進那一列；非發起人結案被擋
 *   G. LINE 判讀待確認：展開原話前後文、納入追蹤成正式詢問（原話存 origin、摘要是另一句）、Y 納入、X 忽略、自動展開下一則
 *   H. LINE 來的列：網站上只加站內備註（不算回覆）；「已在 LINE 回覆」才停止計時
 *   I. 成員視角：只看自己參與與向公司的；原話被遮蔽時只看摘要；發起人不是自己的討論不能結案
 *   J. 舊分頁的功能在左樹點得到：提醒、系統發現、通知、收工檢查、匯入 LINE 對話、處理紀錄、LINE 設定
 *   K. 伺服器的純函式：向公司誰回都算、站內備註不算回覆、origin 只寫一次、結論保留、非當事人看不到原話
 */
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { mountAll } from './operating-runtime-harness'
import { mergeRequestPayload } from '../src/lib/services/operating-request-merge'
import { classifyRequestScope, companyCommonStore, hideOthersPersonalRequests } from '../src/lib/services/operating-private-objects'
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
const HOUR = 3600e3

type Row = Record<string, unknown>
type Req = Row & { id: string; replies: Row[]; nudges: Row[] }
type DBish = Record<string, Array<Row & { id: string }>> & { requests: Req[]; changelog: Array<{ op: string; ent: string; label: string }> }
type Mounted = { root: HTMLElement; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): DBish } }

const now = Date.now()
const DONE_AT = Math.max(now - 3600e3, new Date(now).setHours(0, 0, 0, 0))
const base = (id: string, extra: Row): Row => ({ id, day: '', blockId: '', text: '', kind: 'ask', options: [], sentAt: now - 2 * HOUR, replies: [], nudges: [], pinged: {}, ...extra })
const LINE_ORIGIN = {
  kind: 'line',
  group: '柏翰內部群',
  speaker: '王志明會計師',
  speakerKey: '',
  toName: '',
  quote: '月結報表可以下週一再給嗎？',
  at: '2026-09-11 10:02',
  context: [
    { who: '戴宇星', text: '這週先對帳', at: '2026-09-11 09:58', hit: false },
    { who: '王志明會計師', text: '月結報表可以下週一再給嗎？', at: '2026-09-11 10:02', hit: true },
  ],
  conf: 'high',
  hint: '已 14 小時沒有我方發言',
}
function extraRequests(me: 'yz' | 'lily') {
  return [
    base('REQ-T-DISC', { from: 'lily', to: 'yz', text: '會計 SSOT 月結要不要改成每週對一次？', kind: 'discuss', sentAt: now - 30 * HOUR, replies: [{ w: 'yz', x: '我覺得可以先試一個月', at: now - 20 * HOUR, ts: '10:00:00' }] }),
    base('REQ-T-MYDISC', { from: 'yz', to: '*', text: 'tenant 測試資料誰來備？下週一要跑', kind: 'discuss', sentAt: now - 3 * HOUR }),
    base('REQ-T-CO', { from: 'yz', to: '*', text: '誰有柏翰的發票抬頭？', sentAt: now - 2 * HOUR }),
    // 「今天已回覆」要回覆落在今天：午夜後一小時內（CI 用 UTC，台北 08:00～09:00）把回覆時間夾在今天 00:00 之後
    base('REQ-T-DONE', { from: 'lily', to: 'yz', text: '教育訓練簡報要用新版 logo 嗎？', sentAt: DONE_AT - 3 * HOUR, firstReplyAt: DONE_AT, seenAt: DONE_AT - 2 * HOUR, replies: [{ w: 'yz', x: '要，用 v2', at: DONE_AT, ts: '10:20:00' }] }),
    base('REQ-T-OLD', { from: 'lily', to: 'yz', text: '上個月的舊問題', sentAt: now - 120 * HOUR, firstReplyAt: now - 110 * HOUR, resolvedAt: now - 100 * HOUR, seenAt: now - 119 * HOUR, replies: [{ w: 'yz', x: '好', at: now - 110 * HOUR, ts: '09:00:00' }] }),
    base('REQ-T-LY', { from: 'lily', to: 'yz', text: 'Lily 問宇星：展場燈具誰去借？', sentAt: now - 26 * HOUR }),
    base('REQ-T-NOTE', { from: 'lily', to: 'yz', text: '只是讓你看到的 @', kind: 'notice' }),
    base('REQ-T-LINE', {
      from: 'yz',
      to: '*',
      text: '王會計師在 LINE〈柏翰內部群〉的提問',
      via: 'line',
      sentAt: now - 3 * HOUR,
      origin: me === 'lily' ? { ...LINE_ORIGIN, quote: '', context: [], redacted: true } : LINE_ORIGIN,
    }),
  ]
}

async function mountWith(me: 'yz' | 'lily', company: boolean) {
  return (await mountAll(
    'showcase',
    runtimePath,
    (state) => {
      const data = state.data as Record<string, unknown>
      data.me = me
      ;(data as { requests?: unknown[] }).requests = extraRequests(me).filter((x) => company || x.to !== '*')
      return state
    },
    { walk: false },
  )) as unknown as Mounted
}
/** 舊程式碰到「向公司」的請求會在掛載時就壞掉（rqAv 讀不到人）：記一項失敗，拿掉那幾筆再繼續比。 */
async function mount(me: 'yz' | 'lily') {
  try {
    return await mountWith(me, true)
  } catch (error) {
    check(`掛載（${me}）：有向公司的請求也能打開`, false, String(error).slice(0, 120))
    return await mountWith(me, false)
  }
}

const r = await mount('yz')
const win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
const db = () => r.workbench.snapshot()
const R = (id: string) => db().requests.find((x) => x.id === id) as Req | undefined
const all = (sel: string, scope: ParentNode | null = r.root) => (scope ? Array.from(scope.querySelectorAll(sel)) : []) as HTMLElement[]
const one = (sel: string, scope: ParentNode | null = r.root) => (scope ? scope.querySelector(sel) : null) as HTMLElement | null
const rows = () => all('[data-ssot-tbl="srMaster"] tr.ssot-r')
const rowKey = (k: string) => one(`[data-ssot-tbl="srMaster"] tr.ssot-r[data-ssot-key="${k}"]`)
const rowText = (t: string) => rows().find((x) => text(x).includes(t))
const groupLabels = () => all('[data-ssot-tbl="srMaster"] tr.ssot-g').map((g) => text(g.querySelector('span')))
const click = async (el: Element | null | undefined, ms = 40) => {
  ;(el as HTMLElement | null)?.click()
  await tick(ms)
}
const keydown = async (el: Element | null | undefined, k: string, init: Record<string, unknown> = {}) => {
  el?.dispatchEvent(new win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }))
  await tick()
}
const chip = (label: string) => all('.ssot-filters .ssot-fc').find((b) => text(b).startsWith(label))
const tree = (node: string) => one(`.sr-tree [data-sr-node="${node}"]`)
const lastLog = () => db().changelog[0]
const toSignal = async () => {
  r.workbench.navigate('signal', 0)
  await tick(60)
}

/* A. 左樹與總表 ------------------------------------------------------- */
await toSignal()
const treeText = text(one('.sr-tree'))
check('A 左樹：訊號（詢問與回覆第一個、提醒、系統發現、通知、收工檢查）', /^訊號\s*詢問與回覆\s*\d+\s*提醒.*系統發現.*通知.*收工檢查/.test(treeText), treeText.slice(0, 80))
check('A 左樹：來源（日誌、LINE 群）與設定（我的 LINE 與推播、LINE 官方帳號、匯入 LINE 對話、處理紀錄）', /來源\s*日誌\s*\d+\s*(LINE · \S+\s*\d+\s*)*LINE · 柏翰客戶群\s*\d+\s*設定\s*我的 LINE 與推播\s*LINE 官方帳號\s*匯入 LINE 對話\s*處理紀錄/.test(treeText), treeText)
check('A 分頁列在訊號頁收起，入口全在左樹', !!one('#tabs.sr-hide'))
check('A 一張型別化表格', !!one('[data-ssot-tbl="srMaster"]') && rows().length >= 8, rows().length)
const heads = all('[data-ssot-tbl="srMaster"] thead th').map((th) => text(th))
check('A 欄位：狀態、誰 → 向誰、問了什麼 / 提了什麼、類型、來源、回覆、期限', JSON.stringify(heads) === JSON.stringify(['狀態', '誰 → 向誰', '問了什麼 / 提了什麼', '類型', '來源', '回覆', '期限']), heads)
check(
  'A 分組＝處理順序：需要現在處理 → 等回覆 → AI 從 LINE 找到 → 持續討論 → 今天已回覆',
  JSON.stringify(groupLabels()) === JSON.stringify(['需要現在處理', '等回覆', 'AI 從 LINE 找到 · 待確認 3（顯示 1 則，點標題展開）', '持續討論', '今天已回覆']),
  groupLabels(),
)
check('A 逾期的在「需要現在處理」：逾期未回、超過 Nh', /逾期未回/.test(text(rowKey('r:REQ-DEMO-1'))) && /超過 \d+h/.test(text(rowKey('r:REQ-DEMO-1'))), text(rowKey('r:REQ-DEMO-1')))
check('A 等我回／等對方，倒數在期限欄', /等我回/.test(text(rowKey('r:REQ-DEMO-3'))) && /等對方.*剩 \d+h/.test(text(rowKey('r:REQ-DEMO-2'))), [text(rowKey('r:REQ-DEMO-3')), text(rowKey('r:REQ-DEMO-2'))])
check('A 類型：一次性、決策 · 2 選 1、持續討論', /一次性/.test(text(rowKey('r:REQ-DEMO-1'))) && /決策 · 2 選 1/.test(text(rowKey('r:REQ-DEMO-3'))) && /持續討論/.test(text(rowKey('r:REQ-T-DISC'))))
check('A 今天已回覆：回覆數、花了多久', /已回覆.*1 則 · 我.*花 3h/.test(text(rowKey('r:REQ-T-DONE'))), text(rowKey('r:REQ-T-DONE')))
check('A 「只是讓他看到」的 @ 提及不進這張表（在通知）', !rowKey('r:REQ-T-NOTE'))
check('A 很久以前結案的不在總表（在處理紀錄）', !rowKey('r:REQ-T-OLD'))
const candShown = () => all('[data-ssot-tbl="srMaster"] tr.ssot-r').filter((x) => /待確認/.test(text(x.querySelector('.ssot-st')))).length
check('A LINE 判讀的待確認也在同一張表，預設只露 1 則（第 16 輪 S-01 after）', candShown() === 1, candShown())
await click(all('[data-ssot-tbl="srMaster"] tr.ssot-g').find((g) => /AI 從 LINE 找到/.test(text(g))))
check('A 點待確認的組標題展開全部 3 則（紫色待確認、AI 圖示）', candShown() === 3 && /點標題收起/.test(groupLabels().join('|')), candShown())
await click(all('[data-ssot-tbl="srMaster"] tr.ssot-g').find((g) => /AI 從 LINE 找到/.test(text(g))))
check('A 再點一次收回 1 則', candShown() === 1, candShown())
check('A 標題下摘要：問我的、我提的、LINE 待確認、收工', /問我的 \d+（逾期 2）.*我提的 \d+.*LINE 待確認 3.*(還不能收工：差 \d+ 件|可以收工)/.test(text(one('.sr-sum'))), text(one('.sr-sum')))
// 第 24 輪 G-01：視圖切換搬到頁頂右上（外框 .gs-hr），標題列只留主按鈕
check('A 主按鈕只有「發出詢問」＋表格／依對象／時間軸視圖（Owner #37）', (text(one('.gs-hr .ssot-seg[aria-label="視圖"]')) + text(one('.sr-head-r'))).replace(/\s/g, '') === '表格依對象時間軸發出詢問', text(one('.gs-hr')) + ' / ' + text(one('.sr-head-r')))

/* B. 篩選 ------------------------------------------------------------ */
const chips = all('.ssot-filters .ssot-fc').map(text)
check('B 快速篩選：全部／我提的／問我的／逾期／待確認／討論中（帶計數）', ['全部', '我提的', '問我的', '逾期', '待確認', '討論中'].every((l, i) => new RegExp('^' + l + '\\s*\\d').test(chips[i] || '')), chips)
await click(chip('我提的'))
const mine = rows().map((x) => x.getAttribute('data-ssot-key'))
check('B 我提的：只有我問出去的（含向公司、我開的討論）', mine.length > 0 && mine.every((k) => ['r:REQ-DEMO-2', 'r:REQ-T-CO', 'r:REQ-T-MYDISC', 'r:REQ-T-LINE'].includes(String(k))) && mine.includes('r:REQ-T-CO'), mine)
await click(chip('問我的'))
const tome = rows().map((x) => x.getAttribute('data-ssot-key'))
check('B 問我的：問我的（含已回覆、討論），不含我問出去的', tome.includes('r:REQ-DEMO-1') && tome.includes('r:REQ-DEMO-3') && tome.includes('r:REQ-T-DISC') && tome.includes('r:REQ-T-DONE') && !tome.includes('r:REQ-DEMO-2') && !tome.includes('r:REQ-T-CO'), tome)
await click(chip('逾期'))
check('B 逾期：只有需要現在處理的', rows().map((x) => x.getAttribute('data-ssot-key')).sort().join() === 'r:REQ-DEMO-1,r:REQ-T-LY', rows().map((x) => x.getAttribute('data-ssot-key')))
await click(chip('待確認'))
check('B 待確認：只有 LINE 判讀', rows().length === 3 && rows().every((x) => String(x.getAttribute('data-ssot-key')).startsWith('c:')))
await click(chip('討論中'))
check('B 討論中：只有持續討論', rows().map((x) => x.getAttribute('data-ssot-key')).sort().join() === 'r:REQ-T-DISC,r:REQ-T-MYDISC', rows().map((x) => x.getAttribute('data-ssot-key')))
await click(chip('全部'))
await click(tree('rq:line:柏翰客戶群'))
check('B 左樹來源節點＝來源篩選（LINE · 柏翰客戶群）', rows().length === 3 && rows().every((x) => /LINE · 柏翰客戶群/.test(text(x))) && !!one('.ssot-filters .ssot-fd.on'), rows().map(text))
await click(tree('rq:line:柏翰客戶群'))
check('B 再點一次取消來源篩選', rows().length >= 8, rows().length)
const s = one('[data-ssot-search="srMaster"]') as HTMLInputElement | null
if (s) {
  s.value = '補光燈'
  s.dispatchEvent(new win.Event('input', { bubbles: true }))
  await tick(60)
}
check('B 搜尋內容或人', rows().length === 1 && !!rowKey('r:REQ-DEMO-1'), rows().map(text))
const s2 = one('[data-ssot-search="srMaster"]') as HTMLInputElement | null
if (s2) {
  s2.value = ''
  s2.dispatchEvent(new win.Event('input', { bubbles: true }))
  await tick(60)
}
await click(all('.ssot-filters .ssot-fd').find((b) => text(b).startsWith('向誰')))
await click(all('#ssotPop .ssot-po').find((b) => /公司/.test(text(b))))
check('B 向誰：公司（全員）', rows().length >= 2 && rows().every((x) => /公司/.test(text(x.querySelector('.sr-who')))), rows().map((x) => text(x.querySelector('.sr-who'))))
await click(all('.ssot-filters .ssot-fd').find((b) => text(b).startsWith('向誰')))
await click(all('#ssotPop .ssot-po').find((b) => text(b).startsWith('全部')))
await click(all('.ssot-filters .ssot-fd').find((b) => text(b).startsWith('類型')))
await click(all('#ssotPop .ssot-po').find((b) => /決策/.test(text(b))))
check('B 類型：決策', rows().map((x) => x.getAttribute('data-ssot-key')).join() === 'r:REQ-DEMO-3')
await click(all('.ssot-filters .ssot-fd').find((b) => text(b).startsWith('類型')))
await click(all('#ssotPop .ssot-po').find((b) => text(b).startsWith('全部')))

/* C. 來源欄 ---------------------------------------------------------- */
const src1 = rowKey('r:REQ-DEMO-1')?.querySelector('.sr-src')
// assert-change: Owner r45-1（2026-12-07 第 45 輪）1440 寬來源欄不截字：格子裡的短標省掉「日誌 · 」（圖示已說是日誌），完整標籤仍在 aria-label，斷言同時查兩者
check('C 來源欄：日誌 · Lily 哪天 · 第幾行', /^Lily \d+\/\d+ · L\d+$/.test(text(src1?.querySelector('.sr-src-t'))) && /^來源：日誌 · Lily \d+\/\d+ · L\d+$/.test(src1?.getAttribute('aria-label') || ''), text(src1))
check('C hover 出原行（被問的那一行標出來）與跳到那一行', !!src1?.querySelector('.sr-pop .sr-pl.hit') && /週一拍攝要不要多加一台補光燈/.test(text(src1?.querySelector('.sr-pl.hit'))) && /跳到那一行/.test(text(src1?.querySelector('.sr-jump'))))
check('C 向公司：我 → 公司', /我\s*→\s*公司/.test(text(rowKey('r:REQ-T-CO')?.querySelector('.sr-who'))), text(rowKey('r:REQ-T-CO')?.querySelector('.sr-who')))
check('C LINE 列：來源是哪個群，誰問的是群組裡的人', /LINE · 柏翰內部群/.test(text(rowKey('r:REQ-T-LINE'))) && /王志明會計師\s*→\s*公司/.test(text(rowKey('r:REQ-T-LINE')?.querySelector('.sr-who'))), text(rowKey('r:REQ-T-LINE')))
check('C 當事人看得到原話（不是摘要）', /月結報表可以下週一再給嗎/.test(text(rowKey('r:REQ-T-LINE')?.querySelector('.sr-q'))))

/* D. 已讀只在打開那一筆 ----------------------------------------------- */
check('D 打開訊號頁不算已讀', !R('REQ-DEMO-1')?.seenAt)
const tbl = one('[data-ssot-tbl="srMaster"]')
await keydown(tbl, 'j')
await keydown(tbl, 'j')
check('D J／K 移動選取不算已讀', !R('REQ-DEMO-1')?.seenAt && !R('REQ-DEMO-3')?.seenAt && !one('tr.sr-xr'))
await click(rowKey('r:REQ-DEMO-1'))
check('D 點一列在下方展開', !!one('tr.sr-xr [data-sr-x="REQ-DEMO-1"]'))
check('D 點開那一筆才算已讀', Number(R('REQ-DEMO-1')?.seenAt) > 0)
check('D 別的列沒有因此變已讀', !R('REQ-DEMO-3')?.seenAt)

/* E. 列內展開：回覆、決策、延後、輕推 ---------------------------------- */
const x1 = one('[data-sr-x="REQ-DEMO-1"]')
check('E 展開區：原話、經過（送出、16 小時提醒推算、逾期）', /原話/.test(text(x1)) && /送出/.test(text(x1?.querySelector('.sr-tl'))) && /16 小時提醒（推算）/.test(text(x1?.querySelector('.sr-tl'))) && /逾期/.test(text(x1?.querySelector('.sr-tl'))), text(x1?.querySelector('.sr-tl')))
check('E 展開區：收到晚點處理、延後（只能一次）、結案、跳到那一行', ['收到，晚點處理', '延後（寫理由，只能一次）', '結案'].every((l) => all('.sr-acts .btn', x1 as ParentNode).some((b) => text(b).includes(l))) && /跳到那一行/.test(text(x1?.querySelector('.sr-xh'))))
const ta = one('[data-sr-input="REQ-DEMO-1"]') as HTMLTextAreaElement | null
if (ta) {
  ta.value = '要，我週六借一台補光'
  ta.dispatchEvent(new win.Event('input', { bubbles: true }))
}
await keydown(ta, 'Enter', { isComposing: true })
check('E 選字中的 Enter 不送出（IME）', !R('REQ-DEMO-1')?.firstReplyAt && (R('REQ-DEMO-1')?.replies.length || 0) === 0)
await keydown(ta, 'Enter', { shiftKey: true })
check('E Shift+Enter 不送出', !R('REQ-DEMO-1')?.firstReplyAt)
await keydown(one('[data-sr-input="REQ-DEMO-1"]'), 'Enter')
await tick(40)
check('E Enter 送出：走 commit()，計時停止', R('REQ-DEMO-1')?.replies.some((m) => m.x === '要，我週六借一台補光') && Number(R('REQ-DEMO-1')?.firstReplyAt) > 0 && lastLog()?.ent === '請求回覆', [R('REQ-DEMO-1')?.replies, lastLog()])
check('E 回完移到「今天已回覆」，剛回的那一則可以撤回', /已回覆/.test(text(rowKey('r:REQ-DEMO-1'))) && all('.sr-acts .btn', one('[data-sr-x="REQ-DEMO-1"]') as ParentNode).some((b) => /撤回/.test(text(b))))
await click(all('.sr-acts .btn', one('[data-sr-x="REQ-DEMO-1"]') as ParentNode).find((b) => /撤回/.test(text(b))))
check('E 撤回：走 commit()、字放回回覆框、回到等我回', !R('REQ-DEMO-1')?.firstReplyAt && lastLog()?.ent === '撤回回覆' && (one('[data-sr-input="REQ-DEMO-1"]') as HTMLTextAreaElement | null)?.value === '要，我週六借一台補光' && /逾期未回/.test(text(rowKey('r:REQ-DEMO-1'))), lastLog())
// 延後
await click(all('.sr-acts .btn', one('[data-sr-x="REQ-DEMO-1"]') as ParentNode).find((b) => /延後/.test(text(b))))
const di = one('[data-sr-defer="REQ-DEMO-1"]') as HTMLInputElement | null
check('E 延後：寫理由的輸入框', !!di)
await click(all('.sr-defer .btn').find((b) => text(b) === '延後'))
check('E 延後沒寫理由不行', !R('REQ-DEMO-1')?.deferReason)
const di2 = one('[data-sr-defer="REQ-DEMO-1"]') as HTMLInputElement | null
if (di2) di2.value = '等廠商週一報價'
await click(all('.sr-defer .btn').find((b) => text(b) === '延後'))
check('E 延後走 commit()，理由存在那一列（逾期紀錄保留）', R('REQ-DEMO-1')?.deferReason === '等廠商週一報價' && lastLog()?.ent === '請求延後' && !R('REQ-DEMO-1')?.firstReplyAt, [R('REQ-DEMO-1')?.deferReason, lastLog()])
check('E 延後只能一次：按鈕換成「已延後：理由」', !all('.sr-acts .btn', one('[data-sr-x="REQ-DEMO-1"]') as ParentNode).some((b) => /延後（寫理由/.test(text(b))) && /已延後：等廠商週一報價/.test(text(one('[data-sr-x="REQ-DEMO-1"]'))))
check('E 收工檢查的模態沒有因為延後而跳出來', !one('#modalWrap.on'))
// 決策
await click(rowKey('r:REQ-DEMO-3'))
check('E 決策列展開時是選項按鈕', all('.sr-opts .btn', one('[data-sr-x="REQ-DEMO-3"]') as ParentNode).length === 2)
await click(all('.sr-opts .btn', one('[data-sr-x="REQ-DEMO-3"]') as ParentNode)[1])
check('E 點選項即回覆，留下決策紀錄', R('REQ-DEMO-3')?.choice === 'B · 華山 2 館' && lastLog()?.ent === '決策回覆' && !!one('[data-sr-x="REQ-DEMO-3"] .rq-rec'), [R('REQ-DEMO-3')?.choice, lastLog()])
// 輕推
await click(rowKey('r:REQ-DEMO-2'))
const nudge = all('.sr-acts .btn', one('[data-sr-x="REQ-DEMO-2"]') as ParentNode).find((b) => /輕推|追蹤回覆/.test(text(b)))
check('E 我提的那一側：輕推＋已讀狀態', !!nudge && /已讀|未讀/.test(text(one('[data-sr-x="REQ-DEMO-2"] .sr-acts'))))
await click(nudge)
check('E 輕推走 commit()（重新整理後「已提醒 N 次」還在）', (R('REQ-DEMO-2')?.nudges.length || 0) === 1 && /請求輕推|請求追蹤/.test(String(lastLog()?.ent)) && /已提醒 1 次/.test(text(one('[data-sr-x="REQ-DEMO-2"]'))), lastLog())
// 向公司：別人也能回（這裡是我問的，展開後沒有回覆框以外的「等我回」動作）
await click(rowKey('r:REQ-T-CO'))
check('E 向公司的提問：我提的那一側不會出現「收到，晚點處理」', !all('.sr-acts .btn', one('[data-sr-x="REQ-T-CO"]') as ParentNode).some((b) => /收到/.test(text(b))))

/* F. 持續討論 ---------------------------------------------------------- */
await click(rowKey('r:REQ-T-MYDISC'))
const xd = one('[data-sr-x="REQ-T-MYDISC"]')
check('F 持續討論展開：左邊對話串、右邊目前結論（AI 沒接上只留 chip，不放說明段落）', !!xd?.querySelector('.sr-thread') && /目前結論/.test(text(xd)) && /AI 摘要 · 未接上/.test(text(xd)) && !xd?.querySelector('.sr-ai-slot') && !/這一輪還沒接上 AI/.test(text(xd)))
check('F 發起人看得到「確認結論並結案」與逐列「建成任務」的下一步', all('.btn', xd as ParentNode).some((b) => /確認結論並結案/.test(text(b))) && all('.sr-nexts .sr-next .btn', xd as ParentNode).some((b) => /建成任務/.test(text(b))))
await click(all('.btn', xd as ParentNode).find((b) => /確認結論並結案/.test(text(b))))
check('F 沒寫結論不能結案', !R('REQ-T-MYDISC')?.resolvedAt)
const ci = one('[data-sr-concl="REQ-T-MYDISC"]') as HTMLTextAreaElement | null
if (ci) {
  ci.value = 'Lily 週五前整理測試資料；缺的兩個欄位由戴宇星去問'
  ci.dispatchEvent(new win.Event('input', { bubbles: true }))
}
await click(all('.btn', one('[data-sr-x="REQ-T-MYDISC"]') as ParentNode).find((b) => /確認結論並結案/.test(text(b))))
const concl = R('REQ-T-MYDISC')?.conclusion as Row | undefined
check('F 確認結論並結案：結論寫進那一列（決策紀錄）、走 commit()', concl?.text === 'Lily 週五前整理測試資料；缺的兩個欄位由戴宇星去問' && concl?.by === 'yz' && Number(R('REQ-T-MYDISC')?.resolvedAt) > 0 && lastLog()?.ent === '討論結案', [concl, lastLog()])
await click(rowKey('r:REQ-T-DISC'))
const xo = one('[data-sr-x="REQ-T-DISC"]')
check('F 別人開的討論：沒有結案按鈕，寫明由發起人確認', !all('.btn', xo as ParentNode).some((b) => /確認結論並結案/.test(text(b))) && /由發起人 Lily 確認結論後結案/.test(text(xo)), text(xo).slice(0, 200))

/* G. LINE 判讀待確認 ------------------------------------------------- */
await click(chip('待確認'))
const firstCand = rows()[0]
await click(firstCand)
const xc = one('[data-sr-cand]')
check('G 展開：LINE 原話前後文（被判讀那句標出來）', !!xc?.querySelector('.sr-ctx .sr-bub.hit') && all('.sr-ctx .sr-bub', xc as ParentNode).length >= 2, text(xc?.querySelector('.sr-ctx')))
check('G 右側：這是什麼／向誰／類型／歸到專案；規則判讀・信心・只在本機判讀', /這是什麼/.test(text(xc)) && /向誰/.test(text(xc)) && /類型/.test(text(xc)) && /歸到專案/.test(text(xc)) && /規則判讀 · 信心(高|中) · 只在本機判讀/.test(text(xc)))
check('G 動作：納入追蹤、建成任務、併入既有、忽略…、稍後', ['納入追蹤', '建成任務', '併入既有', '忽略…', '稍後'].every((l) => all('.sr-acts .btn', xc as ParentNode).some((b) => text(b).includes(l))))
const candId = String(firstCand?.getAttribute('data-ssot-key')).slice(2)
const before = db().requests.length
// 類型選「持續討論」再納入
await click(all('.sr-seg button', xc as ParentNode).find((b) => text(b) === '持續討論'))
await click(all('.sr-acts .btn', one('[data-sr-cand]') as ParentNode).find((b) => /納入追蹤/.test(text(b))))
const adopted = db().requests.find((x) => (x.origin as Row | undefined)?.quote === '報價單可以分兩期付嗎？') as Req | undefined
check('G 納入追蹤：變成正式詢問（走 commit()）', db().requests.length === before + 1 && !!adopted && /請求|持續討論/.test(String(lastLog()?.ent)), lastLog())
check('G 向公司、持續討論、來源 LINE', adopted?.to === '*' && adopted?.kind === 'discuss' && adopted?.from === 'yz' && adopted?.via === 'line')
check('G 原話與前後文存在 origin；其他人看到的摘要是另一句', !!adopted && String(adopted.text) !== String((adopted.origin as Row).quote) && /在 LINE〈柏翰客戶群〉的提問/.test(String(adopted.text)) && Array.isArray((adopted.origin as Row).context), adopted?.text)
check('G 納入後自動展開下一則待確認', !!one('[data-sr-cand]') && one('[data-sr-cand]')?.getAttribute('data-sr-cand') !== candId)
const next = String(one('[data-sr-cand]')?.getAttribute('data-sr-cand'))
await keydown(one('[data-ssot-tbl="srMaster"]'), 'y')
await tick(40)
const promise = db().requests.find((x) => x.kind === 'promise') as Req | undefined
check('G Y 納入：承諾變成「我答應的」，期限來自原話', !!promise && promise.from === 'yz' && /^\d{4}-\d{2}-\d{2}$/.test(String(promise.due)) && (promise.origin as Row)?.speakerKey === 'yz', promise)
check('G 下一則自動展開', !!one('[data-sr-cand]') && one('[data-sr-cand]')?.getAttribute('data-sr-cand') !== next)
await keydown(one('[data-ssot-tbl="srMaster"]'), 'x')
check('G X 忽略：開出四個理由', all('#ssotPop .ssot-po').map(text).join('|').includes('不是請求') && all('#ssotPop .ssot-po').length === 4, all('#ssotPop .ssot-po').map(text))
await click(all('#ssotPop .ssot-po').find((b) => /判讀錯誤/.test(text(b))))
check('G 忽略後沒有待確認了', rows().length === 0 && !one('[data-sr-cand]'))
await click(chip('全部'))
check('G 承諾出現在總表：我 → 對方、我答應的、類型承諾', /我答應的|逾期未做/.test(text(rowKey('r:' + promise?.id))) && /承諾/.test(text(rowKey('r:' + promise?.id))) && /我\s*→\s*王志明會計師/.test(text(rowKey('r:' + promise?.id)?.querySelector('.sr-who'))), text(rowKey('r:' + promise?.id)))
await click(tree('handled'))
check('J 處理紀錄：分流過的 LINE 判讀（納入追蹤、忽略）＋結案的詢問', /納入追蹤/.test(text(one('#inner'))) && /忽略/.test(text(one('#inner'))) && /上個月的舊問題/.test(text(one('#inner'))) && /結論：Lily 週五前整理測試資料/.test(text(one('#inner'))))

/* H. LINE 來的列：站內備註不算回覆 ------------------------------------- */
await click(tree('rq'))
await click(rowKey('r:REQ-T-LINE'))
const xl = one('[data-sr-x="REQ-T-LINE"]')
check('H LINE 列：回覆框是「站內備註」，寫明不會貼到 LINE 群', /不會貼到 LINE 群/.test((one('[data-sr-input="REQ-T-LINE"]') as HTMLTextAreaElement | null)?.placeholder || '') && /加備註/.test(text(xl)))
const tl = one('[data-sr-input="REQ-T-LINE"]') as HTMLTextAreaElement | null
if (tl) {
  tl.value = '已請 Lily 在群裡回'
  tl.dispatchEvent(new win.Event('input', { bubbles: true }))
}
await keydown(tl, 'Enter')
const lr = R('REQ-T-LINE')
check('H 站內備註走 commit()、標成 note、不算回覆（計時沒停）', lr?.replies.some((m) => m.note === true && m.x === '已請 Lily 在群裡回') && !lr?.firstReplyAt && lastLog()?.ent === '站內備註', [lr?.replies, lr?.firstReplyAt])
await click(all('.sr-acts .btn', one('[data-sr-x="REQ-T-LINE"]') as ParentNode).find((b) => /已在 LINE 回覆/.test(text(b))))
check('H 「已在 LINE 回覆」才停止計時', Number(R('REQ-T-LINE')?.firstReplyAt) > 0 && lastLog()?.ent === '請求回覆')

/* J. 舊分頁的功能點得到 ------------------------------------------------ */
const nodeText = async (node: string) => {
  await click(tree(node), 60)
  return text(one('#inner'))
}
check('J 提醒：回覆規則推算的提醒表', /提醒/.test(await nodeText('remind')) && !!one('#inner .ssot-tbl, #inner .ssot-empty'))
check('J 系統發現：確定訊號（類型篩選、標記已處理）', /確定訊號/.test(await nodeText('find')))
check('J 通知：通知表（S-06）', /通知/.test(await nodeText('notify')) && (!!one('#inner [data-ssot-tbl="sdNotify"] tr.ssot-r') || /沒有通知/.test(text(one('#inner')))))
// 第 24 輪 G-01：頁名在外殼麵包屑（左樹搬到外框），改驗「內容＋麵包屑」
check('J 收工檢查：狀態＋「確認收工」（S-07 唯一的家；原本是看板底部的狀態列與「我收工了」）', /收工檢查/.test((await nodeText('close')) + text(one('.gs-crumb'))) && /還差 \d+ 件才能收工|可以收工|已收工/.test(text(one('#inner [data-sd-closebar]'))) && /確認收工/.test(text(one('#inner [data-sd-confirm-close]'))))
check('J 匯入 LINE 對話：貼上／選檔', /匯入 LINE 對話/.test(await nodeText('import')) && !!one('#sgRaw'))
check('J 我的 LINE 與推播', /我的 LINE/.test(await nodeText('myline')) && /推播預覽/.test(text(one('#inner'))))
check('J LINE 官方帳號（開通四步）', /LINE 官方帳號/.test(await nodeText('official')) && /webhook/.test(text(one('#inner'))))
r.workbench.navigate('signal', 2)
await tick(60)
check('J 舊連結 nav(signal, 2) 落在處理紀錄', /處理紀錄/.test(text(one('#inner .om-title'))))
r.workbench.navigate('signal', 0)
await tick(60)
check('J 舊連結 nav(signal, 0) 回到詢問與回覆', /詢問與回覆/.test(text(one('#inner .om-title'))))
check('A–J 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
r.workbench.destroy()

/* I. 成員視角 ---------------------------------------------------------- */
const m = await mount('lily')
const mOne = (sel: string) => m.root.querySelector(sel) as HTMLElement | null
const mAll = (sel: string, scope: ParentNode | null = m.root) => (scope ? Array.from(scope.querySelectorAll(sel)) : []) as HTMLElement[]
const mDb = () => m.workbench.snapshot()
m.workbench.navigate('signal', 0)
await tick(80)
const mRow = (k: string) => mOne(`[data-ssot-tbl="srMaster"] tr.ssot-r[data-ssot-key="${k}"]`)
check('I 成員：Lily 問宇星的，在 Lily 這邊是「我提的」', /逾期未回/.test(text(mRow('r:REQ-T-LY'))) && /我\s*→\s*戴宇星/.test(text(mRow('r:REQ-T-LY')?.querySelector('.sr-who'))), text(mRow('r:REQ-T-LY')))
check('I 成員：向公司的提問也在（問我的）', !!mRow('r:REQ-T-CO') && /等我回/.test(text(mRow('r:REQ-T-CO'))))
check('I 成員：原話被遮蔽時只看摘要（Owner #4）', /王會計師在 LINE〈柏翰內部群〉的提問/.test(text(mRow('r:REQ-T-LINE')?.querySelector('.sr-q'))) && !/月結報表可以下週一再給嗎/.test(text(mRow('r:REQ-T-LINE'))) && /摘要/.test(text(mRow('r:REQ-T-LINE'))))
await click(mRow('r:REQ-T-LINE'))
check('I 成員：展開也只寫「原話只給當事人與負責人」', /原話只給當事人與負責人/.test(text(mOne('[data-sr-x="REQ-T-LINE"]'))))
check('I 成員：展開向公司的提問寫 seenAt（打開那一筆）', Number(mDb().requests.find((x) => x.id === 'REQ-T-LINE')?.seenAt) > 0)
await click(mRow('r:REQ-T-MYDISC'))
const mx = mOne('[data-sr-x="REQ-T-MYDISC"]')
check('I 成員：宇星開的討論，Lily 不能確認結論並結案', !mAll('.btn', mx as ParentNode).some((b) => /確認結論並結案/.test(text(b))) && /由發起人 戴宇星 確認結論後結案/.test(text(mx)))
await click(mRow('r:REQ-T-CO'))
const cta = mOne('[data-sr-input="REQ-T-CO"]') as HTMLTextAreaElement | null
if (cta) {
  cta.value = '抬頭是柏翰科技股份有限公司'
  cta.dispatchEvent(new (m.root.ownerDocument.defaultView as unknown as typeof globalThis).Event('input', { bubbles: true }))
}
cta?.dispatchEvent(new (m.root.ownerDocument.defaultView as unknown as typeof globalThis).KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
await tick(60)
const co = mDb().requests.find((x) => x.id === 'REQ-T-CO') as Req | undefined
check('I 成員：向公司的提問，Lily 也能就地回覆（計時停止）', co?.replies.some((x) => x.w === 'lily') && Number(co?.firstReplyAt) > 0, co?.replies)
check('I 成員全程沒有 runtime 錯誤', m.errors.length === 0, m.errors.slice(0, 3))
m.workbench.destroy()

/* K. 伺服器的純函式 ----------------------------------------------------- */
{
  const t0 = 1764900000000
  const k1 = mergeRequestPayload(null, { replies: [{ w: 'lily', x: '我知道', at: t0 + 1000 }] }, { from: 'yz', to: '*' })
  check('K 向公司：發問以外的人回覆就算回覆', k1.firstReplyAt === t0 + 1000)
  const k2 = mergeRequestPayload(null, { replies: [{ w: 'yz', x: '自己補一句', at: t0 + 1000 }] }, { from: 'yz', to: '*' })
  check('K 向公司：發問的人自己補充不算回覆', k2.firstReplyAt === null)
  const k3 = mergeRequestPayload(null, { replies: [{ w: 'lily', x: '站內備註', at: t0 + 1000, note: true }] }, { from: 'yz', to: 'lily' })
  check('K 站內備註不算回覆', k3.firstReplyAt === null)
  const origin = { ...LINE_ORIGIN }
  const k4 = mergeRequestPayload({ origin }, { origin: { ...origin, quote: '', redacted: true } }, { from: 'yz', to: '*' })
  check('K origin 只寫一次：遮蔽過的副本蓋不掉原話', (k4 as Row & { origin?: Row }).origin?.quote === LINE_ORIGIN.quote)
  const k5 = mergeRequestPayload({ origin }, { replies: [{ w: 'yz', x: '已在 LINE 回覆', at: t0 + 2000, line: true }] }, { from: 'yz', to: '*' })
  check('K LINE 來的列：記下「已在 LINE 回覆」就算回覆', k5.firstReplyAt === t0 + 2000)
  const k6 = mergeRequestPayload({ conclusion: { text: '每週對一次', by: 'yz', at: t0 }, resolvedAt: t0 }, { conclusion: null, resolvedAt: null }, { from: 'yz', to: 'lily' })
  check('K 結論一旦寫入就保留（舊副本清不掉）', (k6 as Row & { conclusion?: Row }).conclusion?.text === '每週對一次' && k6.resolvedAt === t0)
  const k7 = mergeRequestPayload(null, { replies: [], nudges: [] }, { from: 'yz', to: 'lily' })
  check('K 沒有新欄位時，合併結果不多帶 origin／conclusion／due', !('origin' in k7) && !('conclusion' in k7) && !('due' in k7))
  const scoped = classifyRequestScope([{ id: 'a', from: 'yz', to: '*', blockId: '' }, { id: 'b', from: 'yz', to: 'lily', blockId: '' }], new Set())
  check('K 向公司的提問是公司範圍（每個席位讀得到）', scoped[0].scope === 'company' && scoped[1].scope === 'personal')
  const redact = (privateObjects as Record<string, unknown>).redactRequestOrigins as
    | ((store: Record<string, unknown>, seats: string[], full: boolean) => { requests: Row[] })
    | undefined
  const store = { requests: [{ id: 'a', from: 'yz', to: '*', origin }, { id: 'b', from: 'yz', to: 'lily', origin }, { id: 'c', from: 'yz', to: '*', origin: { ...origin, speakerKey: 'lily' } }] }
  const forLily = redact ? redact(hideOthersPersonalRequests({ requests: classifyRequestScope(store.requests, new Set()) }, ['lily']), ['lily'], false).requests : []
  check('K 非當事人（向公司、不是自己說的）看不到原話（Owner #4）', (forLily.find((x) => x.id === 'a')?.origin as Row | undefined)?.quote === '' && (forLily.find((x) => x.id === 'a')?.origin as Row | undefined)?.redacted === true)
  check('K 被問的人、原話是自己說的，看得到原話', (forLily.find((x) => x.id === 'b')?.origin as Row | undefined)?.quote === LINE_ORIGIN.quote && (forLily.find((x) => x.id === 'c')?.origin as Row | undefined)?.quote === LINE_ORIGIN.quote)
  const forOwner = redact ? redact(store, ['yz'], true).requests : []
  check('K 負責人看得到原話', (forOwner[0]?.origin as Row | undefined)?.quote === LINE_ORIGIN.quote)
  const common = companyCommonStore({ requests: [{ id: 'a', from: 'yz', to: '*', scope: 'company', origin }] }, new Map()) as { requests: Row[] }
  check('K AI 共享語料裡的 LINE 原話一律遮蔽', (common.requests[0]?.origin as Row | undefined)?.quote === '')
}

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
