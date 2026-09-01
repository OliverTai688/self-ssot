import "server-only"

import type {
  OwnerOsCLevelClearance,
  OwnerOsCompanyPublicationState,
  OwnerOsVisibilityCapabilityDecisionDto,
  OwnerOsVisibilityIdentity,
  OwnerOsVisibilityLevel,
} from "@/lib/contracts/owneros-visibility-capability.contract"
import type {
  TeamProjectCapabilityInput,
  TeamWorkspaceCapabilityInput,
} from "@/lib/contracts/team-workspace-capability.contract"

export const LIBRARY_ASSET_CONTEXT_RESOLVER_TASK_ID = "R2STORE-012" as const

export const LIBRARY_ASSET_CONTEXT_RESOLVER_MODE =
  "protected_server_exact_mode_no_r2_network" as const

export type LibraryAssetContextResolverExecutionMode =
  | "protected_runtime_disabled"
  | "disposable_fixture"

export type LibraryAssetKind = "FILE" | "MEDIA"

export type LibraryAssetContextSelector = {
  assetKind: LibraryAssetKind
  assetId: string
  grantId: string
}

export type LibraryAssetContextDownloadRequest = {
  selector: LibraryAssetContextSelector
}

export type LibraryAssetGrantStatus =
  | "PENDING_REVIEW"
  | "ACTIVE"
  | "REVOKED"
  | "ARCHIVED"

export type LibraryAssetScanStatus =
  | "NOT_REQUIRED"
  | "PENDING"
  | "PASSED"
  | "FAILED"

export type LibraryAssetContextAssetRecord = {
  assetKind: LibraryAssetKind
  assetId: string
  ownerProfileId: string
  bucket: string
  objectKey: string
  state: "ACTIVE" | "ARCHIVED" | "DELETED"
  scanStatus: LibraryAssetScanStatus
  activeUntilIso: string | null
}

export type LibraryAssetContextGrantRecord = {
  grantId: string
  assetKind: LibraryAssetKind
  assetId: string
  status: LibraryAssetGrantStatus
  visibility: Exclude<OwnerOsVisibilityLevel, "EXTERNAL_CLIENT">
  ownerProfileId: string | null
  personalWorkspaceId: string | null
  workspaceId: string | null
  projectId: string | null
  companyPublicationState: OwnerOsCompanyPublicationState
}

export type LibraryAssetContextResolutionRecord = {
  identity: OwnerOsVisibilityIdentity
  asset: LibraryAssetContextAssetRecord
  grant: LibraryAssetContextGrantRecord
  teamProjectContext: TeamProjectCapabilityInput | null
  companyWorkspaceContext: TeamWorkspaceCapabilityInput | null
  cLevelClearance: OwnerOsCLevelClearance | null
}

export type LibraryAssetContextRepositoryResult =
  | {
      status: "found"
      record: LibraryAssetContextResolutionRecord
    }
  | {
      status: "not_found"
    }
  | {
      status: "unavailable"
      reasonCode: "repository_unavailable"
    }

export type LibraryAssetContextDisabledRepository = {
  mode: "disabled_no_schema"
  configuredDatabaseReadEnabled: false
}

export type LibraryAssetContextFixtureRepository = {
  mode: "disposable_fixture"
  configuredDatabaseReadEnabled: false
  loadBySelector(input: {
    authenticatedProfileId: string
    selector: LibraryAssetContextSelector
  }): Promise<LibraryAssetContextRepositoryResult>
}

export type LibraryAssetContextRepository =
  | LibraryAssetContextDisabledRepository
  | LibraryAssetContextFixtureRepository

export type LibraryAssetDisabledPresigner = {
  mode: "disabled_no_network"
  networkEnabled: false
}

export type LibraryAssetFixturePresigner = {
  mode: "disposable_fixture"
  networkEnabled: false
  createDownloadUrl(input: {
    bucket: string
    objectKey: string
    expiresInSeconds: 300
  }): Promise<{
    downloadUrl: string
    expiresInSeconds: number
  }>
}

export type LibraryAssetContextPresigner =
  | LibraryAssetDisabledPresigner
  | LibraryAssetFixturePresigner

export type ExistingOwnerScopedAssetRecord = {
  id: string
  ownerId: string
  bucket: string
  objectKey: string
  scanStatus: LibraryAssetScanStatus
  deletedAt: Date | null
}

export type ExistingOwnerScopedAssetLookupResult =
  | {
      status: "found"
      asset: LibraryAssetContextAssetRecord
    }
  | {
      status: "not_found_or_forbidden"
    }

export type ExistingOwnerScopedAssetLookup = (input: {
  authenticatedProfileId: string
  assetKind: LibraryAssetKind
  assetId: string
}) => Promise<ExistingOwnerScopedAssetLookupResult>

export type LibraryAssetContextDownloadStatus =
  | "ready_fixture_download"
  | "blocked"
  | "unavailable_no_schema"
  | "failure_safe"

export type LibraryAssetContextDownloadFailureCode =
  | "invalid_request"
  | "dependency_mode_mismatch"
  | "repository_result_invalid"
  | "presigner_result_invalid"
  | "not_found_or_forbidden"
  | "resource_unavailable"
  | "scan_not_ready"
  | "repository_unavailable"
  | "temporary_unavailable"

export type LibraryAssetContextDownloadReceipt = {
  assetRef: string
  grantRef: string
  visibility: Exclude<OwnerOsVisibilityLevel, "EXTERNAL_CLIENT">
  downloadUrl: string
  expiresInSeconds: 300
  cacheControl: "no-store"
  authorization: OwnerOsVisibilityCapabilityDecisionDto
}

export type LibraryAssetContextDownloadAuditEnvelope = {
  eventRef:
    | "library.asset.download.fixture-allowed"
    | "library.asset.download.denied"
    | "library.asset.download.unavailable"
    | "library.asset.download.failed"
  decision: "allow_fixture" | "deny" | "unavailable" | "failure"
  code: LibraryAssetContextDownloadFailureCode | "allowed"
  operation: "SIGNED_DOWNLOAD"
  visibility: OwnerOsVisibilityLevel | null
  persisted: false
  identityRedacted: true
  objectKeyStored: false
  bucketStored: false
  downloadUrlStored: false
  externalAgentDatabaseAccess: false
}

export type LibraryAssetContextExecutionTruth = {
  executionMode: LibraryAssetContextResolverExecutionMode | "unrecognized"
  repositoryMode:
    | LibraryAssetContextRepository["mode"]
    | "unrecognized"
  presignerMode: LibraryAssetContextPresigner["mode"] | "unrecognized"
  dataMode:
    | "no_formal_persistence"
    | "disposable_fixture"
    | "unavailable_mode_mismatch"
  repositoryReadAttempted: boolean
  repositoryReadSucceeded: boolean
  fixturePresignAttempted: boolean
  fixturePresignSucceeded: boolean
  configuredDatabaseReadAttempted: false
  configuredDatabaseReadSucceeded: false
  realR2PresignAttempted: false
  realR2PresignSucceeded: false
}

export type LibraryAssetContextDownloadResult = {
  taskId: typeof LIBRARY_ASSET_CONTEXT_RESOLVER_TASK_ID
  mode: typeof LIBRARY_ASSET_CONTEXT_RESOLVER_MODE
  status: LibraryAssetContextDownloadStatus
  failureCode: LibraryAssetContextDownloadFailureCode | null
  generatedAt: string
  receipt: LibraryAssetContextDownloadReceipt | null
  audit: LibraryAssetContextDownloadAuditEnvelope
  execution: LibraryAssetContextExecutionTruth
  runtime: typeof LIBRARY_ASSET_CONTEXT_RESOLVER_RUNTIME
  nanda: typeof LIBRARY_ASSET_CONTEXT_RESOLVER_NANDA
}

export const LIBRARY_ASSET_CONTEXT_RESOLVER_RUNTIME = {
  prismaSchemaEdited: false,
  executableMigrationCreated: false,
  configuredDatabaseReadEnabled: false,
  configuredDatabaseWriteEnabled: false,
  realR2PresigningEnabled: false,
  networkEnabled: false,
  routeHandlerCreated: false,
  serverActionCreated: false,
  productUiChanged: false,
  permissionWriteEnabled: false,
  publicOutputEnabled: false,
  gateAchievementChanged: false,
} as const

export const LIBRARY_ASSET_CONTEXT_RESOLVER_NANDA = {
  identity: "existing_internal_agent_identities_unchanged",
  provider: "none_fixture_only",
  lifecycle: "protected_internal_asset_resolver_fixture",
  endpoints: [] as const,
  protocols: ["internal_bff_service_contract"] as const,
  capabilities: [
    "authorize_asset_context_before_presign",
    "enforce_exact_execution_repository_presigner_mode_pair",
    "coalesce_missing_and_forbidden",
    "emit_no_secret_download_receipt",
    "report_repository_and_presign_execution_truth",
  ] as const,
  skills: [] as const,
  auth: "requireUser_then_server_loaded_asset_grant_and_relationship_facts",
  trust: "selector_is_not_authority_and_external_agents_never_access_database_or_r2",
  observability: "ui_safe_result_plus_no_secret_nonpersisted_audit_envelope",
  registryStatus: "not_registered",
  externalAgentDatabaseAccess: false,
  externalRegisterable: false,
} as const

export const LIBRARY_ASSET_CONTEXT_RESOLVER_APPROVAL_BOUNDARY = {
  schemaDisposableImplementationApproval:
    "APPROVE_R2STORE_010_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION",
  configuredDatabaseApplyAuthorized: false,
  productionDatabaseApplyAuthorized: false,
  realR2ExecutionAuthorized: false,
  permissionPublicationAuthorized: false,
  deploymentAuthorized: false,
  publicOutputAuthorized: false,
} as const
