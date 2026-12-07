/**
 * 新版介面第 35 輪（PLN-077 · A-14～A-18，AI 後半）：模組右側 AI 分段的底部摘要、個人 AI 改存伺服器、成員視角、
 * AI 狀態與「繼續」、手機。
 *
 *   npx tsx scripts/check-ai-later.mts
 *   npx tsx scripts/check-ai-later.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點（fetch 換成假的伺服器；不呼叫任何模型）：
 *   A. 預覽模式：個人 AI 不打伺服器
 *   B. A-15 個人 AI：左樹（對話、所有對話、我的記憶、我的習慣、我的用量）、標題列（聊天／個人 AI／只有你看得到、沒有分享）、
 *      邊界說明、右側三分頁（私人記憶、新學到等你確認、技能只讀、習慣）、答案下方（複製、存進私人日誌、記住這件事）；
 *      送出只送問題（歷史由伺服器重組）、回答中輪詢接上、停止、已停止→再問一次、注音組字中 Enter 不送、
 *      連不上時問題放回輸入框、額度用完輸入框先停用、搬到伺服器（只搬一次、錯誤與示範不搬、搬完清掉瀏覽器那份）、
 *      刪除→最近刪除→還原、改習慣、日誌右側分頁講實話
 *   C. A-16 成員：左樹沒有模型與連線、工具庫；我的用量三個指標＋只有「你」一列＋說明；技能分頁沒有工具庫；記憶標「我的」
 *   D. A-17 公司 AI 狀態：已停止→繼續（POST continue）、工具步數用完→先停在這裡＋繼續、沒有完成→再問一次（帶釘選重送）、
 *      同事的那一則不能替他繼續、額度用完輸入框停用（寫幾號恢復、負責人有設定入口）
 *   E. A-14 模組右側 AI 分段：底部摘要（記憶 N、技能、習慣）點了到 AI 模組右側對應分頁；繼續；額度用完輸入框停用但問題還在
 *   F. A-18 手機：清單抽屜（聊天／工作、釘選、今天、同事分享的、待確認、所有對話、設定、新對話）、標題列大腦＋更多（分享）
 *   G. 寬度與 CSS：五種寬度的 CSS 規則；契約：migration 只新增兩張表、路由在、只有本人、ops:check 有這支、manifest、§12.1
 *   第一次修正（驗證打回 A-15 兩項）：答案上方來源列（伺服器組的摘要＋可展開的步驟與資料）、輸入框左下「檔案」
 *      （列出本人可附的檔、選了出膠囊、送出只帶代號、從電腦上傳走私人上傳）、搬來的回答標記、同事分享串前綴、
 *      手機新對話在頂端、開大腦關掉「更多」、attachables 過關卡、舊 POST 路由移除、搬移 413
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
type Mounted = { root: HTMLElement; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void } }

/* ---------- 假伺服器 ---------- */
const g = globalThis as unknown as Record<string, unknown>
const calls: Array<{ url: string; method: string; body: Row | null }> = []
const P = '/api/company/operating/personal-ai'
const A = '/api/company/operating/ai'
const C1 = '11111111-aaaa-4aaa-8aaa-111111111111'
const C2 = '22222222-aaaa-4aaa-8aaa-222222222222'
const conv = (id: string, title: string, extra: Row = {}) => ({ id, title, titleAuto: false, pinned: false, lastMessageAt: '2026-12-06T01:00:00Z', createdAt: '2026-12-06T00:00:00Z', imported: false, deletedAt: null, restorableUntil: null, ...extra })
const pm = (id: string, seq: number, role: string, t: string, extra: Row = {}) => ({ id, seq, role, text: t, status: 'done', error: null, demo: false, modelLabel: role === 'assistant' ? 'Claude Sonnet 5.5' : null, createdAt: '2026-12-06T01:00:00Z', memoryIds: [], ...extra })
let pConvs: Row[] = []
let pDeleted: Row[] = []
let pMsgs: Record<string, Row[]> = {}
let pBlocked: string | null = null
let pollStage = 0
let offline = false
const pMemUsed = [{ id: 'mem-1', body: '早上 9 點前不排會議，深度工作優先', status: 'active', source: { label: '學自 11/28 私人日誌', conversationId: null }, useCount: 3, lastUsedAt: null, createdAt: '' }]
const pMemCand = [{ id: 'mem-2', body: '想在 2027 讀完 12 本書', status: 'candidate', source: { label: '這次對話「這週想做沒做的事」', conversationId: C1 }, useCount: 0, lastUsedAt: null, createdAt: '' }]
const resetPersonal = () => {
  pConvs = [conv(C1, '這週想做沒做的事'), conv(C2, '2027 年度目標', { pinned: true })]
  pDeleted = []
  pMsgs = {
    [C1]: [pm('pm-1', 1, 'user', '幫我整理這週私人日誌裡想做但還沒做的事'), pm('pm-2', 2, 'assistant', '三件還沒做的事：\n- 讀完《Shape Up》第 4 章［12/02 私人日誌］\n- 預約健康檢查［12/04 私人日誌］', { memoryIds: ['mem-1'], sourcesLine: '讀私人日誌 12/01—12/05 · 讀個人文件 1 份', steps: [{ label: '搜尋日誌「沒做」', hits: 3 }], sources: [{ cite: 'line:2026-12-02:yz:b1', label: '私人日誌 12/02 第 1 行' }], attachments: [] }), pm('pm-5', 3, 'assistant', '以前的回答', { imported: true })],
    [C2]: [pm('pm-3', 1, 'user', '年度目標草稿'), pm('pm-4', 2, 'assistant', '', { status: 'stopped', error: '你按了停止，答案只到這裡。' })],
  }
  pBlocked = null
  pollStage = 0
}
let me: 'yz' | 'lily' = 'yz'
let aiBlocked: string | null = null
let aiMsgs: Row[] = []
const S = (id: string, title: string, extra: Row = {}) => ({ id, title, titleAuto: false, pinned: false, archived: false, lastMessageAt: new Date().toISOString(), createdAt: '2026-12-06T00:00:00Z', agent: 'journal', ownerKey: 'yz', isOwner: true, shared: false, model: 'claude-sonnet-5-5', modelLabel: 'Claude Sonnet 5.5', object: null, mode: 'chat', work: null, unshareable: false, monthClose: null, maskFinance: true, firstQuestion: '', pending: 0, ...extra })
const SID = '33333333-3333-4333-8333-333333333333'
const SH = '44444444-4444-4444-8444-444444444444'
const sessions = () => [S(SID, '週一 Standup 要不要改時間', { pinned: true }), S(SH, 'AI BA 訪談題綱', { ownerKey: 'lily', isOwner: me === 'lily', shared: true })].map((s) => ({ ...s, isOwner: s.ownerKey === me }))
const am = (id: string, seq: number, role: string, t: string, extra: Row = {}) => ({ id, seq, role, text: t, pins: [], citations: [], steps: [], sentRefs: [], status: 'done', error: null, createdAt: '2026-12-06T01:0' + seq + ':00Z', mock: false, authorKey: 'yz', proposals: [], modelLabel: 'Claude Sonnet 5.5', continueKind: null, ...extra })
const usage = () => {
  const base = { month: '2026-12', provider: 'anthropic', providers: [{ id: 'anthropic', label: 'Claude' }], models: [{ id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', note: '', provider: 'anthropic' }], allModels: [{ id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', note: '', provider: 'anthropic', connected: true }], defaultModel: 'claude-sonnet-5-5', defaultModelSource: 'org', capUsd: 150, spentUsd: 38.2, mineUsd: me === 'yz' ? 25.8 : 12.4, mineAnswers: me === 'yz' ? 61 : 29, mineAgents: [{ agent: 'journal', answers: 17, pct: 60 }, { agent: 'project', answers: 12, pct: 40 }], pool: me === 'yz' ? 'owner' : 'team', blocked: aiBlocked, teamCapUsd: 105, teamSpentUsd: 12.4, interviewAsks: 0, interviewReads: 0 }
  return me === 'yz' ? { ...base, bySeat: [{ seat: 'yz', usd: 25.8, answers: 61, avgUsd: 0.42, lastMonthUsd: 71.2, agents: ['journal'], top: [] }], ownerReserveUsd: 45, ownerSpentUsd: 25.8, lastMonthUsd: 96.5, nearCap: false, budgetSource: 'org', headroomUsd: 0.5, warnRatio: 0.8, history: [] } : base
}
const json = (v: unknown, status = 200) => ({ ok: status < 400, status, body: null, json: async () => v })
const sse = (events: Array<[string, unknown]>) => {
  const enc = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({ start(c) { for (const [e, d] of events) c.enqueue(enc.encode(`event: ${e}\ndata: ${JSON.stringify(d)}\n\n`)); c.close() } })
  return { ok: true, status: 200, body, json: async () => ({}) }
}
g.fetch = async (url: unknown, init?: { method?: string; body?: string }) => {
  const method = init?.method || 'GET'
  const body = init?.body && typeof init.body === 'string' ? (JSON.parse(init.body) as Row) : null
  const u = String(url)
  calls.push({ url: u, method, body })
  if (offline && u.startsWith(P)) throw new TypeError('Failed to fetch')
  // ---- 個人 AI ----
  if (u === P + '/conversations' && method === 'GET') return json({ conversations: pConvs, deleted: pDeleted, blocked: pBlocked, model: { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' }, memoryCount: 9 })
  if (u === P + '/conversations' && method === 'POST') { const c = conv('55555555-aaaa-4aaa-8aaa-555555555555', '新對話'); pConvs = [c, ...pConvs]; pMsgs[c.id] = []; return json({ conversation: c }, 201) }
  const pc = u.match(/\/personal-ai\/conversations\/([0-9a-f-]+)(\/messages|\/stop)?$/)
  if (pc) {
    const id = pc[1]
    if (pc[2] === '/messages') {
      const list = pMsgs[id] || (pMsgs[id] = [])
      const user = pm('pu-' + calls.length, list.length + 1, 'user', String(body?.text || ''), { attachments: ((body?.attachments as string[] | undefined) || []).map((ref) => ({ ref, name: ref === 'AST-PRIV-1' ? '12-02 讀書筆記.pdf' : ref, kind: 'pdf' })) })
      const asst = pm('pa-' + calls.length, list.length + 2, 'assistant', '', { status: 'running' })
      list.push(user, asst)
      pollStage = 1
      return json({ conversation: pConvs.find((c) => c.id === id), user, assistant: asst }, 202)
    }
    if (pc[2] === '/stop') { const last = (pMsgs[id] || []).at(-1); if (last) { last.status = 'stopped'; last.error = '你按了停止，答案只到這裡。' } return json({ ok: true }) }
    if (method === 'GET') {
      const list = pMsgs[id] || []
      const last = list.at(-1)
      if (last && last.status === 'running') { if (pollStage >= 2) { last.status = 'done'; last.text = '整理好了［12/03 私人日誌］' } pollStage += 1 }
      return json({ conversation: pConvs.find((c) => c.id === id) || pDeleted.find((c) => c.id === id), messages: list, memories: { used: id === C1 ? pMemUsed : [], candidates: id === C1 ? pMemCand : [] } })
    }
    if (method === 'DELETE') { const c = pConvs.find((x) => x.id === id); pConvs = pConvs.filter((x) => x.id !== id); const d = { ...c, deletedAt: new Date().toISOString(), restorableUntil: '2027-01-06T00:00:00Z' }; pDeleted = [d, ...pDeleted]; return json({ conversation: d }) }
    if (method === 'PATCH') {
      if (body?.restore) { const d = pDeleted.find((x) => x.id === id); pDeleted = pDeleted.filter((x) => x.id !== id); const c = { ...d, deletedAt: null, restorableUntil: null }; pConvs = [c, ...pConvs]; return json({ conversation: c }) }
      pConvs = pConvs.map((c) => (c.id === id ? { ...c, ...(body?.title ? { title: body.title } : {}), ...(typeof body?.pinned === 'boolean' ? { pinned: body.pinned } : {}) } : c))
      return json({ conversation: pConvs.find((c) => c.id === id) })
    }
  }
  if (u === P + '/import') { const c = conv('66666666-aaaa-4aaa-8aaa-666666666666', '舊的問題', { imported: true }); pConvs = [c, ...pConvs]; pMsgs[c.id] = [pm('i1', 1, 'user', '舊的問題'), pm('i2', 2, 'assistant', '舊的回答')]; return json({ conversation: c }, 201) }
  if (u.startsWith(P + '/attachables')) return json({ files: [{ ref: 'AST-PRIV-1', name: '12-02 讀書筆記.pdf', kind: 'pdf', bytes: 1000, where: '私人日誌', bornAt: 1 }, { ref: 'AST-PRJ-1', name: '柏翰報價 v2.pdf', kind: 'pdf', bytes: 2000, where: '專案 · 柏翰', bornAt: 0 }], maxPerTurn: 5 })
  if (u.startsWith(P + '/memories')) return json(method === 'GET' ? { memories: [...pMemUsed, ...pMemCand] } : { memory: pMemUsed[0], ok: true })
  if (u === P + '/settings') return json({ habits: { mine: { tone: (body?.mine as Row | undefined)?.tone ?? 'concise' }, fields: [{ key: 'tone', label: '語氣', options: [{ v: 'concise', l: '精簡', effect: '' }, { v: 'normal', l: '一般', effect: '' }, { v: 'detailed', l: '詳細', effect: '' }] }] }, usage: { spentUsd: 1.2, capUsd: 20, perMinute: 5, runs: 14, blocked: null } })
  // ---- 公司 AI ----
  if (u === A + '/sessions' && method === 'GET') return json({ sessions: sessions() })
  if (u.startsWith(A + '/usage')) return json(usage())
  if (u === A + '/pending') return json({ counts: { proposals: 3, drafts: 1 }, pending: [], processed: [], processedDays: 7 })
  const cont = u.match(/\/ai\/sessions\/([0-9a-f-]+)\/continue$/)
  if (cont) return sse([['meta', { user: am('cu', 9, 'user', '繼續'), assistantId: 'ca' }], ['delta', { text: '接著說完' }], ['done', { message: am('ca', 10, 'assistant', '兩次沒開：11/24、12/01。') }]])
  const m1 = u.match(/\/ai\/sessions\/([0-9a-f-]+)\/messages$/)
  if (m1 && method === 'GET') return json({ messages: aiMsgs, session: null })
  if (m1 && method === 'POST') return sse([['meta', { user: am('ru', 11, 'user', String(body?.text || ''), { pins: body?.pins || [] }), assistantId: 'ra' }], ['done', { message: am('ra', 12, 'assistant', '重問的答案') }]])
  if (u.startsWith(A + '/memories?session=')) return json({ used: [{ id: 'x1', body: 'a', scope: 'company' }, { id: 'x2', body: 'b', scope: 'personal' }], hiddenUsed: 0, byMessage: {}, candidates: [], isOwner: me === 'yz' })
  if (u.startsWith(A + '/memories')) return json({ memories: [], isOwner: me === 'yz' })
  if (u.startsWith(A + '/toolsets')) return json({ agent: 'journal', canToggle: true, groups: [{ id: 'journal', label: '日誌與物件', ability: '讀＋提案', desc: '', tools: [], inPreset: true, orgOff: false, sessionOff: false, on: true }], isOwner: me === 'yz' })
  if (u.startsWith(A + '/habits')) return json({ mine: { tone: 'concise' }, fields: [{ key: 'tone', label: '語氣', options: [{ v: 'concise', l: '精簡', effect: '' }, { v: 'normal', l: '一般', effect: '' }] }], suggestions: [], company: {}, companyFields: [], isOwner: me === 'yz' })
  if (u.startsWith(A + '/objects')) {
    if (method === 'GET') {
      return json({
        object: { type: 'issue', id: 'X', label: '追蹤報價 v2 簽回', module: '專案', financial: false, pinnable: true, preset: 'project', presetLabel: '專案助理' },
        resume: S(SID, '柏翰報價的付款條件', { object: { type: 'issue', ref: 'X' } }),
        sessions: [S(SID, '柏翰報價的付款條件', { object: { type: 'issue', ref: 'X' } })],
        messages: [am('o1', 1, 'user', '下週這個專案有什麼風險？'), am('o2', 2, 'assistant', '', { status: 'stopped', continueKind: 'stopped', error: null })],
        blocked: aiBlocked,
      })
    }
  }
  if (u.startsWith(A + '/drafts')) return json({ drafts: [] })
  if (method === 'POST' && body && Array.isArray(body.commands)) return json({ version: 1, applied: (body.commands as unknown[]).map(() => 'ok'), rejected: [] })
  return json({ version: 1 })
}
const hit = (re: RegExp, method?: string) => calls.filter((c) => re.test(c.url) && (!method || c.method === method))

const LS_DATA = new Map<string, string>()
const LS = { getItem: (k: string) => (LS_DATA.has(k) ? LS_DATA.get(k)! : null), setItem: (k: string, v: string) => { LS_DATA.set(k, String(v)) }, removeItem: (k: string) => { LS_DATA.delete(k) }, clear: () => LS_DATA.clear(), key: (i: number) => [...LS_DATA.keys()][i] ?? null, get length() { return LS_DATA.size } }
Object.defineProperty(globalThis, 'localStorage', { value: LS, configurable: true, writable: true })
// 有了 localStorage，工作台開場會丟一個 storage 事件（設定同步）：Node 沒有 StorageEvent，補一個最小的
if (!(globalThis as Row).StorageEvent) Object.defineProperty(globalThis, 'StorageEvent', { configurable: true, get() { const W = (globalThis as unknown as { window?: { Event: typeof Event } }).window; const E = W?.Event ?? Event; return class extends E { constructor(type: string, init: Row = {}) { super(type); Object.assign(this, init) } } } })
async function mount(who: 'yz' | 'lily', database: boolean, width = 1440, legacy?: Row[]) {
  me = who
  const r = (await mountAll('showcase', runtimePath, (state) => {
    if (database) state.dataSource = 'database'
    ;(state.data as Row).me = who
    return state
  }, { walk: false })) as unknown as Mounted
  const w = r.root.ownerDocument.defaultView as unknown as { Element: { prototype: Record<string, unknown> }; innerWidth: number; innerHeight: number }
  try { Object.defineProperty(w, 'localStorage', { value: LS, configurable: true }) } catch { /* 定義不了就只用全域那一份 */ }
  w.Element.prototype.scrollIntoView = function () {}
  w.innerWidth = width
  w.innerHeight = 900
  // jsdom 的 about:blank 沒有 localStorage：工作台程式讀的是全域那一份，換成記憶體裡的一份
  LS.clear()
  if (legacy) LS.setItem('personal-ai:v1:' + who, JSON.stringify(legacy))
  return r
}
let r = await mount('yz', false)
const all = (sel: string, scope: ParentNode | null = r.root) => (scope ? Array.from(scope.querySelectorAll(sel)) : []) as HTMLElement[]
const one = (sel: string, scope: ParentNode | null = r.root) => (scope ? scope.querySelector(sel) : null) as HTMLElement | null
const click = async (el: Element | null | undefined, ms = 80) => { ;(el as HTMLElement | null)?.click(); await tick(ms) }
const win = () => r.root.ownerDocument.defaultView as unknown as typeof globalThis & { KeyboardEvent: typeof KeyboardEvent; Event: typeof Event }
const typeIn = (el: HTMLElement | null, value: string) => { if (!el) return; (el as HTMLInputElement).value = value; el.dispatchEvent(new (win().Event)('input', { bubbles: true })) }
const key = async (el: HTMLElement | null, k: string, extra: Row = {}) => { el?.dispatchEvent(new (win().KeyboardEvent)('keydown', { key: k, bubbles: true, ...extra })); await tick(120) }
const tree = (re: RegExp) => all('.aw-tr').find((b) => re.test(text(b)))
const goPersonal = async () => {
  await click(one('.jd-tree-b'), 60)
  await click(one('.jd-tree [data-jd-tree="pai"]'), 150)
}

/* A. 預覽模式 */
await goPersonal()
r.workbench.navigate('pai', 0)
await tick(80)
check('A 預覽模式：個人 AI 只有說明、不打個人 AI 的 API', /預覽模式，個人 AI 沒有接上/.test(text(r.root)) && hit(/\/personal-ai\//).length === 0)
r.workbench.destroy()

/* B. A-15 個人 AI */
resetPersonal()
r = await mount('yz', true, 1440, [{ sender: 'user', type: 'text', content: '舊的問題', at: 1 }, { sender: 'ai', type: 'text', content: '舊的回答', at: 2 }, { sender: 'ai', type: 'text', content: '連不上', err: true }, { sender: 'ai', type: 'text', content: '示範', demo: true }])
await goPersonal()
check('B 日誌右側的個人 AI 分頁講實話（存在伺服器 · 只有你看得到），有「在個人 AI 開啟完整對話」', /存在伺服器 · 只有你看得到/.test(text(one('#jsSide'))) && !/只存在這個瀏覽器/.test(text(one('#jsSide'))) && !!one('#jsSide [data-pai-full]'))
await click(one('#jsSide [data-pai-full]'), 200)
check('B 個人 AI 版面：左樹、中間對話、右側三分頁', !!one('.ja.pai .pai-tree') && !!one('.ja.pai #paiThread') && !!one('.ja.pai #paiSide'))
check('B 左樹：新對話、對話（釘選在前）、所有對話 2、我的記憶 9、我的習慣、我的用量', !!one('[data-pai-new]') && text(all('[data-pai-conv]')[0]) === '2027 年度目標' && /所有對話2/.test(text(one('[data-pai-page="all"]'))) && /我的記憶9/.test(text(one('[data-pai-page="memories"]'))) && !!one('[data-pai-page="habits"]') && !!one('[data-pai-page="usage"]'))
await click(one(`[data-pai-conv="${C1}"]`), 150)
check('B 標題列：標題、聊天、個人 AI、只有你看得到（hover 讀得到什麼）、模型；沒有分享', /這週想做沒做的事/.test(text(one('.pai-head b'))) && /聊天/.test(text(one('.pai-head'))) && /個人 AI/.test(text(one('.pai-head'))) && /讀得到：你的私人日誌/.test(one('[data-pai-only]')?.getAttribute('title') || '') && /Sonnet 5.5/.test(text(one('.pai-head'))) && !/分享/.test(text(one('.pai-head'))))
check('B 邊界說明一行：讀不到公司資料（團隊日誌、專案、金流）、公司 AI 也讀不到這裡', /讀不到公司資料（團隊日誌、專案、金流）/.test(text(one('[data-pai-bound]'))) && /公司 AI 也讀不到這裡/.test(text(one('[data-pai-bound]'))))
check('B 答案：依據畫成膠囊（私人日誌）、下方複製、存進私人日誌、記住這件事、用了 1 則記憶', all('.pai-cite').length === 2 && !!one('[data-pai-copy]') && !!one('[data-pai-journal]') && !!one('[data-pai-remember-open]') && /用了 1 則記憶/.test(text(one('.pai-acts'))))
check('B 右側長期記憶：這個對話用到的記憶（私人＋學自哪裡）、新學到等你確認（記住／不要）、全部記憶、私人說明', /早上 9 點前不排會議/.test(text(one('#paiSide'))) && /學自 11\/28 私人日誌/.test(text(one('#paiSide'))) && /新學到、等你確認/.test(text(one('#paiSide'))) && !!one('[data-pai-cand-ok]') && !!one('[data-pai-cand-no]') && !!one('[data-pai-allmem]') && /公司 AI 讀不到/.test(text(one('[data-pai-lock]'))) && !all('#paiSide .ssot-tag').some((t) => /公司|專案|金流/.test(text(t))))
await click(one('[data-pai-cand-ok]'), 120)
check('B 候選「記住」→ PATCH memories { status:active }', hit(/\/personal-ai\/memories$/, 'PATCH').some((c) => c.body?.id === 'mem-2' && c.body?.status === 'active'))
await click(one('[data-pai-remember-open]'), 120)
const remIn = one('[data-pai-remember-in]') as HTMLInputElement | null
check('B 記住這件事：列內輸入框帶答案第一句', !!remIn && /三件還沒做的事/.test(remIn.value))
await key(remIn, 'Enter', { keyCode: 229, isComposing: true })
check('B 記住這件事：注音組字中 Enter 不送', !hit(/\/personal-ai\/memories$/, 'POST').length)
await key(remIn, 'Enter')
const memPost = hit(/\/personal-ai\/memories$/, 'POST').at(-1)
check('B 記住這件事 → POST memories { body, conversationId, messageId }', memPost?.body?.conversationId === C1 && memPost?.body?.messageId === 'pm-2' && /三件還沒做的事/.test(String(memPost?.body?.body)), memPost?.body)
await click(all('[data-pai-side]').find((b) => b.getAttribute('data-pai-side') === 'skills'), 80)
check('B 技能：只讀的三組（私人日誌、私人物件、個人檔案與連結），沒有提案', /私人日誌/.test(text(one('#paiSide'))) && /個人檔案與連結/.test(text(one('#paiSide'))) && /沒有提案卡/.test(text(one('#paiSide'))))
await click(all('[data-pai-side]').find((b) => b.getAttribute('data-pai-side') === 'habits'), 120)
await click(all('#paiSide [data-pai-habit="tone"] button').find((b) => text(b) === '詳細'), 120)
check('B 對話習慣：改了 → PATCH settings { mine:{ tone } }（只套用在個人 AI）', hit(/\/personal-ai\/settings$/, 'PATCH').some((c) => (c.body?.mine as Row | undefined)?.tone === 'detailed') && /只套用在個人 AI/.test(text(one('#paiSide'))))
// 搬到伺服器
check('B 瀏覽器裡的舊紀錄：不自動上傳，顯示「還有 2 則舊對話」＋搬到伺服器', !!one('[data-pai-move]') && /還有 2 則舊對話/.test(text(one('[data-pai-move]'))) && !hit(/\/personal-ai\/import/).length)
await click(one('[data-pai-import]'), 200)
const imp = hit(/\/personal-ai\/import$/, 'POST').at(-1)
check('B 搬到伺服器 → POST import { ref, messages }：錯誤與示範不搬、搬完清掉瀏覽器那份、打開搬來的對話', !!imp && /^local/.test(String(imp.body?.ref)) && (imp.body?.messages as Row[]).length === 2 && !LS.getItem('personal-ai:v1:yz') && !one('[data-pai-move]') && /舊的問題/.test(text(one('.pai-head b'))), imp?.body)
// 送出
await click(one('[data-pai-new]'), 80)
const inp = () => one('#paiInput') as HTMLTextAreaElement | null
typeIn(inp(), '這週想做沒做的事')
await key(inp(), 'Enter', { keyCode: 229 })
check('B 注音組字中（keyCode 229）Enter 不送出', !hit(/\/personal-ai\/conversations$/, 'POST').length)
await key(inp(), 'Enter')
await tick(120)
const sent = hit(/\/personal-ai\/conversations\/[0-9a-f-]+\/messages$/, 'POST').at(-1)
check('B 新對話：先 POST conversations，再 POST messages 只送問題（不送歷史，伺服器自己重組）', hit(/\/personal-ai\/conversations$/, 'POST').length === 1 && !!sent && JSON.stringify(Object.keys(sent.body || {})) === '["text"]' && sent.body?.text === '這週想做沒做的事', sent?.body)
check('B 回答中：狀態列「還在回答中（離開這頁也會在伺服器上跑完）」＋停止、送出停用', /還在回答中（離開這頁也會在伺服器上跑完）/.test(text(one('[data-pai-st="running"]'))) && !!one('[data-pai-stop]') && (one('#paiSendBtn') as HTMLButtonElement | null)?.disabled === true)
await tick(3400)
check('B 輪詢接上：回答出現、狀態列消失', /整理好了/.test(text(one('#paiThread'))) && !one('[data-pai-st="running"]'))
// 停止
typeIn(inp(), '再問一個')
await key(inp(), 'Enter')
await click(one('[data-pai-stop]'), 200)
check('B 停止 → POST stop；之後標「已停止」＋再問一次', hit(/\/stop$/, 'POST').length === 1 && /已停止/.test(text(one('[data-pai-st="stopped"]'))) && !!one('[data-pai-retry]'))
const before = hit(/\/personal-ai\/conversations\/[0-9a-f-]+\/messages$/, 'POST').length
await click(one('[data-pai-retry]'), 150)
check('B 再問一次 → 把上一個問題重送', hit(/\/personal-ai\/conversations\/[0-9a-f-]+\/messages$/, 'POST').length === before + 1 && hit(/\/personal-ai\/conversations\/[0-9a-f-]+\/messages$/, 'POST').at(-1)?.body?.text === '再問一個')
await tick(3400)
// 連不上
offline = true
typeIn(inp(), '連不上時')
await key(inp(), 'Enter')
offline = false
check('B 連不上伺服器：問題放回輸入框、寫「連不上伺服器，問題已放回輸入框」', inp()?.value === '連不上時' && /連不上伺服器，問題已放回輸入框/.test(text(one('#paiThread'))))
// 刪除與還原
await click(one(`[data-pai-conv="${C2}"]`), 150)
check('B 已停止的對話：狀態列與「再問一次」', /已停止/.test(text(one('[data-pai-st="stopped"]'))) && !!one('[data-pai-retry]'))
await click(one('[data-pai-more]'), 80)
check('B 標題列「更多」：改名、刪除（30 天內可以還原）', /改名/.test(text(one('.pai-more'))) && /刪除（30 天內可以還原）/.test(text(one('.pai-more'))))
await click(one('[data-pai-del-cur]'), 150)
check('B 刪除 → DELETE、清單裡看不到', hit(new RegExp(C2 + '$'), 'DELETE').length === 1 && !one(`[data-pai-conv="${C2}"]`))
await click(one('[data-pai-page="all"]'), 150)
check('B 所有對話：表格、最近刪除 · 30 天內可以還原', !!one('[data-pai-table]') && /最近刪除 · 30 天內可以還原/.test(text(one('[data-pai-all]'))) && !!one('[data-pai-restore]'))
await click(one('[data-pai-restore]'), 150)
check('B 還原 → PATCH { restore:true }、回到清單', hit(new RegExp(C2 + '$'), 'PATCH').some((c) => c.body?.restore === true) && !!one(`[data-pai-conv="${C2}"]`))
await click(one('[data-pai-page="usage"]'), 200)
check('B 我的用量：你本月 / 上限、本月問了、每分鐘最多、用完只停自己的', /US\$1\.20 \/ US\$20/.test(text(one('[data-pai-usage]'))) && /14 次/.test(text(one('[data-pai-usage]'))) && /不算進公司 AI 的預算/.test(text(one('[data-pai-usage-page]'))))
await click(one('[data-pai-page="memories"]'), 200)
check('B 我的記憶：只有私人一種、等你確認的可以記住或不要', /只有「私人」一種/.test(text(one('[data-pai-memories]'))) && all('[data-pai-memrow]').length === 2)
// ---- 第 35 輪第一次修正：來源列、檔案、搬來的標記 ----
await click(one(`[data-pai-conv="${C1}"]`), 200)
const srcRow = one('[data-pai-msg="pm-2"] [data-pai-src]')
check('B 答案上方來源列：「讀私人日誌 12/01—12/05 · 讀個人文件 1 份」（伺服器組的），在答案之前', /讀私人日誌 12\/01—12\/05 · 讀個人文件 1 份/.test(text(one('summary', srcRow))) && !!srcRow?.nextElementSibling?.classList.contains('ja-ans'))
check('B 來源列展開：步驟（搜尋日誌「沒做」 · 3 筆）與讀過的資料', /搜尋日誌「沒做」/.test(text(srcRow)) && /3 筆/.test(text(srcRow)) && /私人日誌 12\/02 第 1 行/.test(text(srcRow)))
check('B 搬來的回答逐則標「搬來的」', /搬來的/.test(text(one('[data-pai-msg="pm-5"]'))) && !/搬來的/.test(text(one('[data-pai-msg="pm-2"] .ja-acts'))))
await click(one('[data-pai-files-btn]'), 200)
check('B 輸入框左下「檔案」→ 列出可以附的檔（GET attachables；寫來源：私人日誌、專案）', hit(/\/personal-ai\/attachables/).length >= 1 && all('[data-pai-pick]').length === 2 && /私人日誌/.test(text(one('[data-pai-picker]'))) && /金流文件不能附/.test(text(one('[data-pai-picker]'))) && !!one('[data-pai-upload] input[type="file"]'))
await click(one('[data-pai-pick="AST-PRIV-1"]'), 120)
check('B 選了 → 輸入框上方出現附件膠囊、浮層關掉', /12-02 讀書筆記\.pdf/.test(text(one('[data-pai-files]'))) && !one('[data-pai-picker]'))
typeIn(one('#paiInput'), '這份筆記講什麼')
await key(one('#paiInput'), 'Enter')
await tick(200)
const withFile = hit(/\/personal-ai\/conversations\/[0-9a-f-]+\/messages$/, 'POST').at(-1)
check('B 送出帶 attachments:[代號]（只送代號，伺服器再查可見性）、送出後膠囊清掉、問題泡泡顯示附件', JSON.stringify(withFile?.body?.attachments) === '["AST-PRIV-1"]' && !one('[data-pai-files]') && /12-02 讀書筆記\.pdf/.test(text(all('.ja-u').at(-1))), withFile?.body)
await tick(3400)
r.workbench.destroy()
// 額度用完
resetPersonal()
pBlocked = '你這個月的個人 AI 額度用完了，下個月 1 號（台灣時間）重新開始。公司 AI 不受影響。'
r = await mount('yz', true)
await goPersonal()
await click(one('#jsSide [data-pai-full]'), 200)
check('B 本月額度用完：輸入框先停用、寫原因（不讓人打完才被拒）', !!one('[data-pai-blocked]') && !one('#paiInput') && /額度用完/.test(text(one('[data-pai-blocked]'))))
r.workbench.destroy()

/* C. A-16 成員 */
aiMsgs = [am('a1', 1, 'user', '週一 Standup 最近幾次有沒有開？'), am('a2', 2, 'assistant', '最近三週有兩次沒有開。')]
r = await mount('lily', true)
r.workbench.navigate('ai', 0)
await tick(300)
check('C 成員左樹：沒有模型與連線、工具庫；設定只有我的用量', !tree(/模型與連線/) && !tree(/工具庫/) && !!tree(/我的用量/) && !tree(/用量與預算/))
check('C 左樹：同事分享的那一串寫「同事分享的 ·」（hover 寫誰分享）', !!all('.aw-tr').find((b) => /^同事分享的 · 週一 Standup/.test(text(b)) && /分享的「/.test(b.getAttribute('title') || '')))
await click(tree(/我的用量/), 200)
const ms = all('[data-as-metrics] .as-ml').map(text)
check('C 我的用量：全公司本月、你本月、同事那一份（照 after 的順序）', ms.join('|') === '全公司本月|你本月|同事那一份', ms)
check('C 我的用量：你本月寫「US$12.40 · 29 則」、席位表只有「你」一列（主要預設 日誌助理 60%、專案助理 40%）', /US\$12\.40 · 29 則/.test(text(one('[data-as-metrics]'))) && all('[data-as-seats] tbody tr').length === 1 && /日誌助理 60%/.test(text(one('[data-as-mine]'))) && /專案助理 40%/.test(text(one('[data-as-mine]'))))
check('C 我的用量：一行說明（負責人的用量、保留額度與上個月只有負責人看得到），沒有負責人的金額', /負責人的用量、保留額度與上個月只有負責人看得到/.test(text(one('[data-as-member-note]'))) && !/25\.80|US\$45/.test(text(one('[data-as-usage]'))))
await click(all('.aw-tr').find((b) => /週一 Standup/.test(text(b))), 250)
await click(all('.aw-stabs button').find((b) => text(b) === '技能'), 150)
check('C 技能分頁：成員沒有「工具庫」入口', !one('[data-am-lib]'))
await click(all('.aw-stabs button').find((b) => text(b) === '長期記憶'), 150)
check('C 記憶分頁的說明：你只看得到自己的記憶與公司記憶；別人的私人記憶不顯示', /你只看得到自己的記憶與公司記憶；別人的私人記憶不顯示/.test(text(one('[data-am-lock]'))))
r.workbench.destroy()

/* D. A-17 公司 AI 狀態 */
aiMsgs = [am('a1', 1, 'user', '週一 Standup 最近幾次有沒有開？', { pins: [{ ty: 'project', rid: 'PRJ-2026-004' }] }), am('a2', 2, 'assistant', '最近三週有兩次沒有開：', { status: 'stopped', continueKind: 'stopped', error: null })]
r = await mount('yz', true)
r.workbench.navigate('ai', 0)
await tick(300)
await click(all('.aw-tr').find((b) => /週一 Standup/.test(text(b))), 250)
check('D 已停止：灰色列「已停止 · 你按了停止，答案只到這裡」＋繼續', /已停止 · 你按了停止，答案只到這裡/.test(text(one('[data-ai-st="stopped"]'))) && !!one('[data-ai-continue]'))
await click(one('[data-ai-continue]'), 300)
check('D 繼續 → POST /sessions/:id/continue（伺服器接著做完），答案接在後面', hit(/\/continue$/, 'POST').length === 1 && /兩次沒開：11\/24、12\/01/.test(text(one('#jaThread'))))
r.workbench.destroy()
aiMsgs = [am('a1', 1, 'user', '把這幾週的 standup 整理一下'), am('a2', 2, 'assistant', '', { status: 'error', continueKind: 'steps', error: '查了太多次還沒有結論，請把問題問得具體一點。' })]
r = await mount('yz', true)
r.workbench.navigate('ai', 0)
await tick(300)
await click(all('.aw-tr').find((b) => /週一 Standup/.test(text(b))), 250)
check('D 工具步數用完：「先停在這裡 · 工具用了 8 步還沒答完」＋繼續（hover 詳細原因）', /先停在這裡 · 工具用了 8 步還沒答完/.test(text(one('[data-ai-st="steps"]'))) && !!one('[data-ai-st="steps"] [data-ai-continue]') && /查了太多次/.test(one('[data-ai-st="steps"]')?.getAttribute('title') || ''))
r.workbench.destroy()
aiMsgs = [am('a1', 1, 'user', '重問這一題', { pins: [{ ty: 'project', rid: 'PRJ-2026-004' }] }), am('a2', 2, 'assistant', '', { status: 'error', continueKind: null, error: '模型服務暫時有問題，請稍後再試。' })]
r = await mount('yz', true)
r.workbench.navigate('ai', 0)
await tick(300)
await click(all('.aw-tr').find((b) => /週一 Standup/.test(text(b))), 250)
check('D 沒有完成：紅色列寫原因＋再問一次（不能續寫的退回再問一次）', /沒有完成：模型服務暫時有問題/.test(text(one('[data-ai-st="error"]'))) && !one('[data-ai-continue]') && !!one('[data-ai-retry]'))
await click(one('[data-ai-retry]'), 300)
const re = hit(/\/ai\/sessions\/[0-9a-f-]+\/messages$/, 'POST').at(-1)
check('D 再問一次 → 同一個問題連同釘選重送', re?.body?.text === '重問這一題' && JSON.stringify(re?.body?.pins).includes('PRJ-2026-004'), re?.body)
r.workbench.destroy()
// 同事的那一則：不能替他繼續
aiMsgs = [am('a1', 1, 'user', 'BA 訪談', { authorKey: 'lily' }), am('a2', 2, 'assistant', '', { status: 'stopped', continueKind: 'stopped', authorKey: 'lily' })]
r = await mount('yz', true)
r.workbench.navigate('ai', 0)
await tick(300)
await click(all('.aw-tr').find((b) => /AI BA 訪談題綱/.test(text(b))), 250)
check('D 同事問的那一則停下來：看得到狀態，沒有繼續（提問者可以按繼續）', !!one('[data-ai-st="stopped"]') && !one('[data-ai-continue]') && !one('[data-ai-retry]') && /提問者可以按繼續/.test(text(one('[data-ai-st="stopped"]'))))
r.workbench.destroy()
// 額度用完：輸入框先停用
aiBlocked = '這個月的 AI 額度用完了，下個月 1 號（台灣時間）重新開始。'
aiMsgs = []
r = await mount('yz', true)
r.workbench.navigate('ai', 0)
await tick(350)
await click(all('.aw-tr').find((b) => /週一 Standup/.test(text(b))), 250)
check('D 額度用完：輸入框停用「本月額度用完，1/1 恢復」＋負責人有「設定 › 用量與預算」入口', /本月額度用完，1\/1 恢復/.test(text(one('[data-ai-blocked]'))) && !one('#jaInput') && !!one('[data-ai-raise]'))
r.workbench.destroy()
me = 'lily'
r = await mount('lily', true)
r.workbench.navigate('ai', 0)
await tick(350)
await click(all('.aw-tr').find((b) => /AI BA 訪談題綱/.test(text(b))), 250)
check('D 成員額度用完：寫「負責人可到 設定 › 用量與預算 調高上限」（沒有入口）', /負責人可到 設定 › 用量與預算 調高上限/.test(text(one('[data-ai-blocked]'))) && !one('[data-ai-raise]'))
r.workbench.destroy()
aiBlocked = null

/* E. A-14 模組右側 AI 分段 */
r = await mount('yz', true)
const host = r.root.ownerDocument.createElement('div')
;(one('#inner') || r.root).appendChild(host)
const api = (r.root as unknown as { __aiInspector?: { mount(el: Element, o: Row): unknown } }).__aiInspector
api?.mount(host, { type: 'issue', id: 'X', label: '追蹤報價 v2 簽回' })
await tick(400)
check('E 分段：工具組預設、接續你的對話、釘上', /專案助理/.test(text(one('[data-aii-preset]', host))) && /接續你的對話/.test(text(one('[data-aii-ctx]', host))) && !!one('[data-aii-pin="on"]', host))
check('E 底部摘要：記憶 2、技能：專案助理、習慣：精簡', /記憶 2/.test(text(one('[data-aii-side="memory"]', host))) && /技能：專案助理/.test(text(one('[data-aii-side="skills"]', host))) && /習慣：精簡/.test(text(one('[data-aii-side="habits"]', host))), text(one('[data-aii-foot]', host)))
check('E 停下來的那一則（自己的）：已停止＋繼續', !!one('[data-ai-st="stopped"]', host) && !!one('[data-aii-act="continue"]', host))
await click(one('[data-aii-act="continue"]', host), 300)
check('E 繼續 → POST /sessions/:id/continue，答案接上', hit(/\/continue$/, 'POST').length >= 2 && /兩次沒開/.test(text(host)))
await click(one('[data-aii-side="habits"]', host), 300)
check('E 點「習慣」→ 到 AI 模組，右側停在對話習慣', one('.aw-stabs [aria-selected="true"]') !== null && text(one('.aw-stabs [aria-selected="true"]')) === '對話習慣')
r.workbench.destroy()
aiBlocked = '這個月的 AI 額度用完了，下個月 1 號（台灣時間）重新開始。'
r = await mount('yz', true)
const host2 = r.root.ownerDocument.createElement('div')
;(one('#inner') || r.root).appendChild(host2)
;(r.root as unknown as { __aiInspector?: { mount(el: Element, o: Row): unknown } }).__aiInspector?.mount(host2, { type: 'issue', id: 'X', label: '追蹤報價 v2 簽回' })
await tick(400)
check('E 額度用完：輸入框停用（寫原因），問題留在停用的輸入框裡', !!one('[data-aii-blocked]', host2) && (one('[data-aii-in]', host2) as HTMLTextAreaElement | null)?.disabled === true && /額度用完/.test(text(one('[data-aii-cap]', host2))))
r.workbench.destroy()
aiBlocked = null

/* F. A-18 手機 */
aiMsgs = [am('a1', 1, 'user', '最近柏翰的報價怎麼付款？'), am('a2', 2, 'assistant', '分兩期：簽約 50%、驗收 50%。')]
r = await mount('yz', true, 375)
r.workbench.navigate('ai', 0)
await tick(350)
const pt = one('.as-ptree')
check('F 清單抽屜：頂端 AI＋聊天／工作、釘選、同事分享的、待確認 4、所有對話、設定、新對話', !!pt && /^AI/.test(text(one('.as-ptop', pt))) && /聊天/.test(text(one('.as-ptop', pt))) && /工作/.test(text(one('.as-ptop', pt))) && /釘選/.test(text(pt)) && /同事分享的/.test(text(pt)) && /待確認 4/.test(text(one('[data-as-ppend]', pt))) && /所有對話/.test(text(pt)) && /設定/.test(text(pt)) && !!one('[data-as-pnew]', pt), text(pt))
await click(all('.as-ptree .aw-tr').find((b) => /週一 Standup/.test(text(b))), 250)
check('F 標題列：返回（清單）、標題、大腦（記憶、技能與習慣）、更多', !!one('.aw-head [aria-label="對話清單"]') && !!one('.aw-head .as-brain') && /記憶、技能與習慣/.test(text(one('.aw-head .as-brain'))) && !!one('[data-as-pmore-b]'))
await click(one('[data-as-pmore-b]'), 120)
check('F 更多：模型名稱、分享（手機上的分享收在這裡）', /Sonnet 5.5/.test(text(one('[data-as-pmore]'))) && /分享/.test(text(one('[data-as-pmore]'))))
await click(one('.aw-head .as-brain'), 120)
check('F 大腦 → 底部抽屜：記憶／技能／習慣三分頁', /sheet/.test(one('.ja.aw')?.className || '') && all('.aw-stabs [role="tab"]').map(text).join('|') === '長期記憶|技能|對話習慣')
check('F 開大腦時「更多」浮層關掉', !one('[data-as-pmore]'))
await click(one('.aw-head [aria-label="對話清單"]'), 120)
const ptKids = all('.as-ptree > *')
check('F 手機清單抽屜：「新對話」在頂端（第二列，首屏看得到）', ptKids[1]?.hasAttribute('data-as-pnew') === true)
r.workbench.destroy()
resetPersonal()
r = await mount('yz', true, 375)
await goPersonal()
await click(one('#jsSide [data-pai-full]'), 200)
check('F 個人 AI 手機：返回、標題、大腦；右側三分頁收在底部抽屜', !!one('.pai-head [aria-label="對話清單"]') && !!one('.pai-head .pai-brain'))
await click(one('.pai-head .pai-brain'), 100)
check('F 個人 AI 大腦 → 底部抽屜', /sheet/.test(one('.ja.pai')?.className || ''))
r.workbench.destroy()

/* G. CSS 與契約 */
const css = fs.readFileSync('src/components/yuanzhan/v5/personal-ai.css', 'utf8') + fs.readFileSync('src/components/yuanzhan/v5/ai-settings.css', 'utf8') + fs.readFileSync('src/components/yuanzhan/v5/ai-inspector.css', 'utf8')
check('G CSS：個人 AI 三欄（1440）→ 1100 以下兩欄 → 760 以下一欄；手機標題列藏起標籤、模型、分享', /\.ja\.pai\{grid-template-columns:232px minmax\(0,1fr\) 300px\}/.test(css) && /@media \(max-width:1100px\)\{\.ja\.pai\{grid-template-columns:220px minmax\(0,1fr\)\}\}/.test(css) && /@media \(max-width:760px\)\{[\s\S]*\.ja\.pai,\.ja\.pai\.aw-p2\{grid-template-columns:minmax\(0,1fr\)\}/.test(css) && /\.aw-head \.ssot-tag,\.aw-head \.aw-sent,\.aw-head \.ja-model-slot,\.aw-head \.as-share-btn/.test(css))
check('G CSS：提案卡按鈕在手機至少 40px 高（拇指區）、狀態列共用一種寫法', /\.ja-prop button\{min-height:40px\}/.test(css) && /\.ai-st\{display:flex/.test(css) && /\.ai-st\.bad\{/.test(css) && /\.ai-st\.pause\{/.test(css))
const strip = (s: string) => s.replace(/var\(--[a-z0-9-]+,[^()]*\)/g, '')
check('G §12.1：新 CSS 沒有裸色碼（只在 var() 的退路裡）', !/#[0-9a-fA-F]{3,8}\b/.test(strip(fs.readFileSync('src/components/yuanzhan/v5/personal-ai.css', 'utf8'))) && !/#[0-9a-fA-F]{3,8}\b/.test(strip(css.split('第 35 輪').slice(1).join(''))))
const src = fs.readFileSync('src/components/yuanzhan/v5/personal-ai.source.js', 'utf8')
check('G §12.1：個人 AI 沒有 emoji 圖示、圖示走 svg()', !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(src) && /svg\('brain'/.test(src))
const migDir = fs.readdirSync('prisma/migrations').filter((d) => d.endsWith('_personal_ai_conversations'))
const mig = migDir.length === 1 ? fs.readFileSync(path.join('prisma/migrations', migDir[0], 'migration.sql'), 'utf8') : ''
check('G migration（依名稱尾段找）：只新增 personal_ai_conversations 與 personal_ai_messages，不動既有表', migDir.length === 1 && (mig.match(/CREATE TABLE/g) || []).length === 2 && !/ALTER TABLE "(?!personal_ai_messages")|DROP /.test(mig))
const store = fs.readFileSync('src/lib/services/personal-ai-store.service.ts', 'utf8')
const finds = store.match(/db\.personalAiConversation\.(findFirst|findMany|findUnique|count)\(\{[\s\S]*?\}\)/g) || []
check('G 只有本人：個人 AI 對話的每一個查詢都帶 profileId（沒有負責人例外）', finds.length >= 5 && finds.every((f) => /profileId/.test(f)), finds.filter((f) => !/profileId/.test(f)))
check('G 公司 AI 不讀個人 AI 的記憶（ai-memory.service 排除 personal_ai）', /sourceKind === PERSONAL_AI_SOURCE\) return false/.test(fs.readFileSync('src/lib/services/ai-memory.service.ts', 'utf8')))
const routes = ['conversations/route.ts', 'conversations/[id]/route.ts', 'conversations/[id]/messages/route.ts', 'conversations/[id]/stop/route.ts', 'import/route.ts', 'memories/route.ts', 'settings/route.ts'].map((f) => path.join('src/app/api/company/operating/personal-ai', f))
check('G 路由都在、GET 都過可見性關卡（personal-ai.own）', routes.every((f) => fs.existsSync(f)) && routes.filter((f) => /export const GET/.test(fs.readFileSync(f, 'utf8'))).every((f) => /withViewerGate/.test(fs.readFileSync(f, 'utf8')) && /gateJson\("personal-ai\.own"/.test(fs.readFileSync(f, 'utf8'))) && fs.existsSync('src/app/api/company/operating/ai/sessions/[id]/continue/route.ts'))
check('G ops:check 有這支', /check-ai-later\.mts/.test(fs.readFileSync('package.json', 'utf8')))
const facts = JSON.parse(fs.readFileSync('docs/2_agent-input/generated/agent-loop/agent-registry/personal-ai.agentfacts-lite.json', 'utf8'))
const att = fs.readFileSync('src/app/api/company/operating/personal-ai/attachables/route.ts', 'utf8')
check('G 第一次修正：attachables 過關卡（personal-ai.files）、舊的 POST /personal-ai 已移除、搬移有 413 上限', /gateJson\("personal-ai\.files"/.test(att) && /withViewerGate/.test(att) && !fs.existsSync('src/app/api/company/operating/personal-ai/route.ts') && /status: 413|413, "too_large"/.test(fs.readFileSync('src/app/api/company/operating/personal-ai/import/route.ts', 'utf8')))
{
  const pure = await import('../src/lib/ai/personal-ai/personal-ai')
  check('G 來源摘要（純函式）：日誌日期範圍、個人文件份數（含附件）、私人物件', pure.sourceSummary([{ cite: 'line:2026-12-01:yz:a' }, { cite: 'line:2026-12-05:yz:b' }, { cite: 'asset:AST-1#p2' }, { cite: 'asset:AST-1' }, { cite: 'doc_object:D1' }], 1) === '讀私人日誌 12/01—12/05 · 讀個人文件 2 份 · 讀私人物件 1 個')
  check('G 搬來的回答送模型時標成搬來的歷史；附過的檔只留檔名', JSON.stringify(pure.storedToHistory([{ role: 'user', text: 'q', status: 'done', demo: false, attachments: [{ name: 'a.pdf' }] }, { role: 'assistant', text: 'old', status: 'done', demo: false, imported: true }])).includes('從瀏覽器搬來的舊回答') && JSON.stringify(pure.storedToHistory([{ role: 'user', text: 'q', status: 'done', demo: false, attachments: [{ name: 'a.pdf' }] }])).includes('那時附了：a.pdf'))
}
check('G manifest：個人 AI externalRegisterable=false、讀取只有本人', facts.manifest?.registry?.externalRegisterable === false && /only the owner|只有本人/.test(JSON.stringify(facts)))

console.log(`\nai later-half: ${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
