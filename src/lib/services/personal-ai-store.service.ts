import "server-only"

import type { Prisma } from "@prisma/client"

import { db } from "@/lib/db"
import { taipeiMonthStart } from "@/lib/ai/journal-ai/budget"
import { modelInfo } from "@/lib/ai/journal-ai/models"
import { extractCandidates, MEMORY_MAX_CANDIDATES, MEMORY_MAX_CHARS, MEMORY_MAX_PER_TURN, memoryHash, normalizeMemory, HABIT_FIELDS } from "@/lib/ai/memory/memory"
import {
  cleanImport,
  MAX_PROMPT_CHARS,
  PERSONAL_BLOCK_TEXT,
  PERSONAL_HABIT_KEYS,
  PERSONAL_HABITS_KEY,
  PERSONAL_MAX_CONVERSATIONS,
  PERSONAL_MEMORY_SOURCE,
  PERSONAL_RESTORE_DAYS,
  PERSONAL_STALE_TURN_MS,
  personalBlock,
  personalHabitsBlock,
  personalMemoryBlock,
  personalTitle,
  storedToHistory,
  cleanSources,
  sourceSummary,
  type PersonalSource,
  type PersonalStep,
} from "@/lib/ai/personal-ai/personal-ai"
import { askPersonalAi, personalAiConfig, personalAiModel, personalUsage } from "@/lib/services/personal-ai.service"
import { loadOperatingStoreWithPrivacy } from "@/lib/services/operating-store.service"

/**
 * 個人 AI 的對話存在伺服器（新版介面 A-15，PLN-077 第 35 輪 · Owner #27、#61、#31）。
 *
 * 權限只有一條：**本人**。每一個查詢都帶 profileId＝登入者（requireUser 的 user.id），沒有負責人例外、
 * 沒有共享、沒有公司 AI 的讀取路徑——工作台 store、公司 AI 語料、稽核頁都不讀這兩張表。
 * 看不到與不存在回同一句話（404「找不到這個對話」），不透露別人有沒有這個對話。
 *
 *   - 送出：先寫本人的問題與一列 running 的回答（同一個交易），回應畫面；模型在 after() 裡跑完再補上回答。
 *     畫面離開也照樣跑完；超過 Vercel 函式時限留下的 running 一律改標「已停止」（A-17）。
 *   - 送模型的歷史由伺服器從這裡重組（不信瀏覽器送來的歷史）；錯誤、被擋、示範不算 AI 說過的話。
 *   - 額度、頻率、用量帳沿用 personal-ai.service.ts（personal_ai_runs，一次呼叫一列；被擋下的也記一列 blocked）。
 *   - 記憶：只用 operating_ai_memories 的私人範圍、source_kind＝personal_ai（公司 AI 不讀這一種，反過來個人 AI 也不讀公司 AI 學到的私人記憶）。
 *   - 習慣：本人個人設定 ai.personal.habits，與公司 AI 的習慣分開一份。
 *   - 刪除：軟刪除；30 天內本人可以還原，之後不能還原、內容保留（Owner #61 封存類）。
 *   - 瀏覽器裡的舊紀錄不自動上傳：本人按一次「搬到伺服器」（importLocal），同一次重送不會重複建立。
 */

export type PersonalCaller = { profileId: string; email: string; workspaceId: string; seatKey: string }

export class PersonalAiNotFoundError extends Error {}
export class PersonalAiStateError extends Error {}
/** 送來的東西本身不對（空的問題、搬移代號不對）：路由回 400。 */
export class PersonalAiInputError extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const NOT_FOUND = "找不到這個對話。"
const DAY_MS = 24 * 3600 * 1000

type ConvRow = NonNullable<Awaited<ReturnType<typeof db.personalAiConversation.findFirst>>>
type MsgRow = NonNullable<Awaited<ReturnType<typeof db.personalAiMessage.findFirst>>>
type MemRow = NonNullable<Awaited<ReturnType<typeof db.operatingAiMemory.findFirst>>>

export type PersonalConversationView = {
  id: string
  title: string
  titleAuto: boolean
  pinned: boolean
  lastMessageAt: string | null
  createdAt: string
  /** 從瀏覽器搬來的 */
  imported: boolean
  /** 已刪除：刪除時間與還能還原到哪一天（超過就不能還原，內容保留） */
  deletedAt: string | null
  restorableUntil: string | null
}

export type PersonalMessageView = {
  id: string
  seq: number
  role: "user" | "assistant"
  text: string
  status: string
  error: string | null
  demo: boolean
  modelLabel: string | null
  createdAt: string
  memoryIds: string[]
  /** 答案上方的來源列（伺服器組好）：摘要一行＋可展開的步驟與讀過的資料 */
  sourcesLine: string
  steps: PersonalStep[]
  sources: PersonalSource[]
  /** 本人附的檔（使用者訊息） */
  attachments: PersonalAttachment[]
  /** 從瀏覽器搬來的 */
  imported: boolean
}

export type PersonalAttachment = { ref: string; name: string; kind: string }

export type PersonalMemoryView = {
  id: string
  body: string
  status: string
  source: { label: string; conversationId: string | null }
  useCount: number
  lastUsedAt: string | null
  createdAt: string
}

/* ---------- 對照 ---------- */

function convView(r: ConvRow): PersonalConversationView {
  return {
    id: r.id,
    title: r.title,
    titleAuto: r.titleAuto,
    pinned: !!r.pinnedAt,
    lastMessageAt: r.lastMessageAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
    imported: !!r.importRef,
    deletedAt: r.deletedAt?.toISOString() ?? null,
    restorableUntil: r.deletedAt ? new Date(r.deletedAt.getTime() + PERSONAL_RESTORE_DAYS * DAY_MS).toISOString() : null,
  }
}

function msgView(r: MsgRow): PersonalMessageView {
  return {
    id: r.id,
    seq: r.seq,
    role: r.role === "assistant" ? "assistant" : "user",
    text: r.text,
    status: r.status,
    error: r.error,
    demo: r.demo,
    modelLabel: r.demo ? null : r.model ? (modelInfo(r.model)?.label ?? r.model) : null,
    createdAt: r.createdAt.toISOString(),
    memoryIds: Array.isArray(r.memoryIds) ? (r.memoryIds as unknown[]).filter((x): x is string => typeof x === "string") : [],
    sourcesLine: r.role === "assistant" ? sourceSummary(asList<PersonalSource>(r.sources), asList(r.attachments).length) : "",
    steps: asList<PersonalStep>(r.steps),
    sources: asList<PersonalSource>(r.sources),
    attachments: asList<PersonalAttachment>(r.attachments),
    imported: r.imported,
  }
}
function asList<T>(v: unknown): T[] { return Array.isArray(v) ? (v as T[]) : [] }

function memView(r: MemRow): PersonalMemoryView {
  return {
    id: r.id,
    body: r.body,
    status: r.status,
    source: { label: r.sourceLabel, conversationId: r.sourceRef },
    useCount: r.useCount,
    lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
  }
}

function taipeiMd(d: Date): string {
  const t = new Date(d.getTime() + 8 * 3600 * 1000)
  return `${t.getUTCMonth() + 1}/${String(t.getUTCDate()).padStart(2, "0")}`
}

/* ---------- 只有本人 ---------- */

/** 本人的對話（含已刪除，給還原用）。別人的、不存在的、代號不對的，一律同一句「找不到」。 */
async function ownRow(caller: PersonalCaller, id: string, opts: { deleted?: boolean } = {}): Promise<ConvRow> {
  if (typeof id !== "string" || !UUID.test(id)) throw new PersonalAiNotFoundError(NOT_FOUND)
  const row = await db.personalAiConversation.findFirst({ where: { id, profileId: caller.profileId, ...(opts.deleted ? {} : { deletedAt: null }) } })
  if (!row) throw new PersonalAiNotFoundError(NOT_FOUND)
  return row
}

/** 超過函式時限還停在 running／stopping 的回答：平台已經把那次執行停掉了，改標「已停止」（A-17）。 */
async function closeStale(conversationId: string) {
  await db.personalAiMessage.updateMany({
    where: { conversationId, status: { in: ["running", "stopping"] }, updatedAt: { lt: new Date(Date.now() - PERSONAL_STALE_TURN_MS) } },
    data: { status: "stopped", error: "超過伺服器的時限，停在這裡。可以再問一次。" },
  })
}

/** 這個月的額度擋不擋（輸入框提前停用用；頻率上限是一分鐘的事，不提前停）。 */
async function monthBlocked(profileId: string): Promise<string | null> {
  const block = personalBlock(await personalUsage(profileId), personalAiConfig())
  return block === "month_cap" ? PERSONAL_BLOCK_TEXT["zh-TW"].month_cap : null
}

/* ---------- 對話 ---------- */

export async function listConversations(caller: PersonalCaller) {
  const since = new Date(Date.now() - PERSONAL_RESTORE_DAYS * DAY_MS)
  const [rows, deleted, blocked, memories] = await Promise.all([
    db.personalAiConversation.findMany({
      where: { profileId: caller.profileId, deletedAt: null },
      orderBy: [{ lastMessageAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      take: PERSONAL_MAX_CONVERSATIONS,
    }),
    db.personalAiConversation.findMany({ where: { profileId: caller.profileId, deletedAt: { gte: since } }, orderBy: { deletedAt: "desc" }, take: 100 }),
    monthBlocked(caller.profileId),
    db.operatingAiMemory.count({ where: { workspaceId: caller.workspaceId, ownerId: caller.profileId, sourceKind: PERSONAL_MEMORY_SOURCE, status: "active", deletedAt: null } }),
  ])
  const model = personalAiModel()
  return {
    conversations: rows.map(convView),
    deleted: deleted.map(convView),
    blocked,
    model: { id: model, label: modelInfo(model)?.label ?? model },
    memoryCount: memories,
  }
}

export async function createConversation(caller: PersonalCaller): Promise<PersonalConversationView> {
  const n = await db.personalAiConversation.count({ where: { profileId: caller.profileId, deletedAt: null } })
  if (n >= PERSONAL_MAX_CONVERSATIONS) throw new PersonalAiStateError(`對話已經有 ${n} 個，先刪掉一些再開新的。`)
  return convView(await db.personalAiConversation.create({ data: { profileId: caller.profileId } }))
}

export async function conversationDetail(caller: PersonalCaller, id: string) {
  const row = await ownRow(caller, id)
  await closeStale(row.id)
  const messages = await db.personalAiMessage.findMany({ where: { conversationId: row.id }, orderBy: { seq: "asc" } })
  const usedIds = [...new Set(messages.flatMap((m) => msgView(m).memoryIds))]
  const [used, candidates] = await Promise.all([
    usedIds.length
      ? db.operatingAiMemory.findMany({ where: { id: { in: usedIds }, ownerId: caller.profileId, sourceKind: PERSONAL_MEMORY_SOURCE, deletedAt: null } })
      : Promise.resolve([] as MemRow[]),
    db.operatingAiMemory.findMany({
      where: { ownerId: caller.profileId, sourceKind: PERSONAL_MEMORY_SOURCE, status: "candidate", sourceRef: row.id, deletedAt: null },
      orderBy: { createdAt: "desc" },
      take: MEMORY_MAX_CANDIDATES,
    }),
  ])
  return { conversation: convView(row), messages: messages.map(msgView), memories: { used: used.map(memView), candidates: candidates.map(memView) } }
}

export async function updateConversation(caller: PersonalCaller, id: string, patch: { title?: unknown; pinned?: unknown; restore?: unknown }): Promise<PersonalConversationView> {
  if (patch.restore === true) {
    const row = await ownRow(caller, id, { deleted: true })
    if (!row.deletedAt) return convView(row)
    if (Date.now() - row.deletedAt.getTime() > PERSONAL_RESTORE_DAYS * DAY_MS) throw new PersonalAiStateError(`刪除超過 ${PERSONAL_RESTORE_DAYS} 天，不能還原（內容仍保留）。`)
    return convView(await db.personalAiConversation.update({ where: { id: row.id }, data: { deletedAt: null } }))
  }
  const row = await ownRow(caller, id)
  const data: Prisma.PersonalAiConversationUpdateInput = {}
  if (typeof patch.title === "string") {
    const title = patch.title.replace(/\s+/g, " ").trim().slice(0, 80)
    if (title) {
      data.title = title
      data.titleAuto = false
    }
  }
  if (typeof patch.pinned === "boolean") data.pinnedAt = patch.pinned ? new Date() : null
  return convView(await db.personalAiConversation.update({ where: { id: row.id }, data }))
}

/** 刪除＝軟刪除：清單裡看不到，30 天內本人可以還原；之後內容保留但不能還原（不進硬刪）。 */
export async function deleteConversation(caller: PersonalCaller, id: string): Promise<PersonalConversationView> {
  const row = await ownRow(caller, id)
  // 回答中的那一則先停：刪掉的對話不應該還在背景花額度
  await db.personalAiMessage.updateMany({ where: { conversationId: row.id, status: "running" }, data: { status: "stopping" } })
  return convView(await db.personalAiConversation.update({ where: { id: row.id }, data: { deletedAt: new Date() } }))
}

/* ---------- 送出、跑模型、停止 ---------- */

export type PreparedPersonalTurn = { conversation: PersonalConversationView; user: PersonalMessageView; assistant: PersonalMessageView; text: string }

/* ---------- 附件（A-15「檔案」，第 35 輪第一次修正） ---------- */

/** store 裡屬於金流的集合（交易、發票、報帳、薪資、銀行、收件、月結、合約、條款、帳戶）：被它們引用的檔一律不能附（同第 20 輪金流規則）。 */
const FINANCE_STORE_KEYS = /txn|transaction|invoice|reimb|payroll|bank|intake|period|close|contract|term|account|cash|vat|finance|budget/i
const FINANCE_ORIGINS = new Set(["cashflow", "artifact"])
const ATTACH_MAX_BYTES: Record<string, number> = { image: 5 * 1024 * 1024, pdf: 20 * 1024 * 1024 }
const ATTACH_DEFAULT_MAX = 20 * 1024 * 1024
export const ATTACH_MAX_PER_TURN = 5

export type AttachableFile = PersonalAttachment & { bytes: number; where: string; bornAt: number }

/**
 * 本人可以附進個人 AI 的檔：私人日誌的附件、自己上傳過的檔、自己有權看的專案文件。
 * 來源是過了可見性關卡的 store（loadOperatingStoreWithPrivacy＝presentStoreForViewer），再收窄：
 *   - 本人上傳的（author＝本人席位），或在本人看得到的專案硬碟上（store 已濾掉沒參與的專案與非帶領人的機密檔）
 *   - 不是金流的檔（origin cashflow、有入帳分類、被金流集合引用的都排除）
 *   - 影音不行；超過模型讀得了的大小不行
 * 送出時伺服器再用這一份比對一次，hydrate 換成內容前還會再查一次權限。
 */
async function listAttachable(caller: PersonalCaller): Promise<AttachableFile[]> {
  const { store } = await loadOperatingStoreWithPrivacy(caller.workspaceId, caller.profileId)
  const s = store as unknown as Record<string, unknown>
  const rows = (v: unknown) => (Array.isArray(v) ? (v as Array<Record<string, unknown>>) : [])
  const str = (v: unknown) => (typeof v === "string" ? v : "")
  // 金流引用：store 的金流集合，加上 401 讀數草稿（只限負責人的金流流程，不在 store 裡）用過的檔
  const vat = await db.operatingAiDraft.findMany({ where: { workspaceId: caller.workspaceId, kind: "finance_401" }, select: { sources: true, fields: true, subjectRef: true }, take: 500 })
  const financeText = [...Object.entries(s).filter(([k]) => FINANCE_STORE_KEYS.test(k)).map(([, v]) => JSON.stringify(v ?? "")), ...vat.map((d) => JSON.stringify(d))].join("\n")
  const projects = new Map(rows(s.projects).map((p) => [str(p.id), str(p.t) || str(p.name) || str(p.id)]))
  const out: AttachableFile[] = []
  for (const a of rows(s.assets)) {
    const ref = str(a.id)
    const kind = str(a.kind)
    const bytes = Number(a.bytes) || 0
    if (!ref || str(a.status) !== "ready" || kind === "audio" || kind === "video") continue
    const mine = str(a.author) === caller.seatKey
    const projectId = str(a.projectId)
    const inProject = !!projectId && projects.has(projectId) && !a.projectOrphan
    if (!mine && !inProject) continue
    // 金流上傳、確認文件（artifact：月結與金流確認的 Word／PDF）、有入帳分類、被金流引用的：一律不能附
    if (FINANCE_ORIGINS.has(str(a.origin)) || str(a.credit) || financeText.includes(ref)) continue
    if (bytes > (ATTACH_MAX_BYTES[kind] ?? ATTACH_DEFAULT_MAX)) continue
    const where = str(a.space) === "personal" ? (str(a.origin) === "journal" ? "私人日誌" : "個人空間") : inProject ? `專案 · ${projects.get(projectId)}` : "我上傳的"
    out.push({ ref, name: str(a.name) || ref, kind, bytes, where, bornAt: Number(a.bornAt) || 0 })
  }
  return out.sort((x, y) => y.bornAt - x.bornAt)
}

export async function attachableFiles(caller: PersonalCaller, q?: unknown): Promise<{ files: AttachableFile[]; maxPerTurn: number }> {
  const query = typeof q === "string" ? q.trim().toLowerCase().slice(0, 60) : ""
  const all = await listAttachable(caller)
  return { files: (query ? all.filter((f) => f.name.toLowerCase().includes(query)) : all).slice(0, 50), maxPerTurn: ATTACH_MAX_PER_TURN }
}

/** 送出前：每一個附件都要在本人可附的清單裡（看不到、金流、太大的一律拒絕，不透露原因以外的東西）。 */
async function checkAttachments(caller: PersonalCaller, raw: unknown): Promise<PersonalAttachment[]> {
  const refs = Array.isArray(raw) ? [...new Set(raw.filter((x): x is string => typeof x === "string" && x.length <= 120))] : []
  if (!refs.length) return []
  if (refs.length > ATTACH_MAX_PER_TURN) throw new PersonalAiInputError(`一次最多附 ${ATTACH_MAX_PER_TURN} 個檔。`)
  const allowed = new Map((await listAttachable(caller)).map((f) => [f.ref, f]))
  const out: PersonalAttachment[] = []
  for (const ref of refs) {
    const f = allowed.get(ref)
    if (!f) throw new PersonalAiInputError("這個檔不能附：找不到、你沒有權限、是金流文件，或太大。")
    out.push({ ref: f.ref, name: f.name, kind: f.kind })
  }
  return out
}

/** 第一段：寫入本人的問題與一列 running 的回答。同一個對話同時只能有一則在跑（seq 唯一鍵也擋並行）。 */
export async function prepareSend(caller: PersonalCaller, id: string, rawText: unknown, rawAttachments?: unknown): Promise<PreparedPersonalTurn> {
  const text = typeof rawText === "string" ? rawText.trim().slice(0, MAX_PROMPT_CHARS) : ""
  if (!text) throw new PersonalAiInputError("先寫點什麼。")
  const row = await ownRow(caller, id)
  const attachments = await checkAttachments(caller, rawAttachments)
  await closeStale(row.id)
  const busy = await db.personalAiMessage.findFirst({ where: { conversationId: row.id, status: { in: ["running", "stopping"] } }, select: { id: true } })
  if (busy) throw new PersonalAiStateError("上一則還在回答中。")
  const last = await db.personalAiMessage.findFirst({ where: { conversationId: row.id }, orderBy: { seq: "desc" }, select: { seq: true } })
  const seq = (last?.seq ?? 0) + 1
  const now = new Date()
  try {
    const [user, assistant, conv] = await db.$transaction([
      db.personalAiMessage.create({ data: { conversationId: row.id, seq, role: "user", text, attachments: attachments as unknown as Prisma.InputJsonValue } }),
      db.personalAiMessage.create({ data: { conversationId: row.id, seq: seq + 1, role: "assistant", status: "running" } }),
      db.personalAiConversation.update({
        where: { id: row.id },
        data: { lastMessageAt: now, ...(row.titleAuto && seq === 1 ? { title: personalTitle(text) } : {}) },
      }),
    ])
    return { conversation: convView(conv), user: msgView(user), assistant: msgView(assistant), text }
  } catch (error) {
    // 兩個分頁同時送出：seq 撞號的那一個不成立
    if ((error as { code?: string })?.code === "P2002") throw new PersonalAiStateError("上一則還在回答中。")
    throw error
  }
}

/** 本人可以用的私人記憶：只有在個人 AI 記下的（source_kind＝personal_ai）、已記住的。 */
async function usableMemories(caller: PersonalCaller): Promise<MemRow[]> {
  return db.operatingAiMemory.findMany({
    where: { workspaceId: caller.workspaceId, ownerId: caller.profileId, sourceKind: PERSONAL_MEMORY_SOURCE, scope: "personal", status: "active", deletedAt: null },
    orderBy: [{ useCount: "desc" }, { updatedAt: "desc" }],
    take: MEMORY_MAX_PER_TURN,
  })
}

async function habitsOf(profileId: string): Promise<Record<string, string>> {
  const row = await db.userSetting.findUnique({ where: { profileId_scope_key: { profileId, scope: "PERSONAL", key: PERSONAL_HABITS_KEY } } })
  return cleanPersonalHabits(row?.value)
}

function cleanPersonalHabits(value: unknown): Record<string, string> {
  const v = (value && typeof value === "object" && !Array.isArray(value) ? value : {}) as Record<string, unknown>
  const out: Record<string, string> = {}
  for (const key of PERSONAL_HABIT_KEYS) {
    const field = HABIT_FIELDS.find((f) => f.key === key)
    const x = v[key]
    if (field && typeof x === "string" && field.options.some((o) => o.v === x)) out[key] = x
  }
  return out
}

/**
 * 第二段（路由掛在 after() 上）：從資料庫重組歷史、帶上私人記憶與習慣、呼叫模型、補上回答。
 * 停止：每 1.5 秒讀一次 stopping 旗標，讀到就中止正在等的那一次呼叫。
 */
export async function runSend(caller: PersonalCaller, prepared: PreparedPersonalTurn): Promise<PersonalMessageView> {
  const assistantId = prepared.assistant.id
  const ctl = new AbortController()
  const poll = setInterval(() => {
    db.personalAiMessage
      .findUnique({ where: { id: assistantId }, select: { status: true } })
      .then((r) => { if (!r || r.status === "stopping") ctl.abort() })
      .catch(() => {})
  }, 1500)
  try {
    const conv = await db.personalAiConversation.findFirst({ where: { id: prepared.conversation.id, profileId: caller.profileId } })
    if (!conv) throw new PersonalAiNotFoundError(NOT_FOUND)
    // 還沒開始就按了停止（或對話已刪除）：不呼叫模型、不記帳
    const cur = await db.personalAiMessage.findUnique({ where: { id: assistantId }, select: { status: true } })
    if (!cur || cur.status === "stopping" || conv.deletedAt) {
      const row = await db.personalAiMessage.update({ where: { id: assistantId }, data: { status: "stopped", error: "你按了停止，答案只到這裡。" } })
      return msgView(row)
    }
    const rows = await db.personalAiMessage.findMany({ where: { conversationId: conv.id, seq: { lt: prepared.user.seq } }, orderBy: { seq: "asc" } })
    const [memories, habits] = await Promise.all([usableMemories(caller), habitsOf(caller.profileId)])
    const extraContext = [personalHabitsBlock(habits), personalMemoryBlock(memories)].filter(Boolean).join("\n\n")
    const reply = await askPersonalAi(
      { profileId: caller.profileId, email: caller.email, data: { workspaceId: caller.workspaceId, seatKey: caller.seatKey } },
      { text: prepared.text, mode: "general", history: storedToHistory(rows.map((r) => ({ role: r.role === "assistant" ? "assistant" : "user", text: r.text, status: r.status, demo: r.demo, imported: r.imported, attachments: r.attachments }))), locale: "zh-TW" },
      { extraContext, signal: ctl.signal, attachments: prepared.user.attachments.map((a) => ({ ref: a.ref, name: a.name })) },
    )
    const memoryIds = reply.ok && !reply.demo ? memories.map((m) => m.id) : []
    const updated = await db.personalAiMessage.update({
      where: { id: assistantId },
      data: reply.ok
        ? {
            status: "done", text: reply.text, demo: reply.demo, model: reply.model ?? null, runId: reply.runId ?? null, memoryIds, error: null,
            steps: (reply.steps ?? []).slice(0, 12) as unknown as Prisma.InputJsonValue,
            sources: cleanSources(reply.sentRefs ?? []) as unknown as Prisma.InputJsonValue,
            // 附件也算讀過的資料（摘要「讀個人文件 N 份」）
            attachments: prepared.user.attachments as unknown as Prisma.InputJsonValue,
          }
        : {
            status: reply.reason === "stopped" ? "stopped" : reply.reason === "month_cap" || reply.reason === "rate_limit" ? "blocked" : "error",
            error: reply.message,
            runId: reply.runId ?? null,
          },
    })
    await db.personalAiConversation.update({ where: { id: conv.id }, data: { lastMessageAt: new Date() } })
    if (memoryIds.length) {
      await db.operatingAiMemory.updateMany({ where: { id: { in: memoryIds }, ownerId: caller.profileId }, data: { useCount: { increment: 1 }, lastUsedAt: new Date() } })
    }
    if (reply.ok && !reply.demo) await proposeCandidates(caller, conv, prepared.text, prepared.user.id).catch((error) => console.error("[personal-ai] candidates failed", error))
    return msgView(updated)
  } catch (error) {
    console.error("[personal-ai] turn failed", error instanceof Error ? error.message : error)
    const row = await db.personalAiMessage
      .update({ where: { id: assistantId }, data: { status: "error", error: "個人 AI 暫時無法回答，請再問一次。" } })
      .catch(() => null)
    return row ? msgView(row) : prepared.assistant
  } finally {
    clearInterval(poll)
  }
}

export async function stopSend(caller: PersonalCaller, id: string): Promise<void> {
  const row = await ownRow(caller, id)
  await db.personalAiMessage.updateMany({ where: { conversationId: row.id, status: "running" }, data: { status: "stopping" } })
}

/* ---------- 從瀏覽器搬來（本人按一次） ---------- */

export async function importLocal(caller: PersonalCaller, body: { ref?: unknown; messages?: unknown }): Promise<PersonalConversationView> {
  const ref = typeof body.ref === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(body.ref) ? body.ref : ""
  if (!ref) throw new PersonalAiInputError("搬移代號不對，請重新整理再試。")
  const existing = await db.personalAiConversation.findUnique({ where: { profileId_importRef: { profileId: caller.profileId, importRef: ref } } })
  if (existing) return convView(existing)
  const msgs = cleanImport(body.messages)
  if (!msgs.length) throw new PersonalAiInputError("這個瀏覽器裡沒有可以搬的對話。")
  const n = await db.personalAiConversation.count({ where: { profileId: caller.profileId, deletedAt: null } })
  if (n >= PERSONAL_MAX_CONVERSATIONS) throw new PersonalAiStateError(`對話已經有 ${n} 個，先刪掉一些再搬。`)
  const first = msgs.find((m) => m.role === "user")
  const lastAt = msgs.reduce((t, m) => (m.at && m.at > t ? m.at : t), 0)
  try {
    const conv = await db.personalAiConversation.create({
      data: {
        profileId: caller.profileId,
        title: first ? personalTitle(first.text) : "從這個瀏覽器搬來的對話",
        titleAuto: false,
        importRef: ref,
        lastMessageAt: lastAt ? new Date(lastAt) : new Date(),
        messages: { create: msgs.map((m, i) => ({ seq: i + 1, role: m.role, text: m.text, status: "done", imported: true, ...(m.at ? { createdAt: new Date(m.at) } : {}) })) },
      },
    })
    return convView(conv)
  } catch (error) {
    if ((error as { code?: string })?.code === "P2002") {
      const again = await db.personalAiConversation.findUnique({ where: { profileId_importRef: { profileId: caller.profileId, importRef: ref } } })
      if (again) return convView(again)
    }
    throw error
  }
}

/* ---------- 私人記憶（只有 source_kind＝personal_ai） ---------- */

const MEM_NOT_FOUND = "找不到這則記憶。"

async function ownMemory(caller: PersonalCaller, id: unknown): Promise<MemRow> {
  if (typeof id !== "string" || !UUID.test(id)) throw new PersonalAiNotFoundError(MEM_NOT_FOUND)
  const row = await db.operatingAiMemory.findFirst({ where: { id, workspaceId: caller.workspaceId, ownerId: caller.profileId, sourceKind: PERSONAL_MEMORY_SOURCE, deletedAt: null } })
  if (!row) throw new PersonalAiNotFoundError(MEM_NOT_FOUND)
  return row
}

export async function listPersonalMemories(caller: PersonalCaller): Promise<PersonalMemoryView[]> {
  const rows = await db.operatingAiMemory.findMany({
    where: { workspaceId: caller.workspaceId, ownerId: caller.profileId, sourceKind: PERSONAL_MEMORY_SOURCE, deletedAt: null, status: { not: "rejected" } },
    orderBy: { updatedAt: "desc" },
    take: 500,
  })
  return rows.map(memView)
}

/** 本人按「記住這件事」或手動新增：直接生效。來源是本人的某個對話（要查得到是本人的）或「你說的」。 */
export async function createPersonalMemory(caller: PersonalCaller, body: { body?: unknown; conversationId?: unknown; messageId?: unknown }): Promise<PersonalMemoryView> {
  const text = normalizeMemory(typeof body.body === "string" ? body.body : "").slice(0, MEMORY_MAX_CHARS)
  if (!text) throw new PersonalAiInputError("記憶不能是空的。")
  let label = `你在 ${taipeiMd(new Date())} 說的`
  let sourceRef: string | null = null
  let sourceMessageId: string | null = null
  if (body.conversationId !== undefined && body.conversationId !== null) {
    const conv = await ownRow(caller, String(body.conversationId))
    label = `個人 AI「${conv.title.slice(0, 24)}」${taipeiMd(conv.createdAt)}`
    sourceRef = conv.id
    if (typeof body.messageId === "string" && UUID.test(body.messageId)) {
      const m = await db.personalAiMessage.findFirst({ where: { id: body.messageId, conversationId: conv.id }, select: { id: true } })
      sourceMessageId = m?.id ?? null
    }
  }
  const hash = memoryHash(text)
  const dup = await db.operatingAiMemory.findFirst({ where: { workspaceId: caller.workspaceId, ownerId: caller.profileId, sourceKind: PERSONAL_MEMORY_SOURCE, bodyHash: hash, deletedAt: null } })
  const now = new Date()
  if (dup) {
    return memView(await db.operatingAiMemory.update({ where: { id: dup.id }, data: { status: "active", disabledAt: null, confirmedAt: dup.confirmedAt ?? now, confirmedById: caller.profileId } }))
  }
  return memView(
    await db.operatingAiMemory.create({
      data: {
        workspaceId: caller.workspaceId, ownerId: caller.profileId, ownerKey: caller.seatKey, scope: "personal", body: text, status: "active",
        sourceKind: PERSONAL_MEMORY_SOURCE, sourceRef, sourceMessageId, sourceLabel: label, bodyHash: hash, confirmedAt: now, confirmedById: caller.profileId,
      },
    }),
  )
}

export async function updatePersonalMemory(caller: PersonalCaller, id: unknown, patch: { body?: unknown; status?: unknown }): Promise<PersonalMemoryView> {
  const row = await ownMemory(caller, id)
  const data: Prisma.OperatingAiMemoryUpdateInput = {}
  if (patch.body !== undefined) {
    const text = normalizeMemory(typeof patch.body === "string" ? patch.body : "").slice(0, MEMORY_MAX_CHARS)
    if (!text) throw new PersonalAiInputError("記憶不能是空的。")
    data.body = text
    data.bodyHash = memoryHash(text)
  }
  if (patch.status !== undefined) {
    const s = patch.status
    if (s === "active") {
      if (row.status === "candidate") { data.confirmedAt = new Date(); data.confirmedById = caller.profileId }
      data.status = "active"
      data.disabledAt = null
    } else if (s === "disabled") {
      if (row.status === "candidate") throw new PersonalAiStateError("還沒記住的不能停用；不要的話按「不要」。")
      data.status = "disabled"
      data.disabledAt = new Date()
    } else if (s === "rejected") {
      if (row.status !== "candidate") throw new PersonalAiStateError("已記住的記憶用停用或刪除。")
      data.status = "rejected"
    } else throw new PersonalAiStateError("沒有這個狀態。")
  }
  return memView(await db.operatingAiMemory.update({ where: { id: row.id }, data }))
}

export async function deletePersonalMemory(caller: PersonalCaller, id: unknown): Promise<void> {
  const row = await ownMemory(caller, id)
  await db.operatingAiMemory.update({ where: { id: row.id }, data: { deletedAt: new Date() } })
}

/** 回答後從本人自己說的話抽出「等你確認」的候選（規則，不花錢）。同一句、按過「不要」的、已記住的都不再提議。 */
async function proposeCandidates(caller: PersonalCaller, conv: ConvRow, userText: string, messageId: string): Promise<number> {
  const found = extractCandidates(userText)
  if (!found.length) return 0
  const open = await db.operatingAiMemory.count({ where: { ownerId: caller.profileId, sourceKind: PERSONAL_MEMORY_SOURCE, status: "candidate", deletedAt: null } })
  if (open >= MEMORY_MAX_CANDIDATES) return 0
  const hashes = found.map(memoryHash)
  const existing = new Set(
    (await db.operatingAiMemory.findMany({ where: { ownerId: caller.profileId, sourceKind: PERSONAL_MEMORY_SOURCE, bodyHash: { in: hashes } }, select: { bodyHash: true } })).map((r) => r.bodyHash),
  )
  let n = 0
  for (let i = 0; i < found.length && open + n < MEMORY_MAX_CANDIDATES; i++) {
    if (existing.has(hashes[i])) continue
    await db.operatingAiMemory.create({
      data: {
        workspaceId: caller.workspaceId, ownerId: caller.profileId, ownerKey: caller.seatKey, scope: "personal", body: found[i], status: "candidate",
        sourceKind: PERSONAL_MEMORY_SOURCE, sourceRef: conv.id, sourceMessageId: messageId, sourceLabel: `這次對話「${conv.title.slice(0, 24)}」`, bodyHash: hashes[i],
      },
    })
    n += 1
  }
  return n
}

/* ---------- 我的習慣、我的用量 ---------- */

export async function personalSettings(caller: PersonalCaller) {
  const [mine, usage, runs] = await Promise.all([
    habitsOf(caller.profileId),
    personalUsage(caller.profileId),
    db.personalAiRun.count({ where: { profileId: caller.profileId, createdAt: { gte: taipeiMonthStart() }, status: { not: "blocked" } } }),
  ])
  const cfg = personalAiConfig()
  const block = personalBlock(usage, cfg)
  return {
    habits: { mine, fields: HABIT_FIELDS.filter((f) => (PERSONAL_HABIT_KEYS as readonly string[]).includes(f.key)) },
    usage: { spentUsd: usage.spentMicro / 1_000_000, capUsd: cfg.capMicro / 1_000_000, perMinute: cfg.perMinute, runs, blocked: block === "month_cap" ? PERSONAL_BLOCK_TEXT["zh-TW"].month_cap : null },
  }
}

export async function updatePersonalHabits(caller: PersonalCaller, body: { mine?: unknown }) {
  const current = await habitsOf(caller.profileId)
  const next = { ...current, ...cleanPersonalHabits(body.mine) }
  const value = next as unknown as Prisma.InputJsonValue
  await db.userSetting.upsert({
    where: { profileId_scope_key: { profileId: caller.profileId, scope: "PERSONAL", key: PERSONAL_HABITS_KEY } },
    create: { profileId: caller.profileId, scope: "PERSONAL", key: PERSONAL_HABITS_KEY, value },
    update: { value },
  })
  return personalSettings(caller)
}
