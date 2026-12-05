import "server-only"

import { openSecret } from "@/lib/crypto/secret-box"
import { db } from "@/lib/db"
import { createGoogleDriveApi, DriveApiError, type DriveOrganizerApi } from "@/lib/drive/drive-api"
import {
  accessLoss,
  compileReorg,
  maskPrincipal,
  parentPath,
  splitPath,
  type AccessEntry,
  type ReorgActionKind,
  type ReorgPlan,
} from "@/lib/drive/drive-reorg"
import { copyIsCurrent } from "@/lib/services/drive-naming.service"
import { acquireSyncLease, readDriveConfig, releaseSyncLease } from "@/lib/services/drive-vault.service"

/**
 * RES-043 GD-4：雲端重組。一批動作分三段：
 *
 * 1. `createReorgBatch`：把核准的計畫編譯成 `drive_actions`（planned）。不碰雲端。
 * 2. `checkReorgBatch`（試跑）：逐一向雲端確認，**只讀**。
 *    - 東西還在原位
 *    - 這個帳號搬得動
 *    - R2 有目前版本的副本
 *    - 搬完原本看得到的人還看得到
 *    - 機密檔要 Owner 另外點頭
 *    結果寫回每一列的狀態。
 * 3. `applyReorgBatch`：先重跑一次試跑，再依序執行狀態是 ready 的動作，每一步寫回結果。
 *    任何一步失敗就停。執行時佔住同步租約，排程同步不會同時跑。
 *
 * `undoReorgBatch` 把做過的搬移反向搬回去。建立的資料夾不刪（永遠不刪），只是留著。
 */

export function driveOrganizerForConnection(connection: { encryptedRefreshToken: string }, config = readDriveConfig()): DriveOrganizerApi {
  return createGoogleDriveApi({
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    refreshToken: openSecret(connection.encryptedRefreshToken, config.tokenKey),
  })
}

async function connectionFor(workspaceId: string) {
  const connection = await db.driveConnection.findUnique({ where: { workspaceId } })
  if (!connection) throw new Error("drive_not_connected")
  return connection
}

/* ------------------------------------------------------------------ */
/* 1. 編譯                                                              */
/* ------------------------------------------------------------------ */

export async function createReorgBatch(input: { workspaceId: string; batchId: string; plan: ReorgPlan }) {
  if (await db.driveAction.count({ where: { batchId: input.batchId } })) throw new Error("batch_exists")
  const [folders, files] = await Promise.all([
    db.driveFolder.findMany({ where: { workspaceId: input.workspaceId, removedAt: null }, select: { driveFolderId: true, driveParentId: true, name: true } }),
    db.operatingAsset.findMany({
      where: { workspaceId: input.workspaceId, origin: "drive", deletedAt: null, driveRemovedAt: null, driveFileId: { not: null } },
      select: { driveFileId: true, driveParentId: true, displayName: true },
    }),
  ])
  const { actions, errors } = compileReorg({
    plan: input.plan,
    folders: folders.map((f) => ({ id: f.driveFolderId, parentId: f.driveParentId, name: f.name })),
    files: files.map((f) => ({ fileId: f.driveFileId as string, parentId: f.driveParentId, name: f.displayName })),
  })
  if (errors.length > 0) throw new Error("plan_invalid\n" + errors.join("\n"))
  await db.driveAction.createMany({
    data: actions.map((action) => ({ workspaceId: input.workspaceId, batchId: input.batchId, ...action })),
  })
  return summarizeReorgBatch({ workspaceId: input.workspaceId, batchId: input.batchId })
}

/* ------------------------------------------------------------------ */
/* 2. 試跑                                                              */
/* ------------------------------------------------------------------ */

type ActionRow = Awaited<ReturnType<typeof loadActions>>[number]

function loadActions(workspaceId: string, batchId: string) {
  return db.driveAction.findMany({ where: { workspaceId, batchId }, orderBy: { seq: "asc" } })
}

const listNames = (names: string[]) => names.slice(0, 3).join("、") + (names.length > 3 ? ` 等 ${names.length} 個` : "")

export async function checkReorgBatch(input: {
  workspaceId: string
  batchId: string
  api: DriveOrganizerApi
  includeConfidential?: boolean
  /** Owner 破例：這些雲端檔案 ID 沒有 R2 副本也可以搬（例如超過匯出上限的大型 Google 文件）。 */
  acceptNoCopy?: string[]
  log?: (line: string) => void
}) {
  const log = input.log ?? (() => {})
  const acceptNoCopy = new Set(input.acceptNoCopy ?? [])
  const connection = await connectionFor(input.workspaceId)
  const actions = await loadActions(input.workspaceId, input.batchId)
  if (actions.length === 0) throw new Error("batch_not_found")

  // 路徑 → 雲端 ID：根、已經建好的、雲端上本來就有同名的。
  const pathId = new Map<string, string>([["", connection.rootFolderId]])
  for (const action of actions) {
    if (action.status === "done" && action.targetId && action.kind !== "move_file") pathId.set(action.toPath, action.targetId)
  }
  const nearestExisting = (path: string): string => {
    let current = path
    while (current && !pathId.has(current)) current = parentPath(current)
    return pathId.get(current) ?? connection.rootFolderId
  }

  const permissionCache = new Map<string, AccessEntry[] | null>()
  const permissionsOf = async (folderId: string): Promise<AccessEntry[] | null> => {
    if (!permissionCache.has(folderId)) {
      try {
        permissionCache.set(folderId, await input.api.listPermissions(folderId))
      } catch (error) {
        log(`! 讀不到權限 ${folderId}: ${error instanceof DriveApiError ? error.reason : String(error)}`)
        permissionCache.set(folderId, null)
      }
    }
    return permissionCache.get(folderId) ?? null
  }

  // R2 覆蓋與機密等級，用登記簿判斷（排程每 10 分鐘更新）。
  const [folders, assets] = await Promise.all([
    db.driveFolder.findMany({ where: { workspaceId: input.workspaceId, removedAt: null }, select: { driveFolderId: true, driveParentId: true } }),
    db.operatingAsset.findMany({
      where: { workspaceId: input.workspaceId, origin: "drive", deletedAt: null, driveRemovedAt: null },
      select: {
        driveFileId: true,
        displayName: true,
        driveParentId: true,
        driveVersion: true,
        sensitivity: true,
        versions: { orderBy: { seq: "desc" }, take: 1, select: { status: true, driveVersion: true, driveMd5: true } },
      },
    }),
  ])
  const childFolders = new Map<string, string[]>()
  for (const folder of folders) {
    if (!folder.driveParentId) continue
    childFolders.set(folder.driveParentId, [...(childFolders.get(folder.driveParentId) ?? []), folder.driveFolderId])
  }
  const assetsIn = new Map<string, typeof assets>()
  for (const asset of assets) {
    if (!asset.driveParentId) continue
    assetsIn.set(asset.driveParentId, [...(assetsIn.get(asset.driveParentId) ?? []), asset])
  }
  const subtreeAssets = (folderId: string): typeof assets => [
    ...(assetsIn.get(folderId) ?? []),
    ...(childFolders.get(folderId) ?? []).flatMap(subtreeAssets),
  ]
  const assetById = new Map(assets.map((asset) => [asset.driveFileId, asset]))

  const losses = new Map<string, { from: string; to: string | null; actions: number }>()
  const results: { id: string; status: string; checkNote: string | null }[] = []

  for (const action of actions) {
    if (action.status === "done" || action.status === "undone") continue
    if (action.kind === "create_folder") {
      let note = "新建"
      const parentId = pathId.get(parentPath(action.toPath))
      if (parentId) {
        const existing = await input.api.findChildFolder(parentId, action.newName ?? "")
        if (existing) {
          pathId.set(action.toPath, existing)
          note = "雲端已有同名資料夾，沿用"
        }
      }
      results.push({ id: action.id, status: "ready", checkNote: note })
      continue
    }

    const blocked: string[] = []
    const access = action.targetId ? await input.api.getAccess(action.targetId) : null
    if (!access || access.trashed) blocked.push("雲端找不到")
    else {
      if (action.fromParentId && !access.parents.includes(action.fromParentId)) blocked.push("位置在規劃後變了，要重新規劃")
      if (!access.canMove) blocked.push(access.ownedByMe ? "這個帳號不能搬" : "不是團隊帳號擁有的，搬不動（請轉擁有權或建捷徑）")
      if (action.newName && !access.canRename) blocked.push("不能改名")
    }

    const involved = action.kind === "move_file" ? [assetById.get(action.targetId ?? "")].filter((a) => a !== undefined) : subtreeAssets(action.targetId ?? "")
    const missing = involved.filter((asset) => asset.versions[0]?.status !== "ok")
    const noCopy = missing.filter((asset) => !acceptNoCopy.has(asset.driveFileId ?? ""))
    const excused = missing.filter((asset) => acceptNoCopy.has(asset.driveFileId ?? ""))
    const stale = involved.filter((asset) => {
      const latest = asset.versions[0]
      if (latest?.status !== "ok") return false
      const live = action.kind === "move_file" && access && asset === involved[0] ? access : null
      return !copyIsCurrent(latest, asset.driveVersion, live)
    })
    if (noCopy.length) blocked.push(`R2 沒有副本：${listNames(noCopy.map((a) => a.displayName))}`)
    if (stale.length) blocked.push(`R2 還沒追上最新版（等下一輪同步）：${listNames(stale.map((a) => a.displayName))}`)

    const newParentPath = action.kind === "move_file" ? action.toPath : parentPath(action.toPath)
    if (action.fromParentId) {
      const [before, after] = await Promise.all([permissionsOf(action.fromParentId), permissionsOf(nearestExisting(newParentPath))])
      if (!before || !after) blocked.push("讀不到權限，無法確認搬完誰還看得到")
      else {
        const lost = accessLoss(before, after)
        for (const item of lost) {
          const label = maskPrincipal(item.key)
          const current = losses.get(label) ?? { from: item.from, to: item.to, actions: 0 }
          current.actions += 1
          losses.set(label, current)
        }
        if (lost.length) blocked.push(`搬完會失去權限：${lost.map((item) => `${maskPrincipal(item.key)}（${item.from}→${item.to ?? "無"}）`).join("、")}`)
      }
    }

    const confidential = involved.filter((asset) => asset.sensitivity === "confidential")
    let status = "ready"
    let note: string | null = null
    if (blocked.length) {
      status = "blocked"
      note = blocked.join("；")
    } else if (confidential.length && !input.includeConfidential) {
      status = "needs_owner"
      note = `含機密檔，要 Owner 點頭：${listNames(confidential.map((a) => a.displayName))}`
    } else if (confidential.length) {
      note = `含機密檔（Owner 已核准）：${listNames(confidential.map((a) => a.displayName))}`
    }
    if (status !== "blocked" && excused.length) {
      note = [note, `沒有 R2 副本，Owner 破例照搬：${listNames(excused.map((a) => a.displayName))}`].filter(Boolean).join("；")
    }
    results.push({ id: action.id, status, checkNote: note })
  }

  const checkedAt = new Date()
  for (const result of results) {
    await db.driveAction.update({ where: { id: result.id }, data: { status: result.status, checkNote: result.checkNote, checkedAt } })
  }
  const summary = await summarizeReorgBatch({ workspaceId: input.workspaceId, batchId: input.batchId })
  return { ...summary, accessLoss: [...losses.entries()].map(([principal, value]) => ({ principal, ...value })) }
}

/* ------------------------------------------------------------------ */
/* 3. 執行                                                              */
/* ------------------------------------------------------------------ */

const LEASE_MS = 45 * 60 * 1000

async function withLease<T>(workspaceId: string, run: () => Promise<T>): Promise<T> {
  const connection = await connectionFor(workspaceId)
  if (!(await acquireSyncLease(connection.id, LEASE_MS))) throw new Error("sync_in_progress")
  try {
    return await run()
  } finally {
    await releaseSyncLease(connection.id)
  }
}

export async function applyReorgBatch(input: {
  workspaceId: string
  batchId: string
  api: DriveOrganizerApi
  kinds?: ReorgActionKind[]
  includeConfidential?: boolean
  acceptNoCopy?: string[]
  log?: (line: string) => void
}) {
  const log = input.log ?? (() => {})
  return withLease(input.workspaceId, async () => {
    // 執行前一定重跑試跑：規劃之後雲端可能又變了。
    await checkReorgBatch(input)
    const connection = await connectionFor(input.workspaceId)
    const actions = await loadActions(input.workspaceId, input.batchId)
    const pathId = new Map<string, string>([["", connection.rootFolderId]])
    for (const action of actions) {
      if (action.status === "done" && action.targetId && action.kind !== "move_file") pathId.set(action.toPath, action.targetId)
    }

    let done = 0
    for (const action of actions) {
      if (input.kinds && !input.kinds.includes(action.kind as ReorgActionKind)) continue
      const allowed = action.status === "ready" || (input.includeConfidential && action.status === "needs_owner")
      if (!allowed) continue
      try {
        await runAction(input.workspaceId, input.api, action, pathId)
        done += 1
        log(`✓ ${action.seq} ${action.kind} → ${action.toPath}`)
      } catch (error) {
        const code = error instanceof DriveApiError ? `${error.status}_${error.reason}` : (error as Error)?.message ?? "unknown"
        await db.driveAction.update({ where: { id: action.id }, data: { status: "failed", error: code } })
        log(`✗ ${action.seq} ${action.kind} → ${action.toPath}: ${code}`)
        return { done, failedAt: action.seq, error: code, ...(await summarizeReorgBatch(input)) }
      }
    }
    return { done, failedAt: null, error: null, ...(await summarizeReorgBatch(input)) }
  })
}

async function runAction(workspaceId: string, api: DriveOrganizerApi, action: ActionRow, pathId: Map<string, string>) {
  const now = new Date()
  if (action.kind === "create_folder") {
    const parentId = pathId.get(parentPath(action.toPath))
    if (!parentId) throw new Error("parent_folder_missing")
    const name = action.newName ?? splitPath(action.toPath).at(-1) ?? ""
    const id = (await api.findChildFolder(parentId, name)) ?? (await api.createFolder(name, parentId)).id
    // 先登記，排程同步讀到搬進來的檔案時才認得這個資料夾在範圍內。
    await db.driveFolder.upsert({
      where: { workspaceId_driveFolderId: { workspaceId, driveFolderId: id } },
      create: { workspaceId, driveFolderId: id, driveParentId: parentId, name, lastSeenAt: now },
      update: { driveParentId: parentId, name, removedAt: null, lastSeenAt: now },
    })
    pathId.set(action.toPath, id)
    await db.driveAction.update({ where: { id: action.id }, data: { status: "done", targetId: id, toParentId: parentId, doneAt: now } })
    return
  }

  const toParentId = pathId.get(action.kind === "move_file" ? action.toPath : parentPath(action.toPath))
  if (!toParentId) throw new Error("target_folder_missing")
  if (!action.targetId || !action.fromParentId) throw new Error("action_incomplete")
  const access = await api.getAccess(action.targetId)
  if (!access || !access.parents.includes(action.fromParentId)) throw new Error("moved_since_check")
  await api.moveItem({ id: action.targetId, addParent: toParentId, removeParent: action.fromParentId, newName: action.newName })
  if (action.kind === "move_folder") {
    await db.driveFolder.updateMany({
      where: { workspaceId, driveFolderId: action.targetId },
      data: { driveParentId: toParentId, ...(action.newName ? { name: action.newName } : {}), lastSeenAt: now },
    })
    pathId.set(action.toPath, action.targetId)
  } else {
    await db.operatingAsset.updateMany({ where: { workspaceId, driveFileId: action.targetId }, data: { driveParentId: toParentId } })
  }
  await db.driveAction.update({ where: { id: action.id }, data: { status: "done", toParentId, doneAt: now, error: null } })
}

/* ------------------------------------------------------------------ */
/* 復原                                                                 */
/* ------------------------------------------------------------------ */

export async function undoReorgBatch(input: {
  workspaceId: string
  batchId: string
  api: DriveOrganizerApi
  seqs?: number[]
  log?: (line: string) => void
}) {
  const log = input.log ?? (() => {})
  return withLease(input.workspaceId, async () => {
    const actions = (await loadActions(input.workspaceId, input.batchId))
      .filter((a) => a.status === "done" && a.kind !== "create_folder" && (!input.seqs || input.seqs.includes(a.seq)))
      .reverse()
    let undone = 0
    for (const action of actions) {
      if (!action.targetId || !action.fromParentId || !action.toParentId) continue
      const access = await input.api.getAccess(action.targetId)
      if (!access || !access.parents.includes(action.toParentId)) {
        await db.driveAction.update({ where: { id: action.id }, data: { error: "moved_after_reorg" } })
        log(`✗ ${action.seq} 已經不在搬過去的位置，略過`)
        continue
      }
      await input.api.moveItem({
        id: action.targetId,
        addParent: action.fromParentId,
        removeParent: action.toParentId,
        newName: action.newName ? action.oldName : null,
      })
      const now = new Date()
      if (action.kind === "move_folder") {
        await db.driveFolder.updateMany({
          where: { workspaceId: input.workspaceId, driveFolderId: action.targetId },
          data: { driveParentId: action.fromParentId, ...(action.newName && action.oldName ? { name: action.oldName } : {}), lastSeenAt: now },
        })
      } else {
        await db.operatingAsset.updateMany({ where: { workspaceId: input.workspaceId, driveFileId: action.targetId }, data: { driveParentId: action.fromParentId } })
      }
      await db.driveAction.update({ where: { id: action.id }, data: { status: "undone", undoneAt: now } })
      undone += 1
      log(`↺ ${action.seq} ${action.oldName ?? action.targetId}`)
    }
    return { undone, ...(await summarizeReorgBatch(input)) }
  })
}

/* ------------------------------------------------------------------ */
/* 摘要                                                                 */
/* ------------------------------------------------------------------ */

export async function summarizeReorgBatch(input: { workspaceId: string; batchId: string }) {
  const actions = await loadActions(input.workspaceId, input.batchId)
  const byStatus: Record<string, number> = {}
  const byKind: Record<string, Record<string, number>> = {}
  let files = 0
  for (const action of actions) {
    byStatus[action.status] = (byStatus[action.status] ?? 0) + 1
    byKind[action.kind] ??= {}
    byKind[action.kind][action.status] = (byKind[action.kind][action.status] ?? 0) + 1
    files += action.fileCount
  }
  return {
    batchId: input.batchId,
    actions: actions.length,
    files,
    byStatus,
    byKind,
    attention: actions
      .filter((a) => a.status === "blocked" || a.status === "needs_owner" || a.status === "failed")
      .map((a) => ({ seq: a.seq, kind: a.kind, status: a.status, name: a.oldName ?? a.newName, toPath: a.toPath, files: a.fileCount, note: a.error ?? a.checkNote })),
  }
}
