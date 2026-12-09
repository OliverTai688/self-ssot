/**
 * 品質探針共用的環境與伺服器工具（scripts/probes/*）。
 *
 * - 只接受本機拋棄式資料庫（127.0.0.1／localhost／::1）。正式庫不是測試場。
 * - 在 import 任何 src/ 模組之前就把 DATABASE_URL／DIRECT_URL／DIRECT_DATABASE_URL 指到拋棄式 DB，
 *   因為 src/lib/db.ts 在載入那一刻就讀環境變數。
 * - `--start` 時自己起一個 DB 模式的 next dev（mock 登入，身分＝探針的成員帳號），結束時關掉。
 */
import { spawn, type ChildProcess } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..")

export const PROBE_OWNER_EMAIL = "probe-owner@example.test"
export const PROBE_MEMBER_EMAIL = "probe-member@example.test"
/** 第 26j 輪（Owner #85）：另一位成員。探針成員不該看到他的收據、收件、上傳、私人檔。 */
export const PROBE_PEER_EMAIL = "probe-peer@example.test"
/**
 * 探針自己的席位：負責人 yz、兩位同時有效的成員。伺服器也必須用同一份（--start 會自動設定）。
 * 第 26l 輪（Owner #90）起每位成員有自己的工作台身分：環境變數裡第一位成員是 'lily'、第二位是 'lily2'。
 * 探針成員排在前面（＝'lily'，既有的對照列都以 'lily' 寫）；另一位成員是 PROBE_PEER_KEY。
 */
export const PROBE_SEATS = `${PROBE_OWNER_EMAIL}:yz,${PROBE_MEMBER_EMAIL}:lily,${PROBE_PEER_EMAIL}:lily`
export const PROBE_PEER_KEY = "lily2"

export type Args = Record<string, string | boolean>

export function parseArgs(argv = process.argv.slice(2)): Args {
  const out: Args = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith("--")) continue
    const [k, inline] = a.slice(2).split("=", 2)
    if (inline !== undefined) out[k] = inline
    else if (argv[i + 1] && !argv[i + 1].startsWith("--")) out[k] = argv[++i]
    else out[k] = true
  }
  return out
}

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"])

/** `--db ssot_probe` 或完整 URL。非本機一律拒絕。 */
export function resolveDbUrl(args: Args): string {
  const raw = String(args.db ?? process.env.PROBE_DB ?? "")
  if (!raw) throw new Error("缺少 --db <拋棄式資料庫名稱或 postgresql:// URL>")
  const base = String(args.pg ?? process.env.PROBE_PG ?? "postgresql://postgres@127.0.0.1:5546")
  const url = raw.includes("://") ? raw : `${base.replace(/\/$/, "")}/${raw}`
  const host = new URL(url).hostname
  if (!LOCAL_HOSTS.has(host)) throw new Error(`探針只對本機拋棄式資料庫執行，拒絕 ${host}`)
  return url
}

/** 在 import src/ 之前呼叫。 */
export function pointEnvAtDb(url: string, seats = PROBE_SEATS) {
  process.env.DATABASE_URL = url
  process.env.DIRECT_URL = url
  process.env.DIRECT_DATABASE_URL = url
  process.env.PERSONAL_OS_OPERATING_DATA_SOURCE = "database"
  process.env.YUANZHAN_SEATS = seats
}

export type Server = { base: string; stop: () => Promise<void>; log: string }

async function waitFor(url: string, ms: number, child?: ChildProcess): Promise<void> {
  const until = Date.now() + ms
  while (Date.now() < until) {
    if (child && child.exitCode !== null) throw new Error(`伺服器提早結束（exit ${child.exitCode}）`)
    try {
      const res = await fetch(url, { redirect: "manual" })
      if (res.status < 500) return
    } catch {
      /* 還沒起來 */
    }
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error(`等不到 ${url}（${ms / 1000}s）`)
}

/**
 * 起一個 DB 模式的 next dev。身分固定為 `devEmail`（PERSONAL_OS_AUTH_MODE=mock）。
 * 同一個 worktree 已有 next dev 在跑時 Next 16 會拒絕第二個，那時請改用 --base。
 */
/**
 * 伺服器跑在一份暫存的專案副本（src 與設定檔複製、node_modules／docs／prisma 用連結）：
 * Next 16 一個專案目錄只允許一個 next dev，而 worktree 本身可能已經有人在跑示範站。
 */
function prepareServerRoot(port: number): string {
  const root = path.join(os.tmpdir(), `personal-os-probe-server-${port}`)
  fs.mkdirSync(root, { recursive: true })
  for (const name of ["src", "public"]) {
    fs.rmSync(path.join(root, name), { recursive: true, force: true })
    fs.cpSync(path.join(REPO_ROOT, name), path.join(root, name), { recursive: true })
  }
  for (const name of ["package.json", "tsconfig.json", "next.config.ts", "postcss.config.mjs", "components.json", "next-env.d.ts"]) {
    if (fs.existsSync(path.join(REPO_ROOT, name))) fs.copyFileSync(path.join(REPO_ROOT, name), path.join(root, name))
  }
  for (const name of ["node_modules", "docs", "prisma"]) {
    const link = path.join(root, name)
    // 每次都重建：暫存目錄依 port 給所有 worktree 共用，舊連結可能指到別條線（別線的 Prisma client／docs）
    fs.rmSync(link, { recursive: true, force: true })
    fs.symlinkSync(path.join(REPO_ROOT, name), link, "dir")
  }
  return root
}

/**
 * 第 32 輪起席位由資料表 operating_seats 管：表為空時伺服器第一次讀取才會把 YUANZHAN_SEATS 寫進去，
 * 之後以表為準。拋棄式資料庫可能已被別的伺服器（dbmode、其他探針）用別的席位 bootstrap 過，
 * 那樣探針身分會沒有席位（探針失明）。起伺服器前清空這張表，讓這次的 YUANZHAN_SEATS 生效。
 * 只對 resolveDbUrl 放行的本機拋棄式資料庫；表還不存在（migration 未套用）就略過。
 */
async function resetSeatTable(dbUrl: string): Promise<void> {
  const { Pool } = await import("pg")
  const pool = new Pool({ connectionString: dbUrl })
  try {
    await pool.query('DELETE FROM "operating_seats"')
  } catch {
    /* 表還沒建立 */
  } finally {
    await pool.end().catch(() => {})
  }
}

export async function startServer(opts: { dbUrl: string; port: number; devEmail: string; seats?: string; logFile: string }): Promise<Server> {
  await resetSeatTable(opts.dbUrl)
  const out = fs.openSync(opts.logFile, "w")
  const root = prepareServerRoot(opts.port)
  const child = spawn(
    process.execPath,
    [path.join(REPO_ROOT, "node_modules/next/dist/bin/next"), "dev", "--webpack", "--hostname", "127.0.0.1", "--port", String(opts.port)],
    {
      cwd: root,
      stdio: ["ignore", out, out],
      detached: true,
      env: {
        ...process.env,
        NODE_ENV: "development",
        DATABASE_URL: opts.dbUrl,
        DIRECT_URL: opts.dbUrl,
        DIRECT_DATABASE_URL: opts.dbUrl,
        PERSONAL_OS_OPERATING_DATA_SOURCE: "database",
        PERSONAL_OS_UI_DATA_MODE: "empty",
        PERSONAL_OS_AUTH_MODE: "mock",
        PERSONAL_OS_DEV_USER_EMAIL: opts.devEmail,
        YUANZHAN_SEATS: opts.seats ?? PROBE_SEATS,
        NEXT_TELEMETRY_DISABLED: "1",
      },
    },
  )
  const base = `http://127.0.0.1:${opts.port}`
  const stop = async () => {
    if (child.exitCode !== null) return
    try {
      process.kill(-child.pid!, "SIGTERM")
    } catch {
      /* 已經結束 */
    }
    const until = Date.now() + 8000
    while (child.exitCode === null && Date.now() < until) await new Promise((r) => setTimeout(r, 200))
    if (child.exitCode === null) {
      try {
        process.kill(-child.pid!, "SIGKILL")
      } catch {
        /* 已經結束 */
      }
    }
  }
  try {
    await waitFor(`${base}/auth/status`, 180_000, child)
  } catch (error) {
    await stop()
    throw error
  }
  return { base, stop, log: opts.logFile }
}

/** 伺服器現在把我們當成誰。拿不到就回 null。 */
export async function whoAmI(base: string): Promise<string | null> {
  try {
    const res = await fetch(`${base}/auth/status`, { headers: { accept: "application/json" } })
    const body = (await res.json()) as { profile?: { email?: string } | null }
    return body?.profile?.email?.toLowerCase() ?? null
  } catch {
    return null
  }
}

export function scratchFile(name: string): string {
  const dir = process.env.PROBE_OUT_DIR || path.join(os.tmpdir(), "personal-os-probes")
  fs.mkdirSync(dir, { recursive: true })
  return path.join(dir, name)
}
