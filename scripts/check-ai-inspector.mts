/**
 * 新版介面第 30 輪（PLN-077 · A-14／A-16 · AI-07 · Owner #47）：檢查器「AI」分頁（共用元件）與在物件上問 AI 的契約。
 *
 *   npx tsx scripts/check-ai-inspector.mts
 *   npx tsx scripts/check-ai-inspector.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點（fetch 換成假的伺服器；不呼叫任何模型）：
 *   A. 預覽模式：AI 分頁只有說明、不打伺服器
 *   B. 專案任務檢查器多一個「AI」分頁：工具組預設、接續你的對話、釘上膠囊、答案與引用、技能列
 *   C. 送出：物件型別＋代號＋問題＋接續的 sessionId；注音組字中的 Enter 不送；串流答案接上；整頁重畫後還在
 *   D. 跨物件綁定：換一筆任務草稿各自保留，送出寫的是那一筆的物件
 *   E. 伺服器拒絕：object_not_visible 不顯示輸入框；monthly_cap 問題放回輸入框、技能列標出額度用完
 *   F. 成員：金流物件不出輸入框、不打伺服器；用根元素上的掛載函式掛在任意容器
 *   G. 「在 AI 開啟完整對話」打開同一串
 *   H. 契約：路由、錯誤代碼、金流型別兩邊一致；manifest externalRegisterable 維持 false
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

type Mounted = { root: HTMLElement; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void } }

const A = 'PRJ-2026-004'
const T1 = '成效報告初稿'
const T2 = '教育訓練簡報'

/* ---------- 假伺服器 ---------- */
const g = globalThis as unknown as Record<string, unknown>
const calls: Array<{ url: string; method: string; body: Record<string, unknown> | null }> = []
const sid = (id: string) => 'S-' + id
let refuse: Record<string, { status: number; code: string; error: string }> = {}
let postRefuse: { status: number; code: string; error: string } | null = null
const sessionView = (id: string, title: string) => ({ id: sid(id), title, titleAuto: false, pinned: false, archived: false, lastMessageAt: null, createdAt: '2026-12-06T00:00:00Z', agent: 'project', ownerKey: 'yz', isOwner: true, shared: false, model: 'm', modelLabel: 'M', object: { type: 'issue', ref: id } })
const sse = (events: Array<[string, unknown]>) => {
  const enc = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const [e, d] of events) c.enqueue(enc.encode(`event: ${e}\ndata: ${JSON.stringify(d)}\n\n`))
      c.close()
    },
  })
  return { ok: true, status: 200, body, json: async () => ({}) }
}
g.fetch = async (url: unknown, init?: { method?: string; body?: string }) => {
  const method = init?.method || 'GET'
  const body = init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : null
  const u = String(url)
  calls.push({ url: u, method, body })
  const json = (v: unknown, status = 200) => ({ ok: status < 400, status, body: null, json: async () => v })
  if (u.startsWith('/api/company/operating/ai/objects')) {
    if (method === 'GET') {
      const q = new URL('http://x' + u).searchParams
      const id = q.get('id') || ''
      if (refuse[id]) return json({ error: refuse[id].error, code: refuse[id].code }, refuse[id].status)
      const has = id !== 'NEW'
      return json({
        object: { type: q.get('type'), id, label: 'L-' + id, module: '專案', financial: false, pinnable: true, preset: 'project', presetLabel: '專案助理' },
        resume: has ? sessionView(id, '柏翰報價的付款條件') : null,
        sessions: has ? [sessionView(id, '柏翰報價的付款條件'), { ...sessionView(id + 'x', '同事的那串'), id: 'S-shared', isOwner: false, shared: true, ownerKey: 'lily', object: null }] : [],
        messages: has
          ? [
              { id: 'm1', seq: 1, role: 'user', text: '下週有什麼風險？', pins: [], citations: [], steps: [], sentRefs: [], status: 'done', error: null, createdAt: '', mock: false, authorKey: 'yz', proposals: [], modelLabel: null },
              { id: 'm2', seq: 2, role: 'assistant', text: '1 個風險：報價 v2 還沒簽回 ⟦project:' + A + '⟧', pins: [], citations: [{ kind: 'object', ty: 'project', rid: A, label: '柏翰', cite: 'project:' + A }], steps: [{ tool: 'project.risks', label: 'project.risks', hits: 1 }], sentRefs: [], status: 'done', error: null, createdAt: '', mock: true, authorKey: 'yz', proposals: [], modelLabel: null },
            ]
          : [],
        blocked: null,
      })
    }
    if (method === 'POST') {
      if (postRefuse) return json({ error: postRefuse.error, code: postRefuse.code }, postRefuse.status)
      const id = String(body?.objectId || '')
      const s = sessionView(id, '新的一串')
      return sse([
        ['meta', { user: { id: 'u' + calls.length, seq: 9, role: 'user', text: body?.question, pins: [], citations: [], steps: [], sentRefs: [], status: 'done', error: null, createdAt: '', mock: false, authorKey: 'yz', proposals: [], modelLabel: null }, assistantId: 'a1', session: s, object: { type: 'issue', id } }],
        ['delta', { text: '答案' }],
        ['done', { message: { id: 'a' + calls.length, seq: 10, role: 'assistant', text: '第二個答案 ⟦project:' + A + '⟧', pins: [], citations: [{ kind: 'object', ty: 'project', rid: A, label: '柏翰', cite: 'project:' + A }], steps: [], sentRefs: [], status: 'done', error: null, createdAt: '', mock: true, authorKey: 'yz', proposals: [], modelLabel: null } }],
      ])
    }
    return json({ session: sessionView(String(body?.objectId || ''), 'x') })
  }
  if (u.includes('/api/company/operating/ai/sessions')) return json({ sessions: [], messages: [], session: null })
  if (method === 'POST' && body && Array.isArray(body.commands)) return json({ version: 1, applied: (body.commands as unknown[]).map(() => 'ok'), rejected: [] })
  return json({ version: 1 })
}
const aiCalls = () => calls.filter((c) => c.url.startsWith('/api/company/operating/ai/objects'))

async function mount(me: 'yz' | 'lily', database: boolean) {
  const r = (await mountAll(
    'showcase',
    runtimePath,
    (state) => {
      if (database) state.dataSource = 'database'
      ;(state.data as Record<string, unknown>).me = me
      return state
    },
    { walk: false },
  )) as unknown as Mounted
  const win = r.root.ownerDocument.defaultView as unknown as { Element: { prototype: Record<string, unknown> } }
  win.Element.prototype.scrollIntoView = function () {}
  return r
}

let r = await mount('yz', false)
const all = (sel: string) => Array.from(r.root.querySelectorAll(sel)) as HTMLElement[]
const one = (sel: string) => r.root.querySelector(sel) as HTMLElement | null
const click = async (el: Element | null | undefined, ms = 40) => {
  ;(el as HTMLElement | null)?.click()
  await tick(ms)
}
const openTask = async (title: string) => {
  r.workbench.navigate('project', 0)
  await tick(40)
  await click(one(`.pm-tree [data-pm-tree-proj="${A}"]`), 60)
  await click(one('.pm-tree [data-pm-tree-tab="tasks"]'), 50)
  await click(all('.ssot-filters .ssot-fc').find((b) => /^全部/.test(text(b))))
  await click(all('[data-ssot-tbl="pmTk"] tr.ssot-r').find((x) => text(x).includes(title)), 40)
  await click(all('.pm-side-seg button').find((b) => text(b) === '檢查器'), 40)
}
const aiTab = async () => click(one('.aii-seg [data-aii-side="ai"]'), 60)
const issueId = () => one('[data-pmd-issue]')?.getAttribute('data-pmd-issue') || ''
const input = () => one('[data-aii-in]') as HTMLTextAreaElement | null
const type = async (v: string) => {
  const el = input()
  if (!el) return
  el.value = v
  el.dispatchEvent(new (el.ownerDocument.defaultView as unknown as typeof Event & { Event: typeof Event }).Event('input', { bubbles: true }))
  await tick(10)
}
const enter = async (composing = false) => {
  const el = input()
  const W = el?.ownerDocument.defaultView as unknown as { KeyboardEvent: typeof KeyboardEvent }
  el?.dispatchEvent(new W.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing: composing }))
  await tick(80)
}

/* A. 預覽模式 */
await openTask(T1)
check('A 工作項檢查器頂端多「檢查器｜AI」兩段（A-14），原本四個分頁不動', all('.aii-seg [data-aii-side]').map(text).join('|') === '檢查器|AI' && all('.pmd-itabs [data-pmd-itab]').map((b) => text(b).replace(/\s*\d+$/, '')).join('|') === '屬性|子任務|關聯|活動', all('.aii-seg button').map(text))
await aiTab()
check('A 預覽模式：AI 分段只有說明，不打伺服器', !!one('[data-aii-state="preview"]') && aiCalls().length === 0 && !input())
check('A 選到 AI：AI 是唯一選取的段、檢查器內容不在', all('.aii-seg [aria-selected="true"]').map((b) => b.getAttribute('data-aii-side')).join() === 'ai' && !one('.pmd-itabs'))
r.workbench.destroy()

/* B. 資料庫模式（負責人） */
r = await mount('yz', true)
await openTask(T1)
const X = issueId()
await aiTab()
await tick(60)
const get = aiCalls().find((c) => c.method === 'GET')
check('B 打開 AI 分頁讀一次物件狀態（type=issue、id=那一筆）', !!get && get.url.includes('type=issue') && get.url.includes('id=' + encodeURIComponent(X)), get?.url)
check('B 頂端：工具組預設「專案助理」＋「在 AI 開啟完整對話」', text(one('[data-aii-preset]')) === '專案助理' && /在 AI 開啟完整對話/.test(text(one('[data-aii-act="full"]'))))
check('B 接續你的對話「…」', /接續你的對話「柏翰報價的付款條件」/.test(text(one('[data-aii-ctx="resume"]'))))
check('B 釘上膠囊顯示物件名稱', /釘上：L-/.test(text(one('[data-aii-pin="on"]'))))
check('B 回答：步驟、答案、引用膠囊（物件代號）', /1 個風險/.test(text(one('.aii-a .ja-ans'))) && !!one('.aii-a .ja-steps') && !!one('.aii-a .ja-ans .obj-ref, .aii-a .ja-ans [data-ref], .aii-a .ja-ans .ja-noacc, .aii-a .ja-ans button, .aii-a .ja-ans span'))
check('B 同事分享的對話另外列出（要自己選，不自動接續）', /同事分享的對話 1/.test(text(one('.aii-shared summary'))))
check('B 底部：技能＝專案助理；輸入框「問這個工作…」', /技能：專案助理/.test(text(one('.aii-foot'))) && input()?.getAttribute('placeholder') === '問這個工作…')

/* C. 送出 */
await type('那下下週呢？')
await enter(true)
check('C 注音組字中的 Enter 不送出', aiCalls().filter((c) => c.method === 'POST').length === 0 && input()?.value === '那下下週呢？')
await enter()
const post = aiCalls().find((c) => c.method === 'POST')
check('C 送出：物件型別＋代號＋問題＋接續的 sessionId＋釘選', post?.body?.objectType === 'issue' && post.body.objectId === X && post.body.question === '那下下週呢？' && post.body.sessionId === sid(X) && post.body.pin === true, post?.body)
await tick(80)
check('C 串流答案接上、輸入框清空', /第二個答案/.test(text(one('.aii-thread'))) && /那下下週呢？/.test(text(one('.aii-thread'))) && input()?.value === '')
await click(one('.aii-seg [data-aii-side="insp"]'), 40)
check('C 切回「檢查器」：AI 分段不在、四個分頁回來', !one('.aii') && all('.pmd-itabs [data-pmd-itab]').length === 4)
await aiTab()
check('C 整頁重畫（換分頁回來）後對話仍在，不再重讀伺服器', /第二個答案/.test(text(one('.aii-thread'))) && aiCalls().filter((c) => c.method === 'GET').length === 1)

/* D. 跨物件綁定 */
await type('只寫給第一筆的草稿')
await openTask(T2)
const Y = issueId()
await tick(60)
check('D 換一筆：AI 分頁仍開著、讀的是新那一筆、草稿不帶過去', Y !== X && aiCalls().some((c) => c.method === 'GET' && c.url.includes('id=' + encodeURIComponent(Y))) && input()?.value === '')
await type('問第二筆')
await enter()
const post2 = aiCalls().filter((c) => c.method === 'POST').pop()
check('D 第二筆送出寫的是第二筆的物件', post2?.body?.objectId === Y && post2.body.question === '問第二筆', post2?.body)
await openTask(T1)
await tick(40)
check('D 回到第一筆：那一筆的草稿還在', input()?.value === '只寫給第一筆的草稿', input()?.value)

/* E. 伺服器拒絕 */
postRefuse = { status: 429, code: 'monthly_cap', error: '這個月的 AI 額度用完了，下個月 1 號（台灣時間）重新開始。' }
await enter()
await tick(40)
check('E 預算用盡：明確錯誤（monthly_cap）、問題放回輸入框、底部標出', !!one('[data-aii-err="monthly_cap"]') && input()?.value === '只寫給第一筆的草稿' && /額度用完/.test(text(one('[data-aii-cap]'))))
postRefuse = null
r.workbench.destroy()

r = await mount('lily', true)
refuse = {}
await openTask(T1)
refuse[issueId()] = { status: 404, code: 'object_not_visible', error: '找不到這個物件，或你沒有權限。' }
await aiTab()
await tick(60)
check('E 讀不到的物件：顯示代碼與伺服器那一句、沒有輸入框、不畫任何對話', !!one('[data-aii-err="object_not_visible"]') && !input() && /找不到這個物件，或你沒有權限/.test(text(one('.aii'))) && !one('.aii-msg'), text(one('.aii')))
refuse = {}

/* F. 成員 × 金流；任意容器 */
const api = (r.root as unknown as { __aiInspector?: { mount(el: Element, o: Record<string, string>): { destroy(): void } } }).__aiInspector
check('F 工作台根元素上有共用掛載函式（任意容器可用）', !!api && typeof api.mount === 'function')
const host = r.root.ownerDocument.createElement('div')
r.root.appendChild(host)
const before = aiCalls().length
const h = api?.mount(host, { type: 'txn', id: 'T1', label: '交易' })
await tick(40)
check('F 成員：金流物件只顯示說明、沒有輸入框、不打伺服器', !!host.querySelector('[data-aii-state="finance"]') && !host.querySelector('[data-aii-in]') && aiCalls().length === before)
h?.destroy()
const host2 = r.root.ownerDocument.createElement('div')
r.root.appendChild(host2)
api?.mount(host2, { type: 'decision', id: 'D-9', label: '決策' })
await tick(60)
check('F 任意容器掛載一般物件：讀那個物件、有輸入框「問這個決策…」', aiCalls().some((c) => c.url.includes('type=decision') && c.url.includes('id=D-9')) && host2.querySelector('[data-aii-in]')?.getAttribute('placeholder') === '問這個決策…')
r.workbench.destroy()

/* G. 在 AI 開啟完整對話 */
r = await mount('yz', true)
await openTask(T1)
await aiTab()
await tick(60)
await click(one('[data-aii-act="full"]'), 80)
check('G 「在 AI 開啟完整對話」到 AI 模組、打開同一串', /AI/.test(text(one('#wbName'))) && /1 個風險/.test(text(one('#inner'))), text(one('#wbName')))
r.workbench.destroy()

/* H. 契約 */
{
  const route = fs.readFileSync('src/app/api/company/operating/ai/objects/route.ts', 'utf8')
  const access = fs.readFileSync('src/lib/ai/object-access.ts', 'utf8')
  const svc = fs.readFileSync('src/lib/services/operating-ai.service.ts', 'utf8')
  const ui = fs.readFileSync('src/components/yuanzhan/v5/ai-inspector.source.js', 'utf8')
  // assert-change: GET 改用 withViewerGate 包（第 39 輪可見性關卡），比對兩種宣告寫法；仍要求函式內先 resolveAiActor()，意思不變
  check('H 路由 GET／POST／PATCH 都先 resolveAiActor（requireUser＋席位＋資料來源）', ['GET', 'POST', 'PATCH'].every((m) => new RegExp(`(export async function ${m}|export const ${m} = withViewerGate\\(async function ${m})\\([\\s\\S]*?resolveAiActor\\(\\)`).test(route)))
  const codes = ['bad_request', 'unsupported_object_type', 'finance_object_denied', 'finance_unpinnable', 'object_not_visible', 'pinned_elsewhere']
  check('H 錯誤代碼都有 HTTP 狀態', codes.every((c) => new RegExp(`${c}: \\{ status: \\d{3}`).test(access)))
  const uiFin = (ui.match(/AII_FINANCE = new Set\(\[([^\]]*)\]/)?.[1] || '').replace(/'/g, '').split(',').map((s) => s.trim()).sort().join()
  const srvFin = ['txn', ...((access.match(/"period"[^\]]*/)?.[0] || '').replace(/"/g, '').split(',').map((s) => s.trim()).filter(Boolean))].sort().join()
  check('H 畫面與伺服器的金流型別一致', uiFin === srvFin, { uiFin, srvFin })
  check('H 一般對話入口也擋成員把金流物件當上下文', /isFinanceObjectType\(p\.ty\)\)\) throw new AiObjectError\("finance_object_denied"\)/.test(svc))
  check('H 釘在物件上的對話每一則都再查讀取權限', /session\.objectType && session\.objectRef && !opts\.objectChecked\) await readableObject/.test(svc))
  const manifest = JSON.parse(fs.readFileSync('docs/2_agent-input/generated/agent-loop/agent-registry/object-ai-inspector.agentfacts-lite.json', 'utf8'))
  const m = manifest.manifest
  check('H NANDA：AgentFacts-lite 有 capabilities／auth／trust／observability，externalRegisterable=false', Array.isArray(m.capabilities) && m.capabilities.length > 0 && m.auth?.methods?.length > 0 && !!m.trust?.boundaryPolicy && Array.isArray(m.observability?.telemetryClaims) && m.registry?.externalRegisterable === false)
  check('H NANDA：manifest 列的錯誤代碼與程式一致', codes.every((c) => JSON.stringify(m).includes(c)))
  check('H 沒有裸色碼（var() 後備值以外）、沒有 emoji 圖示', !/(?<!,)#[0-9a-fA-F]{3,8}\b/.test(fs.readFileSync('src/components/yuanzhan/v5/ai-inspector.css', 'utf8').replace(/var\([^)]*\)/g, '')) && !/[\u{1F300}-\u{1FAFF}]/u.test(ui))
}

console.log(`\nai inspector: ${pass} pass, ${fail} fail`)
if (fail) process.exit(1)
