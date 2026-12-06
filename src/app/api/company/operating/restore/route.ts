import { NextResponse, type NextRequest } from "next/server"

import { resolveYuanzhanSeat } from "@/lib/auth/yuanzhan-actor"
import { readOperatingDataSource } from "@/lib/config/operating-data-source"
import { requireUser } from "@/lib/services/auth.service"
import {
  ForbiddenChangeError,
  PeriodClosedError,
  RestoreConflictError,
  RestoreNotFoundError,
  restoreOperatingRow,
} from "@/lib/services/operating-commands.service"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

const noStoreHeaders = { "Cache-Control": "private, no-store, max-age=0" }

type ErrorCode =
  | "unauthenticated"
  | "no_seat"
  | "source_not_database"
  | "invalid_input"
  | "not_found"
  | "forbidden"
  | "period_closed"
  | "conflict"
  | "restore_route_failed"

function errorResponse(status: number, code: ErrorCode, error: string) {
  return NextResponse.json({ error, code }, { status, headers: noStoreHeaders })
}

/**
 * 30 天內還原（第 40 輪 Owner #57，G-18）。畫面入口在設定 › 稽核紀錄（第 37 輪接）：
 * 刪除那一筆紀錄的 rowRefs（集合:代號）就是這裡的 collection／id。
 * 權限與刪除同一套守門（服務層重跑刪除分支），成員只能還原自己刪的。
 */
export async function POST(request: NextRequest) {
  try {
    const user = await requireUser()
    const seat = resolveYuanzhanSeat(user.email)
    if (!seat) return errorResponse(403, "no_seat", "這個帳號沒有營運工作台席位。")
    if (readOperatingDataSource() !== "database") {
      return errorResponse(403, "source_not_database", "這個環境的營運工作台是預覽模式，不接受寫入。")
    }

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const clientRef = body?.clientRef
    const collection = body?.collection
    const id = body?.id
    if (
      typeof clientRef !== "string" || clientRef.length === 0 || clientRef.length > 64 ||
      typeof collection !== "string" || collection.length === 0 || collection.length > 64 ||
      typeof id !== "string" || id.length === 0 || id.length > 300
    ) {
      return errorResponse(400, "invalid_input", "還原的格式不正確。")
    }

    const result = await restoreOperatingRow(user, seat, { clientRef, collection, id })
    return NextResponse.json(result, { headers: noStoreHeaders })
  } catch (error) {
    if (error instanceof Error && error.message === "Unauthorized") return errorResponse(401, "unauthenticated", "請先登入。")
    if (error instanceof RestoreNotFoundError) return errorResponse(404, "not_found", error.message)
    if (error instanceof RestoreConflictError) return errorResponse(409, "conflict", error.message)
    if (error instanceof PeriodClosedError) return errorResponse(409, "period_closed", error.message)
    if (error instanceof ForbiddenChangeError) return errorResponse(403, "forbidden", error.message)
    console.error("[api/company/operating/restore] POST failed:", error)
    return errorResponse(500, "restore_route_failed", "還原失敗。")
  }
}
