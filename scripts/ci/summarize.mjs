#!/usr/bin/env node
/**
 * 彙整 ops-checks.yml 各 job 的結果，寫成一行 CI: PASS|FAIL（GitHub ops-checks.yml 的 summary job 用）。
 *
 *   NEEDS_JSON='${{ toJSON(needs) }}' node scripts/ci/summarize.mjs <shard-json 目錄>
 *   node scripts/ci/summarize.mjs --timings <shard-json 目錄>   印出新的 ops-timings.json 內容
 *
 * PASS 的條件：prepare、checks（每一組）、roundtrip 全部 success。已知誤報只列為警告。
 */
import fs from "node:fs"
import path from "node:path"

const args = process.argv.slice(2)
const timingsMode = args[0] === "--timings"
const dir = timingsMode ? args[1] : args[0]

const shards = []
for (const f of fs.existsSync(dir) ? walk(dir) : []) {
  if (/shard-\d+\.json$/.test(f)) shards.push(JSON.parse(fs.readFileSync(f, "utf8")))
}
shards.sort((a, b) => a.shard - b.shard)

function walk(d) {
  return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
}

if (timingsMode) {
  const t = {}
  for (const s of shards) for (const r of s.results) t[r.name] = Math.max(1, Math.round(r.secs))
  console.log(JSON.stringify(Object.fromEntries(Object.entries(t).sort()), null, 2))
  process.exit(0)
}

const needs = JSON.parse(process.env.NEEDS_JSON || "{}")
const jobState = Object.fromEntries(Object.entries(needs).map(([k, v]) => [k, v.result]))
const allResults = shards.flatMap((s) => s.results)
const hard = allResults.filter((r) => r.state === "fail")
const warn = allResults.filter((r) => r.state === "flaky")
const ok = Object.keys(jobState).length > 0 && Object.values(jobState).every((v) => v === "success")
const verdict = ok ? "PASS" : "FAIL"

const lines = []
lines.push(`## CI: ${verdict}`, "")
lines.push("| job | 結果 |", "|---|---|")
for (const [k, v] of Object.entries(jobState)) lines.push(`| ${k} | ${v} |`)
lines.push("")
if (shards.length) {
  lines.push("| 組 | 支數 | 實耗秒 | 逐支合計秒 | 失敗 | 已知誤報 |", "|---|---|---|---|---|---|")
  for (const s of shards) {
    const f = s.results.filter((r) => r.state === "fail").length
    const w = s.results.filter((r) => r.state === "flaky").length
    lines.push(`| ${s.shard}/${s.of} | ${s.results.length} | ${Math.round(s.wall ?? s.total)} | ${Math.round(s.total)} | ${f} | ${w} |`)
  }
  lines.push("")
}
for (const r of hard) lines.push(`- **失敗** ${r.name}：${r.lines.join(" / ")}`)
for (const r of warn) lines.push(`- 已知誤報 ${r.name}：${r.lines.join(" / ")}`)
lines.push("", `CI: ${verdict}`)

if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n")
console.log(lines.join("\n"))
// notice annotation：gh run view 的 ANNOTATIONS 區看得到這一行。
console.log(`::${ok ? "notice" : "error"} title=CI 結果::CI: ${verdict}（ops:check ${allResults.length} 支：失敗 ${hard.length}、已知誤報 ${warn.length}）`)
process.exit(ok ? 0 : 1)
