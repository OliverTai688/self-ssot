/**
 * 里程碑的需求書出處（新版介面第 42 輪 · Owner #73）。
 *
 * 里程碑的「達成條件／需求書目標」可以對應到同一個專案裡已上傳的需求書或確認文件的一段原文。
 * 這裡只存「哪一份檔案的第幾段」與那一段的雜湊；段落文字一律由讀的人從檔案抽出的文字讀回
 * （看不到那份檔案的人，伺服器連這一欄都不給，見 operating-store-scope.ts）。
 *
 * 段落規則前後端同一條（runtime 的 pm-after.source.js 有一份同樣的實作）：
 *   抽出的文字依換行切開、去頭尾空白、空行不算；第 1 段＝第一個非空行。para 0＝整份文件。
 * 雜湊：FNV-1a 32 位元，十六進位 8 碼——不是安全用途，只用來發現「原文已經改過」。
 */

export type MilestoneSource = { asset: string; para: number; h: string }

export function sourceParagraphs(text: string | null | undefined): string[] {
  return String(text ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
}

export function paragraphHash(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, "0")
}

/** 前端送來的 src：只取 asset 與 para，其餘（含 h、原文）一律不信。 */
export function parseSourceInput(value: unknown): { asset: string; para: number } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  const asset = typeof row.asset === "string" ? row.asset.trim() : ""
  const para = Math.trunc(Number(row.para))
  if (!asset || asset.length > 120 || !/^[A-Za-z0-9_.:-]+$/.test(asset)) return null
  if (!Number.isFinite(para) || para < 0 || para > 100000) return null
  return { asset, para }
}

/** 資料庫裡存的那一份（讀取端用）：形狀不對就當作沒有。 */
export function storedSource(value: unknown): MilestoneSource | null {
  const base = parseSourceInput(value)
  if (!base) return null
  const h = (value as Record<string, unknown>).h
  return { ...base, h: typeof h === "string" && /^[0-9a-f]{8}$/.test(h) ? h : "" }
}

export const sameSource = (a: MilestoneSource | null, b: MilestoneSource | null) =>
  (!a && !b) || (!!a && !!b && a.asset === b.asset && a.para === b.para)
