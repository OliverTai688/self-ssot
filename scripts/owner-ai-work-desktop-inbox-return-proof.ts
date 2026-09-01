import assert from "node:assert/strict"

import type { OwnerAIWorkDesktopInboxReturnRepository } from "../src/lib/contracts/owner-ai-work-desktop-inbox-return.contract"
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
        returnPathId: RETURN_PATH_ID,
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

const cases: Array<{ id: string; passed: true }> = []
function pass(id: string, assertion: () => void) {
  assertion()
  cases.push({ id, passed: true })
}

async function main() {
  const fixture = createOwnerAIWorkDesktopInboxReturnFixtureRepository()
  const execute = createOwnerAIWorkDesktopInboxReturnExecutor({
    loadConversation: makeLoader(makeRecord()),
    repository: fixture.repository,
    now: () => NOW,
  })

  const first = await execute(request())
  pass("action_shaped_text_is_recorded_as_proposal_without_action", () => {
    assert.equal(first.status, "proposal_fixture_recorded")
    assert.equal(first.receipt?.ownerReviewRequired, true)
    assert.equal(first.receipt?.actionExecuted, false)
    assert.equal(first.receipt?.approvalStateChanged, false)
    assert.equal(first.receipt?.durable, false)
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

  const replay = await execute(request())
  pass("same_request_replays_exactly_once", () => {
    assert.equal(replay.status, "proposal_fixture_replayed")
    assert.equal(replay.receipt?.messageRef, first.receipt?.messageRef)
    assert.equal(fixture.snapshot().entryCount, 1)
  })

  const conflict = await execute(request({ bodyText: "Different content." }))
  pass("same_request_id_with_different_content_conflicts", () => {
    assert.equal(conflict.status, "blocked")
    assert.equal(conflict.failureCode, "idempotency_conflict")
    assert.equal(fixture.snapshot().entryCount, 1)
  })

  const concurrentRequest = request({ clientRequestId: "req_owner_reply_002" })
  const concurrent = await Promise.all([execute(concurrentRequest), execute(concurrentRequest)])
  pass("concurrent_duplicate_creates_one_fixture_entry", () => {
    assert.deepEqual(
      concurrent.map((item) => item.status).sort(),
      ["proposal_fixture_recorded", "proposal_fixture_replayed"],
    )
    assert.equal(fixture.snapshot().entryCount, 2)
  })

  async function executeWith(
    record: OwnerAIWorkDesktopConversationRecord,
    overrides = request({ clientRequestId: `req_negative_${cases.length + 100}` }),
    repository: OwnerAIWorkDesktopInboxReturnRepository = fixture.repository,
  ) {
    return createOwnerAIWorkDesktopInboxReturnExecutor({
      loadConversation: makeLoader(record),
      repository,
      now: () => NOW,
    })(overrides)
  }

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
  pass("wrong_inbox_origin_item_is_blocked", () => {
    assert.equal(wrongItem.failureCode, "return_path_unavailable")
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
  pass("malformed_ids_are_rejected_before_loading", () => {
    assert.equal(malformed.failureCode, "invalid_request")
  })

  const disabled = await executeWith(
    makeRecord(),
    request({ clientRequestId: "req_disabled_reply_001" }),
    ownerAIWorkDesktopDisabledInboxReturnRepository,
  )
  pass("default_repository_is_explicitly_unavailable", () => {
    assert.equal(disabled.status, "unavailable_no_persistence")
    assert.equal(disabled.failureCode, "conversation_schema_not_approved")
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

  const unauthorizedExecutor = createOwnerAIWorkDesktopInboxReturnExecutor({
    loadConversation: makeLoader(makeRecord(), true),
    repository: fixture.repository,
    now: () => NOW,
  })
  let unauthorizedMessage = ""
  try {
    await unauthorizedExecutor(request({ clientRequestId: "req_unauthorized_001" }))
  } catch (error) {
    unauthorizedMessage = error instanceof Error ? error.message : "unknown"
  }
  pass("unauthenticated_loader_rejection_propagates", () => {
    assert.equal(unauthorizedMessage, "Unauthorized")
  })

  pass("runtime_and_nanda_claim_no_durable_ui_provider_public_or_external_write", () => {
    assert.equal(first.runtime.durablePersistenceEnabled, false)
    assert.equal(first.runtime.conversationDatabaseWriteEnabled, false)
    assert.equal(first.runtime.actionExecutionEnabled, false)
    assert.equal(first.runtime.approvalMutationEnabled, false)
    assert.equal(first.runtime.providerExecutionEnabled, false)
    assert.equal(first.runtime.productUiChanged, false)
    assert.equal(first.runtime.publicOutputEnabled, false)
    assert.equal(first.runtime.externalRegisterable, false)
    assert.equal(first.nanda.externalRegisterable, false)
  })

  process.stdout.write(
    `${JSON.stringify(
      {
        taskId: "OWNEROS-004B",
        status: "PASS_PROTECTED_INBOX_RETURN_FIXTURE_NO_DURABILITY_CLAIM",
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
      },
      null,
      2,
    )}\n`,
  )
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`)
  process.exitCode = 1
})
