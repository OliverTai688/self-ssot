/**
 * 成員身分分開的資料庫實測（第 26j 輪 · Owner #85；設計 AUT-011）。由 ops:roundtrip 最後跑。
 *
 * 兩位成員 A、B＋負責人。第 26l 輪起每位成員有自己的工作台身分：A（遷移時的現任成員）沿用 'lily'，B 是自己的代號
 * （derivedMemberKey）；作者 Profile（26j）與工作台身分兩條都要把兩人分開：
 *   (1) 預設：A 看不到 B 的收據照片、收件、上傳的檔、私人檔——store、下載、搜尋、AI 換檔都查不到；各自看得到自己的。
 *       寫入：A 改不了 B 的收件、不能把 B 的收據放進自己的收件、不能改 B 的檔名；A 建的專案負責人是 A 自己（不是 B）。
 *   (2) 負責人替 A 打開「看其他成員的收據與收件、上傳的檔」：A 看得到 B 的（store、下載、搜尋），仍然改不了；
 *       B 不受影響；成員自己、或對負責人席位設定都被拒；變更寫進稽核。
 *   (3) 關掉後 A 又看不到。
 *   (4) 舊資料遷移（migration 的回填段落，交易內跑完就回滾；Owner #91）：目前有效成員恰一位且有 Profile → 舊的 lily 列
 *       （含已停用成員留下的）全部歸他；有效成員 0 位、沒有 Profile、2 位以上 → 不回填（維持 NULL＝退回席位比對）。
 *       負責人的列、已經有 Profile 的列不動；同一段跑兩次結果不變。
 *
 * 只對可拋棄的本機資料庫跑（與 check-seat-roundtrip 同一組護欄）。席位表原本的列先存起來，最後放回去。
 */
import "./load-local-env"

import fs from "node:fs"
import path from "node:path"

const CONFIRMATION_TEXT = "I_UNDERSTAND_THIS_WRITES_TEST_DATA"
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "::1"]

function target(): string {
  const url = process.env.OPERATING_PROOF_DATABASE_URL
  const reasons: string[] = []
  if (!url) reasons.push("OPERATING_PROOF_DATABASE_URL is missing.")
  if (process.env.PERSONAL_OS_OPERATING_PROOF_ALLOW_WRITES !== "1") reasons.push("PERSONAL_OS_OPERATING_PROOF_ALLOW_WRITES=1 is missing.")
  if (process.env.PERSONAL_OS_OPERATING_PROOF_CONFIRM !== CONFIRMATION_TEXT) reasons.push(`PERSONAL_OS_OPERATING_PROOF_CONFIRM=${CONFIRMATION_TEXT} is missing.`)
  if (url) {
    const parsed = new URL(url)
    if (!LOCAL_HOSTS.includes(parsed.hostname)) reasons.push(`target host "${parsed.hostname}" is not local.`)
    const identity = (value: string | undefined) => {
      try {
        if (!value) return null
        const u = new URL(value)
        return `${u.hostname}${u.pathname}`
      } catch {
        return null
      }
    }
    for (const name of ["DATABASE_URL", "DIRECT_URL", "DIRECT_DATABASE_URL"]) {
      if (identity(process.env[name]) === identity(url)) reasons.push(`OPERATING_PROOF_DATABASE_URL points at the same database as ${name}.`)
    }
  }
  if (reasons.length) {
    console.error("member identity roundtrip refused to run:\n  - " + reasons.join("\n  - "))
    process.exit(1)
  }
  return url as string
}

const url = target()
process.env.DATABASE_URL = url
process.env.DIRECT_URL = url
delete process.env.DIRECT_DATABASE_URL
process.env.PERSONAL_OS_OPERATING_DATA_SOURCE = "database"
process.env.R2_BUCKET_NAME ??= "rt-r26j"

const OWNER = "r26j-owner@r26j.test"
const A = "r26j-a@r26j.test"
const B = "r26j-b@r26j.test"
process.env.YUANZHAN_SEATS = `${OWNER}:yz,${A}:lily,${B}:lily`
process.env.PERSONAL_OS_TEAM_PROFILES = `${OWNER}:OWNER:Owner,${A}:PARTNER:A,${B}:PARTNER:B`

let checks = 0
let failed = 0
function check(name: string, ok: unknown, detail?: unknown) {
  checks += 1
  if (!ok) {
    failed += 1
    console.error(`FAIL  ${name}${detail === undefined ? "" : " — " + JSON.stringify(detail).slice(0, 400)}`)
  }
}

async function main() {
  const { db } = await import("../src/lib/db")
  const seats = await import("../src/lib/services/yuanzhan-seat.service")
  const actor = await import("../src/lib/auth/yuanzhan-actor")
  const { loadOperatingStoreWithPrivacy, findOperatingWorkspaceId } = await import("../src/lib/services/operating-store.service")
  const cmd = await import("../src/lib/services/operating-commands.service")
  const assets = await import("../src/lib/services/operating-assets.service")
  const { searchProjectLibrary } = await import("../src/lib/services/project-library-search.service")
  const att = await import("../src/lib/ai/journal-ai/attachments")

  const T = Date.now().toString(36).toUpperCase()
  const MARK = (k: string) => `R26JMARK${k}${T}`
  const saved = await db.operatingSeat.findMany()
  const createdAssets: string[] = []
  const createdIntake: string[] = []
  const createdFiles: string[] = []

  const profile = (email: string, role: "OWNER" | "PARTNER", fullName: string) =>
    db.profile.upsert({ where: { email }, create: { email, fullName, role }, update: {}, select: { id: true, email: true } })
  const po = await profile(OWNER, "OWNER", "R26J Owner")
  const pa = await profile(A, "PARTNER", "R26J A")
  const pb = await profile(B, "PARTNER", "R26J B")
  const user = (p: { id: string; email: string }, role: "OWNER" | "PARTNER") => ({ id: p.id, email: p.email, role })
  const uO = user(po, "OWNER")
  const uA = user(pa, "PARTNER")
  const uB = user(pb, "PARTNER")
  const seatO = { email: OWNER, actor: "yz", role: "owner" as const, canSwitchActor: false }
  let seatA = { email: A, actor: "lily", role: "member" as const, canSwitchActor: false }
  let seatB = { email: B, actor: "lily", role: "member" as const, canSwitchActor: false }
  let KB = "lily"
  const keyOfProfile = (pid: string) => (pid === pb.id ? KB : pid === po.id ? "yz" : "lily")

  try {
    await db.operatingSeat.deleteMany({})
    await db.operatingSeat.createMany({
      data: [
        { orgKey: "yzedtech", email: OWNER, displayName: "Owner", actor: "yz", canSwitchActor: false, profileRole: "OWNER", loginAllowed: true, status: "ACTIVE", source: "ui", position: 0 },
        { orgKey: "yzedtech", email: A, displayName: "成員 A", actor: "lily", memberKey: "lily", canSwitchActor: false, profileRole: "PARTNER", loginAllowed: true, status: "ACTIVE", source: "ui", position: 1 },
        { orgKey: "yzedtech", email: B, displayName: "成員 B", actor: "lily", canSwitchActor: false, profileRole: "PARTNER", loginAllowed: true, status: "ACTIVE", source: "ui", position: 2 },
      ],
    })
    const seatRow = async (email: string) => (await db.operatingSeat.findFirst({ where: { email }, select: { id: true } }))!.id
    const refresh = () => seats.loadYuanzhanSeatSnapshot()
    await refresh()
    // assert-change: 第 26l 輪（Owner #90）每位成員有自己的工作台身分，A、B 不再共用 'lily'；改驗「各自不同」
    // 第 26l 輪：B 沒存代號 → derivedMemberKey；A 是 'lily'（舊資料的主人）
    seatA = actor.resolveYuanzhanSeat(A) as typeof seatA
    seatB = actor.resolveYuanzhanSeat(B) as typeof seatB
    KB = seatB?.actor ?? ""
    check("seats: A keeps the legacy 'lily' identity, B has its own workbench identity", seatA?.actor === "lily" && KB === actor.derivedMemberKey(await seatRow(B)) && KB !== "lily", { a: seatA?.actor, b: KB })

    // ---- 寫入：A、B 各建一個專案（負責人＝本人，不是同身分的另一位）；負責人建一個兩人都沒參與的專案 ----
    let version = await cmd.readOperatingVersion()
    const run = async (u: typeof uA, seat: typeof seatA | typeof seatO, ref: string, changes: unknown[]) => {
      const res = await cmd.applyOperatingCommands(u as never, seat as never, version, [{ clientRef: ref, op: "create", ent: "R26J", label: ref, changes: changes as never }])
      version = res.version
      return { applied: res.applied.includes(ref), rejected: res.rejected.find((r) => r.clientRef === ref) }
    }
    const project = (id: string, owner: string) => ({ id, t: `26j 專案 ${id}`, client: "26j", owner, status: "進行中", type: "顧問", repo: "—", start: "2026-12-01" })
    const PX = `PRJ-R26J${T}-X`
    const PA = `PRJ-R26J${T}-A`
    const PB = `PRJ-R26J${T}-B`
    const mk = await run(uO, seatO, `r26j-px-${T}`, [{ collection: "projects", id: PX, op: "create", after: project(PX, "yz") }])
    check("setup: the owner creates a project neither member joins", mk.applied, mk.rejected)
    const mkA = await run(uA, seatA, `r26j-pa-${T}`, [{ collection: "projects", id: PA, op: "create", after: project(PA, "lily") }])
    const mkB = await run(uB, seatB, `r26j-pb-${T}`, [{ collection: "projects", id: PB, op: "create", after: project(PB, KB) }])
    check("write: each member can create a project led by themselves", mkA.applied && mkB.applied, [mkA.rejected, mkB.rejected])
    const ownerOf = async (ref: string) => (await db.operatingProjectProfile.findFirst({ where: { workbenchRef: ref }, select: { project: { select: { ownerId: true, id: true } } } }))?.project
    const prA = await ownerOf(PA)
    const prB = await ownerOf(PB)
    const prX = await ownerOf(PX)
    check("identity: A's project is owned by A's profile and B's by B's (not whoever is last on the seat list)", prA?.ownerId === pa.id && prB?.ownerId === pb.id, { a: prA?.ownerId, b: prB?.ownerId, pa: pa.id, pb: pb.id })
    const workspaceId = (await findOperatingWorkspaceId(cmd.OPERATING_WORKSPACE_SLUG))!
    check("setup: workspace exists", !!workspaceId)

    // ---- 植入：每位成員的收據照片、上傳的檔、私人檔、收件、私人文件庫檔 ----
    type Spec = { k: string; author: string; pid: string | null; origin: string; space?: string; projectId?: string | null }
    const keyOf = (k: string) => `operating/${workspaceId}/asset/r26j/${T}-${k.toLowerCase()}.jpg`
    const refOf = (k: string) => `AST-R26J-${k}-${T}`
    const specs: Spec[] = [
      { k: "RA", author: "lily", pid: pa.id, origin: "cashflow" }, // A 的收據
      { k: "RB", author: KB, pid: pb.id, origin: "cashflow" }, // B 的收據
      { k: "RL", author: "lily", pid: null, origin: "cashflow" }, // 舊列（遷移時對不到人）
      { k: "RO", author: "yz", pid: po.id, origin: "cashflow" }, // 負責人的收據
      { k: "UA", author: "lily", pid: pa.id, origin: "library", projectId: prX!.id }, // A 在沒參與的專案上傳
      { k: "UB", author: KB, pid: pb.id, origin: "library", projectId: prX!.id }, // B 在沒參與的專案上傳
      { k: "PB", author: KB, pid: pb.id, origin: "journal", space: "personal" }, // B 的私人檔
      { k: "PA", author: "lily", pid: pa.id, origin: "journal", space: "personal" }, // A 的私人檔
    ]
    for (const s of specs) {
      const row = await db.operatingAsset.create({
        data: {
          workspaceId, refCode: refOf(s.k), workbenchRef: refOf(s.k), kind: "image", displayName: `${MARK(s.k)}.jpg`, bucket: "rt-r26j",
          objectKey: keyOf(s.k), mimeType: "image/jpeg", sizeBytes: 10, status: "ready", space: s.space ?? "team",
          authorKey: s.author, authorProfileId: s.pid, origin: s.origin, extractedText: MARK(s.k), projectId: s.projectId ?? null,
        },
        select: { id: true },
      })
      createdAssets.push(row.id)
    }
    const intakeRow = async (k: string, pid: string, fileKey: string) => {
      // 主鍵與命令處理器同一條（resolveWorkbenchRowId），命令才找得到這一列（否則會被當成新建）
      const row = await db.operatingIntakeItem.create({
        data: { id: cmd.resolveWorkbenchRowId("intake", `IN-R26J-${k}-${T}`), workspaceId, workbenchRef: `IN-R26J-${k}-${T}`, actorKey: keyOfProfile(pid), actorProfileId: pid, title: MARK(k), amount: 100, status: "draft", file: { objectKey: fileKey, name: `${k}.jpg`, type: "image/jpeg", bytes: 10 } },
        select: { id: true },
      })
      createdIntake.push(row.id)
    }
    await intakeRow("IA", pa.id, keyOf("RA"))
    await intakeRow("IB", pb.id, keyOf("RB"))
    // 舊式收件照片（沒有資產列、只在收件裡）：下載走舊路徑三
    const LEGACY_B = `operating/intake/r26j-${T}/b-legacy.jpg`
    await intakeRow("IBL", pb.id, LEGACY_B)
    const lib = await db.operatingLibraryFile.create({
      data: { workspaceId, workbenchRef: `FILE-R26J-${T}`, name: MARK("LB"), space: "personal", authorKey: KB, authorProfileId: pb.id, versions: [] },
      select: { id: true },
    })
    createdFiles.push(lib.id)

    const storeText = async (pid: string) => JSON.stringify((await loadOperatingStoreWithPrivacy(workspaceId, pid)).store)
    const grant = async (pid: string, key: string) => {
      try {
        await assets.resolveDownloadGrant({ workspaceId, objectKey: key, seatKeys: [keyOfProfile(pid)], isOwnerSeat: false, profileId: pid })
        return "ok"
      } catch (error) {
        return error instanceof assets.AssetNotFoundError ? "404" : error instanceof assets.AssetForbiddenError ? "403" : `err:${(error as Error).message}`
      }
    }
    const searchNames = async (pid: string) => JSON.stringify((await searchProjectLibrary({ workspaceId, profileId: pid, q: "R26JMARK" })).hits)
    const hydrate = async (pid: string, k: string) =>
      JSON.stringify(await att.hydrateMessages([{ role: "user", content: [att.assetRef(refOf(k), "附件")] } as never], att.newHydrateContext(workspaceId, [keyOfProfile(pid)], pid)))

    /* (1) 預設：各自只看得到自己的 ------------------------------------------ */
    {
      const sA = await storeText(pa.id)
      const sB = await storeText(pb.id)
      check("(1) store A: own receipt, intake, upload and private file are there", ["RA", "IA", "UA", "PA"].every((k) => sA.includes(MARK(k))), sA.length)
      check("(1) store A: B's receipt, intake, upload, private file and private library file are not", ["RB", "IB", "IBL", "UB", "PB", "LB"].every((k) => !sA.includes(MARK(k))))
      check("(1) store B: own receipt, intake, upload, private file and private library file are there", ["RB", "IB", "UB", "PB", "LB"].every((k) => sB.includes(MARK(k))))
      check("(1) store B: A's receipt, intake, upload and private file are not", ["RA", "IA", "UA", "PA"].every((k) => !sB.includes(MARK(k))))
      check("(1) store: the owner's receipt stays with the owner", !sA.includes(MARK("RO")) && !sB.includes(MARK("RO")))
      // assert-change: 第 26l 輪 舊的 'lily' 資料只屬於持有 'lily' 的現任成員（Owner #91），另一位成員看不到（收緊）
      check("(1) store: an unattributed legacy lily receipt reaches only the holder of 'lily' (A), not the new member B", sA.includes(MARK("RL")) && !sB.includes(MARK("RL")))
      check("(1) store: no profile id goes to the browser", !sA.includes(pb.id) && !sB.includes(pa.id))
      const sO = await storeText(po.id)
      check("(1) store owner: sees every member's receipt and intake", ["RA", "RB", "IA", "IB", "UA", "UB"].every((k) => sO.includes(MARK(k))))

      check("(1) download: A gets own receipt", (await grant(pa.id, keyOf("RA"))) === "ok")
      check("(1) download: A on B's receipt → 404", (await grant(pa.id, keyOf("RB"))) === "404")
      check("(1) download: A on B's upload in a project A does not join → 404", (await grant(pa.id, keyOf("UB"))) === "404")
      check("(1) download: A on B's private file → refused", ["403", "404"].includes(await grant(pa.id, keyOf("PB"))))
      check("(1) download: A on B's legacy intake photo → 404", (await grant(pa.id, LEGACY_B)) === "404")
      check("(1) download: B on own legacy intake photo → ok", (await grant(pb.id, LEGACY_B)) === "ok")

      const qA = await searchNames(pa.id)
      check("(1) search A: finds own upload, not B's", qA.includes(MARK("UA")) && !qA.includes(MARK("UB")), qA)
      const qB = await searchNames(pb.id)
      check("(1) search B: finds own upload, not A's", qB.includes(MARK("UB")) && !qB.includes(MARK("UA")), qB)

      check("(1) AI: A cannot attach B's receipt", (await hydrate(pa.id, "RB")).includes("沒有權限讀"))
      check("(1) AI: A cannot attach B's private file", (await hydrate(pa.id, "PB")).includes("沒有權限讀"))
      // assert-change: Owner #88（第 26k 輪）公司 AI 對非負責人排除收據（含自己的）——A 自己的收據也不換成內容，與「沒有權限」同一句
      check("(1) AI: A's own receipt is not hydrated either (company AI excludes receipts for members, #88)", (await hydrate(pa.id, "RA")).includes("沒有權限讀"))

      const r1 = await run(uA, seatA, `r26j-w1-${T}`, [{ collection: "intake", id: `IN-R26J-IB-${T}`, op: "update", after: { id: `IN-R26J-IB-${T}`, who: "lily", t: "A 改 B 的收件", amt: 1, d: "2026-12-09", p: "", st: "draft", file: { objectKey: keyOf("RB"), name: "RB.jpg", type: "image/jpeg", bytes: 10 } } }])
      check("(1) write: A cannot edit B's intake (same workbench identity) — refused as someone else's intake", !r1.applied && r1.rejected?.code === "forbidden" && String(r1.rejected?.message).includes("交件人"), r1.rejected)
      const r2 = await run(uA, seatA, `r26j-w2-${T}`, [{ collection: "intake", id: `IN-R26J-NEW1-${T}`, op: "create", after: { id: `IN-R26J-NEW1-${T}`, who: "lily", t: "A 偷放 B 的收據", amt: 1, d: "2026-12-09", p: "", st: "draft", file: { objectKey: keyOf("RB"), name: "RB.jpg", type: "image/jpeg", bytes: 10 } } }])
      check("(1) write: A cannot put B's receipt into a new intake", !r2.applied && r2.rejected?.code === "forbidden", r2.rejected)
      const r3 = await run(uA, seatA, `r26j-w3-${T}`, [{ collection: "intake", id: `IN-R26J-NEW2-${T}`, op: "create", after: { id: `IN-R26J-NEW2-${T}`, who: "lily", t: "A 自己的收件", amt: 1, d: "2026-12-09", p: "", st: "draft", file: { objectKey: keyOf("RA"), name: "RA.jpg", type: "image/jpeg", bytes: 10 } } }])
      const own = await db.operatingIntakeItem.findFirst({ where: { workbenchRef: `IN-R26J-NEW2-${T}` }, select: { id: true, actorProfileId: true } })
      if (own) createdIntake.push(own.id)
      check("(1) write: A's own intake with own receipt is accepted and records A as the submitter", r3.applied && own?.actorProfileId === pa.id, { r: r3.rejected, own })
      let renamed = "ok"
      try {
        await assets.renameAsset({ workspaceId, assetId: createdAssets[1], name: "A 改名", authorKey: "lily", profileId: pa.id, isOwnerSeat: false })
      } catch (error) {
        renamed = error instanceof assets.AssetForbiddenError ? "403" : String(error)
      }
      check("(1) write: A cannot rename B's receipt", renamed === "403", renamed)
    }

    /* (2) 負責人替 A 打開 --------------------------------------------------- */
    const idA = await seatRow(A)
    const idO = await seatRow(OWNER)
    const code = async (fn: () => Promise<unknown>) => {
      try {
        await fn()
        return "ok"
      } catch (error) {
        return (error as { code?: string }).code ?? String(error)
      }
    }
    check("(2) a member cannot open peer access (not_owner)", (await code(() => seats.setSeatPeerAccess({ id: pa.id, email: A }, { seatId: idA, peerAccess: ["receipts"] }))) === "not_owner")
    check("(2) peer access is only for member seats", (await code(() => seats.setSeatPeerAccess({ id: po.id, email: OWNER }, { seatId: idO, peerAccess: ["receipts"] }))) === "member_only")
    check("(2) unknown kinds are refused", (await code(() => seats.setSeatPeerAccess({ id: po.id, email: OWNER }, { seatId: idA, peerAccess: ["receipts", "salary"] }))) === "invalid_input")
    const before = await db.operatingOrgEvent.count({ where: { action: "org.seat.access_changed", targetRef: idA } })
    const view = await seats.setSeatPeerAccess({ id: po.id, email: OWNER }, { seatId: idA, peerAccess: ["receipts", "uploads"] })
    check("(2) the owner opens A's peer access", JSON.stringify(view.peerAccess) === JSON.stringify(["receipts", "uploads"]), view)
    check("(2) the change is audited", (await db.operatingOrgEvent.count({ where: { action: "org.seat.access_changed", targetRef: idA } })) === before + 1)
    await refresh()
    check("(2) seats: only A carries the grant", JSON.stringify(actor.resolveYuanzhanSeat(A)?.peerAccess) === JSON.stringify(["receipts", "uploads"]) && (actor.resolveYuanzhanSeat(B)?.peerAccess ?? []).length === 0)
    {
      const sA = await storeText(pa.id)
      check("(2) store A: now sees B's receipt, intake and upload", ["RB", "IB", "IBL", "UB"].every((k) => sA.includes(MARK(k))))
      check("(2) store A: B's private file and private library file stay private", !sA.includes(MARK("PB")) && !sA.includes(MARK("LB")))
      check("(2) store A: the owner's receipt is not a member's", !sA.includes(MARK("RO")))
      const store = (await loadOperatingStoreWithPrivacy(workspaceId, pa.id)).store as unknown as { assets: Array<Record<string, unknown>>; intake: Array<Record<string, unknown>> }
      const rb = store.assets.find((a) => a.id === refOf("RB"))
      const ib = store.intake.find((x) => x.id === `IN-R26J-IB-${T}`)
      const ra = store.assets.find((a) => a.id === refOf("RA"))
      check("(2) store A: B's rows are marked as someone else's (no author, peer) so the screen offers no edit", rb?.author === "" && rb?.peer === true && ib?.who === "" && ib?.peer === true, { rb, ib })
      check("(2) store A: A's own rows are unchanged", ra?.author === "lily" && !ra?.peer)
      const sB = await storeText(pb.id)
      check("(2) store B: unaffected (still no A rows)", ["RA", "IA", "UA", "PA"].every((k) => !sB.includes(MARK(k))))
      check("(2) download: A gets B's receipt, upload and legacy intake photo", (await grant(pa.id, keyOf("RB"))) === "ok" && (await grant(pa.id, keyOf("UB"))) === "ok" && (await grant(pa.id, LEGACY_B)) === "ok")
      check("(2) download: B's private file stays refused", ["403", "404"].includes(await grant(pa.id, keyOf("PB"))))
      check("(2) download: B still cannot get A's receipt", (await grant(pb.id, keyOf("RA"))) === "404")
      const qA = await searchNames(pa.id)
      check("(2) search A: now finds B's upload", qA.includes(MARK("UB")), qA)
      const r1 = await run(uA, seatA, `r26j-w4-${T}`, [{ collection: "intake", id: `IN-R26J-IB-${T}`, op: "update", after: { id: `IN-R26J-IB-${T}`, who: "lily", t: "A 改 B 的收件（打開後）", amt: 1, d: "2026-12-09", p: "", st: "draft", file: { objectKey: keyOf("RB"), name: "RB.jpg", type: "image/jpeg", bytes: 10 } } }])
      check("(2) write: A still cannot edit B's intake", !r1.applied && r1.rejected?.code === "forbidden" && String(r1.rejected?.message).includes("交件人"), r1.rejected)
      const r2 = await run(uA, seatA, `r26j-w5-${T}`, [{ collection: "intake", id: `IN-R26J-NEW3-${T}`, op: "create", after: { id: `IN-R26J-NEW3-${T}`, who: "lily", t: "A 放 B 的收據（打開後）", amt: 1, d: "2026-12-09", p: "", st: "draft", file: { objectKey: keyOf("RB"), name: "RB.jpg", type: "image/jpeg", bytes: 10 } } }])
      check("(2) write: A still cannot put B's receipt into an intake", !r2.applied && r2.rejected?.code === "forbidden", r2.rejected)
      let renamed = "ok"
      try {
        await assets.renameAsset({ workspaceId, assetId: createdAssets[1], name: "A 改名", authorKey: "lily", profileId: pa.id, isOwnerSeat: false })
      } catch (error) {
        renamed = error instanceof assets.AssetForbiddenError ? "403" : String(error)
      }
      check("(2) write: A still cannot rename B's receipt", renamed === "403", renamed)
      const ibRow = await db.operatingIntakeItem.findFirst({ where: { workbenchRef: `IN-R26J-IB-${T}` }, select: { title: true } })
      check("(2) write: B's intake is untouched", ibRow?.title === MARK("IB"), ibRow)
    }

    // 26k 安全複驗 SEC4-PEER（驗證 agent 的探測碼）：peer 開啟＋財務夾；A＝檢視、B＝編輯。peer 是「看得到其他成員的收據／上傳」，不是「看得到專案金額」
      {
        const PF = `PRJ-R26J${T}-F`
        const F = (k: string) => `FLD-R26JF${T}-${k}`
        const fd = (k: string, parent: string, kind: string, name: string, author = "yz") => ({ collection: "folders", id: F(k), op: "create", after: { id: F(k), projectId: PF, parentId: parent ? F(parent) : "", kind, name, visibility: "INTERNAL_ONLY", sortOrder: 10, isSystem: kind === "ROOT", space: "team", author, note: "" } })
        const mkF = await run(uO, seatO, `r26k4-pf-${T}`, [
          { collection: "projects", id: PF, op: "create", after: { ...project(PF, "yz"), members: { lily: "view", [KB]: "edit" } } },
          fd("R", "", "ROOT", "專案硬碟"), fd("C", "R", "CONTRACT", "合約與報價"), fd("G", "R", "GENERIC", "會議"),
        ])
        const prF = await ownerOf(PF)
        const fid = (k: string) => cmd.resolveWorkbenchRowId("folders", F(k))
        const mkAsset = async (k: string, author: string, pid: string, folder: string) => {
          const row = await db.operatingAsset.create({ data: { workspaceId, refCode: refOf(k), workbenchRef: refOf(k), kind: "image", displayName: `${MARK(k)}.jpg`, bucket: "rt-r26j", objectKey: keyOf(k), mimeType: "image/jpeg", sizeBytes: 10, status: "ready", space: "team", authorKey: author, authorProfileId: pid, origin: "library", extractedText: MARK(k), projectId: prF!.id, folderId: fid(folder), filedAt: new Date() }, select: { id: true } })
          createdAssets.push(row.id)
        }
        await mkAsset("FB", KB, pb.id, "C") // B（編輯）放進合約與報價
        await mkAsset("FO", "yz", po.id, "C") // 負責人放進合約與報價
        await mkAsset("GB", KB, pb.id, "G") // B 放進會議（對照：檢視看得到）
        const sA = await storeText(pa.id)
        const sB = await storeText(pb.id)
        const qA2 = await searchNames(pa.id)
        const gA = { FB: await grant(pa.id, keyOf("FB")), FO: await grant(pa.id, keyOf("FO")), GB: await grant(pa.id, keyOf("GB")) }
        const gB = { FB: await grant(pb.id, keyOf("FB")), FO: await grant(pb.id, keyOf("FO")) }
        const drive = await import("../src/lib/services/project-drive.service")
        const flat = (nodes: Array<Record<string, unknown>>): Array<Record<string, unknown>> => nodes.flatMap((n) => [n, ...flat((n.children as Array<Record<string, unknown>>) ?? [])])
        const tA = await drive.listProjectFolderTree(pa.id, prF!.id).then((t) => flat(t.nodes as never).map((n) => [n.name, n.fileCount, n.fileCountDeep]), (e) => "err:" + String((e as Error).name))
        const lA = await drive.listFolderContents(pa.id, fid("C")).then((c) => c.assets.map((a) => a.displayName), (e) => "err:" + String((e as Error).name))
        const hA = await hydrate(pa.id, "FB")
        console.log(`SEC4-PEER mk=${mkF.applied} storeA(FB,FO,GB)=${[sA.includes(MARK("FB")), sA.includes(MARK("FO")), sA.includes(MARK("GB"))]} storeB(FB,FO)=${[sB.includes(MARK("FB")), sB.includes(MARK("FO"))]} searchA(FB)=${qA2.includes(MARK("FB"))} grantA=${JSON.stringify(gA)} grantB=${JSON.stringify(gB)} treeA=${JSON.stringify(tA)} listA=${JSON.stringify(lA)} hydrateA(FB) denied=${hA.includes("沒有權限讀")}`)
        check("SEC4-PEER · peer 開啟的檢視成員 A：store 看不到別人（B、負責人）放在財務夾的檔", mkF.applied && !sA.includes(MARK("FB")) && !sA.includes(MARK("FO")) && sA.includes(MARK("GB")), mkF.rejected)
        check("SEC4-PEER · peer 開啟的檢視成員 A：下載、搜尋、AI 附件都拿不到 B 放在財務夾的檔", gA.FB === "404" && gA.FO === "404" && !qA2.includes(MARK("FB")) && hA.includes("沒有權限讀"), JSON.stringify({ gA, s: qA2.includes(MARK("FB")) }))
        check("SEC4-PEER 對照 · 同專案財務夾外的一般檔（會議）A 照常：store、下載、搜尋、AI 附件都拿得到", sA.includes(MARK("GB")) && gA.GB === "ok" && qA2.includes(MARK("GB")) && !(await hydrate(pa.id, "GB")).includes("沒有權限讀"), JSON.stringify({ g: gA.GB, s: qA2.includes(MARK("GB")) }))
        // 專案硬碟路由對沒有工作區專案授權的成員直接拒絕（ProjectCapabilityError），那更嚴；有授權時清單空、樹不帶檔數
        const refusedOutright = (x: unknown) => typeof x === "string" && x.includes("ProjectCapabilityError")
        check("SEC4-PEER · peer 開啟的檢視成員 A：資料夾清單與樹不帶財務夾的檔與檔數（或路由整個拒絕）", (refusedOutright(lA) || (Array.isArray(lA) && lA.length === 0)) && (refusedOutright(tA) || (JSON.stringify(tA).indexOf("合約與報價") >= 0 && !(Array.isArray(tA) && tA.some((n) => n[0] === "合約與報價" && (Number(n[1]) > 0 || Number(n[2]) > 0))))), JSON.stringify({ lA, tA }))
        check("SEC4-PEER · 編輯成員 B 看得到財務夾的檔（自己的與負責人的）", sB.includes(MARK("FB")) && sB.includes(MARK("FO")) && gB.FB === "ok" && gB.FO === "ok", JSON.stringify(gB))
        // 26l projectAccess × 財務守門：B（編輯）不能改用途／搬出／刪（有檔）；負責人可以
        const upd = (k: string, parent: string, kind: string, name: string) => ({ collection: "folders", id: F(k), op: "update", after: { id: F(k), projectId: PF, parentId: F(parent), kind, name, visibility: "INTERNAL_ONLY", sortOrder: 10, isSystem: false, space: "team", author: "yz", note: "" } })
        const bUnmark = await run(uB, seatB, `r26k4-bun-${T}`, [upd("C", "R", "GENERIC", "合約與報價")])
        const bMoveC = await run(uB, seatB, `r26k4-bmv-${T}`, [fd("CS", "C", "GENERIC", "子夾", KB)])
        const bMoveOut = bMoveC.applied ? await run(uB, seatB, `r26k4-bmo-${T}`, [upd("CS", "R", "GENERIC", "子夾")]) : { applied: false, rejected: { code: "skip" } }
        const bDel = await run(uB, seatB, `r26k4-bdel-${T}`, [{ collection: "folders", id: F("C"), op: "delete" }])
        const aDel = await run(uA, seatA, `r26k4-adel-${T}`, [{ collection: "folders", id: F("C"), op: "delete" }])
        console.log(`SEC4-26L bUnmark=${bUnmark.applied ? "applied" : bUnmark.rejected?.code} bCreateSub=${bMoveC.applied} bMoveSubOut=${bMoveOut.applied ? "applied" : (bMoveOut.rejected as { code?: string })?.code} bDel=${bDel.applied ? "applied" : bDel.rejected?.code} aDel=${aDel.applied ? "applied" : aDel.rejected?.code}`)
        check("SEC4-26L · 編輯成員 B 不能拿掉財務標記、不能把子夾搬出、不能刪有檔的財務夾；檢視成員 A 也不能刪", !bUnmark.applied && bMoveC.applied && !bMoveOut.applied && !bDel.applied && !aDel.applied, JSON.stringify({ bUnmark: bUnmark.rejected, bMoveOut: bMoveOut.rejected, bDel: bDel.rejected, aDel: aDel.rejected }))
        // #88：peer 打開時，A 的公司 AI 語料仍沒有任何收據（自己的、B 的）
        const { loadJournalCorpus } = await import("../src/lib/ai/journal-ai/corpus-loader")
        const cA = JSON.stringify(await loadJournalCorpus({ workspaceId, viewerProfileId: pa.id, viewerKey: seatA.actor }))
        const cO = JSON.stringify(await loadJournalCorpus({ workspaceId, viewerProfileId: po.id, viewerKey: "yz" }))
        console.log(`SEC4-88 corpusA(RA,RB)=${[cA.includes(MARK("RA")), cA.includes(MARK("RB"))]} corpusOwner(RA,RB)=${[cO.includes(MARK("RA")), cO.includes(MARK("RB"))]} hydrateA(RB)denied=${(await hydrate(pa.id, "RB")).includes("沒有權限讀")}`)
        check("SEC4-88 · peer 打開時成員 A 的公司 AI 仍沒有任何收據（自己的、B 的）；負責人照常", !cA.includes(MARK("RA")) && !cA.includes(MARK("RB")) && cO.includes(MARK("RA")) && cO.includes(MARK("RB")) && (await hydrate(pa.id, "RB")).includes("沒有權限讀"))
      }

    /* (3) 關掉 --------------------------------------------------------------- */
    await seats.setSeatPeerAccess({ id: po.id, email: OWNER }, { seatId: idA, peerAccess: [] })
    await refresh()
    {
      const sA = await storeText(pa.id)
      check("(3) store A: B's rows are gone again", ["RB", "IB", "IBL", "UB"].every((k) => !sA.includes(MARK(k))))
      check("(3) download: A on B's receipt → 404 again", (await grant(pa.id, keyOf("RB"))) === "404")
    }

    /* (4) 舊資料遷移的回填（交易內跑、跑完回滾） ---------------------------- */
    const migration = fs.readFileSync(path.join(process.cwd(), "prisma/migrations/20261209105500_member_identity_split/migration.sql"), "utf8")
    const doBlock = migration.match(/DO \$\$[\s\S]*?END \$\$;/)?.[0]
    check("(4) the migration has a backfill block", !!doBlock)
    if (doBlock) {
      const ROLLBACK = new Error("rollback")
      const legacy = async (tx: typeof db) => {
        const a = await tx.operatingAsset.create({ data: { workspaceId, refCode: `AST-R26J-LG-${T}`, kind: "image", displayName: "legacy", bucket: "rt-r26j", objectKey: `operating/${workspaceId}/asset/r26j/${T}-lg.jpg`, status: "ready", space: "team", authorKey: "lily", origin: "cashflow" }, select: { id: true } })
        const i = await tx.operatingIntakeItem.create({ data: { workspaceId, workbenchRef: `IN-R26J-LG-${T}`, actorKey: "lily", title: "legacy", status: "draft" }, select: { id: true } })
        const f = await tx.operatingLibraryFile.create({ data: { workspaceId, workbenchRef: `FILE-R26J-LG-${T}`, name: "legacy", space: "personal", authorKey: "lily", versions: [] }, select: { id: true } })
        const o = await tx.operatingAsset.create({ data: { workspaceId, refCode: `AST-R26J-LGO-${T}`, kind: "image", displayName: "legacy owner", bucket: "rt-r26j", objectKey: `operating/${workspaceId}/asset/r26j/${T}-lgo.jpg`, status: "ready", space: "team", authorKey: "yz", origin: "cashflow" }, select: { id: true } })
        return { a: a.id, i: i.id, f: f.id, o: o.id }
      }
      const read = async (tx: typeof db, ids: { a: string; i: string; f: string; o: string }) => ({
        a: (await tx.operatingAsset.findUnique({ where: { id: ids.a }, select: { authorProfileId: true } }))?.authorProfileId ?? null,
        i: (await tx.operatingIntakeItem.findUnique({ where: { id: ids.i }, select: { actorProfileId: true } }))?.actorProfileId ?? null,
        f: (await tx.operatingLibraryFile.findUnique({ where: { id: ids.f }, select: { authorProfileId: true } }))?.authorProfileId ?? null,
        o: (await tx.operatingAsset.findUnique({ where: { id: ids.o }, select: { authorProfileId: true } }))?.authorProfileId ?? null,
      })
      // Owner #91：回填給「目前有效、非共用帳號」的那一位成員（不論歷史上停用過誰）；0 位、沒有 Profile、2 位以上都不回填
      type Got = Awaited<ReturnType<typeof read>> & { b: string | null; again: string | null }
      const got: Partial<Record<"two" | "disabledPlusOne" | "zero" | "noProfile", Got>> = {}
      for (const mode of ["two", "disabledPlusOne", "zero", "noProfile"] as const) {
        try {
          await db.$transaction(async (tx) => {
            const ids = await legacy(tx as never)
            // 已經有 Profile 的列（B 的）回填不能動
            const kept = await tx.operatingAsset.create({ data: { workspaceId, refCode: `AST-R26J-LGB-${T}`, kind: "image", displayName: "kept", bucket: "rt-r26j", objectKey: `operating/${workspaceId}/asset/r26j/${T}-lgb.jpg`, status: "ready", space: "team", authorKey: "lily", authorProfileId: pb.id, origin: "cashflow" }, select: { id: true } })
            if (mode === "disabledPlusOne") await tx.operatingSeat.updateMany({ where: { email: B }, data: { status: "DISABLED" } })
            if (mode === "zero") await tx.operatingSeat.updateMany({ where: { email: { in: [A, B] } }, data: { status: "DISABLED" } })
            if (mode === "noProfile") {
              await tx.operatingSeat.updateMany({ where: { email: { in: [A, B] } }, data: { status: "DISABLED" } })
              await tx.operatingSeat.create({ data: { orgKey: "yzedtech", email: `r26j-noprofile-${T.toLowerCase()}@r26j.test`, displayName: "沒登入過", actor: "lily", canSwitchActor: false, profileRole: "PARTNER", loginAllowed: true, status: "ACTIVE", source: "ui", position: 9 } })
            }
            await tx.$executeRawUnsafe(doBlock)
            const first = await read(tx as never, ids)
            // 冪等：再跑一次，結果不變
            await tx.$executeRawUnsafe(doBlock)
            const second = await read(tx as never, ids)
            const b = (await tx.operatingAsset.findUnique({ where: { id: kept.id }, select: { authorProfileId: true } }))?.authorProfileId ?? null
            got[mode] = { ...first, b, again: JSON.stringify(second) === JSON.stringify(first) ? "same" : JSON.stringify(second) }
            throw ROLLBACK
          })
        } catch (error) {
          if (error !== ROLLBACK) check(`(4) backfill ${mode} ran`, false, String(error))
        }
      }
      const unattributed = (g?: Got) => !!g && g.a === null && g.i === null && g.f === null && g.o === null && g.b === pb.id && g.again === "same"
      check("(4) two active member seats (not possible today): legacy lily rows stay unattributed", unattributed(got.two), got.two)
      const one = got.disabledPlusOne
      check("(4) a disabled former member + one active member: every legacy lily row goes to the active member; the owner's rows and already-attributed rows are left alone; a second run changes nothing", !!one && one.a === pa.id && one.i === pa.id && one.f === pa.id && one.o === null && one.b === pb.id && one.again === "same", one)
      check("(4) no active member seat: no backfill (legacy rows stay shared)", unattributed(got.zero), got.zero)
      check("(4) the active member seat has no profile yet: no backfill", unattributed(got.noProfile), got.noProfile)
      const leftover = await db.operatingAsset.count({ where: { refCode: `AST-R26J-LG-${T}` } })
      check("(4) the backfill rehearsal rolled back", leftover === 0)
    }
  } finally {
    await db.operatingIntakeItem.deleteMany({ where: { id: { in: createdIntake } } }).catch(() => {})
    await db.operatingLibraryFile.deleteMany({ where: { id: { in: createdFiles } } }).catch(() => {})
    await db.operatingAsset.deleteMany({ where: { id: { in: createdAssets } } }).catch(() => {})
    await db.operatingSeat.deleteMany({})
    if (saved.length) await db.operatingSeat.createMany({ data: saved })
    await seats.loadYuanzhanSeatSnapshot().catch(() => {})
  }

  console.log(`member identity roundtrip: ${checks - failed}/${checks} passed`)
  await db.$disconnect()
  if (failed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
