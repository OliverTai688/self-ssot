import { NextResponse, type NextRequest } from "next/server"

import { workFolderView } from "@/lib/services/ai-work.service"
import { aiHandleError, aiNoStore, isAiResponse, resolveAiActor } from "@/lib/services/operating-ai-route"
import { gateJson, withViewerGate } from "@/lib/services/viewer-gate-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

type Ctx = { params: Promise<{ id: string }> }

/**
 * 工作模式（A-03）：這個對話連結的雲端資料夾、檔案表（含「這次讀了沒」）與可以換的資料夾。
 * ?projectId= 列另一個專案的資料夾（換資料夾浮層）。範圍、參與、機密都與專案頁雲端資料夾同一條；看不到的回空清單。
 */
export const GET = withViewerGate(async function GET(request: NextRequest, ctx: Ctx) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const { id } = await ctx.params
    const pick = request.nextUrl.searchParams.get("projectId")
    const projectId = pick && /^[A-Za-z0-9_-]{1,120}$/.test(pick) ? pick : undefined
    return gateJson("ai.session", await workFolderView(actor, id, projectId), { headers: aiNoStore })
  } catch (error) {
    return aiHandleError("GET folder", error)
  }
})
