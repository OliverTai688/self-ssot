/**
 * 檔案在系統內預覽（P-12，新版介面第 10 輪）。
 *
 * 只處理「已經從 R2 讀出來的位元組」要怎麼給畫面看；權限、範圍、簽網址都在呼叫端（伺服器）做完。
 *
 *   圖片／PDF／錄音／影片 → 回 `media`，畫面用短效簽名網址直接顯示（瀏覽器自己的檢視器）
 *   Word／Markdown／純文字 → 抽出內文（唯讀）
 *   Excel／CSV            → 前 200 列表格
 *   Google 原生檔          → 只在雲端（沒有可預覽的備份時由呼叫端回 cloud_only）
 *
 * 檔案是使用者上傳的，不可信：文字與列數都有上限，Office 檔沿用 office-text 的 zip bomb 防護。
 */
import { capText, extractOfficeText } from "@/lib/ai/journal-ai/office-text"

export const PREVIEW_MAX_ROWS = 200
export const PREVIEW_MAX_TEXT = 60_000
/** 伺服器為了預覽最多讀進記憶體的位元組（與 attachments／drive-naming 的 getObjectBytes 上限一致）。 */
export const PREVIEW_MAX_BYTES = 20 * 1024 * 1024
/** 純文字／CSV 只解碼開頭這一段：夠畫 200 列或 6 萬字，不把整個檔轉成字串。 */
const PREVIEW_TEXT_BYTES = 2 * 1024 * 1024
const PREVIEW_MAX_COLS = 30

export type PreviewKind = "image" | "pdf" | "audio" | "video" | "text" | "office" | "table" | "google" | "other"

export type FilePreviewBody =
  | { kind: "text"; text: string; truncated: boolean }
  | { kind: "table"; rows: string[][]; truncated: boolean; sheet: string | null }
  | { kind: "too_large"; limitBytes: number }
  | { kind: "unsupported" }

const extOf = (name: string) => (name.match(/\.([A-Za-z0-9]{1,5})$/)?.[1] ?? "").toLowerCase()

/** 依格式決定畫面怎麼顯示。contentType 是存進 R2 時的格式（Google 文件匯出後是 Office 格式）。 */
export function previewKind(contentType: string | null | undefined, name: string): PreviewKind {
  const mime = (contentType ?? "").toLowerCase()
  const ext = extOf(name)
  if (mime.startsWith("application/vnd.google-apps.")) return "google"
  if (mime.startsWith("image/") || ["png", "jpg", "jpeg", "gif", "webp", "heic"].includes(ext)) return "image"
  if (mime === "application/pdf" || ext === "pdf") return "pdf"
  if (mime.startsWith("audio/") || ["m4a", "mp3", "wav", "aac"].includes(ext)) return "audio"
  if (mime.startsWith("video/") || ["mp4", "mov", "webm"].includes(ext)) return "video"
  if (/spreadsheetml|ms-excel/.test(mime) || ext === "xlsx") return "table"
  if (mime === "text/csv" || ext === "csv") return "table"
  if (/wordprocessingml|presentationml/.test(mime) || ext === "docx" || ext === "pptx") return "office"
  if (mime.startsWith("text/") || /markdown|json/.test(mime) || ["md", "txt", "json"].includes(ext)) return "text"
  return "other"
}

/** 簡單的 CSV 切法：支援雙引號包起來的欄位與 "" 跳脫。 */
export function parseCsv(text: string, maxRows = PREVIEW_MAX_ROWS): { rows: string[][]; truncated: boolean } {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ""
  let quoted = false
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') (cell += '"'), (i += 1)
      else if (ch === '"') quoted = false
      else cell += ch
      continue
    }
    if (ch === '"') quoted = true
    else if (ch === ",") (row.push(cell), (cell = ""))
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i += 1
      row.push(cell)
      cell = ""
      rows.push(row.slice(0, PREVIEW_MAX_COLS))
      row = []
      if (rows.length > maxRows) return { rows: rows.slice(0, maxRows), truncated: true }
    } else cell += ch
  }
  if (cell || row.length) rows.push([...row, cell].slice(0, PREVIEW_MAX_COLS))
  return { rows: rows.slice(0, maxRows), truncated: rows.length > maxRows }
}

/** xlsx：office-text 抽出的是「## 工作表：名稱」＋每列以 tab 分隔；只取第一張表的前 200 列。 */
function xlsxRows(text: string, maxRows = PREVIEW_MAX_ROWS): { rows: string[][]; truncated: boolean; sheet: string | null } {
  const blocks = text.split(/\n(?=## 工作表：)/)
  const first = blocks[0] ?? ""
  const lines = first.split("\n")
  const sheet = lines[0]?.startsWith("## 工作表：") ? lines.shift()!.slice("## 工作表：".length).trim() : null
  const body = lines.filter((l) => l.length)
  return { rows: body.slice(0, maxRows).map((l) => l.split("\t").slice(0, PREVIEW_MAX_COLS)), truncated: body.length > maxRows || blocks.length > 1, sheet }
}

/** 位元組 → 畫面要的內容（只處理要伺服器抽內容的格式；圖片／PDF 等用簽名網址）。 */
export function previewFromBytes(input: { bytes: Buffer; contentType: string | null | undefined; name: string }): FilePreviewBody {
  const kind = previewKind(input.contentType, input.name)
  const ext = extOf(input.name)
  if (input.bytes.length > PREVIEW_MAX_BYTES) return { kind: "too_large", limitBytes: PREVIEW_MAX_BYTES }
  const head = () => input.bytes.subarray(0, PREVIEW_TEXT_BYTES).toString("utf8")
  try {
    if (kind === "table") {
      if (ext === "csv" || (input.contentType ?? "").includes("csv")) {
        const { rows, truncated } = parseCsv(head().replace(/^\uFEFF/, ""))
        return { kind: "table", rows, truncated: truncated || input.bytes.length > PREVIEW_TEXT_BYTES, sheet: null }
      }
      const { rows, truncated, sheet } = xlsxRows(extractOfficeText(input.bytes, "xlsx"))
      return { kind: "table", rows, truncated, sheet }
    }
    if (kind === "office") {
      const text = extractOfficeText(input.bytes, ext === "pptx" || /presentationml/.test(input.contentType ?? "") ? "pptx" : "docx")
      return { kind: "text", text: text.slice(0, PREVIEW_MAX_TEXT), truncated: text.length > PREVIEW_MAX_TEXT }
    }
    if (kind === "text") {
      const text = capText(head())
      return { kind: "text", text: text.slice(0, PREVIEW_MAX_TEXT), truncated: text.length > PREVIEW_MAX_TEXT || input.bytes.length > PREVIEW_TEXT_BYTES }
    }
  } catch {
    return { kind: "unsupported" }
  }
  return { kind: "unsupported" }
}

/**
 * 要伺服器抽內容的格式：先看版本列記的大小，超過上限就不讀（回 too_large，畫面請人下載或在雲端開）；
 * 讀取一律帶上限（read 是 getObjectBytes：R2 實際大小超過上限也直接丟錯，不讀進記憶體）。
 */
export async function readPreviewBody(input: {
  bucket: string
  objectKey: string
  sizeBytes: number | null | undefined
  contentType: string | null | undefined
  name: string
  read: (bucket: string, key: string, maxBytes: number) => Promise<Buffer>
}): Promise<FilePreviewBody> {
  if (typeof input.sizeBytes === "number" && input.sizeBytes > PREVIEW_MAX_BYTES) return { kind: "too_large", limitBytes: PREVIEW_MAX_BYTES }
  let bytes: Buffer
  try {
    bytes = await input.read(input.bucket, input.objectKey, PREVIEW_MAX_BYTES)
  } catch (error) {
    if (error instanceof Error && /超過/.test(error.message)) return { kind: "too_large", limitBytes: PREVIEW_MAX_BYTES }
    return { kind: "unsupported" }
  }
  return previewFromBytes({ bytes, contentType: input.contentType, name: input.name })
}
