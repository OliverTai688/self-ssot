import "server-only"

import { getYuanzhanSeats } from "@/lib/auth/yuanzhan-actor"
import { isFinanceAssetForAi } from "@/lib/ai/finance-asset"
import { OBJECT_REGISTRY, type RegistryType, type WorkbenchModule } from "@/lib/ai/object-registry"
import { loadOperatingStoreWithPrivacy } from "@/lib/services/operating-store.service"

/**
 * 在物件上問 AI（A-14 · AI-07 · Owner #47）的權限閘門。
 *
 * 順序（先看型別、再看資料，型別層的拒絕不需要讀任何列，也就不會因為「存在／不存在」洩漏內容）：
 *   1. 型別不在物件登錄 → unsupported_object_type
 *   2. 金流物件：成員一律拒絕（不能問、不能當上下文） → finance_object_denied；
 *      任何人要「釘」金流物件 → finance_unpinnable（負責人可以問，但對話不釘在物件上，且走不能分享的金流助理）
 *      金流檔（收據照片、交易憑證、確認文件原檔、信用檔案室；26k · Owner #88）讀到列之後比照同一條
 *   3. 用 viewer 的權限載入 store（畫面上那一份，operating-store-scope.ts），找不到那一列 → object_not_visible。
 *      「不存在」與「你看不到」回同一個代碼、同一句話。
 *      檔案物件（asset）也是同一份範圍：別的專案的檔、非帶領人的機密檔不在成員的 store 裡
 *      （operating-store-scope.ts 的 memberCanSeeAsset），所以一樣回 object_not_visible、不帶檔名。
 *
 * 純粹的型別判斷（objectTypeGate）不碰資料庫，roundtrip 與畫面的檢查都用同一條。
 */

export type AiObjectErrorCode =
  | "bad_request"
  | "unsupported_object_type"
  | "finance_object_denied"
  | "finance_unpinnable"
  | "object_not_visible"
  | "pinned_elsewhere"

/** 錯誤代碼 → HTTP 狀態與給人看的話。訊息刻意不帶物件名稱或內容。 */
export const AI_OBJECT_ERRORS: Record<AiObjectErrorCode, { status: number; message: string }> = {
  bad_request: { status: 400, message: "缺少物件或問題。" },
  unsupported_object_type: { status: 400, message: "這種物件還不能問 AI。" },
  finance_object_denied: { status: 403, message: "金流資料只有負責人能問 AI。" },
  finance_unpinnable: { status: 409, message: "金流物件不能釘對話。" },
  object_not_visible: { status: 404, message: "找不到這個物件，或你沒有權限。" },
  pinned_elsewhere: { status: 409, message: "這個對話釘在別的物件上。" },
}

export class AiObjectError extends Error {
  readonly code: AiObjectErrorCode
  readonly status: number
  constructor(code: AiObjectErrorCode) {
    super(AI_OBJECT_ERRORS[code].message)
    this.code = code
    this.status = AI_OBJECT_ERRORS[code].status
  }
}

/**
 * 金流物件（不能釘、不能當成員的上下文）。物件登錄裡 dataClass＝financial 的型別，
 * 加上之後若登錄進來也一律算金流的集合（合約、期款、發票、報帳、薪資、銀行、收件、帳戶、月結）。
 */
export const FINANCE_OBJECT_TYPES: ReadonlySet<string> = new Set([
  ...Object.values(OBJECT_REGISTRY).filter((d) => d.dataClass === "financial").map((d) => d.type),
  "period", "contract", "term", "invoice", "reimb", "payroll", "bank", "intake", "account",
])

export function isFinanceObjectType(type: string): boolean {
  return FINANCE_OBJECT_TYPES.has(type)
}

export function isRegistryType(type: string): type is RegistryType {
  return Object.prototype.hasOwnProperty.call(OBJECT_REGISTRY, type)
}

export function isOwnerSeat(seatKey: string): boolean {
  return getYuanzhanSeats().some((s) => s.actor === seatKey && s.role === "owner")
}

/** 各模組右側 AI 分段的預設工具組（A-14-b）：專案、營運 → 專案助理；金流 → 金流助理；其他 → 日誌助理。 */
const MODULE_PRESET: Partial<Record<WorkbenchModule, string>> = {
  專案: "project",
  專案對話: "project",
  營運日曆: "project",
  金流: "cashflow",
}

export function presetForObjectType(type: string): string {
  if (!isRegistryType(type)) return "journal"
  return MODULE_PRESET[OBJECT_REGISTRY[type].module] ?? "journal"
}

const OBJECT_REF = /^[A-Za-z0-9_.:#|-]{1,120}$/

/** 型別層的閘門（不讀資料）。wantPin：要不要把對話釘在這個物件上。 */
export function objectTypeGate(type: string, id: string, seatKey: string, wantPin: boolean): void {
  if (!type || !id || !OBJECT_REF.test(id)) throw new AiObjectError("bad_request")
  if (!isRegistryType(type)) throw new AiObjectError("unsupported_object_type")
  if (isFinanceObjectType(type)) {
    if (!isOwnerSeat(seatKey)) throw new AiObjectError("finance_object_denied")
    if (wantPin) throw new AiObjectError("finance_unpinnable")
  }
}

export type ReadableObject = {
  type: RegistryType
  id: string
  label: string
  module: WorkbenchModule
  financial: boolean
  pinnable: boolean
  preset: string
}

type Row = Record<string, unknown>

/** 用 viewer 的權限讀這個物件；讀不到一律 object_not_visible。 */
export async function readableObject(
  actor: { profileId: string; seatKey: string; workspaceId: string },
  type: string,
  id: string,
  opts: { wantPin?: boolean } = {},
): Promise<ReadableObject> {
  objectTypeGate(type, id, actor.seatKey, !!opts.wantPin)
  const def = OBJECT_REGISTRY[type as RegistryType]
  const { store } = await loadOperatingStoreWithPrivacy(actor.workspaceId, actor.profileId)
  const rows = (store as unknown as Record<string, unknown>)[def.storeKey]
  const row = Array.isArray(rows) ? (rows as Row[]).find((r) => r && String(r.id ?? "") === id) : undefined
  if (!row) throw new AiObjectError("object_not_visible")
  // 金流檔（收據照片、交易憑證、確認文件原檔、信用檔案室；26k · Owner #88）：與金流物件同一條——成員不能問，
  // 負責人可以問但不釘（走不能分享的金流助理）
  const financeAsset = def.type === "asset" && isFinanceAssetForAi(row)
  if (financeAsset) {
    if (!isOwnerSeat(actor.seatKey)) throw new AiObjectError("finance_object_denied")
    if (opts.wantPin) throw new AiObjectError("finance_unpinnable")
  }
  let label = id
  try {
    const entry = (def.toCorpus as (r: Row) => { name?: string })(row)
    if (entry?.name) label = String(entry.name).slice(0, 120)
  } catch {
    /* 名稱取不到就用代號 */
  }
  const financial = isFinanceObjectType(type) || financeAsset
  return { type: def.type, id, label, module: def.module, financial, pinnable: !financial, preset: financeAsset ? "cashflow" : presetForObjectType(type) }
}
