/**
 * 新版介面第 16 輪（PLN-077 · docx 第 7 章 S-04～S-08，並修 S-01～S-03 的對照稽核）：訊號。
 *
 *   npx tsx scripts/check-signal-desk.mts
 *   npx tsx scripts/check-signal-desk.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點：
 *   A. S-04 提醒：三組（接下來／自動／已送出）、六欄、待確認標推測依據；改時間浮層（快選、自訂、確認並排定、
 *      取消、會私訊誰）走 commit()；浮層開著時換篩選，送出仍寫回原本那一筆；新增提醒；日曆；送出的樣子（-b）
 *      按「完成了」「1 小時後再提醒」回寫到那一列
 *   B. S-05 系統發現：同一任務多個原因合併成一列；類型白話；右側唯讀檢查器（打開任務、標記已處理、最近動靜）；
 *      標記已處理寫 signal.done、列消失；依專案視圖
 *   C. S-06 通知：一張表、未讀藍點；全部標為已讀不洗掉「請你回覆」（D1）；點「請你回覆」跳到 S-01 展開那一列；
 *      取消 20 則上限（載入更早的）；鈴鐺小浮層（最近 4 則、在訊號看全部）
 *   D. S-07 收工檢查：三組；擋收工時底部紅條＋確認收工停用；就地寫延後理由後不再擋、資料走 commit()；
 *      今日議題「明天」；別頁的「我收工了」開到這一頁；右側「收工後」
 *   E. S-08 處理紀錄：回覆、延後（只能一次）、結案、標記已處理、取消提醒都在；放回（signal.done 拿掉）；時間軸視圖
 *   F. S-01 稽核：訊號頁沒有紅色逾期橫幅；表格｜依對象｜時間軸；待確認預設 1 則；問了什麼欄有最小寬度；頭像有尺寸
 *   G. 成員視角：別人之間的提醒不在 DOM、title、data-* 裡
 *   H. 提醒送出規則（純函式）：預設關閉、只推本人、封鎖改站內、每日上限
 */
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { mountAll } from './operating-runtime-harness'
import { parseReminderPostback, planReminderDispatch, reminderPostbackPatch, reminderPushConfig, reminderPushText } from '../src/lib/services/operating-reminder-plan'
import { sanitizeLineEvent } from '../src/lib/line/line-webhook-contract'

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
const tick = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms))
const text = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()
const HOUR = 3600e3
type Row = Record<string, unknown>
type DBish = Record<string, unknown> & { requests: Row[]; reminders: Row[]; changelog: Array<{ op: string; ent: string; label: string }>; signalDone: Record<string, boolean>; todayIssues: Row[]; dayClose: Record<string, Record<string, string>> }
type Mounted = { root: HTMLElement; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): DBish } }

const now = Date.now()
const future = (h: number) => now + h * HOUR
const REMINDERS = [
  { id: 'RMD-T-PEND', who: 'yz', by: 'yz', text: '寄報價單給柏翰', at: future(30), st: 'pending', guess: '下週一早上', src: { kind: 'line', label: 'LINE 圓展內部群', ref: '' }, task: '', ch: 'site', sentAt: 0, via: '', fail: '', snoozed: 0, created: now },
  { id: 'RMD-T-SCHED', who: 'yz', by: 'lily', text: '交教育訓練簡報定稿', at: future(20), st: 'scheduled', guess: '', src: { kind: 'journal', label: '日誌 12/04 · L8', ref: '' }, task: '', ch: 'site', sentAt: 0, via: '', fail: '', snoozed: 0, created: now },
  { id: 'RMD-T-SENT', who: 'yz', by: 'yz', text: '營業稅申報資料給會計師', at: now - 2 * HOUR, st: 'sent', guess: '', src: { kind: 'journal', label: '日誌 12/02 · L3', ref: '' }, task: '', ch: 'line', sentAt: now - 2 * HOUR, via: 'line', fail: '', snoozed: 0, created: now },
  { id: 'RMD-T-FAIL', who: 'lily', by: 'yz', text: '確認攝影棚租約', at: now - 20 * HOUR, st: 'failed', guess: '', src: { kind: 'journal', label: '日誌 12/03 · L6', ref: '' }, task: '', ch: 'line', sentAt: now - 20 * HOUR, via: 'site', fail: 'Lily 封鎖官方帳號', snoozed: 0, created: now },
  { id: 'RMD-T-LILYONLY', who: 'lily', by: 'lily', text: 'Lily 自己的私事提醒', at: future(5), st: 'scheduled', guess: '', src: { kind: 'manual', label: '', ref: '' }, task: '', ch: 'site', sentAt: 0, via: '', fail: '', snoozed: 0, created: now },
  { id: 'RMD-T-YZONLY', who: 'yz', by: 'yz', text: '宇星自己的私事提醒', at: future(6), st: 'scheduled', guess: '', src: { kind: 'manual', label: '', ref: '' }, task: '', ch: 'site', sentAt: 0, via: '', fail: '', snoozed: 0, created: now },
]
const base = (id: string, extra: Row): Row => ({ id, day: '', blockId: '', text: '', kind: 'ask', options: [], sentAt: now - 2 * HOUR, replies: [], nudges: [], pinged: {}, ...extra })
const notices = Array.from({ length: 45 }, (_, i) => base(`REQ-T-N${i}`, { from: 'lily', to: 'yz', text: `只是讓你看到第 ${i} 則`, kind: 'notice', sentAt: now - (i + 3) * HOUR }))

async function mount(me: 'yz' | 'lily', extra: (data: Record<string, unknown>) => void = () => {}) {
  return (await mountAll(
    'showcase',
    runtimePath,
    (state) => {
      const data = state.data as Record<string, unknown>
      data.me = me
      data.reminders = REMINDERS.filter((r) => r.who === me || r.by === me).map((r) => JSON.parse(JSON.stringify(r)))
      data.requests = [
        base('REQ-T-LATE', { from: 'lily', to: 'yz', text: '週一拍攝要不要多加一台補光燈？', sentAt: now - 30 * HOUR }),
        base('REQ-T-ASK', { from: 'lily', to: 'yz', text: '秋季展場地要選 A 還是 B？', sentAt: now - 3 * HOUR }),
        base('REQ-T-DONE', { from: 'lily', to: 'yz', text: '教育訓練簡報要用新版 logo 嗎？', sentAt: now - 4 * HOUR, firstReplyAt: now - HOUR, seenAt: now - 3 * HOUR, replies: [{ w: 'yz', x: '要，用 v2', at: now - HOUR, ts: '10:20:00' }] }),
        base('REQ-T-RES', { from: 'lily', to: 'yz', text: '燈具廠商報價要不要再比一家？', sentAt: now - 60 * HOUR, seenAt: now - 59 * HOUR, deferReason: '等廠商週一回', deferredAt: now - 34 * HOUR, firstReplyAt: now - 30 * HOUR, resolvedAt: now - 30 * HOUR, replies: [{ w: 'yz', x: '比過了', at: now - 30 * HOUR, ts: '10:00:00' }] }),
        ...notices,
      ]
      extra(data)
      return state
    },
    { walk: false },
  )) as unknown as Mounted
}

const r = await mount('yz')
const win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
const db = () => r.workbench.snapshot()
const RM = (id: string) => db().reminders.find((x) => x.id === id)
const all = (sel: string, scope: ParentNode | null = r.root) => (scope ? Array.from(scope.querySelectorAll(sel)) : []) as HTMLElement[]
const one = (sel: string, scope: ParentNode | null = r.root) => (scope ? scope.querySelector(sel) : null) as HTMLElement | null
const click = async (el: Element | null | undefined, ms = 40) => {
  ;(el as HTMLElement | null)?.click()
  await tick(ms)
}
const tree = (node: string) => one(`.sr-tree [data-sr-node="${node}"]`)
const chip = (label: string) => all('.ssot-filters .ssot-fc').find((b) => text(b).startsWith(label))
const rowsOf = (id: string) => all(`[data-ssot-tbl="${id}"] tr.ssot-r`)
const groupsOf = (id: string) => all(`[data-ssot-tbl="${id}"] tr.ssot-g`).map((g) => text(g.querySelector('span')))
const lastLog = () => db().changelog[0]
const typeIn = (el: HTMLInputElement | null, v: string) => {
  if (!el) return
  el.value = v
  el.dispatchEvent(new win.Event('input', { bubbles: true }))
  el.dispatchEvent(new win.Event('change', { bubbles: true }))
}
const pop = () => one('#sdPopWrap.on #sdPop')
const localDay = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

r.workbench.navigate('signal', 0)
await tick(80)

/* F. S-01 稽核 --------------------------------------------------------- */
check('F 訊號頁沒有紅色逾期橫幅（after 沒有；收工檢查左樹 !N 與總表「需要現在處理」已涵蓋）', !one('#rqAlarm .rq-alarm'))
r.workbench.navigate('project', 0)
await tick(60)
check('F 其他頁的逾期橫幅不受影響（由 A 線第 24 輪全域外殼決定）', !!one('#rqAlarm .rq-alarm'))
r.workbench.navigate('signal', 0)
await tick(60)
// 第 24 輪 G-01：視圖切換在外殼右上（.gs-hr）
check('F 視圖：表格｜依對象｜時間軸（Owner #37）', all('.gs-hr .ssot-seg[aria-label="視圖"] button').map(text).join('|') === '表格|依對象|時間軸')
await click(all('.gs-hr .ssot-seg[aria-label="視圖"] button').find((b) => text(b) === '時間軸'))
const tl = groupsOf('srMaster')
check('F 時間軸：依日期分組、新的在上（今天第一組）', tl[0] === '今天' && tl.length >= 2, tl)
await click(all('.gs-hr .ssot-seg[aria-label="視圖"] button').find((b) => text(b) === '表格'))
check('F 待確認預設只露 1 則（點標題展開）', /顯示 1 則，點標題展開/.test(groupsOf('srMaster').join('|')), groupsOf('srMaster'))
const style = String((await import(runtimePath ? runtimePath.replace(/runtime\.js$/, 'styles.ts') : '../src/components/yuanzhan/v5/styles.ts').catch(() => ({ v5Styles: '' }))).v5Styles || '')
check('F 「問了什麼」是最寬的一欄、一列一行（固定欄寬、內容欄拿剩下的，hover 看全文）', /\[data-ssot-tbl="srMaster"\]\{table-layout:fixed\}/.test(style) && /td\[data-col="text"\] \.sr-q\{display:inline-block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap/.test(style))
check('F 型別化表格的頭像有尺寸（圓形，不是細框字母）', /\.ssot-avs \.av,\.sr-who \.av\{width:20px;height:20px;border-radius:50%/.test(style))
// assert-change: Owner r45-1（2026-12-07 第 45 輪）1440 寬「誰 → 向誰」「來源」不截字：136 → 152（內容欄仍是最寬的一欄，1180 以下來源欄照舊收起）
check('F 欄寬：誰 → 向誰 152、來源 152、回覆 104（原本 190／200／140 把內容欄擠到 160px）', /data-col="who" style="width:152px"/.test(one('[data-ssot-tbl="srMaster"] thead')?.innerHTML || '') && /data-col="src" style="width:152px"/.test(one('[data-ssot-tbl="srMaster"] thead')?.innerHTML || '') && /data-col="reply" style="width:104px"/.test(one('[data-ssot-tbl="srMaster"] thead')?.innerHTML || ''))

/* A. S-04 提醒 --------------------------------------------------------- */
await click(tree('remind'), 60)
check('A 左樹「提醒」帶未送出的數（待確認＋已排定＋自動）', /提醒\s*\d+/.test(text(tree('remind'))))
const heads = all('[data-ssot-tbl="sdRemind"] thead th').map(text)
check('A 欄位：狀態、什麼時候、提醒誰、內容、誰設的 · 從哪裡、方式', JSON.stringify(heads) === JSON.stringify(['狀態', '什麼時候', '提醒誰', '內容', '誰設的 · 從哪裡', '方式']), heads)
const rg = groupsOf('sdRemind')
check('A 分組：接下來 → 自動（回覆規則，不能改）→ 已送出', rg[0] === '接下來' && rg.includes('自動（回覆規則，不能改）') && rg[rg.length - 1] === '已送出', rg)
const pendRow = () => one('[data-ssot-tbl="sdRemind"] tr.ssot-r[data-ssot-key="m:RMD-T-PEND"]')
check('A 待確認：標推測依據「AI 推測「下週一早上」」', /待確認/.test(text(pendRow())) && /AI 推測「下週一早上」/.test(text(pendRow())), text(pendRow()))
check('A 幫我設的：誰設的 · 從哪裡寫「Lily · 日誌 12/04 · L8」', /Lily · 日誌 12\/04 · L8/.test(text(one('[data-ssot-key="m:RMD-T-SCHED"]'))))
check('A 送不到的列：狀態「送不到」、方式「改站內通知」、原因在列上', /送不到/.test(text(one('[data-ssot-key="m:RMD-T-FAIL"]'))) && /改站內通知/.test(text(one('[data-ssot-key="m:RMD-T-FAIL"]'))) && /封鎖官方帳號/.test(text(one('[data-ssot-key="m:RMD-T-FAIL"]'))))
const autoRow = all('[data-ssot-tbl="sdRemind"] tr.ssot-r').find((x) => /^a:/.test(String(x.getAttribute('data-ssot-key'))))
check('A 自動提醒（16 小時、逾期每 4 小時）列出來、標「推算」、不能改時間', !!autoRow && /推算/.test(text(autoRow)) && /自動/.test(text(autoRow)) && !autoRow?.querySelector('[data-sd-when]'), text(autoRow))
await click(one('[data-sd-when="RMD-T-PEND"]'))
check('A 點「什麼時候」開小浮層：今天 18:00／明天 09:00／下週一 09:00 快選＋自訂日期時間', !!pop() && all('#sdPop .sd-qt').some((b) => /明天 09:00/.test(text(b))) && all('#sdPop .sd-qt').some((b) => /下週一 09:00/.test(text(b))) && !!one('#sdPopDate') && !!one('#sdPopTime'))
check('A 浮層有「確認並排定」「取消這個提醒」與會私訊誰（沒連結就寫改站內）', /確認並排定/.test(text(pop())) && /取消這個提醒/.test(text(pop())) && /(會私訊 戴宇星 本人|沒連結 LINE，到時改站內通知)/.test(text(pop())), text(pop()))
// 浮層開著時換篩選（重畫），送出仍寫回原本那一筆（自我檢查 4）
await click(all('#sdPop .sd-qt').find((b) => /明天 09:00/.test(text(b))))
const picked = (one('#sdPopDate') as HTMLInputElement | null)?.value
r.root.querySelector<HTMLElement>('.ssot-filters .ssot-fc:nth-child(3)')?.click()
await tick(40)
await click(one('[data-sd-confirm="RMD-T-PEND"]'))
const pend = RM('RMD-T-PEND')
check('A 確認並排定：寫回原本那一筆（st=scheduled、時間＝明天 09:00），走 commit()', pend?.st === 'scheduled' && new Date(Number(pend?.at)).getHours() === 9 && picked === localDay(Number(pend?.at)) && lastLog()?.ent === '提醒', [pend, lastLog()])
check('A 其他提醒沒被改到', RM('RMD-T-SCHED')?.st === 'scheduled' && RM('RMD-T-SCHED')?.at === REMINDERS[1].at)
await click(chip('全部'))
await click(one('[data-sd-when="RMD-T-SCHED"]'))
await click(one('[data-sd-cancel="RMD-T-SCHED"]'))
check('A 取消這個提醒：st=cancelled（整筆保留，不刪），從表上收起', RM('RMD-T-SCHED')?.st === 'cancelled' && !one('[data-ssot-key="m:RMD-T-SCHED"]') && db().reminders.filter((x) => !String(x.id).startsWith('RMD-FR-')).length === 5, RM('RMD-T-SCHED'))
const fr = db().reminders.filter((x) => String(x.id).startsWith('RMD-FR-'))
check('A 金流節奏「提前 N 天提醒」接進提醒表：同一張表、已排定、來源是節奏規則（負責人打開時補上）', fr.length >= 1 && fr.every((x) => x.st === 'scheduled' && (x.src as Row)?.kind === 'rhythm' && Number(x.at) > now), fr.slice(0, 2))
const frN = fr.length
await click(tree('rq'))
await click(tree('remind'), 60)
check('A 節奏提醒不會重複建（固定 id）', db().reminders.filter((x) => String(x.id).startsWith('RMD-FR-')).length === frN)
await click(one('[data-sd-new]'))
typeIn(one('#sdNewText') as HTMLInputElement, '整理驗收報告')
const sel = one('#sdNewWho') as HTMLSelectElement | null
if (sel) sel.value = 'lily'
await click(all('#sdPop .sd-qt').find((b) => /明天 09:00/.test(text(b))))
await click(one('[data-sd-new-save]'))
const created = db().reminders.find((x) => x.text === '整理驗收報告')
check('A 新增提醒：提醒 Lily、我設的、已排定、走 commit()', created?.who === 'lily' && created?.by === 'yz' && created?.st === 'scheduled' && lastLog()?.op === 'create' && lastLog()?.ent === '提醒', [created, lastLog()])
await click(one('[data-sd-new]'))
typeIn(one('#sdNewText') as HTMLInputElement, '下週一早上寄樣品給柏翰')
await tick(30)
check('A 新增提醒：從句子推測時間並寫出依據', /推測 .*依據「下週一 早上」/.test(text(one('#sdNewGuess'))), text(one('#sdNewGuess')))
await click(one('[data-sd-new-save]'))
const guessed = db().reminders.find((x) => x.text === '下週一早上寄樣品給柏翰')
check('A 推測的時間先是「待確認」（確認前不會送出），時間是下週一 09:00', guessed?.st === 'pending' && guessed?.guess === '下週一 早上' && new Date(Number(guessed?.at)).getDay() === 1 && new Date(Number(guessed?.at)).getHours() === 9, guessed)
await click(chip('待確認'))
check('A 篩選「待確認」：只剩剛推測的那一則', rowsOf('sdRemind').length === 1 && /下週一早上寄樣品/.test(text(rowsOf('sdRemind')[0])))
await click(chip('全部'))
await click(one('[data-sd-view="cal"]'))
check('A 日曆視圖：七天分布', all('[data-sd-cal] .sd-cal-d').length === 7 && /整理驗收報告/.test(text(one('[data-sd-cal]'))))
await click(one('[data-sd-view="table"]'))
await click(one('[data-sd-look]'))
check('A 送出的樣子（-b）：本人手機上的 LINE 私訊＋按鈕回寫表＋只私訊本人', /本人手機上的 LINE 私訊長這樣/.test(text(one('#inner'))) && /按鈕回寫到哪裡/.test(text(one('#inner'))) && /只私訊本人/.test(text(one('#inner'))) && !!one('[data-sd-look-done]'))
const lookId = String(one('[data-sd-look]')?.getAttribute('data-sd-look'))
const beforeAt = Number(RM(lookId)?.at)
await click(one('[data-sd-look-snooze]'))
check('A 「1 小時後再提醒」：改時間、維持已排定、記次數', Number(RM(lookId)?.at) >= beforeAt + HOUR - 1000 && RM(lookId)?.st === 'scheduled' && Number(RM(lookId)?.snoozed) >= 1, RM(lookId))
await click(one('[data-sd-look-done]'))
check('A 「完成了」：提醒列改成已完成', RM(lookId)?.st === 'done', RM(lookId))

/* B. S-05 系統發現 ------------------------------------------------------ */
await click(tree('find'), 60)
const fh = all('[data-ssot-tbl="sdFind"] thead th').map(text)
check('B 欄位：類型、事項、負責、多久', fh.slice(0, 4).join('|') === '類型|事項|負責|多久', fh)
const merged = rowsOf('sdFind').find((x) => x.querySelectorAll('[data-col="type"] .ssot-tag').length >= 2)
check('B 同一任務多個原因合併成一列多個標籤（例如 停滯＋Blocker）', !!merged, rowsOf('sdFind').map((x) => text(x.querySelector('[data-col="type"]'))))
const keys = rowsOf('sdFind').map((x) => x.getAttribute('data-ssot-key'))
check('B 同一任務不出現兩次', new Set(keys).size === keys.length)
check('B 類型白話（任務逾期、停滯、Blocker…）', all('.ssot-filters .ssot-fc').map(text).some((t) => /^任務逾期/.test(t)))
const insp = one('[data-sd-fd-insp]')
check('B 右側唯讀檢查器：為什麼出現、打開、標記已處理、最近動靜；AI 只留 chip', !!insp && /為什麼出現/.test(text(insp)) && !!one('[data-sd-fd-open]') && /標記已處理/.test(text(insp)) && /最近動靜/.test(text(insp)) && /同一件事再發生/.test(text(insp)) && /未接上/.test(text(insp)))
const firstKey = String(rowsOf('sdFind')[0]?.getAttribute('data-ssot-key'))
const sigCount = rowsOf('sdFind').length
await click(one(`[data-sd-fd-done="${firstKey}"]`))
check('B 標記已處理：寫 signal.done、這一列消失', rowsOf('sdFind').length === sigCount - 1 && Object.keys(db().signalDone || {}).length >= 1, [rowsOf('sdFind').length, sigCount])
await click(one('[data-sd-view="proj"]'))
check('B 依專案視圖', groupsOf('sdFind').length >= 1)
await click(one('[data-sd-view="table"]'))

/* E. S-08 處理紀錄 ------------------------------------------------------- */
await click(tree('handled'), 60)
const hd = text(one('[data-ssot-tbl="sdHandled"]'))
check('E 處理紀錄：已回覆、延後、結案、標記已處理、取消提醒、完成了、改時間都在', ['已回覆', '延後', '結案', '標記已處理', '取消提醒', '完成了', '改時間'].every((w) => hd.includes(w)), hd.slice(0, 200))
check('E 延後標「只能一次」不能放回', /只能一次/.test(hd))
const doneBefore = Object.keys(db().signalDone || {}).filter((k) => db().signalDone[k]).length
const undo = all('[data-sd-undo]').find((b) => /^find:done:/.test(String(b.getAttribute('data-sd-undo'))))
await click(undo)
check('E 標記已處理可以放回（signal.done 拿掉、回到系統發現）', Object.keys(db().signalDone || {}).filter((k) => db().signalDone[k]).length === doneBefore - 1, doneBefore)
await click(one('[data-sd-view="time"]'))
check('E 時間軸視圖：依日期分組', groupsOf('sdHandled').length >= 2 && groupsOf('sdHandled')[0] === '今天', groupsOf('sdHandled'))
await click(one('[data-sd-view="table"]'))

/* C. S-06 通知 ---------------------------------------------------------- */
await click(tree('notify'), 60)
const nh = all('[data-ssot-tbl="sdNotify"] thead th').map(text)
check('C 欄位：誰、什麼事、內容、種類、時間', nh.join('|') === '|誰|什麼事|內容|種類|時間', nh)
check('C 取消 20 則上限：一次 30 則，可以載入更早的', rowsOf('sdNotify').length === 30 && !!one('[data-sd-nt-more]'))
await click(one('[data-sd-nt-more]'))
check('C 載入更早的之後全部都在', rowsOf('sdNotify').length >= 47, rowsOf('sdNotify').length)
check('C 未讀藍點', all('[data-ssot-tbl="sdNotify"] .nt-dot').length >= 2)
await click(one('[data-sd-nt-all]'))
const askRow = db().requests.find((x) => x.id === 'REQ-T-ASK')
check('C 全部標為已讀：只通知標已讀，請你回覆的不會被洗掉（D1）', !askRow?.seenAt && db().requests.filter((x) => String(x.id).startsWith('REQ-T-N')).every((x) => Number(x.seenAt) > 0))
check('C 標了已讀之後，這一次瀏覽仍看得出哪幾則是新的（圓點留到離開頁面）', all('[data-ssot-tbl="sdNotify"] .nt-dot').length >= 2)
await click(rowsOf('sdNotify').find((x) => /秋季展場地/.test(text(x))))
check('C 點「請你回覆」：跳到詢問與回覆並展開那一列，打開才算已讀', /詢問與回覆/.test(text(one('#inner .om-title'))) && !!one('[data-sr-x="REQ-T-ASK"]') && Number(db().requests.find((x) => x.id === 'REQ-T-ASK')?.seenAt) > 0)
r.workbench.navigate('operating', 0)
await tick(60)
await click(one('#noticeBtn'))
check('C 鈴鐺：小浮層（最近 4 則、全部已讀、在訊號看全部、G 然後 N），不是半頁抽屜', !!pop() && all('#sdPop .sd-bell-i').length === 4 && /全部已讀/.test(text(pop())) && /G 然後 N/.test(text(pop())) && !one('#drawer.on'))
const bellOpt = one('[data-sd-bell-opt]') as HTMLElement | null
const bellReply = one('[data-sd-bell-reply]') as HTMLInputElement | null
check('C 鈴鐺浮層就地回覆：請你回覆的有回覆框、做決定的有選項', !!bellOpt || !!bellReply)
if (bellReply) {
  const rid = String(bellReply.getAttribute('data-sd-bell-reply'))
  bellReply.value = '可以，週一我帶'
  bellReply.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  await tick(60)
  const rr = db().requests.find((x) => x.id === rid) as Row & { replies?: Row[] }
  check('C 就地回覆走 commit()、計時停止、浮層留著', !!rr?.firstReplyAt && (rr?.replies || []).some((m) => m.x === '可以，週一我帶') && lastLog()?.ent === '請求回覆' && !!pop(), [rr?.firstReplyAt, lastLog()])
}
await click(one('[data-sd-bell-all]'), 60)
check('C 在訊號看全部 → 訊號 › 通知', /通知/.test(text(one('#inner .om-title'))) && !!one('[data-ssot-tbl="sdNotify"]'))

/* D. S-07 收工檢查 ------------------------------------------------------- */
r.workbench.navigate('signal', 0)
await tick(60)
await click(tree('close'), 60)
const cg = groupsOf('sdClose')
check('D 三組：擋收工、任務與議題、今日議題', cg[0] === '擋收工' && cg.includes('今日議題'), cg)
check('D 有擋收工：底部紅條「還差 N 件才能收工」＋確認收工停用', /還差 \d+ 件才能收工/.test(text(one('[data-sd-closebar]'))) && (one('[data-sd-confirm-close]') as HTMLButtonElement | null)?.disabled === true)
check('D 右側「收工後」：四種連動與明天日誌開頭的提示', /按下確認收工後/.test(text(one('#inner'))) && /18:00 的 LINE 收工摘要/.test(text(one('#inner'))) && /日誌開頭會出現/.test(text(one('#inner'))))
await click(one('[data-sd-reply="REQ-T-LATE"]'))
check('D 現在回：在本頁展開回覆框', !!one('[data-sr-input="REQ-T-LATE"]'))
const df = one('[data-sd-defer="REQ-T-LATE"]') as HTMLInputElement | null
typeIn(df, '等廠商報價回來再決定')
await click(one('[data-sd-defer-go="REQ-T-LATE"]'), 60)
const lateR = db().requests.find((x) => x.id === 'REQ-T-LATE')
check('D 延後理由就地寫、走 commit()、只能一次', lateR?.deferReason === '等廠商報價回來再決定' && lastLog()?.ent === '請求延後' && /收工/.test(text(one('#inner'))), [lateR?.deferReason, lastLog()])
for (const go of all('[data-sd-defer-go]')) {
  const id = String(go.getAttribute('data-sd-defer-go'))
  typeIn(one(`[data-sd-defer="${id}"]`) as HTMLInputElement, '明天上午回')
  await click(one(`[data-sd-defer-go="${id}"]`), 60)
}
for (const nb of all('[data-sd-nudge]')) await click(nb, 60)
check('D 處理完擋收工：確認收工變主按鈕、還在這一頁（不跳走）', (one('[data-sd-confirm-close]') as HTMLButtonElement | null)?.disabled === false && !!one('[data-ssot-tbl="sdClose"]'))
const todayN = db().todayIssues.filter((t) => !t.doneAt && t.day === String(t.day)).length
const tdefer = one('[data-sd-today-defer]')
if (tdefer) {
  await click(tdefer)
  check('D 今日議題「明天」：延到明天，記帶過次數', db().todayIssues.some((t) => Number(t.deferred) >= 1))
} else check('D 今日議題「明天」：延到明天，記帶過次數', todayN === 0)
await click(one('[data-sd-confirm-close]'), 60)
check('D 確認收工：寫進收工時刻，頁頂顯示「已於 HH:MM 收工 · 再檢查一次」', Object.keys(db().dayClose?.yz || {}).length >= 1 && /已於 \d{2}:\d{2} 收工/.test(text(one('[data-sd-closed]'))), db().dayClose)
check('D 掛載期間沒有 runtime 錯誤（A–F）', r.errors.length === 0, r.errors.slice(0, 3))
r.workbench.destroy()

/* G. 成員視角 ---------------------------------------------------------- */
const m = await mount('lily')
m.workbench.navigate('signal', 0)
await tick(60)
;(m.root.querySelector('.sr-tree [data-sr-node="remind"]') as HTMLElement | null)?.click()
await tick(60)
const mHtml = m.root.innerHTML
check('G 成員：自己的提醒、幫別人設的都在', /Lily 自己的私事提醒/.test(mHtml) && /交教育訓練簡報定稿/.test(mHtml))
check('G 成員：別人自己的提醒不在 DOM、title、data-*', !/宇星自己的私事提醒/.test(mHtml) && !/RMD-T-YZONLY/.test(mHtml) && !/寄報價單給柏翰/.test(mHtml))
check('G 成員全程沒有 runtime 錯誤', m.errors.length === 0, m.errors.slice(0, 3))
m.workbench.destroy()

/* D2. 別頁的「我收工了」開到收工檢查這一頁（不是對話框） ------------------------- */
{
  const k = await mount('yz')
  k.workbench.navigate('project', 0)
  await tick(60)
  // ⌘K 的「我收工了」執行的是 rqOpenClose；在別頁呼叫要落在訊號 › 收工檢查。
  k.root.dispatchEvent(new (k.root.ownerDocument.defaultView as unknown as typeof globalThis).KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }))
  await tick(60)
  const input = k.root.querySelector('#cmdkInput') as HTMLInputElement | null
  if (input) {
    input.value = '我收工了'
    input.dispatchEvent(new (k.root.ownerDocument.defaultView as unknown as typeof globalThis).Event('input', { bubbles: true }))
    await tick(60)
    input.dispatchEvent(new (k.root.ownerDocument.defaultView as unknown as typeof globalThis).KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await tick(80)
  }
  check('D 別頁 ⌘K「我收工了」→ 訊號 › 收工檢查（唯一的家），不是對話框', !!k.root.querySelector('[data-ssot-tbl="sdClose"]') && !k.root.querySelector('#modalWrap.on'), text(k.root.querySelector('#inner .om-title')))
  k.workbench.destroy()
}

/* H. 提醒送出規則（純函式） --------------------------------------------- */
{
  const t = new Date('2026-12-06T10:00:00+08:00')
  const due = (id: string, who: string) => ({ id, targetKey: who, status: 'scheduled', remindAt: new Date(t.getTime() - 60e3) })
  const rec = new Map([['yz', { lineUserId: 'U1', pushEnabled: true }], ['lily', { lineUserId: 'U2', pushEnabled: false }]])
  check('H 預設關閉：沒設 PERSONAL_OS_REMINDER_LINE_PUSH 就是 off', reminderPushConfig({}).enabled === false && reminderPushConfig({ PERSONAL_OS_REMINDER_LINE_PUSH: 'true' }).enabled === false && reminderPushConfig({ PERSONAL_OS_REMINDER_LINE_PUSH: 'on' }).enabled === true)
  const off = planReminderDispatch([due('a', 'yz')], { config: reminderPushConfig({}), recipients: rec, sentToday: new Map(), now: t })
  check('H 關閉時一律改站內，不走 LINE', off.length === 1 && off[0].via === 'site')
  const on = { enabled: true, dailyCap: 2 }
  const p = planReminderDispatch([due('a', 'yz'), due('b', 'lily'), due('c', 'nobody')], { config: on, recipients: rec, sentToday: new Map(), now: t })
  check('H 只推本人：已連結的走 LINE；封鎖的送不到改站內；沒連結的站內', p[0].via === 'line' && p[1].via === 'site' && p[1].status === 'failed' && p[2].via === 'site' && p[2].status === 'sent', p)
  const cap = planReminderDispatch([due('a', 'yz'), due('b', 'yz'), due('c', 'yz')], { config: on, recipients: rec, sentToday: new Map([['yz', 1]]), now: t })
  check('H 每日上限：超過的當天改站內', cap.map((x) => x.via).join() === 'line,site,site', cap)
  const later = planReminderDispatch([{ id: 'x', targetKey: 'yz', status: 'scheduled', remindAt: new Date(t.getTime() + 60e3) }, { id: 'y', targetKey: 'yz', status: 'pending', remindAt: new Date(t.getTime() - 60e3) }], { config: on, recipients: rec, sentToday: new Map(), now: t })
  check('H 還沒到的、待確認的都不送（確認前不會送出）', later.length === 0)
  check('H 私訊內容只有提醒本身與來源，沒有網址', !/https?:/.test(reminderPushText({ text: '交簡報', setByKey: 'lily', targetKey: 'yz', sourceLabel: '日誌 12/04 · L8' }, 'Lily')))
}

{
  const t = new Date('2026-12-06T10:00:00+08:00')
  check('H 私訊按鈕的 postback 只認固定格式', parseReminderPostback('rmd:RMD-1:done')?.action === 'done' && parseReminderPostback('rmd:RMD-FR-x|2026-12:snooze')?.ref === 'RMD-FR-x|2026-12' && !parseReminderPostback('rmd:RMD-1:delete') && !parseReminderPostback('drop table'))
  const sn = reminderPostbackPatch({ status: 'sent', remindAt: new Date(t.getTime() - 60e3), snoozed: 0 }, 'snooze', t)
  check('H 「1 小時後再提醒」：改到一小時後、維持已排定、清掉上一次的送出結果', sn?.status === 'scheduled' && sn?.remindAt?.getTime() === t.getTime() + 3600e3 && sn?.snoozed === 1 && sn?.deliveredAt === null)
  check('H 已取消、已完成的提醒按按鈕不會被改回來', reminderPostbackPatch({ status: 'cancelled', remindAt: t, snoozed: 0 }, 'done', t) === null)
  const ev = (data: string, type = 'user') => sanitizeLineEvent({ webhookEventId: 'W1', type: 'postback', source: { type, userId: 'U1', groupId: 'G1' }, postback: { data } }, 'secret')
  check('H webhook 只落地提醒按鈕的 postback；其他內容、群組裡的都不留', ev('rmd:RMD-1:done')?.payload.postback?.data === 'rmd:RMD-1:done' && !ev('任意內容 0912-345-678')?.payload.postback && !ev('rmd:RMD-1:done', 'group')?.payload.postback)
}

/* I. 留言通知的逐人已讀（notice.seen 個人設定） ------------------------------------------ */
{
  const n = (await mountAll('showcase', runtimePath, (state) => {
    ;(state as Record<string, unknown>).settings = { basic: {}, personal: { 'notice.seen': 'since:0|' }, org: {}, catalog: [] }
    const data = state.data as Record<string, unknown> & { lineComments?: Row[] }
    data.me = 'yz'
  }, { walk: false })) as unknown as Mounted
  n.workbench.navigate('signal', 0)
  await tick(60)
  ;(n.root.querySelector('.sr-tree [data-sr-node="notify"]') as HTMLElement | null)?.click()
  await tick(60)
  const commentRow = () => Array.from(n.root.querySelectorAll('[data-ssot-tbl="sdNotify"] tr.ssot-r')).find((x) => /日誌留言/.test(text(x))) as HTMLElement | undefined
  check('I 留言類通知有逐人未讀（開始記錄之後的留言）', !!commentRow()?.querySelector('.nt-dot'), text(commentRow()))
  ;(n.root.querySelector('[data-sd-nt-all]') as HTMLElement | null)?.click()
  await tick(60)
  ;(n.root.querySelector('.sr-tree [data-sr-node="rq"]') as HTMLElement | null)?.click()
  await tick(60)
  ;(n.root.querySelector('.sr-tree [data-sr-node="notify"]') as HTMLElement | null)?.click()
  await tick(60)
  check('I 全部標為已讀會記下留言已讀（notice.seen），離開再回來不再是未讀', !!commentRow() && !commentRow()?.querySelector('.nt-dot'), text(commentRow()))
  n.workbench.destroy()
}

/* J. 到時間的提醒＝本人的站內通知（第 16 輪驗證 B1）；空狀態不教不存在的「/提醒」（B2） --------- */
{
  const sentRow = (extra: Row = {}) => ({ id: 'RMD-T-DUE', who: 'lily', by: 'lily', text: '交場地訂金收據', at: now - 30 * 60e3, st: 'sent', guess: '', src: { kind: 'manual', label: '訊號 › 提醒', ref: '' }, task: '', ch: 'site', sentAt: now - 30 * 60e3, via: 'site', fail: 'LINE 推送未開啟，改站內通知', snoozed: 0, created: now - HOUR, seenAt: 0, ...extra })
  const mountRm = async (me: 'yz' | 'lily', rows: Row[]) =>
    (await mountAll('showcase', runtimePath, (state) => {
      const data = state.data as Record<string, unknown>
      data.me = me
      data.reminders = rows
    }, { walk: false })) as unknown as Mounted
  const L = await mountRm('lily', [sentRow()])
  L.workbench.navigate('signal', 0)
  await tick(60)
  ;(L.root.querySelector('.sr-tree [data-sr-node="notify"]') as HTMLElement | null)?.click()
  await tick(60)
  const rmRow = () => Array.from(L.root.querySelectorAll('[data-ssot-tbl="sdNotify"] tr.ssot-r')).find((x) => /交場地訂金收據/.test(text(x))) as HTMLElement | undefined
  check('J LINE 關閉時到期的提醒寫進本人的站內通知（種類「提醒」、未讀藍點）', !!rmRow() && /提醒/.test(text(rmRow()?.querySelector('[data-col="kind"]'))) && !!rmRow()?.querySelector('.nt-dot'), text(rmRow()))
  check('J 鈴鐺徽章算進這則未讀提醒', Number(text(L.root.querySelector('#noticeN'))) >= 1, text(L.root.querySelector('#noticeN')))
  rmRow()?.click()
  await tick(80)
  const back = (L.workbench.snapshot() as DBish).reminders.find((x) => x.id === 'RMD-T-DUE')
  check('J 點通知：標已讀（存回提醒列 seenAt、走 commit()）並跳回 訊號 › 提醒 選中那一列', Number(back?.seenAt) > 0 && (L.workbench.snapshot() as DBish).changelog[0]?.ent === '提醒' && !!L.root.querySelector('[data-ssot-tbl="sdRemind"] tr.ssot-r.on[data-ssot-key="m:RMD-T-DUE"]'), back)
  check('J 提醒通知全程沒有 runtime 錯誤', L.errors.length === 0, L.errors.slice(0, 3))
  L.workbench.destroy()
  const Y = await mountRm('yz', [sentRow({ by: 'yz' })])
  Y.workbench.navigate('signal', 0)
  await tick(60)
  ;(Y.root.querySelector('.sr-tree [data-sr-node="notify"]') as HTMLElement | null)?.click()
  await tick(60)
  check('J 別人（設的人）的通知裡沒有這則（只給被提醒的本人）', !/交場地訂金收據/.test(text(Y.root.querySelector('[data-ssot-tbl="sdNotify"]'))))
  Y.workbench.destroy()
  const E = (await mountAll('empty', runtimePath, undefined, { walk: false })) as unknown as Mounted
  E.workbench.navigate('signal', 0)
  await tick(60)
  ;(E.root.querySelector('.sr-tree [data-sr-node="remind"]') as HTMLElement | null)?.click()
  await tick(60)
  const emptyText = text(E.root.querySelector('#inner'))
  check('J 空狀態只教真的能用的建立方式（新增提醒），不出現不存在的「/提醒」', /新增提醒/.test(emptyText) && !/\/提醒/.test(emptyText) && !/叫 AI 設的提醒/.test(emptyText), emptyText.slice(0, 200))
  E.workbench.destroy()
}

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
