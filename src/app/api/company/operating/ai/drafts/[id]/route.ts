import { NextResponse, type NextRequest } from "next/server"

import { editDraftFields, getDraft, markCloudSaved, reviseDraft, settleDraft, submitDraft } from "@/lib/services/operating-ai-drafts.service"
import { aiError, aiHandleError, aiNoStore, isAiResponse, resolveAiActor } from "@/lib/services/operating-ai-route"
import { gateJson, withViewerGate } from "@/lib/services/viewer-gate-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 120

type Ctx = { params: Promise<{ id: string }> }

/**
 * 一份 AI 草稿（只有建立者；別人一律 404）。
 *   GET
 *   PATCH { fields: [{ key, value }] }           改值（人改的，新版本）
 *   PATCH { cloud: { fileId, name } }            存到雲端之後記下檔案（上傳走雲端資料夾既有的路，含客戶共用 409）
 *   POST  { action: "revise", text }             在對話裡改（新版本）
 *   POST  { action: "submit" }                   送去確認（交給確認層的介接點，RES-048 第 15 輪）
 *   POST  { action: "dismiss" | "apply" }        不要／已採用（401 與討論結論：人已在畫面上寫進帳或決策紀錄）
 */
export const GET = withViewerGate(async function GET(_request: NextRequest, ctx: Ctx) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const { id } = await ctx.params
    return gateJson("ai.draft", { draft: await getDraft(actor, id) }, { headers: aiNoStore })
  } catch (error) {
    return aiHandleError("GET draft", error)
  }
})

export async function PATCH(request: NextRequest, ctx: Ctx) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const { id } = await ctx.params
    const body = (await request.json().catch(() => null)) as { fields?: unknown; cloud?: unknown } | null
    if (body && Array.isArray(body.fields)) {
      const changes = (body.fields as Array<Record<string, unknown>>).filter((f) => f && typeof f.key === "string").map((f) => ({ key: String(f.key).slice(0, 40), value: f.value }))
      return NextResponse.json({ draft: await editDraftFields(actor, id, changes) }, { headers: aiNoStore })
    }
    if (body && body.cloud && typeof body.cloud === "object") {
      const c = body.cloud as Record<string, unknown>
      return NextResponse.json({ draft: await markCloudSaved(actor, id, { fileId: String(c.fileId ?? ""), name: String(c.name ?? "") }) }, { headers: aiNoStore })
    }
    return aiError(400, "bad_request", "格式不對。")
  } catch (error) {
    return aiHandleError("PATCH draft", error)
  }
}

export async function POST(request: NextRequest, ctx: Ctx) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const { id } = await ctx.params
    const body = (await request.json().catch(() => null)) as { action?: unknown; text?: unknown } | null
    switch (body?.action) {
      case "revise":
        return NextResponse.json({ draft: await reviseDraft(actor, id, typeof body.text === "string" ? body.text.slice(0, 1000) : "") }, { headers: aiNoStore })
      case "submit":
        return NextResponse.json({ draft: await submitDraft(actor, id) }, { headers: aiNoStore })
      case "dismiss":
      case "apply":
        return NextResponse.json({ draft: await settleDraft(actor, id, body.action === "apply" ? "applied" : "dismissed") }, { headers: aiNoStore })
      default:
        return aiError(400, "bad_request", "不認得的動作。")
    }
  } catch (error) {
    return aiHandleError("POST draft", error)
  }
}
