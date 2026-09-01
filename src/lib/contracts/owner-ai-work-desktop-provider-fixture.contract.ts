export const OWNER_AI_WORK_DESKTOP_PROVIDER_FIXTURE_TASK_ID = "OWNEROS-002E" as const

export const OWNER_AI_WORK_DESKTOP_PROVIDER_FIXTURE_MODE =
  "protected_personal_private_fixture_no_network" as const

export type OwnerAIWorkDesktopProviderFixtureRequest = {
  conversationId: string
  messageId: string
}

export type OwnerAIWorkDesktopProviderContextItem = {
  refToken: string
  sourceType: string
  displayLabel: string
  redactionClass: "metadata_only" | "summary_only" | "content_excerpt" | "owner_private_full"
}

export type OwnerAIWorkDesktopProviderAdapterRequest = {
  requestRef: string
  conversationRef: string
  messageRef: string
  modelRef: "fixture:model:v1"
  messageText: string
  contextItems: readonly OwnerAIWorkDesktopProviderContextItem[]
}

export type OwnerAIWorkDesktopProviderAdapterResult =
  | {
      status: "success"
      response: {
        assistantText: string
        modelRef: "fixture:model:v1"
        finishReason: "fixture_complete"
        inputTokenEstimate: number
        outputTokenEstimate: number
      }
    }
  | {
      status: "failure"
      code: "fixture_failure" | "fixture_timeout" | "adapter_unavailable"
    }

export type OwnerAIWorkDesktopProviderAdapter = {
  mode: "disabled_no_provider" | "fixture_disposable"
  execute(
    request: OwnerAIWorkDesktopProviderAdapterRequest,
  ): Promise<OwnerAIWorkDesktopProviderAdapterResult>
}

export type OwnerAIWorkDesktopProviderFixtureFailureCode =
  | "invalid_request"
  | "conversation_unavailable"
  | "message_unavailable"
  | "context_not_provider_safe"
  | "unsafe_request"
  | "fixture_failure"
  | "fixture_timeout"
  | "adapter_unavailable"

export type OwnerAIWorkDesktopProviderFixtureAuditEnvelope = {
  eventRef:
    | "owner-conversation.provider-fixture.completed"
    | "owner-conversation.provider-fixture.blocked"
    | "owner-conversation.provider-fixture.failed"
    | "owner-conversation.provider-fixture.unavailable"
  decision: "allow_fixture" | "deny" | "failure" | "unavailable"
  reasonCode: OwnerAIWorkDesktopProviderFixtureFailureCode | null
  requestRef: string | null
  conversationRef: string | null
  messageRef: string | null
  contextPackageRef: string | null
  sourceRefIds: readonly string[]
  sourceRefCount: number
  modelRef: "fixture:model:v1" | null
  redactionApplied: boolean
  providerSafe: boolean
  generatedAt: string
  persisted: false
  identityRedacted: true
  messageBodyStored: false
  providerPayloadStored: false
  providerSecretStored: false
}

export type OwnerAIWorkDesktopProviderFixtureResult = {
  taskId: typeof OWNER_AI_WORK_DESKTOP_PROVIDER_FIXTURE_TASK_ID
  mode: typeof OWNER_AI_WORK_DESKTOP_PROVIDER_FIXTURE_MODE
  status: "fixture_proposal_ready" | "blocked" | "fixture_failure_safe"
  generatedAt: string
  failureCode: OwnerAIWorkDesktopProviderFixtureFailureCode | null
  assistantProposal: {
    bodyText: string
    modelRef: "fixture:model:v1"
    finishReason: "fixture_complete"
    ownerReviewRequired: true
    persisted: false
  } | null
  audit: OwnerAIWorkDesktopProviderFixtureAuditEnvelope
  runtime: typeof OWNER_AI_WORK_DESKTOP_PROVIDER_FIXTURE_RUNTIME
  nanda: typeof OWNER_AI_WORK_DESKTOP_PROVIDER_FIXTURE_NANDA
}

export const OWNER_AI_WORK_DESKTOP_PROVIDER_FIXTURE_RUNTIME = {
  protectedServiceCreated: true,
  providerFixtureExecutionEnabled: true,
  realProviderExecutionEnabled: false,
  networkCallEnabled: false,
  providerSecretReadEnabled: false,
  environmentProviderSelectionEnabled: false,
  conversationDatabaseReadEnabled: false,
  conversationDatabaseWriteEnabled: false,
  providerResponsePersistenceEnabled: false,
  routeHandlerCreated: false,
  serverActionCreated: false,
  publicOutputEnabled: false,
  externalAgentDatabaseAccess: false,
  externalRegisterable: false,
} as const

export const OWNER_AI_WORK_DESKTOP_PROVIDER_FIXTURE_NANDA = {
  identity: "owner-ai-work-desktop-provider-fixture",
  provider: "fixture:none",
  lifecycle: "internal_protected_provider_fixture",
  endpoints: [] as const,
  protocols: ["internal_bff_service_contract"] as const,
  capabilities: [
    "build_redacted_provider_request",
    "execute_deterministic_fixture",
    "emit_no_secret_audit_envelope",
  ] as const,
  skills: ["personal_private_context_review"] as const,
  auth: "requireUser_via_protected_conversation_loader",
  trust: "personal_private_provider_safe_fixture_only",
  observability: "draft_no_secret_audit_envelope_no_persistence",
  registryStatus: "not_registered",
  externalRegisterable: false,
} as const

export const OWNER_AI_WORK_DESKTOP_PROVIDER_FIXTURE_STOP_CONDITIONS = [
  "Stop before real provider SDK, network, environment-based provider selection, or secret reads.",
  "Stop before conversation or audit database reads and writes beyond the protected loader contract.",
  "Stop before route handlers, Server Actions, public output, or external-agent exposure.",
  "Stop if Personal Private scope, provider-safe context, redaction, or required authorization proof is absent.",
] as const
