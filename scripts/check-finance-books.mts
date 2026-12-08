/**
 * 新版介面第 13 輪（PLN-077 · docx 第 7 章 F-06～F-12，並補第 5 輪 F-01／F-02 的 after 對照）：
 * 金流的左樹、規則浮層、報帳進度、憑證庫、帳本、交易檢查器、貼上預覽、待歸帳。
 *
 *   npx tsx scripts/check-finance-books.mts
 *   npx tsx scripts/check-finance-books.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點（database 模式的載入路徑；最後一段用 showcase 示範資料）：
 *   A. 左樹：節奏／收單／帳務／洞察各帶計數；舊的面切換器收起來；資料描述 root.__navTree.money() 可導覽
 *   B. 成員：樹只有收單與洞察（我的報帳、我的憑證、我的專案、我的薪資）；帳本不在 DOM；別人的收件不在 DOM
 *   C. 財務節奏：「編輯規則」是小選單；點一條規則＝貼在那一列的浮層（不是右側面板）；檢查器頂端「檢查器｜AI」
 *   D. 報帳進度：還沒付清（不含自己代墊）、四顆點、勾選「標記已付（N 筆）」一次寫入；退回補件寫原因 → 成員收件匣看得到 → 重送沿用同一筆
 *   E. 憑證庫：缺憑證列在最上面＋上傳；篩選；右側預覽（上傳者、種類、對到交易、月份、看這筆交易）
 *   F. 帳本：固定列號、公式列只算本列、已勾稽金額鎖定並說明、篩選、勾選批次改類別（清單選、已結帳月份不能勾）
 *   G. 交易檢查器：檢查器／勾稽／紀錄／AI；加註只新增並綁在原本那一筆（換列再回來草稿還在）；解除勾稽要確認
 *   H. 貼上預覽：可新增／要修／被擋（已結帳月份）；類別浮層修正；一次新增（一個 changelog）；超過 150 列不收
 *   I. 新增一列：Enter 長出新列，類別沿用上一列
 *   J. 待歸帳：最上面一組、列號「新」、類別浮層附「建議（上月同店家）」、確認入帳 N 筆、全部
 *   K. 示範資料：showcase 看得到 after 圖上的內容（待歸帳、退回、加註、公式、8 月已結帳）
 */
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'

import type { YuanzhanSeat } from '../src/lib/auth/yuanzhan-actor'
import { operatingToday } from '../src/lib/ui-data/yuanzhan/v5-state'

const args = process.argv.slice(2)
const at = args.indexOf('--runtime')
const runtimePath = at >= 0 ? pathToFileURL(path.resolve(args[at + 1])).href : '../src/components/yuanzhan/v5/runtime.js'

const M = operatingToday().slice(0, 7)
const PREV = (() => { const [y, m] = M.split('-').map(Number); const t = new Date(Date.UTC(y, m - 2, 1)); return t.getUTCFullYear() + '-' + String(t.getUTCMonth() + 1).padStart(2, '0') })()
const d = (day: number, m = M) => `${m}-${String(day).padStart(2, '0')}`

let pass = 0
let fail = 0
function check(label: string, ok: unknown, detail?: unknown) {
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === undefined ? '' : '   → ' + JSON.stringify(detail).slice(0, 300)}`)
}
const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))
const flat = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()

let dom!: JSDOM
function installGlobals(next: JSDOM) {
  dom = next
  const g = globalThis as unknown as Record<string, unknown>
  g.window = next.window
  g.document = next.window.document
  try { Object.defineProperty(g, 'navigator', { value: next.window.navigator, configurable: true }) } catch { /* 唯讀 */ }
  const win = next.window as unknown as Record<string, unknown>
  for (const key of ['Node', 'Element', 'HTMLElement', 'CustomEvent', 'Event', 'MutationObserver', 'AbortController', 'AbortSignal', 'CSS', 'DOMParser', 'XMLSerializer', 'File', 'FileReader', 'Blob', 'KeyboardEvent']) {
    if (win[key]) g[key] = win[key]
  }
  const css = g.CSS as { escape?: (v: string) => string } | undefined
  if (!css || !css.escape) g.CSS = { escape: (v: string) => String(v).replace(/[^a-zA-Z0-9_-]/g, (c) => '\\' + c) }
  g.getComputedStyle = next.window.getComputedStyle
  g.requestAnimationFrame = (fn: () => void) => setTimeout(fn, 0)
  g.cancelAnimationFrame = (id: number) => clearTimeout(id)
  g.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
  g.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} }
  ;(next.window.Element.prototype as unknown as Record<string, unknown>).scrollIntoView = function () {}
  win.matchMedia = (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })
  g.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ version: 0, applied: [], rejected: [] }) })
}

const OWNER: YuanzhanSeat = { email: 'owner@example.test', actor: 'yz', role: 'owner', canSwitchActor: false }
const MEMBER: YuanzhanSeat = { email: 'member@example.test', actor: 'lily', role: 'member', canSwitchActor: false }
type Row = Record<string, unknown>

async function mount(seat: YuanzhanSeat, store: Record<string, unknown> | null) {
  installGlobals(new JSDOM('<!doctype html><html><body></body></html>'))
  const { createV5State } = await import('../src/lib/ui-data/yuanzhan/v5-state')
  const mod = await import(runtimePath)
  const mountV5 = mod.mountV5 as (root: unknown, state: unknown) => { destroy(): void; navigate(wb: string, tab?: number): void; snapshot(): Record<string, Row[]> }
  const state = store
    ? createV5State('empty', seat, null, 'database', { dayLogs: [], todayIssues: [], lineComments: [], journalComments: [], journalPeer: {}, txns: [], bank: [], periods: [], reimb: [], intake: [], ...store })
    : createV5State('showcase', seat)
  const root = dom.window.document.createElement('div')
  root.className = 'v5-root'
  dom.window.document.body.appendChild(root)
  const wb = mountV5(root, JSON.parse(JSON.stringify(state)))
  await tick()
  const all = (sel: string, scope: ParentNode = root) => [...scope.querySelectorAll(sel)] as HTMLElement[]
  const m = {
    root,
    wb,
    db: () => wb.snapshot(),
    one: (sel: string) => root.querySelector(sel) as HTMLElement | null,
    all,
    text: (sel = '#inner') => flat(root.querySelector(sel)),
    button: (label: string | RegExp, scope = '') => all(`${scope} button`).find((b) => (typeof label === 'string' ? flat(b).includes(label) : label.test(flat(b)))) || null,
    click: async (el: Element | null | undefined, ms = 10) => { (el as HTMLElement | null)?.click(); await tick(ms) },
    node: async (key: string) => { (root.querySelector(`[data-cf-tree] [data-cf-node="${key}"]`) as HTMLElement | null)?.click(); await tick(20) },
    money: async () => { wb.navigate('money', 0); await tick(20) },
    setVal: (el: Element | null | undefined, v: string, ev = 'input') => { if (!el) return; (el as HTMLInputElement).value = v; el.dispatchEvent(new dom.window.Event(ev, { bubbles: true })) },
    key: (el: Element | null | undefined, key: string) => el?.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true })),
    txn: (id: string) => (wb.snapshot().txns || []).find((t) => t.id === id) as Row | undefined,
  }
  return m
}

const txn = (id: string, day: number, t: string, amt: number, extra: Row = {}, m = M) =>
  ({ id, d: d(day, m), t, p: '公司層級', cat: amt > 0 ? '收入' : '工具', amt, pass: false, v: ['發票'], files: [], note: '', ...extra })
const bank = (id: string, day: number, t: string, amt: number, mm = '') => ({ id, d: d(day), t, amt, m: mm })

const PROJECTS = [{ id: 'PRJ-B01', t: '柏翰 · Google Workspace 導入', client: '示範', owner: 'lily', status: '進行中', rate: 10, cap: 20, budget: 90000, start: d(1), delivery: [] }]
const ISSUES = [{ id: 'B-1', t: 'Lily 的工作', p: 'PRJ-B01', owner: 'lily', st: '進行中', due: d(20), size: 'S', prio: '中' }]

function store(): Record<string, unknown> {
  return {
    projects: PROJECTS,
    issues: ISSUES,
    txns: [
      txn('T1', 2, '雲端主機 Supabase', -4200, { cat: '工具', files: [{ name: 'Supabase 帳單.pdf', type: 'application/pdf', bytes: 58368, at: d(2) + ' 09:10', by: 'yz' }] }),
      txn('T2', 5, '外包 UI 設計', -28000, { p: 'PRJ-B01', cat: '外包', formula: '=-2*14000', files: [{ name: '外包 UI 驗收.jpg', type: 'image/jpeg', bytes: 421888, at: d(5) + ' 14:20', by: 'lily' }] }),
      txn('T3', 8, '柏翰 服務收入', 120000, { p: 'PRJ-B01', cat: '收入' }),
      txn('T4', 9, 'cowork 咖啡', -260, { cat: '場地', v: [] }),
      txn('T5', 8, 'Meta 廣告（代付）', -60000, { p: 'PRJ-B01', cat: '媒體', pass: true }),
      txn('T8', 15, '外包 文案', -18000, { cat: '外包', notes: [{ at: d(20, PREV) + ' 10:30', by: 'yz', text: '記帳士詢問：這筆是文案外包第一期。' }] }, PREV),
      txn('T9', 26, 'cowork 場地費', -1680, { cat: '場地', v: ['收據'] }, PREV),
    ],
    bank: [bank('BK2', 5, '匯出 王設計', -28000, 'T2'), bank('BK3', 8, '匯入 柏翰', 120000), bank('BK9', 9, '跨行 cowork', -260)],
    periods: [{ id: PREV, st: 'closed', by: 'yz', at: 1, checklist: [], log: [{ action: 'close', by: 'yz', at: d(8) }], findings: [], snapshots: [], mailing: {}, vat: {}, reports: [] }],
    reimb: [
      { id: 'R1', who: 'lily', t: 'cowork 場地費 ×4', amt: 1840, st: '已送', d: d(9), steps: { sent: { at: d(9) + ' 10:15', by: 'lily' } } },
      { id: 'R2', who: 'lily', t: '訪談交通費', amt: 640, st: '已核', d: d(5), steps: { sent: { at: d(5) + ' 18:20', by: 'lily' }, approved: { at: d(8) + ' 09:30', by: 'yz' } } },
      { id: 'R3', who: 'yz', t: 'Figma 年費', amt: 4320, st: '已核', d: d(12) },
      { id: 'R4', who: 'lily', t: 'Notion 團隊方案', amt: 1260, st: '已核', d: d(10) },
      { id: 'R5', who: 'lily', t: '印刷 名片', amt: 1260, st: '已付', d: d(3, PREV) },
    ],
    intake: [
      { id: 'I1', who: 'lily', t: 'cowork 場地費 ×4', amt: 1840, d: d(9), p: '公司層級', st: 'unfiled', file: { name: 'cowork 收據.jpg', type: 'image/jpeg', bytes: 182272, at: d(9) + ' 10:12', by: 'lily' }, reimb: 'R1', txn: '' },
      { id: 'I2', who: 'lily', t: 'cowork 場地費 ×2', amt: 920, d: d(11), p: '公司層級', st: 'unfiled', file: { name: 'cowork 9-11 收據.jpg', type: 'image/jpeg', bytes: 176128, at: d(11) + ' 17:20', by: 'lily' }, reimb: 'R4', txn: '' },
      { id: 'I3', who: 'lily', t: '訪談交通費', amt: 640, d: d(5), p: 'PRJ-B01', st: 'unfiled', file: null, reimb: 'R2', txn: '' },
      { id: 'I4', who: 'yz', t: '負責人自己的單', amt: 500, d: d(10), p: '', st: 'draft', file: null, reimb: '', txn: '' },
    ],
  }
}

async function main() {
  /* ── A. 左樹（負責人）＋ C. 財務節奏 ─────────────────────────────── */
  {
    const m = await mount(OWNER, store())
    await m.money()
    const groups = m.all('[data-cf-tree] [data-cf-group]').map((g) => flat(g))
    check('A 金流有左樹：節奏／收單／帳務／洞察', groups.join('|') === '節奏|收單|帳務|洞察', groups)
    check('A 舊的四顆膠囊與第二列分頁收起來（#tabs.cf-hide）', !!m.one('#tabs.cf-hide'))
    check('A 樹上的計數：帳本＝待歸帳筆數、報帳進度＝等你核准', flat(m.one('[data-cf-node="ledger"] em')) === '2' && flat(m.one('[data-cf-node="mine"] em')) === '1', [flat(m.one('[data-cf-node="ledger"]')), flat(m.one('[data-cf-node="mine"]'))])
    check('A 負責人落點是財務節奏、樹上那一格是選取狀態', m.one('[data-cf-node="rhythm"]')?.classList.contains('on') && !!m.one('[data-fr-page]'))
    const model = (m.root as unknown as { __navTree?: { money?: () => Array<{ id: string; items: Array<{ key: string; label: string; go: () => void }> }> } }).__navTree?.money?.()
    check('A 左樹是資料描述（root.__navTree.money）：第 24 輪的全域左樹可以直接接', Array.isArray(model) && model.length === 4 && model[1].items.map((i) => i.label).join('、') === '收件匣、報帳進度、憑證庫', model && model.map((g) => g.id))
    model?.[2].items.find((i) => i.key === 'ledger')?.go()
    await tick(20)
    check('A 資料描述的 go() 會導到那一頁', !!m.one('[data-fb-page="ledger"]'))

    // C. 規則：小選單＋貼在列上的浮層
    await m.node('rhythm')
    await m.click(m.button(/^編輯規則$/, '[data-fr-page] .fr-acts'), 20)
    check('C 「編輯規則」是一張小選單（所有規則），不是右側面板', m.all('#fbPop .fr-rule').length >= 10 && !m.one('[data-fr-page].open'), m.all('#fbPop .fr-rule').length)
    check('C 規則名稱不帶空括號', !m.all('#fbPop .fr-rule span').some((s) => /（）|\(\)/.test(flat(s))), m.all('#fbPop .fr-rule span').map((s) => flat(s)).slice(0, 4))
    await m.click(m.all('#fbPop .fr-rule').find((b) => /寄 紙本憑證/.test(flat(b))), 20)
    const pop = m.one('.fb-rpop')
    check('C 點一條規則＝浮層（頻率、期限、怎麼完成、負責、提醒＋取消／儲存）', !!pop && !!pop.querySelector('[data-fr-rule="FR-mail"]') && /頻率/.test(flat(pop)) && /提醒/.test(flat(pop)) && !!m.button('儲存', '.fb-rpop') && !!m.button('取消', '.fb-rpop'), flat(pop).slice(0, 80))
    check('C 浮層貼在那一列（不是右側面板）', !!pop && /\|/.test(pop.getAttribute('data-fb-anchor') || '') && !m.one('[data-fr-page].open'), pop?.getAttribute('data-fb-anchor'))
    check('C 浮層標題不留空括號', !/（）/.test(flat(m.one('.fb-rpop h4'))), flat(m.one('.fb-rpop h4')))
    await m.click(m.button('取消', '.fb-rpop'))
    check('C 取消就關掉浮層', !m.one('.fb-rpop'))
    // F-02：點上傳類（401／銀行對帳單）→ 右側檢查器頂端「檢查器｜AI」
    const up = m.all('[data-ssot-tbl="frMaster"] tr[data-ssot-key]').find((tr) => /銀行對帳單|401/.test(flat(tr)))
    await m.click(up, 20)
    check('C 檢查器頂端是「檢查器｜AI」兩段', !!m.one('[data-fr-insp] [data-fb-seg="frSide:ai"]') && !!m.one('[data-fr-insp] [data-fb-seg="frSide:insp"]'))
    await m.click(m.one('[data-fr-insp] [data-fb-seg="frSide:ai"]'), 20)
    check('C AI 分段：負責人＝金流助理、不釘不分享，給月結助理入口', m.one('[data-fr-insp] [data-aii-state="fin-owner"]') !== null && /不釘/.test(m.text('[data-fr-insp]')) && !!m.button(/月結助理/, '[data-fr-insp]'), m.text('[data-fr-insp]').slice(0, 80))
    await m.click(m.one('[data-fr-insp] [data-fb-seg="frSide:insp"]'), 10)
    m.wb.destroy()
  }

  /* ── D. 報帳進度 ─────────────────────────────── */
  {
    const m = await mount(OWNER, store())
    await m.money()
    await m.node('mine')
    check('D 標題是「還沒付清 N 筆，共 X」，不含自己代墊', /還沒付清 3 筆，共 3,740/.test(m.text('[data-fb-page="reimb"] .om-title')), m.text('[data-fb-page="reimb"] .om-title'))
    check('D 進度欄四顆點、卡在寫清楚等誰', m.all('[data-fb-r="R1"] .fb-track i').length === 4 && /等你核准/.test(m.text('[data-fb-r="R1"]')) && /自己 · 待付款/.test(m.text('[data-fb-r="R3"]')), m.text('[data-fb-r="R3"]'))
    check('D 只有「已核」可以勾（等核准的不能直接付）', !m.one('[data-fb-r="R1"] input.ssot-pick') && !!m.one('[data-fb-r="R2"] input.ssot-pick'))
    await m.click(m.one('[data-fb-r="R2"] input.ssot-pick'))
    await m.click(m.one('[data-fb-r="R4"] input.ssot-pick'))
    check('D 勾選後批次列「標記已付（2 筆）」', /標記已付（2 筆）/.test(m.text('[data-fb-bulk]')), m.text('[data-fb-bulk]'))
    const cl0 = (m.db().changelog || []).length
    await m.click(m.button('標記已付', '[data-fb-bulk]'))
    const r2 = (m.db().reimb || []).find((r) => r.id === 'R2') as Row, r4 = (m.db().reimb || []).find((r) => r.id === 'R4') as Row
    check('D 兩筆一次標記已付（一個 changelog），留下誰、何時', r2?.st === '已付' && r4?.st === '已付' && !!(r2.steps as Row)?.paid && (m.db().changelog || []).length === cl0 + 1, [r2?.st, r4?.st, r2?.steps])
    check('D 原本的步驟紀錄沒被清掉', !!((r2.steps as Row)?.approved), r2?.steps)
    // 退回補件
    await m.click(m.one('[data-fb-r="R1"]'))
    check('D 右側狀態軸：每一步誰、何時，正在等的那步標藍', !!m.one('[data-fb-insp="R1"] .fb-tn.now') && /Lily 拍照交件/.test(m.text('[data-fb-insp="R1"]')) && /等你核准/.test(m.text('[data-fb-insp="R1"] .fb-tn.now')), m.text('[data-fb-insp="R1"] [data-fb-trail]'))
    await m.click(m.button('退回補件', '[data-fb-insp="R1"]'))
    await m.click(m.button(/^退回$/, '[data-fb-insp="R1"]'))
    check('D 沒寫原因不能退回', ((m.db().reimb || []).find((r) => r.id === 'R1') as Row)?.st === '已送')
    m.setVal(m.one('#fbBackWhy'), '收據金額看不清楚，請重拍')
    await m.click(m.button(/^退回$/, '[data-fb-insp="R1"]'))
    const r1 = (m.db().reimb || []).find((r) => r.id === 'R1') as Row
    const i1 = (m.db().intake || []).find((x) => x.id === 'I1') as Row
    check('D 退回補件：報帳回到待送、原因存著、收件回到對方的收件匣', r1?.st === '待送' && ((r1.steps as Row)?.returned as Row)?.why === '收據金額看不清楚，請重拍' && i1?.st === 'draft', [r1, i1?.st])
    const snap = m.db()
    m.wb.destroy()

    // 成員：收件匣看到退回原因；重送沿用同一筆報帳
    const mm = await mount(MEMBER, { ...store(), reimb: snap.reimb, intake: snap.intake })
    await mm.money()
    check('D 成員在收件匣看到退回原因', /退回補件 · 戴宇星：收據金額看不清楚，請重拍/.test(mm.text('[data-fc-card="I1"]')), mm.text('.fc-card').slice(0, 100))
    check('D 退回時記下當時金額', (((snap.reimb || []).find((r) => r.id === 'R1') as Row)?.steps as Row & { returned?: Row })?.returned?.amt === 1840)
    mm.setVal(mm.one('#fcAmt-I1'), '1900')
    await mm.click(mm.button('確認，下一張', '[data-fc-card="I1"]'))
    const rr = (mm.db().reimb || []).filter((r) => r.t === 'cowork 場地費 ×4') as Row[]
    check('D 重送沿用同一筆報帳（不另開一張），退回紀錄留著', rr.length === 1 && rr[0].id === 'R1' && rr[0].st === '已送' && !!((rr[0].steps as Row)?.returned), rr)
    const st1 = (rr[0]?.steps || {}) as { returned?: Row; sent?: Row }
    check('D 金額歷史可追：退回時 1,840、重送 1,900 兩筆都在', st1.returned?.amt === 1840 && st1.sent?.amt === 1900 && rr[0]?.amt === 1900, st1)
    const cl = ((mm.db().changelog || [])[0] || {}) as { eff?: string[] }
    check('D 命令紀錄第一句帶前後值（1,840 → 1,900）', /1,840 → 1,900/.test(String((cl.eff || [])[0] || '')), cl.eff)
    const snap2 = mm.db()
    mm.wb.destroy()
    const mo = await mount(OWNER, { ...store(), reimb: snap2.reimb, intake: snap2.intake })
    await mo.money()
    await mo.node('mine')
    await mo.click(mo.one('[data-fb-r="R1"]'))
    check('D 負責人在檢查器看到金額歷程「1,840 → 1,900」與每一筆（送出／退回補件／重送）', /金額歷程 1,840 → 1,900/.test(mo.text('[data-fb-amthist]')) && /退回補件 1,840/.test(mo.text('[data-fb-amthist]')) && /重送 1,900/.test(mo.text('[data-fb-amthist]')), mo.text('[data-fb-insp="R1"]').slice(0, 200))
    // 第二次退回補件：歷程只追加，可以無限次「退回 → 重送」
    await mo.click(mo.button('退回補件', '[data-fb-insp="R1"]'))
    mo.setVal(mo.one('#fbBackWhy'), '第二張收據也要附')
    await mo.click(mo.button(/^退回$/, '[data-fb-insp="R1"]'))
    const r1b = (mo.db().reimb || []).find((r) => r.id === 'R1') as Row
    const lg = (((r1b?.steps as Row)?.log || []) as Row[])
    check('D 同一筆可以第二次退回補件；歷程追加、前面的都還在', r1b?.st === '待送' && lg.filter((e) => e.act === 'returned').length === 2 && lg.filter((e) => e.act === 'sent').length === 1 && lg[0].act === 'returned' && lg[0].amt === 1840 && lg.at(-1)?.amt === 1900, lg)
    mo.wb.destroy()
  }

  /* ── B. 成員視角 ─────────────────────────────── */
  {
    const m = await mount(MEMBER, store())
    await m.money()
    const groups = m.all('[data-cf-tree] [data-cf-group]').map((g) => flat(g))
    const nodes = m.all('[data-cf-tree] [data-cf-node]').map((b) => flat(b).replace(/\d+$/, ''))
    check('B 成員的樹只有收單與洞察', groups.join('|') === '收單|洞察', groups)
    check('B 成員的節點：收件匣、我的報帳、我的憑證、我的專案、我的薪資', nodes.join('、') === '收件匣、我的報帳、我的憑證、我的專案、我的薪資', nodes)
    // V06：頁面選單（子分頁、麵包屑下拉都讀它）跟左樹同一個詞——成員不會一邊「我的憑證」一邊「憑證庫」
    const subs = m.all('#tabs .cf-subtabs .tab').map((b) => flat(b))
    check('B 成員的頁面選單跟左樹同一個詞（收件匣、我的報帳、我的憑證；沒有「憑證庫」）', subs.join('、') === '收件匣、我的報帳、我的憑證' && !/憑證庫/.test(m.text('#tabs')), subs)
    check('B 成員的 DOM 沒有帳本、對帳、月結的入口', !m.one('[data-cf-node="ledger"]') && !m.one('[data-cf-node="recon"]') && !m.one('[data-cf-node="close"]') && !m.one('table[data-fb-ledger]'))
    check('B 別人的收件（負責人自己的單）不在 DOM', !/負責人自己的單/.test(m.root.innerHTML))
    check('B 成員落點是收件匣，底部「我最近送出的」只列自己的', !!m.one('[data-fb-sent]') && /cowork 場地費 ×4/.test(m.text('[data-fb-sent]')) && !/Figma/.test(m.text('[data-fb-sent]')), m.text('[data-fb-sent]').slice(0, 80))
    check('B 送出的單的進度：等宇星核准／已核准 · 待付款', /等宇星核准/.test(m.text('[data-fb-sent]')) && /已核准 · 待付款/.test(m.text('[data-fb-sent]')), m.text('[data-fb-sent]'))
    await m.node('vault')
    check('B 成員的憑證庫只看到自己的、沒有「缺憑證」（那是帳本的事）', !m.one('[data-fb-miss]') && !/雲端主機/.test(m.text('[data-fb-page="vault"]')), m.text('[data-fb-page="vault"]').slice(0, 80))
    // 收起來的舊面切換器仍在 DOM（指令面板、舊連結走它）：從那裡硬切到帳務面
    await m.click(m.one('#tabs [data-cf-face="books"]'), 20)
    check('B 深連結進帳本仍是邊界說明，不畫帳本', /帳務由負責人處理/.test(m.text()) && !m.one('table[data-fb-ledger]'))
    m.wb.destroy()
  }

  /* ── E. 憑證庫 ─────────────────────────────── */
  {
    const m = await mount(OWNER, store())
    await m.money()
    await m.node('vault')
    check('E 標題：本月 N 份憑證，缺 M 份', /本月 \d+ 份憑證，缺 \d+ 份/.test(m.text('[data-fb-page="vault"] .om-title')), m.text('[data-fb-page="vault"] .om-title'))
    check('E 缺憑證列在最上面，有「上傳」', !!m.one('[data-fb-miss="T4"]') && !!m.button('上傳', '[data-fb-miss="T4"]'), m.text('[data-fb-page="vault"]').slice(0, 120))
    check('E 篩選：全部／缺憑證／待歸帳／已入帳／紙本待寄', ['全部', '缺憑證', '待歸帳', '已入帳', '紙本待寄'].every((k) => !!m.button(k, '[data-fb-page="vault"] .ssot-filters')))
    await m.click(m.button('待歸帳', '[data-fb-page="vault"] .ssot-filters'))
    check('E 篩選「待歸帳」只剩收件匣的收據', m.all('[data-fb-v]').length === 2 && m.all('[data-fb-v]').every((b) => /待歸帳/.test(flat(b))), m.all('[data-fb-v]').map((b) => flat(b)))
    await m.click(m.button('全部', '[data-fb-page="vault"] .ssot-filters'))
    await m.click(m.one('[data-fb-v="T2-0"]'))
    const pv = m.text('[data-fb-vprev]')
    check('E 右側預覽：上傳者、種類、對到的交易、月份、大小', /上傳/.test(pv) && /Lily/.test(pv) && /種類/.test(pv) && /外包 UI 設計/.test(pv) && /未結帳/.test(pv) && /412 KB/.test(pv), pv.slice(0, 160))
    await m.click(m.button('看這筆交易', '[data-fb-vprev]'), 20)
    check('E 「看這筆交易」跳到帳本並打開那一列的檢查器', !!m.one('[data-fb-tinsp="T2"]'))
    m.wb.destroy()
  }

  /* ── F～J. 帳本 ─────────────────────────────── */
  {
    const m = await mount(OWNER, store())
    await m.money()
    await m.node('ledger')
    const L = '[data-fb-page="ledger"]'
    check('F 標題列：期間、未結帳、淨額（不含代收代付）', /未結帳/.test(m.text(L + ' .ssot-cap')) && /淨額 87,540（不含代收代付）/.test(m.text(L + ' .ssot-cap')), m.text(L + ' .ssot-cap'))
    check('F 第一欄是固定列號', m.all('table[data-fb-ledger] tr[data-tx] .fb-rn').every((td) => /^\d+$/.test(flat(td))) && m.all('table[data-fb-ledger] tr[data-tx]').length === 5)
    const rowNo = flat(m.one('tr[data-tx="T2"] .fb-rn'))
    await m.click(m.button('金額', 'table[data-fb-ledger] thead'))
    check('F 排序後列號不變', flat(m.one('tr[data-tx="T2"] .fb-rn')) === rowNo)
    // assert-change: Owner #72 第 49 輪 帳本列尾的 ⌄ 收進全站同一份動作選單（⋯ 與右鍵同清單）；斷言內容不變：已勾稽的沒有「刪除」
    await m.click(m.one('tr[data-tx="T2"] .fb-more [data-ui-more]'))
    check('F 已勾稽的交易，更多選單沒有「刪除」（要先解除勾稽）', !!m.one('.gs-pop.ui-menu') && !/刪除/.test(m.text('.gs-pop.ui-menu')), m.text('.gs-pop.ui-menu'))
    m.key(m.one('.gs-pop.ui-menu .ui-mi'), 'Escape')
    await tick(10)
    check('F 已勾稽的金額鎖定，hover 說明要先解除', m.one('tr[data-tx="T2"] [data-fb-lock="matched"]')?.getAttribute('title')?.includes('已和銀行勾稽，金額鎖定') === true && !m.one('tr[data-tx="T2"] button[aria-label*="金額"]'))
    await m.click(m.one('tr[data-tx="T2"] .fb-rn'))
    check('F 公式列：選一列顯示「= -2 * 14000」與「公式只算本列」', /= -2 \* 14000/.test(m.text('[data-fb-fx]')) && /公式只算本列/.test(m.text('[data-fb-fx]')), m.text('[data-fb-fx]'))
    await m.click(m.button('未勾稽', L + ' .ssot-filters'))
    check('F 篩選「未勾稽」不含已勾稽那一列', !m.one('tr[data-tx="T2"]') && !!m.one('tr[data-tx="T4"]'))
    await m.click(m.button('代收付', L + ' .ssot-filters'))
    check('F 篩選「代收付」', m.all('table[data-fb-ledger] tr[data-tx]').map((tr) => tr.getAttribute('data-tx')).join() === 'T5')
    await m.click(m.button('全部', L + ' .ssot-filters'))
    // 批次改類別
    await m.click(m.one('tr[data-tx="T1"] input.ssot-pick'))
    await m.click(m.one('tr[data-tx="T4"] input.ssot-pick'))
    await m.click(m.button('改類別', '[data-fb-lbulk]'))
    check('F 批次改類別是固定清單', m.all('#fbPop [data-fb-cat]').length === 8)
    const cl0 = (m.db().changelog || []).length
    await m.click(m.all('#fbPop [data-fb-cat]').find((b) => b.getAttribute('data-fb-cat') === '其他'))
    check('F 勾選兩列 → 一次改類別（一個 changelog）', m.txn('T1')?.cat === '其他' && m.txn('T4')?.cat === '其他' && (m.db().changelog || []).length === cl0 + 1, [m.txn('T1')?.cat, m.txn('T4')?.cat])

    // G. 交易檢查器
    await m.click(m.one('tr[data-tx="T4"] .fb-rn'))
    const I = '[data-fb-tinsp="T4"]'
    check('G 檢查器分頁：檢查器／勾稽／紀錄／AI', ['tTab:insp', 'tTab:rec', 'tTab:log', 'tTab:ai'].every((k) => !!m.one(`${I} [data-fb-seg="${k}"]`)))
    check('G 缺原始憑證：琥珀色提示＋上傳', /缺原始憑證/.test(m.text(I)) && !!m.one(`${I} .fb-vplus`))
    check('G 影響：公司層級不進專案毛利', /公司層級支出，不進入任何專案毛利/.test(m.text(I)))
    m.setVal(m.one('#fbNote-T4'), '記帳士：這是 cowork 會員咖啡')
    // 換到另一列、再回來：草稿還在，而且加在原本那一筆（跨物件綁定）
    await m.click(m.one('tr[data-tx="T1"] .fb-rn'))
    await m.click(m.one('tr[data-tx="T4"] .fb-rn'))
    check('G 換列再回來，加註草稿還在', (m.one('#fbNote-T4') as HTMLTextAreaElement | null)?.value === '記帳士：這是 cowork 會員咖啡')
    await m.click(m.button('加備註', `${I} .fb-notein`))
    const notes = m.txn('T4')?.notes as Row[] | undefined
    check('G 加註寫進那一筆，留下作者與時間', Array.isArray(notes) && notes.length === 1 && notes[0].by === 'yz' && notes[0].text === '記帳士：這是 cowork 會員咖啡' && /\d{2}:\d{2}$/.test(String(notes[0].at)), notes)
    check('G 加註沒有寫到別筆', !(m.txn('T1')?.notes))
    // 勾稽分頁：建議配對 → 勾稽 → 解除要確認
    await m.click(m.one(`${I} [data-fb-seg="tTab:rec"]`))
    await m.click(m.one(`${I} [data-fb-match="BK9"]`))
    check('G 勾稽分頁可以就地勾稽（金額相同、日期近）', ((m.db().bank || []).find((b) => b.id === 'BK9') as Row)?.m === 'T4')
    await m.click(m.button('解除勾稽', I))
    check('G 解除勾稽要確認：按一次只跳出確認，還沒解除', !!m.one(`${I} .fb-confirm`) && ((m.db().bank || []).find((b) => b.id === 'BK9') as Row)?.m === 'T4')
    await m.click(m.button('確認解除', I))
    check('G 確認後才解除', ((m.db().bank || []).find((b) => b.id === 'BK9') as Row)?.m === '')
    await m.click(m.one(`${I} [data-fb-seg="tTab:ai"]`), 20)
    check('G AI 分頁：金流物件不釘對話、不能分享（負責人）', !!m.one(`${I} .aii-host`), m.text(I).slice(0, 80))
    await m.click(m.one(`${I} [data-fb-seg="tTab:insp"]`))

    // 已結帳月份：六欄唯讀、加註只新增、批次不能勾
    m.setVal(m.one(L + ' .cf-period select'), PREV, 'change')
    await tick(20)
    check('F 已結帳月份：標題「已結帳 · 只能加註與補憑證」', /已結帳/.test(m.text(L + ' .ssot-cap')) && /只能加註與補憑證/.test(m.text(L + ' .ssot-cap')), m.text(L + ' .ssot-cap'))
    check('F 已結帳月份的列不能勾選批次', !m.one('tr[data-tx="T8"] input.ssot-pick') && !!m.one('tr[data-tx="T8"] .fb-nopick'))
    check('F 已結帳月份的金額格是鎖頭', m.one('tr[data-tx="T8"] [data-fb-lock="closed"]') !== null)
    await m.click(m.one('tr[data-tx="T8"] .fb-rn'))
    const I8 = '[data-fb-tinsp="T8"]'
    check('G 已結帳：六欄唯讀、加註框、到月結解鎖的路徑', /六欄唯讀/.test(m.text(I8)) && !!m.one(`${I8} textarea[aria-label="加註"]`) && /要改金額：到「月結」解鎖/.test(m.text(I8)) && !m.one(`${I8} .ssot-kv button[aria-label*="金額"]`), m.text(I8).slice(0, 100))
    check('G 已結帳：既有加註列在上面（作者、內容）', /戴宇星/.test(m.text(`${I8} [data-fb-notes]`)) && /記帳士詢問/.test(m.text(`${I8} [data-fb-notes]`)))
    m.setVal(m.one('#fbNote-T8'), '合約在專案檔案')
    await m.click(m.button('加註', `${I8} .fb-notein`))
    const n8 = m.txn('T8')?.notes as Row[]
    check('G 已結帳加註只新增：舊的一則還在、新的一則接在後面、金額不變', n8?.length === 2 && n8[0].text === '記帳士詢問：這筆是文案外包第一期。' && n8[1].text === '合約在專案檔案' && m.txn('T8')?.amt === -18000, n8)

    // H. 貼上預覽（回到本月）
    m.setVal(m.one(L + ' .cf-period select'), M, 'change')
    await tick(20)
    const tsv = [
      `${d(12)}\t影印 驗收文件\t380\t柏翰\t其他`,
      `${d(12)}\tNotion 團隊方案\t=-6*210\t公司\t工具`,
      `${d(11)}\t計程車 驗收\t-265\tPRJ-B01\t其他`,
      `${d(10)}\t高鐵 台北－台中\t-1490\t柏翰\t其他`,
      `${d(10)}\t餐敘 客戶\t-2400\t柏翰\t交際`,
      `${d(30, PREV)}\t手機門號\t-799\t公司\t工具`,
    ].join('\n')
    await m.click(m.button('匯入', L + ' .fb-acts'))
    m.setVal(m.one('#fbPasteIn'), tsv)
    await m.click(m.button('預覽', '#modalWrap'), 20)
    check('H 欄位對應 A 日期、B 摘要、C 金額（可寫公式）、D 專案、E 類別', /A 日期B 摘要C 金額（可寫公式）D 專案E 類別/.test(m.text('[data-fb-map]')), m.text('[data-fb-map]'))
    check('H 統計：可新增 4 · 要修 1 · 被擋 1', /可新增 4 · 要修 1 · 被擋 1/.test(m.text('[data-fb-counts]')), m.text('[data-fb-counts]'))
    check('H 要修：「交際」不在類別清單', /「交際」不在類別清單/.test(m.text('[data-fb-prow="4"]')), m.text('[data-fb-prow="4"]'))
    check('H 被擋：已結帳月份改日期或移除', /月已結帳：改日期或移除/.test(m.text('[data-fb-prow="5"]')) && /被擋/.test(m.text('[data-fb-prow="5"]')))
    check('H 公式只算本列：= -6*210 算成 -1,260', /−1,260|-1,260/.test(m.text('[data-fb-prow="1"]')), m.text('[data-fb-prow="1"]'))
    const before = (m.db().txns || []).length, cl1 = (m.db().changelog || []).length
    await m.click(m.one('[data-fb-paste-ok]'))
    check('H 新增 4 列是一次 commit（復原以整次為單位）', (m.db().txns || []).length === before + 4 && (m.db().changelog || []).length === cl1 + 1, [(m.db().txns || []).length - before])
    check('H 沒新增的兩列留在預覽', m.all('[data-fb-prow]').length === 2, m.all('[data-fb-prow]').length)
    await m.click(m.one('[data-fb-pcat="4"]'))
    await m.click(m.all('#fbPop [data-fb-cat]').find((b) => b.getAttribute('data-fb-cat') === '其他'))
    check('H 類別浮層修好那一列就變「可新增」', /可新增 1 · 要修 0 · 被擋 1/.test(m.text('[data-fb-counts]')), m.text('[data-fb-counts]'))
    await m.click(m.button('取消', '[data-fb-page="paste"] .fb-acts'))
    m.setVal(m.one('#fbPasteIn'), '')
    await m.click(m.button('匯入', L + ' .fb-acts'))
    m.setVal(m.one('#fbPasteIn'), Array.from({ length: 151 }, (_, i) => `${d(12)}\t第 ${i} 列\t-1\t公司\t其他`).join('\n'))
    await m.click(m.button('預覽', '#modalWrap'), 20)
    check('H 每批最多 150 列：151 列整批不收', !m.one('[data-fb-page="paste"]') && (m.db().txns || []).length === before + 4)

    // I. 新增一列
    await m.click(m.one('[data-fb-add]'))
    check('I 新增一列：預設日期今天、類別沿用上一列', (m.one('#fbAddD') as HTMLInputElement | null)?.value === operatingToday() && !!m.one('#fbAddC'), (m.one('#fbAddD') as HTMLInputElement | null)?.value)
    const lastCat = (m.one('#fbAddC') as HTMLSelectElement | null)?.value
    m.setVal(m.one('#fbAddT'), '文具 釘書機')
    m.setVal(m.one('#fbAddA'), '=-215')
    m.key(m.one('#fbAddA'), 'Enter')
    await tick(20)
    const made = (m.db().txns || []).find((t) => t.t === '文具 釘書機') as Row | undefined
    check('I Enter 新增，金額可寫公式、類別同上一列', made?.amt === -215 && made?.cat === lastCat && made?.formula === '=-215', made)
    check('I Enter 之後長出下一列（摘要清空、可以接著打）', !!m.one('[data-fb-addrow]') && (m.one('#fbAddT') as HTMLInputElement | null)?.value === '')
    m.key(m.one('#fbAddT'), 'Escape')
    await tick(10)

    // J. 待歸帳
    check('J 待歸帳在最上面一組、列號「新」', /待歸帳 · 2/.test(m.text('table[data-fb-ledger] .fb-g')) && m.all('tr.cf-fil .fb-new').length === 2, m.text('table[data-fb-ledger] .fb-g'))
    check('J 等核准的代墊（R1）還不在待歸帳', !m.one('tr[data-fb-fil="I1"]'))
    await m.click(m.one('[data-fb-catbtn="I2"]'))
    check('J 類別浮層附「建議：場地（上月同店家）」，紫色', /建議：場地（上月同店家）/.test(m.text('#fbPop')) && !!m.one('#fbPop .fb-cat.sug[data-fb-cat="場地"]'), m.text('#fbPop'))
    check('J 確認入帳 0 筆：還沒補類別不能入帳', (m.button('確認入帳', '[data-fb-filbar]') as HTMLButtonElement | null)?.disabled === true)
    await m.click(m.one('#fbPop [data-fb-sug]'))
    check('J 選建議就補上類別（還只是預覽，沒寫進帳本）', /場地/.test(m.text('tr[data-fb-fil="I2"]')) && !(m.db().txns || []).some((t) => t.t === 'cowork 場地費 ×2'))
    await m.click(m.one('[data-fb-catbtn="I3"]'))
    check('J 沒有上月同店家就不建議', !m.one('#fbPop [data-fb-sug]'))
    await m.click(m.all('#fbPop [data-fb-cat]').find((b) => b.getAttribute('data-fb-cat') === '金流'))
    await m.click(m.one('tr[data-fb-fil="I2"] .fb-new'))
    check('J 右側：憑證＋來源（收件、誰代墊、報帳、月份）', /收件 I2/.test(m.text('[data-fb-fside="I2"]')) && /Lily 代墊/.test(m.text('[data-fb-fside="I2"]')) && /未結帳/.test(m.text('[data-fb-fside="I2"]')), m.text('[data-fb-fside="I2"]'))
    check('J 主按鈕「確認入帳 2 筆」', /確認入帳 2 筆/.test(m.text('[data-fb-filbar]')), m.text('[data-fb-filbar]'))
    await m.click(m.button('確認入帳', '[data-fb-filbar]'))
    const posted = (m.db().txns || []).find((t) => t.t === 'cowork 場地費 ×2') as Row | undefined
    check('J 一次入帳 2 筆，類別照預覽列', posted?.cat === '場地' && posted?.amt === -920 && ((m.db().txns || []).find((t) => t.t === '訪談交通費') as Row | undefined)?.cat === '金流', posted)
    check('J 入帳後待歸帳收起來', !m.one('tr.cf-fil') && !m.one('[data-fb-filbar]'))
    m.wb.destroy()
  }

  /* ── K. 示範資料（showcase） ─────────────────────────────── */
  {
    const m = await mount({ ...OWNER, canSwitchActor: true }, null)
    await m.money()
    await m.node('ledger')
    check('K 示範：帳本有待歸帳（含建議場地的 cowork）', m.all('tr.cf-fil').length >= 2 && /待歸帳/.test(m.text('[data-fb-unchip]')), m.text('[data-fb-unchip]'))
    check('K 示範：外包 UI 設計有公式與加註', !!(m.txn('T2')?.formula) && Array.isArray(m.txn('T2')?.notes))
    check('K 示範：8 月已結帳、有記帳士詢問的加註', ((m.db().periods || []).find((p) => p.id === '2026-08') as Row | undefined)?.st === 'closed' && Array.isArray(m.txn('T13')?.notes))
    await m.node('mine')
    check('K 示範：報帳進度有等核准、待付款、已付款', /等你核准/.test(m.text('[data-fb-page="reimb"]')) && /待付款/.test(m.text('[data-fb-page="reimb"]')), m.text('[data-fb-page="reimb"]').slice(0, 120))
    const texts: unknown[] = []
    ;(m.db().intake || []).forEach((x) => texts.push(x.t))
    ;(m.db().reimb || []).forEach((r) => texts.push(r.t, ((r.steps as Row | undefined)?.returned as Row | undefined)?.why))
    ;(m.db().txns || []).forEach((t) => texts.push(t.t, t.note, ...((t.notes as Row[] | undefined) || []).map((n) => n.text)))
    const raw = texts.filter(Boolean).join('\n')
    check('K 示範原話不含 email、手機、帳號', !/@[a-z0-9.-]+\.[a-z]{2,}|09\d{2}-?\d{3}-?\d{3}|\d{10,}/i.test(raw))
    m.wb.destroy()
  }

  console.log(`\nfinance books: ${pass} pass, ${fail} fail`)
  if (fail) process.exit(1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
