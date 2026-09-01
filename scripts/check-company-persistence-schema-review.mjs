#!/usr/bin/env node

import { mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"

const TASK_ID = "COMPANY-003"
const RESEARCH_PATH =
  "docs/07_research-and-design/RES-039_company-persistence-and-loop-252-maturity-research.md"
const SCHEMA_REVIEW_PATH =
  "docs/02_architecture-and-rules/SCH-009_company-record-publication-clearance-schema-proposal.md"
const MIGRATION_REVIEW_PATH =
  "docs/02_architecture-and-rules/MIG-011_company-record-additive-migration-review.md"
const READ_BFF_PATH = "src/lib/contracts/company-private-shared-read-bff.contract.ts"
const PRISMA_PATH = "prisma/schema.prisma"
const PACKAGE_PATH = "package.json"
const BACKLOG_PATH = "docs/05_execution-plans/PLN-060_task-backlog.md"
const SPRINT_PATH = "docs/05_execution-plans/PLN-061_current-sprint.md"
const ACCEPTANCE_PATH = "docs/08_acceptance-and-qa/ACC-002_module-acceptance-criteria.md"
const TASKS_PATH = "tasks.md"

const MODEL_REQUIREMENTS = {
  CompanyWorkspace: [
    "workspaceId",
    "@id",
    "humanApprovalRef",
    "auditEventId",
    "onDelete: Restrict",
    '@@map("company_workspaces")',
  ],
  CompanyRecord: [
    "ownerProfileId",
    "personalWorkspaceId",
    "companyWorkspaceId",
    "retentionStartedAt",
    "activeUntil",
    "currentVersionId",
    "fields: [id, currentVersionId]",
    "onDelete: Restrict",
    '@@map("company_records")',
  ],
  CompanyRecordVersion: [
    "derivedFromVersionId",
    "auditEventId",
    "sourceReferences",
    "@@id([recordId, id]",
    "@@unique([recordId, version]",
    "onDelete: Restrict",
    '@@map("company_record_versions")',
  ],
  CompanyPublication: [
    "proposedVersionId",
    "approvedVersionId",
    "proposalAuditEventId",
    "decisionAuditEventId",
    "fields: [recordId, proposedVersionId]",
    "fields: [recordId, approvedVersionId]",
    "humanApprovalRef",
    "onDelete: Restrict",
    '@@map("company_publications")',
  ],
  CompanyWorkspaceGrant: [
    "CompanyWorkspaceGrantKind",
    "CompanyWorkspaceGrantStatus",
    "grantAuditEventId",
    "revokeAuditEventId",
    "humanApprovalRef",
    "onDelete: Restrict",
    '@@map("company_workspace_grants")',
  ],
  CompanyRecordSourceReference: [
    "recordVersionId",
    "sourceAssetId",
    "sourceOwnerProfileId",
    "repackagingApprovalRef",
    "fields: [recordId, recordVersionId]",
    "onDelete: Restrict",
    '@@map("company_record_source_references")',
  ],
}

const REQUIRED_RESEARCH_MARKERS = [
  "95/100 — High",
  "RES-001 / RES-002 Cadence Review",
  "Local Product, BFF And Existing-Schema Fit",
  "Relational Integrity, Versioning And Retention",
  "Publication, C-level Authority, Audit And Recovery",
  "PostgreSQL constraints",
  "Prisma transactions",
  "APPROVE_COMPANY_003_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION",
  "externalRegisterable=false",
]

const REQUIRED_SCHEMA_MARKERS = [
  "HUMAN_REVIEW_REQUIRED",
  "Required scope XOR",
  "PERSONAL_PRIVATE",
  "COMPANY_INTERNAL",
  "C_LEVEL",
  "`EXTERNAL_CLIENT` is deliberately absent",
  "active_until = retention_started_at + interval '180 days'",
  "partial unique index",
  "ordinary Team Workspace must not silently become",
  "mutable current-state projection",
  "publication row itself is not called append-only",
  "last active workspace Owner",
  "not_found_or_forbidden",
  "formal_database",
  "reject Guest",
  "exact OperatingAuditEvent action-catalog and append-only-trigger fingerprint",
  "There is no automatic terminal deletion",
]

const REQUIRED_MIGRATION_MARKERS = [
  "liveApplyAuthorized: false",
  "No-Backfill Decision",
  "Owned Disposable Rehearsal",
  "Required Negative Proof",
  "Recovery, Rollback And Forward-Fix",
  "two Profiles and two workspaces",
  "ordinary non-Company Team Workspace",
  "cross-record publication version fails",
  "do not expand the OperatingAuditEvent action catalog",
  "APPROVE_COMPANY_003_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION",
  "does not authorize configured/production DB apply",
]

function parseArgs(argv) {
  const args = { out: null }
  const filtered = argv.filter((arg) => arg !== "--")
  for (let index = 0; index < filtered.length; index += 1) {
    const arg = filtered[index]
    if (arg === "--out") {
      const value = filtered[index + 1]
      if (!value || value.startsWith("--")) throw new Error("--out requires a file path")
      args.out = value
      index += 1
      continue
    }
    if (arg === "--help" || arg === "-h") {
      console.log("Validate the COMPANY-003 proposal-only schema and migration review packet")
      console.log("Usage: pnpm company:persistence-schema-review:check [-- --out <path>]")
      process.exit(0)
    }
    throw new Error(`Unknown argument: ${arg}`)
  }
  return args
}

const repoPath = (path) => resolve(process.cwd(), path)

async function readText(path, issues) {
  try {
    return await readFile(repoPath(path), "utf8")
  } catch (error) {
    issues.push({ code: "FILE_MISSING", path, detail: error instanceof Error ? error.message : String(error) })
    return ""
  }
}

function requireMarkers(source, markers, path, issues) {
  for (const marker of markers) {
    if (!source.includes(marker)) issues.push({ code: "MARKER_MISSING", path, marker })
  }
}

function modelBlock(source, model) {
  const marker = `model ${model} {`
  const start = source.indexOf(marker)
  if (start < 0) return null
  const end = source.indexOf("\n}", start)
  return end < 0 ? null : source.slice(start, end + 2)
}

function validatePacket(sources) {
  const issues = []
  requireMarkers(sources.research, REQUIRED_RESEARCH_MARKERS, RESEARCH_PATH, issues)
  requireMarkers(sources.schemaReview, REQUIRED_SCHEMA_MARKERS, SCHEMA_REVIEW_PATH, issues)
  requireMarkers(sources.migrationReview, REQUIRED_MIGRATION_MARKERS, MIGRATION_REVIEW_PATH, issues)
  requireMarkers(
    sources.readBff,
    ["COMPANY_INTERNAL", "C_LEVEL", "PERSONAL_PRIVATE", "defaultRepositoryEnabled: false"],
    READ_BFF_PATH,
    issues,
  )
  requireMarkers(sources.packageJson, ['"company:persistence-schema-review:check"'], PACKAGE_PATH, issues)

  for (const [model, fields] of Object.entries(MODEL_REQUIREMENTS)) {
    const block = modelBlock(sources.schemaReview, model)
    if (!block) {
      issues.push({ code: "PROPOSED_MODEL_BLOCK_MISSING", path: SCHEMA_REVIEW_PATH, model })
      continue
    }
    for (const field of fields) {
      if (!block.includes(field)) {
        issues.push({ code: "PROPOSED_MODEL_FIELD_MISSING", path: SCHEMA_REVIEW_PATH, model, field })
      }
    }
    if (block.includes("onDelete: Cascade")) {
      issues.push({ code: "PROPOSED_MODEL_CASCADE_FORBIDDEN", path: SCHEMA_REVIEW_PATH, model })
    }
  }

  const versionBlock = modelBlock(sources.schemaReview, "CompanyRecordVersion") ?? ""
  if (versionBlock.includes("isCurrent")) {
    issues.push({ code: "IMMUTABLE_VERSION_CURRENT_FLAG_FORBIDDEN", path: SCHEMA_REVIEW_PATH })
  }

  const proposedCode = Object.keys(MODEL_REQUIREMENTS)
    .map((model) => modelBlock(sources.schemaReview, model) ?? "")
    .join("\n")
  for (const forbidden of ["EXTERNAL_CLIENT", "projectId", "sourceCount", "FileAsset", "MediaAsset"]) {
    if (proposedCode.includes(forbidden)) {
      issues.push({ code: "PROPOSED_SCHEMA_FORBIDDEN_FIELD", path: SCHEMA_REVIEW_PATH, forbidden })
    }
  }

  for (const [path, source] of [
    [BACKLOG_PATH, sources.backlog],
    [SPRINT_PATH, sources.sprint],
    [ACCEPTANCE_PATH, sources.acceptance],
    [TASKS_PATH, sources.tasks],
  ]) {
    requireMarkers(source, [TASK_ID, "HUMAN_REVIEW_REQUIRED", "Gate A remains NOT_ACHIEVED"], path, issues)
  }

  for (const model of Object.keys(MODEL_REQUIREMENTS)) {
    if (sources.prismaSchema.includes(`model ${model} {`)) {
      issues.push({ code: "PRISMA_SCHEMA_APPLIED_WITHOUT_APPROVAL", path: PRISMA_PATH, model })
    }
  }
  return issues
}

function replaceModelBlock(source, model, mutate) {
  const block = modelBlock(source, model)
  if (!block) return source
  return source.replace(block, mutate(block))
}

function runSelfTests(sources) {
  const mutations = [
    ["missing-model-block", (value) => replaceModelBlock(value, "CompanyWorkspace", () => "")],
    ["restrict-weakened", (value) => replaceModelBlock(value, "CompanyRecord", (block) => block.replace("onDelete: Restrict", "onDelete: Cascade"))],
    ["retention-base-removed", (value) => replaceModelBlock(value, "CompanyRecord", (block) => block.replace(/\n\s*retentionStartedAt[^\n]*/, ""))],
    ["immutable-current-flag-added", (value) => replaceModelBlock(value, "CompanyRecordVersion", (block) => block.replace("  version", "  isCurrent Boolean\n  version"))],
    ["publication-approval-ref-removed", (value) => replaceModelBlock(value, "CompanyPublication", (block) => block.replace(/\n\s*humanApprovalRef[^\n]*/, ""))],
    ["project-field-added", (value) => replaceModelBlock(value, "CompanyRecordSourceReference", (block) => block.replace("  sourceAssetId", "  projectId String?\n  sourceAssetId"))],
    ["external-client-added", (value) => replaceModelBlock(value, "CompanyRecord", (block) => block.replace("  visibility", "  EXTERNAL_CLIENT String?\n  visibility"))],
    ["source-count-added", (value) => replaceModelBlock(value, "CompanyRecord", (block) => block.replace("  recordType", "  sourceCount Int\n  recordType"))],
  ]

  const cases = mutations.map(([id, mutate]) => {
    const issues = validatePacket({ ...sources, schemaReview: mutate(sources.schemaReview) })
    return { id, status: issues.length > 0 ? "PASS" : "FAIL" }
  })

  const approvalIssues = validatePacket({
    ...sources,
    migrationReview: sources.migrationReview.replaceAll(
      "APPROVE_COMPANY_003_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION",
      "REMOVED_APPROVAL_PHRASE",
    ),
  })
  cases.push({ id: "approval-phrase-removed", status: approvalIssues.length > 0 ? "PASS" : "FAIL" })

  const auditIssues = validatePacket({
    ...sources,
    schemaReview: sources.schemaReview.replace(
      "exact OperatingAuditEvent action-catalog and append-only-trigger fingerprint",
      "generic audit readiness",
    ),
  })
  cases.push({ id: "audit-fingerprint-weakened", status: auditIssues.length > 0 ? "PASS" : "FAIL" })
  return cases
}

async function buildProof() {
  const readIssues = []
  const values = await Promise.all([
    readText(RESEARCH_PATH, readIssues),
    readText(SCHEMA_REVIEW_PATH, readIssues),
    readText(MIGRATION_REVIEW_PATH, readIssues),
    readText(READ_BFF_PATH, readIssues),
    readText(PRISMA_PATH, readIssues),
    readText(PACKAGE_PATH, readIssues),
    readText(BACKLOG_PATH, readIssues),
    readText(SPRINT_PATH, readIssues),
    readText(ACCEPTANCE_PATH, readIssues),
    readText(TASKS_PATH, readIssues),
  ])
  const keys = [
    "research",
    "schemaReview",
    "migrationReview",
    "readBff",
    "prismaSchema",
    "packageJson",
    "backlog",
    "sprint",
    "acceptance",
    "tasks",
  ]
  const sources = Object.fromEntries(keys.map((key, index) => [key, values[index]]))
  const issues = [...readIssues, ...validatePacket(sources)]
  const selfTests = runSelfTests(sources)
  for (const test of selfTests) {
    if (test.status !== "PASS") issues.push({ code: "NEGATIVE_SELF_TEST_FAILED", id: test.id })
  }

  for (const root of ["prisma/migrations", "prisma/migration-drafts"]) {
    try {
      const entries = await readdir(repoPath(root), { withFileTypes: true })
      const hits = entries
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .filter((name) => /company.?record|company.?003/i.test(name))
      if (hits.length > 0) issues.push({ code: "EXECUTABLE_COMPANY_MIGRATION_PRESENT", path: root, hits })
    } catch (error) {
      if (root === "prisma/migrations") {
        issues.push({ code: "MIGRATION_ROOT_UNREADABLE", path: root, detail: error instanceof Error ? error.message : String(error) })
      }
    }
  }

  return {
    taskId: TASK_ID,
    status: issues.length === 0 ? "PASS_PROPOSAL_READY_FOR_HUMAN_REVIEW" : "FAIL",
    generatedAt: new Date().toISOString(),
    proposalOnly: true,
    humanReviewRequired: true,
    proposedModelCount: Object.keys(MODEL_REQUIREMENTS).length,
    negativeSelfTestsPassed: selfTests.filter((test) => test.status === "PASS").length,
    negativeSelfTestsTotal: selfTests.length,
    selfTests,
    prismaSchemaEdited: false,
    executableMigrationCreated: false,
    liveApplyAuthorized: false,
    configuredDatabaseWriteAuthorized: false,
    productionDatabaseWriteAuthorized: false,
    visibilityScopes: ["PERSONAL_PRIVATE", "COMPANY_INTERNAL", "C_LEVEL"],
    activeRetentionDays: 180,
    terminalPurgeDefined: false,
    publicationWriteEnabled: false,
    cLevelGrantWriteEnabled: false,
    gateAStatus: "NOT_ACHIEVED",
    gateBStatus: "NOT_ACHIEVED",
    gateCStatus: "NOT_ACHIEVED",
    gmailStatus: "NOT_TRIGGERED",
    nanda: { applies: false, externalRegisterable: false, externalAgentDatabaseAccess: false },
    approvalRequest: "APPROVE_COMPANY_003_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION",
    files: { research: RESEARCH_PATH, schemaReview: SCHEMA_REVIEW_PATH, migrationReview: MIGRATION_REVIEW_PATH },
    issues,
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const proof = await buildProof()
  if (args.out) {
    await mkdir(dirname(repoPath(args.out)), { recursive: true })
    await writeFile(repoPath(args.out), `${JSON.stringify(proof, null, 2)}\n`)
  }
  console.log(JSON.stringify(proof, null, 2))
  process.exitCode = proof.status.startsWith("PASS") ? 0 : 1
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
