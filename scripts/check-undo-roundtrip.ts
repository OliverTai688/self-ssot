/**
 * 全站 ⌘Z 復原與個人設定變更紀錄的資料庫實測（新版介面第 25 輪 · G-15、G-07／G-08 · Owner #56）。
 * 由 ops:roundtrip 接在 check-seat-roundtrip 之後跑。
 *
 *   U1 只能復原自己的（別人的 clientRef 一律「找不到」，不透露那筆存在）
 *   U2 每筆 10 分鐘內有效（以伺服器寫入命令紀錄的時間算）
 *   U3 依序：要先復原比它新的那一筆；新的復原了，舊的才能復原
 *   U4 未被別人改過（別人改過同一列 → 不能復原）；自己之後的自動保存也算改過
 *   U5 一筆只復原一次；兩個復原同時送出，只有一個成功（交易鎖＋undo_of_id 唯一鍵）
 *   U6 復原只能碰原本那一筆的列（夾帶別的列 → 整筆退回、什麼都沒寫）；U6b 夾帶超過 300 字的代號也一樣
 *   U9 沒有列代號的紀錄（AI 對話、LINE 連結）不算進「依序」那一串
 *   U10 上層（專案）已刪除時復原子列：回「請先還原上層」，不是「請重試」
 *   U11 已被移出那一筆的專案：「剛剛做的事」先寫不能復原（送出時關卡也會擋）
 *   U7 自動保存、復原本身不能用復原撤回；同一批「建立＋復原」依序套用
 *   U8 「剛剛做的事」查詢只回答自己的
 *   P1 個人設定變更紀錄只給本人；hidden 的設定不記；值沒變不記；紀錄不能改、不能刪
 *   P2 AI 每日備註（ai.dailyNotes）：成員拿不到值、改不動；負責人關掉後排程不跑（伺服器端）
 *   P3 登入後先到哪裡：舊值（desk／capacity／commit）自動對照新結構
 *
 * 只對可拋棄的本機資料庫跑（與 check-operating-roundtrip 同一組護欄）。
 */
import "./load-local-env"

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
    console.error("undo roundtrip refused to run:\n  - " + reasons.join("\n  - "))
    process.exit(1)
  }
  return url as string
}

const url = target()
process.env.DATABASE_URL = url
process.env.DIRECT_URL = url
delete process.env.DIRECT_DATABASE_URL

const OWNER = "undo-owner@r25.test"
const LILY = "undo-lily@r25.test"
process.env.YUANZHAN_SEATS = `${OWNER}:yz,${LILY}:lily`
delete process.env.NEXT_RUNTIME

let checks = 0
let failed = 0
function check(name: string, ok: unknown, detail?: unknown) {
  checks += 1
  if (!ok) {
    failed += 1
    console.error(`FAIL  ${name}${detail === undefined ? "" : " — " + JSON.stringify(detail)}`)
  }
}

async function main() {
  const { db } = await import("../src/lib/db")
  const { applyOperatingCommands, readOperatingVersion, resolveWorkbenchRowId, OPERATING_WORKSPACE_SLUG } = await import("../src/lib/services/operating-commands.service")
  const undoSvc = await import("../src/lib/services/operating-undo.service")
  const settingsSvc = await import("../src/lib/services/operating-settings.service")
  const notesSvc = await import("../src/lib/services/ai-daily-notes.service")

  const ownerProfile = await db.profile.upsert({ where: { email: OWNER }, create: { email: OWNER, fullName: "Undo Owner", role: "OWNER" }, update: {}, select: { id: true, email: true } })
  const lilyProfile = await db.profile.upsert({ where: { email: LILY }, create: { email: LILY, fullName: "Undo Lily", role: "PARTNER" }, update: {}, select: { id: true, email: true } })
  const owner = { id: ownerProfile.id, email: OWNER, role: "OWNER" as const }
  const lily = { id: lilyProfile.id, email: LILY, role: "PARTNER" as const }
  const ownerSeat = { email: OWNER, actor: "yz" as const, role: "owner" as const, canSwitchActor: false }
  const lilySeat = { email: LILY, actor: "lily" as const, role: "member" as const, canSwitchActor: false }

  const ts = Date.now()
  const refs: string[] = []
  const goals: string[] = []
  const ref = (name: string) => {
    const r = `r25-${name}-${ts}`
    refs.push(r)
    return r
  }
  const goalId = (name: string) => {
    const id = `G-R25-${name}-${ts}`
    goals.push(id)
    return id
  }
  type Cmd = Parameters<typeof applyOperatingCommands>[3][number]
  const send = async (who: "owner" | "lily", commands: Cmd[]) => {
    const base = await readOperatingVersion()
    return applyOperatingCommands(who === "owner" ? owner : lily, who === "owner" ? ownerSeat : lilySeat, base, commands)
  }
  const createGoal = (r: string, id: string, extra?: Partial<Cmd>): Cmd => ({ clientRef: r, op: "create", ent: "目標", label: id, changes: [{ collection: "goals", id, op: "create", after: { id, t: "復原測試 " + id, period: "2026 Q4", pct: 10 } }], ...extra })
  const updateGoal = (r: string, id: string, pct: number, extra?: Partial<Cmd>): Cmd => ({ clientRef: r, op: "update", ent: "目標", label: id, changes: [{ collection: "goals", id, op: "update", after: { id, t: "復原測試 " + id, period: "2026 Q4", pct } }], ...extra })
  const undoCreate = (r: string, target: string, id: string): Cmd => ({ clientRef: r, op: "delete", ent: "目標", label: "復原：" + id, undoOf: target, changes: [{ collection: "goals", id, op: "delete" }] })
  const goalRow = (id: string) => db.operatingGoal.findUnique({ where: { id: resolveWorkbenchRowId("goals", id) }, select: { progressPct: true } })
  const rejected = (res: { rejected: Array<{ clientRef: string; code: string; message: string }> }, r: string) => res.rejected.find((x) => x.clientRef === r)
  const logOf = async (r: string) => db.operatingCommandLog.findFirst({ where: { clientRefHash: undoSvc.clientRefHash(r) }, select: { id: true, undoOfId: true } })

  let workspaceId = ""
  const savedOrg = await db.organizationSetting.findUnique({ where: { orgKey_key: { orgKey: settingsSvc.DEFAULT_ORG_KEY, key: "ai.dailyNotes" } }, select: { value: true } })

  try {
    /* U1／U5／U7：基本的建立→復原，復原一次就好 ------------------------ */
    const gA = goalId("A"), rA = ref("A")
    const a = await send("owner", [createGoal(rA, gA)])
    check("建立目標 A", a.applied.includes(rA), a)
    workspaceId = (await db.workspace.findUnique({ where: { slug: OPERATING_WORKSPACE_SLUG }, select: { id: true } }))?.id ?? ""
    const rUA = ref("undoA")
    const ua = await send("owner", [undoCreate(rUA, rA, gA)])
    check("U1 自己 10 分鐘內最新一筆：可以復原", ua.applied.includes(rUA) && !(await goalRow(gA)), ua)
    const logA = await logOf(rA), logUA = await logOf(rUA)
    check("U5 復原的命令紀錄帶 undo_of_id＝被復原那一筆", !!logA && logUA?.undoOfId === logA.id, { logA, logUA })
    const rUA2 = ref("undoA2")
    const ua2 = await send("owner", [undoCreate(rUA2, rA, gA)])
    check("U5 已經復原過：再按一次被拒（undo_refused）", rejected(ua2, rUA2)?.code === "undo_refused" && /已經復原/.test(rejected(ua2, rUA2)?.message || ""), ua2)

    /* U3 依序 ---------------------------------------------------------- */
    const gB = goalId("B"), rB = ref("B"), gC = goalId("C"), rC = ref("C")
    await send("owner", [createGoal(rB, gB)])
    await send("owner", [createGoal(rC, gC)])
    const rUB = ref("undoB")
    const ub = await send("owner", [undoCreate(rUB, rB, gB)])
    check("U3 不是最新一筆：被拒，B 還在", rejected(ub, rUB)?.code === "undo_refused" && /比它新/.test(rejected(ub, rUB)?.message || "") && !!(await goalRow(gB)), ub)
    const rUC = ref("undoC"), rUB2 = ref("undoB2")
    const ucb = await send("owner", [undoCreate(rUC, rC, gC), undoCreate(rUB2, rB, gB)])
    check("U3 先復原 C、再復原 B（同一批依序）：兩筆都成功", ucb.applied.includes(rUC) && ucb.applied.includes(rUB2) && !(await goalRow(gB)) && !(await goalRow(gC)), ucb)

    /* U1 別人的 -------------------------------------------------------- */
    const gD = goalId("D"), rD = ref("D")
    await send("owner", [createGoal(rD, gD)])
    const rUD = ref("undoD-by-lily")
    const ud = await send("lily", [undoCreate(rUD, rD, gD)])
    check("U1 成員拿負責人那一筆的代號來復原：被拒，資料不動", rejected(ud, rUD)?.code === "undo_refused" && !!(await goalRow(gD)), ud)
    const st = await undoSvc.undoStatuses({ workspaceId, profileId: lily.id, clientRefs: [rD] })
    check("U8 「剛剛做的事」查別人的那一筆：只回答找不到", st[0]?.status === "unknown", st)
    const stOwn = await undoSvc.undoStatuses({ workspaceId, profileId: owner.id, clientRefs: [rD] })
    check("U8 查自己最新一筆：可以復原", stOwn[0]?.status === "ok", stOwn)

    /* U4 被別人改過 ---------------------------------------------------- */
    const rE = ref("E-lily-edit")
    const e = await send("lily", [updateGoal(rE, gD, 55)])
    check("（成員改了 D 的進度）", e.applied.includes(rE), e)
    const rUD2 = ref("undoD2")
    const ud2 = await send("owner", [undoCreate(rUD2, rD, gD)])
    check("U4 別人之後改過同一列：不能復原，成員改的值還在", rejected(ud2, rUD2)?.code === "undo_refused" && /別人/.test(rejected(ud2, rUD2)?.message || "") && (await goalRow(gD))?.progressPct === 55, ud2)

    /* U4 自己之後的自動保存也算改過 ------------------------------------ */
    const gH = goalId("H"), rH = ref("H"), rAuto = ref("H-autosave")
    await send("owner", [createGoal(rH, gH)])
    await send("owner", [updateGoal(rAuto, gH, 70, { ent: "日誌", label: "自動保存" })])
    const rUH = ref("undoH")
    const uh = await send("owner", [undoCreate(rUH, rH, gH)])
    check("U4 自己之後的自動保存改過同一列：不能復原", rejected(uh, rUH)?.code === "undo_refused" && !!(await goalRow(gH)), uh)
    const rUAuto = ref("undo-autosave")
    const uauto = await send("owner", [{ ...updateGoal(rUAuto, gH, 10), undoOf: rAuto }])
    check("U7 自動保存不能用復原撤回", rejected(uauto, rUAuto)?.code === "undo_refused" && (await goalRow(gH))?.progressPct === 70, uauto)

    /* U2 10 分鐘 -------------------------------------------------------- */
    const gK = goalId("K"), rK = ref("K")
    await send("owner", [createGoal(rK, gK)])
    await db.$executeRaw`UPDATE operating_command_logs SET created_at = created_at - interval '11 minutes' WHERE client_ref_hash = ${undoSvc.clientRefHash(rK)}`
    const rUK = ref("undoK")
    const uk = await send("owner", [undoCreate(rUK, rK, gK)])
    check("U2 超過 10 分鐘：不能復原", rejected(uk, rUK)?.code === "undo_refused" && /10 分鐘/.test(rejected(uk, rUK)?.message || "") && !!(await goalRow(gK)), uk)

    /* U6 夾帶別的列 ------------------------------------------------------ */
    const gL = goalId("L"), rL = ref("L"), gStow = goalId("stow")
    await send("owner", [createGoal(rL, gL)])
    const rUL = ref("undoL-stow")
    const ul = await send("owner", [{ ...undoCreate(rUL, rL, gL), changes: [{ collection: "goals", id: gL, op: "delete" }, { collection: "goals", id: gStow, op: "create", after: { id: gStow, t: "夾帶", period: "x", pct: 1 } }] }])
    check("U6 復原夾帶原本沒碰的列：整筆退回，夾帶的沒寫進去、原本的也還在", rejected(ul, rUL)?.code === "undo_refused" && !(await goalRow(gStow)) && !!(await goalRow(gL)), ul)

    /* U5 並行：兩個分頁同時按復原 ------------------------------------- */
    const gM = goalId("M"), rM = ref("M")
    await send("owner", [createGoal(rM, gM)])
    const rU1 = ref("undoM-tab1"), rU2 = ref("undoM-tab2")
    const base = await readOperatingVersion()
    const [t1, t2] = await Promise.all([
      applyOperatingCommands(owner, ownerSeat, base, [undoCreate(rU1, rM, gM)]),
      applyOperatingCommands(owner, ownerSeat, base, [undoCreate(rU2, rM, gM)]),
    ])
    const ok = [t1.applied.includes(rU1), t2.applied.includes(rU2)].filter(Boolean).length
    const logM = await logOf(rM)
    const undoCount = logM ? await db.operatingCommandLog.count({ where: { undoOfId: logM.id } }) : -1
    check("U5 兩個復原同時送出：只有一個成功、另一個被拒", ok === 1 && [rejected(t1, rU1), rejected(t2, rU2)].filter((x) => x?.code === "undo_refused").length === 1, { t1, t2 })
    check("U5 命令紀錄只有一筆復原指向它", undoCount === 1, undoCount)

    /* U7 同一批「建立＋復原」 ------------------------------------------- */
    const gN = goalId("N"), rN = ref("N"), rUN = ref("undoN")
    const n = await send("owner", [createGoal(rN, gN), undoCreate(rUN, rN, gN)])
    check("U7 同一批先建立、再復原：依序套用", n.applied.includes(rN) && n.applied.includes(rUN) && !(await goalRow(gN)), n)
    const rUUN = ref("undo-of-undo")
    const uun = await send("owner", [{ ...createGoal(rUUN, gN), undoOf: rUN }])
    check("U7 復原本身不能再用復原撤回", rejected(uun, rUUN)?.code === "undo_refused" && !(await goalRow(gN)), uun)

    /* U6b 超長代號夾帶（第 25 輪安全驗證）：逐筆檢查，不靠會略過長代號的集合 ---------- */
    const gL2 = goalId("L2"), rL2 = ref("L2"), gLong = "G-R25-LONG-" + ts + "-" + "x".repeat(300)
    goals.push(gLong)
    await send("owner", [createGoal(rL2, gL2)])
    const rUL2 = ref("undoL2-long")
    const ul2 = await send("owner", [{ ...undoCreate(rUL2, rL2, gL2), changes: [{ collection: "goals", id: gL2, op: "delete" }, { collection: "goals", id: gLong, op: "create", after: { id: gLong, t: "超長夾帶", period: "x", pct: 1 } }] }])
    check("U6b 復原夾帶超過 300 字的代號：整筆退回、夾帶的沒寫進去、原本的還在", rejected(ul2, rUL2)?.code === "undo_refused" && !(await db.operatingGoal.findFirst({ where: { workbenchRef: gLong }, select: { id: true } })) && !!(await goalRow(gL2)), ul2)

    /* U9 沒有列代號的紀錄（AI 對話、LINE 連結）不算進依序那一串 ---------------------- */
    const gQ = goalId("Q"), rQ = ref("Q"), rSide = ref("side-ai")
    await send("owner", [createGoal(rQ, gQ)])
    await db.operatingCommandLog.create({ data: { workspaceId, clientRefHash: undoSvc.clientRefHash(rSide), actorProfileId: owner.id, actorKey: "yz", op: "create", entity: "AI 對話", label: "問了一個問題", collections: [], rowRefs: [], changeCount: 1 } })
    const rUQ = ref("undoQ")
    const uq = await send("owner", [undoCreate(rUQ, rQ, gQ)])
    check("U9 之後只有一筆沒有列代號的紀錄（例如問 AI）：仍可以復原", uq.applied.includes(rUQ) && !(await goalRow(gQ)), uq)

    /* U10 上層已刪除：說「請先還原上層」，不是「請重試」 --------------------------------- */
    const PRJ = `PRJ-R25-${ts}`, ISS = `ISS-R25-${ts}`
    const project = (members: Record<string, string>) => ({ id: PRJ, t: "R25 復原專案", client: "測試", owner: "yz", status: "進行中", type: "顧問", repo: "—", start: "2026-11-01", members })
    const issue = { id: ISS, t: "R25 復原任務", p: PRJ, owner: "yz", st: "Todo", pri: 2, size: "M", rel: [], cf: {}, sub: [] }
    const mkPrj = await send("owner", [{ clientRef: ref("prj"), op: "create", ent: "專案", label: PRJ, changes: [{ collection: "projects", id: PRJ, op: "create", after: project({ lily: "edit" }) }] }])
    check("（負責人建專案、成員可編輯）", mkPrj.applied.length === 1, mkPrj.rejected)
    const rIss = ref("iss"), rIssDel = ref("iss-del")
    await send("lily", [{ clientRef: rIss, op: "create", ent: "任務", label: ISS, changes: [{ collection: "issues", id: ISS, op: "create", after: issue }] }])
    // U11 被移出專案：浮層先寫「不能復原」（關卡會擋）
    await send("owner", [{ clientRef: ref("prj-out"), op: "update", ent: "專案", label: PRJ, changes: [{ collection: "projects", id: PRJ, op: "update", after: project({}) }] }])
    const { undoRowsOutsideMembership } = await import("../src/lib/services/operating-commands.service")
    const vis = await undoSvc.undoStatuses({ workspaceId, profileId: lily.id, clientRefs: [rIss], stillAllowed: async (rr) => ((await undoRowsOutsideMembership(lily, lilySeat, rr)) ? "not_visible" : null) })
    check("U11 被移出專案後：「剛剛做的事」寫不能復原與原因", vis[0]?.status === "not_visible" && /不在這一筆所屬的專案/.test(vis[0]?.message || ""), vis)
    await send("owner", [{ clientRef: ref("prj-in"), op: "update", ent: "專案", label: PRJ, changes: [{ collection: "projects", id: PRJ, op: "update", after: project({ lily: "edit" }) }] }])
    const vis2 = await undoSvc.undoStatuses({ workspaceId, profileId: lily.id, clientRefs: [rIss], stillAllowed: async (rr) => ((await undoRowsOutsideMembership(lily, lilySeat, rr)) ? "not_visible" : null) })
    check("U11 加回專案：又可以復原", vis2[0]?.status === "ok", vis2)
    // U10：成員自己的任務，自己刪、負責人再刪掉整個專案，成員復原自己的刪除
    const ISS2 = `ISS-R25B-${ts}`
    const issue2 = { ...issue, id: ISS2, t: "R25 自己的任務", owner: "lily" }
    const mk2 = await send("lily", [{ clientRef: ref("iss2"), op: "create", ent: "任務", label: ISS2, changes: [{ collection: "issues", id: ISS2, op: "create", after: issue2 }] }])
    const del2 = await send("lily", [{ clientRef: rIssDel, op: "delete", ent: "任務", label: ISS2, changes: [{ collection: "issues", id: ISS2, op: "delete" }] }])
    check("（成員建立再刪除自己的任務）", mk2.applied.length === 1 && del2.applied.length === 1, [mk2.rejected, del2.rejected])
    await send("owner", [{ clientRef: ref("prj-del"), op: "delete", ent: "專案", label: PRJ, changes: [{ collection: "projects", id: PRJ, op: "delete" }] }])
    const rUIss = ref("undo-iss-del")
    const uiss = await send("lily", [{ clientRef: rUIss, op: "create", ent: "任務", label: "復原：" + ISS2, undoOf: rIssDel, changes: [{ collection: "issues", id: ISS2, op: "create", after: issue2 }] }])
    check("U10 上層專案已刪，復原子任務：被拒、寫「請先還原上層」、任務沒有復活", rejected(uiss, rUIss)?.code === "undo_refused" && /請先還原上層/.test(rejected(uiss, rUIss)?.message || "") && !(await db.projectTask.findFirst({ where: { workbenchRef: ISS2 }, select: { id: true } })), uiss)

    /* H1（安全線）：⌘Z 復原刪除＝同代號重建，走「還原」的同一條規則 ----------- */
    const gH1 = goalId("H1"), rH1c = ref("h1-create"), rH1d = ref("h1-delete"), rUH1 = ref("h1-undo-delete")
    const goalAfter = { id: gH1, t: "復原測試 " + gH1, period: "2026 Q4", pct: 10 }
    await send("lily", [{ clientRef: rH1c, op: "create", ent: "目標", label: gH1, changes: [{ collection: "goals", id: gH1, op: "create", after: goalAfter }] }])
    const dH1 = await send("lily", [{ clientRef: rH1d, op: "delete", ent: "目標", label: gH1, changes: [{ collection: "goals", id: gH1, op: "delete" }] }])
    const uH1 = await send("lily", [{ clientRef: rUH1, op: "create", ent: "目標", label: "復原：" + gH1, undoOf: rH1d, changes: [{ collection: "goals", id: gH1, op: "create", after: goalAfter }] }])
    check("H1 成員 10 分鐘內復原自己的刪除（同代號重建）：照常成功", dH1.applied.includes(rH1d) && uH1.applied.includes(rUH1) && !!(await goalRow(gH1)), [dH1.rejected, uH1.rejected])
    // 同一列改成「負責人刪的」（不經命令管線、不留命令紀錄，所以復原的其他規則都會放行）：復原刪除仍被還原的規則擋下
    const gH2 = goalId("H2"), rH2c = ref("h2-create"), rH2d = ref("h2-delete"), rUH2 = ref("h2-undo-delete")
    const goal2 = { ...goalAfter, id: gH2, t: "復原測試 " + gH2 }
    await send("lily", [{ clientRef: rH2c, op: "create", ent: "目標", label: gH2, changes: [{ collection: "goals", id: gH2, op: "create", after: goal2 }] }])
    await send("lily", [{ clientRef: rH2d, op: "delete", ent: "目標", label: gH2, changes: [{ collection: "goals", id: gH2, op: "delete" }] }])
    // 第 46 輪起復原也比對列的 updated_at（管線外寫入 → 不能復原）。這裡要測的是「還原規則」那一道，
    // 所以用原始 SQL 只改刪除者、不推進 updated_at（Prisma 的 update 會推進），讓請求走到還原規則。
    await db.$executeRaw`UPDATE operating_goals SET deleted_by_id = ${owner.id}::uuid WHERE id = ${resolveWorkbenchRowId("goals", gH2)}::uuid AND deleted_at IS NOT NULL`
    const uH2 = await send("lily", [{ clientRef: rUH2, op: "create", ent: "目標", label: "復原：" + gH2, undoOf: rH2d, changes: [{ collection: "goals", id: gH2, op: "create", after: goal2 }] }])
    const h2Row = await db.operatingGoal.findFirst({ where: { id: resolveWorkbenchRowId("goals", gH2), deletedAt: { not: null } }, select: { deletedById: true } })
    check("H1 不能藉復原復活別人刪的列：被拒、那一列仍是刪除狀態", !uH2.applied.includes(rUH2) && rejected(uH2, rUH2)?.code === "forbidden" && /找不到可以還原/.test(rejected(uH2, rUH2)?.message ?? "") && h2Row?.deletedById === owner.id, [uH2.rejected, h2Row])

    /* U12 管線外改過同一列（第 46 輪：比對列的 updated_at） -------------- */
    // 命令管線以外的寫入（雲端檔案、專案頁、時間軸……）不留命令紀錄；這裡直接寫資料表模擬。
    const gO = goalId("U12-O"), rO = ref("U12-O")
    await send("owner", [createGoal(rO, gO)])
    await db.operatingGoal.update({ where: { id: resolveWorkbenchRowId("goals", gO) }, data: { progressPct: 66 } })
    const stO = await undoSvc.undoStatuses({ workspaceId, profileId: owner.id, clientRefs: [rO] })
    check("U12 管線外改過同一列：「剛剛做的事」寫不能復原與原因", stO[0]?.status === "changed_outside" && /別的地方/.test(stO[0]?.message || ""), stO)
    const rUO = ref("U12-undoO")
    const uO = await send("owner", [undoCreate(rUO, rO, gO)])
    check("U12 管線外改過同一列：送出復原被拒，管線外寫的值還在", rejected(uO, rUO)?.code === "undo_refused" && /別的地方/.test(rejected(uO, rUO)?.message || "") && (await goalRow(gO))?.progressPct === 66, uO)
    // 管線外改的是別一列：不影響這一筆
    const gQ12 = goalId("U12-Q"), rQ12 = ref("U12-Q")
    await send("owner", [createGoal(rQ12, gQ12)])
    await db.operatingGoal.updateMany({ where: { id: resolveWorkbenchRowId("goals", gO) }, data: { progressPct: 67 } })
    const stQ12 = await undoSvc.undoStatuses({ workspaceId, profileId: owner.id, clientRefs: [rQ12] })
    check("U12 管線外改的是別一列：仍可以復原", stQ12[0]?.status === "ok", stQ12)
    // 依序復原：較新的一筆（管線內）復原後再復原較早的：復原自己寫的 updated_at 由復原紀錄解釋，不算管線外
    const rQ12b = ref("U12-Q2")
    await send("owner", [updateGoal(rQ12b, gQ12, 42)])
    const rUQ12b = ref("U12-undoQ2"), rUQ12 = ref("U12-undoQ")
    const uQ12b = await send("owner", [{ ...updateGoal(rUQ12b, gQ12, 10), undoOf: rQ12b }])
    const uQ12 = await send("owner", [undoCreate(rUQ12, rQ12, gQ12)])
    check("U12 先復原較新的再復原較早的：兩筆都成功（復原本身寫的時間不算管線外）", uQ12b.applied.includes(rUQ12b) && uQ12.applied.includes(rUQ12) && !(await goalRow(gQ12)), [uQ12b.rejected, uQ12.rejected])
    // 軟刪除後管線外又動到那一列（例如排程補欄位）：復原刪除也要擋
    const gR = goalId("U12-R"), rR = ref("U12-R"), rRDel = ref("U12-R-del")
    await send("owner", [createGoal(rR, gR)])
    await send("owner", [{ clientRef: rRDel, op: "delete", ent: "目標", label: gR, changes: [{ collection: "goals", id: gR, op: "delete" }] }])
    await db.$executeRaw`UPDATE operating_goals SET updated_at = now() + interval '1 second' WHERE id = ${resolveWorkbenchRowId("goals", gR)}::uuid`
    const rURDel = ref("U12-undoRDel")
    const uRDel = await send("owner", [{ ...createGoal(rURDel, gR), undoOf: rRDel, op: "create", label: "復原：" + gR }])
    check("U12 已刪的列被管線外動過：復原刪除被拒、列沒有復活", rejected(uRDel, rURDel)?.code === "undo_refused" && !(await goalRow(gR)), uRDel)

    /* P1 個人設定變更紀錄 ---------------------------------------------- */
    const before = (await settingsSvc.loadOperatingSettings(owner, ownerSeat)).personalChanges.length
    await settingsSvc.updateOperatingSetting(owner, ownerSeat, "profile.displayName", "R25 宇星")
    await settingsSvc.updateOperatingSetting(owner, ownerSeat, "profile.displayName", "R25 宇星")
    await settingsSvc.updateOperatingSetting(owner, ownerSeat, "signal.done", "r25-x")
    await settingsSvc.updateOperatingSetting(lily, lilySeat, "journal.defaultSpace", "personal")
    const mine = await settingsSvc.loadOperatingSettings(owner, ownerSeat)
    const hers = await settingsSvc.loadOperatingSettings(lily, lilySeat)
    check("P1 改了顯示名稱：本人的變更紀錄多一筆（值沒變的第二次不記）", mine.personalChanges.length === before + 1 && mine.personalChanges[0]?.key === "profile.displayName" && mine.personalChanges[0]?.after === "R25 宇星", mine.personalChanges.slice(0, 2))
    check("P1 hidden 設定（已處理的訊號）不進變更紀錄", !mine.personalChanges.some((c) => c.key === "signal.done"))
    check("P1 成員只看到自己的變更紀錄，看不到負責人的", hers.personalChanges.every((c) => c.key !== "profile.displayName") && hers.personalChanges.some((c) => c.key === "journal.defaultSpace"), hers.personalChanges)
    check("P1 負責人也看不到成員的變更紀錄", !mine.personalChanges.some((c) => c.key === "journal.defaultSpace" && c.after === "personal"))
    let blocked = false
    try {
      await db.$executeRaw`UPDATE operating_personal_events SET label = 'x' WHERE profile_id = ${owner.id}::uuid`
    } catch {
      blocked = true
    }
    check("P1 變更紀錄不能改", blocked)
    blocked = false
    try {
      await db.$executeRaw`DELETE FROM operating_personal_events WHERE profile_id = ${owner.id}::uuid`
    } catch {
      blocked = true
    }
    check("P1 變更紀錄不能刪", blocked)

    /* P2 AI 每日備註 ----------------------------------------------------- */
    check("P2 成員拿到的組織設定沒有 ai.dailyNotes", !("ai.dailyNotes" in hers.org), Object.keys(hers.org))
    check("P2 成員的設定目錄也沒有這個開關", !settingsSvc.operatingSettingsCatalog(false).all.some((f) => f.key === "ai.dailyNotes"))
    check("P2 負責人拿得到", "ai.dailyNotes" in mine.org)
    let memberErr = ""
    try {
      await settingsSvc.updateOperatingSetting(lily, lilySeat, "ai.dailyNotes", false)
    } catch (error) {
      memberErr = (error as Error).name
    }
    check("P2 成員改 ai.dailyNotes：被拒", memberErr === "SettingsAuthorizationError", memberErr)
    await settingsSvc.updateOperatingSetting(owner, ownerSeat, "ai.dailyNotes", false)
    check("P2 負責人關掉：排程判斷不跑（伺服器端）", (await notesSvc.dailyNotesEnabled()) === false)
    await settingsSvc.updateOperatingSetting(owner, ownerSeat, "ai.dailyNotes", true)
    check("P2 打開回來：排程照跑", (await notesSvc.dailyNotesEnabled()) === true)

    /* U45 議題結案的 ⌘Z（第 45 輪）：重開要明確意圖；通過復原守門的復原算意圖，舊副本不算 ------------ */
    {
      const agId = `AG-R45U-${ts}`
      const agRow = (doneAt: number) => ({ id: agId, type: "agenda", subType: "agenda", title: "復原結案測試", titleAuto: false, author: "lily", day: "2026-12-07", space: "team", secs: [{ h: "說明", blocks: [] }, { h: "結論", blocks: [{ id: "c1", t: "p", text: "結論" }] }], agenda: { owner: "", due: "", bornDay: "2026-12-07", carried: [], doneAt, watcher: "", msgs: [], files: [], fileIds: [], issueId: "" } })
      const agCmd = (r: string, op: "create" | "update", doneAt: number, extra?: Partial<Cmd>): Cmd => ({ clientRef: r, op, ent: "議題物件", label: agId, changes: [{ collection: "docObjects", id: agId, op, after: agRow(doneAt) }], ...extra })
      const agDone = async () => Number((((await db.operatingDocObject.findUnique({ where: { id: resolveWorkbenchRowId("docObjects", agId) }, select: { payload: true } }))?.payload ?? {}) as { agenda?: { doneAt?: number } }).agenda?.doneAt ?? 0)
      try {
        const rMk = ref("u45-mk"), rClose = ref("u45-close"), rStale = ref("u45-stale")
        await send("lily", [agCmd(rMk, "create", 0)])
        await send("lily", [agCmd(rClose, "update", 1764902000000)])
        await send("lily", [agCmd(rStale, "update", 0)])
        check("U45 建立者的舊副本（doneAt 0、沒有重開標記、不是復原）不算重開", (await agDone()) === 1764902000000)
        const rOpen = ref("u45-open"), rClose3 = ref("u45-close3"), und3Ref = ref("u45-undo3")
        const marked = { ...agRow(0), agenda: { ...agRow(0).agenda, reopenOf: await agDone(), reopenedAt: Date.now() } }
        await send("lily", [{ ...agCmd(rOpen, "update", 0), changes: [{ collection: "docObjects", id: agId, op: "update", after: marked }] }])
        check("U45 建立者按重開（帶標記）→ 重開", (await agDone()) === 0)
        await send("lily", [agCmd(rClose3, "update", 1764902200000)])
        const und3 = await send("lily", [agCmd(und3Ref, "update", 0, { undoOf: rClose3 })])
        check("U45 結案後 ⌘Z（通過復原守門）→ 議題重開，跟畫面一致", !rejected(und3, und3Ref) && (await agDone()) === 0, rejected(und3, und3Ref) ?? null)
        // 負責人結案別人（lily）的議題會寫結案通知；負責人 ⌘Z 復原 → 議題重開、通知一起拿掉
        const rOwnClose = ref("u45-ownclose"), rOwnUndo = ref("u45-ownundo")
        await send("owner", [agCmd(rOwnClose, "update", 1764902300000)])
        const noticeNow = async () => ((((await db.operatingDocObject.findUnique({ where: { id: resolveWorkbenchRowId("docObjects", agId) }, select: { payload: true } }))?.payload ?? {}) as { agenda?: { closedNotice?: unknown } }).agenda?.closedNotice ?? null)
        const hadNotice = !!(await noticeNow())
        const ownUndo = await send("owner", [{ ...agCmd(rOwnUndo, "update", 0, { undoOf: rOwnClose }), changes: [{ collection: "docObjects", id: agId, op: "update", after: { ...agRow(0), agenda: { ...agRow(0).agenda, verdict: { act: "close", to: "lily", by: "yz", at: 1764902300000, seenAt: 0 } } } }] }])
        const verdictNow = ((((await db.operatingDocObject.findUnique({ where: { id: resolveWorkbenchRowId("docObjects", agId) }, select: { payload: true } }))?.payload ?? {}) as { agenda?: { verdict?: unknown } }).agenda?.verdict ?? null)
        check("U45 負責人結案別人的議題後 ⌘Z：議題重開、結案通知拿掉（建立者不再看到）", hadNotice && !rejected(ownUndo, rOwnUndo) && (await agDone()) === 0 && (await noticeNow()) === null, { hadNotice, rej: rejected(ownUndo, rOwnUndo) ?? null })
        check("U45 ⌘Z 復原結案時，送回來的 verdict（act:close）也一起清掉", verdictNow === null, verdictNow)
      } finally {
        await db.operatingDocObject.deleteMany({ where: { id: resolveWorkbenchRowId("docObjects", agId) } }).catch(() => {})
      }
    }

    /* P3 登入落點舊值對照 ------------------------------------------------ */
    const land = await settingsSvc.updateOperatingSetting(owner, ownerSeat, "ui.landingWorkbench", "commit")
    check("P3 送舊值 commit：存成新結構的 project", land.basic["ui.landingWorkbench"] === "project", land.basic)
    await db.userSetting.update({ where: { profileId_scope_key: { profileId: owner.id, scope: "BASIC", key: "ui.landingWorkbench" } }, data: { value: "desk" } })
    const legacy = await settingsSvc.loadOperatingSettings(owner, ownerSeat)
    check("P3 帳號裡存的是舊值 desk：讀出來是營運", legacy.basic["ui.landingWorkbench"] === "operating", legacy.basic)
  } finally {
    if (workspaceId) {
      await db.operatingGoal.deleteMany({ where: { workspaceId, id: { in: goals.map((g) => resolveWorkbenchRowId("goals", g)) } } }).catch(() => {})
      await db.operatingCommandLog.deleteMany({ where: { workspaceId, clientRefHash: { in: refs.map((r) => undoSvc.clientRefHash(r)) } } }).catch(() => {})
    }
    await db.userSetting.deleteMany({ where: { profileId: { in: [owner.id, lily.id] } } }).catch(() => {})
    if (savedOrg) await db.organizationSetting.update({ where: { orgKey_key: { orgKey: settingsSvc.DEFAULT_ORG_KEY, key: "ai.dailyNotes" } }, data: { value: savedOrg.value as never } }).catch(() => {})
    await db.$disconnect()
  }

  console.log(`${failed ? "FAIL" : "PASS"}  undo roundtrip: ${checks - failed}/${checks}`)
  process.exit(failed ? 1 : 0)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
