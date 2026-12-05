import { NextResponse, type NextRequest } from "next/server"

import { db } from "@/lib/db"
import {
  archiveCloudItem,
  cloudErrorStatus,
  createCloudFolder,
  finishCloudUpload,
  getCloudFileHistory,
  getProjectCloudView,
  moveCloudItem,
  renameCloudItem,
  startCloudUpload,
} from "@/lib/services/drive-cloud.service"
import { driveErrorResponse, noStoreHeaders, projectDriveAccess, resolveDriveMember } from "@/lib/services/drive-route-actor"
import { canEditProjectFiles, canSeeConfidential, canViewProject } from "@/lib/services/project-member-access"
import { driveOrganizerForConnection } from "@/lib/services/drive-reorg.service"
import { resolveWorkbenchRowId } from "@/lib/services/operating-commands.service"
import { createR2VaultStore } from "@/lib/storage/r2-vault-store"
import type { DriveApi, DriveOrganizerApi } from "@/lib/drive/drive-api"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 300

/**
 * 專案頁的雲端資料夾 BFF（RES-047，UI-088 提案 C）。Owner 與 Lily 席位。
 *
 *   GET  ?projectId=                 這個專案的雲端資料夾樹與檔案
 *   GET  ?projectId=&fileId=         一個檔案的備份與處理紀錄
 *   POST { action, projectId, … }    create_folder｜rename｜move｜archive｜upload_start｜upload_finish
 *
 * projectId 可以是工作台編號（PRJ-…），伺服器換成主鍵。範圍一律伺服器算；不在範圍裡的 id 回 404。
 * 參與（PROJ-03）：沒參與這個專案回 403；「檢視」只能看、不能整理；機密檔只給負責人與帶領人。
 * 對客戶共用資料夾的寫入要帶 confirmShared: true，否則回 409 needs_shared_confirmation。
 */

const projectKey = (value: string | null) => (value ? resolveWorkbenchRowId("projects", value) : "")

function fail(error: unknown) {
  const known = cloudErrorStatus(error)
  if (known) return driveErrorResponse(known.status, known.code, known.message)
  console.error("[drive/cloud]", error instanceof Error ? error.message : error)
  return driveErrorResponse(500, "server_error", "處理失敗，請再試一次。")
}

async function organizer(workspaceId: string) {
  const connection = await db.driveConnection.findUnique({ where: { workspaceId } })
  if (!connection || connection.status !== "active") return null
  return driveOrganizerForConnection(connection) as DriveOrganizerApi & DriveApi
}

export async function GET(request: NextRequest) {
  const actor = await resolveDriveMember()
  if (actor instanceof NextResponse) return actor
  const projectId = projectKey(request.nextUrl.searchParams.get("projectId"))
  if (!projectId) return driveErrorResponse(400, "invalid", "缺少 projectId。")
  try {
    const level = await projectDriveAccess(actor, projectId)
    if (!canViewProject(level)) return driveErrorResponse(403, "not_participant", "你沒有參與這個專案，看不到它的雲端資料夾。")
    const includeConfidential = canSeeConfidential(level)
    const fileId = request.nextUrl.searchParams.get("fileId")
    const body = fileId
      ? { events: await getCloudFileHistory({ workspaceId: actor.workspaceId, projectId, fileId, includeConfidential }) }
      : { ...(await getProjectCloudView({ workspaceId: actor.workspaceId, projectId, includeConfidential })), access: level }
    return NextResponse.json(body, { headers: noStoreHeaders })
  } catch (error) {
    return fail(error)
  }
}

export async function POST(request: NextRequest) {
  const actor = await resolveDriveMember()
  if (actor instanceof NextResponse) return actor
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body || typeof body !== "object") return driveErrorResponse(400, "invalid", "請求格式不對。")
  if ("workspaceId" in body) return driveErrorResponse(400, "workspace_id_not_accepted", "workspaceId 由伺服器解析，不接受前端指定。")
  const str = (key: string) => (typeof body[key] === "string" ? (body[key] as string) : "")
  const projectId = projectKey(str("projectId"))
  if (!projectId) return driveErrorResponse(400, "invalid", "缺少 projectId。")
  const level = await projectDriveAccess(actor, projectId).catch(() => "none" as const)
  if (!canEditProjectFiles(level)) {
    return driveErrorResponse(403, "not_participant", level === "view" ? "你在這個專案只能檢視，不能整理檔案。" : "你沒有參與這個專案，不能整理它的雲端資料夾。")
  }
  const api = await organizer(actor.workspaceId)
  if (!api) return driveErrorResponse(409, "drive_not_connected", "公司雲端沒有連線。")
  const ctx = { workspaceId: actor.workspaceId, projectId, seat: actor.seat, api, confirmShared: body.confirmShared === true }
  try {
    switch (str("action")) {
      case "create_folder":
        return NextResponse.json(await createCloudFolder({ ...ctx, parentId: str("parentId"), name: str("name") }), { headers: noStoreHeaders })
      case "rename":
        return NextResponse.json(await renameCloudItem({ ...ctx, id: str("id"), name: str("name") }), { headers: noStoreHeaders })
      case "move":
        return NextResponse.json(await moveCloudItem({ ...ctx, id: str("id"), targetId: str("targetId") }), { headers: noStoreHeaders })
      case "archive":
        return NextResponse.json(await archiveCloudItem({ ...ctx, id: str("id") }), { headers: noStoreHeaders })
      case "upload_start": {
        const origin = request.headers.get("origin") ?? request.nextUrl.origin
        const size = typeof body.size === "number" ? body.size : Number(body.size)
        return NextResponse.json(await startCloudUpload({ ...ctx, folderId: str("folderId"), name: str("name"), mimeType: str("mimeType"), size, origin }), { headers: noStoreHeaders })
      }
      case "upload_finish":
        return NextResponse.json(await finishCloudUpload({ ...ctx, fileId: str("fileId"), store: createR2VaultStore() }), { headers: noStoreHeaders })
      default:
        return driveErrorResponse(400, "invalid", "不認得的動作。")
    }
  } catch (error) {
    return fail(error)
  }
}
