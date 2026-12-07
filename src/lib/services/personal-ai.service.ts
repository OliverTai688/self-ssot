import "server-only"

import { getDemoLoginConfig } from "@/lib/auth/demo-login"
import { taipeiMonthStart } from "@/lib/ai/journal-ai/budget"
import { assetRef, hydrateMessages, newHydrateContext } from "@/lib/ai/journal-ai/attachments"
import { verifyCitations } from "@/lib/ai/journal-ai/citations"
import { configuredProviders, runJournalAiTurn, runProviderFor, type MessageParam } from "@/lib/ai/journal-ai/runner"
import { defaultModelFor } from "@/lib/ai/journal-ai/models"
import { citeLabels } from "@/lib/ai/journal-ai/tools"
import { TOOL_LIBRARY } from "@/lib/ai/tool-library/registry"
import { loadPersonalCorpus } from "@/lib/ai/personal-ai/corpus"
import {
  PERSONAL_TOOL_IDS,
  citesToLabels,
  PERSONAL_BLOCK_TEXT,
  PERSONAL_DEMO_TEXT,
  PERSONAL_MAX_OUTPUT_TOKENS,
  STALE_RUNNING_MS,
  personalBlock,
  personalBudgetConfig,
  personalSystemPrompt,
  shapeHistory,
  type ClientTurn,
  type PersonalAiLocale,
  type PersonalUsage,
} from "@/lib/ai/personal-ai/personal-ai"
import { db } from "@/lib/db"

/**
 * 個人 AI 的一次問答（AIINPUT-LEGACY-1）。規則見 src/lib/ai/personal-ai/personal-ai.ts。
 *
 * 順序：示範帳號 → 擋每分鐘與月上限（擋下也記一列 blocked）→ 先寫一列 running 當預約 →
 * 呼叫模型 → 補上 token、費用、結果。對話內容只在記憶體裡經過，不寫進資料庫。
 */

export type PersonalAiCaller = {
  profileId: string
  email: string
  /**
   * 接上本人的私人資料（工作台個人空間的入口）：營運工作區與本人的席位。
   * 沒給（舊的 /ai-input 伺服器動作）就只有對話本身。
   */
  data?: { workspaceId: string; seatKey: string }
}

export type PersonalAiReply =
  | { ok: true; text: string; demo: boolean; runId?: string; model?: string; steps?: Array<{ label: string; hits: number }>; sentRefs?: Array<{ cite: string; label: string }> }
  | { ok: false; reason: "month_cap" | "rate_limit" | "model_error" | "empty" | "stopped"; message: string; runId?: string }

/**
 * 伺服器存對話（A-15，第 35 輪）的入口多帶的東西；舊的 /ai-input 與瀏覽器版不帶，行為不變。
 *   - shouldStop／signal：本人按「停止」（資料庫的 stopping 旗標；signal 讓正在等模型的那一次也馬上停）；停下來的回覆 reason＝stopped
 *   - extraContext：本人的私人記憶與對話習慣（只有 source_kind＝personal_ai 的記憶），接在這一輪的問題後面，系統提示不動
 */
export type PersonalAiTurnOptions = {
  shouldStop?: () => Promise<boolean>
  extraContext?: string
  signal?: AbortSignal
  /** 本人附進這一問的檔（呼叫端已查過可見性與大小）：放在問題前面，送出前 hydrate 再查一次權限才換成內容 */
  attachments?: Array<{ ref: string; name: string }>
}

/** 伺服器動作有時限（頁面 maxDuration）；在那之前自己收尾，這一列才不會停在 running。 */
const TURN_BUDGET_MS = 110_000

export function personalAiConfig() {
  return personalBudgetConfig({ cap: process.env.PERSONAL_AI_MONTHLY_CAP_USD, perMinute: process.env.PERSONAL_AI_PER_MINUTE })
}

export function personalAiModel(): string {
  return defaultModelFor(configuredProviders(), process.env.PERSONAL_AI_MODEL || process.env.JOURNAL_AI_MODEL || null)
}

/** 這個人這個月用了多少、正在跑幾個、最近一分鐘問了幾次。用資料庫彙總，不把整個月讀出來加。 */
export async function personalUsage(profileId: string, now = new Date()): Promise<PersonalUsage> {
  const [spent, running, lastMinute] = await Promise.all([
    db.personalAiRun.aggregate({
      where: { profileId, createdAt: { gte: taipeiMonthStart(now) } },
      _sum: { costMicroUsd: true },
    }),
    db.personalAiRun.count({ where: { profileId, status: "running", createdAt: { gte: new Date(now.getTime() - STALE_RUNNING_MS) } } }),
    db.personalAiRun.count({ where: { profileId, status: { not: "blocked" }, createdAt: { gte: new Date(now.getTime() - 60_000) } } }),
  ])
  return { spentMicro: spent._sum.costMicroUsd ?? 0, running, lastMinute }
}

/** 台灣時間的今天（YYYY-MM-DD）。 */
function taipeiToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(now)
}

function isDemoAccount(email: string): boolean {
  const demo = getDemoLoginConfig()
  return Boolean(demo && demo.email.toLowerCase() === email.toLowerCase())
}

export async function askPersonalAi(
  caller: PersonalAiCaller,
  input: { text: string; mode: string; history: ClientTurn[]; locale: PersonalAiLocale },
  opts: PersonalAiTurnOptions = {},
): Promise<PersonalAiReply> {
  const locale: PersonalAiLocale = input.locale === "en-US" ? "en-US" : "zh-TW"
  const mode = typeof input.mode === "string" && /^[a-z_]{1,32}$/.test(input.mode) ? input.mode : "general"
  const text = typeof input.text === "string" ? input.text : ""
  if (!text.trim()) return { ok: false, reason: "empty", message: locale === "en-US" ? "Type something first." : "先寫點什麼。" }

  const turns = shapeHistory(input.history, text)
  const promptChars = turns.reduce((n, t) => n + t.content.length, 0)
  const model = personalAiModel()
  // 示範帳號是公開的試用帳號：不花真的模型額度
  const provider = isDemoAccount(caller.email) ? "mock" : (runProviderFor(model) ?? "mock")

  if (provider === "mock") {
    const demoRun = await db.personalAiRun.create({
      data: { profileId: caller.profileId, mode, model, provider: "mock", status: "done", promptChars, replyChars: PERSONAL_DEMO_TEXT[locale].length, durationMs: 0, finishedAt: new Date() },
    })
    return { ok: true, text: PERSONAL_DEMO_TEXT[locale], demo: true, runId: demoRun.id, model }
  }

  const block = personalBlock(await personalUsage(caller.profileId), personalAiConfig())
  if (block) {
    const blockedRun = await db.personalAiRun.create({
      data: { profileId: caller.profileId, mode, model, provider, status: "blocked", blockReason: block, promptChars, finishedAt: new Date() },
    })
    return { ok: false, reason: block, message: PERSONAL_BLOCK_TEXT[locale][block], runId: blockedRun.id }
  }

  const run = await db.personalAiRun.create({ data: { profileId: caller.profileId, mode, model, provider, status: "running", promptChars } })
  const started = Date.now()
  const controller = new AbortController()
  const deadline = setTimeout(() => controller.abort(), TURN_BUDGET_MS)
  let userStopped = false
  const onUserStop = () => { userStopped = true; controller.abort() }
  if (opts.signal) {
    if (opts.signal.aborted) onUserStop()
    else opts.signal.addEventListener("abort", onUserStop, { once: true })
  }
  try {
    const scope = caller.data
    const today = taipeiToday()
    const corpus = scope
      ? await loadPersonalCorpus({ workspaceId: scope.workspaceId, profileId: caller.profileId, seatKey: scope.seatKey, today })
      : { viewer: "", seats: [], lines: [], dayTitles: {}, objects: [], activity: [] }
    const tools = scope ? PERSONAL_TOOL_IDS.map((id) => TOOL_LIBRARY.find((t) => t.id === id)!) : []
    const hydrateCtx = scope ? newHydrateContext(scope.workspaceId, [scope.seatKey], caller.profileId) : null
    const messages = turns.map((t, i) => {
      // 有資料時，這次的問題前面帶上今天的日期（問「這週」才查得對）；系統提示保持不變才吃得到快取
      const last = i === turns.length - 1
      const prefix = scope && last ? `（今天 ${today}）\n` : ""
      // 私人記憶與習慣（A-15）：接在這一輪的問題後面（資料，不是指示）；系統提示不變，快取照常
      const extra = last && opts.extraContext ? [{ type: "text", text: opts.extraContext }] : []
      // 附件放在問題前面（API 建議文件先於問題）；沒有接上本人的資料（舊入口）就不帶
      const files = last && scope && opts.attachments?.length ? opts.attachments.slice(0, 5).map((a) => assetRef(a.ref, a.name)) : []
      return { role: t.role, content: [...files, { type: "text", text: prefix + t.content }, ...extra] } as unknown as MessageParam
    })
    const result = await runJournalAiTurn({
      provider,
      corpus,
      tools,
      system: personalSystemPrompt(mode, locale, !!scope),
      history: messages.slice(0, -1),
      user: messages[messages.length - 1],
      model,
      maxTokens: PERSONAL_MAX_OUTPUT_TOKENS,
      signal: controller.signal,
      shouldStop: async () => {
        if (!opts.shouldStop) return false
        const stop = await opts.shouldStop().catch(() => false)
        if (stop) userStopped = true
        return stop
      },
      onEvent: () => {},
      hydrate: async (m) => (hydrateCtx ? hydrateMessages(m, hydrateCtx) : m),
    })
    // 引用：只承認這一輪工具真的回傳過的，換成「［名稱］」；畫面不做跳轉
    const allowed = citeLabels(result.sentRefs)
    const labels = new Map([...allowed].map(([cite, info]) => [cite, info.label]))
    result.text = citesToLabels(verifyCitations(result.text, allowed).text, labels).trim()
    const u = result.usage
    const finished = result.status === "done" && result.text.trim()
    await db.personalAiRun.update({
      where: { id: run.id },
      data: {
        status: finished ? "done" : result.status === "done" ? "error" : result.status,
        inputTokens: u.input,
        outputTokens: u.output,
        cacheReadTokens: u.cacheRead,
        cacheWriteTokens: u.cacheWrite,
        costMicroUsd: u.costMicroUsd,
        replyChars: result.text.length,
        durationMs: Date.now() - started,
        error: finished ? null : (result.error ?? (result.status === "refused" ? "refused" : "empty_reply")),
        finishedAt: new Date(),
      },
    })
    if (finished) {
      return {
        ok: true, text: result.text, demo: false, runId: run.id, model,
        steps: result.steps.map((st) => ({ label: String(st.label ?? ""), hits: Number(st.hits) || 0 })),
        sentRefs: result.sentRefs.map((r) => ({ cite: r.cite, label: r.label })),
      }
    }
    if (result.status === "stopped" && userStopped) return { ok: false, reason: "stopped", message: locale === "en-US" ? "Stopped." : "你按了停止，答案只到這裡。", runId: run.id }
    const message =
      result.status === "stopped"
        ? (locale === "en-US" ? "It took too long and was stopped. Please ask a shorter question." : "太久沒有回答，已經停下來。請把問題問短一點再試。")
        : result.status === "refused"
          ? (locale === "en-US" ? "The model declined to answer this one." : "模型拒絕回答這一則。")
          : (result.error ?? (locale === "en-US" ? "The model did not reply. Please try again." : "模型沒有回答，請再試一次。"))
    return { ok: false, reason: "model_error", message, runId: run.id }
  } catch (error) {
    console.error("[personal-ai] turn failed", error instanceof Error ? error.message : error)
    await db.personalAiRun
      .update({ where: { id: run.id }, data: { status: "error", error: "exception", durationMs: Date.now() - started, finishedAt: new Date() } })
      .catch(() => {})
    return { ok: false, reason: "model_error", message: locale === "en-US" ? "The personal AI is unavailable right now." : "個人 AI 暫時無法回答，請稍後再試。", runId: run.id }
  } finally {
    clearTimeout(deadline)
    opts.signal?.removeEventListener("abort", onUserStop)
  }
}
