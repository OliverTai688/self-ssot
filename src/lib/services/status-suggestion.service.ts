import "server-only"

import { createHash, randomUUID } from "node:crypto"

import type { YuanzhanSeat } from "@/lib/auth/yuanzhan-actor"
import { db } from "@/lib/db"
import type { AuthenticatedUser } from "@/lib/services/auth.service"
import { applyOperatingCommands, OperatingConflictError, readOperatingVersion, resolveWorkbenchRowId } from "@/lib/services/operating-commands.service"
import { loadOperatingStoreWithPrivacy } from "@/lib/services/operating-store.service"
import { SitvError, type SitvActor } from "@/lib/services/status-interview.service"
import { HEALTH_LABEL, HEALTH_VALUES, MAX_SUGGESTION_CHARS, segmentLabel, SUGGESTION_KINDS, weekLabel, type Health, type SuggestionKind } from "@/lib/status-interview/status-interview"

/**
 * 狀態更新建議的寫回（第 44 輪 · Owner #75；安全驗證第一次修正）。和實況訪談服務分開：
 * 訪談、追問、編碼那條路一律不寫共用備註；只有本人在畫面上按「套用」之後，才由這裡把本人確認過的那一句寫回物件。
 *
 *   - 任務卡點、里程碑風險：走命令管線（applyOperatingCommands，以本人名義）——和本人在工作台上自己改一樣：
 *     同一套伺服器守門（SSOT-10：只能改自己負責的工作）、一筆命令紀錄（稽核）、版本號推進（別的工作台會收到）、
 *     命令紀錄裡記得前後值，伺服器端的復原規則適用。
 *   - 專案健康（只有負責人）：工作台的命令沒有這個欄位，改在一個資料庫交易裡寫：專案健康＋一則備註＋一筆稽核。
 *   - 寫回前核對建議種類與對象代號的前綴一致（tk:／ms:／pj:），不一致一律拒絕。
 *   - 稽核與備註只放「誰、哪筆建議、改了哪個物件哪個欄位、改成什麼（本人確認過的那一句）」，不放訪談原話。
 */
export type SuggestionPipelineCtx = {
  user: AuthenticatedUser
  seat: YuanzhanSeat
  /** 只給檢查腳本：每一次送出前（已讀好版本與那一列之後）呼叫，用來重現「中間有人改了同一件工作」。正式路由不帶。 */
  onBeforeApply?: (attempt: number) => Promise<void>
}

const cleanText = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r/g, "").trim().slice(0, max) : "")
const pad2 = (n: number) => String(n).padStart(2, "0")
const PREFIX: Record<SuggestionKind, string> = { task_blocker: "tk:", milestone_risk: "ms:", project_health: "pj:" }

function noteStamp(now: Date) {
  const t = new Date(now.getTime() + 8 * 60 * 60 * 1000)
  return { ts: `${pad2(t.getUTCHours())}:${pad2(t.getUTCMinutes())}:${pad2(t.getUTCSeconds())}`, day: t.toISOString().slice(0, 10) }
}

type Command = Parameters<typeof applyOperatingCommands>[3][number]
/**
 * 以本人名義送一筆命令。命令管線的工作列一次要整列（少帶的欄位會被當成清空），所以每一次嘗試都照這個順序：
 *   1. 先讀版本號；2. 再讀那一列（build 只換要改的那一欄）；3. 用第 1 步的版本送出。
 * 中間只要有人改了任何東西，版本號就對不上，管線整筆拒絕（OperatingConflictError）——這時連版本帶那一列一起重讀、
 * 重新合併再送，不會拿舊的整列蓋掉別人剛改的其他欄位。最多試 3 次。被守門拒絕就丟 forbidden，什麼都不寫。
 */
async function runAsPerson(ctx: SuggestionPipelineCtx, build: () => Promise<Command>) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const version = await readOperatingVersion()
    const command = await build()
    if (ctx.onBeforeApply) await ctx.onBeforeApply(attempt)
    try {
      const res = await applyOperatingCommands(ctx.user, ctx.seat, version, [command])
      const rej = res.rejected.find((r) => r.clientRef === command.clientRef)
      if (rej) throw new SitvError("forbidden", 403, rej.message || "這一筆不能寫回。")
      return
    } catch (error) {
      if (error instanceof OperatingConflictError && attempt < 2) continue
      if (error instanceof OperatingConflictError) throw new SitvError("busy", 409, "這件工作剛被別人改過，請再按一次套用。")
      throw error
    }
  }
}

/**
 * 本人套用或不要一筆建議。套用前伺服器再查一次權限（建議產生之後工作可能換了人、里程碑可能換了帶領人），
 * 並以本人名義寫回。金額、獎金、確認層一律不寫。別人的建議一律「找不到」。
 */
export async function decideSuggestion(actor: SitvActor, input: { id: string; action: string; text?: string }, now = new Date(), ctx?: SuggestionPipelineCtx) {
  const x = await db.statusSuggestion.findFirst({ where: { id: input.id, workspaceId: actor.workspaceId } })
  if (!x || x.seat !== actor.seat) throw new SitvError("not_found", 404, "找不到這一筆建議。")
  if (x.state !== "pending") throw new SitvError("decided", 409, "這一筆建議已經處理過了。")
  if (input.action === "dismiss") {
    const n = await db.statusSuggestion.updateMany({ where: { id: x.id, state: "pending" }, data: { state: "dismissed", decidedAt: now } })
    if (!n.count) throw new SitvError("decided", 409, "這一筆建議已經處理過了。")
    return
  }
  if (input.action !== "apply") throw new SitvError("bad_action", 400, "不支援的動作。")
  if (!(SUGGESTION_KINDS as string[]).includes(x.kind)) throw new SitvError("bad_kind", 400, "不支援的建議。")
  const kind = x.kind as SuggestionKind
  // 種類與對象代號一定要對得上（竄改成「任務卡點＋別的前綴」一律拒絕）
  if (!x.targetRef.startsWith(PREFIX[kind]) || x.targetRef.length <= 3) throw new SitvError("bad_target", 400, "建議的對象和種類對不上。")
  if (!ctx || ctx.seat.actor !== actor.seat || ctx.user.id !== actor.profileId) throw new SitvError("forbidden", 403, "要用本人的帳號套用。")
  const text = cleanText(input.text, MAX_SUGGESTION_CHARS) || x.value
  const src = (x.source ?? {}) as { n?: number; segments?: number[] }
  const sess = await db.statusInterviewSession.findUnique({ where: { id: x.sessionId }, select: { kind: true, week: true } })
  const sourceLabel = `${sess?.kind === "milestone" ? "里程碑回顧" : `實況訪談 ${weekLabel(sess?.week ?? "")}`} 第 ${src.n ?? "?"} 題 · ${segmentLabel(Array.isArray(src.segments) ? src.segments : [])}`
  const ref = x.targetRef.slice(3)
  const { ts, day } = noteStamp(now)
  const noteRef = `${ref}|${actor.seat}|${ts}-${randomUUID().slice(0, 4)}`
  const suggestionTag = `建議 ${x.id.slice(0, 8)}`

  // 先把這一筆從 pending 拿走（並行按兩次只會寫一次），寫失敗再放回
  const claimed = await db.statusSuggestion.updateMany({ where: { id: x.id, state: "pending" }, data: { state: "applying" } })
  if (!claimed.count) throw new SitvError("decided", 409, "這一筆建議已經處理過了。")
  try {
    if (kind === "task_blocker") {
      const task = await db.projectTask.findFirst({ where: { workbenchRef: ref, ownerKey: actor.seat, project: { workspaceId: actor.workspaceId } }, select: { id: true } })
      if (!task) throw new SitvError("forbidden", 403, "這件工作現在不是你負責的，不能改它的卡點。")
      // 命令管線要整列：每一次嘗試都在讀完版本號之後，重讀本人看得到的那一列（過可見性關卡的 store），只換卡點欄
      await runAsPerson(ctx, async () => {
        const { store } = await loadOperatingStoreWithPrivacy(actor.workspaceId, actor.profileId)
        const row = ((store as { issues?: Array<Record<string, unknown>> }).issues ?? []).find((r) => r.id === ref)
        if (!row) throw new SitvError("forbidden", 403, "這件工作你看不到，不能改它的卡點。")
        return {
          clientRef: `sitv-sug-${x.id}`,
          op: "update",
          ent: "工作",
          label: String(row.t ?? ref).slice(0, 120),
          detail: `卡點改為「${text}」（套用實況訪談${suggestionTag}，${sourceLabel}）`,
          changes: [
            { collection: "issues", id: ref, op: "update", after: { ...row, blocker: text } },
            { collection: "objectComments", id: noteRef, op: "create", after: { parent: ref, w: actor.seat, x: `卡點：${text}（${sourceLabel}，本人確認）`, ts, day } },
          ] as never,
        }
      })
    } else if (kind === "milestone_risk") {
      const m = await db.projectMilestone.findFirst({ where: { workbenchRef: ref, phaseNode: { project: { workspaceId: actor.workspaceId, ownerId: actor.profileId } } }, select: { title: true } })
      if (!m) throw new SitvError("forbidden", 403, "你不是這個里程碑所屬專案的帶領人，不能寫它的風險。")
      // 里程碑風險只新增一則本人的備註（不動里程碑那一列的任何欄位），一樣讀完版本號才組命令、衝突就重來
      await runAsPerson(ctx, async () => ({
        clientRef: `sitv-sug-${x.id}`,
        op: "create",
        ent: "里程碑",
        label: m.title.slice(0, 120),
        detail: `寫了風險備註（套用實況訪談${suggestionTag}，${sourceLabel}）`,
        changes: [{ collection: "objectComments", id: noteRef, op: "create", after: { parent: ref, w: actor.seat, x: `風險：${text}（${sourceLabel}，本人確認）`, ts, day } }] as never,
      }))
    } else {
      if (!actor.owner) throw new SitvError("forbidden", 403, "專案健康只有負責人能改。")
      const health = (HEALTH_VALUES as readonly string[]).includes(String(x.health)) ? (x.health as Health) : null
      const p = await db.project.findFirst({ where: { workspaceId: actor.workspaceId, operatingProfile: { workbenchRef: ref } }, select: { id: true, name: true, health: true } })
      if (!p || !health) throw new SitvError("not_found", 404, "找不到這個專案。")
      // 命令管線沒有專案健康這一欄：專案健康、備註、稽核在同一個交易裡寫，任何一步失敗全部不寫
      await db.$transaction(async (tx) => {
        await tx.project.update({ where: { id: p.id }, data: { health } })
        await tx.operatingComment.create({
          data: {
            id: resolveWorkbenchRowId("objectComments", noteRef),
            workspaceId: actor.workspaceId,
            authorId: actor.profileId,
            authorKey: actor.seat,
            workbenchRef: noteRef,
            targetType: "object",
            targetRef: ref,
            body: `專案健康：${HEALTH_LABEL[health]}——${text}（${sourceLabel}，本人確認）`.slice(0, 400),
            meta: { ts, day, statusInterview: true },
          },
        })
        await tx.operatingCommandLog.create({
          data: {
            workspaceId: actor.workspaceId,
            clientRefHash: createHash("sha256").update(`sitv-sug-${x.id}`).digest("hex"),
            actorProfileId: actor.profileId,
            actorKey: actor.seat,
            op: "update",
            entity: "專案",
            label: p.name.slice(0, 120),
            detail: `專案健康由「${HEALTH_LABEL[p.health as Health] ?? p.health}」改為「${HEALTH_LABEL[health]}」（套用實況訪談${suggestionTag}）`.slice(0, 400),
            collections: ["projects"],
            changeCount: 2,
            riskLevel: "medium",
          },
        })
      })
    }
    await db.statusSuggestion.update({ where: { id: x.id }, data: { state: "applied", appliedText: text, appliedNoteRef: noteRef, decidedAt: now } })
  } catch (error) {
    await db.statusSuggestion.update({ where: { id: x.id }, data: { state: "pending" } })
    throw error
  }
}
