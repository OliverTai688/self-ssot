import "server-only"

import { createHash } from "node:crypto"

import type { Prisma } from "@prisma/client"

import { renderArtifactDocx } from "@/lib/finance/artifact-docx"
import { FACT_FIELDS, isArtifactKind } from "@/lib/finance/confirmation-layer"
import type { VaultStore } from "@/lib/drive/vault-store"
import { artifactObjectKey, artifactVaultStore, DOCX_MIME } from "@/lib/services/artifact-vault"

/**
 * 定稿封存（第 26 輪補缺 26k · Owner #89）：確認文件「全部欄位確認完」（定稿，status → confirmed）的當下，
 * 把那一版的原檔封進只新增的保險庫，並在狀態紀錄（history，只追加）記下 { key, sha256, source }，爭議時對照。
 *
 *   - 原檔已在保險庫（第 43 輪起上傳定稿就存了）：讀回來核對雜湊，一致就記那個 key（source＝original），不再寫。
 *   - 原檔不在保險庫（第 43 輪前上傳、只存了雜湊；或保險庫讀不到、雜湊對不上）：用這一版讀回、確認過的值
 *     依系統範本重製一份 Word，寫進保險庫（source＝rendered），並登記一列 OperatingAsset（status＝vault）。
 *   - 同一版已經封過（history 裡已有這一版的 seal）：回傳原本那一筆，不再寫——重複定稿不覆寫。
 *   - 保險庫只有 has／put／get，沒有覆寫與刪除；key 以內容雜湊命名（同內容同 key，put 遇到既有 key 是無作用）。
 *   - 寫不進保險庫就丟錯：這次確認整筆不成立（交易回滾），稍後再確認——不留下「已定稿卻沒有原檔」的狀態。
 *
 * 環境：正式站用 R2；本機與拋棄式 DB 用本機資料夾（artifact-vault.ts 的判斷，不在這裡改）。
 */

export type ArtifactSeal = { key: string; sha256: string; source: "original" | "rendered" }

export class ArtifactSealError extends Error {}

type SealArtifact = {
  id: string
  workspaceId: string
  kind: string
  subjectRef: string
  seatKey: string | null
  itemRef: string | null
  period: string
  title: string
  history: unknown
}

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex")

/** history 裡這一版已經封過的那一筆（沒有＝null）。 */
export function sealOf(history: unknown, versionSeq: number): ArtifactSeal | null {
  if (!Array.isArray(history)) return null
  for (const h of history as Array<Record<string, unknown>>) {
    const seal = h && h.versionSeq === versionSeq && h.seal && typeof h.seal === "object" ? (h.seal as Record<string, unknown>) : null
    if (seal && typeof seal.key === "string" && typeof seal.sha256 === "string") {
      return { key: seal.key, sha256: seal.sha256, source: seal.source === "rendered" ? "rendered" : "original" }
    }
  }
  return null
}

export async function sealConfirmedArtifact(
  tx: Prisma.TransactionClient,
  input: { artifact: SealArtifact; versionSeq: number; actorKey: string; store?: VaultStore },
): Promise<ArtifactSeal> {
  const { artifact, versionSeq } = input
  const already = sealOf(artifact.history, versionSeq)
  if (already) return already
  // 補跑腳本（scripts/seal-legacy-artifacts.mts）明確指定保險庫；請求路徑照 artifact-vault 的環境判斷
  const store = input.store ?? artifactVaultStore()
  const ext = await tx.artifactExtraction.findFirst({ where: { artifactId: artifact.id, versionSeq }, select: { assetId: true, fileSha256: true, fields: true } })
  if (!ext) throw new ArtifactSealError("找不到這一版讀回的內容，不能定稿。")

  // 一、原檔已在保險庫：核對雜湊
  if (ext.assetId) {
    const asset = await tx.operatingAsset.findFirst({ where: { id: ext.assetId, workspaceId: artifact.workspaceId, origin: "artifact" }, select: { bucket: true, objectKey: true, contentHash: true } })
    const expected = ext.fileSha256 ?? asset?.contentHash ?? null
    if (asset && expected && asset.bucket === store.bucket && asset.objectKey === artifactObjectKey(artifact.workspaceId, expected)) {
      const bytes = await store.get(asset.objectKey).catch(() => null)
      if (bytes && sha256(bytes) === expected) return { key: asset.objectKey, sha256: expected, source: "original" }
    }
  }

  // 二、重製：這一版讀回（確認過）的值填進系統範本
  if (!isArtifactKind(artifact.kind)) throw new ArtifactSealError("不認得的文件類型，不能定稿。")
  const values: Record<string, number | string | null> = {}
  for (const f of Array.isArray(ext.fields) ? (ext.fields as Array<Record<string, unknown>>) : []) {
    if (typeof f?.key === "string" && (typeof f.value === "number" || typeof f.value === "string")) values[f.key] = f.value
  }
  // 當時確認的值（#97）：掛在這份文件、這一版的確認值蓋過讀回值（人工值確認的欄位，重製檔顯示確認值）；
  // 同一欄有好幾筆時取最後確認的那一筆
  const facts = await tx.confirmedFact.findMany({
    where: { workspaceId: artifact.workspaceId, sourceId: artifact.id, OR: [{ versionSeq }, { versionSeq: null }] },
    orderBy: { confirmedAt: "asc" },
    select: { field: true, value: true },
  })
  for (const f of facts) {
    const def = (FACT_FIELDS as Record<string, { kind: string; key: string }>)[f.field]
    if (def && def.kind === artifact.kind) values[def.key] = f.value
  }
  const bytes = renderArtifactDocx({ kind: artifact.kind, title: artifact.title, project: artifact.subjectRef, seat: artifact.seatKey, item: artifact.itemRef, period: artifact.period, values })
  const sha = sha256(bytes)
  const key = artifactObjectKey(artifact.workspaceId, sha)
  try {
    await store.put(key, bytes, DOCX_MIME)
  } catch (error) {
    console.error("[artifact-final-seal] vault put failed", error instanceof Error ? error.message : error)
    throw new ArtifactSealError("原檔沒存進保險庫，這次沒有定稿，請再試一次。")
  }
  const found = await tx.operatingAsset.findFirst({ where: { bucket: store.bucket, objectKey: key }, select: { id: true } })
  // 資產代號以雜湊前 24 碼命名：撞到別的保險庫（另一個 bucket）的同一列時，也回 #96 的說明句（不是通用失敗）
  const clash = !found && (await tx.operatingAsset.findUnique({ where: { refCode: `AST-ARTF-${sha.slice(0, 24)}` }, select: { id: true } }))
  if (clash) throw new ArtifactSealError("原檔沒存進保險庫，這次沒有定稿，請再試一次。")
  if (!found) {
    await tx.operatingAsset.create({
      data: {
        workspaceId: artifact.workspaceId,
        refCode: `AST-ARTF-${sha.slice(0, 24)}`,
        kind: "doc",
        displayName: `${artifact.title}（定稿重製）.docx`,
        bucket: store.bucket,
        objectKey: key,
        mimeType: DOCX_MIME,
        sizeBytes: bytes.length,
        contentHash: sha,
        status: "vault",
        space: "personal",
        authorKey: input.actorKey,
        origin: "artifact",
      },
    })
  }
  return { key, sha256: sha, source: "rendered" }
}

/** 補封存要處理的定稿（26k · Owner #97）：確認過某一版（confirmedVersionSeq 有值；含之後被取代、作廢的），那一版還沒封過。 */
export function needsLegacySeal(a: { confirmedVersionSeq: number | null; history: unknown }): boolean {
  return a.confirmedVersionSeq != null && !sealOf(a.history, a.confirmedVersionSeq)
}

/** 下載定稿封存（只給負責人，路由與服務層各擋一次）：key 一定是這個工作區、以雜湊命名的那一個，讀回再核對一次雜湊。 */
export async function readSealBytes(workspaceId: string, seal: ArtifactSeal, store: VaultStore = artifactVaultStore()): Promise<Buffer | null> {
  if (!/^[a-f0-9]{64}$/.test(seal.sha256) || seal.key !== artifactObjectKey(workspaceId, seal.sha256)) return null
  const bytes = await store.get(seal.key)
  if (!bytes || sha256(bytes) !== seal.sha256) return null
  return bytes
}
