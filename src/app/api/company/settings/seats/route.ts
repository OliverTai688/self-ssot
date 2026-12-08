import { NextResponse, type NextRequest } from "next/server"

import { requireUser } from "@/lib/services/auth.service"
import {
  SeatManagementError,
  addMemberSeat,
  canManageSeats,
  listOrgChanges,
  listSeatViews,
  setSeatPeerAccess,
  setSeatStatus,
} from "@/lib/services/yuanzhan-seat.service"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

const noStoreHeaders = { "Cache-Control": "private, no-store, max-age=0" }

function errorResponse(status: number, code: string, error: string) {
  return NextResponse.json({ error, code }, { status, headers: noStoreHeaders })
}

function failure(error: unknown, label: string) {
  if (error instanceof SeatManagementError) return errorResponse(error.status, error.code, error.message)
  if (error instanceof Error && error.message === "Unauthorized") return errorResponse(401, "unauthenticated", "請先登入。")
  console.error(`[api/company/settings/seats] ${label} failed:`, error)
  return errorResponse(500, "seats_route_failed", "成員與席位暫時讀寫不了。")
}

/**
 * 成員與席位 BFF（PLN-077 第 32 輪，G-09）。
 *
 * 只有負責人席位能讀寫：席位表上有同事的 email 與最近登入。成員、共用帳號、
 * 沒有席位的人一律 403 —— 畫面不出現入口只是體驗，擋人的是這裡與 service 層。
 */
export async function GET() {
  try {
    const user = await requireUser()
    if (!(await canManageSeats(user))) return errorResponse(403, "not_owner", "成員與席位只有負責人可以查看。")
    const [seats, changes] = await Promise.all([listSeatViews(), listOrgChanges()])
    return NextResponse.json({ seats, changes }, { headers: noStoreHeaders })
  } catch (error) {
    return failure(error, "GET")
  }
}

/**
 * { op: "add", email, displayName }            新增成員（第一版只能新增成員）
 * { op: "disable" | "restore", seatId, confirmShared? }   停用／恢復（資料保留）
 * { op: "access", seatId, peerAccess: ["receipts"|"uploads"] }   成員看不看得到其他成員的收據與收件／上傳的檔（第 26j 輪）
 */
export async function POST(request: NextRequest) {
  try {
    const user = await requireUser()
    let body: Record<string, unknown>
    try {
      const parsed = (await request.json()) as unknown
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object")
      body = parsed as Record<string, unknown>
    } catch {
      return errorResponse(400, "invalid_input", "請傳 JSON：{ op, ... }。")
    }

    let seat
    if (body.op === "add") {
      seat = await addMemberSeat(user, body)
    } else if (body.op === "disable" || body.op === "restore") {
      seat = await setSeatStatus(user, {
        seatId: body.seatId,
        status: body.op === "disable" ? "DISABLED" : "ACTIVE",
        confirmShared: body.confirmShared,
      })
    } else if (body.op === "access") {
      seat = await setSeatPeerAccess(user, { seatId: body.seatId, peerAccess: body.peerAccess })
    } else {
      // 先驗身分再回報 op 錯誤：非負責人不該從錯誤訊息裡學到這支 API 接受哪些操作。
      if (!(await canManageSeats(user))) return errorResponse(403, "not_owner", "成員與席位只有負責人可以修改。")
      return errorResponse(400, "invalid_input", "op 只能是 add、disable、restore、access。")
    }

    const [seats, changes] = await Promise.all([listSeatViews(), listOrgChanges()])
    return NextResponse.json({ seat, seats, changes }, { headers: noStoreHeaders })
  } catch (error) {
    return failure(error, "POST")
  }
}
