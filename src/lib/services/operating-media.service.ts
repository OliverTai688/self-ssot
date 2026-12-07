import "server-only"

import { randomUUID } from "node:crypto"

import { db } from "@/lib/db"
import {
  canListen,
  canRemove,
  canRestore,
  canUpload,
  classifyAudio,
  isArchivedRemoval,
  isAudioMime,
  MEDIA_MAX_BYTES,
  type MediaParent,
  type MediaViewer,
} from "@/lib/operating-media/media-rules"
import { resolveWorkbenchRowId } from "@/lib/services/operating-commands.service"

/**
 * 節奏紀錄與活動的錄音（第 44 輪 · F 線 · Owner 2026-12-07 #68）。由 /api/company/operating/media 呼叫；
 * 檢查腳本直接呼叫並注入假的 R2（MediaStorage）。
 *
 *   - 上傳：伺服器先建一列（status = uploading，key 由伺服器產生）再簽 15 分鐘的上傳網址；瀏覽器直接傳到 R2。
 *     完成時伺服器向 R2 對一次大小與型別（不是音訊、超過 200 MB、大小不符 → failed）。
 *   - 播放與下載：每次查權限才簽 5 分鐘的網址（下載帶附件檔名）。網址不存。
 *   - 誰能聽：上傳的人、該節奏或活動的參與者、負責人；個人節奏只有本人與負責人。規則在 media-rules.ts。
 *   - 刪除：只有上傳的人；30 天內可還原，之後封存。列與 R2 檔案都不刪（這支服務沒有任何刪除）。
 *   - 不做逐字稿、AI 不讀：transcript 不寫，公司 AI 工具庫沒有讀這張表的工具。
 * 看不到的一律回「找不到」，不透露有沒有這一筆、檔名是什麼。
 */

export type MediaActor = { workspaceId: string; profileId: string; seat: string; owner: boolean }
export type MediaStorage = {
  bucket(): string
  uploadUrl(bucket: string, key: string, contentType: string): Promise<string>
  downloadUrl(bucket: string, key: string, downloadName: string | null): Promise<string>
  head(bucket: string, key: string): Promise<{ bytes: number; contentType: string | null } | null>
}
export class MediaError extends Error {
  constructor(
    public code: string,
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
const notFound = () => new MediaError("not_found", 404, "找不到這一筆錄音。")

export type MediaTarget = { type: "session"; rhythmRef: string; date: string } | { type: "occasion"; occasionRef: string }

/** 解析掛在哪裡＋參與者。對不到（或不在這個工作區）一律「找不到」。 */
async function resolveTarget(actor: MediaActor, target: MediaTarget): Promise<{ sessionId: string | null; occasionId: string | null; parent: MediaParent }> {
  if (target.type === "session") {
    if (!target.rhythmRef || !/^\d{4}-\d{2}-\d{2}$/.test(target.date)) throw new MediaError("not_found", 404, "找不到這一次。")
    // 工作台編號推出的主鍵，或（匯入、種子資料）直接存在 workbenchRef 上的那一列
    const rhythm = await db.rhythm.findFirst({ where: { workspaceId: actor.workspaceId, OR: [{ id: resolveWorkbenchRowId("rhythms", target.rhythmRef) }, { workbenchRef: target.rhythmRef }] }, select: { id: true, ownerIds: true, scope: true } })
    if (!rhythm) throw new MediaError("not_found", 404, "找不到這一次。")
    const parent: MediaParent = { kind: "session", scope: rhythm.scope, participants: rhythm.ownerIds }
    const session = await db.rhythmSession.findUnique({ where: { rhythmId_occurrenceDate: { rhythmId: rhythm.id, occurrenceDate: new Date(`${target.date}T00:00:00.000Z`) } }, select: { id: true } })
    return { sessionId: session?.id ?? null, occasionId: null, parent }
  }
  if (!target.occasionRef) throw new MediaError("not_found", 404, "找不到這個活動。")
  const occasion = await db.occasion.findFirst({ where: { workspaceId: actor.workspaceId, OR: [{ id: resolveWorkbenchRowId("occasions", target.occasionRef) }, { workbenchRef: target.occasionRef }] }, select: { id: true, actorIds: true } })
  if (!occasion) throw new MediaError("not_found", 404, "找不到這個活動。")
  return { sessionId: null, occasionId: occasion.id, parent: { kind: "occasion", participants: occasion.actorIds } }
}

/** 一筆錄音掛的地方的參與者（每次都重查，不信前端）。對不到＝null（當作看不到）。 */
async function parentOf(actor: MediaActor, media: { sessionId: string | null; occasionId: string | null }): Promise<MediaParent | null> {
  if (media.sessionId) {
    const s = await db.rhythmSession.findFirst({ where: { id: media.sessionId }, select: { rhythm: { select: { workspaceId: true, ownerIds: true, scope: true } } } })
    if (!s || s.rhythm.workspaceId !== actor.workspaceId) return null
    return { kind: "session", scope: s.rhythm.scope, participants: s.rhythm.ownerIds }
  }
  if (media.occasionId) {
    const o = await db.occasion.findFirst({ where: { id: media.occasionId, workspaceId: actor.workspaceId }, select: { actorIds: true } })
    return o ? { kind: "occasion", participants: o.actorIds } : null
  }
  return null
}

const viewerOf = (actor: MediaActor): MediaViewer => ({ profileId: actor.profileId, seat: actor.seat, owner: actor.owner })
type Row = NonNullable<Awaited<ReturnType<typeof db.operatingMedia.findFirst>>>
function present(row: Row, actor: MediaActor, now: Date) {
  const v = viewerOf(actor)
  return {
    id: row.id,
    filename: row.filename,
    bytes: row.bytes,
    mimeType: row.mimeType,
    uploadedBy: row.uploadedBy,
    createdAt: row.createdAt.toISOString(),
    removed: !!row.removedAt,
    canRemove: !row.removedAt && canRemove(v, row),
    canRestore: canRestore(v, row, now),
  }
}

/** 這一次／這個活動的錄音（只列看得到的）。上傳者另外看得到自己 30 天內刪掉、可以還原的。 */
export async function listMedia(actor: MediaActor, target: MediaTarget, now = new Date()) {
  const t = await resolveTarget(actor, target)
  const v = viewerOf(actor)
  const base = { canUpload: canUpload(v, t.parent) && (target.type === "occasion" || !!t.sessionId), saved: target.type === "occasion" || !!t.sessionId, maxBytes: MEDIA_MAX_BYTES }
  if (!t.sessionId && !t.occasionId) return { ...base, items: [] }
  const rows = await db.operatingMedia.findMany({
    where: { workspaceId: actor.workspaceId, kind: "AUDIO", status: "ready", ...(t.sessionId ? { sessionId: t.sessionId } : { occasionId: t.occasionId }) },
    orderBy: { createdAt: "asc" },
    take: 50,
  })
  const items = rows
    .filter((r) => canListen(v, t.parent, r))
    .filter((r) => !r.removedAt || canRestore(v, r, now))
    .filter((r) => !isArchivedRemoval(r, now))
    .map((r) => present(r, actor, now))
  return { ...base, items }
}

/** 建一列 uploading＋簽上傳網址。不是音訊、超過 200 MB、不是參與者、這一次還沒存 → 拒絕。 */
export async function startUpload(actor: MediaActor, target: MediaTarget, file: { name: unknown; bytes: unknown; mimeType?: unknown }, storage: MediaStorage) {
  const verdict = classifyAudio(file)
  if (!verdict.ok) throw new MediaError(verdict.code, 400, verdict.error)
  const t = await resolveTarget(actor, target)
  if (!canUpload(viewerOf(actor), t.parent)) throw new MediaError("forbidden", 403, "只有參與者能上傳這裡的錄音。")
  if (target.type === "session" && !t.sessionId) throw new MediaError("not_saved", 409, "先存這一次，才能上傳錄音。")
  const bucket = storage.bucket()
  const safe = verdict.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120) || `audio.${verdict.extension}`
  const objectKey = `operating/${actor.workspaceId}/media/${randomUUID()}/${safe}`
  const row = await db.operatingMedia.create({
    data: {
      kind: "AUDIO",
      url: "",
      filename: verdict.name,
      bytes: Number(file.bytes),
      sessionId: t.sessionId,
      occasionId: t.occasionId,
      workspaceId: actor.workspaceId,
      bucket,
      objectKey,
      mimeType: verdict.contentType,
      uploadedBy: actor.seat,
      status: "uploading",
    },
  })
  return { id: row.id, uploadUrl: await storage.uploadUrl(bucket, objectKey, verdict.contentType), contentType: verdict.contentType }
}

/** 上傳完成：只有上傳的人；伺服器向 R2 對大小與型別，對不上就標 failed。 */
export async function finishUpload(actor: MediaActor, id: string, storage: MediaStorage) {
  const row = await db.operatingMedia.findFirst({ where: { id, workspaceId: actor.workspaceId } })
  if (!row || row.uploadedBy !== actor.seat || !row.objectKey || !row.bucket) throw notFound()
  if (row.status === "ready") return { status: "ready" as const }
  if (row.status !== "uploading") throw new MediaError("bad_state", 409, "這一筆上傳已經失敗，請重新上傳。")
  const head = await storage.head(row.bucket, row.objectKey)
  const fail = async (code: string, message: string) => {
    await db.operatingMedia.update({ where: { id: row.id }, data: { status: "failed" } })
    throw new MediaError(code, 422, message)
  }
  if (!head) return fail("missing", "檔案沒有傳上去，請重試。")
  if (head.bytes !== row.bytes || head.bytes > MEDIA_MAX_BYTES) return fail("size_mismatch", "檔案大小對不上，請重新上傳。")
  if (!isAudioMime(head.contentType)) return fail("not_audio", "存進去的不是錄音檔。")
  await db.operatingMedia.update({ where: { id: row.id }, data: { status: "ready" } })
  return { status: "ready" as const }
}

/** 播放或下載：每次查權限才簽 5 分鐘的網址。 */
export async function mediaUrl(actor: MediaActor, id: string, download: boolean, storage: MediaStorage, now = new Date()) {
  const row = await db.operatingMedia.findFirst({ where: { id, workspaceId: actor.workspaceId, status: "ready" } })
  if (!row || !row.objectKey || !row.bucket) throw notFound()
  if (row.removedAt && !canRestore(viewerOf(actor), row, now)) throw notFound()
  const parent = await parentOf(actor, row)
  if (!parent || !canListen(viewerOf(actor), parent, row)) throw notFound()
  return { url: await storage.downloadUrl(row.bucket, row.objectKey, download ? row.filename : null) }
}

/** 上傳的人刪除（30 天內可還原）。別人一律「找不到」。 */
export async function removeMedia(actor: MediaActor, id: string) {
  const row = await db.operatingMedia.findFirst({ where: { id, workspaceId: actor.workspaceId } })
  if (!row || !canRemove(viewerOf(actor), row)) throw notFound()
  if (row.removedAt) return
  await db.operatingMedia.update({ where: { id: row.id }, data: { removedAt: new Date(), removedBy: actor.seat } })
}

/** 上傳的人在 30 天內還原；過了就是封存，不能還原。 */
export async function restoreMedia(actor: MediaActor, id: string, now = new Date()) {
  const row = await db.operatingMedia.findFirst({ where: { id, workspaceId: actor.workspaceId } })
  if (!row || !canRemove(viewerOf(actor), row)) throw notFound()
  if (!row.removedAt) return
  if (!canRestore(viewerOf(actor), row, now)) throw new MediaError("archived", 409, "刪除超過 30 天，已經封存，不能還原。")
  await db.operatingMedia.update({ where: { id: row.id }, data: { removedAt: null, removedBy: null } })
}
