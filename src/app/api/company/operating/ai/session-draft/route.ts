import { type NextRequest } from "next/server"

import { aiError, aiHandleError, aiNoStore, isAiResponse, resolveAiActor } from "@/lib/services/operating-ai-route"
import { draftSessionNote, NoteCommandError } from "@/lib/services/operating-note-command.service"
import { gateJson, withViewerGate } from "@/lib/services/viewer-gate-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 60

/**
 * 節奏的每一次「從日誌帶入草稿」（新版介面第 36 輪 · O-09 ③）。契約：
 *
 *   POST { rhythmId, date: "YYYY-MM-DD" } → { draft, source: { kind:"journal", ref, day, line, section?, sectionLine?, quote } | null, lines, mock }
 *
 * 只讀節奏參與者那一天的圓展空間日誌；回草稿、不寫入（人改過按存才寫，走命令管線）。那一天沒有日誌回空草稿、不呼叫模型。
 * 錯誤 { error, code }：400 bad_request、401 unauthenticated、403 no_seat｜source_not_database、404 not_found
 * （不存在與看不到同一句話）、409 busy、429 monthly_cap｜daily_cap。訊息不帶日誌內容。
 */
export const POST = withViewerGate(async function POST(request: NextRequest) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>
    return gateJson("ai.note", await draftSessionNote(actor, { rhythmId: body.rhythmId, date: body.date }), { headers: aiNoStore })
  } catch (error) {
    if (error instanceof NoteCommandError) return aiError(error.status, error.code, error.message)
    return aiHandleError("POST session-draft", error)
  }
})
