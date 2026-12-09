import { NextResponse, type NextRequest } from "next/server"

import { db } from "@/lib/db"
import {
  archiveCloudItem,
  cloudErrorStatus,
  createCloudFolder,
  finishCloudUpload,
  getCloudFileHistory,
  getCloudFilePreview,
  getProjectCloudView,
  moveCloudItem,
  renameCloudItem,
  setCloudFinanceLock,
  setCloudSensitivity,
  startCloudUpload,
  unarchiveCloudItem,
} from "@/lib/services/drive-cloud.service"
import { createDownloadUrl } from "@/lib/storage/presigned-url"
import { getObjectBytes } from "@/lib/storage/object-get"
import { driveErrorResponse, noStoreHeaders, projectDriveAccess, resolveDriveMember } from "@/lib/services/drive-route-actor"
import { canEditProjectFiles, canSeeAsset, canSeeConfidential, canViewProject } from "@/lib/services/project-member-access"
import { driveOrganizerForConnection } from "@/lib/services/drive-reorg.service"
import { resolveWorkbenchRowId } from "@/lib/services/operating-commands.service"
import { createR2VaultStore } from "@/lib/storage/r2-vault-store"
import type { DriveApi, DriveOrganizerApi } from "@/lib/drive/drive-api"
import { gateJson, withViewerGate } from "@/lib/services/viewer-gate-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 300

/**
 * 專案頁的雲端資料夾 BFF（RES-047，UI-088 提案 C）。Owner 與 Lily 席位。
 *
 *   GET  ?projectId=                 這個專案的雲端資料夾樹與檔案
 *   GET  ?projectId=&fileId=         一個檔案的備份與處理紀錄
 *   GET  ?projectId=&fileId=&preview=1     在系統內預覽（R2 備份：短效簽名網址或抽出的內文；沒備份回 cloud_only）
 *   GET  ?projectId=&fileId=&download=1    R2 備份的附件下載網址
 *   POST { action, projectId, … }    create_folder｜rename｜move｜archive｜unarchive｜set_sensitivity｜set_finance｜upload_start｜upload_finish
 *
 * 26k（Owner #86）：財務類資料夾（名稱或明確標記；含底下子資料夾、`_封存`）裡的檔，「檢視」成員列表、紀錄、預覽、下載
 * 都當作不存在；set_finance { id, mark: true|false|null } 只給負責人與帶領人，改名／搬出拿掉財務類也只給他們。
 *
 * 第 10 輪（P-11／P-12）：unarchive＝從 _封存 搬回原本的資料夾；set_sensitivity 只給看得到機密檔的人
 * （負責人、帶領人）；預覽與讀取同一條範圍與機密規則，網址 5 分鐘失效、每次看才簽。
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

export const GET = withViewerGate(async function GET(request: NextRequest) {
  const actor = await resolveDriveMember()
  if (actor instanceof NextResponse) return actor
  const projectId = projectKey(request.nextUrl.searchParams.get("projectId"))
  if (!projectId) return driveErrorResponse(400, "invalid", "缺少 projectId。")
  try {
    const level = await projectDriveAccess(actor, projectId)
    if (!canViewProject(level)) return driveErrorResponse(403, "not_participant", "你沒有參與這個專案，看不到它的雲端資料夾。")
    // 檔案可見性只有一套（project-member-access.ts 的 canSeeAsset，熱修 round-10b）：雲端檔都掛在這個專案上、
    // 沒有上傳者欄（isAuthor=false）；看不看得到機密檔＝canSeeAsset 對一個機密檔的判斷。列表、紀錄、預覽、下載同一條。
    const includeConfidential = canSeeAsset({ full: level === "owner", projectBound: true, level, confidential: true, isAuthor: false })
    // 財務類資料夾（報價、合約、預算；26k · Owner #86）：與 canSeeAsset 的 financeFolder 同一條，「檢視」看不到
    const includeFinance = canSeeAsset({ full: level === "owner", projectBound: true, level, confidential: false, isAuthor: false, financeFolder: true })
    const fileId = request.nextUrl.searchParams.get("fileId")
    const preview = request.nextUrl.searchParams.get("preview") === "1"
    const download = request.nextUrl.searchParams.get("download") === "1"
    if (fileId && (preview || download)) {
      const out = await getCloudFilePreview({
        workspaceId: actor.workspaceId,
        projectId,
        fileId,
        includeConfidential,
        includeFinance,
        download,
        // 讀取一律帶上限（object-get.ts）；R2 只在真的要讀或簽網址時才建立連線。
        read: (bucket, key, maxBytes) => getObjectBytes(bucket, key, maxBytes),
        sign: (bucket, key, downloadName) => createDownloadUrl(bucket, key, downloadName ? { downloadName } : undefined),
      })
      return gateJson("drive", out, { headers: noStoreHeaders })
    }
    const body = fileId
      ? { events: await getCloudFileHistory({ workspaceId: actor.workspaceId, projectId, fileId, includeConfidential, includeFinance }) }
      : { ...(await getProjectCloudView({ workspaceId: actor.workspaceId, projectId, includeConfidential, includeFinance })), access: level }
    return gateJson("drive", body, { headers: noStoreHeaders })
  } catch (error) {
    return fail(error)
  }
})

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
  // 財務類標記（26k · Owner #86）：只改登記簿、不碰 Google，所以不必等雲端連線；只給負責人與帶領人
  if (str("action") === "set_finance") {
    if (!canSeeConfidential(level)) return driveErrorResponse(403, "not_allowed", "只有負責人或這個專案的帶領人可以改財務類標記。")
    const mark = body.mark === true ? true : body.mark === false ? false : null
    try {
      return NextResponse.json(await setCloudFinanceLock({ workspaceId: actor.workspaceId, projectId, seat: actor.seat, id: str("id"), mark }), { headers: noStoreHeaders })
    } catch (error) {
      return fail(error)
    }
  }
  const api = await organizer(actor.workspaceId)
  if (!api) return driveErrorResponse(409, "drive_not_connected", "公司雲端沒有連線。")
  // 拿掉財務類標記（改名、搬出）只有負責人與帶領人（canSeeConfidential）
  const ctx = { workspaceId: actor.workspaceId, projectId, seat: actor.seat, api, confirmShared: body.confirmShared === true, canUnlockFinance: canSeeConfidential(level) }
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
      case "unarchive":
        return NextResponse.json(await unarchiveCloudItem({ ...ctx, id: str("id") }), { headers: noStoreHeaders })
      case "set_sensitivity":
        // 等級只給看得到機密檔的人改（負責人、帶領人）；可以整理的參與者也不行。
        if (!canSeeConfidential(level)) return driveErrorResponse(403, "not_allowed", "只有負責人或這個專案的帶領人可以改等級。")
        return NextResponse.json(await setCloudSensitivity({ ...ctx, id: str("id"), level: str("level") }), { headers: noStoreHeaders })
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
