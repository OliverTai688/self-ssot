import "server-only"

import { createHash } from "node:crypto"

import {
  OWNER_AI_WORK_DESKTOP_INBOX_RETURN_MODE,
  OWNER_AI_WORK_DESKTOP_INBOX_RETURN_NANDA,
  OWNER_AI_WORK_DESKTOP_INBOX_RETURN_RUNTIME,
  OWNER_AI_WORK_DESKTOP_INBOX_RETURN_TASK_ID,
  type OwnerAIWorkDesktopInboxReturnAuditEnvelope,
  type OwnerAIWorkDesktopInboxReturnExecutionMode,
  type OwnerAIWorkDesktopInboxReturnFailureCode,
  type OwnerAIWorkDesktopInboxReturnFixtureSnapshot,
  type OwnerAIWorkDesktopInboxReturnReceipt,
  type OwnerAIWorkDesktopInboxReturnRepository,
  type OwnerAIWorkDesktopInboxReturnRepositoryInput,
  type OwnerAIWorkDesktopInboxReturnRequest,
  type OwnerAIWorkDesktopInboxReturnResult,
} from "@/lib/contracts/owner-ai-work-desktop-inbox-return.contract"
import type { OwnerAIWorkDesktopConversationLoaderResult } from "@/lib/contracts/owner-ai-work-desktop-conversation-loader.contract"
import {
  requireUser,
  type AuthenticatedUser,
} from "@/lib/services/auth.service"
import { loadOwnerAIWorkDesktopConversation } from "@/lib/services/owner-ai-work-desktop-conversation.service"

const CONVERSATION_ID_PATTERN = /^oc_[a-zA-Z0-9_-]{6,80}$/
const INBOX_ITEM_ID_PATTERN = /^inbox_[a-zA-Z0-9_-]{6,80}$/
const RETURN_PATH_ID_PATTERN = /^return_[a-zA-Z0-9_-]{6,80}$/
const CLIENT_REQUEST_ID_PATTERN = /^req_[a-zA-Z0-9_-]{6,80}$/
const SECRET_LIKE_PATTERN =
  /(?:postgres(?:ql)?:\/\/|supabase_|service[_-]?role|bearer\s+[a-z0-9._-]+|api[_-]?key\s*[:=]|access[_-]?token\s*[:=]|refresh[_-]?token\s*[:=]|sk-(?:live|test|proj)-[a-z0-9_-]+)/i
const MAX_BODY_LENGTH = 4_000
const OPAQUE_RECEIPT_REF_PATTERN = /^[a-zA-Z0-9:_-]{6,160}$/

type InboxReturnDependencies = {
  executionMode: OwnerAIWorkDesktopInboxReturnExecutionMode
  resolveUser: () => Promise<AuthenticatedUser>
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

function hasExactRepositoryMode(
  executionMode: OwnerAIWorkDesktopInboxReturnExecutionMode,
  repositoryMode: OwnerAIWorkDesktopInboxReturnRepository["mode"],
) {
  return (
    (executionMode === "protected_runtime_disabled" &&
      repositoryMode === "disabled_no_schema") ||
    (executionMode === "disposable_fixture" &&
      repositoryMode === "fixture_disposable")
  )
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isSafeOpaqueReceiptRef(value: unknown): value is string {
  return (
    typeof value === "string" &&
    OPAQUE_RECEIPT_REF_PATTERN.test(value) &&
    !SECRET_LIKE_PATTERN.test(value)
  )
}

function isCanonicalIsoAtOrBefore(value: string, upperBound: string) {
  const parsed = new Date(value)
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString() === value &&
    parsed.getTime() <= new Date(upperBound).getTime()
  )
}

function sanitizeRepositoryReceipt(
  value: unknown,
  input: OwnerAIWorkDesktopInboxReturnRepositoryInput,
  replayed: boolean,
): OwnerAIWorkDesktopInboxReturnReceipt | null {
  if (!isObject(value)) return null
  const recordedAt = value.recordedAt
  if (typeof recordedAt !== "string") return null
  if (
    value.requestRef !== input.clientRequestId ||
    value.conversationRef !== input.conversationId ||
    value.inboxItemRef !== input.inboxItemId ||
    value.returnPathRef !== input.returnPathId ||
    value.bodyLength !== input.normalizedBodyText.length ||
    value.ownerReviewRequired !== true ||
    value.actionExecuted !== false ||
    value.approvalStateChanged !== false ||
    value.durable !== false ||
    value.storageScope !== "fixture_disposable" ||
    (replayed
      ? !isCanonicalIsoAtOrBefore(recordedAt, input.recordedAt)
      : recordedAt !== input.recordedAt) ||
    !isSafeOpaqueReceiptRef(value.messageRef) ||
    !isSafeOpaqueReceiptRef(value.auditEventRef)
  ) {
    return null
  }

  return {
    requestRef: input.clientRequestId,
    conversationRef: input.conversationId,
    inboxItemRef: input.inboxItemId,
    returnPathRef: input.returnPathId,
    messageRef: value.messageRef,
    auditEventRef: value.auditEventRef,
    bodyLength: input.normalizedBodyText.length,
    ownerReviewRequired: true,
    actionExecuted: false,
    approvalStateChanged: false,
    durable: false,
    storageScope: "fixture_disposable",
    recordedAt,
  }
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
  executionMode,
  repositoryMode,
  dataMode,
  repositoryAppendAttempted = false,
  repositoryAppendSucceeded = false,
  failureCode,
  receipt = null,
  audit,
}: {
  status: OwnerAIWorkDesktopInboxReturnResult["status"]
  generatedAt: string
  executionMode: OwnerAIWorkDesktopInboxReturnExecutionMode
  repositoryMode: OwnerAIWorkDesktopInboxReturnRepository["mode"]
  dataMode: OwnerAIWorkDesktopInboxReturnResult["dataMode"]
  repositoryAppendAttempted?: boolean
  repositoryAppendSucceeded?: boolean
  failureCode: OwnerAIWorkDesktopInboxReturnFailureCode | null
  receipt?: OwnerAIWorkDesktopInboxReturnResult["receipt"]
  audit: OwnerAIWorkDesktopInboxReturnAuditEnvelope
}): OwnerAIWorkDesktopInboxReturnResult {
  return {
    taskId: OWNER_AI_WORK_DESKTOP_INBOX_RETURN_TASK_ID,
    mode: OWNER_AI_WORK_DESKTOP_INBOX_RETURN_MODE,
    status,
    generatedAt,
    executionMode,
    repositoryMode,
    dataMode,
    repositoryAppendAttempted,
    repositoryAppendSucceeded,
    configuredDatabaseWriteAttempted: false,
    configuredDatabaseWriteSucceeded: false,
    durablePersistenceSucceeded: false,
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
  execution: {
    executionMode: OwnerAIWorkDesktopInboxReturnExecutionMode
    repositoryMode: OwnerAIWorkDesktopInboxReturnRepository["mode"]
    dataMode: OwnerAIWorkDesktopInboxReturnResult["dataMode"]
    repositoryAppendAttempted?: boolean
  },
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
  const unavailable =
    failureCode === "conversation_schema_not_approved" ||
    failureCode === "repository_unavailable" ||
    failureCode === "repository_mode_mismatch"
  const repositoryFailure =
    failureCode === "repository_failure" ||
    failureCode === "repository_contract_invalid"

  return result({
    status: unavailable
      ? "unavailable_no_persistence"
      : repositoryFailure
        ? "failure_safe"
        : "blocked",
    generatedAt,
    ...execution,
    failureCode,
    audit: auditEnvelope({
      eventRef: unavailable
        ? "owner-conversation.inbox-return.unavailable"
        : repositoryFailure
          ? "owner-conversation.inbox-return.failed"
          : "owner-conversation.inbox-return.blocked",
      decision: unavailable ? "unavailable" : repositoryFailure ? "failure" : "deny",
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
    try {
      const user = await dependencies.resolveUser()
      if (!user.id) throw new Error("Unauthorized")
    } catch {
      throw new Error("Unauthorized")
    }

    let generatedAt: string
    try {
      generatedAt = dependencies.now().toISOString()
    } catch {
      throw new Error("Inbox return unavailable")
    }

    const exactModePair = hasExactRepositoryMode(
      dependencies.executionMode,
      dependencies.repository.mode,
    )
    const execution = {
      executionMode: dependencies.executionMode,
      repositoryMode: dependencies.repository.mode,
      dataMode: exactModePair
        ? dependencies.executionMode === "disposable_fixture"
          ? ("disposable_fixture" as const)
          : ("no_formal_persistence" as const)
        : ("unavailable_mode_mismatch" as const),
    }

    if (!exactModePair) {
      return blocked(generatedAt, "repository_mode_mismatch", execution)
    }

    if (
      dependencies.executionMode === "protected_runtime_disabled" ||
      dependencies.repository.mode === "disabled_no_schema"
    ) {
      return blocked(generatedAt, "conversation_schema_not_approved", execution)
    }

    const requestRecord: Record<string, unknown> | null = isObject(request)
      ? request
      : null
    const conversationId =
      typeof requestRecord?.conversationId === "string"
        ? requestRecord.conversationId.trim()
        : ""
    const inboxItemId =
      typeof requestRecord?.inboxItemId === "string"
        ? requestRecord.inboxItemId.trim()
        : ""
    const clientRequestId =
      typeof requestRecord?.clientRequestId === "string"
        ? requestRecord.clientRequestId.trim()
        : ""
    const normalizedBodyText =
      typeof requestRecord?.bodyText === "string" ? requestRecord.bodyText.trim() : ""

    if (
      !CONVERSATION_ID_PATTERN.test(conversationId) ||
      !INBOX_ITEM_ID_PATTERN.test(inboxItemId) ||
      !CLIENT_REQUEST_ID_PATTERN.test(clientRequestId) ||
      SECRET_LIKE_PATTERN.test(conversationId) ||
      SECRET_LIKE_PATTERN.test(inboxItemId) ||
      SECRET_LIKE_PATTERN.test(clientRequestId)
    ) {
      return blocked(generatedAt, "invalid_request", execution)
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
      return blocked(generatedAt, "unsafe_reply_text", execution, safeRefs)
    }

    let loaded: OwnerAIWorkDesktopConversationLoaderResult
    try {
      loaded = await dependencies.loadConversation({ conversationId })
    } catch {
      return blocked(generatedAt, "conversation_unavailable", execution, safeRefs)
    }
    if (loaded.status !== "ready_personal_private" || !loaded.thread) {
      return blocked(generatedAt, "conversation_unavailable", execution, safeRefs)
    }

    const returnPath = eligibleReturnPath(loaded)
    if (!returnPath || returnPath.inboxItemId !== inboxItemId) {
      return blocked(generatedAt, "return_path_unavailable", execution, safeRefs)
    }
    if (
      !RETURN_PATH_ID_PATTERN.test(returnPath.returnPathId) ||
      SECRET_LIKE_PATTERN.test(returnPath.returnPathId)
    ) {
      return blocked(generatedAt, "return_path_unavailable", execution, safeRefs)
    }

    const returnRefs = { ...safeRefs, returnPathRef: returnPath.returnPathId }
    if (returnPath.status !== "open") {
      return blocked(generatedAt, "return_path_closed", execution, returnRefs)
    }

    if (
      returnPath.replyPolicy !== "free_text_only" ||
      !returnPath.allowedActionRiskClasses.includes("low_risk_draft") ||
      !returnPath.blockedActionRiskClasses.includes("owner_review_required") ||
      !returnPath.blockedActionRiskClasses.includes("high_risk_blocked")
    ) {
      return blocked(generatedAt, "reply_policy_blocked", execution, returnRefs)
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

    let repositoryResult: unknown
    try {
      repositoryResult = await dependencies.repository.appendProposal(repositoryInput)
    } catch {
      return blocked(
        generatedAt,
        "repository_failure",
        { ...execution, repositoryAppendAttempted: true },
        returnRefs,
      )
    }

    if (!isObject(repositoryResult) || typeof repositoryResult.status !== "string") {
      return blocked(
        generatedAt,
        "repository_contract_invalid",
        { ...execution, repositoryAppendAttempted: true },
        returnRefs,
      )
    }

    if (repositoryResult.status === "unavailable") {
      if (repositoryResult.reasonCode !== "repository_unavailable") {
        return blocked(
          generatedAt,
          "repository_contract_invalid",
          { ...execution, repositoryAppendAttempted: true },
          returnRefs,
        )
      }
      return blocked(
        generatedAt,
        "repository_unavailable",
        { ...execution, repositoryAppendAttempted: true },
        returnRefs,
      )
    }
    if (repositoryResult.status === "idempotency_conflict") {
      return blocked(
        generatedAt,
        "idempotency_conflict",
        { ...execution, repositoryAppendAttempted: true },
        returnRefs,
      )
    }
    if (
      repositoryResult.status !== "appended_fixture" &&
      repositoryResult.status !== "replayed_fixture"
    ) {
      return blocked(
        generatedAt,
        "repository_contract_invalid",
        { ...execution, repositoryAppendAttempted: true },
        returnRefs,
      )
    }

    const replayed = repositoryResult.status === "replayed_fixture"
    const receipt = sanitizeRepositoryReceipt(
      repositoryResult.receipt,
      repositoryInput,
      replayed,
    )
    if (!receipt) {
      return blocked(
        generatedAt,
        "repository_contract_invalid",
        { ...execution, repositoryAppendAttempted: true },
        returnRefs,
      )
    }

    return result({
      status: replayed ? "proposal_fixture_replayed" : "proposal_fixture_recorded",
      generatedAt,
      ...execution,
      repositoryAppendAttempted: true,
      repositoryAppendSucceeded: !replayed,
      failureCode: null,
      receipt,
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
        messageRef: receipt.messageRef,
        bodyLength: normalizedBodyText.length,
        disposableFixtureRecorded: !replayed,
      }),
    })
  }
}

export const ownerAIWorkDesktopDisabledInboxReturnRepository: OwnerAIWorkDesktopInboxReturnRepository = {
  mode: "disabled_no_schema",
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
  executionMode: "protected_runtime_disabled",
  resolveUser: requireUser,
  loadConversation: loadOwnerAIWorkDesktopConversation,
  repository: ownerAIWorkDesktopDisabledInboxReturnRepository,
  now: () => new Date(),
})

export async function executeOwnerAIWorkDesktopInboxReturn(
  request: OwnerAIWorkDesktopInboxReturnRequest,
) {
  return protectedInboxReturnExecutor(request)
}
