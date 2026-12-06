import { NextResponse, type NextRequest } from "next/server"

import { createSession, listSessions } from "@/lib/services/operating-ai.service"
import { aiHandleError, aiNoStore, isAiResponse, resolveAiActor } from "@/lib/services/operating-ai-route"
import { gateJson, withViewerGate } from "@/lib/services/viewer-gate-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/** 我的對話清單（RES-037 §6.1）。只列自己的。 */
export const GET = withViewerGate(async function GET() {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    return gateJson("ai.session", { sessions: await listSessions(actor) }, { headers: aiNoStore })
  } catch (error) {
    return aiHandleError("GET sessions", error)
  }
})

/** 開一個新對話（{ agent, model, mode }：工具組預設、模型、聊天／工作（A-02）；預設日誌助理、伺服器的預設模型、聊天）。標題等第一則訊息送出時自動取。 */
export async function POST(request: NextRequest) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const body = (await request.json().catch(() => null)) as { agent?: unknown; model?: unknown; mode?: unknown; toolsetsOff?: unknown } | null
    const agent = typeof body?.agent === "string" ? body.agent : "journal"
    const model = typeof body?.model === "string" && body.model ? body.model.slice(0, 60) : undefined
    const mode = body?.mode === "work" ? "work" : "chat"
    return NextResponse.json({ session: await createSession(actor, agent, model, undefined, mode, body?.toolsetsOff) }, { status: 201, headers: aiNoStore })
  } catch (error) {
    return aiHandleError("POST sessions", error)
  }
}
