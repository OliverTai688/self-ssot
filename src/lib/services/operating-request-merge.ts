/**
 * 請求（`operating_requests`）那一列的合併規則。
 *
 * 一筆請求是雙方共用的一列：問的人、答的人，以及同一個人的另一台裝置，都會把整列寫回來。
 * 前端送的是「我這一頁手上的那一份」，不是「我改了哪幾個欄位」，所以只要有一個分頁拿著
 * 舊副本寫了一次，整列覆蓋就會把別人已經存進去的回覆蓋掉 —— firstReplyAt 跟著變回 null，
 * 過了 24 小時又變成逾期。2026-10-21 回報的「回覆會消失，隔天又跳出還沒回覆」就是這樣來的。
 *
 * 所以這裡不覆蓋，而是合併，而且每個欄位只往「有發生過」的方向走：
 *
 * - replies：兩邊的聯集（以 `作者@時刻` 認同一則），照時間排。唯一會讓一則回覆消失的是
 *   明確撤回 —— 撤回時前端在 `withdrawn` 記下那一則；撤回標記也是聯集，舊副本復活不了它。
 * - firstReplyAt：合併後答的人最早那一則回覆（含「收到，晚點處理」、決策選項）的時刻；
 *   沒有回覆但已結案就用記下來的值；一則都不剩且未結案，才回到待回覆（撤回唯一一則回覆）。
 * - seenAt：取較早的（讀過就是讀過）。
 * - choice／resolvedAt／deferReason／deferredAt：一旦有值就保留。畫面上沒有「改決定」
 *   「取消結案」「取消延後」這些操作，所以既有值被清掉只可能是舊副本。
 * - nudges：聯集（以時刻認同一筆）。
 * - pinged：每個瀏覽器自己的提醒紀錄，不是共用資料；前端已不再寫它，這裡原樣保留舊值。
 *
 * 詢問與回覆總表（PLN-077 · S-01～S-03）加的幾件事：
 * - 向公司（to === '*'）：除了發問的人以外，任何人回覆都算回覆。
 * - 站內備註（reply.note === true）不算回覆：LINE 群的提問要在 LINE 回，網站只留備註（Owner #6）。
 * - LINE 來的列（origin.kind === 'line'）：問的人在群組外，誰在網站上記下「已在 LINE 回覆」都算。
 * - origin（LINE 原話與前後文）只在建立時寫一次，之後原樣保留：遮蔽過的副本寫回來也蓋不掉。
 * - conclusion（持續討論的結論，Owner #2）一旦有值就保留，與 resolvedAt 同一條規則。
 * - due（承諾的期限）、projectId（歸到哪個專案）以最新一份為準。
 */

export type RequestReply = {
  w?: unknown
  at?: unknown
  [key: string]: unknown
}

export type RequestPayload = {
  options: unknown[]
  replies: RequestReply[]
  nudges: Record<string, unknown>[]
  pinged: Record<string, unknown>
  via: unknown
  seenAt: number | null
  firstReplyAt: number | null
  resolvedAt: number | null
  choice: unknown
  deferReason: unknown
  deferredAt: number | null
  withdrawn: string[]
  origin?: RequestOrigin
  conclusion?: RequestConclusion
  due?: string
  projectId?: string
}

export type RequestOrigin = {
  kind: 'line'
  group: string
  speaker: string
  speakerKey: string
  toName: string
  quote: string
  at: string
  context: Array<{ who: string; text: string; at: string; hit: boolean }>
  conf: string
  hint: string
}

export type RequestConclusion = { text: string; by: string; at: number; next?: string }

const clip = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : typeof v === 'number' ? String(v).slice(0, max) : '')

/** LINE 原話與前後文。形狀不對就當沒有（不存半套）。 */
export function sanitizeOrigin(v: unknown): RequestOrigin | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (o.kind !== 'line') return null
  return {
    kind: 'line',
    group: clip(o.group, 120),
    speaker: clip(o.speaker, 60),
    speakerKey: clip(o.speakerKey, 40),
    toName: clip(o.toName, 60),
    quote: clip(o.quote, 2000),
    at: clip(o.at, 20),
    context: arr<Record<string, unknown>>(o.context)
      .slice(0, 5)
      .filter((m) => m && typeof m === 'object')
      .map((m) => ({ who: clip(m.who, 60), text: clip(m.text, 2000), at: clip(m.at, 20), hit: m.hit === true })),
    conf: o.conf === 'high' ? 'high' : 'mid',
    hint: clip(o.hint, 200),
  }
}

/** 持續討論的結論：人按「確認結論並結案」才寫入（AI 摘要只是草稿，不會到這裡）。 */
export function sanitizeConclusion(v: unknown): RequestConclusion | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const text = clip(o.text, 2000).trim()
  const at = num(o.at)
  if (!text || !at) return null
  const next = clip(o.next, 500).trim()
  return { text, by: clip(o.by, 40), at, ...(next ? { next } : {}) }
}
const DAY = /^\d{4}-\d{2}-\d{2}$/

type Loose = Record<string, unknown> | null | undefined

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
  return Number.isFinite(n) && n > 0 ? n : null
}
const arr = <T = unknown>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])
const has = (v: unknown) => v !== null && v !== undefined && v !== ''
const earliest = (...values: unknown[]): number | null => {
  const list = values.map(num).filter((v): v is number => v !== null)
  return list.length ? Math.min(...list) : null
}

/** 一則回覆的身分：誰、在哪一刻。前端撤回時記的就是這個字串。 */
export function replyKey(reply: RequestReply): string {
  return `${String(reply?.w ?? '')}@${String(reply?.at ?? '')}`
}

/** 回覆上的 LINE 原話：只收短字串，沒有原話就不算。 */
function sanitizeLineOrigin(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const o = value as Record<string, unknown>
  const s = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '')
  const quote = s(o.quote, 2000)
  if (!quote) return undefined
  return { group: s(o.group, 120), speaker: s(o.speaker, 80), speakerKey: s(o.speakerKey, 40), quote, at: s(o.at, 40) }
}

export function mergeRequestPayload(
  existing: Loose,
  incoming: Loose,
  people: { from: string | null | undefined; to: string | null | undefined },
): RequestPayload {
  const prev = (existing ?? {}) as Record<string, unknown>
  const next = (incoming ?? {}) as Record<string, unknown>

  const withdrawn = [...new Set([...arr<string>(prev.withdrawn), ...arr<string>(next.withdrawn)].map(String))]
  const gone = new Set(withdrawn)

  const byKey = new Map<string, RequestReply>()
  const prevKeys = new Set(arr<RequestReply>(prev.replies).filter((r) => r && typeof r === 'object').map(replyKey))
  // 新的一份後放，同一則以新的內容為準（例如引用物件後補上去的 refs）。
  // 例外是 LINE 原話（lineOrigin，Owner #4）：只在那一則第一次寫進來時收；之後送來的副本（可能是遮蔽過的）
  // 一律沿用資料庫裡那一份，舊的回覆也不能事後補上原話。
  for (const [i, reply] of [...arr<RequestReply>(prev.replies), ...arr<RequestReply>(next.replies)].entries()) {
    if (!reply || typeof reply !== 'object') continue
    const key = replyKey(reply)
    if (gone.has(key)) continue
    const fromPrev = i < arr(prev.replies).length
    const kept = byKey.get(key) as (RequestReply & { lineOrigin?: unknown }) | undefined
    const { lineOrigin: incomingOrigin, ...rest } = reply as RequestReply & { lineOrigin?: unknown }
    const lineOrigin = fromPrev ? sanitizeLineOrigin(incomingOrigin) : prevKeys.has(key) ? kept?.lineOrigin : sanitizeLineOrigin(incomingOrigin)
    byKey.set(key, (lineOrigin ? { ...rest, lineOrigin } : rest) as RequestReply)
  }
  const replies = [...byKey.values()].sort((a, b) => (num(a.at) ?? 0) - (num(b.at) ?? 0))

  const nudgeByAt = new Map<string, Record<string, unknown>>()
  for (const nudge of [...arr<Record<string, unknown>>(prev.nudges), ...arr<Record<string, unknown>>(next.nudges)]) {
    if (!nudge || typeof nudge !== 'object') continue
    nudgeByAt.set(String(nudge.at ?? JSON.stringify(nudge)), nudge)
  }
  const nudges = [...nudgeByAt.values()].sort((a, b) => (num(a.at) ?? 0) - (num(b.at) ?? 0))

  const resolvedAt = earliest(prev.resolvedAt, next.resolvedAt)
  const to = people.to ?? ''
  const from = people.from ?? ''
  const origin = sanitizeOrigin(prev.origin) ?? sanitizeOrigin(next.origin)
  const fromLine = origin?.kind === 'line'
  // 站內備註不算回覆；向公司的提問誰答都算（發問的人自己除外）；LINE 來的列誰記下「已在 LINE 回覆」都算。
  const answered = replies.filter((r) => {
    if (r.note === true) return false
    const w = String(r.w ?? '')
    if (fromLine) return true
    return to === '*' ? w !== '' && w !== from : w === to
  })
  // 有答的人的回覆，就以「最早那一則」為準 —— 那就是 firstReplyAt 的定義，也不會被撤回過的
  // 那一則的舊時刻帶偏。沒有回覆但已結案（答的人直接按「標記已解決」）才用記下來的值。
  const firstReplyAt = answered.length
    ? earliest(...answered.map((r) => r.at)) ?? earliest(prev.firstReplyAt, next.firstReplyAt)
    : resolvedAt
      ? earliest(prev.firstReplyAt, next.firstReplyAt) ?? resolvedAt
      : null

  const nextOptions = arr(next.options)
  const conclusion = sanitizeConclusion(prev.conclusion) ?? sanitizeConclusion(next.conclusion)
  const due = typeof next.due === 'string' && DAY.test(next.due) ? next.due : typeof prev.due === 'string' && DAY.test(prev.due) ? prev.due : ''
  const projectId = clip(has(next.projectId) ? next.projectId : prev.projectId, 80)
  return {
    ...(origin ? { origin } : {}),
    ...(conclusion ? { conclusion } : {}),
    ...(due ? { due } : {}),
    ...(projectId ? { projectId } : {}),
    options: nextOptions.length ? nextOptions : arr(prev.options),
    replies,
    nudges,
    pinged: (prev.pinged && typeof prev.pinged === 'object' ? prev.pinged : next.pinged && typeof next.pinged === 'object' ? next.pinged : {}) as Record<string, unknown>,
    via: has(next.via) ? next.via : has(prev.via) ? prev.via : null,
    seenAt: earliest(prev.seenAt, next.seenAt),
    firstReplyAt,
    resolvedAt,
    choice: has(prev.choice) ? prev.choice : has(next.choice) ? next.choice : null,
    deferReason: has(prev.deferReason) ? prev.deferReason : has(next.deferReason) ? next.deferReason : null,
    deferredAt: earliest(prev.deferredAt, next.deferredAt),
    withdrawn,
  }
}
