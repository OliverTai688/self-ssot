/**
 * AI 生成文件的系統預設範本（新版介面 A-03／A-04，PLN-077 第 18 輪；RES-048 Q7：獎金單、預算單先用系統預設範本）。
 *
 * 這裡是純函式（畫面、伺服器、檢查腳本共用同一份規則）：
 *   - 範本有哪些欄位、哪些欄位是「系統試算」（公式只算本份文件裡的其他欄位）
 *   - 欄位值的整理、差額與容差
 *   - 示範模式（沒有接上模型）時，怎麼從一句話改欄位（「人力改成 2 人月」）
 *   - 存到雲端時輸出成什麼文字
 *
 * docxtemplater 的正式範本、上傳定稿、內容控制項讀回屬於確認層（RES-048 ART-1～4，第 15 輪），不在這裡。
 */

export type DraftSourceKind = "system" | "ai" | "human" | "chat" | "none"

export type DraftSource = {
  kind: DraftSourceKind
  /** 給人看的一句：系統試算／你在對話裡改的／AI 依 11/12 日誌／AI 依 合約 p.3 */
  label: string
  /** 可點回原文的引用（line:… 或 asset:…）。#49：位置不可信時只給頁碼＋原文引句，不畫框。 */
  cite?: string
  page?: number
  quote?: string
  /** 模型自評：high／medium／low */
  confidence?: "high" | "medium" | "low"
}

export type DraftField = {
  key: string
  label: string
  /** 草稿值（數字欄是整數；文字欄是字串）。null＝還沒有值 */
  value: number | string | null
  /** 系統試算（只有公式欄有）；null＝沒有試算 */
  system: number | null
  source: DraftSource
  /** AI 寫的「可能原因」（401 差異用） */
  reason?: string
}

export type TemplateField = {
  key: string
  label: string
  type: "money" | "text"
  /** 單價（「N 人月」→ N × perUnit） */
  perUnit?: number
  unit?: string
  /** 系統試算：用同一份文件裡其他欄位算 */
  formula?: (values: Record<string, number | null>) => number | null
}

export type DocTemplate = {
  id: "quote" | "budget" | "bonus"
  label: string
  /** 給模型的一句說明 */
  hint: string
  fields: TemplateField[]
}

const sum = (...xs: Array<number | null | undefined>) => (xs.some((x) => x == null) ? null : xs.reduce<number>((a, b) => a + (b as number), 0))

export const DOC_TEMPLATES: Record<DocTemplate["id"], DocTemplate> = {
  quote: {
    id: "quote",
    label: "報價單",
    hint: "依專案的上一版報價、合約與客戶要求，草擬新一版報價單。",
    fields: [
      { key: "subtotal", label: "未稅總價", type: "money" },
      { key: "tax", label: "營業稅（5%）", type: "money", formula: (v) => (v.subtotal == null ? null : Math.round(v.subtotal * 0.05)) },
      { key: "total", label: "含稅總價", type: "money", formula: (v) => sum(v.subtotal, v.tax) },
      { key: "deposit", label: "簽約款", type: "money" },
      { key: "final", label: "驗收款", type: "money", formula: (v) => (v.total == null || v.deposit == null ? null : v.total - v.deposit) },
      { key: "terms", label: "付款條件", type: "text" },
    ],
  },
  budget: {
    id: "budget",
    label: "預算單",
    hint: "依專案、期、帳本與雲端的預算檔，草擬這一期的預算單。",
    fields: [
      { key: "projectBudget", label: "專案預算", type: "money" },
      { key: "labor", label: "人力", type: "money", perUnit: 90000, unit: "人月" },
      { key: "outsource", label: "外包", type: "money" },
      { key: "misc", label: "雜支上限", type: "money" },
      { key: "period", label: "本期預算", type: "money", formula: (v) => sum(v.labor, v.outsource, v.misc) },
    ],
  },
  bonus: {
    id: "bonus",
    label: "獎金單",
    hint: "依專案毛利與分配比例，草擬獎金單（只算本列）。",
    fields: [
      { key: "base", label: "獎金基數", type: "money" },
      { key: "rate", label: "分配比例（%）", type: "money" },
      { key: "amount", label: "獎金", type: "money", formula: (v) => (v.base == null || v.rate == null ? null : Math.round((v.base * v.rate) / 100)) },
      { key: "note", label: "說明", type: "text" },
    ],
  },
}

export function isTemplateId(id: unknown): id is DocTemplate["id"] {
  return typeof id === "string" && Object.prototype.hasOwnProperty.call(DOC_TEMPLATES, id)
}

/** 差額超過這個值才標紅（金額是整數，四捨五入差 1 元不算）。 */
export const DIFF_TOLERANCE = 1

export function toMoney(v: unknown): number | null {
  if (v == null || v === "") return null
  const n = typeof v === "number" ? v : Number(String(v).replace(/[,，\s元NT$]/g, ""))
  return Number.isFinite(n) ? Math.round(n) : null
}

export function fieldDiff(f: Pick<DraftField, "value" | "system">): number | null {
  if (typeof f.value !== "number" || f.system == null) return null
  return f.value - f.system
}

export function isDiffOff(f: Pick<DraftField, "value" | "system">): boolean {
  const d = fieldDiff(f)
  return d != null && Math.abs(d) > DIFF_TOLERANCE
}

/** 依範本重新算每一個公式欄的系統試算（只用同一份文件裡的值）。 */
export function recompute(templateId: DocTemplate["id"], fields: DraftField[]): DraftField[] {
  const t = DOC_TEMPLATES[templateId]
  const values: Record<string, number | null> = {}
  for (const f of fields) values[f.key] = typeof f.value === "number" ? f.value : null
  return fields.map((f) => {
    const def = t.fields.find((d) => d.key === f.key)
    return def?.formula ? { ...f, system: def.formula(values) } : { ...f, system: null }
  })
}

/** 模型（或示範模式）交回的欄位 → 範本的欄位：只留範本裡有的 key，數字欄轉整數，來源一律保留原文引句。 */
export function normalizeFields(templateId: DocTemplate["id"], raw: unknown, fallbackSource: DraftSource): DraftField[] {
  const t = DOC_TEMPLATES[templateId]
  const list = Array.isArray(raw) ? (raw as Array<Record<string, unknown>>) : []
  const out = t.fields.map((def): DraftField => {
    const hit = list.find((r) => r && r.key === def.key)
    const value = hit ? (def.type === "money" ? toMoney(hit.value) : hit.value == null ? null : String(hit.value).slice(0, 400)) : null
    const s = (hit?.source ?? {}) as Record<string, unknown>
    const source: DraftSource = hit
      ? {
          kind: s.kind === "system" || s.kind === "human" || s.kind === "chat" ? (s.kind as DraftSourceKind) : "ai",
          label: typeof s.label === "string" && s.label ? s.label.slice(0, 80) : fallbackSource.label,
          ...(typeof s.cite === "string" && /^(line|asset|project|doc_object|request):/.test(s.cite) ? { cite: s.cite.slice(0, 200) } : {}),
          ...(Number.isInteger(s.page) && (s.page as number) > 0 ? { page: s.page as number } : {}),
          ...(typeof s.quote === "string" && s.quote ? { quote: s.quote.slice(0, 200) } : {}),
          ...(s.confidence === "high" || s.confidence === "medium" || s.confidence === "low" ? { confidence: s.confidence } : {}),
        }
      : { kind: "none", label: "待填" }
    return { key: def.key, label: def.label, value, system: null, source }
  })
  const done = recompute(templateId, out)
  // 公式欄沒有草稿值時，先帶系統試算（來源標「系統試算」）
  return done.map((f) => (f.value == null && f.system != null ? { ...f, value: f.system, source: { kind: "system", label: "系統試算" } } : f))
}

/**
 * 示範模式的改法（不呼叫模型）：「人力改成 2 人月」「雜支上限 改成 20000」。
 * 找標籤出現在句子裡的欄位；數字後面跟著範本的單位就乘單價。回傳改了哪些欄位。
 */
export function applyInstruction(templateId: DocTemplate["id"], fields: DraftField[], text: string): { fields: DraftField[]; changed: string[] } {
  const t = DOC_TEMPLATES[templateId]
  const changed: string[] = []
  const next = fields.map((f) => ({ ...f }))
  for (const clause of String(text || "").split(/[，,。；;\n]/)) {
    const m = clause.match(/(.+?)\s*(?:改成|改為|調成|=|：|:)?\s*([0-9][0-9,，.]*)\s*(\S*)/)
    if (!m) continue
    const def = t.fields.find((d) => m[1].includes(d.label.replace(/（.*?）/g, "")) || m[1].includes(d.key))
    if (!def || def.type !== "money") continue
    let n = toMoney(m[2])
    if (n == null) continue
    if (def.perUnit && def.unit && m[3].startsWith(def.unit)) n = Math.round(Number(String(m[2]).replace(/[,，]/g, "")) * def.perUnit)
    const f = next.find((x) => x.key === def.key)
    if (!f) continue
    f.value = n
    f.source = { kind: "chat", label: "你在對話裡改的" }
    if (def.perUnit && def.unit && m[3].startsWith(def.unit)) f.label = `${def.label}（${String(m[2]).replace(/[,，]/g, "")} ${def.unit}）`
    changed.push(def.key)
  }
  return { fields: recompute(templateId, next), changed }
}

/** 存到雲端的文字（Markdown）：標題、版本、每一欄與來源。金額千分位。 */
export function draftToMarkdown(d: { title: string; version: number; template: string | null; fields: DraftField[] }): string {
  const t = d.template && isTemplateId(d.template) ? DOC_TEMPLATES[d.template].label : "文件"
  const fmt = (v: DraftField["value"]) => (typeof v === "number" ? v.toLocaleString("en-US") : v == null ? "—" : String(v))
  const rows = d.fields.map((f) => `| ${f.label} | ${fmt(f.value)} | ${f.source.label}${f.source.page ? ` p.${f.source.page}` : ""} |`)
  return [`# ${d.title}`, "", `${t} · 草稿 v${d.version}（AI 草擬，送去確認前不是定稿）`, "", "| 欄位 | 值 | 來源 |", "| --- | --- | --- |", ...rows, ""].join("\n")
}

/* ---------- 401（F-02）：AI 讀數字 ---------- */

export const VAT401_FIELDS: ReadonlyArray<{ key: string; label: string }> = [
  { key: "sales", label: "銷售額（未稅）" },
  { key: "salesTax", label: "銷項稅額" },
  { key: "purchase", label: "進項金額（未稅）" },
  { key: "purchaseTax", label: "進項稅額" },
  { key: "payable", label: "本期應納（退）稅額" },
]

/**
 * 模型交回的 401 數字 → 欄位。Owner #49：位置不可信時只顯示「頁碼＋原文引句」；
 * 只有模型回了可信座標（box 四個 0～1 的數字）才保留框，其他一律丟掉。
 */
export function normalizeVat401(raw: unknown, fileRef: string): DraftField[] {
  const list = Array.isArray(raw) ? (raw as Array<Record<string, unknown>>) : []
  return VAT401_FIELDS.map((def) => {
    const hit = list.find((r) => r && r.key === def.key)
    const page = Number.isInteger(hit?.page) && (hit?.page as number) > 0 ? (hit?.page as number) : undefined
    const quote = typeof hit?.quote === "string" && hit.quote ? hit.quote.slice(0, 160) : undefined
    const conf = hit?.confidence === "high" || hit?.confidence === "medium" || hit?.confidence === "low" ? (hit.confidence as "high" | "medium" | "low") : undefined
    return {
      key: def.key,
      label: def.label,
      value: hit ? toMoney(hit.value) : null,
      system: null,
      source: { kind: "ai", label: page ? `AI 依 401 表 p.${page}` : "AI 依 401 表", cite: `asset:${fileRef}`, ...(page ? { page } : {}), ...(quote ? { quote } : {}), ...(conf ? { confidence: conf } : {}) },
      ...(typeof hit?.reason === "string" && hit.reason ? { reason: hit.reason.slice(0, 200) } : {}),
    }
  })
}

/** 示範模式：從抽得到的文字找「標籤 數字」；PDF 沒有文字時全部留空，請人照檔案填。 */
export function mockVat401(text: string): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = []
  const lines = String(text || "").split(/\n/)
  for (const def of VAT401_FIELDS) {
    const name = def.label.replace(/（.*?）/g, "")
    const at = lines.findIndex((l) => l.includes(name))
    if (at < 0) continue
    const n = lines[at].slice(lines[at].indexOf(name) + name.length).match(/-?[0-9][0-9,]*/)
    if (n) out.push({ key: def.key, value: n[0], page: 1, quote: lines[at].trim().slice(0, 80), confidence: "low" })
  }
  return out
}
