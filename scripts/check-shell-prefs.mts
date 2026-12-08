/**
 * 新版介面第 25 輪 · 全域外殼前半（docx G-07、G-08、G-10、G-15、G-17）的畫面檢查。
 *
 *   npx tsx scripts/check-shell-prefs.mts [--runtime <舊 runtime.js>]
 *
 *   A G-07 基礎：佈景五個縮圖（滑過只預覽、不送出；點一下才存）、密度＋右側預覽（密集多放 40% 列）、
 *     登入後先到哪裡是新結構（舊值 desk 顯示「營運（今天）」）、鍵盤快捷鍵「查看全部」；
 *     存好在那一列寫「已存到你的帳號」，失敗在那一列寫「沒存成：原因」、不跳 toast、值換回原本的。
 *   B G-08 個人：顯示名稱就地文字框、n / 40、失焦即存（注音組字中 Enter 不送）；外部帳號只當連結帳號、
 *     連到 訊號 › 我的 LINE 與推播；右側是自己的變更紀錄（hover 精確時間）；hidden 的 signal.done 不出現。
 *   C 組織頁的 AI 每日備註：負責人有這一列、成員沒有（也沒有組織設定）。
 *   D G-10 帳號選單：佈景縮圖取代五個字按鈕；目前的有框、滑過的灰框；同一個選單有密度。
 *   E G-15：單則提示（一次只有一則）、復原＋倒數圈、剛剛做的事（最近 5 筆，過期寫已過期）；
 *     ⌘Z 在輸入框裡不是全站復原、在別處是；依序復原；資料庫模式送出帶 undoOf 的命令、先問伺服器能不能復原，
 *     伺服器說不行就不動資料、原因寫在浮層裡（不跳 toast）；伺服器擋下送出的復原 → 那一筆標回「不能復原」。
 *   F G-17：任務表最下面的「＋」列（Enter 建立、⌘Enter 建立並在右邊打開、Esc 取消、空白顯示在那一列）；
 *     確認浮層貼著按鈕、只有不可逆的才要打字確認。
 */
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { mountAll } from './operating-runtime-harness'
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

type Root = HTMLElement
type Mounted = { root: Root; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): Record<string, unknown> } }
type Call = { url: string; method: string; body: Record<string, unknown> | null }
type Reply = { status?: number; body?: unknown }

const g = globalThis as unknown as Record<string, unknown>

async function mount(opts: {
  viewer?: { email: string; actor: 'yz' | 'lily'; role: 'owner' | 'member'; canSwitchActor: boolean } | null
  settings?: Record<string, unknown> | null
  database?: boolean
  route?: (url: string, method: string, body: Record<string, unknown> | null) => Reply | undefined
  tweak?: (data: Record<string, unknown>) => void
}) {
  const calls: Call[] = []
  const r = (await mountAll('showcase', runtimePath, (state) => {
    g.innerHeight = 900
    g.innerWidth = 1440
    // 佈景套用時會派送 storage 事件（給同頁其他元件）；harness 沒補這個全域。
    const w = g.window as Record<string, unknown>
    for (const name of ['StorageEvent', 'KeyboardEvent', 'MouseEvent']) if (w[name] && !g[name]) g[name] = w[name]
    g.fetch = async (url: string, init?: { method?: string; body?: string }) => {
      const u = String(url), method = init?.method || 'GET'
      const body = init?.body ? JSON.parse(init.body) : null
      calls.push({ url: u, method, body })
      const res = (opts.route && opts.route(u, method, body)) || { status: 200, body: {} }
      const status = res.status ?? 200
      return { ok: status < 400, status, json: async () => res.body ?? {} }
    }
    const data = state.data as Record<string, unknown>
    if (opts.viewer) {
      data.me = opts.viewer.actor
      state.viewer = { ...opts.viewer, name: opts.viewer.actor === 'yz' ? '戴宇星' : 'Lily', defaultName: opts.viewer.actor === 'yz' ? '戴宇星' : 'Lily' }
    }
    if (opts.settings !== undefined) state.settings = opts.settings
    if (opts.database) state.dataSource = 'database'
    if (opts.tweak) opts.tweak(data)
  }, { walk: false })) as unknown as Mounted
  const one = (sel: string) => r.root.querySelector(sel) as HTMLElement | null
  const all = (sel: string) => Array.from(r.root.querySelectorAll(sel)) as HTMLElement[]
  const win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
  const click = async (el: Element | null | undefined, ms = 30) => { (el as HTMLElement | null)?.click(); await tick(ms) }
  const fire = (el: Element | null | undefined, type: string) => el?.dispatchEvent(new win.Event(type, { bubbles: false }))
  const key = (el: Element | null | undefined, k: string, extra: Record<string, unknown> = {}) => el?.dispatchEvent(new win.KeyboardEvent('keydown', { key: k, bubbles: true, ...extra }))
  return { r, calls, one, all, win, click, fire, key }
}
type Kit = Awaited<ReturnType<typeof mount>>

const ownerViewer = { email: 'owner@x.test', actor: 'yz' as const, role: 'owner' as const, canSwitchActor: false }
const lilyViewer = { email: 'lily@x.test', actor: 'lily' as const, role: 'member' as const, canSwitchActor: false }
const baseSettings = (owner: boolean, extra: Record<string, unknown> = {}) => ({
  basic: { 'ui.theme': 'glow', 'ui.density': 'comfortable', 'ui.landingWorkbench': 'journal' },
  personal: { 'profile.displayName': '宇星', 'journal.defaultSpace': 'team', 'calendar.googleSyncScope': 'mine', 'signal.done': 'SIG-1' },
  org: owner ? { 'org.displayName': '圓展', 'ai.dailyNotes': true } : { 'org.displayName': '圓展' },
  orgEditable: owner, orgUpdatedAt: null, seats: null, seatsEditable: false, orgChanges: null, visibility: [], degraded: false,
  personalChanges: [
    { at: '2026-12-05T13:40:00.000Z', key: 'profile.displayName', label: '工作台顯示名稱', before: '', after: '宇星' },
    { at: '2026-12-01T01:12:00.000Z', key: 'calendar.googleSyncScope', label: 'Google 行事曆同步範圍', before: 'all', after: 'mine' },
  ],
  catalog: OPERATING_SETTING_FIELDS.filter((f) => owner || f.key !== 'ai.dailyNotes'),
  ...extra,
})
async function openSettings(k: Kit, sec?: string) {
  await k.click(k.one('#userBtn'), 20)
  await k.click(k.all('.acct-i').find((b) => /設定/.test(text(b)) && /基礎/.test(text(b))), 30)
  if (sec) await k.click(k.one(`[data-os-sec="${sec}"]`), 30)
}
const settingsPatches = (calls: Call[]) => calls.filter((c) => c.url.includes('/api/company/settings') && c.method === 'PATCH')

/* ------------------------------------------------------------------ */
/* A／B／C／D 設定（負責人）                                              */
/* ------------------------------------------------------------------ */
{
  let failNext = false
  // 伺服器那一份：帳號裡存的是舊值 desk（第 25 輪之前存的），之後照收到的改。
  const stored = baseSettings(true, { basic: { 'ui.theme': 'glow', 'ui.density': 'comfortable', 'ui.landingWorkbench': 'desk' } })
  const k = await mount({
    viewer: ownerViewer,
    settings: JSON.parse(JSON.stringify(stored)),
    route: (u, method, body) => {
      if (u.includes('/api/company/settings') && method === 'PATCH') {
        if (failNext) { failNext = false; return { status: 503, body: { error: '資料庫暫時連不上' } } }
        const field = OPERATING_SETTING_FIELDS.find((f) => f.key === body?.key)
        if (field) (stored[field.section] as Record<string, unknown>)[field.key] = body?.value
        return { body: { settings: JSON.parse(JSON.stringify(stored)) } }
      }
      return undefined
    },
  })
  const { one, all, click, fire, key, calls, r } = k
  await openSettings(k)
  check('A 設定打開在「基礎」', !!one('[data-sp-page="basic"]'))
  const thumbs = all('[data-sp-thumbs="page"] [data-sp-theme]')
  check('A 佈景五個縮圖：柔光／白／橘／黑／品牌', thumbs.map((b) => text(b)).join('|') === '柔光|白|橘|黑|品牌', thumbs.map((b) => text(b)))
  check('A 目前的佈景（柔光）有框', thumbs[0]?.classList.contains('on') && thumbs.filter((b) => b.classList.contains('on')).length === 1)
  const black = thumbs.find((b) => b.dataset.spTheme === 'black')
  fire(black, 'mouseenter')
  await tick(10)
  check('A 滑過「黑」：灰框（預覽），不送出', black?.classList.contains('hov') && settingsPatches(calls).length === 0)
  fire(one('[data-sp-thumbs="page"]'), 'mouseleave')
  await tick(10)
  check('A 移開：預覽收回', !all('[data-sp-thumbs="page"] .hov').length)
  check('A 每列有一行說明（佈景：滑過縮圖就能預覽）', /滑過縮圖就能預覽整頁/.test(text(one('[data-sp-row="ui.theme"]'))))
  await click(all('[data-sp-thumbs="page"] [data-sp-theme]').find((b) => b.dataset.spTheme === 'black'), 60)
  const p1 = settingsPatches(calls).at(-1)
  check('A 點縮圖：存到帳號（ui.theme=black）', p1?.body?.key === 'ui.theme' && p1?.body?.value === 'black', p1)
  check('A 存好：那一列標題旁寫「已存到你的帳號」', /已存到你的帳號/.test(text(one('[data-sp-row="ui.theme"] b'))), text(one('[data-sp-row="ui.theme"]')))
  // 密度＋右側預覽
  check('A 右側預設是「預覽」：寬鬆', /寬鬆/.test(text(one('[data-sp-preview]'))) && all('[data-sp-preview] li').length === 7)
  await click(all('[data-sp-row="ui.density"] .seg button').find((b) => text(b) === '密集'), 60)
  check('A 選「密集」：右側預覽「同一張表多放 40% 列」', /密集 · 同一張表多放 40% 列/.test(text(one('[data-sp-preview]'))), text(one('[data-sp-preview]')))
  // 登入後先到哪裡
  const sel = one('[data-sp-row="ui.landingWorkbench"] select') as HTMLSelectElement | null
  check('A 登入後先到哪裡：新結構六項', !!sel && Array.from(sel.options).map((o) => o.text).join('|') === '日誌（今天）|營運（今天）|專案（所有專案）|金流（依角色）|訊號|AI', sel && Array.from(sel.options).map((o) => o.text))
  check('A 帳號裡存的舊值 desk：顯示「營運（今天）」', sel?.value === 'operating', sel?.value)
  check('A 沒有已下架的選項（工作台、容量、承諾）', !!sel && !Array.from(sel.options).some((o) => /工作台|容量|承諾/.test(o.text)))
  // 失敗：寫在那一列、不跳 toast、值換回來
  failNext = true
  if (sel) { sel.value = 'money'; sel.dispatchEvent(new k.win.Event('change', { bubbles: true })) }
  await tick(80)
  const landRow = one('[data-sp-row="ui.landingWorkbench"]')
  check('A 沒存成：那一列寫「沒存成：原因」', /沒存成：資料庫暫時連不上/.test(text(landRow)), text(landRow))
  check('A 沒存成：不跳 toast', !/資料庫暫時連不上/.test(text(one('#toasts'))), text(one('#toasts')))
  check('A 沒存成：值換回原本的', (one('[data-sp-row="ui.landingWorkbench"] select') as HTMLSelectElement | null)?.value === 'operating')
  // 快捷鍵
  check('A 鍵盤快捷鍵一列「查看全部」', !!one('[data-sp-keys]'))
  await click(one('[data-sp-keys]'), 40)
  check('A 「查看全部」打開快捷鍵一覽', /鍵盤快捷鍵/.test(text(one('#modalWrap.on'))) && /⌘K/.test(text(one('#modalWrap.on'))))
  await click(all('#modalWrap.on button').find((b) => /知道了/.test(text(b))), 20)
  // 右側變更紀錄
  await click(all('[data-sp-aside="basic"] .sp-tabs button').find((b) => text(b) === '變更紀錄'), 20)
  check('A 右側「變更紀錄」：你的個人設定變更', /你的個人設定變更/.test(text(one('[data-sp-aside="basic"]'))))

  // B 個人
  await click(one('[data-os-sec="personal"]'), 30)
  check('B 個人頁四列：顯示名稱、日誌預設空間、行事曆同步、外部帳號', all('[data-sp-page="personal"] .setrow').map((x) => x.dataset.spRow).join('|') === 'profile.displayName|journal.defaultSpace|calendar.googleSyncScope|external')
  check('B 隱藏設定（已處理的訊號）不出現在畫面', !/已處理的訊號|SIG-1/.test(text(one('#drawer'))))
  const name = one('[data-sp-name]') as HTMLInputElement | null
  check('B 顯示名稱是就地文字框、沒有儲存鈕、字數 2 / 40', !!name && name.value === '宇星' && /2 \/ 40/.test(text(one('.sp-name'))) && !all('[data-sp-row="profile.displayName"] button').length)
  if (name) { name.value = '宇星2'; name.dispatchEvent(new k.win.Event('input', { bubbles: true })) }
  check('B 打字時字數跟著變（不重畫、不吃字）', /3 \/ 40/.test(text(one('.sp-name'))) && one('[data-sp-name]') === name)
  key(name, 'Enter', { isComposing: true, keyCode: 229 })
  await tick(30)
  check('B 注音組字中按 Enter：不送出', !settingsPatches(calls).some((c) => c.body?.key === 'profile.displayName'))
  fire(name, 'blur')
  await tick(60)
  const pn = settingsPatches(calls).filter((c) => c.body?.key === 'profile.displayName').at(-1)
  check('B 失焦即存：profile.displayName', pn?.body?.value === '宇星2', pn)
  check('B 存好：「已存到你的帳號」', /已存到你的帳號/.test(text(one('[data-sp-row="profile.displayName"] b'))))
  const ext = one('[data-sp-ext]')
  check('B 外部帳號：只當連結帳號，連到 訊號 › 我的 LINE 與推播', /只當連結帳號，不用來登入/.test(text(one('[data-sp-row="external"]'))) && /訊號 › 我的 LINE 與推播/.test(text(ext)))
  const changes = all('[data-sp-aside="personal"] [data-sp-change]')
  check('B 右側：你的個人設定變更（舊 → 新）', changes.length === 2 && /顯示名稱：（空白） → 宇星/.test(text(changes[0])) && /Google 行事曆同步範圍：同步全部事件 → 只同步與我相關/.test(text(changes[1])), changes.map((c) => text(c)))
  check('B 右側：hover 看得到精確時間', /^\d{4}\/\d\d\/\d\d \d\d:\d\d:\d\d$/.test(changes[0]?.querySelector('time')?.getAttribute('title') || ''), changes[0]?.querySelector('time')?.getAttribute('title'))
  await click(ext, 60)
  check('B 按連結：關掉設定、到訊號的「我的 LINE 與推播」', !one('#drawer.on') && /我的 LINE 與推播/.test(text(one('#inner'))), text(one('#inner')).slice(0, 80))

  // C 組織頁 AI 每日備註（負責人）
  await openSettings(k, 'org')
  const ai = one('[data-sp-row="ai.dailyNotes"]')
  check('C 負責人：組織頁有「AI 每日備註」開關', !!ai && /AI 每日備註/.test(text(ai)) && all('[data-sp-row="ai.dailyNotes"] .seg button').length === 2)
  await click(all('[data-sp-row="ai.dailyNotes"] .seg button').find((b) => text(b) === '關'), 60)
  const pa = settingsPatches(calls).at(-1)
  check('C 關掉：送 ai.dailyNotes=false', pa?.body?.key === 'ai.dailyNotes' && pa?.body?.value === false, pa)

  // D 帳號選單（G-10）
  await click(one('#drClose') || one('.drawer .x'), 20)
  await click(one('#userBtn'), 30)
  const menu = one('#acctMenu [data-sp-menu]')
  check('D 帳號選單：佈景縮圖（五個）＋密度，沒有原本的五個字按鈕', !!menu && all('#acctMenu [data-sp-thumbs="menu"] [data-sp-theme]').length === 5 && !all('#acctMenu .gs-am-r').some((x) => /佈景/.test(text(x))) && /密度/.test(text(menu)), text(menu))
  check('D 標「存到你的帳號」、底部一行色彩代號說明', /存到你的帳號/.test(text(menu)) && /四個主題（白 \/ 橘 \/ 黑 \/ 品牌）沿用同一組色彩代號/.test(text(menu)))
  const mBrand = all('#acctMenu [data-sp-theme]').find((b) => b.dataset.spTheme === 'brand')
  const before = settingsPatches(calls).length
  fire(mBrand, 'mouseenter')
  await tick(10)
  check('D 滑過「品牌」：灰框預覽、不送出', mBrand?.classList.contains('hov') && settingsPatches(calls).length === before)
  await click(mBrand, 60)
  check('D 點「品牌」：存到帳號', settingsPatches(calls).at(-1)?.body?.value === 'brand')
  check('A～D 沒有執行期錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* C 成員：沒有組織設定、也沒有 AI 每日備註 */
{
  const k = await mount({ viewer: lilyViewer, settings: baseSettings(false) })
  await openSettings(k, 'org')
  check('C 成員：左樹沒有組織、頁面沒有 AI 每日備註', !k.one('[data-os-sec="org"]') && !k.one('[data-sp-row="ai.dailyNotes"]') && !/AI 每日備註/.test(text(k.r.root)))
  k.r.workbench.destroy()
}

/* 介面示例（沒有帳號）：縮圖可以預覽、不存到帳號 */
{
  const k = await mount({ settings: null })
  await k.click(k.one('#userBtn'), 30)
  check('D 介面示例：選單寫「介面示例 · 不存到帳號」', /介面示例 · 不存到帳號/.test(text(k.one('#acctMenu [data-sp-menu]'))))
  await k.click(k.all('#acctMenu [data-sp-theme]').find((b) => b.dataset.spTheme === 'white'), 40)
  check('D 介面示例：點縮圖不送到伺服器', !settingsPatches(k.calls).length)
  k.r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* E G-15 + F G-17（示範資料）                                           */
/* ------------------------------------------------------------------ */
async function toTasks(k: Kit) {
  k.r.workbench.navigate('project', 0)
  await tick(60)
  await k.click(k.all('nav button').find((b) => text(b).startsWith('柏翰')), 60)
  await k.click(k.all('nav button').find((b) => /^任務/.test(text(b))), 60)
}
const issuesOf = (k: Kit) => (k.r.workbench.snapshot().issues || []) as Array<{ id: string; t: string; owner: string; due: string }>
async function addTask(k: Kit, title: string, extra: Record<string, unknown> = {}) {
  const input = k.one('[data-if-add] .if-in') as HTMLInputElement | null
  if (input) { input.focus(); input.value = title }
  k.key(input, 'Enter', extra)
  await tick(80)
}
{
  const k = await mount({ viewer: ownerViewer, settings: baseSettings(true) })
  const { one, all, click, key, r } = k
  await toTasks(k)
  const addTr = one('[data-ssot-tbl="pmTk"] tbody tr.if-add-tr:last-child')
  check('F 任務表最下面有「＋」列（表格上方的快速新增框拿掉）', !!addTr && !one('.pm-tk-quick'), !!addTr)
  check('F 「＋」列：負責、期限是膠囊；說明「Enter 建立 · Tab 下一欄 · ⌘Enter 建立並在右邊打開 · Esc 取消」', all('[data-if-add] [data-if-chip]').map((c) => c.dataset.ifChip).join('|') === 'owner|due' && /Enter 建立 · Tab 下一欄 · ⌘Enter 建立並在右邊打開 · Esc 取消/.test(text(one('[data-if-add] .if-hint'))))
  const n0 = issuesOf(k).length
  await addTask(k, '')
  check('F 空白按 Enter：錯誤寫在那一列、不建立、不跳 toast', issuesOf(k).length === n0 && /先打一個標題/.test(text(one('[data-if-add] .if-err'))) && !/先打一個標題/.test(text(one('#toasts'))))
  // 膠囊：負責換人、期限
  const owner = one('[data-if-chip="owner"] select') as HTMLSelectElement | null
  if (owner) { owner.value = 'lily'; owner.dispatchEvent(new k.win.Event('change', { bubbles: true })) }
  const due = one('[data-if-chip="due"] input') as HTMLInputElement | null
  if (due) { due.value = '2026-12-15'; due.dispatchEvent(new k.win.Event('change', { bubbles: true })) }
  await tick(20)
  check('F 膠囊顯示選的值：負責 · Lily、期限 · 12/15', /負責 · Lily/.test(text(one('[data-if-chip="owner"]'))) && /期限 · 12\/15/.test(text(one('[data-if-chip="due"]'))))
  await addTask(k, '教育訓練錄影上傳')
  const made = issuesOf(k).find((i) => i.t === '教育訓練錄影上傳')
  check('F Enter 建立：負責與期限照膠囊', made?.owner === 'lily' && made?.due === '2026-12-15', made)
  check('F 建立後焦點回到「＋」列、可以接著打下一筆，膠囊回到預設', r.root.ownerDocument.activeElement === one('[data-if-add] .if-in') && /負責 · 戴宇星/.test(text(one('[data-if-chip="owner"]'))))
  // E：單則提示＋復原＋倒數圈
  const toasts = all('#toasts .toast')
  check('E 提示一次只有一則', toasts.length === 1, toasts.map((t) => text(t)))
  check('E 提示寫「做了什麼」，有「復原」與倒數圈', /教育訓練錄影上傳/.test(text(toasts[0])) && !!toasts[0]?.querySelector('button.undo') && !!toasts[0]?.querySelector('.gu-ring'))
  // ⌘Z 在輸入框裡：不是全站復原
  key(one('[data-if-add] .if-in'), 'z', { metaKey: true })
  await tick(40)
  check('E 游標在輸入框：⌘Z 不復原剛建立的那一筆', issuesOf(k).some((i) => i.t === '教育訓練錄影上傳'))
  await addTask(k, '第二件')
  await addTask(k, '第三件')
  await click(one('#toasts .gu-ring'), 30)
  const rows = all('.gu-pop [data-gu-row]')
  check('E 剛剛做的事：最新在上、三筆都能復原', rows.length === 3 && /第三件/.test(text(rows[0])) && rows.every((x) => x.dataset.guState === 'ok'), rows.map((x) => text(x)))
  check('E 浮層底部：⌘Z 復原上一步', /⌘Z 復原上一步/.test(text(one('.gu-pop'))))
  // 依序：按第二筆（第二件）的復原 → 第三件、第二件都復原，第一筆還在
  await click(all('.gu-pop [data-gu-undo]')[1], 80)
  check('E 按較早那一筆的「復原」：從最新一筆依序復原到它', !issuesOf(k).some((i) => i.t === '第三件' || i.t === '第二件') && issuesOf(k).some((i) => i.t === '教育訓練錄影上傳'))
  check('E 復原後的提示：「已復原 2 筆」', /已復原 2 筆/.test(text(one('#toasts'))), text(one('#toasts')))
  // ⌘Z 在別處：全站復原最新一筆
  ;(r.root.ownerDocument.activeElement as HTMLElement | null)?.blur?.()
  key(one('.main') || r.root, 'z', { metaKey: true })
  await tick(80)
  check('E 游標不在輸入框：⌘Z 復原最新一筆', !issuesOf(k).some((i) => i.t === '教育訓練錄影上傳'))
  // 焦點掉到 body（復原後表格重畫）時再按 ⌘Z：仍復原下一筆
  await addTask(k, '焦點測試一')
  await addTask(k, '焦點測試二')
  const bodyZ = async () => {
    ;(r.root.ownerDocument.activeElement as HTMLElement | null)?.blur?.()
    r.root.ownerDocument.body.dispatchEvent(new k.win.KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true }))
    await tick(120)
  }
  await bodyZ()
  check('E 焦點在 body 按 ⌘Z：復原最新一筆', !issuesOf(k).some((i) => i.t === '焦點測試二') && issuesOf(k).some((i) => i.t === '焦點測試一'), r.root.ownerDocument.activeElement?.tagName)
  check('E 復原後焦點在 body', r.root.ownerDocument.activeElement === r.root.ownerDocument.body)
  await bodyZ()
  check('E 焦點仍在 body 再按一次 ⌘Z：復原下一筆', !issuesOf(k).some((i) => i.t === '焦點測試一'))
  // ⌘Enter 建立並在右邊打開
  await addTask(k, '右邊打開的任務', { metaKey: true })
  const opened = issuesOf(k).find((i) => i.t === '右邊打開的任務')
  const selRow = one('[data-ssot-tbl="pmTk"] tr.ssot-r.on')
  check('F ⌘Enter：建立並在右邊的檢查器打開（選到新的那一列）', !!opened && /右邊打開的任務/.test(text(selRow)) && /檢查器/.test(text(one('.pm-tk-side .ssot-seg button.on'))), [text(selRow), text(one('.pm-tk-side .ssot-seg button.on'))])
  // Esc 取消
  const input = one('[data-if-add] .if-in') as HTMLInputElement | null
  if (input) { input.focus(); input.value = '打一半' }
  key(input, 'Escape')
  await tick(20)
  check('F Esc：清掉、不建立', input?.value === '' && !issuesOf(k).some((i) => i.t === '打一半'))
  // F：右側「新任務 · 正在建立」
  const pin = one('[data-if-add] .if-in') as HTMLInputElement | null
  if (pin) { pin.focus(); pin.value = '預覽中的任務'; pin.dispatchEvent(new k.win.Event('input', { bubbles: true })) }
  await tick(20)
  const pv = one('.pm-tk-side .if-preview')
  check('F 打字時右側先顯示「新任務 · 正在建立」：標題、專案、負責、期限、狀態、大小、預期產出', !!pv && /新任務 · 正在建立/.test(text(pv)) && /預覽中的任務/.test(text(pv)) && ['專案', '負責', '期限', '狀態', '大小', '預期產出'].every((w) => text(pv).includes(w)) && one('.pm-tk-side')?.classList.contains('if-previewing'), text(pv))
  check('F 預覽只是畫面：還沒建立任何東西', !issuesOf(k).some((i) => i.t === '預覽中的任務'))
  key(pin, 'Escape')
  await tick(20)
  check('F Esc 取消：右側回到原本的內容', !one('.pm-tk-side .if-preview') && !one('.pm-tk-side')?.classList.contains('if-previewing'))
  // F：任務列刪除 → 貼著「…」的確認浮層（30 天內可還原）
  const delRow = all('[data-ssot-tbl="pmTk"] tr.ssot-r').find((tr) => /右邊打開的任務/.test(text(tr)))
  const more = delRow?.querySelector('.if-rowact') as HTMLElement | null
  check('F 任務列尾有「…」', !!more)
  await click(more, 30)
  await click(one('.gs-pop.if-menu [data-if-mi]'), 30)
  const dpop = one('.gs-pop.if-confirm')
  check('F 刪除：貼著的確認浮層「刪除「…」？30 天內可以從「紀錄」還原。」、不用打字', !!dpop && /刪除「右邊打開的任務」？/.test(text(dpop)) && /30 天內可以從「紀錄」還原/.test(text(dpop)) && !dpop.querySelector('[data-if-word]') && !one('#modalWrap.on'), text(dpop))
  await click(dpop?.querySelector('[data-if-ok]'), 60)
  check('F 確認刪除：任務不見、提示有「復原」', !issuesOf(k).some((i) => i.t === '右邊打開的任務') && /刪除/.test(text(one('#toasts'))) && !!one('#toasts button.undo'))
  await click(one('#toasts button.undo'), 80)
  check('F 刪除後按復原：任務回來', issuesOf(k).some((i) => i.t === '右邊打開的任務'))
  // 過期：把時鐘撥快 11 分鐘
  const realNow = Date.now
  Date.now = () => realNow() + 11 * 60 * 1000
  await click(one('#toasts .gu-ring') || null, 20)
  if (!one('.gu-pop')) {
    ;(r.root.ownerDocument.activeElement as HTMLElement | null)?.blur?.()
    key(one('.main') || r.root, 'z', { metaKey: true })
    await tick(40)
  }
  check('E 超過 10 分鐘：寫「已過期」、⌘Z 不再復原', /已過期/.test(text(one('.gu-pop'))) && issuesOf(k).some((i) => i.t === '右邊打開的任務'), text(one('.gu-pop')))
  Date.now = realNow
  check('E／F 沒有執行期錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* E 資料庫模式：復原送出帶 undoOf 的命令；伺服器說不行就不動                          */
/* ------------------------------------------------------------------ */
{
  // 假伺服器照 operating-undo.service 的規則回答：只認自己建立的、依序（比它新的沒復原就是 not_latest）、
  // 被別人改過的（blocked）不行、已復原的回 already_undone；送來的復原也照同一套判斷，不行就拒絕。
  const server = { version: 5, created: [] as string[], undone: new Set<string>(), blocked: new Set<string>(), rejectNext: false, posts: [] as Array<Array<Record<string, unknown>>> }
  const statusOf = (ref: string) => {
    if (server.undone.has(ref)) return { ref, status: 'already_undone', message: '這一筆已經復原過了。' }
    if (!server.created.includes(ref)) return { ref, status: 'unknown', message: '找不到這一筆，或不是你做的；只能復原自己做的事。' }
    if (server.blocked.has(ref)) return { ref, status: 'changed_by_other', message: '別人之後改過同一筆，不能復原。' }
    const newer = server.created.slice(server.created.indexOf(ref) + 1).filter((x) => !server.undone.has(x))
    if (newer.length) return { ref, status: 'not_latest', message: '要先復原比它新的那一筆。' }
    return { ref, status: 'ok', message: null }
  }
  const k = await mount({
    viewer: ownerViewer, settings: baseSettings(true), database: true,
    route: (u, method, body) => {
      if (u.endsWith('/api/company/operating/commands') && method === 'POST') {
        const cmds = (body?.commands || []) as Array<Record<string, unknown>>
        server.posts.push(cmds)
        server.version++
        const applied: unknown[] = [], rejected: unknown[] = []
        for (const c of cmds) {
          if (c.undoOf) {
            const st = statusOf(String(c.undoOf))
            if (server.rejectNext) { server.rejectNext = false; server.blocked.add(String(c.undoOf)); rejected.push({ clientRef: c.clientRef, code: 'undo_refused', message: '別人之後改過同一筆，不能復原。' }); continue }
            if (st.status !== 'ok') { rejected.push({ clientRef: c.clientRef, code: 'undo_refused', message: st.message }); continue }
            server.undone.add(String(c.undoOf))
          } else if (c.ent === 'TODO') server.created.push(String(c.clientRef))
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
  const { one, all, click, calls, r } = k
  const blur = () => (r.root.ownerDocument.activeElement as HTMLElement | null)?.blur?.()
  const cmdZ = async (ms = 1500) => { blur(); k.key(one('.main') || r.root, 'z', { metaKey: true }); await tick(ms) }
  const undoPosts = () => server.posts.flat().filter((c) => c.undoOf)
  await toTasks(k)
  await addTask(k, '資料庫模式的任務')
  await tick(400)
  const created = server.posts.flat().find((c) => c.ent === 'TODO' && c.label === '資料庫模式的任務')
  check('E（資料庫）建立：送出一筆命令', !!created, server.posts.map((p) => p.map((c) => c.label)))
  // 被別人改過 → 伺服器說不行：不動資料、不送復原、原因寫在浮層
  server.blocked.add(String(created?.clientRef))
  await click(one('#toasts .toast button.undo'), 600)
  check('E（資料庫）復原前先問伺服器（只帶自己那一筆的代號）', calls.some((c) => c.url.includes('/api/company/operating/undo?refs=') && c.url.includes(encodeURIComponent(String(created?.clientRef)))))
  check('E（資料庫）伺服器說不行：資料不動、沒有送出復原', issuesOf(k).some((i) => i.t === '資料庫模式的任務') && !undoPosts().length)
  check('E（資料庫）原因不跳 toast', !/別人之後改過/.test(text(one('#toasts'))))
  await cmdZ(400)
  check('E（資料庫）⌘Z：最新一筆不能復原 → 打開剛剛做的事，寫「不能復原」與原因', /不能復原/.test(text(one('.gu-pop'))) && /別人之後改過同一筆/.test(text(one('.gu-pop'))), text(one('.gu-pop')))

  // 依序（#56）：連建三筆，較早的那筆也有「復原」；按它＝從最新依序復原到它
  for (const t of ['依序甲', '依序乙', '依序丙']) { await addTask(k, t); await tick(300) }
  const refOf = (t: string) => String(server.posts.flat().find((c) => c.label === t)?.clientRef)
  await click(one('#toasts .gu-ring'), 600)
  const rowsNow = all('.gu-pop [data-gu-row]')
  const rowOfT = (t: string) => rowsNow.find((x) => text(x).includes(t))
  check('E（資料庫）伺服器說較早的「要先復原比它新的」：浮層仍然每一筆都有「復原」', ['依序甲', '依序乙', '依序丙'].every((t) => !!rowOfT(t)?.querySelector('[data-gu-undo]')), rowsNow.map((x) => x.dataset.guState + ':' + text(x)))
  await click(rowOfT('依序甲')?.querySelector('[data-gu-undo]'), 10)
  let doneToast = ''
  for (let i = 0; i < 60 && !/已復原 3 筆/.test(doneToast); i++) { await tick(100); doneToast = text(one('#toasts')) }
  const order = undoPosts().map((c) => c.undoOf)
  check('E（資料庫）按「依序甲」的復原：丙 → 乙 → 甲 一筆一筆送（每筆都帶 undoOf）', JSON.stringify(order) === JSON.stringify([refOf('依序丙'), refOf('依序乙'), refOf('依序甲')]), order)
  check('E（資料庫）每一筆復原各自送出（伺服器逐筆依序檢查）', server.posts.filter((p) => p.some((c) => c.undoOf)).every((p) => p.filter((c) => c.undoOf).length === 1))
  check('E（資料庫）三筆都不見了、提示「已復原 3 筆」', !issuesOf(k).some((i) => /依序/.test(i.t)) && /已復原 3 筆/.test(doneToast), doneToast)

  // 連按兩次 ⌘Z：第二次直接復原下一筆，不開清單
  for (const t of ['連按丁', '連按戊']) { await addTask(k, t); await tick(300) }
  // 點浮層外面關掉清單（外殼在 mousedown 收浮層）
  one('.main')?.dispatchEvent(new k.win.MouseEvent('mousedown', { bubbles: true }))
  await tick(20)
  blur()
  k.key(one('.main') || r.root, 'z', { metaKey: true })
  await tick(30)
  k.key(one('.main') || r.root, 'z', { metaKey: true })
  await tick(4000)
  check('E（資料庫）連按兩次 ⌘Z：兩筆都復原（第二次直接復原下一筆）', !issuesOf(k).some((i) => /連按/.test(i.t)) && server.undone.has(refOf('連按戊')) && server.undone.has(refOf('連按丁')), [...server.undone].length)
  check('E（資料庫）第二次 ⌘Z 沒有打開清單', !one('.gs-pop.gu-pop'))

  // 送出的復原被伺服器擋下 → 那一筆標回不能復原、寫原因
  await addTask(k, '會被擋的任務')
  await tick(400)
  server.rejectNext = true
  await click(one('#toasts .toast button.undo'), 3000)
  check('E（資料庫）伺服器擋下復原：存檔膠囊寫「沒存進去」', /沒存進去/.test(text(one('#gsSave'))), text(one('#gsSave')))
  await cmdZ(600)
  const blockedRow = all('.gu-pop [data-gu-row]').find((x) => /會被擋的任務/.test(text(x)))
  check('E（資料庫）被擋的那一筆標回「不能復原」、寫原因', blockedRow?.dataset.guState === 'blocked' && /別人之後改過同一筆/.test(text(one('.gu-pop'))), [all('.gu-pop [data-gu-row]').map((x) => x.dataset.guState + ':' + text(x)), text(one('#gsSave'))])
  check('E（資料庫）沒有執行期錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* F 不可逆才打字：凍結 Evidence Repo（freezeRepo → typeToConfirm）改成貼著按鈕、要打版本號的浮層 */
{
  const k = await mount({
    viewer: ownerViewer, settings: baseSettings(true),
    // 結案檢查全過（README、驗收證據、成本明細、結案回顧、交付標準），才走得到凍結這一步。
    tweak: (data) => {
      const repos = data.repos as Record<string, { readme: string; tree: Array<Record<string, unknown>>; frozen?: boolean }>
      const r = repos['PRJ-2026-004']
      if (r) {
        r.readme = r.readme || '# 柏翰 · Google Workspace 導入'
        r.frozen = false
        for (const dir of ['04_evidence', '05_finance', '06_retro']) if (!r.tree.some((f) => f.dir === dir)) r.tree.push({ dir, f: dir + '.md', note: '', st: 'ok' })
      }
      const p = (data.projects as Array<{ id: string; delivery: unknown[] }>).find((x) => x.id === 'PRJ-2026-004')
      if (p && !(p.delivery || []).length) p.delivery = [{ t: '驗收單簽回', ok: true }]
    },
  })
  const { one, all, click, r } = k
  const snap = () => r.workbench.snapshot() as unknown as { repos: Record<string, { frozen?: boolean; readme: string; tree: Array<{ dir: string; f: string }> }>; projects: Array<{ id: string; t: string; delivery: unknown[] }> }
  const pid = 'PRJ-2026-004'
  const repo = snap().repos?.[pid]
  const proj = snap().projects.find((p) => p.id === pid)
  check('（示範資料有柏翰的 Evidence Repo）', !!repo && !!proj)
  k.r.workbench.navigate('project', 0)
  await tick(60)
  await click(all('nav button').find((b) => text(b).startsWith('柏翰')), 60)
  await click(all('nav button').find((b) => /^檔案/.test(text(b))), 60)
  await click(all('button').find((b) => text(b) === 'Evidence Repo'), 60)
  const freeze = one('[data-pmt-freeze]') as HTMLButtonElement | null
  check('（找得到凍結按鈕）', !!freeze, text(one('#inner')).slice(0, 120))
  check('（結案檢查全過，凍結按鈕可以按）', !!freeze && !freeze.disabled, freeze?.outerHTML.slice(0, 160))
  if (freeze && !freeze.disabled) {
    await click(freeze, 40)
    const pop = one('.gs-pop.if-confirm')
    const word = pop?.querySelector('[data-if-word]') as HTMLInputElement | null
    const ok = pop?.querySelector('[data-if-ok]') as HTMLButtonElement | null
    check('F 不可逆（凍結版本）：貼著按鈕的浮層、要打版本號、確認鈕先停用', !!pop && !!word && !!ok?.disabled && !one('#modalWrap.on'), text(pop))
    if (word) { word.value = 'v1'; word.dispatchEvent(new k.win.Event('input', { bubbles: true })) }
    check('F 打錯：還是不能確認', !!ok?.disabled)
    if (word) { word.value = word.placeholder; word.dispatchEvent(new k.win.Event('input', { bubbles: true })) }
    check('F 打對：可以確認', ok?.disabled === false)
    await click(ok, 60)
    check('F 確認後才凍結', !!(r.workbench.snapshot() as unknown as { repos: Record<string, { frozen?: boolean }> }).repos[pid]?.frozen)
  }
  check('F（凍結）沒有執行期錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* F 確認浮層：貼著按鈕；只有不可逆的才打字確認（共用元件 ifConfirm）              */
/* ------------------------------------------------------------------ */
{
  const SEATS = [
    { id: '00000000-0000-4000-8000-000000000001', email: 'owner@x.test', displayName: '宇星', actor: 'yz', role: 'owner', canSwitchActor: false, status: 'ACTIVE', locked: true, lastSeenAt: null },
    { id: '00000000-0000-4000-8000-000000000002', email: 'lily@x.test', displayName: 'Lily', actor: 'lily', role: 'member', canSwitchActor: false, status: 'ACTIVE', locked: false, lastSeenAt: null },
  ]
  const k = await mount({ viewer: ownerViewer, settings: baseSettings(true, { seats: SEATS, seatsEditable: true, orgChanges: [] }), route: (u) => (u.includes('/settings/seats') ? { body: { seats: SEATS, changes: [] } } : undefined) })
  const { one, all, click } = k
  await openSettings(k, 'seats')
  const row = all('[data-seat-row]').find((x) => /lily@x\.test/.test(text(x)))
  await click(Array.from(row?.querySelectorAll('button') || []).find((b) => text(b) === '停用'), 40)
  const pop = one('.gs-pop.if-confirm')
  check('F 停用：確認是貼著按鈕的小浮層（不是表格下面的一列、不罩灰）', !!pop && pop.classList.contains('os-ask') && !one('.os-wrap + .os-confirm') && !one('#modalWrap.on'))
  check('F 浮層：標題、說明（資料保留）、確認／取消；可逆的不要打字', /停用「lily@x\.test」？/.test(text(pop)) && /資料保留/.test(text(pop)) && !pop?.querySelector('[data-if-word]'))
  await click(pop?.querySelector('[data-if-cancel]'), 30)
  check('F 取消：浮層關掉、沒有送出', !one('.gs-pop.if-confirm') && !k.calls.some((c) => c.url.includes('/settings/seats') && c.method === 'POST'))
  k.r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* G 第 26 輪補缺 26a：被拒的樂觀提示原地改成原因；只能新增的留言不提供復原           */
/* ------------------------------------------------------------------ */
{
  const server = { version: 9, posts: [] as Array<Array<Record<string, unknown>>> }
  const REASON = '你在這個專案只能檢視，不能新增任務。'
  const k = await mount({
    viewer: ownerViewer, settings: baseSettings(true), database: true,
    route: (u, method, body) => {
      if (u.endsWith('/api/company/operating/commands') && method === 'POST') {
        const cmds = (body?.commands || []) as Array<Record<string, unknown>>
        server.posts.push(cmds)
        const applied: unknown[] = [], rejected: unknown[] = []
        for (const c of cmds) {
          const bad = ((c.changes || []) as Array<{ after?: { t?: string } }>).some((x) => x.after?.t === '會被拒的任務')
          if (bad) rejected.push({ clientRef: c.clientRef, code: 'forbidden', message: REASON })
          else applied.push(c.clientRef)
        }
        if (applied.length) server.version++
        return { body: { version: server.version, applied, rejected } }
      }
      if (u.endsWith('/api/company/operating/commands')) return { body: { version: server.version } }
      if (u.includes('/api/company/operating/undo')) {
        const refs = decodeURIComponent(u.split('refs=')[1] || '').split(',')
        return { body: { items: refs.map((ref) => ({ ref, status: 'ok', message: null })) } }
      }
      if (u.endsWith('/api/company/operating/store')) return { body: { version: server.version, store: {}, editors: {} } }
      return undefined
    },
  })
  const { one, all, click, r } = k
  const blur = () => (r.root.ownerDocument.activeElement as HTMLElement | null)?.blur?.()
  await toTasks(k)
  // 記下提示位置出現過的每一則（樂觀的成功提示 → 被拒後換成原因）
  const seen: string[] = []
  const box0 = one('#toasts')
  const mo = box0 ? new k.win.MutationObserver(() => { for (const t of Array.from(box0.querySelectorAll('.toast'))) { const v = (t.classList.contains('gu-bad') ? 'BAD:' : 'OK:') + text(t); if (seen[seen.length - 1] !== v) seen.push(v) } }) : null
  if (mo && box0) mo.observe(box0, { childList: true, subtree: true })
  await addTask(k, '會被拒的任務')
  await tick(1200)
  mo?.disconnect()
  const optimistic = seen.find((v) => v.startsWith('OK:')) || ''
  const toasts = all('#toasts .toast')
  check('G 樂觀提示先出現（新增…會被拒的任務），被拒後才換成原因', /會被拒的任務/.test(optimistic) && seen.indexOf(optimistic) < seen.findIndex((v) => v.startsWith('BAD:')), seen)
  check('G 被伺服器拒絕：同一個提示位置換成拒絕原因（只有一則、沒有「復原」）', toasts.length === 1 && toasts[0].classList.contains('gu-bad') && /沒存進去/.test(text(toasts[0])) && text(toasts[0]).includes(REASON) && !one('#toasts button.undo'), toasts.map((t) => t.className + ':' + text(t)))
  check('G 不會同時留著「新增…」的成功提示', !all('#toasts .toast').some((t) => /新增/.test(text(t)) && !t.classList.contains('gu-bad')))
  blur()
  k.key(one('.main') || r.root, 'z', { metaKey: true })
  await tick(400)
  const rejRow = all('.gu-pop [data-gu-row]').find((x) => /會被拒的任務/.test(text(x)))
  check('G 被拒的那一筆在「剛剛做的事」標成不能復原（伺服器上本來就沒有它）', rejRow?.dataset.guState === 'blocked' && !server.posts.flat().some((c) => c.undoOf), [rejRow?.dataset.guState, text(one('.gu-pop'))])
  one('.main')?.dispatchEvent(new k.win.MouseEvent('mousedown', { bubbles: true }))
  await tick(20)

  // 只能新增的留言（議題串）：提示沒有「復原」、寫原因；⌘Z 不送復原、清單寫「不能復原」與原因
  k.r.workbench.navigate('project', 0)
  await tick(60)
  await click(all('nav button').find((b) => text(b).startsWith('柏翰')), 60)
  await click(one('.pm-tree [data-pm-tree-tab="chat"]'), 60)
  await click(all('.gs-hr .pm-subnav button, .pmd-top .pm-subnav button').find((b) => text(b) === '議題'), 60)
  await click(all('[data-ssot-tbl="pmtTh"] tr.ssot-r').find((tr) => /導入設定討論/.test(text(tr)))?.querySelector('td'), 60)
  const box = one('#msgBox') as HTMLTextAreaElement | null
  check('（找得到議題串的留言框）', !!box, text(one('[data-pmt-conv]')).slice(0, 80))
  const thMsgs = () => (((r.workbench.snapshot().threads || []) as Array<{ id: string; msgs: Array<{ x: string }> }>).find((t) => t.id === 'TH3')?.msgs || [])
  const n0 = thMsgs().length
  if (box) box.value = 'R26a 議題串留言'
  await click(one('[data-pmt-th-send]'), 600)
  const tt = one('#toasts .toast')
  check('G 議題串留言送出：議題串多一則', thMsgs().length === n0 + 1 && thMsgs().some((m) => m.x === 'R26a 議題串留言'), thMsgs().length)
  check('G 留言的提示沒有「復原」、寫「送出後不能收回」', !!tt && !tt.querySelector('button.undo') && /送出後不能收回/.test(text(tt)), tt?.outerHTML.slice(0, 300))
  const posts0 = server.posts.length
  blur()
  k.key(one('.main') || r.root, 'z', { metaKey: true })
  await tick(600)
  const msgRow = all('.gu-pop [data-gu-row]')[0]
  check('G ⌘Z 對留言：不送復原、留言還在、清單寫不能復原與原因', !server.posts.slice(posts0).flat().some((c) => c.undoOf) && thMsgs().some((m) => m.x === 'R26a 議題串留言') && msgRow?.dataset.guState === 'blocked' && /留言送出後不能收回/.test(text(one('.gu-pop'))), [msgRow?.dataset.guState, text(one('.gu-pop'))])
  check('G 沒有執行期錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

console.log(`\n${fail ? 'FAIL' : 'PASS'}  check-shell-prefs: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
