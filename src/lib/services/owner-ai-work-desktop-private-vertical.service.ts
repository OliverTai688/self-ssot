import "server-only"

import { createHash } from "node:crypto"

import type { OwnerAIWorkDesktopAgentLearningResult } from "@/lib/contracts/owner-ai-work-desktop-agent-learning.contract"
import type { OwnerAIWorkDesktopInboxReturnResult } from "@/lib/contracts/owner-ai-work-desktop-inbox-return.contract"
import {
  OWNER_AI_WORK_DESKTOP_PRIVATE_VERTICAL_MODE,
  OWNER_AI_WORK_DESKTOP_PRIVATE_VERTICAL_NANDA,
  OWNER_AI_WORK_DESKTOP_PRIVATE_VERTICAL_RUNTIME,
  OWNER_AI_WORK_DESKTOP_PRIVATE_VERTICAL_TASK_ID,
  type OwnerAIWorkDesktopPrivateVerticalFailureCode,
  type OwnerAIWorkDesktopPrivateVerticalLearningStageRequest,
  type OwnerAIWorkDesktopPrivateVerticalRequest,
  type OwnerAIWorkDesktopPrivateVerticalResult,
  type OwnerAIWorkDesktopPrivateVerticalStage,
  type OwnerAIWorkDesktopPrivateVerticalStageAudit,
} from "@/lib/contracts/owner-ai-work-desktop-private-vertical.contract"
import type { OwnerAIWorkDesktopProviderFixtureResult } from "@/lib/contracts/owner-ai-work-desktop-provider-fixture.contract"
import { aggregateOwnerAIWorkDesktopAgentLearning } from "@/lib/services/owner-ai-work-desktop-agent-learning.service"
import { executeOwnerAIWorkDesktopInboxReturn } from "@/lib/services/owner-ai-work-desktop-inbox-return.service"
import { runOwnerAIWorkDesktopProviderFixture } from "@/lib/services/owner-ai-work-desktop-provider-fixture.service"

const CONVERSATION_ID_PATTERN = /^oc_[a-zA-Z0-9_-]{6,80}$/
const MESSAGE_ID_PATTERN = /^msg_[a-zA-Z0-9_-]{6,80}$/
const INBOX_ITEM_ID_PATTERN = /^inbox_[a-zA-Z0-9_-]{6,80}$/
const CLIENT_REQUEST_ID_PATTERN = /^req_[a-zA-Z0-9_-]{6,80}$/
const FOCUS_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const SECRET_LIKE_PATTERN =
  /(?:postgres(?:ql)?:\/\/|supabase_|service[_-]?role|bearer\s+[a-z0-9._-]+|api[_-]?key\s*[:=]|access[_-]?token\s*[:=]|refresh[_-]?token\s*[:=]|sk-(?:live|test|proj)-[a-z0-9_-]+)/i
const MAX_REPLY_LENGTH = 4_000

type PrivateVerticalDependencies = {
  runProviderFixture(request: {
    conversationId: string
    messageId: string
  }): Promise<OwnerAIWorkDesktopProviderFixtureResult>
  runInboxReturn(request: {
    conversationId: string
    inboxItemId: string
    clientRequestId: string
    bodyText: string
  }): Promise<OwnerAIWorkDesktopInboxReturnResult>
  runAgentLearningStage(
    request: OwnerAIWorkDesktopPrivateVerticalLearningStageRequest,
  ): Promise<OwnerAIWorkDesktopAgentLearningResult>
  now: () => Date
}

function validRequest(request: OwnerAIWorkDesktopPrivateVerticalRequest) {
  const start = new Date(request.learningWindowStartIso)
  const end = new Date(request.learningWindowEndIso)
  const focus = new Date(`${request.learningFocusDate}T00:00:00.000Z`)
  const replyText = request.replyText.trim()

  return (
    CONVERSATION_ID_PATTERN.test(request.conversationId.trim()) &&
    MESSAGE_ID_PATTERN.test(request.messageId.trim()) &&
    INBOX_ITEM_ID_PATTERN.test(request.inboxItemId.trim()) &&
    CLIENT_REQUEST_ID_PATTERN.test(request.clientRequestId.trim()) &&
    replyText.length > 0 &&
    replyText.length <= MAX_REPLY_LENGTH &&
    !SECRET_LIKE_PATTERN.test(replyText) &&
    FOCUS_DATE_PATTERN.test(request.learningFocusDate) &&
    !Number.isNaN(start.getTime()) &&
    !Number.isNaN(end.getTime()) &&
    !Number.isNaN(focus.getTime()) &&
    start < end &&
    focus >= start &&
    focus < end
  )
}

function correlationHash(request: OwnerAIWorkDesktopPrivateVerticalRequest) {
  return createHash("sha256")
    .update(
      [
        request.conversationId.trim(),
        request.messageId.trim(),
        request.inboxItemId.trim(),
        request.clientRequestId.trim(),
      ].join("\u0000"),
    )
    .digest("hex")
}

function makeResult({
  status,
  generatedAt,
  failureCode,
  completedStages,
  stoppedAt,
  correlationRef,
  stages,
  correlation = null,
}: {
  status: OwnerAIWorkDesktopPrivateVerticalResult["status"]
  generatedAt: string
  failureCode: OwnerAIWorkDesktopPrivateVerticalFailureCode | null
  completedStages: readonly OwnerAIWorkDesktopPrivateVerticalStage[]
  stoppedAt: OwnerAIWorkDesktopPrivateVerticalResult["stoppedAt"]
  correlationRef: string | null
  stages: readonly OwnerAIWorkDesktopPrivateVerticalStageAudit[]
  correlation?: OwnerAIWorkDesktopPrivateVerticalResult["correlation"]
}): OwnerAIWorkDesktopPrivateVerticalResult {
  const allowed = status === "vertical_fixture_ready"
  return {
    taskId: OWNER_AI_WORK_DESKTOP_PRIVATE_VERTICAL_TASK_ID,
    mode: OWNER_AI_WORK_DESKTOP_PRIVATE_VERTICAL_MODE,
    status,
    generatedAt,
    failureCode,
    completedStages: [...completedStages],
    stoppedAt,
    correlation,
    audit: {
      eventRef: allowed
        ? "owner-private-vertical.fixture-ready"
        : status === "failure_safe"
          ? "owner-private-vertical.failed"
          : "owner-private-vertical.blocked",
      decision: allowed ? "allow_fixture" : status === "failure_safe" ? "failure" : "deny",
      correlationRef,
      stages: [...stages],
      generatedAt,
      persisted: false,
      identityRedacted: true,
      messageBodyStored: false,
      providerPayloadStored: false,
      secretStored: false,
    },
    runtime: OWNER_AI_WORK_DESKTOP_PRIVATE_VERTICAL_RUNTIME,
    nanda: OWNER_AI_WORK_DESKTOP_PRIVATE_VERTICAL_NANDA,
  }
}

function blockedStage({
  status,
  generatedAt,
  failureCode,
  completedStages,
  stoppedAt,
  correlationRef,
  stages,
}: {
  status: Exclude<OwnerAIWorkDesktopPrivateVerticalResult["status"], "vertical_fixture_ready">
  generatedAt: string
  failureCode: OwnerAIWorkDesktopPrivateVerticalFailureCode
  completedStages: readonly OwnerAIWorkDesktopPrivateVerticalStage[]
  stoppedAt: OwnerAIWorkDesktopPrivateVerticalResult["stoppedAt"]
  correlationRef: string | null
  stages: readonly OwnerAIWorkDesktopPrivateVerticalStageAudit[]
}) {
  return makeResult({
    status,
    generatedAt,
    failureCode,
    completedStages,
    stoppedAt,
    correlationRef,
    stages,
  })
}

export function createOwnerAIWorkDesktopPrivateVerticalOrchestrator(
  dependencies: PrivateVerticalDependencies,
) {
  return async function runOwnerAIWorkDesktopPrivateVertical(
    request: OwnerAIWorkDesktopPrivateVerticalRequest,
  ): Promise<OwnerAIWorkDesktopPrivateVerticalResult> {
    const generatedAt = dependencies.now().toISOString()
    if (!validRequest(request)) {
      return blockedStage({
        status: "invalid_request",
        generatedAt,
        failureCode: "invalid_request",
        completedStages: [],
        stoppedAt: "preflight",
        correlationRef: null,
        stages: [],
      })
    }

    const conversationId = request.conversationId.trim()
    const messageId = request.messageId.trim()
    const inboxItemId = request.inboxItemId.trim()
    const clientRequestId = request.clientRequestId.trim()
    const digest = correlationHash(request)
    const correlationRef = `vertical:${digest.slice(0, 32)}`
    const correlationSourceRef = `src_vertical_${digest.slice(0, 32)}`
    const stages: OwnerAIWorkDesktopPrivateVerticalStageAudit[] = []
    const completedStages: OwnerAIWorkDesktopPrivateVerticalStage[] = []

    let providerResult: OwnerAIWorkDesktopProviderFixtureResult
    try {
      providerResult = await dependencies.runProviderFixture({ conversationId, messageId })
    } catch {
      stages.push({
        stage: "provider_proposal",
        outcome: "failure",
        upstreamEventRef: "owner-conversation.provider-fixture.failed",
        reasonCode: "provider_stage_failure",
      })
      return blockedStage({
        status: "failure_safe",
        generatedAt,
        failureCode: "provider_stage_failure",
        completedStages,
        stoppedAt: "provider_proposal",
        correlationRef,
        stages,
      })
    }

    if (
      providerResult.status !== "fixture_proposal_ready" ||
      !providerResult.audit.requestRef ||
      !providerResult.audit.conversationRef ||
      !providerResult.audit.messageRef ||
      !providerResult.audit.contextPackageRef
    ) {
      stages.push({
        stage: "provider_proposal",
        outcome: "blocked",
        upstreamEventRef: providerResult.audit.eventRef,
        reasonCode: providerResult.failureCode,
      })
      return blockedStage({
        status: "blocked_at_provider",
        generatedAt,
        failureCode: "provider_stage_blocked",
        completedStages,
        stoppedAt: "provider_proposal",
        correlationRef,
        stages,
      })
    }
    stages.push({
      stage: "provider_proposal",
      outcome: "allowed_fixture",
      upstreamEventRef: providerResult.audit.eventRef,
      reasonCode: null,
    })
    completedStages.push("provider_proposal")

    let inboxResult: OwnerAIWorkDesktopInboxReturnResult
    try {
      inboxResult = await dependencies.runInboxReturn({
        conversationId,
        inboxItemId,
        clientRequestId,
        bodyText: request.replyText,
      })
    } catch {
      stages.push({
        stage: "inbox_return",
        outcome: "failure",
        upstreamEventRef: "owner-conversation.inbox-return.failed",
        reasonCode: "inbox_stage_failure",
      })
      return blockedStage({
        status: "failure_safe",
        generatedAt,
        failureCode: "inbox_stage_failure",
        completedStages,
        stoppedAt: "inbox_return",
        correlationRef,
        stages,
      })
    }

    if (
      !["proposal_fixture_recorded", "proposal_fixture_replayed"].includes(
        inboxResult.status,
      ) ||
      !inboxResult.receipt
    ) {
      stages.push({
        stage: "inbox_return",
        outcome: "blocked",
        upstreamEventRef: inboxResult.audit.eventRef,
        reasonCode: inboxResult.failureCode,
      })
      return blockedStage({
        status: "blocked_at_inbox",
        generatedAt,
        failureCode: "inbox_stage_blocked",
        completedStages,
        stoppedAt: "inbox_return",
        correlationRef,
        stages,
      })
    }
    const replayed = inboxResult.status === "proposal_fixture_replayed"
    stages.push({
      stage: "inbox_return",
      outcome: replayed ? "replayed_fixture" : "allowed_fixture",
      upstreamEventRef: inboxResult.audit.eventRef,
      reasonCode: null,
    })
    completedStages.push("inbox_return")

    let learningResult: OwnerAIWorkDesktopAgentLearningResult
    try {
      learningResult = await dependencies.runAgentLearningStage({
        request: {
          windowStartIso: request.learningWindowStartIso,
          windowEndIso: request.learningWindowEndIso,
          dailyFocusDate: request.learningFocusDate,
        },
        correlationSourceRef,
        upstreamRefs: {
          providerRequestRef: providerResult.audit.requestRef,
          inboxRequestRef: inboxResult.receipt.requestRef,
          inboxMessageRef: inboxResult.receipt.messageRef,
        },
      })
    } catch {
      stages.push({
        stage: "agent_learning",
        outcome: "failure",
        upstreamEventRef: "owner-agent-learning.failed",
        reasonCode: "agent_learning_stage_failure",
      })
      return blockedStage({
        status: "failure_safe",
        generatedAt,
        failureCode: "agent_learning_stage_failure",
        completedStages,
        stoppedAt: "agent_learning",
        correlationRef,
        stages,
      })
    }

    if (
      learningResult.status !== "rollups_and_candidates_fixture_ready" ||
      !learningResult.systemWeeklyRollup ||
      !learningResult.audit.windowRef
    ) {
      stages.push({
        stage: "agent_learning",
        outcome: "blocked",
        upstreamEventRef: learningResult.audit.eventRef,
        reasonCode: learningResult.failureCode,
      })
      return blockedStage({
        status: "blocked_at_agent_learning",
        generatedAt,
        failureCode: "agent_learning_stage_blocked",
        completedStages,
        stoppedAt: "agent_learning",
        correlationRef,
        stages,
      })
    }

    const dailyDiaryRefs = learningResult.focusDailyDiaries
      .filter((diary) => diary.sourceRefs.includes(correlationSourceRef))
      .map((diary) => diary.diaryRef)
    const weeklyRollupRefs = learningResult.weeklyRollups
      .filter((rollup) => rollup.sourceRefs.includes(correlationSourceRef))
      .map((rollup) => rollup.rollupRef)
    const candidateRefs = learningResult.candidates
      .filter((candidate) => candidate.sourceRefs.includes(correlationSourceRef))
      .map((candidate) => candidate.candidateRef)
    const hasSystemCorrelation =
      learningResult.systemWeeklyRollup.sourceRefs.includes(correlationSourceRef)

    if (
      dailyDiaryRefs.length === 0 ||
      weeklyRollupRefs.length === 0 ||
      candidateRefs.length === 0 ||
      !hasSystemCorrelation
    ) {
      stages.push({
        stage: "agent_learning",
        outcome: "blocked",
        upstreamEventRef: learningResult.audit.eventRef,
        reasonCode: "correlation_evidence_missing",
      })
      return blockedStage({
        status: "blocked_at_agent_learning",
        generatedAt,
        failureCode: "correlation_evidence_missing",
        completedStages,
        stoppedAt: "agent_learning",
        correlationRef,
        stages,
      })
    }

    stages.push({
      stage: "agent_learning",
      outcome: "allowed_fixture",
      upstreamEventRef: learningResult.audit.eventRef,
      reasonCode: null,
    })
    completedStages.push("agent_learning")

    return makeResult({
      status: "vertical_fixture_ready",
      generatedAt,
      failureCode: null,
      completedStages,
      stoppedAt: null,
      correlationRef,
      stages,
      correlation: {
        correlationRef,
        conversationRef: providerResult.audit.conversationRef,
        messageRef: providerResult.audit.messageRef,
        contextPackageRef: providerResult.audit.contextPackageRef,
        providerRequestRef: providerResult.audit.requestRef,
        inboxRequestRef: inboxResult.receipt.requestRef,
        inboxItemRef: inboxResult.receipt.inboxItemRef,
        inboxReturnPathRef: inboxResult.receipt.returnPathRef,
        inboxMessageRef: inboxResult.receipt.messageRef,
        learningWindowRef: learningResult.audit.windowRef,
        learningSourceRef: correlationSourceRef,
        dailyDiaryRefs,
        weeklyRollupRefs,
        candidateRefs,
        providerProposalBodyStored: false,
        inboxReplyBodyStored: false,
        identityStored: false,
        durable: false,
      },
    })
  }
}

const protectedPrivateVertical = createOwnerAIWorkDesktopPrivateVerticalOrchestrator({
  runProviderFixture: runOwnerAIWorkDesktopProviderFixture,
  runInboxReturn: executeOwnerAIWorkDesktopInboxReturn,
  async runAgentLearningStage(input) {
    return aggregateOwnerAIWorkDesktopAgentLearning(input.request)
  },
  now: () => new Date(),
})

export async function runOwnerAIWorkDesktopPrivateVertical(
  request: OwnerAIWorkDesktopPrivateVerticalRequest,
) {
  return protectedPrivateVertical(request)
}
