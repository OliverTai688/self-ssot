import { NextResponse, type NextRequest } from "next/server"

import { generateDocument, listDrafts, PROJECT_DRAFT_ACTIONS, readVat401, runProjectDraft, summarizeDiscussion, type ProjectDraftAction } from "@/lib/services/operating-ai-drafts.service"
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
 *   POST { action: "meeting_recap", ref }   會議結論（專案 › 會議；ref＝會議／活動代號）            ┐ 第 20 輪：專案頁的三種草稿
 *   POST { action: "thread_close", ref }    議題收尾五欄（專案 › 對話；ref＝議題串代號）             │ 伺服器用提問者權限再查一次物件，
 *   POST { action: "project_start", ref }   新專案起頭（專案總覽；ref＝專案代號）                    ┘ 只送那個物件需要的欄位；費用照帳本記
 *     錯誤：404 object_not_visible（看不到與不存在同一個）、409 busy（還在草擬、沒有內容、AI 沒給出可用的草稿）、
 *           429 monthly_cap（月預算或今天的次數用完）。示範模式回 { draft }（欄位空、mock:true），畫面退回規則草稿。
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
      kind: kind && ["document", "finance_401", "request_summary", ...PROJECT_DRAFT_ACTIONS].includes(kind) ? kind : undefined,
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
      case "meeting_recap":
      case "thread_close":
      case "project_start":
        if (!(typeof body.ref === "string" && /^[A-Za-z0-9_.:#|-]{1,120}$/.test(body.ref))) return aiError(400, "bad_request", "缺少物件。")
        return NextResponse.json({ draft: await runProjectDraft(actor, body.action as ProjectDraftAction, body.ref) }, { status: 201, headers: aiNoStore })
      default:
        return aiError(400, "bad_request", "不認得的動作。")
    }
  } catch (error) {
    return aiHandleError("POST drafts", error)
  }
}
