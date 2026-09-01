#!/usr/bin/env node

import fs from "node:fs"
import path from "node:path"
import { spawnSync } from "node:child_process"

const ROOT = process.cwd()
const GATE_STATE_PATH = "docs/2_agent-input/generated/agent-loop/gates/owner-ai-work-desktop-gate-state.json"
const RESEARCH_PATH = "docs/07_research-and-design/RES-030_owneros-semantic-acceptance-harness-convergence-research.md"
const PACKAGE_PATH = "package.json"

const CHECKERS = [
  {
    id: "interface-operability",
    script: "scripts/check-interface-operability.mjs",
    expectedStatus: "interface_operability_smoke_ready",
    minimumNegativeSelfTests: 2,
  },
  {
    id: "backend-operation-catalog",
    script: "scripts/check-backend-operation-catalog.mjs",
    expectedStatus: "ready_for_backend_operation_catalog_use",
    minimumNegativeSelfTests: 1,
  },
  {
    id: "owner-access",
    script: "scripts/check-owner-access-readiness.mjs",
    expectedStatus: "ready_for_owner_access_readiness_use",
    minimumNegativeSelfTests: 1,
  },
  {
    id: "owner-evidence",
    script: "scripts/check-owner-evidence-console.mjs",
    expectedStatus: "ready_for_owner_evidence_console_use",
    minimumNegativeSelfTests: 1,
  },
  {
    id: "dashboard-surface",
    script: "scripts/check-owner-dashboard-simplified-surface.mjs",
    expectedStatus: "PASS",
    minimumNegativeSelfTests: 1,
  },
  {
    id: "settings-surface",
    script: "scripts/check-owneros-settings-simplified-surface.mjs",
    expectedStatus: "PASS",
    minimumNegativeSelfTests: 1,
  },
  {
    id: "admin-surface",
    script: "scripts/check-owneros-admin-simplified-surface.mjs",
    expectedStatus: "PASS",
    minimumNegativeSelfTests: 1,
  },
  {
    id: "company-surface",
    script: "scripts/check-owneros-company-simplified-surface.mjs",
    expectedStatus: "PASS",
    minimumNegativeSelfTests: 1,
  },
  {
    id: "ai-input-surface",
    script: "scripts/check-owneros-ai-input-simplified-surface.mjs",
    expectedStatus: "PASS",
    minimumNegativeSelfTests: 1,
  },
  {
    id: "work-surface",
    script: "scripts/check-owneros-work-simplified-surface.mjs",
    expectedStatus: "PASS",
    minimumNegativeSelfTests: 1,
  },
  {
    id: "research-surface",
    script: "scripts/check-owneros-research-simplified-surface.mjs",
    expectedStatus: "PASS",
    minimumNegativeSelfTests: 1,
  },
  {
    id: "agent-command-center",
    script: "scripts/check-agent-command-center.mjs",
    expectedStatus: "protected_owner_module_readiness_matrix_ready",
    minimumNegativeSelfTests: 1,
  },
]

function parseArgs(argv) {
  const args = { json: false, out: null }
  const filtered = argv.filter((arg) => arg !== "--")

  for (let index = 0; index < filtered.length; index += 1) {
    const arg = filtered[index]
    if (arg === "--json") {
      args.json = true
      continue
    }
    if (arg === "--out") {
      const value = filtered[index + 1]
      if (!value || value.startsWith("--")) throw new Error("--out requires a file path")
      args.out = value
      index += 1
      continue
    }
    if (arg === "--help" || arg === "-h") {
      console.log("Usage: pnpm owneros:qa-semantic:check [--json] [--out <path>]")
      process.exit(0)
    }
    throw new Error(`Unknown argument: ${arg}`)
  }

  return args
}

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relativePath), "utf8"))
}

function readText(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), "utf8")
}

function runChecker(checker) {
  const result = spawnSync(process.execPath, [checker.script, "--json", "--self-test"], {
    cwd: ROOT,
    encoding: "utf8",
    env: process.env,
  })

  let payload = null
  let parseError = null
  try {
    payload = JSON.parse(result.stdout)
  } catch (error) {
    parseError = error instanceof Error ? error.message : String(error)
  }

  const negativeSelfTests = Array.isArray(payload?.negativeSelfTests)
    ? payload.negativeSelfTests
    : []
  const normalPass = result.status === 0 && payload?.status === checker.expectedStatus
  const negativePass =
    negativeSelfTests.length >= checker.minimumNegativeSelfTests &&
    negativeSelfTests.every((selfTest) => selfTest?.passed === true)

  return {
    id: checker.id,
    script: checker.script,
    expectedStatus: checker.expectedStatus,
    exitCode: result.status,
    actualStatus: payload?.status ?? null,
    normalPass,
    negativePass,
    negativeSelfTests,
    errors: Array.isArray(payload?.errors) ? payload.errors : [],
    parseError,
    stderr: result.stderr.trim() || null,
  }
}

function changedPaths() {
  const status = spawnSync("git", ["status", "--porcelain=v1"], {
    cwd: ROOT,
    encoding: "utf8",
  })
  if (status.status !== 0) {
    return { error: status.stderr.trim() || "git status failed", paths: [] }
  }

  return {
    error: null,
    paths: status.stdout
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => line.slice(3).replace(/^"|"$/g, "")),
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  const checkerResults = CHECKERS.map(runChecker)
  const gateState = readJson(GATE_STATE_PATH)
  const research = readText(RESEARCH_PATH)
  const packageSource = readText(PACKAGE_PATH)
  const worktree = changedPaths()
  const changedProductPaths = worktree.paths.filter(
    (filePath) => filePath.startsWith("src/app/") || filePath.startsWith("src/components/")
  )

  const errors = []
  for (const checker of checkerResults) {
    if (!checker.normalPass) errors.push(`${checker.id} normal semantic check did not pass.`)
    if (!checker.negativePass) errors.push(`${checker.id} negative self-test did not pass.`)
    if (checker.parseError) errors.push(`${checker.id} emitted invalid JSON: ${checker.parseError}`)
  }
  if (worktree.error) errors.push(worktree.error)
  if (changedProductPaths.length > 0) {
    errors.push(`Product UI files changed during checker-only scope: ${changedProductPaths.join(", ")}`)
  }
  if (!research.includes("OWNEROS-QA-001") || !research.includes("Semantic Acceptance")) {
    errors.push("RES-030 semantic acceptance research markers are missing.")
  }
  if (!packageSource.includes('"owneros:qa-semantic:check"')) {
    errors.push("package.json is missing owneros:qa-semantic:check.")
  }
  if (gateState.gates?.gateA?.status !== "NOT_ACHIEVED") errors.push("Gate A changed unexpectedly.")
  if (gateState.gates?.gateB?.status !== "NOT_ACHIEVED") errors.push("Gate B changed unexpectedly.")
  if (gateState.gates?.gateC?.status !== "NOT_ACHIEVED") errors.push("Gate C changed unexpectedly.")
  if (gateState.notification?.gateAEmail?.status !== "NOT_TRIGGERED") {
    errors.push("Gate A Gmail status changed unexpectedly.")
  }
  if (gateState.preflight?.activeUiId !== null) errors.push("A UI ID became active unexpectedly.")
  if (gateState.safety?.externalRegisterable !== false) {
    errors.push("External registration safety changed unexpectedly.")
  }

  const negativeSelfTestCount = checkerResults.reduce(
    (count, checker) => count + checker.negativeSelfTests.length,
    0
  )
  const payload = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    taskId: "OWNEROS-QA-001",
    status:
      errors.length === 0
        ? "PASS_SEMANTIC_HARNESS_ONLY_NO_GATE_CHANGE"
        : "FAILED_SEMANTIC_HARNESS",
    scope: "checker_only_no_product_ui",
    run: {
      runId: gateState.runLease?.runId ?? null,
      leaseStatus: gateState.runLease?.status ?? null,
      startCommit: gateState.runLease?.startCommit ?? null,
      dirtyInventoryPath: gateState.runLease?.dirtyInventoryPath ?? null,
      environment: "dedicated_release_worktree",
    },
    summary: {
      checkerCount: checkerResults.length,
      normalPassCount: checkerResults.filter((checker) => checker.normalPass).length,
      negativeSelfTestCount,
      negativePassCount: checkerResults.filter((checker) => checker.negativePass).length,
      productUiChanged: changedProductPaths.length > 0,
      gateAchievementChanged: false,
      humanAcceptanceReady: false,
    },
    checkerResults,
    changedProductPaths,
    safety: {
      writesDatabase: false,
      mutatesProvider: false,
      deploys: false,
      sendsGmail: false,
      addsPublicOutput: false,
      changesAuthOrPermission: false,
      externalAgentDatabaseAccess: false,
      externalRegisterable: false,
      activeUiId: null,
    },
    gateStatus: {
      gateA: gateState.gates.gateA.status,
      gateB: gateState.gates.gateB.status,
      gateC: gateState.gates.gateC.status,
      gmail: gateState.notification.gateAEmail.status,
    },
    evidence: {
      research: RESEARCH_PATH,
      gateState: GATE_STATE_PATH,
      packageScript: "pnpm owneros:qa-semantic:check",
    },
    errors,
    nextAction:
      errors.length === 0
        ? "Use this as acceptance-harness proof only; continue to OWNEROS-004B or an approved AUTH-005/OWNEROS-002C preemption."
        : "Fix semantic, negative-self-test, product-UI-overlap, or Gate-truthfulness failures before relying on the harness.",
  }

  if (args.out) {
    const outputPath = path.join(ROOT, args.out)
    fs.mkdirSync(path.dirname(outputPath), { recursive: true })
    fs.writeFileSync(outputPath, `${JSON.stringify(payload, null, 2)}\n`)
  }

  if (args.json) {
    console.log(JSON.stringify(payload, null, 2))
  } else {
    console.log(`OWNEROS-QA-001 semantic acceptance harness: ${payload.status}`)
    console.log(
      `Normal ${payload.summary.normalPassCount}/${payload.summary.checkerCount}; negative ${payload.summary.negativePassCount}/${payload.summary.checkerCount}; self-tests ${negativeSelfTestCount}.`
    )
    for (const error of errors) console.error(`- ${error}`)
  }

  process.exit(errors.length === 0 ? 0 : 1)
}

main()
