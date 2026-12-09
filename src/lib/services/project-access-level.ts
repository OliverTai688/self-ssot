import "server-only"

import type { Prisma } from "@prisma/client"

import { db } from "@/lib/db"
import { normalizeMemberAccess, participatingTaskWhere, projectAccessLevel, type ProjectAccessLevel } from "@/lib/services/project-member-access"

/**
 * 一個人在一個專案的參與等級，從資料庫讀（第 26l 輪 · Owner #90：伺服器各處同一個函式）。
 *
 * 之前寫入守門（operating-commands 的 projectAccess）、雲端資料夾與專案硬碟（drive-route-actor 的 projectDriveAccess）、
 * 下載授權與 AI 換檔（asset-project-access 的 projectLevelForViewer）各查一次、各寫一次「帶領人／明確設定／有自己負責的工作」。
 * 規則本身是 project-member-access.ts 的 projectAccessLevel；這裡只負責把三個輸入從資料庫讀出來，三處都呼叫它：
 *   - 帶領人：Project.ownerId 是這個人的 Profile（不是比工作台身分）。
 *   - 明確設定：memberAccess[這個人的工作台身分]。第 26l 輪起每位成員有自己的工作台身分，所以設給 A 不會帶到 B。
 *   - 有自己負責的工作：participatingTaskWhere（任務 ownerKey＝這個人的工作台身分）。
 * 讀取端（store 的 memberProjectLevels）用同一份 projectAccessLevel、同樣三個輸入（p.owner 由 ownerId 對回工作台身分），結果一致。
 *
 * strict：下載授權那一條的收緊（專案要在這個工作區、而且有工作台編號，對不到＝none）；寫入與雲端資料夾沿用原本較寬的判斷
 * （專案沒有工作區欄位時不擋——同一批命令裡剛建的專案還沒有工作台編號）。
 */
export type ProjectLevelViewer = {
  workspaceId: string
  profileId: string
  /** 工作台身分；沒有席位的帳號只能靠「帶領人」這一條 */
  seatKey: string | null
  /** 負責人（或可切換身分的共用帳號）：一律 owner */
  owner: boolean
}

type LevelClient = { project: Pick<Prisma.TransactionClient["project"], "findUnique">; projectTask: Pick<Prisma.TransactionClient["projectTask"], "findFirst"> }

export async function loadProjectAccessLevel(
  viewer: ProjectLevelViewer,
  projectId: string,
  options: { strict?: boolean; client?: LevelClient } = {},
): Promise<ProjectAccessLevel> {
  if (viewer.owner) return "owner"
  const client = options.client ?? db
  const project = await client.project.findUnique({
    where: { id: projectId },
    select: { ownerId: true, workspaceId: true, operatingProfile: { select: { memberAccess: true, workbenchRef: true } } },
  })
  if (!project) return "none"
  if (options.strict) {
    if (project.workspaceId !== viewer.workspaceId || !project.operatingProfile?.workbenchRef) return "none"
  } else if (project.workspaceId && project.workspaceId !== viewer.workspaceId) {
    return "none"
  }
  const lead = project.ownerId === viewer.profileId
  const explicit = viewer.seatKey ? normalizeMemberAccess(project.operatingProfile?.memberAccess)[viewer.seatKey] ?? null : null
  const hasTask =
    !lead && !explicit && !!viewer.seatKey &&
    !!(await client.projectTask.findFirst({ where: participatingTaskWhere(projectId, viewer.seatKey), select: { id: true } }))
  return projectAccessLevel({ isOwner: false, lead, hasTask, explicit })
}
