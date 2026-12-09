import "server-only"

import { isOwnAuthor, type PeerAccessKind, readsAsAuthor } from "@/lib/auth/author-identity"
import { getYuanzhanSeats } from "@/lib/auth/yuanzhan-actor"
import { db } from "@/lib/db"
import { loadProjectAccessLevel } from "@/lib/services/project-access-level"
import {
  canSeeAsset,
  canSeeProjectFinance,
  isFinanceFolderKind,
  isReceiptAsset,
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
 * 由工作台身分推出檢視者（AI 附件換檔、共享對話遮名只有工作台身分與 profileId）。
 * 第 26l 輪（Owner #90）：每位成員有自己的工作台身分，從代號就找得到是哪一位成員，所以負責人替他打開的
 * 「看其他成員的…」在這裡也算——AI 讀得到、挑得到的檔與文件庫、下載同一條（AUT-011 §4）。
 * 找不到席位（停用、代號不認得）＝沒有權限可放寬（失效即收緊）。
 */
export function assetScopeViewerFromSeat(workspaceId: string, profileId: string, seatKey: string): AssetScopeViewer {
  const seats = getYuanzhanSeats().filter((s) => s.actor === seatKey)
  const seat = seats.find((s) => !s.canSwitchActor) ?? seats[0] ?? null
  return { workspaceId, profileId, seatKey: seat?.actor ?? null, full: !!seat && (seat.role === "owner" || seat.canSwitchActor), peer: seat?.peerAccess ?? [] }
}

export async function projectLevelForViewer(viewer: AssetScopeViewer, projectId: string): Promise<ProjectAccessLevel> {
  // 與 store 同一條：對不到這個工作區裡、有工作台編號的專案 ＝ none（失效即收緊）。第 26l 輪：與寫入守門、雲端資料夾同一個函式
  return loadProjectAccessLevel({ workspaceId: viewer.workspaceId, profileId: viewer.profileId, seatKey: viewer.seatKey, owner: false }, projectId, { strict: true })
}

type ScopedAsset = {
  projectId: string | null
  sensitivity: string | null
  authorKey: string | null
  authorProfileId?: string | null
  origin?: string | null
  /** 專案硬碟上的位置（26k · Owner #86：財務類資料夾）。canReadAssetInProjectScope 依它查資料庫。 */
  folderId?: string | null
  /** 已經算好「在不在財務類資料夾裡」（同步的 assetVisibleAtLevel 用；沒給＝不在）。 */
  financeFolder?: boolean
}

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
    // 金額那一層（歸進專案的收據、財務類資料夾）只認真正的上傳者，不吃 peer（26k · SEC4-PEER）
    isOwnAuthor: isOwnAuthor(asset, viewerAuthor(viewer)),
    receipt: isReceiptAsset(asset),
    financeFolder: asset.financeFolder === true,
  })
}

/**
 * 專案硬碟上的財務類資料夾（26k · Owner #86）：給的資料夾裡，哪些實際是財務類（自己的用途是合約／專案財務，
 * 或路徑上任何一層是）。路徑是具體化的 `/<rootId>/<id>/`，所以一次查完祖先；被軟刪的祖先照算（收緊不放寬）。
 *
 * **唯一的判斷函式**（安全複驗 SEC2）：store 的 finFolder、下載授權、清單與樹、搬檔（fileAssetIntoFolder）、
 * 搬資料夾（moveProjectFolder、commands 的 applyProjectFolder）、刪除、改用途都呼叫這一個，不各自讀資料夾樹。
 * 命令管線在交易裡呼叫時傳交易的 client（client），讀到同一個交易裡剛寫的列。
 */
export async function financeProjectFolderSet(
  folderIds: ReadonlyArray<string | null | undefined>,
  client: { projectFolder: Pick<typeof db.projectFolder, "findMany"> } = db,
): Promise<Set<string>> {
  const ids = [...new Set(folderIds.filter((x): x is string => !!x))]
  if (!ids.length) return new Set()
  // projectFolder 是自己管軟刪的表（不經 soft-delete 擴充的自動過濾）：已刪的列照樣讀得到，祖先照算
  const rows = await client.projectFolder.findMany({ where: { id: { in: ids } }, select: { id: true, path: true } })
  const chain = new Map(rows.map((r) => [r.id, r.path.split("/").filter(Boolean)]))
  const all = [...new Set([...chain.values()].flat())]
  const kinds = all.length ? await client.projectFolder.findMany({ where: { id: { in: all } }, select: { id: true, kind: true } }) : []
  const finance = new Set(kinds.filter((k) => isFinanceFolderKind(k.kind)).map((k) => k.id))
  const out = new Set<string>()
  for (const [id, path] of chain) if ([id, ...path].some((x) => finance.has(x))) out.add(id)
  return out
}

/** 這個檢視者在專案範圍上讀不讀得到這個檔。space／作者的條件另由 canSeatReadAsset 判斷。 */
export async function canReadAssetInProjectScope(asset: ScopedAsset, viewer: AssetScopeViewer): Promise<boolean> {
  if (viewer.full) return true
  const level = asset.projectId ? await projectLevelForViewer(viewer, asset.projectId) : "none"
  // 財務類資料夾（26k · Owner #86）：只有看不到金額的等級才需要查（看得到金額的人照給，不多一次查詢）
  const financeFolder =
    asset.financeFolder === true ||
    (!!asset.projectId && !!asset.folderId && !canSeeProjectFinance(level) && (await financeProjectFolderSet([asset.folderId])).has(asset.folderId))
  return assetVisibleAtLevel({ ...asset, financeFolder }, level, viewer)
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
