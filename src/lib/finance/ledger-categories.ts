/**
 * 帳本類別的固定清單（CASH-12）。伺服器與工作台讀同一份：
 *   - 伺服器：operating-commands.service.ts 的 applyTransaction 只收清單內的類別；
 *   - 工作台：凍結原型裡的 `CATS`（runtime.js）。兩邊一致由 scripts/check-finance-close.mts 檢查，
 *     清單要改就兩邊一起改，檢查會擋下不一致。
 */
export const LEDGER_CATEGORIES = ["收入", "外包", "素材", "工具", "金流", "媒體", "場地", "其他"] as const

export type LedgerCategory = (typeof LEDGER_CATEGORIES)[number]

export function isLedgerCategory(value: unknown): value is LedgerCategory {
  return typeof value === "string" && (LEDGER_CATEGORIES as readonly string[]).includes(value)
}
