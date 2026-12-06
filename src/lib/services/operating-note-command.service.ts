import "server-only"

import { createHash, randomUUID } from "node:crypto"

import type Anthropic from "@anthropic-ai/sdk"
import type { Prisma } from "@prisma/client"

import { teamLines } from "@/lib/ai/daily-notes/daily-notes"
import { claudeClient, warmClaudeAuth } from "@/lib/ai/journal-ai/claude-auth"
import { costMicroUsd } from "@/lib/ai/journal-ai/models"
import { configuredProviders } from "@/lib/ai/journal-ai/runner"
import {
  commandPrompt,
  isNoteCommand,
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
import { taipeiClock, taipeiDay } from "@/lib/ai/daily-notes/daily-notes"
import { getYuanzhanSeats } from "@/lib/auth/yuanzhan-actor"
import { db } from "@/lib/db"
import { AiNotFoundError, AiStateError, assertAiBudget, type AiActor } from "@/lib/services/operating-ai.service"
import { loadOperatingStoreWithPrivacy } from "@/lib/services/operating-store.service"
import { aiContextNotes, memberProjectIds } from "@/lib/services/operating-store-scope"
import { isOwnerSeat } from "@/lib/ai/object-access"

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

async function guardDailyCount(actor: AiActor, kind: string, now: Date) {
  const since = new Date(`${taipeiDay(now)}T00:00:00+08:00`)
  const n = await db.operatingAiDraft.count({ where: { workspaceId: actor.workspaceId, ownerId: actor.profileId, kind, createdAt: { gte: since } } })
  if (n >= MAX_PER_DAY) throw new NoteCommandError(429, "daily_cap", `今天已經叫了 ${MAX_PER_DAY} 次 AI，明天再試。`)
}

type Usage = { costMicroUsd: number; model: string; mock: boolean; at: string; by: string }

async function structured(actor: AiActor, system: string, tool: { name: string; description: string; input_schema: unknown }, prompt: string): Promise<{ raw: unknown; usage: Usage }> {
  await warmClaudeAuth()
  const res = await claudeClient().beta.messages.create({
    model: NOTE_COMMAND_MODEL,
    max_tokens: NOTE_COMMAND_MAX_TOKENS,
    system,
    tools: [tool as unknown as Anthropic.Beta.Messages.BetaTool],
    tool_choice: { type: "tool", name: tool.name },
    messages: [{ role: "user", content: prompt }],
  })
  const block = res.content.find((b) => b.type === "tool_use")
  const u = res.usage
  const tokens = { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0 }
  return { raw: block && "input" in block ? block.input : {}, usage: { costMicroUsd: costMicroUsd(NOTE_COMMAND_MODEL, tokens), model: NOTE_COMMAND_MODEL, mock: false, at: new Date().toISOString(), by: actor.seatKey } }
}

async function ledger(actor: AiActor, kind: string, subject: { type: string; ref: string }, title: string, usage: Usage, sources: string[]) {
  await db.operatingAiDraft.create({
    data: {
      workspaceId: actor.workspaceId,
      ownerId: actor.profileId,
      ownerKey: actor.seatKey,
      kind,
      subjectType: subject.type,
      subjectRef: subject.ref,
      title: title.slice(0, 120),
      // 不是要人確認的草稿：結果已經寫成 AI 備註（或只是建議）。只為了用量與稽核留這一列。
      status: "applied",
      sources: sources as Prisma.InputJsonValue,
      usage: [usage] as unknown as Prisma.InputJsonValue,
    },
  })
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
  const target = findTarget(store as unknown as Row, parent)
  if (!target) throw new AiNotFoundError("找不到這個物件，或你沒有權限。")
  // 專案上的備註（P-18）只有參與的人能寫（applyComment 同一條）；AI 備註也一樣，沒參與當成看不到
  if (target.collection === "projects" && !isOwnerSeat(actor.seatKey) && !memberProjectIds(store as unknown as Row, [actor.seatKey]).has(parent)) {
    throw new AiNotFoundError("找不到這個物件，或你沒有權限。")
  }
  await guardDailyCount(actor, "note_command", now)
  await assertAiBudget(actor)
  const today = taipeiDay(now)
  const notes: NoteCommandNote[] = aiContextNotes((store as unknown as Row).objectComments, parent)
    .map((n) => ({ who: str(n.w), text: str(n.x), day: str(n.day), ai: n.aiNote === true }))
  const lines = await mentionLines(actor.workspaceId, target, now)
  let result: NoteCommandResult | null
  let usage: Usage
  if (noteCommandLive()) {
    const out = await structured(actor, NOTE_COMMAND_SYSTEM, NOTE_COMMAND_TOOL, commandPrompt(command, target, notes, lines, today))
    usage = out.usage
    result = validateCommandOutput(out.raw, command, target, lines, today)
    if (!result) {
      await ledger(actor, "note_command", { type: target.collection, ref: parent }, `${NOTE_COMMANDS[command].slash} · ${target.name}（沒有結果）`, usage, [])
      throw new AiStateError("AI 這次沒有回出內容，再試一次。")
    }
  } else {
    result = mockCommand(command, target, notes, lines, today)
    usage = { costMicroUsd: 0, model: "mock", mock: true, at: new Date().toISOString(), by: actor.seatKey }
  }
  await ledger(actor, "note_command", { type: target.collection, ref: parent }, `${NOTE_COMMANDS[command].slash} · ${target.name}`, usage, result.source && result.source.kind === "journal" ? [`line:${result.source.blockId}`] : [])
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
  const s = store as unknown as Row
  const rhythm = arr(s.rhythms).find((r) => str(r.id) === rhythmId)
  if (!rhythm) throw new AiNotFoundError("找不到這個節奏，或你沒有權限。")
  await guardDailyCount(actor, "rhythm_agenda", now)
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
    const out = await structured(actor, AGENDA_SYSTEM, AGENDA_TOOL, agendaPrompt(str(rhythm.title), items, lines, today))
    usage = out.usage
    topics = validateAgenda(out.raw, lines)
  } else {
    topics = mockAgenda(items, today)
    usage = { costMicroUsd: 0, model: "mock", mock: true, at: new Date().toISOString(), by: actor.seatKey }
  }
  // 只有真的呼叫模型才記帳（示範模式不寫任何資料）
  if (!usage.mock) await ledger(actor, "rhythm_agenda", { type: "rhythm", ref: rhythmId }, `會議議題 · ${str(rhythm.title)}`, usage, [])
  return { topics, mock: usage.mock }
}
