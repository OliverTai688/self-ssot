import { NextResponse } from "next/server"

import { pendingSummary } from "@/lib/services/operating-ai-drafts.service"
import { aiHandleError, aiNoStore, isAiResponse, resolveAiActor } from "@/lib/services/operating-ai-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/**
 * AI 待確認彙總（A-05，AI-10）：本人對話裡還沒處理的提案（議題、任務、專案工作、狀態變更）＋還沒送出的文件草稿，
 * 左樹計數，以及最近 7 天已處理的（資料不刪）。建立本身仍走各自既有的人按寫入路徑。
 */
export async function GET() {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    return NextResponse.json(await pendingSummary(actor), { headers: aiNoStore })
  } catch (error) {
    return aiHandleError("GET pending", error)
  }
}
