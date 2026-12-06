import { after, NextResponse, type NextRequest } from "next/server"

import { AiObjectError } from "@/lib/ai/object-access"
import { warmClaudeAuth } from "@/lib/ai/journal-ai/claude-auth"
import { runProviderFor } from "@/lib/ai/journal-ai/runner"
import { executeTurn } from "@/lib/services/operating-ai.service"
import { objectAiState, pinSessionToObject, prepareObjectTurn, sanitizeObjectTurn } from "@/lib/services/operating-ai-object.service"
import { aiHandleError, aiNoStore, isAiResponse, resolveAiActor } from "@/lib/services/operating-ai-route"
import { gateJson, withViewerGate } from "@/lib/services/viewer-gate-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
// 與 /sessions/[id]/messages 相同：多次工具呼叫可能超過 60 秒（RES-037 §6.3）
export const maxDuration = 300

/**
 * 在任何物件上問 AI（A-14 · AI-07 · Owner #47）。契約：
 *
 *   GET   ?type=<物件型別>&id=<物件代號>
 *         → { object:{type,id,label,module,financial,pinnable,preset,presetLabel}, resume, sessions, messages, blocked }
 *   POST  { objectType, objectId, question, sessionId?, pin?=true, fresh?=false } → SSE（與 /sessions/[id]/messages 相同）：
 *         meta { user, assistantId, session, object } · step · delta · reset · done { message }
 *   PATCH { sessionId, objectType, objectId } 釘到物件；{ sessionId, unpin:true } 取消釘選 → { session }
 *
 * 錯誤 { error, code }：400 bad_request｜unsupported_object_type、403 finance_object_denied、
 * 404 object_not_visible（不存在與看不到同一個代碼）、409 finance_unpinnable｜pinned_elsewhere｜busy、
 * 429 monthly_cap、401 unauthenticated、403 no_seat｜source_not_database。訊息不帶物件內容。
 */

export const GET = withViewerGate(async function GET(request: NextRequest) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const url = new URL(request.url)
    const type = (url.searchParams.get("type") || "").slice(0, 40)
    const id = (url.searchParams.get("id") || "").slice(0, 120)
    if (!type || !id) throw new AiObjectError("bad_request")
    return gateJson("ai.object", await objectAiState(actor, type, id), { headers: aiNoStore })
  } catch (error) {
    return aiHandleError("GET objects", error)
  }
})

export async function POST(request: NextRequest) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const body = sanitizeObjectTurn(await request.json().catch(() => null))
    const { prepared, input, session, object } = await prepareObjectTurn(actor, body)
    if (runProviderFor(prepared.session.model) === "anthropic") await warmClaudeAuth()

    const encoder = new TextEncoder()
    let send: (event: string, data: unknown) => void = () => {}
    let close: () => void = () => {}
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let open = true
        send = (event, data) => {
          if (!open) return
          try {
            controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
          } catch {
            open = false // 畫面已經斷線；回答照樣在背景跑完
          }
        }
        close = () => {
          if (!open) return
          open = false
          try { controller.close() } catch { /* 已關閉 */ }
        }
        // Safari 收到 1KB 之前不會開始畫串流，先墊一段註解行
        controller.enqueue(encoder.encode(`: ${" ".repeat(2048)}\n\n`))
        send("meta", { user: prepared.user, assistantId: prepared.assistantId, session, object })
      },
      cancel() {
        send = () => {}
      },
    })

    const work = executeTurn(actor, prepared, input, (event) => {
      if (event.type === "delta") send("delta", { text: event.text })
      else if (event.type === "step") send("step", event.step)
      else send("reset", {})
    })
      .then((message) => send("done", { message }))
      .catch((error) => console.error("[object-ai] turn crashed", error))
      .finally(() => close())
    after(() => work)

    return new Response(stream, {
      headers: {
        ...aiNoStore,
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "private, no-store, no-transform",
        "X-Accel-Buffering": "no",
        Connection: "keep-alive",
      },
    })
  } catch (error) {
    return aiHandleError("POST objects", error)
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const b = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>
    const sessionId = typeof b.sessionId === "string" ? b.sessionId.slice(0, 60) : ""
    if (!sessionId) throw new AiObjectError("bad_request")
    const target =
      b.unpin === true
        ? null
        : { type: typeof b.objectType === "string" ? b.objectType.slice(0, 40) : "", id: typeof b.objectId === "string" ? b.objectId.slice(0, 120) : "" }
    if (target && (!target.type || !target.id)) throw new AiObjectError("bad_request")
    return NextResponse.json({ session: await pinSessionToObject(actor, sessionId, target) }, { headers: aiNoStore })
  } catch (error) {
    return aiHandleError("PATCH objects", error)
  }
}
