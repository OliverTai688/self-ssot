#!/usr/bin/env node

import { mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"

const TASK_ID = "AIINPUT-CONN-005"
const RESEARCH_PATH =
  "docs/07_research-and-design/RES-041_source-connection-persistence-and-loop-261-maturity-research.md"
const SCHEMA_PATH =
  "docs/02_architecture-and-rules/SCH-010_source-provider-account-and-connection-persistence-schema-proposal.md"
const AUTH_PATH =
  "docs/02_architecture-and-rules/AUT-010_source-provider-account-and-connection-authorization-contract.md"
const MIGRATION_PATH =
  "docs/02_architecture-and-rules/MIG-012_source-provider-account-additive-migration-review.md"
const PRISMA_PATH = "prisma/schema.prisma"
const SERVICE_PATH = "src/lib/services/ai-input-source-workflow.service.ts"
const CONNECTOR_GATE_PATH =
  "src/lib/contracts/ai-input-source-workflow-connector-runtime-approval.contract.ts"
const PACKAGE_PATH = "package.json"
const BACKLOG_PATH = "docs/05_execution-plans/PLN-060_task-backlog.md"
const SPRINT_PATH = "docs/05_execution-plans/PLN-061_current-sprint.md"
const ACCEPTANCE_PATH = "docs/08_acceptance-and-qa/ACC-002_module-acceptance-criteria.md"
const TASKS_PATH = "tasks.md"

const APPROVAL_PHRASE = "APPROVE_AIINPUT_CONN_005_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION"
const PROPOSED_MODELS = [
  "SourceProviderAccount",
  "SourceCredentialBinding",
  "SourceConnection",
  "SourceConnectionScopeVersion",
  "SourceConnectionPolicyVersion",
  "SourceSyncCursor",
  "SourceConnectionRunEvidence",
]
const NEW_MODELS = PROPOSED_MODELS.filter((model) => model !== "SourceConnection")

const MODEL_REQUIREMENTS = {
  SourceProviderAccount: [
    "ownerId",
    "providerSubjectHash",
    "grantedScopesDigest",
    "retentionStartedAt",
    "activeUntil",
    "archiveReason",
    "onDelete: Restrict",
    '@@map("source_provider_accounts")',
  ],
  SourceCredentialBinding: [
    "providerAccountId",
    "fields: [ownerId, providerAccountId]",
    "references: [ownerId, id]",
    "credentialRef",
    "credentialRefDigest",
    "SourceCredentialBindingStatus",
    "auditRef",
    "onDelete: Restrict",
    '@@map("source_credential_bindings")',
  ],
  SourceConnection: [
    "providerAccountId",
    "fields: [ownerId, provider, providerAccountId]",
    "lifecycleStatus",
    "healthStatus",
    "currentScopeVersion",
    "fields: [id, currentScopeVersion]",
    "activeScopeFingerprintHash",
    "currentPolicyVersion",
    "fields: [id, currentPolicyVersion]",
    "retentionStartedAt",
    "activeUntil",
    "COMPATIBILITY_ONLY_READ_ONLY",
    "legacyInputMode",
    "legacyLastSyncAt",
    "legacyNextSyncAt",
    "legacyRetentionClass",
    "legacyRedactionVersion",
    "assets         SourceAsset[]",
    "workflowRuns   AIWorkflowRun[]",
    "@@unique([ownerId, id]",
    "onDelete: Restrict",
    '@@map("source_connections")',
  ],
  SourceConnectionScopeVersion: [
    "sourceConnectionId",
    "fields: [ownerId, sourceConnectionId]",
    "references: [ownerId, id]",
    "scopeEnvelopeRef",
    "scopeFingerprintHash",
    "redactedScopeLabel",
    "approvedByProfileId",
    "approvalRef",
    "@@unique([sourceConnectionId, version]",
    "onDelete: Restrict",
    '@@map("source_connection_scope_versions")',
  ],
  SourceConnectionPolicyVersion: [
    "sourceConnectionId",
    "fields: [ownerId, sourceConnectionId]",
    "references: [ownerId, id]",
    "retentionDays",
    "@default(180)",
    "validatedPolicy",
    "approvedByProfileId",
    "approvalRef",
    "@@unique([sourceConnectionId, version]",
    "onDelete: Restrict",
    '@@map("source_connection_policy_versions")',
  ],
  SourceSyncCursor: [
    "sourceConnectionId",
    "fields: [ownerId, sourceConnectionId]",
    "references: [ownerId, id]",
    "SourceSyncCursorKind",
    "cursorRef",
    "cursorDigest",
    "resetRequiredAt",
    "@@unique([sourceConnectionId, cursorKind]",
    "onDelete: Restrict",
    '@@map("source_sync_cursors")',
  ],
  SourceConnectionRunEvidence: [
    "sourceConnectionId",
    "fields: [ownerId, sourceConnectionId]",
    "references: [ownerId, id]",
    "scopeVersion",
    "fields: [sourceConnectionId, scopeVersion]",
    "policyVersion",
    "fields: [sourceConnectionId, policyVersion]",
    "idempotencyKeyHash",
    "providerEventKeyHash",
    "cursorBeforeDigest",
    "cursorAfterDigest",
    "proofRef",
    "auditRef",
    "onDelete: Restrict",
    '@@map("source_connection_run_evidence")',
  ],
}

const MODEL_FIELD_PATTERNS = {
  SourceProviderAccount: [
    /^\s*providerSubjectHash\s+String\b/m,
    /^\s*retentionStartedAt\s+DateTime\b/m,
  ],
  SourceCredentialBinding: [
    /^\s*credentialRef\s+String\b/m,
    /^\s*credentialRefDigest\s+String\b/m,
  ],
  SourceConnection: [
    /^\s*providerAccountId\s+String\?/m,
    /^\s*currentScopeVersion\s+Int\?/m,
    /^\s*currentPolicyVersion\s+Int\?/m,
    /^\s*retentionStartedAt\s+DateTime\b/m,
  ],
  SourceConnectionScopeVersion: [
    /^\s*scopeEnvelopeRef\s+String\b/m,
    /^\s*scopeFingerprintHash\s+String\b/m,
  ],
  SourceConnectionPolicyVersion: [
    /^\s*retentionDays\s+Int\b/m,
    /^\s*validatedPolicy\s+Json\b/m,
  ],
  SourceSyncCursor: [/^\s*cursorRef\s+String\b/m, /^\s*cursorDigest\s+String\b/m],
  SourceConnectionRunEvidence: [
    /^\s*idempotencyKeyHash\s+String\b/m,
    /^\s*auditRef\s+String\b/m,
  ],
}

const REQUIRED_RESEARCH_MARKERS = [
  "Round 1 — Local data and migration archaeology",
  "Round 2 — OAuth, account identity and provider cursors",
  "Round 3 — Authorization, RLS, retention and operational recovery",
  "20260722084811_add_file_media_assets",
  "activeUntil = retentionStartedAt + interval '180 days'",
  "APPROVE_AIINPUT_CONN_005_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION",
  "externalRegisterable: false",
  "RFC 9700",
  "Gmail users.history.list",
  "LINE webhook signature verification",
  "Prisma baselining",
]

const REQUIRED_SCHEMA_MARKERS = [
  "HUMAN_REVIEW_REQUIRED",
  "proposalOnly: true",
  "prismaSchemaEdited: false",
  "configuredDatabaseWriteAllowed: false",
  "providerRuntimeAllowed: false",
  "source_provider_accounts_active_identity_unique",
  "source_credential_bindings_active_account_unique",
  "source_connections_active_scope_unique",
  "source_connections_account_provider_xor_check",
  "source_connections_active_until_check",
  "source_provider_accounts_active_until_check",
  "source_connection_scope_versions_approver_is_owner_check",
  "source_connection_policy_versions_approver_is_owner_check",
  "active_until = retention_started_at + interval '180 days'",
  "All new foreign keys use `ON DELETE RESTRICT`",
  "`GOOGLE_DOCS` must not be removed or renamed",
  "There is no terminal delete or purge",
  APPROVAL_PHRASE,
]

const REQUIRED_AUTH_MARKERS = [
  "requireUser() first",
  "not_found_or_forbidden",
  "PERSONAL_PRIVATE",
  "identityStrategySelected: false",
  "rlsPolicyApplyAllowed: false",
  "server-generated hashes",
  "fixed DTO",
  "externalAgentDatabaseAccess: false",
  "externalRegisterable: false",
  "auth failure occurs before clock, parsing, repository, provider, audit or write",
]

const REQUIRED_MIGRATION_MARKERS = [
  "liveApplyAuthorized: false",
  "configuredDatabaseReadAuthorized: false",
  "automaticBackfillAuthorized: false",
  "terminalPurgeAuthorized: false",
  "Path A — self-created disposable database",
  "Path B — valuable/configured database",
  "Expand → Reconcile → Enforce → Contract",
  "LEGACY_GOOGLE_DOCS_EXACT_DRIVE_PROVENANCE",
  "OWNER_REVIEW_REQUIRED",
  "ambiguous refs/metadata receive no automatic backfill",
  "feature-disable and forward-fix",
  APPROVAL_PHRASE,
  "does not authorize configured/production DB read/write or apply",
]

const FORBIDDEN_SCHEMA_FIELDS = [
  "accessToken",
  "refreshToken",
  "authorizationCode",
  "botToken",
  "channelSecret",
  "webhookSecret",
  "clientSecret",
  "rawPayload",
  "rawCursor",
  "nativeProviderId",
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
      console.log("Validate the AIINPUT-CONN-005 proposal-only persistence review packet")
      console.log("Usage: pnpm ai-input:connection-persistence-schema-review:check [-- --out <path>]")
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

function modelBlock(source, model) {
  const marker = `model ${model} {`
  const start = source.indexOf(marker)
  if (start < 0) return null
  const end = source.indexOf("\n}", start)
  return end < 0 ? null : source.slice(start, end + 2)
}

function enumBlock(source, enumName) {
  const marker = `enum ${enumName} {`
  const start = source.indexOf(marker)
  if (start < 0) return null
  const end = source.indexOf("\n}", start)
  return end < 0 ? null : source.slice(start, end + 2)
}

function replaceModelBlock(source, model, mutate) {
  const block = modelBlock(source, model)
  return block ? source.replace(block, mutate(block)) : source
}

function validatePacket(sources) {
  const issues = []
  requireMarkers(sources.research, REQUIRED_RESEARCH_MARKERS, RESEARCH_PATH, issues)
  requireMarkers(sources.schema, REQUIRED_SCHEMA_MARKERS, SCHEMA_PATH, issues)
  requireMarkers(sources.auth, REQUIRED_AUTH_MARKERS, AUTH_PATH, issues)
  requireMarkers(sources.migration, REQUIRED_MIGRATION_MARKERS, MIGRATION_PATH, issues)
  requireMarkers(
    sources.packageJson,
    ['"ai-input:connection-persistence-schema-review:check"'],
    PACKAGE_PATH,
    issues,
  )
  requireMarkers(
    sources.service,
    [
      "runtimeDbReadEnabled: false",
      "runtimeDbWriteEnabled: false",
      "connectorRuntimeAllowed: false",
      "externalRegisterable: false",
    ],
    SERVICE_PATH,
    issues,
  )
  requireMarkers(
    sources.connectorGate,
    [
      "connectorRuntimeAllowed: false",
      "databaseReadAllowed: false",
      "databaseWriteAllowed: false",
      "externalRegisterable: false",
    ],
    CONNECTOR_GATE_PATH,
    issues,
  )

  for (const enumName of [
    "SourceProviderAccountStatus",
    "SourceCredentialBindingStatus",
    "SourceConnectionLifecycleStatus",
    "SourceConnectionHealthStatus",
    "SourceConnectionArchiveReason",
    "SourceSyncCursorKind",
    "SourceConnectionRunOperation",
    "SourceConnectionRunStatus",
  ]) {
    if (!enumBlock(sources.schema, enumName)) {
      issues.push({ code: "PROPOSED_ENUM_BLOCK_MISSING", path: SCHEMA_PATH, enumName })
    }
  }

  for (const [model, fields] of Object.entries(MODEL_REQUIREMENTS)) {
    const block = modelBlock(sources.schema, model)
    if (!block) {
      issues.push({ code: "PROPOSED_MODEL_BLOCK_MISSING", path: SCHEMA_PATH, model })
      continue
    }
    for (const field of fields) {
      if (!block.includes(field)) {
        issues.push({ code: "PROPOSED_MODEL_FIELD_MISSING", path: SCHEMA_PATH, model, field })
      }
    }
    for (const pattern of MODEL_FIELD_PATTERNS[model] ?? []) {
      if (!pattern.test(block)) {
        issues.push({
          code: "PROPOSED_MODEL_EXACT_FIELD_MISSING",
          path: SCHEMA_PATH,
          model,
          pattern: pattern.source,
        })
      }
    }
    for (const forbidden of ["onDelete: Cascade", "onDelete: SetNull"]) {
      if (block.includes(forbidden)) {
        issues.push({ code: "UNSAFE_DELETE_BEHAVIOR", path: SCHEMA_PATH, model, forbidden })
      }
    }
  }

  const proposedCode = PROPOSED_MODELS.map((model) => modelBlock(sources.schema, model) ?? "").join("\n")
  for (const forbidden of FORBIDDEN_SCHEMA_FIELDS) {
    const fieldPattern = new RegExp(`\\b${forbidden}\\b`)
    if (fieldPattern.test(proposedCode)) {
      issues.push({ code: "RAW_SECRET_OR_PROVIDER_FIELD_FORBIDDEN", path: SCHEMA_PATH, forbidden })
    }
  }

  const providerEnum = enumBlock(sources.prisma, "SourceProvider") ?? ""
  if (!providerEnum.includes("GOOGLE_DOCS")) {
    issues.push({ code: "LEGACY_GOOGLE_DOCS_ENUM_REMOVED", path: PRISMA_PATH })
  }

  for (const model of NEW_MODELS) {
    if (sources.prisma.includes(`model ${model} {`)) {
      issues.push({ code: "PRISMA_PROPOSAL_APPLIED_WITHOUT_APPROVAL", path: PRISMA_PATH, model })
    }
  }
  const currentConnection = modelBlock(sources.prisma, "SourceConnection") ?? ""
  for (const field of [
    "providerAccountId",
    "lifecycleStatus",
    "currentScopeVersion",
    "currentPolicyVersion",
    "retentionStartedAt",
  ]) {
    if (currentConnection.includes(field)) {
      issues.push({ code: "EVOLVED_CONNECTION_APPLIED_WITHOUT_APPROVAL", path: PRISMA_PATH, field })
    }
  }

  for (const [path, source] of [
    [BACKLOG_PATH, sources.backlog],
    [SPRINT_PATH, sources.sprint],
    [ACCEPTANCE_PATH, sources.acceptance],
    [TASKS_PATH, sources.tasks],
  ]) {
    requireMarkers(
      source,
      [TASK_ID, "HUMAN_REVIEW_REQUIRED", "Gate A7", "Gate C1/C2/C3", APPROVAL_PHRASE],
      path,
      issues,
    )
  }

  return issues
}

function runSelfTests(sources) {
  const cases = []
  const schemaMutations = [
    ["missing-account-model", (value) => replaceModelBlock(value, "SourceProviderAccount", () => "")],
    [
      "missing-credential-ref",
      (value) =>
        replaceModelBlock(value, "SourceCredentialBinding", (block) =>
          block.replace(/^\s*credentialRef\s+String.*$/m, ""),
        ),
    ],
    [
      "cascade-added",
      (value) =>
        replaceModelBlock(value, "SourceConnection", (block) =>
          block.replace("onDelete: Restrict", "onDelete: Cascade"),
        ),
    ],
    [
      "set-null-added",
      (value) =>
        replaceModelBlock(value, "SourceSyncCursor", (block) =>
          block.replace("onDelete: Restrict", "onDelete: SetNull"),
        ),
    ],
    [
      "raw-refresh-token-added",
      (value) =>
        replaceModelBlock(value, "SourceCredentialBinding", (block) =>
          block.replace("  version", "  refreshToken String\n  version"),
        ),
    ],
    [
      "legacy-column-compatibility-removed",
      (value) =>
        replaceModelBlock(value, "SourceConnection", (block) =>
          block.replace(/^\s*legacyInputMode.*$/m, ""),
        ),
    ],
    [
      "cross-owner-child-fk-weakened",
      (value) =>
        replaceModelBlock(value, "SourceCredentialBinding", (block) =>
          block.replace("fields: [ownerId, providerAccountId]", "fields: [providerAccountId]"),
        ),
    ],
    [
      "same-connection-scope-pointer-removed",
      (value) =>
        replaceModelBlock(value, "SourceConnection", (block) =>
          block.replace("fields: [id, currentScopeVersion]", "fields: [currentScopeVersion]"),
        ),
    ],
    [
      "same-connection-run-policy-removed",
      (value) =>
        replaceModelBlock(value, "SourceConnectionRunEvidence", (block) =>
          block.replace("fields: [sourceConnectionId, policyVersion]", "fields: [policyVersion]"),
        ),
    ],
    [
      "retention-base-removed",
      (value) =>
        replaceModelBlock(value, "SourceConnection", (block) =>
          block.replace(/^\s*retentionStartedAt.*$/m, ""),
        ),
    ],
    [
      "active-account-unique-removed",
      (value) => value.replace("source_provider_accounts_active_identity_unique", "removed_index"),
    ],
    [
      "provider-account-xor-removed",
      (value) => value.replace("source_connections_account_provider_xor_check", "removed_check"),
    ],
    [
      "terminal-delete-introduced",
      (value) => value.replace("There is no terminal delete or purge", "Terminal delete is allowed"),
    ],
  ]

  for (const [id, mutate] of schemaMutations) {
    const issues = validatePacket({ ...sources, schema: mutate(sources.schema) })
    cases.push({ id, status: issues.length > 0 ? "PASS" : "FAIL" })
  }

  const approvalIssues = validatePacket({
    ...sources,
    research: sources.research.replaceAll(APPROVAL_PHRASE, "REMOVED_APPROVAL_PHRASE"),
    schema: sources.schema.replaceAll(APPROVAL_PHRASE, "REMOVED_APPROVAL_PHRASE"),
    migration: sources.migration.replaceAll(APPROVAL_PHRASE, "REMOVED_APPROVAL_PHRASE"),
  })
  cases.push({ id: "approval-phrase-removed", status: approvalIssues.length > 0 ? "PASS" : "FAIL" })

  const authIssues = validatePacket({
    ...sources,
    auth: sources.auth.replace("requireUser() first", "validate request first"),
  })
  cases.push({ id: "auth-first-weakened", status: authIssues.length > 0 ? "PASS" : "FAIL" })

  const rlsIssues = validatePacket({
    ...sources,
    auth: sources.auth.replace("rlsPolicyApplyAllowed: false", "rlsPolicyApplyAllowed: true"),
  })
  cases.push({ id: "rls-apply-enabled", status: rlsIssues.length > 0 ? "PASS" : "FAIL" })

  const nandaIssues = validatePacket({
    ...sources,
    auth: sources.auth.replaceAll("externalRegisterable: false", "externalRegisterable: true"),
  })
  cases.push({ id: "external-registration-enabled", status: nandaIssues.length > 0 ? "PASS" : "FAIL" })

  return cases
}

async function buildProof() {
  const readIssues = []
  const paths = [
    RESEARCH_PATH,
    SCHEMA_PATH,
    AUTH_PATH,
    MIGRATION_PATH,
    PRISMA_PATH,
    SERVICE_PATH,
    CONNECTOR_GATE_PATH,
    PACKAGE_PATH,
    BACKLOG_PATH,
    SPRINT_PATH,
    ACCEPTANCE_PATH,
    TASKS_PATH,
  ]
  const values = await Promise.all(paths.map((path) => readText(path, readIssues)))
  const keys = [
    "research",
    "schema",
    "auth",
    "migration",
    "prisma",
    "service",
    "connectorGate",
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
        .filter((name) => /aiinput.?conn.?005|source.?provider.?account/i.test(name))
      if (hits.length > 0) {
        issues.push({ code: "EXECUTABLE_AIINPUT_CONN_005_MIGRATION_PRESENT", path: root, hits })
      }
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

  return {
    taskId: TASK_ID,
    status: issues.length === 0 ? "PASS_PROPOSAL_READY_FOR_HUMAN_REVIEW" : "FAIL",
    generatedAt: new Date().toISOString(),
    proposalOnly: true,
    humanReviewRequired: true,
    proposedModelCount: PROPOSED_MODELS.length,
    proposedModels: PROPOSED_MODELS,
    negativeSelfTestsPassed: selfTests.filter((test) => test.status === "PASS").length,
    negativeSelfTestsTotal: selfTests.length,
    selfTests,
    currentSourceWorkflowTablesAlreadyExist: true,
    accidentalMigrationId: "20260722084811_add_file_media_assets",
    activeRetentionDays: 180,
    terminalPurgeAllowed: false,
    prismaSchemaEdited: false,
    executableMigrationCreated: false,
    configuredDatabaseReadAuthorized: false,
    configuredDatabaseWriteAuthorized: false,
    providerRuntimeAuthorized: false,
    credentialWriteAuthorized: false,
    rlsPolicyApplyAuthorized: false,
    gateA7Achieved: false,
    gateC1Achieved: false,
    gateC2Achieved: false,
    gateC3Achieved: false,
    humanAcceptanceReady: false,
    gmailSendAttempted: false,
    nanda: {
      applies: true,
      lifecycle: "governance_schema_auth_review",
      endpoints: [],
      externalAgentDatabaseAccess: false,
      externalRegisterable: false,
      registrationStatus: "not-registered",
    },
    approvalRequest: APPROVAL_PHRASE,
    files: {
      research: RESEARCH_PATH,
      schema: SCHEMA_PATH,
      authorization: AUTH_PATH,
      migration: MIGRATION_PATH,
    },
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
