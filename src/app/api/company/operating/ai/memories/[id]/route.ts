import { NextResponse, type NextRequest } from "next/server"

import { deleteMemory, memoryUses, updateMemory } from "@/lib/services/ai-memory.service"
import { aiError, aiHandleError, aiNoStore, isAiResponse, resolveAiActor } from "@/lib/services/operating-ai-route"
import { gateJson, withViewerGate } from "@/lib/services/viewer-gate-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

type Ctx = { params: Promise<{ id: string }> }

/** 這則記憶用在哪些對話（只列讀得到的對話）。看不到這則記憶 → 404、不帶內容。 */
export const GET = withViewerGate(async function GET(_request: NextRequest, ctx: Ctx) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const { id } = await ctx.params
    return gateJson("ai.memory", await memoryUses(actor, id), { headers: aiNoStore })
  } catch (error) {
    return aiHandleError("GET memory", error)
  }
})

/** 改內容、改範圍、記住（候選 → 生效）、先停用、重新啟用、不要：{ body?, scope?, projectRef?, status? }。 */
export async function PATCH(request: NextRequest, ctx: Ctx) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const { id } = await ctx.params
    const body = (await request.json().catch(() => null)) as { body?: unknown; scope?: unknown; projectRef?: unknown; status?: unknown } | null
    if (!body) return aiError(400, "bad_request", "格式不對。")
    return NextResponse.json({ memory: await updateMemory(actor, id, body) }, { headers: aiNoStore })
  } catch (error) {
    return aiHandleError("PATCH memory", error)
  }
}

export async function DELETE(_request: NextRequest, ctx: Ctx) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const { id } = await ctx.params
    await deleteMemory(actor, id)
    return NextResponse.json({ ok: true }, { headers: aiNoStore })
  } catch (error) {
    return aiHandleError("DELETE memory", error)
  }
}
