import { NextResponse, type NextRequest } from "next/server"

import { personalSettings, updatePersonalHabits } from "@/lib/services/personal-ai-store.service"
import { isPersonalResponse, personalHandleError, personalNoStore, resolvePersonalCaller } from "@/lib/services/personal-ai-route"
import { gateJson, withViewerGate } from "@/lib/services/viewer-gate-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/** 個人 AI 的「我的習慣」與「我的用量」（只有本人）。PATCH { mine: { tone?, format?, unsure?, cite? } }。 */
export const GET = withViewerGate(async function GET() {
  try {
    const caller = await resolvePersonalCaller()
    if (isPersonalResponse(caller)) return caller
    return gateJson("personal-ai.own", await personalSettings(caller), { headers: personalNoStore })
  } catch (error) {
    return personalHandleError("GET settings", error)
  }
})

export async function PATCH(request: NextRequest) {
  try {
    const caller = await resolvePersonalCaller()
    if (isPersonalResponse(caller)) return caller
    const body = ((await request.json().catch(() => null)) ?? {}) as { mine?: unknown }
    return NextResponse.json(await updatePersonalHabits(caller, body), { headers: personalNoStore })
  } catch (error) {
    return personalHandleError("PATCH settings", error)
  }
}
