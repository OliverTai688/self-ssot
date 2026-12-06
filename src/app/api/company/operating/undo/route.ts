import { NextResponse, type NextRequest } from "next/server"

import { resolveYuanzhanSeat } from "@/lib/auth/yuanzhan-actor"
import { readOperatingDataSource } from "@/lib/config/operating-data-source"
import { db } from "@/lib/db"
import { requireUser } from "@/lib/services/auth.service"
import { DEFAULT_ORG_KEY } from "@/lib/services/operating-settings.service"
import { undoRowsOutsideMembership } from "@/lib/services/operating-commands.service"
import { UNDO_STACK_SIZE, undoStatuses } from "@/lib/services/operating-undo.service"
import { gateJson, withViewerGate } from "@/lib/services/viewer-gate-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

const noStoreHeaders = { "Cache-Control": "private, no-store, max-age=0" }

function errorResponse(status: number, code: string, error: string) {
  return NextResponse.json({ error, code }, { status, headers: noStoreHeaders })
}

/**
 * 「剛剛做的事」浮層（新版介面第 25 輪 G-15）：自己最近幾筆還能不能復原、為什麼。
 *
 * 只是先問一聲讓畫面寫得出原因；真正的守門在送出復原時（operating-undo.service.assertUndoAllowed）。
 * 只回答登入者自己的命令：別人的代號一律回「找不到」，不透露那筆存不存在、是誰做的。
 *   GET /api/company/operating/undo?refs=<clientRef>,<clientRef>   最多 5 筆
 */
export const GET = withViewerGate(async function GET(request: NextRequest) {
  try {
    const user = await requireUser()
    const seat = resolveYuanzhanSeat(user.email)
    if (!seat) return errorResponse(403, "no_seat", "這個帳號沒有營運工作台席位。")
    if (readOperatingDataSource() !== "database") return errorResponse(403, "source_not_database", "這個環境的營運工作台是預覽模式。")

    const raw = request.nextUrl.searchParams.get("refs") ?? ""
    const refs = raw.split(",").map((ref) => ref.trim()).filter(Boolean)
    if (!refs.length || refs.length > UNDO_STACK_SIZE || refs.some((ref) => ref.length > 64)) {
      return errorResponse(400, "invalid_input", "refs 要 1～5 個代號。")
    }

    const workspace = await db.workspace.findUnique({ where: { slug: DEFAULT_ORG_KEY }, select: { id: true } })
    if (!workspace) {
      return gateJson("undo.own", { items: refs.map((ref) => ({ ref, status: "unknown", message: "找不到這一筆。" })) }, { headers: noStoreHeaders })
    }
    const items = await undoStatuses({
      workspaceId: workspace.id,
      profileId: user.id,
      clientRefs: refs,
      // 已被移出那一筆的專案：送出時會被可見性關卡擋下，先在浮層寫清楚。
      stillAllowed: async (rowRefs) => ((await undoRowsOutsideMembership(user, seat, rowRefs)) ? "not_visible" : null),
    })
    return gateJson("undo.own", { items }, { headers: noStoreHeaders })
  } catch (error) {
    if (error instanceof Error && error.message === "Unauthorized") return errorResponse(401, "unauthenticated", "請先登入。")
    console.error("[api/company/operating/undo] GET failed:", error)
    return errorResponse(500, "undo_route_failed", "讀取失敗。")
  }
})
