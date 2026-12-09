import "server-only"

import { randomUUID } from "node:crypto"

import { isOwnAuthor, ownAuthorWhere, peerMemberWhere, readsAsAuthor } from "@/lib/auth/author-identity"
import { db } from "@/lib/db"
import { assetScopeViewer, canReadAssetInProjectScope, canReadTxnInScope, viewerAuthor, type AssetScopeViewer } from "@/lib/services/asset-project-access"
import { isReceiptAsset } from "@/lib/services/project-member-access"
import { headObject } from "@/lib/storage/object-head"
import { getR2BucketName } from "@/lib/storage/r2-client"
import {
  buildAssetObjectKey,
  canSeatReadAsset,
  canTransitionAsset,
  formatAssetRefCode,
  isWellFormedAssetKey,
  parseAssetRefSeq,
  type AssetKind,
  type AssetOrigin,
} from "@/lib/ui-data/yuanzhan/operating-assets"

export class AssetNotFoundError extends Error {
  constructor(message = "找不到這個檔案。") {
    super(message)
    this.name = "AssetNotFoundError"
  }
}

export class AssetForbiddenError extends Error {
  constructor(message = "沒有權限存取這個檔案。") {
    super(message)
    this.name = "AssetForbiddenError"
  }
}

export class AssetStateError extends Error {
  constructor(message = "這個檔案的狀態不允許這個動作。") {
    super(message)
    this.name = "AssetStateError"
  }
}

/* ------------------------------------------------------------------ */
/* 參考碼                                                              */
/* ------------------------------------------------------------------ */

/**
 * 續號，不從 0 重來。
 *
 * 只取 refCode 這一欄在記憶體裡算最大值，而不是開一張計數器表：兩人份的量級下
 * 這是最少的新機制。列數成長到需要它的時候，這裡換成一張 sequence 表，
 * 呼叫端不用改 —— 這是把它獨立成一個函式的理由。
 *
 * 併發仍可能讓兩個請求算出同一個號；靠 ref_code 的 UNIQUE 擋下來，
 * 呼叫端重試。這與前端計數器的差別在於：撞號會失敗並重試，而不是靜靜寫進兩列同號資料。
 */
export async function nextRefSeq(workspaceId: string): Promise<number> {
  const rows = await db.operatingAsset.findMany({
    where: { workspaceId },
    select: { refCode: true },
  })
  let max = 0
  for (const row of rows) {
    const seq = parseAssetRefSeq(row.refCode)
    if (seq > max) max = seq
  }
  return max + 1
}

/* ------------------------------------------------------------------ */
/* 建列                                                                */
/* ------------------------------------------------------------------ */

export type CreatePendingAssetInput = {
  workspaceId: string
  origin: AssetOrigin
  kind: AssetKind
  extension: string
  displayName: string
  mimeType: string | null
  sizeBytes: number
  space: "team" | "personal"
  authorKey: string | null
  /** 上傳者的 Profile.id（第 26j 輪 · Owner #85）：「本人」以這一欄判斷。 */
  authorProfileId?: string | null
  bornDay?: Date | null
  workbenchRef?: string | null
}

/**
 * 列先建，網址後給。
 *
 * 順序是刻意的：如果先發預簽網址再建列，使用者在兩者之間關掉分頁，R2 就會多一份
 * 沒有任何一列指得到的 bytes —— 那是查不清也算不出來的儲存費。
 * 反過來，先建列最壞的情況是多一列 uploading，孤兒清理掃得到它。
 */
export async function createPendingAsset(input: CreatePendingAssetInput) {
  const bucket = getR2BucketName()
  const now = new Date()

  // 撞號就重算一次號碼再試；三次還撞代表不是併發問題，讓它往上丟。
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const seq = await nextRefSeq(input.workspaceId)
    const refCode = formatAssetRefCode({ origin: input.origin, seq, now })
    const objectKey = buildAssetObjectKey({
      workspaceId: input.workspaceId,
      extension: input.extension,
      uuid: randomUUID(),
      now,
    })

    try {
      return await db.operatingAsset.create({
        data: {
          workspaceId: input.workspaceId,
          refCode,
          kind: input.kind,
          displayName: input.displayName,
          bucket,
          objectKey,
          mimeType: input.mimeType,
          sizeBytes: input.sizeBytes,
          status: "uploading",
          space: input.space,
          authorKey: input.authorKey,
          authorProfileId: input.authorProfileId ?? null,
          origin: input.origin,
          bornDay: input.bornDay ?? null,
          bornAt: now,
          // 工作台那一側用 refCode 當 id，所以 workbenchRef 就是它 ——
          // 一份檔案不該有兩個身分，withRef() 也才撈得到這一列。
          workbenchRef: input.workbenchRef ?? refCode,
        },
      })
    } catch (error) {
      if (isUniqueViolation(error) && attempt < 2) continue
      throw error
    }
  }
  throw new Error("無法指派參考碼，請重試。")
}

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string })?.code === "P2002"
}

/* ------------------------------------------------------------------ */
/* finalize                                                           */
/* ------------------------------------------------------------------ */

export type FinalizeResult =
  | { ok: true; asset: Awaited<ReturnType<typeof createPendingAsset>> }
  | { ok: false; code: "missing" | "size_mismatch"; error: string }

/**
 * 上傳的完成、重試、標失敗只給「發起這次上傳的人」與負責人（第 26l 輪 · 26j 安全驗證 NB1）。
 * 讀得到不等於能動它：團隊空間的檔全員看得到，但別人還在傳的檔不該被別人重開、完成或標成失敗。
 * 本人以上傳者的 Profile 為準（舊列沒有 Profile 退回工作台身分，author-identity.ts）。
 */
function canSettleUpload(asset: { authorKey: string | null; authorProfileId?: string | null }, who: { seatKeys: string[]; profileId?: string | null; isOwnerSeat?: boolean }): boolean {
  if (who.isOwnerSeat) return true
  return isOwnAuthor({ authorKey: asset.authorKey, authorProfileId: asset.authorProfileId ?? null }, { profileId: who.profileId ?? null, seatKeys: who.seatKeys })
}

/**
 * 只有 HeadObject 對得起來，狀態才會變 ready。
 *
 * 大小對不上就是 failed：截斷的檔案比沒有檔案更糟 —— 後者看得出來，前者會被當成好的。
 */
export async function finalizeAsset(params: {
  workspaceId: string
  assetId: string
  seatKeys: string[]
  profileId?: string | null
  isOwnerSeat?: boolean
}): Promise<FinalizeResult> {
  const asset = await db.operatingAsset.findFirst({
    where: { id: params.assetId, workspaceId: params.workspaceId, deletedAt: null },
  })
  if (!asset) throw new AssetNotFoundError()
  if (!canSeatReadAsset(asset, { workspaceId: params.workspaceId, seatKeys: params.seatKeys, profileId: params.profileId })) {
    throw new AssetForbiddenError()
  }
  if (!canSettleUpload(asset, params)) throw new AssetForbiddenError("只有上傳的人或負責人可以完成這次上傳。")
  if (asset.status === "ready") {
    // 重送 finalize 不是錯誤：網路重試會造成這件事。回報現狀即可。
    return { ok: true, asset }
  }
  if (!canTransitionAsset("uploading", "ready") || asset.status !== "uploading") {
    throw new AssetStateError()
  }

  const head = await headObject(asset.bucket, asset.objectKey)
  if (!head) {
    await db.operatingAsset.update({ where: { id: asset.id }, data: { status: "failed" } })
    return { ok: false, code: "missing", error: "檔案沒有傳上去，請重試。" }
  }
  if (asset.sizeBytes != null && head.bytes !== asset.sizeBytes) {
    await db.operatingAsset.update({ where: { id: asset.id }, data: { status: "failed" } })
    return {
      ok: false,
      code: "size_mismatch",
      error: "檔案傳到一半就中斷了（" + head.bytes + " / " + asset.sizeBytes + " bytes），請重試。",
    }
  }

  const updated = await db.operatingAsset.update({
    where: { id: asset.id },
    data: {
      status: "ready",
      sizeBytes: head.bytes,
      contentHash: head.etag,
      // 副檔名是前端送的，可以偽造；R2 回報的 ContentType 至少是實際存進去的那一個。
      mimeType: head.contentType ?? asset.mimeType,
    },
  })
  return { ok: true, asset: updated }
}

/**
 * 重試：同一列、同一個參考碼、同一個 object key，只是重新開放上傳。
 *
 * 參考碼不能換 —— 日誌那一行存的就是它，換了那張卡片就指向一筆不存在的檔案（RES-018）。
 * key 也不換：單次 PUT 是整份取代，傳到一半中斷不會留下半份 bytes；
 * 換 key 反而會在「其實傳上去了、只是 finalize 沒回來」的情況下留下一份沒有列指得到的檔案。
 */
export async function reopenAssetUpload(params: {
  workspaceId: string
  assetId: string
  seatKeys: string[]
  profileId?: string | null
  isOwnerSeat?: boolean
}) {
  const asset = await db.operatingAsset.findFirst({
    where: { id: params.assetId, workspaceId: params.workspaceId, deletedAt: null },
  })
  if (!asset) throw new AssetNotFoundError()
  if (!canSeatReadAsset(asset, { workspaceId: params.workspaceId, seatKeys: params.seatKeys, profileId: params.profileId })) {
    throw new AssetForbiddenError()
  }
  if (!canSettleUpload(asset, params)) throw new AssetForbiddenError("只有上傳的人或負責人可以重新上傳這個檔。")
  // 還停在 uploading 也收：分頁被關掉、連 failed 都來不及回報時就是這個狀態。
  if (asset.status === "ready") throw new AssetStateError("這個檔案已經上傳完成。")
  if (asset.status === "failed" && !canTransitionAsset("failed", "uploading")) throw new AssetStateError()

  return db.operatingAsset.update({ where: { id: asset.id }, data: { status: "uploading" } })
}

/** 顯示名稱的上限。名稱是給人看的標籤，不是檔名；參考碼與 object key 都不會因改名而變。 */
export const ASSET_NAME_MAX = 120

/**
 * 改檔案的顯示名稱（日誌卡片上點兩下改名）。
 *
 * 只有作者與公司負責人（OWNER 席位）可以改 —— 與前端 objCanRename 同一條規則。
 * 讀得到不等於改得了：team 空間的檔案全員看得到，但名稱是作者給的。
 * 只動 display_name；參考碼（日誌與引用存的那一個）與 object key 都不變（RES-018）。
 */
export async function renameAsset(params: {
  workspaceId: string
  assetId: string
  name: string
  authorKey: string
  /** 第 26j 輪：本人以 Profile 為準（舊列退回 authorKey） */
  profileId: string
  isOwnerSeat: boolean
}) {
  const name = params.name.replace(/\s+/g, " ").trim().slice(0, ASSET_NAME_MAX)
  if (!name) return { ok: false as const, code: "empty_name", error: "名稱不能是空的。" }
  const asset = await db.operatingAsset.findFirst({
    where: { id: params.assetId, workspaceId: params.workspaceId, deletedAt: null },
  })
  if (!asset) throw new AssetNotFoundError()
  if (!isOwnAuthor(asset, { profileId: params.profileId, seatKeys: [params.authorKey] }) && !params.isOwnerSeat) throw new AssetForbiddenError()
  const updated = await db.operatingAsset.update({ where: { id: asset.id }, data: { displayName: name } })
  return { ok: true as const, asset: updated }
}

/**
 * 私人檔改成團隊可見（日誌 AI 附件「存進文件庫 · 團隊」）。
 * 只有上傳者本人能做：把別人的私人檔公開，等於替對方決定誰看得到。負責人席位也不例外。
 * 只能往團隊改、不能改回私人 —— 已經被同事看過、引用過的檔案，收回只會讓那些引用變成空白。
 */
export async function shareAssetToTeam(params: { workspaceId: string; assetId: string; authorKey: string; profileId: string }) {
  const asset = await db.operatingAsset.findFirst({
    where: { id: params.assetId, workspaceId: params.workspaceId, deletedAt: null, status: "ready" },
  })
  if (!asset) throw new AssetNotFoundError()
  if (!isOwnAuthor(asset, { profileId: params.profileId, seatKeys: [params.authorKey] })) throw new AssetForbiddenError()
  if (asset.space === "team") return asset
  return db.operatingAsset.update({ where: { id: asset.id }, data: { space: "team" } })
}

/** RES-044 FIN-8：信用檔案室的分類。負責人整理對外信用文件用；空字串＝移出信用檔案室。 */
export const CREDIT_CATEGORIES = ["company", "tax", "bank", "contract", "report"] as const
export async function setAssetCreditCategory(params: {
  workspaceId: string
  assetId: string
  category: string
  isOwnerSeat: boolean
}) {
  if (!params.isOwnerSeat) throw new AssetForbiddenError()
  const category = params.category.trim()
  if (category && !(CREDIT_CATEGORIES as readonly string[]).includes(category)) {
    return { ok: false as const, code: "bad_category", error: "不認得的信用檔案分類。" }
  }
  const asset = await db.operatingAsset.findFirst({
    where: { id: params.assetId, workspaceId: params.workspaceId, deletedAt: null },
  })
  if (!asset) throw new AssetNotFoundError()
  const updated = await db.operatingAsset.update({
    where: { id: asset.id },
    data: { creditCategory: category || null },
  })
  return { ok: true as const, asset: updated }
}

export async function failAsset(params: { workspaceId: string; assetId: string; seatKeys: string[]; profileId?: string | null; isOwnerSeat?: boolean }) {
  // 第 26l 輪：只有上傳的人與負責人能把它標成失敗；找不到、看不到、別人的一律當作沒這回事（不透露存在與否）
  const asset = await db.operatingAsset.findFirst({
    where: { id: params.assetId, workspaceId: params.workspaceId, status: "uploading", deletedAt: null },
    select: { id: true, workspaceId: true, space: true, authorKey: true, authorProfileId: true },
  })
  if (!asset) return
  if (!canSeatReadAsset(asset, { workspaceId: params.workspaceId, seatKeys: params.seatKeys, profileId: params.profileId })) return
  if (!canSettleUpload(asset, params)) throw new AssetForbiddenError("只有上傳的人或負責人可以取消這次上傳。")
  await db.operatingAsset.updateMany({
    where: { id: asset.id, workspaceId: params.workspaceId, status: "uploading" },
    data: { status: "failed" },
  })
}

/* ------------------------------------------------------------------ */
/* 下載授權                                                            */
/* ------------------------------------------------------------------ */

export type DownloadGrant = {
  bucket: string
  objectKey: string
  /** 資產列上的顯示名稱。舊檔案（文件庫版本、憑證、收件匣）沒有那一列，所以沒有。 */
  displayName?: string
}

/**
 * 「這個 key 你讀不讀得到」的唯一判定點。
 *
 * 在這之前，這條路只檢查 key 開頭是不是 `operating/` —— 任何有席位的人拿到 key
 * 就能換到下載網址，包含別人 space:'personal' 的私人文件。
 *
 * 新檔案走 operating_assets 那一列，規則與文件庫讀取一致（team 全員可見、
 * personal 只有作者）。舊檔案（文件庫版本、憑證、收件匣）沒有那一列，
 * 所以改為「找得到引用它的那一列，而且那一列你看得到」才放行 ——
 * 找不到任何引用的 key 一律拒絕，而不是像以前那樣放行。
 */
export async function resolveDownloadGrant(params: {
  workspaceId: string
  objectKey: string
  seatKeys: string[]
  isOwnerSeat: boolean
  /** 專案範圍（熱修 B3）：別的專案的檔、非帶領人的機密檔回 404，不簽網址 */
  profileId: string
}): Promise<DownloadGrant> {
  const { workspaceId, objectKey, seatKeys } = params
  if (!isWellFormedAssetKey(objectKey)) throw new AssetNotFoundError("無效的檔案位置。")
  const viewer = await assetScopeViewer(workspaceId, params.profileId)

  // 新資產表的查詢是新路徑的入口，但它失敗不該把底下三條舊路徑一起帶走。
  //
  // 2026-09-28 正式站就是這樣壞的：operating_assets 的 migration 還沒套用
  // （deploy 流程當時不跑 migration），這一行直接丟 P2021，
  // 於是每一張既有憑證 —— 文件庫、交易附件、收件匣 —— 全部讀不到，
  // 而那三條相容路徑本來就是為了讓它們繼續讀得到才寫的。
  //
  // 只吞基礎設施層的錯誤：查得到列但沒有權限，仍然是拒絕，不會往下改用團隊層級的舊路徑。
  let asset: Awaited<ReturnType<typeof db.operatingAsset.findFirst>> = null
  try {
    asset = await db.operatingAsset.findFirst({
      where: { workspaceId, objectKey, deletedAt: null },
    })
  } catch (error) {
    console.error("[operating-assets] 資產表查詢失敗，改走既有檔案的相容路徑", error)
  }
  if (asset) {
    if (!canSeatReadAsset(asset, { workspaceId, seatKeys, profileId: params.profileId })) throw new AssetForbiddenError()
    // 金流收件的收據照片（第 26 輪補缺 26e NB1；不在專案上——歸進專案的照專案規則，與 canSeeAsset／store 同一條）：
    // 只有上傳者本人與負責人。其他人一律與「不存在」同一個回應（404，不是 403），拿到別人的 key 也判斷不出在不在。
    // 例外兩條：(1) 它已經成了交易憑證，看得到那筆交易的人；(2) 它是自己那筆收件的照片（負責人替成員換照片時，
    // 新照片的上傳者是負責人）。成員不能把別人的 key 放進自己的收件（operating-commands 的 applyIntakeItem 擋），
    // 交易只有負責人寫，所以這兩條洗不進來。
    // 第 26j 輪（Owner #85）：「本人」以上傳者的 Profile 為準；負責人打開「看其他成員的收據與收件」的成員也算（只讀）。
    if (isReceiptAsset(asset) && !asset.projectId && !params.isOwnerSeat && !viewer.full && !readsAsAuthor(asset, viewerAuthor(viewer), "receipts")) {
      if (!(await txnAttachmentVisible(workspaceId, objectKey, viewer)) && !(await ownIntakeHasKey(workspaceId, objectKey, viewer))) {
        throw new AssetNotFoundError()
      }
      return { bucket: asset.bucket, objectKey: asset.objectKey, displayName: asset.displayName }
    }
    // 別的專案的檔與機密檔：與「不存在」同一個回應，不帶檔名
    if (!(await canReadAssetInProjectScope(asset, viewer))) throw new AssetNotFoundError()
    return { bucket: asset.bucket, objectKey: asset.objectKey, displayName: asset.displayName }
  }

  const bucket = getR2BucketName()

  // 舊路徑一：文件庫版本。可見性條件與 loadOperatingStore() 讀文件庫時同一條。
  const libraryFiles = await db.operatingLibraryFile.findMany({
    where: { workspaceId, OR: [{ space: "team" }, ...ownAuthorWhere({ profileId: params.profileId, seatKeys })] },
    select: { versions: true },
  })
  if (libraryFiles.some((file) => jsonHasObjectKey(file.versions, objectKey))) {
    return { bucket, objectKey }
  }

  // 舊路徑二：金流憑證。交易是團隊層級的資料，沒有 personal 維度。
  const txns = await db.operatingTransaction.findMany({
    where: { workspaceId },
    select: { attachments: true, projectRef: true },
  })
  const txn = txns.find((row) => jsonHasObjectKey(row.attachments, objectKey))
  if (txn) {
    // 成員只拿得到參與專案的交易附件（與 store 的 txns 過濾同一條）
    if (!(await canReadTxnInScope(txn.projectRef, viewer))) throw new AssetNotFoundError()
    return { bucket, objectKey }
  }

  // 舊路徑三：收件匣。成員只讀得到自己交的，負責人讀全部（與 store 的讀取規則一致）。
  const intake = await db.operatingIntakeItem.findMany({
    where: {
      workspaceId,
      ...(params.isOwnerSeat || viewer.full ? {} : { OR: intakeReadWhere(viewer) }),
    },
    select: { file: true },
  })
  if (intake.some((item) => jsonHasObjectKey(item.file, objectKey))) {
    return { bucket, objectKey }
  }

  throw new AssetNotFoundError()
}

/** 這個 key 是不是某一筆交易的憑證，而且那筆交易這個檢視者看得到。 */
async function txnAttachmentVisible(workspaceId: string, objectKey: string, viewer: AssetScopeViewer): Promise<boolean> {
  const txns = await db.operatingTransaction.findMany({
    where: { workspaceId },
    select: { attachments: true, projectRef: true },
  })
  // 同一個 key 掛在多筆交易上：任一筆看得到就放行（結果不取決於列的順序）
  for (const txn of txns) {
    if (jsonHasObjectKey(txn.attachments, objectKey) && (await canReadTxnInScope(txn.projectRef, viewer))) return true
  }
  return false
}

/**
 * 成員讀得到的收件（第 26j 輪 · Owner #85）：自己交的（Profile；舊列退回席位），
 * 負責人打開「看其他成員的收據與收件」時再加其他成員的。與 store 的收件讀取同一條。
 */
export function intakeReadWhere(viewer: AssetScopeViewer): Array<Record<string, unknown>> {
  const fields = { key: "actorKey", pid: "actorProfileId" } as const
  const own = ownAuthorWhere({ profileId: viewer.profileId, seatKeys: viewer.seatKey ? [viewer.seatKey] : [] }, fields)
  if (!own.length) return [{ id: { in: [] } }]
  return viewer.peer.includes("receipts") ? [...own, peerMemberWhere(fields)] : own
}

/** 這個 key 是不是這位檢視者讀得到的那筆收件（未刪除；自己的，或負責人打開的其他成員的）的照片。 */
async function ownIntakeHasKey(workspaceId: string, objectKey: string, viewer: AssetScopeViewer): Promise<boolean> {
  const items = await db.operatingIntakeItem.findMany({
    where: { workspaceId, deletedAt: null, OR: intakeReadWhere(viewer) },
    select: { file: true },
  })
  return items.some((item) => jsonHasObjectKey(item.file, objectKey))
}

/** JSON 欄位可能是物件也可能是陣列，兩種都要看；型別不對就是沒有。 */
function jsonHasObjectKey(value: unknown, objectKey: string): boolean {
  if (!value) return false
  const entries = Array.isArray(value) ? value : [value]
  return entries.some(
    (entry) =>
      entry != null &&
      typeof entry === "object" &&
      (entry as { objectKey?: unknown }).objectKey === objectKey
  )
}

/* ------------------------------------------------------------------ */
/* 孤兒                                                                */
/* ------------------------------------------------------------------ */

export async function listStaleUploadingAssets(params: { workspaceId?: string; before: Date }) {
  return db.operatingAsset.findMany({
    where: {
      status: "uploading",
      updatedAt: { lt: params.before },
      ...(params.workspaceId ? { workspaceId: params.workspaceId } : {}),
    },
    orderBy: { updatedAt: "asc" },
  })
}
