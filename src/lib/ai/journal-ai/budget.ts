/**
 * AI 團隊的每月預算（RES-040 §4，沿用 take-seat 阿麒 ARC-009 §8.1 的設計）。
 *
 * - 月份用台灣時間。
 * - 兩份額度：負責人（owner）可以用到整個上限；同事（team）最多用「上限 − 負責人保留」。
 *   所以同事用得再多，也吃不到負責人保留的那一份。
 * - 送出前預留 US$0.50：一輪的費用要做完才知道。
 * - 用完的那一份，每月在稽核軌跡記一次。
 *
 * 純函式：不讀環境變數、不碰資料庫，驗收腳本直接呼叫。金額一律用 micro USD（百萬分之一美元）。
 */

export type BudgetPool = "owner" | "team"
export type BudgetBlock = "month_total" | "month_team"

/** 負責人的席位：花「負責人」那一份。其他席位花同事那一份。 */
export const OWNER_SEAT = "yz"

export const DEFAULT_MONTHLY_CAP_USD = 150
/** 負責人保留：預設上限的 30%（阿麒是 US$50 裡保留 15）。 */
export const DEFAULT_OWNER_RESERVE_USD = 45
/** 一輪的費用做完才知道，離上限還剩這麼多就先停。 */
export const RUN_HEADROOM_MICRO = 500_000
/** 這個月和上個月都到上限的這個比例：提示負責人看要不要調整上限或模型。 */
export const WARN_RATIO = 0.8

const MICRO = 1_000_000

export function poolOfSeat(seatKey: string): BudgetPool {
  return seatKey === OWNER_SEAT ? "owner" : "team"
}

function usdFromEnv(value: string | undefined, fallback: number): number {
  const n = Number.parseFloat(value ?? "")
  return Number.isFinite(n) && n >= 0 ? n : fallback
}

export type BudgetConfig = { capMicro: number; ownerReserveMicro: number }

/** 上限與保留（呼叫端傳入環境變數的字串）。保留不會超過上限。 */
export function budgetConfig(env: { cap?: string; reserve?: string }): BudgetConfig {
  const capMicro = Math.round(usdFromEnv(env.cap, DEFAULT_MONTHLY_CAP_USD) * MICRO)
  const ownerReserveMicro = Math.min(Math.round(usdFromEnv(env.reserve, DEFAULT_OWNER_RESERVE_USD) * MICRO), capMicro)
  return { capMicro, ownerReserveMicro }
}

export function teamCapMicro(c: BudgetConfig): number {
  return Math.max(0, c.capMicro - c.ownerReserveMicro)
}

export type MonthSpend = { totalMicro: number; ownerMicro: number; teamMicro: number; answers: number }

export function emptySpend(): MonthSpend {
  return { totalMicro: 0, ownerMicro: 0, teamMicro: 0, answers: 0 }
}

/** 一則回答的費用加進對應的那一份。 */
export function addSpend(s: MonthSpend, seatKey: string, micro: number): MonthSpend {
  s.totalMicro += micro
  if (poolOfSeat(seatKey) === "owner") s.ownerMicro += micro
  else s.teamMicro += micro
  s.answers += 1
  return s
}

/**
 * 這一份這個月還能不能再問：
 *   總額到上限 → 所有人都停（負責人也一樣）
 *   同事那一份到「上限 − 保留」→ 只有同事停，負責人照常
 */
export function budgetBlock(spend: MonthSpend, pool: BudgetPool, c: BudgetConfig): BudgetBlock | null {
  if (spend.totalMicro + RUN_HEADROOM_MICRO >= c.capMicro) return "month_total"
  if (pool === "team" && spend.teamMicro + RUN_HEADROOM_MICRO >= teamCapMicro(c)) return "month_team"
  return null
}

export const BUDGET_TEXT: Record<BudgetBlock, string> = {
  month_total: "這個月的 AI 額度用完了，下個月 1 號（台灣時間）重新開始。",
  month_team: "這個月同事的 AI 額度用完了，下個月 1 號（台灣時間）重新開始。負責人保留的額度不受影響。",
}

/** 台灣時間的月初（UTC 時刻）。offset -1 是上個月。 */
export function taipeiMonthStart(now = new Date(), offset = 0): Date {
  const tw = new Date(now.getTime() + 8 * 3600_000)
  const first = Date.UTC(tw.getUTCFullYear(), tw.getUTCMonth() + offset, 1)
  return new Date(first - 8 * 3600_000)
}

/** 「2026-12」：台灣時間的月份。 */
export function taipeiMonthKey(now = new Date()): string {
  const tw = new Date(taipeiMonthStart(now).getTime() + 8 * 3600_000)
  return `${tw.getUTCFullYear()}-${String(tw.getUTCMonth() + 1).padStart(2, "0")}`
}

/** 這個月與上個月都到上限 80%：該調上限或換便宜一點的模型了。 */
export function nearCapTwoMonths(thisMonth: MonthSpend, lastMonth: MonthSpend, c: BudgetConfig): boolean {
  if (!c.capMicro) return false
  return thisMonth.totalMicro >= c.capMicro * WARN_RATIO && lastMonth.totalMicro >= c.capMicro * WARN_RATIO
}

export const toUsd = (micro: number) => Math.round(micro / 10_000) / 100
