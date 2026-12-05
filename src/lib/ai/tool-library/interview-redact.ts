/**
 * 撤回同步（RES-042 TL-7）：存下來的公司 AI 對話裡，已撤回或要求刪除的訪談內容換成一句說明。
 *
 * 為什麼要做：Q5（Owner 2026-12-05）決定對話跟著存訪談原始資料——每一輪的 tool_result 原樣存進資料庫、
 * 下次原樣送回模型。受訪者在 interview-ai 撤回或要求刪除某段之後，這裡存的那份也要跟著拿掉。
 *
 * 判斷依據是 interview-ai 的 /api/m2m/interviews/status（只回 id 與分享程度）：
 *   share = none       整場不能給（撤回、刪除、研究類、類型改成不給、找不到）→ 所有內容與引用都拿掉
 *   share = metadata   只剩清單 → 單場內容、原話、問答來源拿掉；清單那一行留著
 *   gone_msg_ids       要求刪除的段落 → 那幾句原話與引用它的句子拿掉
 *
 * 改了哪裡：
 *   content    工具結果（看訪談清單／讀單場訪談／問訪談 AI）、AI 回答文字、compaction 摘要
 *   text       畫面上的答案：引用到已撤回內容的那一句換成說明
 *   citations、sentRefs   標籤換成「訪談 · 已撤回」（標籤裡有受訪者原話的前 24 字）
 *   proposals  來源引用到已撤回內容的草稿：說明換掉
 *
 * Claude 的 preserved thinking：改了某一輪的工具結果，那一輪之後的 thinking 區塊就對不上
 * （API 檢查之前的對話一字不差）。所以受影響的對話，所有推理區塊一起拿掉——全部拿掉是 API 允許的做法；
 * OpenAI 的推理項目與 `_oa` 原始輸出（裡面有原文）也一起拿掉。之後還能接著問，只是模型看不到之前的推理。
 *
 * 純函式：不碰網路、不碰資料庫，驗收腳本直接呼叫（scripts/check-interview-redact.mts）。
 */
import type { InterviewShareStatus } from "./toolsets/interview"

type Block = Record<string, unknown>
type Turn = { role: string; content: string | Block[] }

export const REDACTED_SENTENCE = "（此段引用的訪談內容已撤回，已移除）"
export const REDACTED_RESULT = "此訪談已撤回或不再提供給公司 AI，內容已移除。"
export const REDACTED_LABEL = "訪談 · 已撤回"

const INTERVIEW_TOOLS = new Set(["list_interviews", "get_interview", "ask_interviews"])
const CITE_RE = /interview:(\d{1,12})(?:#m(\d{1,12}))?/g
const isObj = (x: unknown): x is Block => !!x && typeof x === "object" && !Array.isArray(x)

/** 要處理的場次：share 不是 full，或有段落不能給。 */
export type GoneMap = Map<number, { share: InterviewShareStatus["share"]; msgs: Set<number> }>

export function goneFrom(items: InterviewShareStatus[]): GoneMap {
  const gone: GoneMap = new Map()
  for (const it of items) {
    if (it.share !== "full" || it.gone_msg_ids.length) gone.set(it.id, { share: it.share, msgs: new Set(it.gone_msg_ids) })
  }
  return gone
}

/** 一段東西裡出現過的訪談與原話：id → 段落 id。 */
export function interviewRefsIn(value: unknown, into: Map<number, Set<number>> = new Map()): Map<number, Set<number>> {
  const text = typeof value === "string" ? value : JSON.stringify(value ?? null)
  for (const m of text.matchAll(CITE_RE)) {
    const id = Number(m[1])
    if (!into.has(id)) into.set(id, new Set())
    if (m[2]) into.get(id)!.add(Number(m[2]))
  }
  return into
}

/**
 * 這個 cite 指向的東西還能不能留：
 *   原話 interview:12#m3 —— 整場不是 full，或那段被要求刪除 → 拿掉
 *   整場 interview:12     —— 只有整場不能給（none）才拿掉；只剩清單（metadata）的，清單資訊本來就給得出來
 */
export function citeGone(cite: string, gone: GoneMap): boolean {
  const m = cite.match(/^interview:(\d{1,12})(?:#m(\d{1,12}))?$/)
  if (!m) return false
  const g = gone.get(Number(m[1]))
  if (!g) return false
  if (m[2]) return g.share !== "full" || g.msgs.has(Number(m[2]))
  return g.share === "none"
}

function textHasGone(text: string, gone: GoneMap): boolean {
  for (const m of text.matchAll(CITE_RE)) if (citeGone(m[0], gone)) return true
  return false
}

/** 引用到已撤回內容的那一句換成說明；連續好幾句只留一句說明。 */
export function redactText(text: string, gone: GoneMap): string {
  if (!text || !textHasGone(text, gone)) return text
  // 句子：到。！？!? 或換行為止（換行保留）
  const parts = text.match(/[^。！？!?\n]*(?:[。！？!?]+|\n|$)/g) ?? [text]
  const out: string[] = []
  for (const part of parts) {
    if (!part) continue
    if (textHasGone(part, gone)) {
      const nl = part.endsWith("\n") ? "\n" : ""
      const prev = out[out.length - 1] ?? ""
      if (prev.replace(/\n$/, "").endsWith(REDACTED_SENTENCE)) {
        if (nl && !prev.endsWith("\n")) out[out.length - 1] = prev + nl
        continue
      }
      out.push(REDACTED_SENTENCE + nl)
    } else out.push(part)
  }
  return out.join("")
}

/* ---------- 工具結果 ---------- */

function resultText(content: unknown): string | null {
  if (typeof content === "string") return content
  if (Array.isArray(content)) {
    const t = content.find((b) => isObj(b) && b.type === "text")
    return t && typeof t.text === "string" ? t.text : null
  }
  return null
}

const citeOf = (x: unknown): string => (isObj(x) && typeof x.cite === "string" ? x.cite : "")

/** 一支訪談工具的結果（JSON 字串）去掉不能給的部分；回 null＝不用改。解析不了（結果被截斷）就整段換掉。 */
export function redactInterviewResult(tool: string, text: string, gone: GoneMap): string | null {
  const refs = interviewRefsIn(text)
  const touched = [...refs.keys()].some((id) => gone.has(id))
  if (!touched) return null
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return REDACTED_RESULT
  }
  if (!isObj(data)) return REDACTED_RESULT

  if (tool === "list_interviews" && Array.isArray(data.interviews)) {
    const kept = data.interviews.filter((x) => !citeGone(citeOf(x), gone))
    if (kept.length === data.interviews.length) return null
    return JSON.stringify({ ...data, total: kept.length, interviews: kept, note: "有訪談已撤回，已從結果移除。" })
  }

  if (tool === "get_interview") {
    const cite = citeOf(data)
    const id = Number(cite.replace(/^interview:/, ""))
    const g = gone.get(id)
    if (!g) return null
    if (g.share !== "full") return REDACTED_RESULT
    const messages = Array.isArray(data.messages) ? data.messages.filter((m) => !citeGone(citeOf(m), gone)) : data.messages
    const quotes = Array.isArray(data.quotes) ? data.quotes.filter((q) => !citeGone(citeOf(q), gone)) : data.quotes
    // 摘要重點：拿掉指向刪除段落的引用；原本有引用、現在全沒了的重點（只從刪除段落整理出來的）整條拿掉
    const points = Array.isArray(data.points)
      ? data.points.flatMap((p) => {
          if (!isObj(p) || !Array.isArray(p.cites)) return [p]
          const cites = p.cites.filter((c) => !(typeof c === "string" && citeGone(c, gone)))
          return p.cites.length && !cites.length ? [] : [{ ...p, cites }]
        })
      : data.points
    const next = JSON.stringify({ ...data, points, messages, quotes })
    // 已經處理過（或沒有要拿掉的）就不改：排程每小時跑，不能每次都重寫、重記稽核
    if (next === JSON.stringify(data)) return null
    return JSON.stringify({ ...data, points, messages, quotes, note: "受訪者要求刪除的段落已移除。" })
  }

  if (tool === "ask_interviews" && Array.isArray(data.sources)) {
    const kept = data.sources.filter((s) => !citeGone(citeOf(s), gone))
    if (kept.length === data.sources.length) return null
    // 答案是跨訪談整理出來的，可能轉述了已撤回的話：整段換掉，留下還能給的來源
    return JSON.stringify({ answer: REDACTED_RESULT, sources: kept, note: "有來源訪談已撤回；需要時請重新查詢。" })
  }

  return textHasGone(text, gone) ? REDACTED_RESULT : null
}

/* ---------- 一則訊息 ---------- */

/** 推理區塊：Claude 的 thinking、OpenAI 的推理項目；`_oa` 是 OpenAI 原始輸出（含原文）。 */
function stripReasoningBlocks(blocks: Block[]): Block[] {
  const out: Block[] = []
  for (const b of blocks) {
    if (b.type === "thinking" || b.type === "redacted_thinking" || b.type === "openai_item") continue
    if ("_oa" in b) {
      const { _oa: _drop, ...rest } = b
      void _drop
      out.push(rest)
    } else out.push(b)
  }
  return out
}

/** assistant 列的 content（一輪裡依序的 API 訊息）：訪談工具結果、回答文字、compaction 摘要。 */
export function redactTurns(turns: Turn[], gone: GoneMap): { turns: Turn[]; changed: boolean } {
  const toolName = new Map<string, string>()
  for (const t of turns) {
    if (!Array.isArray(t.content)) continue
    for (const b of t.content) if (isObj(b) && b.type === "tool_use" && typeof b.id === "string" && typeof b.name === "string") toolName.set(b.id, b.name)
  }
  let changed = false
  const out = turns.map((t): Turn => {
    if (typeof t.content === "string") {
      const r = redactText(t.content, gone)
      if (r !== t.content) changed = true
      return { ...t, content: r }
    }
    const content = t.content.map((b): Block => {
      if (!isObj(b)) return b
      if (b.type === "tool_result" && typeof b.tool_use_id === "string") {
        const name = toolName.get(b.tool_use_id) ?? ""
        if (!INTERVIEW_TOOLS.has(name)) return b
        const text = resultText(b.content)
        if (text == null) return b
        const r = redactInterviewResult(name, text, gone)
        if (r == null) return b
        changed = true
        // 訪談工具不帶檔案，結果一律是一段文字
        return { ...b, content: r }
      }
      if (b.type === "text" && typeof b.text === "string") {
        const r = redactText(b.text, gone)
        if (r === b.text) return b
        changed = true
        return { ...b, text: r }
      }
      if (b.type === "compaction" && typeof b.content === "string") {
        const r = redactText(b.content, gone)
        if (r === b.content) return b
        changed = true
        return { ...b, content: r }
      }
      return b
    })
    return { ...t, content }
  })
  return { turns: out, changed }
}

/** 拿掉一則訊息裡所有推理區塊（受影響的對話每一列都做，見檔頭）。 */
export function stripReasoning(turns: Turn[]): { turns: Turn[]; changed: boolean } {
  let changed = false
  const out: Turn[] = []
  for (const t of turns) {
    if (!Array.isArray(t.content)) {
      out.push(t)
      continue
    }
    const content = stripReasoningBlocks(t.content)
    if (content.length !== t.content.length || content.some((b, i) => b !== t.content[i])) changed = true
    // 只有推理、沒有其他東西的 assistant 訊息：空的 content 送不出去，整則拿掉（前後都是 assistant，API 會合併）
    if (!content.length && t.role === "assistant") continue
    out.push({ ...t, content })
  }
  return { turns: out, changed }
}

/** 引用與「送出了什麼」：標籤換成已撤回（cite 留著，畫面與稽核才對得起來）。 */
export function redactRefs<T extends { cite?: unknown; label?: unknown }>(refs: T[], gone: GoneMap): { refs: T[]; changed: boolean } {
  let changed = false
  const out = refs.map((r) => {
    if (!isObj(r) || typeof r.cite !== "string" || !citeGone(r.cite, gone) || r.label === REDACTED_LABEL) return r
    changed = true
    return { ...r, label: REDACTED_LABEL }
  })
  return { refs: out, changed }
}

/** 草稿：來源引用到已撤回內容的，說明換掉（標題留著，人才認得是哪一張）。 */
export function redactProposals<T extends { sources?: unknown; detail?: unknown }>(proposals: T[], gone: GoneMap): { proposals: T[]; changed: boolean } {
  let changed = false
  const out = proposals.map((p) => {
    if (!isObj(p) || !Array.isArray(p.sources) || !p.sources.some((s) => typeof s === "string" && citeGone(s, gone))) return p
    if (p.detail === REDACTED_SENTENCE) return p
    changed = true
    return { ...p, detail: REDACTED_SENTENCE }
  })
  return { proposals: out, changed }
}

export type RedactableRow = { role: string; content: unknown; text: string; citations: unknown; sentRefs: unknown; proposals: unknown }

/** 一列訊息去掉已撤回的內容（不含拿掉推理，那一步看整個對話）。 */
export function redactRow(row: RedactableRow, gone: GoneMap): { changed: boolean; content: unknown; text: string; citations: unknown; sentRefs: unknown; proposals: unknown } {
  const arr = <T>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]) : [])
  let content = row.content
  let changedContent = false
  if (row.role === "assistant" && Array.isArray(row.content)) {
    const r = redactTurns(row.content as Turn[], gone)
    content = r.turns
    changedContent = r.changed
  }
  const text = redactText(row.text, gone)
  const c = redactRefs(arr<{ cite?: unknown; label?: unknown }>(row.citations), gone)
  const s = redactRefs(arr<{ cite?: unknown; label?: unknown }>(row.sentRefs), gone)
  const p = redactProposals(arr<{ sources?: unknown; detail?: unknown }>(row.proposals), gone)
  const changed = changedContent || text !== row.text || c.changed || s.changed || p.changed
  return { changed, content, text, citations: c.changed ? c.refs : row.citations, sentRefs: s.changed ? s.refs : row.sentRefs, proposals: p.changed ? p.proposals : row.proposals }
}
