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
import { classifyAudio, isAudioMime, MEDIA_MAX_BYTES } from "@/lib/operating-media/media-rules"
import { projectLevelForViewer } from "@/lib/services/asset-project-access"
import type { MediaStorage } from "@/lib/services/operating-media.service"
import { companyBudgetBlock } from "@/lib/services/operating-ai.service"
import { DEFAULT_ORG_KEY } from "@/lib/services/operating-settings.service"
import {
  aiReadable,
  answerSources,
  archiveAfterOf,
  canSeeAnswer,
  canSeeObservation,
  CODEBOOK,
  codesOf,
  codingSummary,
  CODER_SYSTEM,
  CODER_TOOL,
  coderPrompt,
  crossCheck,
  displayWeek,
  drawSample,
  FOLLOWUP_SYSTEM,
  FOLLOWUP_TOOL,
  followupPrompt,
  journalSources,
  MAX_ANSWER_CHARS,
  MAX_EDIT_CHARS,
  MAX_FOLLOWUPS,
  MAX_RECORDINGS_PER_QUESTION,
  MILESTONE_CODEBOOK,
  MILESTONE_CODER_SYSTEM,
  MILESTONE_CODER_TOOL,
  MILESTONE_QUESTIONS,
  MILESTONE_TEMPLATE_VERSION,
  milestoneWeek,
  milestoneWindow,
  NO_AI_KEYS,
  previousMonth,
  questionsOf,
  ruleCoded,
  ruleCodedMilestone,
  recordableKey,
  ruleFollowup,
  ruleSuggestions,
  SCALE_KEYS,
  SITV_SUGGEST_MAX_TOKENS,
  SUGGEST_SYSTEM,
  SUGGEST_TOOL,
  suggestPrompt,
  validateSuggestions,
  type AnswerWithSegments,
  type SuggestionDraft,
  type SuggestTargets,
  SITV_CODER_MAX_TOKENS,
  SITV_FOLLOWUP_MAX_TOKENS,
  SITV_MODEL,
  STATUS_INTERVIEW_SETTING_KEY,
  taipeiDate,
  TEAM_PULSE_MIN,
  teamPulseOf,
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
export type CoderGenerator = (input: { sources: SourceText[]; kind?: string }) => Promise<{ raw: unknown; usage: SitvUsage }>
export type SuggestGenerator = (input: { answers: AnswerWithSegments[]; targets: SuggestTargets }) => Promise<{ raw: unknown; usage: SitvUsage }>
/** suggest（第 44 輪 #75）可以不給：不給就走規則版建議。 */
export type SitvAi = { followup: FollowupGenerator | null; coder: CoderGenerator | null; suggest?: SuggestGenerator | null }

type Followup = { q: string; a: string | null; at: string }
const fu = (v: unknown): Followup[] => (Array.isArray(v) ? (v as Followup[]) : [])
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null)

/** 負責人在組織設定關掉了沒有（沒有存過＝開，Owner：#10 核准用 AI 訪談）。 */
export async function statusInterviewAiEnabled(): Promise<boolean> {
  const row = await db.organizationSetting.findUnique({ where: { orgKey_key: { orgKey: DEFAULT_ORG_KEY, key: STATUS_INTERVIEW_SETTING_KEY } }, select: { value: true } })
  return row?.value !== false
}

async function ensureTemplate(workspaceId: string, kind: "weekly" | "milestone" = "weekly") {
  const version = kind === "milestone" ? MILESTONE_TEMPLATE_VERSION : TEMPLATE_VERSION
  const where = { workspaceId_kind_version: { workspaceId, kind, version } }
  const found = await db.statusInterviewTemplate.findUnique({ where })
  if (found) return found
  try {
    return await db.statusInterviewTemplate.create({
      data: {
        workspaceId,
        kind,
        version,
        questions: (kind === "milestone" ? MILESTONE_QUESTIONS : WEEKLY_QUESTIONS) as unknown as Prisma.InputJsonValue,
        codebook: (kind === "milestone" ? MILESTONE_CODEBOOK : CODEBOOK) as unknown as Prisma.InputJsonValue,
      },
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
    kind: o.kind,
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
  // 每週實況的觀察（里程碑回顧另外列，不進每週 WIP）
  const mineRows = await db.statusObservation.findMany({ where: { workspaceId: actor.workspaceId, seat: actor.seat, kind: "weekly" }, orderBy: [{ week: "desc" }, { createdAt: "asc" }], take: 200 })
  const milestones = await myMilestoneReviews(actor, now)
  const teamPulse = await teamPulseFor(actor.workspaceId, week)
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
            recordings: await recordingsOf(session.id),
          }
        : null,
    observations: mineRows.filter((o) => o.week === week).map((o) => obsView(o, viewer)),
    history: mineRows.filter((o) => o.week !== week).slice(0, 60).map((o) => obsView(o, viewer)),
    // 狀態更新建議（#75）：只給本人（待確認的全部＋最近決定過的幾筆）
    suggestions: await mySuggestions(actor),
    milestones,
  }
  const base = {
    ok: true as const,
    week,
    label: weekLabel(week),
    window: { week: win.week, open: win.open, opensAt: iso(win.opensAt), closesAt: iso(win.closesAt), next: { week: win.next.week, label: weekLabel(win.next.week), opensAt: iso(win.next.opensAt), closesAt: iso(win.next.closesAt) } },
    questions: WEEKLY_QUESTIONS,
    milestoneQuestions: MILESTONE_QUESTIONS,
    maxFollowups: MAX_FOLLOWUPS,
    ...(aiOn === null ? {} : { aiEnabled: aiOn }),
    // 團隊狀態自評：全隊同一份分布（每個人看到的一樣），不帶任何人的席位（Owner #71）
    teamPulse,
    me,
  }
  if (!actor.owner) return base
  // 負責人：每個人本週「本人確認過」的觀察＋實況 WIP。只查 confirmed／edited，查詢端就不拿待確認與隱藏的。
  const seats = [...new Set(getYuanzhanSeats().map((s) => s.actor as string))]
  const [teamRows, sessions] = await Promise.all([
    db.statusObservation.findMany({ where: { workspaceId: actor.workspaceId, week, kind: "weekly", personState: { in: ["confirmed", "edited"] } }, orderBy: { createdAt: "asc" } }),
    db.statusInterviewSession.findMany({ where: { workspaceId: actor.workspaceId, week, kind: "weekly" }, select: { seat: true, status: true, answeredAt: true } }),
  ])
  const visible = teamRows.filter((o) => canSeeObservation(viewer, o))
  const team = seats.map((seat) => {
    const rows = visible.filter((o) => o.seat === seat)
    const s = sessions.find((x) => x.seat === seat)
    return { seat, status: s?.status ?? null, answeredAt: iso(s?.answeredAt), ...wipOf(rows), observations: rows.map((o) => obsView(o, viewer)) }
  })
  const historyRows = await db.statusObservation.findMany({ where: { workspaceId: actor.workspaceId, kind: "weekly", week: { not: week }, personState: { in: ["confirmed", "edited"] } }, orderBy: [{ week: "desc" }, { createdAt: "asc" }], take: 120 })
  // 里程碑回顧：負責人一樣只看本人確認或修改過的（查詢端就只拿 confirmed／edited）
  const msRows = await db.statusObservation.findMany({ where: { workspaceId: actor.workspaceId, kind: "milestone", personState: { in: ["confirmed", "edited"] } }, orderBy: { createdAt: "desc" }, take: 60 })
  return {
    ...base,
    team,
    teamHistory: historyRows.filter((o) => canSeeObservation(viewer, o)).map((o) => obsView(o, viewer)),
    milestoneReviews: msRows.filter((o) => canSeeObservation(viewer, o)).map((o) => obsView(o, viewer)),
    codingReview: await codingReviewFor(actor, now),
  }
}

/* ------------------------------------------------------------------ */
/* 里程碑回顧訪談（第 44 輪 · Owner #69）                                 */
/* ------------------------------------------------------------------ */
/**
 * 打開營運時才建立（不寄信、不推播）：最近 7 天內被標「已達成」的里程碑，本人是這個專案的參與者（SSOT-13，
 * 與專案硬碟同一條 projectLevelForViewer；負責人不因為是負責人就算參與）就各開一場。每人每個里程碑最多一場。
 * 里程碑改回進行中（completedAt 清空）就不再開新的；已經開的場次與回答照舊保留。
 */
async function ensureMilestoneSessions(actor: SitvActor, now: Date) {
  const since = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
  const rows = await db.projectMilestone.findMany({
    where: { status: "COMPLETED", completedAt: { gte: since, lte: now }, phaseNode: { project: { workspaceId: actor.workspaceId } } },
    select: { id: true, completedAt: true, phaseNode: { select: { projectId: true, project: { select: { operatingProfile: { select: { workbenchRef: true } } } } } } },
    orderBy: { completedAt: "desc" },
    take: 30,
  })
  if (!rows.length) return
  const existing = await db.statusInterviewSession.findMany({ where: { workspaceId: actor.workspaceId, seat: actor.seat, kind: "milestone", subjectRef: { in: rows.map((m) => m.id) } }, select: { subjectRef: true } })
  const have = new Set(existing.map((e) => e.subjectRef))
  const viewer = { workspaceId: actor.workspaceId, profileId: actor.profileId, seatKey: actor.seat, full: false, peer: [] }
  for (const m of rows) {
    if (have.has(m.id) || !m.completedAt) continue
    // 參與者才開（負責人沒參與這個專案也不開）
    if ((await projectLevelForViewer(viewer, m.phaseNode.projectId)) === "none") continue
    const w = milestoneWindow(m.completedAt)
    if (now >= w.closesAt) continue
    await ensureTemplate(actor.workspaceId, "milestone")
    try {
      await db.statusInterviewSession.create({
        data: {
          workspaceId: actor.workspaceId,
          seat: actor.seat,
          kind: "milestone",
          week: milestoneWeek(m.id),
          subjectRef: m.id,
          projectId: m.phaseNode.project.operatingProfile?.workbenchRef ?? null,
          templateVersion: MILESTONE_TEMPLATE_VERSION,
          opensAt: w.opensAt,
          closesAt: w.closesAt,
        },
      })
    } catch (error) {
      if ((error as { code?: string })?.code !== "P2002") throw error
    }
  }
}

/** 本人的里程碑回顧（最近 20 場）：場次、原始回答（只有本人）、觀察（待確認／確認／修改／隱藏）。 */
async function myMilestoneReviews(actor: SitvActor, now: Date) {
  await ensureMilestoneSessions(actor, now)
  const sessions = await db.statusInterviewSession.findMany({ where: { workspaceId: actor.workspaceId, seat: actor.seat, kind: "milestone" }, orderBy: { opensAt: "desc" }, take: 20 })
  if (!sessions.length) return []
  const viewer: Viewer = { seat: actor.seat, owner: actor.owner }
  const ids = sessions.map((s) => s.id)
  const [answers, obs, titles] = await Promise.all([
    db.statusAnswer.findMany({ where: { sessionId: { in: ids } }, orderBy: { createdAt: "asc" } }),
    db.statusObservation.findMany({ where: { sessionId: { in: ids }, seat: actor.seat }, orderBy: { createdAt: "asc" } }),
    db.projectMilestone.findMany({ where: { id: { in: sessions.map((s) => s.subjectRef ?? "").filter(Boolean) } }, select: { id: true, title: true, workbenchRef: true } }),
  ])
  const out = []
  for (let s of sessions) {
    if (s.status === "open" && now >= s.closesAt) s = await db.statusInterviewSession.update({ where: { id: s.id }, data: { status: "expired" } })
    if (!canSeeAnswer(viewer, s)) continue
    const t = titles.find((x) => x.id === s.subjectRef)
    out.push({
      id: s.id,
      kind: "milestone" as const,
      milestoneRef: t?.workbenchRef ?? null,
      title: t?.title ?? "（里程碑已刪除）",
      projectId: s.projectId,
      status: s.status,
      opensAt: iso(s.opensAt),
      closesAt: iso(s.closesAt),
      answeredAt: iso(s.answeredAt),
      archived: !!s.archivedAt,
      answers: answers.filter((a) => a.sessionId === s.id).map((a) => ({ questionKey: a.questionKey, text: a.text, followups: fu(a.followups), archived: !!a.archivedAt })),
      recordings: await recordingsOf(s.id),
      observations: obs.filter((o) => o.sessionId === s.id).map((o) => obsView(o, viewer)),
    })
  }
  return out
}

/* ------------------------------------------------------------------ */
/* 團隊狀態自評（第 44 輪 · Owner #71）                                    */
/* ------------------------------------------------------------------ */
/** 這一週已送出的每週場次裡第 5 題的分數，彙總成全隊分布。回傳不帶席位、場次或任何人的文字。 */
async function teamPulseFor(workspaceId: string, week: string) {
  const rows = await db.statusAnswer.findMany({
    where: { questionKey: "team", session: { workspaceId, week, kind: "weekly", status: "answered" } },
    select: { text: true },
  })
  const pulse = teamPulseOf(rows.map((r) => r.text))
  // 只有 1 人回答時不給分布（等於直接顯示那個人的分數）；2 人以上照 Owner #71 顯示
  if (pulse.n < TEAM_PULSE_MIN) return { week, label: weekLabel(week), n: pulse.n, dist: null, median: null, hidden: true as const }
  return { week, label: weekLabel(week), ...pulse, hidden: false as const }
}

/* ------------------------------------------------------------------ */
/* 每月抽樣複核（第 44 輪 · Owner #70）                                    */
/* ------------------------------------------------------------------ */
/**
 * 只有負責人。樣本由系統依月份固定抽（每月 10 筆、每分類至少 1 筆），只從上個月「本人已確認或修改」的觀察抽；
 * 負責人看到的就是他本來就看得到的（項目、AI 判斷、本人修改後的說法、原話），只判分類對不對。
 * 回應不帶席位（不分人、不排名），結果只彙總到分類層級；不送 AI、不對外。
 */
async function codingReviewFor(actor: SitvActor, now: Date) {
  if (!actor.owner) return null
  const viewer: Viewer = { seat: actor.seat, owner: true }
  const month = previousMonth(now)
  let rows = await db.statusCodingReview.findMany({ where: { workspaceId: actor.workspaceId, month }, include: { observation: true }, orderBy: { createdAt: "asc" } })
  if (!rows.length) {
    const candidates = await db.statusObservation.findMany({
      where: { workspaceId: actor.workspaceId, observedOn: { startsWith: `${month}-` }, personState: { in: ["confirmed", "edited"] } },
      select: { id: true, code: true },
      take: 2000,
    })
    const sample = drawSample(month, candidates)
    if (sample.length) {
      await db.statusCodingReview.createMany({ data: sample.map((c) => ({ workspaceId: actor.workspaceId, month, observationId: c.id, code: c.code })), skipDuplicates: true })
      rows = await db.statusCodingReview.findMany({ where: { workspaceId: actor.workspaceId, month }, include: { observation: true }, orderBy: { createdAt: "asc" } })
    }
  }
  const decided = await db.statusObservation.findMany({
    where: { workspaceId: actor.workspaceId, observedOn: { startsWith: `${month}-` }, personState: { in: ["confirmed", "edited", "hidden"] } },
    select: { code: true, personState: true },
    take: 5000,
  })
  const items = rows
    // 失效即收緊：觀察後來不再是負責人看得到的狀態（不會發生，但萬一）就不出現在樣本裡
    .filter((r) => canSeeObservation(viewer, r.observation) && ["confirmed", "edited"].includes(r.observation.personState))
    .map((r) => {
      const o = r.observation
      return {
        id: r.id,
        kind: o.kind,
        code: r.code,
        itemLabel: o.itemLabel,
        value: o.personState === "edited" && o.personText ? o.personText : o.value,
        quotes: o.quotes,
        verdict: r.verdict,
        correctCode: r.correctCode,
      }
    })
  return {
    month,
    items,
    pending: items.filter((i) => !i.verdict).length,
    summary: codingSummary(rows.map((r) => ({ code: r.code, verdict: r.verdict })), decided),
  }
}

/** 負責人記下某一筆樣本的分類對不對。成員、清單外的值、別的工作區的列一律拒絕。 */
export async function reviewCoding(actor: SitvActor, input: { id: string; verdict: string; correctCode?: string }) {
  if (!actor.owner) throw new SitvError("not_found", 404, "找不到這一筆樣本。")
  const r = await db.statusCodingReview.findFirst({ where: { id: input.id, workspaceId: actor.workspaceId }, include: { observation: { select: { kind: true } } } })
  if (!r) throw new SitvError("not_found", 404, "找不到這一筆樣本。")
  if (input.verdict !== "right" && input.verdict !== "wrong") throw new SitvError("bad_verdict", 400, "只能選「對」或「不對」。")
  let correctCode: string | null = null
  if (input.verdict === "wrong") {
    const c = String(input.correctCode ?? "")
    if (c && (!codesOf(r.observation.kind).includes(c) || c === r.code)) throw new SitvError("bad_code", 400, "正確分類要是這一組分類裡、和 AI 不同的一個。")
    correctCode = c || null
  }
  return db.statusCodingReview.update({ where: { id: r.id }, data: { verdict: input.verdict, correctCode, reviewerSeat: actor.seat, reviewedAt: new Date() } })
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
type LedgerSlot = { id: string; estimate: number }
async function reserveCall(sessionId: string, seat: string, step: "followup" | "code" | "suggest", questionKey: string, limit: number, now: Date, maxTokens: number): Promise<LedgerSlot | null> {
  const id = randomUUID()
  const estimate = Math.max(0, Math.round(Number(costMicroUsd(SITV_MODEL, { input: 3000, output: maxTokens, cacheRead: 0, cacheWrite: 0 })) || 0))
  const entry = JSON.stringify([{ id, step, questionKey, costMicroUsd: estimate, model: SITV_MODEL, mock: false, pending: true, at: now.toISOString(), by: seat }])
  const n = await db.$executeRaw`
    UPDATE status_interview_sessions
       SET usage = usage || ${entry}::jsonb, updated_at = (now() AT TIME ZONE 'utc')
     WHERE id = ${sessionId}::uuid
       AND (SELECT count(*) FROM jsonb_array_elements(usage) e WHERE e->>'step' = ${step} AND e->>'questionKey' = ${questionKey}) < ${limit}`
  return n === 1 ? { id, estimate } : null
}
async function settleCall(sessionId: string, slot: LedgerSlot, seat: string, step: string, questionKey: string, usage: SitvUsage | null, now: Date) {
  // 模型丟錯或逾時（第 44 輪）：供應商那邊可能已經計費，保留預留時的估價、標 estimated，不記 0（寧可多算、不少算）
  const cost = usage ? Math.max(0, Math.round(Number(usage.costMicroUsd) || 0)) : slot.estimate
  const real = JSON.stringify({ ...(usage ?? { model: SITV_MODEL, mock: false }), ...(usage ? {} : { error: true, estimated: true }), id: slot.id, step, questionKey, costMicroUsd: cost, at: now.toISOString(), by: seat })
  await db.$executeRaw`
    UPDATE status_interview_sessions
       SET usage = (SELECT coalesce(jsonb_agg(CASE WHEN t.e->>'id' = ${slot.id} THEN ${real}::jsonb ELSE t.e END ORDER BY t.ord), '[]'::jsonb)
                      FROM jsonb_array_elements(usage) WITH ORDINALITY AS t(e, ord)),
           updated_at = (now() AT TIME ZONE 'utc')
     WHERE id = ${sessionId}::uuid`
}
/** 呼叫一次模型並記帳；超過上限回 null（不呼叫）。模型丟錯時帳本保留估價、標錯誤，回 null。 */
async function meteredCall<T extends { usage: SitvUsage }>(sessionId: string, seat: string, step: "followup" | "code" | "suggest", questionKey: string, limit: number, now: Date, maxTokens: number, call: () => Promise<T>): Promise<T | null> {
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
export const MAX_CLIENT_REFS = 64
export async function claimClientRef(sessionId: string, clientRef: string): Promise<boolean> {
  const ref = clientRef.slice(0, 80)
  // 只保留最近 64 個（第 44 輪）：最舊的丟掉。場次只開 48 小時（里程碑 7 天），模型呼叫另有帳本上限，不會因此多收費。
  const n = await db.$executeRaw`
    UPDATE status_interview_sessions
       SET client_refs = (SELECT coalesce(jsonb_agg(t.e ORDER BY t.ord), '[]'::jsonb)
                            FROM jsonb_array_elements(client_refs || to_jsonb(${ref}::text)) WITH ORDINALITY AS t(e, ord)
                           WHERE t.ord > jsonb_array_length(client_refs) + 1 - ${MAX_CLIENT_REFS}),
           updated_at = (now() AT TIME ZONE 'utc')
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

async function maybeFollowup(actor: SitvActor, sessionId: string, key: QuestionKey, ai: SitvAi, now: Date, kind = "weekly") {
  // 量表題（進度信心、團隊狀態自評）不追問；團隊狀態自評也不送 AI（Owner #71）
  if ((SCALE_KEYS as string[]).includes(key) || (NO_AI_KEYS as string[]).includes(key)) return
  const a = await db.statusAnswer.findUnique({ where: { sessionId_questionKey: { sessionId, questionKey: key } } })
  if (!a || a.archivedAt) return
  const list = fu(a.followups)
  if (list.length >= MAX_FOLLOWUPS || list.some((f) => !f.a)) return
  const q = questionsOf(kind).find((x) => x.key === key)
  if (!q) return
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
  // 題目要是這一場那一組的（每週實況五題、里程碑回顧四題）
  if (!questionsOf(s.kind).some((q) => q.key === input.questionKey)) throw new SitvError("bad_question", 400, "沒有這一題。")
  const key = input.questionKey as QuestionKey
  let text = cleanText(input.text, MAX_ANSWER_CHARS)
  if ((SCALE_KEYS as string[]).includes(key)) {
    const n = Number(text)
    if (!Number.isInteger(n) || n < 1 || n > 5) throw new SitvError("bad_scale", 400, key === "team" ? "團隊狀態是 1 到 5。" : "進度信心是 1 到 5。")
    text = String(n)
  }
  if (!text) throw new SitvError("empty", 400, "先寫點什麼，或按「跳過這週」。")
  let existing = await db.statusAnswer.findUnique({ where: { sessionId_questionKey: { sessionId: s.id, questionKey: key } } })
  if (!existing) {
    try {
      await db.statusAnswer.create({ data: { sessionId: s.id, questionKey: key, text, archiveAfter: archiveAfterOf(now) } })
      await maybeFollowup(actor, s.id, key, ai, now, s.kind)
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
  await maybeFollowup(actor, s.id, key, ai, now, s.kind)
}

export async function answerFollowup(actor: SitvActor, input: { sessionId: string; questionKey: string; text: string }, ai: SitvAi, now = new Date()) {
  const s = await ownOpenSession(actor, input.sessionId, now)
  const a = questionsOf(s.kind).some((q) => q.key === input.questionKey) ? await db.statusAnswer.findUnique({ where: { sessionId_questionKey: { sessionId: s.id, questionKey: input.questionKey } } }) : null
  const list = a ? fu(a.followups) : []
  const pending = list.findIndex((f) => !f.a)
  const text = cleanText(input.text, MAX_ANSWER_CHARS)
  // 同一段追問回答重送：已經記下來了，什麼都不做
  if (a && pending < 0 && list.length && list[list.length - 1].a === text) return
  if (!a || pending < 0) throw new SitvError("no_followup", 409, "這一題沒有待回答的追問。")
  if (!text) throw new SitvError("empty", 400, "先寫點什麼。")
  list[pending] = { ...list[pending], a: text }
  await db.statusAnswer.update({ where: { id: a.id }, data: { followups: list as unknown as Prisma.InputJsonValue } })
  await maybeFollowup(actor, s.id, input.questionKey as QuestionKey, ai, now, s.kind)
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
  if (s.kind === "milestone") return submitMilestone(actor, s, answers, ai, now)
  // 送 AI 的只有：本人沒封存的回答＋本人圓展空間日誌的段落（團隊狀態自評不送，answerSources 會略過）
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
  const suggestions = await createSuggestions(actor, s, readable, "weekly", ai, now)
  return { observations: checked.length, suggestions }
}

/**
 * 里程碑回顧送出：送 AI 的只有本人這一場沒封存的回答（不讀日誌、不讀任務）；編成里程碑那一組分類的待確認觀察。
 * 這些觀察只寫 status_observations（kind = milestone）——不進獎金、確認層（ConfirmedFact）、考核，也不進每週 WIP。
 */
async function submitMilestone(actor: SitvActor, s: { id: string; week: string; subjectRef: string | null; projectId: string | null; archivedAt: Date | null }, answers: Array<{ questionKey: string; text: string; followups: unknown; archivedAt: Date | null }>, ai: SitvAi, now: Date) {
  const readable = answers.filter((a) => aiReadable(a, s))
  const sources = answerSources(s.id, s.week, readable, "milestone")
  const m = s.subjectRef ? await db.projectMilestone.findFirst({ where: { id: s.subjectRef }, select: { title: true, workbenchRef: true } }) : null
  const title = m?.title ?? "里程碑"
  let drafts: CodedDraft[] = []
  const gen = await aiAllowed(actor, ai.coder, now)
  if (gen && sources.length) {
    const res = await meteredCall(s.id, actor.seat, "code", "*", 1, now, SITV_CODER_MAX_TOKENS, () => gen({ sources, kind: "milestone" }))
    if (res) drafts = validateCoded(res.raw, sources, codesOf("milestone"))
  }
  if (!drafts.length) drafts = ruleCodedMilestone(sources, title)
  const observedOn = taipeiDate(now)
  for (const d of drafts) {
    await db.statusObservation.create({
      data: {
        workspaceId: actor.workspaceId,
        seat: actor.seat,
        sessionId: s.id,
        kind: "milestone",
        projectId: s.projectId,
        itemRef: m?.workbenchRef ? `ms:${m.workbenchRef}` : null,
        itemLabel: d.item,
        code: d.code,
        value: d.value,
        quotes: d.quotes as unknown as Prisma.InputJsonValue,
        strength: "self",
        confidence: null,
        week: s.week,
        observedOn,
      },
    })
  }
  await db.statusInterviewSession.update({ where: { id: s.id }, data: { codedAt: new Date() } })
  const suggestions = await createSuggestions(actor, s, readable, "milestone", ai, now)
  return { observations: drafts.length, suggestions }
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
  // 錄音（#74）：一樣只標封存、不刪
  const recordings = await db.statusAnswerRecording.updateMany({ where: { archivedAt: null, archiveAfter: { lte: now } }, data: { archivedAt: now } })
  return { expired: expired.count, archivedAnswers: answers.count, archivedSessions: sessions.count, archivedRecordings: recordings.count }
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
  if (!configuredProviders().includes("anthropic")) return { followup: null, coder: null, suggest: null }
  return {
    followup: (x) => callTool(FOLLOWUP_SYSTEM, FOLLOWUP_TOOL, followupPrompt(x.question, x.text, x.previous), SITV_FOLLOWUP_MAX_TOKENS),
    coder: (x) =>
      x.kind === "milestone"
        ? callTool(MILESTONE_CODER_SYSTEM, MILESTONE_CODER_TOOL, coderPrompt(x.sources), SITV_CODER_MAX_TOKENS)
        : callTool(CODER_SYSTEM, CODER_TOOL, coderPrompt(x.sources), SITV_CODER_MAX_TOKENS),
    suggest: (x) => callTool(SUGGEST_SYSTEM, SUGGEST_TOOL, suggestPrompt(x.answers, x.targets), SITV_SUGGEST_MAX_TOKENS),
  }
}

/* ================================================================== */
/* 看著題目錄音回答（第 44 輪 · Owner #74／#75／#76）                    */
/*   錄音＝訪談原文：只有本人可聽、永久保存、90 天後封存、沒有刪除路徑；AI 不讀音檔。   */
/*   轉文字在本人的瀏覽器裡做（離線 Whisper，音檔不離開裝置），本人改過才存成回答。     */
/* ================================================================== */
async function recordingsOf(sessionId: string) {
  const rows = await db.statusAnswerRecording.findMany({ where: { sessionId, status: "ready" }, orderBy: [{ questionKey: "asc" }, { seq: "asc" }], select: { id: true, questionKey: true, seq: true, bytes: true, mimeType: true, createdAt: true, archivedAt: true } })
  return rows.map((r) => ({ id: r.id, questionKey: r.questionKey, seq: r.seq, bytes: r.bytes, mimeType: r.mimeType, createdAt: r.createdAt.toISOString(), archived: !!r.archivedAt }))
}

/** 本人在自己開著的這一場、可錄音的那一題，建一段錄音並簽 15 分鐘上傳網址。 */
export async function startRecording(actor: SitvActor, input: { sessionId: string; questionKey: string; name: unknown; bytes: unknown; mimeType?: unknown }, storage: MediaStorage, now = new Date()) {
  const s = await ownOpenSession(actor, input.sessionId, now)
  if (!recordableKey(s.kind, input.questionKey)) throw new SitvError("bad_question", 400, "這一題不能錄音。")
  const verdict = classifyAudio({ name: input.name, bytes: input.bytes, mimeType: input.mimeType })
  if (!verdict.ok) throw new SitvError(verdict.code, 400, verdict.error)
  const count = await db.statusAnswerRecording.count({ where: { sessionId: s.id, questionKey: input.questionKey } })
  if (count >= MAX_RECORDINGS_PER_QUESTION) throw new SitvError("too_many", 409, `一題最多 ${MAX_RECORDINGS_PER_QUESTION} 段錄音。`)
  const bucket = storage.bucket()
  const objectKey = `operating/${actor.workspaceId}/status-interview/${s.id}/${input.questionKey}/${randomUUID()}.${verdict.extension}`
  let row
  try {
    row = await db.statusAnswerRecording.create({
      data: { workspaceId: actor.workspaceId, seat: actor.seat, sessionId: s.id, questionKey: input.questionKey, seq: count + 1, bucket, objectKey, mimeType: verdict.contentType, bytes: Number(input.bytes), archiveAfter: archiveAfterOf(now) },
    })
  } catch (error) {
    // 並行按了兩次：同一段號撞唯一鍵，請本人再按一次
    if ((error as { code?: string })?.code === "P2002") throw new SitvError("busy", 409, "上一段還在建立，請再按一次。")
    throw error
  }
  return { id: row.id, seq: row.seq, uploadUrl: await storage.uploadUrl(bucket, objectKey, verdict.contentType), contentType: verdict.contentType }
}

/** 上傳完成：只有本人；向 R2 對大小與型別，對不上就標 failed。 */
export async function finishRecording(actor: SitvActor, id: string, storage: MediaStorage) {
  const row = await db.statusAnswerRecording.findFirst({ where: { id, workspaceId: actor.workspaceId } })
  if (!row || row.seat !== actor.seat) throw new SitvError("not_found", 404, "找不到這一段錄音。")
  if (row.status === "ready") return { status: "ready" as const }
  if (row.status !== "uploading") throw new SitvError("bad_state", 409, "這一段上傳失敗了，請重新錄。")
  const head = await storage.head(row.bucket, row.objectKey)
  const failWith = async (code: string, message: string) => {
    await db.statusAnswerRecording.update({ where: { id: row.id }, data: { status: "failed" } })
    throw new SitvError(code, 422, message)
  }
  if (!head) return failWith("missing", "錄音沒有傳上去，請重試。")
  if (head.bytes !== row.bytes || head.bytes > MEDIA_MAX_BYTES) return failWith("size_mismatch", "錄音大小對不上，請重新上傳。")
  if (!isAudioMime(head.contentType)) return failWith("not_audio", "存進去的不是錄音檔。")
  await db.statusAnswerRecording.update({ where: { id: row.id }, data: { status: "ready" } })
  return { status: "ready" as const }
}

/** 播放（或下載到本機做離線轉文字）：只有本人，封存後本人仍可聽。每次簽 5 分鐘網址。 */
export async function recordingUrl(actor: SitvActor, id: string, download: boolean, storage: MediaStorage) {
  const row = await db.statusAnswerRecording.findFirst({ where: { id, workspaceId: actor.workspaceId, status: "ready" } })
  // 負責人也一樣：別人的錄音一律當作不存在
  if (!row || row.seat !== actor.seat) throw new SitvError("not_found", 404, "找不到這一段錄音。")
  return { url: await storage.downloadUrl(row.bucket, row.objectKey, download ? `錄音-${row.questionKey}-${row.seq}.${row.objectKey.split(".").pop()}` : null) }
}

/* ------------------------------------------------------------------ */
/* 狀態更新建議（#75）                                                  */
/* ------------------------------------------------------------------ */
const TASK_DONE = new Set(["Done", "Cancelled", "Canceled"])

/** 這個人可以寫回的對象（伺服器依權限算；也是唯一送 AI 的對象清單）。 */
async function suggestTargets(actor: SitvActor, session: { kind: string; subjectRef: string | null }): Promise<SuggestTargets> {
  const tasks = await db.projectTask.findMany({
    where: { ownerKey: actor.seat, workbenchRef: { not: null }, project: { workspaceId: actor.workspaceId } },
    select: { workbenchRef: true, title: true, operatingStatus: true, blocker: true },
    orderBy: { updatedAt: "desc" },
    take: 60,
  })
  const msWhere = session.kind === "milestone" && session.subjectRef ? { id: session.subjectRef } : { status: "UPCOMING" as const }
  const milestones = await db.projectMilestone.findMany({
    where: { ...msWhere, workbenchRef: { not: null }, phaseNode: { project: { workspaceId: actor.workspaceId, ownerId: actor.profileId } } },
    select: { workbenchRef: true, title: true },
    take: 40,
  })
  const projects = actor.owner
    ? await db.project.findMany({
        where: { workspaceId: actor.workspaceId, operatingProfile: { workbenchRef: { not: null } }, status: { in: ["EXPLORING", "ACTIVE", "PAUSED"] } },
        select: { name: true, health: true, operatingProfile: { select: { workbenchRef: true } } },
        take: 40,
      })
    : []
  return {
    task_blocker: tasks.filter((t) => !TASK_DONE.has(t.operatingStatus ?? "")).map((t) => ({ ref: `tk:${t.workbenchRef}`, label: t.title, extra: t.blocker ? `現在的卡點：${t.blocker.slice(0, 60)}` : undefined })),
    milestone_risk: milestones.map((m) => ({ ref: `ms:${m.workbenchRef}`, label: m.title })),
    project_health: projects.filter((p) => p.operatingProfile?.workbenchRef).map((p) => ({ ref: `pj:${p.operatingProfile!.workbenchRef}`, label: p.name, extra: `現在：${p.health}` })),
  }
}

/** 送出後：只用本人沒封存、非量表題的回答（本人確認過的文字）產生建議，附題號與錄音段。 */
async function createSuggestions(actor: SitvActor, s: { id: string; week: string; kind?: string; subjectRef?: string | null; archivedAt: Date | null }, readable: Array<{ questionKey: string; text: string; followups: unknown; archivedAt: Date | null }>, kind: "weekly" | "milestone", ai: SitvAi, now: Date): Promise<number> {
  const sources = answerSources(s.id, s.week, readable, kind)
  if (!sources.length) return 0
  const recs = await db.statusAnswerRecording.findMany({ where: { sessionId: s.id, status: "ready" }, select: { questionKey: true, seq: true } })
  const qs = questionsOf(kind)
  const answers: AnswerWithSegments[] = sources.map((src) => {
    const questionKey = src.ref.split("#")[1]
    const q = qs.find((x) => x.key === questionKey)
    return { ...src, questionKey, n: q?.n ?? 0, segments: recs.filter((r) => r.questionKey === questionKey).map((r) => r.seq).sort((a, b) => a - b) }
  })
  const targets = await suggestTargets(actor, { kind, subjectRef: s.subjectRef ?? null })
  let drafts: SuggestionDraft[] = []
  const gen = await aiAllowed(actor, ai.suggest ?? null, now)
  if (gen) {
    const res = await meteredCall(s.id, actor.seat, "suggest", "*", 1, now, SITV_SUGGEST_MAX_TOKENS, () => gen({ answers, targets }))
    if (res) drafts = validateSuggestions(res.raw, answers, targets)
  }
  if (!drafts.length) drafts = ruleSuggestions(answers, targets)
  for (const d of drafts) {
    await db.statusSuggestion.create({
      data: { workspaceId: actor.workspaceId, seat: actor.seat, sessionId: s.id, kind: d.kind, targetRef: d.targetRef, targetLabel: d.targetLabel, value: d.value, health: d.health, source: d.source as unknown as Prisma.InputJsonValue },
    })
  }
  return drafts.length
}

async function mySuggestions(actor: SitvActor) {
  const [pending, decided] = await Promise.all([
    db.statusSuggestion.findMany({ where: { workspaceId: actor.workspaceId, seat: actor.seat, state: "pending" }, orderBy: { createdAt: "desc" }, take: 40 }),
    db.statusSuggestion.findMany({ where: { workspaceId: actor.workspaceId, seat: actor.seat, state: { in: ["applied", "dismissed"] } }, orderBy: { decidedAt: "desc" }, take: 10 }),
  ])
  return [...pending, ...decided].map((x) => ({ id: x.id, kind: x.kind, targetRef: x.targetRef, targetLabel: x.targetLabel, value: x.state === "applied" && x.appliedText ? x.appliedText : x.value, health: x.health, source: x.source, state: x.state, decidedAt: iso(x.decidedAt) }))
}
