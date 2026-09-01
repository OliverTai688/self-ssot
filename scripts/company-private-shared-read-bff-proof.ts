import assert from "node:assert/strict"
import { readFile, writeFile } from "node:fs/promises"
import { resolve } from "node:path"

import {
  COMPANY_PRIVATE_SHARED_READ_HARDENING_TASK_ID,
  type CompanyPrivateSharedReadDependencies,
  type CompanyPrivateSharedReadRawRecord,
  type CompanyPrivateSharedReadRepository,
  type CompanyPrivateSharedReadRequest,
  type CompanyReadVisibility,
} from "../src/lib/contracts/company-private-shared-read-bff.contract"
import {
  CompanyPrivateSharedReadUnauthorizedError,
  createCompanyPrivateSharedReadBff,
  createDisabledCompanyPrivateSharedReadRepository,
} from "../src/lib/services/company-private-shared-read-bff.service"

const NOW = new Date("2026-09-01T13:20:00.000Z")
const OWNER_ID = "profile-owner-250"
const OTHER_PROFILE_ID = "profile-other-250"
const PERSONAL_WORKSPACE_ID = "workspace-personal-250"
const COMPANY_WORKSPACE_ID = "workspace-company-250"
const OTHER_WORKSPACE_ID = "workspace-other-250"
const RESTRICTED_BODY = "COMPANY_RESTRICTED_BODY_MUST_NOT_LEAK_250"
const OWNER_NOTES = "COMPANY_OWNER_NOTES_MUST_NOT_LEAK_250"

type ProofCase = {
  id: string
  status: "PASS"
  expected: string
}

const proofCases: ProofCase[] = []

async function proofCase(
  id: string,
  expected: string,
  run: () => Promise<void> | void,
) {
  await run()
  proofCases.push({ id, status: "PASS", expected })
}

function companyContext(input: {
  profileId?: string
  workspaceId?: string
  role?: "OWNER" | "ADMIN" | "MEMBER" | "GUEST"
  membershipStatus?: "ACTIVE" | "SUSPENDED" | "LEFT" | "REMOVED"
} = {}) {
  const profileId = input.profileId ?? OWNER_ID
  const workspaceId = input.workspaceId ?? COMPANY_WORKSPACE_ID
  return {
    identity: { profileId },
    workspace: {
      id: workspaceId,
      status: "ACTIVE" as const,
      defaultProjectRole: "VIEWER" as const,
    },
    membership: {
      id: `membership-${profileId}-${workspaceId}`,
      workspaceId,
      profileId,
      role: input.role ?? ("OWNER" as const),
      status: input.membershipStatus ?? ("ACTIVE" as const),
    },
  }
}

function recordFixture(input: {
  id: string
  visibility: CompanyReadVisibility
  title?: string
  updatedAtIso?: string
  publication?: "NOT_APPLICABLE" | "PRIVATE_DRAFT" | "PROPOSED" | "APPROVED"
  ownerProfileId?: string | null
  personalWorkspaceId?: string | null
  workspaceId?: string | null
  companyWorkspaceContext?: ReturnType<typeof companyContext> | null
  cLevelClearance?: CompanyPrivateSharedReadRawRecord["cLevelClearance"]
  state?: "ACTIVE" | "ARCHIVED" | "DELETED"
  activeUntilIso?: string
  archivedAtIso?: string | null
  resourceType?: "company_record" | "work_record"
  recordId?: string
  lane?: CompanyPrivateSharedReadRawRecord["record"]["lane"]
  summary?: string
  status?: string
  sourceCount?: number
}): CompanyPrivateSharedReadRawRecord {
  const personal = input.visibility === "PERSONAL_PRIVATE"
  const cLevel = input.visibility === "C_LEVEL"
  return {
    resource: {
      resourceId: input.id,
      resourceType: input.resourceType ?? "company_record",
      visibility: input.visibility,
      state: input.state ?? "ACTIVE",
      ownerProfileId: input.ownerProfileId === undefined
        ? personal
          ? OWNER_ID
          : null
        : input.ownerProfileId,
      personalWorkspaceId: input.personalWorkspaceId === undefined
        ? personal
          ? PERSONAL_WORKSPACE_ID
          : null
        : input.personalWorkspaceId,
      workspaceId: input.workspaceId === undefined
        ? personal
          ? null
          : COMPANY_WORKSPACE_ID
        : input.workspaceId,
      projectId: null,
      companyPublicationState:
        input.publication ?? (personal ? "NOT_APPLICABLE" : "APPROVED"),
    },
    companyWorkspaceContext:
      input.companyWorkspaceContext === undefined
        ? personal
          ? null
          : companyContext()
        : input.companyWorkspaceContext,
    cLevelClearance:
      input.cLevelClearance === undefined
        ? cLevel
          ? {
              profileId: OWNER_ID,
              workspaceId: COMPANY_WORKSPACE_ID,
              status: "ACTIVE",
              grantedByAuthority: "COMPANY_OWNER",
            }
          : null
        : input.cLevelClearance,
    record: {
      id: input.recordId ?? input.id,
      type: personal ? "STRATEGY_NOTE" : "COMPANY_KNOWLEDGE",
      lane: input.lane ?? (personal ? "PRIVATE_THINKING" : "FORMAL_KNOWLEDGE"),
      title: input.title ?? `Authorized ${input.visibility} title`,
      summary: input.summary ?? `Authorized ${input.visibility} summary`,
      status: input.status ?? "ACTIVE",
      sourceCount: input.sourceCount ?? 1,
      activeUntilIso: input.activeUntilIso ?? "2027-02-28T11:10:00.000Z",
      archivedAtIso: input.archivedAtIso ?? null,
      updatedAtIso: input.updatedAtIso ?? "2026-09-01T10:00:00.000Z",
      restrictedBody: RESTRICTED_BODY,
      ownerNotes: OWNER_NOTES,
    },
  }
}

function readyRepository(
  records: readonly CompanyPrivateSharedReadRawRecord[],
  personalWorkspaceId = PERSONAL_WORKSPACE_ID,
): CompanyPrivateSharedReadRepository {
  return {
    mode: "disposable_fixture",
    load: async () => ({ state: "ready", personalWorkspaceId, records }),
  }
}

function dependencies(
  repository: CompanyPrivateSharedReadRepository,
  overrides: Partial<CompanyPrivateSharedReadDependencies> = {},
): CompanyPrivateSharedReadDependencies {
  return {
    executionMode: "disposable_fixture",
    resolveUser: async () => ({ id: OWNER_ID }),
    repository,
    now: () => NOW,
    ...overrides,
  }
}

async function runFixture(
  records: readonly CompanyPrivateSharedReadRawRecord[],
  request: CompanyPrivateSharedReadRequest = {},
) {
  return createCompanyPrivateSharedReadBff(dependencies(readyRepository(records)))(request)
}

async function main() {
  await proofCase(
    "default-runtime-is-explicitly-unavailable",
    "The production composition has no hidden Company mock or persistence fallback.",
    async () => {
      const result = await createCompanyPrivateSharedReadBff(
        dependencies(createDisabledCompanyPrivateSharedReadRepository(), {
          executionMode: "protected_runtime_disabled",
        }),
      )()
      assert.equal(result.state, "unavailable")
      assert.equal(result.dataMode, "no_formal_persistence")
      assert.equal(result.mockFallbackUsed, false)
      assert.equal(result.configuredDatabaseRead, false)
      assert.equal(result.configuredDatabaseReadAttempted, false)
      assert.equal(result.configuredDatabaseReadSucceeded, false)
    },
  )

  await proofCase(
    "formal-database-mode-mismatch-stops-before-load",
    "A formal repository cannot run unless both execution and repository modes explicitly select formal_database.",
    async () => {
      let repositoryCalls = 0
      const repository: CompanyPrivateSharedReadRepository = {
        mode: "formal_database",
        load: async () => {
          repositoryCalls += 1
          return { state: "ready", personalWorkspaceId: PERSONAL_WORKSPACE_ID, records: [] }
        },
      }
      const result = await createCompanyPrivateSharedReadBff(
        dependencies(repository, { executionMode: "protected_runtime_disabled" }),
      )()
      assert.equal(result.state, "failure_safe")
      assert.equal(result.dataMode, "no_formal_persistence")
      assert.equal(result.configuredDatabaseReadAttempted, false)
      assert.equal(repositoryCalls, 0)
    },
  )

  await proofCase(
    "formal-database-contract-simulation-is-truthful",
    "An explicitly injected formal adapter can report an attempted and successful configured read without enabling the product default.",
    async () => {
      const repository: CompanyPrivateSharedReadRepository = {
        mode: "formal_database",
        load: async () => ({
          state: "ready",
          personalWorkspaceId: PERSONAL_WORKSPACE_ID,
          records: [recordFixture({ id: "formal-contract-254", visibility: "PERSONAL_PRIVATE" })],
        }),
      }
      const result = await createCompanyPrivateSharedReadBff(
        dependencies(repository, { executionMode: "formal_database" }),
      )()
      assert.equal(result.state, "ready")
      assert.equal(result.dataMode, "formal_database")
      assert.equal(result.configuredDatabaseRead, true)
      assert.equal(result.configuredDatabaseReadAttempted, true)
      assert.equal(result.configuredDatabaseReadSucceeded, true)
      assert.equal(result.configuredDatabaseWrite, false)
    },
  )

  await proofCase(
    "formal-database-contract-failure-is-truthful",
    "A failing injected formal adapter reports an attempted but unsuccessful configured read and hides the raw error.",
    async () => {
      const repository: CompanyPrivateSharedReadRepository = {
        mode: "formal_database",
        load: async () => {
          throw new Error("FORMAL_DATABASE_SECRET_FAILURE_254")
        },
      }
      const result = await createCompanyPrivateSharedReadBff(
        dependencies(repository, { executionMode: "formal_database" }),
      )()
      assert.equal(result.state, "failure_safe")
      assert.equal(result.dataMode, "formal_database")
      assert.equal(result.configuredDatabaseRead, false)
      assert.equal(result.configuredDatabaseReadAttempted, true)
      assert.equal(result.configuredDatabaseReadSucceeded, false)
      assert(!JSON.stringify(result).includes("FORMAL_DATABASE_SECRET_FAILURE_254"))
    },
  )

  await proofCase(
    "authentication-precedes-repository",
    "A missing identity stops before the Company repository is called.",
    async () => {
      let repositoryCalls = 0
      const repository: CompanyPrivateSharedReadRepository = {
        mode: "disposable_fixture",
        load: async () => {
          repositoryCalls += 1
          return { state: "ready", personalWorkspaceId: PERSONAL_WORKSPACE_ID, records: [] }
        },
      }
      const run = createCompanyPrivateSharedReadBff(
        dependencies(repository, {
          resolveUser: async () => {
            throw new Error("unauthorized")
          },
        }),
      )
      await assert.rejects(run(), CompanyPrivateSharedReadUnauthorizedError)
      assert.equal(repositoryCalls, 0)
    },
  )

  await proofCase(
    "blank-identity-is-refused",
    "A malformed authenticated identity is refused before loading Company data.",
    async () => {
      let repositoryCalls = 0
      const repository: CompanyPrivateSharedReadRepository = {
        mode: "disposable_fixture",
        load: async () => {
          repositoryCalls += 1
          return { state: "ready", personalWorkspaceId: PERSONAL_WORKSPACE_ID, records: [] }
        },
      }
      const run = createCompanyPrivateSharedReadBff(
        dependencies(repository, { resolveUser: async () => ({ id: " " }) }),
      )
      await assert.rejects(run(), CompanyPrivateSharedReadUnauthorizedError)
      assert.equal(repositoryCalls, 0)
    },
  )

  await proofCase(
    "invalid-selectors-do-not-load",
    "Blank ids and out-of-range limits fail safely without a repository read.",
    async () => {
      let repositoryCalls = 0
      const repository: CompanyPrivateSharedReadRepository = {
        mode: "disposable_fixture",
        load: async () => {
          repositoryCalls += 1
          return { state: "ready", personalWorkspaceId: PERSONAL_WORKSPACE_ID, records: [] }
        },
      }
      const run = createCompanyPrivateSharedReadBff(dependencies(repository))
      assert.equal((await run({ recordId: " " })).state, "invalid_request")
      assert.equal((await run({ limit: 51 })).state, "invalid_request")
      assert.equal((await run({ limit: 0 })).state, "invalid_request")
      assert.equal(repositoryCalls, 0)
    },
  )

  await proofCase(
    "three-authorized-lanes-map-after-authz",
    "Personal Private, approved Company Internal and C-level rows map only after their own authorization checks.",
    async () => {
      const result = await runFixture([
        recordFixture({ id: "private-250", visibility: "PERSONAL_PRIVATE" }),
        recordFixture({ id: "internal-250", visibility: "COMPANY_INTERNAL" }),
        recordFixture({ id: "clevel-250", visibility: "C_LEVEL" }),
      ])
      assert.equal(result.state, "ready")
      assert.deepEqual(
        new Set(result.records.map((record) => record.visibility)),
        new Set(["PERSONAL_PRIVATE", "COMPANY_INTERNAL", "C_LEVEL"]),
      )
      assert(result.records.every((record) => record.humanAuthorized))
    },
  )

  await proofCase(
    "active-member-can-read-approved-company-knowledge",
    "An active Company Member may read approved Company Internal knowledge.",
    async () => {
      const result = await runFixture([
        recordFixture({
          id: "member-internal-250",
          visibility: "COMPANY_INTERNAL",
          companyWorkspaceContext: companyContext({ role: "MEMBER" }),
        }),
      ])
      assert.equal(result.records.length, 1)
    },
  )

  await proofCase(
    "visibility-filter-is-post-authorization",
    "A visibility selector narrows already-authorized rows and grants no authority.",
    async () => {
      const result = await runFixture(
        [
          recordFixture({ id: "private-filter-250", visibility: "PERSONAL_PRIVATE" }),
          recordFixture({ id: "internal-filter-250", visibility: "COMPANY_INTERNAL" }),
        ],
        { visibility: "COMPANY_INTERNAL" },
      )
      assert.deepEqual(result.records.map((record) => record.id), ["internal-filter-250"])
    },
  )

  await proofCase(
    "limit-and-sort-apply-to-authorized-rows",
    "Authorized rows are sorted by update time and capped at the bounded request limit.",
    async () => {
      const result = await runFixture(
        [
          recordFixture({ id: "older-250", visibility: "PERSONAL_PRIVATE", updatedAtIso: "2026-08-30T10:00:00.000Z" }),
          recordFixture({ id: "newer-250", visibility: "PERSONAL_PRIVATE", updatedAtIso: "2026-09-01T10:30:00.000Z" }),
        ],
        { limit: 1 },
      )
      assert.deepEqual(result.records.map((record) => record.id), ["newer-250"])
    },
  )

  const hiddenListCases: Array<{
    id: string
    expected: string
    record: CompanyPrivateSharedReadRawRecord
  }> = [
    {
      id: "cross-owner-personal-is-hidden",
      expected: "A second Profile cannot read the owner's private Company thinking.",
      record: recordFixture({ id: "cross-owner-250", visibility: "PERSONAL_PRIVATE", ownerProfileId: OTHER_PROFILE_ID }),
    },
    {
      id: "cross-personal-workspace-is-hidden",
      expected: "A guessed Personal Workspace does not authorize private Company thinking.",
      record: recordFixture({ id: "cross-personal-workspace-250", visibility: "PERSONAL_PRIVATE", personalWorkspaceId: OTHER_WORKSPACE_ID }),
    },
    {
      id: "private-draft-company-record-is-hidden",
      expected: "A private draft does not become Company-readable truth.",
      record: recordFixture({ id: "private-draft-250", visibility: "COMPANY_INTERNAL", publication: "PRIVATE_DRAFT" }),
    },
    {
      id: "proposed-company-record-is-hidden",
      expected: "A proposed Company record remains hidden until formal publication approval.",
      record: recordFixture({ id: "proposed-250", visibility: "COMPANY_INTERNAL", publication: "PROPOSED" }),
    },
    {
      id: "missing-company-membership-is-hidden",
      expected: "Company Internal data requires a server-loaded membership.",
      record: recordFixture({ id: "missing-membership-250", visibility: "COMPANY_INTERNAL", companyWorkspaceContext: null }),
    },
    {
      id: "inactive-company-membership-is-hidden",
      expected: "A suspended Company membership grants no read.",
      record: recordFixture({ id: "inactive-membership-250", visibility: "COMPANY_INTERNAL", companyWorkspaceContext: companyContext({ membershipStatus: "SUSPENDED" }) }),
    },
    {
      id: "guest-company-internal-is-hidden",
      expected: "An active Team Guest is not a Company member for Company Internal reads.",
      record: recordFixture({ id: "guest-internal-254", visibility: "COMPANY_INTERNAL", companyWorkspaceContext: companyContext({ role: "GUEST" }) }),
    },
    {
      id: "guest-clevel-is-hidden",
      expected: "An active Team Guest cannot read C-level content even with an otherwise active clearance.",
      record: recordFixture({ id: "guest-clevel-254", visibility: "C_LEVEL", companyWorkspaceContext: companyContext({ role: "GUEST" }) }),
    },
    {
      id: "cross-profile-membership-is-hidden",
      expected: "A membership for another Profile grants no read.",
      record: recordFixture({ id: "cross-profile-membership-250", visibility: "COMPANY_INTERNAL", companyWorkspaceContext: companyContext({ profileId: OTHER_PROFILE_ID }) }),
    },
    {
      id: "cross-workspace-membership-is-hidden",
      expected: "A membership for another Company Workspace grants no read.",
      record: recordFixture({ id: "cross-workspace-membership-250", visibility: "COMPANY_INTERNAL", companyWorkspaceContext: companyContext({ workspaceId: OTHER_WORKSPACE_ID }) }),
    },
    {
      id: "missing-clevel-clearance-is-hidden",
      expected: "C-level content requires explicit clearance.",
      record: recordFixture({ id: "missing-clevel-250", visibility: "C_LEVEL", cLevelClearance: null }),
    },
    {
      id: "revoked-clevel-clearance-is-hidden",
      expected: "Revoked C-level clearance grants no read.",
      record: recordFixture({ id: "revoked-clevel-250", visibility: "C_LEVEL", cLevelClearance: { profileId: OWNER_ID, workspaceId: COMPANY_WORKSPACE_ID, status: "REVOKED", grantedByAuthority: "COMPANY_OWNER" } }),
    },
    {
      id: "cross-profile-clevel-clearance-is-hidden",
      expected: "Another Profile's C-level clearance grants no read.",
      record: recordFixture({ id: "cross-profile-clevel-250", visibility: "C_LEVEL", cLevelClearance: { profileId: OTHER_PROFILE_ID, workspaceId: COMPANY_WORKSPACE_ID, status: "ACTIVE", grantedByAuthority: "COMPANY_OWNER" } }),
    },
    {
      id: "cross-workspace-clevel-clearance-is-hidden",
      expected: "C-level clearance is exact-workspace scoped.",
      record: recordFixture({ id: "cross-workspace-clevel-250", visibility: "C_LEVEL", cLevelClearance: { profileId: OWNER_ID, workspaceId: OTHER_WORKSPACE_ID, status: "ACTIVE", grantedByAuthority: "COMPANY_OWNER" } }),
    },
    {
      id: "unapproved-clevel-record-is-hidden",
      expected: "C-level classification does not bypass formal publication approval.",
      record: recordFixture({ id: "unapproved-clevel-250", visibility: "C_LEVEL", publication: "PROPOSED" }),
    },
    {
      id: "archived-resource-is-hidden",
      expected: "Archived Company data is absent from the active read BFF.",
      record: recordFixture({ id: "archived-resource-250", visibility: "PERSONAL_PRIVATE", state: "ARCHIVED" }),
    },
    {
      id: "expired-active-window-is-hidden",
      expected: "Rows outside the 180-day active window require a separate archive surface.",
      record: recordFixture({ id: "expired-active-250", visibility: "PERSONAL_PRIVATE", activeUntilIso: "2026-09-01T11:09:59.000Z" }),
    },
    {
      id: "archived-timestamp-is-hidden",
      expected: "An archived timestamp cannot coexist with an active Company read.",
      record: recordFixture({ id: "archived-at-250", visibility: "PERSONAL_PRIVATE", archivedAtIso: "2026-09-01T10:00:00.000Z" }),
    },
    {
      id: "wrong-resource-type-is-hidden",
      expected: "The Company BFF accepts only company_record resources.",
      record: recordFixture({ id: "wrong-resource-type-250", visibility: "PERSONAL_PRIVATE", resourceType: "work_record" }),
    },
    {
      id: "record-resource-mismatch-is-hidden",
      expected: "Repository record and visibility resource ids must match.",
      record: recordFixture({ id: "resource-id-250", recordId: "record-id-250", visibility: "PERSONAL_PRIVATE" }),
    },
    {
      id: "private-lane-visibility-mismatch-is-hidden",
      expected: "Private thinking must remain Personal Private.",
      record: recordFixture({ id: "private-lane-mismatch-250", visibility: "COMPANY_INTERNAL", lane: "PRIVATE_THINKING" }),
    },
    {
      id: "formal-lane-personal-mismatch-is-hidden",
      expected: "Formal knowledge cannot masquerade as Personal Private data.",
      record: recordFixture({ id: "formal-lane-mismatch-250", visibility: "PERSONAL_PRIVATE", lane: "FORMAL_KNOWLEDGE" }),
    },
    {
      id: "malformed-title-is-hidden",
      expected: "Malformed presentation data does not cross the DTO boundary.",
      record: recordFixture({ id: "blank-title-250", visibility: "PERSONAL_PRIVATE", title: " " }),
    },
    {
      id: "invalid-source-count-is-hidden",
      expected: "Invalid source metadata does not cross the DTO boundary.",
      record: recordFixture({ id: "negative-source-count-250", visibility: "PERSONAL_PRIVATE", sourceCount: -1 }),
    },
  ]

  for (const hidden of hiddenListCases) {
    await proofCase(hidden.id, hidden.expected, async () => {
      const result = await runFixture([hidden.record])
      assert.equal(result.state, "empty")
      assert.equal(result.records.length, 0)
      const serialized = JSON.stringify(result)
      assert(!serialized.includes(hidden.record.resource.resourceId))
      assert(!serialized.includes(RESTRICTED_BODY))
      assert(!serialized.includes(OWNER_NOTES))
    })
  }

  await proofCase(
    "targeted-unauthorized-read-coalesces",
    "A targeted unauthorized id returns not-found-or-forbidden without identity or content leakage.",
    async () => {
      const record = recordFixture({ id: "target-cross-owner-250", visibility: "PERSONAL_PRIVATE", ownerProfileId: OTHER_PROFILE_ID })
      const result = await runFixture([record], { recordId: record.resource.resourceId })
      assert.equal(result.state, "not_found_or_forbidden")
      assert.equal(result.records.length, 0)
      const serialized = JSON.stringify(result)
      assert(!serialized.includes(record.resource.resourceId))
      assert(!serialized.includes(OTHER_PROFILE_ID))
    },
  )

  await proofCase(
    "missing-targeted-read-coalesces",
    "A missing id uses the same not-found-or-forbidden response as a denied id.",
    async () => {
      const result = await runFixture([], { recordId: "missing-record-250" })
      assert.equal(result.state, "not_found_or_forbidden")
      assert.equal(result.records.length, 0)
    },
  )

  await proofCase(
    "repository-failure-is-safe",
    "Repository errors become a temporary safe state without raw error details.",
    async () => {
      const repository: CompanyPrivateSharedReadRepository = {
        mode: "disposable_fixture",
        load: async () => {
          throw new Error("DATABASE_SECRET_CONNECTION_FAILURE_250")
        },
      }
      const result = await createCompanyPrivateSharedReadBff(dependencies(repository))()
      assert.equal(result.state, "failure_safe")
      assert(!JSON.stringify(result).includes("DATABASE_SECRET_CONNECTION_FAILURE_250"))
    },
  )

  await proofCase(
    "missing-personal-workspace-is-safe",
    "A malformed repository identity context returns a safe failure and no rows.",
    async () => {
      const result = await createCompanyPrivateSharedReadBff(
        dependencies(readyRepository([
          recordFixture({ id: "ready-but-no-workspace-250", visibility: "PERSONAL_PRIVATE" }),
        ], " ")),
      )()
      assert.equal(result.state, "failure_safe")
      assert.equal(result.records.length, 0)
    },
  )

  await proofCase(
    "contract-service-have-no-prisma-or-configured-db-import",
    "The BFF contract and service expose only injected repository semantics and import neither Prisma nor configured database/env clients.",
    async () => {
      const paths = [
        "src/lib/contracts/company-private-shared-read-bff.contract.ts",
        "src/lib/services/company-private-shared-read-bff.service.ts",
      ]
      const source = (
        await Promise.all(paths.map((path) => readFile(resolve(path), "utf8")))
      ).join("\n")
      assert.doesNotMatch(source, /@prisma\/client|prisma\/client|DATABASE_URL|process\.env|from\s+["'][^"']*(?:db|database)\.[^"']*["']/)
    },
  )

  await proofCase(
    "dto-and-audit-omit-restricted-fields",
    "Authorized UI fields may render, but restricted bodies, owner notes, raw identity and secrets never enter the DTO or audit.",
    async () => {
      const record = recordFixture({ id: "safe-dto-250", visibility: "PERSONAL_PRIVATE", title: "Authorized visible title", summary: "Authorized visible summary" })
      const result = await runFixture([record])
      assert.equal(result.records.length, 1)
      const serialized = JSON.stringify(result)
      assert(serialized.includes("Authorized visible title"))
      assert(serialized.includes("Authorized visible summary"))
      assert(!serialized.includes(RESTRICTED_BODY))
      assert(!serialized.includes(OWNER_NOTES))
      assert(!serialized.includes(OWNER_ID))
      const audit = JSON.stringify(result.audit)
      assert(!audit.includes("Authorized visible title"))
      assert(!audit.includes("Authorized visible summary"))
      assert.equal(result.publicOutput, false)
      assert.equal(result.externalAgentDatabaseAccess, false)
      assert.equal(result.externalRegisterable, false)
    },
  )

  const output = {
    schemaVersion: 1,
    taskId: COMPANY_PRIVATE_SHARED_READ_HARDENING_TASK_ID,
    status: "PASS",
    recordedAt: NOW.toISOString(),
    casesPassed: proofCases.length,
    casesTotal: proofCases.length,
    positiveOrCompositionCases: 10,
    negativeOrFailureCases: proofCases.length - 10,
    formalDatabaseContractSimulation: true,
    configuredDatabaseReadPerformedByProof: false,
    configuredDatabaseWrite: false,
    schemaOrMigrationChanged: false,
    productUiChanged: false,
    companyPublicationWrite: false,
    cLevelClearanceWrite: false,
    publicOutput: false,
    externalAgentDatabaseAccess: false,
    externalRegisterable: false,
    gateA4Achieved: false,
    cases: proofCases,
  }

  const outIndex = process.argv.indexOf("--out")
  if (outIndex >= 0) {
    const outputPath = process.argv[outIndex + 1]
    if (!outputPath) throw new Error("--out requires a path")
    await writeFile(resolve(outputPath), `${JSON.stringify(output, null, 2)}\n`, "utf8")
  }

  console.log(JSON.stringify(output, null, 2))
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
