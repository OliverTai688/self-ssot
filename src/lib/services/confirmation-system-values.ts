import "server-only"

import type { Prisma } from "@prisma/client"

import { getYuanzhanSeats } from "@/lib/auth/yuanzhan-actor"
import type { FactField } from "@/lib/finance/confirmation-layer"

/**
 * 系統試算在伺服器算（RES-048 §7 前置 2：差額要可信，不能只靠瀏覽器）。
 *
 * 規則與工作台一致（runtime 的 bonus()／gross()）：
 *   - 專案獎金＝max(0, round(可分配毛利 × min(獎金率, 上限) / 100))；可分配毛利＝專案歸屬、非代收付的交易合計
 *   - 專案預算＝專案設定的預算（人填的 budgetAmount）；0＝沒有試算
 *   - 本期預算：沒有系統試算
 *   - 報價（未稅）：專案合約的未稅總額合計（第 43 輪 · Owner #65／#67）；沒有合約＝沒有試算
 *   - 驗收金額：這個里程碑對應的期款金額合計（OperatingContractTerm.milestoneRef）；沒有期款＝沒有試算
 *   只拿來並列與算差額，確認後不會回頭改合約、預算、期款或里程碑。
 *
 * 確認的當下存一份快照（ConfirmedFact.systemValueAtConfirm），之後試算變了畫面就標「確認後有變動」。
 */

type Client = Prisma.TransactionClient

export type ProjectSummary = { projectId: string; ref: string; name: string; ownerId: string; ownerSeat: string | null; budget: number; rate: number; cap: number }

export async function findWorkbenchProject(client: Client, workspaceId: string, ref: string): Promise<ProjectSummary | null> {
  if (!/^[A-Za-z0-9_-]{2,80}$/.test(ref)) return null
  const row = await client.operatingProjectProfile.findFirst({
    where: { workbenchRef: ref, project: { workspaceId } },
    select: { projectId: true, workbenchRef: true, budgetAmount: true, bonusRatePct: true, bonusCapPct: true, project: { select: { name: true, ownerId: true, owner: { select: { email: true } } } } },
  })
  if (!row) return null
  const ownerEmail = row.project.owner?.email?.toLowerCase() ?? ""
  return {
    ownerSeat: getYuanzhanSeats().find((s) => s.email === ownerEmail)?.actor ?? null,
    projectId: row.projectId,
    ref,
    name: row.project.name,
    ownerId: row.project.ownerId,
    budget: row.budgetAmount,
    rate: row.bonusRatePct,
    cap: row.bonusCapPct,
  }
}

export async function projectGross(client: Client, workspaceId: string, ref: string): Promise<number> {
  const sum = await client.operatingTransaction.aggregate({
    where: { workspaceId, projectRef: ref, passThrough: false },
    _sum: { amount: true },
  })
  return sum._sum.amount ?? 0
}

/** 專案合約的未稅總額合計（軟刪除的不算）。 */
export async function projectContractTotal(client: Client, workspaceId: string, project: ProjectSummary): Promise<number | null> {
  const sum = await client.operatingContract.aggregate({ where: { workspaceId, projectId: project.projectId, deletedAt: null }, _sum: { totalAmount: true }, _count: { _all: true } })
  return sum._count._all > 0 ? (sum._sum.totalAmount ?? 0) : null
}

/** 這個里程碑（工作台代號）的期款：金額合計與各期狀態。 */
export async function milestoneTerms(client: Client, workspaceId: string, project: ProjectSummary, itemRef: string) {
  return client.operatingContractTerm.findMany({
    where: { workspaceId, milestoneRef: itemRef, deletedAt: null, contract: { projectId: project.projectId, deletedAt: null } },
    select: { amount: true, status: true, label: true, workbenchRef: true },
  })
}

/** 里程碑要屬於這個專案（驗收單的對象細項）。 */
export async function findProjectMilestone(client: Client, project: ProjectSummary, itemRef: string) {
  if (!/^[A-Za-z0-9_-]{2,80}$/.test(itemRef)) return null
  return client.projectMilestone.findFirst({
    where: { workbenchRef: itemRef, deletedAt: null, phaseNode: { projectId: project.projectId } },
    select: { id: true, title: true, status: true, date: true, workbenchRef: true },
  })
}

/** 專案獎金只算給專案負責人（與工作台 bonus() 歸屬同一條）；別人的獎金沒有系統試算。 */
export async function systemValueOf(client: Client, workspaceId: string, field: FactField, project: ProjectSummary, seatKey?: string | null, itemRef?: string | null): Promise<number | null> {
  if (field === "quote.subtotal") return projectContractTotal(client, workspaceId, project)
  if (field === "acceptance.amount") {
    if (!itemRef) return null
    const terms = await milestoneTerms(client, workspaceId, project, itemRef)
    return terms.length ? terms.reduce((a, t) => a + t.amount, 0) : null
  }
  if (field === "bonus.amount") {
    if (seatKey && project.ownerSeat !== seatKey) return null
    const gross = await projectGross(client, workspaceId, project.ref)
    return Math.max(0, Math.round((gross * Math.min(project.rate, project.cap)) / 100))
  }
  if (field === "budget.projectBudget") return project.budget > 0 ? project.budget : null
  return null
}

/** 範本預填的值（產生 Word 時用）：系統知道的先填，人只改差異。 */
export async function prefillValues(client: Client, workspaceId: string, kind: "bonus" | "budget" | "quote" | "acceptance", project: ProjectSummary, seatKey?: string | null, itemRef?: string | null): Promise<Record<string, number | string | null>> {
  if (kind === "quote") {
    const subtotal = await projectContractTotal(client, workspaceId, project)
    return subtotal == null ? {} : { subtotal, tax: Math.round(subtotal * 0.05), total: subtotal + Math.round(subtotal * 0.05) }
  }
  if (kind === "acceptance") {
    if (!itemRef) return {}
    const terms = await milestoneTerms(client, workspaceId, project, itemRef)
    return terms.length ? { amount: terms.reduce((a, t) => a + t.amount, 0) } : {}
  }
  if (kind === "bonus") {
    if (seatKey && project.ownerSeat !== seatKey) return {}
    const gross = await projectGross(client, workspaceId, project.ref)
    const rate = Math.min(project.rate, project.cap)
    return { base: Math.max(0, gross), rate, amount: Math.max(0, Math.round((gross * rate) / 100)) }
  }
  return { projectBudget: project.budget > 0 ? project.budget : null }
}
