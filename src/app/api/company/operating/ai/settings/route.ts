import { NextResponse, type NextRequest } from "next/server"

import { AiSettingsForbiddenError, AiSettingsInvalidError, updateAiBudget, updateDefaultModel } from "@/lib/services/ai-org-settings.service"
import { usageSummary } from "@/lib/services/operating-ai.service"
import { aiError, aiHandleError, aiNoStore, isAiResponse, resolveAiActor } from "@/lib/services/operating-ai-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/**
 * 公司 AI 的組織設定（新版介面 A-10、A-11 · PLN-077 第 20 輪）：每月上限、負責人保留、新對話預設模型。
 *
 *   PATCH { capUsd?, ownerReserveUsd? }   就地改額度（只有負責人）
 *   PATCH { defaultModel }                改新對話預設（只有負責人；只能選接上了的）
 *     → 回傳改完之後的用量摘要（與 GET /ai/usage 同一形狀）
 *
 * 403 forbidden：不是負責人。400 invalid：值不合理、模型沒接上。每次修改寫一筆稽核（entity「組織設定」）。
 */
export async function PATCH(request: NextRequest) {
  try {
    const actor = await resolveAiActor()
    if (isAiResponse(actor)) return actor
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body) return aiError(400, "bad_request", "格式不對。")
    if (body.defaultModel !== undefined) await updateDefaultModel(actor, body.defaultModel)
    else if (body.capUsd !== undefined || body.ownerReserveUsd !== undefined) await updateAiBudget(actor, { capUsd: body.capUsd, ownerReserveUsd: body.ownerReserveUsd })
    else return aiError(400, "bad_request", "沒有要改的設定。")
    return NextResponse.json(await usageSummary(actor), { headers: aiNoStore })
  } catch (error) {
    if (error instanceof AiSettingsForbiddenError) return aiError(403, "forbidden", error.message)
    if (error instanceof AiSettingsInvalidError) return aiError(400, "invalid", error.message)
    return aiHandleError("PATCH ai settings", error)
  }
}
