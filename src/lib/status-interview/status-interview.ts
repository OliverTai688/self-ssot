/**
 * 實況訪談（RES-048 ITV-1～6 · PLN-077 第 23 輪）—— 不碰資料庫的純函式。
 *
 * Owner 決定（2026-12-06）：
 *   - 每週實況台灣時間週五 09:00 開、週日 09:00 關（48 小時）；可以跳過、不追討。
 *   - 訪談原文一直保留；90 天後只進入封存（不刪），封存後 AI 不再讀那份原文。
 *   - AI 追問每題最多 2 次；送 AI 的只有本人的回答＋本人寫在圓展空間日誌的段落（私人日誌不送）。
 *   - 本人確認／修改／隱藏；負責人只看本人確認過的觀察；其他成員看不到別人的任何一筆。
 *   - 不做個人分數、排名，不從文字推論情緒（RES-048 §6.3）。
 *
 * 來源代號一律用 `sitv:` 開頭：不能出現 `interview:數字`，否則研究訪談的撤回排程（/api/cron/interview-redact）
 * 會把它當成 interview-ai 的場次拿去查。
 */
import type { JournalLine } from "@/lib/ai/journal-ai/corpus"

export const STATUS_INTERVIEW_SETTING_KEY = "ai.statusInterview"
export const ARCHIVE_DAYS = 90
export const MAX_FOLLOWUPS = 2
export const MAX_ANSWER_CHARS = 2000
export const MAX_EDIT_CHARS = 200
export const MAX_OBSERVATIONS = 12
/** WIP 上限 3 只是約定的參考，不擋任何操作（O-03 ③）。 */
export const WIP_REFERENCE = 3
export const SITV_MODEL = "claude-sonnet-5-5"
export const SITV_FOLLOWUP_MAX_TOKENS = 300
export const SITV_CODER_MAX_TOKENS = 1500
export const SITV_REF_PREFIX = "sitv:"
export const TEMPLATE_VERSION = 1
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const TPE = 8 * HOUR
/** 週五 09:00（台灣）＝週五 01:00 UTC；開 48 小時。 */
const OPEN_HOUR_TPE = 9
const WINDOW_HOURS = 48

export type QuestionKey = "done" | "stuck" | "next" | "confidence"
export type Question = { key: QuestionKey; n: number; q: string; hint: string; scale?: boolean }
export const WEEKLY_QUESTIONS: Question[] = [
  { key: "done", n: 1, q: "本週完成了什麼？", hint: "一兩件就好，寫項目名稱" },
  { key: "stuck", n: 2, q: "現在卡在哪？在等誰？", hint: "沒有就寫「沒有」" },
  { key: "next", n: 3, q: "下週要做什麼？", hint: "寫項目名稱" },
  { key: "confidence", n: 4, q: "這週的進度信心（1～5）", hint: "1＝很沒把握，5＝很有把握", scale: true },
]
export const QUESTION_KEYS = WEEKLY_QUESTIONS.map((q) => q.key)

export type Code = "doing" | "blocked" | "waiting" | "todo" | "done" | "next" | "confidence"
export const CODEBOOK: Array<{ code: Code; label: string }> = [
  { code: "doing", label: "正在做" },
  { code: "blocked", label: "卡點" },
  { code: "waiting", label: "等外部" },
  { code: "todo", label: "要補的事" },
  { code: "done", label: "本週完成" },
  { code: "next", label: "下週要做" },
  { code: "confidence", label: "進度信心" },
]
const CODES = new Set<string>(CODEBOOK.map((c) => c.code))

export type Strength = "signal" | "clue" | "talk" | "self"
export type PersonState = "pending" | "confirmed" | "edited" | "hidden"
export type SourceKind = "answer" | "journal" | "task"
export type Quote = { kind: SourceKind; label: string; ref: string; text: string }

/* ------------------------------------------------------------------ */
/* 時間窗                                                              */
/* ------------------------------------------------------------------ */

/** ISO 週（以台灣日期算），例如 2026-W37。 */
export function isoWeek(day: string): string {
  const d = new Date(`${day}T00:00:00Z`)
  const dow = d.getUTCDay() || 7 // 週一＝1 … 週日＝7
  const thursday = new Date(d.getTime() + (4 - dow) * DAY)
  const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1)
  const week = Math.ceil(((thursday.getTime() - yearStart) / DAY + 1) / 7)
  return `${thursday.getUTCFullYear()}-W${String(week).padStart(2, "0")}`
}
export const weekLabel = (week: string) => "W" + Number(week.slice(-2))
export const taipeiDate = (at: Date) => new Date(at.getTime() + TPE).toISOString().slice(0, 10)

export type Window = { week: string; opensAt: Date; closesAt: Date }
export type WindowState = Window & { open: boolean; next: Window; previous: Window }

/** 這個台灣週（週一～週日）的作答窗：週五 09:00 開，48 小時後（週日 09:00）關。 */
export function windowOfWeekContaining(at: Date): Window {
  const local = new Date(at.getTime() + TPE)
  const dow = (local.getUTCDay() + 6) % 7
  const mondayLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - dow * DAY
  const opensAt = new Date(mondayLocal + 4 * DAY + OPEN_HOUR_TPE * HOUR - TPE)
  return { week: isoWeek(new Date(mondayLocal + 4 * DAY).toISOString().slice(0, 10)), opensAt, closesAt: new Date(opensAt.getTime() + WINDOW_HOURS * HOUR) }
}
const shift = (w: Window, days: number): Window => windowOfWeekContaining(new Date(w.opensAt.getTime() + days * DAY))

export function windowState(now: Date): WindowState {
  const cur = windowOfWeekContaining(now)
  const open = now >= cur.opensAt && now < cur.closesAt
  const next = now < cur.opensAt ? cur : shift(cur, 7)
  // 「最近一次」：已經開過的那一窗（這週還沒到週五就是上週那一窗）
  const previous = now >= cur.opensAt ? cur : shift(cur, -7)
  return { ...cur, open, next, previous }
}
/** 畫面上「本週實況 · W37」看的是哪一週：最近一次已經開過的窗。 */
export const displayWeek = (now: Date) => windowState(now).previous.week

export const archiveAfterOf = (createdAt: Date) => new Date(createdAt.getTime() + ARCHIVE_DAYS * DAY)

/* ------------------------------------------------------------------ */
/* 權限（純函式；服務端每一次讀取都經過這裡）                             */
/* ------------------------------------------------------------------ */
export type Viewer = { seat: string; owner: boolean }
const OWNER_VISIBLE: PersonState[] = ["confirmed", "edited"]

/** 本人看自己的全部；負責人只看本人確認或修改過的；其他人一律看不到。 */
export function canSeeObservation(viewer: Viewer, row: { seat: string; personState: string }): boolean {
  if (row.seat === viewer.seat) return true
  return viewer.owner && (OWNER_VISIBLE as string[]).includes(row.personState)
}
/** 原始回答只給本人（負責人看的是本人確認過的觀察裡的原話）。 */
export const canSeeAnswer = (viewer: Viewer, session: { seat: string }) => session.seat === viewer.seat
/** AI 只讀沒有封存的原文。 */
export const aiReadable = (answer: { archivedAt: Date | null }, session: { archivedAt: Date | null }) => !answer.archivedAt && !session.archivedAt

/* ------------------------------------------------------------------ */
/* 強度與交叉比對（ITV-4）                                               */
/* ------------------------------------------------------------------ */
export function strengthOf(code: string, kinds: Iterable<SourceKind>, contradict: boolean): Strength {
  if (code === "confidence") return "self"
  if (contradict) return "talk"
  return new Set(kinds).size >= 2 ? "signal" : "clue"
}

const norm = (s: string) => s.toLowerCase().replace(/[\s·・,，、。.:：;；!！?？「」『』（）()\-—_/]/g, "")

export type TaskRef = { ref: string; title: string; status: string; projectId?: string | null }

/** 觀察對到哪一件工作：工作名稱（去掉空白標點）出現在觀察的項目或原話裡；取最長的那一件。 */
export function matchTask(item: string, quote: string, tasks: TaskRef[]): TaskRef | null {
  const hay = norm(item) + "|" + norm(quote)
  let best: TaskRef | null = null
  for (const t of tasks) {
    const n = norm(t.title)
    if (n.length < 4) continue
    const head = n.slice(0, Math.max(4, Math.min(n.length, 8)))
    if ((hay.includes(n) || hay.includes(head)) && (!best || norm(best.title).length < n.length)) best = t
  }
  return best
}

const ACTIVE = new Set(["Doing", "Review"])
/** 任務狀態和觀察是否一致：進行中／審核中＋說正在做或卡住＝一致；已完成卻說卡住或正在做＝矛盾。 */
export function taskAgreement(code: string, task: TaskRef): "agree" | "contradict" | "none" {
  if (["doing", "blocked", "waiting"].includes(code)) {
    if (ACTIVE.has(task.status)) return "agree"
    if (task.status === "Done") return "contradict"
  }
  if (code === "done" && task.status === "Done") return "agree"
  return "none"
}

/* ------------------------------------------------------------------ */
/* AI 輸出驗證                                                          */
/* ------------------------------------------------------------------ */
export type SourceText = { ref: string; kind: "answer" | "journal"; label: string; text: string }
export type CodedDraft = { code: Code; item: string; value: string; quotes: Quote[]; confidence: number | null }

const clip = (s: unknown, n: number) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, n) : "")

/** 追問：{ ask, question }。問句要短、要是問句；不問就回 null。 */
export function validateFollowup(raw: unknown): string | null {
  const r = (raw && typeof raw === "object" ? raw : {}) as { ask?: unknown; question?: unknown }
  if (r.ask !== true) return null
  const q = clip(r.question, 120)
  if (q.length < 4 || !/[?？]$/.test(q)) return null
  return q
}

/**
 * 編碼結果：{ observations: [{ code, item, value, source, quote, confidence? }] }。
 *   - code 不在 codebook 的丟掉；source 要是這次送出的來源之一（不能編出不存在的來源）；
 *   - 引句要是原文的一段，不是就換成原文開頭（不讓模型改寫本人的話）。
 */
export function validateCoded(raw: unknown, sources: SourceText[]): CodedDraft[] {
  const list = (raw && typeof raw === "object" ? (raw as { observations?: unknown }).observations : null) as unknown[] | null
  if (!Array.isArray(list)) return []
  const byRef = new Map(sources.map((s) => [s.ref, s]))
  const out: CodedDraft[] = []
  for (const x of list) {
    if (!x || typeof x !== "object") continue
    const o = x as Record<string, unknown>
    const code = String(o.code ?? "")
    const src = byRef.get(String(o.source ?? ""))
    if (!CODES.has(code) || !src) continue
    const item = clip(o.item, 60)
    const value = clip(o.value, 120)
    if (!item || !value) continue
    let quote = clip(o.quote, 160)
    if (!quote || !src.text.includes(quote)) quote = clip(src.text, 80)
    const conf = Number(o.confidence)
    out.push({ code: code as Code, item, value, quotes: [{ kind: src.kind, label: src.label, ref: src.ref, text: quote }], confidence: code === "confidence" && conf >= 1 && conf <= 5 ? Math.round(conf) : null })
    if (out.length >= MAX_OBSERVATIONS) break
  }
  return out
}

/* ------------------------------------------------------------------ */
/* 規則版（模型沒接上、額度用完、或檢查腳本）                              */
/* ------------------------------------------------------------------ */
const NONE = /^(沒有|無|沒|none|no)[。.!！]?$/i
const EXTERNAL = /客戶|外部|廠商|簽回|對方|主管機關|政府|供應商/

export function ruleCoded(sources: SourceText[]): CodedDraft[] {
  const out: CodedDraft[] = []
  const q = (s: SourceText, text: string): Quote[] => [{ kind: s.kind, label: s.label, ref: s.ref, text: clip(text, 80) }]
  for (const s of sources) {
    const key = s.ref.split("#")[1]
    if (s.kind === "answer" && key === "confidence") {
      const n = Number((s.text.match(/[1-5]/) || [])[0])
      if (n) out.push({ code: "confidence", item: "本週", value: `進度信心 ${n} / 5`, quotes: q(s, s.text), confidence: n })
      continue
    }
    if (s.kind === "answer" && key === "stuck") {
      if (NONE.test(s.text.trim())) continue
      const [head, ...rest] = s.text.split(/[：:]/)
      const item = clip(rest.length ? head : s.text, 30)
      out.push({ code: EXTERNAL.test(s.text) ? "waiting" : "blocked", item, value: clip(rest.length ? rest.join("：") : s.text, 120), quotes: q(s, s.text), confidence: null })
      continue
    }
    if (s.kind === "answer" && (key === "done" || key === "next")) {
      for (const part of s.text.split(/[、，,\n；;]/).map((p) => p.trim()).filter(Boolean).slice(0, 4)) {
        out.push({ code: key, item: clip(part, 30), value: key === "done" ? "本週完成" : "下週要做", quotes: q(s, part), confidence: null })
      }
      continue
    }
    if (s.kind === "journal") {
      if (/還差|還沒|要補|待補/.test(s.text)) out.push({ code: "todo", item: clip(s.text.split(/[：:，,]/)[0], 30), value: clip(s.text, 120), quotes: q(s, s.text), confidence: null })
      else if (/卡|等/.test(s.text)) out.push({ code: EXTERNAL.test(s.text) ? "waiting" : "blocked", item: clip(s.text.split(/[：:，,]/)[0], 30), value: clip(s.text, 120), quotes: q(s, s.text), confidence: null })
    }
  }
  return out.slice(0, MAX_OBSERVATIONS)
}

/** 規則版追問：只追問「卡在哪」沒寫等誰的一次。 */
export function ruleFollowup(key: QuestionKey, text: string, asked: number): string | null {
  if (asked >= 1 || key !== "stuck" || NONE.test(text.trim())) return null
  return /等|誰/.test(text) ? null : "這件事現在在等誰？"
}

/* ------------------------------------------------------------------ */
/* 交叉比對：把草稿對到工作、補上任務來源、算強度                           */
/* ------------------------------------------------------------------ */
export type ObservationDraft = CodedDraft & { itemRef: string | null; projectId: string | null; strength: Strength }

export function crossCheck(drafts: CodedDraft[], tasks: TaskRef[], answers: SourceText[]): ObservationDraft[] {
  const out: ObservationDraft[] = []
  const merged = new Map<string, ObservationDraft>()
  for (const d of drafts) {
    const t = d.code === "confidence" ? null : matchTask(d.item, d.quotes.map((x) => x.text).join(" "), tasks)
    const agreement = t ? taskAgreement(d.code, t) : "none"
    const quotes = [...d.quotes]
    if (t && agreement !== "none") quotes.push({ kind: "task", label: `任務狀態：${t.status}`, ref: t.ref, text: t.title })
    const kinds = quotes.map((x) => x.kind)
    const key = t ? `${t.ref}|${d.code}` : ""
    const prev = key ? merged.get(key) : null
    if (prev) {
      // 同一件、同一種判斷來自兩個來源（例如訪談＋日誌）：合成一筆，強度往上算
      for (const x of quotes) if (!prev.quotes.some((y) => y.ref === x.ref)) prev.quotes.push(x)
      prev.strength = strengthOf(prev.code, prev.quotes.map((x) => x.kind), agreement === "contradict" || prev.strength === "talk")
      continue
    }
    const o: ObservationDraft = { ...d, quotes, itemRef: t ? t.ref : null, projectId: t?.projectId ?? null, strength: strengthOf(d.code, kinds, agreement === "contradict") }
    out.push(o)
    if (key) merged.set(key, o)
  }
  // ITV-5：本人在回答裡提到、任務也在進行中的 → 「正在做」（兩個來源，訊號）
  for (const t of tasks) {
    const n = norm(t.title)
    if (!ACTIVE.has(t.status) || n.length < 4) continue
    const said = answers.find((a) => a.kind === "answer" && !a.ref.endsWith("#confidence") && (norm(a.text).includes(n) || norm(a.text).includes(n.slice(0, 8))))
    if (!said || out.some((o) => o.itemRef === t.ref && ["doing", "blocked", "waiting"].includes(o.code))) continue
    out.push({
      code: "doing",
      item: clip(t.title, 60),
      value: "本人說正在做，任務也在進行中",
      quotes: [
        { kind: "answer", label: said.label, ref: said.ref, text: clip(said.text, 80) },
        { kind: "task", label: `任務狀態：${t.status}`, ref: t.ref, text: t.title },
      ],
      confidence: null,
      itemRef: t.ref,
      projectId: t.projectId ?? null,
      strength: "signal",
    })
  }
  return out.slice(0, MAX_OBSERVATIONS)
}

/* ------------------------------------------------------------------ */
/* WIP（ITV-5）：本人確認過的「正在做」＋另計「等外部」（卡點另列，不算進 WIP）  */
/* ------------------------------------------------------------------ */
export function wipOf(rows: Array<{ code: string; itemRef: string | null; itemLabel: string; personState: string; confidence: number | null }>) {
  const ok = rows.filter((r) => (OWNER_VISIBLE as string[]).includes(r.personState))
  const ids = (codes: string[]) => new Set(ok.filter((r) => codes.includes(r.code)).map((r) => r.itemRef || r.itemLabel))
  const doing = ids(["doing"])
  const waiting = [...ids(["waiting"])].filter((k) => !doing.has(k))
  const conf = ok.find((r) => r.code === "confidence")?.confidence ?? null
  return { wip: doing.size, waiting: waiting.length, confidence: conf, overReference: doing.size > WIP_REFERENCE }
}

/* ------------------------------------------------------------------ */
/* 送 AI 的來源（只有本人的回答＋本人在圓展空間日誌的段落）                  */
/* ------------------------------------------------------------------ */
export function answerSources(sessionId: string, week: string, answers: Array<{ questionKey: string; text: string; followups: unknown; archivedAt: Date | null }>): SourceText[] {
  const out: SourceText[] = []
  for (const a of answers) {
    if (a.archivedAt) continue
    const q = WEEKLY_QUESTIONS.find((x) => x.key === a.questionKey)
    if (!q) continue
    const fu = (Array.isArray(a.followups) ? a.followups : []) as Array<{ q?: string; a?: string | null }>
    const text = [a.text, ...fu.filter((f) => f.a).map((f) => String(f.a))].join("\n")
    out.push({ ref: `${SITV_REF_PREFIX}${sessionId}#${q.key}`, kind: "answer", label: `實況訪談 ${weekLabel(week)} · 第 ${q.n} 題`, text: clip(text, MAX_ANSWER_CHARS) })
  }
  return out
}
/** 日誌行 → 來源。呼叫端只能傳本人在圓展空間（visibility = company）的行。 */
export function journalSources(lines: Array<Pick<JournalLine, "day" | "blockId" | "line" | "text">>): SourceText[] {
  return lines
    .filter((l) => l.text.trim())
    .slice(0, 60)
    .map((l) => ({ ref: `journal:${l.day}#${l.blockId}`, kind: "journal" as const, label: `日誌 ${Number(l.day.slice(5, 7))}/${Number(l.day.slice(8, 10))} · 第 ${l.line} 行`, text: clip(l.text, 300) }))
}

/* ------------------------------------------------------------------ */
/* 模型提示                                                            */
/* ------------------------------------------------------------------ */
export const FOLLOWUP_SYSTEM = `你是圓展的每週實況訪談員。對方剛回答了一題，你只決定要不要追問一句，讓回答更具體（例如卡在哪一件、在等誰、預計哪天）。
規則：一次最多一句、要是問句、不超過 40 字；回答已經夠具體就不要問。不評價、不推論情緒、不問私人生活。用繁體中文。`
export const FOLLOWUP_TOOL = {
  name: "followup",
  description: "決定是否追問一句",
  input_schema: { type: "object", properties: { ask: { type: "boolean" }, question: { type: "string" } }, required: ["ask"] },
} as const
export const CODER_SYSTEM = `你把一位同事本週的實況訪談回答與他自己寫的團隊日誌段落，依固定 codebook 編成「實況觀察」草稿，給他本人確認。
codebook：doing 正在做、blocked 卡點（內部）、waiting 等外部（客戶、廠商等）、todo 要補的事、done 本週完成、next 下週要做、confidence 進度信心（1～5，只來自第 4 題）。
規則：每筆只用一個來源（source 填來源代號），quote 必須逐字取自該來源；item 寫項目名稱（10～30 字），value 一句話說明。不做分數、排名，不推論情緒或士氣，不寫來源沒有的事。用繁體中文。`
export const CODER_TOOL = {
  name: "status_observations",
  description: "實況觀察草稿",
  input_schema: {
    type: "object",
    properties: {
      observations: {
        type: "array",
        items: {
          type: "object",
          properties: { code: { type: "string", enum: CODEBOOK.map((c) => c.code) }, item: { type: "string" }, value: { type: "string" }, source: { type: "string" }, quote: { type: "string" }, confidence: { type: "number" } },
          required: ["code", "item", "value", "source", "quote"],
        },
      },
    },
    required: ["observations"],
  },
} as const

export function followupPrompt(q: Question, text: string, previous: Array<{ q: string; a: string | null }>): string {
  return [`題目：${q.q}`, `回答：${clip(text, MAX_ANSWER_CHARS)}`, ...previous.map((p, i) => `追問 ${i + 1}：${p.q}\n回答：${p.a ?? ""}`)].join("\n")
}
export function coderPrompt(sources: SourceText[]): string {
  return sources.map((s) => `[${s.ref}]（${s.label}）\n${s.text}`).join("\n\n")
}
