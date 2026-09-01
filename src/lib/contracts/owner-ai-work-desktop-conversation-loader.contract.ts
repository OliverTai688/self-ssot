import type {
  OwnerAIWorkDesktopContextResolutionCheckDto,
  OwnerAIWorkDesktopConversationThreadDto,
} from "@/lib/contracts/owner-ai-work-desktop-conversation-runtime.contract"

export const OWNER_AI_WORK_DESKTOP_CONVERSATION_LOADER_TASK_ID = "OWNEROS-002D" as const

export const OWNER_AI_WORK_DESKTOP_CONVERSATION_LOADER_MODE =
  "protected_personal_private_loader_no_persistence" as const

export type OwnerAIWorkDesktopConversationLoaderRequest = {
  conversationId: string
}

export type OwnerAIWorkDesktopConversationRecord = {
  ownerProfileId: string
  workspaceOwnerProfileId: string
  thread: Omit<OwnerAIWorkDesktopConversationThreadDto, "ownerProfileRef" | "workspaceRef">
}

export type OwnerAIWorkDesktopConversationRepositoryReadResult =
  | {
      status: "found"
      record: OwnerAIWorkDesktopConversationRecord
    }
  | {
      status: "not_found"
    }
  | {
      status: "unavailable"
      reasonCode: "conversation_schema_not_approved" | "repository_unavailable"
    }

export type OwnerAIWorkDesktopConversationRepository = {
  mode: "disabled_no_schema" | "fixture_disposable"
  findByConversationId(
    conversationId: string,
  ): Promise<OwnerAIWorkDesktopConversationRepositoryReadResult>
}

export type OwnerAIWorkDesktopConversationLoaderStatus =
  | "ready_personal_private"
  | "invalid_request"
  | "not_found_or_forbidden"
  | "unavailable_no_persistence"

export type OwnerAIWorkDesktopConversationLoaderResult = {
  taskId: typeof OWNER_AI_WORK_DESKTOP_CONVERSATION_LOADER_TASK_ID
  mode: typeof OWNER_AI_WORK_DESKTOP_CONVERSATION_LOADER_MODE
  status: OwnerAIWorkDesktopConversationLoaderStatus
  generatedAt: string
  thread: OwnerAIWorkDesktopConversationThreadDto | null
  checks: readonly OwnerAIWorkDesktopContextResolutionCheckDto[]
  audit: {
    eventRef:
      | "owner-conversation.read.allowed"
      | "owner-conversation.read.denied"
      | "owner-conversation.read.unavailable"
    decision: "allow" | "deny" | "unavailable"
    reasonCode: string | null
    persisted: false
    identityRedacted: true
  }
  runtime: typeof OWNER_AI_WORK_DESKTOP_CONVERSATION_LOADER_RUNTIME
  nanda: typeof OWNER_AI_WORK_DESKTOP_CONVERSATION_LOADER_NANDA
}

export const OWNER_AI_WORK_DESKTOP_CONVERSATION_LOADER_RUNTIME = {
  protectedServerLoaderCreated: true,
  requireUserAtEntry: true,
  personalPrivateOnly: true,
  callerSuppliedOwnerIdAllowed: false,
  schemaMigrationIncluded: false,
  conversationDatabaseReadEnabled: false,
  conversationDatabaseWriteEnabled: false,
  routeHandlerCreated: false,
  serverActionCreated: false,
  providerExecutionEnabled: false,
  inboxReplyWriteEnabled: false,
  publicOutputEnabled: false,
  externalAgentDatabaseAccess: false,
  externalRegisterable: false,
} as const

export const OWNER_AI_WORK_DESKTOP_CONVERSATION_LOADER_NANDA = {
  identity: "owner-ai-work-desktop-conversation-loader",
  provider: "none",
  lifecycle: "internal_protected_loader_no_persistence",
  endpoints: [] as const,
  protocols: ["internal_bff_service_contract"] as const,
  capabilities: ["load_personal_private_conversation"] as const,
  skills: ["authorized_context_resolution"] as const,
  auth: "requireUser_plus_service_authorization",
  trust: "personal_private_fail_closed",
  observability: "ui_safe_audit_envelope_no_persistence",
  registryStatus: "not_registered",
  externalRegisterable: false,
} as const

export const OWNER_AI_WORK_DESKTOP_CONVERSATION_LOADER_STOP_CONDITIONS = [
  "Stop before Prisma schema or migration edits without OWNEROS-002C approval.",
  "Stop before configured or production Conversation database reads or writes.",
  "Stop before route handlers, Server Actions, provider execution, Inbox reply writes, or public output.",
  "Stop before team, Company, C-level, Client Portal, or external-agent context expansion.",
] as const
