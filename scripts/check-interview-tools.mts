/**
 * 公司 AI 的訪談 AI 工具（RES-042 TL-3）驗收：開放條件、預設怎麼加工具、示範 client、正式 client（打本機假的 interview-ai）。
 *
 *   pnpm ops:interview-tools:check
 *
 * 正式 client 驗的是這一端的防線：帶金鑰、只留合約欄位、撤回與刪除要求再擋一次、錯誤講清楚但不洩漏。
 */
import http from 'node:http'

import type { JournalCorpus } from '../src/lib/ai/journal-ai/corpus'
import { JOURNAL_AI_SYSTEM } from '../src/lib/ai/journal-ai/system-prompt'
import { AI_PRESETS, presetFor, presetRuntime, toolDefinitions, toolsForPreset } from '../src/lib/ai/tool-library/registry'
import { httpInterviewClient, interviewAvailability, interviewCallsOf, interviewClientFromEnv, mockInterviewClient, type InterviewClient } from '../src/lib/ai/tool-library/toolsets/interview'
import { runToolFrom } from '../src/lib/ai/tool-library/types'

const results: [string, string, string][] = []
const ok = (name: string, cond: boolean, extra?: string) => results.push([cond ? 'PASS' : 'FAIL', name, cond ? '' : extra ?? ''])

const corpus: JournalCorpus = { viewer: 'yz', seats: ['yz', 'lily'], lines: [], dayTitles: {}, objects: [], activity: [], today: '2026-12-04' }
const names = (presetId: string, interview: boolean) => toolDefinitions(presetRuntime(presetId, { interview }).tools).map((t) => t.name)

/* 開放條件 */
ok('A1 金鑰與網址都有才是 live；只有一個不算', interviewAvailability({ INTERVIEW_AI_BASE_URL: 'https://x', INTERVIEW_AI_API_KEY: 'k' }) === 'live' && interviewAvailability({ INTERVIEW_AI_BASE_URL: 'https://x' }) === 'unavailable' && interviewAvailability({ INTERVIEW_AI_API_KEY: 'k' }) === 'unavailable')
ok('A2 INTERVIEW_AI_MODE=mock 才用示範資料；什麼都沒設＝不開放（正式站現況）', interviewAvailability({ INTERVIEW_AI_MODE: 'mock' }) === 'mock' && interviewAvailability({}) === 'unavailable' && interviewClientFromEnv({}) === null)
ok('A3 live 優先於 mock', interviewAvailability({ INTERVIEW_AI_MODE: 'mock', INTERVIEW_AI_BASE_URL: 'https://x', INTERVIEW_AI_API_KEY: 'k' }) === 'live')

/* 預設 */
ok('P1 沒接上時專案助理的工具與系統提示完全不變', JSON.stringify(names('project', false)) === JSON.stringify(toolDefinitions(toolsForPreset('project')).map((t) => t.name)) && presetRuntime('project').system === presetFor('project').system)
ok('P2 接上時訪談工具加在最後（前面的順序不變）', JSON.stringify(names('project', true)) === JSON.stringify([...names('project', false), 'list_interviews', 'get_interview', 'ask_interviews']))
ok('P3 接上時系統提示多一段訪談規則', presetRuntime('project', { interview: true }).system.startsWith(presetFor('project').system) && presetRuntime('project', { interview: true }).system.includes('⟦interview:12#m34⟧'))
ok('P4 日誌助理就算接上也不給訪談工具（RES-042 Q2 未定）', !names('journal', true).some((n) => n.includes('interview')) && presetRuntime('journal', { interview: true }).system === JOURNAL_AI_SYSTEM)

/* Claude strict 工具的上限：全部工具加起來最多 16 個可為 null／union 的參數（2026-12-05 正式站實測，超過整個請求被拒） */
const unions = (tools: ReturnType<typeof toolDefinitions>) =>
  tools.reduce((n, t) => n + Object.values(t.input_schema.properties as Record<string, { type?: unknown; anyOf?: unknown }>).filter((v) => Array.isArray(v.type) || Array.isArray(v.anyOf)).length, 0)
const counts = Object.keys(AI_PRESETS).flatMap((id) => [false, true].map((iv) => [`${id}${iv ? '+訪談' : ''}`, unions(toolDefinitions(presetRuntime(id, { interview: iv }).tools))] as const))
ok('U1 每個預設（含接上訪談時）可為 null 的參數都不超過 16 個', counts.every(([, n]) => n <= 16), JSON.stringify(counts))
ok('U2 訪談工具本身不用 null 參數', unions(toolDefinitions(presetRuntime('project', { interview: true }).tools)) === unions(toolDefinitions(presetRuntime('project').tools)))

/* 示範 client */
const mock = mockInterviewClient()
const run = (client: InterviewClient | undefined, name: string, input: unknown) => runToolFrom(presetRuntime('project', { interview: true }).tools, { corpus, interview: client }, name, input)
const li = await run(mock, 'list_interviews', { query: '', category: '' })
const lib = JSON.parse(li.content)
ok('M1 清單不含撤回的訪談、附 interview cite', lib.total === 2 && lib.interviews.every((x: { cite: string }) => /^interview:\d+$/.test(x.cite)) && !li.content.includes('9003'))
ok('M2 步驟列標明是示範資料', li.step.label.includes('示範'))
const gi = await run(mock, 'get_interview', { cite: 'interview:9001' })
ok('M3 要求刪除的段落不出現、摘要的引用也拿掉', !gi.content.includes('要求刪除') && !gi.refs.some((r) => r.cite === 'interview:9001#m5'))
ok('M4 原話 cite 進允許集合（只收受訪者的話）', gi.refs.some((r) => r.cite === 'interview:9001#m2') && !gi.refs.some((r) => r.cite === 'interview:9001#m1'))
ok('M5 撤回的訪談讀不到', (await run(mock, 'get_interview', { cite: 'interview:9003' })).isError)
ok('M6 cite 格式不對被擋', (await run(mock, 'get_interview', { cite: 'project:PRJ-01' })).isError && (await run(mock, 'get_interview', { cite: 'interview:abc' })).isError)
const ai = await run(mock, 'ask_interviews', { question: '共同痛點是什麼', interviews: ['interview:9002'], category: '' })
ok('M7 跨訪談問答只看指定的場次、來源附原話 cite', !ai.isError && ai.refs.length > 0 && ai.refs.every((r) => r.cite.startsWith('interview:9002#m')))
ok('M9 研究類（Q2）不出現在清單、讀不到、問答也不會引用', !li.content.includes('9004') && (await run(mock, 'get_interview', { cite: 'interview:9004' })).isError && !(await run(mock, 'ask_interviews', { question: '大家說了什麼', interviews: [], category: '' })).content.includes('RESEARCH-ONLY'))
ok('M8 沒接上時工具回「還沒有接上」', (await run(undefined, 'list_interviews', { query: '', category: '' })).content.includes('還沒有接上'))

/* 正式 client：打本機假的 interview-ai */
const seen: Array<{ path: string; auth: string; body: string }> = []
let mode: 'ok' | '401' | '402' | 'bad' | 'noresearch' = 'ok'
const server = http.createServer((req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => {
    seen.push({ path: req.url ?? '', auth: String(req.headers.authorization ?? ''), body })
    if (mode === 'noresearch') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ interviews: [{ id: 5, title: '少了 research 欄位', category: null, interviewee: 'X', status: 'completed', date: '', one_liner: '', tags: [] }] })) }
    if (mode !== 'ok') { res.writeHead(mode === 'bad' ? 200 : Number(mode), { 'content-type': 'application/json' }); return res.end(mode === 'bad' ? '{"nope":1}' : '{}') }
    const send = (o: unknown) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)) }
    if (req.url?.startsWith('/api/m2m/interviews?')) return send({ interviews: [
      { id: 1, title: '需求訪談 A', category: '商務需求訪談', interviewee: 'A', status: 'completed', research: false, date: '2026-11-20', one_liner: 'x', tags: [], withdraw_code: 'WD-SECRET', transcript: 'SECRET-TRANSCRIPT' },
      { id: 2, title: '撤回的', category: '商務需求訪談', interviewee: '已撤回', status: 'withdrawn', research: false, date: '', one_liner: '', tags: [] },
      { id: 3, title: 'SECRET-RESEARCH', category: '研究', interviewee: '受試者', status: 'completed', research: true, date: '', one_liner: '', tags: [] },
    ] })
    if (req.url === '/api/m2m/interviews/1') return send({
      id: 1, title: '需求訪談 A', category: '商務需求訪談', interviewee: 'A', status: 'completed', research: false, date: '2026-11-20', one_liner: 'x', tags: [],
      engine: { notes: { people: ['SECRET-ENGINE'] } }, transcript: 'SECRET-TRANSCRIPT',
      summary: { points: [{ text: '重點', cites: [2, 3] }], quotes: [{ text: '原話', msg_id: 3 }] },
      messages: [{ id: 2, speaker: 'interviewee', content: '可以說的話', delete_requested: false }, { id: 3, speaker: 'interviewee', content: 'SECRET-DELETED', delete_requested: true }],
    })
    if (req.url === '/api/m2m/interviews/3') return send({ id: 3, title: 'SECRET-RESEARCH', category: '研究', interviewee: '受試者', status: 'completed', research: true, summary: { points: [], quotes: [] }, messages: [{ id: 1, speaker: 'interviewee', content: 'SECRET-RESEARCH-TALK' }] })
    if (req.url === '/api/m2m/ask') return send({ answer: '整理', sources: [{ interview_id: 1, msg_id: 2, interviewee: 'A', text: '可以說的話' }] })
    res.writeHead(404); res.end('{}')
  })
})
await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/`
const live = httpInterviewClient(base, 'test-key-123')
const hl = await run(live, 'list_interviews', { query: '需求', category: '' })
ok('H1 帶 Bearer 金鑰、只要已完成的', seen[0]?.auth === 'Bearer test-key-123' && seen[0].path.includes('status=completed') && seen[0].path.includes('q=%E9%9C%80%E6%B1%82'))
ok('H2 合約外的欄位（撤回碼、逐字稿純文字）不會進給模型的內容', !hl.content.includes('WD-SECRET') && !hl.content.includes('SECRET-TRANSCRIPT'))
ok('H3 對方漏給撤回的、研究類的訪談，這一端再擋一次', JSON.parse(hl.content).total === 1 && !hl.content.includes('SECRET-RESEARCH'))
ok('H3b 研究類就算直接讀也讀不到', (await run(live, 'get_interview', { cite: 'interview:3' })).isError)
const hg = await run(live, 'get_interview', { cite: 'interview:1' })
ok('H4 引擎筆記、逐字稿純文字、要求刪除的段落都不出現', !hg.isError && !hg.content.includes('SECRET'), hg.content)
ok('H5 摘要裡指向被刪段落的引用也拿掉', !JSON.parse(hg.content).points[0].cites.includes('interview:1#m3') && JSON.parse(hg.content).quotes.length === 0)
ok('H6 找不到（404）回錯誤', (await run(live, 'get_interview', { cite: 'interview:77' })).isError)
const ha = await run(live, 'ask_interviews', { question: '共同痛點', interviews: [], category: '商務需求訪談' })
ok('H7 問答走 POST、帶問題與類型', !ha.isError && JSON.parse(seen.at(-1)!.body).category === '商務需求訪談' && ha.refs[0]?.cite === 'interview:1#m2')
mode = '401'
ok('H8 401 說金鑰或權限有問題', (await run(live, 'list_interviews', { query: '', category: '' })).content.includes('拒絕存取'))
mode = '402'
ok('H9 402 說預算用完', (await run(live, 'ask_interviews', { question: '問題', interviews: [], category: '' })).content.includes('預算用完'))
mode = 'noresearch'
ok('H12 合約少了 research 欄位就當格式不對（寧可不給）', (await run(live, 'list_interviews', { query: '', category: '' })).content.includes('格式不對'))
mode = 'bad'
ok('H10 格式不對不硬吃', (await run(live, 'list_interviews', { query: '', category: '' })).content.includes('格式不對'))
server.close()
const down = httpInterviewClient('http://127.0.0.1:1/', 'k')
ok('H11 連不上時說連不上', (await run(down, 'list_interviews', { query: '', category: '' })).content.includes('連不上'))

/* 用量：只記次數（RES-042 Q6／TL-8） */
const budgetOut = await run(live, 'ask_interviews', { question: '問題', interviews: [], category: '' }) // 伺服器已關：連不上
const steps = [
  (await run(mockInterviewClient(), 'ask_interviews', { question: '共同痛點', interviews: [], category: '' })).step,
  (await run(mockInterviewClient(), 'list_interviews', { query: '', category: '' })).step,
  (await run(mockInterviewClient(), 'get_interview', { cite: 'interview:9001' })).step,
  (await run(mockInterviewClient(), 'get_interview', { cite: 'interview:424242' })).step, // 找不到：失敗
  budgetOut.step, // 失敗的問答
  { tool: 'search_journal', label: '搜尋日誌', hits: 3 },
]
ok('B1 工具錯誤的步驟標成 failed', budgetOut.isError && budgetOut.step.failed === true && steps[3].failed === true)
ok('B2 成功的步驟沒有 failed 欄位（舊資料與畫面不受影響）', !('failed' in steps[0]) && !('failed' in steps[1]))
ok('B3 只算成功的：問答 1、讀取 2；其他工具不算', JSON.stringify(interviewCallsOf(steps)) === JSON.stringify({ asks: 1, reads: 2 }), JSON.stringify(interviewCallsOf(steps)))
ok('B4 不是陣列、舊列、亂資料都當 0', JSON.stringify(interviewCallsOf(null)) === JSON.stringify({ asks: 0, reads: 0 }) && JSON.stringify(interviewCallsOf([null, 3, { tool: 1 }])) === JSON.stringify({ asks: 0, reads: 0 }))

const failed = results.filter((r) => r[0] === 'FAIL')
for (const [s, n, e] of results) console.log(`${s}  ${n}${e ? '  → ' + e.slice(0, 300) : ''}`)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
if (failed.length) process.exit(1)
