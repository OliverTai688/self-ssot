import "server-only"

import { db } from "@/lib/db"
import { AiObjectError, isOwnerSeat, readableObject, type ReadableObject } from "@/lib/ai/object-access"
import { presetFor } from "@/lib/ai/tool-library/registry"

import {
  AI_AGENTS_LIVE,
  createSession,
  listMessages,
  ownedSession,
  prepareTurn,
  toSessionView,
  UNSHAREABLE_AGENTS,
  usageSummary,
  visibleSession,
  type AiActor,
  type AiMessageView,
  type AiSessionView,
  type PreparedTurn,
  type TurnInput,
} from "./operating-ai.service"

/**
 * 在任何物件上問 AI（A-14 模組右側 AI 分段 · AI-07 · Owner #47）。
 *
 * 一個公司 AI＋工具庫（RES-042）：這裡不是新的 agent，只是「帶著這個物件開／接續一串對話」的入口，
 * 預算、模型、引用驗證、稽核全部沿用 operating-ai.service.ts。
 *
 * 權限（伺服器每一次都再查）：
 *   - requireUser → 席位 → 資料來源（operating-ai-route.ts 的 resolveAiActor）
 *   - 物件：object-access.ts 用 viewer 的 store 找那一列；找不到＝object_not_visible
 *   - 金流物件：成員 finance_object_denied；要釘 finance_unpinnable；負責人問金流物件時走金流助理、不釘、不能分享
 *   - 接續：只自動接續「自己建立、未分享、未封存」且釘在這個物件上的那一串；同事分享的要自己選（帶 sessionId）
 *   - 同事分享的對話：只有已經讀得到這個物件的人，才會在物件上看到它（清單本身也是在讀取檢查之後）
 */

export type ObjectAiView = Omit<ReadableObject, "type"> & { type: string; presetLabel: string }

export type ObjectAiState = {
  object: ObjectAiView
  /** 會自動接續的那一串（自己的、未分享、未封存）；null＝下一則會開新對話 */
  resume: AiSessionView | null
  /** 釘在這個物件上、這個人看得到的對話（自己的＋同事分享的），新的在前 */
  sessions: AiSessionView[]
  /** resume 那一串的訊息 */
  messages: AiMessageView[]
  /** 本月額度用完時的那句話（null＝還能問） */
  blocked: string | null
}

function objectView(o: ReadableObject): ObjectAiView {
  return { ...o, presetLabel: presetFor(o.preset).label }
}

async function pinnedSessions(actor: AiActor, type: string, ref: string) {
  return db.operatingAiSession.findMany({
    where: {
      workspaceId: actor.workspaceId,
      deletedAt: null,
      objectType: type,
      objectRef: ref,
      OR: [{ ownerId: actor.profileId }, { sharedAt: { not: null }, NOT: { agent: { in: [...UNSHAREABLE_AGENTS] } } }],
    },
    orderBy: [{ lastMessageAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    take: 30,
  })
}

const isResumable = (row: { ownerId: string; sharedAt: Date | null; archivedAt: Date | null }, actor: AiActor) =>
  row.ownerId === actor.profileId && !row.sharedAt && !row.archivedAt

/** 物件的 AI 分段一打開要的東西。 */
export async function objectAiState(actor: AiActor, type: string, id: string): Promise<ObjectAiState> {
  const object = await readableObject(actor, type, id)
  const rows = await pinnedSessions(actor, object.type, object.id)
  // 這裡的人已經讀得到這個物件，所以同事分享的對話也標出釘在哪
  const sessions = rows.map((row) => ({ ...toSessionView(row, actor), object: { type: object.type, ref: object.id } }))
  const resumeRow = rows.find((row) => isResumable(row, actor))
  const resume = resumeRow ? sessions.find((s) => s.id === resumeRow.id) ?? null : null
  const [messages, usage] = await Promise.all([
    resume ? listMessages(actor, resume.id).then((r) => r.messages) : Promise.resolve([] as AiMessageView[]),
    usageSummary(actor),
  ])
  return { object: objectView(object), resume, sessions, messages, blocked: usage.blocked }
}

export type ObjectTurnBody = {
  objectType: string
  objectId: string
  question: string
  /** 接續指定的一串（同事分享的要自己選） */
  sessionId?: string
  /** 要不要把對話釘在物件上；預設要。金流物件必須是 false */
  pin: boolean
  /** 不接續，開新的一串 */
  fresh: boolean
}

export function sanitizeObjectTurn(raw: unknown): ObjectTurnBody {
  const b = (raw ?? {}) as Record<string, unknown>
  const s = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "")
  const body: ObjectTurnBody = {
    objectType: s(b.objectType, 40),
    objectId: s(b.objectId, 120),
    question: s(b.question, 8000),
    sessionId: s(b.sessionId, 60) || undefined,
    pin: b.pin !== false,
    fresh: b.fresh === true,
  }
  if (!body.objectType || !body.objectId || !body.question) throw new AiObjectError("bad_request")
  return body
}

export type PreparedObjectTurn = { prepared: PreparedTurn; input: TurnInput; session: AiSessionView; object: ObjectAiView }

/**
 * 第一段（與 prepareTurn 一樣，失敗整則不成立）：查物件 → 找或開對話（必要時釘上）→ 寫入使用者訊息與 assistant 佔位。
 * 第二段沿用 executeTurn（路由掛在 after() 上）。
 */
export async function prepareObjectTurn(actor: AiActor, body: ObjectTurnBody): Promise<PreparedObjectTurn> {
  const object = await readableObject(actor, body.objectType, body.objectId, { wantPin: body.pin })
  const pinRef = body.pin ? { type: object.type, ref: object.id } : undefined
  let sessionId = ""

  if (body.sessionId) {
    const row = await visibleSession(actor, body.sessionId)
    if (row.objectType && (row.objectType !== object.type || row.objectRef !== object.id)) throw new AiObjectError("pinned_elsewhere")
    // 自己沒釘的對話拿來問這個物件：照要求釘上（只有建立者能釘）
    if (!row.objectType && pinRef && row.ownerId === actor.profileId) {
      await db.operatingAiSession.update({ where: { id: row.id }, data: { objectType: pinRef.type, objectRef: pinRef.ref, objectPinnedAt: new Date() } })
    }
    sessionId = row.id
  } else if (!body.fresh && pinRef) {
    const rows = await pinnedSessions(actor, object.type, object.id)
    const resume = rows.find((row) => isResumable(row, actor))
    if (resume) sessionId = resume.id
  }

  if (!sessionId) {
    let preset = object.preset
    // 金流助理只有負責人能開（createSession 也會擋）；工具組沒開放就退回日誌助理
    if ((preset === "cashflow" && !isOwnerSeat(actor.seatKey)) || !AI_AGENTS_LIVE.has(preset)) preset = "journal"
    const created = await createSession(actor, preset, undefined, pinRef)
    sessionId = created.id
  }

  // 物件本身一定當成這一則的上下文（resolvePins 依 viewer 的語料解析，私人或共享對話不帶的會自動略過）
  const input: TurnInput = { text: body.question, pins: [{ ty: object.type, rid: object.id }] }
  const prepared = await prepareTurn(actor, sessionId, input, { objectChecked: true })
  // prepareTurn 在同一個交易裡自動取了標題；回給畫面的是取好標題之後的那一列
  const fresh = (await db.operatingAiSession.findUnique({ where: { id: sessionId } })) ?? prepared.session
  const view = toSessionView(fresh, actor)
  return { prepared, input, session: { ...view, object: view.object ?? (prepared.session.objectType ? { type: object.type, ref: object.id } : null) }, object: objectView(object) }
}

/**
 * 把自己的對話釘到物件上，或取消釘選（AI 模組裡的「釘到物件」）。只有建立者能做；釘之前查讀取權限、擋金流。
 */
export async function pinSessionToObject(actor: AiActor, sessionId: string, target: { type: string; id: string } | null): Promise<AiSessionView> {
  const row = await ownedSession(actor, sessionId)
  if (!target) {
    const updated = await db.operatingAiSession.update({ where: { id: row.id }, data: { objectType: null, objectRef: null, objectPinnedAt: null } })
    return toSessionView(updated, actor)
  }
  const object = await readableObject(actor, target.type, target.id, { wantPin: true })
  // 金流對話（月結）本身不能釘到任何物件：它不能分享，也不該出現在別的模組的 AI 分段
  if (UNSHAREABLE_AGENTS.has(row.agent)) throw new AiObjectError("finance_unpinnable")
  const updated = await db.operatingAiSession.update({
    where: { id: row.id },
    data: { objectType: object.type, objectRef: object.id, objectPinnedAt: new Date() },
  })
  return toSessionView(updated, actor)
}
