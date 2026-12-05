/**
 * 個人 AI（AIINPUT-LEGACY-1）端到端實測：本機拋棄式 Postgres ＋ 本機假的 Claude 服務。
 *
 * 不打任何外部 API：ANTHROPIC_BASE_URL 指向這支腳本自己起的 HTTP 服務，它照 Messages API 的
 * 串流格式回一段固定的答案與 token 數，並記下收到的請求，用來檢查送出去的東西。
 *
 *   DATABASE_URL=postgresql://postgres@127.0.0.1:5547/pdo_proof \
 *   NODE_OPTIONS='--conditions react-server' pnpm exec tsx scripts/verify-personal-ai.mts
 */
import http from "node:http"
import type { AddressInfo } from "node:net"

const url = process.env.DATABASE_URL ?? ""
const host = (() => {
  try {
    return new URL(url).hostname
  } catch {
    return ""
  }
})()
if (host !== "127.0.0.1" && host !== "localhost") {
  console.error("拒絕執行：DATABASE_URL 必須指向本機拋棄式資料庫（目前是 " + (host || "未設定") + "）。")
  process.exit(2)
}

type Captured = { path: string; body: Record<string, unknown> }
const requests: Captured[] = []
let failNext = false
const REPLY = "好的，我們先把這週最重要的三件事列出來。"

const server = http.createServer((req, res) => {
  let raw = ""
  req.on("data", (chunk) => (raw += chunk))
  req.on("end", () => {
    const body = JSON.parse(raw || "{}") as Record<string, unknown>
    requests.push({ path: req.url ?? "", body })
    const last = ((body.messages as Array<{ role: string; content: unknown }>) ?? []).slice(-1)[0]
    const toolResult = Array.isArray(last?.content) ? (last.content as Array<{ type: string; content?: unknown }>).find((b) => b.type === "tool_result") : undefined
    if ("tools" in body && !toolResult) {
      // 有工具、還沒查過：先叫模型查日誌
      res.writeHead(200, { "content-type": "text/event-stream" })
      const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
      send("message_start", { type: "message_start", message: { id: "msg_t", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 500, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } })
      send("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "toolu_1", name: "search_journal", input: {} } })
      send("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify({ query: "換工作", from: null, to: null, author: null }) } })
      send("content_block_stop", { type: "content_block_stop", index: 0 })
      send("message_delta", { type: "message_delta", delta: { stop_reason: "tool_use", stop_sequence: null }, usage: { output_tokens: 30 } })
      send("message_stop", { type: "message_stop" })
      res.end()
      return
    }
    if (toolResult) {
      // 查過了：引用工具結果裡第一個 cite，再亂寫一個沒查過的 cite（伺服器要把它拿掉）
      const raw = JSON.stringify(toolResult.content)
      const cite = (raw.match(/line:\d{4}-\d{2}-\d{2}:[a-z]+:[A-Za-z0-9_-]+/) ?? [""])[0]
      const text = `你在考慮換工作⟦${cite}⟧。另外⟦line:2026-01-01:yz:fake⟧`
      res.writeHead(200, { "content-type": "text/event-stream" })
      const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
      send("message_start", { type: "message_start", message: { id: "msg_a", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 900, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } })
      send("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } })
      send("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } })
      send("content_block_stop", { type: "content_block_stop", index: 0 })
      send("message_delta", { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 50 } })
      send("message_stop", { type: "message_stop" })
      res.end()
      return
    }
    if (failNext) {
      failNext = false
      res.writeHead(400, { "content-type": "application/json" })
      res.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "bad" } }))
      return
    }
    res.writeHead(200, { "content-type": "text/event-stream" })
    const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    send("message_start", {
      type: "message_start",
      message: { id: "msg_fake", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
    })
    send("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } })
    send("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: REPLY } })
    send("content_block_stop", { type: "content_block_stop", index: 0 })
    send("message_delta", { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 200 } })
    send("message_stop", { type: "message_stop" })
    res.end()
  })
})
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
const port = (server.address() as AddressInfo).port

process.env.ANTHROPIC_API_KEY = "fake-key-for-local-proof"
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${port}`
process.env.ANTHROPIC_MAX_RETRIES = "0"
delete process.env.OPENAI_API_KEY
delete process.env.JOURNAL_AI_PROVIDER
process.env.PERSONAL_AI_MODEL = "claude-sonnet-5-5"
process.env.PERSONAL_OS_DEMO_LOGIN_EMAIL = "demo.proof@example.test"
process.env.PERSONAL_OS_DEMO_LOGIN_CODE = "123456"
process.env.YUANZHAN_SEATS = "owner.pai@example.test:yz,lily.pai@example.test:lily"

const { db } = await import("../src/lib/db")
const { askPersonalAi, personalAiConfig } = await import("../src/lib/services/personal-ai.service")
const { taipeiMonthStart } = await import("../src/lib/ai/journal-ai/budget")
const { loadPersonalCorpus } = await import("../src/lib/ai/personal-ai/corpus")

let checks = 0
let failed = 0
function check(name: string, condition: boolean, detail = "") {
  checks += 1
  if (condition) return console.log(`PASS  ${name}`)
  failed += 1
  console.error(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`)
}

const me = await db.profile.upsert({ where: { email: "personal.proof@example.test" }, create: { email: "personal.proof@example.test" }, update: {} })
const demo = await db.profile.upsert({ where: { email: "demo.proof@example.test" }, create: { email: "demo.proof@example.test" }, update: {} })
await db.personalAiRun.deleteMany({ where: { profileId: { in: [me.id, demo.id] } } })
const caller = { profileId: me.id, email: me.email }
const SECRET = "我的私人心事：下個月想換工作"
const history = [
  { sender: "ai", type: "text", content: "歡迎回來，今天想整理什麼？" },
  { sender: "user", type: "text", content: SECRET },
  { sender: "ai", type: "text", content: "了解。" },
  { sender: "user", type: "text", content: "幫我排這週" },
]

// ---- 成功的一輪 ----
const ok = await askPersonalAi(caller, { text: "幫我排這週", mode: "reflection", history, locale: "zh-TW" })
check("回答是模型的文字", ok.ok && ok.text === REPLY, JSON.stringify(ok))
const sent = requests[requests.length - 1]?.body ?? {}
check("送出去的請求沒有工具", !("tools" in sent), Object.keys(sent).join(","))
check("系統提示是個人 AI 的（不代表公司）", JSON.stringify(sent.system).includes("不代表公司"))
check("輸出上限壓在個人 AI 的上限", sent.max_tokens === 4000)
const msgs = (sent.messages ?? []) as Array<{ role: string }>
check("訊息第一則是使用者、角色交錯", msgs[0]?.role === "user" && msgs.every((m, i) => i === 0 || m.role !== msgs[i - 1].role), JSON.stringify(msgs.map((m) => m.role)))
const row = await db.personalAiRun.findFirst({ where: { profileId: me.id }, orderBy: { createdAt: "desc" } })
check("用量帳記下 token 與費用（Sonnet 5.5：1000 入 × $2＋200 出 × $10）", row?.status === "done" && row.inputTokens === 1000 && row.outputTokens === 200 && row.costMicroUsd === 4000, JSON.stringify(row))
check("用量帳只記字數，不存對話內容", !!row && !JSON.stringify(row).includes(SECRET) && !JSON.stringify(row).includes("幫我排這週") && row.promptChars > 0 && row.replyChars === REPLY.length)

// ---- 模型錯誤 ----
failNext = true
const bad = await askPersonalAi(caller, { text: "再一次", mode: "general", history: [], locale: "zh-TW" })
const badRow = await db.personalAiRun.findFirst({ where: { profileId: me.id }, orderBy: { createdAt: "desc" } })
check("模型回錯時照實說，不用假的罐頭回覆", !bad.ok && bad.reason === "model_error" && bad.message.length > 0, JSON.stringify(bad))
check("錯誤也記一列（error、費用 0）", badRow?.status === "error" && badRow.costMicroUsd === 0)

// ---- 每分鐘上限 ----
await db.personalAiRun.deleteMany({ where: { profileId: me.id } })
const cfg = personalAiConfig()
await db.personalAiRun.createMany({ data: Array.from({ length: cfg.perMinute }, () => ({ profileId: me.id, mode: "general", model: "m", provider: "anthropic", status: "done" })) })
const before = requests.length
const fast = await askPersonalAi(caller, { text: "快", mode: "general", history: [], locale: "zh-TW" })
check("一分鐘內問太多次就擋，不呼叫模型", !fast.ok && fast.reason === "rate_limit" && requests.length === before, JSON.stringify(fast))
check("被擋下的也記一列 blocked", (await db.personalAiRun.count({ where: { profileId: me.id, status: "blocked", blockReason: "rate_limit" } })) === 1)

// ---- 月上限 ----
await db.personalAiRun.deleteMany({ where: { profileId: me.id } })
await db.personalAiRun.create({ data: { profileId: me.id, mode: "general", model: "m", provider: "anthropic", status: "done", costMicroUsd: cfg.capMicro - 400_000, createdAt: new Date(Date.now() - 3600_000 * 2) } })
const capped = await askPersonalAi(caller, { text: "還能問嗎", mode: "general", history: [], locale: "zh-TW" })
check("這個月快用完就擋（預留不夠），不呼叫模型", !capped.ok && capped.reason === "month_cap" && requests.length === before, JSON.stringify(capped))
await db.personalAiRun.deleteMany({ where: { profileId: me.id } })
await db.personalAiRun.create({ data: { profileId: me.id, mode: "general", model: "m", provider: "anthropic", status: "done", costMicroUsd: cfg.capMicro * 3, createdAt: new Date(taipeiMonthStart().getTime() - 3600_000) } })
const nextMonth = await askPersonalAi(caller, { text: "新的月份", mode: "general", history: [], locale: "zh-TW" })
check("上個月用的不算這個月", nextMonth.ok, JSON.stringify(nextMonth))

// ---- 別人的額度 ----
const other = await db.profile.upsert({ where: { email: "other.proof@example.test" }, create: { email: "other.proof@example.test" }, update: {} })
await db.personalAiRun.deleteMany({ where: { profileId: other.id } })
await db.personalAiRun.create({ data: { profileId: other.id, mode: "general", model: "m", provider: "anthropic", status: "done", costMicroUsd: cfg.capMicro * 2 } })
const mine = await askPersonalAi(caller, { text: "我的額度", mode: "general", history: [], locale: "zh-TW" })
check("別人用完自己的額度，不影響我", mine.ok, JSON.stringify(mine))

// ---- 示範帳號 ----
const beforeDemo = requests.length
const demoReply = await askPersonalAi({ profileId: demo.id, email: demo.email }, { text: "你好", mode: "general", history: [], locale: "zh-TW" })
const demoRow = await db.personalAiRun.findFirst({ where: { profileId: demo.id } })
check("示範帳號不呼叫模型、回示範說明", demoReply.ok && demoReply.demo && requests.length === beforeDemo && demoRow?.provider === "mock" && demoRow.costMicroUsd === 0)

// ---- 與公司 AI 分開 ----
check("個人 AI 的用量不在公司 AI 的訊息表", (await db.operatingAiMessage.count({ where: { authorId: { in: [me.id, demo.id] } } })) === 0)

// ---- 本人的私人資料（AIINPUT-LEGACY-3）：兩席位交叉 ----
const yz = await db.profile.upsert({ where: { email: "owner.pai@example.test" }, create: { email: "owner.pai@example.test" }, update: {} })
const lily = await db.profile.upsert({ where: { email: "lily.pai@example.test" }, create: { email: "lily.pai@example.test" }, update: {} })
const ws = await db.workspace.upsert({ where: { slug: "yzedtech" }, create: { slug: "yzedtech", name: "Proof", type: "TEAM", createdByProfileId: yz.id }, update: {} })
const workspaceId = ws.id
await db.operatingJournalEntry.deleteMany({ where: { workspaceId, authorId: { in: [yz.id, lily.id] } } })
await db.operatingDocObject.deleteMany({ where: { workspaceId, workbenchRef: { startsWith: "PAI-" } } })
await db.operatingTransaction.deleteMany({ where: { workspaceId, workbenchRef: "PAI-TXN" } })
const D = "2026-12-05"
const day = new Date(`${D}T00:00:00.000Z`)
const p = (id: string, text: string) => ({ id, t: "p", ind: 0, text })
const embed = (id: string, rid: string) => ({ id, t: "obj", ind: 0, obj: { ty: "doc_object", rid } })
await db.operatingJournalEntry.createMany({
  data: [
    { workspaceId, authorId: lily.id, onDate: day, visibility: "private", title: D, blocks: [p("lp1", "我在考慮換工作 LILY-PRIVATE-JOB"), embed("lp2", "PAI-MEET-LILY")] },
    { workspaceId, authorId: lily.id, onDate: day, visibility: "company", title: D, blocks: [p("lc1", "團隊日誌也提到換工作 LILY-TEAM-LINE"), embed("lc2", "PAI-MEET-CO")] },
    { workspaceId, authorId: yz.id, onDate: day, visibility: "private", title: D, blocks: [p("yp1", "宇星的私事 換工作 YZ-PRIVATE-LINE")] },
    { workspaceId, authorId: yz.id, onDate: day, visibility: "company", title: D, blocks: [p("yc1", "宇星的團隊日誌 換工作 YZ-TEAM-LINE")] },
  ],
})
const docRow = (ref: string, author: string, text: string, visibility: string | null) => ({
  workspaceId, workbenchRef: ref, kind: "meeting", subKind: "meeting", title: ref, onDate: day, authorKey: author, visibility,
  payload: JSON.parse(JSON.stringify({ collapsed: false, secs: [{ title: "內容", blocks: [p(ref + "-b", text)] }] })) as Record<string, string>,
})
await db.operatingDocObject.createMany({
  data: [docRow("PAI-MEET-LILY", "lily", "換工作的會議 LILY-PRIVATE-MEETING", "private"), docRow("PAI-MEET-CO", "lily", "換工作 COMPANY-MEETING", null)],
})
await db.operatingTransaction.create({ data: { workspaceId, workbenchRef: "PAI-TXN", onDate: day, title: "換工作 PAI-TXN-LEVEL", amount: -100 } })

const corpus = JSON.stringify(await loadPersonalCorpus({ workspaceId, profileId: lily.id, seatKey: "lily", today: D }))
const leaked = ["LILY-TEAM-LINE", "YZ-PRIVATE-LINE", "YZ-TEAM-LINE", "COMPANY-MEETING", "PAI-TXN-LEVEL"].filter((x) => corpus.includes(x))
check("lily 的個人語料有自己的私人日誌與私人會議紀錄", corpus.includes("LILY-PRIVATE-JOB") && corpus.includes("LILY-PRIVATE-MEETING"))
check("lily 的個人語料沒有團隊日誌（連自己的也沒有）、別人的私事、公司物件、交易", leaked.length === 0, leaked.join(","))
const yzCorpus = JSON.stringify(await loadPersonalCorpus({ workspaceId, profileId: yz.id, seatKey: "yz", today: D }))
check("yz（負責人）的個人語料沒有 lily 的私人資料", yzCorpus.includes("YZ-PRIVATE-LINE") && !yzCorpus.includes("LILY-PRIVATE") && !yzCorpus.includes("YZ-TEAM-LINE"))

await db.personalAiRun.deleteMany({ where: { profileId: lily.id } })
const beforeTool = requests.length
const withData = await askPersonalAi(
  { profileId: lily.id, email: lily.email, data: { workspaceId, seatKey: "lily" } },
  { text: "我之前記過換工作的事嗎", mode: "general", history: [], locale: "zh-TW" },
)
const toolReqs = requests.slice(beforeTool)
const first = toolReqs[0]?.body ?? {}
const toolNames = ((first.tools ?? []) as Array<{ name: string }>).map((t) => t.name).sort().join(",")
check("接上資料時送出的工具只有讀的五支", toolNames === "get_object,read_file,read_journal_day,search_journal,search_objects", toolNames)
check("最後一則問題前面帶上今天的日期", JSON.stringify(first.messages).includes(`（今天 `))
const toolResultSent = JSON.stringify(toolReqs[1]?.body.messages ?? [])
check("工具結果裡有 lily 的私人日誌行", toolResultSent.includes("LILY-PRIVATE-JOB"))
check("工具結果裡沒有團隊日誌與別人的私事", !["LILY-TEAM-LINE", "YZ-PRIVATE-LINE", "YZ-TEAM-LINE"].some((x) => toolResultSent.includes(x)))
check("答案的引用換成名稱、沒查過的引用被拿掉", withData.ok && withData.text.startsWith("你在考慮換工作［") && !withData.text.includes("⟦") && !withData.text.includes("fake"), JSON.stringify(withData))
const toolRun = await db.personalAiRun.findFirst({ where: { profileId: lily.id }, orderBy: { createdAt: "desc" } })
check("兩次模型呼叫的 token 加總記進同一列（500＋900 入、30＋50 出）", toolRun?.status === "done" && toolRun.inputTokens === 1400 && toolRun.outputTokens === 80, JSON.stringify(toolRun))

await db.personalAiRun.deleteMany({ where: { profileId: { in: [me.id, demo.id, other.id, lily.id] } } })
console.log(`\n${checks - failed}/${checks} 項通過`)
await db.$disconnect()
server.close()
if (failed) process.exit(1)
