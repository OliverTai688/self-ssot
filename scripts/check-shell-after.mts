/**
 * 新版介面第 37 輪（PLN-077 · docx G-18～G-23）：全域外殼後半。
 *
 *   npx tsx scripts/check-shell-after.mts
 *   npx tsx scripts/check-shell-after.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點、打字、按鍵：
 *   A. G-18 稽核紀錄（負責人）：設定 › 組織設定 › 稽核紀錄；表格六欄、五個篩選、被拒那一列的右側（想改成／結果／原因／規則）、
 *      列內展開＝資料流、時間軸；成員的設定左樹沒有這一頁（DOM 裡沒有），有「已刪除」。
 *   B. G-19 空狀態：篩選膠囊、篩選後沒有 → 清除全部篩選回來；⌘K 找不到 → 建立任務／寫進日誌／問 AI。
 *   C. G-20：成員按到沒權限的動作 → 貼著按鈕的拒絕卡（不是 toast）；「請○○處理」寫一筆站內請求給負責人（不走 LINE）；
 *      遮蔽格有說明與「請○○開放」；檢查器的「已刪除」「搬家了」狀態。
 *   D. G-21 平板（1024）：左樹收進麵包屑下拉，下拉列出左樹每一項；空間切換在帳號選單。
 *   E. G-22 手機（375）：底部分頁（日誌、營運、專案、金流、訊號、AI、設定；#83）、成員的金流只到我的報帳、位置抽屜（左樹＋空間＋通知＋帳號，不放模組）、
 *      日誌照 J-17（全域底部列不顯示），日誌的位置抽屜也有通知與帳號。
 *   F. G-23：舊連結（容量 › 流量指標）轉到營運 › 總表並說「搬家了」（同一張表）；「前往」到物件的家、⌘[ 回原頁原選取。
 */
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { mountAll } from './operating-runtime-harness'
import { visibilityRowsFor } from '../src/lib/settings/visibility-rules'
import { OPERATING_SETTING_FIELDS } from '../src/lib/settings/operating-settings.catalog'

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
type Mounted = { root: HTMLElement; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): Record<string, Row[]> } }
const g = globalThis as unknown as Record<string, unknown>
const calls: Array<{ url: string; method: string; body: unknown }> = []
g.fetch = async (url: string, init?: { method?: string; body?: string }) => {
  calls.push({ url: String(url), method: init?.method || 'GET', body: init?.body ? JSON.parse(init.body) : null })
  return { ok: true, status: 200, json: async () => ({}) }
}
const media = (w: number) => () => {
  const win = (globalThis as unknown as { window: Record<string, unknown> }).window
  win.matchMedia = (q: string) => {
    const mn = /min-width:\s*(\d+)px/.exec(q), mx = /max-width:\s*(\d+)px/.exec(q)
    if (/hover|reduced-motion/.test(q)) return { matches: false, media: q, addEventListener() {}, removeEventListener() {} }
    return { matches: (!mn || w >= +mn[1]) && (!mx || w <= +mx[1]), media: q, addEventListener() {}, removeEventListener() {} }
  }
  ;(win as { innerWidth?: number }).innerWidth = w
}
const SEATS = [
  { id: '00000000-0000-4000-8000-000000000001', email: 'owner@x.test', displayName: '宇星', actor: 'yz', role: 'owner', canSwitchActor: false, status: 'ACTIVE', locked: true, lastSeenAt: null },
  { id: '00000000-0000-4000-8000-000000000002', email: 'lily@x.test', displayName: 'Lily', actor: 'lily', role: 'member', canSwitchActor: false, status: 'ACTIVE', locked: false, lastSeenAt: null },
]
/** signedIn：有登入席位與設定（負責人管席位、看得到稽核紀錄；成員沒有組織設定）。 */
async function mount(width: number, member = false, signedIn = false) {
  return (await mountAll('showcase', runtimePath, (state) => {
    media(width)()
    if (member) (state.data as { me: string }).me = 'lily'
    if (signedIn) {
      const owner = !member
      state.viewer = { email: owner ? 'owner@x.test' : 'lily@x.test', actor: owner ? 'yz' : 'lily', role: owner ? 'owner' : 'member', canSwitchActor: false, name: owner ? '戴宇星' : 'Lily', defaultName: owner ? 'yz' : 'lily' }
      state.settings = {
        basic: {}, personal: {}, org: {}, orgEditable: owner, orgUpdatedAt: null,
        seats: owner ? JSON.parse(JSON.stringify(SEATS)) : null, seatsEditable: owner,
        orgChanges: owner ? [{ at: '2026-09-11T14:10:00.000Z', action: 'org.setting.changed', targetType: 'setting', ref: 'org.memberSeesOwnerCapacity', label: '員工看得到負責人的週配置', by: 'owner@x.test', before: { value: false }, after: { value: true } }] : null,
        visibility: visibilityRowsFor(owner ? 'owner' : 'member', { 'org.memberSeesOwnerCapacity': true }),
        degraded: false, catalog: OPERATING_SETTING_FIELDS,
      }
    }
  }, { walk: false })) as unknown as Mounted
}
function kit(r: Mounted) {
  const one = (s: string) => r.root.querySelector(s) as HTMLElement | null
  const all = (s: string) => Array.from(r.root.querySelectorAll(s)) as HTMLElement[]
  const win = r.root.ownerDocument.defaultView as unknown as typeof globalThis
  const click = async (el: Element | null | undefined, ms = 40) => { (el as HTMLElement | null)?.click(); await tick(ms) }
  const key = async (k: string, opts: Record<string, unknown> = {}, target: Element = r.root, ms = 40) => {
    target.dispatchEvent(new (win as unknown as { KeyboardEvent: typeof KeyboardEvent }).KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, composed: true, ...opts }))
    await tick(ms)
  }
  const openSettings = async (sec: string) => {
    await click(one('#userBtn'), 40)
    await click(all('.acct-i').find((b) => text(b).startsWith('設定')), 60)
    await click(one(`[data-os-sec="${sec}"]`), 60)
  }
  const toasts = () => Array.from(r.root.ownerDocument.body.querySelectorAll('.toast')).map((el) => text(el)).join(' | ')
  return { one, all, click, key, openSettings, toasts, win }
}

/* ------------------------------------------------------------------ */
/* A. G-18 稽核紀錄（負責人）                                            */
/* ------------------------------------------------------------------ */
{
  const r = await mount(1440, false, true)
  const { one, all, click, openSettings } = kit(r)
  await openSettings('audit')
  const heads = all('#drBody [data-ssot-tbl="at-tbl"] thead th').map((th) => text(th))
  check('A 稽核紀錄頁：表格 時間｜誰｜物件｜欄位｜之前 → 之後｜來源', heads.join('|') === '時間|誰|物件|欄位|之前 → 之後|來源', heads)
  const chips = all('#drBody .ssot-filters .ssot-fc').map((b) => text(b))
  check('A 篩選：全部、金額、權限與設定、AI 動作、被拒；另有「誰」「物件」與搜尋', chips.join('|') === '全部|金額|權限與設定|AI 動作|被拒' && all('#drBody .ssot-filters .ssot-fd').map((b) => text(b)).join('|').startsWith('誰') && !!one('#drBody .ssot-filters input[type="search"]'), chips)
  check('A 組織設定的變更併在同一張表（權限與設定）', all('#drBody tr.ssot-r').some((tr) => /員工看得到負責人的週配置/.test(text(tr))))
  check('A 頁首：只有負責人看得到、不能刪也不能改', /只有負責人看得到.*不能刪也不能改/.test(text(one('#drBody .dr-sub')) + text(one('#drBody'))))
  const before = all('#drBody tr.ssot-r').length
  await click(all('#drBody .ssot-fc').find((b) => text(b) === '被拒'), 60)
  const rej = all('#drBody tr.ssot-r')
  check('A 被拒：只剩被伺服器擋下的列（寫原因）', before > rej.length && rej.length >= 1 && rej.every((tr) => /被拒/.test(text(tr))), [before, rej.length])
  await click(rej[0], 60)
  const aside = text(one('[data-at-aside]'))
  check('A 右側這一筆：想改成、結果（被拒，不顯示目前的值）、原因、規則、「打開這筆…」', /想改成/.test(aside) && /被拒（資料沒有改）/.test(aside) && !/保留/.test(aside) && /原因/.test(aside) && /規則.*SSOT-13 對帳鎖/.test(aside) && !!one('[data-at-aside] [data-at-go]'), aside.slice(0, 200))
  await click(one('#drBody tr.ssot-r .at-x'), 60)
  check('A 列內展開＝資料流（連動的物件）', !!one('#drBody tr.at-flow [data-at-flow]'), text(one('#drBody tr.at-flow')))
  await click(all('#drBody .ssot-fc').find((b) => text(b) === '全部'), 60)
  await click(one('[data-at-view="time"]'), 60)
  check('A 表格｜時間軸：時間軸依日期分組', all('#drBody .at-tl-g').length >= 2 && !!one('#drBody [data-at-tl]'))
  await click(one('[data-at-tab="help"]'), 40)
  check('A 說明：筆數、被拒、最後更新、登入方式（組織設定稽核資訊）', /筆數.*被拒.*最後更新.*登入方式/.test(text(one('[data-at-aside]'))))
  check('A 這一頁沒有刪除或編輯紀錄的按鈕', !all('#drBody [data-at-page] button').some((b) => /刪除|編輯/.test(text(b))))
  check('A 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}
{
  const r = await mount(1440, true, true)
  const { one, click, openSettings } = kit(r)
  await openSettings('basic')
  check('A 成員：設定左樹沒有「稽核紀錄」（DOM 裡沒有，不是變灰）', !one('[data-os-sec="audit"]') && !/稽核紀錄/.test(text(one('#drBody .os-tree'))))
  check('A 成員：我的設定有「已刪除」', !!one('[data-os-sec="trash"]'))
  await click(one('[data-os-sec="trash"]'), 60)
  check('A 成員：已刪除（示例）說清楚沒有伺服器、正式模式 30 天內可還原', /沒有可以還原的資料/.test(text(one('#drBody'))) && /30 天/.test(text(one('#drBody'))))
  check('A 成員全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* B. G-19 空狀態                                                       */
/* ------------------------------------------------------------------ */
{
  const r = await mount(1440)
  const { one, all, click, key } = kit(r)
  r.workbench.navigate('operating', 0)
  await tick(80)
  const rows0 = all('#inner tr.ssot-r').length
  const search = one('#inner .ssot-filters input[type="search"]') as HTMLInputElement | null
  if (search) { search.value = 'zzzqqq沒有這個'; search.dispatchEvent(new Event('input', { bubbles: true })) }
  await tick(80)
  check('B 篩選膠囊：已套用的篩選列在表頭上方，可以單獨拿掉', all('#inner .g19-caps .g19-cap').some((c) => /zzzqqq/.test(text(c))) && !!one('#inner .g19-caps [data-g19-drop]'))
  const st = one('#inner [data-g19="filtered"]')
  check('B 篩選後沒有：沒有符合「…」的項目＋清除全部篩選', !!st && /沒有符合「.*zzzqqq/.test(text(st)) && !!st?.querySelector('[data-g19-clear]'), text(st))
  await click(one('#inner [data-g19-clear]'), 80)
  check('B 按「清除全部篩選」：列回來了、膠囊不見', all('#inner tr.ssot-r').length >= rows0 && rows0 > 0 && !one('#inner .g19-caps'), [rows0, all('#inner tr.ssot-r').length])
  // ⌘K 找不到
  await click(one('.gs-tools .omni'), 60)
  const input = one('#cmdkInput') as HTMLInputElement | null
  if (input) { input.value = 'zzzqqq'; input.dispatchEvent(new Event('input', { bubbles: true })) }
  await tick(60)
  const list = text(one('#cmdkList'))
  check('B ⌘K 找不到：說找過哪些、建立任務、寫進今天的日誌、問 AI', /找不到「zzzqqq」/.test(list) && /找過：專案、任務、日誌、交易、檔案、人/.test(list) && /建立任務「zzzqqq」/.test(list) && /寫進今天的日誌/.test(list) && /問 AI/.test(list), list.slice(0, 200))
  await key('Escape', {}, input || r.root)
  check('B 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* C. G-20 權限的拒絕卡、站內請求、檢查器狀態                              */
/* ------------------------------------------------------------------ */
{
  // 成員在不帶的專案按「期的狀態」（只有專案負責人可以調整）
  const r = (await mountAll('showcase', runtimePath, (state) => {
    media(1440)()
    const data = state.data as Record<string, unknown> & { projects: Array<Record<string, unknown>>; issues: Array<Record<string, unknown>> }
    data.me = 'lily'
    data.projects.forEach((p) => { p.owner = 'yz' })
    data.issues.forEach((t) => { if (t.owner === 'lily') t.owner = 'yz' })
  }, { walk: false })) as unknown as Mounted
  const { one, all, click, toasts } = kit(r)
  r.workbench.navigate('project', 0)
  await tick(40)
  const select = one('.pm-ph-switch select') as HTMLSelectElement | null
  const second = select ? Array.from(select.options)[1] : null
  if (select && second) { select.value = second.value; select.dispatchEvent(new Event('change', { bubbles: true })); await tick(40) }
  await click(all('#tabs .tab').find((el) => text(el).includes('計劃')), 60)
  const reqBefore = (r.workbench.snapshot().requests || []).length
  await click(one('.pm-pl-cycle-h .pm-stc'), 60)
  const refused = !!one('[data-g20-refuse]')
  const card = one('[data-g20-refuse]')
  check('C 沒權限的動作：貼著按鈕的拒絕卡（為什麼、找誰），不是 toast', refused && /只有/.test(text(card)) && !/只有專案負責人/.test(toasts()), text(card) || toasts())
  await click(card?.querySelector('[data-g20-ask]'), 60)
  const reqs = r.workbench.snapshot().requests || []
  const last = reqs[reqs.length - 1] as Row | undefined
  check('C 「請○○處理」：站內請求回覆寄給負責人（不走 LINE／Email）', reqs.length === reqBefore + 1 && last?.to === 'yz' && last?.from === 'lily' && last?.via === 'ask' && /已請/.test(text(one('[data-g20-refuse]'))), [last, text(one('[data-g20-refuse]')), toasts()])
  check('C 沒有對外發送（沒有打 LINE／Email 的 API）', !calls.some((c) => /line|mail|notify\/send/i.test(c.url)), calls.map((c) => c.url).slice(-5))
  check('C 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}
{
  // 遮蔽格：說明與「請○○開放」（模組畫出 MASK 的地方都適用；用一格 MASK 驗）
  const r = await mount(1440, true)
  const { one, all } = kit(r)
  r.workbench.navigate('operating', 0)
  await tick(80)
  // 模組畫出 MASK 的那一格（同 runtime 的 MASK() 輸出）；放在右側容器裡，外殼重畫時掛上說明
  one('#drawer')?.insertAdjacentHTML('beforeend', '<span class="masked">專案財務限參與者查看</span>')
  r.workbench.navigate('operating', 0)
  await tick(80)
  const cell = all('#drawer .masked')[0] || null
  check('C 遮蔽格：可聚焦、有說明', !!cell?.dataset.g20Mask && cell?.tabIndex === 0 && /為什麼看不到/.test(cell?.getAttribute('aria-label') || ''), cell?.outerHTML?.slice(0, 160))
  cell?.dispatchEvent(new Event('focus'))
  await tick(30)
  const tip = text(one('[data-g20-mtip]'))
  check('C 遮蔽說明：是權限不是載入失敗、伺服器不送、請○○開放', /不是載入失敗/.test(tip) && /請.*開放/.test(tip), tip)
  check('C 遮蔽全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* F. G-23 舊連結「搬家了」、前往＋⌘[                                     */
/* ------------------------------------------------------------------ */
{
  const r = await mount(1440)
  const { one, all, click, key } = kit(r)
  r.workbench.navigate('capacity', 1)
  await tick(120)
  const crumb = text(one('.gs-crumb'))
  check('F 舊連結（流量指標）轉到 營運 › 總表', /^營運/.test(crumb) && /總表/.test(crumb), crumb)
  check('F 檢查器說「這一筆搬家了」＋前往新位置（同一張轉址表）', /搬家了/.test(text(one('#drawer.on'))) && /流量指標／預測.*營運 › 總表/.test(text(one('#drawer.on'))) && !!one('#drawer.on [data-g20-moved]'), text(one('#drawer.on')).slice(0, 160))
  await click(one('[data-g20-moved]'), 60)
  // 前往：營運總表選一筆任務 → 「前往專案」→ 專案；⌘[ 回到營運、同一列
  const row = all('#inner tr.ssot-r').find((tr) => /任務/.test(text(tr)))
  const k = row?.dataset.ssotKey || ''
  await click(row, 80)
  const go = one('[data-g23-go]')
  check('F 檢查器的主按鈕「前往專案」，hover 寫目的地', !!go && /前往/.test(text(go)) && /^專案 › /.test(go?.getAttribute('title') || ''), go?.outerHTML?.slice(0, 200))
  await click(go, 120)
  check('F 前往：落在專案、出現「回到營運 ⌘[」', /^專案/.test(text(one('.gs-crumb'))) && !!one('[data-g23-back]'), text(one('.gs-crumb')))
  await key('[', { metaKey: true }, r.root, 120)
  check('F ⌘[：回到營運總表、原本那一列仍選取', /^營運/.test(text(one('.gs-crumb'))) && !!one(`#inner tr.ssot-r.on[data-ssot-key="${k}"]`), [text(one('.gs-crumb')), k])
  check('F 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* D. G-21 平板                                                         */
/* ------------------------------------------------------------------ */
{
  const r = await mount(1024)
  const { one, all, click } = kit(r)
  r.workbench.navigate('operating', 0)
  await tick(80)
  check('D 1024：平板外殼（g21-tab）', r.root.classList.contains('g21-tab'))
  await click(one('.gs-crumb .gs-cpick'), 60)
  const items = all('.gs-pop [data-g21-ti]').map((b) => text(b))
  check('D 麵包屑下拉＝左樹（總表、今天…任務、里程碑、配置、出勤）', items.some((t) => /^總表/.test(t)) && items.some((t) => /^任務/.test(t)) && items.some((t) => /^出勤/.test(t)), items)
  await click(all('.gs-pop [data-g21-ti]').find((b) => /^任務/.test(text(b))), 80)
  check('D 點下拉的項目＝按左樹那一項', /任務/.test(text(one('.gs-crumb'))) || all('#inner nav.om-tree .om-ti.on').some((b) => /任務/.test(text(b))), text(one('.gs-crumb')))
  await click(one('#userBtn'), 60)
  check('D 平板：空間切換收進帳號選單', /空間.*圓展.*個人/.test(text(one('.g21-space'))))
  check('D 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* E. G-22 手機                                                         */
/* ------------------------------------------------------------------ */
{
  const r = await mount(375, true)
  const { one, all, click } = kit(r)
  r.workbench.navigate('project', 0)
  await tick(80)
  const tabs = all('.g22-tabs [data-g22-tab]').map((b) => text(b.querySelector('span')))
  // assert-change: 第 26i 輪 Owner #83 手機換模組只靠底部分頁——AI 與設定也在這一列，位置抽屜不放模組（AI 從抽屜移到底部分頁）
  check('E 底部分頁：日誌、營運、專案、金流、訊號、AI、設定（每個模組在 375 都進得去）', tabs.join('|') === '日誌|營運|專案|金流|訊號|AI|設定', tabs)
  await click(one('[data-g22-tab="ai"]'), 80)
  check('E AI 頁不放建立浮鈕（不蓋住 AI 輸入框的送出）', r.root.classList.contains('g22-ai'))
  check('E 底部「AI」分頁 → AI 模組（麵包屑、分頁亮）', /AI/.test(text(one('[data-g22-modname]'))) && !!one('[data-g22-tab="ai"].on'), [text(one('[data-g22-modname]')), text(one('.g22-tabs .on'))])
  await click(one('[data-g22-tab="settings"]'), 80)
  check('E 底部「設定」分頁 → 打開設定（分頁亮，其他不亮）', !!one('#drawer.on') && /設定|基礎/.test(text(one('#drawer'))) && !!one('[data-g22-tab="settings"].on') && all('.g22-tabs .on').length === 1, [text(one('#drawer')).slice(0, 60), all('.g22-tabs .on').map((b) => b.dataset.g22Tab)])
  const aiBtn = one('[data-g22-tab="ai"]')
  await click(one('#drawer .dr-top button[title^="關閉"]'), 80)
  check('E fix3 抽屜關掉時分頁按鈕不重建（設定開著點別的分頁，pointerdown 關抽屜後 click 不落空）', !!aiBtn && one('[data-g22-tab="ai"]') === aiBtn)
  check('E fix2 設定用 × 關掉：底部分頁的高亮回到目前的模組（AI），不停在「設定」', !one('#drawer.on') && all('.g22-tabs .on').map((b) => b.dataset.g22Tab).join() === 'ai', all('.g22-tabs .on').map((b) => b.dataset.g22Tab))
  await click(one('[data-g22-tab="settings"]'), 80)
  await click(one('[data-g22-tab="project"]'), 80)
  check('E 從設定按「專案」：設定收起、回到專案', !one('#drawer.on') && /專案/.test(text(one('[data-g22-modname]'))), text(one('[data-g22-modname]')))
  check('E 頂端一行：模組名▾、搜尋、通知、頭像', /專案/.test(text(one('[data-g22-modname]'))) && !!one('[data-g22-search]') && !!one('[data-g22-bell]') && !!one('[data-g22-acct]'))
  await click(one('[data-g22-tab="money"]'), 80)
  check('E 成員的金流分頁只到「我的報帳」', /我的報帳/.test(text(one('.gs-crumb')) + text(one('#tabs .on'))), text(one('.gs-crumb')))
  await click(one('[data-g22-loc]'), 60)
  const loc = text(one('[data-g22-locd]'))
  // assert-change: #83 位置抽屜不再有 AI 連結（AI 在底部分頁），其餘照舊
  check('E 位置抽屜：左樹＋圓展｜個人空間＋通知＋帳號，不放模組（#83：AI 不在這裡）', /圓展空間/.test(loc) && /個人空間/.test(loc) && !one('[data-g22-locd] [data-g22-ai]') && !/(^|\s)AI(\s|$)/.test(loc) && /通知/.test(loc) && /帳號/.test(loc), loc.slice(0, 200))
  await click(one('[data-g22-loc-bd]'), 40)
  check('E 點背景關掉位置抽屜', !one('[data-g22-locd]'))
  r.workbench.navigate('journal', 0)
  await tick(80)
  check('E 日誌照 J-17：手機日誌時全域底部列不顯示（jx-mob）', r.root.classList.contains('jx-mob'))
  await click(one('[data-jx-loc-open]'), 60)
  check('E 日誌的位置抽屜也有通知與帳號（第 38 輪 carry）', !!one('[data-jx-notice]') && !!one('[data-jx-acct]'), text(one('[data-jx-loc]')).slice(0, 160))
  check('E 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}


/* ------------------------------------------------------------------ */
/* 第一次修正：G-19 事實與首次使用、G-20 專案表金額欄、G-21／G-22 專案快速檢視                  */
/* ------------------------------------------------------------------ */
{
  const r = await mount(1440)
  const { one, all, click } = kit(r)
  r.workbench.navigate('operating', 0)
  await tick(80)
  const search = one('#inner .ssot-filters input[type="search"]') as HTMLInputElement | null
  if (search) { search.value = 'zzzqqq沒有這個'; search.dispatchEvent(new Event('input', { bubbles: true })) }
  await tick(80)
  check('G-19② 篩選後沒有：有一句事實（最近一筆是…）', /最近一筆是 /.test(text(one('#inner [data-g19-fact]'))), text(one('#inner [data-g19="filtered"]')))
  await click(all('#rail .rail-i').find((b) => text(b.querySelector('em')) === '專案'), 80)
  const heads = all('[data-ssot-tbl="pmMt"] thead th').map((th) => text(th))
  const revCells = all('[data-ssot-tbl="pmMt"] tbody td[data-col="g20rev"]').map((td) => text(td))
  check('G-20 負責人：專案總表有「未稅收入」「可分配毛利」欄，數字照帳本試算', heads.includes('未稅收入') && heads.includes('可分配毛利') && revCells.length > 0 && revCells.every((t) => /^[−-]?[\d,]+$/.test(t)), [heads, revCells])
  check('第一次修正 全程沒有 runtime 錯誤（負責人）', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}
{
  // 成員只參與第一個專案（其他專案的負責人與工作都不是她）
  let viewName = ''
  const r = (await mountAll('showcase', runtimePath, (state) => {
    media(1440)()
    const data = state.data as Record<string, unknown> & { projects: Array<Record<string, unknown>>; issues: Array<Record<string, unknown>> }
    data.me = 'lily'
    // 第二個專案只把她設成「檢視」：列在她的總表裡，但沒有財務權限（§18，can projectFinance）
    data.projects.forEach((p, i) => { p.owner = i === 0 ? 'lily' : 'yz'; if (i === 1) p.members = { lily: 'view' } })
    viewName = String(data.projects[1]?.t ?? '')
    data.issues.forEach((t) => { if (t.owner === 'lily') t.owner = 'yz' })
  }, { walk: false })) as unknown as Mounted
  const { one, all, click } = kit(r)
  await click(all('#rail .rail-i').find((b) => text(b.querySelector('em')) === '專案'), 80)
  check('G-20 成員（Owner #77）：總表一打開就列出看得到的專案，沒有「看得到的」開關；頁首「你參與 N 個 · 看得到 M 個」', !all('#inner .ssot-filters .ssot-fc').some((b) => /^看得到的/.test(text(b))) && /你參與 \d+ 個 · 看得到 \d+ 個/.test(text(one('#inner .pmr-mine .ssot-cap'))), text(one('#inner .pmr-mine .ssot-cap')))
  const rows = all('[data-ssot-tbl="pmMtMine"] tbody tr.ssot-r')
  const locked = rows.filter((tr) => tr.querySelector('td[data-col="g20rev"] .masked'))
  const nums = locked.map((tr) => text(tr.querySelector('td[data-col="g20rev"]')) + text(tr.querySelector('td[data-col="g20gross"]')))
  check('G-20 成員：總表列出沒參與的專案，金額欄是鎖格「限參與者」、沒有數字；她參與的照常有數字', locked.length > 0 && nums.every((t) => /限參與者/.test(t) && !/\d/.test(t)) && rows.some((tr) => /^[−-]?[\d,]+$/.test(text(tr.querySelector('td[data-col="g20rev"]')))), [nums, rows.map((tr) => text(tr.querySelector('td[data-col="g20rev"]')))])
  const cell = locked[0]?.querySelector('td[data-col="g20rev"] .masked') as HTMLElement | null
  cell?.dispatchEvent(new Event('focus'))
  await tick(30)
  check('G-20 成員：鎖格的「為什麼」氣泡（沒參與、§18、請○○開放）', /為什麼看不到/.test(text(one('[data-g20-mtip]'))) && /你沒有參與「/.test(text(one('[data-g20-mtip]'))) && /請.*開放/.test(text(one('[data-g20-mtip]'))), text(one('[data-g20-mtip]')))
  // 26h（Owner #84）：「檢視」的專案列在她的總表裡，但金額是鎖格；氣泡說的是「檢視成員」，不是「沒有參與」
  const viewRow = rows.find((tr) => text(tr.querySelector('.pm-mt-name b')).includes(viewName))
  const viewCell = viewRow?.querySelector('td[data-col="g20rev"] .masked') as HTMLElement | null
  check('#84 成員：設成「檢視」的專案金額欄是鎖格、沒有數字', !!viewName && !!viewCell && !/\d/.test(text(viewRow?.querySelector('td[data-col="g20rev"]'))), [viewName, text(viewRow?.querySelector('td[data-col="g20rev"]'))])
  viewCell?.dispatchEvent(new Event('focus'))
  await tick(30)
  check('#84 成員：「檢視」專案的鎖格氣泡寫「檢視」成員與看得到的範圍，不寫「你沒有參與」', /「檢視」成員/.test(text(one('[data-g20-mtip]'))) && /進度、任務與文件/.test(text(one('[data-g20-mtip]'))) && !/你沒有參與/.test(text(one('[data-g20-mtip]'))), text(one('[data-g20-mtip]')))
  check('第一次修正 全程沒有 runtime 錯誤（成員）', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}
{
  const r = (await mountAll('showcase', runtimePath, (state) => { media(1440)(); (state.data as { projects: unknown[] }).projects = [] }, { walk: false })) as unknown as Mounted
  const { one } = kit(r)
  r.workbench.navigate('project', 0)
  await tick(80)
  const first = one('#inner [data-g19="first"]')
  check('G-19① 第一次用：還沒有專案＋「建立第一個專案」', !!first && /還沒有專案/.test(text(first)) && !!first?.querySelector('[data-g19-first]'), text(one('#inner')).slice(0, 160))
  check('G-19① 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}
for (const w of [1440, 1180, 1024, 820, 375]) {
  const r = await mount(w)
  const { one, all, click } = kit(r)
  await click(all('#rail .rail-i').find((b) => text(b.querySelector('em')) === '專案'), 80)
  const name = all('[data-ssot-tbl="pmMt"] tbody tr.ssot-r .pm-mt-name[data-pm-open]')[0]
  await click(name, 120)
  const dr = text(one('#drawer.on'))
  check(`G-21／G-22 ${w}：點專案名稱＝快覽（${w > 760 ? '右側檢查器' : '底部抽屜'}），不換頁；中文欄位、只有一顆「前往專案」`,
    !!one('#drawer.on [data-g21-go]') && /專案 › 總表|專案›總表|^專案/.test(text(one('.gs-crumb'))) && /階段.*負責.*下一步.*待處理/.test(dr) && !/OWNER|ISSUE|REPO|BACKLINKS/.test(dr) && all('#drawer.on button').filter((b) => /^(前往專案|開啟專案)/.test(text(b))).length === 1,
    [dr.slice(0, 160)])
  check(`G-21／G-22 ${w} 全程沒有 runtime 錯誤`, r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}


{
  // G-20 ③④：成員打開沒參與專案的快覽——「錢」整段是鎖卡；「編輯階段」按了出貼著按鈕的拒絕卡（不是 toast）
  const r = (await mountAll('showcase', runtimePath, (state) => {
    media(1440)()
    const data = state.data as Record<string, unknown> & { projects: Array<Record<string, unknown>>; issues: Array<Record<string, unknown>> }
    data.me = 'lily'
    data.projects.forEach((p, i) => { p.owner = i === 0 ? 'lily' : 'yz' })
    data.issues.forEach((t) => { if (t.owner === 'lily') t.owner = 'yz' })
  }, { walk: false })) as unknown as Mounted
  const { one, all, click, toasts } = kit(r)
  await click(all('#rail .rail-i').find((b) => text(b.querySelector('em')) === '專案'), 80)
  const locked = all('[data-ssot-tbl="pmMtMine"] tbody tr.ssot-r').find((tr) => tr.querySelector('td[data-col="g20rev"] .masked'))
  await click(locked?.querySelector('.pm-mt-name'), 120)
  check('G-20 ③ 成員快覽（沒參與）：「錢」整段是鎖卡「金額限參與者查看」、沒有數字', /金額限參與者查看/.test(text(one('#drawer.on [data-g20-moneylock]'))) && !/\d{3}/.test(text(one('#drawer.on [data-g20-moneylock]'))), text(one('#drawer.on')).slice(0, 200))
  // assert-change: 第 26c 輪（Owner：權限死按鈕一律不畫）沒權限的成員看不到「編輯階段」，也就不會按到才出拒絕卡；仍要求不跳 toast
  check('G-20 ④ 成員：沒權限就不畫「編輯階段」（不是按了才擋，也不跳 toast）', !one('#drawer.on [data-g21-stage]') && !/只有專案負責人/.test(toasts()), text(one('#drawer.on')).slice(0, 200))
  check('G-20 ③④ 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}


{
  // 第三次修正：成員 1180 開專案快覽時「我的待處理」讓位；點列後焦點在表格，Enter 直接進專案
  const r = await mount(1180, true)
  const { one, all, click, key } = kit(r)
  await click(all('#rail .rail-i').find((b) => text(b.querySelector('em')) === '專案'), 80)
  check('成員 1180：快覽前頁內有「我的待處理」檢查器', !!one('#inner .ssot-split.open > aside.pmr-insp'))
  await click(all('[data-ssot-tbl="pmMtMine"] tbody tr.ssot-r .pm-mt-name')[0], 120)
  check('成員 1180：快覽開著時頁內檢查器讓位（g21-quick），關掉快覽再回來', r.root.classList.contains('g21-quick') && !!one('#drawer.on [data-g21-go]'))
  const active = (r.root.getRootNode() as ShadowRoot).activeElement || r.root.ownerDocument.activeElement
  check('點列後焦點留在表格（不是檢查器）', !!active && !!(active as HTMLElement).closest?.('[data-ssot-tbl="pmMtMine"]'), (active as HTMLElement | null)?.outerHTML?.slice(0, 80))
  await key('Enter', {}, one('[data-ssot-tbl="pmMtMine"]') || r.root, 120)
  check('Enter 直接進專案（不是再開一次快覽）', !one('[data-ssot-tbl="pmMtMine"]') && /^專案/.test(text(one('.gs-crumb'))), text(one('.gs-crumb')))
  await key('Escape', {}, r.root, 60)
  check('第三次修正 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}
{
  const r = await mount(1180, true)
  const { one, all, click, key } = kit(r)
  await click(all('#rail .rail-i').find((b) => text(b.querySelector('em')) === '專案'), 80)
  await click(all('[data-ssot-tbl="pmMtMine"] tbody tr.ssot-r .pm-mt-name')[0], 120)
  await click(one('#drawer.on .dr-x, #drawer.on [aria-label^="關閉"], #drClose'), 80)
  if (one('#drawer.on')) await key('Escape', {}, r.root, 80)
  check('成員 1180：關掉快覽後「我的待處理」回來', !one('#drawer.on') && !r.root.classList.contains('g21-quick') && !!one('#inner aside.pmr-insp'), [!!one('#drawer.on'), r.root.className])
  r.workbench.destroy()
}

console.log(`\n${pass}/${pass + fail} passed`)
if (fail) process.exit(1)
