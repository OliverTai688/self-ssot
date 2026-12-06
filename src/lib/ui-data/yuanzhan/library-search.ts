/**
 * 文件庫跨專案全文搜尋（P-05 · loop 第 11 輪）的純函式部分：比對、片段、排序。
 * 權限過濾不在這裡 —— 呼叫端（project-library-search.service.ts）先用 canSeeAsset
 * 那一條把看不到的列整列丟掉，再把剩下的交給這裡。這裡**只**碰看得到的列，
 * 所以片段、計數、檔名都不可能來自看不到的檔。
 */

export type LibraryHitField = "name" | "original" | "content"

export type LibrarySearchRow = {
  refCode: string
  displayName: string
  originalName: string | null
  extractedText: string | null
  kind: string
  projectRef: string
  folderId: string | null
  origin: string
  createdAt: Date
}

export type LibraryHit = {
  id: string
  name: string
  original: string
  kind: string
  projectId: string
  origin: string
  field: LibraryHitField
  snippet: string
}

export const LIBRARY_QUERY_MAX = 80
export const LIBRARY_RESULT_MAX = 50
const SNIPPET_RADIUS = 36

/** 查詢字串正規化：去頭尾空白、壓縮空白、限制長度。空字串＝不查。 */
export function normalizeLibraryQuery(raw: unknown): string {
  return String(raw ?? "")
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, LIBRARY_QUERY_MAX)
}

/** 片段：命中位置前後各一段，換行壓成空白；找不到就回空字串。 */
export function librarySnippet(text: string | null | undefined, q: string): string {
  const src = String(text ?? "").replace(/\s+/g, " ")
  if (!src || !q) return ""
  const at = src.toLowerCase().indexOf(q.toLowerCase())
  if (at < 0) return ""
  const from = Math.max(0, at - SNIPPET_RADIUS)
  const to = Math.min(src.length, at + q.length + SNIPPET_RADIUS)
  return (from > 0 ? "…" : "") + src.slice(from, to) + (to < src.length ? "…" : "")
}

/** 一列命中在哪一欄：AI 名稱（顯示名稱）優先，其次原始檔名，最後內容。 */
export function libraryHitField(row: Pick<LibrarySearchRow, "displayName" | "originalName" | "extractedText">, q: string): LibraryHitField | null {
  const needle = q.toLowerCase()
  if (row.displayName.toLowerCase().includes(needle)) return "name"
  if ((row.originalName ?? "").toLowerCase().includes(needle)) return "original"
  if ((row.extractedText ?? "").toLowerCase().includes(needle)) return "content"
  return null
}

const FIELD_RANK: Record<LibraryHitField, number> = { name: 0, original: 1, content: 2 }

/** 已經過權限過濾的列 → 搜尋結果。名稱命中排前面，同級新的在前。 */
export function toLibraryHits(visible: LibrarySearchRow[], q: string, limit = LIBRARY_RESULT_MAX): LibraryHit[] {
  const out: (LibraryHit & { at: number })[] = []
  for (const row of visible) {
    const field = libraryHitField(row, q)
    if (!field) continue
    out.push({
      id: row.refCode,
      name: row.displayName,
      original: row.originalName ?? "",
      kind: row.kind,
      projectId: row.projectRef,
      origin: row.origin,
      field,
      snippet: field === "content" ? librarySnippet(row.extractedText, q) : "",
      at: row.createdAt.getTime(),
    })
  }
  return out
    .sort((a, b) => FIELD_RANK[a.field] - FIELD_RANK[b.field] || b.at - a.at)
    .slice(0, limit)
    .map(({ at: _at, ...hit }) => hit)
}

/** ILIKE 的萬用字元與跳脫字元要先跳脫，否則查「%」「_」等於全部命中（Postgres 預設跳脫字元是反斜線）。 */
export function escapeLike(q: string): string {
  return q.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_")
}
