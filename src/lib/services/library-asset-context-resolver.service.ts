import "server-only"

import { createHash } from "node:crypto"

import {
  LIBRARY_ASSET_CONTEXT_RESOLVER_MODE,
  LIBRARY_ASSET_CONTEXT_RESOLVER_NANDA,
  LIBRARY_ASSET_CONTEXT_RESOLVER_RUNTIME,
  LIBRARY_ASSET_CONTEXT_RESOLVER_TASK_ID,
  type ExistingOwnerScopedAssetLookup,
  type ExistingOwnerScopedAssetRecord,
  type LibraryAssetContextDownloadAuditEnvelope,
  type LibraryAssetContextExecutionTruth,
  type LibraryAssetContextDownloadFailureCode,
  type LibraryAssetContextDownloadRequest,
  type LibraryAssetContextDownloadResult,
  type LibraryAssetContextDisabledRepository,
  type LibraryAssetContextFixtureRepository,
  type LibraryAssetContextRepositoryResult,
  type LibraryAssetContextResolutionRecord,
  type LibraryAssetDisabledPresigner,
  type LibraryAssetFixturePresigner,
  type LibraryAssetKind,
} from "@/lib/contracts/library-asset-context-resolver.contract"
import {
  resolveOwnerOsVisibilityCapability,
  toOwnerOsVisibilityCapabilityDecisionDto,
  type OwnerOsVisibilityLevel,
} from "@/lib/contracts/owneros-visibility-capability.contract"
import {
  requireUser,
  type AuthenticatedUser,
} from "@/lib/services/auth.service"
import {
  getFileAssetForProfile,
  getMediaAssetForProfile,
} from "@/lib/services/storage.service"

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const DOWNLOAD_TTL_SECONDS = 300 as const

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isNonEmptyServerValue(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0
}

function isNullableNonEmptyServerValue(value: unknown): value is string | null {
  return value === null || isNonEmptyServerValue(value)
}

function isLibraryAssetKind(value: unknown): value is LibraryAssetKind {
  return value === "FILE" || value === "MEDIA"
}

function isWorkspaceCapabilityContext(value: unknown): boolean {
  if (!isObject(value)) return false
  const { identity, workspace, membership } = value
  return (
    (identity === null ||
      (isObject(identity) && isNonEmptyServerValue(identity.profileId))) &&
    (workspace === null ||
      (isObject(workspace) &&
        isNonEmptyServerValue(workspace.id) &&
        ["ACTIVE", "SUSPENDED", "ARCHIVED"].includes(String(workspace.status)) &&
        ["VIEWER", "COMMENTER", "EDITOR", "MANAGER"].includes(
          String(workspace.defaultProjectRole),
        ))) &&
    (membership === null ||
      (isObject(membership) &&
        isNonEmptyServerValue(membership.id) &&
        isNonEmptyServerValue(membership.workspaceId) &&
        isNonEmptyServerValue(membership.profileId) &&
        ["OWNER", "ADMIN", "MEMBER", "GUEST"].includes(String(membership.role)) &&
        ["ACTIVE", "SUSPENDED", "LEFT", "REMOVED"].includes(
          String(membership.status),
        )))
  )
}

function isProjectCapabilityContext(value: unknown): boolean {
  if (!isWorkspaceCapabilityContext(value) || !isObject(value)) return false
  const { project, directGrant } = value
  return (
    (project === null ||
      (isObject(project) &&
        isNonEmptyServerValue(project.id) &&
        isNonEmptyServerValue(project.workspaceId) &&
        ["ACTIVE", "INACTIVE"].includes(String(project.status)) &&
        ["PRIVATE", "WORKSPACE_VISIBLE"].includes(String(project.accessMode)))) &&
    (directGrant === null ||
      (isObject(directGrant) &&
        isNonEmptyServerValue(directGrant.projectId) &&
        isNonEmptyServerValue(directGrant.workspaceId) &&
        isNonEmptyServerValue(directGrant.membershipId) &&
        ["VIEWER", "COMMENTER", "EDITOR", "MANAGER"].includes(
          String(directGrant.role),
        ) &&
        ["ACTIVE", "INACTIVE"].includes(String(directGrant.status))))
  )
}

function isCLevelClearance(value: unknown): boolean {
  return (
    value === null ||
    (isObject(value) &&
      isNonEmptyServerValue(value.profileId) &&
      isNonEmptyServerValue(value.workspaceId) &&
      ["ACTIVE", "REVOKED"].includes(String(value.status)) &&
      ["COMPANY_OWNER", "DESIGNATED_C_LEVEL_ADMIN"].includes(
        String(value.grantedByAuthority),
      ))
  )
}

function isResolutionRecord(value: unknown): value is LibraryAssetContextResolutionRecord {
  if (!isObject(value)) return false
  const { identity, asset, grant } = value
  if (!isObject(identity) || !isObject(asset) || !isObject(grant)) return false

  return (
    isNonEmptyServerValue(identity.profileId) &&
    isNonEmptyServerValue(identity.personalWorkspaceId) &&
    isLibraryAssetKind(asset.assetKind) &&
    isNonEmptyServerValue(asset.assetId) &&
    isNonEmptyServerValue(asset.ownerProfileId) &&
    isNonEmptyServerValue(asset.bucket) &&
    isNonEmptyServerValue(asset.objectKey) &&
    ["ACTIVE", "ARCHIVED", "DELETED"].includes(String(asset.state)) &&
    ["NOT_REQUIRED", "PENDING", "PASSED", "FAILED"].includes(
      String(asset.scanStatus),
    ) &&
    (asset.activeUntilIso === null || typeof asset.activeUntilIso === "string") &&
    isNonEmptyServerValue(grant.grantId) &&
    isLibraryAssetKind(grant.assetKind) &&
    isNonEmptyServerValue(grant.assetId) &&
    ["PENDING_REVIEW", "ACTIVE", "REVOKED", "ARCHIVED"].includes(
      String(grant.status),
    ) &&
    ["PERSONAL_PRIVATE", "TEAM_PROJECT", "COMPANY_INTERNAL", "C_LEVEL"].includes(
      String(grant.visibility),
    ) &&
    isNullableNonEmptyServerValue(grant.ownerProfileId) &&
    isNullableNonEmptyServerValue(grant.personalWorkspaceId) &&
    isNullableNonEmptyServerValue(grant.workspaceId) &&
    isNullableNonEmptyServerValue(grant.projectId) &&
    ["NOT_APPLICABLE", "PRIVATE_DRAFT", "PROPOSED", "APPROVED"].includes(
      String(grant.companyPublicationState),
    ) &&
    (value.teamProjectContext === null ||
      isProjectCapabilityContext(value.teamProjectContext)) &&
    (value.companyWorkspaceContext === null ||
      isWorkspaceCapabilityContext(value.companyWorkspaceContext)) &&
    isCLevelClearance(value.cLevelClearance)
  )
}

function parseRepositoryResult(value: unknown): LibraryAssetContextRepositoryResult | null {
  if (!isObject(value)) return null
  if (value.status === "not_found") return { status: "not_found" }
  if (
    value.status === "unavailable" &&
    value.reasonCode === "repository_unavailable"
  ) {
    return { status: "unavailable", reasonCode: value.reasonCode }
  }
  if (value.status === "found" && isResolutionRecord(value.record)) {
    return { status: "found", record: value.record }
  }
  return null
}

function readExactModePair(
  dependencies: LibraryAssetContextResolverDependencies,
): { exact: boolean; execution: LibraryAssetContextExecutionTruth } {
  let executionMode: LibraryAssetContextExecutionTruth["executionMode"] = "unrecognized"
  let repositoryMode: LibraryAssetContextExecutionTruth["repositoryMode"] = "unrecognized"
  let presignerMode: LibraryAssetContextExecutionTruth["presignerMode"] = "unrecognized"
  let exact = false

  try {
    if (
      dependencies.executionMode === "protected_runtime_disabled" ||
      dependencies.executionMode === "disposable_fixture"
    ) {
      executionMode = dependencies.executionMode
    }
    if (
      dependencies.repository.mode === "disabled_no_schema" ||
      dependencies.repository.mode === "disposable_fixture"
    ) {
      repositoryMode = dependencies.repository.mode
    }
    if (
      dependencies.presigner.mode === "disabled_no_network" ||
      dependencies.presigner.mode === "disposable_fixture"
    ) {
      presignerMode = dependencies.presigner.mode
    }

    exact =
      dependencies.repository.configuredDatabaseReadEnabled === false &&
      dependencies.presigner.networkEnabled === false &&
      ((executionMode === "protected_runtime_disabled" &&
        repositoryMode === "disabled_no_schema" &&
        presignerMode === "disabled_no_network") ||
        (executionMode === "disposable_fixture" &&
          repositoryMode === "disposable_fixture" &&
          presignerMode === "disposable_fixture" &&
          typeof (dependencies.repository as LibraryAssetContextFixtureRepository)
            .loadBySelector === "function" &&
          typeof (dependencies.presigner as LibraryAssetFixturePresigner)
            .createDownloadUrl === "function"))
  } catch {
    exact = false
  }

  return {
    exact,
    execution: {
      executionMode,
      repositoryMode,
      presignerMode,
      dataMode: exact
        ? executionMode === "disposable_fixture"
          ? "disposable_fixture"
          : "no_formal_persistence"
        : "unavailable_mode_mismatch",
      repositoryReadAttempted: false,
      repositoryReadSucceeded: false,
      fixturePresignAttempted: false,
      fixturePresignSucceeded: false,
      configuredDatabaseReadAttempted: false,
      configuredDatabaseReadSucceeded: false,
      realR2PresignAttempted: false,
      realR2PresignSucceeded: false,
    },
  }
}

type ExistingOwnerScopedLookupDependencies = {
  getFileAssetForProfile(
    profileId: string,
    assetId: string,
  ): Promise<ExistingOwnerScopedAssetRecord>
  getMediaAssetForProfile(
    profileId: string,
    assetId: string,
  ): Promise<ExistingOwnerScopedAssetRecord>
}

type LibraryAssetContextResolverBaseDependencies = {
  resolveUser: () => Promise<AuthenticatedUser>
  now: () => Date
}

type LibraryAssetContextResolverDependencies =
  LibraryAssetContextResolverBaseDependencies &
    (
      | {
          executionMode: "protected_runtime_disabled"
          repository: LibraryAssetContextDisabledRepository
          presigner: LibraryAssetDisabledPresigner
        }
      | {
          executionMode: "disposable_fixture"
          repository: LibraryAssetContextFixtureRepository
          presigner: LibraryAssetFixturePresigner
        }
    )

const disabledContextRepository: LibraryAssetContextDisabledRepository = {
  mode: "disabled_no_schema",
  configuredDatabaseReadEnabled: false,
}

const disabledPresigner: LibraryAssetDisabledPresigner = {
  mode: "disabled_no_network",
  networkEnabled: false,
}

function opaqueRef(kind: "asset" | "grant", value: string) {
  return `${kind}:${createHash("sha256").update(value).digest("hex").slice(0, 16)}`
}

function auditEnvelope(
  eventRef: LibraryAssetContextDownloadAuditEnvelope["eventRef"],
  decision: LibraryAssetContextDownloadAuditEnvelope["decision"],
  code: LibraryAssetContextDownloadAuditEnvelope["code"],
  visibility: OwnerOsVisibilityLevel | null,
): LibraryAssetContextDownloadAuditEnvelope {
  return {
    eventRef,
    decision,
    code,
    operation: "SIGNED_DOWNLOAD",
    visibility,
    persisted: false,
    identityRedacted: true,
    objectKeyStored: false,
    bucketStored: false,
    downloadUrlStored: false,
    externalAgentDatabaseAccess: false,
  }
}

function result({
  status,
  failureCode,
  generatedAt,
  audit,
  execution,
  receipt = null,
}: {
  status: LibraryAssetContextDownloadResult["status"]
  failureCode: LibraryAssetContextDownloadFailureCode | null
  generatedAt: string
  audit: LibraryAssetContextDownloadAuditEnvelope
  execution: LibraryAssetContextExecutionTruth
  receipt?: LibraryAssetContextDownloadResult["receipt"]
}): LibraryAssetContextDownloadResult {
  return {
    taskId: LIBRARY_ASSET_CONTEXT_RESOLVER_TASK_ID,
    mode: LIBRARY_ASSET_CONTEXT_RESOLVER_MODE,
    status,
    failureCode,
    generatedAt,
    receipt,
    audit,
    execution,
    runtime: LIBRARY_ASSET_CONTEXT_RESOLVER_RUNTIME,
    nanda: LIBRARY_ASSET_CONTEXT_RESOLVER_NANDA,
  }
}

function blocked(
  generatedAt: string,
  failureCode: LibraryAssetContextDownloadFailureCode,
  execution: LibraryAssetContextExecutionTruth,
  visibility: OwnerOsVisibilityLevel | null = null,
) {
  const unavailable =
    failureCode === "repository_unavailable" &&
    execution.dataMode === "no_formal_persistence"
  const failure =
    failureCode === "temporary_unavailable" ||
    (failureCode === "repository_unavailable" && !unavailable) ||
    failureCode === "dependency_mode_mismatch" ||
    failureCode === "repository_result_invalid" ||
    failureCode === "presigner_result_invalid"
  return result({
    status: unavailable
      ? "unavailable_no_schema"
      : failure
        ? "failure_safe"
        : "blocked",
    failureCode,
    generatedAt,
    execution,
    audit: auditEnvelope(
      unavailable
        ? "library.asset.download.unavailable"
        : failure
          ? "library.asset.download.failed"
          : "library.asset.download.denied",
      unavailable ? "unavailable" : failure ? "failure" : "deny",
      failureCode,
      visibility,
    ),
  })
}

function selectorIsValid(request: LibraryAssetContextDownloadRequest) {
  return (
    (request.selector.assetKind === "FILE" || request.selector.assetKind === "MEDIA") &&
    UUID_PATTERN.test(request.selector.assetId) &&
    UUID_PATTERN.test(request.selector.grantId)
  )
}

function structuralScopeIsValid(
  visibility: Exclude<OwnerOsVisibilityLevel, "EXTERNAL_CLIENT">,
  record: LibraryAssetContextResolutionRecord,
) {
  const { asset, grant } = record
  if (
    asset.assetId !== grant.assetId ||
    asset.assetKind !== grant.assetKind ||
    grant.visibility !== visibility
  ) {
    return false
  }

  if (visibility === "PERSONAL_PRIVATE") {
    return (
      grant.ownerProfileId === asset.ownerProfileId &&
      grant.personalWorkspaceId === record.identity.personalWorkspaceId &&
      grant.workspaceId === null &&
      grant.projectId === null &&
      grant.companyPublicationState === "NOT_APPLICABLE"
    )
  }

  if (grant.ownerProfileId !== null || grant.personalWorkspaceId !== null) {
    return false
  }

  if (visibility === "TEAM_PROJECT") {
    return (
      typeof grant.workspaceId === "string" &&
      typeof grant.projectId === "string" &&
      grant.companyPublicationState === "NOT_APPLICABLE"
    )
  }

  return (
    typeof grant.workspaceId === "string" &&
    grant.projectId === null &&
    (visibility === "COMPANY_INTERNAL"
      ? grant.companyPublicationState === "APPROVED"
      : grant.companyPublicationState === "NOT_APPLICABLE")
  )
}

function activeRetentionIsValid(activeUntilIso: string | null, now: Date) {
  if (!activeUntilIso) return false
  const activeUntil = new Date(activeUntilIso)
  return Number.isFinite(activeUntil.getTime()) && activeUntil.getTime() > now.getTime()
}

function safeFixturePresignerResult(
  value: unknown,
): value is { downloadUrl: string; expiresInSeconds: 300 } {
  if (
    !isObject(value) ||
    typeof value.downloadUrl !== "string" ||
    value.expiresInSeconds !== DOWNLOAD_TTL_SECONDS
  ) {
    return false
  }
  try {
    const url = new URL(value.downloadUrl)
    return (
      url.protocol === "https:" &&
      url.username === "" &&
      url.password === "" &&
      url.origin === "https://fixture.invalid" &&
      url.pathname === "/download/receipt" &&
      url.search === "" &&
      url.hash === ""
    )
  } catch {
    return false
  }
}

export function createExistingOwnerScopedAssetLookup(
  dependencies: ExistingOwnerScopedLookupDependencies,
): ExistingOwnerScopedAssetLookup {
  return async function lookupExistingOwnerScopedAsset(input) {
    try {
      const asset =
        input.assetKind === "FILE"
          ? await dependencies.getFileAssetForProfile(
              input.authenticatedProfileId,
              input.assetId,
            )
          : await dependencies.getMediaAssetForProfile(
              input.authenticatedProfileId,
              input.assetId,
            )

      if (asset.ownerId !== input.authenticatedProfileId) {
        return { status: "not_found_or_forbidden" }
      }

      return {
        status: "found",
        asset: {
          assetKind: input.assetKind,
          assetId: asset.id,
          ownerProfileId: asset.ownerId,
          bucket: asset.bucket,
          objectKey: asset.objectKey,
          state: asset.deletedAt ? "ARCHIVED" : "ACTIVE",
          scanStatus: asset.scanStatus,
          activeUntilIso: null,
        },
      }
    } catch {
      return { status: "not_found_or_forbidden" }
    }
  }
}

export const existingOwnerScopedAssetLookup = createExistingOwnerScopedAssetLookup({
  getFileAssetForProfile,
  getMediaAssetForProfile,
})

export function createLibraryAssetContextDownloadResolver(
  dependencies: LibraryAssetContextResolverDependencies,
) {
  return async function resolveLibraryAssetContextDownload(
    request: LibraryAssetContextDownloadRequest,
  ): Promise<LibraryAssetContextDownloadResult> {
    let user: AuthenticatedUser
    try {
      user = await dependencies.resolveUser()
      if (!isNonEmptyServerValue(user.id)) throw new Error("Unauthorized")
    } catch {
      throw new Error("Unauthorized")
    }

    let now: Date
    let generatedAt: string
    try {
      now = dependencies.now()
      if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
        throw new Error("Invalid clock")
      }
      generatedAt = now.toISOString()
    } catch {
      throw new Error("Library asset download unavailable")
    }

    const pair = readExactModePair(dependencies)
    let execution = pair.execution
    if (!pair.exact) {
      return blocked(generatedAt, "dependency_mode_mismatch", execution)
    }

    if (dependencies.executionMode === "protected_runtime_disabled") {
      return blocked(generatedAt, "repository_unavailable", execution)
    }

    let normalizedRequest: LibraryAssetContextDownloadRequest | null = null
    try {
      if (
        isObject(request) &&
        Object.keys(request).length === 1 &&
        Object.keys(request)[0] === "selector" &&
        isObject(request.selector) &&
        Object.keys(request.selector).length === 3 &&
        ["assetId", "assetKind", "grantId"].every((key) =>
          Object.hasOwn(request.selector, key),
        )
      ) {
        normalizedRequest = {
          selector: {
            assetKind: request.selector.assetKind as LibraryAssetKind,
            assetId:
              typeof request.selector.assetId === "string"
                ? request.selector.assetId
                : "",
            grantId:
              typeof request.selector.grantId === "string"
                ? request.selector.grantId
                : "",
          },
        }
      }
    } catch {
      normalizedRequest = null
    }

    if (!normalizedRequest || !selectorIsValid(normalizedRequest)) {
      return blocked(generatedAt, "invalid_request", execution)
    }

    execution = { ...execution, repositoryReadAttempted: true }
    let rawRepositoryResult: unknown
    try {
      rawRepositoryResult = await dependencies.repository.loadBySelector({
        authenticatedProfileId: user.id,
        selector: normalizedRequest.selector,
      })
    } catch {
      return blocked(generatedAt, "temporary_unavailable", execution)
    }

    let repositoryResult: LibraryAssetContextRepositoryResult | null
    try {
      repositoryResult = parseRepositoryResult(rawRepositoryResult)
    } catch {
      repositoryResult = null
    }
    if (!repositoryResult) {
      return blocked(generatedAt, "repository_result_invalid", execution)
    }

    if (repositoryResult.status === "unavailable") {
      return blocked(generatedAt, "repository_unavailable", execution)
    }

    execution = { ...execution, repositoryReadSucceeded: true }
    if (repositoryResult.status === "not_found") {
      return blocked(generatedAt, "not_found_or_forbidden", execution)
    }

    const { identity, asset, grant } = repositoryResult.record
    if (
      identity.profileId !== user.id ||
      !isNonEmptyServerValue(identity.personalWorkspaceId) ||
      asset.assetKind !== normalizedRequest.selector.assetKind ||
      asset.assetId !== normalizedRequest.selector.assetId ||
      !isNonEmptyServerValue(asset.ownerProfileId) ||
      !isNonEmptyServerValue(asset.bucket) ||
      !isNonEmptyServerValue(asset.objectKey) ||
      grant.grantId !== normalizedRequest.selector.grantId ||
      grant.assetKind !== normalizedRequest.selector.assetKind ||
      grant.assetId !== normalizedRequest.selector.assetId ||
      grant.status !== "ACTIVE"
    ) {
      return blocked(generatedAt, "not_found_or_forbidden", execution)
    }

    let structuralScopeValid = false
    try {
      structuralScopeValid = structuralScopeIsValid(
        grant.visibility,
        repositoryResult.record,
      )
    } catch {
      structuralScopeValid = false
    }
    if (!structuralScopeValid) {
      return blocked(generatedAt, "not_found_or_forbidden", execution)
    }

    let authorization
    try {
      authorization = resolveOwnerOsVisibilityCapability({
        identity,
        operation: "SIGNED_DOWNLOAD",
        resource: {
          resourceId: asset.assetId,
          resourceType: asset.assetKind === "FILE" ? "file_asset" : "media_asset",
          visibility: grant.visibility,
          state: "ACTIVE",
          ownerProfileId: grant.ownerProfileId,
          personalWorkspaceId: grant.personalWorkspaceId,
          workspaceId: grant.workspaceId,
          projectId: grant.projectId,
          companyPublicationState: grant.companyPublicationState,
        },
        teamProjectContext: repositoryResult.record.teamProjectContext,
        companyWorkspaceContext: repositoryResult.record.companyWorkspaceContext,
        cLevelClearance: repositoryResult.record.cLevelClearance,
      })
    } catch {
      return blocked(generatedAt, "repository_result_invalid", execution)
    }

    if (!authorization.allowed) {
      return blocked(generatedAt, "not_found_or_forbidden", execution)
    }

    if (
      asset.state !== "ACTIVE" ||
      !activeRetentionIsValid(asset.activeUntilIso, now)
    ) {
      return blocked(generatedAt, "resource_unavailable", execution, grant.visibility)
    }

    if (asset.scanStatus !== "NOT_REQUIRED" && asset.scanStatus !== "PASSED") {
      return blocked(generatedAt, "scan_not_ready", execution, grant.visibility)
    }

    execution = { ...execution, fixturePresignAttempted: true }
    let presigned: unknown
    try {
      presigned = await dependencies.presigner.createDownloadUrl({
        bucket: asset.bucket,
        objectKey: asset.objectKey,
        expiresInSeconds: DOWNLOAD_TTL_SECONDS,
      })
    } catch {
      return blocked(generatedAt, "temporary_unavailable", execution, grant.visibility)
    }

    if (!safeFixturePresignerResult(presigned)) {
      return blocked(generatedAt, "presigner_result_invalid", execution, grant.visibility)
    }

    execution = { ...execution, fixturePresignSucceeded: true }

    const decisionDto = toOwnerOsVisibilityCapabilityDecisionDto(authorization)
    return result({
      status: "ready_fixture_download",
      failureCode: null,
      generatedAt,
      execution,
      receipt: {
        assetRef: opaqueRef("asset", `${asset.assetKind}:${asset.assetId}`),
        grantRef: opaqueRef("grant", grant.grantId),
        visibility: grant.visibility,
        downloadUrl: presigned.downloadUrl,
        expiresInSeconds: DOWNLOAD_TTL_SECONDS,
        cacheControl: "no-store",
        authorization: decisionDto,
      },
      audit: auditEnvelope(
        "library.asset.download.fixture-allowed",
        "allow_fixture",
        "allowed",
        grant.visibility,
      ),
    })
  }
}

const protectedResolver = createLibraryAssetContextDownloadResolver({
  executionMode: "protected_runtime_disabled",
  resolveUser: requireUser,
  repository: disabledContextRepository,
  presigner: disabledPresigner,
  now: () => new Date(),
})

export async function resolveLibraryAssetContextDownload(
  request: LibraryAssetContextDownloadRequest,
) {
  return protectedResolver(request)
}
