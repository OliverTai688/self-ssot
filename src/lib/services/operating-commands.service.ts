import "server-only"

import { paragraphHash, parseSourceInput, sameSource, sourceParagraphs, storedSource } from "@/lib/services/milestone-source"
import { sessionDraftHash } from "@/lib/services/session-draft-hash"
import { isLedgerCategory, LEDGER_CATEGORIES } from "@/lib/finance/ledger-categories"
import { AsyncLocalStorage } from "node:async_hooks"
import { createHash, randomUUID } from "node:crypto"

import { Prisma } from "@prisma/client"

import { isOwnAuthor } from "@/lib/auth/author-identity"
import { getYuanzhanSeats, type YuanzhanSeat } from "@/lib/auth/yuanzhan-actor"
import { db } from "@/lib/db"
import type { AuthenticatedUser } from "@/lib/services/auth.service"
import { DEFAULT_ORG_KEY } from "@/lib/services/operating-settings.service"
import { removeSpine, syncMilestone, syncOccasion, syncSession } from "@/lib/services/operating-spine.service"
import { mergeRequestPayload } from "@/lib/services/operating-request-merge"
import { SOFT_DELETE_RESTORE_DAYS, currentSoftDeleteScope, delegateNameOf, primaryKeyOf, withSoftDeleteScope, type SoftDeleteScope } from "@/lib/soft-delete"
import { REJECTED_MAX_PER_BATCH, REJECTED_RATE_PER_MIN, auditCollections, auditEntity, auditStub, recordReadBack, rejectedRecently, rejectedValues } from "@/lib/services/operating-audit-values"
import { canEditProjectFiles, canViewProject, normalizeMemberAccess } from "@/lib/services/project-member-access"
import { loadProjectAccessLevel } from "@/lib/services/project-access-level"
import { isFinanceFolderKind } from "@/lib/services/project-member-access"
import { financeProjectFolderSet } from "@/lib/services/asset-project-access"
import { UNDO_MESSAGES, UndoRefusedError, assertUndoAllowed } from "@/lib/services/operating-undo.service"
import {
  APPLY_PRIORITY,
  HIGH_RISK_COLLECTIONS,
  MAX_UNFLAGGED_DELETES_PER_REQUEST,
  MAX_UNFLAGGED_UPDATES_PER_REQUEST,
  MAX_COMMAND_DETAIL,
  MAX_COMMAND_LABEL,
  WRITE_ENABLED_COLLECTIONS,
  cleanAuditText,
  commandRowRefs,
  isPersistedCollection,
  type CommandBatchResponse,
  type CommandRejection,
  type OperatingCommand,
  type PersistedCollection,
  type RowChange,
} from "@/lib/ui-data/yuanzhan/operating-commands"
import { JOURNAL_CAS_LOCK_NAMESPACE, JournalStaleError, journalBlocksHash } from "@/lib/services/journal-cas"

/**
 * 一筆命令（使用者的一個動作）在一個資料庫交易裡套用：變更與稽核紀錄要嘛全部寫入、要嘛全部不寫。
 * 處理器沿用同一套查詢寫法，透過 q() 取得「目前這筆命令的交易」；不在交易裡時就是一般連線。
 */
const commandTx = new AsyncLocalStorage<Prisma.TransactionClient>()
function q(): Prisma.TransactionClient {
  return commandTx.getStore() ?? db
}
/** 第 37 輪 G-18：同一列寫入依序進行的 advisory lock 命名空間（pg_advisory_xact_lock(int, int) 的第一個參數）。 */
const AUDIT_LOCK_NAMESPACE = 37018
/** 第 42 輪：一個專案一個主頻道的交易內鎖（兩參數形式，namespace 與稽核鎖分開）。 */
const CHAT_MAIN_LOCK_NAMESPACE = 42001
/** 交易等待與執行上限：pooler 忙時最多等 10 秒，一筆命令最多跑 30 秒。 */
const COMMAND_TX_OPTIONS = { maxWait: 10_000, timeout: 30_000 } as const

/** 版本存在既有的 organization_settings，M1 因此不需要 migration。 */
const VERSION_SETTING_KEY = "operating.version"
export const OPERATING_WORKSPACE_SLUG = DEFAULT_ORG_KEY
const WORKSPACE_SLUG = OPERATING_WORKSPACE_SLUG

export class OperatingWriteDisabledError extends Error {}
export class OperatingConflictError extends Error {
  /** code：version_conflict＝全公司版本號前進了（別人寫了任何東西）；journal_stale＝日誌那一天被別處改過（第 41 輪 CAS）。 */
  constructor(
    readonly version: number,
    readonly code: "version_conflict" | "journal_stale" = "version_conflict",
    /** journal_stale：同一個請求裡在它之前已經套用的命令（clientRef）。前端記成已確認，不必等重送（修正 2）。 */
    readonly applied: string[] = [],
  ) {
    super("operating version conflict")
  }
}

/* ------------------------------------------------------------------ */
/* id 對應                                                             */
/* ------------------------------------------------------------------ */

const UUID_NAMESPACE = "6ba7b811-9dad-11d1-80b4-00c04fd430c8"

/**
 * v5 的業務 id（`OCC-1`、`R2`）不是 UUID，而 Prisma 的主鍵是 `@q().Uuid`。
 *
 * 用 UUIDv5 從業務 id 推導主鍵，而不是另外加一個 external_ref 欄位：同樣的業務 id
 * 永遠算出同一個 UUID，所以重送、兩個裝置同時建立、或是重放佇列都會落在同一列，
 * 不需要先查再寫。代價是這個對應不可逆 —— 要從 UUID 反查業務 id 得靠另一邊的資料。
 */
function deterministicUuid(...parts: string[]): string {
  const name = parts.join(":")
  const hash = createHash("sha1")
  hash.update(Buffer.from(UUID_NAMESPACE.replace(/-/g, ""), "hex"))
  hash.update(Buffer.from(name, "utf8"))
  const bytes = hash.digest().subarray(0, 16)
  bytes[6] = (bytes[6] & 0x0f) | 0x50
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = bytes.toString("hex")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function rowUuid(collection: PersistedCollection, id: string): string {
  return legacyRowIds.getStore()?.get(legacyKey(collection, id)) ?? deterministicUuid(WORKSPACE_SLUG, collection, id)
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/* ------------------------------------------------------------------ */
/* 舊列對應（安全線 H2）                                                */
/* ------------------------------------------------------------------ */
//
// 匯入或種子寫進來的舊列，主鍵不是 UUIDv5(工作台代號)（手動 INSERT、舊版種子用隨機 UUID），
// 但 workbench_ref 有填，所以讀取端照樣用代號把它送到工作台。工作台改了它送回來時，
// rowUuid() 算出的是另一個主鍵——資料庫裡沒有那一列，upsert 於是另建一列同代號的新列，
// 原本那一列留著、畫面上變成兩筆。
//
// 修法只改對應、不動資料：一筆命令開始時，對這筆命令會碰到的代號查一次資料庫，
// 「UUIDv5 那一列不存在、但工作區內有一列的 workbench_ref 是這個代號」就記下來，
// 這筆命令裡所有 rowUuid()／resolveWorkbenchRowId() 都對到那一列（處理器、守門、⌘Z 比對一致）。
// 有 UUIDv5 那一列就照舊用它；同代號有好幾列舊列時取在用、最早建立的那一列。已經重複的資料不在這裡修。

const legacyRowIds = new AsyncLocalStorage<Map<string, string>>()
const legacyKey = (collection: string, ref: string) => `${collection}\u0000${ref}`

type LegacyHit = { id: string; ref: string; live: boolean; at: Date | null }

/**
 * 支援對應的集合：讀取端以 workbench_ref 送給工作台、主鍵由 rowUuid() 推導的表（只在這個工作區裡找）。
 * where 明寫 deletedAt: undefined＝軟刪除層照字面查、不加「在用」條件：已刪的舊列也要對到（同代號重建＝復活、還原）。
 */
const LEGACY_REF_LOOKUP: Partial<Record<PersistedCollection, (refs: string[], workspaceId: string) => Promise<LegacyHit[]>>> = {
  projects: async (refs, workspaceId) =>
    (await q().project.findMany({ where: { workspaceId, operatingProfile: { workbenchRef: { in: refs } }, deletedAt: undefined }, select: { id: true, deletedAt: true, createdAt: true, operatingProfile: { select: { workbenchRef: true } } } }))
      .map((row) => ({ id: row.id, ref: row.operatingProfile?.workbenchRef ?? "", live: !row.deletedAt, at: row.createdAt })),
  issues: async (refs, workspaceId) =>
    legacyHits(await q().projectTask.findMany({ where: { workbenchRef: { in: refs }, project: { workspaceId }, deletedAt: undefined }, select: { id: true, workbenchRef: true, deletedAt: true, createdAt: true } })),
  phases: async (refs, workspaceId) =>
    legacyHits(await q().projectPhaseNode.findMany({ where: { workbenchRef: { in: refs }, project: { workspaceId }, deletedAt: undefined }, select: { id: true, workbenchRef: true, deletedAt: true, createdAt: true } })),
  milestones: async (refs, workspaceId) =>
    legacyHits(await q().projectMilestone.findMany({ where: { workbenchRef: { in: refs }, phaseNode: { project: { workspaceId } }, deletedAt: undefined }, select: { id: true, workbenchRef: true, deletedAt: true, createdAt: true } })),
  objectives: async (refs, workspaceId) =>
    legacyHits(await q().projectObjective.findMany({ where: { workbenchRef: { in: refs }, milestone: { phaseNode: { project: { workspaceId } } }, deletedAt: undefined }, select: { id: true, workbenchRef: true, deletedAt: true, createdAt: true } })),
  occasions: async (refs, workspaceId) =>
    legacyHits(await q().occasion.findMany({ where: { workbenchRef: { in: refs }, workspaceId, deletedAt: undefined }, select: { id: true, workbenchRef: true, deletedAt: true, createdAt: true } })),
  rhythms: async (refs, workspaceId) =>
    legacyHits(await q().rhythm.findMany({ where: { workbenchRef: { in: refs }, workspaceId, deletedAt: undefined }, select: { id: true, workbenchRef: true, deletedAt: true, createdAt: true } })),
  threads: async (refs, workspaceId) =>
    legacyHits(await q().operatingThread.findMany({ where: { workbenchRef: { in: refs }, workspaceId, deletedAt: undefined }, select: { id: true, workbenchRef: true, deletedAt: true, createdAt: true } })),
  commitments: async (refs, workspaceId) =>
    legacyHits(await q().operatingCommitment.findMany({ where: { workbenchRef: { in: refs }, workspaceId, deletedAt: undefined }, select: { id: true, workbenchRef: true, deletedAt: true, createdAt: true } })),
  goals: async (refs, workspaceId) =>
    legacyHits(await q().operatingGoal.findMany({ where: { workbenchRef: { in: refs }, workspaceId, deletedAt: undefined }, select: { id: true, workbenchRef: true, deletedAt: true, createdAt: true } })),
  decisions: async (refs, workspaceId) =>
    legacyHits(await q().operatingDecision.findMany({ where: { workbenchRef: { in: refs }, workspaceId, deletedAt: undefined }, select: { id: true, workbenchRef: true, deletedAt: true, createdAt: true } })),
}

function legacyHits(rows: Array<{ id: string; workbenchRef: string | null; deletedAt: Date | null; createdAt: Date }>): LegacyHit[] {
  return rows.map((row) => ({ id: row.id, ref: row.workbenchRef ?? "", live: !row.deletedAt, at: row.createdAt }))
}

/** 列裡指到別的集合的欄位（這些代號也要對到舊列，否則「掛到舊專案／舊里程碑」會對不上）。 */
const LEGACY_REF_FIELDS: Partial<Record<PersistedCollection, Array<[string, PersistedCollection]>>> = {
  issues: [["p", "projects"], ["msId", "milestones"], ["objectiveId", "objectives"]],
  milestones: [["projectId", "projects"], ["phaseId", "phases"]],
  objectives: [["milestoneId", "milestones"]],
  phases: [["projectId", "projects"]],
  occasions: [["projectId", "projects"]],
  rhythms: [["projectId", "projects"]],
  commitments: [["projectId", "projects"]],
  threads: [["p", "projects"]],
  projects: [["goal", "goals"]],
}

/** 一筆命令會碰到的（集合, 代號）：每一列自己的，加上列裡指到別的集合的欄位、節奏場次的節奏、物件備註的上層。 */
function legacyCandidates(changes: readonly Pick<RowChange, "collection" | "id" | "after">[]): Map<PersistedCollection, Set<string>> {
  const out = new Map<PersistedCollection, Set<string>>()
  const add = (collection: PersistedCollection, ref: unknown) => {
    if (typeof ref !== "string" || !ref || ref.length > 200 || UUID_PATTERN.test(ref) || !LEGACY_REF_LOOKUP[collection]) return
    const set = out.get(collection) ?? new Set<string>()
    set.add(ref)
    out.set(collection, set)
  }
  for (const change of changes) {
    const row = (change.after ?? {}) as Record<string, unknown>
    add(change.collection, change.id)
    for (const [field, target] of LEGACY_REF_FIELDS[change.collection] ?? []) add(target, row[field])
    if (change.collection === "sessions") add("rhythms", change.id.split("|")[0])
    if (change.collection === "objectComments") {
      add("issues", row.parent)
      add("milestones", row.parent)
    }
  }
  return out
}

/** 查這筆命令會碰到的代號，記下要對到舊列的那些（要在 legacyRowIds.run 裡呼叫）。 */
async function primeLegacyRowIds(changes: readonly Pick<RowChange, "collection" | "id" | "after">[], workspaceId: string): Promise<void> {
  const map = legacyRowIds.getStore()
  if (!map) return
  for (const [collection, refs] of legacyCandidates(changes)) {
    const pending = [...refs].filter((ref) => !map.has(legacyKey(collection, ref)))
    if (!pending.length) continue
    const rows = await LEGACY_REF_LOOKUP[collection]!(pending, workspaceId)
    for (const ref of pending) {
      const derived = deterministicUuid(WORKSPACE_SLUG, collection, ref)
      const hits = rows.filter((row) => row.ref === ref)
      if (!hits.length || hits.some((row) => row.id === derived)) continue
      hits.sort((a, b) => Number(b.live) - Number(a.live) || (a.at?.getTime() ?? 0) - (b.at?.getTime() ?? 0) || a.id.localeCompare(b.id))
      map.set(legacyKey(collection, ref), hits[0].id)
    }
  }
}

/**
 * 工作台送上來的 id 可能是業務 id（`FLD-…`），也可能本來就是主鍵。
 *
 * 後者只發生在「伺服器自己建的列」：專案硬碟的 ROOT／INBOX 由
 * `ensureProjectRootAndInbox()` 以隨機 UUID 建立、沒有 workbenchRef，讀取路徑只能把
 * 主鍵原樣交給工作台。那一列之後被改名或被當成 parent 時，再套一次 UUIDv5 會算出
 * 另一個主鍵，於是同一個資料夾變成兩列。所以長得像 UUID 的就原樣使用。
 */
export function resolveWorkbenchRowId(collection: PersistedCollection, ref: string): string {
  return UUID_PATTERN.test(ref) ? ref.toLowerCase() : rowUuid(collection, ref)
}

/**
 * 第 46 輪 G-15：復原守門比對列的 updated_at 時，要算出與處理器相同的主鍵。
 * 資料夾用 resolveWorkbenchRowId（ROOT／INBOX 是伺服器建的 UUID），其餘處理器一律 rowUuid。
 */
export function undoRowKey(collection: string, id: string): string {
  return collection === "folders" ? resolveWorkbenchRowId("folders", id) : rowUuid(collection as PersistedCollection, id)
}

/* ------------------------------------------------------------------ */
/* workspace 與席位                                                    */
/* ------------------------------------------------------------------ */

/**
 * 只在「要寫入時」解析／建立 workspace。
 *
 * 讀取路徑不呼叫這個函式：ARC-040 的「渲染空日誌不自動建立資料」在這裡的對應是
 * 打開頁面不應該在資料庫留下任何東西。
 */
async function ensureOperatingWorkspace(user: AuthenticatedUser): Promise<string> {
  const existing = await q().workspace.findUnique({ where: { slug: WORKSPACE_SLUG }, select: { id: true } })
  if (existing) return existing.id

  const created = await q().workspace.create({
    data: { type: "TEAM", name: "圓展", slug: WORKSPACE_SLUG, createdByProfileId: user.id },
    select: { id: true },
  })
  return created.id
}

/**
 * v5 用 'yz'／'lily' 指人；資料庫用 Profile uuid。對不到的人就丟掉，不編造。
 * 第 26j 輪（Owner #85）：同一個工作台身分可能有好幾位成員（或負責人＋共用帳號），表上最後一位會蓋掉前面的。
 * 送出命令的人若是一般席位（不能切換視角），他自己的身分一律對到他自己的 Profile——
 * 帶領人判斷、「新專案的負責人只能是自己」、錄節奏的人都以本人為準，不會變成同身分的另一個人。
 */
async function buildActorMap(self?: { seat: YuanzhanSeat; profileId: string }): Promise<Map<string, string>> {
  return (await buildActorContext(self)).actors
}

/** buildActorMap ＋「只有一位的工作台身分 → 那個人」（soleActors；好幾位同身分就不列，不猜是誰）。 */
async function buildActorContext(self?: { seat: YuanzhanSeat; profileId: string }): Promise<{ actors: Map<string, string>; soleActors: Map<string, string> }> {
  const seats = getYuanzhanSeats()
  const profiles = await q().profile.findMany({
    where: { email: { in: seats.map((seat) => seat.email) } },
    select: { id: true, email: true },
  })
  const byEmail = new Map(profiles.map((p) => [p.email.toLowerCase(), p.id]))

  const map = new Map<string, string>()
  const people = new Map<string, Set<string>>()
  for (const seat of seats) {
    const profileId = byEmail.get(seat.email.toLowerCase())
    if (profileId) map.set(seat.actor, profileId)
    // 共用帳號不代表任何一個人（AUT-010 #2），不算進「這個身分是誰」
    if (profileId && !seat.canSwitchActor) {
      if (!people.has(seat.actor)) people.set(seat.actor, new Set())
      people.get(seat.actor)!.add(profileId)
    }
  }
  if (self && !self.seat.canSwitchActor) map.set(self.seat.actor, self.profileId)
  const soleActors = new Map<string, string>()
  for (const [actor, ids] of people) if (ids.size === 1) soleActors.set(actor, [...ids][0])
  return { actors: map, soleActors }
}

function toProfileIds(actorIds: unknown, actors: Map<string, string>): string[] {
  if (!Array.isArray(actorIds)) return []
  return actorIds
    .map((actor) => (typeof actor === "string" ? actors.get(actor) : undefined))
    .filter((id): id is string => Boolean(id))
}

/* ------------------------------------------------------------------ */
/* 版本                                                                */
/* ------------------------------------------------------------------ */

async function readVersion(): Promise<number> {
  const row = await q().organizationSetting.findUnique({
    where: { orgKey_key: { orgKey: DEFAULT_ORG_KEY, key: VERSION_SETTING_KEY } },
    select: { value: true },
  })
  return typeof row?.value === "number" ? row.value : 0
}

/**
 * 把版本從 base 推進一號，回傳回給這個客戶端的版本。
 *
 * 版本檢查與推進原本是分開的兩步：兩批同時進來，都通過檢查、都寫成 N+1，
 * 雙方都以為自己有最新的資料，之後輪詢版本相同，再也不會把對方寫的併進來（日誌看起來沒存）。
 * 這裡用「值還是 base 才改」的條件更新；被別人搶先時照樣往前推（保證版本有變），
 * 但回給這個客戶端的是 base —— 它的下一次輪詢會看到落後、把對方的變更併進來。
 */
async function bumpVersion(profileId: string, base: number): Promise<number> {
  const where = { orgKey: DEFAULT_ORG_KEY, key: VERSION_SETTING_KEY }
  const claimed = await q().organizationSetting.updateMany({
    where: { ...where, value: { equals: base } },
    data: { value: base + 1, updatedById: profileId },
  })
  if (claimed.count === 1) return base + 1
  if (base === 0 && (await readVersion()) === 0) {
    // 第一次寫入：還沒有版本列
    await q().organizationSetting.upsert({
      where: { orgKey_key: where },
      create: { ...where, value: 1, updatedById: profileId },
      update: { value: 1, updatedById: profileId },
    })
    return 1
  }
  for (let i = 0; i < 5; i++) {
    const now = await readVersion()
    const moved = await q().organizationSetting.updateMany({
      where: { ...where, value: { equals: now } },
      data: { value: now + 1, updatedById: profileId },
    })
    if (moved.count === 1) break
  }
  return base
}

/* ------------------------------------------------------------------ */
/* 欄位轉換                                                            */
/* ------------------------------------------------------------------ */

const OCCASION_CATEGORIES = ["COMPANY_EVENT", "CLIENT_MEETING", "TRAVEL", "BIRTHDAY", "VISIT", "ADMIN"] as const
type OccasionCategory = (typeof OCCASION_CATEGORIES)[number]

const OCCASION_CATEGORY_BY_LABEL: Record<string, OccasionCategory> = {
  公司活動: "COMPANY_EVENT",
  客戶會議: "CLIENT_MEETING",
  出差: "TRAVEL",
  生日: "BIRTHDAY",
  拜訪: "VISIT",
  行政: "ADMIN",
  // 畫面上的類別名稱（OP_CATS；第 36 輪 O-10 類別就地改）：以前存進來會變成「公司活動」
  旅遊: "TRAVEL",
  慶生: "BIRTHDAY",
  企業參訪: "VISIT",
  行政事務: "ADMIN",
}

function toOccasionCategory(value: unknown): OccasionCategory {
  if (typeof value !== "string") return "COMPANY_EVENT"
  const upper = value.toUpperCase() as OccasionCategory
  if ((OCCASION_CATEGORIES as readonly string[]).includes(upper)) return upper
  return OCCASION_CATEGORY_BY_LABEL[value] ?? "COMPANY_EVENT"
}

/** 天粒度欄位是 `@q().Date`；帶時間會讓「哪一天」在時區邊界上算歪。 */
function toDateOnly(value: unknown): Date | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  return new Date(`${value}T00:00:00.000Z`)
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null
}

/** 工作台用 epoch 毫秒記時刻；欄位存 timestamp，轉換留在這條邊界上。 */
function toInstant(value: unknown): Date | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null
  return new Date(value)
}

/* ------------------------------------------------------------------ */
/* 每個集合的處理器                                                     */
/* ------------------------------------------------------------------ */

type ApplyContext = {
  workspaceId: string
  actors: Map<string, string>
  profileId: string
  /** 送出這批變更的席位（'yz' 為負責人）。月結只有負責人能動。 */
  actorKey: string
  /** 已結帳的月份（YYYY-MM）。一批命令內懶載入一次，月結變更時同步更新。 */
  closedPeriods?: Set<string>
  /** 伺服器自己補進命令紀錄 detail 的事實（例如報帳金額前後值）；每一筆命令重新開始。 */
  auditNotes?: string[]
  /** 這一筆是通過復原守門（assertUndoAllowed）的 ⌘Z；議題的重開把它當成明確意圖（第 45 輪）。每一筆命令重新設定。 */
  undoing?: boolean
  /** 只有一位的工作台身分 → 那個人的 Profile（第 26j 輪；負責人替成員建列時用，好幾位同身分就沒有）。 */
  soleActors?: Map<string, string>
}

/** 已結帳月份的交易只能加註、補憑證；金額、日期、歸屬唯讀（RES-032 §5.4 B-3）。 */
export class PeriodClosedError extends Error {
  constructor(public readonly period: string) {
    super(`${period} 已結帳，金額、日期與歸屬不能修改；需要時請負責人先解鎖。`)
    this.name = "PeriodClosedError"
  }
}

export class ForbiddenChangeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ForbiddenChangeError"
  }
}

const OWNER_ACTOR = "yz"

async function closedPeriodsOf(ctx: ApplyContext): Promise<Set<string>> {
  if (!ctx.closedPeriods) {
    const rows = await q().operatingPeriod.findMany({
      where: { workspaceId: ctx.workspaceId, status: "closed" },
      select: { period: true },
    })
    ctx.closedPeriods = new Set(rows.map((row) => row.period))
  }
  return ctx.closedPeriods
}

function monthOf(date: Date | null | undefined): string | null {
  return date ? date.toISOString().slice(0, 7) : null
}

/** 任一個涉及的月份已結帳就擋下。回傳被擋的月份，或 null。 */
async function lockedMonth(ctx: ApplyContext, ...dates: Array<Date | null | undefined>): Promise<string | null> {
  const closed = await closedPeriodsOf(ctx)
  for (const month of dates.map(monthOf)) if (month && closed.has(month)) return month
  return null
}

/* ------------------------------------------------------------------ */
/* 寫入權限（PLN-077 · SSOT-10，審查決定 D19）                          */
/* ------------------------------------------------------------------ */
//
// 畫面上的角色判斷擋不住人：資料庫模式下 stampAuthors() 會把沒有作者的列蓋上目前的人，
// editable() 於是對成員幾乎全開；而且打開開發者工具就能自己送命令。伺服器才是界線。
//
// 「沒權限」不等於「一定拒絕」：畫面每次 commit 會順手補衍生欄位，一筆留言的命令偶爾會
// 帶著一列內容其實沒變的交易或專案。這種列照資料庫現值比對，一樣就當作沒動（不寫也不擋）；
// 真的有改值才拒絕整筆命令。

const isOwnerActor = (ctx: ApplyContext) => ctx.actorKey === OWNER_ACTOR

/** 送出命令的席位對應的 Profile。共用帳號切換席位時，以席位為準。 */
const actorProfileId = (ctx: ApplyContext) => ctx.actors.get(ctx.actorKey) ?? ctx.profileId

function stableJson(value: unknown): string {
  if (value instanceof Date) return JSON.stringify(value.getTime())
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(",")}}`
  }
  return JSON.stringify(value ?? null)
}

/** next 裡的每一個欄位都跟資料庫現值一樣。jsonb 會重排鍵，所以用排序過的序列化比。 */
function unchanged(existing: object | null | undefined, next: Record<string, unknown>): boolean {
  if (!existing) return false
  const current = existing as Record<string, unknown>
  return Object.keys(next).every((key) => stableJson(current[key]) === stableJson(next[key]))
}
/**
 * 26h 安全修正 B1：「沒權限的人送來的列跟資料庫一樣就放行」這種比對，比的欄位若有送出者在 store 看不到的值
 * （預算、獎金比例／上限、健康…），猜對放行、猜錯被拒，等於讓人逐一試出數字。這些欄位一律先用資料庫的現值蓋掉再比——
 * 猜對、猜錯、不帶，結果都一樣；而且這條路徑只會 return 或拒絕，請求裡的值不會被寫進去。
 */
function withExisting<T extends Record<string, unknown>>(next: T, existing: object | null | undefined, keys: readonly string[]): T {
  if (!existing) return next
  const current = existing as Record<string, unknown>
  const out: Record<string, unknown> = { ...next }
  for (const key of keys) if (key in out) out[key] = current[key] ?? null
  return out as T
}

type ProjectAccess = { inWorkspace: boolean; lead: boolean; participant: boolean; viewer: boolean }

/**
 * 這個席位跟這個專案的關係。與讀取端 memberProjectIds() 同一條：
 * 專案負責人（lead），或專案裡有自己負責的工作（participant）。
 * 不快取：同一批命令裡剛建好的工作也要算進去。
 */
async function projectAccess(ctx: ApplyContext, projectId: string): Promise<ProjectAccess> {
  const project = await q().project.findUnique({
    where: { id: projectId },
    select: { ownerId: true, workspaceId: true, operatingProfile: { select: { memberAccess: true } } },
  })
  if (!project || (project.workspaceId && project.workspaceId !== ctx.workspaceId)) {
    return { inWorkspace: false, lead: false, participant: false, viewer: false }
  }
  if (isOwnerActor(ctx)) return { inWorkspace: true, lead: true, participant: true, viewer: true }
  const lead = project.ownerId === actorProfileId(ctx)
  // 參與＝可以整理（PROJ-03）：負責人明確設成「檢視」的人不能寫；沒設定的照舊看有沒有自己負責的工作。
  // 第 26l 輪：等級由 project-access-level.ts 算（與雲端資料夾、下載授權同一個函式；同一筆命令的交易裡讀）
  const level = await loadProjectAccessLevel({ workspaceId: ctx.workspaceId, profileId: actorProfileId(ctx), seatKey: ctx.actorKey, owner: false }, projectId, { client: q() })
  const participant = canEditProjectFiles(level)
  // 看得到這個專案（含負責人設成「檢視」的人）：專案備註串（P-18）用這一條。
  return { inWorkspace: true, lead, participant, viewer: canViewProject(level) }
}

/**
 * 可見性集中關卡的寫入側（安全線第 39 輪）：沒參與（projectAccessLevel＝none）的成員，
 * 對專案底下任何一列的寫入一律拒絕——讀取端（viewer-gate.ts）不給的列，寫入端也不收。
 * 目標專案與既有列原本所在的專案都要看得到；訊息不帶專案或列的名稱。
 * 專案還沒存在（同一批命令裡才建）交給各 apply 函式照原本的規則處理。
 */
const NOT_PARTICIPANT = "你沒有參與這個專案，不能在裡面寫入。"

async function milestoneProjectId(milestoneId: string): Promise<string | null> {
  const row = await q().projectMilestone.findUnique({ where: { id: milestoneId }, select: { phaseNode: { select: { projectId: true } } } })
  return row?.phaseNode?.projectId ?? null
}

async function channelProjectId(channelId: string): Promise<string | null> {
  const row = await q().projectChatChannel.findUnique({ where: { id: channelId }, select: { projectId: true } })
  return row?.projectId ?? null
}

/** 一筆變更碰到的專案（資料庫主鍵）：既有列所在的、以及送來的列要掛的。 */
const sameDay = (a: Date | null | undefined, b: Date | null | undefined) => (a ? a.getTime() : null) === (b ? b.getTime() : null)

async function projectsTouchedBy(change: RowChange, ctx: ApplyContext): Promise<string[]> {
  const actorKey = ctx.actorKey
  const actorProfile = ctx.actors.get(ctx.actorKey) ?? null
  const row = (change.after ?? {}) as Record<string, unknown>
  // 被指定的人例外只給「更新既有列、而且授權欄位都沒動」：不能新增、刪除，不能改誰負責／誰參加／掛哪個專案（第 39 輪複驗 B1）
  const isUpdate = change.op === "update"
  const ref = (collection: PersistedCollection, value: unknown) => (str(value) ? resolveWorkbenchRowId(collection, str(value)!) : null)
  const out: Array<string | null> = []
  switch (change.collection) {
    case "issues": {
      const existing = await q().projectTask.findUnique({
        where: { id: resolveWorkbenchRowId("issues", change.id) },
        select: {
          projectId: true, reviewerKey: true, ownerKey: true, milestoneId: true, objectiveId: true, kind: true, title: true,
          priority: true, dueAt: true, completedAt: true, startedOn: true, sizeClass: true, blocker: true, expectation: true,
          evidenceCount: true, relations: true, customFields: true, subtasks: true,
        },
      })
      const target = ref("projects", row.p)
      // 審核人是本人：只能送審核結果（reviewResult、reviewNote、reviewedAt、st）。負責人、審核人、專案、里程碑、
      // 目標、種類、標題任一個有變，就照一般守門（沒參與＝拒），不能借審核把自己變成參與者。
      const reviewOnly =
        isUpdate &&
        !!existing &&
        !!existing.reviewerKey &&
        existing.reviewerKey === actorKey &&
        target === existing.projectId &&
        (str(row.owner) ?? null) === (existing.ownerKey ?? null) &&
        (str(row.reviewer) ?? null) === existing.reviewerKey &&
        ref("milestones", row.msId) === (existing.milestoneId ?? null) &&
        ref("objectives", row.objectiveId) === (existing.objectiveId ?? null) &&
        toTaskKind(row.kind) === existing.kind &&
        (str(row.t) ?? "（未命名）") === existing.title &&
        // 其餘內容欄位也不能動（審核人只送審核結果與狀態）；換算方式與 applyIssue 相同
        (Number.isFinite(Number(row.pri)) ? Math.trunc(Number(row.pri)) : 2) === existing.priority &&
        sameDay(toDateOnly(row.due), existing.dueAt) &&
        sameDay(toDateOnly(row.done), existing.completedAt) &&
        sameDay(toDateOnly(row.started), existing.startedOn) &&
        (str(row.size) ?? null) === (existing.sizeClass ?? (str(row.size) === "M" ? "M" : null)) && // 讀取端沒有大小時補 "M"
        (str(row.blocker) ?? null) === (existing.blocker ?? null) &&
        (str(row.exp) ?? null) === (existing.expectation ?? null) &&
        (Number.isFinite(Number(row.ev)) ? Math.trunc(Number(row.ev)) : 0) === existing.evidenceCount &&
        stableJson(toJson(row.rel, [])) === stableJson(existing.relations) &&
        stableJson(toJson(row.cf, {})) === stableJson(existing.customFields) &&
        stableJson(toJson(row.sub, [])) === stableJson(existing.subtasks)
      if (reviewOnly) break
      out.push(existing?.projectId ?? null, target)
      break
    }
    case "threads": {
      const existing = await q().operatingThread.findUnique({ where: { id: resolveWorkbenchRowId("threads", change.id) }, select: { projectId: true } })
      out.push(existing?.projectId ?? null, ref("projects", row.p))
      break
    }
    case "occasions": {
      const existing = await q().occasion.findUnique({ where: { id: resolveWorkbenchRowId("occasions", change.id) }, select: { projectId: true, actorIds: true } })
      // 與會者是本人：可以寫紀要、準備、注意事項；與會者名單與專案不能動（不能把別人加進來、不能搬專案），也不能刪
      const sameActors = !!existing && [...toProfileIds(row.actorIds, ctx.actors)].sort().join(",") === [...existing.actorIds].sort().join(",")
      if (isUpdate && existing && actorProfile && existing.actorIds.includes(actorProfile) && sameActors && "projectId" in row && ref("projects", row.projectId) === existing.projectId) break
      out.push(existing?.projectId ?? null, ref("projects", row.projectId))
      break
    }
    case "commitments": {
      // 沒參與專案的承諾成員只拿到名稱與狀態（logs 被關卡拿掉）：不能寫，否則會把 logs 寫成空的。
      // 承諾的負責人是本人：可以更新，但負責人與專案不能動、不能刪
      const existing = await q().operatingCommitment.findUnique({ where: { id: resolveWorkbenchRowId("commitments", change.id) }, select: { projectId: true, ownerKey: true } })
      if (isUpdate && existing && existing.ownerKey === actorKey && str(row.owner) === actorKey && "projectId" in row && ref("projects", row.projectId) === existing.projectId) break
      out.push(existing?.projectId ?? null, ref("projects", row.projectId))
      break
    }
    case "rhythms": {
      // 節奏的負責人之一是本人：可以更新，但負責人名單與專案不能動、不能刪
      const existing = await q().rhythm.findUnique({ where: { id: resolveWorkbenchRowId("rhythms", change.id) }, select: { projectId: true, ownerIds: true } })
      const sameOwners = !!existing && [...toProfileIds(row.ownerIds, ctx.actors)].sort().join(",") === [...existing.ownerIds].sort().join(",")
      if (isUpdate && existing && actorProfile && existing.ownerIds.includes(actorProfile) && sameOwners && "projectId" in row && ref("projects", row.projectId) === existing.projectId) break
      out.push(existing?.projectId ?? null, ref("projects", row.projectId))
      break
    }
    case "sessions": {
      // 節奏場次（<rhythmId>|<日期>）跟著節奏：節奏的負責人之一是本人照放行（與讀取端 child-of:rhythms 一致），否則照專案守門
      const rhythmRef = change.id.split("|")[0] ?? ""
      const rhythm = rhythmRef ? await q().rhythm.findUnique({ where: { id: rowUuid("rhythms", rhythmRef) }, select: { projectId: true, ownerIds: true } }) : null
      if (rhythm && actorProfile && rhythm.ownerIds.includes(actorProfile)) break
      out.push(rhythm?.projectId ?? null)
      break
    }
    case "docObjects": {
      // 議題物件：既有列與送來的列掛的專案（agenda.projectId，或物件本身的 p／projectId）都要看得到；作者本人照放行（與讀取端 isAuthor 一致）
      const existing = await q().operatingDocObject.findUnique({ where: { id: rowUuid("docObjects", change.id) }, select: { authorKey: true, payload: true } })
      if (existing && existing.authorKey === actorKey) break
      if (!existing && str(row.author) === actorKey) break // 自己新建：掛專案時 agendaWithProject 另外要求參與
      const refsOf = (r: Record<string, unknown> | null | undefined) => {
        const agenda = r?.agenda && typeof r.agenda === "object" ? (r.agenda as Record<string, unknown>) : {}
        return [agenda.projectId, r?.p, r?.projectId].map((v) => ref("projects", v))
      }
      out.push(...refsOf((existing?.payload ?? null) as Record<string, unknown> | null), ...refsOf(row))
      break
    }
    case "repos":
      // Evidence Repo 以專案為鍵
      out.push(resolveWorkbenchRowId("projects", change.id))
      break
    case "phases": {
      const existing = await q().projectPhaseNode.findUnique({ where: { id: resolveWorkbenchRowId("phases", change.id) }, select: { projectId: true } })
      out.push(existing?.projectId ?? null, ref("projects", row.projectId))
      break
    }
    case "milestones": {
      // 第 42 輪安全驗證 B1：里程碑實際落在哪個專案由階段決定，階段所屬專案也要算進去（不能用 projectId 偷換）
      const phase = ref("phases", row.phaseId)
      const phaseProject = phase ? (await q().projectPhaseNode.findUnique({ where: { id: phase }, select: { projectId: true } }))?.projectId ?? null : null
      out.push(await milestoneProjectId(resolveWorkbenchRowId("milestones", change.id)), ref("projects", row.projectId), phaseProject)
      break
    }
    case "objectives": {
      const existing = await q().projectObjective.findUnique({ where: { id: resolveWorkbenchRowId("objectives", change.id) }, select: { milestoneId: true } })
      if (existing) out.push(await milestoneProjectId(existing.milestoneId))
      const target = ref("milestones", row.milestoneId)
      if (target) out.push(await milestoneProjectId(target))
      break
    }
    case "phaseCycles": {
      const existing = await q().projectPhaseCycle.findUnique({ where: { id: resolveWorkbenchRowId("phaseCycles", change.id) }, select: { projectId: true } })
      out.push(existing?.projectId ?? null, ref("projects", row.projectId))
      break
    }
    case "folders": {
      const existing = await q().projectFolder.findUnique({ where: { id: resolveWorkbenchRowId("folders", change.id) }, select: { projectId: true } })
      out.push(existing?.projectId ?? null, ref("projects", row.projectId))
      break
    }
    case "chatChannels":
      out.push(await channelProjectId(resolveWorkbenchRowId("chatChannels", change.id)), ref("projects", row.projectId))
      break
    case "chatMessages": {
      const existing = await q().projectChatMessage.findUnique({ where: { id: resolveWorkbenchRowId("chatMessages", change.id) }, select: { projectId: true } })
      out.push(existing?.projectId ?? null)
      const channel = ref("chatChannels", row.channelId)
      if (channel) out.push(await channelProjectId(channel))
      break
    }
    case "objectComments": {
      // 掛在專案上的備註由 applyComment 擋（看得到專案才能寫）；這裡補掛在任務、里程碑上的。
      // 審核人在自己審核的那一筆任務上留備註（退回並留言）放行，只限那一筆。
      const parent = str(row.parent)
      if (!parent) break
      const task = await q().projectTask.findUnique({ where: { id: resolveWorkbenchRowId("issues", parent) }, select: { projectId: true, reviewerKey: true } })
      if (task && task.reviewerKey && task.reviewerKey === actorKey) break
      if (task) out.push(task.projectId)
      else out.push(await milestoneProjectId(resolveWorkbenchRowId("milestones", parent)))
      break
    }
    default:
      break
  }
  return [...new Set(out.filter((id): id is string => !!id))]
}

/**
 * 專案底下的列的「刪除／整理」要可以整理的參與者（第 42 輪安全複驗）：guardProjectMembership 只擋沒參與的人，
 * 負責人設成「檢視」的成員也看得到專案，刪除分支要再擋一次。projectId 是資料庫主鍵；null＝不屬於任何專案，不在這一條。
 */
async function assertProjectEditor(ctx: ApplyContext, projectId: string | null | undefined, message: string): Promise<void> {
  if (isOwnerActor(ctx) || !projectId) return
  if (!(await projectAccess(ctx, projectId)).participant) throw new ForbiddenChangeError(message)
}

async function guardProjectMembership(change: RowChange, ctx: ApplyContext): Promise<void> {
  if (isOwnerActor(ctx)) return
  for (const projectId of await projectsTouchedBy(change, ctx)) {
    const access = await projectAccess(ctx, projectId)
    if (access.inWorkspace && !access.viewer) throw new ForbiddenChangeError(NOT_PARTICIPANT)
  }
}

/**
 * 推導列（derivedFrom 有值，例如由合約條款產生的里程碑或活動）只能標記履行，不能改內容或刪除；
 * 成員也不能自己造一列推導列。與畫面的 opGuard() 同一條。
 */
function guardDerived(
  existing: { derivedFrom: string | null } | null,
  next: Record<string, unknown> | null,
  frozen: Record<string, unknown> | null,
  ctx: ApplyContext,
): void {
  if (existing?.derivedFrom) {
    if (!next) throw new ForbiddenChangeError(`這是由 ${existing.derivedFrom} 推導的紀錄，不能刪除。`)
    if (frozen && !unchanged(existing, frozen)) {
      throw new ForbiddenChangeError(`這是由 ${existing.derivedFrom} 推導的紀錄，只能標記履行，不能修改內容。`)
    }
    return
  }
  if (next && next.derivedFrom && !isOwnerActor(ctx)) {
    throw new ForbiddenChangeError("推導紀錄由負責人建立。")
  }
}

async function savedProjectIdOrNull(ref: string | null): Promise<string | null> {
  if (!ref) return null
  const id = resolveWorkbenchRowId("projects", ref)
  const row = await q().project.findUnique({ where: { id }, select: { id: true } })
  return row ? row.id : null
}

/**
 * 任務↔專案（新版介面 P-07，Owner 2026-12-06 決定 #7）。
 *
 * 營運的活動、節奏、承諾與日誌的今日議題、議題物件可以掛到一個專案（可空）。規則：
 *   - 列裡沒帶 projectId 這個鍵就不動（還沒更新的分頁送來的列），不因此把關聯清掉；
 *   - 掛上或換到另一個專案：要是那個專案的負責人、帶領人或可以整理的參與者（與專案硬碟同一條）；
 *   - 這一列本身能不能改由呼叫端決定（mayRelink），改不了的人送來的關聯變更一律擋下；
 *   - 對不到已保存的專案時留空（與活動原本的寫法相同），不拒絕整筆。
 * 拿掉關聯（設成空）只需要這一列的權限。
 */
async function linkedProjectId(
  row: Record<string, unknown>,
  current: string | null | undefined,
  ctx: ApplyContext,
  mayRelink: boolean,
): Promise<{ projectId?: string | null }> {
  if (!("projectId" in row)) return {}
  const next = await savedProjectIdOrNull(str(row.projectId))
  if (next === (current ?? null)) return { projectId: next }
  if (!mayRelink) throw new ForbiddenChangeError("這一筆你不能改它屬於哪個專案。")
  if (next) {
    const access = await projectAccess(ctx, next)
    if (!access.inWorkspace || !(access.lead || access.participant)) {
      throw new ForbiddenChangeError("只能掛到你參與（可以整理）的專案。")
    }
  }
  return { projectId: next }
}

/** 只認同一個工作區、而且沒被刪掉的資料夾。 */
async function savedFolderIdOrNull(ref: string | null, workspaceId: string): Promise<string | null> {
  if (!ref) return null
  const id = resolveWorkbenchRowId("folders", ref)
  const row = await q().projectFolder.findFirst({ where: { id, workspaceId, deletedAt: null }, select: { id: true } })
  return row ? row.id : null
}

const MEETING_EDIT_DENIED = "專案會議只有負責人、與會者本人或專案帶領人可以修改。"

/** 專案會議的修改權（安全線 H2，畫面 pmtCanMeeting）：負責人、與會者本人、專案帶領人。 */
async function mayEditProjectMeeting(ctx: ApplyContext, existing: { projectId: string | null; actorIds: string[] }): Promise<boolean> {
  if (isOwnerActor(ctx) || !existing.projectId) return true
  if (existing.actorIds.includes(actorProfileId(ctx))) return true
  return (await projectAccess(ctx, existing.projectId)).lead
}

async function applyOccasion(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("occasions", change.id)
  const existing = await q().occasion.findFirst({ where: { id, workspaceId: ctx.workspaceId } })

  if (change.op === "delete") {
    guardDerived(existing, null, null, ctx)
    // 第 42 輪安全複驗：掛在專案上的活動／會議，只能檢視的成員不能刪（不掛專案的照原本規則）
    await assertProjectEditor(ctx, existing?.projectId, "你在這個專案只能檢視，不能刪除它的會議或活動。")
    await removeSpine(q(), "occasions", id)
    await q().occasion.deleteMany({ where: { id, workspaceId: ctx.workspaceId } })
    return
  }

  const row = (change.after ?? {}) as Record<string, unknown>
  const onDate = toDateOnly(row.onDate)
  if (!onDate) throw new Error(`occasion ${change.id} has no usable onDate`)

  const data = {
    workspaceId: ctx.workspaceId,
    title: str(row.title) ?? "（未命名）",
    category: toOccasionCategory(row.cat),
    onDate,
    endOn: toDateOnly(row.endOn),
    place: str(row.place),
    actorIds: toProfileIds(row.actorIds, ctx.actors),
    star: row.star === true,
    prep: (Array.isArray(row.prep) ? row.prep : []) as Prisma.InputJsonValue,
    recap: str(row.recap),
    derivedFrom: str(row.derivedFrom),
    remind: str(row.remind),
    // 會議（PLN-075 OD-D）：連結的專案、會議資料夾、外部與會者、注意事項。
    // 專案與資料夾對不到已保存的列時留空而不是拒絕整筆 —— 活動本身仍然成立，
    // 少的只是那條連結。
    // 掛到專案（P-07）：活動的參與者或負責人才能換專案，而且要參與那個專案；沒帶這個鍵就不動。
    ...(await linkedProjectId(row, existing?.projectId, ctx, !existing || isOwnerActor(ctx) || existing.actorIds.includes(actorProfileId(ctx)) || !existing.actorIds.length)),
    folderId: await savedFolderIdOrNull(str(row.folderId), ctx.workspaceId),
    externalGuests: str(row.guests),
    cautions: str(row.cautions),
    // 會議時間（P-15）：沒帶這個鍵就不動（舊用戶端不會清掉）
    ...("at" in row ? { timeText: str(row.at)?.slice(0, 40) ?? null } : {}),
  }
  guardDerived(existing, data, { title: data.title, category: data.category, onDate: data.onDate, endOn: data.endOn, derivedFrom: data.derivedFrom }, ctx)
  // 有會議資料夾的活動不能換專案（第 36 輪 · O-10，修 OP-14）：資料夾在原專案，換了資料夾就留在那邊、會議跟資料夾對不起來。
  if (existing?.folderId && "projectId" in data && (data.projectId ?? null) !== (existing.projectId ?? null)) {
    throw new ForbiddenChangeError("這個活動有會議資料夾，資料夾在原本的專案，不能換專案。")
  }
  // 安全線 H2：掛在專案上的會議，內容（紀要、注意事項、日期、與會者…）只有負責人、與會者本人或專案帶領人能改——
  // 與畫面 pmtCanMeeting 同一條（檢視者、沒列在與會者的參與者都不行）。畫面順手帶上、內容沒變的列不擋也不寫。
  if (existing?.projectId && !(await mayEditProjectMeeting(ctx, existing))) {
    if (unchanged(existing, data)) return
    throw new ForbiddenChangeError(MEETING_EDIT_DENIED)
  }

  await q().occasion.upsert({ where: { id }, create: { id, ...data, workbenchRef: change.id }, update: { ...data, workbenchRef: change.id } })
  await syncOccasion(q(), id)
}

const RHYTHM_PARTICIPANT_ONLY = "只有負責人或這個節奏的參與者能修改或刪除。"

async function applyRhythm(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("rhythms", change.id)
  const existing = await q().rhythm.findFirst({ where: { id, workspaceId: ctx.workspaceId } })
  // 非負責人只能動自己是參與者的節奏（與畫面 omCanRhythmOwner＝isOwner() || ownerIds.includes(me)、omCanRhEdit 同一條）。
  // 有參與者、自己不在裡面：一律拒（第 36 輪 · O-08，較嚴的那條，連內容沒變的列也不收）；標記每一次走 sessions。
  // 刪除也在這一條之後（第 36 輪安全驗證：刪除曾在守門之前 return）。
  if (existing && !isOwnerActor(ctx) && existing.ownerIds.length && !existing.ownerIds.includes(actorProfileId(ctx))) {
    throw new ForbiddenChangeError("只有這個節奏的參與者能改它的規則。")
  }
  // 沒有參與者的舊節奏（ownerIds 空）因此只有負責人能改或刪（安全線 H1；順手帶上、內容沒變的列照舊放行）。
  const rhythmLocked = !!existing && !isOwnerActor(ctx) && !existing.ownerIds.includes(actorProfileId(ctx))

  if (change.op === "delete") {
    if (rhythmLocked) throw new ForbiddenChangeError(RHYTHM_PARTICIPANT_ONLY)
    guardDerived(existing, null, null, ctx)
    // 刪節奏會連每一次的紀錄一起刪（第 42 輪）：有別人記的那一次，只有負責人能刪；參與者請改用「停用」。
    if (existing && !isOwnerActor(ctx)) {
      // 以「原始紀錄者」判斷（紀錄者不會被改寫，B3）；不知道誰記的舊資料也算別人的
      const others = await q().rhythmSession.count({ where: { rhythmId: id, OR: [{ recordedById: null }, { recordedById: { not: actorProfileId(ctx) } }] } })
      if (others) throw new ForbiddenChangeError("這個節奏有別人記的紀錄，只有負責人能刪；不想再產生新的一次請用「停用」。")
    }
    await q().rhythm.deleteMany({ where: { id, workspaceId: ctx.workspaceId } })
    return
  }

  const row = (change.after ?? {}) as Record<string, unknown>
  const dtstart = toDateOnly(row.dtstart)
  if (!dtstart) throw new Error(`rhythm ${change.id} has no usable dtstart`)
  if (!str(row.rrule)) throw new Error(`rhythm ${change.id} has no rrule`)

  const data = {
    workspaceId: ctx.workspaceId,
    title: str(row.title) ?? "（未命名）",
    kind: row.kind === "admin" ? ("ADMIN" as const) : ("RITUAL" as const),
    scope: row.scope === "personal" ? ("PERSONAL" as const) : ("COMPANY" as const),
    ownerIds: toProfileIds(row.ownerIds, ctx.actors),
    rrule: String(row.rrule),
    dtstart,
    // 停用／結束日（第 36 輪 · O-08，修 OP-15）：沒帶這個鍵就不動——舊用戶端的存檔不會把停用改回啟用、也不會清掉結束日。
    ...("until" in row || !existing ? { until: toDateOnly(row.until) } : {}),
    timeOfDay: str(row.timeOfDay),
    timezone: str(row.timezone) ?? "Asia/Taipei",
    expectMedia: Array.isArray(row.expectMedia) ? row.expectMedia.filter((m): m is string => typeof m === "string") : [],
    derivedFrom: str(row.derivedFrom),
    remind: str(row.remind),
    ...("active" in row || !existing ? { active: row.active !== false } : {}),
    // 掛到專案（P-07）：負責人或這個節奏的負責人（與畫面 omCanRhythmOwner 同一條）。
    ...(await linkedProjectId(row, existing?.projectId, ctx, !existing || isOwnerActor(ctx) || existing.ownerIds.includes(actorProfileId(ctx)))),
  }
  guardDerived(
    existing,
    data,
    { title: data.title, kind: data.kind, scope: data.scope, rrule: data.rrule, dtstart: data.dtstart, until: "until" in data ? data.until : (existing?.until ?? null), derivedFrom: data.derivedFrom },
    ctx,
  )
  if (rhythmLocked) {
    // 畫面順手帶上、內容沒變的列當作沒動；真的有改值才拒絕。
    if (unchanged(existing, data)) return
    throw new ForbiddenChangeError(RHYTHM_PARTICIPANT_ONLY)
  }

  await q().rhythm.upsert({ where: { id }, create: { id, ...data, workbenchRef: change.id }, update: { ...data, workbenchRef: change.id } })
}

async function applySession(change: RowChange, ctx: ApplyContext): Promise<void> {
  // 比對鍵是 `<rhythmId>|<occurrenceDate>`，與 Prisma 的 rhythm_sessions_occurrence_key 同義。
  const [rawRhythmId, rawDate] = change.id.split("|")
  const rhythmId = rowUuid("rhythms", rawRhythmId ?? "")
  const occurrenceDate = toDateOnly(rawDate)
  if (!occurrenceDate) throw new Error(`session ${change.id} has no usable occurrence date`)
  // 標記每一次（第 36 輪 · O-09）：負責人、這個節奏的參與者，或節奏沒有參與者（與畫面 omCanMark 同一條）
  if (!isOwnerActor(ctx)) {
    const rhythm = await q().rhythm.findFirst({ where: { id: rhythmId, workspaceId: ctx.workspaceId }, select: { ownerIds: true } })
    if (rhythm && rhythm.ownerIds.length && !rhythm.ownerIds.includes(actorProfileId(ctx))) {
      throw new ForbiddenChangeError("只有這個節奏的參與者能記這一次。")
    }
  }

  if (change.op === "delete") {
    const existing = await q().rhythmSession.findUnique({
      where: { rhythmId_occurrenceDate: { rhythmId, occurrenceDate } },
      select: { id: true, recordedById: true },
    })
    // 刪掉別人記的那一次（第 42 輪，round-36 安全驗證延後項）：只有記的本人或負責人；不知道誰記的（舊資料）也只有負責人。
    if (existing && !isOwnerActor(ctx) && existing.recordedById !== actorProfileId(ctx)) {
      throw new ForbiddenChangeError(SESSION_DELETE_FORBIDDEN)
    }
    if (existing) {
      await removeSpine(q(), "rhythm_sessions", existing.id)
      await q().rhythmSession.delete({ where: { id: existing.id } })
    }
    return
  }

  const row = (change.after ?? {}) as Record<string, unknown>
  const state = row.state === "skip" ? ("SKIP" as const) : row.state === "moved" ? ("MOVED" as const) : ("DONE" as const)
  const before = await q().rhythmSession.findUnique({
    where: { rhythmId_occurrenceDate: { rhythmId, occurrenceDate } },
    select: { note: true, recordedById: true },
  })
  // 先去頭尾空白再判斷（只有空白＝清空）
  const note = str(typeof row.note === "string" ? row.note.trim() : row.note)
  // 第 42 輪安全驗證 B3：別人記的那一次（含不知道誰記的舊資料），非本人也非負責人不能改它的紀錄內容——
  // 清空、改寫都不行；可以照舊標狀態（已跑／跳過／改期）。紀錄者永遠是第一個記的人，不會因為別人存了一次就轉移，
  // 所以「先改寫成自己的再刪」與「先改寫再刪整個節奏」都繞不過去。
  const others = !!before && !isOwnerActor(ctx) && before.recordedById !== actorProfileId(ctx)
  if (others && (before?.note ?? "").trim() !== (note ?? "")) throw new ForbiddenChangeError(SESSION_DELETE_FORBIDDEN)
  // O-09（第 42 輪）：AI 帶入的草稿沒改過不能存——伺服器記得發出去的草稿雜湊（session-draft 那一次寫進 AI 帳本），
  // 送來的紀錄跟其中一份一字不差（空白不計）就拒絕；不靠畫面記得。
  if (note && note !== (before?.note ?? null) && (await isUnchangedSessionDraft(ctx, change.id, note))) {
    throw new ForbiddenChangeError("這是 AI 帶入的草稿，改過（至少看過、修一下）再存。")
  }

  const saved = await q().rhythmSession.upsert({
    where: { rhythmId_occurrenceDate: { rhythmId, occurrenceDate } },
    create: {
      rhythmId,
      occurrenceDate,
      state,
      movedTo: toDateOnly(row.movedTo),
      note,
      recordedById: actorProfileId(ctx),
    },
    // 紀錄者不轉移（B3）；別人那一次的內容沿用資料庫的值
    update: { state, movedTo: toDateOnly(row.movedTo), note: others ? (before?.note ?? null) : note },
    select: { id: true },
  })

  await syncSession(q(), saved.id)
}


const SESSION_DELETE_FORBIDDEN = "別人記的那一次，只有記的本人或負責人能改寫、清掉或刪除。"

async function isUnchangedSessionDraft(ctx: ApplyContext, ref: string, note: string): Promise<boolean> {
  const hash = sessionDraftHash(note)
  const rows = await q().operatingAiDraft.findMany({
    where: { workspaceId: ctx.workspaceId, kind: "session_draft", subjectType: "rhythm", subjectRef: ref.slice(0, 200) },
    select: { fields: true },
    take: 50,
  })
  return rows.some((r) => Array.isArray(r.fields) && (r.fields as unknown[]).some((f) => !!f && typeof f === "object" && (f as Record<string, unknown>).key === "draftHash" && (f as Record<string, unknown>).value === hash))
}

/* ------------------------------------------------------------------ */
/* M2：日常協作資料                                                     */
/* ------------------------------------------------------------------ */

/**
 * 工作台的狀態字串對 Work 模組的兩個列舉。
 *
 * 「驗收中」在 ProjectStatus 裡沒有對應值，但在 ProjectPhase 裡有（REVIEW），
 * 所以它拆成 status=ACTIVE + phase=REVIEW。原始字串一律存進側表的 operatingStatus，
 * 工作台讀回來看到的還是自己那一個字，不會因為往返而變。
 */
const PROJECT_STATUS_MAP: Record<string, { status: "EXPLORING" | "ACTIVE" | "PAUSED" | "COMPLETED" | "ARCHIVED"; phase: "DISCOVERY" | "PLANNING" | "EXECUTION" | "REVIEW" | "MAINTENANCE" }> = {
  商機: { status: "EXPLORING", phase: "DISCOVERY" },
  進行中: { status: "ACTIVE", phase: "EXECUTION" },
  驗收中: { status: "ACTIVE", phase: "REVIEW" },
  已完成: { status: "COMPLETED", phase: "MAINTENANCE" },
  // 工作台表單的第四個選項實際送來的是「已結案」。少了這一列，結案的專案會落到
  // 下面的 fallback，被存成 EXPLORING —— 也就是「商機」。
  已結案: { status: "COMPLETED", phase: "MAINTENANCE" },
  暫停: { status: "PAUSED", phase: "PLANNING" },
}

const TASK_STATUS_MAP: Record<string, "TODO" | "IN_PROGRESS" | "DONE" | "BLOCKED"> = {
  Todo: "TODO",
  Doing: "IN_PROGRESS",
  // TaskStatus 沒有 REVIEW；原字串保留在 operatingStatus，列舉取最接近的。
  Review: "IN_PROGRESS",
  Done: "DONE",
}

/** TODO 與審核是同一張表的兩種 kind。看不懂的值退回 TODO。 */
function toTaskKind(value: unknown): "TODO" | "REVIEW" {
  return typeof value === "string" && value.toUpperCase() === "REVIEW" ? "REVIEW" : "TODO"
}

const REVIEW_STATES = ["PENDING", "IN_REVIEW", "PASSED", "CHANGES_REQUESTED", "WAIVED"] as const
type ReviewState = (typeof REVIEW_STATES)[number]

/** 審核結果。空值要留 null —— 「還沒審」與「審過但待補」不是同一件事。 */
function toReviewState(value: unknown): ReviewState | null {
  const upper = typeof value === "string" ? value.toUpperCase() : ""
  return (REVIEW_STATES as readonly string[]).includes(upper) ? (upper as ReviewState) : null
}

function toJson(value: unknown, fallback: Prisma.InputJsonValue): Prisma.InputJsonValue {
  return (value === undefined || value === null ? fallback : value) as Prisma.InputJsonValue
}

async function applyProject(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("projects", change.id)
  const existing = await q().project.findUnique({ where: { id }, include: { operatingProfile: true } })
  if (existing?.workspaceId && existing.workspaceId !== ctx.workspaceId) {
    throw new ForbiddenChangeError("這個專案不屬於目前的工作區。")
  }
  // 專案負責人（lead）可以改自己帶的專案；刪專案、改別人的專案、轉移負責人只有負責人（yz）能做。
  const lead = isOwnerActor(ctx) || (!!existing && existing.ownerId === actorProfileId(ctx))

  if (change.op === "delete") {
    if (existing && !isOwnerActor(ctx)) throw new ForbiddenChangeError("專案只有負責人可以刪除。")
    await q().project.deleteMany({ where: { id, workspaceId: ctx.workspaceId } })
    return
  }

  const row = (change.after ?? {}) as Record<string, unknown>
  const operatingStatus = str(row.status) ?? "商機"
  const mapped = PROJECT_STATUS_MAP[operatingStatus] ?? PROJECT_STATUS_MAP["商機"]
  // 對不到席位的負責人（讀回來是空字串）維持原本的人，不因為誰存了一次就把專案改到他名下。
  const ownerId =
    (typeof row.owner === "string" ? ctx.actors.get(row.owner) : undefined) ?? existing?.ownerId ?? actorProfileId(ctx)

  const core = {
    ownerId,
    workspaceId: ctx.workspaceId,
    name: str(row.t) ?? "（未命名專案）",
    clientName: str(row.client),
    status: mapped.status,
    phase: mapped.phase,
    startedAt: toDateOnly(row.start),
  }

  // 專案總表的三欄（RES-034）。只在這一列真的帶著那個鍵時才寫：
  // 還沒更新的分頁送來的列沒有這些鍵，不能因此把資料庫裡的值清成空的。
  const brief: { nextAction?: string | null; priorityTier?: number | null; description?: string | null; health?: "GOOD" | "WATCH" | "RISK" } = {}
  if ("next" in row) brief.nextAction = str(row.next)
  // 專案健康（第 42 輪專案列表）：只在列裡帶著 health 時才寫；看不懂的值不寫（不把既有的值改掉）。
  if ("health" in row) {
    const health = String(row.health ?? "").toUpperCase()
    if (health === "GOOD" || health === "WATCH" || health === "RISK") brief.health = health
  }
  if ("desc" in row) brief.description = str(row.desc)
  if ("tier" in row) {
    const tier = Math.trunc(Number(row.tier))
    brief.priorityTier = Number.isFinite(tier) && tier >= 1 && tier <= 5 ? tier : null
  }

  const profileCore = {
    client: str(row.client),
    goalId: typeof row.goal === "string" && row.goal ? rowUuid("goals", row.goal) : null,
    engagementType: str(row.type),
    operatingStatus,
    ...("line" in row ? { productLine: str(row.line) } : {}),
    evidenceRepoTag: str(row.repo),
    startedOn: toDateOnly(row.start),
  }

  if (!isOwnerActor(ctx)) {
    if (!existing) {
      // 成員可以開自己帶的專案，不能替別人開。
      if (ownerId !== actorProfileId(ctx)) throw new ForbiddenChangeError("新專案的負責人只能是你自己；要指派給別人請找負責人。")
    } else if (!lead) {
      // 26h B1 同型：健康（第 42 輪）沒參與的人在 store 看不到——對他們用現值蓋掉再比，猜不出來；
      // 看得到健康的參與者照舊整列比（他們改健康會被拒，R42）。
      const seesHealth = (await projectAccess(ctx, id)).viewer
      // 看不到健康的人，畫面上的列本來就沒有 health；帶了就是自己拼的列——不管值對不對一律拒（結果不取決於值）
      if (!seesHealth && "health" in row) throw new ForbiddenChangeError("只有這個專案的負責人可以修改它。")
      const compared = seesHealth ? { ...core, ...brief } : withExisting({ ...core, ...brief }, existing, ["health"])
      if (unchanged(existing, compared) && unchanged(existing.operatingProfile, profileCore)) return
      throw new ForbiddenChangeError("只有這個專案的負責人可以修改它。")
    } else if (ownerId !== existing.ownerId) {
      throw new ForbiddenChangeError("專案負責人只能由負責人轉移。")
    }
  }

  await q().project.upsert({ where: { id }, create: { id, ...core, ...brief }, update: { ...core, ...brief } })

  // 預算、獎金率與上限是負責人的設定（RES-044 FIN-10）：
  //   - 只有負責人寫得進去；成員送來的這三個欄位一律不理，免得表單上的空值把預算蓋成 0；
  //   - 列裡沒帶這個鍵就不動（成員拿到的非參與專案本來就沒有這三欄，見 operating-store-scope.ts）。
  //   建立時沒寫到的欄位走 schema 預設 0。
  const int = (value: unknown) => (Number.isFinite(Number(value)) ? Math.trunc(Number(value)) : 0)
  const money: { bonusRatePct?: number; bonusCapPct?: number; budgetAmount?: number } = {}
  if (ctx.actorKey === OWNER_ACTOR) {
    if ("rate" in row) money.bonusRatePct = int(row.rate)
    if ("cap" in row) money.bonusCapPct = int(row.cap)
    if ("budget" in row) money.budgetAmount = int(row.budget)
  }
  // 參與者與權限（PROJ-03）：只有負責人寫得進去；成員送來的一律不理，列裡沒帶就不動。
  const access: { memberAccess?: Prisma.InputJsonValue } = {}
  // 第 26l 輪：白名單是有效席位的工作台身分（含還沒登入、還沒有 Profile 的新成員），不再只認有 Profile 的人——
  // 否則負責人替剛加入的成員設的專案權限會被靜默丟掉。共用帳號（yz）本來就不需要設。
  if (isOwnerActor(ctx) && "members" in row) access.memberAccess = normalizeMemberAccess(row.members, [...new Set([...ctx.actors.keys(), ...getYuanzhanSeats().filter((seat) => !seat.canSwitchActor).map((seat) => seat.actor)])])
  const profile = { ...profileCore, ...money, ...access }

  await q().operatingProjectProfile.upsert({
    where: { projectId: id },
    create: { projectId: id, ...profile, workbenchRef: change.id },
    update: { ...profile, workbenchRef: change.id },
  })
}

async function applyIssue(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("issues", change.id)
  const existing = await q().projectTask.findUnique({ where: { id } })
  const existingAccess = existing ? await projectAccess(ctx, existing.projectId) : null
  if (existingAccess && !existingAccess.inWorkspace) throw new ForbiddenChangeError("這筆工作不屬於目前的工作區。")
  // 自己負責、自己審核、還沒指派、或自己帶的專案裡的工作才改得動（畫面的 progressable() 同一條）。
  // 安全線 H2 複驗：還沒指派負責人的工作，要可以整理這個專案的人才能改（只能檢視的成員不能改、不能認領）。
  const mayTouchExisting =
    !existing ||
    isOwnerActor(ctx) ||
    (!existing.ownerKey && !!(existingAccess?.participant || existingAccess?.lead)) ||
    existing.ownerKey === ctx.actorKey ||
    existing.reviewerKey === ctx.actorKey ||
    !!existingAccess?.lead

  if (change.op === "delete") {
    // 刪除：負責人、專案帶領人，或自己負責而且可以整理這個專案的人（只能檢視的成員連自己負責的也不能刪）
    if (existing && !(isOwnerActor(ctx) || existingAccess?.lead || (existing.ownerKey === ctx.actorKey && existingAccess?.participant))) {
      throw new ForbiddenChangeError("只能刪除自己負責的工作（而且要能整理這個專案），或自己帶的專案裡的工作。")
    }
    await q().projectTask.deleteMany({ where: { id } })
    return
  }

  const row = (change.after ?? {}) as Record<string, unknown>
  const projectRef = str(row.p)
  if (!projectRef) throw new Error(`issue ${change.id} has no project`)

  const projectId = rowUuid("projects", projectRef)
  const access = await projectAccess(ctx, projectId)
  // 工作項不先於專案存在。缺專案就讓這一筆被拒，而不是造一個空殼專案出來。
  if (!access.inWorkspace) throw new Error(`issue ${change.id} references a project that is not saved yet`)
  // 安全線 H2：新增任務（含搬進別的專案）要能整理那個專案；只能檢視的成員不能在專案裡新增任務（畫面 pmCanLinkTo 同一條）。
  if (!isOwnerActor(ctx) && (!existing || existing.projectId !== projectId) && !access.participant) {
    throw new ForbiddenChangeError("你在這個專案只能檢視，不能新增任務。")
  }

  // 直接掛里程碑（PLN-075 S2）：「里程碑底下的 TODO」不該被迫先發明一個目標。
  // objectiveId 仍然存在，但不再是必要的中間層。
  const milestoneRef = str(row.msId)
  let milestoneId: string | null = null
  if (milestoneRef) {
    milestoneId = rowUuid("milestones", milestoneRef)
    const milestone = await q().projectMilestone.findUnique({ where: { id: milestoneId }, select: { id: true } })
    if (!milestone) throw new Error(`issue ${change.id} references a milestone that is not saved yet`)
  }

  // 目標（里程碑底下更細的分組）。對不到已保存的目標時留空，工作本身照存。
  const objectiveRef = str(row.objectiveId)
  let objectiveId: string | null = null
  if (objectiveRef) {
    const candidate = rowUuid("objectives", objectiveRef)
    const objective = await q().projectObjective.findUnique({ where: { id: candidate }, select: { id: true } })
    objectiveId = objective ? objective.id : null
  }

  const reviewerKey = str(row.reviewer)
  const operatingStatus = str(row.st) ?? "Todo"
  const data = {
    projectId,
    objectiveId,
    title: str(row.t) ?? "（未命名）",
    // 審核任務（Migration ②）。欄位缺席時落在預設 TODO ／ null，
    // 所以既有工作台送上來的舊形狀列不會因此改變語意。
    kind: toTaskKind(row.kind),
    milestoneId,
    reviewerId: (reviewerKey ? ctx.actors.get(reviewerKey) : undefined) ?? null,
    reviewerKey,
    reviewResult: toReviewState(row.reviewResult),
    reviewedAt: toInstant(row.reviewedAt),
    reviewNote: str(row.reviewNote),
    status: TASK_STATUS_MAP[operatingStatus] ?? ("TODO" as const),
    operatingStatus,
    priority: Number.isFinite(Number(row.pri)) ? Math.trunc(Number(row.pri)) : 2,
    dueAt: toDateOnly(row.due),
    completedAt: toDateOnly(row.done),
    ownerKey: str(row.owner),
    startedOn: toDateOnly(row.started),
    sizeClass: str(row.size),
    blocker: str(row.blocker),
    expectation: str(row.exp),
    evidenceCount: Number.isFinite(Number(row.ev)) ? Math.trunc(Number(row.ev)) : 0,
    relations: toJson(row.rel, []),
    customFields: toJson(row.cf, {}),
    subtasks: toJson(row.sub, []),
  }

  if (!mayTouchExisting) {
    if (unchanged(existing, data)) return
    throw new ForbiddenChangeError("只能修改自己負責或審核的工作，或自己帶的專案裡的工作。")
  }

  await q().projectTask.upsert({ where: { id }, create: { id, ...data, workbenchRef: change.id }, update: { ...data, workbenchRef: change.id } })
}

async function applyGoal(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("goals", change.id)

  if (change.op === "delete") {
    await q().operatingGoal.deleteMany({ where: { id, workspaceId: ctx.workspaceId } })
    return
  }

  const row = (change.after ?? {}) as Record<string, unknown>
  const data = {
    workspaceId: ctx.workspaceId,
    title: str(row.t) ?? "（未命名目標）",
    period: str(row.period) ?? "",
    progressPct: Number.isFinite(Number(row.pct)) ? Math.trunc(Number(row.pct)) : 0,
    warning: str(row.warn),
  }

  await q().operatingGoal.upsert({ where: { id }, create: { id, ...data, workbenchRef: change.id }, update: { ...data, workbenchRef: change.id } })
}

async function applyDecision(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("decisions", change.id)

  if (change.op === "delete") {
    await q().operatingDecision.deleteMany({ where: { id, workspaceId: ctx.workspaceId } })
    return
  }

  const row = (change.after ?? {}) as Record<string, unknown>
  const data = {
    workspaceId: ctx.workspaceId,
    authorId: ctx.profileId,
    title: str(row.t) ?? "（未命名決議）",
    body: str(row.body) ?? str(row.why),
    decidedOn: toDateOnly(row.d),
  }

  await q().operatingDecision.upsert({ where: { id }, create: { id, ...data, workbenchRef: change.id }, update: { ...data, workbenchRef: change.id } })
}

/** 一天的日誌有沒有寫東西：有字的行、嵌了物件，或掛了引用（b.refs）。 */
function journalBlocksHaveContent(blocks: unknown): boolean {
  if (!Array.isArray(blocks)) return false
  return blocks.some((block) => {
    if (!block || typeof block !== "object") return false
    const b = block as Record<string, unknown>
    return b.t === "obj" || (typeof b.text === "string" && b.text.trim().length > 0) || (Array.isArray(b.refs) && b.refs.length > 0)
  })
}

/**
 * 有內容的一天不能被整天刪除。
 *
 * 工作台唯一會送出日誌 delete 的操作，是復原「剛新增的空白日期」。其餘的 delete 都不是
 * 使用者的意思，而是前端比對錯了對象 —— 2026-10-06 正式站一筆「自動保存」帶著五筆
 * delete 進來：使用者只是切到個人空間，前端拿空的那一本去比，就把團隊日誌整本判成刪除。
 * 前端已經修掉，但伺服器不能靠前端守這條線：還開著舊版分頁的人會照樣送。
 *
 * 在套用任何一筆變更之前先檢查。命令不是交易，等到 applyJournal 才擋，
 * 同一筆命令裡排在前面的變更已經寫進去了。
 */
async function assertJournalDeletesAreEmpty(changes: RowChange[], ctx: ApplyContext): Promise<void> {
  for (const [collection, visibility] of [["journal", "company"], ["privateJournal", "private"]] as const) {
    const days = changes
      .filter((change) => change.collection === collection && change.op === "delete")
      .map((change) => toDateOnly(change.id))
      .filter((day): day is Date => day !== null)
    if (!days.length) continue

    const rows = await q().operatingJournalEntry.findMany({
      where: { workspaceId: ctx.workspaceId, authorId: ctx.profileId, visibility, onDate: { in: days } },
      select: { onDate: true, blocks: true },
    })
    const written = rows.filter((row) => journalBlocksHaveContent(row.blocks))
    if (!written.length) continue

    const list = written.map((row) => row.onDate.toISOString().slice(0, 10)).join("、")
    throw new ForbiddenChangeError(
      `日誌 ${list} 有內容，不能整天刪除；這筆變更沒有套用，原本的內容還在。請重新整理頁面。`,
    )
  }
}

/**
 * 日誌以日期為鍵，一人一天一筆。
 *
 * 不用 rowUuid：唯一鍵是 (workspace, author, onDate)，讓資料庫自己認人，
 * 這樣同一天兩個席位各寫各的，不會因為推導出同一個 id 而互相覆蓋。
 */
async function applyJournal(change: RowChange, ctx: ApplyContext): Promise<void> {
  await applyJournalBook(change, ctx, "company")
}

/** 個人空間的日誌：同一張表的 private 那一本。visibility 由集合決定，不信任前端送來的欄位。 */
async function applyPrivateJournal(change: RowChange, ctx: ApplyContext): Promise<void> {
  await applyJournalBook(change, ctx, "private")
}

async function applyJournalBook(change: RowChange, ctx: ApplyContext, visibility: "company" | "private"): Promise<void> {
  const onDate = toDateOnly(change.id)
  if (!onDate) throw new Error(`journal ${change.id} is not a date key`)

  const key = { workspaceId_authorId_onDate_visibility: { workspaceId: ctx.workspaceId, authorId: ctx.profileId, onDate, visibility } }

  if (change.op === "delete") {
    // 走到這裡的 delete 已經過 assertJournalDeletesAreEmpty()：那一天是空白頁。
    await q().operatingJournalEntry.deleteMany({
      where: { workspaceId: ctx.workspaceId, authorId: ctx.profileId, onDate, visibility },
    })
    return
  }

  const row = (change.after ?? {}) as Record<string, unknown>
  const data = {
    title: str(row.title),
    blocks: toJson(row.blocks, []),
  }

  // 第 41 輪：compare-and-set（見 journal-cas.ts）。帶了 baseHash 就在交易裡、拿著這個人這一天的鎖比對資料庫現值。
  const baseHash = (change as RowChange & { baseHash?: unknown }).baseHash
  if (typeof baseHash === "string") {
    await q().$executeRaw`SELECT pg_advisory_xact_lock(${JOURNAL_CAS_LOCK_NAMESPACE}::int, hashtext(${`${ctx.workspaceId}|${ctx.profileId}|${change.id}|${visibility}`}))`
    const current = await q().operatingJournalEntry.findUnique({ where: key, select: { blocks: true } })
    const now = current ? journalBlocksHash(current.blocks) : ""
    if (now !== baseHash) throw new JournalStaleError(change.id)
  }

  await q().operatingJournalEntry.upsert({
    where: key,
    create: { workspaceId: ctx.workspaceId, authorId: ctx.profileId, onDate, visibility, ...data },
    update: data,
  })
}


/* ------------------------------------------------------------------ */
/* 專案軌：階段 → 里程碑 → 判準                                         */
/* ------------------------------------------------------------------ */

const PHASE_VALUES = ["DISCOVERY", "PLANNING", "EXECUTION", "REVIEW", "MAINTENANCE"] as const
type PhaseValue = (typeof PHASE_VALUES)[number]

function toPhaseValue(value: unknown): PhaseValue {
  const upper = typeof value === "string" ? (value.toUpperCase() as PhaseValue) : "EXECUTION"
  return (PHASE_VALUES as readonly string[]).includes(upper) ? upper : "EXECUTION"
}

/**
 * 里程碑在 Prisma 必須掛在一個階段下，但工作台允許里程碑先存在、階段之後再說。
 * 補一個推導出來的 EXECUTION 階段承接它們（PLN-073 §2.1 的決定）。
 */
async function ensureDefaultPhase(projectId: string): Promise<string> {
  const id = deterministicUuid(WORKSPACE_SLUG, "phases", `${projectId}:default`)
  const existing = await q().projectPhaseNode.findUnique({ where: { id }, select: { id: true } })
  if (existing) return id

  const today = new Date()
  await q().projectPhaseNode.create({
    data: { id, projectId, phase: "EXECUTION", label: "執行", startDate: today, endDate: today },
  })
  return id
}

const STAGE_KINDS = ["PROPOSAL", "CONTRACT", "EXECUTION", "ACCEPTANCE", "CLOSING", "CUSTOM"] as const
type StageKind = (typeof STAGE_KINDS)[number]

/** 五格流程的種類。舊形狀的階段列沒有這一欄，留 null。 */
function toStageKind(value: unknown): StageKind | null {
  const upper = typeof value === "string" ? value.toUpperCase() : ""
  return (STAGE_KINDS as readonly string[]).includes(upper) ? (upper as StageKind) : null
}

const PHASE_FORBIDDEN = "只有參與這個專案的人（專案負責人或有負責工作的人）可以調整階段。"

async function applyPhase(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("phases", change.id)
  const existing = await q().projectPhaseNode.findUnique({ where: { id } })
  const existingAccess = existing ? await projectAccess(ctx, existing.projectId) : null
  if (existingAccess && !existingAccess.inWorkspace) throw new ForbiddenChangeError("這個階段不屬於目前的工作區。")
  if (change.op === "delete") {
    if (existingAccess && !existingAccess.participant) throw new ForbiddenChangeError(PHASE_FORBIDDEN)
    await q().projectPhaseNode.deleteMany({ where: { id } })
    return
  }

  const row = (change.after ?? {}) as Record<string, unknown>
  const projectRef = str(row.projectId)
  if (!projectRef) throw new Error(`phase ${change.id} has no project`)
  const projectId = rowUuid("projects", projectRef)
  const access = await projectAccess(ctx, projectId)
  if (!access.inWorkspace) throw new Error(`phase ${change.id} references a project that is not saved yet`)

  // 期（PLN-075）。可空是硬規定：v5 既有的階段列沒有期，照樣要寫得進來。
  const cycleRef = str(row.cycleId)
  let phaseCycleId: string | null = null
  if (cycleRef) {
    const candidate = rowUuid("phaseCycles", cycleRef)
    const cycle = await q().projectPhaseCycle.findUnique({ where: { id: candidate }, select: { id: true, projectId: true } })
    // 期與階段必須同一個專案；對不上就當作沒有期，不把階段掛到別人的期底下。
    phaseCycleId = cycle && cycle.projectId === projectId ? cycle.id : null
  }
  const ordinal = Math.trunc(Number(row.ordinal))

  const start = toDateOnly(row.startOn) ?? new Date()
  const data = {
    projectId,
    phase: toPhaseValue(row.phase),
    label: str(row.label) ?? "（未命名階段）",
    startDate: start,
    endDate: toDateOnly(row.endOn) ?? start,
    phaseCycleId,
    ordinal: Number.isFinite(ordinal) && ordinal > 0 ? ordinal : null,
    stageKind: toStageKind(row.stageKind),
  }
  if (!access.participant || (existingAccess && !existingAccess.participant)) {
    if (unchanged(existing, data)) return
    throw new ForbiddenChangeError(PHASE_FORBIDDEN)
  }
  await q().projectPhaseNode.upsert({ where: { id }, create: { id, ...data, workbenchRef: change.id }, update: { ...data, workbenchRef: change.id } })
}

async function applyMilestone(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("milestones", change.id)
  const existing = await q().projectMilestone.findUnique({ where: { id } })
  if (change.op === "delete") {
    guardDerived(existing, null, null, ctx)
    // 第 42 輪安全複驗：只能檢視的成員不能刪里程碑（與新增／修改同一條）
    if (existing) await assertProjectEditor(ctx, await milestoneProjectId(id), MILESTONE_VIEW_ONLY)
    await removeSpine(q(), "project_milestones", id)
    await q().projectMilestone.deleteMany({ where: { id } })
    return
  }

  const row = (change.after ?? {}) as Record<string, unknown>
  const projectRef = str(row.projectId)
  if (!projectRef) throw new Error(`milestone ${change.id} has no project`)
  const projectId = rowUuid("projects", projectRef)
  const exists = await q().project.findUnique({ where: { id: projectId }, select: { id: true } })
  if (!exists) throw new Error(`milestone ${change.id} references a project that is not saved yet`)

  const phaseRef = str(row.phaseId)
  // 第 42 輪安全驗證 B1：里程碑實際所屬專案＝階段所屬專案。送來的 projectId 要等於它；
  // 既有的里程碑還要等於原本所屬的專案（里程碑不能被搬到別的專案）。負責人與出處的守門都用這個實際專案。
  if (phaseRef) {
    const phase = await q().projectPhaseNode.findUnique({ where: { id: rowUuid("phases", phaseRef) }, select: { projectId: true } })
    if (phase && phase.projectId !== projectId) throw new ForbiddenChangeError(MILESTONE_PROJECT_MISMATCH)
  }
  if (existing) {
    const was = await milestoneProjectId(id)
    if (was && was !== projectId) throw new ForbiddenChangeError(MILESTONE_PROJECT_MISMATCH)
  }
  const phaseNodeId = phaseRef ? rowUuid("phases", phaseRef) : await ensureDefaultPhase(projectId)

  const data = {
    phaseNodeId,
    title: str(row.title) ?? "（未命名里程碑）",
    // 空字串＝日期待補；存 null 而不是猜一個日期，否則它會跑進日曆。
    date: toDateOnly(row.dueOn),
    acceptance: str(row.accept),
    derivedFrom: str(row.derivedFrom),
    remind: str(row.remind),
    // 獎金只有負責人能設（Owner #9）；成員送來的列沒有 bonus（沒參與的專案被讀取端拿掉）或不是負責人：沿用資料庫的值，
    // 不會因為成員標了「已達成」就被清成 0（第 21 輪 O-07）。
    bonusAmount: isOwnerActor(ctx) && "bonus" in row ? Math.max(0, toAmount(row.bonus)) : (existing?.bonusAmount ?? 0),
    // 已達成／進行中。之前沒有寫進來，重整後每個里程碑都回到「進行中」。
    status: row.state === "done" ? ("COMPLETED" as const) : ("UPCOMING" as const),
    // 交付夾是連結不是包含：資料夾不會被搬進里程碑。
    folderId: await savedFolderIdOrNull(str(row.folderId), ctx.workspaceId),
  }
  // 里程碑負責人（第 42 輪 Owner #63）：可空（空＝沿用專案帶領人）；只有專案帶領人或負責人能改。
  // 列裡沒帶 owner（舊分頁）就沿用資料庫的值。
  let ownerKey: string | null = existing?.ownerKey ?? null
  if ("owner" in row) {
    const want = str(row.owner)
    if (want && !ctx.actors.has(want)) throw new ForbiddenChangeError("里程碑負責人要是團隊裡的人。")
    if ((want ?? null) !== ownerKey) {
      if (!isOwnerActor(ctx) && !(await projectAccess(ctx, projectId)).lead) throw new ForbiddenChangeError(MILESTONE_OWNER_FORBIDDEN)
      ownerKey = want
    }
  }
  // 需求書出處（第 42 輪 Owner #73）：伺服器自己從同一專案的檔案讀回那一段，前端送來的原文與雜湊一律不信。
  let sourceRef: Prisma.InputJsonValue | typeof Prisma.DbNull = existing?.sourceRef == null ? Prisma.DbNull : (existing.sourceRef as Prisma.InputJsonValue)
  if ("src" in row) {
    const before = storedSource(existing?.sourceRef)
    const want = row.src == null || row.src === "" ? null : parseSourceInput(row.src)
    if (row.src != null && row.src !== "" && !want) throw new ForbiddenChangeError("需求書出處的格式不對。")
    if (!sameSource(before, want ? { ...want, h: "" } : null)) {
      const access = await projectAccess(ctx, projectId)
      if (!access.participant) throw new ForbiddenChangeError("只有參與這個專案的人可以對應需求書出處。")
      // 原本的出處指向送出者看不到的檔：成員不能清空或換掉它（他的畫面根本拿不到這一欄）
      if (before && !isOwnerActor(ctx) && !(await canUseSourceAsset(ctx, projectId, access.lead, before.asset))) throw new ForbiddenChangeError(SOURCE_NOT_VISIBLE)
      sourceRef = want ? await resolveMilestoneSource(ctx, projectId, access.lead, want) : Prisma.DbNull
    }
  }
  // 第 42 輪安全複驗：只能檢視（或沒參與）的成員不能建立里程碑，也不能改名稱、日期、驗收方式、階段、交付夾、提醒；
  // 標狀態（已達成／進行中）照 Owner 2026-12-05 #2 看得到的人都能按，不在這一條。
  if (!isOwnerActor(ctx)) {
    const content = { phaseNodeId: data.phaseNodeId, title: data.title, date: data.date, acceptance: data.acceptance, folderId: data.folderId, remind: data.remind }
    if (!existing || !unchanged(existing, content)) {
      if (!(await projectAccess(ctx, projectId)).participant) throw new ForbiddenChangeError(MILESTONE_VIEW_ONLY)
    }
  }
  // 推導的里程碑只能改狀態、交付夾與提醒。
  guardDerived(
    existing,
    data,
    { phaseNodeId: data.phaseNodeId, title: data.title, date: data.date, acceptance: data.acceptance, derivedFrom: data.derivedFrom, bonusAmount: data.bonusAmount },
    ctx,
  )
  // 第 44 輪（F 線 · Owner #69，只追加）：標成已達成的那一刻記 completedAt（里程碑回顧訪談從這裡開 7 天）；
  // 原本就是已達成的不改時間，改回進行中清空。
  const completedAt = data.status === "COMPLETED" ? (existing?.status === "COMPLETED" ? (existing.completedAt ?? null) : new Date()) : null
  const extra = { ownerKey, sourceRef }
  await q().projectMilestone.upsert({ where: { id }, create: { id, ...data, ...extra, completedAt, workbenchRef: change.id }, update: { ...data, ...extra, completedAt, workbenchRef: change.id } })
  await syncMilestone(q(), id)
}

const MILESTONE_OWNER_FORBIDDEN = "里程碑負責人只有專案帶領人或負責人能改。"
const MILESTONE_VIEW_ONLY = "你在這個專案只能檢視，不能新增或修改里程碑的內容；可以標記達成。"
const MILESTONE_PROJECT_MISMATCH = "里程碑的階段與專案對不上；里程碑不能搬到別的專案。"
const SOURCE_NOT_VISIBLE = "只能對應這個專案裡、你看得到的文件。"

/** 這份檔案送出者看不看得到（與 store 讀檔同一條：團隊空間或自己上傳的；機密只給帶領人與負責人）。不存在也回 false。 */
async function canUseSourceAsset(ctx: ApplyContext, projectId: string, lead: boolean, refCode: string) {
  const asset = await q().operatingAsset.findUnique({
    where: { refCode },
    select: { workspaceId: true, projectId: true, status: true, sensitivity: true, space: true, authorKey: true, authorProfileId: true, deletedAt: true },
  })
  return (
    !!asset &&
    !asset.deletedAt &&
    asset.workspaceId === ctx.workspaceId &&
    asset.projectId === projectId &&
    asset.status === "ready" &&
    // 私人檔只算上傳者本人（第 26j 輪：以 Profile 為準，舊列退回席位）
    (asset.space === "team" || isOwnAuthor(asset, { profileId: ctx.profileId, seatKeys: [ctx.actorKey] })) &&
    (asset.sensitivity !== "confidential" || isOwnerActor(ctx) || lead)
  )
}

/**
 * 需求書出處只能指向「同一個專案」、而且送出的人看得到的檔案（機密檔只有帶領人與負責人）；
 * 段落要在檔案抽出的文字範圍內。回傳要存的 { asset, para, h }（h 由伺服器讀回原文算出）。
 * 不存在、別的專案、看不到，回同一句話（不透露那份檔案存不存在、叫什麼）。
 */
async function resolveMilestoneSource(ctx: ApplyContext, projectId: string, lead: boolean, want: { asset: string; para: number }): Promise<Prisma.InputJsonValue> {
  // 第 42 輪安全驗證 B4：看不看得到與 store 讀檔同一條（含別人的私人空間）；看不到的檔不論段落是否在範圍內都回同一句
  if (!(await canUseSourceAsset(ctx, projectId, lead, want.asset))) throw new ForbiddenChangeError(SOURCE_NOT_VISIBLE)
  const asset = await q().operatingAsset.findUnique({ where: { refCode: want.asset }, select: { extractedText: true } })
  if (!asset) throw new ForbiddenChangeError(SOURCE_NOT_VISIBLE)
  const paras = sourceParagraphs(asset.extractedText)
  if (want.para > paras.length) throw new ForbiddenChangeError("文件裡沒有這一段。")
  return { asset: want.asset, para: want.para, h: want.para ? paragraphHash(paras[want.para - 1]) : "" }
}


async function applyObjective(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("objectives", change.id)
  // 第 42 輪安全複驗：里程碑的目標（判準）跟著里程碑——只能檢視的成員不能新增、改、刪
  const existingObjective = await q().projectObjective.findUnique({ where: { id }, select: { milestoneId: true } })
  if (existingObjective) await assertProjectEditor(ctx, await milestoneProjectId(existingObjective.milestoneId), MILESTONE_VIEW_ONLY)
  if (change.op === "delete") {
    await q().projectObjective.deleteMany({ where: { id } })
    return
  }

  const row = (change.after ?? {}) as Record<string, unknown>
  const milestoneRef = str(row.milestoneId)
  if (!milestoneRef) throw new Error(`objective ${change.id} has no milestone`)
  const milestoneId = rowUuid("milestones", milestoneRef)
  const exists = await q().projectMilestone.findUnique({ where: { id: milestoneId }, select: { id: true } })
  if (!exists) throw new Error(`objective ${change.id} references a milestone that is not saved yet`)
  await assertProjectEditor(ctx, await milestoneProjectId(milestoneId), MILESTONE_VIEW_ONLY)

  const data = { milestoneId, title: str(row.title) ?? "（未命名判準）" }
  await q().projectObjective.upsert({ where: { id }, create: { id, ...data, workbenchRef: change.id }, update: { ...data, workbenchRef: change.id } })
}

/* ------------------------------------------------------------------ */
/* M3：Evidence、承諾、容量                                             */
/* ------------------------------------------------------------------ */

async function applyDocument(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("docs", change.id)
  // 承諾的來源文件（合約、手冊、職位說明書的條文）由負責人維護（第 36 輪安全驗證）：成員不能新增、改寫或刪除；
  // 「從條文建立承諾」走 commitments，不改文件本身。
  if (!isOwnerActor(ctx)) throw new ForbiddenChangeError("承諾的來源文件由負責人維護。")
  if (change.op === "delete") {
    await q().operatingDocument.deleteMany({ where: { id, workspaceId: ctx.workspaceId } })
    return
  }
  const row = (change.after ?? {}) as Record<string, unknown>
  const data = {
    workspaceId: ctx.workspaceId,
    direction: str(row.dir) ?? "內部",
    title: str(row.t) ?? "（未命名文件）",
    clauses: toJson(row.clauses, []),
  }
  await q().operatingDocument.upsert({ where: { id }, create: { id, ...data, workbenchRef: change.id }, update: { ...data, workbenchRef: change.id } })
}

async function applyCommitment(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("commitments", change.id)
  const existingCommit = await q().operatingCommitment.findFirst({ where: { id, workspaceId: ctx.workspaceId }, select: { projectId: true, ownerKey: true } })
  // 承諾只有負責人或承諾的負責人能改、補紀錄、刪除（與畫面 omCanCommit 同一條，第 36 輪安全驗證 · O-11）；
  // 成員新建承諾只能掛自己為負責人；承諾負責人本人也不能把負責人改成別人。
  if (!isOwnerActor(ctx)) {
    if (existingCommit && existingCommit.ownerKey !== ctx.actorKey) throw new ForbiddenChangeError("只有這個承諾的負責人能改它。")
    if (change.op !== "delete" && str(((change.after ?? {}) as Record<string, unknown>).owner) !== ctx.actorKey) throw new ForbiddenChangeError("承諾的負責人不能改成別人。")
  }
  if (change.op === "delete") {
    await q().operatingCommitment.deleteMany({ where: { id, workspaceId: ctx.workspaceId } })
    return
  }
  const row = (change.after ?? {}) as Record<string, unknown>
  const data = {
    workspaceId: ctx.workspaceId,
    // 掛到專案（P-07）：負責人或承諾的負責人（與畫面 omCanCommit 同一條）。
    ...(await linkedProjectId(row, existingCommit?.projectId, ctx, !existingCommit || isOwnerActor(ctx) || existingCommit.ownerKey === ctx.actorKey)),
    documentRef: str(row.doc),
    clauseRef: str(row.clause),
    direction: str(row.dir) ?? "內部",
    title: str(row.t) ?? "（未命名承諾）",
    ownerKey: str(row.owner),
    status: str(row.st) ?? "履行中",
    cadence: str(row.due),
    logs: toJson(row.logs, []),
  }
  await q().operatingCommitment.upsert({ where: { id }, create: { id, ...data, workbenchRef: change.id }, update: { ...data, workbenchRef: change.id } })
}

const THREAD_VIEW_ONLY_CREATE = "你在這個專案只能檢視，不能開新的議題串。"
const THREAD_VIEW_ONLY = "你在這個專案只能檢視：可以在議題串留言，不能改標題、結案、重新開啟或整理檔案。"
const THREAD_CLOSED_VIEW_ONLY = "這個議題串已經結案，只能檢視的成員不能再留言。"

type ThreadMessage = Record<string, unknown>

function threadMessages(value: unknown): ThreadMessage[] {
  return Array.isArray(value) ? value.filter((m): m is ThreadMessage => !!m && typeof m === "object" && !Array.isArray(m)) : []
}

/** 訊息的身分：作者＋時間＋內容（訊息沒有獨立 id）。 */
const threadMessageKey = (m: ThreadMessage) => stableJson([m.w ?? null, m.ts ?? null, m.x ?? null])

/** 新訊息只留工作台會寫的欄位（不讓別的欄位跟著進來）。 */
/** 議題串的寫入上限（安全線 H2 第二次修正：防止灌爆單一議題串）。超過整筆拒絕、不寫入。 */
const THREAD_MAX_NEW_PER_COMMAND = 50
const THREAD_MAX_MESSAGE_CHARS = 8000
const THREAD_MAX_MESSAGES = 2000
const THREAD_MAX_BYTES = 2 * 1024 * 1024

function cleanThreadMessage(m: ThreadMessage): ThreadMessage {
  const out: ThreadMessage = { w: m.w, ts: typeof m.ts === "string" ? m.ts.slice(0, 40) : "", x: typeof m.x === "string" ? m.x : "" }
  if (typeof m.at === "number" && Number.isFinite(m.at)) out.at = m.at
  if (typeof m.id === "string") out.id = m.id.slice(0, 80)
  return out
}

/**
 * 議題串的訊息以資料庫為準合併（安全線 H2 · Owner #80）。不論誰送來（負責人也一樣）：
 *   - 資料庫裡的每一則（別人的、本人的）都原樣保留、順序不變：送來的清單少了、改了、換了作者、換了位置都不影響；
 *   - 送來的清單裡「本人」的訊息，資料庫沒有同一則（作者＋時間＋內容）的，就是新訊息，依送來的順序一律接在最後；
 *     同一則送兩次（例如連發兩則一模一樣的）照次數比對，不會吞掉也不會多寫；
 *   - 冒別人名義的新訊息丟掉。
 * 不靠位置對應：兩個人同時留言（各自的清單都以為自己是第 N 則）、舊分頁送舊清單、把新訊息插在最前面，本人的新訊息都會留下。
 * 同一個議題串的兩筆寫入在交易裡依序進行（commandRowRefs 的 advisory lock），後一筆讀到的是前一筆提交後的訊息。
 * 改寫本人既有訊息不再支援（畫面沒有這個動作）：改過的內容會當成一則新訊息接在後面，原本那則留著——寧可多一則，不丟任何一則。
 */
function mergeThreadMessages(
  before: ThreadMessage[],
  sent: ThreadMessage[],
  actorKey: string,
  options: { clean?: (m: ThreadMessage) => ThreadMessage; allowOther?: (m: ThreadMessage) => boolean } = {},
): ThreadMessage[] {
  const clean = options.clean ?? cleanThreadMessage
  const merged = [...before]
  const stored = new Map<string, number>()
  for (const m of before) stored.set(threadMessageKey(m), (stored.get(threadMessageKey(m)) ?? 0) + 1)
  for (const m of sent) {
    if (m.w !== actorKey && !options.allowOther?.(m)) continue
    const key = threadMessageKey(m)
    const left = stored.get(key) ?? 0
    if (left > 0) {
      stored.set(key, left - 1)
      continue
    }
    merged.push(clean(m))
  }
  return merged
}

/** 新增訊息的上限（議題串與議題物件的討論共用）：一筆最多 50 則、每則 8000 字、一串最多 2000 則或 2MB。超過整筆拒絕。 */
function assertMessageLimits(before: ThreadMessage[], merged: ThreadMessage[]): void {
  const added = merged.slice(before.length)
  if (added.length > THREAD_MAX_NEW_PER_COMMAND) throw new ForbiddenChangeError(`一次最多新增 ${THREAD_MAX_NEW_PER_COMMAND} 則訊息。`)
  if (added.some((m) => typeof m.x === "string" && m.x.length > THREAD_MAX_MESSAGE_CHARS)) throw new ForbiddenChangeError(`一則訊息最多 ${THREAD_MAX_MESSAGE_CHARS} 字。`)
  if (added.length && (merged.length > THREAD_MAX_MESSAGES || Buffer.byteLength(JSON.stringify(merged)) > THREAD_MAX_BYTES)) {
    throw new ForbiddenChangeError("這裡的訊息已經太多，請開新的議題繼續討論。")
  }
}

/** 議題物件的討論訊息：比議題串多兩個欄位——引用的物件（refs：{ty, rid}）與種類（proposal＝被移進討論的結論提案）。 */
function cleanAgendaMessage(m: ThreadMessage): ThreadMessage {
  const out = cleanThreadMessage(m)
  if (Array.isArray(m.refs)) {
    const refs = m.refs
      .filter((r): r is Record<string, unknown> => !!r && typeof r === "object" && !Array.isArray(r))
      .slice(0, 20)
      .map((r) => ({ ty: String(r.ty ?? "").slice(0, 20), rid: String(r.rid ?? "").slice(0, 80) }))
    if (refs.length) out.refs = refs
  }
  if (typeof m.kind === "string" && m.kind) out.kind = m.kind.slice(0, 20)
  return out
}

/** 可以整理這個專案（負責人、帶領人、可以整理的參與者）；不掛專案的列不在這一條。 */
async function canEditProject(ctx: ApplyContext, projectId: string | null | undefined): Promise<boolean> {
  if (isOwnerActor(ctx) || !projectId) return true
  return (await projectAccess(ctx, projectId)).participant
}

async function applyThread(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("threads", change.id)
  const existing = await q().operatingThread.findFirst({
    where: { id, workspaceId: ctx.workspaceId },
    select: { projectId: true, title: true, closed: true, messages: true, closeNote: true, files: true },
  })
  if (change.op === "delete") {
    // 第 42 輪安全複驗：專案的議題串，只能檢視的成員不能刪
    await assertProjectEditor(ctx, existing?.projectId, "你在這個專案只能檢視，不能刪除議題串。")
    // 安全線 H2 複驗：刪除與修改一致——不能刪別人的訊息，所以含有別人訊息的議題串只有負責人或專案帶領人能刪
    //（議題串的開串人沒有存進資料庫；可以整理的參與者能刪的是只有自己訊息、或還沒有訊息的議題串）。
    // 第二次修正：不掛專案的串沒有帶領人，含別人訊息時只有公司負責人能刪（開串人無法識別，照這一條）。
    if (existing && !isOwnerActor(ctx) && threadMessages(existing.messages).some((m) => m.w !== ctx.actorKey) && !(existing.projectId && (await projectAccess(ctx, existing.projectId)).lead)) {
      throw new ForbiddenChangeError("這個議題串裡有別人的訊息，只有負責人或專案帶領人可以刪除。")
    }
    await q().operatingThread.deleteMany({ where: { id, workspaceId: ctx.workspaceId } })
    return
  }
  const row = (change.after ?? {}) as Record<string, unknown>
  const projectRef = str(row.p)
  const sent = threadMessages(row.msgs)
  const before = existing ? threadMessages(existing.messages) : []
  const messages = existing ? mergeThreadMessages(before, sent, ctx.actorKey) : sent
  // 第二次修正：一筆命令最多新增 50 則、每則最多 8000 字、一個議題串最多 2000 則或 2MB；超過整筆拒絕、不寫入。
  assertMessageLimits(before, messages)
  const data = {
    workspaceId: ctx.workspaceId,
    projectId: projectRef ? rowUuid("projects", projectRef) : null,
    title: str(row.t) ?? "（未命名討論）",
    closed: row.closed === true,
    messages: messages as Prisma.InputJsonValue,
    closeNote: (row.close ?? null) as Prisma.InputJsonValue,
    files: Array.isArray(row.files) ? row.files.filter((f): f is string => typeof f === "string") : [],
  }
  // 安全線 H2：開新議題串、改標題／結案／重開／檔案／搬專案，要可以整理的參與者或負責人（原專案與目標專案都要）。
  // 只能檢視的成員（Owner #80）只能在還開著的既有議題串加自己的留言：其他欄位要跟資料庫一樣，不一樣就整筆拒絕、資料不動。
  if (!isOwnerActor(ctx)) {
    // 第二次修正：含別人訊息的議題串，換專案（含移出專案）只給公司負責人或原專案帶領人——否則先搬出／搬進自己帶的專案再刪，就繞過了刪除規則。
    if (existing && (existing.projectId ?? null) !== data.projectId && before.some((m) => m.w !== ctx.actorKey) && !(existing.projectId && (await projectAccess(ctx, existing.projectId)).lead)) {
      throw new ForbiddenChangeError("這個議題串裡有別人的訊息，只有負責人或原專案的帶領人可以換專案。")
    }
    if (!existing) {
      if (!(await canEditProject(ctx, data.projectId))) throw new ForbiddenChangeError(THREAD_VIEW_ONLY_CREATE)
    } else if (!(await canEditProject(ctx, existing.projectId)) || !(await canEditProject(ctx, data.projectId))) {
      const sameThread =
        (existing.projectId ?? null) === data.projectId &&
        existing.title === data.title &&
        existing.closed === data.closed &&
        stableJson(existing.closeNote ?? null) === stableJson(data.closeNote ?? null) &&
        stableJson(existing.files) === stableJson(data.files)
      if (!sameThread) throw new ForbiddenChangeError(THREAD_VIEW_ONLY)
      if (existing.closed && stableJson(data.messages) !== stableJson(existing.messages)) throw new ForbiddenChangeError(THREAD_CLOSED_VIEW_ONLY)
    }
  }
  await q().operatingThread.upsert({ where: { id }, create: { id, ...data, workbenchRef: change.id }, update: { ...data, workbenchRef: change.id } })
}

const REPO_LEAD_ONLY = "Evidence Repo 只有負責人或這個專案的帶領人能修改。"
const REPO_FROZEN_OWNER_ONLY = "已凍結的 Evidence Repo 只有負責人能解凍或修改。"

/**
 * Evidence Repo 的寫入權限（安全線 H1）：guardProjectMembership 只要求看得到專案（含「檢視」等級），
 * repos 另外要求是負責人或這個專案的帶領人；已凍結的版本只有負責人能解凍或改內容。
 * 送來的列跟資料庫現值一樣（畫面順手帶上的列）就當作沒動，不寫也不擋。
 */
async function guardEvidenceRepoWrite(
  projectId: string,
  existing: { frozen: boolean } | null,
  next: Record<string, unknown> | null,
  ctx: ApplyContext,
): Promise<"skip" | "write"> {
  if (isOwnerActor(ctx)) return "write"
  if (next && unchanged(existing, next)) return "skip"
  const access = await projectAccess(ctx, projectId)
  if (!access.inWorkspace || !access.lead) throw new ForbiddenChangeError(REPO_LEAD_ONLY)
  if (existing?.frozen) throw new ForbiddenChangeError(REPO_FROZEN_OWNER_ONLY)
  return "write"
}

/** repos 以 projectId 為鍵，change.id 就是工作台的專案 id。 */
async function applyEvidenceRepo(change: RowChange, ctx: ApplyContext): Promise<void> {
  const projectId = rowUuid("projects", change.id)
  const existing = await q().operatingEvidenceRepo.findUnique({
    where: { projectId },
    select: { workspaceId: true, version: true, frozen: true, readme: true, versions: true, tree: true },
  })
  if (change.op === "delete") {
    if (!existing) return
    await guardEvidenceRepoWrite(projectId, existing, null, ctx)
    await q().operatingEvidenceRepo.deleteMany({ where: { projectId } })
    return
  }
  const row = (change.after ?? {}) as Record<string, unknown>
  const data = {
    workspaceId: ctx.workspaceId,
    version: str(row.version) ?? "v0.1",
    frozen: row.frozen === true,
    readme: str(row.readme),
    versions: toJson(row.versions, []),
    tree: toJson(row.tree, []),
  }
  if ((await guardEvidenceRepoWrite(projectId, existing, data, ctx)) === "skip") return
  await q().operatingEvidenceRepo.upsert({
    where: { projectId },
    create: { projectId, ...data, workbenchRef: change.id },
    update: { ...data, workbenchRef: change.id },
  })
}

/** capacity / timesheet 以席位字串為鍵，一人一列。 */
async function applyCapacity(change: RowChange, ctx: ApplyContext): Promise<void> {
  // 週配置只有本人能調整（畫面 formAlloc 也是 who === DB.me）；伺服器要守同一條，畫面規則才繞不過。
  if (change.id !== ctx.actorKey) {
    throw new ForbiddenChangeError("週配置只能由本人調整。")
  }
  const key = { workspaceId_actorKey: { workspaceId: ctx.workspaceId, actorKey: change.id } }
  if (change.op === "delete") {
    await q().operatingCapacityPlan.deleteMany({ where: { workspaceId: ctx.workspaceId, actorKey: change.id } })
    return
  }
  const allocations = toJson(change.after, [])
  await q().operatingCapacityPlan.upsert({
    where: key,
    create: { workspaceId: ctx.workspaceId, actorKey: change.id, allocations },
    update: { allocations },
  })
}

/*
 * 出勤鎖定與更正（PLN-077 · SSOT-14，審查決定 D18）。
 *
 * 出勤是法遵文件（勞動事件法 §38 推定本人確認的紀錄為工作時間），所以伺服器保證：
 *   - 負責人發薪後鎖定月份（存在保留鍵 `__settings.locks`）。鎖定月份裡每一天的分鐘數、
 *     以及碰到鎖定月份的那一週的專案分配，都不能再改；碰到鎖定月份的週也不能刪。
 *   - 本人確認過的週，分鐘數不能直接改；要先「更正」（`amends` 多一筆、理由必填）退回填寫中。
 *   - 更正紀錄與鎖定紀錄（`__settings.lockLog`）只能新增，不能改寫或刪除；解鎖要寫原因。
 *   - 週的狀態不能被設成 locked：鎖定是負責人按月做的事，不是本人能宣告的。
 * 不需要 migration：週與設定原本就是 JSON。
 */
type TimesheetWeek = { from?: unknown; days?: unknown; st?: unknown; alloc?: unknown; amends?: unknown }
const TS_MONTH = /^\d{4}-\d{2}$/
const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {}

/** 新的清單必須以舊的清單開頭（只能往後加）。回傳新加的那幾筆，不合規則回 null。 */
function appendedOnly(before: unknown[], after: unknown[]): unknown[] | null {
  if (after.length < before.length) return null
  for (let i = 0; i < before.length; i++) if (stableJson(before[i]) !== stableJson(after[i])) return null
  return after.slice(before.length)
}

function guardTimesheetSettings(existing: unknown, next: unknown): void {
  const before = asRecord(existing)
  const beforeLog = asArray(before.lockLog)
  if (next === null) {
    if (beforeLog.length || Object.keys(asRecord(before.locks)).length) throw new ForbiddenChangeError("出勤設定有鎖定紀錄，不能刪除。")
    return
  }
  const after = asRecord(next)
  const added = appendedOnly(beforeLog, asArray(after.lockLog))
  if (!added) throw new ForbiddenChangeError("出勤的鎖定紀錄只能新增，不能修改或刪除。")
  const prevLocks = asRecord(before.locks)
  const nextLocks = asRecord(after.locks)
  for (const month of new Set([...Object.keys(prevLocks), ...Object.keys(nextLocks)])) {
    if (!TS_MONTH.test(month)) throw new ForbiddenChangeError("出勤鎖定的月份格式不正確。")
    const was = !!prevLocks[month]
    const now = !!nextLocks[month]
    if (was === now) continue
    const entry = added.map(asRecord).find((e) => e.month === month && e.action === (now ? "lock" : "unlock"))
    if (!entry) throw new ForbiddenChangeError("鎖定或解鎖出勤要留下紀錄。")
    if (!now && String(entry.why ?? "").trim().length < 2) throw new ForbiddenChangeError("解鎖出勤需要填寫原因。")
  }
}

async function lockedTimesheetMonths(ctx: ApplyContext): Promise<Set<string>> {
  const row = await q().operatingTimesheet.findUnique({
    where: { workspaceId_actorKey: { workspaceId: ctx.workspaceId, actorKey: "__settings" } },
    select: { weeks: true },
  })
  const locks = asRecord(asRecord(row?.weeks).locks)
  return new Set(Object.keys(locks).filter((month) => locks[month]))
}

/** 這一週的第 di 天落在哪個月（YYYY-MM）。週一日期不合法回 null。 */
function weekDayMonth(from: unknown, di: number): string | null {
  if (typeof from !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(from)) return null
  const date = new Date(`${from}T00:00:00Z`)
  if (Number.isNaN(date.getTime())) return null
  date.setUTCDate(date.getUTCDate() + di)
  return date.toISOString().slice(0, 7)
}

async function guardTimesheetWeeks(ctx: ApplyContext, existing: unknown, next: unknown): Promise<void> {
  const locked = await lockedTimesheetMonths(ctx)
  const touchesLock = (w: TimesheetWeek) => [0, 1, 2, 3, 4, 5, 6].some((di) => locked.has(weekDayMonth(w.from, di) ?? ""))
  const before = asArray(existing).map((w) => asRecord(w) as TimesheetWeek)
  const after = next === null ? [] : asArray(next).map((w) => asRecord(w) as TimesheetWeek)
  const afterByFrom = new Map(after.map((w) => [String(w.from), w]))
  const beforeByFrom = new Map(before.map((w) => [String(w.from), w]))

  for (const w of before) {
    if (afterByFrom.has(String(w.from))) continue
    if (w.st === "confirmed" || w.st === "locked" || touchesLock(w)) {
      throw new ForbiddenChangeError("已確認或已鎖定的出勤週不能刪除。")
    }
  }

  for (const w of after) {
    const prev = beforeByFrom.get(String(w.from))
    const days = asArray(w.days)
    const prevDays = asArray(prev?.days)
    for (let di = 0; di < 7; di++) {
      const month = weekDayMonth(w.from, di)
      if (month && locked.has(month) && (Number(prevDays[di]) || 0) !== (Number(days[di]) || 0)) {
        throw new ForbiddenChangeError(`${month} 的出勤已鎖定（發薪後），不能修改。`)
      }
    }
    if (touchesLock(w) && stableJson(asRecord(prev?.alloc)) !== stableJson(asRecord(w.alloc))) {
      throw new ForbiddenChangeError("碰到已鎖定月份的週，專案分配不能再改。")
    }
    const amended = appendedOnly(asArray(prev?.amends), asArray(w.amends))
    if (!amended) throw new ForbiddenChangeError("出勤的更正紀錄只能新增，不能修改或刪除。")
    if (amended.some((a) => String(asRecord(a).why ?? "").trim().length < 2)) {
      throw new ForbiddenChangeError("更正出勤需要填寫理由。")
    }
    if (w.st === "locked" && prev?.st !== "locked") throw new ForbiddenChangeError("出勤的鎖定由負責人按月處理。")
    // 整週都在鎖定月份：連狀態（確認、退回更正）都不能動。
    const fullyLocked = [0, 1, 2, 3, 4, 5, 6].every((di) => locked.has(weekDayMonth(w.from, di) ?? ""))
    if (fullyLocked && prev && prev.st !== w.st) throw new ForbiddenChangeError("這一週在已鎖定的月份裡，不能確認或更正；需要時請負責人先解鎖。")
    if (prev?.st === "locked" && stableJson(prev) !== stableJson(w)) throw new ForbiddenChangeError("這一週已鎖定，不能修改。")
    if (prev?.st === "confirmed") {
      const daysChanged = stableJson(prevDays) !== stableJson(days)
      const reopened = w.st !== "confirmed"
      if ((daysChanged || reopened) && !amended.length) {
        throw new ForbiddenChangeError("已確認的週要先按「更正」並填寫理由，才能修改。")
      }
    }
  }
}

async function applyTimesheet(change: RowChange, ctx: ApplyContext): Promise<void> {
  // 出勤紀錄是法遵文件：每個人只能寫自己的；`__` 開頭的保留鍵（發布開關、約定工時，RES-044 FIN-9）只有負責人能寫。
  const reserved = change.id.startsWith("__")
  if (reserved && ctx.actorKey !== OWNER_ACTOR) {
    throw new ForbiddenChangeError("出勤設定由負責人處理。")
  }
  // 出勤紀錄連負責人也不能代填（勞動事件法 §38 推定的是本人確認的紀錄）；負責人只管上面的保留鍵。
  if (!reserved && change.id !== ctx.actorKey) {
    throw new ForbiddenChangeError("出勤紀錄只能由本人填寫。")
  }
  if (change.op !== "delete") {
    const after: unknown = change.after
    const shapeOk = reserved
      ? after !== null && typeof after === "object" && !Array.isArray(after)
      : Array.isArray(after)
    if (!shapeOk) throw new ForbiddenChangeError("出勤資料格式不正確。")
  }
  const key = { workspaceId_actorKey: { workspaceId: ctx.workspaceId, actorKey: change.id } }
  const existing = await q().operatingTimesheet.findUnique({ where: key, select: { weeks: true } })
  if (reserved) guardTimesheetSettings(existing?.weeks, change.op === "delete" ? null : change.after)
  else await guardTimesheetWeeks(ctx, existing?.weeks, change.op === "delete" ? null : change.after)
  if (change.op === "delete") {
    await q().operatingTimesheet.deleteMany({ where: { workspaceId: ctx.workspaceId, actorKey: change.id } })
    return
  }
  const weeks = toJson(change.after, [])
  await q().operatingTimesheet.upsert({
    where: key,
    create: { workspaceId: ctx.workspaceId, actorKey: change.id, weeks },
    update: { weeks },
  })
}

/* ------------------------------------------------------------------ */
/* M4：帳務                                                            */
/* ------------------------------------------------------------------ */

/** 金額一律整數。四捨五入到元，避免浮點誤差累積在對帳上。 */
function toAmount(value: unknown): number {
  const n = Number(value)
  return Number.isFinite(n) ? Math.round(n) : 0
}

const CASH_OWNER_ONLY = "帳本由負責人記帳；你的單據請從收件匣或報帳送出。"

async function applyTransaction(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("txns", change.id)
  if (change.op === "delete") {
    const existing = await q().operatingTransaction.findFirst({ where: { id, workspaceId: ctx.workspaceId } })
    if (existing && !isOwnerActor(ctx)) throw new ForbiddenChangeError(CASH_OWNER_ONLY)
    const locked = await lockedMonth(ctx, existing?.onDate)
    if (locked) throw new PeriodClosedError(locked)
    // CASH-04：已勾稽的交易不能直接刪——刪掉再用同一個代號重建，就繞過了金額鎖。要先解除勾稽。
    // 同一筆命令裡先解除再刪（復原「月結助理勾稽並建立」那類）可以：銀行明細先套用（APPLY_PRIORITY）。
    if (existing && (await q().operatingBankEntry.findFirst({ where: { workspaceId: ctx.workspaceId, matchedRef: change.id }, select: { id: true } }))) {
      throw new ForbiddenChangeError("已和銀行勾稽的交易不能刪除；要先解除勾稽。")
    }
    await q().operatingTransaction.deleteMany({ where: { id, workspaceId: ctx.workspaceId } })
    return
  }
  const row = (change.after ?? {}) as Record<string, unknown>
  const onDate = toDateOnly(row.d)
  if (!onDate) throw new Error(`transaction ${change.id} has no usable date`)

  const data = {
    workspaceId: ctx.workspaceId,
    onDate,
    title: str(row.t) ?? "（未命名交易）",
    projectRef: str(row.p),
    category: str(row.cat),
    amount: toAmount(row.amt),
    formula: str(row.formula),
    passThrough: row.pass === true,
    vouchers: Array.isArray(row.v) ? row.v.filter((x): x is string => typeof x === "string") : [],
    attachments: toAttachments(row.files),
    note: str(row.note),
    // RES-044 FIN-2：沒帶 tax 的舊客戶端不動這一欄，免得一次編輯就把稅額清掉。
    ...("tax" in row ? { taxAmount: row.tax == null || row.tax === "" ? null : Math.abs(toAmount(row.tax)) } : {}),
  }

  // 已結帳月份：只允許加註與補憑證。比對的是資料庫裡的現值，不是客戶端說的「之前」。
  const existing = await q().operatingTransaction.findFirst({ where: { id, workspaceId: ctx.workspaceId } })
  // 新版 F-10：加註串（只新增、留時間與作者）。沒帶 notes 的舊客戶端不動這一欄。
  const notes = "notes" in row ? toTxnNotes(row.notes) : undefined
  // 帳本只有負責人寫（RES-032：成員的單據走收件匣與報帳，由負責人歸帳）。
  if (!isOwnerActor(ctx)) {
    // 26h B1 同型：成員只看得到「看得到金額的專案」的交易（store 的 financeProjectIds；公司層級的不給）。
    // 看不到的交易（含不存在的代號）一律拒，不做「一樣就放行」的比對——否則猜對金額放行、猜錯被拒。
    const ref = existing?.projectRef ?? data.projectRef
    const visible = !!existing && !!ref && (await projectAccess(ctx, rowUuid("projects", ref))).participant
    if (visible && unchanged(existing, data) && (notes === undefined || stableJson(existing?.notes ?? null) === stableJson(notes))) return
    throw new ForbiddenChangeError(CASH_OWNER_ONLY)
  }
  // CASH-12：類別只能是固定清單內的（伺服器與工作台同一份清單）。舊資料沒改類別的照舊可以存（例如只加註）。
  if ((!existing || (existing.category ?? null) !== data.category) && !isLedgerCategory(data.category)) {
    throw new ForbiddenChangeError(`帳本類別只能是：${LEDGER_CATEGORIES.join("、")}（收到「${String(data.category ?? "").slice(0, 20)}」）。`)
  }
  const locked = await lockedMonth(ctx, existing?.onDate, onDate)
  if (notes !== undefined) assertNotesAppendOnly(existing?.notes, notes, ctx.actorKey, !!locked)
  // CASH-04：已和銀行勾稽的交易，金額鎖定；要改先解除勾稽（解除只有負責人、已結帳月份不能動，見 applyBankEntry）。
  if (existing && existing.amount !== data.amount) {
    const matched = await q().operatingBankEntry.findFirst({ where: { workspaceId: ctx.workspaceId, matchedRef: change.id }, select: { id: true } })
    if (matched) throw new ForbiddenChangeError("已和銀行勾稽，金額鎖定；要改先解除勾稽。")
  }
  if (locked) {
    const frozenChanged =
      !existing ||
      existing.onDate.getTime() !== onDate.getTime() ||
      existing.amount !== data.amount ||
      (existing.projectRef ?? null) !== data.projectRef ||
      (existing.category ?? null) !== data.category ||
      existing.passThrough !== data.passThrough ||
      existing.title !== data.title
    if (frozenChanged) throw new PeriodClosedError(locked)
  }

  const notesData = notes === undefined ? {} : { notes: notes && notes.length ? (notes as unknown as Prisma.InputJsonValue) : Prisma.DbNull }
  await q().operatingTransaction.upsert({ where: { id }, create: { id, ...data, ...notesData, workbenchRef: change.id }, update: { ...data, ...notesData, workbenchRef: change.id } })
}

type TxnNote = { at: string; by: string; text: string }
const TXN_NOTE_MAX = 200
/** 加註串：每則 { at, by, text }；格式不對的丟掉，最多 200 則。 */
function toTxnNotes(value: unknown): TxnNote[] | null {
  if (!Array.isArray(value)) return null
  const out: TxnNote[] = []
  for (const n of value) {
    if (!n || typeof n !== "object") continue
    const r = n as Record<string, unknown>
    const text = typeof r.text === "string" ? r.text.trim().slice(0, 2000) : ""
    const by = typeof r.by === "string" ? r.by.slice(0, 40) : ""
    const at = typeof r.at === "string" ? r.at.slice(0, 40) : ""
    if (text && by && at) out.push({ at, by, text })
  }
  if (out.length > TXN_NOTE_MAX) throw new ForbiddenChangeError(`一筆交易最多 ${TXN_NOTE_MAX} 則加註。`)
  return out
}
/**
 * 只新增：別人寫的不能改或刪；新的一則只能用自己的名義。
 * 自己寫的那一則可以收回（復原），但已結帳月份連自己的也不能拿掉——那是記帳士問過、留下的紀錄。
 */
function assertNotesAppendOnly(prev: unknown, next: TxnNote[] | null, actorKey: string, locked: boolean): void {
  const before = toTxnNotes(prev) ?? []
  const after = next ?? []
  const key = (n: TxnNote) => `${n.at}\u0000${n.by}\u0000${n.text}`
  const afterKeys = new Set(after.map(key))
  const beforeKeys = new Set(before.map(key))
  for (const n of before) {
    if (afterKeys.has(key(n))) continue
    if (n.by !== actorKey) throw new ForbiddenChangeError("加註只能新增：別人的加註不能改或刪。")
    if (locked) throw new ForbiddenChangeError("已結帳月份的加註只能新增，不能收回。")
  }
  for (const n of after) {
    if (!beforeKeys.has(key(n)) && n.by !== actorKey) throw new ForbiddenChangeError("加註只能用自己的名義新增。")
  }
}

async function applyReimbursement(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("reimb", change.id)
  const existing = await q().operatingReimbursement.findFirst({ where: { id, workspaceId: ctx.workspaceId } })
  const settled = (status: string | null | undefined) => status === "已核" || status === "已付"
  if (change.op === "delete") {
    if (existing && !isOwnerActor(ctx)) {
      if (existing.actorKey !== ctx.actorKey) throw new ForbiddenChangeError("只能撤回自己送出的報帳。")
      if (settled(existing.status)) throw new ForbiddenChangeError("報帳核准後不能撤回；需要更正請找負責人。")
    }
    await q().operatingReimbursement.deleteMany({ where: { id, workspaceId: ctx.workspaceId } })
    return
  }
  const row = (change.after ?? {}) as Record<string, unknown>
  // 核准與付款是負責人的動作（RES-032 §5.7）；成員只能送出自己的報帳。
  const status = str(row.st) ?? "待送"
  const data = {
    workspaceId: ctx.workspaceId,
    actorKey: str(row.who),
    title: str(row.t) ?? "（未命名報帳）",
    amount: toAmount(row.amt),
    status,
    onDate: toDateOnly(row.d),
  }
  // 新版 F-07：每一步誰、何時（送出／核准／付款／退回補件與原因）。沒帶 steps 的舊客戶端不動這一欄。
  const steps = "steps" in row ? toReimbSteps(row.steps) : undefined
  // 報帳歷程（steps.log）只追加：每次送出、退回補件、重送、核准、付款各一筆（動作、金額、誰、何時、原因）。
  // 既有的每一筆不能改、不能刪；新的一筆只能用自己的名義。可以無限次「退回 → 重送」，每輪金額都留著。
  const prevSteps = toReimbSteps(existing?.steps)
  if (steps !== undefined) {
    const before = prevSteps?.log ?? []
    const after = steps?.log ?? []
    if (after.length < before.length || before.some((e, i) => stableJson(e) !== stableJson(after[i]))) {
      throw new ForbiddenChangeError("報帳歷程只能追加：既有的紀錄不能改或刪。")
    }
    const added = after.slice(before.length)
    for (const e of added) {
      if (e.by !== ctx.actorKey) throw new ForbiddenChangeError("報帳歷程只能用自己的名義追加。")
      if (!isOwnerActor(ctx) && e.act !== "sent") throw new ForbiddenChangeError("核准、付款與退回補件由負責人記錄。")
    }
    if (existing) {
      const last = added[added.length - 1]
      // 退回補件：要記下退回當時的金額與原因
      if (existing.status === "已送" && data.status === "待送" && isOwnerActor(ctx)) {
        if (!last || last.act !== "returned" || last.amt !== existing.amount || !last.why) throw new ForbiddenChangeError("退回補件要在歷程記下當時金額與原因。")
      }
      // 退回後重送：要記下這次送出的金額
      if (existing.status === "待送" && data.status !== "待送" && before.some((e) => e.act === "returned")) {
        if (!added.some((e) => e.act === "sent" && e.amt === data.amount)) throw new ForbiddenChangeError("重送要在歷程記下這次送出的金額。")
      }
    }
  }
  if (existing && existing.amount !== data.amount) {
    const amts = [...(prevSteps?.log ?? []), ...((steps?.log ?? []).slice((prevSteps?.log ?? []).length))].filter((e) => e.act === "sent" && typeof e.amt === "number").map((e) => e.amt)
    ctx.auditNotes?.push(`報帳金額 ${existing.amount} → ${data.amount}${amts.length > 1 ? `（歷程 ${amts.join(" → ")}）` : ""}`)
  }
  if (!isOwnerActor(ctx) && steps !== undefined) {
    const prev = (prevSteps ?? {}) as Record<string, unknown>
    const next = (steps ?? {}) as Record<string, unknown>
    for (const k of ["approved", "paid", "returned"]) {
      if (stableJson(prev[k] ?? null) !== stableJson(next[k] ?? null)) throw new ForbiddenChangeError("核准、付款與退回補件由負責人記錄。")
    }
  }
  if (!isOwnerActor(ctx)) {
    if (existing && existing.actorKey !== ctx.actorKey) {
      if (unchanged(existing, data) && (steps === undefined || stableJson(toReimbSteps(existing.steps)) === stableJson(steps))) return
      throw new ForbiddenChangeError("只能修改自己送出的報帳。")
    }
    if (data.actorKey !== ctx.actorKey) throw new ForbiddenChangeError("報帳只能用自己的名義送出。")
    if (settled(status) && existing?.status !== status) {
      throw new ForbiddenChangeError("報帳核准與付款由負責人處理。")
    }
    if (existing && settled(existing.status) && !unchanged(existing, data)) {
      throw new ForbiddenChangeError("報帳核准後內容與金額不能修改；需要更正請找負責人。")
    }
  }
  const stepsData = steps === undefined ? {} : { steps: steps ? (steps as unknown as Prisma.InputJsonValue) : Prisma.DbNull }
  await q().operatingReimbursement.upsert({ where: { id }, create: { id, ...data, ...stepsData, workbenchRef: change.id }, update: { ...data, ...stepsData, workbenchRef: change.id } })
}

type ReimbStep = { at: string; by: string; why?: string; amt?: number }
type ReimbLogEntry = { act: "sent" | "returned" | "approved" | "paid"; at: string; by: string; amt?: number; why?: string }
type ReimbSteps = Partial<Record<(typeof REIMB_STEP_KEYS)[number], ReimbStep>> & { log?: ReimbLogEntry[] }
const REIMB_STEP_KEYS = ["sent", "approved", "paid", "returned"] as const
const REIMB_LOG_ACTS = new Set(["sent", "returned", "approved", "paid"])
const REIMB_LOG_MAX = 200
const toStepAmt = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : undefined)
/**
 * 報帳狀態軸：{ sent, approved, paid, returned } 是每一步最近一次（畫面的狀態軸用）；
 * log 是只追加的歷程，每一筆 { act, at, by, amt?, why? }。
 */
function toReimbSteps(value: unknown): ReimbSteps | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const r = value as Record<string, unknown>
  const out: ReimbSteps = {}
  for (const k of REIMB_STEP_KEYS) {
    const v = r[k]
    if (!v || typeof v !== "object") continue
    const x = v as Record<string, unknown>
    const at = typeof x.at === "string" ? x.at.slice(0, 40) : ""
    const by = typeof x.by === "string" ? x.by.slice(0, 40) : ""
    if (!at || !by) continue
    const amt = toStepAmt(x.amt)
    out[k] = { at, by, ...(k === "returned" && typeof x.why === "string" ? { why: x.why.trim().slice(0, 200) } : {}), ...(amt === undefined ? {} : { amt }) }
  }
  if (Array.isArray(r.log)) {
    const log: ReimbLogEntry[] = []
    for (const e of r.log) {
      if (!e || typeof e !== "object") continue
      const x = e as Record<string, unknown>
      const act = typeof x.act === "string" && REIMB_LOG_ACTS.has(x.act) ? (x.act as ReimbLogEntry["act"]) : null
      const at = typeof x.at === "string" ? x.at.slice(0, 40) : ""
      const by = typeof x.by === "string" ? x.by.slice(0, 40) : ""
      if (!act || !at || !by) continue
      const amt = toStepAmt(x.amt)
      log.push({ act, at, by, ...(amt === undefined ? {} : { amt }), ...(typeof x.why === "string" && x.why.trim() ? { why: x.why.trim().slice(0, 200) } : {}) })
    }
    if (log.length > REIMB_LOG_MAX) throw new ForbiddenChangeError(`一筆報帳的歷程最多 ${REIMB_LOG_MAX} 筆。`)
    if (log.length) out.log = log
  }
  return Object.keys(out).length ? out : null
}

async function applyBankEntry(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("bank", change.id)
  const existing = await q().operatingBankEntry.findFirst({ where: { id, workspaceId: ctx.workspaceId } })
  if (change.op === "delete") {
    if (existing && !isOwnerActor(ctx)) throw new ForbiddenChangeError("銀行明細只有負責人可以匯入與對帳。")
    const locked = await lockedMonth(ctx, existing?.onDate)
    if (locked) throw new PeriodClosedError(locked)
    await q().operatingBankEntry.deleteMany({ where: { id, workspaceId: ctx.workspaceId } })
    return
  }
  const row = (change.after ?? {}) as Record<string, unknown>
  const onDate = toDateOnly(row.d)
  if (!onDate) throw new Error(`bank entry ${change.id} has no usable date`)
  // 已結帳月份的銀行明細連勾稽都不動：勾稽狀態是月結檢查的一部分。
  const locked = await lockedMonth(ctx, existing?.onDate, onDate)
  if (locked) throw new PeriodClosedError(locked)

  const data = {
    workspaceId: ctx.workspaceId,
    onDate,
    title: str(row.t) ?? "（未命名明細）",
    amount: toAmount(row.amt),
    matchedRef: str(row.m),
    // F-14：對帳單的餘額（可空）。沒帶就沿用原值，舊版工作台送來的列不會把餘額清掉。
    balance: row.bal === undefined ? existing?.balance ?? null : Number.isFinite(Number(row.bal)) && row.bal !== null && row.bal !== "" ? Math.round(Number(row.bal)) : null,
  }
  // 26h B1 同型：成員的 store 沒有任何銀行明細，不會有「順手帶上」的列；一律拒，不比對金額（避免猜數字）
  if (!isOwnerActor(ctx)) throw new ForbiddenChangeError("銀行明細只有負責人可以匯入與對帳。")
  await q().operatingBankEntry.upsert({ where: { id }, create: { id, ...data, workbenchRef: change.id }, update: { ...data, workbenchRef: change.id } })
}

/** RES-044 FIN-2：發票。來源是記帳士的匯出檔，只有負責人能匯入、勾稽與填用途。 */
async function applyInvoice(change: RowChange, ctx: ApplyContext): Promise<void> {
  if (ctx.actorKey !== OWNER_ACTOR) throw new ForbiddenChangeError("發票由負責人匯入與勾稽。")
  const id = rowUuid("invoices", change.id)
  // 已結帳月份的發票不動（勾稽與用途是月結檢查的一部分）：要改先到月結解鎖並寫原因。
  const existing = await q().operatingInvoice.findFirst({ where: { id, workspaceId: ctx.workspaceId }, select: { issuedOn: true } })
  if (change.op === "delete") {
    const lockedDel = await lockedMonth(ctx, existing?.issuedOn)
    if (lockedDel) throw new PeriodClosedError(lockedDel)
    await q().operatingInvoice.deleteMany({ where: { id, workspaceId: ctx.workspaceId } })
    return
  }
  const row = (change.after ?? {}) as Record<string, unknown>
  const issuedOn = toDateOnly(row.d)
  const invoiceNo = str(row.no)
  const direction = row.dir === "sales" ? "sales" : row.dir === "purchase" ? "purchase" : null
  if (!issuedOn || !invoiceNo || !direction) throw new Error(`invoice ${change.id} is missing date, number or direction`)
  const locked = await lockedMonth(ctx, existing?.issuedOn, issuedOn)
  if (locked) throw new PeriodClosedError(locked)
  const status = row.st === "void" || row.st === "allowance" ? row.st : "valid"
  const data = {
    workspaceId: ctx.workspaceId,
    direction,
    invoiceNo,
    issuedOn,
    counterpartyTaxId: str(row.taxId),
    counterpartyName: str(row.party),
    detail: str(row.detail),
    netAmount: toAmount(row.net),
    taxAmount: toAmount(row.tax),
    totalAmount: toAmount(row.total),
    taxType: str(row.taxType),
    status,
    usage: str(row.usage),
    matchedRef: str(row.m),
  }
  await q().operatingInvoice.upsert({
    where: { id },
    create: { id, ...data, workbenchRef: change.id },
    update: { ...data, workbenchRef: change.id },
  })
}

async function applyPayrollDraft(change: RowChange, ctx: ApplyContext): Promise<void> {
  const key = { workspaceId_actorKey: { workspaceId: ctx.workspaceId, actorKey: change.id } }
  const existing = await q().operatingPayrollDraft.findUnique({ where: key })
  const PAYROLL_OWNER_ONLY = "薪資試算只有負責人可以調整。"
  if (change.op === "delete") {
    if (existing && !isOwnerActor(ctx)) throw new ForbiddenChangeError(PAYROLL_OWNER_ONLY)
    await q().operatingPayrollDraft.deleteMany({ where: { workspaceId: ctx.workspaceId, actorKey: change.id } })
    return
  }
  const row = (change.after ?? {}) as Record<string, unknown>
  const data = {
    baseAmount: toAmount(row.base),
    overtime: toAmount(row.overtime),
    milestone: toAmount(row.milestone),
    separate: row.separate === true,
  }
  if (!isOwnerActor(ctx)) {
    // 26h B1 同型：成員只看得到自己那一列薪資試算；別人的（含負責人的）一律拒，不比對金額（避免猜數字）
    if (change.id === ctx.actorKey && unchanged(existing, data)) return
    throw new ForbiddenChangeError(PAYROLL_OWNER_ONLY)
  }
  await q().operatingPayrollDraft.upsert({
    where: key,
    create: { workspaceId: ctx.workspaceId, actorKey: change.id, ...data },
    update: data,
  })
}


/* ------------------------------------------------------------------ */
/* M5：留言與請求                                                       */
/* ------------------------------------------------------------------ */

const COMMENT_TARGET_TYPE: Record<string, string> = {
  lineComments: "line",
  journalComments: "journal",
  objectComments: "object",
}

/**
 * 三種留言共用一張表。作者同時記 Profile uuid 與席位字串：
 * uuid 用來做權限，席位字串是工作台顯示的那個名字，對不到人時它仍然在。
 */
/**
 * 留言裡引用的物件（截圖、檔案、議題…）。只收 {ty, rid} 兩個短字串、最多 20 筆 ——
 * 名稱不存：引用的是物件本身，改名後由讀取端即時查回。
 */
const COMMENT_REF_TYPES = new Set(["doc_object", "asset", "link", "issue", "project", "txn", "decision", "event"])
function commentRefs(value: unknown): { ty: string; rid: string }[] {
  if (!Array.isArray(value)) return []
  const out: { ty: string; rid: string }[] = []
  for (const item of value) {
    const ref = item as Record<string, unknown> | null
    const ty = typeof ref?.ty === "string" ? ref.ty : ""
    const rid = typeof ref?.rid === "string" ? ref.rid.slice(0, 120) : ""
    if (COMMENT_REF_TYPES.has(ty) && rid) out.push({ ty, rid })
    if (out.length >= 20) break
  }
  return out
}

/**
 * 備註串（PLN-077 · docx 第 7 章 · 新版介面第 1 輪）：AI 備註與人的備註共用留言表，不另開表。
 * meta.source 指回 AI 讀到的那一段（日誌哪天哪一行／訪談／任務），人的備註也可以帶。
 * 只收已知的 kind 與短字串，其他一律丟掉。
 */
const COMMENT_SOURCE_KINDS = new Set(["journal", "interview", "task"])
function commentSource(value: unknown): { kind: string; ref: string; day: string; line: number | null } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const src = value as Record<string, unknown>
  const kind = typeof src.kind === "string" ? src.kind : ""
  if (!COMMENT_SOURCE_KINDS.has(kind)) return null
  const ref = typeof src.ref === "string" ? src.ref.slice(0, 120) : ""
  const day = typeof src.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(src.day) ? src.day : ""
  const lineNo = Number(src.line)
  const line = Number.isInteger(lineNo) && lineNo >= 0 && lineNo <= 100000 ? lineNo : null
  if (!ref && !day) return null
  return { kind, ref, day, line }
}
/** 人對一則 AI 備註的回應（套用／不要）：寫成自己的一則備註，指回那則 AI 備註，AI 備註本身不動。 */
const COMMENT_VERDICTS = new Set(["applied", "dismissed"])
/**
 * LINE 判讀「建成任務／併入既有任務」掛上的留言（Owner #4）：留言本文只寫摘要，原話放在 meta.lineOrigin。
 * 只在建立時收一次、之後不能改；讀回時只給當事人（寫的人、說話的成員）與負責人（redactCommentLineOrigins）。
 */
function commentLineOrigin(value: unknown): Record<string, string> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const o = value as Record<string, unknown>
  const s = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "")
  const quote = s(o.quote, 2000)
  if (!quote) return null
  return { group: s(o.group, 120), speaker: s(o.speaker, 80), speakerKey: s(o.speakerKey, 40), quote, at: s(o.at, 40) }
}

async function applyComment(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid(change.collection, change.id)
  const targetType = COMMENT_TARGET_TYPE[change.collection] ?? "object"

  // JRN-12（Owner 2026-12-06 核准，比照 D19）：留言只能用自己的名義寫，只有留言的人能改或刪。
  const existingComment = await q().operatingComment.findFirst({ where: { id, workspaceId: ctx.workspaceId }, select: { authorKey: true, body: true, targetRef: true, deletedAt: true, meta: true } })
  const commentMine = !existingComment || existingComment.authorKey === ctx.actorKey
  // AI 備註只能由伺服器端的 AI 流程直接寫入（不經這條命令管線）；工作台送來的一律是人。
  // AI 流程寫入時 id 要用 resolveWorkbenchRowId("objectComments", "<parent>|ai|<ts>")，這裡才查得到它。
  const existingIsAi = ((existingComment?.meta ?? {}) as Record<string, unknown>).aiNote === true

  if (change.op === "delete") {
    if (existingIsAi) throw new ForbiddenChangeError("AI 備註不能刪除，只能標「不要」（留下紀錄）。")
    if (!commentMine) throw new ForbiddenChangeError("只能刪除自己的留言。")
    // 留言可能已被引用，引用的那一頭不該指向空白 —— 所以是軟刪除。
    await q().operatingComment.updateMany({
      where: { id, workspaceId: ctx.workspaceId },
      data: { deletedAt: new Date() },
    })
    return
  }

  const row = (change.after ?? {}) as Record<string, unknown>
  const authorKey = str(row.w) ?? str(row.author)
  const unchanged =
    !!existingComment &&
    existingComment.body === (str(row.x) ?? "") &&
    (existingComment.targetRef ?? "") === (str(row.parent) ?? str(row.blockId) ?? "") &&
    !existingComment.deletedAt
  if (existingIsAi || row.aiNote === true || row.aiNote === "true") {
    // 讀回來的 AI 備註跟著整批送回來、內容沒變：略過，不擋這次命令。
    if (existingIsAi && unchanged) return
    throw new ForbiddenChangeError(existingIsAi ? "AI 備註不能修改。" : "AI 備註只能由系統的 AI 流程寫入。")
  }
  if (!existingComment && authorKey !== ctx.actorKey) throw new ForbiddenChangeError("留言只能用自己的名義送出。")
  // 第 22 輪（O-13）：配置的備註串（parent＝cap:<席位>）只有那個人自己與負責人能寫（讀取端 viewer-gate 同一條）
  const capParent = /^cap:([A-Za-z0-9_-]{1,40})$/.exec(str(row.parent) ?? "")
  if (capParent && capParent[1] !== ctx.actorKey && !isOwnerActor(ctx)) throw new ForbiddenChangeError("配置的備註只有本人與負責人能寫。")
  // 專案備註串（P-18，沿用留言結構）：備註掛在專案上時，只有看得到這個專案的人能寫
  // （負責人、帶領人、參與者，含負責人設成「檢視」的人）；讀取端同一條（operating-store-scope.ts）。
  if (targetType === "object" && (!existingComment || existingComment.targetRef !== (str(row.parent) ?? ""))) {
    const noteProject = await savedProjectIdOrNull(str(row.parent))
    if (noteProject) {
      const access = await projectAccess(ctx, noteProject)
      if (!access.inWorkspace || !access.viewer) throw new ForbiddenChangeError("只有參與這個專案的人可以寫專案備註。")
    }
  }
  if (existingComment && !commentMine) {
    // 別人的留言跟著整批送回來、內容沒變：略過，不擋這次命令。
    if (unchanged) return
    throw new ForbiddenChangeError("只能修改自己的留言。")
  }
  // 第 26l 輪：既有留言的作者沿用資料庫值（本人改內容時也不能把作者換成別人）
  const keptAuthor = existingComment ? existingComment.authorKey : authorKey
  const data = {
    workspaceId: ctx.workspaceId,
    authorId: (keptAuthor ? ctx.actors.get(keptAuthor) : undefined) ?? null,
    authorKey: keptAuthor,
    workbenchRef: change.id,
    targetType,
    targetRef: str(row.parent) ?? str(row.blockId) ?? "",
    body: str(row.x) ?? "",
    // 行內留言的 author 是「那一行屬於誰的日誌」，不是留言的人（那是 w）。
    // 少存它，讀回來只剩 authorKey 可用，別人日誌上的留言就對不回那一行，重整即消失。
    meta: toJson(
      {
        ts: row.ts ?? null,
        day: row.day ?? null,
        blockId: row.blockId ?? null,
        lineAuthor: str(row.author) ?? null,
        ...(commentRefs(row.refs).length ? { refs: commentRefs(row.refs) } : {}),
        ...(commentSource(row.source) ? { source: commentSource(row.source) } : {}),
        // LINE 原話：建立時才收；之後沿用資料庫裡那一份（讀回來的副本可能是遮蔽過的）。
        ...(() => {
          const kept = ((existingComment?.meta ?? {}) as Record<string, unknown>).lineOrigin
          const lineOrigin = existingComment ? commentLineOrigin(kept) : commentLineOrigin(row.lineOrigin)
          return lineOrigin ? { lineOrigin } : {}
        })(),
        // 變更紀錄（O-02）：備註串裡顯示成一行灰字、不算最新備註。
        ...(row.kind === "change" ? { kind: "change" } : {}),
        // 專案備註（P-18）：釘選。只有寫的人能改這一則，所以也只有他能釘或取消。
        ...(row.pin === true ? { pin: true } : {}),
        ...(typeof row.aiRef === "string" && row.aiRef && COMMENT_VERDICTS.has(String(row.verdict))
          ? { aiRef: row.aiRef.slice(0, 200), verdict: String(row.verdict) }
          : {}),
      },
      {},
    ),
    deletedAt: null,
  }
  await guardRevive("OperatingComment", existingComment, id, ctx)

  await q().operatingComment.upsert({ where: { id }, create: { id, ...data }, update: data })
}

async function applyRequest(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("requests", change.id)

  // JRN-12：請求只能用自己的名義送；雙方都能更新（回覆、已讀、延後走 payload 合併），
  // 但問題本身（文字、種類、誰問誰）只有發問的人能改；只有發問的人能刪。
  const existingReq = await q().operatingRequest.findFirst({ where: { id, workspaceId: ctx.workspaceId }, select: { fromKey: true, toKey: true, text: true, kind: true } })
  if (change.op === "delete") {
    if (existingReq && existingReq.fromKey !== ctx.actorKey) throw new ForbiddenChangeError("只有發問的人可以刪除這個請求。")
    await q().operatingRequest.deleteMany({ where: { id, workspaceId: ctx.workspaceId } })
    return
  }

  const row = (change.after ?? {}) as Record<string, unknown>
  const sentAt = Number(row.sentAt)
  const fromKey = str(row.from)
  const toKey = str(row.to)
  if (!existingReq && fromKey !== ctx.actorKey) throw new ForbiddenChangeError("請求只能用自己的名義送出。")
  if (existingReq) {
    // 向公司（to === '*'）的提問：工作區裡每個席位都是被問的人（詢問與回覆 S-01）。
    const party = existingReq.fromKey === ctx.actorKey || existingReq.toKey === ctx.actorKey || existingReq.toKey === "*"
    const questionChanged = existingReq.fromKey !== fromKey || existingReq.toKey !== toKey || existingReq.text !== (str(row.text) ?? "") || existingReq.kind !== (str(row.kind) ?? "ask")
    if (!party) {
      if (!questionChanged) return // 跟著送回來、自己不是當事人：略過
      throw new ForbiddenChangeError("只有發問的人與被問的人可以更新這個請求。")
    }
    if (questionChanged && existingReq.fromKey !== ctx.actorKey) throw new ForbiddenChangeError("問題本身只有發問的人能改。")
    // 第 26l 輪：發問的人是誰不能改（發問的人自己也不能把問題轉成別人的名義）
    if (existingReq.fromKey !== fromKey) throw new ForbiddenChangeError("發問的人不能更改。")
  }

  // 合併而不是覆蓋（規則見 operating-request-merge.ts）。這一列雙方都會整列寫回來，
  // 拿著舊副本的那一頁一寫，對方已經存進來的回覆就不見，隔天又變成逾期 —— 2026-10-21 回報。
  // options／replies／nudges 形狀仍在演進，整包放 payload 比拆表安全；
  // seenAt／firstReplyAt／resolvedAt 一起存：少了它們，重新整理之後每一筆請求都會
  // 看起來像沒人讀過、沒人回過；kind:'notice' 的通知匣未讀數也是靠 seenAt 算的。
  const existing = await q().operatingRequest.findFirst({
    where: { id, workspaceId: ctx.workspaceId },
    select: { payload: true, fromKey: true, toKey: true, kind: true },
  })
  const prevPayload = (existing?.payload ?? {}) as Record<string, unknown>
  // 持續討論（Owner #2）：只有發起人能確認結論並結案；AI 摘要只是草稿，不會走到這裡。
  const discussion = (existing?.kind ?? str(row.kind)) === "discuss"
  const owner = existing?.fromKey ?? fromKey
  if (discussion && owner !== ctx.actorKey) {
    const closing = !prevPayload.resolvedAt && Number(row.resolvedAt) > 0
    const concluding = !prevPayload.conclusion && !!row.conclusion && typeof row.conclusion === "object"
    if (closing || concluding) throw new ForbiddenChangeError("持續討論只有發起人能確認結論並結案。")
  }
  const payload = mergeRequestPayload(
    existing?.payload as Record<string, unknown> | null | undefined,
    {
      options: row.options,
      replies: row.replies,
      nudges: row.nudges,
      pinged: row.pinged,
      via: row.via,
      seenAt: row.seenAt,
      firstReplyAt: row.firstReplyAt,
      resolvedAt: row.resolvedAt,
      choice: row.choice,
      deferReason: row.deferReason,
      deferredAt: row.deferredAt,
      withdrawn: row.withdrawn,
      // LINE 原話只在建立時收：之後送來的（包括遮蔽過的副本）一律不看，合併會留著第一次的。
      origin: existingReq ? undefined : row.origin,
      conclusion: row.conclusion,
      due: row.due,
      projectId: row.projectId,
    },
    { from: existing?.fromKey ?? fromKey, to: existing?.toKey ?? toKey },
  )
  // 有人回覆之後，「向誰」就定了（第 4 輪驗證）：私人往來的回覆一旦被改成向公司（to='*'），
  // 整串回覆會出現在每個席位的畫面上。發問的人也不能改；要換對象就另開一筆。
  if (existingReq && existingReq.toKey !== toKey) {
    const replied = Array.isArray(payload.replies) && payload.replies.length > 0
    if (replied || prevPayload.firstReplyAt) throw new ForbiddenChangeError("已經有人回覆，不能再改向誰；要問別人請另開一筆。")
  }

  const data = {
    workspaceId: ctx.workspaceId,
    workbenchRef: change.id,
    fromKey,
    toKey,
    onDate: toDateOnly(row.day),
    blockId: str(row.blockId),
    text: str(row.text) ?? "",
    kind: str(row.kind) ?? "ask",
    sentAt: Number.isFinite(sentAt) && sentAt > 0 ? new Date(sentAt) : null,
    payload: toJson(payload, {}),
  }

  await q().operatingRequest.upsert({ where: { id }, create: { id, ...data }, update: data })
}


/* ------------------------------------------------------------------ */
/* M6：文件庫與文件物件                                                 */
/* ------------------------------------------------------------------ */

/**
 * 版本陣列裡不該出現 bytes。
 *
 * 上傳器在 database 模式已經把二進位送去 R2、只留 objectKey，但這是伺服器這一側的
 * 第二道：舊資料、其他客戶端或未來的改動都可能把 data URL 帶回來，
 * 存進去就等於把 base64 永久寫進資料庫。
 */
function stripFileBytes(versions: unknown): Prisma.InputJsonValue {
  if (!Array.isArray(versions)) return []
  return versions.map((version) => {
    if (!version || typeof version !== "object") return version
    const { data: _data, ...rest } = version as Record<string, unknown>
    return rest
  }) as Prisma.InputJsonValue
}

const LIBRARY_FILE_AUTHOR_ONLY = "文件庫的檔案只有上傳的人或負責人可以修改或刪除。"

/**
 * 工作區文件庫（不掛專案）的寫入權限（安全線 H2）。畫面上只有上傳的人能改標籤、分類、傳新版本，沒有刪除入口；
 * 伺服器：公司文件庫的檔案＝上傳的人或負責人；私人文件＝只有上傳的人（負責人也不行，與讀取端「私人只本人」一致）。
 * 不能用別人的名義上傳，也不能把上傳者改成別人（改了再刪就繞過這一條）。
 */
function mayWriteLibraryFile(ctx: ApplyContext, existing: { authorKey: string | null; authorProfileId: string | null; space: string }): boolean {
  // 第 26j 輪（Owner #85）：上傳的人以 Profile 為準（舊列退回席位）
  if (existing.authorKey && isOwnAuthor(existing, { profileId: ctx.profileId, seatKeys: [ctx.actorKey] })) return true
  return isOwnerActor(ctx) && existing.space === "team"
}

async function applyLibraryFile(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("files", change.id)
  const existing = await q().operatingLibraryFile.findFirst({ where: { id, workspaceId: ctx.workspaceId } })
  if (change.op === "delete") {
    if (existing && !mayWriteLibraryFile(ctx, existing)) throw new ForbiddenChangeError(LIBRARY_FILE_AUTHOR_ONLY)
    await q().operatingLibraryFile.deleteMany({ where: { id, workspaceId: ctx.workspaceId } })
    return
  }

  const row = (change.after ?? {}) as Record<string, unknown>
  if (existing) {
    if (!mayWriteLibraryFile(ctx, existing)) {
      const sent = { name: str(row.name) ?? "（未命名檔案）", category: str(row.category) ?? "material", tags: str(row.tags) ?? "", space: str(row.space) ?? "team", authorKey: str(row.author), versions: stripFileBytes(row.versions) }
      if (unchanged(existing, sent)) return
      throw new ForbiddenChangeError(LIBRARY_FILE_AUTHOR_ONLY)
    }
    if ((str(row.author) ?? null) !== (existing.authorKey ?? null)) throw new ForbiddenChangeError("不能更改檔案的上傳者。")
  } else if (str(row.author) !== ctx.actorKey && !isOwnerActor(ctx)) {
    throw new ForbiddenChangeError("檔案只能用自己的名義上傳。")
  }
  const data = {
    workspaceId: ctx.workspaceId,
    workbenchRef: change.id,
    name: str(row.name) ?? "（未命名檔案）",
    category: str(row.category) ?? "material",
    tags: str(row.tags) ?? "",
    space: str(row.space) ?? "team",
    authorKey: str(row.author),
    // 上傳的人本人（第 26j 輪）：建立時寫一次，之後沿用資料庫的值（畫面上沒有這一欄）。
    authorProfileId: existing ? existing.authorProfileId : str(row.author) === ctx.actorKey ? ctx.profileId : (ctx.soleActors?.get(str(row.author) ?? "") ?? null),
    versions: stripFileBytes(row.versions),
  }
  await q().operatingLibraryFile.upsert({ where: { id }, create: { id, ...data }, update: data })
}

/** 一個議題的結論紀錄（agenda.concLog）上限（第 26 輪補缺 26a）。超過時新增的那一筆整筆拒絕、不寫入。 */
const CONC_LOG_MAX = 500
/** 結案與重開的紀錄在 CONC_LOG_MAX 之外另有餘裕（修正 1：到上限後仍要能結案），到這裡才擋。 */
const CONC_LOG_HARD_MAX = 600

/** 結案印記裡記「誰」的欄位：誰確認結案、結論誰寫、結論時間（結案時間 doneAt 由第 45 輪 agendaStateGuard 守）。 */
const AGENDA_CLOSE_BY_KEYS = ["closedBy", "concBy", "concAt"] as const

/** 非建立者送的 agenda 只收畫面實際會寫的鍵（其餘丟掉，資料庫原有的照留）。closedNotice 只由伺服器寫，不在這裡。 */
const AGENDA_CLIENT_KEYS = new Set([
  "due", "bornDay", "carried", "doneAt", "watcher", "msgs", "files", "fileIds", "issueId", "owner", "assigner", "assignedAt", "assignSeenAt",
  "concBy", "concAt", "closedBy", "proposal", "verdict", "concLog", "projectId", "lineLink", "reopenOf", "reopenedAt", "meeting", "from",
])

const plainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v)
/** 兩個物件除了 seenAt 以外都一樣（只是「已讀」）。 */
/** 沿用資料庫值：資料庫有這個鍵就用它，沒有就拿掉（不憑空多一個 null）。 */
const keepStored = (agenda: Record<string, unknown>, prev: Record<string, unknown>, key: string) => {
  if (key in prev) agenda[key] = prev[key]
  else delete agenda[key]
}
const sameExceptSeen = (a: unknown, b: unknown) =>
  plainObject(a) && plainObject(b) && stableJson({ ...a, seenAt: null }) === stableJson({ ...b, seenAt: null })

/**
 * 安全線 H2：議題物件的 agenda，在交給 applyDocObject／agendaWithProject（第 41、45 輪 agendaStateGuard）之前先補的事。
 * 分工（不重複）：
 *   - 送來的 agenda 不是純物件（沒帶、null、陣列、字串）→ agendaWithProject 換成資料庫現值（第 41 輪），這裡不處理；
 *   - 結案／重開、沒管理權的人送的 doneAt 與資料庫不同就連同結案印記換回資料庫值、到期日只有管理者能改
 *     → agendaStateGuard（第 41、45 輪），這裡不處理；
 *   - 【這裡】1 非建立者逐鍵合併＋鍵白名單；2 討論只能新增（建立者也一樣，只留「繼續討論」例外）；
 *     3 提案只收本人的、撤回限提案人／建立者／負責人；4 決定只給建立者或負責人、by＝送出的人；
 *     5 結論紀錄只能接在後面、by＝送出的人；6 已結案且 doneAt 不變時，沒管理權的人不能只改 closedBy／concBy／concAt。
 * 只換掉送來的副本，不動原本的命令內容（稽核另外讀）。
 */
async function mergeAgendaForNonCreator(change: RowChange, ctx: ApplyContext): Promise<RowChange> {
  if (change.op === "delete") return change
  const row = (change.after ?? null) as Record<string, unknown> | null
  const sent = row?.agenda
  if (!row || !plainObject(sent)) return change
  const existing = await q().operatingDocObject.findFirst({
    where: { id: rowUuid("docObjects", change.id), workspaceId: ctx.workspaceId },
    select: { authorKey: true, payload: true },
  })
  const before = ((existing?.payload ?? {}) as Record<string, unknown>).agenda
  if (!existing || !plainObject(before)) return change
  const prev = before
  const me = ctx.actorKey
  const creator = existing.authorKey === me
  const manager = creator || isOwnerActor(ctx)
  const assignee = typeof prev.owner === "string" && prev.owner !== "" && prev.owner === me
  // 1. 非建立者：以資料庫 agenda 為底逐鍵合併，只收畫面會寫的鍵（第二次修正＋第 51 輪破例 a）；建立者照送來的整包
  const agenda: Record<string, unknown> = creator
    ? { ...sent }
    : { ...prev, ...Object.fromEntries(Object.entries(sent).filter(([k]) => AGENDA_CLIENT_KEYS.has(k))) }
  // 2. 討論只能新增——建立者也一樣（第 51 輪破例 2）：別人的訊息不能少、不能改、不能冒名，同樣的上限。
  //    唯一例外「繼續討論」：建立者或公司負責人（畫面 agCanClose）把資料庫裡那份結論提案原文以提案人的名義移進討論。
  if ("msgs" in agenda || Array.isArray(prev.msgs)) {
    const prevMsgs = threadMessages(prev.msgs)
    const proposal = plainObject(prev.proposal) ? prev.proposal : null
    const merged = mergeThreadMessages(prevMsgs, threadMessages(agenda.msgs), me, {
      clean: cleanAgendaMessage,
      allowOther: (m) => manager && !!proposal && m.kind === "proposal" && m.w === proposal.by && m.at === proposal.at && m.x === `結論提案（未結案）：${String(proposal.text ?? "")}`,
    })
    assertMessageLimits(prevMsgs, merged)
    agenda.msgs = merged
  }
  // 3. 結論提案（第 51 輪破例 1）：新的提案只收提案人＝送出的人；撤回（清成 null）只給提案人本人、建立者或公司負責人；
  //    建立者看過別人的提案只改 seenAt（畫面的已讀）。其他一律沿用資料庫值——不能替別人（例如負責人）放提案。
  if ("proposal" in agenda && stableJson(agenda.proposal ?? null) !== stableJson(prev.proposal ?? null)) {
    const next = agenda.proposal
    const prevBy = plainObject(prev.proposal) ? prev.proposal.by : null
    const ok = plainObject(next)
      ? next.by === me || (manager && sameExceptSeen(next, prev.proposal))
      : !next && (prevBy === me || manager)
    if (!ok) keepStored(agenda, prev, "proposal")
  }
  // 4. 決定（verdict）只給建立者或公司負責人寫、by 必須是送出的人；被通知的人只能把它標成已讀（seenAt）
  if ("verdict" in agenda && stableJson(agenda.verdict ?? null) !== stableJson(prev.verdict ?? null)) {
    const next = agenda.verdict
    const ok =
      (manager && (!next || (plainObject(next) && next.by === me))) ||
      (plainObject(prev.verdict) && prev.verdict.to === me && sameExceptSeen(next, prev.verdict))
    if (!ok) keepStored(agenda, prev, "verdict")
  }
  // 5. 結論紀錄（concLog）只能接在後面、每一筆 by 必須是送出的人；非建立者只能記自己的提案、撤回（被指派的人另可記重開）
  //    第 26 輪補缺 26a：建立者送來的整包沒有 concLog 鍵（舊分頁、只改別的欄位的畫面）時沿用資料庫值，
  //    不再把整條結論紀錄（含別人的提案紀錄）清掉——比照討論（msgs）。另加上限：一個議題最多 CONC_LOG_MAX 則。
  if (!("concLog" in agenda)) {
    keepStored(agenda, prev, "concLog")
  } else if (stableJson(agenda.concLog ?? []) !== stableJson(prev.concLog ?? [])) {
    const prevLog = Array.isArray(prev.concLog) ? prev.concLog : []
    const nextLog = Array.isArray(agenda.concLog) ? agenda.concLog : []
    const prefixKept = nextLog.length >= prevLog.length && prevLog.every((entry, i) => stableJson(entry) === stableJson(nextLog[i]))
    const allowed = (entry: unknown) =>
      plainObject(entry) && entry.by === me && (manager || entry.act === "propose" || entry.act === "withdraw" || (assignee && entry.act === "reopen"))
    if (!prefixKept || !nextLog.slice(prevLog.length).every(allowed)) keepStored(agenda, prev, "concLog")
    else {
      const added = nextLog.slice(prevLog.length)
      // 結案／重開不受 500 則限制（不能因為討論多就結不了案），但有一個再高一點的硬上限，紀錄不會無限長
      const closing = added.every((entry) => plainObject(entry) && (entry.act === "close" || entry.act === "reopen"))
      if (added.length && nextLog.length > (closing ? CONC_LOG_HARD_MAX : CONC_LOG_MAX)) throw new ForbiddenChangeError(`這個議題的結論紀錄已經有 ${CONC_LOG_MAX} 則，請開新的議題繼續。`)
    }
  }
  // 6. 已結案、doneAt 跟資料庫相同（第 45 輪 agendaStateGuard 不換回）時，沒有管理權的人不能只改 closedBy／concBy／concAt
  if (!creator && !isOwnerActor(ctx) && !assignee && agendaDoneAt(prev.doneAt) > 0 && agenda.doneAt === prev.doneAt) {
    for (const key of AGENDA_CLOSE_BY_KEYS) {
      if (key in prev) agenda[key] = prev[key]
      else delete agenda[key]
    }
  }
  return { ...change, after: { ...row, agenda } } as RowChange
}

async function applyDocObjectMergingAgenda(change: RowChange, ctx: ApplyContext): Promise<void> {
  await applyDocObject(await mergeAgendaForNonCreator(change, ctx), ctx)
}

async function applyDocObject(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("docObjects", change.id)
  // JRN-12：文件物件只有作者能刪；內容（區段、種類）只有作者能改，標題作者或負責人能改（與畫面的改名規則一致）；
  // 別人只能動議題的協作狀態（payload.agenda：討論、負責、到期、結案），那是議題物件本來的用途。
  const existingDoc = await q().operatingDocObject.findFirst({ where: { id, workspaceId: ctx.workspaceId }, select: { authorKey: true, kind: true, subKind: true, title: true, payload: true, visibility: true } })
  const docMine = !existingDoc || existingDoc.authorKey === ctx.actorKey
  if (change.op === "delete") {
    if (!docMine) throw new ForbiddenChangeError("只有建立的人可以刪除這個物件。")
    await q().operatingDocObject.deleteMany({ where: { id, workspaceId: ctx.workspaceId } })
    return
  }

  const row = (change.after ?? {}) as Record<string, unknown>
  if (!existingDoc && str(row.author) !== ctx.actorKey) throw new ForbiddenChangeError("物件只能用自己的名義建立。")
  // 私人物件（visibility private）只有建立的人本人能寫（第 45 輪安全複驗 a）：別人知道代號也不能動它的協作狀態，負責人也一樣。
  if (existingDoc && !docMine && existingDoc.visibility === "private") throw new ForbiddenChangeError("這是別人的私人物件，只有建立的人能修改。")
  // 議題的 agenda 不能被清掉、結案／重開／到期日的權限與畫面一致：第 41 輪的 agendaStateGuard（agendaWithProject 裡）
  // 與第 45 輪同一套規則，只在那裡判斷一次（重開要有權限＋明確意圖 reopenOf／reopenedAt／⌘Z 的 ctx.undoing）。
  // 結案通知（第 45 輪 · Owner 2026-12-07）：負責人這一次把別人建立的議題結案時，由伺服器寫一則給建立者的站內通知
  let closedNoticeNow = false
  if (existingDoc && !docMine) {
    // 別人只能動議題的協作狀態（結案、負責、到期…）。2026-12-07 Owner 回報：負責人在收工檢查結案時，
    // 工作台帶著較舊的內容一起送來就整筆被拒——改成內容一律沿用資料庫現值，只套用協作狀態，不再因舊內容拒絕。
    // 改種類、作者、標題（負責人可改標題）照舊拒絕；區段內容不同（多半是舊內容）就沿用資料庫現值。
    const before = (existingDoc.payload ?? {}) as Record<string, unknown>
    const sameShape = existingDoc.kind === (str(row.type) ?? "note") && (existingDoc.subKind ?? null) === (str(row.subType) ?? null) && existingDoc.authorKey === str(row.author)
    const titleOk = existingDoc.title === (str(row.title) ?? "（未命名）") || isOwnerActor(ctx)
    if (!sameShape || !titleOk) throw new ForbiddenChangeError("只有建立的人可以修改這個物件的內容。")
    // 區段沿用資料庫現值；議題的「結論」段（secs[1]）例外：負責人或被指派負責的人結案時寫的結論要存進去（第 50 輪驗證）
    const dbSecs = Array.isArray(before.secs) ? [...(before.secs as unknown[])] : []
    const sentSecs = Array.isArray(row.secs) ? (row.secs as unknown[]) : []
    const agendaBefore = (before.agenda ?? {}) as Record<string, unknown>
    // 只有公司負責人、而且是這次請求把議題結案（doneAt 從 0 變成非 0）時，才採用送來的結論段（與畫面 agCanClose 一致；第 50 輪複驗）
    const agendaSent = (row.agenda && typeof row.agenda === "object" ? row.agenda : {}) as Record<string, unknown>
    const closingNow = !Number(agendaBefore.doneAt) && Number(agendaSent.doneAt) > 0
    const mayConclude = existingDoc.kind === "agenda" && isOwnerActor(ctx) && closingNow
    if (mayConclude && sentSecs.length > 1 && dbSecs.length >= 1) dbSecs[1] = sentSecs[1]
    row.secs = dbSecs
    // 結案通知只在上面那個結案判斷之後追加（不改守門）：建立者存在、不是私人物件（負責人結自己的議題不會走到這一段）
    closedNoticeNow = mayConclude && !!existingDoc.authorKey && existingDoc.visibility !== "private"
  }
  const guarded = await agendaWithProject(row.agenda, existingDoc, ctx)
  // 這一次真的重開了（守門只在有權限＋明確意圖時才讓 doneAt 從非 0 變 0）：結案通知與 verdict close 跟著失效
  const doneBeforeAll = agendaDoneAt(((((existingDoc?.payload ?? {}) as Record<string, unknown>).agenda ?? {}) as Record<string, unknown>).doneAt)
  const reopenedNow = !!guarded && doneBeforeAll > 0 && agendaDoneAt(guarded.doneAt) === 0
  const agenda = withAgendaClosedNotice(guarded, existingDoc, ctx, closedNoticeNow, row.secs, reopenedNow)
  const data = {
    workspaceId: ctx.workspaceId,
    workbenchRef: change.id,
    kind: str(row.type) ?? "note",
    subKind: str(row.subType),
    title: str(row.title) ?? "（未命名）",
    titleAuto: row.titleAuto !== false,
    onDate: toDateOnly(row.day),
    // 第 26l 輪：既有物件的作者沿用資料庫值（作者本人也不能把物件轉成別人的名義）
    authorKey: existingDoc ? existingDoc.authorKey : str(row.author),
    payload: toJson(
      { collapsed: row.collapsed === true, secs: row.secs ?? [], ...(agenda ? { agenda } : {}) },
      {},
    ),
  }
  // 可見度（CAI-PRIV-2）：召喚時所在的日誌空間。舊版工作台不帶 space，那就不動（空值由讀取端推導）。
  // 建立時照帶；之後只有作者自己送的才改 —— 別人改不了，免得把作者的公司物件藏起來。
  const visibility = row.space === "personal" ? "private" : row.space === "team" ? "company" : undefined
  const mayChange = visibility !== undefined && (existingDoc ? existingDoc.authorKey : str(row.author)) === ctx.actorKey
  await q().operatingDocObject.upsert({
    where: { id },
    create: { id, ...data, ...(visibility ? { visibility } : {}) },
    update: { ...data, ...(mayChange ? { visibility } : {}) },
  })
}

/**
 * 議題結案通知（第 45 輪 · Owner 2026-12-07）：存在 payload.agenda.closedNotice，只由伺服器寫。
 *   - 這一次是負責人把別人建立的議題結案（closedNoticeNow）：寫 { to: 建立者, by, at, seenAt: 0, conclusion }。
 *     conclusion 只是「結論段有沒有寫」；內容留在物件裡，建立者打開自己的議題就看得到，通知不帶原文。
 *   - 其他寫入：一律沿用資料庫現值（工作台送來的副本不算，免得被清掉或偽造）；只有通知的對象本人能標已讀。
 *   - 議題這一次真的重開了（reopenedNow，含 ⌘Z）：通知失效、拿掉。之後再結案會寫新的一則。
 * 同一次結案重送時 doneAt 已經不是 0，不會再寫一則（重送不重發）。站內通知，不走 LINE／Email。
 */
function withAgendaClosedNotice(
  agenda: Record<string, unknown> | null,
  existingDoc: { authorKey: string | null; kind: string; payload: unknown } | null,
  ctx: ApplyContext,
  closedNoticeNow: boolean,
  secs: unknown,
  reopenedNow = false,
): Record<string, unknown> | null {
  if (!agenda) return agenda
  // 議題重開了（含 ⌘Z 復原結案）：這則結案通知失效，拿掉（建立者不再看到）；
  // 工作台推導的「結案了你建立的議題」（verdict act:'close'）也一起清掉，通知列才不會留著它
  if (reopenedNow) {
    const { closedNotice: _gone, ...rest } = agenda
    const verdict = rest.verdict && typeof rest.verdict === "object" ? (rest.verdict as Record<string, unknown>) : null
    if (verdict && verdict.act === "close") rest.verdict = null
    return rest
  }
  const before = (((existingDoc?.payload ?? {}) as Record<string, unknown>).agenda ?? {}) as Record<string, unknown>
  const prev = before.closedNotice && typeof before.closedNotice === "object" ? (before.closedNotice as Record<string, unknown>) : null
  const sent = agenda.closedNotice && typeof agenda.closedNotice === "object" ? (agenda.closedNotice as Record<string, unknown>) : null
  const next: Record<string, unknown> = { ...agenda }
  delete next.closedNotice
  if (closedNoticeNow && existingDoc?.authorKey) {
    const conclusion = Array.isArray(secs) && secs.length > 1 && sectionHasText(secs[1])
    next.closedNotice = { to: existingDoc.authorKey, by: ctx.actorKey, at: Date.now(), seenAt: 0, conclusion }
    return next
  }
  if (!prev) return next
  const seenAt = Number(prev.seenAt) || 0
  const marking = !seenAt && prev.to === ctx.actorKey && Number(sent?.seenAt) > 0
  next.closedNotice = { ...prev, seenAt: marking ? Date.now() : seenAt }
  return next
}

/** 議題一段（{ blocks:[{ t, text }] } 或舊的 { text }）有沒有寫字。 */
function sectionHasText(sec: unknown): boolean {
  if (!sec || typeof sec !== "object") return false
  const s = sec as Record<string, unknown>
  if (Array.isArray(s.blocks)) {
    return s.blocks.some((b) => {
      const block = b && typeof b === "object" ? (b as Record<string, unknown>) : {}
      return block.t !== "divider" && block.t !== "obj" && typeof block.text === "string" && block.text.trim().length > 0
    })
  }
  return typeof s.text === "string" && s.text.trim().length > 0
}

/**
 * 議題物件的專案關聯（P-07）：存在 payload.agenda.projectId（工作台的專案代號），不另開欄位。
 * 換專案只有建立的人、被指派的負責人或負責人（yz）能做，而且要參與那個專案；
 * 列裡沒帶這個鍵就沿用資料庫現值；對不到已保存的專案就留空。
 */
async function agendaWithProject(
  value: unknown,
  existingDoc: { authorKey: string | null; payload: unknown } | null,
  ctx: ApplyContext,
): Promise<Record<string, unknown> | null> {
  const beforeRaw = ((existingDoc?.payload ?? {}) as Record<string, unknown>).agenda
  const isPlainAgenda = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v)
  // 既有議題的 agenda 不能被清掉（第 41 輪安全驗證 2；與第 45 輪 applyDocObject 同一條）：
  // 沒帶、null、陣列、字串……一律換成資料庫現值，lineLink、負責人、結案狀態都不會因此消失。真要清除請刪除物件。
  if (!isPlainAgenda(value)) {
    if (!existingDoc || !isPlainAgenda(beforeRaw)) return null
    value = { ...beforeRaw }
  }
  const next = { ...(value as Record<string, unknown>) }
  const before = (isPlainAgenda(beforeRaw) ? beforeRaw : {}) as Record<string, unknown>
  agendaStateGuard(next, before, existingDoc, ctx)
  await agendaLineLink(next, before, existingDoc, ctx)
  // 議題負責人只有建立者、現任負責人或公司負責人能改（比照畫面 agSetOwner；第 50 輪複驗）
  if (existingDoc && "owner" in next && (next.owner ?? "") !== (before.owner ?? "")) {
    const mayReassign = existingDoc.authorKey === ctx.actorKey || isOwnerActor(ctx) || (typeof before.owner === "string" && before.owner === ctx.actorKey)
    if (!mayReassign) throw new ForbiddenChangeError("只有建立的人、目前的負責人或負責人可以改議題的負責人。")
  }
  const prevRef = typeof before.projectId === "string" ? before.projectId : ""
  if (!("projectId" in next)) {
    if (prevRef) next.projectId = prevRef
    return next
  }
  const wanted = typeof next.projectId === "string" ? next.projectId.slice(0, 80) : ""
  if (wanted === prevRef) {
    next.projectId = wanted
    return next
  }
  const mayRelink = !existingDoc || existingDoc.authorKey === ctx.actorKey || isOwnerActor(ctx) || (typeof before.owner === "string" && before.owner === ctx.actorKey)
  if (!mayRelink) throw new ForbiddenChangeError("只有建立的人或負責人可以改這個議題屬於哪個專案。")
  const projectId = await savedProjectIdOrNull(wanted || null)
  if (projectId) {
    const access = await projectAccess(ctx, projectId)
    if (!access.inWorkspace || !(access.lead || access.participant)) throw new ForbiddenChangeError("只能掛到你參與（可以整理）的專案。")
  }
  next.projectId = projectId ? wanted : ""
  return next
}

const LINK_KIND = "link"

/** 只收 http／https。`javascript:`、`data:` 之類的網址存進來，下一個點它的人就會執行它。 */
function toHttpUrl(value: unknown): URL | null {
  if (typeof value !== "string" || value.length > 2048) return null
  try {
    const url = new URL(value.trim())
    return url.protocol === "http:" || url.protocol === "https:" ? url : null
  } catch {
    return null
  }
}

/**
 * 連結物件：日誌裡貼上的網址。
 *
 * 與文件物件同一張表（operating_doc_objects，kind = 'link'），不另開一張：它要的欄位
 * ——標題、作者、誕生日、一包 JSON——那張表都已經有了，為了一個網址多一次 migration
 * 不划算。工作台那一頭是獨立的 `links` 集合，主鍵也由 "links" 推導，所以不會與
 * 文件物件撞 id；讀取端依 kind 把兩者分開。
 */
async function applyLinkObject(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("links", change.id)
  // 第 26l 輪安全修正（比照 applyDocObject）：作者由伺服器認定，不收工作台送來的 author。
  //   - 新建：只能用自己的名義（送來別人的 author 一律拒）。
  //   - 改、刪：作者本人；團隊連結另外負責人可以（與畫面 formLink 的「作者或負責人」一致）；
  //     私人連結只有作者本人，負責人也不行（讀取端本來就只給作者）。沒有作者的舊團隊連結照畫面規則誰都能整理。
  //   - 作者不能改；別人（負責人）整理團隊連結時不能改它的空間（不能把別人的連結藏進私人）。
  //   - 刪除經 db 的軟刪除（operating_doc_objects 有 deleted_at，30 天內可還原）。
  const existing = await q().operatingDocObject.findFirst({ where: { id, workspaceId: ctx.workspaceId, kind: LINK_KIND }, select: { authorKey: true, payload: true } })
  const existingSpace = existing && ((existing.payload ?? {}) as Record<string, unknown>).space === "personal" ? "personal" : "team"
  const mine = !!existing && !!existing.authorKey && existing.authorKey === ctx.actorKey
  if (existing && !mine) {
    if (existingSpace === "personal") throw new ForbiddenChangeError("這是別人的私人連結，只有建立的人能修改或刪除。")
    if (existing.authorKey && !isOwnerActor(ctx)) throw new ForbiddenChangeError("只有建立的人或負責人可以修改或刪除這個連結。")
  }
  if (change.op === "delete") {
    await q().operatingDocObject.deleteMany({ where: { id, workspaceId: ctx.workspaceId, kind: LINK_KIND } })
    return
  }

  const row = (change.after ?? {}) as Record<string, unknown>
  if (!existing && str(row.author) !== ctx.actorKey) throw new ForbiddenChangeError("連結只能用自己的名義建立。")
  const url = toHttpUrl(row.url)
  if (!url) throw new Error(`link ${change.id} has no usable http(s) url`)
  const authorKey = existing ? existing.authorKey : ctx.actorKey
  const space = existing && !mine ? existingSpace : row.space === "personal" ? "personal" : "team"

  const data = {
    workspaceId: ctx.workspaceId,
    workbenchRef: change.id,
    kind: LINK_KIND,
    subKind: null,
    title: (str(row.title) ?? url.host).slice(0, 300),
    titleAuto: row.titleAuto !== false,
    onDate: toDateOnly(row.day),
    authorKey,
    payload: toJson(
      {
        url: url.toString(),
        note: str(row.note) ?? "",
        // 私人日誌裡貼的連結只有作者讀得到，與檔案物件同一條規則。
        space,
        bornAt: typeof row.bornAt === "number" && Number.isFinite(row.bornAt) ? row.bornAt : Date.now(),
      },
      {},
    ),
  }
  await q().operatingDocObject.upsert({ where: { id }, create: { id, ...data }, update: data })
}

/* ------------------------------------------------------------------ */
/* M7：日誌右欄的兩人共用狀態                                          */
/* ------------------------------------------------------------------ */

/**
 * 今日脈絡的一列事件。
 *
 * 沒有 update 的概念：事件發生過就是發生過，工作台只會新增。upsert 仍然保留，
 * 因為同一個 clientRef 重送時要落在同一列，而不是長出第二筆一模一樣的脈絡。
 */
async function applyDayLog(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("dayLogs", change.id)

  if (change.op === "delete") {
    const own = await q().operatingDayLog.findFirst({ where: { id, workspaceId: ctx.workspaceId }, select: { actorKey: true } })
    if (own && own.actorKey !== ctx.actorKey) throw new ForbiddenChangeError("只能刪除自己的脈絡。")
    await q().operatingDayLog.deleteMany({ where: { id, workspaceId: ctx.workspaceId } })
    return
  }

  const row = (change.after ?? {}) as Record<string, unknown>
  const onDate = toDateOnly(row.day)
  if (!onDate) throw new Error(`day log ${change.id} has no usable day`)

  // JRN-12：脈絡只記自己做的事。別人的列跟著送回來就略過。
  const existingLog = await q().operatingDayLog.findFirst({ where: { id, workspaceId: ctx.workspaceId }, select: { actorKey: true } })
  if (existingLog && existingLog.actorKey !== ctx.actorKey) return
  if (!existingLog && str(row.w) !== ctx.actorKey) throw new ForbiddenChangeError("今日脈絡只能記自己的事。")
  // 第 26l 輪：作者由伺服器認定（新列＝送出的人、既有列沿用），不收送來的 w
  const actorKey = existingLog ? existingLog.actorKey : ctx.actorKey
  const data = {
    workspaceId: ctx.workspaceId,
    workbenchRef: change.id,
    onDate,
    actorId: (actorKey ? ctx.actors.get(actorKey) : undefined) ?? null,
    actorKey,
    atTime: str(row.t) ?? "",
    // onDate 是「掛在哪一天」，occurredAt 是「真的何時寫的」。回頭補記時兩者不同天，
    // 而 atTime 記的是補記當下的時鐘 —— 在 onDate 的時間軸上是假的。工作台靠這個差別分區顯示。
    occurredAt: toInstant(row.at),
    kind: str(row.kind) ?? "act",
    text: str(row.text) ?? "",
  }

  await q().operatingDayLog.upsert({ where: { id }, create: { id, ...data }, update: data })
}

async function applyTodayIssue(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("todayIssues", change.id)

  // JRN-12：今日議題是自己標的待辦，只有標的人能改或刪。
  const existingIssue = await q().operatingTodayIssue.findFirst({ where: { id, workspaceId: ctx.workspaceId }, select: { authorKey: true, text: true, doneAt: true, deferred: true, onDate: true, projectId: true } })
  if (change.op === "delete") {
    if (existingIssue && existingIssue.authorKey !== ctx.actorKey) throw new ForbiddenChangeError("只能刪除自己標的今日議題。")
    await q().operatingTodayIssue.deleteMany({ where: { id, workspaceId: ctx.workspaceId } })
    return
  }

  const row = (change.after ?? {}) as Record<string, unknown>
  if (!existingIssue && str(row.author) !== ctx.actorKey) throw new ForbiddenChangeError("今日議題只能用自己的名義標。")
  if (existingIssue && existingIssue.authorKey !== ctx.actorKey) {
    const same = existingIssue.text === (str(row.text) ?? "") && (existingIssue.doneAt?.getTime() ?? null) === (toInstant(row.doneAt)?.getTime() ?? null) && existingIssue.deferred === (typeof row.deferred === "number" && row.deferred > 0 ? Math.floor(row.deferred) : 0)
    // 別人的議題跟著整批送回來：專案關聯沒變（或列裡沒帶）才算內容沒變。
    const sameProject = !("projectId" in row) || (await savedProjectIdOrNull(str(row.projectId))) === (existingIssue.projectId ?? null)
    if (same && sameProject) return
    throw new ForbiddenChangeError("只能修改自己標的今日議題。")
  }
  // 延後會把議題往後搬，所以 day 是「目前掛在哪一天」，不是標記那天。
  const onDate = toDateOnly(row.day)
  if (!onDate) throw new Error(`today issue ${change.id} has no usable day`)

  // 第 26l 輪：作者由伺服器認定（新列＝送出的人、既有列沿用），標的人不能把議題轉成別人的名義
  const authorKey = existingIssue ? existingIssue.authorKey : ctx.actorKey
  const data = {
    workspaceId: ctx.workspaceId,
    workbenchRef: change.id,
    authorId: (authorKey ? ctx.actors.get(authorKey) : undefined) ?? null,
    authorKey,
    onDate,
    blockId: str(row.blockId),
    text: str(row.text) ?? "",
    flaggedAt: toInstant(row.at),
    doneAt: toInstant(row.doneAt),
    deferred: typeof row.deferred === "number" && row.deferred > 0 ? Math.floor(row.deferred) : 0,
    // 掛到專案（P-07）：走到這裡的一定是標的人自己（上面已擋）。
    ...(await linkedProjectId(row, existingIssue?.projectId, ctx, true)),
  }

  await q().operatingTodayIssue.upsert({ where: { id }, create: { id, ...data }, update: data })
}

/* ------------------------------------------------------------------ */
/* RES-032：收件匣與月結                                               */
/* ------------------------------------------------------------------ */

type Attachment = { objectKey: string; name: string; type: string; bytes: number; at: string; by: string }

/**
 * 只收 R2 物件參照。data URL（prototype 模式的記憶體檔案）不會進資料庫：
 * 那會讓一張圖變成好幾 MB 的 JSON，而 MAX_COMMAND_BYTES 本來就會擋。
 */
function toAttachment(value: unknown): Attachment | null {
  if (!value || typeof value !== "object") return null
  const v = value as Record<string, unknown>
  const objectKey = str(v.objectKey)
  if (!objectKey || !objectKey.startsWith("operating/") || objectKey.includes("..")) return null
  return {
    objectKey,
    name: str(v.name) ?? "憑證",
    type: str(v.type) ?? "",
    bytes: typeof v.bytes === "number" && Number.isFinite(v.bytes) ? Math.max(0, Math.round(v.bytes)) : 0,
    at: str(v.at) ?? "",
    by: str(v.by) ?? "",
  }
}

function toAttachments(value: unknown): Attachment[] {
  return Array.isArray(value) ? value.map(toAttachment).filter((x): x is Attachment => x !== null) : []
}

const INTAKE_STATUSES = new Set(["draft", "unfiled", "posted", "discarded"])
const INTAKE_FILE_NOT_YOURS = "找不到這個檔案；請重新上傳照片。"

/**
 * 這個 objectKey 是不是送出命令的人自己上傳、還沒刪掉的檔（資產表；舊 key 沒有那一列＝不是）。
 * 第 26j 輪（Owner #85）：本人以上傳者的 Profile 為準；舊列（沒有 Profile）退回席位比對。
 * 負責人打開的「看其他成員的…」只放寬讀取，這裡（寫入）不算。
 */
async function ownUploadedAsset(ctx: ApplyContext, objectKey: string): Promise<boolean> {
  const asset = await q().operatingAsset.findFirst({
    where: { workspaceId: ctx.workspaceId, objectKey, deletedAt: null },
    select: { authorKey: true, authorProfileId: true },
  })
  return !!asset && !!asset.authorKey && isOwnAuthor(asset, { profileId: ctx.profileId, seatKeys: [ctx.actorKey] })
}

/**
 * 新收件的交件人 Profile：自己交的＝送出命令的人；負責人替成員建立（核准代墊）時，依那筆報帳的工作台身分找人。
 * 第 26l 輪（Owner #90）起每位成員有自己的工作台身分，所以這裡對得到是哪一位；對不到（停用、共用帳號）就留空、不猜。
 */
function intakeAuthorProfile(ctx: ApplyContext, who: string): string | null {
  if (who === ctx.actorKey) return ctx.profileId
  return ctx.soleActors?.get(who) ?? null
}

async function applyIntakeItem(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("intake", change.id)
  const existing = await q().operatingIntakeItem.findFirst({ where: { id, workspaceId: ctx.workspaceId } })
  // 收件是個人的：只有交件人自己與負責人能改或刪（第 26j 輪：交件人以 Profile 為準，舊列退回席位）。
  if (existing && existing.actorKey && ctx.actorKey !== OWNER_ACTOR && !isOwnAuthor({ authorKey: existing.actorKey, authorProfileId: existing.actorProfileId }, { profileId: ctx.profileId, seatKeys: [ctx.actorKey] })) {
    throw new ForbiddenChangeError("只有交件人與負責人可以修改這筆收件。")
  }
  if (change.op === "delete") {
    // 已入帳的收件只有負責人能刪（第 27 輪安全驗證 B1：刪除分支原本在入帳守門之前）
    if (existing?.status === "posted" && !isOwnerActor(ctx)) throw new ForbiddenChangeError("已入帳的單據不能刪除；需要更正請找負責人。")
    await q().operatingIntakeItem.deleteMany({ where: { id, workspaceId: ctx.workspaceId } })
    return
  }
  const row = (change.after ?? {}) as Record<string, unknown>
  const status = str(row.st) ?? "draft"
  // 歸帳（posted）會產生交易，那是記帳者的動作。
  if (status === "posted" && existing?.status !== "posted" && ctx.actorKey !== OWNER_ACTOR) {
    throw new ForbiddenChangeError("歸帳由負責人處理。")
  }
  const amount = row.amt === null || row.amt === undefined || row.amt === "" ? null : toAmount(row.amt)
  const data = {
    workspaceId: ctx.workspaceId,
    workbenchRef: change.id,
    // 成員只能以自己的名義交件；負責人核准代墊時會替成員建立待歸帳項目。
    actorKey: existing?.actorKey ?? (ctx.actorKey === OWNER_ACTOR ? str(row.who) ?? ctx.actorKey : ctx.actorKey),
    // 交件人本人（第 26j 輪）：建立時寫一次，之後不因畫面送來的列而改（畫面上沒有這一欄）。
    actorProfileId: existing ? existing.actorProfileId : intakeAuthorProfile(ctx, ctx.actorKey === OWNER_ACTOR ? str(row.who) ?? ctx.actorKey : ctx.actorKey),
    title: str(row.t) ?? "（未命名收件）",
    amount,
    onDate: toDateOnly(row.d),
    projectRef: str(row.p),
    status: INTAKE_STATUSES.has(status) ? status : "draft",
    file: toAttachment(row.file) ?? Prisma.DbNull,
    reimbRef: str(row.reimb),
    postedRef: str(row.txn),
  }
  if (!isOwnerActor(ctx)) {
    // 26e 安全修正：收件的照片會在負責人歸帳時原樣變成交易憑證（交易看得到的人就拿得到）。
    // 所以成員只能放「自己上傳的」檔：新放的或換掉的 objectKey 要在資產表找得到、而且上傳者是自己；
    // 找不到、或是別人的，同一個訊息拒絕（不透露那個 key 存不存在）。沒換照片（與資料庫同一個 key）不查。
    const nextKey = toAttachment(row.file)?.objectKey ?? null
    const prevKey = (toAttachment(existing?.file) ?? null)?.objectKey ?? null
    if (nextKey && nextKey !== prevKey && !(await ownUploadedAsset(ctx, nextKey))) throw new ForbiddenChangeError(INTAKE_FILE_NOT_YOURS)
    // 已入帳（負責人歸帳過）的收件，成員不能再改：要更正請找負責人。
    // 報帳連結與憑證檔也算在內（第 27 輪安全驗證 B1）
    if (existing?.status === "posted" && !unchanged(existing, { status: data.status, amount: data.amount, onDate: data.onDate, projectRef: data.projectRef, title: data.title, reimbRef: data.reimbRef, file: toAttachment(row.file) })) throw new ForbiddenChangeError("已入帳的單據不能修改；需要更正請找負責人。")
    // 歸帳連到哪一筆交易是記帳者的事。
    if ((data.postedRef ?? null) !== (existing?.postedRef ?? null)) throw new ForbiddenChangeError("歸帳由負責人處理。")
    // #39（第 27 輪）：成員從日誌 # 召喚的交易＝一筆待確認的收件。歸屬只能是自己參與的專案（或公司層級），
    // 與日誌表單、收件匣的選單同一條；負責人在金流歸帳（核准）後才進帳本。
    const ref = data.projectRef
    if (ref && ref !== "公司層級" && ref !== (existing?.projectRef ?? null)) {
      const projectId = await savedProjectIdOrNull(ref)
      const access = projectId ? await projectAccess(ctx, projectId) : null
      if (!access || !access.inWorkspace || !(access.lead || access.participant)) {
        throw new ForbiddenChangeError("成員的單據只能歸到自己參與的專案（或公司層級）。")
      }
    }
  }
  await q().operatingIntakeItem.upsert({ where: { id }, create: { id, ...data }, update: data })
}

async function applyPeriod(change: RowChange, ctx: ApplyContext): Promise<void> {
  if (ctx.actorKey !== OWNER_ACTOR) throw new ForbiddenChangeError("月結與解鎖只有負責人可以操作。")
  const period = change.id
  if (!/^\d{4}-\d{2}$/.test(period)) throw new Error(`period ${period} is not YYYY-MM`)
  const key = { workspaceId_period: { workspaceId: ctx.workspaceId, period } }
  const closed = await closedPeriodsOf(ctx)
  if (change.op === "delete") {
    // 月結紀錄不刪：解鎖是 status=open 並留下 log，刪掉就沒有痕跡了。
    throw new ForbiddenChangeError("月結紀錄不能刪除，請改用解鎖。")
  }
  const row = (change.after ?? {}) as Record<string, unknown>
  const status = row.st === "closed" ? "closed" : "open"
  const log = Array.isArray(row.log) ? row.log : []
  if (status === "open") {
    const last = log[log.length - 1] as Record<string, unknown> | undefined
    const wasClosed = closed.has(period)
    if (wasClosed && (!last || last.action !== "reopen" || !str(last.reason))) {
      throw new ForbiddenChangeError("解鎖需要填寫原因。")
    }
  }
  // RES-044 FIN-3：封帳快照只新增不改寫。新的陣列必須以資料庫現有的快照開頭、一字不差。
  const existing = await q().operatingPeriod.findUnique({ where: key })
  const prevSnaps = Array.isArray(existing?.snapshots) ? (existing!.snapshots as unknown[]) : []
  const nextSnaps = Array.isArray(row.snapshots) ? (row.snapshots as unknown[]) : prevSnaps
  if (
    nextSnaps.length < prevSnaps.length ||
    prevSnaps.some((snap, i) => JSON.stringify(snap) !== JSON.stringify(nextSnaps[i]))
  ) {
    throw new ForbiddenChangeError("封帳快照只能新增，不能修改或刪除。")
  }
  const obj = (value: unknown): Prisma.InputJsonValue =>
    value && typeof value === "object" && !Array.isArray(value) ? (value as Prisma.InputJsonValue) : {}
  const data = {
    status,
    closedBy: status === "closed" ? str(row.by) ?? ctx.actorKey : null,
    closedAt: status === "closed" ? toInstant(row.at) ?? new Date() : null,
    checklist: Array.isArray(row.checklist) ? (row.checklist as Prisma.InputJsonValue) : [],
    log: log as Prisma.InputJsonValue,
    findings: Array.isArray(row.findings) ? (row.findings as Prisma.InputJsonValue) : [],
    snapshots: nextSnaps as Prisma.InputJsonValue,
    mailing: obj(row.mailing),
    vat: obj(row.vat),
    reports: await guardReports(
      period,
      Array.isArray(existing?.reports) ? (existing!.reports as unknown[]) : [],
      Array.isArray(row.reports) ? (row.reports as unknown[]) : Array.isArray(existing?.reports) ? (existing!.reports as unknown[]) : [],
      nextSnaps,
      ctx,
    ),
  }
  await q().operatingPeriod.upsert({ where: key, create: { workspaceId: ctx.workspaceId, period, ...data }, update: data })
  if (status === "closed") closed.add(period)
  else closed.delete(period)
}

/* ── 對外報告（新版介面 F-24，第 34 輪；RES-048 §7 前置 3「reports 整包覆寫」） ─────────────
   報告是公開輸出（AGENTS §11）：負責人按「核准並匯出 PDF」才算人工核准。伺服器擋：
     - 報告不能刪；已核准的報告一個字都不能改；新報告一定先是草稿。
     - 核准時期間內每個月都要有封帳快照；伺服器把當下各月最新快照的版本號鎖進報告（snaps），
       之後再封帳出新版本，報告的數字也不會跟著變。核准人由伺服器蓋成送出命令的席位。 */
const REPORT_KINDS = new Set(["bank", "gov"])
/** 負責人說明保留換行；其他控制字元換成空白，4000 字內。 */
const reportText = (value: unknown) => (typeof value === "string" ? value.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").trim().slice(0, 4000) : "")
function reportMonths(kind: string, range: string): string[] | null {
  const m = /^(\d{4}) (Q[1-4]|上半年|下半年)$/.exec(range)
  if (!m) return null
  if (kind === "bank" ? !m[2].startsWith("Q") : m[2].startsWith("Q")) return null
  const start = kind === "bank" ? (Number(m[2].slice(1)) - 1) * 3 + 1 : m[2] === "上半年" ? 1 : 7
  return Array.from({ length: kind === "bank" ? 3 : 6 }, (_, i) => `${m[1]}-${String(start + i).padStart(2, "0")}`)
}
async function guardReports(host: string, before: unknown[], after: unknown[], hostSnaps: unknown[], ctx: ApplyContext): Promise<Prisma.InputJsonValue> {
  if (after.length > 50) throw new ForbiddenChangeError("一個月份最多 50 份報告。")
  const prevById = new Map<string, Record<string, unknown>>()
  for (const raw of before) {
    const r = asRecord(raw)
    if (typeof r.id === "string") prevById.set(r.id, r)
  }
  const nextIds = new Set(after.map((raw) => asRecord(raw).id))
  for (const id of prevById.keys()) if (!nextIds.has(id)) throw new ForbiddenChangeError("對外報告不能刪除。")
  const out: unknown[] = []
  for (const raw of after) {
    const r = asRecord(raw)
    const id = typeof r.id === "string" && /^[A-Za-z0-9_-]{2,64}$/.test(r.id) ? r.id : ""
    if (!id) throw new ForbiddenChangeError("報告缺少代號。")
    const prev = prevById.get(id)
    const text = reportText(r.text)
    if (prev && Number(prev.approvedAt) > 0) {
      // 伺服器版本為準（核准時間、核准人、鎖住的快照版本都是伺服器蓋的）；畫面送來的只比對會改內容的欄位
      if (r.kind !== prev.kind || r.range !== prev.range || text !== reportText(prev.text) || !(Number(r.approvedAt) > 0)) {
        throw new ForbiddenChangeError("已核准的報告不能修改或撤回。")
      }
      out.push(prev)
      continue
    }
    const kind = String(r.kind ?? "")
    const range = String(r.range ?? "")
    if (!REPORT_KINDS.has(kind)) throw new ForbiddenChangeError("報告只有銀行版與政府版。")
    const months = reportMonths(kind, range)
    if (!months || !months.includes(host)) throw new ForbiddenChangeError("報告的期間要和存放的月份對得上。")
    if (prev && (prev.kind !== kind || prev.range !== range)) throw new ForbiddenChangeError("報告的版本與期間建立後不能改。")
    const clean: Record<string, unknown> = {
      id,
      kind,
      range,
      at: prev ? prev.at : Number(r.at) > 0 ? Number(r.at) : Date.now(),
      by: prev ? prev.by : ctx.actorKey,
      text,
      approvedAt: 0,
      approvedBy: "",
    }
    if (Number(r.approvedAt) > 0) {
      if (!prev) throw new ForbiddenChangeError("新報告要先存成草稿，再按核准。")
      // 期間內每個月都要有封帳快照；鎖進當下各月最新快照的版本號
      const rows = await q().operatingPeriod.findMany({ where: { workspaceId: ctx.workspaceId, period: { in: months } }, select: { period: true, snapshots: true } })
      const snapsOf = (m: string): unknown[] => (m === host ? hostSnaps : (Array.isArray(rows.find((x) => x.period === m)?.snapshots) ? (rows.find((x) => x.period === m)!.snapshots as unknown[]) : []))
      const missing = months.filter((m) => !snapsOf(m).length)
      if (missing.length) throw new ForbiddenChangeError(`缺 ${missing.map((m) => Number(m.slice(5)) + " 月").join("、")}封帳快照，不能核准。`)
      const locked: Record<string, number> = {}
      for (const m of months) {
        const list = snapsOf(m)
        const v = Number(asRecord(list[list.length - 1]).v)
        locked[m] = Number.isFinite(v) ? v : list.length
      }
      clean.approvedAt = Date.now()
      clean.approvedBy = ctx.actorKey
      clean.snaps = locked
      ctx.auditNotes?.push(`核准對外報告 ${kind === "bank" ? "銀行版" : "政府版"} ${range}（公開輸出；PDF 只下載，不寄出）`)
    }
    out.push(clean)
  }
  return out as Prisma.InputJsonValue
}

/* ── 財務節奏（新版介面 F-01／F-02） ───────────────────────────────────────
   Owner 2026-12-06 決定 #24：節奏規則不開放成員。規則與每期紀錄都只有負責人能寫，
   讀取端也只給負責人（operating-store-scope.ts）。                          */

const FIN_RHYTHM_FREQS = new Set(["weekly", "monthly", "bimonthly", "quarterly", "semiannual"])
const FIN_RHYTHM_METHODS = new Set(["upload", "check", "system"])
const FIN_RHYTHM_SYSTEM_KEYS = new Set(["close", "mail", "inbox", "unfiled", "vat", "bank", "payroll", "report-bank", "report-gov", "credit"])
/** 期間鍵：週＝W＋週一日期、月／雙月＝YYYY-MM、季＝YYYY-Qn、半年＝YYYY-Hn。 */
const FIN_PERIOD_KEY = /^(W\d{4}-\d{2}-\d{2}|\d{4}-(0[1-9]|1[0-2])|\d{4}-Q[1-4]|\d{4}-H[12])$/
const clampInt = (value: unknown, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(value))
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback
}

async function applyFinRhythm(change: RowChange, ctx: ApplyContext): Promise<void> {
  if (ctx.actorKey !== OWNER_ACTOR) throw new ForbiddenChangeError("財務節奏的規則只有負責人可以新增或修改。")
  const id = rowUuid("finRhythms", change.id)
  if (change.op === "delete") {
    await q().operatingFinanceRhythm.deleteMany({ where: { id, workspaceId: ctx.workspaceId } })
    return
  }
  const row = (change.after ?? {}) as Record<string, unknown>
  const title = (str(row.t) ?? "").trim().slice(0, 120)
  if (!title) throw new Error(`finRhythm ${change.id} has no title`)
  const frequency = FIN_RHYTHM_FREQS.has(String(row.freq)) ? String(row.freq) : "monthly"
  const method = FIN_RHYTHM_METHODS.has(String(row.how)) ? String(row.how) : "check"
  const systemKey = FIN_RHYTHM_SYSTEM_KEYS.has(String(row.sys)) ? String(row.sys) : null
  if (method === "system" && !systemKey) throw new Error(`finRhythm ${change.id}: 系統判斷只能用內建的判斷鍵`)
  const data = {
    workspaceId: ctx.workspaceId,
    workbenchRef: change.id,
    title,
    frequency,
    dueDay: frequency === "weekly" ? clampInt(row.day, 1, 7, 5) : clampInt(row.day, 1, 31, 10),
    dueOffset: frequency === "weekly" ? 0 : clampInt(row.offset, 0, 3, 1),
    method,
    systemKey,
    ownerKey: (str(row.owner) ?? "").slice(0, 40) || null,
    remindDays: clampInt(row.remind, 0, 30, 3),
    active: row.active !== false,
    sortOrder: clampInt(row.order, 0, 10000, 0),
    note: (str(row.note) ?? "").slice(0, 300) || null,
  }
  await q().operatingFinanceRhythm.upsert({ where: { id }, create: { id, ...data }, update: data })
}

async function applyFinRun(change: RowChange, ctx: ApplyContext): Promise<void> {
  if (ctx.actorKey !== OWNER_ACTOR) throw new ForbiddenChangeError("財務節奏的完成紀錄只有負責人可以寫。")
  const id = rowUuid("finRuns", change.id)
  if (change.op === "delete") {
    await q().operatingFinanceRhythmRun.deleteMany({ where: { id, workspaceId: ctx.workspaceId } })
    return
  }
  const row = (change.after ?? {}) as Record<string, unknown>
  const rhythmRef = (str(row.rule) ?? "").slice(0, 80)
  const periodKey = str(row.period) ?? ""
  if (!rhythmRef || !FIN_PERIOD_KEY.test(periodKey)) throw new Error(`finRun ${change.id} has no rule or a malformed period`)
  if (change.id !== `${rhythmRef}|${periodKey}`) throw new Error(`finRun ${change.id} does not match its rule and period`)
  if (row.st === "skipped" && !str(row.note)) throw new ForbiddenChangeError("跳過這一期要寫原因。")
  const data = {
    workspaceId: ctx.workspaceId,
    workbenchRef: change.id,
    rhythmRef,
    periodKey,
    // done＝完成；uploaded＝401 這類檔已上傳、數字還沒確認；skipped＝這一期跳過（要寫原因）
    status: row.st === "skipped" || row.st === "uploaded" ? String(row.st) : "done",
    doneOn: toDateOnly(row.on),
    doneAt: toInstant(row.at),
    doneBy: (str(row.by) ?? ctx.actorKey).slice(0, 40),
    note: (str(row.note) ?? "").slice(0, 500) || null,
    // 只存座標：bytes 在 R2，toAttachment 會擋掉 data URL 與不在 operating/ 底下的 key。
    file: toAttachment(row.file) ?? Prisma.DbNull,
  }
  await q().operatingFinanceRhythmRun.upsert({ where: { id }, create: { id, ...data }, update: data })
}

/* ── 提醒（新版介面 S-04） ──────────────────────────────────────────────
   新表只新增（PLN-077 #31）。誰都能幫別人設提醒（「戴宇星 幫你設的」），但只有設的人與
   被提醒的人能改時間、確認、取消、按完成；刪除只給設的人。送出的時刻、走的路與送不到的
   原因只由伺服器排程寫（operating-reminders.service.ts），工作台送來的一律沿用資料庫那一份。
   預計走哪條路（channel）也由這裡算：被提醒的人已連結 LINE 而且沒封鎖才是 line，否則站內。 */

const REMINDER_CLIENT_STATES = new Set(["pending", "scheduled", "done", "cancelled"])
const REMINDER_SERVER_STATES = new Set(["sent", "failed", "sending"])
const REMINDER_SOURCES = new Set(["journal", "line", "manual", "rhythm"])

async function reminderChannel(workspaceId: string, targetKey: string): Promise<"line" | "site"> {
  const identity = await q().lineIdentity.findFirst({
    where: { workspaceId, actorKey: targetKey, status: "linked", lineUserId: { not: null }, pushEnabled: true },
    select: { id: true },
  })
  return identity ? "line" : "site"
}

async function applyReminder(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("reminders", change.id)
  const existing = await q().operatingReminder.findFirst({ where: { id, workspaceId: ctx.workspaceId } })
  if (change.op === "delete") {
    if (!existing) return
    if (existing.setByKey !== ctx.actorKey) throw new ForbiddenChangeError("只有設這個提醒的人能刪除；被提醒的人可以取消。")
    await q().operatingReminder.deleteMany({ where: { id, workspaceId: ctx.workspaceId } })
    return
  }
  const row = (change.after ?? {}) as Record<string, unknown>
  const targetKey = existing?.targetKey ?? (str(row.who) ?? "").slice(0, 40)
  const setByKey = existing?.setByKey ?? (str(row.by) ?? "").slice(0, 40)
  if (!existing) {
    if (setByKey !== ctx.actorKey) throw new ForbiddenChangeError("提醒只能用自己的名義設。")
    if (!ctx.actors.has(targetKey)) throw new ForbiddenChangeError("只能提醒公司裡的人；提醒不會推進任何群組。")
  } else if (ctx.actorKey !== existing.targetKey && ctx.actorKey !== existing.setByKey) {
    throw new ForbiddenChangeError("只有設的人與被提醒的人能改這個提醒。")
  }
  if (existing && (str(row.who) ?? existing.targetKey) !== existing.targetKey) throw new ForbiddenChangeError("提醒誰設定後就不能改；要提醒別人請另設一個。")

  const text = (str(row.text) ?? "").trim().slice(0, 200)
  if (!text) throw new Error(`reminder ${change.id} has no text`)
  const asked = String(row.st ?? "pending")
  let status: string
  if (REMINDER_SERVER_STATES.has(asked)) {
    // 送出結果只由伺服器排程寫：工作台帶回來的副本只能和資料庫一樣。
    if (!existing || existing.status !== asked) throw new ForbiddenChangeError("送出結果只由伺服器記錄。")
    status = existing.status
  } else if (REMINDER_CLIENT_STATES.has(asked)) status = asked
  else throw new Error(`reminder ${change.id} has an unknown state`)
  const remindAt = toInstant(row.at)
  if (status === "scheduled" && !remindAt) throw new Error(`reminder ${change.id} is scheduled without a time`)
  const timeChanged = (existing?.remindAt?.getTime() ?? null) !== (remindAt?.getTime() ?? null)
  const src = (row.src && typeof row.src === "object" && !Array.isArray(row.src) ? row.src : {}) as Record<string, unknown>
  const sourceKind = REMINDER_SOURCES.has(String(src.kind)) ? String(src.kind) : "manual"

  const data = {
    workspaceId: ctx.workspaceId,
    workbenchRef: change.id,
    targetKey,
    setByKey,
    text,
    remindAt,
    status,
    guess: (str(row.guess) ?? "").slice(0, 80) || null,
    // 來源只在建立時收一次；不存 LINE 原話，只存一行說明與跳回去的參照。
    sourceKind: existing?.sourceKind ?? sourceKind,
    sourceLabel: existing ? existing.sourceLabel : (str(src.label) ?? "").slice(0, 120) || null,
    sourceRef: existing ? existing.sourceRef : (str(src.ref) ?? "").slice(0, 120) || null,
    taskRef: (str(row.task) ?? "").slice(0, 80) || null,
    channel: await reminderChannel(ctx.workspaceId, targetKey),
    // 改了時間又排定＝重新送一次：清掉上一次的送出結果。其餘沿用資料庫那一份。
    deliveredAt: status === "scheduled" && timeChanged ? null : (existing?.deliveredAt ?? null),
    deliveredVia: status === "scheduled" && timeChanged ? null : (existing?.deliveredVia ?? null),
    failReason: status === "scheduled" && timeChanged ? null : (existing?.failReason ?? null),
    snoozed: Math.max(existing?.snoozed ?? 0, Math.min(99, Math.max(0, Math.round(Number(row.snoozed) || 0)))),
    // 站內通知的已讀：只有被提醒的本人能寫；設的人送來的副本沿用資料庫那一份。
    seenAt: ctx.actorKey === targetKey ? (toInstant(row.seenAt) ?? existing?.seenAt ?? null) : (existing?.seenAt ?? null),
    // linePushDay／linePushes 只由排程寫，這裡不帶（upsert 的 update 不會動到）。
  }
  await q().operatingReminder.upsert({ where: { id }, create: { id, ...data }, update: data })
}

/* ── 合約金流 ──────────────────────────────────────────────────────────
   合約與期款決定推演與兩顆燈：改一筆金額就改變「還能活幾個月」的答案，
   所以這四支全部限負責人，並在 HIGH_RISK_COLLECTIONS 裡提高稽核層級。   */

async function applyContract(change: RowChange, ctx: ApplyContext): Promise<void> {
  if (ctx.actorKey !== OWNER_ACTOR) throw new ForbiddenChangeError("合約只有負責人可以建立或修改。")
  const id = rowUuid("contracts", change.id)
  if (change.op === "delete") {
    await q().operatingContract.deleteMany({ where: { id, workspaceId: ctx.workspaceId } })
    return
  }
  const row = (change.after ?? {}) as Record<string, unknown>
  const projectRef = str(row.p)
  if (!projectRef) throw new Error("contract requires a project ref")
  const projectId = rowUuid("projects", projectRef)
  const project = await q().project.findFirst({ where: { id: projectId, workspaceId: ctx.workspaceId }, select: { id: true } })
  if (!project) throw new Error(`contract ${change.id} references a project that is not saved yet`)
  const data = {
    workspaceId: ctx.workspaceId,
    workbenchRef: change.id,
    projectId,
    title: str(row.title),
    totalAmount: toAmount(row.total),
    paymentTermsDays: Math.max(0, toAmount(row.termsDays) || 30),
    clauseRef: str(row.clause),
    signedOn: toDateOnly(row.signedOn),
    status: str(row.st) ?? "active",
  }
  await q().operatingContract.upsert({ where: { id }, create: { id, ...data }, update: data })
}

async function applyContractTerm(change: RowChange, ctx: ApplyContext): Promise<void> {
  if (ctx.actorKey !== OWNER_ACTOR) throw new ForbiddenChangeError("期款只有負責人可以建立或修改。")
  const id = rowUuid("terms", change.id)
  if (change.op === "delete") {
    await q().operatingContractTerm.deleteMany({ where: { id, workspaceId: ctx.workspaceId } })
    return
  }
  const row = (change.after ?? {}) as Record<string, unknown>
  const contractRef = str(row.c)
  if (!contractRef) throw new Error("term requires a contract ref")
  const contract = await q().operatingContract.findFirst({
    where: { id: rowUuid("contracts", contractRef), workspaceId: ctx.workspaceId },
    select: { id: true },
  })
  if (!contract) throw new Error(`contract ${contractRef} is not persisted yet`)
  const expectedOn = toDateOnly(row.expectedOn)
  if (!expectedOn) throw new Error("term requires expectedOn")
  const settledOn = toDateOnly(row.settledOn)
  // status 由日期推導，不另外信任前端送來的字串：存了兩份就會出現
  // 「已收但沒有實際收款日」這種對不起來的列。
  const status = settledOn ? "settled" : row.writtenOff ? "written_off" : toDateOnly(row.invoicedOn) ? "invoiced" : "pending"
  const pct = row.pct === null || row.pct === undefined || row.pct === "" ? null : toAmount(row.pct)
  const data = {
    workspaceId: ctx.workspaceId,
    workbenchRef: change.id,
    contractId: contract.id,
    seq: Math.max(1, toAmount(row.seq) || 1),
    label: str(row.label) ?? "（未命名期款）",
    amount: toAmount(row.amount),
    pctOfTotal: pct,
    triggerKind: str(row.trigger) ?? "date",
    milestoneRef: str(row.ms),
    expectedOn,
    invoicedOn: toDateOnly(row.invoicedOn),
    settledOn,
    status,
    txnRef: str(row.txn),
    dunning: await termDunning(id, row.dunning, ctx),
  }
  await q().operatingContractTerm.upsert({ where: { id }, create: { id, ...data }, update: data })
}

/**
 * 期款的催款紀錄（新版介面 F-22，第 15 輪）：只追加。
 * 既有的每一筆要原樣留著；新的一筆只收 { at, by, text }，by 由伺服器蓋成送出命令的席位，文字 200 字內。
 */
async function termDunning(id: string, next: unknown, ctx: ApplyContext): Promise<Prisma.InputJsonValue> {
  const existing = await q().operatingContractTerm.findUnique({ where: { id }, select: { dunning: true } })
  const before = Array.isArray(existing?.dunning) ? (existing!.dunning as unknown[]) : []
  if (next === undefined) return before as Prisma.InputJsonValue
  const list = Array.isArray(next) ? next : []
  const added = appendedOnly(before, list)
  if (added === null) throw new ForbiddenChangeError("催款紀錄只能新增，不能修改或刪除。")
  if (added.length > 5) throw new ForbiddenChangeError("一次最多記 5 筆催款。")
  const clean = added.map((raw) => {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
    const text = typeof r.text === "string" ? cleanAuditText(r.text, 200) : ""
    if (!text) throw new ForbiddenChangeError("催款紀錄要寫內容。")
    const at = typeof r.at === "string" && /^\d{4}-\d{2}-\d{2}/.test(r.at) ? r.at.slice(0, 25) : new Date().toISOString()
    return { at, by: ctx.actorKey, text }
  })
  return [...before, ...clean] as Prisma.InputJsonValue
}

/**
 * 完整帳號的樣子（第 34 輪安全修正 B1）：先 NFKC 正規化（全形數字、全形「－」變半形），
 * 任何文字系統的數字（\p{Nd}，含阿拉伯-印度數字）連續 5 個以上，中間每處最多夾 3 個非字母非數字的分隔
 * （空白、/、_、-、–、* 都算）。畫面（finance-confirm.source.js 的 FCF_ACCOUNT_FULL_NUMBER）是同一條。
 */
export const CASH_ACCOUNT_FULL_NUMBER = /\p{Nd}(?:[^\p{L}\p{Nd}]{0,3}\p{Nd}){4,}/u
/**
 * 判定前的整理（第 43 輪 · 第 34 輪複驗 carry）：NFKC → 刪掉 \p{Cf}（零寬空白、零寬連字等格式字元，
 * 畫面上看不到、卻能把數字隔開）→ 中文數字（〇零一…九、壹貳參…玖）換成阿拉伯數字，連串的中文數字也算帳號。
 * 畫面（finance-confirm.source.js 的 fcfAccountDigits）是同一條；scripts/check-finance-confirm.mts 用同一組樣本比對兩邊。
 */
export const CASH_ACCOUNT_CN_DIGITS: Record<string, string> = {
  〇: "0", 零: "0", 一: "1", 壹: "1", 二: "2", 貳: "2", 贰: "2", 三: "3", 參: "3", 叁: "3", 四: "4", 肆: "4",
  五: "5", 伍: "5", 六: "6", 陸: "6", 陆: "6", 七: "7", 柒: "7", 八: "8", 捌: "8", 九: "9", 玖: "9",
}
const CASH_ACCOUNT_CN_DIGIT_RE = new RegExp("[" + Object.keys(CASH_ACCOUNT_CN_DIGITS).join("") + "]", "gu")
export const accountDigitsView = (name: string) =>
  String(name ?? "").normalize("NFKC").replace(/\p{Cf}/gu, "").replace(CASH_ACCOUNT_CN_DIGIT_RE, (ch) => CASH_ACCOUNT_CN_DIGITS[ch] ?? ch)
export const isFullAccountNumber = (name: string) => CASH_ACCOUNT_FULL_NUMBER.test(accountDigitsView(name))
const CASH_ACCOUNT_KINDS = new Set(["bank", "cash"])

/**
 * 確認層同一把鑰匙（工作區、文件類型、對象、對象人、期間）上的動作排隊（第 34 輪安全修正 B2）：
 * 交易內的 advisory lock，交易結束自動放開；不需要 migration。確認、退回、作廢、上傳定稿都先拿這把鎖，
 * 並行的兩個確認就不會各自以為「之前沒有確認值」而留下兩筆有效值。
 */
export async function lockConfirmationKey(client: Prisma.TransactionClient, key: { workspaceId: string; kind: string; subjectRef: string; seatKey: string | null; itemRef?: string | null; period: string }) {
  // 驗收單的里程碑（item_ref，第 43 輪 · Owner #67）也是鑰匙的一部分；其他類型沒有細項，鎖的字串和第 34 輪一樣
  const k = [key.workspaceId, key.kind, key.subjectRef, key.seatKey ?? "", key.period, ...(key.itemRef ? [key.itemRef] : [])].join(":")
  await client.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${k}))::text AS locked`
}

async function applyCashAccount(change: RowChange, ctx: ApplyContext): Promise<void> {
  if (ctx.actorKey !== OWNER_ACTOR) throw new ForbiddenChangeError("現金帳戶只有負責人看得到，也只有負責人改得動。")
  const id = rowUuid("accounts", change.id)
  if (change.op === "delete") {
    await q().operatingCashAccount.deleteMany({ where: { id, workspaceId: ctx.workspaceId } })
    return
  }
  const row = (change.after ?? {}) as Record<string, unknown>
  const openingAsOf = toDateOnly(row.asOf)
  if (!openingAsOf) throw new Error("cash account requires an opening date")
  // F-23（第 34 輪 · preflight B5）：帳戶只存名稱與末四碼，不存完整帳號。
  // 名稱裡連續 5 個以上數字（含中間夾空白或 -）就當成完整帳號拒收；末四碼寫成「****1234」。
  // 存進去的名稱也先刪掉格式字元（零寬字元不進 DB）
  const accountName = (str(row.name) ?? "（未命名帳戶）").normalize("NFKC").replace(/\p{Cf}/gu, "").trim() || "（未命名帳戶）"
  if (isFullAccountNumber(accountName)) throw new ForbiddenChangeError("帳戶只記名稱與末四碼（例如「玉山 活存 ****1234」），不要存完整帳號。")
  if (accountName.length > 60) throw new ForbiddenChangeError("帳戶名稱太長（60 字內）。")
  const accountKind = str(row.kind) ?? "bank"
  if (!CASH_ACCOUNT_KINDS.has(accountKind)) throw new ForbiddenChangeError("帳戶種類只有銀行或現金。")
  const data = {
    workspaceId: ctx.workspaceId,
    workbenchRef: change.id,
    name: accountName,
    kind: accountKind,
    openingBalance: toAmount(row.opening),
    openingAsOf,
  }
  await q().operatingCashAccount.upsert({ where: { id }, create: { id, ...data }, update: data })
}

async function applyCashAssumption(change: RowChange, ctx: ApplyContext): Promise<void> {
  if (ctx.actorKey !== OWNER_ACTOR) throw new ForbiddenChangeError("支出假設與燈號門檻只有負責人可以改。")
  // 一個工作區一列，不刪：刪掉會讓燈號無聲退回預設值而不是「尚未設定」。
  if (change.op === "delete") return
  const row = (change.after ?? {}) as Record<string, unknown>
  const pct = (v: unknown, fallback: number) => {
    const n = v === null || v === undefined || v === "" ? NaN : Number(v)
    return Number.isFinite(n) ? Math.round(n * 100) : fallback
  }
  const int = (v: unknown, fallback: number) => {
    const n = v === null || v === undefined || v === "" ? NaN : Number(v)
    return Number.isFinite(n) ? Math.round(n) : fallback
  }
  const data = {
    monthlyBurn: Math.max(0, int(row.monthlyBurn, 0)),
    runwayGreenMonths: int(row.runwayGreen, 6),
    runwayAmberMonths: int(row.runwayAmber, 3),
    coverageGreenPct: pct(row.coverageGreen, 120),
    coverageAmberPct: pct(row.coverageAmber, 80),
    overdueAmberDays: int(row.overdueAmber, 14),
    overdueRedDays: int(row.overdueRed, 30),
    probChallengeablePct: pct(row.probCHALLENGEABLE, 20),
    probProposedPct: pct(row.probPROPOSED, 50),
  }
  // F-23（第 34 輪）：門檻右側可就地改，伺服器再擋一次不合理的組合（綠要比黃嚴、天數與機率在範圍內）。
  if (data.monthlyBurn > 1_000_000_000) throw new ForbiddenChangeError("每月支出估值太大。")
  if (data.runwayAmberMonths < 0 || data.runwayGreenMonths > 60 || data.runwayGreenMonths < data.runwayAmberMonths) {
    throw new ForbiddenChangeError("帳戶燈門檻：綠要大於等於黃，0～60 個月。")
  }
  if (data.coverageAmberPct < 0 || data.coverageGreenPct > 1000 || data.coverageGreenPct < data.coverageAmberPct) {
    throw new ForbiddenChangeError("期款燈門檻：綠要大於等於黃，0～10 倍。")
  }
  if (data.overdueAmberDays < 1 || data.overdueRedDays > 365 || data.overdueRedDays < data.overdueAmberDays) {
    throw new ForbiddenChangeError("逾期門檻：紅要大於等於黃，1～365 天。")
  }
  if ([data.probChallengeablePct, data.probProposedPct].some((v) => v < 0 || v > 100)) {
    throw new ForbiddenChangeError("可能案機率要在 0～100% 之間。")
  }
  await q().operatingCashAssumption.upsert({
    where: { workspaceId: ctx.workspaceId },
    create: { workspaceId: ctx.workspaceId, ...data },
    update: data,
  })
}

/* ------------------------------------------------------------------ */
/* PLN-075 S2：專案工作區五大資源                                       */
/* ------------------------------------------------------------------ */

/**
 * 專案必須先存下來。
 *
 * 與 applyIssue／applyPhase 同一條規則：缺專案就讓這一筆被拒，
 * 而不是造一個空殼專案出來 —— 空殼專案會出現在清單裡，而且沒有人記得它為什麼存在。
 */
async function requireSavedProject(ref: string | null, what: string, rowId: string): Promise<string> {
  if (!ref) throw new Error(`${what} ${rowId} has no project`)
  const projectId = rowUuid("projects", ref)
  const exists = await q().project.findUnique({ where: { id: projectId }, select: { id: true } })
  if (!exists) throw new Error(`${what} ${rowId} references a project that is not saved yet`)
  return projectId
}

const FOLDER_KINDS = [
  "ROOT", "INBOX", "GENERIC", "PROPOSAL", "CONTRACT", "MILESTONE", "MEETING",
  "SHARED", "INTERNAL", "REVISION", "MATERIAL", "FINANCE", "CHAT_DROP", "LINE_DROP",
] as const
type FolderKind = (typeof FOLDER_KINDS)[number]

function toFolderKind(value: unknown): FolderKind {
  const upper = typeof value === "string" ? value.toUpperCase() : ""
  return (FOLDER_KINDS as readonly string[]).includes(upper) ? (upper as FolderKind) : "GENERIC"
}

const FOLDER_VISIBILITIES = ["CLIENT_VISIBLE", "INTERNAL_ONLY", "RESTRICTED_NO_INDEX"] as const
type FolderVisibility = (typeof FOLDER_VISIBILITIES)[number]

/**
 * 對客戶一律 deny-by-default：看不懂的值退回 INTERNAL_ONLY，不是 CLIENT_VISIBLE。
 *
 * CONTRACT 與 INTERNAL 兩種資料夾永遠不可能對客戶可見，而那條規則在這裡強制，
 * 不是在介面上用停用的選項暗示 —— 介面擋得住滑鼠，擋不住重送一次請求。
 */
function toFolderVisibility(value: unknown, kind: FolderKind): FolderVisibility {
  const upper = typeof value === "string" ? value.toUpperCase() : ""
  const parsed = (FOLDER_VISIBILITIES as readonly string[]).includes(upper)
    ? (upper as FolderVisibility)
    : "INTERNAL_ONLY"
  if (parsed === "CLIENT_VISIBLE" && (kind === "CONTRACT" || kind === "INTERNAL")) return "INTERNAL_ONLY"
  return parsed
}

const FOLDER_VISIBILITY_RANK: Record<FolderVisibility, number> = {
  CLIENT_VISIBLE: 0,
  INTERNAL_ONLY: 1,
  RESTRICTED_NO_INDEX: 2,
}

/** 兩者取較嚴的那一級。上層沒有（根）時原樣回傳。 */
function stricterVisibility(own: FolderVisibility, parent: FolderVisibility | null | undefined): FolderVisibility {
  if (!parent) return own
  return FOLDER_VISIBILITY_RANK[parent] > FOLDER_VISIBILITY_RANK[own] ? parent : own
}

/** 同層唯一性比對用的名字：NFC ＋ 去頭尾空白 ＋ 小寫。顯示一律用原字串。 */
function normalizeFolderName(name: string): string {
  return name.normalize("NFC").trim().toLowerCase()
}

/**
 * 資料夾樹的一列。
 *
 * 刪除一律軟刪：資料夾被里程碑交付夾（ProjectMilestone.folderId）或會議
 * （Occasion.folderId）引用過，硬刪會讓那一頭指向空白。
 *
 * 搬移時子孫的 path／depth 在同一個處理器裡以一條子樹 UPDATE 重寫（見函式結尾）。
 */
async function applyProjectFolder(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = resolveWorkbenchRowId("folders", change.id)
  const before = await q().projectFolder.findUnique({ where: { id } })
  if (before && before.workspaceId !== ctx.workspaceId) throw new ForbiddenChangeError("這個資料夾不屬於目前的工作區。")
  const beforeAccess = before ? await projectAccess(ctx, before.projectId) : null

  if (change.op === "delete") {
    if (before && !isOwnerActor(ctx)) {
      if (before.isSystem) throw new ForbiddenChangeError("系統資料夾不能刪除。")
      assertFolderWritable(ctx, before.space, before.createdByProfileId, beforeAccess!)
      // 26k · Owner #86：刪掉還有檔的財務類資料夾＝夾內（含子資料夾，安全驗證 B2）檔案失去財務標記，只有帶領人能做（與拿掉標記同一條）
      if (!beforeAccess!.lead && (await isFinanceFolderRow(before.id)) && (await subtreeLiveAssetCount(before.projectId, before.path))) {
        throw new ForbiddenChangeError("財務類資料夾裡還有檔案；先把檔案搬走，或請負責人處理。")
      }
    }
    // 安全複驗 SEC2-T4：財務類資料夾連同整棵子樹一起軟刪，不留下「上層財務夾已刪、底下一般夾還活著」的狀態
    // （那種子夾在只看沒刪的列的地方會被當成一般夾）。還原時同一個刪除者、30 天內的子樹一起回來。
    if (before && (await isFinanceFolderRow(before.id))) {
      await q().projectFolder.updateMany({
        where: { workspaceId: ctx.workspaceId, projectId: before.projectId, path: { startsWith: before.path }, id: { not: id }, deletedAt: null },
        data: { deletedAt: new Date() },
      })
    }
    await q().projectFolder.updateMany({
      where: { id, workspaceId: ctx.workspaceId },
      data: { deletedAt: new Date() },
    })
    return
  }

  const row = (change.after ?? {}) as Record<string, unknown>
  const projectId = await requireSavedProject(str(row.projectId), "folder", change.id)

  const parentRef = str(row.parentId)
  const parentId = parentRef ? resolveWorkbenchRowId("folders", parentRef) : null
  const parent = parentId
    ? await q().projectFolder.findUnique({
        where: { id: parentId },
        select: { path: true, depth: true, visibility: true, projectId: true },
      })
    : null
  if (parentRef && !parent) throw new Error(`folder ${change.id} references a parent that is not saved yet`)
  if (parent && parent.projectId !== projectId) {
    throw new ForbiddenChangeError("上層資料夾不屬於這個專案。")
  }

  const existing = before
  // 搬進自己的子樹會讓整棵樹斷成一個環：路徑互相包含，沒有一列走得回根。
  if (existing && parent && parent.path.startsWith(existing.path)) {
    throw new ForbiddenChangeError("不能把資料夾搬進它自己底下。")
  }

  const kind = toFolderKind(row.kind)
  const name = str(row.name) ?? "（未命名資料夾）"
  const authorKey = str(row.author)

  // 每個專案恰好一個 ROOT、一個 INBOX。上傳路徑的 ensureProjectRootAndInbox() 也會建
  // 這兩列，兩條路撞在一起時收件匣會變成「其中一個收件匣」，所有落點邏輯跟著失真。
  if (kind === "ROOT" || kind === "INBOX") {
    const twin = await q().projectFolder.findFirst({
      where: { projectId, kind, deletedAt: null, id: { not: id } },
      select: { id: true },
    })
    if (twin) throw new ForbiddenChangeError("這個專案已經有專案硬碟了，請重新整理後再試。")
  }

  const data = {
    projectId,
    workspaceId: ctx.workspaceId,
    workbenchRef: change.id,
    parentId,
    kind,
    // 子資料夾不能比上層更寬。介面本來就不會送出這種值；這裡是為了重送與併發時
    // 仍然成立 —— 而且是收緊，不是拒絕：對客戶一律 deny-by-default。
    visibility: stricterVisibility(toFolderVisibility(row.visibility, kind), parent?.visibility),
    name,
    nameNormalized: normalizeFolderName(name),
    // 路徑由伺服器算，不採用前端送來的值：路徑錯了，整棵子樹的查詢都會錯。
    path: `${parent ? parent.path : "/"}${id}/`,
    depth: parent ? parent.depth + 1 : 0,
    sortOrder: Number.isFinite(Number(row.sortOrder)) ? Math.trunc(Number(row.sortOrder)) : 0,
    // ROOT 與 INBOX 永遠是系統資料夾，無論前端怎麼送。
    isSystem: row.isSystem === true || kind === "ROOT" || kind === "INBOX",
    space: str(row.space) === "personal" ? "personal" : "team",
    // 第 26l 輪：既有資料夾的建立者沿用資料庫值（私人資料夾的「本人」靠它判斷，不能被改成別人）
    createdByProfileId: before ? before.createdByProfileId : (authorKey ? ctx.actors.get(authorKey) : undefined) ?? null,
    note: str(row.note),
    // 重新出現在工作台的 store 裡＝使用者把它救回來了。
    deletedAt: null,
  }

  await guardRevive("ProjectFolder", before, id, ctx)
  if (!isOwnerActor(ctx)) {
    const sameAsBefore = unchanged(before, {
      projectId: data.projectId, parentId: data.parentId, kind: data.kind, visibility: data.visibility, name: data.name,
      sortOrder: data.sortOrder, isSystem: data.isSystem, space: data.space, note: data.note, deletedAt: null,
    })
    if (!sameAsBefore) {
      const access = await projectAccess(ctx, projectId)
      // 新建的列作者就是送出的人；既有的列看原本的作者。
      const authorId = before ? before.createdByProfileId : actorProfileId(ctx)
      if (before) assertFolderWritable(ctx, before.space, before.createdByProfileId, beforeAccess!)
      assertFolderWritable(ctx, data.space, authorId, access)
      if (!before && data.createdByProfileId && data.createdByProfileId !== actorProfileId(ctx)) {
        throw new ForbiddenChangeError("資料夾只能用自己的名義建立。")
      }
      // 客戶看得到的資料夾是對外的出口（Client Portal），只有專案負責人能開。
      if (data.visibility === "CLIENT_VISIBLE" && before?.visibility !== "CLIENT_VISIBLE" && !access.lead) {
        throw new ForbiddenChangeError("只有專案負責人可以把資料夾設成客戶可見。")
      }
      // 財務類資料夾（26k · Owner #86）：拿掉財務標記（用途改出合約／專案財務、或搬出財務類資料夾）等於把報價、合約、
      // 預算開給「檢視」成員，只有負責人與帶領人能做；標成財務類（收緊）照一般整理權限。
      if (before && !access.lead && (await isFinanceFolderRow(before.id)) && !(isFinanceFolderKind(data.kind) || (!!data.parentId && (await isFinanceFolderRow(data.parentId))))) {
        throw new ForbiddenChangeError("財務類資料夾（合約、專案財務）的標記只有負責人與帶領人能拿掉。")
      }
    }
  }

  await q().projectFolder.upsert({ where: { id }, create: { id, ...data }, update: data })

  // 搬移：子孫的 path／depth 用一條 SQL 一起重寫（與 project-drive.service 的
  // moveProjectFolder 同一個做法）。逐列更新會在半途被任何一個錯誤切成「一半在新前綴、
  // 一半在舊前綴」—— 樹看起來是對的（介面讀 parentId），只有以前綴做的子樹查詢會算錯。
  if (existing && existing.path !== data.path) {
    await q().$executeRaw(Prisma.sql`
      UPDATE project_folders
         SET path = ${data.path} || substr(path, ${existing.path.length + 1}::int),
             depth = depth + ${data.depth - existing.depth}::int,
             updated_at = now()
       WHERE project_id = ${projectId}::uuid
         AND id <> ${id}::uuid
         AND path LIKE ${existing.path + "%"}
    `)
  }
}

/** 這個資料夾整棵子樹（含自己、含已刪的子夾）裡還在的檔數。路徑是 `/<rootId>/…/<id>/`，子孫都以它開頭。 */
async function subtreeLiveAssetCount(projectId: string, path: string): Promise<number> {
  const folders = await q().projectFolder.findMany({ where: { projectId, path: { startsWith: path } }, select: { id: true } })
  if (!folders.length) return 0
  return q().operatingAsset.count({ where: { folderId: { in: folders.map((f) => f.id) }, deletedAt: null } })
}

/** 這個資料夾（含已刪的上層夾）是不是財務類：唯一的判斷函式 financeProjectFolderSet，在命令的交易裡讀（26k · SEC2）。 */
async function isFinanceFolderRow(folderId: string): Promise<boolean> {
  return (await financeProjectFolderSet([folderId], q())).has(folderId)
}

/** 個人空間的資料夾只有作者能動；團隊空間要參與這個專案（專案負責人或有負責的工作）。 */
function assertFolderWritable(ctx: ApplyContext, space: string, authorId: string | null, access: ProjectAccess): void {
  if (isOwnerActor(ctx)) return
  if (!access.inWorkspace) throw new ForbiddenChangeError("這個專案不屬於目前的工作區。")
  if (space === "personal") {
    if (authorId !== actorProfileId(ctx)) throw new ForbiddenChangeError("個人空間的資料夾只有建立的人可以修改。")
    return
  }
  if (!access.participant) throw new ForbiddenChangeError("只有參與這個專案的人可以整理專案硬碟。")
}

const CYCLE_STATUSES = ["PLANNED", "ACTIVE", "ACCEPTED", "CLOSED", "CANCELLED"] as const
type CycleStatus = (typeof CYCLE_STATUSES)[number]

function toCycleStatus(value: unknown): CycleStatus {
  const upper = typeof value === "string" ? value.toUpperCase() : ""
  return (CYCLE_STATUSES as readonly string[]).includes(upper) ? (upper as CycleStatus) : "PLANNED"
}

/**
 * 「期」的一列。
 *
 * 刪除（第 40 輪 #57 起）是軟刪，30 天內可還原。階段的 phase_cycle_id 仍指著那一期，
 * 但讀取端（store 的 cycleRefById）只認在用的期，所以畫面上與硬刪時一樣是「沒有期」；
 * 期數的唯一鍵在 DB 層只約束在用的列，刪掉的期不佔期數。
 */
async function applyPhaseCycle(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("phaseCycles", change.id)
  const existing = await q().projectPhaseCycle.findUnique({ where: { id } })
  if (existing && existing.workspaceId !== ctx.workspaceId) throw new ForbiddenChangeError("這一期不屬於目前的工作區。")
  // 期連著合約與預算，只有專案負責人與負責人（yz）能動。
  const CYCLE_FORBIDDEN = "期的範圍、預算與狀態只有專案負責人可以調整。"
  const existingLead = existing ? (await projectAccess(ctx, existing.projectId)).lead : true

  if (change.op === "delete") {
    if (existing && !existingLead) throw new ForbiddenChangeError(CYCLE_FORBIDDEN)
    await q().projectPhaseCycle.deleteMany({ where: { id } })
    return
  }

  const row = (change.after ?? {}) as Record<string, unknown>
  const projectId = await requireSavedProject(str(row.projectId), "phase cycle", change.id)
  const access = await projectAccess(ctx, projectId)
  if (!access.inWorkspace) throw new ForbiddenChangeError("這個專案不屬於目前的工作區。")

  const ordinal = Math.trunc(Number(row.ordinal))
  // 期數是它的身分（@@unique([projectId, ordinal])）。猜一個會把兩期併成一期。
  if (!Number.isFinite(ordinal) || ordinal < 1) {
    throw new Error(`phase cycle ${change.id} has no usable ordinal`)
  }

  const contractRef = str(row.contractId)
  let contractId: string | null = null
  if (contractRef) {
    contractId = rowUuid("contracts", contractRef)
    const contract = await q().operatingContract.findUnique({ where: { id: contractId }, select: { id: true } })
    if (!contract) throw new Error(`phase cycle ${change.id} references a contract that is not saved yet`)
  }

  const budget = Number(row.budget)
  const data = {
    projectId,
    workspaceId: ctx.workspaceId,
    workbenchRef: change.id,
    ordinal,
    title: str(row.title),
    contractId,
    // 可空：「還沒編預算」與「預算是 0」不是同一件事，所以空值不折成 0。
    budgetAmount: Number.isFinite(budget) ? Math.trunc(budget) : null,
    startOn: toDateOnly(row.startOn),
    endOn: toDateOnly(row.endOn),
    status: toCycleStatus(row.status),
    note: str(row.note),
    deletedAt: null,
  }

  if (!access.lead || !existingLead) {
    // 26h 安全修正 B1：期的預算「檢視」與沒參與的成員在 store 看不到——帶了預算（猜對猜錯）一律拒；
    // 沒帶的列（畫面順手帶上的）用現值蓋掉再比，不會因為「資料庫有預算、列裡沒有」被拒而透露有沒有編預算。
    // 這條路徑只 return 或拒絕，請求的預算不會寫進去。
    // 看得到金額的參與者（編輯）照舊整列比：他們改預算會被拒（D19）。
    const seesBudget = access.participant && (!existing || existing.projectId === projectId)
    // 看不到預算的人，畫面上的期本來就沒有 budget；帶了就是自己拼的列——不管值對不對一律拒（結果不取決於值）
    if (!seesBudget && "budget" in row) throw new ForbiddenChangeError(CYCLE_FORBIDDEN)
    if (unchanged(existing, seesBudget ? data : withExisting(data, existing, ["budgetAmount"]))) return
    throw new ForbiddenChangeError(CYCLE_FORBIDDEN)
  }
  // 期是 soft-delete 的一般表：讀取已排除已刪的列，重建由 soft-delete 的 beforeRevive 守；這裡與其他處理器同一條寫法。
  await guardRevive("ProjectPhaseCycle", existing, id, ctx)

  await q().projectPhaseCycle.upsert({ where: { id }, create: { id, ...data }, update: data })
}

const CHANNEL_KINDS = ["MAIN", "TOPIC", "LINE_MIRROR", "CLIENT"] as const
type ChannelKind = (typeof CHANNEL_KINDS)[number]

function toChannelKind(value: unknown): ChannelKind {
  const upper = typeof value === "string" ? value.toUpperCase() : ""
  return (CHANNEL_KINDS as readonly string[]).includes(upper) ? (upper as ChannelKind) : "TOPIC"
}

const CHAT_ORIGINS = ["APP", "LINE", "LINE_IMPORT", "SYSTEM"] as const
type ChatOrigin = (typeof CHAT_ORIGINS)[number]

function toChatOrigin(value: unknown): ChatOrigin {
  const upper = typeof value === "string" ? value.toUpperCase() : ""
  return (CHAT_ORIGINS as readonly string[]).includes(upper) ? (upper as ChatOrigin) : "APP"
}

/**
 * 聊天室頻道。
 *
 * 刪除是軟刪：頻道的訊息是 ON DELETE CASCADE，硬刪會連同整段對話一起消失，
 * 而對話是「專案發生了什麼」的主要證據。
 */
async function applyChatChannel(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("chatChannels", change.id)
  const existing = await q().projectChatChannel.findUnique({
    where: { id },
    select: { workspaceId: true, projectId: true, kind: true, name: true, topic: true, isReadOnly: true, isArchived: true, sortOrder: true, dropFolderId: true, createdByProfileId: true, deletedAt: true },
  })
  if (existing && existing.workspaceId !== ctx.workspaceId) throw new ForbiddenChangeError("這個頻道不屬於目前的工作區。")

  if (change.op === "delete") {
    // 刪頻道（安全線 H1）：負責人，或建立這個頻道的人；主頻道只有負責人能刪（畫面本來就不給刪主頻道）。
    if (existing && !isOwnerActor(ctx)) {
      if (existing.kind === "MAIN" || !existing.createdByProfileId || existing.createdByProfileId !== actorProfileId(ctx)) {
        throw new ForbiddenChangeError("只有負責人或建立這個頻道的人能刪除它。")
      }
    }
    await q().projectChatChannel.updateMany({
      where: { id, workspaceId: ctx.workspaceId },
      // 第 40 輪（#57）：刪除只寫 deletedAt（讀取已排除），不再順手設 isArchived——30 天內還原時，
      // 頻道回到刪除前的封存狀態，而不是被刪除動作改成「已封存」。
      data: { deletedAt: new Date() },
    })
    return
  }

  const row = (change.after ?? {}) as Record<string, unknown>
  const projectId = await requireSavedProject(str(row.projectId), "chat channel", change.id)

  const kind = toChannelKind(row.kind)
  const dropRef = str(row.dropFolderId)
  const authorKey = str(row.author)

  const data = {
    projectId,
    workspaceId: ctx.workspaceId,
    workbenchRef: change.id,
    kind,
    name: str(row.name) ?? "（未命名頻道）",
    topic: str(row.topic),
    // LINE 鏡射一律唯讀：站內不回傳訊息到 LINE（OD-H 本階段不接 LINE）。
    isReadOnly: kind === "LINE_MIRROR" ? true : row.readOnly === true,
    isArchived: row.archived === true,
    sortOrder: Number.isFinite(Number(row.sortOrder)) ? Math.trunc(Number(row.sortOrder)) : 0,
    dropFolderId: await savedFolderIdOrNull(dropRef, ctx.workspaceId),
    createdByProfileId: (authorKey ? ctx.actors.get(authorKey) : undefined) ?? null,
    deletedAt: null,
  }
  await guardRevive("ProjectChatChannel", existing, id, ctx)

  // 頻道的建立與修改（安全線 H1 B5）：非負責人
  //   - 新建：只能用自己的名義；
  //   - 既有：建立者不能改（送來不同的 author 就拒，防止「先把作者改成自己再刪」）；種類與所屬專案不能改；
  //     只有建立者能改名稱、說明、封存、排序；別人的頻道原樣送回（畫面順手帶上）照舊放行、不寫。
  if (!isOwnerActor(ctx)) {
    if (!existing) {
      if (!data.createdByProfileId || data.createdByProfileId !== actorProfileId(ctx)) throw new ForbiddenChangeError("頻道只能用自己的名義建立。")
      // 第 42 輪（H1 後收緊）：負責人設成「檢視」的成員不能在那個專案建頻道（建頻道＝整理專案）。
      if (!(await projectAccess(ctx, projectId)).participant) throw new ForbiddenChangeError("你在這個專案只能檢視，不能建頻道。")
    } else {
      // 送來的作者對得到人、又跟資料庫的建立者不同＝想改建立者：一律拒（送空值或對不到人的就沿用資料庫的值）。
      if (data.createdByProfileId && data.createdByProfileId !== existing.createdByProfileId) throw new ForbiddenChangeError("頻道的建立者不能改。")
      data.createdByProfileId = existing.createdByProfileId
      const asSent = { projectId: data.projectId, kind: data.kind, name: data.name, topic: data.topic, isReadOnly: data.isReadOnly, isArchived: data.isArchived, sortOrder: data.sortOrder, dropFolderId: data.dropFolderId }
      const creator = !!existing.createdByProfileId && existing.createdByProfileId === actorProfileId(ctx)
      if (!creator) {
        if (!existing.deletedAt && unchanged(existing, asSent)) return
        throw new ForbiddenChangeError("只有負責人或建立這個頻道的人能修改它。")
      }
      if (data.kind !== existing.kind || data.projectId !== existing.projectId) throw new ForbiddenChangeError("頻道的種類與所屬專案不能改。")
      // 主頻道不能封存（畫面寫「主頻道（不能封存）」）；只有負責人能動主頻道的封存。
      if (existing.kind === "MAIN" && data.isArchived && !existing.isArchived) throw new ForbiddenChangeError("主頻道不能封存。")
    }
  }
  // 一個專案只有一個主頻道（第 42 輪，所有人都一樣）：已經有一個沒刪除的主頻道，就不能再建或改成主頻道。
  if (data.kind === "MAIN" && (!existing || existing.kind !== "MAIN" || existing.projectId !== data.projectId || existing.deletedAt)) {
    // 同一個專案同時兩筆「建主頻道」：交易內以專案為鍵上鎖，第二筆等第一筆提交後才檢查（不靠唯一索引，避免既有重複資料讓 migration 失敗）
    await q().$executeRaw`SELECT pg_advisory_xact_lock(${CHAT_MAIN_LOCK_NAMESPACE}::int, hashtext(${data.projectId}))`
    const other = await q().projectChatChannel.findFirst({ where: { projectId: data.projectId, kind: "MAIN", deletedAt: null, NOT: { id } }, select: { id: true } })
    if (other) throw new ForbiddenChangeError("這個專案已經有主頻道了，新的頻道請建成主題頻道。")
  }

  await q().projectChatChannel.upsert({ where: { id }, create: { id, ...data }, update: data })
}

/**
 * 一列一訊息（OD-F）。
 *
 * `projectId` 取自頻道，不取前端送來的值：訊息的授權範圍由頻道決定，
 * 讓客戶端自己宣告專案等於讓它自己宣告授權。
 *
 * 刪除是軟刪（抄 OperatingComment 的理由）：訊息被回覆或被 @ 引用過就不能真的消失，
 * 否則指向它的那一頭會變成空白。
 */
async function applyChatMessage(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("chatMessages", change.id)
  const existing = await q().projectChatMessage.findUnique({ where: { id } })
  // 自己的訊息自己改、自己刪；負責人可以代為處理。別人的訊息只能被「可以整理這個專案」的人標上「已轉成任務」（meta）。
  const mine = isOwnerActor(ctx) || !existing || existing.authorKey === ctx.actorKey

  if (change.op === "delete") {
    if (!mine) throw new ForbiddenChangeError("只能刪除自己的訊息。")
    // delete 沒有 after，所以頻道要先從既有列讀回來 —— 否則計數不會被重算。
    await q().projectChatMessage.updateMany({
      where: { id, workspaceId: ctx.workspaceId },
      data: { deletedAt: new Date() },
    })
    if (existing) await syncChannelCounters(existing.channelId)
    return
  }

  const row = (change.after ?? {}) as Record<string, unknown>
  const channelRef = str(row.channelId)
  if (!channelRef) throw new Error(`chat message ${change.id} has no channel`)
  const channelId = rowUuid("chatChannels", channelRef)
  const channel = await q().projectChatChannel.findUnique({
    where: { id: channelId },
    select: { id: true, projectId: true, isReadOnly: true, deletedAt: true },
  })
  if (!channel) throw new Error(`chat message ${change.id} references a channel that is not saved yet`)
  // 已刪的頻道（30 天內可還原）不收成員的訊息：連同「原樣送回」也不收，否則可以往看不到的頻道裡寫（安全線 H1 B4）。
  if (channel.deletedAt && !isOwnerActor(ctx)) throw new ForbiddenChangeError(RESTORE_NOT_FOUND)
  // 唯讀頻道（LINE 鏡射）只能由匯入／webhook 寫入，不能從站內送訊息進去。
  if (channel.isReadOnly && toChatOrigin(row.origin) === "APP") {
    throw new ForbiddenChangeError("這個頻道是唯讀的鏡射，站內不能往裡面發訊息。")
  }

  // 第 26l 輪：既有訊息的作者沿用資料庫值（自己的訊息改內容時也不能換成別人的名義）
  const authorKey = existing ? existing.authorKey : str(row.w) ?? str(row.author)
  const replyRef = str(row.replyTo)

  const data = {
    channelId,
    projectId: channel.projectId,
    workspaceId: ctx.workspaceId,
    workbenchRef: change.id,
    authorProfileId: existing ? existing.authorProfileId : (authorKey ? ctx.actors.get(authorKey) : undefined) ?? null,
    authorKey,
    authorExternalRef: str(row.externalAuthor),
    authorDisplayName: str(row.authorName),
    origin: toChatOrigin(row.origin),
    externalRef: str(row.externalRef),
    body: str(row.text) ?? "",
    messageType: str(row.type) ?? "text",
    isPlaceholder: row.placeholder === true,
    isHistorical: row.historical === true,
    replyToId: replyRef ? rowUuid("chatMessages", replyRef) : null,
    mentions: toJson(row.mentions, []),
    meta: toJson(row.meta, {}),
    // 真正發生的時刻。工作台沒送時用現在 —— 訊息沒有時間就排不進對話。
    sentAt: toInstant(row.at) ?? new Date(),
    editedAt: toInstant(row.editedAt),
    deletedAt: null,
  }

  await guardRevive("ProjectChatMessage", existing, id, ctx)
  if (!isOwnerActor(ctx)) {
    // 第 26l 輪：新訊息一定要是自己的名義（不收沒有作者的訊息）
    if (!existing && data.authorKey !== ctx.actorKey) {
      throw new ForbiddenChangeError("訊息只能用自己的名義送出。")
    }
    if (!mine) {
      const { meta: _meta, mentions: _mentions, ...content } = data
      if (!unchanged(existing, { ...content, workspaceId: existing!.workspaceId })) throw new ForbiddenChangeError("只能修改自己的訊息。")
      // 第 26f 輪補：@ 提及不准別人改；meta 除了 taskId 其餘鍵不准別人改；狀態紀錄（status）別人一律不准改任何欄位
      // （含 meta.to、reason、assets）。原樣送回（畫面順手帶上）照舊放行。
      if (stableJson(existing!.mentions ?? []) !== stableJson(data.mentions ?? [])) throw new ForbiddenChangeError("只能修改自己的訊息。")
      if (existing!.messageType === "status" && stableJson(existing!.meta ?? {}) !== stableJson(data.meta ?? {})) {
        throw new ForbiddenChangeError("狀態紀錄只有寫下它的人能改。")
      }
      if (stableJson(chatMetaRest(existing!.meta)) !== stableJson(chatMetaRest(data.meta))) {
        throw new ForbiddenChangeError("別人的訊息只能標上已轉成的任務。")
      }
      // 第 26f 輪：別人的訊息只能被標上「已轉成任務」（meta），而轉任務要能整理這個專案（與轉任務前半 applyIssue 的
      // 新增任務同一條）；只能檢視的成員不能改別人訊息的 meta。標上的任務要是同一個專案裡、還在的任務。
      if (!unchanged(existing, { meta: data.meta })) {
        if (!(await projectAccess(ctx, channel.projectId)).participant) {
          throw new ForbiddenChangeError("你在這個專案只能檢視，不能標記別人的訊息。")
        }
        const taskRef = chatTaskRef(data.meta)
        if (taskRef && taskRef !== chatTaskRef(existing!.meta)) {
          const task = await q().projectTask.findFirst({
            where: { id: rowUuid("issues", taskRef), projectId: channel.projectId, deletedAt: null },
            select: { id: true },
          })
          if (!task) throw new ForbiddenChangeError("訊息只能連到同一個專案裡的任務。")
        }
      }
    }
  }

  await q().projectChatMessage.upsert({ where: { id }, create: { id, ...data }, update: data })
  await syncChannelCounters(channelId)
}

/** 訊息 meta 去掉 taskId 之後的其餘鍵（別人只能動 taskId）。null／非物件一律當成空物件。 */
function chatMetaRest(meta: unknown): Record<string, unknown> {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return {}
  const { taskId: _taskId, ...rest } = meta as Record<string, unknown>
  return rest
}

/** 訊息 meta 裡「已轉成的任務」代號（工作台的 ISS-…）；沒有就是 null。 */
function chatTaskRef(meta: unknown): string | null {
  const value = meta && typeof meta === "object" && !Array.isArray(meta) ? (meta as Record<string, unknown>).taskId : null
  return typeof value === "string" && value.trim() ? value.trim() : null
}

/** 頻道的衍生計數由服務層單一 writer 維護（與 TimeSpine 同模式），不信任客戶端送的數字。 */
async function syncChannelCounters(channelId: string): Promise<void> {
  const channel = await q().projectChatChannel.findUnique({ where: { id: channelId }, select: { id: true } })
  if (!channel) return

  const messageCount = await q().projectChatMessage.count({ where: { channelId, deletedAt: null } })
  const latest = await q().projectChatMessage.findFirst({
    where: { channelId, deletedAt: null },
    orderBy: { sentAt: "desc" },
    select: { sentAt: true },
  })
  await q().projectChatChannel.update({
    where: { id: channelId },
    data: { messageCount, lastMessageAt: latest?.sentAt ?? null },
  })
}

/* ------------------------------------------------------------------ */
/* 確認層（RES-048 ART-1～4；PLN-077 第 15 輪 · Owner #2、#3、#9、#31）   */
/* ------------------------------------------------------------------ */
//
// 確認文件（artifacts）由上傳定稿的路由與 AI 草稿交接建立（/api/company/operating/artifacts、
// artifact-confirmation-adapter.ts）；這條管線只收兩種人按的決定：
//   - facts：逐欄確認（只新增）。值要等於那一版讀回的值（文件抽取）、等於伺服器算的系統試算（採用試算），
//     或是人工值（要寫原因）。成員一律拒收；已結帳月份拒收；上傳的人自己確認要標「自核」。
//     同一把鑰匙之前的確認值只補 supersededAt／supersededById，值不改（可追）。
//   - artifacts：作廢（要寫原因）、退回修改（要寫原因）、確認「不進確認層的欄位」（confirmReq，第 43 輪 · Owner #64）。
//     其餘欄位由伺服器維護，送來的不採用。
//
// 部分確認（第 43 輪 · Owner #64）：勾幾欄確認幾欄。進確認層的欄位走 facts（一欄一列確認值），其他欄位走 artifacts 的
// confirmReq；兩條都在 history 追加 { status, versionSeq, keys }。這一版讀回的欄位全部確認完才標「已確認」（同一對象
// 同一期間的另一份已確認改標被取代），之前標「部分確認」（partial）。

const ARTIFACT_STATUSES_CONFIRMABLE = new Set(["extracted", "partial", "confirmed"])

/** 記下這一版又確認了哪幾欄，重算文件狀態（部分確認／已確認）。呼叫前已拿到同一把鑰匙的鎖。 */
async function markArtifactKeys(artifactId: string, versionSeq: number, keys: string[], ctx: ApplyContext, selfReviewed: boolean, note: string): Promise<void> {
  const { confirmedKeysOf, allFieldsConfirmed } = await import("@/lib/finance/confirmation-layer")
  const artifact = await q().artifact.findUnique({ where: { id: artifactId } })
  if (!artifact || artifact.versionSeq !== versionSeq) return
  const extraction = await q().artifactExtraction.findFirst({ where: { artifactId, versionSeq } })
  const fieldKeys = (Array.isArray(extraction?.fields) ? (extraction!.fields as Array<Record<string, unknown>>) : []).map((f) => String(f?.key ?? "")).filter(Boolean)
  const history = Array.isArray(artifact.history) ? (artifact.history as unknown[]) : []
  const before = confirmedKeysOf(history, versionSeq)
  const fresh = keys.filter((k) => fieldKeys.includes(k) && !before.includes(k))
  if (!fresh.length && artifact.status !== "extracted" && artifact.status !== "partial") return
  const done = [...before, ...fresh]
  const complete = allFieldsConfirmed(fieldKeys, done)
  const at = new Date()
  const status = complete ? "confirmed" : "partial"
  // 定稿封存（26k · Owner #89）：全部欄位確認完的當下，把這一版原檔封進只新增的保險庫，key 與雜湊記進狀態紀錄
  const seal = complete ? await sealOrRefuse(artifact, versionSeq, ctx.actorKey) : null
  if (complete) {
    // F-25（第 34 輪）：同一對象同一期間只會有一份「已確認」——另一份確認過的改標被新版取代
    const others = await q().artifact.findMany({
      where: { workspaceId: ctx.workspaceId, kind: artifact.kind, subjectRef: artifact.subjectRef, seatKey: artifact.seatKey, itemRef: artifact.itemRef, period: artifact.period, status: "confirmed", id: { not: artifact.id } },
    })
    for (const other of others) {
      const h = Array.isArray(other.history) ? (other.history as unknown[]) : []
      await q().artifact.update({
        where: { id: other.id },
        data: {
          status: "superseded",
          supersededById: artifact.id,
          history: [...h, { at: at.toISOString(), by: ctx.actorKey, status: "superseded", versionSeq: other.versionSeq, note: `被 ${artifact.refCode} v${versionSeq} 取代` }] as Prisma.InputJsonValue,
        },
      })
    }
  }
  await q().artifact.update({
    where: { id: artifactId },
    data: {
      status,
      ...(complete ? { confirmedVersionSeq: versionSeq, confirmedBy: ctx.actorKey, confirmedAt: at } : {}),
      selfReviewed: artifact.selfReviewed || selfReviewed,
      history: [...history, { at: at.toISOString(), by: ctx.actorKey, status, versionSeq, keys: fresh, note: `${note}${complete ? "" : `（${done.length}/${fieldKeys.length} 欄）`}${selfReviewed ? " · 自核" : ""}`, ...(seal ? { seal } : {}) }] as Prisma.InputJsonValue,
    },
  })
}

/** 定稿封存（artifact-final-seal.ts）；寫不進保險庫時說清楚原因（不是「請重試」的通用失敗），這次確認整筆不成立。 */
async function sealOrRefuse(artifact: Parameters<typeof import("@/lib/services/artifact-final-seal").sealConfirmedArtifact>[1]["artifact"], versionSeq: number, actorKey: string) {
  const { sealConfirmedArtifact, ArtifactSealError } = await import("@/lib/services/artifact-final-seal")
  try {
    return await sealConfirmedArtifact(q(), { artifact, versionSeq, actorKey })
  } catch (error) {
    if (error instanceof ArtifactSealError) throw new ForbiddenChangeError(error.message)
    throw error
  }
}

async function applyArtifactRow(change: RowChange, ctx: ApplyContext): Promise<void> {
  const existing = await q().artifact.findFirst({ where: { workspaceId: ctx.workspaceId, refCode: change.id } })
  if (!isOwnerActor(ctx)) {
    // 畫面補衍生欄位時偶爾會帶到沒變的列：照現值比對，一樣就不寫也不擋
    throw new ForbiddenChangeError("確認文件只有負責人能處理。")
  }
  if (change.op === "delete") throw new ForbiddenChangeError("確認文件不能刪除；要作廢請寫原因。")
  if (!existing) throw new ForbiddenChangeError("確認文件要從「上傳定稿」或 AI 草稿送來，不能直接建立。")
  const row0 = (change.after ?? {}) as Record<string, unknown>
  const req = row0.confirmReq && typeof row0.confirmReq === "object" ? (row0.confirmReq as Record<string, unknown>) : null
  if ((row0.st === "voided" && existing.status !== "voided") || (row0.st === "returned" && existing.status !== "returned") || req) {
    // 退回／作廢／確認和確認值走同一把鎖；拿到鎖之後重讀一次狀態（第 34 輪安全修正 B2）
    await lockConfirmationKey(q(), { workspaceId: ctx.workspaceId, kind: existing.kind, subjectRef: existing.subjectRef, seatKey: existing.seatKey, itemRef: existing.itemRef, period: existing.period })
    const fresh = await q().artifact.findFirst({ where: { id: existing.id } })
    if (fresh) Object.assign(existing, fresh)
  }
  const row = row0
  if (row.st === "voided" && existing.status !== "voided") {
    const reason = cleanAuditText(row.voidReason, 200)
    if (reason.length < 2) throw new ForbiddenChangeError("作廢要寫原因。")
    const locked = closedPeriodSet(await closedPeriodsOf(ctx), existing.period)
    if (locked) throw new PeriodClosedError(locked)
    const history = Array.isArray(existing.history) ? (existing.history as unknown[]) : []
    await q().artifact.update({
      where: { id: existing.id },
      data: {
        status: "voided",
        voidReason: reason,
        history: [...history, { at: new Date().toISOString(), by: ctx.actorKey, status: "voided", versionSeq: existing.versionSeq, note: reason }] as Prisma.InputJsonValue,
      },
    })
    ctx.auditNotes?.push(`作廢 ${existing.refCode}`)
  } else if (row.st === "returned" && existing.status !== "returned") {
    // F-25（第 34 輪）：退回修改——讀回的這一版不採用，等下一次定稿上傳。只能退回「已抽出、還沒全部確認」的那一版，要寫原因。
    // 部分確認（第 43 輪）的那一版也能退回：已確認的欄位留在確認層，其餘欄位等下一版。
    if (existing.status !== "extracted" && existing.status !== "partial") throw new ForbiddenChangeError("只有已抽出、還沒全部確認的那一版可以退回修改。")
    const reason = cleanAuditText(row.returnReason, 200)
    if (reason.length < 2) throw new ForbiddenChangeError("退回修改要寫原因。")
    const locked = closedPeriodSet(await closedPeriodsOf(ctx), existing.period)
    if (locked) throw new PeriodClosedError(locked)
    const history = Array.isArray(existing.history) ? (existing.history as unknown[]) : []
    await q().artifact.update({
      where: { id: existing.id },
      data: {
        status: "returned",
        history: [...history, { at: new Date().toISOString(), by: ctx.actorKey, status: "returned", versionSeq: existing.versionSeq, note: reason }] as Prisma.InputJsonValue,
      },
    })
    ctx.auditNotes?.push(`退回修改 ${existing.refCode} v${existing.versionSeq}`)
  } else if (req && row.st !== "voided" && row.st !== "returned") {
    await applyArtifactConfirmReq(existing, req, ctx)
  }
  // 其餘欄位（狀態、版本、確認人）由伺服器維護：不採用送來的值
}

/**
 * 確認「不進確認層的欄位」（部分確認，第 43 輪 · Owner #64）：confirmReq = { v, keys, self }。
 * 只收這一版讀回裡有、而且不是確認層欄位的 key（確認層欄位要走 facts，帶值與來源）；已確認過的 key 重送是無作用（可重放）。
 */
async function applyArtifactConfirmReq(existing: { id: string; refCode: string; kind: string; period: string; status: string; versionSeq: number; uploadedBy: string | null; history: Prisma.JsonValue }, req: Record<string, unknown>, ctx: ApplyContext): Promise<void> {
  const { ARTIFACT_KINDS, confirmedKeysOf, isArtifactKind } = await import("@/lib/finance/confirmation-layer")
  const v = typeof req.v === "number" ? req.v : NaN
  const keys = Array.isArray(req.keys) ? [...new Set(req.keys.filter((k): k is string => typeof k === "string").slice(0, 40))] : []
  if (!keys.length) return
  // 重放（例如畫面又帶到同一列）：那一版這幾欄都已經確認過 → 不寫也不擋
  const already = confirmedKeysOf(existing.history, v)
  if (keys.every((k) => already.includes(k))) return
  if (v !== existing.versionSeq) throw new ForbiddenChangeError("文件已經有新版本，請對新版本確認。")
  if (!ARTIFACT_STATUSES_CONFIRMABLE.has(existing.status)) throw new ForbiddenChangeError("要先上傳定稿、讀回欄位，才能確認。")
  const locked = closedPeriodSet(await closedPeriodsOf(ctx), existing.period)
  if (locked) throw new PeriodClosedError(locked)
  if (!isArtifactKind(existing.kind)) throw new ForbiddenChangeError("不認得這種確認文件。")
  const extraction = await q().artifactExtraction.findFirst({ where: { artifactId: existing.id, versionSeq: v } })
  if (!extraction || extraction.method === "draft") throw new ForbiddenChangeError("草稿的值不能直接確認：要先上傳定稿讀回。")
  const fieldKeys = (Array.isArray(extraction.fields) ? (extraction.fields as Array<Record<string, unknown>>) : []).map((f) => String(f?.key ?? ""))
  const defs = ARTIFACT_KINDS[existing.kind].fields
  for (const k of keys) {
    if (!fieldKeys.includes(k)) throw new ForbiddenChangeError("這一版沒有讀到這個欄位。")
    if (defs.find((d) => d.key === k)?.fact) throw new ForbiddenChangeError("進確認層的欄位要用確認值確認（帶值與來源）。")
  }
  // maker-checker（RES-048 Q2）：上傳的人自己確認要標「自核」
  const selfReviewed = existing.uploadedBy === ctx.actorKey
  if (selfReviewed && req.self !== true) throw new ForbiddenChangeError("上傳定稿的人自己確認時要勾「自核」。")
  await markArtifactKeys(existing.id, v, keys, ctx, selfReviewed, `核對 ${keys.length} 欄`)
  ctx.auditNotes?.push(`核對 ${existing.refCode} v${v}：${keys.join("、")}`)
}

function closedPeriodSet(closed: Set<string>, period: string): string | null {
  return closed.has(period) ? period : null
}

async function applyConfirmedFact(change: RowChange, ctx: ApplyContext): Promise<void> {
  const id = rowUuid("facts", change.id)
  const existing = await q().confirmedFact.findFirst({ where: { id, workspaceId: ctx.workspaceId } })
  if (change.op === "delete") throw new ForbiddenChangeError("確認值只能新增；要改請再確認一次新的值（舊的會留著）。")
  if (existing) {
    // 26h B1 同型：成員只看得到自己的獎金確認值與看得到金額的專案的預算確認值（operating-store-scope 的 facts）。
    // 看不到的那幾列一律拒、不比對值（否則猜對放行、猜錯被拒）；訊息與「不存在、成員新增」同一句。
    if (!isOwnerActor(ctx)) {
      const visible = existing.field.startsWith("bonus.")
        ? existing.seatKey === ctx.actorKey
        : existing.field.startsWith("budget.") && !!existing.subjectRef && (await projectAccess(ctx, rowUuid("projects", existing.subjectRef))).participant
      if (!visible) throw new ForbiddenChangeError("只有負責人能確認獎金與預算。")
    }
    // 只新增：已寫入的確認值一個欄位都不改（被取代由伺服器補標記）。
    // 畫面順手帶到、內容沒變的列（例如本地標了「已被取代」）照現值比對，一樣就不寫也不擋。
    const row = (change.after ?? {}) as Record<string, unknown>
    const same = row.value === existing.value && row.f === existing.field && (row.p ?? "") === existing.subjectRef && (row.seat || null) === (existing.seatKey ?? null) && row.period === existing.period
    if (!same) throw new ForbiddenChangeError("確認值不能修改；要改請再確認一次新的值。")
    return
  }
  if (!isOwnerActor(ctx)) throw new ForbiddenChangeError("只有負責人能確認獎金與預算。")
  const row = (change.after ?? {}) as Record<string, unknown>
  const { FACT_FIELDS, isFactField, isPeriod, ARTIFACT_KINDS, isItemRef } = await import("@/lib/finance/confirmation-layer")
  const { findWorkbenchProject, findProjectMilestone, systemValueOf } = await import("@/lib/services/confirmation-system-values")
  const field = row.f
  if (!isFactField(field)) throw new ForbiddenChangeError("不認得這個確認欄位。")
  const period = row.period
  if (!isPeriod(period)) throw new ForbiddenChangeError("確認值要有期間（YYYY-MM）。")
  const locked = closedPeriodSet(await closedPeriodsOf(ctx), period)
  if (locked) throw new PeriodClosedError(locked)
  const def = FACT_FIELDS[field]
  const subjectRef = str(row.p) ?? ""
  const project = await findWorkbenchProject(q(), ctx.workspaceId, subjectRef)
  if (!project) throw new ForbiddenChangeError("找不到這個專案。")
  const seatKey = ARTIFACT_KINDS[def.kind].needsSeat ? str(row.seat) : null
  if (ARTIFACT_KINDS[def.kind].needsSeat && (!seatKey || !getYuanzhanSeats().some((seat) => seat.actor === seatKey))) {
    throw new ForbiddenChangeError("獎金要指定是誰的。")
  }
  // 驗收金額要指定是哪個里程碑（第 43 輪 · Owner #67：item_ref，不挪用 seat_key）
  let itemRef: string | null = null
  if (ARTIFACT_KINDS[def.kind].needsItem) {
    itemRef = str(row.item)
    if (!isItemRef(itemRef) || !(await findProjectMilestone(q(), project, itemRef))) throw new ForbiddenChangeError("驗收金額要指定這個專案的里程碑。")
  }
  // 同一把鑰匙排隊之後才讀文件狀態與之前的確認值（第 34 輪安全修正 B2）
  await lockConfirmationKey(q(), { workspaceId: ctx.workspaceId, kind: def.kind, subjectRef, seatKey, itemRef, period })
  const value = typeof row.value === "number" && Number.isInteger(row.value) ? row.value : NaN
  if (!Number.isFinite(value) || value < 0 || value > 1_000_000_000) throw new ForbiddenChangeError("確認值要是 0 以上的整數。")
  const system = await systemValueOf(q(), ctx.workspaceId, field, project, seatKey, itemRef)
  const src = row.src
  let sourceId: string | null = null
  let versionSeq: number | null = null
  let extractionId: string | null = null
  let method: string | null = null
  let sourceLabel = ""
  let selfReviewed = false
  let note: string | null = null
  if (src === "artifact") {
    const artifact = await q().artifact.findFirst({ where: { workspaceId: ctx.workspaceId, refCode: str(row.a) ?? "" } })
    if (!artifact || artifact.status === "voided" || artifact.status === "superseded") throw new ForbiddenChangeError("這份確認文件不能確認（不存在或已作廢）。")
    if (artifact.kind !== def.kind || artifact.subjectRef !== subjectRef || artifact.period !== period || (artifact.seatKey ?? null) !== (seatKey ?? null) || (artifact.itemRef ?? null) !== itemRef) {
      throw new ForbiddenChangeError("確認值的對象和確認文件不一致。")
    }
    if (!ARTIFACT_STATUSES_CONFIRMABLE.has(artifact.status)) throw new ForbiddenChangeError("要先上傳定稿、讀回欄位，才能確認。")
    const v = typeof row.v === "number" ? row.v : artifact.versionSeq
    if (v !== artifact.versionSeq) throw new ForbiddenChangeError("文件已經有新版本，請對新版本確認。")
    const extraction = await q().artifactExtraction.findFirst({ where: { artifactId: artifact.id, versionSeq: v } })
    if (!extraction || extraction.method === "draft") throw new ForbiddenChangeError("草稿的值不能直接確認：要先上傳定稿讀回。")
    const fields = Array.isArray(extraction.fields) ? (extraction.fields as Array<Record<string, unknown>>) : []
    const hit = fields.find((f) => f && f.key === def.key)
    if (!hit || hit.value !== value) throw new ForbiddenChangeError("確認值要等於這一版讀回的值；要改成別的值請用人工值並寫原因。")
    // maker-checker（RES-048 Q2）：上傳的人自己確認要標「自核」
    if (artifact.uploadedBy === ctx.actorKey) {
      if (row.self !== true) throw new ForbiddenChangeError("上傳定稿的人自己確認時要勾「自核」。")
      selfReviewed = true
    }
    sourceId = artifact.id
    versionSeq = v
    extractionId = extraction.id
    method = String(hit.method ?? extraction.method)
    sourceLabel = `${ARTIFACT_KINDS[def.kind].label} v${v}`
  } else if (src === "system") {
    if (system == null || system !== value) throw new ForbiddenChangeError("採用系統試算時，值要等於伺服器算的試算。")
    sourceLabel = "採用系統試算"
    selfReviewed = row.self === true
  } else if (src === "manual") {
    note = cleanAuditText(row.note, 200)
    if (note.length < 2) throw new ForbiddenChangeError("人工值要寫原因。")
    sourceLabel = "人工"
    selfReviewed = row.self === true
  } else {
    throw new ForbiddenChangeError("確認值的來源只能是文件、系統試算或人工。")
  }
  // 在一份文件裡逐欄確認時改用試算或人工值（第 43 輪 · 部分確認）：那一欄仍算「這份文件的這一欄確認過了」。
  // 文件要對得上、可確認、是最新一版；對不上就拒收（不靜默略過）。
  let linkedArtifact: { id: string; versionSeq: number } | null = null
  if (src !== "artifact" && str(row.a)) {
    const artifact = await q().artifact.findFirst({ where: { workspaceId: ctx.workspaceId, refCode: str(row.a) ?? "" } })
    if (!artifact || artifact.kind !== def.kind || artifact.subjectRef !== subjectRef || artifact.period !== period || (artifact.seatKey ?? null) !== (seatKey ?? null) || (artifact.itemRef ?? null) !== itemRef) {
      throw new ForbiddenChangeError("確認值的對象和確認文件不一致。")
    }
    if (!ARTIFACT_STATUSES_CONFIRMABLE.has(artifact.status)) throw new ForbiddenChangeError("這份確認文件不能確認（不存在、已作廢或還沒讀回）。")
    const v = typeof row.v === "number" ? row.v : artifact.versionSeq
    if (v !== artifact.versionSeq) throw new ForbiddenChangeError("文件已經有新版本，請對新版本確認。")
    // 上傳的人自己用試算／人工值確認那一欄：照第 15 輪的規則不擋，但一律標「自核」
    if (artifact.uploadedBy === ctx.actorKey) selfReviewed = true
    linkedArtifact = { id: artifact.id, versionSeq: v }
  }
  const previous = await q().confirmedFact.findMany({
    where: { workspaceId: ctx.workspaceId, field, subjectRef, seatKey, itemRef, period, supersededAt: null },
    select: { id: true },
  })
  await q().confirmedFact.create({
    data: {
      id,
      workspaceId: ctx.workspaceId,
      workbenchRef: change.id,
      subjectType: "project",
      subjectRef,
      seatKey,
      itemRef,
      period,
      field,
      value,
      sourceKind: src,
      sourceId,
      versionSeq,
      extractionId,
      method,
      sourceLabel,
      systemValueAtConfirm: system,
      confirmedBy: ctx.actorKey,
      confirmedByProfile: actorProfileId(ctx),
      selfReviewed,
      note,
      visibility: def.visibility,
    },
  })
  if (previous.length) {
    await q().confirmedFact.updateMany({
      where: { id: { in: previous.map((p) => p.id) } },
      data: { supersededAt: new Date(), supersededById: id },
    })
  }
  // 這份文件的這一欄確認過了（部分確認，第 43 輪 · Owner #64）：全部欄位確認完才標「已確認」
  if (sourceId && versionSeq != null) await markArtifactKeys(sourceId, versionSeq, [def.key], ctx, selfReviewed, `${def.label} ${value}`)
  else if (linkedArtifact) await markArtifactKeys(linkedArtifact.id, linkedArtifact.versionSeq, [def.key], ctx, selfReviewed, `${def.label} ${value}（${sourceLabel}）`)
  ctx.auditNotes?.push(`${def.label} ${subjectRef}${seatKey ? " · " + seatKey : ""}${itemRef ? " · " + itemRef : ""} ${period} = ${value}（${sourceLabel}${selfReviewed ? "，自核" : ""}${previous.length ? "，取代前一筆" : ""}）`)
}

const HANDLERS: Partial<Record<PersistedCollection, (change: RowChange, ctx: ApplyContext) => Promise<void>>> = {
  occasions: applyOccasion,
  rhythms: applyRhythm,
  sessions: applySession,
  projects: applyProject,
  issues: applyIssue,
  goals: applyGoal,
  decisions: applyDecision,
  journal: applyJournal,
  privateJournal: applyPrivateJournal,
  phases: applyPhase,
  milestones: applyMilestone,
  objectives: applyObjective,
  docs: applyDocument,
  commitments: applyCommitment,
  threads: applyThread,
  repos: applyEvidenceRepo,
  capacity: applyCapacity,
  timesheet: applyTimesheet,
  txns: applyTransaction,
  reimb: applyReimbursement,
  bank: applyBankEntry,
  payroll: applyPayrollDraft,
  intake: applyIntakeItem,
  periods: applyPeriod,
  invoices: applyInvoice,
  finRhythms: applyFinRhythm,
  finRuns: applyFinRun,
  reminders: applyReminder,
  contracts: applyContract,
  terms: applyContractTerm,
  accounts: applyCashAccount,
  cashConfig: applyCashAssumption,
  dayLogs: applyDayLog,
  todayIssues: applyTodayIssue,
  lineComments: applyComment,
  journalComments: applyComment,
  objectComments: applyComment,
  requests: applyRequest,
  files: applyLibraryFile,
  // 安全線 H2：非建立者送的 agenda 先以資料庫為底合併、討論只能新增，再交給 applyDocObject
  docObjects: applyDocObjectMergingAgenda,
  // PLN-075 S2：專案工作區五大資源
  folders: applyProjectFolder,
  phaseCycles: applyPhaseCycle,
  chatChannels: applyChatChannel,
  chatMessages: applyChatMessage,
  links: applyLinkObject,
  artifacts: applyArtifactRow,
  facts: applyConfirmedFact,
}

/* ------------------------------------------------------------------ */
/* 進入點                                                              */
/* ------------------------------------------------------------------ */

function screen(change: RowChange): CommandRejection["code"] | null {
  if (!isPersistedCollection(change.collection)) return "unknown_collection"
  if (!WRITE_ENABLED_COLLECTIONS.includes(change.collection)) return "write_not_enabled"
  if (!HANDLERS[change.collection]) return "write_not_enabled"
  if (change.op !== "delete" && (change.after === undefined || change.after === null)) return "invalid_payload"
  return null
}

/**
 * 一筆命令裡的變更要照「被引用的先寫」的順序套用。
 *
 * diff 的輸出順序是集合名單的順序，而那份名單不是依賴順序：`phases` 排在 `projects`
 * 之前、`occasions` 排在 `folders` 之前。於是「建立專案同時建階段」或「建立會議同時
 * 建它的資料夾」會因為被引用的那一列還沒寫進來而整筆被拒。
 *
 * 只把有外鍵關係的那幾個集合往前排，其餘維持原順序（Array.prototype.sort 是穩定的）。
 */
// 套用順序（APPLY_PRIORITY）搬到 operating-commands.ts 共用：前端切批前用同一份排序（第 26 輪補缺 26a 修正 1）。

function orderByDependency(changes: RowChange[]): RowChange[] {
  return [...changes].sort(
    (a, b) => (APPLY_PRIORITY[a.collection] ?? 20) - (APPLY_PRIORITY[b.collection] ?? 20),
  )
}

/** 帳務變更在稽核裡與一般編輯分得開，事後查帳才找得到。 */
function riskLevelFor(changes: RowChange[]): "high" | "low" {
  return changes.some((change) => HIGH_RISK_COLLECTIONS.includes(change.collection)) ? "high" : "low"
}

export async function applyOperatingCommands(
  user: AuthenticatedUser,
  seat: YuanzhanSeat,
  baseVersion: number,
  commands: OperatingCommand[],
): Promise<CommandBatchResponse> {
  const current = await readVersion()
  if (baseVersion !== current) throw new OperatingConflictError(current)

  const workspaceId = await ensureOperatingWorkspace(user)
  const { actors, soleActors } = await buildActorContext({ seat, profileId: user.id })
  const ctx: ApplyContext = { workspaceId, actors, soleActors, profileId: user.id, actorKey: seat.actor }

  const applied: string[] = []
  const rejected: CommandRejection[] = []
  // 第 37 輪 G-18（B1）：套用成功的紀錄，提交後一次讀回它們碰到的列；B4：這一批最多記幾筆被拒
  const rejectedLog = { left: REJECTED_MAX_PER_BATCH }

  // 第 26 輪補缺 26a 修正 1／2（伺服器第二道）：一個請求裡「不是復原」的刪除超過 MAX_UNFLAGGED_DELETES_PER_REQUEST 列、
  // 或修改超過 MAX_UNFLAGGED_UPDATES_PER_REQUEST 列 → 只拒絕含那種變更的命令（寫被拒稽核、資料不動），同一請求的其他命令
  // （新增、日誌自動保存）照常套用。前端比對時已先攔、而且每個請求的刪除／修改數本來就切在上限內，這裡防的是基準線出錯的舊分頁。
  // 豁免只給帶 undoOf 的命令：它另外過復原守門（本人、10 分鐘內、只碰原本那一筆的列）。前端的 bulk 旗標不採信（修正 2）。
  const unchecked = commands.filter((command) => !command.undoOf)
  const countOps = (op: "delete" | "update") => unchecked.reduce((n, command) => n + command.changes.filter((change) => change.op === op).length, 0)
  const massDeletes = countOps("delete"), massUpdates = countOps("update")
  const massRefused = new Map<string, string>()
  if (massDeletes > MAX_UNFLAGGED_DELETES_PER_REQUEST) {
    const message = `一次刪除 ${massDeletes} 列，超過 ${MAX_UNFLAGGED_DELETES_PER_REQUEST} 列的上限；看起來像資料沒有載入完整，含刪除的變更沒有寫入。請重新整理後再確認。`
    for (const command of unchecked) if (command.changes.some((change) => change.op === "delete")) massRefused.set(command.clientRef, message)
  }
  if (massUpdates > MAX_UNFLAGGED_UPDATES_PER_REQUEST) {
    const message = `一次修改 ${massUpdates} 列，超過 ${MAX_UNFLAGGED_UPDATES_PER_REQUEST} 列的上限；看起來像資料沒有載入完整，含修改的變更沒有寫入。請重新整理後再確認。`
    for (const command of unchecked) if (!massRefused.has(command.clientRef) && command.changes.some((change) => change.op === "update")) massRefused.set(command.clientRef, message)
  }

  for (const command of commands) {
    // 第 37 輪 G-18（B1）：這一筆命令的紀錄 id；提交後、下一筆命令開始前立刻讀回它碰到的列
    let readBackId = ""
    // 冪等：同一個 clientRef 已經套用過就直接回報成功，不重放它的變更。
    // 雜湊而不是原值：clientRef 由客戶端生成，不該原樣落進資料庫。
    const clientRefHash = createHash("sha256").update(command.clientRef).digest("hex")
    const seen = await q().operatingCommandLog.findUnique({
      where: { workspaceId_clientRefHash: { workspaceId, clientRefHash } },
      select: { id: true },
    })
    if (seen) {
      applied.push(command.clientRef)
      continue
    }

    const massMessage = massRefused.get(command.clientRef)
    if (massMessage) {
      rejected.push({ clientRef: command.clientRef, code: "forbidden", message: massMessage })
      await recordRejectedCommand(user, seat, workspaceId, command, massMessage, rejectedLog)
      continue
    }

    const blocked = command.changes.map((change) => ({ change, code: screen(change) })).find((r) => r.code)
    if (blocked) {
      const message =
        blocked.code === "write_not_enabled"
          ? `「${blocked.change.collection}」尚未開放正式寫入`
          : `「${blocked.change.collection}」的變更內容無法處理`
      rejected.push({
        clientRef: command.clientRef,
        code: blocked.code!,
        message,
        collection: blocked.change.collection,
      })
      await recordRejectedCommand(user, seat, workspaceId, command, message, rejectedLog)
      continue
    }

    try {
      await db.$transaction(
        (tx) =>
          commandTx.run(tx, () => legacyRowIds.run(new Map(), async () => {
            // 安全線 H2：匯入／種子的舊列（主鍵不是照代號算的）先對好，這筆命令裡的處理器、守門、⌘Z 都對到同一列
            await primeLegacyRowIds(command.changes, workspaceId)
            // 第 37 輪 G-18（B1）：同一列的寫入依序進行（交易級 advisory lock，提交就放）。
            // 這樣「紀錄的時間」與「提交的先後」一致，提交後讀回時才判斷得出讀到的是不是別人的值。
            for (const ref of [...commandRowRefs(command.changes)].sort()) {
              // 兩參數形式：第一個是固定的命名空間（稽核讀回專用），避免和其他用途的單一鍵鎖碰撞。
              await tx.$executeRaw`SELECT pg_advisory_xact_lock(${AUDIT_LOCK_NAMESPACE}::int, hashtext(${ref}))`
            }
            await assertJournalDeletesAreEmpty(command.changes, ctx)
            // G-15 ⌘Z：復原先過守門（只自己的、10 分鐘內、依序、沒被別人改過、只碰原本那幾列），再照一般處理器套用。
            const undoOfId = command.undoOf
              ? await assertUndoAllowed(tx, { workspaceId, profileId: user.id, clientRef: command.undoOf, changes: command.changes })
              : null
            ctx.auditNotes = []
            ctx.undoing = !!undoOfId
            // 第 40 輪（#57）：刪除一律是軟刪除，記下刪除者；同代號重建已刪的列要留在稽核（只記數量，不記內容）。
            const revived: string[] = []
            // 安全線 H1：非負責人用同代號重建（＝復活）已刪的列，要先過「還原」的同一條規則（revivePermitted）。
            let current: RowChange | null = null
            const beforeRevive = isOwnerActor(ctx)
              ? undefined
              : (model: string, key: unknown) => assertRevivePermitted(current, model, key, ctx, { profileId: user.id, actorKey: seat.actor })
            await withSoftDeleteScope({ actorProfileId: user.id, revived, beforeRevive }, async () => {
              for (const change of orderByDependency(command.changes)) {
                current = change
                await guardProjectMembership(change, ctx)
                await HANDLERS[change.collection]!(change, ctx)
              }
            })
            if (revived.length) ctx.auditNotes.push(`重建已刪除的 ${revived.length} 筆`)
            // 第 37 輪 G-18：交易裡只記動作與私人初判（不存任何值）；值在交易提交後由伺服器讀回（recordReadBack）。
            const auditValues = auditStub(command.changes)
            // 紀錄與變更在同一個交易：套用失敗就兩者都不留，重試不會被冪等檢查擋下。
            const logRow = await tx.operatingCommandLog.create({
              data: {
                workspaceId,
                clientRefHash,
                actorProfileId: user.id,
                actorKey: seat.actor,
                op: command.op,
                // 第 37 輪 B4：物種名與集合也截長（已套用的路徑一樣）
                entity: auditEntity(command.ent),
                // 兩者都只擋長度與控制字元，不動內容（使用者打的 < > 是內容）。
                // 沒有「改了什麼」就存 NULL，不拿別的欄位頂替。
                label: command.label.slice(0, MAX_COMMAND_LABEL),
                detail: cleanAuditText([command.detail, ...(ctx.auditNotes ?? [])].filter(Boolean).join(" · "), MAX_COMMAND_DETAIL) || null,
                collections: auditCollections(command.changes),
                // 碰到的列（只有代號）：store 依檢視者看得到的列回傳最後的編輯者（G-13）
                rowRefs: commandRowRefs(command.changes),
                changeCount: command.changes.length,
                riskLevel: riskLevelFor(command.changes),
                // 唯一鍵：同一筆只能被復原一次，並行的第二個復原在這裡撞鍵、整個交易退回。
                ...(undoOfId ? { undoOfId } : {}),
                auditValues: auditValues as unknown as Prisma.InputJsonValue,
                // 拿到鎖、套用完才定時間（資料庫的 now() 是交易開始的時間，會早於前一筆同列的提交）
                createdAt: new Date(),
              },
              select: { id: true },
            })
            readBackId = logRow.id
          })),
        COMMAND_TX_OPTIONS,
      )
      applied.push(command.clientRef)
      // 讀回只屬於這一筆：在下一筆命令（或別人的寫入）之前讀，讀完再確認這段時間沒有別的命令碰過同一列，碰過就只記動作。
      if (readBackId) await recordReadBack(workspaceId, readBackId)
    } catch (error) {
      // 第 41 輪：日誌那一天在這一頁上次看到之後被別處改過（compare-and-set 不一致）。整批回 409：
      // 前面已經套用的命令照常算數（clientRef 冪等，重送不會重放），這一筆與之後的都不套用，工作台合併後重送。
      if (error instanceof JournalStaleError) {
        const next = applied.length ? await bumpVersion(user.id, current) : current
        throw new OperatingConflictError(next, "journal_stale", [...applied])
      }
      // 復原被守門擋下是預期中的結果（不是故障）：不記錯誤，只回原因。
      if (error instanceof UndoRefusedError) {
        rejected.push({ clientRef: command.clientRef, code: "undo_refused", message: error.message })
        continue
      }
      console.warn("[operating] command failed", { clientRef: command.clientRef, error })
      if (command.undoOf && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        rejected.push({ clientRef: command.clientRef, code: "undo_refused", message: UNDO_MESSAGES.already_undone })
        continue
      }
      // 復原子列時上層已被（軟）刪除：說清楚要先還原上層，不是「請重試」（重試也不會過）。
      if (command.undoOf && !(error instanceof PeriodClosedError || error instanceof ForbiddenChangeError) && (await undoParentDeleted(command.changes))) {
        rejected.push({ clientRef: command.clientRef, code: "undo_refused", message: UNDO_MESSAGES.parent_deleted })
        continue
      }
      // 月結擋下的變更要讓使用者知道是哪個月、為什麼，而不是「請重試」：重試不會成功。
      if (error instanceof PeriodClosedError || error instanceof ForbiddenChangeError) {
        rejected.push({
          clientRef: command.clientRef,
          code: error instanceof PeriodClosedError ? "period_closed" : "forbidden",
          message: error.message,
        })
        // 第 37 輪 G-18：被拒的寫入也留紀錄（想改成什麼、為什麼沒改成）；資料不動。
        await recordRejectedCommand(user, seat, workspaceId, command, error.message, rejectedLog)
        continue
      }
      rejected.push({
        clientRef: command.clientRef,
        code: "apply_failed",
        message: "這筆變更沒有被保存，請重試或改用其他方式記錄。",
      })
    }
  }

  const next = applied.length ? await bumpVersion(user.id, current) : current

  return { version: next, applied, rejected }
}

/**
 * 被拒的寫入（第 37 輪 G-18，預檢 B-2）：另寫一列 status＝rejected 的紀錄，資料一律不動。
 * - clientRefHash 用另一把隨機鍵：不能佔住原本的 clientRef（否則重試會被冪等檢查當成「已套用」）。
 * - rowRefs 一律空陣列：被拒的寫入不是「這一列最後誰改的」，也不算進 ⌘Z 的「之後有人改過」；碰到的列放在 auditValues。
 * - 值的遮蔽與已套用的紀錄相同（私人只存代號）；讀取面再擋：被拒那一筆「目前的值」只給負責人。
 * 寫紀錄失敗不影響回應。
 */
async function recordRejectedCommand(user: AuthenticatedUser, seat: YuanzhanSeat, workspaceId: string, command: OperatingCommand, message: string, budget: { left: number }) {
  try {
    // B4：一批最多 REJECTED_MAX_PER_BATCH 筆、同一個人一分鐘內最多 REJECTED_RATE_PER_MIN 筆；超過就不記（寫入照樣被拒）。
    if (budget.left <= 0) return
    budget.left--
    if ((await rejectedRecently(workspaceId, user.id)) >= REJECTED_RATE_PER_MIN) return
    // B2：只存想改成什麼，不與目前的值比較、不讀目前的值。
    const auditValues = rejectedValues(command.changes)
    await db.operatingCommandLog.create({
      data: {
        workspaceId,
        clientRefHash: createHash("sha256").update(`rejected:${command.clientRef}:${randomUUID()}`).digest("hex"),
        actorProfileId: user.id,
        actorKey: seat.actor,
        op: command.op,
        entity: auditEntity(command.ent),
        label: command.label.slice(0, MAX_COMMAND_LABEL),
        detail: cleanAuditText(command.detail ?? "", MAX_COMMAND_DETAIL) || null,
        collections: auditCollections(command.changes),
        rowRefs: [],
        changeCount: command.changes.length,
        riskLevel: riskLevelFor(command.changes),
        status: "rejected",
        reason: cleanAuditText(message, MAX_COMMAND_DETAIL) || null,
        auditValues: auditValues as unknown as Prisma.InputJsonValue,
      },
    })
  } catch (error) {
    console.warn("[operating] rejected command not logged", error)
  }
}

export async function readOperatingVersion(): Promise<number> {
  return readVersion()
}

/**
 * 命令管線的旁路入口（第 15 輪 確認層）：帶檔案 bytes 的動作（上傳定稿、AI 草稿交接）不能走 diff 佇列，
 * 但要和佇列一樣：在一個交易裡寫資料與命令紀錄（riskLevel high）、同一個 clientRef 不重放、成功後推進全公司版本號，
 * 其他分頁與裝置的輪詢才會把新的確認文件併進來。
 */
export async function runOperatingSideCommand<T>(
  user: AuthenticatedUser,
  seat: YuanzhanSeat,
  meta: { clientRef: string; op: "create" | "update"; ent: string; label: string; detail?: string; collections: string[] },
  fn: (ctx: { workspaceId: string; actorKey: string; profileId: string; tx: Prisma.TransactionClient; closedPeriods: Set<string> }) => Promise<T>,
): Promise<{ result: T; version: number }> {
  const workspaceId = await ensureOperatingWorkspace(user)
  const base = await readVersion()
  const clientRefHash = createHash("sha256").update(meta.clientRef).digest("hex")
  const result = await db.$transaction(
    (tx) =>
      commandTx.run(tx, async () => {
        const seen = await tx.operatingCommandLog.findUnique({ where: { workspaceId_clientRefHash: { workspaceId, clientRefHash } }, select: { id: true } })
        if (seen) throw new ForbiddenChangeError("這個動作已經處理過了。")
        const closed = new Set((await tx.operatingPeriod.findMany({ where: { workspaceId, status: "closed" }, select: { period: true } })).map((r) => r.period))
        const out = await fn({ workspaceId, actorKey: seat.actor, profileId: user.id, tx, closedPeriods: closed })
        await tx.operatingCommandLog.create({
          data: {
            workspaceId,
            clientRefHash,
            actorProfileId: user.id,
            actorKey: seat.actor,
            op: meta.op,
            entity: meta.ent,
            label: meta.label.slice(0, MAX_COMMAND_LABEL),
            detail: cleanAuditText(meta.detail ?? "", MAX_COMMAND_DETAIL) || null,
            collections: meta.collections,
            changeCount: 1,
            riskLevel: "high",
          },
        })
        return out
      }),
    COMMAND_TX_OPTIONS,
  )
  const version = await bumpVersion(user.id, base)
  return { result, version }
}

/* ------------------------------------------------------------------ */
/* 30 天內還原（第 40 輪 Owner #57）                                     */
/* ------------------------------------------------------------------ */

export class RestoreNotFoundError extends Error {}
/** 規則上不能還原、而且可以說清楚原因的（只有自己刪的那一列才會走到這裡，不透露別人的列）。 */
export class RestoreForbiddenError extends Error {
  name = "RestoreForbiddenError"
}
const FINANCE_FOLDER_RESTORE = "財務類資料夾只有負責人與這個專案的帶領人能還原；請負責人處理。"
export class RestoreConflictError extends Error {}

const RESTORE_NOT_FOUND = "找不到可以還原的資料：可能已超過 30 天、已經還原，或不是你刪的。"

type RestoreScope = NonNullable<SoftDeleteScope["restore"]>

/**
 * 「還原」的權限本體：可見性關卡＋以還原模式重跑這個集合的刪除分支（刪除守門、本人刪的、私人只本人都在這裡）。
 * restoreOperatingRow 與同代號重建的檢查（assertRevivePermitted）共用。
 */
async function runRestoreDelete(collection: PersistedCollection, id: string, ctx: ApplyContext, restore: RestoreScope, owner: boolean, profileId: string): Promise<void> {
  const change = { collection, id, op: "delete" } as RowChange
  // 第 39 輪可見性關卡（guardProjectMembership 的同一條）：已經不在專案裡的成員，不能還原那個專案裡的東西。
  // 「碰到哪些專案」要在還原模式找（看得到已刪的那一列）；「還算不算參與」要用在用的資料判斷——
  // 否則被刪掉的那筆工作自己就會讓人看起來仍是參與者（projectAccess 的 hasTask）。
  if (!owner) {
    const touched = await withSoftDeleteScope({ actorProfileId: profileId, restore: { ...restore, restored: [] } }, () => projectsTouchedBy(change, ctx))
    for (const projectId of touched) {
      const access = await projectAccess(ctx, projectId)
      if (access.inWorkspace && !access.viewer) throw new ForbiddenChangeError(NOT_PARTICIPANT)
    }
  }
  await withSoftDeleteScope({ actorProfileId: profileId, restore }, () => HANDLERS[collection]!(change, ctx))
}

let reviveSavepoint = 0

/**
 * 同代號重建（第 40 輪 Owner D2）的權限（安全線 H1 B1／B2）：重建會把已刪的那一列連同子列復活，
 * 所以非負責人要過與 restoreOperatingRow 完全相同的規則——以這筆變更的（集合, 代號）在還原模式重跑一次刪除，
 * 而且那次還原必須正好復活這一列。檢查在 SAVEPOINT 裡做、做完一律退回，不留任何寫入。
 * 不通過：整筆命令拒絕（forbidden），訊息與「找不到可以還原的資料」相同，不透露那個代號被誰刪過。
 */
async function assertRevivePermitted(change: RowChange | null, model: string, key: unknown, ctx: ApplyContext, who: { profileId: string; actorKey: string }): Promise<void> {
  const tx = commandTx.getStore()
  if (!change || !tx || !isPersistedCollection(change.collection) || !HANDLERS[change.collection]) throw new ForbiddenChangeError(RESTORE_NOT_FOUND)
  const restore: RestoreScope = {
    since: new Date(Date.now() - SOFT_DELETE_RESTORE_DAYS * 24 * 60 * 60 * 1000),
    deletedBy: who.profileId,
    who,
    restored: [],
  }
  const savepoint = `h1_revive_${++reviveSavepoint}`
  const notes = ctx.auditNotes ? [...ctx.auditNotes] : undefined
  let permitted = false
  await tx.$executeRawUnsafe(`SAVEPOINT ${savepoint}`)
  try {
    await runRestoreDelete(change.collection, change.id, ctx, restore, false, who.profileId)
    permitted = restore.restored.some((hit) => hit.model === model && hit.ids.includes(String(key)))
  } catch (error) {
    if (!(error instanceof ForbiddenChangeError)) {
      await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${savepoint}`)
      throw error
    }
  }
  await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${savepoint}`)
  await tx.$executeRawUnsafe(`RELEASE SAVEPOINT ${savepoint}`)
  ctx.auditNotes = notes
  if (!permitted) throw new ForbiddenChangeError(RESTORE_NOT_FOUND)
}

/**
 * 自己處理軟刪的舊表（資料夾、頻道、訊息、留言：soft-delete 登記為 reads:false）不經 soft-delete 的重建分支，
 * 處理器 upsert 時自己寫 deletedAt: null——同代號重建一列已刪的列，要過與重建分支同一個 beforeRevive（安全線 H1 B4）。
 * 負責人照舊；不在命令管線裡（沒有掛鉤）的非負責人一律拒。
 */
async function guardRevive(model: string, existing: { deletedAt: Date | null } | null, key: string, ctx: ApplyContext): Promise<void> {
  if (!existing?.deletedAt || isOwnerActor(ctx)) return
  const hook = currentSoftDeleteScope()?.beforeRevive
  if (!hook) throw new ForbiddenChangeError(RESTORE_NOT_FOUND)
  await hook(model, key)
}

/** 私人內容：只有本人能還原，負責人也不行（Owner D3；私人日誌、脈絡）。逐列的私人判斷在 soft-delete.ts 的 PRIVATE_ROWS。 */
const PRIVATE_RESTORE_COLLECTIONS = new Set<string>(["privateJournal", "dayLogs"])

/**
 * 還原一筆 30 天內刪除的資料。
 *
 * 權限不另寫一套：以「還原模式」重跑這個集合的刪除分支 —— 誰能刪、月結鎖、衍生列、
 * 已勾稽等守門與刪除完全相同（Owner D3「權限＝原物件的寫入權限」），只是最後那一步
 * 從「設 deleted_at」變成「把 30 天內刪的那一列清回在用」。另外：成員只能還原自己刪的，
 * 私人內容只有本人；上層（例如專案）還在刪除狀態時拒絕，請先還原上層。
 * 與命令管線同一個交易寫稽核（op＝restore，只存代號不存內容），成功後推進版本號。
 */
/** 試算還原（第 37 輪垃圾桶清單）：跑完整個還原守門後一律退回交易，只回答「能不能還原」。 */
class RestoreDryRunDone extends Error {
  constructor(readonly total: number) {
    super("restore dry run")
  }
}

export async function restoreOperatingRow(
  user: AuthenticatedUser,
  seat: YuanzhanSeat,
  input: { clientRef: string; collection: string; id: string },
  options: { dryRun?: boolean } = {},
): Promise<{ version: number; restored: number }> {
  if (!isPersistedCollection(input.collection) || !HANDLERS[input.collection] || !WRITE_ENABLED_COLLECTIONS.includes(input.collection)) {
    throw new RestoreNotFoundError("這種資料不能還原。")
  }
  const collection = input.collection
  const workspaceId = await ensureOperatingWorkspace(user)
  const { actors, soleActors } = await buildActorContext({ seat, profileId: user.id })
  const ctx: ApplyContext = { workspaceId, actors, soleActors, profileId: user.id, actorKey: seat.actor, auditNotes: [] }
  const owner = isOwnerActor(ctx)
  const base = await readVersion()
  const clientRefHash = createHash("sha256").update(input.clientRef).digest("hex")

  // 26k（安全複驗 SEC2-T7 · 主 agent 確認）：財務類資料夾的還原只給負責人與帶領人。自己刪的那一列才回說清楚的原因，
  // 其他情況照舊回「找不到」（不透露別人刪的列存不存在）。
  if (collection === "folders" && !owner) {
    const folder = await db.projectFolder.findUnique({ where: { id: resolveWorkbenchRowId("folders", input.id) }, select: { id: true, workspaceId: true, deletedById: true, deletedAt: true, project: { select: { ownerId: true } } } })
    if (folder && folder.workspaceId === workspaceId && folder.deletedAt && folder.deletedById === user.id && folder.project.ownerId !== user.id && (await financeProjectFolderSet([folder.id])).has(folder.id)) {
      throw new RestoreForbiddenError(FINANCE_FOLDER_RESTORE)
    }
  }

  let restored = 0
  try {
    restored = await db.$transaction(
      (tx) =>
        commandTx.run(tx, () => legacyRowIds.run(new Map(), async () => {
          const seen = await tx.operatingCommandLog.findUnique({ where: { workspaceId_clientRefHash: { workspaceId, clientRefHash } }, select: { id: true } })
          if (seen) throw new ForbiddenChangeError("這個動作已經處理過了。")
          // 安全線 H2：還原舊列（主鍵不是照代號算的）也要對到同一列
          await primeLegacyRowIds([{ collection, id: input.id, after: undefined }], workspaceId)

          const restore = {
            since: new Date(Date.now() - SOFT_DELETE_RESTORE_DAYS * 24 * 60 * 60 * 1000),
            deletedBy: owner && !PRIVATE_RESTORE_COLLECTIONS.has(collection) ? null : user.id,
            // 私人列（私人檔、個人資料夾、私人文件物件與連結、私人日誌、脈絡）逐列判斷：只有作者本人且本人刪的（#60）。
            who: { profileId: user.id, actorKey: seat.actor },
            restored: [] as Array<{ model: string; ids: string[] }>,
          }
          try {
            await runRestoreDelete(collection, input.id, ctx, restore, owner, user.id)
          } catch (error) {
            // 刪除守門拒絕＝你不能還原它。回與「找不到」相同的固定訊息：不讓人用還原去試某個代號存不存在、是誰的。
            if (error instanceof ForbiddenChangeError) throw new RestoreNotFoundError(RESTORE_NOT_FOUND)
            throw error
          }
          const total = restore.restored.reduce((sum, hit) => sum + hit.ids.length, 0)
          if (!total) throw new RestoreNotFoundError(RESTORE_NOT_FOUND)
          // 試算：上層檢查也要過（下面），過了才算「能還原」。

          for (const hit of restore.restored) {
            // 回到一般模式再數一次：上層還在刪除狀態的話，還原了也看不到。
            const delegate = (q() as unknown as Record<string, { count: (a: unknown) => Promise<number> }>)[delegateNameOf(hit.model)]
            const visible = await delegate.count({ where: { [primaryKeyOf(hit.model)]: { in: hit.ids } } })
            if (visible !== hit.ids.length) throw new ForbiddenChangeError("它所屬的上層（例如專案）已刪除，請先還原上層。")
            for (const rowId of hit.ids) {
              if (hit.model === "Occasion") await syncOccasion(q(), rowId)
              else if (hit.model === "RhythmSession") await syncSession(q(), rowId)
              else if (hit.model === "ProjectMilestone") await syncMilestone(q(), rowId)
              else if (hit.model === "ProjectChatMessage") {
                const message = await q().projectChatMessage.findUnique({ where: { id: rowId }, select: { channelId: true } })
                if (message) await syncChannelCounters(message.channelId)
              }
            }
          }
          if (options.dryRun) throw new RestoreDryRunDone(total)

          await tx.operatingCommandLog.create({
            data: {
              workspaceId,
              clientRefHash,
              actorProfileId: user.id,
              actorKey: seat.actor,
              op: "restore",
              entity: collection,
              // 只有集合代號：私人日誌、脈絡的內容不進稽核（G-18 遮蔽規則）。
              label: `還原已刪除的資料（${collection}）`.slice(0, MAX_COMMAND_LABEL),
              detail: null,
              collections: [collection],
              rowRefs: commandRowRefs([{ collection, id: input.id }]),
              changeCount: total,
              riskLevel: riskLevelFor([{ collection, id: input.id, op: "delete" } as RowChange]),
            },
          })
          return total
        })),
      COMMAND_TX_OPTIONS,
    )
  } catch (error) {
    if (error instanceof RestoreDryRunDone) return { version: base, restored: error.total }
    // 次要唯一鍵（期數、發票號碼、週期、會議資料夾）已被在用的列佔住。
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new RestoreConflictError("已經有同一個（例如同期數或同發票號碼）在用，不能還原；請先處理那一筆。")
    }
    throw error
  }

  const version = await bumpVersion(user.id, base)
  return { version, restored }
}

export { OWNER_ACTOR as OPERATING_OWNER_ACTOR }

/* ------------------------------------------------------------------ */
/* 第 25 輪 G-15：復原的兩個輔助判斷（只讀）                              */
/* ------------------------------------------------------------------ */

/** 復原的變更掛在哪個專案、那個專案是否已（軟）刪除。where 明寫 deletedAt＝軟刪除層照字面查（不加「在用」條件）。 */
async function undoParentDeleted(changes: readonly RowChange[]): Promise<boolean> {
  const ids = new Set<string>()
  for (const change of changes) {
    const row = (change.after ?? {}) as Record<string, unknown>
    for (const key of ["p", "projectId", "pid", "project"]) {
      const ref = str(row[key])
      if (ref) ids.add(resolveWorkbenchRowId("projects", ref))
    }
  }
  if (!ids.size) return false
  try {
    return (await db.project.count({ where: { id: { in: [...ids] }, deletedAt: { not: null } } })) > 0
  } catch {
    return false
  }
}

/**
 * 「剛剛做的事」先問一聲時：這一筆碰過的列，現在是不是在本人已經不參與的專案裡（被移出專案＝送出時會被關卡擋下）。
 * 負責人一律參與。只讀，不寫。
 */
export async function undoRowsOutsideMembership(user: AuthenticatedUser, seat: YuanzhanSeat, rowRefs: string[]): Promise<boolean> {
  if (seat.actor === OWNER_ACTOR) return false
  const workspace = await db.workspace.findUnique({ where: { slug: WORKSPACE_SLUG }, select: { id: true } })
  if (!workspace) return false
  const ctx: ApplyContext = { workspaceId: workspace.id, actors: await buildActorMap({ seat, profileId: user.id }), profileId: user.id, actorKey: seat.actor }
  const rows: RowChange[] = []
  for (const ref of rowRefs.slice(0, 50)) {
    const at = ref.indexOf(":")
    const collection = at > 0 ? ref.slice(0, at) : ""
    const id = at > 0 ? ref.slice(at + 1) : ""
    if (id && isPersistedCollection(collection)) rows.push({ collection, id, op: "delete" } as RowChange)
  }
  // 安全線 H2：舊列（主鍵不是照代號算的）要對到同一列，才找得到它所在的專案
  return legacyRowIds.run(new Map(), async () => {
    await primeLegacyRowIds(rows, workspace.id)
    for (const change of rows) {
      let projects: string[] = []
      try {
        projects = (await projectsTouchedBy(change, ctx)).filter(Boolean)
      } catch {
        continue
      }
      for (const projectId of projects) {
        const access = await projectAccess(ctx, projectId)
        if (access.inWorkspace && !access.viewer) return true
      }
    }
    return false
  })
}


/**
 * 第 41 輪：日誌「正在做的事」轉成任務時，任務記著它從哪一行來（payload.agenda.lineLink = { day, bid }）。
 *   - 只有建立的人能設或改；別人送來的沿用資料庫現值（不能把別人的任務接到自己的行，也不能拆掉）。
 *   - 只收 { day, bid } 兩個欄位：不讓原文或其他欄位跟著連結進到公司物件。
 *   - 指向建立者私人日誌（個人空間）裡的行一律丟掉：私人日誌的行不轉任務（畫面上不出現這個動作，伺服器再擋）。
 */
async function agendaLineLink(
  next: Record<string, unknown>,
  before: Record<string, unknown>,
  existingDoc: { authorKey: string | null } | null,
  ctx: ApplyContext,
): Promise<void> {
  const prev = before.lineLink && typeof before.lineLink === "object" ? (before.lineLink as Record<string, unknown>) : null
  const creator = !existingDoc || existingDoc.authorKey === ctx.actorKey
  if (!("lineLink" in next) || !creator) {
    if (prev) next.lineLink = prev
    else delete next.lineLink
    return
  }
  const raw = next.lineLink && typeof next.lineLink === "object" ? (next.lineLink as Record<string, unknown>) : null
  const day = raw && typeof raw.day === "string" ? raw.day.slice(0, 10) : ""
  const bid = raw && typeof raw.bid === "string" ? raw.bid.slice(0, 80) : ""
  const onDate = toDateOnly(day)
  // 日期要是真的那一天（2026-13-45、2026-02-30 之類的丟掉）
  if (!onDate || Number.isNaN(onDate.getTime()) || onDate.toISOString().slice(0, 10) !== day || !bid) {
    delete next.lineLink
    return
  }
  if (prev && prev.day === day && prev.bid === bid) {
    next.lineLink = { day, bid }
    return
  }
  const privatePage = await q().operatingJournalEntry.findFirst({
    where: { workspaceId: ctx.workspaceId, authorId: ctx.profileId, onDate, visibility: "private" },
    select: { blocks: true },
  })
  const inPrivate = Array.isArray(privatePage?.blocks) && (privatePage.blocks as unknown[]).some((b) => !!b && typeof b === "object" && (b as Record<string, unknown>).id === bid)
  if (inPrivate) delete next.lineLink
  else next.lineLink = { day, bid }
}

/** 議題的結案時間：正數＝已結案，其他（0、負數、非數字）一律 0。守門與 applyDocObject 的「這次重開了」用同一個判斷。 */
function agendaDoneAt(value: unknown): number {
  return Math.max(0, Number(value) || 0)
}

/** 結案拒絕訊息（第 41、45 輪同一句）。第 45 輪合併後只在 agendaStateGuard 判斷一次。 */
const AGENDA_CLOSE_DENIED_R41 = "只有建立的人或負責人可以結案這個議題；其他人請在議題裡「提出結論」。"

/**
 * 第 41 輪安全驗證 1：議題（任務）的結案、重開、到期日，與畫面同一套權限（agCanClose／agReopen／agSetDue）。
 *   - 結案（doneAt 0 → 非 0）：建立者或公司負責人；其他人送了一律拒絕（同第 45 輪，訊息相同）。
 *   - 重開（doneAt 非 0 → 0）：建立者、目前被指派的負責人或公司負責人，而且帶明確意圖（reopenOf／reopenedAt／⌘Z）；
 *     其他的（多半是還沒收到「已結案」的舊副本）結案狀態沿用資料庫值，其他欄位照常寫入，不拒絕。
 *   - 到期日（due，連同延期紀錄 carried）：建立者、目前被指派的負責人或公司負責人；其他人送來的沿用資料庫值。
 *   沒帶這些欄位的寫入視為不動。日誌「正在做的事」連著任務時以任務狀態為準，所以這一層同時守住
 *   「成員打 API 改別人任務 → 間接改到對方日誌那一行」這條路。
 */
function agendaStateGuard(
  next: Record<string, unknown>,
  before: Record<string, unknown>,
  existingDoc: { authorKey: string | null } | null,
  ctx: ApplyContext,
): void {
  if (!existingDoc) return
  const creator = existingDoc.authorKey === ctx.actorKey
  const assignee = typeof before.owner === "string" && before.owner !== "" && before.owner === ctx.actorKey
  const mayManage = creator || assignee || isOwnerActor(ctx)
  const keep = (keys: string[]) => {
    for (const k of keys) {
      if (k in before) next[k] = before[k]
      else delete next[k]
    }
  }
  if (!("doneAt" in next)) keep(["doneAt"])
  // 結案時間一律正數語意（第 45 輪安全複驗：-1、"-5" 不能被當成「仍結案」放行、又被當成重開）
  const doneBefore = agendaDoneAt(before.doneAt)
  const doneNow = agendaDoneAt(next.doneAt)
  if (!doneBefore && doneNow && !creator && !isOwnerActor(ctx)) throw new ForbiddenChangeError(AGENDA_CLOSE_DENIED_R41)
  // 沒有管理權限的人送來的 doneAt 只要與資料庫不同（負數、字串、小數、別的正數）就換回資料庫值
  if (!mayManage && next.doneAt !== before.doneAt) keep(["doneAt", "closedBy", "concBy", "concAt"])
  else if (doneBefore && !doneNow) {
    // 重開要「有權限＋明確意圖」（同第 45 輪）：畫面按「重新開啟」時帶 reopenOf（＝看到的那一次結案時間）或比結案晚的 reopenedAt，
    // 或是通過復原守門的 ⌘Z（第 45 輪加的 ctx.undoing）。只是還沒收到「已結案」的舊副本，結案狀態沿用資料庫值。
    const intent = ctx.undoing === true || Number(next.reopenOf) === doneBefore || Number(next.reopenedAt) > doneBefore
    if (!(mayManage && intent)) keep(["doneAt", "closedBy", "concBy", "concAt"])
  }
  // 存進去的也是正數語意（沒結案＝0）；換回資料庫值的照原樣
  if ("doneAt" in next && next.doneAt !== before.doneAt) next.doneAt = agendaDoneAt(next.doneAt)
  if (!("due" in next)) keep(["due"])
  const dueChanged = String(next.due ?? "") !== String(before.due ?? "")
  const carriedChanged = JSON.stringify(next.carried ?? []) !== JSON.stringify(before.carried ?? [])
  if ((dueChanged || carriedChanged) && !mayManage) keep(["due", "carried"])
}
