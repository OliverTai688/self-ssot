import "server-only"

import { createHash, randomUUID } from "node:crypto"

import type { Prisma } from "@prisma/client"

import { db } from "@/lib/db"
import { isOwnerSeat } from "@/lib/ai/object-access"
import {
  cleanCompanyHabits,
  cleanHabits,
  cleanToolsetList,
  COMPANY_HABIT_FIELDS,
  DEFAULT_HABITS,
  extractCandidates,
  HABIT_FIELDS,
  HABIT_SUGGESTIONS,
  HABITS_COMPANY_KEY,
  HABITS_USER_KEY,
  habitsPromptBlock,
  isMemoryScope,
  isToolsetGroupId,
  MEMORY_MAX_CANDIDATES,
  MEMORY_MAX_CHARS,
  MEMORY_MAX_PER_TURN,
  memoryHash,
  memoryPromptBlock,
  normalizeMemory,
  presetGroups,
  suggestHabits,
  TOOLSET_GROUPS,
  TOOLSETS_OFF_KEY,
  type CompanyHabits,
  type Habits,
  type MemoryScope,
  type ToolsetGroupId,
} from "@/lib/ai/memory/memory"
import { TOOL_LIBRARY, toolSensitivityByName, type ToolSensitivity } from "@/lib/ai/tool-library/registry"
import { interviewClientFromEnv } from "@/lib/ai/tool-library/toolsets/interview"
import { journalAiProvider } from "@/lib/ai/journal-ai/runner"
import { DEFAULT_ORG_KEY } from "@/lib/services/operating-settings.service"
import { loadOperatingStoreWithPrivacy } from "@/lib/services/operating-store.service"
import { memberProjectIds } from "@/lib/services/operating-store-scope"
import { getYuanzhanSeats } from "@/lib/auth/yuanzhan-actor"

import { AiForbiddenError, AiNotFoundError, AiStateError, sharePreview, visibleSession, type AiActor } from "./operating-ai.service"

/**
 * AI 長期記憶、技能（工具組開關）、對話習慣（新版介面 A-06～A-08，PLN-077 第 19 輪）。
 *
 * 記憶的權限（伺服器才是權威，畫面只照著畫）：
 *   personal  只有主人看得到、用得到、改得到。共享對話裡的提問不用私人記憶（答案大家都看得到）。
 *   project   看得到那個專案的人用得到（成員：自己參與的專案）；只有負責人能建立與管理。
 *   company   全公司用得到；只有負責人能建立與管理。成員只能看、不能改。
 *   finance   只在負責人自己的金流對話裡用（#26 不跨人分享、金流對話不能分享）；只有負責人看得到。
 *   candidate／rejected  只有主人看得到（AI 從對話抽出、等你確認的；按「記住」才生效）。
 *
 * 看不到的記憶一律回「找不到」（404、不帶內容），讀、改、刪、停用都一樣。
 * 來源規則：讀過私人資料（私人日誌、私人檔案、私人連結…）或訪談的對話學到的，只能是私人記憶；
 * 金流對話學到的只能是金流記憶；研究訪談本來就不給工具（toolsets/interview.ts），也就不會出現在對話裡。
 */

const AiMemoryForbiddenError = AiForbiddenError

type MemoryRow = NonNullable<Awaited<ReturnType<typeof db.operatingAiMemory.findFirst>>>

export type AiMemoryView = {
  id: string
  body: string
  scope: MemoryScope
  projectRef: string | null
  status: string
  ownerKey: string
  isMine: boolean
  /** 這個人能不能改、停用、刪除（畫面只照著顯示按鈕；伺服器每次都再查） */
  canManage: boolean
  source: { kind: string; ref: string | null; label: string; messageId: string | null }
  useCount: number
  lastUsedAt: string | null
  createdAt: string
  confirmedAt: string | null
}

const SOURCE_KINDS = new Set(["said", "conversation", "close"]) // personal_ai 不在這裡：公司 AI 這一側不能建立個人 AI 的記憶

function ownerSeat(actor: AiActor): boolean {
  return isOwnerSeat(actor.seatKey)
}

/**
 * 成員「參與」哪些專案（專案負責人、有自己的工作、被加進成員）：與專案備註、專案檔案同一條
 * （operating-store-scope.ts 的 memberProjectIds）。專案清單本身成員都看得到，所以不能只看清單。負責人＝全部（null）。
 */
async function visibleProjects(actor: AiActor): Promise<Set<string> | null> {
  if (ownerSeat(actor)) return null
  const profile = await db.profile.findUnique({ where: { id: actor.profileId }, select: { email: true } })
  const email = profile?.email?.trim().toLowerCase() ?? ""
  const seatKeys = getYuanzhanSeats().filter((s) => s.email === email).map((s) => s.actor)
  if (!seatKeys.length) return new Set()
  const { store } = await loadOperatingStoreWithPrivacy(actor.workspaceId, actor.profileId)
  return memberProjectIds(store as unknown as Record<string, unknown>, seatKeys)
}

type Lens = { actor: AiActor; owner: boolean; projects: Set<string> | null }

async function lensFor(actor: AiActor, needProjects = true): Promise<Lens> {
  return { actor, owner: ownerSeat(actor), projects: needProjects ? await visibleProjects(actor) : new Set() }
}

/**
 * 個人 AI 學到或記下的（source_kind＝personal_ai，第 35 輪 A-15）：公司 AI 一律看不到、用不到、改不到，
 * 連主人自己在公司 AI 這一側也一樣（「公司 AI 也讀不到這裡」）。它們只走 personal-ai-store.service.ts。
 */
const PERSONAL_AI_SOURCE = "personal_ai"
/** 給 Prisma where 用：排除個人 AI 的記憶。 */
const NOT_PERSONAL_AI = { NOT: { sourceKind: PERSONAL_AI_SOURCE } } as const

function canSee(l: Lens, r: MemoryRow): boolean {
  if (r.deletedAt || r.workspaceId !== l.actor.workspaceId) return false
  if (r.sourceKind === PERSONAL_AI_SOURCE) return false
  const mine = r.ownerId === l.actor.profileId
  if (r.status === "candidate" || r.status === "rejected") return mine
  if (r.scope === "personal") return mine
  if (r.scope === "finance") return l.owner && mine
  if (r.scope === "company") return true
  if (r.scope === "project") return l.owner || (!!r.projectRef && !!l.projects?.has(r.projectRef))
  return false
}

function canManage(l: Lens, r: MemoryRow): boolean {
  if (!canSee(l, r)) return false
  if (r.status === "candidate" || r.scope === "personal") return r.ownerId === l.actor.profileId
  return l.owner
}

function toView(l: Lens, r: MemoryRow): AiMemoryView {
  return {
    id: r.id,
    body: r.body,
    scope: isMemoryScope(r.scope) ? r.scope : "personal",
    projectRef: r.projectRef,
    status: r.status,
    ownerKey: r.ownerKey,
    isMine: r.ownerId === l.actor.profileId,
    canManage: canManage(l, r),
    // 「你說的」要看是誰在讀：別人讀到的是「<席位> 在 12/06 說的」（畫面再換成名字）
    source: { kind: r.sourceKind, ref: r.sourceRef, label: r.sourceKind === "said" ? `${r.ownerId === l.actor.profileId ? "你" : r.ownerKey + " "}在 ${taipeiMd(r.createdAt)} 說的` : r.sourceLabel, messageId: r.sourceMessageId },
    useCount: r.useCount,
    lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
    confirmedAt: r.confirmedAt?.toISOString() ?? null,
  }
}

/** 讀得到的那一筆；看不到與不存在回同一句話，不帶內容。 */
async function seeable(l: Lens, id: string): Promise<MemoryRow> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new AiNotFoundError("找不到這則記憶。")
  const row = await db.operatingAiMemory.findFirst({ where: { id, workspaceId: l.actor.workspaceId, deletedAt: null, ...NOT_PERSONAL_AI } })
  if (!row || !canSee(l, row)) throw new AiNotFoundError("找不到這則記憶。")
  return row
}

/* ---------- 讀 ---------- */

export async function listMemories(actor: AiActor): Promise<{ memories: AiMemoryView[]; isOwner: boolean }> {
  const l = await lensFor(actor)
  const rows = await db.operatingAiMemory.findMany({
    where: {
      workspaceId: actor.workspaceId,
      deletedAt: null,
      status: { not: "rejected" },
      ...NOT_PERSONAL_AI,
      OR: [{ ownerId: actor.profileId }, { scope: { in: ["company", "project"] }, status: { in: ["active", "disabled"] } }],
    },
    orderBy: [{ updatedAt: "desc" }],
    take: 500,
  })
  return { memories: rows.filter((r) => canSee(l, r)).map((r) => toView(l, r)), isOwner: l.owner }
}

/** 右側「這個對話用到的記憶」＋「新學到、等你確認」。別人的私人記憶只給數字，不給內容。 */
export async function sessionMemories(actor: AiActor, sessionId: string) {
  await visibleSession(actor, sessionId)
  const l = await lensFor(actor)
  const uses = await db.operatingAiMemoryUse.findMany({ where: { sessionId }, orderBy: { usedAt: "desc" }, take: 400, include: { memory: true } })
  const used = new Map<string, AiMemoryView & { lastUsedHere: string; messageIds: string[] }>()
  const hidden = new Set<string>()
  const byMessage: Record<string, string[]> = {}
  for (const u of uses) {
    if (!canSee(l, u.memory)) {
      hidden.add(u.memoryId)
      continue
    }
    ;(byMessage[u.messageId] ??= []).push(u.memoryId)
    const cur = used.get(u.memoryId)
    if (cur) cur.messageIds.push(u.messageId)
    else used.set(u.memoryId, { ...toView(l, u.memory), lastUsedHere: u.usedAt.toISOString(), messageIds: [u.messageId] })
  }
  const candidates = await db.operatingAiMemory.findMany({
    where: { workspaceId: actor.workspaceId, ownerId: actor.profileId, status: "candidate", deletedAt: null, sourceRef: sessionId, ...NOT_PERSONAL_AI },
    orderBy: { createdAt: "desc" },
    take: MEMORY_MAX_CANDIDATES,
  })
  return { used: [...used.values()], hiddenUsed: hidden.size, byMessage, candidates: candidates.map((r) => toView(l, r)), isOwner: l.owner }
}

/** 一則記憶用在哪些對話（全部記憶表列內展開）：只列這個人讀得到的對話。 */
export async function memoryUses(actor: AiActor, id: string) {
  const l = await lensFor(actor)
  await seeable(l, id)
  const uses = await db.operatingAiMemoryUse.findMany({ where: { memoryId: id }, orderBy: { usedAt: "desc" }, take: 50 })
  const sessions = await db.operatingAiSession.findMany({
    where: {
      id: { in: [...new Set(uses.map((u) => u.sessionId))] },
      workspaceId: actor.workspaceId,
      deletedAt: null,
      OR: [{ ownerId: actor.profileId }, { sharedAt: { not: null }, NOT: { agent: "cashflow" } }],
    },
    select: { id: true, title: true },
  })
  const title = new Map(sessions.map((s) => [s.id, s.title]))
  const seen = new Set<string>()
  const out: Array<{ sessionId: string; title: string; at: string }> = []
  for (const u of uses) {
    if (!title.has(u.sessionId) || seen.has(u.sessionId)) continue
    seen.add(u.sessionId)
    out.push({ sessionId: u.sessionId, title: title.get(u.sessionId)!, at: u.usedAt.toISOString() })
  }
  return { uses: out, hidden: new Set(uses.map((u) => u.sessionId)).size - out.length }
}

/* ---------- 寫：範圍與來源規則 ---------- */

type SourceInput = { kind?: unknown; sessionId?: unknown; messageId?: unknown }

/**
 * 決定一則記憶可以是哪個範圍。回傳修正後的 { scope, source }，或丟錯。
 *   - 公司／專案／金流：只有負責人
 *   - 金流對話學到的 → 只能是金流記憶；不是金流對話 → 不能選金流
 *   - 讀過私人資料或訪談的對話學到的 → 只能是私人記憶
 */
async function resolveScope(actor: AiActor, scope: MemoryScope, projectRef: string | null, src: SourceInput) {
  const kind = typeof src.kind === "string" && SOURCE_KINDS.has(src.kind) ? src.kind : "said"
  const sessionId = typeof src.sessionId === "string" && /^[0-9a-f-]{36}$/i.test(src.sessionId) ? src.sessionId : null
  const messageId = typeof src.messageId === "string" && /^[0-9a-f-]{36}$/i.test(src.messageId) ? src.messageId : null
  let label = kind === "said" ? `你在 ${taipeiMd(new Date())} 說的` : ""
  let agent: string | null = null
  let fromPrivate = false
  if (kind !== "said") {
    if (!sessionId) throw new AiStateError("要說明學自哪個對話。")
    const session = await visibleSession(actor, sessionId)
    agent = session.agent
    label = `${session.agent === "cashflow" ? "月結對話" : "對話"}「${session.title.slice(0, 24)}」${taipeiMd(session.createdAt)}`
    if (messageId) {
      const msg = await db.operatingAiMessage.findFirst({ where: { id: messageId, sessionId }, select: { id: true } })
      if (!msg) throw new AiNotFoundError("找不到這個對話。")
    }
    if (scope !== "personal" && scope !== "finance") {
      // 已分享的對話本來就是公司看得到的內容；沒分享的，用分享前清單同一條規則判斷有沒有私人資料
      if (!session.sharedAt) {
        if (session.ownerId !== actor.profileId) throw new AiNotFoundError("找不到這個對話。")
        fromPrivate = (await sharePreview(actor, sessionId)).privateItems.length > 0
      }
      // 依工具的資料類別判斷（registry.ts TOOL_SENSITIVITY），不比對字串：用過訪談、金流或沒登記的工具 → 只能私人
      const kinds = await conversationDataKinds(sessionId)
      if (kinds.has("interview") || kinds.has("private") || kinds.has("finance")) fromPrivate = true
    }
  }
  if (scope !== "personal" && !ownerSeat(actor)) throw new AiMemoryForbiddenError("公司、專案與金流記憶只有負責人能建立與管理；你的記憶會是私人的。")
  if (agent === "cashflow" && scope !== "finance") throw new AiMemoryForbiddenError("金流對話學到的只能記成金流記憶（只給負責人，不跨人分享）。")
  if (scope === "finance" && agent !== "cashflow") throw new AiMemoryForbiddenError("金流記憶只能從金流對話記。")
  if (fromPrivate && (scope === "company" || scope === "project")) throw new AiMemoryForbiddenError("這個對話讀過私人資料或訪談，學到的只能記成私人記憶。")
  if (scope === "project") {
    if (!projectRef || !/^[A-Za-z0-9_-]{1,120}$/.test(projectRef)) throw new AiStateError("專案記憶要選一個專案。")
    const exists = await db.operatingProjectProfile.findFirst({ where: { workbenchRef: projectRef }, select: { workbenchRef: true } })
    if (!exists) throw new AiStateError("找不到這個專案。")
  }
  return { scope, projectRef: scope === "project" ? projectRef : null, kind: agent === "cashflow" ? "close" : kind, sessionId: kind === "said" ? null : sessionId, messageId: kind === "said" ? null : messageId, label }
}

/**
 * 這個對話碰過哪些類別的資料：每一則的每一個步驟（失敗的也算，寧可收緊）照工具的資料類別分，
 * 讀過的引用若是訪談（interview:）或金流（period:）也算進去。
 */
export async function conversationDataKinds(sessionId: string): Promise<Set<ToolSensitivity>> {
  const rows = await db.operatingAiMessage.findMany({ where: { sessionId }, select: { steps: true, sentRefs: true } })
  const kinds = new Set<ToolSensitivity>()
  for (const r of rows) {
    for (const st of Array.isArray(r.steps) ? (r.steps as unknown[]) : []) kinds.add(toolSensitivityByName(st && typeof st === "object" ? (st as { tool?: unknown }).tool : null))
    for (const ref of Array.isArray(r.sentRefs) ? (r.sentRefs as unknown[]) : []) {
      const cite = ref && typeof ref === "object" ? String((ref as { cite?: unknown }).cite ?? "") : ""
      if (cite.startsWith("interview:")) kinds.add("interview")
      if (cite.startsWith("period:")) kinds.add("finance")
    }
  }
  return kinds
}

function taipeiMd(d: Date): string {
  const t = new Date(d.getTime() + 8 * 3600 * 1000)
  return `${t.getUTCMonth() + 1}/${String(t.getUTCDate()).padStart(2, "0")}`
}

function cleanBody(v: unknown): string {
  const body = normalizeMemory(typeof v === "string" ? v : "")
  if (!body) throw new AiStateError("記憶不能是空的。")
  return body.slice(0, MEMORY_MAX_CHARS)
}

async function writeMemoryAudit(actor: AiActor, label: string, detail: string, risk: "low" | "medium" = "low") {
  await db.operatingCommandLog
    .create({
      data: {
        workspaceId: actor.workspaceId,
        clientRefHash: createHash("sha256").update(randomUUID()).digest("hex"),
        actorProfileId: actor.profileId,
        actorKey: actor.seatKey,
        op: "update",
        entity: "AI 記憶",
        label,
        // 稽核只記動作與範圍，不記記憶內容
        detail,
        collections: ["aiMemories"],
        changeCount: 1,
        riskLevel: risk,
      },
    })
    .catch((error) => console.error("[ai-memory] audit failed", error))
}

/** 人按「記住這件事」或「新增記憶」：直接生效（人確認過）。 */
export async function createMemory(actor: AiActor, input: { body?: unknown; scope?: unknown; projectRef?: unknown; source?: SourceInput }): Promise<AiMemoryView> {
  const body = cleanBody(input.body)
  if (input.scope !== undefined && !isMemoryScope(input.scope)) throw new AiStateError("沒有這個範圍。")
  const scope = isMemoryScope(input.scope) ? input.scope : "personal"
  const r = await resolveScope(actor, scope, typeof input.projectRef === "string" ? input.projectRef : null, input.source ?? {})
  const now = new Date()
  const row = await db.operatingAiMemory.create({
    data: {
      workspaceId: actor.workspaceId, ownerId: actor.profileId, ownerKey: actor.seatKey, scope: r.scope, projectRef: r.projectRef, body,
      status: "active", sourceKind: r.kind, sourceRef: r.sessionId, sourceMessageId: r.messageId, sourceLabel: r.label, bodyHash: memoryHash(body),
      confirmedAt: now, confirmedById: actor.profileId,
    },
  })
  await writeMemoryAudit(actor, "記憶 " + row.id.slice(0, 8), `記住（${r.scope}）`, r.scope === "personal" ? "low" : "medium")
  return toView(await lensFor(actor, false), row)
}

/**
 * 改內容、改範圍、記住（候選 → 生效）、先停用、重新啟用、不要（候選 → rejected）。
 * 只有能管理的人能做；看不到的回 404。
 */
export async function updateMemory(actor: AiActor, id: string, patch: { body?: unknown; scope?: unknown; projectRef?: unknown; status?: unknown }): Promise<AiMemoryView> {
  const l = await lensFor(actor)
  const row = await seeable(l, id)
  if (!canManage(l, row)) throw new AiMemoryForbiddenError(row.scope === "company" || row.scope === "project" ? "公司與專案記憶只有負責人能改。" : "只能改自己的記憶。")
  const data: Prisma.OperatingAiMemoryUpdateInput = {}
  if (patch.body !== undefined) {
    const body = cleanBody(patch.body)
    data.body = body
    data.bodyHash = memoryHash(body)
  }
  if (patch.scope !== undefined && !isMemoryScope(patch.scope)) throw new AiStateError("沒有這個範圍。")
  const nextScope = isMemoryScope(patch.scope) ? patch.scope : null
  if (nextScope && (nextScope !== row.scope || (nextScope === "project" && patch.projectRef !== undefined))) {
    const r = await resolveScope(actor, nextScope, typeof patch.projectRef === "string" ? patch.projectRef : row.projectRef, { kind: row.sourceKind === "close" ? "conversation" : row.sourceKind, sessionId: row.sourceRef ?? undefined, messageId: row.sourceMessageId ?? undefined })
    // 範圍改了，主人也跟著換：公司、專案、金流記憶的主人是負責人自己
    data.scope = r.scope
    data.projectRef = r.projectRef
  }
  const status = typeof patch.status === "string" ? patch.status : null
  if (status) {
    if (status === "active") {
      if (row.status === "candidate") {
        data.confirmedAt = new Date()
        data.confirmedById = actor.profileId
      }
      data.status = "active"
      data.disabledAt = null
    } else if (status === "disabled") {
      if (row.status === "candidate") throw new AiStateError("還沒記住的不能停用；不要的話按「不要」。")
      data.status = "disabled"
      data.disabledAt = new Date()
    } else if (status === "rejected") {
      if (row.status !== "candidate") throw new AiStateError("已記住的記憶用停用或刪除。")
      data.status = "rejected"
    } else throw new AiStateError("沒有這個狀態。")
  }
  const updated = await db.operatingAiMemory.update({ where: { id: row.id }, data })
  await writeMemoryAudit(actor, "記憶 " + row.id.slice(0, 8), [status ? `狀態 ${row.status}→${updated.status}` : "", data.scope ? `範圍 ${row.scope}→${updated.scope}` : "", data.body ? "改內容" : ""].filter(Boolean).join("；") || "沒有變更")
  return toView(l, updated)
}

/** 刪除＝不再讀回、不再使用（軟刪除，稽核留著）。 */
export async function deleteMemory(actor: AiActor, id: string): Promise<void> {
  const l = await lensFor(actor)
  const row = await seeable(l, id)
  if (!canManage(l, row)) throw new AiMemoryForbiddenError(row.scope === "company" || row.scope === "project" ? "公司與專案記憶只有負責人能刪。" : "只能刪自己的記憶。")
  await db.operatingAiMemory.update({ where: { id: row.id }, data: { deletedAt: new Date() } })
  await writeMemoryAudit(actor, "記憶 " + row.id.slice(0, 8), `刪除（${row.scope}）`)
}

/** 全部記憶表勾選批次停用：每一筆照單筆的規則查，不能管理的整批不做。 */
export async function disableMemories(actor: AiActor, ids: unknown): Promise<number> {
  const list = Array.isArray(ids) ? [...new Set(ids.filter((x): x is string => typeof x === "string"))].slice(0, 200) : []
  if (!list.length) throw new AiStateError("沒有選任何記憶。")
  const l = await lensFor(actor)
  const rows: MemoryRow[] = []
  for (const id of list) {
    const row = await seeable(l, id)
    if (!canManage(l, row)) throw new AiMemoryForbiddenError("選到的記憶裡有你不能改的。")
    if (row.status === "active") rows.push(row)
  }
  if (rows.length) await db.operatingAiMemory.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { status: "disabled", disabledAt: new Date() } })
  await writeMemoryAudit(actor, `記憶 ${rows.length} 則`, "批次停用")
  return rows.length
}

/* ---------- 用在回答裡 ---------- */

type SessionLike = { id: string; agent: string; ownerId: string; sharedAt: Date | null }

/**
 * 這一輪可以用哪些記憶：只取這個提問者有權使用的。
 *   - 私人：自己的，而且這個對話沒分享（共享對話的答案大家都看得到）
 *   - 公司：全部；專案：看得到那個專案的，而且這個對話沒分享（共享對話只用公司記憶）
 *   - 金流：只在負責人自己的金流對話裡
 */
export async function usableMemories(actor: AiActor, session: SessionLike): Promise<MemoryRow[]> {
  const owner = ownerSeat(actor)
  const finance = session.agent === "cashflow" && owner && session.ownerId === actor.profileId
  const rows = await db.operatingAiMemory.findMany({
    where: {
      workspaceId: actor.workspaceId,
      deletedAt: null,
      status: "active",
      ...NOT_PERSONAL_AI,
      OR: [
        { scope: "company" },
        // 共享對話的答案全公司都看得到（讀者裡有沒參與專案的成員）：只用公司記憶，與共享語料同一條（companyOnly）
        ...(session.sharedAt ? [] : [{ scope: "project" }, { scope: "personal", ownerId: actor.profileId }]),
        ...(finance ? [{ scope: "finance", ownerId: actor.profileId }] : []),
      ],
    },
    orderBy: [{ useCount: "desc" }, { updatedAt: "desc" }],
    take: 200,
  })
  const projects = rows.some((r) => r.scope === "project") ? await visibleProjects(actor) : new Set<string>()
  return rows.filter((r) => r.scope !== "project" || projects === null || (!!r.projectRef && projects.has(r.projectRef))).slice(0, MEMORY_MAX_PER_TURN)
}

/** 這一輪要附在使用者內容後面的記憶與習慣區塊，以及用了哪幾條記憶。 */
export async function turnContext(actor: AiActor, session: SessionLike): Promise<{ text: string; memoryIds: string[] }> {
  const [memories, habits] = await Promise.all([usableMemories(actor, session), habitsFor(actor)])
  const memText = memoryPromptBlock(memories.map((m) => ({ id: m.id, body: m.body, scope: isMemoryScope(m.scope) ? m.scope : "personal" })))
  const habitText = habitsPromptBlock(habits.mine, habits.company)
  return { text: [habitText, memText].filter(Boolean).join("\n\n"), memoryIds: memories.map((m) => m.id) }
}

/** 記下「這一則回答用了哪幾條記憶」，並把用過次數加一。 */
export async function recordMemoryUses(actor: AiActor, sessionId: string, messageId: string, memoryIds: string[]): Promise<void> {
  if (!memoryIds.length) return
  const now = new Date()
  await db.$transaction([
    db.operatingAiMemoryUse.createMany({ data: memoryIds.map((memoryId) => ({ memoryId, sessionId, messageId, actorKey: actor.seatKey, usedAt: now })) }),
    db.operatingAiMemory.updateMany({ where: { id: { in: memoryIds } }, data: { useCount: { increment: 1 }, lastUsedAt: now } }),
  ])
}

/** 回答後，從這個人自己說的話抽出候選（規則、不花錢）。同一句、按過「不要」的、已經記住的都不再提議。 */
export async function proposeCandidates(actor: AiActor, session: SessionLike & { title: string; createdAt: Date }, userText: string, messageId: string): Promise<number> {
  const found = extractCandidates(userText)
  if (!found.length) return 0
  const open = await db.operatingAiMemory.count({ where: { workspaceId: actor.workspaceId, ownerId: actor.profileId, status: "candidate", deletedAt: null, ...NOT_PERSONAL_AI } })
  if (open >= MEMORY_MAX_CANDIDATES) return 0
  const hashes = found.map(memoryHash)
  const existing = new Set(
    (await db.operatingAiMemory.findMany({ where: { workspaceId: actor.workspaceId, ownerId: actor.profileId, bodyHash: { in: hashes }, ...NOT_PERSONAL_AI }, select: { bodyHash: true } })).map((r) => r.bodyHash),
  )
  const cashflow = session.agent === "cashflow"
  const label = `${cashflow ? "月結對話" : "對話"}「${session.title.slice(0, 24)}」${taipeiMd(session.createdAt)}`
  let n = 0
  for (let i = 0; i < found.length && open + n < MEMORY_MAX_CANDIDATES; i++) {
    if (existing.has(hashes[i])) continue
    await db.operatingAiMemory.create({
      data: {
        workspaceId: actor.workspaceId, ownerId: actor.profileId, ownerKey: actor.seatKey, scope: cashflow ? "finance" : "personal", body: found[i],
        status: "candidate", sourceKind: cashflow ? "close" : "conversation", sourceRef: session.id, sourceMessageId: messageId, sourceLabel: label, bodyHash: hashes[i],
      },
    })
    n += 1
  }
  return n
}

/* ---------- 技能：工具組開關 ---------- */

export async function orgToolsetsOff(): Promise<ToolsetGroupId[]> {
  const row = await db.organizationSetting.findUnique({ where: { orgKey_key: { orgKey: DEFAULT_ORG_KEY, key: TOOLSETS_OFF_KEY } } })
  return cleanToolsetList(row?.value)
}

/** 這個對話這一輪關掉的組（負責人關掉的整組＋這個對話自己關掉的）。 */
export async function offGroupsFor(session: { toolsetsOff?: unknown }): Promise<Set<ToolsetGroupId>> {
  return new Set([...(await orgToolsetsOff()), ...cleanToolsetList(session.toolsetsOff)])
}

/** 文件生成不是模型工具：工作模式的「生成文件」按鈕在伺服器這裡擋。 */
export async function assertGroupOn(session: { toolsetsOff?: unknown }, group: ToolsetGroupId): Promise<void> {
  if ((await offGroupsFor(session)).has(group)) throw new AiStateError(`「${TOOLSET_GROUPS.find((g) => g.id === group)?.label ?? group}」這組工具已關閉。`)
}

function interviewLive(): boolean {
  return !!interviewClientFromEnv()
}

/** 工具庫表（A-07-b）：每組的工具、能做到、狀態、誰能用、在哪些預設、公司開關。成員看不到金流那一組。 */
export async function toolLibrary(actor: AiActor) {
  const owner = ownerSeat(actor)
  const off = new Set(await orgToolsetsOff())
  const demo = journalAiProvider() === "mock"
  const presets: Record<ToolsetGroupId, string[]> = { journal: ["日誌", "專案", "金流"], project: ["專案"], drive: ["工作模式"], docs: ["工作模式"], interview: ["專案"], cashflow: ["金流"] }
  const groups = TOOLSET_GROUPS.filter((g) => !g.ownerOnly || owner).map((g) => {
    const tools = TOOL_LIBRARY.filter((t) => g.toolsets.includes(t.toolset)).map((t) => ({ id: t.id, label: t.label, propose: t.kind === "propose" }))
    const all = [...tools, ...(g.extraTools ?? [])]
    const status = g.id === "cashflow" ? "只在月結" : g.id === "interview" && !interviewLive() ? "規劃中" : demo ? "示範" : "上線"
    return {
      id: g.id, label: g.label, ability: g.ability, desc: g.desc, who: g.who, status, presets: presets[g.id],
      tools: all, toolCount: all.length, limits: g.limits ?? null, on: !off.has(g.id), ownerOnly: !!g.ownerOnly,
    }
  })
  return { groups, isOwner: owner }
}

/** 負責人逐組開關整個公司的工具（組織設定 ai.toolsets.off）。 */
export async function setOrgToolset(actor: AiActor, group: unknown, on: unknown) {
  if (!ownerSeat(actor)) throw new AiMemoryForbiddenError("只有負責人能開關整個公司的工具組。")
  if (!isToolsetGroupId(group) || typeof on !== "boolean") throw new AiStateError("格式不對。")
  if (group === "cashflow") throw new AiStateError("金流工具只在負責人的月結與金流對話裡，不從這裡開關。")
  const off = new Set(await orgToolsetsOff())
  if (on) off.delete(group)
  else off.add(group)
  const value = [...off] as unknown as Prisma.InputJsonValue
  await db.organizationSetting.upsert({
    where: { orgKey_key: { orgKey: DEFAULT_ORG_KEY, key: TOOLSETS_OFF_KEY } },
    create: { orgKey: DEFAULT_ORG_KEY, key: TOOLSETS_OFF_KEY, value, updatedById: actor.profileId },
    update: { value, updatedById: actor.profileId },
  })
  await writeMemoryAudit(actor, "工具組 " + group, on ? "負責人打開（整個公司）" : "負責人關閉（整個公司）", "medium")
  return toolLibrary(actor)
}

/** 右側「技能」分頁：這個對話的工具組預設、每組開關（只影響這個對話）。 */
export async function sessionSkills(actor: AiActor, sessionId: string) {
  const session = await visibleSession(actor, sessionId)
  const owner = ownerSeat(actor)
  const orgOff = new Set(await orgToolsetsOff())
  const mine = cleanToolsetList(session.toolsetsOff)
  const inPreset = new Set(presetGroups(session.agent, session.mode === "work" ? "work" : "chat"))
  const lib = TOOLSET_GROUPS.filter((g) => !g.ownerOnly || owner)
  return {
    agent: session.agent,
    canToggle: session.ownerId === actor.profileId,
    groups: lib.map((g) => ({
      id: g.id, label: g.label, ability: g.ability, desc: g.desc,
      tools: [...TOOL_LIBRARY.filter((t) => g.toolsets.includes(t.toolset)).map((t) => ({ id: t.id, label: t.label, propose: t.kind === "propose" })), ...(g.extraTools ?? [])],
      inPreset: inPreset.has(g.id), orgOff: orgOff.has(g.id), sessionOff: mine.includes(g.id),
      on: inPreset.has(g.id) && !orgOff.has(g.id) && !mine.includes(g.id),
    })),
  }
}

/** 建立者在這個對話開關一組工具：下一則起生效。 */
export async function setSessionToolset(actor: AiActor, sessionId: string, group: unknown, on: unknown) {
  if (!isToolsetGroupId(group) || typeof on !== "boolean") throw new AiStateError("格式不對。")
  const session = await visibleSession(actor, sessionId)
  if (session.ownerId !== actor.profileId) throw new AiMemoryForbiddenError("只有建立者能開關這個對話的工具。")
  const set = new Set(cleanToolsetList(session.toolsetsOff))
  if (on) set.delete(group)
  else set.add(group)
  await db.operatingAiSession.update({ where: { id: session.id }, data: { toolsetsOff: [...set] as unknown as Prisma.InputJsonValue } })
  return sessionSkills(actor, sessionId)
}

/** 換工具組預設（助理）：只能在日誌與專案之間換；金流對話不能換出去、別的對話也不能換成金流（分享規則）。 */
export async function setSessionPreset(actor: AiActor, sessionId: string, agent: unknown) {
  const session = await visibleSession(actor, sessionId)
  if (session.ownerId !== actor.profileId) throw new AiMemoryForbiddenError("只有建立者能換工具組預設。")
  if (agent !== "journal" && agent !== "project") throw new AiStateError("金流助理要開新的金流對話。")
  if (session.agent === "cashflow") throw new AiStateError("金流對話不能換成別的工具組。")
  await db.operatingAiSession.update({ where: { id: session.id }, data: { agent } })
  return sessionSkills(actor, sessionId)
}

/* ---------- 對話習慣 ---------- */

async function habitsFor(actor: AiActor): Promise<{ mine: Partial<Habits>; dismissed: string[]; company: CompanyHabits }> {
  const [user, org] = await Promise.all([
    db.userSetting.findUnique({ where: { profileId_scope_key: { profileId: actor.profileId, scope: "PERSONAL", key: HABITS_USER_KEY } } }),
    db.organizationSetting.findUnique({ where: { orgKey_key: { orgKey: DEFAULT_ORG_KEY, key: HABITS_COMPANY_KEY } } }),
  ])
  const v = (user?.value ?? {}) as Record<string, unknown>
  const dismissed = Array.isArray(v.dismissed) ? (v.dismissed as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 50) : []
  return { mine: cleanHabits(v), dismissed, company: cleanCompanyHabits(org?.value) }
}

async function saveMine(actor: AiActor, mine: Partial<Habits>, dismissed: string[]) {
  const value = { ...mine, dismissed } as unknown as Prisma.InputJsonValue
  await db.userSetting.upsert({
    where: { profileId_scope_key: { profileId: actor.profileId, scope: "PERSONAL", key: HABITS_USER_KEY } },
    create: { profileId: actor.profileId, scope: "PERSONAL", key: HABITS_USER_KEY, value },
    update: { value },
  })
}

/** 右側「對話習慣」：我的習慣、從對話學到的建議（只看自己近 7 天說的話）、公司預設。 */
export async function habitsView(actor: AiActor, now = new Date()) {
  const h = await habitsFor(actor)
  const since = new Date(now.getTime() - 7 * 24 * 3600 * 1000)
  const said = await db.operatingAiMessage.findMany({
    where: { role: "user", authorId: actor.profileId, createdAt: { gte: since }, session: { workspaceId: actor.workspaceId, deletedAt: null } },
    select: { text: true, sessionId: true },
    orderBy: { createdAt: "desc" },
    take: 300,
  })
  const suggestions = suggestHabits(said, h.mine, h.dismissed)
  const titles = new Map(
    (await db.operatingAiSession.findMany({ where: { id: { in: [...new Set(suggestions.flatMap((s) => s.sessions))] }, ownerId: actor.profileId }, select: { id: true, title: true } })).map((s) => [s.id, s.title]),
  )
  return {
    mine: { ...DEFAULT_HABITS, ...h.mine },
    fields: HABIT_FIELDS,
    suggestions: suggestions.map((s) => ({ id: s.id, text: s.text, count: s.count, key: s.key, value: s.value, seen: s.sessions.map((id) => titles.get(id)).filter(Boolean).slice(0, 5) })),
    company: h.company,
    companyFields: COMPANY_HABIT_FIELDS,
    isOwner: ownerSeat(actor),
  }
}

export async function updateHabits(actor: AiActor, body: { mine?: unknown; company?: unknown; adopt?: unknown; dismiss?: unknown }) {
  const h = await habitsFor(actor)
  if (body.company !== undefined) {
    if (!ownerSeat(actor)) throw new AiMemoryForbiddenError("公司預設只有負責人能改。")
    const value = cleanCompanyHabits({ ...h.company, ...(body.company as object) }) as unknown as Prisma.InputJsonValue
    await db.organizationSetting.upsert({
      where: { orgKey_key: { orgKey: DEFAULT_ORG_KEY, key: HABITS_COMPANY_KEY } },
      create: { orgKey: DEFAULT_ORG_KEY, key: HABITS_COMPANY_KEY, value, updatedById: actor.profileId },
      update: { value, updatedById: actor.profileId },
    })
    await writeMemoryAudit(actor, "對話習慣 · 公司預設", "負責人修改公司預設", "medium")
  }
  let mine = h.mine
  let dismissed = h.dismissed
  if (body.mine !== undefined) mine = { ...mine, ...cleanHabits(body.mine) }
  // 採用：一定是畫面上給過的建議（照建議表），而且是人按的
  if (typeof body.adopt === "string") {
    const s = HABIT_SUGGESTIONS.find((x) => x.id === body.adopt)
    if (!s) throw new AiStateError("沒有這個建議。")
    mine = { ...mine, [s.key]: s.value }
  }
  if (typeof body.dismiss === "string") {
    if (!HABIT_SUGGESTIONS.some((x) => x.id === body.dismiss)) throw new AiStateError("沒有這個建議。")
    dismissed = [...new Set([...dismissed, body.dismiss])]
  }
  if (body.mine !== undefined || body.adopt !== undefined || body.dismiss !== undefined) await saveMine(actor, mine, dismissed)
  return habitsView(actor)
}
