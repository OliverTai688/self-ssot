/**
 * 確認層的純函式（RES-048 ART-1～4；PLN-077 第 15 輪 · Owner #2、#3、#9、#31、#49）。
 *
 * 畫面（v5 runtime 的 finance-confirm.source.js 有一份同規則的 JS）、伺服器（operating-artifacts.service.ts、
 * operating-commands.service.ts 的 applyConfirmedFact）、檢查腳本共用這一份規則：
 *
 *   - 兩種確認文件（獎金單、預算單）有哪些欄位、哪幾欄確認後寫進確認層
 *   - 讀取規則：最新一筆未被取代的確認值 → 系統試算（標「試算」）→ 沒有資料；差額小於容差只顯示確認值；
 *     確認後系統試算又變了 → 「確認後有變動」（絕不自動改確認值）
 *   - Word 內容控制項（w:sdt）讀回：範本產生時每一欄包在 tag = yz:<key> 的內容控制項裡，上傳定稿後確定性讀回
 *   - 讀不到內容控制項（例如雲端編輯後被剝掉）時的示範抽取：只依段落文字找「欄名 數字」，附頁碼＋原文引句（#49：
 *     位置不可信時不畫框，只給頁碼與引句）
 *
 * 不碰資料庫、不 import server-only。
 */

import { DOC_TEMPLATES, toMoney } from "@/lib/ai/doc-drafts/templates"

export type ArtifactKind = "bonus" | "budget"

export type ArtifactFieldDef = {
  key: string
  label: string
  type: "money" | "text"
  /** 確認後寫進確認層的欄位代號；沒有＝只是文件內容，不進確認層 */
  fact?: FactField
}

export type FactField = "bonus.amount" | "budget.projectBudget" | "budget.period"

export const FACT_FIELDS: Record<FactField, { kind: ArtifactKind; key: string; label: string; visibility: "subject" | "participants" }> = {
  "bonus.amount": { kind: "bonus", key: "amount", label: "專案獎金", visibility: "subject" },
  "budget.projectBudget": { kind: "budget", key: "projectBudget", label: "專案預算", visibility: "participants" },
  "budget.period": { kind: "budget", key: "period", label: "本期預算", visibility: "participants" },
}

export function isFactField(value: unknown): value is FactField {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(FACT_FIELDS, value)
}

const factOf = (kind: ArtifactKind, key: string): FactField | undefined =>
  (Object.keys(FACT_FIELDS) as FactField[]).find((f) => FACT_FIELDS[f].kind === kind && FACT_FIELDS[f].key === key)

/** 欄位沿用 AI 文件草稿的範本（templates.ts），草稿送來確認層時 key 一對一。 */
export const ARTIFACT_KINDS: Record<ArtifactKind, { label: string; prefix: string; needsSeat: boolean; fields: ArtifactFieldDef[] }> = {
  bonus: {
    label: "獎金單",
    prefix: "BS",
    needsSeat: true,
    fields: DOC_TEMPLATES.bonus.fields.map((f) => ({ key: f.key, label: f.label, type: f.type, ...(factOf("bonus", f.key) ? { fact: factOf("bonus", f.key) } : {}) })),
  },
  budget: {
    label: "預算單",
    prefix: "BG",
    needsSeat: false,
    fields: DOC_TEMPLATES.budget.fields.map((f) => ({ key: f.key, label: f.label, type: f.type, ...(factOf("budget", f.key) ? { fact: factOf("budget", f.key) } : {}) })),
  },
}

export function isArtifactKind(value: unknown): value is ArtifactKind {
  return value === "bonus" || value === "budget"
}

export const isPeriod = (value: unknown): value is string => typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)

/* ------------------------------------------------------------------ */
/* 讀取規則                                                            */
/* ------------------------------------------------------------------ */

export type FactRow = {
  id: string
  f: string
  p: string
  seat?: string | null
  period: string
  value: number
  src: "artifact" | "manual" | "system"
  label?: string
  a?: string | null
  v?: number | null
  sys?: number | null
  by?: string
  at?: string
  self?: boolean
  sup?: string | null
}

export type Effective = {
  /** 畫面顯示的值 */
  value: number | null
  source: "confirmed" | "system" | "none"
  fact: FactRow | null
  system: number | null
  /** 確認值 − 系統試算 */
  diff: number | null
  /** 差額超過容差才並列顯示 */
  showDiff: boolean
  /** 確認後系統試算又變了（不自動改確認值，只標示） */
  drift: boolean
}

/** 預設容差 1%（RES-048 §5.1）；四捨五入差 1 元也不算。 */
export const DEFAULT_TOLERANCE_PCT = 1

export function withinTolerance(a: number, b: number, pct = DEFAULT_TOLERANCE_PCT): boolean {
  const d = Math.abs(a - b)
  return d <= 1 || d <= (Math.abs(b) * pct) / 100
}

export function activeFact(facts: FactRow[], q: { f: string; p: string; seat?: string | null; period?: string | null }): FactRow | null {
  const hits = facts.filter(
    (x) => x && !x.sup && x.f === q.f && x.p === q.p && (q.seat == null || (x.seat ?? null) === q.seat) && (!q.period || x.period === q.period),
  )
  if (!hits.length) return null
  return hits.sort((a, b) => (a.period === b.period ? String(b.at ?? "").localeCompare(String(a.at ?? "")) : b.period.localeCompare(a.period)))[0]
}

export function effectiveValue(
  facts: FactRow[],
  q: { f: string; p: string; seat?: string | null; period?: string | null },
  system: number | null,
  tolerancePct = DEFAULT_TOLERANCE_PCT,
): Effective {
  const fact = activeFact(facts, q)
  if (fact) {
    const diff = system == null ? null : fact.value - system
    const drift = system != null && fact.sys != null && !withinTolerance(system, fact.sys, 0)
    return { value: fact.value, source: "confirmed", fact, system, diff, showDiff: diff != null && !withinTolerance(fact.value, system as number, tolerancePct), drift }
  }
  if (system != null) return { value: system, source: "system", fact: null, system, diff: null, showDiff: false, drift: false }
  return { value: null, source: "none", fact: null, system: null, diff: null, showDiff: false, drift: false }
}

/** 同一把鑰匙（欄位、對象、對象人、期間）的確認歷程，新的在前：被取代的值也留著，可追。 */
export function factHistory(facts: FactRow[], q: { f: string; p: string; seat?: string | null; period: string }): FactRow[] {
  return facts
    .filter((x) => x.f === q.f && x.p === q.p && (x.seat ?? null) === (q.seat ?? null) && x.period === q.period)
    .sort((a, b) => String(b.at ?? "").localeCompare(String(a.at ?? "")))
}

/* ------------------------------------------------------------------ */
/* Word 內容控制項讀回                                                  */
/* ------------------------------------------------------------------ */

export const SDT_PREFIX = "yz:"

const decodeXml = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&")

export type ContentControl = { tag: string; alias: string; text: string }

/** 解析的上限：document.xml 4 MB、段落 20,000、內容控制項 2,000；單一標籤 4 KB。超過就停（不回溯、線性時間）。 */
export const DOCX_SCAN_LIMITS = { maxChars: 4 * 1024 * 1024, maxParagraphs: 20000, maxControls: 2000, maxTagChars: 4096 }

export class DocxScanError extends Error {}

const attrVal = (raw: string, name: string): string => {
  // raw 是一個標籤的內容（< 與 > 之間），長度有上限；indexOf 線性找，不用會回溯的正規表示式
  const key = name + '="'
  const at = raw.indexOf(key)
  if (at < 0) return ""
  const end = raw.indexOf('"', at + key.length)
  return end < 0 ? "" : raw.slice(at + key.length, end)
}

/**
 * 一次線性掃描 document.xml：段落文字＋頁碼、yz: 內容控制項。
 * 只用 indexOf 往前走，每個字元最多看一次；沒有結尾標籤的惡意輸入也不會回頭重掃（RES-048 第 15 輪安全修正 B3）。
 */
export function scanDocx(documentXml: string): { controls: ContentControl[]; paragraphs: Array<{ page: number; text: string }> } {
  if (documentXml.length > DOCX_SCAN_LIMITS.maxChars) throw new DocxScanError("文件內容過大。")
  const controls: ContentControl[] = []
  const paragraphs: Array<{ page: number; text: string }> = []
  let page = 1
  let inT = false
  let para: string[] | null = null
  let paraBreaks = 0
  // 內容控制項（不支援巢狀：巢狀的內層當成外層的一部分）
  let sdtDepth = 0
  let inPr = false
  let inContent = false
  let tag = ""
  let alias = ""
  let ctext: string[] = []
  let i = 0
  const n = documentXml.length
  while (i < n) {
    const lt = documentXml.indexOf("<", i)
    const textEnd = lt < 0 ? n : lt
    if (inT && textEnd > i) {
      const t = decodeXml(documentXml.slice(i, textEnd))
      if (para) para.push(t)
      if (inContent && sdtDepth === 1) ctext.push(t)
    }
    if (lt < 0) break
    const gt = documentXml.indexOf(">", lt + 1)
    if (gt < 0) break
    if (gt - lt > DOCX_SCAN_LIMITS.maxTagChars) throw new DocxScanError("文件格式不正確。")
    const raw = documentXml.slice(lt + 1, gt)
    i = gt + 1
    const closing = raw.charCodeAt(0) === 47 // "/"
    const selfClosing = raw.charCodeAt(raw.length - 1) === 47
    let nameEnd = closing ? 1 : 0
    while (nameEnd < raw.length) {
      const c = raw.charCodeAt(nameEnd)
      if (c === 32 || c === 9 || c === 10 || c === 13 || c === 47) break
      nameEnd += 1
    }
    const name = raw.slice(closing ? 1 : 0, nameEnd)
    if (name === "w:t") inT = !closing && !selfClosing
    else if (name === "w:p") {
      if (closing) {
        if (para) {
          const text = para.join("").replace(/\s+/g, " ").trim()
          if (text) {
            if (paragraphs.length >= DOCX_SCAN_LIMITS.maxParagraphs) throw new DocxScanError("文件段落過多。")
            paragraphs.push({ page, text })
          }
        }
        page += paraBreaks
        para = null
        paraBreaks = 0
      } else if (!selfClosing) {
        para = []
        paraBreaks = 0
      }
    } else if (name === "w:br" && attrVal(raw, "w:type") === "page") paraBreaks += 1
    else if (name === "w:lastRenderedPageBreak") paraBreaks += 1
    else if (name === "w:sdt") {
      if (closing) {
        if (sdtDepth === 1 && tag.startsWith(SDT_PREFIX)) {
          if (controls.length >= DOCX_SCAN_LIMITS.maxControls) throw new DocxScanError("內容控制項過多。")
          controls.push({ tag: tag.slice(SDT_PREFIX.length), alias, text: ctext.join("").trim() })
        }
        sdtDepth = Math.max(0, sdtDepth - 1)
        if (sdtDepth === 0) { inPr = false; inContent = false; tag = ""; alias = ""; ctext = [] }
      } else if (!selfClosing) sdtDepth += 1
    } else if (name === "w:sdtPr" && sdtDepth === 1) inPr = !closing && !selfClosing
    else if (name === "w:sdtContent" && sdtDepth === 1) inContent = !closing && !selfClosing
    else if (inPr && sdtDepth === 1 && name === "w:tag") tag = decodeXml(attrVal(raw, "w:val"))
    else if (inPr && sdtDepth === 1 && name === "w:alias") alias = decodeXml(attrVal(raw, "w:val"))
  }
  return { controls, paragraphs }
}

/** 讀出所有 tag 以 yz: 開頭的內容控制項（線性掃描）。 */
export function parseContentControls(documentXml: string): ContentControl[] {
  return scanDocx(documentXml).controls
}

/** 段落文字與頁碼（依分頁符號數；Word 存檔時的 lastRenderedPageBreak 也算）。 */
export function docxParagraphs(documentXml: string): Array<{ page: number; text: string }> {
  return scanDocx(documentXml).paragraphs
}

export type ExtractedField = {
  key: string
  label: string
  value: number | string | null
  method: "sdt" | "ai" | "draft"
  page?: number
  quote?: string
  confidence?: "high" | "medium" | "low"
}

/** 內容控制項 → 範本欄位。數字欄轉整數（千分位、元、NT$ 都去掉）。 */
export function fieldsFromControls(kind: ArtifactKind, controls: ContentControl[]): ExtractedField[] {
  return ARTIFACT_KINDS[kind].fields.flatMap((def) => {
    const hit = controls.find((c) => c.tag === def.key)
    if (!hit) return []
    const value = def.type === "money" ? toMoney(hit.text) : hit.text.slice(0, 400) || null
    // 框是空的（範本沒預填、人也沒填）＝沒有讀到，不當成一個值
    if (value == null) return []
    return [{ key: def.key, label: def.label, value, method: "sdt" as const, quote: hit.text.slice(0, 60), confidence: "high" as const }]
  })
}

/** 範本的文件資訊（類型、專案、對象人、期間）也包在內容控制項裡；上傳時用來擋「傳錯檔」。 */
export function metaFromControls(controls: ContentControl[]): { kind?: string; project?: string; seat?: string; period?: string } {
  const get = (k: string) => controls.find((c) => c.tag === "meta." + k)?.text.trim() || undefined
  return { kind: get("kind"), project: get("project"), seat: get("seat"), period: get("period") }
}

/**
 * 讀不到內容控制項時的示範抽取（不呼叫模型）：找含欄名的段落，取段落裡欄名後面的第一個數字。
 * 一律附頁碼＋原文引句（#49），信心 medium；找不到的欄不回。
 */
export function mockExtract(kind: ArtifactKind, paragraphs: Array<{ page: number; text: string }>): ExtractedField[] {
  const labels = ARTIFACT_KINDS[kind].fields.map((f) => f.label)
  return ARTIFACT_KINDS[kind].fields.flatMap((def): ExtractedField[] => {
    const label = def.label
    // 欄名要在段落開頭（表格的一格、或「欄名：值」）；「獎金」不能吃到「獎金基數」或標題「獎金單」
    const at = paragraphs.findIndex((p) => {
      if (!p.text.startsWith(label)) return false
      const rest = p.text.slice(label.length)
      return !rest || /^[\s:：]/.test(rest) || /^-?\d/.test(rest)
    })
    if (at < 0) return []
    const para = paragraphs[at]
    let after = para.text.slice(label.length).replace(/^[\s:：]+/, "")
    let quote = para.text
    // 表格：欄名一格、值在下一格（下一段）；下一段不能是另一個欄名
    if (!after && paragraphs[at + 1] && !labels.some((l) => paragraphs[at + 1].text.startsWith(l))) {
      after = paragraphs[at + 1].text
      quote = `${para.text} ${after}`
    }
    if (def.type === "money") {
      const num = after.match(/^-?\d[\d,，]*/)?.[0]
      const value = num ? toMoney(num) : null
      if (value == null) return []
      return [{ key: def.key, label: def.label, value, method: "ai" as const, page: para.page, quote: quote.slice(0, 30), confidence: "medium" as const }]
    }
    const value = after.slice(0, 400)
    return value ? [{ key: def.key, label: def.label, value, method: "ai" as const, page: para.page, quote: quote.slice(0, 30), confidence: "medium" as const }] : []
  })
}

/** 模型回的欄位只留範本裡有的 key；數字欄轉整數；頁碼與引句保留（#49：沒有可信座標，不給框）。 */
export function normalizeAiFields(kind: ArtifactKind, raw: unknown): ExtractedField[] {
  const list = Array.isArray(raw) ? (raw as Array<Record<string, unknown>>) : []
  return ARTIFACT_KINDS[kind].fields.flatMap((def) => {
    const hit = list.find((r) => r && r.key === def.key)
    if (!hit) return []
    const value = def.type === "money" ? toMoney(hit.value) : hit.value == null || hit.value === "" ? null : String(hit.value).slice(0, 400)
    if (value == null) return []
    const page = Number.isInteger(hit.page) && (hit.page as number) > 0 ? (hit.page as number) : undefined
    const quote = typeof hit.quote === "string" && hit.quote ? hit.quote.slice(0, 60) : undefined
    const confidence = hit.confidence === "high" || hit.confidence === "medium" || hit.confidence === "low" ? hit.confidence : "low"
    return [{ key: def.key, label: def.label, value, method: "ai" as const, ...(page ? { page } : {}), ...(quote ? { quote } : {}), confidence }]
  })
}

/** 確認文件代號：BS-2026-09-003。序號由呼叫端算（同類型、同期間的下一號）。 */
export function artifactRefCode(kind: ArtifactKind, period: string, seq: number): string {
  return `${ARTIFACT_KINDS[kind].prefix}-${period}-${String(seq).padStart(3, "0")}`
}
