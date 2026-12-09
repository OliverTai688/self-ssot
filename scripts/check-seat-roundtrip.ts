/**
 * 席位表的資料庫實測（PLN-077 第 32 輪 · Owner #30、#46）。由 ops:roundtrip 接在 check-operating-roundtrip 之後跑。
 *
 *   (a) 表為空：第一次讀取把 YUANZHAN_SEATS／PERSONAL_OS_TEAM_PROFILES 一次性寫進表（可重入、同時兩個請求也只寫一次），
 *       之後每個 email 的席位與登入白名單結果都跟只讀環境變數時一樣。
 *   (b) 停用的人下一次請求就解析不到席位、也不在登入白名單上；恢復後回來。
 *   (c) 成員、共用帳號、沒有席位的人呼叫管理 service 一律被拒，而且不寫任何東西。
 *   (d) 不能新增第二位負責人（role／actor／canSwitchActor 都擋）、不能動負責人席位；兩個人不能共用成員席位。
 *   (e) 每一筆變更（含 bootstrap）都有一筆稽核事件；被拒的操作沒有。
 *   另：最近登入 10 分鐘節流；首次登入建立 Profile，角色依席位（成員＝PARTNER）。
 *
 * 只對可拋棄的本機資料庫跑（與 check-operating-roundtrip 同一組護欄）。原本表裡的列先存起來，最後放回去。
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
    console.error("seat roundtrip refused to run:\n  - " + reasons.join("\n  - "))
    process.exit(1)
  }
  return url as string
}

const url = target()
process.env.DATABASE_URL = url
process.env.DIRECT_URL = url
delete process.env.DIRECT_DATABASE_URL

const OWNER = "seat-owner@r32.test"
const LILY = "seat-lily@r32.test"
const TEAM = "seat-team@r32.test"
const CLIENT = "seat-client@r32.test"
const NEWBIE = "seat-new@r32.test"
const STRANGER = "seat-stranger@r32.test"
process.env.YUANZHAN_SEATS = `${OWNER}:yz,${LILY}:lily,${TEAM}:yz:switch`
process.env.PERSONAL_OS_TEAM_PROFILES = `${OWNER}:OWNER:Owner,${LILY}:PARTNER:Lily,${CLIENT}:CLIENT:Client`

let checks = 0
let failed = 0
function check(name: string, ok: unknown, detail?: unknown) {
  checks += 1
  if (!ok) {
    failed += 1
    console.error(`FAIL  ${name}${detail === undefined ? "" : " — " + JSON.stringify(detail)}`)
  }
}

async function rejects(name: string, fn: () => Promise<unknown>, code: string) {
  try {
    await fn()
    check(`${name}（應該被拒）`, false, "沒有被拒")
  } catch (error) {
    const got = (error as { code?: string }).code
    check(name, code === "" || got === code, { expected: code, got, message: (error as Error).message })
  }
}

async function main() {
  const { db } = await import("../src/lib/db")
  const actor = await import("../src/lib/auth/yuanzhan-actor")
  const seats = await import("../src/lib/services/yuanzhan-seat.service")
  const { ensureGoogleAllowlistedProfile } = await import("../src/lib/services/auth.service")

  const started = new Date(Date.now() - 1000)
  const saved = await db.operatingSeat.findMany()
  const emails = [OWNER, LILY, TEAM, CLIENT, NEWBIE, STRANGER]

  // 只讀環境變數時每個 email 的結果（腳本外沒有 NEXT_RUNTIME、沒有快取 → 走環境變數）。
  actor.clearYuanzhanSeatSnapshot()
  delete process.env.NEXT_RUNTIME
  const envSeat = new Map(emails.map((email) => [email, actor.resolveYuanzhanSeat(email)]))
  const { findTeamProfileEntry } = await import("../src/lib/auth/team-profiles")
  const envLogin = new Map(emails.map((email) => [email, Boolean(findTeamProfileEntry(email))]))

  // 之後模擬 Next 伺服器：沒有快取就沒有席位。
  process.env.NEXT_RUNTIME = "nodejs"

  try {
    await db.operatingSeat.deleteMany({})
    await db.profile.deleteMany({ where: { email: { in: emails } } })

    /* (g) 只有正式部署或本機拋棄式庫才從環境變數寫進空表 ------------------- */
    const FLAG = seats.SEAT_LOCAL_BOOTSTRAP_FLAG
    delete process.env[FLAG]
    delete process.env.VERCEL_ENV
    await seats.loadYuanzhanSeatSnapshot()
    check("(g) 沒有旗標、也不是正式部署：表為空也不寫", (await db.operatingSeat.count()) === 0)
    check("(g) 不寫時席位沿用環境變數", actor.resolveYuanzhanSeat(OWNER)?.role === "owner" && actor.resolveYuanzhanSeat(LILY)?.actor === "lily")
    check("(g) 不寫時登入白名單沿用環境變數", (await seats.findLoginAllowlistEntry(OWNER)).ok && !(await seats.findLoginAllowlistEntry(TEAM)).ok)
    await rejects("(g) 表還沒建立時不能從畫面改（改了表，環境變數裡其他人就進不來）", () => seats.addMemberSeat({ id: "00000000-0000-4000-8000-0000000000aa", email: OWNER }, { email: NEWBIE, displayName: "新人" }), "table_not_ready")
    const realUrl = process.env.DATABASE_URL
    process.env[FLAG] = "1"
    process.env.DATABASE_URL = "postgresql://user@db.remote-supabase.example:5432/postgres"
    check("(g) 有旗標但資料庫不是本機：不准寫", !seats.seatBootstrapAllowed())
    process.env.DATABASE_URL = realUrl
    check("(g) 有旗標而且是本機資料庫：准寫", seats.seatBootstrapAllowed())
    const teamEnv = process.env.PERSONAL_OS_TEAM_PROFILES
    delete process.env.PERSONAL_OS_TEAM_PROFILES
    await seats.loadYuanzhanSeatSnapshot()
    check("(g) PERSONAL_OS_TEAM_PROFILES 沒設：不寫（免得寫出全部不能登入的列）", (await db.operatingSeat.count()) === 0)
    process.env.PERSONAL_OS_TEAM_PROFILES = teamEnv
    delete process.env[FLAG]
    process.env.VERCEL_ENV = "production"
    check("(g) 正式部署（VERCEL_ENV=production）准寫", seats.seatBootstrapAllowed())
    process.env.VERCEL_ENV = "preview"
    check("(g) Preview 不准寫（跟正式站共用資料庫）", !seats.seatBootstrapAllowed())
    delete process.env.VERCEL_ENV
    process.env[FLAG] = "1"

    /* (a) bootstrap ------------------------------------------------ */
    actor.clearYuanzhanSeatSnapshot()
    check("(a) 伺服器裡還沒讀表：當作沒有席位", actor.resolveYuanzhanSeat(OWNER) === null)
    await Promise.all([seats.loadYuanzhanSeatSnapshot(), seats.loadYuanzhanSeatSnapshot()])
    const rows = await db.operatingSeat.findMany({ orderBy: { position: "asc" } })
    check("(a) 同時兩個請求也只寫一次：4 列", rows.length === 4, rows.map((r) => r.email))
    check("(a) bootstrap 的列標 source=env_bootstrap", rows.every((r) => r.source === "env_bootstrap"))
    await seats.loadYuanzhanSeatSnapshot()
    check("(a) 再讀一次不重寫", (await db.operatingSeat.count()) === 4)
    for (const email of emails) {
      const fromTable = actor.resolveYuanzhanSeat(email)
      // assert-change: 第 26l 輪 表上的席位多帶顯示名稱（name），環境變數沒有；其餘欄位仍逐字比對
      // 第 26l 輪：表上的席位多帶顯示名稱（name），環境變數沒有；其餘（工作台身分、角色、共用帳號、可見範圍）要一致
      const noName = (seat: unknown) => { if (!seat) return seat; const { name: _name, ...rest } = seat as Record<string, unknown>; return rest }
      check(`(a) 席位一致：${email}`, JSON.stringify(noName(fromTable)) === JSON.stringify(noName(envSeat.get(email))), { table: fromTable, env: envSeat.get(email) })
      const login = await seats.findLoginAllowlistEntry(email)
      check(`(a) 登入白名單一致：${email}`, login.ok === envLogin.get(email), { table: login, env: envLogin.get(email) })
    }
    const bootEvents = await db.operatingOrgEvent.count({ where: { action: "org.seat.bootstrapped", occurredAt: { gte: started } } })
    check("(a)(e) bootstrap 寫了一筆（只有一筆）稽核事件", bootEvents === 1, bootEvents)

    const profile = async (email: string, role: "OWNER" | "PARTNER") =>
      db.profile.upsert({ where: { email }, create: { email, role }, update: {}, select: { id: true, email: true } })
    const owner = await profile(OWNER, "OWNER")
    const lily = await profile(LILY, "PARTNER")
    const team = await profile(TEAM, "OWNER")
    const stranger = { id: "00000000-0000-4000-8000-0000000000ff", email: STRANGER }
    const ownerRow = rows.find((r) => r.email === OWNER)!
    const lilyRow = rows.find((r) => r.email === LILY)!
    const teamRow = rows.find((r) => r.email === TEAM)!

    const eventsNow = () => db.operatingOrgEvent.count({ where: { occurredAt: { gte: started } } })
    const seatSnapshot = async () => JSON.stringify(await db.operatingSeat.findMany({ orderBy: { email: "asc" }, select: { email: true, status: true, actor: true } }))

    /* (c) 非負責人被拒 ---------------------------------------------- */
    const beforeDenied = { events: await eventsNow(), seats: await seatSnapshot() }
    await rejects("(c) 成員不能新增", () => seats.addMemberSeat(lily, { email: NEWBIE, displayName: "新人" }), "not_owner")
    await rejects("(c) 成員不能停用別人", () => seats.setSeatStatus(lily, { seatId: teamRow.id, status: "DISABLED", confirmShared: true }), "not_owner")
    await rejects("(c) 成員不能停用自己以外的負責人", () => seats.setSeatStatus(lily, { seatId: ownerRow.id, status: "DISABLED" }), "not_owner")
    await rejects("(c) 共用帳號不能管席位", () => seats.addMemberSeat(team, { email: NEWBIE, displayName: "新人" }), "not_owner")
    await rejects("(c) 沒有席位的人不能管席位", () => seats.setSeatStatus(stranger, { seatId: lilyRow.id, status: "DISABLED" }), "not_owner")
    check("(c) 列出席位只給負責人席位", (await seats.canManageSeats(owner)) && !(await seats.canManageSeats(lily)) && !(await seats.canManageSeats(team)))

    /* (d) 負責人一位、負責人席位鎖住 ------------------------------------ */
    await rejects("(d) 不能新增負責人（role）", () => seats.addMemberSeat(owner, { email: NEWBIE, displayName: "新人", role: "owner" }), "member_only")
    await rejects("(d) 不能新增負責人（actor=yz）", () => seats.addMemberSeat(owner, { email: NEWBIE, displayName: "新人", actor: "yz" }), "member_only")
    await rejects("(d) 不能新增共用帳號", () => seats.addMemberSeat(owner, { email: NEWBIE, displayName: "新人", canSwitchActor: true }), "member_only")
    await rejects("(d) 負責人席位不能停用", () => seats.setSeatStatus(owner, { seatId: ownerRow.id, status: "DISABLED" }), "owner_seat_locked")
    await rejects("(d) email 格式不對被拒", () => seats.addMemberSeat(owner, { email: "not-an-email", displayName: "x" }), "invalid_input")
    await rejects("(d) 已在名單上的 email 被拒", () => seats.addMemberSeat(owner, { email: CLIENT, displayName: "x" }), "duplicate_email")
    await rejects("(d) 共用帳號停用沒有二次確認被拒", () => seats.setSeatStatus(owner, { seatId: teamRow.id, status: "DISABLED" }), "confirm_shared_required")
    const afterDenied = { events: await eventsNow(), seats: await seatSnapshot() }
    check("(c)(d)(e) 被拒的操作沒有改表、也沒有寫稽核", JSON.stringify(beforeDenied) === JSON.stringify(afterDenied), { beforeDenied, afterDenied })

    /* (b) 停用後下一次請求失去存取 ------------------------------------- */
    await seats.refreshYuanzhanSeatsForRequest(lily)
    check("(b) 停用前 Lily 有成員席位", actor.resolveYuanzhanSeat(LILY)?.actor === "lily")
    // 請求 A 在停用前開始讀表（領號、拿到停用前的名單），停用之後才寫回。
    const ticketA = actor.beginYuanzhanSeatLoad()
    const beforeDisable = actor.getYuanzhanSeats()
    await seats.setSeatStatus(owner, { seatId: lilyRow.id, status: "DISABLED" })
    check("(b) 停用成功後立刻重讀：同一行程不用等下一次請求", actor.resolveYuanzhanSeat(LILY) === null)
    await seats.refreshYuanzhanSeatsForRequest(lily)
    check("(b) 停用後下一次請求：Lily 解析不到席位", actor.resolveYuanzhanSeat(LILY) === null)
    actor.setYuanzhanSeatSnapshot(beforeDisable, "table", ticketA)
    check("(b) 較早開始的讀取較晚寫回，蓋不掉停用後的名單", actor.resolveYuanzhanSeat(LILY) === null)

    // 停用的人整個 Personal OS 都不再認得：/work 的讀寫只比 ownerId，靠這裡擋。
    process.env.PERSONAL_OS_AUTH_MODE = "mock"
    process.env.PERSONAL_OS_DEV_USER_EMAIL = LILY
    const { resolveCurrentUser, requireUser } = await import("../src/lib/services/auth.service")
    const work = await import("../src/app/actions/work")
    const lilyProject = await db.project.create({ data: { ownerId: lily.id, name: "R32 Lily 帶的專案" }, select: { id: true } })
    const disabledAuth = await resolveCurrentUser()
    check("(b) 停用後 resolveCurrentUser：user=null、status=seat_disabled", disabledAuth.user === null && disabledAuth.status === "seat_disabled", { status: disabledAuth.status })
    check("(b) 停用後 requireUser 拒絕", await requireUser().then(() => false, () => true))
    check("(b) 停用後 /work 清單讀不到", await work.getProjects().then(() => false, () => true))
    const lilyDetail = await work.getProjectById(lilyProject.id).then((r) => r, () => null)
    check("(b) 停用後 /work/<id> 讀不到自己帶的專案", !lilyDetail || !(lilyDetail as { project?: unknown }).project, lilyDetail)
    const lilyRename = await work.updateProject({ id: lilyProject.id, name: "被停用的人改名" } as never)
    const lilyDelete = await work.deleteProject(lilyProject.id)
    const lilyProjectAfter = await db.project.findUnique({ where: { id: lilyProject.id }, select: { name: true } })
    check("(b) 停用後 /work 改名、刪除都被拒，專案原封不動", !lilyRename.success && !lilyDelete.success && lilyProjectAfter?.name === "R32 Lily 帶的專案", { lilyRename, lilyDelete, lilyProjectAfter })
    process.env.PERSONAL_OS_DEV_USER_EMAIL = OWNER
    const ownerAuth = await resolveCurrentUser()
    check("(b) 負責人不受影響", ownerAuth.user?.email === OWNER && ownerAuth.status === "authenticated", { status: ownerAuth.status })
    check("(b) 停用後：Lily 不在登入白名單", (await seats.findLoginAllowlistEntry(LILY)).ok === false)
    check("(b) 停用後：Google 登入被拒", (await ensureGoogleAllowlistedProfile(LILY)).ok === false)
    check("(b) 停用不刪資料：列還在、Profile 還在", (await db.operatingSeat.findUnique({ where: { id: lilyRow.id } }))?.status === "DISABLED" && Boolean(await db.profile.findUnique({ where: { email: LILY } })))

    /* 新增成員、首次登入建 Profile ---------------------------------------- */
    const added = await seats.addMemberSeat(owner, { email: " Seat-New@R32.test ", displayName: "新人" })
    check("(d) 新增的是成員、email 正規化", added.role === "member" && added.actor === "lily" && added.email === NEWBIE && !added.locked, added)
    // 第 26l 輪（Owner #90）：舊的 'lily' 身分還屬於（已停用的）Lily，新成員拿自己的工作台身分、看不到 Lily 的東西
    check("(d) 新成員有自己的工作台身分（不是 Lily 的 'lily'）", added.key === actor.derivedMemberKey(added.id!) && added.key !== "lily", added)
    await seats.refreshYuanzhanSeatsForRequest({ email: NEWBIE })
    // assert-change: 第 26l 輪 新成員的工作台身分是自己的代號（不是 'lily'），改驗角色＋自己的代號
    check("新成員下一次請求就有成員席位", actor.resolveYuanzhanSeat(NEWBIE)?.role === "member" && actor.resolveYuanzhanSeat(NEWBIE)?.actor === added.key)
    check("新成員首次登入前沒有 Profile", !(await db.profile.findUnique({ where: { email: NEWBIE } })))
    const login = await ensureGoogleAllowlistedProfile(NEWBIE, null)
    const created = await db.profile.findUnique({ where: { email: NEWBIE }, select: { role: true, fullName: true } })
    check("首次登入建立 Profile，角色依席位（成員＝PARTNER）、名字是顯示名", login.ok && created?.role === "PARTNER" && created?.fullName === "新人", { login, created })
    // 第 26l 輪（Owner #90）：可以同時有兩位有效成員，各自的工作台身分不同
    await seats.setSeatStatus(owner, { seatId: lilyRow.id, status: "ACTIVE" })
    check("(d) 新成員有效時也能恢復舊的 Lily：兩位同時有效、身分各自不同", actor.resolveYuanzhanSeat(LILY)?.actor === "lily" && actor.resolveYuanzhanSeat(NEWBIE)?.actor === added.key)
    await seats.setSeatStatus(owner, { seatId: lilyRow.id, status: "DISABLED" })

    /* 共用帳號兩次確認 ---------------------------------------------------- */
    await seats.setSeatStatus(owner, { seatId: teamRow.id, status: "DISABLED", confirmShared: true })
    await seats.refreshYuanzhanSeatsForRequest(team)
    check("(b) 共用帳號停用後下一次請求解析不到席位", actor.resolveYuanzhanSeat(TEAM) === null)
    await seats.setSeatStatus(owner, { seatId: teamRow.id, status: "ACTIVE", confirmShared: true })
    await seats.refreshYuanzhanSeatsForRequest(team)
    check("恢復共用帳號後回來", actor.resolveYuanzhanSeat(TEAM)?.canSwitchActor === true)
    check("負責人一直都在", actor.resolveYuanzhanSeat(OWNER)?.role === "owner")

    /* 恢復 Lily（第 26l 輪起不必先停用新成員；這裡照舊停用，驗證停用／恢復的往返），Lily 下一次請求就回來 */
    await seats.setSeatStatus(owner, { seatId: added.id!, status: "DISABLED" })
    await seats.setSeatStatus(owner, { seatId: lilyRow.id, status: "ACTIVE" })
    process.env.PERSONAL_OS_DEV_USER_EMAIL = LILY
    const restoredAuth = await resolveCurrentUser()
    check("恢復後 Lily 又認得、席位回來", restoredAuth.user?.email === LILY && actor.resolveYuanzhanSeat(LILY)?.actor === "lily", { status: restoredAuth.status })
    check("恢復後 /work 讀得到自己帶的專案", await work.getProjects().then((list) => list.some((p) => p.id === lilyProject.id), () => false))
    // 腳本外沒有 Next 的 revalidatePath 環境，動作回傳會是失敗；看資料庫有沒有真的改到。
    await work.updateProject({ id: lilyProject.id, name: "R32 Lily 改名成功" } as never)
    const renamed = await db.project.findUnique({ where: { id: lilyProject.id }, select: { name: true } })
    check("恢復後同一個改名動作寫得進去（證明停用時被拒是因為身分、不是參數）", renamed?.name === "R32 Lily 改名成功", renamed)
    process.env.PERSONAL_OS_DEV_USER_EMAIL = OWNER
    await seats.setSeatStatus(owner, { seatId: lilyRow.id, status: "DISABLED" })
    await seats.setSeatStatus(owner, { seatId: added.id!, status: "ACTIVE" })

    /* 最近登入節流 -------------------------------------------------------- */
    const seen1 = (await db.operatingSeat.findUnique({ where: { id: added.id! } }))?.lastSeenAt
    await seats.refreshYuanzhanSeatsForRequest({ email: NEWBIE })
    const seen2 = (await db.operatingSeat.findUnique({ where: { id: added.id! } }))?.lastSeenAt
    check("最近登入有記下", Boolean(seen1))
    check("10 分鐘內同一人不重寫", seen1?.getTime() === seen2?.getTime(), { seen1, seen2 })
    await db.operatingSeat.update({ where: { id: added.id! }, data: { lastSeenAt: new Date(Date.now() - 11 * 60 * 1000) } })
    await seats.refreshYuanzhanSeatsForRequest({ email: NEWBIE })
    const seen3 = (await db.operatingSeat.findUnique({ where: { id: added.id! } }))?.lastSeenAt
    check("超過 10 分鐘才再寫一次", Boolean(seen3 && Date.now() - seen3.getTime() < 60 * 1000), seen3)

    /* (e) 稽核 ------------------------------------------------------------ */
    const events = await db.operatingOrgEvent.findMany({ where: { targetType: "seat", occurredAt: { gte: started } }, orderBy: { occurredAt: "asc" } })
    const actions = events.map((e) => e.action)
    // assert-change: 第 26l 輪 多了「兩位同時有效（恢復 Lily）再停用」兩筆稽核，序列照實補上
    check(
      "(e) 每一筆變更一筆稽核：bootstrap、停用 Lily、新增成員、（26l）兩位同時有效再停用 Lily、停用／恢復共用帳號、換回 Lily 再換回新成員",
      JSON.stringify(actions) === JSON.stringify(["org.seat.bootstrapped", "org.seat.disabled", "org.seat.added", "org.seat.restored", "org.seat.disabled", "org.seat.disabled", "org.seat.restored", "org.seat.disabled", "org.seat.restored", "org.seat.disabled", "org.seat.restored"]),
      actions,
    )
    check("(e) 人做的變更記下是誰（負責人 Profile）", events.filter((e) => e.action !== "org.seat.bootstrapped").every((e) => e.actorProfileId === owner.id && e.actorType === "profile"))
    check("(e) 稽核記下前後狀態", events.some((e) => e.action === "org.seat.disabled" && JSON.stringify(e.before) === '{"status":"ACTIVE"}' && JSON.stringify(e.after) === '{"status":"DISABLED"}'))
    let tampered = false
    try {
      await db.operatingOrgEvent.deleteMany({ where: { id: events[0].id } })
      tampered = true
    } catch {
      tampered = false
    }
    check("(e) 稽核紀錄刪不掉（資料庫擋）", !tampered && (await db.operatingOrgEvent.count({ where: { id: events[0].id } })) === 1)
    let edited = false
    try {
      await db.operatingOrgEvent.update({ where: { id: events[0].id }, data: { action: "org.seat.forged" } })
      edited = true
    } catch {
      edited = false
    }
    check("(e) 稽核紀錄改不了（資料庫擋）", !edited)
    const truncated = await db.$executeRawUnsafe('TRUNCATE "operating_org_events"').then(() => true, () => false)
    check("(e) 稽核紀錄 TRUNCATE 不掉（資料庫擋）", !truncated && (await db.operatingOrgEvent.count({ where: { id: events[0].id } })) === 1)
    check("(e) bootstrap 事件不把說明塞進 email 欄位", events[0].actorEmail === null && events[0].targetLabel === null)
    const listed = await seats.listOrgChanges(20)
    check("(e) 成員與席位頁讀得到最近變更", listed.length >= 5 && listed[0].action === "org.seat.restored", listed.slice(0, 2))
    check("(e) bootstrap 那筆讀出來只有筆數，不帶同事名單", JSON.stringify(listed.find((c) => c.action === "org.seat.bootstrapped")?.after) === '{"count":4}')

    /* (f) 組織設定也進「誰改過」；非負責人讀不到 ---------------------------- */
    const settings = await import("../src/lib/services/operating-settings.service")
    const ownerSeat = actor.resolveYuanzhanSeat(OWNER)
    const teamSeat = actor.resolveYuanzhanSeat(TEAM)
    const eventsBefore = await db.operatingOrgEvent.count()
    await settings.updateOperatingSetting({ id: owner.id, email: OWNER, role: "OWNER" }, ownerSeat, "org.memberSeesOwnerCapacity", false)
    const settingEvent = await db.operatingOrgEvent.findFirst({ where: { targetType: "setting", targetRef: "org.memberSeesOwnerCapacity" }, orderBy: { occurredAt: "desc" } })
    check("(f) 改組織設定寫一筆：誰、哪個設定、舊→新", settingEvent?.action === "org.setting.changed" && settingEvent.actorEmail === OWNER && JSON.stringify(settingEvent.before) === '{"value":true}' && JSON.stringify(settingEvent.after) === '{"value":false}', settingEvent)
    await settings.updateOperatingSetting({ id: owner.id, email: OWNER, role: "OWNER" }, ownerSeat, "org.memberSeesOwnerCapacity", false)
    check("(f) 值沒變不記", (await db.operatingOrgEvent.count()) === eventsBefore + 1)
    const lilySeatNow = actor.resolveYuanzhanSeat(NEWBIE)
    await rejects("(f) 成員不能改組織設定", () => settings.updateOperatingSetting({ id: "00000000-0000-4000-8000-0000000000bb", email: NEWBIE, role: "PARTNER" }, lilySeatNow, "org.displayName", "被成員改"), "")
    check("(f) 成員改組織設定被拒時不記", (await db.operatingOrgEvent.count()) === eventsBefore + 1)
    const ownerSnap = await settings.loadOperatingSettings({ id: owner.id, email: OWNER, role: "OWNER" }, ownerSeat)
    check("(f) 負責人讀得到「誰改過」（含組織設定）", Boolean(ownerSnap.orgChanges?.some((c) => c.targetType === "setting" && c.ref === "org.memberSeesOwnerCapacity")))
    const memberSnap = await settings.loadOperatingSettings({ id: "00000000-0000-4000-8000-0000000000bb", email: NEWBIE, role: "PARTNER" }, lilySeatNow)
    check("(f) 成員讀不到「誰改過」與席位名單", memberSnap.orgChanges === null && memberSnap.seats === null)
    const teamSnap = await settings.loadOperatingSettings({ id: team.id, email: TEAM, role: "OWNER" }, teamSeat)
    check("(f) 共用帳號也讀不到「誰改過」與席位名單（跟席位 API 同一條規則）", teamSnap.orgChanges === null && teamSnap.seats === null && teamSnap.seatsEditable === false)
    const capRow = memberSnap.visibility.find((r) => r.key === "ownerCapacity")
    check("(f) 可見性規則依目前組織設定算：關掉後成員看不到負責人的週配置", capRow?.you === false && !("member" in (capRow ?? {})), capRow)
    check("(f) 成員只拿到自己的版本（沒有「成員看不看得到」欄）", memberSnap.visibility.length === 8 && memberSnap.visibility.every((r) => r.member === undefined))
    check("(f) 負責人版多一欄：成員看不看得到", ownerSnap.visibility.find((r) => r.key === "ownerCapacity")?.member?.sees === false && ownerSnap.visibility.find((r) => r.key === "cash")?.member?.sees === false)
    await settings.updateOperatingSetting({ id: owner.id, email: OWNER, role: "OWNER" }, ownerSeat, "org.memberSeesOwnerCapacity", true)

    /* (k) Admin「工作台資料來源」：負責人看得到四項，成員看不到 ------------- */
    const report = await import("../src/lib/services/operating-data-source-report.service")
    const ownerReport = await report.loadOperatingDataSourceReport({ id: owner.id, email: OWNER, role: "OWNER" })
    check("(k) 負責人看得到資料模式、fixture 版本、文件份數、專案／工作／帳本筆數、真假資料", Boolean(ownerReport && ownerReport.mode && ownerReport.fixtureVersion && [ownerReport.docs, ownerReport.projects, ownerReport.issues, ownerReport.txns].every((n) => typeof n === "number") && typeof ownerReport.synthetic === "boolean"), ownerReport)
    check("(k) 成員看不到（伺服器回 null）", (await report.loadOperatingDataSourceReport({ id: "00000000-0000-4000-8000-0000000000bb", email: NEWBIE, role: "PARTNER" })) === null)
    // 第 46 輪：只認負責人席位，拿掉 Profile 角色 OWNER 的旁路
    check("(k) 成員席位＋Profile 角色 OWNER：仍看不到", (await report.loadOperatingDataSourceReport({ id: "00000000-0000-4000-8000-0000000000bb", email: NEWBIE, role: "OWNER" })) === null)
    check("(k) 沒有席位、Profile 角色 OWNER：看不到", (await report.loadOperatingDataSourceReport({ id: "00000000-0000-4000-8000-0000000000cc", email: "no-seat-owner@r46.test", role: "OWNER" })) === null)
    check("(k) 共用帳號（負責人席位）看得到", Boolean(await report.loadOperatingDataSourceReport({ id: team.id, email: TEAM, role: "OWNER" })))

    /* (l) schema 漂移（欄位不存在，P2022）不算缺表：收緊，不退回環境變數 --------- */
    await db.$executeRawUnsafe('ALTER TABLE "operating_seats" RENAME COLUMN "last_seen_at" TO "last_seen_at_drift"')
    try {
      await seats.loadYuanzhanSeatSnapshot()
      check("(l) 欄位漂移：席位解析不到（不退回環境變數）", actor.resolveYuanzhanSeat(OWNER) === null && actor.resolveYuanzhanSeat(LILY) === null)
      check("(l) 欄位漂移：登入白名單回讀取失敗", (await seats.findLoginAllowlistEntry(OWNER)).ok === false)
      check("(l) 欄位漂移：不會把人當成停用登出", (await seats.refreshYuanzhanSeatsForRequest(owner)).disabled === false)
      // 第 46 輪：讀表失敗（非缺表）期間只有負責人保持登入；停用的人、成員、共用帳號一律先擋下。
      check("(l) 欄位漂移：負責人的請求不標讀取失敗", (await seats.refreshYuanzhanSeatsForRequest(owner)).checkFailed === false)
      check("(l) 欄位漂移：成員的請求標讀取失敗", (await seats.refreshYuanzhanSeatsForRequest({ email: NEWBIE })).checkFailed === true)
      process.env.PERSONAL_OS_DEV_USER_EMAIL = LILY
      const driftLily = await resolveCurrentUser()
      check("(l) 欄位漂移：已停用的 Lily 拿不回登入（user=null、seat_check_failed）", driftLily.user === null && driftLily.status === "seat_check_failed", { status: driftLily.status })
      check("(l) 欄位漂移：已停用的 Lily 用 /work 讀不到自己帶的專案", await work.getProjects().then(() => false, () => true))
      const driftRename = await work.updateProject({ id: lilyProject.id, name: "漂移期間改名" } as never)
      check("(l) 欄位漂移：已停用的 Lily 改不了 /work 的專案", !driftRename.success && (await db.project.findUnique({ where: { id: lilyProject.id }, select: { name: true } }))?.name !== "漂移期間改名", driftRename)
      process.env.PERSONAL_OS_DEV_USER_EMAIL = NEWBIE
      const driftNew = await resolveCurrentUser()
      check("(l) 欄位漂移：在用的成員也先擋下（只有負責人保持登入）", driftNew.user === null && driftNew.status === "seat_check_failed", { status: driftNew.status })
      process.env.PERSONAL_OS_DEV_USER_EMAIL = TEAM
      const driftTeam = await resolveCurrentUser()
      check("(l) 欄位漂移：共用帳號不算負責人，也先擋下", driftTeam.user === null && driftTeam.status === "seat_check_failed", { status: driftTeam.status })
      process.env.PERSONAL_OS_DEV_USER_EMAIL = OWNER
      const driftOwner = await resolveCurrentUser()
      check("(l) 欄位漂移：負責人保持登入", driftOwner.user?.email === OWNER && driftOwner.status === "authenticated", { status: driftOwner.status })
    } finally {
      await db.$executeRawUnsafe('ALTER TABLE "operating_seats" RENAME COLUMN "last_seen_at_drift" TO "last_seen_at"')
    }
    await seats.loadYuanzhanSeatSnapshot()
    check("(l) 欄位修回來之後，下一次讀取就恢復", actor.resolveYuanzhanSeat(OWNER)?.role === "owner")
    process.env.PERSONAL_OS_DEV_USER_EMAIL = NEWBIE
    const healedNew = await resolveCurrentUser()
    check("(l) 欄位修回來之後：在用的成員下一次請求就回來", healedNew.user?.email === NEWBIE && healedNew.status === "authenticated", { status: healedNew.status })
    process.env.PERSONAL_OS_DEV_USER_EMAIL = LILY
    const healedLily = await resolveCurrentUser()
    check("(l) 欄位修回來之後：停用的 Lily 仍是 seat_disabled", healedLily.user === null && healedLily.status === "seat_disabled", { status: healedLily.status })
    process.env.PERSONAL_OS_DEV_USER_EMAIL = OWNER

    /* (h) 表裡沒有有效負責人席位：環境變數裡的負責人暫代 ---------------------- */
    await db.operatingSeat.update({ where: { id: ownerRow.id }, data: { actor: null } })
    await seats.loadYuanzhanSeatSnapshot()
    check("(h) 表裡沒有負責人：環境變數的負責人仍是負責人", actor.resolveYuanzhanSeat(OWNER)?.role === "owner")
    check("(h) 表裡沒有負責人：環境變數的負責人能管席位", await seats.canManageSeats(owner))
    const fallbackLogin = await seats.findLoginAllowlistEntry(OWNER)
    check("(h) 表裡沒有負責人：環境變數的負責人能登入（OWNER）", fallbackLogin.ok && fallbackLogin.entry.role === "OWNER", fallbackLogin)
    check("(h) 成員與席位頁列出暫代的負責人（鎖住）", (await seats.listSeatViews()).some((v) => v.email === OWNER && v.locked && v.id === null))
    check("(h) 暫代不給成員管理權", !(await seats.canManageSeats(lily)))
    await db.operatingSeat.update({ where: { id: ownerRow.id }, data: { actor: "yz", status: "DISABLED" } })
    check("(h) 負責人那一列被直接改成停用：不會把負責人登出", !(await seats.refreshYuanzhanSeatsForRequest(owner)).disabled && actor.resolveYuanzhanSeat(OWNER)?.role === "owner")
    await db.operatingSeat.update({ where: { id: ownerRow.id }, data: { status: "ACTIVE" } })
    await seats.loadYuanzhanSeatSnapshot()
    check("(h) 修好之後回到表裡的負責人", actor.resolveYuanzhanSeat(OWNER)?.role === "owner" && (await seats.listSeatViews()).filter((v) => v.email === OWNER).length === 1)
  } finally {
    await db.operatingSeat.deleteMany({})
    if (saved.length) await db.operatingSeat.createMany({ data: saved })
    await db.profile.deleteMany({ where: { email: { in: emails } } }).catch(() => {})
    actor.clearYuanzhanSeatSnapshot()
    delete process.env.NEXT_RUNTIME
    delete process.env[seats.SEAT_LOCAL_BOOTSTRAP_FLAG]
    delete process.env.PERSONAL_OS_AUTH_MODE
    await db.$disconnect()
  }

  console.log(`${failed ? "FAIL" : "PASS"}  seat roundtrip: ${checks - failed}/${checks}`)
  process.exit(failed ? 1 : 0)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
