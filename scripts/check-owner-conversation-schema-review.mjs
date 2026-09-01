#!/usr/bin/env node

import { mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"

const TASK_ID = "OWNEROS-002C"
const RESEARCH_PATH =
  "docs/07_research-and-design/RES-029_owner-conversation-persistence-and-loop-230-gap-research.md"
const SCHEMA_REVIEW_PATH =
  "docs/02_architecture-and-rules/SCH-007_owner-conversation-persistence-schema-proposal.md"
const MIGRATION_REVIEW_PATH =
  "docs/02_architecture-and-rules/MIG-009_owner-conversation-additive-migration-review.md"
const PRISMA_SCHEMA_PATH = "prisma/schema.prisma"
const PACKAGE_PATH = "package.json"
const BACKLOG_PATH = "docs/05_execution-plans/PLN-060_task-backlog.md"
const SPRINT_PATH = "docs/05_execution-plans/PLN-061_current-sprint.md"
const ACCEPTANCE_PATH = "docs/08_acceptance-and-qa/ACC-002_module-acceptance-criteria.md"
const TASKS_PATH = "tasks.md"

const REQUIRED_MODELS = [
  "OwnerConversation",
  "OwnerConversationMessage",
  "OwnerContextPackage",
  "OwnerContextReference",
  "OwnerContextResolutionCheck",
  "OwnerInboxReturnPath",
]

const REQUIRED_RESEARCH_MARKERS = [
  "Whole-Site Gap Review",
  "Frontstage",
  "Member / owner settings",
  "Admin / operator",
  "Backend / BFF",
  "Module operating surfaces",
  "AI agent workspaces",
  "Agent API / CLI",
  "Multi-agent coordination",
  "NANDA readiness",
  "Prisma expand-and-contract data migration guide",
  "PostgreSQL constraints",
  "Supabase Row Level Security",
]

const REQUIRED_SCHEMA_MARKERS = [
  "HUMAN_REVIEW_REQUIRED",
  "PERSONAL_PRIVATE",
  "activeUntil = createdAt + 180 days",
  "user-facing deletion cannot cascade",
  "OperatingAuditEvent",
  "not_found_or_forbidden",
  "externalRegisterable=false",
  "External agents never receive database access",
]

const REQUIRED_MIGRATION_MARKERS = [
  "liveApplyAuthorized: false",
  "No-Backfill Decision",
  "Disposable Rehearsal",
  "Rollback / Forward-Fix",
  "Required Negative Proof",
  "APPROVE_OWNEROS_002C_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION",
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
      console.log("Validate the OWNEROS-002C proposal-only schema and migration review packet")
      console.log("Usage: pnpm owner:conversation-schema-review:check [-- --out <path>]")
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

async function buildProof() {
  const issues = []
  const [research, schemaReview, migrationReview, prismaSchema, packageJson, backlog, sprint, acceptance, tasks] =
    await Promise.all([
      readText(RESEARCH_PATH, issues),
      readText(SCHEMA_REVIEW_PATH, issues),
      readText(MIGRATION_REVIEW_PATH, issues),
      readText(PRISMA_SCHEMA_PATH, issues),
      readText(PACKAGE_PATH, issues),
      readText(BACKLOG_PATH, issues),
      readText(SPRINT_PATH, issues),
      readText(ACCEPTANCE_PATH, issues),
      readText(TASKS_PATH, issues),
    ])

  requireMarkers(research, REQUIRED_RESEARCH_MARKERS, RESEARCH_PATH, issues)
  requireMarkers(schemaReview, REQUIRED_SCHEMA_MARKERS, SCHEMA_REVIEW_PATH, issues)
  requireMarkers(schemaReview, REQUIRED_MODELS, SCHEMA_REVIEW_PATH, issues)
  requireMarkers(migrationReview, REQUIRED_MIGRATION_MARKERS, MIGRATION_REVIEW_PATH, issues)

  for (const [path, source] of [
    [BACKLOG_PATH, backlog],
    [SPRINT_PATH, sprint],
    [ACCEPTANCE_PATH, acceptance],
    [TASKS_PATH, tasks],
  ]) {
    requireMarkers(source, [TASK_ID, "HUMAN_REVIEW_REQUIRED", "Gate A remains NOT_ACHIEVED"], path, issues)
  }

  requireMarkers(packageJson, ['"owner:conversation-schema-review:check"'], PACKAGE_PATH, issues)

  for (const model of REQUIRED_MODELS) {
    if (prismaSchema.includes(`model ${model} {`)) {
      issues.push({ code: "PRISMA_SCHEMA_APPLIED_WITHOUT_REVIEW", path: PRISMA_SCHEMA_PATH, model })
    }
  }

  const migrationRoots = ["prisma/migrations", "prisma/migration-drafts"]
  for (const root of migrationRoots) {
    try {
      const entries = await readdir(repoPath(root), { withFileTypes: true })
      const hits = entries
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .filter((name) => /owner.?conversation|owneros.?002c/i.test(name))
      if (hits.length > 0) issues.push({ code: "EXECUTABLE_MIGRATION_PRESENT", path: root, hits })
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
    prismaSchemaEdited: false,
    executableMigrationCreated: false,
    liveApplyAuthorized: false,
    configuredDatabaseWriteAuthorized: false,
    productionDatabaseWriteAuthorized: false,
    firstVisibility: "PERSONAL_PRIVATE",
    activeRetentionDays: 180,
    terminalPurgeDefined: false,
    gateAStatus: "NOT_ACHIEVED",
    gateBStatus: "NOT_ACHIEVED",
    gateCStatus: "NOT_ACHIEVED",
    nanda: {
      lifecycle: "internal_protected_persistence_review",
      externalRegisterable: false,
      externalAgentDatabaseAccess: false,
    },
    files: { research: RESEARCH_PATH, schemaReview: SCHEMA_REVIEW_PATH, migrationReview: MIGRATION_REVIEW_PATH },
    requiredModelCount: REQUIRED_MODELS.length,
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
