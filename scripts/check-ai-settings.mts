/**
 * 新版介面第 20 輪（PLN-077 · A-09～A-13）：分享前確認、用量與預算、模型與連線、所有對話、月結對話；
 * 以及專案頁三種 AI 草稿改走 ai/drafts（會議結論、議題收尾五欄、新專案起頭）。
 *
 *   npx tsx scripts/check-ai-settings.mts
 *   npx tsx scripts/check-ai-settings.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點（fetch 換成假的伺服器；不呼叫任何模型）：
 *   A. 預覽模式：不打用量、設定、批次、分享 API
 *   B. A-09 分享浮層：私人資料／金流資料兩類、hover 出現在哪一則、遮蔽預設勾、送出帶 maskFinance、研究訪談一行；
 *      取消勾 → maskFinance:false；已分享 → 取消分享；金流對話沒有分享、改一行「金流對話不能分享」；同事的共享對話沒有分享；Esc 關
 *   C. A-11-b 標題列模型膠囊：浮層、目前反白、沒接上的灰掉寫原因、換了 PATCH model；非建立者唯讀
 *   D. A-10 用量與預算：指標列、席位表（hover 最常用的對話；沒分享的只給模式）、訪談 AI 另計、額度設定就地改（PATCH settings）、
 *      伺服器拒絕時錯誤留在浮層、近 6 個月；成員沒有席位表與改額度
 *   E. A-11 模型與連線：供應者表、模型表、新對話預設（只有負責人能換）；成員看不到登入方式
 *   F. A-12 所有對話：篩選、搜尋、第一個問題 hover、建立者才有列動作與勾選、批次封存／刪除（刪除按兩次）、Esc 取消、
 *      金流對話「不能分享」、待確認膠囊帶到待確認並篩這個對話、清單分組
 *   G. A-13 月結對話：紅色說明、到金流繼續、月結清單唯讀副本、輸入框停用、點一下開新的金流助理對話
 *   H. 專案頁三種草稿改走 ai/drafts（不再打 ai/objects）、示範模式回規則草稿
 *   I. 寬度：1440／1180／1024／820／375 分享浮層、批次列、額度浮層都在視窗內
 *   J. 契約：migration 只新增可空欄位（依名稱尾段找）、路由在、ops:check 有這支、manifest externalRegisterable=false、§12.1
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { mountAll } from './operating-runtime-harness'
import { maskFinanceNumbers, isFinanceCite } from '../src/lib/ai/journal-ai/finance-mask'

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
type Mounted = { root: HTMLElement; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): Row } }

/* ---------- 純函式：遮金流數字 ---------- */
check('L 遮蔽：幣別、千分位、帶單位、五位數以上的數字換成 ▇▇', maskFinanceNumbers('柏翰簽約款 NT$93,000（11/20），尾款 93000 元、3 萬、US$12.4') === '柏翰簽約款 ▇▇（11/20），尾款 ▇▇ 元、▇▇ 萬、▇▇', maskFinanceNumbers('柏翰簽約款 NT$93,000（11/20），尾款 93000 元、3 萬、US$12.4'))
check('L 遮蔽：日期、百分比、代號不動', maskFinanceNumbers('簽約 50%、驗收 50%；PRJ-2026-011 在 2026-12-06 與 12/08') === '簽約 50%、驗收 50%；PRJ-2026-011 在 2026-12-06 與 12/08')
// 安全驗證第 20 輪第一次修正：39 種金額寫法（全形、負號、表格、小數、英文幣別在後、k）全部遮到沒有數字；日期、時間、百分比、年份、代號、一兩位數不動
const MONEY_CASES = ['NT$93,000', 'NT$ 93,000', 'NT$93000', 'US$12.4', '$500', '＄500', 'NTD 93000', '93,000', '1,234,567.89', '93000 元', '93000元', '500元', '3 萬', '9.3萬', '3千元', '1.5 億', '９３，０００', '９３０００元', 'ＮＴ＄９３，０００', '９３,０００', '-93,000', '-93000', '−93,000', '－93,000', '（93,000）', '(93,000)', '1234.5', '4500', '預算 4500', '| 4500 |', '| 93000 |', '|93,000|', 'budget:93000', '金額：93000', '金額:93000', '93k', '93K', 'USD93000', 'TWD 93,000', '93,000.50 元', '0.5萬', '約 9 萬 3 千元', '93000NTD', '93000 TWD', '4,500', '餘額 -4,500 元', '金額 1,200.5', '單價 1200', '九萬三千元', '三萬元', '九三〇〇〇', 'NT93,000', 'NT93000', 'RMB93000', '柏翰_93000元.pdf', '報價_93,000.pdf', 'invoice_93000.pdf', '93000_尾款', '尾款93000.pdf', '93 000', "93'000", '93.000,00', '9.3e4', '93_000', '9_3000', 'HK$930', 'TW$93,000', '93000円', 'NT 4500', '交通費 NT 4500 元', 'NT 930', 'RMB 930', 'JPY 4500', 'EUR 930', 'GBP 9300']
const moneyLeaks = MONEY_CASES.map((c) => [c, maskFinanceNumbers(c)]).filter(([, r]) => /[0-9０-９]/.test(r) || /[〇零一二兩三四五六七八九十百千萬億]{2,}/.test(r))
check(`L 遮蔽：${MONEY_CASES.length} 種金額寫法（含中文數字、字母前綴、檔名裡的金額、底線／空白／撇號分組）都遮到沒有數字`, MONEY_CASES.length >= 39 && moneyLeaks.length === 0, moneyLeaks)
check('L 遮蔽：負號與數字一起遮（餘額 -4,500 元 不留前段）', maskFinanceNumbers('餘額 -4,500 元') === '餘額 ▇▇ 元' && maskFinanceNumbers('-93000') === '▇▇')
check('L 遮蔽：多行表格儲存格裡的數字一律遮（含兩位數）', maskFinanceNumbers('| 項目 | 金額 |\n|---|---|\n| 人力 | 45 |\n| 雜支 | 4500 |') === '| 項目 | 金額 |\n|---|---|\n| 人力 | ▇▇ |\n| 雜支 | ▇▇ |')
// assert-change: Owner r45-2（2026-12-07 第 45 輪 A-09 代號繞法）'v93000' 從「不動」移到下面的「要遮」清單；其餘不動的例子照舊，另加代號類
const KEEP_CASES = ['12.5%', '2026-12-06', 'PRJ-2026-011', '11/20', '10:00', '2026 年', '共 3 件', 'Claude Sonnet 5.5', 'GPT-6.2', '簽約 50%、驗收 50%', 'rt 團隊檔1796573689074.pdf', '會議_20261120_摘要.docx', '報價_20261120.pdf', '2026/12/06', 'v2.3.1', 'claude-opus-5-5', '第 12 期', '13:45', '十一月', '三十天', 'NT 2', 'EUR 5', 'PRJ2026', 'ISO9001', 'gpt4o', 'port3051', 'EUR5', 'TXN-R20', 'R20-3', 'A1', 'B12', 'v2', '1、2、3 件', 'cmh3k9x0000001abcd', 'total 3 件', 'Q3 2026', 'Q4 2026', 'H1 2026', 'FY 2026', 'Y2K', 'present 3', 'amount 93', 'paint4500']
const keepBroken = KEEP_CASES.filter((c) => maskFinanceNumbers(c) !== c)
check('L 遮蔽：日期、時間、百分比、年份、代號、一兩位數不動', keepBroken.length === 0, keepBroken)
// 第 45 輪（A-09 代號繞法，安全驗證第 20 輪 non_blocking）：前面緊貼英文字、拆開寫的千分位
const GLUED_CASES = ['v93000', 'v93,000', 'v930元', 'x93000', 'A93000', 'total93,000', 'NT4500', 'NT930', 'fee1200', 'amount 93、000', '尾款：93、000', '93 、 000', '尾款93、000元', 'USD93,000', 'amount93000', 'payment 93000', 'rent 30,000', 'account 93,000', 'client 12345', 'amount4500']
const gluedLeaks = GLUED_CASES.map((c) => [c, maskFinanceNumbers(c)]).filter(([, r]) => /[0-9０-９]/.test(r))
check(`L 遮蔽：代號繞法 ${GLUED_CASES.length} 例（v93000、total93,000、NT4500 緊貼、93、000 拆開）都遮到沒有數字`, gluedLeaks.length === 0, gluedLeaks)
check('L 遮蔽：緊貼英文字只換數字那一段（v▇▇、total▇▇、NT▇▇），拆開的千分位整段換掉', maskFinanceNumbers('v93000') === 'v▇▇' && maskFinanceNumbers('total93,000') === 'total▇▇' && maskFinanceNumbers('NT4500') === 'NT▇▇' && maskFinanceNumbers('共 2 筆：93、000') === '共 2 筆：▇▇', [maskFinanceNumbers('v93000'), maskFinanceNumbers('共 2 筆：93、000')])
check('L 遮蔽：只換被遮的那一段，其他全形標點原樣保留', maskFinanceNumbers('尾款：９３，０００元，下週付。') === '尾款：▇▇元，下週付。')
check('L 金流引用：交易、期、發票、月結快照是金流；日誌行、議題不是', ['txn:T1', 'period:2026-11', 'invoice:I1', 'close:2026-11', 'project_budget:P1'].every(isFinanceCite) && !['line:2026-12-01:yz:b1', 'issue:I1', 'asset:A1'].some(isFinanceCite))

/* ---------- 假伺服器 ---------- */
const g = globalThis as unknown as Record<string, unknown>
const calls: Array<{ url: string; method: string; body: Row | null }> = []
const S = (id: string, title: string, extra: Row = {}) => ({ id, title, titleAuto: false, pinned: false, archived: false, lastMessageAt: '2026-12-06T01:00:00Z', createdAt: '2026-12-06T00:00:00Z', agent: 'journal', ownerKey: 'yz', isOwner: true, shared: false, model: 'claude-sonnet-5-5', modelLabel: 'Claude Sonnet 5.5', object: null, mode: 'chat', work: null, unshareable: false, monthClose: null, maskFinance: true, firstQuestion: '', pending: 0, ...extra })
const SID = '11111111-1111-4111-8111-111111111111'
const SHARED = '22222222-2222-4222-8222-222222222222'
const LILY = '33333333-3333-4333-8333-333333333333'
const CLOSE = '44444444-4444-4444-8444-444444444444'
const WORK = '55555555-5555-4555-8555-555555555555'
let me: 'yz' | 'lily' = 'yz'
const baseSessions = () => [
  S(SID, '柏翰報價的付款條件', { firstQuestion: '最近柏翰的報價怎麼付款？', pending: 2, pinned: true }),
  S(SHARED, '會計 SSOT 的驗收清單', { shared: true, agent: 'project' }),
  S(LILY, 'AI BA 訪談題綱', { ownerKey: 'lily', isOwner: me === 'lily', shared: true, firstQuestion: 'BA 訪談要問哪些？' }),
  S(CLOSE, '月結 2026-11', { agent: 'cashflow', mode: 'work', unshareable: true, monthClose: '2026-11', model: 'claude-sonnet-5-5' }),
  S(WORK, '柏翰 · 報價 v3', { mode: 'work', agent: 'project', archived: false }),
].map((s) => ({ ...s, isOwner: s.ownerKey === me })).filter((s) => me === 'yz' || s.ownerKey === 'lily' || s.shared)
let sessions = baseSessions()
const msg = (id: string, seq: number, role: string, t: string, extra: Row = {}) => ({ id, seq, role, text: t, pins: [], citations: [], steps: [], sentRefs: [], status: 'done', error: null, createdAt: '2026-12-06T01:0' + seq + ':00Z', mock: false, authorKey: 'yz', proposals: [], modelLabel: 'Claude Sonnet 5.5', ...extra })
const chatMsgs = [msg('aaaaaaaa-0000-4000-8000-000000000001', 1, 'user', '最近柏翰的報價怎麼付款？'), msg('aaaaaaaa-0000-4000-8000-000000000002', 2, 'assistant', '分兩期：簽約 50%、驗收 50%。', { sentRefs: [{ cite: 'txn:TXN-1', label: '交易 · 柏翰簽約款 93,000（11/20）', chars: 40 }, { cite: 'line:2026-11-26:yz:b1', label: '私人日誌 11/26 · 客戶問能不能月結 60 天', chars: 30 }] })]
const closeMsgs = [msg('bbbbbbbb-0000-4000-8000-000000000001', 1, 'assistant', '11 月還有 3 件要你回答。'), msg('bbbbbbbb-0000-4000-8000-000000000002', 2, 'user', '手續費是跨行轉帳'), msg('bbbbbbbb-0000-4000-8000-000000000003', 3, 'assistant', '已整理成清單，在金流按「確認並完成」才會寫進帳裡。', { steps: [{ tool: 'close_checklist', label: '銀行勾稽 4 筆' }, { tool: 'close_checklist', label: '紙本憑證標記 12/03 寄出（2 張）' }, { tool: 'close_checklist', label: '異常說明 1 項' }] })]
const allModels = [
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', note: '預設', provider: 'anthropic', connected: true },
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', note: '最仔細', provider: 'anthropic', connected: true },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', note: '最便宜', provider: 'anthropic', connected: true },
  { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', note: 'OpenAI 均衡', provider: 'openai', connected: false },
]
let defaultModel = 'claude-sonnet-5-5'
let cap = 150
const usage = () => {
  const base = { month: '2026-12', provider: 'anthropic', providers: [{ id: 'anthropic', label: 'Claude' }], models: allModels.filter((m) => m.connected), allModels, defaultModel, defaultModelSource: 'org', capUsd: cap, spentUsd: 38.2, mineUsd: me === 'yz' ? 25.8 : 12.4, mineAnswers: 61, pool: me === 'yz' ? 'owner' : 'team', blocked: null, teamCapUsd: cap - 45, teamSpentUsd: 12.4, interviewAsks: 14, interviewReads: 32 }
  if (me !== 'yz') return base
  return { ...base, claudeAuth: '身份聯合（Vercel OIDC）', providerChecks: [{ id: 'anthropic', connected: true, lastOkAt: '2026-12-04T02:00:00Z' }, { id: 'openai', connected: false, lastOkAt: null }], bySeat: [{ seat: 'yz', usd: 25.8, answers: 61, avgUsd: 0.42, lastMonthUsd: 71.2, agents: ['journal', 'project', 'cashflow'], top: [{ id: SID, title: '柏翰報價的付款條件', mode: 'chat', n: 12 }] }, { seat: 'lily', usd: 12.4, answers: 29, avgUsd: 0.43, lastMonthUsd: 25.3, agents: ['journal', 'project'], top: [{ id: null, title: null, mode: 'chat', n: 9 }, { id: LILY, title: 'AI BA 訪談題綱', mode: 'chat', n: 4 }] }], ownerReserveUsd: 45, ownerSpentUsd: 25.8, lastMonthUsd: 96.5, nearCap: false, budgetSource: 'org', headroomUsd: 0.5, warnRatio: 0.8, history: [{ month: '2026-07', usd: 60 }, { month: '2026-08', usd: 70 }, { month: '2026-09', usd: 80 }, { month: '2026-10', usd: 90 }, { month: '2026-11', usd: 96.5 }, { month: '2026-12', usd: 38.2 }] }
}
const json = (v: unknown, status = 200) => ({ ok: status < 400, status, body: null, json: async () => v })
g.fetch = async (url: unknown, init?: { method?: string; body?: string }) => {
  const method = init?.method || 'GET'
  const body = init?.body && typeof init.body === 'string' ? (JSON.parse(init.body) as Row) : null
  const u = String(url)
  calls.push({ url: u, method, body })
  const A = '/api/company/operating/ai'
  if (u === A + '/sessions' && method === 'GET') return json({ sessions })
  if (u === A + '/sessions' && method === 'POST') { const s = S('66666666-6666-4666-8666-666666666666', '新對話', { agent: body?.agent || 'journal' }); sessions = [s, ...sessions]; return json({ session: s }, 201) }
  if (u === A + '/sessions/batch') {
    const ids = (body?.ids as string[]) || []
    const mine = ids.filter((id) => sessions.find((s) => s.id === id)?.isOwner)
    if (body?.action === 'archive') sessions = sessions.map((s) => (mine.includes(s.id) ? { ...s, archived: true } : s))
    if (body?.action === 'delete') sessions = sessions.filter((s) => !mine.includes(s.id))
    return json({ done: mine, skipped: ids.length - mine.length, sessions: sessions.filter((s) => mine.includes(s.id)) })
  }
  if (u.startsWith(A + '/usage')) return json(usage())
  if (u === A + '/settings' && method === 'PATCH') {
    if (me !== 'yz') return json({ error: 'AI 額度與預設模型只有負責人能改。', code: 'forbidden' }, 403)
    if (body?.capUsd !== undefined && Number(body.capUsd) < 45) return json({ error: '負責人保留不能超過每月上限。', code: 'invalid' }, 400)
    if (body?.capUsd !== undefined) cap = Number(body.capUsd)
    if (body?.defaultModel) defaultModel = String(body.defaultModel)
    return json(usage())
  }
  if (u === A + '/pending') return json({ counts: { proposals: 2, drafts: 0 }, pending: [], processed: [], processedDays: 7 })
  const share = u.match(/\/sessions\/([0-9a-f-]+)\/share$/)
  if (share && method === 'GET') return json({ shared: false, privateItems: [{ cite: 'line:2026-11-26:yz:b1', label: '私人日誌 11/26 · 客戶問能不能月結 60 天' }], financeItems: [{ cite: 'txn:TXN-1', label: '交易 · 柏翰簽約款 93,000（11/20）' }, { cite: 'project_budget:P1', label: '專案預算 · 柏翰' }], maskFinance: true, unshareable: false })
  if (share && method === 'POST') { sessions = sessions.map((s) => (s.id === share[1] ? { ...s, shared: !!body?.shared } : s)); return json({ session: sessions.find((s) => s.id === share[1]) }) }
  const m1 = u.match(/\/sessions\/([0-9a-f-]+)\/messages$/)
  if (m1) return json({ messages: m1[1] === CLOSE ? closeMsgs : chatMsgs, session: null })
  const m2 = u.match(/\/sessions\/([0-9a-f-]+)$/)
  if (m2 && method === 'PATCH') { sessions = sessions.map((s) => (s.id === m2[1] ? { ...s, ...body, modelLabel: (body?.model ? allModels.find((x) => x.id === body.model)?.label : undefined) ?? s.modelLabel } : s)); return json({ session: sessions.find((s) => s.id === m2[1]) }) }
  if (u.startsWith(A + '/memories?session=')) return json({ used: [], hiddenUsed: 0, byMessage: {}, candidates: [], isOwner: me === 'yz' })
  if (u.startsWith(A + '/toolsets')) return json({ agent: 'journal', canToggle: true, groups: [], isOwner: me === 'yz' })
  if (u.startsWith(A + '/habits')) return json({ mine: {}, fields: [], suggestions: [], company: {}, companyFields: [], isOwner: me === 'yz' })
  if (u.startsWith(A + '/drafts')) return json({ drafts: [] })
  if (method === 'POST' && body && Array.isArray(body.commands)) return json({ version: 1, applied: (body.commands as unknown[]).map(() => 'ok'), rejected: [] })
  return json({ version: 1 })
}
const hit = (re: RegExp, method?: string) => calls.filter((c) => re.test(c.url) && (!method || c.method === method))

async function mount(who: 'yz' | 'lily', database: boolean, width = 1440) {
  me = who
  sessions = baseSessions()
  const r = (await mountAll('showcase', runtimePath, (state) => {
    if (database) state.dataSource = 'database'
    const d = state.data as Row
    d.me = who
    return state
  }, { walk: false })) as unknown as Mounted
  const w = r.root.ownerDocument.defaultView as unknown as { Element: { prototype: Record<string, unknown> }; innerWidth: number; innerHeight: number }
  w.Element.prototype.scrollIntoView = function () {}
  w.innerWidth = width
  w.innerHeight = 900
  return r
}
let r = await mount('yz', false)
const all = (sel: string, scope: ParentNode | null = r.root) => (scope ? Array.from(scope.querySelectorAll(sel)) : []) as HTMLElement[]
const one = (sel: string, scope: ParentNode | null = r.root) => (scope ? scope.querySelector(sel) : null) as HTMLElement | null
const click = async (el: Element | null | undefined, ms = 80) => { ;(el as HTMLElement | null)?.click(); await tick(ms) }
const win = () => r.root.ownerDocument.defaultView as unknown as typeof globalThis & { KeyboardEvent: typeof KeyboardEvent; Event: typeof Event }
const hover = async (el: Element | null | undefined) => { el?.dispatchEvent(new (win().Event)('pointerover', { bubbles: true })); await tick(20) }
const tip = () => one('#awTip.on')
const esc = async () => { r.root.dispatchEvent(new (win().KeyboardEvent)('keydown', { key: 'Escape', bubbles: true })); await tick(60) }
// 重畫後焦點常掉到 body：Esc 從 body 送出，也要關得掉（畫面驗證第 20 輪）
const escBody = async () => { const d = r.root.ownerDocument; ;(d.activeElement as HTMLElement | null)?.blur?.(); d.body.dispatchEvent(new (win().KeyboardEvent)('keydown', { key: 'Escape', bubbles: true, composed: true })); await tick(60) }
const tree = (re: RegExp) => all('.aw-tr').find((b) => re.test(text(b)))
const type = (el: HTMLElement | null, value: string) => { if (!el) return; (el as HTMLInputElement).value = value; el.dispatchEvent(new (win().Event)('input', { bubbles: true })) }
const open = async (title: RegExp) => { await click(tree(title), 200) }

/* A. 預覽模式 */
r.workbench.navigate('ai', 0)
await tick(100)
check('A 預覽模式：不打用量、設定、批次、分享 API', hit(/\/ai\/(usage|settings|sessions\/batch)|\/share$/).length === 0)
r.workbench.destroy()

/* B. A-09 分享浮層 */
r = await mount('yz', true)
r.workbench.navigate('ai', 0)
await tick(300)
await open(/柏翰報價的付款條件/)
const shareBtn = one('[data-as-share]')
check('B 標題列「分享」（建立者、有訊息）', !!shareBtn && /分享/.test(text(shareBtn)))
await click(shareBtn, 150)
const pop = one('.as-share')
check('B 浮層貼在標題列正下方（0 高錨點緊接標題列，不蓋住標題列按鈕）', pop?.parentElement?.classList.contains('as-share-anchor') === true && !!pop?.parentElement?.previousElementSibling?.classList.contains('aw-head'))
check('B 浮層：標題「分享給公司」＋說明「同事看得到、可以接著問；新的提問只用公司看得到的資料」', /分享給公司/.test(text(one('.as-share-h'))) && /同事看得到、可以接著問；之後的新提問只用公司看得到的資料/.test(text(pop)))
check('B 兩類：私人資料 · 1 項（鎖頭）、金流資料 · 2 項（紅色）', /私人資料 · 1 項/.test(text(pop)) && /金流資料 · 2 項/.test(text(one('[data-as-fin]'))) && all('[data-as-fin] li').length === 2)
await hover(all('.as-share-g li')[0])
check('B 每項 hover 顯示出現在哪一則答案', /出現在第 1 則答案/.test(text(tip())), text(tip()))
const maskBox = one('[data-as-mask]') as HTMLInputElement | null
check('B 「分享前把金流數字從答案裡遮掉」預設勾', !!maskBox && maskBox.checked && /分享前把金流數字從答案裡遮掉/.test(text(maskBox.parentElement)))
await hover(maskBox?.parentElement)
check('B 遮蔽勾選 hover 示範遮蔽後的樣子', /▇▇/.test(text(tip())))
check('B 研究訪談的內容一律不會出現（一行）＋「取消」「我確認，分享」', /研究訪談的內容一律不會出現/.test(text(pop)) && /我確認，分享/.test(text(one('[data-as-share-ok]'))) && !!one('[data-as-share-cancel]'))
await click(one('[data-as-share-ok]'), 150)
const post1 = hit(/\/share$/, 'POST').at(-1)
check('B 我確認，分享 → POST { shared:true, confirm:true, maskFinance:true }', post1?.body?.shared === true && post1?.body?.confirm === true && post1?.body?.maskFinance === true, post1?.body)
check('B 分享後浮層關掉、按鈕變「共享中」', !one('.as-share') && /共享中/.test(text(one('[data-as-share]'))))
await click(one('[data-as-share]'), 150)
check('B 已分享：浮層改成「這個對話已分享給公司」＋取消分享', /這個對話已分享給公司/.test(text(one('.as-share'))) && !!one('[data-as-unshare]'))
await click(one('[data-as-unshare]'), 150)
check('B 取消分享 → POST { shared:false }', hit(/\/share$/, 'POST').at(-1)?.body?.shared === false)
await click(one('[data-as-share]'), 150)
;(one('[data-as-mask]') as HTMLInputElement).checked = false
one('[data-as-mask]')?.dispatchEvent(new (win().Event)('change', { bubbles: true }))
await click(one('[data-as-share-ok]'), 150)
check('B 取消勾選 → maskFinance:false', hit(/\/share$/, 'POST').at(-1)?.body?.maskFinance === false)
await click(one('[data-as-share]'), 150)
await esc()
check('B Esc 關掉分享浮層', !one('.as-share'))
await click(one('[data-as-share]'), 150)
await escBody()
check('B 焦點在 body 時 Esc 仍關掉分享浮層', !one('.as-share'))
await open(/月結 2026-11/)
check('B 金流對話：分享按鈕不出現（月結對話整頁唯讀，見 G）', !one('[data-as-share]'))
r.workbench.destroy()
r = await mount('lily', true)
r.workbench.navigate('ai', 0)
await tick(300)
await open(/會計 SSOT 的驗收清單/)
check('B 同事的共享對話：非建立者不出現分享', !one('[data-as-share]') && !one('[data-as-noshare]'))
r.workbench.destroy()

/* C. A-11-b 模型膠囊 */
r = await mount('yz', true)
r.workbench.navigate('ai', 0)
await tick(300)
await open(/柏翰報價的付款條件/)
const cap1 = one('[data-as-cap]')
check('C 標題列模型膠囊（不是原生選單）', !!cap1 && /Sonnet 5\.5/.test(text(cap1)) && !one('.aw-head select.ja-model'))
await click(cap1, 100)
const mp = one('.as-mpop')
check('C 浮層：「這個對話用的模型（換了從下一則開始）」、目前反白', /換了從下一則開始/.test(text(mp)) && /Sonnet/.test(text(one('.as-mpop button.on'))))
const gpt = one('[data-as-model="gpt-6.2-sol"]') as HTMLButtonElement | null
check('C 沒接上的灰掉並寫原因', !!gpt && gpt.disabled && /負責人接上後才能選/.test(text(gpt)))
await click(one('[data-as-model="claude-opus-5-5"]'), 150)
await click(one('[data-as-cap]'), 100)
await escBody()
check('C 焦點在 body 時 Esc 關掉模型浮層', !one('.as-mpop'))
await click(one('[data-as-cap]'), 100)
check('C 換 Opus → PATCH sessions/:id { model }', hit(new RegExp(SID + '$'), 'PATCH').some((c) => c.body?.model === 'claude-opus-5-5'))
await open(/AI BA 訪談題綱/)
check('C 非建立者：膠囊唯讀（沒有浮層）', !!one('.as-cap.ro') && !one('.as-capwrap'))
r.workbench.destroy()

/* D. A-10 用量與預算 */
r = await mount('yz', true)
r.workbench.navigate('ai', 0)
await tick(300)
await click(tree(/用量與預算/), 200)
const up = one('[data-as-usage]')
check('D 頁首「2026 年 12 月 · 台灣時間」「公司 AI 用量 US$38.20 / 150」', /2026 年 12 月 · 台灣時間/.test(text(up)) && /公司 AI 用量 US\$38\.20 \/ US\$150/.test(text(up?.querySelector('h2'))), text(up?.querySelector('h2')))
check('D 指標列：全公司本月（進度條）、同事那一份、負責人保留（同事用不到）、上個月', /全公司本月/.test(text(one('[data-as-metrics]'))) && /同事那一份/.test(text(one('[data-as-metrics]'))) && /負責人保留US\$45（同事用不到）/.test(text(one('[data-as-metrics]')).replace(/\s/g, '')) && /上個月/.test(text(one('[data-as-metrics]'))) && all('[data-as-metrics] .as-bar').length === 2)
const seats = all('[data-as-seats] tbody tr.as-seat')
check('D 席位表：本月、則、每則平均、用到的預設、上個月', seats.length === 2 && /US\$25\.80/.test(text(seats[0])) && /61/.test(text(seats[0])) && /US\$0\.42/.test(text(seats[0])) && /日誌/.test(text(seats[0])) && /金流/.test(text(seats[0])) && /US\$71\.20/.test(text(seats[0])))
await hover(seats[1])
check('D hover 席位：最常用的對話只給自己的或已分享的標題；沒分享的只給模式與則數', /一個聊天（沒分享）/.test(text(tip())) && /AI BA 訪談題綱/.test(text(tip())) && /只列你自己的或已分享的標題/.test(text(tip())))
check('D 訪談 AI（外部）另計：14 問、讀取 32 次', /訪談 AI（外部）/.test(text(one('[data-as-interview]'))) && /14 問/.test(text(one('[data-as-interview]'))) && /讀取 32 次/.test(text(one('[data-as-interview]'))) && /另計/.test(text(one('[data-as-interview]'))))
check('D 額度設定：每月上限、負責人保留、送出前預留、提醒', ['cap', 'reserve', 'headroom', 'warn'].every((k) => !!one(`[data-as-set="${k}"]`)) && /兩個月都超過 80%/.test(text(one('[data-as-set="warn"]'))) && /US\$0\.50/.test(text(one('[data-as-set="headroom"]'))))
check('D 只有上限與保留能點（送出前預留、提醒唯讀）', !!one('[data-as-edit="cap"]') && !!one('[data-as-edit="reserve"]') && !one('[data-as-edit="headroom"]') && !one('[data-as-edit="warn"]'))
await click(one('[data-as-edit="cap"]'), 100)
check('D 點值出浮層「改每月上限」＋存檔', /改每月上限/.test(text(one('[data-as-pop="cap"]'))) && !!one('[data-as-pop-save]'))
type(one('[data-as-pop-in]'), '10')
await click(one('[data-as-pop-save]'), 150)
check('D 伺服器拒絕：錯誤留在浮層，值不變', /負責人保留不能超過每月上限/.test(text(one('[data-as-pop="cap"]'))) && cap === 150)
type(one('[data-as-pop-in]'), '200')
await click(one('[data-as-pop-save]'), 150)
check('D 存檔 → PATCH settings { capUsd:200 }，浮層關掉、值更新', hit(/\/ai\/settings$/, 'PATCH').some((c) => c.body?.capUsd === 200) && !one('[data-as-pop]') && /US\$200/.test(text(one('[data-as-set="cap"]'))))
await click(all('.aw-top .aw-seg button').find((b) => text(b) === '近 6 個月'), 100)
check('D 近 6 個月：每月一列', all('[data-as-months] tbody tr').length === 6)
r.workbench.destroy()
r = await mount('lily', true)
r.workbench.navigate('ai', 0)
await tick(300)
// assert-change: 第 35 輪 A-16-b（Owner 預檢 35-5）成員的左樹改叫「我的用量」、席位表只有「你」一列（after 圖）；仍斷言沒有改額度、沒有額度設定，另加不含負責人金額，沒有放寬
await click(tree(/我的用量/), 200)
check('D 成員：沒有改額度、沒有額度設定；席位表只有「你」一列（沒有負責人與別人的金額）；看到你本月與同事那一份', !one('[data-as-edit]') && !one('[data-as-settings]') && !one('[data-as-set]') && all('[data-as-seats] tbody tr').length === 1 && !!one('[data-as-seats] [data-as-mine]') && !/25\.80|US\$45/.test(text(one('[data-as-usage]'))) && /你本月/.test(text(one('[data-as-metrics]'))) && /同事那一份/.test(text(one('[data-as-metrics]'))) && /全公司本月/.test(text(one('[data-as-metrics]'))))
r.workbench.destroy()

/* E. A-11 模型與連線 */
r = await mount('yz', true)
r.workbench.navigate('ai', 0)
await tick(300)
await click(tree(/模型與連線/), 200)
check('E 左樹「模型與連線」打開設定頁（不再跳去 AI 團隊分頁）', !!one('[data-as-models]') && /接上了哪些模型、怎麼登入、新對話預設用誰/.test(text(one('[data-as-models] h2'))))
check('E 供應者表：Claude 已接上＋身份聯合、伺服器不放金鑰＋最後檢查；OpenAI 沒有接上', /已接上/.test(text(one('[data-as-provider="anthropic"]'))) && /伺服器不放金鑰/.test(text(one('[data-as-provider="anthropic"]'))) && /12\/04 回答成功/.test(text(one('[data-as-provider="anthropic"]'))) && /沒有接上/.test(text(one('[data-as-provider="openai"]'))))
check('E 模型表：預設、深入、快省；GPT 沒有接上（灰）；Sonnet 打勾「新對話預設」', /預設/.test(text(one('[data-as-modelrow="claude-sonnet-5-5"]'))) && /深入/.test(text(one('[data-as-modelrow="claude-opus-5-5"]'))) && /快、省/.test(text(one('[data-as-modelrow="claude-haiku-5-5"]'))) && one('[data-as-modelrow="gpt-6.2-sol"]')?.classList.contains('as-off') && !!one('[data-as-default="claude-sonnet-5-5"]'))
await click(one('[data-as-setdef="claude-haiku-5-5"]'), 150)
check('E 負責人換新對話預設 → PATCH settings { defaultModel }', hit(/\/ai\/settings$/, 'PATCH').some((c) => c.body?.defaultModel === 'claude-haiku-5-5') && !!one('[data-as-default="claude-haiku-5-5"]'))
check('E 規則說明一行（換了從下一則開始；成員看不到登入方式）', /換了從下一則開始/.test(text(one('[data-as-models] .aw-lock'))) && /成員看不到登入方式與驗證紀錄/.test(text(one('[data-as-models] .aw-lock'))))
r.workbench.destroy()
r = await mount('lily', true)
r.workbench.navigate('ai', 0)
await tick(300)
// assert-change: 第 35 輪 A-16（Owner 預檢 35-5）成員的左樹沒有「模型與連線」與「工具庫」，所以不能再點進模型頁；仍斷言看不到登入方式、最後檢查與「設成新對話預設」，另加沒有模型頁
check('E 成員：左樹沒有模型與連線、工具庫', !tree(/模型與連線/) && !tree(/工具庫/) && !!tree(/我的用量/))
await click(tree(/我的用量/), 100)
check('E 成員：看不到登入方式與最後檢查、沒有「設成新對話預設」、沒有模型與連線頁', !/身份聯合|OIDC|回答成功/.test(r.root.innerHTML) && !one('[data-as-setdef]') && !one('[data-as-models]'))
r.workbench.destroy()

/* F. A-12 所有對話 */
r = await mount('yz', true)
r.workbench.navigate('ai', 0)
await tick(300)
await click(tree(/所有對話/), 200)
const ap = one('[data-as-all]')
check('F 「所有對話 · N」＋「你的對話與同事分享的」＋新對話', /所有對話 · 5/.test(text(ap)) && /你的對話與同事分享的/.test(text(ap?.querySelector('h2'))) && !!one('[data-as-new]'))
check('F 篩選：全部、我的、同事分享的、釘選、有待確認、封存；模式、預設、搜尋', ['全部', '我的', '同事分享的', '釘選', '有待確認', '封存'].every((l) => all('.ssot-fc').some((b) => text(b).startsWith(l))) && all('.ssot-fd').length === 2 && !!one('[data-ssot-search="asf"]'))
const rowOf = (id: string) => one(`[data-ssot-tbl="asAll"] tr[data-ssot-key="${id}"]`)
check('F 表頭：標題、模式、預設、建立者、分享、待確認、最後', ['標題', '模式', '預設', '建立者', '分享', '待確認', '最後'].every((h) => all('[data-ssot-tbl="asAll"] th').some((t) => text(t) === h)))
check('F 金流對話分享欄「不能分享」；共享的「共享」', /不能分享/.test(text(rowOf(CLOSE))) && /共享/.test(text(rowOf(SHARED))))
await hover(one('.as-tt', rowOf(SID)))
check('F 標題 hover 顯示第一個問題', /最近柏翰的報價怎麼付款/.test(text(tip())))
check('F 建立者的列才有動作（改名、釘選、封存、更多）；同事分享的列沒有', !!one('[data-as-row-rename]', rowOf(SID)) && !!one('[data-as-row-more]', rowOf(SID)) && !one('.as-acts', rowOf(LILY)))
const pick = (id: string) => one('input.ssot-pick', rowOf(id))
await click(pick(LILY), 60)
check('F 同事的對話勾不起來（只有建立者能整理）', !one('[data-as-bulk]'))
await click(pick(SID), 60)
await click(pick(SHARED), 60)
check('F 勾選後底部批次列：已選 2 個＋釘選、封存、移到工作、刪除、Esc 取消', /已選 2 個/.test(text(one('[data-as-bulk]'))) && ['[data-as-bulk-pin]', '[data-as-bulk-arch]', '[data-as-bulk-work]', '[data-as-bulk-del]', '[data-as-bulk-cancel]'].every((x) => !!one(x)))
await esc()
check('F Esc 取消勾選', !one('[data-as-bulk]'))
await click(pick(SID), 60)
await escBody()
check('F 焦點在 body 時 Esc 仍取消勾選', !one('[data-as-bulk]'))
await click(pick(SID), 60)
await click(pick(SHARED), 60)
await click(one('[data-as-bulk-arch]'), 200)
const b1 = hit(/\/sessions\/batch$/, 'POST').at(-1)
check('F 批次封存 → POST sessions/batch { ids, action:archive }', b1?.body?.action === 'archive' && (b1?.body?.ids as string[]).length === 2, b1?.body)
check('F 封存後從「全部」消失、在「封存」篩選裡', !rowOf(SID) && !!(await (async () => { await click(all('.ssot-fc').find((b) => text(b).startsWith('封存')), 100); return rowOf(SID) })()))
await click(all('.ssot-fc').find((b) => text(b).startsWith('全部')), 100)
await click(pick(WORK), 60)
await click(one('[data-as-bulk-del]'), 80)
check('F 刪除確認：寬版寫「再按一次刪除 N 個（內容保留在系統）」，窄版只留「再按一次刪除」、說明放 title', /\(內容保留在系統\)|（內容保留在系統）/.test(text(one('[data-as-bulk-del] .as-wide'))) && text(one('[data-as-bulk-del] .as-narrow')) === '再按一次刪除' && /內容保留在系統/.test(one('[data-as-bulk-del]')?.getAttribute('title') || '') && text(one('[data-as-bulk-cancel] .as-narrow')) === '取消')
check('F 刪除要按兩次（第一次只換成確認字）', /再按一次刪除 1 個/.test(text(one('[data-as-bulk-del]'))) && !hit(/\/sessions\/batch$/, 'POST').some((c) => c.body?.action === 'delete'))
await click(one('[data-as-bulk-del]'), 200)
check('F 再按一次 → 批次刪除（軟刪除），列消失', hit(/\/sessions\/batch$/, 'POST').some((c) => c.body?.action === 'delete') && !rowOf(WORK))
type(one('[data-ssot-search="asf"]'), '訪談')
await tick(400)
check('F 搜尋（標題與第一個問題）', !!rowOf(LILY) && !rowOf(CLOSE))
type(one('[data-ssot-search="asf"]'), '')
await tick(400)
await click(all('.ssot-fc').find((b) => text(b).startsWith('封存')), 80)
await click(one(`[data-as-pend="${SID}"]`), 200)
check('F 待確認膠囊：帶到待確認並篩這個對話', !!one('[data-ssot-tbl]') && /待確認|提案/.test(text(one('.aw-main'))) && hit(/\/ai\/pending$/).length > 0)
await click(tree(/所有對話/), 200)
await click(all('.ssot-fc').find((b) => text(b).startsWith('全部')), 80)
await click(all('.aw-top .aw-seg button').find((b) => text(b) === '清單'), 100)
check('F 清單：分組（釘選、今天、這週、更早、同事分享的）', all('[data-ssot-tbl="asAll"] tr.ssot-g').some((t) => /同事分享的/.test(text(t))))
r.workbench.destroy()

/* G. A-13 月結對話 */
r = await mount('yz', true)
r.workbench.navigate('ai', 0)
await tick(300)
await open(/月結 2026-11/)
await tick(150)
check('G 紅色說明列：金流對話不能分享、不能變成公司記憶、這裡只能讀', /金流對話不能分享，也不能變成公司記憶；這裡只能讀/.test(text(one('[data-as-close-warn]'))))
check('G 標題列：工作、金流助理、只有負責人、主按鈕「到金流繼續」', /金流助理/.test(text(one('[data-as-close] .aw-head'))) && /只有負責人/.test(text(one('[data-as-close] .aw-head'))) && /到金流繼續/.test(text(one('[data-as-close-go]'))))
const rowsClose = all('[data-as-close-list] tbody tr')
check('G 月結清單（唯讀副本）：每項「等你在金流確認」', rowsClose.length === 3 && rowsClose.every((tr) => /等你在金流確認/.test(text(tr))) && /銀行勾稽 4 筆/.test(text(rowsClose[0])))
check('G 輸入框停用：沒有輸入框，改成「在這裡輸入會開新的金流助理對話」', !one('[data-as-close] #jaInput') && /在這裡輸入會開新的金流助理對話/.test(text(one('[data-as-close-new]'))))
check('G 沒有分享、模型膠囊唯讀', !one('[data-as-share]') && !!one('[data-as-close] .as-cap.ro'))
check('G 唯讀：問答照列，沒有「存進今天的日誌」「記住這件事」這類答案下方動作', all('[data-as-close-msg]').length === 3 && !one('[data-as-close] .ja-acts') && !/記住這件事|存進今天的日誌/.test(text(one('[data-as-close]'))))
await click(one('[data-as-close-new]'), 200)
check('G 點一下 → 開新的金流助理對話（POST sessions { agent:cashflow }）', hit(/\/ai\/sessions$/, 'POST').some((c) => c.body?.agent === 'cashflow'))
r.workbench.destroy()

/* H. 專案頁三種草稿 */
const pmRest = fs.readFileSync('src/components/yuanzhan/v5/pm-rest.source.js', 'utf8')
const pmTalk = fs.readFileSync('src/components/yuanzhan/v5/pm-talk.source.js', 'utf8')
check('H 會議結論、議題收尾、專案起頭改走 ai/drafts（meeting_recap／thread_close／project_start）', /pmrAiDraftAct\('meeting_recap', oid\)/.test(pmTalk) && /pmrAiDraftAct\('thread_close', tid\)/.test(pmTalk) && /pmrAiDraftAct\('project_start', p\.id\)/.test(pmRest) && /\/api\/company\/operating\/ai\/drafts/.test(pmRest))
check('H 三個呼叫點不再用物件 AI 的回答文字', !/pmrAiDraft\('(occasion|thread|project)'/.test(pmTalk + pmRest))
check('H 示範站、示範模式、拒絕 → err 有值（呼叫端退回規則草稿）', /示範站不呼叫 AI/.test(pmRest) && /示範模式（AI 沒接上）/.test(pmRest) && /AI 找不到依據/.test(pmRest))

/* I. 寬度 */
for (const w of [1440, 1180, 1024, 820, 375]) {
  r = await mount('yz', true, w)
  r.workbench.navigate('ai', 0)
  await tick(250)
  await open(/柏翰報價的付款條件/)
  await click(one('[data-as-share]'), 150)
  check(`I ${w}：分享浮層打得開、「我確認，分享」按得到`, !!one('.as-share') && !!one('[data-as-share-ok]'))
  await click(tree(/所有對話/), 200)
  await click(one('input.ssot-pick', one(`[data-ssot-tbl="asAll"] tr[data-ssot-key="${SID}"]`)), 60)
  check(`I ${w}：批次列在主區塊裡（absolute，左右留邊）、刪除按得到`, !!one('[data-as-bulk]') && !!one('[data-as-bulk-del]') && one('[data-as-bulk]')?.closest('.aw-main') !== null)
  r.workbench.destroy()
}
const css = fs.readFileSync('src/components/yuanzhan/v5/ai-settings.css', 'utf8')
check('I CSS：分享浮層寬度 min(560px, 100% − 32px)、貼在標題列下方（0 高錨點，標題列換行也不蓋住按鈕）、窄屏改滿版；批次列左右留邊、手機固定在視窗底部；表格窄屏改卡片列', /\.as-share\{[^}]*width:min\(560px,calc\(100% - 32px\)\)/.test(css) && /\.as-share-anchor\{position:relative;flex:none;height:0/.test(css) && /@media \(max-width:760px\)\{[\s\S]*\.as-share\{right:8px;width:calc\(100% - 16px\)\}/.test(css) && /\.as-bulk\{position:absolute;[^}]*left:20px;right:20px/.test(css) && /@media \(max-width:760px\)\{[\s\S]*\.as-bulk\{position:fixed;[^}]*bottom:8px/.test(css) && /@media \(max-width:600px\)\{[\s\S]*\[data-ssot-tbl="asAll"\] thead\{display:none\}/.test(css))
const src0 = fs.readFileSync('src/components/yuanzhan/v5/ai-settings.source.js', 'utf8')
check('I CSS：手機「對話清單」抽屜不被原型的全域 .drawer 推出畫面（.ja.drawer 還原成一般版面）；設定頁有手機的對話清單按鈕', /\.ja\.drawer\{position:relative;[^}]*transform:none/.test(css) && (src0.match(/aria-label="對話清單" onclick="jaToggleDrawer\(\)"/g) || []).length >= 3)
check('I CSS：1100 以下批次列的刪除確認與取消只留短字、可橫捲（不撐爆 375／820／1024）', /@media \(max-width:1100px\)\{\.as-bulk \.as-wide\{display:none\}\.as-bulk \.as-narrow\{display:inline\}\.as-bulk\{[^}]*overflow-x:auto/.test(css))
check('I Esc 掛在 document 的 capture（焦點掉到 body 也收得到）', /doc\.addEventListener\('keydown'[\s\S]*capture: true/.test(src0))
check('I CSS：列動作固定在右側；更多選單不被裁掉', /\[data-ssot-tbl="asAll"\] td\[data-col="act"\]\{position:sticky;right:0/.test(css) && /\.as-allpg \.ssot-tbl-wrap\{overflow:visible\}/.test(css))

/* J. 契約 */
const migDirs = fs.readdirSync('prisma/migrations').filter((d) => /^\d{14}_/.test(d)).sort()
// 推送時 land.sh 會把時間戳排到 main 之後，所以依名稱尾段找
const migName = migDirs.filter((d) => d.endsWith('_ai_share_mask_finance'))
const mig = migName.length === 1 ? fs.readFileSync(`prisma/migrations/${migName[0]}/migration.sql`, 'utf8') : ''
check('J migration 只新增可空欄位 share_mask_finance（沒有 DROP／改型別／RENAME／NOT NULL）', migName.length === 1 && !/DROP|ALTER COLUMN|RENAME|NOT NULL/i.test(mig) && /ADD COLUMN IF NOT EXISTS "share_mask_finance" BOOLEAN;/.test(mig), migName)
check('J 路由都在：settings、sessions/batch', ['settings', 'sessions/batch'].every((p) => fs.existsSync(`src/app/api/company/operating/ai/${p}/route.ts`)))
check('J ops:check 有這支', /tsx scripts\/check-ai-settings\.mts/.test(JSON.parse(fs.readFileSync('package.json', 'utf8')).scripts['ops:check']))
const manifest = JSON.parse(fs.readFileSync('docs/2_agent-input/generated/agent-loop/agent-registry/ai-work-desk.agentfacts-lite.json', 'utf8')).manifest
const capIds = (manifest.capabilities as Array<{ id: string }>).map((c) => c.id)
check('J NANDA：manifest 有分享前確認、額度設定、批次、專案草稿；externalRegisterable=false', ['share-preflight', 'usage-budget-settings', 'conversation-batch', 'project-drafts'].every((c) => capIds.includes(c)) && manifest.registry.externalRegisterable === false, capIds)
const src = fs.readFileSync('src/components/yuanzhan/v5/ai-settings.source.js', 'utf8')
check('J §12.1：CSS 顏色只走 var(--token, 後備)', !(css.replace(/var\(--[a-z0-9-]+,[^()]*\)/g, '').match(/#[0-9a-fA-F]{3,8}\b/g) || []).length)
check('J §12.1：原始碼沒有裸色碼、沒有 emoji 圖示', !/#[0-9a-fA-F]{6}\b/.test(src) && !/\p{Extended_Pictographic}/u.test(src))
const svc = fs.readFileSync('src/lib/services/operating-ai.service.ts', 'utf8')
check('J 伺服器：讀共享對話與送模型的歷史都套金流遮蔽；月結對話不能接著問；批次只動建立者的', /masksFinanceFor\(session, actor\) \? views\.map\(maskFinanceMessage\)/.test(svc) && /const masking = masksFinanceFor\(session, actor\)/.test(svc) && /if \(monthCloseOf\(session\)\) throw new AiStateError/.test(svc) && /ownerId: actor\.profileId, deletedAt: null \}, data \}/.test(svc))
check('J 伺服器：每月上限與保留讀組織設定（沒有值才用環境變數）、只有負責人能改、寫稽核', /aiBudgetFromOrg/.test(svc) && /assertOwner\(actor\)/.test(fs.readFileSync('src/lib/services/ai-org-settings.service.ts', 'utf8')) && /entity: "組織設定"/.test(fs.readFileSync('src/lib/services/ai-org-settings.service.ts', 'utf8')))

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
