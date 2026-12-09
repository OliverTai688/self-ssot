import "server-only"

import { getYuanzhanSeats } from "@/lib/auth/yuanzhan-actor"

/**
 * 公司 AI 的金流檔排除（第 26 輪補缺 26k · Owner #88）。
 *
 * 「金流檔」與個人 AI 的附件排除同一個定義（personal-ai-store.service.ts 的 FINANCE_ORIGINS＋入帳分類）：
 *   - origin = cashflow：收據照片、交易憑證、節奏表檔（金流那道門進來的）
 *   - origin = artifact：確認文件的定稿原檔（獎金單、預算單…）
 *   - 有入帳分類（信用檔案室：公司、稅務、銀行、合約、報表）
 *
 * 公司 AI 對非負責人（伺服器端席位不是負責人）一律不讀、不列、不引用：語料（search_objects／read_file）、在物件上問 AI（ai/objects）、
 * 附件換檔（attachments.ts）、對話引用與讀過的資料（redactUnreadableAssets）。負責人照常。
 * 共享對話（每個席位都讀得到答案）也一律不帶，負責人問也一樣。
 * 純判斷，store 的列（credit）與資料庫的列（creditCategory）都吃。
 */
const FINANCE_ORIGINS = new Set(["cashflow", "artifact"])

export function isFinanceAssetForAi(asset: { origin?: unknown; credit?: unknown; creditCategory?: unknown }): boolean {
  if (typeof asset.origin === "string" && FINANCE_ORIGINS.has(asset.origin)) return true
  const credit = asset.creditCategory ?? asset.credit
  return typeof credit === "string" && credit.trim() !== ""
}

/**
 * 席位是不是負責人：伺服器端解析出的席位代號（resolveYuanzhanSeat → seat.actor）角色是 owner。
 * 共用帳號（可切換身分）在伺服器端的席位就是 yz（owner），所以照負責人處理，與其他權限一致；畫面上「切成 Lily 的視角」
 * 只改畫面，不改伺服器端身分。只有真正的成員席位（actor 不是 owner）排除。
 * 刻意不把「canSwitchActor 的成員席位」當負責人：席位以代號（actor）比對，那會連同一個代號的真正成員一起放行。
 */
export function isOwnerSeatKey(seatKey: string | null | undefined): boolean {
  return !!seatKey && getYuanzhanSeats().some((s) => s.actor === seatKey && s.role === "owner")
}

/** 這位提問者的公司 AI 要不要把這個檔當成不存在。 */
export function companyAiHidesAsset(asset: { origin?: unknown; credit?: unknown; creditCategory?: unknown }, seatKey: string | null | undefined): boolean {
  return !isOwnerSeatKey(seatKey) && isFinanceAssetForAi(asset)
}
