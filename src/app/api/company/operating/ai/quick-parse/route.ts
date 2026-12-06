import { type NextRequest } from "next/server"

import { aiError, aiHandleError, aiNoStore, isAiResponse, resolveAiActor } from "@/lib/services/operating-ai-route"
import { NoteCommandError, parseQuickAdd } from "@/lib/services/operating-note-command.service"
import { gateJson, withViewerGate } from "@/lib/services/viewer-gate-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 60

/**
 * 營運「一句話快速新增」的 AI 看懂欄位（新版介面第 36 輪 · O-12）。契約：
 *
 *   POST { text, kind: "task"|"milestone"|"session"|"occasion" }
 *        → { draft: { title, date, time, projectId, who[], star, cat, rrule }, mock }
 *
 * 只回右側草稿的欄位，不建立任何東西（人按「建立」才走命令管線，預檢 36-6）；專案與人只會是檢視者看得到的。
 * 承諾不在這裡（從專案條文建立）。錯誤同 /session-draft。
 */
export const POST = withViewerGate(async function POST(request: NextRequest) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>
    return gateJson("ai.note", await parseQuickAdd(actor, { text: body.text, kind: body.kind }), { headers: aiNoStore })
  } catch (error) {
    if (error instanceof NoteCommandError) return aiError(error.status, error.code, error.message)
    return aiHandleError("POST quick-parse", error)
  }
})
