/**
 * 提醒的送出計畫（新版介面 S-04）。純函式：不碰資料庫、不碰 LINE，給排程與檢查共用。
 *
 * 三條規則（PLN-077 LOOP「LINE 主動推送做好但預設關閉」）：
 *   1. 預設關閉：沒有 PERSONAL_OS_REMINDER_LINE_PUSH=on 就一律改站內通知，不會呼叫 LINE。
 *   2. 只推本人：收件人只從「已連結 LINE 的那個人自己」產生；提醒不會推進任何群組。
 *   3. 每日上限：同一個人一天最多 N 則 LINE 私訊（預設 5），超過的當天改站內。
 * 沒連結的人走站內（正常，不算失敗）；封鎖官方帳號的人「送不到」，改站內並標出來。
 */

export type ReminderPushConfig = { enabled: boolean; dailyCap: number }

export function reminderPushConfig(env: Record<string, string | undefined> = process.env): ReminderPushConfig {
  const cap = Math.round(Number(env.PERSONAL_OS_REMINDER_DAILY_CAP))
  return {
    enabled: env.PERSONAL_OS_REMINDER_LINE_PUSH === "on",
    dailyCap: Number.isFinite(cap) && cap > 0 ? Math.min(cap, 50) : 5,
  }
}

/** 每日上限的「今天」：台北日期（伺服器在 UTC 也一樣在台北 00:00 換日）。 */
export function reminderPushDay(now: Date): string {
  return new Date(now.getTime() + 8 * 3600e3).toISOString().slice(0, 10)
}

export type DueReminder = { id: string; targetKey: string; status: string; remindAt: Date | null }
export type PushRecipient = { lineUserId: string; pushEnabled: boolean }
export type ReminderDelivery = {
  id: string
  targetKey: string
  /** line＝呼叫 LINE 私訊本人；site＝站內通知 */
  via: "line" | "site"
  /** sent＝已送出（含站內）；failed＝送不到（封鎖官方帳號），已改站內 */
  status: "sent" | "failed"
  reason: string
}

export function isReminderDue(row: DueReminder, now: Date): boolean {
  return row.status === "scheduled" && !!row.remindAt && row.remindAt.getTime() <= now.getTime()
}

export function planReminderDispatch(
  rows: DueReminder[],
  options: { config: ReminderPushConfig; recipients: Map<string, PushRecipient>; sentToday: Map<string, number>; now: Date },
): ReminderDelivery[] {
  const used = new Map(options.sentToday)
  const out: ReminderDelivery[] = []
  for (const row of rows) {
    if (!isReminderDue(row, options.now)) continue
    const base = { id: row.id, targetKey: row.targetKey }
    if (!options.config.enabled) {
      out.push({ ...base, via: "site", status: "sent", reason: "LINE 推送未開啟，改站內通知" })
      continue
    }
    const to = options.recipients.get(row.targetKey)
    if (!to) {
      out.push({ ...base, via: "site", status: "sent", reason: "沒有連結 LINE，改站內通知" })
      continue
    }
    if (!to.pushEnabled) {
      out.push({ ...base, via: "site", status: "failed", reason: "封鎖官方帳號，改站內通知" })
      continue
    }
    const n = used.get(row.targetKey) ?? 0
    if (n >= options.config.dailyCap) {
      out.push({ ...base, via: "site", status: "sent", reason: `今天的 LINE 私訊已達 ${options.config.dailyCap} 則，改站內通知` })
      continue
    }
    used.set(row.targetKey, n + 1)
    out.push({ ...base, via: "line", status: "sent", reason: "" })
  }
  return out
}

/** LINE 私訊的內容：只有提醒本身與來源說明，沒有網址參數、沒有別人的資料。 */
export function reminderPushText(row: { text: string; setByKey: string; targetKey: string; sourceLabel: string | null }, setByName: string): string {
  const head = row.setByKey === row.targetKey ? "提醒" : `提醒 · ${setByName} 幫你設的`
  return [head, row.text.slice(0, 200), row.sourceLabel ? `來自：${row.sourceLabel}` : ""].filter(Boolean).join("\n")
}

/* ── LINE 私訊按鈕回寫（S-04-b） ───────────────────────────────────────────
   私訊上的按鈕送回 postback：data＝`rmd:<提醒 id>:done|snooze`。只改那一筆提醒、只給被提醒的本人；
   「完成了」不會自動完成連到的任務。「打開網站」是網址按鈕，不回寫。 */
export type ReminderPostback = { ref: string; action: "done" | "snooze" }
export function parseReminderPostback(data: unknown): ReminderPostback | null {
  if (typeof data !== "string") return null
  const m = data.match(/^rmd:([A-Za-z0-9_|:.-]{1,120}):(done|snooze)$/)
  return m ? { ref: m[1], action: m[2] as ReminderPostback["action"] } : null
}
export function reminderPostbackPatch(
  row: { status: string; remindAt: Date | null; snoozed: number },
  action: ReminderPostback["action"],
  now: Date,
): { status: string; remindAt?: Date; snoozed?: number; deliveredAt?: null; deliveredVia?: null; failReason?: null } | null {
  if (row.status === "cancelled" || row.status === "done") return null
  if (action === "done") return { status: "done" }
  const base = Math.max(now.getTime(), row.remindAt ? row.remindAt.getTime() : 0)
  return { status: "scheduled", remindAt: new Date(base + 3600e3), snoozed: row.snoozed + 1, deliveredAt: null, deliveredVia: null, failReason: null }
}
