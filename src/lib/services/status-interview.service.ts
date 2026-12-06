import "server-only"

import { randomUUID } from "node:crypto"

import type Anthropic from "@anthropic-ai/sdk"
import type { Prisma } from "@prisma/client"

import { teamLines } from "@/lib/ai/daily-notes/daily-notes"
import { claudeClient, warmClaudeAuth } from "@/lib/ai/journal-ai/claude-auth"
import { costMicroUsd } from "@/lib/ai/journal-ai/models"
import { configuredProviders } from "@/lib/ai/journal-ai/runner"
import { getYuanzhanSeats } from "@/lib/auth/yuanzhan-actor"
import { db } from "@/lib/db"
import { companyBudgetBlock } from "@/lib/services/operating-ai.service"
import { DEFAULT_ORG_KEY } from "@/lib/services/operating-settings.service"
import {
  aiReadable,
  answerSources,
  archiveAfterOf,
  canSeeAnswer,
  canSeeObservation,
  CODEBOOK,
  CODER_SYSTEM,
  CODER_TOOL,
  coderPrompt,
  crossCheck,
  displayWeek,
  FOLLOWUP_SYSTEM,
  FOLLOWUP_TOOL,
  followupPrompt,
  journalSources,
  MAX_ANSWER_CHARS,
  MAX_EDIT_CHARS,
  MAX_FOLLOWUPS,
  QUESTION_KEYS,
  ruleCoded,
  ruleFollowup,
  SITV_CODER_MAX_TOKENS,
  SITV_FOLLOWUP_MAX_TOKENS,
  SITV_MODEL,
  STATUS_INTERVIEW_SETTING_KEY,
  taipeiDate,
  TEMPLATE_VERSION,
  validateCoded,
  validateFollowup,
  WEEKLY_QUESTIONS,
  weekLabel,
  windowState,
  wipOf,
  type CodedDraft,
  type Question,
  type QuestionKey,
  type SourceText,
  type TaskRef,
  type Viewer,
} from "@/lib/status-interview/status-interview"

/**
 * 實況訪談服務（RES-048 ITV-1～6 · PLN-077 第 23 輪）。由 /api/company/operating/status-interview 與
 * /api/cron/status-interview 呼叫；檢查腳本直接呼叫（注入假的 AI）。
 *
 * 權限（每一筆讀取都經過 status-interview.ts 的 canSee*）：
 *   - 本人：自己的場次、原始回答（含封存的）、全部觀察（待確認／確認／修改／隱藏）。
 *   - 負責人：別人的只有「本人確認或修改過」的觀察（附原話與來源），看不到別人的原始回答、待確認或隱藏的觀察。
 *   - 其他成員：看不到別人的任何一筆（回應裡不出現別人的席位、場次或觀察）。
 *   - 不寫共用備註、不進共享對話、不進任何人的公司 AI 上下文（公司 AI 的工具庫沒有讀這幾張表的工具）。
 * 保存：原文一直保留（沒有刪除路徑）；建立 90 天後只標封存，封存後 AI 不再讀。
 * AI：走公司 AI（Claude）與公司 AI 月預算；負責人可用隱藏的組織設定 ai.statusInterview 關（預設開）。
 *     沒接上、關掉、或額度用完時：不追問，編碼改用規則版（一樣只是草稿，本人確認才算）。
 */

export type SitvActor = { seat: string; owner: boolean; workspaceId: string; profileId: string }
export class SitvError extends Error {
  constructor(
    public code: string,
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

export type SitvUsage = { costMicroUsd: number; model: string; mock: boolean; input?: number; output?: number }
export type FollowupGenerator = (input: { question: Question; text: string; previous: Array<{ q: string; a: string | null }> }) => Promise<{ raw: unknown; usage: SitvUsage }>
export type CoderGenerator = (input: { sources: SourceText[] }) => Promise<{ raw: unknown; usage: SitvUsage }>
export type SitvAi = { followup: FollowupGenerator | null; coder: CoderGenerator | null }

type Followup = { q: string; a: string | null; at: string }
const fu = (v: unknown): Followup[] => (Array.isArray(v) ? (v as Followup[]) : [])
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null)

/** 負責人在組織設定關掉了沒有（沒有存過＝開，Owner：#10 核准用 AI 訪談）。 */
export async function statusInterviewAiEnabled(): Promise<boolean> {
  const row = await db.organizationSetting.findUnique({ where: { orgKey_key: { orgKey: DEFAULT_ORG_KEY, key: STATUS_INTERVIEW_SETTING_KEY } }, select: { value: true } })
  return row?.value !== false
}

async function ensureTemplate(workspaceId: string) {
  const where = { workspaceId_kind_version: { workspaceId, kind: "weekly", version: TEMPLATE_VERSION } }
  const found = await db.statusInterviewTemplate.findUnique({ where })
  if (found) return found
  try {
    return await db.statusInterviewTemplate.create({
      data: { workspaceId, kind: "weekly", version: TEMPLATE_VERSION, questions: WEEKLY_QUESTIONS as unknown as Prisma.InputJsonValue, codebook: CODEBOOK as unknown as Prisma.InputJsonValue },
    })
  } catch (error) {
    if ((error as { code?: string })?.code === "P2002") return db.statusInterviewTemplate.findUniqueOrThrow({ where })
    throw error
  }
}

/** 這週的場次：作答窗開著才建；過了關窗時間還是 open 的改成 expired（不追討）。 */
async function currentSession(actor: SitvActor, now: Date) {
  const win = windowState(now)
  let row = await db.statusInterviewSession.findUnique({ where: { workspaceId_seat_kind_week: { workspaceId: actor.workspaceId, seat: actor.seat, kind: "weekly", week: win.previous.week } } })
  if (!row && win.open) {
    await ensureTemplate(actor.workspaceId)
    try {
      row = await db.statusInterviewSession.create({
        data: { workspaceId: actor.workspaceId, seat: actor.seat, kind: "weekly", week: win.week, templateVersion: TEMPLATE_VERSION, opensAt: win.opensAt, closesAt: win.closesAt },
      })
    } catch (error) {
      if ((error as { code?: string })?.code !== "P2002") throw error
      row = await db.statusInterviewSession.findUnique({ where: { workspaceId_seat_kind_week: { workspaceId: actor.workspaceId, seat: actor.seat, kind: "weekly", week: win.week } } })
    }
  }
  if (row && row.status === "open" && now >= row.closesAt) row = await db.statusInterviewSession.update({ where: { id: row.id }, data: { status: "expired" } })
  return row
}

type ObsRow = Awaited<ReturnType<typeof db.statusObservation.findMany>>[number]
function obsView(o: ObsRow, viewer: Viewer) {
  const mine = o.seat === viewer.seat
  return {
    id: o.id,
    seat: o.seat,
    week: o.week,
    itemRef: o.itemRef,
    itemLabel: o.itemLabel,
    code: o.code,
    // 本人修改過的說法優先（負責人看到的是修改後的）
    value: o.personState === "edited" && o.personText ? o.personText : o.value,
    quotes: o.quotes,
    strength: o.strength,
    confidence: o.confidence,
    observedOn: o.observedOn,
    // 本人才看得到自己的待確認／隱藏狀態；負責人只會拿到 confirmed／edited
    personState: o.personState,
    ...(mine ? { aiValue: o.value } : {}),
  }
}

export async function getStatusInterviewView(actor: SitvActor, now = new Date()) {
  const win = windowState(now)
  const viewer: Viewer = { seat: actor.seat, owner: actor.owner }
  const session = await currentSession(actor, now)
  const answers = session ? await db.statusAnswer.findMany({ where: { sessionId: session.id }, orderBy: { createdAt: "asc" } }) : []
  const week = displayWeek(now)
  const mineRows = await db.statusObservation.findMany({ where: { workspaceId: actor.workspaceId, seat: actor.seat }, orderBy: [{ week: "desc" }, { createdAt: "asc" }], take: 200 })
  // 組織開關（ai.statusInterview）只給負責人（安全線 H1，與設定頁同一條）；成員畫面不讀這個欄位。
  const aiOn = actor.owner ? await statusInterviewAiEnabled() : null
  const me = {
    seat: actor.seat,
    session:
      session && canSeeAnswer(viewer, session)
        ? {
            id: session.id,
            week: session.week,
            label: weekLabel(session.week),
            status: session.status,
            opensAt: iso(session.opensAt),
            closesAt: iso(session.closesAt),
            answeredAt: iso(session.answeredAt),
            archived: !!session.archivedAt,
            answers: answers.map((a) => ({ questionKey: a.questionKey, text: a.text, followups: fu(a.followups), archived: !!a.archivedAt })),
          }
        : null,
    observations: mineRows.filter((o) => o.week === week).map((o) => obsView(o, viewer)),
    history: mineRows.filter((o) => o.week !== week).slice(0, 60).map((o) => obsView(o, viewer)),
  }
  const base = {
    ok: true as const,
    week,
    label: weekLabel(week),
    window: { week: win.week, open: win.open, opensAt: iso(win.opensAt), closesAt: iso(win.closesAt), next: { week: win.next.week, label: weekLabel(win.next.week), opensAt: iso(win.next.opensAt), closesAt: iso(win.next.closesAt) } },
    questions: WEEKLY_QUESTIONS,
    maxFollowups: MAX_FOLLOWUPS,
    ...(aiOn === null ? {} : { aiEnabled: aiOn }),
    me,
  }
  if (!actor.owner) return base
  // 負責人：每個人本週「本人確認過」的觀察＋實況 WIP。只查 confirmed／edited，查詢端就不拿待確認與隱藏的。
  const seats = [...new Set(getYuanzhanSeats().map((s) => s.actor as string))]
  const [teamRows, sessions] = await Promise.all([
    db.statusObservation.findMany({ where: { workspaceId: actor.workspaceId, week, personState: { in: ["confirmed", "edited"] } }, orderBy: { createdAt: "asc" } }),
    db.statusInterviewSession.findMany({ where: { workspaceId: actor.workspaceId, week }, select: { seat: true, status: true, answeredAt: true } }),
  ])
  const visible = teamRows.filter((o) => canSeeObservation(viewer, o))
  const team = seats.map((seat) => {
    const rows = visible.filter((o) => o.seat === seat)
    const s = sessions.find((x) => x.seat === seat)
    return { seat, status: s?.status ?? null, answeredAt: iso(s?.answeredAt), ...wipOf(rows), observations: rows.map((o) => obsView(o, viewer)) }
  })
  const historyRows = await db.statusObservation.findMany({ where: { workspaceId: actor.workspaceId, week: { not: week }, personState: { in: ["confirmed", "edited"] } }, orderBy: [{ week: "desc" }, { createdAt: "asc" }], take: 120 })
  return { ...base, team, teamHistory: historyRows.filter((o) => canSeeObservation(viewer, o)).map((o) => obsView(o, viewer)) }
}

/* ------------------------------------------------------------------ */
/* 寫入                                                                */
/* ------------------------------------------------------------------ */
async function ownOpenSession(actor: SitvActor, sessionId: string, now: Date) {
  const s = await db.statusInterviewSession.findFirst({ where: { id: sessionId, workspaceId: actor.workspaceId } })
  // 別人的場次一律當作不存在（不透露有沒有這一場）
  if (!s || s.seat !== actor.seat) throw new SitvError("not_found", 404, "找不到這一場訪談。")
  if (s.status !== "open" || now < s.opensAt || now >= s.closesAt) throw new SitvError("closed", 409, "這一場訪談已經關閉。")
  return s
}

/**
 * AI 帳本（status_interview_sessions.usage）一律用資料庫原子操作，不讀出來改再寫回（並行請求不會掉帳）：
 *   1. 呼叫模型「之前」先條件式追加一筆預留（估價、標 pending），條件是這一場、這一題這一步已經呼叫的次數 < 上限。
 *      同一列的 UPDATE 在 Postgres 會排隊，後到的那一筆用最新的 usage 重新判斷條件 —— 並行也不會超過上限。
 *   2. 模型回來後把那一筆換成實際用量；模型丟錯就換成 0 元、標 error。帳本筆數＝模型呼叫次數。
 */
type LedgerSlot = { id: string }
async function reserveCall(sessionId: string, seat: string, step: "followup" | "code", questionKey: string, limit: number, now: Date, maxTokens: number): Promise<LedgerSlot | null> {
  const id = randomUUID()
  const estimate = costMicroUsd(SITV_MODEL, { input: 3000, output: maxTokens, cacheRead: 0, cacheWrite: 0 })
  const entry = JSON.stringify([{ id, step, questionKey, costMicroUsd: Math.max(0, Math.round(Number(estimate) || 0)), model: SITV_MODEL, mock: false, pending: true, at: now.toISOString(), by: seat }])
  const n = await db.$executeRaw`
    UPDATE status_interview_sessions
       SET usage = usage || ${entry}::jsonb, updated_at = (now() AT TIME ZONE 'utc')
     WHERE id = ${sessionId}::uuid
       AND (SELECT count(*) FROM jsonb_array_elements(usage) e WHERE e->>'step' = ${step} AND e->>'questionKey' = ${questionKey}) < ${limit}`
  return n === 1 ? { id } : null
}
async function settleCall(sessionId: string, slot: LedgerSlot, seat: string, step: string, questionKey: string, usage: SitvUsage | null, now: Date) {
  const cost = usage ? Math.max(0, Math.round(Number(usage.costMicroUsd) || 0)) : 0
  const real = JSON.stringify({ ...(usage ?? { model: SITV_MODEL, mock: false }), ...(usage ? {} : { error: true }), id: slot.id, step, questionKey, costMicroUsd: cost, at: now.toISOString(), by: seat })
  await db.$executeRaw`
    UPDATE status_interview_sessions
       SET usage = (SELECT coalesce(jsonb_agg(CASE WHEN t.e->>'id' = ${slot.id} THEN ${real}::jsonb ELSE t.e END ORDER BY t.ord), '[]'::jsonb)
                      FROM jsonb_array_elements(usage) WITH ORDINALITY AS t(e, ord)),
           updated_at = (now() AT TIME ZONE 'utc')
     WHERE id = ${sessionId}::uuid`
}
/** 呼叫一次模型並記帳；超過上限回 null（不呼叫）。模型丟錯時帳本記 0 元錯誤、回 null。 */
async function meteredCall<T extends { usage: SitvUsage }>(sessionId: string, seat: string, step: "followup" | "code", questionKey: string, limit: number, now: Date, maxTokens: number, call: () => Promise<T>): Promise<T | null> {
  const slot = await reserveCall(sessionId, seat, step, questionKey, limit, now, maxTokens)
  if (!slot) return null
  try {
    const res = await call()
    await settleCall(sessionId, slot, seat, step, questionKey, res.usage, now)
    return res
  } catch (error) {
    await settleCall(sessionId, slot, seat, step, questionKey, null, now)
    console.error("[status-interview] model call failed:", error instanceof Error ? error.message.slice(0, 200) : error)
    return null
  }
}

/** 這一場是本人的嗎（clientRef 登記之前先查，別人的場次一律「找不到」）。 */
export async function ownSessionOrThrow(actor: SitvActor, sessionId: string) {
  const s = await db.statusInterviewSession.findFirst({ where: { id: sessionId, workspaceId: actor.workspaceId }, select: { seat: true } })
  if (!s || s.seat !== actor.seat) throw new SitvError("not_found", 404, "找不到這一場訪談。")
}

/** API 的 clientRef：同一場次同一個 clientRef 只處理一次（網路重送不重複收費）。原子判斷＋寫入。 */
export async function claimClientRef(sessionId: string, clientRef: string): Promise<boolean> {
  const ref = clientRef.slice(0, 80)
  const n = await db.$executeRaw`
    UPDATE status_interview_sessions
       SET client_refs = client_refs || to_jsonb(${ref}::text), updated_at = (now() AT TIME ZONE 'utc')
     WHERE id = ${sessionId}::uuid AND NOT jsonb_exists(client_refs, ${ref})`
  return n === 1
}
export async function releaseClientRef(sessionId: string, clientRef: string) {
  const ref = clientRef.slice(0, 80)
  await db.$executeRaw`UPDATE status_interview_sessions SET client_refs = client_refs - ${ref}::text WHERE id = ${sessionId}::uuid`.catch(() => undefined)
}

/** 可以呼叫模型嗎：設定開、有產生器、公司 AI 月預算還有。 */
async function aiAllowed<T>(actor: SitvActor, gen: T | null, now: Date): Promise<T | null> {
  if (!gen) return null
  if (!(await statusInterviewAiEnabled())) return null
  if (await companyBudgetBlock(actor.workspaceId, actor.seat, now)) return null
  return gen
}

async function maybeFollowup(actor: SitvActor, sessionId: string, key: QuestionKey, ai: SitvAi, now: Date) {
  const a = await db.statusAnswer.findUnique({ where: { sessionId_questionKey: { sessionId, questionKey: key } } })
  if (!a || a.archivedAt) return
  const list = fu(a.followups)
  if (key === "confidence" || list.length >= MAX_FOLLOWUPS || list.some((f) => !f.a)) return
  const q = WEEKLY_QUESTIONS.find((x) => x.key === key)!
  let question: string | null = null
  const gen = await aiAllowed(actor, ai.followup, now)
  if (gen) {
    // 上限算的是「這一場、這一題實際呼叫模型的次數」（帳本），改答也不會歸零
    const res = await meteredCall(sessionId, actor.seat, "followup", key, MAX_FOLLOWUPS, now, SITV_FOLLOWUP_MAX_TOKENS, () => gen({ question: q, text: a.text, previous: list }))
    question = res ? validateFollowup(res.raw) : null
  } else {
    question = ruleFollowup(key, a.text, list.length)
  }
  if (!question) return
  await db.statusAnswer.update({ where: { id: a.id }, data: { followups: [...list, { q: question, a: null, at: now.toISOString() }] as Prisma.InputJsonValue } })
}

const cleanText = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r/g, "").trim().slice(0, max) : "")

export async function answerQuestion(actor: SitvActor, input: { sessionId: string; questionKey: string; text: string }, ai: SitvAi, now = new Date()) {
  const s = await ownOpenSession(actor, input.sessionId, now)
  if (!(QUESTION_KEYS as string[]).includes(input.questionKey)) throw new SitvError("bad_question", 400, "沒有這一題。")
  const key = input.questionKey as QuestionKey
  let text = cleanText(input.text, MAX_ANSWER_CHARS)
  if (key === "confidence") {
    const n = Number(text)
    if (!Number.isInteger(n) || n < 1 || n > 5) throw new SitvError("bad_scale", 400, "進度信心是 1 到 5。")
    text = String(n)
  }
  if (!text) throw new SitvError("empty", 400, "先寫點什麼，或按「跳過這週」。")
  let existing = await db.statusAnswer.findUnique({ where: { sessionId_questionKey: { sessionId: s.id, questionKey: key } } })
  if (!existing) {
    try {
      await db.statusAnswer.create({ data: { sessionId: s.id, questionKey: key, text, archiveAfter: archiveAfterOf(now) } })
      await maybeFollowup(actor, s.id, key, ai, now)
      return
    } catch (error) {
      // 並行的第一次作答撞唯一鍵：改走「已有回答」那條路
      if ((error as { code?: string })?.code !== "P2002") throw error
      existing = await db.statusAnswer.findUniqueOrThrow({ where: { sessionId_questionKey: { sessionId: s.id, questionKey: key } } })
    }
  }
  // 同一段文字重送：什麼都不做（不清追問、不呼叫模型）
  if (existing.text === text) return
  // 改答：原文換成新的、追問重來；模型呼叫次數照帳本累計，不會因為改答歸零
  await db.statusAnswer.update({ where: { id: existing.id }, data: { text, followups: [] } })
  await maybeFollowup(actor, s.id, key, ai, now)
}

export async function answerFollowup(actor: SitvActor, input: { sessionId: string; questionKey: string; text: string }, ai: SitvAi, now = new Date()) {
  const s = await ownOpenSession(actor, input.sessionId, now)
  const a = (QUESTION_KEYS as string[]).includes(input.questionKey) ? await db.statusAnswer.findUnique({ where: { sessionId_questionKey: { sessionId: s.id, questionKey: input.questionKey } } }) : null
  const list = a ? fu(a.followups) : []
  const pending = list.findIndex((f) => !f.a)
  const text = cleanText(input.text, MAX_ANSWER_CHARS)
  // 同一段追問回答重送：已經記下來了，什麼都不做
  if (a && pending < 0 && list.length && list[list.length - 1].a === text) return
  if (!a || pending < 0) throw new SitvError("no_followup", 409, "這一題沒有待回答的追問。")
  if (!text) throw new SitvError("empty", 400, "先寫點什麼。")
  list[pending] = { ...list[pending], a: text }
  await db.statusAnswer.update({ where: { id: a.id }, data: { followups: list as unknown as Prisma.InputJsonValue } })
  await maybeFollowup(actor, s.id, input.questionKey as QuestionKey, ai, now)
}

export async function skipSession(actor: SitvActor, sessionId: string, now = new Date()) {
  const s = await ownOpenSession(actor, sessionId, now)
  const n = await db.statusInterviewSession.updateMany({ where: { id: s.id, status: "open" }, data: { status: "skipped" } })
  if (!n.count) throw new SitvError("closed", 409, "這一場訪談已經關閉。")
}

/** 本人的工作（給交叉比對；不送 AI）。 */
async function tasksOf(actor: SitvActor): Promise<TaskRef[]> {
  const rows = await db.projectTask.findMany({ where: { project: { workspaceId: actor.workspaceId }, ownerKey: actor.seat, workbenchRef: { not: null } }, select: { workbenchRef: true, title: true, operatingStatus: true }, take: 300 })
  return rows.map((t) => ({ ref: "tk:" + t.workbenchRef, title: t.title, status: t.operatingStatus ?? "Todo" }))
}

/** 本人在圓展空間日誌、這一週（週一～關窗）寫的段落。私人日誌不查。 */
async function journalLinesOf(actor: SitvActor, s: { opensAt: Date; closesAt: Date }) {
  const from = new Date(`${taipeiDate(new Date(s.opensAt.getTime() - 4 * 24 * 60 * 60 * 1000))}T00:00:00.000Z`)
  const to = new Date(`${taipeiDate(s.closesAt)}T00:00:00.000Z`)
  const rows = await db.operatingJournalEntry.findMany({
    where: { workspaceId: actor.workspaceId, authorId: actor.profileId, visibility: "company", onDate: { gte: from, lte: to } },
    select: { onDate: true, title: true, blocks: true, authorId: true, visibility: true },
    orderBy: { onDate: "asc" },
  })
  return teamLines(rows, () => actor.seat)
}

export async function submitSession(actor: SitvActor, sessionId: string, ai: SitvAi, now = new Date()) {
  const s = await ownOpenSession(actor, sessionId, now)
  const answers = await db.statusAnswer.findMany({ where: { sessionId: s.id } })
  if (!answers.length) throw new SitvError("empty", 400, "至少回答一題，或按「跳過這週」。")
  // 只有一個請求能把 open 改成 answered（並行送出不會編碼兩次）
  const flipped = await db.statusInterviewSession.updateMany({ where: { id: s.id, status: "open" }, data: { status: "answered", answeredAt: now } })
  if (!flipped.count) throw new SitvError("closed", 409, "這一場訪談已經關閉。")
  // 送 AI 的只有：本人沒封存的回答＋本人圓展空間日誌的段落
  const readable = answers.filter((a) => aiReadable(a, s))
  const answerSrc = answerSources(s.id, s.week, readable)
  const sources = [...answerSrc, ...journalSources(await journalLinesOf(actor, s))]
  let drafts: CodedDraft[] = []
  const gen = await aiAllowed(actor, ai.coder, now)
  if (gen && sources.length) {
    // 模型丟錯：帳本記 0 元錯誤、退回規則版（不能讓場次變 answered 卻沒有觀察）
    const res = await meteredCall(s.id, actor.seat, "code", "*", 1, now, SITV_CODER_MAX_TOKENS, () => gen({ sources }))
    if (res) drafts = validateCoded(res.raw, sources)
  }
  if (!drafts.length) drafts = ruleCoded(sources)
  const checked = crossCheck(drafts, await tasksOf(actor), answerSrc)
  const observedOn = taipeiDate(now)
  for (const d of checked) {
    await db.statusObservation.create({
      data: {
        workspaceId: actor.workspaceId,
        seat: actor.seat,
        sessionId: s.id,
        projectId: d.projectId,
        itemRef: d.itemRef,
        itemLabel: d.item,
        code: d.code,
        value: d.value,
        quotes: d.quotes as unknown as Prisma.InputJsonValue,
        strength: d.strength,
        confidence: d.confidence,
        week: s.week,
        observedOn,
      },
    })
  }
  await db.statusInterviewSession.update({ where: { id: s.id }, data: { codedAt: new Date() } })
  return { observations: checked.length }
}

export async function decideObservation(actor: SitvActor, input: { id: string; action: string; text?: string }) {
  const o = await db.statusObservation.findFirst({ where: { id: input.id, workspaceId: actor.workspaceId } })
  // 只有本人能確認、修改、隱藏自己的觀察；別人的（包括負責人去動成員的）一律當作不存在
  if (!o || o.seat !== actor.seat) throw new SitvError("not_found", 404, "找不到這一筆觀察。")
  if (input.action === "confirm") return db.statusObservation.update({ where: { id: o.id }, data: { personState: "confirmed", decidedAt: new Date() } })
  if (input.action === "hide") return db.statusObservation.update({ where: { id: o.id }, data: { personState: "hidden", decidedAt: new Date() } })
  if (input.action === "edit") {
    const text = cleanText(input.text, MAX_EDIT_CHARS)
    if (!text) throw new SitvError("empty", 400, "改成什麼？")
    return db.statusObservation.update({ where: { id: o.id }, data: { personState: "edited", personText: text, decidedAt: new Date() } })
  }
  throw new SitvError("bad_action", 400, "不支援的動作。")
}

/* ------------------------------------------------------------------ */
/* 排程：關窗與封存（ITV-6）。只改狀態與封存時間，絕不刪除任何一列。          */
/* ------------------------------------------------------------------ */
export async function runStatusInterviewMaintenance(now = new Date()) {
  const expired = await db.statusInterviewSession.updateMany({ where: { status: "open", closesAt: { lte: now } }, data: { status: "expired" } })
  const answers = await db.statusAnswer.updateMany({ where: { archivedAt: null, archiveAfter: { lte: now } }, data: { archivedAt: now } })
  const sessions = await db.statusInterviewSession.updateMany({ where: { archivedAt: null, closesAt: { lte: new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000) } }, data: { archivedAt: now } })
  return { expired: expired.count, archivedAnswers: answers.count, archivedSessions: sessions.count }
}

/* ------------------------------------------------------------------ */
/* 正式的模型（Claude）。沒接上（或 JOURNAL_AI_PROVIDER=mock）就是 null：不追問、編碼走規則版。 */
/* ------------------------------------------------------------------ */
async function callTool(system: string, tool: { name: string }, content: string, maxTokens: number) {
  await warmClaudeAuth()
  const res = await claudeClient().beta.messages.create({
    model: SITV_MODEL,
    max_tokens: maxTokens,
    system,
    tools: [tool as unknown as Anthropic.Beta.Messages.BetaTool],
    tool_choice: { type: "tool", name: tool.name },
    messages: [{ role: "user", content }],
  })
  const block = res.content.find((b) => b.type === "tool_use")
  const u = res.usage
  const tokens = { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0 }
  return { raw: block && "input" in block ? block.input : {}, usage: { costMicroUsd: costMicroUsd(SITV_MODEL, tokens), model: SITV_MODEL, mock: false, input: tokens.input, output: tokens.output } }
}

export function liveStatusInterviewAi(): SitvAi {
  if (!configuredProviders().includes("anthropic")) return { followup: null, coder: null }
  return {
    followup: (x) => callTool(FOLLOWUP_SYSTEM, FOLLOWUP_TOOL, followupPrompt(x.question, x.text, x.previous), SITV_FOLLOWUP_MAX_TOKENS),
    coder: (x) => callTool(CODER_SYSTEM, CODER_TOOL, coderPrompt(x.sources), SITV_CODER_MAX_TOKENS),
  }
}
