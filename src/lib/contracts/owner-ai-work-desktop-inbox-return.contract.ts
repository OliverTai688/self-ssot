export const OWNER_AI_WORK_DESKTOP_INBOX_RETURN_TASK_ID = "OWNEROS-004B" as const
export const OWNER_AI_WORK_DESKTOP_INBOX_RETURN_HARDENING_TASK_ID =
  "OWNEROS-004C" as const

export const OWNER_AI_WORK_DESKTOP_INBOX_RETURN_MODE =
  "protected_personal_private_proposal_return" as const

export type OwnerAIWorkDesktopInboxReturnExecutionMode =
  | "protected_runtime_disabled"
  | "disposable_fixture"

export type OwnerAIWorkDesktopInboxReturnRequest = {
  conversationId: string
  inboxItemId: string
  clientRequestId: string
  bodyText: string
}

export type OwnerAIWorkDesktopInboxReturnRepositoryInput = {
  conversationId: string
  inboxItemId: string
  returnPathId: string
  clientRequestId: string
  normalizedBodyText: string
  contentFingerprint: string
  recordedAt: string
}

export type OwnerAIWorkDesktopInboxReturnReceipt = {
  requestRef: string
  conversationRef: string
  inboxItemRef: string
  returnPathRef: string
  messageRef: string
  auditEventRef: string
  bodyLength: number
  ownerReviewRequired: true
  actionExecuted: false
  approvalStateChanged: false
  durable: false
  storageScope: "fixture_disposable"
  recordedAt: string
}

export type OwnerAIWorkDesktopInboxReturnRepositoryResult =
  | {
      status: "appended_fixture"
      receipt: OwnerAIWorkDesktopInboxReturnReceipt
    }
  | {
      status: "replayed_fixture"
      receipt: OwnerAIWorkDesktopInboxReturnReceipt
    }
  | {
      status: "idempotency_conflict"
    }
  | {
      status: "unavailable"
      reasonCode: "conversation_schema_not_approved" | "repository_unavailable"
    }

export type OwnerAIWorkDesktopInboxReturnRepository =
  | {
      mode: "disabled_no_schema"
    }
  | {
      mode: "fixture_disposable"
      appendProposal(
        input: OwnerAIWorkDesktopInboxReturnRepositoryInput,
      ): Promise<OwnerAIWorkDesktopInboxReturnRepositoryResult>
    }

export type OwnerAIWorkDesktopInboxReturnFailureCode =
  | "invalid_request"
  | "unsafe_reply_text"
  | "conversation_unavailable"
  | "return_path_unavailable"
  | "return_path_closed"
  | "reply_policy_blocked"
  | "idempotency_conflict"
  | "conversation_schema_not_approved"
  | "repository_unavailable"
  | "repository_mode_mismatch"
  | "repository_contract_invalid"
  | "repository_failure"

export type OwnerAIWorkDesktopInboxReturnAuditEnvelope = {
  eventRef:
    | "owner-conversation.inbox-return.fixture-recorded"
    | "owner-conversation.inbox-return.fixture-replayed"
    | "owner-conversation.inbox-return.blocked"
    | "owner-conversation.inbox-return.unavailable"
    | "owner-conversation.inbox-return.failed"
  decision: "allow_fixture" | "replay_fixture" | "deny" | "unavailable" | "failure"
  reasonCode: OwnerAIWorkDesktopInboxReturnFailureCode | null
  requestRef: string | null
  conversationRef: string | null
  inboxItemRef: string | null
  returnPathRef: string | null
  messageRef: string | null
  bodyLength: number
  generatedAt: string
  auditPersisted: false
  disposableFixtureRecorded: boolean
  identityRedacted: true
  messageBodyStoredInAudit: false
  secretStoredInAudit: false
  actionExecuted: false
  approvalStateChanged: false
}

export type OwnerAIWorkDesktopInboxReturnResult = {
  taskId: typeof OWNER_AI_WORK_DESKTOP_INBOX_RETURN_TASK_ID
  mode: typeof OWNER_AI_WORK_DESKTOP_INBOX_RETURN_MODE
  status:
    | "proposal_fixture_recorded"
    | "proposal_fixture_replayed"
    | "blocked"
    | "unavailable_no_persistence"
    | "failure_safe"
  generatedAt: string
  executionMode: OwnerAIWorkDesktopInboxReturnExecutionMode
  repositoryMode: OwnerAIWorkDesktopInboxReturnRepository["mode"]
  dataMode:
    | "no_formal_persistence"
    | "disposable_fixture"
    | "unavailable_mode_mismatch"
  repositoryAppendAttempted: boolean
  repositoryAppendSucceeded: boolean
  configuredDatabaseWriteAttempted: false
  configuredDatabaseWriteSucceeded: false
  durablePersistenceSucceeded: false
  failureCode: OwnerAIWorkDesktopInboxReturnFailureCode | null
  receipt: OwnerAIWorkDesktopInboxReturnReceipt | null
  audit: OwnerAIWorkDesktopInboxReturnAuditEnvelope
  runtime: typeof OWNER_AI_WORK_DESKTOP_INBOX_RETURN_RUNTIME
  nanda: typeof OWNER_AI_WORK_DESKTOP_INBOX_RETURN_NANDA
}

export type OwnerAIWorkDesktopInboxReturnFixtureSnapshot = {
  entryCount: number
  entries: readonly {
    conversationRef: string
    inboxItemRef: string
    returnPathRef: string
    requestRef: string
    messageRef: string
    bodyLength: number
    contentFingerprint: string
  }[]
}

export const OWNER_AI_WORK_DESKTOP_INBOX_RETURN_RUNTIME = {
  protectedServiceCreated: true,
  requireUserPreflightAndProtectedLoader: true,
  personalPrivateOnly: true,
  callerSuppliedOwnerIdAllowed: false,
  freeTextProposalEnabled: true,
  actionExecutionEnabled: false,
  approvalMutationEnabled: false,
  exactExecutionRepositoryModePairing: true,
  disabledModeRepositoryInvocationEnabled: false,
  repositoryReceiptRevalidated: true,
  disposableFixtureWritePathAvailable: true,
  durablePersistenceEnabled: false,
  conversationDatabaseWriteEnabled: false,
  routeHandlerCreated: false,
  serverActionCreated: false,
  providerExecutionEnabled: false,
  productUiChanged: false,
  publicOutputEnabled: false,
  externalAgentDatabaseAccess: false,
  externalRegisterable: false,
} as const

export const OWNER_AI_WORK_DESKTOP_INBOX_RETURN_NANDA = {
  identity: "owner-ai-work-desktop-inbox-return-executor",
  provider: "none",
  lifecycle: "internal_protected_proposal_fixture",
  endpoints: [] as const,
  protocols: ["internal_bff_service_contract"] as const,
  capabilities: [
    "validate_personal_private_inbox_return",
    "enforce_exact_execution_repository_mode_pair",
    "append_disposable_proposal_exactly_once",
    "revalidate_repository_receipt_before_response",
    "emit_no_body_audit_receipt",
  ] as const,
  skills: ["owner_inbox_reply_routing"] as const,
  auth: "requireUser_preflight_plus_protected_conversation_loader_and_return_path_checks",
  trust: "personal_private_proposal_only_no_autonomous_action",
  observability: "deterministic_fixture_proof_and_no_body_audit_envelope",
  registryStatus: "not_registered",
  externalRegisterable: false,
} as const

export const OWNER_AI_WORK_DESKTOP_INBOX_RETURN_STOP_CONDITIONS = [
  "Stop before Prisma schema, migration, configured database, or durable persistence without OWNEROS-002C approval.",
  "Stop before product UI work without an owner-named UI Registry ID and approved proposal.",
  "Stop before route handlers, Server Actions, provider execution, public output, or external-agent exposure.",
  "Stop if authorization, origin, lifecycle, idempotency, no-secret audit, or fail-closed default storage proof is absent.",
  "Stop if execution mode and repository mode can drift, disabled mode can invoke a repository, or repository output can bypass defensive receipt reconstruction.",
] as const
