/**
 * RES-043 GD-1 資料庫實證：假的雲端樹 → 完整抓取 → 增量同步 → 對帳。
 *
 * 只對本機拋棄式 Postgres 跑（DATABASE_URL 不是 127.0.0.1／localhost 就拒絕），
 * 保險庫寫在暫存資料夾，不碰 R2、不連 Google。
 *
 *   DATABASE_URL=postgresql://postgres@127.0.0.1:5546/drive_proof \
 *   NODE_OPTIONS='--conditions react-server' pnpm exec tsx scripts/verify-drive-vault.mts
 */
import { createHash, randomBytes, randomUUID } from "node:crypto"
import { mkdtemp } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

const url = process.env.DATABASE_URL ?? ""
const host = (() => {
  try {
    return new URL(url).hostname
  } catch {
    return ""
  }
})()
if (host !== "127.0.0.1" && host !== "localhost") {
  console.error("拒絕執行：DATABASE_URL 必須指向本機拋棄式資料庫（目前是 " + (host || "未設定") + "）。")
  process.exit(2)
}

const { db } = await import("../src/lib/db")
const { openSecret } = await import("../src/lib/crypto/secret-box")
const { FOLDER_MIME, DriveApiError } = await import("../src/lib/drive/drive-api")
const { createLocalVaultStore } = await import("../src/lib/drive/vault-store")
const svc = await import("../src/lib/services/drive-vault.service")
type DriveApi = import("../src/lib/drive/drive-api").DriveApi
type DriveFileMeta = import("../src/lib/drive/drive-api").DriveFileMeta
type DriveChange = import("../src/lib/drive/drive-api").DriveChange

/* ------------------------------------------------------------------ */
/* 假的雲端                                                             */
/* ------------------------------------------------------------------ */

type FakeNode = DriveFileMeta & { content?: Buffer; exportContent?: Buffer; exportTooLarge?: boolean }

class FakeDrive implements DriveApi {
  nodes = new Map<string, FakeNode>()
  changes: DriveChange[] = []
  downloads = 0
  exports = 0

  add(node: Partial<FakeNode> & { id: string; name: string; mimeType: string; parent: string | null; owner?: string }) {
    const { parent, owner, ...rest } = node
    const content = rest.content
    const full: FakeNode = {
      version: "1",
      modifiedTime: "2026-12-01T00:00:00.000Z",
      webViewLink: "https://drive.google.com/file/d/" + node.id,
      owners: [{ emailAddress: owner ?? "team@example.test" }],
      ...rest,
      parents: parent ? [parent] : [],
    }
    if (content && !full.mimeType.startsWith("application/vnd.google-apps.")) {
      full.md5Checksum = createHash("md5").update(content).digest("hex")
      full.size = String(full.size ?? content.length)
    }
    this.nodes.set(node.id, full)
    return full
  }

  /** 模擬雲端上的一次變動：版本號 +1，丟進 changes。 */
  touch(id: string, patch: Partial<FakeNode>) {
    const node = this.nodes.get(id)
    if (!node) throw new Error("no node " + id)
    Object.assign(node, patch)
    node.version = String(Number(node.version) + 1)
    if (patch.content && !node.mimeType.startsWith("application/vnd.google-apps.")) {
      node.md5Checksum = createHash("md5").update(patch.content).digest("hex")
      node.size = String(patch.content.length)
    }
    this.changes.push({ fileId: id, file: strip(node) })
  }

  async about() {
    return { emailAddress: "team@example.test" }
  }
  async getFile(id: string) {
    const node = this.nodes.get(id)
    return node && !node.trashed ? strip(node) : null
  }
  async listChildren(folderId: string) {
    return [...this.nodes.values()].filter((n) => !n.trashed && n.parents?.includes(folderId)).map(strip)
  }
  async download(id: string) {
    this.downloads += 1
    const node = this.nodes.get(id)
    if (!node?.content) throw new DriveApiError(404, "notFound")
    return node.content
  }
  async exportFile(id: string) {
    this.exports += 1
    const node = this.nodes.get(id)
    if (node?.exportTooLarge) throw new DriveApiError(403, "exportSizeLimitExceeded")
    if (!node?.exportContent) throw new DriveApiError(404, "notFound")
    return node.exportContent
  }
  async getStartPageToken() {
    return String(this.changes.length)
  }
  async listChanges(token: string) {
    const start = Number(token)
    const page = this.changes.slice(start, start + 3)
    const next = start + page.length
    return next < this.changes.length
      ? { changes: page, nextPageToken: String(next) }
      : { changes: page, newStartPageToken: String(next) }
  }
}

function strip(node: FakeNode): DriveFileMeta {
  const { content: _c, exportContent: _e, exportTooLarge: _t, ...meta } = node
  return { ...meta }
}

/* ------------------------------------------------------------------ */
/* 檢查工具                                                             */
/* ------------------------------------------------------------------ */

let passed = 0
const failures: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed += 1
  else failures.push(name + (detail === undefined ? "" : " → " + JSON.stringify(detail)))
}

const workspaceId = randomUUID()
const tokenKey = randomBytes(32)
process.env.GOOGLE_DRIVE_CLIENT_ID = "proof-client"
process.env.GOOGLE_DRIVE_CLIENT_SECRET = "proof-secret"
process.env.DRIVE_TOKEN_ENCRYPTION_KEY = tokenKey.toString("base64")

const vaultDir = await mkdtemp(path.join(os.tmpdir(), "drive-vault-proof-"))
const store = createLocalVaultStore(vaultDir)

const ROOT = "root-2026"
const drive = new FakeDrive()
const bytes = (text: string) => Buffer.from(text, "utf8")

// 2_2026 Projects 的縮小版：專案資料夾、合作空間、類型資料夾、各種檔案。
drive.add({ id: ROOT, name: "2_2026 Projects", mimeType: FOLDER_MIME, parent: null })
drive.add({ id: "f-exam", name: "[ PROJECT ] 大考中心-報告生成器", mimeType: FOLDER_MIME, parent: ROOT })
drive.add({ id: "f-lily", name: "與Lily的合作專案", mimeType: FOLDER_MIME, parent: ROOT })
drive.add({ id: "f-ws", name: "0_工作區", mimeType: FOLDER_MIME, parent: "f-lily", owner: "lily@example.test" })
drive.add({ id: "f-p13", name: "13. 品牌顧問 MoU", mimeType: FOLDER_MIME, parent: "f-ws" })
drive.add({ id: "f-quote", name: "2_專案報價單", mimeType: FOLDER_MIME, parent: "f-lily" })
drive.add({ id: "d-score", name: "職涯風格量表_計分_0214.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", parent: "f-exam", content: bytes("score v1") })
drive.add({ id: "d-tpl", name: "範本輸出_套印資料表0624.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", parent: "f-exam", content: bytes("sheet v1") })
drive.add({ id: "d-dup", name: "範本輸出_套印資料表0624 (1).xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", parent: "f-exam", content: bytes("sheet v1") })
drive.add({ id: "g-rule", name: "報價單命名規則", mimeType: "application/vnd.google-apps.document", parent: "f-quote", exportContent: bytes("rule docx v1") })
drive.add({ id: "p-quote", name: "20261118-mk-01 報價單 - 活動企劃.pdf", mimeType: "application/pdf", parent: "f-quote", content: bytes("%PDF quote"), owner: "lily@example.test" })
drive.add({ id: "g-log", name: "同步Log", mimeType: "application/vnd.google-apps.document", parent: "f-lily", exportTooLarge: true })
drive.add({ id: "g-form", name: "報名表單", mimeType: "application/vnd.google-apps.form", parent: "f-lily" })
drive.add({ id: "s-short", name: "捷徑：營運計畫書", mimeType: "application/vnd.google-apps.shortcut", parent: ROOT })
drive.add({ id: "m-big", name: "會議錄音.mp4", mimeType: "video/mp4", parent: "f-p13", content: bytes("x"), size: String(300 * 1024 * 1024) })
drive.add({ id: "d-mou", name: "MoU 草稿.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", parent: "f-p13", content: bytes("mou v1"), owner: "lily@example.test" })
// 範圍外：不該被登記。
drive.add({ id: "f-outside", name: "別人的資料夾", mimeType: FOLDER_MIME, parent: "elsewhere" })
drive.add({ id: "d-outside", name: "範圍外.docx", mimeType: "application/msword", parent: "f-outside", content: bytes("outside") })

try {
  /* ── 1. 連線：token 只以密文存 ───────────────────────────────────── */
  const config = svc.readDriveConfig()
  await svc.saveDriveConnection({
    workspaceId,
    accountEmail: "team@example.test",
    refreshToken: "1//proof-refresh-token",
    scope: "https://www.googleapis.com/auth/drive",
    rootFolderId: ROOT,
    tokenKey: config.tokenKey,
    connectedByProfileId: null,
  })
  let connection = await db.driveConnection.findUniqueOrThrow({ where: { workspaceId } })
  check("1 token 以密文存", !connection.encryptedRefreshToken.includes("proof-refresh-token"))
  check("1 解得回原本的 token", openSecret(connection.encryptedRefreshToken, tokenKey) === "1//proof-refresh-token")
  check("1 還沒完整抓取前沒有游標", connection.changesPageToken === null)
  const status0 = await svc.readDriveStatus(workspaceId)
  check("1 狀態不含任何 token 欄位", !JSON.stringify(status0).includes("encrypted") && !JSON.stringify(status0).includes("proof-refresh"))

  /* ── 2. 租約 ─────────────────────────────────────────────────────── */
  check("2 第一次搶得到租約", await svc.acquireSyncLease(connection.id, 60_000))
  check("2 第二次搶不到", !(await svc.acquireSyncLease(connection.id, 60_000)))
  await svc.releaseSyncLease(connection.id)
  check("2 釋放後又搶得到", await svc.acquireSyncLease(connection.id, 60_000))
  await svc.releaseSyncLease(connection.id)

  /* ── 3. 增量同步在完整抓取前拒絕 ──────────────────────────────────── */
  let refused = false
  try {
    await svc.runIncrementalSync({ connection, api: drive, store, budgetMs: 10_000 })
  } catch (error) {
    refused = (error as Error).message === "initial_crawl_required"
  }
  check("3 沒做完整抓取不能增量同步", refused)

  /* ── 4. 完整抓取 ─────────────────────────────────────────────────── */
  const full = await svc.runFullCrawl({ connection, api: drive, store })
  check("4 沒有錯誤", full.errors.length === 0, full.errors)
  check("4 資料夾數（含根）", full.foldersSeen === 6, full.foldersSeen)
  check("4 存進保險庫 6 個（5 個一般檔＋1 個 Google 文件）", full.captured === 6, full)
  check("4 太大的 2 個（影片、匯出超過 10MB）", full.tooLarge === 2, full)
  check("4 不支援的 1 個（表單）", full.unsupported === 1, full)
  check("4 捷徑略過", full.skipped === 1, full)

  const assets = await db.operatingAsset.findMany({ where: { workspaceId }, include: { versions: true } })
  check("4 登記 9 個檔（捷徑、範圍外不算）", assets.length === 9, assets.map((a) => a.displayName))
  check("4 範圍外的檔沒有被登記", !assets.some((a) => a.driveFileId === "d-outside"))
  check("4 參考碼都是 DRV", assets.every((a) => /^AST-DRV-\d{6}-\d{8}$/.test(a.refCode)))
  check("4 參考碼不重複", new Set(assets.map((a) => a.refCode)).size === assets.length)
  check("4 原始檔名＝雲端檔名", assets.every((a) => a.originalName === a.displayName))
  check("4 GD-2 前只有 Owner 席位看得到", assets.every((a) => a.space === "personal" && a.authorKey === "yz"))
  check("4 每個檔都有一個版本", assets.every((a) => a.versions.length === 1))
  const ready = assets.filter((a) => a.status === "ready")
  check("4 有備份的是 ready，其他是 failed", ready.length === 6 && assets.filter((a) => a.status === "failed").length === 3)
  for (const asset of ready) {
    const saved = await store.get(asset.objectKey)
    check("4 保險庫內容 sha256 相符：" + asset.displayName, Boolean(saved) && createHash("sha256").update(saved as Buffer).digest("hex") === asset.contentHash)
  }
  const rule = assets.find((a) => a.driveFileId === "g-rule")
  check("4 Google 文件存成 docx", rule?.versions[0].contentType?.includes("wordprocessingml") === true && rule?.versions[0].exportedFrom === "application/vnd.google-apps.document")
  check("4 Google 文件的卡片種類是 doc", rule?.kind === "doc")
  const dup = assets.filter((a) => a.driveFileId === "d-tpl" || a.driveFileId === "d-dup")
  check("4 內容相同的兩個檔各自登記、各存一份", dup.length === 2 && dup[0].contentHash === dup[1].contentHash && dup[0].objectKey !== dup[1].objectKey)
  const lilyFile = assets.find((a) => a.driveFileId === "p-quote")
  check("4 記下擁有者（Lily 的檔）", lilyFile?.driveOwnerEmail === "lily@example.test")
  const big = assets.find((a) => a.driveFileId === "m-big")
  check("4 太大的檔沒有被下載", big?.versions[0].status === "too_large" && big.versions[0].objectKey === null)
  check("4 Google 文件匯出、一般檔下載次數正確", drive.exports === 2 && drive.downloads === 5, { exports: drive.exports, downloads: drive.downloads })
  const folders = await db.driveFolder.count({ where: { workspaceId, removedAt: null } })
  check("4 資料夾快取 6 個", folders === 6, folders)
  const quote = await db.operatingAsset.findUniqueOrThrow({ where: { driveFileId: "p-quote" } })
  check("4 報價單資料夾裡的檔 → 內部（規則判斷）", quote.sensitivity === "internal" && quote.sensitivitySource === "rule" && (quote.sensitivityReason ?? "").includes("報價單"))
  const spec0 = await db.operatingAsset.findUniqueOrThrow({ where: { driveFileId: "d-score" } })
  check("4 一般專案檔 → 一般", spec0.sensitivity === "general")
  check("4 每個雲端檔都判斷過等級", (await db.operatingAsset.count({ where: { workspaceId, sensitivity: null } })) === 0)
  connection = await db.driveConnection.findUniqueOrThrow({ where: { workspaceId } })
  check("4 完整抓取後有游標", connection.changesPageToken === "0" && connection.pendingPageToken === null)

  /* ── 5. 再跑一次完整抓取：什麼都不該變 ───────────────────────────── */
  const downloadsBefore = drive.downloads + drive.exports
  const again = await svc.runFullCrawl({ connection, api: drive, store })
  check("5 第二次沒有新存任何東西", again.captured === 0 && again.unchanged === 9, again)
  check("5 第二次一個檔都沒下載", drive.downloads + drive.exports === downloadsBefore)
  check("5 版本數不變", (await db.operatingAssetVersion.count({ where: { workspaceId } })) === 9)
  check("5 沒有東西被誤標移除", (await db.operatingAsset.count({ where: { workspaceId, driveRemovedAt: { not: null } } })) === 0)

  /* ── 6. 增量同步 ─────────────────────────────────────────────────── */
  connection = await db.driveConnection.findUniqueOrThrow({ where: { workspaceId } })
  drive.touch("d-score", { content: bytes("score v2") }) // 內容改了
  drive.touch("g-rule", { name: "報價單命名規則（新版）" }) // 只改名
  drive.touch("p-quote", { trashed: true }) // 丟進垃圾桶
  drive.touch("f-ws", { parents: ["elsewhere"] }) // 整個 0_工作區 移出範圍
  drive.add({ id: "f-new", name: "[ PROJECT ] 新專案", mimeType: FOLDER_MIME, parent: "f-outside" })
  drive.add({ id: "d-new", name: "規格書.docx", mimeType: "application/msword", parent: "f-new", content: bytes("spec v1") })
  drive.touch("f-new", { parents: [ROOT] }) // 整個資料夾搬進範圍
  drive.touch("d-outside", { content: bytes("outside v2") }) // 範圍外的變動

  const inc = await svc.runIncrementalSync({ connection, api: drive, store, budgetMs: 30_000 })
  check("6 增量同步完成", inc.complete, inc)
  const score = await db.operatingAsset.findUniqueOrThrow({ where: { driveFileId: "d-score" }, include: { versions: { orderBy: { seq: "asc" } } } })
  check("6 內容改了 → 第 2 版", score.versions.length === 2 && score.versions[1].seq === 2)
  check("6 第 1 版的 bytes 還在保險庫", Boolean(await store.get(score.versions[0].objectKey as string)))
  check("6 登記指向最新版", score.objectKey === score.versions[1].objectKey)
  const renamed = await db.operatingAsset.findUniqueOrThrow({ where: { driveFileId: "g-rule" }, include: { versions: true } })
  check("6 只改名 → 不多存一版", renamed.versions.length === 1)
  check("6 顯示名稱跟著雲端（AI 還沒命名前）", renamed.displayName === "報價單命名規則（新版）")
  check("6 原始檔名不變", renamed.originalName === "報價單命名規則")
  const trashed = await db.operatingAsset.findUniqueOrThrow({ where: { driveFileId: "p-quote" } })
  check("6 丟進垃圾桶 → 標記移除", trashed.driveRemovedAt !== null)
  check("6 被移除的檔，保險庫裡還在", Boolean(await store.get(trashed.objectKey)))
  const mou = await db.operatingAsset.findUniqueOrThrow({ where: { driveFileId: "d-mou" } })
  check("6 資料夾移出範圍 → 底下的檔也標記移除", mou.driveRemovedAt !== null)
  const p13 = await db.driveFolder.findUniqueOrThrow({ where: { workspaceId_driveFolderId: { workspaceId, driveFolderId: "f-p13" } } })
  check("6 資料夾移出範圍 → 子資料夾也標記移除", p13.removedAt !== null)
  const spec = await db.operatingAsset.findUnique({ where: { driveFileId: "d-new" } })
  check("6 搬進範圍的資料夾，裡面的檔被登記", spec?.status === "ready")
  check("6 範圍外的變動不登記", (await db.operatingAsset.findUnique({ where: { driveFileId: "d-outside" } })) === null)
  connection = await db.driveConnection.findUniqueOrThrow({ where: { workspaceId } })
  check("6 游標前進到最後", connection.changesPageToken === String(drive.changes.length))

  /* ── 6b. 人工改過的等級，規則不再覆蓋 ───────────────────────────── */
  await db.operatingAsset.update({ where: { driveFileId: "d-score" }, data: { sensitivity: "confidential", sensitivitySource: "human", sensitivityReason: "Owner 手動" } })
  const { applySensitivityRules } = await import("../src/lib/services/drive-projects.service")
  await applySensitivityRules({ workspaceId, apply: true })
  const manual = await db.operatingAsset.findUniqueOrThrow({ where: { driveFileId: "d-score" } })
  check("6b 人工設定的機密等級不被規則覆蓋", manual.sensitivity === "confidential" && manual.sensitivitySource === "human")

  /* ── 7. 被移除的檔又回來 ─────────────────────────────────────────── */
  drive.touch("p-quote", { trashed: false })
  const back = await svc.runIncrementalSync({ connection, api: drive, store, budgetMs: 30_000 })
  const restored = await db.operatingAsset.findUniqueOrThrow({ where: { driveFileId: "p-quote" }, include: { versions: true } })
  check("7 從垃圾桶救回 → 取消移除標記", restored.driveRemovedAt === null, back)
  check("7 內容沒變 → 不多一版", restored.versions.length === 1)

  /* ── 8. 時間預算用完：停在原地，下次接著讀 ────────────────────────── */
  connection = await db.driveConnection.findUniqueOrThrow({ where: { workspaceId } })
  drive.touch("d-tpl", { content: bytes("sheet v2") })
  const tokenBefore = connection.changesPageToken
  const starved = await svc.runIncrementalSync({ connection, api: drive, store, budgetMs: 0 })
  connection = await db.driveConnection.findUniqueOrThrow({ where: { workspaceId } })
  check("8 沒時間就不前進游標", !starved.complete && connection.changesPageToken === tokenBefore)
  await svc.runIncrementalSync({ connection, api: drive, store, budgetMs: 30_000 })
  const tpl = await db.operatingAsset.findUniqueOrThrow({ where: { driveFileId: "d-tpl" }, include: { versions: true } })
  check("8 下一輪補上", tpl.versions.length === 2)

  /* ── 8b. 根資料夾自己出現在變動裡（例如被分享）：不能把整棵樹標成移除 ── */
  const rootNode = drive.nodes.get(ROOT)
  if (rootNode) rootNode.parents = ["my-drive-root"]
  drive.touch(ROOT, {})
  const registeredBefore = await db.operatingAsset.count({ where: { workspaceId, driveRemovedAt: null } })
  const rootChange = await svc.runIncrementalSync({ connection: await db.driveConnection.findUniqueOrThrow({ where: { workspaceId } }), api: drive, store, budgetMs: 30_000 })
  check("8b 根資料夾的變動不標任何移除", rootChange.removed === 0 && rootChange.errors.length === 0, rootChange)
  check("8b 登記中的檔數不變", (await db.operatingAsset.count({ where: { workspaceId, driveRemovedAt: null } })) === registeredBefore)
  check("8b 根資料夾仍在範圍內", (await db.driveFolder.findFirst({ where: { workspaceId, driveFolderId: ROOT } }))?.removedAt === null)
  drive.touch(ROOT, { trashed: true })
  const rootGone = await svc.runIncrementalSync({ connection: await db.driveConnection.findUniqueOrThrow({ where: { workspaceId } }), api: drive, store, budgetMs: 30_000 })
  check("8b 根資料夾被丟垃圾桶：記錯誤、不連鎖標記", rootGone.removed === 0 && rootGone.errors.some((e) => e.code === "root_folder_unavailable"), rootGone)
  check("8b 登記中的檔數仍然不變", (await db.operatingAsset.count({ where: { workspaceId, driveRemovedAt: null } })) === registeredBefore)
  drive.touch(ROOT, { trashed: false })
  await svc.runIncrementalSync({ connection: await db.driveConnection.findUniqueOrThrow({ where: { workspaceId } }), api: drive, store, budgetMs: 30_000 })

  /* ── 8c. 每日版本比對：變動沒出現在 changes 裡也補得到 ───────────── */
  const silent = drive.nodes.get("d-tpl")
  if (silent) {
    silent.content = bytes("sheet v3 silent")
    silent.md5Checksum = createHash("md5").update(silent.content).digest("hex")
    silent.size = String(silent.content.length)
    silent.version = String(Number(silent.version) + 1)
  }
  const missed = await svc.runIncrementalSync({ connection: await db.driveConnection.findUniqueOrThrow({ where: { workspaceId } }), api: drive, store, budgetMs: 30_000 })
  check("8c 增量同步收不到沒進 changes 的編輯", missed.captured === 0, missed)
  const downloadsBeforeSweep = drive.downloads
  const sweep = await svc.runVersionSweep({ connection: await db.driveConnection.findUniqueOrThrow({ where: { workspaceId } }), api: drive, store, budgetMs: 30_000 })
  check("8c 每日比對補存這一版", sweep.captured === 1 && sweep.errors.length === 0 && sweep.complete, sweep)
  check("8c 沒變的不下載（只下載那一個）", drive.downloads === downloadsBeforeSweep + 1, drive.downloads - downloadsBeforeSweep)
  check("8c 比對不標任何移除", sweep.removed === 0)
  const tplNow = await db.operatingAsset.findUniqueOrThrow({ where: { driveFileId: "d-tpl" }, include: { versions: true } })
  check("8c 版本列多一列", tplNow.versions.length === 3, tplNow.versions.length)
  const again2 = await svc.runVersionSweep({ connection: await db.driveConnection.findUniqueOrThrow({ where: { workspaceId } }), api: drive, store, budgetMs: 30_000 })
  check("8c 再比一次什麼都不補", again2.captured === 0 && again2.unchanged > 0, again2)
  const starvedSweep = await svc.runVersionSweep({ connection: await db.driveConnection.findUniqueOrThrow({ where: { workspaceId } }), api: drive, store, budgetMs: 0 })
  check("8c 沒時間就停、標未完成", !starvedSweep.complete, starvedSweep)

  /* ── 9. 對帳 ─────────────────────────────────────────────────────── */
  const rec = await svc.reconcileVault({ workspaceId, store, sample: 50 })
  check("9 登記中（未移除）的數量", rec.registered === 8, rec)
  check("9 有備份的＋沒備份的＝登記數", rec.backedUp + rec.notBackedUp.length === rec.registered, rec)
  // 太大的影片在 0_工作區 底下，第 6 步已經移出範圍，所以範圍內只剩匯出過大的同步Log 與表單。
  check("9 沒備份的正好是匯出過大與不支援的 2 個", rec.notBackedUp.length === 2 && rec.notBackedUp.every((a) => a.status === "too_large" || a.status === "unsupported"), rec.notBackedUp)
  check("9 抽驗全部相符", rec.mismatches.length === 0 && rec.sampled === rec.backedUp, rec)

  /* ── 10. 保險庫只新增：版本列不能刪 ──────────────────────────────── */
  let blocked = false
  try {
    await db.operatingAsset.delete({ where: { driveFileId: "d-score" } })
  } catch {
    blocked = true
  }
  check("10 有版本的資產不能被硬刪（外鍵 Restrict）", blocked)
} finally {
  await db.operatingAssetVersion.deleteMany({ where: { workspaceId } })
  await db.operatingAsset.deleteMany({ where: { workspaceId } })
  await db.driveFolder.deleteMany({ where: { workspaceId } })
  await db.driveConnection.deleteMany({ where: { workspaceId } })
  await db.$disconnect()
}

console.log(`drive-vault proof: ${passed}/${passed + failures.length}  (vault: ${vaultDir})`)
if (failures.length > 0) {
  for (const name of failures) console.error("  ✗ " + name)
  process.exit(1)
}
