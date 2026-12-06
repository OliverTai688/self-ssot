import { NextResponse, type NextRequest } from "next/server"

import { sessionSkills, setOrgToolset, setSessionPreset, setSessionToolset, toolLibrary } from "@/lib/services/ai-memory.service"
import { aiError, aiHandleError, aiNoStore, isAiResponse, resolveAiActor } from "@/lib/services/operating-ai-route"
import { gateJson, withViewerGate } from "@/lib/services/viewer-gate-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

const SID = /^[0-9a-f-]{36}$/i

/**
 * 技能（A-07，PLN-077 第 19 輪）：一個公司 AI＋工具庫，助理只是工具組預設（RES-042）。
 *   GET              工具庫表（成員看不到金流那一組）
 *   GET ?session=    這個對話的工具組預設與每組開關
 *   PATCH { session, group, on }   這個對話開關一組（只有建立者；下一則起生效）
 *   PATCH { session, agent }       換工具組預設（日誌／專案；金流要開新對話）
 *   PATCH { group, on }            負責人逐組開關整個公司（組織設定 ai.toolsets.off）
 */
export const GET = withViewerGate(async function GET(request: NextRequest) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const session = request.nextUrl.searchParams.get("session")
    if (session) {
      if (!SID.test(session)) return aiError(404, "not_found", "找不到這個對話。")
      return gateJson("ai.own", await sessionSkills(actor, session), { headers: aiNoStore })
    }
    return gateJson("ai.own", await toolLibrary(actor), { headers: aiNoStore })
  } catch (error) {
    return aiHandleError("GET toolsets", error)
  }
})

export async function PATCH(request: NextRequest) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const body = (await request.json().catch(() => null)) as { session?: unknown; group?: unknown; on?: unknown; agent?: unknown } | null
    if (!body) return aiError(400, "bad_request", "格式不對。")
    if (body.session !== undefined) {
      if (typeof body.session !== "string" || !SID.test(body.session)) return aiError(404, "not_found", "找不到這個對話。")
      if (body.agent !== undefined) return NextResponse.json(await setSessionPreset(actor, body.session, body.agent), { headers: aiNoStore })
      return NextResponse.json(await setSessionToolset(actor, body.session, body.group, body.on), { headers: aiNoStore })
    }
    return NextResponse.json(await setOrgToolset(actor, body.group, body.on), { headers: aiNoStore })
  } catch (error) {
    return aiHandleError("PATCH toolsets", error)
  }
}
