import "server-only"

import { NextResponse } from "next/server"

import { isOwnAuthor } from "@/lib/auth/author-identity"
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
  return projectWriteDenial(actor, projectId, "上傳檔案")
}

/**
 * 專案硬碟的任何寫入（第 26f 輪）：上傳、完成或取消上傳、建資料夾、改名、搬移、改可見性、刪除、歸檔。
 * 同一條「可以整理」（canEditProjectFiles）；被拒的說法不帶專案名稱、不分辨專案存不存在（不存在＝沒參與）。
 * verb 只是句尾的動作（「上傳檔案」「整理專案硬碟」…）。
 */
export async function projectWriteDenial(actor: DriveMemberActor, projectId: string, verb: string): Promise<string | null> {
  return denialFor(await projectDriveAccess(actor, projectId), verb)
}

function denialFor(level: ProjectAccessLevel, verb: string): string | null {
  if (canEditProjectFiles(level)) return null
  return level === "view" ? "你在這個專案只能檢視，不能" + verb + "。" : "你沒有參與這個專案，不能" + verb + "。"
}

/**
 * 啟用專案硬碟（drive POST action:bootstrap，第 26f 輪補）：只給負責人與這個專案的帶領人（畫面上的啟用鈕同一條）。
 * 沒參與／只能檢視沿用同一句；可以整理但不是帶領人的另回一句。
 */
export async function bootstrapDenial(actor: DriveMemberActor, projectId: string): Promise<string | null> {
  const level = await projectDriveAccess(actor, projectId)
  const denied = denialFor(level, "整理專案硬碟")
  if (denied) return denied
  return level === "owner" || level === "lead" ? null : "只有負責人或專案帶領人可以啟用專案硬碟。"
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * 只帶資料夾代號的寫入（drive 的 PATCH：rename／move／visibility／delete／file）：先找資料夾所屬的專案，
 * 再走同一條 projectWriteDenial。負責人直接放行（找不到的資料夾交給服務層回 404）；
 * 其他人找不到資料夾（不存在、已刪、代號不合法）一律回「沒參與」——不讓資料夾代號變成存在性查詢。
 */
export async function folderWriteDenial(actor: DriveMemberActor, folderId: string, verb: string): Promise<string | null> {
  if (actor.seat === "yz") return null
  const folder = UUID.test(folderId)
    ? await db.projectFolder.findFirst({ where: { id: folderId, deletedAt: null }, select: { projectId: true } })
    : null
  if (!folder) return denialFor("none", verb)
  return projectWriteDenial(actor, folder.projectId, verb)
}

/**
 * 完成（finalize）或標失敗（outcome:failed）一筆專案硬碟的上傳（第 26f 輪）：
 *   1. 這個專案要「可以整理」（與發起上傳同一條）；
 *   2. 只有發起這次上傳的席位（authorKey，第 26f 輪起上傳時寫入）、負責人、專案帶領人能動它——
 *      可以整理的其他成員不能把別人上傳中的檔標成失敗。沒有 authorKey 的舊列只給負責人與帶領人。
 * 找不到這一列時放行給服務層（它會回 404；能走到這裡的人本來就看得到這個專案的檔案）。
 */
export async function uploadSettleDenial(actor: DriveMemberActor, projectId: string, assetId: string): Promise<string | null> {
  const level = await projectDriveAccess(actor, projectId)
  const denied = denialFor(level, "上傳檔案")
  if (denied) return denied
  if (level === "owner" || level === "lead") return null
  if (!UUID.test(assetId)) return null
  const asset = await db.operatingAsset.findFirst({ where: { id: assetId, projectId }, select: { authorKey: true, authorProfileId: true } })
  if (!asset) return null
  // 第 26j 輪（Owner #85）：本人以發起上傳的 Profile 為準；舊列（沒有 Profile）退回席位
  return asset.authorKey && isOwnAuthor(asset, { profileId: actor.profileId, seatKeys: [actor.seat] }) ? null : "只有發起這次上傳的人或專案帶領人可以完成或取消它。"
}
