/**
 * 我的 LINE 與推播（新版介面 S-09；PLN-077 Owner #48）。純函式：不碰資料庫、不碰 LINE，給排程與檢查共用。
 *
 * #48：每日摘要、收工摘要、回覆快到期、逾期、@我 的 LINE 私訊比照提醒（#1）：
 *   1. 只推本人：收件人只從「已連結 LINE、沒封鎖官方帳號的那個人自己」產生，沒有群組。
 *   2. 和提醒共用每日上限（operating-reminder-plan 的 dailyCap）。
 *   3. 全部預設關閉：沒有 PERSONAL_OS_REMINDER_LINE_PUSH=on 時一則都不排（排程連 LINE 用戶端都不建立）；
 *      環境開了，這五種仍要本人在「要私訊我的事」逐種打開。
 * 「提醒」這一種沿用第 16 輪的行為：環境開了就推，本人可以在同一張表關掉（Owner #1「可一鍵關」）。
 *
 * 逾期的判定與工作台 replies.source.js 的 rqState 同一套：一次性／決策的詢問 24 小時沒有第一則回覆＝逾期，
 * 16 小時起＝快到期；只是讓你看到的 @（notice）、持續討論、承諾不計時。向公司（全員）的詢問算「問我的」。
 */

import type { ReminderPushConfig } from "@/lib/services/operating-reminder-plan"

export const LINE_PUSH_SETTING_KEY = "line.push"
export const LINE_PUSH_KINDS = ["remind", "dueSoon", "late", "daily", "close", "mention"] as const
export type LinePushKind = (typeof LINE_PUSH_KINDS)[number]

export type LinePushPrefs = {
  kinds: Record<LinePushKind, boolean>
  /** 每日摘要幾點送（台北時間 HH:MM） */
  dailyAt: string
  /** 收工摘要幾點檢查（台北時間 HH:MM） */
  closeAt: string
  /** 週末不送摘要（每日摘要、收工摘要） */
  skipWeekend: boolean
}

export const DEFAULT_LINE_PUSH_PREFS: LinePushPrefs = {
  kinds: { remind: true, dueSoon: false, late: false, daily: false, close: false, mention: false },
  dailyAt: "09:00",
  closeAt: "18:00",
  skipWeekend: true,
}

const HM = /^([01]\d|2[0-3]):([0-5]\d)$/

/**
 * 存在個人設定 `line.push` 的一行字：`on=remind,daily;daily=09:00;close=18:00;weekend=skip`。
 * 空字串或讀不懂＝預設值。`on=` 列出的才是開的（所以「提醒」也能關）。
 */
export function parseLinePushPrefs(value: unknown): LinePushPrefs {
  const out: LinePushPrefs = { ...DEFAULT_LINE_PUSH_PREFS, kinds: { ...DEFAULT_LINE_PUSH_PREFS.kinds } }
  if (typeof value !== "string" || !value.trim()) return out
  const parts = new Map(
    value.split(";").map((p) => {
      const i = p.indexOf("=")
      return [p.slice(0, i).trim(), p.slice(i + 1).trim()] as const
    }),
  )
  if (parts.has("on")) {
    const on = new Set((parts.get("on") || "").split(",").map((s) => s.trim()))
    for (const k of LINE_PUSH_KINDS) out.kinds[k] = on.has(k)
  }
  const daily = parts.get("daily")
  if (daily && HM.test(daily)) out.dailyAt = daily
  const close = parts.get("close")
  if (close && HM.test(close)) out.closeAt = close
  if (parts.get("weekend") === "send") out.skipWeekend = false
  if (parts.get("weekend") === "skip") out.skipWeekend = true
  return out
}

export function serializeLinePushPrefs(p: LinePushPrefs): string {
  const on = LINE_PUSH_KINDS.filter((k) => p.kinds[k]).join(",")
  return `on=${on};daily=${p.dailyAt};close=${p.closeAt};weekend=${p.skipWeekend ? "skip" : "send"}`
}

/* ── 時間（台北） ─────────────────────────────────────────────────────── */

export function taipeiClock(now: Date): { day: string; minutes: number; weekday: number } {
  const t = new Date(now.getTime() + 8 * 3600e3)
  return { day: t.toISOString().slice(0, 10), minutes: t.getUTCHours() * 60 + t.getUTCMinutes(), weekday: t.getUTCDay() }
}
const toMinutes = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5))
/** 摘要的送出窗口：設定的時間起兩小時內（排程晚到也只送一次，太晚就不送了）。 */
export const DIGEST_WINDOW_MINUTES = 120
/** @我 只推最近這幾小時內的（第一次打開時不會把舊的一口氣推出去）。 */
export const MENTION_WINDOW_HOURS = 6

/* ── 詢問的狀態（與 rqState 同一套） ──────────────────────────────────── */

export const REPLY_HOURS = 24
export const WARN_HOURS = 16
export const REPING_HOURS = 4
const UNTIMED = new Set(["notice", "discuss", "promise"])

export type PushRequest = {
  ref: string
  from: string
  to: string
  kind: string
  text: string
  sentAt: number
  firstReplyAt?: number | null
  resolvedAt?: number | null
  seenAt?: number | null
}

export const requestPending = (r: PushRequest) => !UNTIMED.has(r.kind) && !r.firstReplyAt && !r.resolvedAt && r.sentAt > 0
/** 我要回的：問我，或問公司（全員）而不是我自己問的。 */
export const requestForMe = (r: PushRequest, who: string) => r.to === who || (r.to === "*" && r.from !== who)
export const requestHours = (r: PushRequest, now: number) => (now - r.sentAt) / 3600e3

/**
 * 逾期未回（S-13 細條與 LINE「逾期未回」共用）：我要回的、或我問了對方沒回的，滿 24 小時。
 * 一次一則的順序：要我回的在前（別人在等我），再來是等對方的；同一種裡等最久的在前。
 */
export function overdueFor(requests: PushRequest[], who: string, now: number): PushRequest[] {
  return requests
    .filter((r) => requestPending(r) && requestHours(r, now) >= REPLY_HOURS && (requestForMe(r, who) || r.from === who))
    .sort((a, b) => Number(requestForMe(b, who)) - Number(requestForMe(a, who)) || a.sentAt - b.sentAt)
}

export type PushReminderRow = { targetKey: string; status: string; remindAt: number | null; seenAt?: number | null }

/** 每日摘要的四個數字（也是 S-13 徽章的四個分項）。 */
export function digestCounts(requests: PushRequest[], reminders: PushReminderRow[], who: string, now: Date) {
  const ms = now.getTime()
  const day = taipeiClock(now).day
  const pending = requests.filter(requestPending)
  const late = overdueFor(requests, who, ms).length
  const waitMe = pending.filter((r) => requestForMe(r, who) && requestHours(r, ms) < REPLY_HOURS).length
  const waitThem = pending.filter((r) => r.from === who && !requestForMe(r, who) && requestHours(r, ms) < REPLY_HOURS).length
  const remindToday = reminders.filter(
    // 還沒送出的，以及已送出但本人還沒打開、還沒按完成的（與工作台 sigBadge 同一條）
    (r) =>
      r.targetKey === who &&
      r.remindAt != null &&
      taipeiClock(new Date(r.remindAt)).day === day &&
      (r.status === "pending" || r.status === "scheduled" || r.status === "sending" || ((r.status === "sent" || r.status === "failed") && !r.seenAt)),
  ).length
  return { waitMe, late, waitThem, remindToday }
}

/* ── 排程：這一次要推哪幾則 ─────────────────────────────────────────── */

export type PushPerson = { actor: string; lineUserId: string; pushEnabled: boolean; prefs: LinePushPrefs }
export type PersonalPush = { actor: string; lineUserId: string; kind: Exclude<LinePushKind, "remind">; ref: string; text: string }
export type PersonalPushSkip = { actor: string; kind: string; ref: string; reason: string }

const clip = (s: string, n = 60) => (s.length > n ? s.slice(0, n - 1) + "…" : s)
const md = (day: string) => `${Number(day.slice(5, 7))}/${day.slice(8, 10)}`

export function planPersonalPushes(input: {
  now: Date
  config: ReminderPushConfig
  people: PushPerson[]
  requests: PushRequest[]
  reminders: PushReminderRow[]
  /** 今天已經收工的人（日誌的收工紀錄） */
  closedToday: Set<string>
  /** 已經推過的：`actor|kind|ref` */
  already: Set<string>
  /** 今天已經推了幾則（提醒＋這裡的，共用每日上限） */
  sentToday: Map<string, number>
  names: Map<string, string>
}): { pushes: PersonalPush[]; skipped: PersonalPushSkip[] } {
  const pushes: PersonalPush[] = []
  const skipped: PersonalPushSkip[] = []
  // 預設關閉：環境沒開就什麼都不排。
  if (!input.config.enabled) return { pushes, skipped }
  const ms = input.now.getTime()
  const clock = taipeiClock(input.now)
  const weekend = clock.weekday === 0 || clock.weekday === 6
  const name = (k: string) => (k === "*" ? "公司" : input.names.get(k) ?? k)
  const used = new Map(input.sentToday)

  for (const p of input.people) {
    const k = p.prefs.kinds
    if (!(k.daily || k.close || k.dueSoon || k.late || k.mention)) continue
    if (!p.pushEnabled) {
      skipped.push({ actor: p.actor, kind: "*", ref: "", reason: "封鎖官方帳號，送不到" })
      continue
    }
    const wanted: Array<Omit<PersonalPush, "actor" | "lineUserId">> = []
    if (k.late) {
      for (const r of overdueFor(input.requests, p.actor, ms)) {
        const h = Math.floor(requestHours(r, ms))
        const slot = Math.floor((requestHours(r, ms) - REPLY_HOURS) / REPING_HOURS)
        const text = requestForMe(r, p.actor)
          ? `逾期未回\n${name(r.from)} 問「${clip(r.text)}」已超過 ${h} 小時`
          : `對方逾期\n你問 ${name(r.to)}「${clip(r.text)}」已超過 ${h} 小時沒回`
        wanted.push({ kind: "late", ref: `${r.ref}:${slot}`, text })
      }
    }
    if (k.dueSoon) {
      for (const r of input.requests) {
        const h = requestHours(r, ms)
        if (!requestPending(r) || !requestForMe(r, p.actor) || h < WARN_HOURS || h >= REPLY_HOURS) continue
        wanted.push({ kind: "dueSoon", ref: r.ref, text: `回覆快到期\n${name(r.from)} 問「${clip(r.text)}」剩 ${Math.max(1, Math.ceil(REPLY_HOURS - h))} 小時` })
      }
    }
    if (k.mention) {
      for (const r of input.requests) {
        if (r.kind !== "notice" || r.to !== p.actor || r.seenAt || r.sentAt <= 0 || ms - r.sentAt > MENTION_WINDOW_HOURS * 3600e3) continue
        wanted.push({ kind: "mention", ref: r.ref, text: `有人 @ 你\n${name(r.from)}：「${clip(r.text)}」` })
      }
    }
    const inWindow = (hm: string) => clock.minutes >= toMinutes(hm) && clock.minutes < toMinutes(hm) + DIGEST_WINDOW_MINUTES
    const digestDay = !(weekend && p.prefs.skipWeekend)
    if (k.daily && digestDay && inWindow(p.prefs.dailyAt)) {
      const c = digestCounts(input.requests, input.reminders, p.actor, input.now)
      wanted.push({ kind: "daily", ref: clock.day, text: `每日摘要 · ${md(clock.day)}\n等你回 ${c.waitMe} · 逾期 ${c.late} · 今天提醒 ${c.remindToday}` })
    }
    if (k.close && digestDay && inWindow(p.prefs.closeAt) && !input.closedToday.has(p.actor)) {
      const c = digestCounts(input.requests, input.reminders, p.actor, input.now)
      wanted.push({ kind: "close", ref: clock.day, text: `收工摘要 · 還沒收工\n逾期 ${c.late} · 等你回 ${c.waitMe} · 等對方 ${c.waitThem}` })
    }
    for (const w of wanted) {
      if (input.already.has(`${p.actor}|${w.kind}|${w.ref}`)) continue
      const n = used.get(p.actor) ?? 0
      if (n >= input.config.dailyCap) {
        skipped.push({ actor: p.actor, kind: w.kind, ref: w.ref, reason: `今天的 LINE 私訊已達 ${input.config.dailyCap} 則` })
        continue
      }
      used.set(p.actor, n + 1)
      pushes.push({ actor: p.actor, lineUserId: p.lineUserId, ...w })
    }
  }
  return { pushes, skipped }
}
