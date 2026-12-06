import "server-only"

import { createHash } from "node:crypto"

import type Anthropic from "@anthropic-ai/sdk"
import type { Prisma } from "@prisma/client"

import {
  batchPrompt,
  capNotes,
  DAILY_NOTE_TARGET_TYPES,
  DAILY_NOTES_AUTHOR_KEY,
  DAILY_NOTES_BILLING_SEAT,
  DAILY_NOTES_CAP_MICRO,
  DAILY_NOTES_MAX_TOKENS,
  DAILY_NOTES_MODEL,
  DAILY_NOTES_SETTING_KEY,
  DAILY_NOTES_SYSTEM,
  DAILY_NOTES_TOOL,
  estimateMicro,
  MAX_TARGETS,
  noteRef,
  splitBatches,
  taipeiClock,
  taipeiDay,
  teamLines,
  validateNotes,
  type DailyNoteGenerator,
  type DailyNoteTarget,
} from "@/lib/ai/daily-notes/daily-notes"
import { claudeClient, warmClaudeAuth } from "@/lib/ai/journal-ai/claude-auth"
import { costMicroUsd, modelInfo } from "@/lib/ai/journal-ai/models"
import { configuredProviders } from "@/lib/ai/journal-ai/runner"
import { getYuanzhanSeats } from "@/lib/auth/yuanzhan-actor"
import { db } from "@/lib/db"
import { DEFAULT_ORG_KEY } from "@/lib/services/operating-settings.service"
import { findOperatingWorkspaceId } from "@/lib/services/operating-store.service"
import { resolveWorkbenchRowId } from "@/lib/services/operating-commands.service"
import { companyBudgetBlock } from "@/lib/services/operating-ai.service"

/**
 * AI 每日備註（PLN-077 第 31 輪 · Owner #45、#19）。由 /api/cron/ai-notes 每天凌晨呼叫一次。
 *
 *   1. 組織設定 ai.dailyNotes 關掉就不跑（預設開）。
 *   2. 一個工作區一天一列執行紀錄（unique）：重跑同一天直接回 already_ran；上一次出錯才重試。
 *   3. 只讀前一天的圓展空間日誌（visibility = company）。私人日誌不查、也不會被送出去。
 *   4. 每一批送出前：公司 AI 月預算還有額度、而且「今天已花 + 這批估價」不超過 US$1，否則停，當天剩下的不跑。
 *   5. 每一批的用量先記進執行紀錄（算進公司 AI 月預算），再寫備註。
 *   6. 只寫 AI 備註（operating_comments，meta.aiNote=true、status=pending、附來源）；不改任何狀態、不寫建議值、
 *      不碰金流物件（目標只能是專案、工作、里程碑）。同一天同一物件同一行的備註代號固定，重跑不會重複。
 *   可見性（#19）：來源是圓展空間日誌（團隊都讀得到），備註跟它掛的物件同一個等級 ——
 *   專案上的備註只給參與者（operating-store-scope.ts），其他物件照原本的讀取規則。
 */

export type DailyNotesStatus = "done" | "budget_stop" | "disabled" | "already_ran" | "no_workspace" | "error"

export type DailyNotesReport = {
  status: DailyNotesStatus
  day: string
  lines: number
  targets: number
  batches: number
  batchesSkipped: number
  notes: number
  duplicates: number
  spentMicro: number
  capMicro: number
  stopReason?: "daily_cap" | "month_cap"
  error?: string
}

const sha = (text: string) => createHash("sha256").update(text).digest("hex")

/** 負責人在組織設定關掉了沒有（沒有存過＝開）。 */
export async function dailyNotesEnabled(): Promise<boolean> {
  const row = await db.organizationSetting.findUnique({ where: { orgKey_key: { orgKey: DEFAULT_ORG_KEY, key: DAILY_NOTES_SETTING_KEY } }, select: { value: true } })
  return row?.value !== false
}

const CLOSED_PROJECT = /結案|封存|取消|關閉/

/** 可以寫備註的物件：進行中的專案、沒完成的工作、沒完成的里程碑。金流物件不在裡面。 */
async function loadTargets(workspaceId: string): Promise<DailyNoteTarget[]> {
  const [profiles, tasks, milestones] = await Promise.all([
    db.operatingProjectProfile.findMany({ where: { project: { workspaceId }, workbenchRef: { not: null } }, select: { workbenchRef: true, operatingStatus: true, projectId: true, project: { select: { name: true } } } }),
    db.projectTask.findMany({ where: { project: { workspaceId }, workbenchRef: { not: null }, completedAt: null }, select: { workbenchRef: true, title: true, operatingStatus: true, projectId: true } }),
    db.projectMilestone.findMany({ where: { phaseNode: { project: { workspaceId } }, workbenchRef: { not: null }, status: { not: "COMPLETED" } }, select: { workbenchRef: true, title: true, phaseNode: { select: { projectId: true } } } }),
  ])
  const projectName = new Map(profiles.map((p) => [p.projectId, p.project.name]))
  const out: DailyNoteTarget[] = []
  for (const p of profiles) if (!CLOSED_PROJECT.test(p.operatingStatus ?? "")) out.push({ ty: "project", rid: p.workbenchRef!, name: p.project.name })
  for (const t of tasks) if (t.operatingStatus !== "Done") out.push({ ty: "issue", rid: t.workbenchRef!, name: t.title, project: projectName.get(t.projectId) })
  for (const m of milestones) out.push({ ty: "milestone", rid: m.workbenchRef!, name: m.title, project: projectName.get(m.phaseNode.projectId) })
  return out.filter((t) => (DAILY_NOTE_TARGET_TYPES as readonly string[]).includes(t.ty)).slice(0, MAX_TARGETS)
}

/** 前一天的圓展空間日誌。查詢就只查 company；teamLines 再擋一次。 */
async function loadTeamLines(workspaceId: string, day: string) {
  const seats = getYuanzhanSeats()
  const [rows, profiles] = await Promise.all([
    db.operatingJournalEntry.findMany({ where: { workspaceId, visibility: "company", onDate: new Date(`${day}T00:00:00.000Z`) }, select: { onDate: true, title: true, blocks: true, authorId: true, visibility: true } }),
    db.profile.findMany({ where: { email: { in: seats.map((s) => s.email) } }, select: { id: true, email: true } }),
  ])
  const seatByProfile = new Map<string, string>()
  for (const p of profiles) {
    const seat = seats.find((s) => s.email.toLowerCase() === p.email.toLowerCase())
    if (seat) seatByProfile.set(p.id, seat.actor)
  }
  return teamLines(rows, (id) => seatByProfile.get(id) ?? "member")
}

/** 執行紀錄：沒有就建一列；有而且不是出錯的，就是今天跑過了。 */
async function claimRun(workspaceId: string, day: string): Promise<{ id: string; spentMicro: number; usage: unknown[]; log: unknown[] } | null> {
  const found = await db.operatingAiDailyRun.findUnique({ where: { workspaceId_day: { workspaceId, day } } })
  if (found) {
    if (found.status !== "error") return null
    const again = await db.operatingAiDailyRun.updateMany({ where: { id: found.id, status: "error" }, data: { status: "running", error: null } })
    if (!again.count) return null
    return { id: found.id, spentMicro: found.spentMicro, usage: Array.isArray(found.usage) ? found.usage : [], log: Array.isArray(found.log) ? found.log : [] }
  }
  try {
    const row = await db.operatingAiDailyRun.create({ data: { workspaceId, day, capMicro: DAILY_NOTES_CAP_MICRO } })
    return { id: row.id, spentMicro: 0, usage: [], log: [] }
  } catch (error) {
    if ((error as { code?: string })?.code === "P2002") return null // 同時有另一次在跑
    throw error
  }
}

async function auditRun(workspaceId: string, report: DailyNotesReport) {
  const label =
    report.status === "budget_stop"
      ? `${report.day} 超過${report.stopReason === "month_cap" ? "公司 AI 月預算" : "每日上限 US$1"}，停在第 ${report.batches + 1} 批`
      : report.status === "error"
        ? `${report.day} 沒有跑完`
        : `${report.day} 寫了 ${report.notes} 則待確認備註`
  await db.operatingCommandLog
    .create({
      data: {
        workspaceId,
        clientRefHash: sha(`ai-daily-notes|${workspaceId}|${report.day}|${report.status}|${Date.now()}`),
        actorProfileId: null,
        actorKey: DAILY_NOTES_AUTHOR_KEY,
        op: "create",
        entity: "AI 每日備註",
        label,
        detail: `讀 ${report.lines} 行、${report.batches} 批（略過 ${report.batchesSkipped} 批）；US$${(report.spentMicro / 1_000_000).toFixed(4)} / ${(report.capMicro / 1_000_000).toFixed(2)}`,
        collections: ["objectComments"],
        changeCount: report.notes,
        riskLevel: "low",
      },
    })
    .catch((err) => console.error("[ai-daily-notes] audit failed", err))
}

export type RunDailyNotesOptions = {
  generator: DailyNoteGenerator
  now?: Date
  workspaceId?: string
  /** 估價用的單價（每百萬 token 美元）；預設是 DAILY_NOTES_MODEL 的價格。檢查腳本用來模擬昂貴的批次。 */
  price?: { input: number; output: number }
  /** 一批最多幾行（檢查腳本用來切出多批）。 */
  batchMaxLines?: number
}

export async function runDailyNotes(opts: RunDailyNotesOptions): Promise<DailyNotesReport> {
  const now = opts.now ?? new Date()
  const day = taipeiDay(now, -1)
  const base: DailyNotesReport = { status: "done", day, lines: 0, targets: 0, batches: 0, batchesSkipped: 0, notes: 0, duplicates: 0, spentMicro: 0, capMicro: DAILY_NOTES_CAP_MICRO }
  const workspaceId = opts.workspaceId ?? (await findOperatingWorkspaceId(DEFAULT_ORG_KEY))
  if (!workspaceId) return { ...base, status: "no_workspace" }
  if (!(await dailyNotesEnabled())) return { ...base, status: "disabled" }
  const run = await claimRun(workspaceId, day)
  if (!run) return { ...base, status: "already_ran" }

  const report: DailyNotesReport = { ...base, spentMicro: run.spentMicro }
  const usage = [...run.usage]
  const log = [...run.log]
  const save = (data: Prisma.OperatingAiDailyRunUpdateInput) =>
    db.operatingAiDailyRun.update({
      where: { id: run.id },
      data: { spentMicro: report.spentMicro, batches: report.batches, notes: report.notes, usage: usage as Prisma.InputJsonValue, log: log as Prisma.InputJsonValue, ...data },
    })
  try {
    const [lines, targets] = await Promise.all([loadTeamLines(workspaceId, day), loadTargets(workspaceId)])
    report.lines = lines.length
    report.targets = targets.length
    const price = opts.price ?? modelInfo(DAILY_NOTES_MODEL)!.price
    const batches = opts.batchMaxLines ? chunk(lines, opts.batchMaxLines) : splitBatches(lines)
    if (!lines.length || !targets.length) batches.length = 0
    const today = taipeiDay(now)
    const clock = taipeiClock(now)
    for (let i = 0; i < batches.length; i++) {
      const batch = { lines: batches[i], targets, day }
      const estimate = estimateMicro(batchPrompt(batch), DAILY_NOTES_SYSTEM.length, price)
      const month = await companyBudgetBlock(workspaceId, DAILY_NOTES_BILLING_SEAT, now)
      if (month || report.spentMicro + estimate > DAILY_NOTES_CAP_MICRO) {
        report.status = "budget_stop"
        report.stopReason = month ? "month_cap" : "daily_cap"
        report.batchesSkipped = batches.length - i
        log.push({ batch: i + 1, lines: batch.lines.length, estimateMicro: estimate, spentMicro: report.spentMicro, stopped: report.stopReason, at: new Date().toISOString() })
        break
      }
      const res = await opts.generator(batch)
      const cost = Math.max(0, Math.round(Number(res.usage.costMicroUsd) || 0))
      report.spentMicro += cost
      report.batches += 1
      // 用量先記下來（算進公司 AI 月預算），就算後面寫備註失敗，錢也有帳
      usage.push({ ...res.usage, costMicroUsd: cost, at: new Date().toISOString(), by: DAILY_NOTES_BILLING_SEAT })
      const drafts = capNotes(validateNotes(res.raw, batch), report.notes)
      const refs = drafts.map((n) => noteRef(day, n, sha))
      const existing = new Set(
        (await db.operatingComment.findMany({ where: { workspaceId, workbenchRef: { in: refs } }, select: { workbenchRef: true } })).map((c) => c.workbenchRef),
      )
      let written = 0
      for (let k = 0; k < drafts.length; k++) {
        if (existing.has(refs[k])) {
          report.duplicates += 1
          continue
        }
        const n = drafts[k]
        await db.operatingComment.create({
          data: {
            // 主鍵要照命令管線的約定（operating-commands.service.ts applyComment）：工作台送回這則 AI 備註時
            // 用 workbenchRef 算主鍵查它；隨機主鍵會查不到，被當成「新的 AI 備註」整批擋掉（人改寫 AI 備註時就會發生）。
            id: resolveWorkbenchRowId("objectComments", refs[k]),
            workspaceId,
            authorId: null,
            authorKey: DAILY_NOTES_AUTHOR_KEY,
            workbenchRef: refs[k],
            targetType: "object",
            targetRef: n.target.rid,
            body: n.body,
            meta: { aiNote: true, status: "pending", daily: day, ts: clock, day: today, source: n.source } as Prisma.InputJsonValue,
          },
        })
        written += 1
      }
      report.notes += written
      log.push({ batch: i + 1, lines: batch.lines.length, estimateMicro: estimate, costMicro: cost, notes: written, at: new Date().toISOString() })
      await save({})
    }
    await save({ status: report.status })
  } catch (error) {
    report.status = "error"
    report.error = error instanceof Error ? error.message.slice(0, 200) : "unknown"
    await save({ status: "error", error: report.error }).catch(() => undefined)
  }
  await auditRun(workspaceId, report)
  return report
}

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += Math.max(1, size)) out.push(list.slice(i, i + Math.max(1, size)))
  return out
}

/** 接上 Claude 才有；沒接（或 JOURNAL_AI_PROVIDER=mock）回 null，排程就不跑（不寫規則版的假 AI 備註）。 */
export function liveDailyNotesGenerator(): DailyNoteGenerator | null {
  if (!configuredProviders().includes("anthropic")) return null
  return async (batch) => {
    await warmClaudeAuth()
    const res = await claudeClient().beta.messages.create({
      model: DAILY_NOTES_MODEL,
      max_tokens: DAILY_NOTES_MAX_TOKENS,
      system: DAILY_NOTES_SYSTEM,
      tools: [DAILY_NOTES_TOOL as unknown as Anthropic.Beta.Messages.BetaTool],
      tool_choice: { type: "tool", name: DAILY_NOTES_TOOL.name },
      messages: [{ role: "user", content: batchPrompt(batch) }],
    })
    const block = res.content.find((b) => b.type === "tool_use")
    const u = res.usage
    const tokens = { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0 }
    return { raw: block && "input" in block ? block.input : {}, usage: { ...tokens, costMicroUsd: costMicroUsd(DAILY_NOTES_MODEL, tokens), model: DAILY_NOTES_MODEL, mock: false } }
  }
}
