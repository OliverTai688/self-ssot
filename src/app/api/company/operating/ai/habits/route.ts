import { NextResponse, type NextRequest } from "next/server"

import { habitsView, updateHabits } from "@/lib/services/ai-memory.service"
import { aiError, aiHandleError, aiNoStore, isAiResponse, resolveAiActor } from "@/lib/services/operating-ai-route"
import { gateJson, withViewerGate } from "@/lib/services/viewer-gate-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/**
 * 對話習慣（A-08，PLN-077 第 19 輪）：個人設定（user_settings ai.habits）＋公司預設（organization_settings ai.habits.company）。
 *   GET    我的習慣、從我自己近 7 天的話觀察到的建議、公司預設
 *   PATCH  { mine } 改自己的｜{ adopt } 採用一則建議｜{ dismiss } 不要這則建議｜{ company } 改公司預設（只有負責人）
 * AI 觀察到的偏好只會「提議」，人按「採用」才生效。
 */
export const GET = withViewerGate(async function GET() {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    return gateJson("ai.own", await habitsView(actor), { headers: aiNoStore })
  } catch (error) {
    return aiHandleError("GET habits", error)
  }
})

export async function PATCH(request: NextRequest) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const body = (await request.json().catch(() => null)) as { mine?: unknown; company?: unknown; adopt?: unknown; dismiss?: unknown } | null
    if (!body) return aiError(400, "bad_request", "格式不對。")
    return NextResponse.json(await updateHabits(actor, body), { headers: aiNoStore })
  } catch (error) {
    return aiHandleError("PATCH habits", error)
  }
}
