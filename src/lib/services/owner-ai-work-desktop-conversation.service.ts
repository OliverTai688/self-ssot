import "server-only"

import {
  OWNER_AI_WORK_DESKTOP_CONVERSATION_RUNTIME_REQUIRED_AUTHZ_CHECKS,
  type OwnerAIWorkDesktopContextResolutionCheckDto,
  type OwnerAIWorkDesktopConversationThreadDto,
} from "@/lib/contracts/owner-ai-work-desktop-conversation-runtime.contract"
import {
  OWNER_AI_WORK_DESKTOP_CONVERSATION_LOADER_MODE,
  OWNER_AI_WORK_DESKTOP_CONVERSATION_LOADER_NANDA,
  OWNER_AI_WORK_DESKTOP_CONVERSATION_LOADER_RUNTIME,
  OWNER_AI_WORK_DESKTOP_CONVERSATION_LOADER_TASK_ID,
  type OwnerAIWorkDesktopConversationLoaderRequest,
  type OwnerAIWorkDesktopConversationLoaderResult,
  type OwnerAIWorkDesktopConversationRecord,
  type OwnerAIWorkDesktopConversationRepository,
} from "@/lib/contracts/owner-ai-work-desktop-conversation-loader.contract"
import {
  requireUser,
  type AuthenticatedUser,
} from "@/lib/services/auth.service"

const CONVERSATION_ID_PATTERN = /^oc_[a-zA-Z0-9_-]{6,80}$/

const disabledConversationRepository: OwnerAIWorkDesktopConversationRepository = {
  mode: "disabled_no_schema",
  async findByConversationId() {
    return {
      status: "unavailable",
      reasonCode: "conversation_schema_not_approved",
    }
  },
}

type OwnerAIWorkDesktopConversationLoaderDependencies = {
  resolveUser: () => Promise<AuthenticatedUser>
  repository: OwnerAIWorkDesktopConversationRepository
  now: () => Date
}

function makeCheck(
  checkId: OwnerAIWorkDesktopContextResolutionCheckDto["checkId"],
  passed: boolean,
  failureCode: string | null = null,
  redactedReason: string | null = null,
): OwnerAIWorkDesktopContextResolutionCheckDto {
  return { checkId, passed, failureCode, redactedReason }
}

function buildResult({
  status,
  generatedAt,
  thread = null,
  checks,
  decision,
  reasonCode,
}: {
  status: OwnerAIWorkDesktopConversationLoaderResult["status"]
  generatedAt: string
  thread?: OwnerAIWorkDesktopConversationThreadDto | null
  checks: readonly OwnerAIWorkDesktopContextResolutionCheckDto[]
  decision: OwnerAIWorkDesktopConversationLoaderResult["audit"]["decision"]
  reasonCode: string | null
}): OwnerAIWorkDesktopConversationLoaderResult {
  return {
    taskId: OWNER_AI_WORK_DESKTOP_CONVERSATION_LOADER_TASK_ID,
    mode: OWNER_AI_WORK_DESKTOP_CONVERSATION_LOADER_MODE,
    status,
    generatedAt,
    thread,
    checks,
    audit: {
      eventRef:
        decision === "allow"
          ? "owner-conversation.read.allowed"
          : decision === "deny"
            ? "owner-conversation.read.denied"
            : "owner-conversation.read.unavailable",
      decision,
      reasonCode,
      persisted: false,
      identityRedacted: true,
    },
    runtime: OWNER_AI_WORK_DESKTOP_CONVERSATION_LOADER_RUNTIME,
    nanda: OWNER_AI_WORK_DESKTOP_CONVERSATION_LOADER_NANDA,
  }
}

function hasCompleteAllowedContext(record: OwnerAIWorkDesktopConversationRecord) {
  const contextPackage = record.thread.latestContextPackage
  if (!contextPackage) return true
  if (
    contextPackage.conversationId !== record.thread.conversationId ||
    contextPackage.visibility !== "personal_private" ||
    contextPackage.status !== "resolved" ||
    contextPackage.deniedRefCount !== 0
  ) {
    return false
  }

  const checkMap = new Map(
    contextPackage.resolutionChecks.map((check) => [check.checkId, check]),
  )

  return (
    OWNER_AI_WORK_DESKTOP_CONVERSATION_RUNTIME_REQUIRED_AUTHZ_CHECKS.every(
      (checkId) => checkMap.get(checkId)?.passed === true,
    ) &&
    contextPackage.sourceRefs.every(
      (sourceRef) =>
        sourceRef.visibility === "personal_private" &&
        sourceRef.resolvedStatus === "allowed" &&
        sourceRef.redactionClass !== "blocked_secret_or_high_risk",
    )
  )
}

function hasValidInboxReturnPath(record: OwnerAIWorkDesktopConversationRecord) {
  const returnPath = record.thread.inboxReturnPath
  if (!returnPath) return true
  return (
    returnPath.originConversationId === record.thread.conversationId &&
    returnPath.originRoute === record.thread.route &&
    returnPath.replyPolicy === "free_text_only" &&
    !returnPath.allowedActionRiskClasses.includes("high_risk_blocked") &&
    returnPath.blockedActionRiskClasses.includes("high_risk_blocked")
  )
}

function hasValidMessageGraph(record: OwnerAIWorkDesktopConversationRecord) {
  const contextPackageId = record.thread.latestContextPackage?.contextPackageId ?? null
  const returnPathId = record.thread.inboxReturnPath?.returnPathId ?? null

  return record.thread.messages.every(
    (message) =>
      message.conversationId === record.thread.conversationId &&
      (!message.contextPackageId || message.contextPackageId === contextPackageId) &&
      (!message.returnPathId || message.returnPathId === returnPathId),
  )
}

function canReadPersonalPrivateRecord(
  record: OwnerAIWorkDesktopConversationRecord,
  user: AuthenticatedUser,
) {
  return (
    record.ownerProfileId === user.id &&
    record.workspaceOwnerProfileId === user.id &&
    record.thread.visibility === "personal_private" &&
    record.thread.runtimeMode === "personal_private_first_slice" &&
    hasCompleteAllowedContext(record) &&
    hasValidInboxReturnPath(record) &&
    hasValidMessageGraph(record)
  )
}

function mapThread(record: OwnerAIWorkDesktopConversationRecord): OwnerAIWorkDesktopConversationThreadDto {
  return {
    ...record.thread,
    ownerProfileRef: "owner:self",
    workspaceRef: "workspace:personal-private",
    messages: record.thread.messages.map((message) => ({ ...message })),
    latestContextPackage: record.thread.latestContextPackage
      ? {
          ...record.thread.latestContextPackage,
          sourceRefs: record.thread.latestContextPackage.sourceRefs.map((sourceRef) => ({
            ...sourceRef,
          })),
          resolutionChecks: record.thread.latestContextPackage.resolutionChecks.map((check) => ({
            ...check,
          })),
        }
      : null,
    inboxReturnPath: record.thread.inboxReturnPath
      ? {
          ...record.thread.inboxReturnPath,
          allowedActionRiskClasses: [...record.thread.inboxReturnPath.allowedActionRiskClasses],
          blockedActionRiskClasses: [...record.thread.inboxReturnPath.blockedActionRiskClasses],
          auditEventIds: [...record.thread.inboxReturnPath.auditEventIds],
        }
      : null,
  }
}

export function createOwnerAIWorkDesktopConversationLoader(
  dependencies: OwnerAIWorkDesktopConversationLoaderDependencies,
) {
  return async function loadOwnerAIWorkDesktopConversation(
    request: OwnerAIWorkDesktopConversationLoaderRequest,
  ): Promise<OwnerAIWorkDesktopConversationLoaderResult> {
    const user = await dependencies.resolveUser()
    if (!user.id) throw new Error("Unauthorized")

    const generatedAt = dependencies.now().toISOString()
    const conversationId = request.conversationId.trim()
    const requireUserCheck = makeCheck("requireUser", true)

    if (!CONVERSATION_ID_PATTERN.test(conversationId)) {
      return buildResult({
        status: "invalid_request",
        generatedAt,
        checks: [
          requireUserCheck,
          makeCheck("personal_private_scope", false, "invalid_conversation_id", "Invalid request."),
        ],
        decision: "deny",
        reasonCode: "invalid_conversation_id",
      })
    }

    const repositoryResult = await dependencies.repository.findByConversationId(conversationId)

    if (repositoryResult.status === "unavailable") {
      return buildResult({
        status: "unavailable_no_persistence",
        generatedAt,
        checks: [
          requireUserCheck,
          makeCheck(
            "audit_event_required",
            true,
            null,
            "UI-safe unavailable audit envelope prepared; persistence is disabled.",
          ),
        ],
        decision: "unavailable",
        reasonCode: repositoryResult.reasonCode,
      })
    }

    if (
      repositoryResult.status === "not_found" ||
      !canReadPersonalPrivateRecord(repositoryResult.record, user)
    ) {
      return buildResult({
        status: "not_found_or_forbidden",
        generatedAt,
        checks: [
          requireUserCheck,
          makeCheck(
            "negative_cross_owner",
            true,
            null,
            "Record existence and authorization outcome are intentionally coalesced.",
          ),
          makeCheck(
            "personal_private_scope",
            false,
            "not_found_or_forbidden",
            "Conversation is unavailable.",
          ),
        ],
        decision: "deny",
        reasonCode: "not_found_or_forbidden",
      })
    }

    return buildResult({
      status: "ready_personal_private",
      generatedAt,
      thread: mapThread(repositoryResult.record),
      checks: OWNER_AI_WORK_DESKTOP_CONVERSATION_RUNTIME_REQUIRED_AUTHZ_CHECKS.map((checkId) =>
        makeCheck(checkId, true),
      ),
      decision: "allow",
      reasonCode: null,
    })
  }
}

const protectedConversationLoader = createOwnerAIWorkDesktopConversationLoader({
  resolveUser: requireUser,
  repository: disabledConversationRepository,
  now: () => new Date(),
})

export async function loadOwnerAIWorkDesktopConversation(
  request: OwnerAIWorkDesktopConversationLoaderRequest,
) {
  return protectedConversationLoader(request)
}
