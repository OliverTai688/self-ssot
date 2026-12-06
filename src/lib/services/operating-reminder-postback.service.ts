import "server-only"

import { db } from "@/lib/db"
import { parseReminderPostback, reminderPostbackPatch } from "@/lib/services/operating-reminder-plan"

/**
 * LINE 私訊上的「完成了」「1 小時後再提醒」（S-04-b）。由 LINE webhook 收件匣呼叫。
 * 只認已連結的那個 LINE 帳號，而且只改「提醒他本人」的那一筆；別人的提醒一律不動。
 */
export async function handleReminderPostback(lineUserId: string, data: unknown, now = new Date()): Promise<string> {
  const pb = parseReminderPostback(data)
  if (!pb) return "postback_ignored"
  const identity = await db.lineIdentity.findFirst({ where: { lineUserId, status: "linked" }, select: { workspaceId: true, actorKey: true } })
  if (!identity) return "postback_unlinked"
  const row = await db.operatingReminder.findFirst({ where: { workspaceId: identity.workspaceId, workbenchRef: pb.ref } })
  if (!row || row.targetKey !== identity.actorKey) return "postback_not_yours"
  const patch = reminderPostbackPatch(row, pb.action, now)
  if (!patch) return "postback_closed"
  await db.operatingReminder.update({ where: { id: row.id }, data: patch })
  return pb.action === "done" ? "reminder_done" : "reminder_snoozed"
}
