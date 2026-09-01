import assert from "node:assert/strict"
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"

import type {
  LibraryAssetContextDownloadResult,
  LibraryAssetContextRepository,
  LibraryAssetContextResolutionRecord,
  LibraryAssetFixturePresigner,
  LibraryAssetKind,
} from "../src/lib/contracts/library-asset-context-resolver.contract"
import {
  createExistingOwnerScopedAssetLookup,
  createLibraryAssetContextDownloadResolver,
} from "../src/lib/services/library-asset-context-resolver.service"

const NOW = new Date("2026-09-01T07:00:00.000Z")
const OWNER_PROFILE = "profile_owner"
const OTHER_PROFILE = "profile_other"
const PERSONAL_WORKSPACE = "personal_workspace_owner"
const OTHER_PERSONAL_WORKSPACE = "personal_workspace_other"
const TEAM_WORKSPACE = "team_workspace_alpha"
const OTHER_TEAM_WORKSPACE = "team_workspace_beta"
const PROJECT = "project_alpha"
const OTHER_PROJECT = "project_beta"
const FILE_ASSET_ID = "11111111-1111-4111-8111-111111111111"
const MEDIA_ASSET_ID = "22222222-2222-4222-8222-222222222222"
const PERSONAL_GRANT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1"
const TEAM_GRANT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2"
const COMPANY_GRANT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3"
const C_LEVEL_GRANT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4"
const MEDIA_GRANT_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1"
const BUCKET = "fixture-private-bucket"
const FILE_OBJECT_KEY = "profiles/owner/file/singular-object.pdf"
const MEDIA_OBJECT_KEY = "profiles/owner/media/singular-object.mp4"

type CaseResult = {
  id: string
  status: string
  failureCode: string | null
  presignCallCount: number
}

function cloneRecord(record: LibraryAssetContextResolutionRecord) {
  return structuredClone(record)
}

function sharedWorkspaceContext(profileId = OWNER_PROFILE, workspaceId = TEAM_WORKSPACE) {
  return {
    identity: { profileId },
    workspace: {
      id: workspaceId,
      status: "ACTIVE" as const,
      defaultProjectRole: "VIEWER" as const,
    },
    membership: {
      id: `membership_${profileId}_${workspaceId}`,
      workspaceId,
      profileId,
      role: "MEMBER" as const,
      status: "ACTIVE" as const,
    },
  }
}

function personalRecord(
  assetKind: LibraryAssetKind = "FILE",
): LibraryAssetContextResolutionRecord {
  const media = assetKind === "MEDIA"
  return {
    identity: {
      profileId: OWNER_PROFILE,
      personalWorkspaceId: PERSONAL_WORKSPACE,
    },
    asset: {
      assetKind,
      assetId: media ? MEDIA_ASSET_ID : FILE_ASSET_ID,
      ownerProfileId: OWNER_PROFILE,
      bucket: BUCKET,
      objectKey: media ? MEDIA_OBJECT_KEY : FILE_OBJECT_KEY,
      state: "ACTIVE" as const,
      scanStatus: "PASSED" as const,
      activeUntilIso: "2027-02-28T07:00:00.000Z",
    },
    grant: {
      grantId: media ? MEDIA_GRANT_ID : PERSONAL_GRANT_ID,
      assetKind,
      assetId: media ? MEDIA_ASSET_ID : FILE_ASSET_ID,
      status: "ACTIVE" as const,
      visibility: "PERSONAL_PRIVATE" as const,
      ownerProfileId: OWNER_PROFILE,
      personalWorkspaceId: PERSONAL_WORKSPACE,
      workspaceId: null,
      projectId: null,
      companyPublicationState: "NOT_APPLICABLE" as const,
    },
    teamProjectContext: null,
    companyWorkspaceContext: null,
    cLevelClearance: null,
  } satisfies LibraryAssetContextResolutionRecord
}

function teamRecord(assetKind: LibraryAssetKind = "FILE") {
  const record = personalRecord(assetKind)
  const context = sharedWorkspaceContext()
  record.grant = {
    ...record.grant,
    grantId: assetKind === "FILE" ? TEAM_GRANT_ID : MEDIA_GRANT_ID,
    visibility: "TEAM_PROJECT",
    ownerProfileId: null,
    personalWorkspaceId: null,
    workspaceId: TEAM_WORKSPACE,
    projectId: PROJECT,
  }
  record.teamProjectContext = {
    ...context,
    project: {
      id: PROJECT,
      workspaceId: TEAM_WORKSPACE,
      status: "ACTIVE",
      accessMode: "WORKSPACE_VISIBLE",
    },
    directGrant: null,
  }
  return record
}

function companyRecord() {
  const record = personalRecord()
  record.grant = {
    ...record.grant,
    grantId: COMPANY_GRANT_ID,
    visibility: "COMPANY_INTERNAL",
    ownerProfileId: null,
    personalWorkspaceId: null,
    workspaceId: TEAM_WORKSPACE,
    projectId: null,
    companyPublicationState: "APPROVED",
  }
  record.companyWorkspaceContext = sharedWorkspaceContext()
  return record
}

function cLevelRecord() {
  const record = personalRecord()
  record.grant = {
    ...record.grant,
    grantId: C_LEVEL_GRANT_ID,
    visibility: "C_LEVEL",
    ownerProfileId: null,
    personalWorkspaceId: null,
    workspaceId: TEAM_WORKSPACE,
    projectId: null,
  }
  record.companyWorkspaceContext = sharedWorkspaceContext()
  record.cLevelClearance = {
    profileId: OWNER_PROFILE,
    workspaceId: TEAM_WORKSPACE,
    status: "ACTIVE",
    grantedByAuthority: "COMPANY_OWNER",
  }
  return record
}

function selectorFor(record: LibraryAssetContextResolutionRecord) {
  return {
    assetKind: record.asset.assetKind,
    assetId: record.asset.assetId,
    grantId: record.grant.grantId,
  }
}

async function runCase({
  id,
  record = personalRecord(),
  repositoryStatus = "found",
  repositoryThrows = false,
  userProfileId = OWNER_PROFILE,
  selector = selectorFor(record),
  mutate,
  presignerThrows = false,
  presignerUrl = "https://fixture.invalid/download/receipt",
  presignerTtl = 300,
  expectedStatus,
  expectedFailure,
  expectedPresignCalls,
  expectedRepositoryCalls = 1,
}: {
  id: string
  record?: LibraryAssetContextResolutionRecord
  repositoryStatus?: "found" | "not_found" | "unavailable"
  repositoryThrows?: boolean
  userProfileId?: string
  selector?: ReturnType<typeof selectorFor>
  mutate?: (record: LibraryAssetContextResolutionRecord) => void
  presignerThrows?: boolean
  presignerUrl?: string
  presignerTtl?: number
  expectedStatus: LibraryAssetContextDownloadResult["status"]
  expectedFailure: LibraryAssetContextDownloadResult["failureCode"]
  expectedPresignCalls: number
  expectedRepositoryCalls?: number
}) {
  const candidate = cloneRecord(record)
  mutate?.(candidate)
  const repositoryCalls: Array<{
    authenticatedProfileId: string
    selector: ReturnType<typeof selectorFor>
  }> = []
  const presignerCalls: Array<{
    bucket: string
    objectKey: string
    expiresInSeconds: 300
  }> = []

  const repository: LibraryAssetContextRepository = {
    mode: "disposable_fixture",
    configuredDatabaseReadEnabled: false,
    async loadBySelector(input) {
      repositoryCalls.push(input)
      if (repositoryThrows) throw new Error("raw repository secret should not escape")
      if (repositoryStatus === "not_found") return { status: "not_found" }
      if (repositoryStatus === "unavailable") {
        return { status: "unavailable", reasonCode: "repository_unavailable" }
      }
      return { status: "found", record: candidate }
    },
  }

  const presigner: LibraryAssetFixturePresigner = {
    mode: "disposable_fixture",
    networkEnabled: false,
    async createDownloadUrl(input) {
      presignerCalls.push(input)
      if (presignerThrows) throw new Error("raw provider failure should not escape")
      return { downloadUrl: presignerUrl, expiresInSeconds: presignerTtl }
    },
  }

  const resolver = createLibraryAssetContextDownloadResolver({
    resolveUser: async () => ({
      id: userProfileId,
      email: `${userProfileId}@example.invalid`,
      role: "OWNER",
    }),
    repository,
    presigner,
    now: () => NOW,
  })

  const value = await resolver({ selector })
  assert.equal(value.status, expectedStatus, `${id}: status`)
  assert.equal(value.failureCode, expectedFailure, `${id}: failure code`)
  assert.equal(presignerCalls.length, expectedPresignCalls, `${id}: presign call count`)
  assert.equal(repositoryCalls.length, expectedRepositoryCalls, `${id}: repository call count`)
  if (expectedRepositoryCalls > 0) {
    assert.equal(repositoryCalls[0]?.authenticatedProfileId, userProfileId)
  }
  assert.equal(value.runtime.networkEnabled, false)
  assert.equal(value.runtime.realR2PresigningEnabled, false)
  assert.equal(value.runtime.configuredDatabaseReadEnabled, false)
  assert.equal(value.nanda.externalAgentDatabaseAccess, false)
  assert.equal(value.nanda.externalRegisterable, false)
  assert.equal(value.audit.objectKeyStored, false)
  assert.equal(value.audit.bucketStored, false)
  assert.equal(value.audit.downloadUrlStored, false)
  assert.equal(value.audit.identityRedacted, true)

  const serializedSafeOutput = JSON.stringify({
    status: value.status,
    failureCode: value.failureCode,
    receipt: value.receipt,
    audit: value.audit,
  })
  for (const protectedValue of [
    OWNER_PROFILE,
    OTHER_PROFILE,
    PERSONAL_WORKSPACE,
    OTHER_PERSONAL_WORKSPACE,
    TEAM_WORKSPACE,
    OTHER_TEAM_WORKSPACE,
    PROJECT,
    OTHER_PROJECT,
    BUCKET,
    FILE_OBJECT_KEY,
    MEDIA_OBJECT_KEY,
    selector.assetId,
    selector.grantId,
  ]) {
    assert.equal(
      serializedSafeOutput.includes(protectedValue),
      false,
      `${id}: protected value leaked: ${protectedValue}`,
    )
  }

  if (value.receipt) {
    assert.equal(value.receipt.expiresInSeconds, 300)
    assert.equal(value.receipt.cacheControl, "no-store")
    assert.equal(value.receipt.authorization.decision, "ALLOW")
    assert.match(value.receipt.assetRef, /^asset:[0-9a-f]{16}$/)
    assert.match(value.receipt.grantRef, /^grant:[0-9a-f]{16}$/)
  }

  return {
    value,
    repositoryCalls,
    presignerCalls,
    caseResult: {
      id,
      status: value.status,
      failureCode: value.failureCode,
      presignCallCount: presignerCalls.length,
    } satisfies CaseResult,
  }
}

async function main() {
  const cases: CaseResult[] = []
  const allowedResults = []

  for (const [id, record] of [
    ["personal-file", personalRecord()],
    ["team-file-same-object", teamRecord()],
    ["company-file-same-object", companyRecord()],
    ["c-level-file-same-object", cLevelRecord()],
    ["personal-media", personalRecord("MEDIA")],
    ["team-media", teamRecord("MEDIA")],
  ] as const) {
    const outcome = await runCase({
      id,
      record,
      expectedStatus: "ready_fixture_download",
      expectedFailure: null,
      expectedPresignCalls: 1,
    })
    cases.push(outcome.caseResult)
    allowedResults.push(outcome)
  }

  const notRequiredOutcome = await runCase({
    id: "personal-file-scan-not-required",
    mutate: (record) => {
      record.asset.scanStatus = "NOT_REQUIRED"
    },
    expectedStatus: "ready_fixture_download",
    expectedFailure: null,
    expectedPresignCalls: 1,
  })
  cases.push(notRequiredOutcome.caseResult)
  allowedResults.push(notRequiredOutcome)

  assert.deepEqual(
    allowedResults.slice(0, 4).map((item) => item.presignerCalls[0]?.objectKey),
    [FILE_OBJECT_KEY, FILE_OBJECT_KEY, FILE_OBJECT_KEY, FILE_OBJECT_KEY],
  )
  assert.equal(
    new Set(
      allowedResults.slice(0, 4).map((item) => item.value.receipt?.assetRef),
    ).size,
    1,
  )
  assert.equal(
    new Set(
      allowedResults.slice(0, 4).map((item) => item.value.receipt?.grantRef),
    ).size,
    4,
  )

  type NegativeCase = Omit<
    Parameters<typeof runCase>[0],
    "expectedStatus" | "expectedPresignCalls"
  > & {
    expectedStatus?: LibraryAssetContextDownloadResult["status"]
    expectedPresignCalls?: number
  }

  const negativeCases: NegativeCase[] = [
    {
      id: "invalid-asset-selector",
      selector: { ...selectorFor(personalRecord()), assetId: "not-a-uuid" },
      expectedFailure: "invalid_request" as const,
      expectedRepositoryCalls: 0,
    },
    {
      id: "invalid-grant-selector",
      selector: { ...selectorFor(personalRecord()), grantId: "not-a-uuid" },
      expectedFailure: "invalid_request" as const,
      expectedRepositoryCalls: 0,
    },
    {
      id: "repository-not-found",
      repositoryStatus: "not_found" as const,
      expectedFailure: "not_found_or_forbidden" as const,
    },
    {
      id: "repository-unavailable",
      repositoryStatus: "unavailable" as const,
      expectedFailure: "repository_unavailable" as const,
      expectedStatus: "unavailable_no_schema" as const,
    },
    {
      id: "repository-throws-safe",
      repositoryThrows: true,
      expectedFailure: "temporary_unavailable" as const,
      expectedStatus: "failure_safe" as const,
    },
    {
      id: "authenticated-profile-context-mismatch",
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        record.identity.profileId = OTHER_PROFILE
      },
      expectedFailure: "not_found_or_forbidden" as const,
    },
    {
      id: "selector-asset-kind-mismatch",
      selector: { ...selectorFor(personalRecord()), assetKind: "MEDIA" as const },
      expectedFailure: "not_found_or_forbidden" as const,
    },
    {
      id: "record-asset-id-mismatch",
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        record.asset.assetId = MEDIA_ASSET_ID
      },
      expectedFailure: "not_found_or_forbidden" as const,
    },
    {
      id: "record-grant-id-mismatch",
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        record.grant.grantId = TEAM_GRANT_ID
      },
      expectedFailure: "not_found_or_forbidden" as const,
    },
    {
      id: "grant-asset-kind-mismatch",
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        record.grant.assetKind = "MEDIA"
      },
      expectedFailure: "not_found_or_forbidden" as const,
    },
    {
      id: "grant-asset-id-mismatch",
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        record.grant.assetId = MEDIA_ASSET_ID
      },
      expectedFailure: "not_found_or_forbidden" as const,
    },
    {
      id: "empty-storage-bucket",
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        record.asset.bucket = ""
      },
      expectedFailure: "not_found_or_forbidden" as const,
    },
    {
      id: "empty-storage-object-key",
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        record.asset.objectKey = " "
      },
      expectedFailure: "not_found_or_forbidden" as const,
    },
    ...(["PENDING_REVIEW", "REVOKED", "ARCHIVED"] as const).map((status) => ({
      id: `grant-${status.toLowerCase()}`,
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        record.grant.status = status
      },
      expectedFailure: "not_found_or_forbidden" as const,
    })),
    {
      id: "personal-cross-owner",
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        record.grant.ownerProfileId = OTHER_PROFILE
      },
      expectedFailure: "not_found_or_forbidden" as const,
    },
    {
      id: "personal-cross-owner-archived-does-not-leak-lifecycle",
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        record.grant.ownerProfileId = OTHER_PROFILE
        record.asset.state = "ARCHIVED"
      },
      expectedFailure: "not_found_or_forbidden" as const,
    },
    {
      id: "personal-workspace-mismatch",
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        record.grant.personalWorkspaceId = OTHER_PERSONAL_WORKSPACE
      },
      expectedFailure: "not_found_or_forbidden" as const,
    },
    {
      id: "personal-unexpected-team-workspace",
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        record.grant.workspaceId = TEAM_WORKSPACE
      },
      expectedFailure: "not_found_or_forbidden" as const,
    },
    {
      id: "team-workspace-mismatch",
      record: teamRecord(),
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        if (record.teamProjectContext?.workspace) {
          record.teamProjectContext.workspace.id = OTHER_TEAM_WORKSPACE
        }
      },
      expectedFailure: "not_found_or_forbidden" as const,
    },
    {
      id: "team-project-mismatch",
      record: teamRecord(),
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        if (record.teamProjectContext?.project) {
          record.teamProjectContext.project.id = OTHER_PROJECT
        }
      },
      expectedFailure: "not_found_or_forbidden" as const,
    },
    {
      id: "team-membership-inactive",
      record: teamRecord(),
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        if (record.teamProjectContext?.membership) {
          record.teamProjectContext.membership.status = "SUSPENDED"
        }
      },
      expectedFailure: "not_found_or_forbidden" as const,
    },
    {
      id: "team-guest-without-direct-grant",
      record: teamRecord(),
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        if (record.teamProjectContext?.membership) {
          record.teamProjectContext.membership.role = "GUEST"
        }
      },
      expectedFailure: "not_found_or_forbidden" as const,
    },
    {
      id: "company-publication-not-approved",
      record: companyRecord(),
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        record.grant.companyPublicationState = "PROPOSED"
      },
      expectedFailure: "not_found_or_forbidden" as const,
    },
    {
      id: "company-workspace-mismatch",
      record: companyRecord(),
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        if (record.companyWorkspaceContext?.workspace) {
          record.companyWorkspaceContext.workspace.id = OTHER_TEAM_WORKSPACE
        }
      },
      expectedFailure: "not_found_or_forbidden" as const,
    },
    {
      id: "c-level-clearance-missing",
      record: cLevelRecord(),
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        record.cLevelClearance = null
      },
      expectedFailure: "not_found_or_forbidden" as const,
    },
    {
      id: "c-level-clearance-revoked",
      record: cLevelRecord(),
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        if (record.cLevelClearance) record.cLevelClearance.status = "REVOKED"
      },
      expectedFailure: "not_found_or_forbidden" as const,
    },
    {
      id: "c-level-clearance-other-profile",
      record: cLevelRecord(),
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        if (record.cLevelClearance) record.cLevelClearance.profileId = OTHER_PROFILE
      },
      expectedFailure: "not_found_or_forbidden" as const,
    },
    {
      id: "c-level-clearance-other-workspace",
      record: cLevelRecord(),
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        if (record.cLevelClearance) {
          record.cLevelClearance.workspaceId = OTHER_TEAM_WORKSPACE
        }
      },
      expectedFailure: "not_found_or_forbidden" as const,
    },
    ...(["ARCHIVED", "DELETED"] as const).map((state) => ({
      id: `asset-${state.toLowerCase()}`,
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        record.asset.state = state
      },
      expectedFailure: "resource_unavailable" as const,
    })),
    {
      id: "retention-missing",
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        record.asset.activeUntilIso = null
      },
      expectedFailure: "resource_unavailable" as const,
    },
    {
      id: "retention-expired",
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        record.asset.activeUntilIso = "2026-09-01T06:59:59.000Z"
      },
      expectedFailure: "resource_unavailable" as const,
    },
    {
      id: "retention-equals-current-time",
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        record.asset.activeUntilIso = NOW.toISOString()
      },
      expectedFailure: "resource_unavailable" as const,
    },
    {
      id: "retention-invalid-date",
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        record.asset.activeUntilIso = "not-a-date"
      },
      expectedFailure: "resource_unavailable" as const,
    },
    ...(["PENDING", "FAILED"] as const).map((scanStatus) => ({
      id: `scan-${scanStatus.toLowerCase()}`,
      mutate: (record: LibraryAssetContextResolutionRecord) => {
        record.asset.scanStatus = scanStatus
      },
      expectedFailure: "scan_not_ready" as const,
    })),
    {
      id: "presigner-throws-safe",
      presignerThrows: true,
      expectedFailure: "temporary_unavailable" as const,
      expectedStatus: "failure_safe" as const,
      expectedPresignCalls: 1,
    },
    {
      id: "presigner-non-https",
      presignerUrl: "http://fixture.invalid/download/receipt",
      expectedFailure: "temporary_unavailable" as const,
      expectedStatus: "failure_safe" as const,
      expectedPresignCalls: 1,
    },
    {
      id: "presigner-ttl-too-long",
      presignerTtl: 301,
      expectedFailure: "temporary_unavailable" as const,
      expectedStatus: "failure_safe" as const,
      expectedPresignCalls: 1,
    },
  ]

  for (const testCase of negativeCases) {
    const baseRecord = testCase.record ?? personalRecord()
    const outcome = await runCase({
      record: baseRecord,
      repositoryStatus: testCase.repositoryStatus ?? "found",
      repositoryThrows: testCase.repositoryThrows ?? false,
      selector: testCase.selector ?? selectorFor(baseRecord),
      mutate: testCase.mutate,
      presignerThrows: testCase.presignerThrows ?? false,
      presignerUrl:
        testCase.presignerUrl ?? "https://fixture.invalid/download/receipt",
      presignerTtl: testCase.presignerTtl ?? 300,
      id: testCase.id,
      expectedStatus: testCase.expectedStatus ?? "blocked",
      expectedFailure: testCase.expectedFailure,
      expectedPresignCalls: testCase.expectedPresignCalls ?? 0,
      expectedRepositoryCalls: testCase.expectedRepositoryCalls ?? 1,
    })
    cases.push(outcome.caseResult)
  }

  let unauthenticatedPresignCalls = 0
  let unauthenticatedRepositoryCalls = 0
  const unauthenticatedResolver = createLibraryAssetContextDownloadResolver({
    resolveUser: async () => {
      throw new Error("Unauthorized")
    },
    repository: {
      mode: "disposable_fixture",
      configuredDatabaseReadEnabled: false,
      async loadBySelector() {
        unauthenticatedRepositoryCalls += 1
        return { status: "found", record: personalRecord() }
      },
    },
    presigner: {
      mode: "disposable_fixture",
      networkEnabled: false,
      async createDownloadUrl() {
        unauthenticatedPresignCalls += 1
        return {
          downloadUrl: "https://fixture.invalid/download/receipt",
          expiresInSeconds: 300,
        }
      },
    },
    now: () => NOW,
  })
  await assert.rejects(
    unauthenticatedResolver({ selector: selectorFor(personalRecord()) }),
    /Unauthorized/,
  )
  assert.equal(unauthenticatedRepositoryCalls, 0)
  assert.equal(unauthenticatedPresignCalls, 0)
  cases.push({
    id: "unauthenticated-stops-before-repository-and-presign",
    status: "throws_unauthorized",
    failureCode: "identity_required",
    presignCallCount: 0,
  })

  const ownerLookupCalls: Array<{ kind: LibraryAssetKind; profileId: string }> = []
  const ownerLookup = createExistingOwnerScopedAssetLookup({
    async getFileAssetForProfile(profileId, assetId) {
      ownerLookupCalls.push({ kind: "FILE", profileId })
      return {
        id: assetId,
        ownerId: profileId,
        bucket: BUCKET,
        objectKey: FILE_OBJECT_KEY,
        scanStatus: "PASSED",
        deletedAt: null,
      }
    },
    async getMediaAssetForProfile(profileId, assetId) {
      ownerLookupCalls.push({ kind: "MEDIA", profileId })
      return {
        id: assetId,
        ownerId: profileId,
        bucket: BUCKET,
        objectKey: MEDIA_OBJECT_KEY,
        scanStatus: "PASSED",
        deletedAt: null,
      }
    },
  })
  assert.equal(
    (await ownerLookup({
      authenticatedProfileId: OWNER_PROFILE,
      assetKind: "FILE",
      assetId: FILE_ASSET_ID,
    })).status,
    "found",
  )
  assert.equal(
    (await ownerLookup({
      authenticatedProfileId: OWNER_PROFILE,
      assetKind: "MEDIA",
      assetId: MEDIA_ASSET_ID,
    })).status,
    "found",
  )
  assert.deepEqual(ownerLookupCalls, [
    { kind: "FILE", profileId: OWNER_PROFILE },
    { kind: "MEDIA", profileId: OWNER_PROFILE },
  ])
  cases.push(
    {
      id: "existing-owner-scoped-file-service-adapter",
      status: "found",
      failureCode: null,
      presignCallCount: 0,
    },
    {
      id: "existing-owner-scoped-media-service-adapter",
      status: "found",
      failureCode: null,
      presignCallCount: 0,
    },
  )

  const coalescingLookup = createExistingOwnerScopedAssetLookup({
    async getFileAssetForProfile() {
      throw new Error("Asset not found")
    },
    async getMediaAssetForProfile() {
      return {
        id: MEDIA_ASSET_ID,
        ownerId: OTHER_PROFILE,
        bucket: BUCKET,
        objectKey: MEDIA_OBJECT_KEY,
        scanStatus: "PASSED",
        deletedAt: null,
      }
    },
  })
  assert.deepEqual(
    await coalescingLookup({
      authenticatedProfileId: OWNER_PROFILE,
      assetKind: "FILE",
      assetId: FILE_ASSET_ID,
    }),
    { status: "not_found_or_forbidden" },
  )
  assert.deepEqual(
    await coalescingLookup({
      authenticatedProfileId: OWNER_PROFILE,
      assetKind: "MEDIA",
      assetId: MEDIA_ASSET_ID,
    }),
    { status: "not_found_or_forbidden" },
  )
  cases.push(
    {
      id: "existing-owner-scoped-service-error-coalesced",
      status: "not_found_or_forbidden",
      failureCode: "not_found_or_forbidden",
      presignCallCount: 0,
    },
    {
      id: "existing-owner-scoped-cross-owner-coalesced",
      status: "not_found_or_forbidden",
      failureCode: "not_found_or_forbidden",
      presignCallCount: 0,
    },
  )

  const positiveCaseCount = cases.filter(
    (item) => item.status === "ready_fixture_download" || item.status === "found",
  ).length
  const proof = {
    taskId: "R2STORE-011",
    status: "PASS_PROTECTED_CONTEXT_RESOLVER_FIXTURE_NO_R2_NETWORK",
    generatedAt: NOW.toISOString(),
    caseCount: cases.length,
    positiveCaseCount,
    negativeCaseCount: cases.length - positiveCaseCount,
    cases,
    coverage: {
      fileAndMedia: true,
      personalTeamCompanyCLevel: true,
      singularObjectAcrossFourGrants: true,
      authorizationBeforeLifecycleDisclosure: true,
      grantLifecycle: true,
      retentionAndScan: true,
      twoProfileTwoWorkspaceProjectNegatives: true,
      cLevelClearanceNegatives: true,
      presignStopsAndSafeFailures: true,
      existingOwnerScopedStorageAdapter: true,
      noSecretUiSafeReceiptAndAudit: true,
    },
    runtime: {
      prismaSchemaEdited: false,
      executableMigrationCreated: false,
      configuredDatabaseRead: false,
      configuredDatabaseWrite: false,
      realR2Presigning: false,
      network: false,
      routeOrServerAction: false,
      productUiChanged: false,
      permissionWrite: false,
      publicOutput: false,
      externalAgentDatabaseAccess: false,
      externalRegisterable: false,
    },
    gates: {
      gateA3Achieved: false,
      gateB3Achieved: false,
      gateC3Achieved: false,
      humanAcceptanceReady: false,
      gmailSendAttempted: false,
    },
  }

  const outIndex = process.argv.findIndex((arg) => arg === "--out")
  if (outIndex >= 0) {
    const outPath = process.argv[outIndex + 1]
    if (!outPath) throw new Error("--out requires a path")
    const absolutePath = resolve(process.cwd(), outPath)
    mkdirSync(dirname(absolutePath), { recursive: true })
    writeFileSync(absolutePath, `${JSON.stringify(proof, null, 2)}\n`)
  }

  console.log(JSON.stringify(proof, null, 2))
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
