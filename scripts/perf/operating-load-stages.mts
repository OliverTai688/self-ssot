// r26m：/company/operating 伺服器端各段耗時（與 page.tsx 相同的呼叫順序）。只對本機拋棄式庫。
// 用法（在 worktree 下，三個 DB 環境變數都指本機拋棄式庫）：NODE_OPTIONS='--conditions react-server' tsx scripts/perf/operating-load-stages.mts [runs]
// STAGES_NEW=1 量第 26m 輪的並行順序；不設＝舊的依序順序。DATABASE_URL 可指本機延遲代理（scratchpad latency-proxy.mjs）模擬跨區 RTT。
import pg from "pg"
const url = new URL(process.env.DATABASE_URL!)
if (!["127.0.0.1", "localhost"].includes(url.hostname)) throw new Error("只對本機拋棄式庫")
const W = process.env.STAGES_WORKTREE ?? process.cwd()

// 每個查詢的耗時：包 pg.Client.prototype.query
type Q = { sql: string; ms: number; rows: number; start: number }
let log: Q[] = []
let t0 = 0
const origQuery = pg.Pool.prototype.query as any
;(pg.Pool.prototype as any).query = function (...args: any[]) {
  const sql = typeof args[0] === "string" ? args[0] : args[0]?.text ?? ""
  const s = performance.now()
  const r = origQuery.apply(this, args)
  if (r && typeof r.then === "function") {
    return r.then((res: any) => { log.push({ sql, ms: performance.now() - s, rows: res?.rowCount ?? res?.rows?.length ?? 0, start: s - t0 }); return res })
  }
  return r
}

const { db } = await import(`${W}/src/lib/db.ts`)
const { resolveYuanzhanSeat, getYuanzhanSeats } = await import(`${W}/src/lib/auth/yuanzhan-actor.ts`)
const { loadOperatingSettings, operatingSettingsCatalog } = await import(`${W}/src/lib/services/operating-settings.service.ts`)
const { findOperatingWorkspaceId, loadOperatingStore } = await import(`${W}/src/lib/services/operating-store.service.ts`)
const { OPERATING_WORKSPACE_SLUG, readOperatingVersion } = await import(`${W}/src/lib/services/operating-commands.service.ts`)
const { createV5State } = await import(`${W}/src/lib/ui-data/yuanzhan/v5-state.ts`)
const { listInactiveMemberPeople } = await import(`${W}/src/lib/services/yuanzhan-seat.service.ts`)

const email = process.env.STAGES_EMAIL ?? "test@yzedtech.com"
const runs = Number(process.argv[2] ?? 5)
const results: Record<string, number[]> = {}
const rec = (k: string, v: number) => (results[k] ??= []).push(v)
let size = 0
let hash = ""
for (let i = 0; i < runs; i++) {
  log = []
  t0 = performance.now()
  const profile = await db.profile.findUnique({ where: { email }, select: { id: true, email: true, role: true } })
  const user = { id: profile.id, email: profile.email, role: profile.role }
  rec("auth(profile)", performance.now() - t0)
  const seat = resolveYuanzhanSeat(user.email)
  let state: any
  if (process.env.STAGES_NEW === "1") {
    // 第 26m 輪的頁面順序：設定 ∥（版本 ∥ workspace → store）∥ 已停用成員
    const s = performance.now()
    const [settings, { store, version }, inactive] = await Promise.all([
      loadOperatingSettings(user, seat),
      (async () => { const [version, ws] = await Promise.all([readOperatingVersion(), findOperatingWorkspaceId(OPERATING_WORKSPACE_SLUG)]); return { version, store: await loadOperatingStore(ws, user.id) } })(),
      listInactiveMemberPeople(),
    ])
    rec("pageData(all)", performance.now() - s)
    const s2 = performance.now()
    state = createV5State("empty", seat, { ...settings, catalog: operatingSettingsCatalog(settings.orgEditable).all }, "database", store, version,
      getYuanzhanSeats().filter((x: any) => !x.canSwitchActor).map((x: any) => ({ key: x.actor, name: x.name ?? null, role: x.role })), inactive)
    rec("createV5State", performance.now() - s2)
  } else {
    let s = performance.now()
    const settings = await loadOperatingSettings(user, seat); rec("settings", performance.now() - s)
    s = performance.now(); const version = await readOperatingVersion(); rec("version", performance.now() - s)
    s = performance.now(); const ws = await findOperatingWorkspaceId(OPERATING_WORKSPACE_SLUG); rec("workspaceId", performance.now() - s)
    s = performance.now(); const store = await loadOperatingStore(ws, user.id); rec("loadOperatingStore", performance.now() - s)
    s = performance.now(); const inactive = await listInactiveMemberPeople(); rec("inactiveMembers", performance.now() - s)
    s = performance.now()
    state = createV5State("empty", seat, { ...settings, catalog: operatingSettingsCatalog(settings.orgEditable).all }, "database", store, version,
      getYuanzhanSeats().filter((x: any) => !x.canSwitchActor).map((x: any) => ({ key: x.actor, name: x.name ?? null, role: x.role })), inactive)
    rec("createV5State", performance.now() - s)
  }
  const s = performance.now(); const json = JSON.stringify(state); rec("JSON.stringify", performance.now() - s)
  size = json.length
  hash = (await import("node:crypto")).createHash("sha256").update(json).digest("hex").slice(0, 16)
  rec("TOTAL", performance.now() - t0)
  rec("queries", log.length)
  if (i === runs - 1) {
    // 依開始時間列出最後一輪的查詢（看瀑布）
    const top = [...log].sort((a, b) => b.ms - a.ms).slice(0, 12)
    console.log("最慢 12 個查詢（最後一輪）:")
    for (const q of top) console.log(`  ${q.ms.toFixed(1).padStart(7)}ms rows=${String(q.rows).padStart(5)} @${q.start.toFixed(0)}ms  ${q.sql.replace(/\s+/g, " ").slice(0, 110)}`)
    // 依「開始時間」分波：開始時間相差 < 3ms 視為同一波（並行）
    const starts = log.map(q => q.start).sort((a, b) => a - b)
    let waves = 0, last = -1e9
    for (const st of starts) { if (st - last > 3) waves++; last = st }
    console.log(`查詢數 ${log.length}，依開始時間分出的波數（≈ 依序往返次數）≈ ${waves}`)
    if (state.data) {
      const sizes = Object.entries(state.data).map(([k, v]) => [k, JSON.stringify(v ?? null).length] as const).sort((a, b) => b[1] - a[1]).slice(0, 15)
      console.log("state.data 最大的 15 個集合（字元）:", sizes.map(([k, v]) => `${k}=${(v / 1024).toFixed(0)}K`).join(" "))
    }
  }
}
const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]
console.log(`runs=${runs}（中位數，第一輪含冷啟動另列）`)
for (const [k, v] of Object.entries(results)) console.log(`  ${k.padEnd(20)} median=${med(v).toFixed(1)}  first=${v[0].toFixed(1)}`)
console.log(`  序列化後 state 大小 ${(size / 1024).toFixed(0)} KB；sha256 ${hash}`)
process.exit(0)
