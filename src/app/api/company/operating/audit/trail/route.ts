import { NextResponse, type NextRequest } from "next/server"

import { resolveYuanzhanSeat } from "@/lib/auth/yuanzhan-actor"
import { readOperatingDataSource } from "@/lib/config/operating-data-source"
import { requireUser } from "@/lib/services/auth.service"
import { listAuditTrail } from "@/lib/services/operating-audit-trail.service"
import { gateJson, withViewerGate } from "@/lib/services/viewer-gate-route"
import { AUDIT_TRAIL_KINDS, AUDIT_TRAIL_MAX_Q, type AuditTrailKind } from "@/lib/ui-data/yuanzhan/audit-trail"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

const noStoreHeaders = { "Cache-Control": "private, no-store, max-age=0" }

type ErrorCode = "unauthenticated" | "no_seat" | "owner_only" | "source_not_database" | "invalid_input" | "audit_trail_failed"

function errorResponse(status: number, code: ErrorCode, error: string) {
  return NextResponse.json({ error, code }, { status, headers: noStoreHeaders })
}

/**
 * 稽核紀錄（新版介面第 37 輪 G-18）。只有 GET；紀錄不能刪、不能改，這條路也不會長出寫入。
 *
 * - 負責人：設定 › 組織設定 › 稽核紀錄整頁（kind／who／col／q／before）。
 * - 成員：只有物件檢查器的「紀錄」分頁 —— 一定要帶 ref（集合:列），而且只回自己做的改動。
 *   不帶 ref 的成員請求一律 403（整頁只有負責人，前端藏入口不算數）。
 * 前後值的遮蔽（私人只給代號、金額只給負責人、被拒那筆目前的值只給負責人）在服務層做完才出去。
 */
export const GET = withViewerGate(async function GET(request: NextRequest) {
  try {
    const user = await requireUser()
    const seat = resolveYuanzhanSeat(user.email)
    if (!seat) return errorResponse(403, "no_seat", "這個帳號沒有營運工作台席位。")
    if (readOperatingDataSource() !== "database") {
      return errorResponse(403, "source_not_database", "這個環境的營運工作台是預覽模式，沒有稽核紀錄。")
    }
    const params = request.nextUrl.searchParams
    const owner = seat.role === "owner"
    const ref = params.get("ref") || ""
    if (ref && (ref.length > 320 || ref.indexOf(":") <= 0)) return errorResponse(400, "invalid_input", "列代號格式不正確。")
    if (!owner && !ref) return errorResponse(403, "owner_only", "稽核紀錄整頁只有負責人看得到；你可以在自己物件的「紀錄」分頁看自己的改動。")

    const kind = (params.get("kind") || "all") as AuditTrailKind
    if (!AUDIT_TRAIL_KINDS.includes(kind)) return errorResponse(400, "invalid_input", "篩選不正確。")
    const q = (params.get("q") || "").trim()
    if (q.length > AUDIT_TRAIL_MAX_Q) return errorResponse(400, "invalid_input", "搜尋字太長。")
    const who = (params.get("who") || "").trim().slice(0, 40)
    const col = (params.get("col") || "").trim().slice(0, 64)
    const beforeRaw = params.get("before")
    const before = beforeRaw ? new Date(beforeRaw) : null
    if (before && Number.isNaN(before.getTime())) return errorResponse(400, "invalid_input", "游標格式不正確。")

    const result = await listAuditTrail(
      { profileId: user.id, actorKey: seat.actor, owner },
      { kind, q: q || undefined, who: who || undefined, col: col || undefined, ref: ref || undefined, before, autosave: params.get("autosave") === "1" },
    )
    return gateJson("audit.trail", result, { headers: noStoreHeaders })
  } catch (error) {
    if (error instanceof Error && error.message === "Unauthorized") return errorResponse(401, "unauthenticated", "請先登入。")
    console.error("[api/company/operating/audit/trail] GET failed:", error)
    return errorResponse(500, "audit_trail_failed", "稽核紀錄讀取失敗。")
  }
})
