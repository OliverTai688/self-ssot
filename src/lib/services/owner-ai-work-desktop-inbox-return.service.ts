import "server-only"

import { createHash } from "node:crypto"

import {
  OWNER_AI_WORK_DESKTOP_INBOX_RETURN_MODE,
  OWNER_AI_WORK_DESKTOP_INBOX_RETURN_NANDA,
  OWNER_AI_WORK_DESKTOP_INBOX_RETURN_RUNTIME,
  OWNER_AI_WORK_DESKTOP_INBOX_RETURN_TASK_ID,
  type OwnerAIWorkDesktopInboxReturnAuditEnvelope,
  type OwnerAIWorkDesktopInboxReturnFailureCode,
  type OwnerAIWorkDesktopInboxReturnFixtureSnapshot,
  type OwnerAIWorkDesktopInboxReturnRepository,
  type OwnerAIWorkDesktopInboxReturnRepositoryInput,
  type OwnerAIWorkDesktopInboxReturnRequest,
  type OwnerAIWorkDesktopInboxReturnResult,
} from "@/lib/contracts/owner-ai-work-desktop-inbox-return.contract"
import type { OwnerAIWorkDesktopConversationLoaderResult } from "@/lib/contracts/owner-ai-work-desktop-conversation-loader.contract"
import { loadOwnerAIWorkDesktopConversation } from "@/lib/services/owner-ai-work-desktop-conversation.service"

const CONVERSATION_ID_PATTERN = /^oc_[a-zA-Z0-9_-]{6,80}$/
const INBOX_ITEM_ID_PATTERN = /^inbox_[a-zA-Z0-9_-]{6,80}$/
const CLIENT_REQUEST_ID_PATTERN = /^req_[a-zA-Z0-9_-]{6,80}$/
const SECRET_LIKE_PATTERN =
  /(?:postgres(?:ql)?:\/\/|supabase_|service[_-]?role|bearer\s+[a-z0-9._-]+|api[_-]?key\s*[:=]|access[_-]?token\s*[:=]|refresh[_-]?token\s*[:=]|sk-(?:live|test|proj)-[a-z0-9_-]+)/i
const MAX_BODY_LENGTH = 4_000

type InboxReturnDependencies = {
  loadConversation(request: {
    conversationId: string
  }): Promise<OwnerAIWorkDesktopConversationLoaderResult>
  repository: OwnerAIWorkDesktopInboxReturnRepository
  now: () => Date
}

function makeContentFingerprint(
  conversationId: string,
  inboxItemId: string,
  normalizedBodyText: string,
) {
  return createHash("sha256")
    .update(`${conversationId}\u0000${inboxItemId}\u0000${normalizedBodyText}`)
    .digest("hex")
}

function auditEnvelope({
  eventRef,
  decision,
  reasonCode,
  generatedAt,
  requestRef = null,
  conversationRef = null,
  inboxItemRef = null,
  returnPathRef = null,
  messageRef = null,
  bodyLength = 0,
  disposableFixtureRecorded = false,
}: {
  eventRef: OwnerAIWorkDesktopInboxReturnAuditEnvelope["eventRef"]
  decision: OwnerAIWorkDesktopInboxReturnAuditEnvelope["decision"]
  reasonCode: OwnerAIWorkDesktopInboxReturnFailureCode | null
  generatedAt: string
  requestRef?: string | null
  conversationRef?: string | null
  inboxItemRef?: string | null
  returnPathRef?: string | null
  messageRef?: string | null
  bodyLength?: number
  disposableFixtureRecorded?: boolean
}): OwnerAIWorkDesktopInboxReturnAuditEnvelope {
  return {
    eventRef,
    decision,
    reasonCode,
    requestRef,
    conversationRef,
    inboxItemRef,
    returnPathRef,
    messageRef,
    bodyLength,
    generatedAt,
    auditPersisted: false,
    disposableFixtureRecorded,
    identityRedacted: true,
    messageBodyStoredInAudit: false,
    secretStoredInAudit: false,
    actionExecuted: false,
    approvalStateChanged: false,
  }
}

function result({
  status,
  generatedAt,
  failureCode,
  receipt = null,
  audit,
}: {
  status: OwnerAIWorkDesktopInboxReturnResult["status"]
  generatedAt: string
  failureCode: OwnerAIWorkDesktopInboxReturnFailureCode | null
  receipt?: OwnerAIWorkDesktopInboxReturnResult["receipt"]
  audit: OwnerAIWorkDesktopInboxReturnAuditEnvelope
}): OwnerAIWorkDesktopInboxReturnResult {
  return {
    taskId: OWNER_AI_WORK_DESKTOP_INBOX_RETURN_TASK_ID,
    mode: OWNER_AI_WORK_DESKTOP_INBOX_RETURN_MODE,
    status,
    generatedAt,
    failureCode,
    receipt,
    audit,
    runtime: OWNER_AI_WORK_DESKTOP_INBOX_RETURN_RUNTIME,
    nanda: OWNER_AI_WORK_DESKTOP_INBOX_RETURN_NANDA,
  }
}

function blocked(
  generatedAt: string,
  failureCode: OwnerAIWorkDesktopInboxReturnFailureCode,
  refs: Partial<
    Pick<
      OwnerAIWorkDesktopInboxReturnAuditEnvelope,
      | "requestRef"
      | "conversationRef"
      | "inboxItemRef"
      | "returnPathRef"
      | "bodyLength"
    >
  > = {},
) {
  return result({
    status:
      failureCode === "conversation_schema_not_approved" ||
      failureCode === "repository_unavailable"
        ? "unavailable_no_persistence"
        : failureCode === "repository_failure"
          ? "failure_safe"
          : "blocked",
    generatedAt,
    failureCode,
    audit: auditEnvelope({
      eventRef:
        failureCode === "conversation_schema_not_approved" ||
        failureCode === "repository_unavailable"
          ? "owner-conversation.inbox-return.unavailable"
          : failureCode === "repository_failure"
            ? "owner-conversation.inbox-return.failed"
            : "owner-conversation.inbox-return.blocked",
      decision:
        failureCode === "conversation_schema_not_approved" ||
        failureCode === "repository_unavailable"
          ? "unavailable"
          : failureCode === "repository_failure"
            ? "failure"
            : "deny",
      reasonCode: failureCode,
      generatedAt,
      ...refs,
    }),
  })
}

function eligibleReturnPath(loaded: OwnerAIWorkDesktopConversationLoaderResult) {
  const thread = loaded.thread
  const returnPath = thread?.inboxReturnPath
  if (!thread || !returnPath) return null
  if (
    thread.route !== "/inbox" ||
    thread.kind !== "inbox_return_thread" ||
    thread.status !== "open" ||
    thread.archivedAtIso !== null ||
    returnPath.originConversationId !== thread.conversationId ||
    returnPath.originRoute !== "/inbox"
  ) {
    return null
  }
  return returnPath
}

export function createOwnerAIWorkDesktopInboxReturnExecutor(
  dependencies: InboxReturnDependencies,
) {
  return async function executeOwnerAIWorkDesktopInboxReturn(
    request: OwnerAIWorkDesktopInboxReturnRequest,
  ): Promise<OwnerAIWorkDesktopInboxReturnResult> {
    const generatedAt = dependencies.now().toISOString()
    const conversationId = request.conversationId.trim()
    const inboxItemId = request.inboxItemId.trim()
    const clientRequestId = request.clientRequestId.trim()
    const normalizedBodyText = request.bodyText.trim()

    if (
      !CONVERSATION_ID_PATTERN.test(conversationId) ||
      !INBOX_ITEM_ID_PATTERN.test(inboxItemId) ||
      !CLIENT_REQUEST_ID_PATTERN.test(clientRequestId)
    ) {
      return blocked(generatedAt, "invalid_request")
    }

    const safeRefs = {
      requestRef: clientRequestId,
      conversationRef: conversationId,
      inboxItemRef: inboxItemId,
      bodyLength: normalizedBodyText.length,
    } as const

    if (
      !normalizedBodyText ||
      normalizedBodyText.length > MAX_BODY_LENGTH ||
      SECRET_LIKE_PATTERN.test(normalizedBodyText)
    ) {
      return blocked(generatedAt, "unsafe_reply_text", safeRefs)
    }

    const loaded = await dependencies.loadConversation({ conversationId })
    if (loaded.status !== "ready_personal_private" || !loaded.thread) {
      return blocked(generatedAt, "conversation_unavailable", safeRefs)
    }

    const returnPath = eligibleReturnPath(loaded)
    if (!returnPath || returnPath.inboxItemId !== inboxItemId) {
      return blocked(generatedAt, "return_path_unavailable", safeRefs)
    }

    const returnRefs = { ...safeRefs, returnPathRef: returnPath.returnPathId }
    if (returnPath.status !== "open") {
      return blocked(generatedAt, "return_path_closed", returnRefs)
    }

    if (
      returnPath.replyPolicy !== "free_text_only" ||
      !returnPath.allowedActionRiskClasses.includes("low_risk_draft") ||
      !returnPath.blockedActionRiskClasses.includes("owner_review_required") ||
      !returnPath.blockedActionRiskClasses.includes("high_risk_blocked")
    ) {
      return blocked(generatedAt, "reply_policy_blocked", returnRefs)
    }

    const repositoryInput: OwnerAIWorkDesktopInboxReturnRepositoryInput = {
      conversationId,
      inboxItemId,
      returnPathId: returnPath.returnPathId,
      clientRequestId,
      normalizedBodyText,
      contentFingerprint: makeContentFingerprint(
        conversationId,
        inboxItemId,
        normalizedBodyText,
      ),
      recordedAt: generatedAt,
    }

    let repositoryResult
    try {
      repositoryResult = await dependencies.repository.appendProposal(repositoryInput)
    } catch {
      return blocked(generatedAt, "repository_failure", returnRefs)
    }

    if (repositoryResult.status === "unavailable") {
      return blocked(generatedAt, repositoryResult.reasonCode, returnRefs)
    }
    if (repositoryResult.status === "idempotency_conflict") {
      return blocked(generatedAt, "idempotency_conflict", returnRefs)
    }

    const replayed = repositoryResult.status === "replayed_fixture"
    return result({
      status: replayed ? "proposal_fixture_replayed" : "proposal_fixture_recorded",
      generatedAt,
      failureCode: null,
      receipt: repositoryResult.receipt,
      audit: auditEnvelope({
        eventRef: replayed
          ? "owner-conversation.inbox-return.fixture-replayed"
          : "owner-conversation.inbox-return.fixture-recorded",
        decision: replayed ? "replay_fixture" : "allow_fixture",
        reasonCode: null,
        generatedAt,
        requestRef: clientRequestId,
        conversationRef: conversationId,
        inboxItemRef: inboxItemId,
        returnPathRef: returnPath.returnPathId,
        messageRef: repositoryResult.receipt.messageRef,
        bodyLength: normalizedBodyText.length,
        disposableFixtureRecorded: true,
      }),
    })
  }
}

export const ownerAIWorkDesktopDisabledInboxReturnRepository: OwnerAIWorkDesktopInboxReturnRepository = {
  mode: "disabled_no_schema",
  async appendProposal() {
    return {
      status: "unavailable",
      reasonCode: "conversation_schema_not_approved",
    }
  },
}

export function createOwnerAIWorkDesktopInboxReturnFixtureRepository() {
  const entries = new Map<
    string,
    {
      input: OwnerAIWorkDesktopInboxReturnRepositoryInput
      receipt: NonNullable<OwnerAIWorkDesktopInboxReturnResult["receipt"]>
    }
  >()

  const repository: OwnerAIWorkDesktopInboxReturnRepository = {
    mode: "fixture_disposable",
    async appendProposal(input) {
      const key = `${input.conversationId}:${input.clientRequestId}`
      const existing = entries.get(key)
      if (existing) {
        return existing.input.contentFingerprint === input.contentFingerprint &&
          existing.input.inboxItemId === input.inboxItemId &&
          existing.input.returnPathId === input.returnPathId
          ? { status: "replayed_fixture", receipt: existing.receipt }
          : { status: "idempotency_conflict" }
      }

      const receipt = {
        requestRef: input.clientRequestId,
        conversationRef: input.conversationId,
        inboxItemRef: input.inboxItemId,
        returnPathRef: input.returnPathId,
        messageRef: `fixture-message:${input.clientRequestId}`,
        auditEventRef: `fixture-audit:${input.clientRequestId}`,
        bodyLength: input.normalizedBodyText.length,
        ownerReviewRequired: true,
        actionExecuted: false,
        approvalStateChanged: false,
        durable: false,
        storageScope: "fixture_disposable",
        recordedAt: input.recordedAt,
      } as const
      entries.set(key, { input: { ...input }, receipt })
      return { status: "appended_fixture", receipt }
    },
  }

  function snapshot(): OwnerAIWorkDesktopInboxReturnFixtureSnapshot {
    return {
      entryCount: entries.size,
      entries: [...entries.values()].map(({ input, receipt }) => ({
        conversationRef: input.conversationId,
        inboxItemRef: input.inboxItemId,
        returnPathRef: input.returnPathId,
        requestRef: input.clientRequestId,
        messageRef: receipt.messageRef,
        bodyLength: input.normalizedBodyText.length,
        contentFingerprint: input.contentFingerprint,
      })),
    }
  }

  return { repository, snapshot }
}

const protectedInboxReturnExecutor = createOwnerAIWorkDesktopInboxReturnExecutor({
  loadConversation: loadOwnerAIWorkDesktopConversation,
  repository: ownerAIWorkDesktopDisabledInboxReturnRepository,
  now: () => new Date(),
})

export async function executeOwnerAIWorkDesktopInboxReturn(
  request: OwnerAIWorkDesktopInboxReturnRequest,
) {
  return protectedInboxReturnExecutor(request)
}
