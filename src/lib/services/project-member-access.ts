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

import type { Prisma } from "@prisma/client"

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

/**
 * 「專案裡有自己負責的工作」在資料庫上的唯一寫法（26e 安全修正 NB-d）。伺服器端所有「以工作判參與」的查詢
 * （下載授權與專案硬碟的 asset-project-access、雲端資料夾的 drive-route-actor、寫入守門的 operating-commands）
 * 都用這一個，與 store 的 memberProjectIds／memberProjectLevels 同一條：
 *   store 只收有工作台編號的工作（withRef），而且工作要掛在有工作台編號的專案上（issue.p 才不是空的）；
 *   軟刪除的工作由 withSoftDelete 自動排除，兩邊一樣。
 * 少任何一個條件，伺服器就會把「畫面上不參與（金額遮蔽）」的人判成參與，憑證與專案檔因此拿得到。
 */
export function participatingTaskWhere(projectId: string, seatKey: string) {
  return {
    projectId,
    ownerKey: seatKey,
    workbenchRef: { not: null },
    project: { operatingProfile: { is: { workbenchRef: { not: null } } } },
  } satisfies Prisma.ProjectTaskWhereInput
}

export const canViewProject = (level: ProjectAccessLevel) => level !== "none"
export const canEditProjectFiles = (level: ProjectAccessLevel) => level === "owner" || level === "lead" || level === "edit"
/** 機密檔（sensitivity=confidential）只給負責人與這個專案的帶領人。 */
export const canSeeConfidential = (level: ProjectAccessLevel) => level === "owner" || level === "lead"
/**
 * 看得到這個專案的金額（第 26 輪補缺 26h · Owner #84）：交易（金額、對方、憑證）、預算、獎金比例與上限、
 * 期的預算、合約與期款、歸進專案的收據照片。只給負責人、帶領人與「編輯」等級的參與者（含沒設定但有自己負責的工作）；
 * 明確設成「檢視」的成員只看進度、任務、文件——伺服器 store 不送、下載授權回 404，與畫面「金額限參與者查看」一致。
 * 里程碑獎金另有更嚴的一條（只給帶領人，Owner #9／#79，viewer-gate.ts）。
 */
export const canSeeProjectFinance = (level: ProjectAccessLevel) => level === "owner" || level === "lead" || level === "edit"
/**
 * 財務類資料夾（第 26 輪補缺 26k · Owner #86）：專案裡放報價、合約、預算等財務文件的資料夾。裡面的檔與金額同一條
 * （canSeeProjectFinance）：只給負責人、帶領人與「編輯」等級的參與者；明確設成「檢視」的成員看不到（與不存在相同）。
 *
 * 判斷一律看「明確標記」，不靠檔名比對：
 *   - 專案硬碟（project_folders）：資料夾用途 kind＝CONTRACT（合約與報價）或 FINANCE（專案財務）。預設樹的
 *     「合約與報價」就是 CONTRACT。負責人與帶領人可在資料夾設定改用途（改進／改出財務類只有他們能做）。
 *   - 專案雲端資料夾（Google Drive 的 drive_folders）：雲端沒有用途欄，既有資料只能靠名稱——名稱符合
 *     FINANCE_CLOUD_FOLDER_PATTERN（報價、合約、預算、請款、發票、收據、獎金、確認單、財務、帳務、經費、報帳、估價、付款、會計，
 *     英文 contract、quote／quotation、budget、invoice、finance、billing、payment，不分大小寫）就是財務類；
 *     負責人與帶領人可在資料夾面板改標記（finance_lock：true／false 蓋過名稱判斷，null＝照名稱）。
 *   - 財務類資料夾底下的子資料夾一律跟著是財務類（不能被子夾放寬）。
 */
export const FINANCE_FOLDER_KINDS: readonly string[] = ["CONTRACT", "FINANCE"]
export const isFinanceFolderKind = (kind: unknown) => typeof kind === "string" && FINANCE_FOLDER_KINDS.includes(kind)
export const FINANCE_CLOUD_FOLDER_PATTERN = /報價|合約|契約|預算|請款|發票|收據|獎金|確認單|財務|帳務|經費|報帳|估價|付款|會計|[$＄]{3}|contract|quot(?:e|ation)|budget|invoice|financ|billing|payment/i
/** 雲端資料夾的封存區（drive-cloud.service 的 ARCHIVE_FOLDER_NAME）：沒有明確標記時當成財務類——檔案封存後不能因此開給「檢視」成員。 */
export const CLOUD_ARCHIVE_FOLDER_NAME = "_封存"
/**
 * 雲端資料夾自己是不是財務類：有明確標記照標記；沒有就看名稱（封存區一律算）。
 * 專案資料夾本身（root）不看名稱——專案名帶「預算」不代表整個專案都是財務檔；要整個鎖請明確標記。
 */
export const isFinanceCloudFolder = (folder: { name: string; financeLock?: boolean | null }, opts: { root?: boolean } = {}) =>
  typeof folder.financeLock === "boolean"
    ? folder.financeLock
    : !opts.root && (folder.name === CLOUD_ARCHIVE_FOLDER_NAME || FINANCE_CLOUD_FOLDER_PATTERN.test(folder.name))
/**
 * 一棵樹裡實際是財務類的資料夾：自己標成財務（own），或任何一層祖先是。純函式，store 的讀取過濾、
 * 伺服器的下載與清單、雲端資料夾都用這一個。parentId 指向不在清單裡的列就停在那裡（看不到的祖先不算）。
 */
export function financeFolderIds(rows: ReadonlyArray<{ id: string; parentId: string | null; own: boolean }>): Set<string> {
  const byId = new Map(rows.filter((r) => r.id).map((r) => [r.id, r]))
  const memo = new Map<string, boolean>()
  const resolve = (id: string, seen: Set<string>): boolean => {
    if (memo.has(id)) return memo.get(id) as boolean
    const row = byId.get(id)
    if (!row || seen.has(id)) return false
    seen.add(id)
    const out = row.own || (!!row.parentId && resolve(row.parentId, seen))
    memo.set(id, out)
    return out
  }
  const out = new Set<string>()
  for (const id of byId.keys()) if (resolve(id, new Set())) out.add(id)
  return out
}

/** 金流那道門進來的檔（收據照片、交易憑證、節奏表檔）：只有上傳者本人與負責人直接看得到。 */
export const isReceiptAsset = (asset: { origin?: unknown }) => asset.origin === "cashflow"

/**
 * 檔案物件看不看得到（熱修 round-10b B3）。成員的 store（operating-store-scope.ts）、下載簽網址、
 * 專案硬碟、AI 換檔（asset-project-access.ts）都呼叫這一個，不各寫一套：
 *   - 負責人／可切換身分的共用帳號：全部。
 *   - 掛在專案上（projectBound）：參與等級不是 none 才看得到，自己上傳的非機密檔照給；機密檔只給帶領人。
 *     專案對不到（被刪掉、沒有工作台編號）＝等級 none —— 失效即收緊。
 *   - 不屬於任何專案：非機密照給（space／作者另外判斷），機密只給負責人。
 *   - 金流收件的收據照片（origin=cashflow、不在專案上）：只有上傳者本人與負責人（第 26 輪補缺 26e NB1，
 *     與收件匣「成員只讀自己交的」同一條）。交易憑證另由下載授權依交易的可見範圍放行。
 *   - 歸進專案的收據照片：看得到這個專案金額的人（canSeeProjectFinance；「檢視」不算）與上傳者本人（26h · Owner #84）。
 *   - 財務類資料夾裡的檔（financeFolder，26k · Owner #86）：同上一條。
 */
export function canSeeAsset(input: {
  full: boolean
  projectBound: boolean
  level: ProjectAccessLevel
  confidential: boolean
  /** 讀取上算本人：真正的上傳者，或負責人打開的「看其他成員的…」（peer，第 26j／26l 輪）。 */
  isAuthor: boolean
  /**
   * 真正的上傳者本人（isOwnAuthor，不吃 peer）。金額那一層（歸進專案的收據、財務類資料夾）只認這個：
   * peer 是「看得到其他成員的收據／上傳」，不是「看得到專案金額」（26k 安全複驗 SEC4-PEER）。沒給＝不是本人。
   */
  isOwnAuthor?: boolean
  /** 金流收件的收據照片（isReceiptAsset）。沒給＝不是。 */
  receipt?: boolean
  /** 在財務類資料夾裡（financeFolderIds，26k · Owner #86）。沒給＝不是。 */
  financeFolder?: boolean
}): boolean {
  if (input.full) return true
  if (input.receipt && !input.projectBound) return input.isAuthor
  if (!input.projectBound) return !input.confidential
  if (input.confidential) return canSeeConfidential(input.level)
  // 歸進專案的收據照片是金額的一部分（26h · Owner #84）：「檢視」成員看不到，上傳者本人照給（peer 不算本人）
  if (input.receipt) return canSeeProjectFinance(input.level) || input.isOwnAuthor === true
  // 財務類資料夾裡的檔（報價、合約、預算，26k · Owner #86）：與金額同一條，上傳者本人照給（peer 不算本人）
  if (input.financeFolder) return canSeeProjectFinance(input.level) || input.isOwnAuthor === true
  return canViewProject(input.level) || input.isAuthor
}
