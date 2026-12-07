import { NextResponse, type NextRequest } from "next/server"

import { conversationDetail, deleteConversation, updateConversation } from "@/lib/services/personal-ai-store.service"
import { isPersonalResponse, personalHandleError, personalNoStore, resolvePersonalCaller } from "@/lib/services/personal-ai-route"
import { gateJson, withViewerGate } from "@/lib/services/viewer-gate-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

type Ctx = { params: Promise<{ id: string }> }

/**
 * 一個個人 AI 對話（只有本人）：GET 訊息與這個對話用到的私人記憶、新學到等你確認的；
 * PATCH { title?, pinned?, restore? }；DELETE 軟刪除（30 天內可還原）。看不到與不存在一律 404。
 */
export const GET = withViewerGate(async function GET(_request: NextRequest, ctx: Ctx) {
  try {
    const caller = await resolvePersonalCaller()
    if (isPersonalResponse(caller)) return caller
    const { id } = await ctx.params
    return gateJson("personal-ai.own", await conversationDetail(caller, id), { headers: personalNoStore })
  } catch (error) {
    return personalHandleError("GET conversation", error)
  }
})

export async function PATCH(request: NextRequest, ctx: Ctx) {
  try {
    const caller = await resolvePersonalCaller()
    if (isPersonalResponse(caller)) return caller
    const { id } = await ctx.params
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>
    return NextResponse.json({ conversation: await updateConversation(caller, id, { title: body.title, pinned: body.pinned, restore: body.restore }) }, { headers: personalNoStore })
  } catch (error) {
    return personalHandleError("PATCH conversation", error)
  }
}

export async function DELETE(_request: NextRequest, ctx: Ctx) {
  try {
    const caller = await resolvePersonalCaller()
    if (isPersonalResponse(caller)) return caller
    const { id } = await ctx.params
    return NextResponse.json({ conversation: await deleteConversation(caller, id) }, { headers: personalNoStore })
  } catch (error) {
    return personalHandleError("DELETE conversation", error)
  }
}
