import "server-only"

import Anthropic from "@anthropic-ai/sdk"
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod"
import { z } from "zod"

import { extractOfficeText } from "@/lib/ai/journal-ai/office-text"
import { db } from "@/lib/db"
import { DriveApiError, type DriveOrganizerApi } from "@/lib/drive/drive-api"
import {
  NAMING_RULES,
  SHARED_FOLDER_PATTERN,
  conformsToRule,
  descriptionWithOriginal,
  descriptionWithoutOriginal,
  finalName,
  type NameSuggestion,
} from "@/lib/drive/drive-naming"
import { getObjectBytes } from "@/lib/storage/object-get"
import { acquireSyncLease, releaseSyncLease } from "@/lib/services/drive-vault.service"

/**
 * RES-043 GD-4 第二段：AI 命名。流程和重組一樣，都記在 `drive_actions`（kind = rename_file）：
 *
 * 1. `proposeNames`：讀 R2 副本的內容，請 Claude 依規則提名稱，寫成 planned。這一步不碰雲端。
 * 2. `checkRenameBatch`（試跑）：只讀。逐一確認：
 *    - 檔名在提案後沒被人改過
 *    - 這個帳號改得了名
 *    - R2 有目前版本的副本
 *    - 機密檔要 Owner 另外點頭
 * 3. `applyRenameBatch`：先重跑試跑，再改名。
 *    - 雲端：說明欄寫「原始檔名：…」，appProperties 寫系統編號。
 *    - 登記簿：displayName 改成 AI 名，nameSource 改成 ai，之後同步不會用雲端名稱覆蓋它。
 * 4. `undoRenameBatch`：改回原名，拿掉說明欄那一行。
 *
 * 對客戶共用的資料夾裡的檔，在第 1 步就排除，永遠不會被提案。
 */

export const NAMING_MODEL = "claude-opus-5-5"
const CONTENT_CHARS = 6000
const PDF_MAX = 4 * 1024 * 1024
const IMAGE_MAX = 3.5 * 1024 * 1024
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"])
const CHECK_MARK = "｜試跑："

/* ------------------------------------------------------------------ */
/* 1. 候選檔案                                                          */
/* ------------------------------------------------------------------ */

export type NamingCandidate = {
  assetId: string
  refCode: string
  fileId: string
  name: string
  originalName: string
  mimeType: string | null
  parentId: string | null
  folderPath: string[]
  project: string | null
  modifiedAt: Date | null
  sensitivity: string | null
  bucket: string | null
  objectKey: string | null
  contentType: string | null
}

export async function collectNamingCandidates(input: { workspaceId: string; excludeFolderIds?: string[] }) {
  const connection = await db.driveConnection.findUnique({ where: { workspaceId: input.workspaceId }, select: { rootFolderId: true } })
  if (!connection) throw new Error("drive_not_connected")
  const [folders, assets] = await Promise.all([
    db.driveFolder.findMany({ where: { workspaceId: input.workspaceId, removedAt: null }, select: { driveFolderId: true, driveParentId: true, name: true } }),
    db.operatingAsset.findMany({
      where: { workspaceId: input.workspaceId, origin: "drive", deletedAt: null, driveRemovedAt: null, driveFileId: { not: null } },
      select: {
        id: true,
        refCode: true,
        displayName: true,
        originalName: true,
        driveFileId: true,
        driveParentId: true,
        driveMimeType: true,
        driveModifiedAt: true,
        sensitivity: true,
        versions: { orderBy: { seq: "desc" }, take: 1, select: { status: true, bucket: true, objectKey: true, contentType: true } },
      },
    }),
  ])
  const byId = new Map(folders.map((f) => [f.driveFolderId, f]))
  const excluded = new Set(input.excludeFolderIds ?? [])
  const chain = (id: string | null) => {
    const out: { id: string; name: string }[] = []
    let current = id ? byId.get(id) : undefined
    while (current && current.driveFolderId !== connection.rootFolderId && out.length < 30) {
      out.unshift({ id: current.driveFolderId, name: current.name })
      current = current.driveParentId ? byId.get(current.driveParentId) : undefined
    }
    return out
  }

  const candidates: NamingCandidate[] = []
  const skipped = { shared: 0, conforming: 0 }
  for (const asset of assets) {
    const path = chain(asset.driveParentId)
    if (path.some((f) => excluded.has(f.id) || SHARED_FOLDER_PATTERN.test(f.name))) {
      skipped.shared += 1
      continue
    }
    if (conformsToRule(asset.displayName)) {
      skipped.conforming += 1
      continue
    }
    const version = asset.versions[0]
    const projectFolder = path[0] && /^(1_專案|9_封存)$/.test(path[0].name) ? path[1]?.name ?? null : null
    candidates.push({
      assetId: asset.id,
      refCode: asset.refCode,
      fileId: asset.driveFileId as string,
      name: asset.displayName,
      originalName: asset.originalName ?? asset.displayName,
      mimeType: asset.driveMimeType,
      parentId: asset.driveParentId,
      folderPath: path.map((f) => f.name),
      project: projectFolder ? projectFolder.replace(/^\d{2}B?_/, "") : null,
      modifiedAt: asset.driveModifiedAt,
      sensitivity: asset.sensitivity,
      bucket: version?.status === "ok" ? version.bucket : null,
      objectKey: version?.status === "ok" ? version.objectKey : null,
      contentType: version?.contentType ?? null,
    })
  }
  return { candidates, skipped }
}

/* ------------------------------------------------------------------ */
/* 2. 內容與 Claude                                                     */
/* ------------------------------------------------------------------ */

export type NamingContent =
  | { kind: "text"; text: string }
  | { kind: "pdf"; base64: string }
  | { kind: "image"; mediaType: "image/png" | "image/jpeg" | "image/webp" | "image/gif"; base64: string }

/** 從 R2 副本取一小段內容給 Claude 判斷。讀不到或格式不支援就回 null（只靠檔名與路徑判斷）。 */
export async function loadNamingContent(candidate: NamingCandidate): Promise<NamingContent | null> {
  if (!candidate.bucket || !candidate.objectKey) return null
  const type = (candidate.contentType ?? "").toLowerCase()
  let bytes: Buffer
  try {
    bytes = await getObjectBytes(candidate.bucket, candidate.objectKey, 20 * 1024 * 1024)
  } catch {
    return null
  }
  const office = type.includes("wordprocessingml") ? "docx" : type.includes("spreadsheetml") ? "xlsx" : type.includes("presentationml") ? "pptx" : null
  if (office) {
    try {
      return { kind: "text", text: extractOfficeText(bytes, office).slice(0, CONTENT_CHARS) }
    } catch {
      return null
    }
  }
  if (type === "application/pdf") return bytes.length <= PDF_MAX ? { kind: "pdf", base64: bytes.toString("base64") } : null
  if (IMAGE_TYPES.has(type)) return bytes.length <= IMAGE_MAX ? { kind: "image", mediaType: type as "image/png", base64: bytes.toString("base64") } : null
  if (type.startsWith("text/") || type === "application/json") return { kind: "text", text: bytes.toString("utf8").slice(0, CONTENT_CHARS) }
  return null
}

export type Namer = (candidate: NamingCandidate, content: NamingContent | null) => Promise<NameSuggestion>

const SuggestionSchema = z.object({
  keep: z.boolean(),
  name: z.string(),
  date: z.string().nullable(),
  kind: z.string(),
  reason: z.string(),
  confidence: z.number(),
})

const SYSTEM = `你幫一家台灣的教育科技公司（圓展）整理 Google 雲端的檔案名稱。
${NAMING_RULES}

回傳 JSON：
- keep：原名已經符合規則就 true
- name：新檔名（不含副檔名）
- date：用到的日期 YYYYMMDD，沒有就 null
- kind：文件類型
- reason：一句話說明依據
- confidence：0 到 1`

export class NamingRefusedError extends Error {}

/** 正式用的命名者：Claude Opus 5.5，低 effort（命名是短而明確的工作）。 */
export function claudeNamer(client: Anthropic, model = NAMING_MODEL): Namer {
  return async (candidate, content) => {
    const blocks: Anthropic.ContentBlockParam[] = []
    if (content?.kind === "pdf") blocks.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: content.base64 } })
    if (content?.kind === "image") blocks.push({ type: "image", source: { type: "base64", media_type: content.mediaType, data: content.base64 } })
    const meta = [
      `原始檔名：${candidate.originalName}`,
      candidate.name !== candidate.originalName ? `目前檔名：${candidate.name}` : null,
      `所在資料夾：${candidate.folderPath.join(" / ") || "（根目錄）"}`,
      candidate.project ? `專案簡稱：${candidate.project}` : "不屬於單一專案（公司層）",
      `最後修改日：${candidate.modifiedAt ? candidate.modifiedAt.toISOString().slice(0, 10).replace(/-/g, "") : "不明"}`,
      `格式：${candidate.mimeType ?? "不明"}`,
      content?.kind === "text" ? `\n內容節錄：\n${content.text}` : content ? "" : "\n（沒有內容可讀，只能依檔名與資料夾判斷）",
    ]
      .filter((line) => line !== null)
      .join("\n")
    blocks.push({ type: "text", text: meta })
    const response = await client.messages.parse({
      model,
      max_tokens: 4000,
      system: SYSTEM,
      output_config: { effort: "low", format: zodOutputFormat(SuggestionSchema) },
      messages: [{ role: "user", content: blocks }],
    })
    if (response.stop_reason === "refusal") throw new NamingRefusedError("refusal")
    if (!response.parsed_output) throw new Error("no_parsed_output")
    return response.parsed_output
  }
}

/* ------------------------------------------------------------------ */
/* 3. 提案                                                              */
/* ------------------------------------------------------------------ */

export async function proposeNames(input: {
  workspaceId: string
  batchId: string
  candidates: NamingCandidate[]
  namer: Namer
  loadContent?: (candidate: NamingCandidate) => Promise<NamingContent | null>
  concurrency?: number
  log?: (line: string) => void
}) {
  const log = input.log ?? (() => {})
  const load = input.loadContent ?? loadNamingContent
  // 可以接著跑：已經有提案的檔不再問一次。
  const existing = await db.driveAction.findMany({ where: { batchId: input.batchId }, select: { targetId: true, seq: true } })
  const done = new Set(existing.map((row) => row.targetId))
  let seq = existing.reduce((max, row) => Math.max(max, row.seq), 0)
  const summary = { proposed: 0, kept: 0, failed: 0, refused: 0, skippedExisting: done.size, renamedForDuplicates: 0 }
  const queue = input.candidates.filter((c) => !done.has(c.fileId))

  const worker = async () => {
    for (let candidate = queue.shift(); candidate; candidate = queue.shift()) {
      try {
        const suggestion = await input.namer(candidate, await load(candidate))
        const name = finalName({ suggestion, originalName: candidate.originalName, currentName: candidate.name, mimeType: candidate.mimeType })
        if (!name) {
          summary.kept += 1
          continue
        }
        seq += 1
        await db.driveAction.create({
          data: {
            workspaceId: input.workspaceId,
            batchId: input.batchId,
            seq,
            kind: "rename_file",
            targetId: candidate.fileId,
            toPath: candidate.folderPath.join("/"),
            fromParentId: candidate.parentId,
            oldName: candidate.name,
            newName: name,
            fileCount: 1,
            checkNote: `${suggestion.kind}｜信心 ${Math.round(suggestion.confidence * 100)}%｜${suggestion.reason}`.slice(0, 500),
          },
        })
        summary.proposed += 1
        log(`+ ${candidate.name} → ${name}`)
      } catch (error) {
        if (error instanceof NamingRefusedError) summary.refused += 1
        else summary.failed += 1
        log(`! ${candidate.name}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
  }
  await Promise.all(Array.from({ length: input.concurrency ?? 4 }, worker))
  summary.renamedForDuplicates = await dedupeProposals({ workspaceId: input.workspaceId, batchId: input.batchId })
  return summary
}

/** 同一個資料夾裡不能出現兩個一樣的新檔名（含沒有要改名的現有檔）：重複的依序加 -2、-3。 */
export async function dedupeProposals(input: { workspaceId: string; batchId: string }): Promise<number> {
  const rows = await db.driveAction.findMany({
    where: { workspaceId: input.workspaceId, batchId: input.batchId, kind: "rename_file", status: { notIn: ["done", "undone"] } },
    orderBy: { seq: "asc" },
  })
  const renaming = new Set(rows.map((r) => r.targetId))
  const siblings = await db.operatingAsset.findMany({
    where: { workspaceId: input.workspaceId, origin: "drive", driveRemovedAt: null, driveParentId: { in: [...new Set(rows.map((r) => r.fromParentId as string))] } },
    select: { driveFileId: true, driveParentId: true, displayName: true },
  })
  const taken = new Map<string, Set<string>>()
  for (const file of siblings) {
    if (renaming.has(file.driveFileId)) continue
    const set = taken.get(file.driveParentId as string) ?? new Set<string>()
    set.add(file.displayName)
    taken.set(file.driveParentId as string, set)
  }
  let changed = 0
  for (const row of rows) {
    const set = taken.get(row.fromParentId as string) ?? new Set<string>()
    let name = row.newName as string
    const ext = name.match(/\.[A-Za-z0-9]{1,5}$/)?.[0] ?? ""
    const base = ext ? name.slice(0, -ext.length) : name
    for (let n = 2; set.has(name); n += 1) name = `${base}-${n}${ext}`
    set.add(name)
    taken.set(row.fromParentId as string, set)
    if (name !== row.newName) {
      await db.driveAction.update({ where: { id: row.id }, data: { newName: name } })
      changed += 1
    }
  }
  return changed
}

/* ------------------------------------------------------------------ */
/* 4. 試跑、執行、復原                                                   */
/* ------------------------------------------------------------------ */

const aiNote = (note: string | null) => (note ?? "").split(CHECK_MARK)[0]

/**
 * R2 的副本是不是雲端目前的內容。一般檔案比內容雜湊（md5）：搬移、改名只會讓雲端版本號增加，內容沒變。
 * Google 文件沒有 md5，比版本號（版本一變，同步就會重新匯出一份）。
 */
export function copyIsCurrent(
  latest: { driveVersion: string | null; driveMd5: string | null },
  registeredVersion: string | null,
  live: { version?: string; md5Checksum?: string } | null,
): boolean {
  if (latest.driveMd5) return !live?.md5Checksum || live.md5Checksum === latest.driveMd5
  return latest.driveVersion === registeredVersion && (!live?.version || live.version === registeredVersion)
}

export async function checkRenameBatch(input: {
  workspaceId: string
  batchId: string
  api: DriveOrganizerApi
  includeConfidential?: boolean
  acceptNoCopy?: string[]
}) {
  const accept = new Set(input.acceptNoCopy ?? [])
  const rows = await db.driveAction.findMany({ where: { workspaceId: input.workspaceId, batchId: input.batchId, kind: "rename_file" }, orderBy: { seq: "asc" } })
  const assets = await db.operatingAsset.findMany({
    where: { workspaceId: input.workspaceId, driveFileId: { in: rows.map((r) => r.targetId as string) } },
    select: { driveFileId: true, driveVersion: true, sensitivity: true, driveRemovedAt: true, versions: { orderBy: { seq: "desc" }, take: 1, select: { status: true, driveVersion: true, driveMd5: true } } },
  })
  const assetBy = new Map(assets.map((a) => [a.driveFileId, a]))
  const now = new Date()
  for (const row of rows) {
    if (row.status === "done" || row.status === "undone") continue
    const blocked: string[] = []
    const access = await input.api.getAccess(row.targetId as string)
    const asset = assetBy.get(row.targetId)
    if (!access || access.trashed || !asset || asset.driveRemovedAt) blocked.push("雲端找不到")
    else {
      if (access.name !== row.oldName) blocked.push("檔名在提案後被改過")
      if (!access.canRename) blocked.push("這個帳號不能改名")
      const latest = asset.versions[0]
      if (latest?.status !== "ok" && !accept.has(row.targetId as string)) blocked.push("R2 沒有副本")
      else if (latest?.status === "ok" && !copyIsCurrent(latest, asset.driveVersion, access)) {
        blocked.push("R2 還沒追上最新版（等下一輪同步）")
      }
    }
    const confidential = asset?.sensitivity === "confidential"
    const status = blocked.length ? "blocked" : confidential && !input.includeConfidential ? "needs_owner" : "ready"
    const outcome = blocked.length ? blocked.join("；") : status === "needs_owner" ? "機密檔，要 Owner 點頭" : "可以改"
    await db.driveAction.update({ where: { id: row.id }, data: { status, checkNote: aiNote(row.checkNote) + CHECK_MARK + outcome, checkedAt: now } })
  }
  return renameSummary(input)
}

async function withLease<T>(workspaceId: string, run: () => Promise<T>) {
  const connection = await db.driveConnection.findUnique({ where: { workspaceId }, select: { id: true } })
  if (!connection) throw new Error("drive_not_connected")
  if (!(await acquireSyncLease(connection.id, 45 * 60 * 1000))) throw new Error("sync_in_progress")
  try {
    return await run()
  } finally {
    await releaseSyncLease(connection.id)
  }
}

export async function applyRenameBatch(input: {
  workspaceId: string
  batchId: string
  api: DriveOrganizerApi
  includeConfidential?: boolean
  acceptNoCopy?: string[]
  log?: (line: string) => void
}) {
  const log = input.log ?? (() => {})
  return withLease(input.workspaceId, async () => {
    await checkRenameBatch(input)
    const rows = await db.driveAction.findMany({ where: { workspaceId: input.workspaceId, batchId: input.batchId, kind: "rename_file" }, orderBy: { seq: "asc" } })
    let done = 0
    for (const row of rows) {
      const allowed = row.status === "ready" || (input.includeConfidential && row.status === "needs_owner")
      if (!allowed || !row.targetId || !row.newName) continue
      try {
        const asset = await db.operatingAsset.findFirst({ where: { workspaceId: input.workspaceId, driveFileId: row.targetId }, select: { id: true, refCode: true, originalName: true } })
        const access = await input.api.getAccess(row.targetId)
        if (!asset || !access || access.name !== row.oldName) throw new Error("changed_since_check")
        await input.api.renameItem({
          id: row.targetId,
          name: row.newName,
          description: descriptionWithOriginal(access.description, asset.originalName ?? row.oldName ?? ""),
          appProperties: { personalOsRef: asset.refCode },
        })
        await db.operatingAsset.update({ where: { id: asset.id }, data: { displayName: row.newName, nameSource: "ai" } })
        await db.driveAction.update({ where: { id: row.id }, data: { status: "done", doneAt: new Date(), error: null } })
        done += 1
        log(`✓ ${row.oldName} → ${row.newName}`)
      } catch (error) {
        const code = error instanceof DriveApiError ? `${error.status}_${error.reason}` : (error as Error)?.message ?? "unknown"
        await db.driveAction.update({ where: { id: row.id }, data: { status: "failed", error: code } })
        log(`✗ ${row.oldName}: ${code}`)
        return { done, failedAt: row.seq, error: code, ...(await renameSummary(input)) }
      }
    }
    return { done, failedAt: null, error: null, ...(await renameSummary(input)) }
  })
}

export async function undoRenameBatch(input: { workspaceId: string; batchId: string; api: DriveOrganizerApi; seqs?: number[]; log?: (line: string) => void }) {
  const log = input.log ?? (() => {})
  return withLease(input.workspaceId, async () => {
    const rows = (await db.driveAction.findMany({ where: { workspaceId: input.workspaceId, batchId: input.batchId, kind: "rename_file", status: "done" }, orderBy: { seq: "desc" } })).filter(
      (row) => !input.seqs || input.seqs.includes(row.seq),
    )
    let undone = 0
    for (const row of rows) {
      if (!row.targetId || !row.oldName) continue
      const access = await input.api.getAccess(row.targetId)
      if (!access || access.name !== row.newName) {
        await db.driveAction.update({ where: { id: row.id }, data: { error: "renamed_after_apply" } })
        log(`✗ ${row.newName} 之後又被改過名，略過`)
        continue
      }
      await input.api.renameItem({ id: row.targetId, name: row.oldName, description: descriptionWithoutOriginal(access.description) })
      await db.operatingAsset.updateMany({ where: { workspaceId: input.workspaceId, driveFileId: row.targetId }, data: { displayName: row.oldName, nameSource: "original" } })
      await db.driveAction.update({ where: { id: row.id }, data: { status: "undone", undoneAt: new Date() } })
      undone += 1
      log(`↺ ${row.newName} → ${row.oldName}`)
    }
    return { undone, ...(await renameSummary(input)) }
  })
}

export async function renameSummary(input: { workspaceId: string; batchId: string }) {
  const rows = await db.driveAction.findMany({ where: { workspaceId: input.workspaceId, batchId: input.batchId, kind: "rename_file" }, orderBy: { seq: "asc" } })
  const byStatus: Record<string, number> = {}
  for (const row of rows) byStatus[row.status] = (byStatus[row.status] ?? 0) + 1
  return {
    batchId: input.batchId,
    proposals: rows.length,
    byStatus,
    rows: rows.map((row) => ({ seq: row.seq, status: row.status, path: row.toPath, oldName: row.oldName, newName: row.newName, note: row.error ?? row.checkNote })),
  }
}
