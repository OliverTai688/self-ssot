import "server-only"

import { seatDisplayNames } from "@/lib/auth/yuanzhan-actor"
import { db } from "@/lib/db"
import { createLineApi, readLineConfig, type LineApi } from "@/lib/line/line-api"
import {
  LINE_PUSH_SETTING_KEY,
  parseLinePushPrefs,
  planPersonalPushes,
  taipeiClock,
  type LinePushPrefs,
  type PushRequest,
} from "@/lib/services/line-personal-push-plan"
import { reminderPushConfig, type ReminderPushConfig } from "@/lib/services/operating-reminder-plan"
import { DEFAULT_ORG_KEY } from "@/lib/services/operating-settings.service"

/**
 * 個人 LINE 私訊（S-09；PLN-077 #48）：每日摘要、收工摘要、回覆快到期、逾期、@我。
 * 由 /api/cron/reminders 在送完提醒之後呼叫，同一個 CRON_SECRET 守門。
 *
 * 預設關閉：沒設 PERSONAL_OS_REMINDER_LINE_PUSH=on 就直接回傳，連 LINE 用戶端都不建立、連成員名單都不讀。
 * 測試一律傳入假的 api，不會真的呼叫 LINE。
 */

type Person = { actor: string; lineUserId: string; pushEnabled: boolean; prefs: LinePushPrefs }

/** 已連結 LINE 的成員與各自的「要私訊我的事」。沒有個人設定（或對不到 profile）＝預設值。 */
export async function loadLinePushPeople(workspaceId: string): Promise<Person[]> {
  const rows = await db.lineIdentity.findMany({
    where: { workspaceId, status: "linked", lineUserId: { not: null } },
    select: { actorKey: true, lineUserId: true, pushEnabled: true, profileId: true },
  })
  const profileIds = rows.map((r) => r.profileId).filter((id): id is string => !!id)
  const settings = profileIds.length
    ? await db.userSetting.findMany({ where: { profileId: { in: profileIds }, key: LINE_PUSH_SETTING_KEY }, select: { profileId: true, value: true } })
    : []
  const byProfile = new Map(settings.map((s) => [s.profileId, s.value]))
  return rows.map((r) => ({
    actor: r.actorKey,
    lineUserId: r.lineUserId as string,
    pushEnabled: r.pushEnabled,
    prefs: parseLinePushPrefs(r.profileId ? byProfile.get(r.profileId) : undefined),
  }))
}

/** 今天（台北）每個人已經收了幾則 LINE 私訊：提醒的計數＋這裡送出的。 */
export async function linePushesToday(workspaceId: string, day: string): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  for (const g of await db.operatingReminder.groupBy({ by: ["targetKey"], where: { workspaceId, linePushDay: day }, _sum: { linePushes: true } })) {
    out.set(g.targetKey, (out.get(g.targetKey) ?? 0) + (g._sum.linePushes ?? 0))
  }
  for (const g of await db.operatingLinePush.groupBy({ by: ["actorKey"], where: { workspaceId, day, status: "sent" }, _count: { _all: true } })) {
    out.set(g.actorKey, (out.get(g.actorKey) ?? 0) + g._count._all)
  }
  return out
}

/** 這個月（台北）我收了幾則 LINE 私訊（S-09 狀態條「本月收到 N 則」）。只算自己的。 */
export async function myLinePushesThisMonth(workspaceId: string, actorKey: string, now = new Date()): Promise<number> {
  const month = taipeiClock(now).day.slice(0, 7)
  const [rem, mine] = await Promise.all([
    db.operatingReminder.aggregate({ where: { workspaceId, targetKey: actorKey, linePushDay: { startsWith: month } }, _sum: { linePushes: true } }),
    db.operatingLinePush.count({ where: { workspaceId, actorKey, status: "sent", day: { startsWith: month } } }),
  ])
  return (rem._sum.linePushes ?? 0) + mine
}

function asMs(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null
}

export async function dispatchPersonalPushes(options: { api?: LineApi; now?: Date; config?: ReminderPushConfig } = {}) {
  const now = options.now ?? new Date()
  const config = options.config ?? reminderPushConfig()
  const empty = { people: 0, line: 0, failed: 0, skipped: 0 }
  if (!config.enabled) return empty
  const lineConfig = options.api ? null : readLineConfig()
  const api = options.api ?? (lineConfig ? createLineApi(lineConfig.accessToken) : null)
  if (!api) return empty
  const workspace = await db.workspace.findUnique({ where: { slug: DEFAULT_ORG_KEY }, select: { id: true } })
  if (!workspace) return empty
  const workspaceId = workspace.id

  const people = (await loadLinePushPeople(workspaceId)).filter((p) => {
    const k = p.prefs.kinds
    return k.daily || k.close || k.dueSoon || k.late || k.mention
  })
  if (!people.length) return empty

  const clock = taipeiClock(now)
  const actors = people.map((p) => p.actor)
  const since = new Date(now.getTime() - 8 * 864e5)
  const [requestRows, reminderRows, closeRows, pushRows, sentToday] = await Promise.all([
    db.operatingRequest.findMany({ where: { workspaceId, sentAt: { gte: since } } }),
    db.operatingReminder.findMany({ where: { workspaceId, targetKey: { in: actors }, status: { in: ["pending", "scheduled", "sending", "sent", "failed"] }, remindAt: { gte: since } }, select: { targetKey: true, status: true, remindAt: true, seenAt: true } }),
    db.operatingDayLog.findMany({ where: { workspaceId, kind: "close", onDate: new Date(clock.day + "T00:00:00.000Z") }, select: { actorKey: true } }),
    db.operatingLinePush.findMany({ where: { workspaceId, actorKey: { in: actors }, createdAt: { gte: since } }, select: { actorKey: true, kind: true, ref: true } }),
    linePushesToday(workspaceId, clock.day),
  ])
  const requests: PushRequest[] = requestRows.map((row) => {
    const payload = (row.payload ?? {}) as Record<string, unknown>
    return {
      ref: row.workbenchRef ?? row.id,
      from: row.fromKey ?? "",
      to: row.toKey ?? "",
      kind: row.kind,
      text: row.text,
      sentAt: row.sentAt ? row.sentAt.getTime() : 0,
      firstReplyAt: asMs(payload.firstReplyAt),
      resolvedAt: asMs(payload.resolvedAt),
      seenAt: asMs(payload.seenAt),
    }
  })
  const plan = planPersonalPushes({
    now,
    config,
    people,
    requests,
    reminders: reminderRows.map((r) => ({ targetKey: r.targetKey, status: r.status, remindAt: r.remindAt ? r.remindAt.getTime() : null, seenAt: r.seenAt ? r.seenAt.getTime() : null })),
    closedToday: new Set(closeRows.map((r) => r.actorKey ?? "").filter(Boolean)),
    already: new Set(pushRows.map((r) => `${r.actorKey}|${r.kind}|${r.ref}`)),
    sentToday,
    // 席位的顯示名（與工作台 DB.people 相同）；對不到就用席位字串。
    names: seatDisplayNames(),
  })

  const counts = { people: people.length, line: 0, failed: 0, skipped: plan.skipped.length }
  for (const push of plan.pushes) {
    // 先佔位（唯一鍵）再送：兩個排程同時跑也只會送一次。
    const claimed = await db.operatingLinePush
      .create({ data: { workspaceId, actorKey: push.actor, kind: push.kind, ref: push.ref, day: clock.day, status: "sent" } })
      .then(() => true)
      .catch(() => false)
    if (!claimed) continue
    const ok = await api.pushText(push.lineUserId, push.text)
    if (ok) counts.line++
    else {
      counts.failed++
      await db.operatingLinePush.updateMany({ where: { workspaceId, actorKey: push.actor, kind: push.kind, ref: push.ref }, data: { status: "failed" } })
    }
  }
  return counts
}
