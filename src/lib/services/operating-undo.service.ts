import "server-only"

import { createHash } from "node:crypto"

import type { Prisma } from "@prisma/client"

import { db } from "@/lib/db"
import { AUTOSAVE_ENTITY, AUTOSAVE_LABEL, commandRowRef, type RowChange } from "@/lib/ui-data/yuanzhan/operating-commands"

/**
 * 全站 ⌘Z 復原的伺服器守門（新版介面第 25 輪 G-15 · Owner #56）。
 *
 * 規則（全部在伺服器判斷，前端只是先問一聲讓畫面能寫原因）：
 *   1. 只能復原自己做的（命令紀錄的 actor_profile_id = 登入者）。
 *   2. 每筆 10 分鐘內有效（以伺服器寫入命令紀錄的時間算）。
 *   3. 依序：只能復原「自己最近一筆還沒被復原的」——要復原更早的，得先復原比它新的。
 *      日誌自動保存與復原本身不算在這一串裡（日誌有自己的編輯器復原）。
 *   4. 未被別人改過：那一筆碰過的列，之後沒有任何人（含自己的自動保存）再改過；
 *      之後的修改若已經被復原，就不算。
 *   5. 一筆只能復原一次：復原寫進命令紀錄時帶 undo_of_id（唯一鍵），並行的第二個在寫入時撞鍵、整個交易退回。
 *   6. 復原送來的變更只能落在原本那一筆碰過的列上（防止拿復原夾帶別的修改）。
 *
 * 復原本身照一般命令的處理器套用：專案權限、月結、刪除守門全部照舊，復原做不到本人平常做不到的事。
 */

export const UNDO_WINDOW_MS = 10 * 60 * 1000
export const UNDO_STACK_SIZE = 5

export type UndoStatus =
  | "ok"
  | "unknown"
  | "expired"
  | "already_undone"
  | "not_latest"
  | "changed_by_other"
  | "changed_after"
  | "not_undoable"
  | "not_visible"
  | "parent_deleted"

export const UNDO_MESSAGES: Record<Exclude<UndoStatus, "ok">, string> = {
  unknown: "找不到這一筆，或不是你做的；只能復原自己做的事。",
  expired: "超過 10 分鐘，不能復原了。",
  already_undone: "這一筆已經復原過了。",
  not_latest: "要先復原比它新的那一筆。",
  changed_by_other: "別人之後改過同一筆，不能復原。",
  changed_after: "之後又改過同一筆，不能復原。",
  not_undoable: "這一筆不能用復原撤回。",
  not_visible: "你已經不在這一筆所屬的專案裡，不能復原。",
  parent_deleted: "它所屬的上層（例如專案）已刪除，請先還原上層。",
}

/** 列代號的長度上限：與 commandRowRefs 相同。超過的變更一律不收（第 25 輪安全驗證：曾被用來夾帶）。 */
export const MAX_UNDO_ROW_ID = 300

export class UndoRefusedError extends Error {
  constructor(readonly status: Exclude<UndoStatus, "ok">) {
    super(UNDO_MESSAGES[status])
    this.name = "UndoRefusedError"
  }
}

type Client = Prisma.TransactionClient | typeof db

export function clientRefHash(clientRef: string): string {
  return createHash("sha256").update(clientRef).digest("hex")
}

const isAutosave = (row: { entity: string; label: string }) => row.entity === AUTOSAVE_ENTITY && row.label === AUTOSAVE_LABEL

type TargetRow = {
  id: string
  actorProfileId: string | null
  entity: string
  label: string
  rowRefs: string[]
  createdAt: Date
  undoOfId: string | null
}

/** 判斷一筆能不能復原。在復原交易裡呼叫時傳交易的連線，讀到的就是同一個交易的視角。 */
export async function evaluateUndo(
  client: Client,
  input: { workspaceId: string; profileId: string; clientRef: string; now?: Date },
): Promise<{ status: UndoStatus; target: TargetRow | null }> {
  const now = input.now ?? new Date()
  const target = (await client.operatingCommandLog.findUnique({
    where: { workspaceId_clientRefHash: { workspaceId: input.workspaceId, clientRefHash: clientRefHash(input.clientRef) } },
    select: { id: true, actorProfileId: true, entity: true, label: true, rowRefs: true, createdAt: true, undoOfId: true },
  })) as TargetRow | null
  // 不是自己的與不存在用同一個回答：不讓人拿別人的代號試出「這筆存在」。
  if (!target || target.actorProfileId !== input.profileId) return { status: "unknown", target: null }
  if (target.undoOfId || isAutosave(target) || !target.rowRefs.length) return { status: "not_undoable", target }

  const undone = await client.operatingCommandLog.findUnique({ where: { undoOfId: target.id }, select: { id: true } })
  if (undone) return { status: "already_undone", target }
  if (now.getTime() - target.createdAt.getTime() > UNDO_WINDOW_MS) return { status: "expired", target }

  // 依序：自己 10 分鐘內、不是自動保存、不是復原、還沒被復原的命令裡，最新的那一筆才能復原。
  const since = new Date(now.getTime() - UNDO_WINDOW_MS)
  const mine = await client.operatingCommandLog.findMany({
    where: { workspaceId: input.workspaceId, actorProfileId: input.profileId, createdAt: { gte: since } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 200,
    select: { id: true, entity: true, label: true, undoOfId: true, createdAt: true, rowRefs: true },
  })
  const undoneIds = new Set(mine.map((row) => row.undoOfId).filter((id): id is string => !!id))
  // 沒有列代號的紀錄（AI 對話、LINE 連結這類旁路命令）本來就不能復原，也不算進「依序」那一串。
  const stack = mine.filter((row) => !row.undoOfId && !isAutosave(row) && row.rowRefs.length > 0 && !undoneIds.has(row.id))
  // 復原的紀錄有可能比被復原的那筆早超過 10 分鐘以外（不會，但保守）：再查一次那些候選有沒有被復原。
  if (stack.length) {
    const more = await client.operatingCommandLog.findMany({
      where: { undoOfId: { in: stack.slice(0, UNDO_STACK_SIZE + 1).map((row) => row.id) } },
      select: { undoOfId: true },
    })
    for (const row of more) if (row.undoOfId) undoneIds.add(row.undoOfId)
  }
  const latest = stack.find((row) => !undoneIds.has(row.id))
  if (!latest || latest.id !== target.id) return { status: "not_latest", target }

  // 之後有沒有人改過同一列。
  const later = await client.operatingCommandLog.findMany({
    where: {
      workspaceId: input.workspaceId,
      id: { not: target.id },
      createdAt: { gte: target.createdAt },
      rowRefs: { hasSome: target.rowRefs },
    },
    select: { id: true, actorProfileId: true, undoOfId: true, createdAt: true },
    take: 200,
  })
  const laterUndone = later.length
    ? new Set(
        (
          await client.operatingCommandLog.findMany({
            where: { undoOfId: { in: later.map((row) => row.id) } },
            select: { undoOfId: true },
          })
        )
          .map((row) => row.undoOfId)
          .filter((id): id is string => !!id),
      )
    : new Set<string>()
  // 同一毫秒寫入的（同一批裡、排在前面的命令）：createdAt 相同時無法分先後，當作之後，寧可多擋。
  const blocking = later.filter((row) => !row.undoOfId && !laterUndone.has(row.id))
  if (blocking.some((row) => row.actorProfileId !== input.profileId)) return { status: "changed_by_other", target }
  if (blocking.length) return { status: "changed_after", target }

  return { status: "ok", target }
}

/**
 * 在復原命令的交易裡呼叫：守門全部通過才回傳被復原那一筆的 id（之後寫進 undo_of_id）。
 * 同一個工作區的復原用交易鎖排隊，兩個復原不會同時判斷「最新一筆」。
 */
export async function assertUndoAllowed(
  tx: Prisma.TransactionClient,
  input: { workspaceId: string; profileId: string; clientRef: string; changes: readonly Pick<RowChange, "collection" | "id">[] },
): Promise<string> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"operating-undo:" + input.workspaceId}))`
  const { status, target } = await evaluateUndo(tx, input)
  if (status !== "ok" || !target) throw new UndoRefusedError(status === "ok" ? "unknown" : status)
  // 逐筆檢查，不用 commandRowRefs 算集合（它會略過太長的代號、也有筆數上限，夾帶的列會漏掉）。
  const allowed = new Set(target.rowRefs)
  if (!input.changes.length) throw new UndoRefusedError("not_undoable")
  for (const change of input.changes) {
    const id = (change as { id?: unknown }).id
    const collection = (change as { collection?: unknown }).collection
    if (typeof collection !== "string" || typeof id !== "string" || id.length < 1 || id.length > MAX_UNDO_ROW_ID) throw new UndoRefusedError("not_undoable")
    if (!allowed.has(commandRowRef(collection, id))) throw new UndoRefusedError("not_undoable")
  }
  return target.id
}

/** 給「剛剛做的事」浮層：最多 5 筆，各自能不能復原、為什麼。只回答登入者自己的。 */
export async function undoStatuses(
  input: {
    workspaceId: string
    profileId: string
    clientRefs: string[]
    /** 可以復原的那幾筆再問一次現況（例如本人已被移出那一筆的專案）：回傳原因就標成不能復原。 */
    stillAllowed?: (rowRefs: string[]) => Promise<Exclude<UndoStatus, "ok"> | null>
  },
): Promise<Array<{ ref: string; status: UndoStatus; message: string | null }>> {
  const out: Array<{ ref: string; status: UndoStatus; message: string | null }> = []
  for (const ref of input.clientRefs.slice(0, UNDO_STACK_SIZE)) {
    const result = await evaluateUndo(db, { workspaceId: input.workspaceId, profileId: input.profileId, clientRef: ref })
    let status: UndoStatus = result.status
    if (status === "ok" && result.target && input.stillAllowed) status = (await input.stillAllowed(result.target.rowRefs)) ?? "ok"
    out.push({ ref, status, message: status === "ok" ? null : UNDO_MESSAGES[status] })
  }
  return out
}
