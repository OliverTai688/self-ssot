// 產生的檔案，不要手改：來自 yz-ecosystem-kit@20bdae869640 packages/budget。
// 要改請改 kit，再跑 kit 的 scripts/sync-into.mjs（RES-046 ECO-3）。
/**
 * @yz-kit/budget — 組織 AI 的每月預算（兩份額度）。
 *
 * 來源：take-seat 阿麒 ARC-009 §8.1 → 圓展 RES-040 §4。
 *
 * - 月份用台灣時間。
 * - 兩份額度：負責人（owner）可以用到整個上限；其他人（team）最多用「上限 − 負責人保留」，
 *   所以其他人用得再多，也吃不到負責人保留的那一份。
 * - 送出前預留一點（預設 US$0.50）：一輪的費用要做完才知道。
 *
 * 純函式：不讀環境變數、不碰資料庫。金額一律用 micro USD（百萬分之一美元）。
 * 誰是負責人由呼叫端決定（傳入 pool），這裡不寫死任何組織的席位。
 */

export type BudgetPool = "owner" | "team"
export type BudgetBlock = "month_total" | "month_team"

export const MICRO = 1_000_000
/** 一輪的費用做完才知道，離上限還剩這麼多就先停。 */
export const RUN_HEADROOM_MICRO = 500_000
/** 這個月和上個月都到上限的這個比例：提示負責人看要不要調整上限或模型。 */
export const WARN_RATIO = 0.8

export type BudgetDefaults = { capUsd: number; ownerReserveUsd: number }
export type BudgetConfig = { capMicro: number; ownerReserveMicro: number }

function usdFrom(value: string | undefined, fallback: number): number {
  const n = Number.parseFloat(value ?? "")
  return Number.isFinite(n) && n >= 0 ? n : fallback
}

/** 上限與保留（呼叫端傳入環境變數的字串，沒設就用 defaults）。保留不會超過上限。 */
export function budgetConfig(env: { cap?: string; reserve?: string }, defaults: BudgetDefaults): BudgetConfig {
  const capMicro = Math.round(usdFrom(env.cap, defaults.capUsd) * MICRO)
  const ownerReserveMicro = Math.min(Math.round(usdFrom(env.reserve, defaults.ownerReserveUsd) * MICRO), capMicro)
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
export function addSpendToPool(s: MonthSpend, pool: BudgetPool, micro: number): MonthSpend {
  s.totalMicro += micro
  if (pool === "owner") s.ownerMicro += micro
  else s.teamMicro += micro
  s.answers += 1
  return s
}

/**
 * 這一份這個月還能不能再問：
 *   總額到上限 → 所有人都停（負責人也一樣）
 *   team 那一份到「上限 − 保留」→ 只有 team 停，負責人照常
 */
export function budgetBlock(spend: MonthSpend, pool: BudgetPool, c: BudgetConfig): BudgetBlock | null {
  if (spend.totalMicro + RUN_HEADROOM_MICRO >= c.capMicro) return "month_total"
  if (pool === "team" && spend.teamMicro + RUN_HEADROOM_MICRO >= teamCapMicro(c)) return "month_team"
  return null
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
