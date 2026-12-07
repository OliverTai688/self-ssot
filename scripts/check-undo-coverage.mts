/**
 * 新版介面第 46 輪 · 全域外殼延後項（docx G-15、G-17 · Owner #56、#66）的畫面檢查。
 *
 *   npx tsx scripts/check-undo-coverage.mts [--runtime <舊 runtime.js>]   # 換回舊程式，應該失敗
 *
 *   A G-17 刪除確認：專案裡的刪除（里程碑、任務、頻道…走原型的 confirmDelete）改成貼著按鈕的小浮層
 *     （不罩灰、不是置中彈窗）、寫「30 天內可以從「紀錄」還原」、原本「刪了會怎樣」那一句還在；取消不刪；
 *     確認才刪（找不到剛按的按鈕時退回原本的彈窗，由 undo-coverage.source.js 處理）。
 *   B G-15 剛剛做的事：沒傳復原函式的 commit（里程碑刪除、里程碑改名、節奏／活動等）也進「剛剛做的事」；
 *     復原只換回那一筆碰過的列（刪掉的放回原位、底下任務的掛勾回來；改過的換回舊值；別的列不動）；
 *     依序復原兩筆；沒有碰到任何列的 commit 不給「復原」。
 *   C 資料庫模式：自動產生的復原送出帶 undoOf 的命令，變更只落在原本那一筆的列上；
 *     階段刪除的後果文案寫實際行為（里程碑移到專案的「執行」階段）。
 *   D 跨日／跨物件：刪除確認開著時換到別的里程碑，確認仍刪原本那一筆。
 *   E 自訂選單（金流帳本列尾 ⌄ → 刪除，選單是 #fbPop 不是 .gs-pop）：浮層貼著打開選單的那顆按鈕，
 *     與錨點的距離在合理範圍、絕不落到左上角 (8,8)；按鈕已經不在時用點擊當下的位置。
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
const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms))
const text = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()

type Row = Record<string, unknown> & { id: string }
type DBish = Record<string, Row[]>
type Mounted = { root: HTMLElement; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): DBish } }
type Reply = { status?: number; body?: unknown }

const A = 'PRJ-2026-004'
const g = globalThis as unknown as Record<string, unknown>

async function mount(opts: { database?: boolean; tweak?: (data: Record<string, unknown>) => void; route?: (url: string, method: string, body: Record<string, unknown> | null) => Reply | undefined } = {}) {
  const r = (await mountAll('showcase', runtimePath, (state) => {
    g.innerHeight = 900
    g.innerWidth = 1440
    const w = g.window as Record<string, unknown>
    for (const name of ['StorageEvent', 'KeyboardEvent', 'MouseEvent']) if (w[name] && !g[name]) g[name] = w[name]
    if (opts.route) {
      g.fetch = async (url: string, init?: { method?: string; body?: string }) => {
        const u = String(url), method = init?.method || 'GET'
        const body = init?.body ? JSON.parse(init.body) : null
        const res = opts.route!(u, method, body) || { status: 200, body: {} }
        const status = res.status ?? 200
        return { ok: status < 400, status, json: async () => res.body ?? {} }
      }
    }
    const data = state.data as Record<string, unknown>
    data.me = 'yz'
    if (opts.database) state.dataSource = 'database'
    opts.tweak?.(data)
    return state
  }, { walk: false })) as unknown as Mounted
  const win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
  ;(win.Element.prototype as unknown as { scrollIntoView(): void }).scrollIntoView = function () {}
  const one = (sel: string) => r.root.querySelector(sel) as HTMLElement | null
  const all = (sel: string) => Array.from(r.root.querySelectorAll(sel)) as HTMLElement[]
  const click = async (el: Element | null | undefined, ms = 30) => { (el as HTMLElement | null)?.click(); await tick(ms) }
  const db = () => r.workbench.snapshot()
  const MS = (id: string) => db().milestones.find((m) => m.id === id)
  const tab = async (k: string) => click(one(`.pm-tree [data-pm-tree-tab="${k}"]`), 50)
  const sub = async (label: string) => click(all('.pm-subnav button').find((b) => text(b) === label), 50)
  const openA = async () => {
    r.workbench.navigate('project', 0)
    await tick(40)
    await click(one(`.pm-tree [data-pm-tree-proj="${A}"]`), 60)
  }
  const msRow = (t: string) => all('[data-ssot-tbl="pmdMs"] tr.ssot-r').find((x) => text(x).includes(t))
  const toMilestones = async () => { await openA(); await tab('plan'); await sub('里程碑') }
  return { r, win, one, all, click, db, MS, tab, sub, openA, msRow, toMilestones }
}

/** 示範資料裡一個可以刪的里程碑（不是條文推導的）＋掛在它底下的任務。 */
function pickMilestone(db: DBish) {
  const ms = db.milestones.find((m) => m.projectId === A && !m.derivedFrom && db.issues.some((i) => i.msId === m.id))
    || db.milestones.find((m) => m.projectId === A && !m.derivedFrom)
  return ms as Row
}

/* ------------------------------------------------------------------ */
/* A／B／D 示範資料                                                      */
/* ------------------------------------------------------------------ */
{
  const k = await mount()
  const { one, all, click, db, MS, msRow, toMilestones, r } = k
  await toMilestones()
  const target = pickMilestone(db())
  check('（示範資料有可以刪的里程碑）', !!target, db().milestones.filter((m) => m.projectId === A).map((m) => m.id))
  const title = String(target?.title || '')
  const msIndex = db().milestones.findIndex((m) => m.id === target.id)
  const linked = db().issues.filter((i) => i.msId === target.id).map((i) => i.id)
  await click(msRow(title), 40)
  const delBtn = one('[data-pmd-ms-side] [data-pmd-ms-del]')
  check('A 里程碑檢查器有「刪除里程碑」', !!delBtn)
  await click(delBtn, 40)
  const pop = one('.gs-pop.if-confirm')
  check('A 刪除里程碑：貼著按鈕的確認浮層，不是置中彈窗、不罩灰', !!pop && !one('#modalWrap.on') && !one('#scrim.on'), { pop: !!pop, modal: !!one('#modalWrap.on') })
  check('A 浮層寫「刪除「名稱」？」與「30 天內可以從「紀錄」還原」', /刪除「/.test(text(pop)) && text(pop).includes(title) && /30 天內可以從「紀錄」還原/.test(text(pop)), text(pop))
  check('A 原本「刪了會怎樣」那一句還在（底下的任務不會被刪除）', /底下的任務不會被刪除/.test(text(pop)))
  check('A 不用打字確認（不是不可逆的動作）', !pop?.querySelector('[data-if-word]'))
  check('A 浮層是 alertdialog、有名稱', pop?.getAttribute('role') === 'alertdialog' && !!pop?.getAttribute('aria-label'))
  await click(pop?.querySelector('[data-if-cancel]'), 30)
  check('A 取消：浮層收起、里程碑還在', !one('.gs-pop.if-confirm') && !!MS(target.id))

  // D：確認浮層開著時換選另一個里程碑，確認仍刪原本那一筆
  await click(one('[data-pmd-ms-side] [data-pmd-ms-del]'), 40)
  const other = db().milestones.find((m) => m.projectId === A && m.id !== target.id && !m.derivedFrom)
  if (other) {
    const okBtn = one('.gs-pop.if-confirm [data-if-ok]')
    await click(msRow(String(other.title)), 40)
    // 換選時浮層可能被收起；收起了就重開原本那一筆的刪除
    if (!one('.gs-pop.if-confirm')) { await click(msRow(title), 40); await click(one('[data-pmd-ms-side] [data-pmd-ms-del]'), 40) }
    await click(one('.gs-pop.if-confirm [data-if-ok]') || okBtn, 60)
    check('D 確認浮層開著時換選別的里程碑：確認只刪原本那一筆、別的還在', !MS(target.id) && !!MS(other.id), [!!MS(target.id), !!MS(String(other.id))])
  } else {
    await click(one('.gs-pop.if-confirm [data-if-ok]'), 60)
  }
  check('A 確認才刪：里程碑不見、底下的任務回到未掛里程碑（任務沒被刪）', !MS(target.id) && linked.every((id) => db().issues.find((i) => i.id === id)?.msId === ''), linked)

  // B：這一筆 commit 沒有傳復原函式 → 自動產生，進「剛剛做的事」
  check('B 沒傳復原的刪除也有「復原」與倒數圈', !!one('#toasts button.undo') && !!one('#toasts .gu-ring'), text(one('#toasts')))
  await click(one('#toasts .gu-ring'), 40)
  const rows = all('.gu-pop [data-gu-row]')
  check('B 剛剛做的事列出這一筆、可以復原', rows.length >= 1 && /里程碑/.test(text(rows[0])) && !!rows[0].querySelector('[data-gu-undo]'), rows.map(text))
  await click(rows[0]?.querySelector('[data-gu-undo]'), 120)
  const back = MS(target.id)
  check('B 復原：里程碑回來（同一個代號、同樣的內容）', !!back && back.title === title, back)
  check('B 復原：放回原本的位置', db().milestones.findIndex((m) => m.id === target.id) === msIndex, [db().milestones.findIndex((m) => m.id === target.id), msIndex])
  check('B 復原：底下任務的掛勾一起回來', linked.every((id) => db().issues.find((i) => i.id === id)?.msId === target.id), linked.map((id) => db().issues.find((i) => i.id === id)?.msId))

  // B：改名（沒傳復原的 update）→ 復原換回舊值，別的列不動
  await click(msRow(title), 40)
  const nameIn = one('[data-pmd-ms-side] [data-pmd-f="title"]') as HTMLInputElement | null
  const otherBefore = JSON.stringify(db().milestones.filter((m) => m.id !== target.id))
  if (nameIn) {
    nameIn.value = title + '（改名）'
    nameIn.dispatchEvent(new k.win.Event('change', { bubbles: true }))
    await tick(60)
  }
  check('（改名寫進去）', MS(target.id)?.title === title + '（改名）', MS(target.id)?.title)
  check('B 改名也進剛剛做的事（有「復原」）', !!one('#toasts button.undo'), text(one('#toasts')))
  ;(r.root.ownerDocument.activeElement as HTMLElement | null)?.blur?.()
  r.root.ownerDocument.body.dispatchEvent(new k.win.KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true }))
  await tick(150)
  check('B ⌘Z：名稱換回舊值', MS(target.id)?.title === title, MS(target.id)?.title)
  check('B 復原只碰那一列：其他里程碑原封不動', JSON.stringify(db().milestones.filter((m) => m.id !== target.id)) === otherBefore)

  check('A／B 沒有執行期錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* C 資料庫模式                                                         */
/* ------------------------------------------------------------------ */
{
  const server = { version: 5, posts: [] as Array<Array<Record<string, unknown>>>, created: [] as string[], undone: new Set<string>() }
  const statusOf = (ref: string) => {
    if (server.undone.has(ref)) return { ref, status: 'already_undone', message: '這一筆已經復原過了。' }
    if (!server.created.includes(ref)) return { ref, status: 'unknown', message: '找不到這一筆。' }
    const newer = server.created.slice(server.created.indexOf(ref) + 1).filter((x) => !server.undone.has(x))
    return newer.length ? { ref, status: 'not_latest', message: '要先復原比它新的那一筆。' } : { ref, status: 'ok', message: null }
  }
  const k = await mount({
    database: true,
    // 示範的柏翰案在資料庫模式沒有階段（MS-A-* 那一套是原型執行期才種的）：放一個階段讓刪除階段走得到。
    tweak: (data) => { ((data.phaseCycles || (data.phaseCycles = [])) as Row[]).push({ id: 'CYC-R46', projectId: A, ordinal: 1, title: '', contractId: '', startOn: '2026-09-01', endOn: '2026-09-30' }); (data.phases as Row[]).push({ id: 'PH-R46', projectId: A, label: 'R46 階段', stageKind: 'execution', phase: 'execution', cycleId: 'CYC-R46', ordinal: 1, startOn: '2026-09-01', endOn: '2026-09-30' }) },
    route: (u, method, body) => {
      if (u.endsWith('/api/company/operating/commands') && method === 'POST') {
        const cmds = (body?.commands || []) as Array<Record<string, unknown>>
        server.posts.push(cmds)
        server.version++
        const applied: unknown[] = [], rejected: unknown[] = []
        for (const c of cmds) {
          if (c.undoOf) {
            const st = statusOf(String(c.undoOf))
            if (st.status !== 'ok') { rejected.push({ clientRef: c.clientRef, code: 'undo_refused', message: st.message }); continue }
            server.undone.add(String(c.undoOf))
          } else if (c.label !== '自動保存') server.created.push(String(c.clientRef))
          applied.push(c.clientRef)
        }
        return { body: { version: server.version, applied, rejected } }
      }
      if (u.endsWith('/api/company/operating/commands')) return { body: { version: server.version } }
      if (u.includes('/api/company/operating/undo')) {
        const refs = decodeURIComponent(u.split('refs=')[1] || '').split(',')
        return { body: { items: refs.map(statusOf) } }
      }
      if (u.endsWith('/api/company/operating/store')) return { body: { version: server.version, store: {}, editors: {} } }
      return undefined
    },
  })
  const { one, click, db, MS, msRow, toMilestones, r } = k
  await toMilestones()
  const target = pickMilestone(db())
  const title = String(target?.title || '')
  await click(msRow(title), 40)
  await click(one('[data-pmd-ms-side] [data-pmd-ms-del]'), 40)
  await click(one('.gs-pop.if-confirm [data-if-ok]'), 400)
  const del = server.posts.flat().find((c) => c.ent === '里程碑' && c.op === 'delete' && !c.undoOf)
  const touched = new Set(((del?.changes || []) as Array<{ collection: string; id: string }>).map((c) => `${c.collection}:${c.id}`))
  check('C（資料庫）刪除送出一筆命令（含里程碑那一列）', !!del && touched.has(`milestones:${target.id}`), server.posts.map((p) => p.map((c) => `${c.ent}/${c.op}`)))
  await click(one('#toasts button.undo'), 1500)
  const undo = server.posts.flat().find((c) => c.undoOf === del?.clientRef)
  const undoRefs = ((undo?.changes || []) as Array<{ collection: string; id: string; op: string }>)
  check('C（資料庫）自動產生的復原：送出帶 undoOf 的命令', !!undo, server.posts.map((p) => p.map((c) => `${c.ent}/${c.op}/${c.undoOf ? 'undo' : ''}`)))
  check('C（資料庫）復原的變更只落在原本那一筆的列上（伺服器只收這些）', undoRefs.length > 0 && undoRefs.every((c) => touched.has(`${c.collection}:${c.id}`)), { undo: undoRefs.map((c) => `${c.collection}:${c.id}`), touched: [...touched] })
  check('C（資料庫）復原把里程碑放回來（op=create、同一個代號）', undoRefs.some((c) => c.collection === 'milestones' && c.id === target.id && c.op === 'create') && !!MS(target.id))
  // 階段刪除的後果文案要符合資料庫模式的實際行為（伺服器把里程碑移到專案的「執行」階段）
  await k.openA()
  await k.tab('plan')
  await k.sub('樹狀表')
  await tick(80)
  const stageRow = k.all('[data-pmd-tree] [data-pmd-row^="ph:"]')[0]
  await click(stageRow, 40)
  await click(one('[data-pmd-stage-del]'), 40)
  const sp = one('.gs-pop.if-confirm')
  check('C（資料庫）刪除階段：後果寫「移到這個專案的「執行」階段」，不寫「未分階段」', !!sp && /移到這個專案的「執行」階段/.test(text(sp)) && !/未分階段/.test(text(sp)), text(sp))
  await click(sp?.querySelector('[data-if-cancel]'), 30)
  check('C 沒有執行期錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}


/* ------------------------------------------------------------------ */
/* E 自訂選單觸發的刪除：錨點是打開選單的那顆                              */
/* ------------------------------------------------------------------ */
{
  const k = await mount()
  const { one, all, click, db, r, win } = k
  // jsdom 沒有排版：替每個元素給一個位置，讓錨點的選擇與擺放可以量（關掉的浮層裡＝0 大小）。
  const R = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON() {} })
  const proto = win.Element.prototype as unknown as { getBoundingClientRect(this: Element): unknown }
  const baseRect = proto.getBoundingClientRect
  ;(win as unknown as { innerWidth: number; innerHeight: number }).innerWidth = 1440
  ;(win as unknown as { innerWidth: number; innerHeight: number }).innerHeight = 900
  let chevronRect = R(1250, 500, 24, 24)
  proto.getBoundingClientRect = function (this: Element) {
    if (this === r.root.ownerDocument.documentElement) return R(0, 0, 1440, 900)
    if (this.closest('[inert], [hidden]')) return R(0, 0, 0, 0)
    // assert-change: Owner #72 第 49 輪 帳本列尾的 ⌄ 換成全站動作選單的 ⋯（同一個位置、同一個錨點規則）
    if (this.matches('.fb-more [data-ui-more]')) return chevronRect
    return R(100, 100, 60, 20)
  }
  r.workbench.navigate('money', 0)
  await tick(40)
  await click(one('[data-cf-tree] [data-cf-node="ledger"]'), 60)
  const pickRow = async () => {
    for (const row of all('table[data-fb-ledger] tr[data-tx]')) {
      // assert-change: Owner #72 第 49 輪 選單是全站同一份（.gs-pop.ui-menu），刪除那一項照舊找「刪除」
      await click(row.querySelector('.fb-more [data-ui-more]'), 30)
      const del = all('.gs-pop.ui-menu .ui-mi').find((b) => /刪除/.test(text(b)))
      if (del) return { row, del }
      k.win.document.dispatchEvent(new k.win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      ;(one('#fbPopWrap') as HTMLElement | null)?.click()
      await tick(20)
    }
    return null
  }
  const hit = await pickRow()
  // assert-change: Owner #72 第 49 輪 帳本列尾選單改成全站動作選單
  check('（帳本有可以刪的交易，選單是全站動作選單）', !!hit && !!one('.gs-pop.ui-menu'))
  const id = hit?.row.getAttribute('data-tx') || ''
  await click(hit?.del, 60)
  const pop = one('.gs-pop.if-confirm')
  const px = parseFloat(pop?.style.left || 'NaN'), py = parseFloat(pop?.style.top || 'NaN')
  check('E 帳本 ⌄ → 刪除：出現貼著的確認浮層，不是置中彈窗', !!pop && !one('#modalWrap.on'), { pop: !!pop, modal: !!one('#modalWrap.on') })
  check('E 浮層不在左上角 (8,8)', !(px === 8 && py === 8), [px, py])
  check('E 浮層貼著打開選單的那顆 ⌄：上下距離 ≤ 160px、左右在按鈕附近（≤ 360px）', Math.abs(py - (chevronRect.bottom + 6)) <= 160 && Math.abs(px - chevronRect.left) <= 360, { px, py, anchor: chevronRect })
  check('E 浮層不蓋住 ⌄', !(py < chevronRect.bottom && py + 140 > chevronRect.top) || py + 140 <= chevronRect.top, [py])
  await click(pop?.querySelector('[data-if-ok]'), 60)
  check('E 確認後那一筆交易刪掉（只刪那一筆）', !!id && !(db().txns || []).some((t) => t.id === id))
  check('E 刪除有「復原」（自動產生或模組自己的）', !!one('#toasts button.undo'), text(one('#toasts')))
  // 按鈕在視窗下緣：浮層改放上面，仍貼著
  chevronRect = R(1250, 860, 24, 24)
  const hit2 = await pickRow()
  if (hit2) {
    await click(hit2.del, 60)
    const p2 = one('.gs-pop.if-confirm')
    const y2 = parseFloat(p2?.style.top || 'NaN')
    check('E 按鈕在視窗下緣：浮層放在按鈕上方、不出視窗', !!p2 && y2 < chevronRect.top && y2 >= 8 && chevronRect.top - y2 <= 300, [y2])
    await click(p2?.querySelector('[data-if-cancel]'), 30)
  }
  proto.getBoundingClientRect = baseRect
  check('E 沒有執行期錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
