import { type NextRequest } from "next/server"

import { aiError, aiHandleError, aiNoStore, isAiResponse, resolveAiActor } from "@/lib/services/operating-ai-route"
import { NoteCommandError, suggestAttendanceAlloc } from "@/lib/services/operating-note-command.service"
import { gateJson, withViewerGate } from "@/lib/services/viewer-gate-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 60

/**
 * 出勤「AI 依日誌建議專案分配」（新版介面第 22 輪 · O-15 ③）。契約：
 *
 *   POST { from: "YYYY-MM-DD"（週一） } → { suggestions: [{ projectId, minutes, source: { kind:"journal", ref, day, line, quote } }], note, lines, mock }
 *
 * 只讀「本人」那一週的圓展空間日誌；回建議、不寫入（畫面填進分配欄位，人改過按「存分配」才走命令管線）。
 * 週是本人自己的（別人的週一律 404，負責人也一樣——出勤不能代填）。那一週沒有日誌回空建議、不呼叫模型。
 * 錯誤 { error, code }：400 bad_request、401 unauthenticated、403 no_seat｜source_not_database、404 not_found、
 * 409 busy、429 monthly_cap｜daily_cap。訊息不帶日誌內容。
 */
export const POST = withViewerGate(async function POST(request: NextRequest) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>
    return gateJson("ai.note", await suggestAttendanceAlloc(actor, { from: body.from }), { headers: aiNoStore })
  } catch (error) {
    if (error instanceof NoteCommandError) return aiError(error.status, error.code, error.message)
    return aiHandleError("POST attendance-alloc", error)
  }
})
