import "server-only"

import type { Prisma } from "@prisma/client"

import type { ConfirmationAdapter, HandoffDraft, HandoffResult } from "@/lib/ai/doc-drafts/confirmation-handoff"
import { db } from "@/lib/db"
import { ARTIFACT_KINDS, artifactRefCode, isArtifactKind, type ExtractedField } from "@/lib/finance/confirmation-layer"
import { findWorkbenchProject } from "@/lib/services/confirmation-system-values"

/**
 * 第 18 輪 A-04「送去確認」→ 第 15 輪確認層（RES-048 ART-1～4）。
 *
 * accept(draft)：獎金單、預算單的草稿建一份確認文件（狀態＝審閱中 in_review、版本 0），草稿的欄位存成
 * method = draft 的讀回（附原本的來源標籤、頁碼、引句）；回傳文件代號。之後「下載 Word → 定稿上傳 → 欄位讀回 →
 * 逐欄確認（可自核）→ ConfirmedFact」都在確認層。草稿的值不能直接確認（applyConfirmedFact 擋 method = draft）。
 *
 *   - 呼叫端（submitDraft）已經做完：建立者本人、狀態是 draft、寫稽核。這裡不改帳、不對外發送。
 *   - 報價單（第 43 輪 · Owner #65）也進確認層；驗收單要選里程碑，草稿沒有 → 照舊停在「審閱中」（artifactRef: null）。
 *   - 已結帳的月份不建（第 15 輪 carry）：回 409，草稿不變。
 *   - 同一份草稿重送（同一個 id）回傳同一份文件，不重複建立。
 *   - 期間：送出當月（台北時區）；獎金單的對象人＝專案負責人。
 */
/** 已結帳月份：回草稿那邊看得懂的錯誤（409，草稿留在原狀態，可以下個月再送）。 */
async function periodClosedForDraft(period: string): Promise<Error> {
  const { AiStateError } = await import("@/lib/services/operating-ai.service")
  return new AiStateError(`${Number(period.slice(5))} 月已結帳，不能再送新的確認文件；請負責人先解鎖，或下個月再送。`)
}

const taipeiMonth = (now = new Date()) => new Date(now.getTime() + 8 * 3600_000).toISOString().slice(0, 7)

export const CONFIRMATION_LAYER_ADAPTER: ConfirmationAdapter = {
  id: "confirmation-layer",
  async accept(draft: HandoffDraft): Promise<HandoffResult> {
    const none: HandoffResult = { adapter: "confirmation-layer", artifactRef: null, stage: "review" }
    if (!isArtifactKind(draft.template) || draft.subjectType !== "project" || !draft.subjectRef) return none
    const kind = draft.template
    // 驗收單要選里程碑（item_ref）：AI 文件草稿沒有驗收單範本，也沒有里程碑可帶 → 照舊停在審閱中
    if (ARTIFACT_KINDS[kind].needsItem) return none
    const already = await db.artifact.findFirst({ where: { workspaceId: draft.workspaceId, sourceDraftId: draft.id }, select: { refCode: true } })
    if (already) return { ...none, artifactRef: already.refCode }
    const project = await findWorkbenchProject(db, draft.workspaceId, draft.subjectRef)
    if (!project) return none
    let seatKey: string | null = null
    if (ARTIFACT_KINDS[kind].needsSeat) {
      const { getYuanzhanSeats } = await import("@/lib/auth/yuanzhan-actor")
      const owner = await db.profile.findUnique({ where: { id: project.ownerId }, select: { email: true } })
      seatKey = getYuanzhanSeats().find((s) => s.email === owner?.email?.toLowerCase())?.actor ?? null
      if (!seatKey) return none
    }
    const period = taipeiMonth()
    // 第 15 輪 carry：已結帳的月份不建新的確認文件（上傳與確認本來就會被擋，這裡在源頭就停）。交易裡會再查一次（防並發）。
    const closedNow = await db.operatingPeriod.findFirst({ where: { workspaceId: draft.workspaceId, period, status: "closed" }, select: { id: true } })
    if (closedNow) throw await periodClosedForDraft(period)
    const raw = Array.isArray(draft.fields) ? (draft.fields as Array<Record<string, unknown>>) : []
    const fields: ExtractedField[] = ARTIFACT_KINDS[kind].fields.flatMap((def) => {
      const f = raw.find((x) => x && x.key === def.key)
      if (!f || f.value == null || f.value === "") return []
      const src = (f.source ?? {}) as Record<string, unknown>
      return [{
        key: def.key,
        label: def.label,
        value: typeof f.value === "number" ? f.value : String(f.value).slice(0, 400),
        method: "draft" as const,
        ...(Number.isInteger(src.page) ? { page: src.page as number } : {}),
        ...(typeof src.quote === "string" && src.quote ? { quote: src.quote.slice(0, 60) } : {}),
        confidence: src.confidence === "high" || src.confidence === "medium" || src.confidence === "low" ? src.confidence : "low",
      }]
    })
    const label = ARTIFACT_KINDS[kind].label
    const { getYuanzhanSeats } = await import("@/lib/auth/yuanzhan-actor")
    const seat = getYuanzhanSeats().find((s) => s.actor === draft.ownerKey)
    const profile = seat ? await db.profile.findUnique({ where: { email: seat.email }, select: { id: true, email: true, role: true } }) : null
    if (!seat || !profile) return none
    const { runOperatingSideCommand } = await import("@/lib/services/operating-commands.service")
    // 走命令管線的旁路入口：資料、命令紀錄（riskLevel high）同一個交易；推進版本號讓負責人的畫面併進來
    const { result: ref } = await runOperatingSideCommand(
      profile,
      seat,
      { clientRef: `artifact-from-draft-${draft.id}`, op: "create", ent: "確認文件", label: `AI 草稿送來確認 · ${label} ${draft.subjectRef}`, detail: `草稿 v${draft.version} · ${fields.length} 欄（審閱中，要上傳定稿才能確認）`, collections: ["artifacts"] },
      async ({ tx, closedPeriods }) => {
        if (closedPeriods.has(period)) throw await periodClosedForDraft(period)
        const n = await tx.artifact.count({ where: { workspaceId: draft.workspaceId, kind, period } })
        let refCode = artifactRefCode(kind, period, n + 1)
        for (let seq = n + 2; await tx.artifact.findFirst({ where: { workspaceId: draft.workspaceId, refCode }, select: { id: true } }); seq++) refCode = artifactRefCode(kind, period, seq)
        const now = new Date().toISOString()
        const artifact = await tx.artifact.create({
          data: {
            workspaceId: draft.workspaceId,
            refCode,
            kind,
            subjectType: "project",
            subjectRef: draft.subjectRef!,
            seatKey,
            period,
            title: `${project.name} · ${Number(period.slice(5))} 月${label}${seatKey ? " · " + seatKey : ""}`,
            status: "in_review",
            versionSeq: 0,
            sourceDraftId: draft.id,
            createdBy: draft.ownerKey,
            history: [{ at: now, by: draft.ownerKey, status: "in_review", versionSeq: 0, note: `AI 草稿 v${draft.version} 送來確認` }] as Prisma.InputJsonValue,
          },
        })
        await tx.artifactExtraction.create({
          data: { artifactId: artifact.id, versionSeq: 0, method: "draft", fields: fields as unknown as Prisma.InputJsonValue, createdBy: draft.ownerKey },
        })
        return refCode
      },
    )
    return { adapter: "confirmation-layer", artifactRef: ref, stage: "review" }
  },
}
