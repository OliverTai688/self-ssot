import { NextResponse, type NextRequest } from "next/server"

import { generateDocument, listDrafts, readVat401, summarizeDiscussion } from "@/lib/services/operating-ai-drafts.service"
import { aiError, aiHandleError, aiNoStore, isAiResponse, resolveAiActor } from "@/lib/services/operating-ai-route"
import { gateJson, withViewerGate } from "@/lib/services/viewer-gate-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 120

/**
 * AI 草稿（PLN-077 第 18 輪）。只回自己的。
 *
 *   GET  ?sessionId=&kind=&subject=
 *   POST { action: "generate", sessionId, template, instruction }   工作模式生成文件（A-03／A-04）
 *   POST { action: "read401", runRef }                                上傳 401 後 AI 讀數字（F-02，只限負責人）
 *   POST { action: "summarize", requestRef }                          持續討論的目前結論＋下一步（S-02-b，只限發起人）
 *
 * 全部只寫草稿（status=draft）；寫進帳、決策紀錄、確認層的動作都由人按。
 */
const ref = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9_.:|-]{1,120}$/.test(v) ? v : "")

export const GET = withViewerGate(async function GET(request: NextRequest) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const q = request.nextUrl.searchParams
    const kind = q.get("kind")
    const drafts = await listDrafts(actor, {
      sessionId: ref(q.get("sessionId")) || undefined,
      kind: kind && ["document", "finance_401", "request_summary"].includes(kind) ? kind : undefined,
      subjectRef: ref(q.get("subject")) || undefined,
    })
    return gateJson("ai.draft", { drafts }, { headers: aiNoStore })
  } catch (error) {
    return aiHandleError("GET drafts", error)
  }
})

export async function POST(request: NextRequest) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body) return aiError(400, "bad_request", "格式不對。")
    const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "")
    switch (body.action) {
      case "generate":
        if (!ref(body.sessionId)) return aiError(400, "bad_request", "缺少對話。")
        return NextResponse.json({ draft: await generateDocument(actor, ref(body.sessionId), text(body.template, 20), text(body.instruction, 2000)) }, { status: 201, headers: aiNoStore })
      case "read401":
        if (!ref(body.runRef)) return aiError(400, "bad_request", "缺少這一期。")
        return NextResponse.json({ draft: await readVat401(actor, ref(body.runRef)) }, { headers: aiNoStore })
      case "summarize":
        if (!ref(body.requestRef)) return aiError(400, "bad_request", "缺少討論。")
        return NextResponse.json({ draft: await summarizeDiscussion(actor, ref(body.requestRef)) }, { status: 201, headers: aiNoStore })
      default:
        return aiError(400, "bad_request", "不認得的動作。")
    }
  } catch (error) {
    return aiHandleError("POST drafts", error)
  }
}
