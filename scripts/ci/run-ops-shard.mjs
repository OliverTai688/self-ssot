#!/usr/bin/env node
/**
 * 把 package.json 的 ops:check 拆成 n 組，跑第 i 組（GitHub Actions ops-checks.yml 用）。
 *
 *   node scripts/ci/run-ops-shard.mjs <i> <n>     跑第 i 組（i 從 1 起算）
 *   node scripts/ci/run-ops-shard.mjs --list <n>  只印分組結果，不執行
 *
 * - 分組：照 scripts/ci/ops-timings.json 的秒數做「最長的先分」平衡（沒有紀錄的算 DEFAULT_SECS），
 *   所以每一組拿到的總時間差不多；新加的檢查自動進最輕的那一組，不必改這支。
 * - 組內同時跑 OPS_SHARD_JOBS 支（預設 2；GitHub runner 有 4 核），不因一支失敗就停。
 *   單支超過 TIMEOUT_SECS 會被砍掉並算失敗。
 * - 已知誤報（scripts/ci/known-flaky.txt，每行一個正則，比對 FAIL 那一行）只算警告，
 *   判準與本機 loopkit/ops-all.py 相同。
 * - 輸出：stdout 摘要、GitHub annotation（gh run view 看得到）、$GITHUB_STEP_SUMMARY、
 *   ci-out/shard-<i>.json（彙整 job 用）與 ci-out/logs/<檢查>.log（失敗時下載來看）。
 *   最後一行是 SHARD <i>/<n>: PASS|FAIL；有真的失敗就 exit 1。
 */
import { spawn } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const HERE = path.dirname(new URL(import.meta.url).pathname)
const OUT = process.env.CI_OUT || path.join(ROOT, "ci-out")
const DEFAULT_SECS = 8
const TIMEOUT_SECS = Number(process.env.OPS_CHECK_TIMEOUT_SECS || 300)
const JOBS = Math.max(1, Number(process.env.OPS_SHARD_JOBS || 2))

function loadCommands() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"))
  return pkg.scripts["ops:check"].split("&&").map((c) => c.trim()).filter(Boolean)
}

const nameOf = (cmd) => cmd.split(/\s+/).find((t) => t.startsWith("scripts/"))?.split("/").pop() || cmd

function loadTimings() {
  try {
    return JSON.parse(fs.readFileSync(path.join(HERE, "ops-timings.json"), "utf8"))
  } catch {
    return {}
  }
}

function loadFlaky() {
  try {
    return fs
      .readFileSync(path.join(HERE, "known-flaky.txt"), "utf8")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#"))
      .map((l) => new RegExp(l))
  } catch {
    return []
  }
}

/** 最長的先分：每支依序放進目前總時間最少的那一組。輸入順序固定 → 每個 job 算出來的分組一樣。 */
export function assign(cmds, n, timings = loadTimings()) {
  const items = cmds.map((cmd, idx) => ({ cmd, idx, secs: timings[nameOf(cmd)] ?? DEFAULT_SECS }))
  items.sort((a, b) => b.secs - a.secs || a.idx - b.idx)
  const shards = Array.from({ length: n }, () => ({ total: 0, items: [] }))
  for (const it of items) {
    let best = 0
    for (let s = 1; s < n; s++) if (shards[s].total < shards[best].total) best = s
    shards[best].items.push(it)
    shards[best].total += it.secs
  }
  for (const s of shards) s.items.sort((a, b) => a.idx - b.idx)
  return shards
}

function run(cmd, logFile) {
  return new Promise((resolve) => {
    const started = Date.now()
    const env = { ...process.env, PATH: path.join(ROOT, "node_modules/.bin") + path.delimiter + process.env.PATH }
    const child = spawn(cmd, { cwd: ROOT, env, shell: true, detached: true })
    let out = ""
    child.stdout.on("data", (d) => (out += d))
    child.stderr.on("data", (d) => (out += d))
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      try {
        process.kill(-child.pid, "SIGKILL")
      } catch {}
    }, TIMEOUT_SECS * 1000)
    child.on("close", (code) => {
      clearTimeout(timer)
      if (timedOut) out += `\nFAIL  超過 ${TIMEOUT_SECS} 秒被中止\n`
      fs.writeFileSync(logFile, out)
      resolve({ code: timedOut ? 124 : code ?? 1, out, secs: (Date.now() - started) / 1000 })
    })
  })
}

// annotation 的訊息不能有換行與 %，否則會被截斷或誤解。
const esc = (s) => String(s).replace(/%/g, "%25").replace(/\r/g, "").replace(/\n/g, " ")

async function main() {
  const args = process.argv.slice(2)
  const cmds = loadCommands()

  if (args[0] === "--list") {
    const n = Number(args[1] || 6)
    assign(cmds, n).forEach((s, i) =>
      console.log(`第 ${i + 1} 組（約 ${Math.round(s.total)} 秒，${s.items.length} 支）: ${s.items.map((it) => nameOf(it.cmd)).join(" ")}`),
    )
    return
  }

  const i = Number(args[0])
  const n = Number(args[1])
  if (!Number.isInteger(i) || !Number.isInteger(n) || i < 1 || i > n) {
    console.error("用法: node scripts/ci/run-ops-shard.mjs <i> <n>（1 <= i <= n）")
    process.exit(2)
  }

  const mine = assign(cmds, n)[i - 1].items
  const flaky = loadFlaky()
  fs.mkdirSync(path.join(OUT, "logs"), { recursive: true })

  console.log(`ops:check 共 ${cmds.length} 支；第 ${i}/${n} 組跑 ${mine.length} 支（同時 ${JOBS} 支）`)
  const results = new Array(mine.length)
  // 長的先開跑，短的補空檔；結果照原順序列出。
  const queue = mine.map((it, k) => ({ ...it, k })).sort((a, b) => b.secs - a.secs)
  const worker = async () => {
    for (let it = queue.shift(); it; it = queue.shift()) {
      const name = nameOf(it.cmd)
      const r = await run(it.cmd, path.join(OUT, "logs", name + ".log"))
      let state = "pass"
      let lines = []
      if (r.code !== 0) {
        const fails = r.out.split("\n").filter((l) => /\bFAIL\b|✗|failed/.test(l))
        const picked = fails.length ? fails : r.out.trim().split("\n").slice(-3)
        const real = picked.filter((l) => !flaky.some((re) => re.test(l)))
        state = real.length ? "fail" : "flaky"
        lines = (real.length ? real : picked).slice(0, 5).map((l) => l.trim().slice(0, 200))
      }
      results[it.k] = { name, cmd: it.cmd, code: r.code, secs: Math.round(r.secs * 10) / 10, state, lines, tail: state === "fail" ? r.out.trim().split("\n").slice(-40).join("\n") : "" }
      const mark = state === "pass" ? "ok  " : state === "flaky" ? "WARN" : "FAIL"
      console.log(`${mark} ${name} (${r.secs.toFixed(1)}s)${lines.length ? "\n       " + lines.join("\n       ") : ""}`)
    }
  }
  const started = Date.now()
  await Promise.all(Array.from({ length: Math.min(JOBS, mine.length) }, worker))
  const wall = (Date.now() - started) / 1000
  for (const r of results.filter((x) => x.state === "fail")) {
    console.log(`::group::${r.name} 輸出尾段`)
    console.log(r.tail)
    console.log("::endgroup::")
  }

  const hard = results.filter((r) => r.state === "fail")
  const warn = results.filter((r) => r.state === "flaky")
  for (const r of warn) console.log(`::warning title=已知誤報 ${r.name}::${esc(r.lines.join(" | "))}`)
  for (const r of hard) console.log(`::error title=ops 檢查失敗 ${r.name}::${esc(r.lines.join(" | "))}`)

  const total = results.reduce((a, r) => a + r.secs, 0)
  fs.writeFileSync(path.join(OUT, `shard-${i}.json`), JSON.stringify({ shard: i, of: n, total, wall, jobs: JOBS, results: results.map(({ tail, ...r }) => r) }, null, 2))

  if (process.env.GITHUB_STEP_SUMMARY) {
    const md = [
      `### ops:check 第 ${i}/${n} 組：${hard.length ? "FAIL" : "PASS"}（${results.length} 支，實耗 ${wall.toFixed(0)} 秒，合計 ${total.toFixed(0)} 秒）`,
      "",
      "| 檢查 | 結果 | 秒 |",
      "|---|---|---|",
      ...results.map((r) => `| ${r.name} | ${r.state === "pass" ? "通過" : r.state === "flaky" ? "已知誤報" : "**失敗**"} | ${r.secs} |`),
      "",
    ]
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md.join("\n") + "\n")
  }

  console.log(`${results.length} 支檢查；失敗 ${hard.length}、已知誤報 ${warn.length}；實耗 ${wall.toFixed(0)} 秒（逐支合計 ${total.toFixed(0)} 秒）`)
  console.log(`SHARD ${i}/${n}: ${hard.length ? "FAIL" : "PASS"}`)
  process.exit(hard.length ? 1 : 0)
}

main()
