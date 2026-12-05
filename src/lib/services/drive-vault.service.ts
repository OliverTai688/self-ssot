import "server-only"

import { randomUUID } from "node:crypto"

import type { Prisma } from "@prisma/client"

import { parseSecretBoxKey, openSecret, sealSecret } from "@/lib/crypto/secret-box"
import { db } from "@/lib/db"
import {
  createGoogleDriveApi,
  DriveApiError,
  FOLDER_MIME,
  type DriveApi,
  type DriveFileMeta,
} from "@/lib/drive/drive-api"
import {
  kindForDriveFile,
  MAX_CAPTURE_BYTES,
  planCapture,
  shouldFetch,
  vaultObjectKey,
} from "@/lib/drive/drive-capture"
import { sha256Hex, type VaultStore } from "@/lib/drive/vault-store"
import { applySensitivityRules } from "@/lib/services/drive-projects.service"
import { nextRefSeq } from "@/lib/services/operating-assets.service"
import { formatAssetRefCode } from "@/lib/ui-data/yuanzhan/operating-assets"

/**
 * 公司雲端 → 文件登記簿 → R2 保險庫（RES-043 GD-1）。
 *
 * 資料只有一個方向：雲端有變動就登記、存一份進保險庫。這支**不寫雲端**。
 *
 * 不變量：
 * - 一個雲端檔案（driveFileId）只對應一列 OperatingAsset；改名、搬移只更新那一列。
 * - 版本只新增。內容沒變（sha256 相同）不寫新版本。
 * - 雲端刪除或移出範圍只標 `driveRemovedAt`，保險庫裡的東西不動。
 * - 同時只有一個同步在跑（`syncLeaseUntil` 租約），排程與 CLI 不會互相踩。
 */

/** GD-2 的專案權限做好之前，雲端檔案只有 Owner 席位看得到（RES-043 §8.3、PLN-060 GD-2）。 */
export const DRIVE_ASSET_AUTHOR_KEY = "yz"

/**
 * 只有這個帳號可以成為公司雲端連線（RES-043 §4.2、隱私權政策第二點）。
 * 2026-12-04 第一次授權誤選了 Owner 個人帳號 —— 個人帳號也看得到共用資料夾，所以光檢查
 * 根資料夾擋不住。環境變數 `GOOGLE_DRIVE_ACCOUNT_EMAIL` 可以覆寫。
 */
export const DEFAULT_DRIVE_ACCOUNT_EMAIL = "team.yzedtech@gmail.com"

/** `2_2026 Projects`（RES-043 §2.1）。環境變數 `GOOGLE_DRIVE_ROOT_FOLDER_ID` 可以覆寫。 */
export const DEFAULT_DRIVE_ROOT_FOLDER_ID = "1TsFfzrD9e5LQR3baCLW8w9fuuOty5TXQ"

export type DriveSyncReport = {
  mode: "full" | "incremental" | "sweep"
  foldersSeen: number
  filesSeen: number
  captured: number
  unchanged: number
  sameContent: number
  tooLarge: number
  unsupported: number
  skipped: number
  removed: number
  /** 這一輪重新判斷後，機密等級有變的檔案數（GD-2）。 */
  classified: number
  errors: { fileId: string; name?: string; code: string }[]
  complete: boolean
  durationMs: number
}

function emptyReport(mode: DriveSyncReport["mode"]): DriveSyncReport {
  return {
    mode,
    foldersSeen: 0,
    filesSeen: 0,
    captured: 0,
    unchanged: 0,
    sameContent: 0,
    tooLarge: 0,
    unsupported: 0,
    skipped: 0,
    removed: 0,
    classified: 0,
    errors: [],
    complete: false,
    durationMs: 0,
  }
}

/* ------------------------------------------------------------------ */
/* 設定與連線                                                           */
/* ------------------------------------------------------------------ */

export class DriveNotConfiguredError extends Error {
  constructor(public readonly missing: string[]) {
    super("drive_not_configured: " + missing.join(","))
    this.name = "DriveNotConfiguredError"
  }
}

export function readDriveConfig() {
  const clientId = process.env.GOOGLE_DRIVE_CLIENT_ID
  const clientSecret = process.env.GOOGLE_DRIVE_CLIENT_SECRET
  const tokenKey = process.env.DRIVE_TOKEN_ENCRYPTION_KEY
  const missing = [
    !clientId && "GOOGLE_DRIVE_CLIENT_ID",
    !clientSecret && "GOOGLE_DRIVE_CLIENT_SECRET",
    !tokenKey && "DRIVE_TOKEN_ENCRYPTION_KEY",
  ].filter(Boolean) as string[]
  if (missing.length > 0) throw new DriveNotConfiguredError(missing)
  return {
    clientId: clientId as string,
    clientSecret: clientSecret as string,
    tokenKey: parseSecretBoxKey(tokenKey),
    rootFolderId: process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || DEFAULT_DRIVE_ROOT_FOLDER_ID,
    accountEmail: (process.env.GOOGLE_DRIVE_ACCOUNT_EMAIL || DEFAULT_DRIVE_ACCOUNT_EMAIL).trim().toLowerCase(),
  }
}

export async function saveDriveConnection(input: {
  workspaceId: string
  accountEmail: string
  refreshToken: string
  scope: string
  rootFolderId: string
  tokenKey: Buffer
  connectedByProfileId: string | null
}) {
  const encryptedRefreshToken = sealSecret(input.refreshToken, input.tokenKey)
  const existing = await db.driveConnection.findUnique({ where: { workspaceId: input.workspaceId } })
  // 換了帳號或換了根資料夾，舊游標就不適用了：清掉，讓下一次從完整抓取開始。
  const sameScope =
    existing && existing.accountEmail === input.accountEmail && existing.rootFolderId === input.rootFolderId
  return db.driveConnection.upsert({
    where: { workspaceId: input.workspaceId },
    create: {
      workspaceId: input.workspaceId,
      accountEmail: input.accountEmail,
      rootFolderId: input.rootFolderId,
      encryptedRefreshToken,
      scope: input.scope,
      connectedByProfileId: input.connectedByProfileId,
    },
    update: {
      accountEmail: input.accountEmail,
      rootFolderId: input.rootFolderId,
      encryptedRefreshToken,
      scope: input.scope,
      status: "active",
      lastError: null,
      connectedByProfileId: input.connectedByProfileId,
      ...(sameScope ? {} : { changesPageToken: null, pendingPageToken: null }),
    },
  })
}

export function driveApiForConnection(
  connection: { encryptedRefreshToken: string },
  config = readDriveConfig(),
): DriveApi {
  return createGoogleDriveApi({
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    refreshToken: openSecret(connection.encryptedRefreshToken, config.tokenKey),
  })
}

/** 給狀態路由用：只回不敏感的欄位。token 永遠不離開這個檔案。 */
export async function readDriveStatus(workspaceId: string) {
  const connection = await db.driveConnection.findUnique({
    where: { workspaceId },
    select: {
      accountEmail: true,
      rootFolderId: true,
      status: true,
      lastFullCrawlAt: true,
      lastSyncAt: true,
      lastSyncResult: true,
      lastError: true,
      changesPageToken: true,
      updatedAt: true,
    },
  })
  const [assets, versions, folders, removed, notBacked] = await Promise.all([
    db.operatingAsset.count({ where: { workspaceId, origin: "drive", deletedAt: null } }),
    db.operatingAssetVersion.count({ where: { workspaceId, status: "ok" } }),
    db.driveFolder.count({ where: { workspaceId, removedAt: null } }),
    db.operatingAsset.count({ where: { workspaceId, origin: "drive", driveRemovedAt: { not: null } } }),
    db.operatingAsset.count({ where: { workspaceId, origin: "drive", status: { not: "ready" } } }),
  ])
  return {
    connected: Boolean(connection),
    connection: connection
      ? {
          accountEmail: connection.accountEmail,
          rootFolderId: connection.rootFolderId,
          status: connection.status,
          initialCrawlDone: connection.changesPageToken !== null,
          lastFullCrawlAt: connection.lastFullCrawlAt,
          lastSyncAt: connection.lastSyncAt,
          lastSyncResult: connection.lastSyncResult,
          lastError: connection.lastError,
        }
      : null,
    counts: { assets, versions, folders, removed, notBacked },
  }
}

/* ------------------------------------------------------------------ */
/* 租約                                                                 */
/* ------------------------------------------------------------------ */

export async function acquireSyncLease(connectionId: string, ms: number): Promise<boolean> {
  const now = new Date()
  const result = await db.driveConnection.updateMany({
    where: { id: connectionId, OR: [{ syncLeaseUntil: null }, { syncLeaseUntil: { lt: now } }] },
    data: { syncLeaseUntil: new Date(now.getTime() + ms) },
  })
  return result.count === 1
}

export async function releaseSyncLease(connectionId: string) {
  await db.driveConnection.update({ where: { id: connectionId }, data: { syncLeaseUntil: null } })
}

/* ------------------------------------------------------------------ */
/* 同步                                                                 */
/* ------------------------------------------------------------------ */

type SyncContext = {
  workspaceId: string
  rootFolderId: string
  api: DriveApi
  store: VaultStore
  report: DriveSyncReport
  deadline: number
  log: (line: string) => void
}

type ConnectionRow = NonNullable<Awaited<ReturnType<typeof db.driveConnection.findUnique>>>

/**
 * 第一次完整抓取（也可以之後再跑一次當對帳）。由 CLI 執行，沒有時間上限。
 *
 * 先拿 changes 游標、再走訪：走訪途中發生的變動，抓取結束後從這個游標接著追，不會漏。
 * 走訪結束時，這次沒看到的雲端檔案標成已移除 —— 這是唯一能發現「整個資料夾被移出範圍」的地方。
 */
export async function runFullCrawl(input: {
  connection: ConnectionRow
  api: DriveApi
  store: VaultStore
  log?: (line: string) => void
}): Promise<DriveSyncReport> {
  const started = Date.now()
  const report = emptyReport("full")
  const ctx: SyncContext = {
    workspaceId: input.connection.workspaceId,
    rootFolderId: input.connection.rootFolderId,
    api: input.api,
    store: input.store,
    report,
    deadline: Number.POSITIVE_INFINITY,
    log: input.log ?? (() => {}),
  }

  const startToken = input.connection.pendingPageToken ?? (await input.api.getStartPageToken())
  await db.driveConnection.update({ where: { id: input.connection.id }, data: { pendingPageToken: startToken } })

  const crawlStart = new Date()
  const root = await input.api.getFile(ctx.rootFolderId)
  if (!root || root.mimeType !== FOLDER_MIME) throw new DriveApiError(404, "root_folder_not_found")
  await upsertFolder(ctx, root, null)
  await crawlFolder(ctx, root.id)

  // 這次沒看到的，就是不在雲端範圍裡了。每個看到的檔案都會被 update 一次（至少更新雲端欄位），
  // 所以 updatedAt 早於這次抓取開始的，就是沒看到的。
  // 有任何檔案出錯就不做這一步：出錯的檔案也沒被 update，會被誤標成已移除。
  if (report.errors.length === 0) {
    const goneFolders = await db.driveFolder.updateMany({
      where: { workspaceId: ctx.workspaceId, removedAt: null, lastSeenAt: { lt: crawlStart } },
      data: { removedAt: new Date() },
    })
    const goneAssets = await db.operatingAsset.updateMany({
      where: {
        workspaceId: ctx.workspaceId,
        origin: "drive",
        driveRemovedAt: null,
        updatedAt: { lt: crawlStart },
      },
      data: { driveRemovedAt: new Date() },
    })
    report.removed += goneFolders.count + goneAssets.count
  }
  report.complete = report.errors.length === 0
  report.classified = (await applySensitivityRules({ workspaceId: ctx.workspaceId, apply: true })).changed
  report.durationMs = Date.now() - started

  await db.driveConnection.update({
    where: { id: input.connection.id },
    data: {
      // 有錯的話游標不前進：下次再跑完整抓取補齊，而不是帶著缺口進入增量同步。
      ...(report.complete ? { changesPageToken: startToken, pendingPageToken: null } : {}),
      lastFullCrawlAt: new Date(),
      lastSyncAt: new Date(),
      lastSyncResult: report,
      lastError: report.complete ? null : `full_crawl_errors:${report.errors.length}`,
    },
  })
  return report
}

async function crawlFolder(ctx: SyncContext, folderId: string) {
  const children = await ctx.api.listChildren(folderId)
  for (const child of children) {
    if (child.mimeType === FOLDER_MIME) {
      await upsertFolder(ctx, child, folderId)
      await crawlFolder(ctx, child.id)
    } else {
      await captureSafely(ctx, child, folderId)
    }
  }
}

/**
 * 增量同步：從 changes 游標往下讀，時間到就停在讀到的那一頁，下次接著讀。由排程執行。
 */
export async function runIncrementalSync(input: {
  connection: ConnectionRow
  api: DriveApi
  store: VaultStore
  budgetMs: number
  log?: (line: string) => void
}): Promise<DriveSyncReport> {
  const started = Date.now()
  const report = emptyReport("incremental")
  if (!input.connection.changesPageToken) throw new Error("initial_crawl_required")
  const ctx: SyncContext = {
    workspaceId: input.connection.workspaceId,
    rootFolderId: input.connection.rootFolderId,
    api: input.api,
    store: input.store,
    report,
    deadline: started + input.budgetMs,
    log: input.log ?? (() => {}),
  }

  let token = input.connection.changesPageToken
  let finished = false
  while (Date.now() < ctx.deadline) {
    const page = await input.api.listChanges(token)
    for (const change of page.changes) await applyChange(ctx, change.fileId, change.removed ? null : change.file ?? null)
    if (page.nextPageToken) {
      token = page.nextPageToken
      continue
    }
    if (page.newStartPageToken) token = page.newStartPageToken
    finished = true
    break
  }

  report.complete = finished && report.errors.length === 0
  // 有檔案或資料夾變動才重新判斷機密等級（資料夾改名或搬移也會改變檔案的等級）。
  if (report.filesSeen + report.foldersSeen + report.removed > 0) {
    report.classified = (await applySensitivityRules({ workspaceId: ctx.workspaceId, apply: true })).changed
  }
  report.durationMs = Date.now() - started
  await db.driveConnection.update({
    where: { id: input.connection.id },
    data: {
      changesPageToken: token,
      lastSyncAt: new Date(),
      lastSyncResult: report,
      lastError: report.errors.length > 0 ? `sync_errors:${report.errors.length}` : null,
    },
  })
  return report
}

/**
 * 每日版本比對：逐一列出雲端每個資料夾，拿每個檔案目前的版本（一般檔另外比 md5）和登記簿比，
 * 有新版就補存，沒變的不下載。用來補增量同步漏掉的編輯（2026-12-05 發現：別人擁有的 Google 文件被編輯時，
 * 變動不一定出現在團隊帳號的 changes 裡）。
 *
 * 不動 changes 游標、不做「沒看到就標移除」（那是完整抓取的事）。時間到就停，下次從頭再比。
 */
export async function runVersionSweep(input: {
  connection: ConnectionRow
  api: DriveApi
  store: VaultStore
  budgetMs: number
  concurrency?: number
  log?: (line: string) => void
}): Promise<DriveSyncReport> {
  const started = Date.now()
  const report = emptyReport("sweep")
  const ctx: SyncContext = {
    workspaceId: input.connection.workspaceId,
    rootFolderId: input.connection.rootFolderId,
    api: input.api,
    store: input.store,
    report,
    deadline: started + input.budgetMs,
    log: input.log ?? (() => {}),
  }
  const [assets, folders] = await Promise.all([
    db.operatingAsset.findMany({
      where: { workspaceId: ctx.workspaceId, origin: "drive", driveFileId: { not: null } },
      select: {
        driveFileId: true,
        driveVersion: true,
        driveRemovedAt: true,
        versions: { orderBy: { seq: "desc" }, take: 1, select: { status: true, driveMd5: true, sha256: true } },
      },
    }),
    db.driveFolder.findMany({ where: { workspaceId: ctx.workspaceId, removedAt: null }, select: { driveFolderId: true } }),
  ])
  const known = new Map(assets.map((asset) => [asset.driveFileId as string, asset]))
  const knownFolders = new Set(folders.map((folder) => folder.driveFolderId))

  const queue: string[] = [ctx.rootFolderId]
  let active = 0
  let stopped = false
  const visit = async (folderId: string) => {
    const children = await ctx.api.listChildren(folderId)
    for (const child of children) {
      if (child.mimeType === FOLDER_MIME) {
        if (knownFolders.has(child.id)) report.foldersSeen += 1
        else {
          await upsertFolder(ctx, child, folderId)
          knownFolders.add(child.id)
        }
        queue.push(child.id)
        continue
      }
      const asset = known.get(child.id)
      const latestRow = asset?.versions[0]
      const latest = latestRow ? { status: latestRow.status, driveVersion: asset?.driveVersion ?? null, driveMd5: latestRow.driveMd5, sha256: latestRow.sha256 } : null
      if (asset && !asset.driveRemovedAt && !shouldFetch(child, latest)) {
        report.filesSeen += 1
        report.unchanged += 1
        continue
      }
      ctx.log(`~ ${child.name}`)
      await captureSafely(ctx, child, folderId)
    }
  }
  const worker = async () => {
    for (;;) {
      if (Date.now() >= ctx.deadline) {
        stopped = true
        return
      }
      const folderId = queue.shift()
      if (!folderId) {
        if (active === 0) return
        await new Promise((resolve) => setTimeout(resolve, 50))
        continue
      }
      active += 1
      try {
        await visit(folderId)
      } catch (error) {
        const code = error instanceof DriveApiError ? `${error.status}_${error.reason}` : (error as Error)?.message ?? "unknown"
        report.errors.push({ fileId: folderId, name: "(資料夾)", code })
      } finally {
        active -= 1
      }
    }
  }
  await Promise.all(Array.from({ length: input.concurrency ?? 4 }, worker))

  report.complete = !stopped && queue.length === 0 && report.errors.length === 0
  if (report.captured + report.sameContent > 0) {
    report.classified = (await applySensitivityRules({ workspaceId: ctx.workspaceId, apply: true })).changed
  }
  report.durationMs = Date.now() - started
  await db.driveConnection.update({
    where: { id: input.connection.id },
    data: { lastSyncAt: new Date(), lastSyncResult: report, lastError: report.errors.length > 0 ? `sweep_errors:${report.errors.length}` : null },
  })
  return report
}

/** 單一檔案立刻登記並備份到 R2（專案頁上傳完成時用，RES-047 D4）。錯誤記在回報裡，不丟出。 */
export async function captureOneDriveFile(input: { connection: ConnectionRow; api: DriveApi; store: VaultStore; file: DriveFileMeta; parentId: string }) {
  const report = emptyReport("incremental")
  const ctx: SyncContext = {
    workspaceId: input.connection.workspaceId,
    rootFolderId: input.connection.rootFolderId,
    api: input.api,
    store: input.store,
    report,
    deadline: Date.now() + 240_000,
    log: () => {},
  }
  await captureSafely(ctx, input.file, input.parentId)
  return report
}

async function applyChange(ctx: SyncContext, fileId: string, file: DriveFileMeta | null) {
  // 根資料夾自己的變動（例如被分享、改名）：它的上層是團隊帳號的「我的雲端硬碟」，本來就不在範圍裡。
  // 不能拿去判斷範圍，否則整棵樹會被連鎖標成移除（2026-12-05 分享根目錄給 Lily 時發生過）。
  if (fileId === ctx.rootFolderId) {
    if (!file || file.trashed) {
      // 根資料夾不見了是要人處理的事故：記錯誤、不動登記簿。
      ctx.report.errors.push({ fileId, name: file?.name ?? "root", code: "root_folder_unavailable" })
      ctx.log("! 根資料夾不見了或在垃圾桶：不標記任何移除")
      return
    }
    await upsertFolder(ctx, file, null)
    return
  }
  if (!file || file.trashed) {
    await markRemoved(ctx, fileId)
    return
  }
  const parentId = await inScopeParent(ctx, file)
  if (!parentId) {
    // 移出範圍（或本來就不在範圍裡的檔案）：只有原本登記過的才需要處理。
    await markRemoved(ctx, fileId)
    return
  }
  if (file.mimeType === FOLDER_MIME) {
    const known = await db.driveFolder.findUnique({
      where: { workspaceId_driveFolderId: { workspaceId: ctx.workspaceId, driveFolderId: file.id } },
      select: { removedAt: true },
    })
    await upsertFolder(ctx, file, parentId)
    // 整個資料夾剛被搬進範圍：changes 只會報資料夾本身，裡面的檔案要自己走一遍。
    if (!known || known.removedAt) await crawlFolder(ctx, file.id)
    return
  }
  await captureSafely(ctx, file, parentId)
}

/** 回傳在範圍內的那個 parent；不在範圍內回 null。 */
async function inScopeParent(ctx: SyncContext, file: DriveFileMeta): Promise<string | null> {
  for (const parent of file.parents ?? []) {
    if (parent === ctx.rootFolderId) return parent
    const folder = await db.driveFolder.findUnique({
      where: { workspaceId_driveFolderId: { workspaceId: ctx.workspaceId, driveFolderId: parent } },
      select: { removedAt: true },
    })
    if (folder && !folder.removedAt) return parent
  }
  return null
}

async function markRemoved(ctx: SyncContext, fileId: string) {
  const now = new Date()
  const asset = await db.operatingAsset.updateMany({
    where: { workspaceId: ctx.workspaceId, driveFileId: fileId, driveRemovedAt: null },
    data: { driveRemovedAt: now },
  })
  ctx.report.removed += asset.count
  const folder = await db.driveFolder.findUnique({
    where: { workspaceId_driveFolderId: { workspaceId: ctx.workspaceId, driveFolderId: fileId } },
    select: { removedAt: true },
  })
  if (!folder || folder.removedAt) return
  // 資料夾移走了，底下的東西不會各自收到 change：沿著樹往下標。
  const queue = [fileId]
  while (queue.length > 0) {
    const current = queue.shift() as string
    await db.driveFolder.updateMany({
      where: { workspaceId: ctx.workspaceId, driveFolderId: current, removedAt: null },
      data: { removedAt: now },
    })
    const files = await db.operatingAsset.updateMany({
      where: { workspaceId: ctx.workspaceId, driveParentId: current, driveRemovedAt: null },
      data: { driveRemovedAt: now },
    })
    ctx.report.removed += files.count + 1
    const subfolders = await db.driveFolder.findMany({
      where: { workspaceId: ctx.workspaceId, driveParentId: current, removedAt: null },
      select: { driveFolderId: true },
    })
    queue.push(...subfolders.map((row) => row.driveFolderId))
  }
}

async function upsertFolder(ctx: SyncContext, folder: DriveFileMeta, parentId: string | null) {
  ctx.report.foldersSeen += 1
  const data = {
    driveParentId: parentId,
    name: folder.name,
    ownerEmail: folder.owners?.[0]?.emailAddress ?? null,
    webViewLink: folder.webViewLink ?? null,
    driveModifiedAt: folder.modifiedTime ? new Date(folder.modifiedTime) : null,
    removedAt: null,
    lastSeenAt: new Date(),
  }
  await db.driveFolder.upsert({
    where: { workspaceId_driveFolderId: { workspaceId: ctx.workspaceId, driveFolderId: folder.id } },
    create: { workspaceId: ctx.workspaceId, driveFolderId: folder.id, ...data },
    update: data,
  })
}

/** 一個檔案失敗不該拖垮整輪：記下來、繼續下一個。暫時性錯誤不寫版本列，下一輪重試。 */
async function captureSafely(ctx: SyncContext, file: DriveFileMeta, parentId: string) {
  ctx.report.filesSeen += 1
  try {
    await captureFile(ctx, file, parentId)
  } catch (error) {
    const code = error instanceof DriveApiError ? `${error.status}_${error.reason}` : (error as Error)?.message ?? "unknown"
    ctx.report.errors.push({ fileId: file.id, name: file.name, code })
    ctx.log(`! ${file.name} (${file.id}): ${code}`)
  }
}

async function captureFile(ctx: SyncContext, file: DriveFileMeta, parentId: string) {
  const plan = planCapture(file)
  if (plan.mode === "folder") return
  if (plan.mode === "skip" && plan.reason === "shortcut") {
    // 捷徑只是指標，指向的檔案若在範圍內會自己被登記。
    ctx.report.skipped += 1
    return
  }

  const existing = await db.operatingAsset.findUnique({
    where: { driveFileId: file.id },
    select: {
      id: true,
      nameSource: true,
      driveVersion: true,
      versions: { orderBy: { seq: "desc" }, take: 1, select: { seq: true, status: true, driveMd5: true, sha256: true } },
    },
  })
  const latestRow = existing?.versions[0] ?? null
  const latest = latestRow
    ? { status: latestRow.status, driveVersion: existing?.driveVersion ?? null, driveMd5: latestRow.driveMd5, sha256: latestRow.sha256 }
    : null

  const meta = {
    driveParentId: parentId,
    driveMimeType: file.mimeType,
    driveWebViewLink: file.webViewLink ?? null,
    driveOwnerEmail: file.owners?.[0]?.emailAddress ?? null,
    driveVersion: file.version ?? null,
    driveModifiedAt: file.modifiedTime ? new Date(file.modifiedTime) : null,
    driveRemovedAt: null,
  }

  if (existing && !shouldFetch(file, latest)) {
    await db.operatingAsset.update({ where: { id: existing.id }, data: { ...meta, ...nameUpdate(existing.nameSource, file.name) } })
    ctx.report.unchanged += 1
    return
  }

  // 拿 bytes。too_large／unsupported 是永久狀態：寫一列沒有 bytes 的版本當紀錄。
  let bytes: Buffer | null = null
  let contentType = file.mimeType
  let status: "ok" | "too_large" | "unsupported" = "ok"
  if (plan.mode === "skip") {
    status = plan.reason === "too_large" ? "too_large" : "unsupported"
  } else if (plan.mode === "export") {
    try {
      bytes = await ctx.api.exportFile(file.id, plan.mimeType)
      contentType = plan.mimeType
    } catch (error) {
      if (error instanceof DriveApiError && error.status === 403 && /exportSizeLimitExceeded/i.test(error.reason)) {
        status = "too_large"
      } else {
        throw error
      }
    }
  } else {
    bytes = await ctx.api.download(file.id)
  }
  if (bytes && bytes.length > MAX_CAPTURE_BYTES) {
    bytes = null
    status = "too_large"
  }

  const sha256 = bytes ? sha256Hex(bytes) : null
  if (existing && latestRow?.status === "ok" && sha256 && latestRow.sha256 === sha256) {
    // 雲端版本號變了，內容沒變（例如只改了說明）：不寫新版本。
    await db.operatingAsset.update({ where: { id: existing.id }, data: { ...meta, ...nameUpdate(existing.nameSource, file.name) } })
    ctx.report.sameContent += 1
    return
  }

  const assetId = existing?.id ?? randomUUID()
  const objectKey = sha256 ? vaultObjectKey({ workspaceId: ctx.workspaceId, assetId, sha256 }) : null
  if (bytes && objectKey) await ctx.store.put(objectKey, bytes, contentType)

  const version: Omit<Prisma.OperatingAssetVersionUncheckedCreateInput, "assetId"> = {
    workspaceId: ctx.workspaceId,
    seq: (latestRow?.seq ?? 0) + 1,
    status,
    sha256,
    sizeBytes: bytes ? bytes.length : file.size ? Number(file.size) : null,
    bucket: objectKey ? ctx.store.bucket : null,
    objectKey,
    contentType: bytes ? contentType : null,
    exportedFrom: plan.mode === "export" ? file.mimeType : null,
    driveVersion: file.version ?? null,
    driveMd5: file.md5Checksum ?? null,
    driveModifiedAt: meta.driveModifiedAt,
    nameAtCapture: file.name,
  }

  if (existing) {
    await db.$transaction([
      db.operatingAssetVersion.create({ data: { assetId, ...version } }),
      db.operatingAsset.update({
        where: { id: assetId },
        data: {
          ...meta,
          ...nameUpdate(existing.nameSource, file.name),
          // 最新可用的版本才換掉 objectKey；這一版沒備到就保留上一版能下載的位置。
          ...(objectKey
            ? { objectKey, bucket: ctx.store.bucket, sizeBytes: bytes?.length ?? null, mimeType: contentType, contentHash: sha256, status: "ready" }
            : {}),
        },
      }),
    ])
  } else {
    await createDriveAsset(ctx, { assetId, file, meta, version, objectKey, contentType, sizeBytes: bytes?.length ?? null, sha256 })
  }

  if (status === "ok") ctx.report.captured += 1
  else if (status === "too_large") ctx.report.tooLarge += 1
  else ctx.report.unsupported += 1
  ctx.log(`${status === "ok" ? "+" : "~"} ${file.name} [${status}]`)
}

/** 原始檔名永遠是第一次看到的那個；顯示名稱只有在還沒被 AI 或人改過時才跟著雲端走。 */
function nameUpdate(nameSource: string, driveName: string) {
  return nameSource === "original" ? { displayName: driveName } : {}
}

async function createDriveAsset(
  ctx: SyncContext,
  input: {
    assetId: string
    file: DriveFileMeta
    meta: Omit<Prisma.OperatingAssetUncheckedCreateInput, "workspaceId" | "refCode" | "kind" | "displayName" | "bucket" | "objectKey">
    version: Omit<Prisma.OperatingAssetVersionUncheckedCreateInput, "assetId">
    objectKey: string | null
    contentType: string
    sizeBytes: number | null
    sha256: string | null
  },
) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const refCode = formatAssetRefCode({ origin: "drive", seq: await nextRefSeq(ctx.workspaceId) })
    try {
      await db.$transaction([
        db.operatingAsset.create({
          data: {
            id: input.assetId,
            workspaceId: ctx.workspaceId,
            refCode,
            workbenchRef: refCode,
            kind: kindForDriveFile(input.file.mimeType),
            displayName: input.file.name,
            originalName: input.file.name,
            nameSource: "original",
            driveFileId: input.file.id,
            ...input.meta,
            bucket: ctx.store.bucket,
            // 沒有 bytes 的檔案（太大、表單之類）也要有唯一的 key：用一個不會存在的佔位。
            objectKey: input.objectKey ?? `operating/${ctx.workspaceId}/vault/${input.assetId}/none`,
            mimeType: input.contentType,
            sizeBytes: input.sizeBytes,
            contentHash: input.sha256,
            status: input.objectKey ? "ready" : "failed",
            space: "personal",
            authorKey: DRIVE_ASSET_AUTHOR_KEY,
            origin: "drive",
            bornAt: input.file.modifiedTime ? new Date(input.file.modifiedTime) : new Date(),
          },
        }),
        db.operatingAssetVersion.create({ data: { assetId: input.assetId, ...input.version } }),
      ])
      return
    } catch (error) {
      const code = (error as { code?: string })?.code
      const target = String((error as { meta?: { target?: unknown } })?.meta?.target ?? "")
      // 參考碼撞號就重試；driveFileId 撞號代表別的同步剛登記了它，交給下一輪當作既有檔案處理。
      if (code === "P2002" && target.includes("ref_code") && attempt < 2) continue
      throw error
    }
  }
}

/* ------------------------------------------------------------------ */
/* 對帳                                                                 */
/* ------------------------------------------------------------------ */

/**
 * 雲端檔案數＝登記數＝有保險庫版本的數量（RES-043 GD-1 驗收）。
 * 另外隨機抽樣，從保險庫讀回 bytes 重算 sha256。
 */
export async function reconcileVault(input: { workspaceId: string; store: VaultStore; sample: number }) {
  const assets = await db.operatingAsset.findMany({
    where: { workspaceId: input.workspaceId, origin: "drive", driveRemovedAt: null, deletedAt: null },
    select: {
      id: true,
      displayName: true,
      status: true,
      versions: { orderBy: { seq: "desc" }, take: 1, select: { status: true, sha256: true, objectKey: true } },
    },
  })
  const registered = assets.length
  const backedUp = assets.filter((asset) => asset.versions[0]?.status === "ok").length
  const notBackedUp = assets
    .filter((asset) => asset.versions[0]?.status !== "ok")
    .map((asset) => ({ id: asset.id, name: asset.displayName, status: asset.versions[0]?.status ?? "none" }))

  const candidates = assets.filter((asset) => asset.versions[0]?.status === "ok")
  const picks = [...candidates].sort(() => Math.random() - 0.5).slice(0, input.sample)
  const mismatches: { id: string; name: string; reason: string }[] = []
  for (const asset of picks) {
    const latest = asset.versions[0]
    const bytes = latest.objectKey ? await input.store.get(latest.objectKey) : null
    if (!bytes) mismatches.push({ id: asset.id, name: asset.displayName, reason: "missing_object" })
    else if (sha256Hex(bytes) !== latest.sha256) mismatches.push({ id: asset.id, name: asset.displayName, reason: "sha_mismatch" })
  }
  return { registered, backedUp, notBackedUp, sampled: picks.length, mismatches }
}
