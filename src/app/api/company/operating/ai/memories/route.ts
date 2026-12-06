import { NextResponse, type NextRequest } from "next/server"

import { createMemory, disableMemories, listMemories, sessionMemories } from "@/lib/services/ai-memory.service"
import { aiError, aiHandleError, aiNoStore, isAiResponse, resolveAiActor } from "@/lib/services/operating-ai-route"
import { gateJson, withViewerGate } from "@/lib/services/viewer-gate-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/**
 * 長期記憶（A-06，PLN-077 第 19 輪）。
 *   GET            全部記憶表：自己的（含等你確認）＋公司＋看得到的專案記憶
 *   GET ?session=  這個對話用到的記憶（看不到的只給數字）＋這個對話學到、等你確認的
 *   POST           人按「記住這件事」／「新增記憶」：{ body, scope, projectRef?, source: { kind, sessionId?, messageId? } }
 *   PATCH          批次停用：{ ids, status: "disabled" }
 * 權限在 ai-memory.service.ts：看不到的回 404、不帶內容；公司、專案、金流記憶只有負責人能建立與管理。
 */
export const GET = withViewerGate(async function GET(request: NextRequest) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const session = request.nextUrl.searchParams.get("session")
    if (session) {
      if (!/^[0-9a-f-]{36}$/i.test(session)) return aiError(404, "not_found", "找不到這個對話。")
      return gateJson("ai.memory", await sessionMemories(actor, session), { headers: aiNoStore })
    }
    return gateJson("ai.memory", await listMemories(actor), { headers: aiNoStore })
  } catch (error) {
    return aiHandleError("GET memories", error)
  }
})

export async function POST(request: NextRequest) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const body = (await request.json().catch(() => null)) as { body?: unknown; scope?: unknown; projectRef?: unknown; source?: unknown } | null
    if (!body) return aiError(400, "bad_request", "格式不對。")
    const source = body.source && typeof body.source === "object" ? (body.source as Record<string, unknown>) : {}
    return NextResponse.json({ memory: await createMemory(actor, { body: body.body, scope: body.scope, projectRef: body.projectRef, source }) }, { status: 201, headers: aiNoStore })
  } catch (error) {
    return aiHandleError("POST memories", error)
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const body = (await request.json().catch(() => null)) as { ids?: unknown; status?: unknown } | null
    if (!body || body.status !== "disabled") return aiError(400, "bad_request", "批次只能停用。")
    return NextResponse.json({ disabled: await disableMemories(actor, body.ids) }, { headers: aiNoStore })
  } catch (error) {
    return aiHandleError("PATCH memories", error)
  }
}
