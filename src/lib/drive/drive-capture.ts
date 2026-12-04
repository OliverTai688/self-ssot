/**
 * 雲端檔案要怎麼存進保險庫的純函式（RES-043 §3、§7.1）。沒有 I/O，驗證腳本直接測。
 */

import type { AssetKind } from "@/lib/ui-data/yuanzhan/operating-assets"

import { FOLDER_MIME, type DriveFileMeta } from "./drive-api"

/**
 * 單檔存進保險庫的上限。函式在記憶體裡算 sha256，所以要有上限；
 * 目前最大的檔（RES-033 盤點）是 75.8 MiB 的 mp3，200 MiB 留了兩倍多的餘裕。
 * 超過的檔登記成 too_large，由 CLI 另外處理，不會默默略過。
 */
export const MAX_CAPTURE_BYTES = 200 * 1024 * 1024

const GOOGLE_PREFIX = "application/vnd.google-apps."

/** Google 原生格式 → 存進保險庫的 Office 格式。官方匯出上限 10 MB（files.export）。 */
export const EXPORT_TARGETS: Record<string, { mimeType: string; extension: string }> = {
  "application/vnd.google-apps.document": {
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    extension: "docx",
  },
  "application/vnd.google-apps.spreadsheet": {
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    extension: "xlsx",
  },
  "application/vnd.google-apps.presentation": {
    mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    extension: "pptx",
  },
  "application/vnd.google-apps.drawing": { mimeType: "application/pdf", extension: "pdf" },
}

export type CapturePlan =
  | { mode: "folder" }
  | { mode: "download" }
  | { mode: "export"; mimeType: string; extension: string }
  | { mode: "skip"; reason: "shortcut" | "unsupported_google_type" | "too_large" }

export function planCapture(file: Pick<DriveFileMeta, "mimeType" | "size">): CapturePlan {
  if (file.mimeType === FOLDER_MIME) return { mode: "folder" }
  if (file.mimeType === "application/vnd.google-apps.shortcut") return { mode: "skip", reason: "shortcut" }
  if (file.mimeType.startsWith(GOOGLE_PREFIX)) {
    const target = EXPORT_TARGETS[file.mimeType]
    // 表單、網站、地圖這些沒有可以下載的內容，只登記、不存檔。
    return target ? { mode: "export", ...target } : { mode: "skip", reason: "unsupported_google_type" }
  }
  if (file.size && Number(file.size) > MAX_CAPTURE_BYTES) return { mode: "skip", reason: "too_large" }
  return { mode: "download" }
}

const DOC_MIME = /(wordprocessingml|msword|opendocument\.text|rtf|^text\/)/
const SHEET_MIME = /(spreadsheetml|ms-excel|opendocument\.spreadsheet|text\/csv)/
const SLIDE_MIME = /(presentationml|ms-powerpoint|opendocument\.presentation)/

/**
 * 雲端檔案歸到哪一種卡片。
 *
 * 跟上傳白名單（`EXTENSION_KINDS`）刻意不同：上傳時拒絕 .doc／.svg 是為了擋住使用者放進來的風險，
 * 而雲端上的檔案已經存在，保險庫的工作是一份不漏地存起來，不是挑。
 * 認不出來的（zip、程式碼…）歸 doc，卡片會退回一般檔案圖示。
 */
export function kindForDriveFile(mimeType: string): AssetKind {
  if (mimeType === "application/vnd.google-apps.document") return "doc"
  if (mimeType === "application/vnd.google-apps.spreadsheet") return "sheet"
  if (mimeType === "application/vnd.google-apps.presentation") return "slide"
  if (mimeType === "application/vnd.google-apps.drawing") return "image"
  if (mimeType === "application/pdf") return "pdf"
  if (mimeType.startsWith("image/")) return "image"
  if (mimeType.startsWith("audio/")) return "audio"
  if (mimeType.startsWith("video/")) return "video"
  if (SHEET_MIME.test(mimeType)) return "sheet"
  if (SLIDE_MIME.test(mimeType)) return "slide"
  if (DOC_MIME.test(mimeType)) return "doc"
  return "doc"
}

/**
 * `operating/{workspaceId}/vault/{assetId}/{sha256}`。
 *
 * 放在 `operating/` 底下，既有的下載授權（`isWellFormedAssetKey`）直接認得；
 * R2 保留鎖只要鎖 `operating/{workspaceId}/vault/` 這個前綴。
 * 檔名不進 key（中文與全形在簽章時會出現原因不明的 403，RES-033 §6）；同內容同 key，天然去重。
 */
export function vaultObjectKey(input: { workspaceId: string; assetId: string; sha256: string }): string {
  if (!/^[0-9a-f]{64}$/.test(input.sha256)) throw new Error("bad_sha256")
  return `operating/${input.workspaceId}/vault/${input.assetId}/${input.sha256}`
}

export type LatestVersion = { status: string; driveVersion: string | null; driveMd5: string | null; sha256: string | null }

/**
 * 這次要不要真的去下載。
 *
 * 雲端 `version` 沒變＝內容沒變，連下載都省掉。版本變了但 md5 一樣（例如只改了檔名或說明），
 * 也不用下載。Google 文件沒有 md5，只能下載下來比 sha256 —— 比的那一步在服務層。
 */
export function shouldFetch(file: Pick<DriveFileMeta, "version" | "md5Checksum">, latest: LatestVersion | null): boolean {
  if (!latest) return true
  // too_large／unsupported 是檔案本身的狀態，版本沒變就不重試，否則每一輪都會多一列一樣的紀錄。
  if (file.version && latest.driveVersion === file.version) return false
  if (latest.status === "ok" && file.md5Checksum && latest.driveMd5 === file.md5Checksum) return false
  return true
}

/** 只有這些狀態會寫成版本列。暫時性的失敗（網路、配額）不寫，下一輪重試。 */
export const PERMANENT_VERSION_STATUSES = ["ok", "too_large", "unsupported"] as const
