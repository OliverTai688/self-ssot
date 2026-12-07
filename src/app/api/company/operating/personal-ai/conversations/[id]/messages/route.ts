import { after, NextResponse, type NextRequest } from "next/server"

import { warmClaudeAuth } from "@/lib/ai/journal-ai/claude-auth"
import { runProviderFor } from "@/lib/ai/journal-ai/runner"
import { personalAiModel } from "@/lib/services/personal-ai.service"
import { prepareSend, runSend } from "@/lib/services/personal-ai-store.service"
import { isPersonalResponse, personalHandleError, personalNoStore, resolvePersonalCaller } from "@/lib/services/personal-ai-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
// 個人 AI 的服務在 110 秒自己收尾；超過函式時限留下的 running，下次讀取時改標「已停止」（A-17）
export const maxDuration = 120

type Ctx = { params: Promise<{ id: string }> }

/**
 * 送出一則（A-15，第 35 輪）：{ text, attachments?: [refCode…] } → 202 { conversation, user, assistant(running) }。
 * 回答在 after() 裡跑完並存檔（畫面離開也一樣），畫面輪詢 GET /conversations/:id 接上。
 * 額度、頻率在 runSend → askPersonalAi 裡擋（擋下也記一列 blocked，回答標「沒有完成」）；歷史由伺服器從資料庫重組。
 */
export async function POST(request: NextRequest, ctx: Ctx) {
  try {
    const caller = await resolvePersonalCaller()
    if (isPersonalResponse(caller)) return caller
    const { id } = await ctx.params
    const body = (await request.json().catch(() => null)) as { text?: unknown; attachments?: unknown } | null
    // 附件只收代號；伺服器比對本人可附的清單（看得到、不是金流、大小在上限內），hydrate 送出前再查一次權限
    const prepared = await prepareSend(caller, id, body?.text, body?.attachments)
    // Claude 用身份聯合時：在這次請求還在的時候換好 token（after() 裡拿不拿得到請求 token 沒有保證）
    if (runProviderFor(personalAiModel()) === "anthropic") await warmClaudeAuth()
    after(() => runSend(caller, prepared))
    return NextResponse.json({ conversation: prepared.conversation, user: prepared.user, assistant: prepared.assistant }, { status: 202, headers: personalNoStore })
  } catch (error) {
    return personalHandleError("POST message", error)
  }
}
