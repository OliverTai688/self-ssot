/**
 * 專案參與者與權限（Owner 2026-12-05 決定，原型遷移清單 PROJ-03）。
 *
 * Owner：「雲端資料夾限參與專案的人，但是要確有一個地方負責人可以隨時調整參與專案的人和權限」。
 *
 * 在這之前，「參與」只能推導：專案負責人（帶領人），或專案裡有自己負責的工作。負責人沒有地方
 * 直接把人加進來或拿掉。現在專案設定多一份對照 `memberAccess`（席位 → view｜edit），只有負責人能改：
 *
 *   - owner：負責人席位（yz），所有專案。
 *   - lead：這個專案的帶領人（Project.ownerId）。
 *   - 明確設定的：照設定（view 只能看；edit 可以整理專案硬碟、雲端資料夾、階段）。
 *   - 沒設定、但有自己負責的工作：edit（沿用原本的推導，不因為多了這份表就把人擋在外面）。
 *   - 其他：none。
 *
 * 純函式，伺服器（寫入守門、雲端資料夾路由、讀取過濾）與檢查腳本共用同一條。
 */

export type MemberLevel = "view" | "edit"
export type ProjectAccessLevel = "owner" | "lead" | "edit" | "view" | "none"

const LEVELS = new Set<MemberLevel>(["view", "edit"])

/** 只留 { 席位: view|edit }，其他鍵與值一律丟掉。席位清單有給就只留清單裡的。 */
export function normalizeMemberAccess(value: unknown, seats?: readonly string[]): Record<string, MemberLevel> {
  const out: Record<string, MemberLevel> = {}
  if (!value || typeof value !== "object" || Array.isArray(value)) return out
  for (const [seat, level] of Object.entries(value as Record<string, unknown>)) {
    if (!/^[a-z][a-z0-9_-]{0,31}$/.test(seat)) continue
    if (seats && !seats.includes(seat)) continue
    if (typeof level === "string" && LEVELS.has(level as MemberLevel)) out[seat] = level as MemberLevel
  }
  return out
}

export function projectAccessLevel(input: {
  isOwner: boolean
  lead: boolean
  hasTask: boolean
  explicit?: MemberLevel | null
}): ProjectAccessLevel {
  if (input.isOwner) return "owner"
  if (input.lead) return "lead"
  if (input.explicit) return input.explicit
  if (input.hasTask) return "edit"
  return "none"
}

export const canViewProject = (level: ProjectAccessLevel) => level !== "none"
export const canEditProjectFiles = (level: ProjectAccessLevel) => level === "owner" || level === "lead" || level === "edit"
/** 機密檔（sensitivity=confidential）只給負責人與這個專案的帶領人。 */
export const canSeeConfidential = (level: ProjectAccessLevel) => level === "owner" || level === "lead"

/**
 * 檔案物件看不看得到（熱修 round-10b B3）。成員的 store（operating-store-scope.ts）、下載簽網址、
 * 專案硬碟、AI 換檔（asset-project-access.ts）都呼叫這一個，不各寫一套：
 *   - 負責人／可切換身分的共用帳號：全部。
 *   - 掛在專案上（projectBound）：參與等級不是 none 才看得到，自己上傳的非機密檔照給；機密檔只給帶領人。
 *     專案對不到（被刪掉、沒有工作台編號）＝等級 none —— 失效即收緊。
 *   - 不屬於任何專案：非機密照給（space／作者另外判斷），機密只給負責人。
 */
export function canSeeAsset(input: {
  full: boolean
  projectBound: boolean
  level: ProjectAccessLevel
  confidential: boolean
  isAuthor: boolean
}): boolean {
  if (input.full) return true
  if (!input.projectBound) return !input.confidential
  if (input.confidential) return canSeeConfidential(input.level)
  return canViewProject(input.level) || input.isAuthor
}
