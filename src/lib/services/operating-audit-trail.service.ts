import "server-only"

import { randomUUID } from "node:crypto"

import { Prisma } from "@prisma/client"

import { DAILY_NOTES_AUTHOR_KEY } from "@/lib/ai/daily-notes/daily-notes"
import { getAuthRuntimeMode } from "@/lib/auth/runtime"
import type { YuanzhanSeat } from "@/lib/auth/yuanzhan-actor"
import { db } from "@/lib/db"
import type { AuthenticatedUser } from "@/lib/services/auth.service"
import { restoreOperatingRow } from "@/lib/services/operating-commands.service"
import { maskFinanceNumbers, FINANCE_MASK } from "@/lib/ai/journal-ai/finance-mask"
import { getYuanzhanSeats } from "@/lib/auth/yuanzhan-actor"
import { PRIVATE_AUDIT_COLLECTIONS, type AuditRowValues, type AuditValues } from "@/lib/services/operating-audit-values"
import { memberProjectLevels } from "@/lib/services/operating-store-scope"
import { presentStoreForViewer, type GateViewer } from "@/lib/services/viewer-gate"
import { DEFAULT_ORG_KEY } from "@/lib/services/operating-settings.service"
import { SOFT_DELETE_RESTORE_DAYS } from "@/lib/soft-delete"
import { AUTOSAVE_ENTITY, AUTOSAVE_LABEL, HIGH_RISK_COLLECTIONS } from "@/lib/ui-data/yuanzhan/operating-commands"
import type {
  AuditTrailChange,
  AuditTrailKind,
  AuditTrailResponse,
  AuditTrailRow,
  TrashEntry,
} from "@/lib/ui-data/yuanzhan/audit-trail"

/**
 * 稽核紀錄的讀取面（新版介面第 37 輪 G-18）。只讀；這個檔案沒有任何寫入命令紀錄的函式。
 *
 * 兩種檢視者：
 *   - 負責人：整頁（篩選全部／金額／權限與設定／AI 動作／被拒；誰；物件；搜尋）。
 *   - 成員：只有「自己物件的紀錄分頁」—— 一定要帶列代號，而且只回自己做的改動（伺服器過濾）。
 * 遮蔽（預檢 B-1、B-2）一律在這裡做，前端拿到的就是遮好的：
 *   - 私人日誌、脈絡、個人 AI、訪談原文（與個人空間的檔案、文件）：非本人只給「物種＋代號」，不給標題、說明、前後值。
 *   - 金額欄的前後值：只有負責人。
 *   - 被拒的那一筆「目前的值」：只有負責人（被拒的寫入不能拿來看本來看不到的值）。
 * 搜尋在遮蔽之後再比一次：不能用搜尋字試出私人標題裡有沒有某個字。
 */

export type AuditViewer = { profileId: string; actorKey: string; owner: boolean }

const PAGE = 60
const RESTORE_MS = SOFT_DELETE_RESTORE_DAYS * 24 * 60 * 60 * 1000
const PERM_WORDS = ["權限", "設定", "成員", "席位", "可見", "LINE", "存取", "停用", "恢復"]
const AI_COLLECTIONS = ["aiMessages", "aiSessions", "aiDrafts"]

type LogRow = {
  id: string
  createdAt: Date
  actorProfileId: string | null
  actorKey: string | null
  op: string
  entity: string
  label: string
  detail: string | null
  collections: string[]
  rowRefs: string[]
  riskLevel: string
  status: string | null
  reason: string | null
  auditValues: Prisma.JsonValue | null
}

const SELECT = {
  id: true,
  createdAt: true,
  actorProfileId: true,
  actorKey: true,
  op: true,
  entity: true,
  label: true,
  detail: true,
  collections: true,
  rowRefs: true,
  riskLevel: true,
  status: true,
  reason: true,
  auditValues: true,
} as const

async function workspaceId(): Promise<string | null> {
  const ws = await db.workspace.findUnique({ where: { slug: DEFAULT_ORG_KEY }, select: { id: true } })
  return ws?.id ?? null
}

function splitRef(ref: string): { collection: string; id: string } {
  const at = ref.indexOf(":")
  return at > 0 ? { collection: ref.slice(0, at), id: ref.slice(at + 1) } : { collection: ref, id: "" }
}

function valuesOf(row: LogRow): AuditValues | null {
  const v = row.auditValues as AuditValues | null
  return v && typeof v === "object" && v.refs && typeof v.refs === "object" ? v : null
}

/** 逐列私人的集合：舊紀錄（沒有讀回值）不知道是不是私人，對非本人一律只給代號（保守）。 */
const ROW_PRIVATE_COLLECTIONS = new Set<string>(["files", "docObjects", "links", "folders", "requests"])
const FINANCE_COLLECTIONS = new Set<string>(HIGH_RISK_COLLECTIONS)

/** 這一筆的內容對非本人是不是只給代號。 */
function isPrivateRow(row: LogRow, values: AuditValues | null): boolean {
  if (row.collections.some((c) => PRIVATE_AUDIT_COLLECTIONS.has(c))) return true
  if (values && values.v === 2) return !!values.priv
  return row.collections.some((c) => ROW_PRIVATE_COLLECTIONS.has(c))
}

function sourceOf(row: LogRow): AuditTrailRow["source"] {
  const ai = row.actorKey === DAILY_NOTES_AUTHOR_KEY || /AI/.test(row.entity) || row.collections.some((c) => AI_COLLECTIONS.includes(c))
  if (!ai) return "human"
  return /草稿|待確認|試算/.test(row.entity + " " + row.label + " " + (row.detail ?? "")) ? "ai_trial" : "ai"
}

/**
 * 讀取面的檢視者情境（B1）：負責人（full）看讀回的原值；其他人每一列都過讀取端同一個關卡
 * （presentStoreForViewer，參與等級取自他自己看得到的 store），金流集合再過 finance-mask。
 */
export type ReadContext = { viewer: AuditViewer; full: boolean; gate: GateViewer | null; visible: Record<string, unknown> | null }

export async function readContextFor(viewer: AuditViewer, workspace: string): Promise<ReadContext> {
  if (viewer.owner) return { viewer, full: true, gate: null, visible: null }
  try {
    const { loadOperatingStoreWithPrivacy } = await import("@/lib/services/operating-store.service")
    const visible = (await loadOperatingStoreWithPrivacy(workspace, viewer.profileId)).store as Record<string, unknown>
    const seatKeys = [viewer.actorKey]
    const ownerSeats = [...new Set(getYuanzhanSeats().filter((seat) => seat.role === "owner").map((seat) => seat.actor))]
    return { viewer, full: false, gate: { full: false, seatKeys, ownerSeats, org: null, levels: memberProjectLevels(visible, seatKeys) }, visible }
  } catch (error) {
    console.warn("[audit-trail] viewer store unavailable", error)
    return { viewer, full: false, gate: null, visible: null }
  }
}

/** 一列過讀取端的關卡；讀不到（或關卡丟錯）＝這個人看不到。 */
function gateRow(ctx: ReadContext, collection: string, row: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!row) return null
  if (ctx.full) return row
  if (!ctx.gate) return null
  try {
    const out = presentStoreForViewer({ [collection]: [JSON.parse(JSON.stringify(row))] } as Record<string, unknown>, ctx.gate) as Record<string, unknown>
    const list = out[collection]
    const got = Array.isArray(list) ? (list[0] as Record<string, unknown> | undefined) : undefined
    return got && String(got.id ?? "") === String(row.id ?? "") ? got : got ?? null
  } catch {
    return null
  }
}
function visibleNow(ctx: ReadContext, collection: string, id: string): boolean {
  if (ctx.full) return true
  const list = ctx.visible ? ctx.visible[collection] : null
  return Array.isArray(list) && (list as Array<Record<string, unknown>>).some((row) => row && String(row.id) === id)
}

const SKIP_FIELDS = new Set(["id", "author", "ledgerRow", "formulaError", "formulaLegacy", "updatedAt", "ts", "seen", "seenAt"])
const WANT_KEYS = ["t", "title", "name", "text", "amt", "amount", "st", "status", "due", "owner", "cat", "p"]

/** 一格給人看的樣子；金流集合的數字對非負責人遮掉（finance-mask）。 */
function show(value: unknown, finance: boolean): string | null {
  if (value === undefined || value === null) return null
  if (typeof value === "string") {
    const text = value.length > 120 ? value.slice(0, 119) + "…" : value
    return finance ? maskFinanceNumbers(text) : text
  }
  if (typeof value === "number") return finance && Math.abs(value) >= 100 ? FINANCE_MASK : String(value)
  if (typeof value === "boolean") return value ? "是" : "否"
  const n = Array.isArray(value) ? value.length : Object.keys(value as object).length
  return `${n} 項`
}

function diffFields(before: Record<string, unknown> | null, after: Record<string, unknown>, finance: boolean): AuditTrailChange["fields"] {
  const out: AuditTrailChange["fields"] = []
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after)])
  for (const k of keys) {
    if (SKIP_FIELDS.has(k)) continue
    const a = before ? before[k] : undefined
    const b = after[k]
    if (JSON.stringify(a ?? null) === JSON.stringify(b ?? null)) continue
    // 新增的列：空白的欄位不算「改了什麼」
    if (!before && (b === "" || b === null || b === 0 || b === false || (Array.isArray(b) && !b.length) || (b && typeof b === "object" && !Array.isArray(b) && !Object.keys(b as object).length))) continue
    const x = show(a, finance)
    let y = show(b, finance)
    if (x && y && x === y && / 項$/.test(y)) y = "內容已改"
    out.push({ k, before: before ? x : null, after: y })
    if (out.length >= 24) break
  }
  return out
}

function wantFields(want: Record<string, unknown>, finance: boolean): AuditTrailChange["fields"] {
  const keys = WANT_KEYS.filter((k) => k in want)
  const pick = (keys.length ? keys : Object.keys(want).filter((k) => !SKIP_FIELDS.has(k))).slice(0, 4)
  return pick.map((k) => ({ k, before: null, after: show(want[k], finance) }))
}

function changesOf(row: LogRow, values: AuditValues | null, ctx: ReadContext, masked: boolean): AuditTrailChange[] {
  if (!values || values.v !== 2) {
    return row.rowRefs.map((ref) => ({ ref, ...splitRef(ref), op: row.op === "delete" ? "delete" : "unknown", fields: [] }))
  }
  return Object.entries(values.refs).map(([ref, v]: [string, AuditRowValues]) => {
    const { collection, id } = splitRef(ref)
    const base = { ref, collection, id, op: v.op as AuditTrailChange["op"] }
    if (masked || v.priv) return { ...base, priv: true, fields: [] }
    const finance = !ctx.full && FINANCE_COLLECTIONS.has(collection)
    // 被拒（B2）：只有想改成什麼，沒有目前的值；看不到這一列的人連想改成什麼都不給。
    if (v.want) {
      const want = gateRow(ctx, collection, { id, ...v.want })
      if (!want) return { ...base, hidden: true, fields: [] }
      return { ...base, fields: wantFields(want, finance) }
    }
    if (!v.s) return { ...base, ...(v.raced || v.unread ? { stale: true } : {}), fields: [] }
    // 讀回的值（B1）過讀取端的關卡：這一列現在看不到，或關卡拿掉它，就只給動作。
    if (!visibleNow(ctx, collection, id)) return { ...base, hidden: true, fields: [] }
    const after = gateRow(ctx, collection, v.s)
    if (!after) return { ...base, hidden: true, fields: [] }
    const before = v.b ? gateRow(ctx, collection, v.b) : null
    return { ...base, ...(v.nb ? { nb: true } : {}), fields: diffFields(before, after, finance) }
  })
}

function restorableOf(row: LogRow, values: AuditValues | null, viewer: AuditViewer, masked: boolean, now: number): string[] {
  if (row.status === "rejected") return []
  if (now - row.createdAt.getTime() > RESTORE_MS) return []
  const mine = row.actorProfileId === viewer.profileId
  // 成員只能還原自己刪的；私人的只有本人（真正的判斷在還原時伺服器重跑刪除守門，這裡只決定要不要放按鈕）。
  if (!mine && (!viewer.owner || masked)) return []
  if (!values) return row.op === "delete" ? row.rowRefs.slice(0, 20) : []
  return Object.entries(values.refs).filter(([, v]) => v.op === "delete" && (mine || !v.priv)).map(([ref]) => ref)
}

export function presentAuditRow(row: LogRow, ctx: ReadContext, now = Date.now()): AuditTrailRow {
  const viewer = ctx.viewer
  const values = valuesOf(row)
  const mine = row.actorProfileId === viewer.profileId
  const masked = !mine && isPrivateRow(row, values)
  const changes = changesOf(row, values, ctx, masked)
  const finance = !ctx.full && row.collections.some((c) => FINANCE_COLLECTIONS.has(c))
  const text = (t: string) => (finance ? maskFinanceNumbers(t) : t)
  return {
    id: row.id,
    at: row.createdAt.toISOString(),
    actor: row.actorKey ?? "",
    source: sourceOf(row),
    status: row.status === "rejected" ? "rejected" : "applied",
    reason: text(row.reason ?? ""),
    op: row.op,
    entity: row.entity,
    label: masked ? "" : text(row.label),
    detail: masked ? "" : text(row.detail ?? ""),
    masked,
    collections: row.collections,
    risk: row.riskLevel,
    changes,
    // 資料流：這一筆連動到的列（只有代號；私人的列對非本人只給集合）。
    links: changes.map((c) => (c.priv && !mine ? c.collection : c.ref)),
    restore: restorableOf(row, values, viewer, masked, now),
  }
}

function kindWhere(kind: AuditTrailKind): Prisma.OperatingCommandLogWhereInput {
  if (kind === "money") return { riskLevel: "high" }
  if (kind === "rejected") return { status: "rejected" }
  if (kind === "perm") return { OR: PERM_WORDS.map((w) => ({ entity: { contains: w } })) }
  if (kind === "ai") {
    return {
      OR: [{ actorKey: DAILY_NOTES_AUTHOR_KEY }, { entity: { contains: "AI" } }, { collections: { hasSome: AI_COLLECTIONS } }],
    }
  }
  return {}
}

const textOf = (r: AuditTrailRow) => `${r.entity} ${r.label} ${r.detail} ${r.reason}`.toLowerCase()

export async function listAuditTrail(
  viewer: AuditViewer,
  options: { kind?: AuditTrailKind; who?: string; col?: string; q?: string; ref?: string; before?: Date | null; autosave?: boolean },
): Promise<AuditTrailResponse> {
  const ws = await workspaceId()
  const empty: AuditTrailResponse = { rows: [], nextBefore: null, meta: null }
  if (!ws) return empty
  // 成員沒有整頁：只有帶列代號的「紀錄」分頁，而且只看自己的改動。路由也擋，這裡再擋一次。
  if (!viewer.owner && !options.ref) return empty

  const and: Prisma.OperatingCommandLogWhereInput[] = [{ workspaceId: ws }]
  if (!options.autosave) and.push({ NOT: { entity: AUTOSAVE_ENTITY, label: AUTOSAVE_LABEL } })
  if (!viewer.owner) and.push({ actorProfileId: viewer.profileId })
  if (options.ref) and.push({ OR: [{ rowRefs: { has: options.ref } }, { status: "rejected" }] })
  if (options.kind && options.kind !== "all") and.push(kindWhere(options.kind))
  if (options.who) and.push({ actorKey: options.who })
  if (options.col) and.push({ collections: { has: options.col } })
  if (options.q) {
    and.push({
      OR: [
        { label: { contains: options.q, mode: "insensitive" } },
        { entity: { contains: options.q, mode: "insensitive" } },
        { detail: { contains: options.q, mode: "insensitive" } },
        { reason: { contains: options.q, mode: "insensitive" } },
      ],
    })
  }
  if (options.before) and.push({ createdAt: { lt: options.before } })

  const raw = (await db.operatingCommandLog.findMany({
    where: { AND: and },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: options.ref ? 400 : PAGE + 1,
    select: SELECT,
  })) as LogRow[]

  const now = Date.now()
  const ctx = await readContextFor(viewer, ws)
  let page = options.ref ? raw : raw.slice(0, PAGE)
  // 被拒的紀錄沒有 rowRefs：用 auditValues 的列代號認出是不是這一列。
  if (options.ref) page = page.filter((r) => r.rowRefs.includes(options.ref!) || !!valuesOf(r)?.refs?.[options.ref!]).slice(0, PAGE)
  let rows = page.map((r) => presentAuditRow(r, ctx, now))
  // 物件的紀錄分頁：這一列的變更排第一（同一筆命令可能也動到別的列）。
  if (options.ref) rows = rows.map((r) => ({ ...r, changes: [...r.changes.filter((c) => c.ref === options.ref), ...r.changes.filter((c) => c.ref !== options.ref)] }))
  if (options.q) {
    const needle = options.q.toLowerCase()
    rows = rows.filter((r) => !r.masked && textOf(r).includes(needle))
  }

  let meta: AuditTrailResponse["meta"] = null
  if (viewer.owner && !options.ref) {
    const [total, rejected, last] = await Promise.all([
      db.operatingCommandLog.count({ where: { workspaceId: ws } }),
      db.operatingCommandLog.count({ where: { workspaceId: ws, status: "rejected" } }),
      db.operatingCommandLog.findFirst({ where: { workspaceId: ws }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    ])
    meta = { total, rejected, lastAt: last?.createdAt.toISOString() ?? null, authMode: getAuthRuntimeMode() }
  }
  return {
    rows,
    nextBefore: !options.ref && raw.length > PAGE ? page[page.length - 1].createdAt.toISOString() : null,
    meta,
  }
}

/**
 * 垃圾桶（30 天內刪掉、而且「你」能還原的列）。
 * 候選取自命令紀錄（刪除的那一筆）；每一個候選再用還原的試算（完整守門、交易一律退回）確認真的能還原 ——
 * 別人的、私人的、已被移出的專案裡的、已經還原過的，一律不出現在清單裡（伺服器過濾，不靠前端藏）。
 */
export async function listTrashCandidates(viewer: AuditViewer): Promise<Array<TrashEntry & { collection: string; id: string }>> {
  const ws = await workspaceId()
  if (!ws) return []
  const since = new Date(Date.now() - RESTORE_MS)
  const rows = (await db.operatingCommandLog.findMany({
    where: {
      workspaceId: ws,
      status: null,
      createdAt: { gte: since },
      ...(viewer.owner ? {} : { actorProfileId: viewer.profileId }),
      OR: [{ op: "delete" }, { NOT: { auditValues: { equals: Prisma.DbNull } } }],
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 400,
    select: SELECT,
  })) as LogRow[]
  const seen = new Set<string>()
  const out: Array<TrashEntry & { collection: string; id: string }> = []
  const ctx: ReadContext = { viewer, full: viewer.owner, gate: null, visible: null }
  for (const row of rows) {
    const shown = presentAuditRow(row, ctx)
    for (const ref of shown.restore) {
      if (seen.has(ref)) continue
      seen.add(ref)
      const { collection, id } = splitRef(ref)
      out.push({
        ref,
        collection,
        id,
        entity: row.entity,
        label: shown.masked ? "" : row.label,
        at: row.createdAt.toISOString(),
        actor: row.actorKey ?? "",
        daysLeft: Math.max(0, Math.ceil((row.createdAt.getTime() + RESTORE_MS - Date.now()) / 86_400_000)),
      })
      if (out.length >= 60) return out
    }
  }
  return out
}

/** 垃圾桶清單：候選逐一跑還原試算（交易一律退回），只留真的能還原的。 */
export async function listTrash(user: AuthenticatedUser, seat: YuanzhanSeat): Promise<TrashEntry[]> {
  const candidates = await listTrashCandidates({ profileId: user.id, actorKey: seat.actor, owner: seat.role === "owner" })
  const rows: TrashEntry[] = []
  for (const c of candidates.slice(0, 40)) {
    try {
      const out = await restoreOperatingRow(user, seat, { clientRef: "trash-probe:" + randomUUID(), collection: c.collection, id: c.id }, { dryRun: true })
      if (out.restored > 0) rows.push({ ref: c.ref, entity: c.entity, label: c.label, at: c.at, actor: c.actor, daysLeft: c.daysLeft })
    } catch {
      // 不能還原（找不到、不是你的、私人、上層已刪、撞到在用的列）：不列出。
    }
  }
  return rows
}
