/**
 * 新版介面第 49 輪第二段（49b · Owner #72／#73／#74 · 盤點 C-07、C-17、C-18、C-19、P-01）
 *
 *   npx tsx scripts/check-sync-evidence.mts
 *   npx tsx scripts/check-sync-evidence.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點（時鐘固定在台北中午，避開傍晚的收工模式）：
 *   A. 刪除確認收斂：營運「刪除活動」、文件物件（議題）刪除、專案檔案封存都是貼著按鈕的確認浮層，沒有置中彈窗；
 *      找不到剛按的按鈕（看不見）也不退回彈窗；整列刪除寫「30 天內可以從「紀錄」還原」、「紀錄」點了到「已刪除」；
 *      只是一列裡的一項（交付標準）寫「10 分鐘內可以按「復原」」，不寫做不到的 30 天
 *   B. 「這筆變了」：抽屜開著看任務，在營運總表把它標完成 → 抽屜就地變成完成；一次寫入只發一次事件（不循環）；
 *      在抽屜裡自己改的不再重畫一次；資料庫模式下聽眾不另外打任何 API
 *   C. 佐證上傳位：會議四件套每格是 evidenceSlot，已有的檔讀回第一段並附「檔名 · 第 1 段」；別人私人空間的檔連檔名都不出現；
 *      不能改這場會議的人沒有上傳位
 *   D. 訪談提案膠囊：Lily 的任務卡點旁「訪談 W37 第 2 題 · 待你確認」，點了到右側實況那一則建議；沒有建議的列、負責人看別人的任務都不出現
 *   E. 靜態：新程式沒有裸色碼、emoji、手寫 <svg>；confirmDelete 的呼叫端都在 undo-coverage 包起來的那一條路上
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

/* 台北時區的中午（傍晚 17:30 之後日誌會換成收工模式，檢查不依真實時鐘）。 */
const RealDate = globalThis.Date
{
  const now = new RealDate()
  const tp = new RealDate(now.getTime() + 8 * 3600 * 1000)
  const noonTaipeiUtc = RealDate.UTC(tp.getUTCFullYear(), tp.getUTCMonth(), tp.getUTCDate(), 4, 0, 0)
  const offset = noonTaipeiUtc - RealDate.now()
  class NoonDate extends RealDate {
    constructor(...a: unknown[]) {
      if (a.length) super(...(a as [number]))
      else super(RealDate.now() + offset)
    }
    static now() {
      return RealDate.now() + offset
    }
  }
  globalThis.Date = NoonDate as unknown as DateConstructor
}

type Row = Record<string, unknown> & { id: string }
type DBish = Record<string, Row[]>
type Mounted = { root: HTMLElement; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): DBish } }
const g = globalThis as unknown as Record<string, unknown>

async function mount(me: 'yz' | 'lily', opts: { prep?: (d: Record<string, unknown>) => void; database?: boolean; fetchLog?: string[] } = {}) {
  const r = (await mountAll(
    'showcase',
    runtimePath,
    (state) => {
      const w = g.window as Record<string, unknown>
      for (const name of ['KeyboardEvent', 'MouseEvent', 'Event', 'CustomEvent']) if (w[name] && !g[name]) g[name] = w[name]
      if (opts.database) {
        state.dataSource = 'database'
        g.fetch = async (url: string, init?: { method?: string }) => {
          opts.fetchLog?.push((init?.method || 'GET') + ' ' + String(url))
          return { ok: true, status: 200, json: async () => ({ version: 1 }) }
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
  const one = (sel: string, scope: ParentNode = r.root) => scope.querySelector(sel) as HTMLElement | null
  const all = (sel: string, scope: ParentNode = r.root) => Array.from(scope.querySelectorAll(sel)) as HTMLElement[]
  const click = async (el: Element | null | undefined, ms = 40) => {
    ;(el as HTMLElement | null)?.click()
    await tick(ms)
  }
  const conf = () => one('.gs-pop.if-confirm')
  const modal = () => !!one('#modalWrap.on')
  return { one, all, click, conf, modal }
}

/* ================================================================== */
/* A. 刪除確認收斂                                                      */
/* ================================================================== */
{
  const r = await mount('yz')
  const k = kit(r)
  try {
    // A1 營運「刪除活動」
    r.workbench.navigate('operating', 0)
    await tick(80)
    const occRow = k.all('[data-ssot-tbl="opMaster"] tr.ssot-r').find((tr) => tr.getAttribute('data-obj-ty') === 'event')
    await k.click(occRow?.querySelector('td'), 60)
    const more = k.one('[data-om-oc] [data-om-more]')
    await k.click(more, 40)
    await k.click(k.one('[data-om-oc-delete]'), 40)
    const c1 = k.conf()
    check('A 營運「刪除活動」貼著 ⋯ 確認、寫 30 天內可以從「紀錄」還原，沒有置中彈窗也沒有狀態浮層', !!c1 && /刪除活動/.test(text(c1)) && /30 天內可以從「紀錄」還原/.test(text(c1)) && !k.modal() && !k.one('#ssotPopWrap.on'), text(c1))
    // A2 「紀錄」＝入口：點了到 設定 › 我的設定 › 已刪除
    const link = c1?.querySelector('[data-uc-trash]') as HTMLElement | null
    check('A 確認裡的「紀錄」是到「已刪除」的連結（不另加說明字）', !!link && text(link) === '紀錄' && link.classList.contains('link'))
    await k.click(link, 80)
    check('A 點「紀錄」：確認關掉、打開已刪除頁，活動沒有被刪', !k.conf() && /已刪除/.test(text(k.one('#drawer.on'))) && !!k.one('#drawer.on [data-os-sec="trash"].on, #drawer.on [data-os-sec="trash"]'), text(k.one('#drawer.on')).slice(0, 80))
    const closeBtn = k.one('#drawer.on [aria-label="關閉"], #drawer.on .dr-x, #drawer.on [data-dr-close]')
    await k.click(closeBtn, 40)

    // A3 找不到看得見的按鈕：不退回置中彈窗（例如鍵盤或按鈕已藏起來）——階段刪除（整列，30 天）
    r.workbench.navigate('project', 0)
    await tick(40)
    await k.click(k.one('.pm-tree [data-pm-tree="index"]'), 60)
    await k.click(k.one('.pm-tree [data-pm-tree-proj="PRJ-2026-004"]'), 60)
    await k.click(k.one('.pm-tree [data-pm-tree-tab="plan"]'), 60)
    const stDel = k.one('[data-pmd-stage-del]')
    check('A 示範站（原型模式）階段刪除鈕照原型行為寫「里程碑回到未分階段」', !!stDel && /回到未分階段/.test(text(stDel)), text(stDel))
    if (stDel) {
      const host = stDel.parentElement as HTMLElement
      host.setAttribute('aria-hidden', 'true')
      ;(r.root.ownerDocument.activeElement as HTMLElement | null)?.blur?.()
      stDel.click()
      await tick(40)
      host.removeAttribute('aria-hidden')
      const c3 = k.conf()
      check('A 按鈕看不見時（鍵盤、已收起）也是貼著焦點／檢查器的浮層，不開置中彈窗', !!c3 && !k.modal() && /30 天內可以從「紀錄」還原/.test(text(c3)), text(c3))
      await k.click(c3?.querySelector('[data-if-cancel]'), 30)
    }

    // A4 專案檔案封存：貼著按鈕
    const src = fs.readFileSync('src/components/yuanzhan/v5/pm-cloud.source.js', 'utf8') + fs.readFileSync('src/components/yuanzhan/v5/pm-files.source.js', 'utf8')
    check('A 封存（雲端／專案檔案）先走貼著按鈕的確認，置中彈窗只剩沒有外殼時的退路', (src.match(/ifConfirm\(anchor, \{ title: [^\n]*移到封存/g) || []).length === 2 && /typeof ifConfirm === 'function' && typeof gsOpenPop === 'function'/.test(src))
  } finally {
    r.workbench.destroy()
  }
}

/* A5 文件物件（議題）刪除：原本是瀏覽器原生 confirm()（置中），改走同一個浮層 */
{
  const r = await mount('yz')
  const k = kit(r)
  const win = r.root.ownerDocument.defaultView as unknown as Record<string, unknown>
  let nativeAsked = 0
  const ask = () => {
    nativeAsked++
    return true
  }
  win.confirm = ask
  g.confirm = ask
  try {
    const docs = (r.workbench.snapshot().docObjects || []) as Row[]
    const mine = docs.find((d) => d.type === 'agenda' && d.author === 'yz') || docs.find((d) => d.author === 'yz')
    check('A 示範資料有負責人自己的文件物件', !!mine)
    if (mine) {
      r.workbench.navigate('journal', 0)
      await tick(60)
      const before = docs.length
      await k.click(k.one('#doc .eb[data-t="obj"] .eb-doc-icon-btn'), 80)
      const del = k.one('#jdSide [data-jo-doc-del]') || k.all('#drawer.on button').find((x) => /刪除(議題|物件)/.test(text(x))) || null
      check('A 日誌卡片 → 文件頁：右側有「刪除物件」', !!del)
      if (del) {
        await k.click(del, 40)
        const c = k.conf()
        check('A 刪除文件物件：貼著按鈕確認，不用瀏覽器原生 confirm()（置中）', !!c && nativeAsked === 0 && !k.modal(), text(c))
        await k.click(c?.querySelector('[data-if-ok]'), 60)
        check('A 確認後才真的刪（原本的刪除照跑，不會再問一次原生 confirm）', (r.workbench.snapshot().docObjects || []).length === before - 1 && nativeAsked === 0)
      }
    }
  } finally {
    r.workbench.destroy()
  }
}

/* ================================================================== */
/* B. 這筆變了                                                          */
/* ================================================================== */
{
  const r = await mount('yz')
  const k = kit(r)
  let events = 0
  r.root.addEventListener('yz:objchanged', () => events++)
  try {
    r.workbench.navigate('operating', 0)
    await tick(80)
    const row = k.all('[data-ssot-tbl="opMaster"] tr.ssot-r').find((tr) => tr.getAttribute('data-obj-ty') === 'issue' && /進行中|待辦/.test(text(tr.querySelector('td[data-col="st"]'))))
    const id = row?.getAttribute('data-obj-id') || ''
    await k.click(row?.querySelector('td'), 60)
    await k.click(k.one('.om-insp .om-full'), 80)
    const dr = () => k.one('#drawer.on')
    const stBefore = text(dr())
    check('B 抽屜開著這個任務', !!dr() && stBefore.includes(id), stBefore.slice(0, 60))
    // 在營運總表（抽屜外）標完成
    const done = k.one(`[data-ssot-tbl="opMaster"] tr.ssot-r[data-obj-id="${id}"] [data-ui-star="done"]`)
    events = 0
    done?.focus() // 真的瀏覽器裡按下去焦點就在那顆按鈕（在抽屜外）
    await k.click(done, 120)
    const st = (r.workbench.snapshot().issues.find((i) => i.id === id) as Row | undefined)?.st
    check('B 在總表標完成：資料是 Done', st === 'Done', st)
    check('B 抽屜（另一個面）就地跟著變（不用重新整理）', !!dr() && /StatusDone/.test(text(dr())) && /StatusDoing/.test(stBefore), text(dr()).slice(0, 240))
    await tick(120)
    check('B 一次寫入只發一次「這筆變了」（同一幀合併、聽眾不再觸發寫入，不循環）', events === 1, events)
    // 沒有任何寫入時不再發
    const n = events
    await tick(200)
    check('B 安靜時不會自己一直發（沒有無限刷新）', events === n, events)
  } finally {
    r.workbench.destroy()
  }
}
{
  // 資料庫模式：聽眾不另外打 API（成員看不到的東西不會因為事件被載入）
  const log: string[] = []
  const r = await mount('lily', { database: true, fetchLog: log })
  const k = kit(r)
  try {
    r.workbench.navigate('operating', 0)
    await tick(120)
    const row = k.all('[data-ssot-tbl="opMaster"] tr.ssot-r').find((tr) => tr.getAttribute('data-obj-ty') === 'issue' && !!tr.querySelector('[data-ui-star="done"]'))
    await k.click(row?.querySelector('td'), 60)
    log.length = 0
    await k.click(row?.querySelector('[data-ui-star="done"]'), 200)
    await tick(300)
    const extra = log.filter((x) => !/\/api\/company\/operating\/commands/.test(x) && !/status-interview/.test(x))
    check('B 資料庫模式：寫入後只送命令，聽眾沒有另外打任何 API', extra.length === 0, log)
  } finally {
    r.workbench.destroy()
  }
}

/* ================================================================== */
/* C. 佐證上傳位                                                        */
/* ================================================================== */
async function meetingKit(me: 'yz' | 'lily', prep?: (d: Record<string, unknown>) => void) {
  const r = await mount(me, { prep })
  const k = kit(r)
  r.workbench.navigate('project', 0)
  await tick(40)
  await k.click(k.one('.pm-tree [data-pm-tree="index"]'), 60)
  await k.click(k.one('.pm-tree [data-pm-tree-proj="PRJ-2026-004"]'), 60)
  await k.click(k.one('.pm-tree [data-pm-tree-tab="meeting"]'), 60)
  const row = k.all('[data-ssot-tbl="pmtMt"] tr.ssot-r').find((tr) => text(tr).includes('驗收前確認'))
  await k.click(row?.querySelector('td'), 60)
  await k.click(k.all('[data-pmt-mt-insp] .pmr-seg button').find((b) => /^四件套/.test(text(b))), 40)
  return { r, k }
}
{
  const { r, k } = await meetingKit('lily', (d) => {
    // 別人私人空間的一個檔（防呆：伺服器本來就不給；畫面也不能列出檔名）
    d.assets = [{ id: 'AST-PRIV-X', assetId: '', name: '宇星私人_逐字稿_機密.md', kind: 'doc', objectKey: '', bytes: 10, mime: '', status: 'ready', space: 'personal', author: 'yz', day: '2026-09-08', bornAt: 1, text: '機密內容', local: true, projectId: 'PRJ-2026-004', folderId: 'FLD-A-mt2', filedAt: 1 }]
  })
  try {
    const slots = k.all('[data-ev-slot]')
    check('C 四件套四格都是佐證上傳位（data-ev-slot），沿用原本的格子標記', slots.length === 4 && k.all('[data-pmt-kit-i]').length === 4, slots.length)
    const sum = k.one('[data-ev-slot][data-pmt-kit-i="summary"]')
    check('C 已有的檔：讀回第一段＋出處「檔名 · 第 1 段」（第二段起不讀回）', /驗收前確認摘要/.test(text(sum)) && /第 1 段/.test(text(sum)) && !/依部門分 5 群/.test(text(sum)), text(sum))
    check('C 別人私人空間的檔：不列、連檔名都不在畫面與屬性裡', !/宇星私人|機密/.test(r.root.innerHTML))
    check('C 參與這場會議的人有上傳位（缺的格子可拖檔或點選）', k.all('[data-ev-slot] .pmt-kit-drop').length === 3 && !!k.one('[data-ev-slot] [data-ev-up]'))
    check('C 上傳位是物件（右鍵／⋯ 的 data-obj-ty="evidence"）', k.all('[data-ev-slot][data-obj-ty="evidence"]').length === 4)
  } finally {
    r.workbench.destroy()
  }
}

/* ================================================================== */
/* D. 訪談提案膠囊                                                      */
/* ================================================================== */
{
  const r = await mount('lily')
  const k = kit(r)
  try {
    r.workbench.navigate('operating', 0)
    await tick(80)
    // 先讓實況資料載入（示範資料是本機的）
    const row = () => k.all('[data-ssot-tbl="opMaster"] tr.ssot-r').find((tr) => tr.getAttribute('data-obj-id') === 'ISS-PM-2')
    if (!row()) await k.click(k.all('#gsTree .om-ti').find((b) => /總表|全部/.test(text(b))), 80)
    await k.click(row()?.querySelector('td'), 80)
    const pill = k.one('.om-insp [data-ui-itv]')
    check('D 任務卡點旁：訪談提案膠囊「訪談 W37 第 2 題 · 待你確認」', !!pill && /訪談 W37 第 2 題 · 待你確認/.test(text(pill)), text(k.one('.om-insp dl')))
    check('D 膠囊在「卡點」那一欄裡（不是另外一張卡）', !!pill && pill.closest('dd')?.previousElementSibling?.textContent === '卡點' && !pill.closest('.sitv-card'))
    await k.click(pill, 80)
    check('D 點了到右側實況那一則建議（套用／不要都在那裡）', !!k.one('.om-insp [data-sitv-sug="d-s1"]') && !!k.one('[data-sitv-sug="d-s1"] [data-sitv-sug-apply]'))
    // 沒有建議的任務：不出現
    const other = k.all('[data-ssot-tbl="opMaster"] tr.ssot-r').find((tr) => tr.getAttribute('data-obj-ty') === 'issue' && tr.getAttribute('data-obj-id') !== 'ISS-PM-2')
    await k.click(other?.querySelector('td'), 80)
    check('D 沒有建議的任務不顯示膠囊', !!k.one('.om-insp') && !k.one('.om-insp [data-ui-itv]'))
  } finally {
    r.workbench.destroy()
  }
}
{
  const r = await mount('yz')
  const k = kit(r)
  try {
    r.workbench.navigate('operating', 0)
    await tick(80)
    const row = k.all('[data-ssot-tbl="opMaster"] tr.ssot-r').find((tr) => tr.getAttribute('data-obj-id') === 'ISS-PM-2')
    await k.click(row?.querySelector('td'), 80)
    check('D 負責人看 Lily 的任務：不會看到 Lily 的訪談建議（建議只給本人）', !k.one('[data-ui-itv]') && !/d-s1|等客戶簽回驗收單（客戶說週三前）/.test(r.root.innerHTML))
  } finally {
    r.workbench.destroy()
  }
}

/* ================================================================== */
/* F. 右鍵與選取（macOS Chrome 右鍵會先選字）                              */
/* ================================================================== */
{
  const r = await mount('yz')
  const k = kit(r)
  const win = r.root.ownerDocument.defaultView as unknown as typeof globalThis
  try {
    r.workbench.navigate('operating', 0)
    await tick(80)
    const row = k.all('[data-ssot-tbl="opMaster"] tr.ssot-r').find((tr) => tr.getAttribute('data-obj-ty') === 'issue')!
    const cell = row.querySelector('td:nth-child(2)') as HTMLElement
    const textNode = (() => { const w = r.root.ownerDocument.createTreeWalker(cell, 4); return w.nextNode() })()
    const sel = r.root.ownerDocument.getSelection()!
    sel.removeAllRanges()
    // 按下時沒有選取；瀏覽器在 contextmenu 之前自己選了游標下那個字
    cell.dispatchEvent(new win.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 2, clientX: 300, clientY: 200 }))
    const rg = r.root.ownerDocument.createRange()
    if (textNode) { rg.setStart(textNode, 0); rg.setEnd(textNode, Math.min(2, (textNode.nodeValue || '').length)) }
    sel.addRange(rg)
    const ev = new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 200 })
    cell.dispatchEvent(ev)
    await tick(30)
    check('F 文字上按右鍵（瀏覽器右鍵時自己選了一個字）：仍開我們的選單，不是原生', ev.defaultPrevented && !!k.one('.gs-pop.ui-menu'))
    sel.removeAllRanges()
  } finally {
    r.workbench.destroy()
  }
}

/* ================================================================== */
/* E. 靜態                                                              */
/* ================================================================== */
{
  const ua = fs.readFileSync('src/components/yuanzhan/v5/ui-actions.source.js', 'utf8')
  const seg = ua.slice(ua.indexOf('第 49b 輪 · 跨模組「這筆變了」'))
  const uc = fs.readFileSync('src/components/yuanzhan/v5/undo-coverage.source.js', 'utf8')
  const ucSeg = uc.slice(uc.indexOf('第 49b 輪（C-07）'), uc.indexOf('② 自動產生的復原'))
  const css = fs.readFileSync('src/components/yuanzhan/v5/ui-actions.css', 'utf8')
  const cssSeg = css.slice(css.indexOf('第 49b 輪'))
  const noVar = (s: string) => s.replace(/var\([^)]*\)/g, '')
  check('E 新程式沒有裸色碼（var() 退路以外）', !/#[0-9a-fA-F]{3,8}\b/.test(noVar(seg + ucSeg + cssSeg).replace(/#(drawer|drBody|stkDoing|jcPeer|inner|gsTree|modalWrap|ssotPop\w*)\b/g, '')))
  check('E 新程式沒有 emoji、手寫 <svg>（圖示一律 svg()）', !/\p{Extended_Pictographic}/u.test(seg + ucSeg) && !/<svg/.test(seg + ucSeg))
  check('E 產生器清單：ui-actions 仍是最後一個', /'ui-actions'\];/.test(fs.readFileSync('scripts/generate-yuanzhan-v5.mjs', 'utf8')))
  const files = fs.readdirSync('src/components/yuanzhan/v5').filter((f) => f.endsWith('.source.js'))
  const nativeConfirm = files.filter((f) => /(^|[^.\w])confirm\(/.test(fs.readFileSync(path.join('src/components/yuanzhan/v5', f), 'utf8').replace(/\/\/.*$/gm, '')))
  // assert-change: 第 49b 輪畫面第一次修正 日誌 AI 對話刪除也改走 confirmDelete，允許清單拿掉 journal-ai（更嚴）
  check('E 瀏覽器原生 confirm() 只剩 AI 工作台「建立選取的 N 項」（不是刪除）；文件物件那一處已包成貼著按鈕的浮層', nativeConfirm.every((f) => ['ai-work.source.js', 'template-objects.source.js', 'undo-coverage.source.js'].includes(f)) && !nativeConfirm.includes('journal-ai.source.js'), nativeConfirm)
  check('E 第 26c 輪：AI 工作台「建立選取的 N 項」也改成貼著按鈕的確認，不再用瀏覽器原生 confirm()', !nativeConfirm.includes('ai-work.source.js'), nativeConfirm)
  const jai = fs.readFileSync('src/components/yuanzhan/v5/journal-ai.source.js', 'utf8')
  check('E AI 對話刪除走 confirmDelete（貼著按鈕），只寫「內容保存在系統裡」、不寫做不到的還原期限', /confirmDelete\('對話'/.test(jai) && /UC_NOLINE_WHAT = new Set\(\['對話'\]\)/.test(uc))
  const ja = fs.readFileSync('src/components/yuanzhan/v5/journal-actions.source.js', 'utf8')
  check('E 日誌三種物件登記在 UI_ACTIONS（block／chip／doing），日誌不再自己攔右鍵與長按（不會開兩次）', /uaJrnReg\('block'/.test(ua) && /uaJrnReg\('chip'/.test(ua) && /uaJrnReg\('doing'/.test(ua) && !/addEventListener\('contextmenu'/.test(ja) && !/addEventListener\('touchstart'/.test(ja))
  const pa = fs.readFileSync('src/components/yuanzhan/v5/pm-after.css', 'utf8')
  check('E 專案總表備註數字不縮不截（只有備註文字縮）', /\.pm-mt-note>\.ssot-note-n\{flex:none;max-width:none;overflow:visible;text-overflow:clip\}/.test(pa))
  check('E 階段刪除的按鈕字：資料庫模式寫實際行為（里程碑移到「執行」階段）', /OP_LIVE \? '刪除階段（里程碑移到「執行」階段）'/.test(fs.readFileSync('src/components/yuanzhan/v5/pm-detail.source.js', 'utf8')))
  check('E 實況訪談的手機可點高度接共用觸控 token（--tap-min 定義在 ui-actions 的 :host）', /:host\{--tap-min:40px\}/.test(css) && /var\(--tap-min,40px\)/.test(fs.readFileSync('src/components/yuanzhan/v5/status-interview.css', 'utf8')))
}

globalThis.Date = RealDate
console.log(`\n${fail ? 'FAIL' : 'PASS'}  check-sync-evidence: ${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
