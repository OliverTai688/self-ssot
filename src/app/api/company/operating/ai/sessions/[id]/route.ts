import { NextResponse, type NextRequest } from "next/server"

import { setWorkMode } from "@/lib/services/ai-work.service"
import { deleteSession, updateSession } from "@/lib/services/operating-ai.service"
import { aiError, aiHandleError, aiNoStore, isAiResponse, resolveAiActor } from "@/lib/services/operating-ai-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

type Ctx = { params: Promise<{ id: string }> }

/**
 * 改名、釘選、封存、換模型；聊天／工作模式與工作模式連結的資料夾（A-02／A-03：{ mode } 或 { projectId, folderId }）。
 * 只接受這些欄位，其他一律忽略。連結資料夾時伺服器檢查專案參與與資料夾範圍（看不到回 404）。
 */
export async function PATCH(request: NextRequest, ctx: Ctx) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const { id } = await ctx.params
    const body = (await request.json().catch(() => null)) as { title?: unknown; pinned?: unknown; archived?: unknown; model?: unknown; mode?: unknown; projectId?: unknown; folderId?: unknown } | null
    if (!body) return aiError(400, "bad_request", "格式不對。")
    if (body.mode !== undefined || body.folderId !== undefined || body.projectId !== undefined) {
      const mode = body.mode === "work" || body.mode === "chat" ? body.mode : undefined
      const str = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(v) ? v : undefined)
      if (body.mode !== undefined && !mode) return aiError(400, "bad_request", "模式只有聊天或工作。")
      return NextResponse.json({ session: await setWorkMode(actor, id, { mode, projectId: str(body.projectId), folderId: str(body.folderId) }) }, { headers: aiNoStore })
    }
    const session = await updateSession(actor, id, {
      ...(typeof body.title === "string" ? { title: body.title } : {}),
      ...(typeof body.pinned === "boolean" ? { pinned: body.pinned } : {}),
      ...(typeof body.archived === "boolean" ? { archived: body.archived } : {}),
      ...(typeof body.model === "string" ? { model: body.model.slice(0, 60) } : {}),
    })
    return NextResponse.json({ session }, { headers: aiNoStore })
  } catch (error) {
    return aiHandleError("PATCH session", error)
  }
}

export async function DELETE(_request: NextRequest, ctx: Ctx) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const { id } = await ctx.params
    await deleteSession(actor, id)
    return NextResponse.json({ ok: true }, { headers: aiNoStore })
  } catch (error) {
    return aiHandleError("DELETE session", error)
  }
}
