#!/usr/bin/env node

import { mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"

const TASK_ID = "R2STORE-010"
const RESEARCH_PATH =
  "docs/07_research-and-design/RES-035_owneros-durable-multi-context-asset-grant-research.md"
const SCHEMA_REVIEW_PATH =
  "docs/02_architecture-and-rules/SCH-008_library-asset-context-grant-and-retention-schema-proposal.md"
const MIGRATION_REVIEW_PATH =
  "docs/02_architecture-and-rules/MIG-010_library-asset-context-grant-additive-migration-review.md"
const AUTHZ_PATH =
  "docs/02_architecture-and-rules/AUT-009_owneros-cross-surface-visibility-capability-contract.md"
const PRISMA_PATH = "prisma/schema.prisma"
const STORAGE_SERVICE_PATH = "src/lib/services/storage.service.ts"
const STORAGE_ACTION_PATH = "src/app/actions/storage.ts"
const PRESIGNER_PATH = "src/lib/storage/presigned-url.ts"
const PACKAGE_PATH = "package.json"
const BACKLOG_PATH = "docs/05_execution-plans/PLN-060_task-backlog.md"
const SPRINT_PATH = "docs/05_execution-plans/PLN-061_current-sprint.md"
const ACCEPTANCE_PATH = "docs/08_acceptance-and-qa/ACC-002_module-acceptance-criteria.md"
const TASKS_PATH = "tasks.md"

const PROPOSED_MODELS = [
  "FileAssetContextGrant",
  "MediaAssetContextGrant",
  "FileAssetOriginContext",
  "MediaAssetOriginContext",
]

const REQUIRED_RESEARCH_MARKERS = [
  "94/100 — High",
  "Local reconciliation",
  "Storage and lifecycle",
  "Relational integrity and negative proof",
  "signed URLs are bearer tokens",
  "NULLS NOT DISTINCT",
  "one bucket/object key per physical object",
  "at most 300 seconds",
  "no automatic-expiration rule",
  "R2STORE-011",
]

const REQUIRED_SCHEMA_MARKERS = [
  "HUMAN_REVIEW_REQUIRED",
  "PERSONAL_PRIVATE",
  "TEAM_PROJECT",
  "COMPANY_INTERNAL",
  "C_LEVEL",
  "`EXTERNAL_CLIENT` is deliberately absent",
  "onDelete: Restrict",
  "activeUntil",
  "contextLabel",
  "href",
  "NULLS NOT DISTINCT",
  "not_found_or_forbidden",
  "Cache-Control: no-store",
  "library.asset.download.denied",
]

const REQUIRED_MIGRATION_MARKERS = [
  "liveApplyAuthorized: false",
  "Backfill Plan",
  "Disposable Rehearsal",
  "Required Negative Proof",
  "Rollback And Forward-Fix",
  "ON DELETE RESTRICT",
  "NULLS NOT DISTINCT",
  "APPROVE_R2STORE_010_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION",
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
      console.log("Validate the R2STORE-010 proposal-only context grant and retention review")
      console.log("Usage: pnpm library:context-grant-schema-review:check [-- --out <path>]")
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
    issues.push({
      code: "FILE_MISSING",
      path,
      detail: error instanceof Error ? error.message : String(error),
    })
    return ""
  }
}

function requireMarkers(source, markers, path, issues) {
  for (const marker of markers) {
    if (!source.includes(marker)) issues.push({ code: "MARKER_MISSING", path, marker })
  }
}

function modelBlock(source, modelName) {
  const start = source.indexOf(`model ${modelName} {`)
  if (start < 0) return ""
  const nextModel = source.indexOf("\nmodel ", start + 1)
  return source.slice(start, nextModel < 0 ? source.length : nextModel)
}

async function buildProof() {
  const issues = []
  const [
    research,
    schemaReview,
    migrationReview,
    authz,
    prisma,
    storageService,
    storageAction,
    presigner,
    packageJson,
    backlog,
    sprint,
    acceptance,
    tasks,
  ] = await Promise.all([
    readText(RESEARCH_PATH, issues),
    readText(SCHEMA_REVIEW_PATH, issues),
    readText(MIGRATION_REVIEW_PATH, issues),
    readText(AUTHZ_PATH, issues),
    readText(PRISMA_PATH, issues),
    readText(STORAGE_SERVICE_PATH, issues),
    readText(STORAGE_ACTION_PATH, issues),
    readText(PRESIGNER_PATH, issues),
    readText(PACKAGE_PATH, issues),
    readText(BACKLOG_PATH, issues),
    readText(SPRINT_PATH, issues),
    readText(ACCEPTANCE_PATH, issues),
    readText(TASKS_PATH, issues),
  ])

  requireMarkers(research, REQUIRED_RESEARCH_MARKERS, RESEARCH_PATH, issues)
  requireMarkers(schemaReview, REQUIRED_SCHEMA_MARKERS, SCHEMA_REVIEW_PATH, issues)
  requireMarkers(schemaReview, PROPOSED_MODELS, SCHEMA_REVIEW_PATH, issues)
  requireMarkers(migrationReview, REQUIRED_MIGRATION_MARKERS, MIGRATION_REVIEW_PATH, issues)
  requireMarkers(authz, ["signed download", "externalRegisterable: false"], AUTHZ_PATH, issues)
  requireMarkers(packageJson, ['"library:context-grant-schema-review:check"'], PACKAGE_PATH, issues)

  for (const [path, source] of [
    [BACKLOG_PATH, backlog],
    [SPRINT_PATH, sprint],
    [ACCEPTANCE_PATH, acceptance],
    [TASKS_PATH, tasks],
  ]) {
    requireMarkers(source, [TASK_ID, "HUMAN_REVIEW_REQUIRED", "Gate A3"], path, issues)
  }

  requireMarkers(prisma, ["model FileAsset {", "model MediaAsset {"], PRISMA_PATH, issues)
  for (const model of PROPOSED_MODELS) {
    if (prisma.includes(`model ${model} {`)) {
      issues.push({ code: "PRISMA_PROPOSAL_APPLIED_WITHOUT_REVIEW", path: PRISMA_PATH, model })
    }
  }

  for (const assetModel of ["FileAsset", "MediaAsset"]) {
    const block = modelBlock(prisma, assetModel)
    if (block.includes("retentionState") || block.includes("activeUntil") || block.includes("archivedAt")) {
      issues.push({ code: "ASSET_RETENTION_PROPOSAL_APPLIED_WITHOUT_REVIEW", model: assetModel })
    }
  }

  const migrationRoots = ["prisma/migrations", "prisma/migration-drafts"]
  for (const root of migrationRoots) {
    try {
      const entries = await readdir(repoPath(root), { withFileTypes: true })
      const hits = entries
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .filter((name) => /r2store.?010|context.?grant|asset.?retention/i.test(name))
      if (hits.length > 0) issues.push({ code: "EXECUTABLE_MIGRATION_PRESENT", path: root, hits })
    } catch (error) {
      if (root === "prisma/migrations") {
        issues.push({
          code: "MIGRATION_ROOT_UNREADABLE",
          path: root,
          detail: error instanceof Error ? error.message : String(error),
        })
      }
    }
  }

  const downloadAuthorizationBeforePresign =
    storageAction.indexOf("getFileAssetForProfile") >= 0 &&
    storageAction.indexOf("getFileAssetForProfile") < storageAction.indexOf("createDownloadUrl") &&
    storageAction.indexOf("getMediaAssetForProfile") >= 0
  if (!downloadAuthorizationBeforePresign) {
    issues.push({ code: "CURRENT_OWNER_DOWNLOAD_ORDER_NOT_PROVEN", path: STORAGE_ACTION_PATH })
  }

  requireMarkers(storageService, ["ownerId: profileId", "deletedAt: null"], STORAGE_SERVICE_PATH, issues)
  requireMarkers(presigner, ["DOWNLOAD_URL_TTL_SECONDS = 300"], PRESIGNER_PATH, issues)

  const currentRuntimeRisks = {
    persistentMultiContextGrantsMissing: !prisma.includes("model FileAssetContextGrant"),
    retentionArchiveFieldsMissing:
      !modelBlock(prisma, "FileAsset").includes("retentionState") &&
      !modelBlock(prisma, "MediaAsset").includes("retentionState"),
    profileAssetCascadeDeleteStillPresent:
      modelBlock(prisma, "FileAsset").includes("onDelete: Cascade") &&
      modelBlock(prisma, "MediaAsset").includes("onDelete: Cascade"),
    resourceExistenceOrRawErrorLeakRisk:
      storageAction.includes("if (error instanceof UnauthorizedError) return error.message") &&
      storageAction.includes("if (error instanceof NotFoundError) return error.message") &&
      storageAction.includes("if (error instanceof Error) return error.message"),
  }

  return {
    taskId: TASK_ID,
    status: issues.length === 0 ? "PASS_PROPOSAL_READY_FOR_HUMAN_REVIEW" : "FAIL",
    generatedAt: new Date().toISOString(),
    proposalOnly: true,
    humanReviewRequired: true,
    proposedModelCount: PROPOSED_MODELS.length,
    proposedModels: PROPOSED_MODELS,
    activeRetentionDays: 180,
    automaticTerminalPurgeAllowed: false,
    downloadTtlSeconds: 300,
    prismaSchemaEdited: false,
    executableMigrationCreated: false,
    liveApplyAuthorized: false,
    configuredDatabaseWriteAuthorized: false,
    r2NetworkOrLifecycleMutationAuthorized: false,
    currentRuntimeRisks,
    gateA3Achieved: false,
    gateB3Achieved: false,
    gateC3Achieved: false,
    humanAcceptanceReady: false,
    gmailSendAttempted: false,
    nanda: {
      lifecycle: "internal_protected_asset_context_schema_review",
      externalRegisterable: false,
      externalAgentDatabaseAccess: false,
    },
    files: {
      research: RESEARCH_PATH,
      schemaReview: SCHEMA_REVIEW_PATH,
      migrationReview: MIGRATION_REVIEW_PATH,
    },
    approvalRequest: "APPROVE_R2STORE_010_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION",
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
