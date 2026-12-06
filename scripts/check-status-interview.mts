/**
 * 實況訪談（RES-048 ITV-1～6 · PLN-077 第 23 輪 · O-03、O-16）：不碰資料庫的檢查。
 *
 *   npx tsx scripts/check-status-interview.mts [--runtime <runtime.js>]
 *
 *   - 純函式：作答窗（台灣週五 09:00 開 48 小時）、ISO 週、可見性、追問與編碼的驗證、強度、交叉比對、WIP、封存後 AI 不讀
 *   - 靜態：migration 只新增、原文表外鍵 RESTRICT、服務端沒有刪除、私人日誌不查、`sitv:` 前綴不會被研究訪談撤回排程誤認
 *   - 排程與設定：vercel.json 有 /api/cron/status-interview、CRON_SECRET 守門；ai.statusInterview 隱藏、預設開；用量算進公司 AI 月預算
 *   - 公司 AI 的工具庫讀不到這幾張表（不進任何人的 AI 上下文）；AgentFacts-lite externalRegisterable=false
 *   - 畫面（jsdom）：負責人「今天」有實況欄、右側本週實況只有本人確認過的；成員視角 DOM 裡沒有別人的實況；確認／修改／隱藏；
 *     資料庫模式：伺服器就算多回了 team，成員畫面也不畫；作答送出的格式；訊號的作答入口
 * 資料庫那一半（三種身分、越權、封存、不刪、AI 不讀封存、預算）在 check-operating-roundtrip.ts 的 ITV-23。
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import {
  aiReadable,
  answerSources,
  canSeeAnswer,
  canSeeObservation,
  crossCheck,
  displayWeek,
  isoWeek,
  journalSources,
  MAX_FOLLOWUPS,
  ruleCoded,
  ruleFollowup,
  strengthOf,
  validateCoded,
  validateFollowup,
  windowState,
  wipOf,
  type SourceText,
} from '../src/lib/status-interview/status-interview'
import { findSettingField } from '../src/lib/settings/operating-settings.catalog'
import { mountAll } from './operating-runtime-harness'

const args = process.argv.slice(2)
const at = args.indexOf('--runtime')
const runtimePath = at >= 0 ? pathToFileURL(path.resolve(args[at + 1])).href : undefined

let pass = 0
let fail = 0
function check(label: string, ok: boolean, detail?: unknown) {
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === undefined ? '' : '   → ' + JSON.stringify(detail).slice(0, 300)}`)
}
const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms))
const text = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()
const tpe = (s: string) => new Date(s + '+08:00')

/* ---------- 作答窗 ---------- */
const w0 = windowState(tpe('2026-09-11T08:59:00'))
const w1 = windowState(tpe('2026-09-11T09:00:00'))
const w2 = windowState(tpe('2026-09-13T08:59:00'))
const w3 = windowState(tpe('2026-09-13T09:00:00'))
check('作答窗：週五 08:59 還沒開、09:00 開（台灣時間）', !w0.open && w1.open, { w0: w0.open, w1: w1.open })
check('作答窗：48 小時，週日 08:59 還開、09:00 關', w2.open && !w3.open && w1.closesAt.getTime() - w1.opensAt.getTime() === 48 * 3600 * 1000)
check('作答窗：2026-09-11 那一窗是 W37，下一次是 9/18（W38）', w1.week === '2026-W37' && w3.next.week === '2026-W38' && w3.next.opensAt.toISOString() === '2026-09-18T01:00:00.000Z', { w: w1.week, n: w3.next })
check('「本週實況」看的是最近一次開過的窗：週四看上週、週六看本週', displayWeek(tpe('2026-09-10T12:00:00')) === '2026-W36' && displayWeek(tpe('2026-09-12T12:00:00')) === '2026-W37')
check('ISO 週跨年：2027-01-01（週五）屬 2026-W53、2026-01-01 屬 2026-W01', isoWeek('2027-01-01') === '2026-W53' && isoWeek('2026-01-01') === '2026-W01', [isoWeek('2027-01-01'), isoWeek('2026-01-01')])

/* ---------- 可見性 ---------- */
const owner = { seat: 'yz', owner: true }
const lily = { seat: 'lily', owner: false }
const m3 = { seat: 'm3', owner: false }
const states = ['pending', 'confirmed', 'edited', 'hidden']
check('本人看自己的每一種狀態', states.every((s) => canSeeObservation(lily, { seat: 'lily', personState: s })))
check('負責人只看別人確認或修改過的；待確認、隱藏的看不到', states.map((s) => canSeeObservation(owner, { seat: 'lily', personState: s })).join() === 'false,true,true,false')
check('其他成員看不到別人的任何一筆（連確認過的也不行）', states.every((s) => !canSeeObservation(m3, { seat: 'lily', personState: s })))
check('原始回答只給本人；負責人也看不到別人的原文', canSeeAnswer(lily, { seat: 'lily' }) && !canSeeAnswer(owner, { seat: 'lily' }) && !canSeeAnswer(m3, { seat: 'lily' }))
check('封存的回答（或封存的場次）AI 不讀', !aiReadable({ archivedAt: new Date() }, { archivedAt: null }) && !aiReadable({ archivedAt: null }, { archivedAt: new Date() }) && aiReadable({ archivedAt: null }, { archivedAt: null }))
const srcs = answerSources('11111111-1111-1111-1111-111111111111', '2026-W37', [
  { questionKey: 'stuck', text: '邀請函在等設計稿', followups: [{ q: '在等誰？', a: '設計師 Amy' }], archivedAt: null },
  { questionKey: 'done', text: '舊的原文', followups: [], archivedAt: new Date() },
])
check('送 AI 的來源不含封存的回答；追問的回答併進同一題', srcs.length === 1 && srcs[0].text.includes('設計師 Amy') && !JSON.stringify(srcs).includes('舊的原文'), srcs)
check('來源代號用 sitv:，研究訪談撤回排程的 interview:數字 規則抓不到', srcs.every((s) => s.ref.startsWith('sitv:')) && !/interview:(\d{1,12})/.test(JSON.stringify(srcs)))
const js = journalSources([{ day: '2026-09-11', blockId: 'b2', line: 2, text: '簡報還差 Q&A' }, { day: '2026-09-11', blockId: 'b3', line: 3, text: '  ' }])
check('日誌來源：空行丟掉，標日期與行號', js.length === 1 && js[0].label === '日誌 9/11 · 第 2 行')

/* ---------- 追問與編碼驗證 ---------- */
check('追問：要是問句、不問就 null', validateFollowup({ ask: true, question: '在等誰？' }) === '在等誰？' && validateFollowup({ ask: true, question: '請說明' }) === null && validateFollowup({ ask: false, question: '在等誰？' }) === null)
check('規則版追問：只問一次、每題上限 2', ruleFollowup('stuck', '邀請函卡住', 0) === '這件事現在在等誰？' && ruleFollowup('stuck', '邀請函卡住', 1) === null && MAX_FOLLOWUPS === 2)
const sources: SourceText[] = [...srcs, ...js]
const coded = validateCoded(
  {
    observations: [
      { code: 'blocked', item: '邀請函模組', value: '在等設計稿', source: srcs[0].ref, quote: '邀請函在等設計稿' },
      { code: 'mood', item: '士氣', value: '很累', source: srcs[0].ref, quote: '邀請函' },
      { code: 'todo', item: '教育訓練簡報', value: '還差 Q&A', source: 'journal:2026-09-99#zz', quote: '還差' },
      { code: 'todo', item: '教育訓練簡報', value: '還差 Q&A', source: js[0].ref, quote: '模型自己改寫的話' },
    ],
  },
  sources,
)
check('編碼驗證：codebook 外的（情緒）丟掉、不存在的來源丟掉', coded.length === 2 && !coded.some((c) => c.item === '士氣'), coded)
check('編碼驗證：引句不是原文就換成原文（不讓模型改寫本人的話）', coded[1].quotes[0].text === '簡報還差 Q&A', coded[1])

/* ---------- 強度與交叉比對（ITV-4、ITV-5） ---------- */
check('強度：兩種來源＝訊號、一種＝線索、矛盾＝需要對話、自評', strengthOf('blocked', ['answer', 'task'], false) === 'signal' && strengthOf('blocked', ['answer'], false) === 'clue' && strengthOf('doing', ['answer', 'task'], true) === 'talk' && strengthOf('confidence', ['answer'], false) === 'self')
const tasks = [
  { ref: 'tk:BA-031', title: '邀請函模組', status: 'Doing' },
  { ref: 'tk:LAND-012', title: 'develop interface and tenant test', status: 'Doing' },
  { ref: 'tk:OLD-1', title: '成效報告初稿', status: 'Done' },
]
const ans: SourceText[] = [
  { ref: 'sitv:s#stuck', kind: 'answer', label: '實況訪談 W37 · 第 2 題', text: '邀請函模組在等設計稿；成效報告初稿也卡住' },
  { ref: 'sitv:s#next', kind: 'answer', label: '實況訪談 W37 · 第 3 題', text: 'develop interface and tenant test 繼續' },
]
const checked = crossCheck(ruleCoded(ans), tasks, ans)
const inv = checked.find((o) => o.itemRef === 'tk:BA-031')
const land = checked.find((o) => o.itemRef === 'tk:LAND-012' && o.code === 'doing')
check('交叉比對：訪談說卡住＋任務進行中 → 訊號，附任務來源', !!inv && inv.strength === 'signal' && inv.quotes.some((q) => q.kind === 'task'), checked)
check('ITV-5：回答提到、任務也在進行中 → 「正在做」（兩個來源）', !!land && land.strength === 'signal' && land.quotes[0].ref === 'sitv:s#next', land)
const contra = crossCheck([{ code: 'blocked', item: '成效報告初稿', value: '卡住', quotes: [{ kind: 'answer', label: 'x', ref: 'sitv:s#stuck', text: '成效報告初稿卡住' }], confidence: null }], tasks, [])
check('交叉比對：說卡住但任務已完成 → 需要對話', contra[0]?.strength === 'talk', contra)
const wip = wipOf([
  { code: 'doing', itemRef: 'tk:A', itemLabel: 'A', personState: 'confirmed', confidence: null },
  { code: 'doing', itemRef: 'tk:B', itemLabel: 'B', personState: 'edited', confidence: null },
  { code: 'doing', itemRef: 'tk:C', itemLabel: 'C', personState: 'pending', confidence: null },
  { code: 'doing', itemRef: 'tk:D', itemLabel: 'D', personState: 'hidden', confidence: null },
  { code: 'waiting', itemRef: null, itemLabel: '驗收報告送審', personState: 'confirmed', confidence: null },
  { code: 'confidence', itemRef: null, itemLabel: '本週', personState: 'confirmed', confidence: 4 },
])
check('WIP：只算本人確認過的（待確認、隱藏不算）＋等外部另計、附信心', wip.wip === 2 && wip.waiting === 1 && wip.confidence === 4 && !wip.overReference, wip)

/* ---------- 靜態：只新增、不刪、私人日誌不查 ---------- */
const mig = readFileSync('prisma/migrations/20261207025500_status_interviews/migration.sql', 'utf8')
check('migration 只新增（沒有 DROP、沒有改舊表）', !/\bDROP\b|ALTER TABLE "(?!status_)/.test(mig) && (mig.match(/CREATE TABLE/g) || []).length === 4)
check('原始回答表的外鍵是 RESTRICT（刪場次不會連帶刪原文）', /status_answers_session_id_fkey[^;]+ON DELETE RESTRICT/.test(mig))
const svc = readFileSync('src/lib/services/status-interview.service.ts', 'utf8')
check('服務端沒有任何刪除（原文一直保留）', !/\.(delete|deleteMany)\(/.test(svc))
check('AI 帳本只用資料庫原子追加（不讀出來改再寫回）', /usage = usage \|\| /.test(svc) && !/usage: list as/.test(svc))
check('追問上限照帳本的模型呼叫次數算（改答不歸零）', /e->>'step' = \$\{step\} AND e->>'questionKey' = \$\{questionKey\}/.test(svc) && /meteredCall\(sessionId, actor\.seat, "followup", key, MAX_FOLLOWUPS/.test(svc))
check('同一段文字重送不做事', /existing\.text === text\) return/.test(svc))
check('日誌只查本人、圓展空間（私人日誌不查、不送 AI）', /authorId: actor\.profileId, visibility: "company"/.test(svc))
check('負責人的團隊查詢只拿 confirmed／edited', /personState: \{ in: \["confirmed", "edited"\] \}/.test(svc))
check('不寫共用備註（服務端不碰 operatingComment）', !/operatingComment/.test(svc))
const aiFiles = ['src/lib/ai/tool-library/registry.ts', 'src/lib/ai/journal-ai/corpus-loader.ts', 'src/lib/ai/journal-ai/tools.ts', 'src/lib/services/operating-store.service.ts']
check('公司 AI 的工具庫與日誌語料、工作台 store 都不讀實況表（不進任何人的 AI 上下文）', aiFiles.every((f) => !/statusAnswer|statusObservation|status_answers|status_observations/.test(readFileSync(f, 'utf8'))))

/* ---------- 排程、設定、預算、AgentFacts ---------- */
const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as { crons: Array<{ path: string; schedule: string }> }
check('vercel.json 有 /api/cron/status-interview（每小時）', vercel.crons.some((c) => c.path === '/api/cron/status-interview' && /^\d+ \* \* \* \*$/.test(c.schedule)))
const cron = readFileSync('src/app/api/cron/status-interview/route.ts', 'utf8')
check('排程路由用 CRON_SECRET 守門、只呼叫關窗與封存', /CRON_SECRET/.test(cron) && /timingSafeEqual/.test(cron) && /runStatusInterviewMaintenance/.test(cron))
const maint = svc.slice(svc.indexOf('export async function runStatusInterviewMaintenance'), svc.indexOf('/* ---', svc.indexOf('export async function runStatusInterviewMaintenance')))
check('封存只標 archivedAt（updateMany），不刪', /archivedAt: now/.test(maint) && !/delete/i.test(maint))
const setting = findSettingField('ai.statusInterview')
check('組織設定 ai.statusInterview：隱藏、組織面、預設開（#10）', !!setting && setting.hidden === true && setting.section === 'org' && setting.defaultValue === true)
check('公司 AI 月預算有算實況訪談的用量', /statusInterviewSession\.findMany/.test(readFileSync('src/lib/services/operating-ai.service.ts', 'utf8')))
const route = readFileSync('src/app/api/company/operating/status-interview/route.ts', 'utf8')
check('API：要席位、要資料庫模式、錯誤只回代碼', /no_seat/.test(route) && /source_not_database/.test(route) && /SitvError/.test(route))
const facts = JSON.parse(readFileSync('docs/2_agent-input/generated/agent-loop/agent-registry/status-interview.agentfacts-lite.json', 'utf8'))
const fm = facts.manifest
check('AgentFacts-lite：不對外註冊', fm.registry.externalRegisterable === false && fm.registry.registrationStatus === 'not-registered' && fm.endpoints.external.length === 0)
check('AgentFacts-lite：capabilities／retention／trust 都有，擋私人日誌與刪除', fm.capabilities.length >= 3 && fm.retention.archiveAfterDays === 90 && fm.retention.deletes === false && fm.trust.blockedActions.some((a: string) => a.includes('private journal')))

/* ---------- 畫面（jsdom） ---------- */
type Mounted = { root: HTMLElement; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void } }
const g = globalThis as unknown as Record<string, unknown>
const calls: Array<{ url: string; method: string; body: Record<string, unknown> | null }> = []
let serverView: Record<string, unknown> = {}
g.fetch = async (url: unknown, init?: { method?: string; body?: string }) => {
  const method = init?.method || 'GET'
  const body = init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : null
  const u = String(url)
  calls.push({ url: u, method, body })
  const json = (v: unknown, status = 200) => ({ ok: status < 400, status, body: null, json: async () => v })
  if (u.startsWith('/api/company/operating/status-interview')) return json(serverView)
  if (method === 'POST' && body && Array.isArray(body.commands)) return json({ version: 1, applied: (body.commands as unknown[]).map(() => 'ok'), rejected: [] })
  return json({ version: 1 })
}
async function mount(me: 'yz' | 'lily', database = false) {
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
const goToday = async (r: Mounted) => {
  r.workbench.navigate('operating', 0)
  await tick(60)
  ;(r.root.querySelector('[data-om-node="today"]') as HTMLElement | null)?.click()
  await tick(60)
}

// 負責人（預覽模式，示範資料）
let r = await mount('yz')
await goToday(r)
const html = () => r.root.innerHTML
const th = () => Array.from(r.root.querySelectorAll('[data-ssot-tbl="opMaster"] th')).map(text)
check('O-03：負責人的「今天」多一欄「實況（訪談＋日誌）」', th().includes('實況（訪談＋日誌）'), th())
const cell = r.root.querySelector('[data-ssot-key="tk:BA-031"] .sitv-cell')
check('O-03：實況欄——紫星「卡點」、hover 看得到原話與來源', !!cell && text(cell).includes('卡點') && (cell.getAttribute('title') || '').includes('邀請函在等設計稿') && (cell.getAttribute('title') || '').includes('第 2 題'), cell?.outerHTML)
const side = () => r.root.querySelector('.sitv-side, .om-insp')
check('O-03：右側「檢查器｜實況」分段，預設在實況', !!r.root.querySelector('.sitv-seg [data-sitv-tab="insp"]') && r.root.querySelector('.sitv-seg [data-sitv-tab="live"]')?.classList.contains('on') === true)
check('O-03：本週實況——每個人的實況 WIP、信心、本人已確認', text(side()).includes('本週實況 · W37') && text(side()).includes('實況 WIP 2') && text(side()).includes('實況 WIP 2+1') && text(side()).includes('信心 3 / 5') && text(side()).includes('本人已確認'), text(side()).slice(0, 300))
check('O-03：WIP 上限 3 只當參考、下一次訪談時間', text(side()).includes('上限 3 是約定的參考，不擋任何操作') && text(side()).includes('週五開放，48 小時內作答'))
check('O-03：負責人看不到成員還沒確認的觀察（Lily 的「還差 Q&A」草稿）', !html().includes('還差 Q&A'))
;(Array.from(r.root.querySelectorAll('.sitv-lk')).find((b) => text(b).includes('develop interface')) as HTMLElement | undefined)?.click()
await tick(60)
check('O-03：點觀察跳到該項目的檢查器', r.root.querySelector('[data-om-insp]')?.getAttribute('data-om-insp') === 'tk:LAND-012', r.root.querySelector('[data-om-insp]')?.getAttribute('data-om-insp'))
;(r.root.querySelector('.sitv-seg [data-sitv-tab="live"]') as HTMLElement | null)?.click()
await tick(40)
check('選了一列也能切回「實況」，同一個右側面板', !!r.root.querySelector('[data-om-insp="tk:LAND-012"] .sitv[data-sitv-view="team"]'))
check('負責人：全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
r.workbench.destroy()

// 成員（預覽模式）
r = await mount('lily')
r.workbench.navigate('operating', 0)
await tick(80)
check('O-16：成員的總表右側是「我的實況」、標「只有你看得到」', text(r.root.querySelector('.sitv-side')).includes('我的實況 · W37') && text(r.root.querySelector('.sitv-side')).includes('只有你看得到'), text(r.root.querySelector('.sitv-side')).slice(0, 200))
check('O-16：說明「你確認後（負責人）才看得到」', /你確認後\S*宇星才看得到/.test(text(r.root.querySelector('.sitv-side'))))
check('O-16：觀察有原話、來源、強度（訊號／線索／自評）', ['「客戶說週三前會簽回」', '實況訪談 W37 · 第 2 題', '訊號', '線索', '自評', '進度信心 4 / 5', '你在第 4 題選的'].every((t) => text(r.root.querySelector('.sitv-side')).includes(t)))
check('成員視角 DOM 裡沒有別人的實況（宇星的原話、觀察、WIP）', !html().includes('等設計稿') && !html().includes('d-y') && !html().includes('實況 WIP') && !html().includes('本週實況'))
await goToday(r)
check('成員的「今天」沒有實況欄', !th().includes('實況（訪談＋日誌）'), th())
const card = (id: string) => r.root.querySelector(`[data-sitv-obs="${id}"]`)
const btnIn = (id: string, nm: string) => Array.from(card(id)?.querySelectorAll('button') || []).find((b) => text(b) === nm) as HTMLElement | undefined
check('O-16：待確認的觀察有「確認／修改／隱藏」', !!btnIn('d-l1', '確認') && !!btnIn('d-l1', '修改') && !!btnIn('d-l1', '隱藏'))
btnIn('d-l1', '確認')?.click()
await tick(40)
check('確認後顯示「已確認」、不再有確認鈕', text(card('d-l1')).includes('已確認') && !btnIn('d-l1', '確認'))
btnIn('d-l2', '隱藏')?.click()
await tick(40)
check('隱藏後顯示「已隱藏」', text(card('d-l2')).includes('已隱藏') && card('d-l2')?.classList.contains('hidden') === true)
btnIn('d-l3', '修改')?.click()
await tick(40)
const ed = card('d-l3')?.querySelector('textarea') as HTMLTextAreaElement | null
check('修改：就地打開編輯框、預填 AI 的說法', !!ed && ed.value.includes('進度信心 4 / 5'))
if (ed) {
  ed.value = '進度信心 3 / 5，Q&A 頁比預期久'
  ed.dispatchEvent(new (r.root.ownerDocument.defaultView as unknown as typeof globalThis).Event('input', { bubbles: true }))
}
btnIn('d-l3', '存修改')?.click()
await tick(40)
check('存修改後顯示新說法與「已修改」', text(card('d-l3')).includes('Q&A 頁比預期久') && text(card('d-l3')).includes('已修改'))
check('成員：全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
r.workbench.destroy()

// 資料庫模式：伺服器就算多回了 team（不該發生），成員畫面也不畫；作答格式；訊號入口
const SID = '22222222-2222-2222-2222-222222222222'
const openView = (withTeam: boolean, seat = 'lily', observations: unknown[] = []) => ({
  ok: true,
  week: '2026-W37',
  label: 'W37',
  window: { open: true, opensAt: '2026-09-11T01:00:00.000Z', closesAt: '2026-09-13T01:00:00.000Z', next: { label: 'W38', opensAt: '2026-09-18T01:00:00.000Z', closesAt: '2026-09-20T01:00:00.000Z' } },
  questions: [
    { key: 'done', n: 1, q: '本週完成了什麼？', hint: '一兩件就好' },
    { key: 'stuck', n: 2, q: '現在卡在哪？在等誰？', hint: '沒有就寫「沒有」' },
    { key: 'next', n: 3, q: '下週要做什麼？', hint: '' },
    { key: 'confidence', n: 4, q: '這週的進度信心（1～5）', hint: '1＝很沒把握', scale: true },
  ],
  maxFollowups: 2,
  aiEnabled: true,
  me: { seat, session: { id: SID, week: '2026-W37', label: 'W37', status: 'open', opensAt: '2026-09-11T01:00:00.000Z', closesAt: '2026-09-13T01:00:00.000Z', answeredAt: null, archived: false, answers: [] }, observations, history: [] },
  ...(withTeam ? { team: [{ seat: 'yz', status: 'answered', wip: 9, waiting: 0, confidence: 2, observations: [{ id: 'x', seat: 'yz', itemRef: 'tk:BA-031', itemLabel: 'LEAKMARK 邀請函', code: 'blocked', value: 'LEAKMARK', quotes: [{ kind: 'answer', label: 'x', ref: 'sitv:x', text: 'LEAKMARK' }], strength: 'signal', personState: 'confirmed' }] }] } : {}),
})
serverView = openView(true)
r = await mount('lily', true)
r.workbench.navigate('operating', 0)
await tick(120)
check('資料庫模式：成員畫面不畫伺服器多回的 team（DOM、title 都沒有）', !html().includes('LEAKMARK'))
check('資料庫模式：作答窗開著時有入口「W37 實況訪談開放中」', text(r.root.querySelector('.sitv-side')).includes('W37 實況訪談開放中'))
;(r.root.querySelector('.sitv-side .sitv-entry') as HTMLElement | null)?.click()
await tick(60)
check('作答：四題，進度信心是 1～5 的按鈕', r.root.querySelectorAll('.sitv-qa').length === 4 && r.root.querySelectorAll('.sitv-scale button').length === 5)
const ta = r.root.querySelector('[data-sitv-q="stuck"] textarea') as HTMLTextAreaElement | null
if (ta) {
  ta.value = '驗收報告送審：等客戶簽回'
  ta.dispatchEvent(new (r.root.ownerDocument.defaultView as unknown as typeof globalThis).Event('input', { bubbles: true }))
}
const before = calls.length
;(Array.from(r.root.querySelectorAll('[data-sitv-q="stuck"] button')).find((b) => text(b) === '存這題') as HTMLElement | undefined)?.click()
await tick(60)
const post = calls.slice(before).find((c) => c.method === 'POST' && c.url.startsWith('/api/company/operating/status-interview'))
check('存這題：POST { action: answer, sessionId, questionKey, text }', !!post && post.body?.action === 'answer' && post.body?.sessionId === SID && post.body?.questionKey === 'stuck' && post.body?.text === '驗收報告送審：等客戶簽回', post?.body)
check('存這題：每次按下帶一個 clientRef（伺服器端冪等）', typeof post?.body?.clientRef === 'string' && String(post?.body?.clientRef).startsWith('sitv-'), post?.body)
r.workbench.navigate('signal', 0)
await tick(80)
check('訊號：這週還沒作答時，表格上方有一行作答入口', text(r.root.querySelector('[data-sitv-signal]')).includes('W37 實況訪談開放中'))
r.workbench.destroy()

serverView = openView(false, 'yz')
r = await mount('yz', true)
await goToday(r)
check('資料庫模式負責人：伺服器沒回 team 時不報錯、仍顯示本週實況', text(r.root.querySelector('.sitv-side')).includes('本週實況') && r.errors.length === 0, r.errors.slice(0, 2))
r.workbench.destroy()

// 共用帳號切成 Lily 視角（伺服器認的是 yz）：不畫 yz 的實況、不給作答，只標示預覽
serverView = openView(true, 'yz', [{ id: 'own-1', seat: 'yz', itemRef: null, itemLabel: 'OWNERMARK', code: 'blocked', value: 'OWNERMARK', quotes: [], strength: 'clue', personState: 'pending' }])
r = await mount('lily', true)
r.workbench.navigate('operating', 0)
await tick(120)
check('共用帳號用 Lily 視角看（資料庫模式）：實況只標示預覽，不畫登入者的實況、不給作答', text(r.root.querySelector('.sitv-side')).includes('視角預覽') && !html().includes('OWNERMARK') && !r.root.querySelector('.sitv-side .sitv-entry'), text(r.root.querySelector('.sitv-side')).slice(0, 120))
r.workbench.destroy()

// 本人修改過的「本週完成」：卡片顯示修改後的說法
serverView = openView(false, 'lily', [{ id: 'ed-1', seat: 'lily', itemRef: null, itemLabel: '成效數據', code: 'done', value: '成效數據（已彙整 30 日）', quotes: [], strength: 'clue', personState: 'edited' }])
r = await mount('lily', true)
r.workbench.navigate('operating', 0)
await tick(120)
check('修改過的「本週完成」顯示修改後的說法（不是固定字）', text(r.root.querySelector('[data-sitv-obs="ed-1"] .sitv-cb')) === '成效數據（已彙整 30 日）', text(r.root.querySelector('[data-sitv-obs="ed-1"]')))
r.workbench.destroy()

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
