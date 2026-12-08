/**
 * 新版介面第 26 輪補缺 26b（功能缺）：全站驗收 V02／V10／V13／V14／V25／V26／V28／V29／V33／V35 與 375 實況抽屜。
 *
 *   npx tsx scripts/check-r26b-gaps.mts
 *   npx tsx scripts/check-r26b-gaps.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點：
 *   A. V26 營運「最新備註」依 day＋ts 排序、人寫優先於待套用的 AI 備註；被「不要」的 AI 備註不顯示；AI 備註的英文狀態一律中文
 *   B. V10 訊號：處理完一件（回覆、結案、延後）自動選下一件並展開；標頭「問我的 N」只算還沒處理的
 *   C. V35／V13 ⌘K：搜得到日誌行文字（團隊日誌＋本人的私人日誌）；換成別人視角時看不到這個人的私人日誌行；
 *      沒有結果時不預選，Enter 不建立任務；↓ 選了才執行；預覽文案寫「建立一個新任務」
 *   D. V14 狀態浮層：Esc 關掉後焦點回到原本那張表（選取列不變，J 可以接著用）
 *   E. V28 文件庫：不掛專案的公司層級檔預覽走 /api/company/operating/uploads（不打 drive API）；失敗一行錯誤＋重試
 *   F. 375 成員營運：右側實況是收起的底部抽屜（只露把手），按把手才展開
 *   G. 失敗狀態：財務節奏上傳失敗在原處一行錯誤＋重試；AI 對話讀取失敗、資料夾讀取失敗一行錯誤＋重試
 *   H. V25 專案總覽右側 AI 分頁可以問（掛上 AI 檢查器），不是「這一筆還沒有 AI 備註」
 */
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
const tick = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms))
const text = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()
const HOUR = 3600e3
type Row = Record<string, unknown>
type Mounted = { root: HTMLElement; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): Row } }

/* ---------- 假伺服器（database 模式的段落用；示範站不呼叫） ---------- */
const g = globalThis as unknown as Record<string, unknown>
const calls: Array<{ url: string; method: string }> = []
let failMessages = false
let failFolder = false
let failUpload = true
const S = (id: string, title: string, extra: Row = {}) => ({ id, title, titleAuto: false, pinned: false, archived: false, lastMessageAt: '2026-12-06T01:00:00Z', createdAt: '2026-12-06T00:00:00Z', agent: 'project', ownerKey: 'yz', isOwner: true, shared: false, model: 'm', modelLabel: 'M', object: null, mode: 'work', work: { projectId: 'P-UUID', folderId: 'F-03' }, ...extra })
const json = (v: unknown, status = 200) => ({ ok: status < 400, status, body: null, json: async () => v })
g.fetch = async (url: unknown, init?: { method?: string }) => {
  const u = String(url)
  const method = init?.method || 'GET'
  calls.push({ url: u, method })
  const A = '/api/company/operating/ai'
  if (u === A + '/sessions' && method === 'GET') return json({ sessions: [S('S-WORK', 'R26B 工作對話')] })
  if (u.startsWith(A + '/usage')) return json({ spentUsd: 0, capUsd: 50, mineUsd: 0, mineAnswers: 0, models: [], defaultModel: 'm', provider: 'anthropic', providers: [] })
  if (/\/sessions\/S-WORK\/messages$/.test(u)) return failMessages ? json({ error: '操作失敗。' }, 500) : json({ messages: [], session: null })
  if (u.includes('/folder')) return failFolder ? json({ error: '操作失敗。' }, 500) : json({ linked: false, access: 'ok', files: [], folders: [] })
  if (u.startsWith(A + '/drafts?')) return json({ drafts: [] })
  if (u.startsWith('/api/company/operating/uploads?key=') || u.startsWith('/api/company/operating/drive/uploads?')) return failUpload ? json({ error: '操作失敗。' }, 500) : json({ downloadUrl: 'https://r2.example/r26b.pdf' })
  return json({ version: 1, applied: [], rejected: [] })
}

const wide = (w: number) => {
  const win = (globalThis as unknown as { window: Record<string, unknown> }).window
  win.matchMedia = (q: string) => {
    const mn = /min-width:\s*(\d+)px/.exec(q),
      mx = /max-width:\s*(\d+)px/.exec(q)
    return { matches: (!mn || w >= +mn[1]) && (!mx || w <= +mx[1]), media: q, addEventListener() {}, removeEventListener() {} }
  }
}
async function mount(me: 'yz' | 'lily', prep?: (d: Row, state: Row) => void, opts: { database?: boolean; width?: number } = {}) {
  const r = (await mountAll(
    'showcase',
    runtimePath,
    (state) => {
      if (opts.width) wide(opts.width)
      if (opts.database) state.dataSource = 'database'
      const d = state.data as Row
      d.me = me
      if (prep) prep(d, state as Row)
      return state
    },
    { walk: false },
  )) as unknown as Mounted
  const win = r.root.ownerDocument.defaultView as unknown as { Element: { prototype: Record<string, unknown> } }
  win.Element.prototype.scrollIntoView = function () {}
  return r
}
function kit(r: Mounted) {
  const one = (s: string, scope: ParentNode | null = r.root) => (scope ? (scope.querySelector(s) as HTMLElement | null) : null)
  const all = (s: string, scope: ParentNode | null = r.root) => (scope ? (Array.from(scope.querySelectorAll(s)) as HTMLElement[]) : [])
  const win = r.root.ownerDocument.defaultView as unknown as typeof globalThis & { KeyboardEvent: typeof KeyboardEvent; Event: typeof Event; File: typeof File }
  const click = async (el: Element | null | undefined, ms = 60) => {
    ;(el as HTMLElement | null)?.click()
    await tick(ms)
  }
  const key = async (k: string, extra: Row = {}, target: Element | null = r.root, ms = 60) => {
    target?.dispatchEvent(new win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...extra }))
    await tick(ms)
  }
  const type = async (el: Element | null | undefined, value: string, ev = 'input') => {
    if (!el) return
    ;(el as HTMLInputElement).value = value
    el.dispatchEvent(new win.Event(ev, { bubbles: true }))
    await tick(60)
  }
  const btn = (re: RegExp, scope: ParentNode | null = r.root) => all('button', scope).find((b) => re.test(text(b)))
  return { one, all, click, key, type, btn, win }
}

/* ------------------------------------------------------------------ */
/* A. V26 最新備註                                                      */
/* ------------------------------------------------------------------ */
{
  const r = await mount(
    'yz',
    (d) => {
      const cs = ((d.objectComments as Row[]) || []).filter((c) => !['ISS-PM-1', 'LAND-012', 'ISS-PM-3'].includes(String(c.parent)))
      // 陣列順序故意不是時間順序：最後一筆是更早的人寫備註；中間是最新的待套用 AI 備註（英文狀態）
      cs.push({ parent: 'ISS-PM-1', w: 'lily', x: 'R26B 人寫的最新備註', ts: '09:00:00', day: '2026-12-30' })
      cs.push({ parent: 'ISS-PM-1', w: 'ai', x: '「R26B」目前是Doing，到期 12/16。', ts: '10:00:00', day: '2026-12-31', aiNote: true })
      cs.push({ parent: 'ISS-PM-1', w: 'yz', x: 'R26B 舊的人寫備註', ts: '08:00:00', day: '2026-12-01' })
      // 只有待套用的 AI 備註：顯示它，狀態用中文
      cs.push({ parent: 'LAND-012', w: 'ai', x: '「R26B-2」目前是Review。', ts: '10:00:00', day: '2026-12-31', aiNote: true })
      // AI 備註已被「不要」：不顯示，顯示人寫的
      cs.push({ id: 'AI-R26B-3', parent: 'ISS-PM-3', w: 'ai', x: 'R26B 被不要的 AI 備註', ts: '10:00:00', day: '2026-12-31', aiNote: true })
      cs.push({ parent: 'ISS-PM-3', w: 'yz', x: 'R26B-3 人寫', ts: '08:00:00', day: '2026-12-02' })
      cs.push({ parent: 'ISS-PM-3', w: 'yz', x: '不採用這則 AI 備註', ts: '11:00:00', day: '2026-12-31', aiRef: 'AI-R26B-3', verdict: 'dismissed' })
      d.objectComments = cs
    },
    { width: 1440 },
  )
  const { one, all, click } = kit(r)
  r.workbench.navigate('operating', 0)
  await tick(100)
  const noteOf = (id: string) => text(one(`[data-ssot-tbl="opMaster"] tr[data-ssot-key="tk:${id}"] [data-col="note"]`))
  check('A V26 最新備註依 day＋ts：人寫的 12/30 那則，不是陣列最後一筆、也不是之後的待套用 AI 備註', /R26B 人寫的最新備註/.test(noteOf('ISS-PM-1')), noteOf('ISS-PM-1'))
  check('A V26 只有待套用的 AI 備註時才顯示它，英文狀態寫成中文（Review → 審核中）', /審核中/.test(noteOf('LAND-012')) && !/Review/.test(noteOf('LAND-012')), noteOf('LAND-012'))
  check('A V26 被「不要」的 AI 備註不當最新備註', /R26B-3 人寫/.test(noteOf('ISS-PM-3')) && !/被不要/.test(noteOf('ISS-PM-3')), noteOf('ISS-PM-3'))
  await click(one('[data-ssot-tbl="opMaster"] tr[data-ssot-key="tk:ISS-PM-1"] td.ssot-d-text'), 120)
  const aiTexts = all('[data-note-kind="ai"] .ssot-n-x').map(text)
  check('A V26 檢查器裡的 AI 備註也用中文狀態（目前是進行中，沒有 Doing）', aiTexts.some((t) => /目前是進行中/.test(t)) && !aiTexts.some((t) => /Doing/.test(t)), aiTexts)
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* B. V10 處理完自動下一件                                               */
/* ------------------------------------------------------------------ */
{
  const now = Date.now()
  const base = (id: string, extra: Row): Row => ({ id, day: '', blockId: '', text: '', kind: 'ask', options: [], sentAt: now - 2 * HOUR, replies: [], nudges: [], pinged: {}, ...extra })
  const r = await mount('yz', (d) => {
    d.requests = [
      base('REQ-R26B-A', { from: 'lily', to: 'yz', text: 'R26B 第一件？', sentAt: now - 3 * HOUR }),
      base('REQ-R26B-B', { from: 'lily', to: 'yz', text: 'R26B 第二件？', sentAt: now - 2 * HOUR }),
      base('REQ-R26B-C', { from: 'lily', to: 'yz', text: 'R26B 第三件？', sentAt: now - 1 * HOUR }),
    ]
  })
  const { one, all, click, type, btn, key } = kit(r)
  r.workbench.navigate('signal', 0)
  await tick(100)
  const sum = () => text(one('.sr-sum'))
  const selKey = () => one('[data-ssot-tbl="srMaster"] tr.ssot-r.on, [data-ssot-tbl="srMaster"] tr.ssot-r[aria-selected="true"]')?.getAttribute('data-ssot-key') || ''
  const openId = () => one('[data-sr-x]')?.getAttribute('data-sr-x') || ''
  // 示範資料另外也有幾件問我的；這裡看相對的變化
  const n = () => Number((/^問我的 (\d+)/.exec(sum()) || [])[1] ?? -1)
  const n0 = n()
  check('B V10 起點：問我的至少 3 件（三件新的都還沒處理）', n0 >= 3, sum())
  await click(one('[data-ssot-tbl="srMaster"] tr[data-ssot-key="r:REQ-R26B-A"] td'), 80)
  check('B V10 點第一件：選取並展開', selKey() === 'r:REQ-R26B-A' && openId() === 'REQ-R26B-A', [selKey(), openId()])
  await type(one('[data-sr-input="REQ-R26B-A"]'), 'R26B 回覆')
  await click(btn(/^送出$/, one('[data-sr-x="REQ-R26B-A"]')), 250)
  check('B V10 回覆後自動選下一件（第二件），焦點在表上；剛回的那一件留著展開、可以撤回', selKey() === 'r:REQ-R26B-B' && openId() === 'REQ-R26B-A' && !!btn(/撤回/, one('[data-sr-x="REQ-R26B-A"]')) && r.root.ownerDocument.activeElement?.getAttribute('data-ssot-tbl') === 'srMaster', [selKey(), openId(), !!btn(/撤回/, one('[data-sr-x="REQ-R26B-A"]')), r.root.ownerDocument.activeElement?.tagName + '.' + r.root.ownerDocument.activeElement?.className])
  check('B V10 標頭「問我的」當場少一件（只算還沒處理的）', n() === n0 - 1, [n0, sum()])
  await key('Enter', {}, one('[data-ssot-tbl="srMaster"]'), 100)
  check('B V10 Enter 一鍵打開下一件', openId() === 'REQ-R26B-B', openId())
  await click(btn(/^結案$/, one('[data-sr-x="REQ-R26B-B"]')), 120)
  check('B V10 結案後也自動選下一件（第三件）、問我的再少一件', selKey() === 'r:REQ-R26B-C' && n() === n0 - 2, [selKey(), openId(), n0, sum()])
  await key('Enter', {}, one('[data-ssot-tbl="srMaster"]'), 100)
  await click(btn(/^延後/, one('[data-sr-x="REQ-R26B-C"]')), 80)
  await type(one('[data-sr-defer="REQ-R26B-C"]'), 'R26B 等廠商報價')
  await click(btn(/^延後$/, one('.sr-defer')), 120)
  check('B V10 延後之後：問我的再少一件，選取移到另一件還沒處理的（不是剛處理的三件）', n() === n0 - 3 && !/^r:REQ-R26B/.test(selKey()), [selKey(), n0, sum()])
  const db = r.workbench.snapshot() as Row & { requests: Row[] }
  const reqs = (db.requests || []).filter((x) => /^REQ-R26B/.test(String(x.id)))
  check('B V10 三件都寫進資料（回覆、結案、延後理由），沒有多處理別件', !!reqs.find((x) => x.id === 'REQ-R26B-A')?.firstReplyAt && !!reqs.find((x) => x.id === 'REQ-R26B-B')?.resolvedAt && reqs.find((x) => x.id === 'REQ-R26B-C')?.deferReason === 'R26B 等廠商報價', reqs.map((x) => [x.id, !!x.firstReplyAt, !!x.resolvedAt, x.deferReason]))
  check('B 沒有執行期錯誤', !r.errors.some((e) => /v5 action|TypeError|ReferenceError/.test(e)), r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* C. ⌘K 日誌行＋沒結果                                                 */
/* ------------------------------------------------------------------ */
{
  const r = await mount('yz', (d) => {
    d.privateJournal = { '2026-09-10': { title: '', blocks: [{ id: 'pv-r26b', t: 'p', ind: 0, text: 'R26B私人行只有本人' }] } }
  })
  const { one, all, key, type, click } = kit(r)
  r.workbench.navigate('operating', 0)
  await tick(80)
  const search = async (q: string) => {
    await key('k', { metaKey: true }, r.root, 80)
    await type(one('#cmdkInput'), q)
    return all('#cmdkList .cmdk-i').map(text)
  }
  const team = await search('補光燈')
  check('C V35 ⌘K 搜得到團隊日誌的行文字（Lily 9/12 那一行），標出誰、哪天、第幾行', team.some((t) => /補光燈.*Lily · 9\/12 · L\d+/.test(t)), team)
  check('C V35 預覽寫跳到哪一天、標出第幾行', /跳到 9\/12 那一天，標出第 \d+ 行/.test(text(one('#gsCkPrev'))), text(one('#gsCkPrev')))
  await key('Enter', {}, one('#cmdkInput'), 150)
  check('C V35 Enter 跳到日誌那一天並標出那一行', !!one('#jcPeer .rq-flash, #doc .rq-flash, .jd-target'), text(one('.rq-flash, .jd-target')).slice(0, 40))
  const mine = await search('R26B私人行')
  check('C V35 本人的私人日誌行搜得到，標「私人日誌」', mine.some((t) => /R26B私人行只有本人.*私人日誌/.test(t)), mine)
  await key('Escape', {}, one('#cmdkInput'), 40)

  const miss = await search('zzqq無此字R26B')
  check('C V13 沒有結果：列出建立任務／寫進日誌／問 AI，但不預選任何一項', miss.length >= 3 && !one('#cmdkList .cmdk-i.on'), miss)
  await key('Enter', {}, one('#cmdkInput'), 120)
  check('C V13 沒有結果時 Enter 不會直接建立任務（⌘K 還開著、沒有開表單）', !!one('#cmdkWrap.on') && !one('#formModalWrap.on'), [!!one('#cmdkWrap.on'), !!one('#formModalWrap.on')])
  await key('ArrowDown', {}, one('#cmdkInput'), 60)
  check('C V13 ↓ 選到「建立任務」，預覽寫建立一個新任務（不是新增營運事件）', /建立任務/.test(text(one('#cmdkList .cmdk-i.on'))) && /建立一個新任務/.test(text(one('#gsCkPrev'))) && !/營運日曆/.test(text(one('#gsCkPrev'))), [text(one('#cmdkList .cmdk-i.on')), text(one('#gsCkPrev'))])
  await key('ArrowDown', {}, one('#cmdkInput'), 60)
  check('C V13 再 ↓ 選到下一項（選取保留，不會被重設回第一項）', /寫進今天的日誌/.test(text(one('#cmdkList .cmdk-i.on'))), text(one('#cmdkList .cmdk-i.on')))
  await key('Escape', {}, one('#cmdkInput'), 40)
  // 共用帳號切成 Lily 的視角：宇星的私人日誌還在這一頁的記憶體裡，⌘K 也不能搜到
  await click(one('#userBtn'), 80)
  await click(all('.acct-i').find((x) => /用 Lily 的視角看/.test(text(x))), 200)
  const asLily = await search('R26B私人行')
  check('C V35 切成 Lily 的視角：搜不到宇星的私人日誌行', /Lily/.test(text(one('#userBtn'))) && !asLily.some((t) => /R26B私人行只有本人/.test(t)), [text(one('#userBtn')), asLily])
  await key('Escape', {}, one('#cmdkInput'), 40)
  r.workbench.destroy()
}
{
  // 成員：store 裡沒有別人的私人日誌；畫面上的 journals.personal 只搜本人那一本
  const r = await mount('lily', (d) => {
    d.privateJournal = {}
  })
  const { one, all, key, type } = kit(r)
  await key('k', { metaKey: true }, r.root, 80)
  await type(one('#cmdkInput'), '整理柏翰成效報告')
  const hits = all('#cmdkList .cmdk-i').map(text)
  check('C V35 成員也搜得到團隊日誌行', hits.some((t) => /整理柏翰成效報告/.test(t) && /Lily · 9\/12 · L\d+/.test(t)), hits)
  await type(one('#cmdkInput'), 'R26B私人行')
  check('C V35 成員搜不到別人的私人日誌（不在結果、不在 DOM）', !all('#cmdkList .cmdk-i').some((x) => /R26B私人行只有本人/.test(text(x))) && !r.root.innerHTML.includes('R26B私人行只有本人'))
  await key('Escape', {}, one('#cmdkInput'), 40)
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* D. V14 浮層 Esc 焦點                                                 */
/* ------------------------------------------------------------------ */
{
  const r = await mount('yz', undefined, { width: 1440 })
  const { one, all, click, key } = kit(r)
  r.workbench.navigate('operating', 0)
  await tick(100)
  const rows = all('[data-ssot-tbl="opMaster"] tr.ssot-r')
  const row = rows.find((tr) => tr.querySelector('td.ssot-d-status button'))
  await click(row?.querySelector('td.ssot-d-text'), 100)
  const selBefore = one('[data-ssot-tbl="opMaster"] tr.ssot-r.on, [data-ssot-tbl="opMaster"] tr.ssot-r[aria-selected="true"]')?.getAttribute('data-ssot-key')
  const stBtn = row?.querySelector('td.ssot-d-status button') as HTMLElement | null
  stBtn?.focus()
  await click(stBtn, 80)
  check('D V14 狀態浮層打開', !!one('#ssotPopWrap.on'))
  await key('Escape', {}, one('#ssotPop .ssot-po') || one('#ssotPop'), 120)
  const doc = r.root.ownerDocument
  const active = doc.activeElement as HTMLElement | null
  check('D V14 Esc 關掉浮層後焦點回到原本那張表（不是空的、不是浮層裡）', !one('#ssotPopWrap.on') && !!active && active.getAttribute('data-ssot-tbl') === 'opMaster', active ? active.tagName + '.' + active.className : null)
  const selAfter = one('[data-ssot-tbl="opMaster"] tr.ssot-r.on, [data-ssot-tbl="opMaster"] tr.ssot-r[aria-selected="true"]')?.getAttribute('data-ssot-key')
  check('D V14 原本那一列維持選取', !!selBefore && selBefore === selAfter, [selBefore, selAfter])
  await key('j', {}, active || r.root, 100)
  const selNext = one('[data-ssot-tbl="opMaster"] tr.ssot-r.on, [data-ssot-tbl="opMaster"] tr.ssot-r[aria-selected="true"]')?.getAttribute('data-ssot-key')
  check('D V14 焦點在表上：J 接著移到下一列', !!selNext && selNext !== selAfter, [selAfter, selNext])
  // 右側檢查器的拖拉把手不在第一個焦點（打開檢查器不會先落在把手上）
  const drawer = one('#drawer')
  const firstFocusable = drawer?.querySelector('input,textarea,select,button,[tabindex="0"]')
  check('D V14 檢查器的第一個可聚焦元素不是拖拉把手（把手排在最後）', !!firstFocusable && !firstFocusable.classList.contains('gs-igrip') && drawer?.lastElementChild?.classList.contains('gs-igrip'), firstFocusable?.className)
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* E. V28 文件庫公司層級檔預覽                                           */
/* ------------------------------------------------------------------ */
{
  calls.length = 0
  failUpload = true
  const r = await mount(
    'yz',
    (d) => {
      const assets = ((d.assets as Row[]) || []).slice()
      assets.push({ id: 'AST-R26B', name: 'R26B公司層級.pdf', kind: 'pdf', objectKey: 'operating/ws/asset/r26b.pdf', projectId: '', space: 'team', status: 'ready', bornAt: Date.now(), day: '2026-09-12', author: 'yz', bytes: 1024 })
      d.assets = assets
    },
    { database: true, width: 1440 },
  )
  const { one, all, click } = kit(r)
  r.workbench.navigate('project', 0)
  await tick(120)
  await click(one('[data-pm-tree="files"]'), 120)
  const row = all('[data-ssot-tbl="pmrLib"] tr.ssot-r').find((tr) => /R26B公司層級/.test(text(tr)))
  check('E V28 文件庫列出公司層級檔', !!row)
  await click(row?.querySelector('td'), 200)
  await tick(200)
  const urls = calls.map((c) => c.url).filter((u) => /uploads/.test(u))
  check('E V28 公司層級檔預覽走 /api/company/operating/uploads?key=（伺服器照 canSeatReadAsset 查）', urls.some((u) => u.startsWith('/api/company/operating/uploads?key=' + encodeURIComponent('operating/ws/asset/r26b.pdf'))), urls)
  check('E V28 不再打專案硬碟 API（projectId 空 → 400「缺少專案代號」）', !urls.some((u) => /drive\/uploads\?projectId=&/.test(u)), urls)
  const err = one('[data-pmr-lib-side] [data-ssot-lerr]')
  check('E 26b 預覽讀不到：原處一行錯誤＋重試（一般說法，不轉貼伺服器內部字）', !!err && /讀不到預覽/.test(text(err)) && !!err.querySelector('[data-ssot-retry]') && !/操作失敗/.test(text(err)), text(err))
  failUpload = false
  const before = calls.length
  await click(err?.querySelector('[data-ssot-retry]'), 200)
  await tick(200)
  check('E 26b 按重試：重新換一次網址，成功就顯示 PDF', calls.length > before && !!one('[data-pmr-lib-side] [data-pmf-pv="pdf"]'), [calls.length - before, text(one('[data-pmr-lib-side]')).slice(0, 80)])
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* F. 375 成員營運：實況抽屜預設收起                                     */
/* ------------------------------------------------------------------ */
{
  const r = await mount('lily', undefined, { width: 375 })
  const { one, click } = kit(r)
  r.workbench.navigate('operating', 0)
  await tick(120)
  const side = () => one('aside.sitv-side')
  const grab = () => one('aside.sitv-side [data-sitv-grab]')
  check('F 375 成員營運：右側實況預設收起（只露把手）', !!side() && side()!.classList.contains('sitv-fold') && grab()?.getAttribute('aria-expanded') === 'false', side()?.className)
  await click(grab(), 80)
  check('F 按把手展開實況', !!side() && !side()!.classList.contains('sitv-fold') && grab()?.getAttribute('aria-expanded') === 'true')
  await click(grab(), 80)
  check('F 再按一次收起', !!side() && side()!.classList.contains('sitv-fold'))
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* G. 失敗狀態：財務節奏上傳、AI 對話與資料夾                             */
/* ------------------------------------------------------------------ */
{
  const r = await mount('yz', undefined, { width: 1440 })
  const { one, all, click, win } = kit(r)
  r.workbench.navigate('money', 0)
  await tick(120)
  const row = all('tr.ssot-r').find((tr) => /上傳 401 表/.test(text(tr)))
  await click(row?.querySelector('td'), 120)
  const drop = one('[data-fr-insp] .fr-drop') || one('.fr-drop')
  const big = new win.File([new Uint8Array(6 * 1024 * 1024)], 'r26b-big.pdf', { type: 'application/pdf' })
  const ev = new win.Event('drop', { bubbles: true, cancelable: true })
  Object.defineProperty(ev, 'dataTransfer', { value: { files: [big] } })
  drop?.dispatchEvent(ev)
  await tick(200)
  const line = one('[data-fr-up-err]')
  check('G 財務節奏上傳失敗：上傳區原處一行錯誤＋重試（不是只閃 toast）', !!line && /5 MB/.test(text(line)) && !!line.querySelector('[data-ssot-retry]'), text(line))
  r.workbench.destroy()
}
{
  calls.length = 0
  failMessages = true
  failFolder = true
  const r = await mount('yz', undefined, { database: true, width: 1440 })
  const { one, click } = kit(r)
  r.workbench.navigate('ai', 0)
  await tick(300)
  const mErr = one('[data-ja-msg-err]')
  check('G V33 對話讀取失敗：對話串原處一行錯誤＋重試，不停在「讀取中…」', !!mErr && !!mErr.querySelector('[data-ssot-retry]') && !/讀取中/.test(text(one('#jaThread'))), text(one('#jaThread')).slice(0, 80))
  check('G V33 錯誤用一般說法（不轉貼「操作失敗。」）', !!mErr && /這個對話讀不到/.test(text(mErr)) && !/操作失敗/.test(text(mErr)), text(mErr))
  failMessages = false
  await click(mErr?.querySelector('[data-ssot-retry]'), 300)
  await tick(200)
  const fErr = one('[data-aw-folder-err]')
  check('G V33 資料夾讀取失敗：資料夾那一行原處錯誤＋重試，不一直「讀取資料夾…」', !one('[data-ja-msg-err]') && !!fErr && !!fErr.querySelector('[data-ssot-retry]') && !/讀取資料夾/.test(text(one('.aw-folder'))), text(one('.aw-folder')).slice(0, 80))
  failFolder = false
  await click(fErr?.querySelector('[data-ssot-retry]'), 300)
  await tick(200)
  check('G V33 按重試：資料夾讀回來（錯誤那一行消失）', !one('[data-aw-folder-err]') && /連結資料夾/.test(text(one('.aw-folder'))), text(one('.aw-folder')).slice(0, 80))
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* H. V25 專案總覽右側 AI 分頁                                           */
/* ------------------------------------------------------------------ */
{
  const r = await mount('yz', undefined, { width: 1440 })
  const { one, all, click } = kit(r)
  r.workbench.navigate('project', 0)
  await tick(120)
  await click(all('#gsTree [data-pm-tree-proj]')[0], 150)
  await click(one('#drawer [data-gs-itab="ai"]'), 150)
  check('H V25 專案總覽的右側 AI 分頁：掛上這個專案的 AI（可以問），不是「這一筆還沒有 AI 備註」', !!one('#gsIPane .aii-host') && !/這一筆還沒有 AI 備註/.test(text(one('#gsIPane'))), text(one('#gsIPane')).slice(0, 120))
  r.workbench.destroy()
}

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
