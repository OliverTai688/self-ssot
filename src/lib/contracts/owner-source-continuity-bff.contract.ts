export const OWNER_SOURCE_CONTINUITY_BFF_TASK_ID = "OWNEROS-009" as const

export const OWNER_SOURCE_CONTINUITY_BFF_MODE =
  "protected_owner_source_continuity_fixture_no_network" as const

export const OWNER_SOURCE_CONTINUITY_PROVIDERS = [
  "line",
  "google_drive",
  "gmail",
] as const

export type OwnerSourceContinuityProvider =
  (typeof OWNER_SOURCE_CONTINUITY_PROVIDERS)[number]

export type OwnerSourceContinuityRequest = {
  operation: "preview_incremental_continuity"
  connectionOpaqueId: string
  expectedProvider: OwnerSourceContinuityProvider
}

export type OwnerSourceContinuityConnectionRecord = {
  ownerProfileId: string
  connectionOpaqueId: string
  provider: OwnerSourceContinuityProvider
  lifecycle: "active_owner_consented" | "paused" | "revoked" | "blocked"
  authorizationState: "connected" | "reauth_required"
  scope: {
    kind: "line_group" | "drive_folder" | "gmail_query"
    scopeOpaqueRef: string
    consentVersion: "owner-source-consent-v1"
    retentionDays: number
    visibility: "personal_private_owner"
    redactionVersion: "source-redaction-v1"
  }
  cursor: {
    version: number
    cursorOpaqueRef: string
  }
}

export type OwnerSourceContinuityRepositoryResult =
  | { status: "found"; record: OwnerSourceContinuityConnectionRecord }
  | { status: "not_found" }
  | {
      status: "unavailable"
      reasonCode: "source_connection_schema_not_approved" | "repository_unavailable"
    }

export type OwnerSourceContinuityRepository = {
  mode: "disabled_no_schema" | "fixture_disposable"
  findForOwner(input: {
    ownerProfileId: string
    connectionOpaqueId: string
  }): Promise<OwnerSourceContinuityRepositoryResult>
}

export type OwnerSourceContinuityAdapterRequest = {
  operation: "preview_incremental_continuity"
  provider: OwnerSourceContinuityProvider
  requestRef: string
  connectionToken: "connection-1"
  scopeToken: "scope-1"
  cursorVersion: number
}

export type OwnerSourceContinuityNormalizedItem = {
  itemRefToken: string
  eventKind:
    | "message_created"
    | "message_unsent"
    | "file_revision_created"
    | "file_trashed"
    | "message_discovered"
    | "message_deleted"
  sourceKind: "line_message" | "drive_file_revision" | "gmail_message_metadata"
  sourceVersionRefToken: string
  observedAtIso: string
  contentIncluded: false
}

export type OwnerSourceContinuityAdapterResult =
  | {
      status: "success"
      provider: OwnerSourceContinuityProvider
      cursorVersionBefore: number
      cursorVersionAfter: number
      replayState: "new" | "replayed"
      items: readonly OwnerSourceContinuityNormalizedItem[]
      rawProviderPayloadIncluded: false
      nativeProviderIdIncluded: false
      secretMaterialIncluded: false
    }
  | {
      status: "failure"
      code: "adapter_unavailable" | "fixture_failure" | "fixture_timeout"
    }

export type OwnerSourceContinuityAdapter = {
  mode: "disabled_no_provider" | "deterministic_fixture"
  preview(
    request: OwnerSourceContinuityAdapterRequest,
  ): Promise<OwnerSourceContinuityAdapterResult>
}

export type OwnerSourceContinuityFailureCode =
  | "invalid_request"
  | "connection_unavailable"
  | "connection_not_active"
  | "authorization_not_connected"
  | "provider_mismatch"
  | "scope_not_approved"
  | "consent_invalid"
  | "retention_policy_mismatch"
  | "cursor_invalid"
  | "adapter_unavailable"
  | "adapter_failure"
  | "adapter_contract_invalid"
  | "replay_rejected"
  | "stale_cursor"

export type OwnerSourceContinuityItemDto = {
  itemRef: string
  provider: OwnerSourceContinuityProvider
  eventKind: OwnerSourceContinuityNormalizedItem["eventKind"]
  sourceKind: OwnerSourceContinuityNormalizedItem["sourceKind"]
  sourceVersionRef: string
  observedAtIso: string
  contentIncluded: false
}

export type OwnerSourceContinuityAuditEnvelope = {
  eventRef:
    | "owner-source.continuity.fixture.ready"
    | "owner-source.continuity.blocked"
    | "owner-source.continuity.unavailable"
    | "owner-source.continuity.fixture.failed"
  decision: "allow_fixture" | "deny" | "unavailable" | "failure"
  reasonCode: OwnerSourceContinuityFailureCode | null
  requestRef: string | null
  connectionRef: string | null
  provider: OwnerSourceContinuityProvider | null
  itemRefs: readonly string[]
  itemCount: number
  generatedAt: string
  persisted: false
  identityRedacted: true
  sourceBodyStored: false
  rawProviderPayloadStored: false
  nativeProviderIdStored: false
  providerSecretStored: false
  rawCursorStored: false
}

export type OwnerSourceContinuityResult = {
  taskId: typeof OWNER_SOURCE_CONTINUITY_BFF_TASK_ID
  mode: typeof OWNER_SOURCE_CONTINUITY_BFF_MODE
  status: "continuity_proposal_ready" | "blocked" | "fixture_failure_safe"
  generatedAt: string
  failureCode: OwnerSourceContinuityFailureCode | null
  continuity: {
    connectionRef: string
    provider: OwnerSourceContinuityProvider
    items: readonly OwnerSourceContinuityItemDto[]
    cursorReceipt: {
      versionBefore: number
      versionAfter: number
      replaySafe: true
      persisted: false
    }
    ownerReviewRequired: true
    providerCallExecuted: false
    persisted: false
  } | null
  audit: OwnerSourceContinuityAuditEnvelope
  runtime: typeof OWNER_SOURCE_CONTINUITY_RUNTIME
  nanda: typeof OWNER_SOURCE_CONTINUITY_NANDA
}

export const OWNER_SOURCE_CONTINUITY_RUNTIME = {
  protectedServerCompositionCreated: true,
  requireUserAtEntry: true,
  callerSuppliedOwnerIdAllowed: false,
  fixtureRepositoryEnabledForProof: true,
  formalDatabaseReadEnabled: false,
  databaseWriteEnabled: false,
  realProviderExecutionEnabled: false,
  networkCallEnabled: false,
  providerSecretReadEnabled: false,
  rawProviderPayloadReadEnabled: false,
  routeHandlerCreated: false,
  serverActionCreated: false,
  moduleFinalWriteEnabled: false,
  publicOutputEnabled: false,
  externalAgentDatabaseAccess: false,
  externalRegisterable: false,
} as const

export const OWNER_SOURCE_CONTINUITY_NANDA = {
  identity: "owner-source-continuity-bff-fixture",
  provider: "fixture:line-drive-gmail",
  lifecycle: "internal_protected_fixture",
  endpoints: [] as const,
  protocols: ["internal_bff_service_contract"] as const,
  capabilities: [
    "resolve_owner_scoped_source_connection",
    "preview_normalized_source_continuity_fixture",
    "emit_no_secret_provenance_receipt",
  ] as const,
  skills: ["source_continuity_review"] as const,
  auth: "requireUser_plus_owner_scoped_connection_authorization",
  trust: "deterministic_injected_adapters_no_network",
  observability: "no_body_no_secret_draft_audit_envelope",
  registryStatus: "not_registered",
  externalRegisterable: false,
} as const

export const OWNER_SOURCE_CONTINUITY_STOP_CONDITIONS = [
  "Stop before OAuth, webhook, polling, provider SDK, network, secret, or environment-based provider execution.",
  "Stop before Prisma/schema/migration/configured-database reads or writes without separate approval.",
  "Stop before source-body ingestion, cursor persistence, module final writes, routes, or Server Actions.",
  "Stop before Team/Company/public/external-agent scope, external registration, or any Gate achievement claim.",
] as const
