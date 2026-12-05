/**
 * 個人 AI（AIINPUT-LEGACY-1；RES-040 §3.1「公司 AI 與個人分身是兩個主體」）。
 *
 * Owner 2026-12-05：個人區 AI 是另外一個獨立的 AI。所以它跟公司 AI 只共用「怎麼呼叫模型」
 * （journal-ai/runner.ts 的執行器、models.ts 的價目表、claude-auth.ts 的身份聯合），其餘都分開：
 *
 *   - 讀不到公司資料：沒有語料、沒有工具，只看得到這個人在這個對話裡自己打的字。
 *     公司 AI 也讀不到這裡（對話內容不進資料庫）。
 *   - 預算：每人一格，用完只停自己的（RES-040 §6）。不算進公司 AI 的月上限。
 *   - 用量帳：personal_ai_runs，只記中繼資料；對話留在使用者自己的瀏覽器。
 *   - 每人每分鐘上限，示範帳號不呼叫模型。
 *
 * 純函式：不讀環境變數、不碰資料庫，驗收腳本直接呼叫（scripts/check-personal-ai.mts）。
 * 金額一律用 micro USD（百萬分之一美元）。
 */

export type PersonalAiLocale = "zh-TW" | "en-US"

/* ---------- 預算與頻率 ---------- */

/** 每人每月（台灣時間）。Owner 可用 PERSONAL_AI_MONTHLY_CAP_USD 調整。 */
export const DEFAULT_PERSONAL_CAP_USD = 20
/** 每人每分鐘最多幾次（春嬌是 5 次）。 */
export const DEFAULT_PER_MINUTE = 5
/** 一輪的費用做完才知道：送出前先預留這麼多（與公司 AI 相同）。 */
export const PERSONAL_HEADROOM_MICRO = 500_000
/** 進行中的呼叫超過這麼久沒收尾，就不再佔預留（例如執行個體被砍掉）。 */
export const STALE_RUNNING_MS = 10 * 60_000

const MICRO = 1_000_000

export type PersonalBudgetConfig = { capMicro: number; perMinute: number }

function numberFromEnv(value: string | undefined, fallback: number): number {
  const n = Number.parseFloat(value ?? "")
  return Number.isFinite(n) && n >= 0 ? n : fallback
}

export function personalBudgetConfig(env: { cap?: string; perMinute?: string }): PersonalBudgetConfig {
  return {
    capMicro: Math.round(numberFromEnv(env.cap, DEFAULT_PERSONAL_CAP_USD) * MICRO),
    perMinute: Math.max(1, Math.floor(numberFromEnv(env.perMinute, DEFAULT_PER_MINUTE))),
  }
}

export type PersonalUsage = {
  /** 這個月已經結算的費用 */
  spentMicro: number
  /** 還沒收尾、仍佔預留的呼叫數 */
  running: number
  /** 最近一分鐘送出的次數（不含被擋下的） */
  lastMinute: number
}

export type PersonalBlock = "month_cap" | "rate_limit"

/** 這一次能不能送：先看每分鐘，再看這個月（含進行中的預留與這一次的預留）。 */
export function personalBlock(u: PersonalUsage, c: PersonalBudgetConfig): PersonalBlock | null {
  if (u.lastMinute >= c.perMinute) return "rate_limit"
  if (u.spentMicro + (u.running + 1) * PERSONAL_HEADROOM_MICRO > c.capMicro) return "month_cap"
  return null
}

export const PERSONAL_BLOCK_TEXT: Record<PersonalLocaleKey, Record<PersonalBlock, string>> = {
  "zh-TW": {
    month_cap: "你這個月的個人 AI 額度用完了，下個月 1 號（台灣時間）重新開始。公司 AI 不受影響。",
    rate_limit: "問得太快了，請等一分鐘再試。",
  },
  "en-US": {
    month_cap: "Your personal AI budget for this month is used up. It resets on the 1st (Taipei time). The company AI is not affected.",
    rate_limit: "Too many requests in a minute. Please wait a moment and try again.",
  },
}
type PersonalLocaleKey = PersonalAiLocale

/* ---------- 對話 ---------- */

export type ClientTurn = { sender: string; type: string; content: string }
export type ModelTurn = { role: "user" | "assistant"; content: string }

/** 一次最多帶多少歷史：再長的對話也只送最近這一段，費用才有上限。 */
export const MAX_HISTORY_TURNS = 30
export const MAX_HISTORY_CHARS = 24_000
export const MAX_TURN_CHARS = 8_000
export const MAX_PROMPT_CHARS = 8_000
/** 個人 AI 的回答不需要長篇：輸出上限壓低，單次費用也跟著有上限 */
export const PERSONAL_MAX_OUTPUT_TOKENS = 4_000

const clip = (text: string, max: number) => (text.length > max ? text.slice(0, max) + "…" : text)

/**
 * 把瀏覽器送來的歷史整理成模型要的形狀：
 *   - 只收文字訊息；角色只認 user／ai，其他（系統提示卡、匯入通知）丟掉
 *   - 開頭的 AI 訊息（歡迎詞）拿掉：第一則要是使用者
 *   - 連續同角色合併成一則（兩家 API 都要求交錯）
 *   - 最後一則如果就是這次的問題，不重複
 *   - 只留最近 MAX_HISTORY_TURNS 則、總字數 MAX_HISTORY_CHARS 內
 * 回傳的最後一則一定是 user（這次的問題）。
 */
export function shapeHistory(history: ClientTurn[], prompt: string): ModelTurn[] {
  const question = clip(prompt.trim(), MAX_PROMPT_CHARS)
  const turns: ModelTurn[] = []
  for (const m of Array.isArray(history) ? history : []) {
    if (!m || m.type !== "text" || typeof m.content !== "string" || !m.content.trim()) continue
    const role = m.sender === "user" ? "user" : m.sender === "ai" ? "assistant" : null
    if (!role) continue
    const content = clip(m.content.trim(), MAX_TURN_CHARS)
    const last = turns[turns.length - 1]
    if (last && last.role === role) last.content += "\n\n" + content
    else turns.push({ role, content })
  }
  // 這次的問題已經在歷史最後（瀏覽器先把它放進畫面再送）：拿掉，下面統一補上
  const last = turns[turns.length - 1]
  if (last && last.role === "user") turns.pop()

  // 從新往舊收，直到則數或字數到頂
  const kept: ModelTurn[] = []
  let chars = question.length
  for (let i = turns.length - 1; i >= 0 && kept.length < MAX_HISTORY_TURNS; i--) {
    chars += turns[i].content.length
    if (chars > MAX_HISTORY_CHARS) break
    kept.unshift(turns[i])
  }
  while (kept.length && kept[0].role !== "user") kept.shift()
  kept.push({ role: "user", content: question })
  return kept
}

/* ---------- 系統提示 ---------- */

const MODE_LABEL: Record<PersonalAiLocale, Record<string, string>> = {
  "zh-TW": {
    general: "一般事項",
    report_gen: "報告彙整與草稿",
    reflection: "個人反思與自我整理",
    work: "工作任務規劃",
    research: "知識與研究探討",
    chamber: "商會活動與人際關係",
    finance: "個人財務整理",
    life: "生活健康與日常節律",
    company: "事業規劃與想法",
  },
  "en-US": {
    general: "general",
    report_gen: "report drafting",
    reflection: "personal reflection",
    work: "work planning",
    research: "knowledge and research",
    chamber: "chamber relationships",
    finance: "personal finance",
    life: "life rhythm and health",
    company: "business ideas and planning",
  },
}

export function personalSystemPrompt(mode: string, locale: PersonalAiLocale): string {
  const label = MODE_LABEL[locale][mode] ?? MODE_LABEL[locale].general
  if (locale === "en-US") {
    return [
      "You are the user's personal AI in Personal OS. You work for this one person, not for their company.",
      `Current conversation mode: ${label}.`,
      "You can only see what the user writes in this conversation. You cannot read their company workspace, journals, files, or anyone else's data, so do not claim to have looked anything up.",
      "If something should go to the company, suggest that the user share it themselves; you cannot do it for them.",
      "Reply directly, warmly, and concisely. Help the user think, organize, or decide the next step. Do not mention implementation details.",
    ].join("\n")
  }
  return [
    "你是使用者在 Personal OS 裡的個人 AI。你只替這一個人工作，不代表公司。",
    `目前的對話模式：${label}。`,
    "你只看得到使用者在這個對話裡打的字。你讀不到他的公司工作台、日誌、檔案或任何其他人的資料，不要假裝查過任何東西。",
    "如果某件事應該交給公司，建議使用者自己分享過去；你不能替他做。",
    "直接、親切、精簡地回答，幫他想清楚、整理、或決定下一步。不要提技術細節。",
  ].join("\n")
}

export const PERSONAL_DEMO_TEXT: Record<PersonalAiLocale, string> = {
  "zh-TW": "（示範模式：這個環境或這個帳號沒有接上模型，個人 AI 不會真的回答。）",
  "en-US": "(Demo mode: no model is connected for this environment or account, so the personal AI does not really answer.)",
}

/* ---------- AgentFacts-lite（ARC-028）---------- */

/**
 * 個人 AI 的 AgentFacts-lite。內部 runtime，只有本人看得到，不對外註冊。
 * 與公司 AI 是不同的主體（identity.kind）。
 */
export const PERSONAL_AI_FACTS = {
  identity: { id: "personal-os.personal-ai", kind: "personal", name: "個人 AI", principal: "每位登入者各一個（以 Profile 為範圍）" },
  provider: { org: "Personal OS", runtime: "journal-ai/runner.ts（與公司 AI 共用執行器）", models: "Claude 或 OpenAI（PERSONAL_AI_MODEL，預設同公司 AI 的預設模型）" },
  lifecycle: "internal_runtime",
  endpoints: [{ kind: "server_action", path: "src/app/(dashboard)/ai-input/actions.ts#getAIResponse", auth: "requireUser()" }],
  protocols: ["server-action"],
  capabilities: ["conversation"],
  skills: [] as string[],
  dataScope: { reads: ["本次對話的歷史（由使用者的瀏覽器送來）"], neverReads: ["公司工作台資料", "任何日誌、檔案", "其他人的資料"] },
  auth: { caller: "requireUser()", demoAccount: "不呼叫模型" },
  trust: { writes: "none", proposals: "none", publicOutput: false },
  observability: { ledger: "personal_ai_runs（只記中繼資料，不存內容）", budget: "每人每月上限＋每分鐘上限" },
  registry: { status: "internal", externalRegisterable: false },
} as const
