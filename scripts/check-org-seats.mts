/**
 * 成員與席位改由組織設定管理（PLN-077 第 32 輪 · G-09、G-11 · Owner #30、#46）。
 *
 *   npx tsx scripts/check-org-seats.mts
 *
 * 伺服器端（表為空時 bootstrap、停用後下一次請求失去存取、成員打 API 被拒、負責人席位鎖住、
 * 稽核紀錄）由 ops:roundtrip 的 scripts/check-seat-roundtrip.ts 對拋棄式資料庫驗。這一支不碰資料庫：
 *   S1 bootstrap 名單：兩個環境變數合成一份，席位與登入白名單都和現在一致（純函式）。
 *   S2 每請求快取：Next 伺服器裡沒有快取或快取過期 → 沒有席位（收緊）；腳本沿用環境變數。
 *   S3 負責人畫面：成員與席位表有「最近登入」、新增成員、停用／恢復；負責人那一列鎖住、沒有按鈕。
 *   S4 共用帳號停用要確認兩次，送出時帶 confirmShared；一般成員停用確認一次。
 *   S5 新增成員送出 email＋顯示名，角色不能選（只有成員）。
 *   S6 共用帳號（看得到組織設定、不能管席位）：伺服器不給名單，畫面沒有表、沒有按鈕。
 *   S7 G-11 頁首：「你是 Lily · 成員」「登入帳號已綁定 · 不能切換視角」。
 */
import './next-als-shim.mts'
import { buildSeatBootstrapRows } from '../src/lib/auth/yuanzhan-seat-policy'
import {
  SEAT_SNAPSHOT_MAX_AGE_MS,
  clearYuanzhanSeatSnapshot,
  getYuanzhanSeats,
  parseYuanzhanSeatsEnv,
  setYuanzhanSeatSnapshot,
} from '../src/lib/auth/yuanzhan-actor'
import { parseTeamProfilesEnv } from '../src/lib/auth/team-profiles'
import { mountAll } from './operating-runtime-harness'
import { visibilityRowsFor } from '../src/lib/settings/visibility-rules'
import { OPERATING_SETTING_FIELDS } from '../src/lib/settings/operating-settings.catalog'

let pass = 0
let fail = 0
function check(label: string, ok: unknown, detail?: unknown) {
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === undefined ? '' : '   → ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))}`)
}
const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))
const text = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()

/* ------------------------------------------------------------------ */
/* S1 bootstrap 名單                                                    */
/* ------------------------------------------------------------------ */
{
  const seats = parseYuanzhanSeatsEnv('owner@x.test:yz,lily@x.test:lily,team@x.test:yz:switch,seatonly@x.test:lily')
  const team = parseTeamProfilesEnv('owner@x.test:OWNER:宇星,lily@x.test:PARTNER:Lily,team@x.test:OWNER:Team,client@x.test:CLIENT:客戶')
  const rows = buildSeatBootstrapRows(seats, team)
  const by = (email: string) => rows.find((row) => row.email === email)
  // assert-change: 第 26l 輪（Owner #90）列的 actor 欄是角色，成員各自的工作台身分存 member_key（第二位成員是 lily2）；比對「member_key 或 actor」＝席位的工作台身分
  check('S1 每個席位都在、工作台身分與可切換一致', seats.every((s) => (by(s.email)?.memberKey ?? by(s.email)?.actor) === s.actor && by(s.email)?.actor === (s.role === 'owner' ? 'yz' : 'lily') && by(s.email)?.canSwitchActor === s.canSwitchActor), rows)
  check('S1 只在登入名單上的 email：沒有工作台身分、可以登入', by('client@x.test')?.actor === null && by('client@x.test')?.loginAllowed === true && by('client@x.test')?.profileRole === 'CLIENT', by('client@x.test'))
  check('S1 有席位但不在登入名單上的 email：跟現在一樣登入不了', by('seatonly@x.test')?.loginAllowed === false, by('seatonly@x.test'))
  check('S1 登入角色與顯示名沿用 PERSONAL_OS_TEAM_PROFILES', by('lily@x.test')?.profileRole === 'PARTNER' && by('lily@x.test')?.displayName === 'Lily' && by('owner@x.test')?.profileRole === 'OWNER')
  check('S1 順序照環境變數（共用帳號排在負責人之後）', rows.map((row) => row.email).join(',') === 'owner@x.test,lily@x.test,team@x.test,seatonly@x.test,client@x.test', rows.map((row) => row.email))
  check('S1 重複 email 只留一列', buildSeatBootstrapRows(parseYuanzhanSeatsEnv('a@x.test:yz,A@x.test:lily'), []).length === 1)
}

/* ------------------------------------------------------------------ */
/* S2 每請求快取                                                        */
/* ------------------------------------------------------------------ */
{
  const env = process.env.YUANZHAN_SEATS
  const runtime = process.env.NEXT_RUNTIME
  process.env.YUANZHAN_SEATS = 'env-owner@x.test:yz,env-lily@x.test:lily'
  clearYuanzhanSeatSnapshot()
  delete process.env.NEXT_RUNTIME
  check('S2 腳本裡沒有快取：沿用環境變數', getYuanzhanSeats().map((s) => s.email).join(',') === 'env-owner@x.test,env-lily@x.test')
  process.env.NEXT_RUNTIME = 'nodejs'
  check('S2 伺服器裡沒有快取：當作沒有席位，不退回環境變數', getYuanzhanSeats().length === 0, getYuanzhanSeats())
  setYuanzhanSeatSnapshot([{ email: 'table-owner@x.test', actor: 'yz', role: 'owner', canSwitchActor: false }], 'table')
  check('S2 伺服器裡有快取：讀表的內容', getYuanzhanSeats().map((s) => s.email).join(',') === 'table-owner@x.test')
  const { beginYuanzhanSeatLoad } = await import('../src/lib/auth/yuanzhan-actor')
  const older = beginYuanzhanSeatLoad()
  const newer = beginYuanzhanSeatLoad()
  setYuanzhanSeatSnapshot([{ email: 'newer@x.test', actor: 'yz', role: 'owner', canSwitchActor: false }], 'table', newer)
  setYuanzhanSeatSnapshot([{ email: 'older@x.test', actor: 'yz', role: 'owner', canSwitchActor: false }], 'table', older)
  check('S2 較早開始的讀取較晚寫回，蓋不掉較新的', getYuanzhanSeats().map((s) => s.email).join(',') === 'newer@x.test', getYuanzhanSeats())
  check('S2 行程後備最多 60 秒', SEAT_SNAPSHOT_MAX_AGE_MS <= 60 * 1000)
  const realNow = Date.now
  Date.now = () => realNow() + SEAT_SNAPSHOT_MAX_AGE_MS + 1000
  check('S2 快取過期：收緊成沒有席位', getYuanzhanSeats().length === 0)
  Date.now = realNow
  // Next 內部的每請求 work store：席位快取靠它分請求。升 Next 時模組搬家或 getStore() 失效，這裡先紅。
  const { workAsyncStorage } = await import('next/dist/server/app-render/work-async-storage.external')
  check('S2 Next 的 work-async-storage 模組解析得到、有 getStore／run', typeof workAsyncStorage?.getStore === 'function' && typeof workAsyncStorage?.run === 'function')
  const storeA = {} as never
  check('S2 請求範圍內 getStore() 有值', workAsyncStorage.run(storeA, () => workAsyncStorage.getStore()) === storeA)
  const tA = beginYuanzhanSeatLoad()
  workAsyncStorage.run(storeA, () => setYuanzhanSeatSnapshot([{ email: 'req-a@x.test', actor: 'yz', role: 'owner', canSwitchActor: false }], 'table', tA))
  setYuanzhanSeatSnapshot([{ email: 'later@x.test', actor: 'yz', role: 'owner', canSwitchActor: false }], 'table', beginYuanzhanSeatLoad())
  check('S2 同一個請求讀自己那一格，不被別處較晚寫回的名單影響', workAsyncStorage.run(storeA, () => getYuanzhanSeats().map((x) => x.email).join(',')) === 'req-a@x.test')
  check('S2 另一個請求（沒讀過表）才用行程後備', workAsyncStorage.run({} as never, () => getYuanzhanSeats().map((x) => x.email).join(',')) === 'later@x.test')
  clearYuanzhanSeatSnapshot()
  if (runtime === undefined) delete process.env.NEXT_RUNTIME
  else process.env.NEXT_RUNTIME = runtime
  if (env === undefined) delete process.env.YUANZHAN_SEATS
  else process.env.YUANZHAN_SEATS = env
}

/* ------------------------------------------------------------------ */
/* 畫面                                                                 */
/* ------------------------------------------------------------------ */
type Root = HTMLElement
type Mounted = { root: Root; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void } }
type Call = { url: string; body: Record<string, unknown> }

const SEATS = [
  { id: '00000000-0000-4000-8000-000000000001', email: 'owner@x.test', displayName: '宇星', actor: 'yz', role: 'owner', canSwitchActor: false, status: 'ACTIVE', locked: true, lastSeenAt: '2026-12-05T14:10:00.000Z' },
  { id: '00000000-0000-4000-8000-000000000002', email: 'lily@x.test', displayName: 'Lily', actor: 'lily', role: 'member', canSwitchActor: false, status: 'ACTIVE', locked: false, lastSeenAt: null },
  { id: '00000000-0000-4000-8000-000000000003', email: 'team@x.test', displayName: null, actor: 'yz', role: 'owner', canSwitchActor: true, status: 'ACTIVE', locked: false, lastSeenAt: null },
  { id: '00000000-0000-4000-8000-000000000004', email: 'old@x.test', displayName: '前同事', actor: 'lily', role: 'member', canSwitchActor: false, status: 'DISABLED', locked: false, lastSeenAt: null },
]

async function mountAs(viewer: { email: string; actor: 'yz' | 'lily'; role: 'owner' | 'member'; canSwitchActor: boolean }, opts: { seatsEditable: boolean }) {
  const calls: Call[] = []
  const r = (await mountAll('showcase', process.env.UI_RUNTIME || undefined, (state) => {
    const g = globalThis as unknown as Record<string, unknown>
    g.innerHeight = 900
    g.innerWidth = 1440
    g.fetch = async (url: string, init?: { body?: string }) => {
      const body = init?.body ? JSON.parse(init.body) : {}
      calls.push({ url: String(url), body })
      if (String(url).includes('/api/company/settings/diagnostics')) {
        return { ok: true, status: 200, json: async () => ({ report: { mode: 'empty', dataSource: 'database', fixtureVersion: 'yz-v5-test', docs: 3, projects: 2, issues: 5, txns: 7, synthetic: false } }) }
      }
      return { ok: true, status: 200, json: async () => ({ seats: SEATS, changes: [] }) }
    }
    const data = state.data as Record<string, unknown>
    data.me = viewer.actor
    state.viewer = { ...viewer, name: viewer.actor === 'yz' ? '戴宇星' : 'Lily', defaultName: viewer.actor }
    state.settings = {
      basic: {}, personal: {}, org: {}, orgEditable: viewer.role === 'owner', orgUpdatedAt: null,
      // 伺服器只給負責人席位名單（共用帳號、成員都是 null）。
      seats: opts.seatsEditable ? JSON.parse(JSON.stringify(SEATS)) : null,
      seatsEditable: opts.seatsEditable,
      orgChanges: opts.seatsEditable ? [
        { at: '2026-12-05T14:10:00.000Z', action: 'org.setting.changed', targetType: 'setting', ref: 'org.memberSeesOwnerCapacity', label: '員工看得到負責人的週配置', by: 'owner@x.test', before: { value: false }, after: { value: true } },
        { at: '2026-12-04T09:00:00.000Z', action: 'org.seat.disabled', targetType: 'seat', ref: SEATS[3].id, label: 'old@x.test', by: 'owner@x.test', before: { status: 'ACTIVE' }, after: { status: 'DISABLED' } },
      ] : null,
      visibility: visibilityRowsFor(viewer.role, { 'org.memberSeesOwnerCapacity': true }),
      degraded: false, catalog: OPERATING_SETTING_FIELDS,
    }
  }, { walk: false })) as unknown as Mounted
  return { r, calls }
}

function seatRows(root: Root) {
  return Array.from(root.querySelectorAll('[data-seat-row]')) as HTMLElement[]
}
function rowOf(root: Root, email: string) {
  return seatRows(root).find((row) => text(row).includes(email))
}
async function openSettingsPage(root: Root, sec: string) {
  // 從帳號選單進設定，再點左樹（畫面上的路）。
  ;(root.querySelector('#userBtn') as HTMLElement | null)?.click()
  await tick(10)
  const item = Array.from(root.querySelectorAll('.acct-i')).find((b) => /設定/.test(text(b)) && /基礎/.test(text(b))) as HTMLElement | undefined
  item?.click()
  await tick(10)
  const node = root.querySelector(`[data-os-sec="${sec}"]`) as HTMLElement | null
  node?.click()
  await tick(10)
  return !!node
}
const openOrg = (root: Root) => openSettingsPage(root, 'org')
const tree = (root: Root) => Array.from(root.querySelectorAll('.os-ti')).map((b) => b.getAttribute('data-os-sec'))
const btnIn = (el: Element | undefined, label: string) => Array.from(el?.querySelectorAll('button') || []).find((b) => text(b).includes(label)) as HTMLElement | undefined

/* S3～S5 負責人 */
{
  const { r, calls } = await mountAs({ email: 'owner@x.test', actor: 'yz', role: 'owner', canSwitchActor: false }, { seatsEditable: true })
  // S8 組織頁（G-09）
  const opened = await openOrg(r.root)
  // assert-change: after G-18 我的設定加「已刪除」（垃圾桶：30 天內你能還原的資料，第 37 輪）——左樹多一項 trash，其餘順序與「誰看得到哪一頁」不變
  check('S8 負責人的設定左樹：我的設定三項＋已刪除＋組織、成員與席位、可見性規則、稽核紀錄、系統診斷', JSON.stringify(tree(r.root)) === JSON.stringify(['basic', 'personal', 'identity', 'trash', 'org', 'seats', 'visibility', 'audit', 'diag']), tree(r.root))
  check('S8 打得開 組織', opened && r.root.querySelector('[data-os-page="org"]') !== null)
  const clause = r.root.querySelector('.os-clause') as HTMLElement | null
  check('S8 §20.4 條款 hover 有條文', !!clause && /§20\.4/.test(clause.getAttribute('title') || '') && (clause.getAttribute('title') || '').length > 20, clause?.getAttribute('title'))
  check('S8 §20.4 旁邊有「已套用到全公司」', text(r.root.querySelector('[data-os-applied]')).includes('已套用到全公司'))
  check('S8 營運模組版本標「切換後重新整理才生效」', Array.from(r.root.querySelectorAll('[data-os-reload]')).some((el) => text(el).includes('切換後重新整理才生效')))
  check('S8 組織頁沒有「公司資料來源」「稽核軌跡與安全」「可見性規則」整塊', !/公司資料來源|稽核軌跡與安全|FIXTURE|fixture 版本/.test(text(r.root.querySelector('#drBody'))) && !r.root.querySelector('#drBody .os-vis'))
  check('S8 設定底部沒有說明文字', text(r.root.querySelector('#drFoot')) === '', text(r.root.querySelector('#drFoot')))
  const aside = r.root.querySelector('.os-aside')
  check('S8 右側「誰改過」：操作者、時間、舊→新（組織設定）', !!aside && text(aside).includes('誰改過') && text(aside).includes('員工看得到負責人的週配置：關 → 開') && text(aside).includes('戴宇星') && /12\/0\d \d\d:\d\d/.test(text(aside)), aside && text(aside))
  check('S8 右側「誰改過」也列席位事件', !!aside && text(aside).includes('old@x.test 使用中 → 停用'))
  check('S8 卡片底部的「最近 3 筆變更」拿掉了', !r.root.querySelector('.os-log'))
  check('S8 組織頁有席位摘要＋新增成員', r.root.querySelectorAll('[data-seat-sum]').length === 3 && !!Array.from(r.root.querySelectorAll('.os-link')).find((b) => text(b).includes('新增成員')))

  await openSettingsPage(r.root, 'visibility')
  const ruleHead = Array.from(r.root.querySelectorAll('.os-rules th')).map((th) => text(th))
  check('S8 可見性規則是自己的一頁：成員看不看得到一欄', ruleHead.includes('Lily 看不看得到') && r.root.querySelectorAll('[data-os-rule]').length === 8, ruleHead)

  await openSettingsPage(r.root, 'audit')
  // assert-change: after G-18 稽核軌跡抽屜併進稽核紀錄頁（第 37 輪）——不再是「開啟稽核軌跡」連結；組織變更與工作台紀錄在同一張表（改驗表格六欄＋組織變更那一列在表裡）
  check('S8 稽核紀錄頁：組織變更併在稽核紀錄表裡（同一張表，不另開稽核軌跡）', !!r.root.querySelector('#drBody [data-ssot-tbl="at-tbl"]') && Array.from(r.root.querySelectorAll('#drBody [data-ssot-tbl="at-tbl"] tr.ssot-r')).some((tr) => text(tr).includes('員工看得到負責人的週配置')))
  check('S8 稽核紀錄頁底沒有說明句，只留連結', !text(r.root.querySelector('#drBody')).includes('工作台裡每一筆資料變更另外記在稽核軌跡'))

  await openSettingsPage(r.root, 'diag')
  await tick(30)
  const diag = text(r.root.querySelector('[data-os-diag]'))
  check('S9 系統診斷（原「公司資料來源」）：資料模式、fixture 版本、文件份數、專案／工作／帳本、真假資料都走伺服器', diag.includes('empty · 來源 database') && diag.includes('yz-v5-test') && diag.includes('3 份') && diag.includes('2 ／ 5 ／ 7 筆') && diag.includes('真實'), diag)
  check('S9 系統診斷向伺服器要資料', calls.some((c) => c.url.includes('/api/company/settings/diagnostics')))

  await openSettingsPage(r.root, 'identity')
  const ownerHead = Array.from(r.root.querySelectorAll('.os-vis th')).map((th) => text(th))
  check('S8 負責人看身分與可見性：多一欄「Lily 看不看得到」、連到 組織 › 可見性規則', ownerHead.includes('Lily 看不看得到') && !!r.root.querySelector('[data-os-goto="visibility"]'), ownerHead)

  // S3 成員與席位頁
  await openSettingsPage(r.root, 'seats')
  const head = Array.from(r.root.querySelectorAll('.os-manage th')).map((th) => text(th))
  check('S3 表頭：登入帳號／工作台身分／角色／可切換視角／最近登入', ['登入帳號', '工作台身分', '角色', '可切換視角', '最近登入'].every((h) => head.includes(h)), head)
  check('S3 四列都在（含已停用）', seatRows(r.root).length === 4, seatRows(r.root).map(text))
  const owner = rowOf(r.root, 'owner@x.test')
  check('S3 負責人那一列鎖住：顯示保底、沒有任何按鈕', !!owner && text(owner).includes('保底') && !owner.querySelector('button'), owner && owner.outerHTML)
  check('S3 最近登入有時間；沒登入過寫「還沒登入」', /\d\d\/\d\d \d\d:\d\d/.test(text(owner)) && text(rowOf(r.root, 'lily@x.test')).includes('還沒登入'))
  check('S3 已停用的那一列：標「已停用」、按鈕是「恢復」', text(rowOf(r.root, 'old@x.test')).includes('已停用') && !!btnIn(rowOf(r.root, 'old@x.test'), '恢復'))
  check('S3 有「新增成員」', !!Array.from(r.root.querySelectorAll('.os-link')).find((b) => text(b).includes('新增成員')))

  // S4 共用帳號：兩次確認
  calls.length = 0
  btnIn(rowOf(r.root, 'team@x.test'), '停用')?.click()
  await tick(10)
  const ask1 = r.root.querySelector('.os-ask')
  check('S4 共用帳號停用：第一次先說明是共用帳號、按鈕是「繼續」', !!ask1 && text(ask1).includes('共用帳號') && !!btnIn(ask1 as Element, '繼續') && calls.length === 0, ask1 && text(ask1))
  btnIn(ask1 as Element, '繼續')?.click()
  await tick(10)
  const ask2 = r.root.querySelector('.os-ask')
  check('S4 第二次才有「確認停用」，還沒送出', !!btnIn(ask2 as Element, '確認停用') && calls.length === 0)
  btnIn(ask2 as Element, '確認停用')?.click()
  await tick(20)
  const sent = calls.find((c) => c.url.includes('/api/company/settings/seats'))
  check('S4 送出時帶 op=disable、seatId、confirmShared=true', !!sent && sent.body.op === 'disable' && sent.body.seatId === SEATS[2].id && sent.body.confirmShared === true, sent)

  // 一般成員：確認一次
  calls.length = 0
  btnIn(rowOf(r.root, 'lily@x.test'), '停用')?.click()
  await tick(10)
  const askM = r.root.querySelector('.os-ask')
  check('S4 一般成員停用：一次確認，寫明資料保留', !!btnIn(askM as Element, '確認停用') && text(askM).includes('資料保留') && calls.length === 0)
  btnIn(askM as Element, '確認停用')?.click()
  await tick(20)
  check('S4 一般成員送出不帶 confirmShared', calls.length === 1 && calls[0].body.confirmShared === false && calls[0].body.seatId === SEATS[1].id, calls)

  // S5 新增成員
  calls.length = 0
  ;(Array.from(r.root.querySelectorAll('.os-link')).find((b) => text(b).includes('新增成員')) as HTMLElement | undefined)?.click()
  await tick(10)
  const field = (id: string) => r.root.querySelector('#' + id) as HTMLInputElement | null
  check('S5 新增成員視窗在設定抽屜之上（#modalWrap），只有 email 與顯示名稱（角色不能選）', r.root.querySelector('#modalWrap')?.classList.contains('on') && !!field('osEmail') && !!field('osName') && !r.root.querySelector('#modalWrap select'))
  ;(Array.from(r.root.querySelectorAll('#mFoot button')).find((b) => text(b) === '新增') as HTMLElement | undefined)?.click()
  await tick(10)
  check('S5 空白送出：顯示必填、不送出', calls.length === 0 && text(r.root.querySelector('#osErr')).includes('必填'))
  if (field('osEmail')) field('osEmail')!.value = 'New@X.test'
  if (field('osName')) field('osName')!.value = '新同事'
  ;(Array.from(r.root.querySelectorAll('#mFoot button')).find((b) => text(b) === '新增') as HTMLElement | undefined)?.click()
  await tick(20)
  check('S5 送出 op=add、email、displayName，沒有 role／actor', calls.length === 1 && calls[0].body.op === 'add' && calls[0].body.email === 'New@X.test' && calls[0].body.displayName === '新同事' && !('role' in calls[0].body) && !('actor' in calls[0].body), calls)
  check('S5 成功後關掉視窗', !r.root.querySelector('#modalWrap')?.classList.contains('on'))
  check('S3～S5 沒有執行期錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* S6 共用帳號：看得到組織設定，但沒有席位名單、沒有任何按鈕 */
{
  const { r } = await mountAs({ email: 'team@x.test', actor: 'yz', role: 'owner', canSwitchActor: true }, { seatsEditable: false })
  const opened = await openOrg(r.root)
  check('S6 共用帳號打得開組織設定，左樹沒有成員與席位、稽核紀錄', opened && !tree(r.root).includes('seats') && !tree(r.root).includes('audit'), tree(r.root))
  check('S6 共用帳號看不到「誰改過」', !r.root.querySelector('.os-aside'))
  check('S6 共用帳號沒有席位表（email 不在畫面上）', seatRows(r.root).length === 0 && !text(r.root).includes('lily@x.test'))
  check('S6 共用帳號的組織頁沒有席位摘要、沒有新增、停用、恢復', !r.root.querySelector('[data-seat-sum]') && !r.root.querySelector('.os-link'))
  r.workbench.destroy()
}

/* S6b 26i #10：共用帳號切成 Lily 的視角——設定左樹照成員規則，沒有「組織設定」 */
{
  const { r } = await mountAs({ email: 'team@x.test', actor: 'yz', role: 'owner', canSwitchActor: true }, { seatsEditable: false })
  ;(r.root.querySelector('#userBtn') as HTMLElement | null)?.click()
  await tick(10)
  ;(Array.from(r.root.querySelectorAll('.acct-i')).find((b) => /用 Lily 的視角看/.test(text(b))) as HTMLElement | undefined)?.click()
  await tick(40)
  const orgOpen = await openOrg(r.root)
  check('S6b 共用帳號切成 Lily 的視角：設定左樹沒有組織設定（只剩我的設定＋已刪除）', /Lily/.test(text(r.root.querySelector('#userBtn'))) && !orgOpen && !tree(r.root).includes('org') && !/組織設定/.test(text(r.root.querySelector('#drawer'))), [text(r.root.querySelector('#userBtn')), tree(r.root)])
  ;(r.root.querySelector('#userBtn') as HTMLElement | null)?.click()
  await tick(10)
  check('S6b 帳號選單的「設定」副標也不寫「組織」', !Array.from(r.root.querySelectorAll('.acct-i')).some((b) => /設定/.test(text(b)) && /組織/.test(text(b))), Array.from(r.root.querySelectorAll('.acct-i')).map((b) => text(b)).slice(0, 6))
  check('S6b 沒有執行期錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* S7 G-11 身分與可見性（成員） */
{
  const { r } = await mountAs({ email: 'lily@x.test', actor: 'lily', role: 'member', canSwitchActor: false }, { seatsEditable: false })
  const orgOpen = await openOrg(r.root)
  // assert-change: after G-18 我的設定加「已刪除」（垃圾桶：30 天內你能還原的資料，第 37 輪）——左樹多一項 trash，其餘順序與「誰看得到哪一頁」不變
  check('S7 成員的設定左樹只有我的設定三項＋已刪除（組織設定、系統診斷都不出現）', !orgOpen && JSON.stringify(tree(r.root)) === JSON.stringify(['basic', 'personal', 'identity', 'trash']) && seatRows(r.root).length === 0, tree(r.root))
  ;(r.root.querySelector('#userBtn') as HTMLElement | null)?.click()
  await tick(10)
  ;(Array.from(r.root.querySelectorAll('.acct-i, button')).find((b) => text(b).includes('身分與可見性')) as HTMLElement | undefined)?.click()
  await tick(10)
  check('S7 帳號選單的「身分與可見性」開的是設定裡同一頁（不是彈窗）', !!r.root.querySelector('[data-os-page="identity"]') && !r.root.querySelector('#modalWrap')?.classList.contains('on'))
  const title = text(r.root.querySelector('#drBody .dr-h'))
  const sub = text(r.root.querySelector('#drBody .dr-sub'))
  check('S7 頁首「你是 Lily · 成員」', title === '你是 Lily · 成員', title)
  check('S7 副標「登入帳號已綁定 · 不能切換視角」', sub.includes('登入帳號已綁定 · 不能切換視角'), sub)
  check('S7 沒有「登出並換帳號」（跟帳號選單重複）', !text(r.root.querySelector('#drawer')).includes('登出並換帳號'))
  const filters = Array.from(r.root.querySelectorAll('.os-fc')).map((b) => text(b))
  check('S7 篩選：全部 8／看得到 4／看不到 4', JSON.stringify(filters) === JSON.stringify(['全部 8', '看得到 4', '看不到 4']), filters)
  const head = Array.from(r.root.querySelectorAll('.os-vis th')).map((th) => text(th))
  check('S7 四欄：資料｜你｜為什麼｜依據（沒有成員欄）', JSON.stringify(head) === JSON.stringify(['資料', '你', '為什麼', '依據']), head)
  const basis = r.root.querySelector('[data-os-vis="cash"] .os-basis') as HTMLElement | null
  check('S7 依據 hover 有條文', !!basis && (basis.getAttribute('title') || '').startsWith('§18'), basis?.getAttribute('title'))
  basis?.click()
  await tick(10)
  check('S7 點依據展開全文', text(r.root.querySelector('.os-basis-row')).startsWith('§18'))
  ;(r.root.querySelector('[data-os-filter="no"]') as HTMLElement | null)?.click()
  await tick(10)
  check('S7 切換篩選後，依據展開列收起來', !r.root.querySelector('.os-basis-row'))
  check('S7 篩「看不到」只剩 4 列', r.root.querySelectorAll('[data-os-vis]').length === 4)
  ;(r.root.querySelector('[data-os-vis="othersPay"]') as HTMLElement | null)?.click()
  await tick(10)
  const ask = r.root.querySelector('[data-os-ask]') as HTMLElement | null
  check('S7 右側「請戴宇星開放…」帶著選的那一列', !!ask && text(ask).includes('請戴宇星開放') && text(ask).includes('他人薪資與獎金'), ask && text(ask))
  ask?.click()
  await tick(20)
  const toastText = Array.from(r.root.ownerDocument.querySelectorAll('.toast')).map((el) => text(el)).join(' | ')
  check('S7 送出走「請人回覆」（請求給負責人，附上這一列）', /已請 戴宇星 回覆：他人薪資與獎金/.test(toastText), toastText)
  check('S7 成員畫面沒有執行期錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

console.log(`\n${fail ? 'FAIL' : 'PASS'}  check-org-seats: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
