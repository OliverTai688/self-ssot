import { NextResponse, type NextRequest } from "next/server"

import { BATCH_ACTIONS, batchSessions, type BatchAction } from "@/lib/services/operating-ai.service"
import { aiError, aiHandleError, aiNoStore, isAiResponse, resolveAiActor } from "@/lib/services/operating-ai-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/**
 * 所有對話表的批次操作（新版介面 A-12 · PLN-077 第 20 輪）。
 *
 *   POST { ids: string[], action: "pin"|"unpin"|"archive"|"unarchive"|"work"|"delete" }
 *     → { done: string[], skipped: number, sessions: AiSessionView[] }
 *
 * 只動建立者自己的對話：別人的、已刪除的、不存在的一律算在 skipped（不分原因，不透露存在）。最多 100 筆。
 */
export async function POST(request: NextRequest) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const body = (await request.json().catch(() => null)) as { ids?: unknown; action?: unknown } | null
    const ids = Array.isArray(body?.ids) ? body!.ids.filter((x): x is string => typeof x === "string").slice(0, 100) : []
    const action = typeof body?.action === "string" && (BATCH_ACTIONS as readonly string[]).includes(body.action) ? (body.action as BatchAction) : null
    if (!ids.length || !action) return aiError(400, "bad_request", "格式不對。")
    return NextResponse.json(await batchSessions(actor, ids, action), { headers: aiNoStore })
  } catch (error) {
    return aiHandleError("POST sessions batch", error)
  }
}
