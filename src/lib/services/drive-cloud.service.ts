import "server-only"

import { db } from "@/lib/db"
import { DriveApiError, FOLDER_MIME, type DriveApi, type DriveFileMeta, type DriveOrganizerApi } from "@/lib/drive/drive-api"
import { SHARED_FOLDER_PATTERN, sanitizeName } from "@/lib/drive/drive-naming"
import { DEFAULT_DRIVE_ACCOUNT_EMAIL, captureOneDriveFile } from "@/lib/services/drive-vault.service"
import type { VaultStore } from "@/lib/drive/vault-store"
import { previewKind, readPreviewBody, type FilePreviewBody, type PreviewKind } from "@/lib/drive/file-preview"
import { getYuanzhanSeats } from "@/lib/auth/yuanzhan-actor"
import { financeFolderIds, isFinanceCloudFolder } from "@/lib/services/project-member-access"

/**
 * 專案頁的雲端資料夾（RES-047，UI-088 提案 C）。
 *
 * 範圍：一個專案「已確認對應」的雲端資料夾子樹。所有讀寫都由伺服器重新算範圍，
 * 前端給的 id 不在範圍裡一律當作不存在（404），不透露它在別的專案。
 *
 * 寫入一律：
 *   1. 確認範圍
 *   2. 確認客戶共用（沒帶 confirmShared 回 409）
 *   3. 呼叫 Google
 *   4. 立刻更新登記簿
 *   5. 記一列 drive_actions（稽核與復原的依據）
 * 沒有刪除：「刪除」是搬到專案資料夾裡的 `_封存`。
 */

export const ARCHIVE_FOLDER_NAME = "_封存"
const REORG_BATCH_PREFIX = "reorg-"

export class CloudScopeError extends Error {
  constructor(public readonly code: "not_found" | "needs_shared_confirmation" | "not_allowed" | "invalid", message: string) {
    super(message)
  }
}

type FolderRow = { driveFolderId: string; driveParentId: string | null; name: string; webViewLink: string | null; financeLock?: boolean | null }

export type CloudScope = {
  projectId: string
  roots: string[]
  folders: Map<string, FolderRow>
  children: Map<string, string[]>
  shared: Set<string>
  /** 財務類資料夾（26k · Owner #86）：名稱或明確標記是財務類，或在這種資料夾底下；`_封存` 也算（封存不能讓財務檔外流） */
  finance: Set<string>
}

/** 範圍裡的財務類資料夾（cloudFinanceIds）。專案資料夾本身不看名稱（專案名有「預算」不代表整個專案都是財務檔）。 */
export function cloudFinanceIds(roots: string[], folders: Iterable<FolderRow>): Set<string> {
  return financeFolderIds(
    [...folders].map((f) => ({
      id: f.driveFolderId,
      parentId: roots.includes(f.driveFolderId) ? null : f.driveParentId,
      own: isFinanceCloudFolder(f, { root: roots.includes(f.driveFolderId) }),
    })),
  )
}

/** 一個專案的雲端範圍：已確認對應的資料夾，加上它們底下的所有資料夾。 */
export async function loadCloudScope(input: { workspaceId: string; projectId: string }): Promise<CloudScope> {
  const links = await db.projectDriveLink.findMany({
    where: { workspaceId: input.workspaceId, projectId: input.projectId, status: "CONFIRMED" },
    select: { driveFolderId: true },
  })
  const all = await db.driveFolder.findMany({
    where: { workspaceId: input.workspaceId, removedAt: null },
    select: { driveFolderId: true, driveParentId: true, name: true, webViewLink: true, financeLock: true },
  })
  const byId = new Map(all.map((f) => [f.driveFolderId, f]))
  const childrenAll = new Map<string, string[]>()
  for (const f of all) {
    if (!f.driveParentId) continue
    childrenAll.set(f.driveParentId, [...(childrenAll.get(f.driveParentId) ?? []), f.driveFolderId])
  }
  const roots = links.map((l) => l.driveFolderId).filter((id) => byId.has(id))
  const folders = new Map<string, FolderRow>()
  const queue = [...roots]
  while (queue.length) {
    const id = queue.shift() as string
    if (folders.has(id)) continue
    const row = byId.get(id)
    if (!row) continue
    folders.set(id, row)
    queue.push(...(childrenAll.get(id) ?? []))
  }
  const children = new Map<string, string[]>()
  for (const id of folders.keys()) children.set(id, (childrenAll.get(id) ?? []).filter((c) => folders.has(c)))

  // 客戶共用：名稱看得出來的，或重組時整個搬到專案資料夾正下方、名稱沒改的（RES-047 第 4 輪）。
  const reorgShared = await db.driveAction.findMany({
    where: { workspaceId: input.workspaceId, batchId: { startsWith: REORG_BATCH_PREFIX }, kind: "move_folder", status: "done", newName: null, targetId: { in: [...folders.keys()] } },
    select: { targetId: true, toPath: true },
  })
  const shared = new Set<string>()
  for (const row of reorgShared) if (/^(1_專案|9_封存)\/[^/]+\/[^/]+$/.test(row.toPath) && row.targetId) shared.add(row.targetId)
  for (const [id, f] of folders) if (SHARED_FOLDER_PATTERN.test(f.name)) shared.add(id)
  // 共用資料夾底下的子資料夾也算共用。
  const spread = [...shared]
  while (spread.length) {
    const id = spread.shift() as string
    for (const c of children.get(id) ?? []) if (!shared.has(c)) (shared.add(c), spread.push(c))
  }
  return { projectId: input.projectId, roots, folders, children, shared, finance: cloudFinanceIds(roots, folders.values()) }
}

const inScope = (scope: CloudScope, folderId: string | null | undefined): folderId is string => !!folderId && scope.folders.has(folderId)

function pathOf(scope: CloudScope, folderId: string): string {
  const names: string[] = []
  let current = scope.folders.get(folderId)
  while (current) {
    names.unshift(current.name)
    if (scope.roots.includes(current.driveFolderId)) break
    current = current.driveParentId ? scope.folders.get(current.driveParentId) : undefined
  }
  return names.join("/")
}

function rootOf(scope: CloudScope, folderId: string): string {
  let current = scope.folders.get(folderId)
  while (current && !scope.roots.includes(current.driveFolderId)) current = current.driveParentId ? scope.folders.get(current.driveParentId) : undefined
  return current?.driveFolderId ?? scope.roots[0]
}

/* ------------------------------------------------------------------ */
/* 讀                                                                   */
/* ------------------------------------------------------------------ */

function ownerLabel(email: string | null): string {
  if (!email) return "—"
  const lower = email.toLowerCase()
  if (lower === DEFAULT_DRIVE_ACCOUNT_EMAIL) return "團隊"
  const seat = getYuanzhanSeats().find((s) => s.email === lower)
  if (seat) return seat.role === "owner" ? "Owner" : seat.name || "成員"
  return "外部"
}

const KIND_LABEL: [RegExp, string][] = [
  [/google-apps\.document/, "Google 文件"],
  [/google-apps\.spreadsheet|spreadsheetml|ms-excel|csv/, "試算表"],
  [/google-apps\.presentation|presentationml|powerpoint/, "簡報"],
  [/pdf/, "PDF"],
  [/wordprocessingml|msword/, "文件"],
  [/^image\//, "圖片"],
  [/^video\//, "影片"],
  [/^audio\//, "錄音"],
  [/zip|compressed/, "壓縮檔"],
  [/text\/|markdown/, "文字"],
]
const kindLabel = (mime: string | null) => KIND_LABEL.find(([re]) => re.test(mime ?? ""))?.[1] ?? "檔案"

export async function getProjectCloudView(input: { workspaceId: string; projectId: string; includeConfidential?: boolean; includeFinance?: boolean }) {
  const scope = await loadCloudScope(input)
  const connection = await db.driveConnection.findUnique({ where: { workspaceId: input.workspaceId }, select: { lastSyncAt: true, lastError: true } })
  const assets = scope.folders.size
    ? await db.operatingAsset.findMany({
        where: {
          workspaceId: input.workspaceId,
          origin: "drive",
          deletedAt: null,
          driveRemovedAt: null,
          // 財務類資料夾裡的檔（26k · Owner #86）：看不到金額的人（「檢視」）不列（與不存在相同）
          driveParentId: { in: [...scope.folders.keys()].filter((id) => input.includeFinance !== false || !scope.finance.has(id)) },
          // 機密檔只給負責人與帶領人（PROJ-03）；沒傳就照舊全給（只有路由會呼叫，路由一定會傳）
          ...(input.includeConfidential === false ? { OR: [{ sensitivity: null }, { sensitivity: { not: "confidential" } }] } : {}),
        },
        select: {
          refCode: true,
          driveFileId: true,
          driveParentId: true,
          displayName: true,
          originalName: true,
          driveMimeType: true,
          driveModifiedAt: true,
          driveOwnerEmail: true,
          driveWebViewLink: true,
          sensitivity: true,
          nameSource: true,
          versions: { orderBy: { seq: "desc" }, take: 1, select: { status: true, capturedAt: true, seq: true, sha256: true, sizeBytes: true } },
        },
        orderBy: { displayName: "asc" },
      })
    : []
  const fileCount = new Map<string, number>()
  for (const a of assets) fileCount.set(a.driveParentId as string, (fileCount.get(a.driveParentId as string) ?? 0) + 1)
  return {
    roots: scope.roots,
    syncedAt: connection?.lastSyncAt ?? null,
    syncError: connection?.lastError ?? null,
    folders: [...scope.folders.values()]
      .sort((a, b) => Number(a.name === ARCHIVE_FOLDER_NAME) - Number(b.name === ARCHIVE_FOLDER_NAME) || a.name.localeCompare(b.name, "zh-Hant", { numeric: true }))
      .map((f) => ({
      id: f.driveFolderId,
      parentId: scope.roots.includes(f.driveFolderId) ? null : f.driveParentId,
      name: f.name,
      shared: scope.shared.has(f.driveFolderId),
      archive: f.name === ARCHIVE_FOLDER_NAME,
      // 財務類（26k · Owner #86）：畫面標「限參與者」；mark＝明確標記（null＝照名稱）
      finance: scope.finance.has(f.driveFolderId),
      mark: typeof f.financeLock === "boolean" ? f.financeLock : null,
      files: fileCount.get(f.driveFolderId) ?? 0,
      link: f.webViewLink,
    })),
    files: assets.map((a) => ({
      id: a.driveFileId as string,
      ref: a.refCode,
      folderId: a.driveParentId as string,
      name: a.displayName,
      original: a.originalName && a.originalName !== a.displayName ? a.originalName : null,
      named: a.nameSource,
      kind: kindLabel(a.driveMimeType),
      sensitivity: a.sensitivity ?? "general",
      modifiedAt: a.driveModifiedAt,
      owner: ownerLabel(a.driveOwnerEmail),
      link: a.driveWebViewLink,
      mime: a.driveMimeType,
      // R2 備份（P-11 第 10 輪）：sha 只給前 12 碼，夠核對、不必整串。
      backup: a.versions[0]
        ? { status: a.versions[0].status, version: a.versions[0].seq, at: a.versions[0].capturedAt, sha: a.versions[0].sha256 ? a.versions[0].sha256.slice(0, 12) : null, size: a.versions[0].sizeBytes ?? null }
        : null,
    })),
  }
}

/** 右側面板：一個檔案的備份版本與處理紀錄。 */
export async function getCloudFileHistory(input: { workspaceId: string; projectId: string; fileId: string; includeConfidential?: boolean; includeFinance?: boolean }) {
  const scope = await loadCloudScope(input)
  const asset = await db.operatingAsset.findFirst({
    where: { workspaceId: input.workspaceId, driveFileId: input.fileId, origin: "drive" },
    select: { driveParentId: true, sensitivity: true, versions: { orderBy: { seq: "desc" }, take: 10, select: { seq: true, status: true, capturedAt: true, nameAtCapture: true } } },
  })
  if (!asset || !inScope(scope, asset.driveParentId)) throw new CloudScopeError("not_found", "找不到這個檔案。")
  if (input.includeConfidential === false && asset.sensitivity === "confidential") throw new CloudScopeError("not_found", "找不到這個檔案。")
  if (input.includeFinance === false && scope.finance.has(asset.driveParentId as string)) throw new CloudScopeError("not_found", "找不到這個檔案。")
  const actions = await db.driveAction.findMany({
    where: { workspaceId: input.workspaceId, targetId: input.fileId, status: { in: ["done", "undone"] } },
    orderBy: { doneAt: "desc" },
    take: 10,
    select: { kind: true, status: true, doneAt: true, undoneAt: true, newName: true, toPath: true, batchId: true },
  })
  const events = [
    ...asset.versions.map((v) => ({ at: v.capturedAt, text: v.status === "ok" ? `第 ${v.seq} 版存入 R2` : v.status === "too_large" ? "太大，沒有存入 R2" : "格式不支援，沒有存入 R2" })),
    ...actions.map((a) => ({
      at: a.status === "undone" ? a.undoneAt : a.doneAt,
      text:
        a.status === "undone"
          ? "復原了一次變更"
          : a.kind === "rename_file"
            ? `改名為「${a.newName}」`
            : a.kind === "move_file"
              ? `搬到 ${a.toPath.split("/").slice(-1)[0]}`
              : a.kind === "set_sensitivity"
                ? `等級改為「${SENSITIVITY_LABEL[a.newName ?? ""] ?? a.newName}」`
                : "變更",
    })),
  ].filter((e) => e.at)
  events.sort((a, b) => (b.at as Date).getTime() - (a.at as Date).getTime())
  return events.slice(0, 12)
}

/* ------------------------------------------------------------------ */
/* 寫                                                                   */
/* ------------------------------------------------------------------ */

type WriteContext = {
  workspaceId: string
  projectId: string
  seat: string
  api: DriveOrganizerApi
  confirmShared?: boolean
  /** 可以拿掉財務類標記（負責人、帶領人；26k · Owner #86）。沒給＝不行。 */
  canUnlockFinance?: boolean
}

/** 操作者的稱呼（第 26l 輪：成員各自有名字，不再一律寫 Lily）。 */
function seatLabel(seat: string): string {
  if (seat === "yz") return "Owner"
  return getYuanzhanSeats().find((s) => s.actor === seat)?.name || "成員"
}

/** 這個資料夾改名或搬移之後還是不是財務類；拿掉財務類只有負責人與帶領人能做（與專案硬碟同一條）。 */
function assertFinanceKept(ctx: WriteContext, scope: CloudScope, id: string, after: { name: string; parentId: string | null }) {
  if (ctx.canUnlockFinance || !scope.finance.has(id)) return
  const row = scope.folders.get(id) as FolderRow
  const stays = isFinanceCloudFolder({ name: after.name, financeLock: row.financeLock }) || (!!after.parentId && scope.finance.has(after.parentId))
  if (!stays) throw new CloudScopeError("not_allowed", "財務類資料夾的標記只有負責人與帶領人能拿掉。")
}

function requireShared(scope: CloudScope, folderIds: string[], confirmed: boolean | undefined) {
  if (!confirmed && folderIds.some((id) => scope.shared.has(id))) {
    throw new CloudScopeError("needs_shared_confirmation", "這裡是對客戶共用的資料夾，客戶看得到。確認後再做。")
  }
}

function cleanName(name: string) {
  const clean = sanitizeName(name)
  if (!clean) throw new CloudScopeError("invalid", "請輸入名稱。")
  if (clean.length > 120) throw new CloudScopeError("invalid", "名稱最多 120 個字。")
  return clean
}

async function audit(ctx: Pick<WriteContext, "workspaceId" | "seat">, row: { kind: string; targetId: string; toPath: string; fromParentId: string | null; toParentId: string | null; oldName: string | null; newName: string | null }) {
  const batchId = `ui-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}`
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const last = await db.driveAction.findFirst({ where: { batchId }, orderBy: { seq: "desc" }, select: { seq: true } })
    try {
      await db.driveAction.create({
        data: {
          workspaceId: ctx.workspaceId,
          batchId,
          seq: (last?.seq ?? 0) + 1,
          ...row,
          fileCount: 1,
          status: "done",
          doneAt: new Date(),
          checkNote: `${seatLabel(ctx.seat)} 在專案頁操作`,
        },
      })
      return
    } catch (error) {
      if (attempt === 2) throw error
    }
  }
}

async function findAssetInScope(ctx: WriteContext, scope: CloudScope, fileId: string) {
  const asset = await db.operatingAsset.findFirst({
    where: { workspaceId: ctx.workspaceId, driveFileId: fileId, origin: "drive", driveRemovedAt: null },
    select: { id: true, displayName: true, driveParentId: true },
  })
  if (!asset || !inScope(scope, asset.driveParentId)) throw new CloudScopeError("not_found", "找不到這個檔案。")
  return asset
}

export async function createCloudFolder(ctx: WriteContext & { parentId: string; name: string }) {
  const scope = await loadCloudScope(ctx)
  if (!inScope(scope, ctx.parentId)) throw new CloudScopeError("not_found", "找不到這個資料夾。")
  requireShared(scope, [ctx.parentId], ctx.confirmShared)
  const name = cleanName(ctx.name)
  if ((scope.children.get(ctx.parentId) ?? []).some((id) => scope.folders.get(id)?.name === name)) throw new CloudScopeError("invalid", `這裡已經有「${name}」。`)
  const created = await ctx.api.createFolder(name, ctx.parentId)
  await db.driveFolder.upsert({
    where: { workspaceId_driveFolderId: { workspaceId: ctx.workspaceId, driveFolderId: created.id } },
    create: { workspaceId: ctx.workspaceId, driveFolderId: created.id, driveParentId: ctx.parentId, name, webViewLink: created.webViewLink ?? null, lastSeenAt: new Date() },
    update: { driveParentId: ctx.parentId, name, removedAt: null, lastSeenAt: new Date() },
  })
  await audit(ctx, { kind: "create_folder", targetId: created.id, toPath: `${pathOf(scope, ctx.parentId)}/${name}`, fromParentId: null, toParentId: ctx.parentId, oldName: null, newName: name })
  return { id: created.id }
}

export async function renameCloudItem(ctx: WriteContext & { id: string; name: string }) {
  const scope = await loadCloudScope(ctx)
  let name = cleanName(ctx.name)
  if (scope.folders.has(ctx.id)) {
    if (scope.roots.includes(ctx.id)) throw new CloudScopeError("not_allowed", "專案資料夾本身不能在這裡改名。")
    requireShared(scope, [ctx.id], ctx.confirmShared)
    const old = scope.folders.get(ctx.id) as FolderRow
    assertFinanceKept(ctx, scope, ctx.id, { name, parentId: old.driveParentId })
    await ctx.api.renameItem({ id: ctx.id, name })
    await db.driveFolder.updateMany({ where: { workspaceId: ctx.workspaceId, driveFolderId: ctx.id }, data: { name, lastSeenAt: new Date() } })
    await audit(ctx, { kind: "rename_folder", targetId: ctx.id, toPath: pathOf(scope, old.driveParentId as string), fromParentId: old.driveParentId, toParentId: old.driveParentId, oldName: old.name, newName: name })
    return { id: ctx.id, name }
  }
  const asset = await findAssetInScope(ctx, scope, ctx.id)
  requireShared(scope, [asset.driveParentId as string], ctx.confirmShared)
  // 使用者把副檔名拿掉時補回原本的，免得檔案在雲端打不開。
  const ext = asset.displayName.match(/\.[A-Za-z0-9]{1,5}$/)?.[0]
  if (ext && !/\.[A-Za-z0-9]{1,5}$/.test(name)) name += ext
  await ctx.api.renameItem({ id: ctx.id, name })
  await db.operatingAsset.update({ where: { id: asset.id }, data: { displayName: name, nameSource: "human" } })
  await audit(ctx, { kind: "rename_file", targetId: ctx.id, toPath: pathOf(scope, asset.driveParentId as string), fromParentId: asset.driveParentId, toParentId: asset.driveParentId, oldName: asset.displayName, newName: name })
  return { id: ctx.id, name }
}

/** 這個資料夾是不是 `_封存` 本身或在它底下。 */
function inArchive(scope: CloudScope, folderId: string): boolean {
  for (let cur: string | null | undefined = folderId, i = 0; cur && i < 40; cur = scope.folders.get(cur)?.driveParentId, i++) {
    if (scope.folders.get(cur)?.name === ARCHIVE_FOLDER_NAME) return true
    if (scope.roots.includes(cur)) break
  }
  return false
}

/**
 * 不算 `_封存` 的財務類資料夾（26k · 安全複驗 SEC2-T5）：名稱或明確標記是財務類、或在這種資料夾底下；
 * `_封存` 只是為了封存期間鎖住而算財務，不算「這個東西本來是財務檔」的來源。
 */
function financeOutsideArchive(scope: CloudScope): Set<string> {
  return financeFolderIds(
    [...scope.folders.values()].map((f) => ({
      id: f.driveFolderId,
      parentId: scope.roots.includes(f.driveFolderId) ? null : f.driveParentId,
      own: f.name !== ARCHIVE_FOLDER_NAME && isFinanceCloudFolder(f, { root: scope.roots.includes(f.driveFolderId) }),
    })),
  )
}

/**
 * 資料夾從封存搬回（SEC2-T5 第二道）：子樹裡有任何檔或資料夾「曾經從財務類資料夾搬出來」（drive_actions 的
 * move_file／move_folder，fromParentId 是封存以外的財務類），而搬回的位置不是財務類 → 照 assertFinanceKept，
 * 只有負責人與帶領人能做。沒有這種紀錄的一般資料夾照舊可以還原（SEC-T3）。
 */
async function assertRestoreKeepsFinance(ctx: WriteContext, scope: CloudScope, folderId: string, targetId: string) {
  if (ctx.canUnlockFinance) return
  const outside = financeOutsideArchive(scope)
  const folder = scope.folders.get(folderId) as FolderRow
  if (outside.has(targetId) || isFinanceCloudFolder({ name: folder.name, financeLock: folder.financeLock })) return
  const subtree = [folderId]
  for (let i = 0; i < subtree.length; i++) subtree.push(...(scope.children.get(subtree[i]) ?? []))
  const files = await db.operatingAsset.findMany({ where: { workspaceId: ctx.workspaceId, origin: "drive", driveParentId: { in: subtree } }, select: { driveFileId: true } })
  const targets = [...subtree, ...files.map((f) => f.driveFileId).filter((x): x is string => !!x)]
  const moved = await db.driveAction.findMany({
    where: { workspaceId: ctx.workspaceId, kind: { in: ["move_file", "move_folder"] }, status: "done", targetId: { in: targets }, fromParentId: { not: null } },
    select: { fromParentId: true },
  })
  if (moved.some((m) => outside.has(m.fromParentId as string))) {
    throw new CloudScopeError("not_allowed", "這個資料夾裡有從財務資料夾搬來的檔，只有負責人與帶領人能把它搬回一般位置。")
  }
}

async function moveInScope(ctx: WriteContext, scope: CloudScope, id: string, targetId: string, opts: { restoring?: boolean; archiving?: boolean } = {}) {
  if (!inScope(scope, targetId)) throw new CloudScopeError("not_found", "找不到要搬去的資料夾。")
  // SEC2-T5 第一道：`_封存` 只接受「封存」動作本身——非負責人／帶領人不能把任何東西搬進 _封存 或它底下的資料夾
  if (!ctx.canUnlockFinance && !opts.archiving && inArchive(scope, targetId)) {
    throw new CloudScopeError("not_allowed", "封存區只能用「封存」放東西進去；要搬進封存的資料夾，請先把它還原。")
  }
  if (scope.folders.has(id)) {
    if (scope.roots.includes(id)) throw new CloudScopeError("not_allowed", "專案資料夾本身不能在這裡搬移。")
    // 不能搬進自己或自己底下。
    for (let cur: string | null | undefined = targetId; cur; cur = scope.folders.get(cur)?.driveParentId) {
      if (cur === id) throw new CloudScopeError("invalid", "不能搬進自己底下的資料夾。")
      if (scope.roots.includes(cur)) break
    }
    const folder = scope.folders.get(id) as FolderRow
    if (folder.driveParentId === targetId) return { id }
    // 搬回封存前的原位＝復原，不算拿掉財務標記（安全驗證 SEC-T3，與檔案同一條）
    if (!opts.restoring) assertFinanceKept(ctx, scope, id, { name: folder.name, parentId: targetId })
    else await assertRestoreKeepsFinance(ctx, scope, id, targetId)
    requireShared(scope, [id, targetId], ctx.confirmShared)
    await ctx.api.moveItem({ id, addParent: targetId, removeParent: folder.driveParentId as string })
    await db.driveFolder.updateMany({ where: { workspaceId: ctx.workspaceId, driveFolderId: id }, data: { driveParentId: targetId, lastSeenAt: new Date() } })
    await audit(ctx, { kind: "move_folder", targetId: id, toPath: `${pathOf(scope, targetId)}/${folder.name}`, fromParentId: folder.driveParentId, toParentId: targetId, oldName: folder.name, newName: null })
    return { id }
  }
  const asset = await findAssetInScope(ctx, scope, id)
  if (asset.driveParentId === targetId) return { id }
  // 26k · Owner #94：財務類資料夾裡的檔只有負責人與帶領人能搬出（從 _封存 搬回封存前的位置不算：那是復原）
  if (!ctx.canUnlockFinance && !opts.restoring && scope.finance.has(asset.driveParentId as string) && !scope.finance.has(targetId)) {
    throw new CloudScopeError("not_allowed", "財務資料夾裡的檔只有負責人與帶領人能搬出。")
  }
  requireShared(scope, [asset.driveParentId as string, targetId], ctx.confirmShared)
  await ctx.api.moveItem({ id, addParent: targetId, removeParent: asset.driveParentId as string })
  await db.operatingAsset.update({ where: { id: asset.id }, data: { driveParentId: targetId } })
  await audit(ctx, { kind: "move_file", targetId: id, toPath: pathOf(scope, targetId), fromParentId: asset.driveParentId, toParentId: targetId, oldName: asset.displayName, newName: null })
  return { id }
}

export async function moveCloudItem(ctx: WriteContext & { id: string; targetId: string }) {
  return moveInScope(ctx, await loadCloudScope(ctx), ctx.id, ctx.targetId)
}

/** 「刪除」＝搬到所在專案資料夾裡的 `_封存`（RES-047 D2）。沒有就先建。 */
export async function archiveCloudItem(ctx: WriteContext & { id: string }) {
  const scope = await loadCloudScope(ctx)
  const parent = scope.folders.has(ctx.id) ? scope.folders.get(ctx.id)?.driveParentId : (await findAssetInScope(ctx, scope, ctx.id)).driveParentId
  if (!inScope(scope, parent)) throw new CloudScopeError("not_found", "找不到這個項目。")
  const root = rootOf(scope, parent)
  let archiveId = (scope.children.get(root) ?? []).find((id) => scope.folders.get(id)?.name === ARCHIVE_FOLDER_NAME)
  if (!archiveId) {
    archiveId = (await ctx.api.findChildFolder(root, ARCHIVE_FOLDER_NAME)) ?? (await ctx.api.createFolder(ARCHIVE_FOLDER_NAME, root)).id
    await db.driveFolder.upsert({
      where: { workspaceId_driveFolderId: { workspaceId: ctx.workspaceId, driveFolderId: archiveId } },
      create: { workspaceId: ctx.workspaceId, driveFolderId: archiveId, driveParentId: root, name: ARCHIVE_FOLDER_NAME, lastSeenAt: new Date() },
      update: { driveParentId: root, removedAt: null, lastSeenAt: new Date() },
    })
    await audit(ctx, { kind: "create_folder", targetId: archiveId, toPath: `${pathOf(scope, root)}/${ARCHIVE_FOLDER_NAME}`, fromParentId: null, toParentId: root, oldName: null, newName: ARCHIVE_FOLDER_NAME })
    scope.folders.set(archiveId, { driveFolderId: archiveId, driveParentId: root, name: ARCHIVE_FOLDER_NAME, webViewLink: null })
    scope.children.set(root, [...(scope.children.get(root) ?? []), archiveId])
    // 剛建的 _封存 沒有明確標記：照名稱算財務類（cloudFinanceIds 同一條），封存財務檔不算搬出
    if (isFinanceCloudFolder({ name: ARCHIVE_FOLDER_NAME })) scope.finance.add(archiveId)
  }
  if (ctx.id === archiveId) throw new CloudScopeError("not_allowed", "封存資料夾本身不能封存。")
  return moveInScope(ctx, scope, ctx.id, archiveId, { archiving: true })
}

/**
 * 從 `_封存` 搬回（P-11 第 10 輪）：回到封存前所在的資料夾（drive_actions 記得從哪裡搬來）；
 * 那個資料夾已經不在範圍裡就回專案資料夾本身。只收「現在就在 _封存 正下方」的項目。
 */
export async function unarchiveCloudItem(ctx: WriteContext & { id: string }) {
  const scope = await loadCloudScope(ctx)
  const parent = scope.folders.has(ctx.id) ? scope.folders.get(ctx.id)?.driveParentId : (await findAssetInScope(ctx, scope, ctx.id)).driveParentId
  if (!inScope(scope, parent)) throw new CloudScopeError("not_found", "找不到這個項目。")
  if (scope.folders.get(parent)?.name !== ARCHIVE_FOLDER_NAME) throw new CloudScopeError("invalid", "這個項目不在 _封存 裡。")
  const last = await db.driveAction.findFirst({
    where: { workspaceId: ctx.workspaceId, targetId: ctx.id, status: "done", toParentId: parent, kind: { in: ["move_file", "move_folder"] } },
    orderBy: { doneAt: "desc" },
    select: { fromParentId: true },
  })
  const from = last?.fromParentId
  const targetId = from && from !== parent && inScope(scope, from) ? from : rootOf(scope, parent)
  // 搬回封存前的那個資料夾＝復原（_封存 算財務類，但這不是把財務檔搬出去）；沒有紀錄退回專案資料夾時照一般規則
  const out = await moveInScope(ctx, scope, ctx.id, targetId, { restoring: targetId === from })
  return { ...out, targetId, path: pathOf(scope, targetId) }
}

export const SENSITIVITY_LABEL: Record<string, string> = { general: "一般", internal: "內部", confidential: "機密" }

/** 改等級（P-11 第 10 輪）：只有看得到機密檔的人（負責人、帶領人）能改，路由那一層先擋。 */
export async function setCloudSensitivity(ctx: WriteContext & { id: string; level: string }) {
  if (!(ctx.level in SENSITIVITY_LABEL)) throw new CloudScopeError("invalid", "不認得這個等級。")
  const scope = await loadCloudScope(ctx)
  const asset = await findAssetInScope(ctx, scope, ctx.id)
  const current = await db.operatingAsset.findUnique({ where: { id: asset.id }, select: { sensitivity: true } })
  const from = current?.sensitivity ?? "general"
  if (from === ctx.level) return { id: ctx.id, level: ctx.level }
  await db.operatingAsset.update({
    where: { id: asset.id },
    data: { sensitivity: ctx.level, sensitivitySource: "human", sensitivityReason: `${seatLabel(ctx.seat)} 在專案頁改為${SENSITIVITY_LABEL[ctx.level]}` },
  })
  await audit(ctx, { kind: "set_sensitivity", targetId: ctx.id, toPath: pathOf(scope, asset.driveParentId as string), fromParentId: asset.driveParentId, toParentId: asset.driveParentId, oldName: from, newName: ctx.level })
  return { id: ctx.id, level: ctx.level }
}

/**
 * 財務類標記（26k · Owner #86）：mark＝true／false 明確標記，null＝照名稱判斷。只改登記簿（雲端沒有這個屬性），
 * 不呼叫 Google；記一列 drive_actions（set_finance）。路由只讓負責人與帶領人呼叫。專案資料夾本身也可以標。
 */
export async function setCloudFinanceLock(ctx: Omit<WriteContext, "api"> & { id: string; mark: boolean | null }) {
  const scope = await loadCloudScope(ctx)
  const folder = scope.folders.get(ctx.id)
  if (!folder) throw new CloudScopeError("not_found", "找不到這個資料夾。")
  const from = typeof folder.financeLock === "boolean" ? folder.financeLock : null
  if (from === ctx.mark) return { id: ctx.id, mark: ctx.mark }
  await db.driveFolder.updateMany({ where: { workspaceId: ctx.workspaceId, driveFolderId: ctx.id }, data: { financeLock: ctx.mark } })
  const label = (v: boolean | null) => (v === null ? "auto" : v ? "finance" : "general")
  await audit(ctx, { kind: "set_finance", targetId: ctx.id, toPath: pathOf(scope, ctx.id), fromParentId: folder.driveParentId, toParentId: folder.driveParentId, oldName: label(from), newName: label(ctx.mark) })
  return { id: ctx.id, mark: ctx.mark }
}

/* ---------- 預覽：R2 備份在系統內看（P-12 第 10 輪） ---------- */

export type CloudPreview =
  | { source: "cloud_only"; kind: PreviewKind; name: string; link: string | null }
  | ({ source: "r2"; kind: PreviewKind; name: string; link: string | null; version: number; sha: string | null; size: number | null; at: Date; url: string | null } & { body: FilePreviewBody | null })

/**
 * 一個雲端檔的預覽。範圍、機密照讀取同一條；沒有 R2 備份（或只有失敗的版本）就回 cloud_only，
 * 畫面只給「在雲端開啟」。圖片／PDF／錄音回短效簽名網址；文件與表格在伺服器抽內容。
 * `download: true` 時只簽附件下載網址（檔名取資產列上的，不收前端送來的）。
 */
export async function getCloudFilePreview(input: {
  workspaceId: string
  projectId: string
  fileId: string
  includeConfidential?: boolean
  includeFinance?: boolean
  download?: boolean
  /** 帶上限的讀取（getObjectBytes）。整個物件不會無上限地讀進記憶體。 */
  read: (bucket: string, key: string, maxBytes: number) => Promise<Buffer>
  sign: (bucket: string, key: string, downloadName?: string) => Promise<string>
}): Promise<CloudPreview> {
  const scope = await loadCloudScope(input)
  const asset = await db.operatingAsset.findFirst({
    where: { workspaceId: input.workspaceId, driveFileId: input.fileId, origin: "drive", deletedAt: null, driveRemovedAt: null },
    select: {
      driveParentId: true,
      sensitivity: true,
      displayName: true,
      driveMimeType: true,
      driveWebViewLink: true,
      versions: { where: { status: "ok" }, orderBy: { seq: "desc" }, take: 1, select: { seq: true, bucket: true, objectKey: true, contentType: true, sha256: true, sizeBytes: true, capturedAt: true } },
    },
  })
  if (!asset || !inScope(scope, asset.driveParentId)) throw new CloudScopeError("not_found", "找不到這個檔案。")
  if (input.includeConfidential === false && asset.sensitivity === "confidential") throw new CloudScopeError("not_found", "找不到這個檔案。")
  if (input.includeFinance === false && scope.finance.has(asset.driveParentId as string)) throw new CloudScopeError("not_found", "找不到這個檔案。")
  const name = asset.displayName
  const link = asset.driveWebViewLink ?? null
  const v = asset.versions[0]
  if (!v || !v.bucket || !v.objectKey) return { source: "cloud_only", kind: previewKind(asset.driveMimeType, name), name, link }
  const kind = previewKind(v.contentType, name)
  const base = { source: "r2" as const, kind, name, link, version: v.seq, sha: v.sha256 ? v.sha256.slice(0, 12) : null, size: v.sizeBytes ?? null, at: v.capturedAt }
  if (input.download) return { ...base, url: await input.sign(v.bucket, v.objectKey, name), body: null }
  if (kind === "image" || kind === "pdf" || kind === "audio" || kind === "video") return { ...base, url: await input.sign(v.bucket, v.objectKey), body: null }
  if (kind === "text" || kind === "office" || kind === "table") {
    // 先看版本列的大小、再帶上限讀（PREVIEW_MAX_BYTES）；太大的回 too_large，不讀。
    return { ...base, url: null, body: await readPreviewBody({ bucket: v.bucket, objectKey: v.objectKey, sizeBytes: v.sizeBytes, contentType: v.contentType, name, read: input.read }) }
  }
  return { ...base, url: null, body: { kind: "unsupported" } }
}

/* ---------- 上傳：先傳 Google，再備份到 R2（RES-047 D4） ---------- */

export async function startCloudUpload(ctx: WriteContext & { folderId: string; name: string; mimeType: string; size: number; origin: string }) {
  const scope = await loadCloudScope(ctx)
  if (!inScope(scope, ctx.folderId)) throw new CloudScopeError("not_found", "找不到這個資料夾。")
  requireShared(scope, [ctx.folderId], ctx.confirmShared)
  if (!Number.isFinite(ctx.size) || ctx.size <= 0) throw new CloudScopeError("invalid", "檔案是空的。")
  const name = cleanName(ctx.name)
  const uploadUrl = await ctx.api.createUploadSession({ name, parentId: ctx.folderId, mimeType: ctx.mimeType, size: ctx.size, origin: ctx.origin })
  return { uploadUrl, name }
}

export async function finishCloudUpload(ctx: WriteContext & { fileId: string; api: DriveOrganizerApi & DriveApi; store: VaultStore }) {
  const scope = await loadCloudScope(ctx)
  const file: DriveFileMeta | null = await ctx.api.getFile(ctx.fileId)
  const parentId = file?.parents?.find((p) => scope.folders.has(p))
  if (!file || file.trashed || !parentId || file.mimeType === FOLDER_MIME) throw new CloudScopeError("not_found", "找不到剛上傳的檔案。")
  const connection = await db.driveConnection.findUnique({ where: { workspaceId: ctx.workspaceId } })
  if (!connection) throw new CloudScopeError("not_found", "公司雲端還沒連線。")
  const report = await captureOneDriveFile({ connection, api: ctx.api, store: ctx.store, file, parentId })
  await audit(ctx, { kind: "upload_file", targetId: file.id, toPath: pathOf(scope, parentId), fromParentId: null, toParentId: parentId, oldName: null, newName: file.name })
  const error = report.errors[0]?.code ?? null
  return { id: file.id, name: file.name, backedUp: report.captured + report.sameContent > 0 || report.tooLarge > 0, tooLarge: report.tooLarge > 0, error }
}

export function cloudErrorStatus(error: unknown): { status: number; code: string; message: string } | null {
  if (error instanceof CloudScopeError) {
    const status = error.code === "not_found" ? 404 : error.code === "needs_shared_confirmation" ? 409 : error.code === "not_allowed" ? 403 : 400
    return { status, code: error.code, message: error.message }
  }
  if (error instanceof DriveApiError) {
    if (error.status === 403) return { status: 403, code: "drive_forbidden", message: "Google 雲端拒絕了這個動作（權限不足）。" }
    if (error.status === 404) return { status: 404, code: "drive_not_found", message: "雲端上找不到這個項目，可能已經被移走。" }
    return { status: 502, code: "drive_error", message: "Google 雲端暫時沒有回應，請再試一次。" }
  }
  return null
}
