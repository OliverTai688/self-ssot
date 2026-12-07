#!/usr/bin/env node
/**
 * 舊列對應盤點（安全線 H2 · 第 51 輪）——**只讀**，不改任何資料。
 *
 * 背景：命令管線的主鍵是 UUIDv5(工作區, 集合, 工作台代號)。匯入或種子寫進來的舊列若主鍵不是這樣算的，
 * 但 workbench_ref 有填，修正前工作台一改它，管線就會另建一列同代號的新列（畫面上變兩筆）。
 * 第 51 輪起管線會先對到既有的舊列（operating-commands.service.ts 的 primeLegacyRowIds），不再另建；
 * 但修正前已經被另建出來的重複列，要由負責人決定怎麼處理——這支只把它們列出來。
 *
 * 輸出每張表：
 *   - legacy：主鍵不是 UUIDv5(代號) 的列數（之後由管線對應，不需要修）
 *   - duplicates：同一個代號有兩列以上「在用」的列（修正前另建出來的；需要人工決定留哪一列）
 *
 * 用法（一定要明寫 --db，不讀 DATABASE_URL，避免不小心打到正式庫）：
 *   node scripts/report-legacy-ref-rows.mjs --db postgresql://postgres@127.0.0.1:5546/<拋棄式DB> [--slug yzedtech] [--json <檔>]
 * 對正式庫只能由負責人自己執行（唯讀交易）；任何修補要另外寫、另外核准。
 */
import { createHash } from "node:crypto"
import fs from "node:fs"

import pg from "pg"

const args = process.argv.slice(2)
const arg = (name) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : undefined
}
const url = arg("db")
if (!url || !/^postgres(ql)?:\/\//.test(url)) {
  console.error("用法：node scripts/report-legacy-ref-rows.mjs --db postgresql://…  （一定要明寫，不讀 DATABASE_URL）")
  process.exit(2)
}
const slug = arg("slug") ?? "yzedtech"

/** 與 operating-commands.service.ts 的 UUID_NAMESPACE／deterministicUuid() 相同。 */
const UUID_NAMESPACE = "6ba7b811-9dad-11d1-80b4-00c04fd430c8"
function deterministicUuid(...parts) {
  const hash = createHash("sha1")
  hash.update(Buffer.from(UUID_NAMESPACE.replace(/-/g, ""), "hex"))
  hash.update(Buffer.from(parts.join(":"), "utf8"))
  const bytes = hash.digest().subarray(0, 16)
  bytes[6] = (bytes[6] & 0x0f) | 0x50
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = bytes.toString("hex")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** 與 operating-commands.service.ts 的 LEGACY_REF_LOOKUP 同一份範圍（$1＝工作區）。 */
const TABLES = {
  projects: `SELECT f.project_id::text AS id, f.workbench_ref AS ref, (p.deleted_at IS NULL) AS live FROM operating_project_profiles f JOIN projects p ON p.id = f.project_id WHERE f.workbench_ref IS NOT NULL AND p.workspace_id = $1::uuid`,
  issues: `SELECT t.id::text AS id, t.workbench_ref AS ref, (t.deleted_at IS NULL) AS live FROM project_tasks t JOIN projects p ON p.id = t.project_id WHERE t.workbench_ref IS NOT NULL AND p.workspace_id = $1::uuid`,
  phases: `SELECT n.id::text AS id, n.workbench_ref AS ref, (n.deleted_at IS NULL) AS live FROM project_phase_nodes n JOIN projects p ON p.id = n.project_id WHERE n.workbench_ref IS NOT NULL AND p.workspace_id = $1::uuid`,
  milestones: `SELECT m.id::text AS id, m.workbench_ref AS ref, (m.deleted_at IS NULL) AS live FROM project_milestones m JOIN project_phase_nodes n ON n.id = m.phase_node_id JOIN projects p ON p.id = n.project_id WHERE m.workbench_ref IS NOT NULL AND p.workspace_id = $1::uuid`,
  objectives: `SELECT o.id::text AS id, o.workbench_ref AS ref, (o.deleted_at IS NULL) AS live FROM project_objectives o JOIN project_milestones m ON m.id = o.milestone_id JOIN project_phase_nodes n ON n.id = m.phase_node_id JOIN projects p ON p.id = n.project_id WHERE o.workbench_ref IS NOT NULL AND p.workspace_id = $1::uuid`,
  occasions: `SELECT id::text AS id, workbench_ref AS ref, (deleted_at IS NULL) AS live FROM occasions WHERE workbench_ref IS NOT NULL AND workspace_id = $1::uuid`,
  rhythms: `SELECT id::text AS id, workbench_ref AS ref, (deleted_at IS NULL) AS live FROM rhythms WHERE workbench_ref IS NOT NULL AND workspace_id = $1::uuid`,
  threads: `SELECT id::text AS id, workbench_ref AS ref, (deleted_at IS NULL) AS live FROM operating_threads WHERE workbench_ref IS NOT NULL AND workspace_id = $1::uuid`,
  commitments: `SELECT id::text AS id, workbench_ref AS ref, (deleted_at IS NULL) AS live FROM operating_commitments WHERE workbench_ref IS NOT NULL AND workspace_id = $1::uuid`,
  goals: `SELECT id::text AS id, workbench_ref AS ref, (deleted_at IS NULL) AS live FROM operating_goals WHERE workbench_ref IS NOT NULL AND workspace_id = $1::uuid`,
  decisions: `SELECT id::text AS id, workbench_ref AS ref, (deleted_at IS NULL) AS live FROM operating_decisions WHERE workbench_ref IS NOT NULL AND workspace_id = $1::uuid`,
}

const client = new pg.Client({ connectionString: url })
await client.connect()
const report = { target: new URL(url).host + new URL(url).pathname, slug, tables: {} }
try {
  await client.query("BEGIN READ ONLY")
  const ws = await client.query("SELECT id::text AS id FROM workspaces WHERE slug = $1", [slug])
  if (!ws.rows.length) throw new Error(`找不到工作區 ${slug}`)
  const workspaceId = ws.rows[0].id
  for (const [collection, sql] of Object.entries(TABLES)) {
    const { rows } = await client.query(sql, [workspaceId])
    const legacy = rows.filter((r) => r.id !== deterministicUuid(slug, collection, r.ref))
    const byRef = new Map()
    for (const r of rows.filter((x) => x.live)) byRef.set(r.ref, [...(byRef.get(r.ref) ?? []), r.id])
    const duplicates = [...byRef].filter(([, ids]) => ids.length > 1).map(([ref, ids]) => ({ ref, ids }))
    report.tables[collection] = { rows: rows.length, legacy: legacy.length, duplicates }
  }
  await client.query("ROLLBACK")
} finally {
  await client.end()
}

console.log(`舊列對應盤點（唯讀）  ${report.target}  工作區 ${slug}\n`)
let dupTotal = 0
for (const [collection, t] of Object.entries(report.tables)) {
  dupTotal += t.duplicates.length
  console.log(`${collection.padEnd(12)} 列 ${String(t.rows).padStart(5)}  舊列 ${String(t.legacy).padStart(4)}  重複代號 ${t.duplicates.length}`)
  for (const d of t.duplicates.slice(0, 20)) console.log(`    ${d.ref}: ${d.ids.join(", ")}`)
}
const out = arg("json")
if (out) fs.writeFileSync(out, JSON.stringify(report, null, 2))
console.log(`\n重複代號共 ${dupTotal} 個${dupTotal ? "（需要負責人決定留哪一列；本腳本不修）" : ""}`)
