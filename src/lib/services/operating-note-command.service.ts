import "server-only"

import { sessionDraftHash } from "@/lib/services/session-draft-hash"
import { createHash, randomUUID } from "node:crypto"

import type Anthropic from "@anthropic-ai/sdk"
import type { Prisma } from "@prisma/client"

import { teamLines } from "@/lib/ai/daily-notes/daily-notes"
import { claudeClient, warmClaudeAuth } from "@/lib/ai/journal-ai/claude-auth"
import { costMicroUsd } from "@/lib/ai/journal-ai/models"
import { configuredProviders } from "@/lib/ai/journal-ai/runner"
import {
  commandAllowed,
  commandPrompt,
  isNoteCommand,
  NEED_DECISION,
  lineMentions,
  mockCommand,
  NOTE_COMMAND_COLLECTIONS,
  NOTE_COMMAND_LOOKBACK_DAYS,
  NOTE_COMMAND_MAX_LINES,
  NOTE_COMMAND_MAX_TOKENS,
  NOTE_COMMAND_MODEL,
  NOTE_COMMAND_SYSTEM,
  NOTE_COMMAND_TOOL,
  NOTE_COMMANDS,
  validateCommandOutput,
  type NoteCommand,
  type NoteCommandCollection,
  type NoteCommandLine,
  type NoteCommandNote,
  type NoteCommandResult,
  type NoteCommandTarget,
} from "@/lib/ai/note-commands/note-commands"
import { agendaPrompt, AGENDA_SYSTEM, AGENDA_TOOL, mockAgenda, validateAgenda, type AgendaTopic } from "@/lib/ai/note-commands/rhythm-agenda"
import {
  isQuickKind,
  parseQuickText,
  QUICK_MAX_TEXT,
  QUICK_MAX_TOKENS,
  QUICK_MODEL,
  QUICK_SYSTEM,
  QUICK_TOOL,
  quickPrompt,
  validateQuickParse,
  type QuickContext,
  type QuickDraft,
} from "@/lib/ai/note-commands/quick-add"
import {
  ATTENDANCE_ALLOC_MAX_LINES,
  ATTENDANCE_ALLOC_MAX_TOKENS,
  ATTENDANCE_ALLOC_MODEL,
  ATTENDANCE_ALLOC_SYSTEM,
  ATTENDANCE_ALLOC_TOOL,
  attendanceAllocPrompt,
  mockAttendanceAlloc,
  validateAttendanceAlloc,
  type AllocResult,
} from "@/lib/ai/note-commands/attendance-alloc"
import {
  mockSessionDraft,
  rankSessionLines,
  SESSION_DRAFT_MAX_TOKENS,
  SESSION_DRAFT_MODEL,
  SESSION_DRAFT_SYSTEM,
  SESSION_DRAFT_TOOL,
  sessionDraftPrompt,
  validateSessionDraft,
  type SessionDraft,
} from "@/lib/ai/note-commands/session-draft"
import { expandRule } from "@/lib/ui-data/yuanzhan/operating-spine"
import { taipeiClock, taipeiDay } from "@/lib/ai/daily-notes/daily-notes"
import { getYuanzhanSeats } from "@/lib/auth/yuanzhan-actor"
import { db } from "@/lib/db"
import { AiNotFoundError, AiStateError, assertAiBudget, type AiActor } from "@/lib/services/operating-ai.service"
import { loadOperatingStoreWithPrivacy } from "@/lib/services/operating-store.service"
import { aiContextNotes, memberProjectIds } from "@/lib/services/operating-store-scope"
import { isOwnerSeat } from "@/lib/ai/object-access"
import { wasPresented } from "@/lib/services/viewer-gate"

/**
 * 備註串「/ 叫 AI」（第 21 輪 · O-02）與節奏的「AI 建議帶到會議的議題」（O-06）。
 *
 * 權限：用提問者的權限載入 store（operating-store-scope.ts，畫面上那一份）；找不到那一列 → 404，
 *       「不存在」與「看不到」同一句話。金流物件不在可用的集合裡（Owner #47）。
 * 來源：只讀圓展空間日誌（visibility=company）最近 30 天、這個物件已經有的備註；私人日誌不查（Owner #19、#45）。
 * 預算：公司 AI 月預算（assertAiBudget）；每一次的用量記成一筆 AI 草稿（kind=note_command／rhythm_agenda）
 *       的 usage，算進同一本帳（operating-ai.service.ts 的 spendBetween）。每人每天最多 MAX_PER_DAY 次。
 * 寫入：/摘要、/找來源、/下一步 寫一則 AI 備註（meta.aiNote=true、command、source、/下一步可帶 suggest）；
 *       會議議題只回建議，不寫進節奏或紀錄（預檢第 21 輪 B5）。
 */

export const MAX_PER_DAY = 30
const sha = (text: string) => createHash("sha256").update(text).digest("hex")

export class NoteCommandError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

type Row = Record<string, unknown>
const arr = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : [])
const str = (v: unknown) => (typeof v === "string" ? v : "")

export function noteCommandLive(): boolean {
  return configuredProviders().includes("anthropic") && process.env.JOURNAL_AI_PROVIDER !== "mock"
}

const TASK_STATE: Record<string, string> = { Todo: "待辦", Doing: "進行中", Review: "審核中", Done: "完成" }

/** 這一項在檢視者的 store 裡長什麼樣子（看不到＝null）。 */
export function findTarget(store: Row, parent: string): NoteCommandTarget | null {
  if (!/^[A-Za-z0-9_.:-]{1,120}$/.test(parent)) return null
  const projects = arr(store.projects)
  const projectName = (id: string) => str(projects.find((p) => str(p.id) === id)?.t)
  for (const collection of Object.keys(NOTE_COMMAND_COLLECTIONS) as NoteCommandCollection[]) {
    const row = arr(store[collection]).find((r) => str(r.id) === parent)
    if (!row) continue
    if (collection === "issues") return { collection, id: parent, name: str(row.t), due: str(row.due), dueEditable: true, state: TASK_STATE[str(row.st)] ?? str(row.st), project: projectName(str(row.p)) }
    if (collection === "milestones")
      return { collection, id: parent, name: str(row.title), due: str(row.dueOn), dueEditable: !str(row.derivedFrom), state: row.state === "done" ? "已達成" : "進行中", project: projectName(str(row.projectId)) }
    if (collection === "occasions")
      return { collection, id: parent, name: str(row.title), due: str(row.onDate), dueEditable: !str(row.derivedFrom), state: str(row.recap) ? "已完成" : "", project: projectName(str(row.projectId)) }
    if (collection === "rhythms") return { collection, id: parent, name: str(row.title), due: "", dueEditable: false, state: "", project: projectName(str(row.projectId)) }
    if (collection === "commitments") return { collection, id: parent, name: str(row.t), due: "", dueEditable: false, state: str(row.st), project: projectName(str(row.projectId)) }
    return { collection, id: parent, name: str(row.t), due: "", dueEditable: false, state: str(row.status), project: "" }
  }
  return null
}

async function seatOfProfile(): Promise<(authorId: string) => string> {
  const seats = getYuanzhanSeats()
  const profiles = await db.profile.findMany({ where: { email: { in: seats.map((s) => s.email) } }, select: { id: true, email: true } })
  const map = new Map<string, string>()
  for (const p of profiles) {
    const seat = seats.find((s) => s.email.toLowerCase() === p.email.toLowerCase())
    if (seat) map.set(p.id, seat.actor)
  }
  return (id) => map.get(id) ?? "member"
}

/** 最近 30 天圓展空間日誌裡提到這一項的行（查詢只查 company；teamLines 再擋一次）。 */
async function mentionLines(workspaceId: string, target: { id: string; name: string }, now: Date): Promise<NoteCommandLine[]> {
  const from = new Date(`${taipeiDay(now, -NOTE_COMMAND_LOOKBACK_DAYS)}T00:00:00.000Z`)
  const rows = await db.operatingJournalEntry.findMany({
    where: { workspaceId, visibility: "company", onDate: { gte: from } },
    select: { onDate: true, title: true, blocks: true, authorId: true, visibility: true },
    orderBy: { onDate: "asc" },
  })
  const authorOf = await seatOfProfile()
  return teamLines(rows, authorOf)
    .filter((l) => lineMentions(l.text, target, l.refs.map((r) => r.rid)))
    .slice(-NOTE_COMMAND_MAX_LINES)
    .map((l) => ({ day: l.day, author: l.author, line: l.line, blockId: l.blockId, text: l.text }))
}

/**
 * 送 AI 的上下文只能從過了可見性關卡的 store 取（第 39 輪關卡；第 36 輪接上）。
 * loadOperatingStoreWithPrivacy 給的 store 就是 presentStoreForViewer 的那一份；這裡再確認一次，沒過就不送。
 */
function assertGated(store: unknown): void {
  if (!wasPresented(store) && !(store && typeof store === "object" && Object.keys(store as object).length === 0)) {
    throw new Error("store 沒有經過可見性關卡，不送 AI。")
  }
}

/** 承諾掛在沒參與的專案：只看得到名稱與狀態，不能叫 AI、不能拿來當草稿素材（預檢 36-5）。 */
function mayUseCommitment(actor: AiActor, store: Row, id: string): boolean {
  if (isOwnerSeat(actor.seatKey)) return true
  const c = arr(store.commitments).find((x) => str(x.id) === id)
  if (!c) return false
  if (str(c.owner) === actor.seatKey || !str(c.projectId)) return true
  return memberProjectIds(store, [actor.seatKey]).has(str(c.projectId))
}

const NAME = (key: string) => SEAT_NAMES[key] ?? key

/** 每個指令要讀哪些日誌行（都只讀圓展空間日誌）。/待決 只讀活動參與者、/落後原因 只讀承諾負責人。 */
async function commandLines(actor: AiActor, store: Row, command: NoteCommand, target: NoteCommandTarget, now: Date): Promise<{ lines: NoteCommandLine[]; extra: string }> {
  const today = taipeiDay(now)
  if (command === "decisions") {
    const o = arr(store.occasions).find((x) => str(x.id) === target.id) ?? {}
    const seats = (Array.isArray(o.actorIds) ? (o.actorIds as unknown[]) : []).map(str).filter(Boolean)
    const until = str(o.onDate) && str(o.onDate) < today ? str(o.onDate) : today
    const from = new Date(`${taipeiDay(new Date(`${until}T00:00:00+08:00`), -14)}T00:00:00.000Z`)
    const all = await companyLines(actor.workspaceId, { from, to: new Date(`${until}T00:00:00.000Z`), authorIds: await profileIdsOf(seats) })
    const name = { id: target.id, name: target.name }
    const decide = all.filter((l) => l.section && NEED_DECISION.test(l.section))
    // 提到活動或專案名稱的排前面
    const rank = (l: NoteCommandLine) => (lineMentions(l.text, name) || (target.project && l.text.includes(target.project)) ? 0 : 1)
    const lines = decide.sort((a, b) => rank(a) - rank(b)).slice(0, NOTE_COMMAND_MAX_LINES)
    return { lines, extra: `活動日期 ${str(o.onDate) || "未定"}｜參與 ${seats.map(NAME).join("、") || "—"}｜只看 Need Decision 段，找跟這個活動或專案有關、還沒決定的事` }
  }
  if (command === "reason") {
    const c = arr(store.commitments).find((x) => str(x.id) === target.id) ?? {}
    const owner = str(c.owner)
    const logs = Array.isArray(c.logs) ? (c.logs as Row[]) : []
    const bad = logs.find((l) => l.ok === false)
    const from = new Date(`${taipeiDay(now, -21)}T00:00:00.000Z`)
    const all = owner ? await companyLines(actor.workspaceId, { from, authorIds: await profileIdsOf([owner]) }) : []
    const name = { id: target.id, name: target.name.replace(/^C-\d+\s*/, "") }
    const near = (l: NoteCommandLine) => (bad && str(bad.d) ? Math.abs(Date.parse(`${l.day}T00:00:00Z`) - Date.parse(`${str(bad.d)}T00:00:00Z`)) / 86400000 : 99)
    const rank = (l: NoteCommandLine) => (lineMentions(l.text, name) ? 0 : 10) + Math.min(near(l), 9)
    const lines = all.sort((a, b) => rank(a) - rank(b)).slice(0, NOTE_COMMAND_MAX_LINES)
    return { lines, extra: `負責 ${NAME(owner) || "—"}${bad ? `｜最近沒做到：${str(bad.d)} ${str(bad.t).slice(0, 60)}` : ""}｜從日誌找落後的原因` }
  }
  return { lines: await mentionLines(actor.workspaceId, target, now), extra: "" }
}

/**
 * 每一次呼叫模型都先佔一列帳（第 36 輪）：
 *   - 同一個人的佔位用 advisory lock 排隊，「今天第幾次」先數再寫在同一個交易裡——並行送出不會超過每日次數；
 *   - 呼叫前就有那一列，呼叫失敗（上游 5xx、逾時、回傳不可用）也留著（usage 記 failed），帳本筆數＝呼叫次數；
 *   - SDK 不自動重試（maxRetries: 0），一列對一次呼叫。
 * 帳本是 operating_ai_drafts（kind 分開），operating-ai.service.ts 的 spendBetween 會把 usage 算進同一本月預算。
 */
async function reserveCall(actor: AiActor, kind: string, subject: { type: string; ref: string }, title: string, now: Date): Promise<string> {
  const since = new Date(`${taipeiDay(now)}T00:00:00+08:00`)
  const lockKey = `operating-ai-daily:${actor.workspaceId}:${actor.profileId}`
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`
    const n = await tx.operatingAiDraft.count({ where: { workspaceId: actor.workspaceId, ownerId: actor.profileId, kind, createdAt: { gte: since } } })
    if (n >= MAX_PER_DAY) throw new NoteCommandError(429, "daily_cap", `今天已經叫了 ${MAX_PER_DAY} 次 AI，明天再試。`)
    const row = await tx.operatingAiDraft.create({
      data: {
        workspaceId: actor.workspaceId,
        ownerId: actor.profileId,
        ownerKey: actor.seatKey,
        kind,
        subjectType: subject.type,
        subjectRef: subject.ref,
        title: title.slice(0, 120),
        // 不是要人確認的草稿：結果已經寫成 AI 備註（或只是建議／右側草稿）。只為了用量與稽核留這一列。
        status: "applied",
        sources: [] as Prisma.InputJsonValue,
        usage: [] as Prisma.InputJsonValue,
      },
      select: { id: true },
    })
    return row.id
  })
}

async function settleCall(id: string, usage: Usage, patch: { title?: string; sources?: string[] } = {}) {
  await db.operatingAiDraft.update({
    where: { id },
    data: {
      usage: [usage] as unknown as Prisma.InputJsonValue,
      ...(patch.title ? { title: patch.title.slice(0, 120) } : {}),
      ...(patch.sources ? { sources: patch.sources as Prisma.InputJsonValue } : {}),
    },
  })
}

type Usage = { costMicroUsd: number; model: string; mock: boolean; at: string; by: string; failed?: boolean }

/** 呼叫一次模型（工具輸出）。失敗時那一列記 failed、照樣丟錯；成功回傳原始輸出與 usage。 */
async function structured(
  actor: AiActor,
  ledgerId: string,
  spec: { model: string; maxTokens: number; system: string; tool: { name: string; description: string; input_schema: unknown } },
  prompt: string,
): Promise<{ raw: unknown; usage: Usage }> {
  try {
    await warmClaudeAuth()
    const res = await claudeClient().beta.messages.create(
      {
        model: spec.model,
        max_tokens: spec.maxTokens,
        system: spec.system,
        tools: [spec.tool as unknown as Anthropic.Beta.Messages.BetaTool],
        tool_choice: { type: "tool", name: spec.tool.name },
        messages: [{ role: "user", content: prompt }],
      },
      { maxRetries: 0 },
    )
    const block = res.content.find((b) => b.type === "tool_use")
    const u = res.usage
    const tokens = { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0 }
    const usage: Usage = { costMicroUsd: costMicroUsd(spec.model, tokens), model: spec.model, mock: false, at: new Date().toISOString(), by: actor.seatKey }
    await settleCall(ledgerId, usage)
    return { raw: block && "input" in block ? block.input : {}, usage }
  } catch (error) {
    // 上游錯誤不收費（Anthropic 對錯誤回應不計費），但這一次呼叫照樣留在帳上、算進每日次數
    await settleCall(ledgerId, { costMicroUsd: 0, model: spec.model, mock: false, at: new Date().toISOString(), by: actor.seatKey, failed: true }, { title: "（呼叫失敗）" }).catch((err) =>
      console.error("[note-command] settle failed", err),
    )
    throw error
  }
}

const mockUsage = (actor: AiActor): Usage => ({ costMicroUsd: 0, model: "mock", mock: true, at: new Date().toISOString(), by: actor.seatKey })

const SEAT_NAMES: Record<string, string> = { yz: "戴宇星", lily: "Lily" }
const HEADING = new Set(["h1", "h2", "h3"])

/**
 * 圓展空間日誌（visibility=company）的行，帶段落（Need Decision、Yesterday…）與段內行號。
 * 查詢只查 company；作者可以限定（只讀節奏參與者、活動參與者、承諾負責人的那幾份）。
 */
async function companyLines(workspaceId: string, opts: { from: Date; to?: Date; authorIds?: string[] }): Promise<NoteCommandLine[]> {
  if (opts.authorIds && !opts.authorIds.length) return []
  const rows = await db.operatingJournalEntry.findMany({
    where: {
      workspaceId,
      visibility: "company",
      onDate: opts.to ? { gte: opts.from, lte: opts.to } : { gte: opts.from },
      ...(opts.authorIds ? { authorId: { in: opts.authorIds } } : {}),
    },
    select: { onDate: true, blocks: true, authorId: true, visibility: true },
    orderBy: { onDate: "asc" },
  })
  const authorOf = await seatOfProfile()
  const out: NoteCommandLine[] = []
  for (const row of rows) {
    if (row.visibility !== "company") continue
    const day = row.onDate.toISOString().slice(0, 10)
    const author = authorOf(row.authorId)
    const blocks = Array.isArray(row.blocks) ? (row.blocks as Array<Record<string, unknown>>) : []
    let section = ""
    let n = 0
    blocks.forEach((b, i) => {
      if (!b || typeof b.id !== "string") return
      const text = typeof b.text === "string" ? b.text.trim() : ""
      if (HEADING.has(String(b.t))) {
        section = text.slice(0, 40)
        n = 0
        return
      }
      if (b.t === "divider" || b.t === "obj" || !text) return
      n += 1
      out.push({ day, author, authorName: SEAT_NAMES[author] ?? author, line: i + 1, blockId: b.id, text, ...(section ? { section, sectionLine: n } : {}) })
    })
  }
  return out
}

async function profileIdsOf(seatKeys: string[]): Promise<string[]> {
  const seats = getYuanzhanSeats().filter((s) => seatKeys.includes(s.actor))
  if (!seats.length) return []
  const rows = await db.profile.findMany({ where: { email: { in: seats.map((s) => s.email) } }, select: { id: true } })
  return rows.map((r) => r.id)
}

async function audit(actor: AiActor, entity: string, label: string, detail: string) {
  await db.operatingCommandLog
    .create({
      data: {
        workspaceId: actor.workspaceId,
        clientRefHash: sha(randomUUID()),
        actorProfileId: actor.profileId,
        actorKey: actor.seatKey,
        op: "create",
        entity,
        label: label.slice(0, 120),
        detail: detail.slice(0, 400),
        collections: ["objectComments"],
        changeCount: 1,
        riskLevel: "low",
      },
    })
    .catch((error) => console.error("[note-command] audit failed", error))
}

export type NoteCommandView = {
  id: string
  parent: string
  w: string
  x: string
  ts: string
  day: string
  aiNote: true
  command: NoteCommand
  source?: NoteCommandResult["source"]
  suggest?: NoteCommandResult["suggest"]
  mock: boolean
}

/** /摘要、/找來源、/下一步：寫一則 AI 備註並回傳（畫面直接放進備註串）。 */
export async function runNoteCommand(actor: AiActor, input: { parent: unknown; command: unknown }, now = new Date()): Promise<NoteCommandView> {
  const parent = str(input.parent).slice(0, 120)
  if (!parent || !isNoteCommand(input.command)) throw new NoteCommandError(400, "bad_request", "缺少物件或指令。")
  const command = input.command
  const { store } = await loadOperatingStoreWithPrivacy(actor.workspaceId, actor.profileId)
  assertGated(store)
  const target = findTarget(store as unknown as Row, parent)
  if (!target) throw new AiNotFoundError("找不到這個物件，或你沒有權限。")
  if (!commandAllowed(command, target.collection)) throw new NoteCommandError(400, "bad_request", "這個指令不能用在這一項。")
  // 承諾掛在沒參與的專案：成員只看得到名稱與狀態（預檢 36-5），不能在上面叫 AI（備註會掛在那一列上）
  if (target.collection === "commitments" && !(await mayUseCommitment(actor, store as unknown as Row, parent))) {
    throw new AiNotFoundError("找不到這個物件，或你沒有權限。")
  }
  // 專案上的備註（P-18）只有參與的人能寫（applyComment 同一條）；AI 備註也一樣，沒參與當成看不到
  if (target.collection === "projects" && !isOwnerSeat(actor.seatKey) && !memberProjectIds(store as unknown as Row, [actor.seatKey]).has(parent)) {
    throw new AiNotFoundError("找不到這個物件，或你沒有權限。")
  }
  await assertAiBudget(actor)
  const today = taipeiDay(now)
  const notes: NoteCommandNote[] = aiContextNotes((store as unknown as Row).objectComments, parent)
    .map((n) => ({ who: str(n.w), text: str(n.x), day: str(n.day), ai: n.aiNote === true }))
  const { lines, extra } = await commandLines(actor, store as unknown as Row, command, target, now)
  if (extra) target.extra = extra
  const subject = { type: target.collection, ref: parent }
  const ledgerId = await reserveCall(actor, "note_command", subject, `${NOTE_COMMANDS[command].slash} · ${target.name}`, now)
  let result: NoteCommandResult | null
  let usage: Usage
  if (noteCommandLive()) {
    const out = await structured(actor, ledgerId, { model: NOTE_COMMAND_MODEL, maxTokens: NOTE_COMMAND_MAX_TOKENS, system: NOTE_COMMAND_SYSTEM, tool: NOTE_COMMAND_TOOL }, commandPrompt(command, target, notes, lines, today))
    usage = out.usage
    result = validateCommandOutput(out.raw, command, target, lines, today)
    if (!result) {
      await settleCall(ledgerId, usage, { title: `${NOTE_COMMANDS[command].slash} · ${target.name}（沒有結果）` })
      throw new AiStateError("AI 這次沒有回出內容，再試一次。")
    }
  } else {
    result = mockCommand(command, target, notes, lines, today)
    usage = mockUsage(actor)
    await settleCall(ledgerId, usage)
  }
  await settleCall(ledgerId, usage, { sources: result.source && result.source.kind === "journal" ? [`line:${result.source.blockId}`] : [] })
  const ref = `AICMD-${today}-${sha(`${parent}|${command}|${actor.seatKey}|${now.getTime()}|${randomUUID()}`).slice(0, 12)}`
  const ts = taipeiClock(now)
  const meta = {
    aiNote: true,
    status: "pending",
    command,
    by: actor.seatKey,
    ts,
    day: today,
    ...(result.source ? { source: result.source } : {}),
    ...(result.suggest ? { suggest: result.suggest } : {}),
  }
  await db.operatingComment.create({
    data: { workspaceId: actor.workspaceId, authorId: null, authorKey: "ai", workbenchRef: ref, targetType: "object", targetRef: parent, body: result.body, meta: meta as Prisma.InputJsonValue },
  })
  await audit(actor, "AI 備註", `${NOTE_COMMANDS[command].slash} · ${target.name}`, `${NOTE_COMMAND_COLLECTIONS[target.collection]} ${parent}${usage.mock ? " · 示範模式" : ` · US$${(usage.costMicroUsd / 1e6).toFixed(4)}`}`)
  return {
    id: ref,
    parent,
    w: "ai",
    x: result.body,
    ts,
    day: today,
    aiNote: true,
    command,
    ...(result.source ? { source: result.source } : {}),
    ...(result.suggest ? { suggest: result.suggest } : {}),
    mock: usage.mock,
  }
}

/** 節奏檢查器「AI 建議帶到會議的議題」：只回建議，不寫進節奏、紀錄或備註。 */
export async function suggestRhythmAgenda(actor: AiActor, input: { rhythmId: unknown }, now = new Date()): Promise<{ topics: AgendaTopic[]; mock: boolean }> {
  const rhythmId = str(input.rhythmId).slice(0, 120)
  if (!/^[A-Za-z0-9_.:-]{1,120}$/.test(rhythmId)) throw new NoteCommandError(400, "bad_request", "缺少節奏。")
  const { store } = await loadOperatingStoreWithPrivacy(actor.workspaceId, actor.profileId)
  assertGated(store)
  const s = store as unknown as Row
  const rhythm = arr(s.rhythms).find((r) => str(r.id) === rhythmId)
  if (!rhythm) throw new AiNotFoundError("找不到這個節奏，或你沒有權限。")
  await assertAiBudget(actor)
  const today = taipeiDay(now)
  // 素材：檢視者看得到的未完成工作與里程碑（逾期、卡點、同日兩個 ★），加上最近 14 天的圓展空間日誌
  const from = new Date(`${taipeiDay(now, -14)}T00:00:00.000Z`)
  const rows = await db.operatingJournalEntry.findMany({ where: { workspaceId: actor.workspaceId, visibility: "company", onDate: { gte: from } }, select: { onDate: true, title: true, blocks: true, authorId: true, visibility: true }, orderBy: { onDate: "asc" } })
  const lines = teamLines(rows, await seatOfProfile()).slice(-80).map((l) => ({ day: l.day, author: l.author, line: l.line, blockId: l.blockId, text: l.text }))
  const items = {
    late: arr(s.issues).filter((t) => t.st !== "Done" && /^\d{4}-\d{2}-\d{2}$/.test(str(t.due)) && str(t.due) < today).map((t) => ({ id: str(t.id), name: str(t.t), due: str(t.due) })),
    blocked: arr(s.issues).filter((t) => t.st !== "Done" && str(t.blocker)).map((t) => ({ id: str(t.id), name: str(t.t), blocker: str(t.blocker) })),
    milestones: arr(s.milestones).filter((m) => m.state !== "done" && str(m.dueOn) >= today).map((m) => ({ id: str(m.id), name: str(m.title), due: str(m.dueOn) })),
  }
  let topics: AgendaTopic[]
  let usage: Usage
  if (noteCommandLive()) {
    // 只有真的呼叫模型才記帳（示範模式不寫任何資料）；先佔一列再呼叫（見 reserveCall）
    const ledgerId = await reserveCall(actor, "rhythm_agenda", { type: "rhythm", ref: rhythmId }, `會議議題 · ${str(rhythm.title)}`, now)
    const out = await structured(actor, ledgerId, { model: NOTE_COMMAND_MODEL, maxTokens: NOTE_COMMAND_MAX_TOKENS, system: AGENDA_SYSTEM, tool: AGENDA_TOOL }, agendaPrompt(str(rhythm.title), items, lines, today))
    usage = out.usage
    topics = validateAgenda(out.raw, lines)
  } else {
    topics = mockAgenda(items, today)
    usage = mockUsage(actor)
  }
  return { topics, mock: usage.mock }
}

/* ================================================================== */
/* O-09 節奏的每一次：從當天日誌帶入草稿（第 36 輪）                     */
/* ================================================================== */

/**
 * 只讀這個節奏參與者「那一天」寫在圓展空間的日誌（預檢 36-3）；回草稿，不寫入（人改過按存才寫）。
 * 那一天沒有日誌就不呼叫模型（不花錢、不記帳），回空草稿。
 * 權限：節奏在檢視者的 store 裡（過了關卡）、而且檢視者能標記這一次（負責人、節奏參與者，或節奏沒有參與者）。
 */
export async function draftSessionNote(actor: AiActor, input: { rhythmId: unknown; date: unknown }, now = new Date()): Promise<SessionDraft & { mock: boolean }> {
  const rhythmId = str(input.rhythmId).slice(0, 120)
  const date = str(input.date).slice(0, 10)
  if (!/^[A-Za-z0-9_.:-]{1,120}$/.test(rhythmId) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
    throw new NoteCommandError(400, "bad_request", "缺少節奏或日期。")
  }
  const today = taipeiDay(now)
  if (date > today) throw new NoteCommandError(400, "bad_request", "這一次還沒到，到了再帶入。")
  const { store } = await loadOperatingStoreWithPrivacy(actor.workspaceId, actor.profileId)
  assertGated(store)
  const s = store as unknown as Row
  const rhythm = arr(s.rhythms).find((r) => str(r.id) === rhythmId)
  if (!rhythm) throw new AiNotFoundError("找不到這個節奏，或你沒有權限。")
  const owners = (Array.isArray(rhythm.ownerIds) ? (rhythm.ownerIds as unknown[]) : []).map(str).filter(Boolean)
  if (!isOwnerSeat(actor.seatKey) && owners.length && !owners.includes(actor.seatKey)) throw new AiNotFoundError("找不到這個節奏，或你沒有權限。")
  // 這一天要是這個節奏的一次（規則算得出來，或已有那一次的紀錄）
  const onRule = expandRule(str(rhythm.rrule), str(rhythm.dtstart), { from: date, to: date }, (rhythm.until as string | null) ?? null).includes(date)
  const recorded = arr(s.sessions).some((x) => str(x.rhythmId) === rhythmId && str(x.occurrenceDate) === date)
  if (!onRule && !recorded) throw new NoteCommandError(400, "bad_request", "這一天不是這個節奏的一次。")
  const lines = rankSessionLines(
    await companyLines(actor.workspaceId, { from: new Date(`${date}T00:00:00.000Z`), to: new Date(`${date}T00:00:00.000Z`), authorIds: await profileIdsOf(owners.length ? owners : [actor.seatKey]) }),
    str(rhythm.title),
  )
  if (!lines.length) return { draft: "", source: null, lines: 0, mock: !noteCommandLive() }
  await assertAiBudget(actor)
  if (!noteCommandLive()) {
    const mock = mockSessionDraft(str(rhythm.title), date, lines)
    // 預覽／沒接模型也記一份草稿雜湊（第 42 輪 O-09：沒改過的草稿由伺服器拒存）；不算進每日次數以外的任何費用
    if (mock.draft) await rememberSessionDraft(actor, `${rhythmId}|${date}`, `節奏紀錄草稿（示範）· ${str(rhythm.title)} ${date}`, mock.draft, null)
    return { ...mock, mock: true }
  }
  const ledgerId = await reserveCall(actor, "session_draft", { type: "rhythm", ref: `${rhythmId}|${date}` }, `節奏紀錄草稿 · ${str(rhythm.title)} ${date}`, now)
  const out = await structured(actor, ledgerId, { model: SESSION_DRAFT_MODEL, maxTokens: SESSION_DRAFT_MAX_TOKENS, system: SESSION_DRAFT_SYSTEM, tool: SESSION_DRAFT_TOOL }, sessionDraftPrompt(str(rhythm.title), date, lines))
  const result = validateSessionDraft(out.raw, lines)
  if (!result) {
    await settleCall(ledgerId, out.usage, { title: `節奏紀錄草稿 · ${str(rhythm.title)} ${date}（沒有結果）` })
    throw new AiStateError("AI 這次沒有回出草稿，再試一次。")
  }
  if (result.source && result.source.kind === "journal") await settleCall(ledgerId, out.usage, { sources: [`line:${result.source.blockId}`] })
  if (result.draft) await rememberSessionDraft(actor, `${rhythmId}|${date}`, "", result.draft, ledgerId)
  return { ...result, mock: false }
}

/** 記下發出去的節奏草稿雜湊（只存雜湊）：有帳本列就寫進那一列，沒有（示範）就另建一列 status=applied、沒有費用。 */
async function rememberSessionDraft(actor: AiActor, ref: string, title: string, draft: string, ledgerId: string | null): Promise<void> {
  const fields = [{ key: "draftHash", value: sessionDraftHash(draft) }] as unknown as Prisma.InputJsonValue
  if (ledgerId) {
    await db.operatingAiDraft.update({ where: { id: ledgerId }, data: { fields } })
    return
  }
  await db.operatingAiDraft.create({
    data: { workspaceId: actor.workspaceId, ownerId: actor.profileId, ownerKey: actor.seatKey, kind: "session_draft", subjectType: "rhythm", subjectRef: ref, title: title.slice(0, 120), status: "applied", fields, sources: [] as Prisma.InputJsonValue, usage: [] as Prisma.InputJsonValue },
  })
}

/* ================================================================== */
/* O-12 一句話快速新增：AI 看懂欄位（只填右側草稿，第 36 輪）            */
/* ================================================================== */

/**
 * 只回草稿欄位，不建立任何東西（人按「建立」才走命令管線，預檢 36-6）。
 * 給模型的清單只有檢視者看得到的專案名稱與席位名稱（過了關卡的 store）；新增任務只列檢視者能在裡面新增的專案
 * （負責人全部；成員只有參與的）。
 */
export async function parseQuickAdd(actor: AiActor, input: { text: unknown; kind: unknown }, now = new Date()): Promise<{ draft: QuickDraft; mock: boolean }> {
  const text = str(input.text).trim().slice(0, QUICK_MAX_TEXT)
  if (!text || !isQuickKind(input.kind)) throw new NoteCommandError(400, "bad_request", "缺少內容或類型。")
  const { store } = await loadOperatingStoreWithPrivacy(actor.workspaceId, actor.profileId)
  assertGated(store)
  const s = store as unknown as Row
  const mine = isOwnerSeat(actor.seatKey) ? null : memberProjectIds(s, [actor.seatKey])
  const projects = arr(s.projects)
    .filter((p) => str(p.id) && (!mine || mine.has(str(p.id))))
    .map((p) => ({ id: str(p.id), name: str(p.t) }))
  const people = getYuanzhanSeats().map((seat) => ({ key: seat.actor as string, name: NAME(seat.actor) }))
  const ctx: QuickContext = { today: taipeiDay(now), kind: input.kind, projects, people }
  await assertAiBudget(actor)
  if (!noteCommandLive()) return { draft: parseQuickText(text, ctx), mock: true }
  const ledgerId = await reserveCall(actor, "quick_parse", { type: "quick", ref: input.kind }, `快速新增 · ${text.slice(0, 40)}`, now)
  const out = await structured(actor, ledgerId, { model: QUICK_MODEL, maxTokens: QUICK_MAX_TOKENS, system: QUICK_SYSTEM, tool: QUICK_TOOL }, quickPrompt(text, ctx))
  return { draft: validateQuickParse(out.raw, text, ctx), mock: false }
}

/* ================================================================== */
/* O-15 出勤：AI 依本人的日誌建議專案分配（第 22 輪）                     */
/* ================================================================== */

/**
 * 只讀「本人」那一週寫在圓展空間的日誌（不讀私人日誌、不讀別人的，預檢第 22 輪 B4）；回建議，不寫入
 * （畫面填進右側欄位，人改過按「存分配」才走命令管線——出勤連動薪資）。
 * 這一週要是本人自己的、已經有時間；可分配的專案＝負責人全部、成員只有參與的（過了關卡的 store）。
 * 那一週沒有日誌就不呼叫模型（不花錢、不記帳）。呼叫前先佔帳（每日次數與月預算在呼叫前）。
 */
export async function suggestAttendanceAlloc(actor: AiActor, input: { from: unknown }, now = new Date()): Promise<AllocResult & { mock: boolean }> {
  const from = str(input.from).slice(0, 10)
  const monday = /^\d{4}-\d{2}-\d{2}$/.test(from) && !Number.isNaN(Date.parse(`${from}T00:00:00Z`)) && new Date(`${from}T00:00:00Z`).getUTCDay() === 1
  if (!monday) throw new NoteCommandError(400, "bad_request", "缺少週次（週一日期）。")
  const { store } = await loadOperatingStoreWithPrivacy(actor.workspaceId, actor.profileId)
  assertGated(store)
  const s = store as unknown as Row
  const sheet = (s.timesheet && typeof s.timesheet === "object" ? (s.timesheet as Record<string, unknown>) : {})[actor.seatKey]
  const week = arr(sheet).find((w) => str(w.from) === from)
  if (!week) throw new AiNotFoundError("找不到這一週的出勤。")
  const total = (Array.isArray(week.days) ? (week.days as unknown[]) : []).reduce<number>((a, m) => a + (Number(m) || 0), 0)
  if (!total) throw new NoteCommandError(400, "bad_request", "先填這週每天的時間，再請 AI 建議分配。")
  const mine = isOwnerSeat(actor.seatKey) ? null : memberProjectIds(s, [actor.seatKey])
  const projects = arr(s.projects)
    .filter((p) => str(p.id) && (!mine || mine.has(str(p.id))))
    .map((p) => ({ id: str(p.id), name: str(p.t) }))
  if (!projects.length) return { suggestions: [], note: "你目前沒有參與的專案；這週的時間都算公司層級。", lines: 0, mock: !noteCommandLive() }
  const sunday = taipeiDay(new Date(`${from}T12:00:00+08:00`), 6)
  const lines = (
    await companyLines(actor.workspaceId, { from: new Date(`${from}T00:00:00.000Z`), to: new Date(`${sunday}T00:00:00.000Z`), authorIds: await profileIdsOf([actor.seatKey]) })
  )
    .filter((l) => l.author === actor.seatKey)
    .slice(0, ATTENDANCE_ALLOC_MAX_LINES)
  if (!lines.length) return { suggestions: [], note: "這週還沒有圓展空間日誌可以讀。", lines: 0, mock: !noteCommandLive() }
  await assertAiBudget(actor)
  if (!noteCommandLive()) return { ...mockAttendanceAlloc(total, projects, lines), mock: true }
  const ledgerId = await reserveCall(actor, "attendance_alloc", { type: "timesheet", ref: `${actor.seatKey}|${from}` }, `出勤分配建議 · ${from}`, now)
  const out = await structured(actor, ledgerId, { model: ATTENDANCE_ALLOC_MODEL, maxTokens: ATTENDANCE_ALLOC_MAX_TOKENS, system: ATTENDANCE_ALLOC_SYSTEM, tool: ATTENDANCE_ALLOC_TOOL }, attendanceAllocPrompt(from, total, projects, lines))
  const result = validateAttendanceAlloc(out.raw, total, projects, lines)
  const used = result.suggestions.map((x) => (x.source.kind === "journal" ? `line:${x.source.blockId}` : "")).filter(Boolean)
  if (used.length) await settleCall(ledgerId, out.usage, { sources: used })
  return { ...result, mock: false }
}
