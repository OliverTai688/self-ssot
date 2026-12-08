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
 * 第 44 輪（#68～#71）：里程碑回顧、團隊狀態自評、每月抽樣複核、錄音的純函式／靜態／畫面在檔尾；資料庫那一半在 roundtrip 的 ITV-44。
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
{
  // V23：卡點的來源「第 N 題」點回原話——列出那個人的回答、標出那一題；再點一次收起
  const qn = () => r.root.querySelector('[data-sitv-seat="yz"] [data-sitv-qn="2"]') as HTMLElement | null
  check('V23 卡點來源的「第 2 題」是可以點的按鈕', qn()?.tagName === 'BUTTON', r.root.querySelector('[data-sitv-seat="yz"] .sitv-from')?.outerHTML)
  qn()?.click()
  await tick(40)
  const on = r.root.querySelector('[data-sitv-ans-list="yz"] .sitv-ans.on')
  check('V23 點「第 2 題」→ 宇星的原話列出來、第 2 題標出（「邀請函在等設計稿」）', on?.getAttribute('data-sitv-ans') === '2' && text(on).includes('邀請函在等設計稿') && r.root.querySelectorAll('[data-sitv-ans-list="yz"] .sitv-ans.on').length === 1, r.root.querySelector('[data-sitv-ans-list="yz"]')?.outerHTML)
  check('V23 只展開被點的那個人（Lily 的原話不跟著打開）', !r.root.querySelector('[data-sitv-ans-list="lily"]'))
  qn()?.click()
  await tick(40)
  check('V23 再點一次收起', !r.root.querySelector('[data-sitv-ans-list]'))
}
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


/* ================================================================== */
/* 第 44 輪（F 線 · Owner 2026-12-07 #68～#71）                         */
/* ================================================================== */
{
  const lib44 = await import('../src/lib/status-interview/status-interview')
  const rules = await import('../src/lib/operating-media/media-rules')
  /* ---------- 純函式 ---------- */
  const p = lib44.teamPulseOf(['4', '2', 'x', '6', ' 3 ', 2.5])
  check('#71 團隊狀態分布：只算 1～5 的整數、中位數、不帶席位', p.n === 3 && p.dist.join() === '0,1,1,1,0' && p.median === 3 && Object.keys(p).join() === 'n,dist,median', p)
  check('#71 第 5 題：可不答、量表、不送 AI', lib44.WEEKLY_QUESTIONS.some((q) => q.key === 'team' && q.optional === true && q.scale === true) && lib44.NO_AI_KEYS.includes('team') && lib44.TEMPLATE_VERSION === 2)
  const srcTeam = lib44.answerSources('33333333-3333-3333-3333-333333333333', '2026-W37', [
    { questionKey: 'team', text: '2', followups: [], archivedAt: null },
    { questionKey: 'stuck', text: '等客戶', followups: [], archivedAt: null },
  ])
  check('#71 團隊狀態不進送 AI 的來源', srcTeam.length === 1 && !srcTeam.some((s) => s.ref.endsWith('#team')))
  check('#71 規則版編碼也不碰第 5 題', lib44.ruleCoded([{ ref: 'sitv:s#team', kind: 'answer', label: 'x', text: '1' }]).length === 0)
  const msSrc = lib44.answerSources('44444444-4444-4444-4444-444444444444', 'M-x', [
    { questionKey: 'good', text: '客戶當場確認', followups: [], archivedAt: null },
    { questionKey: 'risk', text: '沒有', followups: [], archivedAt: null },
    { questionKey: 'done', text: '每週題不該出現', followups: [], archivedAt: null },
  ], 'milestone')
  check('#69 里程碑回顧的來源：只收那四題、標「里程碑回顧」', msSrc.length === 2 && msSrc.every((s) => s.label.startsWith('里程碑回顧')))
  const msRule = lib44.ruleCodedMilestone(msSrc, 'M04 網站一版')
  check('#69 規則版：每題一筆、「沒有」跳過、項目是里程碑名稱', msRule.length === 1 && msRule[0].code === 'good' && msRule[0].item === 'M04 網站一版', msRule)
  const msCoded = lib44.validateCoded({ observations: [{ code: 'good', item: 'a', value: 'b', source: msSrc[0].ref, quote: '客戶當場確認' }, { code: 'doing', item: 'a', value: 'b', source: msSrc[0].ref, quote: 'x' }, { code: 'mood', item: '士氣', value: '累', source: msSrc[0].ref, quote: 'x' }] }, msSrc, lib44.codesOf('milestone'))
  check('#69 里程碑 codebook 以外（每週分類、情緒）丟掉', msCoded.length === 1 && msCoded[0].code === 'good', msCoded)
  check('#69 唯一鍵：每人每個里程碑一場（week 存 M-<id>）、作答窗 7 天', lib44.milestoneWeek('abc') === 'M-abc' && lib44.milestoneWindow(new Date('2032-03-01T00:00:00Z')).closesAt.toISOString() === '2032-03-08T00:00:00.000Z')
  check('#70 上個月（台灣時間）：1 月看前一年 12 月', lib44.previousMonth(new Date('2032-01-01T00:30:00+08:00')) === '2031-12' && lib44.previousMonth(new Date('2032-03-31T23:59:00+08:00')) === '2032-02')
  const cands = Array.from({ length: 30 }, (_, i) => ({ id: `obs-${i}`, code: ['doing', 'blocked', 'waiting', 'done', 'risk'][i % 5] }))
  const s1 = lib44.drawSample('2032-03', cands)
  const s2 = lib44.drawSample('2032-03', [...cands].reverse())
  check('#70 系統固定抽樣：10 筆、每分類至少 1 筆、順序與輸入無關', s1.length === 10 && ['doing', 'blocked', 'waiting', 'done', 'risk'].every((c) => s1.some((x) => x.code === c)) && JSON.stringify(s1.map((x) => x.id)) === JSON.stringify(s2.map((x) => x.id)))
  check('#70 換個月份換一批；不足 10 筆就全部', JSON.stringify(lib44.drawSample('2032-04', cands).map((x) => x.id)) !== JSON.stringify(s1.map((x) => x.id)) && lib44.drawSample('2032-03', cands.slice(0, 4)).length === 4)
  const sum = lib44.codingSummary([{ code: 'doing', verdict: 'right' }, { code: 'doing', verdict: null }, { code: 'risk', verdict: 'wrong' }], [{ code: 'doing', personState: 'edited' }, { code: 'doing', personState: 'hidden' }, { code: 'doing', personState: 'confirmed' }, { code: 'doing', personState: 'pending' }])
  const sd = sum.find((x) => x.code === 'doing')
  check('#70 結果只到分類層級：抽樣正確、本人修改、隱藏（待確認不算）', !!sd && sd.reviewed === 1 && sd.right === 1 && sd.decided === 3 && sd.edited === 1 && sd.hidden === 1 && !JSON.stringify(sum).includes('seat'), sum)

  const okA = rules.classifyAudio({ name: '1on1.m4a', bytes: 1000, mimeType: 'audio/x-m4a' })
  check('#68 只收音訊：m4a 收、存成 audio/mp4', okA.ok && okA.contentType === 'audio/mp4')
  check('#68 不是音訊（pdf、改副檔名、MIME 不對）一律拒', !rules.classifyAudio({ name: 'a.pdf', bytes: 10 }).ok && !rules.classifyAudio({ name: 'a.m4a', bytes: 10, mimeType: 'application/pdf' }).ok && !rules.classifyAudio({ name: 'a.exe', bytes: 10, mimeType: 'audio/mpeg' }).ok)
  check('#68 單檔 200 MB', rules.classifyAudio({ name: 'a.mp3', bytes: 200 * 1024 * 1024 }).ok && !rules.classifyAudio({ name: 'a.mp3', bytes: 200 * 1024 * 1024 + 1 }).ok && !rules.classifyAudio({ name: 'a.mp3', bytes: 0 }).ok)
  const own = { profileId: 'p-yz', seat: 'yz', owner: true }
  const lily44 = { profileId: 'p-lily', seat: 'lily', owner: false }
  const m344 = { profileId: 'p-m3', seat: 'm3', owner: false }
  const company = { kind: 'session' as const, scope: 'COMPANY' as const, participants: ['p-lily'] }
  const personal = { kind: 'session' as const, scope: 'PERSONAL' as const, participants: ['p-lily'] }
  check('#68 誰能聽：上傳者、參與者、負責人；其他人不行', rules.canListen(own, company, { uploadedBy: 'lily' }) && rules.canListen(lily44, company, { uploadedBy: 'yz' }) && rules.canListen(m344, company, { uploadedBy: 'm3' }) && !rules.canListen(m344, company, { uploadedBy: 'lily' }))
  check('#68 個人節奏：只有本人與負責人', rules.canListen(lily44, personal, { uploadedBy: 'lily' }) && rules.canListen(own, personal, { uploadedBy: 'lily' }) && !rules.canListen(m344, personal, { uploadedBy: 'lily' }) && !rules.canUpload(m344, personal))
  check('#68 誰能上傳：負責人、參與者；沒有參與者的公司節奏照舊誰都能記', rules.canUpload(own, company) && rules.canUpload(lily44, company) && !rules.canUpload(m344, company) && rules.canUpload(m344, { kind: 'session', scope: 'COMPANY', participants: [] }))
  const now44 = new Date('2032-03-31T00:00:00Z')
  check('#68 只有上傳者能刪；30 天內可還原、之後封存', rules.canRemove(lily44, { uploadedBy: 'lily' }) && !rules.canRemove(own, { uploadedBy: 'lily' }) && rules.canRestore(lily44, { uploadedBy: 'lily', removedAt: new Date('2032-03-02T00:00:01Z') }, now44) && !rules.canRestore(lily44, { uploadedBy: 'lily', removedAt: new Date('2032-03-01T00:00:00Z') }, now44) && rules.isArchivedRemoval({ removedAt: new Date('2032-03-01T00:00:00Z') }, now44))

  /* ---------- 靜態 ---------- */
  const mig44 = readFileSync('prisma/migrations/20261207065500_r44_status_interview_followups/migration.sql', 'utf8')
  check('#68～#71 migration 只新增（沒有 DROP、沒有改舊欄的型別或刪資料）', !/\bDROP\b|DELETE FROM|ALTER COLUMN|RENAME/i.test(mig44) && (mig44.match(/ADD COLUMN/g) || []).length === 11 && (mig44.match(/CREATE TABLE/g) || []).length === 3)
  check('#70 複核表的外鍵 RESTRICT（觀察刪不掉）', /status_coding_reviews_observation_id_fkey[^;]+ON DELETE RESTRICT/.test(mig44))
  const svc44 = readFileSync('src/lib/services/status-interview.service.ts', 'utf8')
  check('#69 不進獎金、確認層、考核（服務端不碰 confirmedFact、bonus、payroll）', !/db\.confirmedFact|bonusAmount|payroll/i.test(svc44))
  check('#69 參與者判斷與專案硬碟同一條（projectLevelForViewer，full: false）', /projectLevelForViewer\(viewer, m\.phaseNode\.projectId\)/.test(svc44) && /full: false/.test(svc44))
  check('#70 抽樣複核只有負責人；查詢只拿 confirmed／edited', /if \(!actor\.owner\) return null/.test(svc44) && /if \(!actor\.owner\) throw new SitvError\("not_found"/.test(svc44) && /observedOn: \{ startsWith: `\$\{month\}-` \}, personState: \{ in: \["confirmed", "edited"\] \}/.test(svc44))
  check('F 模型丟錯保留估價（不記 0）', /: slot\.estimate/.test(svc44) && /estimated: true/.test(svc44))
  check('G client_refs 原子 UPDATE 裡只保留最近 64 個', /MAX_CLIENT_REFS = 64/.test(svc44) && /WHERE t\.ord > jsonb_array_length\(client_refs\) \+ 1 - \$\{MAX_CLIENT_REFS\}/.test(svc44))
  const mediaSvc = readFileSync('src/lib/services/operating-media.service.ts', 'utf8')
  check('#68 錄音服務沒有任何刪除、不寫逐字稿', !/\.(delete|deleteMany)\(/.test(mediaSvc) && !/transcript:/.test(mediaSvc) && !/deleteObject/.test(mediaSvc))
  check('#68 掛在哪裡一律限這個工作區（工作台編號推出的主鍵或 workbenchRef），不收前端給的主鍵當權限依據', /db\.rhythm\.findFirst\(\{ where: \{ workspaceId: actor\.workspaceId, OR: \[/.test(mediaSvc) && /db\.occasion\.findFirst\(\{ where: \{ workspaceId: actor\.workspaceId, OR: \[/.test(mediaSvc))
  const mediaRoute = readFileSync('src/app/api/company/operating/media/route.ts', 'utf8')
  check('#68 錄音 API：要席位、資料庫模式、GET 包可見性關卡', /no_seat/.test(mediaRoute) && /source_not_database/.test(mediaRoute) && /withViewerGate/.test(mediaRoute) && /gateJson\("media"/.test(mediaRoute))
  const aiFiles44 = ['src/lib/ai/tool-library/registry.ts', 'src/lib/ai/journal-ai/corpus-loader.ts', 'src/lib/ai/journal-ai/tools.ts', 'src/lib/services/operating-store.service.ts']
  check('#68 #70 公司 AI 工具庫、日誌語料、工作台 store 都不讀錄音與抽樣複核（AI 不讀音檔）', aiFiles44.every((f) => !/operatingMedia|operating_media|statusCodingReview|status_coding_reviews/.test(readFileSync(f, 'utf8'))))
  const cmd44 = readFileSync('src/lib/services/operating-commands.service.ts', 'utf8')
  check('#69 completedAt：標已達成那一刻記、原本已達成不改、改回進行中清空', /existing\?\.status === "COMPLETED" \? \(existing\.completedAt \?\? null\) : new Date\(\)\) : null/.test(cmd44))

  /* ---------- 畫面（預覽模式，示範資料） ---------- */
  let r4 = await mount('yz')
  await goToday(r4)
  const side4 = () => r4.root.querySelector('.sitv-side, .om-insp')
  check('#71 負責人：本週實況下有「團隊狀態」分布，旁邊一行「目前 N 人回答」', /團隊狀態 · W37/.test(text(side4())) && /目前 2 人回答/.test(text(side4())) && r4.root.querySelectorAll('.sitv-pb').length === 5)
  check('#69 負責人：里程碑回顧只列本人確認過的', /里程碑回顧/.test(text(r4.root.querySelector('[data-sitv-ms-owner]'))) && /客戶當場確認流程/.test(text(side4())) && !/需要一位設計支援兩天/.test(text(side4())))
  ;(r4.root.querySelector('[data-sitv-review-entry]') as HTMLElement | null)?.click()
  await tick(40)
  check('#70 負責人：抽樣複核——樣本、分類對／不對、分類層級的結果表', r4.root.querySelectorAll('[data-sitv-review]').length === 2 && !!r4.root.querySelector('[data-sitv-review-summary]') && /抽樣正確/.test(text(r4.root.querySelector('[data-sitv-review-summary]'))))
  ;(r4.root.querySelector('[data-sitv-review="d-r1"] [data-sitv-right]') as HTMLElement | null)?.click()
  await tick(40)
  check('#70 按「分類對」記下判定', /對/.test(text(r4.root.querySelector('[data-sitv-review="d-r1"] .ssot-chip'))))
  check('#70 樣本不顯示是誰的（不分人）', !/宇星|Lily/.test(text(r4.root.querySelector('[data-sitv-review="d-r1"]'))))
  check('第 44 輪負責人：全程沒有 runtime 錯誤', r4.errors.length === 0, r4.errors.slice(0, 3))
  r4.workbench.destroy()

  r4 = await mount('lily')
  r4.workbench.navigate('operating', 0)
  await tick(80)
  const lside = () => r4.root.querySelector('.sitv-side')
  check('#69 成員：我的實況裡有里程碑回顧的待確認觀察，可確認／修改／隱藏', /里程碑回顧 ·/.test(text(lside())) && !!r4.root.querySelector('[data-sitv-ms-mine] [data-sitv-obs="d-m2"]') && Array.from(r4.root.querySelectorAll('[data-sitv-obs="d-m2"] button')).some((b) => text(b) === '確認'))
  check('#71 成員：看得到同一份團隊狀態分布', /團隊狀態 · W37/.test(text(lside())) && /目前 2 人回答/.test(text(lside())))
  check('#70 成員：沒有抽樣複核的入口或內容', !r4.root.querySelector('[data-sitv-review-entry], [data-sitv-review]') && !/抽樣複核/.test(r4.root.innerHTML))
  check('第 44 輪成員：全程沒有 runtime 錯誤', r4.errors.length === 0, r4.errors.slice(0, 3))
  r4.workbench.destroy()

  /* ---------- 畫面（資料庫模式）：第 5 題、里程碑回顧作答、訊號入口 ---------- */
  const MSID = '55555555-5555-5555-5555-555555555555'
  const v44 = openView(false, 'lily') as Record<string, unknown>
  ;(v44.questions as unknown[]).push({ key: 'team', n: 5, q: '這週團隊合作得順不順？（1～5，可不答）', hint: '1＝很不順，5＝很順', scale: true, optional: true })
  v44.milestoneQuestions = [
    { key: 'good', n: 1, q: '這個里程碑做得好的是什麼？', hint: '' },
    { key: 'surprise', n: 2, q: '過程中有什麼意外？', hint: '' },
    { key: 'risk', n: 3, q: '接下來的風險？', hint: '' },
    { key: 'support', n: 4, q: '需要什麼支援？', hint: '' },
  ]
  v44.teamPulse = { week: '2026-W37', label: 'W37', n: 1, dist: null, median: null, hidden: true }
  ;(v44.me as Record<string, unknown>).milestones = [{ id: MSID, kind: 'milestone', title: 'M04 網站一版', status: 'open', opensAt: '2026-09-10T01:00:00.000Z', closesAt: '2026-09-17T01:00:00.000Z', answers: [], observations: [] }]
  serverView = v44
  r4 = await mount('lily', true)
  r4.workbench.navigate('operating', 0)
  await tick(120)
  check('#69 資料庫模式：我的實況有「里程碑「M04 網站一版」回顧開放中」入口', /里程碑「M04 網站一版」回顧開放中/.test(text(r4.root.querySelector(`[data-sitv-ms="${MSID}"]`))))
  check('#71 資料庫模式：只有 1 人回答時寫「目前 1 人回答」「回答人數不足，暫不顯示」、不畫分布（安全驗證第一次修正）', /目前 1 人回答/.test(text(r4.root.querySelector('.sitv-side'))) && !!r4.root.querySelector('[data-sitv-pulse-hidden]') && /回答人數不足，暫不顯示/.test(text(r4.root.querySelector('[data-sitv-pulse]'))) && !r4.root.querySelector('[data-sitv-pulse] .sitv-pbars'))
  ;(r4.root.querySelector('.sitv-side .sitv-entry:not([data-sitv-ms])') as HTMLElement | null)?.click()
  await tick(60)
  check('#71 作答：五題，第 5 題是可不答的 1～5', r4.root.querySelectorAll('.sitv-qa').length === 5 && r4.root.querySelectorAll('.sitv-team button').length === 5 && /可不答/.test(text(r4.root.querySelector('[data-sitv-q="team"]'))))
  const b4 = calls.length
  ;(Array.from(r4.root.querySelectorAll('.sitv-team button')).find((b) => text(b) === '4') as HTMLElement | undefined)?.click()
  await tick(60)
  const tp = calls.slice(b4).find((c) => c.method === 'POST' && c.url.startsWith('/api/company/operating/status-interview'))
  check('#71 按第 5 題的分數：POST answer questionKey=team text=4', tp?.body?.action === 'answer' && tp?.body?.questionKey === 'team' && tp?.body?.text === '4', tp?.body)
  r4.workbench.destroy()
  r4 = await mount('lily', true)
  r4.workbench.navigate('operating', 0)
  await tick(120)
  ;(r4.root.querySelector(`[data-sitv-ms="${MSID}"]`) as HTMLElement | null)?.click()
  await tick(60)
  check('#69 里程碑回顧作答：四題（做得好、意外、風險、支援），標題寫里程碑', r4.root.querySelectorAll('.sitv-qa').length === 4 && /里程碑「M04 網站一版」回顧/.test(text(r4.root.querySelector('.sitv-side'))) && ['good', 'surprise', 'risk', 'support'].every((k) => !!r4.root.querySelector(`[data-sitv-q="${k}"]`)))
  const ta4 = r4.root.querySelector('[data-sitv-q="good"] textarea') as HTMLTextAreaElement | null
  if (ta4) {
    ta4.value = '客戶當場確認流程'
    ta4.dispatchEvent(new (r4.root.ownerDocument.defaultView as unknown as typeof globalThis).Event('input', { bubbles: true }))
  }
  const b5 = calls.length
  ;(Array.from(r4.root.querySelectorAll('[data-sitv-q="good"] button')).find((b) => text(b) === '存這題') as HTMLElement | undefined)?.click()
  await tick(60)
  const mp = calls.slice(b5).find((c) => c.method === 'POST' && c.url.startsWith('/api/company/operating/status-interview'))
  check('#69 存這題：POST 帶里程碑那一場的 sessionId', mp?.body?.action === 'answer' && mp?.body?.sessionId === MSID && mp?.body?.questionKey === 'good', mp?.body)
  check('#69 跳過鈕寫「跳過這次」', Array.from(r4.root.querySelectorAll('.sitv-submit button')).some((b) => text(b) === '跳過這次'))
  r4.workbench.navigate('signal', 0)
  await tick(80)
  check('#69 訊號：里程碑回顧也有一行作答入口', /里程碑「M04 網站一版」回顧開放中/.test(text(r4.root.querySelector('[data-sitv-signal-ms]'))))
  r4.workbench.destroy()

  /* ---------- 錄音（#68）：活動檢查器與節奏的每一次 ---------- */
  const mediaCalls: string[] = []
  const baseFetch = g.fetch as (u: unknown, i?: unknown) => Promise<unknown>
  g.fetch = async (url: unknown, init?: { method?: string; body?: string }) => {
    const u = String(url)
    if (u.startsWith('/api/company/operating/media')) {
      mediaCalls.push((init?.method || 'GET') + ' ' + u)
      const json = (v: unknown) => ({ ok: true, status: 200, json: async () => v })
      if (u.includes('?id=')) return json({ url: 'https://r2.invalid/get/x.m4a' })
      return json({ saved: true, canUpload: true, maxBytes: 209715200, items: [{ id: '66666666-6666-6666-6666-666666666666', filename: 'R44-會議錄音.m4a', bytes: 2097152, mimeType: 'audio/mp4', uploadedBy: 'lily', createdAt: '2026-09-10T02:00:00Z', removed: false, canRemove: true, canRestore: false }] })
    }
    return baseFetch(url, init)
  }
  serverView = openView(false, 'yz')
  // 示範資料的活動都還沒到：加一個已經過去的活動（只在這支檢查裡）
  r4 = (await mountAll(
    'showcase',
    runtimePath,
    (state) => {
      state.dataSource = 'database'
      const data = state.data as Record<string, unknown>
      data.me = 'yz'
      ;(data.occasions as Array<Record<string, unknown>>).push(
        { id: 'OC-R44', title: 'R44 過去的活動', cat: '公司活動', onDate: '2026-09-05', actorIds: ['lily'], star: false, prep: [], recap: '' },
        { id: 'OC-R44F', title: 'R44 很久以後的活動', cat: '公司活動', onDate: '2099-01-05', actorIds: ['lily'], star: false, prep: [], recap: '' },
      )
      return state
    },
    { walk: false },
  )) as unknown as Mounted
  r4.workbench.navigate('operating', 0)
  await tick(80)
  ;(Array.from(r4.root.querySelectorAll('.om-tree .om-ti')).find((b) => text(b.querySelector('span')) === '活動') as HTMLElement | undefined)?.click()
  await tick(60)
  const snap = (r4.workbench as unknown as { snapshot(): { occasions: Array<{ id: string; title: string; onDate: string; endOn?: string }> } }).snapshot()
  const pastOcc = snap.occasions.filter((o) => (o.endOn || o.onDate) <= '2026-09-11').sort((a, b) => (a.onDate < b.onDate ? 1 : -1))[0]
  const futOcc = snap.occasions.find((o) => o.id === 'OC-R44F')
  const rowByTitle = (t: string) => Array.from(r4.root.querySelectorAll('[data-ssot-tbl="opMaster"] tr.ssot-r')).find((x) => text(x.querySelector('.ssot-t1')).includes(t)) as HTMLElement | undefined
  rowByTitle(pastOcc?.title || '___')?.click()
  await tick(120)
  const omm = () => r4.root.querySelector('[data-om-oc] .omm')
  check('#68 活動（到了的）檢查器有「錄音」：檔名、大小、播放、下載、上傳', !!omm() && /R44-會議錄音\.m4a/.test(text(omm())) && /2\.0 MB/.test(text(omm())) && !!omm()?.querySelector('[data-omm-play]') && !!omm()?.querySelector('[data-omm-download]') && !!omm()?.querySelector('[data-omm-upload] input[type="file"]'), text(r4.root.querySelector('[data-om-oc]')).slice(0, 200))
  check('#68 清單是向伺服器要的（帶活動編號，不在畫面判斷權限）', mediaCalls.some((c) => c.startsWith('GET /api/company/operating/media?target=occasion&occasion=' + encodeURIComponent(pastOcc?.id || ''))), mediaCalls)
  ;(omm()?.querySelector('[data-omm-play]') as HTMLElement | null)?.click()
  await tick(80)
  check('#68 播放：每次跟伺服器換網址，畫出播放器', !!omm()?.querySelector('audio[data-omm-player]') && mediaCalls.some((c) => c.includes('?id=66666666')))
  check('#68 只播放與下載：沒有逐字稿', !/逐字稿/.test(text(omm())))
  if (futOcc) {
    rowByTitle(futOcc.title)?.click()
    await tick(80)
    check('#68 還沒到的活動沒有錄音區塊（和事後回顧一樣）', r4.root.querySelector('[data-om-oc]')?.getAttribute('data-om-oc') === futOcc.id && !r4.root.querySelector('[data-om-oc] .omm'), [r4.root.querySelector('[data-om-oc]')?.getAttribute('data-om-oc'), futOcc.id, futOcc.onDate])
  }
  check('#68 全程沒有 runtime 錯誤', r4.errors.length === 0, r4.errors.slice(0, 3))
  r4.workbench.destroy()
  g.fetch = baseFetch
}


/* ================================================================== */
/* 第 44 輪（Owner #74／#75／#76）：看著題目錄音回答、離線轉文字、狀態更新建議          */
/* ================================================================== */
{
  const lib76 = await import('../src/lib/status-interview/status-interview')
  /* ---------- 純函式 ---------- */
  check('#74 量表題不錄音、文字題可以錄', !lib76.recordableKey('weekly', 'confidence') && !lib76.recordableKey('weekly', 'team') && lib76.recordableKey('weekly', 'stuck') && lib76.recordableKey('milestone', 'risk') && !lib76.recordableKey('milestone', 'done'))
  const ans = [{ ref: 'sitv:x#stuck', kind: 'answer' as const, label: '實況訪談 W37 · 第 2 題', text: '邀請函模組卡在設計稿', questionKey: 'stuck', n: 2, segments: [1, 2] }]
  const targets = { task_blocker: [{ ref: 'tk:BA-031', label: '邀請函模組' }], milestone_risk: [], project_health: [] }
  const v = lib76.validateSuggestions(
    {
      suggestions: [
        { kind: 'task_blocker', target: 'tk:BA-031', value: '等設計稿', source: 'sitv:x#stuck', quote: '卡在設計稿', segment: 2 },
        { kind: 'task_blocker', target: 'tk:OTHER', value: '別人的', source: 'sitv:x#stuck', quote: 'x' },
        { kind: 'project_health', target: 'pj:P', value: 'x', health: 'RISK', source: 'sitv:x#stuck', quote: 'x' },
        { kind: 'salary', target: 'tk:BA-031', value: 'x', source: 'sitv:x#stuck', quote: 'x' },
        { kind: 'task_blocker', target: 'tk:BA-031', value: '重複', source: 'sitv:x#stuck', quote: 'x' },
      ],
    },
    ans,
    targets,
  )
  check('#75 建議驗證：只收伺服器給的對象、清單內的種類；同一對象只留一筆', v.length === 1 && v[0].targetRef === 'tk:BA-031' && v[0].value === '等設計稿', v)
  check('#75 建議附來源：題號、錄音段（要是那一題有的）、原話', v[0].source.n === 2 && JSON.stringify(v[0].source.segments) === '[2]' && v[0].source.quote === '卡在設計稿')
  const v2 = lib76.validateSuggestions({ suggestions: [{ kind: 'task_blocker', target: 'tk:BA-031', value: '等', source: 'sitv:x#stuck', quote: '模型改寫', segment: 7 }] }, ans, targets)
  check('#75 引句不是原文就換成原文、錄音段不對就用那一題全部的段', v2[0].source.quote === '邀請函模組卡在設計稿' && JSON.stringify(v2[0].source.segments) === '[1,2]')
  check('#75 規則版：卡在哪對到本人的工作 → 卡點建議', lib76.ruleSuggestions(ans, targets).length === 1 && lib76.ruleSuggestions([{ ...ans[0], text: '沒有' }], targets).length === 0)
  check('#75 建議提示：不寫金額、獎金、薪資，不推論情緒', /不寫金額、獎金、薪資/.test(lib76.SUGGEST_SYSTEM) && /不推論情緒/.test(lib76.SUGGEST_SYSTEM))
  /* 繁簡轉換（#76-2）：只換字、不換詞（「窗口」不會變「視窗」、「數據」不會變「資料」） */
  const OpenCC = await import('opencc-js/cn2t')
  const tw = OpenCC.Converter({ from: 'cn', to: 'tw' })
  check('#76 Whisper 的簡體轉成繁體（台灣字形），不做詞彙替換', tw('这个里程碑做得好的是客户当场就确认了流程，我在等他们的窗口回复，成效数据') === '這個里程碑做得好的是客戶當場就確認了流程，我在等他們的窗口回覆，成效數據', tw('这个里程碑做得好的是客户当场就确认了流程，我在等他们的窗口回复，成效数据'))

  /* ---------- 靜態 ---------- */
  const svc76 = readFileSync('src/lib/services/status-interview.service.ts', 'utf8')
  const sug76 = readFileSync('src/lib/services/status-suggestion.service.ts', 'utf8')
  check('#74 錄音：只有本人（播放、完成上傳都查席位）；沒有刪除；90 天後只標封存', /if \(!row \|\| row\.seat !== actor\.seat\) throw new SitvError\("not_found", 404, "找不到這一段錄音。"\)/.test(svc76) && /statusAnswerRecording\.updateMany\(\{ where: \{ archivedAt: null, archiveAfter: \{ lte: now \} \}, data: \{ archivedAt: now \} \}\)/.test(svc76) && !/\.(delete|deleteMany)\(/.test(svc76) && !/\.(delete|deleteMany)\(/.test(sug76))
  check('#75 送 AI 的建議素材只有本人沒封存的回答（answerSources 略過團隊自評）＋伺服器算的對象', /const sources = answerSources\(s\.id, s\.week, readable, kind\)/.test(svc76) && /ownerKey: actor\.seat/.test(svc76) && /ownerId: actor\.profileId/.test(svc76) && /const projects = actor\.owner/.test(svc76))
  check('#75 建議的模型呼叫先佔帳（帳本 step=suggest、上限 1）', /meteredCall\(s\.id, actor\.seat, "suggest", "\*", 1, now, SITV_SUGGEST_MAX_TOKENS/.test(svc76))
  check('#75 寫回只在本人按「套用」時：先佔住這一筆、再查一次權限（本人的工作／本人帶的專案的里程碑／負責人才能改健康）', /state: "applying"/.test(sug76) && /workbenchRef: ref, ownerKey: actor\.seat/.test(sug76) && /project: \{ workspaceId: actor\.workspaceId, ownerId: actor\.profileId \}/.test(sug76) && /if \(!actor\.owner\) throw new SitvError\("forbidden", 403, "專案健康只有負責人能改。"\)/.test(sug76))
  check('#75 寫回不碰金額、獎金、確認層', !/bonus|amount|confirmedFact|payroll|txn/i.test(sug76))
  check('#75 修正 · 寫回前核對種類與對象前綴（tk:／ms:／pj:）；卡點與里程碑風險以本人名義走命令管線；專案健康在交易裡寫並記稽核', /if \(!x\.targetRef\.startsWith\(PREFIX\[kind\]\)/.test(sug76) && /applyOperatingCommands\(ctx\.user, ctx\.seat/.test(sug76) && /db\.\$transaction\(async \(tx\) =>/.test(sug76) && /const version = await readOperatingVersion\(\)\n    const command = await build\(\)/.test(sug76) && /tx\.operatingCommandLog\.create/.test(sug76) && /ctx\.seat\.actor !== actor\.seat \|\| ctx\.user\.id !== actor\.profileId/.test(sug76))
  const client76 = readFileSync('src/lib/status-interview/stt/whisper-client.ts', 'utf8')
  const worker76 = readFileSync('src/lib/status-interview/stt/whisper.worker.ts', 'utf8')
  check('#76 不用 Web Speech API、不接雲端轉寫（只有 transformers.js 在 worker 裡跑、權重來自公開模型）', ![client76, worker76].some((f) => /\bSpeechRecognition\b|webkitSpeech|openai|deepgram|assemblyai|speech\.googleapis/i.test(f)) && /new Worker\(new URL\("\.\/whisper\.worker\.ts", import\.meta\.url\), \{ type: "module" \}\)/.test(client76) && /device: "wasm"/.test(worker76) && /onnx-community\/whisper-small/.test(client76))
  check('#76 轉繁體只換字（cn → tw）', /from: "cn", to: "tw"/.test(client76))
  check('#76 辨識引擎的執行檔由自己的網域提供（不從 jsDelivr）：worker 指向 /vendor/onnxruntime-web/<版本>/，建置時複製', /\/vendor\/onnxruntime-web\/\$\{version\}\//.test(worker76) && /wasmPaths = \{ mjs: `\$\{base\}ort-wasm-simd-threaded\.mjs`, wasm: `\$\{base\}ort-wasm-simd-threaded\.wasm` \}/.test(worker76) && !/jsdelivr/.test(worker76 + client76) && /node scripts\/copy-ort-wasm\.mjs && next build/.test(readFileSync('package.json', 'utf8')) && /^\/public\/vendor\/onnxruntime-web\/$/m.test(readFileSync('.gitignore', 'utf8')))
  const rt76 = readFileSync('src/components/yuanzhan/v5/runtime.js', 'utf8')
  check('#76 只在按「轉成文字」時動態載入（runtime 沒有靜態 import 語音辨識或繁簡轉換）', rt76.includes("import('@/lib/status-interview/stt/whisper-client')") && !/^import .*(whisper|opencc|transformers)/m.test(rt76))
  check('#76 第一次下載前先顯示大小、可以取消；跑不動退回打字', /第一次轉文字要先下載語音辨識模型/.test(rt76) && /data-sitv-stt-cancel/.test(rt76) && /請直接打字，或用鍵盤的聽寫/.test(rt76))
  const css76 = readFileSync('src/components/yuanzhan/v5/status-interview.css', 'utf8')
  check('畫面第一次修正 · 手機（≤820）實況訪談與錄音的控制項至少 40px（以 --tap-min token 表示）', /@media \(max-width:820px\)\{\n  \.sitv \.btn,\.sitv-fix,\.sitv-stt-m button,\.sitv-recup,\.sitv-entry,\.sitv-sig,\.omm \.btn,\.omm-up\{min-height:var\(--tap-min,40px\)\}/.test(css76) && /\.sitv-scale button\{height:var\(--tap-min,40px\)/.test(css76))
  check('#76 提示照實說：轉文字在這台裝置上進行、不把聲音送到其他服務（錄音本身依 #74 存在公司空間，不能說「不會上傳」）', /轉文字在這台裝置上進行，不會把聲音送到其他服務/.test(rt76) && !/錄音不會上傳/.test(rt76))
  check('#71 少於 2 人回答時伺服器不給分布', /if \(pulse\.n < TEAM_PULSE_MIN\) return \{ week, label: weekLabel\(week\), n: pulse\.n, dist: null, median: null, hidden: true as const \}/.test(svc76) && lib76.TEAM_PULSE_MIN === 2)

  /* ---------- 畫面（資料庫模式）：錄音列、轉成文字、建議 ---------- */
  const SID76 = '77777777-7777-7777-7777-777777777777'
  const v76 = openView(false, 'lily') as Record<string, unknown>
  const me76 = v76.me as Record<string, unknown>
  ;(me76.session as Record<string, unknown>).recordings = [{ id: '88888888-8888-8888-8888-888888888888', questionKey: 'stuck', seq: 1, bytes: 30000, mimeType: 'audio/webm', createdAt: '2026-09-11T02:00:00Z', archived: false }]
  ;(me76.session as Record<string, unknown>).id = SID76
  me76.suggestions = [{ id: '99999999-9999-9999-9999-999999999999', kind: 'task_blocker', targetRef: 'tk:ISS-PM-2', targetLabel: '驗收報告送審', value: '等客戶簽回', health: null, source: { questionKey: 'stuck', n: 2, label: '實況訪談 W37 · 第 2 題', segments: [1], quote: '客戶說週三前會簽回' }, state: 'pending' }]
  serverView = v76
  let r4 = await mount('lily', true)
  r4.workbench.navigate('operating', 0)
  await tick(120)
  const sugCard = r4.root.querySelector('[data-sitv-sug="99999999-9999-9999-9999-999999999999"]')
  check('#75 我的實況：建議更新（只有你看得到）——種類、對象、可改的內容、來源（題號、錄音段）、原話', /建議更新/.test(text(r4.root.querySelector('[data-sitv-sugs]'))) && /任務卡點 · 驗收報告送審/.test(text(sugCard)) && /第 2 題 · 錄音第 1 段/.test(text(sugCard)) && /客戶說週三前會簽回/.test(text(sugCard)) && !!sugCard?.querySelector('textarea'))
  const ta76 = sugCard?.querySelector('textarea') as HTMLTextAreaElement | null
  if (ta76) {
    ta76.value = '等客戶簽回（週三前）'
    ta76.dispatchEvent(new (r4.root.ownerDocument.defaultView as unknown as typeof globalThis).Event('input', { bubbles: true }))
  }
  const b76 = calls.length
  ;(sugCard?.querySelector('[data-sitv-sug-apply]') as HTMLElement | null)?.click()
  await tick(60)
  const ap = calls.slice(b76).find((c) => c.method === 'POST' && c.url.startsWith('/api/company/operating/status-interview'))
  check('#75 套用：POST { action: suggestion, decision: apply, text: 本人改過的 }', ap?.body?.action === 'suggestion' && ap?.body?.decision === 'apply' && ap?.body?.text === '等客戶簽回（週三前）', ap?.body)
  ;(r4.root.querySelector('.sitv-side .sitv-entry:not([data-sitv-ms])') as HTMLElement | null)?.click()
  await tick(60)
  const recs = r4.root.querySelector('[data-sitv-q="stuck"] [data-sitv-recs]')
  check('#74 作答：文字題有錄音列（已錄的段、播放、轉成文字、上傳錄音檔），量表題沒有', /錄音第 1 段/.test(text(recs)) && !!recs?.querySelector('[data-sitv-play]') && !!recs?.querySelector('[data-sitv-stt]') && !!recs?.querySelector('[data-sitv-recup] input[type="file"]') && !r4.root.querySelector('[data-sitv-q="confidence"] [data-sitv-recs]'))
  check('#74 沒有麥克風錄音功能的瀏覽器（jsdom）不顯示錄音鈕、仍可上傳錄音檔', !recs?.querySelector('[data-sitv-record]'))
  check('#74 錄音沒有刪除鈕', !/刪除/.test(text(recs)))
  const b77 = calls.length
  ;(recs?.querySelector('[data-sitv-play]') as HTMLElement | null)?.click()
  await tick(60)
  check('#74 播放：向伺服器要本人那一段的短效網址（GET ?rec=）', calls.slice(b77).some((c) => c.method === 'GET' && c.url === '/api/company/operating/status-interview?rec=88888888-8888-8888-8888-888888888888'))
  check('畫面第一次修正 · 「錄音只有你聽得到」不再每題重複；作答頁頂端一句「回答與錄音只有你看得到」', !/錄音只有你聽得到/.test(r4.root.innerHTML) && (text(r4.root.querySelector('.sitv-side')).match(/回答與錄音只有你看得到/g) || []).length === 1)
  check('畫面第一次修正 · 「存這題」是次要鈕，「送出」才是主要鈕', !Array.from(r4.root.querySelectorAll('.sitv-qa button.pri')).some((b) => text(b) === '存這題') && Array.from(r4.root.querySelectorAll('.sitv-submit button.pri')).some((b) => /送出/.test(text(b))))

  // 轉文字失敗的退回路徑（模擬 worker 載入失敗）：瀏覽器看起來支援、模型也在快取，但 worker 一載入就回錯誤
  const gg = globalThis as unknown as Record<string, unknown>
  const saved = { Worker: gg.Worker, AudioContext: gg.AudioContext, caches: gg.caches }
  let workerMade = 0
  class FailingWorker {
    onmessage: ((e: { data: unknown }) => void) | null = null
    constructor() {
      workerMade++
    }
    postMessage(m: { type: string }) {
      if (m.type === 'load') setTimeout(() => this.onmessage?.({ data: { type: 'error', error: '模擬載入失敗' } }), 5)
    }
    terminate() {}
  }
  gg.Worker = FailingWorker
  gg.AudioContext = class {}
  gg.caches = { open: async () => ({ keys: async () => [{ url: 'https://huggingface.co/onnx-community/whisper-small/resolve/main/onnx/encoder_model_quantized.onnx' }, { url: 'https://huggingface.co/onnx-community/whisper-small/resolve/main/onnx/decoder_model_merged_quantized.onnx' }, { url: 'https://huggingface.co/onnx-community/whisper-base/resolve/main/onnx/encoder_model_quantized.onnx' }, { url: 'https://huggingface.co/onnx-community/whisper-base/resolve/main/onnx/decoder_model_merged_quantized.onnx' }] }) }
  const draftBefore = (r4.root.querySelector('[data-sitv-q="stuck"] textarea.sitv-ta') as HTMLTextAreaElement | null)?.value ?? ''
  ;(r4.root.querySelector('[data-sitv-q="stuck"] [data-sitv-stt]') as HTMLElement | null)?.click()
  for (let i = 0; i < 40 && !/請直接打字，或用鍵盤的聽寫/.test(Array.from(r4.root.ownerDocument.querySelectorAll('.toast')).map(text).join(' ') + text(r4.root.querySelector('#toasts'))); i++) await tick(25)
  const toastText = Array.from(r4.root.ownerDocument.querySelectorAll('.toast')).map(text).join(' ') + text(r4.root.querySelector('#toasts'))
  check('#76 轉文字失敗（worker 載入失敗）：退回「請直接打字，或用鍵盤的聽寫」、對話框收掉、回答框不被改', workerMade >= 1 && /請直接打字，或用鍵盤的聽寫/.test(toastText) && /模擬載入失敗/.test(toastText) && !r4.root.querySelector('[data-sitv-stt-run], [data-sitv-stt-ask]') && ((r4.root.querySelector('[data-sitv-q="stuck"] textarea.sitv-ta') as HTMLTextAreaElement | null)?.value ?? '') === draftBefore, { workerMade, toastText: toastText.slice(0, 160) })
  gg.Worker = saved.Worker
  gg.AudioContext = saved.AudioContext
  gg.caches = saved.caches
  check('第 44 輪錄音／建議畫面：沒有 runtime 錯誤', r4.errors.length === 0, r4.errors.slice(0, 3))
  r4.workbench.destroy()

  // 套用被伺服器拒絕：原因貼著那張建議卡顯示（不只跳底部 toast）
  const baseFetch2 = g.fetch as (u: unknown, i?: unknown) => Promise<unknown>
  g.fetch = async (url: unknown, init?: { method?: string; body?: string }) => {
    const body = init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : null
    if (String(url).startsWith('/api/company/operating/status-interview') && body?.action === 'suggestion') return { ok: false, status: 403, json: async () => ({ ok: false, code: 'forbidden', error: '這件工作現在不是你負責的，不能改它的卡點。' }) }
    return baseFetch2(url, init)
  }
  serverView = v76
  r4 = await mount('lily', true)
  r4.workbench.navigate('operating', 0)
  await tick(120)
  check('畫面第一次修正 · 建議區不再重複「只有你看得到」（面板頂端那一句保留）', !/只有你看得到/.test(text(r4.root.querySelector('[data-sitv-sugs]'))) && /只有你看得到/.test(text(r4.root.querySelector('.sitv-h'))))
  ;(r4.root.querySelector('[data-sitv-sug="99999999-9999-9999-9999-999999999999"] [data-sitv-sug-apply]') as HTMLElement | null)?.click()
  await tick(80)
  check('畫面第一次修正 · 套用被拒：那張建議卡下方一行原因（貼著按鈕）', /不是你負責的/.test(text(r4.root.querySelector('[data-sitv-sug="99999999-9999-9999-9999-999999999999"] [data-sitv-sug-err]'))))
  r4.workbench.destroy()
  g.fetch = baseFetch2
}

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
