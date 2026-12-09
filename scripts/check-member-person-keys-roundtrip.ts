/**
 * 同時多位有效成員的資料庫實測（第 26l 輪 · Owner #90、#92；設計 AUT-011 §2、§7）。由 ops:roundtrip 最後跑。
 *
 * 兩位同時有效的成員 A（遷移時的現任成員，工作台身分 'lily'）、B（自己的工作台身分）＋負責人：
 *   (1) 席位：兩位同時有效、身分不同；新增第三位不再被「成員席位有人用」擋。
 *   (2) 以人為界的集合各自隔離：報帳、薪資試算、出勤、週配置、今日議題、今日脈絡、提醒、AI 對話作者；
 *       舊的 'lily' 資料歸 A（Owner #91），B 看不到。
 *   (3) 專案參與：負責人把 A 設成「編輯」不影響 B；帶領人、有自己負責的工作各自算；
 *       伺服器三處（寫入、雲端資料夾、下載授權）與 store 的等級一致（同一個函式）。
 *       負責人替 A 建的收件記到 A 的 Profile（26j NB3）。
 *   (4) 收件匣「其他成員」唯讀分頁（#92）：負責人打開 A 的「收據與收件」→ A 的 store 帶 viewerPeer 與 B 的收件
 *       （交件人只給名字、peer、改不了）；B 不受影響；關掉後又沒有。
 *   (5) 上傳的完成／重試／標失敗只給上傳者本人與負責人（26j NB1）。
 *   (6) migration 20261209130000 的回填（交易內跑、跑完回滾）：有效成員恰一位才拿 'lily'；其他成員各自的代號；
 *       已經有人持有 'lily' 不動；跑兩次結果不變。
 *
 * 只對可拋棄的本機資料庫跑（與 check-member-identity-roundtrip 同一組護欄）。席位表原本的列先存起來，最後放回去。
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
    console.error("member person keys roundtrip refused to run:\n  - " + reasons.join("\n  - "))
    process.exit(1)
  }
  return url as string
}

const url = target()
process.env.DATABASE_URL = url
process.env.DIRECT_URL = url
delete process.env.DIRECT_DATABASE_URL
process.env.PERSONAL_OS_OPERATING_DATA_SOURCE = "database"
process.env.R2_BUCKET_NAME ??= "rt-r26l"

const OWNER = "r26l-owner@r26l.test"
const A = "r26l-a@r26l.test"
const B = "r26l-b@r26l.test"
const C = "r26l-c@r26l.test"
const SHARED = "r26l-shared@r26l.test"
process.env.YUANZHAN_SEATS = `${OWNER}:yz,${A}:lily,${B}:lily`
process.env.PERSONAL_OS_TEAM_PROFILES = `${OWNER}:OWNER:Owner,${A}:PARTNER:A,${B}:PARTNER:B`

let checks = 0
let failed = 0
function check(name: string, ok: unknown, detail?: unknown) {
  checks += 1
  if (!ok) {
    failed += 1
    console.error(`FAIL  ${name}${detail === undefined ? "" : " — " + JSON.stringify(detail).slice(0, 500)}`)
  }
}

type Row = Record<string, unknown>
const arr = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : [])

async function main() {
  const { db } = await import("../src/lib/db")
  const seats = await import("../src/lib/services/yuanzhan-seat.service")
  const actor = await import("../src/lib/auth/yuanzhan-actor")
  const { loadOperatingStoreWithPrivacy, findOperatingWorkspaceId } = await import("../src/lib/services/operating-store.service")
  const cmd = await import("../src/lib/services/operating-commands.service")
  const assets = await import("../src/lib/services/operating-assets.service")
  const { loadProjectAccessLevel } = await import("../src/lib/services/project-access-level")
  const { projectDriveAccess } = await import("../src/lib/services/drive-route-actor")
  const { projectLevelForViewer, assetScopeViewerFromSeat } = await import("../src/lib/services/asset-project-access")
  const { memberProjectLevels } = await import("../src/lib/services/operating-store-scope")
  const ai = await import("../src/lib/services/operating-ai.service")

  const T = Date.now().toString(36).toUpperCase()
  const MARK = (k: string) => `R26LMARK${k}${T}`
  const saved = await db.operatingSeat.findMany()
  const createdAssets: string[] = []
  const createdSessions: string[] = []

  const profile = (email: string, role: "OWNER" | "PARTNER", fullName: string) =>
    db.profile.upsert({ where: { email }, create: { email, fullName, role }, update: {}, select: { id: true, email: true } })
  const po = await profile(OWNER, "OWNER", "R26L Owner")
  const pa = await profile(A, "PARTNER", "R26L A")
  const pb = await profile(B, "PARTNER", "R26L B")
  const uO = { id: po.id, email: po.email, role: "OWNER" }
  const uA = { id: pa.id, email: pa.email, role: "PARTNER" }
  const uB = { id: pb.id, email: pb.email, role: "PARTNER" }

  try {
    /* (1) 席位：兩位同時有效、各自的工作台身分 ---------------------------------- */
    await db.operatingSeat.deleteMany({})
    await db.operatingSeat.createMany({
      data: [
        { orgKey: "yzedtech", email: OWNER, displayName: "Owner", actor: "yz", canSwitchActor: false, profileRole: "OWNER", loginAllowed: true, status: "ACTIVE", source: "ui", position: 0 },
        { orgKey: "yzedtech", email: A, displayName: "成員 A", actor: "lily", memberKey: "lily", canSwitchActor: false, profileRole: "PARTNER", loginAllowed: true, status: "ACTIVE", source: "ui", position: 1 },
      ],
    })
    await seats.loadYuanzhanSeatSnapshot()
    const addedB = await seats.addMemberSeat(uO, { email: B, displayName: "成員 B" })
    check("(1) the owner adds a second member while A is active (no member_seat_taken)", addedB.status === "ACTIVE" && addedB.role === "member", addedB)
    const KA = "lily"
    const KB = addedB.key
    check("(1) B gets its own workbench identity; A keeps 'lily'", KB === actor.derivedMemberKey(addedB.id!) && KB !== KA && actor.resolveYuanzhanSeat(A)?.actor === KA && actor.resolveYuanzhanSeat(B)?.actor === KB, { KB })
    const seatO = actor.resolveYuanzhanSeat(OWNER)!
    const seatA = actor.resolveYuanzhanSeat(A)!
    const seatB = actor.resolveYuanzhanSeat(B)!
    check("(1) both members are active at the same time", seatA.role === "member" && seatB.role === "member")
    check("(1) the seat list view shows each member's own identity and display name", (await seats.listSeatViews()).some((v) => v.email === B && v.key === KB && v.displayName === "成員 B" && v.actor === "lily"))
    check("(1) display names follow the seat (not always 'Lily')", actor.seatDisplayNames().get(KB) === "成員 B" && actor.seatDisplayNames().get(KA) === "成員 A")

    let version = await cmd.readOperatingVersion()
    const run = async (u: typeof uA, seat: typeof seatA, ref: string, changes: unknown[]) => {
      const res = await cmd.applyOperatingCommands(u as never, seat as never, version, [{ clientRef: `${ref}-${T}`, op: "update", ent: "R26L", label: ref, changes: changes as never }])
      version = res.version
      return { applied: res.applied.includes(`${ref}-${T}`), rejected: res.rejected.find((r) => r.clientRef === `${ref}-${T}`) }
    }
    const project = (id: string, owner: string, extra: Row = {}) => ({ id, t: `26l 專案 ${id}`, client: "26l", owner, status: "進行中", type: "顧問", repo: "—", start: "2026-12-01", budget: 1000, ...extra })
    const P1 = `PRJ-R26L${T}-1`
    const P2 = `PRJ-R26L${T}-2`
    const P3 = `PRJ-R26L${T}-3`
    const issue = (id: string, p: string, owner: string) => ({ id, t: "26l 工作 " + id, p, owner, st: "Todo", pri: 2, size: "M", rel: [], cf: {}, sub: [] })
    const setup = await run(uO, seatO, "setup", [
      { collection: "projects", id: P1, op: "create", after: project(P1, "yz", { members: { [KA]: "edit" } }) },
      { collection: "projects", id: P2, op: "create", after: project(P2, KB) },
      { collection: "projects", id: P3, op: "create", after: project(P3, "yz") },
      { collection: "issues", id: `ISS-R26L${T}-3`, op: "create", after: issue(`ISS-R26L${T}-3`, P3, KA) },
    ])
    check("setup: the owner creates projects (A explicit edit on P1, B leads P2, A has a task on P3)", setup.applied, setup.rejected)
    const workspaceId = (await findOperatingWorkspaceId(cmd.OPERATING_WORKSPACE_SLUG))!
    const projectId = async (ref: string) => (await db.operatingProjectProfile.findFirst({ where: { workbenchRef: ref }, select: { projectId: true } }))!.projectId
    const [id1, id2, id3] = [await projectId(P1), await projectId(P2), await projectId(P3)]
    check("(3) P2's lead is B's profile (not A's, not whoever is last on the seat list)", (await db.project.findUnique({ where: { id: id2 }, select: { ownerId: true } }))?.ownerId === pb.id)

    /* (2) 以人為界的集合 ------------------------------------------------------- */
    const reimb = (id: string, who: string, amt: number) => ({ id, who, t: MARK("RM" + who), amt, st: "待送", d: "2026-12-09" })
    const rA = await run(uA, seatA, "reimb-a", [{ collection: "reimb", id: `RMB-R26L${T}-A`, op: "create", after: reimb(`RMB-R26L${T}-A`, KA, 100) }])
    const rB = await run(uB, seatB, "reimb-b", [{ collection: "reimb", id: `RMB-R26L${T}-B`, op: "create", after: reimb(`RMB-R26L${T}-B`, KB, 200) }])
    check("(2) reimb: each member submits in their own name", rA.applied && rB.applied, [rA.rejected, rB.rejected])
    const rForge = await run(uB, seatB, "reimb-forge", [{ collection: "reimb", id: `RMB-R26L${T}-F`, op: "create", after: reimb(`RMB-R26L${T}-F`, KA, 300) }])
    check("(2) reimb: B cannot submit in A's name", !rForge.applied && rForge.rejected?.code === "forbidden", rForge.rejected)
    const rEdit = await run(uB, seatB, "reimb-edit", [{ collection: "reimb", id: `RMB-R26L${T}-A`, op: "update", after: { ...reimb(`RMB-R26L${T}-A`, KA, 1), t: "B 改 A 的報帳" } }])
    check("(2) reimb: B cannot edit A's reimbursement", !rEdit.applied && rEdit.rejected?.code === "forbidden", rEdit.rejected)
    // 舊的共用 lily 報帳（遷移前寫的）：歸 'lily' 的主人 A（Owner #91）
    await db.operatingReimbursement.create({ data: { workspaceId, workbenchRef: `RMB-R26L${T}-L`, actorKey: "lily", title: MARK("LEGACY"), amount: 50, status: "待送" } })

    const pay = await run(uO, seatO, "payroll", [
      { collection: "payroll", id: KA, op: "update", after: { base: 31111, overtime: 0, milestone: 0, separate: false } },
      { collection: "payroll", id: KB, op: "update", after: { base: 42222, overtime: 0, milestone: 0, separate: false } },
    ])
    check("(2) payroll: the owner keeps one draft per member", pay.applied, pay.rejected)
    const tsA = await run(uA, seatA, "ts-a", [{ collection: "timesheet", id: KA, op: "update", after: [] }, { collection: "capacity", id: KA, op: "update", after: [["交付", 60, null]] }])
    const tsB = await run(uB, seatB, "ts-b", [{ collection: "timesheet", id: KB, op: "update", after: [] }, { collection: "capacity", id: KB, op: "update", after: [["交付", 40, null]] }])
    check("(2) timesheet and capacity: each member writes their own", tsA.applied && tsB.applied, [tsA.rejected, tsB.rejected])
    const tsX = await run(uB, seatB, "ts-x", [{ collection: "timesheet", id: KA, op: "update", after: [] }])
    const capX = await run(uB, seatB, "cap-x", [{ collection: "capacity", id: KA, op: "update", after: [] }])
    check("(2) timesheet and capacity: B cannot write A's", !tsX.applied && !capX.applied && tsX.rejected?.code === "forbidden" && capX.rejected?.code === "forbidden", [tsX.rejected, capX.rejected])
    const tday = (id: string, author: string, text: string) => ({ id, author, day: "2026-12-09", blockId: `B-${id}`, text, at: 1765200000000, doneAt: 0, deferred: 0 })
    const iA = await run(uA, seatA, "tday-a", [{ collection: "todayIssues", id: `TDY-R26L${T}-A`, op: "create", after: tday(`TDY-R26L${T}-A`, KA, MARK("TDA")) }])
    const iX = await run(uB, seatB, "tday-x", [{ collection: "todayIssues", id: `TDY-R26L${T}-A`, op: "update", after: tday(`TDY-R26L${T}-A`, KA, "B 改 A 的議題") }])
    const iF = await run(uB, seatB, "tday-f", [{ collection: "todayIssues", id: `TDY-R26L${T}-F`, op: "create", after: tday(`TDY-R26L${T}-F`, KA, "B 用 A 的名義標") }])
    check("(2) today issues: A flags one; B can neither edit it nor flag in A's name", iA.applied && !iX.applied && !iF.applied, [iA.rejected, iX.rejected, iF.rejected])
    const dl = (id: string, w: string) => ({ id, day: "2026-12-09", w, t: "10:00", at: 1765200000000, kind: "act", text: MARK("DL" + w) })
    const dA = await run(uA, seatA, "dl-a", [{ collection: "dayLogs", id: `DL-R26L${T}-A`, op: "create", after: dl(`DL-R26L${T}-A`, KA) }])
    const dX = await run(uB, seatB, "dl-x", [{ collection: "dayLogs", id: `DL-R26L${T}-X`, op: "create", after: dl(`DL-R26L${T}-X`, KA) }])
    const dD = await run(uB, seatB, "dl-d", [{ collection: "dayLogs", id: `DL-R26L${T}-A`, op: "delete" }])
    check("(2) day logs: A logs; B cannot log as A or delete A's", dA.applied && !dX.applied && !dD.applied, [dA.rejected, dX.rejected, dD.rejected])
    const rmd = (id: string, who: string, by: string) => ({ id, who, by, text: MARK("RMD" + who), at: Date.now() + 3600e3, st: "pending", guess: "", src: { kind: "manual", label: "", ref: "" }, task: "", ch: "site", sentAt: 0, via: "", fail: "", snoozed: 0 })
    const rm = await run(uO, seatO, "rmd", [{ collection: "reminders", id: `RMD-R26L${T}-A`, op: "create", after: rmd(`RMD-R26L${T}-A`, KA, "yz") }])
    const rmB = await run(uB, seatB, "rmd-b", [{ collection: "reminders", id: `RMD-R26L${T}-B`, op: "create", after: rmd(`RMD-R26L${T}-B`, KB, KB) }])
    const rmF = await run(uB, seatB, "rmd-f", [{ collection: "reminders", id: `RMD-R26L${T}-F`, op: "create", after: rmd(`RMD-R26L${T}-F`, KB, KA) }])
    check("(2) reminders: the owner reminds A; B sets one for self; B cannot set one in A's name", rm.applied && rmB.applied && !rmF.applied, [rm.rejected, rmB.rejected, rmF.rejected])

    const storeOf = async (pid: string) => (await loadOperatingStoreWithPrivacy(workspaceId, pid)).store as Row
    const sA = await storeOf(pa.id)
    const sB = await storeOf(pb.id)
    const sO = await storeOf(po.id)
    const reimbIds = (s: Row) => arr(s.reimb).map((r) => String(r.id))
    check("(2) store reimb: A sees own + legacy lily, not B's", reimbIds(sA).includes(`RMB-R26L${T}-A`) && reimbIds(sA).includes(`RMB-R26L${T}-L`) && !reimbIds(sA).includes(`RMB-R26L${T}-B`), reimbIds(sA))
    check("(2) store reimb: B sees only own (no legacy lily, no A's)", reimbIds(sB).includes(`RMB-R26L${T}-B`) && !reimbIds(sB).includes(`RMB-R26L${T}-A`) && !reimbIds(sB).includes(`RMB-R26L${T}-L`), reimbIds(sB))
    check("(2) store reimb: the owner sees both members'", [`RMB-R26L${T}-A`, `RMB-R26L${T}-B`].every((id) => reimbIds(sO).includes(id)))
    const payWho = (s: Row) => arr(s.payroll).map((p) => String(p.who)).sort()
    check("(2) store payroll: each member only their own draft", JSON.stringify(payWho(sA)) === JSON.stringify([KA]) && JSON.stringify(payWho(sB)) === JSON.stringify([KB]), { a: payWho(sA), b: payWho(sB) })
    check("(2) store payroll: no other member's amount anywhere in the member's store", !JSON.stringify(sA).includes("42222") && !JSON.stringify(sB).includes("31111"))
    const sheetKeys = (s: Row) => Object.keys((s.timesheet ?? {}) as Row).filter((k) => !k.startsWith("__"))
    check("(2) store timesheet: only one's own sheet", JSON.stringify(sheetKeys(sA)) === JSON.stringify([KA]) && JSON.stringify(sheetKeys(sB)) === JSON.stringify([KB]), { a: sheetKeys(sA), b: sheetKeys(sB) })
    const rmdIds = (s: Row) => arr(s.reminders).map((r) => String(r.id))
    check("(2) store reminders: A sees the reminder for A, B does not (and vice versa)", rmdIds(sA).includes(`RMD-R26L${T}-A`) && !rmdIds(sA).includes(`RMD-R26L${T}-B`) && rmdIds(sB).includes(`RMD-R26L${T}-B`) && !rmdIds(sB).includes(`RMD-R26L${T}-A`), { a: rmdIds(sA), b: rmdIds(sB) })

    // AI 對話作者：同一個（已分享的）對話裡 A、B 各問一則，用量各算各的（author_id）
    const session = await db.operatingAiSession.create({ data: { workspaceId, ownerId: po.id, ownerKey: "yz", model: "mock", agent: "journal", sharedAt: new Date(), title: MARK("AI") }, select: { id: true } })
    createdSessions.push(session.id)
    const msg = (seq: number, role: string, authorId: string | null, authorKey: string | null) =>
      db.operatingAiMessage.create({ data: { sessionId: session.id, seq, role, authorId, authorKey, content: [], text: role, usage: role === "assistant" ? { costMicroUsd: 10 } : {} } })
    await msg(1, "user", pa.id, KA)
    await msg(2, "assistant", pa.id, KA)
    await msg(3, "user", pb.id, KB)
    await msg(4, "assistant", pb.id, KB)
    await msg(5, "assistant", pb.id, KB)
    const usage = async (pid: string, key: string) => ai.usageSummary({ profileId: pid, seatKey: key, workspaceId })
    const [ua, ub] = [await usage(pa.id, KA), await usage(pb.id, KB)]
    const agentAnswers = (u: Awaited<ReturnType<typeof usage>>) => (u.mineAgents ?? []).reduce((n, x) => n + x.answers, 0)
    check("(2) AI: each member's answers count only their own questions (author, not the conversation owner)", ua.mineAnswers === 1 && ub.mineAnswers === 2 && agentAnswers(ua) === 1 && agentAnswers(ub) === 2, { a: [ua.mineAnswers, agentAnswers(ua)], b: [ub.mineAnswers, agentAnswers(ub)] })
    const privateSession = await db.operatingAiSession.create({ data: { workspaceId, ownerId: pa.id, ownerKey: KA, model: "mock", agent: "journal", title: MARK("AIP") }, select: { id: true } })
    createdSessions.push(privateSession.id)
    const seen = await ai.visibleSession({ profileId: pb.id, seatKey: KB, workspaceId }, privateSession.id).then(() => "ok", (e) => (e instanceof ai.AiNotFoundError ? "404" : String(e)))
    check("(2) AI: B cannot open A's unshared conversation", seen === "404", seen)

    // 日誌（26l 畫面驗證 blocking）：同一天負責人、A、B 都寫——負責人逐一換人看到各自的，成員只有負責人那一篇
    const JDAY = "2031-06-11"
    const jpage = (who: string) => ({ title: JDAY, blocks: [{ id: `jp-${who}-${T}`, t: "p", ind: 0, text: MARK("JP" + who) }] })
    const jw = [await run(uO, seatO, "j-o", [{ collection: "journal", id: JDAY, op: "create", after: jpage("O") }]), await run(uA, seatA, "j-a", [{ collection: "journal", id: JDAY, op: "create", after: jpage("A") }]), await run(uB, seatB, "j-b", [{ collection: "journal", id: JDAY, op: "create", after: jpage("B") }])]
    check("(2) journal: owner, A and B each write the same day", jw.every((r) => r.applied), jw.map((r) => r.rejected))
    {
      const o = await storeOf(po.id)
      const peers = (o.journalPeers ?? {}) as Record<string, Record<string, unknown>>
      const textOf = (book: unknown) => JSON.stringify((book as Record<string, unknown> | undefined)?.[JDAY] ?? null)
      check("(2) journal: the owner gets one book per member (A's day is A's, B's day is B's)", textOf(peers[KA]).includes(MARK("JPA")) && !textOf(peers[KA]).includes(MARK("JPB")) && textOf(peers[KB]).includes(MARK("JPB")) && !textOf(peers[KB]).includes(MARK("JPA")), Object.keys(peers))
      check("(2) journal: the owner's own page stays in journal; the legacy journalPeer is the first member's (A)", JSON.stringify(o.journal).includes(MARK("JPO")) && textOf(o.journalPeer as unknown).includes(MARK("JPA")) && !textOf(o.journalPeer as unknown).includes(MARK("JPB")))
      const a = await storeOf(pa.id)
      const ap = (a.journalPeers ?? {}) as Record<string, unknown>
      check("(2) journal: a member gets only the owner's book (no other member's journal anywhere in the store)", JSON.stringify(Object.keys(ap)) === JSON.stringify(["yz"]) && textOf(ap.yz).includes(MARK("JPO")) && !JSON.stringify(a).includes(MARK("JPB")), Object.keys(ap))
    }

    /* (3) 專案參與：同一個函式、A 的設定不影響 B --------------------------------- */
    const viewer = (pid: string, key: string) => ({ workspaceId, profileId: pid, seatKey: key, owner: false })
    const levels = async (pid: string, key: string) => {
      const out: Record<string, string[]> = {}
      for (const [name, id] of [["P1", id1], ["P2", id2], ["P3", id3]] as const) {
        out[name] = [
          await loadProjectAccessLevel(viewer(pid, key), id),
          await projectDriveAccess({ profileId: pid, workspaceId, seat: key }, id),
          await projectLevelForViewer({ ...assetScopeViewerFromSeat(workspaceId, pid, key) }, id),
        ]
      }
      return out
    }
    const la = await levels(pa.id, KA)
    const lb = await levels(pb.id, KB)
    check("(3) A: P1 edit (explicit), P2 none, P3 edit (own task) — the same on every server path", JSON.stringify(la) === JSON.stringify({ P1: ["edit", "edit", "edit"], P2: ["none", "none", "none"], P3: ["edit", "edit", "edit"] }), la)
    check("(3) B: P1 none (the owner set A, not B), P2 lead, P3 none", JSON.stringify(lb) === JSON.stringify({ P1: ["none", "none", "none"], P2: ["lead", "lead", "lead"], P3: ["none", "none", "none"] }), lb)
    // 依專案代號排序再比：store 的專案列沒有固定順序（資料庫裡更新過的列會換位置），比的是每個專案的等級
    const storeLevels = (s: Row, key: string) => Object.fromEntries([...memberProjectLevels(s, [key])].filter(([id]) => [P1, P2, P3].includes(id)).map(([id, l]) => [id.slice(-2), l] as const).sort(([x], [y]) => x.localeCompare(y)))
    check("(3) the store computes the same levels as the server for A and B", JSON.stringify(storeLevels(sA, KA)) === JSON.stringify({ "-1": "edit", "-2": "none", "-3": "edit" }) && JSON.stringify(storeLevels(sB, KB)) === JSON.stringify({ "-1": "none", "-2": "lead", "-3": "none" }), { a: storeLevels(sA, KA), b: storeLevels(sB, KB) })
    const budgetOf = (s: Row, id: string) => arr(s.projects).find((p) => p.id === id)?.budget
    check("(3) store: A sees P1's budget (edit), B does not", budgetOf(sA, P1) === 1000 && budgetOf(sB, P1) === undefined, { a: budgetOf(sA, P1), b: budgetOf(sB, P1) })
    const wP1 = await run(uB, seatB, "p1-write", [{ collection: "issues", id: `ISS-R26L${T}-X`, op: "create", after: issue(`ISS-R26L${T}-X`, P1, KB) }])
    const wP1a = await run(uA, seatA, "p1-write-a", [{ collection: "issues", id: `ISS-R26L${T}-Y`, op: "create", after: issue(`ISS-R26L${T}-Y`, P1, KA) }])
    check("(3) write: A (edit on P1) can add a task there, B (not on P1) cannot", wP1a.applied && !wP1.applied && wP1.rejected?.code === "forbidden", [wP1a.rejected, wP1.rejected])
    const view = await run(uO, seatO, "p1-view", [{ collection: "projects", id: P1, op: "update", after: project(P1, "yz", { members: { [KA]: "edit", [KB]: "view" } }) }])
    const lb1 = await loadProjectAccessLevel(viewer(pb.id, KB), id1)
    const la1 = await loadProjectAccessLevel(viewer(pa.id, KA), id1)
    check("(3) the owner adds B as view on P1: B view, A still edit", view.applied && lb1 === "view" && la1 === "edit", [view.rejected, lb1, la1])

    // 負責人替成員建的收件（核准代墊）記到那位成員的 Profile（26j NB3）
    const ownerIntake = await run(uO, seatO, "intake-for-b", [{ collection: "intake", id: `IN-R26L${T}-OB`, op: "create", after: { id: `IN-R26L${T}-OB`, who: KB, t: MARK("INOB"), amt: 10, d: "2026-12-09", p: "", st: "draft" } }])
    const ob = await db.operatingIntakeItem.findFirst({ where: { workbenchRef: `IN-R26L${T}-OB` }, select: { actorProfileId: true, actorKey: true } })
    check("(3) an intake the owner creates for B is recorded as B's (profile), not A's or nobody's", ownerIntake.applied && ob?.actorProfileId === pb.id && ob?.actorKey === KB, { r: ownerIntake.rejected, ob })

    /* (4) 收件匣「其他成員」唯讀分頁 ----------------------------------------------- */
    const inB = await run(uB, seatB, "intake-b", [{ collection: "intake", id: `IN-R26L${T}-B`, op: "create", after: { id: `IN-R26L${T}-B`, who: KB, t: MARK("INB"), amt: 20, d: "2026-12-09", p: "", st: "draft" } }])
    const inA = await run(uA, seatA, "intake-a", [{ collection: "intake", id: `IN-R26L${T}-A`, op: "create", after: { id: `IN-R26L${T}-A`, who: KA, t: MARK("INA"), amt: 30, d: "2026-12-09", p: "", st: "draft" } }])
    check("(4) setup: each member submits an intake", inA.applied && inB.applied, [inA.rejected, inB.rejected])
    {
      const a = await storeOf(pa.id)
      check("(4) default: A's store has no viewerPeer grant and no B intake", JSON.stringify(a.viewerPeer) === "[]" && !arr(a.intake).some((x) => x.id === `IN-R26L${T}-B`), a.viewerPeer)
    }
    const idA = (await db.operatingSeat.findFirst({ where: { email: A }, select: { id: true } }))!.id
    await seats.setSeatPeerAccess({ id: po.id, email: OWNER }, { seatId: idA, peerAccess: ["receipts"] })
    await seats.loadYuanzhanSeatSnapshot()
    {
      const a = await storeOf(pa.id)
      const b = await storeOf(pb.id)
      const peer = arr(a.intake).find((x) => x.id === `IN-R26L${T}-B`)
      check("(4) opened: A's store says receipts are open (the tab is drawn)", JSON.stringify(a.viewerPeer) === JSON.stringify(["receipts"]), a.viewerPeer)
      check("(4) opened: B's intake reaches A read-only — no workbench identity, peer, submitter's display name", !!peer && peer.who === "" && peer.peer === true && peer.peerName === "成員 B", peer)
      check("(4) opened: A's own intake is not marked peer", arr(a.intake).some((x) => x.id === `IN-R26L${T}-A` && x.who === KA && !x.peer))
      check("(4) opened: B is unaffected (no grant, no A intake)", JSON.stringify(b.viewerPeer) === "[]" && !arr(b.intake).some((x) => x.id === `IN-R26L${T}-A`))
      check("(4) the owner's store has no viewerPeer flag (owner sees everything anyway)", !("viewerPeer" in (await storeOf(po.id))))
      const edit = await run(uA, seatA, "intake-edit-peer", [{ collection: "intake", id: `IN-R26L${T}-B`, op: "update", after: { id: `IN-R26L${T}-B`, who: KB, t: "A 改 B 的收件", amt: 1, d: "2026-12-09", p: "", st: "draft" } }])
      check("(4) opened: A still cannot edit B's intake", !edit.applied && edit.rejected?.code === "forbidden", edit.rejected)
    }
    await seats.setSeatPeerAccess({ id: po.id, email: OWNER }, { seatId: idA, peerAccess: [] })
    await seats.loadYuanzhanSeatSnapshot()
    {
      const a = await storeOf(pa.id)
      check("(4) closed again: no grant, no B intake", JSON.stringify(a.viewerPeer) === "[]" && !arr(a.intake).some((x) => x.id === `IN-R26L${T}-B`))
    }

    /* (5) 上傳的完成／重試／標失敗：本人或負責人 --------------------------------- */
    const uploading = async (k: string) => {
      const row = await db.operatingAsset.create({
        data: { workspaceId, refCode: `AST-R26L-${k}-${T}`, kind: "image", displayName: `${k}.jpg`, bucket: "rt-r26l", objectKey: `operating/${workspaceId}/asset/r26l/${T}-${k.toLowerCase()}.jpg`, mimeType: "image/jpeg", sizeBytes: 10, status: "uploading", space: "team", authorKey: KB, authorProfileId: pb.id, origin: "library" },
        select: { id: true },
      })
      createdAssets.push(row.id)
      return row.id
    }
    const u1 = await uploading("U1")
    const outcome = async (fn: () => Promise<unknown>) => fn().then(() => "ok", (e) => (e instanceof assets.AssetForbiddenError ? "403" : e instanceof assets.AssetNotFoundError ? "404" : e instanceof assets.AssetStateError ? "409" : String(e)))
    const asA = { workspaceId, assetId: u1, seatKeys: [KA], profileId: pa.id, isOwnerSeat: false }
    const results = [await outcome(() => assets.reopenAssetUpload(asA)), await outcome(() => assets.finalizeAsset(asA)), await outcome(() => assets.failAsset(asA))]
    const st1 = (await db.operatingAsset.findUnique({ where: { id: u1 }, select: { status: true } }))?.status
    check("(5) A cannot reopen, finalize or fail B's upload; it stays uploading", JSON.stringify(results) === JSON.stringify(["403", "403", "403"]) && st1 === "uploading", { results, st1 })
    const reopenB = await outcome(() => assets.reopenAssetUpload({ workspaceId, assetId: u1, seatKeys: [KB], profileId: pb.id, isOwnerSeat: false }))
    check("(5) B (the uploader) can reopen it", reopenB === "ok", reopenB)
    const failO = await outcome(() => assets.failAsset({ workspaceId, assetId: u1, seatKeys: ["yz"], profileId: po.id, isOwnerSeat: true }))
    const st2 = (await db.operatingAsset.findUnique({ where: { id: u1 }, select: { status: true } }))?.status
    check("(5) the owner can mark it failed", failO === "ok" && st2 === "failed", { failO, st2 })

    /* (7) 安全修正：寫入的作者由伺服器認定（私人連結、作者欄不能換人）、共用帳號一律 yz ------------- */
    const link = (id: string, author: string, space: string, title: string) => ({ id, url: `https://example.test/${id.toLowerCase()}`, title, titleAuto: false, day: "2026-12-09", author, note: "", space, bornAt: 1765200000000 })
    const LA = `LNK-R26L${T}-A`
    const lA = await run(uA, seatA, "link-a", [{ collection: "links", id: LA, op: "create", after: link(LA, KA, "personal", MARK("LINKA")) }])
    check("(7) link: A creates a private link", lA.applied, lA.rejected)
    const lForge = await run(uB, seatB, "link-forge", [{ collection: "links", id: `LNK-R26L${T}-F`, op: "create", after: link(`LNK-R26L${T}-F`, KA, "personal", "B 用 A 的名義") }])
    check("(7) link: B cannot create a link in A's name", !lForge.applied && lForge.rejected?.code === "forbidden", lForge.rejected)
    const lEdit = await run(uB, seatB, "link-edit", [{ collection: "links", id: LA, op: "update", after: link(LA, KB, "team", "B 改 A 的私人連結") }])
    const lDel = await run(uB, seatB, "link-del", [{ collection: "links", id: LA, op: "delete" }])
    const lOwner = await run(uO, seatO, "link-owner", [{ collection: "links", id: LA, op: "update", after: link(LA, KA, "team", "負責人改 A 的私人連結") }])
    const lRow = await db.operatingDocObject.findFirst({ where: { workbenchRef: LA, kind: "link" }, select: { authorKey: true, title: true, payload: true, deletedAt: true } })
    check("(7) link: B cannot edit or delete A's private link, and neither can the owner; the row is untouched", !lEdit.applied && !lDel.applied && !lOwner.applied && lRow?.authorKey === KA && lRow?.title === MARK("LINKA") && (lRow?.payload as Row)?.space === "personal" && !lRow?.deletedAt, { lEdit: lEdit.rejected, lDel: lDel.rejected, lOwner: lOwner.rejected, lRow })
    const LT = `LNK-R26L${T}-T`
    await run(uA, seatA, "link-team", [{ collection: "links", id: LT, op: "create", after: link(LT, KA, "team", "A 的團隊連結") }])
    const tB = await run(uB, seatB, "link-team-b", [{ collection: "links", id: LT, op: "update", after: link(LT, KA, "team", "B 改 A 的團隊連結") }])
    const tO = await run(uO, seatO, "link-team-o", [{ collection: "links", id: LT, op: "update", after: link(LT, KB, "personal", "負責人整理") }])
    const tRow = await db.operatingDocObject.findFirst({ where: { workbenchRef: LT, kind: "link" }, select: { authorKey: true, title: true, payload: true } })
    check("(7) link: B cannot edit A's team link; the owner can, but cannot change its author or hide it as personal", !tB.applied && tO.applied && tRow?.authorKey === KA && tRow?.title === "負責人整理" && (tRow?.payload as Row)?.space === "team", { tB: tB.rejected, tO: tO.rejected, tRow })
    const swapA = await run(uA, seatA, "link-swap", [{ collection: "links", id: LA, op: "update", after: link(LA, KB, "personal", MARK("LINKA2")) }])
    const swapRow = await db.operatingDocObject.findFirst({ where: { workbenchRef: LA, kind: "link" }, select: { authorKey: true, title: true } })
    check("(7) link: A edits own link but cannot hand the authorship to B", swapA.applied && swapRow?.authorKey === KA && swapRow?.title === MARK("LINKA2"), { swapA: swapA.rejected, swapRow })
    const delA = await run(uA, seatA, "link-del-a", [{ collection: "links", id: LA, op: "delete" }])
    const gone = await db.operatingDocObject.findFirst({ where: { workbenchRef: LA, kind: "link" }, select: { id: true } })
    check("(7) link: A deletes own link (soft delete: hidden from reads)", delA.applied && !gone, delA.rejected)
    // 作者欄不能換人：今日議題、今日脈絡（本人改內容時送別人的名字，作者照舊）
    const tSwap = await run(uA, seatA, "tday-swap", [{ collection: "todayIssues", id: `TDY-R26L${T}-A`, op: "update", after: tday(`TDY-R26L${T}-A`, KB, "A 改自己的議題") }])
    const tdRow = await db.operatingTodayIssue.findFirst({ where: { workbenchRef: `TDY-R26L${T}-A` }, select: { authorKey: true, authorId: true } })
    check("(7) today issue: editing your own keeps you as the author (sent author is ignored)", tSwap.applied && tdRow?.authorKey === KA && tdRow?.authorId === pa.id, { r: tSwap.rejected, tdRow })
    const dSwap = await run(uA, seatA, "dl-swap", [{ collection: "dayLogs", id: `DL-R26L${T}-A`, op: "update", after: dl(`DL-R26L${T}-A`, KB) }])
    const dlRow = await db.operatingDayLog.findFirst({ where: { workbenchRef: `DL-R26L${T}-A` }, select: { actorKey: true } })
    check("(7) day log: editing your own keeps you as the author", dSwap.applied && dlRow?.actorKey === KA, { r: dSwap.rejected, dlRow })
    // 可切換視角的共用帳號寫成 lily:switch 也一律是 yz，不會跟持有 lily 的 A 撞成同一個身分
    await db.operatingSeat.create({ data: { orgKey: "yzedtech", email: SHARED, displayName: "共用", actor: "lily", canSwitchActor: true, profileRole: "OWNER", loginAllowed: true, status: "ACTIVE", source: "ui", position: 7 } })
    await seats.loadYuanzhanSeatSnapshot()
    const sh = actor.resolveYuanzhanSeat(SHARED)
    check("(7) shared account (lily:switch) resolves to 'yz', not A's 'lily'", sh?.actor === "yz" && sh?.role === "owner" && actor.resolveYuanzhanSeat(A)?.actor === KA, sh)
    {
      const a = await storeOf(pa.id)
      check("(7) with a lily:switch shared seat present, A still gets a member's store (no B reimbursement)", !reimbIds(a).includes(`RMB-R26L${T}-B`) && "viewerPeer" in a, reimbIds(a))
    }
    await db.operatingSeat.deleteMany({ where: { email: SHARED } })
    await seats.loadYuanzhanSeatSnapshot()

    // 存了卻不合格式的代號：當作沒有席位（不退回短代號，免得跟別人撞成同一個身分）
    check("(7) a stored member key that breaks the format resolves to no seat (not the short derived key)", actor.seatPersonKey({ id: "abcdef01-23aa-4000-8000-000000000001", actor: "lily", canSwitchActor: false, memberKey: "m" + "a".repeat(32) }) === null && actor.seatPersonKey({ id: "abcdef01-23aa-4000-8000-000000000001", actor: "lily", canSwitchActor: false, memberKey: null }) === "mabcdef0123")
    // 負責人替還沒登入（沒有 Profile）的新成員設專案權限：寫得進去（白名單是有效席位的工作台身分）
    const newbie = await seats.addMemberSeat(uO, { email: `r26l-new-${T.toLowerCase()}@r26l.test`, displayName: "新人" })
    const setNew = await run(uO, seatO, "p1-newbie", [{ collection: "projects", id: P1, op: "update", after: project(P1, "yz", { members: { [KA]: "edit", [KB]: "view", [newbie.key]: "edit" } }) }])
    const ma = (await db.operatingProjectProfile.findFirst({ where: { workbenchRef: P1 }, select: { memberAccess: true } }))?.memberAccess as Record<string, string> | undefined
    check("(7) the owner can grant project access to a member who has never signed in (no profile yet)", setNew.applied && ma?.[newbie.key] === "edit" && ma?.[KA] === "edit", { r: setNew.rejected, ma })
    await db.operatingSeat.deleteMany({ where: { id: newbie.id! } })
    await seats.loadYuanzhanSeatSnapshot()

    /* (6) migration 20261209130000 的回填（交易內跑、跑完回滾） ----------------- */
    const migration = fs.readFileSync(path.join(process.cwd(), "prisma/migrations/20261209130000_member_person_keys/migration.sql"), "utf8")
    const doBlock = migration.match(/DO \$\$[\s\S]*?END \$\$;/)?.[0]
    check("(6) the migration has a backfill block", !!doBlock)
    if (doBlock) {
      const ROLLBACK = new Error("rollback")
      type Got = { a: string | null; b: string | null; c: string | null; owner: string | null; again: boolean }
      const got: Partial<Record<"oneActive" | "zero" | "two" | "held", Got>> = {}
      // 撞號（第 26l 輪安全修正）：兩個停用成員的席位 id 前 10 碼相同 → 第二位改用整段 id，migration 不失敗
      {
        let collide: unknown = null
        try {
          await db.$transaction(async (tx) => {
            await tx.operatingSeat.updateMany({ data: { memberKey: null } })
            const x1 = "abcdef01-23aa-4000-8000-000000000001"
            const x2 = "abcdef01-23ab-4000-8000-000000000002"
            await tx.operatingSeat.create({ data: { id: x1, orgKey: "yzedtech", email: `x1-${T.toLowerCase()}@r26l.test`, actor: "lily", canSwitchActor: false, profileRole: "PARTNER", loginAllowed: true, status: "DISABLED", source: "ui", position: 20 } })
            await tx.operatingSeat.create({ data: { id: x2, orgKey: "yzedtech", email: `x2-${T.toLowerCase()}@r26l.test`, actor: "lily", canSwitchActor: false, profileRole: "PARTNER", loginAllowed: true, status: "DISABLED", source: "ui", position: 21 } })
            await tx.$executeRawUnsafe(doBlock)
            await tx.$executeRawUnsafe(doBlock)
            const rows = await tx.operatingSeat.findMany({ where: { id: { in: [x1, x2] } }, select: { id: true, memberKey: true, actor: true, canSwitchActor: true } })
            // 執行期解析出來的代號（seatPersonKey）：兩列都要合格、而且不同（長代號不能因為超過格式被退回短代號）
            collide = { ...Object.fromEntries(rows.map((r) => [r.id.slice(-1), r.memberKey])), runtime: rows.map((r) => actor.seatPersonKey(r)) }
            throw ROLLBACK
          })
        } catch (error) {
          if (error !== ROLLBACK) collide = String(error)
        }
        const c = collide as Record<string, string> | string | null
        const runtime = c && typeof c === "object" ? ((c as Record<string, unknown>).runtime as Array<string | null>) : []
        check("(6) two seats whose ids share the first 10 hex digits: no unique-index failure; the second gets 'm'+31 hex (32 chars)", !!c && typeof c === "object" && c["1"] === "mabcdef0123" && c["2"] === "mabcdef0123ab4000800000000000000" && c["2"].length === 32, c)
        check("(6) the two collided seats resolve to two different, valid workbench identities at runtime", runtime.length === 2 && runtime.every((k) => !!k && actor.isValidMemberKey(k)) && runtime[0] !== runtime[1], runtime)
      }
      for (const mode of ["oneActive", "zero", "two", "held"] as const) {
        try {
          await db.$transaction(async (tx) => {
            await tx.operatingSeat.updateMany({ data: { memberKey: null } })
            await tx.operatingSeat.create({ data: { orgKey: "yzedtech", email: C, displayName: "前成員 C", actor: "lily", canSwitchActor: false, profileRole: "PARTNER", loginAllowed: true, status: "DISABLED", source: "ui", position: 9 } })
            // oneActive：A 有效、B 與 C 停用；zero：全部停用；two：A、B 有效；held：C（停用）已持有 'lily'、A 有效
            if (mode === "oneActive") await tx.operatingSeat.updateMany({ where: { email: B }, data: { status: "DISABLED" } })
            if (mode === "zero") await tx.operatingSeat.updateMany({ where: { email: { in: [A, B] } }, data: { status: "DISABLED" } })
            if (mode === "held") {
              await tx.operatingSeat.updateMany({ where: { email: B }, data: { status: "DISABLED" } })
              await tx.operatingSeat.updateMany({ where: { email: C }, data: { memberKey: "lily" } })
            }
            const read = async () => {
              const rows = await tx.operatingSeat.findMany({ select: { email: true, memberKey: true } })
              const k = (e: string) => rows.find((r) => r.email === e)?.memberKey ?? null
              return { a: k(A), b: k(B), c: k(C), owner: k(OWNER) }
            }
            await tx.$executeRawUnsafe(doBlock)
            const first = await read()
            await tx.$executeRawUnsafe(doBlock)
            const second = await read()
            got[mode] = { ...first, again: JSON.stringify(first) === JSON.stringify(second) }
            throw ROLLBACK
          })
        } catch (error) {
          if (error !== ROLLBACK) check(`(6) backfill ${mode} ran`, false, String(error))
        }
      }
      const idOf = async (e: string) => (await db.operatingSeat.findFirst({ where: { email: e }, select: { id: true } }))?.id ?? ""
      const dB = actor.derivedMemberKey(await idOf(B))
      const derived = (v: string | null) => !!v && /^m[0-9a-f]{10}$/.test(v)
      const one = got.oneActive
      check("(6) one active member: A inherits 'lily'; the disabled members get their own keys; the owner is untouched; idempotent", !!one && one.a === "lily" && one.b === dB && derived(one.c) && one.owner === null && one.again, one)
      const zero = got.zero
      check("(6) no active member: nobody inherits 'lily' (the next added member will); everyone gets their own key", !!zero && derived(zero.a) && derived(zero.b) && derived(zero.c) && zero.again, zero)
      const two = got.two
      check("(6) two active members: nobody inherits 'lily' (ambiguous)", !!two && derived(two.a) && derived(two.b) && two.again, two)
      const held = got.held
      check("(6) someone already holds 'lily': it is not given again", !!held && held.c === "lily" && derived(held.a) && held.again, held)
      check("(6) the backfill rehearsal rolled back", (await db.operatingSeat.count({ where: { email: C } })) === 0)
    }
  } finally {
    await db.operatingAiSession.deleteMany({ where: { id: { in: createdSessions } } }).catch(() => {})
    await db.operatingAsset.deleteMany({ where: { id: { in: createdAssets } } }).catch(() => {})
    await db.operatingSeat.deleteMany({})
    if (saved.length) await db.operatingSeat.createMany({ data: saved })
    await seats.loadYuanzhanSeatSnapshot().catch(() => {})
  }

  console.log(`member person keys roundtrip: ${checks - failed}/${checks} passed`)
  await db.$disconnect()
  if (failed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
