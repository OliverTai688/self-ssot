import assert from "node:assert/strict"

import {
  OWNER_AI_WORK_DESKTOP_CORE_AGENT_PROFILES,
  type OwnerAIWorkDesktopAgentLearningResult,
  type OwnerAIWorkDesktopAgentLearningSourceEvent,
  type OwnerAIWorkDesktopAgentLearningSourceRecord,
  type OwnerAIWorkDesktopCoreAgentLabel,
} from "../src/lib/contracts/owner-ai-work-desktop-agent-learning.contract"
import { OWNER_AI_WORK_DESKTOP_CONVERSATION_RUNTIME_REQUIRED_AUTHZ_CHECKS } from "../src/lib/contracts/owner-ai-work-desktop-conversation-runtime.contract"
import type { OwnerAIWorkDesktopConversationRecord } from "../src/lib/contracts/owner-ai-work-desktop-conversation-loader.contract"
import type {
  OwnerAIWorkDesktopPrivateVerticalLearningStageRequest,
  OwnerAIWorkDesktopPrivateVerticalRequest,
} from "../src/lib/contracts/owner-ai-work-desktop-private-vertical.contract"
import { createOwnerAIWorkDesktopAgentLearningAggregator } from "../src/lib/services/owner-ai-work-desktop-agent-learning.service"
import { createOwnerAIWorkDesktopConversationLoader } from "../src/lib/services/owner-ai-work-desktop-conversation.service"
import {
  createOwnerAIWorkDesktopInboxReturnExecutor,
  createOwnerAIWorkDesktopInboxReturnFixtureRepository,
} from "../src/lib/services/owner-ai-work-desktop-inbox-return.service"
import { createOwnerAIWorkDesktopPrivateVerticalOrchestrator } from "../src/lib/services/owner-ai-work-desktop-private-vertical.service"
import {
  createOwnerAIWorkDesktopProviderFixtureExecutor,
  ownerAIWorkDesktopDeterministicFixtureAdapter,
} from "../src/lib/services/owner-ai-work-desktop-provider-fixture.service"

const NOW = new Date("2026-09-01T13:40:21+08:00")
const OWNER_ID = "profile_owner_private_vertical_fixture"
const CONVERSATION_ID = "oc_private_vertical_001"
const MESSAGE_ID = "msg_private_vertical_001"
const CONTEXT_ID = "ctx_private_vertical_001"
const CONTEXT_SOURCE_REF = "ref_private_vertical_001"
const INBOX_ITEM_ID = "inbox_private_vertical_001"
const RETURN_PATH_ID = "return_private_vertical_001"
const CLIENT_REQUEST_ID = "req_private_vertical_001"
const REPLY_TEXT = "請把今天的建議保留成待我確認的提案，不要直接執行。"

const REQUEST: OwnerAIWorkDesktopPrivateVerticalRequest = {
  conversationId: CONVERSATION_ID,
  messageId: MESSAGE_ID,
  inboxItemId: INBOX_ITEM_ID,
  clientRequestId: CLIENT_REQUEST_ID,
  replyText: REPLY_TEXT,
  learningWindowStartIso: "2026-08-26T00:00:00.000Z",
  learningWindowEndIso: "2026-09-02T00:00:00.000Z",
  learningFocusDate: "2026-09-01",
}

function makeRecord(overrides: {
  ownerProfileId?: string
  providerSafe?: boolean
} = {}): OwnerAIWorkDesktopConversationRecord {
  return {
    ownerProfileId: overrides.ownerProfileId ?? OWNER_ID,
    workspaceOwnerProfileId: OWNER_ID,
    thread: {
      conversationId: CONVERSATION_ID,
      route: "/inbox",
      kind: "inbox_return_thread",
      runtimeMode: "personal_private_first_slice",
      title: "Private vertical fixture",
      status: "open",
      visibility: "personal_private",
      messages: [
        {
          messageId: MESSAGE_ID,
          conversationId: CONVERSATION_ID,
          role: "owner",
          status: "context_resolved",
          bodyText: "Review the private work context and prepare an owner-only proposal.",
          contextPackageId: CONTEXT_ID,
          sourceRefIds: [CONTEXT_SOURCE_REF],
          returnPathId: RETURN_PATH_ID,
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
            refId: CONTEXT_SOURCE_REF,
            sourceType: "work_project",
            sourceId: "work_private_vertical_001",
            sourceDisplayLabel: "Private launch work context",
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
        redactionApplied: true,
        providerSafe: overrides.providerSafe ?? true,
        expiresAtIso: null,
      },
      inboxReturnPath: {
        returnPathId: RETURN_PATH_ID,
        inboxItemId: INBOX_ITEM_ID,
        originConversationId: CONVERSATION_ID,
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
      },
      archivedAtIso: null,
      updatedAtIso: NOW.toISOString(),
    },
  }
}

function event(
  agentLabel: OwnerAIWorkDesktopCoreAgentLabel,
  kind: OwnerAIWorkDesktopAgentLearningSourceEvent["kind"],
  suffix: string,
  occurredAtIso: string,
  sourceRefs: readonly string[],
  patternKey: string | null = null,
): OwnerAIWorkDesktopAgentLearningSourceEvent {
  return {
    eventId: `evt_vertical_${agentLabel.toLowerCase()}_${suffix}`,
    agentLabel,
    occurredAtIso,
    kind,
    statement: `${agentLabel} ${kind} ${suffix}`,
    sourceRefs,
    patternKey,
    visibility: "personal_private",
    evidenceStatus: "verified",
  }
}

function learningRecords(
  correlationSourceRef: string,
  options: { includeCorrelation?: boolean; completeCoverage?: boolean } = {},
) {
  const includeCorrelation = options.includeCorrelation ?? true
  const completeCoverage = options.completeCoverage ?? true
  const records: OwnerAIWorkDesktopAgentLearningSourceEvent[] = []
  for (const profile of OWNER_AI_WORK_DESKTOP_CORE_AGENT_PROFILES) {
    if (!completeCoverage && profile.label === "CompanyAgent") continue
    for (const kind of ["completed_work", "thinking", "blocker", "next_action"] as const) {
      records.push(
        event(
          profile.label,
          kind,
          `focus_${kind}`,
          "2026-09-01T03:00:00.000Z",
          [`src_vertical_${profile.label.toLowerCase()}_${kind}`],
        ),
      )
    }
  }

  const correctionDates = [
    "2026-08-30T03:00:00.000Z",
    "2026-08-31T03:00:00.000Z",
    "2026-09-01T04:00:00.000Z",
  ]
  correctionDates.forEach((occurredAtIso, index) => {
    records.push(
      event(
        "WorkAgent",
        "correction",
        `correction_${index + 1}`,
        occurredAtIso,
        index === 2 && includeCorrelation
          ? [`src_vertical_correction_${index + 1}`, correlationSourceRef]
          : [`src_vertical_correction_${index + 1}`],
        "preserve-private-vertical-correlation",
      ),
    )
  })

  return records.map(
    (sourceEvent): OwnerAIWorkDesktopAgentLearningSourceRecord => ({
      ownerProfileId: OWNER_ID,
      workspaceOwnerProfileId: OWNER_ID,
      event: sourceEvent,
    }),
  )
}

function makeLearningStage(options: {
  includeCorrelation?: boolean
  completeCoverage?: boolean
} = {}) {
  return async function runAgentLearningStage(
    input: OwnerAIWorkDesktopPrivateVerticalLearningStageRequest,
  ): Promise<OwnerAIWorkDesktopAgentLearningResult> {
    const records = learningRecords(input.correlationSourceRef, options)
    return createOwnerAIWorkDesktopAgentLearningAggregator({
      async resolveUser() {
        return { id: OWNER_ID, email: "owner@example.invalid", role: "OWNER" }
      },
      repository: {
        mode: "fixture_disposable",
        async loadPersonalPrivateEvents() {
          return { status: "found", records }
        },
      },
      now: () => NOW,
    })(input.request)
  }
}

function makeHarness(options: {
  record?: OwnerAIWorkDesktopConversationRecord
  providerThrows?: boolean
  inboxThrows?: boolean
  learningThrows?: boolean
  includeCorrelation?: boolean
  completeCoverage?: boolean
} = {}) {
  const counts = { loader: 0, provider: 0, inbox: 0, learning: 0 }
  const record = options.record ?? makeRecord()
  const loader = createOwnerAIWorkDesktopConversationLoader({
    async resolveUser() {
      return { id: OWNER_ID, email: "owner@example.invalid", role: "OWNER" }
    },
    repository: {
      mode: "fixture_disposable",
      async findByConversationId(conversationId) {
        counts.loader += 1
        return conversationId === CONVERSATION_ID
          ? { status: "found", record }
          : { status: "not_found" }
      },
    },
    now: () => NOW,
  })
  const provider = createOwnerAIWorkDesktopProviderFixtureExecutor({
    loadConversation: loader,
    adapter: ownerAIWorkDesktopDeterministicFixtureAdapter,
    now: () => NOW,
  })
  const inboxFixture = createOwnerAIWorkDesktopInboxReturnFixtureRepository()
  const inbox = createOwnerAIWorkDesktopInboxReturnExecutor({
    executionMode: "disposable_fixture",
    resolveUser: async () => ({
      id: OWNER_ID,
      email: "owner@example.invalid",
      role: "OWNER",
    }),
    loadConversation: loader,
    repository: inboxFixture.repository,
    now: () => NOW,
  })
  const learning = makeLearningStage({
    includeCorrelation: options.includeCorrelation,
    completeCoverage: options.completeCoverage,
  })

  const run = createOwnerAIWorkDesktopPrivateVerticalOrchestrator({
    async runProviderFixture(request) {
      counts.provider += 1
      if (options.providerThrows) throw new Error("sk-live-provider-private")
      return provider(request)
    },
    async runInboxReturn(request) {
      counts.inbox += 1
      if (options.inboxThrows) throw new Error("sk-live-inbox-private")
      return inbox(request)
    },
    async runAgentLearningStage(request) {
      counts.learning += 1
      if (options.learningThrows) throw new Error("sk-live-learning-private")
      return learning(request)
    },
    now: () => NOW,
  })
  return { run, counts, inboxFixture }
}

const cases: Array<{ id: string; passed: true }> = []
function pass(id: string, assertion: () => void) {
  assertion()
  cases.push({ id, passed: true })
}

async function main() {
  const positiveHarness = makeHarness()
  const positive = await positiveHarness.run(REQUEST)
  pass("actual_components_complete_ordered_private_vertical", () => {
    assert.equal(positive.status, "vertical_fixture_ready")
    assert.deepEqual(positive.completedStages, [
      "provider_proposal",
      "inbox_return",
      "agent_learning",
    ])
    assert.deepEqual(positiveHarness.counts, { loader: 2, provider: 1, inbox: 1, learning: 1 })
  })

  pass("opaque_correlation_reaches_daily_weekly_system_and_candidate_outputs", () => {
    assert.ok(positive.correlation)
    assert.match(positive.correlation.correlationRef, /^vertical:[a-f0-9]{32}$/)
    assert.match(positive.correlation.learningSourceRef, /^src_vertical_[a-f0-9]{32}$/)
    assert.ok(positive.correlation.dailyDiaryRefs.length >= 1)
    assert.ok(positive.correlation.weeklyRollupRefs.length >= 1)
    assert.ok(positive.correlation.candidateRefs.length >= 1)
  })

  pass("vertical_result_and_audit_exclude_bodies_identity_and_secrets", () => {
    const serialized = JSON.stringify(positive)
    assert.equal(serialized.includes(REPLY_TEXT), false)
    assert.equal(serialized.includes("Review the private work context"), false)
    assert.equal(serialized.includes("Fixture proposal prepared"), false)
    assert.equal(serialized.includes(OWNER_ID), false)
    assert.equal(serialized.includes("owner@example.invalid"), false)
    assert.equal(positive.audit.messageBodyStored, false)
    assert.equal(positive.audit.providerPayloadStored, false)
    assert.equal(positive.audit.secretStored, false)
  })

  const replay = await positiveHarness.run(REQUEST)
  pass("repeat_request_replays_inbox_without_duplicate_and_keeps_vertical_ready", () => {
    assert.equal(replay.status, "vertical_fixture_ready")
    assert.equal(replay.audit.stages[1]?.outcome, "replayed_fixture")
    assert.equal(positiveHarness.inboxFixture.snapshot().entryCount, 1)
    assert.deepEqual(replay.correlation, positive.correlation)
  })

  const invalidHarness = makeHarness()
  const invalid = await invalidHarness.run({ ...REQUEST, conversationId: "../private" })
  pass("invalid_preflight_stops_every_stage", () => {
    assert.equal(invalid.status, "invalid_request")
    assert.equal(invalid.stoppedAt, "preflight")
    assert.deepEqual(invalidHarness.counts, { loader: 0, provider: 0, inbox: 0, learning: 0 })
  })

  const secretHarness = makeHarness()
  const secret = await secretHarness.run({ ...REQUEST, replyText: "api_key=sk-live-private" })
  pass("secret_like_reply_stops_at_preflight_without_echo", () => {
    assert.equal(secret.status, "invalid_request")
    assert.equal(JSON.stringify(secret).includes("sk-live-private"), false)
    assert.deepEqual(secretHarness.counts, { loader: 0, provider: 0, inbox: 0, learning: 0 })
  })

  const crossOwnerHarness = makeHarness({
    record: makeRecord({ ownerProfileId: "profile_other_owner" }),
  })
  const crossOwner = await crossOwnerHarness.run(REQUEST)
  pass("cross_owner_provider_denial_stops_inbox_and_learning", () => {
    assert.equal(crossOwner.status, "blocked_at_provider")
    assert.equal(crossOwner.failureCode, "provider_stage_blocked")
    assert.deepEqual(crossOwnerHarness.counts, { loader: 1, provider: 1, inbox: 0, learning: 0 })
  })

  const providerBlockedHarness = makeHarness({ record: makeRecord({ providerSafe: false }) })
  const providerBlocked = await providerBlockedHarness.run(REQUEST)
  pass("provider_safety_block_stops_downstream", () => {
    assert.equal(providerBlocked.status, "blocked_at_provider")
    assert.equal(providerBlockedHarness.counts.inbox, 0)
    assert.equal(providerBlockedHarness.counts.learning, 0)
  })

  const providerFailureHarness = makeHarness({ providerThrows: true })
  const providerFailure = await providerFailureHarness.run(REQUEST)
  pass("raw_provider_stage_exception_maps_safe_and_stops_downstream", () => {
    assert.equal(providerFailure.status, "failure_safe")
    assert.equal(providerFailure.failureCode, "provider_stage_failure")
    assert.equal(JSON.stringify(providerFailure).includes("sk-live-provider-private"), false)
    assert.equal(providerFailureHarness.counts.inbox, 0)
    assert.equal(providerFailureHarness.counts.learning, 0)
  })

  const inboxBlockedHarness = makeHarness()
  const inboxBlocked = await inboxBlockedHarness.run({
    ...REQUEST,
    inboxItemId: "inbox_private_vertical_wrong",
  })
  pass("inbox_origin_block_stops_learning_after_provider", () => {
    assert.equal(inboxBlocked.status, "blocked_at_inbox")
    assert.deepEqual(inboxBlocked.completedStages, ["provider_proposal"])
    assert.equal(inboxBlockedHarness.counts.learning, 0)
  })

  const inboxFailureHarness = makeHarness({ inboxThrows: true })
  const inboxFailure = await inboxFailureHarness.run(REQUEST)
  pass("raw_inbox_stage_exception_maps_safe_and_stops_learning", () => {
    assert.equal(inboxFailure.status, "failure_safe")
    assert.equal(inboxFailure.failureCode, "inbox_stage_failure")
    assert.equal(JSON.stringify(inboxFailure).includes("sk-live-inbox-private"), false)
    assert.equal(inboxFailureHarness.counts.learning, 0)
  })

  const learningBlockedHarness = makeHarness({ completeCoverage: false })
  const learningBlocked = await learningBlockedHarness.run(REQUEST)
  pass("incomplete_agent_coverage_blocks_vertical_at_learning", () => {
    assert.equal(learningBlocked.status, "blocked_at_agent_learning")
    assert.equal(learningBlocked.failureCode, "agent_learning_stage_blocked")
    assert.deepEqual(learningBlocked.completedStages, ["provider_proposal", "inbox_return"])
  })

  const learningFailureHarness = makeHarness({ learningThrows: true })
  const learningFailure = await learningFailureHarness.run(REQUEST)
  pass("raw_learning_stage_exception_maps_safe_without_echo", () => {
    assert.equal(learningFailure.status, "failure_safe")
    assert.equal(learningFailure.failureCode, "agent_learning_stage_failure")
    assert.equal(JSON.stringify(learningFailure).includes("sk-live-learning-private"), false)
  })

  const correlationMissingHarness = makeHarness({ includeCorrelation: false })
  const correlationMissing = await correlationMissingHarness.run(REQUEST)
  pass("missing_learning_correlation_blocks_success_claim", () => {
    assert.equal(correlationMissing.status, "blocked_at_agent_learning")
    assert.equal(correlationMissing.failureCode, "correlation_evidence_missing")
    assert.equal(correlationMissing.correlation, null)
  })

  pass("runtime_and_nanda_keep_durability_ui_provider_governance_public_and_external_off", () => {
    assert.equal(positive.runtime.durablePersistenceEnabled, false)
    assert.equal(positive.runtime.databaseWriteEnabled, false)
    assert.equal(positive.runtime.realProviderExecutionEnabled, false)
    assert.equal(positive.runtime.networkCallEnabled, false)
    assert.equal(positive.runtime.productUiChanged, false)
    assert.equal(positive.runtime.governanceFilesModified, false)
    assert.equal(positive.runtime.skillFilesModified, false)
    assert.equal(positive.runtime.runtimeRuleChanged, false)
    assert.equal(positive.runtime.publicOutputEnabled, false)
    assert.equal(positive.runtime.externalRegisterable, false)
    assert.equal(positive.nanda.externalRegisterable, false)
  })

  process.stdout.write(
    `${JSON.stringify(
      {
        taskId: "OWNEROS-QA-002",
        status: "PASS_PROTECTED_PRIVATE_VERTICAL_FIXTURE_NO_GATE_CLAIM",
        checkedAt: NOW.toISOString(),
        caseCount: cases.length,
        cases,
        proofSummary: {
          orderedStages: positive.completedStages,
          opaqueCorrelationRef: positive.correlation?.correlationRef,
          linkedDailyDiaryCount: positive.correlation?.dailyDiaryRefs.length,
          linkedWeeklyRollupCount: positive.correlation?.weeklyRollupRefs.length,
          linkedCandidateCount: positive.correlation?.candidateRefs.length,
          inboxFixtureEntryCountAfterReplay: positiveHarness.inboxFixture.snapshot().entryCount,
        },
        runtime: positive.runtime,
        nanda: positive.nanda,
        gateClaims: {
          gateA2Achieved: false,
          gateA5Achieved: false,
          gateA6Achieved: false,
          gateAAchieved: false,
          gateBAchieved: false,
          gateCAchieved: false,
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
