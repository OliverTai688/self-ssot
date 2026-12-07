/**
 * 節奏紀錄與活動的錄音（第 44 輪 · F 線 · Owner 2026-12-07 #68）—— 不碰資料庫的規則。
 *
 *   - 只收音訊、單檔 200 MB；伺服器驗副檔名與 MIME（前端說的不算），上傳完再向 R2 對一次大小與型別。
 *   - 只播放與下載：不做逐字稿（transcript 一直空著），AI 不讀音檔（公司 AI 工具庫沒有讀錄音的工具）。
 *   - 誰能聽：上傳的人、該節奏或活動的參與者，以及負責人（負責人一律可聽）；個人節奏只有本人與負責人。
 *   - 誰能上傳：負責人、參與者；節奏或活動沒有參與者時照「記這一次」的舊規則（公司節奏誰都能記）。
 *   - 誰能刪：只有上傳的人；刪了 30 天內可還原，之後封存——列與 R2 檔案都不刪（#60 封存類）。
 */

export const MEDIA_MAX_BYTES = 200 * 1024 * 1024
export const MEDIA_RESTORE_DAYS = 30
const DAY = 24 * 60 * 60 * 1000

/** 副檔名 → 存進 R2 的 Content-Type。不在這張表的一律拒絕。 */
export const AUDIO_TYPES: Record<string, string> = {
  m4a: "audio/mp4",
  mp4a: "audio/mp4",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  webm: "audio/webm",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  aac: "audio/aac",
}
/** 瀏覽器或 R2 可能回報的音訊 MIME（其他一律不收）。 */
const AUDIO_MIME = new Set(["audio/mp4", "audio/x-m4a", "audio/m4a", "audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav", "audio/wave", "audio/webm", "audio/ogg", "audio/aac", "audio/x-aac"])

export const isAudioMime = (mime: string | null | undefined) => !!mime && AUDIO_MIME.has(String(mime).split(";")[0].trim().toLowerCase())

export type AudioVerdict = { ok: true; contentType: string; extension: string; name: string } | { ok: false; code: string; error: string }

/** 上傳前的檢查：副檔名在白名單、前端給的 MIME（有給的話）也要是音訊、大小 1 byte～200 MB。 */
export function classifyAudio(input: { name: unknown; bytes: unknown; mimeType?: unknown }): AudioVerdict {
  const name = typeof input.name === "string" ? input.name.replace(/[\r\n\\/]/g, "_").trim().slice(0, 180) : ""
  const ext = (name.match(/\.([a-z0-9]{2,5})$/i)?.[1] ?? "").toLowerCase()
  const contentType = AUDIO_TYPES[ext]
  if (!name || !contentType) return { ok: false, code: "not_audio", error: "只收錄音檔（m4a、mp3、wav、webm、ogg、aac）。" }
  const mime = typeof input.mimeType === "string" ? input.mimeType.trim() : ""
  if (mime && !isAudioMime(mime)) return { ok: false, code: "not_audio", error: "只收錄音檔（m4a、mp3、wav、webm、ogg、aac）。" }
  const bytes = Number(input.bytes)
  if (!Number.isInteger(bytes) || bytes <= 0) return { ok: false, code: "bad_size", error: "檔案大小不對。" }
  if (bytes > MEDIA_MAX_BYTES) return { ok: false, code: "too_large", error: "錄音檔最大 200 MB。" }
  return { ok: true, contentType, extension: ext, name }
}

/** 錄音掛在哪裡：節奏的某一次（公司或個人節奏）或活動。participants 是參與者的 profile id。 */
export type MediaParent = { kind: "session"; scope: "COMPANY" | "PERSONAL"; participants: string[] } | { kind: "occasion"; participants: string[] }
export type MediaViewer = { profileId: string; seat: string; owner: boolean }

/** 能不能聽、能不能下載（Owner #68）。 */
export function canListen(viewer: MediaViewer, parent: MediaParent, media: { uploadedBy: string | null }): boolean {
  if (viewer.owner) return true
  if (media.uploadedBy && media.uploadedBy === viewer.seat) return true
  return parent.participants.includes(viewer.profileId)
}

/** 能不能上傳到這一次／這個活動。 */
export function canUpload(viewer: MediaViewer, parent: MediaParent): boolean {
  if (viewer.owner) return true
  if (parent.participants.includes(viewer.profileId)) return true
  // 沒有參與者：公司節奏與活動照「記這一次」的舊規則（誰都能記）；個人節奏一定有本人，不會走到這裡
  return !parent.participants.length && !(parent.kind === "session" && parent.scope === "PERSONAL")
}

/** 只有上傳的人能刪；還原也只有上傳的人、而且在 30 天內。 */
export const canRemove = (viewer: MediaViewer, media: { uploadedBy: string | null }) => !!media.uploadedBy && media.uploadedBy === viewer.seat
export function canRestore(viewer: MediaViewer, media: { uploadedBy: string | null; removedAt: Date | null }, now: Date): boolean {
  return canRemove(viewer, media) && !!media.removedAt && now.getTime() - media.removedAt.getTime() < MEDIA_RESTORE_DAYS * DAY
}
/** 刪了超過 30 天＝封存：不再列出、不能還原；列與 R2 檔案保留。 */
export const isArchivedRemoval = (media: { removedAt: Date | null }, now: Date) => !!media.removedAt && now.getTime() - media.removedAt.getTime() >= MEDIA_RESTORE_DAYS * DAY
