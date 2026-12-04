import { NextResponse, type NextRequest } from "next/server"

import { sanitizeState, type CloseInput } from "@/lib/finance/close-assistant"
import { runCloseTurn } from "@/lib/services/finance-close-ai.service"
import { aiError, aiHandleError, aiNoStore, isAiResponse, resolveAiActor } from "@/lib/services/operating-ai-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 120

/** 月結助理的一輪（RES-044 FIN-11）。只回話與「待確認的動作」，不寫帳。 */
export async function POST(request: NextRequest) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const raw = await request.text()
    if (raw.length > 200_000) return aiError(413, "too_large", "盤點太大了。")
    const body = JSON.parse(raw || "null") as Record<string, unknown> | null
    const state = sanitizeState(body?.state)
    if (!state) return aiError(400, "bad_state", "缺少月結盤點。")
    const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : undefined)
    const kinds = ["text", "yesno", "mail", "vat"]
    const input: CloseInput = {
      text: str(body?.text, 2000) ?? "",
      questionId: str(body?.questionId, 40),
      findingId: str(body?.findingId, 120),
      kind: kinds.includes(String(body?.kind)) ? (body?.kind as CloseInput["kind"]) : undefined,
      uploaded: str(body?.uploaded, 300),
    }
    const fileRef = str(body?.fileRef, 60)
    const file = fileRef && /^[A-Za-z0-9._-]+$/.test(fileRef) ? { ref: fileRef, title: str(body?.fileTitle, 120) || "401 表" } : null
    const result = await runCloseTurn(actor, state, input, file)
    return NextResponse.json(result, { headers: aiNoStore })
  } catch (error) {
    return aiHandleError("POST close", error)
  }
}
