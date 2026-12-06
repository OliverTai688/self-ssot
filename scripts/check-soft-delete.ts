/**
 * 全面軟刪除與 30 天還原（第 40 輪 Owner #57）的檢查。不連資料庫。
 *
 * 1. 行為：用假的 client 驗 src/lib/soft-delete.ts 的改寫（讀取排除、delete→update、交易裡也生效、
 *    include／_count、同代號重建、還原模式）。
 * 2. 靜態：schema 欄位、關聯登記與 schema 一致、命令管線的刪除點都登記了、硬刪管道只給排程、
 *    migration 的 partial unique index、排程要 CRON_SECRET 且硬刪預設關閉、沒有繞過的原生 SQL。
 * 實際資料庫上的往返（刪除→讀不到→還原→第 31 天排程）在 ops:roundtrip 的 R40 段。
 */
import fs from "node:fs"
import path from "node:path"

import {
  SOFT_DELETE_LIST_RELATIONS,
  SOFT_DELETE_MODELS,
  liveFilter,
  primaryKeyOf,
  withSoftDelete,
  withSoftDeleteScope,
} from "../src/lib/soft-delete"

let failed = 0
let total = 0
function check(name: string, ok: boolean, detail = "") {
  total += 1
  if (!ok) {
    failed += 1
    console.error(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`)
  }
}

/* ------------------------------------------------------------------ */
/* 1. 行為（假的 client）                                              */
/* ------------------------------------------------------------------ */

type Call = { client: string; model: string; op: string; args: Record<string, unknown> }
/** 還原模式下 findMany 回的列（依 delegate 名稱）；沒設就回 buried 的 id。 */
const fakeRows: Record<string, Array<Record<string, unknown>>> = {}
const calls: Call[] = []
function fakeClient(label: string, buried: Set<string> = new Set()): Record<string, unknown> {
  const delegates = new Map<string, unknown>()
  const delegate = (model: string) => {
    if (!delegates.has(model)) {
      delegates.set(
        model,
        new Proxy(
          {},
          {
            get: (_t, op: string) => async (args: Record<string, unknown> = {}) => {
              calls.push({ client: label, model, op, args })
              const where = (args.where ?? {}) as Record<string, unknown>
              if (op === "findUnique") {
                const id = String(where.id ?? "")
                const deletedAt = where.deletedAt as Record<string, unknown> | undefined
                return deletedAt && deletedAt.not === null && buried.has(id) ? { id } : null
              }
              if (op === "findMany") return (fakeRows[model] ?? [...buried].map((id) => ({ id, deletedById: "member-1" })))
              if (op === "count") return 0
              if (op === "updateMany" || op === "deleteMany") return { count: 1 }
              return { id: "x" }
            },
          },
        ),
      )
    }
    return delegates.get(model)
  }
  const target: Record<string, unknown> = {
    $transaction: async (fn: (tx: unknown) => unknown) => fn(fakeClient(`${label}:tx`, buried)),
  }
  for (const name of ["occasion", "projectTask", "projectObjective", "project", "timeSpine", "operatingProjectProfile", "operatingComment", "profile", "operatingLibraryFile", "projectFolder"]) {
    Object.defineProperty(target, name, { get: () => delegate(name), enumerable: true })
  }
  return target
}
const last = () => calls[calls.length - 1]
const andOf = (call: Call) => ((call.args.where as Record<string, unknown>)?.AND ?? []) as Array<Record<string, unknown>>

async function behaviour() {
  const db = withSoftDelete(fakeClient("base", new Set(["buried-id"]))) as Record<string, Record<string, (a?: unknown) => Promise<unknown>>> & {
    $transaction: (fn: (tx: Record<string, Record<string, (a?: unknown) => Promise<unknown>>>) => Promise<unknown>) => Promise<unknown>
  }

  await db.occasion.findMany({ where: { workspaceId: "w" } })
  check("reads exclude deleted rows (deletedAt: null added)", JSON.stringify(andOf(last())) === JSON.stringify([{ deletedAt: null }]) && (last().args.where as Record<string, unknown>).workspaceId === "w", JSON.stringify(last().args))

  await db.occasion.findMany({ where: { workspaceId: "w", deletedAt: { not: null } } })
  check("an explicit deletedAt in where is respected (no injection)", !("AND" in (last().args.where as object)))

  await db.occasion.count({ where: { id: "a" } })
  check("count excludes deleted rows", andOf(last()).some((f) => f.deletedAt === null))

  await db.projectTask.findUnique({ where: { id: "t" } })
  check("findUnique keeps the unique key and adds the parent chain (task → project)", (last().args.where as Record<string, unknown>).id === "t" && JSON.stringify(andOf(last())) === JSON.stringify([{ deletedAt: null, project: { deletedAt: null } }]), JSON.stringify(last().args))

  check(
    "the parent chain goes all the way up (objective → milestone → phase → project)",
    JSON.stringify(liveFilter("ProjectObjective")) ===
      JSON.stringify({ deletedAt: null, milestone: { deletedAt: null, phaseNode: { deletedAt: null, project: { deletedAt: null } } } }),
    JSON.stringify(liveFilter("ProjectObjective")),
  )

  await db.operatingProjectProfile.findMany({ where: { project: { workspaceId: "w" } }, include: { project: true } })
  check("child-only tables are filtered through the parent", JSON.stringify(andOf(last())) === JSON.stringify([{ project: { deletedAt: null } }]))

  await db.project.findUnique({ where: { id: "p" }, include: { tasks: true, _count: { select: { tasks: true } } } })
  const inc = last().args.include as Record<string, Record<string, unknown>>
  check("include of a list relation excludes deleted children", JSON.stringify(inc.tasks.where).includes('"deletedAt":null'), JSON.stringify(inc))
  check("_count of a list relation excludes deleted children", JSON.stringify((inc._count as Record<string, Record<string, Record<string, unknown>>>).select.tasks.where).includes('"deletedAt":null'), JSON.stringify(inc._count))

  await withSoftDeleteScope({ actorProfileId: "actor-1" }, () => db.occasion.deleteMany({ where: { id: "a", workspaceId: "w" } }))
  const del = last()
  const delData = del.args.data as Record<string, unknown>
  check("deleteMany becomes updateMany that stamps deletedAt and the deleter", del.op === "updateMany" && delData.deletedAt instanceof Date && delData.deletedById === "actor-1" && (del.args.where as Record<string, unknown>).deletedAt === null, JSON.stringify(del))

  await db.occasion.delete({ where: { id: "a" } })
  check("delete becomes update (still throws not-found on a missing/deleted row)", last().op === "update" && (last().args.where as Record<string, unknown>).deletedAt === null)

  await db.timeSpine.deleteMany({ where: { refId: "a" } })
  check("unregistered tables (derived spine) are still really deleted", last().op === "deleteMany" && last().model === "timeSpine")

  await db.$transaction(async (tx) => {
    await tx.occasion.deleteMany({ where: { id: "b" } })
    await tx.occasion.findFirst({ where: { id: "b" } })
  })
  const txCalls = calls.filter((c) => c.client === "base:tx")
  check("inside $transaction(async (tx) => …) the tx client is wrapped too", txCalls[0]?.op === "updateMany" && andOf(txCalls[1] ?? { client: "", model: "", op: "", args: {} }).some((f) => f.deletedAt === null), JSON.stringify(txCalls.map((c) => c.op)))

  await withSoftDeleteScope({ actorProfileId: "actor-2" }, () => db.operatingComment.updateMany({ where: { id: "c" }, data: { deletedAt: new Date() } }))
  check("legacy soft deletes (update setting deletedAt) record the deleter", (last().args.data as Record<string, unknown>).deletedById === "actor-2")

  const revived: string[] = []
  await withSoftDeleteScope({ revived }, () =>
    db.occasion.upsert({ where: { id: "buried-id" }, create: { id: "buried-id", title: "新內容", workspaceId: "w" }, update: { title: "新內容" } }),
  )
  const rev = last()
  const revData = rev.args.data as Record<string, unknown>
  check("upsert onto a deleted row revives it with the new content (D2)", rev.op === "update" && revData.deletedAt === null && revData.deletedById === null && revData.title === "新內容" && revData.workspaceId === "w" && !("id" in revData) && revived.includes("Occasion"), JSON.stringify(rev))

  await db.occasion.upsert({ where: { id: "fresh" }, create: { id: "fresh", title: "x" }, update: { title: "x" } })
  check("upsert onto a live/new row is untouched", last().op === "upsert")

  const who = (actorKey: string, profileId: string) => ({ actorKey, profileId })
  const restore = { since: new Date(Date.now() - 30 * 86400e3), deletedBy: "member-1", who: who("lily", "member-1"), restored: [] as Array<{ model: string; ids: string[] }> }
  await withSoftDeleteScope({ restore }, () => db.occasion.deleteMany({ where: { id: "buried-id", workspaceId: "w" } }))
  const sel = calls[calls.length - 2]
  const upd = last()
  const selWhere = sel.args.where as Record<string, Record<string, unknown> | string>
  check(
    "restore mode: the delete branch revives only rows deleted within 30 days by this member",
    sel.op === "findMany" && (selWhere.deletedAt as Record<string, unknown>).gte === restore.since && upd.op === "updateMany" && (upd.args.data as Record<string, unknown>).deletedAt === null && restore.restored[0]?.ids[0] === "buried-id",
    JSON.stringify([sel, upd]),
  )
  fakeRows.occasion = [{ id: "someone-elses", deletedById: "member-2" }]
  const other = { ...restore, restored: [] as Array<{ model: string; ids: string[] }> }
  await withSoftDeleteScope({ restore: other }, () => db.occasion.deleteMany({ where: { id: "someone-elses" } }))
  check("restore mode: a member cannot revive what someone else deleted", other.restored.length === 0 && last().op === "findMany")

  // #60：私人列逐列判斷——負責人（deletedBy=null）也不能還原成員的私人檔／個人資料夾；作者本人且本人刪的才可以。
  fakeRows.operatingLibraryFile = [{ id: "f1", space: "private", authorKey: "lily", deletedById: "member-1" }]
  fakeRows.projectFolder = [{ id: "d1", space: "personal", createdByProfileId: "member-1", deletedById: "member-1" }]
  const ownerTry = { since: restore.since, deletedBy: null, who: who("yz", "owner-1"), restored: [] as Array<{ model: string; ids: string[] }> }
  await withSoftDeleteScope({ restore: ownerTry }, async () => {
    await db.operatingLibraryFile.deleteMany({ where: { id: "f1" } })
    await db.projectFolder.updateMany({ where: { id: "d1" }, data: { deletedAt: new Date() } })
  })
  check("#60: the owner cannot restore a member's private file or personal folder", ownerTry.restored.length === 0, JSON.stringify(ownerTry.restored))
  const selfTry = { since: restore.since, deletedBy: "member-1", who: who("lily", "member-1"), restored: [] as Array<{ model: string; ids: string[] }> }
  await withSoftDeleteScope({ restore: selfTry }, async () => {
    await db.operatingLibraryFile.deleteMany({ where: { id: "f1" } })
    await db.projectFolder.updateMany({ where: { id: "d1" }, data: { deletedAt: new Date() } })
  })
  check("#60: the author who deleted her private file and folder can restore them", selfTry.restored.length === 2, JSON.stringify(selfTry.restored))
  fakeRows.operatingLibraryFile = [{ id: "f2", space: "team", authorKey: "lily", deletedById: "member-1" }]
  const ownerTeam = { since: restore.since, deletedBy: null, who: who("yz", "owner-1"), restored: [] as Array<{ model: string; ids: string[] }> }
  await withSoftDeleteScope({ restore: ownerTeam }, () => db.operatingLibraryFile.deleteMany({ where: { id: "f2" } }))
  check("the owner can still restore a member's team file", ownerTeam.restored.length === 1)
}

/* ------------------------------------------------------------------ */
/* 2. 靜態                                                             */
/* ------------------------------------------------------------------ */

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8")
const schema = read("prisma/schema.prisma")
const models = new Map<string, string>()
for (const [, name, body] of schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) models.set(name, body)

function staticChecks() {
  for (const [model, spec] of Object.entries(SOFT_DELETE_MODELS)) {
    const body = models.get(model)
    check(`registered model exists: ${model}`, !!body)
    if (!body) continue
    if (spec.own) {
      check(`${model} has deletedAt and deletedById`, /^\s+deletedAt\s+DateTime\?/m.test(body) && /^\s+deletedById\s+String\?/m.test(body))
    }
    const idField = body.split("\n").find((line) => /\s@id\b/.test(line) && !line.trim().startsWith("//"))?.trim().split(/\s+/)[0]
    check(`${model} primary key is registered correctly (${idField})`, idField === primaryKeyOf(model), `${idField} vs ${primaryKeyOf(model)}`)
    if (spec.parent) check(`${model}.${spec.parent.relation} is a required relation to ${spec.parent.model}`, new RegExp(`^\\s+${spec.parent.relation}\\s+${spec.parent.model}\\s+@relation`, "m").test(body))
  }

  // 一對多關聯登記要與 schema 一致（漏了 include 就會把已刪的子列帶出來）。
  for (const [model, body] of models) {
    for (const [, field, target] of body.matchAll(/^\s+(\w+)\s+(\w+)\[\]/gm)) {
      if (!SOFT_DELETE_MODELS[target]?.reads) continue
      check(`list relation registered: ${model}.${field} → ${target}`, SOFT_DELETE_LIST_RELATIONS[model]?.[field] === target)
    }
  }

  // db.ts 一定要包一層；換回沒包的 client 這條就失敗。
  const dbTs = read("src/lib/db.ts")
  check("src/lib/db.ts exports the soft-delete client as db", /export const db: PrismaClient = withSoftDelete\(baseClient\)/.test(dbTs))

  // 命令管線的每一個刪除點都要落在登記的 model（衍生的 timeSpine 例外）。
  const cmd = read("src/lib/services/operating-commands.service.ts")
  const deleted = [...cmd.matchAll(/q\(\)\.(\w+)\.(?:delete|deleteMany)\(/g)].map((m) => m[1])
  check("the command pipeline still has its delete sites", deleted.length >= 30, String(deleted.length))
  for (const delegate of new Set(deleted)) {
    const model = delegate.charAt(0).toUpperCase() + delegate.slice(1)
    check(`command delete site is soft: ${delegate}`, !!SOFT_DELETE_MODELS[model]?.own || delegate === "timeSpine")
  }
  // assert-change: 安全線 H1——命令管線的軟刪除範圍多了 beforeRevive（同代號重建要過還原的規則），還原的刪除守門抽成 runRestoreDelete 由還原與重建共用；斷言同時要求兩者都在（比原本更嚴）。
  check("command handlers run inside the soft-delete scope (deleter recorded)", /withSoftDeleteScope\(\{ actorProfileId: user\.id, revived, beforeRevive \}/.test(cmd) && /assertRevivePermitted\(current, model, key, ctx/.test(cmd))
  check("restore re-runs the delete guards in restore mode", /withSoftDeleteScope\(\{ actorProfileId: profileId, restore \}, \(\) => HANDLERS\[collection\]/.test(cmd) && /await runRestoreDelete\(collection, input\.id, ctx, restore, owner, user\.id\)/.test(cmd) && /PRIVATE_RESTORE_COLLECTIONS/.test(cmd))
  // assert-change: 安全線 H1 B4——重建分支改成「沒有軟刪除範圍就拒絕、有範圍先過 beforeRevive」，斷言改成同時要求兩者（比原本更嚴）。
  check("re-creating a deleted row (revive) asks the soft-delete scope first", /const active = scope\(\)\s*\n\s*if \(!active\) throw new SoftDeleteReviveRefusedError\(model\)\s*\n\s*await active\.beforeRevive\?\.\(model, buried\[pk\]\)/.test(read("src/lib/soft-delete.ts")))
  {
    // 安全線 H1 B4：處理器自己把 deletedAt 寫回 null（reads:false 的舊表等）＝復活，同一個函式裡必須先過 guardRevive（＝beforeRevive）。
    const handlers = cmd.split(/\n(?=async function )/).filter((chunk) => /^async function apply\w+/.test(chunk))
    const writesRevive = handlers.filter((body) => body.split("\n").some((line) => /deletedAt: null/.test(line) && !/where/.test(line)))
    check("handlers that write deletedAt: null exist (the rule below is not vacuous)", writesRevive.length >= 4, String(writesRevive.length))
    for (const body of writesRevive) {
      const name = /^async function (\w+)/.exec(body)?.[1] ?? "?"
      check(`${name} writes deletedAt: null only after guardRevive`, /await guardRevive\("\w+", \w+, id, ctx\)/.test(body), name)
    }
    check("guardRevive goes through the soft-delete scope's beforeRevive and refuses without it", /const hook = currentSoftDeleteScope\(\)\?\.beforeRevive\s*\n\s*if \(!hook\) throw new ForbiddenChangeError/.test(cmd))
    // 安全線 H1 B5：軟刪除範圍（刪除者、重建前的 beforeRevive、還原模式）只在命令管線裡設；別處設範圍等於自己決定誰能復活。
    const scopeCallers: string[] = []
    const scan = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) scan(full)
        else if (/\.(ts|tsx|mts|js|mjs)$/.test(entry.name) && !/runtime\.js$/.test(entry.name) && /withSoftDeleteScope\(/.test(fs.readFileSync(full, "utf8"))) scopeCallers.push(path.relative(process.cwd(), full))
      }
    }
    scan(path.join(process.cwd(), "src"))
    check("withSoftDeleteScope is only called by the command pipeline", scopeCallers.join(",") === "src/lib/services/operating-commands.service.ts", scopeCallers.join(","))
  }

  const rawGuardedTables = Object.entries(SOFT_DELETE_MODELS)
    .filter(([, spec]) => spec.reads)
    .map(([model]) => models.get(model)?.match(/@@map\("([a-z_0-9]+)"\)/)?.[1])
    .filter((t): t is string => !!t)
  check("raw-SQL guard knows the registered table names", rawGuardedTables.length >= 40, String(rawGuardedTables.length))

  // 硬刪管道只給排程（測試腳本用自己的 PrismaClient）。
  const offenders: string[] = []
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (/\.(ts|tsx|mts|js|mjs)$/.test(entry.name) && !full.endsWith("runtime.js")) {
        const text = fs.readFileSync(full, "utf8")
        const rel = path.relative(process.cwd(), full)
        if (/\bhardDeleteDb\b/.test(text) && !["src/lib/db.ts", "src/lib/soft-delete.ts", "src/lib/services/soft-delete-purge.service.ts"].includes(rel)) offenders.push(rel)
        // 原生 SQL 不經 Proxy：不能讀寫登記為自動排除的表（現有的只碰資料夾、訪談、AI 訊息、advisory lock）。
        if (/\$(queryRaw|executeRaw)(Unsafe)?\b/.test(text)) {
          const hit = rawGuardedTables.find((table) => new RegExp(`\\b(FROM|JOIN|UPDATE|INTO)\\s+"?${table}"?\\b`, "i").test(text))
          if (hit) offenders.push(`${rel} (raw SQL on ${hit} bypasses soft delete)`)
        }
      }
    }
  }
  walk(path.join(process.cwd(), "src"))

  // Proxy 處理不到的寫法，先禁止新程式在登記表上使用（第 40 輪安全驗證建議）：
  //   - `_count: true`（整包計數，不會排除已刪子列；要用 `_count: { select: { 關聯: true } }`）；
  //   - 一對多關聯條件 some／every／none 指向有自己 deleted_at 的登記表（會比對到已刪子列）；
  //   - `$transaction([...])` 陣列形式裡對登記表的 upsert／create（重建路徑是 async，陣列交易收不下）。
  const ownListRelations = new Set<string>()
  for (const relations of Object.values(SOFT_DELETE_LIST_RELATIONS)) {
    for (const [field, target] of Object.entries(relations)) if (SOFT_DELETE_MODELS[target]?.own && SOFT_DELETE_MODELS[target]?.reads) ownListRelations.add(field)
  }
  const registeredDelegates = Object.keys(SOFT_DELETE_MODELS).map((m) => m.charAt(0).toLowerCase() + m.slice(1))
  const unsupported: string[] = []
  const scan = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) scan(full)
      else if (/\.(ts|tsx|mts)$/.test(entry.name)) {
        const rel = path.relative(process.cwd(), full)
        // 清除排程用的是未包的 hardDeleteDb，本來就要看得到已刪列。
        if (rel === "src/lib/services/soft-delete-purge.service.ts" || rel === "src/lib/soft-delete.ts") continue
        const text = fs.readFileSync(full, "utf8")
        if (/_count:\s*true\b/.test(text)) unsupported.push(`${rel}: _count: true`)
        for (const m of text.matchAll(/\b(\w+)\s*:\s*\{\s*(some|every|none)\b/g)) {
          if (ownListRelations.has(m[1])) unsupported.push(`${rel}: ${m[1]}: { ${m[2]} }`)
        }
        for (const m of text.matchAll(/\$transaction\(\s*\[([\s\S]*?)\]\s*[,)]/g)) {
          for (const d of registeredDelegates) if (new RegExp(`\\.${d}\\.(upsert|create)\\(`).test(m[1])) unsupported.push(`${rel}: $transaction([...]) with ${d}.upsert/create`)
        }
      }
    }
  }
  scan(path.join(process.cwd(), "src"))
  check("no _count: true, some/every/none on soft-deleted relations, or array transactions writing registered tables", unsupported.length === 0, unsupported.join("; "))
  check("hardDeleteDb is only used by db.ts and the purge job; no raw SQL in src", offenders.length === 0, offenders.join(", "))

  const migDir = fs.readdirSync("prisma/migrations").find((d) => d.endsWith("_soft_delete_everywhere"))
  const mig = migDir ? read(`prisma/migrations/${migDir}/migration.sql`) : ""
  check("migration only adds nullable columns (no DROP COLUMN, no NOT NULL column)", !!mig && !/DROP COLUMN/i.test(mig) && mig.split("\n").filter((l) => /ADD COLUMN/i.test(l)).every((l) => !/NOT NULL|DEFAULT/i.test(l)))
  for (const index of ["project_phase_cycles_project_ordinal_unique", "occasions_folder_id_key", "operating_finance_rhythm_runs_period_key", "operating_invoices_workspace_dir_no_key"]) {
    check(`partial unique index (live rows only): ${index}`, new RegExp(`CREATE UNIQUE INDEX "${index}"[^;]*WHERE "deleted_at" IS NULL;`).test(mig))
  }
  // 那四個鍵不能是任何 upsert 的 where（否則 Prisma 的 ON CONFLICT 對不到 partial index）。
  check("no upsert keys on the partial-unique columns", !/projectId_ordinal|workspaceId_direction_invoiceNo|workspaceId_rhythmRef_periodKey/.test(cmd))

  const cron = read("src/app/api/cron/soft-delete-purge/route.ts")
  const purge = read("src/lib/services/soft-delete-purge.service.ts")
  check("purge cron requires CRON_SECRET (constant-time compare)", /CRON_SECRET/.test(cron) && /timingSafeEqual/.test(cron))
  check("hard purge is off unless PERSONAL_OS_SOFT_DELETE_HARD_PURGE=1", /PERSONAL_OS_SOFT_DELETE_HARD_PURGE === "1"/.test(purge) && /spec\.purge === "hard" && enabled/.test(purge))
  check("archive class keeps ledger, contracts, projects", ["Project", "OperatingTransaction", "OperatingReimbursement", "OperatingBankEntry", "OperatingInvoice", "OperatingContract", "OperatingIntakeItem"].every((m) => SOFT_DELETE_MODELS[m]?.purge === "archive"))
  check("audit log, artifacts, periods and interviews are never registered for purge", !["OperatingCommandLog", "Artifact", "OperatingPeriod", "StatusInterview", "OperatingStatusInterview"].some((m) => m in SOFT_DELETE_MODELS))
  const vercel = JSON.parse(read("vercel.json")) as { crons: Array<{ path: string }> }
  check("purge cron is scheduled", vercel.crons.some((c) => c.path === "/api/cron/soft-delete-purge"))

  const route = read("src/app/api/company/operating/restore/route.ts")
  check("restore route authenticates, needs a seat, and is database-mode only", /requireUser\(\)/.test(route) && /resolveYuanzhanSeat/.test(route) && /readOperatingDataSource\(\) !== "database"/.test(route))
}

behaviour()
  .then(() => {
    staticChecks()
    if (failed) {
      console.error(`\nsoft delete: ${failed} of ${total} checks FAILED`)
      process.exit(1)
    }
    console.log(`soft delete: ${total} checks PASS`)
  })
  .catch((error) => {
    console.error("soft delete check crashed:", error)
    process.exit(1)
  })
