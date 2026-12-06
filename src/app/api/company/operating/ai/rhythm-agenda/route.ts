import { NextResponse, type NextRequest } from "next/server"

import { aiError, aiHandleError, aiNoStore, isAiResponse, resolveAiActor } from "@/lib/services/operating-ai-route"
import { NoteCommandError, suggestRhythmAgenda } from "@/lib/services/operating-note-command.service"
import { gateJson, withViewerGate } from "@/lib/services/viewer-gate-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 60

/**
 * 節奏檢查器「AI 建議帶到會議的議題」（新版介面第 21 輪 · O-06）。契約：
 *
 *   POST { rhythmId } → { topics: [{ text, source: { kind, label, day?, ref?, line?, quote? } }], mock }
 *
 * 只回建議，不寫進節奏、紀錄或備註（預檢第 21 輪 B5）；只讀圓展空間日誌與檢視者看得到的總表列。
 * 錯誤同 /note-command。
 */
export const POST = withViewerGate(async function POST(request: NextRequest) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>
    return gateJson("ai.note", await suggestRhythmAgenda(actor, { rhythmId: body.rhythmId }), { headers: aiNoStore })
  } catch (error) {
    if (error instanceof NoteCommandError) return aiError(error.status, error.code, error.message)
    return aiHandleError("POST rhythm-agenda", error)
  }
})
