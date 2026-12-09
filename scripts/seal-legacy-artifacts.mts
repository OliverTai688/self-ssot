/**
 * 舊定稿補封存（第 26 輪補缺 26k · Owner #97）：一次性補跑。
 *
 * 第 43 輪之前定稿的確認文件只存了雜湊；26k 起定稿當下才封進保險庫（artifact-final-seal.ts）。這支把「確認過某一版、
 * 那一版還沒封過」的文件補封：原檔在保險庫且雜湊一致就記那個 key（original），不在就依那一版確認過的值重製一份 Word
 * 寫進保險庫（rendered）。狀態紀錄（history）只追加一筆 { status: "sealed", versionSeq, seal }。
 *
 *   - 只新增：保險庫只有 put（同 key 不重寫）；資料列只追加 history、新增保險庫資產列，不改、不刪任何既有值。
 *   - 可重跑：已經封過的（history 裡那一版已有 seal）一律跳過。
 *   - 預設 dry-run：只列出會處理的文件與做法；加 --apply 才寫入。
 *   - 資料庫與保險庫一律從參數明確指定，不讀預設環境變數（DATABASE_URL、ARTIFACT_VAULT_DIR、NODE_ENV 都不看）：
 *       --db <postgresql://…>            必填。不是本機的主機要另加 --allow-remote（給 Owner 在正式環境自己跑用）。
 *       --vault-dir <資料夾>             本機保險庫（與開發環境的 local-artifact-vault 同一種）；或
 *       --vault r2 --r2-env <檔案>       R2：憑證只從這個檔案讀 R2_* 這幾個鍵（Owner 在正式環境自己跑用；本輪未對 R2 執行）。
 *
 *   NODE_OPTIONS='--conditions react-server' npx tsx scripts/seal-legacy-artifacts.mts --db postgresql://postgres@127.0.0.1:5546/x --vault-dir /tmp/vault [--apply]
 *
 * 結束碼：0 完成（dry-run 或 apply）、1 有文件處理失敗、2 參數錯誤。
 */
import { createHash } from "node:crypto"
import fs from "node:fs"

const argv = process.argv.slice(2)
const flag = (name: string) => argv.includes(name)
const value = (name: string) => {
  const i = argv.indexOf(name)
  return i >= 0 && i + 1 < argv.length && !argv[i + 1].startsWith("--") ? argv[i + 1] : ""
}
const die = (msg: string): never => {
  console.error(`seal-legacy-artifacts：${msg}`)
  process.exit(2)
}

const dbUrl = value("--db")
if (!dbUrl) die("缺少 --db <postgresql://…>（不讀 DATABASE_URL）")
let host = ""
try {
  host = new URL(dbUrl).hostname
} catch {
  die("--db 不是有效的 postgresql:// 網址")
}
if (!["127.0.0.1", "localhost", "::1", "[::1]"].includes(host) && !flag("--allow-remote")) die(`--db 指向 ${host}（不是本機）；要對遠端資料庫執行請另加 --allow-remote`)
const vaultDir = value("--vault-dir")
const vaultKind = value("--vault")
if (!vaultDir && vaultKind !== "r2") die("缺少保險庫目標：--vault-dir <資料夾> 或 --vault r2 --r2-env <檔案>（不讀 ARTIFACT_VAULT_DIR）")
if (vaultDir && vaultKind) die("--vault-dir 與 --vault 只能擇一")
const apply = flag("--apply")
const actorKey = value("--actor") || "yz"

// 明確指定，蓋掉任何既有的設定；之後才 import 會讀它的模組
for (const k of ["DATABASE_URL", "DIRECT_URL", "DIRECT_DATABASE_URL"]) process.env[k] = dbUrl
if (vaultKind === "r2") {
  const envFile = value("--r2-env")
  if (!envFile || !fs.existsSync(envFile)) die("--vault r2 要搭配 --r2-env <檔案>（憑證只從這個檔案讀）")
  for (const k of Object.keys(process.env)) if (k.startsWith("R2_")) delete process.env[k]
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*(R2_[A-Z0-9_]+)\s*=\s*"?([^"]*)"?\s*$/)
    if (m) process.env[m[1]] = m[2]
  }
}

async function main() {
  const { db } = await import("../src/lib/db")
  const { createLocalVaultStore } = await import("../src/lib/drive/vault-store")
  const { sealConfirmedArtifact, needsLegacySeal } = await import("../src/lib/services/artifact-final-seal")
  const { artifactObjectKey } = await import("../src/lib/services/artifact-vault")
  const store = vaultDir ? createLocalVaultStore(vaultDir, "local-artifact-vault") : (await import("../src/lib/storage/r2-vault-store")).createR2VaultStore()

  const rows = await db.artifact.findMany({ where: { confirmedVersionSeq: { not: null } }, orderBy: [{ workspaceId: "asc" }, { refCode: "asc" }] })
  const todo = rows.filter(needsLegacySeal)
  console.log(`資料庫 ${host}　保險庫 ${vaultDir ? `本機 ${vaultDir}` : `R2 ${store.bucket}`}　${apply ? "APPLY（會寫入）" : "dry-run（不寫入）"}`)
  console.log(`確認過的文件 ${rows.length} 份；已封過 ${rows.length - todo.length} 份；要補封 ${todo.length} 份`)

  let failed = 0
  let done = 0
  for (const a of todo) {
    const v = a.confirmedVersionSeq as number
    const ext = await db.artifactExtraction.findFirst({ where: { artifactId: a.id, versionSeq: v }, select: { assetId: true, fileSha256: true } })
    const asset = ext?.assetId ? await db.operatingAsset.findFirst({ where: { id: ext.assetId, workspaceId: a.workspaceId, origin: "artifact" }, select: { bucket: true, objectKey: true, contentHash: true } }) : null
    const sha = ext?.fileSha256 ?? asset?.contentHash ?? null
    // 與 sealConfirmedArtifact 同一條：key 對得上之外，讀回來的內容雜湊也要一致才算原檔（同名但內容不符＝重製）
    const bytes = asset && sha && asset.bucket === store.bucket && asset.objectKey === artifactObjectKey(a.workspaceId, sha) ? await store.get(asset.objectKey).catch(() => null) : null
    const original = !!bytes && createHash("sha256").update(bytes).digest("hex") === sha
    const plan = original ? "原檔已在保險庫（核對雜湊後記下）" : "依確認值重製一份封進去"
    if (!apply) {
      console.log(`  ${a.refCode} v${v}（${a.status}）：${plan}`)
      continue
    }
    try {
      const seal = await db.$transaction(
        async (tx) => {
          const fresh = await tx.artifact.findUnique({ where: { id: a.id } })
          if (!fresh || !needsLegacySeal(fresh)) return null
          const s = await sealConfirmedArtifact(tx, { artifact: fresh, versionSeq: v, actorKey, store })
          const history = Array.isArray(fresh.history) ? (fresh.history as unknown[]) : []
          await tx.artifact.update({
            where: { id: a.id },
            data: { history: [...history, { at: new Date().toISOString(), by: actorKey, status: "sealed", versionSeq: v, note: "舊定稿（只存了雜湊）", seal: s }] as never },
          })
          return s
        },
        { maxWait: 10_000, timeout: 60_000 },
      )
      if (seal) {
        done += 1
        console.log(`  ${a.refCode} v${v}：已封 ${seal.source} sha256 ${seal.sha256.slice(0, 12)}`)
      } else console.log(`  ${a.refCode} v${v}：已被別人封過，跳過`)
    } catch (error) {
      failed += 1
      console.error(`  ${a.refCode} v${v}：失敗 ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  if (apply) console.log(`完成：封 ${done} 份、失敗 ${failed} 份`)
  await db.$disconnect().catch(() => {})
  process.exit(failed ? 1 : 0)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
