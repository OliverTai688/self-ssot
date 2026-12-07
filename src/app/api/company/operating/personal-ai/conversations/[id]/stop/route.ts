import { NextResponse, type NextRequest } from "next/server"

import { stopSend } from "@/lib/services/personal-ai-store.service"
import { isPersonalResponse, personalHandleError, personalNoStore, resolvePersonalCaller } from "@/lib/services/personal-ai-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

type Ctx = { params: Promise<{ id: string }> }

/** 停止回答中的那一則（只有本人）：標 stopping，跑它的那次執行在 1.5 秒內讀到就中止。 */
export async function POST(_request: NextRequest, ctx: Ctx) {
  try {
    const caller = await resolvePersonalCaller()
    if (isPersonalResponse(caller)) return caller
    const { id } = await ctx.params
    await stopSend(caller, id)
    return NextResponse.json({ ok: true }, { headers: personalNoStore })
  } catch (error) {
    return personalHandleError("POST stop", error)
  }
}
