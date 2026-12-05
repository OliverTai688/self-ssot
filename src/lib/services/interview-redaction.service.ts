import { createHash, randomUUID } from "node:crypto"

import type { Prisma } from "@prisma/client"

import {
  goneFrom,
  interviewRefsIn,
  redactRow,
  stripReasoning,
  type GoneMap,
} from "@/lib/ai/tool-library/interview-redact"
import { STATUS_BATCH, type InterviewClient } from "@/lib/ai/tool-library/toolsets/interview"
import { db } from "@/lib/db"

/**
 * 撤回同步（RES-042 TL-7）：由排程呼叫（/api/cron/interview-redact）。
 *
 * 1. 找出內容裡出現過 interview: 引用的訊息列（只看 id，先不載整列）
 * 2. 問 interview-ai 這些場次與段落現在還能不能給（只送 id）
 * 3. 有對話引用到不能給的內容：那幾列換掉內容，整個對話拿掉推理區塊（見 interview-redact.ts 檔頭）
 *
 * 還在回答中的對話這一輪跳過：它手上的歷史還帶著推理，寫回來會跟拿掉推理的歷史對不上。下一輪排程再處理。
 * 查不到的場次（interview-ai 出錯、該批失敗）不動 —— 寧可晚一輪，不要誤刪。
 */
export type RedactionReport = {
  scannedRows: number
  interviews: number
  goneInterviews: number
  rowsChanged: number
  sessions: number
  skippedStreaming: number
  statusErrors: number
}

type Row = {
  id: string
  sessionId: string
  role: string
  content: Prisma.JsonValue
  text: string
  citations: Prisma.JsonValue
  sentRefs: Prisma.JsonValue
  proposals: Prisma.JsonValue
  status: string
}

const SELECT = { id: true, sessionId: true, role: true, content: true, text: true, citations: true, sentRefs: true, proposals: true, status: true } as const

export async function redactWithdrawnInterviews(client: InterviewClient): Promise<RedactionReport> {
  const report: RedactionReport = { scannedRows: 0, interviews: 0, goneInterviews: 0, rowsChanged: 0, sessions: 0, skippedStreaming: 0, statusErrors: 0 }

  const hits = await db.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM operating_ai_messages
    WHERE content::text LIKE '%interview:%'
       OR sent_refs::text LIKE '%interview:%'
       OR citations::text LIKE '%interview:%'
       OR text LIKE '%interview:%'`
  if (!hits.length) return report
  const rows: Row[] = await db.operatingAiMessage.findMany({ where: { id: { in: hits.map((h) => h.id) } }, select: SELECT })
  report.scannedRows = rows.length

  const refs = new Map<number, Set<number>>()
  for (const r of rows) interviewRefsIn([r.content, r.text, r.citations, r.sentRefs, r.proposals], refs)
  report.interviews = refs.size

  const ids = [...refs.keys()]
  const statuses = []
  for (let i = 0; i < ids.length; i += STATUS_BATCH) {
    const batch = ids.slice(i, i + STATUS_BATCH).map((id) => ({ id, msg_ids: [...(refs.get(id) ?? [])] }))
    try {
      statuses.push(...(await client.status(batch)))
    } catch (error) {
      report.statusErrors++
      console.error("[interview-redact] status failed", error instanceof Error ? error.message : error)
    }
  }
  const gone: GoneMap = goneFrom(statuses)
  report.goneInterviews = gone.size
  if (!gone.size) return report

  const affected = new Set<string>()
  for (const r of rows) if (redactRow(r, gone).changed) affected.add(r.sessionId)

  for (const sessionId of affected) {
    const all: Row[] = await db.operatingAiMessage.findMany({ where: { sessionId }, select: SELECT, orderBy: { seq: "asc" } })
    if (all.some((r) => r.status === "streaming")) {
      report.skippedStreaming++
      continue
    }
    const updates: Array<{ id: string; data: Prisma.OperatingAiMessageUpdateInput }> = []
    for (const r of all) {
      const red = redactRow(r, gone)
      let content = red.content
      let changed = red.changed
      if (r.role === "assistant" && Array.isArray(content)) {
        const s = stripReasoning(content as Array<{ role: string; content: string | Record<string, unknown>[] }>)
        if (s.changed) {
          content = s.turns
          changed = true
        }
      }
      if (!changed) continue
      updates.push({
        id: r.id,
        data: {
          content: content as Prisma.InputJsonValue,
          text: red.text,
          citations: red.citations as Prisma.InputJsonValue,
          sentRefs: red.sentRefs as Prisma.InputJsonValue,
          proposals: red.proposals as Prisma.InputJsonValue,
        },
      })
    }
    if (!updates.length) continue
    const session = await db.operatingAiSession.findUnique({ where: { id: sessionId }, select: { workspaceId: true } })
    const done = await db.$transaction(async (tx) => {
      // 寫之前再確認一次：剛好有人送出新的一則，這個對話留到下一輪排程
      if (await tx.operatingAiMessage.count({ where: { sessionId, status: "streaming" } })) return false
      for (const u of updates) await tx.operatingAiMessage.update({ where: { id: u.id }, data: u.data })
      if (session) {
        await tx.operatingCommandLog.create({
          data: {
            workspaceId: session.workspaceId,
            clientRefHash: createHash("sha256").update(randomUUID()).digest("hex"),
            actorProfileId: null,
            actorKey: "system",
            op: "update",
            entity: "AI 對話",
            label: "對話 " + sessionId.slice(0, 8),
            // 只記數量，不記是哪位受訪者、哪一段
            detail: `訪談撤回同步：${updates.length} 則訊息移除已撤回的訪談內容，對話的推理區塊一併移除`,
            collections: ["aiMessages"],
            changeCount: updates.length,
            riskLevel: "low",
          },
        })
      }
      return true
    })
    if (!done) {
      report.skippedStreaming++
      continue
    }
    report.rowsChanged += updates.length
    report.sessions++
  }
  return report
}
