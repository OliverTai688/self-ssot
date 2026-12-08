/**
 * 新版介面第 18 輪（PLN-077 · A-01～A-05、F-02、S-02-b）：AI 聊天／工作模式、雲端資料夾、文件草稿、待確認。
 *
 *   npx tsx scripts/check-ai-work.mts
 *   npx tsx scripts/check-ai-work.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點（fetch 換成假的伺服器；不呼叫任何模型）：
 *   A. 預覽模式：AI 頁只有說明，不打待確認 API
 *   B. 左樹：聊天／工作 · 連結雲端資料夾／待確認（提案、文件草稿計數）／設定；新對話選模式與工具組預設（金流只給負責人）
 *   C. 聊天（A-01）：引用 hover 浮出原文與「回到那一行」；答案下方動作在提案卡前；提案卡一行摘要、改欄位才展開；不要／建立
 *   D. 工作（A-03）：資料夾列、客戶共用、檔案表（AI 檔名／原始檔名／這次）、換資料夾浮層 → PATCH；生成文件 → 草稿列
 *   E. 文件草稿（A-04）：狀態列、欄位表、差額標紅、就地改值（注音組字中的 Enter 不送；改到一半換草稿仍寫回原本那一份）、送去確認
 *   F. 待確認（A-05）：勾選批次建立（狀態變更不能勾）、J／K、列內展開理由、已處理 7 天
 *   G. F-02：負責人打開 401 檢查器自動請 AI 讀數字（紫色待確認、差異原因）；成員不打
 *   H. S-02-b：發起人請 AI 整理目前結論，帶進結論框（人按確認結論才寫）
 *   I. 寬度：375 時左樹收起、內容不溢出；成員看不到金流助理
 *   J. 契約：migration 只新增；manifest externalRegisterable=false；路由存在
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
type Mounted = { root: HTMLElement; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): Row } }

/* ---------- 假伺服器 ---------- */
const g = globalThis as unknown as Record<string, unknown>
const calls: Array<{ url: string; method: string; body: Row | null }> = []
const S = (id: string, title: string, extra: Row = {}) => ({ id, title, titleAuto: false, pinned: false, archived: false, lastMessageAt: '2026-12-06T01:00:00Z', createdAt: '2026-12-06T00:00:00Z', agent: 'journal', ownerKey: 'yz', isOwner: true, shared: false, model: 'm', modelLabel: 'M', object: null, mode: 'chat', work: null, ...extra })
const sessions = [S('S-CHAT', '柏翰報價的付款條件'), S('S-WORK', '柏翰 · 報價 v3', { mode: 'work', agent: 'project', work: { projectId: 'P-UUID', folderId: 'F-03' } })]
const msg = (id: string, seq: number, role: string, t: string, extra: Row = {}) => ({ id, seq, role, text: t, pins: [], citations: [], steps: [], sentRefs: [], status: 'done', error: null, createdAt: '2026-12-06T01:0' + seq + ':00Z', mock: false, authorKey: 'yz', proposals: [], modelLabel: 'Claude Sonnet 5.5', ...extra })
const chatMsgs = [
  msg('m1', 1, 'user', '最近柏翰的報價怎麼付款？'),
  msg('m2', 2, 'assistant', '分兩期付款 ⟦line:2026-11-19:yz:b1⟧', {
    citations: [{ kind: 'line', cite: 'line:2026-11-19:yz:b1', day: '2026-11-19', author: 'yz', blockId: 'b1', label: '11/19 日誌 · 柏翰報價分兩期：簽約 50%、驗收後 50%。' }],
    sentRefs: [{ cite: 'line:2026-11-19:yz:b1', label: '11/19 日誌', chars: 40 }],
    proposals: [{ id: 'pa', kind: 'task', title: '回覆柏翰：月結 60 天是否接受', detail: '', owner: 'lily', due: '2026-12-08', sources: [], status: 'pending' }],
  }),
]
const workMsgs = [msg('w1', 1, 'user', '依報價 v2 產生 v3'), msg('w2', 2, 'assistant', '已讀報價單 v2', { steps: [{ tool: 'read_drive_file', label: '讀「柏翰_報價單_v2」', hits: 1 }] })]
const field = (key: string, label: string, value: number | null, system: number | null, kind = 'ai', extra: Row = {}) => ({ key, label, value, system, source: { kind, label: kind === 'system' ? '系統試算' : kind === 'chat' ? '你在對話裡改的' : 'AI 依 11/12 日誌', ...extra } })
const draft = (id: string, extra: Row = {}) => ({ id, kind: 'document', sessionId: 'S-WORK', subjectType: 'project', subjectRef: 'P-UUID', template: 'budget', title: '預算單 · 會計 SSOT · 第二期', status: 'draft', version: 2, history: [], sources: [], cloud: null, handoff: null, mock: false, createdAt: '2026-12-06T01:05:00Z', updatedAt: '2026-12-06T01:05:00Z', settledAt: null, settledBy: null,
  fields: [field('projectBudget', '專案預算', 420000, null, 'system'), field('labor', '人力（2 人月）', 180000, null, 'chat'), field('misc', '雜支上限', 20000, null, 'ai', { quote: '雜支這期壓在兩萬以內', confidence: 'medium' }), field('period', '本期預算', 200000, 320000, 'ai')], ...extra })
const drafts: Record<string, Row> = { 'D-1': draft('D-1'), 'D-2': draft('D-2', { title: '報價單 · 柏翰', template: 'quote' }) }
const pend = {
  counts: { proposals: 3, drafts: 1 },
  pending: [
    { key: 'm2|pa', kind: 'task', sessionId: 'S-CHAT', sessionTitle: '柏翰報價的付款條件', messageId: 'm2', proposal: chatMsgs[1].proposals[0], at: '2026-12-06T01:00:00Z' },
    { key: 'm9|pb', kind: 'project_task', sessionId: 'S-CHAT', sessionTitle: '柏翰報價的付款條件', messageId: 'm9', proposal: { id: 'pb', kind: 'project_task', title: '追蹤報價 v2 簽回', detail: '', owner: 'lily', due: '2026-12-10', project: 'PRJ-2026-004', sources: [], status: 'pending' }, at: '2026-12-06T01:00:00Z' },
    { key: 'm8|pc', kind: 'status_change', sessionId: 'S-CHAT', sessionTitle: '本週進度', messageId: 'm8', proposal: { id: 'pc', kind: 'status_change', title: '試營運', detail: '', owner: 'yz', due: '', sources: ['12/04 日誌'], status: 'pending', target: { ent: 'project', id: 'PRJ-NOPE', name: '里程碑「試營運」', from: 'a', to: 'b', fromLabel: '未達成', toLabel: '已達成', reason: '' } }, at: '2026-12-06T00:00:00Z' },
    { key: 'draft|D-1', kind: 'document', sessionId: 'S-WORK', sessionTitle: '柏翰 · 報價 v3', draft: drafts['D-1'], at: '2026-12-05T00:00:00Z' },
  ],
  processed: [{ key: 'm7|pd', kind: 'agenda', sessionId: 'S-CHAT', sessionTitle: 'x', messageId: 'm7', proposal: { id: 'pd', kind: 'agenda', title: '週一 Standup 改週二', status: 'dismissed', by: 'yz', at: '2026-12-03T00:00:00Z' }, at: '2026-12-03T00:00:00Z' }],
  processedDays: 7,
}
const folder = {
  linked: true, access: 'ok', project: { id: 'P-UUID', name: '柏翰 · Google Workspace 導入' }, folder: { id: 'F-03', path: '柏翰 › 03_報價與合約', shared: true },
  folders: [{ id: 'F-ROOT', parentId: null, name: '柏翰', shared: false, archive: false, files: 0 }, { id: 'F-01', parentId: 'F-ROOT', name: '01_需求與訪談', shared: false, archive: false, files: 0 }, { id: 'F-03', parentId: 'F-ROOT', name: '03_報價與合約', shared: true, archive: false, files: 2 }],
  files: [{ id: 'G1', ref: 'DRV-1', name: '柏翰_報價單_v2_20261202', original: '報價v2(最終).docx', kind: '文件', modifiedAt: '2026-12-02T00:00:00Z', folder: '03', owner: '團隊', sensitivity: 'general', read: true }, { id: 'G2', ref: 'DRV-2', name: '柏翰_驗收單簽回_20261128', original: 'IMG_2231.jpg', kind: '圖片', modifiedAt: '2026-11-28T00:00:00Z', folder: '03', owner: '團隊', sensitivity: 'general', read: false }],
}
const vatDraft = { id: 'V-1', kind: 'finance_401', status: 'draft', version: 1, mock: false, fields: [field('sales', '銷售額（未稅）', 1200000, null, 'ai', { page: 1, quote: '銷售額合計 1,200,000', cite: 'asset:AST-401' }), field('purchase', '進項金額（未稅）', 318400, null, 'ai', { page: 2, quote: '進項 318,400', cite: 'asset:AST-401' })] }
const discDraft = { id: 'Q-1', kind: 'request_summary', status: 'draft', version: 1, mock: true, fields: [{ key: 'conclusion', label: '目前結論', value: 'Lily 週五前整理測試資料', system: null, source: { kind: 'ai', label: 'AI 依第 1 則' } }, { key: 'next0', label: 'lily', value: '整理測試資料', system: null, source: { kind: 'ai', label: '2026-12-11' } }] }
const json = (v: unknown, status = 200) => ({ ok: status < 400, status, body: null, json: async () => v })
g.fetch = async (url: unknown, init?: { method?: string; body?: string }) => {
  const method = init?.method || 'GET'
  const body = init?.body && typeof init.body === 'string' ? (JSON.parse(init.body) as Row) : null
  const u = String(url)
  calls.push({ url: u, method, body })
  const A = '/api/company/operating/ai'
  if (u === A + '/sessions' && method === 'GET') return json({ sessions })
  if (u === A + '/sessions' && method === 'POST') return json({ session: S('S-NEW', '新對話', { agent: body?.agent, mode: body?.mode || 'chat' }) }, 201)
  if (u.startsWith(A + '/usage')) return json({ spentUsd: 0, capUsd: 50, mineUsd: 0, mineAnswers: 0, models: [{ id: 'm', label: 'Claude Sonnet 5.5', note: '預設', provider: 'anthropic' }], defaultModel: 'm', provider: 'anthropic', providers: [] })
  if (u === A + '/pending') return json(pend)
  if (u.includes('/folder')) return json(u.includes('projectId=') ? { ...folder, linked: false, files: [] } : folder)
  if (/\/sessions\/S-[A-Z]+\/messages$/.test(u) && method === 'GET') return json({ messages: u.includes('S-WORK') ? workMsgs : chatMsgs, session: null })
  if (/\/sessions\/S-[A-Z]+\/proposals$/.test(u)) return json({ message: { ...chatMsgs[1], proposals: [{ ...(chatMsgs[1].proposals[0] as Row), status: body?.status }] } })
  if (/\/sessions\/S-[A-Z]+$/.test(u) && method === 'PATCH') return json({ session: { ...sessions.find((s) => u.endsWith(s.id)), ...(body?.mode ? { mode: body.mode } : {}), ...(body?.folderId ? { mode: 'work', work: { projectId: 'P-UUID', folderId: body.folderId } } : {}) } })
  if (u.startsWith(A + '/drafts?')) return json({ drafts: u.includes('S-WORK') ? [drafts['D-1']] : u.includes('request_summary') ? [] : [] })
  if (u === A + '/drafts' && method === 'POST') {
    if (body?.action === 'read401') return json({ draft: vatDraft })
    if (body?.action === 'summarize') return json({ draft: discDraft }, 201)
    return json({ draft: draft('D-NEW', { template: body?.template, title: '報價單 · 柏翰', version: 1 }) }, 201)
  }
  const dm = u.match(/\/drafts\/([A-Z0-9-]+)$/)
  if (dm) {
    const d = (drafts[dm[1]] || draft(dm[1])) as Row
    if (method === 'PATCH' && Array.isArray(body?.fields)) return json({ draft: { ...d, version: (d.version as number) + 1, fields: (d.fields as Row[]).map((f) => ((body!.fields as Row[]).some((c) => c.key === f.key) ? { ...f, value: Number(String((body!.fields as Row[]).find((c) => c.key === f.key)!.value).replace(/,/g, '')), source: { kind: 'human', label: '你改的' } } : f)) } })
    if (method === 'POST' && body?.action === 'submit') return json({ draft: { ...d, status: 'submitted', handoff: { at: 'x', by: 'yz', adapter: 'pending-confirmation-layer', artifactRef: null } } })
    if (method === 'POST') return json({ draft: { ...d, status: body?.action === 'apply' ? 'applied' : d.status } })
    return json({ draft: d })
  }
  if (method === 'POST' && body && Array.isArray(body.commands)) return json({ version: 1, applied: (body.commands as unknown[]).map(() => 'ok'), rejected: [] })
  return json({ version: 1 })
}
const aiCalls = (re: RegExp, method?: string) => calls.filter((c) => re.test(c.url) && (!method || c.method === method))

async function mount(me: 'yz' | 'lily', database: boolean, prep?: (d: Row) => void) {
  const r = (await mountAll('showcase', runtimePath, (state) => {
    if (database) state.dataSource = 'database'
    const d = state.data as Row
    d.me = me
    if (prep) prep(d)
    return state
  }, { walk: false })) as unknown as Mounted
  const win = r.root.ownerDocument.defaultView as unknown as { Element: { prototype: Record<string, unknown> } }
  win.Element.prototype.scrollIntoView = function () {}
  return r
}
let r = await mount('yz', false)
const all = (sel: string, scope: ParentNode | null = r.root) => (scope ? Array.from(scope.querySelectorAll(sel)) : []) as HTMLElement[]
const one = (sel: string, scope: ParentNode | null = r.root) => (scope ? scope.querySelector(sel) : null) as HTMLElement | null
const click = async (el: Element | null | undefined, ms = 60) => { ;(el as HTMLElement | null)?.click(); await tick(ms) }
const btn = (re: RegExp, scope: ParentNode | null = r.root) => all('button', scope).find((b) => re.test(text(b)))
const tree = (re: RegExp) => all('.aw-tr').find((b) => re.test(text(b)))
const win = () => r.root.ownerDocument.defaultView as unknown as typeof globalThis & { KeyboardEvent: typeof KeyboardEvent; Event: typeof Event }
const key = async (el: Element | null | undefined, k: string, extra: Record<string, unknown> = {}) => { el?.dispatchEvent(new (win().KeyboardEvent)('keydown', { key: k, bubbles: true, ...extra })); await tick(80) }
const hover = async (el: Element | null | undefined) => { el?.dispatchEvent(new (win().Event)('pointerover', { bubbles: true })); await tick(20) }
const tip = () => one('#awTip.on')

/* A. 預覽模式 */
r.workbench.navigate('ai', 0)
await tick(80)
check('A 預覽模式：AI 頁只有說明，不打待確認與草稿 API', /預覽模式/.test(text(one('#inner') || r.root)) && aiCalls(/\/ai\/(pending|drafts)/).length === 0)
r.workbench.destroy()

/* B. 左樹＋新對話（負責人） */
r = await mount('yz', true)
r.workbench.navigate('ai', 0)
await tick(200)
check('B 左樹：聊天／工作 · 連結雲端資料夾／待確認／設定', ['聊天', '工作 · 連結雲端資料夾', '待確認', '設定'].every((t) => all('.aw-tree .aw-tg').map(text).includes(t)), all('.aw-tg').map(text))
check('B 待確認計數：提案 3、文件草稿 1（伺服器彙總）', text(one('[data-aw-count="proposals"] em')) === '3' && text(one('[data-aw-count="drafts"] em')) === '1' && aiCalls(/\/ai\/pending$/).length > 0)
check('B 工作對話列在「工作」下', all('.aw-tree .aw-tr').some((b) => /柏翰 · 報價 v3/.test(text(b))))
await click(one('.aw-new'), 80)
check('B 新對話（A-02）：模式「聊天｜工作」、工具組預設、模型、起手問題', !!one('.aw-new-pg') && /模式/.test(text(one('.aw-new-pg'))) && all('[data-aw-preset]').length >= 2 && all('.aw-q').length >= 1)
check('B 工具組預設順序：日誌、專案、金流（金流只給負責人）', all('[data-aw-preset]').map((b) => b.getAttribute('data-aw-preset')).join() === 'journal,project,cashflow')
await hover(one('[data-aw-preset="project"]'))
check('B 預設 hover：說明這組工具＋「同一個公司 AI，只是預設不同」', /同一個公司 AI，只是預設不同/.test(text(tip())))
await click(one('[data-aw-preset="project"]'))
await click(all('.aw-new-pg .aw-seg button').find((b) => text(b) === '工作'))
check('B 右側技能分頁：工作模式時雲端資料夾與文件生成打開', all('.aw-skill').filter((x) => /雲端資料夾|文件生成/.test(text(x))).every((x) => !!x.querySelector('.aw-sw.on')))
const inp = one('#jaInput') as HTMLTextAreaElement | null
if (inp) { inp.value = '依報價 v2 產生 v3'; inp.dispatchEvent(new (win().Event)('input', { bubbles: true })) }
await key(one('#jaInput'), 'Enter', { isComposing: true })
check('B 注音組字中的 Enter 不送出', aiCalls(/\/ai\/sessions$/, 'POST').length === 0)
await key(one('#jaInput'), 'Enter')
const created = aiCalls(/\/ai\/sessions$/, 'POST')[0]
check('B 送出：建立對話帶著選的模式與工具組預設', created?.body?.mode === 'work' && created?.body?.agent === 'project', created?.body)

/* C. 聊天（A-01） */
await click(tree(/柏翰報價的付款條件/), 150)
const cite = one('.ja-ans .ja-cite')
await hover(cite)
check('C 引用 hover 浮出原文、作者、已驗證與「回到那一行」', /柏翰報價分兩期/.test(text(tip())) && /回到那一行/.test(text(tip())) && /已驗證的引用/.test(text(tip())))
const a2 = all('.ja-msg.ja-a').pop() || null
const order = a2 ? Array.from(a2.children).map((c) => (c.classList.contains('ja-acts') ? 'acts' : c.classList.contains('ja-prop') ? 'prop' : '')).filter(Boolean).join(',') : ''
check('C 答案下方：模型、複製、存進今天的日誌，然後才是提案卡', order === 'acts,prop' && /Claude Sonnet 5\.5/.test(text(one('.ja-acts'))), order)
const card = one('.ja-prop.aw-prop')
check('C 提案卡一行摘要：待確認 · 任務、負責、到期、寫進今天的日誌、不要／建立任務', !!card && /待確認 · 任務/.test(text(card)) && /負責/.test(text(card)) && /12\/08/.test(text(card)) && /寫進今天的日誌/.test(text(card)) && !!btn(/^不要$/, card) && !!btn(/建立任務/, card) && !card.querySelector('textarea'))
check('C 一行摘要仍帶著 AI 草擬的負責人（建立時不會被換成自己）', (card?.querySelector('input[data-f="owner"]') as HTMLInputElement | null)?.value === 'lily')
await click(btn(/改欄位/, card))
check('C 「改欄位」才展開表單', !!one('.ja-prop:not(.aw-prop) textarea[data-f="detail"]'))
check('C 標題列「送出 N 項、約 N 字」hover 列出看過的資料', /送出 \d+ 項/.test(text(one('.aw-sent'))))
await hover(one('.aw-sent'))
check('C 送出量 hover：薪資與銀行對帳不會送出', /薪資與銀行對帳不會送出/.test(text(tip())))
// assert-change: Owner 2026-12-06「全域外殼照 after」——麵包屑只留外殼那一條（第 33 輪 G-02），斷言內容不變只改找的位置
check('C 右上「聊天｜工作」切換、麵包屑 AI › 聊天 › 對話（只有外殼那一條）', /AI\s*›\s*聊天\s*›\s*柏翰報價的付款條件/.test(text(one('.gs-crumb'))) && !one('.aw-crumb') && all('.aw-top .aw-seg button').map(text).join('|') === '聊天|工作')
check('C 右側：長期記憶｜技能｜對話習慣，進到對話預設長期記憶', all('.aw-stabs button[role="tab"]').map(text).join('|') === '長期記憶|技能|對話習慣' && text(one('.aw-stabs .on')) === '長期記憶')

/* D. 工作（A-03） */
await click(tree(/柏翰 · 報價 v3/), 200)
check('D 資料夾列：路徑＋客戶共用＋換資料夾', /03_報價與合約/.test(text(one('.aw-fbar'))) && /客戶共用/.test(text(one('.aw-fbar'))) && /換資料夾/.test(text(one('.aw-fbar'))))
check('D 檔案表：AI 檔名、原始檔名、類型、修改、這次（已讀／沒有讀）', all('.aw-ftbl th').map(text).join('|') === 'AI 檔名|原始檔名|類型|修改|這次' && /已讀/.test(text(one('[data-aw-file="DRV-1"]'))) && /沒有讀/.test(text(one('[data-aw-file="DRV-2"]'))))
await hover(one('[data-aw-file="DRV-1"] .aw-fn'))
check('D 檔名 hover：原始檔名、擁有者、等級', /報價v2\(最終\)\.docx/.test(text(tip())) && /擁有者/.test(text(tip())))
check('D 文件草稿以綠底一列出現：確認文件 · 草稿 v2 · 還沒存進雲端 · 打開草稿', /草稿 v2/.test(text(one('.aw-drow'))) && /還沒存進雲端/.test(text(one('.aw-drow'))) && !!one('.aw-drow .aw-open'))
check('D 輸入框：生成文件、檔案、釘選', !!one('[data-aw-gen]') && /檔案/.test(text(one('.ja-comp'))))
await click(one('[data-aw-folder-open]'), 150)
check('D 換資料夾浮層：只列看得到的、連結鈕', !!one('.aw-fpop') && /只列你在雲端看得到的/.test(text(one('.aw-fpop'))) && /研究訪談資料夾不列出/.test(text(one('.aw-fpop'))))
await click(all('.aw-fo').find((b) => /01_需求與訪談/.test(text(b))))
await click(btn(/^連結$/, one('.aw-fpop')), 150)
const link = aiCalls(/\/ai\/sessions\/S-WORK$/, 'PATCH').pop()
check('D 連結：PATCH 帶專案與資料夾（伺服器再查參與與範圍）', link?.body?.folderId === 'F-01' && link?.body?.projectId === 'P-UUID', link?.body)
await click(one('[data-aw-gen]'))
await click(all('.aw-tpl button').find((b) => text(b) === '報價單'), 150)
const gen = aiCalls(/\/ai\/drafts$/, 'POST').find((c) => c.body?.action === 'generate')
check('D 生成文件：選範本 → POST drafts generate（範本、這個對話）', gen?.body?.template === 'quote' && gen?.body?.sessionId === 'S-WORK', gen?.body)

/* E. 文件草稿（A-04） */
await click(one('.aw-drow[data-aw-draft="D-1"] .aw-open'), 200)
check('E 狀態列：草稿 v2 › 審閱中 › 定稿上傳 › 欄位讀回 › 已確認', all('.aw-stages li:not(.aw-arr)').map(text).join('|') === '草稿 v2|審閱中|定稿上傳|欄位讀回|已確認' && /草稿 v2/.test(text(one('.aw-stages li.on'))))
check('E 欄位表：欄位、草稿值、系統試算、來源、差', all('.aw-fields th').map(text).join('|') === '欄位|草稿值|系統試算|來源|差')
check('E 差額超過容差標紅（−120,000）', /−120,000/.test(text(one('[data-aw-field="period"] .aw-bad'))))
check('E 來源分三種顏色：系統試算／你在對話裡改的／AI 依…', /系統試算/.test(text(one('[data-aw-field="projectBudget"] .aw-src'))) && one('[data-aw-field="labor"] .aw-src')?.classList.contains('pri') && one('[data-aw-field="misc"] .aw-src')?.classList.contains('info'))
await hover(one('[data-aw-field="misc"] .aw-src'))
check('E 來源 hover：原文、信心、改值、回到原文', /雜支這期壓在兩萬以內/.test(text(tip())) && /信心 中/.test(text(tip())) && /改值/.test(text(tip())))
check('E 唯一主按鈕「送去確認」，次要「存到雲端」；底下說明確認流程與自核', !!one('[data-aw-submit].pri') && /存到雲端/.test(text(one('[data-aw-save-cloud]'))) && /自核/.test(text(one('.aw-dm .aw-lock'))))
await click(one('[data-aw-field="misc"] .aw-val'), 80)
const ed = one('[data-aw-edit="misc"]') as HTMLInputElement | null
if (ed) ed.value = '25000'
await key(ed, 'Enter', { isComposing: true })
check('E 注音組字中的 Enter 不送出改值', !aiCalls(/\/drafts\/D-1$/, 'PATCH').length && !!one('[data-aw-edit="misc"]'))
await key(ed, 'Enter')
const patch = aiCalls(/\/drafts\/D-1$/, 'PATCH').pop()
check('E 就地改值：PATCH fields 寫回這一份', JSON.stringify(patch?.body) === JSON.stringify({ fields: [{ key: 'misc', value: '25000' }] }), patch?.body)
// 改到一半換草稿：仍寫回原本那一份
await click(one('[data-aw-field="labor"] .aw-val'), 80)
const ed2 = one('[data-aw-edit="labor"]') as HTMLInputElement | null
if (ed2) ed2.value = '170000'
const before = calls.length
// 失焦也存（寫回開始改的那一份：AW.editDraft，不是當下畫面上的草稿）
ed2?.dispatchEvent(new (win().Event)('blur'))
await tick(80)
const p2 = calls.slice(before).find((c) => c.method === 'PATCH')
check('E 失焦就存：寫回開始改的那一份（D-1）', !!p2 && p2.url.endsWith('/drafts/D-1'), p2?.url)
await click(one('[data-aw-submit]'), 120)
check('E 送去確認：POST submit，畫面變審閱中、不能再改', aiCalls(/\/drafts\/D-1$/, 'POST').some((c) => c.body?.action === 'submit') && /審閱中/.test(text(one('.aw-stages li.on'))) && !!(one('[data-aw-submit]') as HTMLButtonElement | null)?.disabled)

/* F. 待確認（A-05） */
// assert-change: Owner 2026-12-06「全域外殼照 after」——麵包屑只留外殼那一條（第 33 輪 G-02），斷言內容不變只改找的位置
check('E 文件草稿頁沒有左樹，麵包屑可以回到那個對話', !one('.aw-tree') && all('.gs-crumb .gs-clink').some((b) => /柏翰 · 報價 v3/.test(text(b))) && !one('.aw-crumb'))
await click(all('.gs-crumb .gs-clink').find((b) => /柏翰 · 報價 v3/.test(text(b))), 150)
await click(tree(/^提案/), 200)
check('F 標題：待確認 · 3 個提案、1 份文件草稿；AI 草擬的，等你決定', /3 個提案、1 份文件草稿/.test(text(one('.aw-ph'))) && /AI 草擬的，等你決定/.test(text(one('.aw-ph h2'))))
check('F 篩選：全部／任務／專案工作／狀態變更／文件草稿＋負責／來自對話＋搜尋', ['全部', '任務', '專案工作', '狀態變更', '文件草稿'].every((t) => all('.ssot-filters .ssot-fc').some((b) => text(b).startsWith(t))) && all('.ssot-filters .ssot-fd').map(text).join('|').includes('來自對話'))
const prow = () => all('[data-ssot-tbl="awPending"] tr.ssot-r')
check('F 表格：種類、提案、負責、到期、來自對話、草擬', prow().length === 4 && all('[data-ssot-tbl="awPending"] th').map(text).filter(Boolean).join('|') === '種類|提案|負責|到期|來自對話|草擬')
await click(prow()[2]?.querySelector('.ssot-pick'), 60)
check('F 狀態變更不能勾（要寫理由）', !prow()[2]?.classList.contains("picked") && !!prow()[2] && !prow()[2]!.classList.contains('picked'))
await click(prow()[0]?.querySelector('.ssot-pick'), 60)
await click(prow()[1]?.querySelector('.ssot-pick'), 60)
check('F 主按鈕「建立選取的 2 項」', /建立選取的 2 項/.test(text(one('[data-aw-batch]'))) && !(one('[data-aw-batch]') as HTMLButtonElement).disabled)
await click(prow()[2], 120)
check('F 狀態變更列內展開：理由、不要、套用狀態變更、目前狀態與 AI 依據', /理由/.test(text(one('.aw-x'))) && /套用狀態變更/.test(text(one('.aw-x'))) && /目前狀態：未達成/.test(text(one('.aw-x'))) && /擋下來/.test(text(one('.aw-x'))))
const tblEl = one('[data-ssot-tbl="awPending"]')
await key(tblEl, 'j')
check('F J／K 移動選取', all('[data-ssot-tbl="awPending"] tr.ssot-r.on').length === 1)
// B2：單擊一列（例如「負責」欄）只選取，不建立；Enter 或列尾「建立」才建立
const beforeClick = aiCalls(/\/proposals$/, 'POST').length
await click(prow()[0]?.querySelector('[data-col="owner"]'), 150)
check('F 單擊一列（負責欄）只選取、不建立', aiCalls(/\/proposals$/, 'POST').length === beforeClick && !!prow()[0]?.classList.contains('on'))
check('F 可直接建立的列尾有「建立」，狀態變更與文件草稿沒有', !!prow()[0]?.querySelector('[data-aw-make]') && !prow()[2]?.querySelector('[data-aw-make]') && !prow()[3]?.querySelector('[data-aw-make]'))
await key(one('[data-ssot-tbl="awPending"]'), 'Enter')
await tick(200)
const entered = aiCalls(/\/proposals$/, 'POST').slice(beforeClick)
check('F Enter 建立選取的那一列（記回對話 accepted）', entered.length === 1 && entered[0].body?.status === 'accepted' && entered[0].body?.proposalId === 'pa', entered.map((c) => c.body))
// 建好的那一列不再算選取（伺服器假資料仍回 pending）：再勾一次，批次是兩筆
if (!prow()[0]?.classList.contains('picked')) await click(prow()[0]?.querySelector('.ssot-pick'), 60)
const G = globalThis as Record<string, unknown>
const asked: string[] = []
// assert-change: 第 26c 輪 批次建立的確認從瀏覽器原生 confirm() 改成貼著按鈕的 ifConfirm；斷言照舊要求「先確認、取消不建、確認才建」，另加「不呼叫原生 confirm」（更嚴）
G.confirm = (m: string) => { asked.push(m); return true }
const proposalsBefore0 = aiCalls(/\/proposals$/, 'POST').length
await click(one('[data-aw-batch]'), 200)
const batchAsk = one('.gs-pop.if-confirm')
check('F 批次建立先確認：貼著按鈕的確認寫「建立選取的 2 項」，還沒建', !!batchAsk && /建立選取的 2 項/.test(text(batchAsk)) && aiCalls(/\/proposals$/, 'POST').length === proposalsBefore0, text(batchAsk))
await click(batchAsk?.querySelector('[data-if-cancel]'), 120)
// assert-change: 第 26c 輪 取消改在貼著按鈕的確認上按（不再攔原生 confirm 的回傳值）；條件照舊是「取消後一筆都沒建」，另要求確認浮層已關
check('F 批次建立先確認：按取消就不建', !one('.gs-pop.if-confirm') && aiCalls(/\/proposals$/, 'POST').length === proposalsBefore0)
const proposalsBefore = aiCalls(/\/proposals$/, 'POST').length
r.workbench.navigate('ai', 0)
await tick(60)
await click(one('[data-aw-batch]'), 200)
await click(one('.gs-pop.if-confirm [data-if-ok]'), 300)
check('F 批次建立不用瀏覽器原生 confirm()（置中）', asked.length === 0, asked)
const batch = aiCalls(/\/proposals$/, 'POST').slice(proposalsBefore)
check('F 批次建立：兩筆都建、記回對話（accepted＋建出的物件）', batch.length === 2 && batch.every((c) => c.body?.status === 'accepted' && typeof c.body?.rid === 'string' && (c.body.rid as string).length > 0), batch.map((c) => c.body))
const snap = r.workbench.snapshot() as { issues?: Row[]; docObjects?: Row[] }
check('F 批次建立走既有的寫入：專案工作建在專案、任務寫進今天的日誌', (snap.issues || []).some((x) => x.t === '追蹤報價 v2 簽回') && JSON.stringify(snap).includes('回覆柏翰：月結 60 天是否接受'), [(snap.issues || []).filter((x) => /追蹤/.test(String(x.t))).length, Object.keys(snap).slice(0, 40)])
check('F 已處理（最近 7 天）：結果、誰、何時', /已處理（最近 7 天）/.test(text(one('.aw-done-h'))) && /略過議題「週一 Standup 改週二」/.test(text(one('.aw-done'))))
check('F 右上「表格｜依對話」', all('.aw-top .aw-seg button').map(text).join('|') === '表格|依對話')
check('F 沒有錯誤', r.errors.length === 0, r.errors.slice(0, 3))
r.workbench.destroy()

/* G. F-02：401 AI 讀數字（負責人） */
const vatRun = (d: Row) => { (d.finRuns as Row[] | undefined)?.push({ id: 'FR-vat|2026-08', rule: 'FR-vat', period: '2026-08', st: 'uploaded', on: '2026-09-12', by: 'yz', file: { name: '401.pdf', objectKey: 'operating/cashflow/401.pdf' } }) || (d.finRuns = [{ id: 'FR-vat|2026-08', rule: 'FR-vat', period: '2026-08', st: 'uploaded', on: '2026-09-12', by: 'yz', file: { name: '401.pdf', objectKey: 'operating/cashflow/401.pdf' } }]) }
r = await mount('yz', true, vatRun)
r.workbench.navigate('money', 0)
await tick(120)
await click(one('.fr-more'))
await click(all('[data-ssot-tbl="frMaster"] tr.ssot-r').find((x) => /上傳 401 表（7–8 月）/.test(text(x))), 300)
await tick(200)
const read = aiCalls(/\/ai\/drafts$/, 'POST').filter((c) => c.body?.action === 'read401')
check('G 負責人打開 401 檢查器：自動請 AI 讀數字（帶這一期，不帶檔案代號）', read.length >= 1 && read[0].body?.runRef === 'FR-vat|2026-08' && !('fileRef' in (read[0].body || {})), read.map((c) => c.body))
check('G 只讀一次（同一期不重複花錢）', read.length === 1, read.length)
const ins = one('[data-fr-insp]')
check('G 標題「AI 讀到的數字」＋「AI 讀取 · 待確認」', /AI 讀到的數字/.test(text(ins)) && /AI 讀取 · 待確認/.test(text(one('[data-aw-vat-tag]'))))
const sales = one('input[data-fr-vatk="sales"]', ins) as HTMLInputElement | null
check('G 值帶進欄位、紫色待確認、title 有頁碼＋原文引句（#49 不畫框）', sales?.value === '1200000' && sales.classList.contains('aw-ai-val') && sales.getAttribute('data-aw-ai') === 'pending' && /p\.1/.test(sales.title) && /銷售額合計/.test(sales.title))
check('G 差異列附可能原因', all('.aw-vat-why li', ins).length >= 1 && /差/.test(text(one('.aw-vat-why'))))
check('G 數字還沒寫進帳（人按確認才寫）', !((r.workbench.snapshot() as { periods?: Row[] }).periods || []).some((p) => p.id === '2026-08' && (p.vat as Row | undefined)?.sales === 1200000))
r.workbench.destroy()
r = await mount('lily', true, vatRun)
r.workbench.navigate('money', 0)
await tick(150)
const before2 = aiCalls(/read401/).length + calls.filter((c) => c.body?.action === 'read401').length
check('G 成員：不打 401 讀數', calls.filter((c) => c.body?.action === 'read401').length === read.length, before2)
r.workbench.navigate('ai', 0)
await tick(150)
await click(one('.aw-new'), 80)
check('I 成員新對話看不到金流助理（DP10）', !one('[data-aw-preset="cashflow"]') && all('[data-aw-preset]').length >= 1)
await click(all('.aw-stabs button').find((b) => text(b) === '技能'))
check('I 成員的技能分頁不列金流', !all('.aw-skill').some((x) => /^金流/.test(text(x))))
await click(tree(/柏翰 · 報價 v3/), 200)
await click(one('[data-aw-gen]'))
check('I 成員的生成文件範本沒有獎金單（只給負責人）', all('.aw-tpl button').length >= 2 && !all('.aw-tpl button').some((b) => /獎金單/.test(text(b))), all('.aw-tpl button').map(text))
r.workbench.destroy()

/* H. S-02-b：討論結論草稿 */
r = await mount('yz', true, (d) => {
  ;((d.requests as Row[] | undefined) || (d.requests = [])) && (d.requests as Row[]).push({ id: 'REQ-AWD', from: 'yz', to: '*', day: '2026-12-05', blockId: '', text: 'tenant 測試資料誰來備？', kind: 'discuss', options: [], sentAt: Date.now() - 3600e3, seenAt: 0, replies: [{ w: 'lily', x: '週五前我先放到專案檔案', at: Date.now() - 1800e3 }], nudges: [], pinged: {} })
})
r.workbench.navigate('signal', 0)
await tick(120)
const discRow = all('tr.ssot-r').find((x) => /tenant 測試資料誰來備/.test(text(x)))
await click(discRow, 200)
const ask = one('[data-aw-disc="ask"]')
check('H 發起人看到「AI 整理目前結論」（只產草稿）', !!ask && /AI 整理目前結論/.test(text(ask)))
await click(ask, 250)
check('H 請 AI 整理：POST drafts summarize（帶這個討論）', calls.some((c) => c.body?.action === 'summarize' && c.body?.requestRef === 'REQ-AWD'))
const ta = one('[data-sr-concl="REQ-AWD"]') as HTMLTextAreaElement | null
check('H 草稿帶進結論框與下一步、標「AI 摘要 · 未確認」', ta?.value === 'Lily 週五前整理測試資料' && /AI 摘要 · 未確認/.test(text(one('[data-aw-disc="draft"]'))) && (one('[data-sr-next="REQ-AWD"]') as HTMLInputElement | null)?.value === '整理測試資料')
const req = () => ((r.workbench.snapshot() as { requests?: Row[] }).requests || []).find((x) => x.id === 'REQ-AWD')
check('H 還沒寫進決策紀錄（人按確認結論並結案才寫）', !req()?.conclusion)
await click(btn(/確認結論並結案/), 150)
check('H 人按確認：結論寫入、AI 草稿標成已採用', (req()?.conclusion as Row | undefined)?.text === 'Lily 週五前整理測試資料' && calls.some((c) => /\/drafts\/Q-1$/.test(c.url) && c.body?.action === 'apply'))
r.workbench.destroy()

/* I. 375 寬 */
r = await mount('yz', true)
;(r.root.ownerDocument.defaultView as unknown as { innerWidth: number }).innerWidth = 375
r.workbench.navigate('ai', 0)
await tick(150)
check('I 375：左樹預設收起、有開清單的按鈕', !!one('.ja.aw') && !one('.ja.aw.drawer') && !!one('.aw-head .ja-mob'))
r.workbench.destroy()

/* J. 契約 */
const mig = fs.readFileSync('prisma/migrations/20261206213000_ai_work_mode_drafts/migration.sql', 'utf8')
check('J migration 只新增（ADD COLUMN 可空、CREATE TABLE；沒有 DROP／改型別／NOT NULL 加在舊表）', !/DROP|ALTER COLUMN|RENAME/i.test(mig) && /CREATE TABLE "operating_ai_drafts"/.test(mig) && (mig.match(/ADD COLUMN "[a-z_]+" (TEXT|UUID);/g) || []).length === 3)
const manifest = JSON.parse(fs.readFileSync('docs/2_agent-input/generated/agent-loop/agent-registry/ai-work-desk.agentfacts-lite.json', 'utf8')).manifest
check('J NANDA：AgentFacts-lite 有 capabilities／auth／trust／observability，externalRegisterable=false', manifest.capabilities.length >= 5 && manifest.auth.methods.length > 0 && !!manifest.trust.boundaryPolicy && manifest.observability.telemetryClaims.length > 0 && manifest.registry.externalRegisterable === false)
check('J 路由都在', ['sessions/[id]/folder', 'drafts', 'drafts/[id]', 'pending'].every((p) => fs.existsSync(`src/app/api/company/operating/ai/${p}/route.ts`)))
check('J 確認層只透過介接點（第 15 輪換實作）', /CONFIRMATION_ADAPTER\.accept/.test(fs.readFileSync('src/lib/services/operating-ai-drafts.service.ts', 'utf8')))

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
