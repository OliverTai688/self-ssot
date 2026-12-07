import { NextResponse } from "next/server"

import { createConversation, listConversations } from "@/lib/services/personal-ai-store.service"
import { isPersonalResponse, personalHandleError, personalNoStore, resolvePersonalCaller } from "@/lib/services/personal-ai-route"
import { gateJson, withViewerGate } from "@/lib/services/viewer-gate-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/**
 * 個人 AI 的對話清單（A-15，第 35 輪）。只有本人的：{ conversations, deleted（30 天內可還原）, blocked, model, memoryCount }。
 * POST 開一個新對話。
 */
export const GET = withViewerGate(async function GET() {
  try {
    const caller = await resolvePersonalCaller()
    if (isPersonalResponse(caller)) return caller
    return gateJson("personal-ai.own", await listConversations(caller), { headers: personalNoStore })
  } catch (error) {
    return personalHandleError("GET conversations", error)
  }
})

export async function POST() {
  try {
    const caller = await resolvePersonalCaller()
    if (isPersonalResponse(caller)) return caller
    return NextResponse.json({ conversation: await createConversation(caller) }, { status: 201, headers: personalNoStore })
  } catch (error) {
    return personalHandleError("POST conversations", error)
  }
}
