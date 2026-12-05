/**
 * 訪談撤回同步（RES-042 TL-7）驗收：存下來的公司 AI 對話裡，已撤回或要求刪除的訪談內容要被換掉，
 * 其他內容不動；受影響的對話拿掉推理區塊後，仍然轉得成送給模型的歷史。
 *
 *   pnpm ops:interview-redact:check
 *
 * 工具結果用真的訪談工具（示範 client）跑出來，形狀跟正式站存的一樣。
 */
import http from 'node:http'

import { toAnthropicMessages, type StoredMessage } from '../src/lib/ai/journal-ai/convert'
import type { JournalCorpus } from '../src/lib/ai/journal-ai/corpus'
import {
  citeGone,
  goneFrom,
  interviewRefsIn,
  redactInterviewResult,
  redactRow,
  redactText,
  stripReasoning,
  REDACTED_LABEL,
  REDACTED_RESULT,
  REDACTED_SENTENCE,
} from '../src/lib/ai/tool-library/interview-redact'
import { presetRuntime } from '../src/lib/ai/tool-library/registry'
import { httpInterviewClient, mockInterviewClient } from '../src/lib/ai/tool-library/toolsets/interview'
import { runToolFrom } from '../src/lib/ai/tool-library/types'

const results: [string, string, string][] = []
const ok = (name: string, cond: boolean, extra?: string) => results.push([cond ? 'PASS' : 'FAIL', name, cond ? '' : extra ?? ''])

const corpus: JournalCorpus = { viewer: 'yz', seats: ['yz'], lines: [], dayTitles: {}, objects: [], activity: [], today: '2026-12-05' }
const mock = mockInterviewClient()
const run = (name: string, input: unknown) => runToolFrom(presetRuntime('project', { interview: true }).tools, { corpus, interview: mock }, name, input)

const list = await run('list_interviews', { query: '', category: '' })
const get1 = await run('get_interview', { cite: 'interview:9001' })
const get2 = await run('get_interview', { cite: 'interview:9002' })
const ask = await run('ask_interviews', { question: '共同痛點', interviews: [], category: '' })
ok('準備：示範工具都跑得出結果', [list, get1, get2, ask].every((r) => !r.isError), [list, get1, get2, ask].map((r) => r.content.slice(0, 80)).join(' | '))

/* 9001 的第 4 段被要求刪除；9002 整場撤回 */
const gone = goneFrom([
  { id: 9001, share: 'full', gone_msg_ids: [4] },
  { id: 9002, share: 'none', gone_msg_ids: [1, 2] },
  { id: 9003, share: 'full', gone_msg_ids: [] },
  { id: 9004, share: 'metadata', gone_msg_ids: [] },
])
ok('G1 只留要處理的場次（full 且沒有刪除段落的不算）', [...gone.keys()].sort().join() === '9001,9002,9004')
ok('G2 原話：段落刪除、整場撤回、只剩清單都算不能給', citeGone('interview:9001#m4', gone) && citeGone('interview:9002#m1', gone) && citeGone('interview:9004#m1', gone))
ok('G3 原話：沒被刪的段落還在', !citeGone('interview:9001#m2', gone) && !citeGone('interview:9003#m1', gone))
ok('G4 整場引用：只有整場撤回（none）才算；只剩清單的清單資訊還給得出來', citeGone('interview:9002', gone) && !citeGone('interview:9001', gone) && !citeGone('interview:9004', gone))
ok('G5 從對話裡收集引用（含原話段落）', (() => {
  const m = interviewRefsIn(['⟦interview:12#m3⟧ 與 interview:12', { cite: 'interview:40#m1' }])
  return [...m.keys()].sort().join() === '12,40' && m.get(12)!.has(3) && m.get(40)!.has(1)
})())

/* 回答文字 */
const answer = 'A 所長說對帳要三天⟦interview:9001#m2⟧。客戶單據都丟 LINE⟦interview:9001#m4⟧！B 地政士說電話很多⟦interview:9002#m2⟧。\n整體來看要先整理單據⟦interview:9001⟧。'
const ra = redactText(answer, gone)
ok('T1 引用已撤回內容的句子換成說明，其他句子留著', ra.includes('對帳要三天⟦interview:9001#m2⟧。') && ra.includes('整體來看要先整理單據') && !ra.includes('LINE') && !ra.includes('電話很多'), ra)
ok('T2 連續兩句被換掉只留一句說明', ra.split(REDACTED_SENTENCE).length === 2, ra)
ok('T3 沒有引用到的文字原樣回傳（同一個字串）', redactText('沒有訪談', gone) === '沒有訪談')
ok('T4 換行保留', ra.includes('\n整體來看'), JSON.stringify(ra))

/* 工具結果 */
const rl = redactInterviewResult('list_interviews', list.content, gone)
const rlj = JSON.parse(rl ?? '{}')
ok('L1 清單：撤回的那場拿掉，total 跟著改', rl != null && rlj.total === 1 && !rl.includes('interview:9002') && rl.includes('interview:9001'), rl ?? 'null')
const rg = redactInterviewResult('get_interview', get1.content, gone)
ok('D1 單場：要求刪除的段落與引用它的引述拿掉，其他段落留著', rg != null && !rg.includes('interview:9001#m4') && rg.includes('interview:9001#m2') && !rg.includes('大多丟 LINE'), rg ?? 'null')
ok('D2 單場：只從刪除段落整理出來的重點也拿掉', (() => {
  const before = JSON.parse(get1.content).points as Array<{ cites: string[] }>
  const after = JSON.parse(rg ?? '{}').points as Array<{ cites: string[] }>
  const onlyGone = before.filter((p) => p.cites.length && p.cites.every((c) => c === 'interview:9001#m4')).length
  return after.length === before.length - onlyGone && after.every((p) => !p.cites.includes('interview:9001#m4'))
})(), rg ?? '')
ok('D3 單場：整場撤回 → 整段換成說明', redactInterviewResult('get_interview', get2.content, gone) === REDACTED_RESULT)
const rk = redactInterviewResult('ask_interviews', ask.content, gone)
ok('Q1 問答：有來源撤回 → 答案換掉、只留還能給的來源', rk != null && JSON.parse(rk).answer === REDACTED_RESULT && !rk.includes('interview:9002') && !rk.includes('interview:9001#m4'), rk ?? 'null')
ok('Q2 結果被截斷（不是合法 JSON）→ 整段換掉', redactInterviewResult('get_interview', get1.content.slice(0, 120) + '\n…（結果太長已截斷）', gone) === REDACTED_RESULT)
ok('Q3 沒碰到要處理的場次 → 不改', redactInterviewResult('get_interview', get1.content, goneFrom([{ id: 9003, share: 'none', gone_msg_ids: [] }])) === null)

/* 一則存下來的 assistant 訊息（一輪工具迴圈） */
const turns = [
  { role: 'assistant', content: [{ type: 'thinking', thinking: '', signature: 'sig-1' }, { type: 'text', text: '我先查訪談。' }, { type: 'tool_use', id: 'tu_1', name: 'get_interview', input: { cite: 'interview:9001' } }, { type: 'tool_use', id: 'tu_2', name: 'get_interview', input: { cite: 'interview:9002' } }, { type: 'tool_use', id: 'tu_3', name: 'search_journal', input: { query: 'interview:9002' } }] },
  { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu_1', content: get1.content }, { type: 'tool_result', tool_use_id: 'tu_2', content: get2.content }, { type: 'tool_result', tool_use_id: 'tu_3', content: '日誌裡寫了 interview:9002 的待辦' }] },
  { role: 'assistant', content: [{ type: 'thinking', thinking: '', signature: 'sig-2' }, { type: 'openai_item', item: { type: 'reasoning' } }, { type: 'text', text: answer, _oa: { type: 'message', content: [{ text: answer }] } }] },
]
const row = {
  role: 'assistant',
  content: turns,
  text: answer,
  citations: [{ kind: 'object', cite: 'interview:9001#m4', label: '訪談 · A 所長 · 大多丟 LINE。每個月底大家都在翻' }, { kind: 'object', cite: 'interview:9001#m2', label: '訪談 · A 所長 · 對帳' }],
  sentRefs: [...get1.refs, ...get2.refs],
  proposals: [{ id: 'p1', kind: 'task', title: '整理單據流程', detail: '客戶說單據都丟 LINE', sources: ['interview:9001#m4'] }, { id: 'p2', kind: 'task', title: '別的事', detail: '跟訪談無關', sources: ['line:2026-12-01:yz:b1'] }],
}
const red = redactRow(row, gone)
const all = JSON.stringify([red.content, red.text, red.citations, red.sentRefs, red.proposals])
ok('M1 整列：刪除段落與撤回場次的原文都不在了', red.changed && !all.includes('大多丟 LINE') && !all.includes('（示範）B 地政士') && !all.includes('一天接十幾通'), all.slice(0, 400))
ok('M2 整列：沒被刪的原文還在', all.includes('對帳。銀行明細跟客戶給的單據'))
ok('M3 非訪談工具的結果不動（就算裡面寫了 interview:）', JSON.stringify(red.content).includes('日誌裡寫了 interview:9002 的待辦'))
ok('M4 引用與送出紀錄：標籤換成已撤回，cite 留著', (red.citations as Array<{ cite: string; label: string }>)[0].label === REDACTED_LABEL && (red.citations as Array<{ cite: string; label: string }>)[1].label === '訪談 · A 所長 · 對帳' && (red.sentRefs as Array<{ cite: string; label: string }>).filter((r) => r.label === REDACTED_LABEL).length > 0)
ok('M5 草稿：來源被撤回的說明換掉，其他草稿不動', (red.proposals as Array<{ detail: string }>)[0].detail === REDACTED_SENTENCE && (red.proposals as Array<{ detail: string }>)[1].detail === '跟訪談無關')
ok('M6 再跑一次不會再改（冪等）', !redactRow({ ...row, ...red }, gone).changed)
ok('M7 使用者訊息列不動 content', !redactRow({ role: 'user', content: [{ type: 'text', text: '問 interview:9002' }], text: '問', citations: [], sentRefs: [], proposals: [] }, gone).changed)

/* 拿掉推理之後還送得出去 */
const stripped = stripReasoning(red.content as typeof turns)
const flat = JSON.stringify(stripped.turns)
ok('S1 推理區塊（thinking、OpenAI 推理項目、_oa 原始輸出）都拿掉', stripped.changed && !flat.includes('"thinking"') && !flat.includes('openai_item') && !flat.includes('"_oa"'))
ok('S2 工具呼叫與結果一一對上（送得出去）', (() => {
  const uses = stripped.turns.flatMap((t) => (Array.isArray(t.content) ? t.content : [])).filter((b) => b.type === 'tool_use').map((b) => b.id)
  const res = stripped.turns.flatMap((t) => (Array.isArray(t.content) ? t.content : [])).filter((b) => b.type === 'tool_result').map((b) => b.tool_use_id)
  return JSON.stringify(uses) === JSON.stringify(res)
})())
const sendable = toAnthropicMessages([{ role: 'user', content: [{ type: 'text', text: '訪談說了什麼' }] }, ...(stripped.turns as StoredMessage[])])
ok('S3 轉成送給 Claude 的歷史：沒有推理、沒有已撤回的原文', !JSON.stringify(sendable).includes('thinking') && !JSON.stringify(sendable).includes('大多丟 LINE') && sendable.length === 4)
ok('S4 只有推理的 assistant 訊息整則拿掉（空的 content 送不出去）', stripReasoning([{ role: 'assistant', content: [{ type: 'thinking', thinking: '', signature: 's' }] }]).turns.length === 0)
ok('S5 沒有推理的訊息不算有改', !stripReasoning([{ role: 'assistant', content: [{ type: 'text', text: 'hi' }] }]).changed)

/* client：示範與正式 */
const ms = await mock.status([{ id: 9001, msg_ids: [2, 5, 77] }, { id: 424242, msg_ids: [1] }])
ok('C1 示範 client：要求刪除與不存在的段落算不能給；不存在的場次 none', JSON.stringify(ms) === JSON.stringify([{ id: 9001, share: 'full', gone_msg_ids: [5, 77] }, { id: 424242, share: 'none', gone_msg_ids: [1] }]), JSON.stringify(ms))

let seen: { path?: string; auth?: string; body?: string } = {}
let reply: { status: number; body: unknown } = { status: 200, body: { items: [{ id: 1, share: 'none', gone_msg_ids: [3] }] } }
const server = http.createServer((req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => {
    seen = { path: req.url, auth: req.headers.authorization, body }
    res.writeHead(reply.status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(reply.body))
  })
})
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
const port = (server.address() as { port: number }).port
const live = httpInterviewClient(`http://127.0.0.1:${port}`, 'iak_test')
const ls = await live.status([{ id: 1, msg_ids: [3] }])
ok('C2 正式 client：POST 到 /api/m2m/interviews/status、帶金鑰、只送 id', seen.path === '/api/m2m/interviews/status' && seen.auth === 'Bearer iak_test' && seen.body === JSON.stringify({ items: [{ id: 1, msg_ids: [3] }] }) && ls[0].share === 'none', JSON.stringify(seen))
reply = { status: 404, body: { detail: 'Not Found' } }
ok('C3 對方沒有這個端點（404）→ 丟錯，不能當成「都還在」', await live.status([{ id: 1, msg_ids: [] }]).then(() => false, () => true))
reply = { status: 200, body: { items: [{ id: 1, share: 'gone?' }] } }
ok('C4 格式不對 → 丟錯', await live.status([{ id: 1, msg_ids: [] }]).then(() => false, () => true))
server.close()

for (const [s, n, e] of results) console.log(`${s}  ${n}${e ? '  → ' + e.slice(0, 300) : ''}`)
const failed = results.filter((r) => r[0] === 'FAIL').length
console.log(`\n${results.length - failed}/${results.length} passed`)
process.exit(failed ? 1 : 0)
