/**
 * 公司 AI 工具庫（RES-042 TL-1）接到 runner 的驗收：用一個假的 Claude（Messages API 串流，本機 HTTP），
 * 不需要金鑰、不花錢。第一輪模型要求兩支工具（一支在預設裡、一支不在），第二輪回答。
 *
 *   pnpm ops:tool-library:check
 *
 * 驗：送出的工具定義與原本逐字相同、工具經工具庫執行、結果依呼叫順序回傳、預設以外的工具一律當不存在。
 */
import http from 'node:http'

const W = new URL('../src/lib', import.meta.url).pathname
const requests: any[] = []
const sse = (events: any[]) => events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('')
const start = { type: 'message_start', message: { id: 'msg_x', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } } }
const toolBlock = (i: number, id: string, name: string, input: unknown) => [
  { type: 'content_block_start', index: i, content_block: { type: 'tool_use', id, name, input: {} } },
  { type: 'content_block_delta', index: i, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } },
  { type: 'content_block_stop', index: i },
]
const server = http.createServer((req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => {
    requests.push(JSON.parse(body))
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    if (requests.length === 1) {
      res.end(sse([start, ...toolBlock(0, 'toolu_1', 'search_journal', { query: '報價', from: null, to: null, author: null }), ...toolBlock(1, 'toolu_2', 'delete_everything', {}),
        { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 5 } }, { type: 'message_stop' }]))
    } else {
      res.end(sse([start, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '報價改成兩期 ⟦line:2026-10-20:yz:b1⟧' } }, { type: 'content_block_stop', index: 0 },
        { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 7 } }, { type: 'message_stop' }]))
    }
  })
})
await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(server.address() as any).port}`
process.env.ANTHROPIC_API_KEY = 'test-key'

const { runJournalAiTurn } = await import(`${W}/ai/journal-ai/runner`)
const { JOURNAL_AI_TOOLS } = await import(`${W}/ai/journal-ai/tools`)
const { toolsForPreset } = await import(`${W}/ai/tool-library/registry`)

const corpus = {
  viewer: 'yz', seats: ['yz', 'lily'],
  lines: [{ day: '2026-10-20', author: 'yz', blockId: 'b1', line: 1, text: '跟柏翰開會，報價改成兩期付款', refs: [] }],
  dayTitles: {}, objects: [], activity: [],
}
const steps: string[] = []
const result = await runJournalAiTurn({
  provider: 'anthropic', corpus, tools: toolsForPreset('journal'), history: [], user: { role: 'user', content: '報價怎麼付？' }, model: 'claude-sonnet-5-5',
  signal: new AbortController().signal, shouldStop: async () => false, onEvent: (e: any) => e.type === 'step' && steps.push(e.step.label), hydrate: async (m: any) => m,
})
server.close()

const results = requests[1]?.messages?.at(-1)?.content ?? []
const checks: [string, boolean][] = [
  ['兩輪請求', requests.length === 2],
  ['送出的工具定義與原本逐字相同', JSON.stringify(requests[0].tools) === JSON.stringify(JOURNAL_AI_TOOLS)],
  ['回傳兩個 tool_result，順序對', results.length === 2 && results[0].tool_use_id === 'toolu_1' && results[1].tool_use_id === 'toolu_2'],
  ['search_journal 經工具庫跑出結果', !results[0].is_error && JSON.parse(results[0].content).total === 1],
  ['不在預設裡的工具回錯誤', results[1].is_error === true && /沒有這個工具/.test(results[1].content)],
  ['步驟列與 sentRefs', steps.length === 2 && result.sentRefs.some((r: any) => r.cite === 'line:2026-10-20:yz:b1')],
  ['最後狀態 done、文字對', result.status === 'done' && result.text.includes('兩期')],
]
for (const [n, c] of checks) console.log(`${c ? 'PASS' : 'FAIL'}  ${n}`)
console.log(JSON.stringify({ status: result.status, error: result.error, steps }))
process.exit(checks.every(([, c]) => c) ? 0 : 1)
