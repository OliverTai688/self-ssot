/**
 * 新版介面第 17 輪（PLN-077 · docx 第 7 章 S-09～S-13；Owner #3 #5 #44 #48）：訊號的 LINE 設定、匯入對話、成員視角、全域逾期。
 *
 *   npx tsx scripts/check-signal-line.mts
 *   npx tsx scripts/check-signal-line.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 *   A. S-09 已連結：狀態條、要私訊我的事六種（預設只有「提醒」開，其他五種關，#48）、時間浮層與週末不送、右側預覽、
 *      解除連結要按兩次；資料庫模式切開關寫個人設定 line.push（PATCH /api/company/settings），不會呼叫 LINE
 *   B. S-09-b 等你確認：三步、是我／不是我、狀態表；按「是我」後變成已連結
 *   C. S-10 只有負責人：開通步驟、成員連結、沒有群組表（#5 延後，不放假入口）；成員左樹沒有這個節點、硬跳也進不來
 *   D. S-11 匯入：空狀態（拖入、選檔、貼上、示範）；逐則對照四欄；疑似人名都決定才能確認；確認／判讀進紀錄；
 *      整個流程沒有任何網路請求（#44：不送 AI、不上傳）
 *   E. S-12 成員：沒有「待確認」、視角說明；系統發現照伺服器的 findingScope（別人的任務不在 DOM 裡）；
 *      對方逾期點狀態開浮層「追蹤回覆／結案」
 *   F. S-13 細條一次一則（要我回的在前）、現在回覆開到 S-01 那一列；徽章＝四項、通知不算進去、hover 看分項
 *   G. 伺服器純函式：line.push 解析、個人私訊排程（預設關、只推本人、週末、上限共用、去重）、findingScope
 */
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { mountAll } from './operating-runtime-harness'
import { DEFAULT_LINE_PUSH_PREFS, digestCounts, overdueFor, parseLinePushPrefs, planPersonalPushes, serializeLinePushPrefs, type PushRequest } from '../src/lib/services/line-personal-push-plan'
import { findingInScope, findingScopeFor } from '../src/lib/services/operating-findings-scope'
import { scopeOperatingStore } from '../src/lib/services/operating-store-scope'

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
const now = Date.now()
type Row = Record<string, unknown>
type Mounted = { root: HTMLElement; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): Row } }

const base = (id: string, extra: Row): Row => ({ id, day: '', blockId: '', text: '', kind: 'ask', options: [], sentAt: now - 2 * HOUR, replies: [], nudges: [], pinged: {}, ...extra })
const REQS = () => [
  base('REQ-L-LATE', { from: 'lily', to: 'yz', text: '週一拍攝要不要多加一台補光燈？', sentAt: now - 30 * HOUR }),
  base('REQ-L-THEIRS', { from: 'yz', to: 'lily', text: '場勘的停車位確認了嗎？', sentAt: now - 40 * HOUR }),
  base('REQ-L-ASK', { from: 'lily', to: 'yz', text: '秋季展場地要選 A 還是 B？', sentAt: now - 3 * HOUR }),
  base('REQ-L-WAIT', { from: 'yz', to: 'lily', text: '燈具預算上限可以到 15,000 嗎？', sentAt: now - 5 * HOUR }),
  base('REQ-L-CO', { from: 'yz', to: '*', text: '誰有空幫忙搬器材？', sentAt: now - 2 * HOUR }),
  base('REQ-L-N', { from: 'lily', to: 'yz', text: '燈具廠商我聯絡過了', kind: 'notice', sentAt: now - HOUR })
]
async function mount(me: 'yz' | 'lily', extra: (data: Row, state: Row) => void = () => {}) {
  return (await mountAll('showcase', runtimePath, (state) => {
    const data = state.data as Row
    data.me = me
    data.requests = REQS()
    data.reminders = [{ id: 'RMD-L-1', who: me, by: me, text: '交教育訓練簡報定稿', at: (() => { const d = new Date(); d.setHours(23, 30, 0, 0); return Math.max(d.getTime(), now + 60e3) })(), st: 'scheduled', guess: '', src: { kind: 'manual', label: '', ref: '' }, task: '', ch: 'site', sentAt: 0, via: '', fail: '', snoozed: 0, created: now }]
    extra(data, state)
    return state
  }, { walk: false })) as unknown as Mounted
}
function tools(r: Mounted) {
  const all = (sel: string, scope: ParentNode | null = r.root) => (scope ? Array.from(scope.querySelectorAll(sel)) : []) as HTMLElement[]
  const one = (sel: string, scope: ParentNode | null = r.root) => (scope ? scope.querySelector(sel) : null) as HTMLElement | null
  const click = async (el: Element | null | undefined, ms = 40) => { ;(el as HTMLElement | null)?.click(); await tick(ms) }
  const node = async (k: string) => click(one(`.sr-tree [data-sr-node="${k}"]`), 60)
  const inner = () => text(one('#inner'))
  const rowsOf = (id: string) => all(`[data-ssot-tbl="${id}"] tr.ssot-r`)
  const pop = () => one('#sdPopWrap.on #sdPop')
  const win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
  return { all, one, click, node, inner, rowsOf, pop, win }
}

/* A／B. S-09 ---------------------------------------------------------- */
{
  const r = await mount('yz')
  const t = tools(r)
  r.workbench.navigate('signal', 0)
  await tick(60)
  await t.node('myline')
  check('A 標題「我的 LINE 與推播」、個人設定 · 只影響我自己', /個人設定 · 只影響我自己/.test(t.inner()) && /我的 LINE 與推播/.test(text(t.one('.om-title'))))
  const strip = t.one('[data-sl-strip]')
  check('A 狀態條：已連結的帳號名稱、推播正常、連結時間、本月收到幾則', /已連結 LINE：戴宇星/.test(text(strip)) && /推播正常/.test(text(strip)) && /連結/.test(text(strip)) && /本月收到 \d+ 則/.test(text(strip)), text(strip))
  check('A 狀態條次要動作：傳測試推播、解除連結', !!t.one('[data-sl-act="test"]', strip) && !!t.one('[data-sl-act="unlink-ask"]', strip))
  const kinds = t.rowsOf('slPrefs').map((x) => text(x.querySelector('[data-col="kind"]')))
  check('A 要私訊我的事六種：提醒、回覆快到期、逾期未回、每日摘要、收工摘要、有人 @ 我', kinds.join('|') === '提醒|回覆快到期|逾期未回|每日摘要|收工摘要|有人 @ 我', kinds)
  const sw = (k: string) => t.one(`[data-sl-kind="${k}"]`)
  const on = (k: string) => sw(k)?.getAttribute('aria-checked') === 'true'
  check('A 預設：提醒開（沿用第 16 輪），其他五種全部關（Owner #48）', on('remind') && ['dueSoon', 'late', 'daily', 'close', 'mention'].every((k) => !on(k)))
  check('A 不放 LINE 群叫 AI 的說明（Owner #5 延後）', !/LINE 群叫 AI/.test(t.inner()))
  await t.click(sw('daily'))
  check('A 就地切開關：每日摘要打開', on('daily') && /每日摘要：會私訊你/.test(text(t.one('#toast')) || t.inner() + text(r.root)))
  await t.click(t.one('[data-sl-time="daily"]'))
  check('A 點時間開小浮層：08:00／09:00／10:00＋週末不送', !!t.pop() && ['08:00', '09:00', '10:00'].every((x) => !!t.one(`#sdPop [data-sl-at="${x}"]`)) && !!t.one('#sdPop [data-sl-weekend]'))
  await t.click(t.one('#sdPop [data-sl-at="10:00"]'))
  check('A 選 10:00：浮層關上、時間格變 10:00', !t.pop() && /10:00/.test(text(t.one('[data-sl-time="daily"]'))))
  await t.click(t.one('[data-sl-time="daily"]'))
  await t.click(t.one('#sdPop [data-sl-weekend]'))
  check('A 週末不送關掉後，時間格不再標「週末不送」', !/週末不送/.test(text(t.one('[data-sl-time="daily"]'))))
  const pv = text(t.one('.sl-insp'))
  check('A 右側預覽：收到的樣子（每日摘要＋提醒＋回覆快到期）', /收到的樣子/.test(pv) && /每日摘要 · /.test(pv) && /等你回 \d+ · 逾期 \d+ · 今天提醒 \d+/.test(pv) && /交教育訓練簡報定稿/.test(pv) && /回覆快到期/.test(pv), pv)
  await t.click(t.one('[data-sl-act="unlink-ask"]'))
  check('A 解除連結要再按一次確認（第一次只出現「確定解除」）', !!t.one('[data-sl-act="unlink"]') && /已連結 LINE/.test(text(t.one('[data-sl-strip]'))))
  await t.click(t.one('[data-sl-act="unlink"]'))
  check('A 確定解除後回到連結流程', /連結我的 LINE/.test(text(t.one('.om-title'))) && !!t.one('[data-sl-act="code"]'))
  check('A 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}
{
  const r = await mount('lily')
  const t = tools(r)
  r.workbench.navigate('signal', 3)
  await tick(60)
  check('B 成員進到 我的 LINE：三步', t.all('.sl-step').length === 3 && /加官方帳號好友/.test(t.inner()) && /在一對一聊天室傳這組代碼/.test(t.inner()) && /回到這裡確認是你/.test(t.inner()))
  check('B 等你確認：顯示 LINE 名稱與期限，只有「是我，完成連結／不是我」', /這是你的 LINE 嗎/.test(text(t.one('[data-sl-ask]'))) && /前要確認/.test(text(t.one('[data-sl-ask]'))) && !!t.one('[data-sl-act="confirm"]') && !!t.one('[data-sl-act="reject"]') && !t.one('[data-sl-act="code"]'))
  check('B 狀態表六列、目前（等你確認）選中', t.rowsOf('slStates').length === 6 && /等你確認/.test(text(t.one('[data-ssot-tbl="slStates"] tr.ssot-r.on'))))
  // 替代評估（主 agent 決定）：after 的 QR 改成「LINE ID＋加好友連結」。理由：不新增 QR 套件、也不向 LINE 載入外部 QR 圖片；
  // 成員多半就在手機上開這一頁，掃自己螢幕上的 QR 做不到，連結可以直接打開 LINE 加好友。
  check('B 右側有官方帳號 ID 與加好友連結（代替 QR）、說明輪詢', /@yuanzhan-os/.test(text(t.one('.sl-insp'))) && !!t.one('.sl-insp a[href^="https://line.me/R/ti/p/"]') && /每 3 秒/.test(text(t.one('.sl-insp'))))
  await t.click(t.one('[data-sl-act="confirm"]'))
  check('B 按「是我」後變成已連結：狀態條＋六種開關', !!t.one('[data-sl-strip]') && t.rowsOf('slPrefs').length === 6)
  check('B 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}
/* A2. 資料庫模式：開關寫進自己的個人設定，不會呼叫 LINE --------------------- */
{
  const g = globalThis as unknown as Record<string, unknown>
  const realFetch = g.fetch
  const calls: Array<{ url: string; method: string; body: string }> = []
  const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body })
  g.fetch = async (url: unknown, init?: { method?: string; body?: string }) => {
    calls.push({ url: String(url), method: init?.method || 'GET', body: init?.body || '' })
    if (String(url).startsWith('/api/company/line')) return ok({ configured: true, lastWebhookAt: new Date().toISOString(), bot: { basicId: '@yzbot', displayName: '圓展 OS' }, canBind: true, me: { state: 'linked', codeExpiresAt: null, pendingExpiresAt: null, displayName: '王小明', pictureUrl: null, pushEnabled: true, linkedAt: new Date().toISOString() }, team: [], quota: null, pushOn: false, monthPushes: 7 })
    if (String(url).startsWith('/api/company/settings')) return ok({ settings: {} })
    return ok({ version: 1 })
  }
  const r = (await mountAll('empty', runtimePath, (state) => {
    state.dataSource = 'database'
    state.settings = { basic: {}, personal: { 'line.push': '' }, org: {}, catalog: [] }
  }, { walk: false })) as unknown as Mounted
  const t = tools(r)
  r.workbench.navigate('signal', 3)
  await tick(120)
  check('A2 讀伺服器的連結狀態：本月收到 7 則、總開關沒開時寫明不會送', /本月收到 7 則/.test(text(t.one('[data-sl-strip]'))) && /總開關還沒開/.test(text(t.one('.sl-foot'))), t.inner().slice(0, 200))
  await t.click(t.one('[data-sl-kind="mention"]'), 80)
  const patch = calls.find((c) => c.method === 'PATCH' && c.url === '/api/company/settings')
  const body = patch ? (JSON.parse(patch.body) as { key: string; value: string }) : null
  check('A2 切「有人 @ 我」：PATCH 個人設定 line.push，值含 mention、仍含 remind', body?.key === 'line.push' && /on=remind,mention;/.test(body?.value || ''), body)
  check('A2 只打自己的設定與連結狀態，沒有任何對 LINE 的送出（POST /api/company/line）', !calls.some((c) => c.url.startsWith('/api/company/line') && c.method === 'POST'))
  check('A2 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
  g.fetch = realFetch
}

/* C. S-10 ------------------------------------------------------------- */
{
  const r = await mount('yz')
  const t = tools(r)
  r.workbench.navigate('signal', 0)
  await tick(60)
  await t.node('official')
  check('C 標題「LINE 官方帳號」、組織設定 · 只有負責人看得到', /組織設定 · 只有負責人看得到/.test(t.inner()) && /LINE 官方帳號/.test(text(t.one('.om-title'))))
  const steps = t.rowsOf('slSteps').map((x) => text(x.querySelector('[data-col="t"]')))
  check('C 開通步驟表：方向、授權邊界、密鑰、webhook（＋主動推送總開關）', ['方向已定', '授權邊界', '密鑰放進環境', 'webhook 驗證', '主動推送'].every((s) => steps.some((x) => x.includes(s))), steps)
  check('C 主動推送那一列寫「預設關閉」', /預設關閉/.test(text(t.rowsOf('slSteps')[4])))
  check('C 成員連結表：每位成員一列、LINE 狀態與推播', t.rowsOf('slTeam').length >= 2 && /已連結/.test(text(t.one('[data-ssot-tbl="slTeam"]'))))
  check('C 沒有群組 → 專案表、沒有綁定入口（Owner #5 延後）', !/群組 → 專案|綁到專案|待綁定/.test(t.inner()))
  check('C 右上「傳測試推播給我」', /傳測試推播給我/.test(text(t.one('.om-head [data-sl-act="test"]'))))
  r.workbench.destroy()
  const m = await mount('lily')
  const u = tools(m)
  m.workbench.navigate('signal', 0)
  await tick(60)
  check('C 成員左樹沒有「LINE 官方帳號」「匯入 LINE 對話」（不顯示鎖頭）', !u.one('.sr-tree [data-sr-node="official"]') && !u.one('.sr-tree [data-sr-node="import"]') && !!u.one('.sr-tree [data-sr-node="myline"]'))
  m.workbench.navigate('signal', 1)
  await tick(60)
  check('C 成員硬跳到匯入（舊連結 nav(signal,1)）也進不來：回到詢問與回覆', !/去識別化|匯入 LINE 對話/.test(text(u.one('.op-main'))) && !!u.one('[data-ssot-tbl="srMaster"]'))
  check('C 成員的 DOM 裡沒有開通步驟與成員連結表', !u.one('[data-ssot-tbl="slSteps"]') && !u.one('[data-ssot-tbl="slTeam"]'))
  check('C 全程沒有 runtime 錯誤', r.errors.length === 0 && m.errors.length === 0, [...r.errors, ...m.errors].slice(0, 3))
  m.workbench.destroy()
}

/* D. S-11 ------------------------------------------------------------- */
{
  const g = globalThis as unknown as Record<string, unknown>
  const realFetch = g.fetch
  const calls: string[] = []
  g.fetch = async (url: unknown, init?: { body?: string }) => { calls.push(String(url) + ' ' + (init?.body || '')); return { ok: true, status: 200, json: async () => ({ version: 1 }) } }
  const r = await mount('yz')
  const t = tools(r)
  r.workbench.navigate('signal', 0)
  await tick(60)
  await t.node('import')
  check('D 空狀態：拖入、選擇 .txt 檔、貼上文字、載入示範對話；上限說明', !!t.one('[data-sl-drop]') && !!t.one('[data-sl-drop] input[type=file]') && !!t.one('[data-sl-paste]') && !!t.one('[data-sl-demo]') && /2MB/.test(t.inner()) && /500 則/.test(t.inner()) && /31 天/.test(t.inner()))
  check('D 右上「讀取這段對話」', !!t.one('[data-sl-read]'))
  check('D 貼上框平常收起（元素在、hidden），按「貼上文字」才展開', !!t.one('#sgRaw') && t.one('#sgRaw')!.hidden === true)
  await t.click(t.one('[data-sl-paste]'))
  check('D 按「貼上文字」展開貼上框', !!t.one('#sgRaw') && t.one('#sgRaw')!.hidden === false && t.one('[data-sl-paste]')?.getAttribute('aria-expanded') === 'true')
  await t.click(t.one('[data-sl-demo]'), 60)
  const heads = t.all('[data-ssot-tbl="slPair"] thead th').map(text).filter(Boolean)
  check('D 對照表四欄：誰 · 何時／原文／將送出的版本／遮了什麼', heads.join('|') === '誰 · 何時|原文|將送出的版本|遮了什麼', heads)
  check('D 步驟膠囊：選取 ✓、去識別化（目前）、確認、送出（未開放，鎖）', t.all('.sl-cap').length === 4 && t.one('.sl-cap.done') !== null && /去識別化/.test(text(t.one('.sl-cap.on'))) && /送出（未開放）/.test(text(t.one('.sl-cap.lock'))))
  const outs = t.all('[data-ssot-tbl="slPair"] td[data-col="out"]').map(text).join('\n')
  check('D 將送出的版本沒有電話、帳號、email、統編', !/0912|012-345|chen@|12345678/.test(outs), outs)
  const tags = t.all('[data-ssot-tbl="slPair"] td[data-col="mask"]').map(text).join('|')
  check('D 遮了什麼：電話、帳號／號碼、統編、疑似人名、附件佔位、貼圖不送出', /電話/.test(tags) && /統編/.test(tags) && /疑似人名/.test(tags) && /附件佔位/.test(tags) && /不送出/.test(tags), tags)
  const confirmBtn = () => t.one('[data-sl-confirm]') as HTMLButtonElement | null
  const nSus = t.all('[data-sl-sus]').length
  check('D 右側疑似人名逐一列出；還沒決定時確認停用並寫出還有幾個', nSus >= 1 && !!confirmBtn()?.disabled && new RegExp(`還有 ${nSus} 個沒決定`).test(text(confirmBtn())))
  check('D 右側：區間、歸到專案、會送出幾則幾字、發話者三邊（我方／客戶／其他）、保留金額', /區間/.test(text(t.one('.sl-imp'))) && /歸到專案/.test(text(t.one('.sl-imp'))) && /\d+ 則 · 約 \d+ 字/.test(text(t.one('.sl-imp'))) && t.all('.sl-side').length >= 2 && /我方客戶其他/.test(text(t.one('.sl-side .ssot-seg'))) && !!t.one('[data-sl-amounts]'))
  for (let i = 0; i < 6 && t.one('[data-sl-sus]'); i++) await t.click(Array.from(t.one('[data-sl-sus]')!.querySelectorAll('button')).find((b) => text(b) === '不是人名'))
  check('D 疑似人名都決定了才能按「已檢查，確認這一份」', !t.one('[data-sl-sus]') && !confirmBtn()?.disabled)
  await t.click(confirmBtn())
  check('D 確認後記下指紋、步驟到「確認」', /已確認（指紋 [0-9a-f]{8}）/.test(text(confirmBtn())) && /確認/.test(text(t.all('.sl-cap.done').pop())))
  const firstEx = t.one('[data-sl-ex]')
  await t.click(firstEx)
  check('D 排除一則後確認失效、要重新確認', !confirmBtn()?.disabled && /要重新確認/.test(text(t.one('.sl-imp'))))
  await t.click(t.one('[data-sl-ex]'))
  await t.click(t.one('[data-sl-detect]'), 60)
  check('D 用規則找出要追的事（本機）：回報找到幾則、在詢問與回覆 › 待確認', /找到 \d+ 則，在「詢問與回覆 › 待確認」/.test(text(t.one('.sl-imp'))))
  check('D 送出 AI 分析鎖住並說明原因', /送出 AI 分析尚未開放/.test(text(t.one('.sl-lock'))) && !t.all('.sl-imp button').some((b) => /^送出/.test(text(b))))
  await t.click(t.one('[data-sl-reset]'), 60)
  check('D 這一次的分析紀錄：確認與判讀各一筆（-b 下方表格）', t.rowsOf('slRuns').length === 2 && /規則判讀/.test(text(t.one('[data-ssot-tbl="slRuns"]'))) && /確認送出版本/.test(text(t.one('[data-ssot-tbl="slRuns"]'))))
  check('D 整個匯入流程沒有任何網路請求（不上傳、不送 AI，Owner #44）', calls.length === 0, calls.slice(0, 3))
  check('D 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
  g.fetch = realFetch
}

/* E. S-12 成員視角 ------------------------------------------------------ */
{
  const past = (d: number) => new Date(now - d * 864e5).toISOString().slice(0, 10)
  const issue = (id: string, t: string, owner: string): Row => ({ id, t, p: '', owner, size: 'M', st: 'Doing', created: past(80), started: past(70), done: '', blocker: '', exp: '', ev: 0, pri: 3, due: past(40), rel: [], cf: {}, sub: [], objectiveId: '', kind: 'TODO', msId: '', reviewer: '', reviewResult: '', reviewNote: '', reviewedAt: 0 })
  const r = await mount('lily', (data) => {
    // 示範站的「今天」是固定日期：到期日照它往回推。
    const ref = Date.parse(String(data.today || '') + 'T00:00:00Z') || now
    const back = (n: number) => new Date(ref - n * 864e5).toISOString().slice(0, 10)
    const mine = [issue('ISS-L-YZ', '宇星自己的逾期任務 X9', 'yz'), issue('ISS-L-LY', 'Lily 的逾期任務 Q7', 'lily')].map((x) => Object.assign(x, { created: back(60), started: back(50), due: back(10) }))
    data.issues = [...((data.issues as Row[]) || []), ...mine]
    data.findingScope = { issues: ['ISS-L-LY'], commitments: [], threads: [], voucher: false }
  })
  const t = tools(r)
  r.workbench.navigate('signal', 0)
  await tick(80)
  const chips = t.all('.ssot-filters .ssot-fc').map((b) => text(b).replace(/\s*\d+$/, ''))
  check('E 成員的篩選：全部／我提的／問我的／逾期／討論中，沒有「待確認」', chips.slice(0, 5).join('|') === '全部|我提的|問我的|逾期|討論中' && !chips.includes('待確認'), chips)
  check('E 成員的表沒有負責人匯入的 LINE 待確認', !t.rowsOf('srMaster').some((x) => /^c:/.test(String(x.getAttribute('data-ssot-key')))))
  check('E 視角說明：Lily 的視角：只列我問的、問我的、我在的群組 · 要追蹤 N 件', /Lily 的視角：只列我問的、問我的、我在的群組 · 要追蹤 1 件/.test(text(t.one('[data-sl-member]'))), text(t.one('.sr-sum')))
  await t.click(t.all('.ssot-filters .ssot-fc').find((b) => /^問我的/.test(text(b))))
  check('E 向公司（全員）的詢問也算在「問我的」', t.rowsOf('srMaster').some((x) => x.getAttribute('data-ssot-key') === 'r:REQ-L-CO'))
  await t.click(t.all('.ssot-filters .ssot-fc').find((b) => /^全部/.test(text(b))))
  const chase = t.one('[data-sl-chase="REQ-L-LATE"]')
  check('E 對方逾期（我問的、超過 24 小時）：狀態寫「對方逾期未回」、可點', !!chase && /對方逾期未回/.test(text(chase)) && /逾期未回/.test(text(t.one('[data-ssot-key="r:REQ-L-THEIRS"]'))) && !/對方逾期未回/.test(text(t.one('[data-ssot-key="r:REQ-L-THEIRS"]'))), text(chase))
  await t.click(chase)
  check('E 浮層：「戴宇星 已逾期…沒回」＋追蹤回覆／結案＋追蹤過才能收工', /戴宇星 已逾期 .+ 沒回/.test(text(t.pop())) && !!t.one('#sdPop [data-sl-chase-go]') && !!t.one('#sdPop [data-sl-chase-close]') && /追蹤過才能收工/.test(text(t.pop())))
  await t.click(t.one('#sdPop [data-sl-chase-go]'), 60)
  const req = ((r.workbench.snapshot().requests as Row[]) || []).find((x) => x.id === 'REQ-L-LATE')
  check('E 追蹤回覆走 commit()：留下一筆追蹤、不再擋收工', ((req?.nudges as unknown[]) || []).length === 1 && !/要追蹤 \d+ 件/.test(text(t.one('[data-sl-member]'))), req?.nudges)
  await t.node('find')
  const findText = text(t.one('.op-main'))
  const findHtml = t.one('.op-main')?.outerHTML || ''
  check('E 系統發現照伺服器的 findingScope：自己的在、別人的任務不在 DOM／title／data-*', /Lily 的逾期任務 Q7/.test(findText) && !/宇星自己的逾期任務 X9/.test(findHtml) && !/ISS-L-YZ/.test(findHtml), findText.slice(0, 300))
  check('E 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* F. S-13 全域逾期細條與徽章 ------------------------------------------- */
{
  const r = await mount('yz')
  const t = tools(r)
  r.workbench.navigate('project', 0)
  await tick(80)
  const bar = t.one('#rqAlarm .sl-bar')
  check('F 其他模組：頂部細條一次一則，要我回的在前（Lily 問的那一則）', !!bar && /Lily 問「週一拍攝要不要多加一台補光燈？」已超過 \d+ 小時沒回/.test(text(bar)) && !/場勘的停車位/.test(text(bar)), text(bar))
  check('F 細條動作：現在回覆、看全部 3 件（沒有多餘按鈕）', !!t.one('[data-sl-bar="reply"]', bar) && /看全部 3 件/.test(text(t.one('[data-sl-bar="all"]', bar))) && t.all('button', bar).length === 2)
  // 前提設定（第 24 輪外殼上線後）：外殼鈴在時先移除，驗「沒有外殼鈴」那一半；下面第二段再加回來驗「有外殼鈴」那一半。兩半的斷言都不變。
  const shellBellPresent = !!t.one('#noticeBtn.gs-bell')
  if (shellBellPresent) {
    t.one('#noticeBtn')?.classList.remove('gs-bell')
    r.workbench.navigate('operating', 0)
    await tick(80)
  }
  const rail = t.all('#rail .rail-i').find((e) => text(e.querySelector('em')) === '訊號')
  const badge = rail?.querySelector('.bdg')
  // 示範站另外補了 REQ-DEMO-1～3。逾期 3（我要回 2、等對方 1）＋等我回 2＋等對方 3（含我問公司的）＋今天到期提醒 1 = 9。
  // 全域外殼的通知鈴（D 線 #noticeBtn.gs-bell）還不在：通知未讀仍算進訊號徽章，否則其他模組完全看不到有新通知（第 17 輪驗證 FAIL 1）。
  check('F 沒有外殼通知鈴：隱藏的舊鈴不算數', !t.one('#noticeBtn.gs-bell'))
  rail?.dispatchEvent(new t.win.MouseEvent('mouseenter'))
  await tick(20)
  const bp = t.one('#slBadgePop')
  const unread = Number((text(bp).match(/通知未讀\s*(\d+)/) || [])[1] || -1)
  check('F 徽章＝逾期未回＋等我回＋等對方＋今天到期提醒＋通知未讀（外殼鈴不在時）', unread >= 1 && text(badge) === String(9 + unread) && badge?.classList.contains('rq-bdg'), { badge: text(badge), unread })
  check('F hover 徽章：分項浮層（逾期未回 3（要你回 2）、等我回 2、等對方 3、今天到期提醒 1、通知未讀 N）', !!bp && !bp.hidden && new RegExp(`訊號 · ${9 + unread} 件要你處理`).test(text(bp)) && /逾期未回\s*3（要你回 2）/.test(text(bp)) && /等我回\s*2/.test(text(bp)) && /等對方\s*3/.test(text(bp)) && /今天到期提醒\s*1/.test(text(bp)), text(bp))
  check('F 浮層寫明不計入的：LINE 待確認、系統發現；不指向「右上鈴鐺」這種不存在的位置', /不算在徽章：LINE 待確認 \d+ · 系統發現 \d+/.test(text(bp)) && !/右上鈴鐺/.test(text(bp)))
  rail?.dispatchEvent(new t.win.MouseEvent('mouseleave'))
  await tick(10)
  // 外殼通知鈴在了（模擬 D 線 global-shell）：通知未讀改由鈴自己顯示，不再算進訊號徽章（同一件事不算兩次）。
  t.one('#noticeBtn')?.classList.add('gs-bell')
  r.workbench.navigate('operating', 0)
  await tick(80)
  const badge2 = t.all('#rail .rail-i').find((e) => text(e.querySelector('em')) === '訊號')?.querySelector('.bdg')
  rail?.dispatchEvent(new t.win.MouseEvent('mouseenter'))
  await tick(20)
  check('F 有外殼通知鈴：通知未讀不算進訊號徽章（＝9）', text(badge2) === '9', text(badge2))
  check('F 有外殼通知鈴：浮層把通知列在「不算在徽章」', new RegExp(`不算在徽章：.*通知 ${unread}（通知另有自己的數字）`).test(text(t.one('#slBadgePop'))) && !/通知未讀/.test(text(t.one('#slBadgePop'))), text(t.one('#slBadgePop')))
  if (!shellBellPresent) t.one('#noticeBtn')?.classList.remove('gs-bell') // 還原成進來時的狀態
  rail?.dispatchEvent(new t.win.MouseEvent('mouseleave'))
  await tick(10)
  check('F 移開就收起', !!t.one('#slBadgePop')?.hidden)
  await t.click(t.one('[data-sl-bar="reply"]', t.one('#rqAlarm')), 80)
  check('F 現在回覆：開到 訊號 › 詢問與回覆，展開那一列', !!t.one('[data-ssot-tbl="srMaster"] tr.ssot-r.on[data-ssot-key="r:REQ-L-LATE"]'))
  check('F 訊號頁自己不顯示細條', !t.one('#rqAlarm .rq-alarm'))
  check('F 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* F2. 今天到期的提醒：送出後本人還沒打開／完成之前仍算在徽章 ------------------ */
{
  const today = (h: number) => { const d = new Date(); d.setHours(h, 0, 0, 0); return d.getTime() }
  const rm = (id: string, extra: Row): Row => ({ id, who: 'yz', by: 'yz', text: id, at: today(0) + 60e3, st: 'sent', guess: '', src: { kind: 'manual', label: '', ref: '' }, task: '', ch: 'site', sentAt: today(0) + 60e3, via: 'site', fail: '', snoozed: 0, created: now, ...extra })
  const r = await mount('yz', (data) => { (data.reminders as Row[]).push(rm('RMD-L-SENT', {}), rm('RMD-L-SEEN', { seenAt: now }), rm('RMD-L-DONE', { st: 'done' })) })
  const t = tools(r)
  r.workbench.navigate('project', 0)
  await tick(80)
  const rail = t.all('#rail .rail-i').find((e) => text(e.querySelector('em')) === '訊號')
  rail?.dispatchEvent(new t.win.MouseEvent('mouseenter'))
  await tick(20)
  check('F2 今天到期提醒：已送出但本人還沒打開的仍算（2）；打開過、已完成的不算', /今天到期提醒\s*2/.test(text(t.one('#slBadgePop'))), text(t.one('#slBadgePop')))
  r.workbench.destroy()
}

/* G. 伺服器純函式 ------------------------------------------------------- */
{
  const d = parseLinePushPrefs('')
  check('G line.push 空值＝預設：提醒開、其他五種關、09:00、18:00、週末不送', d.kinds.remind && !d.kinds.daily && !d.kinds.close && !d.kinds.dueSoon && !d.kinds.late && !d.kinds.mention && d.dailyAt === '09:00' && d.closeAt === '18:00' && d.skipWeekend)
  const p = parseLinePushPrefs('on=daily,late;daily=08:00;close=19:00;weekend=send')
  check('G line.push 解析與還原', !p.kinds.remind && p.kinds.daily && p.kinds.late && p.dailyAt === '08:00' && !p.skipWeekend && serializeLinePushPrefs(p) === 'on=late,daily;daily=08:00;close=19:00;weekend=send', serializeLinePushPrefs(p))
  check('G 壞的時間不收', parseLinePushPrefs('daily=25:00').dailyAt === '09:00')
  // 台北 2026-12-07（一）09:30 = UTC 01:30
  const mon = new Date('2026-12-07T01:30:00Z')
  const ms = mon.getTime()
  const reqs: PushRequest[] = [
    { ref: 'R1', from: 'lily', to: 'yz', kind: 'ask', text: '補光燈', sentAt: ms - 30 * HOUR },
    { ref: 'R2', from: 'lily', to: 'yz', kind: 'ask', text: '場地 A 或 B', sentAt: ms - 18 * HOUR },
    { ref: 'R3', from: 'yz', to: 'lily', kind: 'ask', text: '停車位', sentAt: ms - 50 * HOUR },
    { ref: 'N1', from: 'lily', to: 'yz', kind: 'notice', text: '我聯絡過了', sentAt: ms - HOUR },
    { ref: 'N2', from: 'lily', to: 'yz', kind: 'notice', text: '舊的', sentAt: ms - 30 * HOUR }
  ]
  const all = { ...DEFAULT_LINE_PUSH_PREFS, kinds: { remind: true, dueSoon: true, late: true, daily: true, close: true, mention: true } }
  const input = (over: Record<string, unknown> = {}) => ({ now: mon, config: { enabled: true, dailyCap: 5 }, people: [{ actor: 'yz', lineUserId: 'U-YZ', pushEnabled: true, prefs: all }], requests: reqs, reminders: [], closedToday: new Set<string>(), already: new Set<string>(), sentToday: new Map<string, number>(), names: new Map([['lily', 'Lily'], ['yz', '戴宇星']]), ...over })
  check('G 環境開關沒開：一則都不排（預設關閉）', planPersonalPushes(input({ config: { enabled: false, dailyCap: 5 } })).pushes.length === 0)
  check('G 環境開了、但本人沒打開這五種（預設值）：一則都不排', planPersonalPushes(input({ people: [{ actor: 'yz', lineUserId: 'U-YZ', pushEnabled: true, prefs: parseLinePushPrefs('') }] })).pushes.length === 0)
  const plan = planPersonalPushes(input())
  const kinds = plan.pushes.map((x) => x.kind + ':' + x.ref)
  check('G 逾期（我要回的＋等對方的）、快到期、@我（6 小時內）、每日摘要都排到；只推本人', kinds.includes('late:R1:1') && kinds.includes('late:R3:6') && kinds.includes('dueSoon:R2') && kinds.includes('mention:N1') && !kinds.includes('mention:N2') && kinds.includes('daily:2026-12-07') && plan.pushes.every((x) => x.lineUserId === 'U-YZ'), kinds)
  check('G 每日上限和提醒共用：今天已推 4 則，只剩 1 則', planPersonalPushes(input({ sentToday: new Map([['yz', 4]]) })).pushes.length === 1)
  check('G 推過的不再推（同一個 4 小時時段、同一天的摘要）', !planPersonalPushes(input({ already: new Set(['yz|late|R1:1', 'yz|daily|2026-12-07']) })).pushes.some((x) => x.ref === 'R1:1' || x.kind === 'daily'))
  const sat = new Date('2026-12-05T01:30:00Z')
  check('G 週末不送摘要（每日摘要）', !planPersonalPushes(input({ now: sat })).pushes.some((x) => x.kind === 'daily'))
  const eve = new Date('2026-12-07T10:30:00Z')
  check('G 收工摘要：18:00 後還沒收工送一次，已收工就不送', planPersonalPushes(input({ now: eve })).pushes.some((x) => x.kind === 'close') && !planPersonalPushes(input({ now: eve, closedToday: new Set(['yz']) })).pushes.some((x) => x.kind === 'close'))
  check('G 封鎖官方帳號的人不排', planPersonalPushes(input({ people: [{ actor: 'yz', lineUserId: 'U-YZ', pushEnabled: false, prefs: all }] })).pushes.length === 0)
  check('G 私訊內容沒有網址、沒有別人的私訊', plan.pushes.every((x) => !/https?:/.test(x.text)))
  const rmRows = [{ targetKey: 'yz', status: 'sent', remindAt: ms - HOUR, seenAt: null }, { targetKey: 'yz', status: 'sent', remindAt: ms - HOUR, seenAt: ms }, { targetKey: 'yz', status: 'scheduled', remindAt: ms + HOUR }, { targetKey: 'yz', status: 'done', remindAt: ms - HOUR }]
  check('G 每日摘要的「今天提醒」與徽章同一條：已送出未打開的算、打開過或完成的不算', digestCounts(reqs, rmRows, 'yz', mon).remindToday === 2)
  check('G 逾期一次一則的順序：要我回的在前', overdueFor(reqs, 'yz', ms).map((x) => x.ref).join() === 'R1,R3')
  const store = { issues: [{ id: 'I1', owner: 'lily' }, { id: 'I2', owner: 'yz', reviewer: 'lily' }, { id: 'I3', owner: 'yz' }], commitments: [{ id: 'C1', owner: 'yz' }, { id: 'C2', owner: 'lily' }], threads: [{ id: 'T1', p: 'P1' }, { id: 'T2', p: 'P2' }], projects: [{ id: 'P1', owner: 'lily' }, { id: 'P2', owner: 'yz' }] }
  const sc = findingScopeFor(store, ['lily'], new Set(['P1']))
  check('G findingScope：負責或審核的任務、自己的承諾、參與專案的討論串；缺憑證不給', sc.issues.join() === 'I1,I2' && sc.commitments.join() === 'C2' && sc.threads.join() === 'T1' && !sc.voucher && !findingInScope('sig-due-I3', sc) && findingInScope('sig-age-I2', sc) && !findingInScope('sig-vch', sc) && findingInScope('sig-due-I3', null))
  const member = scopeOperatingStore(store, { full: false, seatKeys: ['lily'] }) as Row
  const owner = scopeOperatingStore(store, { full: true, seatKeys: ['yz'] }) as Row
  check('G 成員的 store 帶 findingScope（伺服器決定）；負責人沒有（看全部）', !!member.findingScope && !(member.findingScope as { issues: string[] }).issues.includes('I3') && !('findingScope' in owner))
}

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
