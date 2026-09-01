#!/usr/bin/env node

import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"

const ROOT = fs.realpathSync(process.cwd())
const GATE_STATE_PATH =
  "docs/2_agent-input/generated/agent-loop/gates/owner-ai-work-desktop-gate-state.json"
const LOOP_STATE_PATH = "docs/2_agent-input/generated/agent-loop/loop-state.json"
const UI_REGISTRY_PATH = "docs/03_feature-reference/REF-003_ui-screen-registry.md"
const OWNER_DECISIONS_PATH =
  "docs/2_agent-input/generated/agent-loop/gates/owner-ai-work-desktop-owner-decisions-20260830.md"
const PREFLIGHT_REPORT_PATH =
  "docs/2_agent-input/generated/agent-loop/reports/personal-os-owner-directed-20260831-gate-loop-preflight.md"
const PREFLIGHT_PROOF_PATH =
  "docs/2_agent-input/generated/agent-loop/reports/personal-os-owner-directed-20260831-gate-loop-preflight.json"
const ACTIVATION_REPORT_PATH =
  "docs/2_agent-input/generated/agent-loop/reports/personal-os-owner-directed-20260831-gate-loop-activation.md"
const ACTIVATION_PROOF_PATH =
  "docs/2_agent-input/generated/agent-loop/reports/personal-os-owner-directed-20260831-gate-loop-activation.json"
const REQUIRED_READING_EXPECTED_PATH =
  "docs/01_product-requirements/PRD-004_next-stage-development-plan.md"

const args = process.argv.slice(2)
const outIndex = args.indexOf("--out")
const outPath = outIndex >= 0 ? args[outIndex + 1] : null

function absolutePath(relativePath) {
  return path.join(ROOT, relativePath)
}

function exists(relativePath) {
  return fs.existsSync(absolutePath(relativePath))
}

function readText(relativePath) {
  return fs.readFileSync(absolutePath(relativePath), "utf8")
}

function readJson(relativePath) {
  return JSON.parse(readText(relativePath))
}

function sha256Text(text) {
  return crypto.createHash("sha256").update(text).digest("hex")
}

function git(argsForGit) {
  return execFileSync("git", argsForGit, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim()
}

function hasAll(text, markers) {
  return markers.every((marker) => text.includes(marker))
}

function collectReports() {
  const reports = [
    {
      id: "OWNEROS-AUTO-002",
      kind: "release_preflight",
      reportPath: PREFLIGHT_REPORT_PATH,
      proofPath: PREFLIGHT_PROOF_PATH,
      requiredMarkers: [
        "PASS_PAUSED_READY_FOR_OWNER_REVIEW",
        "Gate A/B/C:",
        "No email",
      ],
    },
    {
      id: "OWNEROS-AUTO-003",
      kind: "activation",
      reportPath: ACTIVATION_REPORT_PATH,
      proofPath: ACTIVATION_PROOF_PATH,
      requiredMarkers: ["PASS_ACTIVE", "Gate A/B/C", "No test email"],
    },
  ]

  return reports.map((report) => {
    const reportExists = exists(report.reportPath)
    const proofExists = exists(report.proofPath)
    const reportText = reportExists ? readText(report.reportPath) : ""
    const proof = proofExists ? readJson(report.proofPath) : null
    return {
      ...report,
      reportExists,
      proofExists,
      markerPass: reportExists && hasAll(reportText, report.requiredMarkers),
      proofStatus: proof?.status ?? "missing",
      reportSha256: reportExists ? sha256Text(reportText) : null,
      proofSha256: proofExists ? sha256Text(JSON.stringify(proof, null, 2)) : null,
    }
  })
}

const gateState = readJson(GATE_STATE_PATH)
const loopState = readJson(LOOP_STATE_PATH)
const uiRegistryText = readText(UI_REGISTRY_PATH)
const ownerDecisionsText = readText(OWNER_DECISIONS_PATH)
const branch = git(["branch", "--show-current"])
const head = git(["rev-parse", "HEAD"])
const status = git(["status", "--porcelain"])
const preflight = gateState.preflight ?? {}
const activation = gateState.activation ?? {}
const reportSummaries = collectReports()
const dirtyInventory =
  gateState.runLease?.dirtyInventoryPath && exists(gateState.runLease.dirtyInventoryPath)
    ? readJson(gateState.runLease.dirtyInventoryPath)
    : null

let descendsFromCheckpoint = false
try {
  execFileSync("git", ["merge-base", "--is-ancestor", preflight.baselineCheckpoint, "HEAD"], {
    cwd: ROOT,
    stdio: "ignore",
  })
  descendsFromCheckpoint = true
} catch {
  descendsFromCheckpoint = false
}

const gateStatuses = Object.values(gateState.gates ?? {}).map((gate) => gate.status)
const allGatesNotAchieved = gateStatuses.every((statusValue) => statusValue === "NOT_ACHIEVED")
const requiredReadingExists = exists(REQUIRED_READING_EXPECTED_PATH)
const firstRunInProgress =
  gateState.runLease?.status === "RUNNING" &&
  gateState.runLease?.runId === "gate-loop-20260831T234209-initial-run-quality" &&
  activation.firstScheduledRunObserved === false
const firstRunRecorded =
  gateState.runLease?.status === "IDLE" &&
  activation.firstScheduledRunObserved === true &&
  gateState.initialRunQuality?.taskId === "OWNEROS-AUTO-004" &&
  gateState.initialRunQuality?.status === "PASS_WITH_WARNINGS"

const checks = [
  {
    id: "release_identity_current",
    dimension: "scope",
    pass:
      ROOT === preflight.releaseWorktree &&
      branch === preflight.releaseBranch &&
      descendsFromCheckpoint,
    actual: { root: ROOT, branch, head },
  },
  {
    id: "normal_loop_dirty_only_current_lease",
    dimension: "scope",
    pass:
      dirtyInventory?.cleanStart === true &&
      Array.isArray(dirtyInventory?.dirtyPaths) &&
      dirtyInventory.dirtyPaths.length === 0,
    actual: {
      cleanStart: dirtyInventory?.cleanStart ?? false,
      initialDirtyPaths: dirtyInventory?.dirtyPaths ?? null,
      currentDirtyPathCount: status ? status.split("\n").length : 0,
    },
  },
  {
    id: "preflight_report_and_proof_present",
    dimension: "evidence",
    pass:
      reportSummaries[0]?.reportExists &&
      reportSummaries[0]?.proofExists &&
      reportSummaries[0]?.markerPass &&
      reportSummaries[0]?.proofStatus === "PASS_PAUSED_READY_FOR_OWNER_REVIEW",
    actual: reportSummaries[0],
  },
  {
    id: "activation_report_and_proof_present",
    dimension: "evidence",
    pass:
      reportSummaries[1]?.reportExists &&
      reportSummaries[1]?.proofExists &&
      reportSummaries[1]?.markerPass &&
      reportSummaries[1]?.proofStatus === "PASS_ACTIVE",
    actual: reportSummaries[1],
  },
  {
    id: "gate_non_achievement_not_overclaimed",
    dimension: "blocker",
    pass:
      allGatesNotAchieved &&
      gateState.notification?.gateAEmail?.status === "NOT_TRIGGERED" &&
      loopState.launchLevels?.current === "L0_LOCAL_PROTOTYPE",
    actual: {
      gateStatuses,
      gateAEmailStatus: gateState.notification?.gateAEmail?.status,
      launchLevel: loopState.launchLevels?.current,
    },
  },
  {
    id: "active_ui_none_enforced",
    dimension: "blocker",
    pass:
      uiRegistryText.includes("**Active UI:** `NONE`") &&
      activation.activeUiId === null,
    actual: activation.activeUiId ?? "NONE",
  },
  {
    id: "owner_decision_packet_promoted",
    dimension: "scope",
    pass: hasAll(ownerDecisionsText, [
      "Owner plus every active company member",
      "indefinite archive",
      "explicit Owner-authorized terminal purge",
    ]),
    actual: OWNER_DECISIONS_PATH,
  },
  {
    id: "safety_boundaries_fail_closed",
    dimension: "scope",
    pass:
      gateState.safety?.externalRegisterable === false &&
      gateState.safety?.externalAgentDatabaseAccess === false &&
      gateState.safety?.publicOutputEnabled === false,
    actual: gateState.safety,
  },
  {
    id: "first_scheduled_run_observable",
    dimension: "repeatability",
    pass: firstRunInProgress || firstRunRecorded,
    actual: {
      runLeaseStatus: gateState.runLease?.status,
      runId: gateState.runLease?.runId,
      firstScheduledRunObserved: activation.firstScheduledRunObserved,
      initialRunQualityStatus: gateState.initialRunQuality?.status ?? null,
    },
  },
]

const dimensions = [
  { id: "scope", weight: 30 },
  { id: "evidence", weight: 25 },
  { id: "blocker", weight: 25 },
  { id: "repeatability", weight: 20 },
].map((dimension) => {
  const dimensionChecks = checks.filter((check) => check.dimension === dimension.id)
  const passed = dimensionChecks.filter((check) => check.pass).length
  const score =
    dimensionChecks.length === 0
      ? 0
      : Math.round((passed / dimensionChecks.length) * dimension.weight)
  return {
    ...dimension,
    passed,
    total: dimensionChecks.length,
    score,
  }
})

const rawScore = dimensions.reduce((total, dimension) => total + dimension.score, 0)
const blockingIds = checks.filter((check) => !check.pass).map((check) => check.id)
const warnings = []

if (!requiredReadingExists) {
  warnings.push({
    id: "REQUIRED_READING_PRD_004_MISSING",
    severity: "WARN",
    path: REQUIRED_READING_EXPECTED_PATH,
    impact:
      "AGENTS.md still names PRD-004 as required reading, but the file is absent in this release worktree. This should be reconciled before relying on required-reading automation as complete evidence.",
  })
}

const blockerQuality = [
  {
    id: "GATE_A_RUNTIME_EVIDENCE_MISSING",
    quality: "GOOD",
    reason:
      "Gate A remains binary NOT_ACHIEVED with A1-A8 remaining instead of being upgraded from mock, static, stale, or single-path evidence.",
  },
  {
    id: "ACTIVE_UI_NONE_SCREEN_REFACTOR_BLOCKED",
    quality: "GOOD",
    reason:
      "REF-003 Active UI NONE is treated as a hard boundary, so this loop does not select or edit product screens.",
  },
  {
    id: "REQUIRED_READING_PRD_004_MISSING",
    quality: requiredReadingExists ? "N/A" : "NEEDS_RECONCILIATION",
    reason:
      "This is a documentation-index drift rather than a runtime Gate blocker, but it weakens repeatable startup evidence.",
  },
]

const warningPenalty = warnings.length * 4
const score = Math.max(0, rawScore - warningPenalty)

const packet = {
  id: "OWNEROS-AUTO-004",
  generatedAt: new Date().toISOString(),
  status: blockingIds.length === 0 ? "PASS_WITH_WARNINGS" : "BLOCKED",
  score,
  rawScore,
  warningPenalty,
  dimensions,
  root: ROOT,
  branch,
  head,
  reviewedRuns: reportSummaries,
  currentRun: {
    runId: gateState.runLease?.runId ?? null,
    status: gateState.runLease?.status ?? null,
    dirtyInventoryPath: gateState.runLease?.dirtyInventoryPath ?? null,
    purpose: "first active scheduled heartbeat reviews initial scope/evidence/blocker quality",
  },
  checks,
  warnings,
  blockerQuality,
  blockingIds,
  claims: {
    gateAchieved: false,
    launchLevelChanged: false,
    emailSent: false,
    deployed: false,
    providerActivated: false,
    databaseMutated: false,
    publicOutputEnabled: false,
    externalRegisterable: false,
  },
  nextRecommendedTask:
    "OWNEROS-002C additive Conversation/Message/ContextPackage/InboxReturnPath schema and migration draft with impact notes, or OWNEROS-002D protected Personal Private loader/service if schema risk should be deferred. AUTH-005 signed-in owner evidence can preempt.",
}

const serialized = JSON.stringify(packet, null, 2) + "\n"

if (outPath) {
  fs.mkdirSync(path.dirname(absolutePath(outPath)), { recursive: true })
  fs.writeFileSync(absolutePath(outPath), serialized)
}

process.stdout.write(serialized)
process.exit(blockingIds.length === 0 ? 0 : 1)
