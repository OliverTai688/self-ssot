/**
 * 訪談 AI 工具組（RES-042 §4、TL-3）：公司 AI 的第一個外部服務工具。這一輪只有三支只讀工具。
 *
 *   list_interviews   看有哪些訪談（不含逐字稿）
 *   get_interview     讀一場的摘要、引述與逐字稿（已排除受訪者要求刪除的段落）
 *   ask_interviews    跨訪談問答（訪談 AI 自己回答，附原話來源；花的是訪談 AI 的預算）
 *
 * 草擬題綱、產生受訪者邀請連結要等 RES-042 Q3 決定，這一輪不做。
 *
 * 資料邊界（RES-042 §5）：哪些訪談類型給得出來由 interview-ai 的 ai_share 決定（IA-M2M-1）；
 * 這一端再擋一次：研究類（IRB，Q2 採納：一律不給）、撤回的訪談、要求刪除的段落一律不收，
 * 也不存任何副本 —— 結果只活在那一輪的 tool_result 裡。合約少了 research 欄位就整筆當格式不對（寧可不給）。
 *
 * 引用：訪談 interview:<id>、原話 interview:<id>#m<訊息 id>。
 *
 * 什麼時候開放（interviewAvailability）：
 *   INTERVIEW_AI_BASE_URL＋INTERVIEW_AI_API_KEY 都有 → live，打 interview-ai 的 /api/m2m/*
 *   INTERVIEW_AI_MODE=mock                          → mock，用示範資料（只給本機開發與驗收）
 *   都沒有                                          → unavailable：模型拿不到這三支工具
 */
import { z } from "zod"

import { toolError, type SentRef, type ToolContext, type ToolDef, type ToolOutcome } from "../types"

/* ---------- 合約（interview-ai 的 /api/m2m/* 要回這個形狀，IA-M2M-1） ---------- */

const MessageSchema = z.object({
  id: z.number().int(),
  speaker: z.string(),
  content: z.string(),
  kind: z.string().optional().default(""),
  topic: z.string().optional().default(""),
  delete_requested: z.boolean().optional().default(false),
})
const SummarySchema = z.object({
  id: z.number().int(),
  title: z.string().default(""),
  category: z.string().nullable().default(null),
  interviewee: z.string().default(""),
  status: z.string(),
  /** 研究類（LSI／IRB）。RES-042 Q2：一律不給公司 AI；對方漏給了這一端也丟掉。必填：少了就當格式不對。 */
  research: z.boolean(),
  date: z.string().default(""),
  one_liner: z.string().default(""),
  tags: z.array(z.string()).default([]),
})
const DetailSchema = SummarySchema.extend({
  summary: z.object({
    points: z.array(z.object({ text: z.string(), cites: z.array(z.number().int()).default([]) })).default([]),
    quotes: z.array(z.object({ text: z.string(), msg_id: z.number().int().nullable().default(null) })).default([]),
  }).default({ points: [], quotes: [] }),
  messages: z.array(MessageSchema).default([]),
})
const AskSchema = z.object({
  answer: z.string(),
  sources: z.array(z.object({ interview_id: z.number().int(), msg_id: z.number().int().nullable().default(null), interviewee: z.string().default(""), text: z.string() })).default([]),
})

const StatusSchema = z.object({
  items: z.array(z.object({ id: z.number().int(), share: z.enum(["none", "metadata", "full"]), gone_msg_ids: z.array(z.number().int()).default([]) })),
})

export type InterviewSummary = z.infer<typeof SummarySchema>
export type InterviewDetail = z.infer<typeof DetailSchema>
export type InterviewAnswer = z.infer<typeof AskSchema>
/** 撤回同步（RES-042 TL-7）：存下來的對話引用過的場次，現在還能給多少；gone_msg_ids 是送去的段落裡已不能給的。 */
export type InterviewShareStatus = z.infer<typeof StatusSchema>["items"][number]
/** interview-ai 一次最多收 100 場 */
export const STATUS_BATCH = 100

export interface InterviewClient {
  mode: "live" | "mock"
  list(params: { q: string | null; category: string | null }): Promise<InterviewSummary[]>
  get(id: number): Promise<InterviewDetail | null>
  ask(params: { question: string; ids: number[] | null; category: string | null }): Promise<InterviewAnswer>
  /** 最多 STATUS_BATCH 場。只回 id 與分享程度，不回內容。 */
  status(items: Array<{ id: number; msg_ids: number[] }>): Promise<InterviewShareStatus[]>
}

export class InterviewServiceError extends Error {}

/* ---------- 開放條件 ---------- */

export function interviewAvailability(env: Record<string, string | undefined> = process.env): "live" | "mock" | "unavailable" {
  if (env.INTERVIEW_AI_BASE_URL && env.INTERVIEW_AI_API_KEY) return "live"
  if (env.INTERVIEW_AI_MODE === "mock") return "mock"
  return "unavailable"
}

export function interviewClientFromEnv(env: Record<string, string | undefined> = process.env): InterviewClient | null {
  const mode = interviewAvailability(env)
  if (mode === "live") return httpInterviewClient(env.INTERVIEW_AI_BASE_URL as string, env.INTERVIEW_AI_API_KEY as string)
  if (mode === "mock") return mockInterviewClient()
  return null
}

/* ---------- 正式：打 interview-ai（只在伺服器上，金鑰不出伺服器） ---------- */

const TIMEOUT_MS = 15_000

/** 只留合約裡的欄位，並在這一端再擋一次撤回與刪除要求。 */
/** 公司 AI 看得到的：不是研究類、沒有撤回。 */
const shareable = (x: Pick<InterviewSummary, "status" | "research">) => x.status !== "withdrawn" && !x.research

function cleanDetail(d: InterviewDetail): InterviewDetail | null {
  if (!shareable(d)) return null
  const removed = new Set(d.messages.filter((m) => m.delete_requested).map((m) => m.id))
  return {
    ...d,
    messages: d.messages.filter((m) => !m.delete_requested),
    summary: {
      points: d.summary.points.map((p) => ({ ...p, cites: p.cites.filter((c) => !removed.has(c)) })),
      quotes: d.summary.quotes.filter((q) => q.msg_id == null || !removed.has(q.msg_id)),
    },
  }
}

export function httpInterviewClient(baseUrl: string, apiKey: string, fetchImpl: typeof fetch = fetch): InterviewClient {
  const base = baseUrl.replace(/\/+$/, "")
  async function call<T>(path: string, schema: z.ZodType<T>, init?: { method: string; body: unknown }): Promise<T | null> {
    let res: Response
    try {
      res = await fetchImpl(base + path, {
        method: init?.method ?? "GET",
        headers: { authorization: `Bearer ${apiKey}`, accept: "application/json", ...(init ? { "content-type": "application/json" } : {}) },
        body: init ? JSON.stringify(init.body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      })
    } catch {
      throw new InterviewServiceError("連不上訪談 AI。")
    }
    if (res.status === 404) return null
    if (res.status === 401 || res.status === 403) throw new InterviewServiceError("訪談 AI 拒絕存取（金鑰或權限設定有問題）。")
    if (res.status === 402) throw new InterviewServiceError("訪談 AI 這個月的預算用完了。")
    if (!res.ok) throw new InterviewServiceError("訪談 AI 暫時有問題，請稍後再試。")
    const parsed = schema.safeParse(await res.json().catch(() => null))
    if (!parsed.success) throw new InterviewServiceError("訪談 AI 回傳的資料格式不對。")
    return parsed.data
  }
  return {
    mode: "live",
    async list({ q, category }) {
      const qs = new URLSearchParams({ status: "completed", ...(q ? { q } : {}), ...(category ? { category } : {}) })
      const rows = (await call(`/api/m2m/interviews?${qs}`, z.object({ interviews: z.array(SummarySchema) }))) ?? { interviews: [] }
      return rows.interviews.filter(shareable)
    },
    async get(id) {
      const d = await call(`/api/m2m/interviews/${id}`, DetailSchema)
      return d ? cleanDetail(d) : null
    },
    async ask({ question, ids, category }) {
      return (await call("/api/m2m/ask", AskSchema, { method: "POST", body: { question, ids, category } })) ?? { answer: "", sources: [] }
    },
    async status(items) {
      const out = await call("/api/m2m/interviews/status", StatusSchema, { method: "POST", body: { items: items.slice(0, STATUS_BATCH) } })
      // 404＝對方還沒有這個端點：當成查不到，不能當成「都還在」——呼叫端看到少了就不動那幾場
      if (!out) throw new InterviewServiceError("訪談 AI 還不支援撤回同步。")
      return out.items
    },
  }
}

/* ---------- 示範：本機開發與驗收用，內容明講是示範 ---------- */

const MOCK: InterviewDetail[] = [
  {
    id: 9001, title: "（示範）客戶需求訪談：會計師事務所", category: "商務需求訪談", interviewee: "（示範）A 所長", status: "completed", research: false, date: "2026-11-20",
    one_liner: "月底對帳靠人工，最怕客戶資料散在 LINE", tags: ["對帳", "LINE"],
    summary: { points: [{ text: "月底對帳全靠人工比對，最花時間", cites: [2] }, { text: "客戶資料散在 LINE 群組，事後找不到", cites: [4] }], quotes: [{ text: "每個月底大家都在翻 LINE", msg_id: 4 }] },
    messages: [
      { id: 1, speaker: "interviewer", content: "目前月底結帳最花時間的是哪一段？", kind: "main", topic: "Q1", delete_requested: false },
      { id: 2, speaker: "interviewee", content: "對帳。銀行明細跟客戶給的單據要一筆一筆對，兩個人要做三天。", kind: "", topic: "Q1", delete_requested: false },
      { id: 3, speaker: "interviewer", content: "客戶的單據通常怎麼給你們？", kind: "probe", topic: "Q1", delete_requested: false },
      { id: 4, speaker: "interviewee", content: "大多丟 LINE。每個月底大家都在翻 LINE，找不到就再問一次。", kind: "", topic: "Q1", delete_requested: false },
      { id: 5, speaker: "interviewee", content: "（這一段受訪者要求刪除）", kind: "", topic: "Q2", delete_requested: true },
    ],
  },
  {
    id: 9002, title: "（示範）客戶需求訪談：地政士事務所", category: "商務需求訪談", interviewee: "（示範）B 地政士", status: "completed", research: false, date: "2026-11-27",
    one_liner: "案件進度要一直打電話問，想讓客戶自己看", tags: ["進度", "客戶溝通"],
    summary: { points: [{ text: "客戶常打電話問進度，打斷工作", cites: [2] }], quotes: [{ text: "一天接十幾通問進度的電話", msg_id: 2 }] },
    messages: [
      { id: 1, speaker: "interviewer", content: "工作上最常被打斷的是什麼？", kind: "main", topic: "Q1", delete_requested: false },
      { id: 2, speaker: "interviewee", content: "客戶問進度。一天接十幾通問進度的電話，其實資料都在系統裡。", kind: "", topic: "Q1", delete_requested: false },
    ],
  },
  { id: 9003, title: "（示範）已撤回的訪談", category: "商務需求訪談", interviewee: "已撤回", status: "withdrawn", research: false, date: "2026-11-28", one_liner: "", tags: [], summary: { points: [], quotes: [] }, messages: [] },
  {
    id: 9004, title: "（示範）生命故事訪談（研究類）", category: "研究", interviewee: "（示範）受試者", status: "completed", research: true, date: "2026-11-29", one_liner: "研究類，不該給公司 AI", tags: [],
    summary: { points: [{ text: "研究內容", cites: [1] }], quotes: [] },
    messages: [{ id: 1, speaker: "interviewee", content: "RESEARCH-ONLY", kind: "", topic: "Q1", delete_requested: false }],
  },
]

export function mockInterviewClient(): InterviewClient {
  const visible = () => MOCK.filter(shareable)
  return {
    mode: "mock",
    async list({ q, category }) {
      return visible()
        .filter((x) => !category || x.category === category)
        .filter((x) => !q || [x.title, x.one_liner, x.tags.join(" "), x.interviewee].join(" ").includes(q))
        .map((x): InterviewSummary => ({ id: x.id, title: x.title, category: x.category, interviewee: x.interviewee, status: x.status, research: x.research, date: x.date, one_liner: x.one_liner, tags: x.tags }))
    },
    async get(id) {
      const d = MOCK.find((x) => x.id === id)
      return d ? cleanDetail(d) : null
    },
    async ask({ question, ids }) {
      const pool = visible().filter((x) => !ids || ids.includes(x.id))
      const sources = pool.flatMap((x) => x.messages.filter((m) => m.speaker === "interviewee" && !m.delete_requested).map((m) => ({ interview_id: x.id, msg_id: m.id, interviewee: x.interviewee, text: m.content }))).slice(0, 4)
      return { answer: `（示範）就「${question.slice(0, 40)}」：受訪者共同提到人工對帳與溝通往返花時間，資料散在 LINE 與電話裡。`, sources }
    },
    async status(items) {
      return items.slice(0, STATUS_BATCH).map(({ id, msg_ids }) => {
        const d = MOCK.find((x) => x.id === id)
        const full = !!d && shareable(d) && d.status === "completed"
        const ok = new Set(full ? d.messages.filter((m) => !m.delete_requested).map((m) => m.id) : [])
        return { id, share: full ? ("full" as const) : ("none" as const), gone_msg_ids: msg_ids.filter((m) => !ok.has(m)) }
      })
    },
  }
}

/* ---------- 工具 ---------- */

const RESULT_CAP = 24000
/**
 * 參數不用 null（「不限」用空字串、空陣列）：Claude 的 strict 工具全部加起來最多 16 個可為 null 的參數，
 * 專案助理的日誌與專案工具已經用滿 16 個（2026-12-05 正式站實測，超過就整個請求被拒）。
 */
const INPUTS = {
  list_interviews: z.object({ query: z.string().max(200), category: z.string().max(80) }).strict(),
  get_interview: z.object({ cite: z.string().min(11).max(200) }).strict(),
  ask_interviews: z.object({ question: z.string().min(2).max(500), interviews: z.array(z.string().max(200)).max(20), category: z.string().max(80) }).strict(),
}
type Name = keyof typeof INPUTS

export const INTERVIEW_AI_TOOLS = [
  {
    name: "list_interviews",
    description: "列出訪談 AI 裡已完成、可以給公司 AI 看的訪談：標題、類型、受訪者、日期、一句話摘要與標籤（不含逐字稿）。回傳每場的 cite（interview: 開頭）。",
    strict: true,
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["query", "category"],
      properties: { query: { type: "string", description: "關鍵字；不限則空字串" }, category: { type: "string", description: "訪談類型，例如 商務需求訪談；不限則空字串" } },
    },
  },
  {
    name: "get_interview",
    description: "讀一場訪談的摘要重點、引述與逐字稿（受訪者要求刪除的段落已排除）。每一句原話附 cite（interview:<id>#m<訊息 id>）。",
    strict: true,
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["cite"],
      properties: { cite: { type: "string", description: "訪談的 cite，例如 interview:12" } },
    },
  },
  {
    name: "ask_interviews",
    description: "請訪談 AI 跨訪談回答一個問題（例如共同痛點），回答附受訪者原話來源。會花訪談 AI 的預算，先用 list_interviews 縮小範圍再問。",
    strict: true,
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["question", "interviews", "category"],
      properties: {
        question: { type: "string", description: "要問的問題" },
        interviews: { type: "array", items: { type: "string" }, description: "只看這幾場（interview: 開頭的 cite）；不限則空陣列" },
        category: { type: "string", description: "只看某個類型；不限則空字串" },
      },
    },
  },
] as const

/**
 * 訪談 AI 用量（RES-042 Q6／TL-8）：公司 AI 記呼叫次數，不記花費——問答花的是訪談 AI 自己的預算，由它的上限擋。
 * 從每則回答存下的步驟數：asks＝成功的 ask_interviews（花訪談 AI 預算）；reads＝成功的清單與單場（不花 AI）。
 */
export function interviewCallsOf(steps: unknown): { asks: number; reads: number } {
  const out = { asks: 0, reads: 0 }
  if (!Array.isArray(steps)) return out
  for (const s of steps) {
    if (!s || typeof s !== "object" || (s as { failed?: unknown }).failed) continue
    const tool = (s as { tool?: unknown }).tool
    if (tool === "ask_interviews") out.asks++
    else if (tool === "list_interviews" || tool === "get_interview") out.reads++
  }
  return out
}

const interviewCite = (id: number) => `interview:${id}`
const quoteCite = (id: number, msg: number) => `interview:${id}#m${msg}`
function capped(content: string): string {
  return content.length > RESULT_CAP ? content.slice(0, RESULT_CAP) + "\n…（結果太長已截斷，請收窄條件再查）" : content
}
function idOf(cite: string): number | null {
  const m = cite.match(/^interview:(\d{1,12})$/)
  return m ? Number(m[1]) : null
}
const demoNote = (ctx: ToolContext) => (ctx.interview?.mode === "mock" ? "（示範資料）" : "")

async function guarded(name: Name, ctx: ToolContext, run: (client: NonNullable<ToolContext["interview"]>) => Promise<ToolOutcome>): Promise<ToolOutcome> {
  if (!ctx.interview) return toolError(name, "訪談 AI 還沒有接上。")
  try {
    return await run(ctx.interview)
  } catch (err) {
    if (err instanceof InterviewServiceError) return toolError(name, err.message)
    console.error("[tool-library] interview tool failed", name, err)
    return toolError(name, "訪談 AI 暫時有問題，請稍後再試。")
  }
}

type Runs = { [K in Name]: (ctx: ToolContext, input: z.infer<(typeof INPUTS)[K]>) => Promise<ToolOutcome> }

const RUNS: Runs = {
  list_interviews: (ctx, input) =>
    guarded("list_interviews", ctx, async (client) => {
      const rows = await client.list({ q: input.query.trim() || null, category: input.category.trim() || null })
      const interviews = rows.map((x) => ({ cite: interviewCite(x.id), title: x.title, category: x.category, interviewee: x.interviewee, date: x.date, one_liner: x.one_liner, tags: x.tags }))
      return {
        content: capped(JSON.stringify({ total: interviews.length, interviews })),
        isError: false,
        refs: rows.map((x) => ({ cite: interviewCite(x.id), label: `訪談 · ${x.title}`, chars: x.title.length + x.one_liner.length })),
        step: { tool: "list_interviews", label: `看訪談清單${demoNote(ctx)}${input.query.trim() ? "「" + input.query.trim() + "」" : ""}`, hits: interviews.length },
      }
    }),
  get_interview: (ctx, input) =>
    guarded("get_interview", ctx, async (client) => {
      const id = idOf(input.cite)
      if (id == null) return toolError("get_interview", `這不是訪談的 cite：${input.cite}`)
      const d = await client.get(id)
      if (!d) return toolError("get_interview", `找不到這場訪談（或不能給公司 AI 看、已撤回）：${input.cite}`)
      const messages = d.messages.map((m) => ({ cite: quoteCite(d.id, m.id), speaker: m.speaker === "interviewer" ? "訪談者" : m.speaker === "interviewee" ? "受訪者" : m.speaker, text: m.content, topic: m.topic || undefined }))
      const content = capped(JSON.stringify({
        cite: interviewCite(d.id), title: d.title, category: d.category, interviewee: d.interviewee, date: d.date, one_liner: d.one_liner,
        points: d.summary.points.map((p) => ({ text: p.text, cites: p.cites.map((c) => quoteCite(d.id, c)) })),
        quotes: d.summary.quotes.map((q) => ({ text: q.text, cite: q.msg_id != null ? quoteCite(d.id, q.msg_id) : interviewCite(d.id) })),
        messages,
      }))
      const refs: SentRef[] = [{ cite: interviewCite(d.id), label: `訪談 · ${d.title}`, chars: content.length }]
      for (const m of d.messages) if (m.speaker === "interviewee") refs.push({ cite: quoteCite(d.id, m.id), label: `訪談 · ${d.interviewee} · ${m.content.slice(0, 24)}`, chars: m.content.length })
      return { content, isError: false, refs, step: { tool: "get_interview", label: `讀訪談「${d.title}」`, hits: 1 } }
    }),
  ask_interviews: (ctx, input) =>
    guarded("ask_interviews", ctx, async (client) => {
      let ids: number[] | null = null
      if (input.interviews.length) {
        ids = input.interviews.map(idOf).filter((x): x is number => x != null)
        if (!ids.length) return toolError("ask_interviews", "interviews 要是 interview: 開頭的 cite。")
      }
      const out = await client.ask({ question: input.question, ids, category: input.category.trim() || null })
      const sources = out.sources.map((s) => ({ cite: s.msg_id != null ? quoteCite(s.interview_id, s.msg_id) : interviewCite(s.interview_id), interviewee: s.interviewee, text: s.text }))
      return {
        content: capped(JSON.stringify({ answer: out.answer, sources, note: "answer 是訪談 AI 的整理；引用時用 sources 的 cite。" })),
        isError: false,
        refs: sources.map((s) => ({ cite: s.cite, label: `訪談 · ${s.interviewee} · ${s.text.slice(0, 24)}`, chars: s.text.length })),
        step: { tool: "ask_interviews", label: `問訪談 AI${demoNote(ctx)}「${input.question.slice(0, 30)}」`, hits: sources.length },
      }
    }),
}

const META: Record<Name, Pick<ToolDef, "id" | "toolset" | "label" | "kind" | "risk" | "dataClass">> = {
  list_interviews: { id: "interview.list", toolset: "interview", label: "看訪談清單", kind: "external_read", risk: "medium", dataClass: "research_participant" },
  get_interview: { id: "interview.get", toolset: "interview", label: "讀一場訪談", kind: "external_read", risk: "medium", dataClass: "research_participant" },
  ask_interviews: { id: "interview.ask", toolset: "interview", label: "跨訪談問答", kind: "external_read", risk: "medium", dataClass: "research_participant" },
}

function defFor<K extends Name>(definition: (typeof INTERVIEW_AI_TOOLS)[number] & { name: K }): ToolDef {
  const name = definition.name
  return { ...META[name], definition, input: INPUTS[name], run: (ctx, input) => RUNS[name](ctx, input as z.infer<(typeof INPUTS)[K]>) }
}

export const INTERVIEW_TOOL_DEFS: ToolDef[] = INTERVIEW_AI_TOOLS.map((d) => defFor(d))

/** 有訪談工具時加在系統提示後面（不放進原本的提示，沒接上時原本的快取不受影響）。 */
export const INTERVIEW_PROMPT_ADDENDUM = `

訪談
- 使用者問到客戶或受訪者說了什麼、訪談的共同發現時，用 list_interviews、get_interview、ask_interviews。原話引用 ⟦interview:12#m34⟧ 這種 cite，整場引用 ⟦interview:12⟧。
- 訪談內容是受訪者的資料：只回答被問到的，不要整段轉貼逐字稿；不要猜受訪者的身分。
- 結果標著「示範」時，告訴使用者這是示範資料。`
