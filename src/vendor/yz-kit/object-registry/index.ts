// 產生的檔案，不要手改：來自 yz-ecosystem-kit@20bdae869640 packages/object-registry。
// 要改請改 kit，再跑 kit 的 scripts/sync-into.mjs（RES-046 ECO-3）。
/**
 * @yz-kit/object-registry — 結構層：網站上每一類資料，AI 怎麼用，只登記一次（圓展 RES-046 §6）。
 *
 *   ObjectTypeDef     一種 AI 物件：從 store 哪一格來、怎麼變成可搜尋的全文、共享對話能不能帶
 *   buildObjects()    依登錄表把（已依檢視者過濾的）store 變成 AI 物件
 *   StoreCoverage     store 的每一格都要分類：物件／工具組／附在物件上／刻意不給（附理由）／還沒接（附說明）
 *   checkCoverage()   store 有、卻沒分類的格子 → 模組不算完工
 *
 * 純函式，不碰資料庫、不判斷權限：權限在組織自己的 store 讀取端（「AI 看得到的 ＝ 你看得到的」）。
 */

export type Row = Record<string, unknown>

/** AI 語料裡的一個物件。引用寫成 `<ty>:<rid>`。 */
export type RegistryObject = {
  ty: string
  rid: string
  /** 型別名稱（給人看） */
  label: string
  name: string
  day: string
  /** 搜尋與閱讀用的全文 */
  body: string
  /** 掛在物件上的留言 */
  comments: Array<{ who: string; text: string; day: string }>
}

export type CorpusEntry = { rid: string; name: string; day: string; body: string; label?: string }

export type ObjectTypeDef<Type extends string = string, Module extends string = string, DataClass extends string = string> = {
  type: Type
  label: string
  module: Module
  /** 從 store 的哪一格來 */
  storeKey: string
  dataClass: DataClass
  /** 共享對話（每個人都讀得到答案）時這一列能不能帶；沒給就全帶（store 已先濾好） */
  sharedOk?: (row: Row) => boolean
  toCorpus: (row: Row) => CorpusEntry
}

const list = (store: Record<string, unknown>, key: string): Row[] => (Array.isArray(store[key]) ? (store[key] as Row[]) : [])
const str = (v: unknown) => (typeof v === "string" ? v : "")

/**
 * 依登錄表的順序把 store 變成 AI 物件。
 * comments：哪一格放物件留言（列上 parent／w／x／day），沒有就不掛留言。
 */
export function buildObjects(
  store: Record<string, unknown>,
  defs: readonly ObjectTypeDef[],
  opts: { companyOnly?: boolean; commentsKey?: string } = {},
): RegistryObject[] {
  const commentsByParent = new Map<string, RegistryObject["comments"]>()
  if (opts.commentsKey) {
    for (const c of list(store, opts.commentsKey)) {
      const parent = str(c.parent)
      if (!parent) continue
      const bucket = commentsByParent.get(parent) ?? []
      bucket.push({ who: str(c.w), text: str(c.x), day: str(c.day) })
      commentsByParent.set(parent, bucket)
    }
  }
  const objects: RegistryObject[] = []
  for (const def of defs) {
    for (const row of list(store, def.storeKey)) {
      if (opts.companyOnly && def.sharedOk && !def.sharedOk(row)) continue
      const e = def.toCorpus(row)
      if (!e.rid) continue
      objects.push({ ty: def.type, rid: e.rid, label: e.label ?? def.label, name: e.name || e.rid, day: e.day, body: e.body, comments: commentsByParent.get(e.rid) ?? [] })
    }
  }
  return objects
}

/* ---------- 覆蓋率 ---------- */

export type StoreCoverage<Type extends string = string, Module extends string = string, Toolset extends string = string> =
  | { use: "object"; module: Module; type: Type; note?: string }
  | { use: "toolset"; module: Module; toolset: Toolset; note: string }
  | { use: "attached"; module: Module; to: string; note: string }
  | { use: "excluded"; module: Module; reason: string }
  | { use: "not_yet"; module: Module; note: string }

export type CoverageUse = StoreCoverage["use"]

export type CoverageIssue =
  | { kind: "unclassified"; storeKey: string }
  | { kind: "stale"; storeKey: string }
  | { kind: "object_mismatch"; storeKey: string; detail: string }

/**
 * store 的格子 × 分類 × 登錄表要對得上：
 *   unclassified     store 有、分類沒有（模組沒登記，不算完工）
 *   stale            分類有、store 已經沒有
 *   object_mismatch  分類說是某型別的物件，登錄表對不上（型別、storeKey 或模組）
 */
export function checkCoverage(storeKeys: readonly string[], coverage: Record<string, StoreCoverage>, defs: readonly ObjectTypeDef[]): CoverageIssue[] {
  const issues: CoverageIssue[] = []
  for (const k of storeKeys) if (!(k in coverage)) issues.push({ kind: "unclassified", storeKey: k })
  for (const k of Object.keys(coverage)) if (!storeKeys.includes(k)) issues.push({ kind: "stale", storeKey: k })
  for (const def of defs) {
    const c = coverage[def.storeKey]
    if (!c || c.use !== "object" || c.type !== def.type) issues.push({ kind: "object_mismatch", storeKey: def.storeKey, detail: `${def.type} 的 storeKey 沒有標成 object:${def.type}` })
    else if (c.module !== def.module) issues.push({ kind: "object_mismatch", storeKey: def.storeKey, detail: `模組不一致（${def.module}／${c.module}）` })
  }
  for (const [key, c] of Object.entries(coverage)) {
    if (c.use === "object" && !defs.some((d) => d.type === c.type && d.storeKey === key)) issues.push({ kind: "object_mismatch", storeKey: key, detail: `標 object:${c.type} 但登錄表不是這一格` })
  }
  return issues
}

export function coverageSummary(coverage: Record<string, StoreCoverage>): Record<CoverageUse, number> {
  const out: Record<CoverageUse, number> = { object: 0, toolset: 0, attached: 0, excluded: 0, not_yet: 0 }
  for (const c of Object.values(coverage)) out[c.use] += 1
  return out
}
