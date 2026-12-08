import "server-only"

import { NextResponse } from "next/server"

import { resolveYuanzhanSeat } from "@/lib/auth/yuanzhan-actor"
import { readOperatingDataSource } from "@/lib/config/operating-data-source"
import { requireUser } from "@/lib/services/auth.service"
import { OPERATING_WORKSPACE_SLUG } from "@/lib/services/operating-commands.service"
import { findOperatingWorkspaceId } from "@/lib/services/operating-store.service"
import { canEditProjectFiles, normalizeMemberAccess, participatingTaskWhere, projectAccessLevel, type ProjectAccessLevel } from "@/lib/services/project-member-access"
import { db } from "@/lib/db"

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

/**
 * 這個席位在這個專案的雲端資料夾能做什麼（Owner 2026-12-05 決定，PROJ-03）。
 * 規則與寫入守門、讀取過濾同一條（project-member-access.ts）：負責人全部；帶領人全部；
 * 負責人在專案頁「成員」設定的照設定；沒設定但有自己負責的工作＝可以整理；其餘看不到。
 */
export async function projectDriveAccess(actor: DriveMemberActor, projectId: string): Promise<ProjectAccessLevel> {
  if (actor.seat === "yz") return "owner"
  const project = await db.project.findUnique({
    where: { id: projectId },
    select: { ownerId: true, workspaceId: true, operatingProfile: { select: { memberAccess: true } } },
  })
  if (!project || (project.workspaceId && project.workspaceId !== actor.workspaceId)) return "none"
  const lead = project.ownerId === actor.profileId
  const explicit = normalizeMemberAccess(project.operatingProfile?.memberAccess)[actor.seat] ?? null
  const hasTask =
    !lead && !explicit && !!(await db.projectTask.findFirst({ where: participatingTaskWhere(projectId, actor.seat), select: { id: true } }))
  return projectAccessLevel({ isOwner: false, lead, hasTask, explicit })
}

/**
 * 上傳到專案硬碟（drive/uploads 的 POST，第 26c 輪）：capability 的 drive:write 之外，席位在這個專案也要
 * 「可以整理」——負責人、帶領人、負責人設成「編輯」的人、沒設定但有自己負責的工作（PROJ-03）。
 * 與畫面上決定要不要畫上傳位（會議四件套、檔案分頁）的 pmCanLinkTo 同一條；只能檢視的人不能上傳。
 */
export async function canUploadToProjectDrive(actor: DriveMemberActor, projectId: string): Promise<boolean> {
  return (await projectUploadDenial(actor, projectId)) === null
}

/** 同上，被拒時回一般說法（不帶專案名稱）：沒參與／只能檢視分開講；可以上傳回 null。 */
export async function projectUploadDenial(actor: DriveMemberActor, projectId: string): Promise<string | null> {
  const level = await projectDriveAccess(actor, projectId)
  if (canEditProjectFiles(level)) return null
  return level === "view" ? "你在這個專案只能檢視，不能上傳檔案。" : "你沒有參與這個專案，不能上傳檔案。"
}
