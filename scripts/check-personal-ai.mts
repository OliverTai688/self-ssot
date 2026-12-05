/**
 * 個人 AI（AIINPUT-LEGACY-1）純規則檢查：歷史整理、每人上限與頻率、系統提示的資料界線、AgentFacts-lite。
 *
 *   pnpm exec tsx scripts/check-personal-ai.mts
 *
 * 資料庫與模型呼叫的實測在 scripts/verify-personal-ai.mts（本機拋棄式 Postgres＋本機假的 Claude 服務）。
 */
import {
  DEFAULT_PERSONAL_CAP_USD,
  MAX_HISTORY_CHARS,
  MAX_HISTORY_TURNS,
  MAX_PROMPT_CHARS,
  PERSONAL_AI_FACTS,
  PERSONAL_HEADROOM_MICRO,
  personalBlock,
  personalBudgetConfig,
  personalSystemPrompt,
  shapeHistory,
} from '../src/lib/ai/personal-ai/personal-ai'

let checks = 0
let failed = 0
function check(name: string, condition: boolean, detail = '') {
  checks += 1
  if (condition) return console.log(`PASS  ${name}`)
  failed += 1
  console.error(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`)
}

// ---- 歷史 ----
const welcome = { sender: 'ai', type: 'text', content: '歡迎回來，今天想整理什麼？' }
const t = (sender: string, content: string, type = 'text') => ({ sender, type, content });
{
  const shaped = shapeHistory([welcome, t('user', '幫我整理本週'), t('ai', '好的'), t('user', '再補一點')], '再補一點')
  check('開頭的歡迎詞拿掉，第一則是使用者', shaped[0].role === 'user' && shaped[0].content === '幫我整理本週')
  check('這次的問題只出現一次、在最後', shaped.filter((m) => m.content === '再補一點').length === 1 && shaped[shaped.length - 1].content === '再補一點')
  check('角色交錯', shaped.every((m, i) => i === 0 || m.role !== shaped[i - 1].role))
}
{
  const shaped = shapeHistory([t('user', 'A'), t('user', 'B'), t('system', '匯入通知'), t('ai', 'x', 'card'), t('ai', 'C')], 'D')
  check('連續同角色合併、非文字與系統訊息丟掉', shaped.length === 3 && shaped[0].content === 'A\n\nB' && shaped[1].content === 'C' && shaped[2].content === 'D', JSON.stringify(shaped))
}
{
  const many = Array.from({ length: 200 }, (_, i) => t(i % 2 ? 'ai' : 'user', `第 ${i} 則`))
  const shaped = shapeHistory(many, '最新的問題')
  check('歷史最多帶 MAX_HISTORY_TURNS 則（加上這次的問題）', shaped.length <= MAX_HISTORY_TURNS + 1, String(shaped.length))
  check('留下的是最近的', shaped.some((m) => m.content === '第 199 則') && !shaped.some((m) => m.content === '第 0 則'))
}
{
  const long = Array.from({ length: 10 }, (_, i) => t(i % 2 ? 'ai' : 'user', 'x'.repeat(7000)))
  const shaped = shapeHistory(long, 'q')
  check('總字數不超過上限', shaped.reduce((n, m) => n + m.content.length, 0) <= MAX_HISTORY_CHARS)
  const huge = shapeHistory([], 'y'.repeat(50_000))
  check('單一問題截到上限', huge.length === 1 && huge[0].content.length <= MAX_PROMPT_CHARS + 1)
}
check('歷史不是陣列也不會壞', shapeHistory(null as unknown as [], 'hi').length === 1)

// ---- 預算與頻率 ----
const c = personalBudgetConfig({})
check('預設每人每月上限', c.capMicro === DEFAULT_PERSONAL_CAP_USD * 1_000_000)
check('環境變數可調、負數與亂碼退回預設', personalBudgetConfig({ cap: '5', perMinute: '2' }).capMicro === 5_000_000 && personalBudgetConfig({ cap: '-3', perMinute: 'abc' }).capMicro === c.capMicro)
check('還有額度就放行', personalBlock({ spentMicro: 0, running: 0, lastMinute: 0 }, c) === null)
check('一分鐘內問太多次就擋', personalBlock({ spentMicro: 0, running: 0, lastMinute: c.perMinute }, c) === 'rate_limit')
check('這一次的預留會超過上限就擋', personalBlock({ spentMicro: c.capMicro - PERSONAL_HEADROOM_MICRO + 1, running: 0, lastMinute: 0 }, c) === 'month_cap')
check('進行中的呼叫也佔預留', personalBlock({ spentMicro: c.capMicro - 2 * PERSONAL_HEADROOM_MICRO, running: 1, lastMinute: 0 }, c) === null && personalBlock({ spentMicro: c.capMicro - 2 * PERSONAL_HEADROOM_MICRO + 1, running: 1, lastMinute: 0 }, c) === 'month_cap')

// ---- 系統提示 ----
const zh = personalSystemPrompt('reflection', 'zh-TW')
const en = personalSystemPrompt('unknown-mode', 'en-US')
check('系統提示說明自己不代表公司、讀不到公司資料', zh.includes('不代表公司') && zh.includes('讀不到') && en.includes('cannot read their company workspace'))
check('模式標籤帶進提示、未知模式退回一般', zh.includes('個人反思') && en.includes('mode: general'))

// ---- AgentFacts-lite ----
check('個人 AI 是獨立主體、不對外註冊', PERSONAL_AI_FACTS.identity.kind === 'personal' && PERSONAL_AI_FACTS.registry.externalRegisterable === false)
check('個人 AI 不寫入、不對外輸出、不讀公司資料', PERSONAL_AI_FACTS.trust.writes === 'none' && PERSONAL_AI_FACTS.trust.publicOutput === false && PERSONAL_AI_FACTS.dataScope.neverReads.includes('公司工作台資料'))

// ---- 工作台入口（AIINPUT-LEGACY-2）：只在個人空間 ----
{
  const fs = await import('node:fs')
  const src = fs.readFileSync('src/components/yuanzhan/v5/personal-ai.source.js', 'utf8')
  const runtime = fs.readFileSync('src/components/yuanzhan/v5/runtime.js', 'utf8')
  check('工作台 runtime 已含個人 AI（重新產生過）', runtime.includes('VIEWS.pai') && runtime.includes('/api/company/operating/personal-ai'))
  check('圓展空間的側欄與 ⌘K 拿掉個人 AI、落在圓展空間時退回日誌', src.includes("if (space === 'team')") && src.includes("space !== 'personal'") && src.includes("S.wb = 'journal'"))
  check('錯誤與示範說明不當成歷史送回去', src.includes('!m.err && !m.demo'))
  check('對話串是 role=log', src.includes('role="log"'))
}

console.log(`\n${checks - failed}/${checks} 項通過`)
if (failed) process.exit(1)
