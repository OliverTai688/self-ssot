#!/usr/bin/env node
import fs from "node:fs"
import path from "node:path"

const ROOT = process.cwd()

const FILES = {
  service: "src/lib/services/admin-readiness.service.ts",
  dashboard: "src/app/(dashboard)/dashboard/page.tsx",
  dashboardClient: "src/app/(dashboard)/dashboard/today-client.tsx",
  ownerEvidencePage: "src/app/(dashboard)/admin/detail/[section]/page.tsx",
  ownerEvidenceClient: "src/app/(dashboard)/admin/detail/[section]/owner-evidence-client.tsx",
  settings: "src/app/(dashboard)/settings/page.tsx",
  settingsClient: "src/app/(dashboard)/settings/settings-hub-client.tsx",
  acceptance: "docs/08_acceptance-and-qa/ACC-002_module-acceptance-criteria.md",
  backlog: "docs/05_execution-plans/PLN-060_task-backlog.md",
  sprint: "docs/05_execution-plans/PLN-061_current-sprint.md",
  completedLog: "docs/06_audits-and-reports/RPT-007_completed-log.md",
  loopReview: "docs/06_audits-and-reports/RPT-011_loop-68-research-gap-review.md",
  currentResearch: "docs/07_research-and-design/RES-030_owneros-semantic-acceptance-harness-convergence-research.md",
  tasks: "tasks.md",
  packageJson: "package.json",
}

const SERVICE_MARKERS = [
  "OwnerEvidenceConsoleContract",
  "OwnerEvidenceConsoleRow",
  "OWNER-EVIDENCE-001",
  "buildOwnerEvidenceConsoleContract",
  "getOwnerEvidenceConsoleContract",
  "ownerEvidenceConsoleContract",
  "owner-launch-proof.json",
  "owner-auth-proof.json",
  "owner-work-proof.json",
  "owner-ai-input-split-proof.json",
  "owner-deployment-proof.json",
  "OWNER-UI-REVIEW",
  "AUTH-005",
  "WORK-009",
  "DATTR-024",
  "DEPLOY-002",
  "Supabase URLs or keys",
  "database URLs or hosts",
  "cookies or tokens",
  "raw generated report payload bodies",
]

const DASHBOARD_MARKERS = [
  "getDailyCommandCenter",
  "TodayClient",
  "commandCenter.actions.map",
  "primaryAction: commandCenter.summary.primaryAction",
]

const DASHBOARD_CLIENT_MARKERS = [
  "actionQueue",
  'href="/admin/system-readiness"',
  "System readiness",
  "系統就緒",
]

const OWNER_EVIDENCE_PAGE_MARKERS = [
  "getAdminOwnerEvidenceSection",
  'section !== "owner-evidence"',
  "notFound()",
  "OwnerEvidenceClient",
]

const OWNER_EVIDENCE_CLIENT_MARKERS = [
  "ownerEvidenceConsoleContract",
  "contract.rows.map",
  "row.passSignal",
  "row.failSignal",
  "contract.summary.primaryOwnerAction",
  "contract.prohibitedExposure",
  "Owner evidence console",
]

const SETTINGS_MARKERS = [
  "getOwnerEvidenceConsoleContract",
  "ownerEvidenceConsoleContract.summary.ownerRunCount",
  "ownerEvidenceConsoleContract.summary.primaryOwnerAction",
  "proofHandoff",
  "SettingsHubClient",
]

const SETTINGS_CLIENT_MARKERS = [
  "SettingsHubModel",
  "model.proofHandoff",
  "model.manualOpsCount",
  'href="/admin/system-readiness"',
  "ControlPlaneShell",
]

const DOC_MARKERS = [
  "OWNER-EVIDENCE-001",
  "Owner evidence console",
  "AUTH-005",
  "WORK-009",
  "OWNER-UI-REVIEW",
  "DATTR-024",
  "DEPLOY-002",
  "pnpm owner:evidence:check",
]

const CURRENT_RESEARCH_MARKERS = ["OWNEROS-QA-001", "Semantic Acceptance"]

const FORBIDDEN_CONSUMER_PATTERNS = [
  /@prisma\/client/,
  /from\s+["']@\/lib\/(?:db|database|prisma)[^"']*["']/i,
  /\bprocess\.env\b/,
  /\bexternalRegisterable\s*:\s*true\b/,
  /\bpublicRouteAdded\s*:\s*true\b/,
]

const FORBIDDEN_SECRET_LIKE_PATTERNS = [
  /postgres(?:ql)?:\/\/[^"'\s]+/i,
  /https:\/\/[a-z0-9-]+\.supabase\.co/i,
  /sb_publishable_[A-Za-z0-9_-]{10,}/,
  /eyJ[A-Za-z0-9_-]{20,}/,
]

function parseArgs(argv) {
  const args = { out: null, json: false, selfTest: false }
  const filtered = argv.filter((arg) => arg !== "--")

  for (let index = 0; index < filtered.length; index += 1) {
    const arg = filtered[index]
    if (arg === "--out") {
      args.out = filtered[index + 1] ?? null
      index += 1
      continue
    }
    if (arg === "--json") {
      args.json = true
      continue
    }
    if (arg === "--self-test") {
      args.selfTest = true
      continue
    }
    if (arg === "--help" || arg === "-h") {
      console.log("Usage: pnpm owner:evidence:check [--json] [--self-test] [--out <path>]")
      process.exit(0)
    }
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

function scanForbidden({ label, text, patterns, errors }) {
  if (!text) return
  for (const pattern of patterns) {
    if (pattern.test(text)) {
      errors.push(`${label} contains a forbidden runtime or secret-like pattern.`)
    }
  }
}

function runNegativeMarkerSelfTest({ id, label, text, marker }) {
  if (!text || !text.includes(marker)) {
    return { id, passed: false, reason: `${label} is missing the self-test marker before mutation.` }
  }

  const mutated = text.replace(marker, "__OWNEROS_QA_NEGATIVE_MUTATION__")
  const mutationErrors = []
  validateMarkers({ label, text: mutated, markers: [marker], errors: mutationErrors })

  return {
    id,
    passed: mutationErrors.length > 0,
    reason:
      mutationErrors.length > 0
        ? `Removing ${marker} was rejected.`
        : `Removing ${marker} was not rejected.`,
  }
}

const args = parseArgs(process.argv.slice(2))
const errors = []

const contents = Object.fromEntries(
  Object.entries(FILES).map(([key, filePath]) => [key, read(filePath)])
)

validateMarkers({
  label: FILES.service,
  text: contents.service,
  markers: SERVICE_MARKERS,
  errors,
})

validateMarkers({ label: FILES.dashboard, text: contents.dashboard, markers: DASHBOARD_MARKERS, errors })
validateMarkers({
  label: FILES.dashboardClient,
  text: contents.dashboardClient,
  markers: DASHBOARD_CLIENT_MARKERS,
  errors,
})
validateMarkers({
  label: FILES.ownerEvidencePage,
  text: contents.ownerEvidencePage,
  markers: OWNER_EVIDENCE_PAGE_MARKERS,
  errors,
})
validateMarkers({
  label: FILES.ownerEvidenceClient,
  text: contents.ownerEvidenceClient,
  markers: OWNER_EVIDENCE_CLIENT_MARKERS,
  errors,
})
validateMarkers({ label: FILES.settings, text: contents.settings, markers: SETTINGS_MARKERS, errors })
validateMarkers({
  label: FILES.settingsClient,
  text: contents.settingsClient,
  markers: SETTINGS_CLIENT_MARKERS,
  errors,
})

for (const key of ["acceptance", "backlog", "sprint", "completedLog", "loopReview", "tasks"]) {
  validateMarkers({
    label: FILES[key],
    text: contents[key],
    markers: DOC_MARKERS,
    errors,
  })
}

validateMarkers({
  label: FILES.currentResearch,
  text: contents.currentResearch,
  markers: CURRENT_RESEARCH_MARKERS,
  errors,
})

for (const key of [
  "dashboard",
  "dashboardClient",
  "ownerEvidencePage",
  "ownerEvidenceClient",
  "settings",
  "settingsClient",
]) {
  scanForbidden({
    label: FILES[key],
    text: contents[key],
    patterns: [...FORBIDDEN_CONSUMER_PATTERNS, ...FORBIDDEN_SECRET_LIKE_PATTERNS],
    errors,
  })
}

const negativeSelfTests = args.selfTest
  ? [
      runNegativeMarkerSelfTest({
        id: "protected_owner_evidence_loader_required",
        label: FILES.ownerEvidencePage,
        text: contents.ownerEvidencePage,
        marker: "const consoleState = await getAdminOwnerEvidenceSection()",
      }),
    ]
  : []

for (const selfTest of negativeSelfTests) {
  if (!selfTest.passed) {
    errors.push(`Negative self-test failed: ${selfTest.id}. ${selfTest.reason}`)
  }
}

validateMarkers({
  label: FILES.packageJson,
  text: contents.packageJson,
  markers: ['"owner:evidence:check": "node scripts/check-owner-evidence-console.mjs"'],
  errors,
})

const result = {
  id: "OWNER-EVIDENCE-001",
  status: errors.length === 0 ? "ready_for_owner_evidence_console_use" : "failed",
  checkedAt: new Date().toISOString(),
  files: FILES,
  checkedRows: ["AUTH-005", "WORK-009", "OWNER-UI-REVIEW", "DATTR-024", "DEPLOY-002"],
  semanticConsumers: ["dashboard", "admin-owner-evidence", "settings"],
  negativeSelfTests,
  noSecretBoundary: [
    "Supabase URLs or keys",
    "database URLs or hosts",
    "cookies or tokens",
    "raw auth claims",
    "provider payloads",
    "raw generated report payload bodies",
  ],
  errors,
}

if (args.out) {
  const outputPath = path.resolve(ROOT, args.out)
  fs.mkdirSync(path.dirname(outputPath), { recursive: true })
  fs.writeFileSync(outputPath, `${JSON.stringify(result, null, 2)}\n`)
}

if (args.json) {
  console.log(JSON.stringify(result, null, 2))
} else {
  console.log(`Owner evidence console contract: ${result.status}`)
  console.log(`Checked rows: ${result.checkedRows.join(", ")}`)
  if (args.out) console.log(`Proof written: ${args.out}`)
}

if (errors.length > 0) {
  for (const error of errors) console.error(`- ${error}`)
  process.exit(1)
}
