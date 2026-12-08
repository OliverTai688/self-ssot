import "server-only"

import { type PeerAccessKind, readsAsAuthor } from "@/lib/auth/author-identity"
import { getYuanzhanSeats } from "@/lib/auth/yuanzhan-actor"
import { db } from "@/lib/db"
import {
  canSeeAsset,
  canSeeProjectFinance,
  isReceiptAsset,
  participatingTaskWhere,
  normalizeMemberAccess,
  projectAccessLevel,
  type ProjectAccessLevel,
} from "@/lib/services/project-member-access"

/**
 * 檔案物件的專案範圍（熱修 round-10b B3）：用 objectKey 或參考碼直接取檔的路徑
 * （下載簽網址、專案硬碟下載、AI 附件換檔）跟成員的 store 同一條規則
 * （operating-store-scope.ts 的 memberCanSeeAsset）：
 *
 *   - 負責人或可切換身分的共用帳號：全部。
 *   - 掛在專案上的檔：這個專案的參與等級（projectAccessLevel）不是 none 才看得到；
 *     自己上傳的非機密檔照給。機密檔（sensitivity=confidential）只給帶領人（canSeeConfidential）。
 *   - 不屬於任何專案的檔：不在這裡擋（space／作者那一條由 canSeatReadAsset 管），但機密檔只給負責人。
 *
 * 先前 store 把全部專案的 objectKey 送進成員瀏覽器，所以「要先知道 key」不算保護，這一層每次都查。
 */

export type AssetScopeViewer = {
  workspaceId: string
  profileId: string
  /** 席位代號；沒有席位的帳號只能靠「專案帶領人」這一條 */
  seatKey: string | null
  full: boolean
  /** 負責人替這位成員打開的「看其他成員的…」（第 26j 輪 · Owner #85）。只放寬讀取。 */
  peer: PeerAccessKind[]
}

/** 由登入的 Profile 推出席位與是否拿完整資料（與 loadOperatingStoreWithPrivacy 的 viewerScope 同一條）。 */
export async function assetScopeViewer(workspaceId: string, profileId: string): Promise<AssetScopeViewer> {
  const profile = await db.profile.findUnique({ where: { id: profileId }, select: { email: true } })
  const email = profile?.email?.trim().toLowerCase() ?? ""
  const seat = email ? getYuanzhanSeats().find((s) => s.email === email) ?? null : null
  return {
    workspaceId,
    profileId,
    seatKey: seat?.actor ?? null,
    full: !!seat && (seat.role === "owner" || seat.canSwitchActor),
    peer: seat?.peerAccess ?? [],
  }
}

/**
 * 席位代號推出檢視者（AI 附件換檔只有席位與 profileId）。同一個工作台身分可能有好幾位成員，
 * 從代號推不出是哪一位，所以「看其他成員的…」在這裡一律不給（第 26j 輪：失效即收緊；AI 讀不到別的成員的檔）。
 */
export function assetScopeViewerFromSeat(workspaceId: string, profileId: string, seatKey: string): AssetScopeViewer {
  const seat = getYuanzhanSeats().find((s) => s.actor === seatKey) ?? null
  return { workspaceId, profileId, seatKey: seat?.actor ?? null, full: !!seat && (seat.role === "owner" || seat.canSwitchActor), peer: [] }
}

export async function projectLevelForViewer(viewer: AssetScopeViewer, projectId: string): Promise<ProjectAccessLevel> {
  const project = await db.project.findUnique({
    where: { id: projectId },
    select: { ownerId: true, workspaceId: true, operatingProfile: { select: { memberAccess: true, workbenchRef: true } } },
  })
  // 與 store 同一條：對不到這個工作區裡、有工作台編號的專案 ＝ none（失效即收緊）
  if (!project || project.workspaceId !== viewer.workspaceId || !project.operatingProfile?.workbenchRef) return "none"
  const lead = project.ownerId === viewer.profileId
  const explicit = viewer.seatKey ? normalizeMemberAccess(project.operatingProfile.memberAccess)[viewer.seatKey] ?? null : null
  const hasTask =
    !lead && !explicit && !!viewer.seatKey &&
    !!(await db.projectTask.findFirst({ where: participatingTaskWhere(projectId, viewer.seatKey), select: { id: true } }))
  return projectAccessLevel({ isOwner: false, lead, hasTask, explicit })
}

type ScopedAsset = { projectId: string | null; sensitivity: string | null; authorKey: string | null; authorProfileId?: string | null; origin?: string | null }

/** 給 author-identity 的檢視者形狀。 */
export function viewerAuthor(viewer: AssetScopeViewer) {
  return { profileId: viewer.profileId, seatKeys: viewer.seatKey ? [viewer.seatKey] : [], peer: viewer.peer }
}

/** 已知這個專案的參與等級時的判斷（同一個專案的多個檔只查一次等級）。規則本身在 canSeeAsset。 */
export function assetVisibleAtLevel(asset: ScopedAsset, level: ProjectAccessLevel, viewer: AssetScopeViewer): boolean {
  return canSeeAsset({
    full: viewer.full,
    projectBound: !!asset.projectId,
    level,
    confidential: asset.sensitivity === "confidential",
    // 第 26j 輪：本人以上傳者的 Profile 為準（舊列退回席位）；負責人打開的「看其他成員的…」只在讀取時算本人
    isAuthor: readsAsAuthor(asset, viewerAuthor(viewer), isReceiptAsset(asset) ? "receipts" : "uploads"),
    receipt: isReceiptAsset(asset),
  })
}

/** 這個檢視者在專案範圍上讀不讀得到這個檔。space／作者的條件另由 canSeatReadAsset 判斷。 */
export async function canReadAssetInProjectScope(asset: ScopedAsset, viewer: AssetScopeViewer): Promise<boolean> {
  if (viewer.full) return true
  const level = asset.projectId ? await projectLevelForViewer(viewer, asset.projectId) : "none"
  return assetVisibleAtLevel(asset, level, viewer)
}

/**
 * 交易附件（舊路徑）與交易憑證：成員只拿得到看得到金額的專案的交易（canSeeProjectFinance；「檢視」成員不算，
 * 26h · Owner #84），公司層級的交易不給（與 store 的 txns 過濾同一條）。projectRef 是工作台編號。
 */
export async function canReadTxnInScope(projectRef: string | null, viewer: AssetScopeViewer): Promise<boolean> {
  if (viewer.full) return true
  if (!projectRef) return false
  const profile = await db.operatingProjectProfile.findFirst({
    where: { workbenchRef: projectRef, project: { workspaceId: viewer.workspaceId } },
    select: { projectId: true },
  })
  if (!profile) return false
  return canSeeProjectFinance(await projectLevelForViewer(viewer, profile.projectId))
}
