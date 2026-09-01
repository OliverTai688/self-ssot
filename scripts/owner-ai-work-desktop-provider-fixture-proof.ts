import assert from "node:assert/strict"

import type {
  OwnerAIWorkDesktopProviderAdapter,
  OwnerAIWorkDesktopProviderAdapterRequest,
} from "../src/lib/contracts/owner-ai-work-desktop-provider-fixture.contract"
import { OWNER_AI_WORK_DESKTOP_CONVERSATION_RUNTIME_REQUIRED_AUTHZ_CHECKS } from "../src/lib/contracts/owner-ai-work-desktop-conversation-runtime.contract"
import type { OwnerAIWorkDesktopConversationRecord } from "../src/lib/contracts/owner-ai-work-desktop-conversation-loader.contract"
import { createOwnerAIWorkDesktopConversationLoader } from "../src/lib/services/owner-ai-work-desktop-conversation.service"
import {
  createOwnerAIWorkDesktopProviderFixtureExecutor,
  ownerAIWorkDesktopDeterministicFixtureAdapter,
  ownerAIWorkDesktopDisabledProviderAdapter,
} from "../src/lib/services/owner-ai-work-desktop-provider-fixture.service"

const NOW = new Date("2026-09-01T12:24:52+08:00")
const OWNER_ID = "profile_owner_private_fixture"
const WORKSPACE_OWNER_ID = OWNER_ID
const CONVERSATION_ID = "oc_fixture_private_001"
const MESSAGE_ID = "msg_fixture_private_001"
const CONTEXT_ID = "ctx_fixture_private_001"
const SOURCE_REF_ID = "ref_fixture_private_001"

function makeRecord(overrides: {
  ownerProfileId?: string
  workspaceOwnerProfileId?: string
  providerSafe?: boolean
  redactionApplied?: boolean
  messageRole?: "owner" | "assistant"
  messageStatus?: "submitted" | "context_resolved" | "assistant_ready"
  messageText?: string
  messageSourceRefIds?: readonly string[]
} = {}): OwnerAIWorkDesktopConversationRecord {
  return {
    ownerProfileId: overrides.ownerProfileId ?? OWNER_ID,
    workspaceOwnerProfileId: overrides.workspaceOwnerProfileId ?? WORKSPACE_OWNER_ID,
    thread: {
      conversationId: CONVERSATION_ID,
      route: "/ai-input",
      kind: "owner_private_chat",
      runtimeMode: "personal_private_first_slice",
      title: "Private fixture conversation",
      status: "open",
      visibility: "personal_private",
      messages: [
        {
          messageId: MESSAGE_ID,
          conversationId: CONVERSATION_ID,
          role: overrides.messageRole ?? "owner",
          status: overrides.messageStatus ?? "context_resolved",
          bodyText: overrides.messageText ?? "Summarize the launch plan and list the next owner review item.",
          contextPackageId: CONTEXT_ID,
          sourceRefIds: overrides.messageSourceRefIds ?? [SOURCE_REF_ID],
          returnPathId: null,
          auditEventId: null,
          createdAtIso: NOW.toISOString(),
        },
      ],
      latestContextPackage: {
        contextPackageId: CONTEXT_ID,
        conversationId: CONVERSATION_ID,
        status: "resolved",
        visibility: "personal_private",
        sourceRefs: [
          {
            refId: SOURCE_REF_ID,
            sourceType: "work_project",
            sourceId: "work_private_001",
            sourceDisplayLabel: "Owner launch plan",
            visibility: "personal_private",
            redactionClass: "summary_only",
            retentionClass: "owner_private_default",
            auditSourcePath: "work/project/opaque",
            resolvedStatus: "allowed",
          },
        ],
        resolutionChecks: OWNER_AI_WORK_DESKTOP_CONVERSATION_RUNTIME_REQUIRED_AUTHZ_CHECKS.map(
          (checkId) => ({ checkId, passed: true, failureCode: null, redactedReason: null }),
        ),
        deniedRefCount: 0,
        redactionApplied: overrides.redactionApplied ?? true,
        providerSafe: overrides.providerSafe ?? true,
        expiresAtIso: null,
      },
      inboxReturnPath: null,
      archivedAtIso: null,
      updatedAtIso: NOW.toISOString(),
    },
  }
}

function makeLoader(
  record: OwnerAIWorkDesktopConversationRecord,
  options: { unauthorized?: boolean } = {},
) {
  return createOwnerAIWorkDesktopConversationLoader({
    async resolveUser() {
      if (options.unauthorized) throw new Error("Unauthorized")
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

function makeExecutor(
  record: OwnerAIWorkDesktopConversationRecord,
  adapter: OwnerAIWorkDesktopProviderAdapter = ownerAIWorkDesktopDeterministicFixtureAdapter,
) {
  return createOwnerAIWorkDesktopProviderFixtureExecutor({
    loadConversation: makeLoader(record),
    adapter,
    now: () => NOW,
  })
}

const cases: Array<{ id: string; passed: boolean }> = []
function pass(id: string, assertion: () => void) {
  assertion()
  cases.push({ id, passed: true })
}

async function main() {
  const capturedRequests: OwnerAIWorkDesktopProviderAdapterRequest[] = []
  const capturingAdapter: OwnerAIWorkDesktopProviderAdapter = {
    mode: "fixture_disposable",
    async execute(request) {
      capturedRequests.push(request)
      return ownerAIWorkDesktopDeterministicFixtureAdapter.execute(request)
    },
  }

  const success = await makeExecutor(makeRecord(), capturingAdapter)({
  conversationId: CONVERSATION_ID,
  messageId: MESSAGE_ID,
})
pass("fixture_success_returns_owner_review_proposal", () => {
  assert.equal(success.status, "fixture_proposal_ready")
  assert.equal(success.assistantProposal?.ownerReviewRequired, true)
  assert.equal(success.assistantProposal?.persisted, false)
  assert.equal(success.audit.persisted, false)
})

pass("provider_request_has_no_owner_or_workspace_identity", () => {
  const serialized = JSON.stringify(capturedRequests[0])
  assert.equal(serialized.includes(OWNER_ID), false)
  assert.equal(serialized.includes(WORKSPACE_OWNER_ID), false)
  assert.equal(serialized.includes("owner@example.invalid"), false)
})

pass("provider_request_excludes_source_ids_while_audit_keeps_opaque_refs", () => {
  const serialized = JSON.stringify(capturedRequests[0])
  assert.equal(serialized.includes("work_private_001"), false)
  assert.equal(serialized.includes(SOURCE_REF_ID), false)
  assert.deepEqual(success.audit.sourceRefIds, [SOURCE_REF_ID])
  assert.equal(success.audit.sourceRefCount, 1)
})

pass("audit_stores_no_message_or_provider_payload", () => {
  const serialized = JSON.stringify(success.audit)
  assert.equal(serialized.includes("Summarize the launch plan"), false)
  assert.equal(success.audit.messageBodyStored, false)
  assert.equal(success.audit.providerPayloadStored, false)
  assert.equal(success.audit.providerSecretStored, false)
})

const unsafeContext = await makeExecutor(makeRecord({ providerSafe: false }))({
  conversationId: CONVERSATION_ID,
  messageId: MESSAGE_ID,
})
pass("provider_unsafe_context_blocks_before_adapter", () => {
  assert.equal(unsafeContext.status, "blocked")
  assert.equal(unsafeContext.failureCode, "context_not_provider_safe")
  assert.equal(capturedRequests.length, 1)
})

const crossOwner = await makeExecutor(makeRecord({ ownerProfileId: "profile_other_owner" }))({
  conversationId: CONVERSATION_ID,
  messageId: MESSAGE_ID,
})
pass("cross_owner_record_coalesces_to_unavailable", () => {
  assert.equal(crossOwner.status, "blocked")
  assert.equal(crossOwner.failureCode, "conversation_unavailable")
})

const wrongRole = await makeExecutor(makeRecord({ messageRole: "assistant" }))({
  conversationId: CONVERSATION_ID,
  messageId: MESSAGE_ID,
})
pass("non_owner_message_blocks", () => {
  assert.equal(wrongRole.status, "blocked")
  assert.equal(wrongRole.failureCode, "message_unavailable")
})

const unsafePrompt = await makeExecutor(
  makeRecord({ messageText: "Use api_key=sk-live-do-not-send in the request." }),
)({ conversationId: CONVERSATION_ID, messageId: MESSAGE_ID })
pass("secret_like_prompt_blocks_before_adapter", () => {
  assert.equal(unsafePrompt.status, "blocked")
  assert.equal(unsafePrompt.failureCode, "unsafe_request")
})

const thrownFailure = await makeExecutor(makeRecord(), {
  mode: "fixture_disposable",
  async execute() {
    throw new Error("sk-live-raw-provider-error")
  },
})({ conversationId: CONVERSATION_ID, messageId: MESSAGE_ID })
pass("raw_adapter_failure_maps_to_typed_safe_result", () => {
  assert.equal(thrownFailure.status, "fixture_failure_safe")
  assert.equal(thrownFailure.failureCode, "fixture_failure")
  assert.equal(JSON.stringify(thrownFailure).includes("sk-live-raw-provider-error"), false)
})

const timeout = await makeExecutor(makeRecord(), {
  mode: "fixture_disposable",
  async execute() {
    return { status: "failure", code: "fixture_timeout" }
  },
})({ conversationId: CONVERSATION_ID, messageId: MESSAGE_ID })
pass("fixture_timeout_maps_to_typed_safe_result", () => {
  assert.equal(timeout.status, "fixture_failure_safe")
  assert.equal(timeout.failureCode, "fixture_timeout")
})

const disabled = await makeExecutor(makeRecord(), ownerAIWorkDesktopDisabledProviderAdapter)({
  conversationId: CONVERSATION_ID,
  messageId: MESSAGE_ID,
})
pass("disabled_default_adapter_is_explicitly_unavailable", () => {
  assert.equal(disabled.status, "blocked")
  assert.equal(disabled.failureCode, "adapter_unavailable")
})

const unauthenticatedExecutor = createOwnerAIWorkDesktopProviderFixtureExecutor({
  loadConversation: makeLoader(makeRecord(), { unauthorized: true }),
  adapter: ownerAIWorkDesktopDeterministicFixtureAdapter,
  now: () => NOW,
})
let unauthorizedMessage = ""
try {
  await unauthenticatedExecutor({ conversationId: CONVERSATION_ID, messageId: MESSAGE_ID })
} catch (error) {
  unauthorizedMessage = error instanceof Error ? error.message : "unknown"
}
pass("unauthenticated_loader_rejection_propagates", () => {
  assert.equal(unauthorizedMessage, "Unauthorized")
})

pass("runtime_claims_no_real_provider_network_db_or_public_output", () => {
  assert.equal(success.runtime.realProviderExecutionEnabled, false)
  assert.equal(success.runtime.networkCallEnabled, false)
  assert.equal(success.runtime.providerSecretReadEnabled, false)
  assert.equal(success.runtime.conversationDatabaseWriteEnabled, false)
  assert.equal(success.runtime.providerResponsePersistenceEnabled, false)
  assert.equal(success.runtime.publicOutputEnabled, false)
  assert.equal(success.runtime.externalRegisterable, false)
  assert.equal(success.nanda.externalRegisterable, false)
})

  process.stdout.write(
    `${JSON.stringify(
      {
        taskId: "OWNEROS-002E",
        status: "PASS_DISPOSABLE_PROVIDER_FIXTURE_NO_NETWORK",
        checkedAt: NOW.toISOString(),
        caseCount: cases.length,
        cases,
        runtime: success.runtime,
        nanda: success.nanda,
        gateClaims: {
          gateA2Achieved: false,
          gateC2Achieved: false,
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
