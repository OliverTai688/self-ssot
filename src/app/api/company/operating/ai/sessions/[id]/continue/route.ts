import { after, type NextRequest } from "next/server"

import { warmClaudeAuth } from "@/lib/ai/journal-ai/claude-auth"
import { runProviderFor } from "@/lib/ai/journal-ai/runner"
import { executeTurn, prepareContinue } from "@/lib/services/operating-ai.service"
import { aiHandleError, aiNoStore, isAiResponse, resolveAiActor } from "@/lib/services/operating-ai-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
// 與 /messages 相同：多次工具呼叫可能超過 60 秒
export const maxDuration = 300

type Ctx = { params: Promise<{ id: string }> }

/**
 * 「繼續」（新版介面 A-17，PLN-077 第 35 輪）：最後一則是自己問的、停下來的回答（已停止、超過時限、工具步數用完）時，
 * 接著那一輪做完。回應與 POST /messages 同一個 SSE 契約（meta · step · delta · reset · done）。
 *
 * 權限與帳本都和一般提問同一條（prepareContinue → prepareTurn → executeTurn）：看得到這個對話、月結對話擋、
 * 模型接上、同時只一則、送出前查月預算；費用記在新的那一則 assistant 訊息（進公司 AI 同一本帳，一次呼叫一則）。
 * 錯誤：409 busy（最後一則不能繼續／是別人問的／還在回答中）、429 monthly_cap、404 not_found。
 */
export async function POST(_request: NextRequest, ctx: Ctx) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const { id } = await ctx.params
    const { prepared, input } = await prepareContinue(actor, id)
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
        controller.enqueue(encoder.encode(`: ${" ".repeat(2048)}\n\n`))
        send("meta", { user: prepared.user, assistantId: prepared.assistantId })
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
      .catch((error) => console.error("[journal-ai] continue crashed", error))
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
    return aiHandleError("POST continue", error)
  }
}
