import "server-only"

import { db } from "@/lib/db"
import { projectLevelForViewer, type AssetScopeViewer } from "@/lib/services/asset-project-access"
import { canSeeAsset, isFinanceCloudFolder } from "@/lib/services/project-member-access"

/**
 * 雲端檔（origin = "drive"）的專案範圍（第 18 輪驗證 B1）。
 *
 * 雲端檔的 project_id 是 null —— 它屬於哪個專案，要看它所在的資料夾落在哪個專案「已確認對應」的雲端範圍裡
 * （與 drive-cloud.service.ts 的 loadCloudScope 同一個定義）。所以不能走 canReadAssetInProjectScope 的
 * 「不屬於任何專案就照給」那一支：
 *
 *   - 找到所屬專案 → 每個專案用 projectLevelForViewer 算參與等級，交給 canSeeAsset（projectBound=true、機密照算）。
 *     任何一個專案看得到就算看得到。
 *   - 不在任何專案範圍裡的雲端檔 → 只有拿完整資料的人（負責人）看得到。
 *
 * 這一層只會更嚴：呼叫端（attachments.ts）仍先跑 canSeatReadAsset 與熱修的 canReadAssetInProjectScope。
 */

const MAX_DEPTH = 30

type ChainRow = { id: string; name: string; financeLock: boolean | null }

/** 這個資料夾往上的每一層（含自己），附名稱與財務類標記（26k）。 */
async function ancestorRows(workspaceId: string, folderId: string): Promise<ChainRow[]> {
  const out: ChainRow[] = []
  let cur: string | null = folderId
  for (let i = 0; cur && i < MAX_DEPTH && !out.some((r) => r.id === cur); i++) {
    const row: { driveParentId: string | null; name: string; financeLock: boolean | null } | null = await db.driveFolder.findFirst({ where: { workspaceId, driveFolderId: cur, removedAt: null }, select: { driveParentId: true, name: true, financeLock: true } })
    out.push({ id: cur, name: row?.name ?? "", financeLock: row?.financeLock ?? null })
    cur = row?.driveParentId ?? null
  }
  return out
}

async function ancestors(workspaceId: string, folderId: string): Promise<string[]> {
  return (await ancestorRows(workspaceId, folderId)).map((r) => r.id)
}

/**
 * 從檔案所在資料夾往上到這個專案的雲端資料夾（root，含）之間，有沒有任何一層是財務類（26k · Owner #86；
 * 與 drive-cloud.service 的 cloudFinanceIds 同一條：root 不看名稱、`_封存` 算）。
 */
function chainIsFinance(chain: ChainRow[], rootId: string): boolean {
  const end = chain.findIndex((r) => r.id === rootId)
  const rows = end < 0 ? chain : chain.slice(0, end + 1)
  return rows.some((r) => isFinanceCloudFolder(r, { root: r.id === rootId }))
}

/** 這個雲端資料夾屬於哪些專案（已確認對應的範圍）。 */
export async function projectsOfDriveFolder(workspaceId: string, folderId: string | null): Promise<string[]> {
  if (!folderId) return []
  const chain = await ancestors(workspaceId, folderId)
  const links = await db.projectDriveLink.findMany({ where: { workspaceId, status: "CONFIRMED", driveFolderId: { in: chain } }, select: { projectId: true } })
  return [...new Set(links.map((l) => l.projectId))]
}

type DriveAsset = { origin: string; driveParentId: string | null; sensitivity: string | null; authorKey: string | null }

/** 這個檢視者讀不讀得到這個雲端檔（依所在資料夾歸屬的專案判定）。不是雲端檔一律 true（交給既有的判定）。 */
export async function canReadDriveAsset(asset: DriveAsset, viewer: AssetScopeViewer): Promise<boolean> {
  if (asset.origin !== "drive") return true
  if (viewer.full) return true
  if (!asset.driveParentId) return false
  const chain = await ancestorRows(viewer.workspaceId, asset.driveParentId)
  const links = await db.projectDriveLink.findMany({ where: { workspaceId: viewer.workspaceId, status: "CONFIRMED", driveFolderId: { in: chain.map((r) => r.id) } }, select: { projectId: true, driveFolderId: true } })
  if (!links.length) return false
  for (const link of links) {
    const level = await projectLevelForViewer(viewer, link.projectId)
    const ok = canSeeAsset({
      full: false,
      projectBound: true,
      level,
      confidential: asset.sensitivity === "confidential",
      // 雲端檔沒有上傳者這一層（與 drive/cloud 路由同一條：isAuthor=false）
      isAuthor: false,
      financeFolder: chainIsFinance(chain, link.driveFolderId),
    })
    if (ok) return true
  }
  return false
}
