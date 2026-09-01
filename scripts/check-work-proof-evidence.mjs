#!/usr/bin/env node

import fs from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const ID = "WORK-014-LATEST-PROOF-EVIDENCE-RESOLVER"
const ADMIN_SURFACE_ID = "ADMIN-OPS-003-WORK-PROOF-EVIDENCE-SURFACE"
const FRESHNESS_WINDOW_MINUTES = 24 * 60

const FILES = {
  contract: "src/lib/contracts/work-proof-evidence.contract.ts",
  service: "src/lib/services/work-proof-evidence.service.ts",
  adminReadinessService: "src/lib/services/admin-readiness.service.ts",
  adminPage: "src/app/(dashboard)/admin/page.tsx",
  settingsPage: "src/app/(dashboard)/settings/page.tsx",
  packageJson: "package.json",
  acceptance: "docs/08_acceptance-and-qa/ACC-002_module-acceptance-criteria.md",
  backlog: "docs/05_execution-plans/PLN-060_task-backlog.md",
  sprint: "docs/05_execution-plans/PLN-061_current-sprint.md",
  completedLog: "docs/06_audits-and-reports/RPT-007_completed-log.md",
  tasks: "tasks.md",
}

const REPORTS_DIRECTORY = "docs/2_agent-input/generated/agent-loop/reports"
const REFRESH_DIRECTORY = "docs/2_agent-input/generated/agent-loop/work-refresh-proof"

const EVIDENCE_RULES = [
  {
    family: "target-readiness",
    directory: REPORTS_DIRECTORY,
    pattern: /^personal-os-loop-\d+-\d{8}-work-proof-target-readiness\.json$/,
  },
  {
    family: "target-readiness",
    directory: REFRESH_DIRECTORY,
    pattern: /^latest-work-proof-target-readiness\.json$/,
  },
  {
    family: "docker-disposable",
    directory: REPORTS_DIRECTORY,
    pattern: /^personal-os-loop-\d+-\d{8}-work-proof-docker-(disposable|dry-run|run|remote-blocked|valuable-blocked)\.json$/,
  },
  {
    family: "docker-disposable",
    directory: REFRESH_DIRECTORY,
    pattern: /^latest-docker-disposable-(local-bootstrap|work-proof)\.json$/,
  },
  {
    family: "local-disposable",
    directory: REPORTS_DIRECTORY,
    pattern: /^personal-os-loop-\d+-\d{8}-work-proof-local-disposable(?:-[\w-]+)?\.json$/,
  },
  {
    family: "local-disposable",
    directory: REFRESH_DIRECTORY,
    pattern: /^latest-local-disposable-(local-bootstrap|work-proof)\.json$/,
  },
  {
    family: "work-proof-run",
    directory: REPORTS_DIRECTORY,
    pattern: /^personal-os-loop-\d+-\d{8}-work-(?:proof(?:-dry-run)?|refresh-proof)\.json$/,
  },
  {
    family: "work-proof-run",
    directory: REFRESH_DIRECTORY,
    pattern: /^latest-work-refresh-proof\.json$/,
  },
  {
    family: "source-smoke",
    directory: REPORTS_DIRECTORY,
    pattern: /^personal-os-loop-\d+-\d{8}-work-(source-smoke|source-check)\.json$/,
  },
]

const CONTRACT_MARKERS = [
  "WorkProofLatestEvidenceContract",
  "WorkProofEvidenceFamily",
  "WORK_PROOF_EVIDENCE_REPORTS_DIRECTORY",
  "WORK_PROOF_EVIDENCE_REFRESH_DIRECTORY",
  "WORK_PROOF_EVIDENCE_PROHIBITED_EXPOSURE",
  "server_only_no_secret_work_evidence",
  "WORK-014-LATEST-PROOF-EVIDENCE-RESOLVER",
  "returnsRawPacketBody: false",
  "executesCommands: false",
  "databaseConnectionAllowed: false",
  "databaseWriteAllowed: false",
  "publicOutputAllowed: false",
  "externalAgentDatabaseAccessAllowed: false",
  "printsSecrets: false",
]

const SERVICE_MARKERS = [
  'import "server-only"',
  "WORK_PROOF_EVIDENCE_ALLOWED_PATTERNS",
  "getWorkProofEvidenceAllowedPatterns",
  "resolveWorkProofEvidence",
  "latestTargetReadinessPacket",
  "latestDockerPacket",
  "latestLocalPacket",
  "latestWorkProofRunPacket",
  "latestSourceSmokePacket",
  "canRunWork009",
  "canRunDockerProof",
  "canRunLocalProof",
  "workProofPassed",
  "sourceStaticReady",
  "buildNextOwnerAction",
  "scansWhitelistedDirectoriesOnly: true",
  "returnsRawPacketBody: false",
  "executesCommands: false",
  "databaseConnectionAllowed: false",
  "databaseWriteAllowed: false",
  "migrationApplyAllowed: false",
  "publicOutputAllowed: false",
  "externalAgentDatabaseAccessAllowed: false",
  "printsSecrets: false",
]

const DOC_MARKERS = [
  ID,
  "pnpm work:proof-evidence:check",
  "latest Work proof evidence",
  "server-only no-secret",
  "WORK-009",
]

const ADMIN_SURFACE_SERVICE_MARKERS = [
  ADMIN_SURFACE_ID,
  "WorkProofEvidenceSurfaceContract",
  "WorkProofEvidenceSurfaceRow",
  "buildWorkProofEvidenceSurfaceContract",
  "resolveWorkProofEvidence",
  "pageRequirementUnderstanding",
  "score: 93",
  "requiredResearchRounds: 3",
  "completedResearchRounds: 3",
  "latestOverallPacketPath",
  "latestOverallStatus",
  "canRunWork009",
  "canRunDockerProof",
  "canRunLocalProof",
  "workProofPassed",
  "sourceStaticReady",
  "rendersRawPacketBody: false",
  "uiExecutesCommands: false",
  "launchLevelUpgradeClaimed: false",
  "work009Claimed: false",
]

const ADMIN_PAGE_MARKERS = [
  'import { getAdminLaunchOverview } from "@/lib/services/admin-readiness.service"',
  "await getAdminLaunchOverview()",
  "overview.loop.nextRecommendedTask",
  "<AdminHubClient model={model} />",
]

const SETTINGS_PAGE_MARKERS = [
  "getOwnerEvidenceConsoleContract",
  "await Promise.all",
  "ownerEvidenceConsoleContract.summary.primaryOwnerAction",
  "<SettingsHubClient model={model}",
]

const FORBIDDEN_RUNTIME_PATTERNS = [
  "child_process",
  "exec(",
  "spawn(",
  "new PrismaClient",
  "PrismaPg",
  "new Pool",
  "createClient(",
  "createServerClient",
  "fetch(",
  "prisma migrate",
  "db:push",
  "db:deploy",
]

function parseArgs(argv) {
  const args = { json: false, out: null }
  const filteredArgs = argv.filter((arg) => arg !== "--")

  for (let index = 0; index < filteredArgs.length; index += 1) {
    const arg = filteredArgs[index]
    if (arg === "--json") {
      args.json = true
      continue
    }
    if (arg === "--out") {
      args.out = filteredArgs[index + 1] ?? null
      index += 1
      continue
    }
    if (arg === "--help" || arg === "-h") {
      console.log("Usage: pnpm work:proof-evidence:check [--json] [--out <path>]")
      process.exit(0)
    }
    throw new Error(`Unknown argument: ${arg}`)
  }

  return args
}

function read(filePath) {
  const absolutePath = path.join(ROOT, filePath)
  return fs.existsSync(absolutePath) ? fs.readFileSync(absolutePath, "utf8") : null
}

function validateMarkers({ label, text, markers, errors }) {
  if (text === null) {
    errors.push(`${label} is missing.`)
    return
  }

  const missing = markers.filter((marker) => !text.includes(marker))
  if (missing.length > 0) {
    errors.push(`${label} missing markers: ${missing.join(", ")}`)
  }
}

function validateForbiddenMarkers({ label, text, markers, errors }) {
  if (text === null) return
  const present = markers.filter((marker) => text.includes(marker))
  if (present.length > 0) {
    errors.push(`${label} contains forbidden runtime markers: ${present.join(", ")}`)
  }
}

function readString(record, key, fallback) {
  const value = record?.[key]
  return typeof value === "string" ? value : fallback
}

function readBoolean(record, key) {
  return record?.[key] === true
}

function readOverallStatus(record) {
  if (record?.proofSummary && typeof record.proofSummary === "object") {
    return readString(record.proofSummary, "overallStatus", readString(record, "status", "unknown_packet_status"))
  }
  if (record?.readiness && typeof record.readiness === "object") {
    return readString(record.readiness, "overallStatus", readString(record, "status", "unknown_packet_status"))
  }
  return readString(record, "status", "unknown_packet_status")
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function hasPassedWorkRefreshProof(record, status = readOverallStatus(record)) {
  if (!isRecord(record) || status !== "passed") return false
  const refresh = record.refresh
  const cleanup = record.cleanup
  if (!isRecord(refresh) || !isRecord(cleanup)) return false
  const derivedProgress = refresh.derivedProgress
  const markersFound = refresh.markersFound
  const remaining = cleanup.remaining

  return (
    refresh.refreshed === true &&
    isRecord(derivedProgress) &&
    derivedProgress.tasksDone === 1 &&
    derivedProgress.tasksTotal === 1 &&
    isRecord(markersFound) &&
    markersFound.project === true &&
    markersFound.doneTask === true &&
    markersFound.pinnedNote === true &&
    markersFound.deliveredClientVisibleFile === true &&
    cleanup.cleanup === "passed" &&
    isRecord(remaining) &&
    Object.values(remaining).every((value) => value === 0)
  )
}

function runSelfTests() {
  const reportRule = EVIDENCE_RULES.find(
    (rule) => rule.family === "work-proof-run" && rule.directory === REPORTS_DIRECTORY,
  )
  const passing = {
    status: "passed",
    refresh: {
      refreshed: true,
      derivedProgress: { tasksDone: 1, tasksTotal: 1 },
      markersFound: {
        project: true,
        doneTask: true,
        pinnedNote: true,
        deliveredClientVisibleFile: true,
      },
    },
    cleanup: {
      cleanup: "passed",
      remaining: { profiles: 0, projects: 0, tasks: 0, notes: 0, deliverables: 0 },
    },
  }
  const cases = [
    {
      id: "accept-current-refresh-proof-filename",
      passed: reportRule?.pattern.test("personal-os-loop-243-20260901-work-refresh-proof.json") === true,
    },
    {
      id: "reject-closeout-as-work-run",
      passed: reportRule?.pattern.test("personal-os-loop-243-20260901-work-009-closeout.json") === false,
    },
    { id: "accept-complete-refresh-cleanup", passed: hasPassedWorkRefreshProof(passing) },
    {
      id: "reject-failed-status",
      passed: !hasPassedWorkRefreshProof({ ...passing, status: "failed" }),
    },
    {
      id: "reject-incomplete-cleanup",
      passed: !hasPassedWorkRefreshProof({
        ...passing,
        cleanup: { ...passing.cleanup, remaining: { ...passing.cleanup.remaining, tasks: 1 } },
      }),
    },
    {
      id: "reject-missing-refresh-marker",
      passed: !hasPassedWorkRefreshProof({
        ...passing,
        refresh: {
          ...passing.refresh,
          markersFound: { ...passing.refresh.markersFound, pinnedNote: false },
        },
      }),
    },
  ]
  return {
    passed: cases.every((testCase) => testCase.passed),
    passedCount: cases.filter((testCase) => testCase.passed).length,
    totalCount: cases.length,
    cases,
  }
}

function collectEvidencePackets() {
  const packets = []

  for (const rule of EVIDENCE_RULES) {
    const absoluteDirectory = path.join(ROOT, rule.directory)
    if (!fs.existsSync(absoluteDirectory)) continue

    for (const fileName of fs.readdirSync(absoluteDirectory)) {
      if (!rule.pattern.test(fileName)) continue

      const filePath = path.join(rule.directory, fileName)
      const absolutePath = path.join(ROOT, filePath)
      const stats = fs.statSync(absolutePath)
      if (!stats.isFile()) continue

      let status = "unknown_packet_status"
      let taskId = "unknown_task"
      let canRunWork009 = false
      let canRunDockerProof = false
      let canRunLocalProof = false
      let workProofPassed = false

      try {
        const parsed = JSON.parse(fs.readFileSync(absolutePath, "utf8"))
        if (parsed && typeof parsed === "object") {
          status = readOverallStatus(parsed)
          taskId = readString(parsed, "taskId", readString(parsed, "id", "unknown_task"))
          canRunWork009 = readBoolean(parsed, "canRunWork009")
          canRunDockerProof = readBoolean(parsed, "canRunDockerProof")
          canRunLocalProof = readBoolean(parsed, "canRunLocalProof")
          workProofPassed = rule.family === "work-proof-run" && hasPassedWorkRefreshProof(parsed, status)
        }
      } catch {
        status = "unparseable"
      }

      packets.push({
        family: rule.family,
        path: filePath,
        status,
        taskId,
        modifiedAt: stats.mtime.toISOString(),
        modifiedMs: stats.mtimeMs,
        canRunWork009,
        canRunDockerProof,
        canRunLocalProof,
        workProofPassed,
      })
    }
  }

  return packets.sort((a, b) => b.modifiedMs - a.modifiedMs)
}

function latestPacket(packets, family) {
  return packets.find((packet) => packet.family === family) ?? null
}

function getAgeMinutes(packet, generatedAt) {
  if (!packet) return null
  return Math.max(0, Math.round((Date.parse(generatedAt) - packet.modifiedMs) / 60000))
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  const errors = []
  const contents = Object.fromEntries(Object.entries(FILES).map(([key, filePath]) => [key, read(filePath)]))

  validateMarkers({ label: FILES.contract, text: contents.contract, markers: CONTRACT_MARKERS, errors })
  validateMarkers({ label: FILES.service, text: contents.service, markers: SERVICE_MARKERS, errors })
  validateForbiddenMarkers({
    label: FILES.service,
    text: contents.service,
    markers: FORBIDDEN_RUNTIME_PATTERNS,
    errors,
  })

  validateMarkers({
    label: FILES.adminReadinessService,
    text: contents.adminReadinessService,
    markers: ADMIN_SURFACE_SERVICE_MARKERS,
    errors,
  })
  validateForbiddenMarkers({
    label: FILES.adminReadinessService,
    text: contents.adminReadinessService,
    markers: FORBIDDEN_RUNTIME_PATTERNS,
    errors,
  })
  validateMarkers({ label: FILES.adminPage, text: contents.adminPage, markers: ADMIN_PAGE_MARKERS, errors })
  validateMarkers({ label: FILES.settingsPage, text: contents.settingsPage, markers: SETTINGS_PAGE_MARKERS, errors })

  validateMarkers({
    label: FILES.packageJson,
    text: contents.packageJson,
    markers: ['"work:proof-evidence:check": "node scripts/check-work-proof-evidence.mjs"'],
    errors,
  })

  for (const docKey of ["acceptance", "backlog", "sprint", "completedLog", "tasks"]) {
    validateMarkers({
      label: FILES[docKey],
      text: contents[docKey],
      markers: DOC_MARKERS,
      errors,
    })
  }

  const generatedAt = new Date().toISOString()
  const selfTests = runSelfTests()
  if (!selfTests.passed) errors.push("Work proof filename/status/cleanup self-tests failed.")
  const packets = collectEvidencePackets()
  const latestOverallPacket = packets[0] ?? null
  const latestAgeMinutes = getAgeMinutes(latestOverallPacket, generatedAt)
  const freshness =
    latestAgeMinutes === null ? "missing" : latestAgeMinutes <= FRESHNESS_WINDOW_MINUTES ? "fresh" : "stale"

  const latest = {
    overall: latestOverallPacket,
    targetReadiness: latestPacket(packets, "target-readiness"),
    dockerDisposable: latestPacket(packets, "docker-disposable"),
    localDisposable: latestPacket(packets, "local-disposable"),
    workProofRun: latestPacket(packets, "work-proof-run"),
    sourceSmoke: latestPacket(packets, "source-smoke"),
    latestAgeMinutes,
    freshness,
  }

  const result = {
    id: ID,
    status: errors.length === 0 ? "ready_for_work_proof_evidence_resolver" : "failed",
    generatedAt,
    mode: "static_no_secret_contract_check",
    evidence: {
      allowedDirectories: [REPORTS_DIRECTORY, REFRESH_DIRECTORY],
      allowedPatternCount: EVIDENCE_RULES.length,
      packetCount: packets.length,
      latest,
    },
    adminOps003: {
      id: ADMIN_SURFACE_ID,
      status: errors.length === 0 ? "protected_admin_settings_surface_ready" : "failed",
      validatesAdminReadinessService: true,
      validatesAdminPageBffLoader: true,
      validatesSettingsPageBffLoader: true,
      rendersRawPacketBody: false,
      uiExecutesCommands: false,
      databaseConnectionAllowedBySurface: false,
      databaseWriteAllowedBySurface: false,
      launchLevelUpgradeClaimed: false,
      work009CompletionRecognized:
        latest.workProofRun?.workProofPassed === true && latest.workProofRun?.status === "passed",
    },
    completion: {
      work009Completed: latest.workProofRun?.workProofPassed === true,
      evidencePath: latest.workProofRun?.workProofPassed === true ? latest.workProofRun.path : null,
      requiresRefreshAndCleanup: true,
    },
    selfTests,
    safety: {
      scansWhitelistedDirectoriesOnly: true,
      returnsRawPacketBody: false,
      executesCommands: false,
      databaseConnectionAllowed: false,
      databaseWriteAllowed: false,
      migrationApplyAllowed: false,
      publicOutputAllowed: false,
      externalAgentDatabaseAccessAllowed: false,
      printsSecrets: false,
      launchLevelUpgradeAllowed: false,
      work009ClaimAllowedOnlyFromPassingRefreshAndCleanup: true,
    },
    errors,
  }

  if (args.out) {
    const absoluteOut = path.join(ROOT, args.out)
    fs.mkdirSync(path.dirname(absoluteOut), { recursive: true })
    fs.writeFileSync(absoluteOut, `${JSON.stringify(result, null, 2)}\n`)
  }

  if (args.json) {
    console.log(JSON.stringify(result, null, 2))
  } else if (errors.length > 0) {
    console.error(`${ID} failed:`)
    for (const error of errors) console.error(`- ${error}`)
  } else {
    console.log(`${ID}: ready_for_work_proof_evidence_resolver`)
  }

  process.exit(errors.length === 0 ? 0 : 1)
}

main()
