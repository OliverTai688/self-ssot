/**
 * RES-043 GD-4 AI 命名的資料庫實證：假的雲端 → 完整抓取 → 候選（排除共用資料夾與已符合規則的）→
 * 提案（假的命名者，不呼叫 Claude）→ 試跑 → 改名 → 同步 → 復原 → 再同步。
 *
 * 只對本機拋棄式 Postgres 跑；不碰 R2、不連 Google、不呼叫 Claude。
 *
 *   DATABASE_URL=postgresql://postgres@127.0.0.1:5548/reorg_proof pnpm ops:drive-naming:proof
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
const naming = await import("../src/lib/drive/drive-naming")
const { createLocalVaultStore } = await import("../src/lib/drive/vault-store")
const vault = await import("../src/lib/services/drive-vault.service")
const svc = await import("../src/lib/services/drive-naming.service")
type DriveApi = import("../src/lib/drive/drive-api").DriveApi
type DriveOrganizerApi = import("../src/lib/drive/drive-api").DriveOrganizerApi
type DriveFileMeta = import("../src/lib/drive/drive-api").DriveFileMeta
type DriveChange = import("../src/lib/drive/drive-api").DriveChange
type NameSuggestion = import("../src/lib/drive/drive-naming").NameSuggestion

type Node = DriveFileMeta & { content?: Buffer; exportContent?: Buffer; description?: string; appProperties?: Record<string, string>; renamable: boolean }

class FakeDrive implements DriveApi, DriveOrganizerApi {
  nodes = new Map<string, Node>()
  changes: DriveChange[] = []
  renames = 0
  add(n: { id: string; name: string; mimeType: string; parent: string | null; content?: Buffer; exportContent?: Buffer; renamable?: boolean }) {
    const node: Node = {
      id: n.id,
      name: n.name,
      mimeType: n.mimeType,
      parents: n.parent ? [n.parent] : [],
      version: "1",
      modifiedTime: "2026-11-20T00:00:00.000Z",
      owners: [{ emailAddress: "team@example.test" }],
      content: n.content,
      exportContent: n.exportContent,
      size: n.content ? String(n.content.length) : undefined,
      md5Checksum: n.content ? createHash("md5").update(n.content).digest("hex") : undefined,
      renamable: n.renamable ?? true,
    }
    this.nodes.set(n.id, node)
  }
  meta(node: Node): DriveFileMeta {
    const { content: _c, exportContent: _e, description: _d, appProperties: _a, renamable: _r, ...rest } = node
    return { ...rest, parents: [...(node.parents ?? [])] }
  }
  bump(node: Node) {
    node.version = String(Number(node.version) + 1)
    this.changes.push({ fileId: node.id, file: this.meta(node) })
  }
  async about() {
    return { emailAddress: "team@example.test" }
  }
  async getFile(id: string) {
    const node = this.nodes.get(id)
    return node ? this.meta(node) : null
  }
  async listChildren(folderId: string) {
    return [...this.nodes.values()].filter((n) => n.parents?.includes(folderId)).map((n) => this.meta(n))
  }
  async download(id: string) {
    const node = this.nodes.get(id)
    if (!node?.content) throw new DriveApiError(404, "notFound")
    return node.content
  }
  async exportFile(id: string) {
    const node = this.nodes.get(id)
    if (!node?.exportContent) throw new DriveApiError(404, "notFound")
    return node.exportContent
  }
  async getStartPageToken() {
    return String(this.changes.length)
  }
  async listChanges(token: string) {
    const start = Number(token)
    const page = this.changes.slice(start)
    return { changes: page, newStartPageToken: String(start + page.length) }
  }
  async getAccess(id: string) {
    const node = this.nodes.get(id)
    if (!node) return null
    return {
      id,
      name: node.name,
      mimeType: node.mimeType,
      parents: [...(node.parents ?? [])],
      trashed: false,
      version: node.version,
      md5Checksum: node.md5Checksum,
      ownedByMe: true,
      description: node.description,
      canMove: true,
      canRename: node.renamable,
      canAddChildren: node.mimeType === FOLDER_MIME,
    }
  }
  async listPermissions() {
    return []
  }
  async findChildFolder() {
    return null
  }
  async createFolder(): Promise<DriveFileMeta> {
    throw new Error("not used")
  }
  async moveItem(): Promise<DriveFileMeta> {
    throw new Error("not used")
  }
  async createUploadSession(): Promise<string> {
    throw new Error("not used")
  }
  async renameItem(input: { id: string; name: string; description?: string; appProperties?: Record<string, string> }) {
    const node = this.nodes.get(input.id)
    if (!node) throw new DriveApiError(404, "notFound")
    if (!node.renamable) throw new DriveApiError(403, "insufficientFilePermissions")
    node.name = input.name
    if (input.description !== undefined) node.description = input.description
    if (input.appProperties) node.appProperties = { ...node.appProperties, ...input.appProperties }
    this.renames += 1
    this.bump(node)
    return this.meta(node)
  }
}

let passed = 0
const failures: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed += 1
  else failures.push(name + (detail === undefined ? "" : " → " + JSON.stringify(detail)))
}

/* ── 0. 純函式 ──────────────────────────────────────────────────────── */
const s = (name: string, keep = false): NameSuggestion => ({ keep, name, date: null, kind: "x", reason: "r", confidence: 0.9 })
check("0 保留副檔名", naming.finalName({ suggestion: s("20261201_需求書_網站（商會）"), originalName: "需求書v2.docx", currentName: "需求書v2.docx", mimeType: "application/msword" }) === "20261201_需求書_網站（商會）.docx")
check("0 Google 文件不加副檔名", naming.finalName({ suggestion: s("20261113 - 會議（商會）"), originalName: "會議筆記", currentName: "會議筆記", mimeType: "application/vnd.google-apps.document" }) === "20261113 - 會議（商會）")
check("0 Claude 說不用改 → 不改", naming.finalName({ suggestion: s("x", true), originalName: "a.pdf", currentName: "a.pdf", mimeType: "application/pdf" }) === null)
check("0 沒有日期開頭 → 不採用", naming.finalName({ suggestion: s("需求書"), originalName: "a.pdf", currentName: "a.pdf", mimeType: "application/pdf" }) === null)
check("0 斜線被清掉", !naming.sanitizeName("a/b\\c").includes("/"))
check("0 認得已符合規則的報價單", naming.conformsToRule("20261118-mk-01 報價單 - 活動.pdf"))
check("0 認得已符合規則的會議紀錄", naming.conformsToRule("20261109 - AI 協作需求訪談會議記錄（社群｜客戶B）.pdf"))
check("0 說明欄：寫一次、不重複、可拿掉", naming.descriptionWithOriginal(naming.descriptionWithOriginal("備註", "舊.pdf"), "舊.pdf") === "備註\n原始檔名：舊.pdf" && naming.descriptionWithoutOriginal("備註\n原始檔名：舊.pdf") === "備註")

/* ── 準備：雲端與登記簿 ─────────────────────────────────────────────── */
const workspaceId = randomUUID()
process.env.GOOGLE_DRIVE_CLIENT_ID = "proof"
process.env.GOOGLE_DRIVE_CLIENT_SECRET = "proof"
process.env.DRIVE_TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("base64")
const store = createLocalVaultStore(await mkdtemp(path.join(os.tmpdir(), "drive-naming-proof-")))
const b = (t: string) => Buffer.from(t, "utf8")
const ROOT = "root"
const drive = new FakeDrive()
drive.add({ id: ROOT, name: "2_2026 Projects", mimeType: FOLDER_MIME, parent: null })
drive.add({ id: "f-p", name: "1_專案", mimeType: FOLDER_MIME, parent: ROOT })
drive.add({ id: "f-07", name: "07_商會 SSOT", mimeType: FOLDER_MIME, parent: "f-p" })
drive.add({ id: "f-spec", name: "03_目標與規格書", mimeType: FOLDER_MIME, parent: "f-07" })
drive.add({ id: "f-shared", name: "[共用] 客戶資料夾", mimeType: FOLDER_MIME, parent: "f-07" })
drive.add({ id: "f-site", name: "網站素材庫", mimeType: FOLDER_MIME, parent: "f-07" })
drive.add({ id: "f-co", name: "2_公司營運", mimeType: FOLDER_MIME, parent: ROOT })
drive.add({ id: "f-fin", name: "01_治理與財務", mimeType: FOLDER_MIME, parent: "f-co" })
drive.add({ id: "d-req", name: "需求書v2.docx", mimeType: "application/msword", parent: "f-spec", content: b("req") })
drive.add({ id: "g-meet", name: "會議筆記", mimeType: "application/vnd.google-apps.document", parent: "f-spec", exportContent: b("meet") })
drive.add({ id: "d-logo", name: "logo.png", mimeType: "image/png", parent: "f-shared", content: b("png") })
drive.add({ id: "d-photo", name: "IMG_0001.jpg", mimeType: "image/jpeg", parent: "f-site", content: b("jpg") })
drive.add({ id: "d-fin", name: "財務試算.xlsx", mimeType: "application/vnd.ms-excel", parent: "f-fin", content: b("xls") })
drive.add({ id: "d-ok", name: "20261118-mk-01 報價單 - 活動.pdf", mimeType: "application/pdf", parent: "f-spec", content: b("%PDF") })
drive.add({ id: "d-vague", name: "新文件.pdf", mimeType: "application/pdf", parent: "f-spec", content: b("%PDF v") })
drive.add({ id: "d-lock", name: "別人的檔.pdf", mimeType: "application/pdf", parent: "f-spec", content: b("%PDF l"), renamable: false })

const NAMES: Record<string, NameSuggestion> = {
  "需求書v2.docx": s("20261201_需求書_網站改版（商會 SSOT）"),
  會議筆記: s("20261113 - AI 應用情境討論（商會）"),
  "財務試算.xlsx": s("20261130_試算表_公司財務"),
  "新文件.pdf": s("新文件", true),
  "別人的檔.pdf": s("20261101_提案書_別人的檔（商會 SSOT）"),
}
const asked: string[] = []
const namer = async (candidate: { name: string }) => {
  asked.push(candidate.name)
  const suggestion = NAMES[candidate.name]
  if (!suggestion) throw new Error("unexpected " + candidate.name)
  return suggestion
}

try {
  const config = vault.readDriveConfig()
  await vault.saveDriveConnection({ workspaceId, accountEmail: "team@example.test", refreshToken: "1//p", scope: "drive", rootFolderId: ROOT, tokenKey: config.tokenKey, connectedByProfileId: null })
  const full = await vault.runFullCrawl({ connection: await db.driveConnection.findUniqueOrThrow({ where: { workspaceId } }), api: drive, store })
  check("1 完整抓取沒有錯", full.errors.length === 0, full.errors)

  /* ── 2. 候選：排除共用資料夾、已符合規則的 ───────────────────────── */
  const { candidates, skipped } = await svc.collectNamingCandidates({ workspaceId, excludeFolderIds: ["f-site"] })
  const names = candidates.map((c) => c.name)
  check("2 名稱有「共用」的資料夾裡的檔不列入", !names.includes("logo.png"))
  check("2 指定排除的資料夾（網站素材庫）不列入", !names.includes("IMG_0001.jpg"))
  check("2 已符合規則的不列入", !names.includes("20261118-mk-01 報價單 - 活動.pdf") && skipped.conforming === 1, skipped)
  check("2 候選 5 個", candidates.length === 5, names)
  check("2 專案簡稱從資料夾取出", candidates.find((c) => c.name === "需求書v2.docx")?.project === "商會 SSOT")

  /* ── 3. 提案 ────────────────────────────────────────────────────── */
  const batch = "naming-proof"
  const proposed = await svc.proposeNames({ workspaceId, batchId: batch, candidates, namer, loadContent: async () => null, concurrency: 2 })
  check("3 提案 4 筆、Claude 說不用改的 1 筆", proposed.proposed === 4 && proposed.kept === 1, proposed)
  check("3 提案不碰雲端", drive.renames === 0)
  const again = await svc.proposeNames({ workspaceId, batchId: batch, candidates, namer, loadContent: async () => null })
  check("3 重跑不會重複提案", again.proposed === 0 && again.skippedExisting === 4, again)
  const req = await db.driveAction.findFirst({ where: { batchId: batch, targetId: "d-req" } })
  check("3 保留副檔名", req?.newName === "20261201_需求書_網站改版（商會 SSOT）.docx", req?.newName)

  /* ── 3b. 同資料夾重名：加 -2 ───────────────────────────────────── */
  await svc.proposeNames({ workspaceId, batchId: "naming-dup", candidates: candidates.filter((c) => c.name === "新文件.pdf" || c.name === "別人的檔.pdf"), namer: async () => s("20261201_提案書_網站改版（商會 SSOT）"), loadContent: async () => null })
  const dupNames = (await db.driveAction.findMany({ where: { batchId: "naming-dup" }, orderBy: { seq: "asc" } })).map((r) => r.newName).sort()
  check("3b 同資料夾重名時第二個加 -2", dupNames.length === 2 && dupNames.includes("20261201_提案書_網站改版（商會 SSOT）.pdf") && dupNames.includes("20261201_提案書_網站改版（商會 SSOT）-2.pdf"), dupNames)
  await db.driveAction.deleteMany({ where: { batchId: "naming-dup" } })

  /* ── 4. 試跑 ────────────────────────────────────────────────────── */
  const status = async (id: string) => (await db.driveAction.findFirst({ where: { batchId: batch, targetId: id } }))?.status
  await svc.checkRenameBatch({ workspaceId, batchId: batch, api: drive })
  check("4 一般檔 ready", (await status("d-req")) === "ready" && (await status("g-meet")) === "ready")
  check("4 機密檔要 Owner 點頭", (await status("d-fin")) === "needs_owner", await status("d-fin"))
  check("4 改不了名的擋下", (await status("d-lock")) === "blocked")
  check("4 試跑保留 AI 的理由", ((await db.driveAction.findFirst({ where: { batchId: batch, targetId: "d-req" } }))?.checkNote ?? "").includes("信心 90%"))
  check("4 試跑不碰雲端", drive.renames === 0)

  /* ── 4b. 搬移或改名讓版本號增加、內容沒變：仍然可以改 ───────────── */
  const bumped = drive.nodes.get("d-req")!
  bumped.version = String(Number(bumped.version) + 1)
  await db.operatingAsset.updateMany({ where: { workspaceId, driveFileId: "d-req" }, data: { driveVersion: bumped.version } })
  await svc.checkRenameBatch({ workspaceId, batchId: batch, api: drive })
  check("4b 版本號變了但 md5 相同 → 仍然 ready", (await status("d-req")) === "ready", await status("d-req"))
  check("4b copyIsCurrent：一般檔看 md5", svc.copyIsCurrent({ driveVersion: "1", driveMd5: "a" }, "9", { version: "9", md5Checksum: "a" }) && !svc.copyIsCurrent({ driveVersion: "1", driveMd5: "a" }, "9", { md5Checksum: "b" }))
  check("4b copyIsCurrent：Google 文件看版本", svc.copyIsCurrent({ driveVersion: "3", driveMd5: null }, "3", { version: "3" }) && !svc.copyIsCurrent({ driveVersion: "3", driveMd5: null }, "4", { version: "4" }))

  /* ── 5. 執行 ────────────────────────────────────────────────────── */
  const run = await svc.applyRenameBatch({ workspaceId, batchId: batch, api: drive })
  check("5 改了 2 個（機密與擋下的不動）", run.done === 2 && drive.renames === 2, run)
  const reqNode = drive.nodes.get("d-req")!
  check("5 雲端檔名改成 AI 名", reqNode.name === "20261201_需求書_網站改版（商會 SSOT）.docx")
  check("5 說明欄寫原始檔名", reqNode.description === "原始檔名：需求書v2.docx", reqNode.description)
  check("5 appProperties 寫系統編號", /^AST-DRV-/.test(reqNode.appProperties?.personalOsRef ?? ""), reqNode.appProperties)
  const reqAsset = await db.operatingAsset.findFirstOrThrow({ where: { workspaceId, driveFileId: "d-req" } })
  check("5 登記簿：主名稱是 AI 名、原始檔名不變", reqAsset.displayName === reqNode.name && reqAsset.originalName === "需求書v2.docx" && reqAsset.nameSource === "ai", reqAsset)
  check("5 機密檔沒動", drive.nodes.get("d-fin")!.name === "財務試算.xlsx")
  const run2 = await svc.applyRenameBatch({ workspaceId, batchId: batch, api: drive, includeConfidential: true })
  check("5 Owner 點頭後機密檔也改", run2.done === 1 && drive.nodes.get("d-fin")!.name === "20261130_試算表_公司財務.xlsx", run2)

  /* ── 6. 同步：雲端改名後，登記簿的主名稱與原始檔名都不被覆蓋 ──────── */
  const inc = await vault.runIncrementalSync({ connection: await db.driveConnection.findUniqueOrThrow({ where: { workspaceId } }), api: drive, store, budgetMs: 30_000 })
  check("6 同步沒有錯、沒有移除", inc.errors.length === 0 && inc.removed === 0, inc)
  const after = await db.operatingAsset.findFirstOrThrow({ where: { workspaceId, driveFileId: "g-meet" } })
  check("6 Google 文件改名後原始檔名仍是舊名", after.originalName === "會議筆記" && after.displayName === "20261113 - AI 應用情境討論（商會）", after)

  /* ── 7. 提案之後有人改了檔名：不覆蓋 ─────────────────────────────── */
  await svc.proposeNames({ workspaceId, batchId: "naming-proof-2", candidates: [{ ...candidates.find((c) => c.name === "需求書v2.docx")!, fileId: "d-ok", name: "20261118-mk-01 報價單 - 活動.pdf" }], namer: async () => s("20261118_報價單_活動（商會 SSOT）"), loadContent: async () => null })
  drive.nodes.get("d-ok")!.name = "有人剛改的名字.pdf"
  await svc.checkRenameBatch({ workspaceId, batchId: "naming-proof-2", api: drive })
  check("7 檔名在提案後被改過 → 擋下", (await db.driveAction.findFirst({ where: { batchId: "naming-proof-2" } }))?.status === "blocked")

  /* ── 8. 復原 ────────────────────────────────────────────────────── */
  const undo = await svc.undoRenameBatch({ workspaceId, batchId: batch, api: drive })
  check("8 三個都改回來", undo.undone === 3, undo)
  check("8 雲端檔名與說明欄還原", reqNode.name === "需求書v2.docx" && reqNode.description === "", reqNode)
  const back = await db.operatingAsset.findFirstOrThrow({ where: { workspaceId, driveFileId: "d-req" } })
  check("8 登記簿回到原始檔名、跟著雲端", back.displayName === "需求書v2.docx" && back.nameSource === "original", back)
  const inc2 = await vault.runIncrementalSync({ connection: await db.driveConnection.findUniqueOrThrow({ where: { workspaceId } }), api: drive, store, budgetMs: 30_000 })
  check("8 復原後同步沒有錯", inc2.errors.length === 0 && inc2.removed === 0, inc2)
} finally {
  await db.driveAction.deleteMany({ where: { workspaceId } })
  await db.operatingAssetVersion.deleteMany({ where: { workspaceId } })
  await db.operatingAsset.deleteMany({ where: { workspaceId } })
  await db.driveFolder.deleteMany({ where: { workspaceId } })
  await db.driveConnection.deleteMany({ where: { workspaceId } })
  await db.$disconnect()
}

console.log(`drive-naming proof: ${passed}/${passed + failures.length}`)
if (failures.length > 0) {
  for (const name of failures) console.error("  ✗ " + name)
  process.exit(1)
}
