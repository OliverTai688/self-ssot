import "server-only"

import Anthropic from "@anthropic-ai/sdk"
import OpenAI from "openai"
import { toResponseInputItem } from "openai/lib/responses/ResponseInputItems"

import { nativeCiteMarkers } from "./citations"
import { claudeAuthMode, claudeClient, describeClaudeAuthError } from "./claude-auth"
import { fromOpenAIOutput, hasCompaction, toAnthropicMessages, toOpenAIInput, toOpenAITools, type StoredMessage } from "./convert"
import { queryTerms, type JournalCorpus } from "./corpus"
import { availableModels, costMicroUsd, defaultModelFor, resolveRunProvider, type ProviderId } from "./models"
import { toolDefinitions, toolsForPreset } from "@/lib/ai/tool-library/registry"
import { runToolFrom, type ToolContext, type ToolDef } from "@/lib/ai/tool-library/types"

import { JOURNAL_AI_SYSTEM } from "./system-prompt"
import { runTool, type ProposalDraft, type SentRef, type ToolOutcome, type ToolStep } from "./tools"

/**
 * 一輪對話：使用者送出一則 → 模型查工具、回答 → 結束（RES-037 §6.2）。
 *
 * 三個供應者（RES-039）：
 *   anthropic  Claude（API 金鑰，或 Vercel OIDC 身份聯合，見 claude-auth.ts／RES-040）
 *   openai     OpenAI Responses API（伺服器有 OPENAI_API_KEY）
 *   mock       一家都沒接上時：不呼叫任何模型，真的跑工具（權限、搜尋、引用都驗得到），答案由工具結果組成
 * 每個對話記錄自己的模型，使用者隨時可換；用哪一家由模型決定。`JOURNAL_AI_PROVIDER=mock` 強制示範模式。
 * 歷史一律存成同一種形狀（convert.ts），所以中途換家也接得上。
 */

export type MessageParam = Anthropic.Beta.Messages.BetaMessageParam
type ContentBlock = Anthropic.Beta.Messages.BetaContentBlock
type ToolResult = Anthropic.Beta.Messages.BetaToolResultBlockParam

export type RunEvent = { type: "delta"; text: string } | { type: "step"; step: ToolStep } | { type: "reset" }

export type RunResult = {
  /** 這一輪新增的 API 訊息（assistant 與 tool_result 交錯），原樣保存、下次原樣送回 */
  turn: MessageParam[]
  text: string
  steps: ToolStep[]
  sentRefs: SentRef[]
  proposals: ProposalDraft[]
  usage: { input: number; output: number; cacheRead: number; cacheWrite: number; costMicroUsd: number; model: string; mock: boolean; provider?: ProviderId }
  status: "done" | "stopped" | "error" | "refused"
  error?: string
}

export type Provider = ProviderId | "mock"

/** 伺服器接上了哪幾家（只看金鑰在不在，不回傳金鑰）。 */
export function configuredProviders(): ProviderId[] {
  if (process.env.JOURNAL_AI_PROVIDER === "mock") return []
  const out: ProviderId[] = []
  if (claudeAuthMode() !== "none") out.push("anthropic")
  if (process.env.OPENAI_API_KEY) out.push("openai")
  return out
}

/** 畫面的「運作中／示範模式」。 */
export function journalAiProvider(): Provider {
  return configuredProviders()[0] ?? "mock"
}

/** 新對話的模型。`JOURNAL_AI_MODEL` 可指定（那一家要接上）；舊對話維持自己的模型。 */
export function journalAiModel(): string {
  return defaultModelFor(configuredProviders(), process.env.JOURNAL_AI_MODEL || null)
}

export function journalAiModels() {
  return availableModels(configuredProviders())
}

/** 這個模型這一輪由誰跑；null＝那一家沒接上。 */
export function runProviderFor(model: string): Provider | null {
  return resolveRunProvider(model, configuredProviders(), process.env.JOURNAL_AI_PROVIDER === "mock")
}

export { costMicroUsd }

export { JOURNAL_AI_SYSTEM }

const MAX_ITERATIONS = 8

type RunParams = {
  corpus: JournalCorpus
  /** 單次輸出上限；沒給就是 16000（工具迴圈需要的長度） */
  maxTokens?: number
  /** 這一輪給模型的工具（工具庫的預設，RES-042）。沒給就是日誌助理那一組。 */
  tools?: readonly ToolDef[]
  /** 系統提示（預設的入口各自一份）。沒給就是日誌助理的。 */
  system?: string
  /** 工具拿得到的外部服務 client（例如訪談 AI）。 */
  context?: Omit<ToolContext, "corpus">
  history: MessageParam[]
  user: MessageParam
  model: string
  signal: AbortSignal
  shouldStop: () => Promise<boolean>
  onEvent: (event: RunEvent) => void
  /** 長對話（上一輪輸入超過門檻）才開伺服器端 compaction；短對話不送這個 beta，少一個會壞的地方 */
  compact?: boolean
  /** 送出前把訊息裡的檔案記號換成真的檔案區塊（attachments.ts）。存起來的仍是記號。 */
  hydrate: (messages: MessageParam[]) => Promise<MessageParam[]>
  /** 每跑完一次工具就呼叫一次，讓呼叫端把進度寫回資料庫（斷線、切到背景分頁都不遺失） */
  onCheckpoint?: (snapshot: { turn: MessageParam[]; steps: ToolStep[]; sentRefs: SentRef[] }) => Promise<void>
}

export async function runJournalAiTurn(params: RunParams & { provider?: Provider }): Promise<RunResult> {
  const provider = params.provider ?? runProviderFor(params.model) ?? "mock"
  if (provider === "mock") return runMock(params)
  return provider === "openai" ? runOpenAI(params) : runAnthropic(params)
}

function toolsOf(p: RunParams): readonly ToolDef[] {
  return p.tools ?? toolsForPreset("journal")
}

/** 一次跑完這一輪要求的工具，回 Claude 形狀的 tool_result（兩家共用；OpenAI 送出前由 convert 轉）。 */
async function runTools(p: RunParams, calls: Array<{ id: string; name: string; input: unknown; badJson?: boolean }>, steps: ToolStep[], sentRefs: SentRef[], proposals: ProposalDraft[]): Promise<ToolResult[]> {
  // 外部服務工具是非同步的：一起跑，結果依呼叫順序排回去
  const outcomes = await Promise.all(
    calls.map((use): ToolOutcome | Promise<ToolOutcome> =>
      use.badJson
        ? { content: "參數不是合法的 JSON，請重送。", isError: true, refs: [], step: { tool: use.name, label: "參數錯誤", hits: 0 } }
        : runToolFrom(toolsOf(p), { ...p.context, corpus: p.corpus }, use.name, use.input),
    ),
  )
  return calls.map((use, i) => {
    const outcome = outcomes[i]
    steps.push(outcome.step)
    sentRefs.push(...outcome.refs)
    if (outcome.proposal) proposals.push(outcome.proposal)
    p.onEvent({ type: "step", step: outcome.step })
    // 檔案以記號放在結果裡，送出前由 hydrate 換成真的內容；資料庫只存記號
    const content = outcome.blocks?.length
      ? ([{ type: "text", text: outcome.content }, ...outcome.blocks] as unknown as ToolResult["content"])
      : outcome.content
    return { type: "tool_result", tool_use_id: use.id, content, ...(outcome.isError ? { is_error: true } : {}) }
  })
}

/** 文字區塊依序接起來；帶原生 citations 的區塊後面接上對應的引用記號（檔案頁碼）。 */
function textOf(content: ContentBlock[]): string {
  return content
    .filter((b): b is Anthropic.Beta.Messages.BetaTextBlock => b.type === "text")
    .map((b) => b.text + nativeCiteMarkers((b as { citations?: unknown }).citations))
    .join("")
}

async function runAnthropic(p: RunParams): Promise<RunResult> {
  const client = claudeClient()
  const turn: MessageParam[] = []
  const steps: ToolStep[] = []
  const sentRefs: SentRef[] = []
  const proposals: ProposalDraft[] = []
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
  const texts: string[] = []
  let partial = ""
  const done = (status: RunResult["status"], error?: string): RunResult => {
    const text = [...texts, partial].filter(Boolean).join("\n\n").trim()
    return { turn, text, steps, sentRefs, proposals, usage: { ...usage, costMicroUsd: costMicroUsd(p.model, usage), model: p.model, mock: false, provider: "anthropic" }, status, ...(error ? { error } : {}) }
  }

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    if (p.signal.aborted || (await p.shouldStop())) return done("stopped")
    partial = ""
    // 中途從 OpenAI 換過來的對話：OpenAI 的推理項目拿掉（convert.ts）
    const messages = toAnthropicMessages((await p.hydrate([...p.history, p.user, ...turn])) as unknown as StoredMessage[]) as unknown as MessageParam[]
    // 歷史裡已經有 compaction 區塊時，這個 beta 一定要帶，否則送不出去
    const compact = p.compact || hasCompaction(messages as unknown as StoredMessage[])
    const stream = client.beta.messages.stream(
      {
        model: p.model,
        max_tokens: p.maxTokens ?? 16000,
        system: [{ type: "text", text: p.system ?? JOURNAL_AI_SYSTEM }],
        // 沒有工具的入口（個人 AI）不送 tools：空陣列沒有意義，也少一個會被拒的地方
        ...(toolsOf(p).length ? { tools: toolDefinitions(toolsOf(p)) as unknown as Anthropic.Beta.Messages.BetaToolUnion[] } : {}),
        messages,
        output_config: { effort: "medium" },
        // 自動快取最後一個可快取的區塊：同一對話的下一輪，整段歷史都從快取讀
        cache_control: { type: "ephemeral" },
        // 拒答時由伺服器依類別改用其他模型（skill 預設開啟）
        betas: compact ? ["server-side-fallback-2026-07-01", "compact-2026-01-12"] : ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        // 長對話：較早的內容由 API 摘要掉；回傳的 compaction 區塊與其他區塊一起原樣存回（content 整包保存）
        ...(compact
          ? { context_management: { edits: [{ type: "compact_20260112" as const, instructions: "摘要時保留每一個 cite（⟦line:…⟧、⟦asset:…⟧ 等）與它對應的事實，之後的回答仍要引用得到。" }] } }
          : {}),
      },
      { signal: p.signal },
    )
    stream.on("text", (delta) => {
      partial += delta
      p.onEvent({ type: "delta", text: delta })
    })

    let message: Anthropic.Beta.Messages.BetaMessage
    try {
      message = await stream.finalMessage()
    } catch (err) {
      if (err instanceof Anthropic.APIUserAbortError || p.signal.aborted) return done("stopped")
      if (err instanceof Anthropic.RateLimitError) return done("error", "模型目前太忙，請稍後再試。")
      // 金鑰或身份聯合的問題：說清楚是哪一種，負責人才知道去哪裡修
      const auth = describeClaudeAuthError(err)
      if (auth) {
        console.error("[journal-ai] claude auth", auth)
        return done("error", auth)
      }
      if (err instanceof Anthropic.BadRequestError) {
        console.error("[journal-ai] bad request", err.message)
        return done("error", "這一則送不出去（請求格式被模型拒絕）。")
      }
      if (err instanceof Anthropic.APIError) {
        console.error("[journal-ai] api error", err.status, err.message)
        return done("error", "模型服務暫時有問題，請稍後再試。")
      }
      if (err instanceof Anthropic.APIConnectionError) return done("error", "連不上模型服務。")
      throw err
    }

    usage.input += message.usage.input_tokens ?? 0
    usage.output += message.usage.output_tokens ?? 0
    usage.cacheRead += message.usage.cache_read_input_tokens ?? 0
    usage.cacheWrite += message.usage.cache_creation_input_tokens ?? 0

    const toolUses = message.content.filter((b): b is Anthropic.Beta.Messages.BetaToolUseBlock => b.type === "tool_use")
    // 參數被截斷的工具呼叫不能執行，也不能進歷史：沒有對應 tool_result 的 tool_use 會讓下一則送不出去。
    if (message.stop_reason === "max_tokens" && toolUses.length) return done("error", "回答太長被截斷了，請把問題拆小一點。")

    // 原樣保存：thinking、fallback 區塊都要一字不改地送回去（preserved thinking）
    turn.push({ role: "assistant", content: message.content })
    const said = textOf(message.content)
    if (said) texts.push(said)
    partial = ""

    if (message.stop_reason === "refusal") return done("refused")
    if (!toolUses.length) return done("done")

    const results = await runTools(p, toolUses.map((u) => ({ id: u.id, name: u.name, input: u.input })), steps, sentRefs, proposals)
    // 一次回傳全部結果、放在同一則訊息裡（分開送會讓模型不再平行呼叫工具）
    turn.push({ role: "user", content: results })
    await p.onCheckpoint?.({ turn, steps, sentRefs })
    // 下一次迴圈的文字是新的一段；畫面上中間的「我先查一下」不必一直留著
    if (texts.length) p.onEvent({ type: "reset" })
    texts.length = 0
  }
  return done("error", "查了太多次還沒有結論，請把問題問得具體一點。")
}

/* ---------- OpenAI（Responses API，RES-039）---------- */

const openAITools = (p: RunParams) => toOpenAITools(toolDefinitions(toolsOf(p)) as unknown as Array<{ name: string; description: string; input_schema: unknown }>)
const replayItem = (item: Record<string, unknown>) => toResponseInputItem(item as unknown as Parameters<typeof toResponseInputItem>[0]) as unknown as Record<string, unknown> | null

async function runOpenAI(p: RunParams): Promise<RunResult> {
  const client = new OpenAI()
  const turn: MessageParam[] = []
  const steps: ToolStep[] = []
  const sentRefs: SentRef[] = []
  const proposals: ProposalDraft[] = []
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
  const texts: string[] = []
  let partial = ""
  const done = (status: RunResult["status"], error?: string): RunResult => {
    const text = [...texts, partial].filter(Boolean).join("\n\n").trim()
    return { turn, text, steps, sentRefs, proposals, usage: { ...usage, costMicroUsd: costMicroUsd(p.model, usage), model: p.model, mock: false, provider: "openai" }, status, ...(error ? { error } : {}) }
  }

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    if (p.signal.aborted || (await p.shouldStop())) return done("stopped")
    partial = ""
    const hydrated = (await p.hydrate([...p.history, p.user, ...turn])) as unknown as StoredMessage[]
    const input = toOpenAIInput(p.system ?? JOURNAL_AI_SYSTEM, hydrated, replayItem)
    const stream = client.responses.stream(
      {
        model: p.model,
        input: input as unknown as OpenAI.Responses.ResponseInput,
        ...(toolsOf(p).length ? { tools: openAITools(p), parallel_tool_calls: true } : {}),
        reasoning: { effort: "medium" },
        max_output_tokens: p.maxTokens ?? 16000,
        // 不在 OpenAI 留存對話：每一輪自己送完整歷史，推理項目以加密內容帶回（D3 對話只存在我們的資料庫）
        store: false,
        include: ["reasoning.encrypted_content"],
      },
      { signal: p.signal },
    )
    stream.on("response.output_text.delta", (event) => {
      partial += event.delta
      p.onEvent({ type: "delta", text: event.delta })
    })

    let response: OpenAI.Responses.Response
    try {
      response = await stream.finalResponse()
    } catch (err) {
      if (err instanceof OpenAI.APIUserAbortError || p.signal.aborted) return done("stopped")
      if (err instanceof OpenAI.RateLimitError) return done("error", "模型目前太忙，請稍後再試。")
      if (err instanceof OpenAI.AuthenticationError || err instanceof OpenAI.PermissionDeniedError) return done("error", "伺服器的模型金鑰無效。")
      if (err instanceof OpenAI.BadRequestError) {
        console.error("[journal-ai] openai bad request", err.message)
        return done("error", "這一則送不出去（請求格式被模型拒絕）。")
      }
      if (err instanceof OpenAI.APIError) {
        console.error("[journal-ai] openai api error", err.status, err.message)
        return done("error", "模型服務暫時有問題，請稍後再試。")
      }
      if (err instanceof OpenAI.APIConnectionError) return done("error", "連不上模型服務。")
      throw err
    }

    const u = response.usage
    if (u) {
      const cached = u.input_tokens_details?.cached_tokens ?? 0
      const written = (u.input_tokens_details as { cache_write_tokens?: number } | undefined)?.cache_write_tokens ?? 0
      // input_tokens 含快取讀與快取寫；分開計價
      usage.input += Math.max(0, (u.input_tokens ?? 0) - cached - written)
      usage.cacheRead += cached
      usage.cacheWrite += written
      usage.output += u.output_tokens ?? 0
    }

    const parsed = fromOpenAIOutput(response.output as unknown as unknown[])
    const truncated = response.status === "incomplete" && response.incomplete_details?.reason === "max_output_tokens"
    // 參數被截斷的工具呼叫不能執行，也不能進歷史
    if (truncated && parsed.calls.length) return done("error", "回答太長被截斷了，請把問題拆小一點。")
    if (response.status === "failed") {
      console.error("[journal-ai] openai response failed", response.error?.code)
      return done("error", "模型服務暫時有問題，請稍後再試。")
    }

    turn.push(parsed.message as unknown as MessageParam)
    if (parsed.text) texts.push(parsed.text)
    partial = ""

    if (parsed.refused) return done("refused")
    if (!parsed.calls.length) return done("done")

    const results = await runTools(p, parsed.calls, steps, sentRefs, proposals)
    turn.push({ role: "user", content: results })
    await p.onCheckpoint?.({ turn, steps, sentRefs })
    if (texts.length) p.onEvent({ type: "reset" })
    texts.length = 0
  }
  return done("error", "查了太多次還沒有結論，請把問題問得具體一點。")
}

/* ---------- mock：不呼叫模型，真的跑工具 ---------- */

const STOP_WORDS = ["什麼", "哪些", "哪個", "怎麼", "為什麼", "是否", "有沒有", "請問", "幫我", "一下", "我們", "最近", "嗎", "呢", "的", "了", "是"]

/** 問題 → 搜尋詞。中文沒有空白：去掉常見虛詞後切成 2 字詞，再加上原本以空白分開的詞。 */
export function mockTerms(question: string): string[] {
  let q = String(question || "")
  for (const w of STOP_WORDS) q = q.split(w).join(" ")
  const out = new Set<string>()
  for (const term of queryTerms(q)) {
    if (/^[㐀-鿿]+$/.test(term) && term.length > 3) {
      for (let i = 0; i + 2 <= term.length; i += 2) out.add(term.slice(i, i + 2))
    } else if (term.length >= 2 || /[㐀-鿿]/.test(term)) out.add(term)
  }
  return [...out].slice(0, 6)
}

async function runMock(p: RunParams): Promise<RunResult> {
  const question = typeof p.user.content === "string"
    ? p.user.content
    : (p.user.content as Array<{ type: string; text?: string }>).find((b) => b.type === "text")?.text ?? ""
  const terms = mockTerms(question.replace(/^（[^）]*）\n?/, ""))
  const steps: ToolStep[] = []
  const sentRefs: SentRef[] = []
  const query = terms.join(" ") || question.slice(0, 20)

  const journal = runTool(p.corpus, "search_journal", { query, from: null, to: null, author: null })
  const objects = runTool(p.corpus, "search_objects", { query, types: null })
  for (const outcome of [journal, objects]) {
    steps.push(outcome.step)
    sentRefs.push(...outcome.refs)
    p.onEvent({ type: "step", step: outcome.step })
  }
  const proposals: ProposalDraft[] = []
  const wants = question.match(/(?:建立|新增|開|記下|追蹤)(?:一個|一件)?(任務|議題|工作)[：:「]?\s*([^」\n]{0,40})/)
  if (wants) {
    const kind = wants[1] === "議題" ? "agenda" : "task"
    const drafted = runTool(p.corpus, "propose_item", { kind, title: wants[2].trim() || "（請填標題）", detail: null, owner: null, due: null, sources: [] })
    steps.push(drafted.step)
    p.onEvent({ type: "step", step: drafted.step })
    if (drafted.proposal) proposals.push(drafted.proposal)
  }
  // 專案助理：再用規則看一次專案風險（不需要模型）
  const hasRisks = toolsOf(p).some((t) => t.definition.name === "project_risks")
  const risks = hasRisks ? await runToolFrom(toolsOf(p), { ...p.context, corpus: p.corpus }, "project_risks", { cite: null }) : null
  if (risks) {
    steps.push(risks.step)
    sentRefs.push(...risks.refs)
    p.onEvent({ type: "step", step: risks.step })
  }
  // 工作模式（A-03）：連結了雲端資料夾就列一次檔案（不呼叫模型；權限已在伺服器算好）
  const hasDrive = toolsOf(p).some((t) => t.definition.name === "list_drive_files")
  const drive = hasDrive ? await runToolFrom(toolsOf(p), { ...p.context, corpus: p.corpus }, "list_drive_files", { query: "" }) : null
  if (drive) {
    steps.push(drive.step)
    sentRefs.push(...drive.refs)
    p.onEvent({ type: "step", step: drive.step })
  }
  const driveFiles = drive && !drive.isError ? ((JSON.parse(drive.content).files ?? []) as Array<{ cite: string; name: string }>) : []
  const riskRows = risks && !risks.isError
    ? ((JSON.parse(risks.content).projects ?? []) as Array<{ project: { cite: string; name: string }; risks: Array<{ text: string; cite: string }> }>)
    : []
  const lines = (JSON.parse(journal.content).lines ?? []) as Array<{ cite: string; day: string; text: string }>
  const objs = (JSON.parse(objects.content).objects ?? []) as Array<{ cite: string; type: string; name: string }>

  const parts: string[] = ["（示範模式：這個環境沒有接上模型，以下是用你的權限在日誌裡找到的內容，沒有經過模型判讀。）"]
  if (riskRows.length) {
    parts.push("專案風險（規則算的）：")
    for (const g of riskRows.slice(0, 5)) for (const r of g.risks.slice(0, 3)) parts.push(`- ${g.project.name}：${r.text} ⟦${r.cite}⟧`)
  }
  if (driveFiles.length) {
    parts.push("連結的雲端資料夾：")
    for (const f of driveFiles.slice(0, 8)) parts.push(`- ${f.name} ⟦${f.cite}⟧`)
  }
  if (!lines.length && !objs.length && !riskRows.length && !driveFiles.length) parts.push(`用「${query}」在日誌與物件裡都沒有找到東西。換個說法再問一次看看。`)
  if (lines.length) {
    parts.push("日誌裡相關的行：")
    for (const l of lines.slice(0, 5)) parts.push(`- ${Number(l.day.slice(5, 7))}/${l.day.slice(8, 10)}：${l.text} ⟦${l.cite}⟧`)
  }
  if (objs.length) {
    parts.push("相關的物件：")
    for (const o of objs.slice(0, 5)) parts.push(`- ${o.type}「${o.name}」⟦${o.cite}⟧`)
  }
  // 附件：真的換一次（讀 R2、抽文字、檢查權限），把讀到什麼列出來 —— 示範模式也驗得到檔案這條路
  const hydrated = await p.hydrate([p.user])
  const blocks = Array.isArray(hydrated[0]?.content) ? (hydrated[0].content as unknown as Array<Record<string, unknown>>) : []
  const files: string[] = []
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]
    const head = typeof b.text === "string" && b.text.startsWith("附件 ") ? b.text : ""
    if (!head) continue
    const next = blocks[i + 1] ?? {}
    const source = (next.source ?? {}) as Record<string, unknown>
    if (next.type === "image") files.push(`- ${head}：已讀取圖片（${Math.round(String(source.data ?? "").length * 0.75 / 1024)} KB）`)
    else if (next.type === "document" && source.type === "base64") files.push(`- ${head}：已讀取 PDF（${Math.round(String(source.data ?? "").length * 0.75 / 1024)} KB）`)
    else if (next.type === "document") files.push(`- ${head}：已抽出 ${String(source.data ?? "").length} 字，開頭是「${String(source.data ?? "").slice(0, 40).replace(/\s+/g, " ")}」`)
    else files.push(`- ${head}`)
  }
  if (files.length) parts.push("附件：", ...files)
  if (proposals.length) parts.push(`已草擬${proposals[0].kind === "task" ? "任務" : "議題"}「${proposals[0].title}」，在下方確認後按「建立」。`)
  const text = parts.join("\n")
  for (const chunk of text.match(/[\s\S]{1,40}/g) ?? []) {
    if (p.signal.aborted) break
    p.onEvent({ type: "delta", text: chunk })
  }
  const zero = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, costMicroUsd: 0, model: "mock", mock: true }
  return {
    turn: [{ role: "assistant", content: [{ type: "text", text }] }],
    text,
    steps,
    sentRefs,
    proposals,
    usage: zero,
    status: p.signal.aborted ? "stopped" : "done",
  }
}
