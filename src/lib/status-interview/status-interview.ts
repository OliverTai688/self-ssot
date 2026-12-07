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
import { createHash } from "node:crypto"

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
/** 第 2 版（第 44 輪 · Owner #71）：加一題可不答的團隊狀態自評（第 5 題）。舊場次照第 1 版。 */
export const TEMPLATE_VERSION = 2
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const TPE = 8 * HOUR
/** 週五 09:00（台灣）＝週五 01:00 UTC；開 48 小時。 */
const OPEN_HOUR_TPE = 9
const WINDOW_HOURS = 48

export type QuestionKey = "done" | "stuck" | "next" | "confidence" | "team" | MilestoneKey
export type MilestoneKey = "good" | "surprise" | "risk" | "support"
export type Question = { key: QuestionKey; n: number; q: string; hint: string; scale?: boolean; optional?: boolean }
export const WEEKLY_QUESTIONS: Question[] = [
  { key: "done", n: 1, q: "本週完成了什麼？", hint: "一兩件就好，寫項目名稱" },
  { key: "stuck", n: 2, q: "現在卡在哪？在等誰？", hint: "沒有就寫「沒有」" },
  { key: "next", n: 3, q: "下週要做什麼？", hint: "寫項目名稱" },
  { key: "confidence", n: 4, q: "這週的進度信心（1～5）", hint: "1＝很沒把握，5＝很有把握", scale: true },
  // 第 44 輪 · Owner #71：團隊狀態自評。可不答、只收 1～5、不收文字；不追問、不送 AI、不編碼成觀察、不進 WIP；
  // 只彙總成全隊同一份分布（人數少也照樣顯示，Owner 明確接受兩人時看得到對方分數）。
  { key: "team", n: 5, q: "這週團隊合作得順不順？（1～5，可不答）", hint: "1＝很不順，5＝很順", scale: true, optional: true },
]
export const QUESTION_KEYS = WEEKLY_QUESTIONS.map((q) => q.key)
/** 不送 AI、不追問、不編碼的題目（只當全隊分布）。 */
export const NO_AI_KEYS: QuestionKey[] = ["team"]
/** 1～5 量表題（只收整數）。 */
export const SCALE_KEYS: QuestionKey[] = ["confidence", "team"]

/* ------------------------------------------------------------------ */
/* 里程碑回顧訪談（第 44 輪 · RES-048 §6.2 · Owner #69）                 */
/* ------------------------------------------------------------------ */
/** 里程碑被標「已達成」起開 7 天；每位參與者各一場；可跳過、不追討、不寄信。 */
export const MILESTONE_WINDOW_DAYS = 7
export const MILESTONE_TEMPLATE_VERSION = 1
export const MILESTONE_QUESTIONS: Question[] = [
  { key: "good", n: 1, q: "這個里程碑做得好的是什麼？", hint: "一兩件就好" },
  { key: "surprise", n: 2, q: "過程中有什麼意外？", hint: "沒有就寫「沒有」" },
  { key: "risk", n: 3, q: "接下來的風險？", hint: "沒有就寫「沒有」" },
  { key: "support", n: 4, q: "需要什麼支援？", hint: "沒有就寫「沒有」" },
]
export const MILESTONE_KEYS = MILESTONE_QUESTIONS.map((q) => q.key)
/** 里程碑回顧的 codebook（另一組，不進每週 WIP；明文不進獎金、確認層、考核）。 */
export const MILESTONE_CODEBOOK: Array<{ code: MilestoneKey; label: string }> = [
  { code: "good", label: "做得好" },
  { code: "surprise", label: "意外" },
  { code: "risk", label: "風險" },
  { code: "support", label: "需要支援" },
]
/** 里程碑回顧的 week 欄存 `M-<里程碑 id>`：既有唯一鍵 (seat, kind, week) 因此是「每人每個里程碑一場」（只新增，不改舊鍵）。 */
export const milestoneWeek = (milestoneId: string) => `M-${milestoneId}`
export type InterviewKind = "weekly" | "milestone"
export const questionsOf = (kind: string): Question[] => (kind === "milestone" ? MILESTONE_QUESTIONS : WEEKLY_QUESTIONS)
export const codesOf = (kind: string): string[] => (kind === "milestone" ? MILESTONE_CODEBOOK.map((c) => c.code) : CODEBOOK.map((c) => c.code))
export function milestoneWindow(completedAt: Date): { opensAt: Date; closesAt: Date } {
  return { opensAt: completedAt, closesAt: new Date(completedAt.getTime() + MILESTONE_WINDOW_DAYS * DAY) }
}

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
export type CodedDraft = { code: Code | MilestoneKey; item: string; value: string; quotes: Quote[]; confidence: number | null }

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
export function validateCoded(raw: unknown, sources: SourceText[], codes: Iterable<string> = CODES): CodedDraft[] {
  const list = (raw && typeof raw === "object" ? (raw as { observations?: unknown }).observations : null) as unknown[] | null
  if (!Array.isArray(list)) return []
  const allowed = new Set(codes)
  const byRef = new Map(sources.map((s) => [s.ref, s]))
  const out: CodedDraft[] = []
  for (const x of list) {
    if (!x || typeof x !== "object") continue
    const o = x as Record<string, unknown>
    const code = String(o.code ?? "")
    const src = byRef.get(String(o.source ?? ""))
    if (!allowed.has(code) || !src) continue
    const item = clip(o.item, 60)
    const value = clip(o.value, 120)
    if (!item || !value) continue
    let quote = clip(o.quote, 160)
    if (!quote || !src.text.includes(quote)) quote = clip(src.text, 80)
    const conf = Number(o.confidence)
    out.push({ code: code as Code | MilestoneKey, item, value, quotes: [{ kind: src.kind, label: src.label, ref: src.ref, text: quote }], confidence: code === "confidence" && conf >= 1 && conf <= 5 ? Math.round(conf) : null })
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
    if ((NO_AI_KEYS as string[]).includes(key)) continue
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
export function answerSources(
  sessionId: string,
  week: string,
  answers: Array<{ questionKey: string; text: string; followups: unknown; archivedAt: Date | null }>,
  kind: string = "weekly",
): SourceText[] {
  const out: SourceText[] = []
  for (const a of answers) {
    if (a.archivedAt) continue
    // 團隊狀態自評（Owner #71）永遠不送 AI
    if ((NO_AI_KEYS as string[]).includes(a.questionKey)) continue
    const q = questionsOf(kind).find((x) => x.key === a.questionKey)
    if (!q) continue
    const fu = (Array.isArray(a.followups) ? a.followups : []) as Array<{ q?: string; a?: string | null }>
    const text = [a.text, ...fu.filter((f) => f.a).map((f) => String(f.a))].join("\n")
    const label = kind === "milestone" ? `里程碑回顧 · 第 ${q.n} 題` : `實況訪談 ${weekLabel(week)} · 第 ${q.n} 題`
    out.push({ ref: `${SITV_REF_PREFIX}${sessionId}#${q.key}`, kind: "answer", label, text: clip(text, MAX_ANSWER_CHARS) })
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

/* ------------------------------------------------------------------ */
/* 里程碑回顧：規則版編碼與模型提示（Owner #69）                           */
/* ------------------------------------------------------------------ */
/** 規則版：每一題的回答就是那一類的一筆（「沒有」的跳過）。項目一律是里程碑名稱。 */
export function ruleCodedMilestone(sources: SourceText[], milestoneTitle: string): CodedDraft[] {
  const out: CodedDraft[] = []
  for (const s of sources) {
    const key = s.ref.split("#")[1] as MilestoneKey
    if (s.kind !== "answer" || !(MILESTONE_KEYS as string[]).includes(key)) continue
    const first = s.text.split("\n")[0].trim()
    if (!first || NONE.test(first)) continue
    out.push({ code: key, item: clip(milestoneTitle, 60) || "里程碑", value: clip(s.text.replace(/\n/g, "；"), 120), quotes: [{ kind: "answer", label: s.label, ref: s.ref, text: clip(first, 80) }], confidence: null })
  }
  return out.slice(0, MAX_OBSERVATIONS)
}
export const MILESTONE_CODER_SYSTEM = `你把一位同事對一個已達成里程碑的回顧回答，依固定 codebook 編成「回顧觀察」草稿，給他本人確認。
codebook：good 做得好的、surprise 意外、risk 接下來的風險、support 需要的支援。
規則：每筆只用一個來源（source 填來源代號），quote 必須逐字取自該來源；item 寫事情名稱（10～30 字），value 一句話說明。不評價人、不做分數或排名，不推論情緒或士氣，不寫來源沒有的事。用繁體中文。`
export const MILESTONE_CODER_TOOL = {
  name: "status_observations",
  description: "里程碑回顧觀察草稿",
  input_schema: {
    type: "object",
    properties: {
      observations: {
        type: "array",
        items: {
          type: "object",
          properties: { code: { type: "string", enum: MILESTONE_CODEBOOK.map((c) => c.code) }, item: { type: "string" }, value: { type: "string" }, source: { type: "string" }, quote: { type: "string" } },
          required: ["code", "item", "value", "source", "quote"],
        },
      },
    },
    required: ["observations"],
  },
} as const

/* ------------------------------------------------------------------ */
/* 團隊狀態自評的全隊分布（Owner #71）                                     */
/* ------------------------------------------------------------------ */
export type TeamPulse = { n: number; dist: number[]; median: number | null }
/** 至少幾人回答才給分布（第 44 輪安全驗證：1 人時等於直接顯示那個人的分數）。 */
export const TEAM_PULSE_MIN = 2
/** 只算 1～5 的整數；回傳每一分的人數（dist[0]＝1 分）與中位數。不帶任何人的席位。 */
export function teamPulseOf(values: Array<string | number>): TeamPulse {
  const nums = values.map((v) => Number(String(v).trim())).filter((n) => Number.isInteger(n) && n >= 1 && n <= 5).sort((a, b) => a - b)
  const dist = [0, 0, 0, 0, 0]
  for (const n of nums) dist[n - 1]++
  const median = nums.length ? (nums.length % 2 ? nums[(nums.length - 1) / 2] : (nums[nums.length / 2 - 1] + nums[nums.length / 2]) / 2) : null
  return { n: nums.length, dist, median }
}

/* ------------------------------------------------------------------ */
/* 每月抽樣複核（第 44 輪 · RES-048 §6.2 · Owner #70）                   */
/* ------------------------------------------------------------------ */
export const REVIEW_SAMPLE_SIZE = 10
/** 上個月（台灣時間），例如 2026-11。 */
export function previousMonth(now: Date): string {
  const t = new Date(now.getTime() + TPE)
  const y = t.getUTCFullYear()
  const m = t.getUTCMonth() // 0-based：這個月；上個月 = m - 1
  return m === 0 ? `${y - 1}-12` : `${y}-${String(m).padStart(2, "0")}`
}
/**
 * 系統固定抽樣：依（月份＋觀察 id）的雜湊排順序，負責人不能挑。
 * 先讓每一個出現過的分類各抽 1 筆，再依順序補到 10 筆（不足 10 筆就全部）。
 */
export function drawSample<T extends { id: string; code: string }>(month: string, candidates: T[], size = REVIEW_SAMPLE_SIZE): T[] {
  const rank = (id: string) => createHash("sha256").update(`${month}:${id}`).digest("hex")
  const ordered = [...candidates].sort((a, b) => (rank(a.id) < rank(b.id) ? -1 : rank(a.id) > rank(b.id) ? 1 : 0))
  const picked: T[] = []
  const seen = new Set<string>()
  for (const c of ordered) {
    if (picked.length >= size) break
    if (!seen.has(c.code)) {
      seen.add(c.code)
      picked.push(c)
    }
  }
  for (const c of ordered) {
    if (picked.length >= size) break
    if (!picked.includes(c)) picked.push(c)
  }
  return picked
}
export type CodeStat = { code: string; label: string; reviewed: number; right: number; decided: number; edited: number; hidden: number }
/** 只到分類層級（不分人、不排名）：抽樣正確率＋本人修改率／隱藏率。 */
export function codingSummary(reviews: Array<{ code: string; verdict: string | null }>, decided: Array<{ code: string; personState: string }>): CodeStat[] {
  const labels = new Map<string, string>([...CODEBOOK, ...MILESTONE_CODEBOOK].map((c) => [c.code, c.label]))
  const codes = [...new Set([...reviews.map((r) => r.code), ...decided.map((d) => d.code)])].filter((c) => labels.has(c))
  return codes.map((code) => ({
    code,
    label: labels.get(code) ?? code,
    reviewed: reviews.filter((r) => r.code === code && r.verdict).length,
    right: reviews.filter((r) => r.code === code && r.verdict === "right").length,
    decided: decided.filter((d) => d.code === code && ["confirmed", "edited", "hidden"].includes(d.personState)).length,
    edited: decided.filter((d) => d.code === code && d.personState === "edited").length,
    hidden: decided.filter((d) => d.code === code && d.personState === "hidden").length,
  }))
}

/* ------------------------------------------------------------------ */
/* 看著題目錄音回答（第 44 輪 · Owner #74／#75）                          */
/*   一題可以錄幾段音（R2，只有本人可聽、永久保存、90 天後封存、沒有刪除路徑）；       */
/*   轉成文字這一步目前是本人整理／打字（回答欄），AI 只讀本人確認過的文字。          */
/*   之後換成裝置上的語音辨識，也只是替換「填字」那一步。                          */
/* ------------------------------------------------------------------ */
export const MAX_RECORDINGS_PER_QUESTION = 5
/** 量表題（進度信心、團隊狀態）不錄音。 */
export const recordableKey = (kind: string, key: string) => questionsOf(kind).some((q) => q.key === key && !q.scale)

/* ------------------------------------------------------------------ */
/* 狀態更新建議（#75）：AI 從本人確認過的文字提出，本人確認才寫入；寫回範圍伺服器判斷      */
/* ------------------------------------------------------------------ */
export type SuggestionKind = "task_blocker" | "milestone_risk" | "project_health"
export const SUGGESTION_KINDS: SuggestionKind[] = ["task_blocker", "milestone_risk", "project_health"]
export const SUGGESTION_LABEL: Record<SuggestionKind, string> = { task_blocker: "任務卡點", milestone_risk: "里程碑風險", project_health: "專案健康" }
export const HEALTH_VALUES = ["GOOD", "WATCH", "RISK"] as const
export type Health = (typeof HEALTH_VALUES)[number]
export const HEALTH_LABEL: Record<Health, string> = { GOOD: "良好", WATCH: "注意", RISK: "有風險" }
export const MAX_SUGGESTIONS = 8
export const MAX_SUGGESTION_CHARS = 200
export const SITV_SUGGEST_MAX_TOKENS = 1500

/** 這個人可以寫的對象（伺服器依權限算好；送 AI 的也只有這幾個）。 */
export type SuggestTarget = { ref: string; label: string; extra?: string }
export type SuggestTargets = { task_blocker: SuggestTarget[]; milestone_risk: SuggestTarget[]; project_health: SuggestTarget[] }
export type SuggestionSource = { questionKey: string; n: number; label: string; segments: number[]; quote: string }
export type SuggestionDraft = { kind: SuggestionKind; targetRef: string; targetLabel: string; value: string; health: Health | null; source: SuggestionSource }
/** 每一題的文字來源，附這一題有哪幾段錄音（錄音本身不送 AI）。 */
export type AnswerWithSegments = SourceText & { questionKey: string; n: number; segments: number[] }

export const segmentLabel = (segments: number[]) => (segments.length ? `錄音第 ${segments.join("、")} 段` : "文字回答")

/**
 * 驗證 AI 的建議：kind 要在清單內、對象要是伺服器給的那幾個（不能自己編出別人的工作）、
 * 來源要是這次送出的某一題、引句要是本人文字的一段（不是就換成本人文字開頭）、錄音段要是那一題有的。
 * 健康只收 GOOD／WATCH／RISK。同一對象同一類只留第一筆。
 */
export function validateSuggestions(raw: unknown, answers: AnswerWithSegments[], targets: SuggestTargets): SuggestionDraft[] {
  const list = (raw && typeof raw === "object" ? (raw as { suggestions?: unknown }).suggestions : null) as unknown[] | null
  if (!Array.isArray(list)) return []
  const byRef = new Map(answers.map((a) => [a.ref, a]))
  const out: SuggestionDraft[] = []
  const seen = new Set<string>()
  for (const x of list) {
    if (!x || typeof x !== "object") continue
    const o = x as Record<string, unknown>
    const kind = String(o.kind ?? "") as SuggestionKind
    if (!SUGGESTION_KINDS.includes(kind)) continue
    const target = targets[kind].find((t) => t.ref === String(o.target ?? ""))
    const src = byRef.get(String(o.source ?? ""))
    if (!target || !src) continue
    const value = clip(o.value, MAX_SUGGESTION_CHARS)
    if (!value) continue
    const health = kind === "project_health" ? ((HEALTH_VALUES as readonly string[]).includes(String(o.health)) ? (String(o.health) as Health) : null) : null
    if (kind === "project_health" && !health) continue
    const key = `${kind}|${target.ref}`
    if (seen.has(key)) continue
    seen.add(key)
    let quote = clip(o.quote, 160)
    if (!quote || !src.text.includes(quote)) quote = clip(src.text, 80)
    const seg = Number(o.segment)
    const segments = Number.isInteger(seg) && src.segments.includes(seg) ? [seg] : src.segments
    out.push({ kind, targetRef: target.ref, targetLabel: target.label, value, health, source: { questionKey: src.questionKey, n: src.n, label: src.label, segments, quote } })
    if (out.length >= MAX_SUGGESTIONS) break
  }
  return out
}

/** 規則版（模型沒接上、額度用完）：每週「卡在哪」對到本人的一件工作 → 任務卡點；里程碑回顧「風險」→ 那個里程碑的風險。 */
export function ruleSuggestions(answers: AnswerWithSegments[], targets: SuggestTargets): SuggestionDraft[] {
  const out: SuggestionDraft[] = []
  const tasks: TaskRef[] = targets.task_blocker.map((t) => ({ ref: t.ref, title: t.label, status: "Doing" }))
  for (const a of answers) {
    const first = a.text.split("\n")[0].trim()
    if (!first || NONE.test(first)) continue
    const source = { questionKey: a.questionKey, n: a.n, label: a.label, segments: a.segments, quote: clip(first, 80) }
    if (a.questionKey === "stuck") {
      const t = matchTask(first, first, tasks)
      if (t) out.push({ kind: "task_blocker", targetRef: t.ref, targetLabel: t.title, value: clip(first, MAX_SUGGESTION_CHARS), health: null, source })
    }
    if (a.questionKey === "risk" && targets.milestone_risk.length === 1) {
      const m = targets.milestone_risk[0]
      out.push({ kind: "milestone_risk", targetRef: m.ref, targetLabel: m.label, value: clip(first, MAX_SUGGESTION_CHARS), health: null, source })
    }
  }
  return out.slice(0, MAX_SUGGESTIONS)
}

export const SUGGEST_SYSTEM = `你從一位同事本人確認過的訪談文字裡，找出可以更新到工作台的狀態，提成「建議」給他本人確認。
只能用下面列出的對象（對象代號照抄），沒有合適的對象就不要提：
- task_blocker：他負責的工作現在卡在哪（value 寫一句卡點，例如「等客戶簽回驗收單」）
- milestone_risk：他帶的里程碑接下來的風險（value 寫一句風險）
- project_health：專案健康（health 只能是 GOOD、WATCH、RISK；value 寫一句理由）——清單是空的就不要提
規則：每筆附 source（來源代號）與 quote（逐字取自該來源）；segment 是那一題的錄音段號（不確定就不填）。不寫金額、獎金、薪資；不評價人；不推論情緒；不寫來源沒有的事。用繁體中文。`
export const SUGGEST_TOOL = {
  name: "status_suggestions",
  description: "狀態更新建議",
  input_schema: {
    type: "object",
    properties: {
      suggestions: {
        type: "array",
        items: {
          type: "object",
          properties: {
            kind: { type: "string", enum: SUGGESTION_KINDS },
            target: { type: "string" },
            value: { type: "string" },
            health: { type: "string", enum: [...HEALTH_VALUES] },
            source: { type: "string" },
            quote: { type: "string" },
            segment: { type: "number" },
          },
          required: ["kind", "target", "value", "source", "quote"],
        },
      },
    },
    required: ["suggestions"],
  },
} as const

export function suggestPrompt(answers: AnswerWithSegments[], targets: SuggestTargets): string {
  const tlist = (k: SuggestionKind) => (targets[k].length ? targets[k].map((t) => `- ${t.ref}：${t.label}${t.extra ? `（${t.extra}）` : ""}`).join("\n") : "（沒有）")
  return [
    "【可以更新的對象】",
    `task_blocker：\n${tlist("task_blocker")}`,
    `milestone_risk：\n${tlist("milestone_risk")}`,
    `project_health：\n${tlist("project_health")}`,
    "",
    "【本人確認過的文字】",
    ...answers.map((a) => `[${a.ref}]（${a.label} · ${segmentLabel(a.segments)}）\n${a.text}`),
  ].join("\n")
}
