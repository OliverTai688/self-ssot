/**
 * AI 團隊的每月預算（RES-040 §4，沿用 take-seat 阿麒 ARC-009 §8.1 的設計）。
 * 計算在共用套件 @yz-kit/budget（RES-046 ECO-3）；這裡只放圓展自己的設定：誰是負責人、預設上限與保留、提示文字。
 *
 * - 月份用台灣時間。
 * - 兩份額度：負責人（owner）可以用到整個上限；同事（team）最多用「上限 − 負責人保留」。
 * - 送出前預留 US$0.50：一輪的費用要做完才知道。
 * - 用完的那一份，每月在稽核軌跡記一次。
 */
import {
  addSpendToPool,
  budgetConfig as kitBudgetConfig,
  type BudgetBlock,
  type BudgetConfig,
  type BudgetPool,
  type MonthSpend,
} from "@yz-kit/budget"

export {
  budgetBlock,
  emptySpend,
  nearCapTwoMonths,
  RUN_HEADROOM_MICRO,
  taipeiMonthKey,
  taipeiMonthStart,
  teamCapMicro,
  toUsd,
  WARN_RATIO,
  type BudgetBlock,
  type BudgetConfig,
  type BudgetPool,
  type MonthSpend,
} from "@yz-kit/budget"

/** 負責人的席位：花「負責人」那一份。其他席位花同事那一份。 */
export const OWNER_SEAT = "yz"

export const DEFAULT_MONTHLY_CAP_USD = 150
/** 負責人保留：預設上限的 30%（阿麒是 US$50 裡保留 15）。 */
export const DEFAULT_OWNER_RESERVE_USD = 45

export function poolOfSeat(seatKey: string): BudgetPool {
  return seatKey === OWNER_SEAT ? "owner" : "team"
}

/** 上限與保留（呼叫端傳入環境變數的字串）。保留不會超過上限。 */
export function budgetConfig(env: { cap?: string; reserve?: string }): BudgetConfig {
  return kitBudgetConfig(env, { capUsd: DEFAULT_MONTHLY_CAP_USD, ownerReserveUsd: DEFAULT_OWNER_RESERVE_USD })
}

/** 一則回答的費用加進對應的那一份。 */
export function addSpend(s: MonthSpend, seatKey: string, micro: number): MonthSpend {
  return addSpendToPool(s, poolOfSeat(seatKey), micro)
}

export const BUDGET_TEXT: Record<BudgetBlock, string> = {
  month_total: "這個月的 AI 額度用完了，下個月 1 號（台灣時間）重新開始。",
  month_team: "這個月同事的 AI 額度用完了，下個月 1 號（台灣時間）重新開始。負責人保留的額度不受影響。",
}
