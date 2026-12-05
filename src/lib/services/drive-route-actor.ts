import "server-only"

import { NextResponse } from "next/server"

import { resolveYuanzhanSeat } from "@/lib/auth/yuanzhan-actor"
import { readOperatingDataSource } from "@/lib/config/operating-data-source"
import { requireUser } from "@/lib/services/auth.service"
import { OPERATING_WORKSPACE_SLUG } from "@/lib/services/operating-commands.service"
import { findOperatingWorkspaceId } from "@/lib/services/operating-store.service"

export const noStoreHeaders = { "Cache-Control": "private, no-store, max-age=0" }

export function driveErrorResponse(status: number, code: string, error: string) {
  return NextResponse.json({ error, code }, { status, headers: noStoreHeaders })
}

export type DriveOwnerActor = { profileId: string; workspaceId: string }

/**
 * 公司雲端連線只有 Owner 席位能操作（RES-043 §4.2、§11 Q2）。
 *
 * 跟上傳路由同一個入口順序：登入 → 席位 → 資料來源 → 工作區。工作區由伺服器解析，
 * 不吃前端參數 —— 它就是授權的範圍本身。
 */
export async function resolveDriveOwner(): Promise<DriveOwnerActor | NextResponse> {
  let user
  try {
    user = await requireUser()
  } catch {
    return driveErrorResponse(401, "unauthenticated", "請先登入。")
  }
  const seat = resolveYuanzhanSeat(user.email)
  if (!seat) return driveErrorResponse(403, "no_seat", "這個帳號沒有營運工作台席位。")
  if (seat.actor !== "yz") return driveErrorResponse(403, "owner_only", "只有 Owner 可以管理公司雲端連線。")
  if (readOperatingDataSource() !== "database") {
    return driveErrorResponse(403, "source_not_database", "這個環境是預覽模式，不能連線公司雲端。")
  }
  const workspaceId = await findOperatingWorkspaceId(OPERATING_WORKSPACE_SLUG)
  if (!workspaceId) return driveErrorResponse(404, "no_workspace", "找不到營運工作區。")
  return { profileId: user.id, workspaceId }
}

export type DriveMemberActor = { profileId: string; workspaceId: string; seat: "yz" | "lily" }

/**
 * 專案頁的雲端資料夾（RES-047 D5）：Owner 與 Lily 兩個席位可以看與管理。
 * 入口順序與 resolveDriveOwner 相同；連線本身（授權、重新授權）仍然只有 Owner。
 */
export async function resolveDriveMember(): Promise<DriveMemberActor | NextResponse> {
  let user
  try {
    user = await requireUser()
  } catch {
    return driveErrorResponse(401, "unauthenticated", "請先登入。")
  }
  const seat = resolveYuanzhanSeat(user.email)
  if (!seat) return driveErrorResponse(403, "no_seat", "這個帳號沒有營運工作台席位。")
  if (seat.actor !== "yz" && seat.actor !== "lily") return driveErrorResponse(403, "not_allowed", "這個席位不能管理雲端資料夾。")
  if (readOperatingDataSource() !== "database") {
    return driveErrorResponse(403, "source_not_database", "這個環境是預覽模式，看不到公司雲端。")
  }
  const workspaceId = await findOperatingWorkspaceId(OPERATING_WORKSPACE_SLUG)
  if (!workspaceId) return driveErrorResponse(404, "no_workspace", "找不到營運工作區。")
  return { profileId: user.id, workspaceId, seat: seat.actor }
}
