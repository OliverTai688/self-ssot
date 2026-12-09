import "server-only"

import { ownAuthorWhere, peerMemberWhere } from "@/lib/auth/author-identity"
import { db } from "@/lib/db"
import {
  assetScopeViewer,
  assetVisibleAtLevel,
  financeProjectFolderSet,
  projectLevelForViewer,
  type AssetScopeViewer,
} from "@/lib/services/asset-project-access"
import { canSeeConfidential, canViewProject, type ProjectAccessLevel } from "@/lib/services/project-member-access"
import { canSeatReadAsset } from "@/lib/ui-data/yuanzhan/operating-assets"
import {
  LIBRARY_RESULT_MAX,
  escapeLike,
  toLibraryHits,
  type LibraryHit,
  type LibrarySearchRow,
} from "@/lib/ui-data/yuanzhan/library-search"

/**
 * 文件庫跨專案全文搜尋（P-05 · loop 第 11 輪）。
 *
 * 一條不可妥協的規則：**先過權限、再算結果**。資料庫先用 ILIKE 粗篩（顯示名稱、原始檔名、抽出文字），
 * 每一列再走與 store、下載、AI 換檔同一條規則：
 *   1. canSeatReadAsset —— 私人空間的檔只給作者；
 *   2. canSeeAsset（assetVisibleAtLevel）—— 掛在專案上的檔看參與等級，機密檔只給帶領人。
 * 沒過的列整列丟掉，片段、計數、檔名都只從過了的列產生；回應也不帶「另有 N 筆看不到」這類資訊。
 * 「最高敏感 · 不建索引」的資料夾本來就不會有 extractedText（project-drive.service 的 assertIndexingAllowed），
 * 所以內容搜不到；名稱仍照上面的規則判斷。
 */

/** 一頁幾筆；多取一筆判斷還有沒有下一頁。 */
const PAGE = LIBRARY_RESULT_MAX

export type LibrarySearchResult = { q: string; hits: LibraryHit[]; total: number; next: number | null }


/**
 * 權限條件直接進查詢（先篩再取），不是先取最新 N 筆再過濾 —— 否則別的專案較新的命中會把看得到的擠掉。
 * 與 canSeeAsset 同一條：私人空間只給作者；不屬於專案的非機密檔誰都看得到；掛在專案上的檔看參與等級
 * （自己上傳的非機密檔照給）；機密檔只給帶領人。負責人（full）不加條件。
 */
async function visibilityWhere(viewer: AssetScopeViewer, workspaceId: string) {
  if (viewer.full) return {}
  const seat = viewer.seatKey
  const projects = await db.project.findMany({ where: { workspaceId }, select: { id: true } })
  const view: string[] = []
  const lead: string[] = []
  for (const p of projects) {
    const level = await projectLevelForViewer(viewer, p.id)
    if (canViewProject(level)) view.push(p.id)
    if (canSeeConfidential(level)) lead.push(p.id)
  }
  const notConfidential = { OR: [{ sensitivity: null }, { sensitivity: { not: "confidential" } }] }
  // 第 26j 輪（Owner #85）：本人以上傳者的 Profile 為準（舊列退回席位）；負責人打開「看其他成員的…」時，
  // 其他成員上傳的非機密專案檔也算（查詢只是上限，下面第二道用 readsAsAuthor 逐列判）。
  const own = ownAuthorWhere({ profileId: viewer.profileId, seatKeys: seat ? [seat] : [] })
  const asAuthor = viewer.peer.length ? [...own, peerMemberWhere()] : own
  return {
    AND: [
      { OR: [{ space: "team" }, ...own] },
      {
        OR: [
          { projectId: null, ...notConfidential },
          ...(view.length ? [{ projectId: { in: view }, ...notConfidential }] : []),
          ...(lead.length ? [{ projectId: { in: lead } }] : []),
          ...asAuthor.map((who) => ({ projectId: { not: null }, ...who, ...notConfidential })),
        ],
      },
    ],
  }
}

export async function searchProjectLibrary(input: {
  workspaceId: string
  profileId: string
  q: string
  offset?: number
  viewer?: AssetScopeViewer
}): Promise<LibrarySearchResult> {
  const q = input.q
  const offset = Math.max(0, Math.min(5000, Math.floor(Number(input.offset) || 0)))
  if (!q) return { q, hits: [], total: 0, next: null }
  const viewer = input.viewer ?? (await assetScopeViewer(input.workspaceId, input.profileId))
  const seatKeys = viewer.seatKey ? [viewer.seatKey] : []
  const like = escapeLike(q)

  const rows = await db.operatingAsset.findMany({
    where: {
      workspaceId: input.workspaceId,
      status: "ready",
      deletedAt: null,
      AND: [
        await visibilityWhere(viewer, input.workspaceId),
        {
          OR: [
            { displayName: { contains: like, mode: "insensitive" } },
            { originalName: { contains: like, mode: "insensitive" } },
            { extractedText: { contains: like, mode: "insensitive" } },
          ],
        },
      ],
    },
    select: {
      workspaceId: true,
      refCode: true,
      displayName: true,
      originalName: true,
      extractedText: true,
      kind: true,
      projectId: true,
      folderId: true,
      origin: true,
      space: true,
      authorKey: true,
      authorProfileId: true,
      sensitivity: true,
      createdAt: true,
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: offset,
    take: PAGE + 1,
  })
  const more = rows.length > PAGE
  const page = rows.slice(0, PAGE)

  // 第二道：每一列再用同一條規則（canSeatReadAsset＋canSeeAsset）判一次；查詢條件寫錯也不會洩漏
  const levels = new Map<string, ProjectAccessLevel>()
  const levelOf = async (projectId: string) => {
    if (!levels.has(projectId)) levels.set(projectId, await projectLevelForViewer(viewer, projectId))
    return levels.get(projectId) as ProjectAccessLevel
  }
  const visible: (typeof page)[number][] = []
  // 財務類資料夾（26k · Owner #86）：與 store、下載同一條，「檢視」成員搜不到
  const financeFolders = viewer.full ? new Set<string>() : await financeProjectFolderSet(page.map((r) => r.folderId))
  for (const raw of page) {
    const row = { ...raw, financeFolder: !!raw.folderId && financeFolders.has(raw.folderId) }
    if (!canSeatReadAsset(row, { workspaceId: input.workspaceId, seatKeys, profileId: viewer.profileId })) continue
    const level: ProjectAccessLevel = viewer.full ? "owner" : row.projectId ? await levelOf(row.projectId) : "none"
    if (!assetVisibleAtLevel(row, level, viewer)) continue
    visible.push(row)
  }

  // 專案主鍵 → 工作台代號（PRJ-…），與 store 的 assets.projectId 同一個值
  const projectIds = [...new Set(visible.map((r) => r.projectId).filter((x): x is string => !!x))]
  const refs = projectIds.length
    ? await db.operatingProjectProfile.findMany({ where: { projectId: { in: projectIds } }, select: { projectId: true, workbenchRef: true } })
    : []
  const refById = new Map(refs.map((r) => [r.projectId, r.workbenchRef ?? ""]))

  const mapped: LibrarySearchRow[] = visible.map((r) => ({
    refCode: r.refCode,
    displayName: r.displayName,
    originalName: r.originalName,
    extractedText: r.extractedText,
    kind: r.kind,
    projectRef: r.projectId ? (refById.get(r.projectId) ?? "") : "",
    folderId: r.folderId,
    origin: r.origin,
    createdAt: r.createdAt,
  }))
  const hits = toLibraryHits(mapped, q, PAGE)
  return { q, hits, total: hits.length, next: more ? offset + PAGE : null }
}
