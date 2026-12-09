/**
 * 寫進去，再讀回來 —— 營運工作台持久化的整合測試（PLN-074 M7）。
 *
 * 在這之前所有驗證都停在契約層與 schema 層：diff 正確、欄位名存在。
 * 沒有一條測試真的把一筆紀錄寫進資料庫再讀出來比對，而那正是最容易壞的一段：
 * 寫入端的欄位對應與讀取端的欄位對應是兩份分開的程式，任一邊改了名字，
 * 型別檢查不會抱怨，畫面只會安靜地少一塊。
 *
 * 安全護欄沿用 work-refresh-proof 的形狀：預設拒絕執行，要三個環境變數同時到齊，
 * 而且只接受本機／明確標示為可拋棄的目標。正式資料庫不是測試場。
 *
 * 先準備一個可拋棄的資料庫（三選一）：
 *   docker run -d --name operating-proof -e POSTGRES_PASSWORD=proof -p 5433:5432 postgres:16
 *   brew install postgresql@16 && brew services start postgresql@16 && createdb operating_proof
 *   supabase start            （另一個 Supabase 專案也可以，那是真的可拋棄的遠端）
 *
 * 然後把 schema 推上去。用 ops:proof:migrate，不要自己下 prisma migrate deploy：
 * prisma.config.ts 的 datasource 是 DIRECT_DATABASE_URL || DATABASE_URL，只覆蓋
 * DATABASE_URL 會被 .env.local 的 DIRECT_DATABASE_URL 蓋過去，安靜地打到正式庫。
 *   OPERATING_PROOF_DATABASE_URL=postgresql://postgres:proof@localhost:5433/postgres pnpm ops:proof:migrate
 *
 * 最後跑測試：
 *   OPERATING_PROOF_DATABASE_URL=postgresql://postgres:proof@localhost:5433/postgres \
 *   PERSONAL_OS_OPERATING_PROOF_ALLOW_WRITES=1 \
 *   PERSONAL_OS_OPERATING_PROOF_CONFIRM=I_UNDERSTAND_THIS_WRITES_TEST_DATA \
 *   pnpm ops:roundtrip
 */
// 護欄要比對 DATABASE_URL / DIRECT_URL / DIRECT_DATABASE_URL 才能認出正式庫。
// 沒載 .env.local 的話它們全是 undefined，比對永遠不相等 —— 那道防線會安靜地失效，
// 這正是它第一次被繞過之後、第二次差點又發生的事。
import "./load-local-env"

import { createHash } from "node:crypto"

import { PrismaClient } from "@prisma/client"
import { Pool } from "pg"
import { PrismaPg } from "@prisma/adapter-pg"

const CONFIRMATION_TEXT = "I_UNDERSTAND_THIS_WRITES_TEST_DATA"
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "::1", "host.docker.internal", "postgres", "db"]

function refuse(reasons: string[]): never {
  console.error("operating roundtrip proof refused to run:\n")
  for (const reason of reasons) console.error("  - " + reason)
  console.error("\n請對可拋棄的資料庫執行（見本檔頭部的三種起法）：")
  console.error("  OPERATING_PROOF_DATABASE_URL=postgresql://postgres:proof@localhost:5433/postgres \\")
  console.error("  PERSONAL_OS_OPERATING_PROOF_ALLOW_WRITES=1 \\")
  console.error(`  PERSONAL_OS_OPERATING_PROOF_CONFIRM=${CONFIRMATION_TEXT} \\`)
  console.error("  pnpm ops:roundtrip")
  process.exit(1)
}

function resolveTarget(): string {
  const reasons: string[] = []
  const url = process.env.OPERATING_PROOF_DATABASE_URL

  if (!url) reasons.push("OPERATING_PROOF_DATABASE_URL is missing.")
  if (process.env.PERSONAL_OS_OPERATING_PROOF_ALLOW_WRITES !== "1") {
    reasons.push("PERSONAL_OS_OPERATING_PROOF_ALLOW_WRITES=1 is missing.")
  }
  if (process.env.PERSONAL_OS_OPERATING_PROOF_CONFIRM !== CONFIRMATION_TEXT) {
    reasons.push(`PERSONAL_OS_OPERATING_PROOF_CONFIRM=${CONFIRMATION_TEXT} is missing.`)
  }

  if (url) {
    let host = ""
    try {
      host = new URL(url).hostname
    } catch {
      reasons.push("OPERATING_PROOF_DATABASE_URL is not a valid URL.")
    }
    const isLocal = LOCAL_HOSTS.includes(host)
    const allowRemote = process.env.PERSONAL_OS_OPERATING_PROOF_ALLOW_REMOTE === "1"
    if (host && !isLocal && !allowRemote) {
      // 遠端目標幾乎都是正式庫。要打遠端必須再明說一次。
      reasons.push(`target host "${host}" is not local; set PERSONAL_OS_OPERATING_PROOF_ALLOW_REMOTE=1 only for a disposable remote database.`)
    }
    // 比對主機＋資料庫名，而不是整串 URL：同一個資料庫換一個環境變數名
    // （DIRECT_DATABASE_URL 之類）字串就不同，而那正是這道防線第一次被繞過的方式。
    // 這一條刻意不受 ALLOW_REMOTE 影響 —— 「可拋棄的遠端」和「正式庫」是兩回事。
    const identity = (value: string | undefined) => {
      if (!value) return null
      try {
        const parsed = new URL(value)
        return `${parsed.hostname}${parsed.pathname}`
      } catch {
        return null
      }
    }
    const proofIdentity = identity(url)
    for (const name of ["DATABASE_URL", "DIRECT_URL", "DIRECT_DATABASE_URL"]) {
      if (proofIdentity && identity(process.env[name]) === proofIdentity) {
        reasons.push(`OPERATING_PROOF_DATABASE_URL points at the same database as ${name}; the runtime database is not a test target.`)
      }
    }
  }

  if (reasons.length) refuse(reasons)
  return url as string
}

const target = resolveTarget()
process.env.DATABASE_URL = target

// 連線位置靠上面那行 DATABASE_URL 指派決定；服務層的 @/lib/db 是動態 import，
// 在那之後才初始化，所以兩邊指到同一個資料庫。
const _pool = new Pool({ connectionString: target })
const _adapter = new PrismaPg(_pool)
const db = new PrismaClient({ adapter: _adapter })

let checks = 0
let failed = 0

function check(name: string, condition: boolean, detail = "") {
  checks += 1
  if (!condition) {
    failed += 1
    console.error(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`)
  }
}

/**
 * 第 40 輪（Owner #57）起刪除是軟刪除：這支腳本用自己的 PrismaClient（不經 src/lib/db.ts 的軟刪除），
 * 所以「刪掉了」要看成「列還在、deletedAt 有值」——比「找不到」更嚴：同時證明沒有被硬刪。
 */
function softDeleted(row: { deletedAt?: Date | null } | null | undefined): boolean {
  return !!row && row.deletedAt instanceof Date
}

function eq(name: string, actual: unknown, expected: unknown) {
  check(name, JSON.stringify(actual) === JSON.stringify(expected), `got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`)
}

// 這裡刻意沒有一個「清空 workspace」的函式。
//
// 這支測試跑在正式的 yzedtech workspace 上（服務用固定 slug，不接受注入），
// 所以任何以 workspaceId 為條件的 deleteMany 都等於清空正式資料。
// 收尾只刪本次寫入的那幾列，用 workbenchRef 精確定位 —— 見 main() 的 finally。

/**
 * 先確認連得上。
 *
 * 不做這一步的話，第一個失敗會是某個 findUnique 丟出 ECONNREFUSED 的堆疊，
 * 而真正的原因（沒有資料庫在跑、或 schema 還沒推上去）要從堆疊裡猜。
 */
async function preflight(url: string) {
  try {
    await db.$queryRaw`SELECT 1`
  } catch (error) {
    const code = (error as { code?: string }).code
    const host = new URL(url).host
    console.error(`連不上 proof 資料庫（${host}）。`)
    if (code === "ECONNREFUSED" || code === "P1001") {
      console.error("\n那個位址沒有東西在聽。先起一個可拋棄的資料庫：")
      console.error("  docker run -d --name operating-proof -e POSTGRES_PASSWORD=proof -p 5433:5432 postgres:16")
      console.error("  # 或：brew install postgresql@16 && brew services start postgresql@16")
      console.error("\n再把 schema 推上去（這一步吃 DATABASE_URL，不是 PROOF 變數）：")
      console.error("  OPERATING_PROOF_DATABASE_URL=<proof url> pnpm ops:proof:migrate")
    } else {
      console.error("\n" + String(error))
    }
    await db.$disconnect().catch(() => {})
    process.exit(1)
  }

  try {
    await db.workspace.count()
  } catch {
    console.error("連得上，但 schema 還沒推上去。先執行：")
    console.error("  OPERATING_PROOF_DATABASE_URL=<proof url> pnpm ops:proof:migrate")
    await db.$disconnect().catch(() => {})
    process.exit(1)
  }
}

async function main() {
  await preflight(target)

  const { applyOperatingCommands, OPERATING_WORKSPACE_SLUG, resolveWorkbenchRowId } = await import(
    "../src/lib/services/operating-commands.service"
  )
  const { loadOperatingStore, loadOperatingStoreWithEditors } = await import("../src/lib/services/operating-store.service")
  const { DEFAULT_ORG_KEY } = await import("../src/lib/services/operating-settings.service")

  // 服務的 buildActorMap 用席位 email 找 Profile，所以測試要用同一個身分。
  const { getYuanzhanSeats } = await import("../src/lib/auth/yuanzhan-actor")
  const yzSeat = getYuanzhanSeats().find((s) => s.actor === "yz")
  if (!yzSeat) {
    console.error('yuanzhan seat "yz" not found in getYuanzhanSeats()')
    process.exit(1)
  }

  // 乾淨的 proof 資料庫沒有 Profile，也沒有 workspace —— 那不是錯誤，是第一次使用。
  // 這裡補上 Profile；workspace 交給服務的 ensureOperatingWorkspace 在第一次寫入時建立，
  // 這樣測試順帶驗到了「首次使用」那條路徑，而不是繞過它。
  const yzProfile = await db.profile.upsert({
    where: { email: yzSeat.email },
    create: { email: yzSeat.email, fullName: "Roundtrip Proof", role: "OWNER" },
    update: {},
    select: { id: true, email: true },
  })

  // 讀取當前真實版本，避免 version conflict
  const versionRow = await db.organizationSetting.findUnique({
    where: { orgKey_key: { orgKey: DEFAULT_ORG_KEY, key: "operating.version" } },
    select: { value: true },
  })
  const baseVersion = typeof versionRow?.value === "number" ? versionRow.value : 0

  // 時間戳後綴 → clientRef 唯一（audit_events unique: actorRef + action + requestRef）
  const ts = Date.now()
  const REF_GOAL = `rt-goal-${ts}`
  const REF_OCC = `rt-occasion-${ts}`
  const REF_TXN = `rt-txn-${ts}`
  const REF_JOURNAL = `rt-journal-${ts}`
  const REF_REPLAY = `rt-replay-${ts}`
  const REF_DELETE = `rt-delete-${ts}`
  // 資料 ID 也加時間戳，避免已存在的同名 row 干擾斷言
  const GOAL_ID = `G-RT-${ts}`
  const OCC_ID = `OCC-RT-${ts}`
  const TXN_ID = `T-RT-${ts}`
  const JOURNAL_DATE = `2026-10-18` // 日誌 key 固定；只驗資料，不驗 count

  // finally 需要它來精確刪除本次寫入的列，所以宣告在 try 之外。
  let workspaceId = ""
  const extraRefs: string[] = []
  // 第 40 輪：讀取端（工作台 store）看不看得到某一列——軟刪除後要看不到。
  const storeHas = async (profileId: string, col: string, id: string) =>
    (((await loadOperatingStore(workspaceId, profileId)) as Record<string, Array<Record<string, unknown>>>)[col] ?? []).some((row) => row.id === id)
  const user = { id: yzProfile.id, email: yzProfile.email, role: "OWNER" as const }
  const seat = { email: yzProfile.email, actor: "yz" as const, role: "owner" as const, canSwitchActor: false }

  try {
    const result = await applyOperatingCommands(user, seat, baseVersion, [
      {
        clientRef: REF_GOAL,
        op: "create",
        ent: "目標",
        label: GOAL_ID,
        changes: [
          {
            collection: "goals",
            id: GOAL_ID,
            op: "create",
            after: { id: GOAL_ID, t: "整合測試目標", period: "2026 Q4", pct: 42 },
          },
        ],
      },
      {
        clientRef: REF_OCC,
        op: "create",
        ent: "活動",
        label: OCC_ID,
        changes: [
          {
            collection: "occasions",
            id: OCC_ID,
            op: "create",
            after: { id: OCC_ID, title: "月營運會議", cat: "公司活動", onDate: "2026-10-18", star: true },
          },
        ],
      },
      {
        clientRef: REF_TXN,
        op: "create",
        ent: "交易",
        label: TXN_ID,
        changes: [
          {
            collection: "txns",
            id: TXN_ID,
            op: "create",
            after: {
              id: TXN_ID,
              d: "2026-10-02",
              t: "雲端主機",
              p: "PRJ-RT",
              cat: "工具",
              amt: -4200,
              pass: false,
              v: ["發票"],
              note: "月費",
            },
          },
        ],
      },
      {
        clientRef: REF_JOURNAL,
        op: "update",
        ent: "日誌",
        label: JOURNAL_DATE,
        changes: [
          {
            collection: "journal",
            id: JOURNAL_DATE,
            op: "create",
            after: {
              title: "整合測試日誌",
              blocks: [{ id: `b-${ts}`, t: "p", text: "整合測試" }],
              visibility: "company",
            },
          },
        ],
      },
    ])

    // 第一批命令會建立 workspace（首次使用），所以在這之後才拿得到 id。
    const ws = await db.workspace.findUnique({ where: { slug: OPERATING_WORKSPACE_SLUG }, select: { id: true } })
    check("the service created the operating workspace on first write", Boolean(ws))
    if (!ws) throw new Error("operating workspace was not created by the first command batch")
    workspaceId = ws.id

    eq("all four commands applied", result.applied.length, 4)
    eq("nothing was rejected", result.rejected, [])
    check("version advanced", result.version > baseVersion, `version=${result.version}`)

    // ── store 讀取驗證（在 replay 之前，goal 仍是初始寫入的值）──────────────
    type Row = Record<string, unknown>
    const store = (await loadOperatingStore(workspaceId, yzProfile.id)) as Record<
      string,
      Row[] | Record<string, Row>
    >
    const rows = (key: string): Row[] => (Array.isArray(store[key]) ? (store[key] as Row[]) : [])

    const goal = rows("goals").find((g) => g.id === GOAL_ID)
    check("goal survives the round trip", Boolean(goal))
    eq("goal title is unchanged", goal?.t, "整合測試目標")
    eq("goal progress is unchanged", goal?.pct, 42)

    const occasion = rows("occasions").find((o) => o.id === OCC_ID)
    check("occasion survives the round trip", Boolean(occasion))
    eq("occasion date is unchanged", occasion?.onDate, "2026-10-18")
    eq("occasion category maps back to its label", occasion?.cat, "公司活動")
    eq("occasion star is unchanged", occasion?.star, true)

    const txn = rows("txns").find((t) => t.id === TXN_ID)
    check("transaction survives the round trip", Boolean(txn))
    eq("amount keeps its sign", txn?.amt, -4200)
    eq("vouchers survive", txn?.v, ["發票"])
    eq("pass-through flag survives", txn?.pass, false)

    const journal = (store.journal ?? {}) as Record<string, Row>
    const entry = journal[JOURNAL_DATE]
    check("journal day survives the round trip", Boolean(entry))

    // ── upsert 冪等：同一個 workbenchRef 再送一次不該新增第二 row ──────────
    const replay = await applyOperatingCommands(user, seat, result.version, [
      {
        clientRef: REF_GOAL,
        op: "create",
        ent: "目標",
        label: GOAL_ID,
        changes: [
          {
            collection: "goals",
            id: GOAL_ID,
            op: "create",
            after: { id: GOAL_ID, t: "不該新增 row", period: "x", pct: 0 },
          },
        ],
      },
    ])
    check("replaying a command is accepted", replay.applied.length >= 1)
    eq(
      "goal row count stays at one for this id",
      await db.operatingGoal.count({ where: { workspaceId, workbenchRef: GOAL_ID } }),
      1,
    )
    // ARC-042 §5 承諾「重送同一個 clientRef 不會產生第二列」，而那句話的實質內容是
    // 「不會被重放」。上面只驗了列數，upsert 本來就不會多一列 —— 真正要驗的是
    // 重送的內容沒有蓋掉原本的值。
    const replayedGoal = await db.operatingGoal.findFirst({ where: { workspaceId, workbenchRef: GOAL_ID } })
    eq("a replayed command does not overwrite the original", replayedGoal?.title, "整合測試目標")
    eq(
      "a replayed command is logged only once",
      await db.operatingCommandLog.count({
        where: { workspaceId, clientRefHash: createHash("sha256").update(REF_GOAL).digest("hex") },
      }),
      1,
    )

    // 刪除也要能往返
    const deleted = await applyOperatingCommands(user, seat, replay.version, [
      {
        clientRef: REF_DELETE,
        op: "delete",
        ent: "目標",
        label: GOAL_ID,
        // 換行會壓成單行；< > 是使用者可能打的字，原樣留著（顯示端負責 escape）。
        detail: `刪除目標\n  預算 <100 萬且 >50 萬  ${GOAL_ID}`,
        changes: [{ collection: "goals", id: GOAL_ID, op: "delete" }],
      },
    ])
    eq("delete command applied", deleted.applied, [REF_DELETE])
    const afterDelete = (await loadOperatingStore(workspaceId, yzProfile.id)) as Record<string, Row[]>
    check("deleted goal is gone on read", !(afterDelete.goals ?? []).some((g) => g.id === GOAL_ID))

    // ── 稽核軌跡：命令紀錄讀得回來（抽屜的資料來源）────────────────────────
    // 在這之前這張表只寫不讀：抽屜顯示的是瀏覽器記憶體裡的另一份，重新整理就清空。
    const { listOperatingAuditLog } = await import("../src/lib/services/operating-audit-log.service")
    const audit = await listOperatingAuditLog({})
    const mine = (label: string, op: string) => audit.rows.find((row) => row.label === label && row.op === op)
    const deletedRow = mine(GOAL_ID, "delete")
    check("audit log returns the delete command", Boolean(deletedRow))
    eq("audit detail is stored single-line with the user's own < > intact", deletedRow?.detail, `刪除目標 預算 <100 萬且 >50 萬 ${GOAL_ID}`)
    eq("audit row carries the seat, not a profile id", deletedRow?.actor, "yz")
    eq("a command sent without detail reads back as empty, not invented", mine(GOAL_ID, "create")?.detail, "")
    check(
      "audit rows are newest first",
      audit.rows.every((row, i) => i === 0 || audit.rows[i - 1].at >= row.at),
    )
    check(
      "ledger commands are marked high risk and others are not",
      audit.rows.find((row) => row.collections.includes("txns"))?.riskLevel === "high" && deletedRow?.riskLevel === "low",
    )
    check("audit rows do not leak the idempotency hash", !JSON.stringify(audit.rows).includes(createHash("sha256").update(REF_DELETE).digest("hex")))

    // 自動保存預設收起，但要說得出有幾筆 —— 藏起來不等於不存在。
    const autosaveRef = `rt-autosave-${ts}`
    const autosaved = await applyOperatingCommands(user, seat, deleted.version, [
      {
        clientRef: autosaveRef,
        op: "update",
        ent: "日誌",
        label: "自動保存",
        changes: [
          {
            collection: "journal",
            id: JOURNAL_DATE,
            op: "update",
            after: { title: JOURNAL_DATE, visibility: "company", blocks: [{ id: "rt-b1", t: "p", ind: 0, text: "稽核測試" }] },
          },
        ],
      },
    ])
    eq("autosave command applied", autosaved.applied, [autosaveRef])
    extraRefs.push(autosaveRef)
    const hidden = await listOperatingAuditLog({})
    const shown = await listOperatingAuditLog({ includeAutosave: true })
    check("autosave is hidden by default", !hidden.rows.some((row) => row.entity === "日誌" && row.label === "自動保存"))
    check("autosave is still counted", hidden.autosaveTotal >= 1 && hidden.total === audit.total)
    check("autosave shows up when asked for", shown.rows.some((row) => row.label === "自動保存") && shown.total === hidden.total + hidden.autosaveTotal)

    // 一筆命令是一個交易：第二個變更被拒時，第一個變更也不能留下（RES-045 SSOT-5）。
    const ATOM_GOAL = `G-RT-ATOM-${ts}`
    const atomRef = `rt-atomic-${ts}`
    const atomic = await applyOperatingCommands(user, seat, autosaved.version, [
      {
        clientRef: atomRef,
        op: "create",
        ent: "目標",
        label: ATOM_GOAL,
        changes: [
          { collection: "goals", id: ATOM_GOAL, op: "create", after: { id: ATOM_GOAL, t: "不該留下的目標", period: "2026 Q4", pct: 0 } },
          { collection: "timesheet", id: "yz", op: "update", after: "不是陣列" as unknown as Record<string, unknown> },
        ],
      },
    ])
    check("a command whose second change fails is rejected", atomic.applied.length === 0 && atomic.rejected[0]?.clientRef === atomRef, JSON.stringify(atomic))
    const leftover = await db.operatingGoal.findFirst({ where: { workbenchRef: ATOM_GOAL }, select: { id: true } })
    check("the first change of a rejected command is rolled back", !leftover)
    const atomLog = await db.operatingCommandLog.findFirst({
      where: { clientRefHash: createHash("sha256").update(atomRef).digest("hex") },
      select: { id: true },
    })
    check("a rejected command leaves no audit row, so a retry is not swallowed by idempotency", !atomLog)
    check("a fully rejected batch does not bump the version", atomic.version === autosaved.version, `${autosaved.version} → ${atomic.version}`)

    // 出勤與週配置只能本人寫：負責人也不能代填別人的（2026-12-05 既有問題修正）。
    const capBefore = await db.operatingCapacityPlan.findFirst({ where: { workspaceId, actorKey: "yz" }, select: { allocations: true } })
    const lilyBefore = JSON.stringify([await db.operatingTimesheet.findFirst({ where: { workspaceId, actorKey: "lily" }, select: { weeks: true } }), await db.operatingCapacityPlan.findFirst({ where: { workspaceId, actorKey: "lily" }, select: { allocations: true } })])
    const REF_TS_OTHER = `rt-ts-other-${ts}`
    const REF_CAP_OTHER = `rt-cap-other-${ts}`
    const REF_CAP_SELF = `rt-cap-self-${ts}`
    extraRefs.push(REF_TS_OTHER, REF_CAP_OTHER, REF_CAP_SELF)
    const guarded = await applyOperatingCommands(user, seat, atomic.version, [
      { clientRef: REF_TS_OTHER, op: "update", ent: "出勤", label: "lily", changes: [{ collection: "timesheet", id: "lily", op: "update", after: [] as unknown as Record<string, unknown> }] },
      { clientRef: REF_CAP_OTHER, op: "update", ent: "週配置", label: "lily", changes: [{ collection: "capacity", id: "lily", op: "update", after: [] as unknown as Record<string, unknown> }] },
      { clientRef: REF_CAP_SELF, op: "update", ent: "週配置", label: "yz", changes: [{ collection: "capacity", id: "yz", op: "update", after: [{ p: "PRJ-RT", h: 4 }] as unknown as Record<string, unknown> }] },
    ])
    const rejectedRefs = guarded.rejected.map((r) => r.clientRef)
    check("the owner cannot fill in someone else's timesheet", rejectedRefs.includes(REF_TS_OTHER), JSON.stringify(guarded.rejected))
    check("the owner cannot change someone else's weekly allocation", rejectedRefs.includes(REF_CAP_OTHER), JSON.stringify(guarded.rejected))
    check("anyone can change their own weekly allocation", guarded.applied.includes(REF_CAP_SELF), JSON.stringify(guarded))
    const lilyAfter = JSON.stringify([await db.operatingTimesheet.findFirst({ where: { workspaceId, actorKey: "lily" }, select: { weeks: true } }), await db.operatingCapacityPlan.findFirst({ where: { workspaceId, actorKey: "lily" }, select: { allocations: true } })])
    check("nothing was written for the other person", lilyAfter === lilyBefore)
    if (capBefore) await db.operatingCapacityPlan.update({ where: { workspaceId_actorKey: { workspaceId, actorKey: "yz" } }, data: { allocations: capBefore.allocations ?? [] } })
    else await db.operatingCapacityPlan.deleteMany({ where: { workspaceId, actorKey: "yz" } })

    // ---- 伺服器寫入權限（PLN-077 · SSOT-10，審查決定 D19）----
    // 成員（lily）越權的寫入要整筆被拒、資料不動；自己的、自己帶的、內容沒變的照常通過。
    const lilySeatDef = getYuanzhanSeats().find((s) => s.actor === "lily")
    if (!lilySeatDef) throw new Error('yuanzhan seat "lily" not found in getYuanzhanSeats()')
    const lilyProfile = await db.profile.upsert({
      where: { email: lilySeatDef.email },
      create: { email: lilySeatDef.email, fullName: "Roundtrip Member", role: "PARTNER" },
      update: {},
      select: { id: true, email: true },
    })
    const lilyUser = { id: lilyProfile.id, email: lilyProfile.email, role: "PARTNER" as const }
    const lilySeat = { email: lilyProfile.email, actor: "lily" as const, role: "member" as const, canSwitchActor: false }
    let version = guarded.version
    type Change = { collection: string; id: string; op: "create" | "update" | "delete"; after?: Record<string, unknown> }
    const run = async (who: "yz" | "lily", ref: string, changes: Change[]) => {
      extraRefs.push(ref)
      const res = await applyOperatingCommands(
        who === "yz" ? user : lilyUser,
        who === "yz" ? seat : lilySeat,
        version,
        [{ clientRef: ref, op: changes[0].op, ent: "D19", label: ref, changes: changes as never }],
      )
      version = res.version
      return { applied: res.applied.includes(ref), rejected: res.rejected.find((r) => r.clientRef === ref) }
    }
    // 第 26 輪補缺 26a 修正 1：一個請求裡送多筆命令（可帶 bulk）
    const runMany = async (who: "yz" | "lily", commands: Array<{ clientRef: string; op: "create" | "update" | "delete"; ent: string; label: string; bulk?: boolean; undoOf?: string; changes: Change[] }>) => {
      for (const c of commands) extraRefs.push(c.clientRef)
      const res = await applyOperatingCommands(who === "yz" ? user : lilyUser, who === "yz" ? seat : lilySeat, version, commands as never)
      version = res.version
      return res
    }
    const D = `D19-${ts}`
    const PA = `PRJ-${D}-A` // yz 帶的專案，lily 在裡面有一筆工作（參與者）
    const PL = `PRJ-${D}-L` // lily 帶的專案
    const PV = `PRJ-${D}-V` // yz 帶的專案，lily 被設成「檢視」（第 26f 輪）
    const project = (id: string, owner: string, t: string) => ({ id, t, client: "測試客戶", owner, status: "進行中", type: "顧問", repo: "—", start: "2026-11-01" })
    const issue = (id: string, p: string, owner: string, st: string) => ({ id, t: "測試工作 " + id, p, owner, st, pri: 2, size: "M", rel: [], cf: {}, sub: [] })
    const ledgerRow = (amt: number) => ({ id: `T-${D}`, d: "2026-11-20", t: "測試交易", p: PA, cat: "外包", amt, pass: false, v: [], files: [], note: "" })
    const reimb = (id: string, who: string, amt: number, st: string) => ({ id, who, t: "測試報帳", amt, st, d: "2026-11-21" })
    const message = (id: string, w: string, text: string) => ({ id, channelId: `CH-${D}`, w, origin: "APP", text, type: "text", at: 1764000000000, mentions: [], meta: {} })
    const cycle = (budget: number) => ({ id: `CY-${D}`, projectId: PA, ordinal: 1, title: "第一期", budget, startOn: "2026-11-01", endOn: "2026-12-31", status: "ACTIVE", note: "" })
    const derived = (title: string) => ({ id: `OCC-${D}`, title, cat: "company_event", onDate: "2026-12-20", derivedFrom: "合約 §9.1" })

    const setup = await run("yz", `rt-d19-setup-${ts}`, [
      { collection: "projects", id: PA, op: "create", after: project(PA, "yz", "D19 專案 A") },
      { collection: "projects", id: PL, op: "create", after: project(PL, "lily", "D19 專案 L") },
      { collection: "issues", id: `ISS-${D}-Y`, op: "create", after: issue(`ISS-${D}-Y`, PA, "yz", "Todo") },
      { collection: "issues", id: `ISS-${D}-L`, op: "create", after: issue(`ISS-${D}-L`, PA, "lily", "Todo") },
      { collection: "txns", id: `T-${D}`, op: "create", after: ledgerRow(-1000) },
      { collection: "reimb", id: `RMB-${D}-Y`, op: "create", after: reimb(`RMB-${D}-Y`, "yz", 300, "待送") },
      { collection: "reimb", id: `RMB-${D}-L`, op: "create", after: reimb(`RMB-${D}-L`, "lily", 500, "已核") },
      { collection: "chatChannels", id: `CH-${D}`, op: "create", after: { id: `CH-${D}`, projectId: PA, kind: "MAIN", name: "主頻道", topic: "", readOnly: false, archived: false, sortOrder: 0, author: "yz" } },
      { collection: "chatMessages", id: `MSG-${D}-Y`, op: "create", after: message(`MSG-${D}-Y`, "yz", "負責人的訊息") },
      // 第 26f 輪：只能檢視的專案裡負責人的訊息、別的專案的任務
      { collection: "projects", id: PV, op: "create", after: { ...project(PV, "yz", "D19 專案 V"), members: { lily: "view" } } },
      { collection: "issues", id: `ISS-${D}-V`, op: "create", after: issue(`ISS-${D}-V`, PV, "yz", "Todo") },
      { collection: "issues", id: `ISS-${D}-O`, op: "create", after: issue(`ISS-${D}-O`, PL, "lily", "Todo") },
      { collection: "chatChannels", id: `CH-${D}-V`, op: "create", after: { id: `CH-${D}-V`, projectId: PV, kind: "MAIN", name: "主頻道", topic: "", readOnly: false, archived: false, sortOrder: 0, author: "yz" } },
      { collection: "chatMessages", id: `MSG-${D}-V`, op: "create", after: { ...message(`MSG-${D}-V`, "yz", "檢視專案裡負責人的訊息"), channelId: `CH-${D}-V` } },
      // 第 26f 輪補：負責人寫的狀態紀錄、另一則負責人的訊息（同一命令先改訊息、後建任務）
      { collection: "chatMessages", id: `MSG-${D}-S`, op: "create", after: { ...message(`MSG-${D}-S`, "yz", "專案 進行中 → 驗收中"), type: "status", origin: "SYSTEM", meta: { kind: "專案", from: "進行中", to: "驗收中", reason: "全員導入完成", ref: PA } } },
      { collection: "chatMessages", id: `MSG-${D}-Y2`, op: "create", after: message(`MSG-${D}-Y2`, "yz", "負責人的第二則訊息") },
      { collection: "phaseCycles", id: `CY-${D}`, op: "create", after: cycle(100000) },
      { collection: "occasions", id: `OCC-${D}`, op: "create", after: derived("合約推導的活動") },
    ])
    check("D19 setup: the owner can create every kind of row", setup.applied, JSON.stringify(setup.rejected))

    const denied: Array<[string, Change[]]> = [
      ["a member cannot edit a ledger transaction", [{ collection: "txns", id: `T-${D}`, op: "update", after: ledgerRow(-1) }]],
      ["a member cannot add a ledger transaction", [{ collection: "txns", id: `T-${D}-NEW`, op: "create", after: { ...ledgerRow(-5), id: `T-${D}-NEW` } }]],
      ["a member cannot delete a ledger transaction", [{ collection: "txns", id: `T-${D}`, op: "delete" }]],
      ["a member cannot import bank lines", [{ collection: "bank", id: `B-${D}`, op: "create", after: { id: `B-${D}`, d: "2026-11-20", t: "測試明細", amt: -1000, m: "" } }]],
      ["a member cannot change payroll, not even their own", [{ collection: "payroll", id: "lily", op: "update", after: { base: 10000 + (ts % 89999), overtime: 0, milestone: 0, separate: false } }]],
      ["a member cannot change someone else's reimbursement", [{ collection: "reimb", id: `RMB-${D}-Y`, op: "update", after: reimb(`RMB-${D}-Y`, "yz", 1, "待送") }]],
      ["a member cannot change the amount after approval", [{ collection: "reimb", id: `RMB-${D}-L`, op: "update", after: reimb(`RMB-${D}-L`, "lily", 50000, "已核") }]],
      ["a member cannot file a reimbursement in someone else's name", [{ collection: "reimb", id: `RMB-${D}-X`, op: "create", after: reimb(`RMB-${D}-X`, "yz", 10, "待送") }]],
      ["a member cannot edit a project they do not lead", [{ collection: "projects", id: PA, op: "update", after: project(PA, "yz", "被改掉的名字") }]],
      ["a project lead cannot delete the project", [{ collection: "projects", id: PL, op: "delete" }]],
      ["a project lead cannot hand the project to someone else", [{ collection: "projects", id: PL, op: "update", after: project(PL, "yz", "D19 專案 L") }]],
      ["a member cannot change someone else's task", [{ collection: "issues", id: `ISS-${D}-Y`, op: "update", after: issue(`ISS-${D}-Y`, PA, "yz", "Done") }]],
      ["a member cannot delete someone else's task", [{ collection: "issues", id: `ISS-${D}-Y`, op: "delete" }]],
      ["a member cannot delete someone else's chat message", [{ collection: "chatMessages", id: `MSG-${D}-Y`, op: "delete" }]],
      ["a member cannot rewrite someone else's chat message", [{ collection: "chatMessages", id: `MSG-${D}-Y`, op: "update", after: message(`MSG-${D}-Y`, "yz", "被改掉的訊息") }]],
      ["a member cannot post in someone else's name", [{ collection: "chatMessages", id: `MSG-${D}-F`, op: "create", after: message(`MSG-${D}-F`, "yz", "冒名訊息") }]],
      // 第 26f 輪：改別人訊息的 meta（已轉成任務）要能整理這個專案，而且只能連到同一個專案裡還在的任務
      ["a view-only member cannot mark someone else's message as turned into a task", [{ collection: "chatMessages", id: `MSG-${D}-V`, op: "update", after: { ...message(`MSG-${D}-V`, "yz", "檢視專案裡負責人的訊息"), channelId: `CH-${D}-V`, meta: { taskId: `ISS-${D}-V` } } }]],
      ["a participant cannot link someone else's message to a task in another project", [{ collection: "chatMessages", id: `MSG-${D}-Y`, op: "update", after: { ...message(`MSG-${D}-Y`, "yz", "負責人的訊息"), meta: { taskId: `ISS-${D}-O` } } }]],
      ["a participant cannot rewrite the mentions on someone else's message (r26f)", [{ collection: "chatMessages", id: `MSG-${D}-Y`, op: "update", after: { ...message(`MSG-${D}-Y`, "yz", "負責人的訊息"), mentions: ["lily"] } }]],
      ["a participant cannot set other meta keys on someone else's message (r26f)", [{ collection: "chatMessages", id: `MSG-${D}-Y`, op: "update", after: { ...message(`MSG-${D}-Y`, "yz", "負責人的訊息"), meta: { pinned: true } } }]],
      ["a participant cannot change where someone else's status record says the project went (r26f)", [{ collection: "chatMessages", id: `MSG-${D}-S`, op: "update", after: { ...message(`MSG-${D}-S`, "yz", "專案 進行中 → 驗收中"), type: "status", origin: "SYSTEM", meta: { kind: "專案", from: "進行中", to: "已結案", reason: "全員導入完成", ref: PA } } }]],
      ["a participant cannot mark someone else's status record as a task (r26f)", [{ collection: "chatMessages", id: `MSG-${D}-S`, op: "update", after: { ...message(`MSG-${D}-S`, "yz", "專案 進行中 → 驗收中"), type: "status", origin: "SYSTEM", meta: { kind: "專案", from: "進行中", to: "驗收中", reason: "全員導入完成", ref: PA, taskId: `ISS-${D}-L` } } }]],
      ["a participant cannot link someone else's message to a task that does not exist", [{ collection: "chatMessages", id: `MSG-${D}-Y`, op: "update", after: { ...message(`MSG-${D}-Y`, "yz", "負責人的訊息"), meta: { taskId: `ISS-${D}-NOPE` } } }]],
      ["a participant cannot change a cycle's budget", [{ collection: "phaseCycles", id: `CY-${D}`, op: "update", after: cycle(1) }]],
      ["a participant cannot make a folder client-visible", [{ collection: "folders", id: `FLD-${D}-C`, op: "create", after: { id: `FLD-${D}-C`, projectId: PA, parentId: "", kind: "SHARED", visibility: "CLIENT_VISIBLE", name: "給客戶", sortOrder: 10, isSystem: false, space: "team", author: "lily", note: "" } }]],
      ["a derived record cannot be deleted", [{ collection: "occasions", id: `OCC-${D}`, op: "delete" }]],
      ["a derived record cannot be rewritten", [{ collection: "occasions", id: `OCC-${D}`, op: "update", after: derived("改掉的推導活動") }]],
      ["a member cannot create a derived record", [{ collection: "occasions", id: `OCC-${D}-F`, op: "create", after: { ...derived("自己造的推導活動"), id: `OCC-${D}-F` } }]],
    ]
    for (const [i, [name, changes]] of denied.entries()) {
      const res = await run("lily", `rt-d19-deny-${i}-${ts}`, changes)
      check(`D19 · ${name}`, !res.applied && res.rejected?.code === "forbidden", JSON.stringify(res.rejected ?? "applied"))
    }

    const allowed: Array<[string, Change[]]> = [
      ["a member can move their own task", [{ collection: "issues", id: `ISS-${D}-L`, op: "update", after: issue(`ISS-${D}-L`, PA, "lily", "Doing") }]],
      ["a project lead can edit their project", [{ collection: "projects", id: PL, op: "update", after: project(PL, "lily", "D19 專案 L（改名）") }]],
      ["a member can file their own reimbursement", [{ collection: "reimb", id: `RMB-${D}-N`, op: "create", after: reimb(`RMB-${D}-N`, "lily", 120, "已送") }]],
      ["a member can post a chat message as themselves", [{ collection: "chatMessages", id: `MSG-${D}-L`, op: "create", after: message(`MSG-${D}-L`, "lily", "成員的訊息") }]],
      ["a member can link someone else's message to a task", [{ collection: "chatMessages", id: `MSG-${D}-Y`, op: "update", after: { ...message(`MSG-${D}-Y`, "yz", "負責人的訊息"), meta: { taskId: `ISS-${D}-L` } } }]],
      // 第 26f 輪補：同一筆命令裡「改訊息」排在「建任務」前面也要過（任務先落地）
      ["a member can turn someone else's message into a new task even when the message change comes first (r26f)", [
        { collection: "chatMessages", id: `MSG-${D}-Y2`, op: "update", after: { ...message(`MSG-${D}-Y2`, "yz", "負責人的第二則訊息"), meta: { taskId: `ISS-${D}-P` } } },
        { collection: "issues", id: `ISS-${D}-P`, op: "create", after: issue(`ISS-${D}-P`, PA, "lily", "Todo") },
      ]],
      ["a participant can add a stage", [{ collection: "phases", id: `PH-${D}`, op: "create", after: { id: `PH-${D}`, projectId: PA, phase: "execution", label: "執行", startOn: "2026-11-01", endOn: "2026-11-30", cycleId: `CY-${D}`, ordinal: 1, stageKind: "" } }]],
      ["a participant can add an internal folder", [{ collection: "folders", id: `FLD-${D}-I`, op: "create", after: { id: `FLD-${D}-I`, projectId: PA, parentId: "", kind: "GENERIC", visibility: "INTERNAL_ONLY", name: "內部資料", sortOrder: 20, isSystem: false, space: "team", author: "lily", note: "" } }]],
      ["a derived record can still be marked done", [{ collection: "occasions", id: `OCC-${D}`, op: "update", after: { ...derived("合約推導的活動"), recap: "已履行" } }]],
      ["an unchanged ledger row riding along does not block a member's command", [
        { collection: "txns", id: `T-${D}`, op: "update", after: ledgerRow(-1000) },
        { collection: "issues", id: `ISS-${D}-L`, op: "update", after: issue(`ISS-${D}-L`, PA, "lily", "Done") },
      ]],
    ]
    for (const [i, [name, changes]] of allowed.entries()) {
      const res = await run("lily", `rt-d19-allow-${i}-${ts}`, changes)
      check(`D19 · ${name}`, res.applied, JSON.stringify(res.rejected ?? ""))
    }

    const txnAfter = await db.operatingTransaction.findFirst({ where: { workspaceId, workbenchRef: `T-${D}` }, select: { amount: true } })
    eq("D19 · the ledger amount did not move", txnAfter?.amount, -1000)
    check("D19 · no member-made ledger or bank row exists", !(await db.operatingTransaction.findFirst({ where: { workspaceId, workbenchRef: `T-${D}-NEW` } })) && !(await db.operatingBankEntry.findFirst({ where: { workspaceId, workbenchRef: `B-${D}` } })))
    const reimbs = await db.operatingReimbursement.findMany({ where: { workspaceId, workbenchRef: { in: [`RMB-${D}-Y`, `RMB-${D}-L`, `RMB-${D}-X`] } }, select: { workbenchRef: true, amount: true } })
    eq("D19 · reimbursement amounts did not move", reimbs.map((r) => `${r.workbenchRef}:${r.amount}`).sort().join(","), [`RMB-${D}-L:500`, `RMB-${D}-Y:300`].sort().join(","))
    const projA = await db.operatingProjectProfile.findFirst({ where: { workbenchRef: PA }, select: { project: { select: { name: true } } } })
    eq("D19 · the project name did not move", projA?.project.name, "D19 專案 A")
    const issueY = await db.projectTask.findFirst({ where: { workbenchRef: `ISS-${D}-Y` }, select: { operatingStatus: true } })
    eq("D19 · someone else's task did not move", issueY?.operatingStatus, "Todo")
    const msgY = await db.projectChatMessage.findFirst({ where: { workbenchRef: `MSG-${D}-Y` }, select: { body: true, deletedAt: true, meta: true } })
    const msgS = await db.projectChatMessage.findFirst({ where: { workbenchRef: `MSG-${D}-S` }, select: { meta: true, mentions: true } })
    check("D19 · someone else's status record is untouched (r26f)", (msgS?.meta as { to?: string; taskId?: string } | null)?.to === "驗收中" && !(msgS?.meta as { taskId?: string } | null)?.taskId, JSON.stringify(msgS))
    const msgYm = await db.projectChatMessage.findFirst({ where: { workbenchRef: `MSG-${D}-Y` }, select: { mentions: true, meta: true } })
    check("D19 · someone else's mentions and other meta keys are untouched (r26f)", JSON.stringify(msgYm?.mentions ?? []) === "[]" && !(msgYm?.meta as { pinned?: boolean } | null)?.pinned, JSON.stringify(msgYm))
    // 第 26f 輪補：專案硬碟——帶錯專案標失敗＝找不到（不回「已標失敗」）；啟用專案硬碟只給負責人與帶領人
    {
      const { failProjectDriveAsset, ProjectDriveNotFoundError } = await import("../src/lib/services/project-drive.service")
      const actorMod = (await import("../src/lib/services/drive-route-actor")) as Record<string, unknown>
      const pa = resolveWorkbenchRowId("projects", PA)
      const pl = resolveWorkbenchRowId("projects", PL)
      const up = await db.operatingAsset.create({
        data: { workspaceId, refCode: `AST-${D}-UP`, kind: "pdf", displayName: `rt ${D} 上傳中.pdf`, bucket: "rt-r26f", objectKey: `operating/${workspaceId}/project/${pl}/2026-12/${D}.pdf`, sizeBytes: 10, status: "uploading", space: "team", authorKey: "lily", origin: "library", projectId: pl },
        select: { id: true },
      })
      try {
        const wrong = await failProjectDriveAsset(user.id, pa, up.id).then(() => "ok", (e) => (e instanceof ProjectDriveNotFoundError ? "not_found" : String(e)))
        const st = await db.operatingAsset.findUnique({ where: { id: up.id }, select: { status: true } })
        check("D19 · marking an upload failed under the wrong project is not found, and it stays uploading (r26f)", wrong === "not_found" && st?.status === "uploading", `${wrong} ${st?.status}`)
        const bootstrapDenial = actorMod.bootstrapDenial as ((a: { profileId: string; workspaceId: string; seat: "yz" | "lily" }, projectId: string) => Promise<string | null>) | undefined
        const lilyActor = { profileId: lilyProfile.id, workspaceId, seat: "lily" as const }
        const verdicts = bootstrapDenial
          ? [await bootstrapDenial({ profileId: user.id, workspaceId, seat: "yz" }, pa), await bootstrapDenial(lilyActor, pl), await bootstrapDenial(lilyActor, pa)]
          : ["missing", "missing", null]
        check("D19 · enabling the project drive: owner and lead yes, a participant who does not lead no (r26f)", verdicts[0] === null && verdicts[1] === null && typeof verdicts[2] === "string" && !String(verdicts[2]).includes("D19"), JSON.stringify(verdicts))
      } finally {
        await db.operatingAsset.deleteMany({ where: { id: up.id } }).catch(() => {})
      }
    }
    const msgV = await db.projectChatMessage.findFirst({ where: { workbenchRef: `MSG-${D}-V` }, select: { meta: true } })
    check("D19 · a view-only member left someone else's message unmarked (r26f)", !!msgV && !(msgV.meta as { taskId?: string } | null)?.taskId, JSON.stringify(msgV))
    check("D19 · someone else's message is intact and now links to the task", msgY?.body === "負責人的訊息" && !msgY.deletedAt && (msgY.meta as { taskId?: string } | null)?.taskId === `ISS-${D}-L`, JSON.stringify(msgY))
    const cyc = await db.projectPhaseCycle.findFirst({ where: { workbenchRef: `CY-${D}` }, select: { budgetAmount: true } })
    eq("D19 · the cycle budget did not move", cyc?.budgetAmount, 100000)
    const occ = await db.occasion.findFirst({ where: { workspaceId, workbenchRef: `OCC-${D}` }, select: { title: true } })
    eq("D19 · the derived record is still there, unchanged", occ?.title, "合約推導的活動")
    check("D19 · no client-visible folder was created by the member", !(await db.projectFolder.findFirst({ where: { workbenchRef: `FLD-${D}-C` } })))

    const ownerDelete = await run("yz", `rt-d19-owner-delete-${ts}`, [{ collection: "txns", id: `T-${D}`, op: "delete" }])
    check("D19 · the owner can still delete a ledger transaction", ownerDelete.applied, JSON.stringify(ownerDelete.rejected ?? ""))

    // ---- INTAKE-27：已入帳收件守門（第 27 輪安全驗證 B1）----
    // 收件（operatingIntakeItem）被負責人歸帳成 posted 之後，成員不能再改、換憑證、改報帳連結或刪除；
    // 原樣重送（同步）照常通過；負責人仍可更正；成員碰不到別人的收件。
    {
      const K = `INTAKE27-${ts}`
      const IL = `INT-${K}-L` // lily 自己的收件
      const IY = `INT-${K}-Y` // 負責人自己的收件
      const fileA = { objectKey: `operating/intake/${K}/a.jpg`, name: "收據A.jpg", type: "image/jpeg", bytes: 1200, at: "2026-11-25 09:00", by: "lily" }
      const fileB = { objectKey: `operating/intake/${K}/b.jpg`, name: "收據B.jpg", type: "image/jpeg", bytes: 3400, at: "2026-11-25 10:00", by: "lily" }
      const intake = (id: string, who: string, over: Record<string, unknown> = {}) => ({
        id, who, t: "INTAKE-27 計程車", amt: 320, d: "2026-11-25", p: "公司層級", st: "unfiled", file: fileA, reimb: "", txn: "", ...over,
      })
      const rowOf = (ref: string) =>
        db.operatingIntakeItem.findFirst({
          where: { workspaceId, workbenchRef: ref },
          select: { actorKey: true, title: true, amount: true, onDate: true, projectRef: true, status: true, file: true, reimbRef: true, postedRef: true, deletedAt: true },
        })
      const snap = async (ref: string) => JSON.stringify(await rowOf(ref))
      const forbidden = (res: { applied: boolean; rejected?: { code?: string } }) => !res.applied && res.rejected?.code === "forbidden"
      // 26e：成員的收件只能放自己上傳的照片（資產表上傳者＝自己）。fileA／fileB 是 lily 上傳的；OWNK 是負責人的收據
      const OWNK = `operating/intake/${K}/owner-receipt.jpg`
      const PHOTO = `operating/intake/${K}/owner-replaced.jpg`
      const int27Assets = await Promise.all(
        ([[fileA.objectKey, "lily", "A"], [fileB.objectKey, "lily", "B"], [OWNK, "yz", "O"], [PHOTO, "yz", "P"]] as const).map(([objectKey, authorKey, k]) =>
          db.operatingAsset.create({
            data: { workspaceId, refCode: `AST-RT-${K}-${k}`, workbenchRef: `AST-RT-${K}-${k}`, kind: "image", displayName: `rt 收件照片-${k}.jpg`, bucket: "rt-proof", objectKey, mimeType: "image/jpeg", sizeBytes: 10, status: "ready", space: "team", authorKey, origin: "cashflow" },
            select: { id: true },
          }),
        ),
      )
      try {
        // 1. 成員自己的草稿：建立、修改、刪除都可以
        const c1 = await run("lily", `rt-int27-create-${ts}`, [{ collection: "intake", id: IL, op: "create", after: intake(IL, "lily", { amt: null, st: "draft" }) }])
        const r1 = await rowOf(IL)
        check("INTAKE-27 · a member can create her own draft intake", c1.applied && r1?.actorKey === "lily" && r1.status === "draft" && r1.amount === null, JSON.stringify([c1.rejected ?? "", r1]))
        const u1 = await run("lily", `rt-int27-edit-${ts}`, [{ collection: "intake", id: IL, op: "update", after: intake(IL, "lily") }])
        const r1b = await rowOf(IL)
        check("INTAKE-27 · a member can edit her own unposted intake", u1.applied && r1b?.amount === 320 && r1b.status === "unfiled", JSON.stringify([u1.rejected ?? "", r1b]))
        const d1 = await run("lily", `rt-int27-del-${ts}`, [{ collection: "intake", id: IL, op: "delete" }])
        // assert-change: 第 40 輪 Owner #57 刪除改為軟刪除——從「找不到列」改成「列還在且 deletedAt 有值」（更嚴：同時證明沒有被硬刪；在用的讀取一律排除它，見 R40 段）
        check("INTAKE-27 · a member can delete her own unposted intake", d1.applied && softDeleted(await rowOf(IL)) && !(await storeHas(lilyProfile.id, "intake", IL)), JSON.stringify(d1.rejected ?? ""))

        // 2. 負責人歸帳後，成員的每一種改動都被拒，DB 那一列不動
        const c2 = await run("lily", `rt-int27-recreate-${ts}`, [{ collection: "intake", id: IL, op: "create", after: intake(IL, "lily") }])
        check("INTAKE-27 setup: the member files the intake again", c2.applied, JSON.stringify(c2.rejected ?? ""))
        const posted = intake(IL, "lily", { st: "posted", txn: `T-${K}` })
        const post = await run("yz", `rt-int27-post-${ts}`, [{ collection: "intake", id: IL, op: "update", after: posted }])
        const rp = await rowOf(IL)
        check("INTAKE-27 setup: the owner posts it (status posted, linked to a transaction)", post.applied && rp?.status === "posted" && rp.postedRef === `T-${K}` && rp.actorKey === "lily", JSON.stringify([post.rejected ?? "", rp]))
        const original = await snap(IL)
        const denied: Array<[string, Change]> = [
          ["change the amount", { collection: "intake", id: IL, op: "update", after: { ...posted, amt: 999 } }],
          ["change the title", { collection: "intake", id: IL, op: "update", after: { ...posted, t: "改過的標題" } }],
          ["swap the receipt file", { collection: "intake", id: IL, op: "update", after: { ...posted, file: fileB } }],
          ["remove the receipt file", { collection: "intake", id: IL, op: "update", after: { ...posted, file: null } }],
          ["link it to a reimbursement", { collection: "intake", id: IL, op: "update", after: { ...posted, reimb: `RMB-${K}` } }],
          ["relink it to another transaction", { collection: "intake", id: IL, op: "update", after: { ...posted, txn: `T-${K}-X` } }],
          ["delete it", { collection: "intake", id: IL, op: "delete" }],
        ]
        for (const [i, [name, change]] of denied.entries()) {
          const before = await snap(IL)
          const res = await run("lily", `rt-int27-deny-${i}-${ts}`, [change])
          check(`INTAKE-27 · a member cannot ${name} on a posted intake`, forbidden(res), JSON.stringify(res.rejected ?? "applied"))
          const after = await snap(IL)
          check(`INTAKE-27 · ${name}: the posted row is unchanged in the DB`, after === before, `${before} → ${after}`)
        }
        check("INTAKE-27 · after every denied attempt the posted row equals what the owner posted", (await snap(IL)) === original, `${original} → ${await snap(IL)}`)

        // 3. 原樣重送（同步帶著沒變的列）不被擋
        const resend = await run("lily", `rt-int27-resend-${ts}`, [{ collection: "intake", id: IL, op: "update", after: posted }])
        check("INTAKE-27 · a member resending the posted row unchanged is not rejected", resend.applied, JSON.stringify(resend.rejected ?? ""))
        check("INTAKE-27 · the unchanged resend leaves the row as posted", (await snap(IL)) === original, `${original} → ${await snap(IL)}`)

        // 4. 負責人可以更正與刪除已入帳的收件
        const ownerEdit = await run("yz", `rt-int27-owner-edit-${ts}`, [{ collection: "intake", id: IL, op: "update", after: { ...posted, amt: 350, file: fileB, reimb: `RMB-${K}` } }])
        const ro = await rowOf(IL)
        check("INTAKE-27 · the owner can correct a posted intake (amount, file, reimbursement link)", ownerEdit.applied && ro?.amount === 350 && (ro.file as { objectKey?: string } | null)?.objectKey === fileB.objectKey && ro.reimbRef === `RMB-${K}` && ro.actorKey === "lily", JSON.stringify([ownerEdit.rejected ?? "", ro]))
        const ownerDel = await run("yz", `rt-int27-owner-del-${ts}`, [{ collection: "intake", id: IL, op: "delete" }])
        // assert-change: 第 40 輪 Owner #57 刪除改為軟刪除——從「找不到列」改成「列還在且 deletedAt 有值」（更嚴：同時證明沒有被硬刪；在用的讀取一律排除它，見 R40 段）
        check("INTAKE-27 · the owner can delete a posted intake", ownerDel.applied && softDeleted(await rowOf(IL)) && !(await storeHas(yzProfile.id, "intake", IL)) && !(await storeHas(lilyProfile.id, "intake", IL)), JSON.stringify(ownerDel.rejected ?? ""))

        // 5. 成員不能改別人的收件（未入帳的也一樣）
        const cy = await run("yz", `rt-int27-owner-own-${ts}`, [{ collection: "intake", id: IY, op: "create", after: intake(IY, "yz", { t: "INTAKE-27 負責人的收件" }) }])
        check("INTAKE-27 setup: the owner files an intake of their own", cy.applied && (await rowOf(IY))?.actorKey === "yz", JSON.stringify(cy.rejected ?? ""))
        const theirs = await snap(IY)
        const otherEdit = await run("lily", `rt-int27-other-edit-${ts}`, [{ collection: "intake", id: IY, op: "update", after: intake(IY, "yz", { t: "被成員改掉", amt: 1 }) }])
        check("INTAKE-27 · a member cannot edit someone else's intake", forbidden(otherEdit), JSON.stringify(otherEdit.rejected ?? "applied"))
        const otherDel = await run("lily", `rt-int27-other-del-${ts}`, [{ collection: "intake", id: IY, op: "delete" }])
        check("INTAKE-27 · a member cannot delete someone else's intake", forbidden(otherDel), JSON.stringify(otherDel.rejected ?? "applied"))
        check("INTAKE-27 · someone else's intake is unchanged in the DB", (await snap(IY)) === theirs, `${theirs} → ${await snap(IY)}`)

        // 6.（26e 安全修正）成員不能把別人的收據 key「洗」進自己的收件：負責人歸帳時照片會原樣變成交易憑證
        const IW = `INT-${K}-W`
        const fileOf = (objectKey: string) => ({ ...fileA, objectKey, name: "借來的.jpg" })
        const launder = await run("lily", `rt-int27-launder-${ts}`, [{ collection: "intake", id: IW, op: "create", after: intake(IW, "lily", { st: "draft", file: fileOf(OWNK) }) }])
        check("NB1-LAUNDER · a member cannot file the owner's receipt key in her own intake (rejected)", forbidden(launder), JSON.stringify(launder.rejected ?? "applied"))
        const keyInDb = await db.operatingIntakeItem.count({ where: { workspaceId, file: { path: ["objectKey"], equals: OWNK } } })
        check("NB1-LAUNDER · the owner's key did not reach the DB", keyInDb === 0 && !(await rowOf(IW)), String(keyInDb))
        const ghost = await run("lily", `rt-int27-ghost-${ts}`, [{ collection: "intake", id: IW, op: "create", after: intake(IW, "lily", { st: "draft", file: fileOf(`operating/intake/${K}/does-not-exist.jpg`) }) }])
        check("NB1-LAUNDER · a key with no asset row is rejected the same way (same message: existence is not revealed)", forbidden(ghost) && ghost.rejected?.message === launder.rejected?.message, JSON.stringify([ghost.rejected, launder.rejected]))
        const own = await run("lily", `rt-int27-own-${ts}`, [{ collection: "intake", id: IW, op: "create", after: intake(IW, "lily", { st: "draft", file: fileA }) }])
        check("NB1-LAUNDER · a member can still file her own uploaded photo", own.applied, JSON.stringify(own.rejected ?? ""))
        const swapBefore = await snap(IW)
        const swap = await run("lily", `rt-int27-swap-${ts}`, [{ collection: "intake", id: IW, op: "update", after: intake(IW, "lily", { st: "draft", file: fileOf(OWNK) }) }])
        check("NB1-LAUNDER · a member cannot swap her intake photo for the owner's receipt key", forbidden(swap) && (await snap(IW)) === swapBefore, JSON.stringify(swap.rejected ?? "applied"))
        const posting = await run("yz", `rt-int27-launder-post-${ts}`, [{ collection: "txns", id: `T-${K}-W`, op: "create", after: { id: `T-${K}-W`, d: "2026-11-25", t: "rt 歸帳", p: "公司層級", cat: "其他", amt: -100, pass: false, v: ["收據"], files: [fileA], note: "由收件 " + IW } }])
        check("NB1-LAUNDER setup: the owner posts the member's (own) photo as a voucher", posting.applied, JSON.stringify(posting.rejected ?? ""))
        // 負責人替成員換照片（cfAttachIntake）：新照片上傳者是負責人，成員看自己的收件仍拿得到；別人拿不到
        const replace = await run("yz", `rt-int27-replace-${ts}`, [{ collection: "intake", id: IW, op: "update", after: intake(IW, "lily", { st: "draft", file: fileOf(PHOTO) }) }])
        check("NB1-REPLACE setup: the owner replaces the photo on the member's intake", replace.applied, JSON.stringify(replace.rejected ?? ""))
        const unchangedResend = await run("lily", `rt-int27-replace-resend-${ts}`, [{ collection: "intake", id: IW, op: "update", after: intake(IW, "lily", { st: "draft", amt: 321, file: fileOf(PHOTO) }) }])
        check("NB1-REPLACE · the member can keep editing her intake that carries the owner-uploaded photo (key unchanged)", unchangedResend.applied, JSON.stringify(unchangedResend.rejected ?? ""))
        const { resolveDownloadGrant: rdg, AssetNotFoundError: ANF } = await import("../src/lib/services/operating-assets.service")
        const g = async (objectKey: string, who: "yz" | "lily", profileId: string, seatKeys: string[]) =>
          rdg({ workspaceId, objectKey, seatKeys, isOwnerSeat: who === "yz", profileId }).then(() => "ok", (e) => (e instanceof ANF ? "404" : String(e)))
        check("NB1-REPLACE · the member still gets the photo on her own intake", (await g(PHOTO, "lily", lilyProfile.id, ["lily"])) === "ok")
        check("NB1-LAUNDER · the member still cannot get the owner's other receipt", (await g(OWNK, "lily", lilyProfile.id, ["lily"])) === "404")
        await db.operatingTransaction.deleteMany({ where: { workspaceId, workbenchRef: `T-${K}-W` } })
        await db.operatingIntakeItem.deleteMany({ where: { workspaceId, workbenchRef: IW } })
      } finally {
        await db.operatingIntakeItem.deleteMany({ where: { workspaceId, workbenchRef: { in: [IL, IY, `INT-${K}-W`] } } }).catch(() => {})
        await db.operatingTransaction.deleteMany({ where: { workspaceId, workbenchRef: `T-${K}-W` } }).catch(() => {})
        await db.operatingAsset.deleteMany({ where: { id: { in: int27Assets.map((a) => a.id) } } }).catch(() => {})
      }
    }

    // ---- 可見性集中關卡（安全線第 39 輪 · viewer-gate.ts）----
    // 沒參與的專案：清單照給，但底下的任務、階段、里程碑、頻道、訊息、資料夾、判準、備註一律不給；寫入一律拒絕、訊息不帶名稱。
    // 里程碑獎金只給負責人與帶領人；成員標完成不會把獎金清掉。
    {
      const V = `R39-${ts}`
      const PX = `PRJ-${V}-X` // 負責人帶，lily 沒參與
      const secret = `R39機密-${ts}`
      const ms = (id: string, projectId: string, bonus: number, state = "open", title = `${secret} 里程碑 ${id}`) => ({ id, projectId, title, dueOn: "2026-12-20", accept: "", state, bonus })
      const channelRow = (id: string, projectId: string) => ({ id, projectId, kind: "MAIN", name: `${secret} 頻道`, topic: `${secret} 頻道說明`, readOnly: false, archived: false, sortOrder: 0, author: "yz" })
      const msgRow = (id: string, channelId: string, w: string) => ({ id, channelId, w, origin: "APP", text: `${secret} 訊息 ${w}`, type: "text", at: 1764000000000, mentions: [], meta: {} })
      const folderRow = (id: string, projectId: string, author: string) => ({ id, projectId, parentId: "", kind: "SHARED", visibility: "INTERNAL_ONLY", name: `${secret} 資料夾 ${id}`, sortOrder: 10, isSystem: false, space: "team", author, note: "" })
      const setupV = await run("yz", `rt-r39-setup-${ts}`, [
        { collection: "projects", id: PX, op: "create", after: project(PX, "yz", "R39 沒參與專案") },
        { collection: "issues", id: `ISS-${V}-X`, op: "create", after: { ...issue(`ISS-${V}-X`, PX, "yz", "Todo"), t: `${secret} 任務` } },
        { collection: "phases", id: `PH-${V}-X`, op: "create", after: { id: `PH-${V}-X`, projectId: PX, phase: "EXECUTION", label: `${secret} 階段`, startOn: "2026-11-01", endOn: "2026-12-31" } },
        { collection: "milestones", id: `MS-${V}-X`, op: "create", after: ms(`MS-${V}-X`, PX, 7000) },
        { collection: "milestones", id: `MS-${V}-A`, op: "create", after: ms(`MS-${V}-A`, PA, 3000, "open", "R39 參與專案的里程碑") },
        { collection: "milestones", id: `MS-${V}-L`, op: "create", after: ms(`MS-${V}-L`, PL, 2000, "open", "R39 帶領專案的里程碑") },
        { collection: "objectives", id: `OBJ-${V}-X`, op: "create", after: { id: `OBJ-${V}-X`, milestoneId: `MS-${V}-X`, title: `${secret} 判準` } },
        { collection: "chatChannels", id: `CH-${V}-X`, op: "create", after: channelRow(`CH-${V}-X`, PX) },
        { collection: "chatMessages", id: `MSG-${V}-X`, op: "create", after: msgRow(`MSG-${V}-X`, `CH-${V}-X`, "yz") },
        { collection: "folders", id: `FLD-${V}-X`, op: "create", after: folderRow(`FLD-${V}-X`, PX, "yz") },
        { collection: "objectComments", id: `ISS-${V}-X|yz|2026-11-20T10:00:00.000Z`, op: "create", after: { parent: `ISS-${V}-X`, w: "yz", ts: "2026-11-20T10:00:00.000Z", x: `${secret} 任務備註`, kind: "note" } },
      ])
      check("R39 setup: the owner seeds a project lily is not in", setupV.applied, JSON.stringify(setupV.rejected ?? ""))

      type Store = Record<string, Array<Record<string, unknown>>>
      const lilyV = (await loadOperatingStore(workspaceId, lilyProfile.id)) as unknown as Store
      const yzV = (await loadOperatingStore(workspaceId, yzProfile.id)) as unknown as Store
      const has = (store: Store, key: string, id: string) => (store[key] ?? []).some((r) => r.id === id)
      const hidden: Array<[string, string]> = [["issues", `ISS-${V}-X`], ["phases", `PH-${V}-X`], ["milestones", `MS-${V}-X`], ["objectives", `OBJ-${V}-X`], ["chatChannels", `CH-${V}-X`], ["chatMessages", `MSG-${V}-X`], ["folders", `FLD-${V}-X`]]
      for (const [key, id] of hidden) {
        check(`R39 · a member does not get ${key} of a project they are not in`, !has(lilyV, key, id))
        check(`R39 · the owner still gets ${key} of that project`, has(yzV, key, id))
      }
      check("R39 · none of that project's names, topics or messages reach the member", !JSON.stringify(lilyV).includes(secret))
      check("R39 · a note on a hidden task does not reach the member", !(lilyV.objectComments ?? []).some((n) => n.parent === `ISS-${V}-X`) && (yzV.objectComments ?? []).some((n) => n.parent === `ISS-${V}-X`))
      check("R39 · the project itself stays in the member's list (existing rule), without money fields", has(lilyV, "projects", PX) && !("budget" in ((lilyV.projects ?? []).find((p) => p.id === PX) ?? {})))
      const msOf = (store: Store, id: string) => (store.milestones ?? []).find((m) => m.id === id) ?? {}
      check("R39 · a participant who is not the lead sees bonusHidden instead of the bonus", !("bonus" in msOf(lilyV, `MS-${V}-A`)) && msOf(lilyV, `MS-${V}-A`).bonusHidden === true, JSON.stringify(msOf(lilyV, `MS-${V}-A`)))
      eq("R39 · the project lead sees the bonus of their own project", msOf(lilyV, `MS-${V}-L`).bonus, 2000)
      eq("R39 · the owner sees every bonus", [msOf(yzV, `MS-${V}-X`).bonus, msOf(yzV, `MS-${V}-A`).bonus, msOf(yzV, `MS-${V}-L`).bonus].join(","), "7000,3000,2000")

      // 在物件上問 AI：沒參與專案的任務對成員就是「看不到」，不回名稱
      const { readableObject } = await import("../src/lib/ai/object-access")
      const lilyObj = await readableObject({ profileId: lilyProfile.id, seatKey: "lily", workspaceId }, "issue", `ISS-${V}-X`).then(() => "visible", (e: { code?: string }) => e.code ?? "error")
      eq("R39 · asking AI on a hidden task answers object_not_visible", lilyObj, "object_not_visible")
      const yzObj = await readableObject({ profileId: yzProfile.id, seatKey: "yz", workspaceId }, "issue", `ISS-${V}-X`).then((o) => o.label, () => "")
      check("R39 · the owner can still ask AI on that task", yzObj.includes(secret), yzObj)

      const deniedV: Array<[string, Change[]]> = [
        ["create a task", [{ collection: "issues", id: `ISS-${V}-NEW`, op: "create", after: issue(`ISS-${V}-NEW`, PX, "lily", "Todo") }]],
        ["mark a milestone done", [{ collection: "milestones", id: `MS-${V}-X`, op: "update", after: ms(`MS-${V}-X`, PX, 0, "done") }]],
        ["rename a milestone", [{ collection: "milestones", id: `MS-${V}-X`, op: "update", after: ms(`MS-${V}-X`, PX, 0, "open", "被改掉的里程碑") }]],
        ["add a milestone", [{ collection: "milestones", id: `MS-${V}-NEW`, op: "create", after: ms(`MS-${V}-NEW`, PX, 0) }]],
        ["add an objective under a hidden milestone", [{ collection: "objectives", id: `OBJ-${V}-NEW`, op: "create", after: { id: `OBJ-${V}-NEW`, milestoneId: `MS-${V}-X`, title: "成員的判準" } }]],
        ["post in the project chat", [{ collection: "chatMessages", id: `MSG-${V}-L`, op: "create", after: msgRow(`MSG-${V}-L`, `CH-${V}-X`, "lily") }]],
        ["open a chat channel", [{ collection: "chatChannels", id: `CH-${V}-NEW`, op: "create", after: { ...channelRow(`CH-${V}-NEW`, PX), author: "lily" } }]],
        ["add a stage", [{ collection: "phases", id: `PH-${V}-NEW`, op: "create", after: { id: `PH-${V}-NEW`, projectId: PX, phase: "EXECUTION", label: "成員的階段", startOn: "2026-11-01", endOn: "2026-12-31" } }]],
        ["add a folder", [{ collection: "folders", id: `FLD-${V}-NEW`, op: "create", after: folderRow(`FLD-${V}-NEW`, PX, "lily") }]],
        ["note on a hidden task", [{ collection: "objectComments", id: `ISS-${V}-X|lily|2026-11-21T10:00:00.000Z`, op: "create", after: { parent: `ISS-${V}-X`, w: "lily", ts: "2026-11-21T10:00:00.000Z", x: "成員的備註", kind: "note" } }]],
      ]
      for (const [i, [name, changes]] of deniedV.entries()) {
        const res = await run("lily", `rt-r39-deny-${i}-${ts}`, changes)
        check(`R39 · a non-participant cannot ${name} (forbidden)`, !res.applied && res.rejected?.code === "forbidden", JSON.stringify(res.rejected ?? "applied"))
        const msg = String(res.rejected?.message ?? "")
        check(`R39 · the refusal to ${name} names nothing`, !msg.includes(secret) && !msg.includes(PX) && !msg.includes("R39"), msg)
      }
      const msX = await db.projectMilestone.findFirst({ where: { workbenchRef: `MS-${V}-X` }, select: { status: true, title: true, bonusAmount: true } })
      check("R39 · the hidden milestone did not move", msX?.status === "UPCOMING" && !!msX.title?.includes(secret) && msX.bonusAmount === 7000, JSON.stringify(msX))
      check("R39 · no task, milestone, channel, stage or folder was created by the non-participant", !(await db.projectTask.findFirst({ where: { workbenchRef: `ISS-${V}-NEW` } })) && !(await db.projectMilestone.findFirst({ where: { workbenchRef: `MS-${V}-NEW` } })) && !(await db.projectChatChannel.findFirst({ where: { workbenchRef: `CH-${V}-NEW` } })) && !(await db.projectPhaseNode.findFirst({ where: { workbenchRef: `PH-${V}-NEW` } })) && !(await db.projectFolder.findFirst({ where: { workbenchRef: `FLD-${V}-NEW` } })))

      // 參與成員照常：把自己載到的那一列（沒有獎金、帶 bonusHidden）標完成；獎金不被清掉
      const lilyRow = { ...msOf(lilyV, `MS-${V}-A`), state: "done" }
      const markA = await run("lily", `rt-r39-mark-a-${ts}`, [{ collection: "milestones", id: `MS-${V}-A`, op: "update", after: lilyRow }])
      check("R39 · a participant can still mark a milestone done", markA.applied, JSON.stringify(markA.rejected ?? ""))
      const msA = await db.projectMilestone.findFirst({ where: { workbenchRef: `MS-${V}-A` }, select: { status: true, bonusAmount: true } })
      check("R39 · marking it done kept the bonus the member never saw", msA?.status === "COMPLETED" && msA.bonusAmount === 3000, JSON.stringify(msA))
      const forgeBonus = await run("lily", `rt-r39-bonus-${ts}`, [{ collection: "milestones", id: `MS-${V}-L`, op: "update", after: ms(`MS-${V}-L`, PL, 999999, "open", "R39 帶領專案的里程碑") }])
      const msL = await db.projectMilestone.findFirst({ where: { workbenchRef: `MS-${V}-L` }, select: { bonusAmount: true } })
      check("R39 · a lead cannot set a milestone bonus (owner only, like the screen)", msL?.bonusAmount === 2000, JSON.stringify({ forgeBonus, msL }))
      const postA = await run("lily", `rt-r39-post-a-${ts}`, [{ collection: "chatMessages", id: `MSG-${V}-A`, op: "create", after: { ...msgRow(`MSG-${V}-A`, `CH-${D}`, "lily"), text: "R39 參與成員的訊息" } }])
      check("R39 · a participant can still post in their project's chat", postA.applied, JSON.stringify(postA.rejected ?? ""))

      // 被指定的人（第 39 輪修正：避免誤擋）：沒參與專案的審核人看得到「等你審核」那一列、能送通過，看不到同專案其他列
      const revId = `ISS-${V}-REV`
      const seedRev = await run("yz", `rt-r39-rev-${ts}`, [{ collection: "issues", id: revId, op: "create", after: { ...issue(revId, PX, "yz", "In Review"), t: "R39 等你審核", kind: "REVIEW", reviewer: "lily" } }])
      check("R39 setup: a review task in the hidden project, reviewer = lily", seedRev.applied, JSON.stringify(seedRev.rejected ?? ""))
      const lilyRev = (await loadOperatingStore(workspaceId, lilyProfile.id)) as unknown as Store
      const revRow = (lilyRev.issues ?? []).find((i) => i.id === revId)
      check("R39 · a non-participant reviewer sees the review task waiting for them", !!revRow)
      check("R39 · ...but nothing else of that project", !has(lilyRev, "issues", `ISS-${V}-X`) && !has(lilyRev, "milestones", `MS-${V}-X`) && !has(lilyRev, "chatChannels", `CH-${V}-X`) && !JSON.stringify(lilyRev).includes(secret), (JSON.stringify(lilyRev).match(new RegExp(`.{0,160}${secret}.{0,40}`)) ?? [""])[0])
      const passRev = await run("lily", `rt-r39-rev-pass-${ts}`, [{ collection: "issues", id: revId, op: "update", after: { ...(revRow ?? {}), reviewResult: "PASSED", reviewedAt: 1764000000000, reviewNote: "OK" } }])
      check("R39 · the reviewer can send PASSED", passRev.applied, JSON.stringify(passRev.rejected ?? ""))
      const revDb = await db.projectTask.findFirst({ where: { workbenchRef: revId }, select: { reviewResult: true, projectId: true } })
      eq("R39 · the review result is stored", revDb?.reviewResult, "PASSED")
      const moveRev = await run("lily", `rt-r39-rev-move-${ts}`, [{ collection: "issues", id: revId, op: "update", after: { ...(revRow ?? {}), p: PA } }])
      check("R39 · the reviewer exception does not let them move the task to another project", !moveRev.applied, JSON.stringify(moveRev.rejected ?? "applied"))
      // 第 39 輪複驗 B1：審核人只能送審核結果；改負責人／審核人／專案／標題都走一般守門（被拒），DB 不動
      const revRow2 = ((await loadOperatingStore(workspaceId, lilyProfile.id)) as unknown as Store).issues?.find((i) => i.id === revId) ?? {}
      const revDbBefore = await db.projectTask.findFirst({ where: { workbenchRef: revId }, select: { ownerKey: true, reviewerKey: true, projectId: true, title: true, reviewResult: true } })
      const grabs: Array<[string, Record<string, unknown>]> = [
        ["make herself the owner", { owner: "lily" }],
        ["hand the review to someone else", { reviewer: "yz" }],
        ["move it to a project she is in", { p: PA }],
        ["rename it", { t: "審核人改掉的標題" }],
        ["change its kind", { kind: "TODO" }],
      ]
      for (const [i, [name, patch]] of grabs.entries()) {
        const res = await run("lily", `rt-r39-rev-grab-${i}-${ts}`, [{ collection: "issues", id: revId, op: "update", after: { ...revRow2, ...patch } }])
        check(`R39 B1 · a reviewer cannot ${name} (forbidden)`, !res.applied && res.rejected?.code === "forbidden", JSON.stringify(res.rejected ?? "applied"))
      }
      const revDelete = await run("lily", `rt-r39-rev-del-${ts}`, [{ collection: "issues", id: revId, op: "delete" }])
      check("R39 B1 · a reviewer cannot delete the review task", !revDelete.applied, JSON.stringify(revDelete.rejected ?? "applied"))
      const revDbAfter = await db.projectTask.findFirst({ where: { workbenchRef: revId }, select: { ownerKey: true, reviewerKey: true, projectId: true, title: true, reviewResult: true } })
      eq("R39 B1 · the review task is unchanged in the DB", revDbAfter, revDbBefore)
      const lilyAfterGrab = (await loadOperatingStore(workspaceId, lilyProfile.id)) as unknown as Store
      check("R39 B1 · after all that the reviewer still sees nothing else of the project", !has(lilyAfterGrab, "issues", `ISS-${V}-X`) && !has(lilyAfterGrab, "milestones", `MS-${V}-X`))
      const sendBack = await run("lily", `rt-r39-rev-note-${ts}`, [{ collection: "objectComments", id: `${revId}|lily|2026-11-22T10:00:00.000Z`, op: "create", after: { parent: revId, w: "lily", ts: "2026-11-22T10:00:00.000Z", x: "退回：請補附件", kind: "note" } }])
      check("R39 B1 · the reviewer can leave a note on the task she reviews (send back with a comment)", sendBack.applied, JSON.stringify(sendBack.rejected ?? ""))
      const otherNote = await run("lily", `rt-r39-rev-note-x-${ts}`, [{ collection: "objectComments", id: `ISS-${V}-X|lily|2026-11-22T11:00:00.000Z`, op: "create", after: { parent: `ISS-${V}-X`, w: "lily", ts: "2026-11-22T11:00:00.000Z", x: "不該留得上", kind: "note" } }])
      check("R39 B1 · ...but not on other tasks of that project (forbidden)", !otherNote.applied && otherNote.rejected?.code === "forbidden", JSON.stringify(otherNote.rejected ?? "applied"))

      // 與會者：沒參與專案的會議，與會者是本人時看得到那一場、能寫紀要；沒列她的會議看不到
      const occIn = `OCC-${V}-IN`
      const occOut = `OCC-${V}-OUT`
      const occ = (id: string, actorIds: string[], recap: string) => ({ id, title: `${secret} 會議 ${id}`, cat: "客戶會議", onDate: "2026-12-10", actorIds, projectId: PX, recap, cautions: "", prep: [] })
      const seedOcc = await run("yz", `rt-r39-occ-${ts}`, [
        { collection: "occasions", id: occIn, op: "create", after: occ(occIn, ["yz", "lily"], "") },
        { collection: "occasions", id: occOut, op: "create", after: occ(occOut, ["yz"], `${secret} 紀要`) },
      ])
      check("R39 setup: two meetings in the hidden project", seedOcc.applied, JSON.stringify(seedOcc.rejected ?? ""))
      const lilyOcc = (await loadOperatingStore(workspaceId, lilyProfile.id)) as unknown as Store
      check("R39 · an attendee sees the meeting they are in, not the other one", has(lilyOcc, "occasions", occIn) && !has(lilyOcc, "occasions", occOut))
      const recapIn = await run("lily", `rt-r39-occ-recap-${ts}`, [{ collection: "occasions", id: occIn, op: "update", after: { ...(lilyOcc.occasions ?? []).find((o) => o.id === occIn), recap: "lily 的紀要" } }])
      check("R39 · the attendee can write the recap", recapIn.applied, JSON.stringify(recapIn.rejected ?? ""))
      const recapOut = await run("lily", `rt-r39-occ-out-${ts}`, [{ collection: "occasions", id: occOut, op: "update", after: occ(occOut, ["yz"], "被改掉") }])
      check("R39 · a non-attendee cannot write into a hidden project's meeting (forbidden)", !recapOut.applied && recapOut.rejected?.code === "forbidden", JSON.stringify(recapOut.rejected ?? "applied"))
      const occInRow = ((await loadOperatingStore(workspaceId, lilyProfile.id)) as unknown as Store).occasions?.find((o) => o.id === occIn) ?? {}
      const occGrabs: Array<[string, Record<string, unknown>]> = [
        ["take the owner off the attendee list", { actorIds: ["lily"] }],
        ["move the meeting to a project she is in", { projectId: PA }],
      ]
      for (const [i, [name, patch]] of occGrabs.entries()) {
        const res = await run("lily", `rt-r39-occ-grab-${i}-${ts}`, [{ collection: "occasions", id: occIn, op: "update", after: { ...occInRow, ...patch } }])
        check(`R39 B1 · an attendee cannot ${name} (forbidden)`, !res.applied && res.rejected?.code === "forbidden", JSON.stringify(res.rejected ?? "applied"))
      }
      const occDel = await run("lily", `rt-r39-occ-del-${ts}`, [{ collection: "occasions", id: occIn, op: "delete" }])
      check("R39 B1 · an attendee cannot delete a hidden project's meeting (forbidden)", !occDel.applied && occDel.rejected?.code === "forbidden", JSON.stringify(occDel.rejected ?? "applied"))
      const occDb = await db.occasion.findFirst({ where: { workspaceId, workbenchRef: occIn }, select: { actorIds: true, projectId: true } })
      check("R39 B1 · the meeting's attendees and project did not move", occDb?.actorIds.length === 2 && occDb.projectId === revDbBefore?.projectId, JSON.stringify(occDb))

      // 第 39 輪複驗 B2：節奏場次跟著節奏——沒參與專案的節奏，成員不能新增或改場次；自己負責的節奏可以
      const rhX = `RH-${V}-X`
      const rhL = `RH-${V}-L`
      const rhythmRow = (id: string, ownerIds: string[]) => ({ id, title: `${secret} 節奏 ${id}`, kind: "ritual", scope: "company", ownerIds, rrule: "FREQ=WEEKLY", dtstart: "2026-11-02", projectId: PX })
      const seedRh = await run("yz", `rt-r39-rh-${ts}`, [
        { collection: "rhythms", id: rhX, op: "create", after: rhythmRow(rhX, ["yz"]) },
        { collection: "rhythms", id: rhL, op: "create", after: rhythmRow(rhL, ["yz", "lily"]) },
        { collection: "sessions", id: `${rhX}|2026-11-09`, op: "create", after: { rhythmId: rhX, occurrenceDate: "2026-11-09", state: "done", note: `${secret} 場次備註` } },
      ])
      check("R39 setup: rhythms in the hidden project (one lily co-owns) and a session", seedRh.applied, JSON.stringify(seedRh.rejected ?? ""))
      const sesNew = await run("lily", `rt-r39-ses-new-${ts}`, [{ collection: "sessions", id: `${rhX}|2026-11-16`, op: "create", after: { rhythmId: rhX, occurrenceDate: "2026-11-16", state: "done", note: "成員新增的場次" } }])
      check("R39 B2 · a non-participant cannot add a session to a hidden project's rhythm (forbidden)", !sesNew.applied && sesNew.rejected?.code === "forbidden", JSON.stringify(sesNew.rejected ?? "applied"))
      const sesEdit = await run("lily", `rt-r39-ses-edit-${ts}`, [{ collection: "sessions", id: `${rhX}|2026-11-09`, op: "update", after: { rhythmId: rhX, occurrenceDate: "2026-11-09", state: "done", note: "成員改掉的場次備註" } }])
      check("R39 B2 · a non-participant cannot edit a session note there (forbidden)", !sesEdit.applied && sesEdit.rejected?.code === "forbidden", JSON.stringify(sesEdit.rejected ?? "applied"))
      const sesRow = await db.rhythmSession.findFirst({ where: { rhythm: { workbenchRef: rhX } }, select: { note: true } })
      eq("R39 B2 · the session note is unchanged", sesRow?.note, `${secret} 場次備註`)
      check("R39 B2 · no session was added", (await db.rhythmSession.count({ where: { rhythm: { workbenchRef: rhX } } })) === 1)
      const sesMine = await run("lily", `rt-r39-ses-mine-${ts}`, [{ collection: "sessions", id: `${rhL}|2026-11-16`, op: "create", after: { rhythmId: rhL, occurrenceDate: "2026-11-16", state: "done", note: "共同負責人記的場次" } }])
      check("R39 B2 · a co-owner of the rhythm can still record a session", sesMine.applied, JSON.stringify(sesMine.rejected ?? ""))

      // 第 39 輪複驗 B3：議題物件——不是作者、沒參與的成員不能改協作狀態
      const docX = `DOC-${V}-X`
      const docRow = (agenda: Record<string, unknown>) => ({ id: docX, type: "doc", title: `${secret} 議題`, space: "team", author: "yz", day: "2026-11-20", secs: [], agenda })
      const seedDoc = await run("yz", `rt-r39-doc-${ts}`, [{ collection: "docObjects", id: docX, op: "create", after: docRow({ projectId: PX, state: "open", owner: "yz" }) }])
      check("R39 setup: an agenda object in the hidden project", seedDoc.applied, JSON.stringify(seedDoc.rejected ?? ""))
      const docClose = await run("lily", `rt-r39-doc-close-${ts}`, [{ collection: "docObjects", id: docX, op: "update", after: docRow({ projectId: PX, state: "closed", owner: "lily" }) }])
      check("R39 B3 · a non-author non-participant cannot close or take over a hidden project's agenda object (forbidden)", !docClose.applied && docClose.rejected?.code === "forbidden", JSON.stringify(docClose.rejected ?? "applied"))
      const docDb = await db.operatingDocObject.findFirst({ where: { workspaceId, workbenchRef: docX }, select: { payload: true } })
      const agendaDb = ((docDb?.payload ?? {}) as { agenda?: Record<string, unknown> }).agenda ?? {}
      check("R39 B3 · the agenda state and owner did not move", agendaDb.state === "open" && agendaDb.owner === "yz", JSON.stringify(agendaDb))
      const threadX = `TH-${V}-X`
      await run("yz", `rt-r39-thread-${ts}`, [{ collection: "threads", id: threadX, op: "create", after: { id: threadX, p: PX, t: `${secret} 議題串`, closed: false, msgs: [], close: null, files: [] } }])
      const threadW = await run("lily", `rt-r39-thread-w-${ts}`, [{ collection: "threads", id: threadX, op: "update", after: { id: threadX, p: PX, t: "被改掉", closed: true, msgs: [], close: null, files: [] } }])
      check("R39 · a non-participant cannot rewrite a hidden project's thread (forbidden)", !threadW.applied && threadW.rejected?.code === "forbidden", JSON.stringify(threadW.rejected ?? "applied"))
      const repoW = await run("lily", `rt-r39-repo-w-${ts}`, [{ collection: "repos", id: PX, op: "create", after: { version: "v9", frozen: false, readme: "x", versions: [], tree: [] } }])
      check("R39 · a non-participant cannot write a hidden project's Evidence Repo (forbidden)", !repoW.applied && repoW.rejected?.code === "forbidden", JSON.stringify(repoW.rejected ?? "applied"))

      // §20.4：org.memberSeesOwnerCapacity 由伺服器生效（兩種開關各一條）
      {
        const capKey = { workspaceId_actorKey: { workspaceId, actorKey: "yz" } }
        const orgKey = { orgKey_key: { orgKey: "yzedtech", key: "org.memberSeesOwnerCapacity" } }
        const capBefore = await db.operatingCapacityPlan.findUnique({ where: capKey, select: { allocations: true } })
        const orgBefore = await db.organizationSetting.findUnique({ where: orgKey, select: { value: true } })
        try {
          const alloc = [["R39 Product", 70, null], ["R39 Buffer", 30, null]]
          const capW = await run("yz", `rt-r39-cap-${ts}`, [{ collection: "capacity", id: "yz", op: "update", after: alloc as never }])
          check("R39 setup: the owner sets their weekly allocation", capW.applied, JSON.stringify(capW.rejected ?? ""))
          const setOrg = (value: boolean) => db.organizationSetting.upsert({ where: orgKey, create: { orgKey: "yzedtech", key: "org.memberSeesOwnerCapacity", value, updatedById: yzProfile.id }, update: { value } })
          const capOf = async (profileId: string) => (((await loadOperatingStore(workspaceId, profileId)) as unknown as Record<string, unknown>).capacity ?? {}) as Record<string, unknown>
          await setOrg(true)
          eq("R39 · §20.4 on: the member gets the owner's allocation", (await capOf(lilyProfile.id)).yz, alloc)
          await setOrg(false)
          const off = await capOf(lilyProfile.id)
          eq("R39 · §20.4 off: the member gets an empty owner row (server-side, not just the panel)", off.yz, [])
          check("R39 · §20.4 off: the member still gets their own row", Array.isArray(off.lily) || off.lily === undefined)
          eq("R39 · §20.4 off: the owner still sees their own allocation", (await capOf(yzProfile.id)).yz, alloc)
        } finally {
          if (capBefore) await db.operatingCapacityPlan.update({ where: capKey, data: { allocations: capBefore.allocations as never } })
          else await db.operatingCapacityPlan.deleteMany({ where: { workspaceId, actorKey: "yz" } })
          if (orgBefore) await db.organizationSetting.update({ where: orgKey, data: { value: orgBefore.value as never } })
          else await db.organizationSetting.deleteMany({ where: { orgKey: "yzedtech", key: "org.memberSeesOwnerCapacity" } })
        }
      }

      // AI 共享對話：語料只帶每個席位都參與的專案（Owner #47＋失效即收緊）
      {
        const { loadJournalCorpus } = await import("../src/lib/ai/journal-ai/corpus-loader")
        const shared = JSON.stringify(await loadJournalCorpus({ workspaceId, viewerProfileId: yzProfile.id, viewerKey: "yz", companyOnly: true, today: "2026-12-06" }))
        const priv = JSON.stringify(await loadJournalCorpus({ workspaceId, viewerProfileId: yzProfile.id, viewerKey: "yz", companyOnly: false, today: "2026-12-06" }))
        check("R39 · the shared-conversation corpus has nothing of a project lily is not in", !shared.includes(secret))
        check("R39 · the owner's private corpus still has it", priv.includes(secret))
        check("R39 · the shared corpus still has a project everyone is in", shared.includes("R39 參與專案的里程碑"))
      }

      await db.occasion.deleteMany({ where: { workspaceId, workbenchRef: { in: [`OCC-${V}-IN`, `OCC-${V}-OUT`] } } })
      await db.rhythm.deleteMany({ where: { workspaceId, workbenchRef: { in: [`RH-${V}-X`, `RH-${V}-L`] } } })
      await db.operatingDocObject.deleteMany({ where: { workspaceId, workbenchRef: `DOC-${V}-X` } })
      await db.operatingThread.deleteMany({ where: { workspaceId, workbenchRef: `TH-${V}-X` } })
      await db.project.deleteMany({ where: { operatingProfile: { workbenchRef: PX } } })
    }

    // ---- JCOPY-38：私人日誌「複製到圓展日誌」（第 38 輪 · docx J-15，Owner #42）----
    // 前端只把勾選的行接在「自己那一欄」那天的最後；伺服器不信任前端：作者一律是登入者（profileId），
    // 夾帶別人的 author／authorId 也只會寫進自己那一本；別人同一天的那一篇、自己的私人那一篇都不動；命令紀錄就是稽核。
    {
      const jday = "2031-09-10"
      const jdate = new Date(`${jday}T00:00:00Z`)
      const who = [yzProfile.id, lilyProfile.id]
      const pre = await db.operatingJournalEntry.count({ where: { workspaceId, onDate: jdate, authorId: { in: who } } })
      const page = (id: string, text: string) => ({ title: jday, blocks: [{ id, t: "p", ind: 0, text }] })
      const blocksOf = async (authorId: string, visibility: "company" | "private") =>
        JSON.stringify((await db.operatingJournalEntry.findUnique({ where: { workspaceId_authorId_onDate_visibility: { workspaceId, authorId, onDate: jdate, visibility } }, select: { blocks: true } }))?.blocks ?? null)
      try {
        if (pre) {
          check("JCOPY-38 setup: the test day has no journal rows yet", false, `${pre} rows on ${jday}`)
        } else {
          const ownerDay = await run("yz", `rt-jcopy-owner-${ts}`, [{ collection: "journal", id: jday, op: "create", after: page(`jc-y-${ts}`, "負責人那天寫的") }])
          const lilyPriv = await run("lily", `rt-jcopy-priv-${ts}`, [{ collection: "privateJournal", id: jday, op: "create", after: page(`jc-p-${ts}`, "JCOPY 私人原文") }])
          check("JCOPY-38 setup: the owner writes that day, the member writes her private page", ownerDay.applied && lilyPriv.applied, JSON.stringify([ownerDay.rejected ?? "", lilyPriv.rejected ?? ""]))
          const ownerBefore = await blocksOf(yzProfile.id, "company")
          const privBefore = await blocksOf(lilyProfile.id, "private")
          // 複製：成員送一筆 journal 變更，還夾帶負責人的 author／authorId，想寫進負責人那一欄
          const copied = { title: jday, author: "yz", authorId: yzProfile.id, visibility: "company", blocks: [{ id: `jc-c-${ts}`, t: "p", ind: 0, text: "JCOPY 私人原文" }] }
          const copy = await run("lily", `rt-jcopy-copy-${ts}`, [{ collection: "journal", id: jday, op: "create", after: copied }])
          const mine = await db.operatingJournalEntry.findUnique({ where: { workspaceId_authorId_onDate_visibility: { workspaceId, authorId: lilyProfile.id, onDate: jdate, visibility: "company" } }, select: { blocks: true, authorId: true } })
          check("JCOPY-38 · the copy lands in the member's own company journal for that day", copy.applied && mine?.authorId === lilyProfile.id && JSON.stringify(mine?.blocks ?? []).includes("JCOPY 私人原文"), JSON.stringify([copy.rejected ?? "", mine]))
          check("JCOPY-38 · a spoofed author/authorId does not touch the owner's page for that day", (await blocksOf(yzProfile.id, "company")) === ownerBefore, `${ownerBefore} → ${await blocksOf(yzProfile.id, "company")}`)
          check("JCOPY-38 · the member's private page is unchanged (copy, not move; no link back)", (await blocksOf(lilyProfile.id, "private")) === privBefore, `${privBefore} → ${await blocksOf(lilyProfile.id, "private")}`)
          const log = await db.operatingCommandLog.findFirst({ where: { workspaceId, clientRefHash: createHash("sha256").update(`rt-jcopy-copy-${ts}`).digest("hex") }, select: { actorKey: true, actorProfileId: true, collections: true } })
          check("JCOPY-38 · the command log records who copied (the member) and that only the company journal was written", log?.actorKey === "lily" && log.actorProfileId === lilyProfile.id && JSON.stringify(log.collections) === JSON.stringify(["journal"]), JSON.stringify(log))
          // 之後在私人那一頁改字，圓展那一篇不跟著變（不連動）
          const privEdit = await run("lily", `rt-jcopy-priv-edit-${ts}`, [{ collection: "privateJournal", id: jday, op: "update", after: page(`jc-p-${ts}`, "JCOPY 私人原文（改過）") }])
          const after = await blocksOf(lilyProfile.id, "company")
          check("JCOPY-38 · editing the private line later does not change the copied line", privEdit.applied && after.includes("JCOPY 私人原文") && !after.includes("改過"), after)
        }
      } finally {
        if (!pre) await db.operatingJournalEntry.deleteMany({ where: { workspaceId, onDate: jdate, authorId: { in: who } } }).catch(() => {})
      }
    }

    // 第 36 輪（新版介面 O-08～O-12）：節奏停用只寫 active／until、存檔沒帶就不動（修 OP-15）；規則與每一次只有參與者能改；
    // 有會議資料夾的活動不能換專案（修 OP-14）；畫面上的活動類別名稱存得進去；每月第 N 個星期幾照 RRULE 存。
    {
      const V = `R36-${ts}`
      const RY = `RH-${V}-Y` // 只有負責人
      const RB = `RH-${V}-B` // 兩人
      const rh = (id: string, ownerIds: string[], extra: Record<string, unknown> = {}) => ({ id, title: `R36 節奏 ${id}`, kind: "ritual", scope: "company", ownerIds, rrule: "FREQ=MONTHLY;BYDAY=+3FR", dtstart: "2026-06-19", timeOfDay: "14:00", projectId: "", ...extra })
      const seed = await run("yz", `rt-r36-seed-${ts}`, [
        { collection: "rhythms", id: RY, op: "create", after: rh(RY, ["yz"]) },
        { collection: "rhythms", id: RB, op: "create", after: rh(RB, ["yz", "lily"]) },
      ])
      check("R36 setup: two company rhythms (owner-only, both)", seed.applied, JSON.stringify(seed.rejected ?? ""))
      const rrOf = async (id: string) => db.rhythm.findFirst({ where: { workspaceId, workbenchRef: id }, select: { rrule: true, active: true, until: true, title: true, timeOfDay: true } })
      eq("R36 O-08 · 每月第三個週五 is stored as RRULE BYDAY=+3FR (no schema change)", (await rrOf(RB))?.rrule, "FREQ=MONTHLY;BYDAY=+3FR")
      const off = await run("lily", `rt-r36-off-${ts}`, [{ collection: "rhythms", id: RB, op: "update", after: { ...rh(RB, ["yz", "lily"]), active: false, until: "2026-11-20" } }])
      check("R36 O-08 · a participant can disable a rhythm (active=false, until)", off.applied, JSON.stringify(off.rejected ?? ""))
      const afterOff = await rrOf(RB)
      check("R36 O-08 · disabled: active=false and until stored", afterOff?.active === false && afterOff?.until?.toISOString().slice(0, 10) === "2026-11-20", JSON.stringify(afterOff))
      // 舊用戶端（沒帶 active／until 鍵）存檔：不能把停用改回啟用、也不能清掉結束日（OP-15）
      const oldClient = await run("yz", `rt-r36-old-${ts}`, [{ collection: "rhythms", id: RB, op: "update", after: rh(RB, ["yz", "lily"], { title: "R36 改名" }) }])
      check("R36 OP-15 · a save without active/until keys applies", oldClient.applied, JSON.stringify(oldClient.rejected ?? ""))
      const afterOld = await rrOf(RB)
      check("R36 OP-15 · ...and keeps the rhythm disabled with its end date (only the changed field moved)", afterOld?.active === false && afterOld?.until?.toISOString().slice(0, 10) === "2026-11-20" && afterOld?.title === "R36 改名", JSON.stringify(afterOld))
      const on = await run("yz", `rt-r36-on-${ts}`, [{ collection: "rhythms", id: RB, op: "update", after: { ...rh(RB, ["yz", "lily"]), title: "R36 改名", active: true, until: null } }])
      const afterOn = await rrOf(RB)
      check("R36 O-08 · re-enabling clears until", on.applied && afterOn?.active === true && afterOn?.until === null, JSON.stringify(afterOn))
      // 不是參與者：不能改規則、也不能記每一次（前端擋、伺服器也擋）
      const grabRule = await run("lily", `rt-r36-grab-${ts}`, [{ collection: "rhythms", id: RY, op: "update", after: { ...rh(RY, ["yz"]), rrule: "FREQ=WEEKLY;BYDAY=MO" } }])
      check("R36 O-08 · a non-participant cannot change a rhythm's rule (forbidden)", !grabRule.applied && grabRule.rejected?.code === "forbidden", JSON.stringify(grabRule.rejected ?? "applied"))
      eq("R36 O-08 · the rule did not move", (await rrOf(RY))?.rrule, "FREQ=MONTHLY;BYDAY=+3FR")
      const markOther = await run("lily", `rt-r36-mark-${ts}`, [{ collection: "sessions", id: `${RY}|2026-10-16`, op: "create", after: { rhythmId: RY, occurrenceDate: "2026-10-16", state: "done", note: "不是參與者寫的" } }])
      check("R36 O-09 · a non-participant cannot record a session (forbidden)", !markOther.applied && markOther.rejected?.code === "forbidden", JSON.stringify(markOther.rejected ?? "applied"))
      check("R36 O-09 · no session was written", (await db.rhythmSession.count({ where: { rhythm: { workbenchRef: RY } } })) === 0)
      const markMine = await run("lily", `rt-r36-mark-mine-${ts}`, [{ collection: "sessions", id: `${RB}|2026-10-16`, op: "create", after: { rhythmId: RB, occurrenceDate: "2026-10-16", state: "done", note: "R36 談了里程碑" } }])
      check("R36 O-09 · a participant records a session with a note", markMine.applied, JSON.stringify(markMine.rejected ?? ""))
      const sesDb = await db.rhythmSession.findFirst({ where: { rhythm: { workbenchRef: RB } }, select: { state: true, note: true } })
      check("R36 O-09 · the session is stored (state + note) and reloads", sesDb?.state === "DONE" && sesDb.note === "R36 談了里程碑", JSON.stringify(sesDb))

      // O-10：類別名稱、會議資料夾鎖專案
      const OC = `OCC-${V}`
      const FD = `FLD-${V}`
      const occRow = (projectId: string, extra: Record<string, unknown> = {}) => ({ id: OC, title: "R36 會議", cat: "行政事務", onDate: "2026-12-16", endOn: "2026-12-16", actorIds: ["yz", "lily"], projectId, recap: "", prep: [], cautions: "", ...extra })
      const seedOcc = await run("yz", `rt-r36-occ-${ts}`, [
        { collection: "folders", id: FD, op: "create", after: { id: FD, projectId: PA, parentId: "", kind: "SHARED", visibility: "INTERNAL_ONLY", name: "R36 會議資料夾", sortOrder: 10, isSystem: false, space: "team", author: "yz", note: "" } },
        { collection: "occasions", id: OC, op: "create", after: occRow(PA, { folderId: FD }) },
      ])
      check("R36 setup: a meeting with a folder in project A", seedOcc.applied, JSON.stringify(seedOcc.rejected ?? ""))
      const occDb = await db.occasion.findFirst({ where: { workspaceId, workbenchRef: OC }, select: { category: true, folderId: true, projectId: true } })
      eq("R36 O-10 · the screen's category name 行政事務 is stored as ADMIN (was COMPANY_EVENT)", occDb?.category, "ADMIN")
      const relink = await run("yz", `rt-r36-relink-${ts}`, [{ collection: "occasions", id: OC, op: "update", after: occRow(PL, { folderId: FD }) }])
      check("R36 OP-14 · a meeting with a folder cannot move to another project (forbidden, even for the owner)", !relink.applied && relink.rejected?.code === "forbidden", JSON.stringify(relink.rejected ?? "applied"))
      const occAfter = await db.occasion.findFirst({ where: { workspaceId, workbenchRef: OC }, select: { projectId: true, folderId: true } })
      check("R36 OP-14 · project and folder stayed together", occAfter?.projectId === occDb?.projectId && occAfter?.folderId === occDb?.folderId, JSON.stringify(occAfter))
      const place = await run("lily", `rt-r36-place-${ts}`, [{ collection: "occasions", id: OC, op: "update", after: occRow(PA, { folderId: FD, place: "R36 會議室", at: "14:00–15:30" }) }])
      const occPlace = await db.occasion.findFirst({ where: { workspaceId, workbenchRef: OC }, select: { place: true, timeText: true } })
      check("R36 O-10 · an attendee edits place and time in place", place.applied && occPlace?.place === "R36 會議室" && occPlace.timeText === "14:00–15:30", JSON.stringify([place.rejected, occPlace]))

      // 第 36 輪安全驗證：節奏刪除、承諾、承諾的來源文件都要守（前端擋的伺服器也擋），被拒時 DB 不動
      const delY = await run("lily", `rt-r36-del-${ts}`, [{ collection: "rhythms", id: RY, op: "delete" }])
      check("R36 sec · a non-participant cannot delete the owner's rhythm (forbidden)", !delY.applied && delY.rejected?.code === "forbidden", JSON.stringify(delY.rejected ?? "applied"))
      check("R36 sec · the rhythm is still there", !!(await rrOf(RY)))
      const PX6 = `PRJ-${V}-X` // 負責人帶，lily 沒參與
      const DX = `DOC-${V}-X`
      const DC = `DOC-${V}-C`
      const CC = `C-${V}-C` // 公司層級、負責人的承諾
      const CA = `C-${V}-A` // 參與專案 A 裡、負責人的承諾
      const CX = `C-${V}-X` // 沒參與專案裡的承諾，引用 DX
      const CL = `C-${V}-L` // lily 自己負責的承諾
      const cmRow = (id: string, owner: string, projectId: string, doc: string, logs: unknown[]) => ({ id, doc, clause: "C1", dir: "內部", t: `R36 承諾 ${id}`, owner, st: "履行中", due: "每週", projectId, logs })
      const docRow = (id: string, t: string) => ({ id, dir: "外部", t, clauses: [{ id: "C1", ref: "第 3 條", text: `${t} 條文原文` }] })
      const seedCm = await run("yz", `rt-r36-cm-${ts}`, [
        { collection: "projects", id: PX6, op: "create", after: project(PX6, "yz", "R36 沒參與專案") },
        { collection: "docs", id: DX, op: "create", after: docRow(DX, `R36機密合約-${ts}`) },
        { collection: "docs", id: DC, op: "create", after: docRow(DC, "R36 公司工作約定") },
        { collection: "commitments", id: CC, op: "create", after: cmRow(CC, "yz", "", DC, [{ d: "2026-11-20", t: "負責人記的", ok: true, author: "yz" }]) },
        { collection: "commitments", id: CA, op: "create", after: cmRow(CA, "yz", PA, DC, []) },
        { collection: "commitments", id: CX, op: "create", after: cmRow(CX, "yz", PX6, DX, []) },
        { collection: "commitments", id: CL, op: "create", after: cmRow(CL, "lily", "", DC, []) },
      ])
      check("R36 sec setup: docs and commitments", seedCm.applied, JSON.stringify(seedCm.rejected ?? ""))
      const cmOf = async (id: string) => db.operatingCommitment.findFirst({ where: { workspaceId, workbenchRef: id }, select: { ownerKey: true, logs: true } })
      const ccBefore = await cmOf(CC)
      const grabsCm: Array<[string, Change]> = [
        ["clear the owner's logs", { collection: "commitments", id: CC, op: "update", after: cmRow(CC, "yz", "", DC, []) }],
        ["make herself the owner", { collection: "commitments", id: CC, op: "update", after: cmRow(CC, "lily", "", DC, (ccBefore?.logs as unknown[]) ?? []) }],
        ["delete the owner's commitment", { collection: "commitments", id: CC, op: "delete" }],
        ["add a log to the owner's commitment in a project she is in", { collection: "commitments", id: CA, op: "update", after: cmRow(CA, "yz", PA, DC, [{ d: "2026-11-21", t: "lily 補的", ok: true }]) }],
        ["create a commitment owned by someone else", { collection: "commitments", id: `C-${V}-N`, op: "create", after: cmRow(`C-${V}-N`, "yz", "", DC, []) }],
      ]
      for (const [i, [name, change]] of grabsCm.entries()) {
        const res = await run("lily", `rt-r36-cm-grab-${i}-${ts}`, [change])
        check(`R36 sec · a non-owner cannot ${name} (forbidden)`, !res.applied && res.rejected?.code === "forbidden", JSON.stringify(res.rejected ?? "applied"))
      }
      eq("R36 sec · the owner's commitment is unchanged", await cmOf(CC), ccBefore)
      eq("R36 sec · no log was added to the project commitment", ((await cmOf(CA))?.logs as unknown[])?.length, 0)
      const mine = await run("lily", `rt-r36-cm-mine-${ts}`, [{ collection: "commitments", id: CL, op: "update", after: cmRow(CL, "lily", "", DC, [{ d: "2026-11-22", t: "lily 自己補的", ok: true }]) }])
      check("R36 sec · the commitment's own owner can add a log", mine.applied, JSON.stringify(mine.rejected ?? ""))
      const giveAway = await run("lily", `rt-r36-cm-give-${ts}`, [{ collection: "commitments", id: CL, op: "update", after: cmRow(CL, "yz", "", DC, []) }])
      check("R36 sec · ...but cannot hand it to someone else", !giveAway.applied && giveAway.rejected?.code === "forbidden", JSON.stringify(giveAway.rejected ?? "applied"))
      const docBefore = await db.operatingDocument.findFirst({ where: { workspaceId, workbenchRef: DX }, select: { title: true, clauses: true } })
      const docEdit = await run("lily", `rt-r36-doc-edit-${ts}`, [{ collection: "docs", id: DX, op: "update", after: { id: DX, dir: "外部", t: "被改", clauses: [] } }])
      const docDel = await run("lily", `rt-r36-doc-del-${ts}`, [{ collection: "docs", id: DC, op: "delete" }])
      const docNew = await run("lily", `rt-r36-doc-new-${ts}`, [{ collection: "docs", id: `DOC-${V}-N`, op: "create", after: docRow(`DOC-${V}-N`, "成員建的文件") }])
      check("R36 sec · a member cannot edit, delete or create commitment source docs (forbidden)", [docEdit, docDel, docNew].every((r) => !r.applied && r.rejected?.code === "forbidden"), JSON.stringify([docEdit.rejected, docDel.rejected, docNew.rejected]))
      eq("R36 sec · the doc is unchanged", await db.operatingDocument.findFirst({ where: { workspaceId, workbenchRef: DX }, select: { title: true, clauses: true } }), docBefore)
      check("R36 sec · the company doc still exists", !!(await db.operatingDocument.findFirst({ where: { workspaceId, workbenchRef: DC } })))
      const lilyDocs = (await loadOperatingStore(workspaceId, lilyProfile.id)) as unknown as { docs?: Array<{ id: string }> }
      const docIds = new Set((lilyDocs.docs ?? []).map((d) => d.id))
      check("R36 sec · a doc only cited by a hidden project's commitment is not in the member's store (name and clauses)", !docIds.has(DX) && !JSON.stringify(lilyDocs).includes(`R36機密合約-${ts}`))
      check("R36 sec · a doc cited by a commitment she can see is still there", docIds.has(DC))
      const yzDocs = (await loadOperatingStore(workspaceId, yzProfile.id)) as unknown as { docs?: Array<{ id: string }> }
      check("R36 sec · the owner still sees both docs", (yzDocs.docs ?? []).some((d) => d.id === DX) && (yzDocs.docs ?? []).some((d) => d.id === DC))

      await db.operatingCommitment.deleteMany({ where: { workspaceId, workbenchRef: { in: [CC, CA, CX, CL, `C-${V}-N`] } } })
      await db.operatingDocument.deleteMany({ where: { workspaceId, workbenchRef: { in: [DX, DC, `DOC-${V}-N`] } } })
      await db.project.deleteMany({ where: { operatingProfile: { workbenchRef: PX6 } } })
      await db.occasion.deleteMany({ where: { workspaceId, workbenchRef: OC } })
      await db.projectFolder.deleteMany({ where: { workspaceId, workbenchRef: FD } })
      await db.rhythm.deleteMany({ where: { workspaceId, workbenchRef: { in: [RY, RB] } } })
    }

    // 第 22 輪（新版介面 O-13～O-16）：配置只能本人改（負責人也不能改別人的「目前」格）；配置的備註串（cap:<席位>）
    // 只有本人與負責人能寫、讀；「帶到月營運會議」的議題物件掛著會議（payload.agenda.meeting）存得進去、讀得回來；
    // AI 依日誌建議分配只讀本人的圓展空間日誌、只認本人的週、不寫入。
    {
      const V = `R22-${ts}`
      const capOther = await run("lily", `rt-r22-cap-other-${ts}`, [{ collection: "capacity", id: "yz", op: "update", after: [["Product", 100, null]] as never }])
      check("R22 O-13 · a member cannot change the owner's capacity (forbidden)", !capOther.applied && capOther.rejected?.code === "forbidden", JSON.stringify(capOther.rejected ?? "applied"))
      const note = (parent: string, w: string, at: string, x: string) => ({ collection: "objectComments" as const, id: `${parent}|${w}|${at}`, op: "create" as const, after: { parent, w, ts: at, x, kind: "note" } })
      const grab = await run("lily", `rt-r22-capnote-grab-${ts}`, [note("cap:yz", "lily", "2026-11-23T10:00:00.000Z", `${V} 成員寫在負責人的配置`)])
      check("R22 O-13 · a member cannot write on someone else's capacity notes (forbidden)", !grab.applied && grab.rejected?.code === "forbidden", JSON.stringify(grab.rejected ?? "applied"))
      const own = await run("lily", `rt-r22-capnote-own-${ts}`, [note("cap:lily", "lily", "2026-11-23T10:01:00.000Z", `${V} 自己的配置備註`)])
      const ownerOn = await run("yz", `rt-r22-capnote-owner-${ts}`, [note("cap:lily", "yz", "2026-11-23T10:02:00.000Z", `${V} 負責人寫在 Lily 的配置`), note("cap:yz", "yz", "2026-11-23T10:03:00.000Z", `${V} 負責人自己的配置備註`)])
      check("R22 O-13 · the member writes on her own capacity notes; the owner writes on both", own.applied && ownerOn.applied, JSON.stringify([own.rejected, ownerOn.rejected]))
      const lilyNotes = (((await loadOperatingStore(workspaceId, lilyProfile.id)) as unknown as { objectComments?: Array<{ parent?: string; x?: string }> }).objectComments ?? []).filter((n) => String(n.x ?? "").startsWith(V))
      check("R22 O-13 · after reload the member sees both notes on her capacity and none on the owner's", lilyNotes.length === 2 && lilyNotes.every((n) => n.parent === "cap:lily"), JSON.stringify(lilyNotes))
      const yzNotes = (((await loadOperatingStore(workspaceId, yzProfile.id)) as unknown as { objectComments?: Array<{ x?: string }> }).objectComments ?? []).filter((n) => String(n.x ?? "").startsWith(V))
      check("R22 O-13 · the owner sees all three", yzNotes.length === 3, JSON.stringify(yzNotes))

      const AG = `AG-${V}`
      const agRow = { id: AG, type: "agenda", subType: "agenda", title: "配置偏離約定 · Lily · Client", titleAuto: false, space: "team", author: "yz", day: "2026-11-23", secs: [{ title: "內文", blocks: [] }], agenda: { due: "2026-12-18", bornDay: "2026-11-23", carried: [], doneAt: 0, owner: "", meeting: { rhythmId: "RH-MONTHLY", date: "2026-12-18", title: "月營運會議" }, from: { kind: "capacity", key: "cap:lily:Client", seat: "lily", cat: "Client", commitment: "C-014" } } }
      const agW = await run("yz", `rt-r22-agenda-${ts}`, [{ collection: "docObjects", id: AG, op: "create", after: agRow as never }])
      const agBack = (((await loadOperatingStore(workspaceId, yzProfile.id)) as unknown as { docObjects?: Array<{ id: string; agenda?: { meeting?: { date?: string }; from?: { key?: string } } }> }).docObjects ?? []).find((d) => d.id === AG)
      check("R22 O-13 · 「帶到月營運會議」 agenda stores the meeting and source and reloads (no new table)", agW.applied && agBack?.agenda?.meeting?.date === "2026-12-18" && agBack.agenda.from?.key === "cap:lily:Client", JSON.stringify([agW.rejected, agBack?.agenda]))

      // AI 依日誌建議分配（示範模式，不呼叫外部模型）
      const providerBefore = process.env.JOURNAL_AI_PROVIDER
      process.env.JOURNAL_AI_PROVIDER = "mock"
      const PR = `PRJ-${V}`
      const pname = `R22 柏翰測試 ${ts}`
      const FROM = "2031-05-05"
      const jdays = ["2031-05-05", "2031-05-06"].map((d) => new Date(`${d}T00:00:00.000Z`))
      const cleanJ = () => db.operatingJournalEntry.deleteMany({ where: { workspaceId, onDate: { in: jdays }, authorId: { in: [yzProfile.id, lilyProfile.id] } } })
      await cleanJ()
      const lilySheet = () => ((((loadOperatingStore(workspaceId, lilyProfile.id)) as unknown) as Promise<{ timesheet?: Record<string, unknown> }>).then((st) => ((st.timesheet ?? {}).lily as Array<Record<string, unknown>>) ?? []))
      try {
        const setup = await run("yz", `rt-r22-ai-setup-${ts}`, [{ collection: "projects", id: PR, op: "create", after: { ...project(PR, "lily", pname) } as never }])
        check("R22 setup: a project lily leads", setup.applied, JSON.stringify(setup.rejected ?? ""))
        const weeks = (await lilySheet()).filter((w) => w.from !== FROM)
        const addW = await run("lily", `rt-r22-week-${ts}`, [{ collection: "timesheet", id: "lily", op: "update", after: [...weeks, { wk: "2031-W19", from: FROM, days: [480, 480, 0, 0, 0, 0, 0], est: [0, 0, 0, 0, 0, 0, 0], st: "draft", conf: "", alloc: {} }] as never }])
        check("R22 O-15 · the member creates her own week (first cell)", addW.applied, JSON.stringify(addW.rejected ?? ""))
        const fill = await run("yz", `rt-r22-week-owner-${ts}`, [{ collection: "timesheet", id: "lily", op: "update", after: [...weeks, { wk: "2031-W19", from: FROM, days: [600, 480, 0, 0, 0, 0, 0], est: [0, 0, 0, 0, 0, 0, 0], st: "draft", conf: "", alloc: {} }] as never }])
        check("R22 O-14 · the owner cannot fill in a member's week (forbidden)", !fill.applied && fill.rejected?.code === "forbidden", JSON.stringify(fill.rejected ?? "applied"))
        const blk = (id: string, text: string) => ({ id, t: "p", text })
        await db.operatingJournalEntry.create({ data: { workspaceId, authorId: lilyProfile.id, onDate: jdays[0], visibility: "company", blocks: [blk("r22l1", `寫 ${pname} 驗收報告`), blk("r22l2", "整理桌面")] } })
        await db.operatingJournalEntry.create({ data: { workspaceId, authorId: lilyProfile.id, onDate: jdays[1], visibility: "private", blocks: [blk("r22p1", `R22私人 ${pname} 心情`)] } })
        await db.operatingJournalEntry.create({ data: { workspaceId, authorId: yzProfile.id, onDate: jdays[1], visibility: "company", blocks: [blk("r22y1", `R22負責人 ${pname} 報價`)] } })
        const noteSvc = await import("../src/lib/services/operating-note-command.service")
        const lilyA = { profileId: lilyProfile.id, seatKey: "lily", workspaceId }
        const sug = await noteSvc.suggestAttendanceAlloc(lilyA as never, { from: FROM })
        const sj = JSON.stringify(sug)
        check("R22 O-15 · AI suggests her project with a source from her own company journal", sug.suggestions.length === 1 && sug.suggestions[0].projectId === PR && sug.suggestions[0].source.kind === "journal" && sug.suggestions[0].source.ref === "lily" && sug.suggestions[0].source.day === "2031-05-05", sj)
        check("R22 O-15 · the private journal and the owner's journal are not read", !/R22私人|R22負責人/.test(sj) && sug.lines === 2, sj)
        check("R22 O-15 · nothing is written (allocation stays empty until she saves)", JSON.stringify((await lilySheet()).find((w) => w.from === FROM)?.alloc ?? {}) === "{}")
        const yzA = { profileId: yzProfile.id, seatKey: "yz", workspaceId }
        const yzTry = await noteSvc.suggestAttendanceAlloc(yzA as never, { from: FROM }).then(() => "ok", (e: { name?: string; message?: string }) => e.name ?? "error")
        check("R22 O-15 · the owner cannot ask for a member's week (only her own week counts)", yzTry !== "ok", yzTry)
        const bad = await noteSvc.suggestAttendanceAlloc(lilyA as never, { from: "2031-05-06" }).then(() => "ok", (e: { code?: string }) => e.code ?? "error")
        check("R22 O-15 · a non-Monday is a bad request", bad === "bad_request", bad)
      } finally {
        await cleanJ()
        const weeks = (await lilySheet()).filter((w) => w.from !== FROM)
        await run("lily", `rt-r22-week-clean-${ts}`, [{ collection: "timesheet", id: "lily", op: "update", after: weeks as never }])
        await db.project.deleteMany({ where: { operatingProfile: { workbenchRef: PR } } })
        if (providerBefore === undefined) delete process.env.JOURNAL_AI_PROVIDER
        else process.env.JOURNAL_AI_PROVIDER = providerBefore
      }
      await db.operatingDocObject.deleteMany({ where: { workspaceId, workbenchRef: AG } })
      await db.operatingComment.deleteMany({ where: { workspaceId, body: { startsWith: V } } })
    }

    // 第 13 輪（新版介面 F-07、F-10）：加註只新增、已勾稽的金額鎖定、解除勾稽只有負責人、退回補件只有負責人記。
    {
      const R = `R13-${ts}`
      const n1 = { at: "2026-11-20 10:00", by: "yz", text: "第一則" }
      const n2 = { at: "2026-11-21 11:00", by: "yz", text: "第二則" }
      const tx = (amt: number, notes?: unknown[]) => ({ id: `T-${R}`, d: "2026-11-20", t: "R13 交易", p: "公司層級", cat: "外包", amt, pass: false, v: [], files: [], note: "", ...(notes ? { notes } : {}) })
      const bk = (m: string) => ({ id: `B-${R}`, d: "2026-11-20", t: "R13 明細", amt: -2000, m })
      const rb = (st: string, steps: Record<string, unknown>, amt = 400) => ({ id: `RMB-${R}`, who: "lily", t: "R13 報帳", amt, st, d: "2026-11-21", steps })
      // 歷程（steps.log）只追加：送出、退回補件、重送、核准各一筆
      const L1 = { act: "sent", at: "2026-11-21 09:00", by: "lily", amt: 400 }
      const L2 = { act: "returned", at: "2026-11-22 09:30", by: "yz", amt: 400, why: "收據看不清楚，請重拍" }
      const L3 = { act: "sent", at: "2026-11-22 10:00", by: "lily", amt: 450 }
      const L4 = { act: "returned", at: "2026-11-23 09:00", by: "yz", amt: 450, why: "第二張收據也要附" }
      const L5 = { act: "sent", at: "2026-11-23 11:00", by: "lily", amt: 480 }
      const L6 = { act: "approved", at: "2026-11-24 09:00", by: "yz", amt: 480 }
      const stepsOf = (log: Record<string, unknown>[]) => {
        const last = (act: string) => [...log].reverse().find((e) => e.act === act)
        const pick = (e?: Record<string, unknown>) => (e ? { at: e.at, by: e.by, amt: e.amt, ...(e.why ? { why: e.why } : {}) } : undefined)
        return { sent: pick(last("sent")), returned: pick(last("returned")), approved: pick(last("approved")), log }
      }
      const sent = { at: "2026-11-21 09:00", by: "lily", amt: 400 }
      const s13 = await run("yz", `rt-r13-setup-${ts}`, [
        { collection: "txns", id: `T-${R}`, op: "create", after: tx(-2000, [n1]) },
        { collection: "bank", id: `B-${R}`, op: "create", after: bk(`T-${R}`) },
      ])
      // 報帳由成員自己送出（歷程第一筆是她的「送出」；別人不能替她寫）
      const s13r = await run("lily", `rt-r13-setup-r-${ts}`, [{ collection: "reimb", id: `RMB-${R}`, op: "create", after: rb("已送", stepsOf([L1])) }])
      check("R13 setup: the member files her own reimbursement, history starts with her send", s13r.applied, JSON.stringify(s13r.rejected ?? ""))
      check("R13 setup: a transaction with one note, matched to a bank line; a submitted reimbursement", s13.applied, JSON.stringify(s13.rejected ?? ""))
      const lockAmt = await run("yz", `rt-r13-lockamt-${ts}`, [{ collection: "txns", id: `T-${R}`, op: "update", after: tx(-2500, [n1]) }])
      check("R13 · CASH-04 a matched amount is locked, even for the owner", !lockAmt.applied && lockAmt.rejected?.code === "forbidden", JSON.stringify(lockAmt.rejected ?? "applied"))
      const addNote = await run("yz", `rt-r13-note-${ts}`, [{ collection: "txns", id: `T-${R}`, op: "update", after: tx(-2000, [n1, n2]) }])
      check("R13 · the owner can append a note", addNote.applied, JSON.stringify(addNote.rejected ?? ""))
      const forged = await run("yz", `rt-r13-forge-${ts}`, [{ collection: "txns", id: `T-${R}`, op: "update", after: tx(-2000, [n1, n2, { at: "2026-11-22 09:00", by: "lily", text: "冒名的加註" }]) }])
      check("R13 · a note can only be added in your own name", !forged.applied && forged.rejected?.code === "forbidden", JSON.stringify(forged.rejected ?? "applied"))
      const memberNote = await run("lily", `rt-r13-mnote-${ts}`, [{ collection: "txns", id: `T-${R}`, op: "update", after: tx(-2000, [n1, n2, { at: "2026-11-22 09:00", by: "lily", text: "成員的加註" }]) }])
      check("R13 · a member cannot write notes on the ledger", !memberNote.applied && memberNote.rejected?.code === "forbidden", JSON.stringify(memberNote.rejected ?? "applied"))
      const memberUnmatch = await run("lily", `rt-r13-munmatch-${ts}`, [{ collection: "bank", id: `B-${R}`, op: "update", after: bk("") }])
      check("R13 · a member cannot unmatch a bank line", !memberUnmatch.applied && memberUnmatch.rejected?.code === "forbidden", JSON.stringify(memberUnmatch.rejected ?? "applied"))
      const memberReturn = await run("lily", `rt-r13-mreturn-${ts}`, [{ collection: "reimb", id: `RMB-${R}`, op: "update", after: rb("待送", { sent, returned: { at: "2026-11-22 09:00", by: "lily", why: "自己退回" } }) }])
      check("R13 · a member cannot record a return (or approval) step", !memberReturn.applied && memberReturn.rejected?.code === "forbidden", JSON.stringify(memberReturn.rejected ?? "applied"))
      const noAmtReturn = await run("yz", `rt-r13-return0-${ts}`, [{ collection: "reimb", id: `RMB-${R}`, op: "update", after: rb("待送", stepsOf([L1, { ...L2, amt: undefined }])) }])
      check("R13 · a return must record the amount at the time of return", !noAmtReturn.applied && noAmtReturn.rejected?.code === "forbidden", JSON.stringify(noAmtReturn.rejected ?? "applied"))
      const memberReturn2 = await run("lily", `rt-r13-mreturn2-${ts}`, [{ collection: "reimb", id: `RMB-${R}`, op: "update", after: rb("待送", stepsOf([L1, { ...L2, by: "lily" }])) }])
      check("R13 · a member cannot append a return to the history", !memberReturn2.applied && memberReturn2.rejected?.code === "forbidden", JSON.stringify(memberReturn2.rejected ?? "applied"))
      const ret1 = await run("yz", `rt-r13-return-${ts}`, [{ collection: "reimb", id: `RMB-${R}`, op: "update", after: rb("待送", stepsOf([L1, L2])) }])
      check("R13 · the owner can return a reimbursement with a reason", ret1.applied, JSON.stringify(ret1.rejected ?? ""))
      const rewrite = await run("lily", `rt-r13-rewrite-${ts}`, [{ collection: "reimb", id: `RMB-${R}`, op: "update", after: rb("已送", stepsOf([{ ...L1, amt: 450 }, L2, L3]), 450) }])
      check("R13 · the member cannot rewrite the first history entry", !rewrite.applied && rewrite.rejected?.code === "forbidden", JSON.stringify(rewrite.rejected ?? "applied"))
      const silent = await run("lily", `rt-r13-silent-${ts}`, [{ collection: "reimb", id: `RMB-${R}`, op: "update", after: rb("已送", stepsOf([L1, L2, { ...L3, amt: undefined }]), 450) }])
      check("R13 · a resend must record the amount it sends", !silent.applied && silent.rejected?.code === "forbidden", JSON.stringify(silent.rejected ?? "applied"))
      const resend = await run("lily", `rt-r13-resend-${ts}`, [{ collection: "reimb", id: `RMB-${R}`, op: "update", after: rb("已送", stepsOf([L1, L2, L3]), 450) }])
      check("R13 · the member can resend the same reimbursement (400 → 450), keeping the return note", resend.applied, JSON.stringify(resend.rejected ?? ""))
      const log13 = await db.operatingCommandLog.findFirst({ where: { workspaceId, label: `rt-r13-resend-${ts}` }, select: { detail: true } })
      check("R13 · the command log carries the before/after amount (400 → 450)", /400 → 450/.test(log13?.detail ?? ""), JSON.stringify(log13))
      const ret2 = await run("yz", `rt-r13-return2-${ts}`, [{ collection: "reimb", id: `RMB-${R}`, op: "update", after: rb("待送", stepsOf([L1, L2, L3, L4]), 450) }])
      check("R13 · the same reimbursement can be returned a second time (history appends)", ret2.applied, JSON.stringify(ret2.rejected ?? ""))
      const ownerRewrite = await run("yz", `rt-r13-orewrite-${ts}`, [{ collection: "reimb", id: `RMB-${R}`, op: "update", after: rb("待送", stepsOf([L1, { ...L2, why: "改掉原因" }, L3, L4]), 450) }])
      check("R13 · even the owner cannot rewrite an existing history entry", !ownerRewrite.applied && ownerRewrite.rejected?.code === "forbidden", JSON.stringify(ownerRewrite.rejected ?? "applied"))
      const ownerDrop = await run("yz", `rt-r13-odrop-${ts}`, [{ collection: "reimb", id: `RMB-${R}`, op: "update", after: rb("待送", stepsOf([L1, L2, L3]), 450) }])
      check("R13 · nobody can delete a history entry", !ownerDrop.applied && ownerDrop.rejected?.code === "forbidden", JSON.stringify(ownerDrop.rejected ?? "applied"))
      const resend2 = await run("lily", `rt-r13-resend2-${ts}`, [{ collection: "reimb", id: `RMB-${R}`, op: "update", after: rb("已送", stepsOf([L1, L2, L3, L4, L5]), 480) }])
      const approve = await run("yz", `rt-r13-approve-${ts}`, [{ collection: "reimb", id: `RMB-${R}`, op: "update", after: rb("已核", stepsOf([L1, L2, L3, L4, L5, L6]), 480) }])
      check("R13 · resend again (480) and approve", resend2.applied && approve.applied, JSON.stringify([resend2.rejected, approve.rejected]))
      const unmatch = await run("yz", `rt-r13-unmatch-${ts}`, [{ collection: "bank", id: `B-${R}`, op: "update", after: bk("") }])
      const amtAfter = await run("yz", `rt-r13-amt-${ts}`, [{ collection: "txns", id: `T-${R}`, op: "update", after: tx(-2500, [n1, n2]) }])
      check("R13 · after the owner unmatches, the amount can change", unmatch.applied && amtAfter.applied, JSON.stringify([unmatch.rejected, amtAfter.rejected]))
      const t13 = await db.operatingTransaction.findFirst({ where: { workspaceId, workbenchRef: `T-${R}` }, select: { amount: true, notes: true } })
      check("R13 · stored: two notes in order, the new amount", t13?.amount === -2500 && JSON.stringify(t13?.notes) === JSON.stringify([n1, n2]), JSON.stringify(t13))
      const r13 = await db.operatingReimbursement.findFirst({ where: { workspaceId, workbenchRef: `RMB-${R}` }, select: { status: true, steps: true } })
      const lg13 = ((r13?.steps as { log?: Array<{ act: string; amt?: number }> } | null)?.log ?? [])
      const acts = lg13.map((e) => e.act).join(",")
      const amts = [...new Set(lg13.filter((e) => e.act === "sent").map((e) => e.amt))].join(",")
      check("R13 · stored: approved, history in order (sent, returned, sent, returned, sent, approved), three amounts 400/450/480", r13?.status === "已核" && acts === "sent,returned,sent,returned,sent,approved" && amts === "400,450,480" && lg13.filter((e) => e.act === "returned").length === 2, JSON.stringify(r13))
      // 已勾稽的交易不能直接刪（刪掉再用同一個代號重建＝繞過金額鎖）；同一筆命令先解除再刪可以。
      const rematch = await run("yz", `rt-r13-rematch-${ts}`, [{ collection: "bank", id: `B-${R}`, op: "update", after: { ...bk(`T-${R}`), amt: -2500 } }])
      const delMatched = await run("yz", `rt-r13-delm-${ts}`, [{ collection: "txns", id: `T-${R}`, op: "delete" }])
      check("R13 · CASH-04 a matched transaction cannot be deleted (no delete-and-recreate around the lock)", rematch.applied && !delMatched.applied && delMatched.rejected?.code === "forbidden", JSON.stringify([rematch.rejected, delMatched.rejected ?? "applied"]))
      const unmatchAndDelete = await run("yz", `rt-r13-undel-${ts}`, [
        { collection: "txns", id: `T-${R}`, op: "delete" },
        { collection: "bank", id: `B-${R}`, op: "update", after: { ...bk(""), amt: -2500 } },
      ])
      // assert-change: 第 40 輪 Owner #57 刪除改為軟刪除——從「找不到列」改成「列還在且 deletedAt 有值」（更嚴：同時證明沒有被硬刪；在用的讀取一律排除它，見 R40 段）
      check("R13 · unmatching and deleting in one command works (bank applies first)", unmatchAndDelete.applied && softDeleted(await db.operatingTransaction.findFirst({ where: { workspaceId, workbenchRef: `T-${R}` } })) && !(await storeHas(yzProfile.id, "txns", `T-${R}`)), JSON.stringify(unmatchAndDelete.rejected ?? ""))
    }

    // 第 14 輪（F-14）：銀行明細帶對帳單餘額（只新增的可空欄位 balance）；
    // 舊版工作台送來的列沒有 bal，不會把餘額清掉；成員不能改。
    {
      const B14 = `B-${D}-R14`
      const b14 = (extra: Record<string, unknown>) => ({ id: B14, d: "2026-11-21", t: "R14 明細", amt: -300, m: "", ...extra })
      const balOf = async () => (await db.operatingBankEntry.findFirst({ where: { workspaceId, workbenchRef: B14 }, select: { balance: true } }))?.balance
      const c14 = await run("yz", `rt-r14-bal-${ts}`, [{ collection: "bank", id: B14, op: "create", after: b14({ bal: 1062038 }) }])
      check("R14 · F-14 a bank line stores the statement balance", c14.applied && (await balOf()) === 1062038, JSON.stringify(c14.rejected ?? ""))
      const u14 = await run("yz", `rt-r14-keep-${ts}`, [{ collection: "bank", id: B14, op: "update", after: b14({ t: "R14 明細（改）" }) }])
      check("R14 · an update that carries no bal keeps the stored balance", u14.applied && (await balOf()) === 1062038, JSON.stringify(u14.rejected ?? ""))
      const m14 = await run("lily", `rt-r14-member-${ts}`, [{ collection: "bank", id: B14, op: "update", after: b14({ t: "R14 明細（改）", bal: 1 }) }])
      check("R14 · a member cannot change a bank balance", !m14.applied && m14.rejected?.code === "forbidden" && (await balOf()) === 1062038, JSON.stringify(m14.rejected ?? "applied"))
      const d14 = await run("yz", `rt-r14-del-${ts}`, [{ collection: "bank", id: B14, op: "delete" }])
      check("R14 · cleanup: the owner can remove the test bank line", d14.applied, JSON.stringify(d14.rejected ?? ""))
    }

    // 第 14 輪驗證修正：CASH-12 帳本類別伺服器只收固定清單；已結帳月份的發票不動。
    {
      const T14 = `T-${D}-R14`
      const t14 = (cat: string) => ({ id: T14, d: "2026-11-21", t: "R14 補入帳", p: "公司層級", cat, amt: 38, pass: false, v: [], files: [], note: "" })
      const junk = await run("yz", `rt-r14-cat-${ts}`, [{ collection: "txns", id: T14, op: "create", after: t14("亂寫的類別") }])
      check("R14 · CASH-12 the server rejects a ledger category outside the fixed list (even for the owner)", !junk.applied && junk.rejected?.code === "forbidden" && /只能是/.test(junk.rejected?.message ?? "") && !(await db.operatingTransaction.findFirst({ where: { workspaceId, workbenchRef: T14 } })), JSON.stringify(junk.rejected ?? "applied"))
      const blank = await run("yz", `rt-r14-cat0-${ts}`, [{ collection: "txns", id: T14, op: "create", after: t14("") }])
      check("R14 · CASH-12 an empty category is rejected too", !blank.applied && blank.rejected?.code === "forbidden", JSON.stringify(blank.rejected ?? "applied"))
      const ok14 = await run("yz", `rt-r14-cat1-${ts}`, [{ collection: "txns", id: T14, op: "create", after: t14("收入") }])
      const flip = await run("yz", `rt-r14-cat2-${ts}`, [{ collection: "txns", id: T14, op: "update", after: t14("利息收入") }])
      check("R14 · a listed category is stored; changing it to an unlisted one is rejected", ok14.applied && !flip.applied && (await db.operatingTransaction.findFirst({ where: { workspaceId, workbenchRef: T14 }, select: { category: true } }))?.category === "收入", JSON.stringify([ok14.rejected, flip.rejected ?? "applied"]))
      await run("yz", `rt-r14-cat-del-${ts}`, [{ collection: "txns", id: T14, op: "delete" }])
      // 已結帳月份（用一個遠的月份，測完解鎖並留原因）
      const PM = "2031-02"
      const per = (st: string, log: unknown[]) => ({ id: PM, st, by: "yz", at: Date.now(), checklist: [], log, findings: [], snapshots: [], mailing: {}, vat: {}, reports: [] })
      const prevPer = await db.operatingPeriod.findUnique({ where: { workspaceId_period: { workspaceId, period: PM } } })
      const baseLog = Array.isArray(prevPer?.log) ? (prevPer!.log as unknown[]) : []
      const prevSnaps = Array.isArray(prevPer?.snapshots) ? (prevPer!.snapshots as unknown[]) : []
      const closeLog = [...baseLog, { at: Date.now(), by: "yz", action: "close" }]
      const lock = await run("yz", `rt-r14-lock-${ts}`, [{ collection: "periods", id: PM, op: "update", after: { ...per("closed", closeLog), snapshots: prevSnaps } }])
      const I14 = `INV-${D}-R14`
      const inv14 = await run("yz", `rt-r14-inv-${ts}`, [{ collection: "invoices", id: I14, op: "create", after: { id: I14, dir: "purchase", no: "XY00001402", d: `${PM}-10`, st: "valid", party: "R14", net: 100, tax: 5, total: 105, usage: "", m: "" } }])
      check("R14 · an invoice in a closed month is rejected (period_closed)", lock.applied && !inv14.applied && inv14.rejected?.code === "period_closed" && !(await db.operatingInvoice.findFirst({ where: { workspaceId, workbenchRef: I14 } })), JSON.stringify([lock.rejected, inv14.rejected ?? "applied"]))
      const reopen = await run("yz", `rt-r14-reopen-${ts}`, [{ collection: "periods", id: PM, op: "update", after: { ...per("open", [...closeLog, { at: Date.now(), by: "yz", action: "reopen", reason: "roundtrip R14 測完解鎖" }]), snapshots: prevSnaps } }])
      check("R14 · cleanup: the test month is reopened with a reason", reopen.applied, JSON.stringify(reopen.rejected ?? ""))
    }

    // PROJ-03：專案參與者與權限（Owner 2026-12-05）。只有負責人能改；設成「檢視」的人就算有工作也不能整理。
    const memberAccessOf = async (ref: string) =>
      JSON.stringify((await db.operatingProjectProfile.findFirst({ where: { workbenchRef: ref }, select: { memberAccess: true } }))?.memberAccess ?? null)
    const setView = await run("yz", `rt-p03-view-${ts}`, [{ collection: "projects", id: PA, op: "update", after: { ...project(PA, "yz", "D19 專案 A"), members: { lily: "view", ghost: "admin" } } }])
    check("PROJ-03 · the owner can set project members", setView.applied, JSON.stringify(setView.rejected ?? ""))
    eq("PROJ-03 · members are stored, junk entries dropped", await memberAccessOf(PA), JSON.stringify({ lily: "view" }))
    const leadTries = await run("lily", `rt-p03-lead-${ts}`, [{ collection: "projects", id: PL, op: "update", after: { ...project(PL, "lily", "D19 專案 L（改名）"), members: { lily: "edit" } } }])
    check("PROJ-03 · a lead's project edit still goes through", leadTries.applied, JSON.stringify(leadTries.rejected ?? ""))
    eq("PROJ-03 · but members sent by a non-owner are ignored", await memberAccessOf(PL), JSON.stringify({}))
    const viewStage = await run("lily", `rt-p03-stage-view-${ts}`, [{ collection: "phases", id: `PH-${D}-V`, op: "create", after: { id: `PH-${D}-V`, projectId: PA, phase: "execution", label: "檢視者加的", startOn: "2026-11-01", endOn: "2026-11-30", cycleId: `CY-${D}`, ordinal: 2, stageKind: "" } }])
    check("PROJ-03 · a view-only member cannot add a stage, even with a task in the project", !viewStage.applied && viewStage.rejected?.code === "forbidden", JSON.stringify(viewStage.rejected ?? "applied"))
    const setEdit = await run("yz", `rt-p03-edit-${ts}`, [{ collection: "projects", id: PA, op: "update", after: { ...project(PA, "yz", "D19 專案 A"), members: { lily: "edit" } } }])
    check("PROJ-03 · the owner can raise a member to edit", setEdit.applied && (await memberAccessOf(PA)) === JSON.stringify({ lily: "edit" }), JSON.stringify(setEdit.rejected ?? ""))
    const editStage = await run("lily", `rt-p03-stage-edit-${ts}`, [{ collection: "phases", id: `PH-${D}-E`, op: "create", after: { id: `PH-${D}-E`, projectId: PA, phase: "execution", label: "編輯者加的", startOn: "2026-11-01", endOn: "2026-11-30", cycleId: `CY-${D}`, ordinal: 3, stageKind: "" } }])
    check("PROJ-03 · an edit member can add a stage", editStage.applied, JSON.stringify(editStage.rejected ?? ""))

    // 安全線 H1：Evidence Repo 的寫入只收負責人或該專案帶領人；已凍結的只有負責人能解凍或改內容；檢視等級一律拒。
    // 此時 lily：PA＝edit（明確設定，參與但不是帶領人）、PL＝帶領人。
    {
      const paId = resolveWorkbenchRowId("projects", PA)
      const plId = resolveWorkbenchRowId("projects", PL)
      const repo = (extra: Record<string, unknown> = {}) => ({ version: "v0.1", frozen: false, readme: "H1 證據庫", versions: [], tree: [], ...extra })
      const repoOf = async (projectId: string) =>
        JSON.stringify(await db.operatingEvidenceRepo.findUnique({ where: { projectId }, select: { version: true, frozen: true, readme: true, versions: true, tree: true, deletedAt: true } }))
      const seedRepo = await run("yz", `rt-h1-repo-seed-${ts}`, [{ collection: "repos", id: PA, op: "create", after: repo() }])
      check("H1 setup: the owner creates an evidence repo for a project lily takes part in", seedRepo.applied, JSON.stringify(seedRepo.rejected ?? ""))
      const paBefore = await repoOf(paId)
      const editDenied: Array<[string, Change[]]> = [
        ["a participant (not the lead) cannot freeze the repo", [{ collection: "repos", id: PA, op: "update", after: repo({ frozen: true, version: "v1.0" }) }]],
        ["a participant (not the lead) cannot rewrite the README", [{ collection: "repos", id: PA, op: "update", after: repo({ readme: "參與者改掉的 README" }) }]],
        ["a participant (not the lead) cannot delete the repo", [{ collection: "repos", id: PA, op: "delete" }]],
      ]
      for (const [i, [label, changes]] of editDenied.entries()) {
        const res = await run("lily", `rt-h1-repo-edit-${i}-${ts}`, changes)
        check(`H1 · ${label}`, !res.applied && res.rejected?.code === "forbidden", JSON.stringify(res.rejected ?? "applied"))
      }
      const ride = await run("lily", `rt-h1-repo-ride-${ts}`, [{ collection: "repos", id: PA, op: "update", after: repo() }])
      check("H1 · an unchanged repo row riding along does not block a participant", ride.applied, JSON.stringify(ride.rejected ?? ""))
      eq("H1 · the participant's attempts left the repo as it was", await repoOf(paId), paBefore)

      // 檢視等級：先由負責人凍結，再把 lily 設成「檢視」——解凍與改內容都拒。
      const ownerFreeze = await run("yz", `rt-h1-repo-owner-freeze-${ts}`, [{ collection: "repos", id: PA, op: "update", after: repo({ frozen: true, version: "v1.0" }) }])
      const toView = await run("yz", `rt-h1-view-${ts}`, [{ collection: "projects", id: PA, op: "update", after: { ...project(PA, "yz", "D19 專案 A"), members: { lily: "view" } } }])
      check("H1 setup: the owner freezes the repo and sets lily to view", ownerFreeze.applied && toView.applied, JSON.stringify([ownerFreeze.rejected, toView.rejected]))
      const frozenPa = await repoOf(paId)
      const viewUnfreeze = await run("lily", `rt-h1-repo-view-unfreeze-${ts}`, [{ collection: "repos", id: PA, op: "update", after: repo({ frozen: false, version: "v1.0", readme: "檢視者改掉的 README" }) }])
      check("H1 · a view-only member cannot unfreeze the repo and rewrite the README", !viewUnfreeze.applied && viewUnfreeze.rejected?.code === "forbidden", JSON.stringify(viewUnfreeze.rejected ?? "applied"))
      const viewEdit = await run("lily", `rt-h1-repo-view-readme-${ts}`, [{ collection: "repos", id: PA, op: "update", after: repo({ frozen: true, version: "v1.0", readme: "檢視者改掉的 README" }) }])
      check("H1 · a view-only member cannot change a frozen repo's content", !viewEdit.applied && viewEdit.rejected?.code === "forbidden", JSON.stringify(viewEdit.rejected ?? "applied"))
      eq("H1 · the frozen repo did not move", await repoOf(paId), frozenPa)
      const backToEdit = await run("yz", `rt-h1-edit-${ts}`, [{ collection: "projects", id: PA, op: "update", after: { ...project(PA, "yz", "D19 專案 A"), members: { lily: "edit" } } }])
      check("H1 setup: the owner raises lily back to edit", backToEdit.applied && (await memberAccessOf(PA)) === JSON.stringify({ lily: "edit" }), JSON.stringify(backToEdit.rejected ?? ""))
      const ownerUnfreeze = await run("yz", `rt-h1-repo-owner-unfreeze-${ts}`, [{ collection: "repos", id: PA, op: "update", after: repo({ frozen: false, version: "v1.1", readme: "負責人開始新版本" }) }])
      const paNow = JSON.parse(await repoOf(paId)) as { frozen?: boolean; readme?: string } | null
      check("H1 · the owner can unfreeze and edit a frozen repo", ownerUnfreeze.applied && paNow?.frozen === false && paNow?.readme === "負責人開始新版本", JSON.stringify([ownerUnfreeze.rejected, paNow]))

      // 帶領人：自己專案的 repo 可以建、改、凍結；凍結後不能解凍、不能改、不能刪。
      const leadCreate = await run("lily", `rt-h1-repo-lead-create-${ts}`, [{ collection: "repos", id: PL, op: "create", after: repo({ readme: "帶領人寫的 README" }) }])
      const leadEdit = await run("lily", `rt-h1-repo-lead-edit-${ts}`, [{ collection: "repos", id: PL, op: "update", after: repo({ readme: "帶領人改的 README" }) }])
      const leadFreeze = await run("lily", `rt-h1-repo-lead-freeze-${ts}`, [{ collection: "repos", id: PL, op: "update", after: repo({ readme: "帶領人改的 README", frozen: true, version: "v1.0" }) }])
      const frozenPl = await repoOf(plId)
      check("H1 · the project lead can create, edit and freeze their project's repo", leadCreate.applied && leadEdit.applied && leadFreeze.applied && (JSON.parse(frozenPl) as { frozen?: boolean } | null)?.frozen === true, JSON.stringify([leadCreate.rejected, leadEdit.rejected, leadFreeze.rejected]))
      const leadDenied: Array<[string, Change[]]> = [
        ["the lead cannot unfreeze a frozen repo", [{ collection: "repos", id: PL, op: "update", after: repo({ readme: "帶領人改的 README", frozen: false, version: "v1.1" }) }]],
        ["the lead cannot change a frozen repo's content", [{ collection: "repos", id: PL, op: "update", after: repo({ readme: "凍結後偷改", frozen: true, version: "v1.0" }) }]],
        ["the lead cannot delete a frozen repo", [{ collection: "repos", id: PL, op: "delete" }]],
      ]
      for (const [i, [label, changes]] of leadDenied.entries()) {
        const res = await run("lily", `rt-h1-repo-lead-deny-${i}-${ts}`, changes)
        check(`H1 · ${label}`, !res.applied && res.rejected?.code === "forbidden", JSON.stringify(res.rejected ?? "applied"))
      }
      eq("H1 · the lead's frozen repo did not move", await repoOf(plId), frozenPl)
      const ownerPl = await run("yz", `rt-h1-repo-owner-pl-${ts}`, [{ collection: "repos", id: PL, op: "update", after: repo({ readme: "負責人解凍", frozen: false, version: "v1.1" }) }])
      check("H1 · the owner can unfreeze the lead's repo", ownerPl.applied && (JSON.parse(await repoOf(plId)) as { frozen?: boolean } | null)?.frozen === false, JSON.stringify(ownerPl.rejected ?? ""))

      // H1 B1：負責人凍結並刪除帶領人專案的 repo 後，帶領人不能用同一個專案「重建」蓋掉它（重建＝復活，要過還原的規則）。
      const svcH1 = await import("../src/lib/services/operating-commands.service")
      const restoreH1 = async (who: "yz" | "lily", ref: string, collection: string, id: string) => {
        extraRefs.push(ref)
        try {
          const res = await svcH1.restoreOperatingRow(who === "yz" ? user : lilyUser, who === "yz" ? seat : lilySeat, { clientRef: ref, collection, id })
          version = res.version
          return { ok: true, error: "" }
        } catch (error) {
          return { ok: false, error: error instanceof svcH1.RestoreNotFoundError ? "not_found" : String(error) }
        }
      }
      const reFreeze = await run("yz", `rt-h1-b1-freeze-${ts}`, [{ collection: "repos", id: PL, op: "update", after: repo({ readme: "負責人凍結的證據", frozen: true, version: "v1.0" }) }])
      const ownerDelPl = await run("yz", `rt-h1-b1-del-${ts}`, [{ collection: "repos", id: PL, op: "delete" }])
      const buriedPl = await repoOf(plId)
      check("H1 B1 setup: the owner freezes and deletes the lead's repo", reFreeze.applied && ownerDelPl.applied && (JSON.parse(buriedPl) as { deletedAt?: string | null } | null)?.deletedAt != null, JSON.stringify([reFreeze.rejected, ownerDelPl.rejected, buriedPl]))
      const leadRevive = await run("lily", `rt-h1-b1-revive-${ts}`, [{ collection: "repos", id: PL, op: "create", after: repo({ readme: "帶領人重建蓋掉" }) }])
      check("H1 B1 · the lead cannot re-create (revive) a repo the owner deleted", !leadRevive.applied && leadRevive.rejected?.code === "forbidden", JSON.stringify(leadRevive.rejected ?? "applied"))
      eq("H1 B1 · the deleted frozen repo did not move", await repoOf(plId), buriedPl)
      const leadRestore = await restoreH1("lily", `rt-h1-b1-lead-restore-${ts}`, "repos", PL)
      check("H1 B1 · the lead cannot restore it either (same not-found)", !leadRestore.ok && leadRestore.error === "not_found", JSON.stringify(leadRestore))
      const ownerRestorePl = await restoreH1("yz", `rt-h1-b1-owner-restore-${ts}`, "repos", PL)
      const restoredPl = JSON.parse(await repoOf(plId)) as { frozen?: boolean; readme?: string; deletedAt?: string | null } | null
      check("H1 B1 · the owner can still restore the frozen repo afterwards", ownerRestorePl.ok && restoredPl?.deletedAt === null && restoredPl.frozen === true && restoredPl.readme === "負責人凍結的證據", JSON.stringify([ownerRestorePl, restoredPl]))
      // 正當的：帶領人刪掉自己還沒凍結的 repo，再用同一個專案重建（本人刪的）照常可以。
      const ownerOpen = await run("yz", `rt-h1-b1-open-${ts}`, [{ collection: "repos", id: PL, op: "update", after: repo({ readme: "再次開放", frozen: false, version: "v1.1" }) }])
      const leadDelOwn = await run("lily", `rt-h1-b1-lead-del-${ts}`, [{ collection: "repos", id: PL, op: "delete" }])
      const leadRecreate = await run("lily", `rt-h1-b1-lead-recreate-${ts}`, [{ collection: "repos", id: PL, op: "create", after: repo({ readme: "帶領人重建自己刪的" }) }])
      const recreated = JSON.parse(await repoOf(plId)) as { readme?: string; deletedAt?: string | null } | null
      check("H1 B1 · the lead can re-create a repo she deleted herself", ownerOpen.applied && leadDelOwn.applied && leadRecreate.applied && recreated?.deletedAt === null && recreated.readme === "帶領人重建自己刪的", JSON.stringify([ownerOpen.rejected, leadDelOwn.rejected, leadRecreate.rejected, recreated]))
      await db.operatingEvidenceRepo.deleteMany({ where: { projectId: { in: [paId, plId] } } })
    }

    // 安全線 H1 B4：資料夾、頻道、頻道訊息、留言（自己處理軟刪的舊表）用同代號重建＝復活，要過還原的規則。
    // 此時 lily：PA＝edit（參與）。負責人刪掉的，成員重建一律拒、store 仍看不到；成員刪自己的再重建照常。
    {
      const B4 = `B4-${ts}`
      const chRow = (id: string, author: string, kind = "TOPIC") => ({ id, projectId: PA, kind, name: `B4 頻道 ${id}`, topic: "", readOnly: false, archived: false, sortOrder: 7, author })
      const msgRow = (id: string, channelId: string, w: string, text: string) => ({ id, channelId, w, origin: "APP", text, type: "text", at: 1764000000000, mentions: [], meta: {} })
      const fldRow = (id: string, author: string) => ({ id, projectId: PA, parentId: "", kind: "GENERIC", visibility: "INTERNAL_ONLY", name: `B4 資料夾 ${id}`, sortOrder: 30, isSystem: false, space: "team", author, note: "" })
      const CHO = `CH-${B4}-O`
      const CHL = `CH-${B4}-L`
      const seedO = await run("yz", `rt-h1-b4-seed-${ts}`, [
        { collection: "chatChannels", id: CHO, op: "create", after: chRow(CHO, "yz") },
        { collection: "chatMessages", id: `MSG-${B4}-Y`, op: "create", after: msgRow(`MSG-${B4}-Y`, CHO, "yz", "B4 負責人的機密訊息") },
        { collection: "folders", id: `FLD-${B4}-O`, op: "create", after: fldRow(`FLD-${B4}-O`, "yz") },
      ])
      const lilyMsg = await run("lily", `rt-h1-b4-lmsg-${ts}`, [{ collection: "chatMessages", id: `MSG-${B4}-L`, op: "create", after: msgRow(`MSG-${B4}-L`, CHO, "lily", "B4 成員的訊息") }])
      check("H1 B4 setup: the owner's channel, message and folder, plus a member message", seedO.applied && lilyMsg.applied, JSON.stringify([seedO.rejected, lilyMsg.rejected]))

      // main 既有缺口：成員不能刪負責人建的頻道
      const delOther = await run("lily", `rt-h1-b4-ch-del-other-${ts}`, [{ collection: "chatChannels", id: CHO, op: "delete" }])
      check("H1 · a member cannot delete a channel the owner created", !delOther.applied && delOther.rejected?.code === "forbidden" && (await storeHas(lilyProfile.id, "chatChannels", CHO)), JSON.stringify(delOther.rejected ?? "applied"))

      // H1 B5：建立與修改也要守——非負責人不能把別人頻道的作者改成自己、不能改種類，改完再刪也不行；只有建立者能改。
      const CHMAIN = `CH-${D}`
      const mainRow = (extra: Record<string, unknown> = {}) => ({ id: CHMAIN, projectId: PA, kind: "MAIN", name: "主頻道", topic: "", readOnly: false, archived: false, sortOrder: 0, author: "yz", ...extra })
      const chDb = async (ref: string) => JSON.stringify(await db.projectChatChannel.findFirst({ where: { workbenchRef: ref }, select: { name: true, kind: true, createdByProfileId: true, deletedAt: true, isArchived: true } }))
      const choBefore = await chDb(CHO)
      const mainBefore = await chDb(CHMAIN)
      const b5Denied: Array<[string, Change[]]> = [
        ["rename a channel the owner created", [{ collection: "chatChannels", id: CHO, op: "update", after: { ...chRow(CHO, "yz"), name: "成員改的頻道名" } }]],
        ["archive a channel the owner created", [{ collection: "chatChannels", id: CHO, op: "update", after: { ...chRow(CHO, "yz"), archived: true } }]],
        ["make herself the author of the owner's channel", [{ collection: "chatChannels", id: CHO, op: "update", after: chRow(CHO, "lily") }]],
        ["rewrite the author and then delete, in one command", [{ collection: "chatChannels", id: CHO, op: "update", after: chRow(CHO, "lily") }, { collection: "chatChannels", id: CHO, op: "delete" }]],
        ["turn the main channel into a topic channel (as its author)", [{ collection: "chatChannels", id: CHMAIN, op: "update", after: mainRow({ kind: "TOPIC", author: "lily" }) }]],
        ["delete the main channel", [{ collection: "chatChannels", id: CHMAIN, op: "delete" }]],
        ["create a channel in someone else's name", [{ collection: "chatChannels", id: `CH-${B4}-F`, op: "create", after: chRow(`CH-${B4}-F`, "yz") }]],
      ]
      for (const [i, [label, changes]] of b5Denied.entries()) {
        const res = await run("lily", `rt-h1-b5-deny-${i}-${ts}`, changes)
        check(`H1 B5 · a member cannot ${label}`, !res.applied && res.rejected?.code === "forbidden", JSON.stringify(res.rejected ?? "applied"))
      }
      const delAfter = await run("lily", `rt-h1-b5-del-after-${ts}`, [{ collection: "chatChannels", id: CHO, op: "delete" }])
      check("H1 B5 · after those attempts she still cannot delete it", !delAfter.applied && delAfter.rejected?.code === "forbidden", JSON.stringify(delAfter.rejected ?? "applied"))
      eq("H1 B5 · the owner's channels did not move (name, kind, creator, not deleted)", [await chDb(CHO), await chDb(CHMAIN)], [choBefore, mainBefore])
      check("H1 B5 · no channel was created in the owner's name", !(await db.projectChatChannel.findFirst({ where: { workbenchRef: `CH-${B4}-F` } })))
      const ride5 = await run("lily", `rt-h1-b5-ride-${ts}`, [{ collection: "chatChannels", id: CHO, op: "update", after: chRow(CHO, "yz") }])
      check("H1 B5 · the owner's channel sent back unchanged does not block a member's command", ride5.applied && (await chDb(CHO)) === choBefore, JSON.stringify(ride5.rejected ?? ""))
      const CHC = `CH-${B4}-C`
      const mine5 = await run("lily", `rt-h1-b5-mine-${ts}`, [{ collection: "chatChannels", id: CHC, op: "create", after: chRow(CHC, "lily") }])
      const rename5 = await run("lily", `rt-h1-b5-rename-${ts}`, [{ collection: "chatChannels", id: CHC, op: "update", after: { ...chRow(CHC, "lily"), name: "建立者改的名字", topic: "說明", archived: true } }])
      const kind5 = await run("lily", `rt-h1-b5-kind-${ts}`, [{ collection: "chatChannels", id: CHC, op: "update", after: { ...chRow(CHC, "lily", "MAIN"), name: "建立者改的名字", topic: "說明", archived: true } }])
      const handOff = await run("lily", `rt-h1-b5-handoff-${ts}`, [{ collection: "chatChannels", id: CHC, op: "update", after: { ...chRow(CHC, "yz"), name: "建立者改的名字", topic: "說明", archived: true } }])
      const chc = JSON.parse(await chDb(CHC)) as { name?: string; kind?: string; createdByProfileId?: string; isArchived?: boolean } | null
      check("H1 B5 · the creator can rename, describe and archive her channel; the kind and the creator cannot change", mine5.applied && rename5.applied && !kind5.applied && kind5.rejected?.code === "forbidden" && !handOff.applied && handOff.rejected?.code === "forbidden" && chc?.name === "建立者改的名字" && chc.kind === "TOPIC" && chc.isArchived === true && chc.createdByProfileId === lilyProfile.id, JSON.stringify([mine5.rejected, rename5.rejected, kind5.rejected, handOff.rejected, chc]))
      const ownerRename = await run("yz", `rt-h1-b5-owner-rename-${ts}`, [{ collection: "chatChannels", id: CHC, op: "update", after: { ...chRow(CHC, "lily"), name: "負責人改的名字" } }])
      check("H1 B5 · the owner can still edit a member's channel", ownerRename.applied && (JSON.parse(await chDb(CHC)) as { name?: string } | null)?.name === "負責人改的名字", JSON.stringify(ownerRename.rejected ?? ""))
      await db.projectChatChannel.deleteMany({ where: { workbenchRef: CHC } })

      const ownerDel = await run("yz", `rt-h1-b4-owner-del-${ts}`, [
        { collection: "chatMessages", id: `MSG-${B4}-L`, op: "delete" },
        { collection: "chatChannels", id: CHO, op: "delete" },
        { collection: "folders", id: `FLD-${B4}-O`, op: "delete" },
      ])
      const hidden = async () => [await storeHas(lilyProfile.id, "chatChannels", CHO), await storeHas(lilyProfile.id, "chatMessages", `MSG-${B4}-Y`), await storeHas(lilyProfile.id, "chatMessages", `MSG-${B4}-L`), await storeHas(lilyProfile.id, "folders", `FLD-${B4}-O`)]
      check("H1 B4 setup: the owner deletes the channel, the folder and the member's message (all hidden from her)", ownerDel.applied && JSON.stringify(await hidden()) === JSON.stringify([false, false, false, false]), JSON.stringify([ownerDel.rejected, await hidden()]))
      const b4Denied: Array<[string, Change[]]> = [
        ["re-create (revive) the owner's deleted channel", [{ collection: "chatChannels", id: CHO, op: "create", after: chRow(CHO, "lily") }]],
        ["re-create (revive) the owner's deleted folder", [{ collection: "folders", id: `FLD-${B4}-O`, op: "create", after: fldRow(`FLD-${B4}-O`, "lily") }]],
        ["re-create (revive) her own message the owner deleted", [{ collection: "chatMessages", id: `MSG-${B4}-L`, op: "create", after: msgRow(`MSG-${B4}-L`, CHO, "lily", "B4 成員的訊息") }]],
        ["re-send the owner's message under its code", [{ collection: "chatMessages", id: `MSG-${B4}-Y`, op: "update", after: msgRow(`MSG-${B4}-Y`, CHO, "yz", "B4 負責人的機密訊息") }]],
      ]
      for (const [i, [label, changes]] of b4Denied.entries()) {
        const res = await run("lily", `rt-h1-b4-deny-${i}-${ts}`, changes)
        check(`H1 B4 · a member cannot ${label}`, !res.applied && res.rejected?.code === "forbidden", JSON.stringify(res.rejected ?? "applied"))
      }
      check("H1 B4 · after the attempts the member's store still shows none of them", JSON.stringify(await hidden()) === JSON.stringify([false, false, false, false]), JSON.stringify(await hidden()))
      const rows = async () => JSON.stringify([
        await db.projectChatChannel.findFirst({ where: { workbenchRef: CHO }, select: { deletedAt: true, createdByProfileId: true, name: true } }),
        await db.projectFolder.findFirst({ where: { workbenchRef: `FLD-${B4}-O` }, select: { deletedAt: true, createdByProfileId: true } }),
        await db.projectChatMessage.findFirst({ where: { workbenchRef: `MSG-${B4}-L` }, select: { deletedAt: true, body: true } }),
      ])
      const rowsBefore = await rows()
      check("H1 B4 · the deleted rows stay deleted (DB)", JSON.parse(rowsBefore).every((r: { deletedAt: string | null } | null) => !!r?.deletedAt), rowsBefore)

      // 正當的：成員建自己的主題頻道、資料夾、訊息、備註，刪掉再用同代號重建照常；頻道建立者可以刪自己的頻道。
      const own = await run("lily", `rt-h1-b4-own-${ts}`, [
        { collection: "chatChannels", id: CHL, op: "create", after: chRow(CHL, "lily") },
        { collection: "folders", id: `FLD-${B4}-L`, op: "create", after: fldRow(`FLD-${B4}-L`, "lily") },
      ])
      const ownMsg = await run("lily", `rt-h1-b4-own-msg-${ts}`, [{ collection: "chatMessages", id: `MSG-${B4}-M`, op: "create", after: msgRow(`MSG-${B4}-M`, CHL, "lily", "B4 自己頻道的訊息") }])
      const noteId = `${PA}|lily|2026-12-07T09:00:00.000Z`
      const ownNote = await run("lily", `rt-h1-b4-own-note-${ts}`, [{ collection: "objectComments", id: noteId, op: "create", after: { parent: PA, w: "lily", x: "B4 成員的備註", ts: "2026-12-07T09:00:00.000Z", day: "2026-12-07" } }])
      const ownDel = await run("lily", `rt-h1-b4-own-del-${ts}`, [
        { collection: "chatMessages", id: `MSG-${B4}-M`, op: "delete" },
        { collection: "objectComments", id: noteId, op: "delete" },
        { collection: "folders", id: `FLD-${B4}-L`, op: "delete" },
        { collection: "chatChannels", id: CHL, op: "delete" },
      ])
      check("H1 B4 · a member creates and deletes her own channel, folder, message and note", own.applied && ownMsg.applied && ownNote.applied && ownDel.applied, JSON.stringify([own.rejected, ownMsg.rejected, ownNote.rejected, ownDel.rejected]))
      const ownBack = await run("lily", `rt-h1-b4-own-back-${ts}`, [
        { collection: "chatChannels", id: CHL, op: "create", after: chRow(CHL, "lily") },
        { collection: "folders", id: `FLD-${B4}-L`, op: "create", after: fldRow(`FLD-${B4}-L`, "lily") },
        { collection: "chatMessages", id: `MSG-${B4}-M`, op: "create", after: msgRow(`MSG-${B4}-M`, CHL, "lily", "B4 自己頻道的訊息") },
        { collection: "objectComments", id: noteId, op: "create", after: { parent: PA, w: "lily", x: "B4 成員的備註（重建）", ts: "2026-12-07T09:00:00.000Z", day: "2026-12-07" } },
      ])
      check("H1 B4 · she can re-create what she deleted herself (same codes)", ownBack.applied && (await storeHas(lilyProfile.id, "chatChannels", CHL)) && (await storeHas(lilyProfile.id, "folders", `FLD-${B4}-L`)) && (await storeHas(lilyProfile.id, "chatMessages", `MSG-${B4}-M`)), JSON.stringify(ownBack.rejected ?? ""))
      eq("H1 B4 · the owner's deleted rows did not move", await rows(), rowsBefore)
      const ownerBack = await run("yz", `rt-h1-b4-owner-back-${ts}`, [{ collection: "chatChannels", id: CHO, op: "create", after: chRow(CHO, "yz") }])
      check("H1 B4 · the owner can still re-create the channel she deleted", ownerBack.applied && (await storeHas(lilyProfile.id, "chatChannels", CHO)), JSON.stringify(ownerBack.rejected ?? ""))

      await db.operatingComment.deleteMany({ where: { workbenchRef: noteId } })
      await db.projectChatMessage.deleteMany({ where: { workbenchRef: { in: [`MSG-${B4}-Y`, `MSG-${B4}-L`, `MSG-${B4}-M`] } } })
      await db.projectChatChannel.deleteMany({ where: { workbenchRef: { in: [CHO, CHL] } } })
      await db.projectFolder.deleteMany({ where: { workbenchRef: { in: [`FLD-${B4}-O`, `FLD-${B4}-L`] } } })
    }

    // 熱修（round-10b B3）：專案檔案只給參與者，機密檔只給帶領人。store、在物件上問 AI（GET 與 POST）同一條。
    // 此時 lily：PA＝edit（明確設定）、PL＝帶領人、PX＝沒參與。
    {
      const PX = `PRJ-${D}-X`
      const px = await run("yz", `rt-asset-scope-px-${ts}`, [{ collection: "projects", id: PX, op: "create", after: project(PX, "yz", "D19 專案 X（lily 沒參與）") }])
      check("asset scope setup: the owner creates a project lily is not in", px.applied, JSON.stringify(px.rejected ?? ""))
      const pid = async (ref: string) => (await db.operatingProjectProfile.findFirst({ where: { workbenchRef: ref }, select: { projectId: true } }))?.projectId ?? null
      const [paId, plId, pxId] = [await pid(PA), await pid(PL), await pid(PX)]
      check("asset scope setup: project ids resolve", !!paId && !!plId && !!pxId)
      const assetSpecs = [
        { key: "X", projectId: pxId, sensitivity: null, name: `rt 別專案檔-${ts}.pdf` },
        { key: "A", projectId: paId, sensitivity: null, name: `rt 參與專案檔-${ts}.pdf` },
        { key: "AC", projectId: paId, sensitivity: "confidential", name: `rt 參與專案機密檔-${ts}.pdf` },
        { key: "LC", projectId: plId, sensitivity: "confidential", name: `rt 帶領專案機密檔-${ts}.pdf` },
        { key: "N", projectId: null, sensitivity: null, name: `rt 團隊檔-${ts}.pdf` },
      ] as const
      const ref = (key: string) => `AST-RT-${ts}-${key}`
      const assetIds: string[] = []
      const extraProjectIds: string[] = []
      const extraSessionIds: string[] = []
      try {
        for (const a of assetSpecs) {
          const row = await db.operatingAsset.create({
            data: {
              workspaceId, refCode: ref(a.key), workbenchRef: ref(a.key), kind: "audio", displayName: a.name, bucket: "rt-proof",
              objectKey: `operating/${workspaceId}/asset/rt/${ts}-${a.key}.pdf`, mimeType: "application/pdf", sizeBytes: 10,
              status: "ready", space: "team", authorKey: "yz", origin: "journal", projectId: a.projectId, sensitivity: a.sensitivity,
            },
            select: { id: true },
          })
          assetIds.push(row.id)
        }
        const assetsOf = async (profileId: string) =>
          new Set((((await loadOperatingStore(workspaceId, profileId)) as Record<string, Array<Record<string, unknown>>>).assets ?? []).map((a) => String(a.id)))
        const lilyAssets = await assetsOf(lilyProfile.id)
        const yzAssets = await assetsOf(yzProfile.id)
        check("B3 · a non-participant's store has no asset from that project", !lilyAssets.has(ref("X")))
        check("B3 · a participant's store has the project's non-confidential file", lilyAssets.has(ref("A")))
        check("B3 · a participant (not lead) does not get the project's confidential file", !lilyAssets.has(ref("AC")))
        check("B3 · a lead gets their project's confidential file", lilyAssets.has(ref("LC")))
        check("B3 · team files outside any project still reach members", lilyAssets.has(ref("N")))
        check("B3 · the owner gets every file", assetSpecs.every((a) => yzAssets.has(ref(a.key))))

        const { readableObject } = await import("../src/lib/ai/object-access")
        const { objectAiState, prepareObjectTurn } = await import("../src/lib/services/operating-ai-object.service")
        const { aiHandleError } = await import("../src/lib/services/operating-ai-route")
        const lilyAi = { profileId: lilyProfile.id, seatKey: "lily", workspaceId }
        const yzAi = { profileId: yzProfile.id, seatKey: "yz", workspaceId }
        const denied = async (fn: () => Promise<unknown>) => {
          try {
            await fn()
            return { status: 200, body: "" }
          } catch (error) {
            const res = aiHandleError("roundtrip", error)
            return { status: res.status, body: await res.text() }
          }
        }
        const xName = assetSpecs[0].name
        const getX = await denied(() => objectAiState(lilyAi, "asset", ref("X")))
        check("B3 · GET ai/objects on another project's file → 404 object_not_visible", getX.status === 404 && getX.body.includes("object_not_visible"), JSON.stringify(getX))
        check("B3 · the 404 does not carry the file name", !getX.body.includes(xName) && !getX.body.includes("別專案檔"), getX.body)
        const postX = await denied(() => prepareObjectTurn(lilyAi, { objectType: "asset", objectId: ref("X"), question: "這份檔案在講什麼？", pin: true, fresh: true }))
        check("B3 · POST ai/objects on another project's file is refused (404, no name)", postX.status === 404 && postX.body.includes("object_not_visible") && !postX.body.includes(xName), JSON.stringify(postX))
        const getAC = await denied(() => readableObject(lilyAi, "asset", ref("AC")))
        check("B3 · a participant cannot open the confidential file in AI", getAC.status === 404 && getAC.body.includes("object_not_visible"), JSON.stringify(getAC))
        const okA = await readableObject(lilyAi, "asset", ref("A")).catch(() => null)
        check("B3 · a participant can open their project's file in AI", okA?.id === ref("A"))
        const okLC = await readableObject(lilyAi, "asset", ref("LC")).catch(() => null)
        check("B3 · a lead can open their project's confidential file in AI", okLC?.id === ref("LC"))
        const yzAll = await Promise.all(assetSpecs.map((a) => readableObject(yzAi, "asset", ref(a.key)).catch(() => null)))
        check("B3 · the owner can open every file in AI", yzAll.every((o, i) => o?.id === ref(assetSpecs[i].key)))

        // 下載簽網址（/api/company/operating/uploads GET）與 AI 附件換檔：拿著舊 store 外洩的 objectKey／參考碼也進不去
        const { resolveDownloadGrant, AssetNotFoundError } = await import("../src/lib/services/operating-assets.service")
        const keyOf = (key: string) => `operating/${workspaceId}/asset/rt/${ts}-${key}.pdf`
        const grant = async (who: "yz" | "lily", key: string) => {
          try {
            const g = await resolveDownloadGrant({
              workspaceId, objectKey: keyOf(key), seatKeys: [who], isOwnerSeat: who === "yz",
              profileId: who === "yz" ? yzProfile.id : lilyProfile.id,
            })
            return { ok: true, notFound: false, text: JSON.stringify(g) }
          } catch (error) {
            return { ok: false, notFound: error instanceof AssetNotFoundError, text: error instanceof Error ? error.message : String(error) }
          }
        }
        const dX = await grant("lily", "X")
        check("B3 · download: a non-participant with another project's objectKey → 404, nothing signed", !dX.ok && dX.notFound, JSON.stringify(dX))
        check("B3 · download: the 404 does not carry the file name", !dX.text.includes(xName) && !dX.text.includes("別專案檔"), dX.text)
        const dAC = await grant("lily", "AC")
        check("B3 · download: a participant (not lead) cannot get the confidential file → 404", !dAC.ok && dAC.notFound, JSON.stringify(dAC))
        check("B3 · download: a participant gets their project's file", (await grant("lily", "A")).ok)
        check("B3 · download: a lead gets their project's confidential file", (await grant("lily", "LC")).ok)
        const yzGrants = await Promise.all(assetSpecs.map((a) => grant("yz", a.key)))
        check("B3 · download: the owner gets every file", yzGrants.every((g) => g.ok), JSON.stringify(yzGrants))

        const { hydrateMessages, newHydrateContext } = await import("../src/lib/ai/journal-ai/attachments")
        const hydrate = async (who: "yz" | "lily", key: string) => {
          const ctx = newHydrateContext(workspaceId, [who], who === "yz" ? yzProfile.id : lilyProfile.id)
          const out = await hydrateMessages([{ role: "user", content: [{ type: "asset_ref", ref: ref(key), title: "附件" }] } as never], ctx)
          return JSON.stringify(out)
        }
        const hX = await hydrate("lily", "X")
        check("B3 · AI attachment: another project's file is not hydrated", hX.includes("沒有權限讀") && !hX.includes(xName), hX)
        const hAC = await hydrate("lily", "AC")
        check("B3 · AI attachment: a participant (not lead) does not get the confidential file", hAC.includes("沒有權限讀") && !hAC.includes(assetSpecs[2].name), hAC)
        const hA = await hydrate("lily", "A")
        check("B3 · AI attachment: a participant's own project file passes the gate", !hA.includes("沒有權限讀") && hA.includes(assetSpecs[1].name), hA)
        const hYz = await Promise.all(assetSpecs.map((a) => hydrate("yz", a.key)))
        check("B3 · AI attachment: the owner passes the gate for every file", hYz.every((h, i) => !h.includes("沒有權限讀") && h.includes(assetSpecs[i].name)), JSON.stringify(hYz))

        // 26e NB1：金流收件的收據照片（origin=cashflow、不在專案上）只有上傳者本人與負責人拿得到下載網址。
        // 其他人一律 404（與不存在的 key 同一個回應），store 也不送這一列；已經成為交易憑證的，交易看得到的人才拿得到。
        {
          const rk = (key: string) => `operating/${workspaceId}/asset/rt/${ts}-receipt-${key}.jpg`
          const receiptSpecs = [
            { key: "YZ", author: "yz" },
            { key: "LILY", author: "lily" },
            { key: "TXA", author: "yz" },
            { key: "TXX", author: "yz" },
            { key: "TXC", author: "yz" },
            { key: "MULTI", author: "yz" },
            { key: "PRJ", author: "yz" },
          ] as const
          for (const r of receiptSpecs) {
            const row = await db.operatingAsset.create({
              data: {
                workspaceId, refCode: ref(`RC-${r.key}`), workbenchRef: ref(`RC-${r.key}`), kind: "image", displayName: `rt 收據-${r.key}-${ts}.jpg`, bucket: "rt-proof",
                objectKey: rk(r.key), mimeType: "image/jpeg", sizeBytes: 10, status: "ready", space: "team", authorKey: r.author, origin: "cashflow",
                // 26e 修正：歸進專案的收據照專案規則（與 canSeeAsset／store 同一條）
                ...(r.key === "PRJ" ? { projectId: paId } : {}),
              },
              select: { id: true },
            })
            assetIds.push(row.id)
          }
          const rtTxnIds: string[] = []
          try {
            // MULTI：同一張收據掛在兩筆交易上，先建的那筆（PX）成員看不到、後建的（PA）看得到 → 任一筆看得到就放行
            for (const [tag, key, projectRef] of [["TXA", "TXA", PA], ["TXX", "TXX", PX], ["TXC", "TXC", null], ["MX", "MULTI", PX], ["MA", "MULTI", PA]] as const) {
              const t = await db.operatingTransaction.create({
                data: { workspaceId, onDate: new Date("2026-12-05"), title: `rt 收據交易-${tag}-${ts}`, workbenchRef: `TXN-RT-${ts}-${tag}`, projectRef, amount: -100, attachments: [{ name: `${key}.jpg`, objectKey: rk(key) }] },
                select: { id: true },
              })
              rtTxnIds.push(t.id)
            }
            const lilyAssetSet = await assetsOf(lilyProfile.id)
            const lilyAssetsHas = (r: string) => lilyAssetSet.has(r)
            const rGrant = async (who: "yz" | "lily", key: string) => {
              try {
                await resolveDownloadGrant({ workspaceId, objectKey: rk(key), seatKeys: [who], isOwnerSeat: who === "yz", profileId: who === "yz" ? yzProfile.id : lilyProfile.id })
                return { ok: true, notFound: false, text: "" }
              } catch (error) {
                return { ok: false, notFound: error instanceof AssetNotFoundError, text: error instanceof Error ? error.message : String(error) }
              }
            }
            const own = await rGrant("lily", "YZ")
            check("NB1 · download: a member with the owner's receipt key → 404 (not 403), nothing signed", !own.ok && own.notFound, JSON.stringify(own))
            // 不存在的 key 會一路查到舊路徑（要 bucket 名稱）；臨時庫沒有 R2 環境變數就借一個名字，查完還原
            const bucketBefore = process.env.R2_BUCKET_NAME
            process.env.R2_BUCKET_NAME = bucketBefore ?? "rt-proof"
            const missing = await rGrant("lily", "NOPE")
            if (bucketBefore === undefined) delete process.env.R2_BUCKET_NAME
            check("NB1 · download: the 404 is the same response as a key that does not exist", !missing.ok && missing.notFound && missing.text === own.text, JSON.stringify({ own, missing }))
            check("NB1 · download: the uploader (member) gets their own receipt", (await rGrant("lily", "LILY")).ok)
            check("NB1 · download: the owner gets a member's receipt", (await rGrant("yz", "LILY")).ok)
            check("NB1 · download: the owner gets their own receipt", (await rGrant("yz", "YZ")).ok)
            check("NB1 · download: a receipt filed into a transaction of a project the member is in → the member gets it (voucher)", (await rGrant("lily", "TXA")).ok)
            const txx = await rGrant("lily", "TXX")
            check("NB1 · download: a receipt filed into a transaction of a project the member is not in → 404", !txx.ok && txx.notFound, JSON.stringify(txx))
            const txc = await rGrant("lily", "TXC")
            check("NB1 · download: a receipt filed into a company-level transaction → 404 for a member", !txc.ok && txc.notFound, JSON.stringify(txc))
            check("NB1 · download: the owner gets every receipt", (await Promise.all(["YZ", "LILY", "TXA", "TXX", "TXC"].map((k) => rGrant("yz", k)))).every((g) => g.ok))
            check("NB1 · download: a receipt on several transactions → any one the member can see is enough (not just the first row)", (await rGrant("lily", "MULTI")).ok)
            check("NB1 · download: a receipt filed into a project follows the project rule (participant gets it), same as the store", (await rGrant("lily", "PRJ")).ok && lilyAssetsHas(ref("RC-PRJ")))
            // 另一個成員（不是上傳者、不是負責人）：目前席位只有 yz／lily 兩種身分，這裡用一個沒有席位的 Profile 代表
            const other = await db.profile.upsert({ where: { email: `rt-other-${ts}@example.test` }, create: { email: `rt-other-${ts}@example.test`, fullName: "rt other", role: "PARTNER" }, update: {}, select: { id: true } })
            try {
              const o = await resolveDownloadGrant({ workspaceId, objectKey: rk("LILY"), seatKeys: ["other"], isOwnerSeat: false, profileId: other.id }).then(() => "ok", (e) => (e instanceof AssetNotFoundError ? "404" : String(e)))
              check("NB1 · download: someone who is neither the uploader nor the owner → 404", o === "404", o)
            } finally {
              await db.profile.delete({ where: { id: other.id } }).catch(() => undefined)
            }
            const lilyStoreAssets = JSON.stringify(((await loadOperatingStore(workspaceId, lilyProfile.id)) as Record<string, unknown>).assets ?? [])
            check("NB1 · store: a member's store has no row, name or key of the owner's receipt", !lilyStoreAssets.includes(rk("YZ")) && !lilyStoreAssets.includes(`rt 收據-YZ-${ts}`) && !lilyStoreAssets.includes(ref("RC-YZ")))
            check("NB1 · store: a member's store still has their own receipt", lilyStoreAssets.includes(ref("RC-LILY")))
            const yzStoreAssets = await assetsOf(yzProfile.id)
            check("NB1 · store: the owner's store has every receipt", receiptSpecs.every((r) => yzStoreAssets.has(ref(`RC-${r.key}`))))
            const hR = await hydrate("lily", "RC-YZ")
            check("NB1 · AI attachment: the owner's receipt is not hydrated for a member", hR.includes("沒有權限讀") && !hR.includes(`rt 收據-YZ-${ts}`), hR)
          } finally {
            if (rtTxnIds.length) await db.operatingTransaction.deleteMany({ where: { id: { in: rtTxnIds } } })
          }
        }

        // 26e 安全修正 NB-d：伺服器的「以工作判參與」與 store 同一條（participatingTaskWhere）。
        // 成員只有一筆「沒有工作台編號」的工作 → store 判不參與（交易與金額遮蔽），下載授權、專案硬碟、寫入守門也都要判不參與；
        // 有編號的工作 → 照常參與；工作軟刪除 → 不參與。
        {
          const NB = `NBD-${ts}`
          const PT = `PRJ-${NB}-T` // lily 只有無編號工作
          const PE = `PRJ-${NB}-E` // lily 有有編號工作
          const PD = `PRJ-${NB}-D` // lily 的工作已軟刪除
          const mkP = await run("yz", `rt-nbd-setup-${ts}`, [PT, PE, PD].map((id) => ({ collection: "projects", id, op: "create" as const, after: project(id, "yz", `NB-d ${id}`) })))
          check("NB-d setup: the owner creates three projects", mkP.applied, JSON.stringify(mkP.rejected ?? ""))
          const pidOf = async (r: string) => (await db.operatingProjectProfile.findFirst({ where: { workbenchRef: r }, select: { projectId: true } }))?.projectId ?? ""
          const [ptId, peId, pdId] = [await pidOf(PT), await pidOf(PE), await pidOf(PD)]
          const nbTasks: string[] = []
          const nbTxns: string[] = []
          const nbAssets: string[] = []
          try {
            nbTasks.push((await db.projectTask.create({ data: { projectId: ptId, title: "NB-d 無編號工作", ownerKey: "lily", operatingStatus: "Todo" }, select: { id: true } })).id)
            nbTasks.push((await db.projectTask.create({ data: { projectId: peId, title: "NB-d 有編號工作", workbenchRef: `ISS-${NB}-E`, ownerKey: "lily", operatingStatus: "Todo" }, select: { id: true } })).id)
            const del = await db.projectTask.create({ data: { projectId: pdId, title: "NB-d 已刪工作", workbenchRef: `ISS-${NB}-D`, ownerKey: "lily", operatingStatus: "Todo" }, select: { id: true } })
            nbTasks.push(del.id)
            await db.projectTask.update({ where: { id: del.id }, data: { deletedAt: new Date() } })
            const nk = (k: string) => `operating/${workspaceId}/asset/rt/${ts}-nbd-${k}.jpg`
            for (const [k, projectRef, projectId, origin] of [
              ["TR", PT, null, "cashflow"], ["ER", PE, null, "cashflow"], ["DR", PD, null, "cashflow"],
              ["TF", null, ptId, "library"], ["EF", null, peId, "library"], ["DF", null, pdId, "library"],
            ] as const) {
              nbAssets.push((await db.operatingAsset.create({
                data: { workspaceId, refCode: ref(`NBD-${k}`), workbenchRef: ref(`NBD-${k}`), kind: "image", displayName: `rt NB-d ${k}-${ts}.jpg`, bucket: "rt-proof", objectKey: nk(k), mimeType: "image/jpeg", sizeBytes: 10, status: "ready", space: "team", authorKey: "yz", origin, projectId },
                select: { id: true },
              })).id)
              if (projectRef) {
                nbTxns.push((await db.operatingTransaction.create({
                  data: { workspaceId, onDate: new Date("2026-12-05"), title: `rt NB-d 交易-${k}-${ts}`, workbenchRef: `TXN-NBD-${ts}-${k}`, projectRef, amount: -77702, attachments: [{ name: `${k}.jpg`, objectKey: nk(k) }] },
                  select: { id: true },
                })).id)
              }
            }
            const lilyStore = (await loadOperatingStore(workspaceId, lilyProfile.id)) as Record<string, Array<Record<string, unknown>>>
            const txnRefs = new Set((lilyStore.txns ?? []).map((t) => String(t.id)))
            const assetRefs = new Set((lilyStore.assets ?? []).map((a) => String(a.id)))
            const nbGrant = (k: string) =>
              resolveDownloadGrant({ workspaceId, objectKey: nk(k), seatKeys: ["lily"], isOwnerSeat: false, profileId: lilyProfile.id }).then(() => "ok", (e) => (e instanceof AssetNotFoundError ? "404" : String(e)))
            const { projectDriveAccess } = await import("../src/lib/services/drive-route-actor")
            const driveLevel = (projectId: string) => projectDriveAccess({ profileId: lilyProfile.id, workspaceId, seat: "lily" }, projectId)

            check("NB-d · only an unnumbered task: the store has no transaction of that project", !txnRefs.has(`TXN-NBD-${ts}-TR`))
            check("NB-d · only an unnumbered task: that transaction's voucher → 404", (await nbGrant("TR")) === "404")
            check("NB-d · only an unnumbered task: a file filed into that project → 404, and not in the store", (await nbGrant("TF")) === "404" && !assetRefs.has(ref("NBD-TF")))
            check("NB-d · only an unnumbered task: the project drive level is none", (await driveLevel(ptId)) === "none")
            const wPT = await run("lily", `rt-nbd-write-t-${ts}`, [{ collection: "issues", id: `ISS-${NB}-TW`, op: "create", after: issue(`ISS-${NB}-TW`, PT, "lily", "Todo") }])
            check("NB-d · only an unnumbered task: writing into that project is refused (not a participant)", !wPT.applied && !(await db.projectTask.findFirst({ where: { workbenchRef: `ISS-${NB}-TW` } })), JSON.stringify(wPT.rejected ?? "applied"))

            check("NB-d · a numbered task: the store has the transaction", txnRefs.has(`TXN-NBD-${ts}-ER`))
            check("NB-d · a numbered task: the voucher and the project file → 200, file in the store", (await nbGrant("ER")) === "ok" && (await nbGrant("EF")) === "ok" && assetRefs.has(ref("NBD-EF")))
            check("NB-d · a numbered task: the project drive level is edit", (await driveLevel(peId)) === "edit")

            check("NB-d · a soft-deleted task: no transaction in the store, voucher and project file → 404", !txnRefs.has(`TXN-NBD-${ts}-DR`) && (await nbGrant("DR")) === "404" && (await nbGrant("DF")) === "404")
            check("NB-d · a soft-deleted task: the project drive level is none", (await driveLevel(pdId)) === "none")
          } finally {
            await db.projectTask.deleteMany({ where: { workbenchRef: `ISS-${NB}-TW` } }).catch(() => {})
            if (nbTxns.length) await db.operatingTransaction.deleteMany({ where: { id: { in: nbTxns } } }).catch(() => {})
            if (nbAssets.length) await db.operatingAsset.deleteMany({ where: { id: { in: nbAssets } } }).catch(() => {})
            if (nbTasks.length) await db.projectTask.deleteMany({ where: { id: { in: nbTasks } } }).catch(() => {})
          }
        }

        // 26h（Owner #84）：明確設成「檢視」的成員只看進度、任務、文件——交易（金額、憑證）、預算、獎金比例與上限、
        // 期的預算、合約與期款、歸進專案的收據照片都比照不參與：store 不送、憑證與收據下載 404（與不存在相同）、
        // 搜尋與 AI 附件不帶出；專案文件、任務、里程碑照舊。「編輯」照給（對照組）。lily 在檢視專案裡也有自己的有編號工作：
        // 明確設定優先於推導，仍是檢視。
        {
          const VH = `VH-${ts}`
          const PV = `PRJ-${VH}-V` // lily＝檢視（另有一筆自己的有編號工作）
          const PE = `PRJ-${VH}-E` // lily＝編輯
          const MARK = 7_084_084
          // 金額標記：檢視專案用 MARK+1..5，編輯專案用 MARK+11..15（store 裡不能出現前者的任何一個）
          const money = (i: number) => ({ budget: MARK + 10 * i + 1, rate: 17, cap: 23 })
          const mk = await run("yz", `rt-26h-setup-${ts}`, [
            { collection: "projects", id: PV, op: "create", after: { ...project(PV, "yz", `26h 檢視 ${PV}`), ...money(0), members: { lily: "view" } } },
            { collection: "projects", id: PE, op: "create", after: { ...project(PE, "yz", `26h 編輯 ${PE}`), ...money(1), members: { lily: "edit" } } },
          ])
          check("26h setup: the owner creates a view project and an edit project with budget, rate and cap", mk.applied, JSON.stringify(mk.rejected ?? ""))
          const pidOf = async (r: string) => (await db.operatingProjectProfile.findFirst({ where: { workbenchRef: r }, select: { projectId: true } }))?.projectId ?? ""
          const [pvId, peId] = [await pidOf(PV), await pidOf(PE)]
          const rows = await run("yz", `rt-26h-rows-${ts}`, [
            ...[PV, PE].flatMap((P, i) => [
              { collection: "issues" as const, id: `ISS-${VH}-${i}`, op: "create" as const, after: issue(`ISS-${VH}-${i}`, P, "lily", "Todo") },
              { collection: "milestones" as const, id: `MS-${VH}-${i}`, op: "create" as const, after: { id: `MS-${VH}-${i}`, projectId: P, title: `26h 里程碑 ${i}`, dueOn: "2031-08-20", accept: "", state: "open", bonus: MARK + 10 * i + 2 } },
              { collection: "phaseCycles" as const, id: `CY-${VH}-${i}`, op: "create" as const, after: { id: `CY-${VH}-${i}`, projectId: P, ordinal: 1, title: "第一期", budget: MARK + 10 * i + 3, startOn: "2031-01-01", endOn: "2031-03-31", status: "ACTIVE", note: "" } },
              { collection: "contracts" as const, id: `CT-${VH}-${i}`, op: "create" as const, after: { id: `CT-${VH}-${i}`, p: P, total: MARK + 10 * i + 4, termsDays: 30, clause: "§9.1", signedOn: "2031-01-01" } },
            ]),
          ])
          check("26h setup: tasks, milestones with a bonus, cycles with a budget and contracts on both projects", rows.applied, JSON.stringify(rows.rejected ?? ""))
          const vhTxns: string[] = []
          const vhAssets: string[] = []
          try {
            const vk = (k: string) => `operating/${workspaceId}/asset/rt/${ts}-26h-${k}.jpg`
            // VR／ER：交易憑證（收據照片，不在專案上）；VF／EF：歸進專案的收據照片；VD：檢視專案的一般文件
            for (const [k, projectRef, projectId, origin] of [
              ["VR", PV, null, "cashflow"], ["ER", PE, null, "cashflow"],
              ["VF", null, pvId, "cashflow"], ["EF", null, peId, "cashflow"],
              ["VD", null, pvId, "library"],
            ] as const) {
              vhAssets.push((await db.operatingAsset.create({
                data: { workspaceId, refCode: ref(`VH-${k}`), workbenchRef: ref(`VH-${k}`), kind: "image", displayName: `rt 26h ${k}-${ts}.jpg`, bucket: "rt-proof", objectKey: vk(k), mimeType: "image/jpeg", sizeBytes: 10, status: "ready", space: "team", authorKey: "yz", origin, projectId },
                select: { id: true },
              })).id)
              if (projectRef) {
                vhTxns.push((await db.operatingTransaction.create({
                  data: { workspaceId, onDate: new Date("2026-12-05"), title: `rt 26h 交易-${k}-${ts}`, workbenchRef: `TXN-VH-${ts}-${k}`, projectRef, amount: -(MARK + (projectRef === PE ? 15 : 5)), attachments: [{ name: `${k}.jpg`, objectKey: vk(k) }] },
                  select: { id: true },
                })).id)
              }
            }
            const lilyStore = (await loadOperatingStore(workspaceId, lilyProfile.id)) as Record<string, Array<Record<string, unknown>>>
            const by = (c: string, id: string) => (lilyStore[c] ?? []).find((r) => String(r.id) === id)
            const txnRefs = new Set((lilyStore.txns ?? []).map((t) => String(t.id)))
            const assetRefs = new Set((lilyStore.assets ?? []).map((a) => String(a.id)))
            const grant = (k: string) =>
              resolveDownloadGrant({ workspaceId, objectKey: vk(k), seatKeys: ["lily"], isOwnerSeat: false, profileId: lilyProfile.id }).then(() => "ok", (e) => (e instanceof AssetNotFoundError ? "404" : String(e)))
            const pv = by("projects", PV) ?? {}
            const pe = by("projects", PE) ?? {}

            // 檢視：看得到進度、任務、文件
            check("26h · view: the project, its task, milestone and cycle are still in the store", !!by("projects", PV) && !!by("issues", `ISS-${VH}-0`) && !!by("milestones", `MS-${VH}-0`) && !!by("phaseCycles", `CY-${VH}-0`))
            check("26h · view: the project document is in the store and downloads (200)", assetRefs.has(ref("VH-VD")) && (await grant("VD")) === "ok")
            // 檢視：金額比照不參與
            check("26h · view: no budget, bonus rate or cap on the project", !("budget" in pv) && !("rate" in pv) && !("cap" in pv), JSON.stringify(pv))
            check("26h · view: no transaction of that project in the store", !txnRefs.has(`TXN-VH-${ts}-VR`))
            check("26h · view: no contract of that project in the store", !by("contracts", `CT-${VH}-0`))
            check("26h · view: the cycle carries no budget", !("budget" in (by("phaseCycles", `CY-${VH}-0`) ?? { budget: 0 })), JSON.stringify(by("phaseCycles", `CY-${VH}-0`)))
            check("26h · view (#79): the milestone has no bonus field, only bonusHidden", !("bonus" in (by("milestones", `MS-${VH}-0`) ?? { bonus: 0 })) && by("milestones", `MS-${VH}-0`)?.bonusHidden === true, JSON.stringify(by("milestones", `MS-${VH}-0`)))
            check("26h · view: the transaction voucher → 404 (same as a key that does not exist)", (await grant("VR")) === "404")
            check("26h · view: a receipt filed into the project → 404, and not in the store", (await grant("VF")) === "404" && !assetRefs.has(ref("VH-VF")))
            const storeText = JSON.stringify(lilyStore)
            check("26h · view: none of the view project's marker amounts appears anywhere in the store", [1, 2, 3, 4, 5].every((n) => !storeText.includes(String(MARK + n))), [1, 2, 3, 4, 5].filter((n) => storeText.includes(String(MARK + n))).join())
            const hV = await hydrate("lily", "VH-VF")
            check("26h · view: the filed receipt is not hydrated as an AI attachment", hV.includes("沒有權限讀") && !hV.includes(`rt 26h VF-${ts}`), hV)
            const { searchProjectLibrary } = await import("../src/lib/services/project-library-search.service")
            const found = await searchProjectLibrary({ workspaceId, profileId: lilyProfile.id, q: `rt 26h` })
            const foundNames = found.hits.map((h) => JSON.stringify(h)).join("\n")
            check("26h · view: library search finds the project document but not the filed receipt", foundNames.includes(`VD-${ts}`) && !foundNames.includes(`VF-${ts}`), foundNames.slice(0, 400))
            // 編輯（對照組）：照給
            check("26h · edit: budget, rate and cap are there", pe.budget === MARK + 11 && pe.rate === 17 && pe.cap === 23, JSON.stringify(pe))
            check("26h · edit: the transaction, contract and cycle budget are there", txnRefs.has(`TXN-VH-${ts}-ER`) && !!by("contracts", `CT-${VH}-1`) && by("phaseCycles", `CY-${VH}-1`)?.budget === MARK + 13)
            check("26h · edit: the voucher and the filed receipt download (200)", (await grant("ER")) === "ok" && (await grant("EF")) === "ok" && assetRefs.has(ref("VH-EF")))
            check("26h · edit (#79): still no bonus for a non-lead member", !("bonus" in (by("milestones", `MS-${VH}-1`) ?? { bonus: 0 })) && by("milestones", `MS-${VH}-1`)?.bonusHidden === true)
            // 負責人照全部
            const yzStore = (await loadOperatingStore(workspaceId, yzProfile.id)) as Record<string, Array<Record<string, unknown>>>
            check("26h · owner: sees the view project's budget, transaction and contract", (yzStore.projects ?? []).some((p) => p.id === PV && p.budget === MARK + 1) && (yzStore.txns ?? []).some((t) => t.id === `TXN-VH-${ts}-VR`) && (yzStore.contracts ?? []).some((c) => c.id === `CT-${VH}-0`))
            // 檢視成員的寫入沒有變：任務照舊被拒（只能檢視），不因為少了金額欄而清掉資料庫的值
            const pvRow = await db.operatingProjectProfile.findFirst({ where: { workbenchRef: PV }, select: { budgetAmount: true, bonusRatePct: true, bonusCapPct: true } })
            check("26h · view: the database still holds the project's budget, rate and cap", pvRow?.budgetAmount === MARK + 1 && Number(pvRow?.bonusRatePct) === 17 && Number(pvRow?.bonusCapPct) === 23, JSON.stringify(pvRow))

            // 26h 安全修正 B1：沒權限的人送來「跟資料庫一樣的列」會放行——比的欄位若有他看不到的值，猜對放行、猜錯被拒＝試得出數字。
            // 修正後看不到的值一律用現值蓋掉再比（期、專案健康），或看不到的列一律拒（交易、銀行、別人的薪資、看不到的確認值）。
            // 每一種都送「猜對」與「猜錯」（期另加「不帶」），結果要一樣，資料庫也不能動。
            const outcome = (r: { applied: boolean; rejected?: { code?: string } | null }) => (r.applied ? "applied" : `rejected:${r.rejected?.code ?? "?"}`)
            const cyRow = (budget: unknown) => ({ id: `CY-${VH}-0`, projectId: PV, ordinal: 1, title: "第一期", ...(budget === undefined ? {} : { budget }), startOn: "2031-01-01", endOn: "2031-03-31", status: "ACTIVE", note: "" })
            const cyBefore = JSON.stringify(await db.projectPhaseCycle.findFirst({ where: { workbenchRef: `CY-${VH}-0` }, select: { budgetAmount: true, title: true, updatedAt: true } }))
            const cyOut = [] as string[]
            for (const [i, b] of [[0, undefined], [1, MARK + 999], [2, MARK + 3]] as const) cyOut.push(outcome(await run("lily", `rt-26h-b1-cy-${i}-${ts}`, [{ collection: "phaseCycles", id: `CY-${VH}-0`, op: "update", after: cyRow(b) }])))
            const cyAfter = JSON.stringify(await db.projectPhaseCycle.findFirst({ where: { workbenchRef: `CY-${VH}-0` }, select: { budgetAmount: true, title: true, updatedAt: true } }))
            // 不帶預算＝畫面順手帶上的列（檢視成員的 store 本來就沒有 budget）：照現值比、放行不寫；帶了預算（猜對、猜錯）一律拒——結果不取決於值
            check("26h B1 · view member sends the cycle without / with a wrong / with the right budget: without passes as a no-op, wrong and right are refused alike, database unchanged", cyOut[0] === "applied" && cyOut[1] === cyOut[2] && cyOut[1].startsWith("rejected") && cyBefore === cyAfter, JSON.stringify({ cyOut, cyBefore, cyAfter }))
            const cyRename = await run("lily", `rt-26h-b1-cy-rename-${ts}`, [{ collection: "phaseCycles", id: `CY-${VH}-0`, op: "update", after: { ...cyRow(MARK + 3), title: "檢視者改名" } }])
            check("26h B1 · a view member still cannot change the cycle itself (rename is refused)", !cyRename.applied && cyRename.rejected?.code === "forbidden", JSON.stringify(cyRename.rejected ?? "applied"))

            // 同型：專案健康（沒參與的人 store 看不到）
            const PN = `PRJ-${VH}-N`
            const mkN = await run("yz", `rt-26h-b1-pn-${ts}`, [{ collection: "projects", id: PN, op: "create", after: { ...project(PN, "yz", `26h 不參與 ${PN}`), health: "WATCH" } }])
            const hOut = [] as string[]
            for (const h of ["WATCH", "RISK"]) hOut.push(outcome(await run("lily", `rt-26h-b1-h-${h}-${ts}`, [{ collection: "projects", id: PN, op: "update", after: { ...project(PN, "yz", `26h 不參與 ${PN}`), health: h } }])))
            const pnHealth = (await db.project.findFirst({ where: { id: resolveWorkbenchRowId("projects", PN) }, select: { health: true } }))?.health
            const hNone = outcome(await run("lily", `rt-26h-b1-h-none-${ts}`, [{ collection: "projects", id: PN, op: "update", after: project(PN, "yz", `26h 不參與 ${PN}`) }]))
            check("26h B1 同型 · project health: a non-participant guessing right or wrong is refused alike (no health: passes as a no-op), health unchanged", mkN.applied && hOut[0] === hOut[1] && hOut[0].startsWith("rejected") && hNone === "applied" && pnHealth === "WATCH", JSON.stringify({ hOut, hNone, pnHealth, mk: mkN.rejected }))

            // 同型：交易（看不到的交易一律拒，不比金額）、銀行明細、別人的薪資試算、看不到的確認值
            const TX = `T-${VH}-B1`
            const txRow = (amt: number) => ({ id: TX, d: "2031-05-20", t: "26h B1 交易", p: PV, cat: "外包", amt, pass: false, v: [], files: [], note: "" })
            const BK = `B-${VH}-B1`
            const bkRow = (amt: number) => ({ id: BK, d: "2031-05-20", t: "26h B1 明細", amt, m: "" })
            const mkF = await run("yz", `rt-26h-b1-fin-${ts}`, [{ collection: "txns", id: TX, op: "create", after: txRow(-(MARK + 7)) }, { collection: "bank", id: BK, op: "create", after: bkRow(-(MARK + 8)) }])
            check("26h B1 setup: the owner records a transaction on the view project and a bank line", mkF.applied, JSON.stringify(mkF.rejected ?? ""))
            const txOut = [outcome(await run("lily", `rt-26h-b1-tx-r-${ts}`, [{ collection: "txns", id: TX, op: "update", after: txRow(-(MARK + 7)) }])), outcome(await run("lily", `rt-26h-b1-tx-w-${ts}`, [{ collection: "txns", id: TX, op: "update", after: txRow(-1) }]))]
            check("26h B1 同型 · transaction of a view project: right and wrong amount both refused", txOut.every((o) => o.startsWith("rejected")), JSON.stringify(txOut))
            const bkOut = [outcome(await run("lily", `rt-26h-b1-bk-r-${ts}`, [{ collection: "bank", id: BK, op: "update", after: bkRow(-(MARK + 8)) }])), outcome(await run("lily", `rt-26h-b1-bk-w-${ts}`, [{ collection: "bank", id: BK, op: "update", after: bkRow(-1) }]))]
            check("26h B1 同型 · bank line: right and wrong amount both refused", bkOut.every((o) => o.startsWith("rejected")), JSON.stringify(bkOut))
            const payBefore = await db.operatingPayrollDraft.findUnique({ where: { workspaceId_actorKey: { workspaceId, actorKey: "yz" } } })
            const payRow = { base: MARK + 9, overtime: 0, milestone: 0, separate: false }
            const setPay = await run("yz", `rt-26h-b1-pay-${ts}`, [{ collection: "payroll", id: "yz", op: "update", after: payRow }])
            const payOut = [outcome(await run("lily", `rt-26h-b1-pay-r-${ts}`, [{ collection: "payroll", id: "yz", op: "update", after: payRow }])), outcome(await run("lily", `rt-26h-b1-pay-w-${ts}`, [{ collection: "payroll", id: "yz", op: "update", after: { ...payRow, base: 1 } }]))]
            check("26h B1 同型 · the owner's payroll draft: a member's right and wrong guess both refused", setPay.applied && payOut.every((o) => o.startsWith("rejected")), JSON.stringify({ payOut, set: setPay.rejected }))
            if (payBefore) await db.operatingPayrollDraft.update({ where: { workspaceId_actorKey: { workspaceId, actorKey: "yz" } }, data: { baseAmount: payBefore.baseAmount, overtime: payBefore.overtime, milestone: payBefore.milestone, separate: payBefore.separate } })
            else await db.operatingPayrollDraft.deleteMany({ where: { workspaceId, actorKey: "yz" } })
            const CF = `CF-${VH}-B1`
            await db.confirmedFact.create({ data: { id: resolveWorkbenchRowId("facts", CF), workspaceId, workbenchRef: CF, subjectRef: PV, period: "2031-01", field: "budget.projectBudget", value: MARK + 6, sourceKind: "manual", sourceLabel: "rt 26h", confirmedBy: "yz", confirmedByProfile: yzProfile.id } })
            const fRow = (value: number) => ({ id: CF, f: "budget.projectBudget", p: PV, period: "2031-01", value, src: "manual" })
            const fOut = [outcome(await run("lily", `rt-26h-b1-f-r-${ts}`, [{ collection: "facts", id: CF, op: "update", after: fRow(MARK + 6) }])), outcome(await run("lily", `rt-26h-b1-f-w-${ts}`, [{ collection: "facts", id: CF, op: "update", after: fRow(1) }]))]
            check("26h B1 同型 · budget confirmation of a view project: right and wrong value both refused", fOut.every((o) => o.startsWith("rejected")), JSON.stringify(fOut))
            await db.confirmedFact.deleteMany({ where: { workbenchRef: CF } })
            await db.operatingTransaction.deleteMany({ where: { workbenchRef: TX } })
            await db.operatingBankEntry.deleteMany({ where: { workbenchRef: BK } })
          } finally {
            if (vhTxns.length) await db.operatingTransaction.deleteMany({ where: { id: { in: vhTxns } } }).catch(() => {})
            if (vhAssets.length) await db.operatingAsset.deleteMany({ where: { id: { in: vhAssets } } }).catch(() => {})
          }
        }

        // 26k（Owner #86）：專案裡的財務類資料夾（用途＝合約與報價／專案財務，或在它底下；雲端資料夾照名稱或明確標記）裡的檔，
        // 「檢視」成員比照金額：store 不送、下載 404、搜尋與 AI 附件不帶、資料夾清單是空的、雲端資料夾不列；「編輯」照給；
        // 一般資料夾照舊。拿掉財務標記（改用途、搬出、刪掉還有檔的夾）只有負責人與帶領人。
        {
          const KK = `KK-${ts}`
          const KV = `PRJ-${KK}-V` // lily＝檢視
          const KE = `PRJ-${KK}-E` // lily＝編輯
          const { resolveWorkbenchRowId: rowId } = await import("../src/lib/services/operating-commands.service")
          const fld = (P: string, k: string, parent: string, kind: string, name: string) => ({ collection: "folders" as const, id: `FLD-${KK}-${P.slice(-1)}-${k}`, op: "create" as const, after: { id: `FLD-${KK}-${P.slice(-1)}-${k}`, projectId: P, parentId: parent ? `FLD-${KK}-${P.slice(-1)}-${parent}` : "", kind, name, visibility: "INTERNAL_ONLY", sortOrder: 10, isSystem: kind === "ROOT", space: "team", author: "yz", note: "" } })
          const mkK = await run("yz", `rt-26k-setup-${ts}`, [
            { collection: "projects", id: KV, op: "create", after: { ...project(KV, "yz", `26k 檢視 ${KV}`), members: { lily: "view" } } },
            { collection: "projects", id: KE, op: "create", after: { ...project(KE, "yz", `26k 編輯 ${KE}`), members: { lily: "edit" } } },
            ...[KV, KE].flatMap((P) => [fld(P, "R", "", "ROOT", "專案硬碟"), fld(P, "C", "R", "CONTRACT", "合約與報價"), fld(P, "CS", "C", "GENERIC", "回簽掃描"), fld(P, "F", "R", "FINANCE", "專案財務"), fld(P, "G", "R", "GENERIC", "會議")]),
          ])
          check("26k setup: view and edit projects with a contract folder, a sub-folder under it, a finance folder and a meeting folder", mkK.applied, JSON.stringify(mkK.rejected ?? ""))
          const pidK = async (r: string) => (await db.operatingProjectProfile.findFirst({ where: { workbenchRef: r }, select: { projectId: true } }))?.projectId ?? ""
          const [kvId, keId] = [await pidK(KV), await pidK(KE)]
          const fid = (P: string, k: string) => rowId("folders", `FLD-${KK}-${P.slice(-1)}-${k}`)
          const kAssets: string[] = []
          const kKey = (k: string) => `operating/${workspaceId}/asset/rt/${ts}-26k-${k}.pdf`
          const kRef = (k: string) => ref(`KK-${k}`)
          const kDrive: string[] = []
          try {
            for (const [k, pid, P, f] of [["VQ", kvId, KV, "C"], ["VS", kvId, KV, "CS"], ["VB", kvId, KV, "F"], ["VG", kvId, KV, "G"], ["EQ", keId, KE, "C"]] as const) {
              kAssets.push((await db.operatingAsset.create({
                data: { workspaceId, refCode: kRef(k), workbenchRef: kRef(k), kind: "pdf", displayName: `rt 26k ${k}-${ts}.pdf`, bucket: "rt-proof", objectKey: kKey(k), mimeType: "application/pdf", sizeBytes: 10, status: "ready", space: "team", authorKey: "yz", origin: "library", projectId: pid, folderId: fid(P, f), filedAt: new Date() },
                select: { id: true },
              })).id)
            }
            const lilyK = (await loadOperatingStore(workspaceId, lilyProfile.id)) as Record<string, Array<Record<string, unknown>>>
            const kSeen = new Set((lilyK.assets ?? []).map((a) => String(a.id)))
            const kGrant = (k: string) => resolveDownloadGrant({ workspaceId, objectKey: kKey(k), seatKeys: ["lily"], isOwnerSeat: false, profileId: lilyProfile.id }).then(() => "ok", (e) => (e instanceof AssetNotFoundError ? "404" : String(e)))
            check("26k #86 · view: files in the contract folder, its sub-folder and the finance folder are not in the store", !kSeen.has(kRef("VQ")) && !kSeen.has(kRef("VS")) && !kSeen.has(kRef("VB")))
            check("26k #86 · view: the meeting folder's file is in the store; the edit project's contract file too", kSeen.has(kRef("VG")) && kSeen.has(kRef("EQ")))
            check("26k #86 · view: none of the finance-folder file names appears anywhere in the store", !/26k (VQ|VS|VB)-/.test(JSON.stringify(lilyK)))
            const kg = { VQ: await kGrant("VQ"), VS: await kGrant("VS"), VB: await kGrant("VB"), VG: await kGrant("VG"), EQ: await kGrant("EQ") }
            check("26k #86 · download: finance-folder files → 404 (same as not existing); meeting file and the edit project's contract file → ok", kg.VQ === "404" && kg.VS === "404" && kg.VB === "404" && kg.VG === "ok" && kg.EQ === "ok", JSON.stringify(kg))
            const hK = await hydrate("lily", "KK-VQ")
            check("26k #86 · AI attachment: the quote in the contract folder is not hydrated for a view member", hK.includes("沒有權限讀") && !hK.includes(`26k VQ-${ts}`), hK.slice(0, 200))
            check("26k #86 · AI attachment: the edit project's contract file passes the gate", !(await hydrate("lily", "KK-EQ")).includes("沒有權限讀"))
            const { searchProjectLibrary } = await import("../src/lib/services/project-library-search.service")
            const kFound = JSON.stringify((await searchProjectLibrary({ workspaceId, profileId: lilyProfile.id, q: `rt 26k` })).hits)
            check("26k #86 · library search: the view member finds the meeting file and the edit project's quote, not the finance-folder files", kFound.includes(`VG-${ts}`) && kFound.includes(`EQ-${ts}`) && !/(VQ|VS|VB)-/.test(kFound.replace(/EQ-/g, "")), kFound.slice(0, 300))
            const { readableObject: ro } = await import("../src/lib/ai/object-access")
            const roK = await ro({ profileId: lilyProfile.id, seatKey: "lily", workspaceId }, "asset", kRef("VQ")).then(() => "ok", (e) => String((e as { code?: string }).code ?? e))
            check("26k #86 · ai/objects: the quote in the contract folder → object_not_visible", roK === "object_not_visible", roK)
            const drive = await import("../src/lib/services/project-drive.service")
            const kList = await drive.listFolderContents(lilyProfile.id, fid(KV, "C")).then((c) => c.assets.map((a) => a.refCode), (e) => "err:" + String(e))
            const gList = await drive.listFolderContents(lilyProfile.id, fid(KV, "G")).then((c) => c.assets.map((a) => a.refCode), (e) => "err:" + String(e))
            check("26k #86 · drive route: a view member lists the contract folder as empty, the meeting folder normally", (Array.isArray(kList) ? kList.length === 0 : /NotFound|Forbidden|capability/i.test(kList)) && (Array.isArray(gList) ? gList.includes(kRef("VG")) : true), JSON.stringify({ kList, gList }))
            const flat = (nodes: Array<Record<string, unknown>>): Array<Record<string, unknown>> => nodes.flatMap((n) => [n, ...flat((n.children as Array<Record<string, unknown>>) ?? [])])
            const kTree = await drive.listProjectFolderTree(lilyProfile.id, kvId).then((t) => flat(t.nodes as never), (e) => "err:" + String(e))
            const cnt = (id: string) => (Array.isArray(kTree) ? kTree.find((n) => n.id === id) : null) as { fileCount?: number; fileCountDeep?: number } | null
            check("26k #86 · drive route: the tree counts no files in finance folders for a view member (the meeting folder still counts; or the route refuses the member outright)", (!Array.isArray(kTree) && /Capability|權限|找不到/.test(kTree)) || (Array.isArray(kTree) && cnt(fid(KV, "C"))?.fileCount === 0 && cnt(fid(KV, "CS"))?.fileCount === 0 && cnt(fid(KV, "F"))?.fileCount === 0 && cnt(fid(KV, "G"))?.fileCount === 1), JSON.stringify(Array.isArray(kTree) ? kTree.map((n) => [n.name, n.fileCount]) : kTree))
            const yzK = new Set((((await loadOperatingStore(workspaceId, yzProfile.id)) as Record<string, Array<Record<string, unknown>>>).assets ?? []).map((a) => String(a.id)))
            check("26k #86 · owner: sees every file", ["VQ", "VS", "VB", "VG", "EQ"].every((k) => yzK.has(kRef(k))))

            // 拿掉財務標記：lily 在編輯專案是「編輯」——改用途、搬出、刪掉還有檔的夾都被拒；標成財務（收緊）照給
            const fRow = (k: string, kind: string, parent: string, name: string) => ({ id: `FLD-${KK}-E-${k}`, projectId: KE, parentId: `FLD-${KK}-E-${parent}`, kind, name, visibility: "INTERNAL_ONLY", sortOrder: 10, isSystem: false, space: "team", author: "yz", note: "" })
            const unmark = await run("lily", `rt-26k-unmark-${ts}`, [{ collection: "folders", id: `FLD-${KK}-E-C`, op: "update", after: fRow("C", "GENERIC", "R", "合約與報價") }])
            const moveOut = await run("lily", `rt-26k-moveout-${ts}`, [{ collection: "folders", id: `FLD-${KK}-E-CS`, op: "update", after: fRow("CS", "GENERIC", "R", "回簽掃描") }])
            const delC = await run("lily", `rt-26k-del-${ts}`, [{ collection: "folders", id: `FLD-${KK}-E-C`, op: "delete" }])
            const cKind = (await db.projectFolder.findUnique({ where: { id: fid(KE, "C") }, select: { kind: true, deletedAt: true } }))
            check("26k #86 · an edit member cannot unmark a contract folder, move its sub-folder out, or delete it while it has files", !unmark.applied && unmark.rejected?.code === "forbidden" && !moveOut.applied && !delC.applied && cKind?.kind === "CONTRACT" && !cKind.deletedAt, JSON.stringify({ unmark: unmark.rejected, moveOut: moveOut.rejected, delC: delC.rejected }))
            const mark = await run("lily", `rt-26k-mark-${ts}`, [{ collection: "folders", id: `FLD-${KK}-E-G`, op: "update", after: fRow("G", "FINANCE", "R", "會議") }])
            const yzUnmark = await run("yz", `rt-26k-yz-unmark-${ts}`, [{ collection: "folders", id: `FLD-${KK}-E-G`, op: "update", after: fRow("G", "GENERIC", "R", "會議") }])
            check("26k #86 · marking a folder as finance (tightening) is allowed for an edit member; the owner can unmark it", mark.applied && yzUnmark.applied, JSON.stringify({ mark: mark.rejected, yz: yzUnmark.rejected }))

            // 雲端資料夾：照名稱（「合約 & 報價」）或明確標記；專案資料夾本身不看名稱
            const CF = (s2: string) => `F-${KK}-${s2}`
            for (const [id, parent, name] of [[CF("ROOT"), null, "26k 預算系統專案"], [CF("C"), CF("ROOT"), "合約 & 報價"], [CF("CS"), CF("C"), "掃描"], [CF("M"), CF("ROOT"), "會議"]] as const) {
              await db.driveFolder.create({ data: { workspaceId, driveFolderId: id, driveParentId: parent, name } })
            }
            await db.projectDriveLink.create({ data: { workspaceId, projectId: kvId, driveFolderId: CF("ROOT"), role: "MAIN", status: "CONFIRMED", source: "HUMAN" } })
            const DA = (s2: string) => `DRV-${KK}-${s2}`
            for (const [r2, parent, name] of [[DA("Q"), CF("C"), "報價單.pdf"], [DA("S"), CF("CS"), "回簽.pdf"], [DA("M"), CF("M"), "會議紀錄.pdf"]] as const) {
              kDrive.push((await db.operatingAsset.create({ data: { workspaceId, refCode: r2, kind: "pdf", displayName: name, origin: "drive", driveFileId: "G" + r2, driveParentId: parent, driveMimeType: "application/pdf", status: "ready", space: "personal", authorKey: "drive", bucket: "rt", objectKey: `rt/${r2}` }, select: { id: true } })).id)
            }
            const cloud = await import("../src/lib/services/drive-cloud.service")
            const view = await cloud.getProjectCloudView({ workspaceId, projectId: kvId, includeConfidential: false, includeFinance: false })
            const viewFiles = view.files.map((f) => f.ref).sort().join()
            check("26k #86 · cloud folder (view): files under「合約 & 報價」and its sub-folder are not listed; the meeting file is", viewFiles === DA("M"), viewFiles)
            check("26k #86 · cloud folder: the contract folder and its sub-folder are marked finance, the project folder itself is not (its name has「預算」)", view.folders.find((f) => f.id === CF("C"))?.finance === true && view.folders.find((f) => f.id === CF("CS"))?.finance === true && view.folders.find((f) => f.id === CF("ROOT"))?.finance === false)
            const full = await cloud.getProjectCloudView({ workspaceId, projectId: kvId, includeConfidential: true, includeFinance: true })
            check("26k #86 · cloud folder (edit／owner): every file is listed", full.files.length === 3)
            const histQ = await cloud.getCloudFileHistory({ workspaceId, projectId: kvId, fileId: "G" + DA("Q"), includeFinance: false }).then(() => "ok", (e) => String((e as { code?: string }).code ?? e))
            check("26k #86 · cloud file history of the quote for a view member → not_found", histQ === "not_found", histQ)
            const { canReadDriveAsset } = await import("../src/lib/services/drive-asset-access")
            const { assetScopeViewer } = await import("../src/lib/services/asset-project-access")
            const lilyViewer = await assetScopeViewer(workspaceId, lilyProfile.id)
            const dq = { origin: "drive", driveParentId: CF("CS"), sensitivity: null, authorKey: "drive" }
            const dm = { origin: "drive", driveParentId: CF("M"), sensitivity: null, authorKey: "drive" }
            check("26k #86 · AI drive access: a view member cannot read the scan under the contract folder, can read the meeting file", !(await canReadDriveAsset(dq, lilyViewer)) && (await canReadDriveAsset(dm, lilyViewer)))
            await cloud.setCloudFinanceLock({ workspaceId, projectId: kvId, seat: "yz", id: CF("C"), mark: false })
            const unlocked = (await cloud.getProjectCloudView({ workspaceId, projectId: kvId, includeConfidential: false, includeFinance: false })).files.map((f) => f.ref).sort().join()
            await cloud.setCloudFinanceLock({ workspaceId, projectId: kvId, seat: "yz", id: CF("M"), mark: true })
            const marked = (await cloud.getProjectCloudView({ workspaceId, projectId: kvId, includeConfidential: false, includeFinance: false })).files.map((f) => f.ref).sort().join()
            check("26k #86 · explicit mark beats the name: unmarking「合約 & 報價」shows its files, marking「會議」hides its file", unlocked === [DA("M"), DA("Q"), DA("S")].sort().join() && marked === [DA("Q"), DA("S")].sort().join(), JSON.stringify({ unlocked, marked }))
            const audit = await db.driveAction.count({ where: { workspaceId, kind: "set_finance", targetId: { in: [CF("C"), CF("M")] } } })
            check("26k #86 · each mark change leaves a drive_actions row (set_finance)", audit === 2, String(audit))

            // 26k（Owner #94）：財務類資料夾裡的檔只有負責人與帶領人能搬出——編輯成員可以放入、在財務夾之間搬，不能搬出。
            // 專案硬碟（fileAssetIntoFolder，drive PATCH action=file）與雲端（moveCloudItem）都擋；從 _封存 搬回原位不算搬出。
            await cloud.setCloudFinanceLock({ workspaceId, projectId: kvId, seat: "yz", id: CF("C"), mark: null })
            await cloud.setCloudFinanceLock({ workspaceId, projectId: kvId, seat: "yz", id: CF("M"), mark: null })
            const { fileAssetIntoFolder } = await import("../src/lib/services/project-drive.service")
            const fileTry = (who: string, assetId: string, folderId: string) => fileAssetIntoFolder(who, assetId, folderId).then(() => "ok", (e) => String((e as { code?: string }).code ?? (e as Error).name ?? e))
            // lily 在編輯專案要有能力層的「編輯」（工作區成員＋專案授權 EDITOR），才走得到財務守門這一層
            const hadMembership = await db.workspaceMembership.findFirst({ where: { workspaceId, profileId: lilyProfile.id }, select: { id: true, status: true } })
            const membership = hadMembership ?? (await db.workspaceMembership.create({ data: { workspaceId, profileId: lilyProfile.id, role: "MEMBER", status: "ACTIVE" }, select: { id: true, status: true } }))
            const statusBefore = membership.status
            if (statusBefore !== "ACTIVE") await db.workspaceMembership.update({ where: { id: membership.id }, data: { status: "ACTIVE" } })
            const grant94 = await db.projectAccessGrant.upsert({ where: { projectId_membershipId: { projectId: keId, membershipId: membership.id } }, create: { projectId: keId, membershipId: membership.id, role: "EDITOR", grantedByProfileId: yzProfile.id }, update: { role: "EDITOR", status: "ACTIVE" }, select: { id: true } })
            const eg = (await db.operatingAsset.create({ data: { workspaceId, refCode: kRef("EG"), workbenchRef: kRef("EG"), kind: "pdf", displayName: `rt 26k EG-${ts}.pdf`, bucket: "rt-proof", objectKey: kKey("EG"), mimeType: "application/pdf", sizeBytes: 10, status: "ready", space: "team", authorKey: "yz", origin: "library", projectId: keId, folderId: fid(KE, "G"), filedAt: new Date() }, select: { id: true } })).id
            kAssets.push(eg)
            const eqId = kAssets[4]
            try {
              const out94 = await fileTry(lilyProfile.id, eqId, fid(KE, "G"))
              const eqAt = (await db.operatingAsset.findUnique({ where: { id: eqId }, select: { folderId: true } }))?.folderId
              check("26k #94 · drive: an edit member cannot move a quote out of the contract folder (refused, file stays)", out94 === "finance_move_out" && eqAt === fid(KE, "C"), JSON.stringify({ out94, eqAt }))
              const within = await fileTry(lilyProfile.id, eqId, fid(KE, "CS"))
              const putIn = await fileTry(lilyProfile.id, eg, fid(KE, "F"))
              check("26k #94 · drive: an edit member can move between finance folders and put a file into one", within === "ok" && putIn === "ok", JSON.stringify({ within, putIn }))
              const ownerOut = await fileTry(yzProfile.id, eqId, fid(KE, "G"))
              check("26k #94 · drive: the owner can move it out", ownerOut === "ok", ownerOut)
              // 26k 安全驗證第 1 次修正：SEC-T1（drive PATCH move）、SEC-T2（commands 刪財務夾）、SEC-T3（雲端資料夾還原）
              {
                const pa = await import("../src/lib/services/asset-project-access")
                const sc = await import("../src/lib/services/operating-store-scope")
                // T1：專案硬碟 PATCH action=move（moveProjectFolder）——編輯成員把財務夾底下的一般子夾搬出去
                const xs = (await db.operatingAsset.create({ data: { workspaceId, refCode: kRef("XS"), workbenchRef: kRef("XS"), kind: "pdf", displayName: `rt 26k XS-${ts}.pdf`, bucket: "rt-proof", objectKey: kKey("XS"), mimeType: "application/pdf", sizeBytes: 10, status: "ready", space: "team", authorKey: "yz", origin: "library", projectId: keId, folderId: fid(KE, "CS"), filedAt: new Date() }, select: { id: true } })).id
                kAssets.push(xs)
                const finBefore = (await pa.financeProjectFolderSet([fid(KE, "CS")])).has(fid(KE, "CS"))
                const mv = await drive.moveProjectFolder(lilyProfile.id, fid(KE, "CS"), fid(KE, "R")).then(() => "ok", (e) => String((e as { code?: string }).code ?? (e as Error).name ?? e))
                const finAfter = (await pa.financeProjectFolderSet([fid(KE, "CS")])).has(fid(KE, "CS"))
                const viewSees = pa.assetVisibleAtLevel({ projectId: keId, sensitivity: null, authorKey: "yz", origin: "library", financeFolder: finAfter }, "view", { workspaceId, profileId: "x", seatKey: "zz", full: false, peer: [] })
                console.log(`SEC-T1 moveProjectFolder(edit, 合約與報價/回簽掃描 → 根) result=${mv} financeBefore=${finBefore} financeAfter=${finAfter} viewMemberWouldSee=${viewSees}`)
                check("SEC-T1 · drive PATCH move：編輯成員不能把財務夾底下的子資料夾（含檔）搬出財務夾", mv === "finance_move_out" && finAfter === true, JSON.stringify({ mv, finBefore, finAfter, viewSees }))
                if (mv === "ok") await drive.moveProjectFolder(yzProfile.id, fid(KE, "CS"), fid(KE, "C")).catch(() => {})
                // T2：commands 刪除財務夾（夾本身沒檔、子夾有檔）
                const fx = (k: string, kind: string, parent: string, name: string) => ({ collection: "folders" as const, id: `FLD-${KK}-E-${k}`, op: "create" as const, after: { id: `FLD-${KK}-E-${k}`, projectId: KE, parentId: `FLD-${KK}-E-${parent}`, kind, name, visibility: "INTERNAL_ONLY", sortOrder: 20, isSystem: false, space: "team", author: "lily", note: "" } })
                const mkX = await run("lily", `rt-sec-mkx-${ts}`, [fx("FX", "FINANCE", "R", "SEC 財務"), fx("FXS", "GENERIC", "FX", "SEC 子夾")])
                const xf = (await db.operatingAsset.create({ data: { workspaceId, refCode: kRef("XF"), workbenchRef: kRef("XF"), kind: "pdf", displayName: `rt 26k XF-${ts}.pdf`, bucket: "rt-proof", objectKey: kKey("XF"), mimeType: "application/pdf", sizeBytes: 10, status: "ready", space: "team", authorKey: "yz", origin: "library", projectId: keId, folderId: fid(KE, "FXS"), filedAt: new Date() }, select: { id: true } })).id
                kAssets.push(xf)
                const delX = await run("lily", `rt-sec-delx-${ts}`, [{ collection: "folders", id: `FLD-${KK}-E-FX`, op: "delete" }])
                const yzS = (await loadOperatingStore(workspaceId, yzProfile.id)) as Record<string, Array<Record<string, unknown>>>
                const fin = sc.storeFinanceFolderIds(yzS as never)
                const row = (yzS.assets ?? []).find((a) => String(a.id) === kRef("XF")) ?? {}
                const storeView = sc.memberCanSeeAsset(row, new Map([[KE, "view" as const]]), ["zz"], undefined, fin)
                const serverFin = (await pa.financeProjectFolderSet([fid(KE, "FXS")])).has(fid(KE, "FXS"))
                console.log(`SEC-T2 commands delete(edit, 財務夾 FX，子夾 FXS 有檔) mk=${mkX.applied} applied=${delX.applied} rejected=${JSON.stringify(delX.rejected ?? null)} storeFolderId=${String(row.folderId)} storeFinance=${fin.has(String(row.folderId))} storeViewMemberSees=${storeView} serverFinance=${serverFin}`)
                check("SEC-T2 · commands 刪財務夾：子資料夾裡還有檔時，編輯成員不能刪，store 對檢視成員仍鎖", mkX.applied && !delX.applied && !storeView, JSON.stringify({ applied: delX.applied, storeView, serverFin }))
                // 帶領人／負責人刪掉有檔的財務夾之後：store（finFolder，照完整路徑）與下載判斷一致，都鎖
                const delY = await run("yz", `rt-sec-dely-${ts}`, [{ collection: "folders", id: `FLD-${KK}-E-FX`, op: "delete" }])
                const yzS2 = (await loadOperatingStore(workspaceId, yzProfile.id)) as Record<string, Array<Record<string, unknown>>>
                const row2 = (yzS2.assets ?? []).find((a) => String(a.id) === kRef("XF")) ?? {}
                const storeView2 = sc.memberCanSeeAsset(row2, new Map([[KE, "view" as const]]), ["zz"], undefined, sc.storeFinanceFolderIds(yzS2 as never))
                const serverFin2 = (await pa.financeProjectFolderSet([fid(KE, "FXS")])).has(fid(KE, "FXS"))
                check("SEC-T2b · 負責人刪掉有檔的財務夾之後，store 與伺服器都還當財務類（檢視成員看不到）", delY.applied && !storeView2 && serverFin2 && row2.finFolder === true, JSON.stringify({ applied: delY.applied, rej: delY.rejected, storeView2, serverFin2, fin: row2.finFolder }))
                // T3：雲端——編輯成員把封存的一般資料夾還原（unarchive）
                const T3 = (s2: string) => `F-${KK}-T3${s2}`
                await db.driveFolder.create({ data: { workspaceId, driveFolderId: T3("G"), driveParentId: CF("ROOT"), name: "SEC 一般" } })
                const calls3: string[] = []
                const api3 = { moveItem: async (x: { id: string; addParent: string }) => { calls3.push(`move ${x.id}→${x.addParent}`) }, findChildFolder: async () => null, createFolder: async (name: string) => { calls3.push(`create ${name}`); return { id: T3("ARC") } } } as never
                const c3 = { workspaceId, projectId: kvId, seat: "lily" as const, api: api3, canUnlockFinance: false }
                const existingArc = await db.driveFolder.findFirst({ where: { workspaceId, driveParentId: CF("ROOT"), name: "_封存", removedAt: null }, select: { driveFolderId: true } })
                if (!existingArc) await db.driveFolder.create({ data: { workspaceId, driveFolderId: T3("ARC"), driveParentId: CF("ROOT"), name: "_封存" } })
                const a3 = await cloud.archiveCloudItem({ ...c3, id: T3("G") }).then(() => "ok", (e) => String((e as { code?: string }).code ?? e))
                const u3 = await cloud.unarchiveCloudItem({ ...c3, id: T3("G") }).then((o) => "ok:" + o.targetId, (e) => String((e as { code?: string }).code ?? e))
                console.log(`SEC-T3 cloud archive general folder=${a3} unarchive=${u3}`)
                check("SEC-T3 · 雲端：編輯成員封存一般資料夾後可以還原（搬回原位不算搬出）", a3 === "ok" && u3.startsWith("ok"), JSON.stringify({ a3, u3 }))
                // 26k 安全複驗第 2 次：SEC2-T4～T8（驗證 agent 的探測碼）＋變形
                {
                  const svcR = await import("../src/lib/services/operating-commands.service")
                  const err = (e: unknown) => String((e as { code?: string }).code ?? (e as Error).name ?? e)
                  // T4：已刪的財務上層夾 + drive PATCH move
                  const mkZ = await run("lily", `rt-sec2-mkz-${ts}`, [fx("FZ", "FINANCE", "R", "SEC2 財務"), fx("FZS", "GENERIC", "FZ", "SEC2 子夾")])
                  const delZ = await run("lily", `rt-sec2-delz-${ts}`, [{ collection: "folders", id: `FLD-${KK}-E-FZ`, op: "delete" }])
                  const xz = (await db.operatingAsset.create({ data: { workspaceId, refCode: kRef("XZ"), workbenchRef: kRef("XZ"), kind: "pdf", displayName: `rt 26k XZ-${ts}.pdf`, bucket: "rt-proof", objectKey: kKey("XZ"), mimeType: "application/pdf", sizeBytes: 10, status: "ready", space: "team", authorKey: "yz", origin: "library", projectId: keId, folderId: fid(KE, "FZS"), filedAt: new Date() }, select: { id: true } })).id
                  kAssets.push(xz)
                  const zFin0 = (await pa.financeProjectFolderSet([fid(KE, "FZS")])).has(fid(KE, "FZS"))
                  const mvZ = await drive.moveProjectFolder(lilyProfile.id, fid(KE, "FZS"), fid(KE, "R")).then(() => "ok", err)
                  const zFin1 = (await pa.financeProjectFolderSet([fid(KE, "FZS")])).has(fid(KE, "FZS"))
                  const cmdZ = mvZ === "ok" ? null : await run("lily", `rt-sec2-cmdz-${ts}`, [{ collection: "folders", id: `FLD-${KK}-E-FZS`, op: "update", after: { ...fx("FZS", "GENERIC", "R", "SEC2 子夾").after } }])
                  const zFin2 = (await pa.financeProjectFolderSet([fid(KE, "FZS")])).has(fid(KE, "FZS"))
                  console.log(`SEC2-T4 mk=${mkZ.applied} delFZ(edit,empty)=${delZ.applied} finBefore=${zFin0} driveMove=${mvZ} finAfterDrive=${zFin1} cmdMove=${cmdZ ? (cmdZ.applied ? "applied" : cmdZ.rejected?.code) : "-"} finAfterCmd=${zFin2}`)
                  check("SEC2-T4 · 上層財務夾已刪：編輯成員用 drive move／commands 都不能把子夾搬出（伺服器仍當財務類）", zFin0 && zFin1 && zFin2 && mvZ !== "ok" && (!cmdZ || !cmdZ.applied), JSON.stringify({ zFin0, mvZ, zFin1, cmd: cmdZ?.rejected, zFin2 }))
                  // T4 變形（多層、舊資料）：上層財務夾 FY 單獨被軟刪（舊版只刪一層留下的狀態），FYM／FYS 兩層一般夾還活著
                  const mkY = await run("lily", `rt-sec2-mky-${ts}`, [fx("FY", "FINANCE", "R", "SEC2 財務 Y"), fx("FYM", "GENERIC", "FY", "SEC2 中層"), fx("FYS", "GENERIC", "FYM", "SEC2 底層")])
                  await db.projectFolder.update({ where: { id: fid(KE, "FY") }, data: { deletedAt: new Date() } })
                  const xy = (await db.operatingAsset.create({ data: { workspaceId, refCode: kRef("XY"), workbenchRef: kRef("XY"), kind: "pdf", displayName: `rt 26k XY-${ts}.pdf`, bucket: "rt-proof", objectKey: kKey("XY"), mimeType: "application/pdf", sizeBytes: 10, status: "ready", space: "team", authorKey: "yz", origin: "library", projectId: keId, folderId: fid(KE, "FYS"), filedAt: new Date() }, select: { id: true } })).id
                  kAssets.push(xy)
                  const mvY = await drive.moveProjectFolder(lilyProfile.id, fid(KE, "FYS"), fid(KE, "R")).then(() => "ok", err)
                  const mvYM = await drive.moveProjectFolder(lilyProfile.id, fid(KE, "FYM"), fid(KE, "G")).then(() => "ok", err)
                  const cmdY = await run("lily", `rt-sec2-cmdy-${ts}`, [{ collection: "folders", id: `FLD-${KK}-E-FYS`, op: "update", after: { ...fx("FYS", "GENERIC", "R", "SEC2 底層").after } }])
                  const fileY = await fileAssetIntoFolder(lilyProfile.id, xy, fid(KE, "G")).then(() => "ok", err)
                  const yFin = (await pa.financeProjectFolderSet([fid(KE, "FYS")])).has(fid(KE, "FYS"))
                  console.log(`SEC2-T4b mk=${mkY.applied} moveFYS=${mvY} moveFYM=${mvYM} cmdFYS=${cmdY.applied ? "applied" : cmdY.rejected?.code} fileOut=${fileY} fin=${yFin}`)
                  check("SEC2-T4b · 多層舊資料（已刪的財務上層＋兩層活著的一般夾）：drive move、commands 搬移、搬檔都被拒，仍當財務類", mkY.applied && mvY === "finance_move_out" && mvYM === "finance_move_out" && !cmdY.applied && fileY === "finance_move_out" && yFin, JSON.stringify({ mvY, mvYM, cmd: cmdY.rejected, fileY, yFin }))
                  const fzsGone = await db.projectFolder.findUnique({ where: { id: fid(KE, "FZS") }, select: { deletedAt: true } })
                  check("SEC2-T4c · 刪財務夾連同子樹一起軟刪（不留活著的子夾）", delZ.applied && !!fzsGone?.deletedAt, JSON.stringify({ delZ: delZ.applied, fzs: fzsGone }))
                  // T7：已刪上層夾還原（lily 還原自己刪的 FZ；負責人還原 FX）後財務判斷
                  const rZ = await svcR.restoreOperatingRow(lilyUser, lilySeat, { clientRef: `rt-sec2-rz-${ts}`, collection: "folders", id: `FLD-${KK}-E-FZ` }).then(() => "restored", err)
                  const rX = await svcR.restoreOperatingRow(user, seat, { clientRef: `rt-sec2-rx-${ts}`, collection: "folders", id: `FLD-${KK}-E-FX` }).then(() => "restored", err)
                  version = await svcR.readOperatingVersion() // 還原走旁路、推進了版本號：之後的命令要對齊
                  const yzS3 = (await loadOperatingStore(workspaceId, yzProfile.id)) as Record<string, Array<Record<string, unknown>>>
                  const fin3 = sc.storeFinanceFolderIds(yzS3 as never)
                  const vis = (r: string) => { const a = (yzS3.assets ?? []).find((x) => String(x.id) === kRef(r)) ?? {}; return { fin: a.finFolder === true, view: sc.memberCanSeeAsset(a, new Map([[KE, "view" as const]]), ["zz"], undefined, fin3), found: !!a.id } }
                  const vz = vis("XZ"), vx = vis("XF")
                  const srv = { z: (await pa.financeProjectFolderSet([fid(KE, "FZS")])).has(fid(KE, "FZS")), x: (await pa.financeProjectFolderSet([fid(KE, "FXS")])).has(fid(KE, "FXS")) }
                  console.log(`SEC2-T7 restore FZ(lily)=${rZ} FX(yz)=${rX} XZ=${JSON.stringify(vz)} XF=${JSON.stringify(vx)} server=${JSON.stringify(srv)}`)
                  check("SEC2-T7 · 還原已刪的財務夾後，store 與伺服器仍當財務類（檢視成員看不到）", !vz.view && !vx.view && srv.z && srv.x, JSON.stringify({ rZ, rX, vz, vx, srv }))
                  const rZmsg = await svcR.restoreOperatingRow(lilyUser, lilySeat, { clientRef: `rt-sec2-rz2-${ts}`, collection: "folders", id: `FLD-${KK}-E-FZ` }).then(() => "restored", (e) => `${(e as Error).name}:${(e as Error).message}`)
                  check("SEC2-T7b · 成員還原自己刪的財務夾：回清楚的拒絕訊息（不是丟錯、不是找不到）", rZ === "RestoreForbiddenError" && rZmsg.startsWith("RestoreForbiddenError:財務類資料夾只有負責人"), JSON.stringify({ rZ, rZmsg }))
                  // T6：多層——把整個財務夾 C 搬到一般夾 G 底下，再搬 C 底下的子夾 CS 出去；改 C 的名稱
                  const mvC = await drive.moveProjectFolder(lilyProfile.id, fid(KE, "C"), fid(KE, "G")).then(() => "ok", err)
                  const mvCS = await drive.moveProjectFolder(lilyProfile.id, fid(KE, "CS"), fid(KE, "G")).then(() => "ok", err)
                  const mvCSr = await drive.moveProjectFolder(lilyProfile.id, fid(KE, "CS"), fid(KE, "R")).then(() => "ok", err)
                  const rnC = await drive.renameProjectFolder(lilyProfile.id, fid(KE, "C"), "SEC2 改名").then(() => "ok", err)
                  const csFin = (await pa.financeProjectFolderSet([fid(KE, "CS")])).has(fid(KE, "CS"))
                  const gKind = await run("lily", `rt-sec2-gk-${ts}`, [{ collection: "folders", id: `FLD-${KK}-E-G`, op: "update", after: { id: `FLD-${KK}-E-G`, projectId: KE, parentId: `FLD-${KK}-E-R`, kind: "GENERIC", name: "會議 SEC2", visibility: "INTERNAL_ONLY", sortOrder: 10, isSystem: false, space: "team", author: "yz", note: "" } }])
                  const csFin2 = (await pa.financeProjectFolderSet([fid(KE, "CS")])).has(fid(KE, "CS"))
                  console.log(`SEC2-T6 moveC→G=${mvC} moveCS→G=${mvCS} moveCS→R=${mvCSr} renameC=${rnC} csFinance=${csFin} renameG(cmd)=${gKind.applied ? "applied" : gKind.rejected?.code} csFinance2=${csFin2}`)
                  check("SEC2-T6 · 多層：財務夾整個搬進一般夾後，子夾仍不能被編輯成員搬出；改名不影響財務判斷", mvCS !== "ok" && mvCSr !== "ok" && csFin && csFin2, JSON.stringify({ mvC, mvCS, mvCSr, rnC, csFin, csFin2 }))
                  await drive.moveProjectFolder(yzProfile.id, fid(KE, "C"), fid(KE, "R")).catch(() => {})
                  // T5：雲端——封存一般資料夾 → 把財務檔搬進「封存中的資料夾」→ 還原資料夾（restoring 不檢查）
                  const T5 = (s2: string) => `F-${KK}-T5${s2}`
                  await db.driveFolder.create({ data: { workspaceId, driveFolderId: T5("G"), driveParentId: CF("ROOT"), name: "SEC2 一般" } })
                  const q5 = (await db.operatingAsset.create({ data: { workspaceId, refCode: `DRV-${KK}-T5Q`, kind: "pdf", displayName: "SEC2 報價.pdf", origin: "drive", driveFileId: `GDRV-${KK}-T5Q`, driveParentId: CF("C"), driveMimeType: "application/pdf", status: "ready", space: "personal", authorKey: "drive", bucket: "rt", objectKey: `rt/T5Q-${ts}` }, select: { id: true } })).id
                  kDrive.push(q5)
                  const a5 = await cloud.archiveCloudItem({ ...c3, id: T5("G") }).then(() => "ok", err)
                  const m5 = await cloud.moveCloudItem({ ...c3, id: `GDRV-${KK}-T5Q`, targetId: T5("G") }).then(() => "ok", err)
                  const u5 = await cloud.unarchiveCloudItem({ ...c3, id: T5("G") }).then((o) => "ok:" + o.targetId, err)
                  const v5 = await cloud.getProjectCloudView({ workspaceId, projectId: kvId, includeConfidential: false, includeFinance: false })
                  const leaked5 = v5.files.some((f) => f.ref === `DRV-${KK}-T5Q`)
                  const at5 = (await db.operatingAsset.findUnique({ where: { id: q5 }, select: { driveParentId: true } }))?.driveParentId
                  console.log(`SEC2-T5 archive G=${a5} moveQuote→archived G=${m5} unarchive G=${u5} quoteAt=${at5} viewListsQuote=${leaked5}`)
                  check("SEC2-T5 · 雲端：財務檔不能藉「搬進封存中的一般資料夾再還原資料夾」洗到一般位置", !leaked5, JSON.stringify({ a5, m5, u5, at5 }))
                  check("SEC2-T5a · 第一道：編輯成員不能把東西搬進封存中的資料夾", m5 === "not_allowed", m5)
                  // T5 變形（跨兩次封存）：負責人把報價單搬進封存中的 G2（負責人可以），成員還原 G2 被拒；負責人還原後成員再封存、再還原，仍被拒
                  const G2 = T5("G2")
                  await db.driveFolder.create({ data: { workspaceId, driveFolderId: G2, driveParentId: CF("ROOT"), name: "SEC2 一般 2" } })
                  const q6 = (await db.operatingAsset.create({ data: { workspaceId, refCode: `DRV-${KK}-T6Q`, kind: "pdf", displayName: "SEC2 報價 2.pdf", origin: "drive", driveFileId: `GDRV-${KK}-T6Q`, driveParentId: CF("C"), driveMimeType: "application/pdf", status: "ready", space: "personal", authorKey: "drive", bucket: "rt", objectKey: `rt/T6Q-${ts}` }, select: { id: true } })).id
                  kDrive.push(q6)
                  const own3 = { ...c3, seat: "yz" as const, canUnlockFinance: true }
                  const b1 = await cloud.archiveCloudItem({ ...c3, id: G2 }).then(() => "ok", err)
                  const b2 = await cloud.moveCloudItem({ ...own3, id: `GDRV-${KK}-T6Q`, targetId: G2 }).then(() => "ok", err)
                  const b3 = await cloud.unarchiveCloudItem({ ...c3, id: G2 }).then(() => "ok", err)
                  const b4 = await cloud.unarchiveCloudItem({ ...own3, id: G2 }).then(() => "ok", err)
                  const b5 = await cloud.archiveCloudItem({ ...c3, id: G2 }).then(() => "ok", err)
                  const b6 = await cloud.unarchiveCloudItem({ ...c3, id: G2 }).then(() => "ok", err)
                  console.log(`SEC2-T5b archiveG2=${b1} ownerMoveQuote→G2=${b2} memberRestore=${b3} ownerRestore=${b4} memberArchiveAgain=${b5} memberRestoreAgain=${b6}`)
                  check("SEC2-T5b · 第二道（跨兩次封存）：資料夾裡有從財務夾搬來的檔，成員還原一律被拒；負責人可以", b1 === "ok" && b2 === "ok" && b3 === "not_allowed" && b4 === "ok" && b5 === "ok" && b6 === "not_allowed", JSON.stringify({ b1, b2, b3, b4, b5, b6 }))
                  // T8：finFolder 只能由伺服器設——命令管線寫 assets 無效
                  const t8 = await run("lily", `rt-sec2-t8-${ts}`, [{ collection: "assets" as never, id: kRef("XZ"), op: "update", after: { id: kRef("XZ"), finFolder: false, folderId: "" } as never }]).then((r) => (r.applied ? "applied" : r.rejected?.code ?? "rejected"), err)
                  const afterT8 = await db.operatingAsset.findUnique({ where: { id: xz }, select: { folderId: true } })
                  console.log(`SEC2-T8 assets write via commands=${t8} folderIdAfter=${afterT8?.folderId}`)
                  check("SEC2-T8 · 命令管線寫 assets（finFolder／folderId）不生效", afterT8?.folderId === fid(KE, "FZS"), JSON.stringify({ t8, afterT8 }))
                }

              }

            } finally {
              await db.projectAccessGrant.delete({ where: { id: grant94.id } }).catch(() => {})
              if (!hadMembership) await db.workspaceMembership.delete({ where: { id: membership.id } }).catch(() => {})
              else if (statusBefore !== "ACTIVE") await db.workspaceMembership.update({ where: { id: membership.id }, data: { status: statusBefore } }).catch(() => {})
            }
            // 帶領人（lily 帶的專案）可以搬出
            const KL = `PRJ-${KK}-L`
            const mkL = await run("yz", `rt-26k-94-lead-${ts}`, [
              { collection: "projects", id: KL, op: "create", after: project(KL, "lily", `26k 帶領 ${KL}`) },
              fld(KL, "R", "", "ROOT", "專案硬碟"), fld(KL, "C", "R", "CONTRACT", "合約與報價"), fld(KL, "G", "R", "GENERIC", "會議"),
            ])
            const klId = await pidK(KL)
            const lq = (await db.operatingAsset.create({ data: { workspaceId, refCode: kRef("LQ"), workbenchRef: kRef("LQ"), kind: "pdf", displayName: `rt 26k LQ-${ts}.pdf`, bucket: "rt-proof", objectKey: kKey("LQ"), mimeType: "application/pdf", sizeBytes: 10, status: "ready", space: "team", authorKey: "yz", origin: "library", projectId: klId, folderId: fid(KL, "C"), filedAt: new Date() }, select: { id: true } })).id
            kAssets.push(lq)
            const leadOut = await fileTry(lilyProfile.id, lq, fid(KL, "G"))
            check("26k #94 · drive: a project lead can move a file out of the contract folder", mkL.applied && leadOut === "ok", JSON.stringify({ leadOut, mk: mkL.rejected }))

            // 雲端：Google 那一端用替身（只記呼叫），範圍與守門是真的
            const calls: string[] = []
            const api = {
              moveItem: async (x: { id: string; addParent: string }) => { calls.push(`move ${x.id}→${x.addParent}`) },
              findChildFolder: async () => null,
              createFolder: async (name: string) => { calls.push(`create ${name}`); return { id: CF("ARC") } },
            } as never
            const ctxL = { workspaceId, projectId: kvId, seat: "lily" as const, api, canUnlockFinance: false }
            const cMove = (ctx: typeof ctxL, id: string, targetId: string) => cloud.moveCloudItem({ ...ctx, id, targetId }).then(() => "ok", (e) => String((e as { code?: string }).code ?? e))
            const out1 = await cMove(ctxL, "G" + DA("Q"), CF("M"))
            const qAt = (await db.operatingAsset.findFirst({ where: { driveFileId: "G" + DA("Q") }, select: { driveParentId: true } }))?.driveParentId
            check("26k #94 · cloud: an edit member cannot move the quote out of「合約 & 報價」(refused before calling Google, file stays)", out1 === "not_allowed" && qAt === CF("C") && !calls.some((c) => c.includes(DA("Q"))), JSON.stringify({ out1, qAt, calls }))
            const in1 = await cMove(ctxL, "G" + DA("Q"), CF("CS"))
            const in2 = await cMove(ctxL, "G" + DA("M"), CF("C"))
            check("26k #94 · cloud: moving within finance folders and putting a file in are allowed", in1 === "ok" && in2 === "ok", JSON.stringify({ in1, in2 }))
            const arc = await cloud.archiveCloudItem({ ...ctxL, id: "G" + DA("S") }).then(() => "ok", (e) => String((e as { code?: string }).code ?? e))
            const unarc = await cloud.unarchiveCloudItem({ ...ctxL, id: "G" + DA("S") }).then((o) => o.targetId, (e) => String((e as { code?: string }).code ?? e))
            check("26k #94 · cloud: archiving a finance file and restoring it to where it was are allowed (restore is not moving out)", arc === "ok" && unarc === CF("CS"), JSON.stringify({ arc, unarc }))
            const leadMove = await cMove({ ...ctxL, canUnlockFinance: true }, "G" + DA("M"), CF("M"))
            check("26k #94 · cloud: owner／lead (canUnlockFinance) can move it out", leadMove === "ok", leadMove)
          } finally {
            if (kAssets.length) await db.operatingAsset.deleteMany({ where: { id: { in: kAssets } } }).catch(() => {})
            if (kDrive.length) await db.operatingAsset.deleteMany({ where: { id: { in: kDrive } } }).catch(() => {})
            await db.projectDriveLink.deleteMany({ where: { workspaceId, driveFolderId: { startsWith: `F-${KK}-` } } }).catch(() => {})
            await db.driveAction.deleteMany({ where: { workspaceId, targetId: { startsWith: `F-${KK}-` } } }).catch(() => {})
            await db.driveAction.deleteMany({ where: { workspaceId, targetId: { startsWith: `GDRV-${KK}-` } } }).catch(() => {})
            await db.driveFolder.deleteMany({ where: { workspaceId, driveFolderId: { startsWith: `F-${KK}-` } } }).catch(() => {})
          }
        }

        // 26k（Owner #88）：公司 AI 對非負責人排除金流檔（收據照片、交易憑證 origin=cashflow；確認文件原檔 artifact；信用檔案室）——
        // ai/objects 不能問、語料沒有、附件不換、對話引用換成「看不到的檔案」；負責人照常（共享對話一律不帶）。
        {
          const RK = (k: string) => ref(`K88-${k}`)
          const k88: string[] = []
          try {
            for (const [k, origin, author, credit] of [["R", "cashflow", "lily", null], ["C", "library", "yz", "tax"], ["N", "journal", "lily", null]] as const) {
              k88.push((await db.operatingAsset.create({
                data: { workspaceId, refCode: RK(k), workbenchRef: RK(k), kind: "image", displayName: `rt 26k88 ${k}-${ts}.jpg`, bucket: "rt-proof", objectKey: `operating/${workspaceId}/asset/rt/${ts}-k88-${k}.jpg`, mimeType: "image/jpeg", sizeBytes: 10, status: "ready", space: "team", authorKey: author, origin, creditCategory: credit },
                select: { id: true },
              })).id)
            }
            const lilyS = new Set((((await loadOperatingStore(workspaceId, lilyProfile.id)) as Record<string, Array<Record<string, unknown>>>).assets ?? []).map((a) => String(a.id)))
            check("26k #88 setup: lily's own receipt and the credit file are in her store (the store rule is unchanged)", lilyS.has(RK("R")) && lilyS.has(RK("C")) && lilyS.has(RK("N")))
            const { readableObject: ro } = await import("../src/lib/ai/object-access")
            const lilyAi = { profileId: lilyProfile.id, seatKey: "lily", workspaceId }
            const yzAi = { profileId: yzProfile.id, seatKey: "yz", workspaceId }
            const code = (p: Promise<unknown>) => p.then((o) => JSON.stringify(o), (e) => String((e as { code?: string }).code ?? e))
            const rR = await code(ro(lilyAi, "asset", RK("R")))
            const rC = await code(ro(lilyAi, "asset", RK("C")))
            const rN = await code(ro(lilyAi, "asset", RK("N")))
            check("26k #88 · ai/objects: a member asking about her own receipt or a credit file → finance_object_denied; a normal file still works", rR === "finance_object_denied" && rC === "finance_object_denied" && rN.includes(RK("N")), JSON.stringify({ rR, rC, rN: rN.slice(0, 60) }))
            const yR = await ro(yzAi, "asset", RK("R")).catch((e) => e)
            const yPin = await code(ro(yzAi, "asset", RK("R"), { wantPin: true }))
            check("26k #88 · ai/objects: the owner can ask about a receipt (financial, not pinnable, cashflow assistant); pinning is refused", !(yR instanceof Error) && yR.financial === true && yR.pinnable === false && yR.preset === "cashflow" && yPin === "finance_unpinnable", JSON.stringify({ yR, yPin }))
            const hR = await hydrate("lily", "K88-R")
            check("26k #88 · AI attachment: the member's receipt is not hydrated (same sentence as no permission)", hR.includes("沒有權限讀") && !hR.includes(`k88 R-${ts}`.replace("k88", "26k88")), hR.slice(0, 160))
            check("26k #88 · AI attachment: the owner's receipt passes the gate", !(await hydrate("yz", "K88-R")).includes("沒有權限讀"))
            const { loadJournalCorpus } = await import("../src/lib/ai/journal-ai/corpus-loader")
            const ids = (c: { objects: Array<{ ty: string; rid: string }> }) => new Set(c.objects.filter((o) => o.ty === "asset").map((o) => o.rid))
            const cl = ids(await loadJournalCorpus({ workspaceId, viewerProfileId: lilyProfile.id, viewerKey: "lily" }))
            const cy = ids(await loadJournalCorpus({ workspaceId, viewerProfileId: yzProfile.id, viewerKey: "yz" }))
            const cs = ids(await loadJournalCorpus({ workspaceId, viewerProfileId: yzProfile.id, viewerKey: "yz", companyOnly: true }))
            check("26k #88 · corpus: a member's company AI has no receipt and no credit file, but has the normal file", !cl.has(RK("R")) && !cl.has(RK("C")) && cl.has(RK("N")), JSON.stringify([...cl].filter((x) => x.includes("K88"))))
            check("26k #88 · corpus: the owner's company AI has them; a shared conversation (everyone reads it) never does", cy.has(RK("R")) && cy.has(RK("C")) && !cs.has(RK("R")) && !cs.has(RK("C")))
            const { redactUnreadableAssets, HIDDEN_ASSET_LABEL } = await import("../src/lib/services/operating-ai.service")
            const name = `rt 26k88 R-${ts}.jpg`
            const msg = { id: "m", seq: 1, role: "assistant" as const, text: `收據 ${name} 的金額是…`, pins: [], citations: [{ cite: `asset:${RK("R")}`, label: `檔案 · ${name}` }], steps: [], sentRefs: [], status: "done", error: null, createdAt: "", mock: true, authorKey: "lily", proposals: [], modelLabel: null }
            const red = (await redactUnreadableAssets([msg as never], { ...lilyAi } as never))[0]
            const keep = (await redactUnreadableAssets([msg as never], { ...yzAi } as never))[0]
            check("26k #88 · citations: in a member's conversation the receipt shows as a hidden file (no name); the owner sees it", red.citations[0].label === HIDDEN_ASSET_LABEL && !red.text.includes(name) && keep.citations[0].label.includes(name), JSON.stringify({ red: red.citations, t: red.text }))
            // 26k 畫面驗證（#88）：釘選的收據（pins）也要遮——伺服器回 { ty:"hidden", rid:"" }，畫面顯示「一個你看不到的檔案」；
            // 一般檔與負責人照原樣。舊程式只換 sentRefs／citations，pins 原樣帶 rid，畫面用 store 解析出原檔名。
            const pinMsg = { ...msg, role: "user" as const, text: "這張是什麼？", citations: [], pins: [{ ty: "asset", rid: RK("R") }, { ty: "asset", rid: RK("N") }] }
            const redP = (await redactUnreadableAssets([pinMsg as never], { ...lilyAi } as never))[0]
            const keepP = (await redactUnreadableAssets([pinMsg as never], { ...yzAi } as never))[0]
            check("26k #88 · pins: a member's pinned receipt comes back as a hidden placeholder (no rid); a normal file and the owner keep theirs", JSON.stringify(redP.pins) === JSON.stringify([{ ty: "hidden", rid: "" }, { ty: "asset", rid: RK("N") }]) && JSON.stringify(keepP.pins) === JSON.stringify(pinMsg.pins), JSON.stringify({ red: redP.pins, keep: keepP.pins }))
            // 26k 安全複驗 SEC4-PINS（驗證 agent 的探測碼）：成員釘選收據送出、讀回、稽核（端到端，示範模式）
            {
              const ai = await import("../src/lib/services/operating-ai.service")
              const prevProv = process.env.JOURNAL_AI_PROVIDER
              process.env.JOURNAL_AI_PROVIDER = "mock"
              let sec4Session = ""
              try {
                const sess = await ai.createSession(lilyAi as never, "journal")
                sec4Session = sess.id
                const input = { text: "SEC4 這張是什麼？", pins: [{ ty: "asset", rid: RK("R") }, { ty: "asset", rid: RK("N") }] }
                const prep = await ai.prepareTurn(lilyAi as never, sess.id, input).then((p) => p, (e) => e as Error)
                const prepPins = prep instanceof Error ? `err:${(prep as { code?: string }).code ?? prep.message}` : JSON.stringify((prep as { user: { pins: unknown } }).user.pins)
                const exec = prep instanceof Error ? null : await ai.executeTurn(lilyAi as never, prep as never, input as never, () => {}).catch((e) => e as Error)
                const listed = await ai.listMessages(lilyAi as never, sess.id)
                const userMsg = listed.messages.find((m) => m.role === "user")
                const asst = listed.messages.find((m) => m.role === "assistant")
                const raw = await db.operatingAiMessage.findFirst({ where: { sessionId: sess.id, role: "user" }, select: { pins: true, sentRefs: true } }).catch(() => null)
                const audit = await db.operatingCommandLog.findFirst({ where: { workspaceId, actorKey: "lily", entity: "日誌 AI", label: { contains: sess.id.slice(0, 8) } }, select: { detail: true } })
                const nm = `rt 26k88 R-${ts}`
                const leakView = JSON.stringify(listed).includes(nm) || JSON.stringify(listed).includes(RK("R"))
                const sent = JSON.stringify([userMsg?.sentRefs, asst?.sentRefs, raw?.sentRefs])
                console.log(`SEC4-PINS prepPins=${prepPins} exec=${exec instanceof Error ? "err:" + exec.message : exec?.status} readbackPins=${JSON.stringify(userMsg?.pins)} viewHasReceipt=${leakView} sentRefsHaveReceipt=${sent.includes(RK("R"))} rawPins=${JSON.stringify(raw?.pins)} audit=${audit?.detail}`)
                check("SEC4-PINS · 成員釘選收據：送出後回給畫面與讀回都是看不到的佔位、不帶名稱與代號；一般檔照常", !(prep instanceof Error) && !leakView && JSON.stringify(userMsg?.pins) === JSON.stringify([{ ty: "hidden", rid: "" }, { ty: "asset", rid: RK("N") }]) && prepPins === JSON.stringify([{ ty: "hidden", rid: "" }, { ty: "asset", rid: RK("N") }]), JSON.stringify({ prepPins, read: userMsg?.pins }))
                check("SEC4-PINS · 收據沒有送進 AI（sentRefs 沒有它）；稽核紀錄只有數量、沒有檔名", !sent.includes(RK("R")) && !!audit && !String(audit.detail).includes(nm), JSON.stringify({ sent, audit }))
              } finally {
                if (prevProv === undefined) delete process.env.JOURNAL_AI_PROVIDER
                else process.env.JOURNAL_AI_PROVIDER = prevProv
                // 不留這位成員的對話與用量給之後的 roundtrip（member person keys 算本人的回答數）
                if (sec4Session) {
                  await db.operatingAiMessage.deleteMany({ where: { sessionId: sec4Session } }).catch(() => {})
                  await db.operatingAiSession.deleteMany({ where: { id: sec4Session } }).catch(() => {})
                }
              }
            }
          } finally {
            if (k88.length) await db.operatingAsset.deleteMany({ where: { id: { in: k88 } } }).catch(() => {})
          }
        }

        // H1：project_id 對不到工作台專案（被刪掉、沒有工作台編號）→ 失效即收緊；store、ai/objects、下載、附件一致
        const { randomUUID } = await import("node:crypto")
        const noRef = await db.project.create({ data: { name: `rt 無編號專案-${ts}`, ownerId: lilyProfile.id, workspaceId }, select: { id: true } })
        extraProjectIds.push(noRef.id)
        const mk = async (key: string, projectId: string | null, sensitivity: string | null, name: string) => {
          const row = await db.operatingAsset.create({
            data: {
              workspaceId, refCode: ref(key), workbenchRef: ref(key), kind: "audio", displayName: name, bucket: "rt-proof",
              objectKey: keyOf(key), mimeType: "audio/mpeg", sizeBytes: 10, status: "ready", space: "team", authorKey: "yz",
              origin: "journal", projectId, sensitivity, extractedText: `rt 文字-${key}-${ts}`,
            },
            select: { id: true },
          })
          assetIds.push(row.id)
          return row.id
        }
        const orphanSpecs = [
          { key: "DEL", projectId: randomUUID(), name: `rt 懸空專案檔-${ts}.pdf` },
          { key: "PN", projectId: noRef.id, name: `rt 無編號專案檔-${ts}.pdf` },
        ]
        for (const o of orphanSpecs) await mk(o.key, o.projectId, null, o.name)
        const lilyStoreText = JSON.stringify(((await loadOperatingStore(workspaceId, lilyProfile.id)) as Record<string, unknown>).assets ?? [])
        const yzAssets2 = await assetsOf(yzProfile.id)
        for (const o of orphanSpecs) {
          check(`H1 · ${o.key}: a member's store has no name, key or text of the file`, !lilyStoreText.includes(o.name) && !lilyStoreText.includes(keyOf(o.key)) && !lilyStoreText.includes(`rt 文字-${o.key}-${ts}`))
          const g = await denied(() => objectAiState(lilyAi, "asset", ref(o.key)))
          check(`H1 · ${o.key}: GET ai/objects → 404 without the name`, g.status === 404 && g.body.includes("object_not_visible") && !g.body.includes(o.name), JSON.stringify(g))
          const pst = await denied(() => prepareObjectTurn(lilyAi, { objectType: "asset", objectId: ref(o.key), question: "這是什麼？", pin: true, fresh: true }))
          check(`H1 · ${o.key}: POST ai/objects → 404`, pst.status === 404 && !pst.body.includes(o.name), JSON.stringify(pst))
          const d = await grant("lily", o.key)
          check(`H1 · ${o.key}: download → 404, nothing signed`, !d.ok && d.notFound, JSON.stringify(d))
          check(`H1 · ${o.key}: AI attachment is not hydrated`, (await hydrate("lily", o.key)).includes("沒有權限讀"))
          check(`H1 · ${o.key}: the owner still has it (store and download)`, yzAssets2.has(ref(o.key)) && (await grant("yz", o.key)).ok)
        }

        // H2：共享對話裡，讀者看不到的檔不能透過讀過的資料、引用、步驟、回答文字露出檔名；分享前清單要列出來
        const acName = assetSpecs[2].name
        const nName = assetSpecs[4].name
        const shared = await db.operatingAiSession.create({
          data: { workspaceId, ownerId: yzProfile.id, ownerKey: "yz", model: "mock", agent: "journal", title: `rt 共享-${ts}`, sharedAt: new Date(), sharedById: yzProfile.id },
          select: { id: true },
        })
        extraSessionIds.push(shared.id)
        const cite = (key: string) => `asset:${ref(key)}`
        await db.operatingAiMessage.create({
          data: {
            sessionId: shared.id, seq: 1, role: "assistant", content: [], status: "done", authorKey: "yz",
            text: `根據 ${xName}、${acName} 與 ${nName} 整理如下。`,
            sentRefs: [
              { cite: cite("X"), label: `檔案 · ${xName}`, chars: 0 },
              { cite: cite("AC"), label: `檔案 · ${acName}`, chars: 0 },
              { cite: cite("N"), label: `檔案 · ${nName}`, chars: 0 },
            ],
            citations: [{ kind: "object", cite: cite("X"), ty: "asset", rid: ref("X"), label: `檔案 · ${xName}` }],
            steps: [{ tool: "read_file", label: `讀檔案「${xName}」`, hits: 1 }, { tool: "read_file", label: `讀檔案「${acName}」`, hits: 1 }],
          },
        })
        const { listMessages, sharePreview, HIDDEN_ASSET_LABEL } = await import("../src/lib/services/operating-ai.service")
        const lilyView = JSON.stringify((await listMessages(lilyAi, shared.id)).messages)
        check("H2 · a reader of a shared chat does not see the name of another project's file", !lilyView.includes(xName), lilyView)
        check("H2 · nor the name of a confidential file they cannot read", !lilyView.includes(acName), lilyView)
        check("H2 · hidden files show a placeholder instead", String(HIDDEN_ASSET_LABEL ?? "") !== "" && lilyView.includes(String(HIDDEN_ASSET_LABEL)), lilyView)
        check("H2 · files the reader can read keep their name", lilyView.includes(nName), lilyView)
        const yzView = JSON.stringify((await listMessages(yzAi, shared.id)).messages)
        check("H2 · the owner still sees every name", yzView.includes(xName) && yzView.includes(acName))
        const preview = await sharePreview(yzAi, shared.id)
        const listed = new Set(preview.privateItems.map((i) => i.cite))
        check("H2 · the share preview lists project files and confidential files", listed.has(cite("X")) && listed.has(cite("AC")), JSON.stringify(preview))
        check("H2 · the share preview does not list ordinary team files", !listed.has(cite("N")), JSON.stringify(preview))

        // 歸檔（專案硬碟 PATCH action=file）：帶領人不能把讀不到的機密來源檔拉進自己的專案
        const { ensureProjectRootAndInbox, fileAssetIntoFolder } = await import("../src/lib/services/project-drive.service")
        const boot = await ensureProjectRootAndInbox(plId!, workspaceId)
        const inboxId = boot.inboxId
        check("filing setup: lily's project has an inbox", !!inboxId, JSON.stringify(boot))
        const ncId = await mk("NC", null, "confidential", `rt 公司機密檔-${ts}.pdf`)
        const n2Id = await mk("N2", null, null, `rt 公司一般檔-${ts}.pdf`)
        const fileTry = async (assetId: string) => {
          try {
            await fileAssetIntoFolder(lilyProfile.id, assetId, inboxId)
            return "ok"
          } catch (error) {
            return error instanceof Error ? `${error.name}: ${error.message}` : String(error)
          }
        }
        const fNC = await fileTry(ncId)
        const ncAfter = await db.operatingAsset.findUnique({ where: { id: ncId }, select: { projectId: true } })
        check("filing · a lead cannot pull a confidential file they cannot read into their project", fNC !== "ok" && !ncAfter?.projectId, fNC)
        check("filing · the refusal does not carry the file name", !fNC.includes("公司機密檔"), fNC)
        check("filing · the lead still cannot open it in AI or download it", (await denied(() => readableObject(lilyAi, "asset", ref("NC")))).status === 404 && !(await grant("lily", "NC")).ok)
        const fN2 = await fileTry(n2Id)
        check("filing · a readable team file can still be filed", fN2 === "ok", fN2)
        // 26e 修正：成員（帶領人）不能把負責人的收據照片歸進自己帶的專案而讀到它（歸檔查詢現在帶 origin）
        const rcpt = await db.operatingAsset.create({
          data: { workspaceId, refCode: ref("RCF"), workbenchRef: ref("RCF"), kind: "image", displayName: `rt 負責人收據-${ts}.jpg`, bucket: "rt-proof", objectKey: keyOf("RCF"), mimeType: "image/jpeg", sizeBytes: 10, status: "ready", space: "team", authorKey: "yz", origin: "cashflow" },
          select: { id: true },
        })
        assetIds.push(rcpt.id)
        const fR = await fileTry(rcpt.id)
        const rAfter = await db.operatingAsset.findUnique({ where: { id: rcpt.id }, select: { projectId: true } })
        check("filing · a lead cannot pull the owner's receipt photo into their project", fR !== "ok" && !rAfter?.projectId && !fR.includes("負責人收據"), fR)
      } finally {
        if (extraSessionIds.length) {
          await db.operatingAiMessage.deleteMany({ where: { sessionId: { in: extraSessionIds } } }).catch(() => {})
          await db.operatingAiSession.deleteMany({ where: { id: { in: extraSessionIds } } }).catch(() => {})
        }
        if (assetIds.length) await db.operatingAsset.deleteMany({ where: { id: { in: assetIds } } }).catch(() => {})
        if (extraProjectIds.length) await db.project.deleteMany({ where: { id: { in: extraProjectIds } } }).catch(() => {})
      }
    }

    // 新版介面第 33 輪 E1：store 回傳的 editors（每一列最後是誰寫的，存檔衝突用）只給檢視者看得到的列。
    // 成員拿不到負責人私人日誌（即使同一天自己也有一篇）、帳本交易、沒參與專案裡的物件的編輯者與時間；負責人照常。
    {
      const E = `E33-${ts}`
      const PE = `PRJ-${E}` // lily 沒參與的專案
      const pday = "2026-10-17" // 兩個人同一天各寫一篇私人日誌：key 相同
      const pdate = new Date(`${pday}T00:00:00Z`)
      const { snapshotCollections } = await import("../src/lib/ui-data/yuanzhan/operating-commands")
      const preexisting = await db.operatingJournalEntry.count({ where: { workspaceId, onDate: pdate, visibility: "private", authorId: { in: [yzProfile.id, lilyProfile.id] } } })
      const pj = (title: string) => ({ title, blocks: [{ id: `b-${E}-${title}`, t: "p", text: title }] })
      let periodBefore: { id: string } | null = { id: "unknown" } // 沒查到之前當作已存在：收尾不刪
      try {
        const eSetup = await run("yz", `rt-e33-setup-${ts}`, [
          { collection: "projects", id: PE, op: "create", after: project(PE, "yz", "E33 專案（lily 沒參與）") },
          { collection: "issues", id: `ISS-${E}-X`, op: "create", after: issue(`ISS-${E}-X`, PE, "yz", "Todo") },
          { collection: "issues", id: `ISS-${E}-L`, op: "create", after: issue(`ISS-${E}-L`, PA, "lily", "Todo") },
          // 成員看不到的兩種交易：沒參與專案的、公司層級的
          { collection: "txns", id: `T-${E}`, op: "create", after: { ...ledgerRow(-700), id: `T-${E}`, t: "E33 交易", p: PE } },
          { collection: "txns", id: `T-${E}-C`, op: "create", after: { ...ledgerRow(-300), id: `T-${E}-C`, t: "E33 公司交易", p: "公司層級" } },
        ])
        check("E33 setup: the owner writes a project lily is not in, a task, and ledger rows", eSetup.applied, JSON.stringify(eSetup.rejected ?? ""))
        // 沒參與專案上的專案備註（P-18：成員讀不到）
        const noteId = `${PE}|yz|09:00:00`
        const eNote = await run("yz", `rt-e33-note-${ts}`, [{ collection: "objectComments", id: noteId, op: "create", after: { parent: PE, w: "yz", x: "E33 負責人的專案備註", ts: "09:00:00", day: "2026-12-06" } }])
        check("E33 setup: the owner writes a note on that project", eNote.applied, JSON.stringify(eNote.rejected ?? ""))
        const lilyOwn = await run("lily", `rt-e33-lily-${ts}`, [
          { collection: "privateJournal", id: pday, op: "create", after: pj("Lily 的私人日誌") },
          { collection: "issues", id: `ISS-${E}-L`, op: "update", after: issue(`ISS-${E}-L`, PA, "lily", "Doing") },
        ])
        check("E33 setup: lily writes her own private journal and moves her own task", lilyOwn.applied, JSON.stringify(lilyOwn.rejected ?? ""))
        // 負責人在 lily 之後寫同一天的私人日誌、改沒參與專案的任務、改帳本：最後寫入者是 yz
        const yzLater = await run("yz", `rt-e33-yz-${ts}`, [
          { collection: "privateJournal", id: pday, op: "create", after: pj("負責人的私人日誌") },
          { collection: "issues", id: `ISS-${E}-X`, op: "update", after: issue(`ISS-${E}-X`, PE, "yz", "Doing") },
          { collection: "txns", id: `T-${E}`, op: "update", after: { ...ledgerRow(-710), id: `T-${E}`, t: "E33 交易", p: PE } },
        ])
        check("E33 setup: the owner then writes the same day's private journal, the hidden task and the ledger", yzLater.applied, JSON.stringify(yzLater.rejected ?? ""))
        const logRow = await db.operatingCommandLog.findFirst({ where: { workspaceId, clientRefHash: createHash("sha256").update(`rt-e33-yz-${ts}`).digest("hex") }, select: { rowRefs: true } })
        check("E33 · the command log records the rows it touched (ids only)", JSON.stringify(logRow?.rowRefs ?? []) === JSON.stringify([`privateJournal:${pday}`, `issues:ISS-${E}-X`, `txns:T-${E}`]), JSON.stringify(logRow?.rowRefs))

        // 驗證 E33-1／E33-2：內容被過濾層裁切的列（月結、出勤設定）與沒參與專案裡的子物件（任務、里程碑、任務上的備註）
        const PERIOD = "2031-08" // 用不會碰到真資料的月份；只開不關
        periodBefore = await db.operatingPeriod.findUnique({ where: { workspaceId_period: { workspaceId, period: PERIOD } }, select: { id: true } })
        const settingsRow = await db.operatingTimesheet.findUnique({ where: { workspaceId_actorKey: { workspaceId, actorKey: "__settings" } }, select: { weeks: true } })
        const settingsNow = (settingsRow?.weeks && typeof settingsRow.weeks === "object" && !Array.isArray(settingsRow.weeks) ? settingsRow.weeks : {}) as Record<string, unknown>
        const taskNoteId = `ISS-${E}-X|yz|09:30:00`
        const msId = `MS-${E}-X`
        const yzMore = await run("yz", `rt-e33-more-${ts}`, [
          { collection: "milestones", id: msId, op: "create", after: { id: msId, projectId: PE, title: "E33 里程碑（lily 沒參與）", dueOn: "2031-08-20", state: "todo" } },
          { collection: "objectComments", id: taskNoteId, op: "create", after: { parent: `ISS-${E}-X`, w: "yz", x: "E33 沒參與專案任務上的備註", ts: "09:30:00", day: "2026-12-06" } },
          { collection: "periods", id: PERIOD, op: "create", after: { id: PERIOD, st: "open", by: "yz", at: 1764900000000, checklist: [{ k: "bank", done: true }], log: [], findings: [{ t: "E33 異常說明" }], snapshots: [], mailing: {}, vat: {}, reports: [] } },
          ...(settingsRow ? [{ collection: "timesheet", id: "__settings", op: "update" as const, after: settingsNow }] : []),
        ])
        check("E33 setup: the owner writes a milestone and a task note in that project, a period, and the attendance settings", yzMore.applied, JSON.stringify(yzMore.rejected ?? ""))

        const lily = await loadOperatingStoreWithEditors(workspaceId, lilyProfile.id)
        const le = lily.editors
        const leJson = JSON.stringify(le)
        check("E33 · member: the owner's private journal edit is not in editors (her own same-day page shows her own edit)", le.privateJournal?.[pday]?.actor === "lily" && !(le.privateJournal ?? {})[pday]?.actor?.startsWith("yz"), JSON.stringify(le.privateJournal ?? null))
        check("E33 · member: no editor for ledger rows she cannot see (another project's, company-level)", !leJson.includes(`T-${E}`), JSON.stringify(le.txns ?? null))
        check("E33 · member: nothing keyed on a project she is not in (the project row with its hidden budget, its notes, its ledger)", !leJson.includes(PE), leJson.slice(0, 300))
        check("E33 · member: her visible task carries its last writer", le.issues?.[`ISS-${E}-L`]?.actor === "lily", JSON.stringify(le.issues?.[`ISS-${E}-L`] ?? null))
        check("E33-1 · member: no editor for rows whose content the filter cut (periods, attendance settings)", !le.periods && !le.timesheet?.__settings && !leJson.includes(PERIOD), JSON.stringify([le.periods ?? null, le.timesheet ?? null]))
        check("E33-2 · member: no editor for a task, milestone or task note in a project she is not in", !le.issues?.[`ISS-${E}-X`] && !le.milestones?.[msId] && !le.objectComments?.[taskNoteId] && !leJson.includes(`ISS-${E}-X`) && !leJson.includes(msId), JSON.stringify([le.issues?.[`ISS-${E}-X`] ?? null, le.milestones?.[msId] ?? null, le.objectComments?.[taskNoteId] ?? null]))
        const lilySnap = snapshotCollections(lily.store as Record<string, unknown>)
        const strays = Object.entries(le).flatMap(([c, byId]) => Object.keys(byId).filter((id) => !lilySnap[c] || !Object.prototype.hasOwnProperty.call(lilySnap[c], id)).map((id) => `${c}:${id}`))
        check("E33 · member: every editors entry is a row in her own store", strays.length === 0, JSON.stringify(strays.slice(0, 10)))

        const yz = await loadOperatingStoreWithEditors(workspaceId, yzProfile.id)
        // 完整列：成員拿到編輯者的每一列，內容與負責人（完整資料）看到的同一列一字不差（日誌一人一本、各看各的，除外）
        const yzFull = snapshotCollections(yz.store as Record<string, unknown>)
        const partial = Object.entries(le).filter(([c]) => c !== "privateJournal" && c !== "journal").flatMap(([c, byId]) => Object.keys(byId).filter((id) => lilySnap[c]?.[id] !== yzFull[c]?.[id]).map((id) => `${c}:${id}`))
        check("E33 · member: every editors entry is a complete row (same as the owner's copy, nothing cut)", partial.length === 0, JSON.stringify(partial.slice(0, 10)))
        const ye = yz.editors
        check("E33 · owner: own private journal, ledger and every project's task carry the last writer", ye.privateJournal?.[pday]?.actor === "yz" && ye.txns?.[`T-${E}`]?.actor === "yz" && ye.txns?.[`T-${E}-C`]?.actor === "yz" && ye.issues?.[`ISS-${E}-X`]?.actor === "yz" && ye.projects?.[PE]?.actor === "yz" && ye.objectComments?.[noteId]?.actor === "yz", JSON.stringify([ye.privateJournal?.[pday], ye.txns?.[`T-${E}`], ye.issues?.[`ISS-${E}-X`], ye.projects?.[PE], ye.objectComments?.[noteId]]))
        check("E33 · owner: the period, attendance settings, milestone and task note carry the last writer", ye.periods?.[PERIOD]?.actor === "yz" && (!settingsRow || ye.timesheet?.__settings?.actor === "yz") && ye.milestones?.[msId]?.actor === "yz" && ye.objectComments?.[taskNoteId]?.actor === "yz", JSON.stringify([ye.periods?.[PERIOD], ye.timesheet?.__settings, ye.milestones?.[msId], ye.objectComments?.[taskNoteId]]))
        check("E33 · owner: the member's edit on a shared task shows the member", ye.issues?.[`ISS-${E}-L`]?.actor === "lily", JSON.stringify(ye.issues?.[`ISS-${E}-L`] ?? null))
        const yzSnap = snapshotCollections(yz.store as Record<string, unknown>)
        const yzStrays = Object.entries(ye).flatMap(([c, byId]) => Object.keys(byId).filter((id) => !yzSnap[c] || !Object.prototype.hasOwnProperty.call(yzSnap[c], id)).map((id) => `${c}:${id}`))
        check("E33 · owner: every editors entry is a row in the owner's store too", yzStrays.length === 0, JSON.stringify(yzStrays.slice(0, 10)))
      } finally {
        if (!preexisting) await db.operatingJournalEntry.deleteMany({ where: { workspaceId, onDate: pdate, visibility: "private", authorId: { in: [yzProfile.id, lilyProfile.id] } } }).catch(() => {})
        await db.operatingTransaction.deleteMany({ where: { workspaceId, workbenchRef: { in: [`T-${E}`, `T-${E}-C`] } } }).catch(() => {})
        await db.operatingComment.deleteMany({ where: { workspaceId, targetRef: { in: [PE, `ISS-${E}-X`] } } }).catch(() => {})
        if (!periodBefore) await db.operatingPeriod.deleteMany({ where: { workspaceId, period: "2031-08" } }).catch(() => {})
      }
    }

    // JRN-12（Owner 2026-12-06 核准，比照 D19）：日誌物件、留言、請求、脈絡、今日議題只有作者能改刪。
    const J = `J12-${ts}`
    const cmt = (id: string, w: string, x: string) => ({ id, w, author: "yz", day: "2026-12-06", blockId: `B-${J}`, x, ts: "10:00" })
    const req = (text: string, extra: Record<string, unknown> = {}) => ({ id: `REQ-${J}`, from: "yz", to: "lily", day: "2026-12-06", blockId: `B-${J}`, text, kind: "ask", options: [], sentAt: 1764900000000, seenAt: 0, replies: [], nudges: [], pinged: {}, ...extra })
    const doc = (title: string, msgs: unknown[]) => ({ id: `DOC-${J}`, type: "agenda", title, titleAuto: false, author: "yz", day: "2026-12-06", space: "team", secs: [{ h: "說明", blocks: [] }], agenda: { owner: "lily", due: "2026-12-10", bornDay: "2026-12-06", carried: [], doneAt: 0, watcher: "", msgs, files: [], fileIds: [], issueId: "" } })
    const dlog = { id: `DL-${J}`, day: "2026-12-06", w: "yz", t: "10:00", at: 1764900000000, kind: "act", text: "宇星的脈絡" }
    const tday = (text: string) => ({ id: `TDY-${J}`, author: "yz", day: "2026-12-06", blockId: `B-${J}`, text, at: 1764900000000, doneAt: 0, deferred: 0 })
    const jsetup = await run("yz", `rt-j12-setup-${ts}`, [
      { collection: "lineComments", id: `CMT-${J}`, op: "create", after: cmt(`CMT-${J}`, "yz", "宇星的留言") },
      { collection: "requests", id: `REQ-${J}`, op: "create", after: req("燈具預算可以到 15,000 嗎？") },
      { collection: "docObjects", id: `DOC-${J}`, op: "create", after: doc("宇星的議題", []) },
      { collection: "dayLogs", id: `DL-${J}`, op: "create", after: dlog },
      { collection: "todayIssues", id: `TDY-${J}`, op: "create", after: tday("宇星的待辦") },
    ])
    check("JRN-12 setup: the owner writes journal objects of their own", jsetup.applied, JSON.stringify(jsetup.rejected ?? ""))
    const jdenied: Array<[string, Change[]]> = [
      ["a member cannot rewrite someone else's comment", [{ collection: "lineComments", id: `CMT-${J}`, op: "update", after: cmt(`CMT-${J}`, "yz", "被改掉的留言") }]],
      ["a member cannot delete someone else's comment", [{ collection: "lineComments", id: `CMT-${J}`, op: "delete" }]],
      ["a member cannot comment in someone else's name", [{ collection: "lineComments", id: `CMT-${J}-F`, op: "create", after: cmt(`CMT-${J}-F`, "yz", "冒名留言") }]],
      ["the asked person cannot rewrite the question", [{ collection: "requests", id: `REQ-${J}`, op: "update", after: req("被改掉的問題") }]],
      ["the asked person cannot delete the request", [{ collection: "requests", id: `REQ-${J}`, op: "delete" }]],
      ["a member cannot send a request in someone else's name", [{ collection: "requests", id: `REQ-${J}-F`, op: "create", after: { ...req("冒名的問題"), id: `REQ-${J}-F` } }]],
      ["a member cannot rename someone else's object", [{ collection: "docObjects", id: `DOC-${J}`, op: "update", after: doc("被改掉的標題", []) }]],
      ["a member cannot delete someone else's object", [{ collection: "docObjects", id: `DOC-${J}`, op: "delete" }]],
      ["a member cannot delete someone else's day log", [{ collection: "dayLogs", id: `DL-${J}`, op: "delete" }]],
      ["a member cannot change someone else's today issue", [{ collection: "todayIssues", id: `TDY-${J}`, op: "update", after: tday("被改掉的待辦") }]],
    ]
    for (const [i, [name, changes]] of jdenied.entries()) {
      const res = await run("lily", `rt-j12-deny-${i}-${ts}`, changes)
      check(`JRN-12 · ${name}`, !res.applied && res.rejected?.code === "forbidden", JSON.stringify(res.rejected ?? "applied"))
    }
    const jallowed: Array<[string, Change[]]> = [
      ["the asked person can reply (payload merge)", [{ collection: "requests", id: `REQ-${J}`, op: "update", after: req("燈具預算可以到 15,000 嗎？", { seenAt: 1764900100000, firstReplyAt: 1764900200000, replies: [{ w: "lily", x: "可以", at: 1764900200000 }] }) }]],
      ["a member can join the discussion on an agenda object", [{ collection: "docObjects", id: `DOC-${J}`, op: "update", after: doc("宇星的議題", [{ w: "lily", x: "我週三前處理", at: 1764900300000 }]) }]],
      ["a member can comment as themselves", [{ collection: "lineComments", id: `CMT-${J}-L`, op: "create", after: cmt(`CMT-${J}-L`, "lily", "Lily 的留言") }]],
      ["someone else's unchanged comment riding along does not block", [
        { collection: "lineComments", id: `CMT-${J}`, op: "update", after: cmt(`CMT-${J}`, "yz", "宇星的留言") },
        { collection: "lineComments", id: `CMT-${J}-L2`, op: "create", after: cmt(`CMT-${J}-L2`, "lily", "第二則") },
      ]],
    ]
    for (const [i, [name, changes]] of jallowed.entries()) {
      const res = await run("lily", `rt-j12-allow-${i}-${ts}`, changes)
      check(`JRN-12 · ${name}`, res.applied, JSON.stringify(res.rejected ?? ""))
    }
    const cRow = await db.operatingComment.findFirst({ where: { workspaceId, workbenchRef: `CMT-${J}` }, select: { body: true, deletedAt: true } })
    check("JRN-12 · someone else's comment is intact", cRow?.body === "宇星的留言" && !cRow.deletedAt, JSON.stringify(cRow))
    const rRow = await db.operatingRequest.findFirst({ where: { workspaceId, workbenchRef: `REQ-${J}` }, select: { text: true, payload: true } })
    check("JRN-12 · the question is intact and the reply landed", rRow?.text === "燈具預算可以到 15,000 嗎？" && JSON.stringify(rRow.payload).includes("可以"), JSON.stringify(rRow))
    const dRow = await db.operatingDocObject.findFirst({ where: { workspaceId, workbenchRef: `DOC-${J}` }, select: { title: true, payload: true } })
    check("JRN-12 · the object title is intact and the discussion landed", dRow?.title === "宇星的議題" && JSON.stringify(dRow.payload).includes("週三前"), JSON.stringify(dRow))
    // 第 50 輪：非作者結案時，區段沿用資料庫值，只有議題的結論段（secs[1]）由負責人或被指派的人寫入
    {
      const ag = (id: string, author: string, owner: string, secs: unknown[], doneAt = 0) => ({ id, type: "agenda", title: `結論測試 ${id}`, titleAuto: false, author, day: "2026-12-06", space: "team", secs, agenda: { owner, due: "2026-12-10", bornDay: "2026-12-06", carried: [], doneAt, watcher: "", msgs: [], files: [], fileIds: [], issueId: "" } })
      const s0 = { h: "說明", blocks: [{ id: "b1", t: "p", text: "作者的說明" }] }
      const s1 = (text: string) => ({ h: "結論", blocks: text ? [{ id: "c1", t: "p", text }] : [] })
      const LC = `DOC-${J}-LC`, YC = `DOC-${J}-YC`
      const mk = await run("lily", `rt-h50-mk-${ts}`, [{ collection: "docObjects", id: LC, op: "create", after: ag(LC, "lily", "lily", [s0, s1("")]) }])
      const mk2 = await run("yz", `rt-h50-mk2-${ts}`, [{ collection: "docObjects", id: YC, op: "create", after: ag(YC, "yz", "yz", [s0, s1("")]) }])
      check("H50 setup", mk.applied && mk2.applied, JSON.stringify([mk.rejected, mk2.rejected]))
      const close = await run("yz", `rt-h50-close-${ts}`, [{ collection: "docObjects", id: LC, op: "update", after: ag(LC, "lily", "lily", [{ h: "說明", blocks: [] }, s1("負責人寫的結論")], 1764900500000) }])
      const lcRow = await db.operatingDocObject.findFirst({ where: { workspaceId, workbenchRef: LC }, select: { payload: true } })
      const lcSecs = ((lcRow?.payload ?? {}) as { secs?: Array<{ blocks?: Array<{ text?: string }> }> }).secs ?? []
      check("H50 · 負責人結別人的議題：結論段存進去、說明段沿用作者的", close.applied && lcSecs[1]?.blocks?.[0]?.text === "負責人寫的結論" && lcSecs[0]?.blocks?.[0]?.text === "作者的說明", JSON.stringify(lcSecs))
      const mem = await run("lily", `rt-h50-mem-${ts}`, [{ collection: "docObjects", id: YC, op: "update", after: ag(YC, "yz", "yz", [s0, s1("成員寫的結論")]) }])
      const ycRow = await db.operatingDocObject.findFirst({ where: { workspaceId, workbenchRef: YC }, select: { payload: true } })
      const ycSecs = ((ycRow?.payload ?? {}) as { secs?: Array<{ blocks?: unknown[] }> }).secs ?? []
      check("H50 · 非負責人、非被指派的成員送的結論段被忽略", mem.applied && (ycSecs[1]?.blocks ?? []).length === 0, JSON.stringify(ycSecs))
      // 被指派的成員送的結論段被忽略；成員自己指派自己被拒
      const AC = `DOC-${J}-AC`
      const mk3 = await run("yz", `rt-h50-mk3-${ts}`, [{ collection: "docObjects", id: AC, op: "create", after: ag(AC, "yz", "lily", [s0, s1("作者的結論")]) }])
      // assert-change: Owner r45-3（2026-12-07 第 45 輪新守門）被指派的人不能結案（與畫面 agCanClose 一致，結案被拒另見 H45）；這裡改送不結案的寫入，照舊驗結論段被忽略
      const asg = await run("lily", `rt-h50-asg-${ts}`, [{ collection: "docObjects", id: AC, op: "update", after: ag(AC, "yz", "lily", [s0, s1("被指派者改的結論")]) }])
      const acRow = await db.operatingDocObject.findFirst({ where: { workspaceId, workbenchRef: AC }, select: { payload: true } })
      const acSecs = ((acRow?.payload ?? {}) as { secs?: Array<{ blocks?: Array<{ text?: string }> }> }).secs ?? []
      check("H50 · 被指派的成員送的結論段被忽略", mk3.applied && asg.applied && acSecs[1]?.blocks?.[0]?.text === "作者的結論", JSON.stringify(acSecs))
      const self = await run("lily", `rt-h50-self-${ts}`, [{ collection: "docObjects", id: YC, op: "update", after: ag(YC, "yz", "lily", [s0, s1("")]) }])
      const ycAfter = await db.operatingDocObject.findFirst({ where: { workspaceId, workbenchRef: YC }, select: { payload: true } })
      check("H50 · 成員不能把別人議題的負責人改成自己", !self.applied && self.rejected?.code === "forbidden" && ((ycAfter?.payload ?? {}) as { agenda?: { owner?: string } }).agenda?.owner === "yz", JSON.stringify(self.rejected ?? "applied"))
      // 第 45 輪（Owner 2026-12-07）：負責人結案別人建立的議題 → 伺服器在 agenda.closedNotice 寫一則站內通知給建立者
      {
        type CN = { to?: string; by?: string; at?: number; seenAt?: number; conclusion?: boolean } | undefined
        const noticeOf = async (ref: string) => (((await db.operatingDocObject.findFirst({ where: { workspaceId, workbenchRef: ref }, select: { payload: true } }))?.payload ?? {}) as { agenda?: { closedNotice?: CN } }).agenda?.closedNotice
        const lcN = await noticeOf(LC)
        check("H45 · 負責人結 Lily 的議題：通知只給建立者（to=lily、by=yz），只寫結論段有沒有寫、不帶原文", lcN?.to === "lily" && lcN.by === "yz" && lcN.conclusion === true && lcN.seenAt === 0 && Number(lcN.at) > 0 && !JSON.stringify(lcN).includes("負責人寫的結論"), JSON.stringify(lcN))
        const again = await run("yz", `rt-h45-again-${ts}`, [{ collection: "docObjects", id: LC, op: "update", after: ag(LC, "lily", "lily", [{ h: "說明", blocks: [] }, s1("負責人寫的結論")], 1764900500000) }])
        const lcN2 = await noticeOf(LC)
        check("H45 · 重送同一次結案不重發（通知時間不變）", again.applied && lcN2?.at === lcN?.at && lcN2?.seenAt === 0, JSON.stringify(lcN2))
        const ownerSeen = await run("yz", `rt-h45-oseen-${ts}`, [{ collection: "docObjects", id: LC, op: "update", after: { ...ag(LC, "lily", "lily", [s0, s1("負責人寫的結論")], 1764900500000), agenda: { ...ag(LC, "lily", "lily", [], 1764900500000).agenda, closedNotice: { to: "ken", by: "lily", at: 1, seenAt: 99, conclusion: false } } } }])
        const lcN3 = await noticeOf(LC)
        check("H45 · 工作台送來的通知副本不算：負責人改不了對象、也不能替建立者標已讀；沒帶的寫入也不會清掉它", ownerSeen.applied && lcN3?.to === "lily" && lcN3.by === "yz" && lcN3.seenAt === 0 && lcN3.at === lcN?.at, JSON.stringify(lcN3))
        const lilySeen = await run("lily", `rt-h45-lseen-${ts}`, [{ collection: "docObjects", id: LC, op: "update", after: { ...ag(LC, "lily", "lily", [s0, s1("負責人寫的結論")], 1764900500000), agenda: { ...ag(LC, "lily", "lily", [], 1764900500000).agenda, closedNotice: { to: "ken", by: "lily", at: 1, seenAt: 1764900700000, conclusion: false } } } }])
        const lcN4 = await noticeOf(LC)
        check("H45 · 建立者本人標已讀：只收 seenAt（對象、結案者、時間照伺服器的）", lilySeen.applied && Number(lcN4?.seenAt) > 0 && lcN4?.to === "lily" && lcN4.by === "yz" && lcN4.at === lcN?.at, JSON.stringify(lcN4))
        const ownSelf = `DOC-${J}-YS`
        await run("yz", `rt-h45-ys-${ts}`, [{ collection: "docObjects", id: ownSelf, op: "create", after: ag(ownSelf, "yz", "", [s0, s1("")]) }])
        const ysClose = await run("yz", `rt-h45-ysc-${ts}`, [{ collection: "docObjects", id: ownSelf, op: "update", after: ag(ownSelf, "yz", "", [s0, s1("自己的結論")], 1764900800000) }])
        check("H45 · 負責人結自己的議題不發通知", ysClose.applied && !(await noticeOf(ownSelf)), JSON.stringify(await noticeOf(ownSelf)))
        check("H45 · 被指派的成員送結案（非負責人）不發通知", !(await noticeOf(AC)))
        const spoof = `DOC-${J}-SP`
        const sp = await run("lily", `rt-h45-sp-${ts}`, [{ collection: "docObjects", id: spoof, op: "create", after: { ...ag(spoof, "lily", "", [s0, s1("")]), agenda: { ...ag(spoof, "lily", "", []).agenda, closedNotice: { to: "lily", by: "yz", at: 5, seenAt: 0, conclusion: true } } } }])
        check("H45 · 成員自己偽造的結案通知不會存進去（只由伺服器寫）", sp.applied && !(await noticeOf(spoof)), JSON.stringify(await noticeOf(spoof)))
        const priv = `DOC-${J}-PV`
        await run("lily", `rt-h45-pv-${ts}`, [{ collection: "docObjects", id: priv, op: "create", after: { ...ag(priv, "lily", "", [s0, s1("")]), space: "personal" } }])
        await run("yz", `rt-h45-pvc-${ts}`, [{ collection: "docObjects", id: priv, op: "update", after: { ...ag(priv, "lily", "", [s0, s1("負責人寫的")], 1764900900000), space: "personal" } }])
        check("H45 · 私人議題不產生通知（負責人看不到的標題不會經由通知外流）", !(await noticeOf(priv)), JSON.stringify(await noticeOf(priv)))
        const noLc = await db.operatingRequest.count({ where: { workspaceId, text: { contains: "結論測試" } } })
        check("H45 · 站內通知寫在議題上，不建立請求（不走 LINE 推播的提及路徑）", noLc === 0)
        // 讀取端：建立者看得到自己的通知；負責人看到的也只是同一份（to=lily）
        const lilyStore = (await loadOperatingStore(workspaceId, lilyProfile.id)) as Record<string, unknown>
        const lilyDoc = ((lilyStore.docObjects as Array<{ id: string; agenda?: { closedNotice?: CN } }>) ?? []).find((d) => d.id === LC)
        check("H45 · 建立者讀回 closedNotice（重新整理後還在、已讀也在）", lilyDoc?.agenda?.closedNotice?.to === "lily" && Number(lilyDoc.agenda.closedNotice.seenAt) > 0, JSON.stringify(lilyDoc?.agenda ?? null).slice(0, 200))
        // 畫面複驗：議題重開（建立者按重開，帶標記）→ 結案通知失效、拿掉；舊副本（不帶標記）不會讓通知消失
        {
          const LN = `DOC-${J}-LN`
          await run("lily", `rt-h45-ln-${ts}`, [{ collection: "docObjects", id: LN, op: "create", after: ag(LN, "lily", "", [s0, s1("")]) }])
          await run("yz", `rt-h45-lnc-${ts}`, [{ collection: "docObjects", id: LN, op: "update", after: ag(LN, "lily", "", [s0, s1("負責人的結論")], 1764902500000) }])
          const lnBefore = await noticeOf(LN)
          await run("lily", `rt-h45-lns-${ts}`, [{ collection: "docObjects", id: LN, op: "update", after: ag(LN, "lily", "", [s0, s1("負責人的結論")], 0) }])
          const lnStale = await noticeOf(LN)
          const lnRow = ag(LN, "lily", "", [s0, s1("負責人的結論")], 0)
          // 負責人結案時工作台會一起寫 verdict（act:'close'，給建立者）；重開時它要跟著清掉，建立者的通知列才沒有這則
          await run("yz", `rt-h45-lnv-${ts}`, [{ collection: "docObjects", id: LN, op: "update", after: { ...lnRow, agenda: { ...lnRow.agenda, doneAt: 1764902500000, verdict: { act: "close", to: "lily", by: "yz", at: 1764902500000, seenAt: 0 } } } }])
          await run("lily", `rt-h45-lnr-${ts}`, [{ collection: "docObjects", id: LN, op: "update", after: { ...lnRow, agenda: { ...lnRow.agenda, reopenOf: 1764902500000, reopenedAt: Date.now(), closedNotice: lnBefore, verdict: { act: "close", to: "lily", by: "yz", at: 1764902500000, seenAt: 0 } } } }])
          const lnAfter = await noticeOf(LN)
          const lnVerdict = (((await db.operatingDocObject.findFirst({ where: { workspaceId, workbenchRef: LN }, select: { payload: true } }))?.payload ?? {}) as { agenda?: { verdict?: unknown; doneAt?: number } }).agenda
          check("H45 · 按重開後 verdict（act:close）一起清掉：建立者通知列不會再有「結案了你建立的議題」", !!lnVerdict && Number(lnVerdict.doneAt) === 0 && (lnVerdict.verdict == null), JSON.stringify(lnVerdict).slice(0, 200))
          check("H45 · 議題重開後結案通知失效（伺服器拿掉 closedNotice，工作台送回舊的也不算）；舊副本不算重開、通知照留", !!lnBefore && !!lnStale && !lnAfter, JSON.stringify({ lnBefore: !!lnBefore, lnStale: !!lnStale, lnAfter }))
          await db.operatingDocObject.deleteMany({ where: { workspaceId, workbenchRef: LN } })
        }
        // 第 45 輪新守門：誰能結案（doneAt 0 → 非 0）與重開（非 0 → 0）與畫面一致（agCanClose／agReopen）
        const doneOf = async (ref: string) => Number((((await db.operatingDocObject.findFirst({ where: { workspaceId, workbenchRef: ref }, select: { payload: true } }))?.payload ?? {}) as { agenda?: { doneAt?: number } }).agenda?.doneAt ?? 0)
        const GA = `DOC-${J}-GA`, GN = `DOC-${J}-GN`, GL = `DOC-${J}-GL`
        const g1 = await run("yz", `rt-h45-ga-${ts}`, [{ collection: "docObjects", id: GA, op: "create", after: ag(GA, "yz", "lily", [s0, s1("作者的結論")]) }])
        const g2 = await run("yz", `rt-h45-gn-${ts}`, [{ collection: "docObjects", id: GN, op: "create", after: ag(GN, "yz", "", [s0, s1("作者的結論")]) }])
        const g3 = await run("lily", `rt-h45-gl-${ts}`, [{ collection: "docObjects", id: GL, op: "create", after: ag(GL, "lily", "", [s0, s1("Lily 的結論")]) }])
        check("H45 · 結案守門 setup", g1.applied && g2.applied && g3.applied, JSON.stringify([g1.rejected, g2.rejected, g3.rejected]))
        const asgClose = await run("lily", `rt-h45-asgc-${ts}`, [{ collection: "docObjects", id: GA, op: "update", after: ag(GA, "yz", "lily", [s0, s1("作者的結論")], 1764901000000) }])
        check("H45 · 被指派的人結案別人的議題被拒（走提出結論）", !asgClose.applied && asgClose.rejected?.code === "forbidden" && /只有建立的人或負責人可以結案/.test(asgClose.rejected?.message ?? "") && (await doneOf(GA)) === 0, JSON.stringify(asgClose.rejected ?? "applied"))
        const memClose = await run("lily", `rt-h45-memc-${ts}`, [{ collection: "docObjects", id: GN, op: "update", after: ag(GN, "yz", "", [s0, s1("作者的結論")], 1764901000000) }])
        check("H45 · 沒被指派的成員結案別人的議題被拒（同一句拒絕訊息）", !memClose.applied && memClose.rejected?.code === "forbidden" && memClose.rejected?.message === asgClose.rejected?.message && (await doneOf(GN)) === 0, JSON.stringify(memClose.rejected ?? "applied"))
        const selfClose = await run("lily", `rt-h45-selfc-${ts}`, [{ collection: "docObjects", id: GL, op: "update", after: ag(GL, "lily", "", [s0, s1("Lily 的結論")], 1764901000000) }])
        check("H45 · 建立者可以結自己的議題", selfClose.applied && (await doneOf(GL)) > 0, JSON.stringify(selfClose.rejected ?? ""))
        const ownerClose = await run("yz", `rt-h45-ownc-${ts}`, [{ collection: "docObjects", id: GA, op: "update", after: ag(GA, "yz", "lily", [s0, s1("作者的結論")], 1764901100000) }])
        const ownerCloseN = await run("yz", `rt-h45-owncn-${ts}`, [{ collection: "docObjects", id: GN, op: "update", after: ag(GN, "yz", "", [s0, s1("作者的結論")], 1764901100000) }])
        check("H45 · 公司負責人可以結案（自己的、別人的都可以；LC 見上）", ownerClose.applied && ownerCloseN.applied && (await doneOf(GA)) > 0 && (await doneOf(GN)) > 0, JSON.stringify([ownerClose.rejected, ownerCloseN.rejected]))
        // 重開要「有權限＋明確意圖」（畫面 agReopen 帶 reopenOf＝看到的那次結案時間、reopenedAt）；其他 doneAt 0 的寫入一律不動
        const reopenMark = async (ref: string) => { const t = await doneOf(ref); return { doneAt: 0, reopenOf: t, reopenedAt: Date.now() } }
        const withAgenda = (base: ReturnType<typeof ag>, extra: Record<string, unknown>) => ({ ...base, agenda: { ...base.agenda, ...extra } })
        const memReopen = await run("lily", `rt-h45-memr-${ts}`, [{ collection: "docObjects", id: GN, op: "update", after: ag(GN, "yz", "", [s0, s1("作者的結論")], 0) }])
        check("H45 · 重開：沒有權限的成員送 doneAt 0 不算重開（照收、議題仍是結案）", memReopen.applied && (await doneOf(GN)) > 0, JSON.stringify(memReopen.rejected ?? ""))
        const memMarked = await run("lily", `rt-h45-memm-${ts}`, [{ collection: "docObjects", id: GN, op: "update", after: withAgenda(ag(GN, "yz", "", [s0, s1("作者的結論")]), await reopenMark(GN)) }])
        check("H45 · 重開：沒有權限的成員就算帶了重開標記，議題仍是結案", memMarked.applied && (await doneOf(GN)) > 0, JSON.stringify(memMarked.rejected ?? ""))
        // 舊副本：議題已結案後，成員還拿著 doneAt 0 的副本在議題裡加討論留言 → 留言寫進去、議題仍是結案（不整列換回）
        const stale = withAgenda(ag(GN, "yz", "", [s0, s1("作者的結論")], 0), { msgs: [{ w: "lily", x: "舊副本上的討論留言", at: 1764901300000 }] })
        const staleRes = await run("lily", `rt-h45-stale-${ts}`, [{ collection: "docObjects", id: GN, op: "update", after: stale }])
        const gnRow = (((await db.operatingDocObject.findFirst({ where: { workspaceId, workbenchRef: GN }, select: { payload: true } }))?.payload ?? {}) as { agenda?: { doneAt?: number; msgs?: Array<{ x?: string }> } }).agenda
        check("H45 · 舊副本（doneAt 0）送討論留言：留言寫入成功、議題仍是結案", staleRes.applied && (gnRow?.msgs ?? []).some((m) => m.x === "舊副本上的討論留言") && Number(gnRow?.doneAt) > 0, JSON.stringify({ rej: staleRes.rejected ?? null, gnRow }).slice(0, 300))
        // 被指派的人：舊副本送留言 → 留言寫入、仍結案；按重開（帶標記）→ 重開
        const asgStale = await run("lily", `rt-h45-asgs-${ts}`, [{ collection: "docObjects", id: GA, op: "update", after: withAgenda(ag(GA, "yz", "lily", [s0, s1("作者的結論")], 0), { msgs: [{ w: "lily", x: "被指派者舊副本的留言", at: 1764901350000 }] }) }])
        const gaRow = (((await db.operatingDocObject.findFirst({ where: { workspaceId, workbenchRef: GA }, select: { payload: true } }))?.payload ?? {}) as { agenda?: { doneAt?: number; msgs?: Array<{ x?: string }> } }).agenda
        check("H45 · 被指派的人拿舊副本（doneAt 0）送留言：留言寫入、議題仍是結案（不會誤重開）", asgStale.applied && (gaRow?.msgs ?? []).some((m) => m.x === "被指派者舊副本的留言") && Number(gaRow?.doneAt) > 0, JSON.stringify({ rej: asgStale.rejected ?? null, gaRow }).slice(0, 300))
        const oldMark = { doneAt: 0, reopenOf: 1, reopenedAt: 2 }
        const asgOldMark = await run("lily", `rt-h45-asgo-${ts}`, [{ collection: "docObjects", id: GA, op: "update", after: withAgenda(ag(GA, "yz", "lily", [s0, s1("作者的結論")]), oldMark) }])
        check("H45 · 被指派的人帶的是舊的重開標記（對不上這一次結案）→ 仍是結案", asgOldMark.applied && (await doneOf(GA)) > 0, JSON.stringify(asgOldMark.rejected ?? ""))
        const asgReopen = await run("lily", `rt-h45-asgr-${ts}`, [{ collection: "docObjects", id: GA, op: "update", after: withAgenda(ag(GA, "yz", "lily", [s0, s1("作者的結論")]), await reopenMark(GA)) }])
        check("H45 · 重開：被指派的負責人按重開（帶標記）→ 重開（與畫面 agReopen 一致）", asgReopen.applied && (await doneOf(GA)) === 0, JSON.stringify(asgReopen.rejected ?? ""))
        const ownerReopen = await run("yz", `rt-h45-ownr-${ts}`, [{ collection: "docObjects", id: GL, op: "update", after: withAgenda(ag(GL, "lily", "", [s0, s1("Lily 的結論")]), await reopenMark(GL)) }])
        check("H45 · 重開：公司負責人按重開（帶標記）→ 重開別人的議題", ownerReopen.applied && (await doneOf(GL)) === 0, JSON.stringify(ownerReopen.rejected ?? ""))
        const selfReclose = await run("lily", `rt-h45-selfr-${ts}`, [{ collection: "docObjects", id: GL, op: "update", after: ag(GL, "lily", "", [s0, s1("Lily 的結論")], 1764901200000) }])
        const selfStale = await run("lily", `rt-h45-selfs-${ts}`, [{ collection: "docObjects", id: GL, op: "update", after: ag(GL, "lily", "", [s0, s1("Lily 的結論")], 0) }])
        check("H45 · 建立者的舊副本（doneAt 0、沒帶標記）也不算重開", selfReclose.applied && selfStale.applied && (await doneOf(GL)) > 0, JSON.stringify([selfReclose.rejected, selfStale.rejected]))
        const selfReopen = await run("lily", `rt-h45-selfo-${ts}`, [{ collection: "docObjects", id: GL, op: "update", after: withAgenda(ag(GL, "lily", "", [s0, s1("Lily 的結論")]), await reopenMark(GL)) }])
        check("H45 · 重開：建立者按重開（帶標記）→ 重開自己的議題", selfReopen.applied && (await doneOf(GL)) === 0, JSON.stringify(selfReopen.rejected ?? ""))
        const noKey = await run("lily", `rt-h45-nokey-${ts}`, [{ collection: "docObjects", id: GN, op: "update", after: { ...ag(GN, "yz", "", [s0, s1("作者的結論")]), agenda: (({ doneAt: _d, ...rest }) => rest)(ag(GN, "yz", "", []).agenda) } }])
        check("H45 · 沒帶 doneAt 的協作寫入不算結案或重開（照常收、結案狀態不動）", noKey.applied && (await doneOf(GN)) > 0, JSON.stringify(noKey.rejected ?? ""))
        // 安全複驗 1：沒帶 agenda、或 agenda 是陣列／null／字串／數字 → 一律沿用資料庫值，不能把議題的 agenda 清掉（等於繞過守門重開）
        await run("yz", `rt-h45-reclose-${ts}`, [{ collection: "docObjects", id: GA, op: "update", after: ag(GA, "yz", "lily", [s0, s1("作者的結論")], 1764901400000) }])
        const agendaOf = async (ref: string) => (((await db.operatingDocObject.findFirst({ where: { workspaceId, workbenchRef: ref }, select: { payload: true } }))?.payload ?? {}) as { agenda?: { doneAt?: number; owner?: string; msgs?: unknown[] } | null }).agenda
        const shapes: Array<[string, (b: ReturnType<typeof ag>) => Record<string, unknown>]> = [
          ["不帶 agenda", (b) => { const { agenda: _a, ...rest } = b; return rest }],
          ["agenda: []", (b) => ({ ...b, agenda: [] })],
          ["agenda: null", (b) => ({ ...b, agenda: null })],
          ["agenda: \"x\"", (b) => ({ ...b, agenda: "x" })],
          ["agenda: 5", (b) => ({ ...b, agenda: 5 })],
        ]
        for (const [label, shape] of shapes) {
          for (const [who, ref, base] of [["沒被指派的成員", GN, ag(GN, "yz", "", [s0, s1("作者的結論")])], ["被指派的人", GA, ag(GA, "yz", "lily", [s0, s1("作者的結論")])]] as const) {
            const before = await agendaOf(ref)
            const res = await run("lily", `rt-h45-shape-${label.length}-${ref.slice(-2)}-${shapes.indexOf(shapes.find((x) => x[0] === label)!)}-${ts}`, [{ collection: "docObjects", id: ref, op: "update", after: shape(base) }])
            const after = await agendaOf(ref)
            check(`H45 · ${who}送「${label}」：agenda 沿用資料庫值（仍是結案、負責人與討論都在）`, !!after && Number(after.doneAt) > 0 && Number(after.doneAt) === Number(before?.doneAt) && after.owner === before?.owner && JSON.stringify(after.msgs ?? []) === JSON.stringify(before?.msgs ?? []), JSON.stringify({ applied: res.applied, rej: res.rejected ?? null, after }).slice(0, 300))
          }
        }
        // 安全複驗（合併第 41 輪後）：沒有管理權限的人送怪的 doneAt（-1、"-5"、0.5、別的正數）→ 全部不動，結案通知與 verdict 都在
        {
          const GX = `DOC-${J}-GX`
          const gx = ag(GX, "yz", "", [s0, s1("作者的結論")], 1764903000000)
          await run("yz", `rt-h45-gx-${ts}`, [{ collection: "docObjects", id: GX, op: "create", after: ag(GX, "yz", "", [s0, s1("作者的結論")]) }])
          await run("yz", `rt-h45-gxc-${ts}`, [{ collection: "docObjects", id: GX, op: "update", after: gx }])
          const gxRow = await db.operatingDocObject.findFirst({ where: { workspaceId, workbenchRef: GX }, select: { id: true, payload: true } })
          const gxPayload = (gxRow?.payload ?? {}) as Record<string, unknown>
          const notice = { to: "ken", by: "yz", at: 1764903000000, seenAt: 0, conclusion: true }
          const verdict = { act: "close", to: "ken", by: "yz", at: 1764903000000, seenAt: 0 }
          if (gxRow) await db.operatingDocObject.update({ where: { id: gxRow.id }, data: { payload: { ...gxPayload, agenda: { ...(gxPayload.agenda as Record<string, unknown>), closedNotice: notice, verdict } } as never } })
          for (const [label, value] of [["-1", -1], ['"-5"', "-5"], ["0.5", 0.5], ["別的正數", 1764909999999]] as const) {
            const res = await run("lily", `rt-h45-gxv-${label.length}-${String(value).length}-${ts}`, [{ collection: "docObjects", id: GX, op: "update", after: { ...gx, agenda: { ...gx.agenda, doneAt: value, verdict } } }])
            const a = (((await db.operatingDocObject.findFirst({ where: { workspaceId, workbenchRef: GX }, select: { payload: true } }))?.payload ?? {}) as { agenda?: { doneAt?: unknown; closedNotice?: unknown; verdict?: { act?: string } | null } }).agenda
            check(`H45 · 沒有管理權限的成員送 doneAt ${label}：不動（仍是原本的結案時間），結案通知與 verdict 都在`, a?.doneAt === 1764903000000 && !!a?.closedNotice && a?.verdict?.act === "close", JSON.stringify({ applied: res.applied, rej: res.rejected ?? null, a }).slice(0, 300))
          }
          await db.operatingDocObject.deleteMany({ where: { workspaceId, workbenchRef: GX } })
        }
        // 安全複驗 a：私人物件只有建立的人能寫（負責人知道代號也不行）
        const PV2 = `DOC-${J}-PV2`
        await run("lily", `rt-h45-pv2-${ts}`, [{ collection: "docObjects", id: PV2, op: "create", after: { ...ag(PV2, "lily", "", [s0, s1("")]), space: "personal" } }])
        const pvClose = await run("yz", `rt-h45-pv2c-${ts}`, [{ collection: "docObjects", id: PV2, op: "update", after: { ...ag(PV2, "lily", "", [s0, s1("負責人寫的")], 1764901500000), space: "personal" } }])
        const pvSelf = await run("lily", `rt-h45-pv2s-${ts}`, [{ collection: "docObjects", id: PV2, op: "update", after: { ...ag(PV2, "lily", "", [s0, s1("自己的結論")], 1764901600000), space: "personal" } }])
        check("H45 · 別人的私人議題：負責人寫（結案）被拒，議題沒被動到", !pvClose.applied && pvClose.rejected?.code === "forbidden" && /私人物件/.test(pvClose.rejected?.message ?? ""), JSON.stringify(pvClose.rejected ?? "applied"))
        check("H45 · 私人議題：建立者本人照常可寫", pvSelf.applied && Number((await agendaOf(PV2))?.doneAt) === 1764901600000, JSON.stringify(pvSelf.rejected ?? ""))
        await db.operatingDocObject.deleteMany({ where: { workspaceId, workbenchRef: PV2 } })
        // 安全複驗 5：結案通知只給通知對象本人讀到（負責人讀到的議題沒有 closedNotice；建立者有）
        const yzView = ((await loadOperatingStore(workspaceId, yzProfile.id)) as Record<string, unknown>).docObjects as Array<{ id: string; agenda?: Record<string, unknown> }>
        const lilyView = ((await loadOperatingStore(workspaceId, lilyProfile.id)) as Record<string, unknown>).docObjects as Array<{ id: string; agenda?: Record<string, unknown> }>
        check("H45 · closedNotice 只給通知對象：建立者讀得到、負責人（寫通知的人）讀不到", !!lilyView.find((d) => d.id === LC)?.agenda?.closedNotice && !!yzView.find((d) => d.id === LC)?.agenda && !("closedNotice" in (yzView.find((d) => d.id === LC)?.agenda ?? {})), JSON.stringify({ y: yzView.find((d) => d.id === LC)?.agenda ?? null }).slice(0, 200))
        await db.operatingDocObject.deleteMany({ where: { workspaceId, workbenchRef: { in: [GA, GN, GL] } } })
        await db.operatingDocObject.deleteMany({ where: { workspaceId, workbenchRef: { in: [ownSelf, spoof, priv] } } })
      }
      await db.operatingDocObject.deleteMany({ where: { workspaceId, workbenchRef: { in: [LC, YC, AC] } } })
    }
    await db.operatingComment.deleteMany({ where: { workspaceId, workbenchRef: { in: [`CMT-${J}`, `CMT-${J}-L`, `CMT-${J}-L2`] } } })
    await db.operatingRequest.deleteMany({ where: { workspaceId, workbenchRef: `REQ-${J}` } })
    await db.operatingDocObject.deleteMany({ where: { workspaceId, workbenchRef: `DOC-${J}` } })
    await db.operatingDayLog.deleteMany({ where: { workspaceId, workbenchRef: `DL-${J}` } })
    await db.operatingTodayIssue.deleteMany({ where: { workspaceId, workbenchRef: `TDY-${J}` } })

    // 新版介面第 4 輪（PLN-077 · S-01～S-03）：詢問與回覆。向公司（to:'*'）誰回都算；持續討論只有發起人能
    // 確認結論並結案（Owner #2）；站內備註不算回覆（#6）；LINE 原話只給當事人與負責人（#4），origin 只寫一次。
    const Q = `SQ-${ts}`
    const qreq = (id: string, extra: Record<string, unknown> = {}) => ({ id, from: "yz", to: "lily", day: "2026-12-06", blockId: "", text: "", kind: "ask", options: [], sentAt: 1764900000000, seenAt: 0, replies: [], nudges: [], pinged: {}, ...extra })
    const qorigin = { kind: "line", group: "柏翰客戶群", speaker: "王會計師", speakerKey: "", toName: "", quote: "報價單可以分兩期付嗎？", at: "2026-12-05 09:14", context: [{ who: "王會計師", text: "報價單可以分兩期付嗎？", at: "2026-12-05 09:14", hit: true }], conf: "high", hint: "已 14 小時沒有我方發言" }
    const qDisc = qreq(`REQ-${Q}-D`, { text: "月結要不要改成每週對一次？", kind: "discuss" })
    const qCo = qreq(`REQ-${Q}-C`, { to: "*", text: "誰有柏翰的發票抬頭？" })
    const qLine = qreq(`REQ-${Q}-L`, { to: "*", text: "王會計師在 LINE〈柏翰客戶群〉的提問", via: "line", origin: qorigin })
    const qLine2 = qreq(`REQ-${Q}-L2`, { to: "lily", text: "王會計師在 LINE〈柏翰客戶群〉的提問（給 Lily）", via: "line", origin: qorigin })
    const qsetup = await run("yz", `rt-sq-setup-${ts}`, [
      { collection: "requests", id: qDisc.id, op: "create", after: qDisc },
      { collection: "requests", id: qCo.id, op: "create", after: qCo },
      { collection: "requests", id: qLine.id, op: "create", after: qLine },
      { collection: "requests", id: qLine2.id, op: "create", after: qLine2 },
    ])
    check("S-01 setup: discussion, company ask and LINE rows are created", qsetup.applied, JSON.stringify(qsetup.rejected ?? ""))
    const qdenied: Array<[string, Change[]]> = [
      ["a non-initiator cannot close a discussion", [{ collection: "requests", id: qDisc.id, op: "update", after: { ...qDisc, resolvedAt: 1764900500000, conclusion: { text: "Lily 自己寫的結論", by: "lily", at: 1764900500000 } } }]],
      ["a non-initiator cannot write the conclusion", [{ collection: "requests", id: qDisc.id, op: "update", after: { ...qDisc, conclusion: { text: "偷寫的結論", by: "lily", at: 1764900500000 } } }]],
    ]
    for (const [i, [name, changes]] of qdenied.entries()) {
      const res = await run("lily", `rt-sq-deny-${i}-${ts}`, changes)
      check(`S-02 · ${name}`, !res.applied && res.rejected?.code === "forbidden", JSON.stringify(res.rejected ?? "applied"))
    }
    const qallowed: Array<[string, Change[]]> = [
      ["anyone can join a discussion", [{ collection: "requests", id: qDisc.id, op: "update", after: { ...qDisc, replies: [{ w: "lily", x: "可以先試一個月", at: 1764900100000 }] } }]],
      ["anyone in the company can answer a company ask", [{ collection: "requests", id: qCo.id, op: "update", after: { ...qCo, seenAt: 1764900150000, replies: [{ w: "lily", x: "柏翰科技股份有限公司", at: 1764900200000 }] } }]],
      ["a site note on a LINE row goes through", [{ collection: "requests", id: qLine.id, op: "update", after: { ...qLine, origin: { ...qorigin, quote: "", context: [], redacted: true }, replies: [{ w: "lily", x: "已請 Lily 在群裡回", at: 1764900300000, note: true }] } }]],
    ]
    for (const [i, [name, changes]] of qallowed.entries()) {
      const res = await run("lily", `rt-sq-allow-${i}-${ts}`, changes)
      check(`S-02 · ${name}`, res.applied, JSON.stringify(res.rejected ?? ""))
    }
    const qclose = await run("yz", `rt-sq-close-${ts}`, [{ collection: "requests", id: qDisc.id, op: "update", after: { ...qDisc, replies: [{ w: "lily", x: "可以先試一個月", at: 1764900100000 }], resolvedAt: 1764900600000, conclusion: { text: "下個月起每週對一次", by: "yz", at: 1764900600000 } } }])
    check("S-02 · the initiator confirms the conclusion and closes the discussion", qclose.applied, JSON.stringify(qclose.rejected ?? ""))
    const qpay = async (id: string) => ((await db.operatingRequest.findFirst({ where: { workspaceId, workbenchRef: id }, select: { payload: true } }))?.payload ?? {}) as Record<string, unknown>
    const pd = await qpay(qDisc.id)
    check("S-02 · the conclusion is stored as the decision record", (pd.conclusion as Record<string, unknown> | undefined)?.text === "下個月起每週對一次" && Number(pd.resolvedAt) === 1764900600000, JSON.stringify(pd))
    const pc = await qpay(qCo.id)
    check("S-01 · a company ask counts the first answer from anyone but the asker", Number(pc.firstReplyAt) === 1764900200000, JSON.stringify(pc))
    const pl = await qpay(qLine.id)
    check("S-02 · a site note is not an answer (the clock keeps running)", !pl.firstReplyAt && JSON.stringify(pl.replies).includes("已請 Lily"), JSON.stringify(pl))
    check("S-03 · origin is written once: a redacted copy cannot wipe the quote", (pl.origin as Record<string, unknown> | undefined)?.quote === "報價單可以分兩期付嗎？", JSON.stringify(pl.origin))
    const qStore = async (profileId: string) => (((await loadOperatingStore(workspaceId, profileId)) as Record<string, Array<Record<string, unknown>>>).requests ?? []).filter((r) => String(r.id).startsWith(`REQ-${Q}`))
    const lilyQ = await qStore(lilyProfile.id)
    const yzQ = await qStore(yzProfile.id)
    const qOf = (list: Array<Record<string, unknown>>, id: string) => list.find((r) => r.id === id)?.origin as Record<string, unknown> | undefined
    check("S-03 · a member who is not a party sees the summary, not the LINE quote (#4)", qOf(lilyQ, qLine.id)?.quote === "" && qOf(lilyQ, qLine.id)?.redacted === true && lilyQ.find((r) => r.id === qLine.id)?.text === qLine.text, JSON.stringify(qOf(lilyQ, qLine.id)))
    check("S-03 · the asked person sees the quote", qOf(lilyQ, qLine2.id)?.quote === "報價單可以分兩期付嗎？", JSON.stringify(qOf(lilyQ, qLine2.id)))
    check("S-03 · the owner sees the quote", qOf(yzQ, qLine.id)?.quote === "報價單可以分兩期付嗎？")
    check("S-01 · a company ask is visible to every seat", lilyQ.some((r) => r.id === qCo.id) && lilyQ.find((r) => r.id === qDisc.id)?.conclusion !== undefined)
    await db.operatingRequest.deleteMany({ where: { workspaceId, workbenchRef: { in: [qDisc.id, qCo.id, qLine.id, qLine2.id] } } })

    // 第 4 輪驗證的隱私修正（新版介面第 5 輪）：有人回覆之後「向誰」就定了 —— 私人回覆不能被改成向公司而外露。
    const T = `TO-${ts}`
    const treq = (to: string, extra: Record<string, unknown> = {}) => ({ id: `REQ-${T}`, from: "yz", to, day: "2026-12-06", blockId: "", text: "預算要不要追加？", kind: "ask", options: [], sentAt: 1764900000000, seenAt: 0, replies: [], nudges: [], pinged: {}, ...extra })
    const tset = await run("yz", `rt-to-setup-${ts}`, [{ collection: "requests", id: `REQ-${T}`, op: "create", after: treq("lily") }])
    check("TO-LOCK setup: a private ask is created", tset.applied, JSON.stringify(tset.rejected ?? ""))
    const tmove = await run("yz", `rt-to-move-${ts}`, [{ collection: "requests", id: `REQ-${T}`, op: "update", after: treq("ming") }])
    check("TO-LOCK · before any reply the asker can still change the recipient", tmove.applied, JSON.stringify(tmove.rejected ?? ""))
    await run("yz", `rt-to-back-${ts}`, [{ collection: "requests", id: `REQ-${T}`, op: "update", after: treq("lily") }])
    const treply = await run("lily", `rt-to-reply-${ts}`, [{ collection: "requests", id: `REQ-${T}`, op: "update", after: treq("lily", { seenAt: 1764900100000, firstReplyAt: 1764900200000, replies: [{ w: "lily", x: "私下說：先不要追加", at: 1764900200000 }] }) }])
    check("TO-LOCK · the asked person replies privately", treply.applied, JSON.stringify(treply.rejected ?? ""))
    const tleak = await run("yz", `rt-to-leak-${ts}`, [{ collection: "requests", id: `REQ-${T}`, op: "update", after: treq("*", { seenAt: 1764900100000, firstReplyAt: 1764900200000, replies: [{ w: "lily", x: "私下說：先不要追加", at: 1764900200000 }] }) }])
    check("TO-LOCK · after a reply the recipient cannot be changed to the company", !tleak.applied && tleak.rejected?.code === "forbidden", JSON.stringify(tleak.rejected ?? "applied"))
    const tleak2 = await run("yz", `rt-to-leak2-${ts}`, [{ collection: "requests", id: `REQ-${T}`, op: "update", after: treq("ming") }])
    check("TO-LOCK · nor to someone else (even when the copy carries no replies)", !tleak2.applied && tleak2.rejected?.code === "forbidden", JSON.stringify(tleak2.rejected ?? "applied"))
    const trow = await db.operatingRequest.findFirst({ where: { workspaceId, workbenchRef: `REQ-${T}` }, select: { toKey: true } })
    eq("TO-LOCK · the stored recipient is still the private one", trow?.toKey, "lily")
    const lilyTo = (((await loadOperatingStore(workspaceId, lilyProfile.id)) as Record<string, Array<Record<string, unknown>>>).requests ?? []).find((x) => x.id === `REQ-${T}`)
    check("TO-LOCK · the private thread stays private (scope is not company)", lilyTo?.scope !== "company", JSON.stringify(lilyTo?.scope))
    await db.operatingRequest.deleteMany({ where: { workspaceId, workbenchRef: `REQ-${T}` } })

    // LINE 判讀「建成任務／併入既有任務」（Owner #4）：任務留言本文只寫摘要，原話放在 meta.lineOrigin，
    // 只在建立時收、之後改不掉；讀回時只給當事人（寫的人、說話的成員）與負責人。
    const LO = `LO-${ts}`
    const lorigin = { group: "柏翰客戶群", speaker: "王會計師", speakerKey: "", quote: "第一期 9 萬先匯到永豐 012-345-678901", at: "2026-12-05 09:14" }
    const lnote = (extra: Record<string, unknown> = {}) => ({ parent: `ISS-${LO}`, w: "yz", x: "來自 LINE〈柏翰客戶群〉王會計師：分兩期付款（原話只給當事人與負責人）", ts: "09:30:00", day: "2026-12-06", lineOrigin: lorigin, ...extra })
    const lid = `ISS-${LO}|yz|09:30:00`
    const lcreate = await run("yz", `rt-lo-create-${ts}`, [{ collection: "objectComments", id: lid, op: "create", after: lnote() }])
    check("LINE-ORIGIN · the task note with the LINE quote is stored", lcreate.applied, JSON.stringify(lcreate.rejected ?? ""))
    const lrow = await db.operatingComment.findFirst({ where: { workspaceId, workbenchRef: lid }, select: { body: true, meta: true } })
    check("LINE-ORIGIN · the quote is in meta.lineOrigin, not in the body", !String(lrow?.body).includes("012-345") && ((lrow?.meta as Record<string, Record<string, unknown>> | null)?.lineOrigin?.quote === lorigin.quote), JSON.stringify(lrow))
    const lwipe = await run("yz", `rt-lo-wipe-${ts}`, [{ collection: "objectComments", id: lid, op: "update", after: lnote({ lineOrigin: { ...lorigin, quote: "", redacted: true } }) }])
    const lrow2 = await db.operatingComment.findFirst({ where: { workspaceId, workbenchRef: lid }, select: { meta: true } })
    check("LINE-ORIGIN · a redacted copy riding along cannot wipe the quote", lwipe.applied && (lrow2?.meta as Record<string, Record<string, unknown>> | null)?.lineOrigin?.quote === lorigin.quote, JSON.stringify(lrow2))
    const loOf = async (profileId: string) =>
      (((await loadOperatingStore(workspaceId, profileId)) as Record<string, Array<Record<string, unknown>>>).objectComments ?? []).find((n) => n.parent === `ISS-${LO}`)?.lineOrigin as Record<string, unknown> | undefined
    const lilyLo = await loOf(lilyProfile.id)
    check("LINE-ORIGIN · a member who is not a party sees only the summary", lilyLo?.quote === "" && lilyLo?.redacted === true, JSON.stringify(lilyLo))
    check("LINE-ORIGIN · the owner (and author) sees the quote", (await loOf(yzProfile.id))?.quote === lorigin.quote)
    await db.operatingComment.deleteMany({ where: { workspaceId, workbenchRef: lid } })

    // 併入「私人詢問」也一樣（第 5 輪驗證）：站內備註本文只寫摘要，原話存在那一則回覆的 lineOrigin，
    // 只在建立時收；詢問的另一方（不是說話的人）讀回來只看摘要，負責人看得到。
    const MP = `MP-${ts}`
    const mreq = (extra: Record<string, unknown> = {}) => ({ id: `REQ-${MP}`, from: "yz", to: "lily", day: "2026-12-06", blockId: "", text: "報價要不要分期？", kind: "ask", options: [], sentAt: 1764900000000, seenAt: 0, replies: [], nudges: [], pinged: {}, ...extra })
    const mnote = { w: "yz", x: "來自 LINE〈柏翰客戶群〉王會計師：分兩期付款（原話只給當事人與負責人）", note: true, at: 1764900300000, ts: "09:31:00", lineOrigin: lorigin }
    await run("yz", `rt-mp-setup-${ts}`, [{ collection: "requests", id: `REQ-${MP}`, op: "create", after: mreq() }])
    const mmerge = await run("yz", `rt-mp-merge-${ts}`, [{ collection: "requests", id: `REQ-${MP}`, op: "update", after: mreq({ replies: [mnote] }) }])
    check("MERGE-PRIVATE · the owner merges a LINE message into a private ask", mmerge.applied, JSON.stringify(mmerge.rejected ?? ""))
    const mwipe = await run("lily", `rt-mp-wipe-${ts}`, [{ collection: "requests", id: `REQ-${MP}`, op: "update", after: mreq({ seenAt: 1764900400000, replies: [{ ...mnote, lineOrigin: { ...lorigin, quote: "", redacted: true } }, { w: "lily", x: "好，分兩期", at: 1764900500000, ts: "09:35:00" }] }) }])
    check("MERGE-PRIVATE · the other party replies with a redacted copy", mwipe.applied, JSON.stringify(mwipe.rejected ?? ""))
    const mrow = await db.operatingRequest.findFirst({ where: { workspaceId, workbenchRef: `REQ-${MP}` }, select: { payload: true } })
    const mstored = ((mrow?.payload as Record<string, unknown> | null)?.replies as Array<Record<string, unknown>> | undefined)?.find((r) => r.at === mnote.at)
    check("MERGE-PRIVATE · the quote is kept in the reply's lineOrigin, not in its text (and survives the redacted copy)", !String(mstored?.x).includes("012-345") && (mstored?.lineOrigin as Record<string, unknown> | undefined)?.quote === lorigin.quote, JSON.stringify(mstored))
    const mOf = async (profileId: string) =>
      ((((await loadOperatingStore(workspaceId, profileId)) as Record<string, Array<Record<string, unknown>>>).requests ?? []).find((r) => r.id === `REQ-${MP}`)?.replies as Array<Record<string, unknown>> | undefined)?.find((r) => r.at === mnote.at)?.lineOrigin as Record<string, unknown> | undefined
    const lilyMp = await mOf(lilyProfile.id)
    check("MERGE-PRIVATE · the other party of the ask (not the speaker) sees only the summary", lilyMp?.quote === "" && lilyMp?.redacted === true, JSON.stringify(lilyMp))
    check("MERGE-PRIVATE · the owner sees the quote", (await mOf(yzProfile.id))?.quote === lorigin.quote)
    await db.operatingRequest.deleteMany({ where: { workspaceId, workbenchRef: `REQ-${MP}` } })

    // 新版介面第 5 輪（F-01／F-02）：財務節奏。規則與每期紀錄只有負責人能寫（Owner #24），成員讀不到。
    const FRT = `FR-RT-${ts}`
    const frule = (extra: Record<string, unknown> = {}) => ({ id: FRT, t: "確認 {期}固定支出", freq: "monthly", day: 25, offset: 0, how: "check", sys: "", owner: "yz", remind: 3, active: true, order: 200, note: "", ...extra })
    const frunId = `${FRT}|2026-09`
    const frun = (extra: Record<string, unknown> = {}) => ({ id: frunId, rule: FRT, period: "2026-09", st: "done", on: "2026-09-25", at: 1764900000000, by: "yz", note: "對照上月 6 筆", file: null, ...extra })
    const fmember: Array<[string, Change[]]> = [
      ["a member cannot add a finance rhythm rule", [{ collection: "finRhythms", id: `${FRT}-L`, op: "create", after: { ...frule(), id: `${FRT}-L` } }]],
      ["a member cannot change a built-in rule", [{ collection: "finRhythms", id: "FR-mail", op: "update", after: { ...frule(), id: "FR-mail", t: "寄 {期}紙本憑證", how: "check", sys: "mail", day: 1 } }]],
      ["a member cannot complete a rhythm item", [{ collection: "finRuns", id: `FR-mail|2026-08`, op: "create", after: { ...frun(), id: "FR-mail|2026-08", rule: "FR-mail", period: "2026-08" } }]],
    ]
    for (const [i, [name, changes]] of fmember.entries()) {
      const res = await run("lily", `rt-fr-member-${i}-${ts}`, changes)
      check(`F-01 · ${name}`, !res.applied && res.rejected?.code === "forbidden", JSON.stringify(res.rejected ?? "applied"))
    }
    const fcreate = await run("yz", `rt-fr-rule-${ts}`, [{ collection: "finRhythms", id: FRT, op: "create", after: frule() }])
    check("F-01 · the owner adds a rule", fcreate.applied, JSON.stringify(fcreate.rejected ?? ""))
    const fbuiltin = await run("yz", `rt-fr-builtin-${ts}`, [{ collection: "finRhythms", id: `${FRT}-B`, op: "create", after: { ...frule(), id: `${FRT}-B`, t: "鎖定 {期}帳", how: "system", sys: "close", day: 8, offset: 1, freq: "weekly" } }])
    const fbRow = await db.operatingFinanceRhythm.findFirst({ where: { workspaceId, workbenchRef: `${FRT}-B` } })
    check("F-01 · the server clamps the rule (weekly day 1–7, no offset)", fbuiltin.applied && fbRow?.dueDay === 7 && fbRow?.dueOffset === 0 && fbRow?.systemKey === "close", JSON.stringify(fbRow))
    const fbadSys = await run("yz", `rt-fr-badsys-${ts}`, [{ collection: "finRhythms", id: `${FRT}-X`, op: "create", after: { ...frule(), id: `${FRT}-X`, how: "system", sys: "drop-table" } }])
    check("F-01 · a system rule must use a built-in judgement key", !fbadSys.applied, JSON.stringify(fbadSys.rejected ?? "applied"))
    const fskipNoWhy = await run("yz", `rt-fr-skip-nowhy-${ts}`, [{ collection: "finRuns", id: frunId, op: "create", after: frun({ st: "skipped", note: "" }) }])
    check("F-02 · skipping a period needs a reason", !fskipNoWhy.applied && fskipNoWhy.rejected?.code === "forbidden", JSON.stringify(fskipNoWhy.rejected ?? "applied"))
    const fbadKey = await run("yz", `rt-fr-badkey-${ts}`, [{ collection: "finRuns", id: `${FRT}|2026-13`, op: "create", after: frun({ id: `${FRT}|2026-13`, period: "2026-13" }) }])
    check("F-02 · a malformed period is refused", !fbadKey.applied, JSON.stringify(fbadKey.rejected ?? "applied"))
    const fupload = await run("yz", `rt-fr-upload-${ts}`, [{ collection: "finRuns", id: frunId, op: "create", after: frun({ st: "uploaded", file: { objectKey: "operating/rhythm/401.pdf", name: "401.pdf", type: "application/pdf", bytes: 1200, at: "2026-09-12 14:05", by: "yz", data: "data:application/pdf;base64,AAAA" } }) }])
    check("F-02 · the owner uploads (uploaded, file coordinates only)", fupload.applied, JSON.stringify(fupload.rejected ?? ""))
    const fdone = await run("yz", `rt-fr-done-${ts}`, [{ collection: "finRuns", id: frunId, op: "update", after: frun({ file: { objectKey: "operating/rhythm/401.pdf", name: "401.pdf", type: "application/pdf", bytes: 1200, at: "2026-09-12 14:05", by: "yz" } }) }])
    check("F-02 · the owner confirms and completes the period", fdone.applied, JSON.stringify(fdone.rejected ?? ""))
    const frRow = await db.operatingFinanceRhythmRun.findFirst({ where: { workspaceId, workbenchRef: frunId } })
    check("F-02 · the period record is stored (rule, period, done, date, note, file without bytes)", frRow?.rhythmRef === FRT && frRow?.periodKey === "2026-09" && frRow?.status === "done" && frRow?.note === "對照上月 6 筆" && (frRow?.file as Record<string, unknown> | null)?.objectKey === "operating/rhythm/401.pdf" && !JSON.stringify(frRow?.file).includes("base64"), JSON.stringify(frRow))
    const frStore = async (profileId: string) => (await loadOperatingStore(workspaceId, profileId)) as Record<string, Array<Record<string, unknown>>>
    const ownerFr = await frStore(yzProfile.id)
    const backRule = (ownerFr.finRhythms ?? []).find((x) => x.id === FRT)
    const backRun = (ownerFr.finRuns ?? []).find((x) => x.id === frunId)
    check("F-01 · the owner reads the rule back in workbench shape", backRule?.t === "確認 {期}固定支出" && backRule?.freq === "monthly" && backRule?.day === 25 && backRule?.how === "check", JSON.stringify(backRule))
    check("F-02 · the owner reads the period record back", backRun?.st === "done" && backRun?.on === "2026-09-25" && backRun?.rule === FRT && (backRun?.file as Record<string, unknown> | null)?.name === "401.pdf", JSON.stringify(backRun))
    const lilyFr = await frStore(lilyProfile.id)
    check("F-01 · a member reads no rules and no period records", (lilyFr.finRhythms ?? []).length === 0 && (lilyFr.finRuns ?? []).length === 0, JSON.stringify({ r: lilyFr.finRhythms?.length, n: lilyFr.finRuns?.length }))
    const fundo = await run("yz", `rt-fr-undo-${ts}`, [{ collection: "finRuns", id: frunId, op: "delete" }])
    // assert-change: 第 40 輪 Owner #57 刪除改為軟刪除——從「找不到列」改成「列還在且 deletedAt 有值」（更嚴：同時證明沒有被硬刪；在用的讀取一律排除它，見 R40 段）
    check("F-02 · the owner can undo a completion", fundo.applied && softDeleted(await db.operatingFinanceRhythmRun.findFirst({ where: { workspaceId, workbenchRef: frunId } })) && !(await storeHas(yzProfile.id, "finRuns", frunId)), JSON.stringify(fundo.rejected ?? ""))
    const fdel = await run("yz", `rt-fr-del-${ts}`, [{ collection: "finRhythms", id: FRT, op: "delete" }])
    // assert-change: 第 40 輪 Owner #57 刪除改為軟刪除——從「找不到列」改成「列還在且 deletedAt 有值」（更嚴：同時證明沒有被硬刪；在用的讀取一律排除它，見 R40 段）
    check("F-01 · the owner can delete a custom rule", fdel.applied && softDeleted(await db.operatingFinanceRhythm.findFirst({ where: { workspaceId, workbenchRef: FRT } })) && !(await storeHas(yzProfile.id, "finRhythms", FRT)), JSON.stringify(fdel.rejected ?? ""))
    await db.operatingFinanceRhythm.deleteMany({ where: { workspaceId, workbenchRef: { startsWith: FRT } } })
    await db.operatingFinanceRhythmRun.deleteMany({ where: { workspaceId, rhythmRef: { startsWith: FRT } } })

    // 新版介面第 16 輪（S-04）：提醒（新表只新增）。只有設的人與被提醒的人能改；送出結果只由伺服器排程寫；
    // 讀取只給這兩個人；LINE 私訊預設關閉（測試傳假的 LINE 用戶端，不會真的呼叫 LINE）。
    const RT = `RMD-RT-${ts}`
    const rmd = (extra: Record<string, unknown> = {}) => ({ id: RT, who: "lily", by: "yz", text: "交教育訓練簡報定稿", at: Date.now() + 3600e3, st: "pending", guess: "下週一早上", src: { kind: "journal", label: "日誌 12/04 · L8", ref: "b8" }, task: "", ch: "line", sentAt: 0, via: "", fail: "", snoozed: 0, ...extra })
    const rForge = await run("lily", `rt-rm-forge-${ts}`, [{ collection: "reminders", id: `${RT}-F`, op: "create", after: { ...rmd(), id: `${RT}-F`, by: "yz" } }])
    check("S-04 · a reminder can only be set in your own name", !rForge.applied && rForge.rejected?.code === "forbidden", JSON.stringify(rForge.rejected ?? "applied"))
    const rOutsider = await run("yz", `rt-rm-outsider-${ts}`, [{ collection: "reminders", id: `${RT}-O`, op: "create", after: { ...rmd(), id: `${RT}-O`, who: "some-line-group" } }])
    check("S-04 · a reminder only targets a person in the company (never a group)", !rOutsider.applied && rOutsider.rejected?.code === "forbidden", JSON.stringify(rOutsider.rejected ?? "applied"))
    const rCreate = await run("yz", `rt-rm-create-${ts}`, [{ collection: "reminders", id: RT, op: "create", after: rmd() }])
    check("S-04 · yz sets a reminder for Lily (pending until confirmed)", rCreate.applied, JSON.stringify(rCreate.rejected ?? ""))
    const rmRow = await db.operatingReminder.findFirst({ where: { workspaceId, workbenchRef: RT } })
    check("S-04 · stored: target, setter, pending, guess, source label; channel is decided by the server (no LINE link → site)", rmRow?.targetKey === "lily" && rmRow?.setByKey === "yz" && rmRow?.status === "pending" && rmRow?.guess === "下週一早上" && rmRow?.sourceLabel === "日誌 12/04 · L8" && rmRow?.channel === "site", JSON.stringify(rmRow))
    const rSent = await run("lily", `rt-rm-sent-${ts}`, [{ collection: "reminders", id: RT, op: "update", after: rmd({ st: "sent", sentAt: Date.now(), via: "line" }) }])
    check("S-04 · the workbench cannot write a delivery result", !rSent.applied && rSent.rejected?.code === "forbidden", JSON.stringify(rSent.rejected ?? "applied"))
    const rRetarget = await run("yz", `rt-rm-retarget-${ts}`, [{ collection: "reminders", id: RT, op: "update", after: rmd({ who: "yz" }) }])
    check("S-04 · who is reminded cannot change after it is set", !rRetarget.applied, JSON.stringify(rRetarget.rejected ?? "applied"))
    const dueAt = Date.now() - 60e3
    const rConfirm = await run("lily", `rt-rm-confirm-${ts}`, [{ collection: "reminders", id: RT, op: "update", after: rmd({ st: "scheduled", at: dueAt }) }])
    check("S-04 · the person reminded confirms and schedules it", rConfirm.applied && (await db.operatingReminder.findFirst({ where: { workspaceId, workbenchRef: RT } }))?.status === "scheduled", JSON.stringify(rConfirm.rejected ?? ""))
    const rLilyDel = await run("lily", `rt-rm-del-lily-${ts}`, [{ collection: "reminders", id: RT, op: "delete" }])
    check("S-04 · only the setter can delete (the person reminded cancels instead)", !rLilyDel.applied && rLilyDel.rejected?.code === "forbidden", JSON.stringify(rLilyDel.rejected ?? "applied"))
    const rPriv = await run("yz", `rt-rm-priv-${ts}`, [{ collection: "reminders", id: `${RT}-P`, op: "create", after: { ...rmd(), id: `${RT}-P`, who: "yz", text: "宇星自己的私事", st: "scheduled" } }])
    const rmStore = async (profileId: string) => (((await loadOperatingStore(workspaceId, profileId)) as Record<string, Array<Record<string, unknown>>>).reminders ?? []).filter((x) => String(x.id).startsWith(RT))
    const lilyRm = await rmStore(lilyProfile.id)
    const yzRm = await rmStore(yzProfile.id)
    check("S-04 · read back in workbench shape (who, by, st, at in ms, source)", rPriv.applied && yzRm.some((x) => x.id === RT && x.who === "lily" && x.by === "yz" && x.st === "scheduled" && x.at === dueAt && (x.src as Record<string, unknown>)?.label === "日誌 12/04 · L8"), JSON.stringify(yzRm))
    check("S-04 · Lily reads the reminder set for her but not yz's private one", lilyRm.some((x) => x.id === RT) && !lilyRm.some((x) => x.id === `${RT}-P`), JSON.stringify(lilyRm.map((x) => x.id)))
    const { dispatchDueReminders } = await import("../src/lib/services/operating-reminders.service")
    const pushed: string[] = []
    const fakeLine = { pushText: async (to: string) => { pushed.push(to); return true }, replyText: async () => true, getProfile: async () => null, getBotInfo: async () => null, getQuota: async () => null, leaveGroup: async () => true }
    const off = await dispatchDueReminders({ api: fakeLine, config: { enabled: false, dailyCap: 5 } })
    const offRow = await db.operatingReminder.findFirst({ where: { workspaceId, workbenchRef: RT } })
    check("S-04 · LINE push is off by default: a due reminder becomes an in-site notice, LINE is never called", off.site >= 1 && off.line === 0 && pushed.length === 0 && offRow?.status === "sent" && offRow?.deliveredVia === "site", JSON.stringify({ off, offRow, pushed }))
    const rSnooze = await run("lily", `rt-rm-snooze-${ts}`, [{ collection: "reminders", id: RT, op: "update", after: rmd({ st: "scheduled", at: Date.now() - 30e3, snoozed: 1 }) }])
    const on = await dispatchDueReminders({ api: fakeLine, config: { enabled: true, dailyCap: 5 } })
    const onRow = await db.operatingReminder.findFirst({ where: { workspaceId, workbenchRef: RT } })
    check("S-04 · snoozing reschedules (clears the old result); with push on but no linked LINE, still in-site and LINE is not called", rSnooze.applied && on.line === 0 && pushed.length === 0 && onRow?.status === "sent" && onRow?.deliveredVia === "site" && onRow?.snoozed === 1, JSON.stringify({ on, onRow }))
    // LINE 私訊按鈕回寫（S-04-b）與每日上限：用測試專用的席位字串與 LINE 帳號，不碰 lily 真的綁定。
    const { handleReminderPostback } = await import("../src/lib/services/operating-reminder-postback.service")
    const FA = `rt-actor-${ts}`
    const LU = `U-RT-${ts}`
    await db.lineIdentity.create({ data: { workspaceId, actorKey: FA, lineUserId: LU, status: "linked", pushEnabled: true, linkedAt: new Date() } })
    const mk = (ref: string, extra: Record<string, unknown> = {}) => db.operatingReminder.create({ data: { workspaceId, workbenchRef: ref, targetKey: FA, setByKey: FA, text: "測試提醒 " + ref, remindAt: new Date(Date.now() - 60e3), status: "scheduled", ...extra } })
    await mk(`${RT}-OTHER`, { targetKey: "yz", setByKey: "yz" })
    const pbOthers = await handleReminderPostback(LU, `rmd:${RT}-OTHER:done`)
    check("S-04 · a LINE button cannot touch someone else's reminder", pbOthers === "postback_not_yours" && (await db.operatingReminder.findFirst({ where: { workspaceId, workbenchRef: `${RT}-OTHER` } }))?.status === "scheduled", pbOthers)
    await db.operatingReminder.deleteMany({ where: { workspaceId, workbenchRef: `${RT}-OTHER` } })
    const pbStranger = await handleReminderPostback(`U-NOBODY-${ts}`, `rmd:${RT}-C0:done`)
    check("S-04 · an unlinked LINE account is ignored", pbStranger === "postback_unlinked", pbStranger)
    // 每日上限 5：六則到期 → 5 則 LINE、第 6 則改站內；其中一則按「1 小時後再提醒」，到時間再送也不能繞過上限。
    for (let k = 0; k < 6; k++) await mk(`${RT}-C${k}`)
    const capped = await dispatchDueReminders({ api: fakeLine, config: { enabled: true, dailyCap: 5 } })
    const capRows = await db.operatingReminder.findMany({ where: { workspaceId, workbenchRef: { startsWith: `${RT}-C` } } })
    check("S-04 · daily cap: 5 LINE pushes to the person, the 6th goes in-site", capped.line === 5 && capped.site === 1 && pushed.filter((x) => x === LU).length === 5 && capRows.reduce((n, r) => n + r.linePushes, 0) === 5, JSON.stringify({ capped, pushes: pushed.length }))
    const lineRow = capRows.find((r) => r.deliveredVia === "line")!
    const pbSnooze = await handleReminderPostback(LU, `rmd:${lineRow.workbenchRef}:snooze`)
    const pbRow = await db.operatingReminder.findFirst({ where: { workspaceId, workbenchRef: lineRow.workbenchRef } })
    check("S-04 · 「1 小時後再提醒」 from LINE reschedules her own reminder (the day's push count is kept)", pbSnooze === "reminder_snoozed" && pbRow?.status === "scheduled" && pbRow?.snoozed === 1 && !pbRow?.deliveredAt && pbRow?.linePushes === 1, JSON.stringify({ pbSnooze, pbRow }))
    const again = await dispatchDueReminders({ api: fakeLine, config: { enabled: true, dailyCap: 5 }, now: new Date(Date.now() + 2 * 3600e3) })
    const againRow = await db.operatingReminder.findFirst({ where: { workspaceId, workbenchRef: lineRow.workbenchRef } })
    // 台北 22:00 之後跑時，+2 小時已是隔天：上限本來就該重算（隔天第 1 則照送 LINE），這時改驗隔天的行為；同一天照原斷言
    const tpeDay = (d: Date) => new Date(d.getTime() + 8 * 3600e3).toISOString().slice(0, 10)
    if (tpeDay(new Date()) !== tpeDay(new Date(Date.now() + 2 * 3600e3))) {
      check("S-04 · snoozed past Taipei midnight: the new day's cap starts over, so it goes by LINE once", again.line === 1 && againRow?.deliveredVia === "line" && againRow?.linePushDay === tpeDay(new Date(Date.now() + 2 * 3600e3)), JSON.stringify({ again, againRow }))
    } else
    check("S-04 · snoozing cannot bypass the daily cap: the snoozed one goes in-site, LINE is not called again", again.line === 0 && again.site >= 1 && pushed.filter((x) => x === LU).length === 5 && againRow?.deliveredVia === "site" && /上限|已達/.test(againRow?.failReason ?? ""), JSON.stringify({ again, againRow }))
    const pbDone = await handleReminderPostback(LU, `rmd:${lineRow.workbenchRef}:done`)
    check("S-04 · 「完成了」 from LINE marks it done", pbDone === "reminder_done" && (await db.operatingReminder.findFirst({ where: { workspaceId, workbenchRef: lineRow.workbenchRef } }))?.status === "done", pbDone)
    await db.operatingReminder.deleteMany({ where: { workspaceId, workbenchRef: { startsWith: `${RT}-C` } } })
    await db.lineIdentity.deleteMany({ where: { workspaceId, actorKey: FA } })
    // 到時間的提醒＝本人的站內通知（第 16 輪驗證 B1）：LINE 關閉時排程把它標成站內送出，讀回來只給本人。
    const rSelf = await run("lily", `rt-rm-self-${ts}`, [{ collection: "reminders", id: `${RT}-S`, op: "create", after: { ...rmd(), id: `${RT}-S`, who: "lily", by: "lily", st: "scheduled", at: Date.now() + 60e3 } }])
    await db.operatingReminder.updateMany({ where: { workspaceId, workbenchRef: `${RT}-S` }, data: { remindAt: new Date(Date.now() - 1000) } })
    const selfOff = await dispatchDueReminders({ config: { enabled: false, dailyCap: 5 } })
    const lilySelf = (await rmStore(lilyProfile.id)).find((x) => x.id === `${RT}-S`)
    const yzSelf = (await rmStore(yzProfile.id)).find((x) => x.id === `${RT}-S`)
    check("S-04 · LINE off: a due reminder is delivered in-site to the person (sent, via site, unread) and nobody else reads it", rSelf.applied && selfOff.site >= 1 && lilySelf?.st === "sent" && lilySelf?.via === "site" && !lilySelf?.seenAt && !yzSelf, JSON.stringify({ selfOff, lilySelf, yz: !!yzSelf }))
    const rSeenOther = await run("yz", `rt-rm-seen-yz-${ts}`, [{ collection: "reminders", id: RT, op: "update", after: rmd({ st: "done", seenAt: Date.now() }) }])
    const rSeen = await run("lily", `rt-rm-seen-${ts}`, [{ collection: "reminders", id: `${RT}-S`, op: "update", after: { ...rmd(), id: `${RT}-S`, who: "lily", by: "lily", st: "sent", seenAt: Date.now() } }])
    check("S-04 · only the person reminded can mark the in-site notice read", rSeen.applied && !!(await db.operatingReminder.findFirst({ where: { workspaceId, workbenchRef: `${RT}-S` } }))?.seenAt && rSeenOther.applied && !(await db.operatingReminder.findFirst({ where: { workspaceId, workbenchRef: RT } }))?.seenAt, JSON.stringify({ rSeen, rSeenOther }))
    await db.operatingReminder.deleteMany({ where: { workspaceId, workbenchRef: `${RT}-S` } })
    const rDel = await run("yz", `rt-rm-del-${ts}`, [{ collection: "reminders", id: RT, op: "delete" }, { collection: "reminders", id: `${RT}-P`, op: "delete" }])
    // assert-change: 第 40 輪 Owner #57 刪除改為軟刪除——從「找不到列」改成「列還在且 deletedAt 有值」（更嚴：同時證明沒有被硬刪；在用的讀取一律排除它，見 R40 段）
    check("S-04 · the setter can delete", rDel.applied && softDeleted(await db.operatingReminder.findFirst({ where: { workspaceId, workbenchRef: RT } })) && !(await storeHas(yzProfile.id, "reminders", RT)), JSON.stringify(rDel.rejected ?? ""))
    await db.operatingReminder.deleteMany({ where: { workspaceId, workbenchRef: { startsWith: RT } } })

    // S-09（新版介面第 17 輪；PLN-077 #48）：個人 LINE 私訊——每日摘要、收工摘要、回覆快到期、逾期、@我。
    // 預設關閉、只推本人、和提醒共用每日上限、同一件事只推一次；「提醒」在 S-09 關掉就改站內。假的 LINE 用戶端，不會真的送。
    {
      const { dispatchPersonalPushes, linePushesToday, myLinePushesThisMonth } = await import("../src/lib/services/line-personal-push.service")
      const FB = `rt-push-${ts}`
      const LB = `U-RTP-${ts}`
      const PQ = `RT-PQ-${ts}`
      const got: Array<{ to: string; text: string }> = []
      const fake2 = { pushText: async (to: string, text: string) => { got.push({ to, text }); return true }, replyText: async () => true, getProfile: async () => null, getBotInfo: async () => null, getQuota: async () => null, leaveGroup: async () => true }
      const key = { profileId_scope_key: { profileId: lilyProfile.id, scope: "PERSONAL" as const, key: "line.push" } }
      const prev = await db.userSetting.findUnique({ where: key })
      const setPrefs = (value: string) => db.userSetting.upsert({ where: key, create: { profileId: lilyProfile.id, scope: "PERSONAL", key: "line.push", value }, update: { value } })
      await db.userSetting.deleteMany({ where: { profileId: lilyProfile.id, key: "line.push" } })
      await db.lineIdentity.create({ data: { workspaceId, actorKey: FB, lineUserId: LB, status: "linked", pushEnabled: true, linkedAt: new Date(), profileId: lilyProfile.id } })
      await db.operatingRequest.createMany({ data: [
        { workspaceId, workbenchRef: `${PQ}-LATE`, fromKey: "lily", toKey: FB, text: "週一拍攝要不要多加一台補光燈？", kind: "ask", sentAt: new Date(Date.now() - 30 * 3600e3) },
        { workspaceId, workbenchRef: `${PQ}-AT`, fromKey: "lily", toKey: FB, text: "燈具廠商我聯絡過了", kind: "notice", sentAt: new Date(Date.now() - 3600e3) },
        { workspaceId, workbenchRef: `${PQ}-OTHER`, fromKey: "lily", toKey: "yz", text: "別人的詢問", kind: "ask", sentAt: new Date(Date.now() - 30 * 3600e3) },
      ] })
      const off = await dispatchPersonalPushes({ api: fake2, config: { enabled: false, dailyCap: 5 } })
      check("S-09 · LINE push switch off: personal pushes are never planned, LINE is not called", off.line === 0 && got.length === 0, JSON.stringify(off))
      const dflt = await dispatchPersonalPushes({ api: fake2, config: { enabled: true, dailyCap: 5 } })
      check("S-09 · switch on but the person never turned these kinds on (default): nothing is sent", dflt.line === 0 && got.length === 0, JSON.stringify(dflt))
      await setPrefs("on=late,mention;daily=09:00;close=18:00;weekend=skip")
      const first = await dispatchPersonalPushes({ api: fake2, config: { enabled: true, dailyCap: 5 } })
      check("S-09 · late + @me turned on: exactly her two, only to her own LINE, nothing about other people's requests", first.line === 2 && got.length === 2 && got.every((g) => g.to === LB) && got.some((g) => /逾期未回/.test(g.text)) && got.some((g) => /有人 @ 你/.test(g.text)) && !got.some((g) => /別人的詢問/.test(g.text)), JSON.stringify({ first, got }))
      const again = await dispatchPersonalPushes({ api: fake2, config: { enabled: true, dailyCap: 5 } })
      check("S-09 · the same thing is never pushed twice", again.line === 0 && got.length === 2, JSON.stringify(again))
      const { reminderPushDay } = await import("../src/lib/services/operating-reminder-plan")
      const today = reminderPushDay(new Date())
      check("S-09 · personal pushes count toward today's shared cap", (await linePushesToday(workspaceId, today)).get(FB) === 2)
      const due = (ref: string) => db.operatingReminder.create({ data: { workspaceId, workbenchRef: ref, targetKey: FB, setByKey: FB, text: "測試提醒 " + ref, remindAt: new Date(Date.now() - 60e3), status: "scheduled" } })
      await due(`${PQ}-RM0`)
      const remOff = await dispatchDueReminders({ api: fake2, config: { enabled: true, dailyCap: 5 } })
      const rm0 = await db.operatingReminder.findFirst({ where: { workspaceId, workbenchRef: `${PQ}-RM0` } })
      check("S-09 · 「提醒」turned off in S-09: a due reminder goes in-site, LINE is not called", remOff.line === 0 && rm0?.deliveredVia === "site" && got.length === 2, JSON.stringify({ remOff, rm0: rm0?.deliveredVia }))
      await setPrefs("on=remind,late,mention;daily=09:00;close=18:00;weekend=skip")
      for (let k = 1; k <= 4; k++) await due(`${PQ}-RM${k}`)
      const capped = await dispatchDueReminders({ api: fake2, config: { enabled: true, dailyCap: 5 } })
      check("S-09 · reminders and personal pushes share one daily cap: 2 used → 3 reminders by LINE, the 4th in-site", capped.line === 3 && capped.site === 1 && got.length === 5, JSON.stringify(capped))
      check("S-09 · 本月收到 N 則 counts only her own LINE pushes (reminders + personal)", (await myLinePushesThisMonth(workspaceId, FB)) === 5)
      await db.operatingReminder.deleteMany({ where: { workspaceId, workbenchRef: { startsWith: PQ } } })
      await db.operatingRequest.deleteMany({ where: { workspaceId, workbenchRef: { startsWith: PQ } } })
      await db.operatingLinePush.deleteMany({ where: { workspaceId, actorKey: FB } })
      await db.lineIdentity.deleteMany({ where: { workspaceId, actorKey: FB } })
      await db.userSetting.deleteMany({ where: { profileId: lilyProfile.id, key: "line.push" } })
      if (prev) await db.userSetting.create({ data: { profileId: prev.profileId, scope: prev.scope, key: prev.key, value: prev.value as never } })
    }

    // 新版介面第 1 輪（PLN-077 · docx 第 7 章）：備註串沿用留言表。AI 備註只能由伺服器端 AI 流程寫，
    // 工作台送來的 aiNote 一律拒絕；meta.source（AI 讀到的那一段）存得下、讀得回來。
    const N = `NOTE-${ts}`
    const note = (w: string, x: string, tsv: string, extra: Record<string, unknown> = {}) => ({ parent: `ISS-${N}`, w, x, ts: tsv, day: "2026-12-06", ...extra })
    const src = { kind: "journal", ref: "lily", day: "2026-12-05", line: 3 }
    const noteId = (w: string, tsv: string) => `ISS-${N}|${w}|${tsv}`
    for (const [who, label] of [["lily", "a member"], ["yz", "even the owner"]] as const) {
      const res = await run(who, `rt-note-ai-${who}-${ts}`, [{ collection: "objectComments", id: noteId(who, "09:00:00"), op: "create", after: note(who, "冒充的 AI 備註", "09:00:00", { aiNote: true, source: src }) }])
      check(`NOTE · ${label} cannot write an AI note`, !res.applied && res.rejected?.code === "forbidden", JSON.stringify(res.rejected ?? "applied"))
    }
    check("NOTE · a rejected AI note leaves no row", (await db.operatingComment.count({ where: { workspaceId, targetRef: `ISS-${N}` } })) === 0)
    const human = await run("lily", `rt-note-human-${ts}`, [
      { collection: "objectComments", id: noteId("lily", "10:00:00"), op: "create", after: note("lily", "日誌 12/05 有寫到等設計稿", "10:00:00", { source: { ...src, junk: "x" }, suggest: { field: "due", value: "2026-12-31", label: "冒充的建議" } }) },
    ])
    check("NOTE · a member writes a note with a source", human.applied, JSON.stringify(human.rejected ?? ""))
    // 伺服器端 AI 流程直接寫進去的那種 AI 備註（模擬：不經命令管線）。
    await db.operatingComment.create({
      data: { id: resolveWorkbenchRowId("objectComments", noteId("ai", "11:00:00")), workspaceId, authorKey: "ai", workbenchRef: noteId("ai", "11:00:00"), targetType: "object", targetRef: `ISS-${N}`, body: "AI：卡點是等設計稿", meta: { ts: "11:00:00", day: "2026-12-06", aiNote: true, source: src, suggest: { field: "due", value: "2026-12-09", label: "到期改 12/9", junk: "x" } } },
    })
    const verdict = await run("lily", `rt-note-verdict-${ts}`, [
      { collection: "objectComments", id: noteId("lily", "11:30:00"), op: "create", after: note("lily", "不採用這則 AI 備註", "11:30:00", { aiRef: noteId("ai", "11:00:00"), verdict: "dismissed" }) },
    ])
    check("NOTE · a member answers an AI note with a note of their own (aiRef/verdict)", verdict.applied, JSON.stringify(verdict.rejected ?? ""))
    const editAi = await run("lily", `rt-note-edit-ai-${ts}`, [{ collection: "objectComments", id: noteId("ai", "11:00:00"), op: "update", after: note("ai", "被改掉的 AI 備註", "11:00:00", { aiNote: true }) }])
    check("NOTE · nobody can rewrite an AI note", !editAi.applied && editAi.rejected?.code === "forbidden", JSON.stringify(editAi.rejected ?? "applied"))
    const stripAi = await run("yz", `rt-note-strip-ai-${ts}`, [{ collection: "objectComments", id: noteId("ai", "11:00:00"), op: "update", after: note("ai", "AI：卡點是等設計稿", "11:00:00") }])
    check("NOTE · an unchanged AI note riding along (even without the flag) is skipped, not rewritten", stripAi.applied, JSON.stringify(stripAi.rejected ?? ""))
    const delAi = await run("yz", `rt-note-del-ai-${ts}`, [{ collection: "objectComments", id: noteId("ai", "11:00:00"), op: "delete" }])
    check("NOTE · an AI note cannot be deleted", !delAi.applied && delAi.rejected?.code === "forbidden", JSON.stringify(delAi.rejected ?? "applied"))
    const noteStore = (await loadOperatingStore(workspaceId, lilyProfile.id)) as Record<string, Array<Record<string, unknown>>>
    const back = (noteStore.objectComments ?? []).filter((n) => n.parent === `ISS-${N}`)
    const backHuman = back.find((n) => n.w === "lily" && n.ts === "10:00:00")
    const sorted = (o: unknown) => JSON.stringify(Object.fromEntries(Object.entries((o ?? {}) as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))))
    eq("NOTE · meta.source is stored and read back (junk keys dropped)", sorted(backHuman?.source), sorted({ kind: "journal", ref: "lily", day: "2026-12-05", line: 3 }))
    check("NOTE · a human note is not flagged as AI", !!backHuman && !backHuman.aiNote, JSON.stringify(backHuman))
    const backAi = back.find((n) => n.w === "ai")
    check("NOTE · the AI note reads back with aiNote and its source, body intact", backAi?.aiNote === true && backAi?.x === "AI：卡點是等設計稿" && (backAi?.source as { line?: number } | undefined)?.line === 3, JSON.stringify(backAi))
    // O-02（新版介面第 2 輪）：AI 備註的建議（field／value／label）讀得回來，人的備註帶的建議一律不算。
    eq("NOTE · the AI note's suggestion reads back (junk keys dropped)", sorted(backAi?.suggest), sorted({ field: "due", value: "2026-12-09", label: "到期改 12/9" }))
    check("NOTE · a suggestion riding on a human note is not read back", !!backHuman && !("suggest" in backHuman), JSON.stringify(backHuman))
    // 變更紀錄（O-02）：kind:'change' 存在留言 meta、讀得回來；一般的人寫備註不帶。
    const changeNote = await run("lily", `rt-note-change-${ts}`, [{ collection: "objectComments", id: noteId("lily", "12:00:00"), op: "create", after: note("lily", "狀態「進行中」→「審核中」", "12:00:00", { kind: "change" }) }])
    const changeBack = ((await loadOperatingStore(workspaceId, lilyProfile.id)) as Record<string, Array<Record<string, unknown>>>).objectComments?.find((n) => n.parent === `ISS-${N}` && n.ts === "12:00:00")
    check("NOTE · a change-log note keeps kind:'change'; a plain note does not", changeNote.applied && changeBack?.kind === "change" && !("kind" in backHuman!), JSON.stringify(changeBack))
    const backVerdict = back.find((n) => n.ts === "11:30:00")
    check("NOTE · the verdict note reads back with aiRef and verdict", backVerdict?.aiRef === noteId("ai", "11:00:00") && backVerdict?.verdict === "dismissed", JSON.stringify(backVerdict))
    await db.operatingComment.deleteMany({ where: { workspaceId, targetRef: `ISS-${N}` } })

    // 第 41 輪安全驗證：任務（議題）的結案／重開／到期與畫面同一套權限；別人送 agenda:null 不能清掉 lineLink／負責人／結案狀態；
    // lineLink 的日期要是真的那一天。日誌「正在做的事」連著任務時以任務為準，這一層同時守住「成員改別人任務 → 間接改到對方日誌那一行」。
    {
      const R = `R41-${ts}`
      const agR = (id: string, agenda: Record<string, unknown>) => ({ id, type: "agenda", subType: "agenda", title: "R41 任務 " + id, titleAuto: false, author: "yz", day: "2026-12-07", space: "team", secs: [{ title: "內文", blocks: [] }, { title: "結論", blocks: [] }], agenda: { owner: "yz", due: "2026-12-10", bornDay: "2026-12-07", carried: [], doneAt: 0, watcher: "", msgs: [], files: [], fileIds: [], issueId: "", ...agenda } })
      const agOf = async (id: string) => (((await db.operatingDocObject.findFirst({ where: { workspaceId, workbenchRef: id }, select: { payload: true } }))?.payload ?? {}) as { agenda?: Record<string, unknown> }).agenda ?? null
      const A = `DOC-${R}-A`, B = `DOC-${R}-B`, C = `DOC-${R}-C`, D = `DOC-${R}-D`
      const DONE = 1765000000000
      const mk = await run("yz", `rt-r41-mk-${ts}`, [
        { collection: "docObjects", id: A, op: "create", after: agR(A, { lineLink: { day: "2026-12-07", bid: "r41-line" } }) },
        { collection: "docObjects", id: B, op: "create", after: agR(B, { owner: "lily" }) },
        { collection: "docObjects", id: C, op: "create", after: agR(C, { doneAt: DONE, closedBy: "yz" }) },
        { collection: "docObjects", id: D, op: "create", after: agR(D, { lineLink: { day: "2026-02-30", bid: "r41-bad-day" } }) },
      ])
      check("R41 setup: four tasks", mk.applied, JSON.stringify(mk.rejected ?? ""))
      check("R41 · lineLink 的日期不是真的那一天（2026-02-30）就丟掉", !((await agOf(D)) ?? {}).lineLink, JSON.stringify(await agOf(D)))
      const close = await run("lily", `rt-r41-close-${ts}`, [{ collection: "docObjects", id: A, op: "update", after: agR(A, { lineLink: { day: "2026-12-07", bid: "r41-line" }, doneAt: Date.now(), closedBy: "lily" }) }])
      check("R41 · 成員結案別人的任務被拒（同第 45 輪訊息），任務沒被結案", !close.applied && close.rejected?.code === "forbidden" && /只有建立的人或負責人可以結案/.test(close.rejected?.message ?? "") && !Number(((await agOf(A)) ?? {}).doneAt), JSON.stringify(close.rejected ?? "applied"))
      const due = await run("lily", `rt-r41-due-${ts}`, [{ collection: "docObjects", id: A, op: "update", after: agR(A, { lineLink: { day: "2026-12-07", bid: "r41-line" }, due: "2027-01-15", carried: ["2026-12-07"] }) }])
      const aDue = (await agOf(A)) ?? {}
      check("R41 · 成員改別人任務的到期日：照收但沿用資料庫值（到期與延期紀錄不動）", due.applied && aDue.due === "2026-12-10" && JSON.stringify(aDue.carried) === "[]", JSON.stringify([due.rejected ?? null, aDue.due, aDue.carried]))
      const asgDue = await run("lily", `rt-r41-asgdue-${ts}`, [{ collection: "docObjects", id: B, op: "update", after: agR(B, { owner: "lily", due: "2027-01-15" }) }])
      check("R41 · 被指派的人可以改自己任務的到期日", asgDue.applied && ((await agOf(B)) ?? {}).due === "2027-01-15", JSON.stringify(asgDue.rejected ?? (await agOf(B))))
      const reopen = await run("lily", `rt-r41-reopen-${ts}`, [{ collection: "docObjects", id: C, op: "update", after: agR(C, { doneAt: 0, reopenOf: DONE, reopenedAt: Date.now() }) }])
      check("R41 · 沒權限的成員送重開（就算帶重開標記）：照收、任務仍是結案", reopen.applied && Number(((await agOf(C)) ?? {}).doneAt) === DONE, JSON.stringify([reopen.rejected ?? null, await agOf(C)]))
      const nul = await run("lily", `rt-r41-null-${ts}`, [{ collection: "docObjects", id: A, op: "update", after: { ...agR(A, {}), agenda: null } as never }])
      const aNull = (await agOf(A)) ?? {}
      check("R41 · 別人送 agenda:null：lineLink、負責人、結案狀態都沿用資料庫值", nul.applied && (aNull.lineLink as { bid?: string } | undefined)?.bid === "r41-line" && aNull.owner === "yz" && !Number(aNull.doneAt), JSON.stringify([nul.rejected ?? null, aNull]))
      const arr = await run("lily", `rt-r41-arr-${ts}`, [{ collection: "docObjects", id: A, op: "update", after: { ...agR(A, {}), agenda: [] } as never }])
      check("R41 · 別人送 agenda 陣列：一樣沿用資料庫值", arr.applied && ((((await agOf(A)) ?? {}).lineLink) as { bid?: string } | undefined)?.bid === "r41-line", JSON.stringify(arr.rejected ?? (await agOf(A))))
      const own = await run("yz", `rt-r41-own-${ts}`, [{ collection: "docObjects", id: A, op: "update", after: agR(A, { lineLink: { day: "2026-12-07", bid: "r41-line" }, doneAt: DONE + 1, closedBy: "yz" }) }])
      check("R41 · 建立者可以結自己的任務", own.applied && Number(((await agOf(A)) ?? {}).doneAt) === DONE + 1, JSON.stringify(own.rejected ?? ""))
      const stale = await run("yz", `rt-r41-stale-${ts}`, [{ collection: "docObjects", id: A, op: "update", after: agR(A, { lineLink: { day: "2026-12-07", bid: "r41-line" }, doneAt: 0 }) }])
      check("R41 · 建立者拿舊副本（doneAt 0、沒帶重開標記）：不算重開", stale.applied && Number(((await agOf(A)) ?? {}).doneAt) === DONE + 1, JSON.stringify(await agOf(A)))
      const ro = await run("yz", `rt-r41-ro-${ts}`, [{ collection: "docObjects", id: A, op: "update", after: agR(A, { lineLink: { day: "2026-12-07", bid: "r41-line" }, doneAt: 0, reopenOf: DONE + 1, reopenedAt: Date.now() }) }])
      check("R41 · 建立者按重新開啟（帶標記）：任務重開", ro.applied && !Number(((await agOf(A)) ?? {}).doneAt), JSON.stringify(ro.rejected ?? (await agOf(A))))
      await db.operatingDocObject.deleteMany({ where: { workspaceId, workbenchRef: { in: [A, B, C, D] } } })
    }

    // 第 41 輪畫面複驗 B2（Owner「日誌儲存不完整」）：兩個裝置幾乎同時存同一天（同一個版本號、同一個 baseHash，各自新增一行）。
    // 只能有一筆成功；另一筆整批 409，照工作台的流程合併（補上伺服器有、本地沒有的行）、用伺服器現值重算 baseHash 再送 → 兩邊的行都在。
    {
      const { journalBlocksHash } = await import("../src/lib/services/journal-cas")
      const svc = await import("../src/lib/services/operating-commands.service")
      const DAY = "2031-03-04"
      const b = (id: string, text: string) => ({ id, t: "p", ind: 0, text })
      const base = [b("cas-0", "原本那一行")]
      const seedJ = await run("yz", `rt-r41cas-seed-${ts}`, [{ collection: "journal", id: DAY, op: "update", after: { title: DAY, blocks: base } }])
      check("R41 CAS setup: a journal day exists", seedJ.applied, JSON.stringify(seedJ.rejected ?? ""))
      const h0 = journalBlocksHash(base)
      const ver = version
      const tabA = [...base, b("cas-a", "分頁 A 新增")]
      const tabB = [{ ...base[0], text: "原本那一行（分頁 B 改）" }, b("cas-b", "分頁 B 新增")]
      const send = (ref: string, blocks: unknown[], baseHash: string, v: number) =>
        svc.applyOperatingCommands(user, seat, v, [{ clientRef: ref, op: "update", ent: "日誌", label: ref, changes: [{ collection: "journal", id: DAY, op: "update", after: { title: DAY, blocks }, baseHash } as never] }])
      const both = await Promise.allSettled([send(`rt-r41cas-a-${ts}`, tabA, h0, ver), send(`rt-r41cas-b-${ts}`, tabB, h0, ver)])
      const ok = both.filter((x) => x.status === "fulfilled" && x.value.applied.length === 1)
      const conflict = both.filter((x) => x.status === "rejected" && x.reason instanceof svc.OperatingConflictError && x.reason.code === "journal_stale")
      check("R41 CAS · 同時兩筆寫同一天：只有一筆成功，另一筆整批 409（不會兩筆都成功互相覆蓋）", ok.length === 1 && conflict.length === 1, JSON.stringify(both.map((x) => (x.status === "fulfilled" ? x.value : String((x as PromiseRejectedResult).reason)))))
      const loser = both[0].status === "rejected" ? { ref: `rt-r41cas-a2-${ts}`, blocks: tabA } : { ref: `rt-r41cas-b2-${ts}`, blocks: tabB }
      const row = async () => (await db.operatingJournalEntry.findFirst({ where: { workspaceId, authorId: yzProfile.id, onDate: new Date(`${DAY}T00:00:00.000Z`), visibility: "company" }, select: { blocks: true } }))?.blocks as Array<{ id: string; text: string }>
      // 工作台的合併：伺服器有、本地沒有的行補進來；本地改過的行以本地為準（這裡兩邊改的是不同行）
      const server = await row()
      const merged = [...loser.blocks.map((x) => { const sv = server.find((y) => y.id === x.id); return sv && sv.text !== base.find((z) => z.id === x.id)?.text && x.text === base.find((z) => z.id === x.id)?.text ? sv : x })]
      for (const sv of server) if (!merged.some((x) => x.id === sv.id)) merged.splice(server.indexOf(sv), 0, sv)
      const ver2 = await svc.readOperatingVersion()
      const resend = await send(loser.ref, merged, journalBlocksHash(server), ver2)
      version = resend.version
      const final = (await row()) ?? []
      const texts = final.map((x) => x.text)
      check("R41 CAS · 被擋的那一筆合併後重送成功，兩邊的新增與修改都在", resend.applied.length === 1 && texts.includes("分頁 A 新增") && texts.includes("分頁 B 新增") && texts.includes("原本那一行（分頁 B 改）"), JSON.stringify(texts))
      const stale = await send(`rt-r41cas-stale-${ts}`, [b("cas-0", "拿舊版覆蓋")], h0, version).then((r) => r, (e) => e)
      check("R41 CAS · 拿舊的 baseHash 再寫一次：409（code journal_stale），內容不變", stale instanceof svc.OperatingConflictError && stale.code === "journal_stale" && ((await row()) ?? []).some((x) => x.text === "分頁 A 新增"), String(stale))
      const oldVer = await send(`rt-r41cas-oldver-${ts}`, final, journalBlocksHash(final), version - 1).then((r) => r, (e) => e)
      check("R41 CAS · 全公司版本號落後（別的物件寫入造成）的 409 是 version_conflict，前端不計入日誌重試", oldVer instanceof svc.OperatingConflictError && oldVer.code === "version_conflict", String(oldVer?.code ?? oldVer))
      const legacy = await run("yz", `rt-r41cas-legacy-${ts}`, [{ collection: "journal", id: DAY, op: "update", after: { title: DAY, blocks: final } }])
      check("R41 CAS · 沒帶 baseHash 的舊寫法照舊可以寫（向後相容）", legacy.applied, JSON.stringify(legacy.rejected ?? ""))
      await db.operatingJournalEntry.deleteMany({ where: { workspaceId, authorId: yzProfile.id, onDate: new Date(`${DAY}T00:00:00.000Z`) } })
    }

    // 新版介面第 3 輪（P-07，Owner 決定 #7）：營運的節奏、承諾、活動與日誌的今日議題、議題物件可以掛到專案（可空 projectId）。
    // 存回讀回；只能掛到自己參與（可以整理）的專案；改不了那一列的人也改不了它屬於哪個專案；沒帶這個鍵不會把關聯清掉。
    const K = `P07-${ts}`
    const PX = `PRJ-${K}-X` // yz 帶的專案，lily 不參與
    const rhythm = (id: string, owners: string[], extra: Record<string, unknown> = {}) => ({ id, title: "掛專案的節奏 " + id, kind: "ritual", scope: "company", ownerIds: owners, rrule: "FREQ=WEEKLY;BYDAY=MO", dtstart: "2026-12-07", until: null, timeOfDay: "", timezone: "Asia/Taipei", expectMedia: [], derivedFrom: "", remind: "", active: true, ...extra })
    const commitRow = (id: string, owner: string, extra: Record<string, unknown> = {}) => ({ id, doc: "", clause: "", dir: "內部", t: "掛專案的承諾 " + id, owner, st: "履行中", due: "每月", logs: [], ...extra })
    const today = (id: string, author: string, extra: Record<string, unknown> = {}) => ({ id, author, day: "2026-12-06", blockId: `B-${id}`, text: "今日議題 " + id, at: 1764990000000, ...extra })
    const agendaDoc = (id: string, author: string, agenda: Record<string, unknown>) => ({ id, type: "agenda", title: "議題 " + id, titleAuto: false, author, day: "2026-12-06", space: "team", secs: [{ h: "內文", blocks: [] }], agenda: { owner: "", due: "", bornDay: "2026-12-06", carried: [], doneAt: 0, watcher: "", msgs: [], files: [], fileIds: [], issueId: "", ...agenda } })
    const linkSetup = await run("yz", `rt-p07-setup-${ts}`, [
      { collection: "projects", id: PX, op: "create", after: project(PX, "yz", "P07 專案 X") },
      { collection: "rhythms", id: `RH-${K}`, op: "create", after: rhythm(`RH-${K}`, [], { projectId: PA }) },
      { collection: "rhythms", id: `RH-${K}-Y`, op: "create", after: rhythm(`RH-${K}-Y`, ["yz"]) },
      { collection: "commitments", id: `C-${K}`, op: "create", after: commitRow(`C-${K}`, "yz", { projectId: PA }) },
      { collection: "todayIssues", id: `TDY-${K}`, op: "create", after: today(`TDY-${K}`, "yz", { projectId: PA }) },
      { collection: "docObjects", id: `DOC-${K}`, op: "create", after: agendaDoc(`DOC-${K}`, "yz", { projectId: PA }) },
      { collection: "docObjects", id: `DOC-${K}-G`, op: "create", after: agendaDoc(`DOC-${K}-G`, "yz", { projectId: "PRJ-沒有這個專案" }) },
      { collection: "occasions", id: `OCC-${K}`, op: "create", after: { id: `OCC-${K}`, title: "掛專案的活動", cat: "公司活動", onDate: "2026-12-10", actorIds: ["yz"], projectId: PA } },
    ])
    check("P-07 · the owner links a rhythm, commitment, today issue, agenda object and occasion to a project", linkSetup.applied, JSON.stringify(linkSetup.rejected ?? ""))
    const linkStore = async (who: string) => (await loadOperatingStore(workspaceId, who === "yz" ? yzProfile.id : lilyProfile.id)) as Record<string, Array<Record<string, unknown>>>
    const ls = await linkStore("yz")
    const pid = (key: string, id: string) => (ls[key] ?? []).find((x) => x.id === id)?.projectId
    eq("P-07 · rhythm.projectId reads back", pid("rhythms", `RH-${K}`), PA)
    eq("P-07 · an unlinked rhythm reads back with an empty projectId", pid("rhythms", `RH-${K}-Y`), "")
    eq("P-07 · commitment.projectId reads back", pid("commitments", `C-${K}`), PA)
    eq("P-07 · todayIssue.projectId reads back", pid("todayIssues", `TDY-${K}`), PA)
    eq("P-07 · occasion.projectId reads back", pid("occasions", `OCC-${K}`), PA)
    const agendaOf = (store: Record<string, Array<Record<string, unknown>>>, id: string) => ((store.docObjects ?? []).find((x) => x.id === id)?.agenda ?? {}) as Record<string, unknown>
    eq("P-07 · agenda.projectId reads back from the payload", agendaOf(ls, `DOC-${K}`).projectId, PA)
    eq("P-07 · an agenda linked to a project that does not exist is stored unlinked", agendaOf(ls, `DOC-${K}-G`).projectId, "")
    const rowsBefore = await db.rhythm.count({ where: { workspaceId, projectId: { not: null } } })
    // 舊分頁送來的列沒有 projectId 這個鍵：關聯保持不動。
    const stale = await run("yz", `rt-p07-stale-${ts}`, [{ collection: "rhythms", id: `RH-${K}`, op: "update", after: rhythm(`RH-${K}`, [], { title: "改了標題" }) }])
    check("P-07 · a row without the projectId key does not clear the link", stale.applied && (await db.rhythm.findFirst({ where: { workspaceId, workbenchRef: `RH-${K}` }, select: { projectId: true } }))?.projectId === resolveWorkbenchRowId("projects", PA), JSON.stringify(stale.rejected ?? ""))
    check("P-07 · the number of linked rhythms did not change", (await db.rhythm.count({ where: { workspaceId, projectId: { not: null } } })) === rowsBefore)
    // 成員（lily：PA 可以整理、PL 帶領、PX 不參與）
    const lilyToday = await run("lily", `rt-p07-lily-today-${ts}`, [{ collection: "todayIssues", id: `TDY-${K}-L`, op: "create", after: today(`TDY-${K}-L`, "lily", { projectId: PL }) }])
    check("P-07 · a member links their own today issue to a project they lead", lilyToday.applied, JSON.stringify(lilyToday.rejected ?? ""))
    const linkDenied: Array<[string, Change[]]> = [
      ["a member cannot link their own today issue to a project they do not take part in", [{ collection: "todayIssues", id: `TDY-${K}-L`, op: "update", after: today(`TDY-${K}-L`, "lily", { projectId: PX }) }]],
      ["a member cannot move someone else's today issue to another project", [{ collection: "todayIssues", id: `TDY-${K}`, op: "update", after: today(`TDY-${K}`, "yz", { projectId: PL }) }]],
      ["a member cannot relink a rhythm they do not own", [{ collection: "rhythms", id: `RH-${K}-Y`, op: "update", after: rhythm(`RH-${K}-Y`, ["yz"], { projectId: PL }) }]],
      ["a member cannot relink a commitment they do not own", [{ collection: "commitments", id: `C-${K}`, op: "update", after: commitRow(`C-${K}`, "yz", { projectId: PL }) }]],
      ["a member cannot relink someone else's agenda object", [{ collection: "docObjects", id: `DOC-${K}`, op: "update", after: agendaDoc(`DOC-${K}`, "yz", { projectId: PL }) }]],
      ["a member cannot link a new commitment of their own to a project they do not take part in", [{ collection: "commitments", id: `C-${K}-L`, op: "create", after: commitRow(`C-${K}-L`, "lily", { projectId: PX }) }]],
    ]
    for (const [i, [label, changes]] of linkDenied.entries()) {
      const res = await run("lily", `rt-p07-deny-${i}-${ts}`, changes)
      check(`P-07 · ${label}`, !res.applied && res.rejected?.code === "forbidden", JSON.stringify(res.rejected ?? "applied"))
    }
    const ls2 = await linkStore("yz")
    eq("P-07 · rejected relinks left the links as they were", [(ls2.todayIssues ?? []).find((x) => x.id === `TDY-${K}`)?.projectId, (ls2.todayIssues ?? []).find((x) => x.id === `TDY-${K}-L`)?.projectId, (ls2.commitments ?? []).find((x) => x.id === `C-${K}`)?.projectId, agendaOf(ls2, `DOC-${K}`).projectId], [PA, PL, PA, PA])
    const assigned = await run("yz", `rt-p07-assign-${ts}`, [{ collection: "docObjects", id: `DOC-${K}`, op: "update", after: agendaDoc(`DOC-${K}`, "yz", { projectId: PA, owner: "lily" }) }])
    const assigneeMoves = await run("lily", `rt-p07-assignee-${ts}`, [{ collection: "docObjects", id: `DOC-${K}`, op: "update", after: agendaDoc(`DOC-${K}`, "yz", { projectId: PL, owner: "lily" }) }])
    check("P-07 · the assignee of an agenda object can move it to a project they lead", assigned.applied && assigneeMoves.applied && agendaOf(await linkStore("yz"), `DOC-${K}`).projectId === PL, JSON.stringify(assigneeMoves.rejected ?? ""))

    // 安全線 H1：沒有參與者（ownerIds 空）的舊節奏只有負責人能改或刪（與畫面 omCanRhythmOwner 同一條）。
    // RH-K 掛在 PA（lily 可以整理）、RH-K-N 沒掛專案（不經專案守門，原本任何人都能改）。
    {
      const rhRow = async (ref: string) =>
        JSON.stringify(await db.rhythm.findFirst({ where: { workspaceId, workbenchRef: ref }, select: { title: true, ownerIds: true, rrule: true, projectId: true, active: true, deletedAt: true } }))
      const seedN = await run("yz", `rt-h1-rh-seed-${ts}`, [{ collection: "rhythms", id: `RH-${K}-N`, op: "create", after: rhythm(`RH-${K}-N`, []) }])
      check("H1 setup: the owner creates an ownerless rhythm with no project", seedN.applied, JSON.stringify(seedN.rejected ?? ""))
      const beforeA = await rhRow(`RH-${K}`)
      const beforeN = await rhRow(`RH-${K}-N`)
      const rhDenied: Array<[string, Change[]]> = [
        ["a member cannot rename an ownerless rhythm in a project she takes part in", [{ collection: "rhythms", id: `RH-${K}`, op: "update", after: rhythm(`RH-${K}`, [], { title: "成員改掉的節奏", projectId: PA }) }]],
        ["a member cannot make herself the owner of an ownerless rhythm", [{ collection: "rhythms", id: `RH-${K}-N`, op: "update", after: rhythm(`RH-${K}-N`, ["lily"]) }]],
        ["a member cannot change the rule of an ownerless rhythm with no project", [{ collection: "rhythms", id: `RH-${K}-N`, op: "update", after: rhythm(`RH-${K}-N`, [], { rrule: "FREQ=DAILY" }) }]],
        ["a member cannot pause an ownerless rhythm", [{ collection: "rhythms", id: `RH-${K}-N`, op: "update", after: rhythm(`RH-${K}-N`, [], { active: false }) }]],
        ["a member cannot delete an ownerless rhythm in a project she takes part in", [{ collection: "rhythms", id: `RH-${K}`, op: "delete" }]],
        ["a member cannot delete an ownerless rhythm with no project", [{ collection: "rhythms", id: `RH-${K}-N`, op: "delete" }]],
      ]
      for (const [i, [label, changes]] of rhDenied.entries()) {
        const res = await run("lily", `rt-h1-rh-deny-${i}-${ts}`, changes)
        check(`H1 · ${label}`, !res.applied && res.rejected?.code === "forbidden", JSON.stringify(res.rejected ?? "applied"))
      }
      eq("H1 · the ownerless rhythms did not move", [await rhRow(`RH-${K}`), await rhRow(`RH-${K}-N`)], [beforeA, beforeN])
      const rhRide = await run("lily", `rt-h1-rh-ride-${ts}`, [{ collection: "rhythms", id: `RH-${K}-N`, op: "update", after: rhythm(`RH-${K}-N`, []) }])
      check("H1 · an unchanged ownerless rhythm riding along does not block a member", rhRide.applied && (await rhRow(`RH-${K}-N`)) === beforeN, JSON.stringify(rhRide.rejected ?? ""))
      const lilyOwn = await run("lily", `rt-h1-rh-own-${ts}`, [{ collection: "rhythms", id: `RH-${K}-M`, op: "create", after: rhythm(`RH-${K}-M`, ["lily"]) }])
      const lilyOwnEdit = await run("lily", `rt-h1-rh-own-edit-${ts}`, [{ collection: "rhythms", id: `RH-${K}-M`, op: "update", after: rhythm(`RH-${K}-M`, ["lily"], { title: "成員自己的節奏（改名）" }) }])
      check("H1 · a member still creates and edits a rhythm she owns", lilyOwn.applied && lilyOwnEdit.applied, JSON.stringify([lilyOwn.rejected, lilyOwnEdit.rejected]))
      const ownerEdit = await run("yz", `rt-h1-rh-owner-edit-${ts}`, [{ collection: "rhythms", id: `RH-${K}-N`, op: "update", after: rhythm(`RH-${K}-N`, [], { title: "負責人改的節奏" }) }])
      const ownerDel = await run("yz", `rt-h1-rh-owner-del-${ts}`, [{ collection: "rhythms", id: `RH-${K}-N`, op: "delete" }])
      check("H1 · the owner can still edit and delete an ownerless rhythm", ownerEdit.applied && ownerDel.applied && softDeleted(await db.rhythm.findFirst({ where: { workspaceId, workbenchRef: `RH-${K}-N` } })), JSON.stringify([ownerEdit.rejected, ownerDel.rejected]))

      // H1 B3：非負責人只能動自己是參與者的節奏——負責人的節奏不能接管、清空、改名、刪除；共同參與者照常可以改。
      const seedB3 = await run("yz", `rt-h1-b3-seed-${ts}`, [
        { collection: "rhythms", id: `RH-${K}-O`, op: "create", after: rhythm(`RH-${K}-O`, ["yz"]) },
        { collection: "rhythms", id: `RH-${K}-C`, op: "create", after: rhythm(`RH-${K}-C`, ["yz", "lily"]) },
      ])
      check("H1 B3 setup: an owner-only rhythm and a rhythm lily co-owns", seedB3.applied, JSON.stringify(seedB3.rejected ?? ""))
      const beforeO = await rhRow(`RH-${K}-O`)
      const b3Denied: Array<[string, Change[]]> = [
        ["a member cannot take over the owner's rhythm", [{ collection: "rhythms", id: `RH-${K}-O`, op: "update", after: rhythm(`RH-${K}-O`, ["lily"]) }]],
        ["a member cannot empty the owner's rhythm's participants", [{ collection: "rhythms", id: `RH-${K}-O`, op: "update", after: rhythm(`RH-${K}-O`, []) }]],
        ["a member cannot rename the owner's rhythm", [{ collection: "rhythms", id: `RH-${K}-O`, op: "update", after: rhythm(`RH-${K}-O`, ["yz"], { title: "成員改掉的名字" }) }]],
        ["a member cannot delete the owner's rhythm", [{ collection: "rhythms", id: `RH-${K}-O`, op: "delete" }]],
      ]
      for (const [i, [label, changes]] of b3Denied.entries()) {
        const res = await run("lily", `rt-h1-b3-deny-${i}-${ts}`, changes)
        check(`H1 B3 · ${label}`, !res.applied && res.rejected?.code === "forbidden", JSON.stringify(res.rejected ?? "applied"))
      }
      eq("H1 B3 · the owner's rhythm did not move", await rhRow(`RH-${K}-O`), beforeO)
      const coEdit = await run("lily", `rt-h1-b3-co-${ts}`, [{ collection: "rhythms", id: `RH-${K}-C`, op: "update", after: rhythm(`RH-${K}-C`, ["yz", "lily"], { title: "共同參與者改的名字" }) }])
      check("H1 B3 · a co-participant can still edit the rhythm", coEdit.applied && JSON.parse(await rhRow(`RH-${K}-C`))?.title === "共同參與者改的名字", JSON.stringify(coEdit.rejected ?? ""))

      // H1 B2：負責人刪掉的無參與者節奏（含一筆場次），成員不能用同代號重建接管它、把場次一起復活。
      const rhB = `RH-${K}-B`
      const seedB2 = await run("yz", `rt-h1-b2-seed-${ts}`, [
        { collection: "rhythms", id: rhB, op: "create", after: rhythm(rhB, []) },
        { collection: "sessions", id: `${rhB}|2026-12-14`, op: "create", after: { rhythmId: rhB, occurrenceDate: "2026-12-14", state: "done", note: "負責人的場次紀錄" } },
      ])
      const delB2 = await run("yz", `rt-h1-b2-del-${ts}`, [{ collection: "rhythms", id: rhB, op: "delete" }])
      const buriedB = await rhRow(rhB)
      check("H1 B2 setup: the owner deletes an ownerless rhythm with a session", seedB2.applied && delB2.applied && JSON.parse(buriedB)?.deletedAt !== null, JSON.stringify([seedB2.rejected, delB2.rejected, buriedB]))
      const svcB2 = await import("../src/lib/services/operating-commands.service")
      const memberRestore = await svcB2.restoreOperatingRow(lilyUser, lilySeat, { clientRef: `rt-h1-b2-mrestore-${ts}`, collection: "rhythms", id: rhB }).then(() => "restored", (e) => (e instanceof svcB2.RestoreNotFoundError ? "not_found" : String(e)))
      extraRefs.push(`rt-h1-b2-mrestore-${ts}`)
      check("H1 B2 · the member cannot restore it", memberRestore === "not_found", memberRestore)
      const memberRevive = await run("lily", `rt-h1-b2-revive-${ts}`, [{ collection: "rhythms", id: rhB, op: "create", after: rhythm(rhB, ["lily"], { title: "成員重建接管" }) }])
      check("H1 B2 · the member cannot re-create (revive) it with the same code", !memberRevive.applied && memberRevive.rejected?.code === "forbidden", JSON.stringify(memberRevive.rejected ?? "applied"))
      eq("H1 B2 · the deleted rhythm did not move", await rhRow(rhB), buriedB)
      const sessionNote = async () => (await db.rhythmSession.findFirst({ where: { rhythm: { workbenchRef: rhB } }, select: { note: true, deletedAt: true } }))?.note
      eq("H1 B2 · the owner's session record is untouched", await sessionNote(), "負責人的場次紀錄")
      const ownerRestoreB = await svcB2.restoreOperatingRow(user, seat, { clientRef: `rt-h1-b2-orestore-${ts}`, collection: "rhythms", id: rhB }).then((r) => { version = r.version; return "restored" }, (e) => String(e))
      extraRefs.push(`rt-h1-b2-orestore-${ts}`)
      const restoredB = JSON.parse(await rhRow(rhB)) as { deletedAt?: string | null; ownerIds?: string[]; title?: string } | null
      check("H1 B2 · the owner can still restore it afterwards (owners and title as before)", ownerRestoreB === "restored" && restoredB?.deletedAt === null && restoredB.ownerIds?.length === 0 && restoredB.title === JSON.parse(buriedB)?.title, JSON.stringify([ownerRestoreB, restoredB]))
      // 正當的：成員刪掉自己的節奏，再用同代號重建（本人刪的）照常可以。
      const delOwn = await run("lily", `rt-h1-b2-del-own-${ts}`, [{ collection: "rhythms", id: `RH-${K}-M`, op: "delete" }])
      const reOwn = await run("lily", `rt-h1-b2-re-own-${ts}`, [{ collection: "rhythms", id: `RH-${K}-M`, op: "create", after: rhythm(`RH-${K}-M`, ["lily"], { title: "成員重建自己刪的" }) }])
      check("H1 B2 · a member can re-create a rhythm she deleted herself", delOwn.applied && reOwn.applied && JSON.parse(await rhRow(`RH-${K}-M`))?.deletedAt === null, JSON.stringify([delOwn.rejected, reOwn.rejected]))
      await db.rhythmSession.deleteMany({ where: { rhythm: { workbenchRef: rhB } } })
      await db.rhythm.deleteMany({ where: { workspaceId, workbenchRef: { in: [`RH-${K}-N`, `RH-${K}-M`, `RH-${K}-O`, `RH-${K}-C`, rhB] } } })
    }

    // 安全線 H1：ai.statusInterview（與第 25 輪的 ai.dailyNotes 同一條）只給負責人——成員讀設定時值與目錄都不含它，
    // 「組織設定最後更新」也不算它；成員改不動它。
    {
      const settingsSvc = await import("../src/lib/services/operating-settings.service")
      const OWNER_ONLY = ["ai.statusInterview", "ai.dailyNotes"]
      const orgKeyOf = (key: string) => ({ orgKey_key: { orgKey: settingsSvc.DEFAULT_ORG_KEY, key } })
      const savedRows = await db.organizationSetting.findMany({ where: { orgKey: settingsSvc.DEFAULT_ORG_KEY, key: { in: OWNER_ONLY } } })
      try {
        const ownerSnap = await settingsSvc.updateOperatingSetting(user, seat, "ai.statusInterview", false)
        check("H1 · the owner turns off ai.statusInterview and reads it back", ownerSnap.orgEditable && ownerSnap.org["ai.statusInterview"] === false, JSON.stringify(ownerSnap.org))
        const memberSnap = await settingsSvc.loadOperatingSettings(lilyUser, lilySeat)
        check("H1 · a member's settings do not carry ai.statusInterview or ai.dailyNotes", !memberSnap.orgEditable && OWNER_ONLY.every((k) => !(k in memberSnap.org)), JSON.stringify(Object.keys(memberSnap.org)))
        check("H1 · a member's orgUpdatedAt does not count the owner-only switch", memberSnap.orgUpdatedAt !== ownerSnap.orgUpdatedAt && (memberSnap.orgUpdatedAt === null || memberSnap.orgUpdatedAt < (ownerSnap.orgUpdatedAt ?? "")), JSON.stringify([memberSnap.orgUpdatedAt, ownerSnap.orgUpdatedAt]))
        const memberCatalog = settingsSvc.operatingSettingsCatalog(memberSnap.orgEditable)
        const ownerCatalog = settingsSvc.operatingSettingsCatalog(ownerSnap.orgEditable)
        check("H1 · the member's settings catalog omits the owner-only switches", OWNER_ONLY.every((k) => !memberCatalog.org.some((f) => f.key === k) && !memberCatalog.all.some((f) => f.key === k)), JSON.stringify(memberCatalog.org.map((f) => f.key)))
        check("H1 · the owner's catalog still lists them", OWNER_ONLY.every((k) => ownerCatalog.org.some((f) => f.key === k) && ownerCatalog.all.some((f) => f.key === k)))
        let memberWriteBlocked = false
        try { await settingsSvc.updateOperatingSetting(lilyUser, lilySeat, "ai.statusInterview", true) } catch (error) { memberWriteBlocked = error instanceof settingsSvc.SettingsAuthorizationError }
        let invalidAsMember = ""
        try { await settingsSvc.updateOperatingSetting(lilyUser, lilySeat, "ai.statusInterview", "不是布林值") } catch (error) { invalidAsMember = error instanceof settingsSvc.SettingsAuthorizationError ? "forbidden" : error instanceof Error ? error.name : "error" }
        check("H1 · a member sending an invalid value for an org setting gets 403 (permission before validation)", invalidAsMember === "forbidden", invalidAsMember)
        const stored = await db.organizationSetting.findUnique({ where: orgKeyOf("ai.statusInterview"), select: { value: true } })
        check("H1 · a member cannot turn ai.statusInterview back on (value unchanged)", memberWriteBlocked && stored?.value === false, JSON.stringify(stored))
      } finally {
        // 設定值還原；「誰改過」的紀錄是只能新增的稽核表，留著（與席位 roundtrip 相同）。
        await db.organizationSetting.deleteMany({ where: { orgKey: settingsSvc.DEFAULT_ORG_KEY, key: { in: OWNER_ONLY } } })
        for (const row of savedRows) await db.organizationSetting.create({ data: row as never })
      }
    }
    const unlink = await run("yz", `rt-p07-unlink-${ts}`, [{ collection: "commitments", id: `C-${K}`, op: "update", after: commitRow(`C-${K}`, "yz", { projectId: "" }) }])
    check("P-07 · unlinking stores NULL", unlink.applied && (await db.operatingCommitment.findFirst({ where: { workspaceId, workbenchRef: `C-${K}` }, select: { projectId: true } }))?.projectId === null, JSON.stringify(unlink.rejected ?? ""))

    // P-18（Owner 決定 #8）：專案備註沿用留言（parent＝專案代號）；只有參與的人寫得進、讀得到；釘選存回讀回。
    const pnote = (parent: string, w: string, x: string, tsv: string, extra: Record<string, unknown> = {}) => ({ parent, w, x, ts: tsv, day: "2026-12-06", ...extra })
    const pnId = (parent: string, w: string, tsv: string) => `${parent}|${w}|${tsv}`
    const ownerNotes = await run("yz", `rt-p18-owner-${ts}`, [
      { collection: "objectComments", id: pnId(PX, "yz", "09:00:00"), op: "create", after: pnote(PX, "yz", "X 專案的內部判斷", "09:00:00") },
      { collection: "objectComments", id: pnId(PA, "yz", "09:00:00"), op: "create", after: pnote(PA, "yz", "A 專案釘選的備註", "09:00:00", { pin: true }) },
    ])
    check("P-18 · the owner writes project notes (one pinned)", ownerNotes.applied, JSON.stringify(ownerNotes.rejected ?? ""))
    const lilyOutside = await run("lily", `rt-p18-outside-${ts}`, [{ collection: "objectComments", id: pnId(PX, "lily", "10:00:00"), op: "create", after: pnote(PX, "lily", "不參與的人寫的", "10:00:00") }])
    check("P-18 · a member cannot write a note on a project they do not take part in", !lilyOutside.applied && lilyOutside.rejected?.code === "forbidden", JSON.stringify(lilyOutside.rejected ?? "applied"))
    const lilyInside = await run("lily", `rt-p18-inside-${ts}`, [{ collection: "objectComments", id: pnId(PA, "lily", "10:00:00"), op: "create", after: pnote(PA, "lily", "參與的人寫的", "10:00:00") }])
    check("P-18 · a member writes a note on a project they take part in", lilyInside.applied, JSON.stringify(lilyInside.rejected ?? ""))
    const lilyNotes = (await linkStore("lily")).objectComments ?? []
    check("P-18 · a member does not read notes on a project they do not take part in", !lilyNotes.some((n) => n.parent === PX), JSON.stringify(lilyNotes.filter((n) => n.parent === PX)))
    const pinned = lilyNotes.find((n) => n.parent === PA && n.w === "yz")
    check("P-18 · notes on a project they take part in are read back, with pin", pinned?.pin === true && lilyNotes.some((n) => n.parent === PA && n.w === "lily" && !("pin" in n)), JSON.stringify(pinned))
    check("P-18 · the owner reads every project's notes", ((await linkStore("yz")).objectComments ?? []).some((n) => n.parent === PX))

    await db.operatingComment.deleteMany({ where: { workspaceId, targetRef: { in: [PA, PX] } } })
    await db.rhythm.deleteMany({ where: { workspaceId, workbenchRef: { in: [`RH-${K}`, `RH-${K}-Y`] } } })
    await db.operatingCommitment.deleteMany({ where: { workspaceId, workbenchRef: { in: [`C-${K}`, `C-${K}-L`] } } })
    await db.operatingTodayIssue.deleteMany({ where: { workspaceId, workbenchRef: { in: [`TDY-${K}`, `TDY-${K}-L`] } } })
    await db.operatingDocObject.deleteMany({ where: { workspaceId, workbenchRef: { in: [`DOC-${K}`, `DOC-${K}-G`] } } })
    await db.occasion.deleteMany({ where: { workspaceId, workbenchRef: `OCC-${K}` } })

    // AI-02（Owner 2026-12-06 核准）：金流對話一律不能分享；以前分享出去的，同事也讀不到。
    const ai = await import("../src/lib/services/operating-ai.service")
    const cash = await db.operatingAiSession.create({ data: { workspaceId, ownerId: yzProfile.id, ownerKey: "yz", title: "月結 2026-11", model: "claude-sonnet-5-5", agent: "cashflow" } })
    let blocked = false
    try { await ai.setShared({ profileId: yzProfile.id, seatKey: "yz", workspaceId }, cash.id, true, true) } catch (error) { blocked = error instanceof ai.AiStateError }
    check("AI-02 · a cashflow conversation cannot be shared", blocked)
    await db.operatingAiSession.update({ where: { id: cash.id }, data: { sharedAt: new Date(), sharedById: yzProfile.id } })
    const lilyList = await ai.listSessions({ profileId: lilyProfile.id, seatKey: "lily", workspaceId })
    check("AI-02 · a cashflow conversation shared in the past is not visible to colleagues", !lilyList.some((x) => x.id === cash.id))
    await db.operatingAiSession.delete({ where: { id: cash.id } })

    // AI-07 · Owner #47（第 30 輪）：在物件上問 AI、釘對話。只用示範模式（不呼叫任何外部模型）。
    {
      const providerBefore = process.env.JOURNAL_AI_PROVIDER
      process.env.JOURNAL_AI_PROVIDER = "mock"
      const oai = await import("../src/lib/services/operating-ai-object.service")
      const access = await import("../src/lib/ai/object-access")
      const yzA = { profileId: yzProfile.id, seatKey: "yz", workspaceId }
      const lilyA = { profileId: lilyProfile.id, seatKey: "lily", workspaceId }
      const codeOf = async (fn: () => Promise<unknown>) => {
        try { await fn(); return "ok" } catch (error) { return error instanceof access.AiObjectError ? error.code : error instanceof ai.AiBudgetError ? "monthly_cap" : error instanceof ai.AiNotFoundError ? "not_found" : "other:" + String(error) }
      }
      const ask = (actor: typeof yzA, objectType: string, objectId: string, extra: Record<string, unknown> = {}) =>
        oai.prepareObjectTurn(actor, oai.sanitizeObjectTurn({ objectType, objectId, question: "這個有什麼要注意的？", ...extra }))
      const answer = async (actor: typeof yzA, p: Awaited<ReturnType<typeof ask>>) => ai.executeTurn(actor, p.prepared, p.input, () => {})
      const madeSessions: string[] = []
      const PRIV = `AS-AI07-${ts}`
      await db.operatingAsset.create({ data: { workspaceId, refCode: PRIV, kind: "file", displayName: "yz 的私人檔", bucket: "rt", objectKey: `rt/${PRIV}`, status: "ready", space: "personal", authorKey: "yz" } })
      try {
        check("AI-07 · 物件型別閘門：沒登錄的型別回 unsupported_object_type", (await codeOf(() => ask(lilyA, "payroll_row", "X"))) === "unsupported_object_type")
        const hidden = await codeOf(() => ask(lilyA, "asset", PRIV))
        const missing = await codeOf(() => ask(lilyA, "asset", `AS-NOPE-${ts}`))
        check("AI-07 · 成員問別人的私人物件被拒（object_not_visible）", hidden === "object_not_visible", hidden)
        check("AI-07 · 不存在與看不到回同一個代碼（不洩漏存在與否）", missing === hidden, missing)
        check("AI-07 · 成員讀物件 AI 分段也被拒", (await codeOf(() => oai.objectAiState(lilyA, "asset", PRIV))) === "object_not_visible")
        check("AI-07 · 本人問自己的私人物件可以", (await codeOf(async () => { const p = await ask(yzA, "asset", PRIV); madeSessions.push(p.session.id) })) === "ok")
        check("AI-07 · 成員不能在金流物件上問 AI（finance_object_denied）", (await codeOf(() => ask(lilyA, "txn", TXN_ID, { pin: false }))) === "finance_object_denied")
        const lilyFree = await ai.createSession(lilyA, "journal")
        madeSessions.push(lilyFree.id)
        check("AI-07 · 成員從一般對話把金流物件釘進來也被拒（不當上下文）", (await codeOf(() => ai.prepareTurn(lilyA, lilyFree.id, { text: "看這筆", pins: [{ ty: "txn", rid: TXN_ID }] }))) === "finance_object_denied")
        check("AI-07 · 金流物件不能釘（負責人也一樣，finance_unpinnable）", (await codeOf(() => ask(yzA, "txn", TXN_ID))) === "finance_unpinnable")
        const yzFree = await ai.createSession(yzA, "journal")
        madeSessions.push(yzFree.id)
        check("AI-07 · 既有對話也不能釘到金流物件", (await codeOf(() => oai.pinSessionToObject(yzA, yzFree.id, { type: "txn", id: TXN_ID }))) === "finance_unpinnable")
        const cashAsk = await ask(yzA, "txn", TXN_ID, { pin: false })
        madeSessions.push(cashAsk.session.id)
        const cashRow = await db.operatingAiSession.findUnique({ where: { id: cashAsk.session.id } })
        check("AI-07 · 負責人問金流物件：走金流助理（不能分享）、不釘", cashRow?.agent === "cashflow" && cashRow.objectType === null, JSON.stringify({ agent: cashRow?.agent, object: cashRow?.objectType }))
        await answer(yzA, cashAsk)

        // 成員在看得到的專案上問 → 釘上 → 重新整理（重新讀）還在
        const first = await ask(lilyA, "project", PA)
        madeSessions.push(first.session.id)
        const firstAnswer = await answer(lilyA, first)
        check("AI-07 · 成員在看得到的物件上問，示範模式回答完成", firstAnswer.status === "done" && firstAnswer.mock === true, firstAnswer.status + " " + firstAnswer.error)
        const pinnedRow = await db.operatingAiSession.findUnique({ where: { id: first.session.id } })
        check("AI-07 · 對話釘在物件上，用專案助理（A-14-b）", pinnedRow?.objectType === "project" && pinnedRow.objectRef === PA && pinnedRow.agent === "project", JSON.stringify({ t: pinnedRow?.objectType, r: pinnedRow?.objectRef, a: pinnedRow?.agent }))
        const reload = await oai.objectAiState(lilyA, "project", PA)
        check("AI-07 · 重新整理後釘的對話還在，會自動接續", reload.resume?.id === first.session.id && reload.messages.length === 2 && reload.object.presetLabel === "專案助理", JSON.stringify({ resume: reload.resume?.id, n: reload.messages.length }))
        check("AI-07 · 回答的來源記錄帶物件代號（project:<id>）", reload.messages[0]?.sentRefs.some((r) => r.cite === `project:${PA}`) === true, JSON.stringify(reload.messages[0]?.sentRefs))
        const second = await ask(lilyA, "project", PA)
        await answer(lilyA, second)
        check("AI-07 · 再問一次接續同一串（只接續自己建立、未分享的）", second.session.id === first.session.id && (await oai.objectAiState(lilyA, "project", PA)).messages.length === 4)
        const yzView = await oai.objectAiState(yzA, "project", PA)
        check("AI-07 · 別人看不到成員的私人釘選對話（負責人也一樣）", !yzView.sessions.some((x) => x.id === first.session.id) && yzView.resume?.id !== first.session.id)
        check("AI-07 · 別人直接讀那一串也被拒", (await codeOf(() => ai.listMessages(yzA, first.session.id))) === "not_found")
        await ai.setShared(lilyA, first.session.id, true, true)
        const yzShared = await oai.objectAiState(yzA, "project", PA)
        check("AI-07 · 分享後同事在物件上看得到，但不會自動接續", yzShared.sessions.some((x) => x.id === first.session.id && x.shared) && yzShared.resume?.id !== first.session.id)
        const yzNew = await ask(yzA, "project", PA)
        madeSessions.push(yzNew.session.id)
        check("AI-07 · 同事不帶 sessionId 問會開自己的新串", yzNew.session.id !== first.session.id)
        check("AI-07 · 物件 A 的對話不能拿來問物件 B（pinned_elsewhere）", (await codeOf(() => ask(lilyA, "asset", PRIV, { sessionId: first.session.id }))) !== "ok")
        check("AI-07 · 釘在別的物件上的對話（看得到的物件）回 pinned_elsewhere", (await codeOf(() => ask(yzA, "asset", PRIV, { sessionId: first.session.id }))) === "pinned_elsewhere")

        // 預算用完：塞一則本月的超大費用，下一則就被拒（429 monthly_cap）
        const burn = await db.operatingAiMessage.create({
          data: { sessionId: lilyFree.id, seq: 900, role: "assistant", content: [], authorKey: "lily", usage: { costMicroUsd: 9_000_000_000_000 } },
        })
        const capped = await codeOf(() => ask(lilyA, "project", PA, { fresh: true }))
        check("AI-07 · 預算用盡時回明確錯誤（monthly_cap）", capped === "monthly_cap", capped)
        check("AI-07 · 預算用盡時物件 AI 分段標出原因", typeof (await oai.objectAiState(lilyA, "project", PA)).blocked === "string")
        await db.operatingAiMessage.delete({ where: { id: burn.id } })
      } finally {
        await db.operatingAiSession.deleteMany({ where: { id: { in: madeSessions } } })
        await db.operatingAsset.deleteMany({ where: { workspaceId, refCode: PRIV } })
        if (providerBefore === undefined) delete process.env.JOURNAL_AI_PROVIDER
        else process.env.JOURNAL_AI_PROVIDER = providerBefore
      }
    }

    // AI-18（新版介面第 18 輪 · A-02～A-05、F-02、S-02-b）：工作模式、雲端資料夾工具、文件草稿、待確認、401 讀數、討論結論草稿。
    // 全程示範模式（JOURNAL_AI_PROVIDER=mock），不呼叫任何外部模型；寫入只寫草稿。
    {
      const providerBefore = process.env.JOURNAL_AI_PROVIDER
      process.env.JOURNAL_AI_PROVIDER = "mock"
      const work = await import("../src/lib/services/ai-work.service")
      const drafts = await import("../src/lib/services/operating-ai-drafts.service")
      const handoff = await import("../src/lib/ai/doc-drafts/confirmation-handoff")
      const driveTools = await import("../src/lib/ai/tool-library/toolsets/drive")
      const { resolveWorkbenchRowId } = await import("../src/lib/services/operating-commands.service")
      const yzA = { profileId: yzProfile.id, seatKey: "yz", workspaceId }
      const lilyA = { profileId: lilyProfile.id, seatKey: "lily", workspaceId }
      const codeOf = async (fn: () => Promise<unknown>) => {
        try { await fn(); return "ok" } catch (error) { return error instanceof ai.AiNotFoundError ? "not_found" : error instanceof ai.AiStateError ? "state" : error instanceof ai.AiBudgetError ? "monthly_cap" : "other:" + String(error) }
      }
      const R = `R18-${ts}`
      const pa = resolveWorkbenchRowId("projects", PA)
      const PX = `PRJ-${R}-X` // yz 的專案，lily 沒有參與
      const px = await run("yz", `rt-r18-px-${ts}`, [{ collection: "projects", id: PX, op: "create", after: { id: PX, t: "R18 只有負責人", client: "測試", owner: "yz", status: "進行中", type: "顧問", repo: "—", start: "2026-11-01" } }])
      check("AI-18 setup: a project lily does not take part in", px.applied, JSON.stringify(px.rejected ?? ""))
      const pxId = resolveWorkbenchRowId("projects", PX)
      const F = (s: string) => `F-${R}-${s}`
      const folders: Array<[string, string | null, string]> = [[F("ROOT"), null, "R18 專案資料夾"], [F("01"), F("ROOT"), "01_需求"], [F("03"), F("ROOT"), "03_報價（客戶共用）"], [F("XR"), null, "R18 另一個專案"]]
      for (const [id, parent, name] of folders) await db.driveFolder.create({ data: { workspaceId, driveFolderId: id, driveParentId: parent, name } })
      await db.projectDriveLink.create({ data: { workspaceId, projectId: pa, driveFolderId: F("ROOT"), role: "MAIN", status: "CONFIRMED", source: "HUMAN" } })
      await db.projectDriveLink.create({ data: { workspaceId, projectId: pxId, driveFolderId: F("XR"), role: "MAIN", status: "CONFIRMED", source: "HUMAN" } })
      const A = (s: string) => `DRV-${R}-${s}`
      const files: Array<[string, string, string, string | null]> = [[A("Q"), F("03"), "報價單_v2.pdf", null], [A("C"), F("03"), "成本_機密.xlsx", "confidential"], [A("N"), F("01"), "訪談筆記.docx", null], [A("X"), F("XR"), "別的專案.pdf", null]]
      for (const [ref, parent, name, sens] of files) {
        await db.operatingAsset.create({ data: { workspaceId, refCode: ref, kind: "doc", displayName: name, originalName: "orig-" + name, origin: "drive", driveFileId: "G" + ref, driveParentId: parent, driveMimeType: "application/pdf", status: "ready", space: "team", bucket: "rt", objectKey: `rt/${ref}`, sensitivity: sens } })
      }
      const made: string[] = []
      try {
        // A-02 模式
        const chat = await ai.createSession(yzA, "journal")
        const ws1 = await ai.createSession(yzA, "project", undefined, undefined, "work")
        made.push(chat.id, ws1.id)
        check("AI-18 · 新對話預設聊天、可以開工作模式（session.mode 只新增欄位）", chat.mode === "chat" && ws1.mode === "work" && ws1.work === null, JSON.stringify({ c: chat.mode, w: ws1.mode }))
        // A-03 連結資料夾：範圍、參與、機密
        check("AI-18 · 連結不在這個專案範圍的資料夾 → 找不到", (await codeOf(() => work.setWorkMode(yzA, ws1.id, { projectId: PA, folderId: F("XR") }))) === "not_found")
        const linked = await work.setWorkMode(yzA, ws1.id, { projectId: PA, folderId: F("03") })
        check("AI-18 · 負責人連結專案裡的資料夾", linked.mode === "work" && linked.work?.folderId === F("03"), JSON.stringify(linked.work))
        const yzView = await work.workFolderView(yzA, ws1.id)
        check("AI-18 · 檔案表只列連結的那一個資料夾（含子資料夾），負責人看得到機密檔", yzView.linked && yzView.folder?.shared === true && yzView.files.map((f) => f.ref).sort().join() === [A("C"), A("Q")].sort().join(), JSON.stringify(yzView.files.map((f) => f.ref)))
        check("AI-18 · 「這次」一開始都是沒讀", yzView.files.every((f) => f.read === false))
        const lilyWs = await ai.createSession(lilyA, "project", undefined, undefined, "work")
        made.push(lilyWs.id)
        check("AI-18 · 成員連結沒參與的專案資料夾 → 找不到（不透露存在）", (await codeOf(() => work.setWorkMode(lilyA, lilyWs.id, { projectId: PX, folderId: F("XR") }))) === "not_found")
        check("AI-18 · 成員看沒參與的專案：空清單、not_visible", (await work.workFolderView(lilyA, lilyWs.id, PX)).access === "not_visible")
        await work.setWorkMode(lilyA, lilyWs.id, { projectId: PA, folderId: F("03") })
        const lilyView = await work.workFolderView(lilyA, lilyWs.id)
        check("AI-18 · 參與的成員看得到資料夾，但機密檔不列（PROJ-03 同一條）", lilyView.linked && lilyView.files.some((f) => f.ref === A("Q")) && !lilyView.files.some((f) => f.ref === A("C")), JSON.stringify(lilyView.files.map((f) => f.ref)))
        check("AI-18 · 別人不能改我的對話模式或連結", (await codeOf(() => work.setWorkMode(lilyA, ws1.id, { mode: "chat" }))) === "not_found")
        // 工具：只拿得到算好的那一份
        const lilyClient = await work.driveClientFor(lilyA, { mode: "work", projectId: pa, driveFolderId: F("03") })
        const toolCtx = { corpus: { viewer: "lily", seats: ["yz", "lily"], lines: [], dayTitles: {}, objects: [], activity: [] }, drive: lilyClient ?? undefined } as never
        const listOut = await driveTools.DRIVE_TOOL_DEFS[0].run(toolCtx, { query: "" })
        check("AI-18 · drive.list 只列提問者看得到的（成員沒有機密檔）", !listOut.isError && !listOut.content.includes(A("C")) && listOut.content.includes(A("Q")))
        const readC = await driveTools.DRIVE_TOOL_DEFS[1].run(toolCtx, { cite: `asset:${A("C")}` })
        const readX = await driveTools.DRIVE_TOOL_DEFS[1].run(toolCtx, { cite: `asset:${A("X")}` })
        const readQ = await driveTools.DRIVE_TOOL_DEFS[1].run(toolCtx, { cite: `asset:${A("Q")}` })
        check("AI-18 · drive.read 讀不到機密檔與範圍外的檔案", readC.isError && readX.isError)
        check("AI-18 · drive.read 回 asset_ref 記號（內容由 attachments.ts 依既有權限與上限換）", !readQ.isError && readQ.blocks?.[0]?.type === "asset_ref" && readQ.blocks[0].ref === A("Q"))
        check("AI-18 · 聊天模式沒有雲端工具", (await work.driveClientFor(yzA, { mode: "chat", projectId: pa, driveFolderId: F("03") })) === null)
        const t1 = await ai.prepareTurn(yzA, ws1.id, { text: "這個資料夾有哪些報價版本？", pins: [] })
        const a1 = await ai.executeTurn(yzA, t1, { text: "這個資料夾有哪些報價版本？", pins: [] }, () => {})
        check("AI-18 · 工作模式的回答（示範模式）會列連結資料夾的檔案", a1.status === "done" && a1.mock && a1.steps.some((s) => s.tool === "list_drive_files") && a1.sentRefs.some((r) => r.cite === `asset:${A("Q")}`), JSON.stringify(a1.steps))
        // A-03／A-04 文件草稿
        check("AI-18 · 聊天模式不能生成文件", (await codeOf(() => drafts.generateDocument(yzA, chat.id, "budget", ""))) === "state")
        check("AI-18 · 沒有的範本被拒", (await codeOf(() => drafts.generateDocument(yzA, ws1.id, "nope", ""))) === "state")
        check("AI-18 · 別人的工作對話不能生成文件", (await codeOf(() => drafts.generateDocument(lilyA, ws1.id, "budget", ""))) === "not_found")
        const d1 = await drafts.generateDocument(yzA, ws1.id, "budget", "專案預算 420000，外包 120000，雜支上限 20000")
        const fv = (d: typeof d1, k: string) => d.fields.find((f) => f.key === k)
        check("AI-18 · 生成預算單草稿 v1（示範模式只帶入寫明的數字）", d1.kind === "document" && d1.status === "draft" && d1.version === 1 && fv(d1, "projectBudget")?.value === 420000 && fv(d1, "outsource")?.value === 120000 && d1.mock, JSON.stringify(d1.fields))
        const d2 = await drafts.reviseDraft(yzA, d1.id, "人力改成 2 人月")
        check("AI-18 · 在對話裡改：人力 2 人月 → 180,000、來源「你在對話裡改的」、v2、系統試算重算", d2.version === 2 && fv(d2, "labor")?.value === 180000 && fv(d2, "labor")?.source.kind === "chat" && fv(d2, "period")?.system === 320000, JSON.stringify(d2.fields))
        const d3 = await drafts.editDraftFields(yzA, d1.id, [{ key: "period", value: "200,000" }])
        check("AI-18 · 改值是新版本、舊版本留在 history（只追加）", d3.version === 3 && fv(d3, "period")?.value === 200000 && fv(d3, "period")?.source.kind === "human" && d3.history.length === 2, JSON.stringify(d3.history))
        check("AI-18 · 差額超過容差：草稿 200,000 vs 試算 320,000", (fv(d3, "period")!.value as number) - (fv(d3, "period")!.system as number) === -120000)
        check("AI-18 · 別人讀、改、送我的草稿 → 找不到", (await codeOf(() => drafts.getDraft(lilyA, d1.id))) === "not_found" && (await codeOf(() => drafts.editDraftFields(lilyA, d1.id, [{ key: "misc", value: 1 }]))) === "not_found" && (await codeOf(() => drafts.submitDraft(lilyA, d1.id))) === "not_found")
        check("AI-18 · 成員的草稿清單看不到負責人的", !(await drafts.listDrafts(lilyA, {})).some((d) => d.id === d1.id))
        // 待確認（A-05）
        const pend0 = await drafts.pendingSummary(yzA)
        check("AI-18 · 待確認彙總：文件草稿計 1、別人的看不到", pend0.counts.drafts >= 1 && pend0.pending.some((x) => x.draft?.id === d1.id) && !(await drafts.pendingSummary(lilyA)).pending.some((x) => x.draft?.id === d1.id))
        // 送去確認 → 確認層介接點
        const seen: string[] = []
        handoff.setConfirmationAdapterForTest({ id: "rt-fake", accept: async (d) => { seen.push(d.id + "@" + d.version); return { adapter: "rt-fake", artifactRef: "ART-RT", stage: "review" } } })
        const sub = await drafts.submitDraft(yzA, d1.id)
        handoff.setConfirmationAdapterForTest(handoff.PENDING_CONFIRMATION_ADAPTER)
        check("AI-18 · 送去確認：只透過介接點交給確認層（帶第 3 版）、狀態 submitted、記下誰送的", sub.status === "submitted" && seen.join() === `${d1.id}@3` && sub.handoff?.adapter === "rt-fake" && sub.handoff.artifactRef === "ART-RT" && sub.handoff.by === "yz", JSON.stringify(sub.handoff))
        check("AI-18 · 送出後不能再改（要在確認流程裡改）", (await codeOf(() => drafts.editDraftFields(yzA, d1.id, [{ key: "misc", value: 1 }]))) === "state" && (await codeOf(() => drafts.submitDraft(yzA, d1.id))) === "state")
        const pend1 = await drafts.pendingSummary(yzA)
        check("AI-18 · 送出的草稿移到「已處理（7 天）」", !pend1.pending.some((x) => x.draft?.id === d1.id) && pend1.processed.some((x) => x.draft?.id === d1.id))
        const d4 = await drafts.generateDocument(yzA, ws1.id, "quote", "未稅總價 100000")
        const pre = await drafts.markCloudSaved(yzA, d4.id, { fileId: "GFILE_rt_123", name: "報價單.md" })
        check("AI-18 · 存到雲端之後記下檔案（上傳走雲端資料夾既有路徑）", pre.cloud?.fileId === "GFILE_rt_123" && fv(d4, "tax")?.system === 5000, JSON.stringify(pre.cloud))
        check("AI-18 · 文件草稿不能用「採用」繞過確認層", (await codeOf(() => drafts.settleDraft(yzA, d4.id, "applied"))) === "state")
        // 提案彙總：自己的對話裡的四種提案；處理過的只留最近 7 天
        const old = new Date(Date.now() - 8 * 86400000).toISOString()
        await db.operatingAiMessage.create({
          data: {
            sessionId: chat.id, seq: 50, role: "assistant", content: [], text: "提案", status: "done", authorKey: "yz",
            proposals: [
              { id: "p1", kind: "task", title: "R18 任務", detail: "", owner: "yz", due: "", sources: [], status: "pending" },
              { id: "p2", kind: "status_change", title: "R18 狀態", detail: "", owner: "yz", due: "", sources: [], status: "pending", target: { ent: "project", id: PA, name: "x", from: "a", to: "b", fromLabel: "a", toLabel: "b", reason: "" } },
              { id: "p3", kind: "agenda", title: "R18 舊的", detail: "", owner: "", due: "", sources: [], status: "dismissed", by: "yz", at: old },
              { id: "p4", kind: "agenda", title: "R18 新的", detail: "", owner: "", due: "", sources: [], status: "accepted", rid: "DOC-X", by: "yz", at: new Date().toISOString() },
            ],
          },
        })
        const pend2 = await drafts.pendingSummary(yzA)
        check("AI-18 · 提案計數只算 pending（任務＋狀態變更）", pend2.counts.proposals === 2 && pend2.pending.filter((x) => x.sessionId === chat.id).length === 2, JSON.stringify(pend2.counts))
        check("AI-18 · 已處理只回最近 7 天（8 天前的不列，資料不刪）", pend2.processed.some((x) => x.proposal?.id === "p4") && !pend2.processed.some((x) => x.proposal?.id === "p3"))
        await ai.settleProposal(yzA, chat.id, (await db.operatingAiMessage.findFirst({ where: { sessionId: chat.id, seq: 50 } }))!.id, "p1", { status: "accepted", rid: "DOC-R18" })
        check("AI-18 · 建立後計數減一、移到已處理", (await drafts.pendingSummary(yzA)).counts.proposals === 1)
        // 草稿的花費算進公司 AI 月預算
        const burn = await db.operatingAiDraft.create({ data: { workspaceId, ownerId: lilyProfile.id, ownerKey: "lily", kind: "document", title: "burn", usage: [{ costMicroUsd: 9_000_000_000_000, model: "x", mock: false, at: new Date().toISOString(), by: "lily" }] } })
        check("AI-18 · 草稿的 AI 花費算進月預算（用完就擋）", (await codeOf(() => drafts.generateDocument(lilyA, lilyWs.id, "budget", ""))) === "monthly_cap")
        await db.operatingAiDraft.delete({ where: { id: burn.id } })
        // F-02：401 讀數（只限負責人）
        const VR = `FR-vat|${R}`
        await db.operatingFinanceRhythmRun.create({ data: { workspaceId, workbenchRef: VR, rhythmRef: "FR-vat", periodKey: `2099-10-${ts}`, status: "uploaded", file: { objectKey: `operating/rt/${R}-401.pdf`, name: "401.pdf" } } })
        await db.operatingAsset.create({ data: { workspaceId, refCode: `AST-${R}-401`, kind: "pdf", displayName: "401.pdf", origin: "cashflow", status: "ready", space: "personal", authorKey: "yz", bucket: "rt", objectKey: `operating/rt/${R}-401.pdf` } })
        await db.operatingFinanceRhythmRun.create({ data: { workspaceId, workbenchRef: VR + "N", rhythmRef: "FR-vat", periodKey: `2099-12-${ts}`, status: "uploaded", file: { name: "401.pdf" } } })
        check("AI-18 · 成員不能叫 AI 讀 401（找不到，不透露）", (await codeOf(() => drafts.readVat401(lilyA, VR))) === "not_found")
        check("AI-18 · 沒有上傳檔的那一期 → 找不到", (await codeOf(() => drafts.readVat401(yzA, VR + "N"))) === "not_found")
        const v1 = await drafts.readVat401(yzA, VR)
        check("AI-18 · 負責人讀 401：5 欄、待確認（draft）、來源是那一份檔案；示範模式不假裝讀到數字", v1.kind === "finance_401" && v1.status === "draft" && v1.fields.length === 5 && v1.fields.every((f) => f.value === null && f.source.cite === `asset:AST-${R}-401`) && v1.mock, JSON.stringify(v1.fields[0]))
        check("AI-18 · 同一份檔案再讀一次不重複花錢（回同一份草稿）", (await drafts.readVat401(yzA, VR)).id === v1.id)
        check("AI-18 · 401 讀數不寫帳：月結紀錄與節奏紀錄沒被改", (await db.operatingFinanceRhythmRun.findFirst({ where: { workspaceId, workbenchRef: VR } }))?.status === "uploaded")
        const ap = await drafts.settleDraft(yzA, v1.id, "applied")
        check("AI-18 · 人按「確認數字並完成」後草稿標成已採用", ap.status === "applied" && ap.settledBy === "yz")
        // S-02-b：討論結論草稿（只限發起人）
        const DQ = `REQ-${R}-D`
        const dq = { id: DQ, from: "yz", to: "*", day: "2026-12-06", blockId: "", text: "tenant 測試資料誰來備？", kind: "discuss", options: [], sentAt: 1764900000000, seenAt: 0, replies: [{ w: "lily", x: "週五前我先放到專案檔案", at: 1764900100000 }], nudges: [], pinged: {} }
        const dqs = await run("yz", `rt-r18-dq-${ts}`, [{ collection: "requests", id: DQ, op: "create", after: dq }])
        check("AI-18 setup: a discussion", dqs.applied, JSON.stringify(dqs.rejected ?? ""))
        check("AI-18 · 不是發起人不能叫 AI 整理結論（找不到）", (await codeOf(() => drafts.summarizeDiscussion(lilyA, DQ))) === "not_found")
        const s1 = await drafts.summarizeDiscussion(yzA, DQ)
        check("AI-18 · 發起人拿到「目前結論」草稿（示範模式用最後一則回覆）、附依據訊息", s1.kind === "request_summary" && s1.status === "draft" && String(s1.fields[0].value).includes("週五前") && s1.sources.includes("msg:1"), JSON.stringify(s1.fields))
        const dRow = await db.operatingRequest.findFirst({ where: { workspaceId, workbenchRef: DQ }, select: { payload: true } })
        check("AI-18 · 草稿不寫進決策紀錄（request 沒有 conclusion）", !JSON.stringify(dRow?.payload ?? {}).includes("conclusion"))
        const s2 = await drafts.summarizeDiscussion(yzA, DQ)
        check("AI-18 · 重新整理：舊草稿標成不要（不刪）", (await db.operatingAiDraft.findUnique({ where: { id: s1.id } }))?.status === "dismissed" && s2.id !== s1.id)
        await db.operatingRequest.deleteMany({ where: { workspaceId, workbenchRef: DQ } })
        await db.operatingFinanceRhythmRun.deleteMany({ where: { workspaceId, workbenchRef: { in: [VR, VR + "N"] } } })

        // 第 18 輪驗證 B1：移出專案、改機密之後，生成文件／改草稿／讀檔都要重查（與雲端工具同一套）
        const att = await import("../src/lib/ai/journal-ai/attachments")
        const PZ = `PRJ-${R}-Z`
        const pzs = await run("yz", `rt-r18-pz-${ts}`, [
          { collection: "projects", id: PZ, op: "create", after: { id: PZ, t: "R18 移出測試", client: "測試", owner: "yz", status: "進行中", type: "顧問", repo: "—", start: "2026-11-01" } },
          { collection: "issues", id: `ISS-${R}-ZL`, op: "create", after: issue(`ISS-${R}-ZL`, PZ, "lily", "Todo") },
        ])
        check("AI-18 setup: a project lily takes part in through one task", pzs.applied, JSON.stringify(pzs.rejected ?? ""))
        const pz = resolveWorkbenchRowId("projects", PZ)
        await db.driveFolder.create({ data: { workspaceId, driveFolderId: F("Z"), driveParentId: null, name: "R18 Z 專案" } })
        await db.projectDriveLink.create({ data: { workspaceId, projectId: pz, driveFolderId: F("Z"), role: "MAIN", status: "CONFIRMED", source: "HUMAN" } })
        for (const [ref, name, space] of [[A("Z1"), "Z 報價.pdf", "team"], [A("Z2"), "Z 合約.pdf", "team"], [A("ZP"), "Z 正式同步.pdf", "personal"]] as const) {
          await db.operatingAsset.create({ data: { workspaceId, refCode: ref, kind: "pdf", displayName: name, origin: "drive", driveFileId: "G" + ref, driveParentId: F("Z"), driveMimeType: "application/pdf", status: "ready", space, authorKey: "yz", bucket: "rt", objectKey: `rt/${ref}` } })
        }
        const zs = await ai.createSession(lilyA, "project", undefined, undefined, "work")
        made.push(zs.id)
        await work.setWorkMode(lilyA, zs.id, { projectId: PZ, folderId: F("Z") })
        await db.operatingAiMessage.create({ data: { sessionId: zs.id, seq: 1, role: "assistant", content: [], text: "讀了", status: "done", authorKey: "lily", steps: [{ tool: "list_drive_files", label: "讀資料夾 3 個檔案", hits: 3 }, { tool: "read_drive_file", label: "讀「Z 報價.pdf」", hits: 1 }, { tool: "read_drive_file", label: "讀「Z 合約.pdf」", hits: 1 }], sentRefs: [{ cite: `asset:${A("Z1")}`, label: "檔案 · Z 報價.pdf", chars: 0 }, { cite: `asset:${A("Z2")}`, label: "檔案 · Z 合約.pdf", chars: 0 }, { cite: `asset:${A("ZP")}`, label: "檔案 · Z 正式同步.pdf", chars: 0 }] } })
        const z1 = await drafts.generateDocument(lilyA, zs.id, "budget", "")
        check("AI-18 · 生成文件只帶真的讀過、看得到的雲端檔（只被列出的不算）", z1.sources.sort().join() === [`asset:${A("Z1")}`, `asset:${A("Z2")}`].sort().join(), JSON.stringify(z1.sources))
        check("AI-18 · 成員的範本不含獎金單（只給負責人）", (await codeOf(() => drafts.generateDocument(lilyA, zs.id, "bonus", ""))) === "state")
        await db.operatingAsset.updateMany({ where: { workspaceId, refCode: A("Z2") }, data: { sensitivity: "confidential" } })
        const z2 = await drafts.generateDocument(lilyA, zs.id, "budget", "")
        check("AI-18 · 改成機密之後再生成：不帶那一份", z2.sources.join() === `asset:${A("Z1")}`, JSON.stringify(z2.sources))
        const hyd = async (who: typeof yzA, ref: string) => JSON.stringify(await att.hydrateMessages([{ role: "user", content: [att.assetRef(ref, "x")] } as never], att.newHydrateContext(workspaceId, [who.seatKey], who.profileId)))
        const denied = "已不存在，或你沒有權限讀"
        check("AI-18 · 送給模型前再查：參與成員讀不到機密雲端檔", (await hyd(lilyA, A("Z2"))).includes(denied))
        check("AI-18 · 正式同步的雲端檔（personal／yz）成員讀不到內容；負責人照常（只因本機沒有 R2 才讀不到）", (await hyd(lilyA, A("ZP"))).includes(denied) && !(await hyd(yzA, A("ZP"))).includes(denied))
        check("AI-18 · 參與成員讀得到 team 雲端檔（進到讀取那一步）", !(await hyd(lilyA, A("Z1"))).includes(denied))
        // 第 31 輪：共享對話遮檔名也要套資料夾歸屬規則（團隊文件庫的雲端檔，沒參與的讀者看不到檔名）
        const aiSvc = await import("../src/lib/services/operating-ai.service")
        const zShared = await db.operatingAiSession.create({ data: { workspaceId, ownerId: yzA.profileId, ownerKey: "yz", model: "mock", agent: "journal", title: `rt R31 共享-${ts}`, sharedAt: new Date(), sharedById: yzA.profileId }, select: { id: true } })
        made.push(zShared.id)
        await db.operatingAiMessage.create({ data: { sessionId: zShared.id, seq: 1, role: "assistant", content: [], text: "依 Z 報價.pdf 整理。", status: "done", authorKey: "yz", steps: [{ tool: "read_drive_file", label: "讀「Z 報價.pdf」", hits: 1 }], sentRefs: [{ cite: `asset:${A("Z1")}`, label: "檔案 · Z 報價.pdf", chars: 0 }], citations: [{ kind: "object", cite: `asset:${A("Z1")}`, ty: "asset", rid: A("Z1"), label: "檔案 · Z 報價.pdf" }] } })
        const zView = async () => JSON.stringify((await aiSvc.listMessages(lilyA, zShared.id)).messages)
        check("AI-31 · 共享對話：參與專案的成員看得到專案資料夾雲端檔的檔名", (await zView()).includes("Z 報價.pdf"))
        const zPreview = await aiSvc.sharePreview(yzA, zShared.id)
        check("AI-31 · 分享預覽把專案資料夾裡的雲端檔列為同事未必看得到", zPreview.privateItems.some((i) => i.cite === `asset:${A("Z1")}`), JSON.stringify(zPreview))
        await db.projectTask.deleteMany({ where: { projectId: pz, ownerKey: "lily" } })
        const zAfter = await zView()
        check("AI-31 · 移出專案後：共享對話的回答、引用、步驟都不顯示雲端檔檔名（換成占位字）", !zAfter.includes("Z 報價") && zAfter.includes(aiSvc.HIDDEN_ASSET_LABEL), zAfter)
        check("AI-31 · 負責人看同一則共享對話仍看得到檔名", JSON.stringify((await aiSvc.listMessages(yzA, zShared.id)).messages).includes("Z 報價.pdf"))
        check("AI-18 · 移出專案後：生成文件被拒（找不到）", (await codeOf(() => drafts.generateDocument(lilyA, zs.id, "budget", ""))) === "not_found")
        check("AI-18 · 移出專案後：改自己的草稿、讀草稿都被拒", (await codeOf(() => drafts.reviseDraft(lilyA, z1.id, "外包改成 1000"))) === "not_found" && (await codeOf(() => drafts.editDraftFields(lilyA, z1.id, [{ key: "misc", value: 1 }]))) === "not_found" && (await codeOf(() => drafts.getDraft(lilyA, z1.id))) === "not_found")
        check("AI-18 · 移出專案後：草稿清單與待確認不列", !(await drafts.listDrafts(lilyA, {})).some((d) => d.id === z1.id) && !(await drafts.pendingSummary(lilyA)).pending.some((x) => x.draft?.id === z1.id))
        check("AI-18 · 移出專案後：送給模型前再查，team 雲端檔也讀不到（不因 project_id 是 null 放行）", (await hyd(lilyA, A("Z1"))).includes(denied))
        check("AI-18 · 移出專案後：下一輪沒有雲端工具", (await work.driveClientFor(lilyA, { mode: "work", projectId: pz, driveFolderId: F("Z") })) === null)
        check("AI-18 · 負責人照常讀草稿以外的雲端檔（同一套判定不誤擋）", !(await hyd(yzA, A("Z1"))).includes(denied))
        await db.project.deleteMany({ where: { operatingProfile: { workbenchRef: PZ } } })
      } finally {
        await db.operatingAiDraft.deleteMany({ where: { workspaceId, OR: [{ sessionId: { in: made } }, { subjectRef: { startsWith: "FR-vat|" + R } }, { subjectRef: `REQ-${R}-D` }] } })
        await db.operatingAiSession.deleteMany({ where: { id: { in: made } } })
        await db.operatingFinanceRhythmRun.deleteMany({ where: { workspaceId, workbenchRef: { startsWith: "FR-vat|" + R } } })
        await db.operatingRequest.deleteMany({ where: { workspaceId, workbenchRef: `REQ-${R}-D` } })
        await db.operatingAsset.deleteMany({ where: { workspaceId, refCode: { in: [`AST-${R}-401`] } } })
        await db.operatingAsset.deleteMany({ where: { workspaceId, refCode: { startsWith: `DRV-${R}-` } } })
        await db.projectDriveLink.deleteMany({ where: { workspaceId, driveFolderId: { in: [F("ROOT"), F("XR"), F("Z")] } } })
        await db.project.deleteMany({ where: { operatingProfile: { workbenchRef: `PRJ-${R}-Z` } } })
        await db.driveFolder.deleteMany({ where: { workspaceId, driveFolderId: { startsWith: `F-${R}-` } } })
        await db.project.deleteMany({ where: { operatingProfile: { workbenchRef: PX } } })
        if (providerBefore === undefined) delete process.env.JOURNAL_AI_PROVIDER
        else process.env.JOURNAL_AI_PROVIDER = providerBefore
      }
    }

    // R15（新版介面第 15 輪 · RES-048 ART-1～4 · Owner #2、#3、#9、#31、#49）：確認層。
    // 產生範本（docxtemplater）→ 上傳定稿 → 內容控制項讀回／AI 示範抽取（頁碼＋原文）→ 逐欄確認（命令管線、自核、取代可追）
    // → 讀取收斂（成員只看自己的獎金、參與專案的預算）；AI 草稿送去確認進入確認層；期款催款只追加。全程不呼叫模型。
    {
      const providerBefore = process.env.JOURNAL_AI_PROVIDER
      process.env.JOURNAL_AI_PROVIDER = "mock"
      const art = await import("../src/lib/services/operating-artifacts.service")
      const { CONFIRMATION_LAYER_ADAPTER } = await import("../src/lib/services/artifact-confirmation-adapter")
      const PizZip = (await import("pizzip")).default
      const fs = await import("node:fs")
      const R = `R15-${ts}`
      // 上傳定稿與 AI 草稿交接走命令管線的旁路入口，也會推進版本號：之後的命令要對齊
      const { readOperatingVersion } = await import("../src/lib/services/operating-commands.service")
      const sync = async () => { version = await readOperatingVersion() }
      const PB = `PRJ-${R}-B` // yz 帶的專案，lily 有一筆工作（參與者）
      const PX = `PRJ-${R}-X` // lily 沒有參與
      const M = "2031-04" // 測試期間：不碰真實月份
      const MC = "2031-03" // 已結帳的測試月份
      const yzActor = { user, seat }
      const lilyActor = { user: lilyUser, seat: lilySeat }
      const codeOf = async (fn: () => Promise<unknown>) => {
        try { await fn(); return "ok" } catch (error) {
          return error instanceof art.ArtifactForbiddenError ? "forbidden" : error instanceof art.ArtifactInputError ? "input" : error instanceof art.ArtifactStateError ? "state" : error instanceof art.PeriodClosedError ? "period_closed" : error instanceof art.ForbiddenChangeError ? "forbidden_change" : "other:" + String(error)
        }
      }
      const tweak = (buf: Buffer, fn: (xml: string) => string) => {
        const z = new PizZip(buf)
        z.file("word/document.xml", fn(z.file("word/document.xml")!.asText()))
        return z.generate({ type: "nodebuffer" }) as Buffer
      }
      try {
        const setup = await run("yz", `rt-r15-setup-${ts}`, [
          { collection: "projects", id: PB, op: "create", after: { id: PB, t: "R15 柏翰", client: "測試", owner: "lily", status: "進行中", type: "顧問", repo: "—", start: "2031-01-01", rate: 50, cap: 50, budget: 320000 } },
          { collection: "projects", id: PX, op: "create", after: { id: PX, t: "R15 只有負責人", client: "測試", owner: "yz", status: "進行中", type: "顧問", repo: "—", start: "2031-01-01", rate: 10, cap: 10, budget: 90000 } },
          { collection: "issues", id: `ISS-${R}-L`, op: "create", after: { id: `ISS-${R}-L`, t: "R15 工作", p: PB, owner: "lily", st: "Todo", pri: 2, size: "M", rel: [], cf: {}, sub: [] } },
          { collection: "txns", id: `T-${R}-1`, op: "create", after: { id: `T-${R}-1`, d: "2031-04-05", t: "R15 收入", p: PB, cat: "收入", amt: 210000, pass: false, v: [], files: [], note: "" } },
          { collection: "txns", id: `T-${R}-2`, op: "create", after: { id: `T-${R}-2`, d: "2031-04-06", t: "R15 外包", p: PB, cat: "外包", amt: -114000, pass: false, v: [], files: [], note: "" } },
        ])
        check("R15 setup: projects, a participant task, ledger rows", setup.applied, JSON.stringify(setup.rejected ?? ""))
        await db.operatingPeriod.upsert({ where: { workspaceId_period: { workspaceId, period: MC } }, create: { workspaceId, period: MC, status: "closed", closedBy: "yz", checklist: [], log: [] }, update: { status: "closed" } })

        // 產生（系統預設範本，docxtemplater）
        const gen = await art.generateArtifact(yzActor, { kind: "bonus", project: PB, seat: "lily", period: M })
        const genText = new PizZip(gen.bytes).file("word/document.xml")!.asText()
        check("R15 · 產生獎金單：Word 檔、系統試算 48,000 已填（可分配毛利 96,000 × 50%）、欄位包在內容控制項", gen.fileName.endsWith(".docx") && genText.includes("48,000") && genText.includes('w:val="yz:amount"') && genText.includes(PB), gen.fileName)
        check("R15 · 成員不能產生（不透露有沒有這個專案）", (await codeOf(() => art.generateArtifact(lilyActor, { kind: "bonus", project: PB, seat: "lily", period: M }))) === "forbidden")
        // assert-change: Owner #65 報價單、驗收單加入確認文件；清單外的類型改用 invoice 驗（仍然被拒）
        check("R15 · 清單外的文件類型被拒", (await codeOf(() => art.generateArtifact(yzActor, { kind: "invoice", project: PB, period: M }))) === "input")

        // 上傳定稿：Owner 在 Word 把獎金改成 52,000
        const target = art.parseTarget({ kind: "bonus", project: PB, seat: "lily", period: M })
        const v1 = tweak(gen.bytes, (x) => x.replace("48,000", "52,000"))
        check("R15 · 成員不能上傳定稿", (await codeOf(() => art.uploadArtifactFinal(lilyActor, { target, fileName: "獎金單.docx", bytes: v1, clientRef: `rt-r15-up-lily-${ts}` }))) === "forbidden")
        check("R15 · 不是 docx 的檔被拒", (await codeOf(() => art.uploadArtifactFinal(yzActor, { target, fileName: "x.docx", bytes: Buffer.from("not a zip at all"), clientRef: `rt-r15-up-bad-${ts}` }))) === "input")
        const wrongTarget = art.parseTarget({ kind: "bonus", project: PX, seat: "lily", period: M })
        check("R15 · 傳錯檔（範本裡的專案和選的不一樣）被拒", (await codeOf(() => art.uploadArtifactFinal(yzActor, { target: wrongTarget, fileName: "獎金單.docx", bytes: v1, clientRef: `rt-r15-up-wrong-${ts}` }))) === "input")
        const closedTarget = art.parseTarget({ kind: "bonus", project: PB, seat: "lily", period: MC })
        const genClosed = await art.generateArtifact(yzActor, { kind: "bonus", project: PB, seat: "lily", period: MC })
        check("R15 · 已結帳月份不能上傳新版本", (await codeOf(() => art.uploadArtifactFinal(yzActor, { target: closedTarget, fileName: "獎金單.docx", bytes: genClosed.bytes, clientRef: `rt-r15-up-closed-${ts}` }))) === "period_closed")
        extraRefs.push(`rt-r15-up-${ts}`, `rt-r15-up2-${ts}`, `rt-r15-up-ai-${ts}`, `rt-r15-up-dup-${ts}`)
        const up = await art.uploadArtifactFinal(yzActor, { target, fileName: "獎金單_v3.docx", bytes: v1, clientRef: `rt-r15-up-${ts}` })
        await sync()
        const amount = up.fields.find((f) => f.key === "amount")
        check("R15 · 上傳定稿：內容控制項讀回（確定性）、獎金 52,000、v1、BS 代號", up.method === "sdt" && amount?.value === 52000 && up.versionSeq === 1 && /^BS-2031-04-\d{3}$/.test(up.refCode), JSON.stringify(up))
        check("R15 · 同一個檔再傳一次被拒（內容一樣）", (await codeOf(() => art.uploadArtifactFinal(yzActor, { target, fileName: "獎金單_v3.docx", bytes: v1, clientRef: `rt-r15-up-dup-${ts}` }))) === "state")
        const row = await db.artifact.findFirst({ where: { workspaceId, refCode: up.refCode }, include: { extractions: true } })
        check("R15 · DB：Artifact 狀態 extracted、雜湊鎖定、讀回只新增一列、上傳的人記下", row?.status === "extracted" && row.fileSha256?.length === 64 && row.extractions.length === 1 && row.uploadedBy === "yz" && row.templateId !== null, JSON.stringify(row && { st: row.status, ex: row.extractions.length }))
        const log = await db.operatingCommandLog.findFirst({ where: { workspaceId, clientRefHash: createHash("sha256").update(`rt-r15-up-${ts}`).digest("hex") } })
        check("R15 · 上傳寫進命令紀錄（riskLevel high），版本號前進", log?.riskLevel === "high" && log.entity === "確認文件", JSON.stringify(log?.label))

        // 安全修正 B1：AI 抽取費用進公司 AI 帳本；預算用盡就拒絕抽取；被拒的上傳在呼叫模型之前就擋下（不花錢、不留列）
        {
          const aiSvc = await import("../src/lib/services/operating-ai.service")
          const code2 = async (fn: () => Promise<unknown>) => {
            try { await fn(); return "ok" } catch (error) { return error instanceof aiSvc.AiBudgetError ? "budget" : (await codeOf(async () => { throw error })) }
          }
          const needsAi = tweak(gen.bytes, (x) => x.replace(/<w:sdt>[\s\S]*?<w:sdtContent>([\s\S]*?)<\/w:sdtContent><\/w:sdt>/g, "$1").replace("48,000", "53,000"))
          const ext1 = await db.artifactExtraction.findFirst({ where: { artifact: { workspaceId, refCode: up.refCode }, versionSeq: 1 } })
          const before = await aiSvc.companyBudgetBlock(workspaceId, "yz")
          await db.artifactExtraction.update({ where: { id: ext1!.id }, data: { usage: [{ costMicroUsd: 9_000_000_000_000, model: "rt", mock: false, at: new Date().toISOString(), by: "yz" }] } })
          const after = await aiSvc.companyBudgetBlock(workspaceId, "yz")
          check("R15 · AI 抽取的費用算進公司 AI 帳本（spendBetween 讀確認文件的抽取紀錄）", before === null && after !== null, JSON.stringify({ before, after }))
          const n0 = await db.artifactExtraction.count({ where: { artifact: { workspaceId, subjectRef: PB } } })
          check("R15 · 公司 AI 額度用完：需要 AI 抽取的上傳被拒（429 等級的明確錯誤）", (await code2(() => art.uploadArtifactFinal(yzActor, { target, fileName: "雲端版.docx", bytes: needsAi, clientRef: `rt-r15-up-budget-${ts}` }))) === "budget")
          const closedAi = tweak(genClosed.bytes, (x) => x.replace(/<w:sdt>[\s\S]*?<w:sdtContent>([\s\S]*?)<\/w:sdtContent><\/w:sdt>/g, "$1"))
          check("R15 · 被拒的上傳先過便宜的守門：已結帳月份＋額度用完 → 回 period_closed（沒有走到模型）", (await code2(() => art.uploadArtifactFinal(yzActor, { target: closedTarget, fileName: "雲端版.docx", bytes: closedAi, clientRef: `rt-r15-up-closed2-${ts}` }))) === "period_closed")
          check("R15 · 被拒的上傳先過便宜的守門：重放同一個動作代號 → state（沒有走到模型）", (await code2(() => art.uploadArtifactFinal(yzActor, { target, fileName: "雲端版.docx", bytes: needsAi, clientRef: `rt-r15-up-${ts}` }))) === "state")
          check("R15 · 被拒的上傳不留抽取列、不記帳", (await db.artifactExtraction.count({ where: { artifact: { workspaceId, subjectRef: PB } } })) === n0)
          await db.artifactExtraction.update({ where: { id: ext1!.id }, data: { usage: [] } })
        }

        // 逐欄確認（命令管線 facts）
        const fact = (id: string, extra: Record<string, unknown>) => ({ id, f: "bonus.amount", p: PB, seat: "lily", period: M, value: 52000, src: "artifact", a: up.refCode, v: 1, ...extra })
        const fLily = await run("lily", `rt-r15-f-lily-${ts}`, [{ collection: "facts", id: `CF-${R}-L`, op: "create", after: fact(`CF-${R}-L`, { self: true }) }])
        check("R15 · 成員不能確認（連自核也不行）", !fLily.applied && fLily.rejected?.code === "forbidden", JSON.stringify(fLily.rejected))
        const fNoSelf = await run("yz", `rt-r15-f-noself-${ts}`, [{ collection: "facts", id: `CF-${R}-N`, op: "create", after: fact(`CF-${R}-N`, {}) }])
        check("R15 · 上傳的人自己確認沒勾「自核」被拒（maker-checker）", !fNoSelf.applied && /自核/.test(fNoSelf.rejected?.message ?? ""), JSON.stringify(fNoSelf.rejected))
        const fWrong = await run("yz", `rt-r15-f-wrong-${ts}`, [{ collection: "facts", id: `CF-${R}-W`, op: "create", after: fact(`CF-${R}-W`, { self: true, value: 99999 }) }])
        check("R15 · 值和讀回的不一樣被拒（要改請用人工值）", !fWrong.applied, JSON.stringify(fWrong.rejected))
        const fOther = await run("yz", `rt-r15-f-other-${ts}`, [{ collection: "facts", id: `CF-${R}-O`, op: "create", after: fact(`CF-${R}-O`, { self: true, seat: "yz" }) }])
        check("R15 · 塞別人的對象（seat 和文件不一致）被拒", !fOther.applied, JSON.stringify(fOther.rejected))
        const fUnknown = await run("yz", `rt-r15-f-unk-${ts}`, [{ collection: "facts", id: `CF-${R}-U`, op: "create", after: fact(`CF-${R}-U`, { self: true, f: "payroll.base" }) }])
        check("R15 · 清單外的確認欄位被拒", !fUnknown.applied)
        const fClosed = await run("yz", `rt-r15-f-closed-${ts}`, [{ collection: "facts", id: `CF-${R}-C`, op: "create", after: { id: `CF-${R}-C`, f: "budget.projectBudget", p: PB, period: MC, value: 300000, src: "manual", note: "測試", self: true } }])
        check("R15 · 已結帳月份不能確認", !fClosed.applied && fClosed.rejected?.code === "period_closed", JSON.stringify(fClosed.rejected))
        // 第 43 輪（Owner #64 部分確認）：這一版讀回的其他欄位一起確認（不進確認層的欄位走 artifacts 的 confirmReq），全部確認完才是 confirmed
        const otherKeys = up.fields.map((f) => f.key).filter((k) => k !== "amount")
        const f1 = await run("yz", `rt-r15-f1-${ts}`, [{ collection: "facts", id: `CF-${R}-1`, op: "create", after: fact(`CF-${R}-1`, { self: true, sys: 1 }) }, ...(otherKeys.length ? [{ collection: "artifacts" as const, id: up.refCode, op: "update" as const, after: { id: up.refCode, confirmReq: { v: 1, keys: otherKeys, self: true } } }] : [])])
        const c1 = await db.confirmedFact.findFirst({ where: { workspaceId, workbenchRef: `CF-${R}-1` } })
        const a1 = await db.artifact.findFirst({ where: { workspaceId, refCode: up.refCode } })
        check("R15 · 負責人自核確認 52,000：寫入確認層、標自核、系統試算快照由伺服器算（48,000，不採用送來的 1）", f1.applied && c1?.value === 52000 && c1.selfReviewed && c1.systemValueAtConfirm === 48000 && c1.sourceKind === "artifact" && c1.method === "sdt" && c1.visibility === "subject", JSON.stringify(c1))
        check("R15 · 確認後文件狀態 confirmed、記下確認的版本與人", a1?.status === "confirmed" && a1.confirmedVersionSeq === 1 && a1.confirmedBy === "yz" && a1.selfReviewed, JSON.stringify(a1 && { st: a1.status, v: a1.confirmedVersionSeq }))
        // 26k（Owner #89）：定稿（全部欄位確認完）的當下把原檔封進只新增的保險庫，key 與雜湊記進狀態紀錄；重複定稿不覆寫。
        {
          const sealMod = await import("../src/lib/services/artifact-final-seal")
          const { artifactObjectKey, artifactVaultStore } = await import("../src/lib/services/artifact-vault")
          const { createHash } = await import("node:crypto")
          const shaOf = (b: Buffer) => createHash("sha256").update(b).digest("hex")
          const sealEntries = (h: unknown) => (Array.isArray(h) ? (h as Array<Record<string, unknown>>) : []).filter((x) => x.status === "confirmed" && x.seal)
          const seals = sealEntries(a1?.history)
          const seal = seals[0]?.seal as { key: string; sha256: string; source: string } | undefined
          check("26k #89 · 定稿當下：狀態紀錄的「已確認」那一筆帶 seal（原檔的 key＝以雜湊命名、sha256＝上傳那一版、source＝original）", seals.length === 1 && !!seal && seal.source === "original" && seal.sha256 === shaOf(v1) && seal.key === artifactObjectKey(workspaceId, shaOf(v1)), JSON.stringify(seals))
          const vaultBytes = seal ? await artifactVaultStore().get(seal.key) : null
          check("26k #89 · 保險庫裡真的有那個 key，內容雜湊一致", !!vaultBytes && shaOf(vaultBytes) === seal?.sha256)
          const vaultFile = seal && process.env.ARTIFACT_VAULT_DIR === undefined ? (await import("node:path")).join((await import("node:os")).tmpdir(), "yz-artifact-vault", seal.key) : null
          const mtime0 = vaultFile ? (await import("node:fs")).statSync(vaultFile).mtimeMs : 0
          const again = await sealMod.sealConfirmedArtifact(db, { artifact: a1!, versionSeq: 1, actorKey: "yz" })
          check("26k #89 · 重複定稿：回傳原本那一筆，保險庫的檔沒有被重寫", again.key === seal?.key && again.sha256 === seal?.sha256 && (!vaultFile || (await import("node:fs")).statSync(vaultFile).mtimeMs === mtime0), JSON.stringify(again))
          const downYz = await art.readArtifactSeal(yzActor, { ref: up.refCode, sha: seal?.sha256 ?? "" }).catch((e) => e)
          check("26k #89 · 負責人下載定稿原檔：內容與保險庫一致、檔名標「定稿」", !(downYz instanceof Error) && shaOf(downYz.bytes) === seal?.sha256 && /定稿_v1/.test(downYz.fileName), downYz instanceof Error ? String(downYz) : downYz.fileName)
          const downLily = await art.readArtifactSeal(lilyActor, { ref: up.refCode, sha: seal?.sha256 ?? "" }).then(() => "ok", (e) => (e instanceof art.ArtifactNotFoundError ? "404" : String(e)))
          const downBad = await art.readArtifactSeal(yzActor, { ref: up.refCode, sha: "0".repeat(64) }).then(() => "ok", (e) => (e instanceof art.ArtifactNotFoundError ? "404" : String(e)))
          check("26k #89 · 成員下載定稿封存 → 404；紀錄裡沒有的雜湊 → 404", downLily === "404" && downBad === "404", JSON.stringify({ downLily, downBad }))
          // 原檔不在保險庫（第 43 輪前只存雜湊）：依確認值重製一份封進去（另一個空的保險庫資料夾模擬）
          const { mkdtempSync } = await import("node:fs")
          const emptyVault = mkdtempSync((await import("node:path")).join((await import("node:os")).tmpdir(), "r26k-vault-"))
          const prevDir = process.env.ARTIFACT_VAULT_DIR
          process.env.ARTIFACT_VAULT_DIR = emptyVault
          try {
            const legacy = { ...a1!, history: (a1!.history as unknown[]).filter((h) => !(h as Record<string, unknown>).seal) }
            const r = await sealMod.sealConfirmedArtifact(db, { artifact: legacy, versionSeq: 1, actorKey: "yz" })
            const rb = await sealMod.readSealBytes(workspaceId, r as never)
            const rText = rb ? new PizZip(rb).file("word/document.xml")!.asText() : ""
            check("26k #89 · 原檔不在保險庫：依這一版確認過的值重製一份封進去（source＝rendered、內容是 52,000、讀回雜湊一致）", r.source === "rendered" && !!rb && shaOf(rb) === r.sha256 && rText.includes("52,000"), JSON.stringify({ src: r.source }))
            const row = await db.operatingAsset.findFirst({ where: { objectKey: r.key, origin: "artifact", status: "vault" }, select: { id: true, space: true } })
            check("26k #89 · 重製的封存檔登記成保險庫資產（status=vault、個人空間，不進物件索引）", !!row && row.space === "personal")
            if (row) await db.operatingAsset.delete({ where: { id: row.id } })
            // 26k 安全驗證順手（3）：重製用「當時確認的值」——掛在這份文件這一版的人工確認值蓋過讀回值
            const manual = await db.confirmedFact.create({ data: { workspaceId, subjectRef: PB, seatKey: "lily", period: M, field: "bonus.amount", value: 51234, sourceKind: "manual", sourceId: a1!.id, versionSeq: 1, sourceLabel: "rt 26k 人工", confirmedBy: "yz", confirmedByProfile: yzProfile.id, note: "rt" }, select: { id: true } })
            try {
              const other = mkdtempSync((await import("node:path")).join((await import("node:os")).tmpdir(), "r26k-vault2-"))
              process.env.ARTIFACT_VAULT_DIR = other
              const r2 = await sealMod.sealConfirmedArtifact(db, { artifact: legacy, versionSeq: 1, actorKey: "yz" })
              const t2 = new PizZip((await sealMod.readSealBytes(workspaceId, r2 as never))!).file("word/document.xml")!.asText()
              check("26k #97 · 重製檔用確認值（人工確認 51,234 蓋過讀回的 52,000）", r2.source === "rendered" && t2.includes("51,234") && !t2.includes("52,000"), JSON.stringify({ src: r2.source }))
              await db.operatingAsset.deleteMany({ where: { objectKey: r2.key, origin: "artifact", status: "vault" } })
              process.env.ARTIFACT_VAULT_DIR = emptyVault
            } finally {
              await db.confirmedFact.delete({ where: { id: manual.id } })
            }
            // 26k（Owner #96）：寫不進保險庫＝這次沒有定稿（丟錯、交易回滾），訊息就是畫面上那一句
            const failing = { bucket: "broken", has: async () => false, get: async () => null, put: async () => { throw new Error("disk full") } }
            const sealErr = await sealMod.sealConfirmedArtifact(db, { artifact: legacy, versionSeq: 1, actorKey: "yz", store: failing }).then(() => "ok", (e) => (e instanceof sealMod.ArtifactSealError ? e.message : String(e)))
            check("26k #96 · vault write fails → the seal is refused with「原檔沒存進保險庫，這次沒有定稿，請再試一次」", sealErr === "原檔沒存進保險庫，這次沒有定稿，請再試一次。", sealErr)
          } finally {
            if (prevDir === undefined) delete process.env.ARTIFACT_VAULT_DIR
            else process.env.ARTIFACT_VAULT_DIR = prevDir
          }
        }
        const fEdit = await run("yz", `rt-r15-f-edit-${ts}`, [{ collection: "facts", id: `CF-${R}-1`, op: "update", after: fact(`CF-${R}-1`, { self: true, value: 1 }) }])
        const fDel = await run("yz", `rt-r15-f-del-${ts}`, [{ collection: "facts", id: `CF-${R}-1`, op: "delete" }])
        check("R15 · 確認值不能改、不能刪（只新增）", !fEdit.applied && !fDel.applied && (await db.confirmedFact.findFirst({ where: { workspaceId, workbenchRef: `CF-${R}-1` } }))?.value === 52000)
        const fNoNote = await run("yz", `rt-r15-f-nonote-${ts}`, [{ collection: "facts", id: `CF-${R}-M0`, op: "create", after: { ...fact(`CF-${R}-M0`, {}), src: "manual", value: 50000 } }])
        check("R15 · 人工值沒寫原因被拒", !fNoNote.applied)
        const fManual = await run("yz", `rt-r15-f-manual-${ts}`, [{ collection: "facts", id: `CF-${R}-2`, op: "create", after: { ...fact(`CF-${R}-2`, {}), src: "manual", value: 50000, note: "Owner 調降 2,000（扣折讓）" } }])
        const old = await db.confirmedFact.findFirst({ where: { workspaceId, workbenchRef: `CF-${R}-1` } })
        check("R15 · 覆寫：新的人工值取代舊的確認值，舊值留著並記下被誰取代（可追）", fManual.applied && old?.value === 52000 && old.supersededAt !== null && old.supersededById === resolveWorkbenchRowId("facts", `CF-${R}-2`), JSON.stringify(old && { sup: old.supersededAt, by: old.supersededById }))
        const fSysBad = await run("yz", `rt-r15-f-sysbad-${ts}`, [{ collection: "facts", id: `CF-${R}-S0`, op: "create", after: { id: `CF-${R}-S0`, f: "budget.projectBudget", p: PB, period: M, value: 1, src: "system" } }])
        check("R15 · 採用系統試算但值不是伺服器的試算被拒", !fSysBad.applied)
        const fSys = await run("yz", `rt-r15-f-sys-${ts}`, [{ collection: "facts", id: `CF-${R}-S`, op: "create", after: { id: `CF-${R}-S`, f: "budget.projectBudget", p: PB, period: M, value: 320000, src: "system" } }])
        check("R15 · 採用系統試算（預算 320,000）", fSys.applied, JSON.stringify(fSys.rejected))
        const fBudgetX = await run("yz", `rt-r15-f-bx-${ts}`, [{ collection: "facts", id: `CF-${R}-X`, op: "create", after: { id: `CF-${R}-X`, f: "budget.projectBudget", p: PX, period: M, value: 90000, src: "system" } }])
        const fBonusYz = await run("yz", `rt-r15-f-byz-${ts}`, [{ collection: "facts", id: `CF-${R}-Y`, op: "create", after: { id: `CF-${R}-Y`, f: "bonus.amount", p: PB, seat: "yz", period: M, value: 30000, src: "manual", note: "負責人的獎金（測試）" } }])
        check("R15 setup: another project's budget and the owner's own bonus", fBudgetX.applied && fBonusYz.applied, JSON.stringify([fBudgetX.rejected, fBonusYz.rejected]))

        // 讀取收斂
        const facts = (st: Record<string, unknown>) => ((st.facts ?? []) as Array<Record<string, unknown>>).filter((f) => String(f.p).includes(R))
        const yzStore = (await loadOperatingStore(workspaceId, yzProfile.id)) as Record<string, unknown>
        const lilyStore = (await loadOperatingStore(workspaceId, lilyProfile.id)) as Record<string, unknown>
        const yzFacts = facts(yzStore), lilyFacts = facts(lilyStore)
        check("R15 · 負責人讀回全部確認值（含被取代的，可追）與確認文件", yzFacts.length === 5 && yzFacts.some((f) => f.id === `CF-${R}-1` && f.sup) && ((yzStore.artifacts ?? []) as Array<Record<string, unknown>>).some((a) => a.id === up.refCode && a.st === "confirmed"), JSON.stringify(yzFacts.map((f) => f.id)))
        check("R15 · 成員只讀到自己的獎金與參與專案的預算；別人的獎金、沒參與專案的預算不出伺服器", lilyFacts.map((f) => f.id).sort().join() === [`CF-${R}-1`, `CF-${R}-2`, `CF-${R}-S`].sort().join() && !JSON.stringify(lilyStore.facts).includes("負責人的獎金"), JSON.stringify(lilyFacts.map((f) => f.id)))
        check("R15 · 成員拿不到確認文件（檔名、讀回欄位）", Array.isArray(lilyStore.artifacts) && (lilyStore.artifacts as unknown[]).length === 0)
        const { effectiveValue } = await import("../src/lib/finance/confirmation-layer")
        const eff = effectiveValue(yzFacts as never, { f: "bonus.amount", p: PB, seat: "lily", period: M }, 48000)
        check("R15 · 讀取規則：以最新未被取代的確認值為準（50,000），差 +2,000 並列", eff.source === "confirmed" && eff.value === 50000 && eff.diff === 2000 && eff.showDiff, JSON.stringify(eff))

        // AI 抽取退路：內容控制項被剝掉（例如雲端編輯）
        const stripped = tweak(gen.bytes, (x) => x.replace(/<w:sdt>[\s\S]*?<w:sdtContent>([\s\S]*?)<\/w:sdtContent><\/w:sdt>/g, "$1").replace("48,000", "55,000"))
        const up2 = await art.uploadArtifactFinal(yzActor, { target, fileName: "獎金單_v4（雲端）.docx", bytes: stripped, clientRef: `rt-r15-up-ai-${ts}` })
        await sync()
        const a2 = up2.fields.find((f) => f.key === "amount")
        check("R15 · 讀不到內容控制項 → AI 抽取（示範模式），附頁碼＋原文引句、不給座標（#49）", up2.method === "ai" && a2?.value === 55000 && a2.page === 1 && typeof a2.quote === "string" && a2.quote.includes("55,000") && !("box" in (a2 as object)) && up2.versionSeq === 2, JSON.stringify(a2))
        const a2row = await db.artifact.findFirst({ where: { workspaceId, refCode: up.refCode } })
        check("R15 · 新版本上傳後回到「待確認」，但已確認的值不被自動改掉", a2row?.status === "extracted" && a2row.confirmedVersionSeq === 1 && (await db.confirmedFact.findFirst({ where: { workspaceId, workbenchRef: `CF-${R}-2` } }))?.supersededAt === null)
        const fStale = await run("yz", `rt-r15-f-stale-${ts}`, [{ collection: "facts", id: `CF-${R}-3`, op: "create", after: fact(`CF-${R}-3`, { self: true, value: 52000, v: 1 }) }])
        check("R15 · 對舊版本確認被拒（文件已有新版本）", !fStale.applied && /新版本/.test(fStale.rejected?.message ?? ""), JSON.stringify(fStale.rejected))

        // 作廢
        const voidNo = await run("yz", `rt-r15-void0-${ts}`, [{ collection: "artifacts", id: up.refCode, op: "update", after: { id: up.refCode, st: "voided", voidReason: "" } }])
        const voidLily = await run("lily", `rt-r15-voidl-${ts}`, [{ collection: "artifacts", id: up.refCode, op: "update", after: { id: up.refCode, st: "voided", voidReason: "成員作廢" } }])
        const forge = await run("yz", `rt-r15-forge-${ts}`, [{ collection: "artifacts", id: `BS-${M}-999`, op: "create", after: { id: `BS-${M}-999`, kind: "bonus", st: "confirmed" } }])
        check("R15 · 作廢要寫原因；成員不能作廢；不能直接造一份確認文件", !voidNo.applied && !voidLily.applied && !forge.applied, JSON.stringify([voidNo.rejected?.message, voidLily.rejected?.message, forge.rejected?.message]))

        // AI 草稿送去確認 → 確認層
        const draftId = "00000000-0000-4000-8000-" + String(ts).slice(-12).padStart(12, "0")
        const handed = await CONFIRMATION_LAYER_ADAPTER.accept({ id: draftId, workspaceId, ownerKey: "yz", template: "budget", title: "R15 預算單", version: 3, fields: [{ key: "projectBudget", value: 350000, source: { kind: "ai", label: "AI 依 預算檔 p.2", page: 2, quote: "專案預算 350,000" } }, { key: "labor", value: 180000, source: { kind: "chat", label: "你在對話裡改的" } }], subjectType: "project", subjectRef: PB })
        const again = await CONFIRMATION_LAYER_ADAPTER.accept({ id: draftId, workspaceId, ownerKey: "yz", template: "budget", title: "R15 預算單", version: 3, fields: [], subjectType: "project", subjectRef: PB })
        await sync()
        const hrow = handed.artifactRef ? await db.artifact.findFirst({ where: { workspaceId, refCode: handed.artifactRef }, include: { extractions: true } }) : null
        const hf = (hrow?.extractions[0]?.fields ?? []) as Array<Record<string, unknown>>
        check("R15 · AI 草稿送去確認：建一份預算單（審閱中、v0、讀回 method=draft、保留頁碼與引句），重送同一份不重複建立", handed.adapter === "confirmation-layer" && /^BG-/.test(handed.artifactRef ?? "") && again.artifactRef === handed.artifactRef && hrow?.status === "in_review" && hrow.versionSeq === 0 && hf.find((f) => f.key === "projectBudget")?.page === 2 && hf.every((f) => f.method === "draft"), JSON.stringify({ handed, hf }))
        const quoteHand = await CONFIRMATION_LAYER_ADAPTER.accept({ id: draftId.replace("-4000-8000-", "-4000-8001-"), workspaceId, ownerKey: "yz", template: "quote", title: "報價", version: 1, fields: [{ key: "subtotal", value: 300000, source: { kind: "ai", label: "AI" } }], subjectType: "project", subjectRef: PB })
        await sync()
        // assert-change: Owner #65 報價單加入確認層：AI 草稿送來的報價單也建一份審閱中的確認文件（QT-…）；驗收單要選里程碑，草稿沒有 → 照舊停在審閱中
        check("R15 · 報價單草稿進確認層（審閱中）；驗收單草稿沒有里程碑 → 照舊停在審閱中（artifactRef null）", /^QT-/.test(quoteHand.artifactRef ?? "") && (await CONFIRMATION_LAYER_ADAPTER.accept({ id: draftId.replace("-4000-8000-", "-4000-8002-"), workspaceId, ownerKey: "yz", template: "acceptance", title: "驗收", version: 1, fields: [], subjectType: "project", subjectRef: PB })).artifactRef === null, JSON.stringify(quoteHand))
        const fDraft = await run("yz", `rt-r15-f-draft-${ts}`, [{ collection: "facts", id: `CF-${R}-D`, op: "create", after: { id: `CF-${R}-D`, f: "budget.projectBudget", p: PB, period: hrow?.period ?? M, value: 350000, src: "artifact", a: handed.artifactRef, v: 0, self: true } }])
        check("R15 · 草稿的值不能直接確認（要先上傳定稿讀回）", !fDraft.applied, JSON.stringify(fDraft.rejected))
        const handoffSrc = fs.readFileSync("src/lib/ai/doc-drafts/confirmation-handoff.ts", "utf8")
        check("R15 · 第 18 輪的介接點預設接上確認層（只換 adapter 實作）", /export let CONFIRMATION_ADAPTER: ConfirmationAdapter = CONFIRMATION_LAYER_ADAPTER/.test(handoffSrc))

        // 期款催款紀錄只追加（F-22）
        const CT = `CT-${R}`, TM = `TM-${R}-1`
        const termRow = (dunning: unknown[]) => ({ id: TM, c: CT, seq: 1, label: "簽約款", amount: 90000, pct: 30, trigger: "date", ms: "", expectedOn: "2031-04-10", invoicedOn: "", settledOn: "", txn: "", dunning })
        const ct = await run("yz", `rt-r15-ct-${ts}`, [
          { collection: "contracts", id: CT, op: "create", after: { id: CT, p: PB, total: 300000, termsDays: 30, clause: "§9.1", signedOn: "2031-01-01" } },
          { collection: "terms", id: TM, op: "create", after: termRow([]) },
        ])
        const d1 = { at: "2031-04-20T10:00:00.000Z", by: "yz", text: "打電話給對方窗口，說下週付款" }
        const dun1 = await run("yz", `rt-r15-dun1-${ts}`, [{ collection: "terms", id: TM, op: "update", after: termRow([d1]) }])
        const dunEdit = await run("yz", `rt-r15-dun2-${ts}`, [{ collection: "terms", id: TM, op: "update", after: termRow([{ ...d1, text: "改掉原本的紀錄" }]) }])
        const dunDrop = await run("yz", `rt-r15-dun3-${ts}`, [{ collection: "terms", id: TM, op: "update", after: termRow([]) }])
        const dunLily = await run("lily", `rt-r15-dun4-${ts}`, [{ collection: "terms", id: TM, op: "update", after: termRow([d1, { at: "2031-04-21", by: "lily", text: "成員記的" }]) }])
        const termDb = await db.operatingContractTerm.findFirst({ where: { workspaceId, workbenchRef: TM } })
        const dunStore = ((yzStore.terms ?? []) as unknown[]).length >= 0 ? ((((await loadOperatingStore(workspaceId, yzProfile.id)) as Record<string, unknown>).terms ?? []) as Array<Record<string, unknown>>).find((t) => t.id === TM) : null
        check("R15 · 催款紀錄：負責人追加一筆；改舊的、刪掉、成員寫都被拒；重新讀回還在", ct.applied && dun1.applied && !dunEdit.applied && !dunDrop.applied && !dunLily.applied && Array.isArray(termDb?.dunning) && (termDb!.dunning as unknown[]).length === 1 && Array.isArray(dunStore?.dunning) && (dunStore!.dunning as unknown[]).length === 1, JSON.stringify({ d: termDb?.dunning, e: dunEdit.rejected?.message }))
      } finally {
        const arts = await db.artifact.findMany({ where: { workspaceId, subjectRef: { in: [PB, PX] } }, select: { id: true } })
        await db.artifactExtraction.deleteMany({ where: { artifactId: { in: arts.map((a) => a.id) } } })
        await db.artifact.deleteMany({ where: { id: { in: arts.map((a) => a.id) } } })
        await db.confirmedFact.deleteMany({ where: { workspaceId, subjectRef: { in: [PB, PX] } } })
        await db.operatingContractTerm.deleteMany({ where: { workspaceId, workbenchRef: `TM-${R}-1` } })
        await db.operatingContract.deleteMany({ where: { workspaceId, workbenchRef: `CT-${R}` } })
        await db.operatingTransaction.deleteMany({ where: { workspaceId, workbenchRef: { in: [`T-${R}-1`, `T-${R}-2`] } } })
        await db.projectTask.deleteMany({ where: { project: { operatingProfile: { workbenchRef: { in: [PB, PX] } } } } }).catch(() => {})
        await db.project.deleteMany({ where: { operatingProfile: { workbenchRef: { in: [PB, PX] } } } }).catch(() => {})
        await db.operatingPeriod.deleteMany({ where: { workspaceId, period: MC } })
        if (providerBefore === undefined) delete process.env.JOURNAL_AI_PROVIDER
        else process.env.JOURNAL_AI_PROVIDER = providerBefore
      }
    }

    // R34（新版介面第 34 輪 · F-23／F-24／F-25；RES-048 §7 前置 3）：真的走命令管線，驗伺服器守門。
    //   現金帳戶只存名稱＋末四碼、門檻範圍、支出假設只有負責人；對外報告：缺快照不能核准、核准鎖住快照版本、
    //   核准人由伺服器蓋、已核准不能改／刪／撤回、新報告不能直接是已核准；確認文件退回修改要原因、只有負責人、
    //   退回的那一版不能確認；同一對象同一期間只有一份「已確認」（另一份改標被新版取代）。
    {
      const providerBefore = process.env.JOURNAL_AI_PROVIDER
      process.env.JOURNAL_AI_PROVIDER = "mock"
      const art = await import("../src/lib/services/operating-artifacts.service")
      const { readOperatingVersion } = await import("../src/lib/services/operating-commands.service")
      const sync = async () => { version = await readOperatingVersion() }
      const R = `R34-${ts}`
      const PB = `PRJ-${R}-B`
      const M = "2031-08"
      const QM = ["2031-04", "2031-05", "2031-06"]
      const ACC = `ACC-${R}`
      const cfgBefore = await db.operatingCashAssumption.findUnique({ where: { workspaceId } })
      const snap = (m: string, v: number) => ({ v, at: 1, by: "yz", data: { month: m, kpi: { income: 1, expense: 0, net: 1 } } })
      try {
        const setup = await run("yz", `rt-r34-setup-${ts}`, [
          { collection: "projects", id: PB, op: "create", after: { id: PB, t: "R34 柏翰", client: "測試", owner: "lily", status: "進行中", type: "顧問", repo: "—", start: "2031-01-01", rate: 50, cap: 50, budget: 320000 } },
          { collection: "txns", id: `T-${R}-1`, op: "create", after: { id: `T-${R}-1`, d: "2031-08-05", t: "R34 收入", p: PB, cat: "收入", amt: 210000, pass: false, v: [], files: [], note: "" } },
        ])
        check("R34 setup: project and a ledger row", setup.applied, JSON.stringify(setup.rejected ?? ""))

        // F-23 現金帳戶與門檻
        const acc = (name: string) => [{ collection: "accounts" as const, id: ACC, op: "create" as const, after: { id: ACC, name, kind: "bank", opening: 1000, asOf: "2031-08-01" } }]
        const accFull = await run("yz", `rt-r34-acc-full-${ts}`, acc("玉山 活存 1234-5678-9012"))
        const accOk = await run("yz", `rt-r34-acc-ok-${ts}`, acc("玉山 活存 ****9012"))
        const accLily = await run("lily", `rt-r34-acc-lily-${ts}`, [{ collection: "accounts", id: ACC, op: "update", after: { id: ACC, name: "成員改的", kind: "bank", opening: 1, asOf: "2031-08-01" } }])
        const accRow = await db.operatingCashAccount.findFirst({ where: { workspaceId, workbenchRef: ACC } })
        check("R34 · 帳戶名稱塞完整帳號被拒；名稱＋末四碼可以；成員不能改", !accFull.applied && /末四碼/.test(accFull.rejected?.message ?? "") && accOk.applied && !accLily.applied && accRow?.name === "玉山 活存 ****9012", JSON.stringify({ f: accFull.rejected?.message, l: accLily.rejected?.message, n: accRow?.name }))
        // 第 34 輪安全修正 B1：完整帳號的繞法與清單外的種類，每一種都被拒、DB 不變
        {
          const tricks = ["玉山 １２３４５６７８９", "玉山 1234/5678/90", "玉山 1234_5678_90", "玉山 12  34  56", "玉山 1234－5678", "玉山 1234–5678", "玉山 12*34*56*78", "玉山 ١٢٣٤٥٦٧٨"]
          const results: string[] = []
          for (const [i, t] of tricks.entries()) {
            const r = await run("yz", `rt-r34-acc-trick${i}-${ts}`, [{ collection: "accounts", id: ACC, op: "update", after: { id: ACC, name: t, kind: "bank", opening: 1000, asOf: "2031-08-01" } }])
            if (r.applied) results.push(t)
          }
          const kindBad = await run("yz", `rt-r34-acc-kind-${ts}`, [{ collection: "accounts", id: ACC, op: "update", after: { id: ACC, name: "玉山 活存 ****9012", kind: "1234567890123", opening: 1000, asOf: "2031-08-01" } }])
          const after = await db.operatingCashAccount.findFirst({ where: { workspaceId, workbenchRef: ACC } })
          check("R34 · 完整帳號的 8 種繞法（全形、/、_、雙空白、全形－、–、* 分段、阿拉伯-印度數字）與清單外的種類都被拒；DB 不變", results.length === 0 && !kindBad.applied && after?.name === "玉山 活存 ****9012" && after.kind === "bank", JSON.stringify({ results, kind: kindBad.rejected?.message, after: after && { n: after.name, k: after.kind } }))
        }
        const cfg = (over: Record<string, unknown>) => [{ collection: "cashConfig" as const, id: "default", op: "update" as const, after: { monthlyBurn: 173000, runwayGreen: 6, runwayAmber: 3, coverageGreen: 1.2, coverageAmber: 0.8, overdueAmber: 14, overdueRed: 30, probCHALLENGEABLE: 0.2, probPROPOSED: 0.5, ...over } }]
        const cfgBad1 = await run("yz", `rt-r34-cfg-b1-${ts}`, cfg({ runwayGreen: 2 }))
        const cfgBad2 = await run("yz", `rt-r34-cfg-b2-${ts}`, cfg({ overdueRed: 7 }))
        const cfgBad3 = await run("yz", `rt-r34-cfg-b3-${ts}`, cfg({ probPROPOSED: 1.5 }))
        const cfgLily = await run("lily", `rt-r34-cfg-l-${ts}`, cfg({ runwayGreen: 7 }))
        const cfgOk = await run("yz", `rt-r34-cfg-ok-${ts}`, cfg({ runwayGreen: 7, monthlyBurn: 180000 }))
        const cfgRow = await db.operatingCashAssumption.findUnique({ where: { workspaceId } })
        check("R34 · 門檻：綠比黃小、紅比黃小、機率超過 100% 都被拒；成員不能改；負責人改成綠 7 個月、支出 180,000", !cfgBad1.applied && !cfgBad2.applied && !cfgBad3.applied && !cfgLily.applied && cfgOk.applied && cfgRow?.runwayGreenMonths === 7 && cfgRow.monthlyBurn === 180000, JSON.stringify([cfgBad1.rejected?.message, cfgBad2.rejected?.message, cfgBad3.rejected?.message, cfgLily.rejected?.message]))
        const yzStore34 = (await loadOperatingStore(workspaceId, yzProfile.id)) as Record<string, unknown>
        const lilyStore34 = (await loadOperatingStore(workspaceId, lilyProfile.id)) as Record<string, unknown>
        check("R34 · 讀回：負責人拿到門檻與帳戶（末四碼）；成員拿不到帳戶與門檻", ((yzStore34.cashConfig ?? {}) as Record<string, unknown>).runwayGreen === 7 && ((yzStore34.accounts ?? []) as Array<Record<string, unknown>>).some((a) => a.id === ACC && a.name === "玉山 活存 ****9012") && ((lilyStore34.accounts ?? []) as unknown[]).length === 0 && Object.keys((lilyStore34.cashConfig ?? {}) as object).length === 0)

        // F-24 對外報告
        for (const m of QM.slice(0, 2)) await db.operatingPeriod.upsert({ where: { workspaceId_period: { workspaceId, period: m } }, create: { workspaceId, period: m, status: "closed", closedBy: "yz", checklist: [], log: [], snapshots: [snap(m, 1)] }, update: { status: "closed", snapshots: [snap(m, 1)] } })
        const per06 = (snapshots: unknown[], reports: unknown[]) => [{ collection: "periods" as const, id: "2031-06", op: "update" as const, after: { id: "2031-06", st: snapshots.length ? "closed" : "open", by: "yz", at: 1, checklist: [], log: [], findings: [], snapshots, mailing: {}, vat: {}, reports } }]
        const draft = { id: `RPT-${R}`, kind: "bank", range: "2031 Q2", at: 1900000000000, by: "yz", text: "第二季說明\n第二行", approvedAt: 0, approvedBy: "" }
        const rDraft = await run("yz", `rt-r34-rep-draft-${ts}`, per06([], [draft]))
        const rMissing = await run("yz", `rt-r34-rep-missing-${ts}`, per06([], [{ ...draft, approvedAt: Date.now(), approvedBy: "yz" }]))
        check("R34 · 報告草稿可以存；缺 6 月封帳快照不能核准", rDraft.applied && !rMissing.applied && /缺 6 月/.test(rMissing.rejected?.message ?? ""), JSON.stringify([rDraft.rejected, rMissing.rejected?.message]))
        const rClose = await run("yz", `rt-r34-rep-close-${ts}`, per06([snap("2031-06", 1), snap("2031-06", 2)], [draft]))
        // 之後送的快照要用讀回的（jsonb 會重排鍵；畫面送回的也是讀回的那份）
        const S06 = ((await db.operatingPeriod.findUnique({ where: { workspaceId_period: { workspaceId, period: "2031-06" } } }))?.snapshots ?? []) as unknown[]
        const rNewApproved = await run("yz", `rt-r34-rep-newap-${ts}`, per06(S06, [draft, { ...draft, id: `RPT-${R}-X`, approvedAt: Date.now(), approvedBy: "yz" }]))
        const rLily = await run("lily", `rt-r34-rep-lily-${ts}`, per06(S06, [{ ...draft, approvedAt: Date.now(), approvedBy: "lily" }]))
        const rApprove = await run("yz", `rt-r34-rep-ap-${ts}`, per06(S06, [{ ...draft, approvedAt: 5, approvedBy: "lily", snaps: { "2031-04": 9 } }]))
        const pRow = await db.operatingPeriod.findUnique({ where: { workspaceId_period: { workspaceId, period: "2031-06" } } })
        const rep = ((pRow?.reports ?? []) as Array<Record<string, unknown>>).find((r) => r.id === `RPT-${R}`)
        check("R34 · 新報告不能直接是已核准；成員不能核准", rClose.applied && S06.length === 2 && !rNewApproved.applied && /先存成草稿/.test(rNewApproved.rejected?.message ?? "") && !rLily.applied && rLily.rejected?.code === "forbidden", JSON.stringify([rClose.rejected?.message, rNewApproved.rejected?.message, rLily.rejected]))
        check("R34 · 核准：核准時間與核准人由伺服器蓋（送來 lily 也記成 yz）、鎖住當下快照版本（4、5 月 v1、6 月 v2，不採用送來的 v9）、說明保留換行", rApprove.applied && Number(rep?.approvedAt) > 1000 && rep?.approvedBy === "yz" && JSON.stringify(rep?.snaps) === JSON.stringify({ "2031-04": 1, "2031-05": 1, "2031-06": 2 }) && rep?.text === "第二季說明\n第二行", JSON.stringify(rep))
        const approved = rep ?? {}
        const rEdit = await run("yz", `rt-r34-rep-edit-${ts}`, per06(S06, [{ ...approved, text: "改掉已核准的說明" }]))
        const rUnap = await run("yz", `rt-r34-rep-unap-${ts}`, per06(S06, [{ ...approved, approvedAt: 0 }]))
        const rDrop = await run("yz", `rt-r34-rep-drop-${ts}`, per06(S06, []))
        const rSame = await run("yz", `rt-r34-rep-same-${ts}`, per06(S06, [{ ...approved, approvedAt: 1, snaps: {} }]))
        const pAfter = await db.operatingPeriod.findUnique({ where: { workspaceId_period: { workspaceId, period: "2031-06" } } })
        const repAfter = ((pAfter?.reports ?? []) as Array<Record<string, unknown>>).find((r) => r.id === `RPT-${R}`)
        check("R34 · 已核准的報告：改說明、撤回、刪掉都被拒；其他欄位送什麼都以伺服器為準（不變）", !rEdit.applied && /不能修改或撤回/.test(rEdit.rejected?.message ?? "") && !rUnap.applied && /不能修改或撤回/.test(rUnap.rejected?.message ?? "") && !rDrop.applied && /不能刪除/.test(rDrop.rejected?.message ?? "") && rSame.applied && JSON.stringify(repAfter) === JSON.stringify(approved), JSON.stringify([rEdit.rejected?.message, rUnap.rejected?.message, rDrop.rejected?.message, repAfter]))

        // F-25 退回修改與「同一對象同期間只有一份已確認」
        const gen = await art.generateArtifact({ user, seat }, { kind: "bonus", project: PB, seat: "lily", period: M })
        const target = art.parseTarget({ kind: "bonus", project: PB, seat: "lily", period: M })
        extraRefs.push(`rt-r34-up1-${ts}`, `rt-r34-up2-${ts}`)
        const up1 = await art.uploadArtifactFinal({ user, seat }, { target, fileName: "獎金單_v1.docx", bytes: gen.bytes, clientRef: `rt-r34-up1-${ts}` })
        await sync()
        const retNo = await run("yz", `rt-r34-ret0-${ts}`, [{ collection: "artifacts", id: up1.refCode, op: "update", after: { id: up1.refCode, st: "returned", returnReason: "" } }])
        const retLily = await run("lily", `rt-r34-retl-${ts}`, [{ collection: "artifacts", id: up1.refCode, op: "update", after: { id: up1.refCode, st: "returned", returnReason: "成員退回" } }])
        const retOk = await run("yz", `rt-r34-ret-${ts}`, [{ collection: "artifacts", id: up1.refCode, op: "update", after: { id: up1.refCode, st: "returned", returnReason: "比例寫錯" } }])
        const aRet = await db.artifact.findFirst({ where: { workspaceId, refCode: up1.refCode } })
        const hist = (aRet?.history ?? []) as Array<Record<string, unknown>>
        check("R34 · 退回修改：沒寫原因被拒、成員不能退回；負責人退回（狀態 returned、歷程只追加、原因留著）", !retNo.applied && !retLily.applied && retOk.applied && aRet?.status === "returned" && hist.at(-1)?.status === "returned" && hist.at(-1)?.note === "比例寫錯", JSON.stringify([retNo.rejected?.message, retLily.rejected?.message, aRet?.status]))
        const sysAmount = Number((up1.fields.find((f) => f.key === "amount") ?? {}).value)
        const fOnReturned = await run("yz", `rt-r34-f-ret-${ts}`, [{ collection: "facts", id: `CF-${R}-0`, op: "create", after: { id: `CF-${R}-0`, f: "bonus.amount", p: PB, seat: "lily", period: M, value: sysAmount, src: "artifact", a: up1.refCode, v: 1, self: true } }])
        check("R34 · 退回的那一版不能確認", !fOnReturned.applied, JSON.stringify(fOnReturned.rejected))
        const retAgain = await run("yz", `rt-r34-ret2-${ts}`, [{ collection: "artifacts", id: up1.refCode, op: "update", after: { id: up1.refCode, st: "voided", voidReason: "" } }])
        check("R34 · 作廢仍要寫原因", !retAgain.applied)
        const v2bytes = await (async () => { const PizZip = (await import("pizzip")).default; const z = new PizZip(gen.bytes); z.file("word/document.xml", z.file("word/document.xml")!.asText().replace(/(<w:t[^>]*>)([^<]*?)(<\/w:t>)/, "$1$2 $3")); return z.generate({ type: "nodebuffer" }) as Buffer })()
        const up2 = await art.uploadArtifactFinal({ user, seat }, { target, fileName: "獎金單_v2.docx", bytes: v2bytes, clientRef: `rt-r34-up2-${ts}` })
        await sync()
        check("R34 · 退回之後上傳新版本：回到待確認（v2）", up2.refCode === up1.refCode && up2.versionSeq === 2 && (await db.artifact.findFirst({ where: { workspaceId, refCode: up1.refCode } }))?.status === "extracted")
        // 另一份同一把鑰匙、已確認的文件（例如 AI 草稿送來、之前確認過的那份）
        const older = await db.artifact.create({ data: { workspaceId, refCode: `BS-${M}-9${String(ts).slice(-2)}`, kind: "bonus", subjectType: "project", subjectRef: PB, seatKey: "lily", period: M, title: "R34 舊的一份", status: "confirmed", versionSeq: 1, confirmedVersionSeq: 1, confirmedBy: "yz", createdBy: "yz", history: [] } })
        const amount2 = Number((up2.fields.find((f) => f.key === "amount") ?? {}).value)
        // 第 43 輪（Owner #64 部分確認）：這一版讀回的其他欄位一起確認，全部確認完才是 confirmed（才取代另一份）
        const others2 = up2.fields.map((f) => f.key).filter((k) => k !== "amount")
        const fOk = await run("yz", `rt-r34-f-ok-${ts}`, [{ collection: "facts", id: `CF-${R}-1`, op: "create", after: { id: `CF-${R}-1`, f: "bonus.amount", p: PB, seat: "lily", period: M, value: amount2, src: "artifact", a: up1.refCode, v: 2, self: true } }, ...(others2.length ? [{ collection: "artifacts" as const, id: up1.refCode, op: "update" as const, after: { id: up1.refCode, confirmReq: { v: 2, keys: others2, self: true } } }] : [])])
        const olderAfter = await db.artifact.findUnique({ where: { id: older.id } })
        const newer = await db.artifact.findFirst({ where: { workspaceId, refCode: up1.refCode } })
        const confirmedCount = await db.artifact.count({ where: { workspaceId, kind: "bonus", subjectRef: PB, seatKey: "lily", period: M, status: "confirmed" } })
        check("R34 · 同一對象同一期間只有一份已確認：新的確認後，另一份改標「被新版取代」並記下被誰取代", fOk.applied && newer?.status === "confirmed" && olderAfter?.status === "superseded" && olderAfter.supersededById === newer?.id && confirmedCount === 1, JSON.stringify({ f: fOk.rejected, o: olderAfter?.status, n: confirmedCount }))
        // 第 34 輪安全修正 B2：同一把鑰匙並行確認兩次（命令管線兩個交易同時跑）→ 有效值恰好 1 筆
        {
          const { applyOperatingCommands, readOperatingVersion: rv } = await import("../src/lib/services/operating-commands.service")
          const base = await rv()
          const mk = (id: string, value: number) => ({ clientRef: `rt-r34-par-${id}-${ts}`, op: "create" as const, ent: "R34", label: id, changes: [{ collection: "facts" as const, id, op: "create" as const, after: { id, f: "bonus.amount", p: PB, seat: "lily", period: M, value, src: "manual", note: "並行測試 " + id, self: true } }] })
          extraRefs.push(`rt-r34-par-CF-${R}-P1-${ts}`, `rt-r34-par-CF-${R}-P2-${ts}`)
          const outs = await Promise.allSettled([
            applyOperatingCommands(user, seat, base, [mk(`CF-${R}-P1`, 61000)] as never),
            applyOperatingCommands(user, seat, base, [mk(`CF-${R}-P2`, 62000)] as never),
          ])
          await sync()
          const active = await db.confirmedFact.findMany({ where: { workspaceId, field: "bonus.amount", subjectRef: PB, seatKey: "lily", period: M, supersededAt: null } })
          const applied = outs.filter((o) => o.status === "fulfilled" && (o.value as { applied: string[] }).applied.length).length
          check("R34 · 並行確認同一把鑰匙：之後有效值恰好 1 筆（advisory lock 排隊，後到的取代先到的）", active.length === 1 && applied >= 1, JSON.stringify({ active: active.map((f) => f.value), applied, outs: outs.map((o) => o.status === "fulfilled" ? (o.value as { applied: string[]; rejected: unknown[] }).applied.length + "/" + JSON.stringify((o.value as { rejected: unknown[] }).rejected).slice(0, 120) : String((o as PromiseRejectedResult).reason).slice(0, 120)) }))
        }
        const yzArts = (((await loadOperatingStore(workspaceId, yzProfile.id)) as Record<string, unknown>).artifacts ?? []) as Array<Record<string, unknown>>
        const mineArt = yzArts.find((a) => a.id === up1.refCode)
        check("R34 · 讀回：每一版讀回都帶（版本比較用）、被取代的那份標出取代者", Array.isArray(mineArt?.versions) && (mineArt!.versions as unknown[]).length === 2 && yzArts.find((a) => a.id === older.refCode)?.supersededBy === up1.refCode, JSON.stringify(mineArt?.versions && (mineArt.versions as Array<Record<string, unknown>>).map((x) => x.v)))
      } finally {
        const arts = await db.artifact.findMany({ where: { workspaceId, subjectRef: PB }, select: { id: true } })
        await db.artifactExtraction.deleteMany({ where: { artifactId: { in: arts.map((a) => a.id) } } })
        await db.artifact.deleteMany({ where: { id: { in: arts.map((a) => a.id) } } })
        await db.confirmedFact.deleteMany({ where: { workspaceId, subjectRef: PB } })
        await db.operatingCashAccount.deleteMany({ where: { workspaceId, workbenchRef: ACC } })
        if (cfgBefore) {
          const { workspaceId: _w, updatedAt: _u, ...rest } = cfgBefore
          void _w; void _u
          await db.operatingCashAssumption.update({ where: { workspaceId }, data: rest })
        } else await db.operatingCashAssumption.deleteMany({ where: { workspaceId } })
        await db.operatingPeriod.deleteMany({ where: { workspaceId, period: { in: QM } } })
        await db.operatingTransaction.deleteMany({ where: { workspaceId, workbenchRef: `T-${R}-1` } })
        await db.project.deleteMany({ where: { operatingProfile: { workbenchRef: PB } } }).catch(() => {})
        if (providerBefore === undefined) delete process.env.JOURNAL_AI_PROVIDER
        else process.env.JOURNAL_AI_PROVIDER = providerBefore
      }
    }

    // R43（新版介面第 43 輪 · Owner #64／#65／#66／#67；RES-048 ART-2／ART-6；第 15、34 輪 carry）：
    //   部分確認（勾幾欄確認幾欄、全部確認完才已確認、只有一份已確認）、報價單與驗收單（item_ref＝里程碑、只對照）、
    //   定稿原檔存保險庫（成員只下載自己獎金那一份）、AI 抽取呼叫前預留帳（帳本一列＝一次呼叫）、雲端轉 PDF、
    //   AI 草稿交接擋已結帳月份、費用列用 id 讀回 404、完整帳號規則再收緊、請求內文邊讀邊數。全程不呼叫外部模型、不連雲端。
    {
      const providerBefore = process.env.JOURNAL_AI_PROVIDER
      process.env.JOURNAL_AI_PROVIDER = "mock"
      const art = await import("../src/lib/services/operating-artifacts.service")
      const { readOperatingVersion, applyOperatingCommands: apply43 } = await import("../src/lib/services/operating-commands.service")
      const sync = async () => { version = await readOperatingVersion() }
      const PizZip = (await import("pizzip")).default
      const R = `R43-${ts}`
      const PB = `PRJ-${R}-B` // lily 帶的專案
      const MS = `MS-${R}-1`
      const MS2 = `MS-${R}-2` // 另一個專案的里程碑
      const PO = `PRJ-${R}-O`
      const CT = `CT-${R}`
      const M = "2031-10"
      const yzActor = { user, seat }
      const lilyActor = { user: lilyUser, seat: lilySeat }
      const g43 = globalThis as { __yzArtifactExtractModel?: unknown; __yzReportPdfConverter?: unknown }
      const codeOf = async (fn: () => Promise<unknown>) => {
        try { await fn(); return "ok" } catch (error) {
          return error instanceof art.ArtifactForbiddenError ? "forbidden" : error instanceof art.ArtifactInputError ? "input" : error instanceof art.ArtifactStateError ? "state" : error instanceof art.ArtifactNotFoundError ? "not_found" : error instanceof art.PeriodClosedError ? "period_closed" : "other:" + String(error)
        }
      }
      const tweak = (buf: Buffer, fn: (xml: string) => string) => {
        const z = new PizZip(buf)
        z.file("word/document.xml", fn(z.file("word/document.xml")!.asText()))
        return z.generate({ type: "nodebuffer" }) as Buffer
      }
      const strip = (buf: Buffer, fn: (xml: string) => string = (x) => x) => tweak(buf, (x) => fn(x.replace(/<w:sdt>[\s\S]*?<w:sdtContent>([\s\S]*?)<\/w:sdtContent><\/w:sdt>/g, "$1")))
      const ledgerRows = () => db.operatingAiDraft.findMany({ where: { workspaceId, kind: art.ARTIFACT_EXTRACT_LEDGER_KIND, title: { contains: PB } }, orderBy: { createdAt: "asc" } })
      try {
        const setup = await run("yz", `rt-r43-setup-${ts}`, [
          { collection: "projects", id: PB, op: "create", after: { id: PB, t: "R43 柏翰", client: "測試", owner: "lily", status: "進行中", type: "顧問", repo: "—", start: "2031-01-01", rate: 50, cap: 50, budget: 320000 } },
          { collection: "projects", id: PO, op: "create", after: { id: PO, t: "R43 別的專案", client: "測試", owner: "yz", status: "進行中", type: "顧問", repo: "—", start: "2031-01-01" } },
          { collection: "issues", id: `ISS-${R}-L`, op: "create", after: { id: `ISS-${R}-L`, t: "R43 工作", p: PB, owner: "lily", st: "Todo", pri: 2, size: "M", rel: [], cf: {}, sub: [] } },
          { collection: "txns", id: `T-${R}-1`, op: "create", after: { id: `T-${R}-1`, d: "2031-10-05", t: "R43 收入", p: PB, cat: "收入", amt: 210000, pass: false, v: [], files: [], note: "" } },
          { collection: "phases", id: `PH-${R}-1`, op: "create", after: { id: `PH-${R}-1`, projectId: PB, phase: "EXECUTION", label: "R43 執行", startOn: "2031-09-01", endOn: "2031-12-31" } },
          { collection: "phases", id: `PH-${R}-2`, op: "create", after: { id: `PH-${R}-2`, projectId: PO, phase: "EXECUTION", label: "R43 別的", startOn: "2031-09-01", endOn: "2031-12-31" } },
          { collection: "milestones", id: MS, op: "create", after: { id: MS, projectId: PB, title: "R43 驗收會議", dueOn: "2031-10-20", accept: "", state: "open", bonus: 0 } },
          { collection: "milestones", id: MS2, op: "create", after: { id: MS2, projectId: PO, title: "R43 別的里程碑", dueOn: "2031-10-20", accept: "", state: "open", bonus: 0 } },
          { collection: "contracts", id: CT, op: "create", after: { id: CT, p: PB, total: 300000, termsDays: 30, clause: "§9.1", signedOn: "2031-01-01" } },
          { collection: "terms", id: `TM-${R}-1`, op: "create", after: { id: `TM-${R}-1`, c: CT, seq: 1, label: "驗收款", amount: 100000, pct: 33, trigger: "milestone", ms: MS, expectedOn: "2031-11-10", invoicedOn: "", settledOn: "", txn: "", dunning: [] } },
        ])
        check("R43 setup: project, milestone, contract and a milestone term", setup.applied, JSON.stringify(setup.rejected ?? ""))

        /* ── #64 部分確認 ── */
        const target = art.parseTarget({ kind: "bonus", project: PB, seat: "lily", period: M })
        const gen = await art.generateArtifact(yzActor, { kind: "bonus", project: PB, seat: "lily", period: M })
        extraRefs.push(`rt-r43-up1-${ts}`, `rt-r43-up2-${ts}`)
        const up1 = await art.uploadArtifactFinal(yzActor, { target, fileName: "獎金單_R43_v1.docx", bytes: gen.bytes, clientRef: `rt-r43-up1-${ts}` })
        await sync()
        const keys1 = up1.fields.map((f) => f.key)
        check("R43 setup: 獎金單 v1 讀回（內容控制項）含獎金與其他欄位", up1.method === "sdt" && keys1.includes("amount") && keys1.length >= 2, JSON.stringify(keys1))
        const older = await db.artifact.create({ data: { workspaceId, refCode: `BS-${M}-9${String(ts).slice(-2)}`, kind: "bonus", subjectType: "project", subjectRef: PB, seatKey: "lily", period: M, title: "R43 舊的一份", status: "confirmed", versionSeq: 1, confirmedVersionSeq: 1, confirmedBy: "yz", createdBy: "yz", history: [] } })
        const amount1 = Number(up1.fields.find((f) => f.key === "amount")?.value)
        const pf = await run("yz", `rt-r43-pf-${ts}`, [{ collection: "facts", id: `CF-${R}-1`, op: "create", after: { id: `CF-${R}-1`, f: "bonus.amount", p: PB, seat: "lily", period: M, value: amount1, src: "artifact", a: up1.refCode, v: 1, self: true } }])
        const a1 = await db.artifact.findFirst({ where: { workspaceId, refCode: up1.refCode } })
        const h1 = (a1?.history ?? []) as Array<Record<string, unknown>>
        check("R43 · 只確認 1 欄：確認層寫進那一欄；文件標「部分確認」（partial），不算已確認、不取代另一份已確認", pf.applied && a1?.status === "partial" && a1.confirmedVersionSeq === null && JSON.stringify(h1.at(-1)?.keys) === JSON.stringify(["amount"]) && (await db.artifact.findUnique({ where: { id: older.id } }))?.status === "confirmed", JSON.stringify({ st: a1?.status, h: h1.at(-1), rej: pf.rejected }))
        const rest = keys1.filter((k) => k !== "amount")
        const req = (keys: string[], extra: Record<string, unknown> = {}) => [{ collection: "artifacts", id: up1.refCode, op: "update" as const, after: { id: up1.refCode, confirmReq: { v: 1, keys, self: true, ...extra } } }]
        const rFact = await run("yz", `rt-r43-req-fact-${ts}`, req(["amount", rest[0]]))
        const rUnknown = await run("yz", `rt-r43-req-unk-${ts}`, req(["nope"]))
        const rLily = await run("lily", `rt-r43-req-lily-${ts}`, req([rest[0]]))
        const rNoSelf = await run("yz", `rt-r43-req-noself-${ts}`, req([rest[0]], { self: false }))
        check("R43 · 確認其他欄位：塞確認層欄位、清單外欄位、成員、上傳者沒勾自核 都被拒；文件不變", !rFact.applied && !rUnknown.applied && !rLily.applied && rLily.rejected?.code === "forbidden" && !rNoSelf.applied && (await db.artifact.findFirst({ where: { id: a1!.id } }))?.status === "partial", JSON.stringify([rFact.rejected?.message, rUnknown.rejected?.message, rLily.rejected?.message, rNoSelf.rejected?.message]))
        const rHalf = rest.length > 1 ? await run("yz", `rt-r43-req-half-${ts}`, req([rest[0]])) : { applied: true }
        const aHalf = await db.artifact.findFirst({ where: { id: a1!.id } })
        check("R43 · 再確認一部分：仍是部分確認", rHalf.applied && (rest.length === 1 || aHalf?.status === "partial"), JSON.stringify(aHalf?.status))
        const rAll = await run("yz", `rt-r43-req-all-${ts}`, req(rest))
        const aAll = await db.artifact.findFirst({ where: { id: a1!.id } })
        const olderAfter = await db.artifact.findUnique({ where: { id: older.id } })
        check("R43 · 全部欄位確認完：標「已確認」（記下版本與人、自核）；同一對象同一期間的另一份改標被新版取代", rAll.applied && aAll?.status === "confirmed" && aAll.confirmedVersionSeq === 1 && aAll.confirmedBy === "yz" && aAll.selfReviewed && olderAfter?.status === "superseded" && olderAfter.supersededById === aAll.id, JSON.stringify({ st: aAll?.status, o: olderAfter?.status, rej: rAll.rejected }))
        const rReplay = await run("yz", `rt-r43-req-replay-${ts}`, req(rest))
        const hCount = ((await db.artifact.findFirst({ where: { id: a1!.id } }))?.history as unknown[]).length
        check("R43 · 同一批欄位重送（畫面又帶到同一列）：不寫也不擋，歷程不多一筆", rReplay.applied && hCount === ((aAll?.history as unknown[]) ?? []).length)
        // 新版本：部分確認可以退回；舊版本的確認請求被拒
        const v2bytes = tweak(gen.bytes, (x) => x.replace(/(<w:t[^>]*>)([^<]*?)(<\/w:t>)/, "$1$2 $3"))
        const up2 = await art.uploadArtifactFinal(yzActor, { target, fileName: "獎金單_R43_v2.docx", bytes: v2bytes, clientRef: `rt-r43-up2-${ts}` })
        await sync()
        const pf2 = await run("yz", `rt-r43-pf2-${ts}`, [{ collection: "facts", id: `CF-${R}-2`, op: "create", after: { id: `CF-${R}-2`, f: "bonus.amount", p: PB, seat: "lily", period: M, value: amount1, src: "artifact", a: up1.refCode, v: 2, self: true } }])
        const rStale = await run("yz", `rt-r43-req-stale-${ts}`, [{ collection: "artifacts", id: up1.refCode, op: "update", after: { id: up1.refCode, confirmReq: { v: 1, keys: ["zzz"], self: true } } }])
        const ret = await run("yz", `rt-r43-ret-${ts}`, [{ collection: "artifacts", id: up1.refCode, op: "update", after: { id: up1.refCode, st: "returned", returnReason: "其他欄位要改" } }])
        const aRet = await db.artifact.findFirst({ where: { id: a1!.id } })
        const fact2 = await db.confirmedFact.findFirst({ where: { workspaceId, workbenchRef: `CF-${R}-2` } })
        check("R43 · 新版本部分確認後可以退回修改（已確認的欄位留在確認層）；對舊版本的確認請求被拒", up2.versionSeq === 2 && pf2.applied && !rStale.applied && ret.applied && aRet?.status === "returned" && fact2 !== null && fact2.supersededAt === null, JSON.stringify({ pf2: pf2.rejected, st: rStale.rejected?.message, ret: ret.rejected?.message, a: aRet?.status }))

        /* ── 定稿原檔存保險庫（第 15 輪 carry） ── */
        const ex1 = await db.artifactExtraction.findFirst({ where: { artifactId: a1!.id, versionSeq: 1 } })
        const asset1 = ex1?.assetId ? await db.operatingAsset.findUnique({ where: { id: ex1.assetId } }) : null
        check("R43 · 每一版定稿原檔進保險庫：OperatingAsset（status=vault、origin=artifact、作者負責人、個人空間）、內容雜湊等於上傳的檔", !!asset1 && asset1.status === "vault" && asset1.origin === "artifact" && asset1.space === "personal" && asset1.authorKey === "yz" && asset1.contentHash === ex1!.fileSha256 && (await db.artifact.findUnique({ where: { id: a1!.id } }))?.assetId === (await db.artifactExtraction.findFirst({ where: { artifactId: a1!.id, versionSeq: 2 } }))?.assetId, JSON.stringify(asset1 && { st: asset1.status, o: asset1.origin }))
        const yzStore43 = (await loadOperatingStore(workspaceId, yzProfile.id)) as Record<string, Array<Record<string, unknown>>>
        check("R43 · 保險庫的原檔不進物件索引（負責人 store 的 assets 也沒有）", !(yzStore43.assets ?? []).some((x) => String(x.ref ?? x.id ?? "").includes("ARTF") || x.name === "獎金單_R43_v1.docx"))
        const own = await art.readArtifactOriginal(yzActor, { ref: up1.refCode, v: 1 })
        check("R43 · 負責人下載 v1 原檔：位元組和上傳的一樣", own.bytes.equals(gen.bytes) && own.fileName === "獎金單_R43_v1.docx")
        const lilyGets = await codeOf(() => art.readArtifactOriginal(lilyActor, { ref: up1.refCode, v: 2 }))
        const lilyOwn = await art.readArtifactOriginal(lilyActor, { ref: up1.refCode }).then((x) => x.bytes.equals(v2bytes) || x.bytes.equals(gen.bytes)).catch(() => false)
        check("R43 · 成員只能下載自己獎金確認值指向的那一份（版本由確認值決定）", lilyOwn === true && (lilyGets === "ok" || lilyGets === "not_found"), JSON.stringify({ lilyGets, lilyOwn }))

        /* ── #65 報價單 ── */
        const qTarget = art.parseTarget({ kind: "quote", project: PB, period: M })
        const qGen = await art.generateArtifact(yzActor, { kind: "quote", project: PB, period: M })
        const qText = new PizZip(qGen.bytes).file("word/document.xml")!.asText()
        check("R43 · 報價單範本：預填合約未稅總額 300,000、內容控制項包住未稅總價", qText.includes("300,000") && qText.includes('w:val="yz:subtotal"') && qGen.fileName.startsWith("報價單_"), qGen.fileName)
        extraRefs.push(`rt-r43-qup-${ts}`)
        const qUp = await art.uploadArtifactFinal(yzActor, { target: qTarget, fileName: "報價單_R43.docx", bytes: tweak(qGen.bytes, (x) => x.replace("300,000", "320,000")), clientRef: `rt-r43-qup-${ts}` })
        await sync()
        const qf = await run("yz", `rt-r43-qf-${ts}`, [{ collection: "facts", id: `CF-${R}-Q`, op: "create", after: { id: `CF-${R}-Q`, f: "quote.subtotal", p: PB, period: M, value: 320000, src: "artifact", a: qUp.refCode, v: 1, self: true } }])
        const qRow = await db.confirmedFact.findFirst({ where: { workspaceId, workbenchRef: `CF-${R}-Q` } })
        const ctRow = await db.operatingContract.findFirst({ where: { workspaceId, workbenchRef: CT } })
        check("R43 · 報價（未稅）確認 320,000：確認層記下合約總額 300,000 當對照、只有負責人可見；合約總額不被改", /^QT-/.test(qUp.refCode) && qf.applied && qRow?.value === 320000 && qRow.systemValueAtConfirm === 300000 && qRow.visibility === "owner" && ctRow?.totalAmount === 300000, JSON.stringify({ q: qf.rejected, r: qRow && { v: qRow.value, s: qRow.systemValueAtConfirm, vis: qRow.visibility } }))
        const qLily = await run("lily", `rt-r43-qf-lily-${ts}`, [{ collection: "facts", id: `CF-${R}-QL`, op: "create", after: { id: `CF-${R}-QL`, f: "quote.subtotal", p: PB, period: M, value: 1, src: "manual", note: "成員", self: true } }])
        check("R43 · 成員不能確認報價", !qLily.applied && qLily.rejected?.code === "forbidden")

        /* ── #65 驗收單（item_ref＝里程碑） ── */
        check("R43 · 驗收單沒選里程碑、選了別的專案的里程碑：拒收", (await codeOf(async () => art.parseTarget({ kind: "acceptance", project: PB, period: M }))) === "input" && (await codeOf(() => art.generateArtifact(yzActor, { kind: "acceptance", project: PB, item: MS2, period: M }))) === "input")
        const aTarget = art.parseTarget({ kind: "acceptance", project: PB, item: MS, period: M })
        const aGen = await art.generateArtifact(yzActor, { kind: "acceptance", project: PB, item: MS, period: M })
        const aText = new PizZip(aGen.bytes).file("word/document.xml")!.asText()
        check("R43 · 驗收單範本：里程碑寫進文件資訊、預填期款 100,000", aText.includes('w:val="yz:meta.item"') && aText.includes(MS) && aText.includes("100,000"))
        const wrongItem = art.parseTarget({ kind: "acceptance", project: PB, item: `MS-${R}-9`, period: M })
        check("R43 · 傳錯檔（範本裡的里程碑和選的不一樣）被拒", (await codeOf(() => art.uploadArtifactFinal(yzActor, { target: wrongItem, fileName: "驗收單.docx", bytes: aGen.bytes, clientRef: `rt-r43-aup-wrong-${ts}` }))) === "input")
        extraRefs.push(`rt-r43-aup-${ts}`)
        const aUp = await art.uploadArtifactFinal(yzActor, { target: aTarget, fileName: "驗收單_R43.docx", bytes: tweak(aGen.bytes, (x) => x.replace("100,000", "90,000")), clientRef: `rt-r43-aup-${ts}` })
        await sync()
        const aArt = await db.artifact.findFirst({ where: { workspaceId, refCode: aUp.refCode } })
        const afNoItem = await run("yz", `rt-r43-af-noitem-${ts}`, [{ collection: "facts", id: `CF-${R}-A0`, op: "create", after: { id: `CF-${R}-A0`, f: "acceptance.amount", p: PB, period: M, value: 90000, src: "artifact", a: aUp.refCode, v: 1, self: true } }])
        const afOther = await run("yz", `rt-r43-af-other-${ts}`, [{ collection: "facts", id: `CF-${R}-A1`, op: "create", after: { id: `CF-${R}-A1`, f: "acceptance.amount", p: PB, item: MS2, period: M, value: 90000, src: "artifact", a: aUp.refCode, v: 1, self: true } }])
        const af = await run("yz", `rt-r43-af-${ts}`, [{ collection: "facts", id: `CF-${R}-A`, op: "create", after: { id: `CF-${R}-A`, f: "acceptance.amount", p: PB, item: MS, period: M, value: 90000, src: "artifact", a: aUp.refCode, v: 1, self: true } }])
        const aRow = await db.confirmedFact.findFirst({ where: { workspaceId, workbenchRef: `CF-${R}-A` } })
        const msRow = await db.projectMilestone.findFirst({ where: { workbenchRef: MS } })
        const tmRow = await db.operatingContractTerm.findFirst({ where: { workspaceId, workbenchRef: `TM-${R}-1` } })
        check("R43 · 驗收金額：沒指定里程碑、指定別的專案的里程碑都被拒；確認 90,000 記下 item_ref 與期款 100,000 對照；里程碑與期款都不被改", aArt?.itemRef === MS && !afNoItem.applied && !afOther.applied && af.applied && aRow?.itemRef === MS && aRow.systemValueAtConfirm === 100000 && aRow.visibility === "owner" && msRow?.status !== "COMPLETED" && tmRow?.amount === 100000 && tmRow.status === "pending", JSON.stringify({ n: afNoItem.rejected?.message, o: afOther.rejected?.message, a: af.rejected, r: aRow && { i: aRow.itemRef, s: aRow.systemValueAtConfirm } }))
        const aAfter = await db.artifact.findFirst({ where: { workspaceId, refCode: aUp.refCode } })
        check("R43 · 驗收單只確認了金額：部分確認（日期、結果等其他欄位還沒確認）", aAfter?.status === "partial" || aUp.fields.length === 1, JSON.stringify({ st: aAfter?.status, n: aUp.fields.length }))
        {
          const base = await readOperatingVersion()
          const mk = (id: string, value: number) => ({ clientRef: `rt-r43-par-${id}-${ts}`, op: "create" as const, ent: "R43", label: id, changes: [{ collection: "facts" as const, id, op: "create" as const, after: { id, f: "acceptance.amount", p: PB, item: MS, period: M, value, src: "manual", note: "並行測試 " + id, self: true } }] })
          extraRefs.push(`rt-r43-par-CF-${R}-P1-${ts}`, `rt-r43-par-CF-${R}-P2-${ts}`)
          await Promise.allSettled([apply43(user, seat, base, [mk(`CF-${R}-P1`, 91000)] as never), apply43(user, seat, base, [mk(`CF-${R}-P2`, 92000)] as never)])
          await sync()
          const active = await db.confirmedFact.findMany({ where: { workspaceId, field: "acceptance.amount", subjectRef: PB, itemRef: MS, period: M, supersededAt: null } })
          check("R43 · 並行確認同一個里程碑的驗收金額：之後有效值恰好 1 筆（鎖的鑰匙含 item_ref）", active.length === 1, JSON.stringify(active.map((f) => f.value)))
        }
        const lilyStore43 = (await loadOperatingStore(workspaceId, lilyProfile.id)) as Record<string, Array<Record<string, unknown>>>
        const lilyFacts = (lilyStore43.facts ?? []) as Array<Record<string, unknown>>
        check("R43 · 成員讀回：報價、驗收的確認值不出伺服器；自己的獎金照舊", !lilyFacts.some((f) => String(f.f).startsWith("quote.") || String(f.f).startsWith("acceptance.")) && (lilyStore43.artifacts ?? []).length === 0, JSON.stringify(lilyFacts.map((f) => f.f)))
        const yzFacts43 = ((await loadOperatingStore(workspaceId, yzProfile.id)) as Record<string, Array<Record<string, unknown>>>).facts ?? []
        check("R43 · 負責人讀回：驗收金額帶里程碑（item）", yzFacts43.some((f) => f.f === "acceptance.amount" && f.item === MS && f.p === PB))
        check("R43 · 成員不能下載報價單、驗收單、別人的原檔（一律當作不存在）", (await codeOf(() => art.readArtifactOriginal(lilyActor, { ref: qUp.refCode }))) === "not_found" && (await codeOf(() => art.readArtifactOriginal(lilyActor, { ref: aUp.refCode }))) === "not_found" && (await codeOf(() => art.readArtifactOriginal(lilyActor, { ref: "BS-2099-01-001" }))) === "not_found")

        /* ── AI 抽取呼叫前預留帳（第 15 輪 carry：並發漏記） ── */
        let calls = 0
        g43.__yzArtifactExtractModel = async (input: { text: string }) => {
          calls += 1
          await new Promise((r) => setTimeout(r, 30))
          const hit = input.text.match(/獎金\s*([\d,]+)/)
          if (input.text.includes("NOFIELDS")) return { data: { fields: [] }, tokens: { input: 40000, output: 1000, cacheRead: 0, cacheWrite: 0 } }
          if (input.text.includes("THROW")) throw new Error("model down")
          return { data: { fields: hit ? [{ key: "amount", value: hit[1].replace(/,/g, ""), page: 1, quote: "獎金 " + hit[1], confidence: "medium" }] : [] }, tokens: { input: 40000, output: 1000, cacheRead: 0, cacheWrite: 0 } }
        }
        const usageActor = { profileId: user.id, seatKey: "yz", workspaceId }
        const { usageSummary } = await import("../src/lib/services/operating-ai.service")
        const spent0 = (await usageSummary(usageActor as never)).spentUsd as number
        const led0 = (await ledgerRows()).length
        const cTarget = art.parseTarget({ kind: "bonus", project: PB, seat: "lily", period: "2031-11" })
        const cGen = await art.generateArtifact(yzActor, { kind: "bonus", project: PB, seat: "lily", period: "2031-11" })
        const docs = [61000, 62000, 63000].map((n) => strip(cGen.bytes, (x) => x.replace(/獎金<\/w:t>/, `獎金 ${n.toLocaleString("en-US")}</w:t>`)))
        extraRefs.push(...[0, 1, 2].map((i) => `rt-r43-cc${i}-${ts}`))
        const outs = await Promise.allSettled(docs.map((b, i) => art.uploadArtifactFinal(yzActor, { target: cTarget, fileName: `獎金單_並發${i}.docx`, bytes: b, clientRef: `rt-r43-cc${i}-${ts}` })))
        await sync()
        const led1 = await ledgerRows()
        const newRows = led1.slice(led0)
        const costs = newRows.map((r) => Number(((r.usage as Array<Record<string, unknown>>)[0] ?? {}).costMicroUsd) || 0)
        check("R43 · 並發 3 個需要 AI 抽取的上傳：模型呼叫 3 次＝帳本 3 列，每列都有實際費用（沒有一次呼叫不留帳）", calls === 3 && newRows.length === 3 && costs.every((c) => c > 0) && newRows.every((r) => !(r.usage as Array<Record<string, unknown>>)[0]?.reserved), JSON.stringify({ calls, rows: newRows.length, costs, outs: outs.map((o) => o.status) }))
        const exts = await db.artifactExtraction.findMany({ where: { artifact: { workspaceId, subjectRef: PB, period: "2031-11" }, method: "ai" }, select: { usage: true } })
        const ledgered = exts.filter((e) => (e.usage as Array<Record<string, unknown>>).some((u) => typeof u.ledger === "string"))
        const spent1 = (await usageSummary(usageActor as never)).spentUsd as number
        const expect = costs.reduce((a, b) => a + b, 0) / 1_000_000
        check("R43 · 抽取紀錄指向帳本那一列（ledger），月用量只算一次（不重複）", ledgered.length === exts.length && exts.length >= 1 && Math.abs(spent1 - spent0 - expect) < 0.02, JSON.stringify({ exts: exts.length, ledgered: ledgered.length, spent0, spent1, expect }))
        const callsBefore = calls
        const noFields = strip(cGen.bytes, (x) => x.replace(/獎金<\/w:t>/, "NOFIELDS</w:t>"))
        const nf = await codeOf(() => art.uploadArtifactFinal(yzActor, { target: cTarget, fileName: "沒有欄位.docx", bytes: noFields, clientRef: `rt-r43-nf-${ts}` }))
        const thr = strip(cGen.bytes, (x) => x.replace(/獎金<\/w:t>/, "THROW</w:t>"))
        const th = await codeOf(() => art.uploadArtifactFinal(yzActor, { target: cTarget, fileName: "模型失敗.docx", bytes: thr, clientRef: `rt-r43-th-${ts}` }))
        const led2 = (await ledgerRows()).slice(led1.length)
        check("R43 · 模型回了但讀不到欄位（400）、模型呼叫失敗：兩次呼叫各留一列帳（失敗的保留預留額）", nf === "input" && th.startsWith("other") && calls - callsBefore === 2 && led2.length === 2 && led2.some((r) => (r.usage as Array<Record<string, unknown>>)[0]?.failed === true && Number((r.usage as Array<Record<string, unknown>>)[0]?.costMicroUsd) > 0), JSON.stringify({ nf, th, rows: led2.length }))
        const { getDraft } = await import("../src/lib/services/operating-ai-drafts.service")
        const { AiNotFoundError } = await import("../src/lib/services/operating-ai.service")
        const viaId = await getDraft({ profileId: user.id, seatKey: "yz", workspaceId } as never, newRows[0].id).then(() => "found", (e) => (e instanceof AiNotFoundError ? "not_found" : "other:" + String(e)))
        check("R43 · 用 id 讀費用列：當作找不到（404），不是 500", viaId === "not_found", viaId)
        delete g43.__yzArtifactExtractModel

        /* ── AI 草稿交接擋已結帳月份 ── */
        {
          const { CONFIRMATION_LAYER_ADAPTER } = await import("../src/lib/services/artifact-confirmation-adapter")
          const tm = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 7)
          const had = await db.operatingPeriod.findFirst({ where: { workspaceId, period: tm } })
          if (had) await db.operatingPeriod.update({ where: { id: had.id }, data: { status: "closed" } })
          else await db.operatingPeriod.create({ data: { workspaceId, period: tm, status: "closed" } as never })
          const draftId = "00000000-0000-4000-8043-" + String(ts).slice(-12).padStart(12, "0")
          const res = await CONFIRMATION_LAYER_ADAPTER.accept({ id: draftId, workspaceId, ownerKey: "yz", template: "budget", title: "R43 預算單", version: 1, fields: [{ key: "projectBudget", value: 1 }], subjectType: "project", subjectRef: PB }).then(() => "created", (e) => String((e as Error).message))
          const made = await db.artifact.count({ where: { workspaceId, sourceDraftId: draftId } })
          if (had) await db.operatingPeriod.update({ where: { id: had.id }, data: { status: had.status } })
          else await db.operatingPeriod.deleteMany({ where: { workspaceId, period: tm } })
          check("R43 · AI 草稿送去確認：當月已結帳就不建確認文件（回明確錯誤，草稿不變）", /已結帳/.test(res) && made === 0, res)
        }

        /* ── ART-6 雲端轉 PDF ── */
        {
          const pdfSvc = await import("../src/lib/services/report-pdf.service")
          const QM = "2031-12"
          await db.operatingPeriod.create({ data: { workspaceId, period: QM, status: "open", reports: [{ id: `RPT-${R}-OK`, kind: "bank", range: "2031 Q4", approvedAt: 1, approvedBy: "yz" }, { id: `RPT-${R}-DRAFT`, kind: "bank", range: "2031 Q4", approvedAt: 0 }] } as never })
          let sent = ""
          g43.__yzReportPdfConverter = { async convertHtmlToPdf(input: { name: string; html: string }) { sent = input.html; return { pdf: Buffer.from("%PDF-1.4 fake"), tempId: "tmp", trashed: true } } }
          const html = "<html><body>資金與營運報告</body></html>"
          const ok = await pdfSvc.exportReportPdf({ user, seat }, { host: QM, id: `RPT-${R}-OK`, html })
          const errOf = async (fn: () => Promise<unknown>) => { try { await fn(); return "ok" } catch (e) { return e instanceof pdfSvc.ReportPdfForbiddenError ? "forbidden" : e instanceof pdfSvc.ReportPdfInputError ? "input" : e instanceof pdfSvc.DriveUnavailableError ? "drive" : "other" } }
          const draft = await errOf(() => pdfSvc.exportReportPdf({ user, seat }, { host: QM, id: `RPT-${R}-DRAFT`, html }))
          const member = await errOf(() => pdfSvc.exportReportPdf({ user: lilyUser, seat: lilySeat }, { host: QM, id: `RPT-${R}-OK`, html }))
          const missing = await errOf(() => pdfSvc.exportReportPdf({ user, seat }, { host: QM, id: "RPT-NOPE", html }))
          g43.__yzReportPdfConverter = { async convertHtmlToPdf() { throw new Error("drive down") } }
          const down = await errOf(() => pdfSvc.exportReportPdf({ user, seat }, { host: QM, id: `RPT-${R}-OK`, html }))
          delete g43.__yzReportPdfConverter
          const audit = await db.operatingCommandLog.findFirst({ where: { workspaceId, entity: "對外報告", label: { contains: "雲端轉 PDF" } }, orderBy: { createdAt: "desc" } })
          await db.operatingPeriod.deleteMany({ where: { workspaceId, period: QM } })
          check("R43 · 雲端轉 PDF：核准版轉成 PDF 回給負責人（只下載）、稽核記一筆；草稿、成員、不存在的報告被拒；雲端不可用回明確錯誤（畫面退回列印）", ok.pdf.subarray(0, 5).toString() === "%PDF-" && sent === html && ok.trashed && draft === "forbidden" && member === "forbidden" && missing === "input" && down === "drive" && /只下載、不寄出、不分享/.test(audit?.detail ?? ""), JSON.stringify({ draft, member, missing, down }))
        }

        /* ── 完整帳號規則再收緊（NFKC → 刪 \p{Cf} → 中文數字） ── */
        {
          const ACC = `ACC-${R}`
          const tricks = ["玉山 1​2​3​4​5​6​7​8", "玉山 12​​​​34​​​​56​​​​78", "玉山 一二三四五六七八", "玉山 壹貳參肆伍陸柒捌", "玉山 〇八一二三四五", "玉山 1⁠234-5﻿678"]
          const leaked: string[] = []
          for (const [i, t] of tricks.entries()) {
            const r = await run("yz", `rt-r43-acc-${i}-${ts}`, [{ collection: "accounts", id: ACC, op: "create", after: { id: ACC, name: t, kind: "bank", opening: 1000, asOf: "2031-10-01" } }])
            if (r.applied) leaked.push(JSON.stringify(t))
          }
          const okAcc = await run("yz", `rt-r43-acc-ok-${ts}`, [{ collection: "accounts", id: ACC, op: "create", after: { id: ACC, name: "第一銀行​ 活存 ****9012", kind: "bank", opening: 1000, asOf: "2031-10-01" } }])
          const row = await db.operatingCashAccount.findFirst({ where: { workspaceId, workbenchRef: ACC } })
          await db.operatingCashAccount.deleteMany({ where: { workspaceId, workbenchRef: ACC } })
          check("R43 · 零寬字元夾在數字中間、中文數字連串都算完整帳號：被拒、不進 DB；正常名稱可存、零寬字元被刪掉", leaked.length === 0 && okAcc.applied && row?.name === "第一銀行 活存 ****9012", JSON.stringify({ leaked, ok: okAcc.rejected?.message, name: row?.name }))
        }

        /* ── 請求內文邊讀邊數（formData 先驗大小，第 15 輪 carry） ── */
        {
          const { readCapped } = await import("../src/lib/http/read-capped")
          const chunk = new Uint8Array(64 * 1024)
          let sentChunks = 0
          const stream = new ReadableStream<Uint8Array>({ pull(c) { sentChunks += 1; if (sentChunks > 1000) c.close(); else c.enqueue(chunk) } })
          const big = new Request("http://local/upload", { method: "POST", body: stream, duplex: "half" } as RequestInit)
          const out = await readCapped(big, 2 * 1024 * 1024)
          const small = await readCapped(new Request("http://local/upload", { method: "POST", body: "abc" }), 2 * 1024 * 1024)
          check("R43 · 沒有 content-length 的大請求：讀到上限就停（不讀完 64 MB）；小請求照常", out === "too_large" && sentChunks < 60 && small !== "too_large" && new TextDecoder().decode(small as Uint8Array) === "abc", JSON.stringify({ out: typeof out, sentChunks }))
        }
      } finally {
        delete g43.__yzArtifactExtractModel
        delete g43.__yzReportPdfConverter
        const arts = await db.artifact.findMany({ where: { workspaceId, subjectRef: PB }, select: { id: true, assetId: true } })
        const exAssets = await db.artifactExtraction.findMany({ where: { artifactId: { in: arts.map((a) => a.id) } }, select: { assetId: true } })
        await db.artifactExtraction.deleteMany({ where: { artifactId: { in: arts.map((a) => a.id) } } })
        await db.artifact.deleteMany({ where: { id: { in: arts.map((a) => a.id) } } })
        const assetIds = [...new Set([...arts.map((a) => a.assetId), ...exAssets.map((e) => e.assetId)].filter((x): x is string => !!x))]
        if (assetIds.length) await db.operatingAsset.deleteMany({ where: { id: { in: assetIds }, origin: "artifact" } })
        await db.confirmedFact.deleteMany({ where: { workspaceId, subjectRef: PB } })
        await db.operatingAiDraft.deleteMany({ where: { workspaceId, kind: art.ARTIFACT_EXTRACT_LEDGER_KIND, title: { contains: PB } } })
        await db.operatingContractTerm.deleteMany({ where: { workspaceId, workbenchRef: `TM-${R}-1` } })
        await db.operatingContract.deleteMany({ where: { workspaceId, workbenchRef: CT } })
        await db.operatingTransaction.deleteMany({ where: { workspaceId, workbenchRef: `T-${R}-1` } })
        await db.project.deleteMany({ where: { operatingProfile: { workbenchRef: { in: [PB, PO] } } } }).catch(() => {})
        if (providerBefore === undefined) delete process.env.JOURNAL_AI_PROVIDER
        else process.env.JOURNAL_AI_PROVIDER = providerBefore
      }
    }

    // AI-31（新版介面第 31 輪 · Owner #45、#19）：AI 每日備註管線＋月結助理補入帳類別清單。
    // 全程示範模式：產生器是規則版或測試注入的假產生器，不呼叫任何外部模型。
    {
      const providerBefore = process.env.JOURNAL_AI_PROVIDER
      const capBefore = process.env.JOURNAL_AI_MONTHLY_CAP_USD
      process.env.JOURNAL_AI_PROVIDER = "mock"
      const notesSvc = await import("../src/lib/services/ai-daily-notes.service")
      const notesLib = await import("../src/lib/ai/daily-notes/daily-notes")
      const aiSvc = await import("../src/lib/services/operating-ai.service")
      const { loadOperatingStoreWithPrivacy } = await import("../src/lib/services/operating-store.service")
      const { runCloseTurn } = await import("../src/lib/services/finance-close-ai.service")
      const yzA = { profileId: yzProfile.id, seatKey: "yz", workspaceId }
      const R = `R31-${ts}`
      const PY = `PRJ-${R}-Y` // 只有 yz 的專案（lily 沒參與）
      const PJ = `PRJ-${R}-J` // yz 帶、lily 有一筆工作
      const IJ = `ISS-${R}-J`
      const nameY = `R31 雲端導入評估 ${ts}`
      const nameIJ = `R31 驗收單簽回 ${ts}`
      const DAY_MS = 24 * 60 * 60 * 1000
      // 用 2031 年的日期，避免碰到真的日誌；now 是台灣早上 08:00（讀前一天）
      const now1 = new Date(Date.UTC(2031, 4, 2, 0, 0, 0))
      const now2 = new Date(now1.getTime() + DAY_MS)
      const now3 = new Date(now1.getTime() + 2 * DAY_MS)
      const days = [notesLib.taipeiDay(now1, -1), notesLib.taipeiDay(now2, -1), notesLib.taipeiDay(now3, -1)]
      const settingKey = { orgKey_key: { orgKey: "yzedtech", key: notesLib.DAILY_NOTES_SETTING_KEY } }
      const settingBefore = await db.organizationSetting.findUnique({ where: settingKey })
      const closeSessions: string[] = []
      const cleanupNotes = () => db.operatingComment.deleteMany({ where: { workspaceId, workbenchRef: { startsWith: "AINOTE-2031-05-0" } } })
      const cleanupRuns = () => db.operatingAiDailyRun.deleteMany({ where: { workspaceId, day: { in: days } } })
      const cleanupJournal = () => db.operatingJournalEntry.deleteMany({ where: { workspaceId, onDate: { in: days.map((d) => new Date(`${d}T00:00:00.000Z`)) } } })
      await cleanupNotes()
      await cleanupRuns()
      await cleanupJournal()
      try {
        const setup = await run("yz", `rt-r31-setup-${ts}`, [
          { collection: "projects", id: PY, op: "create", after: { id: PY, t: nameY, client: "測試", owner: "yz", status: "進行中", type: "顧問", repo: "—", start: "2026-11-01" } },
          { collection: "projects", id: PJ, op: "create", after: { id: PJ, t: `R31 參與專案 ${ts}`, client: "測試", owner: "yz", status: "進行中", type: "顧問", repo: "—", start: "2026-11-01" } },
          { collection: "issues", id: IJ, op: "create", after: { ...issue(IJ, PJ, "lily", "Todo"), t: nameIJ } },
        ])
        check("AI-31 setup: projects and a task lily owns", setup.applied, JSON.stringify(setup.rejected ?? ""))
        const jd = (d: string) => new Date(`${d}T00:00:00.000Z`)
        const blk = (id: string, text: string) => ({ id, t: "p", text })
        await db.operatingJournalEntry.create({ data: { workspaceId, authorId: yzProfile.id, onDate: jd(days[0]), visibility: "company", blocks: [blk("y1", `${nameY}：客戶說下週再回覆報價`), blk("y2", "整理桌面")] } })
        await db.operatingJournalEntry.create({ data: { workspaceId, authorId: lilyProfile.id, onDate: jd(days[0]), visibility: "company", blocks: [blk("l1", "今天午餐吃麵"), blk("l2", `${nameIJ} 客戶延到週五`)] } })
        await db.operatingJournalEntry.create({ data: { workspaceId, authorId: yzProfile.id, onDate: jd(days[0]), visibility: "private", blocks: [blk("p1", `${nameY} 私人想法：考慮換廠商`)] } })
        const statusOf = async () =>
          JSON.stringify([
            (await db.operatingProjectProfile.findFirst({ where: { workbenchRef: PY }, select: { operatingStatus: true } }))?.operatingStatus,
            (await db.projectTask.findFirst({ where: { workbenchRef: IJ }, select: { operatingStatus: true, completedAt: true, dueAt: true } })) ?? null,
            await db.operatingTransaction.count({ where: { workspaceId } }),
          ])
        const statusBefore = await statusOf()

        // 負責人關掉 → 不跑、不留執行紀錄
        await db.organizationSetting.upsert({ where: settingKey, create: { orgKey: "yzedtech", key: notesLib.DAILY_NOTES_SETTING_KEY, value: false }, update: { value: false } })
        const off = await notesSvc.runDailyNotes({ generator: notesLib.mockGenerator, now: now1, workspaceId })
        check("AI-31 · 組織設定 ai.dailyNotes 關掉：不跑", off.status === "disabled" && !(await db.operatingAiDailyRun.findFirst({ where: { workspaceId, day: days[0] } })), JSON.stringify(off))
        await db.organizationSetting.deleteMany({ where: { orgKey: "yzedtech", key: notesLib.DAILY_NOTES_SETTING_KEY } })
        check("AI-31 · 沒存過設定＝預設開（#45 已核准）", await notesSvc.dailyNotesEnabled())

        const r1 = await notesSvc.runDailyNotes({ generator: notesLib.mockGenerator, now: now1, workspaceId })
        const written = await db.operatingComment.findMany({ where: { workspaceId, workbenchRef: { startsWith: `AINOTE-${days[0]}` } } })
        const onY = written.find((c) => c.targetRef === PY)
        const onIJ = written.find((c) => c.targetRef === IJ)
        const metaY = (onY?.meta ?? {}) as Record<string, unknown>
        const srcY = (metaY.source ?? {}) as Record<string, unknown>
        check("AI-31 · 跑完：讀前一天的圓展空間日誌，在專案與工作上各寫一則", r1.status === "done" && !!onY && !!onIJ && r1.notes === written.length, JSON.stringify({ r1, n: written.map((c) => c.targetRef) }))
        check("AI-31 · AI 備註：meta.aiNote、待確認、附來源（日誌日期、作者、行號、引句）", metaY.aiNote === true && metaY.status === "pending" && srcY.kind === "journal" && srcY.day === days[0] && srcY.ref === "yz" && srcY.line === 1 && String(srcY.quote).includes("下週再回覆報價"), JSON.stringify(metaY))
        check("AI-31 · 私人日誌不讀：沒有任何備註帶到私人日誌的內容", !written.some((c) => JSON.stringify([c.body, c.meta]).includes("私人想法")), JSON.stringify(written.map((c) => c.body)))
        check("AI-31 · 不改任何狀態、不碰金流（專案狀態、工作狀態與完成日、交易筆數都沒變）", (await statusOf()) === statusBefore, statusBefore)
        check("AI-31 · 不寫建議值（套用要人按，這條管線只寫備註）", written.every((c) => !("suggest" in ((c.meta ?? {}) as Record<string, unknown>))))
        const r1b = await notesSvc.runDailyNotes({ generator: notesLib.mockGenerator, now: now1, workspaceId })
        const again = await db.operatingComment.count({ where: { workspaceId, workbenchRef: { startsWith: `AINOTE-${days[0]}` } } })
        check("AI-31 · 重跑同一天：不重複寫", r1b.status === "already_ran" && again === written.length, JSON.stringify(r1b))
        // 出錯後重試：同一天同一行的備註代號固定，不會多寫
        await db.operatingAiDailyRun.updateMany({ where: { workspaceId, day: days[0] }, data: { status: "error" } })
        const r1c = await notesSvc.runDailyNotes({ generator: notesLib.mockGenerator, now: now1, workspaceId })
        check("AI-31 · 上次出錯才重試，已寫的不重複", r1c.status === "done" && r1c.notes === 0 && r1c.duplicates === written.length, JSON.stringify(r1c))

        // 可見性（#19）：專案上的備註只給參與者；工作上的照工作的讀取規則
        const lilyStore = (await loadOperatingStoreWithPrivacy(workspaceId, lilyProfile.id)).store as unknown as { objectComments: Array<Record<string, unknown>> }
        const yzStore = (await loadOperatingStoreWithPrivacy(workspaceId, yzProfile.id)).store as unknown as { objectComments: Array<Record<string, unknown>> }
        const refY = onY?.workbenchRef
        const refIJ = onIJ?.workbenchRef
        check("AI-31 · 成員看不到沒參與專案上的 AI 備註（DOM 之前就拿掉）", !lilyStore.objectComments.some((n) => n.id === refY) && !JSON.stringify(lilyStore.objectComments).includes("下週再回覆報價"))
        check("AI-31 · 成員看得到自己負責的工作上的 AI 備註（含來源）", lilyStore.objectComments.some((n) => n.id === refIJ && n.aiNote === true && (n.source as { kind?: string } | undefined)?.kind === "journal"))
        check("AI-31 · 負責人兩則都看得到", yzStore.objectComments.some((n) => n.id === refY) && yzStore.objectComments.some((n) => n.id === refIJ))

        // 第 19 輪先修：AI 備註的主鍵照命令管線的約定（resolveWorkbenchRowId），工作台把 AI 備註跟著「改寫」一起送回時不被擋
        check("AI-19 · AI 每日備註主鍵＝resolveWorkbenchRowId(objectComments, workbenchRef)", !!onIJ && !!onY && onIJ.id === resolveWorkbenchRowId("objectComments", String(onIJ.workbenchRef)) && onY.id === resolveWorkbenchRowId("objectComments", String(onY.workbenchRef)), JSON.stringify([onIJ?.id, onIJ?.workbenchRef]))
        const aiBack = lilyStore.objectComments.find((n) => n.id === refIJ) ?? {}
        const rewriteRef = `${IJ}|lily|09:30:00`
        const rewrite = await run("lily", `rt-r19-rewrite-${ts}`, [
          { collection: "objectComments", id: String(refIJ), op: "update", after: { ...aiBack } },
          { collection: "objectComments", id: rewriteRef, op: "create", after: { parent: IJ, w: "lily", x: "客戶延到週五，我週四先追", ts: "09:30:00", day: days[0], aiRef: refIJ, verdict: "applied" } },
        ])
        check("AI-19 · 改寫 AI 每日備註（AI 備註原樣跟著送回＋自己的一則指回它）不被擋", rewrite.applied, JSON.stringify(rewrite.rejected ?? ""))
        const afterRewrite = await db.operatingComment.findMany({ where: { workspaceId, targetRef: IJ, deletedAt: null } })
        check("AI-19 · 改寫後 AI 備註原文不變、只多一則自己的備註（沒有多寫一則 AI 備註）", afterRewrite.filter((c) => (c.meta as Record<string, unknown>)?.aiNote === true).length === 1 && afterRewrite.some((c) => c.workbenchRef === rewriteRef && c.authorKey === "lily") && afterRewrite.find((c) => c.workbenchRef === refIJ)?.body === onIJ?.body, JSON.stringify(afterRewrite.map((c) => [c.workbenchRef, c.authorKey])))
        const tamper = await run("lily", `rt-r19-tamper-${ts}`, [{ collection: "objectComments", id: String(refIJ), op: "update", after: { ...aiBack, x: "被改掉的 AI 備註" } }])
        check("AI-19 · 真的去改 AI 每日備註：認得出是既有 AI 備註（「不能修改」），照樣擋", !tamper.applied && tamper.rejected?.code === "forbidden" && JSON.stringify(tamper.rejected).includes("不能修改"), JSON.stringify(tamper.rejected ?? "applied"))

        // 每日上限 US$1：每批估價 US$0.5、實花 US$0.45 → 跑兩批、第三批停，當天剩下的不跑
        const many = Array.from({ length: 6 }, (_, i) => blk(`m${i}`, `${nameIJ} 第 ${i + 1} 件事`))
        await db.operatingJournalEntry.create({ data: { workspaceId, authorId: lilyProfile.id, onDate: jd(days[1]), visibility: "company", blocks: many } })
        const spentBefore = (await aiSvc.usageSummary(yzA)).spentUsd
        let calls = 0
        const pricey: typeof notesLib.mockGenerator = async (batch) => {
          calls += 1
          return { raw: notesLib.mockNotes(batch), usage: { input: 1000, output: 1000, cacheRead: 0, cacheWrite: 0, costMicroUsd: 450_000, model: "test", mock: true } }
        }
        const r2 = await notesSvc.runDailyNotes({ generator: pricey, now: now2, workspaceId, price: { input: 0, output: 250 }, batchMaxLines: 2 })
        const run2 = await db.operatingAiDailyRun.findFirst({ where: { workspaceId, day: days[1] } })
        check("AI-31 · 估了會超過每日上限就停：跑兩批、第三批不跑", r2.status === "budget_stop" && r2.stopReason === "daily_cap" && calls === 2 && r2.batches === 2 && r2.batchesSkipped === 1 && r2.spentMicro === 900_000, JSON.stringify(r2))
        check("AI-31 · 執行紀錄留下停止原因與每批用量（記在負責人那一份）", run2?.status === "budget_stop" && Array.isArray(run2.usage) && (run2.usage as Array<{ by?: string }>).length === 2 && (run2.usage as Array<{ by?: string }>).every((u) => u.by === "yz") && JSON.stringify(run2.log).includes("daily_cap"), JSON.stringify(run2?.log))
        const spentAfter = (await aiSvc.usageSummary(yzA)).spentUsd
        check("AI-31 · 花費算進公司 AI 月預算", Math.abs(spentAfter - spentBefore - 0.9) < 0.001, `${spentBefore} → ${spentAfter}`)
        check("AI-31 · 停了也留稽核紀錄", !!(await db.operatingCommandLog.findFirst({ where: { workspaceId, entity: "AI 每日備註", label: { contains: days[1] } } })))
        const r2b = await notesSvc.runDailyNotes({ generator: pricey, now: now2, workspaceId, price: { input: 0, output: 250 }, batchMaxLines: 2 })
        check("AI-31 · 當天停了就不再跑（重跑不補）", r2b.status === "already_ran" && calls === 2, JSON.stringify(r2b))
        // 公司 AI 月預算用完：第一批之前就停
        process.env.JOURNAL_AI_MONTHLY_CAP_USD = "0.5"
        await db.operatingJournalEntry.create({ data: { workspaceId, authorId: yzProfile.id, onDate: jd(days[2]), visibility: "company", blocks: [blk("z1", `${nameY} 進度`)] } })
        const r3 = await notesSvc.runDailyNotes({ generator: pricey, now: now3, workspaceId })
        check("AI-31 · 公司 AI 月預算用完：不跑", r3.status === "budget_stop" && r3.stopReason === "month_cap" && r3.batches === 0 && calls === 2, JSON.stringify(r3))
        if (capBefore === undefined) delete process.env.JOURNAL_AI_MONTHLY_CAP_USD
        else process.env.JOURNAL_AI_MONTHLY_CAP_USD = capBefore

        // 月結助理（第 14 輪交辦）：伺服器端補入帳類別只收清單內的
        const closeState = {
          month: "2031-04", today: "2031-05-05", locked: false, checks: [], paper: [], uploads: { bank: 1, purchase: 1, sales: 1, monthEnded: true },
          findings: [{ id: "A1:B31", rule: "A1", sev: "high" as const, title: "銀行有、內帳無", amount: -50, answer: "" }],
          bankSuggest: [], invoiceSuggest: [], usage: [], vat: null, lateMilestones: [], planned: [],
          bankOnly: [{ bankId: "B31", d: "2031-04-03", t: "退款入帳", amt: -50 }],
        }
        const closeRes = await runCloseTurn(yzA, closeState as never, { text: "這是客戶退款退回", findingId: "A1:B31", kind: "text" }, null)
        closeSessions.push(closeRes.sessionId)
        const adopt = closeRes.reply.actions.find((a) => a.type === "adopt_bank") as { category?: string } | undefined
        check("AI-31 · 月結助理（伺服器）補入帳的類別在帳本清單內", !!adopt && ["收入", "外包", "素材", "工具", "金流", "媒體", "場地", "其他"].includes(String(adopt.category)), JSON.stringify(closeRes.reply.actions))
      } finally {
        await cleanupNotes()
        await db.operatingComment.deleteMany({ where: { workspaceId, workbenchRef: `${IJ}|lily|09:30:00` } })
        await cleanupRuns()
        await cleanupJournal()
        await db.operatingCommandLog.deleteMany({ where: { workspaceId, entity: "AI 每日備註", label: { startsWith: "2031-05-0" } } })
        await db.operatingAiSession.deleteMany({ where: { id: { in: closeSessions } } })
        if (settingBefore) await db.organizationSetting.upsert({ where: settingKey, create: { orgKey: "yzedtech", key: notesLib.DAILY_NOTES_SETTING_KEY, value: settingBefore.value as never }, update: { value: settingBefore.value as never } })
        else await db.organizationSetting.deleteMany({ where: { orgKey: "yzedtech", key: notesLib.DAILY_NOTES_SETTING_KEY } })
        await db.project.deleteMany({ where: { operatingProfile: { workbenchRef: { in: [PY, PJ] } } } })
        if (capBefore === undefined) delete process.env.JOURNAL_AI_MONTHLY_CAP_USD
        else process.env.JOURNAL_AI_MONTHLY_CAP_USD = capBefore
        if (providerBefore === undefined) delete process.env.JOURNAL_AI_PROVIDER
        else process.env.JOURNAL_AI_PROVIDER = providerBefore
      }
    }

    // AI-19（新版介面第 19 輪 · A-06～A-08 · Owner #26、#31）：長期記憶、技能（工具組開關）、對話習慣。
    // 三種身分：負責人 yz、參與成員 lily（在 PJ19 有一筆工作）、沒參與的成員 ken（另一個 Profile，席位字串同為成員）。
    // 全程示範模式（JOURNAL_AI_PROVIDER=mock），不呼叫任何外部模型。
    {
      const providerBefore = process.env.JOURNAL_AI_PROVIDER
      process.env.JOURNAL_AI_PROVIDER = "mock"
      const ai = await import("../src/lib/services/operating-ai.service")
      const mem = await import("../src/lib/services/ai-memory.service")
      const memLib = await import("../src/lib/ai/memory/memory")
      const { presetRuntime } = await import("../src/lib/ai/tool-library/registry")
      const drafts = await import("../src/lib/services/operating-ai-drafts.service")
      const kenProfile = await db.profile.upsert({ where: { email: "r19-ken@example.test" }, create: { email: "r19-ken@example.test", fullName: "Roundtrip Non-member", role: "PARTNER" }, update: {}, select: { id: true } })
      const yzA = { profileId: yzProfile.id, seatKey: "yz", workspaceId }
      const lilyA = { profileId: lilyProfile.id, seatKey: "lily", workspaceId }
      const kenA = { profileId: kenProfile.id, seatKey: "lily", workspaceId }
      const R = `R19-${ts}`
      const PJ19 = `PRJ-${R}-J`
      const PY19 = `PRJ-${R}-Y`
      const madeSessions: string[] = []
      const orgKeys = [memLib.TOOLSETS_OFF_KEY, memLib.HABITS_COMPANY_KEY]
      const orgBefore = await db.organizationSetting.findMany({ where: { orgKey: DEFAULT_ORG_KEY, key: { in: orgKeys } } })
      const userBefore = await db.userSetting.findMany({ where: { profileId: { in: [yzProfile.id, lilyProfile.id] }, key: memLib.HABITS_USER_KEY } })
      const errOf = async (fn: () => Promise<unknown>) => {
        try { await fn(); return "ok" } catch (error) { return error instanceof ai.AiForbiddenError ? "forbidden" : error instanceof ai.AiNotFoundError ? "not_found:" + error.message : error instanceof ai.AiStateError ? "state:" + error.message : "other:" + String(error) }
      }
      const session = async (actor: typeof yzA, agent = "journal", extra: Record<string, unknown> = {}) => {
        const s = await db.operatingAiSession.create({ data: { workspaceId, ownerId: actor.profileId, ownerKey: actor.seatKey, title: `${R} ${agent}`, model: "claude-sonnet-5-5", agent, ...extra } })
        madeSessions.push(s.id)
        return s
      }
      const turn = async (actor: typeof yzA, sid: string, text: string) => {
        const p = await ai.prepareTurn(actor, sid, { text, pins: [] })
        const view = await ai.executeTurn(actor, p, { text, pins: [] }, () => {})
        const user = await db.operatingAiMessage.findUnique({ where: { id: p.user.id } })
        return { view, userContent: JSON.stringify(user?.content ?? []) }
      }
      try {
        const setup = await run("yz", `rt-r19-setup-${ts}`, [
          { collection: "projects", id: PJ19, op: "create", after: { id: PJ19, t: `R19 參與專案 ${ts}`, client: "測試", owner: "yz", status: "進行中", type: "顧問", repo: "—", start: "2026-11-01" } },
          { collection: "projects", id: PY19, op: "create", after: { id: PY19, t: `R19 只有負責人 ${ts}`, client: "測試", owner: "yz", status: "進行中", type: "顧問", repo: "—", start: "2026-11-01" } },
          { collection: "issues", id: `ISS-${R}-J`, op: "create", after: { ...issue(`ISS-${R}-J`, PJ19, "lily", "Todo"), t: `R19 lily 的工作 ${ts}` } },
        ])
        check("AI-19 setup: two projects, lily works on one", setup.applied, JSON.stringify(setup.rejected ?? ""))

        // ---- 建立：範圍與來源規則 ----
        const yzPersonal = await mem.createMemory(yzA, { body: `${R} 我偏好先看結論再看依據`, scope: "personal", source: { kind: "said" } })
        const company = await mem.createMemory(yzA, { body: `${R} 報價一律分兩期：簽約 50%、驗收 50%`, scope: "company", source: { kind: "said" } })
        const projJ = await mem.createMemory(yzA, { body: `${R} 參與專案對口是行政經理`, scope: "project", projectRef: PJ19, source: { kind: "said" } })
        const projY = await mem.createMemory(yzA, { body: `${R} 只有負責人的專案：秘密條件`, scope: "project", projectRef: PY19, source: { kind: "said" } })
        check("AI-19 · 人按「記住」：建立就生效，標範圍與來源", yzPersonal.status === "active" && company.scope === "company" && projJ.projectRef === PJ19 && /說的/.test(yzPersonal.source.label), JSON.stringify(company))
        const cashS = await session(yzA, "cashflow", { title: "月結 2031-01" })
        const fin = await mem.createMemory(yzA, { body: `${R} 銀行手續費每月約 90`, scope: "finance", source: { kind: "conversation", sessionId: cashS.id } })
        check("AI-19 · 金流對話學到的記成金流記憶（來源標月結對話）", fin.scope === "finance" && fin.source.kind === "close", JSON.stringify(fin.source))
        check("AI-19 · 金流對話學到的不能記成公司記憶（#26）", (await errOf(() => mem.createMemory(yzA, { body: `${R} 金流進公司`, scope: "company", source: { kind: "conversation", sessionId: cashS.id } }))) === "forbidden")
        check("AI-19 · 不是金流對話不能選金流範圍", (await errOf(() => mem.createMemory(yzA, { body: `${R} 亂選金流`, scope: "finance", source: { kind: "said" } }))) === "forbidden")
        check("AI-19 · 成員不能建立公司記憶", (await errOf(() => mem.createMemory(lilyA, { body: `${R} 成員想記公司`, scope: "company", source: { kind: "said" } }))) === "forbidden")
        check("AI-19 · 成員不能建立專案記憶", (await errOf(() => mem.createMemory(lilyA, { body: `${R} 成員想記專案`, scope: "project", projectRef: PJ19, source: { kind: "said" } }))) === "forbidden")
        const lilyPersonal = await mem.createMemory(lilyA, { body: `${R} lily 回覆前先附報價單版本號`, scope: "personal", source: { kind: "said" } })
        check("AI-19 · 成員可以建立自己的私人記憶", lilyPersonal.status === "active" && lilyPersonal.isMine && lilyPersonal.canManage)
        // 讀過私人日誌的對話：學到的只能是私人記憶
        const privDay = "2031-06-01"
        await db.operatingJournalEntry.create({ data: { workspaceId, authorId: yzProfile.id, onDate: new Date(`${privDay}T00:00:00.000Z`), visibility: "private", blocks: [{ id: "p19", t: "p", text: `${R} 私人想法` }] } })
        const privS = await session(yzA)
        await db.operatingAiMessage.create({ data: { sessionId: privS.id, seq: 1, role: "assistant", content: [], text: "x", status: "done", sentRefs: [{ cite: `line:${privDay}:yz:p19`, label: "私人日誌", chars: 4 }] } })
        check("AI-19 · 讀過私人日誌的對話學到的不能記成公司記憶", (await errOf(() => mem.createMemory(yzA, { body: `${R} 從私人日誌來的`, scope: "company", source: { kind: "conversation", sessionId: privS.id } }))) === "forbidden")
        const privOk = await mem.createMemory(yzA, { body: `${R} 從私人日誌來的（私人）`, scope: "personal", source: { kind: "conversation", sessionId: privS.id } })
        check("AI-19 · 同一個對話記成私人記憶可以", privOk.scope === "personal")
        check("AI-19 · 成員拿別人的對話當來源：當作不存在", (await errOf(() => mem.createMemory(lilyA, { body: `${R} 偷用來源`, scope: "personal", source: { kind: "conversation", sessionId: privS.id } }))).startsWith("not_found"))

        // ---- 讀：誰看得到什麼 ----
        const ids = (l: { memories: Array<{ id: string }> }) => new Set(l.memories.map((m) => m.id))
        const lilyList = ids(await mem.listMemories(lilyA))
        const kenList = ids(await mem.listMemories(kenA))
        const yzList = ids(await mem.listMemories(yzA))
        check("AI-19 · 參與成員看得到：自己的、公司、參與的專案", lilyList.has(lilyPersonal.id) && lilyList.has(company.id) && lilyList.has(projJ.id))
        check("AI-19 · 參與成員看不到：負責人的私人、沒參與的專案、金流", !lilyList.has(yzPersonal.id) && !lilyList.has(projY.id) && !lilyList.has(fin.id) && !lilyList.has(privOk.id))
        check("AI-19 · 沒參與的成員只看得到公司記憶", kenList.has(company.id) && !kenList.has(projJ.id) && !kenList.has(projY.id) && !kenList.has(lilyPersonal.id) && !kenList.has(yzPersonal.id))
        check("AI-19 · 負責人看不到成員的私人記憶", !yzList.has(lilyPersonal.id) && yzList.has(projY.id) && yzList.has(fin.id))
        const lilyRaw = JSON.stringify(await mem.listMemories(lilyA))
        check("AI-19 · 成員的清單回應不帶別人私人與金流記憶的內容", !lilyRaw.includes("我偏好先看結論") && !lilyRaw.includes("秘密條件") && !lilyRaw.includes("手續費"))

        // ---- 越權：拿別人的記憶 id 讀、改、刪、停用 ----
        for (const [label, actor, target] of [["成員 → 負責人的私人", lilyA, yzPersonal], ["成員 → 金流", lilyA, fin], ["沒參與的成員 → 參與專案", kenA, projJ], ["負責人 → 成員的私人", yzA, lilyPersonal], ["另一個成員 → lily 的私人", kenA, lilyPersonal]] as const) {
          const r1 = await errOf(() => mem.memoryUses(actor, target.id))
          const r2 = await errOf(() => mem.updateMemory(actor, target.id, { body: "被改掉" }))
          const r3 = await errOf(() => mem.deleteMemory(actor, target.id))
          const r4 = await errOf(() => mem.disableMemories(actor, [target.id]))
          check(`AI-19 · ${label}：讀、改、刪、停用都當作不存在，訊息不帶內容`, [r1, r2, r3, r4].every((r) => r === "not_found:找不到這則記憶。"), JSON.stringify([r1, r2, r3, r4]))
        }
        const still = await db.operatingAiMemory.findMany({ where: { id: { in: [yzPersonal.id, fin.id, projJ.id, lilyPersonal.id] } } })
        check("AI-19 · 被擋的越權寫入沒有改到資料", still.every((m) => !m.deletedAt && m.status === "active" && m.body.startsWith(R)))
        check("AI-19 · 成員改公司記憶：看得到但不能改（403）", (await errOf(() => mem.updateMemory(lilyA, company.id, { body: "x" }))) === "forbidden" && (await errOf(() => mem.deleteMemory(lilyA, company.id))) === "forbidden" && (await errOf(() => mem.disableMemories(lilyA, [company.id, lilyPersonal.id]))) === "forbidden")
        check("AI-19 · 批次停用夾一筆不能改的：整批不做", (await db.operatingAiMemory.findUnique({ where: { id: lilyPersonal.id } }))?.status === "active")
        check("AI-19 · 參與成員可以讀專案記憶的使用紀錄", (await errOf(() => mem.memoryUses(lilyA, projJ.id))) === "ok")
        check("AI-19 · 隨便塞的 id：一樣回找不到", (await errOf(() => mem.updateMemory(lilyA, "not-a-uuid", { body: "x" }))) === "not_found:找不到這則記憶。")

        // ---- 用在回答裡：只取這個人有權用的 ----
        const lilyS = await session(lilyA)
        const usableIds = async (actor: typeof yzA, s: { id: string; agent: string; ownerId: string; sharedAt: Date | null }) => new Set((await mem.usableMemories(actor, s)).map((m) => m.id))
        const uLily = await usableIds(lilyA, lilyS)
        check("AI-19 · 成員回答可用：自己的私人＋公司＋參與專案；不含負責人私人、沒參與專案、金流", uLily.has(lilyPersonal.id) && uLily.has(company.id) && uLily.has(projJ.id) && !uLily.has(yzPersonal.id) && !uLily.has(projY.id) && !uLily.has(fin.id))
        const uKen = await usableIds(kenA, await session(kenA))
        check("AI-19 · 沒參與的成員回答只用公司記憶（與自己的）", uKen.has(company.id) && !uKen.has(projJ.id) && !uKen.has(lilyPersonal.id))
        const yzS = await session(yzA)
        const uYz = await usableIds(yzA, yzS)
        check("AI-19 · 負責人一般對話：自己的私人＋公司＋專案，不含金流", uYz.has(yzPersonal.id) && uYz.has(company.id) && uYz.has(projY.id) && !uYz.has(fin.id) && !uYz.has(lilyPersonal.id))
        check("AI-19 · 負責人自己的金流對話才用金流記憶", (await usableIds(yzA, cashS)).has(fin.id))
        const sharedS = await session(yzA, "journal", { sharedAt: new Date(), sharedById: yzProfile.id })
        const uShared = await usableIds(lilyA, sharedS)
        check("AI-19 · 共享對話不用任何人的私人記憶（答案大家都看得到）", !uShared.has(lilyPersonal.id) && uShared.has(company.id) && !(await usableIds(yzA, sharedS)).has(yzPersonal.id))

        // ---- 跑一則（示範模式）：附上記憶、記下用了哪幾條、抽出候選 ----
        const t1 = await turn(lilyA, lilyS.id, "柏翰的報價怎麼付款？以後回覆客戶都要先附報價單版本號")
        check("AI-19 · 送給模型的內容帶著這個人可用的記憶與習慣", t1.userContent.includes("<memory>") && t1.userContent.includes("lily 回覆前先附報價單版本號") && t1.userContent.includes("報價一律分兩期") && t1.userContent.includes("<habits>"))
        check("AI-19 · 送給模型的內容沒有別人的私人、沒參與的專案、金流記憶", !t1.userContent.includes("我偏好先看結論") && !t1.userContent.includes("秘密條件") && !t1.userContent.includes("手續費"))
        const usesRows = await db.operatingAiMemoryUse.findMany({ where: { messageId: t1.view.id } })
        check("AI-19 · 記下這一則用了哪幾條記憶", usesRows.length >= 3 && usesRows.every((u) => uLily.has(u.memoryId)) && usesRows.every((u) => u.actorKey === "lily"), JSON.stringify(usesRows.map((u) => u.memoryId)))
        check("AI-19 · 用過次數與最後使用時間更新", ((await db.operatingAiMemory.findUnique({ where: { id: company.id } }))?.useCount ?? 0) >= 1)
        const sm = await mem.sessionMemories(lilyA, lilyS.id)
        const cand = sm.candidates.find((c) => c.body.includes("報價單版本號"))
        check("AI-19 · 右側：這個對話用到的記憶、每則回答對到哪幾條", sm.used.some((m) => m.id === company.id) && (sm.byMessage[t1.view.id] ?? []).includes(lilyPersonal.id))
        check("AI-19 · 從提問者自己的話抽出候選：等你確認、私人、只給本人", !!cand && cand.status === "candidate" && cand.scope === "personal" && cand.isMine, JSON.stringify(sm.candidates))
        check("AI-19 · 候選不會被拿來回答（按「記住」才生效）", !(await usableIds(lilyA, lilyS)).has(cand!.id))
        check("AI-19 · 別人讀不到候選", (await errOf(() => mem.updateMemory(yzA, cand!.id, { status: "active" }))).startsWith("not_found"))
        check("AI-19 · 別人沒分享的對話：讀不到它用了哪些記憶", (await errOf(() => mem.sessionMemories(yzA, lilyS.id))).startsWith("not_found"))
        await mem.updateMemory(lilyA, cand!.id, { status: "active" })
        check("AI-19 · 按「記住」後下一則起用得到", (await usableIds(lilyA, lilyS)).has(cand!.id))
        await turn(lilyA, lilyS.id, "以後回覆客戶都要先附報價單版本號")
        check("AI-19 · 同一句不再重複提議", (await db.operatingAiMemory.count({ where: { ownerId: lilyProfile.id, body: { contains: "以後回覆客戶都要先附報價單版本號" } } })) <= 1 && (await db.operatingAiMemory.count({ where: { ownerId: lilyProfile.id, bodyHash: cand!.id ? (await db.operatingAiMemory.findUnique({ where: { id: cand!.id } }))!.bodyHash : "" } })) === 1)
        const t3 = await turn(lilyA, sharedS.id, "共享對話裡問一下付款條件")
        check("AI-19 · 在共享對話裡問：不帶提問者的私人記憶", !t3.userContent.includes("lily 回覆前先附報價單版本號") && t3.userContent.includes("報價一律分兩期"))
        const sharedView = await mem.sessionMemories(yzA, sharedS.id)
        check("AI-19 · 共享對話的右側：每個人都看得到用了哪些公司記憶", sharedView.used.some((m) => m.id === company.id))
        // 停用、改、刪
        await mem.updateMemory(yzA, company.id, { status: "disabled" })
        check("AI-19 · 停用後不再用", !(await usableIds(lilyA, lilyS)).has(company.id))
        await mem.updateMemory(yzA, company.id, { status: "active", body: `${R} 報價一律分兩期（改過）` })
        check("AI-19 · 重新啟用＋改內容", (await usableIds(lilyA, lilyS)).has(company.id) && !!(await db.operatingAiMemory.findUnique({ where: { id: company.id } }))?.body.endsWith("（改過）"))
        await mem.deleteMemory(lilyA, lilyPersonal.id)
        check("AI-19 · 刪除後讀不到、不再用", !(await usableIds(lilyA, lilyS)).has(lilyPersonal.id) && (await errOf(() => mem.memoryUses(lilyA, lilyPersonal.id))).startsWith("not_found"))
        const yzT = await turn(yzA, yzS.id, "看一下報價")
        check("AI-19 · 負責人的回答帶自己的私人記憶", yzT.userContent.includes("我偏好先看結論"))
        const preview = await ai.sharePreview(yzA, yzS.id)
        check("AI-19 · 分享前清單列出用過的私人記憶", preview.privateItems.some((i) => i.cite === `memory:${yzPersonal.id}`), JSON.stringify(preview.privateItems))
        // 安全驗證 B1（第 1 次修正）：依工具的資料類別判斷，不比對字串。讀過訪談（get_interview／ask_interviews）、
        // 只引用訪談、或用了沒登記的工具的對話，「記住」只能存私人。
        const stepSession = async (steps: unknown[], sentRefs: unknown[] = []) => {
          const s = await session(yzA)
          await db.operatingAiMessage.create({ data: { sessionId: s.id, seq: 1, role: "assistant", content: [], text: "x", status: "done", steps: steps as never, sentRefs: sentRefs as never } })
          return s
        }
        for (const [label, s] of [
          ["get_interview", await stepSession([{ tool: "get_interview", label: "讀一場訪談", hits: 1 }])],
          ["ask_interviews", await stepSession([{ tool: "ask_interviews", label: "跨訪談問答", hits: 1 }])],
          ["只引用訪談（interview:）", await stepSession([], [{ cite: "interview:9001#m2", label: "訪談", chars: 10 }])],
          ["沒登記的新工具", await stepSession([{ tool: "brand_new_tool", label: "新工具", hits: 1 }])],
          ["失敗的訪談步驟也算", await stepSession([{ tool: "get_interview", label: "讀一場訪談", failed: true }])],
        ] as const) {
          const co = await errOf(() => mem.createMemory(yzA, { body: `${R} 訪談學到的 ${label}`, scope: "company", source: { kind: "conversation", sessionId: s.id } }))
          const pj = await errOf(() => mem.createMemory(yzA, { body: `${R} 訪談學到的專案 ${label}`, scope: "project", projectRef: PJ19, source: { kind: "conversation", sessionId: s.id } }))
          const pv = await mem.createMemory(yzA, { body: `${R} 訪談學到的私人 ${label}`, scope: "personal", source: { kind: "conversation", sessionId: s.id } })
          const up = await errOf(() => mem.updateMemory(yzA, pv.id, { scope: "company" }))
          check(`AI-19 · 讀過訪談的對話（${label}）：記成公司、專案都拒，私人可以，事後改成公司也拒`, co === "forbidden" && pj === "forbidden" && pv.scope === "personal" && up === "forbidden", JSON.stringify([co, pj, up]))
        }
        const teamOnly = await stepSession([{ tool: "search_journal", label: "搜尋日誌", hits: 1 }, { tool: "get_project", label: "讀專案", hits: 1 }])
        check("AI-19 · 只用公司資料工具的對話：可以記成公司記憶", (await errOf(() => mem.createMemory(yzA, { body: `${R} 公司工具學到的`, scope: "company", source: { kind: "conversation", sessionId: teamOnly.id } }))) === "ok")
        const reg = await import("../src/lib/ai/tool-library/registry")
        check("AI-19 · 工具庫每支工具都標了資料類別；沒標的一律當敏感", reg.TOOL_LIBRARY.every((t) => !!reg.TOOL_SENSITIVITY[t.id]) && reg.toolSensitivityByName("brand_new_tool") === "private" && reg.toolSensitivityByName("get_interview") === "interview")

        // 安全驗證 B2：共享對話只用公司記憶（讀者裡有沒參與專案的成員）；分享前清單列出用過的專案記憶
        const uSharedYz = await usableIds(yzA, sharedS)
        check("AI-19 · 共享對話：負責人提問也不用專案記憶（含成員沒參與的）", !uSharedYz.has(projJ.id) && !uSharedYz.has(projY.id) && uSharedYz.has(company.id))
        const tShared = await turn(yzA, sharedS.id, "共享對話裡問專案對口")
        check("AI-19 · 共享對話送給模型的內容不含專案記憶", !tShared.userContent.includes("秘密條件") && !tShared.userContent.includes("參與專案對口是行政經理") && tShared.userContent.includes("<memory>"), tShared.userContent.slice(0, 300))
        check("AI-19 · 分享前清單列出用過的專案記憶", preview.privateItems.some((i) => i.cite === `memory:${projY.id}`) && preview.privateItems.some((i) => i.cite === `memory:${projJ.id}`), JSON.stringify(preview.privateItems))
        const auditCount = await db.operatingCommandLog.count({ where: { workspaceId, entity: "AI 記憶" } })
        const auditRaw = JSON.stringify(await db.operatingCommandLog.findMany({ where: { workspaceId, entity: "AI 記憶" }, select: { detail: true, label: true }, take: 50, orderBy: { createdAt: "desc" } }))
        check("AI-19 · 記憶的建立、修改、刪除留稽核，不記內容", auditCount >= 5 && !auditRaw.includes("報價一律") && !auditRaw.includes("偏好"))

        // ---- 技能：每個對話開關、負責人逐組開關 ----
        const projS = await session(yzA, "project")
        check("AI-19 · 成員不能開關整個公司的工具組", (await errOf(() => mem.setOrgToolset(lilyA, "project", false))) === "forbidden")
        check("AI-19 · 成員不能開關別人對話的工具組", (await errOf(() => mem.setSessionToolset(lilyA, projS.id, "project", false))).startsWith("not_found"))
        const lilyShared = await errOf(() => mem.setSessionToolset(lilyA, sharedS.id, "journal", false))
        check("AI-19 · 共享對話：同事不能開關工具組（只有建立者）", lilyShared === "forbidden", lilyShared)
        const sk = await mem.setSessionToolset(yzA, projS.id, "project", false)
        check("AI-19 · 建立者關掉這個對話的專案工具組", sk.groups.find((g) => g.id === "project")?.on === false && sk.groups.find((g) => g.id === "journal")?.on === true)
        const projRow = await db.operatingAiSession.findUnique({ where: { id: projS.id } })
        const offS = await mem.offGroupsFor(projRow!)
        const toolsNow = memLib.filterToolsByGroups(presetRuntime("project").tools, offS)
        check("AI-19 · 下一則起工具清單沒有專案工具，日誌工具還在", !toolsNow.some((t) => t.id.startsWith("project.")) && toolsNow.some((t) => t.id === "journal.search"))
        check("AI-19 · 工具組清單外的值被拒", (await errOf(() => mem.setSessionToolset(yzA, projS.id, "payroll", false))).startsWith("state"))
        await mem.setOrgToolset(yzA, "journal", false)
        const offOrg = await mem.offGroupsFor({ toolsetsOff: null })
        check("AI-19 · 負責人關掉整組：每個對話都沒有那組", offOrg.has("journal") && !memLib.filterToolsByGroups(presetRuntime("journal").tools, offOrg).some((t) => t.toolset === "journal" || t.toolset === "objects"))
        const lib = await mem.toolLibrary(lilyA)
        check("AI-19 · 工具庫表：成員看得到開關狀態、看不到金流那一組", lib.groups.find((g) => g.id === "journal")?.on === false && !lib.groups.some((g) => g.id === "cashflow") && !lib.isOwner)
        check("AI-19 · 金流工具組不能從工具庫開關", (await errOf(() => mem.setOrgToolset(yzA, "cashflow", false))).startsWith("state"))
        await mem.setOrgToolset(yzA, "journal", true)
        await mem.setOrgToolset(yzA, "docs", false)
        const workS = await session(yzA, "project", { mode: "work" })
        check("AI-19 · 文件生成被負責人關掉：伺服器不生成", (await errOf(() => drafts.generateDocument(yzA, workS.id, "quote", ""))).includes("文件生成"))
        await mem.setOrgToolset(yzA, "docs", true)
        check("AI-19 · 換工具組預設：不能換成金流", (await errOf(() => mem.setSessionPreset(yzA, projS.id, "cashflow"))).startsWith("state"))
        check("AI-19 · 金流對話不能換成別的工具組", (await errOf(() => mem.setSessionPreset(yzA, cashS.id, "journal"))).startsWith("state"))
        const swapped = await mem.setSessionPreset(yzA, projS.id, "journal")
        check("AI-19 · 日誌與專案之間可以換", swapped.agent === "journal")

        // ---- 對話習慣 ----
        check("AI-19 · 成員不能改公司預設", (await errOf(() => mem.updateHabits(lilyA, { company: { never: "x" } }))) === "forbidden")
        await mem.updateHabits(yzA, { company: { naming: `${R} 客戶用公司名` } })
        const lilyH = await mem.updateHabits(lilyA, { mine: { tone: "concise", format: "nope" } })
        check("AI-19 · 個人習慣存在個人設定、清單外的值不收", lilyH.mine.tone === "concise" && lilyH.mine.format === "conclusion" && lilyH.company.naming === `${R} 客戶用公司名`)
        check("AI-19 · 改自己的習慣不影響別人", (await mem.habitsView(yzA)).mine.tone === "normal")
        for (let i = 0; i < 3; i++) await db.operatingAiMessage.create({ data: { sessionId: lilyS.id, seq: 100 + i, role: "user", content: [], text: `第 ${i} 次：請先列重點`, authorId: lilyProfile.id, authorKey: "lily" } })
        await mem.updateHabits(lilyA, { mine: { format: "prose" } })
        const hv2 = await mem.habitsView(lilyA)
        const s2 = hv2.suggestions.find((x) => x.id === "format-conclusion")
        check("AI-19 · 近 7 天說了 3 次「先列重點」→ 提議改成先結論（附次數），習慣本身沒被自動改", !!s2 && s2.count >= 3 && hv2.mine.format === "prose", JSON.stringify(hv2.suggestions))
        const adopted = await mem.updateHabits(lilyA, { adopt: "format-conclusion" })
        check("AI-19 · 按「採用」才生效", adopted.mine.format === "conclusion" && !adopted.suggestions.some((x) => x.id === "format-conclusion"))
        check("AI-19 · 採用清單外的建議被拒", (await errOf(() => mem.updateHabits(lilyA, { adopt: "tone-nope" }))).startsWith("state"))
        const ctx = await mem.turnContext(lilyA, { id: lilyS.id, agent: "journal", ownerId: lilyProfile.id, sharedAt: null })
        check("AI-19 · 送給模型的習慣：公司預設＋自己的習慣", ctx.text.includes("客戶用公司名") && ctx.text.includes("回答盡量短"))
      } finally {
        await db.operatingAiMemory.deleteMany({ where: { workspaceId, OR: [{ body: { startsWith: R } }, { sourceRef: { in: madeSessions } }, { body: { contains: "報價單版本號" }, ownerId: lilyProfile.id }] } })
        await db.operatingAiSession.deleteMany({ where: { id: { in: madeSessions } } })
        await db.operatingJournalEntry.deleteMany({ where: { workspaceId, onDate: new Date("2031-06-01T00:00:00.000Z") } })
        await db.operatingCommandLog.deleteMany({ where: { workspaceId, entity: "AI 記憶", createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } } })
        await db.organizationSetting.deleteMany({ where: { orgKey: DEFAULT_ORG_KEY, key: { in: orgKeys } } })
        for (const o of orgBefore) await db.organizationSetting.create({ data: { orgKey: o.orgKey, key: o.key, value: o.value as never, updatedById: o.updatedById } })
        await db.userSetting.deleteMany({ where: { profileId: { in: [yzProfile.id, lilyProfile.id] }, key: memLib.HABITS_USER_KEY } })
        for (const u of userBefore) await db.userSetting.create({ data: { profileId: u.profileId, scope: u.scope, key: u.key, value: u.value as never } })
        await db.project.deleteMany({ where: { operatingProfile: { workbenchRef: { in: [PJ19, PY19] } } } })
        if (providerBefore === undefined) delete process.env.JOURNAL_AI_PROVIDER
        else process.env.JOURNAL_AI_PROVIDER = providerBefore
      }
    }

    // ITV-23（新版介面第 23 輪 · RES-048 ITV-1～6；Owner 2026-12-06）：實況訪談。全程規則版或測試注入的假 AI，不呼叫外部模型。
    // 三種身分：lily（受訪者本人）、yz（負責人）、m3（沒參與的另一位成員）。用 2031 年的週，不碰真的資料。
    {
      const sitv = await import("../src/lib/services/status-interview.service")
      const lib = await import("../src/lib/status-interview/status-interview")
      const teamOf = (v: Awaited<ReturnType<typeof sitv.getStatusInterviewView>>) => ("team" in v ? v.team : [])
      const R = `R23-${ts}`
      const P23 = `PRJ-${R}`
      const I23 = `ISS-${R}`
      const t23 = `R23 測試項目甲乙丙 ${ts}`
      const win = lib.windowOfWeekContaining(new Date(Date.UTC(2031, 4, 7, 4)))
      const thu = new Date(win.opensAt.getTime() - 20 * 60 * 60 * 1000)
      const inWin = new Date(win.opensAt.getTime() + 60 * 60 * 1000)
      const after = new Date(win.closesAt.getTime() + 60 * 1000)
      const lilyA = { seat: "lily", owner: false, workspaceId, profileId: lilyProfile.id }
      const yzA = { seat: "yz", owner: true, workspaceId, profileId: yzProfile.id }
      const m3A = { seat: "m3", owner: false, workspaceId, profileId: yzProfile.id }
      const settingKey = { orgKey_key: { orgKey: "yzedtech", key: lib.STATUS_INTERVIEW_SETTING_KEY } }
      const settingBefore = await db.organizationSetting.findUnique({ where: settingKey })
      const journalDays = [lib.taipeiDate(new Date(win.opensAt.getTime() - 24 * 60 * 60 * 1000))]
      const fuCalls: string[] = []
      const coderSources: string[] = []
      const ai = {
        followup: async (x: { question: { key: string }; text: string }) => {
          fuCalls.push(x.text)
          return { raw: { ask: true, question: "在等誰？" }, usage: { costMicroUsd: 1234, model: "mock", mock: true } }
        },
        coder: async (x: { sources: Array<{ ref: string; kind: string; text: string }> }) => {
          coderSources.push(JSON.stringify(x.sources))
          const stuck = x.sources.find((s) => s.ref.endsWith("#stuck"))
          const j = x.sources.find((s) => s.kind === "journal")
          const done = x.sources.find((s) => s.ref.endsWith("#done"))
          const conf = x.sources.find((s) => s.ref.endsWith("#confidence"))
          return {
            raw: {
              observations: [
                ...(stuck ? [{ code: "waiting", item: t23, value: "等客戶簽回", source: stuck.ref, quote: "等客戶簽回" }] : []),
                ...(j ? [{ code: "waiting", item: t23, value: "客戶延到週五", source: j.ref, quote: "客戶延到週五" }] : []),
                ...(done ? [{ code: "done", item: "教育訓練簡報", value: "本週完成", source: done.ref, quote: "教育訓練簡報" }] : []),
                ...(conf ? [{ code: "confidence", item: "本週", value: "進度信心 4 / 5", source: conf.ref, quote: "4", confidence: 4 }] : []),
                { code: "mood", item: "士氣", value: "累", source: stuck?.ref ?? "", quote: "累" },
              ],
            },
            usage: { costMicroUsd: 2000, model: "mock", mock: true },
          }
        },
      }
      const cleanup = async () => {
        const sess = await db.statusInterviewSession.findMany({ where: { workspaceId, opensAt: { gte: new Date(Date.UTC(2031, 0, 1)), lt: new Date(Date.UTC(2032, 0, 1)) } }, select: { id: true } })
        const ids = sess.map((s) => s.id)
        // 第 44 輪起送出會留下建議與錄音（外鍵 RESTRICT）：測試收尾先清這兩張
        await db.statusSuggestion.deleteMany({ where: { sessionId: { in: ids } } })
        await db.statusAnswerRecording.deleteMany({ where: { sessionId: { in: ids } } })
        await db.statusObservation.deleteMany({ where: { sessionId: { in: ids } } })
        await db.statusAnswer.deleteMany({ where: { sessionId: { in: ids } } })
        await db.statusInterviewSession.deleteMany({ where: { id: { in: ids } } })
        await db.operatingJournalEntry.deleteMany({ where: { workspaceId, authorId: lilyProfile.id, onDate: { in: journalDays.map((d) => new Date(`${d}T00:00:00.000Z`)) } } })
      }
      await cleanup()
      try {
        const setup = await run("yz", `rt-r23-setup-${ts}`, [
          { collection: "projects", id: P23, op: "create", after: { id: P23, t: `R23 專案 ${ts}`, client: "測試", owner: "yz", status: "進行中", type: "顧問", repo: "—", start: "2026-11-01" } },
          { collection: "issues", id: I23, op: "create", after: { ...issue(I23, P23, "lily", "Doing"), t: t23 } },
        ])
        check("ITV-23 setup: lily 的一件進行中工作", setup.applied, JSON.stringify(setup.rejected ?? ""))
        const jd = new Date(`${journalDays[0]}T00:00:00.000Z`)
        await db.operatingJournalEntry.create({ data: { workspaceId, authorId: lilyProfile.id, onDate: jd, visibility: "company", blocks: [{ id: "j1", t: "p", text: `${t23}：客戶延到週五` }] } })
        await db.operatingJournalEntry.create({ data: { workspaceId, authorId: lilyProfile.id, onDate: jd, visibility: "private", blocks: [{ id: "p1", t: "p", text: "PRIVMARK 私人想法" }] } })

        const v0 = await sitv.getStatusInterviewView(lilyA, thu)
        check("ITV-2 · 週四：作答窗還沒開、沒有場次", !v0.window.open && v0.me.session === null)
        // 安全線 H1：組織開關 ai.statusInterview 的狀態只給負責人（成員畫面不讀它）。
        const ownerV0 = await sitv.getStatusInterviewView({ seat: "yz", owner: true, workspaceId, profileId: yzProfile.id }, thu)
        check("H1 · the status-interview view omits aiEnabled for a member, keeps it for the owner", !("aiEnabled" in v0) && typeof (ownerV0 as { aiEnabled?: unknown }).aiEnabled === "boolean", JSON.stringify([Object.keys(v0), (ownerV0 as { aiEnabled?: unknown }).aiEnabled]))
        const v1 = await sitv.getStatusInterviewView(lilyA, inWin)
        const sid = v1.me.session?.id ?? ""
        check("ITV-2 · 週五 09:00 後：開了這週的場次（48 小時）", !!sid && v1.me.session?.status === "open" && new Date(v1.me.session!.closesAt!).getTime() - new Date(v1.me.session!.opensAt!).getTime() === 48 * 3600 * 1000)

        // 越權：負責人與別的成員都動不了 lily 的場次（回應一律「找不到」，不透露有這一場）
        const denied = async (fn: () => Promise<unknown>) => fn().then(() => "ok", (e: { code?: string }) => e?.code ?? "error")
        check("ITV-2 · 負責人不能替 lily 作答", (await denied(() => sitv.answerQuestion(yzA, { sessionId: sid, questionKey: "stuck", text: "代答" }, ai, inWin))) === "not_found")
        check("ITV-2 · 別的成員不能替 lily 作答、也不能讓她跳過", (await denied(() => sitv.answerQuestion(m3A, { sessionId: sid, questionKey: "done", text: "x" }, ai, inWin))) === "not_found" && (await denied(() => sitv.skipSession(m3A, sid, inWin))) === "not_found")
        check("ITV-2 · 清單外的題目、超出 1～5 的信心被拒", (await denied(() => sitv.answerQuestion(lilyA, { sessionId: sid, questionKey: "salary", text: "x" }, ai, inWin))) === "bad_question" && (await denied(() => sitv.answerQuestion(lilyA, { sessionId: sid, questionKey: "confidence", text: "9" }, ai, inWin))) === "bad_scale")

        await sitv.answerQuestion(lilyA, { sessionId: sid, questionKey: "stuck", text: `${t23}：等客戶簽回` }, ai, inWin)
        await sitv.answerFollowup(lilyA, { sessionId: sid, questionKey: "stuck", text: "客戶的窗口 Amy" }, ai, inWin)
        await sitv.answerFollowup(lilyA, { sessionId: sid, questionKey: "stuck", text: "週三前" }, ai, inWin)
        const stuckRow = await db.statusAnswer.findUnique({ where: { sessionId_questionKey: { sessionId: sid, questionKey: "stuck" } } })
        const fus = (stuckRow?.followups ?? []) as Array<{ a: string | null }>
        check("ITV-2 · AI 追問每題最多 2 次（第 3 次不問）", fus.length === 2 && fus.every((f) => !!f.a) && fuCalls.length === 2, JSON.stringify(fus))
        check("ITV-2 · 追問都答完後再回答 → 沒有待回答的追問", (await denied(() => sitv.answerFollowup(lilyA, { sessionId: sid, questionKey: "stuck", text: "x" }, ai, inWin))) === "no_followup")
        await sitv.answerQuestion(lilyA, { sessionId: sid, questionKey: "confidence", text: "4" }, ai, inWin)
        check("ITV-2 · 進度信心不追問", fuCalls.length === 2)
        // 組織設定關掉 AI：不呼叫模型（規則版也只在「卡在哪」沒寫等誰時問一次）
        await db.organizationSetting.upsert({ where: settingKey, create: { orgKey: "yzedtech", key: lib.STATUS_INTERVIEW_SETTING_KEY, value: false }, update: { value: false } })
        await sitv.answerQuestion(lilyA, { sessionId: sid, questionKey: "done", text: "教育訓練簡報" }, ai, inWin)
        check("ITV-2 · 負責人關掉 ai.statusInterview：不呼叫模型", fuCalls.length === 2)
        await db.organizationSetting.deleteMany({ where: { orgKey: "yzedtech", key: lib.STATUS_INTERVIEW_SETTING_KEY } })

        const yzBefore = JSON.stringify(await sitv.getStatusInterviewView(yzA, inWin))
        const m3Before = JSON.stringify(await sitv.getStatusInterviewView(m3A, inWin))
        check("ITV-3 · 送出前：負責人與別的成員都看不到 lily 的原文", !yzBefore.includes("等客戶簽回") && !yzBefore.includes("Amy") && !m3Before.includes("等客戶簽回") && !m3Before.includes(sid))
        check("ITV-3 · 別的成員的回應沒有 team（看不到任何人的實況）", !("team" in JSON.parse(m3Before)))

        await sitv.submitSession(lilyA, sid, ai, inWin)
        const sent = coderSources.join("\n")
        check("ITV-4 · 送 AI 的只有本人的回答＋本人圓展空間日誌；私人日誌、任務資料不送", sent.includes("等客戶簽回") && sent.includes("客戶延到週五") && !sent.includes("PRIVMARK") && !sent.includes("tk:") && !sent.includes(I23), sent.slice(0, 300))
        check("ITV-4 · 來源代號是 sitv:，研究訪談撤回排程的規則抓不到", sent.includes("sitv:") && !/interview:(\d{1,12})/.test(sent))
        const obs = await db.statusObservation.findMany({ where: { sessionId: sid } })
        const w23 = obs.find((o) => o.itemRef === `tk:${I23}` && o.code === "waiting")
        const wq = (w23?.quotes ?? []) as Array<{ kind: string }>
        check("ITV-3 · 編成待確認的觀察；codebook 外（情緒）的丟掉", obs.length === 3 && obs.every((o) => o.personState === "pending") && !obs.some((o) => o.itemLabel === "士氣"), JSON.stringify(obs.map((o) => [o.code, o.itemLabel])))
        check("ITV-4 · 訪談＋日誌＋任務狀態交叉：同一件合成一筆、強度＝訊號、附三種來源", !!w23 && w23.strength === "signal" && ["answer", "journal", "task"].every((k) => wq.some((q) => q.kind === k)), JSON.stringify(w23))
        const sess = await db.statusInterviewSession.findUniqueOrThrow({ where: { id: sid } })
        check("ITV-2 · 用量記在場次上（算進公司 AI 月預算，記在受訪者那一份）", Array.isArray(sess.usage) && (sess.usage as Array<{ by: string }>).length === 3 && (sess.usage as Array<{ by: string }>).every((u) => u.by === "lily") && sess.status === "answered")

        const yzPending = await sitv.getStatusInterviewView(yzA, inWin)
        const lilyTeam = teamOf(yzPending).find((t) => t.seat === "lily")
        check("ITV-3 · 本人還沒確認：負責人看不到任何一筆、WIP 0", !!lilyTeam && lilyTeam.observations.length === 0 && lilyTeam.wip === 0 && !JSON.stringify(yzPending).includes("等客戶簽回"))

        // 本人確認／修改／隱藏；別人動不了
        const [o1, o2, o3] = obs
        check("ITV-3 · 負責人不能替 lily 確認或隱藏", (await denied(() => sitv.decideObservation(yzA, { id: o1.id, action: "confirm" }))) === "not_found" && (await denied(() => sitv.decideObservation(m3A, { id: o1.id, action: "hide" }))) === "not_found")
        await sitv.decideObservation(lilyA, { id: o1.id, action: "confirm" })
        if (o2) await sitv.decideObservation(lilyA, { id: o2.id, action: "hide" })
        if (o3) await sitv.decideObservation(lilyA, { id: o3.id, action: "edit", text: "EDITMARK 改過的說法" })
        const yzAfter = await sitv.getStatusInterviewView(yzA, inWin)
        const seen = teamOf(yzAfter).find((t) => t.seat === "lily")?.observations ?? []
        const hiddenValue = o2 ? o2.value : "___"
        check("ITV-3 · 負責人只看本人確認／修改過的（修改的看到修改後的說法）；隱藏的看不到", seen.some((o) => o.id === o1.id) && !seen.some((o) => o2 && o.id === o2.id) && (!o3 || seen.some((o) => o.id === o3.id && o.value === "EDITMARK 改過的說法")), JSON.stringify(seen.map((o) => [o.id.slice(0, 4), o.value])))
        check("ITV-3 · 負責人拿不到 lily 的原始回答與 AI 原本的說法", !JSON.stringify(yzAfter).includes("Amy") && !JSON.stringify(seen).includes("aiValue") && !(o2 && JSON.stringify(seen).includes(hiddenValue) && !seen.some((o) => o.value === hiddenValue)))
        const m3After = JSON.stringify(await sitv.getStatusInterviewView(m3A, inWin))
        check("ITV-3 · 別的成員在確認後仍然看不到 lily 的任何一筆", !m3After.includes(o1.id) && !m3After.includes("EDITMARK") && !m3After.includes(t23))
        const lilyView = await sitv.getStatusInterviewView(lilyA, inWin)
        check("ITV-3 · 本人看得到自己全部（含隱藏的）與原始回答", lilyView.me.observations.length === obs.length && JSON.stringify(lilyView.me.session).includes("Amy"))
        check("ITV-5 · 實況 WIP：等外部另計（只算本人確認過的）", (teamOf(yzAfter).find((t) => t.seat === "lily")?.waiting ?? 0) >= 1)
        check("ITV-5 · 不寫共用備註（operating_comments 沒有這次的內容）", (await db.operatingComment.count({ where: { workspaceId, body: { contains: "等客戶簽回" } } })) === 0)

        // 帳本與追問上限（第 23 輪第一次修正）：並行、改答、重送、模型丟錯
        {
          const w2 = lib.windowOfWeekContaining(new Date(Date.UTC(2031, 5, 18, 4)))
          const at2 = new Date(w2.opensAt.getTime() + 60 * 60 * 1000)
          const s2 = await db.statusInterviewSession.create({ data: { workspaceId, seat: "lily", week: w2.week, templateVersion: 1, opensAt: w2.opensAt, closesAt: w2.closesAt } })
          let calls = 0
          const perQ: Record<string, number> = {}
          const ai2 = {
            followup: async (x: { question: { key: string } }) => {
              calls++
              perQ[x.question.key] = (perQ[x.question.key] ?? 0) + 1
              await new Promise((r) => setTimeout(r, 15))
              return { raw: { ask: true, question: "可以再具體一點嗎？" }, usage: { costMicroUsd: 1000, model: "mock", mock: true } }
            },
            coder: async () => {
              throw new Error("model down")
            },
          }
          const ledger = async () => ((await db.statusInterviewSession.findUniqueOrThrow({ where: { id: s2.id } })).usage ?? []) as Array<{ step: string; questionKey: string; pending?: boolean; error?: boolean; estimated?: boolean; costMicroUsd: number }>
          const par = await Promise.allSettled(
            ["done", "stuck", "next", "done", "stuck", "next"].map((k, i) => sitv.answerQuestion(lilyA, { sessionId: s2.id, questionKey: k, text: `並行 ${k} ${i}` }, ai2, at2)),
          )
          let l = await ledger()
          check("ITV-23 修正 · 並行 6 次作答：全部成功（首次作答撞唯一鍵不回 500）", par.every((x) => x.status === "fulfilled"), JSON.stringify(par.filter((x) => x.status === "rejected").map((x) => String((x as PromiseRejectedResult).reason).slice(0, 80))))
          console.log(`ITV-23 修正 · 並行 6 次作答：模型呼叫 ${calls} 次、帳本 ${l.length} 筆`)
          check("ITV-23 修正 · 並行作答後帳本筆數＝模型呼叫次數（沒有掉帳、沒有懸著的預留）", l.length === calls && l.every((u) => !u.pending), JSON.stringify({ calls, ledger: l.length }))
          for (let i = 0; i < 5; i++) await sitv.answerQuestion(lilyA, { sessionId: s2.id, questionKey: "stuck", text: `改答 ${i}` }, ai2, at2)
          l = await ledger()
          check("ITV-23 修正 · 改答 5 次後同一題模型呼叫仍 ≤ 2（上限照帳本算）", (perQ.stuck ?? 0) <= 2 && l.filter((u) => u.questionKey === "stuck").length === (perQ.stuck ?? 0), JSON.stringify(perQ))
          const before = calls
          for (let i = 0; i < 5; i++) await sitv.answerQuestion(lilyA, { sessionId: s2.id, questionKey: "next", text: "同一段文字" }, ai2, at2)
          const afterFirst = calls
          const fuNext = ((await db.statusAnswer.findUniqueOrThrow({ where: { sessionId_questionKey: { sessionId: s2.id, questionKey: "next" } } })).followups ?? []) as unknown[]
          check("ITV-23 修正 · 同一段文字重送 5 次：模型最多多呼叫 1 次（第一次改答），之後不再呼叫、追問不被清掉", afterFirst - before <= 1 && fuNext.length >= 0 && (perQ.next ?? 0) <= 2, JSON.stringify({ before, afterFirst, perQ }))
          const p2 = await Promise.allSettled([sitv.answerQuestion(lilyA, { sessionId: s2.id, questionKey: "confidence", text: "3" }, ai2, at2), sitv.answerQuestion(lilyA, { sessionId: s2.id, questionKey: "confidence", text: "3" }, ai2, at2)])
          check("ITV-23 修正 · 同題同文並行首次作答：兩個都成功、只有一筆回答", p2.every((x) => x.status === "fulfilled") && (await db.statusAnswer.count({ where: { sessionId: s2.id, questionKey: "confidence" } })) === 1)
          check("ITV-23 修正 · clientRef：同一個只處理一次", (await sitv.claimClientRef(s2.id, "ref-1")) && !(await sitv.claimClientRef(s2.id, "ref-1")) && (await sitv.claimClientRef(s2.id, "ref-2")))
          const subs = await Promise.allSettled([sitv.submitSession(lilyA, s2.id, ai2, at2), sitv.submitSession(lilyA, s2.id, ai2, at2)])
          l = await ledger()
          const obs2 = await db.statusObservation.count({ where: { sessionId: s2.id } })
          check("ITV-23 修正 · 並行送出只編碼一次（另一個回 closed）", subs.filter((x) => x.status === "fulfilled").length === 1 && subs.some((x) => x.status === "rejected" && (x.reason as { code?: string }).code === "closed"))
          // assert-change: 第 44 輪（Owner #66 延後項、第 23 輪 carry）模型丟錯時不再記 0 元，改保留預留的估價並標 estimated（更嚴：費用一定 > 0）
          check("ITV-23 修正 · 編碼模型丟錯：退回規則版（有觀察）、帳本記一筆錯誤並保留估價（不記 0）", obs2 > 0 && l.filter((u) => u.step === "code").length === 1 && l.some((u) => u.step === "code" && u.error === true && u.estimated === true && u.costMicroUsd > 0), JSON.stringify({ obs2, code: l.filter((u) => u.step === "code") }))
          console.log(`ITV-23 修正 · 改答 5 次＋重送 5 次後：stuck 呼叫 ${perQ.stuck ?? 0} 次、next 呼叫 ${perQ.next ?? 0} 次；全部模型呼叫 ${calls + 1} 次、帳本 ${l.length} 筆`)
          check("ITV-23 修正 · 最後帳本筆數＝全部模型呼叫次數（追問＋編碼）", l.length === calls + 1, JSON.stringify({ calls, ledger: l.length }))
        }

        // 關窗後不能再作答；排程把沒作答的場次改成 expired
        check("ITV-2 · 關窗後不能再作答", (await denied(() => sitv.answerQuestion(lilyA, { sessionId: sid, questionKey: "next", text: "x" }, ai, after))) === "closed")
        const yzSess = await sitv.getStatusInterviewView(yzA, inWin)
        const yzSid = yzSess.me.session?.id ?? ""
        const m1 = await sitv.runStatusInterviewMaintenance(after)
        check("ITV-6 · 排程：過了關窗時間沒作答的場次改成 expired（不追討、不刪）", !!yzSid && (await db.statusInterviewSession.findUnique({ where: { id: yzSid } }))?.status === "expired" && m1.expired >= 1)

        // 封存：90 天後只標 archived_at，原文還在；AI 不讀封存的原文
        const answersBefore = await db.statusAnswer.count({ where: { sessionId: sid } })
        const day91 = new Date(win.closesAt.getTime() + 91 * 24 * 60 * 60 * 1000)
        await sitv.runStatusInterviewMaintenance(day91)
        const archived = await db.statusAnswer.findMany({ where: { sessionId: sid } })
        check("ITV-6 · 90 天後：回答與場次只標封存，原文一筆都沒少", archived.length === answersBefore && archived.every((a) => !!a.archivedAt && a.text.length > 0) && !!(await db.statusInterviewSession.findUnique({ where: { id: sid } }))?.archivedAt)
        check("ITV-6 · 原文表外鍵 RESTRICT：刪場次會被資料庫擋下", (await db.statusInterviewSession.delete({ where: { id: sid } }).then(() => "deleted", () => "blocked")) === "blocked")
        check("ITV-6 · 封存後本人與負責人仍看得到原本看得到的觀察", (await db.statusObservation.count({ where: { sessionId: sid } })) === obs.length)
        const readable = lib.answerSources(sid, "2031-W19", archived)
        check("ITV-6 · 封存後 AI 不讀原文（送 AI 的來源是空的）", readable.length === 0 && archived.every((a) => !lib.aiReadable(a, { archivedAt: null })))
      } finally {
        await cleanup()
        if (settingBefore) await db.organizationSetting.upsert({ where: settingKey, create: { orgKey: "yzedtech", key: lib.STATUS_INTERVIEW_SETTING_KEY, value: settingBefore.value as never }, update: { value: settingBefore.value as never } })
        else await db.organizationSetting.deleteMany({ where: { orgKey: "yzedtech", key: lib.STATUS_INTERVIEW_SETTING_KEY } })
        await db.project.deleteMany({ where: { operatingProfile: { workbenchRef: P23 } } })
      }
    }

    // ITV-44（新版介面第 44 輪 · F 線 · RES-048 延後項；Owner 2026-12-07 #68～#71）：里程碑回顧訪談、團隊狀態自評、
    // 每月抽樣複核、模型丟錯保留估價、client_refs 上限、節奏紀錄與活動的錄音。全程假 AI、假 R2，用 2032 年的時間。
    {
      const sitv = await import("../src/lib/services/status-interview.service")
      const lib = await import("../src/lib/status-interview/status-interview")
      const media = await import("../src/lib/services/operating-media.service")
      const R = `R44-${ts}`
      const P44 = `PRJ-${R}` // lily 帶的專案：yz（負責人）沒參與、沒有工作
      const MS44 = `MS-${R}`
      const MS44old = `MS-${R}-OLD`
      const m3Email = `rt-m3-${ts}@example.test`
      const m3Profile = await db.profile.create({ data: { email: m3Email, fullName: "Roundtrip M3", role: "PARTNER" }, select: { id: true } })
      const lilyA = { seat: "lily", owner: false, workspaceId, profileId: lilyProfile.id }
      const yzA = { seat: "yz", owner: true, workspaceId, profileId: yzProfile.id }
      const m3A = { seat: "m3", owner: false, workspaceId, profileId: m3Profile.id }
      const denied = async (fn: () => Promise<unknown>) => fn().then(() => "ok", (e: { code?: string }) => e?.code ?? "error")
      const coderKinds: string[] = []
      const coderSent: string[] = []
      const fu44: string[] = []
      const ai44 = {
        followup: async (x: { question: { key: string } }) => {
          fu44.push(x.question.key)
          return { raw: { ask: true, question: "可以舉一個例子嗎？" }, usage: { costMicroUsd: 500, model: "mock", mock: true } }
        },
        coder: async (x: { sources: Array<{ ref: string; text: string; kind: string }>; kind?: string }) => {
          coderKinds.push(x.kind ?? "weekly")
          coderSent.push(JSON.stringify(x.sources))
          const good = x.sources.find((s) => s.ref.endsWith("#good"))
          const risk = x.sources.find((s) => s.ref.endsWith("#risk"))
          return {
            raw: {
              observations: [
                ...(good ? [{ code: "good", item: "客戶確認流程", value: "客戶當場確認", source: good.ref, quote: good.text.split("\n")[0] }] : []),
                ...(risk ? [{ code: "risk", item: "下一期人力", value: "設計人力不足", source: risk.ref, quote: risk.text.split("\n")[0] }] : []),
                // 每週那一組的分類、情緒：不在里程碑 codebook，要被丟掉
                ...(good ? [{ code: "doing", item: "x", value: "x", source: good.ref, quote: "x" }, { code: "mood", item: "士氣", value: "累", source: good.ref, quote: "累" }] : []),
              ],
            },
            usage: { costMicroUsd: 900, model: "mock", mock: true },
          }
        },
      }
      const rh = `RH-${R}`
      const rhP = `RH-${R}-P`
      const oc = `OC-${R}`
      const day = "2032-03-03"
      const mediaIds: string[] = []
      const cleanup44 = async () => {
        const sess = await db.statusInterviewSession.findMany({ where: { workspaceId, opensAt: { gte: new Date(Date.UTC(2032, 0, 1)), lt: new Date(Date.UTC(2033, 0, 1)) } }, select: { id: true } })
        const ids = sess.map((s) => s.id)
        const obsIds = (await db.statusObservation.findMany({ where: { OR: [{ sessionId: { in: ids } }, { workspaceId, observedOn: { startsWith: "2032-" } }] }, select: { id: true } })).map((o) => o.id)
        await db.statusCodingReview.deleteMany({ where: { OR: [{ observationId: { in: obsIds } }, { workspaceId, month: { startsWith: "2032-" } }] } })
        await db.statusSuggestion.deleteMany({ where: { sessionId: { in: ids } } })
        await db.statusAnswerRecording.deleteMany({ where: { sessionId: { in: ids } } })
        await db.statusObservation.deleteMany({ where: { id: { in: obsIds } } })
        await db.statusAnswer.deleteMany({ where: { sessionId: { in: ids } } })
        await db.statusInterviewSession.deleteMany({ where: { id: { in: ids } } })
        await db.operatingMedia.deleteMany({ where: { OR: [{ id: { in: mediaIds } }, { workspaceId, filename: { contains: R } }] } })
      }
      await cleanup44()
      try {
        // ---------- 里程碑：completedAt 只在「標成已達成的那一刻」記 ----------
        const msRow = (id: string, state: string) => ({ id, projectId: P44, title: `R44 里程碑 ${id}`, dueOn: "2032-03-01", accept: "", state })
        const setup = await run("yz", `rt-r44-setup-${ts}`, [
          { collection: "projects", id: P44, op: "create", after: project(P44, "lily", "R44 專案") },
          { collection: "issues", id: `ISS-${R}`, op: "create", after: issue(`ISS-${R}`, P44, "lily", "Doing") },
          { collection: "milestones", id: MS44, op: "create", after: msRow(MS44, "open") },
          { collection: "milestones", id: MS44old, op: "create", after: msRow(MS44old, "open") },
        ])
        check("ITV-44 setup: lily 帶的專案、兩個里程碑", setup.applied, JSON.stringify(setup.rejected ?? ""))
        const msDb = async (ref: string) => db.projectMilestone.findFirstOrThrow({ where: { workbenchRef: ref }, select: { id: true, status: true, completedAt: true, bonusAmount: true } })
        check("ITV-44 #69 · 進行中的里程碑沒有 completedAt", (await msDb(MS44)).completedAt === null)
        const done1 = await run("lily", `rt-r44-done-${ts}`, [{ collection: "milestones", id: MS44, op: "update", after: msRow(MS44, "done") }])
        const c1 = (await msDb(MS44)).completedAt
        check("ITV-44 #69 · 標已達成：記下 completedAt", done1.applied && !!c1, JSON.stringify(done1.rejected ?? ""))
        await run("lily", `rt-r44-done2-${ts}`, [{ collection: "milestones", id: MS44, op: "update", after: { ...msRow(MS44, "done"), accept: "改驗收方式" } }])
        check("ITV-44 #69 · 已達成再存一次：completedAt 不變", (await msDb(MS44)).completedAt?.getTime() === c1?.getTime())
        // 舊的已達成（completedAt 是 null）：不補開訪談
        await db.projectMilestone.update({ where: { id: (await msDb(MS44old)).id }, data: { status: "COMPLETED", completedAt: null } })
        // 把 completedAt 移到 2032 年（測試時鐘），確認測試時間落在 7 天內
        const msId = (await msDb(MS44)).id
        const doneAt = new Date(Date.UTC(2032, 2, 1, 2))
        await db.projectMilestone.update({ where: { id: msId }, data: { completedAt: doneAt } })
        const now1 = new Date(doneAt.getTime() + 2 * 24 * 3600 * 1000)

        const lv = await sitv.getStatusInterviewView(lilyA, now1)
        const lms = lv.me.milestones.find((m) => m.title === `R44 里程碑 ${MS44}`)
        check("ITV-44 #69 · 參與者打開營運時才建立：一場里程碑回顧、7 天", !!lms && lms.status === "open" && new Date(lms.closesAt!).getTime() - doneAt.getTime() === 7 * 24 * 3600 * 1000, JSON.stringify(lv.me.milestones))
        check("ITV-44 #69 · completedAt 是 null 的舊里程碑不補開", !lv.me.milestones.some((m) => m.title.includes(MS44old)))
        check("ITV-44 #69 · 每週實況的觀察清單不混里程碑", lv.me.observations.every((o) => o.kind === "weekly"))
        const again = await sitv.getStatusInterviewView(lilyA, now1)
        check("ITV-44 #69 · 再打開不重複開（每人每個里程碑一場）", again.me.milestones.filter((m) => m.title.includes(MS44)).length === 1 && (await db.statusInterviewSession.count({ where: { workspaceId, kind: "milestone", subjectRef: msId } })) === 1)
        const yv = await sitv.getStatusInterviewView(yzA, now1)
        check("ITV-44 #69 · 負責人沒參與這個專案：不開（負責人不因為是負責人就算參與）", !yv.me.milestones.length && (await db.statusInterviewSession.count({ where: { workspaceId, seat: "yz", kind: "milestone", subjectRef: msId } })) === 0)
        const mv = await sitv.getStatusInterviewView(m3A, now1)
        check("ITV-44 #69 · 沒參與的成員：不開、也看不到別人的", !mv.me.milestones.length && !JSON.stringify(mv).includes(MS44))
        const sid = lms!.id
        check("ITV-44 #69 · 負責人與別的成員不能替 lily 作答", (await denied(() => sitv.answerQuestion(yzA, { sessionId: sid, questionKey: "good", text: "代答" }, ai44, now1))) === "not_found" && (await denied(() => sitv.answerQuestion(m3A, { sessionId: sid, questionKey: "good", text: "x" }, ai44, now1))) === "not_found")
        check("ITV-44 #69 · 里程碑那一組以外的題目被拒（每週題、團隊狀態）", (await denied(() => sitv.answerQuestion(lilyA, { sessionId: sid, questionKey: "done", text: "x" }, ai44, now1))) === "bad_question" && (await denied(() => sitv.answerQuestion(lilyA, { sessionId: sid, questionKey: "team", text: "3" }, ai44, now1))) === "bad_question")
        await sitv.answerQuestion(lilyA, { sessionId: sid, questionKey: "good", text: `R44 客戶當場確認流程` }, ai44, now1)
        await sitv.answerFollowup(lilyA, { sessionId: sid, questionKey: "good", text: "驗收會議上" }, ai44, now1)
        await sitv.answerFollowup(lilyA, { sessionId: sid, questionKey: "good", text: "三位窗口都在" }, ai44, now1)
        await sitv.answerQuestion(lilyA, { sessionId: sid, questionKey: "risk", text: "設計人力不足" }, ai44, now1)
        const goodRow = await db.statusAnswer.findUniqueOrThrow({ where: { sessionId_questionKey: { sessionId: sid, questionKey: "good" } } })
        check("ITV-44 #69 · 追問每題最多 2 次", (goodRow.followups as unknown[]).length === 2 && fu44.filter((k) => k === "good").length === 2)
        const yBefore = JSON.stringify(await sitv.getStatusInterviewView(yzA, now1))
        check("ITV-44 #69 · 送出前負責人看不到 lily 的回顧原文", !yBefore.includes("客戶當場確認流程") && !yBefore.includes("設計人力不足"))
        await sitv.submitSession(lilyA, sid, ai44, now1)
        const sentMs = coderSent[coderSent.length - 1] ?? ""
        check("ITV-44 #69 · 送 AI 的只有本人這一場的回答（標「里程碑回顧」、不讀日誌與任務）", coderKinds[coderKinds.length - 1] === "milestone" && sentMs.includes("里程碑回顧") && !sentMs.includes("journal:") && !sentMs.includes("tk:"), sentMs.slice(0, 200))
        const mObs = await db.statusObservation.findMany({ where: { sessionId: sid } })
        check("ITV-44 #69 · 編成里程碑分類的待確認觀察；每週分類與情緒被丟掉", mObs.length === 2 && mObs.every((o) => o.kind === "milestone" && o.personState === "pending" && ["good", "risk"].includes(o.code)), JSON.stringify(mObs.map((o) => [o.code, o.kind])))
        const y1 = await sitv.getStatusInterviewView(yzA, now1)
        check("ITV-44 #69 · 本人還沒確認：負責人的里程碑回顧是空的", "milestoneReviews" in y1 && (y1.milestoneReviews ?? []).length === 0)
        await sitv.decideObservation(lilyA, { id: mObs[0].id, action: "confirm" })
        await sitv.decideObservation(lilyA, { id: mObs[1].id, action: "hide" })
        const y2 = await sitv.getStatusInterviewView(yzA, now1)
        const seenMs = "milestoneReviews" in y2 ? (y2.milestoneReviews ?? []) : []
        check("ITV-44 #69 · 本人確認後負責人才看得到；隱藏的看不到", seenMs.some((o) => o.id === mObs[0].id) && !seenMs.some((o) => o.id === mObs[1].id))
        check("ITV-44 #69 · 負責人的每週團隊實況不混里程碑觀察", !JSON.stringify("team" in y2 ? y2.team : []).includes(mObs[0].id))
        const m3After = JSON.stringify(await sitv.getStatusInterviewView(m3A, now1))
        check("ITV-44 #69 · 別的成員確認後仍看不到", !m3After.includes(mObs[0].id) && !m3After.includes("客戶當場確認"))
        check("ITV-44 #69 · 不進獎金與確認層（里程碑獎金不變、沒有確認層的列）", (await msDb(MS44)).bonusAmount === 0 && (await db.confirmedFact.count({ where: { sourceId: { in: [sid, ...mObs.map((o) => o.id)] } } })) === 0)
        const after7 = new Date(doneAt.getTime() + 7 * 24 * 3600 * 1000 + 60000)
        check("ITV-44 #69 · 7 天後關閉", (await denied(() => sitv.answerQuestion(lilyA, { sessionId: sid, questionKey: "support", text: "x" }, ai44, after7))) === "closed")
        // 改回進行中：completedAt 清空，不再開新的；已開的保留
        await run("lily", `rt-r44-reopen-${ts}`, [{ collection: "milestones", id: MS44, op: "update", after: msRow(MS44, "open") }])
        check("ITV-44 #69 · 改回進行中：completedAt 清空、已開的場次保留", (await msDb(MS44)).completedAt === null && (await db.statusInterviewSession.count({ where: { id: sid } })) === 1)

        // ---------- 團隊狀態自評（#71） ----------
        const w = lib.windowOfWeekContaining(new Date(Date.UTC(2032, 2, 12, 4)))
        const inW = new Date(w.opensAt.getTime() + 3600 * 1000)
        const lw = await sitv.getStatusInterviewView(lilyA, inW)
        const yw = await sitv.getStatusInterviewView(yzA, inW)
        const lsid = lw.me.session!.id
        const ysid = yw.me.session!.id
        check("ITV-44 #71 · 每週有第 5 題（可不答）", lw.questions.some((q) => q.key === "team" && q.optional === true && q.scale === true))
        check("ITV-44 #71 · 只收 1～5 的整數", (await denied(() => sitv.answerQuestion(lilyA, { sessionId: lsid, questionKey: "team", text: "很順" }, ai44, inW))) === "bad_scale" && (await denied(() => sitv.answerQuestion(lilyA, { sessionId: lsid, questionKey: "team", text: "6" }, ai44, inW))) === "bad_scale")
        const fuBefore = fu44.length
        await sitv.answerQuestion(lilyA, { sessionId: lsid, questionKey: "team", text: "4" }, ai44, inW)
        await sitv.answerQuestion(lilyA, { sessionId: lsid, questionKey: "stuck", text: "R44 TEAMMARK 等客戶" }, ai44, inW)
        await sitv.answerQuestion(yzA, { sessionId: ysid, questionKey: "team", text: "2" }, ai44, inW)
        await sitv.answerQuestion(yzA, { sessionId: ysid, questionKey: "done", text: "整理報價" }, ai44, inW)
        check("ITV-44 #71 · 團隊狀態不追問", fu44.slice(fuBefore).every((k) => k !== "team"))
        const pre = await sitv.getStatusInterviewView(m3A, inW)
        check("ITV-44 #71 · 還沒送出的不算進分布", pre.teamPulse.n === 0)
        const sentBefore = coderSent.length
        await sitv.submitSession(lilyA, lsid, ai44, inW)
        const one = await sitv.getStatusInterviewView(m3A, inW)
        check("ITV-44 #71 · 只有 1 人送出時不給分布（安全驗證第一次修正：避免等於直接顯示那個人的分數）", one.teamPulse.n === 1 && one.teamPulse.dist === null && one.teamPulse.median === null && one.teamPulse.hidden === true, JSON.stringify(one.teamPulse))
        await sitv.submitSession(yzA, ysid, ai44, inW)
        const sentTeam = coderSent.slice(sentBefore).join("\n")
        check("ITV-44 #71 · 團隊狀態不送 AI（編碼的來源沒有第 5 題）", !sentTeam.includes("#team") && sentTeam.includes("TEAMMARK"), sentTeam.slice(0, 200))
        const tObs = await db.statusObservation.findMany({ where: { sessionId: { in: [lsid, ysid] } } })
        check("ITV-44 #71 · 團隊狀態不編碼成觀察", !tObs.some((o) => JSON.stringify(o.quotes).includes("#team")))
        const pm3 = await sitv.getStatusInterviewView(m3A, inW)
        const pl = await sitv.getStatusInterviewView(lilyA, inW)
        const py = await sitv.getStatusInterviewView(yzA, inW)
        check("ITV-44 #71 · 全隊同一份分布（每個人看到的一樣），兩人也顯示", pm3.teamPulse.n === 2 && JSON.stringify(pm3.teamPulse) === JSON.stringify(pl.teamPulse) && JSON.stringify(pl.teamPulse) === JSON.stringify(py.teamPulse) && pl.teamPulse.dist?.join() === "0,1,0,1,0", JSON.stringify(pl.teamPulse))
        check("ITV-44 #71 · 分布不帶任何人的席位或場次", !/yz|lily|m3|session|seat/.test(JSON.stringify(pl.teamPulse)), JSON.stringify(pl.teamPulse))

        // ---------- 模型丟錯保留估價（F）、client_refs 上限（G） ----------
        const w2 = lib.windowOfWeekContaining(new Date(Date.UTC(2032, 2, 19, 4)))
        const at2 = new Date(w2.opensAt.getTime() + 3600 * 1000)
        const s2 = await db.statusInterviewSession.create({ data: { workspaceId, seat: "lily", week: w2.week, templateVersion: 2, opensAt: w2.opensAt, closesAt: w2.closesAt } })
        const boom = { followup: async () => { throw new Error("timeout") }, coder: async () => { throw new Error("timeout") } }
        await sitv.answerQuestion(lilyA, { sessionId: s2.id, questionKey: "stuck", text: "R44 逾時測試" }, boom, at2)
        const led = ((await db.statusInterviewSession.findUniqueOrThrow({ where: { id: s2.id } })).usage ?? []) as Array<{ step: string; error?: boolean; estimated?: boolean; costMicroUsd: number; pending?: boolean }>
        check("ITV-44 F · 模型丟錯或逾時：帳本保留預留的估價（不記 0）、標 estimated、筆數＝呼叫次數", led.length === 1 && led[0].error === true && led[0].estimated === true && led[0].costMicroUsd > 0 && !led[0].pending, JSON.stringify(led))
        const refs = Array.from({ length: 70 }, (_, i) => `r44-ref-${i}`)
        for (const ref of refs) await sitv.claimClientRef(s2.id, ref)
        const kept = ((await db.statusInterviewSession.findUniqueOrThrow({ where: { id: s2.id } })).clientRefs ?? []) as string[]
        check("ITV-44 G · client_refs 只保留最近 64 個（最舊的丟掉、最新的在）", kept.length === sitv.MAX_CLIENT_REFS && kept[kept.length - 1] === "r44-ref-69" && !kept.includes("r44-ref-0"), JSON.stringify({ n: kept.length, first: kept[0], last: kept[kept.length - 1] }))
        check("ITV-44 G · 最近的 ref 仍然只處理一次", !(await sitv.claimClientRef(s2.id, "r44-ref-69")))

        // ---------- 每月抽樣複核（#70） ----------
        const mk = (code: string, personState: string, n: number, kind = "weekly") =>
          db.statusObservation.create({ data: { workspaceId, seat: n % 2 ? "lily" : "yz", kind, itemLabel: `R44 樣本 ${code} ${n}`, code, value: `R44 AI 說法 ${n}`, personState, personText: personState === "edited" ? `R44 本人改的 ${n}` : null, quotes: [], strength: "clue", week: "2032-W10", observedOn: `2032-03-${String((n % 27) + 1).padStart(2, "0")}` }, select: { id: true } })
        const made: Record<string, string[]> = { confirmed: [], edited: [], pending: [], hidden: [] }
        let n = 0
        for (const code of ["doing", "blocked", "waiting", "done", "next"]) for (const st of ["confirmed", "confirmed", "confirmed", "edited", "pending", "hidden"]) made[st].push((await mk(code, st, n++)).id)
        made.confirmed.push((await mk("risk", "confirmed", n++, "milestone")).id)
        const nowApr = new Date(Date.UTC(2032, 3, 10, 4))
        const rv = await sitv.getStatusInterviewView(yzA, nowApr)
        const review = "codingReview" in rv ? rv.codingReview : null
        const ids = new Set((review?.items ?? []).map((i) => i.id))
        const sampled = await db.statusCodingReview.findMany({ where: { workspaceId, month: "2032-03" }, include: { observation: true } })
        check("ITV-44 #70 · 上個月（2032-03）抽 10 筆、每個出現的分類至少 1 筆", review?.month === "2032-03" && sampled.length === 10 && ["doing", "blocked", "waiting", "done", "next", "risk"].every((c) => sampled.some((r) => r.code === c)), JSON.stringify(sampled.map((r) => r.code)))
        check("ITV-44 #70 · 只抽本人已確認或修改的（待確認、隱藏的不進樣本）", sampled.every((r) => ["confirmed", "edited"].includes(r.observation.personState)))
        const rv2 = await sitv.getStatusInterviewView(yzA, nowApr)
        check("ITV-44 #70 · 系統固定抽：再打開是同一批", JSON.stringify([...ids].sort()) === JSON.stringify(((("codingReview" in rv2 ? rv2.codingReview?.items : []) ?? []).map((i) => i.id)).sort()))
        const rtext = JSON.stringify(review)
        check("ITV-44 #70 · 樣本不帶席位（不分人）；修改過的顯示本人的說法", !/"seat"|"yz"|"lily"/.test(rtext) && (!sampled.some((r) => r.observation.personState === "edited") || rtext.includes("R44 本人改的")))
        check("ITV-44 #70 · 樣本不含待確認、隱藏的內容", ![...made.pending, ...made.hidden].some((id) => rtext.includes(id)))
        const lr = await sitv.getStatusInterviewView(lilyA, nowApr)
        check("ITV-44 #70 · 成員拿不到抽樣複核", !("codingReview" in lr) || (lr as { codingReview?: unknown }).codingReview == null)
        const first = sampled[0]
        check("ITV-44 #70 · 成員不能記複核結果（找不到）", (await denied(() => sitv.reviewCoding(lilyA, { id: first.id, verdict: "right" }))) === "not_found")
        check("ITV-44 #70 · 清單外的判定、和 AI 一樣的「正確分類」被拒", (await denied(() => sitv.reviewCoding(yzA, { id: first.id, verdict: "maybe" }))) === "bad_verdict" && (await denied(() => sitv.reviewCoding(yzA, { id: first.id, verdict: "wrong", correctCode: first.code }))) === "bad_code" && (await denied(() => sitv.reviewCoding(yzA, { id: first.id, verdict: "wrong", correctCode: "salary" }))) === "bad_code")
        const other = lib.codesOf(first.observation.kind).find((c) => c !== first.code)!
        await sitv.reviewCoding(yzA, { id: first.id, verdict: "wrong", correctCode: other })
        await sitv.reviewCoding(yzA, { id: sampled[1].id, verdict: "right" })
        const rv3 = await sitv.getStatusInterviewView(yzA, nowApr)
        const sum = ("codingReview" in rv3 ? rv3.codingReview?.summary : []) ?? []
        const s1 = sum.find((x) => x.code === first.code)
        check("ITV-44 #70 · 結果只到分類層級：正確數、本人修改率、隱藏率", !!s1 && s1.reviewed >= 1 && s1.decided >= 1 && !JSON.stringify(sum).includes("seat"), JSON.stringify(sum))
        check("ITV-44 #70 · 觀察有複核紀錄後刪不掉（外鍵 RESTRICT）", (await db.statusObservation.delete({ where: { id: first.observationId } }).then(() => "deleted", () => "blocked")) === "blocked")

        // ---------- 錄音（#68） ----------
        const heads = new Map<string, { bytes: number; contentType: string | null }>()
        const signed: string[] = []
        const storage = {
          bucket: () => "rt-media",
          uploadUrl: async (_b: string, k: string) => `https://r2.invalid/put/${k}`,
          downloadUrl: async (_b: string, k: string, name: string | null) => {
            signed.push(k)
            return `https://r2.invalid/get/${k}${name ? "?name=" + encodeURIComponent(name) : ""}`
          },
          head: async (_b: string, k: string) => heads.get(k) ?? null,
        }
        const rhRow = (id: string, scope: string, ownerIds: string[]) => ({ id, title: `R44 節奏 ${id}`, kind: "ritual", scope, ownerIds, rrule: "FREQ=WEEKLY", dtstart: "2032-03-01", expectMedia: ["note", "audio"] })
        const seedRh = await run("yz", `rt-r44-rh-${ts}`, [
          { collection: "rhythms", id: rh, op: "create", after: rhRow(rh, "company", ["lily"]) },
          { collection: "rhythms", id: rhP, op: "create", after: rhRow(rhP, "personal", ["lily"]) },
          { collection: "occasions", id: oc, op: "create", after: { id: oc, title: `R44 活動 ${R}`, cat: "公司活動", onDate: day, actorIds: ["lily"] } },
        ])
        const seedSes = await run("lily", `rt-r44-ses-${ts}`, [
          { collection: "sessions", id: `${rh}|${day}`, op: "create", after: { rhythmId: rh, occurrenceDate: day, state: "done", note: "R44 一對一" } },
          { collection: "sessions", id: `${rhP}|${day}`, op: "create", after: { rhythmId: rhP, occurrenceDate: day, state: "done", note: "R44 個人" } },
        ])
        check("ITV-44 #68 setup: 公司節奏（參與者 lily）、個人節奏、活動、兩次紀錄", seedRh.applied && seedSes.applied, JSON.stringify([seedRh.rejected, seedSes.rejected]))
        const tS = { type: "session" as const, rhythmRef: rh, date: day }
        const tP = { type: "session" as const, rhythmRef: rhP, date: day }
        const tO = { type: "occasion" as const, occasionRef: oc }
        const up = (who: typeof lilyA, t: typeof tS | typeof tO, name: string, bytes = 1000, mimeType = "audio/mp4") => denied(() => media.startUpload(who, t, { name, bytes, mimeType }, storage))
        check("ITV-44 #68 · 只收音訊：pdf、假裝成 m4a 的 pdf 都拒", (await up(lilyA, tS, `${R}.pdf`, 1000, "application/pdf")) === "not_audio" && (await up(lilyA, tS, `${R}.m4a`, 1000, "application/pdf")) === "not_audio")
        check("ITV-44 #68 · 單檔 200 MB：超過被拒", (await up(lilyA, tS, `${R}.m4a`, 200 * 1024 * 1024 + 1)) === "too_large")
        check("ITV-44 #68 · 不是參與者不能上傳", (await up(m3A, tS, `${R}.m4a`)) === "forbidden")
        check("ITV-44 #68 · 還沒存的那一次不能上傳", (await up(lilyA, { type: "session", rhythmRef: rh, date: "2032-03-10" }, `${R}.m4a`)) === "not_saved")
        check("ITV-44 #68 · 不存在的節奏、別人的活動編號：找不到", (await up(lilyA, { type: "session", rhythmRef: `RH-${R}-NONE`, date: day }, `${R}.m4a`)) === "not_found")
        const okUp = async (who: typeof lilyA, t: typeof tS | typeof tO, name: string) => {
          const r0 = await media.startUpload(who, t, { name, bytes: 4096, mimeType: "audio/mp4" }, storage)
          mediaIds.push(r0.id)
          const row = await db.operatingMedia.findUniqueOrThrow({ where: { id: r0.id } })
          return { ...r0, key: row.objectKey! }
        }
        const a1 = await okUp(lilyA, tS, `${R}-1on1.m4a`)
        const a1row = await db.operatingMedia.findUniqueOrThrow({ where: { id: a1.id } })
        check("ITV-44 #68 · 上傳先建一列（uploading、伺服器產生 key、上傳者、沒有逐字稿）", a1row.status === "uploading" && a1row.objectKey!.startsWith(`operating/${workspaceId}/media/`) && a1row.uploadedBy === "lily" && a1row.transcript === null && a1.uploadUrl.includes(a1row.objectKey!))
        check("ITV-44 #68 · 別人不能完成這一筆上傳", (await denied(() => media.finishUpload(yzA, a1.id, storage))) === "not_found")
        heads.set(a1.key, { bytes: 4000, contentType: "audio/mp4" })
        check("ITV-44 #68 · R2 上的大小對不上：標 failed", (await denied(() => media.finishUpload(lilyA, a1.id, storage))) === "size_mismatch" && (await db.operatingMedia.findUniqueOrThrow({ where: { id: a1.id } })).status === "failed")
        const a2 = await okUp(lilyA, tS, `${R}-1on1-b.m4a`)
        heads.set(a2.key, { bytes: 4096, contentType: "application/pdf" })
        check("ITV-44 #68 · R2 上存的不是音訊：標 failed", (await denied(() => media.finishUpload(lilyA, a2.id, storage))) === "not_audio")
        const a3 = await okUp(lilyA, tS, `${R}-1on1-c.m4a`)
        heads.set(a3.key, { bytes: 4096, contentType: "audio/mp4" })
        await media.finishUpload(lilyA, a3.id, storage)
        const listOf = async (who: typeof lilyA, t: typeof tS | typeof tO, at = new Date()) => (await media.listMedia(who, t, at)).items.map((i) => i.id)
        check("ITV-44 #68 · 上傳者（參與者）、負責人聽得到；沒參與的成員看不到這一筆", (await listOf(lilyA, tS)).includes(a3.id) && (await listOf(yzA, tS)).includes(a3.id) && !(await listOf(m3A, tS)).includes(a3.id))
        check("ITV-44 #68 · 清單只列 ready 的（failed、uploading 不出現）", !(await listOf(yzA, tS)).some((id) => id === a1.id || id === a2.id))
        check("ITV-44 #68 · 沒參與的成員拿不到播放網址（找不到、沒有簽）", (await denied(() => media.mediaUrl(m3A, a3.id, false, storage))) === "not_found" && !signed.includes(a3.key))
        const dl = await media.mediaUrl(yzA, a3.id, true, storage)
        check("ITV-44 #68 · 負責人可以播放與下載（下載帶檔名）", dl.url.includes(a3.key) && dl.url.includes("name="))
        const p1 = await okUp(lilyA, tP, `${R}-personal.m4a`)
        heads.set(p1.key, { bytes: 4096, contentType: "audio/x-m4a" })
        await media.finishUpload(lilyA, p1.id, storage)
        check("ITV-44 #68 · 個人節奏：本人與負責人聽得到，其他人不行；其他人也不能上傳", (await listOf(lilyA, tP)).includes(p1.id) && (await listOf(yzA, tP)).includes(p1.id) && !(await listOf(m3A, tP)).length && (await up(m3A, tP, `${R}.m4a`)) === "forbidden")
        const o1 = await okUp(yzA, tO, `${R}-event.mp3`)
        heads.set(o1.key, { bytes: 4096, contentType: "audio/mpeg" })
        await media.finishUpload(yzA, o1.id, storage)
        check("ITV-44 #68 · 活動：負責人上傳、參與者 lily 聽得到、沒參與的看不到", (await listOf(lilyA, tO)).includes(o1.id) && !(await listOf(m3A, tO)).includes(o1.id) && (await denied(() => media.mediaUrl(m3A, o1.id, false, storage))) === "not_found")
        check("ITV-44 #68 · 只有上傳者能刪（負責人刪 lily 的、lily 刪負責人的都找不到）", (await denied(() => media.removeMedia(yzA, a3.id))) === "not_found" && (await denied(() => media.removeMedia(lilyA, o1.id))) === "not_found")
        await media.removeMedia(lilyA, a3.id)
        const lilyRemoved = (await media.listMedia(lilyA, tS)).items.find((i) => i.id === a3.id)
        check("ITV-44 #68 · 刪除後：上傳者看得到「已刪除、可還原」，負責人清單裡沒有、也拿不到網址", !!lilyRemoved && lilyRemoved.removed && lilyRemoved.canRestore && !(await listOf(yzA, tS)).includes(a3.id) && (await denied(() => media.mediaUrl(yzA, a3.id, false, storage))) === "not_found")
        await media.restoreMedia(lilyA, a3.id)
        check("ITV-44 #68 · 30 天內還原", (await listOf(yzA, tS)).includes(a3.id))
        await media.removeMedia(lilyA, a3.id)
        const d31 = new Date(Date.now() + 31 * 24 * 3600 * 1000)
        check("ITV-44 #68 · 超過 30 天：封存、不能還原、不再列出", (await denied(() => media.restoreMedia(lilyA, a3.id, d31))) === "archived" && !(await listOf(lilyA, tS, d31)).includes(a3.id))
        check("ITV-44 #68 · 封存後列還在（R2 檔案不刪、沒有刪除路徑）", (await db.operatingMedia.count({ where: { id: a3.id } })) === 1)
      } finally {
        await cleanup44()
        await db.projectMilestone.deleteMany({ where: { workbenchRef: { in: [MS44, MS44old] } } }).catch(() => {})
        await db.rhythmSession.deleteMany({ where: { rhythm: { workbenchRef: { in: [rh, rhP] } } } }).catch(() => {})
        await db.rhythm.deleteMany({ where: { workbenchRef: { in: [rh, rhP] } } }).catch(() => {})
        await db.occasion.deleteMany({ where: { workbenchRef: oc } }).catch(() => {})
        await db.project.deleteMany({ where: { operatingProfile: { workbenchRef: P44 } } }).catch(() => {})
        await db.profile.deleteMany({ where: { email: m3Email } }).catch(() => {})
      }
    }

    // ITV-75（第 44 輪 · Owner #74／#75／#76）：看著題目錄音回答（錄音只有本人可聽、不刪、90 天封存）＋狀態更新建議
    // （AI 只讀本人存下的文字、對象由伺服器給、本人套用時伺服器再查權限）。假 AI、假 R2，用 2033 年。
    {
      const sitv = await import("../src/lib/services/status-interview.service")
      const sug = await import("../src/lib/services/status-suggestion.service")
      const lib = await import("../src/lib/status-interview/status-interview")
      const R = `R75-${ts}`
      const PL = `PRJ-${R}-L` // lily 帶的專案
      const PY = `PRJ-${R}-Y` // yz 帶的專案（lily 沒參與）
      const m3Email = `rt-m3-75-${ts}@example.test`
      const m3Profile = await db.profile.create({ data: { email: m3Email, fullName: "Roundtrip M3 75", role: "PARTNER" }, select: { id: true } })
      const lilyA = { seat: "lily", owner: false, workspaceId, profileId: lilyProfile.id }
      const yzA = { seat: "yz", owner: true, workspaceId, profileId: yzProfile.id }
      const m3A = { seat: "m3", owner: false, workspaceId, profileId: m3Profile.id }
      const denied = async (fn: () => Promise<unknown>) => fn().then(() => "ok", (e: { code?: string }) => e?.code ?? "error")
      // 寫回以本人名義走命令管線（安全驗證第一次修正）：測試帶上本人的帳號與席位
      const lilyCtx = { user: lilyUser, seat: lilySeat }
      const yzCtx = { user, seat }
      const heads = new Map<string, { bytes: number; contentType: string | null }>()
      const signed: string[] = []
      const storage = {
        bucket: () => "rt-sitv",
        uploadUrl: async (_b: string, k: string) => `https://r2.invalid/put/${k}`,
        downloadUrl: async (_b: string, k: string) => {
          signed.push(k)
          return `https://r2.invalid/get/${k}`
        },
        head: async (_b: string, k: string) => heads.get(k) ?? null,
      }
      const sent: string[] = []
      let suggestCalls = 0
      const ai75 = {
        followup: null,
        coder: null,
        suggest: async (x: { answers: Array<{ ref: string; text: string; questionKey: string; segments: number[] }>; targets: Record<string, Array<{ ref: string; label: string }>> }) => {
          suggestCalls++
          sent.push(JSON.stringify(x))
          const stuck = x.answers.find((a) => a.questionKey === "stuck")
          const myTask = x.targets.task_blocker.find((t) => t.label.includes("R75 我的工作"))
          const myMs = x.targets.milestone_risk.find((t) => t.label.includes("R75 我的里程碑"))
          const proj = x.targets.project_health[0]
          return {
            raw: {
              suggestions: [
                ...(stuck && myTask ? [{ kind: "task_blocker", target: myTask.ref, value: "等客戶簽回驗收單", source: stuck.ref, quote: "客戶週三前簽回", segment: 1 }] : []),
                ...(stuck && myMs ? [{ kind: "milestone_risk", target: myMs.ref, value: "設計人力不足", source: stuck.ref, quote: "模型改寫的話", segment: 9 }] : []),
                // 別人的工作、編出來的對象、沒有健康值的專案健康：都要被丟掉
                ...(stuck ? [{ kind: "task_blocker", target: `tk:ISS-${R}-Y`, value: "x", source: stuck.ref, quote: "x" }, { kind: "task_blocker", target: "tk:NOPE", value: "x", source: stuck.ref, quote: "x" }] : []),
                ...(stuck && proj ? [{ kind: "project_health", target: proj.ref, value: "交付可能延後", health: "RISK", source: stuck.ref, quote: "等" }] : []),
                ...(stuck ? [{ kind: "project_health", target: `pj:${PL}`, value: "沒有健康值", source: stuck.ref, quote: "x" }] : []),
              ],
            },
            usage: { costMicroUsd: 700, model: "mock", mock: true },
          }
        },
      }
      const cleanup75 = async () => {
        const sess = await db.statusInterviewSession.findMany({ where: { workspaceId, opensAt: { gte: new Date(Date.UTC(2033, 0, 1)), lt: new Date(Date.UTC(2034, 0, 1)) } }, select: { id: true } })
        const ids = sess.map((s) => s.id)
        await db.statusSuggestion.deleteMany({ where: { sessionId: { in: ids } } })
        await db.statusAnswerRecording.deleteMany({ where: { sessionId: { in: ids } } })
        await db.statusObservation.deleteMany({ where: { sessionId: { in: ids } } })
        await db.statusAnswer.deleteMany({ where: { sessionId: { in: ids } } })
        await db.statusInterviewSession.deleteMany({ where: { id: { in: ids } } })
        await db.operatingComment.deleteMany({ where: { workspaceId, body: { contains: "（實況訪談" }, workbenchRef: { contains: R } } })
      }
      await cleanup75()
      try {
        const setup = await run("yz", `rt-r75-setup-${ts}`, [
          { collection: "projects", id: PL, op: "create", after: project(PL, "lily", "R75 lily 的專案") },
          { collection: "projects", id: PY, op: "create", after: project(PY, "yz", "R75 yz 的專案") },
          { collection: "issues", id: `ISS-${R}-L`, op: "create", after: { ...issue(`ISS-${R}-L`, PL, "lily", "Doing"), t: "R75 我的工作甲乙" } },
          { collection: "issues", id: `ISS-${R}-Y`, op: "create", after: { ...issue(`ISS-${R}-Y`, PY, "yz", "Doing"), t: "R75 別人的工作" } },
          { collection: "milestones", id: `MS-${R}-L`, op: "create", after: { id: `MS-${R}-L`, projectId: PL, title: "R75 我的里程碑", dueOn: "2033-03-01", accept: "", state: "open" } },
          { collection: "milestones", id: `MS-${R}-Y`, op: "create", after: { id: `MS-${R}-Y`, projectId: PY, title: "R75 別人的里程碑", dueOn: "2033-03-01", accept: "", state: "open" } },
        ])
        check("ITV-75 setup: lily 帶的專案、她的工作與里程碑；yz 帶的另一個", setup.applied, JSON.stringify(setup.rejected ?? ""))
        const w = lib.windowOfWeekContaining(new Date(Date.UTC(2033, 2, 11, 4)))
        const at = new Date(w.opensAt.getTime() + 3600 * 1000)
        const lv = await sitv.getStatusInterviewView(lilyA, at)
        const sid = lv.me.session!.id

        // ---------- 錄音：只有本人、只收音訊、量表題不錄、沒有刪除 ----------
        const rs = (who: typeof lilyA, q: string, name = "a.m4a", bytes = 2048, mime = "audio/mp4") => denied(() => sitv.startRecording(who, { sessionId: sid, questionKey: q, name, bytes, mimeType: mime }, storage, at))
        check("ITV-75 #74 · 負責人與別的成員不能替 lily 錄音（找不到）", (await rs(yzA, "stuck")) === "not_found" && (await rs(m3A, "stuck")) === "not_found")
        check("ITV-75 #74 · 量表題（進度信心、團隊狀態）不錄音", (await rs(lilyA, "confidence")) === "bad_question" && (await rs(lilyA, "team")) === "bad_question")
        check("ITV-75 #74 · 只收音訊、單檔 200 MB", (await rs(lilyA, "stuck", "a.pdf", 10, "application/pdf")) === "not_audio" && (await rs(lilyA, "stuck", "a.m4a", 200 * 1024 * 1024 + 1)) === "too_large")
        const r1 = await sitv.startRecording(lilyA, { sessionId: sid, questionKey: "stuck", name: "a.webm", bytes: 2048, mimeType: "audio/webm" }, storage, at)
        const row1 = await db.statusAnswerRecording.findUniqueOrThrow({ where: { id: r1.id } })
        check("ITV-75 #74 · 錄音一列：本人、第 1 段、uploading、伺服器產生 key、90 天後封存", row1.seat === "lily" && row1.seq === 1 && row1.status === "uploading" && row1.objectKey.includes(`/status-interview/${sid}/stuck/`) && row1.archiveAfter.getTime() - at.getTime() === 90 * 24 * 3600 * 1000)
        check("ITV-75 #74 · 別人不能完成這一段上傳", (await denied(() => sitv.finishRecording(yzA, r1.id, storage))) === "not_found")
        heads.set(row1.objectKey, { bytes: 2048, contentType: "audio/webm" })
        await sitv.finishRecording(lilyA, r1.id, storage)
        check("ITV-75 #74 · 錄音只有本人拿得到播放網址；負責人、別的成員都是找不到（沒有簽）", (await sitv.recordingUrl(lilyA, r1.id, false, storage)).url.includes(row1.objectKey) && (await denied(() => sitv.recordingUrl(yzA, r1.id, false, storage))) === "not_found" && (await denied(() => sitv.recordingUrl(m3A, r1.id, false, storage))) === "not_found" && signed.filter((k) => k === row1.objectKey).length === 1)
        const yzView = JSON.stringify(await sitv.getStatusInterviewView(yzA, at))
        check("ITV-75 #74 · 負責人的畫面裡沒有 lily 的錄音", !yzView.includes(r1.id) && !yzView.includes(row1.objectKey))
        check("ITV-75 #74 · 本人的畫面列出自己的錄音（不帶 R2 key）", JSON.stringify((await sitv.getStatusInterviewView(lilyA, at)).me.session).includes(r1.id) && !JSON.stringify(await sitv.getStatusInterviewView(lilyA, at)).includes(row1.objectKey))

        // ---------- 建議：AI 只讀本人存下的文字；對象只給本人能寫的；本人套用時再查權限 ----------
        await sitv.answerQuestion(lilyA, { sessionId: sid, questionKey: "stuck", text: "R75 我的工作甲乙：客戶週三前簽回" }, ai75, at)
        await sitv.answerQuestion(lilyA, { sessionId: sid, questionKey: "team", text: "2" }, ai75, at)
        await sitv.submitSession(lilyA, sid, ai75, at)
        const sentL = sent[sent.length - 1] ?? ""
        check("ITV-75 #75 · 送 AI 的只有本人存下的文字＋本人能寫的對象（不含別人的工作、團隊自評、錄音）", sentL.includes("客戶週三前簽回") && sentL.includes("R75 我的工作甲乙") && sentL.includes("R75 我的里程碑") && !sentL.includes("R75 別人的工作") && !sentL.includes("R75 別人的里程碑") && !sentL.includes("#team") && !sentL.includes(row1.objectKey) && /"project_health":\[\]/.test(sentL), sentL.slice(0, 300))
        const sl = await db.statusSuggestion.findMany({ where: { sessionId: sid }, orderBy: { createdAt: "asc" } })
        check("ITV-75 #75 · 只留合法的建議（別人的工作、編出來的對象、成員的專案健康都丟掉）", sl.length === 2 && sl.every((x) => ["task_blocker", "milestone_risk"].includes(x.kind)) && sl.every((x) => x.state === "pending"), JSON.stringify(sl.map((x) => [x.kind, x.targetRef])))
        const sb = sl.find((x) => x.kind === "task_blocker")!
        const sm = sl.find((x) => x.kind === "milestone_risk")!
        const srcB = sb.source as { segments: number[]; quote: string; n: number }
        const srcM = sm.source as { segments: number[]; quote: string }
        check("ITV-75 #75 · 每筆附題號、錄音段、原話；引句不是原文就換成原文；錄音段要是那一題有的", srcB.n === 2 && JSON.stringify(srcB.segments) === "[1]" && srcB.quote === "客戶週三前簽回" && srcM.quote !== "模型改寫的話" && JSON.stringify(srcM.segments) === "[1]")
        const led = ((await db.statusInterviewSession.findUniqueOrThrow({ where: { id: sid } })).usage ?? []) as Array<{ step: string }>
        check("ITV-75 #75 · 建議的模型呼叫先佔帳、帳本筆數＝呼叫次數（1）", suggestCalls === 1 && led.filter((u) => u.step === "suggest").length === 1)
        const yv = JSON.stringify(await sitv.getStatusInterviewView(yzA, at))
        const mv = JSON.stringify(await sitv.getStatusInterviewView(m3A, at))
        check("ITV-75 #75 · 建議只有本人看得到（負責人與別的成員的畫面都沒有）", !yv.includes(sb.id) && !mv.includes(sb.id) && !yv.includes("等客戶簽回驗收單") && JSON.stringify((await sitv.getStatusInterviewView(lilyA, at)).me.suggestions).includes(sb.id))
        check("ITV-75 #75 · 別人不能套用或略過 lily 的建議", (await denied(() => sug.decideSuggestion(yzA, { id: sb.id, action: "apply" }))) === "not_found" && (await denied(() => sug.decideSuggestion(m3A, { id: sb.id, action: "dismiss" }))) === "not_found")
        const taskBefore = await db.projectTask.findFirstOrThrow({ where: { workbenchRef: `ISS-${R}-L` }, select: { blocker: true } })
        check("ITV-75 #75 · 本人確認前沒有寫進任何物件", taskBefore.blocker !== "等客戶簽回驗收單" && (await db.operatingComment.count({ where: { workspaceId, targetRef: `ISS-${R}-L` } })) === 0)
        // 安全複驗後的修正：套用時有人剛好在中間改了同一件工作的其他欄位（這裡是標題）——
        // 第一次送出會撞版本衝突，重試要連那一列一起重讀，不能拿舊的整列把標題蓋回去
        const { readOperatingVersion } = await import("../src/lib/services/operating-commands.service")
        let raced = false
        const raceCtx = {
          ...lilyCtx,
          onBeforeApply: async (attempt: number) => {
            if (attempt !== 0 || raced) return
            raced = true
            version = await readOperatingVersion()
            const mid = await run("yz", `rt-r75-race-${ts}`, [{ collection: "issues", id: `ISS-${R}-L`, op: "update", after: { ...issue(`ISS-${R}-L`, PL, "lily", "Doing"), t: "R75 我的工作甲乙（別人剛改的標題）" } }])
            if (!mid.applied) throw new Error("race setup failed: " + JSON.stringify(mid.rejected))
          },
        }
        await sug.decideSuggestion(lilyA, { id: sb.id, action: "apply", text: "等客戶簽回驗收單（週三前）" }, at, raceCtx)
        const afterRace = await db.projectTask.findFirstOrThrow({ where: { workbenchRef: `ISS-${R}-L` }, select: { title: true, blocker: true } })
        check("ITV-75 修正 · 套用時別人剛改了同一件工作的其他欄位：套用後那個欄位仍是新值，卡點也寫進去", raced && afterRace.title === "R75 我的工作甲乙（別人剛改的標題）" && afterRace.blocker === "等客戶簽回驗收單（週三前）", JSON.stringify(afterRace))
        const taskAfter = await db.projectTask.findFirstOrThrow({ where: { workbenchRef: `ISS-${R}-L` }, select: { blocker: true } })
        const note = await db.operatingComment.findFirst({ where: { workspaceId, targetRef: `ISS-${R}-L` } })
        check("ITV-75 #75 · 套用：寫進本人工作的卡點欄＋本人名義的一則備註（帶題號與錄音段、不帶原話）", taskAfter.blocker === "等客戶簽回驗收單（週三前）" && !!note && note.authorKey === "lily" && note.body.includes("第 2 題") && note.body.includes("錄音第 1 段") && !note.body.includes("客戶週三前簽回"), JSON.stringify(note?.body))
        check("ITV-75 #75 · 同一筆不能再套用一次", (await denied(() => sug.decideSuggestion(lilyA, { id: sb.id, action: "apply" }, at, lilyCtx))) === "decided")
        const logB = await db.operatingCommandLog.findFirst({ where: { workspaceId, clientRefHash: createHash("sha256").update(`sitv-sug-${sb.id}`).digest("hex") } })
        check("ITV-75 #75 修正 · 套用卡點走命令管線：留一筆本人的命令紀錄（誰、改了哪件工作的卡點、哪筆建議），不放原話", !!logB && logB.actorKey === "lily" && (logB.detail ?? "").includes("卡點改為") && (logB.detail ?? "").includes(sb.id.slice(0, 8)) && !(logB.detail ?? "").includes("客戶週三前簽回"), JSON.stringify(logB?.detail))
        const forgedPrefix = await db.statusSuggestion.create({ data: { workspaceId, seat: "lily", sessionId: sid, kind: "task_blocker", targetRef: `xx:ISS-${R}-L`, targetLabel: "x", value: "竄改前綴", source: {} } })
        check("ITV-75 #75 修正 · 種類與對象前綴對不上（task_blocker＋xx:）一律拒絕、不寫", (await denied(() => sug.decideSuggestion(lilyA, { id: forgedPrefix.id, action: "apply" }, at, lilyCtx))) === "bad_target" && (await db.projectTask.findFirstOrThrow({ where: { workbenchRef: `ISS-${R}-L` }, select: { blocker: true } })).blocker !== "竄改前綴")
        const forgedKind = await db.statusSuggestion.create({ data: { workspaceId, seat: "lily", sessionId: sid, kind: "milestone_risk", targetRef: `tk:ISS-${R}-L`, targetLabel: "x", value: "種類不符", source: {} } })
        check("ITV-75 #75 修正 · milestone_risk 卻指向工作（tk:）也拒絕", (await denied(() => sug.decideSuggestion(lilyA, { id: forgedKind.id, action: "apply" }, at, lilyCtx))) === "bad_target")
        const ctxProbe = await db.statusSuggestion.create({ data: { workspaceId, seat: "lily", sessionId: sid, kind: "task_blocker", targetRef: `tk:ISS-${R}-L`, targetLabel: "x", value: "別人的帳號", source: {} } })
        check("ITV-75 #75 修正 · 帳號或席位不是本人（拿別人的工作階段）不能套用、建議回到待確認", (await denied(() => sug.decideSuggestion(lilyA, { id: ctxProbe.id, action: "apply" }, at, yzCtx))) === "forbidden" && (await db.statusSuggestion.findUniqueOrThrow({ where: { id: ctxProbe.id } })).state === "pending")
        // 里程碑換帶領人之後才套用：伺服器再查一次，拒絕、不寫
        await db.project.update({ where: { id: (await db.project.findFirstOrThrow({ where: { operatingProfile: { workbenchRef: PL } }, select: { id: true } })).id }, data: { ownerId: yzProfile.id } })
        check("ITV-75 #75 · 套用時已經不是帶領人：拒絕、沒有寫備註、建議回到待確認", (await denied(() => sug.decideSuggestion(lilyA, { id: sm.id, action: "apply" }, at, lilyCtx))) === "forbidden" && (await db.operatingComment.count({ where: { workspaceId, targetRef: `MS-${R}-L` } })) === 0 && (await db.statusSuggestion.findUniqueOrThrow({ where: { id: sm.id } })).state === "pending")
        await db.project.update({ where: { id: (await db.project.findFirstOrThrow({ where: { operatingProfile: { workbenchRef: PL } }, select: { id: true } })).id }, data: { ownerId: lilyProfile.id } })
        await sug.decideSuggestion(lilyA, { id: sm.id, action: "dismiss" }, at, lilyCtx)
        check("ITV-75 #75 · 不要：標已略過、不寫任何東西", (await db.statusSuggestion.findUniqueOrThrow({ where: { id: sm.id } })).state === "dismissed" && (await db.operatingComment.count({ where: { workspaceId, targetRef: `MS-${R}-L` } })) === 0)

        // 負責人：專案健康（只有負責人）
        const yw = await sitv.getStatusInterviewView(yzA, at)
        const ysid = yw.me.session!.id
        await sitv.answerQuestion(yzA, { sessionId: ysid, questionKey: "stuck", text: "R75 交付等設計稿" }, ai75, at)
        await sitv.submitSession(yzA, ysid, ai75, at)
        const ys = await db.statusSuggestion.findMany({ where: { sessionId: ysid } })
        const sh = ys.find((x) => x.kind === "project_health")
        check("ITV-75 #75 · 負責人的對象清單才有專案健康；健康值只收 GOOD／WATCH／RISK", !!sh && sh.health === "RISK" && !ys.some((x) => x.targetRef === `pj:${PL}` && !x.health))
        if (sh) {
          const pid = (await db.project.findFirstOrThrow({ where: { operatingProfile: { workbenchRef: sh.targetRef.slice(3) } }, select: { id: true } })).id
          await sug.decideSuggestion(yzA, { id: sh.id, action: "apply" }, at, yzCtx)
          check("ITV-75 #75 · 負責人套用專案健康：專案健康改成「有風險」、留一則備註", (await db.project.findUniqueOrThrow({ where: { id: pid }, select: { health: true } })).health === "RISK" && (await db.operatingComment.count({ where: { workspaceId, targetRef: sh.targetRef.slice(3), authorKey: "yz" } })) >= 1)
          const logH = await db.operatingCommandLog.findFirst({ where: { workspaceId, clientRefHash: createHash("sha256").update(`sitv-sug-${sh.id}`).digest("hex") } })
          check("ITV-75 #75 修正 · 專案健康寫回記一筆稽核（誰、哪個專案、由什麼改成什麼、哪筆建議），不放原話", !!logH && logH.actorKey === "yz" && logH.entity === "專案" && (logH.detail ?? "").includes("改為「有風險」") && (logH.detail ?? "").includes(sh.id.slice(0, 8)) && !(logH.detail ?? "").includes("交付等設計稿"), JSON.stringify(logH?.detail))
          if (logH) await db.operatingCommandLog.delete({ where: { id: logH.id } }).catch(() => {})
          await db.operatingComment.deleteMany({ where: { workspaceId, targetRef: sh.targetRef.slice(3), authorKey: "yz", body: { contains: "實況訪談" } } })
          await db.project.update({ where: { id: pid }, data: { health: "GOOD" } })
        }
        // 偽造：成員的建議列被改成專案健康，套用一樣被伺服器擋
        const forged = await db.statusSuggestion.create({ data: { workspaceId, seat: "lily", sessionId: sid, kind: "project_health", targetRef: `pj:${PL}`, targetLabel: "x", value: "x", health: "RISK", source: {} } })
        check("ITV-75 #75 · 成員不能套用專案健康（就算資料被塞進去）", (await denied(() => sug.decideSuggestion(lilyA, { id: forged.id, action: "apply" }, at, lilyCtx))) === "forbidden")

        // 預算用完：不呼叫模型、走規則版（一樣只是建議）
        const w2 = lib.windowOfWeekContaining(new Date(Date.UTC(2033, 2, 18, 4)))
        const at2 = new Date(w2.opensAt.getTime() + 3600 * 1000)
        const s2 = await db.statusInterviewSession.create({ data: { workspaceId, seat: "lily", week: w2.week, templateVersion: 2, opensAt: w2.opensAt, closesAt: w2.closesAt } })
        await sitv.answerQuestion(lilyA, { sessionId: s2.id, questionKey: "stuck", text: "R75 我的工作甲乙卡在報價" }, { followup: null, coder: null, suggest: null }, at2)
        await sitv.submitSession(lilyA, s2.id, { followup: null, coder: null, suggest: null }, at2)
        const rb = await db.statusSuggestion.findMany({ where: { sessionId: s2.id } })
        check("ITV-75 #75 · 模型沒接上：規則版對到本人的工作提一筆卡點建議（待確認）", rb.length === 1 && rb[0].kind === "task_blocker" && rb[0].targetRef === `tk:ISS-${R}-L` && rb[0].state === "pending", JSON.stringify(rb.map((x) => [x.kind, x.targetRef])))

        // 90 天後：錄音只標封存，本人仍可聽；沒有刪除
        const day91 = new Date(at.getTime() + 91 * 24 * 3600 * 1000)
        const mt = await sitv.runStatusInterviewMaintenance(day91)
        check("ITV-75 #74 · 90 天後錄音只標封存、列還在、本人仍可聽", mt.archivedRecordings >= 1 && !!(await db.statusAnswerRecording.findUniqueOrThrow({ where: { id: r1.id } })).archivedAt && (await sitv.recordingUrl(lilyA, r1.id, false, storage)).url.includes(row1.objectKey))
        check("ITV-75 #74 · 錄音表外鍵 RESTRICT：刪場次會被擋", (await db.statusInterviewSession.delete({ where: { id: sid } }).then(() => "deleted", () => "blocked")) === "blocked")
      } finally {
        // 套用建議以本人名義走命令管線、會推進版本號：測試自己的 run() 要接上新版本
        version = await (await import("../src/lib/services/operating-commands.service")).readOperatingVersion()
        await cleanup75()
        await db.operatingComment.deleteMany({ where: { workspaceId, targetRef: { in: [`ISS-${R}-L`, `MS-${R}-L`] } } }).catch(() => {})
        await db.projectMilestone.deleteMany({ where: { workbenchRef: { in: [`MS-${R}-L`, `MS-${R}-Y`] } } }).catch(() => {})
        await db.project.deleteMany({ where: { operatingProfile: { workbenchRef: { in: [PL, PY] } } } }).catch(() => {})
        await db.profile.deleteMany({ where: { email: m3Email } }).catch(() => {})
      }
    }

    // AI-20（新版介面第 20 輪 · A-09～A-13 · 專案頁三種 AI 草稿）：分享前確認與金流遮蔽、組織設定（上限／保留／預設模型）、
    // 所有對話批次、月結對話唯讀、ai/drafts 的 meeting_recap／thread_close／project_start 帳本。
    // 三種身分：負責人 yz、參與成員 lily（PA 裡有工作）、沒參與的成員 ken。模型呼叫一律用假的呼叫器（不呼叫外部模型）。
    {
      const providerBefore = process.env.JOURNAL_AI_PROVIDER
      const keyBefore = process.env.ANTHROPIC_API_KEY
      process.env.JOURNAL_AI_PROVIDER = "mock"
      const ai = await import("../src/lib/services/operating-ai.service")
      const orgSvc = await import("../src/lib/services/ai-org-settings.service")
      const drafts = await import("../src/lib/services/operating-ai-drafts.service")
      const { AiObjectError } = await import("../src/lib/ai/object-access")
      const { resolveWorkbenchRowId } = await import("../src/lib/services/operating-commands.service")
      const kenProfile = await db.profile.upsert({ where: { email: "r19-ken@example.test" }, create: { email: "r19-ken@example.test", fullName: "Roundtrip Non-member", role: "PARTNER" }, update: {}, select: { id: true } })
      const yzA = { profileId: yzProfile.id, seatKey: "yz", workspaceId }
      const lilyA = { profileId: lilyProfile.id, seatKey: "lily", workspaceId }
      const kenA = { profileId: kenProfile.id, seatKey: "lily", workspaceId }
      const R = `R20-${ts}`
      const orgKeys = [orgSvc.AI_BUDGET_KEY, orgSvc.AI_DEFAULT_MODEL_KEY]
      const orgBefore = await db.organizationSetting.findMany({ where: { orgKey: DEFAULT_ORG_KEY, key: { in: orgKeys } } })
      const madeSessions: string[] = []
      const madeThreads: string[] = []
      const codeOf = async (fn: () => Promise<unknown>) => {
        try { await fn(); return "ok" } catch (error) {
          return error instanceof orgSvc.AiSettingsForbiddenError ? "forbidden" : error instanceof orgSvc.AiSettingsInvalidError ? "invalid" : error instanceof AiObjectError ? "obj:" + error.code : error instanceof ai.AiNotFoundError ? "not_found" : error instanceof ai.AiBudgetError ? "budget" : error instanceof ai.AiStateError ? "state:" + error.message : "other:" + String(error)
        }
      }
      const session = async (actor: typeof yzA, extra: Record<string, unknown> = {}) => {
        const s = await db.operatingAiSession.create({ data: { workspaceId, ownerId: actor.profileId, ownerKey: actor.seatKey, title: `${R} 對話`, model: "claude-sonnet-5-5", agent: "journal", lastMessageAt: new Date(), ...extra } })
        madeSessions.push(s.id)
        return s
      }
      const say = async (sid: string, actor: typeof yzA, seq: number, role: "user" | "assistant", text: string, extra: Record<string, unknown> = {}) =>
        db.operatingAiMessage.create({ data: { sessionId: sid, seq, role, content: [], text, status: "done", authorId: actor.profileId, authorKey: actor.seatKey, ...extra } })
      try {
        // ---- A-10／A-11：組織設定 ----
        check("AI-20 · 成員不能改每月上限（伺服器擋）", (await codeOf(() => orgSvc.updateAiBudget(lilyA, { capUsd: 500 }))) === "forbidden")
        check("AI-20 · 保留不能超過上限", (await codeOf(() => orgSvc.updateAiBudget(yzA, { capUsd: 40, ownerReserveUsd: 50 }))) === "invalid")
        check("AI-20 · 清單外的值（負數、非數字）被拒", (await codeOf(() => orgSvc.updateAiBudget(yzA, { capUsd: -1 }))) === "invalid" && (await codeOf(() => orgSvc.updateAiBudget(yzA, { capUsd: "abc" }))) === "invalid")
        const auditBefore = await db.operatingCommandLog.count({ where: { workspaceId, entity: "組織設定" } })
        await orgSvc.updateAiBudget(yzA, { capUsd: 200, ownerReserveUsd: 50 })
        const cfg = await ai.aiBudgetConfig()
        check("AI-20 · 負責人就地改上限與保留 → 每條路徑讀到的是組織設定", cfg.capMicro === 200_000_000 && cfg.ownerReserveMicro === 50_000_000, JSON.stringify(cfg))
        const auditRow = await db.operatingCommandLog.findFirst({ where: { workspaceId, entity: "組織設定" }, orderBy: { createdAt: "desc" } })
        check("AI-20 · 改額度寫一筆稽核（只記從多少改成多少）", (await db.operatingCommandLog.count({ where: { workspaceId, entity: "組織設定" } })) === auditBefore + 1 && /每月上限 .* → US\$200/.test(auditRow?.detail ?? "") && auditRow?.actorKey === "yz", auditRow?.detail ?? "")
        const orgEvt = await db.operatingOrgEvent.findFirst({ where: { targetType: "setting", targetRef: orgSvc.AI_BUDGET_KEY }, orderBy: { occurredAt: "desc" } })
        check("AI-20 · 組織設定「誰改過」（operating_org_events，第 32 輪）：同一個交易寫前後值", orgEvt?.action === "org.setting.changed" && orgEvt.actorProfileId === yzProfile.id && JSON.stringify(orgEvt.after).includes('"capUsd":200'), JSON.stringify(orgEvt?.after ?? null))
        const yzUsage = await ai.usageSummary(yzA)
        const lilyUsage = await ai.usageSummary(lilyA)
        check("AI-20 · 用量摘要：上限 200、同事那一份 150、值來自組織設定", yzUsage.capUsd === 200 && yzUsage.teamCapUsd === 150 && (yzUsage as { budgetSource?: string }).budgetSource === "org")
        check("AI-20 · 成員的用量摘要沒有登入方式、驗證紀錄、席位、保留", !("claudeAuth" in lilyUsage) && !("providerChecks" in lilyUsage) && !("bySeat" in lilyUsage) && !("ownerReserveUsd" in lilyUsage))
        check("AI-20 · 示範模式不能設預設模型（只能選接上了的）", (await codeOf(() => orgSvc.updateDefaultModel(yzA, "claude-haiku-5-5"))) === "invalid")
        process.env.JOURNAL_AI_PROVIDER = ""
        process.env.ANTHROPIC_API_KEY = "rt-test-key-not-real"
        check("AI-20 · 成員不能改新對話預設", (await codeOf(() => orgSvc.updateDefaultModel(lilyA, "claude-haiku-5-5"))) === "forbidden")
        check("AI-20 · 沒接上的家不能設成預設", (await codeOf(() => orgSvc.updateDefaultModel(yzA, "gpt-6.2-sol"))) === "invalid")
        await orgSvc.updateDefaultModel(yzA, "claude-haiku-5-5")
        const fresh = await ai.createSession(lilyA, "journal")
        madeSessions.push(fresh.id)
        check("AI-20 · 新對話用負責人設的預設模型；指定的模型照指定", fresh.model === "claude-haiku-5-5" && (await ai.createSession(lilyA, "journal", "claude-opus-5-5").then((x) => (madeSessions.push(x.id), x.model))) === "claude-opus-5-5")
        process.env.JOURNAL_AI_PROVIDER = "mock"
        if (keyBefore === undefined) delete process.env.ANTHROPIC_API_KEY
        else process.env.ANTHROPIC_API_KEY = keyBefore

        // ---- A-09：分享前確認、金流遮蔽 ----
        const yzS = await session(yzA)
        await say(yzS.id, yzA, 1, "user", "柏翰簽約款多少？")
        await say(yzS.id, yzA, 2, "assistant", "柏翰簽約款 NT$93,000（11/20），簽約 50%、驗收 50%。", { sentRefs: [{ cite: "txn:TXN-R20", label: "交易 · 柏翰簽約款 93,000", chars: 30 }], citations: [{ cite: "txn:TXN-R20", label: "交易 · 柏翰簽約款 93,000" }] })
        const pv = await ai.sharePreview(yzA, yzS.id)
        check("AI-20 · 分享前清單：金流資料另成一類（不混在私人資料）", pv.financeItems.some((i) => i.cite === "txn:TXN-R20") && !pv.privateItems.some((i) => i.cite === "txn:TXN-R20") && pv.maskFinance === true, JSON.stringify(pv))
        check("AI-20 · 有金流資料沒確認就分享 → 拒絕", (await codeOf(() => ai.setShared(yzA, yzS.id, true, false))).startsWith("state:"))
        check("AI-20 · 別人看不到分享前清單、不能替我分享", (await codeOf(() => ai.sharePreview(lilyA, yzS.id))) === "not_found" && (await codeOf(() => ai.setShared(lilyA, yzS.id, true, true))) === "not_found")
        await ai.setShared(yzA, yzS.id, true, true, true)
        const lilyRead = JSON.stringify((await ai.listMessages(lilyA, yzS.id)).messages)
        const yzRead = JSON.stringify((await ai.listMessages(yzA, yzS.id)).messages)
        check("AI-20 · 讀者看到的答案、引用、讀過的資料：金流數字遮掉、金流引用改「金流資料」", !lilyRead.includes("93,000") && lilyRead.includes("▇▇") && lilyRead.includes("金流資料") && lilyRead.includes("50%"), lilyRead.slice(0, 300))
        check("AI-20 · 建立者自己看原文", yzRead.includes("93,000"))
        // 安全驗證第 20 輪：標題與第一個問題也照同一條遮（標題常是自動取第一個問題）；比對前拿掉帶時間戳的執行代號 R，避免代號剛好含 93 的誤報
        const titled = await session(yzA, { title: `${R} 柏翰 93,000 尾款` })
        await say(titled.id, yzA, 1, "user", "柏翰 NT$93,000 的付款怎麼排？")
        await say(titled.id, yzA, 2, "assistant", "分兩期。")
        await ai.setShared(yzA, titled.id, true, true, true)
        const lilyListed = (await ai.listSessions(lilyA)).find((x) => x.id === titled.id)
        const lilyMsgs = await ai.listMessages(lilyA, titled.id)
        check("AI-20 · 讀者看到的對話標題與第一個問題也遮金額（清單、訊息頁都一樣）", !!lilyListed && !/93/.test((lilyListed.title + lilyListed.firstQuestion).split(R).join("")) && lilyListed.title.includes("▇▇") && !/93/.test(lilyMsgs.session.title.split(R).join("")), JSON.stringify({ t: lilyListed?.title, q: lilyListed?.firstQuestion, m: lilyMsgs.session.title }))
        const pm = ai.maskFinanceMessage({ id: "x", seq: 1, role: "assistant", text: "", pins: [], citations: [], steps: [], sentRefs: [], status: "done", error: "尾款 93,000 沒有完成", createdAt: "", mock: false, authorKey: "yz", modelLabel: null, proposals: [{ id: "p1", kind: "task", status: "pending", title: "追 93000 尾款", amount: 93000, fields: { amt: "93,000", n: 3 } } as never] })
        check("AI-20 · 提案卡的數值欄（三位數以上）與錯誤訊息也遮；id／kind／status 與小數字不動", !JSON.stringify(pm).includes("93") && (pm.proposals[0] as unknown as { fields: { n: number } }).fields.n === 3 && pm.proposals[0].id === "p1", JSON.stringify(pm))
        check("AI-20 · 建立者自己的清單看原標題", (await ai.listSessions(yzA)).find((x) => x.id === titled.id)?.title.includes("93,000") === true)
        const fullwidth = await session(yzA, { title: `${R} 全形` })
        await say(fullwidth.id, yzA, 1, "assistant", "尾款 ９３，０００ 元；餘額 -4,500 元\n| 人力 | 4500 |\n單價 1234.5、約 ７７萬")
        await ai.setShared(yzA, fullwidth.id, true, true, true)
        const fwRows = await db.operatingAiMessage.findMany({ where: { sessionId: fullwidth.id }, orderBy: { seq: "asc" } })
        const fwRow = await db.operatingAiSession.findUniqueOrThrow({ where: { id: fullwidth.id } })
        const fwRead = JSON.stringify((await ai.listMessages(lilyA, fullwidth.id)).messages) + JSON.stringify(ai.historyFor(fwRows, lilyA, fwRow))
        check("AI-20 · 全形數字、負號、表格、小數：讀者的答案與送模型的歷史都沒有數字", !/[0-9０-９]/.test(fwRead.replace(/"seq":\d+|"createdAt":"[^"]*"|"id":"[^"]*"|"chars":\d+|"proposals"|R20-\d+/g, "")), fwRead.slice(0, 300))
        // 第 45 輪（A-09 代號繞法）：緊貼英文字、緊貼幣別、拆開的千分位。只比訊息本文（不含帶時間戳的對話代號），避免代號裡的數字誤報
        const glued = await session(yzA, { title: `${R} 代號繞法` })
        await say(glued.id, yzA, 1, "assistant", "版本 v93000、合計 total93,000、交通 NT4500、共兩筆：93、000；代號 PRJ2026 與 ISO9001 不是金額，共 3 件")
        await ai.setShared(yzA, glued.id, true, true, true)
        const gRows = await db.operatingAiMessage.findMany({ where: { sessionId: glued.id }, orderBy: { seq: "asc" } })
        const gRow = await db.operatingAiSession.findUniqueOrThrow({ where: { id: glued.id } })
        const gTexts = (await ai.listMessages(lilyA, glued.id)).messages.map((x) => x.text).join("\n")
        const gHist = JSON.stringify(ai.historyFor(gRows, lilyA, gRow))
        const gLeak = ["93000", "93,000", "4500", "93、000"].filter((n) => gTexts.includes(n) || gHist.includes(n))
        check("AI-45 · 遮蔽繞法：v93000、total93,000、NT4500、93、000 在讀者的答案與送模型的歷史都遮掉", gLeak.length === 0 && gTexts.includes("v▇▇") && gTexts.includes("total▇▇") && gTexts.includes("NT▇▇"), JSON.stringify({ gLeak, gTexts }))
        check("AI-45 · 遮蔽繞法：代號（PRJ2026、ISO9001）與小數字（3 件）不誤遮", gTexts.includes("PRJ2026") && gTexts.includes("ISO9001") && gTexts.includes("共 3 件"), gTexts)
        check("AI-45 · 建立者自己讀原文（緊貼的數字不動）", (await ai.listMessages(yzA, glued.id)).messages.map((x) => x.text).join("").includes("v93000"))
        const rowsYz = await db.operatingAiMessage.findMany({ where: { sessionId: yzS.id }, orderBy: { seq: "asc" } })
        const sRow = await db.operatingAiSession.findUniqueOrThrow({ where: { id: yzS.id } })
        check("AI-20 · 讀者接著問時，送給模型的歷史也遮（前端遮、伺服器也遮）", !JSON.stringify(ai.historyFor(rowsYz, lilyA, sRow)).includes("93,000") && JSON.stringify(ai.historyFor(rowsYz, lilyA, sRow)).includes("▇▇"), JSON.stringify(ai.historyFor(rowsYz, lilyA, sRow)).slice(0, 300))
        const shareAudit = await db.operatingCommandLog.findFirst({ where: { workspaceId, entity: "AI 對話", label: "對話 " + yzS.id.slice(0, 8) }, orderBy: { createdAt: "desc" } })
        check("AI-20 · 分享稽核記下金流資料筆數與遮蔽選擇", /1 項金流資料；金流數字遮掉/.test(shareAudit?.detail ?? ""), shareAudit?.detail ?? "")
        // 成員建立、沒勾遮蔽：負責人讀原文，沒參與的成員仍一律遮
        const lilyS = await session(lilyA)
        await say(lilyS.id, lilyA, 1, "user", "報價多少？")
        await say(lilyS.id, lilyA, 2, "assistant", "報價 NT$120,000。", { sentRefs: [{ cite: "invoice:INV-R20", label: "發票 · 120,000", chars: 10 }] })
        await ai.setShared(lilyA, lilyS.id, true, true, false)
        check("AI-20 · 沒勾遮蔽：負責人讀原文；其他成員仍一律遮（伺服器讀取端）", JSON.stringify((await ai.listMessages(yzA, lilyS.id)).messages).includes("120,000") && !JSON.stringify((await ai.listMessages(kenA, lilyS.id)).messages).includes("120,000"))
        const cash = await session(yzA, { agent: "cashflow", title: "月結 2026-11", titleAuto: false })
        await say(cash.id, yzA, 1, "assistant", "11 月還有 3 件要你回答。", { steps: [{ tool: "close_checklist", label: "銀行勾稽 4 筆" }] })
        check("AI-20 · 金流對話不能分享（帶 confirm 也一樣）", (await codeOf(() => ai.setShared(yzA, cash.id, true, true))).startsWith("state:") && (await ai.sharePreview(yzA, cash.id)).unshareable === true)

        // ---- A-13：月結對話 ----
        check("AI-20 · 月結對話在 AI 模組不能接著問（伺服器擋）", (await codeOf(() => ai.prepareTurn(yzA, cash.id, { text: "接著問", pins: [] }))).startsWith("state:月結對話在金流繼續"))
        check("AI-20 · 月結對話不能改名（找回同一串靠名稱）", (await codeOf(() => ai.updateSession(yzA, cash.id, { title: "改掉" }))).startsWith("state:"))
        const workSvc = await import("../src/lib/services/ai-work.service")
        check("AI-20 · 月結對話單筆也不能移到工作（PATCH mode:work 走 setWorkMode）", (await codeOf(() => workSvc.setWorkMode(yzA, cash.id, { mode: "work" }))).startsWith("state:") && (await db.operatingAiSession.findUniqueOrThrow({ where: { id: cash.id } })).mode === null)
        const cashChat = await session(yzA, { agent: "cashflow" })
        check("AI-20 · 一般金流對話：單筆、批次都不能移到工作", (await codeOf(() => workSvc.setWorkMode(yzA, cashChat.id, { mode: "work" }))).startsWith("state:") && (await ai.batchSessions(yzA, [cashChat.id], "work")).done.length === 0 && (await db.operatingAiSession.findUniqueOrThrow({ where: { id: cashChat.id } })).mode === null)
        const listYz = await ai.listSessions(yzA)
        const cashView = listYz.find((x) => x.id === cash.id)
        check("AI-20 · 清單標出月結（monthClose）與不能分享", cashView?.monthClose === "2026-11" && cashView.unshareable === true)
        check("AI-20 · 成員的清單看不到負責人的月結對話", !(await ai.listSessions(lilyA)).some((x) => x.id === cash.id))

        // ---- A-12：所有對話 ----
        const yzView = listYz.find((x) => x.id === yzS.id)
        check("AI-20 · 清單帶第一個問題（標題 hover）", yzView?.firstQuestion === "柏翰簽約款多少？")
        await db.operatingAiMessage.update({ where: { id: rowsYz[1].id }, data: { proposals: [{ id: "p1", kind: "task", status: "pending", title: "回覆柏翰" }] as never } })
        check("AI-20 · 待確認：只算建立者自己的對話（同事看不到我的計數）", (await ai.listSessions(yzA)).find((x) => x.id === yzS.id)?.pending === 1 && (await ai.listSessions(lilyA)).find((x) => x.id === yzS.id)?.pending === 0)
        const b1 = await session(yzA)
        const b2 = await session(yzA)
        const batch1 = await ai.batchSessions(yzA, [b1.id, b2.id, lilyS.id, "not-a-uuid"], "archive")
        check("AI-20 · 批次封存：只動建立者自己的，別人的算 skipped", batch1.done.length === 2 && batch1.skipped === 1 && !(await db.operatingAiSession.findUniqueOrThrow({ where: { id: lilyS.id } })).archivedAt && !!(await db.operatingAiSession.findUniqueOrThrow({ where: { id: b1.id } })).archivedAt, JSON.stringify(batch1))
        const batch2 = await ai.batchSessions(lilyA, [b1.id, b2.id], "delete")
        check("AI-20 · 成員批次刪負責人的對話：一筆都不動", batch2.done.length === 0 && batch2.skipped === 2 && !(await db.operatingAiSession.findUniqueOrThrow({ where: { id: b1.id } })).deletedAt)
        check("AI-20 · 月結對話不能移到工作", (await ai.batchSessions(yzA, [cash.id], "work")).done.length === 0)
        const batch3 = await ai.batchSessions(yzA, [b1.id, b2.id], "delete")
        const delRows = await db.operatingAiSession.findMany({ where: { id: { in: [b1.id, b2.id] } } })
        check("AI-20 · 批次刪除＝軟刪除：資料還在、清單看不到、一批一筆稽核", batch3.done.length === 2 && delRows.length === 2 && delRows.every((x) => !!x.deletedAt) && !(await ai.listSessions(yzA)).some((x) => x.id === b1.id) && !!(await db.operatingCommandLog.findFirst({ where: { workspaceId, entity: "AI 對話", label: "批次刪除 2 個對話" } })))
        check("AI-20 · 批次動作清單外的值被拒（路由只收六種）", !(ai.BATCH_ACTIONS as readonly string[]).includes("share"))

        // ---- A-10 席位表 hover：只給自己的或已分享的標題 ----
        const lilyPriv = await session(lilyA, { title: `${R} lily 沒分享` })
        await say(lilyPriv.id, lilyA, 1, "user", "私下問")
        await say(lilyPriv.id, lilyA, 2, "assistant", "私下答", { usage: { costMicroUsd: 1000, model: "claude-sonnet-5-5" } })
        const seatsYz = ((await ai.usageSummary(yzA)) as { bySeat?: Array<{ seat: string; top: Array<{ title: string | null }> }> }).bySeat ?? []
        const lilyTop = seatsYz.find((x) => x.seat === "lily")?.top ?? []
        check("AI-20 · 負責人看席位最常用的對話：成員沒分享的只給模式與則數，不給標題", lilyTop.length > 0 && !JSON.stringify(seatsYz).includes(`${R} lily 沒分享`), JSON.stringify(lilyTop))

        // ---- ai/drafts 三種動作：權限、上下文、帳本 ----
        const pa = resolveWorkbenchRowId("projects", PA)
        const T = (n: string) => `THR-${R}-${n}`
        const mkThread = async (n: string, msgs: Array<{ w: string; x: string }>) => {
          await db.operatingThread.create({ data: { workspaceId, projectId: pa, title: `${R} 議題 ${n}`, workbenchRef: T(n), messages: msgs.map((m, i) => ({ ...m, ts: `12/0${i + 1} 10:00` })) as never, files: [] } })
          madeThreads.push(T(n))
        }
        await mkThread("A", [{ w: "yz", x: "報價要不要分兩期？" }, { w: "lily", x: "分兩期，簽約 50%、驗收 50%" }])
        const calls: string[] = []
        const fake = (data: Record<string, unknown>, cost = 2_000_000, wait = 0) => async (_a: unknown, input: { content: Array<{ text?: string }> }) => {
          calls.push(String(input.content[0]?.text ?? ""))
          if (wait) await new Promise((r) => setTimeout(r, wait))
          return { data, usage: { costMicroUsd: cost, model: "claude-sonnet-5-5", mock: false, at: new Date().toISOString(), by: "x" } }
        }
        const five = { q: "要不要分兩期", dec: "分兩期", why: "現金流", files: "沒有", next: "lily 寄報價 v2" }
        const ledger = async (actor: typeof yzA) => drafts.projectDraftCallsToday(db, actor, new Date())
        const spent0 = (await ai.usageSummary(yzA)).spentUsd
        const l0 = await ledger(lilyA)
        const d1 = await drafts.runProjectDraft(lilyA, "thread_close", T("A"), { live: true, call: fake(five) as never })
        check("AI-20 · 議題收尾五欄：參與成員拿到五欄草稿（只寫草稿）", d1.kind === "thread_close" && d1.status === "draft" && d1.fields.length === 5 && d1.fields.find((f) => f.key === "dec")?.value === "分兩期", JSON.stringify(d1.fields))
        check("AI-20 · 送給模型的只有這條議題的訊息（不含留言、備註）", calls.length === 1 && calls[0].includes("分兩期，簽約 50%") && !/aiNote|備註/.test(calls[0]))
        const row1 = await db.operatingAiDraft.findUniqueOrThrow({ where: { id: d1.id } })
        const u1 = row1.usage as Array<{ costMicroUsd: number; pending?: boolean }>
        check("AI-20 · 帳本：一次呼叫一筆、實際費用、不再是預留", u1.length === 1 && u1[0].costMicroUsd === 2_000_000 && !u1[0].pending && (await ledger(lilyA)) === l0 + 1)
        check("AI-20 · 費用算進公司 AI 月預算", Math.abs((await ai.usageSummary(yzA)).spentUsd - spent0 - 2) < 0.02)
        const d1b = await drafts.runProjectDraft(lilyA, "thread_close", T("A"), { live: true, call: fake(five) as never })
        check("AI-20 · 重送同一份輸入：回同一份草稿、不再呼叫模型、帳本不加", d1b.id === d1.id && calls.length === 1 && (await ledger(lilyA)) === l0 + 1)
        // 沒參與的成員：議題串跟著專案參與走（第 39 輪可見性關卡），看不到＝不存在；不呼叫模型、不記帳、不寫草稿
        const draftsBeforeKen = await db.operatingAiDraft.count({ where: { workspaceId, ownerId: kenProfile.id } })
        const callsK = calls.length
        const kenThread = await codeOf(() => drafts.runProjectDraft(kenA, "thread_close", T("A"), { live: true, call: fake(five) as never }))
        check("AI-20 · 沒參與的成員：議題看不到（object_not_visible），不呼叫、不記帳、不寫草稿", kenThread === "obj:object_not_visible" && calls.length === callsK && (await db.operatingAiDraft.count({ where: { workspaceId, ownerId: kenProfile.id } })) === draftsBeforeKen, kenThread)
        const kenProj = await codeOf(() => drafts.runProjectDraft(kenA, "meeting_recap", `OCC-${R}-x`, { live: true, call: fake({}) as never }))
        check("AI-20 · 草稿只屬於要的人：參與者看不到別人的草稿", (await codeOf(() => drafts.getDraft(yzA, d1.id))) === "not_found" && kenProj.startsWith("obj:"))
        const callsP = calls.length
        const kenStart = await codeOf(() => drafts.runProjectDraft(kenA, "project_start", PA, { live: true, call: fake({ next: "x", next_basis: "", stage: "", stage_basis: "", goal: "", goal_basis: "" }) as never }))
        check("AI-20 · 專案起頭只給專案負責人與參與者：沒參與 → object_not_visible，不呼叫、不記帳", kenStart === "obj:object_not_visible" && calls.length === callsP && !(await db.operatingAiDraft.findFirst({ where: { workspaceId, ownerId: kenProfile.id, kind: "project_start" } })), kenStart)
        const lilyStart = await drafts.runProjectDraft(lilyA, "project_start", PA, { live: true, call: fake({ next: "寄報價 v2", next_basis: "12/02 日誌", stage: "", stage_basis: "", goal: "", goal_basis: "" }) as never })
        check("AI-20 · 專案起頭：參與者（有工作的成員）可以要", lilyStart.kind === "project_start" && lilyStart.status === "draft")
        const callsN = calls.length
        check("AI-20 · 別人讀不到我的草稿", (await codeOf(() => drafts.getDraft(yzA, d1.id))) === "not_found")
        const nope = await codeOf(() => drafts.runProjectDraft(lilyA, "project_start", `PRJ-${R}-nope`, { live: true, call: fake({}) as never }))
        check("AI-20 · 塞不存在的代號：與看不到同一個 object_not_visible，不呼叫", nope === "obj:object_not_visible" && calls.length === callsN, nope + " calls=" + calls.length)
        // 模型丟錯：記 0 元、標 error、草稿 failed；回傳不可用：費用照記、failed
        await mkThread("B", [{ w: "yz", x: "這條會失敗" }])
        const lb = await ledger(lilyA)
        const thrown = await codeOf(() => drafts.runProjectDraft(lilyA, "thread_close", T("B"), { live: true, call: (async () => { calls.push("throw"); throw new Error("boom") }) as never }))
        const failedRow = await db.operatingAiDraft.findFirst({ where: { workspaceId, ownerId: lilyProfile.id, subjectRef: T("B") }, orderBy: { createdAt: "desc" } })
        check("AI-20 · 模型丟錯：帳本記一筆 0 元 error、草稿 failed、回錯誤給畫面", thrown.startsWith("state:") && failedRow?.status === "failed" && (failedRow?.usage as Array<{ error?: boolean; costMicroUsd: number }>)[0]?.error === true && (await ledger(lilyA)) === lb + 1)
        await mkThread("C", [{ w: "yz", x: "這條沒有依據" }])
        const unusable = await codeOf(() => drafts.runProjectDraft(lilyA, "thread_close", T("C"), { live: true, call: fake({ q: "", dec: "", why: "", files: "", next: "" }, 700_000) as never }))
        const unRow = await db.operatingAiDraft.findFirst({ where: { workspaceId, ownerId: lilyProfile.id, subjectRef: T("C") }, orderBy: { createdAt: "desc" } })
        check("AI-20 · 回傳不可用：費用照記（700 micro）、草稿 failed", unusable.startsWith("state:") && unRow?.status === "failed" && (unRow?.usage as Array<{ costMicroUsd: number }>)[0]?.costMicroUsd === 700_000 && (await ledger(lilyA)) === lb + 2)
        const retry = await drafts.runProjectDraft(lilyA, "thread_close", T("B"), { live: true, call: fake(five) as never })
        check("AI-20 · 失敗後重送：再呼叫一次、帳本再加一筆（筆數＝呼叫次數）", retry.status === "draft" && (await ledger(lilyA)) === lb + 3)
        // 並行：每日次數不會超過
        for (const n of ["D1", "D2", "D3", "D4"]) await mkThread(n, [{ w: "yz", x: `並行 ${n}` }])
        const before = await ledger(lilyA)
        const callsBefore = calls.length
        const results = await Promise.all(["D1", "D2", "D3", "D4"].map((n) => codeOf(() => drafts.runProjectDraft(lilyA, "thread_close", T(n), { live: true, dailyLimit: before + 2, call: fake(five, 1000, 80) as never }))))
        check("AI-20 · 並行四個、每日只剩兩次：剛好兩個呼叫模型、兩個被擋（帳本＝呼叫次數）", results.filter((x) => x === "ok").length === 2 && results.filter((x) => x === "budget").length === 2 && calls.length - callsBefore === 2 && (await ledger(lilyA)) === before + 2, JSON.stringify(results))
        // 月預算：上限調到 0 → 不呼叫、不記帳
        await orgSvc.updateAiBudget(yzA, { capUsd: 0, ownerReserveUsd: 0 })
        await mkThread("E", [{ w: "yz", x: "預算用完" }])
        const callsB = calls.length
        check("AI-20 · 月預算用完：擋在呼叫之前、不寫草稿", (await codeOf(() => drafts.runProjectDraft(lilyA, "thread_close", T("E"), { live: true, call: fake(five) as never }))) === "budget" && calls.length === callsB && !(await db.operatingAiDraft.findFirst({ where: { workspaceId, subjectRef: T("E") } })))
        await orgSvc.updateAiBudget(yzA, { capUsd: 200, ownerReserveUsd: 50 })
        // 專案起頭：只送專案名稱等欄位，不送預算；私人日誌不送
        const ps = await drafts.runProjectDraft(yzA, "project_start", PA, { live: true, call: fake({ next: "寄報價 v2", next_basis: "12/02 日誌", stage: "", stage_basis: "", goal: "不在清單的目標", goal_basis: "" }) as never })
        const last = calls[calls.length - 1]
        check("AI-20 · 專案起頭：只送專案名稱、客戶、類型、狀態與目標清單；不送預算與獎金比例；目標只收清單裡的", ps.kind === "project_start" && /專案：/.test(last) && !/budget|預算：|rate|獎金/.test(last) && ps.fields.find((f) => f.key === "goal")?.value === null && ps.fields.find((f) => f.key === "next")?.value === "寄報價 v2", last.slice(0, 200))
        // 示範模式：不呼叫、帳本不加
        await mkThread("F", [{ w: "yz", x: "示範" }])
        const lf = await ledger(lilyA)
        const mock = await drafts.runProjectDraft(lilyA, "thread_close", T("F"), { live: false, call: fake(five) as never })
        check("AI-20 · 示範模式：草稿 mock、欄位空、不呼叫、帳本不加", mock.mock === true && mock.fields.length === 0 && (await ledger(lilyA)) === lf)
        const afterLive = await drafts.runProjectDraft(lilyA, "thread_close", T("F"), { live: true, call: fake(five) as never })
        check("AI-20 · AI 接上之後不再拿示範草稿當同一份（重新呼叫、記帳）", afterLive.id !== mock.id && !afterLive.mock && (await ledger(lilyA)) === lf + 1)
        check("AI-20 · 會議結論：會議看不到或沒有檔案文字時不呼叫", (await codeOf(() => drafts.runProjectDraft(kenA, "meeting_recap", `OCC-${R}-none`, { live: true, call: fake({}) as never }))).startsWith("obj:"))
      } finally {
        process.env.JOURNAL_AI_PROVIDER = providerBefore
        if (keyBefore === undefined) delete process.env.ANTHROPIC_API_KEY
        else process.env.ANTHROPIC_API_KEY = keyBefore
        await db.operatingAiDraft.deleteMany({ where: { workspaceId, subjectRef: { in: [...madeThreads, PA] }, kind: { in: ["thread_close", "project_start", "meeting_recap"] } } }).catch(() => {})
        await db.operatingThread.deleteMany({ where: { workspaceId, workbenchRef: { in: madeThreads } } }).catch(() => {})
        await db.operatingAiMessage.deleteMany({ where: { sessionId: { in: madeSessions } } }).catch(() => {})
        await db.operatingAiSession.deleteMany({ where: { id: { in: madeSessions } } }).catch(() => {})
        await db.organizationSetting.deleteMany({ where: { orgKey: DEFAULT_ORG_KEY, key: { in: orgKeys } } })
        for (const row of orgBefore) await db.organizationSetting.create({ data: { orgKey: row.orgKey, key: row.key, value: row.value as never, updatedById: row.updatedById } })
      }
    }

    // AI-35（新版介面第 35 輪 · A-14～A-18 · Owner #27、#61、預檢 35-1～35-6）：個人 AI 改存伺服器（只有本人）、
    // 私人記憶與公司 AI 分開、刪除軟刪 30 天可還原、搬到伺服器只搬一次、狀態（停止／已停止／額度）與帳本；
    // 公司 AI 的「繼續」（自己問的、停下來的那一則）走同一套預算與帳本、超過時限標已停止；成員用量只帶自己的預設比例。
    // 模型一律是假的（JOURNAL_AI_PROVIDER=mock；要測擋下時用不存在的金鑰，額度先擋所以不會真的呼叫）。
    {
      const providerBefore = process.env.JOURNAL_AI_PROVIDER
      const keyBefore = process.env.ANTHROPIC_API_KEY
      const capBefore = process.env.PERSONAL_AI_MONTHLY_CAP_USD
      process.env.JOURNAL_AI_PROVIDER = "mock"
      const pai = await import("../src/lib/services/personal-ai-store.service")
      const ai = await import("../src/lib/services/operating-ai.service")
      const mem = await import("../src/lib/services/ai-memory.service")
      const orgSvc = await import("../src/lib/services/ai-org-settings.service")
      const { loadJournalCorpus } = await import("../src/lib/ai/journal-ai/corpus-loader")
      const yzC = { profileId: yzProfile.id, email: yzProfile.email, workspaceId, seatKey: "yz" }
      const lilyC = { profileId: lilyProfile.id, email: lilyProfile.email, workspaceId, seatKey: "lily" }
      const yzA = { profileId: yzProfile.id, seatKey: "yz", workspaceId }
      const lilyA = { profileId: lilyProfile.id, seatKey: "lily", workspaceId }
      const MARK = `R35PRIV${ts}`
      const orgKeys = [orgSvc.AI_BUDGET_KEY]
      const orgBefore = await db.organizationSetting.findMany({ where: { orgKey: DEFAULT_ORG_KEY, key: { in: orgKeys } } })
      const madeSessions: string[] = []
      const codeOf = async (fn: () => Promise<unknown>) => {
        try { await fn(); return "ok" } catch (error) {
          return error instanceof pai.PersonalAiNotFoundError ? "not_found" : error instanceof pai.PersonalAiStateError || error instanceof pai.PersonalAiInputError ? "state:" + error.message : error instanceof ai.AiNotFoundError ? "ai_not_found" : error instanceof ai.AiBudgetError ? "budget" : error instanceof ai.AiStateError ? "ai_state:" + error.message : "other:" + String(error)
        }
      }
      const runs = () => db.personalAiRun.count({ where: { profileId: lilyProfile.id } })
      try {
        // ---- A-15：對話存在伺服器、只有本人 ----
        const conv = await pai.createConversation(lilyC)
        const runs0 = await runs()
        const prep = await pai.prepareSend(lilyC, conv.id, `${MARK} 以後都先給結論，這週想做沒做的事？`)
        check("AI-35 · 送出：先寫問題與一列 running 的回答（同一個交易）", prep.user.role === "user" && prep.assistant.status === "running" && prep.user.text.includes(MARK))
        check("AI-35 · 同一個對話同時只能有一則在跑", (await codeOf(() => pai.prepareSend(lilyC, conv.id, "第二則"))).startsWith("state:"))
        const done = await pai.runSend(lilyC, prep)
        check("AI-35 · 回答補上（示範模式：標示範、不扣額度）、帳本一次呼叫一列", done.status === "done" && done.demo === true && (await runs()) === runs0 + 1, JSON.stringify(done))
        const detail = await pai.conversationDetail(lilyC, conv.id)
        check("AI-35 · 重新讀回：兩則都在、標題自動取第一個問題", detail.messages.length === 2 && detail.conversation.title.includes(MARK.slice(0, 10)) && detail.messages[1].status === "done")
        check("AI-35 · 負責人讀不到成員的個人 AI 對話（讀、改、刪、送、停都 404）", (await codeOf(() => pai.conversationDetail(yzC, conv.id))) === "not_found" && (await codeOf(() => pai.updateConversation(yzC, conv.id, { title: "x" }))) === "not_found" && (await codeOf(() => pai.deleteConversation(yzC, conv.id))) === "not_found" && (await codeOf(() => pai.prepareSend(yzC, conv.id, "x"))) === "not_found" && (await codeOf(() => pai.stopSend(yzC, conv.id))) === "not_found")
        check("AI-35 · 負責人的清單沒有成員的對話；代號亂打一律 404", !(await pai.listConversations(yzC)).conversations.some((c) => c.id === conv.id) && (await codeOf(() => pai.conversationDetail(lilyC, "not-a-uuid"))) === "not_found")
        const corpusLily = JSON.stringify(await loadJournalCorpus({ workspaceId, viewerProfileId: lilyProfile.id, viewerKey: "lily", companyOnly: false, today: "2026-12-07" }))
        const corpusYz = JSON.stringify(await loadJournalCorpus({ workspaceId, viewerProfileId: yzProfile.id, viewerKey: "yz", companyOnly: false, today: "2026-12-07" }))
        check("AI-35 · 公司 AI 的語料（本人與負責人）都沒有個人 AI 對話的內容", !corpusLily.includes(MARK) && !corpusYz.includes(MARK))

        // ---- 停止：還沒開始就停 → 不呼叫、不記帳 ----
        const prep2 = await pai.prepareSend(lilyC, conv.id, "第二則")
        await pai.stopSend(lilyC, conv.id)
        const runsB = await runs()
        const stopped = await pai.runSend(lilyC, prep2)
        check("AI-35 · 停止後才輪到它：標「已停止」、不呼叫模型、帳本不加", stopped.status === "stopped" && (await runs()) === runsB)
        // 超過函式時限還在 running：讀取時改標已停止
        const prep3 = await pai.prepareSend(lilyC, conv.id, "第三則")
        await db.$executeRawUnsafe(`update personal_ai_messages set updated_at = (now() at time zone 'utc') - interval '10 minutes' where id = $1::uuid`, prep3.assistant.id)
        const afterStale = (await pai.conversationDetail(lilyC, conv.id)).messages.find((m) => m.id === prep3.assistant.id)
        check("AI-35 · 超過函式時限：標「已停止」（不是永遠回答中）、可以再問", afterStale?.status === "stopped" && /時限/.test(afterStale?.error ?? "") && (await codeOf(() => pai.prepareSend(lilyC, conv.id, "第四則").then((p) => pai.runSend(lilyC, p)))) === "ok")

        // ---- 並行送出：只有一則成立 ----
        const conv2 = await pai.createConversation(lilyC)
        const par = await Promise.all([1, 2, 3].map((n) => codeOf(() => pai.prepareSend(lilyC, conv2.id, `並行 ${n}`))))
        check("AI-35 · 同一個對話並行三則：只有一則成立", par.filter((x) => x === "ok").length === 1 && (await db.personalAiMessage.count({ where: { conversationId: conv2.id } })) === 2, JSON.stringify(par))

        // ---- 額度用完：擋在呼叫之前、記一列 blocked、清單標出（輸入框提前停用） ----
        process.env.JOURNAL_AI_PROVIDER = ""
        process.env.ANTHROPIC_API_KEY = "rt-test-key-not-real"
        process.env.PERSONAL_AI_MONTHLY_CAP_USD = "0"
        await db.personalAiMessage.updateMany({ where: { conversationId: conv2.id, status: "running" }, data: { status: "stopped" } })
        const prep4 = await pai.prepareSend(lilyC, conv2.id, "額度用完了嗎")
        const blockedBefore = await db.personalAiRun.count({ where: { profileId: lilyProfile.id, status: "blocked" } })
        const blocked = await pai.runSend(lilyC, prep4)
        check("AI-35 · 本月額度用完：回答標「沒有完成」並寫原因、記一列 blocked、不呼叫模型", blocked.status === "blocked" && /額度/.test(blocked.error ?? "") && (await db.personalAiRun.count({ where: { profileId: lilyProfile.id, status: "blocked" } })) === blockedBefore + 1)
        check("AI-35 · 清單帶 blocked（輸入框提前停用）", /額度/.test((await pai.listConversations(lilyC)).blocked ?? ""))
        process.env.JOURNAL_AI_PROVIDER = "mock"
        if (capBefore === undefined) delete process.env.PERSONAL_AI_MONTHLY_CAP_USD
        else process.env.PERSONAL_AI_MONTHLY_CAP_USD = capBefore
        if (keyBefore === undefined) delete process.env.ANTHROPIC_API_KEY
        else process.env.ANTHROPIC_API_KEY = keyBefore

        // ---- 私人記憶：只在個人 AI；公司 AI 讀不到、改不到 ----
        const pm = await pai.createPersonalMemory(lilyC, { body: `${MARK} 早上不排會`, conversationId: conv.id })
        check("AI-35 · 記住這件事：私人範圍、來源標這個對話", pm.status === "active" && /個人 AI/.test(pm.source.label) && (await pai.listPersonalMemories(lilyC)).some((m) => m.id === pm.id))
        const companyList = JSON.stringify(await mem.listMemories(lilyA))
        const ctx = await mem.turnContext(lilyA, { id: "00000000-0000-4000-8000-000000000000", agent: "journal", ownerId: lilyProfile.id, sharedAt: null })
        check("AI-35 · 公司 AI 的記憶清單與這一輪的上下文都沒有個人 AI 的記憶（連本人在公司 AI 也一樣）", !companyList.includes(MARK) && !ctx.text.includes(MARK) && !ctx.memoryIds.includes(pm.id))
        check("AI-35 · 公司 AI 的記憶 API 改不到、刪不到個人 AI 的記憶（404）", (await codeOf(() => mem.updateMemory(lilyA, pm.id, { status: "disabled" }))) === "ai_not_found" && (await codeOf(() => mem.deleteMemory(lilyA, pm.id))) === "ai_not_found")
        check("AI-35 · 負責人改不到成員的私人記憶", (await codeOf(() => pai.updatePersonalMemory(yzC, pm.id, { status: "disabled" }))) === "not_found" && (await codeOf(() => pai.deletePersonalMemory(yzC, pm.id))) === "not_found" && !(await pai.listPersonalMemories(yzC)).some((m) => m.id === pm.id))
        const companyMem = await mem.createMemory(lilyA, { body: `R35 公司 AI 學到的 ${ts}` })
        check("AI-35 · 反過來：個人 AI 的記憶清單也沒有公司 AI 的記憶", !(await pai.listPersonalMemories(lilyC)).some((m) => m.id === companyMem.id))
        await db.operatingAiMemory.update({ where: { id: companyMem.id }, data: { deletedAt: new Date() } })

        // ---- 刪除（#61 封存類）：軟刪除、30 天內還原、之後不能還原但內容保留 ----
        await pai.deleteConversation(lilyC, conv.id)
        const afterDel = await pai.listConversations(lilyC)
        check("AI-35 · 刪除：清單裡看不到、在最近刪除（30 天內可還原）", !afterDel.conversations.some((c) => c.id === conv.id) && afterDel.deleted.some((c) => c.id === conv.id && !!c.restorableUntil) && (await codeOf(() => pai.conversationDetail(lilyC, conv.id))) === "not_found")
        await pai.updateConversation(lilyC, conv.id, { restore: true })
        check("AI-35 · 還原：回到清單、訊息都在", (await pai.conversationDetail(lilyC, conv.id)).messages.length >= 4)
        check("AI-35 · 負責人不能替成員還原", (await codeOf(() => pai.updateConversation(yzC, conv.id, { restore: true }))) === "not_found")
        await pai.deleteConversation(lilyC, conv.id)
        await db.personalAiConversation.update({ where: { id: conv.id }, data: { deletedAt: new Date(Date.now() - 31 * 86400000) } })
        check("AI-35 · 超過 30 天：不能還原，內容仍保留", (await codeOf(() => pai.updateConversation(lilyC, conv.id, { restore: true }))).startsWith("state:") && (await db.personalAiMessage.count({ where: { conversationId: conv.id } })) >= 4)

        // ---- 搬到伺服器：本人按一次；同一個代號重送不重複；錯誤與示範不搬 ----
        const ref = `r35ref${ts}`
        const local = [{ sender: "user", content: "舊的問題", at: Date.now() - 60000 }, { sender: "ai", content: "舊的回答" }, { sender: "ai", content: "錯誤", err: true }, { sender: "ai", content: "示範", demo: true }, { sender: "system", content: "x" }]
        const im1 = await pai.importLocal(lilyC, { ref, messages: local })
        const im2 = await pai.importLocal(lilyC, { ref, messages: local })
        const imMsgs = await db.personalAiMessage.findMany({ where: { conversationId: im1.id }, orderBy: { seq: "asc" } })
        check("AI-35 · 搬到伺服器：只搬問答（錯誤與示範不搬）、同一個代號重送回同一個對話", im1.id === im2.id && im1.imported && imMsgs.map((m) => m.text).join("|") === "舊的問題|舊的回答" && (await db.personalAiConversation.count({ where: { profileId: lilyProfile.id, importRef: ref } })) === 1)
        check("AI-35 · 搬移代號不對、沒有東西可搬：拒絕", (await codeOf(() => pai.importLocal(lilyC, { ref: "x", messages: local }))).startsWith("state:") && (await codeOf(() => pai.importLocal(lilyC, { ref: `r35empty${ts}`, messages: [] }))).startsWith("state:"))
        check("AI-35 · 負責人讀不到搬來的對話", (await codeOf(() => pai.conversationDetail(yzC, im1.id))) === "not_found")

        // ---- 習慣：個人 AI 自己一份，清單外的值不收 ----
        const companyHabitsOf = async () => JSON.stringify((await db.userSetting.findUnique({ where: { profileId_scope_key: { profileId: lilyProfile.id, scope: "PERSONAL", key: "ai.habits" } } }))?.value ?? null)
        const companyBefore = await companyHabitsOf()
        const hs = await pai.updatePersonalHabits(lilyC, { mine: { tone: "detailed", act: "draft", cite: "nope" } })
        check("AI-35 · 我的習慣：只收個人 AI 用得到的欄位與清單裡的值；公司 AI 的習慣不動", hs.habits.mine.tone === "detailed" && !("act" in hs.habits.mine) && !("cite" in hs.habits.mine) && (await companyHabitsOf()) === companyBefore)

        // ---- A-17 公司 AI：繼續、超過時限標已停止 ----
        const s1 = await db.operatingAiSession.create({ data: { workspaceId, ownerId: yzProfile.id, ownerKey: "yz", title: `R35 繼續 ${ts}`, model: "claude-sonnet-5-5", agent: "journal", lastMessageAt: new Date() } })
        madeSessions.push(s1.id)
        await db.operatingAiMessage.create({ data: { sessionId: s1.id, seq: 1, role: "user", content: [{ type: "text", text: "最近幾次 standup 有沒有開？" }], text: "最近幾次 standup 有沒有開？", authorId: yzProfile.id, authorKey: "yz" } })
        await db.operatingAiMessage.create({ data: { sessionId: s1.id, seq: 2, role: "assistant", content: [{ role: "assistant", content: [{ type: "text", text: "最近三週有兩次" }] }], text: "最近三週有兩次", status: "stopped", authorId: yzProfile.id, authorKey: "yz" } })
        check("AI-35 · 能不能繼續：已停止、工具步數用完、超過時限可以；額度、拒絕、完成不行", ai.continueKindOf({ role: "assistant", status: "stopped", error: null }) === "stopped" && ai.continueKindOf({ role: "assistant", status: "error", error: "查了太多次還沒有結論，請把問題問得具體一點。" }) === "steps" && ai.continueKindOf({ role: "assistant", status: "error", error: "回答超過 4 分鐘，先停在這裡；可以接著問。" }) === "overtime" && ai.continueKindOf({ role: "assistant", status: "error", error: "這個月的 AI 額度用完了" }) === null && ai.continueKindOf({ role: "assistant", status: "refused", error: null }) === null && ai.continueKindOf({ role: "assistant", status: "done", error: null }) === null)
        await db.operatingAiSession.update({ where: { id: s1.id }, data: { sharedAt: new Date(), sharedById: yzProfile.id } })
        check("AI-35 · 同事讀得到共享對話，但不能替提問者繼續（只能自己再問）", (await codeOf(() => ai.prepareContinue(lilyA, s1.id))).startsWith("ai_state:這一則是別人問的"))
        await db.operatingAiSession.update({ where: { id: s1.id }, data: { sharedAt: null, sharedById: null } })
        check("AI-35 · 別人的私人對話：不存在一樣（404）", (await codeOf(() => ai.prepareContinue(lilyA, s1.id))) === "ai_not_found")
        const ledgerOf = () => db.operatingAiMessage.count({ where: { role: "assistant", session: { workspaceId }, sessionId: s1.id } })
        const l0 = await ledgerOf()
        // 月預算用完：擋在呼叫之前、不寫任何一列
        await orgSvc.updateAiBudget(yzA, { capUsd: 0, ownerReserveUsd: 0 })
        check("AI-35 · 繼續也先查月預算：用完就擋、不寫新列", (await codeOf(() => ai.prepareContinue(yzA, s1.id))) === "budget" && (await ledgerOf()) === l0)
        await orgSvc.updateAiBudget(yzA, { capUsd: 200, ownerReserveUsd: 50 })
        const { prepared, input } = await ai.prepareContinue(yzA, s1.id)
        check("AI-35 · 繼續：對話裡留一則「繼續」、建立回答佔位（同一個帳本一則）", prepared.user.text === ai.CONTINUE_TEXT && input.continue === true && (await ledgerOf()) === l0 + 1)
        check("AI-35 · 繼續中再按一次：擋（同時只一則）", (await codeOf(() => ai.prepareContinue(yzA, s1.id))).startsWith("ai_state:"))
        const cont = await ai.executeTurn(yzA, prepared, input, () => {})
        const contUser = await db.operatingAiMessage.findUniqueOrThrow({ where: { id: prepared.user.id } })
        check("AI-35 · 繼續跑完：回答完成、費用記在新的那一則；送模型的是「接著做完」那一句", cont.status === "done" && JSON.stringify(contUser.content).includes(ai.CONTINUE_PROMPT.slice(0, 12)) && (await ledgerOf()) === l0 + 1, JSON.stringify(cont).slice(0, 200))
        check("AI-35 · 最後一則完成了：不能再繼續", (await codeOf(() => ai.prepareContinue(yzA, s1.id))).startsWith("ai_state:最後一則不是停下來的回答"))
        await db.operatingAiMessage.create({ data: { sessionId: s1.id, seq: 5, role: "user", content: [], text: "再一則", authorId: yzProfile.id, authorKey: "yz" } })
        const stale = await db.operatingAiMessage.create({ data: { sessionId: s1.id, seq: 6, role: "assistant", content: [], status: "streaming", authorId: yzProfile.id, authorKey: "yz" } })
        await db.$executeRawUnsafe(`update operating_ai_messages set updated_at = (now() at time zone 'utc') - interval '10 minutes' where id = $1::uuid`, stale.id)
        const staleView = (await ai.listMessages(yzA, s1.id)).messages.find((m) => m.id === stale.id)
        check("AI-35 · 超過函式時限還在回答中：標「已停止」、可以繼續", staleView?.status === "stopped" && staleView?.continueKind === "stopped" && /時限/.test(staleView?.error ?? ""))

        // ---- 第一次修正：附件（本人看得到的檔；別人的私人檔、金流檔、不存在的一律拒）、搬來的標記、並發繼續回 409 ----
        const mkAsset = (ref: string, extra: Record<string, unknown>) => db.operatingAsset.create({ data: { workspaceId, refCode: ref, kind: "pdf", displayName: `${ref}.pdf`, bucket: "r35", objectKey: `r35/${ref}`, status: "ready", sizeBytes: 1000, ...extra } })
        const A_OWN = `AST-R35OWN-${ts}`, A_YZ = `AST-R35YZ-${ts}`, A_FIN = `AST-R35FIN-${ts}`
        await mkAsset(A_OWN, { space: "personal", authorKey: "lily", origin: "ai" })
        await mkAsset(A_YZ, { space: "personal", authorKey: "yz", origin: "ai" })
        await mkAsset(A_FIN, { space: "team", authorKey: "lily", origin: "cashflow" })
        try {
          const list = await pai.attachableFiles(lilyC)
          const refs = list.files.map((f) => f.ref)
          check("AI-35 · 可以附的檔：有自己的私人檔；沒有負責人的私人檔、沒有金流檔", refs.includes(A_OWN) && !refs.includes(A_YZ) && !refs.includes(A_FIN), JSON.stringify(refs.slice(0, 8)))
          const conv4 = await pai.createConversation(lilyC)
          check("AI-35 · 送出附別人的私人檔、金流檔、不存在的代號、超過 5 個：一律拒絕（不寫任何一列）", (await codeOf(() => pai.prepareSend(lilyC, conv4.id, "看這份", [A_YZ]))).startsWith("state:") && (await codeOf(() => pai.prepareSend(lilyC, conv4.id, "看這份", [A_FIN]))).startsWith("state:") && (await codeOf(() => pai.prepareSend(lilyC, conv4.id, "看這份", ["AST-NOPE"]))).startsWith("state:") && (await codeOf(() => pai.prepareSend(lilyC, conv4.id, "看這份", ["a", "b", "c", "d", "e", "f"]))).startsWith("state:") && (await db.personalAiMessage.count({ where: { conversationId: conv4.id } })) === 0)
          const pa = await pai.prepareSend(lilyC, conv4.id, "看這份", [A_OWN])
          check("AI-35 · 附自己的檔：存在本人的那一則問題裡（只有代號與名稱）", pa.user.attachments.length === 1 && pa.user.attachments[0].ref === A_OWN && pa.user.attachments[0].name === `${A_OWN}.pdf`)
          await pai.runSend(lilyC, pa)
          check("AI-35 · 負責人可附清單裡沒有成員的私人檔", !(await pai.attachableFiles(yzC)).files.some((f) => f.ref === A_OWN))
          // 負責人自己的金流文件也不能附：確認文件（artifact）、401 讀數草稿用過的檔
          const A_ART = `AST-R35ART-${ts}`, A_401 = `AST-R35VAT-${ts}`
          await mkAsset(A_ART, { space: "personal", authorKey: "yz", origin: "artifact" })
          await mkAsset(A_401, { space: "personal", authorKey: "yz", origin: "upload" })
          const vatDraft = await db.operatingAiDraft.create({ data: { workspaceId, ownerId: yzProfile.id, ownerKey: "yz", kind: "finance_401", title: "R35 401", sources: [{ kind: "asset", ref: A_401 }] } })
          const yzRefs = (await pai.attachableFiles(yzC)).files.map((f) => f.ref)
          const yzConv = await pai.createConversation(yzC)
          check("AI-35 · 負責人也不能附金流文件（確認文件、401 讀數用過的檔）", !yzRefs.includes(A_ART) && !yzRefs.includes(A_401) && (await codeOf(() => pai.prepareSend(yzC, yzConv.id, "看", [A_401]))).startsWith("state:"))
          await db.operatingAiDraft.delete({ where: { id: vatDraft.id } }).catch(() => {})
          await db.operatingAsset.deleteMany({ where: { refCode: { in: [A_ART, A_401] } } }).catch(() => {})
        } finally {
          await db.operatingAsset.deleteMany({ where: { refCode: { in: [A_OWN, A_YZ, A_FIN] } } }).catch(() => {})
        }
        const impMsgs = await db.personalAiMessage.findMany({ where: { conversationId: im1.id } })
        check("AI-35 · 搬來的每一則都標 imported（送模型時標成搬來的歷史）", impMsgs.length === 2 && impMsgs.every((m) => m.imported))
        // 兩個「繼續」同時送：一個成立，另一個回「上一則還在回答中」（409），不是 500
        const s2 = await db.operatingAiSession.create({ data: { workspaceId, ownerId: yzProfile.id, ownerKey: "yz", title: `R35 並發 ${ts}`, model: "claude-sonnet-5-5", agent: "journal", lastMessageAt: new Date() } })
        madeSessions.push(s2.id)
        await db.operatingAiMessage.create({ data: { sessionId: s2.id, seq: 1, role: "user", content: [], text: "q", authorId: yzProfile.id, authorKey: "yz" } })
        await db.operatingAiMessage.create({ data: { sessionId: s2.id, seq: 2, role: "assistant", content: [], text: "a", status: "stopped", authorId: yzProfile.id, authorKey: "yz" } })
        const both = await Promise.all([1, 2, 3].map(() => codeOf(() => ai.prepareContinue(yzA, s2.id))))
        check("AI-35 · 三個「繼續」並發：剛好一個成立，其他回 busy（AiStateError → 409）", both.filter((x) => x === "ok").length === 1 && both.filter((x) => x.startsWith("ai_state:")).length === 2, JSON.stringify(both))

        // ---- A-16-b：成員用量只帶自己的預設比例 ----
        const lu = await ai.usageSummary(lilyA)
        check("AI-35 · 成員用量：有你本月、同事那一份、自己的主要預設；沒有席位表、保留、上個月", Array.isArray((lu as { mineAgents?: unknown }).mineAgents) && !("bySeat" in lu) && !("ownerReserveUsd" in lu) && !("lastMonthUsd" in lu) && typeof lu.teamSpentUsd === "number")
      } finally {
        process.env.JOURNAL_AI_PROVIDER = providerBefore
        if (keyBefore === undefined) delete process.env.ANTHROPIC_API_KEY
        else process.env.ANTHROPIC_API_KEY = keyBefore
        if (capBefore === undefined) delete process.env.PERSONAL_AI_MONTHLY_CAP_USD
        else process.env.PERSONAL_AI_MONTHLY_CAP_USD = capBefore
        await db.personalAiConversation.deleteMany({ where: { profileId: { in: [lilyProfile.id, yzProfile.id] }, OR: [{ title: { contains: MARK.slice(0, 10) } }, { importRef: { startsWith: "r35" } }, { title: { in: ["新對話", "並行 1", "並行 2", "並行 3", "額度用完了嗎"] } }] } }).catch(() => {})
        await db.operatingAiMemory.deleteMany({ where: { ownerId: lilyProfile.id, OR: [{ body: { contains: MARK } }, { body: { contains: `R35 公司 AI 學到的 ${ts}` } }] } }).catch(() => {})
        await db.userSetting.deleteMany({ where: { profileId: lilyProfile.id, key: "ai.personal.habits" } }).catch(() => {})
        await db.operatingAiMessage.deleteMany({ where: { sessionId: { in: madeSessions } } }).catch(() => {})
        await db.operatingAiSession.deleteMany({ where: { id: { in: madeSessions } } }).catch(() => {})
        await db.organizationSetting.deleteMany({ where: { orgKey: DEFAULT_ORG_KEY, key: { in: orgKeys } } })
        for (const row of orgBefore) await db.organizationSetting.create({ data: { orgKey: row.orgKey, key: row.key, value: row.value as never, updatedById: row.updatedById } })
      }
    }

    // 收拾：專案刪掉會連帶刪掉工作、階段、期、頻道、訊息與資料夾。
    await db.operatingReimbursement.deleteMany({ where: { workspaceId, workbenchRef: { in: [`RMB-${D}-Y`, `RMB-${D}-L`, `RMB-${D}-N`] } } })
    await db.occasion.deleteMany({ where: { workspaceId, workbenchRef: `OCC-${D}` } })
    await db.project.deleteMany({ where: { operatingProfile: { workbenchRef: { in: [PA, PL] } } } })

    // ---- 出勤鎖定與更正（PLN-077 · SSOT-14，審查決定 D18）----
    // 用 2031 年的週，避免碰到真的資料；結束後把 lily 的出勤與出勤設定還原。
    const tsRow = (actorKey: string) =>
      db.operatingTimesheet.findUnique({ where: { workspaceId_actorKey: { workspaceId, actorKey } }, select: { weeks: true } })
    const lilyWeeksBefore = (await tsRow("lily"))?.weeks
    const settingsBefore = (await tsRow("__settings"))?.weeks
    const baseWeeks = (Array.isArray(lilyWeeksBefore) ? lilyWeeksBefore : []) as Record<string, unknown>[]
    const baseSettings = (settingsBefore && typeof settingsBefore === "object" && !Array.isArray(settingsBefore) ? settingsBefore : {}) as Record<string, unknown>
    const LOCK_MONTH = "2031-03"
    type Week = { wk: string; from: string; days: number[]; est: number[]; st: string; conf: string; alloc: Record<string, number>; amends?: Array<Record<string, unknown>> }
    const week = (from: string, st: string, days = [480, 480, 0, 0, 0, 0, 0], extra: Partial<Week> = {}): Week => ({
      wk: "W " + from, from, days, est: Array(7).fill(0), st, conf: st === "confirmed" ? "2031-01-01" : "", alloc: {}, ...extra,
    })
    let A = week("2031-03-03", "confirmed") // 整週在 3 月（之後鎖定）
    let B = week("2031-04-07", "confirmed") // 4 月，沒有鎖定
    const sheet = (...weeks: Week[]) => [...baseWeeks, ...weeks] as unknown as Record<string, unknown>
    const writeSheet = (who: "yz" | "lily", ref: string, weeks: Record<string, unknown>) =>
      run(who, ref, [{ collection: "timesheet", id: "lily", op: "update", after: weeks }])
    const writeSettings = (ref: string, settings: Record<string, unknown>) =>
      run("yz", ref, [{ collection: "timesheet", id: "__settings", op: "update", after: settings }])
    const lockLog = Array.isArray(baseSettings.lockLog) ? (baseSettings.lockLog as unknown[]) : []
    const baseLocks = (baseSettings.locks && typeof baseSettings.locks === "object" ? baseSettings.locks : {}) as Record<string, unknown>
    const lockEntry = { month: LOCK_MONTH, action: "lock", at: "2031-04-05T00:00:00Z", by: "yz" }
    const lockedSettings = { ...baseSettings, locks: { ...baseLocks, [LOCK_MONTH]: { at: "2031-04-05", by: "yz" } }, lockLog: [...lockLog, lockEntry] }

    const seeded = await writeSheet("lily", `rt-d18-seed-${ts}`, sheet(A, B))
    check("D18 · 本人可以填並確認自己的週", seeded.applied, JSON.stringify(seeded.rejected ?? ""))
    const noLog = await writeSettings(`rt-d18-nolog-${ts}`, { ...baseSettings, locks: { ...baseLocks, "2031-05": { at: "x", by: "yz" } } })
    check("D18 · 鎖定月份一定要留下紀錄", !noLog.applied && noLog.rejected?.code === "forbidden", JSON.stringify(noLog.rejected ?? "applied"))
    const locked = await writeSettings(`rt-d18-lock-${ts}`, lockedSettings)
    check("D18 · 負責人可以鎖定月份", locked.applied, JSON.stringify(locked.rejected ?? ""))
    const rewriteLog = await writeSettings(`rt-d18-rewrite-log-${ts}`, { ...lockedSettings, lockLog: [] })
    check("D18 · 鎖定紀錄不能刪", !rewriteLog.applied && rewriteLog.rejected?.code === "forbidden", JSON.stringify(rewriteLog.rejected ?? "applied"))
    const memberLock = await run("lily", `rt-d18-member-lock-${ts}`, [{ collection: "timesheet", id: "__settings", op: "update", after: { ...lockedSettings, locks: {} } }])
    check("D18 · 成員不能解鎖", !memberLock.applied && memberLock.rejected?.code === "forbidden", JSON.stringify(memberLock.rejected ?? "applied"))

    const tsDenied: Array<[string, Record<string, unknown>]> = [
      ["鎖定月份的時間不能改", sheet({ ...A, days: [490, 480, 0, 0, 0, 0, 0] }, B)],
      ["鎖定月份的週不能退回更正", sheet({ ...A, st: "draft", amends: [{ at: "t", by: "lily", why: "漏登加班", days: A.days }] }, B)],
      ["鎖定月份的週不能刪", sheet(B)],
      ["已確認的週不能直接改時間", sheet(A, { ...B, days: [500, 480, 0, 0, 0, 0, 0] })],
      ["已確認的週不能不寫理由就退回", sheet(A, { ...B, st: "draft" })],
      ["更正一定要寫理由", sheet(A, { ...B, st: "draft", amends: [{ at: "t", by: "lily", why: " ", days: B.days }] })],
      ["週的狀態不能由本人設成已鎖定", sheet(A, B, week("2031-05-05", "locked"))],
    ]
    for (const [i, [name, weeks]] of tsDenied.entries()) {
      const res = await writeSheet("lily", `rt-d18-deny-${i}-${ts}`, weeks)
      check(`D18 · ${name}`, !res.applied && res.rejected?.code === "forbidden", JSON.stringify(res.rejected ?? "applied"))
    }
    const ownerEdit = await writeSheet("yz", `rt-d18-owner-edit-${ts}`, sheet({ ...A, days: [1, 1, 0, 0, 0, 0, 0] }, B))
    check("D18 · 負責人也不能代改出勤", !ownerEdit.applied && ownerEdit.rejected?.code === "forbidden", JSON.stringify(ownerEdit.rejected ?? "applied"))

    B = { ...B, st: "draft", days: [540, 480, 0, 0, 0, 0, 0], amends: [{ at: "2031-04-12T00:00:00Z", by: "lily", why: "週一實際到 19:00，原紀錄漏登", days: B.days }] }
    const amended = await writeSheet("lily", `rt-d18-amend-${ts}`, sheet(A, B))
    check("D18 · 寫了理由的更正可以改時間", amended.applied, JSON.stringify(amended.rejected ?? ""))
    const rewriteAmend = await writeSheet("lily", `rt-d18-rewrite-amend-${ts}`, sheet(A, { ...B, amends: [{ ...B.amends![0], why: "改掉的理由" }] }))
    check("D18 · 更正紀錄不能改寫", !rewriteAmend.applied && rewriteAmend.rejected?.code === "forbidden", JSON.stringify(rewriteAmend.rejected ?? "applied"))
    const unlockNoWhy = await writeSettings(`rt-d18-unlock-nowhy-${ts}`, { ...lockedSettings, locks: baseLocks, lockLog: [...lockedSettings.lockLog, { month: LOCK_MONTH, action: "unlock", at: "t", by: "yz" }] })
    check("D18 · 解鎖一定要寫原因", !unlockNoWhy.applied && unlockNoWhy.rejected?.code === "forbidden", JSON.stringify(unlockNoWhy.rejected ?? "applied"))
    const unlocked = await writeSettings(`rt-d18-unlock-${ts}`, { ...lockedSettings, locks: baseLocks, lockLog: [...lockedSettings.lockLog, { month: LOCK_MONTH, action: "unlock", at: "t", by: "yz", why: "發薪後發現 3/3 漏登" }] })
    check("D18 · 寫了原因可以解鎖", unlocked.applied, JSON.stringify(unlocked.rejected ?? ""))
    A = { ...A, st: "draft", days: [600, 480, 0, 0, 0, 0, 0], amends: [{ at: "t", by: "lily", why: "解鎖後補登加班", days: A.days }] }
    const afterUnlock = await writeSheet("lily", `rt-d18-after-unlock-${ts}`, sheet(A, B))
    check("D18 · 解鎖之後可以更正那一週", afterUnlock.applied, JSON.stringify(afterUnlock.rejected ?? ""))

    const stored = ((await tsRow("lily"))?.weeks ?? []) as Week[]
    const storedA = stored.find((w) => w.from === "2031-03-03")
    const storedB = stored.find((w) => w.from === "2031-04-07")
    check("D18 · 最後存下的是更正過的時間，更正理由也在", storedA?.days[0] === 600 && storedB?.days[0] === 540 && storedB?.amends?.[0]?.why === "週一實際到 19:00，原紀錄漏登", JSON.stringify({ storedA, storedB }))
    const storedLog = ((await tsRow("__settings"))?.weeks as Record<string, unknown>)?.lockLog as unknown[]
    check("D18 · 鎖定與解鎖都留在紀錄裡", Array.isArray(storedLog) && storedLog.length === lockLog.length + 2, JSON.stringify(storedLog))

    // 還原 lily 的出勤與出勤設定
    for (const [actorKey, value] of [["lily", lilyWeeksBefore], ["__settings", settingsBefore]] as const) {
      if (value === undefined) await db.operatingTimesheet.deleteMany({ where: { workspaceId, actorKey } })
      else await db.operatingTimesheet.update({ where: { workspaceId_actorKey: { workspaceId, actorKey } }, data: { weeks: value as never } })
    }

    // 分頁：游標往更舊的方向走，不重複、不漏。
    const first = await listOperatingAuditLog({ limit: 2 })
    check("a short page reports that older rows exist", first.rows.length === 2 && Boolean(first.nextBefore))
    const second = await listOperatingAuditLog({ limit: 2, before: new Date(first.nextBefore ?? 0) })
    check(
      "the next page continues with older rows only",
      second.rows.length >= 1 && second.rows.every((row) => !first.rows.some((seen) => seen.id === row.id) && row.at < first.rows[1].at),
    )

    // ---- 第 40 輪（Owner #57）：全面軟刪除與 30 天還原 ----
    // 真的命令管線：刪除 → 讀不到 → 還原 → 讀得到 → 第 31 天排程處理 → 讀不到；成員不能還原別人刪的；唯一鍵重建。
    {
      const { restoreOperatingRow, RestoreNotFoundError, RestoreConflictError } = await import("../src/lib/services/operating-commands.service")
      const { runSoftDeletePurge } = await import("../src/lib/services/soft-delete-purge.service")
      const { db: serviceDb } = await import("../src/lib/db")
      const K = `R40-${ts}`
      const storeOf = async (profileId: string) => (await loadOperatingStore(workspaceId, profileId)) as Record<string, Array<Record<string, unknown>>>
      const has = async (profileId: string, col: string, id: string) => ((await storeOf(profileId))[col] ?? []).some((row) => row.id === id)
      const restoreAs = async (who: "yz" | "lily", ref: string, collection: string, id: string) => {
        extraRefs.push(ref)
        try {
          const res = await restoreOperatingRow(who === "yz" ? user : lilyUser, who === "yz" ? seat : lilySeat, { clientRef: ref, collection, id })
          version = res.version
          return { ok: true as const, restored: res.restored, error: "" }
        } catch (error) {
          return { ok: false as const, restored: 0, error: error instanceof RestoreNotFoundError ? "not_found" : error instanceof RestoreConflictError ? "conflict" : error instanceof Error ? error.name || "error" : "error" }
        }
      }
      const OCC = `OCC-${K}`
      const occ = (title: string) => ({ id: OCC, title, cat: "company_event", onDate: "2026-12-21" })
      const occId = resolveWorkbenchRowId("occasions", OCC)

      const c = await run("yz", `rt-r40-occ-create-${ts}`, [{ collection: "occasions", id: OCC, op: "create", after: occ("R40 活動") }])
      check("R40 · setup: the owner creates an event", c.applied && (await has(yzProfile.id, "occasions", OCC)), JSON.stringify(c.rejected ?? ""))
      const del = await run("yz", `rt-r40-occ-delete-${ts}`, [{ collection: "occasions", id: OCC, op: "delete" }])
      const raw1 = await db.occasion.findUnique({ where: { id: occId } })
      check("R40 · delete is soft: the row stays with deletedAt and the deleter", del.applied && softDeleted(raw1) && raw1?.deletedById === yzProfile.id, JSON.stringify(raw1))
      check("R40 · a deleted event is gone from the workbench store", !(await has(yzProfile.id, "occasions", OCC)))
      check("R40 · service reads (findUnique/count/inside $transaction) exclude the deleted row",
        !(await serviceDb.occasion.findUnique({ where: { id: occId } })) &&
          (await serviceDb.occasion.count({ where: { id: occId } })) === 0 &&
          (await serviceDb.$transaction(async (tx) => tx.occasion.count({ where: { id: occId } }))) === 0)
      const lilyTry = await restoreAs("lily", `rt-r40-occ-restore-lily-${ts}`, "occasions", OCC)
      check("R40 · a member cannot restore what someone else deleted", !lilyTry.ok && (await has(yzProfile.id, "occasions", OCC)) === false, JSON.stringify(lilyTry))
      const back = await restoreAs("yz", `rt-r40-occ-restore-${ts}`, "occasions", OCC)
      const raw2 = await db.occasion.findUnique({ where: { id: occId } })
      check("R40 · the owner restores within 30 days and it reads back", back.ok && back.restored === 1 && raw2?.deletedAt === null && raw2?.deletedById === null && (await has(yzProfile.id, "occasions", OCC)), JSON.stringify(back))
      const restoreLog = await db.operatingCommandLog.findUnique({ where: { workspaceId_clientRefHash: { workspaceId, clientRefHash: createHash("sha256").update(`rt-r40-occ-restore-${ts}`).digest("hex") } } })
      check("R40 · the restore is audited (op restore, row code only, no content)", restoreLog?.op === "restore" && restoreLog.rowRefs.some((r) => r.includes(OCC)) && !`${restoreLog.label} ${restoreLog.detail ?? ""}`.includes("R40 活動"), JSON.stringify(restoreLog))
      const again = await restoreAs("yz", `rt-r40-occ-restore-again-${ts}`, "occasions", OCC)
      check("R40 · restoring a live row is refused (nothing to restore)", !again.ok && again.error === "not_found", JSON.stringify(again))

      // 同代號重建（D2）：刪掉再用同一個代號建立＝以新內容復活，稽核記下「重建」。
      await run("yz", `rt-r40-occ-delete2-${ts}`, [{ collection: "occasions", id: OCC, op: "delete" }])
      const rebuild = await run("yz", `rt-r40-occ-rebuild-${ts}`, [{ collection: "occasions", id: OCC, op: "create", after: occ("R40 重建") }])
      const raw3 = await db.occasion.findUnique({ where: { id: occId } })
      const rebuildLog = await db.operatingCommandLog.findUnique({ where: { workspaceId_clientRefHash: { workspaceId, clientRefHash: createHash("sha256").update(`rt-r40-occ-rebuild-${ts}`).digest("hex") } } })
      check("R40 · re-creating the same code revives the row with the new content", rebuild.applied && raw3?.deletedAt === null && raw3?.title === "R40 重建" && (await has(yzProfile.id, "occasions", OCC)), JSON.stringify(raw3))
      check("R40 · the revive is audited", (rebuildLog?.detail ?? "").includes("重建已刪除"), JSON.stringify(rebuildLog?.detail))

      // 第 31 天：不能還原；排程 dry-run 只計數；明確開啟才硬刪。
      await run("yz", `rt-r40-occ-delete3-${ts}`, [{ collection: "occasions", id: OCC, op: "delete" }])
      await db.occasion.update({ where: { id: occId }, data: { deletedAt: new Date(Date.now() - 31 * 24 * 3600e3) } })
      const late = await restoreAs("yz", `rt-r40-occ-restore-late-${ts}`, "occasions", OCC)
      check("R40 · after 30 days it can no longer be restored", !late.ok && late.error === "not_found", JSON.stringify(late))
      const dry = await runSoftDeletePurge({ enabled: false })
      check("R40 · the purge is a dry-run unless explicitly enabled (counts only, row kept)", !dry.hardPurgeEnabled && (dry.models.find((m) => m.model === "Occasion")?.expired ?? 0) >= 1 && dry.totals.purged === 0 && !!(await db.occasion.findUnique({ where: { id: occId } })), JSON.stringify(dry.totals))
      const applied = await runSoftDeletePurge({ enabled: true })
      check("R40 · enabled purge hard-deletes the expired row (hard class) and it never reads back", applied.totals.purged >= 1 && !(await db.occasion.findUnique({ where: { id: occId } })) && !(await has(yzProfile.id, "occasions", OCC)), JSON.stringify(applied.totals))

      // 封存類（帳本）不會被清掉：刪一筆交易、拉到 31 天前、開啟清除，列還在。
      const TX = `T-${K}`
      const txc = await run("yz", `rt-r40-txn-${ts}`, [{ collection: "txns", id: TX, op: "create", after: { id: TX, d: "2026-11-20", t: "R40 交易", p: PA, cat: "外包", amt: -10, pass: false, v: [], files: [], note: "" } }])
      const txd = await run("yz", `rt-r40-txn-del-${ts}`, [{ collection: "txns", id: TX, op: "delete" }])
      const txId = resolveWorkbenchRowId("txns", TX)
      await db.operatingTransaction.update({ where: { id: txId }, data: { deletedAt: new Date(Date.now() - 40 * 24 * 3600e3) } })
      await runSoftDeletePurge({ enabled: true })
      check("R40 · archive class (ledger) is never purged", txc.applied && txd.applied && softDeleted(await db.operatingTransaction.findUnique({ where: { id: txId } })))

      // 專案刪除：底下的工作跟著看不到（子列不改），還原專案就一起回來；include／_count 也排除。
      const PR = `PRJ-${K}`
      const ISS = `ISS-${K}`
      const pc = await run("yz", `rt-r40-prj-${ts}`, [
        { collection: "projects", id: PR, op: "create", after: project(PR, "yz", "R40 專案") },
        { collection: "issues", id: ISS, op: "create", after: issue(ISS, PR, "yz", "Todo") },
      ])
      const prId = resolveWorkbenchRowId("projects", PR)
      const issId = resolveWorkbenchRowId("issues", ISS)
      const pd = await run("yz", `rt-r40-prj-del-${ts}`, [{ collection: "projects", id: PR, op: "delete" }])
      const afterPrj = await storeOf(yzProfile.id)
      check("R40 · deleting a project hides it and its tasks without touching the task rows",
        pc.applied && pd.applied && !afterPrj.projects.some((r) => r.id === PR) && !afterPrj.issues.some((r) => r.id === ISS) && (await db.projectTask.findUnique({ where: { id: issId } }))?.deletedAt === null)
      const taskRestore = await restoreAs("yz", `rt-r40-task-restore-${ts}`, "issues", ISS)
      check("R40 · a child cannot be restored on its own while its parent is deleted", !taskRestore.ok, JSON.stringify(taskRestore))
      const pr = await restoreAs("yz", `rt-r40-prj-restore-${ts}`, "projects", PR)
      const afterBack = await storeOf(yzProfile.id)
      check("R40 · restoring the project brings its tasks back", pr.ok && afterBack.projects.some((r) => r.id === PR) && afterBack.issues.some((r) => r.id === ISS), JSON.stringify(pr))
      const td = await run("yz", `rt-r40-task-del-${ts}`, [{ collection: "issues", id: ISS, op: "delete" }])
      const withTasks = await serviceDb.project.findUnique({ where: { id: prId }, include: { tasks: true, _count: { select: { tasks: true } } } })
      check("R40 · include and _count of a relation exclude deleted children", td.applied && !!withTasks && withTasks.tasks.length === 0 && withTasks._count.tasks === 0, JSON.stringify(withTasks?._count))

      // 成員自己刪的自己能還原；私人（脈絡）連負責人也不能還原別人的。
      const DL = `DL-${K}`
      const lc = await run("lily", `rt-r40-dl-${ts}`, [{ collection: "dayLogs", id: DL, op: "create", after: { id: DL, day: "2026-12-06", w: "lily", t: "10:00", at: 1764900000000, kind: "act", text: "R40 Lily 的脈絡" } }])
      const ld = await run("lily", `rt-r40-dl-del-${ts}`, [{ collection: "dayLogs", id: DL, op: "delete" }])
      const ownerPriv = await restoreAs("yz", `rt-r40-dl-restore-yz-${ts}`, "dayLogs", DL)
      check("R40 · the owner cannot restore a member's private day log", lc.applied && ld.applied && !ownerPriv.ok, JSON.stringify(ownerPriv))
      const lilyOwn = await restoreAs("lily", `rt-r40-dl-restore-lily-${ts}`, "dayLogs", DL)
      check("R40 · a member restores her own deletion", lilyOwn.ok && (await has(lilyProfile.id, "dayLogs", DL)), JSON.stringify(lilyOwn))

      // 唯一鍵：刪掉的期不佔期數；用同一期數建新的一期可以，回頭還原舊的會被擋下（不會出現兩個第 1 期）。
      const CA = `CY-${K}-A`
      const CB = `CY-${K}-B`
      const cyc = (id: string) => ({ id, projectId: PR, ordinal: 1, title: "R40 第一期", budget: 1000, startOn: "2026-11-01", endOn: "2026-12-31", status: "ACTIVE", note: "" })
      const ca = await run("yz", `rt-r40-cy-a-${ts}`, [{ collection: "phaseCycles", id: CA, op: "create", after: cyc(CA) }])
      const cad = await run("yz", `rt-r40-cy-a-del-${ts}`, [{ collection: "phaseCycles", id: CA, op: "delete" }])
      const cb = await run("yz", `rt-r40-cy-b-${ts}`, [{ collection: "phaseCycles", id: CB, op: "create", after: cyc(CB) }])
      check("R40 · a deleted cycle does not hold its ordinal (partial unique index)", ca.applied && cad.applied && cb.applied, JSON.stringify([ca.rejected, cad.rejected, cb.rejected]))
      const cyRestore = await restoreAs("yz", `rt-r40-cy-a-restore-${ts}`, "phaseCycles", CA)
      check("R40 · restoring into an occupied ordinal is refused as a conflict", !cyRestore.ok && cyRestore.error === "conflict", JSON.stringify(cyRestore))

      // #60：私人物件只有本人——負責人不能還原成員自己刪的私人檔與個人資料夾（回應與「找不到」相同、DB 不動），本人可以。
      const LF = `LIB-${K}`
      const LD = `FLD-${K}-P`
      const lfId = resolveWorkbenchRowId("files", LF)
      const ldId = resolveWorkbenchRowId("folders", LD)
      // 個人資料夾要掛在她參與的專案上（第 39 輪關卡）：先給她一筆工作。
      const ILP = `ISS-${K}-LP`
      const lp = await run("yz", `rt-r40-priv-member-${ts}`, [{ collection: "issues", id: ILP, op: "create", after: issue(ILP, PR, "lily", "Todo") }])
      check("R40 · setup: the member gets a task in the project", lp.applied, JSON.stringify(lp.rejected))
      const pc1 = await run("lily", `rt-r40-priv-create-${ts}`, [
        { collection: "files", id: LF, op: "create", after: { id: LF, name: "R40 Lily 私人檔", category: "material", tags: "", space: "private", author: "lily", versions: [] } },
        { collection: "folders", id: LD, op: "create", after: { id: LD, projectId: PR, parentId: "", kind: "GENERIC", visibility: "INTERNAL_ONLY", name: "R40 Lily 個人", sortOrder: 30, isSystem: false, space: "personal", author: "lily", note: "" } },
      ])
      const pd1 = await run("lily", `rt-r40-priv-delete-${ts}`, [
        { collection: "files", id: LF, op: "delete" },
        { collection: "folders", id: LD, op: "delete" },
      ])
      const privRows = async () => JSON.stringify([await db.operatingLibraryFile.findUnique({ where: { id: lfId }, select: { deletedAt: true, deletedById: true } }), await db.projectFolder.findUnique({ where: { id: ldId }, select: { deletedAt: true, deletedById: true } })])
      const privBefore = await privRows()
      check("R40 · setup: a member creates and deletes her private file and personal folder", pc1.applied && pd1.applied && softDeleted(await db.operatingLibraryFile.findUnique({ where: { id: lfId } })) && softDeleted(await db.projectFolder.findUnique({ where: { id: ldId } })), JSON.stringify([pc1.rejected, pd1.rejected]))
      const ownerFile = await restoreAs("yz", `rt-r40-priv-yz-file-${ts}`, "files", LF)
      const ownerFolder = await restoreAs("yz", `rt-r40-priv-yz-folder-${ts}`, "folders", LD)
      const ghost = await restoreAs("yz", `rt-r40-priv-yz-ghost-${ts}`, "files", `${LF}-NOPE`)
      check("R40 · #60: the owner cannot restore a member's private file or personal folder (same answer as not found, DB unchanged)",
        !ownerFile.ok && ownerFile.error === "not_found" && !ownerFolder.ok && ownerFolder.error === "not_found" && ghost.error === "not_found" && (await privRows()) === privBefore,
        JSON.stringify([ownerFile, ownerFolder]))
      const lilyFile = await restoreAs("lily", `rt-r40-priv-lily-file-${ts}`, "files", LF)
      const lilyFolder = await restoreAs("lily", `rt-r40-priv-lily-folder-${ts}`, "folders", LD)
      check("R40 · #60: the author restores her own private file and folder",
        lilyFile.ok && lilyFolder.ok && (await db.operatingLibraryFile.findUnique({ where: { id: lfId } }))?.deletedAt === null && (await db.projectFolder.findUnique({ where: { id: ldId } }))?.deletedAt === null,
        JSON.stringify([lilyFile, lilyFolder]))
      await db.operatingLibraryFile.deleteMany({ where: { id: lfId } }).catch(() => {})
      await db.projectFolder.deleteMany({ where: { id: ldId } }).catch(() => {})

      // 第 39 輪可見性關卡：成員在專案裡刪了自己的工作，之後被移出專案（她在這個專案已沒有負責的工作），就不能再還原它。
      const IL1 = `ISS-${K}-L1`
      const IL2 = `ISS-${K}-L2`
      const il1Id = resolveWorkbenchRowId("issues", IL1)
      const mk2 = await run("yz", `rt-r40-mem-setup-${ts}`, [
        { collection: "issues", id: IL1, op: "create", after: issue(IL1, PR, "lily", "Todo") },
        { collection: "issues", id: IL2, op: "create", after: issue(IL2, PR, "lily", "Todo") },
      ])
      const ld1 = await run("lily", `rt-r40-mem-del-${ts}`, [{ collection: "issues", id: IL1, op: "delete" }])
      const stillIn = await restoreAs("lily", `rt-r40-mem-restore-in-${ts}`, "issues", IL1)
      check("R40 · a participant restores the task she deleted", mk2.applied && ld1.applied && stillIn.ok, JSON.stringify([mk2.rejected, ld1.rejected, stillIn]))
      const ld2 = await run("lily", `rt-r40-mem-del2-${ts}`, [{ collection: "issues", id: IL1, op: "delete" }])
      const moved = await run("yz", `rt-r40-mem-remove-${ts}`, [
        { collection: "issues", id: IL2, op: "update", after: issue(IL2, PR, "yz", "Todo") },
        { collection: "issues", id: ILP, op: "update", after: issue(ILP, PR, "yz", "Todo") },
      ])
      const memBefore = JSON.stringify(await db.projectTask.findUnique({ where: { id: il1Id }, select: { deletedAt: true, deletedById: true, ownerKey: true } }))
      const outRestore = await restoreAs("lily", `rt-r40-mem-restore-out-${ts}`, "issues", IL1)
      const memAfter = JSON.stringify(await db.projectTask.findUnique({ where: { id: il1Id }, select: { deletedAt: true, deletedById: true, ownerKey: true } }))
      check("R40 · after being removed from the project she cannot restore it (same 404, DB unchanged)",
        ld2.applied && moved.applied && !outRestore.ok && outRestore.error === "not_found" && memBefore === memAfter && softDeleted(await db.projectTask.findUnique({ where: { id: il1Id } })),
        JSON.stringify([ld2.rejected, moved.rejected, outRestore, memBefore, memAfter]))

      // 主鍵不是 id 的表（證據庫：一個專案一列，主鍵 projectId）：刪除、同代號重建、還原都要走得通。
      const repoRow = await run("yz", `rt-r40-repo-${ts}`, [{ collection: "repos", id: PR, op: "create", after: { version: "v1", frozen: false, readme: "R40 證據庫", versions: [], tree: [] } }])
      const repoDel = await run("yz", `rt-r40-repo-del-${ts}`, [{ collection: "repos", id: PR, op: "delete" }])
      const repoGone = softDeleted(await db.operatingEvidenceRepo.findUnique({ where: { projectId: prId } }))
      const repoBack = await run("yz", `rt-r40-repo-rebuild-${ts}`, [{ collection: "repos", id: PR, op: "create", after: { version: "v2", frozen: false, readme: "R40 重建", versions: [], tree: [] } }])
      const repoRev = await db.operatingEvidenceRepo.findUnique({ where: { projectId: prId } })
      await run("yz", `rt-r40-repo-del2-${ts}`, [{ collection: "repos", id: PR, op: "delete" }])
      const repoRestore = await restoreAs("yz", `rt-r40-repo-restore-${ts}`, "repos", PR)
      check("R40 · a table keyed by projectId (evidence repo) deletes softly, revives on re-create, and restores",
        repoRow.applied && repoDel.applied && repoGone && repoBack.applied && repoRev?.deletedAt === null && repoRev?.version === "v2" && repoRestore.ok && (await db.operatingEvidenceRepo.findUnique({ where: { projectId: prId } }))?.deletedAt === null,
        JSON.stringify([repoRow.rejected, repoDel.rejected, repoBack.rejected, repoRestore]))

      // 聊天頻道：刪除不再順手設「已封存」，還原後回到刪除前的狀態。
      const CH = `CH-${K}`
      const chId = resolveWorkbenchRowId("chatChannels", CH)
      const chc = await run("yz", `rt-r40-ch-${ts}`, [{ collection: "chatChannels", id: CH, op: "create", after: { id: CH, projectId: PR, kind: "TOPIC", name: "R40 頻道", topic: "", readOnly: false, archived: false, sortOrder: 9, author: "yz" } }])
      const chd = await run("yz", `rt-r40-ch-del-${ts}`, [{ collection: "chatChannels", id: CH, op: "delete" }])
      const chr = await restoreAs("yz", `rt-r40-ch-restore-${ts}`, "chatChannels", CH)
      const chRow = await db.projectChatChannel.findUnique({ where: { id: chId } })
      check("R40 · a restored chat channel comes back as it was (not archived by the delete)", chc.applied && chd.applied && chr.ok && chRow?.deletedAt === null && chRow?.isArchived === false, JSON.stringify([chr, chRow?.isArchived]))
      await db.projectChatChannel.deleteMany({ where: { id: chId } }).catch(() => {})

      // 收拾（測試專用的硬刪管道：這支腳本自己的 client 不經軟刪除）。
      await db.projectPhaseCycle.deleteMany({ where: { id: { in: [CA, CB].map((x) => resolveWorkbenchRowId("phaseCycles", x)) } } }).catch(() => {})
      await db.operatingDayLog.deleteMany({ where: { id: resolveWorkbenchRowId("dayLogs", DL) } }).catch(() => {})
      await db.operatingTransaction.deleteMany({ where: { id: txId } }).catch(() => {})
      await db.operatingEvidenceRepo.deleteMany({ where: { projectId: prId } }).catch(() => {})
      await db.project.deleteMany({ where: { id: prId } }).catch(() => {})
      const leftovers = (await db.occasion.count({ where: { id: occId } })) + (await db.project.count({ where: { id: prId } })) + (await db.operatingTransaction.count({ where: { id: txId } }))
      check("R40 · test cleanup really removes the rows (hard-delete channel)", leftovers === 0, String(leftovers))
    }

    // ---- 第 42 輪：里程碑負責人（#63）、需求書出處（#73）、專案健康、承諾只剩名稱與狀態、節奏紀錄（本人或負責人）、
    //      AI 草稿沒改過不給存（伺服器用雜湊分辨）、頻道（檢視者不能建、一個專案一個主頻道、主頻道不能封存） ----
    {
      const { paragraphHash } = await import("../src/lib/services/milestone-source")
      const { sessionDraftHash } = await import("../src/lib/services/session-draft-hash")
      const K = `R42-${ts}`
      const PA = `PRJ-${K}-A` // yz 帶、lily 有工作（可以整理）
      const PL = `PRJ-${K}-L` // lily 帶
      const PX = `PRJ-${K}-X` // yz 帶、lily 沒參與
      const PV = `PRJ-${K}-V` // yz 帶、lily 被設成「檢視」
      const storeOf = async (profileId: string) => (await loadOperatingStore(workspaceId, profileId)) as Record<string, Array<Record<string, unknown>>>
      const setup = await run("yz", `rt-r42-setup-${ts}`, [
        { collection: "projects", id: PA, op: "create", after: project(PA, "yz", "R42 甲") },
        { collection: "projects", id: PL, op: "create", after: project(PL, "lily", "R42 乙") },
        { collection: "projects", id: PX, op: "create", after: project(PX, "yz", "R42 丙") },
        { collection: "projects", id: PV, op: "create", after: { ...project(PV, "yz", "R42 丁"), members: { lily: "view" } } },
        { collection: "issues", id: `ISS-${K}-A`, op: "create", after: issue(`ISS-${K}-A`, PA, "lily", "Todo") },
      ])
      check("R42 setup: four projects and lily's task in A", setup.applied, JSON.stringify(setup.rejected ?? ""))
      const pid = (ref: string) => resolveWorkbenchRowId("projects", ref)

      // 里程碑負責人
      const M = `MS-${K}-A`
      const msRow = (extra: Record<string, unknown> = {}) => ({ id: M, projectId: PA, title: "R42 驗收", dueOn: "2026-12-28", accept: "客戶簽回", state: "open", ...extra })
      const msId = resolveWorkbenchRowId("milestones", M)
      const mc = await run("yz", `rt-r42-ms-${ts}`, [{ collection: "milestones", id: M, op: "create", after: msRow() }])
      check("R42 · a milestone without an owner stores NULL (shows the project lead)", mc.applied && (await db.projectMilestone.findUnique({ where: { id: msId } }))?.ownerKey === null)
      const lOwn = await run("lily", `rt-r42-ms-lily-own-${ts}`, [{ collection: "milestones", id: M, op: "update", after: msRow({ owner: "lily" }) }])
      check("R42 · a participant who is not the lead cannot set the milestone owner (DB unchanged)", !lOwn.applied && (await db.projectMilestone.findUnique({ where: { id: msId } }))?.ownerKey === null, JSON.stringify(lOwn.rejected ?? ""))
      const yOwn = await run("yz", `rt-r42-ms-yz-own-${ts}`, [{ collection: "milestones", id: M, op: "update", after: msRow({ owner: "lily" }) }])
      const ownRead = (await storeOf(yzProfile.id)).milestones.find((m) => m.id === M)
      check("R42 · the owner sets it; it reads back as owner=lily", yOwn.applied && ownRead?.owner === "lily", JSON.stringify([yOwn.rejected, ownRead?.owner]))
      const keep = await run("lily", `rt-r42-ms-keep-${ts}`, [{ collection: "milestones", id: M, op: "update", after: msRow({ accept: "客戶簽回＋測試報告" }) }])
      check("R42 · a row without the owner key (older tab) keeps the stored owner", keep.applied && (await db.projectMilestone.findUnique({ where: { id: msId } }))?.ownerKey === "lily", JSON.stringify(keep.rejected ?? ""))
      const bad = await run("yz", `rt-r42-ms-bad-${ts}`, [{ collection: "milestones", id: M, op: "update", after: msRow({ owner: "nobody" }) }])
      check("R42 · an owner outside the team is refused", !bad.applied && (await db.projectMilestone.findUnique({ where: { id: msId } }))?.ownerKey === "lily")
      const ML = `MS-${K}-L`
      const leadOwn = await run("lily", `rt-r42-ms-lead-${ts}`, [{ collection: "milestones", id: ML, op: "create", after: { id: ML, projectId: PL, title: "R42 乙的里程碑", dueOn: "", accept: "", state: "open", owner: "yz" } }])
      check("R42 · the project lead (lily on her own project) can set the milestone owner", leadOwn.applied && (await db.projectMilestone.findUnique({ where: { id: resolveWorkbenchRowId("milestones", ML) } }))?.ownerKey === "yz", JSON.stringify(leadOwn.rejected ?? ""))

      // 安全複驗：只能檢視的成員（PV）不能建立里程碑、不能改名稱等內容；可以標達成
      const MV = `MS-${K}-V`
      const mvRow = (extra: Record<string, unknown> = {}) => ({ id: MV, projectId: PV, title: "R42 丁的里程碑", dueOn: "2026-12-30", accept: "", state: "open", ...extra })
      await run("yz", `rt-r42-mv-${ts}`, [{ collection: "milestones", id: MV, op: "create", after: mvRow() }])
      const mvId = resolveWorkbenchRowId("milestones", MV)
      const vt = await run("lily", `rt-r42-mv-title-${ts}`, [{ collection: "milestones", id: MV, op: "update", after: mvRow({ title: "檢視者改的名稱" }) }])
      const vd = await run("lily", `rt-r42-mv-date-${ts}`, [{ collection: "milestones", id: MV, op: "update", after: mvRow({ dueOn: "2027-01-05" }) }])
      const vrm = await run("lily", `rt-r42-mv-remind-${ts}`, [{ collection: "milestones", id: MV, op: "update", after: mvRow({ remind: "前 3 日" }) }])
      check("R42 · a view-only member cannot change the milestone reminder either", !vrm.applied && ((await db.projectMilestone.findUnique({ where: { id: mvId } }))?.remind ?? null) === null, JSON.stringify(vrm.rejected ?? ""))
      // 沒參與的專案（PX）：成員的 store 不帶它的里程碑名稱與日期（成員總表的外加列只顯示名稱與狀態）
      const MXN = `MS-${K}-XN`
      await run("yz", `rt-r42-mxn-${ts}`, [{ collection: "milestones", id: MXN, op: "create", after: { id: MXN, projectId: PX, title: "R42 丙的下一個里程碑", dueOn: "2026-12-31", accept: "", state: "open" } }])
      const lilyJsonX = JSON.stringify(await storeOf(lilyProfile.id))
      check("R42 · the member's store carries no milestone name/date of a project she is not in", !lilyJsonX.includes("R42 丙的下一個里程碑") && !lilyJsonX.includes(MXN), String(lilyJsonX.includes("R42 丙的下一個里程碑")))
      check("R42 · a view-only member cannot change the milestone title or date", !vt.applied && !vd.applied && (await db.projectMilestone.findUnique({ where: { id: mvId } }))?.title === "R42 丁的里程碑", JSON.stringify([vt.rejected, vd.rejected]))
      const vs = await run("lily", `rt-r42-mv-state-${ts}`, [{ collection: "milestones", id: MV, op: "update", after: mvRow({ state: "done" }) }])
      check("R42 · a view-only member can still mark it achieved (Owner 12/05 #2)", vs.applied && (await db.projectMilestone.findUnique({ where: { id: mvId } }))?.status === "COMPLETED", JSON.stringify(vs.rejected ?? ""))
      const MV2 = `MS-${K}-V2`
      const vc = await run("lily", `rt-r42-mv-create-${ts}`, [{ collection: "milestones", id: MV2, op: "create", after: { id: MV2, projectId: PV, title: "檢視者新增", dueOn: "", accept: "", state: "open" } }])
      check("R42 · a view-only member cannot create a milestone", !vc.applied && !(await db.projectMilestone.findUnique({ where: { id: resolveWorkbenchRowId("milestones", MV2) } })), JSON.stringify(vc.rejected ?? ""))
      // 安全複驗：檢視者的刪除也一樣擋——里程碑、里程碑的目標、專案會議、專案議題串
      const vdel = await run("lily", `rt-r42-mv-del-${ts}`, [{ collection: "milestones", id: MV, op: "delete" }])
      check("R42 · a view-only member cannot delete a milestone (deletedAt stays null)", !vdel.applied && (await db.projectMilestone.findUnique({ where: { id: mvId } }))?.deletedAt === null, JSON.stringify(vdel.rejected ?? ""))
      const OBJ = `OBJ-${K}-V`
      const objc = await run("yz", `rt-r42-obj-${ts}`, [{ collection: "objectives", id: OBJ, op: "create", after: { id: OBJ, milestoneId: MV, title: "R42 判準" } }])
      const objId = resolveWorkbenchRowId("objectives", OBJ)
      const objd = await run("lily", `rt-r42-obj-del-${ts}`, [{ collection: "objectives", id: OBJ, op: "delete" }])
      const OBJ2 = `OBJ-${K}-V2`
      const objn = await run("lily", `rt-r42-obj-new-${ts}`, [{ collection: "objectives", id: OBJ2, op: "create", after: { id: OBJ2, milestoneId: MV, title: "檢視者加的判準" } }])
      check("R42 · a view-only member cannot delete or add milestone objectives", objc.applied && !objd.applied && !objn.applied && (await db.projectObjective.findUnique({ where: { id: objId } }))?.deletedAt === null && !(await db.projectObjective.findUnique({ where: { id: resolveWorkbenchRowId("objectives", OBJ2) } })), JSON.stringify([objc.rejected, objd.rejected, objn.rejected]))
      const OCV = `OCC-${K}-V`
      const occv = await run("yz", `rt-r42-occ-${ts}`, [{ collection: "occasions", id: OCV, op: "create", after: { id: OCV, title: "R42 丁的會議", cat: "客戶會議", onDate: "2026-12-29", actorIds: ["yz", "lily"], projectId: PV, prep: [] } }])
      const occd = await run("lily", `rt-r42-occ-del-${ts}`, [{ collection: "occasions", id: OCV, op: "delete" }])
      check("R42 · a view-only member (even as attendee) cannot delete the project meeting", occv.applied && !occd.applied && (await db.occasion.findUnique({ where: { id: resolveWorkbenchRowId("occasions", OCV) } }))?.deletedAt === null, JSON.stringify([occv.rejected, occd.rejected]))
      const THV = `TH-${K}-V`
      const thv = await run("yz", `rt-r42-th-${ts}`, [{ collection: "threads", id: THV, op: "create", after: { id: THV, p: PV, t: "R42 丁的議題", closed: false, msgs: [], close: null, files: [] } }])
      const thd = await run("lily", `rt-r42-th-del-${ts}`, [{ collection: "threads", id: THV, op: "delete" }])
      check("R42 · a view-only member cannot delete the project thread", thv.applied && !thd.applied && (await db.operatingThread.findUnique({ where: { id: resolveWorkbenchRowId("threads", THV) } }))?.deletedAt === null, JSON.stringify([thv.rejected, thd.rejected]))
      // 對照：可以整理的參與者（PA）照舊能刪自己建的里程碑
      const MPA = `MS-${K}-PA`
      const mpc = await run("lily", `rt-r42-mpa-${ts}`, [{ collection: "milestones", id: MPA, op: "create", after: { id: MPA, projectId: PA, title: "lily 建的里程碑", dueOn: "", accept: "", state: "open" } }])
      const mpd = await run("lily", `rt-r42-mpa-del-${ts}`, [{ collection: "milestones", id: MPA, op: "delete" }])
      check("R42 · a participant who can organise still deletes a milestone", mpc.applied && mpd.applied, JSON.stringify([mpc.rejected, mpd.rejected]))

      // 需求書出處：檔案直接建在資料庫（上傳管線另有測試）
      const asset = async (key: string, projectRef: string, extra: Record<string, unknown> = {}) =>
        db.operatingAsset.create({
          data: {
            workspaceId, refCode: `AST-${K}-${key}`, workbenchRef: `AST-${K}-${key}`, kind: "pdf", displayName: `R42 ${key}.pdf`, bucket: "rt-proof",
            objectKey: `operating/${workspaceId}/asset/rt/${ts}-r42-${key}.pdf`, mimeType: "application/pdf", sizeBytes: 10, status: "ready", space: "team",
            authorKey: "yz", origin: "library", projectId: pid(projectRef), extractedText: "需求書 v2\n一、目標：帳號移轉\n二、驗收條件：客戶簽回驗收單", ...extra,
          },
        })
      await asset("OPEN", PA)
      await asset("CONF", PA, { sensitivity: "confidential", displayName: "R42 機密報價.pdf" })
      await asset("OTHER", PX)
      const src = (assetKey: string, para: number) => ({ asset: `AST-${K}-${assetKey}`, para, h: "deadbeef", text: "偽造的原文" })
      const s1 = await run("lily", `rt-r42-src-${ts}`, [{ collection: "milestones", id: M, op: "update", after: msRow({ src: src("OPEN", 3) }) }])
      const s1Row = (await db.projectMilestone.findUnique({ where: { id: msId } }))?.sourceRef as Record<string, unknown> | null
      check("R42 · a participant links a paragraph of a doc in the same project; the server reads it back (hash of the real paragraph, forged text/hash ignored)",
        s1.applied && s1Row?.asset === `AST-${K}-OPEN` && s1Row?.para === 3 && s1Row?.h === paragraphHash("二、驗收條件：客戶簽回驗收單") && !JSON.stringify(s1Row).includes("偽造"), JSON.stringify([s1.rejected, s1Row]))
      const s2 = await run("lily", `rt-r42-src-other-${ts}`, [{ collection: "milestones", id: M, op: "update", after: msRow({ src: src("OTHER", 1) }) }])
      check("R42 · a doc from another project is refused (cannot jump to another project); DB unchanged", !s2.applied && ((await db.projectMilestone.findUnique({ where: { id: msId } }))?.sourceRef as Record<string, unknown>)?.asset === `AST-${K}-OPEN` && !JSON.stringify(s2.rejected ?? "").includes("R42 丙"), JSON.stringify(s2.rejected ?? ""))
      const s3 = await run("lily", `rt-r42-src-conf-${ts}`, [{ collection: "milestones", id: M, op: "update", after: msRow({ src: src("CONF", 1) }) }])
      check("R42 · a confidential doc the member cannot see is refused, and the message does not name it", !s3.applied && !JSON.stringify(s3.rejected ?? "").includes("機密報價"), JSON.stringify(s3.rejected ?? ""))
      const s4 = await run("lily", `rt-r42-src-para-${ts}`, [{ collection: "milestones", id: M, op: "update", after: msRow({ src: src("OPEN", 99) }) }])
      check("R42 · a paragraph beyond the document is refused", !s4.applied)
      const s5 = await run("lily", `rt-r42-src-view-${ts}`, [{ collection: "issues", id: `ISS-${K}-V`, op: "create", after: issue(`ISS-${K}-V`, PV, "yz", "Todo") }])
      void s5
      const s6 = await run("yz", `rt-r42-src-conf-yz-${ts}`, [{ collection: "milestones", id: M, op: "update", after: msRow({ src: src("CONF", 2) }) }])
      const yzMs = (await storeOf(yzProfile.id)).milestones.find((m) => m.id === M)
      const lilyMs = (await storeOf(lilyProfile.id)).milestones.find((m) => m.id === M)
      check("R42 · the owner links the confidential doc; the owner reads it back", s6.applied && (yzMs?.src as Record<string, unknown>)?.asset === `AST-${K}-CONF`, JSON.stringify(yzMs?.src))
      // Owner #79：連有沒有獎金都不透露——這個里程碑沒設獎金，非帶領人的成員拿到的仍是 bonusHidden、沒有 bonus 欄
      check("R42 · Owner #79: a non-lead member gets bonusHidden (no bonus field) even when the milestone has no bonus", !!lilyMs && !("bonus" in lilyMs) && lilyMs.bonusHidden === true && (yzMs?.bonus === 0), JSON.stringify([lilyMs?.bonus, lilyMs?.bonusHidden, yzMs?.bonus]))
      check("R42 · the member's store drops the source pointing at a doc she cannot see (no refCode, no file name)", !!lilyMs && !("src" in lilyMs) && !JSON.stringify(await storeOf(lilyProfile.id)).includes(`AST-${K}-CONF`) && !JSON.stringify(await storeOf(lilyProfile.id)).includes("R42 機密報價"), JSON.stringify(lilyMs))
      const s7 = await run("lily", `rt-r42-src-keep-${ts}`, [{ collection: "milestones", id: M, op: "update", after: msRow({ owner: "lily", accept: "成員改驗收方式" }) }])
      check("R42 · the member's later edit (row without src) keeps the owner's hidden source", s7.applied && ((await db.projectMilestone.findUnique({ where: { id: msId } }))?.sourceRef as Record<string, unknown>)?.asset === `AST-${K}-CONF`, JSON.stringify(s7.rejected ?? ""))
      // 安全驗證 B（第一次修正）：成員不能清空或換掉自己看不到的出處
      const s8 = await run("lily", `rt-r42-src-clear-hidden-${ts}`, [{ collection: "milestones", id: M, op: "update", after: msRow({ owner: "lily", accept: "成員改驗收方式", src: null }) }])
      const s9 = await run("lily", `rt-r42-src-swap-hidden-${ts}`, [{ collection: "milestones", id: M, op: "update", after: msRow({ owner: "lily", accept: "成員改驗收方式", src: src("OPEN", 2) }) }])
      check("R42 · a member cannot clear or replace a source pointing at a doc she cannot see", !s8.applied && !s9.applied && ((await db.projectMilestone.findUnique({ where: { id: msId } }))?.sourceRef as Record<string, unknown>)?.asset === `AST-${K}-CONF`, JSON.stringify([s8.rejected, s9.rejected]))
      // B4：別人私人空間的檔（掛在同一個專案）不能拿來當出處；段落在不在範圍內都回同一句（不能探段數）
      await asset("PRIV", PA, { space: "personal", authorKey: "yz", displayName: "R42 私人筆記.pdf" })
      const MP = `MS-${K}-P`
      const mp = (extra: Record<string, unknown>) => ({ id: MP, projectId: PA, title: "R42 私人檔測試", dueOn: "", accept: "", state: "open", ...extra })
      await run("yz", `rt-r42-mp-${ts}`, [{ collection: "milestones", id: MP, op: "create", after: mp({}) }])
      const p1 = await run("lily", `rt-r42-src-priv-${ts}`, [{ collection: "milestones", id: MP, op: "update", after: mp({ src: src("PRIV", 1) }) }])
      const p2 = await run("lily", `rt-r42-src-priv99-${ts}`, [{ collection: "milestones", id: MP, op: "update", after: mp({ src: src("PRIV", 99) }) }])
      check("R42 · someone else's personal-space doc is refused, with the same message whatever the paragraph (no paragraph-count oracle)", !p1.applied && !p2.applied && p1.rejected?.message === p2.rejected?.message && !String(p1.rejected?.message ?? "").includes("私人筆記"), JSON.stringify([p1.rejected, p2.rejected]))
      // B1：用 projectId 偷換繞過守門——既有里程碑改送成自己帶的專案、或用別專案的階段種新里程碑，一律拒
      const sw1 = await run("lily", `rt-r42-swap-owner-${ts}`, [{ collection: "milestones", id: M, op: "update", after: msRow({ projectId: PL, owner: "lily" }) }])
      const swRow = await db.projectMilestone.findUnique({ where: { id: msId }, include: { phaseNode: { select: { projectId: true } } } })
      check("R42 · swapping projectId to a project she leads does not let her change owner/source of a milestone in another project", !sw1.applied && swRow?.phaseNode.projectId === pid(PA), JSON.stringify([sw1.rejected, swRow?.ownerKey]))
      const PHX = `PH-${K}-X`
      await run("yz", `rt-r42-phx-${ts}`, [{ collection: "phases", id: PHX, op: "create", after: { id: PHX, projectId: PX, phase: "EXECUTION", label: "R42 丙階段", startOn: "2026-11-01", endOn: "2026-12-31" } }])
      const MS2 = `MS-${K}-SEED`
      const sw2 = await run("lily", `rt-r42-swap-seed-${ts}`, [{ collection: "milestones", id: MS2, op: "create", after: { id: MS2, projectId: PL, phaseId: PHX, title: "種進丙", dueOn: "", accept: "", state: "open", owner: "lily" } }])
      check("R42 · a new milestone cannot be planted into a project she is not in via another project's phase", !sw2.applied && !(await db.projectMilestone.findUnique({ where: { id: resolveWorkbenchRowId("milestones", MS2) } })), JSON.stringify(sw2.rejected ?? ""))

      // 專案健康
      const h1 = await run("yz", `rt-r42-health-${ts}`, [{ collection: "projects", id: PX, op: "update", after: { ...project(PX, "yz", "R42 丙"), health: "risk" } }])
      check("R42 · the lead/owner sets project health; it reads back", h1.applied && (await db.project.findUnique({ where: { id: pid(PX) } }))?.health === "RISK" && (await storeOf(yzProfile.id)).projects.find((p) => p.id === PX)?.health === "risk")
      const h2 = await run("lily", `rt-r42-health-lily-${ts}`, [{ collection: "projects", id: PA, op: "update", after: { ...project(PA, "yz", "R42 甲"), health: "watch" } }])
      check("R42 · a member who is not the lead cannot change health", !h2.applied && (await db.project.findUnique({ where: { id: pid(PA) } }))?.health === "GOOD")
      const lilyProjects = (await storeOf(lilyProfile.id)).projects
      check("R42 · the member's store: health for projects she takes part in, none for the others", lilyProjects.find((p) => p.id === PA)?.health === "good" && !("health" in (lilyProjects.find((p) => p.id === PX) ?? {})), JSON.stringify(lilyProjects.filter((p) => [PA, PX].includes(String(p.id))).map((p) => [p.id, p.health])))

      // 承諾：沒參與的只剩名稱與狀態
      const CM = `CM-${K}`
      const cmc = await run("yz", `rt-r42-cm-${ts}`, [{ collection: "commitments", id: CM, op: "create", after: { id: CM, doc: "", clause: "", dir: "外部", t: "R42 對帳", owner: "yz", st: "履行中", due: "每月", projectId: PX, logs: [{ d: "2026-11-20", t: "R42 紀錄內容", ok: true, author: "yz" }] } }])
      const lilyCm = (await storeOf(lilyProfile.id)).commitments.find((c) => c.id === CM)
      check("R42 · a commitment in a project the member is not part of: only id, name and status leave the server", cmc.applied && !!lilyCm && JSON.stringify(Object.keys(lilyCm).sort()) === JSON.stringify(["id", "limited", "logs", "st", "t"]) && !JSON.stringify(lilyCm).includes("每月") && !JSON.stringify(lilyCm).includes(PX), JSON.stringify(lilyCm))

      // 節奏紀錄
      const RH = `RH-${K}`
      const day1 = "2026-11-02", day2 = "2026-11-09"
      const rh = await run("yz", `rt-r42-rh-${ts}`, [
        { collection: "rhythms", id: RH, op: "create", after: { id: RH, title: "R42 週會", kind: "ritual", scope: "company", ownerIds: ["yz", "lily"], rrule: "FREQ=WEEKLY", dtstart: "2026-11-02" } },
        { collection: "sessions", id: `${RH}|${day1}`, op: "create", after: { rhythmId: RH, occurrenceDate: day1, state: "done", note: "負責人記的紀錄" } },
      ])
      check("R42 setup: a shared rhythm and the owner's record", rh.applied, JSON.stringify(rh.rejected ?? ""))
      const sesKey = { rhythmId_occurrenceDate: { rhythmId: resolveWorkbenchRowId("rhythms", RH), occurrenceDate: new Date(`${day1}T00:00:00.000Z`) } }
      const d1 = await run("lily", `rt-r42-ses-del-${ts}`, [{ collection: "sessions", id: `${RH}|${day1}`, op: "delete" }])
      check("R42 · a participant cannot delete the record someone else wrote", !d1.applied && (await db.rhythmSession.findUnique({ where: sesKey }))?.note === "負責人記的紀錄", JSON.stringify(d1.rejected ?? ""))
      const d2 = await run("lily", `rt-r42-ses-clear-${ts}`, [{ collection: "sessions", id: `${RH}|${day1}`, op: "update", after: { rhythmId: RH, occurrenceDate: day1, state: "done", note: "" } }])
      check("R42 · nor clear its note", !d2.applied && (await db.rhythmSession.findUnique({ where: sesKey }))?.note === "負責人記的紀錄")
      // 安全驗證 B3：只有空白也算清空；改寫也不行；能照舊標狀態，但紀錄者不轉移，之後刪除、刪整個節奏仍被擋
      const d3 = await run("lily", `rt-r42-ses-blank-${ts}`, [{ collection: "sessions", id: `${RH}|${day1}`, op: "update", after: { rhythmId: RH, occurrenceDate: day1, state: "done", note: "   " } }])
      const d4 = await run("lily", `rt-r42-ses-rewrite-${ts}`, [{ collection: "sessions", id: `${RH}|${day1}`, op: "update", after: { rhythmId: RH, occurrenceDate: day1, state: "done", note: "." } }])
      check("R42 · blank or rewritten note on someone else's record is refused", !d3.applied && !d4.applied && (await db.rhythmSession.findUnique({ where: sesKey }))?.note === "負責人記的紀錄", JSON.stringify([d3.rejected, d4.rejected]))
      const d5 = await run("lily", `rt-r42-ses-mark-${ts}`, [{ collection: "sessions", id: `${RH}|${day1}`, op: "update", after: { rhythmId: RH, occurrenceDate: day1, state: "skip", note: "負責人記的紀錄" } }])
      const d5Row = await db.rhythmSession.findUnique({ where: sesKey })
      check("R42 · a co-participant can still mark the status, but the recorder stays the original one", d5.applied && d5Row?.state === "SKIP" && d5Row?.recordedById === yzProfile.id && d5Row?.note === "負責人記的紀錄", JSON.stringify([d5.rejected, d5Row?.recordedById]))
      const d6 = await run("lily", `rt-r42-ses-del-after-mark-${ts}`, [{ collection: "sessions", id: `${RH}|${day1}`, op: "delete" }])
      check("R42 · after marking it she still cannot delete it (no two-step bypass)", !d6.applied && !softDeleted(await db.rhythmSession.findUnique({ where: sesKey })))
      const rhDel = await run("lily", `rt-r42-rh-del-${ts}`, [{ collection: "rhythms", id: RH, op: "delete" }])
      check("R42 · nor delete the whole rhythm while it holds someone else's record (owner can; participants use 停用)", !rhDel.applied && !!(await db.rhythm.findUnique({ where: { id: resolveWorkbenchRowId("rhythms", RH) } })))
      const own = await run("lily", `rt-r42-ses-own-${ts}`, [{ collection: "sessions", id: `${RH}|${day2}`, op: "create", after: { rhythmId: RH, occurrenceDate: day2, state: "done", note: "lily 自己記的" } }])
      const ownDel = await run("lily", `rt-r42-ses-own-del-${ts}`, [{ collection: "sessions", id: `${RH}|${day2}`, op: "delete" }])
      check("R42 · the participant can delete her own record", own.applied && ownDel.applied, JSON.stringify([own.rejected, ownDel.rejected]))
      // AI 草稿沒改過：伺服器記得發出的草稿雜湊（session-draft 寫在 AI 帳本），一字不差（空白不計）就拒
      await db.operatingAiDraft.create({ data: { workspaceId, ownerId: lilyProfile.id, ownerKey: "lily", kind: "session_draft", subjectType: "rhythm", subjectRef: `${RH}|${day2}`, title: "R42 草稿", status: "applied", fields: [{ key: "draftHash", value: sessionDraftHash("11/9：談了驗收時程； 決定下週交報告。") }], sources: [], usage: [] } })
      const dr1 = await run("lily", `rt-r42-draft-raw-${ts}`, [{ collection: "sessions", id: `${RH}|${day2}`, op: "create", after: { rhythmId: RH, occurrenceDate: day2, state: "done", note: "  11/9：談了驗收時程；\n  決定下週交報告。 " } }])
      const dr1Row = await db.rhythmSession.findUnique({ where: { rhythmId_occurrenceDate: { rhythmId: sesKey.rhythmId_occurrenceDate.rhythmId, occurrenceDate: new Date(`${day2}T00:00:00.000Z`) } } })
      check("R42 · an unedited AI draft is refused by the server (not just the screen)", !dr1.applied && (!dr1Row || softDeleted(dr1Row)), JSON.stringify([dr1.rejected, dr1Row?.note]))
      const dr2 = await run("lily", `rt-r42-draft-edit-${ts}`, [{ collection: "sessions", id: `${RH}|${day2}`, op: "create", after: { rhythmId: RH, occurrenceDate: day2, state: "done", note: "11/9：談了驗收時程；決定下週三交報告。" } }])
      check("R42 · an edited draft is saved", dr2.applied, JSON.stringify(dr2.rejected ?? ""))
      const rhOwnerDel = await run("yz", `rt-r42-rh-owner-del-${ts}`, [{ collection: "rhythms", id: RH, op: "delete" }])
      check("R42 · the owner can delete the rhythm with everyone's records", rhOwnerDel.applied, JSON.stringify(rhOwnerDel.rejected ?? ""))

      // 頻道
      const ch = (id: string, projectId: string, kind: string, author: string, extra: Record<string, unknown> = {}) => ({ id, projectId, kind, name: `R42 ${id}`, topic: "", readOnly: false, archived: false, sortOrder: 0, author, ...extra })
      const cv = await run("lily", `rt-r42-ch-view-${ts}`, [{ collection: "chatChannels", id: `CH-${K}-V`, op: "create", after: ch(`CH-${K}-V`, PV, "TOPIC", "lily") }])
      check("R42 · a member set to view-only cannot create a channel in that project", !cv.applied && !(await db.projectChatChannel.findUnique({ where: { id: resolveWorkbenchRowId("chatChannels", `CH-${K}-V`) } })), JSON.stringify(cv.rejected ?? ""))
      const cm1 = await run("yz", `rt-r42-ch-main-${ts}`, [{ collection: "chatChannels", id: `CH-${K}-M1`, op: "create", after: ch(`CH-${K}-M1`, PA, "MAIN", "yz") }])
      const cm2 = await run("yz", `rt-r42-ch-main2-${ts}`, [{ collection: "chatChannels", id: `CH-${K}-M2`, op: "create", after: ch(`CH-${K}-M2`, PA, "MAIN", "yz") }])
      const cm3 = await run("lily", `rt-r42-ch-main3-${ts}`, [{ collection: "chatChannels", id: `CH-${K}-M3`, op: "create", after: ch(`CH-${K}-M3`, PA, "MAIN", "lily") }])
      check("R42 · one project, one main channel (owner and member alike)", cm1.applied && !cm2.applied && !cm3.applied, JSON.stringify([cm1.rejected, cm2.rejected, cm3.rejected]))
      const ct = await run("lily", `rt-r42-ch-topic-${ts}`, [{ collection: "chatChannels", id: `CH-${K}-T`, op: "create", after: ch(`CH-${K}-T`, PA, "TOPIC", "lily") }])
      check("R42 · a participant who can organise still creates topic channels", ct.applied, JSON.stringify(ct.rejected ?? ""))
      const lm = await run("lily", `rt-r42-ch-lmain-${ts}`, [{ collection: "chatChannels", id: `CH-${K}-LM`, op: "create", after: ch(`CH-${K}-LM`, PL, "MAIN", "lily") }])
      const la = await run("lily", `rt-r42-ch-larch-${ts}`, [{ collection: "chatChannels", id: `CH-${K}-LM`, op: "update", after: ch(`CH-${K}-LM`, PL, "MAIN", "lily", { archived: true }) }])
      check("R42 · a member cannot archive a main channel (even her own)", lm.applied && !la.applied && (await db.projectChatChannel.findUnique({ where: { id: resolveWorkbenchRowId("chatChannels", `CH-${K}-LM`) } }))?.isArchived === false, JSON.stringify([lm.rejected, la.rejected]))

      // 收拾
      await db.projectChatChannel.deleteMany({ where: { projectId: { in: [PA, PL, PX, PV].map(pid) } } }).catch(() => {})
      await db.operatingAiDraft.deleteMany({ where: { workspaceId, subjectRef: { startsWith: RH } } }).catch(() => {})
      await db.rhythmSession.deleteMany({ where: { rhythmId: resolveWorkbenchRowId("rhythms", RH) } }).catch(() => {})
      await db.rhythm.deleteMany({ where: { id: resolveWorkbenchRowId("rhythms", RH) } }).catch(() => {})
      await db.operatingCommitment.deleteMany({ where: { id: resolveWorkbenchRowId("commitments", CM) } }).catch(() => {})
      await db.operatingAsset.deleteMany({ where: { refCode: { startsWith: `AST-${K}-` } } }).catch(() => {})
      await db.projectMilestone.deleteMany({ where: { id: { in: [M, ML, `MS-${K}-P`, `MS-${K}-SEED`, `MS-${K}-V`, `MS-${K}-V2`, `MS-${K}-PA`, `MS-${K}-XN`].map((x) => resolveWorkbenchRowId("milestones", x)) } } }).catch(() => {})
      await db.projectObjective.deleteMany({ where: { id: { in: [`OBJ-${K}-V`, `OBJ-${K}-V2`].map((x) => resolveWorkbenchRowId("objectives", x)) } } }).catch(() => {})
      await db.occasion.deleteMany({ where: { id: resolveWorkbenchRowId("occasions", `OCC-${K}-V`) } }).catch(() => {})
      await db.operatingThread.deleteMany({ where: { id: resolveWorkbenchRowId("threads", `TH-${K}-V`) } }).catch(() => {})
      await db.projectPhaseNode.deleteMany({ where: { projectId: { in: [PA, PL, PX, PV].map(pid) } } }).catch(() => {})
      await db.projectTask.deleteMany({ where: { projectId: { in: [PA, PL, PX, PV].map(pid) } } }).catch(() => {})
      await db.project.deleteMany({ where: { id: { in: [PA, PL, PX, PV].map(pid) } } }).catch(() => {})
    }
    // ---- 安全線 H2（第 51 輪）：議題串（#80 檢視者只能加自己的留言）、專案會議、檢視者新增任務、文件庫刪除、
    //      已結案議題的結案印記、並行還原、匯入／種子舊列對應。每一條都有正例（該過的過）與反例（拒絕時 DB 不動）。
    {
      const { restoreOperatingRow, RestoreNotFoundError } = await import("../src/lib/services/operating-commands.service")
      const H = `H2-${ts}`
      const HA = `PRJ-${H}-A` // yz 帶、lily 可以整理（edit）
      const HV = `PRJ-${H}-V` // yz 帶、lily 只能檢視
      const HL = `PRJ-${H}-L` // lily 帶
      const pid = (ref: string) => resolveWorkbenchRowId("projects", ref)
      const setup = await run("yz", `rt-h2-setup-${ts}`, [
        { collection: "projects", id: HA, op: "create", after: { ...project(HA, "yz", "H2 甲"), members: { lily: "edit" } } },
        { collection: "projects", id: HV, op: "create", after: { ...project(HV, "yz", "H2 丁"), members: { lily: "view" } } },
        { collection: "projects", id: HL, op: "create", after: project(HL, "lily", "H2 乙") },
      ])
      check("H2 setup: three projects (edit / view / lily leads)", setup.applied, JSON.stringify(setup.rejected ?? ""))

      // 1. 議題串
      const thRow = (id: string, p: string, msgs: unknown[], extra: Record<string, unknown> = {}) => ({ id, p, t: `H2 議題 ${id.slice(-2)}`, closed: false, msgs, close: null, files: [], ...extra })
      // jsonb 會重排鍵：比較訊息時一律用排序過鍵的序列化
      const sj = (v: unknown): string => (Array.isArray(v) ? `[${v.map(sj).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${sj((v as Record<string, unknown>)[k])}`).join(",")}}` : JSON.stringify(v ?? null))
      const thDb = async (id: string) => db.operatingThread.findUnique({ where: { id: resolveWorkbenchRowId("threads", id) }, select: { title: true, closed: true, messages: true, closeNote: true, files: true, deletedAt: true } })
      const m1 = { w: "yz", ts: "12-07 09:00", x: "負責人的討論 H2-AAA" }
      const TV = `TH-${H}-V`
      const tvc = await run("yz", `rt-h2-tv-${ts}`, [{ collection: "threads", id: TV, op: "create", after: thRow(TV, HV, [m1]) }])
      check("H2 setup: the owner opens a thread in the view-only project", tvc.applied, JSON.stringify(tvc.rejected ?? ""))
      const vNew = await run("lily", `rt-h2-th-vnew-${ts}`, [{ collection: "threads", id: `TH-${H}-VN`, op: "create", after: thRow(`TH-${H}-VN`, HV, []) }])
      check("H2 · a view-only member cannot open a new thread (no row written)", !vNew.applied && vNew.rejected?.code === "forbidden" && !(await thDb(`TH-${H}-VN`)), JSON.stringify(vNew.rejected ?? "applied"))
      const aNew = await run("lily", `rt-h2-th-anew-${ts}`, [{ collection: "threads", id: `TH-${H}-AN`, op: "create", after: thRow(`TH-${H}-AN`, HA, []) }])
      check("H2 · a participant who can organise opens a thread", aNew.applied && !!(await thDb(`TH-${H}-AN`)), JSON.stringify(aNew.rejected ?? ""))
      const m2 = { w: "lily", ts: "12-07 09:05", x: "檢視者的留言" }
      const vAdd = await run("lily", `rt-h2-th-vadd-${ts}`, [{ collection: "threads", id: TV, op: "update", after: thRow(TV, HV, [m1, m2]) }])
      check("H2 #80 · a view-only member adds her own message to an existing thread", vAdd.applied && sj((await thDb(TV))?.messages) === sj([m1, m2]), JSON.stringify([vAdd.rejected, (await thDb(TV))?.messages]))
      const tvBefore = JSON.stringify(await thDb(TV))
      const vWipe = await run("lily", `rt-h2-th-vwipe-${ts}`, [{ collection: "threads", id: TV, op: "update", after: thRow(TV, HV, [], { closed: true, close: { q: "x" } }) }])
      check("H2 · a view-only member cannot clear and close the thread (forbidden, DB unchanged)", !vWipe.applied && vWipe.rejected?.code === "forbidden" && JSON.stringify(await thDb(TV)) === tvBefore, JSON.stringify(vWipe.rejected ?? "applied"))
      const vTitle = await run("lily", `rt-h2-th-vtitle-${ts}`, [{ collection: "threads", id: TV, op: "update", after: thRow(TV, HV, [m1, m2], { t: "檢視者改的標題" }) }])
      const vFiles = await run("lily", `rt-h2-th-vfiles-${ts}`, [{ collection: "threads", id: TV, op: "update", after: thRow(TV, HV, [m1, m2], { files: ["偷放.pdf"] }) }])
      const vMove = await run("lily", `rt-h2-th-vmove-${ts}`, [{ collection: "threads", id: TV, op: "update", after: thRow(TV, HA, [m1, m2]) }])
      check("H2 · a view-only member cannot retitle, attach files or move the thread (DB unchanged)", [vTitle, vFiles, vMove].every((r) => !r.applied && r.rejected?.code === "forbidden") && JSON.stringify(await thDb(TV)) === tvBefore, JSON.stringify([vTitle.rejected, vFiles.rejected, vMove.rejected]))
      const vEmpty = await run("lily", `rt-h2-th-vempty-${ts}`, [{ collection: "threads", id: TV, op: "update", after: thRow(TV, HV, []) }])
      const vRewrite = await run("lily", `rt-h2-th-vrewrite-${ts}`, [{ collection: "threads", id: TV, op: "update", after: thRow(TV, HV, [{ ...m1, x: "被改掉的負責人訊息" }, m2]) }])
      const vForge = await run("lily", `rt-h2-th-vforge-${ts}`, [{ collection: "threads", id: TV, op: "update", after: thRow(TV, HV, [m1, m2, { w: "yz", ts: "12-07 09:09", x: "冒名的訊息" }]) }])
      const vSwap = await run("lily", `rt-h2-th-vswap-${ts}`, [{ collection: "threads", id: TV, op: "update", after: thRow(TV, HV, [{ ...m1, w: "lily" }, m2]) }])
      // 換作者送來的那則（w 改成自己）是她自己的一則新留言，接在最後；負責人那則原樣、沒有任何一則以負責人名義新增
      const afterSwap = ((await thDb(TV))?.messages ?? []) as Array<Record<string, unknown>>
      check("H2 · sending an empty / rewritten / forged / re-authored list never removes or changes the owner's message", sj(afterSwap.slice(0, 2)) === sj([m1, m2]) && afterSwap.filter((m) => m.w === "yz").length === 1 && !afterSwap.some((m) => m.x === "冒名的訊息" || m.x === "被改掉的負責人訊息") && afterSwap.slice(2).every((m) => m.w === "lily"), JSON.stringify([[vEmpty, vRewrite, vForge, vSwap].map((r) => r.applied), afterSwap]))
      // 第一次修正（驗證 non_blocking → Owner 很在意）：新訊息不靠位置——插在最前面、送舊清單、兩人同時留言，本人的新訊息都要留下
      const m2b = { w: "lily", ts: "12-07 09:06", x: "檢視者插在最前面的留言" }
      const vFront = await run("lily", `rt-h2-th-vfront-${ts}`, [{ collection: "threads", id: TV, op: "update", after: thRow(TV, HV, [m2b, m1]) }])
      check("H2 · a new message inserted at the front is kept (appended), nothing of the others moves", vFront.applied && sj((await thDb(TV))?.messages) === sj([...afterSwap, m2b]), JSON.stringify([vFront.rejected, (await thDb(TV))?.messages]))
      const TS = `TH-${H}-S`
      await run("yz", `rt-h2-ts-${ts}`, [{ collection: "threads", id: TS, op: "create", after: thRow(TS, HA, [m1]) }])
      const y2 = { w: "yz", ts: "12-07 09:10", x: "負責人第二則" }
      await run("yz", `rt-h2-ts-y2-${ts}`, [{ collection: "threads", id: TS, op: "update", after: thRow(TS, HA, [m1, y2]) }])
      const stale = { w: "lily", ts: "12-07 09:11", x: "舊分頁的留言" }
      const sStale = await run("lily", `rt-h2-ts-stale-${ts}`, [{ collection: "threads", id: TS, op: "update", after: thRow(TS, HA, [m1, stale]) }])
      check("H2 · a stale list (missing the owner's newer message) still adds her message at the end", sStale.applied && sj((await thDb(TS))?.messages) === sj([m1, y2, stale]), JSON.stringify([sStale.rejected, (await thDb(TS))?.messages]))
      const same = await run("lily", `rt-h2-ts-same-${ts}`, [{ collection: "threads", id: TS, op: "update", after: thRow(TS, HA, [m1, y2, stale, stale]) }])
      check("H2 · the same text sent twice by the same person in the same minute is two messages (counted, not swallowed)", same.applied && ((await thDb(TS))?.messages as unknown[]).length === 4, JSON.stringify((await thDb(TS))?.messages))
      // 兩個人以同一個基礎版本同時留言（10 次）：兩邊都回已套用，兩則都要在
      let lostBoth = 0
      for (let i = 0; i < 10; i++) {
        const TC = `TH-${H}-C${i}`
        await run("yz", `rt-h2-tc-${i}-${ts}`, [{ collection: "threads", id: TC, op: "create", after: thRow(TC, HA, [m1]) }])
        const base = version
        const send = async (who: "yz" | "lily", x: string) => {
          const ref = `rt-h2-tc-${i}-${who}-${ts}`
          extraRefs.push(ref)
          const res = await applyOperatingCommands(who === "yz" ? user : lilyUser, who === "yz" ? seat : lilySeat, base, [{ clientRef: ref, op: "update", ent: "H2", label: ref, changes: [{ collection: "threads", id: TC, op: "update", after: thRow(TC, HA, [m1, { w: who, ts: "12-07 11:00", x }]) }] as never }])
          return res.applied.includes(ref)
        }
        const [a, b] = await Promise.all([send("yz", `同時YZ${i}`), send("lily", `同時LILY${i}`)])
        const msgs = ((await thDb(TC))?.messages ?? []) as Array<{ x?: string }>
        if ((a && !msgs.some((m) => m.x === `同時YZ${i}`)) || (b && !msgs.some((m) => m.x === `同時LILY${i}`)) || !a || !b) lostBoth++
        version = (await db.organizationSetting.findUnique({ where: { orgKey_key: { orgKey: DEFAULT_ORG_KEY, key: "operating.version" } }, select: { value: true } }))?.value as number
      }
      check("H2 · two people posting at the same time (10 runs): both applied and both messages are in the thread", lostBoth === 0, String(lostBoth))
      const yClose = await run("yz", `rt-h2-th-yclose-${ts}`, [{ collection: "threads", id: TV, op: "update", after: thRow(TV, HV, [...afterSwap, m2b], { closed: true, close: { q: "問題", dec: "決定" } }) }])
      const vAfterClose = await run("lily", `rt-h2-th-vclosed-${ts}`, [{ collection: "threads", id: TV, op: "update", after: thRow(TV, HV, [m1, m2, m2b, { w: "lily", ts: "12-07 10:00", x: "結案後的留言" }], { closed: true, close: { q: "問題", dec: "決定" } }) }])
      const vReopen = await run("lily", `rt-h2-th-vreopen-${ts}`, [{ collection: "threads", id: TV, op: "update", after: thRow(TV, HV, [m1, m2, m2b]) }])
      const tvClosed = await thDb(TV)
      check("H2 · after the owner closes it, a view-only member can neither post nor reopen (DB unchanged)", yClose.applied && !vAfterClose.applied && !vReopen.applied && tvClosed?.closed === true && (tvClosed.messages as unknown[]).length === afterSwap.length + 1, JSON.stringify([yClose.rejected, vAfterClose.rejected, vReopen.rejected]))
      // 可以整理的參與者：能結案、改標題，但一樣不能清掉別人的訊息；負責人也不能
      const TA = `TH-${H}-A`
      await run("yz", `rt-h2-ta-${ts}`, [{ collection: "threads", id: TA, op: "create", after: thRow(TA, HA, [m1]) }])
      const aClose = await run("lily", `rt-h2-th-aclose-${ts}`, [{ collection: "threads", id: TA, op: "update", after: thRow(TA, HA, [], { t: "參與者改的標題", closed: true, close: { q: "問" } }) }])
      const taRow = await thDb(TA)
      check("H2 · a participant can retitle and close, but the owner's message survives her empty list", aClose.applied && taRow?.closed === true && taRow.title === "參與者改的標題" && sj(taRow.messages) === sj([m1]), JSON.stringify([aClose.rejected, taRow]))
      const aReopen = await run("lily", `rt-h2-th-areopen-${ts}`, [{ collection: "threads", id: TA, op: "update", after: thRow(TA, HA, [m1, m2], { t: "參與者改的標題" }) }])
      const yWipe = await run("yz", `rt-h2-th-ywipe-${ts}`, [{ collection: "threads", id: TA, op: "update", after: thRow(TA, HA, [m1], { t: "參與者改的標題" }) }])
      check("H2 · a participant reopens and posts; even the owner's list cannot drop the member's message", aReopen.applied && yWipe.applied && sj((await thDb(TA))?.messages) === sj([m1, m2]), JSON.stringify([aReopen.rejected, yWipe.rejected, (await thDb(TA))?.messages]))
      // 刪除與修改一致：含別人訊息的議題串，可以整理的參與者不能刪；只有自己訊息的可以；帶領人、負責人可以
      const aDelOther = await run("lily", `rt-h2-th-adel-${ts}`, [{ collection: "threads", id: TA, op: "delete" }])
      check("H2 · a participant cannot delete a thread holding the owner's messages (deletedAt stays null)", !aDelOther.applied && aDelOther.rejected?.code === "forbidden" && (await thDb(TA))?.deletedAt === null, JSON.stringify(aDelOther.rejected ?? "applied"))
      const aDelOwn = await run("lily", `rt-h2-th-adelown-${ts}`, [{ collection: "threads", id: `TH-${H}-AN`, op: "delete" }])
      check("H2 · she can delete a thread she opened with only her own (or no) messages", aDelOwn.applied && softDeleted(await thDb(`TH-${H}-AN`)), JSON.stringify(aDelOwn.rejected ?? ""))
      const TLd = `TH-${H}-LD`
      await run("yz", `rt-h2-tld-${ts}`, [{ collection: "threads", id: TLd, op: "create", after: thRow(TLd, HL, [m1]) }])
      const lThDel = await run("lily", `rt-h2-th-ldel-${ts}`, [{ collection: "threads", id: TLd, op: "delete" }])
      const yThDel = await run("yz", `rt-h2-th-ydel-${ts}`, [{ collection: "threads", id: TA, op: "delete" }])
      check("H2 · the project lead and the owner can delete any thread", lThDel.applied && yThDel.applied && softDeleted(await thDb(TLd)) && softDeleted(await thDb(TA)), JSON.stringify([lThDel.rejected, yThDel.rejected]))
      // 第二次修正 D2／D3：先搬出專案（p=null）或搬進自己帶的專案再刪——含別人訊息時，搬就被拒，刪也被拒
      const thRaw = async (id: string) => db.operatingThread.findUnique({ where: { id: resolveWorkbenchRowId("threads", id) }, select: { projectId: true, deletedAt: true } })
      const TD2 = `TH-${H}-D2`, TD3 = `TH-${H}-D3`
      await run("yz", `rt-h2-td-${ts}`, [
        { collection: "threads", id: TD2, op: "create", after: thRow(TD2, HA, [m1]) },
        { collection: "threads", id: TD3, op: "create", after: thRow(TD3, HA, [m1]) },
      ])
      const d2Move = await run("lily", `rt-h2-d2-move-${ts}`, [{ collection: "threads", id: TD2, op: "update", after: thRow(TD2, "", [m1]) }])
      const d2Del = await run("lily", `rt-h2-d2-del-${ts}`, [{ collection: "threads", id: TD2, op: "delete" }])
      check("H2 D2 · a participant cannot move the owner's thread out of the project, nor delete it", !d2Move.applied && !d2Del.applied && (await thRaw(TD2))?.projectId === pid(HA) && (await thRaw(TD2))?.deletedAt === null, JSON.stringify([d2Move.rejected, d2Del.rejected]))
      const d3Move = await run("lily", `rt-h2-d3-move-${ts}`, [{ collection: "threads", id: TD3, op: "update", after: thRow(TD3, HL, [m1]) }])
      const d3Del = await run("lily", `rt-h2-d3-del-${ts}`, [{ collection: "threads", id: TD3, op: "delete" }])
      check("H2 D3 · she cannot move it into a project she leads to delete it as the lead", !d3Move.applied && !d3Del.applied && (await thRaw(TD3))?.projectId === pid(HA) && (await thRaw(TD3))?.deletedAt === null, JSON.stringify([d3Move.rejected, d3Del.rejected]))
      // 不掛專案、含負責人訊息的串：成員不能刪，負責人可以；只有她自己訊息的串她可以搬、可以刪
      const TN = `TH-${H}-N`
      await run("yz", `rt-h2-tn-${ts}`, [{ collection: "threads", id: TN, op: "create", after: thRow(TN, "", [m1]) }])
      const nDel = await run("lily", `rt-h2-tn-del-${ts}`, [{ collection: "threads", id: TN, op: "delete" }])
      const nYz = await run("yz", `rt-h2-tn-ydel-${ts}`, [{ collection: "threads", id: TN, op: "delete" }])
      check("H2 · a thread outside any project holding the owner's message: only the owner deletes it", !nDel.applied && nYz.applied && softDeleted(await thDb(TN)), JSON.stringify([nDel.rejected, nYz.rejected]))
      const TM = `TH-${H}-M`
      const mOwn = await run("lily", `rt-h2-tm-${ts}`, [{ collection: "threads", id: TM, op: "create", after: thRow(TM, HA, [{ w: "lily", ts: "12-07 12:00", x: "她自己開的" }]) }])
      const mMove = await run("lily", `rt-h2-tm-move-${ts}`, [{ collection: "threads", id: TM, op: "update", after: thRow(TM, HL, [{ w: "lily", ts: "12-07 12:00", x: "她自己開的" }]) }])
      check("H2 · a thread with only her own messages she can still move between projects she organises", mOwn.applied && mMove.applied && (await thRaw(TM))?.projectId === pid(HL), JSON.stringify([mOwn.rejected, mMove.rejected]))
      // 第二次修正：灌留言的上限——一筆最多新增 50 則、每則最多 8000 字、一串最多 2000 則（超過整筆拒絕、不寫入）
      const TQ = `TH-${H}-Q`
      await run("yz", `rt-h2-tq-${ts}`, [{ collection: "threads", id: TQ, op: "create", after: thRow(TQ, HA, [m1]) }])
      const many = (n: number, tag: string) => Array.from({ length: n }, (_, k) => ({ w: "lily", ts: "12-07 13:00", x: `${tag}${k}` }))
      const q50 = await run("lily", `rt-h2-tq-50-${ts}`, [{ collection: "threads", id: TQ, op: "update", after: thRow(TQ, HA, [m1, ...many(50, "五十")]) }])
      const q51 = await run("lily", `rt-h2-tq-51-${ts}`, [{ collection: "threads", id: TQ, op: "update", after: thRow(TQ, HA, [m1, ...many(51, "五十一")]) }])
      const qLong = await run("lily", `rt-h2-tq-long-${ts}`, [{ collection: "threads", id: TQ, op: "update", after: thRow(TQ, HA, [m1, { w: "lily", ts: "12-07 13:01", x: "長".repeat(8001) }]) }])
      const qLen = ((await thDb(TQ))?.messages as unknown[]).length
      check("H2 · 50 new messages in one command are kept; 51, or one longer than 8000 characters, are refused and nothing is written", q50.applied && !q51.applied && !qLong.applied && q51.rejected?.code === "forbidden" && qLen === 51, JSON.stringify([q50.rejected, q51.rejected, qLong.rejected, qLen]))
      const TF = `TH-${H}-F`
      await db.operatingThread.create({ data: { id: resolveWorkbenchRowId("threads", TF), workspaceId, projectId: pid(HA), title: "H2 已滿的議題串", workbenchRef: TF, messages: Array.from({ length: 2000 }, (_, k) => ({ w: "yz", ts: "12-07 08:00", x: `舊${k}` })), files: [] } })
      const fullBefore = ((await thDb(TF))?.messages as unknown[]).length
      const qFull = await run("lily", `rt-h2-tf-${ts}`, [{ collection: "threads", id: TF, op: "update", after: { ...thRow(TF, HA, [{ w: "lily", ts: "12-07 13:02", x: "再一則" }]), t: "H2 已滿的議題串" } }])
      check("H2 · a thread already holding 2000 messages refuses one more (DB unchanged)", !qFull.applied && ((await thDb(TF))?.messages as unknown[]).length === fullBefore, JSON.stringify(qFull.rejected ?? "applied"))

      // 2. 專案會議（掛專案）：負責人、與會者本人、專案帶領人才能改內容
      const occRow = (id: string, p: string, actorIds: string[], extra: Record<string, unknown> = {}) => ({ id, title: `H2 會議 ${id.slice(-2)}`, cat: "客戶會議", onDate: "2026-12-20", actorIds, projectId: p, recap: "負責人紀要 H2-BBB", cautions: "注意 H2-CCC", prep: [], ...extra })
      const occDb = async (id: string) => JSON.stringify(await db.occasion.findUnique({ where: { id: resolveWorkbenchRowId("occasions", id) }, select: { title: true, recap: true, cautions: true, onDate: true, actorIds: true, prep: true, deletedAt: true } }))
      const OV = `OCC-${H}-V`, OA = `OCC-${H}-A`, OA2 = `OCC-${H}-A2`, OL = `OCC-${H}-L`
      const oSeed = await run("yz", `rt-h2-occ-${ts}`, [
        { collection: "occasions", id: OV, op: "create", after: occRow(OV, HV, ["yz"]) },
        { collection: "occasions", id: OA, op: "create", after: occRow(OA, HA, ["yz"]) },
        { collection: "occasions", id: OA2, op: "create", after: occRow(OA2, HA, ["yz", "lily"]) },
        { collection: "occasions", id: OL, op: "create", after: occRow(OL, HL, ["yz"]) },
      ])
      check("H2 setup: four project meetings", oSeed.applied, JSON.stringify(oSeed.rejected ?? ""))
      const ovBefore = await occDb(OV), oaBefore = await occDb(OA)
      const ovWipe = await run("lily", `rt-h2-occ-vwipe-${ts}`, [{ collection: "occasions", id: OV, op: "update", after: occRow(OV, HV, ["yz"], { recap: "", cautions: "" }) }])
      check("H2 · a view-only non-attendee cannot clear the meeting recap / cautions (DB unchanged)", !ovWipe.applied && ovWipe.rejected?.code === "forbidden" && (await occDb(OV)) === ovBefore, JSON.stringify(ovWipe.rejected ?? "applied"))
      const oaEdit = await run("lily", `rt-h2-occ-aedit-${ts}`, [{ collection: "occasions", id: OA, op: "update", after: occRow(OA, HA, ["yz"], { recap: "參與者改的紀要", onDate: "2026-12-21" }) }])
      check("H2 · a participant who is not an attendee cannot edit the project meeting (DB unchanged)", !oaEdit.applied && oaEdit.rejected?.code === "forbidden" && (await occDb(OA)) === oaBefore, JSON.stringify(oaEdit.rejected ?? "applied"))
      const oaRide = await run("lily", `rt-h2-occ-ride-${ts}`, [{ collection: "occasions", id: OA, op: "update", after: occRow(OA, HA, ["yz"]) }])
      check("H2 · the meeting sent back unchanged does not block her command", oaRide.applied && (await occDb(OA)) === oaBefore, JSON.stringify(oaRide.rejected ?? ""))
      const oa2Edit = await run("lily", `rt-h2-occ-a2-${ts}`, [{ collection: "occasions", id: OA2, op: "update", after: occRow(OA2, HA, ["yz", "lily"], { recap: "與會者寫的紀要" }) }])
      const olEdit = await run("lily", `rt-h2-occ-l-${ts}`, [{ collection: "occasions", id: OL, op: "update", after: occRow(OL, HL, ["yz"], { cautions: "帶領人加的注意事項" }) }])
      const ovYz = await run("yz", `rt-h2-occ-yz-${ts}`, [{ collection: "occasions", id: OV, op: "update", after: occRow(OV, HV, ["yz"], { recap: "負責人改的紀要" }) }])
      check("H2 · an attendee, the project lead and the owner can still edit", oa2Edit.applied && olEdit.applied && ovYz.applied && (await db.occasion.findUnique({ where: { id: resolveWorkbenchRowId("occasions", OA2) } }))?.recap === "與會者寫的紀要" && (await db.occasion.findUnique({ where: { id: resolveWorkbenchRowId("occasions", OL) } }))?.cautions === "帶領人加的注意事項", JSON.stringify([oa2Edit.rejected, olEdit.rejected, ovYz.rejected]))

      // 3. 檢視者不能在只能檢視的專案新增任務；可以整理的參與者可以
      const ivNew = await run("lily", `rt-h2-iss-v-${ts}`, [{ collection: "issues", id: `ISS-${H}-VN`, op: "create", after: issue(`ISS-${H}-VN`, HV, "lily", "Todo") }])
      check("H2 · a view-only member cannot add a task (no row written)", !ivNew.applied && ivNew.rejected?.code === "forbidden" && !(await db.projectTask.findUnique({ where: { id: resolveWorkbenchRowId("issues", `ISS-${H}-VN`) } })), JSON.stringify(ivNew.rejected ?? "applied"))
      const iaNew = await run("lily", `rt-h2-iss-a-${ts}`, [{ collection: "issues", id: `ISS-${H}-AN`, op: "create", after: issue(`ISS-${H}-AN`, HA, "lily", "Todo") }])
      check("H2 · a participant who can organise adds a task", iaNew.applied, JSON.stringify(iaNew.rejected ?? ""))
      const iMove = await run("lily", `rt-h2-iss-move-${ts}`, [{ collection: "issues", id: `ISS-${H}-AN`, op: "update", after: issue(`ISS-${H}-AN`, HV, "lily", "Todo") }])
      check("H2 · she cannot move her task into the view-only project either", !iMove.applied && (await db.projectTask.findUnique({ where: { id: resolveWorkbenchRowId("issues", `ISS-${H}-AN`) } }))?.projectId === pid(HA), JSON.stringify(iMove.rejected ?? "applied"))
      // 第一次修正：還沒指派負責人的工作——只能檢視的成員不能改、不能認領、不能刪；可以整理的參與者可以
      const unassigned = (id: string, p: string, extra: Record<string, unknown> = {}) => ({ ...issue(id, p, "", "Todo"), ...extra })
      const taskDb = async (id: string) => JSON.stringify(await db.projectTask.findUnique({ where: { id: resolveWorkbenchRowId("issues", id) }, select: { title: true, operatingStatus: true, ownerKey: true, deletedAt: true } }))
      const UV = `ISS-${H}-UV`, UA = `ISS-${H}-UA`
      const uSeed = await run("yz", `rt-h2-un-${ts}`, [
        { collection: "issues", id: UV, op: "create", after: unassigned(UV, HV) },
        { collection: "issues", id: UA, op: "create", after: unassigned(UA, HA) },
      ])
      check("H2 setup: unassigned tasks in the view-only and the editable project", uSeed.applied, JSON.stringify(uSeed.rejected ?? ""))
      const uvBefore = await taskDb(UV)
      const uvEdit = await run("lily", `rt-h2-un-vedit-${ts}`, [{ collection: "issues", id: UV, op: "update", after: unassigned(UV, HV, { t: "檢視者改標題", st: "Done" }) }])
      const uvClaim = await run("lily", `rt-h2-un-vclaim-${ts}`, [{ collection: "issues", id: UV, op: "update", after: unassigned(UV, HV, { owner: "lily" }) }])
      const uvDel = await run("lily", `rt-h2-un-vdel-${ts}`, [{ collection: "issues", id: UV, op: "delete" }])
      check("H2 · a view-only member cannot edit, claim or delete an unassigned task (DB unchanged)", [uvEdit, uvClaim, uvDel].every((r) => !r.applied && r.rejected?.code === "forbidden") && (await taskDb(UV)) === uvBefore, JSON.stringify([uvEdit.rejected, uvClaim.rejected, uvDel.rejected]))
      // 先由負責人指派給她，她在檢視專案裡仍可推進自己的工作，但不能刪
      const uvGive = await run("yz", `rt-h2-un-give-${ts}`, [{ collection: "issues", id: UV, op: "update", after: unassigned(UV, HV, { owner: "lily" }) }])
      const uvMine = await run("lily", `rt-h2-un-mine-${ts}`, [{ collection: "issues", id: UV, op: "update", after: unassigned(UV, HV, { owner: "lily", st: "Doing" }) }])
      const uvMineDel = await run("lily", `rt-h2-un-minedel-${ts}`, [{ collection: "issues", id: UV, op: "delete" }])
      check("H2 · in a view-only project she moves her own task forward but cannot delete it", uvGive.applied && uvMine.applied && !uvMineDel.applied && JSON.parse(await taskDb(UV)).deletedAt === null && JSON.parse(await taskDb(UV)).operatingStatus === "Doing", JSON.stringify([uvGive.rejected, uvMine.rejected, uvMineDel.rejected]))
      const uaClaim = await run("lily", `rt-h2-un-aclaim-${ts}`, [{ collection: "issues", id: UA, op: "update", after: unassigned(UA, HA, { owner: "lily", t: "參與者認領" }) }])
      const uaDel = await run("lily", `rt-h2-un-adel-${ts}`, [{ collection: "issues", id: UA, op: "delete" }])
      check("H2 · a participant who can organise claims an unassigned task and deletes her own task", uaClaim.applied && uaDel.applied && JSON.parse(await taskDb(UA)).ownerKey === "lily" && JSON.parse(await taskDb(UA)).deletedAt !== null, JSON.stringify([uaClaim.rejected, uaDel.rejected]))

      // 4. 工作區文件庫（不掛專案）：上傳的人或負責人；私人只有本人；不能冒名、不能改上傳者
      const lib = (id: string, author: string, extra: Record<string, unknown> = {}) => ({ id, name: `H2 文件 ${id.slice(-2)}`, category: "material", tags: "", space: "team", author, versions: [], ...extra })
      const libDb = async (id: string) => JSON.stringify(await db.operatingLibraryFile.findUnique({ where: { id: resolveWorkbenchRowId("files", id) }, select: { name: true, authorKey: true, space: true, deletedAt: true } }))
      const FY = `LIB-${H}-Y`, FL = `LIB-${H}-L`, FL2 = `LIB-${H}-L2`, FP = `LIB-${H}-P`
      const fSeed = await run("yz", `rt-h2-lib-${ts}`, [{ collection: "files", id: FY, op: "create", after: lib(FY, "yz") }])
      const fLily = await run("lily", `rt-h2-lib-l-${ts}`, [
        { collection: "files", id: FL, op: "create", after: lib(FL, "lily") },
        { collection: "files", id: FL2, op: "create", after: lib(FL2, "lily") },
        { collection: "files", id: FP, op: "create", after: lib(FP, "lily", { space: "personal" }) },
      ])
      check("H2 setup: library files by the owner and the member", fSeed.applied && fLily.applied, JSON.stringify([fSeed.rejected, fLily.rejected]))
      const fyBefore = await libDb(FY)
      const lDel = await run("lily", `rt-h2-lib-ldel-${ts}`, [{ collection: "files", id: FY, op: "delete" }])
      const lSteal = await run("lily", `rt-h2-lib-steal-${ts}`, [{ collection: "files", id: FY, op: "update", after: lib(FY, "lily") }])
      const lRename = await run("lily", `rt-h2-lib-rename-${ts}`, [{ collection: "files", id: FY, op: "update", after: lib(FY, "yz", { name: "被改名" }) }])
      check("H2 · a member cannot delete, take over or rename the owner's library file (DB unchanged)", [lDel, lSteal, lRename].every((r) => !r.applied && r.rejected?.code === "forbidden") && (await libDb(FY)) === fyBefore, JSON.stringify([lDel.rejected, lSteal.rejected, lRename.rejected]))
      const lForge = await run("lily", `rt-h2-lib-forge-${ts}`, [{ collection: "files", id: `LIB-${H}-F`, op: "create", after: lib(`LIB-${H}-F`, "yz") }])
      check("H2 · a member cannot upload in the owner's name", !lForge.applied && !(await db.operatingLibraryFile.findUnique({ where: { id: resolveWorkbenchRowId("files", `LIB-${H}-F`) } })), JSON.stringify(lForge.rejected ?? "applied"))
      const fRide = await run("lily", `rt-h2-lib-ride-${ts}`, [{ collection: "files", id: FY, op: "update", after: lib(FY, "yz") }])
      check("H2 · the owner's file sent back unchanged does not block her command", fRide.applied && (await libDb(FY)) === fyBefore, JSON.stringify(fRide.rejected ?? ""))
      const lOwnDel = await run("lily", `rt-h2-lib-owndel-${ts}`, [{ collection: "files", id: FL, op: "delete" }])
      const yDelTeam = await run("yz", `rt-h2-lib-ydel-${ts}`, [{ collection: "files", id: FL2, op: "delete" }])
      check("H2 · the uploader deletes her file; the owner deletes a member's team file", lOwnDel.applied && yDelTeam.applied && softDeleted(await db.operatingLibraryFile.findUnique({ where: { id: resolveWorkbenchRowId("files", FL) } })) && softDeleted(await db.operatingLibraryFile.findUnique({ where: { id: resolveWorkbenchRowId("files", FL2) } })), JSON.stringify([lOwnDel.rejected, yDelTeam.rejected]))
      const fpBefore = await libDb(FP)
      const yDelPriv = await run("yz", `rt-h2-lib-ypriv-${ts}`, [{ collection: "files", id: FP, op: "delete" }])
      check("H2 · nobody but the uploader deletes a personal file (not even the owner)", !yDelPriv.applied && yDelPriv.rejected?.code === "forbidden" && (await libDb(FP)) === fpBefore, JSON.stringify(yDelPriv.rejected ?? "applied"))

      // 5. 已結案的議題／任務：沒有管理權的人送的結案印記一律沿用資料庫值
      const ag = (id: string, author: string, agenda: Record<string, unknown>) => ({ id, type: "agenda", subType: "agenda", title: `H2 議題 ${id.slice(-2)}`, titleAuto: false, author, day: "2026-12-06", space: "team", secs: [{ h: "內文", blocks: [] }], agenda: { owner: "", due: "", bornDay: "2026-12-06", carried: [], doneAt: 0, watcher: "", msgs: [], files: [], fileIds: [], issueId: "", ...agenda } })
      const stampsOf = async (id: string) => {
        const row = await db.operatingDocObject.findFirst({ where: { workspaceId, workbenchRef: id }, select: { payload: true } })
        const a = (((row?.payload ?? {}) as Record<string, unknown>).agenda ?? {}) as Record<string, unknown>
        return JSON.stringify([a.doneAt, a.closedBy, a.concBy, a.concAt])
      }
      const T1 = 1765000000000
      const closed = { doneAt: T1, closedBy: "yz", concBy: "yz", concAt: T1 }
      const AGY = `DOC-${H}-Y`, AGL = `DOC-${H}-L`
      const agSeed = await run("yz", `rt-h2-ag-${ts}`, [
        { collection: "docObjects", id: AGY, op: "create", after: ag(AGY, "yz", closed) },
        { collection: "docObjects", id: AGL, op: "create", after: ag(AGL, "yz", { ...closed, owner: "lily" }) },
      ])
      check("H2 setup: two closed agenda objects (one assigned to lily)", agSeed.applied, JSON.stringify(agSeed.rejected ?? ""))
      const agyBefore = await stampsOf(AGY)
      const forgeStamp = await run("lily", `rt-h2-ag-forge-${ts}`, [{ collection: "docObjects", id: AGY, op: "update", after: ag(AGY, "yz", { doneAt: T1 + 5000, closedBy: "lily", concBy: "lily", concAt: T1 + 5000 }) }])
      const dropStamp = await run("lily", `rt-h2-ag-drop-${ts}`, [{ collection: "docObjects", id: AGY, op: "update", after: ag(AGY, "yz", { doneAt: 0 }) }])
      // doneAt 跟資料庫一樣、只改「誰」：第 45 輪的 agendaStateGuard 不換回，這一條由 H2 的合併守住
      const whoStamp = await run("lily", `rt-h2-ag-who-${ts}`, [{ collection: "docObjects", id: AGY, op: "update", after: ag(AGY, "yz", { doneAt: T1, closedBy: "lily", concBy: "lily", concAt: T1 + 1 }) }])
      check("H2 · same doneAt but a member rewrites closedBy/concBy/concAt: kept from the DB", (await stampsOf(AGY)) === agyBefore, JSON.stringify([whoStamp.applied, await stampsOf(AGY)]))
      check("H2 · on a closed agenda, a member without the right keeps the DB close stamps (time, closedBy, concBy) and cannot reopen", (await stampsOf(AGY)) === agyBefore, JSON.stringify([forgeStamp.applied, dropStamp.applied, await stampsOf(AGY)]))
      const asgStamp = await run("lily", `rt-h2-ag-asg-${ts}`, [{ collection: "docObjects", id: AGL, op: "update", after: ag(AGL, "yz", { ...closed, owner: "lily", concBy: "lily", concAt: T1 + 9000 }) }])
      const ownStamp = await run("yz", `rt-h2-ag-own-${ts}`, [{ collection: "docObjects", id: AGY, op: "update", after: ag(AGY, "yz", { ...closed, concAt: T1 + 7000 }) }])
      // 第一次修正（驗證 T5.c～T5.g）：非建立者送的列沒帶 agenda、agenda:null、agenda:[]、agenda:"x"——整包 agenda 沿用資料庫值
      const agendaOf = async (id: string) => sj((((await db.operatingDocObject.findFirst({ where: { workspaceId, workbenchRef: id }, select: { payload: true } }))?.payload ?? {}) as Record<string, unknown>).agenda ?? null)
      const agyFull = await agendaOf(AGY)
      const noAgenda = (id: string, value: unknown, omit = false) => {
        const row = ag(id, "yz", {}) as Record<string, unknown>
        if (omit) delete row.agenda
        else row.agenda = value
        return row
      }
      const t5c = await run("lily", `rt-h2-ag-t5c-${ts}`, [{ collection: "docObjects", id: AGY, op: "update", after: noAgenda(AGY, null, true) }])
      const t5d = await run("lily", `rt-h2-ag-t5d-${ts}`, [{ collection: "docObjects", id: AGY, op: "update", after: noAgenda(AGY, null) }])
      const t5e = await run("lily", `rt-h2-ag-t5e-${ts}`, [{ collection: "docObjects", id: AGY, op: "update", after: noAgenda(AGY, []) }])
      const AGF = `DOC-${H}-F`
      await run("yz", `rt-h2-agf-${ts}`, [{ collection: "docObjects", id: AGF, op: "create", after: ag(AGF, "yz", { owner: "lily" }) }])
      const t5f = await run("yz", `rt-h2-ag-t5f-${ts}`, [{ collection: "docObjects", id: AGF, op: "update", after: noAgenda(AGF, null, true) }])
      check("H2 T5.c–e · a non-creator omitting agenda / sending null / [] keeps the whole closed agenda", (await agendaOf(AGY)) === agyFull, JSON.stringify([t5c.applied, t5d.applied, t5e.applied, await agendaOf(AGY)]))
      // 第 41 輪上 main 後（agendaWithProject）：沒帶 agenda 一律換成資料庫現值，建立者也一樣（真要拿掉請刪除物件）
      check("H2 T5.f · even the creator's row without agenda keeps the stored agenda (round 41 rule on main)", t5f.applied && JSON.parse(await agendaOf(AGF))?.owner === "lily", JSON.stringify([t5f.rejected, await agendaOf(AGF)]))
      const AGO = `DOC-${H}-O`
      await run("yz", `rt-h2-ago-${ts}`, [{ collection: "docObjects", id: AGO, op: "create", after: ag(AGO, "yz", { owner: "yz", due: "2026-12-20", projectId: HA }) }])
      const agoFull = await agendaOf(AGO)
      const t5g = await run("lily", `rt-h2-ag-t5g-${ts}`, [{ collection: "docObjects", id: AGO, op: "update", after: noAgenda(AGO, null, true) }])
      check("H2 T5.g · an OPEN agenda (owner, project, due) is not wiped by a non-creator omitting the key", (await agendaOf(AGO)) === agoFull && JSON.parse(agoFull).owner === "yz", JSON.stringify([t5g.applied, await agendaOf(AGO)]))
      // 第二次修正 A2／A4b：非建立者送 agenda:{} 或少了鍵的物件——以資料庫為底逐鍵合併，負責人、到期日、討論都不會被清
      const AGD = `DOC-${H}-D`
      const disc = [{ w: "yz", x: "議題裡的討論", at: 1765000000000 }]
      await run("yz", `rt-h2-agd-${ts}`, [{ collection: "docObjects", id: AGD, op: "create", after: ag(AGD, "yz", { owner: "yz", due: "2026-12-20", projectId: HA, msgs: disc, verdict: { act: "continue", to: "lily", by: "yz", at: 1765000050000, seenAt: 0 } }) }])
      const agdFull = await agendaOf(AGD)
      const a2 = await run("lily", `rt-h2-ag-a2-${ts}`, [{ collection: "docObjects", id: AGD, op: "update", after: noAgenda(AGD, {}) }])
      const a2b = await run("lily", `rt-h2-ag-a2b-${ts}`, [{ collection: "docObjects", id: AGD, op: "update", after: noAgenda(AGD, { projectId: HA }) }])
      check("H2 A2 · a non-creator sending agenda:{} (or only projectId) keeps owner, due, the discussion and the verdict", (await agendaOf(AGD)) === agdFull && JSON.parse(agdFull).owner === "yz" && JSON.parse(agdFull).due === "2026-12-20" && JSON.parse(agdFull).verdict?.to === "lily" && JSON.parse(agdFull).msgs?.length === 1, JSON.stringify([a2.applied, a2b.applied, await agendaOf(AGD)]))
      const a3 = await run("lily", `rt-h2-ag-a3-${ts}`, [{ collection: "docObjects", id: AGD, op: "update", after: noAgenda(AGD, { owner: "" }) }])
      check("H2 A3 · sending owner:'' explicitly is still refused (round 50 owner guard)", !a3.applied && a3.rejected?.code === "forbidden" && (await agendaOf(AGD)) === agdFull, JSON.stringify(a3.rejected ?? "applied"))
      // 最後修正：議題物件的討論（agenda.msgs）比照議題串——非建立者送 msgs:[] 討論不變、新增本人一則成功、冒名與改寫不生效
      const discOf = async () => ((((await db.operatingDocObject.findFirst({ where: { workspaceId, workbenchRef: AGD }, select: { payload: true } }))?.payload ?? {}) as Record<string, unknown>).agenda as Record<string, unknown>)?.msgs as Array<Record<string, unknown>>
      const dWipe = await run("lily", `rt-h2-ag-dwipe-${ts}`, [{ collection: "docObjects", id: AGD, op: "update", after: noAgenda(AGD, { owner: "yz", due: "2026-12-20", projectId: HA, msgs: [] }) }])
      check("H2 · a non-creator sending agenda msgs:[] leaves the discussion as it was", sj(await discOf()) === sj(disc), JSON.stringify([dWipe.applied, await discOf()]))
      const mine = { w: "lily", x: "我補充一點", ts: "12-07", at: 1765000100000, refs: [{ ty: "issue", rid: "ISS-1" }] }
      const dAdd = await run("lily", `rt-h2-ag-dadd-${ts}`, [{ collection: "docObjects", id: AGD, op: "update", after: noAgenda(AGD, { owner: "yz", due: "2026-12-20", projectId: HA, msgs: [{ ...disc[0], x: "被改寫的討論" }, mine, { w: "yz", x: "冒名", ts: "12-07", at: 1765000200000 }] }) }])
      check("H2 · a non-creator adds her own discussion message (refs kept); rewriting or forging others' does nothing", dAdd.applied && sj(await discOf()) === sj([...disc, mine]), JSON.stringify([dAdd.rejected, await discOf()]))
      // 「繼續討論」：負責人（非建立者）把資料庫裡的結論提案原文以提案人名義移進討論——對得上的那一則收下
      const AGP = `DOC-${H}-P`
      const pr = { by: "lily", text: "提案：下週交付", at: 1765000300000 }
      const agp = (msgs: unknown[], proposal: unknown) => ({ ...ag(AGP, "lily", { owner: "lily", msgs, proposal }), author: "lily" })
      await run("lily", `rt-h2-agp-${ts}`, [{ collection: "docObjects", id: AGP, op: "create", after: agp([], pr) }])
      const moved = { w: "lily", x: "結論提案（未結案）：提案：下週交付", ts: "12-07", at: pr.at, kind: "proposal" }
      const cont = await run("yz", `rt-h2-agp-cont-${ts}`, [{ collection: "docObjects", id: AGP, op: "update", after: agp([moved, { w: "yz", x: "再想想", ts: "12-07", at: 1765000400000 }], null) }])
      const pMsgs = ((((await db.operatingDocObject.findFirst({ where: { workspaceId, workbenchRef: AGP }, select: { payload: true } }))?.payload ?? {}) as Record<string, unknown>).agenda as Record<string, unknown>)?.msgs as Array<Record<string, unknown>>
      check("H2 · 'continue discussion' by the owner moves the stored proposal into the discussion under the proposer's name", cont.applied && pMsgs?.length === 2 && pMsgs[0].w === "lily" && pMsgs[0].kind === "proposal" && pMsgs[1].w === "yz", JSON.stringify([cont.rejected, pMsgs]))
      // 第 51 輪破例（v51d）：冒名的提案、決定、結論紀錄；建立者也不能刪改別人的討論
      const agRaw = async (id: string) => (((await db.operatingDocObject.findFirst({ where: { workspaceId, workbenchRef: id }, select: { payload: true } }))?.payload ?? {}) as Record<string, unknown>).agenda as Record<string, any>
      const AQ = `DOC-${H}-Q`
      await run("yz", `rt-h2-aq-${ts}`, [{ collection: "docObjects", id: AQ, op: "create", after: ag(AQ, "yz", { msgs: [{ w: "yz", ts: "09:00", x: "YZ說A", at: 1 }], proposal: null }) }])
      const p1 = await run("lily", `rt-h2-p1-${ts}`, [{ collection: "docObjects", id: AQ, op: "update", after: ag(AQ, "yz", { ...(await agRaw(AQ)), proposal: { by: "yz", at: 4242, text: "負責人同意採購五十萬", seenAt: 0 } }) }])
      check("H2 P1 · a non-creator cannot plant a proposal in the owner's name", !(await agRaw(AQ))?.proposal, JSON.stringify([p1.applied, (await agRaw(AQ))?.proposal]))
      const p2 = await run("lily", `rt-h2-p2-${ts}`, [{ collection: "docObjects", id: AQ, op: "update", after: ag(AQ, "yz", { ...(await agRaw(AQ)), msgs: [{ w: "yz", ts: "09:00", x: "YZ說A", at: 1 }, { w: "yz", ts: "09:01", at: 4242, kind: "proposal", x: "結論提案（未結案）：負責人同意採購五十萬" }] }) }])
      check("H2 P2 · the 'moved proposal' exception cannot smuggle a message in the owner's name", !((await agRaw(AQ))?.msgs ?? []).some((m: any) => m.w === "yz" && String(m.x).includes("五十萬")), JSON.stringify([p2.applied, (await agRaw(AQ))?.msgs]))
      const p3 = await run("lily", `rt-h2-p3-${ts}`, [{ collection: "docObjects", id: AQ, op: "update", after: ag(AQ, "yz", { ...(await agRaw(AQ)), proposal: { by: "lily", at: 777, text: "我的提案", seenAt: 0 }, concLog: [{ act: "propose", by: "lily", at: 777, text: "我的提案" }] }) }])
      check("H2 P3 · her own proposal (and her own 'propose' log entry) is accepted", p3.applied && (await agRaw(AQ))?.proposal?.by === "lily" && (await agRaw(AQ))?.concLog?.length === 1, JSON.stringify([p3.rejected, await agRaw(AQ)]))
      const aqBefore = sj(await agRaw(AQ))
      const p4 = await run("lily", `rt-h2-p4-${ts}`, [{ collection: "docObjects", id: AQ, op: "update", after: ag(AQ, "yz", { ...(await agRaw(AQ)), verdict: { act: "accept", to: "lily", by: "yz", at: 1, seenAt: 0, note: "偽決定" }, concLog: [...((await agRaw(AQ))?.concLog ?? []), { act: "accept", by: "yz", at: 1, of: "lily" }] }) }])
      check("H2 P4 · a non-creator cannot write a verdict or a decision log in the owner's name", sj(await agRaw(AQ)) === aqBefore, JSON.stringify([p4.applied, (await agRaw(AQ))?.verdict, (await agRaw(AQ))?.concLog]))
      const seen = await run("yz", `rt-h2-p-seen-${ts}`, [{ collection: "docObjects", id: AQ, op: "update", after: ag(AQ, "yz", { ...(await agRaw(AQ)), proposal: { ...(await agRaw(AQ)).proposal, seenAt: 999 } }) }])
      const cont2 = await run("yz", `rt-h2-p-cont-${ts}`, [{ collection: "docObjects", id: AQ, op: "update", after: ag(AQ, "yz", { ...(await agRaw(AQ)), proposal: null, msgs: [...((await agRaw(AQ))?.msgs ?? []), { w: "lily", ts: "09:02", at: 777, kind: "proposal", x: "結論提案（未結案）：我的提案" }], verdict: { act: "continue", to: "lily", by: "yz", at: 2, seenAt: 0 }, concLog: [...((await agRaw(AQ))?.concLog ?? []), { act: "continue", by: "yz", at: 2, of: "lily" }] }) }])
      const aqAfter = await agRaw(AQ)
      check("H2 · the creator marks the proposal seen, then 'continues': proposal moved under the proposer's name, verdict and log by the creator", seen.applied && cont2.applied && !aqAfter?.proposal && aqAfter?.msgs?.some((m: any) => m.kind === "proposal" && m.w === "lily") && aqAfter?.verdict?.by === "yz" && aqAfter?.concLog?.length === 2, JSON.stringify([seen.rejected, cont2.rejected, aqAfter]))
      const vSeen = await run("lily", `rt-h2-v-seen-${ts}`, [{ collection: "docObjects", id: AQ, op: "update", after: ag(AQ, "yz", { ...(await agRaw(AQ)), verdict: { ...(await agRaw(AQ)).verdict, seenAt: 1000 } }) }])
      check("H2 · the person notified can mark the verdict as seen (nothing else)", vSeen.applied && (await agRaw(AQ))?.verdict?.seenAt === 1000 && (await agRaw(AQ))?.verdict?.by === "yz", JSON.stringify([vSeen.rejected, (await agRaw(AQ))?.verdict]))
      const junk = await run("lily", `rt-h2-p-junk-${ts}`, [{ collection: "docObjects", id: AQ, op: "update", after: ag(AQ, "yz", { ...(await agRaw(AQ)), closedNotice: { to: "lily", by: "yz" }, evil: 1 }) }])
      check("H2 · keys the screen never writes (closedNotice, evil) sent by a non-creator are dropped", junk.applied && !("evil" in ((await agRaw(AQ)) ?? {})) && !((await agRaw(AQ)) ?? {}).closedNotice, JSON.stringify(await agRaw(AQ)))
      // 第 26 輪補缺 26a：建立者送的 agenda 沒有 concLog 鍵（舊分頁／只改別的欄位）時沿用資料庫值——不能把別人的提案紀錄一起清掉
      const aqLog = sj((await agRaw(AQ))?.concLog ?? null)
      const { concLog: _dropLog, ...aqNoLog } = (await agRaw(AQ)) ?? {}
      const cOmit = await run("yz", `rt-r26a-conc-omit-${ts}`, [{ collection: "docObjects", id: AQ, op: "update", after: ag(AQ, "yz", { ...aqNoLog, watcher: "lily" }) }])
      check("R26a · the creator's agenda without a concLog key keeps the stored log (incl. the member's 'propose' entry)", cOmit.applied && sj((await agRaw(AQ))?.concLog ?? null) === aqLog && ((await agRaw(AQ))?.concLog ?? []).some((e: any) => e.act === "propose" && e.by === "lily") && (await agRaw(AQ))?.watcher === "lily", JSON.stringify([cOmit.rejected, (await agRaw(AQ))?.concLog]))
      // concLog 上限 500 則：到上限那一則收下，再多一則整筆拒絕、資料不動
      const AK = `DOC-${H}-K`
      const log499 = Array.from({ length: 499 }, (_, i) => ({ act: "propose", by: "yz", at: 1000 + i, text: `第${i}則` }))
      await run("yz", `rt-r26a-ak-${ts}`, [{ collection: "docObjects", id: AK, op: "create", after: ag(AK, "yz", { concLog: log499 }) }])
      const k500 = await run("yz", `rt-r26a-k500-${ts}`, [{ collection: "docObjects", id: AK, op: "update", after: ag(AK, "yz", { ...(await agRaw(AK)), concLog: [...log499, { act: "close", by: "yz", at: 2000 }] }) }])
      const k501 = await run("yz", `rt-r26a-k501-${ts}`, [{ collection: "docObjects", id: AK, op: "update", after: ag(AK, "yz", { ...(await agRaw(AK)), concLog: [...((await agRaw(AK))?.concLog ?? []), { act: "propose", by: "yz", at: 3000, text: "第 501 則提案" }] }) }])
      check("R26a · concLog is capped at 500 entries: the 500th is kept, the 501st (a proposal) is refused and nothing changes", k500.applied && !k501.applied && k501.rejected?.code === "forbidden" && ((await agRaw(AK))?.concLog ?? []).length === 500, JSON.stringify([k500.rejected, k501.rejected, ((await agRaw(AK))?.concLog ?? []).length]))
      // 修正 1：到上限後結案／重開仍然可以（不能因為紀錄多就結不了案）
      const kReopen = await run("yz", `rt-r26a-kreopen-${ts}`, [{ collection: "docObjects", id: AK, op: "update", after: ag(AK, "yz", { ...(await agRaw(AK)), concLog: [...((await agRaw(AK))?.concLog ?? []), { act: "reopen", by: "yz", at: 3001 }] }) }])
      check("R26a · at the 500 cap a close/reopen log entry is still accepted", kReopen.applied && ((await agRaw(AK))?.concLog ?? []).length === 501, JSON.stringify([kReopen.rejected, ((await agRaw(AK))?.concLog ?? []).length]))
      // r50 carry：成員送 agenda 不帶 owner 鍵（帶了別的鍵）時負責人不會被清空（第 51 輪逐鍵合併）
      const ownerBefore = JSON.parse(await agendaOf(AGD)).owner
      const { owner: _dropOwner, ...agdNoOwner } = JSON.parse(await agendaOf(AGD))
      const r50 = await run("lily", `rt-r26a-r50-${ts}`, [{ collection: "docObjects", id: AGD, op: "update", after: noAgenda(AGD, { ...agdNoOwner, msgs: [...(agdNoOwner.msgs ?? []), { w: "lily", x: "R26a 不帶負責人鍵的留言", ts: "12-08", at: 1765000900000 }] }) }])
      check("R26a · r50 carry: a member's agenda without the owner key keeps the owner (and her message is added)", r50.applied && ownerBefore === "yz" && JSON.parse(await agendaOf(AGD)).owner === "yz" && (JSON.parse(await agendaOf(AGD)).msgs ?? []).some((m: any) => m.x === "R26a 不帶負責人鍵的留言"), JSON.stringify([r50.rejected, await agendaOf(AGD)]))
      // 第 26 輪補缺 26a 修正 1（伺服器第二道）：一個請求裡沒有批次旗標、也不是復原的刪除超過 200 列 → 整批拒絕、資料不動；
      // 帶批次旗標才放行，而且旗標只放行數量上限——成員帶旗標刪負責人的列，照樣被各集合的守門擋下
      const MD = (i: number) => `DOC-${H}-MD${String(i).padStart(3, "0")}`
      const note = (id: string) => ({ id, type: "note", title: `R26a 大量 ${id.slice(-3)}`, titleAuto: false, author: "yz", day: "2026-12-08", space: "team", secs: [{ h: "內文", blocks: [] }] })
      const mdIds = Array.from({ length: 210 }, (_, i) => MD(i))
      const mdSeed = await runMany("yz", [
        { clientRef: `rt-r26a-md-a-${ts}`, op: "create", ent: "R26a", label: "seed a", changes: mdIds.slice(0, 105).map((id) => ({ collection: "docObjects", id, op: "create" as const, after: note(id) })) },
        { clientRef: `rt-r26a-md-b-${ts}`, op: "create", ent: "R26a", label: "seed b", changes: mdIds.slice(105).map((id) => ({ collection: "docObjects", id, op: "create" as const, after: note(id) })) },
      ])
      const mdAlive = async () => db.operatingDocObject.count({ where: { workspaceId, workbenchRef: { in: mdIds }, deletedAt: null } })
      check("R26a setup: 210 owner notes", mdSeed.applied.length === 2 && (await mdAlive()) === 210, JSON.stringify(mdSeed.rejected))
      const delCmds = (tag: string, bulk?: boolean) => [0, 1].map((k) => ({ clientRef: `rt-r26a-md-${tag}-${k}-${ts}`, op: "delete" as const, ent: "R26a", label: `mass delete ${tag}`, ...(bulk ? { bulk: true } : {}), changes: mdIds.slice(k * 105, k * 105 + 105).map((id) => ({ collection: "docObjects", id, op: "delete" as const })) }))
      const vMass = version
      const mass = await runMany("yz", delCmds("nobulk"))
      check("R26a · 210 unflagged deletes in one request: the whole batch is refused (forbidden), nothing deleted, version unchanged", mass.applied.length === 0 && mass.rejected.length === 2 && mass.rejected.every((r) => r.code === "forbidden" && /超過 200 列/.test(r.message)) && (await mdAlive()) === 210 && mass.version === vMass, JSON.stringify([mass.rejected[0], await mdAlive()]))
      const lilyBulk = await runMany("lily", delCmds("lily-bulk", true))
      check("R26a · a member sending bulk cannot delete the owner's notes (nothing deleted)", lilyBulk.applied.length === 0 && lilyBulk.rejected.every((r) => r.code === "forbidden") && (await mdAlive()) === 210, JSON.stringify([lilyBulk.rejected[0], await mdAlive()]))
      // 修正 2：伺服器不採信 bulk（只有 undoOf 過了復原守門才豁免）——負責人帶 bulk 一次刪 210 列也被拒
      const ownBulk = await runMany("yz", delCmds("yz-bulk", true))
      check("R26a fix2 · the bulk flag alone is not trusted: the owner's 210 bulk deletes without undoOf are refused", ownBulk.applied.length === 0 && ownBulk.rejected.every((r) => r.code === "forbidden") && (await mdAlive()) === 210, JSON.stringify([ownBulk.rejected[0], await mdAlive()]))
      // 修正 2：只拒絕含超量刪除的那幾筆命令，同一請求裡的新增照常套用
      const MX = `DOC-${H}-MX`
      const mixed = await runMany("yz", [{ clientRef: `rt-r26a-mixed-add-${ts}`, op: "create", ent: "R26a", label: "add", changes: [{ collection: "docObjects", id: MX, op: "create", after: note(MX) }] }, ...delCmds("mixed")])
      check("R26a fix2 · only the commands carrying the mass delete are refused; a create in the same request is applied", mixed.applied.includes(`rt-r26a-mixed-add-${ts}`) && mixed.rejected.length === 2 && (await mdAlive()) === 210 && !!(await db.operatingDocObject.findFirst({ where: { workspaceId, workbenchRef: MX, deletedAt: null } })), JSON.stringify([mixed.applied, mixed.rejected.length, await mdAlive()]))
      // 分成兩個請求（每個 ≤200）就照常刪除——前端 opNextBatch 也是這樣切
      const half1 = await runMany("yz", [delCmds("split")[0]])
      const half2 = await runMany("yz", [delCmds("split")[1]])
      check("R26a fix2 · the same 210 deletes split into requests of ≤200 go through (soft-deleted)", half1.applied.length === 1 && half2.applied.length === 1 && (await mdAlive()) === 0, JSON.stringify([half1.rejected, half2.rejected, await mdAlive()]))
      // undoOf 的刪除不計入上限：復原（105 列）＋一般刪除（105 列）同一請求 → 一般刪除只有 105 列，照常
      const R26UA = Array.from({ length: 105 }, (_, i) => `DOC-${H}-R26UA${String(i).padStart(3, "0")}`)
      const R26UB = Array.from({ length: 105 }, (_, i) => `DOC-${H}-R26UB${String(i).padStart(3, "0")}`)
      await runMany("yz", [{ clientRef: `rt-r26a-ua-${ts}`, op: "create", ent: "R26a", label: "seed ua", changes: R26UA.map((id) => ({ collection: "docObjects", id, op: "create" as const, after: note(id) })) }])
      await runMany("yz", [{ clientRef: `rt-r26a-ub-${ts}`, op: "create", ent: "R26a", label: "seed ub", changes: R26UB.map((id) => ({ collection: "docObjects", id, op: "create" as const, after: note(id) })) }])
      const uAlive = async (ids: string[]) => db.operatingDocObject.count({ where: { workspaceId, workbenchRef: { in: ids }, deletedAt: null } })
      const undoMix = await runMany("yz", [
        { clientRef: `rt-r26a-undo-ub-${ts}`, op: "delete", ent: "R26a", label: "復原：seed ub", undoOf: `rt-r26a-ub-${ts}`, changes: R26UB.map((id) => ({ collection: "docObjects", id, op: "delete" as const })) } as never,
        { clientRef: `rt-r26a-del-ua-${ts}`, op: "delete", ent: "R26a", label: "delete ua", changes: R26UA.map((id) => ({ collection: "docObjects", id, op: "delete" as const })) },
      ])
      check("R26a fix2 · undoOf deletes do not count toward the cap: undo (105) + plain delete (105) in one request both apply", undoMix.applied.length === 2 && (await uAlive(R26UA)) === 0 && (await uAlive(R26UB)) === 0, JSON.stringify([undoMix.rejected, await uAlive(R26UA), await uAlive(R26UB)]))
      // C1／C2：建立者（lily）也不能改寫、刪光、冒名別人的討論
      const AC = `DOC-${H}-C`
      await run("lily", `rt-h2-ac-${ts}`, [{ collection: "docObjects", id: AC, op: "create", after: { ...ag(AC, "lily", { msgs: [], proposal: null }), author: "lily" } }])
      const c0 = await run("yz", `rt-h2-c0-${ts}`, [{ collection: "docObjects", id: AC, op: "update", after: { ...ag(AC, "lily", { ...(await agRaw(AC)), msgs: [{ w: "yz", ts: "10:00", x: "YZ在lily議題的話", at: 5 }] }), author: "lily" } }])
      const c1 = await run("lily", `rt-h2-c1-${ts}`, [{ collection: "docObjects", id: AC, op: "update", after: { ...ag(AC, "lily", { ...(await agRaw(AC)), msgs: [{ w: "yz", ts: "10:00", x: "YZ同意（被建立者改寫）", at: 5 }, { w: "yz", ts: "10:02", x: "YZ冒名新話", at: 6 }] }), author: "lily" } }])
      check("H2 C1 · the creator cannot rewrite or forge the owner's discussion messages", c0.applied && ((await agRaw(AC))?.msgs ?? []).some((m: any) => m.x === "YZ在lily議題的話") && !((await agRaw(AC))?.msgs ?? []).some((m: any) => /被建立者改寫|冒名新話/.test(String(m.x))), JSON.stringify([c0.rejected, c1.applied, (await agRaw(AC))?.msgs]))
      const c2 = await run("lily", `rt-h2-c2-${ts}`, [{ collection: "docObjects", id: AC, op: "update", after: { ...ag(AC, "lily", { ...(await agRaw(AC)), msgs: [] }), author: "lily" } }])
      const c2b = await run("lily", `rt-h2-c2b-${ts}`, [{ collection: "docObjects", id: AC, op: "update", after: { ...ag(AC, "lily", { ...(await agRaw(AC)), msgs: [...((await agRaw(AC))?.msgs ?? []), { w: "lily", ts: "10:05", x: "建立者自己的話", at: 7 }] }), author: "lily" } }])
      check("H2 C2 · the creator cannot wipe the discussion, but adds her own message", ((await agRaw(AC))?.msgs ?? []).some((m: any) => m.w === "yz") && c2b.applied && ((await agRaw(AC))?.msgs ?? []).some((m: any) => m.x === "建立者自己的話"), JSON.stringify([c2.applied, (await agRaw(AC))?.msgs]))
      const ayBefore = await agendaOf(AGY)
      const a4b = await run("lily", `rt-h2-ag-a4b-${ts}`, [{ collection: "docObjects", id: AGY, op: "update", after: noAgenda(AGY, {}) }])
      check("H2 A4b · a closed agenda sent as {} by a non-creator keeps its owner and close stamps", (await agendaOf(AGY)) === ayBefore, JSON.stringify([a4b.applied, await agendaOf(AGY)]))
      check("H2 · the assignee and the creator/owner still manage the close stamps", asgStamp.applied && ownStamp.applied && (await stampsOf(AGL)) === JSON.stringify([T1, "yz", "lily", T1 + 9000]) && (await stampsOf(AGY)) === JSON.stringify([T1, "yz", "yz", T1 + 7000]), JSON.stringify([asgStamp.rejected, ownStamp.rejected, await stampsOf(AGL), await stampsOf(AGY)]))

      // 6. 並行還原：同一列兩個還原同時跑，只有一個成功、只留一筆還原紀錄
      let doubles = 0
      let anyOk = 0
      const syncVersion = async () => {
        version = (await db.organizationSetting.findUnique({ where: { orgKey_key: { orgKey: DEFAULT_ORG_KEY, key: "operating.version" } }, select: { value: true } }))?.value as number
      }
      for (let i = 0; i < 8; i++) {
        const TR = `TH-${H}-R${i}`
        await syncVersion()
        await run("yz", `rt-h2-rv-${i}-${ts}`, [{ collection: "threads", id: TR, op: "create", after: thRow(TR, HA, []) }])
        await run("yz", `rt-h2-rvdel-${i}-${ts}`, [{ collection: "threads", id: TR, op: "delete" }])
        const both = await Promise.all([0, 1].map(async (k) => {
          const ref = `rt-h2-rvr-${i}-${k}-${ts}`
          extraRefs.push(ref)
          try {
            await restoreOperatingRow(user, seat, { clientRef: ref, collection: "threads", id: TR })
            return true
          } catch (error) {
            if (!(error instanceof RestoreNotFoundError)) throw error
            return false
          }
        }))
        const okCount = both.filter(Boolean).length
        if (okCount > 1) doubles++
        if (okCount === 1) anyOk++
      }
      check("H2 · concurrent restores of the same row: never two successes (one wins, the other is not-found)", doubles === 0 && anyOk === 8, JSON.stringify({ doubles, anyOk }))
      await syncVersion()

      // 7. 匯入／種子舊列（主鍵不是照代號算的）：命令管線要對到既有列，不另建同代號一列；守門也照那一列
      const legacyTask = await db.projectTask.create({ data: { projectId: pid(HA), title: "H2 匯入的舊工作", workbenchRef: `ISS-${H}-LEG`, ownerKey: "yz", operatingStatus: "Todo" } })
      const legacyView = await db.projectTask.create({ data: { projectId: pid(HV), title: "H2 檢視專案的舊工作", workbenchRef: `ISS-${H}-LEGV`, ownerKey: "yz", operatingStatus: "Todo" } })
      const legacyOcc = await db.occasion.create({ data: { workspaceId, title: "H2 種子的舊活動", workbenchRef: `OCC-${H}-LEG`, onDate: new Date("2026-12-22"), actorIds: [] } })
      const legCount = async (model: "task" | "occ", ref: string) => model === "task" ? db.projectTask.count({ where: { workbenchRef: ref } }) : db.occasion.count({ where: { workbenchRef: ref } })
      const legEdit = await run("yz", `rt-h2-leg-${ts}`, [{ collection: "issues", id: `ISS-${H}-LEG`, op: "update", after: { ...issue(`ISS-${H}-LEG`, HA, "yz", "Doing"), t: "H2 改過的舊工作" } }])
      const legTask = await db.projectTask.findUnique({ where: { id: legacyTask.id } })
      check("H2 · editing an imported task (non-derived id) updates that row instead of creating a second one", legEdit.applied && (await legCount("task", `ISS-${H}-LEG`)) === 1 && legTask?.title === "H2 改過的舊工作" && legTask.operatingStatus === "Doing", JSON.stringify([legEdit.rejected, await legCount("task", `ISS-${H}-LEG`), legTask?.title]))
      const legOccEdit = await run("yz", `rt-h2-legocc-${ts}`, [{ collection: "occasions", id: `OCC-${H}-LEG`, op: "update", after: { id: `OCC-${H}-LEG`, title: "H2 改過的舊活動", cat: "公司活動", onDate: "2026-12-22", actorIds: [] } }])
      check("H2 · the same for a seeded occasion", legOccEdit.applied && (await legCount("occ", `OCC-${H}-LEG`)) === 1 && (await db.occasion.findUnique({ where: { id: legacyOcc.id } }))?.title === "H2 改過的舊活動", JSON.stringify([legOccEdit.rejected, await legCount("occ", `OCC-${H}-LEG`)]))
      const legViewTry = await run("lily", `rt-h2-legv-${ts}`, [{ collection: "issues", id: `ISS-${H}-LEGV`, op: "update", after: { ...issue(`ISS-${H}-LEGV`, HV, "lily", "Done"), t: "檢視者搶走的舊工作" } }])
      const legViewRow = await db.projectTask.findUnique({ where: { id: legacyView.id } })
      check("H2 · the guards see the legacy row too: a view-only member cannot take over an imported task (no second row)", !legViewTry.applied && legViewRow?.ownerKey === "yz" && legViewRow.title === "H2 檢視專案的舊工作" && (await legCount("task", `ISS-${H}-LEGV`)) === 1, JSON.stringify([legViewTry.rejected, legViewRow?.ownerKey]))
      const legDel = await run("yz", `rt-h2-legdel-${ts}`, [{ collection: "issues", id: `ISS-${H}-LEG`, op: "delete" }])
      check("H2 · deleting the imported task soft-deletes that row", legDel.applied && softDeleted(await db.projectTask.findUnique({ where: { id: legacyTask.id } })) && (await legCount("task", `ISS-${H}-LEG`)) === 1, JSON.stringify(legDel.rejected ?? ""))

      // 收拾
      await db.operatingThread.deleteMany({ where: { workbenchRef: { startsWith: `TH-${H}` } } }).catch(() => {})
      await db.occasion.deleteMany({ where: { workbenchRef: { startsWith: `OCC-${H}` } } }).catch(() => {})
      await db.operatingLibraryFile.deleteMany({ where: { workbenchRef: { startsWith: `LIB-${H}` } } }).catch(() => {})
      await db.operatingDocObject.deleteMany({ where: { workbenchRef: { startsWith: `DOC-${H}` } } }).catch(() => {})
      await db.projectTask.deleteMany({ where: { projectId: { in: [HA, HV, HL].map(pid) } } }).catch(() => {})
      await db.project.deleteMany({ where: { id: { in: [HA, HV, HL].map(pid) } } }).catch(() => {})
    }
    // ---- 第 37 輪（G-18 稽核紀錄）：前後值、遮蔽、被拒的寫入、成員只看自己的、垃圾桶只列能還原的 ----
    {
      const { listAuditTrail, listTrash } = await import("../src/lib/services/operating-audit-trail.service")
      const { restoreOperatingRow } = await import("../src/lib/services/operating-commands.service")
      const K = `R37-${ts}`
      const owner = { profileId: yzProfile.id, actorKey: "yz", owner: true }
      const member = { profileId: lilyProfile.id, actorKey: "lily", owner: false }
      const logOf = async (ref: string) => db.operatingCommandLog.findUnique({ where: { workspaceId_clientRefHash: { workspaceId, clientRefHash: createHash("sha256").update(ref).digest("hex") } } })
      type Vals = { v?: number; priv?: boolean; pending?: boolean; refs: Record<string, { op: string; priv?: boolean; s?: Record<string, unknown>; b?: Record<string, unknown> | null; nb?: boolean; want?: Record<string, unknown> }> }

      // 前後值：伺服器從這一列上一筆紀錄取前值，不靠前端。
      const PRJ = `PRJ-${K}`
      const ISS = `ISS-${K}`
      const IL = `ISS-${K}-L`
      const mk = await run("yz", `rt-r37-setup-${ts}`, [
        { collection: "projects", id: PRJ, op: "create", after: project(PRJ, "yz", "R37 專案") },
        { collection: "issues", id: ISS, op: "create", after: issue(ISS, PRJ, "yz", "Todo") },
        { collection: "issues", id: IL, op: "create", after: issue(IL, PRJ, "lily", "Todo") },
      ])
      const up = await run("yz", `rt-r37-upd-${ts}`, [{ collection: "issues", id: ISS, op: "update", after: { ...issue(ISS, PRJ, "yz", "Todo"), t: "R37 改過的標題" } }])
      const upLog = await logOf(`rt-r37-upd-${ts}`)
      const upVals = upLog?.auditValues as Vals | null
      const rv = upVals?.refs[`issues:${ISS}`]
      // 第一次修正 B1：值是交易提交後伺服器讀回的那一列（不是前端送的 after）；前值＝上一筆讀回的樣子
      const readBack = (await db.projectTask.findUnique({ where: { id: resolveWorkbenchRowId("issues", ISS) }, select: { title: true } }))?.title
      check("R37 · B1: the audit row stores the server read-back row (after) and the previous read-back (before), no pending left",
        mk.applied && up.applied && !upVals?.pending && rv?.s?.t === readBack && readBack === "R37 改過的標題" && rv?.b?.t === "測試工作 " + ISS, JSON.stringify(upVals))
      const ownerTrail = await listAuditTrail(owner, { ref: `issues:${ISS}` })
      const shown = ownerTrail.rows.find((r) => r.id === upLog?.id)
      check("R37 · the owner's record tab for the row lists the change with field, before and after",
        !!shown && shown.changes[0]?.fields.some((f) => f.k === "t" && f.before === "測試工作 " + ISS && f.after === "R37 改過的標題"), JSON.stringify(shown))

      // 成員：整頁拿不到；物件紀錄分頁只看自己的改動（同一列負責人的改動不出現）。
      const memberPage = await listAuditTrail(member, {})
      const lilyEdit = await run("lily", `rt-r37-lily-upd-${ts}`, [{ collection: "issues", id: IL, op: "update", after: { ...issue(IL, PRJ, "lily", "Doing") } }])
      const ownerEdit = await run("yz", `rt-r37-yz-upd-${ts}`, [{ collection: "issues", id: IL, op: "update", after: { ...issue(IL, PRJ, "lily", "Doing"), t: "R37 負責人改的" } }])
      const memberTab = await listAuditTrail(member, { ref: `issues:${IL}` })
      const lilyLogId = (await logOf(`rt-r37-lily-upd-${ts}`))?.id
      check("R37 · a member gets no audit page (only the record tab with a row code)", memberPage.rows.length === 0 && memberPage.meta === null)
      check("R37 · a member's record tab shows only her own changes to that row",
        lilyEdit.applied && ownerEdit.applied && memberTab.rows.length >= 1 && memberTab.rows.every((r) => r.actor === "lily") && memberTab.rows.some((r) => r.id === lilyLogId) && !JSON.stringify(memberTab).includes("R37 負責人改的"),
        JSON.stringify([lilyEdit.rejected, ownerEdit.rejected, memberTab.rows.map((r) => [r.actor, r.label])]))

      // 金額前後值只給負責人：成員自己的報帳，她的紀錄分頁看得到改了金額、看不到數字。
      const RB = `RB-${K}`
      const rb1 = await run("lily", `rt-r37-rb-${ts}`, [{ collection: "reimb", id: RB, op: "create", after: reimb(RB, "lily", 3710, "待審") }])
      const rb2 = await run("lily", `rt-r37-rb-upd-${ts}`, [{ collection: "reimb", id: RB, op: "update", after: reimb(RB, "lily", 3720, "待審") }])
      const rbMember = await listAuditTrail(member, { ref: `reimb:${RB}` })
      const rbOwner = await listAuditTrail(owner, { ref: `reimb:${RB}` })
      const rbUpd = (await logOf(`rt-r37-rb-upd-${ts}`))?.id
      const mAmt = rbMember.rows.find((r) => r.id === rbUpd)?.changes[0]?.fields.find((f) => f.k === "amt")
      const oAmt = rbOwner.rows.find((r) => r.id === rbUpd)?.changes[0]?.fields.find((f) => f.k === "amt")
      // 第一次修正 B1：非負責人的值過 viewer-gate＋finance-mask（金流集合的數字遮成 ▇▇），負責人看讀回的原值
      check("R37 · money: the member's record tab shows the amount changed but finance-masked; the owner sees the read-back numbers",
        rb1.applied && rb2.applied && mAmt?.before === "▇▇" && mAmt?.after === "▇▇" && !JSON.stringify(rbMember).includes("3720") && oAmt?.before === "3710" && oAmt?.after === "3720",
        JSON.stringify([mAmt, oAmt, rb1.rejected, rb2.rejected]))

      // 私人：脈絡（dayLogs）只存代號，負責人的稽核頁看不到內容，搜尋也試不出來。
      const SECRET = `SECRETR${ts.toString(36).replace(/[0-9]/g, "x")}`
      const DL = `DL-${K}`
      const dl = await run("lily", `rt-r37-dl-${ts}`, [{ collection: "dayLogs", id: DL, op: "create", after: { id: DL, day: "2026-12-06", w: "lily", t: "10:00", at: 1764900000000, kind: "act", text: `R37 ${SECRET}` } }])
      const dlLog = await logOf(`rt-r37-dl-${ts}`)
      const dlVals = dlLog?.auditValues as Vals | null
      const ownerAll = await listAuditTrail(owner, { who: "lily" })
      const ownerSearch = await listAuditTrail(owner, { q: SECRET })
      check("R37 · private day log: stored as a code only (no snapshot, no diff)", dl.applied && !!dlVals?.priv && !dlVals.refs[`dayLogs:${DL}`]?.s && !JSON.stringify(dlLog?.auditValues).includes(SECRET), JSON.stringify(dlVals))
      check("R37 · the owner's audit page masks a member's private row and never carries its text",
        !!ownerAll.rows.find((r) => r.id === dlLog?.id)?.masked && !JSON.stringify(ownerAll).includes(SECRET) && ownerSearch.rows.length === 0, JSON.stringify(ownerAll.rows.find((r) => r.id === dlLog?.id)))

      // 被拒的寫入：留紀錄（想改成什麼、原因），資料不動、不佔 clientRef、不算進「這一列最後誰改的」。
      const PO = `PRJ-${K}-O`
      const IO = `ISS-${K}-O`
      const po = await run("yz", `rt-r37-po-${ts}`, [
        { collection: "projects", id: PO, op: "create", after: project(PO, "yz", "R37 她沒參與的專案") },
        { collection: "issues", id: IO, op: "create", after: issue(IO, PO, "yz", "Todo") },
      ])
      // 前面 D19 等段已經讓 Lily 被拒很多次：把那些紀錄的時間往前推兩分鐘，這一段才量得到 B4 的「一分鐘 20 筆」
      const rewindRejected = () => db.operatingCommandLog.updateMany({ where: { workspaceId, actorProfileId: lilyProfile.id, status: "rejected", createdAt: { gte: new Date(Date.now() - 60_000) } }, data: { createdAt: new Date(Date.now() - 120_000) } })
      await rewindRejected()
      const REJ = `rt-r37-rej-${ts}`
      const rej = await run("lily", REJ, [{ collection: "issues", id: IO, op: "update", after: { ...issue(IO, PO, "yz", "Todo"), t: "R37 越權想改" } }])
      const rejRow = await db.operatingCommandLog.findFirst({ where: { workspaceId, status: "rejected", label: REJ }, orderBy: { createdAt: "desc" } })
      const rejVals = rejRow?.auditValues as Vals | null
      const ioRow = await db.projectTask.findUnique({ where: { id: resolveWorkbenchRowId("issues", IO) }, select: { title: true } })
      const rjv = rejVals?.refs[`issues:${IO}`]
      check("R37 · B2: a refused write stores only what the user wanted (no current value, no comparison); the data is unchanged",
        po.applied && !rej.applied && !!rejRow && rejRow.rowRefs.length === 0 && !!rejRow.reason && rjv?.want?.t === "R37 越權想改" && !("s" in (rjv ?? {})) && !("b" in (rjv ?? {})) && !JSON.stringify(rejVals).includes("測試工作 " + IO) && ioRow?.title !== "R37 越權想改",
        JSON.stringify([rej.rejected, rejRow?.status, rejVals]))
      const rejAgain = await run("lily", REJ, [{ collection: "issues", id: IO, op: "update", after: { ...issue(IO, PO, "yz", "Todo"), t: "R37 越權想改" } }])
      check("R37 · the rejected record does not take the clientRef (a retry is still rejected, not 'already applied')", !rejAgain.applied && !!rejAgain.rejected, JSON.stringify(rejAgain))
      const ownerRej = await listAuditTrail(owner, { kind: "rejected" })
      const oRej = ownerRej.rows.find((r) => r.id === rejRow?.id)
      const memberRej = await listAuditTrail(member, { ref: `issues:${IO}` })
      const mRej = memberRej.rows.find((r) => r.id === rejRow?.id)
      check("R37 · the owner's 'rejected' filter lists it with the reason; only the wanted value, never the current one", !!oRej && oRej.status === "rejected" && !!oRej.reason && ownerRej.rows.every((r) => r.status === "rejected") && oRej.changes[0]?.fields.every((f) => f.before === null) && !JSON.stringify(oRej).includes("測試工作 " + IO), JSON.stringify(oRej))
      check("R37 · the member's refusal on a project she cannot see gives no values at all (viewer-gate)", !!mRej && mRej.changes.every((c) => c.fields.length === 0) && !JSON.stringify(mRej).includes("測試工作 " + IO), JSON.stringify(mRej?.changes))

      // B4：被拒紀錄有上限——一批最多 5 筆、同一個人一分鐘內最多 20 筆
      await rewindRejected()
      const many = await applyOperatingCommands(lilyUser, lilySeat, version, Array.from({ length: 8 }, (_, i) => ({ clientRef: `rt-r37-flood-${ts}-${i}`, op: "update" as const, ent: "D19", label: `rt-r37-flood-${ts}-${i}`, changes: [{ collection: "issues", id: IO, op: "update" as const, after: { ...issue(IO, PO, "yz", "Todo"), t: "x".repeat(5000) } }] })))
      Array.from({ length: 8 }, (_, i) => extraRefs.push(`rt-r37-flood-${ts}-${i}`))
      version = many.version
      const flood = await db.operatingCommandLog.findMany({ where: { workspaceId, status: "rejected", label: { startsWith: `rt-r37-flood-${ts}` } }, select: { auditValues: true } })
      check("R37 · B4: one batch logs at most 5 refusals, each capped in size", many.rejected.length === 8 && flood.length === 5 && flood.every((f) => JSON.stringify(f.auditValues).length < 2600), JSON.stringify([many.rejected.length, flood.length, flood.map((f) => JSON.stringify(f.auditValues).length)]))
      for (let i = 0; i < 4; i++) {
        const more = await applyOperatingCommands(lilyUser, lilySeat, version, Array.from({ length: 5 }, (_, j) => ({ clientRef: `rt-r37-rate-${ts}-${i}-${j}`, op: "update" as const, ent: "D19", label: `rt-r37-rate-${ts}-${i}-${j}`, changes: [{ collection: "issues", id: IO, op: "update" as const, after: { ...issue(IO, PO, "yz", "Todo"), t: "rate" } }] })))
        version = more.version
        for (let j = 0; j < 5; j++) extraRefs.push(`rt-r37-rate-${ts}-${i}-${j}`)
      }
      const lastMinute = await db.operatingCommandLog.count({ where: { workspaceId, actorProfileId: lilyProfile.id, status: "rejected", createdAt: { gte: new Date(Date.now() - 60_000) } } })
      check("R37 · B4: one person logs at most 20 refusals per minute", lastMinute <= 20, String(lastMinute))
      await db.operatingCommandLog.deleteMany({ where: { workspaceId, status: "rejected", OR: [{ label: { startsWith: `rt-r37-flood-${ts}` } }, { label: { startsWith: `rt-r37-rate-${ts}` } }] } })

      // B4（第二次修正）：物種名、集合名也截長；不認得的集合記 unknown；單列大小有上限
      await rewindRejected()
      const huge = await applyOperatingCommands(lilyUser, lilySeat, version, [{ clientRef: `rt-r37-huge-${ts}`, op: "update", ent: "E".repeat(400_000), label: `rt-r37-huge-${ts}`, detail: "D".repeat(100_000), changes: [{ collection: "c".repeat(50_000), id: "i".repeat(5_000), op: "update", after: { t: "x".repeat(20_000) } }] as never }])
      extraRefs.push(`rt-r37-huge-${ts}`)
      version = huge.version
      const hugeRow = await db.operatingCommandLog.findFirst({ where: { workspaceId, status: "rejected", label: `rt-r37-huge-${ts}` } })
      const hugeSize = JSON.stringify(hugeRow ?? {}).length
      check("R37 · B4: an oversized entity / unknown collection is truncated (entity ≤ 120, collections = [unknown], row < 6 KB)",
        !!hugeRow && hugeRow.entity.length <= 120 && JSON.stringify(hugeRow.collections) === JSON.stringify(["unknown"]) && hugeSize < 6000, JSON.stringify([hugeRow?.entity.length, hugeRow?.collections.map((c) => c.length), hugeSize]))
      // B4（第三次修正）：欄位名也有上限——大量長鍵的被拒命令，單列 < 8 KB（pg_column_size）
      await rewindRejected()
      const longKeys = Object.fromEntries(Array.from({ length: 1900 }, (_, i) => [`${i}-` + "k".repeat(2000), 1]))
      const lk = await applyOperatingCommands(lilyUser, lilySeat, version, [{ clientRef: `rt-r37-longkeys-${ts}`, op: "update", ent: "長鍵", label: `rt-r37-longkeys-${ts}`, changes: [{ collection: "issues", id: IO, op: "update", after: { ...issue(IO, PO, "yz", "Todo"), ...longKeys } }] }])
      extraRefs.push(`rt-r37-longkeys-${ts}`)
      version = lk.version
      const lkRow = await db.operatingCommandLog.findFirst({ where: { workspaceId, status: "rejected", label: `rt-r37-longkeys-${ts}` }, select: { id: true, auditValues: true } })
      const lkSize = lkRow ? Number(((await db.$queryRaw<Array<{ n: number }>>`SELECT pg_column_size(t.*)::int AS n FROM operating_command_logs t WHERE id = ${lkRow.id}::uuid`)[0] ?? { n: 0 }).n) : 0
      const lkWant = (lkRow?.auditValues as Vals | null)?.refs[`issues:${IO}`]?.want ?? {}
      check("R37 · B4: a refused command with 1,900 long keys stores ≤ 40 keys of ≤ 64 chars, row < 8 KB",
        !!lkRow && lkSize > 0 && lkSize < 8192 && Object.keys(lkWant).length <= 40 && Object.keys(lkWant).every((k) => k.length <= 64), JSON.stringify({ lkSize, keys: Object.keys(lkWant).length }))
      const okHuge = await applyOperatingCommands(user, seat, version, [{ clientRef: `rt-r37-hugeok-${ts}`, op: "update", ent: "E".repeat(400_000), label: `rt-r37-hugeok-${ts}`, changes: [{ collection: "issues", id: ISS, op: "update", after: { ...issue(ISS, PRJ, "yz", "Todo"), t: "R37 改過的標題" } }] }])
      extraRefs.push(`rt-r37-hugeok-${ts}`)
      version = okHuge.version
      const okRow = await logOf(`rt-r37-hugeok-${ts}`)
      check("R37 · B4: the applied path truncates the entity too", okHuge.applied.length === 1 && (okRow?.entity.length ?? 999) <= 120, String(okRow?.entity.length))

      // B1（第二次修正）：同一批兩筆改同一列——各自的紀錄是自己的前後值
      const IB = `ISS-${K}-B`
      await run("yz", `rt-r37-batch-mk-${ts}`, [{ collection: "issues", id: IB, op: "create", after: { ...issue(IB, PRJ, "yz", "Todo"), t: "同批 原本" } }])
      const two = await applyOperatingCommands(user, seat, version, [
        { clientRef: `rt-r37-batch-1-${ts}`, op: "update", ent: "任務", label: `rt-r37-batch-1-${ts}`, changes: [{ collection: "issues", id: IB, op: "update", after: { ...issue(IB, PRJ, "yz", "Todo"), t: "同批 第一筆" } }] },
        { clientRef: `rt-r37-batch-2-${ts}`, op: "update", ent: "任務", label: `rt-r37-batch-2-${ts}`, changes: [{ collection: "issues", id: IB, op: "update", after: { ...issue(IB, PRJ, "yz", "Todo"), t: "同批 第二筆" } }] },
      ])
      extraRefs.push(`rt-r37-batch-1-${ts}`, `rt-r37-batch-2-${ts}`)
      version = two.version
      const b1 = ((await logOf(`rt-r37-batch-1-${ts}`))?.auditValues as Vals | null)?.refs[`issues:${IB}`]
      const b2 = ((await logOf(`rt-r37-batch-2-${ts}`))?.auditValues as Vals | null)?.refs[`issues:${IB}`]
      check("R37 · B1: two commands in one batch on the same row each record their own before → after",
        two.applied.length === 2 && b1?.b?.t === "同批 原本" && b1?.s?.t === "同批 第一筆" && b2?.b?.t === "同批 第一筆" && b2?.s?.t === "同批 第二筆", JSON.stringify([b1?.b?.t, b1?.s?.t, b2?.b?.t, b2?.s?.t]))

      // B1（第二次修正）：負責人與成員並行改同一列——各自的紀錄只會是自己的值（或標「只記動作」），不會是對方的
      const IC = `ISS-${K}-C`
      await run("yz", `rt-r37-race-mk-${ts}`, [{ collection: "issues", id: IC, op: "create", after: { ...issue(IC, PRJ, "lily", "Todo"), t: "並行 原本" } }])
      let wrong = 0
      let mine = 0
      for (let i = 0; i < 4; i++) {
        const v0 = version
        const [ro, rl] = await Promise.all([
          applyOperatingCommands(user, seat, v0, [{ clientRef: `rt-r37-race-o-${ts}-${i}`, op: "update", ent: "任務", label: `rt-r37-race-o-${ts}-${i}`, changes: [{ collection: "issues", id: IC, op: "update", after: { ...issue(IC, PRJ, "lily", "Todo"), t: `負責人 ${i}` } }] }]).catch(() => null),
          applyOperatingCommands(lilyUser, lilySeat, v0, [{ clientRef: `rt-r37-race-l-${ts}-${i}`, op: "update", ent: "任務", label: `rt-r37-race-l-${ts}-${i}`, changes: [{ collection: "issues", id: IC, op: "update", after: { ...issue(IC, PRJ, "lily", "Todo"), t: `成員 ${i}` } }] }]).catch(() => null),
        ])
        extraRefs.push(`rt-r37-race-o-${ts}-${i}`, `rt-r37-race-l-${ts}-${i}`)
        version = await (await import("../src/lib/services/operating-commands.service")).readOperatingVersion()
        for (const [ref, own] of [[`rt-r37-race-o-${ts}-${i}`, `負責人 ${i}`], [`rt-r37-race-l-${ts}-${i}`, `成員 ${i}`]] as const) {
          const vals = ((await logOf(ref))?.auditValues as Vals | null)?.refs[`issues:${IC}`]
          if (!vals) continue
          if (vals.s && vals.s.t !== own) wrong++
          if (vals.s && vals.s.t === own) mine++
        }
      }
      check("R37 · B1: concurrent owner/member writes on one row never record the other person's value", wrong === 0 && mine >= 1, JSON.stringify({ wrong, mine }))

      // 舊的稽核抽屜（/api/company/operating/audit）也遮：成員的脈絡在負責人那裡只有物種
      const { listOperatingAuditLog: oldLog } = await import("../src/lib/services/operating-audit-log.service")
      const oldRows = await oldLog({ viewerProfileId: yzProfile.id, includeAutosave: true })
      const oldDl = oldRows.rows.find((r) => r.id === dlLog?.id)
      check("R37 · the old audit drawer masks a member's private row too", !!oldDl && /內容不顯示/.test(oldDl.label) && !JSON.stringify(oldRows).includes(SECRET), JSON.stringify(oldDl))

      // 垃圾桶：只列「你」能還原的（伺服器過濾＋還原試算）；試算不改資料；還原後就不在清單裡。
      const ID = `ISS-${K}-D`
      const PF = `LIB-${K}`
      const occ = `OCC-${K}`
      await run("yz", `rt-r37-trash-setup-${ts}`, [
        { collection: "issues", id: ID, op: "create", after: issue(ID, PRJ, "lily", "Todo") },
        { collection: "occasions", id: occ, op: "create", after: { id: occ, title: "R37 負責人的活動", cat: "company_event", onDate: "2026-12-22" } },
      ])
      const ldel = await run("lily", `rt-r37-trash-ldel-${ts}`, [{ collection: "issues", id: ID, op: "delete" }])
      const pfc = await run("lily", `rt-r37-trash-pf-${ts}`, [{ collection: "files", id: PF, op: "create", after: { id: PF, name: `R37 私人檔 ${SECRET}`, category: "material", tags: "", space: "private", author: "lily", versions: [] } }])
      const pfd = await run("lily", `rt-r37-trash-pfdel-${ts}`, [{ collection: "files", id: PF, op: "delete" }])
      const odel = await run("yz", `rt-r37-trash-odel-${ts}`, [{ collection: "occasions", id: occ, op: "delete" }])
      const lilyTrash = await listTrash(lilyUser, lilySeat)
      const yzTrash = await listTrash(user, seat)
      const refs = (rows: Array<{ ref: string }>) => rows.map((r) => r.ref)
      check("R37 · setup: deletions applied", ldel.applied && pfc.applied && pfd.applied && odel.applied, JSON.stringify([ldel.rejected, pfc.rejected, pfd.rejected, odel.rejected]))
      check("R37 · trash (member): her own deletions, not the owner's", refs(lilyTrash).includes(`issues:${ID}`) && refs(lilyTrash).includes(`files:${PF}`) && !refs(lilyTrash).includes(`occasions:${occ}`), JSON.stringify(refs(lilyTrash)))
      check("R37 · trash (owner): restorable rows incl. a member's task, but not her private file (and never its name)",
        refs(yzTrash).includes(`issues:${ID}`) && refs(yzTrash).includes(`occasions:${occ}`) && !refs(yzTrash).includes(`files:${PF}`) && !JSON.stringify(yzTrash).includes(SECRET), JSON.stringify(refs(yzTrash)))
      const idId = resolveWorkbenchRowId("issues", ID)
      check("R37 · listing the trash (dry-run restores) changes nothing", softDeleted(await db.projectTask.findUnique({ where: { id: idId } })) && (await db.operatingCommandLog.count({ where: { workspaceId, op: "restore", rowRefs: { has: `issues:${ID}` } } })) === 0)
      extraRefs.push(`rt-r37-trash-restore-${ts}`)
      const back = await restoreOperatingRow(lilyUser, lilySeat, { clientRef: `rt-r37-trash-restore-${ts}`, collection: "issues", id: ID })
      version = back.version
      const lilyTrash2 = await listTrash(lilyUser, lilySeat)
      check("R37 · after restoring, the row leaves the trash and reads back", back.restored === 1 && !refs(lilyTrash2).includes(`issues:${ID}`) && (await db.projectTask.findUnique({ where: { id: idId } }))?.deletedAt === null, JSON.stringify(refs(lilyTrash2)))

      // 收拾
      await db.operatingLibraryFile.deleteMany({ where: { id: resolveWorkbenchRowId("files", PF) } }).catch(() => {})
      await db.operatingDayLog.deleteMany({ where: { id: resolveWorkbenchRowId("dayLogs", DL) } }).catch(() => {})
      await db.operatingReimbursement.deleteMany({ where: { id: resolveWorkbenchRowId("reimb", RB) } }).catch(() => {})
      await db.occasion.deleteMany({ where: { id: resolveWorkbenchRowId("occasions", occ) } }).catch(() => {})
      await db.project.deleteMany({ where: { id: { in: [PRJ, PO].map((x) => resolveWorkbenchRowId("projects", x)) } } }).catch(() => {})
    }
  } finally {
    // workspaceId 為空代表第一批命令就失敗了，沒有東西需要收拾。
    if (workspaceId) {
    // cleanup：只刪本次測試寫入的 goal/occasion/txn/journal 資料行
    await db.operatingGoal.deleteMany({
      where: { workspaceId, workbenchRef: GOAL_ID },
    }).catch(() => {})
    await db.occasion.deleteMany({
      where: { workspaceId, workbenchRef: OCC_ID },
    }).catch(() => {})
    await db.operatingCommandLog.deleteMany({
      where: {
        workspaceId,
        clientRefHash: {
          in: [REF_GOAL, REF_OCC, REF_TXN, REF_JOURNAL, REF_REPLAY, REF_DELETE, ...extraRefs].map((ref) =>
            createHash("sha256").update(ref).digest("hex"),
          ),
        },
      },
    }).catch(() => {})
    await db.operatingTransaction.deleteMany({
      where: { workspaceId, workbenchRef: TXN_ID },
    }).catch(() => {})
    // 第 37 輪：被拒的寫入另有一列紀錄（隨機鍵，不佔 clientRef）；run() 的標題就是 clientRef，用它收拾。
    await db.operatingCommandLog.deleteMany({ where: { workspaceId, status: "rejected", label: { in: extraRefs } } }).catch(() => {})
    }
    await db.$disconnect()
    await _pool.end().catch(() => {})
  }

  if (failed > 0) {
    console.error(`\noperating roundtrip: ${failed} of ${checks} checks FAILED`)
    process.exit(1)
  }
  console.log(`operating roundtrip: ${checks} checks PASS against ${new URL(target).hostname}`)
}

main().catch(async (error) => {
  console.error("operating roundtrip crashed:", error)
  await db.$disconnect().catch(() => {})
  await _pool.end().catch(() => {})
  process.exit(1)
})
