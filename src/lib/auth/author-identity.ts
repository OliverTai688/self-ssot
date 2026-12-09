/**
 * 成員身分分開（第 26j 輪 · Owner #85；設計 AUT-011）。
 *
 * 工作台身分（authorKey／actorKey）：26j 時所有成員都是 'lily'；第 26l 輪（Owner #90）起每位成員有自己的代號
 * （yuanzhan-actor.ts 的 seatPersonKey）。以作者為界的東西（收據照片、上傳的檔、收件、私人文件）仍以
 * 「上傳者的 Profile.id」為最後判準：
 *
 *   - 列上有 Profile.id：只有那個 Profile 是本人。
 *   - 列上沒有（舊列；遷移時對不到唯一的成員）：退回工作台身分比對——與遷移前完全一樣，
 *     沒有人因此多看到、也沒有人突然看不到自己的。
 *
 * 負責人可以替某位成員打開「看其他成員的…」（peerAccess）。只放寬讀取：
 *   - receipts：其他成員的收據照片（金流那道門進來的檔）與收件。
 *   - uploads：其他成員上傳的其他檔（「自己上傳的照給」那一條）。
 * 私人空間的東西（space=personal）不在可開的範圍：負責人自己也看不到，不能替別人打開。
 * 負責人（'yz'）寫的列不算「其他成員的」。
 *
 * 純函式、不碰資料庫，伺服器各授權點與檢查腳本共用同一條。
 */

export const OWNER_ACTOR_KEY = "yz"

export const PEER_ACCESS_KINDS = ["receipts", "uploads"] as const
export type PeerAccessKind = (typeof PEER_ACCESS_KINDS)[number]

/** 只留認得的類別、去重、固定順序；其他值一律丟掉（失效即收緊）。 */
export function normalizePeerAccess(value: unknown): PeerAccessKind[] {
  if (!Array.isArray(value)) return []
  const set = new Set(value.filter((v): v is PeerAccessKind => typeof v === "string" && (PEER_ACCESS_KINDS as readonly string[]).includes(v)))
  return PEER_ACCESS_KINDS.filter((kind) => set.has(kind))
}

/** 一列的作者：工作台身分＋（新列才有的）Profile.id。 */
export type AuthorStamp = { authorKey: string | null; authorProfileId?: string | null }

/** 檢視者：登入的 Profile.id 與工作台身分。profileId 沒給＝只能比對舊列。 */
export type AuthorViewer = { profileId?: string | null; seatKeys: readonly string[]; peer?: readonly PeerAccessKind[] }

/** 這一列是不是檢視者本人寫的。 */
export function isOwnAuthor(row: AuthorStamp, viewer: AuthorViewer): boolean {
  if (row.authorProfileId) return !!viewer.profileId && row.authorProfileId === viewer.profileId
  return !!row.authorKey && viewer.seatKeys.includes(row.authorKey)
}

/** 這一列是其他成員寫的（不是負責人的、不是自己的）。 */
export function isPeerMemberRow(row: AuthorStamp, viewer: AuthorViewer): boolean {
  return !!row.authorKey && row.authorKey !== OWNER_ACTOR_KEY && !isOwnAuthor(row, viewer)
}

/**
 * 讀取時算不算「本人」：本人，或負責人替這位檢視者打開了這一類、而且這一列是其他成員的。
 * 只能用在讀取判斷；寫入守門一律用 isOwnAuthor。
 */
export function readsAsAuthor(row: AuthorStamp, viewer: AuthorViewer, kind: PeerAccessKind): boolean {
  if (isOwnAuthor(row, viewer)) return true
  return !!viewer.peer?.includes(kind) && isPeerMemberRow(row, viewer)
}

/**
 * 「本人」的 Prisma 條件（欄位名可換：資產與文件庫是 authorKey／authorProfileId，收件是 actorKey／actorProfileId）。
 * 有 Profile.id 的列比 Profile；舊列（NULL）比工作台身分。
 */
export function ownAuthorWhere(
  viewer: { profileId?: string | null; seatKeys: readonly string[] },
  fields: { key: "authorKey" | "actorKey"; pid: "authorProfileId" | "actorProfileId" } = { key: "authorKey", pid: "authorProfileId" },
): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = []
  if (viewer.profileId) out.push({ [fields.pid]: viewer.profileId })
  if (viewer.seatKeys.length) out.push({ [fields.pid]: null, [fields.key]: { in: [...viewer.seatKeys] } })
  return out
}

/** 「其他成員寫的」的 Prisma 條件（負責人打開 peerAccess 時才用）。 */
export function peerMemberWhere(fields: { key: "authorKey" | "actorKey" } = { key: "authorKey" }): Record<string, unknown> {
  return { [fields.key]: { not: OWNER_ACTOR_KEY } }
}
