/**
 * RES-047 專案頁雲端資料夾的資料庫實證：假的雲端 → 完整抓取 → 專案範圍 → 讀取 → 建資料夾、改名、搬移、封存 →
 * 客戶共用確認 → 上傳完成後備份 → 同步不誤標。
 *
 * 只對本機拋棄式 Postgres 跑；不碰 R2、不連 Google。
 *
 *   DATABASE_URL=postgresql://postgres@127.0.0.1:5549/reorg_proof pnpm ops:drive-cloud:proof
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
const { FOLDER_MIME, DriveApiError } = await import("../src/lib/drive/drive-api")
const { createLocalVaultStore } = await import("../src/lib/drive/vault-store")
const vault = await import("../src/lib/services/drive-vault.service")
const cloud = await import("../src/lib/services/drive-cloud.service")
type DriveApi = import("../src/lib/drive/drive-api").DriveApi
type DriveOrganizerApi = import("../src/lib/drive/drive-api").DriveOrganizerApi
type DriveFileMeta = import("../src/lib/drive/drive-api").DriveFileMeta
type DriveChange = import("../src/lib/drive/drive-api").DriveChange

type Node = DriveFileMeta & { content?: Buffer }

class FakeDrive implements DriveApi, DriveOrganizerApi {
  nodes = new Map<string, Node>()
  changes: DriveChange[] = []
  seq = 0
  writes = 0
  add(n: { id: string; name: string; mimeType: string; parent: string | null; content?: Buffer; owner?: string }) {
    const node: Node = {
      id: n.id, name: n.name, mimeType: n.mimeType, parents: n.parent ? [n.parent] : [], version: "1",
      modifiedTime: "2026-12-01T00:00:00.000Z", owners: [{ emailAddress: n.owner ?? "team.yzedtech@gmail.com" }],
      webViewLink: "https://drive.google.com/x/" + n.id, content: n.content,
      size: n.content ? String(n.content.length) : undefined,
      md5Checksum: n.content ? createHash("md5").update(n.content).digest("hex") : undefined,
    }
    this.nodes.set(n.id, node)
    return node
  }
  meta(node: Node): DriveFileMeta {
    const { content: _c, ...rest } = node
    return { ...rest, parents: [...(node.parents ?? [])] }
  }
  bump(node: Node) {
    node.version = String(Number(node.version) + 1)
    this.changes.push({ fileId: node.id, file: this.meta(node) })
  }
  async about() { return { emailAddress: "team.yzedtech@gmail.com" } }
  async getFile(id: string) { const n = this.nodes.get(id); return n ? this.meta(n) : null }
  async listChildren(folderId: string) { return [...this.nodes.values()].filter((n) => n.parents?.includes(folderId)).map((n) => this.meta(n)) }
  async download(id: string) { const n = this.nodes.get(id); if (!n?.content) throw new DriveApiError(404, "notFound"); return n.content }
  async exportFile(): Promise<Buffer> { throw new DriveApiError(404, "notFound") }
  async getStartPageToken() { return String(this.changes.length) }
  async listChanges(token: string) { const s = Number(token); const page = this.changes.slice(s); return { changes: page, newStartPageToken: String(s + page.length) } }
  async getAccess(id: string) {
    const n = this.nodes.get(id)
    return n ? { id, name: n.name, mimeType: n.mimeType, parents: [...(n.parents ?? [])], trashed: false, version: n.version, ownedByMe: true, canMove: true, canRename: true, canAddChildren: true } : null
  }
  async listPermissions() { return [] }
  async findChildFolder(parentId: string, name: string) {
    return [...this.nodes.values()].find((n) => n.mimeType === FOLDER_MIME && n.parents?.includes(parentId) && n.name === name)?.id ?? null
  }
  async createFolder(name: string, parentId: string) {
    this.writes += 1
    const node = this.add({ id: "new-" + ++this.seq, name, mimeType: FOLDER_MIME, parent: parentId })
    this.changes.push({ fileId: node.id, file: this.meta(node) })
    return this.meta(node)
  }
  async moveItem(input: { id: string; addParent: string; removeParent: string }) {
    const n = this.nodes.get(input.id)!
    this.writes += 1
    n.parents = [...(n.parents ?? []).filter((p) => p !== input.removeParent), input.addParent]
    this.bump(n)
    return this.meta(n)
  }
  async renameItem(input: { id: string; name: string }) {
    const n = this.nodes.get(input.id)!
    this.writes += 1
    n.name = input.name
    this.bump(n)
    return this.meta(n)
  }
  sessions: { name: string; parentId: string }[] = []
  async createUploadSession(input: { name: string; parentId: string }) {
    this.sessions.push(input)
    return "https://upload.example.test/session/" + this.sessions.length
  }
}

let passed = 0
const failures: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed += 1
  else failures.push(name + (detail === undefined ? "" : " → " + JSON.stringify(detail)))
}

const workspaceId = randomUUID()
process.env.GOOGLE_DRIVE_CLIENT_ID = "proof"
process.env.GOOGLE_DRIVE_CLIENT_SECRET = "proof"
process.env.DRIVE_TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("base64")
const store = createLocalVaultStore(await mkdtemp(path.join(os.tmpdir(), "drive-cloud-proof-")))
const b = (t: string) => Buffer.from(t, "utf8")
const drive = new FakeDrive()
drive.add({ id: "root", name: "2_2026 Projects", mimeType: FOLDER_MIME, parent: null })
drive.add({ id: "p", name: "1_專案", mimeType: FOLDER_MIME, parent: "root" })
drive.add({ id: "p07", name: "07_商會 SSOT", mimeType: FOLDER_MIME, parent: "p" })
drive.add({ id: "s04", name: "04_會議與更新Logs", mimeType: FOLDER_MIME, parent: "p07" })
drive.add({ id: "s01", name: "01_合約與報價", mimeType: FOLDER_MIME, parent: "p07" })
drive.add({ id: "sh", name: "共用", mimeType: FOLDER_MIME, parent: "p07" })
drive.add({ id: "p08", name: "08_大考中心", mimeType: FOLDER_MIME, parent: "p" })
drive.add({ id: "m1", name: "20261001 - 會議摘要.md", mimeType: "text/markdown", parent: "s04", content: b("m1") })
drive.add({ id: "c1", name: "客戶給的資料.pdf", mimeType: "application/pdf", parent: "sh", content: b("%PDF c1"), owner: "client@example.test" })
drive.add({ id: "x1", name: "別的專案的檔.pdf", mimeType: "application/pdf", parent: "p08", content: b("%PDF x") })

const profileId = randomUUID()
const projectId = randomUUID()
const otherProjectId = randomUUID()
try {
  const config = vault.readDriveConfig()
  await vault.saveDriveConnection({ workspaceId, accountEmail: "team.yzedtech@gmail.com", refreshToken: "1//p", scope: "drive", rootFolderId: "root", tokenKey: config.tokenKey, connectedByProfileId: null })
  const full = await vault.runFullCrawl({ connection: await db.driveConnection.findUniqueOrThrow({ where: { workspaceId } }), api: drive, store })
  check("0 完整抓取沒有錯", full.errors.length === 0, full.errors)
  await db.profile.create({ data: { id: profileId, email: `proof-${profileId}@example.test` } })
  await db.project.create({ data: { id: projectId, ownerId: profileId, name: "proof 07" } })
  await db.project.create({ data: { id: otherProjectId, ownerId: profileId, name: "proof 08" } })
  await db.projectDriveLink.create({ data: { workspaceId, projectId, driveFolderId: "p07", role: "MAIN", status: "CONFIRMED" } })
  await db.projectDriveLink.create({ data: { workspaceId, projectId: otherProjectId, driveFolderId: "p08", role: "MAIN", status: "CONFIRMED" } })

  /* ── 1. 讀 ─────────────────────────────────────────────────────────── */
  const view = await cloud.getProjectCloudView({ workspaceId, projectId })
  check("1 只回這個專案的資料夾", view.folders.length === 4 && !view.folders.some((f) => f.id === "p08"), view.folders.map((f) => f.name))
  check("1 專案資料夾是樹根", view.folders.find((f) => f.id === "p07")?.parentId === null)
  check("1 名稱有「共用」的標成客戶共用", view.folders.find((f) => f.id === "sh")?.shared === true && view.folders.find((f) => f.id === "s04")?.shared === false)
  check("1 只回範圍裡的檔，不含別的專案", view.files.length === 2 && !view.files.some((f) => f.id === "x1"), view.files.map((f) => f.name))
  check("1 擁有者顯示成標籤，不露 email", view.files.find((f) => f.id === "c1")?.owner === "外部" && view.files.find((f) => f.id === "m1")?.owner === "團隊")
  check("1 有備份狀態", view.files.every((f) => f.backup?.status === "ok"))
  check("1 回應裡沒有 email 與 token", !JSON.stringify(view).includes("@") && !JSON.stringify(view).includes("token"))
  const ctx = { workspaceId, projectId, seat: "lily" as const, api: drive }

  /* ── 2. 範圍外的 id 一律當作不存在 ─────────────────────────────────── */
  let outside = ""
  try { await cloud.renameCloudItem({ ...ctx, id: "x1", name: "偷改" }) } catch (e) { outside = (e as { code?: string }).code ?? "" }
  check("2 改別的專案的檔 → not_found", outside === "not_found" && drive.nodes.get("x1")!.name === "別的專案的檔.pdf")
  let rootMove = ""
  try { await cloud.moveCloudItem({ ...ctx, id: "p07", targetId: "s01" }) } catch (e) { rootMove = (e as { code?: string }).code ?? "" }
  check("2 專案資料夾本身不能搬", rootMove === "not_allowed")
  let intoSelf = ""
  await cloud.createCloudFolder({ ...ctx, parentId: "s04", name: "子資料夾" })
  const child = [...drive.nodes.values()].find((n) => n.name === "子資料夾")!
  try { await cloud.moveCloudItem({ ...ctx, id: "s04", targetId: child.id }) } catch (e) { intoSelf = (e as { code?: string }).code ?? "" }
  check("2 不能搬進自己底下", intoSelf === "invalid")

  /* ── 3. 建資料夾、改名、搬移 ─────────────────────────────────────── */
  check("3 建資料夾：雲端有、登記簿有", child.parents?.[0] === "s04" && !!(await db.driveFolder.findFirst({ where: { workspaceId, driveFolderId: child.id } })))
  let dup = ""
  try { await cloud.createCloudFolder({ ...ctx, parentId: "s04", name: "子資料夾" }) } catch (e) { dup = (e as { code?: string }).code ?? "" }
  check("3 同名資料夾擋下", dup === "invalid")
  await cloud.renameCloudItem({ ...ctx, id: "m1", name: "20261001 - 商會會議摘要" })
  check("3 改名時補回副檔名", drive.nodes.get("m1")!.name === "20261001 - 商會會議摘要.md")
  const m1 = await db.operatingAsset.findFirstOrThrow({ where: { workspaceId, driveFileId: "m1" } })
  check("3 登記簿：手動名稱、原始檔名不變", m1.displayName === "20261001 - 商會會議摘要.md" && m1.nameSource === "human" && m1.originalName === "20261001 - 會議摘要.md", m1)
  await cloud.moveCloudItem({ ...ctx, id: "m1", targetId: "s01" })
  check("3 搬移：雲端與登記簿一致", drive.nodes.get("m1")!.parents?.[0] === "s01" && (await db.operatingAsset.findFirstOrThrow({ where: { workspaceId, driveFileId: "m1" } })).driveParentId === "s01")

  /* ── 4. 客戶共用：沒確認就擋 ─────────────────────────────────────── */
  const before = drive.writes
  let shared = ""
  try { await cloud.renameCloudItem({ ...ctx, id: "c1", name: "改名" }) } catch (e) { shared = (e as { code?: string }).code ?? "" }
  check("4 共用資料夾的檔沒確認 → 擋下、雲端沒動", shared === "needs_shared_confirmation" && drive.writes === before)
  let intoShared = ""
  try { await cloud.moveCloudItem({ ...ctx, id: "m1", targetId: "sh" }) } catch (e) { intoShared = (e as { code?: string }).code ?? "" }
  check("4 搬進共用資料夾也要確認", intoShared === "needs_shared_confirmation")
  await cloud.renameCloudItem({ ...ctx, id: "c1", name: "客戶提供資料", confirmShared: true })
  check("4 確認後可以改", drive.nodes.get("c1")!.name === "客戶提供資料.pdf")
  let upShared = ""
  try { await cloud.startCloudUpload({ ...ctx, folderId: "sh", name: "a.pdf", mimeType: "application/pdf", size: 10, origin: "https://x" }) } catch (e) { upShared = (e as { code?: string }).code ?? "" }
  check("4 上傳到共用資料夾也要確認", upShared === "needs_shared_confirmation")

  /* ── 5. 封存（不刪除） ──────────────────────────────────────────── */
  await cloud.archiveCloudItem({ ...ctx, id: "m1" })
  const archive = [...drive.nodes.values()].find((n) => n.name === "_封存")
  check("5 封存：建 _封存 並搬進去", archive?.parents?.[0] === "p07" && drive.nodes.get("m1")!.parents?.[0] === archive?.id)
  check("5 封存後檔案還在雲端與登記簿", drive.nodes.has("m1") && (await db.operatingAsset.findFirstOrThrow({ where: { workspaceId, driveFileId: "m1" } })).driveRemovedAt === null)
  await cloud.archiveCloudItem({ ...ctx, id: child.id })
  check("5 第二次封存沿用同一個 _封存", [...drive.nodes.values()].filter((n) => n.name === "_封存").length === 1 && child.parents?.[0] === archive?.id)
  let archiveSelf = ""
  try { await cloud.archiveCloudItem({ ...ctx, id: archive!.id }) } catch (e) { archiveSelf = (e as { code?: string }).code ?? "" }
  check("5 _封存 本身不能封存", archiveSelf === "not_allowed")

  /* ── 6. 稽核紀錄 ────────────────────────────────────────────────── */
  const audits = await db.driveAction.findMany({ where: { workspaceId, batchId: { startsWith: "ui-" } } })
  check("6 每個寫入都有一列稽核", audits.length === drive.writes, { audits: audits.length, writes: drive.writes })
  check("6 稽核記下誰做的", audits.every((a) => a.checkNote === "Lily 在專案頁操作"))
  const hist = await cloud.getCloudFileHistory({ workspaceId, projectId, fileId: "m1" })
  check("6 檔案紀錄有備份、改名、搬移", hist.some((e) => e.text.includes("存入 R2")) && hist.some((e) => e.text.includes("改名")) && hist.some((e) => e.text.includes("搬到")), hist)

  /* ── 7. 上傳：先開工作階段，傳完再登記並備份 ─────────────────────── */
  const started = await cloud.startCloudUpload({ ...ctx, folderId: "s01", name: "報價單/v2.pdf", mimeType: "application/pdf", size: 12, origin: "https://app.example.test" })
  check("7 開工作階段：名稱去掉斜線、放在指定資料夾", started.uploadUrl.startsWith("https://upload.") && drive.sessions[0]?.parentId === "s01" && !drive.sessions[0]?.name.includes("/"), drive.sessions)
  drive.add({ id: "up1", name: started.name, mimeType: "application/pdf", parent: "s01", content: b("%PDF uploaded") })
  const fin = await cloud.finishCloudUpload({ ...ctx, fileId: "up1", store })
  check("7 傳完：登記並備份到 R2", fin.backedUp === true && fin.error === null, fin)
  const up = await db.operatingAsset.findFirst({ where: { workspaceId, driveFileId: "up1" }, include: { versions: true } })
  check("7 登記簿有這個檔與一個 ok 版本", up?.versions.length === 1 && up.versions[0].status === "ok")
  let foreign = ""
  drive.add({ id: "up2", name: "放錯.pdf", mimeType: "application/pdf", parent: "p08", content: b("%PDF") })
  try { await cloud.finishCloudUpload({ ...ctx, fileId: "up2", store }) } catch (e) { foreign = (e as { code?: string }).code ?? "" }
  check("7 不在這個專案範圍的檔不登記", foreign === "not_found")

  /* ── 8. 排程同步讀到這些變動：不誤標 ─────────────────────────────── */
  const inc = await vault.runIncrementalSync({ connection: await db.driveConnection.findUniqueOrThrow({ where: { workspaceId } }), api: drive, store, budgetMs: 30_000 })
  check("8 同步沒有錯、沒有移除", inc.errors.length === 0 && inc.removed === 0, inc)
  const m1After = await db.operatingAsset.findFirstOrThrow({ where: { workspaceId, driveFileId: "m1" } })
  check("8 手動名稱不被同步覆蓋", m1After.displayName === "20261001 - 商會會議摘要.md")
} finally {
  await db.driveAction.deleteMany({ where: { workspaceId } })
  await db.projectDriveLink.deleteMany({ where: { workspaceId } })
  await db.operatingAssetVersion.deleteMany({ where: { workspaceId } })
  await db.operatingAsset.deleteMany({ where: { workspaceId } })
  await db.driveFolder.deleteMany({ where: { workspaceId } })
  await db.driveConnection.deleteMany({ where: { workspaceId } })
  await db.project.deleteMany({ where: { id: { in: [projectId, otherProjectId] } } })
  await db.profile.deleteMany({ where: { id: profileId } })
  await db.$disconnect()
}

console.log(`drive-cloud proof: ${passed}/${passed + failures.length}`)
if (failures.length > 0) {
  for (const name of failures) console.error("  ✗ " + name)
  process.exit(1)
}
