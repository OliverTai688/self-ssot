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

const { db } = await import("../src/lib/db")
const { askPersonalAi, personalAiConfig } = await import("../src/lib/services/personal-ai.service")
const { taipeiMonthStart } = await import("../src/lib/ai/journal-ai/budget")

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

await db.personalAiRun.deleteMany({ where: { profileId: { in: [me.id, demo.id, other.id] } } })
console.log(`\n${checks - failed}/${checks} 項通過`)
await db.$disconnect()
server.close()
if (failed) process.exit(1)
