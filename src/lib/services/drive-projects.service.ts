import "server-only"

import { db } from "@/lib/db"
import { proposeProjectLinks, type LinkProposal } from "@/lib/drive/drive-project-match"
import { classifySensitivity, type Sensitivity } from "@/lib/drive/drive-sensitivity"

/**
 * RES-043 GD-2：雲端檔案的機密等級，與系統專案 ↔ 雲端資料夾的對應提案。
 *
 * 這一層**不改任何人看得到什麼**：雲端檔案仍然只有 Owner 席位讀得到（GD-1 的 space personal）。
 * 依專案權限與機密等級開放給成員是 GD-2b，要等畫面與 Owner 核准。
 */

/* ------------------------------------------------------------------ */
/* 機密等級                                                             */
/* ------------------------------------------------------------------ */

/**
 * 依資料夾路徑與檔名重新判斷每個雲端檔案的等級。人工改過的（sensitivitySource = human）不動。
 * 只寫有變的列；apply = false 時只回報會怎麼改。
 */
export async function applySensitivityRules(input: { workspaceId: string; apply: boolean }) {
  const [folders, assets] = await Promise.all([
    db.driveFolder.findMany({
      where: { workspaceId: input.workspaceId },
      select: { driveFolderId: true, driveParentId: true, name: true },
    }),
    db.operatingAsset.findMany({
      where: { workspaceId: input.workspaceId, origin: "drive", deletedAt: null },
      select: { id: true, displayName: true, originalName: true, driveParentId: true, sensitivity: true, sensitivitySource: true, sensitivityReason: true },
    }),
  ])
  const byId = new Map(folders.map((folder) => [folder.driveFolderId, folder]))
  const pathCache = new Map<string, string[]>()
  const pathOf = (folderId: string | null): string[] => {
    if (!folderId) return []
    const cached = pathCache.get(folderId)
    if (cached) return cached
    const names: string[] = []
    let current = byId.get(folderId)
    let guard = 0
    while (current && guard < 30) {
      names.unshift(current.name)
      current = current.driveParentId ? byId.get(current.driveParentId) : undefined
      guard += 1
    }
    pathCache.set(folderId, names)
    return names
  }

  const counts: Record<Sensitivity, number> = { general: 0, internal: 0, confidential: 0 }
  const changes: { id: string; name: string; from: string | null; to: Sensitivity; reason: string }[] = []
  let human = 0
  for (const asset of assets) {
    if (asset.sensitivitySource === "human") {
      human += 1
      if (asset.sensitivity) counts[asset.sensitivity as Sensitivity] += 1
      continue
    }
    // 用原始檔名判斷：AI 改名之後，規則仍然看得到檔案本來叫什麼。
    const verdict = classifySensitivity({ folderNames: pathOf(asset.driveParentId), fileName: asset.originalName ?? asset.displayName })
    counts[verdict.level] += 1
    if (asset.sensitivity !== verdict.level || asset.sensitivityReason !== verdict.reason || asset.sensitivitySource !== "rule") {
      changes.push({ id: asset.id, name: asset.displayName, from: asset.sensitivity, to: verdict.level, reason: verdict.reason })
    }
  }

  if (input.apply) {
    for (const change of changes) {
      await db.operatingAsset.update({
        where: { id: change.id },
        data: { sensitivity: change.to, sensitivitySource: "rule", sensitivityReason: change.reason },
      })
    }
  }
  return { total: assets.length, counts, human, changed: changes.length, changes }
}

/* ------------------------------------------------------------------ */
/* 專案 ↔ 雲端資料夾                                                    */
/* ------------------------------------------------------------------ */

export async function computeProjectLinkProposals(input: { workspaceId: string }) {
  const connection = await db.driveConnection.findUnique({
    where: { workspaceId: input.workspaceId },
    select: { rootFolderId: true },
  })
  if (!connection) throw new Error("drive_not_connected")
  const [folders, projects, existing] = await Promise.all([
    db.driveFolder.findMany({
      where: { workspaceId: input.workspaceId, removedAt: null },
      select: { driveFolderId: true, driveParentId: true, name: true },
    }),
    db.project.findMany({
      where: { workspaceId: input.workspaceId },
      select: { id: true, name: true, clientName: true, legacyFolderNo: true, lifecycleStage: true },
    }),
    db.projectDriveLink.findMany({
      where: { workspaceId: input.workspaceId },
      select: { projectId: true, driveFolderId: true, status: true },
    }),
  ])
  const result = proposeProjectLinks({
    rootFolderId: connection.rootFolderId,
    folders: folders.map((folder) => ({ driveFolderId: folder.driveFolderId, parentId: folder.driveParentId, name: folder.name })),
    projects: projects.map((project) => ({
      id: project.id,
      name: project.name,
      clientName: project.clientName,
      legacyFolderNo: project.legacyFolderNo,
      closed: project.lifecycleStage === "CLOSED",
    })),
  })
  const known = new Set(existing.map((link) => `${link.projectId}:${link.driveFolderId}`))
  const fresh = result.proposals.filter((proposal) => !known.has(`${proposal.projectId}:${proposal.driveFolderId}`))
  const names = {
    project: new Map(projects.map((project) => [project.id, project.name])),
    folder: new Map(folders.map((folder) => [folder.driveFolderId, folder.name])),
  }
  return { ...result, fresh, existing: existing.length, names }
}

/** 把新的比對結果寫成 PROPOSED。已經有的（不論提案、確認或拒絕過）一律不動。 */
export async function saveProjectLinkProposals(input: { workspaceId: string; proposals: LinkProposal[] }) {
  if (input.proposals.length === 0) return 0
  const result = await db.projectDriveLink.createMany({
    data: input.proposals.map((proposal) => ({
      workspaceId: input.workspaceId,
      projectId: proposal.projectId,
      driveFolderId: proposal.driveFolderId,
      role: proposal.role,
      score: proposal.score,
      reason: proposal.reason,
      status: "PROPOSED",
      source: "AUTO",
    })),
    skipDuplicates: true,
  })
  return result.count
}

export async function listProjectLinks(input: { workspaceId: string }) {
  const links = await db.projectDriveLink.findMany({
    where: { workspaceId: input.workspaceId },
    orderBy: [{ status: "asc" }, { createdAt: "asc" }],
    include: { project: { select: { name: true, legacyFolderNo: true } } },
  })
  const folders = await db.driveFolder.findMany({
    where: { workspaceId: input.workspaceId, driveFolderId: { in: links.map((link) => link.driveFolderId) } },
    select: { driveFolderId: true, name: true },
  })
  const folderName = new Map(folders.map((folder) => [folder.driveFolderId, folder.name]))
  return links.map((link) => ({
    id: link.id,
    status: link.status,
    role: link.role,
    score: link.score,
    reason: link.reason,
    project: link.project.name,
    legacyFolderNo: link.project.legacyFolderNo,
    folder: folderName.get(link.driveFolderId) ?? link.driveFolderId,
  }))
}

/** Owner 的決定：確認或拒絕一批提案。只動 PROPOSED 的列，已經決定過的不會被覆蓋。 */
export async function decideProjectLinks(input: {
  workspaceId: string
  ids: string[] | "all-proposed"
  decision: "CONFIRMED" | "REJECTED"
  decidedByProfileId: string | null
}) {
  const result = await db.projectDriveLink.updateMany({
    where: {
      workspaceId: input.workspaceId,
      status: "PROPOSED",
      ...(input.ids === "all-proposed" ? {} : { id: { in: input.ids } }),
    },
    data: { status: input.decision, decidedByProfileId: input.decidedByProfileId, decidedAt: new Date() },
  })
  return result.count
}

/**
 * Owner 手動指定一個對應（自動比對沒抓到、或要改）。直接是 CONFIRMED、來源 HUMAN。
 * 同一組專案＋資料夾已經有提案的話，改成 Owner 的決定。
 */
export async function addProjectLink(input: {
  workspaceId: string
  projectId: string
  driveFolderId: string
  role: "MAIN" | "LEGACY_WORKSPACE" | "CLIENT_SHARED" | "ARCHIVE"
  decidedByProfileId: string | null
}) {
  const [project, folder] = await Promise.all([
    db.project.findFirst({ where: { id: input.projectId, workspaceId: input.workspaceId }, select: { id: true } }),
    db.driveFolder.findFirst({ where: { workspaceId: input.workspaceId, driveFolderId: input.driveFolderId, removedAt: null }, select: { id: true } }),
  ])
  if (!project) throw new Error("project_not_in_workspace")
  if (!folder) throw new Error("folder_not_in_scope")
  const decided = { status: "CONFIRMED", source: "HUMAN", role: input.role, decidedByProfileId: input.decidedByProfileId, decidedAt: new Date(), reason: "Owner 手動指定" }
  return db.projectDriveLink.upsert({
    where: { projectId_driveFolderId: { projectId: input.projectId, driveFolderId: input.driveFolderId } },
    create: { workspaceId: input.workspaceId, projectId: input.projectId, driveFolderId: input.driveFolderId, ...decided },
    update: decided,
  })
}
