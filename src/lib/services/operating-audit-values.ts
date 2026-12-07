import "server-only"

import { Prisma } from "@prisma/client"

import { getYuanzhanSeats } from "@/lib/auth/yuanzhan-actor"
import { db } from "@/lib/db"
import { KEYED_COLLECTIONS, MAX_COMMAND_LABEL, isPersistedCollection, type RowChange } from "@/lib/ui-data/yuanzhan/operating-commands"

/**
 * 稽核紀錄的前後值（新版介面第 37 輪 G-18；第一次修正 B1～B4）。
 *
 * 寫入面分兩段：
 *   1. 套用的交易裡（applyOperatingCommands）：只記每一列的動作與「是不是私人」的初判（auditStub），不存任何值。
 *   2. 這一筆提交之後、下一筆命令開始之前（recordReadBack，第二次修正）：用讀取端同一條管線（loadOperatingStoreWithPrivacy，
 *      負責人視角）讀回這一筆碰到的列，存「套用後伺服器上的那一列」（s）與「這一列上一筆紀錄讀回的樣子」（b，前值）。
 *      讀完再確認：從這一筆提交到讀完之間，有沒有別的命令（同一批的下一筆不會，因為還沒開始；別人的並行寫入會）碰過同一列——
 *      碰過就不記值（raced，只記動作），不會把別人的值記在這一筆名下。
 *      讀回的 store 已經過讀取端的私人分類（私人日誌誕生的文件物件、別人的個人請求、私人檔……）：
 *      在負責人視角裡讀不到的列＝私人，只存代號（B3：與讀取端同一套規則，不另寫一份）。
 *   前值不信任前端，也不從前端送來的 after 推；第一次有紀錄的列沒有前值（nb）。
 *
 * 被拒的寫入（B2、B4）：只存「使用者想改成什麼」（want），不與目前的值比較、不讀目前的值；
 *   每格截短、整筆有大小上限，同一個人一分鐘內最多記 REJECTED_RATE_PER_MIN 筆、一批最多 REJECTED_MAX_PER_BATCH 筆。
 *
 * 讀取面（operating-audit-trail.service.ts）再依檢視者過一次 viewer-gate（presentStoreForViewer）與 finance-mask。
 */

/** 內容永遠不進稽核的集合（只存代號）。 */
export const PRIVATE_AUDIT_COLLECTIONS = new Set<string>(["privateJournal", "dayLogs", "aiMessages", "aiSessions", "aiDrafts", "personalAi", "statusInterviews", "interviews"])

/** 文件型的集合（一整天的日誌、配置表）：前後值沒有意義，只記動作。 */
const NO_VALUE_COLLECTIONS = new Set<string>([...KEYED_COLLECTIONS, "journal", "privateJournal"])

/** 一筆命令最多讀回幾列；其他列只記代號與動作。 */
const MAX_VALUE_ROWS = 12
/** 讀回的一列最多多大（JSON 字元）；超過就逐格截短。 */
const MAX_ROW_CHARS = 6000
const CELL_MAX = 300

/** 物種名、集合名、列代號的上限（B4，已套用與被拒兩條路徑都用）。 */
const MAX_COLLECTIONS = 20
const MAX_COLLECTION_CHARS = 64
const MAX_REF_ID = 120
export function auditEntity(ent: unknown): string {
  const text = typeof ent === "string" ? ent.replace(/[\u0000-\u001f\u007f]/g, " ").trim() : ""
  return (text || "—").slice(0, MAX_COMMAND_LABEL)
}
/** 集合：認得的照原名，不認得的一律 unknown；每個最多 64 字、最多 20 個。 */
export function auditCollections(changes: readonly Pick<RowChange, "collection">[]): string[] {
  const out = new Set<string>()
  for (const change of changes) {
    const c = typeof change.collection === "string" && isPersistedCollection(change.collection) ? change.collection : "unknown"
    out.add(c.slice(0, MAX_COLLECTION_CHARS))
    if (out.size >= MAX_COLLECTIONS) break
  }
  return [...out]
}
/** 列代號（紀錄用）：集合不認得記 unknown、代號截長。 */
function refOf(change: Pick<RowChange, "collection" | "id">): string {
  const c = typeof change.collection === "string" && isPersistedCollection(change.collection) ? change.collection : "unknown"
  const id = typeof change.id === "string" ? change.id.slice(0, MAX_REF_ID) : ""
  return `${c}:${id}`
}

/** 被拒：每格、整筆的上限與頻率限制（B4）。 */
const WANT_CELL_MAX = 160
const WANT_MAX_CHARS = 2000
/** 欄位名（鍵）最多 64 字、每列最多 40 個鍵；鍵的長度也算進整筆上限（B4 第二次修正）。 */
const MAX_KEY_CHARS = 64
const MAX_KEYS = 40
export const REJECTED_RATE_PER_MIN = 20
export const REJECTED_MAX_PER_BATCH = 5

type Json = Prisma.JsonValue
export type AuditRowValues = {
  op: RowChange["op"]
  /** 私人：只有代號。 */
  priv?: true
  /** 套用後伺服器讀回的那一列。 */
  s?: Record<string, Json>
  /** 前值：這一列上一筆讀回的樣子。 */
  b?: Record<string, Json> | null
  /** 沒有前值（這一列第一次有紀錄）。 */
  nb?: true
  /** 被拒：使用者想改成什麼（前端送來的內容，截短）。 */
  want?: Record<string, Json>
  /** 讀回時這一列已被後續的命令改過：不記值（只記動作），避免把別人的值記在這一筆名下。 */
  raced?: true
  /** 讀回失敗（這一筆停在讀回前）。 */
  unread?: true
}
export type AuditValues = {
  v: 2
  priv?: true
  /** 讀回還沒做（交易剛提交）或失敗：讀取面只顯示動作。 */
  pending?: true
  refs: Record<string, AuditRowValues>
}

function shortCell(value: unknown, max: number): Json {
  if (value === null || value === undefined) return null
  if (typeof value === "string") return value.length > max ? value.slice(0, max - 1) + "…" : value
  if (typeof value === "number") return Number.isFinite(value) ? value : null
  if (typeof value === "boolean") return value
  const json = JSON.stringify(value) ?? "null"
  if (json.length <= max) return JSON.parse(json) as Json
  return Array.isArray(value) ? (JSON.parse(JSON.stringify(value.slice(0, 3))) as Json) : {}
}

/** 讀回的列：原樣保留結構（讀取面要用它過 viewer-gate），太大才逐格截短。 */
function keepRow(row: Record<string, unknown>): Record<string, Json> {
  const json = JSON.stringify(row) ?? "{}"
  if (json.length <= MAX_ROW_CHARS && Object.keys(row).length <= 80 && Object.keys(row).every((k) => k.length <= MAX_KEY_CHARS)) return JSON.parse(json) as Record<string, Json>
  // 太大（讀回的列是伺服器自己的欄位，正常不會到這裡）：鍵截 64 字、最多 80 個、每格截短、整筆上限
  const out: Record<string, Json> = {}
  let used = 0
  for (const [rawKey, v] of Object.entries(row)) {
    if (Object.keys(out).length >= 80) break
    const k = rawKey.slice(0, MAX_KEY_CHARS)
    const cell = shortCell(v, CELL_MAX)
    const size = k.length + (JSON.stringify(cell)?.length ?? 0)
    if (used + size > MAX_ROW_CHARS) break
    out[k] = cell
    used += size
  }
  return out
}

/** 交易裡的初判：集合本身私人，或前端送來的列標了私人空間。最後以讀回結果為準（讀不到＝私人）。 */
export function isPrivateChange(change: Pick<RowChange, "collection" | "op" | "after">): boolean {
  if (PRIVATE_AUDIT_COLLECTIONS.has(change.collection)) return true
  const row = (change.after ?? null) as Record<string, unknown> | null
  if (!row || typeof row !== "object") return false
  const space = row.space ?? ((row.payload ?? {}) as Record<string, unknown>).space
  return row.visibility === "private" || space === "private" || space === "personal"
}

/** 交易裡寫的初稿：只有動作與私人初判，沒有任何值（pending 等讀回）。 */
export function auditStub(changes: readonly RowChange[]): AuditValues {
  const refs: AuditValues["refs"] = {}
  let priv = false
  for (const change of changes) {
    const ref = refOf(change)
    if (refs[ref]) continue
    if (Object.keys(refs).length >= 200) break
    const p = isPrivateChange(change)
    if (p) priv = true
    refs[ref] = p ? { op: change.op, priv: true } : { op: change.op }
  }
  return { v: 2, pending: true, ...(priv ? { priv: true as const } : {}), refs }
}

/** 被拒的寫入：只存想改成什麼（不比較、不讀目前的值），每格截短、整筆有上限。 */
export function rejectedValues(changes: readonly RowChange[]): AuditValues {
  const refs: AuditValues["refs"] = {}
  let priv = false
  let used = 0
  for (const change of changes) {
    const ref = refOf(change)
    if (refs[ref]) continue
    if (Object.keys(refs).length >= 50) break
    if (isPrivateChange(change)) {
      priv = true
      refs[ref] = { op: change.op, priv: true }
      continue
    }
    const row = (change.after ?? null) as Record<string, unknown> | null
    if (!row || typeof row !== "object" || NO_VALUE_COLLECTIONS.has(change.collection) || used >= WANT_MAX_CHARS) {
      refs[ref] = { op: change.op }
      continue
    }
    const want: Record<string, Json> = {}
    let keys = 0
    for (const [rawKey, v] of Object.entries(row)) {
      if (keys >= MAX_KEYS) break
      const k = rawKey.slice(0, MAX_KEY_CHARS)
      if (k in want) continue
      const cell = shortCell(v, WANT_CELL_MAX)
      // 鍵與值一起算（JSON 的引號與冒號也算進去）
      const size = (JSON.stringify(k)?.length ?? 0) + 1 + (JSON.stringify(cell)?.length ?? 0)
      if (used + size > WANT_MAX_CHARS) break
      want[k] = cell
      used += size
      keys++
    }
    refs[ref] = { op: change.op, want }
  }
  return { v: 2, ...(priv ? { priv: true as const } : {}), refs }
}

/** B4：這個人一分鐘內已經記了幾筆被拒。 */
export async function rejectedRecently(workspaceId: string, profileId: string): Promise<number> {
  return db.operatingCommandLog.count({ where: { workspaceId, actorProfileId: profileId, status: "rejected", createdAt: { gte: new Date(Date.now() - 60_000) } } })
}

type Store = Record<string, unknown>

/** 負責人視角的 store（讀取端同一條管線：私人分類、個人請求、私人文件物件都已拿掉）。 */
async function ownerView(workspaceId: string): Promise<Store | null> {
  const seats = getYuanzhanSeats()
  const owner = seats.find((seat) => seat.role === "owner" && !seat.canSwitchActor) ?? seats.find((seat) => seat.role === "owner")
  if (!owner) return null
  const profile = await db.profile.findUnique({ where: { email: owner.email }, select: { id: true } })
  if (!profile) return null
  const { loadOperatingStoreWithPrivacy } = await import("@/lib/services/operating-store.service")
  return (await loadOperatingStoreWithPrivacy(workspaceId, profile.id)).store as Store
}

function findRow(store: Store, collection: string, id: string): Record<string, unknown> | null {
  const list = store[collection]
  if (!Array.isArray(list)) return null
  return (list as Array<Record<string, unknown>>).find((row) => row && String(row.id) === id) ?? null
}

/**
 * 前值：這一列「上一筆」已套用紀錄讀回的樣子。上一筆沒有讀回值（讀回失敗、並行被跳過、舊紀錄）就是沒有前值，
 * 不跳過它去找更早的（否則前值會是更早的樣子）。
 */
async function previousReadBack(workspaceId: string, ref: string, logId: string, at: Date): Promise<Record<string, Json> | null> {
  const prev = await db.operatingCommandLog.findFirst({
    where: { workspaceId, status: null, id: { not: logId }, createdAt: { lte: at }, rowRefs: { has: ref } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { auditValues: true },
  })
  const row = (prev?.auditValues as AuditValues | null | undefined)?.refs?.[ref]
  return row && row.s ? row.s : null
}

/** 從這一筆之後，有沒有別的已套用命令碰過這一列（並行寫入）。 */
async function touchedAfter(workspaceId: string, ref: string, logId: string, at: Date): Promise<boolean> {
  const later = await db.operatingCommandLog.findFirst({
    where: { workspaceId, status: null, id: { not: logId }, createdAt: { gte: at }, rowRefs: { has: ref } },
    select: { id: true },
  })
  return !!later
}

/**
 * 這一筆提交之後、下一筆開始之前讀回（B1，第二次修正）：只為這一筆讀，值只寫進這一筆的紀錄。
 * 同一列紀錄的一次性補值（auditValues 從 pending 變成讀回結果），不改動作、人、時間、列代號。
 * 失敗：這一筆標 unread，讀取面只顯示動作；下一筆的前值不會跳過它。
 */
export async function recordReadBack(workspaceId: string, logId: string): Promise<void> {
  let log: { id: string; createdAt: Date; auditValues: Prisma.JsonValue } | null = null
  try {
    log = await db.operatingCommandLog.findUnique({ where: { id: logId }, select: { id: true, createdAt: true, auditValues: true } })
    const values = log?.auditValues as AuditValues | null | undefined
    if (!log || !values?.pending) return
    const wanted = Object.entries(values.refs).filter(([ref, v]) => !v.priv && v.op !== "delete" && !NO_VALUE_COLLECTIONS.has(ref.slice(0, ref.indexOf(":"))))
    const refs: AuditValues["refs"] = {}
    for (const [ref, v] of Object.entries(values.refs)) refs[ref] = v.priv ? { op: v.op, priv: true } : { op: v.op }
    let priv = !!values.priv
    if (wanted.length) {
      const store = await ownerView(workspaceId)
      if (!store) throw new Error("owner view unavailable")
      let valued = 0
      for (const [ref, v] of wanted) {
        if (valued >= MAX_VALUE_ROWS) break
        const at = ref.indexOf(":")
        const row = findRow(store, ref.slice(0, at), ref.slice(at + 1))
        // 負責人視角也讀不到＝讀取端把它歸成私人（或已不在）：只留代號（B3）。
        if (!row) {
          priv = true
          refs[ref] = { op: v.op, priv: true }
          continue
        }
        // 讀的這段時間有別的命令碰過這一列：讀到的可能是別人的值，不記（只記動作）。
        if (await touchedAfter(workspaceId, ref, log.id, log.createdAt)) {
          refs[ref] = { op: v.op, raced: true }
          continue
        }
        valued++
        const b = v.op === "create" ? null : await previousReadBack(workspaceId, ref, log.id, log.createdAt)
        refs[ref] = { op: v.op, s: keepRow(row), b, ...(v.op === "update" && !b ? { nb: true as const } : {}) }
      }
    }
    const next: AuditValues = { v: 2, ...(priv ? { priv: true as const } : {}), refs }
    await db.operatingCommandLog.update({ where: { id: log.id }, data: { auditValues: next as unknown as Prisma.InputJsonValue } })
  } catch (error) {
    console.warn("[audit-values] read-back skipped", error)
    // 停在讀回前：標 unread，不留 pending（之後也不會有人再補）。
    if (log) {
      const values = log.auditValues as AuditValues | null
      if (values?.pending) {
        const refs: AuditValues["refs"] = {}
        for (const [ref, v] of Object.entries(values.refs)) refs[ref] = v.priv ? { op: v.op, priv: true } : { op: v.op, unread: true }
        await db.operatingCommandLog.update({ where: { id: log.id }, data: { auditValues: { v: 2, ...(values.priv ? { priv: true } : {}), refs } as unknown as Prisma.InputJsonValue } }).catch(() => {})
      }
    }
  }
}
