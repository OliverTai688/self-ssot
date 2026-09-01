import assert from "node:assert/strict"

import {
  OWNER_AI_WORK_DESKTOP_CONVERSATION_LOADER_NANDA,
  OWNER_AI_WORK_DESKTOP_CONVERSATION_LOADER_RUNTIME,
  type OwnerAIWorkDesktopConversationRecord,
  type OwnerAIWorkDesktopConversationRepository,
} from "../src/lib/contracts/owner-ai-work-desktop-conversation-loader.contract"
import { createOwnerAIWorkDesktopConversationLoader } from "../src/lib/services/owner-ai-work-desktop-conversation.service"
import type { AuthenticatedUser } from "../src/lib/services/auth.service"

const NOW = new Date("2026-09-01T04:00:34.000Z")
const OWNER: AuthenticatedUser = {
  id: "profile-owner-a",
  email: "redacted-owner@example.invalid",
  role: "OWNER",
}

function makeRecord({
  conversationId,
  ownerProfileId = OWNER.id,
  workspaceOwnerProfileId = OWNER.id,
  visibility = "personal_private",
}: {
  conversationId: string
  ownerProfileId?: string
  workspaceOwnerProfileId?: string
  visibility?: OwnerAIWorkDesktopConversationRecord["thread"]["visibility"]
}): OwnerAIWorkDesktopConversationRecord {
  const contextPackageId = `ctx_${conversationId}`
  return {
    ownerProfileId,
    workspaceOwnerProfileId,
    thread: {
      conversationId,
      route: "/ai-input",
      kind: "owner_private_chat",
      runtimeMode: "personal_private_first_slice",
      title: "Owner private work thread",
      status: "open",
      visibility,
      messages: [
        {
          messageId: `msg_${conversationId}`,
          conversationId,
          role: "owner",
          status: "context_resolved",
          bodyText: "Review the selected work context.",
          contextPackageId,
          sourceRefIds: [`ref_${conversationId}`],
          returnPathId: null,
          auditEventId: null,
          createdAtIso: NOW.toISOString(),
        },
      ],
      latestContextPackage: {
        contextPackageId,
        conversationId,
        status: "resolved",
        visibility: "personal_private",
        sourceRefs: [
          {
            refId: `ref_${conversationId}`,
            sourceType: "work_project",
            sourceId: "project-opaque-ref",
            sourceDisplayLabel: "Authorized work project",
            visibility: "personal_private",
            redactionClass: "content_excerpt",
            retentionClass: "owner_private_default",
            auditSourcePath: "work.project.authorized-context",
            resolvedStatus: "allowed",
          },
        ],
        resolutionChecks: [
          "requireUser",
          "profile_workspace_membership",
          "personal_private_scope",
          "source_owner_or_grant",
          "visibility_lattice",
          "context_redaction",
          "inbox_origin_return_path",
          "audit_event_required",
          "negative_cross_owner",
        ].map((checkId) => ({
          checkId: checkId as
            | "requireUser"
            | "profile_workspace_membership"
            | "personal_private_scope"
            | "source_owner_or_grant"
            | "visibility_lattice"
            | "context_redaction"
            | "inbox_origin_return_path"
            | "audit_event_required"
            | "negative_cross_owner",
          passed: true,
          failureCode: null,
          redactedReason: null,
        })),
        deniedRefCount: 0,
        redactionApplied: true,
        providerSafe: false,
        expiresAtIso: null,
      },
      inboxReturnPath: null,
      archivedAtIso: null,
      updatedAtIso: NOW.toISOString(),
    },
  }
}

const records = new Map<string, OwnerAIWorkDesktopConversationRecord>([
  ["oc_owner_ready", makeRecord({ conversationId: "oc_owner_ready" })],
  [
    "oc_cross_owner",
    makeRecord({
      conversationId: "oc_cross_owner",
      ownerProfileId: "profile-owner-b",
      workspaceOwnerProfileId: "profile-owner-b",
    }),
  ],
  [
    "oc_shared_scope",
    makeRecord({
      conversationId: "oc_shared_scope",
      visibility: "company_internal_blocked",
    }),
  ],
])

const inboxReady = makeRecord({ conversationId: "oc_inbox_ready" })
inboxReady.thread.route = "/inbox"
inboxReady.thread.kind = "inbox_return_thread"
inboxReady.thread.inboxReturnPath = {
  returnPathId: "return_oc_inbox_ready",
  inboxItemId: "inbox-opaque-ref",
  originConversationId: "oc_inbox_ready",
  originRoute: "/inbox",
  originTaskId: null,
  status: "open",
  replyPolicy: "free_text_only",
  allowedActionRiskClasses: ["read_only", "low_risk_draft"],
  blockedActionRiskClasses: ["owner_review_required", "high_risk_blocked"],
  auditEventIds: [],
  retentionClass: "owner_private_default",
  createdAtIso: NOW.toISOString(),
  updatedAtIso: NOW.toISOString(),
}
records.set("oc_inbox_ready", inboxReady)

const contextLeak = makeRecord({ conversationId: "oc_context_leak" })
contextLeak.thread.latestContextPackage = contextLeak.thread.latestContextPackage
  ? {
      ...contextLeak.thread.latestContextPackage,
      sourceRefs: contextLeak.thread.latestContextPackage.sourceRefs.map((sourceRef) => ({
        ...sourceRef,
        visibility: "company_internal_blocked" as const,
      })),
    }
  : null
records.set("oc_context_leak", contextLeak)

let repositoryReadCount = 0
const fixtureRepository: OwnerAIWorkDesktopConversationRepository = {
  mode: "fixture_disposable",
  async findByConversationId(conversationId) {
    repositoryReadCount += 1
    const record = records.get(conversationId)
    return record ? { status: "found", record } : { status: "not_found" }
  },
}

const load = createOwnerAIWorkDesktopConversationLoader({
  resolveUser: async () => OWNER,
  repository: fixtureRepository,
  now: () => NOW,
})

async function main() {
const positive = await load({ conversationId: "oc_owner_ready" })
assert.equal(positive.status, "ready_personal_private")
assert.equal(positive.thread?.ownerProfileRef, "owner:self")
assert.equal(positive.thread?.workspaceRef, "workspace:personal-private")
assert.equal(positive.thread?.visibility, "personal_private")
assert.equal(positive.audit.decision, "allow")
assert.equal(JSON.stringify(positive).includes(OWNER.id), false)
assert.equal(JSON.stringify(positive).includes(OWNER.email), false)

const crossOwner = await load({ conversationId: "oc_cross_owner" })
assert.equal(crossOwner.status, "not_found_or_forbidden")
assert.equal(crossOwner.thread, null)
assert.equal(crossOwner.audit.reasonCode, "not_found_or_forbidden")

const blockedVisibility = await load({ conversationId: "oc_shared_scope" })
assert.equal(blockedVisibility.status, "not_found_or_forbidden")
assert.equal(blockedVisibility.thread, null)

const inboxReturnPath = await load({ conversationId: "oc_inbox_ready" })
assert.equal(inboxReturnPath.status, "ready_personal_private")
assert.equal(inboxReturnPath.thread?.inboxReturnPath?.replyPolicy, "free_text_only")
assert.deepEqual(inboxReturnPath.thread?.inboxReturnPath?.blockedActionRiskClasses, [
  "owner_review_required",
  "high_risk_blocked",
])

const contextLeakDenied = await load({ conversationId: "oc_context_leak" })
assert.equal(contextLeakDenied.status, "not_found_or_forbidden")
assert.equal(contextLeakDenied.thread, null)

const missing = await load({ conversationId: "oc_missing_record" })
assert.equal(missing.status, "not_found_or_forbidden")
assert.equal(missing.thread, null)

const readsBeforeInvalid = repositoryReadCount
const invalid = await load({ conversationId: "../../owner-secret" })
assert.equal(invalid.status, "invalid_request")
assert.equal(repositoryReadCount, readsBeforeInvalid)

const unavailable = await createOwnerAIWorkDesktopConversationLoader({
  resolveUser: async () => OWNER,
  repository: {
    mode: "disabled_no_schema",
    async findByConversationId() {
      return { status: "unavailable", reasonCode: "conversation_schema_not_approved" }
    },
  },
  now: () => NOW,
})({ conversationId: "oc_owner_ready" })
assert.equal(unavailable.status, "unavailable_no_persistence")
assert.equal(unavailable.thread, null)
assert.equal(unavailable.audit.persisted, false)

await assert.rejects(
  createOwnerAIWorkDesktopConversationLoader({
    resolveUser: async () => {
      throw new Error("Unauthorized")
    },
    repository: fixtureRepository,
    now: () => NOW,
  })({ conversationId: "oc_owner_ready" }),
  /Unauthorized/,
)

assert.equal(OWNER_AI_WORK_DESKTOP_CONVERSATION_LOADER_RUNTIME.conversationDatabaseReadEnabled, false)
assert.equal(OWNER_AI_WORK_DESKTOP_CONVERSATION_LOADER_RUNTIME.conversationDatabaseWriteEnabled, false)
assert.equal(OWNER_AI_WORK_DESKTOP_CONVERSATION_LOADER_RUNTIME.providerExecutionEnabled, false)
assert.equal(OWNER_AI_WORK_DESKTOP_CONVERSATION_LOADER_RUNTIME.publicOutputEnabled, false)
assert.equal(OWNER_AI_WORK_DESKTOP_CONVERSATION_LOADER_NANDA.externalRegisterable, false)

process.stdout.write(
  `${JSON.stringify(
    {
      taskId: "OWNEROS-002D",
      status: "PASS",
      cases: {
        personalPrivateAllowed: true,
        ownerIdentityRedacted: true,
        crossOwnerDeniedWithoutExistenceLeak: true,
        blockedVisibilityDenied: true,
        inboxReturnPathValidated: true,
        nonPersonalContextReferenceDenied: true,
        missingCoalescedWithForbidden: true,
        invalidInputRejectedBeforeRepositoryRead: true,
        unavailableWithoutSchemaIsExplicit: true,
        unauthenticatedRejected: true,
      },
      runtime: OWNER_AI_WORK_DESKTOP_CONVERSATION_LOADER_RUNTIME,
      nanda: OWNER_AI_WORK_DESKTOP_CONVERSATION_LOADER_NANDA,
      claims: {
        gateA2Achieved: false,
        gateA5Achieved: false,
        databaseRead: false,
        databaseWrite: false,
        providerExecuted: false,
        publicOutput: false,
        externalRegisterable: false,
      },
    },
    null,
    2,
  )}\n`,
)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
