import { NextResponse, type NextRequest } from "next/server"

import { aiError, aiHandleError, aiNoStore, isAiResponse, resolveAiActor } from "@/lib/services/operating-ai-route"
import { NoteCommandError, runNoteCommand } from "@/lib/services/operating-note-command.service"
import { gateJson, withViewerGate } from "@/lib/services/viewer-gate-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 60

/**
 * 備註串「/ 叫 AI」（新版介面第 21 輪 · O-02）。契約：
 *
 *   POST { parent: <物件代號>, command: "summary" | "sources" | "next" }
 *        → { note: { id, parent, w:"ai", x, ts, day, aiNote:true, command, source?, suggest?, mock } }
 *
 * 錯誤 { error, code }：400 bad_request、401 unauthenticated、403 no_seat｜source_not_database、
 * 404 not_found（不存在與看不到同一句話）、409 busy、429 monthly_cap｜daily_cap。訊息不帶物件內容。
 * 只寫一則 AI 備註（不改狀態）；/下一步 的建議日期要人按「套用」才改（走既有命令管線與權限）。
 */
export const POST = withViewerGate(async function POST(request: NextRequest) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>
    const note = await runNoteCommand(actor, { parent: body.parent, command: body.command })
    return gateJson("ai.note", { note }, { headers: aiNoStore })
  } catch (error) {
    if (error instanceof NoteCommandError) return aiError(error.status, error.code, error.message)
    return aiHandleError("POST note-command", error)
  }
})
