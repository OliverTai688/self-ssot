import "server-only"

import { createHash, randomUUID } from "node:crypto"

import type { Prisma } from "@prisma/client"

import { db } from "@/lib/db"
import { budgetConfig, toUsd, type BudgetConfig } from "@/lib/ai/journal-ai/budget"
import { AI_MODELS, modelInfo, modelLabel } from "@/lib/ai/journal-ai/models"
import { configuredProviders, journalAiModel } from "@/lib/ai/journal-ai/runner"
import { isOwnerSeat } from "@/lib/ai/object-access"
import { DEFAULT_ORG_KEY } from "@/lib/services/operating-settings.service"
import { orgSettingEventData } from "@/lib/services/yuanzhan-seat.service"

/**
 * 公司 AI 的組織設定（新版介面 A-10、A-11 · PLN-077 第 20 輪）：每月上限、負責人保留、新對話預設模型。
 *
 *   - 存在 organization_settings（ai.budget、ai.defaultModel）；表裡沒有值時沿用環境變數（JOURNAL_AI_MONTHLY_CAP_USD、
 *     JOURNAL_AI_OWNER_RESERVE_USD、JOURNAL_AI_MODEL），所以上線當下行為不變。
 *   - 只有負責人席位能改（伺服器擋，與畫面同一條）；每一次修改在同一個交易裡寫「誰改過」（operating_org_events，
 *     第 32 輪 G-09，org.setting.changed，前後值），另外在稽核軌跡（operating_command_logs，entity「組織設定」）記一行，
 *     只記改了哪一項、從多少改成多少，不記任何對話內容。
 *   - 預設模型只能選伺服器接上了的那幾個；那一家後來被拿掉時讀取端自動退回環境變數的預設（不偷偷改用別家）。
 */

export const AI_BUDGET_KEY = "ai.budget"
export const AI_DEFAULT_MODEL_KEY = "ai.defaultModel"

/** 上限的合理範圍（美元）：0 等於全公司停用；超過 1 萬多半是打錯。 */
export const AI_CAP_MAX_USD = 10_000

export class AiSettingsForbiddenError extends Error {}
export class AiSettingsInvalidError extends Error {}

type Actor = { profileId: string; seatKey: string; workspaceId: string }
type StoredBudget = { capUsd?: number; ownerReserveUsd?: number }

const finite = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null)

async function readOrg(key: string): Promise<unknown> {
  try {
    const row = await db.organizationSetting.findUnique({ where: { orgKey_key: { orgKey: DEFAULT_ORG_KEY, key } }, select: { value: true } })
    return row?.value ?? null
  } catch (error) {
    // 讀不到（資料表還沒建立、連線中斷）就照環境變數，不擋住提問
    console.warn("[ai-org-settings] read failed, using env", error instanceof Error ? error.message : error)
    return null
  }
}

function envBudget(): BudgetConfig {
  return budgetConfig({ cap: process.env.JOURNAL_AI_MONTHLY_CAP_USD, reserve: process.env.JOURNAL_AI_OWNER_RESERVE_USD })
}

/** 這個月的上限與保留：組織設定有值用組織設定，沒有就用環境變數。保留不會超過上限。 */
export async function aiBudgetFromOrg(): Promise<{ config: BudgetConfig; source: "org" | "env" }> {
  const env = envBudget()
  const raw = (await readOrg(AI_BUDGET_KEY)) as StoredBudget | null
  const cap = finite(raw?.capUsd)
  const reserve = finite(raw?.ownerReserveUsd)
  if (cap == null && reserve == null) return { config: env, source: "env" }
  const capMicro = cap == null ? env.capMicro : Math.round(cap * 1_000_000)
  const reserveMicro = reserve == null ? env.ownerReserveMicro : Math.round(reserve * 1_000_000)
  return { config: { capMicro, ownerReserveMicro: Math.min(reserveMicro, capMicro) }, source: "org" }
}

/** 新對話的預設模型：組織設定（那一家仍接上才算）→ 環境變數 JOURNAL_AI_MODEL → Claude → OpenAI。 */
export async function aiDefaultModel(): Promise<{ model: string; source: "org" | "env" }> {
  const stored = await readOrg(AI_DEFAULT_MODEL_KEY)
  const configured = configuredProviders()
  if (typeof stored === "string" && modelInfo(stored) && configured.includes(modelInfo(stored)!.provider)) return { model: stored, source: "org" }
  return { model: journalAiModel(), source: "env" }
}

/** 值與「誰改過」同一個交易寫（第 32 輪 operating_org_events；只能新增）。值沒變就不記事件。 */
async function writeOrgSetting(actor: Actor, key: string, label: string, value: Prisma.InputJsonValue) {
  const profile = await db.profile.findUnique({ where: { id: actor.profileId }, select: { email: true } })
  await db.$transaction(async (tx) => {
    const previous = await tx.organizationSetting.findUnique({ where: { orgKey_key: { orgKey: DEFAULT_ORG_KEY, key } }, select: { value: true } })
    await tx.organizationSetting.upsert({
      where: { orgKey_key: { orgKey: DEFAULT_ORG_KEY, key } },
      create: { orgKey: DEFAULT_ORG_KEY, key, value, updatedById: actor.profileId },
      update: { value, updatedById: actor.profileId },
    })
    if (JSON.stringify(previous?.value ?? null) !== JSON.stringify(value)) {
      await tx.operatingOrgEvent.create({
        data: orgSettingEventData({ actor: { id: actor.profileId, email: profile?.email ?? "" }, key, label, before: (previous?.value ?? null) as Prisma.InputJsonValue | null, after: value }),
      })
    }
  })
}

async function writeOrgAudit(actor: Actor, label: string, detail: string) {
  await db.operatingCommandLog.create({
    data: {
      workspaceId: actor.workspaceId,
      clientRefHash: createHash("sha256").update(randomUUID()).digest("hex"),
      actorProfileId: actor.profileId,
      actorKey: actor.seatKey,
      op: "update",
      entity: "組織設定",
      label: label.slice(0, 120),
      detail: detail.slice(0, 400),
      collections: ["organizationSettings"],
      changeCount: 1,
      riskLevel: "medium",
    },
  })
}

function assertOwner(actor: Actor) {
  if (!isOwnerSeat(actor.seatKey)) throw new AiSettingsForbiddenError("AI 額度與預設模型只有負責人能改。")
}

const usd = (micro: number) => `US$${toUsd(micro)}`

/** 改每月上限／負責人保留（只有負責人）。回傳新的設定。 */
export async function updateAiBudget(actor: Actor, patch: { capUsd?: unknown; ownerReserveUsd?: unknown }): Promise<{ capUsd: number; ownerReserveUsd: number }> {
  assertOwner(actor)
  const want = (v: unknown, label: string): number | undefined => {
    if (v === undefined) return undefined
    const n = typeof v === "string" ? Number(v.replace(/[,\s$]|US/gi, "")) : v
    if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > AI_CAP_MAX_USD) throw new AiSettingsInvalidError(`${label}要是 0 到 ${AI_CAP_MAX_USD} 之間的金額。`)
    return Math.round(n * 100) / 100
  }
  const cap = want(patch.capUsd, "每月上限")
  const reserve = want(patch.ownerReserveUsd, "負責人保留")
  if (cap === undefined && reserve === undefined) throw new AiSettingsInvalidError("沒有要改的設定。")
  const before = (await aiBudgetFromOrg()).config
  const nextCap = cap ?? toUsd(before.capMicro)
  const nextReserve = reserve ?? toUsd(before.ownerReserveMicro)
  if (nextReserve > nextCap) throw new AiSettingsInvalidError("負責人保留不能超過每月上限。")
  const value = { capUsd: nextCap, ownerReserveUsd: nextReserve } as unknown as Prisma.InputJsonValue
  await writeOrgSetting(actor, AI_BUDGET_KEY, "AI 每月上限與負責人保留", value)
  const changes: string[] = []
  if (cap !== undefined && Math.round(cap * 1_000_000) !== before.capMicro) changes.push(`每月上限 ${usd(before.capMicro)} → US$${cap}`)
  if (reserve !== undefined && Math.round(reserve * 1_000_000) !== before.ownerReserveMicro) changes.push(`負責人保留 ${usd(before.ownerReserveMicro)} → US$${reserve}`)
  await writeOrgAudit(actor, "AI 額度", changes.join("；") || "沒有變動（重存同一個值）")
  return { capUsd: nextCap, ownerReserveUsd: nextReserve }
}

/** 改新對話預設模型（只有負責人；只能選接上了的）。舊對話不受影響。 */
export async function updateDefaultModel(actor: Actor, model: unknown): Promise<{ model: string }> {
  assertOwner(actor)
  const id = typeof model === "string" ? model.slice(0, 60) : ""
  const info = modelInfo(id)
  if (!info || !AI_MODELS.some((m) => m.id === id)) throw new AiSettingsInvalidError("沒有這個模型。")
  if (!configuredProviders().includes(info.provider)) throw new AiSettingsInvalidError(`${info.label} 目前沒有接上，不能設成預設。`)
  const before = await aiDefaultModel()
  await writeOrgSetting(actor, AI_DEFAULT_MODEL_KEY, "AI 新對話預設模型", id)
  await writeOrgAudit(actor, "AI 新對話預設模型", `${modelLabel(before.model)} → ${info.label}（舊對話不變）`)
  return { model: id }
}
