/**
 * RES-043 GD-4 雲端重組的資料庫實證：假的雲端（含權限繼承與擁有者限制）→ 完整抓取 → 編譯 → 試跑 →
 * 先建資料夾 → Owner 分享 → 搬移 → 增量同步 → 復原 → 再同步。
 *
 * 只對本機拋棄式 Postgres 跑（DATABASE_URL 不是 127.0.0.1／localhost 就拒絕），不碰 R2、不連 Google。
 *
 *   DATABASE_URL=postgresql://postgres@127.0.0.1:5547/reorg_proof pnpm ops:drive-reorg:proof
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
const { compileReorg, accessLoss } = await import("../src/lib/drive/drive-reorg")
const { createLocalVaultStore } = await import("../src/lib/drive/vault-store")
const vault = await import("../src/lib/services/drive-vault.service")
const reorg = await import("../src/lib/services/drive-reorg.service")
type DriveApi = import("../src/lib/drive/drive-api").DriveApi
type DriveOrganizerApi = import("../src/lib/drive/drive-api").DriveOrganizerApi
type DriveFileMeta = import("../src/lib/drive/drive-api").DriveFileMeta
type DriveChange = import("../src/lib/drive/drive-api").DriveChange
type AccessEntry = import("../src/lib/drive/drive-reorg").AccessEntry

/* ------------------------------------------------------------------ */
/* 假的雲端：權限沿著資料夾往下繼承；有些檔這個帳號搬不動                */
/* ------------------------------------------------------------------ */

type Node = DriveFileMeta & { content?: Buffer; direct: AccessEntry[]; movable: boolean }

class FakeDrive implements DriveApi, DriveOrganizerApi {
  nodes = new Map<string, Node>()
  changes: DriveChange[] = []
  created = 0
  moves = 0

  add(n: { id: string; name: string; mimeType: string; parent: string | null; owner?: string; content?: Buffer; size?: string; share?: AccessEntry[]; movable?: boolean }) {
    const node: Node = {
      id: n.id,
      name: n.name,
      mimeType: n.mimeType,
      parents: n.parent ? [n.parent] : [],
      version: "1",
      modifiedTime: "2026-12-01T00:00:00.000Z",
      owners: [{ emailAddress: n.owner ?? "team@example.test" }],
      content: n.content,
      size: n.size ?? (n.content ? String(n.content.length) : undefined),
      md5Checksum: n.content ? createHash("md5").update(n.content).digest("hex") : undefined,
      direct: [{ type: "user", role: "owner", emailAddress: n.owner ?? "team@example.test" }, ...(n.share ?? [])],
      movable: n.movable ?? true,
    }
    this.nodes.set(n.id, node)
    return node
  }
  share(id: string, entry: AccessEntry) {
    this.nodes.get(id)?.direct.push(entry)
  }
  effective(id: string): AccessEntry[] {
    const node = this.nodes.get(id)
    if (!node) return []
    const inherited = (node.parents ?? []).flatMap((parent) => this.effective(parent))
    // 繼承來的擁有者在子項目上是編輯者（和 Google 的行為一樣：子項目有自己的擁有者）。
    return [...node.direct, ...inherited.map((entry) => (entry.role === "owner" ? { ...entry, role: "writer" } : entry))]
  }
  meta(node: Node): DriveFileMeta {
    const { content: _c, direct: _d, movable: _m, ...rest } = node
    return { ...rest, parents: [...(node.parents ?? [])] }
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
  async exportFile(): Promise<Buffer> {
    throw new DriveApiError(404, "notFound")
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
    const mine = node.owners?.[0]?.emailAddress === "team@example.test"
    return {
      id,
      name: node.name,
      mimeType: node.mimeType,
      parents: [...(node.parents ?? [])],
      trashed: false,
      version: node.version,
      md5Checksum: node.md5Checksum,
      ownedByMe: mine,
      canMove: node.movable,
      canRename: node.movable,
      canAddChildren: node.mimeType === FOLDER_MIME,
    }
  }
  async listPermissions(id: string) {
    return this.effective(id).map((entry, index) => ({ id: String(index), ...entry })) as Awaited<ReturnType<DriveOrganizerApi["listPermissions"]>>
  }
  async findChildFolder(parentId: string, name: string) {
    return [...this.nodes.values()].find((n) => n.mimeType === FOLDER_MIME && n.parents?.includes(parentId) && n.name === name)?.id ?? null
  }
  async createFolder(name: string, parentId: string) {
    this.created += 1
    const node = this.add({ id: "new-" + this.created, name, mimeType: FOLDER_MIME, parent: parentId })
    this.changes.push({ fileId: node.id, file: this.meta(node) })
    return this.meta(node)
  }
  async createUploadSession(): Promise<string> {
    throw new Error("not used")
  }
  async renameItem(input: { id: string; name: string }) {
    const node = this.nodes.get(input.id)
    if (!node) throw new DriveApiError(404, "notFound")
    node.name = input.name
    return this.meta(node)
  }
  async moveItem(input: { id: string; addParent: string; removeParent: string; newName?: string | null }) {
    const node = this.nodes.get(input.id)
    if (!node) throw new DriveApiError(404, "notFound")
    if (!node.movable) throw new DriveApiError(403, "insufficientFilePermissions")
    if (!node.parents?.includes(input.removeParent)) throw new DriveApiError(400, "parentNotAChild")
    node.parents = [...node.parents.filter((p) => p !== input.removeParent), input.addParent]
    if (input.newName) node.name = input.newName
    this.moves += 1
    this.changes.push({ fileId: node.id, file: this.meta(node) })
    return this.meta(node)
  }
}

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
const store = createLocalVaultStore(await mkdtemp(path.join(os.tmpdir(), "drive-reorg-proof-")))
const bytes = (text: string) => Buffer.from(text, "utf8")
const LILY: AccessEntry = { type: "user", role: "writer", emailAddress: "lily@example.test" }
const CLIENT: AccessEntry = { type: "user", role: "reader", emailAddress: "client@example.test" }
const DOC = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

const ROOT = "root"
const drive = new FakeDrive()
drive.add({ id: ROOT, name: "2_2026 Projects", mimeType: FOLDER_MIME, parent: null })
drive.add({ id: "f-lily", name: "與Lily的合作專案", mimeType: FOLDER_MIME, parent: ROOT, share: [LILY] })
drive.add({ id: "f-ws", name: "0_工作區", mimeType: FOLDER_MIME, parent: "f-lily" })
drive.add({ id: "f-p01", name: "01.網站 - 3", mimeType: FOLDER_MIME, parent: "f-ws" })
drive.add({ id: "d-req", name: "網站需求書.pdf", mimeType: "application/pdf", parent: "f-p01", content: bytes("req") })
drive.add({ id: "d-quote", name: "報價單_回簽.pdf", mimeType: "application/pdf", parent: "f-p01", content: bytes("quote") })
drive.add({ id: "f-shared", name: "[共用] 官網/素材", mimeType: FOLDER_MIME, parent: "f-p01", share: [CLIENT] })
drive.add({ id: "d-logo", name: "logo.png", mimeType: "image/png", parent: "f-shared", content: bytes("png"), owner: "client@example.test", movable: false })
drive.add({ id: "d-lily", name: "＄＄＄試算＄＄＄.xlsx", mimeType: "application/vnd.ms-excel", parent: "f-lily", content: bytes("xls"), owner: "lily@example.test", movable: false })
drive.add({ id: "f-meet", name: "20260818股東會議", mimeType: FOLDER_MIME, parent: "f-ws" })
drive.add({ id: "d-audio", name: "股東會議（前半）.m4a", mimeType: "audio/mp4", parent: "f-meet", content: bytes("audio") })
drive.add({ id: "f-big", name: "影片區", mimeType: FOLDER_MIME, parent: "f-ws" })
drive.add({ id: "m-big", name: "宣傳片.mp4", mimeType: "video/mp4", parent: "f-big", content: bytes("x"), size: String(300 * 1024 * 1024) })
drive.add({ id: "f-proj", name: "[ PROJECT ] 網站 - 客戶A", mimeType: FOLDER_MIME, parent: ROOT })
drive.add({ id: "d-plan", name: "企劃書.docx", mimeType: DOC, parent: "f-proj", content: bytes("plan") })

const plan = {
  version: 1 as const,
  skeleton: ["1_專案/01_網站/01_合約與報價", "1_專案/01_網站/02_財務", "1_專案/17_汽車/01_合約與報價"],
  folderMoves: [
    { folderId: "f-shared", newPath: "1_專案/01_網站/[共用] 官網／素材" },
    { folderId: "f-meet", newPath: "2_公司營運/01_治理與財務/20260818 股東會議" },
    { folderId: "f-big", newPath: "4_自有產品與研究/影片區" },
  ],
  fileMoves: [
    { fileId: "d-req", newDir: "1_專案/01_網站/03_目標與規格書" },
    { fileId: "d-quote", newDir: "1_專案/01_網站/01_合約與報價" },
    { fileId: "d-plan", newDir: "1_專案/01_網站/03_目標與規格書" },
    { fileId: "d-lily", newDir: "2_公司營運/01_治理與財務" },
  ],
}

try {
  /* ── 0. 純函式：編譯會擋下互相打架的計畫 ─────────────────────────── */
  const folders0 = [
    { id: "a", parentId: ROOT, name: "A" },
    { id: "b", parentId: "a", name: "B" },
  ]
  const files0 = [{ fileId: "x", parentId: "b", name: "x.pdf" }]
  const bad = (p: Partial<typeof plan>) => compileReorg({ plan: { version: 1, skeleton: [], folderMoves: [], fileMoves: [], ...p }, folders: folders0, files: files0 }).errors
  check("0 同一個資料夾搬兩次被擋", bad({ folderMoves: [{ folderId: "a", newPath: "X" }, { folderId: "a", newPath: "Y" }] }).length > 0)
  check("0 子資料夾跟著上層搬又單獨搬被擋", bad({ folderMoves: [{ folderId: "a", newPath: "X" }, { folderId: "b", newPath: "Y" }] }).length > 0)
  check("0 檔案跟著資料夾搬又單獨搬被擋", bad({ folderMoves: [{ folderId: "a", newPath: "X" }], fileMoves: [{ fileId: "x", newDir: "Y" }] }).length > 0)
  check("0 兩個資料夾搬到同一個路徑被擋", bad({ folderMoves: [{ folderId: "a", newPath: "X" }, { folderId: "b", newPath: "X" }] }).length > 0)
  check("0 檔案搬進整個搬過去的資料夾被擋", bad({ folderMoves: [{ folderId: "b", newPath: "X" }], fileMoves: [{ fileId: "x", newDir: "X/sub" }] }).length > 0)
  check("0 路徑有 .. 被擋", bad({ skeleton: ["../外面"] }).length > 0)
  check("0 正常的計畫沒有錯", bad({ folderMoves: [{ folderId: "b", newPath: "X/B2" }], skeleton: ["Y"] }).length === 0)
  check("0 權限：失去編輯者會被抓到", accessLoss([LILY], [{ type: "user", role: "reader", emailAddress: "lily@example.test" }]).length === 1)
  check("0 權限：一樣或更高不算失去", accessLoss([LILY], [{ ...LILY, role: "writer" }]).length === 0)

  /* ── 1. 連線與完整抓取（建立登記簿與 R2 副本） ─────────────────────── */
  const config = vault.readDriveConfig()
  await vault.saveDriveConnection({ workspaceId, accountEmail: "team@example.test", refreshToken: "1//proof", scope: "drive", rootFolderId: ROOT, tokenKey: config.tokenKey, connectedByProfileId: null })
  const connection = await db.driveConnection.findUniqueOrThrow({ where: { workspaceId } })
  const full = await vault.runFullCrawl({ connection, api: drive, store })
  check("1 完整抓取沒有錯", full.errors.length === 0, full.errors)
  const conf = await db.operatingAsset.findFirst({ where: { workspaceId, driveFileId: "d-audio" }, select: { sensitivity: true } })
  check("1 股東會議錄音標成機密", conf?.sensitivity === "confidential", conf)

  /* ── 2. 編譯成一批 ─────────────────────────────────────────────── */
  const batch = "reorg-proof"
  const created = await reorg.createReorgBatch({ workspaceId, batchId: batch, plan })
  const creates = await db.driveAction.findMany({ where: { batchId: batch, kind: "create_folder" }, orderBy: { seq: "asc" } })
  const createPaths = creates.map((a) => a.toPath)
  check("2 每一層都建（1_專案、2_公司營運、4_自有…）", ["1_專案", "1_專案/01_網站", "2_公司營運", "2_公司營運/01_治理與財務", "4_自有產品與研究", "1_專案/17_汽車/01_合約與報價"].every((p) => createPaths.includes(p)), createPaths)
  check("2 整個搬過去的資料夾本身不建", !createPaths.includes("1_專案/01_網站/[共用] 官網／素材"))
  check("2 上層先建", createPaths.indexOf("1_專案") < createPaths.indexOf("1_專案/01_網站"))
  const sharedMove = await db.driveAction.findFirst({ where: { batchId: batch, targetId: "f-shared" } })
  check("2 名稱含斜線的共用資料夾不改名", sharedMove?.newName === null, sharedMove)
  const meetMove = await db.driveAction.findFirst({ where: { batchId: batch, targetId: "f-meet" } })
  check("2 要改名的資料夾記下新舊名", meetMove?.newName === "20260818 股東會議" && meetMove.oldName === "20260818股東會議", meetMove)
  check("2 共用資料夾算整棵樹的檔數", sharedMove?.fileCount === 1, sharedMove)
  check("2 編譯不碰雲端", drive.created === 0 && drive.moves === 0)
  check("2 全部是 planned", created.byStatus.planned === created.actions, created.byStatus)

  /* ── 3. 試跑（還沒分享新資料夾給 Lily） ─────────────────────────── */
  const check1 = await reorg.checkReorgBatch({ workspaceId, batchId: batch, api: drive })
  const status = async (id: string) => (await db.driveAction.findFirst({ where: { batchId: batch, targetId: id } }))?.status
  const note = async (id: string) => (await db.driveAction.findFirst({ where: { batchId: batch, targetId: id } }))?.checkNote ?? ""
  check("3 試跑不碰雲端", drive.created === 0 && drive.moves === 0)
  check("3 從合作空間搬出來會讓 Lily 失去權限 → 擋下", (await status("d-req")) === "blocked" && (await note("d-req")).includes("lil…@example.test"), await note("d-req"))
  check("3 摘要列出 Lily 會失去的權限", check1.accessLoss.some((l) => l.principal.includes("lil…@") && l.from === "writer"), check1.accessLoss)
  check("3 原本就只有團隊看得到的 → ready", (await status("d-plan")) === "ready", await note("d-plan"))
  check("3 R2 沒有副本的（太大的影片）→ 擋下", (await status("f-big")) === "blocked" && (await note("f-big")).includes("R2 沒有副本"), await note("f-big"))
  check("3 不是團隊帳號擁有、搬不動的 → 擋下", (await status("d-lily")) === "blocked" && (await note("d-lily")).includes("搬不動"), await note("d-lily"))
  check("3 建資料夾都是 ready", (await db.driveAction.count({ where: { batchId: batch, kind: "create_folder", status: { not: "ready" } } })) === 0)

  /* ── 4. 先只建資料夾 ─────────────────────────────────────────────── */
  const step4 = await reorg.applyReorgBatch({ workspaceId, batchId: batch, api: drive, kinds: ["create_folder"] })
  check("4 只建資料夾，沒有搬任何東西", drive.moves === 0 && step4.failedAt === null, step4)
  check("4 建好的資料夾都登記進登記簿", (await db.driveFolder.count({ where: { workspaceId, driveFolderId: { startsWith: "new-" } } })) === drive.created, drive.created)
  const projectsId = (await db.driveAction.findFirst({ where: { batchId: batch, toPath: "1_專案" } }))?.targetId as string
  const companyId = (await db.driveAction.findFirst({ where: { batchId: batch, toPath: "2_公司營運" } }))?.targetId as string
  const ownId = (await db.driveAction.findFirst({ where: { batchId: batch, toPath: "4_自有產品與研究" } }))?.targetId as string
  const again = await reorg.applyReorgBatch({ workspaceId, batchId: batch, api: drive, kinds: ["create_folder"] })
  check("4 重跑不會多建資料夾", again.done === 0 && (await db.driveFolder.count({ where: { workspaceId, driveFolderId: { startsWith: "new-" } } })) === drive.created)

  /* ── 5. Owner 把新資料夾分享給 Lily（在雲端手動做的事） ─────────────── */
  for (const id of [projectsId, companyId, ownId]) drive.share(id, LILY)
  await reorg.checkReorgBatch({ workspaceId, batchId: batch, api: drive })
  check("5 分享後需求書可以搬了", (await status("d-req")) === "ready", await note("d-req"))
  check("5 共用資料夾可以整個搬（裡面是客戶擁有的檔也沒關係）", (await status("f-shared")) === "ready", await note("f-shared"))
  check("5 含機密檔的資料夾要 Owner 點頭", (await status("f-meet")) === "needs_owner", await note("f-meet"))
  check("5 Lily 擁有的檔仍然擋下", (await status("d-lily")) === "blocked")

  /* ── 6. 執行（不含機密） ────────────────────────────────────────── */
  const run = await reorg.applyReorgBatch({ workspaceId, batchId: batch, api: drive })
  check("6 沒有失敗", run.failedAt === null, run)
  check("6 需求書搬到 03_目標與規格書", drive.nodes.get("d-req")?.parents?.[0] === (await db.driveAction.findFirst({ where: { batchId: batch, toPath: "1_專案/01_網站/03_目標與規格書", kind: "create_folder" } }))?.targetId)
  check("6 共用資料夾搬過去、名稱沒變", drive.nodes.get("f-shared")?.name === "[共用] 官網/素材")
  check("6 共用資料夾上客戶的權限跟著走", (await drive.listPermissions("d-logo")).some((p) => p.emailAddress === "client@example.test"))
  check("6 搬過去後 Lily 還看得到需求書", (await drive.listPermissions("d-req")).some((p) => p.emailAddress === "lily@example.test"))
  check("6 機密資料夾沒動", drive.nodes.get("f-meet")?.parents?.[0] === "f-ws")
  check("6 擋下的沒動", drive.nodes.get("d-lily")?.parents?.[0] === "f-lily" && drive.nodes.get("f-big")?.parents?.[0] === "f-ws")
  const reqAsset = await db.operatingAsset.findFirst({ where: { workspaceId, driveFileId: "d-req" } })
  check("6 登記簿的位置跟著更新", reqAsset?.driveParentId === drive.nodes.get("d-req")?.parents?.[0])

  /* ── 7. Owner 核准機密後再執行 ──────────────────────────────────── */
  const run2 = await reorg.applyReorgBatch({ workspaceId, batchId: batch, api: drive, includeConfidential: true })
  check("7 機密資料夾搬過去並改名", drive.nodes.get("f-meet")?.name === "20260818 股東會議" && run2.failedAt === null, run2)
  const meetFolder = await db.driveFolder.findFirst({ where: { workspaceId, driveFolderId: "f-meet" } })
  check("7 登記簿的資料夾名稱跟著改", meetFolder?.name === "20260818 股東會議", meetFolder)

  /* ── 7b. Owner 破例：沒有 R2 副本的檔也可以搬 ───────────────────── */
  const run3 = await reorg.applyReorgBatch({ workspaceId, batchId: batch, api: drive, acceptNoCopy: ["m-big"] })
  check("7b 沒指定破例的仍擋下、指定後照搬", drive.nodes.get("f-big")?.parents?.[0] === ownId && run3.failedAt === null, run3)
  check("7b 試跑紀錄寫明是破例", (await note("f-big")).includes("破例"), await note("f-big"))

  /* ── 8. 排程同步讀到這些變動：不會把搬走的東西當成移除 ───────────── */
  const conn2 = await db.driveConnection.findUniqueOrThrow({ where: { workspaceId } })
  const inc = await vault.runIncrementalSync({ connection: conn2, api: drive, store, budgetMs: 60_000 })
  check("8 同步沒有錯", inc.errors.length === 0, inc.errors)
  check("8 沒有任何東西被標成移除", inc.removed === 0, inc)
  check("8 檔案沒有重抓（內容沒變）", inc.captured === 0, inc)
  const still = await db.operatingAsset.count({ where: { workspaceId, driveRemovedAt: { not: null } } })
  check("8 登記簿裡沒有被誤標移除的檔", still === 0, still)
  const audio = await db.operatingAsset.findFirst({ where: { workspaceId, driveFileId: "d-audio" }, select: { sensitivity: true } })
  check("8 搬到新資料夾後機密等級還在（資料夾名仍有「股東」）", audio?.sensitivity === "confidential", audio)

  /* ── 9. 租約：排程同步進行中不能執行 ─────────────────────────────── */
  await vault.acquireSyncLease(conn2.id, 60_000)
  let leaseBlocked = false
  try {
    await reorg.applyReorgBatch({ workspaceId, batchId: batch, api: drive })
  } catch (error) {
    leaseBlocked = (error as Error).message === "sync_in_progress"
  }
  check("9 同步租約被佔住時拒絕執行", leaseBlocked)
  await vault.releaseSyncLease(conn2.id)

  /* ── 10. 復原 ───────────────────────────────────────────────────── */
  const moved = drive.moves
  const undo = await reorg.undoReorgBatch({ workspaceId, batchId: batch, api: drive })
  check("10 每一個搬過的都搬回去", undo.undone === 6, undo)
  check("10 需求書回到原資料夾", drive.nodes.get("d-req")?.parents?.[0] === "f-p01")
  check("10 改過名的資料夾名稱還原", drive.nodes.get("f-meet")?.name === "20260818股東會議" && drive.nodes.get("f-meet")?.parents?.[0] === "f-ws")
  check("10 共用資料夾回到原處", drive.nodes.get("f-shared")?.parents?.[0] === "f-p01")
  check("10 建好的資料夾留著（不刪）", drive.nodes.has(projectsId) && drive.moves === moved + 6)
  const inc2 = await vault.runIncrementalSync({ connection: await db.driveConnection.findUniqueOrThrow({ where: { workspaceId } }), api: drive, store, budgetMs: 60_000 })
  check("10 復原後同步也沒有誤標移除", inc2.removed === 0 && inc2.errors.length === 0, inc2)
  const reqBack = await db.operatingAsset.findFirst({ where: { workspaceId, driveFileId: "d-req" } })
  check("10 登記簿位置也回到原處", reqBack?.driveParentId === "f-p01")

  /* ── 11. 試跑之後雲端又被人動過：執行時當場停下 ──────────────────── */
  await reorg.createReorgBatch({ workspaceId, batchId: "reorg-proof-2", plan: { version: 1, skeleton: [], folderMoves: [], fileMoves: [{ fileId: "d-plan", newDir: "1_專案/01_網站/03_目標與規格書" }] } })
  const planNode = drive.nodes.get("d-plan") as Node
  const realMove = drive.moveItem.bind(drive)
  let sneaked = false
  drive.moveItem = async (input) => {
    // 在檢查和實際搬之間，有人把檔案拖到別的資料夾。
    if (!sneaked && input.id === "d-plan") {
      sneaked = true
      planNode.parents = [ROOT]
    }
    return realMove(input)
  }
  const raced = await reorg.applyReorgBatch({ workspaceId, batchId: "reorg-proof-2", api: drive })
  check("11 位置在中途變了 → 這一步失敗、整批停下", raced.failedAt !== null && raced.byStatus.failed === 1, raced)
} finally {
  await db.driveAction.deleteMany({ where: { workspaceId } })
  await db.operatingAssetVersion.deleteMany({ where: { workspaceId } })
  await db.operatingAsset.deleteMany({ where: { workspaceId } })
  await db.driveFolder.deleteMany({ where: { workspaceId } })
  await db.driveConnection.deleteMany({ where: { workspaceId } })
  await db.$disconnect()
}

console.log(`drive-reorg proof: ${passed}/${passed + failures.length}`)
if (failures.length > 0) {
  for (const name of failures) console.error("  ✗ " + name)
  process.exit(1)
}
