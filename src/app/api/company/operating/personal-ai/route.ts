import { NextResponse, type NextRequest } from "next/server"

import { warmClaudeAuth } from "@/lib/ai/journal-ai/claude-auth"
import { runProviderFor } from "@/lib/ai/journal-ai/runner"
import { resolveYuanzhanSeat } from "@/lib/auth/yuanzhan-actor"
import { readOperatingDataSource } from "@/lib/config/operating-data-source"
import { requireUser } from "@/lib/services/auth.service"
import { OPERATING_WORKSPACE_SLUG } from "@/lib/services/operating-commands.service"
import { findOperatingWorkspaceId } from "@/lib/services/operating-store.service"
import { askPersonalAi, personalAiModel } from "@/lib/services/personal-ai.service"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
// 個人 AI 一問一答、沒有工具；服務在 110 秒自己收尾（personal-ai.service.ts）
export const maxDuration = 120

const noStore = { "Cache-Control": "private, no-store, max-age=0" }
const fail = (status: number, code: string, error: string) => NextResponse.json({ ok: false, code, error }, { status, headers: noStore })

/**
 * 工作台個人空間的「個人 AI」（AIINPUT-LEGACY-2）。
 *
 * 個人 AI 是這個人自己的，不是公司 AI：只讀本人的私人資料（私人日誌、私人日誌裡誕生的物件、
 * 個人空間的檔案與連結），讀不到公司資料；額度與用量帳以登入者（Profile）為範圍（personal-ai.service.ts）。
 * 入口放在營運工作台裡，所以和工作台其他路由一樣要有席位、要是資料庫模式。
 *
 * 輸入：{ text, history: [{ sender: 'user'|'ai', type: 'text', content }] }
 * 輸出：{ ok: true, text, demo } 或 { ok: false, reason, message }（額度、頻率、模型錯誤照實說）
 */
export async function POST(request: NextRequest) {
  try {
    const user = await requireUser()
    const seat = resolveYuanzhanSeat(user.email)
    if (!seat) return fail(403, "no_seat", "這個帳號沒有營運工作台席位。")
    if (readOperatingDataSource() !== "database") return fail(403, "source_not_database", "這個環境是預覽模式，個人 AI 沒有接上。")

    const body = (await request.json().catch(() => null)) as { text?: unknown; history?: unknown } | null
    const text = typeof body?.text === "string" ? body.text : ""
    if (!text.trim()) return fail(400, "bad_request", "先寫點什麼。")
    const history = Array.isArray(body?.history) ? (body.history as Array<{ sender: string; type: string; content: string }>) : []

    // Claude 用身份聯合時，在這次請求裡先把 token 換好（同公司 AI 的路由）
    if (runProviderFor(personalAiModel()) === "anthropic") await warmClaudeAuth()
    const workspaceId = await findOperatingWorkspaceId(OPERATING_WORKSPACE_SLUG)
    if (!workspaceId) return fail(404, "no_workspace", "找不到營運工作區。")
    // 接上本人的私人資料（只有本人的：私人日誌、私人物件、個人空間的檔案，AIINPUT-LEGACY-3）
    const reply = await askPersonalAi(
      { profileId: user.id, email: user.email, data: { workspaceId, seatKey: seat.actor } },
      { text, mode: "general", history, locale: "zh-TW" },
    )
    return NextResponse.json(reply, { headers: noStore })
  } catch (error) {
    if (error instanceof Error && error.message === "Unauthorized") return fail(401, "unauthenticated", "請先登入。")
    console.error("[api/company/operating/personal-ai] failed:", error instanceof Error ? error.message : error)
    return fail(500, "personal_ai_failed", "個人 AI 暫時無法回答，請稍後再試。")
  }
}
