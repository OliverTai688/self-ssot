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
  type LibraryAssetContextDownloadFailureCode,
  type LibraryAssetContextDownloadRequest,
  type LibraryAssetContextDownloadResult,
  type LibraryAssetContextRepository,
  type LibraryAssetContextResolutionRecord,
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

type LibraryAssetContextResolverDependencies = {
  resolveUser: () => Promise<AuthenticatedUser>
  repository: LibraryAssetContextRepository
  presigner: LibraryAssetFixturePresigner
  now: () => Date
}

const disabledContextRepository: LibraryAssetContextRepository = {
  mode: "disabled_no_schema",
  configuredDatabaseReadEnabled: false,
  async loadBySelector() {
    return {
      status: "unavailable",
      reasonCode: "context_schema_not_approved",
    }
  },
}

const disabledFixturePresigner: LibraryAssetFixturePresigner = {
  mode: "disposable_fixture",
  networkEnabled: false,
  async createDownloadUrl() {
    throw new Error("Fixture presigner is disabled in the protected default path")
  },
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
  receipt = null,
}: {
  status: LibraryAssetContextDownloadResult["status"]
  failureCode: LibraryAssetContextDownloadFailureCode | null
  generatedAt: string
  audit: LibraryAssetContextDownloadAuditEnvelope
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
    runtime: LIBRARY_ASSET_CONTEXT_RESOLVER_RUNTIME,
    nanda: LIBRARY_ASSET_CONTEXT_RESOLVER_NANDA,
  }
}

function blocked(
  generatedAt: string,
  failureCode: LibraryAssetContextDownloadFailureCode,
  visibility: OwnerOsVisibilityLevel | null = null,
) {
  const unavailable = failureCode === "repository_unavailable"
  const failure = failureCode === "temporary_unavailable"
  return result({
    status: unavailable
      ? "unavailable_no_schema"
      : failure
        ? "failure_safe"
        : "blocked",
    failureCode,
    generatedAt,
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

function isNonEmptyServerValue(value: string) {
  return value.trim().length > 0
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

function safeFixturePresignerResult(value: {
  downloadUrl: string
  expiresInSeconds: number
}) {
  if (value.expiresInSeconds !== DOWNLOAD_TTL_SECONDS) return false
  try {
    const url = new URL(value.downloadUrl)
    return url.protocol === "https:"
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
    const user = await dependencies.resolveUser()
    if (!user.id) throw new Error("Unauthorized")

    const now = dependencies.now()
    const generatedAt = now.toISOString()
    if (!selectorIsValid(request)) {
      return blocked(generatedAt, "invalid_request")
    }

    let repositoryResult
    try {
      repositoryResult = await dependencies.repository.loadBySelector({
        authenticatedProfileId: user.id,
        selector: request.selector,
      })
    } catch {
      return blocked(generatedAt, "temporary_unavailable")
    }

    if (repositoryResult.status === "unavailable") {
      return blocked(generatedAt, "repository_unavailable")
    }
    if (repositoryResult.status === "not_found") {
      return blocked(generatedAt, "not_found_or_forbidden")
    }

    const { identity, asset, grant } = repositoryResult.record
    if (
      identity.profileId !== user.id ||
      !isNonEmptyServerValue(identity.personalWorkspaceId) ||
      asset.assetKind !== request.selector.assetKind ||
      asset.assetId !== request.selector.assetId ||
      !isNonEmptyServerValue(asset.ownerProfileId) ||
      !isNonEmptyServerValue(asset.bucket) ||
      !isNonEmptyServerValue(asset.objectKey) ||
      grant.grantId !== request.selector.grantId ||
      grant.assetKind !== request.selector.assetKind ||
      grant.assetId !== request.selector.assetId ||
      grant.status !== "ACTIVE" ||
      !structuralScopeIsValid(grant.visibility, repositoryResult.record)
    ) {
      return blocked(generatedAt, "not_found_or_forbidden")
    }

    const authorization = resolveOwnerOsVisibilityCapability({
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

    if (!authorization.allowed) {
      return blocked(generatedAt, "not_found_or_forbidden")
    }

    if (
      asset.state !== "ACTIVE" ||
      !activeRetentionIsValid(asset.activeUntilIso, now)
    ) {
      return blocked(generatedAt, "resource_unavailable", grant.visibility)
    }

    if (asset.scanStatus !== "NOT_REQUIRED" && asset.scanStatus !== "PASSED") {
      return blocked(generatedAt, "scan_not_ready", grant.visibility)
    }

    if (
      dependencies.presigner.mode !== "disposable_fixture" ||
      dependencies.presigner.networkEnabled !== false
    ) {
      return blocked(generatedAt, "temporary_unavailable", grant.visibility)
    }

    let presigned
    try {
      presigned = await dependencies.presigner.createDownloadUrl({
        bucket: asset.bucket,
        objectKey: asset.objectKey,
        expiresInSeconds: DOWNLOAD_TTL_SECONDS,
      })
    } catch {
      return blocked(generatedAt, "temporary_unavailable", grant.visibility)
    }

    if (!safeFixturePresignerResult(presigned)) {
      return blocked(generatedAt, "temporary_unavailable", grant.visibility)
    }

    const decisionDto = toOwnerOsVisibilityCapabilityDecisionDto(authorization)
    return result({
      status: "ready_fixture_download",
      failureCode: null,
      generatedAt,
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
  resolveUser: requireUser,
  repository: disabledContextRepository,
  presigner: disabledFixturePresigner,
  now: () => new Date(),
})

export async function resolveLibraryAssetContextDownload(
  request: LibraryAssetContextDownloadRequest,
) {
  return protectedResolver(request)
}
