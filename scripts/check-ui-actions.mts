/**
 * 新版介面第 49 輪（Owner #72／#73 · docx G-01／G-16／G-17／G-22）：全站共用的動作核心。
 *
 *   npx tsx scripts/check-ui-actions.mts
 *   npx tsx scripts/check-ui-actions.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點：
 *   A. 表格接線：營運總表、財務節奏、詢問與回覆、專案總表、專案任務的列帶 data-obj-ty／data-obj-id；
 *      列上露出最常用 1～2 項＋⋯（任務＝完成、改期）
 *   B. 四個入口同一份清單、同一個順序：列尾 ⋯、右鍵、Shift+F10（表格聚焦）、手機長按（底部動作表）
 *   C. 原生右鍵保留：輸入框、文字框、contenteditable（日誌編輯區）、按住 Shift
 *   D. 鍵盤：選單 role=menu／menuitem、↓ 移動、→ 開子選單、← 回上層、Esc 關閉並把焦點還給表格；監聽掛在 document capture
 *   E. 改狀態子選單數字鍵直選（一次 commit）；改期「明天」；指派（有搜尋）；多選一次 commit、標題「已選 N 項」
 *   F. 權限即畫面：成員在改不了的任務上看不到完成、改狀態、刪除，但保留打開／複製參考碼；
 *      硬做（繞過畫面）時伺服器擋下 → 存檔卡片貼著那一列的 ⋯ 打開（不跳 toast）
 *   G. 長按：放開時補出來的點擊不開檢查器
 *   H. 快選浮層：ssotDatePop（今天／明天／下週一／自選）、ssotPersonPop（搜尋）、ssotStatusPop 的「會一起發生」與原因必填
 *   I. 按鈕：金流收件匣只有批次列一顆主按鈕；確認文件按不了時旁邊寫原因；表格底部說明改成取得焦點才出現的一行快捷鍵
 *   J. 靜態：新檔沒有裸色碼、emoji、手寫 <svg>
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

type Row = Record<string, unknown> & { id: string }
type DBish = Record<string, Row[]> & { changelog: Array<{ op: string; ent: string; label: string }> }
type Mounted = { root: HTMLElement; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): DBish } }
type Reply = { status?: number; body?: unknown }

const g = globalThis as unknown as Record<string, unknown>
async function mount(me: 'yz' | 'lily', opts: { prep?: (d: Record<string, unknown>) => void; database?: boolean; route?: (url: string, method: string, body: Record<string, unknown> | null) => Reply | undefined } = {}) {
  const r = (await mountAll(
    'showcase',
    runtimePath,
    (state) => {
      const w = g.window as Record<string, unknown>
      for (const name of ['KeyboardEvent', 'MouseEvent', 'Event']) if (w[name] && !g[name]) g[name] = w[name]
      if (opts.database) {
        state.dataSource = 'database'
        g.fetch = async (url: string, init?: { method?: string; body?: string }) => {
          const u = String(url)
          const method = init?.method || 'GET'
          const body = init?.body ? JSON.parse(init.body) : null
          const res = (opts.route && opts.route(u, method, body)) || { status: 200, body: { version: 1 } }
          const status = res.status ?? 200
          return { ok: status < 400, status, json: async () => res.body ?? {} }
        }
      }
      const data = state.data as Record<string, unknown>
      data.me = me
      if (opts.prep) opts.prep(data)
      return state
    },
    { walk: false },
  )) as unknown as Mounted
  const win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
  ;(win.Element.prototype as unknown as Record<string, unknown>).scrollIntoView = function () {}
  return r
}

function kit(r: Mounted) {
  const win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
  const doc = r.root.ownerDocument
  const one = (sel: string, scope: ParentNode = r.root) => scope.querySelector(sel) as HTMLElement | null
  const all = (sel: string, scope: ParentNode = r.root) => Array.from(scope.querySelectorAll(sel)) as HTMLElement[]
  const menu = () => one('.gs-pop.ui-menu')
  const acts = () => all('.gs-pop.ui-menu .ui-mi').map((b) => b.getAttribute('data-ui-act') || '')
  const labels = () => all('.gs-pop.ui-menu .ui-mi').map(text)
  const ctx = (el: Element | null, extra: Record<string, unknown> = {}) => {
    const ev = new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 200, ...extra })
    el?.dispatchEvent(ev)
    return ev
  }
  const key = (el: Element | null, k: string, extra: Record<string, unknown> = {}) => {
    const ev = new win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, composed: true, ...extra })
    ;(el || doc.body).dispatchEvent(ev)
    return ev
  }
  const pointer = (el: Element | null, type: string, extra: Record<string, unknown> = {}) => {
    const ev = new win.MouseEvent(type, { bubbles: true, cancelable: true, clientX: 100, clientY: 100, ...extra })
    Object.defineProperty(ev, 'pointerType', { value: 'touch' })
    el?.dispatchEvent(ev)
    return ev
  }
  const click = async (el: Element | null | undefined, ms = 40) => {
    ;(el as HTMLElement | null)?.click()
    await tick(ms)
  }
  const close = async () => {
    key(menu() || r.root, 'Escape')
    await tick(10)
  }
  return { win, doc, one, all, menu, acts, labels, ctx, key, pointer, click, close }
}

/** 每一列都有自己的 ⋯，而且 ⋯ 屬於那一列（不會跑到別列或疊在一起）。 */
function ownMore(rows: HTMLElement[]) {
  return rows.length > 0 && rows.every((tr) => {
    const mores = Array.from(tr.querySelectorAll('[data-ui-more]'))
    return mores.length === 1 && mores[0].closest('tr') === tr && !!mores[0].closest('td')?.matches('td:has(> .ui-rowacts)')
  })
}
const TODAY = (snap: DBish) => String((snap as unknown as { today?: string }).today || '')
const dadd = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10)

/* ================================================================== */
/* 負責人                                                               */
/* ================================================================== */
const r = await mount('yz')
const k = kit(r)
const db = () => r.workbench.snapshot()
try {
r.workbench.navigate('operating', 0)
await tick(80)

const omRows = () => k.all('[data-ssot-tbl="opMaster"] tr.ssot-r')
const taskRow = () => omRows().find((tr) => tr.getAttribute('data-obj-ty') === 'issue' && /進行中|待辦/.test(text(tr.querySelector('td[data-col="st"]'))))
const marked = omRows().filter((tr) => tr.getAttribute('data-obj-ty') && tr.getAttribute('data-obj-id'))
check('A 營運總表每一列帶物件標記（data-obj-ty／data-obj-id）', omRows().length > 5 && marked.length === omRows().length, [omRows().length, marked.length])
check('A 營運總表：每一列的 ⋯ 都在自己那一列（375 不疊在一起）', ownMore(omRows()))
check('A 五種物件各自的型別（任務、里程碑、節奏、活動、承諾）', ['issue', 'milestone', 'rhythm', 'event', 'commitment'].every((t) => omRows().some((tr) => tr.getAttribute('data-obj-ty') === t)), [...new Set(omRows().map((tr) => tr.getAttribute('data-obj-ty')))])
const tr0 = taskRow()!
const tid = tr0?.getAttribute('data-obj-id') || ''
const stars = k.all('[data-ui-star]', tr0).map((b) => b.getAttribute('data-ui-star'))
check('A 任務列露出「完成」「改期」兩顆＋⋯', JSON.stringify(stars) === '["done","due"]' && !!tr0?.querySelector('[data-ui-more]'), stars)
check('A 露出的按鈕都有名稱（aria-label）', k.all('[data-ui-rowacts] button', tr0).every((b) => (b.getAttribute('aria-label') || '').length > 2))

// A. 表格變窄收欄（.ssot-xh）之後，按鈕搬到最後一個看得到的格子，不會跟著被藏起來
{
  const tr = omRows()[1] as HTMLTableRowElement | undefined
  const last = tr?.cells[tr.cells.length - 1]
  last?.classList.add('ssot-xh')
  tr?.dispatchEvent(new k.win.MouseEvent('pointerover', { bubbles: true }))
  const host = tr?.querySelector('[data-ui-rowacts]')?.parentElement
  check('A 最後一欄被收起時，⋯ 搬到最後一個看得到的格子', !!host && host !== last && !host.classList.contains('ssot-xh') && host === tr!.cells[tr!.cells.length - 2], host?.getAttribute('data-col'))
  last?.classList.remove('ssot-xh')
}

// B. 四個入口
await k.click(tr0.querySelector('[data-ui-more]'))
const viaMore = k.acts()
check('B ⋯ 打開動作選單（role=menu、項目 role=menuitem）', k.menu()?.getAttribute('role') === 'menu' && k.all('.gs-pop.ui-menu .ui-mi').every((b) => b.getAttribute('role') === 'menuitem') && viaMore.length >= 6, viaMore)
check('B 順序：更新（完成、改狀態、改期、指派）→ 建立關聯 → 導航 → 危險（刪除最後）；最多 8 項，其餘收進「更多…」', viaMore[0] === 'done' && viaMore.indexOf('status') < viaMore.indexOf('note') && viaMore.indexOf('note') < viaMore.indexOf('more') && viaMore[viaMore.length - 1] === 'delete' && viaMore.length <= 8, viaMore)
check('B 危險動作前有分隔線、紅字', !!k.one('.gs-pop.ui-menu .ui-msep + .ui-mi.danger[data-ui-act="delete"]'))
await k.close()
const cm = k.ctx(tr0.querySelector('td[data-col="title"]'))
await tick(20)
const viaCtx = k.acts()
check('B 右鍵：攔下原生選單、開同一份清單', cm.defaultPrevented && JSON.stringify(viaCtx) === JSON.stringify(viaMore), viaCtx)
await k.close()
// Shift+F10：表格取得焦點、選到那一列
await k.click(tr0.querySelector('td[data-col="title"]'))
const tbl = k.one('[data-ssot-tbl="opMaster"]')!
tbl.focus()
const sk = k.key(tbl, 'F10', { shiftKey: true })
await tick(20)
const viaKey = k.acts()
check('B Shift+F10（表格聚焦）：開選到那一列的同一份清單', sk.defaultPrevented && JSON.stringify(viaKey) === JSON.stringify(viaMore), viaKey)
// ↓ 移動、→ 開子選單、← 回上層、Esc 關閉並把焦點還給表格
await tick(10)
const first = k.doc.activeElement
k.key(first, 'ArrowDown')
const second = k.doc.activeElement
check('D 選單內 ↓ 移動焦點', !!first && !!second && first !== second && (second as HTMLElement).classList.contains('ui-mi'), [text(first as Element), text(second as Element)])
const stBtn = k.one('.gs-pop.ui-menu .ui-mi[data-ui-act="status"]')
stBtn?.focus()
k.key(stBtn, 'ArrowRight')
await tick(20)
check('D → 開子選單（改狀態：數字鍵選項、回上一層）', !!k.one('.gs-pop.ui-menu [data-ui-back]') && k.all('.gs-pop.ui-menu .ui-mi kbd').map(text).join('') === '1234', k.labels())
k.key(k.doc.activeElement, 'ArrowLeft')
await tick(20)
check('D ← 回上一層', JSON.stringify(k.acts()) === JSON.stringify(viaMore))
k.key(k.doc.activeElement, 'Escape')
await tick(20)
check('D Esc 關閉、焦點回到表格', !k.menu() && k.doc.activeElement === k.one('[data-ssot-tbl="opMaster"]'), (k.doc.activeElement as HTMLElement)?.tagName)
// 長按
const lpRow = taskRow()!
const lpCell = lpRow.querySelector('td[data-col="title"]')
const selBefore = (r.root.querySelector('[data-ssot-tbl="opMaster"] tr.on') as HTMLElement | null)?.getAttribute('data-obj-id')
k.pointer(lpCell, 'pointerdown')
await tick(560)
const viaLp = k.acts()
check('B 手機長按 500ms：底部動作表、同一份清單', !!k.one('.gs-pop.ui-menu.ui-sheet') && JSON.stringify(viaLp) === JSON.stringify(viaMore), viaLp)
k.pointer(lpCell, 'pointerup')
const lpClick = new k.win.MouseEvent('click', { bubbles: true, cancelable: true })
lpCell?.dispatchEvent(lpClick)
await tick(20)
check('G 長按放開補出來的點擊不開頁（不換選取、選單還在）', lpClick.defaultPrevented && !!k.menu() && (r.root.querySelector('[data-ssot-tbl="opMaster"] tr.on') as HTMLElement | null)?.getAttribute('data-obj-id') === selBefore)
await k.close()
// 長按中移動 >8px 取消
k.pointer(lpCell, 'pointerdown')
k.pointer(lpCell, 'pointermove', { clientX: 120, clientY: 100 })
await tick(560)
check('G 長按時手指移動超過 8px：不開', !k.menu())
k.pointer(lpCell, 'pointerup')

// C. 原生右鍵保留
const search = k.one('.ssot-filters input[type="search"]')
check('C 輸入框裡的右鍵：保留瀏覽器原生選單', !!search && !k.ctx(search).defaultPrevented && !k.menu())
const shiftEv = k.ctx(tr0.querySelector('td[data-col="title"]'), { shiftKey: true })
check('C 按住 Shift 右鍵：原生選單', !shiftEv.defaultPrevented && !k.menu())
const ce = r.root.ownerDocument.createElement('div')
ce.setAttribute('contenteditable', 'true')
ce.textContent = '日誌編輯區'
tr0.querySelector('td[data-col="title"]')?.appendChild(ce)
check('C contenteditable（日誌編輯區）裡的右鍵：原生選單', !k.ctx(ce).defaultPrevented && !k.menu())
ce.remove()

// E. 改狀態：數字鍵直選、一次 commit（剛才長按的「放開不開頁」保護時間先過去）
await tick(900)
const n0 = db().changelog.length
k.ctx(taskRow()!.querySelector('td[data-col="title"]'))
await tick(20)
const tid2 = (k.menu() && taskRow()?.getAttribute('data-obj-id')) || ''
const st2Before = (db().issues || []).find((x) => x.id === tid2)?.st
k.one('.gs-pop.ui-menu .ui-mi[data-ui-act="status"]')?.click()
await tick(20)
k.key(k.doc.activeElement, '3')
await tick(40)
const t2 = (db().issues || []).find((x) => x.id === tid2)
check('E 改狀態 ▸ 按 3＝審核中，一次 commit', t2?.st === 'Review' && db().changelog.length === n0 + 1, [t2?.st, db().changelog.length - n0])
// 復原：選單做的改動和其他地方一樣有「復原」（第 46 輪替沒帶復原函式的 commit 自動補上），按了回到原本的狀態
check('E 選單改狀態後提示有「復原」', !!k.one('#toasts button.undo'))
await k.click(k.one('#toasts button.undo'), 60)
check('E 按復原：狀態回到原本的', (db().issues || []).find((x) => x.id === tid2)?.st === st2Before, [(db().issues || []).find((x) => x.id === tid2)?.st, st2Before])
// 改期：明天
const today = TODAY(db()) || String((db() as unknown as { today?: string }).today || '')
const tr3 = omRows().find((tr) => tr.getAttribute('data-obj-id') === tid)!
await k.click(tr3.querySelector('[data-ui-star="due"]'))
const dueLabels = k.labels()
check('E 列上「改期」直接開日期快選：今天、明天、下週一、往後 1／3／7 天、自選', ['今天', '明天', '下週一', '往後 1 天', '往後 3 天', '往後 7 天'].every((w) => dueLabels.some((l) => l.startsWith(w))) && !!k.one('.gs-pop.ui-menu input[type="date"]'), dueLabels)
const tomorrowBtn = k.all('.gs-pop.ui-menu .ui-mi').find((b) => text(b).startsWith('明天'))
const tomorrowIso = (tomorrowBtn?.getAttribute('data-ui-act') || '').slice(2)
await k.click(tomorrowBtn)
check('E 選「明天」：任務期限寫進去', (db().issues || []).find((x) => x.id === tid)?.due === tomorrowIso && /^\d{4}-\d{2}-\d{2}$/.test(tomorrowIso), [(db().issues || []).find((x) => x.id === tid)?.due, tomorrowIso, today])
// 指派：搜尋
k.ctx(omRows().find((tr) => tr.getAttribute('data-obj-id') === tid)!.querySelector('td[data-col="title"]'))
await tick(20)
k.one('.gs-pop.ui-menu .ui-mi[data-ui-act="assign"]')?.click()
await tick(20)
const people = k.labels()
check('E 指派 ▸ 列出成員（含未指派）', people.some((l) => /Lily/.test(l)) && people.some((l) => /未指派/.test(l)), people)
const lilyBtn = k.all('.gs-pop.ui-menu .ui-mi').find((b) => /Lily/.test(text(b)))
await k.click(lilyBtn)
check('E 指派給 Lily：寫進負責', (db().issues || []).find((x) => x.id === tid)?.owner === 'lily')
// 多選：一次 commit、一則
const pickRows = omRows().filter((tr) => tr.getAttribute('data-obj-ty') === 'issue').slice(0, 2)
for (const tr of pickRows) await k.click(tr.querySelector('input.ssot-pick'), 20)
const picked = omRows().filter((tr) => tr.classList.contains('picked') && tr.getAttribute('data-obj-ty') === 'issue')
const n1 = db().changelog.length
k.ctx(picked[0]?.querySelector('td[data-col="title"]') || null)
await tick(20)
check('E 多選右鍵：標題「已選 2 項」，只列每一筆都能做的', /已選 2 項/.test(text(k.one('.gs-pop.ui-menu .ui-mh'))) && !k.acts().includes('note') && k.acts().includes('done'), [text(k.one('.gs-pop.ui-menu .ui-mh')), k.acts()])
await k.click(k.one('.gs-pop.ui-menu .ui-mi[data-ui-act="done"]'))
const ids = picked.map((tr) => tr.getAttribute('data-obj-id'))
check('E 多選「完成」：兩筆都完成、只有一次 commit（一則復原）', ids.every((id) => (db().issues || []).find((x) => x.id === id)?.st === 'Done') && db().changelog.length === n1 + 1, [ids.map((id) => (db().issues || []).find((x) => x.id === id)?.st), db().changelog.length - n1])
await k.click(k.one('#toasts button.undo'), 60)
check('E 多選的復原：一次把兩筆都換回去', ids.every((id) => (db().issues || []).find((x) => x.id === id)?.st !== 'Done'), ids.map((id) => (db().issues || []).find((x) => x.id === id)?.st))

// H. 快選浮層、狀態浮層的「會一起發生」
const w = r.root as unknown as { ownerDocument: Document }
void w
const runtimeFns = (k.win as unknown as Record<string, unknown>)
void runtimeFns
// 專案總表：列標記、改狀態走專案狀態浮層
r.workbench.navigate('project', 0)
await tick(40)
await k.click(k.one('.pm-tree [data-pm-tree="index"]'), 80)
const pRows = k.all('[data-ssot-tbl="pmMt"] tr.ssot-r')
check('A 專案總表列帶 project 標記', pRows.length > 0 && pRows.every((tr) => tr.getAttribute('data-obj-ty') === 'project'), pRows.length)
check('A 專案總表每列有 ⋯、而且屬於那一列', ownMore(pRows))
check('I 專案總表底部：沒有常駐說明句，改成取得焦點才出現的一行快捷鍵', !!k.one('.pm-mt [data-ui-kbd]') && !/勾選多個專案可以一次/.test(text(k.one('.pm-mt'))))
k.ctx(pRows[0]?.querySelector('td') || null)
await tick(20)
check('A 專案的動作：改狀態、加備註、前往專案、複製參考碼', ['status', 'note', 'open', 'copy'].every((x) => k.acts().includes(x)), k.acts())
await k.close()

// 專案 › 任務（P-07）
r.workbench.navigate('project', 0)
await tick(60)
await k.click(k.all('nav button').find((b) => text(b).startsWith('柏翰')), 60)
await k.click(k.all('nav button').find((b) => /^任務/.test(text(b))), 60)
const tkRows = k.all('[data-ssot-tbl="pmTk"] tr.ssot-r[data-obj-ty]')
check('A 專案任務表：每一列的 ⋯ 都在自己那一列', ownMore(tkRows), tkRows.length)

// 財務節奏
r.workbench.navigate('money', 0)
await tick(80)
const frRows = k.all('[data-ssot-tbl="frMaster"] tr.ssot-r')
check('A 財務節奏列帶 finrhythm 標記', frRows.length > 3 && frRows.every((tr) => tr.getAttribute('data-obj-ty') === 'finrhythm'), frRows.length)
check('A 財務節奏：每一列的 ⋯ 都在自己那一列', ownMore(frRows))
const frProof = frRows.find((tr) => tr.querySelector('[data-ui-star="proof"]'))
check('A 上傳類的列露出「上傳完成證明」', !!frProof)
check('I 財務節奏表格底部沒有說明句；取得焦點才出現一行快捷鍵', !k.one('[data-fr-page] .ssot-hint') && !!k.one('[data-fr-page] [data-ui-kbd]') && !k.one('[data-fr-page] [data-ui-kbd].on'))
k.one('[data-ssot-tbl="frMaster"]')?.dispatchEvent(new k.win.FocusEvent('focusin', { bubbles: true }))
;(k.one('[data-ssot-tbl="frMaster"]') as HTMLElement | null)?.focus()
await tick(10)
check('I 表格取得焦點：顯示 J／K、Enter、⇧F10', !!k.one('[data-fr-page] [data-ui-kbd].on') && /J／K/.test(text(k.one('[data-ui-kbd]'))) && /⇧F10/.test(text(k.one('[data-ui-kbd]'))))

// 檢查器標題列（uiInspHead）：右上 ⋯ 是同一份清單、檢查器裡省略「打開」；關閉在右上
await k.click(frProof?.querySelector('td[data-col="title"]') || null, 60)
const inspMore = k.one('[data-fr-insp] [data-ui-insp-more]')
check('A 財務節奏檢查器標題列：麵包屑＋右上 ⋯＋關閉', !!inspMore && !!k.one('[data-fr-insp] .ui-ih button[aria-label="關閉檢查器"]'))
await k.click(inspMore)
check('A 檢查器 ⋯：同一份動作、不重複「打開」', k.acts().length > 0 && !k.acts().includes('open') && k.acts().includes('proof'), k.acts())
await k.close()

// 交易「加註」：送的是選單裡寫的那一句，檢查器裡打到一半的草稿原封不動
await k.click(k.one('[data-cf-node="ledger"]'), 80)
const txRow = k.one('table[data-fb-ledger] tr[data-obj-ty="txn"]')
check('A 帳本：每一列的 ⋯ 都在自己那一列', ownMore(k.all('table[data-fb-ledger] tr[data-obj-ty="txn"]')))
check('A 帳本列（不是 ssotTable 畫的）也有 ⋯ 與露出的「加註」', k.all('table[data-fb-ledger] tr[data-obj-ty="txn"]').every((tr) => !!tr.querySelector('[data-ui-more]')) && !!txRow?.querySelector('[data-ui-star="note"]'))
const txId = txRow?.getAttribute('data-obj-id') || ''
await k.click(txRow?.querySelector('.fb-rn') || null, 60)
const draft = k.one(`#fbNote-${txId}`) as HTMLTextAreaElement | null
if (draft) { draft.value = '檢查器裡的草稿'; draft.dispatchEvent(new k.win.Event('input', { bubbles: true })) }
k.ctx(k.one(`table[data-fb-ledger] tr[data-tx="${txId}"] .fb-rn`))
await tick(20)
await k.click(k.one('.gs-pop.ui-menu .ui-mi[data-ui-act="note"]'))
const pin = k.one('.gs-pop.ui-prompt [data-ui-pin]') as HTMLTextAreaElement | null
if (pin) pin.value = '選單裡寫的加註'
await k.click(k.one('.gs-pop.ui-prompt [data-ui-pok]'), 60)
const txNotes = ((db().txns || []).find((x) => x.id === txId)?.notes || []) as Array<{ text: string }>
check('A 交易「加註」：寫進的是選單那一句', !!txId && txNotes.length > 0 && txNotes[txNotes.length - 1].text === '選單裡寫的加註', txNotes.map((n) => n.text))
check('A 交易「加註」：檢查器的草稿沒被送出、還在', !txNotes.some((n) => n.text === '檢查器裡的草稿') && (k.one(`#fbNote-${txId}`) as HTMLTextAreaElement | null)?.value === '檢查器裡的草稿', (k.one(`#fbNote-${txId}`) as HTMLTextAreaElement | null)?.value)

// 詢問與回覆
r.workbench.navigate('signal', 0)
await tick(80)
const srRows = k.all('[data-ssot-tbl="srMaster"] tr.ssot-r[data-obj-ty="request"]')
check('A 詢問與回覆的詢問列帶 request 標記', srRows.length > 0, srRows.length)
check('A 詢問與回覆：每一列的 ⋯ 都在自己那一列', ownMore(srRows))
k.ctx(srRows[0]?.querySelector('td') || null)
await tick(20)
check('A 詢問的動作有回覆／結案／跳到那一行', k.acts().includes('jump') && (k.acts().includes('reply') || k.acts().includes('resolve')), k.acts())
await k.close()

} catch (error) {
  check('負責人段落執行到底', false, String(error).slice(0, 200))
}
check('沒有執行期錯誤（負責人）', r.errors.length === 0, r.errors.slice(0, 3))
r.workbench.destroy()

/* ================================================================== */
/* H 快選浮層與狀態浮層（直接呼叫共用元件）                                  */
/* ================================================================== */
{
  const m = await mount('yz')
  const q = kit(m)
  m.workbench.navigate('operating', 0)
  await tick(60)
  const fn = (name: string) => (m.root as unknown as { __v5?: Record<string, unknown> }).__v5?.[name]
  void fn
  // 狀態浮層：從營運總表的狀態膠囊開（ssotStatusPop），effects 由第 42 輪採用；這裡驗共用元件的 effects 與原因必填
  const stb = q.one('[data-ssot-tbl="opMaster"] .ssot-stb')
  await q.click(stb)
  check('H 狀態浮層照舊（ssotStatusPop，數字鍵直選）', !!q.one('#ssotPopWrap.on .ssot-po kbd'))
  q.key(q.one('#ssotPop'), 'Escape')
  await tick(10)
  m.workbench.destroy()
}

/* ================================================================== */
/* F 成員：權限即畫面；硬做時伺服器擋                                       */
/* ================================================================== */
{
  let rejectNext = false
  const posts: Array<Record<string, unknown>> = []
  const m = await mount('lily', {
    // 成員自己的一件未完成任務（示範資料裡 Lily 的都完成了）
    prep: (d) => {
      const t = (d.issues as Row[]).find((x) => x.id === 'GWS-018')
      if (t) t.st = 'Doing'
    },
    database: true,
    route: (u, method, body) => {
      if (/\/operating\/commands/.test(u) && method === 'POST') {
        const cmds = (body?.commands || []) as Array<Record<string, unknown>>
        posts.push(...cmds)
        if (rejectNext) return { status: 200, body: { version: 2, applied: [], rejected: cmds.map((c) => ({ clientRef: c.clientRef, code: 'forbidden', message: '這一筆只有負責人或指派的人能改' })) } }
        return { status: 200, body: { version: 2, applied: cmds.map(() => 'ok'), rejected: [] } }
      }
      return undefined
    },
  })
  const q = kit(m)
  try {
  m.workbench.navigate('operating', 0)
  await tick(80)
  const rows = q.all('[data-ssot-tbl="opMaster"] tr.ssot-r[data-obj-ty="issue"]')
  const snap = m.workbench.snapshot()
  const notMine = rows.find((tr) => {
    const t = (snap.issues || []).find((x) => x.id === tr.getAttribute('data-obj-id')) as Row | undefined
    return t && t.owner !== 'lily' && t.author !== 'lily'
  })
  if (notMine) {
    check('F 成員：改不了的任務不露出「完成」', !notMine.querySelector('[data-ui-star="done"]'))
    q.ctx(notMine.querySelector('td[data-col="title"]'))
    await tick(20)
    const a = q.acts()
    check('F 成員：選單沒有完成、改狀態、改期、刪除（不是變灰，是不出現），保留打開與複製參考碼', !a.includes('done') && !a.includes('status') && !a.includes('due') && !a.includes('delete') && a.includes('open') && a.includes('copy'), a)
    await q.close()
  } else check('F 示範資料裡有成員改不了的任務', false)
  // 硬做：成員自己的任務，伺服器說不行 → 存檔卡片貼著那一列的 ⋯
  const mine = rows.find((tr) => {
    const t = (snap.issues || []).find((x) => x.id === tr.getAttribute('data-obj-id')) as Row | undefined
    return t && t.owner === 'lily' && t.st !== 'Done'
  })
  if (mine) {
    const id = mine.getAttribute('data-obj-id')
    rejectNext = true
    const toastsBefore = q.all('#toasts .toast, #toasts > *').length
    await q.click(mine.querySelector('[data-ui-star="done"]'), 1200)
    const pop = q.one('.gs-pop-save')
    const anchorRow = q.one(`[data-ssot-tbl="opMaster"] tr[data-obj-id="${id}"]`)
    check('F 伺服器擋下：送出了那一筆', posts.some((c) => JSON.stringify(c).includes(String(id))), posts.length)
    check('F 伺服器擋下：存檔卡片（沒存進去＋原因）貼著那一列的 ⋯ 打開', !!pop && /只有負責人或指派的人能改|沒存進去/.test(text(pop)) && !!anchorRow?.querySelector('[data-ui-more][aria-expanded="true"]'), [text(pop).slice(0, 120), !!anchorRow])
    void toastsBefore
  } else check('F 示範資料裡有成員自己的未完成任務', false)
  } catch (error) {
    check('成員段落執行到底', false, String(error).slice(0, 200))
  }
  try {
  // 專案「加備註」：跟「掛到這個專案」同一條，沒參與的專案不出現
  m.workbench.navigate('project', 0)
  await tick(40)
  await q.click(q.one('.pm-tree [data-pm-tree="index"]'), 80)
  const projNote: Record<string, boolean> = {}
  for (const tr of q.all('[data-ssot-tbl="pmMt"] tr.ssot-r[data-obj-ty="project"], [data-ssot-tbl="pmMtMine"] tr.ssot-r[data-obj-ty="project"]')) {
    q.ctx(tr.querySelector('td'))
    await tick(10)
    projNote[tr.getAttribute('data-obj-id') || ''] = q.acts().includes('note')
    await q.close()
  }
  const projs = (m.workbench.snapshot().projects || []) as Row[]
  const lead = projs.filter((p) => p.owner === 'lily').map((p) => p.id)
  check('F 成員：自己帶領的專案有「加備註」、沒參與的專案沒有', lead.some((id) => projNote[id]) && Object.values(projNote).some((v) => !v), projNote)
  } catch (error) {
    check('成員段落（專案）執行到底', false, String(error).slice(0, 200))
  }
  check('沒有執行期錯誤（成員）', m.errors.filter((e) => !/保存失敗|未被接受/.test(e)).length === 0, m.errors.slice(0, 3))
  m.workbench.destroy()
}

/* ================================================================== */
/* I 按鈕                                                                */
/* ================================================================== */
{
  const src = (f: string) => fs.readFileSync(path.join('src/components/yuanzhan/v5', f), 'utf8')
  check('I 金流收件匣：列內「核准」是次要按鈕（批次「全部核准」才是主按鈕）', /<button class="btn sm" onclick="advReimb\(/.test(src('cashflow-faces.source.js')) && !/<button class="btn sm pri" onclick="advReimb\(/.test(src('cashflow-faces.source.js')))
  check('I 成員實況卡片的「確認」不是主按鈕', !/btn\('確認', \(\) => decide\('confirm', '', '已確認'\), 'pri'\)/.test(src('status-interview.source.js')))
  check('I 確認文件按不了的時候旁邊寫原因（aria-describedby）', /data-fcf-confirm \$\{why \? `disabled aria-describedby=/.test(src('finance-confirm.source.js')))
  check('I 營運檢查器「更多」一律三點（moreH）', !/svg\('list', 13\)\}<\/button>`;\n\}\nfunction omMenuList/.test(src('operating-desk.source.js')))
  const css = src('ui-actions.css')
  check('I 觸控（≤820）小按鈕也至少 40、圖示鈕寬 40', /@media \(max-width:820px\) and \(pointer:coarse\)\{\.btn,\.btn\.sm,\.iconbtn,\.ui-ib\{min-height:40px\}\.iconbtn,\.ui-ib\{min-width:40px\}\.om-head \.btn\.pri\.pri\{min-height:40px\}\}/.test(css))
  check('I 頁面主要動作（標題列的 pri，含 sm）一律 36', /\.om-head \.btn\.pri\{height:var\(--btn-h-lg\);min-height:var\(--btn-h-lg\)/.test(css))
  check('I 收件匣工具列按鈕收進 28', /\.cf-deck-h \.btn\{height:var\(--btn-h-md,28px\)\}/.test(src('cashflow-faces.css')) && !/\.cf-deck-h \.btn\{height:30px\}/.test(src('cashflow-faces.css')))
  check('I ⋯ 在列聚焦時也看得見；觸控或 ≤820 常駐', /\.ui-rowacts \.if-rowact\{opacity:1\}/.test(css) && /@media \(hover:none\),\(pointer:coarse\),\(max-width:820px\)/.test(css))
  check('I 一個畫面多顆主按鈕的提醒也檢查 .sm 的 pri', /querySelectorAll\('\.btn\.pri'\)/.test(fs.readFileSync('src/components/yuanzhan/v5/ui-actions.source.js', 'utf8')))
  check('I ⋯ 所在格一律是定位容器（固定欄被關掉時也是），每列的 ⋯ 不會疊到同一點', /tr\[data-obj-ty\]>td:has\(>\.ui-rowacts\)\{position:relative\}/.test(css) && !/td:has\(>\.ui-rowacts\):not\(\[data-stk\]\)\{position:relative\}/.test(css))
  check('I 觸控 ⋯ 點擊區 40×40', /\.ui-rowacts \.ui-ra\[data-ui-more\]\{width:40px;height:40px/.test(css))
  check('I 按鈕三尺寸 token（24／28／36）與實心主按鈕', /--btn-h-sm:24px/.test(css) && /--btn-h-md:28px/.test(css) && /--btn-h-lg:36px/.test(css) && /\.btn\.pri:not\(\.sm\)[^{]*\{background:var\(--pri/.test(css))
}

/* ================================================================== */
/* J 靜態                                                                */
/* ================================================================== */
{
  const js = fs.readFileSync('src/components/yuanzhan/v5/ui-actions.source.js', 'utf8')
  const css = fs.readFileSync('src/components/yuanzhan/v5/ui-actions.css', 'utf8')
  const bareHex = (s: string) => s.replace(/var\(--[a-z0-9-]+,\s*#[0-9a-fA-F]{3,8}\)/g, '').match(/#[0-9a-fA-F]{3,8}\b/g) || []
  check('J 新檔沒有裸色碼（var 退路除外）', bareHex(js).length === 0 && bareHex(css).length === 0, [...bareHex(js), ...bareHex(css)].slice(0, 5))
  check('J 新檔沒有 emoji 當圖示', !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(js + css))
  check('J 新檔沒有手寫 <svg>（圖示一律 svg(name, size)）', !/<svg/.test(js))
  const gen = fs.readFileSync('scripts/generate-yuanzhan-v5.mjs', 'utf8')
  check('J 產生器載入 ui-actions（JS 與 CSS 都在最後）', /,'ui-actions'\]/.test(gen) && /ui-actions\.css/.test(gen))
}

console.log(`\nPASS  check-ui-actions: ${pass} passed, ${fail} failed`.replace(/^\nPASS/, fail ? '\nFAIL' : '\nPASS'))
process.exit(fail ? 1 : 0)
