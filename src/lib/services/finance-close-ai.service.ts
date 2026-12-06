import "server-only"

import type Anthropic from "@anthropic-ai/sdk"
import type { Prisma } from "@prisma/client"

import { getYuanzhanSeats } from "@/lib/auth/yuanzhan-actor"
import { assetRef, hydrateMessages, newHydrateContext } from "@/lib/ai/journal-ai/attachments"
import { claudeClient, warmClaudeAuth } from "@/lib/ai/journal-ai/claude-auth"
import { costMicroUsd, providerOfModel } from "@/lib/ai/journal-ai/models"
import { configuredProviders, journalAiModel, type MessageParam } from "@/lib/ai/journal-ai/runner"
import { db } from "@/lib/db"
import {
  CLOSE_SYSTEM,
  CLOSE_TOOL,
  enforceCloseLists,
  mockReply,
  validateReply,
  type CloseInput,
  type CloseReply,
  type CloseState,
} from "@/lib/finance/close-assistant"

import { AiStateError, assertAiBudget, type AiActor } from "./operating-ai.service"

/**
 * 月結助理（RES-044 FIN-11）。每一輪：
 *   1. 只有負責人；照 AI 團隊同一份月預算檢查；
 *   2. 對話記在 AI 團隊的「金流助理」裡（標題「月結 YYYY-MM」），用量進同一本帳；
 *   3. 把工作台算好的盤點與負責人的回答（必要時附上 401 表 PDF）交給模型，強制用 close_reply 回；
 *   4. 回來的 actions 只留盤點裡真的存在的 id（validateReply）。actions 不在這裡寫入：
 *      負責人在工作台按「確認並完成」才由工作台寫進帳裡（金流是高風險模組，AGENTS.md §11）。
 * 沒有接 Claude（或設定成 mock）時用規則版 mockReply，流程相同。
 */

const HISTORY_TURNS = 12
const MAX_TOKENS = 2000
/** 月結助理固定用 Anthropic 的模型（要讀 PDF、要 tool_choice）；伺服器預設不是 Claude 時退回 Sonnet。 */
const FALLBACK_MODEL = "claude-sonnet-5-5"

export type CloseTurnResult = { reply: CloseReply; mock: boolean; sessionId: string }

function isOwnerSeat(seatKey: string): boolean {
  return getYuanzhanSeats().some((s) => s.actor === seatKey && s.role === "owner")
}

async function closeSession(actor: AiActor, month: string, model: string) {
  const title = `月結 ${month}`
  const found = await db.operatingAiSession.findFirst({
    where: { workspaceId: actor.workspaceId, ownerId: actor.profileId, agent: "cashflow", title, deletedAt: null },
    orderBy: { createdAt: "desc" },
  })
  if (found) return found
  return db.operatingAiSession.create({
    data: { workspaceId: actor.workspaceId, ownerId: actor.profileId, ownerKey: actor.seatKey, model, agent: "cashflow", title, titleAuto: false },
  })
}

function userLine(input: CloseInput): string {
  const parts: string[] = []
  if (input.uploaded) parts.push(`（剛上傳：${input.uploaded}）`)
  if (input.text.trim()) parts.push(input.text.trim())
  return parts.join("\n") || "開始月結"
}

export async function runCloseTurn(actor: AiActor, state: CloseState, input: CloseInput, file: { ref: string; title: string } | null): Promise<CloseTurnResult> {
  if (!isOwnerSeat(actor.seatKey)) throw new AiStateError("月結助理只有負責人能用。")
  await assertAiBudget(actor)

  const live = configuredProviders().includes("anthropic") && process.env.JOURNAL_AI_PROVIDER !== "mock"
  const preferred = journalAiModel()
  const model = providerOfModel(preferred) === "anthropic" ? preferred : FALLBACK_MODEL
  const session = await closeSession(actor, state.month, model)
  const rows = await db.operatingAiMessage.findMany({ where: { sessionId: session.id }, orderBy: { seq: "asc" } })
  const seq = (rows.at(-1)?.seq ?? 0) + 1
  const line = userLine(input)

  await db.operatingAiMessage.create({
    data: {
      sessionId: session.id,
      seq,
      role: "user",
      authorId: actor.profileId,
      authorKey: actor.seatKey,
      content: [{ type: "text", text: line }, ...(file ? [assetRef(file.ref, file.title)] : [])] as unknown as Prisma.InputJsonValue,
      text: line,
      status: "done",
    },
  })

  let reply: CloseReply
  let usage: Record<string, unknown> = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, costMicroUsd: 0, model, mock: !live }
  if (!live) {
    reply = mockReply(state, input)
  } else {
    // 歷史只帶文字：每一輪都附最新的盤點，舊的盤點沒有用
    const history: MessageParam[] = rows.slice(-HISTORY_TURNS * 2).map((r) => ({ role: r.role === "assistant" ? "assistant" : "user", content: r.text || "（空）" }) as MessageParam)
    const structured = input.findingId || input.kind ? `\n（負責人回答的是問題 ${input.questionId ?? ""}${input.findingId ? `，異常 ${input.findingId}` : ""}${input.kind ? `，類型 ${input.kind}` : ""}）` : ""
    const content: Record<string, unknown>[] = [
      ...(file ? [assetRef(file.ref, file.title)] : []),
      { type: "text", text: `<state>\n${JSON.stringify(state)}\n</state>\n\n負責人說：${line}${structured}` },
    ]
    const messages = await hydrateMessages([...history, { role: "user", content } as unknown as MessageParam], newHydrateContext(actor.workspaceId, [actor.seatKey], actor.profileId))
    await warmClaudeAuth()
    const res = await claudeClient().beta.messages.create({
      model,
      max_tokens: MAX_TOKENS,
      system: CLOSE_SYSTEM,
      tools: [CLOSE_TOOL as unknown as Anthropic.Beta.Messages.BetaTool],
      tool_choice: { type: "tool", name: CLOSE_TOOL.name },
      messages,
    })
    const block = res.content.find((b) => b.type === "tool_use")
    reply = validateReply(block && "input" in block ? block.input : {}, state)
    const u = res.usage
    const tokens = { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0 }
    usage = { ...tokens, costMicroUsd: costMicroUsd(model, tokens), model, mock: false, provider: "anthropic" }
  }

  // 補入帳的類別只能是帳本清單裡的（第 31 輪）：規則版與模型的回覆都過這一道，清單外的動作不回給工作台
  reply = enforceCloseLists(reply)
  const text = [reply.say, ...reply.questions.map((q) => `・${q.text}`), ...reply.uploads.map((u) => `・請上傳：${u.text}`)].filter(Boolean).join("\n")
  await db.operatingAiMessage.create({
    data: {
      sessionId: session.id,
      seq: seq + 1,
      role: "assistant",
      authorId: actor.profileId,
      authorKey: actor.seatKey,
      content: [{ role: "assistant", content: text }] as unknown as Prisma.InputJsonValue,
      text,
      usage: usage as Prisma.InputJsonValue,
      // 月結清單的唯讀副本（A-13 · 第 20 輪，只追加）：AI 模組打開「月結 YYYY-MM」時列出來，每項「等你在金流確認」。
      // 只有種類與筆數（不帶金額、不帶帳戶），寫入仍只在金流按「確認並完成」。
      steps: closeChecklist(reply.actions) as unknown as Prisma.InputJsonValue,
      status: "done",
    },
  })
  await db.operatingAiSession.update({ where: { id: session.id }, data: { lastMessageAt: new Date() } })
  return { reply, mock: !live, sessionId: session.id }
}

/** 月結清單（唯讀副本）：依動作種類彙總成幾行，標成 close_checklist 步驟（A-13）。 */
export function closeChecklist(actions: CloseReply["actions"]): Array<{ tool: string; label: string }> {
  const n = (t: string) => actions.filter((a) => a.type === t).length
  const out: string[] = []
  if (n("accept_bank")) out.push(`銀行勾稽 ${n("accept_bank")} 筆`)
  if (n("accept_invoice")) out.push(`發票勾稽 ${n("accept_invoice")} 筆`)
  if (n("usage")) out.push(`發票用途 ${n("usage")} 筆`)
  if (n("adopt_bank")) out.push(`補入帳 ${n("adopt_bank")} 筆`)
  for (const a of actions) if (a.type === "mail") out.push(`紙本憑證標記 ${a.sentOn.slice(5).replace("-", "/")} 寄出（${a.txnIds.length} 張）`)
  if (n("vat") || n("vat_note")) out.push("401 數字與說明")
  if (n("answer")) out.push(`異常說明 ${n("answer")} 項`)
  if (n("lock")) out.push("鎖帳")
  return out.map((label) => ({ tool: "close_checklist", label }))
}
