import type { OwnerAIWorkDesktopAgentLearningRequest } from "@/lib/contracts/owner-ai-work-desktop-agent-learning.contract"

export const OWNER_AI_WORK_DESKTOP_PRIVATE_VERTICAL_TASK_ID = "OWNEROS-QA-002" as const

export const OWNER_AI_WORK_DESKTOP_PRIVATE_VERTICAL_MODE =
  "protected_personal_private_disposable_vertical_fixture" as const

export type OwnerAIWorkDesktopPrivateVerticalRequest = {
  conversationId: string
  messageId: string
  inboxItemId: string
  clientRequestId: string
  replyText: string
  learningWindowStartIso: string
  learningWindowEndIso: string
  learningFocusDate: string
}

export type OwnerAIWorkDesktopPrivateVerticalLearningStageRequest = {
  request: OwnerAIWorkDesktopAgentLearningRequest
  correlationSourceRef: string
  upstreamRefs: {
    providerRequestRef: string
    inboxRequestRef: string
    inboxMessageRef: string
  }
}

export type OwnerAIWorkDesktopPrivateVerticalStage =
  | "provider_proposal"
  | "inbox_return"
  | "agent_learning"

export type OwnerAIWorkDesktopPrivateVerticalFailureCode =
  | "invalid_request"
  | "provider_stage_blocked"
  | "provider_stage_failure"
  | "inbox_stage_blocked"
  | "inbox_stage_failure"
  | "agent_learning_stage_blocked"
  | "agent_learning_stage_failure"
  | "correlation_evidence_missing"

export type OwnerAIWorkDesktopPrivateVerticalStageAudit = {
  stage: OwnerAIWorkDesktopPrivateVerticalStage
  outcome: "allowed_fixture" | "replayed_fixture" | "blocked" | "failure"
  upstreamEventRef: string
  reasonCode: string | null
}

export type OwnerAIWorkDesktopPrivateVerticalCorrelationManifest = {
  correlationRef: string
  conversationRef: string
  messageRef: string
  contextPackageRef: string
  providerRequestRef: string
  inboxRequestRef: string
  inboxItemRef: string
  inboxReturnPathRef: string
  inboxMessageRef: string
  learningWindowRef: string
  learningSourceRef: string
  dailyDiaryRefs: readonly string[]
  weeklyRollupRefs: readonly string[]
  candidateRefs: readonly string[]
  providerProposalBodyStored: false
  inboxReplyBodyStored: false
  identityStored: false
  durable: false
}

export type OwnerAIWorkDesktopPrivateVerticalResult = {
  taskId: typeof OWNER_AI_WORK_DESKTOP_PRIVATE_VERTICAL_TASK_ID
  mode: typeof OWNER_AI_WORK_DESKTOP_PRIVATE_VERTICAL_MODE
  status:
    | "vertical_fixture_ready"
    | "invalid_request"
    | "blocked_at_provider"
    | "blocked_at_inbox"
    | "blocked_at_agent_learning"
    | "failure_safe"
  generatedAt: string
  failureCode: OwnerAIWorkDesktopPrivateVerticalFailureCode | null
  completedStages: readonly OwnerAIWorkDesktopPrivateVerticalStage[]
  stoppedAt: OwnerAIWorkDesktopPrivateVerticalStage | "preflight" | null
  correlation: OwnerAIWorkDesktopPrivateVerticalCorrelationManifest | null
  audit: {
    eventRef:
      | "owner-private-vertical.fixture-ready"
      | "owner-private-vertical.blocked"
      | "owner-private-vertical.failed"
    decision: "allow_fixture" | "deny" | "failure"
    correlationRef: string | null
    stages: readonly OwnerAIWorkDesktopPrivateVerticalStageAudit[]
    generatedAt: string
    persisted: false
    identityRedacted: true
    messageBodyStored: false
    providerPayloadStored: false
    secretStored: false
  }
  runtime: typeof OWNER_AI_WORK_DESKTOP_PRIVATE_VERTICAL_RUNTIME
  nanda: typeof OWNER_AI_WORK_DESKTOP_PRIVATE_VERTICAL_NANDA
}

export const OWNER_AI_WORK_DESKTOP_PRIVATE_VERTICAL_RUNTIME = {
  protectedServerOrchestratorCreated: true,
  callerSuppliedOwnerIdAllowed: false,
  personalPrivateOnly: true,
  providerFixtureOnly: true,
  realProviderExecutionEnabled: false,
  networkCallEnabled: false,
  disposableInboxWriteEnabled: true,
  agentLearningFixtureEnabled: true,
  stageOrderedFailClosed: true,
  opaqueCorrelationRequired: true,
  durablePersistenceEnabled: false,
  databaseReadEnabled: false,
  databaseWriteEnabled: false,
  routeHandlerCreated: false,
  serverActionCreated: false,
  productUiChanged: false,
  governanceFilesModified: false,
  skillFilesModified: false,
  runtimeRuleChanged: false,
  publicOutputEnabled: false,
  externalAgentDatabaseAccess: false,
  externalRegisterable: false,
} as const

export const OWNER_AI_WORK_DESKTOP_PRIVATE_VERTICAL_NANDA = {
  identity: "owner-ai-work-desktop-private-vertical-orchestrator",
  provider: "fixture:none",
  lifecycle: "internal_protected_disposable_vertical_proof",
  endpoints: [] as const,
  protocols: ["internal_bff_service_contract"] as const,
  capabilities: [
    "sequence_authorized_provider_proposal",
    "sequence_personal_private_inbox_return",
    "correlate_source_linked_agent_learning",
    "stop_downstream_stages_on_failure",
  ] as const,
  skills: [] as const,
  auth: "requireUser_via_existing_protected_component_services",
  trust: "personal_private_fixture_only_no_autonomous_action",
  observability: "opaque_correlation_and_no_body_stage_audit",
  registryStatus: "not_registered",
  externalRegisterable: false,
} as const

export const OWNER_AI_WORK_DESKTOP_PRIVATE_VERTICAL_STOP_CONDITIONS = [
  "Stop before Prisma, migration, configured database, or durable persistence without exact OWNEROS-002C approval.",
  "Stop before product UI work without an owner-named UI Registry ID and approved proposal.",
  "Stop before real provider, network, deployment, public/shared/C-level output, or external-agent exposure.",
  "Stop if ordered fail-closed execution, shared Personal Private authorization, opaque correlation, idempotency, or no-body/no-identity proof is absent.",
] as const
