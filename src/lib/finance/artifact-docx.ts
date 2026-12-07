/**
 * 確認文件的 Word 檔（RES-048 ART-2、ART-3；PLN-077 第 15 輪）。
 *
 * - 產生：系統預設範本（Owner：獎金單、預算單先用系統預設範本）。範本在這裡用 PizZip 組出來，
 *   每一欄包在 tag = yz:<key> 的 Word 內容控制項裡，再用 docxtemplater 核心（MIT）把已知的數字填進 {tag}。
 *   docxtemplater 的 {tag} 只做取值、不執行程式（RES-048 §3：不用 docx-templates，因為範本可執行 JS）。
 * - 讀回：上傳的定稿解開 word/document.xml，讀內容控制項（確定性）；讀不到時交給呼叫端走 AI（附頁碼＋原文引句）。
 *
 * 只在伺服器用（route handler／service）；檢查腳本也直接呼叫。
 */

import Docxtemplater from "docxtemplater"
import PizZip from "pizzip"

import { inflateRawSync } from "node:zlib"

import {
  ARTIFACT_KINDS,
  DocxScanError,
  SDT_PREFIX,
  scanDocx,
  type ArtifactKind,
  type ContentControl,
} from "./confirmation-layer"

/** 上傳上限：定稿是一兩頁的表單，2 MB 綽綽有餘。 */
export const ARTIFACT_MAX_BYTES = 2 * 1024 * 1024
/** 解壓後 document.xml 的上限：擋壓縮炸彈。 */
const MAX_DOCUMENT_XML_BYTES = 4 * 1024 * 1024

export class ArtifactFileError extends Error {}

const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

const FONT = `<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Microsoft JhengHei"/>`
const run = (text: string, bold = false, size = 22) =>
  `<w:r><w:rPr>${FONT}${bold ? "<w:b/>" : ""}<w:sz w:val="${size}"/></w:rPr><w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r>`
const para = (inner: string) => `<w:p>${inner}</w:p>`
let sdtId = 100
const sdt = (tag: string, alias: string, placeholder: string, bold = false) =>
  `<w:sdt><w:sdtPr><w:alias w:val="${xmlEsc(alias)}"/><w:tag w:val="${SDT_PREFIX}${xmlEsc(tag)}"/><w:id w:val="${++sdtId}"/></w:sdtPr><w:sdtContent>${run(placeholder, bold)}</w:sdtContent></w:sdt>`
const cell = (inner: string, width: number) =>
  `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>${para(inner)}</w:tc>`

/** 系統預設範本的 document.xml（裡面是 docxtemplater 的 {tag}）。 */
function templateDocumentXml(kind: ArtifactKind): string {
  const def = ARTIFACT_KINDS[kind]
  const meta = [
    ["kind", "文件類型", "{m_kind}"],
    ["project", "專案代號", "{m_project}"],
    ...(def.needsSeat ? [["seat", "對象", "{m_seat}"]] : []),
    ...(def.needsItem ? [["item", "里程碑", "{m_item}"]] : []),
    ["period", "期間", "{m_period}"],
  ]
  const rows = def.fields
    .map((f) => `<w:tr>${cell(run(f.label), 3600)}${cell(sdt(f.key, f.label, `{f_${f.key}}`, true), 5400)}</w:tr>`)
    .join("")
  const border = `<w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((b) => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>`).join("")}</w:tblBorders>`
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
${para(run(`圓展 ${def.label}`, true, 32))}
${para(run("{m_title}", false, 22))}
${meta.map(([k, label, ph]) => para(run(`${label}：`) + sdt("meta." + k, label, ph))).join("")}
<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/>${border}</w:tblPr><w:tblGrid><w:gridCol w:w="3600"/><w:gridCol w:w="5400"/></w:tblGrid>${rows}</w:tbl>
${para(run("灰框裡的欄位會在上傳定稿後自動讀回；請只改框內的值，不要刪掉框。", false, 18))}
${para(run("系統預設範本 v{m_template} · 產生於 {m_generated}", false, 16))}
<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>
</w:body></w:document>`
}

/** 系統預設範本（.docx bytes）。 */
export function buildDefaultTemplate(kind: ArtifactKind): Buffer {
  const zip = new PizZip()
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
  )
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
  )
  zip.file("word/document.xml", templateDocumentXml(kind))
  return zip.generate({ type: "nodebuffer", compression: "DEFLATE" }) as Buffer
}

export const TEMPLATE_VERSION = 1

export type RenderInput = {
  kind: ArtifactKind
  title: string
  project: string
  seat?: string | null
  /** 驗收單的里程碑代號（第 43 輪） */
  item?: string | null
  period: string
  /** 欄位 key → 值（數字欄會加千分位）；沒有就留空讓人填 */
  values: Record<string, number | string | null | undefined>
  generatedAt?: Date
}

/** 用 docxtemplater 把已知的值填進系統預設範本。 */
export function renderArtifactDocx(input: RenderInput): Buffer {
  const def = ARTIFACT_KINDS[input.kind]
  const zip = new PizZip(buildDefaultTemplate(input.kind))
  const doc = new Docxtemplater(zip, { paragraphLoop: true, linebreaks: true, nullGetter: () => "" })
  const data: Record<string, string> = {
    m_kind: input.kind,
    m_title: input.title,
    m_project: input.project,
    m_seat: input.seat ?? "",
    m_item: input.item ?? "",
    m_period: input.period,
    m_template: String(TEMPLATE_VERSION),
    m_generated: (input.generatedAt ?? new Date()).toISOString().slice(0, 10),
  }
  for (const f of def.fields) {
    const v = input.values[f.key]
    data[`f_${f.key}`] = v == null || v === "" ? "" : typeof v === "number" ? v.toLocaleString("en-US") : String(v)
  }
  doc.render(data)
  return doc.getZip().generate({ type: "nodebuffer", compression: "DEFLATE" }) as Buffer
}

export type DocxReading = { documentXml: string; controls: ContentControl[]; paragraphs: Array<{ page: number; text: string }> }

/** zip 的上限（第 15 輪安全修正 B2）：條目數、宣告的單檔與總和大小；實際解壓另以 maxOutputLength 截斷，不信檔頭。 */
export const ZIP_LIMITS = { maxEntries: 2000, maxEntryBytes: 10 * 1024 * 1024, maxTotalBytes: 30 * 1024 * 1024 }

/**
 * 只取出 word/document.xml：自己讀 zip 中央目錄（不整包解壓），宣告大小先擋；
 * 解壓用 zlib.inflateRawSync 的 maxOutputLength，超過 4 MB 立刻中止——檔頭寫多少都沒用，記憶體有上限。
 */
function documentXmlOf(bytes: Buffer): string {
  const u16 = (o: number) => bytes.readUInt16LE(o)
  const u32 = (o: number) => bytes.readUInt32LE(o)
  // 中央目錄結尾（EOCD）：從檔尾往前找，最多 64 KB 註解
  let eocd = -1
  for (let o = bytes.length - 22; o >= Math.max(0, bytes.length - 22 - 65535); o--) {
    if (u32(o) === 0x06054b50) { eocd = o; break }
  }
  if (eocd < 0) throw new ArtifactFileError("檔案打不開，請確認是 Word 存的 .docx。")
  const entries = u16(eocd + 10)
  const cdSize = u32(eocd + 12)
  const cdOffset = u32(eocd + 16)
  if (entries > ZIP_LIMITS.maxEntries) throw new ArtifactFileError("檔案內的項目過多。")
  if (cdOffset + cdSize > bytes.length) throw new ArtifactFileError("檔案打不開，請確認是 Word 存的 .docx。")
  let at = cdOffset
  let total = 0
  let doc: { method: number; comp: number; size: number; local: number } | null = null
  for (let k = 0; k < entries; k++) {
    if (at + 46 > bytes.length || u32(at) !== 0x02014b50) throw new ArtifactFileError("檔案打不開，請確認是 Word 存的 .docx。")
    const method = u16(at + 10)
    const comp = u32(at + 20)
    const size = u32(at + 24)
    const nameLen = u16(at + 28)
    const extraLen = u16(at + 30)
    const commentLen = u16(at + 32)
    const local = u32(at + 42)
    if (at + 46 + nameLen > bytes.length) throw new ArtifactFileError("檔案打不開，請確認是 Word 存的 .docx。")
    const name = bytes.toString("utf8", at + 46, at + 46 + nameLen)
    if (comp === 0xffffffff || size === 0xffffffff) throw new ArtifactFileError("不支援這種壓縮格式。")
    if (size > ZIP_LIMITS.maxEntryBytes) throw new ArtifactFileError("檔案內容過大。")
    total += size
    if (total > ZIP_LIMITS.maxTotalBytes) throw new ArtifactFileError("檔案內容過大。")
    if (name === "word/document.xml") doc = { method, comp, size, local }
    at += 46 + nameLen + extraLen + commentLen
  }
  if (!doc) throw new ArtifactFileError("這不是 Word 文件（找不到內文）。")
  if (doc.size > MAX_DOCUMENT_XML_BYTES) throw new ArtifactFileError("文件內容過大。")
  if (doc.local + 30 > bytes.length || u32(doc.local) !== 0x04034b50) throw new ArtifactFileError("檔案打不開，請確認是 Word 存的 .docx。")
  const start = doc.local + 30 + u16(doc.local + 26) + u16(doc.local + 28)
  if (start + doc.comp > bytes.length) throw new ArtifactFileError("檔案打不開，請確認是 Word 存的 .docx。")
  const data = bytes.subarray(start, start + doc.comp)
  let out: Buffer
  if (doc.method === 0) {
    if (data.length > MAX_DOCUMENT_XML_BYTES) throw new ArtifactFileError("文件內容過大。")
    out = data
  } else if (doc.method === 8) {
    try {
      out = inflateRawSync(data, { maxOutputLength: MAX_DOCUMENT_XML_BYTES })
    } catch (error) {
      if (error instanceof RangeError || (error as { code?: string })?.code === "ERR_BUFFER_TOO_LARGE") throw new ArtifactFileError("文件內容過大。")
      throw new ArtifactFileError("檔案打不開，請確認是 Word 存的 .docx。")
    }
  } else throw new ArtifactFileError("不支援這種壓縮格式。")
  return out.toString("utf8")
}

/** 讀上傳的 .docx：不是 zip、沒有 word/document.xml、條目或大小超過上限、解壓後過大、XML 結構異常，一律拒收。 */
export function readArtifactDocx(bytes: Buffer): DocxReading {
  if (!bytes.length || bytes.length > ARTIFACT_MAX_BYTES) throw new ArtifactFileError("檔案太大或是空的（上限 2 MB）。")
  if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new ArtifactFileError("只收 Word 檔（.docx）。")
  const documentXml = documentXmlOf(bytes)
  try {
    const { controls, paragraphs } = scanDocx(documentXml)
    return { documentXml, controls, paragraphs }
  } catch (error) {
    if (error instanceof DocxScanError) throw new ArtifactFileError(error.message)
    throw error
  }
}
