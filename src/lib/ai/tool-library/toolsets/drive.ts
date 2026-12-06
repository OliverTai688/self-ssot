/**
 * 雲端資料夾工具組（新版介面 A-03，PLN-077 第 18 輪；RES-042 §3：同一個公司 AI，多一組工具）。
 *
 * 只有「工作模式」而且連結了專案雲端資料夾的對話才拿得到（operating-ai.service.ts 的 runtimeFor）。
 * 工具本身不碰資料庫：伺服器在每一輪開始時用提問者的權限算好 DriveToolClient（drive-work.service.ts）——
 *   - 參與檢查與機密檔：projectDriveAccess／canViewProject／canSeeConfidential（與專案頁雲端資料夾同一條）
 *   - 範圍：只列連結的那個資料夾（含子資料夾），不在範圍裡的檔案一律當不存在
 *   - 讀檔：回傳 asset_ref 記號，送出前由 attachments.ts 依既有規則換成內容（canSeatReadAsset、大小上限、對話總量上限）
 * 沒有寫入工具：存回雲端是人在文件草稿上按「存到雲端」，走雲端資料夾既有的上傳與客戶共用 409 確認。
 */
import { z } from "zod"

import { toolError, type SentRef, type ToolContext, type ToolDef, type ToolOutcome } from "../types"

export type DriveToolFile = { ref: string; name: string; original: string | null; kind: string; modifiedAt: string | null; folder: string }

/** 每一輪由伺服器建好（已套參與、機密、範圍）；工具只從這裡拿資料。 */
export type DriveToolClient = {
  projectName: string
  folderPath: string
  shared: boolean
  files: DriveToolFile[]
}

const RESULT_CAP = 20_000
const READABLE = /\.(pdf|png|jpe?g|webp|gif|txt|md|csv|json|docx|xlsx|pptx)$/i

export const DRIVE_AI_TOOLS = [
  {
    name: "list_drive_files",
    description: "列出這個工作對話連結的專案雲端資料夾裡的檔案（含子資料夾）：AI 檔名、原始檔名、類型、修改日、所在資料夾。回傳每個檔案的 cite（asset: 開頭）。只列提問者看得到的。",
    strict: true,
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["query"],
      properties: { query: { type: "string", description: "檔名關鍵字；全部列出則空字串" } },
    },
  },
  {
    name: "read_drive_file",
    description: "讀連結資料夾裡一個檔案的內容（PDF、圖片、Word、Excel、PowerPoint、文字）。cite 要用 list_drive_files 回的 asset: cite。引用 PDF 時附頁碼。",
    strict: true,
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["cite"],
      properties: { cite: { type: "string", description: "檔案的 cite，例如 asset:DRV-…" } },
    },
  },
] as const

const INPUTS = {
  list_drive_files: z.object({ query: z.string().max(80) }),
  read_drive_file: z.object({ cite: z.string().max(200) }),
}
type Name = keyof typeof INPUTS

const cite = (f: DriveToolFile) => `asset:${f.ref}`

function guarded(name: Name, ctx: ToolContext): DriveToolClient | ToolOutcome {
  return ctx.drive ?? toolError(name, "這個對話沒有連結雲端資料夾。")
}

const RUNS: { [K in Name]: (ctx: ToolContext, input: z.infer<(typeof INPUTS)[K]>) => ToolOutcome } = {
  list_drive_files(ctx, input) {
    const d = guarded("list_drive_files", ctx)
    if ("isError" in d) return d
    const q = input.query.trim().toLowerCase()
    const hit = d.files.filter((f) => !q || f.name.toLowerCase().includes(q) || (f.original ?? "").toLowerCase().includes(q))
    const content = JSON.stringify({
      folder: d.folderPath,
      shared_with_client: d.shared,
      files: hit.slice(0, 200).map((f) => ({ cite: cite(f), name: f.name, original: f.original, kind: f.kind, modified: f.modifiedAt, folder: f.folder })),
    })
    const refs: SentRef[] = hit.slice(0, 200).map((f) => ({ cite: cite(f), label: `檔案 · ${f.name}`, chars: 0 }))
    return {
      content: content.length > RESULT_CAP ? content.slice(0, RESULT_CAP) : content,
      isError: false,
      refs,
      step: { tool: "list_drive_files", label: `讀資料夾 ${d.files.length} 個檔案`, hits: hit.length },
    }
  },
  read_drive_file(ctx, input) {
    const d = guarded("read_drive_file", ctx)
    if ("isError" in d) return d
    const f = d.files.find((x) => cite(x) === input.cite)
    if (!f) return toolError("read_drive_file", `連結的資料夾裡沒有這個檔案（或你沒有權限）：${input.cite}`)
    if (!READABLE.test(f.name) && !READABLE.test(f.original ?? "")) return toolError("read_drive_file", `「${f.name}」這種檔案還讀不了內容。`)
    return {
      content: JSON.stringify({ cite: cite(f), name: f.name, note: "檔案內容附在這則結果裡。引用時用這個 cite；PDF 請附頁碼。" }),
      isError: false,
      refs: [{ cite: cite(f), label: `檔案 · ${f.name}`, chars: 0 }],
      step: { tool: "read_drive_file", label: `讀「${f.name}」`, hits: 1 },
      blocks: [{ type: "asset_ref", ref: f.ref, title: f.name }],
    }
  },
}

const META: Record<Name, Pick<ToolDef, "id" | "toolset" | "label" | "kind" | "risk" | "dataClass">> = {
  list_drive_files: { id: "drive.list", toolset: "drive", label: "列雲端資料夾的檔案", kind: "read", risk: "low", dataClass: "company" },
  read_drive_file: { id: "drive.read", toolset: "drive", label: "讀雲端資料夾的檔案", kind: "read", risk: "medium", dataClass: "company" },
}

function defFor<K extends Name>(definition: (typeof DRIVE_AI_TOOLS)[number] & { name: K }): ToolDef {
  const name = definition.name
  return { ...META[name], definition, input: INPUTS[name], run: (ctx, input) => RUNS[name](ctx, input as z.infer<(typeof INPUTS)[K]>) }
}

export const DRIVE_TOOL_DEFS: ToolDef[] = DRIVE_AI_TOOLS.map((d) => defFor(d))

/** 工作模式加在系統提示後面（聊天模式的提示與快取不變）。 */
export const DRIVE_PROMPT_ADDENDUM = `

工作模式（連結了專案雲端資料夾）
- 使用者要你依專案的真實文件回答或草擬時，先用 list_drive_files 看有哪些版本，再用 read_drive_file 讀需要的那幾份；不要一次讀全部。
- 引用檔案用 ⟦asset:…⟧，PDF 附頁碼。你只能讀，不能改或存檔：要產出文件時，請使用者按輸入框的「生成文件」選範本。`
