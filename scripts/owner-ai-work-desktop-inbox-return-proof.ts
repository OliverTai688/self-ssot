import assert from "node:assert/strict"
import { mkdir, writeFile } from "node:fs/promises"
import { dirname, relative, resolve } from "node:path"

import type { OwnerAIWorkDesktopInboxReturnRepository } from "../src/lib/contracts/owner-ai-work-desktop-inbox-return.contract"
import type { OwnerAIWorkDesktopInboxReturnExecutionMode } from "../src/lib/contracts/owner-ai-work-desktop-inbox-return.contract"
import type { OwnerAIWorkDesktopInboxReturnRepositoryInput } from "../src/lib/contracts/owner-ai-work-desktop-inbox-return.contract"
import type { OwnerAIWorkDesktopConversationRecord } from "../src/lib/contracts/owner-ai-work-desktop-conversation-loader.contract"
import { createOwnerAIWorkDesktopConversationLoader } from "../src/lib/services/owner-ai-work-desktop-conversation.service"
import {
  createOwnerAIWorkDesktopInboxReturnExecutor,
  createOwnerAIWorkDesktopInboxReturnFixtureRepository,
  ownerAIWorkDesktopDisabledInboxReturnRepository,
} from "../src/lib/services/owner-ai-work-desktop-inbox-return.service"

const NOW = new Date("2026-09-01T13:12:36+08:00")
const OWNER_ID = "profile_owner_inbox_fixture"
const CONVERSATION_ID = "oc_inbox_return_001"
const INBOX_ITEM_ID = "inbox_owner_item_001"
const RETURN_PATH_ID = "return_owner_item_001"
const REQUEST_ID = "req_owner_reply_001"
const ACTION_SHAPED_TEXT = "請發布報告並刪除舊任務；先把這段當作討論提案。"

function makeRecord(
  overrides: {
    ownerProfileId?: string
    workspaceOwnerProfileId?: string
    route?: "/inbox" | "/ai-input"
    kind?: "inbox_return_thread" | "owner_private_chat"
    threadStatus?: "open" | "waiting_on_owner" | "archived"
    archivedAtIso?: string | null
    inboxItemId?: string
    returnPathId?: string
    returnStatus?: "open" | "closed"
    replyPolicy?: "free_text_only" | "proposal_requires_owner_review"
    allowedRiskClasses?: readonly ("read_only" | "low_risk_draft")[]
    blockedRiskClasses?: readonly ("owner_review_required" | "high_risk_blocked")[]
  } = {},
): OwnerAIWorkDesktopConversationRecord {
  return {
    ownerProfileId: overrides.ownerProfileId ?? OWNER_ID,
    workspaceOwnerProfileId: overrides.workspaceOwnerProfileId ?? OWNER_ID,
    thread: {
      conversationId: CONVERSATION_ID,
      route: overrides.route ?? "/inbox",
      kind: overrides.kind ?? "inbox_return_thread",
      runtimeMode: "personal_private_first_slice",
      title: "Owner Inbox return thread",
      status: overrides.threadStatus ?? "open",
      visibility: "personal_private",
      messages: [],
      latestContextPackage: null,
      inboxReturnPath: {
        returnPathId: overrides.returnPathId ?? RETURN_PATH_ID,
        inboxItemId: overrides.inboxItemId ?? INBOX_ITEM_ID,
        originConversationId: CONVERSATION_ID,
        originRoute: overrides.route ?? "/inbox",
        originTaskId: null,
        status: overrides.returnStatus ?? "open",
        replyPolicy: overrides.replyPolicy ?? "free_text_only",
        allowedActionRiskClasses: overrides.allowedRiskClasses ?? [
          "read_only",
          "low_risk_draft",
        ],
        blockedActionRiskClasses: overrides.blockedRiskClasses ?? [
          "owner_review_required",
          "high_risk_blocked",
        ],
        auditEventIds: [],
        retentionClass: "owner_private_default",
        createdAtIso: NOW.toISOString(),
        updatedAtIso: NOW.toISOString(),
      },
      archivedAtIso: overrides.archivedAtIso ?? null,
      updatedAtIso: NOW.toISOString(),
    },
  }
}

function makeLoader(record: OwnerAIWorkDesktopConversationRecord, unauthorized = false) {
  return createOwnerAIWorkDesktopConversationLoader({
    async resolveUser() {
      if (unauthorized) throw new Error("Unauthorized")
      return { id: OWNER_ID, email: "owner@example.invalid", role: "OWNER" }
    },
    repository: {
      mode: "fixture_disposable",
      async findByConversationId(conversationId) {
        return conversationId === CONVERSATION_ID
          ? { status: "found", record }
          : { status: "not_found" }
      },
    },
    now: () => NOW,
  })
}

function request(
  overrides: Partial<{
    conversationId: string
    inboxItemId: string
    clientRequestId: string
    bodyText: string
  }> = {},
) {
  return {
    conversationId: overrides.conversationId ?? CONVERSATION_ID,
    inboxItemId: overrides.inboxItemId ?? INBOX_ITEM_ID,
    clientRequestId: overrides.clientRequestId ?? REQUEST_ID,
    bodyText: overrides.bodyText ?? ACTION_SHAPED_TEXT,
  }
}

function validReceiptFor(input: OwnerAIWorkDesktopInboxReturnRepositoryInput) {
  return {
    requestRef: input.clientRequestId,
    conversationRef: input.conversationId,
    inboxItemRef: input.inboxItemId,
    returnPathRef: input.returnPathId,
    messageRef: `fixture-message:${input.clientRequestId}`,
    auditEventRef: `fixture-audit:${input.clientRequestId}`,
    bodyLength: input.normalizedBodyText.length,
    ownerReviewRequired: true as const,
    actionExecuted: false as const,
    approvalStateChanged: false as const,
    durable: false as const,
    storageScope: "fixture_disposable" as const,
    recordedAt: input.recordedAt,
  }
}

const cases: Array<{ id: string; passed: true }> = []
function pass(id: string, assertion: () => void) {
  assertion()
  cases.push({ id, passed: true })
}

async function main() {
  const fixture = createOwnerAIWorkDesktopInboxReturnFixtureRepository()
  let executionNow = NOW
  const execute = createOwnerAIWorkDesktopInboxReturnExecutor({
    executionMode: "disposable_fixture",
    resolveUser: async () => ({
      id: OWNER_ID,
      email: "owner@example.invalid",
      role: "OWNER",
    }),
    loadConversation: makeLoader(makeRecord()),
    repository: fixture.repository,
    now: () => executionNow,
  })

  const first = await execute(request())
  pass("action_shaped_text_is_recorded_as_proposal_without_action", () => {
    assert.equal(first.status, "proposal_fixture_recorded")
    assert.equal(first.receipt?.ownerReviewRequired, true)
    assert.equal(first.receipt?.actionExecuted, false)
    assert.equal(first.receipt?.approvalStateChanged, false)
    assert.equal(first.receipt?.durable, false)
    assert.equal(first.executionMode, "disposable_fixture")
    assert.equal(first.repositoryMode, "fixture_disposable")
    assert.equal(first.dataMode, "disposable_fixture")
    assert.equal(first.repositoryAppendAttempted, true)
    assert.equal(first.repositoryAppendSucceeded, true)
    assert.equal(first.configuredDatabaseWriteAttempted, false)
    assert.equal(first.configuredDatabaseWriteSucceeded, false)
    assert.equal(first.durablePersistenceSucceeded, false)
    assert.equal(fixture.snapshot().entryCount, 1)
  })

  pass("result_and_audit_omit_body_owner_workspace_and_secret", () => {
    const serialized = JSON.stringify(first)
    assert.equal(serialized.includes(ACTION_SHAPED_TEXT), false)
    assert.equal(serialized.includes(OWNER_ID), false)
    assert.equal(serialized.includes("owner@example.invalid"), false)
    assert.equal(first.audit.messageBodyStoredInAudit, false)
    assert.equal(first.audit.secretStoredInAudit, false)
  })

  executionNow = new Date(NOW.getTime() + 60_000)
  const replay = await execute(request())
  pass("same_request_replays_exactly_once", () => {
    assert.equal(replay.status, "proposal_fixture_replayed")
    assert.equal(replay.receipt?.messageRef, first.receipt?.messageRef)
    assert.equal(replay.receipt?.recordedAt, first.receipt?.recordedAt)
    assert.equal(replay.generatedAt, executionNow.toISOString())
    assert.equal(replay.repositoryAppendAttempted, true)
    assert.equal(replay.repositoryAppendSucceeded, false)
    assert.equal(replay.audit.disposableFixtureRecorded, false)
    assert.equal(fixture.snapshot().entryCount, 1)
  })

  const conflict = await execute(request({ bodyText: "Different content." }))
  pass("same_request_id_with_different_content_conflicts", () => {
    assert.equal(conflict.status, "blocked")
    assert.equal(conflict.failureCode, "idempotency_conflict")
    assert.equal(conflict.repositoryAppendAttempted, true)
    assert.equal(conflict.repositoryAppendSucceeded, false)
    assert.equal(fixture.snapshot().entryCount, 1)
  })

  const concurrentRequest = request({ clientRequestId: "req_owner_reply_002" })
  const concurrent = await Promise.all([execute(concurrentRequest), execute(concurrentRequest)])
  pass("concurrent_duplicate_creates_one_fixture_entry", () => {
    assert.deepEqual(
      concurrent.map((item) => item.status).sort(),
      ["proposal_fixture_recorded", "proposal_fixture_replayed"],
    )
    assert.deepEqual(
      concurrent.map((item) => item.repositoryAppendSucceeded).sort(),
      [false, true],
    )
    assert.equal(fixture.snapshot().entryCount, 2)
  })

  async function executeWith(
    record: OwnerAIWorkDesktopConversationRecord,
    overrides = request({ clientRequestId: `req_negative_${cases.length + 100}` }),
    repository: OwnerAIWorkDesktopInboxReturnRepository = fixture.repository,
    executionMode: OwnerAIWorkDesktopInboxReturnExecutionMode =
      repository.mode === "fixture_disposable"
        ? "disposable_fixture"
        : "protected_runtime_disabled",
  ) {
    return createOwnerAIWorkDesktopInboxReturnExecutor({
      executionMode,
      resolveUser: async () => ({
        id: OWNER_ID,
        email: "owner@example.invalid",
        role: "OWNER",
      }),
      loadConversation: makeLoader(record),
      repository,
      now: () => NOW,
    })(overrides)
  }

  const invalidOrder: string[] = []
  let invalidAppendCalls = 0
  const invalidAfterAuth = await createOwnerAIWorkDesktopInboxReturnExecutor({
    executionMode: "disposable_fixture",
    resolveUser: async () => {
      invalidOrder.push("auth")
      return { id: OWNER_ID, email: "owner@example.invalid", role: "OWNER" }
    },
    async loadConversation() {
      invalidOrder.push("loader")
      return makeLoader(makeRecord())({ conversationId: CONVERSATION_ID })
    },
    repository: {
      mode: "fixture_disposable",
      async appendProposal() {
        invalidAppendCalls += 1
        throw new Error("must-not-run")
      },
    },
    now: () => {
      invalidOrder.push("now")
      return NOW
    },
  })(request({ conversationId: "../../private", clientRequestId: "req_auth_first_001" }))

  const clockOrder: string[] = []
  let clockFailureMessage = ""
  try {
    await createOwnerAIWorkDesktopInboxReturnExecutor({
      executionMode: "disposable_fixture",
      resolveUser: async () => {
        clockOrder.push("auth")
        return { id: OWNER_ID, email: "owner@example.invalid", role: "OWNER" }
      },
      async loadConversation() {
        clockOrder.push("loader")
        return makeLoader(makeRecord())({ conversationId: CONVERSATION_ID })
      },
      repository: fixture.repository,
      now() {
        clockOrder.push("now")
        throw new Error("sk-live-clock-detail")
      },
    })(request({ clientRequestId: "req_clock_failure_001" }))
  } catch (error) {
    clockFailureMessage = error instanceof Error ? error.message : "unknown"
  }
  pass("auth_preflight_runs_before_invalid_request_and_no_loader_or_append_runs", () => {
    assert.equal(invalidAfterAuth.failureCode, "invalid_request")
    assert.deepEqual(invalidOrder, ["auth", "now"])
    assert.equal(invalidAppendCalls, 0)
    assert.deepEqual(clockOrder, ["auth", "now"])
    assert.equal(clockFailureMessage, "Inbox return unavailable")
    assert.equal(clockFailureMessage.includes("sk-live-clock-detail"), false)
  })

  const unauthorizedOrder: string[] = []
  let unauthorizedInvalidMessage = ""
  try {
    await createOwnerAIWorkDesktopInboxReturnExecutor({
      executionMode: "disposable_fixture",
      resolveUser: async () => {
        unauthorizedOrder.push("auth")
        throw new Error("sk-live-auth-detail")
      },
      async loadConversation() {
        unauthorizedOrder.push("loader")
        return makeLoader(makeRecord())({ conversationId: CONVERSATION_ID })
      },
      repository: fixture.repository,
      now: () => {
        unauthorizedOrder.push("now")
        return NOW
      },
    })(request({ conversationId: "../../private", clientRequestId: "req_auth_first_002" }))
  } catch (error) {
    unauthorizedInvalidMessage = error instanceof Error ? error.message : "unknown"
  }
  pass("auth_failure_preempts_invalid_request_without_detail_loader_or_append", () => {
    assert.equal(unauthorizedInvalidMessage, "Unauthorized")
    assert.deepEqual(unauthorizedOrder, ["auth"])
  })

  for (const [executionMode, repository] of [
    [
      "disposable_fixture",
      ownerAIWorkDesktopDisabledInboxReturnRepository,
    ],
    ["protected_runtime_disabled", fixture.repository],
  ] as const) {
    const modeOrder: string[] = []
    const mismatch = await createOwnerAIWorkDesktopInboxReturnExecutor({
      executionMode,
      resolveUser: async () => {
        modeOrder.push("auth")
        return { id: OWNER_ID, email: "owner@example.invalid", role: "OWNER" }
      },
      async loadConversation() {
        modeOrder.push("loader")
        return makeLoader(makeRecord())({ conversationId: CONVERSATION_ID })
      },
      repository,
      now: () => {
        modeOrder.push("now")
        return NOW
      },
    })(request({ clientRequestId: `req_mode_${executionMode}` }))
    pass(`mode_mismatch_${executionMode}_${repository.mode}_fails_after_auth_before_loader`, () => {
      assert.equal(mismatch.failureCode, "repository_mode_mismatch")
      assert.equal(mismatch.dataMode, "unavailable_mode_mismatch")
      assert.equal(mismatch.repositoryAppendAttempted, false)
      assert.deepEqual(modeOrder, ["auth", "now"])
    })
  }

  let maliciousDisabledAppendCalls = 0
  const maliciousDisabledRepository = {
    mode: "disabled_no_schema",
    async appendProposal() {
      maliciousDisabledAppendCalls += 1
      return { status: "appended_fixture" }
    },
  } as unknown as OwnerAIWorkDesktopInboxReturnRepository
  const disabledNoCall = await createOwnerAIWorkDesktopInboxReturnExecutor({
    executionMode: "protected_runtime_disabled",
    resolveUser: async () => ({
      id: OWNER_ID,
      email: "owner@example.invalid",
      role: "OWNER",
    }),
    async loadConversation() {
      throw new Error("disabled-must-not-load")
    },
    repository: maliciousDisabledRepository,
    now: () => NOW,
  })(request({ clientRequestId: "req_disabled_no_call_001" }))
  pass("disabled_pair_never_loads_or_invokes_even_malicious_extra_append", () => {
    assert.equal(disabledNoCall.status, "unavailable_no_persistence")
    assert.equal(disabledNoCall.failureCode, "conversation_schema_not_approved")
    assert.equal(disabledNoCall.dataMode, "no_formal_persistence")
    assert.equal(disabledNoCall.repositoryAppendAttempted, false)
    assert.equal(maliciousDisabledAppendCalls, 0)
  })

  const secretIdentifier = "oc_sk-live-secret_001"
  const secretIdentifierResult = await execute(
    request({
      conversationId: secretIdentifier,
      clientRequestId: "req_secret_identifier_001",
    }),
  )
  pass("secret_like_identifier_is_rejected_after_auth_without_ref_leak", () => {
    assert.equal(secretIdentifierResult.failureCode, "invalid_request")
    assert.equal(JSON.stringify(secretIdentifierResult).includes(secretIdentifier), false)
    assert.equal(secretIdentifierResult.audit.conversationRef, null)
    assert.equal(secretIdentifierResult.repositoryAppendAttempted, false)
  })

  const loaderFailure = await createOwnerAIWorkDesktopInboxReturnExecutor({
    executionMode: "disposable_fixture",
    resolveUser: async () => ({
      id: OWNER_ID,
      email: "owner@example.invalid",
      role: "OWNER",
    }),
    async loadConversation() {
      throw new Error("sk-live-loader-detail")
    },
    repository: fixture.repository,
    now: () => NOW,
  })(request({ clientRequestId: "req_loader_failure_001" }))
  pass("raw_loader_failure_is_coalesced_without_detail_leak", () => {
    assert.equal(loaderFailure.failureCode, "conversation_unavailable")
    assert.equal(JSON.stringify(loaderFailure).includes("sk-live-loader-detail"), false)
    assert.equal(loaderFailure.repositoryAppendAttempted, false)
  })

  const crossOwner = await executeWith(
    makeRecord({ ownerProfileId: "profile_other_owner" }),
  )
  pass("cross_owner_is_coalesced_to_conversation_unavailable", () => {
    assert.equal(crossOwner.failureCode, "conversation_unavailable")
  })

  const wrongItem = await executeWith(makeRecord(), request({
    inboxItemId: "inbox_wrong_item_001",
    clientRequestId: "req_wrong_item_001",
  }))
  const secretReturnPathId = "return_sk-live-secret_001"
  const secretReturnPath = await executeWith(
    makeRecord({ returnPathId: secretReturnPathId }),
  )
  const malformedReturnPath = await executeWith(
    makeRecord({ returnPathId: "return_../bad" }),
  )
  pass("wrong_or_unsafe_inbox_origin_path_is_blocked_without_ref_leak", () => {
    assert.equal(wrongItem.failureCode, "return_path_unavailable")
    assert.equal(secretReturnPath.failureCode, "return_path_unavailable")
    assert.equal(secretReturnPath.repositoryAppendAttempted, false)
    assert.equal(secretReturnPath.audit.returnPathRef, null)
    assert.equal(JSON.stringify(secretReturnPath).includes(secretReturnPathId), false)
    assert.equal(malformedReturnPath.failureCode, "return_path_unavailable")
    assert.equal(malformedReturnPath.repositoryAppendAttempted, false)
    assert.equal(malformedReturnPath.audit.returnPathRef, null)
  })

  const wrongSurface = await executeWith(
    makeRecord({ route: "/ai-input", kind: "owner_private_chat" }),
  )
  pass("non_inbox_conversation_is_blocked", () => {
    assert.equal(wrongSurface.failureCode, "return_path_unavailable")
  })

  const closed = await executeWith(makeRecord({ returnStatus: "closed" }))
  pass("closed_return_path_is_blocked", () => {
    assert.equal(closed.failureCode, "return_path_closed")
  })

  const archived = await executeWith(
    makeRecord({ threadStatus: "archived", archivedAtIso: NOW.toISOString() }),
  )
  pass("archived_thread_is_blocked", () => {
    assert.equal(archived.failureCode, "return_path_unavailable")
  })

  const policy = await executeWith(
    makeRecord({ replyPolicy: "proposal_requires_owner_review" }),
  )
  pass("non_free_text_policy_is_coalesced_by_protected_loader", () => {
    assert.equal(policy.failureCode, "conversation_unavailable")
  })

  const highRiskNotBlocked = await executeWith(
    makeRecord({ blockedRiskClasses: ["owner_review_required"] }),
  )
  pass("missing_high_risk_block_is_coalesced_by_protected_loader", () => {
    assert.equal(highRiskNotBlocked.failureCode, "conversation_unavailable")
  })

  const lowRiskDraftNotAllowed = await executeWith(
    makeRecord({ allowedRiskClasses: ["read_only"] }),
  )
  pass("missing_low_risk_draft_permission_is_rejected_by_executor", () => {
    assert.equal(lowRiskDraftNotAllowed.failureCode, "reply_policy_blocked")
  })

  const ownerReviewNotBlocked = await executeWith(
    makeRecord({ blockedRiskClasses: ["high_risk_blocked"] }),
  )
  pass("missing_owner_review_block_is_rejected_by_executor", () => {
    assert.equal(ownerReviewNotBlocked.failureCode, "reply_policy_blocked")
  })

  const empty = await execute(request({
    clientRequestId: "req_empty_reply_001",
    bodyText: "   ",
  }))
  pass("empty_text_is_rejected", () => {
    assert.equal(empty.failureCode, "unsafe_reply_text")
  })

  const oversized = await execute(request({
    clientRequestId: "req_large_reply_001",
    bodyText: "x".repeat(4_001),
  }))
  pass("oversized_text_is_rejected", () => {
    assert.equal(oversized.failureCode, "unsafe_reply_text")
  })

  const secretLike = await execute(request({
    clientRequestId: "req_secret_reply_001",
    bodyText: "api_key=sk-live-do-not-store",
  }))
  pass("secret_like_text_is_rejected", () => {
    assert.equal(secretLike.failureCode, "unsafe_reply_text")
    assert.equal(JSON.stringify(secretLike).includes("sk-live-do-not-store"), false)
  })

  const malformed = await execute(request({
    conversationId: "../../private",
    clientRequestId: "req_invalid_reply_001",
  }))
  const malformedRuntimeShape = await (
    execute as unknown as (request: unknown) => ReturnType<typeof execute>
  )(null)
  pass("malformed_ids_are_rejected_after_auth_before_conversation_loading", () => {
    assert.equal(malformed.failureCode, "invalid_request")
    assert.equal(malformed.repositoryAppendAttempted, false)
    assert.equal(malformedRuntimeShape.failureCode, "invalid_request")
    assert.equal(malformedRuntimeShape.repositoryAppendAttempted, false)
  })

  const disabled = await executeWith(
    makeRecord(),
    request({ clientRequestId: "req_disabled_reply_001" }),
    ownerAIWorkDesktopDisabledInboxReturnRepository,
  )
  pass("default_repository_is_explicitly_unavailable", () => {
    assert.equal(disabled.status, "unavailable_no_persistence")
    assert.equal(disabled.failureCode, "conversation_schema_not_approved")
    assert.equal(disabled.executionMode, "protected_runtime_disabled")
    assert.equal(disabled.repositoryMode, "disabled_no_schema")
    assert.equal(disabled.dataMode, "no_formal_persistence")
    assert.equal(disabled.repositoryAppendAttempted, false)
    assert.equal(disabled.repositoryAppendSucceeded, false)
  })

  const failed = await executeWith(
    makeRecord(),
    request({ clientRequestId: "req_failed_reply_001" }),
    {
      mode: "fixture_disposable",
      async appendProposal() {
        throw new Error("sk-live-raw-repository-error")
      },
    },
  )
  pass("raw_repository_failure_maps_to_safe_result", () => {
    assert.equal(failed.status, "failure_safe")
    assert.equal(failed.failureCode, "repository_failure")
    assert.equal(JSON.stringify(failed).includes("sk-live-raw-repository-error"), false)
  })

  async function executeRepositoryPayload(
    suffix: string,
    payload: (input: OwnerAIWorkDesktopInboxReturnRepositoryInput) => unknown,
  ) {
    return executeWith(
      makeRecord(),
      request({ clientRequestId: `req_contract_${suffix}` }),
      {
        mode: "fixture_disposable",
        async appendProposal(input) {
          return payload(input) as never
        },
      },
    )
  }

  const unknownStatus = await executeRepositoryPayload("unknown_status", () => ({
    status: "durable_write_succeeded",
    rawBody: "sk-live-unknown-status",
  }))
  pass("unknown_repository_status_fails_safe_without_raw_payload", () => {
    assert.equal(unknownStatus.failureCode, "repository_contract_invalid")
    assert.equal(unknownStatus.receipt, null)
    assert.equal(unknownStatus.repositoryAppendAttempted, true)
    assert.equal(unknownStatus.repositoryAppendSucceeded, false)
    assert.equal(JSON.stringify(unknownStatus).includes("sk-live-unknown-status"), false)
  })

  const invalidUnavailable = await executeRepositoryPayload("bad_unavailable", () => ({
    status: "unavailable",
    reasonCode: "conversation_schema_not_approved",
  }))
  pass("fixture_repository_cannot_impersonate_disabled_schema_state", () => {
    assert.equal(invalidUnavailable.failureCode, "repository_contract_invalid")
  })

  const receiptMutations: readonly [
    string,
    (receipt: Record<string, unknown>) => Record<string, unknown>,
  ][] = [
    ["request_ref", (receipt) => ({ ...receipt, requestRef: "req_other_001" })],
    ["conversation_ref", (receipt) => ({ ...receipt, conversationRef: "oc_other_001" })],
    ["inbox_ref", (receipt) => ({ ...receipt, inboxItemRef: "inbox_other_001" })],
    ["return_path_ref", (receipt) => ({ ...receipt, returnPathRef: "return_other_001" })],
    ["body_length", (receipt) => ({ ...receipt, bodyLength: 999 })],
    ["recorded_at", (receipt) => ({ ...receipt, recordedAt: "2026-01-01T00:00:00.000Z" })],
    ["owner_review", (receipt) => ({ ...receipt, ownerReviewRequired: false })],
    ["action_flag", (receipt) => ({ ...receipt, actionExecuted: true })],
    ["approval_flag", (receipt) => ({ ...receipt, approvalStateChanged: true })],
    ["durable_flag", (receipt) => ({ ...receipt, durable: true })],
    ["storage_scope", (receipt) => ({ ...receipt, storageScope: "formal_database" })],
    ["message_ref", (receipt) => ({ ...receipt, messageRef: "sk-live-receipt-secret" })],
    ["audit_ref", (receipt) => ({ ...receipt, auditEventRef: "sk-live-audit-secret" })],
  ]

  for (const [id, mutate] of receiptMutations) {
    const malformedReceipt = await executeRepositoryPayload(id, (input) => ({
      status: "appended_fixture",
      receipt: mutate(validReceiptFor(input) as unknown as Record<string, unknown>),
    }))
    pass(`malformed_repository_receipt_${id}_fails_safe`, () => {
      assert.equal(malformedReceipt.failureCode, "repository_contract_invalid")
      assert.equal(malformedReceipt.receipt, null)
      assert.equal(malformedReceipt.repositoryAppendAttempted, true)
      assert.equal(malformedReceipt.repositoryAppendSucceeded, false)
      assert.equal(JSON.stringify(malformedReceipt).includes("sk-live-"), false)
    })
  }

  const extraRepositoryFields = await executeRepositoryPayload("extra_fields", (input) => ({
    status: "appended_fixture",
    receipt: {
      ...validReceiptFor(input),
      ownerProfileId: "profile_other_secret",
      rawBody: "raw-repository-body",
    },
  }))
  pass("valid_repository_receipt_is_rebuilt_without_extra_fields", () => {
    assert.equal(extraRepositoryFields.status, "proposal_fixture_recorded")
    assert.equal(JSON.stringify(extraRepositoryFields).includes("profile_other_secret"), false)
    assert.equal(JSON.stringify(extraRepositoryFields).includes("raw-repository-body"), false)
    assert.deepEqual(Object.keys(extraRepositoryFields.receipt ?? {}).sort(), [
      "actionExecuted",
      "approvalStateChanged",
      "auditEventRef",
      "bodyLength",
      "conversationRef",
      "durable",
      "inboxItemRef",
      "messageRef",
      "ownerReviewRequired",
      "recordedAt",
      "requestRef",
      "returnPathRef",
      "storageScope",
    ])
  })

  const isolationFixture = createOwnerAIWorkDesktopInboxReturnFixtureRepository()
  const isolationExecutor = createOwnerAIWorkDesktopInboxReturnExecutor({
    executionMode: "disposable_fixture",
    resolveUser: async () => ({
      id: OWNER_ID,
      email: "owner@example.invalid",
      role: "OWNER",
    }),
    loadConversation: makeLoader(makeRecord()),
    repository: isolationFixture.repository,
    now: () => NOW,
  })
  const isolationRequest = request({ clientRequestId: "req_mutation_isolation_001" })
  const isolationFirst = await isolationExecutor(isolationRequest)
  assert.ok(isolationFirst.receipt)
  isolationFirst.receipt.messageRef = "caller-mutated-ref"
  const isolationReplay = await isolationExecutor(isolationRequest)
  pass("caller_receipt_mutation_cannot_poison_fixture_replay", () => {
    assert.equal(isolationReplay.status, "proposal_fixture_replayed")
    assert.equal(isolationReplay.receipt?.messageRef, "fixture-message:req_mutation_isolation_001")
    assert.equal(isolationReplay.repositoryAppendSucceeded, false)
  })

  const unauthorizedExecutor = createOwnerAIWorkDesktopInboxReturnExecutor({
    executionMode: "disposable_fixture",
    resolveUser: async () => {
      throw new Error("sk-live-auth-detail")
    },
    loadConversation: makeLoader(makeRecord()),
    repository: fixture.repository,
    now: () => NOW,
  })
  let unauthorizedMessage = ""
  try {
    await unauthorizedExecutor(request({ clientRequestId: "req_unauthorized_001" }))
  } catch (error) {
    unauthorizedMessage = error instanceof Error ? error.message : "unknown"
  }
  pass("unauthenticated_preflight_is_generic_and_propagates", () => {
    assert.equal(unauthorizedMessage, "Unauthorized")
    assert.equal(unauthorizedMessage.includes("sk-live-auth-detail"), false)
  })

  pass("runtime_and_nanda_claim_no_durable_ui_provider_public_or_external_write", () => {
    assert.equal(first.runtime.durablePersistenceEnabled, false)
    assert.equal(first.runtime.conversationDatabaseWriteEnabled, false)
    assert.equal(first.runtime.actionExecutionEnabled, false)
    assert.equal(first.runtime.approvalMutationEnabled, false)
    assert.equal(first.runtime.exactExecutionRepositoryModePairing, true)
    assert.equal(first.runtime.disabledModeRepositoryInvocationEnabled, false)
    assert.equal(first.runtime.repositoryReceiptRevalidated, true)
    assert.equal(first.runtime.providerExecutionEnabled, false)
    assert.equal(first.runtime.productUiChanged, false)
    assert.equal(first.runtime.publicOutputEnabled, false)
    assert.equal(first.runtime.externalRegisterable, false)
    assert.equal(first.nanda.externalRegisterable, false)
  })

  const output = {
    taskId: "OWNEROS-004C",
    status: "PASS_INBOX_RETURN_MODE_AND_RECEIPT_HARDENING_NO_DURABILITY_CLAIM",
    checkedAt: NOW.toISOString(),
    caseCount: cases.length,
    cases,
    fixture: fixture.snapshot(),
    runtime: first.runtime,
    nanda: first.nanda,
    gateClaims: {
      gateA5Achieved: false,
      gateAAchieved: false,
      humanAcceptanceReady: false,
      gmailSendAttempted: false,
    },
  }
  const serialized = `${JSON.stringify(output, null, 2)}\n`
  const outIndex = process.argv.indexOf("--out")
  if (outIndex >= 0) {
    const requestedPath = process.argv[outIndex + 1]
    assert.ok(requestedPath, "--out requires a path")
    const allowedRoot = resolve(
      process.cwd(),
      "docs/2_agent-input/generated/agent-loop/reports",
    )
    const outputPath = resolve(process.cwd(), requestedPath)
    const relativeOutputPath = relative(allowedRoot, outputPath)
    assert.equal(
      relativeOutputPath.startsWith("..") || resolve(relativeOutputPath) === relativeOutputPath,
      false,
      "--out must stay inside the generated agent-loop reports directory",
    )
    await mkdir(dirname(outputPath), { recursive: true })
    await writeFile(outputPath, serialized, "utf8")
  }
  process.stdout.write(serialized)
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`)
  process.exitCode = 1
})
