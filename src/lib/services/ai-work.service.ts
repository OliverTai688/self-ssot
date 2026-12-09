import "server-only"

import { getYuanzhanSeats } from "@/lib/auth/yuanzhan-actor"

import { db } from "@/lib/db"
import type { DriveToolClient, DriveToolFile } from "@/lib/ai/tool-library/toolsets/drive"
import { getProjectCloudView } from "@/lib/services/drive-cloud.service"
import { projectDriveAccess } from "@/lib/services/drive-route-actor"
import { resolveWorkbenchRowId } from "@/lib/services/operating-commands.service"
import { canSeeAsset, canSeeConfidential, canSeeProjectFinance, canViewProject } from "@/lib/services/project-member-access"

import { AiNotFoundError, AiStateError, monthCloseOf, ownedSession, toSessionView, UNSHAREABLE_AGENTS, visibleSession, type AiActor, type AiSessionView } from "./operating-ai.service"

/**
 * AI 工作模式（新版介面 A-02／A-03，PLN-077 第 18 輪）：對話連結一個專案雲端資料夾。
 *
 * 權限一律跟專案頁的雲端資料夾同一條（RES-047、PROJ-03）：
 *   - 只有能管雲端資料夾的席位（負責人、Lily）；其他席位當作沒有連結。
 *   - projectDriveAccess → 沒參與看不到；機密檔只給負責人與帶領人。
 *   - 資料夾必須在這個專案「已確認對應」的範圍裡（getProjectCloudView 只回範圍內的）。
 * 每一輪都重新算（成員被移出專案、檔案改成機密，下一則就讀不到），不信對話上存的那兩欄。
 *
 * 讀檔不在這裡：工具回 asset_ref 記號，送出前由 attachments.ts 依既有規則換成內容（權限、大小上限）。
 * 存回雲端也不在這裡：人在文件草稿上按「存到雲端」，走 /api/company/operating/drive/cloud 的上傳（客戶共用 409 確認）。
 */

type CloudView = Awaited<ReturnType<typeof getProjectCloudView>>

/** 有席位的人（負責人或成員）才看得到雲端資料夾。第 26l 輪：成員的工作台身分各自不同，從席位表查，不比固定代號。 */
function driveSeat(actor: AiActor): string | null {
  return getYuanzhanSeats().some((s) => s.actor === actor.seatKey && (s.role === "owner" || s.role === "member")) ? actor.seatKey : null
}

/** 這個人在這個專案的雲端資料夾（看不到回 null；不分「不存在」與「沒權限」）。 */
async function cloudFor(actor: AiActor, projectId: string): Promise<CloudView | null> {
  const seat = driveSeat(actor)
  if (!seat) return null
  const level = await projectDriveAccess({ profileId: actor.profileId, workspaceId: actor.workspaceId, seat }, projectId).catch(() => "none" as const)
  if (!canViewProject(level)) return null
  const view = await getProjectCloudView({ workspaceId: actor.workspaceId, projectId, includeConfidential: canSeeConfidential(level), includeFinance: canSeeProjectFinance(level) })
  // 與熱修同一條判定（canSeeAsset）：雲端檔都掛在這個專案上，機密檔只給帶領人以上；財務類資料夾的檔「檢視」看不到（26k · Owner #86）
  const finance = new Set(view.folders.filter((f) => f.finance).map((f) => f.id))
  return { ...view, files: view.files.filter((f) => canSeeAsset({ full: level === "owner", projectBound: true, level, confidential: f.sensitivity === "confidential", isAuthor: false, financeFolder: finance.has(f.folderId) })) }
}

/** 這個人現在還看不看得到這個專案的雲端資料夾（文件草稿、生成文件每一次都問這一條；與雲端工具同一套）。 */
export async function projectVisibleForDrive(actor: AiActor, projectId: string): Promise<boolean> {
  return (await cloudFor(actor, projectId)) !== null
}

/** 資料夾與它底下的資料夾。 */
function subtree(view: CloudView, folderId: string): Set<string> {
  const out = new Set<string>([folderId])
  let grew = true
  while (grew) {
    grew = false
    for (const f of view.folders) if (f.parentId && out.has(f.parentId) && !out.has(f.id)) (out.add(f.id), (grew = true))
  }
  return out
}

function pathOf(view: CloudView, folderId: string): string {
  const byId = new Map(view.folders.map((f) => [f.id, f]))
  const names: string[] = []
  for (let cur = byId.get(folderId); cur; cur = cur.parentId ? byId.get(cur.parentId) : undefined) names.unshift(cur.name)
  return names.join(" › ")
}

async function projectName(projectId: string): Promise<string> {
  return (await projectInfo(projectId)).name
}
async function projectInfo(projectId: string): Promise<{ name: string; ref: string | null }> {
  const p = await db.project.findUnique({ where: { id: projectId }, select: { name: true, operatingProfile: { select: { workbenchRef: true } } } })
  return { name: p?.name ?? "專案", ref: p?.operatingProfile?.workbenchRef ?? null }
}

export type WorkFolderView = {
  linked: boolean
  /** ref＝工作台編號（PRJ-…），換資料夾浮層用它對到畫面上的專案 */
  project: { id: string; name: string; ref: string | null } | null
  folder: { id: string; path: string; shared: boolean } | null
  /** 可以換過去的資料夾（只列看得到的）：連結的專案，或 ?projectId= 指定的專案 */
  folders: Array<{ id: string; parentId: string | null; name: string; shared: boolean; archive: boolean; files: number }>
  files: Array<DriveToolFile & { id: string; owner: string; sensitivity: string; read: boolean }>
  access: "ok" | "no_drive_seat" | "not_visible" | "not_linked"
}

/** 給畫面：連結的資料夾、檔案表（含「這次讀了沒」）、可以換的資料夾。 */
export async function workFolderView(actor: AiActor, sessionId: string, pickProject?: string): Promise<WorkFolderView> {
  const session = await visibleSession(actor, sessionId)
  const projectId = pickProject ? resolveWorkbenchRowId("projects", pickProject) : session.projectId
  const empty = (access: WorkFolderView["access"]): WorkFolderView => ({ linked: !!session.driveFolderId, project: null, folder: null, folders: [], files: [], access })
  if (!driveSeat(actor)) return empty("no_drive_seat")
  if (!projectId) return empty("not_linked")
  const view = await cloudFor(actor, projectId)
  if (!view) return empty("not_visible")
  const folders = view.folders.map((f) => ({ id: f.id, parentId: f.parentId, name: f.name, shared: f.shared, archive: f.archive, files: f.files }))
  const project = { id: projectId, ...(await projectInfo(projectId)) }
  const linkedHere = session.projectId === projectId && session.driveFolderId && view.folders.some((f) => f.id === session.driveFolderId)
  if (!linkedHere) return { linked: false, project, folder: null, folders, files: [], access: session.driveFolderId ? "ok" : "not_linked" }
  const folderId = session.driveFolderId as string
  const inside = subtree(view, folderId)
  // 「這次」＝真的讀了內容的檔案（read_drive_file／讀檔案這一步），只列出清單不算
  const rows = await db.operatingAiMessage.findMany({ where: { sessionId }, select: { steps: true } })
  const readNames = new Set<string>()
  for (const r of rows) {
    for (const st of Array.isArray(r.steps) ? (r.steps as Array<{ tool?: string; label?: string; failed?: boolean }>) : []) {
      const m = st && !st.failed && (st.tool === "read_drive_file" || st.tool === "read_file") ? String(st.label ?? "").match(/^讀(?:檔案)?「(.+)」$/) : null
      if (m) readNames.add(m[1])
    }
  }
  const names = new Map(view.folders.map((f) => [f.id, f.name]))
  return {
    linked: true,
    project,
    folder: { id: folderId, path: pathOf(view, folderId), shared: view.folders.find((f) => f.id === folderId)?.shared ?? false },
    folders,
    files: view.files
      .filter((f) => inside.has(f.folderId))
      .map((f) => ({
        id: f.id, ref: f.ref, name: f.name, original: f.original, kind: f.kind,
        modifiedAt: f.modifiedAt ? new Date(f.modifiedAt).toISOString() : null,
        folder: names.get(f.folderId) ?? "", owner: f.owner, sensitivity: f.sensitivity, read: readNames.has(f.name),
      })),
    access: "ok",
  }
}

/** 這一輪給雲端工具的 client；沒有連結、或這個人現在看不到，就沒有雲端工具。 */
export async function driveClientFor(actor: AiActor, session: { projectId: string | null; driveFolderId: string | null; mode: string | null }): Promise<DriveToolClient | null> {
  if (session.mode !== "work" || !session.projectId || !session.driveFolderId) return null
  const view = await cloudFor(actor, session.projectId)
  if (!view || !view.folders.some((f) => f.id === session.driveFolderId)) return null
  const inside = subtree(view, session.driveFolderId)
  const names = new Map(view.folders.map((f) => [f.id, f.name]))
  return {
    projectName: await projectName(session.projectId),
    folderPath: pathOf(view, session.driveFolderId),
    shared: view.folders.find((f) => f.id === session.driveFolderId)?.shared ?? false,
    files: view.files
      .filter((f) => inside.has(f.folderId))
      .map((f) => ({ ref: f.ref, name: f.name, original: f.original, kind: f.kind, modifiedAt: f.modifiedAt ? new Date(f.modifiedAt).toISOString().slice(0, 10) : null, folder: names.get(f.folderId) ?? "" })),
  }
}

/** 換模式／連結資料夾（只有建立者）。連結時檢查參與與範圍；換回聊天不清掉連結（再切回工作還在）。 */
export async function setWorkMode(
  actor: AiActor,
  sessionId: string,
  patch: { mode?: "chat" | "work"; projectId?: string; folderId?: string },
): Promise<AiSessionView> {
  const owned = await ownedSession(actor, sessionId)
  // 月結對話在金流繼續、金流對話不連雲端資料夾（A-13，安全驗證第 20 輪）：單筆與批次同一條，都不能移到工作或連結資料夾
  if ((patch.mode === "work" || patch.folderId || patch.projectId) && (monthCloseOf(owned) || UNSHAREABLE_AGENTS.has(owned.agent))) {
    throw new AiStateError(monthCloseOf(owned) ? "月結對話在金流繼續，不能移到工作。" : "金流對話不能移到工作、也不能連結雲端資料夾。")
  }
  const data: { mode?: string; projectId?: string; driveFolderId?: string } = {}
  if (patch.mode) data.mode = patch.mode
  if (patch.folderId || patch.projectId) {
    if (!patch.folderId || !patch.projectId) throw new AiStateError("要選專案與資料夾。")
    const projectId = resolveWorkbenchRowId("projects", patch.projectId)
    const view = await cloudFor(actor, projectId)
    // 看不到的專案與不在範圍裡的資料夾回同一句話（不透露它存在）
    if (!view || !view.folders.some((f) => f.id === patch.folderId)) throw new AiNotFoundError("找不到這個資料夾，或你沒有權限。")
    data.projectId = projectId
    data.driveFolderId = patch.folderId
    data.mode = "work"
  }
  const row = await db.operatingAiSession.update({ where: { id: sessionId }, data })
  return toSessionView(row, actor)
}
