import "server-only"

import { seatDisplayNames } from "@/lib/auth/yuanzhan-actor"
import { db } from "@/lib/db"
import { createLineApi, readLineConfig, type LineApi } from "@/lib/line/line-api"
import { listPushRecipients } from "@/lib/services/line-identity.service"
import { linePushesToday, loadLinePushPeople } from "@/lib/services/line-personal-push.service"
import { DEFAULT_ORG_KEY } from "@/lib/services/operating-settings.service"
import { planReminderDispatch, reminderPushConfig, reminderPushDay, reminderPushText, type PushRecipient, type ReminderPushConfig } from "@/lib/services/operating-reminder-plan"

/**
 * 到時間的提醒（S-04）：依 operating-reminder-plan 的規則送出，結果寫回那一列。
 * LINE 私訊預設關閉（PERSONAL_OS_REMINDER_LINE_PUSH=on 才會建立 LINE 用戶端）；
 * 測試一律傳入假的 api，不會真的呼叫 LINE。
 */
export async function dispatchDueReminders(options: { api?: LineApi; now?: Date; config?: ReminderPushConfig; limit?: number } = {}) {
  const now = options.now ?? new Date()
  const config = options.config ?? reminderPushConfig()
  const workspace = await db.workspace.findUnique({ where: { slug: DEFAULT_ORG_KEY }, select: { id: true } })
  if (!workspace) return { checked: 0, line: 0, site: 0, failed: 0 }
  const due = await db.operatingReminder.findMany({
    where: { workspaceId: workspace.id, status: "scheduled", remindAt: { lte: now } },
    orderBy: { remindAt: "asc" },
    take: Math.min(options.limit ?? 100, 500),
  })
  if (!due.length) return { checked: 0, line: 0, site: 0, failed: 0 }

  // 關閉時連 LINE 名單都不讀：預設路徑上沒有任何一步會碰 LINE。
  const lineConfig = config.enabled ? readLineConfig() : null
  const api = config.enabled ? (options.api ?? (lineConfig ? createLineApi(lineConfig.accessToken) : null)) : null
  const recipients = new Map<string, PushRecipient>()
  if (api) {
    // 本人在「要私訊我的事」把「提醒」關掉的（S-09），提醒照樣到時間、改站內通知。
    const off = new Set((await loadLinePushPeople(workspace.id)).filter((p) => !p.prefs.kinds.remind).map((p) => p.actor))
    for (const r of await listPushRecipients({ includeBlocked: true })) if (!off.has(r.actorKey)) recipients.set(r.actorKey, { lineUserId: r.lineUserId, pushEnabled: r.pushEnabled })
  }
  // 每日上限：用台北日期，計數記在 linePushDay／linePushes（延後、改時間都不會清掉）；
  // 每日摘要、收工摘要、快到期、逾期、@我（S-09）也算在同一個上限裡（PLN-077 #48）。
  const day = reminderPushDay(now)
  const sentToday = await linePushesToday(workspace.id, day)

  const plan = planReminderDispatch(
    due.map((r) => ({ id: r.id, targetKey: r.targetKey, status: r.status, remindAt: r.remindAt })),
    { config: { ...config, enabled: !!api }, recipients, sentToday, now },
  )
  // 席位的顯示名（與工作台 DB.people 相同）；對不到就用席位字串。
  const names = seatDisplayNames()
  const counts = { checked: due.length, line: 0, site: 0, failed: 0 }
  for (const step of plan) {
    const row = due.find((r) => r.id === step.id)
    if (!row) continue
    // 先搶到這一列（scheduled → sending）才送：兩個排程同時跑也不會重送。
    const claim = await db.operatingReminder.updateMany({ where: { id: row.id, status: "scheduled" }, data: { status: "sending" } })
    if (claim.count !== 1) continue
    let { via, status, reason } = step
    if (via === "line" && api) {
      const to = recipients.get(row.targetKey)
      const text = reminderPushText(row, names.get(row.setByKey) ?? row.setByKey)
      // 打開網站：開到 訊號 › 提醒（沒設站址就不放這顆按鈕）。網址不帶任何個人資料。
      const site = process.env.PERSONAL_OS_PUBLIC_URL ? process.env.PERSONAL_OS_PUBLIC_URL.replace(/\/$/, "") + "/company/operating" : null
      const ok = !!to && (api.pushReminder ? await api.pushReminder(to.lineUserId, text, row.workbenchRef, site) : await api.pushText(to.lineUserId, text))
      if (!ok) [via, status, reason] = ["site", "failed", "LINE 沒有收下，改站內通知"]
    }
    counts[via]++
    if (status === "failed") counts.failed++
    const pushed = via === "line" ? { linePushDay: day, linePushes: row.linePushDay === day ? row.linePushes + 1 : 1 } : {}
    await db.operatingReminder.updateMany({ where: { id: row.id, status: "sending" }, data: { status, deliveredAt: now, deliveredVia: via, failReason: reason || null, ...pushed } })
  }
  return counts
}
