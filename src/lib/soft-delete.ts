/**
 * 全面軟刪除（第 40 輪 Owner #57，G-18 資料面）。
 *
 * 刪除後 30 天內可以還原，所以「刪除」不再真的把列拿掉，而是寫 deleted_at／deleted_by_id。
 * 這件事在這裡集中做，而不是逐一改 37 個刪除點與上百個讀取點：`src/lib/db.ts` 匯出的 `db`
 * 是包了一層 Proxy 的 PrismaClient，登記在 SOFT_DELETE_MODELS 的 model 會被改寫：
 *
 *   - 讀（find*／count／aggregate／groupBy）與 update／updateMany：where 自動加「在用」條件
 *     （自己 deleted_at IS NULL＋上層鏈也在用，例如工作 → 專案）。呼叫端 where 已經寫了
 *     deletedAt 就視為明確要求，不再加。
 *   - include／select／_count 的一對多關聯（project.tasks 之類）加同一個條件。
 *   - delete → update、deleteMany → updateMany：設 deletedAt=now、deletedById=目前寫入者。
 *   - upsert／create 打到已軟刪的同一列＝「重建」（Owner D2）：以新內容復活、清掉 deletedAt。
 *
 * 為什麼不用 `$extends({ query })`：query extension 只能改參數再呼叫「同一種」操作，要把
 * delete 換成 update 只能改呼叫 base client，那會跑出 `$transaction` 的交易（另一條連線），
 * 稽核與變更不再是同一個交易。Proxy 讓改寫一律走同一個 client（含 tx），型別也不變。
 *
 * 真的要刪（30 天清除排程、測試清理）用 `hardDeleteDb`（未包的 client），不要在請求路徑用。
 */
import { AsyncLocalStorage } from "node:async_hooks"

import { Prisma } from "@prisma/client"

/* ------------------------------------------------------------------ */
/* 登記表                                                              */
/* ------------------------------------------------------------------ */

type PurgeClass = "hard" | "archive"

type SoftModel = {
  /** 有自己的 deleted_at 欄（沒有的是「只靠上層過濾」的子表，例如專案側表）。 */
  own: boolean
  /** 讀取要不要自動排除。已經自己處理軟刪的舊表（資料夾、留言、聊天）設 false，讀法不變。 */
  reads: boolean
  /** 必填的上層關聯：上層已刪，這一列也看不到（不必寫子列，還原上層就自動回來）。 */
  parent?: { relation: string; model: string }
  /** 30 天後的處理（Owner D1）：hard＝排程可硬刪（正式站要另外開）；archive＝列保留、不再可還原。 */
  purge?: PurgeClass
  /** 主鍵欄位（預設 id）。證據庫一個專案一列，主鍵是 projectId。 */
  pk?: string
}

/** key 是 Prisma model 名稱。 */
export const SOFT_DELETE_MODELS: Record<string, SoftModel> = {
  Occasion: { own: true, reads: true, purge: "hard" },
  Rhythm: { own: true, reads: true, purge: "hard" },
  RhythmSession: { own: true, reads: true, parent: { relation: "rhythm", model: "Rhythm" }, purge: "hard" },
  Project: { own: true, reads: true, purge: "archive" },
  ProjectTask: { own: true, reads: true, parent: { relation: "project", model: "Project" }, purge: "hard" },
  ProjectNote: { own: true, reads: true, parent: { relation: "project", model: "Project" }, purge: "hard" },
  ProjectDeliverable: { own: true, reads: true, parent: { relation: "project", model: "Project" }, purge: "hard" },
  ProjectPhaseNode: { own: true, reads: true, parent: { relation: "project", model: "Project" }, purge: "hard" },
  ProjectMilestone: { own: true, reads: true, parent: { relation: "phaseNode", model: "ProjectPhaseNode" }, purge: "hard" },
  ProjectObjective: { own: true, reads: true, parent: { relation: "milestone", model: "ProjectMilestone" }, purge: "hard" },
  ProjectPhaseCycle: { own: true, reads: true, parent: { relation: "project", model: "Project" }, purge: "archive" },
  OperatingContract: { own: true, reads: true, parent: { relation: "project", model: "Project" }, purge: "archive" },
  OperatingContractTerm: { own: true, reads: true, parent: { relation: "contract", model: "OperatingContract" }, purge: "archive" },
  OperatingGoal: { own: true, reads: true, purge: "hard" },
  OperatingDecision: { own: true, reads: true, purge: "hard" },
  OperatingJournalEntry: { own: true, reads: true, purge: "hard" },
  OperatingDocument: { own: true, reads: true, purge: "hard" },
  OperatingCommitment: { own: true, reads: true, purge: "hard" },
  OperatingThread: { own: true, reads: true, purge: "hard" },
  OperatingEvidenceRepo: { own: true, reads: true, purge: "hard", pk: "projectId" },
  OperatingCapacityPlan: { own: true, reads: true, purge: "hard" },
  OperatingTimesheet: { own: true, reads: true, purge: "archive" },
  OperatingTransaction: { own: true, reads: true, purge: "archive" },
  OperatingReimbursement: { own: true, reads: true, purge: "archive" },
  OperatingBankEntry: { own: true, reads: true, purge: "archive" },
  OperatingInvoice: { own: true, reads: true, purge: "archive" },
  OperatingPayrollDraft: { own: true, reads: true, purge: "archive" },
  OperatingIntakeItem: { own: true, reads: true, purge: "archive" },
  OperatingCashAccount: { own: true, reads: true, purge: "archive" },
  OperatingRequest: { own: true, reads: true, purge: "hard" },
  OperatingLibraryFile: { own: true, reads: true, purge: "hard" },
  OperatingDocObject: { own: true, reads: true, purge: "hard" },
  OperatingDayLog: { own: true, reads: true, purge: "hard" },
  OperatingTodayIssue: { own: true, reads: true, purge: "hard" },
  OperatingFinanceRhythm: { own: true, reads: true, purge: "hard" },
  OperatingFinanceRhythmRun: { own: true, reads: true, purge: "hard" },
  OperatingReminder: { own: true, reads: true, purge: "hard" },
  // 已經自己軟刪的表：只補「30 天內還原」與刪除者，讀法不動（各自的讀取本來就寫了 deletedAt）。
  OperatingComment: { own: true, reads: false, purge: "archive" },
  ProjectFolder: { own: true, reads: false, purge: "archive" },
  ProjectChatChannel: { own: true, reads: false, purge: "archive" },
  ProjectChatMessage: { own: true, reads: false, purge: "archive" },
  // 只靠上層過濾的子表（沒有自己的 deleted_at）。
  OperatingProjectProfile: { own: false, reads: true, parent: { relation: "project", model: "Project" }, pk: "projectId" },
  ProjectDriveLink: { own: false, reads: true, parent: { relation: "project", model: "Project" } },
  ProjectAccessGrant: { own: false, reads: true, parent: { relation: "project", model: "Project" } },
}

/**
 * 一對多關聯（include／select／_count 要加條件的那些），由 schema.prisma 產生；
 * `scripts/check-soft-delete.mjs` 會比對 schema，漏登記就失敗。
 */
export const SOFT_DELETE_LIST_RELATIONS: Record<string, Record<string, string>> = {
  OperatingContract: { terms: "OperatingContractTerm", phaseCycles: "ProjectPhaseCycle" },
  OperatingGoal: { projects: "OperatingProjectProfile" },
  Profile: { projects: "Project", grantedProjectAccess: "ProjectAccessGrant" },
  Project: {
    tasks: "ProjectTask",
    notes: "ProjectNote",
    deliverables: "ProjectDeliverable",
    phaseNodes: "ProjectPhaseNode",
    contracts: "OperatingContract",
    occasions: "Occasion",
    rhythms: "Rhythm",
    commitments: "OperatingCommitment",
    todayIssues: "OperatingTodayIssue",
    accessGrants: "ProjectAccessGrant",
    phaseCycles: "ProjectPhaseCycle",
    driveLinks: "ProjectDriveLink",
  },
  ProjectDeliverable: { children: "ProjectDeliverable" },
  ProjectFolder: { milestones: "ProjectMilestone" },
  ProjectMilestone: { objectives: "ProjectObjective", tasks: "ProjectTask" },
  ProjectObjective: { tasks: "ProjectTask" },
  ProjectPhaseCycle: { stages: "ProjectPhaseNode" },
  ProjectPhaseNode: { milestones: "ProjectMilestone" },
  Rhythm: { sessions: "RhythmSession" },
  Workspace: { projects: "Project", rhythms: "Rhythm", occasions: "Occasion" },
  WorkspaceMembership: { projectGrants: "ProjectAccessGrant" },
}

/** 登記表的主鍵欄位名稱。 */
export function primaryKeyOf(model: string): string {
  return SOFT_DELETE_MODELS[model]?.pk ?? "id"
}

/** 還原期限（Owner #57）。 */
export const SOFT_DELETE_RESTORE_DAYS = 30

/* ------------------------------------------------------------------ */
/* 目前這筆寫入的情境（誰在刪、是不是還原模式）                          */
/* ------------------------------------------------------------------ */

export type SoftDeleteScope = {
  actorProfileId?: string | null
  /** 重建（同一個業務代號打到已刪的列）時記下 model 名稱，交給稽核。 */
  revived?: string[]
  /**
   * 重建之前的權限檢查（安全線 H1）：同代號重建＝復活一列，誰能復活要跟「還原」同一條規則。
   * 丟錯就不復活、整筆命令失敗。沒設定（負責人、命令管線以外的寫入）照舊。
   */
  beforeRevive?: (model: string, key: unknown) => Promise<void>
  restore?: {
    since: Date
    /** 有值＝只能還原這個人刪的（成員）；null＝負責人，不限刪除者。 */
    deletedBy: string | null
    /** 還原的人：私人列一律只有作者本人、而且是本人刪的才能還原（#60）。 */
    who: { profileId: string; actorKey: string }
    restored: Array<{ model: string; ids: string[] }>
  }
}

type Row = Record<string, unknown>
const payloadSpace = (row: Row) => ((row.payload ?? {}) as Row).space

/**
 * 私人列（Owner #60「私人物件只有本人」）：逐列判斷，不靠集合。符合的列只有作者本人、而且是本人刪的才能還原；
 * 負責人也不行。別人試的結果與「找不到」完全一樣（不洩漏這個代號有沒有私人列被刪過）。
 */
export const PRIVATE_ROWS: Record<string, { isPrivate: (row: Row) => boolean; isAuthor: (row: Row, who: { profileId: string; actorKey: string }) => boolean }> = {
  OperatingJournalEntry: { isPrivate: (row) => row.visibility === "private", isAuthor: (row, who) => row.authorId === who.profileId },
  OperatingDayLog: { isPrivate: () => true, isAuthor: (row, who) => row.actorKey === who.actorKey },
  // 第 26j 輪（Owner #85）：上傳的人以 Profile 為準；舊列（沒有 Profile）退回席位
  OperatingLibraryFile: {
    isPrivate: (row) => row.space === "private" || row.space === "personal",
    isAuthor: (row, who) => (typeof row.authorProfileId === "string" && row.authorProfileId ? row.authorProfileId === who.profileId : row.authorKey === who.actorKey),
  },
  OperatingDocObject: {
    isPrivate: (row) => row.visibility === "private" || payloadSpace(row) === "personal" || payloadSpace(row) === "private",
    isAuthor: (row, who) => row.authorKey === who.actorKey,
  },
  ProjectFolder: { isPrivate: (row) => row.space === "personal" || row.space === "private", isAuthor: (row, who) => row.createdByProfileId === who.profileId },
}

const scopeStore = new AsyncLocalStorage<SoftDeleteScope>()

/** 命令管線以外用同一個主鍵重建已刪的列（安全線 H1：預設拒絕）。 */
export class SoftDeleteReviveRefusedError extends Error {
  constructor(model: string) {
    super(`refusing to revive a soft-deleted ${model} row outside a soft-delete scope`)
    this.name = "SoftDeleteReviveRefusedError"
  }
}

export function withSoftDeleteScope<T>(scope: SoftDeleteScope, fn: () => Promise<T>): Promise<T> {
  return scopeStore.run(scope, fn)
}

export function currentSoftDeleteScope(): SoftDeleteScope | undefined {
  return scopeStore.getStore()
}

/* ------------------------------------------------------------------ */
/* where 改寫                                                          */
/* ------------------------------------------------------------------ */

type Args = Record<string, unknown> | undefined
type Where = Record<string, unknown>

/** 「在用」條件：自己沒被刪＋上層鏈也沒被刪。 */
export function liveFilter(model: string): Where {
  const spec = SOFT_DELETE_MODELS[model]
  if (!spec) return {}
  const filter: Where = {}
  if (spec.own) filter.deletedAt = null
  if (spec.parent) {
    const parent = liveFilter(spec.parent.model)
    if (Object.keys(parent).length) filter[spec.parent.relation] = parent
  }
  return filter
}

function mergeWhere(where: unknown, filter: Where): Where {
  if (!Object.keys(filter).length) return (where as Where) ?? {}
  if (!where || typeof where !== "object") return { ...filter }
  const w = where as Where
  const and = w.AND === undefined ? [] : Array.isArray(w.AND) ? w.AND : [w.AND]
  return { ...w, AND: [...and, filter] }
}

function mentionsDeletedAt(where: unknown): boolean {
  return !!where && typeof where === "object" && "deletedAt" in (where as Where)
}

/** include／select 樹裡的一對多關聯加「在用」條件（遞迴到下一層）。 */
function withLiveRelations(model: string, node: unknown): unknown {
  if (!node || typeof node !== "object") return node
  const relations = SOFT_DELETE_LIST_RELATIONS[model] ?? {}
  const out: Record<string, unknown> = { ...(node as Record<string, unknown>) }
  for (const [field, value] of Object.entries(out)) {
    if (field === "_count" && value && typeof value === "object") {
      const count = value as Record<string, unknown>
      if (count.select && typeof count.select === "object") {
        const sel: Record<string, unknown> = { ...(count.select as Record<string, unknown>) }
        for (const [rel, v] of Object.entries(sel)) {
          const target = relations[rel]
          if (!target || !SOFT_DELETE_MODELS[target]?.reads || !v) continue
          const base = v === true ? {} : (v as Record<string, unknown>)
          sel[rel] = mentionsDeletedAt(base.where) ? base : { ...base, where: mergeWhere(base.where, liveFilter(target)) }
        }
        out._count = { ...count, select: sel }
      }
      continue
    }
    const target = relations[field]
    if (!target || !value) continue
    const spec = SOFT_DELETE_MODELS[target]
    const base = value === true ? {} : (value as Record<string, unknown>)
    const next: Record<string, unknown> = { ...base }
    if (spec?.reads && !mentionsDeletedAt(base.where)) next.where = mergeWhere(base.where, liveFilter(target))
    if (next.include) next.include = withLiveRelations(target, next.include)
    if (next.select) next.select = withLiveRelations(target, next.select)
    out[field] = next
  }
  return out
}

/* ------------------------------------------------------------------ */
/* Proxy                                                               */
/* ------------------------------------------------------------------ */

const READ_OPS = new Set([
  "findMany",
  "findFirst",
  "findFirstOrThrow",
  "findUnique",
  "findUniqueOrThrow",
  "count",
  "aggregate",
  "groupBy",
])

type Delegate = Record<string, (args?: Args) => unknown>

function modelOf(delegateName: string): string {
  return delegateName.charAt(0).toUpperCase() + delegateName.slice(1)
}

let scalarCache: Map<string, Set<string>> | null = null
/** create 裡的純量欄位（重建時當成 update 寫回，等價於「硬刪後重建」）。 */
function scalarFields(model: string): Set<string> | null {
  if (!scalarCache) {
    scalarCache = new Map()
    const models = (Prisma as unknown as { dmmf?: { datamodel?: { models?: Array<{ name: string; fields: Array<{ name: string; kind: string }> }> } } })
      .dmmf?.datamodel?.models
    for (const m of models ?? []) {
      scalarCache.set(m.name, new Set(m.fields.filter((f) => f.kind === "scalar" || f.kind === "enum").map((f) => f.name)))
    }
  }
  return scalarCache.get(model) ?? null
}

function stamp(): Record<string, unknown> {
  return { deletedAt: new Date(), deletedById: scopeStore.getStore()?.actorProfileId ?? null }
}

function isDeleteStamp(data: unknown): boolean {
  if (!data || typeof data !== "object") return false
  const value = (data as Record<string, unknown>).deletedAt
  return value !== undefined && value !== null
}

/** 還原模式：把這次刪除條件選到的、30 天內刪的（成員只限自己刪的）列清回在用。 */
async function reviveMatching(delegate: Delegate, model: string, where: unknown): Promise<{ count: number }> {
  const restore = scopeStore.getStore()?.restore
  if (!restore) return { count: 0 }
  const scoped: Where = { ...((where as Where) ?? {}), deletedAt: { gte: restore.since } }
  const rows = (await delegate.findMany({ where: scoped })) as Row[]
  const privacy = PRIVATE_ROWS[model]
  const ids = rows
    .filter((row) => {
      if (privacy?.isPrivate(row)) return privacy.isAuthor(row, restore.who) && row.deletedById === restore.who.profileId
      return !restore.deletedBy || row.deletedById === restore.deletedBy
    })
    .map((row) => String(row[primaryKeyOf(model)]))
  if (!ids.length) return { count: 0 }
  // 安全線 H2：並行的兩個還原都讀到「已刪」時，只有先提交的那個真的把列清回在用。
  // 條件加上 deletedAt 不為空（後到的交易等到列鎖後重新評估條件，會更新 0 筆），更新 0 筆的那一列就當作找不到、
  // 不記進 restored——否則兩個還原都成功、各留一筆還原紀錄。逐列更新才知道哪幾列是這次真的清回來的。
  const revived: string[] = []
  for (const id of ids) {
    const done = (await delegate.updateMany({ where: { [primaryKeyOf(model)]: id, deletedAt: { not: null } }, data: { deletedAt: null, deletedById: null } })) as { count: number }
    if (done.count > 0) revived.push(id)
  }
  if (!revived.length) return { count: 0 }
  restore.restored.push({ model, ids: revived })
  return { count: revived.length }
}

function wrapDelegate(delegate: Delegate, model: string): Delegate {
  const spec = SOFT_DELETE_MODELS[model]
  return new Proxy(delegate, {
    get(target, prop, receiver) {
      const original = Reflect.get(target, prop, receiver)
      if (typeof prop !== "string" || typeof original !== "function" || !spec) return original
      const call = (args?: Args) => (original as (a?: Args) => unknown).call(target, args)
      const scope = () => scopeStore.getStore()

      if (READ_OPS.has(prop)) {
        return (args?: Args) => {
          if (scope()?.restore || !spec.reads) return call(args)
          const next: Record<string, unknown> = { ...(args ?? {}) }
          if (!mentionsDeletedAt(next.where)) next.where = mergeWhere(next.where, liveFilter(model))
          if (next.include) next.include = withLiveRelations(model, next.include)
          if (next.select) next.select = withLiveRelations(model, next.select)
          return call(next)
        }
      }

      if (prop === "delete" || prop === "deleteMany") {
        if (!spec.own) return original
        return (args?: Args) => {
          const where = args?.where
          if (scope()?.restore) return reviveMatching(target, model, where)
          const live = mentionsDeletedAt(where) ? (where as Where) : { ...((where as Where) ?? {}), deletedAt: null }
          if (prop === "deleteMany") return target.updateMany({ where: live, data: stamp() })
          const rest: Record<string, unknown> = { ...(args ?? {}) }
          delete rest.where
          return target.update({ ...rest, where: live, data: stamp() })
        }
      }

      if (prop === "update" || prop === "updateMany") {
        return (args?: Args) => {
          const data = args?.data
          // 已經自己軟刪的舊表（資料夾、留言、聊天）以 update 設 deletedAt：補刪除者；還原模式下改成復活。
          if (spec.own && isDeleteStamp(data)) {
            if (scope()?.restore) return reviveMatching(target, model, args?.where)
            const d = data as Record<string, unknown>
            const stamped = "deletedById" in d ? d : { ...d, deletedById: scope()?.actorProfileId ?? null }
            return call({ ...(args ?? {}), data: stamped })
          }
          if (scope()?.restore || !spec.reads || mentionsDeletedAt(args?.where)) return call(args)
          return call({ ...(args ?? {}), where: mergeWhere(args?.where, liveFilter(model)) })
        }
      }

      if ((prop === "upsert" || prop === "create") && spec.own && spec.reads) {
        return async (args?: Args) => {
          if (scope()?.restore) return call(args)
          const pk = primaryKeyOf(model)
          const createKey = (args?.data as Record<string, unknown> | undefined)?.[pk]
          const unique: unknown = prop === "upsert" ? args?.where : createKey ? { [pk]: createKey } : null
          if (!unique) return call(args)
          const buried = (await target.findUnique({ where: { ...(unique as Where), deletedAt: { not: null } }, select: { [pk]: true } })) as Record<string, unknown> | null
          if (!buried) return call(args)
          // 預設拒絕（安全線 H1）：重建＝復活，只在設了軟刪除範圍的寫入路徑（命令管線）裡才做，並先過 beforeRevive；
          // 管線外用自帶主鍵 create／upsert 打到已刪的列一律丟錯，日後新增的寫入路徑不會默默失去守門。
          const active = scope()
          if (!active) throw new SoftDeleteReviveRefusedError(model)
          await active.beforeRevive?.(model, buried[pk])
          // 同一個業務代號重建（Owner D2）：以新內容復活。create 的純量欄位一起寫回，
          // 等價於「硬刪後重新建立」（作者等欄位以這次為準），子列也跟著回來。
          scope()?.revived?.push(model)
          const createData = (prop === "upsert" ? args?.create : args?.data) as Record<string, unknown>
          const scalars = scalarFields(model)
          const fromCreate: Record<string, unknown> = {}
          for (const [k, v] of Object.entries(createData ?? {})) {
            if (k === pk) continue
            if (!scalars || scalars.has(k)) fromCreate[k] = v
          }
          const update = { ...fromCreate, ...((prop === "upsert" ? args?.update : {}) as Record<string, unknown>), deletedAt: null, deletedById: null }
          const rest: Record<string, unknown> = { ...(args ?? {}) }
          delete rest.create
          delete rest.update
          delete rest.data
          return target.update({ ...rest, where: { [pk]: buried[pk] }, data: update })
        }
      }

      return original
    },
  })
}

const clientProxies = new WeakMap<object, unknown>()

/** 把 PrismaClient（或交易用的 tx client）包成會軟刪的版本。型別不變。 */
export function withSoftDelete<T extends object>(client: T): T {
  const cached = clientProxies.get(client)
  if (cached) return cached as T
  const delegates = new Map<string, Delegate>()
  const proxy = new Proxy(client, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver)
      if (prop === "$transaction" && typeof value === "function") {
        return (arg: unknown, options?: unknown) =>
          typeof arg === "function"
            ? (value as (a: unknown, o?: unknown) => unknown).call(target, (tx: object) => (arg as (t: object) => unknown)(withSoftDelete(tx)), options)
            : (value as (a: unknown, o?: unknown) => unknown).call(target, arg, options)
      }
      if (typeof prop !== "string" || prop.startsWith("$") || prop.startsWith("_") || !value || typeof value !== "object") return value
      const model = modelOf(prop)
      if (!SOFT_DELETE_MODELS[model]) return value
      let wrapped = delegates.get(prop)
      if (!wrapped) {
        wrapped = wrapDelegate(value as Delegate, model)
        delegates.set(prop, wrapped)
      }
      return wrapped
    },
  })
  clientProxies.set(client, proxy)
  return proxy as T
}

/** model 名稱 → client 上的屬性名（OperatingDayLog → operatingDayLog）。 */
export function delegateNameOf(model: string): string {
  return model.charAt(0).toLowerCase() + model.slice(1)
}
