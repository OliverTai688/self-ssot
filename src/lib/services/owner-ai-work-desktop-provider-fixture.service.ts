import "server-only"

import {
  OWNER_AI_WORK_DESKTOP_PROVIDER_FIXTURE_MODE,
  OWNER_AI_WORK_DESKTOP_PROVIDER_FIXTURE_NANDA,
  OWNER_AI_WORK_DESKTOP_PROVIDER_FIXTURE_RUNTIME,
  OWNER_AI_WORK_DESKTOP_PROVIDER_FIXTURE_TASK_ID,
  type OwnerAIWorkDesktopProviderAdapter,
  type OwnerAIWorkDesktopProviderAdapterRequest,
  type OwnerAIWorkDesktopProviderFixtureAuditEnvelope,
  type OwnerAIWorkDesktopProviderFixtureFailureCode,
  type OwnerAIWorkDesktopProviderFixtureRequest,
  type OwnerAIWorkDesktopProviderFixtureResult,
} from "@/lib/contracts/owner-ai-work-desktop-provider-fixture.contract"
import { OWNER_AI_WORK_DESKTOP_CONVERSATION_RUNTIME_REQUIRED_AUTHZ_CHECKS } from "@/lib/contracts/owner-ai-work-desktop-conversation-runtime.contract"
import type { OwnerAIWorkDesktopConversationLoaderResult } from "@/lib/contracts/owner-ai-work-desktop-conversation-loader.contract"
import { loadOwnerAIWorkDesktopConversation } from "@/lib/services/owner-ai-work-desktop-conversation.service"

const CONVERSATION_ID_PATTERN = /^oc_[a-zA-Z0-9_-]{6,80}$/
const MESSAGE_ID_PATTERN = /^msg_[a-zA-Z0-9_-]{6,80}$/
const SECRET_LIKE_PATTERN =
  /(?:postgres(?:ql)?:\/\/|supabase_|service[_-]?role|bearer\s+[a-z0-9._-]+|api[_-]?key\s*[:=]|access[_-]?token\s*[:=]|refresh[_-]?token\s*[:=]|sk-(?:live|test|proj)-[a-z0-9_-]+)/i
const MAX_MESSAGE_LENGTH = 4_000
const MAX_CONTEXT_LABEL_LENGTH = 160

type ProviderFixtureDependencies = {
  loadConversation(request: {
    conversationId: string
  }): Promise<OwnerAIWorkDesktopConversationLoaderResult>
  adapter: OwnerAIWorkDesktopProviderAdapter
  now: () => Date
}

function opaqueRequestRef(conversationId: string, messageId: string) {
  return `fixture:${conversationId}:${messageId}`
}

function auditEnvelope({
  eventRef,
  decision,
  reasonCode,
  generatedAt,
  requestRef = null,
  conversationRef = null,
  messageRef = null,
  contextPackageRef = null,
  sourceRefIds = [],
  modelRef = null,
  redactionApplied = false,
  providerSafe = false,
}: {
  eventRef: OwnerAIWorkDesktopProviderFixtureAuditEnvelope["eventRef"]
  decision: OwnerAIWorkDesktopProviderFixtureAuditEnvelope["decision"]
  reasonCode: OwnerAIWorkDesktopProviderFixtureFailureCode | null
  generatedAt: string
  requestRef?: string | null
  conversationRef?: string | null
  messageRef?: string | null
  contextPackageRef?: string | null
  sourceRefIds?: readonly string[]
  modelRef?: "fixture:model:v1" | null
  redactionApplied?: boolean
  providerSafe?: boolean
}): OwnerAIWorkDesktopProviderFixtureAuditEnvelope {
  return {
    eventRef,
    decision,
    reasonCode,
    requestRef,
    conversationRef,
    messageRef,
    contextPackageRef,
    sourceRefIds: [...sourceRefIds],
    sourceRefCount: sourceRefIds.length,
    modelRef,
    redactionApplied,
    providerSafe,
    generatedAt,
    persisted: false,
    identityRedacted: true,
    messageBodyStored: false,
    providerPayloadStored: false,
    providerSecretStored: false,
  }
}

function result({
  status,
  generatedAt,
  failureCode,
  assistantProposal = null,
  audit,
}: {
  status: OwnerAIWorkDesktopProviderFixtureResult["status"]
  generatedAt: string
  failureCode: OwnerAIWorkDesktopProviderFixtureFailureCode | null
  assistantProposal?: OwnerAIWorkDesktopProviderFixtureResult["assistantProposal"]
  audit: OwnerAIWorkDesktopProviderFixtureAuditEnvelope
}): OwnerAIWorkDesktopProviderFixtureResult {
  return {
    taskId: OWNER_AI_WORK_DESKTOP_PROVIDER_FIXTURE_TASK_ID,
    mode: OWNER_AI_WORK_DESKTOP_PROVIDER_FIXTURE_MODE,
    status,
    generatedAt,
    failureCode,
    assistantProposal,
    audit,
    runtime: OWNER_AI_WORK_DESKTOP_PROVIDER_FIXTURE_RUNTIME,
    nanda: OWNER_AI_WORK_DESKTOP_PROVIDER_FIXTURE_NANDA,
  }
}

function blocked(
  generatedAt: string,
  failureCode: OwnerAIWorkDesktopProviderFixtureFailureCode,
  refs: Partial<Pick<
    OwnerAIWorkDesktopProviderFixtureAuditEnvelope,
    | "requestRef"
    | "conversationRef"
    | "messageRef"
    | "contextPackageRef"
    | "sourceRefIds"
    | "redactionApplied"
    | "providerSafe"
  >> = {},
) {
  return result({
    status: "blocked",
    generatedAt,
    failureCode,
    audit: auditEnvelope({
      eventRef:
        failureCode === "conversation_unavailable" || failureCode === "adapter_unavailable"
          ? "owner-conversation.provider-fixture.unavailable"
          : "owner-conversation.provider-fixture.blocked",
      decision:
        failureCode === "conversation_unavailable" || failureCode === "adapter_unavailable"
          ? "unavailable"
          : "deny",
      reasonCode: failureCode,
      generatedAt,
      ...refs,
    }),
  })
}

function contextIsProviderSafe(
  loaded: OwnerAIWorkDesktopConversationLoaderResult,
) {
  const thread = loaded.thread
  const contextPackage = thread?.latestContextPackage
  if (!thread || !contextPackage) return false

  const checks = new Map(contextPackage.resolutionChecks.map((check) => [check.checkId, check]))
  return (
    thread.visibility === "personal_private" &&
    contextPackage.conversationId === thread.conversationId &&
    contextPackage.visibility === "personal_private" &&
    contextPackage.status === "resolved" &&
    contextPackage.providerSafe === true &&
    contextPackage.redactionApplied === true &&
    contextPackage.deniedRefCount === 0 &&
    OWNER_AI_WORK_DESKTOP_CONVERSATION_RUNTIME_REQUIRED_AUTHZ_CHECKS.every(
      (checkId) => checks.get(checkId)?.passed === true,
    ) &&
    contextPackage.sourceRefs.every(
      (sourceRef) =>
        sourceRef.visibility === "personal_private" &&
        sourceRef.resolvedStatus === "allowed" &&
        sourceRef.redactionClass !== "blocked_secret_or_high_risk" &&
        !SECRET_LIKE_PATTERN.test(sourceRef.sourceDisplayLabel),
    )
  )
}

export function createOwnerAIWorkDesktopProviderFixtureExecutor(
  dependencies: ProviderFixtureDependencies,
) {
  return async function runOwnerAIWorkDesktopProviderFixture(
    request: OwnerAIWorkDesktopProviderFixtureRequest,
  ): Promise<OwnerAIWorkDesktopProviderFixtureResult> {
    const generatedAt = dependencies.now().toISOString()
    const conversationId = request.conversationId.trim()
    const messageId = request.messageId.trim()

    if (
      !CONVERSATION_ID_PATTERN.test(conversationId) ||
      !MESSAGE_ID_PATTERN.test(messageId)
    ) {
      return blocked(generatedAt, "invalid_request")
    }

    const loaded = await dependencies.loadConversation({ conversationId })
    if (loaded.status !== "ready_personal_private" || !loaded.thread) {
      return blocked(generatedAt, "conversation_unavailable", {
        conversationRef: conversationId,
        messageRef: messageId,
      })
    }

    const thread = loaded.thread
    const message = thread.messages.find((candidate) => candidate.messageId === messageId)
    const contextPackage = thread.latestContextPackage
    const requestRef = opaqueRequestRef(conversationId, messageId)

    if (
      !message ||
      message.conversationId !== conversationId ||
      message.role !== "owner" ||
      !["submitted", "context_resolved"].includes(message.status)
    ) {
      return blocked(generatedAt, "message_unavailable", {
        requestRef,
        conversationRef: conversationId,
        messageRef: messageId,
      })
    }

    if (!contextPackage || !contextIsProviderSafe(loaded)) {
      return blocked(generatedAt, "context_not_provider_safe", {
        requestRef,
        conversationRef: conversationId,
        messageRef: messageId,
        contextPackageRef: contextPackage?.contextPackageId ?? null,
        sourceRefIds: contextPackage?.sourceRefs.map((sourceRef) => sourceRef.refId) ?? [],
        redactionApplied: contextPackage?.redactionApplied ?? false,
        providerSafe: contextPackage?.providerSafe ?? false,
      })
    }

    const messageText = message.bodyText.trim()
    const knownSourceRefIds = new Set(contextPackage.sourceRefs.map((sourceRef) => sourceRef.refId))
    if (
      !messageText ||
      messageText.length > MAX_MESSAGE_LENGTH ||
      SECRET_LIKE_PATTERN.test(messageText) ||
      message.sourceRefIds.some((sourceRefId) => !knownSourceRefIds.has(sourceRefId))
    ) {
      return blocked(generatedAt, "unsafe_request", {
        requestRef,
        conversationRef: conversationId,
        messageRef: messageId,
        contextPackageRef: contextPackage.contextPackageId,
        sourceRefIds: contextPackage.sourceRefs.map((sourceRef) => sourceRef.refId),
        redactionApplied: true,
        providerSafe: false,
      })
    }

    const adapterRequest: OwnerAIWorkDesktopProviderAdapterRequest = {
      requestRef,
      conversationRef: conversationId,
      messageRef: messageId,
      modelRef: "fixture:model:v1",
      messageText,
      contextItems: contextPackage.sourceRefs.map((sourceRef, index) => {
        if (sourceRef.redactionClass === "blocked_secret_or_high_risk") {
          throw new Error("Provider-unsafe context bypassed the preflight check.")
        }
        return {
          refToken: `context-${index + 1}`,
          sourceType: sourceRef.sourceType,
          displayLabel: sourceRef.sourceDisplayLabel.slice(0, MAX_CONTEXT_LABEL_LENGTH),
          redactionClass: sourceRef.redactionClass,
        }
      }),
    }

    let adapterResult
    try {
      adapterResult = await dependencies.adapter.execute(adapterRequest)
    } catch {
      adapterResult = { status: "failure", code: "fixture_failure" } as const
    }

    const auditRefs = {
      requestRef,
      conversationRef: conversationId,
      messageRef: messageId,
      contextPackageRef: contextPackage.contextPackageId,
      sourceRefIds: contextPackage.sourceRefs.map((sourceRef) => sourceRef.refId),
      redactionApplied: true,
      providerSafe: true,
    } as const

    if (adapterResult.status === "failure") {
      if (adapterResult.code === "adapter_unavailable") {
        return blocked(generatedAt, "adapter_unavailable", auditRefs)
      }
      return result({
        status: "fixture_failure_safe",
        generatedAt,
        failureCode: adapterResult.code,
        audit: auditEnvelope({
          eventRef: "owner-conversation.provider-fixture.failed",
          decision: "failure",
          reasonCode: adapterResult.code,
          generatedAt,
          modelRef: "fixture:model:v1",
          ...auditRefs,
        }),
      })
    }

    return result({
      status: "fixture_proposal_ready",
      generatedAt,
      failureCode: null,
      assistantProposal: {
        bodyText: adapterResult.response.assistantText,
        modelRef: adapterResult.response.modelRef,
        finishReason: adapterResult.response.finishReason,
        ownerReviewRequired: true,
        persisted: false,
      },
      audit: auditEnvelope({
        eventRef: "owner-conversation.provider-fixture.completed",
        decision: "allow_fixture",
        reasonCode: null,
        generatedAt,
        modelRef: adapterResult.response.modelRef,
        ...auditRefs,
      }),
    })
  }
}

export const ownerAIWorkDesktopDisabledProviderAdapter: OwnerAIWorkDesktopProviderAdapter = {
  mode: "disabled_no_provider",
  async execute() {
    return { status: "failure", code: "adapter_unavailable" }
  },
}

export const ownerAIWorkDesktopDeterministicFixtureAdapter: OwnerAIWorkDesktopProviderAdapter = {
  mode: "fixture_disposable",
  async execute(request) {
    return {
      status: "success",
      response: {
        assistantText: `Fixture proposal prepared from ${request.contextItems.length} authorized context item(s).`,
        modelRef: "fixture:model:v1",
        finishReason: "fixture_complete",
        inputTokenEstimate: Math.ceil(request.messageText.length / 4),
        outputTokenEstimate: 16,
      },
    }
  },
}

const protectedProviderFixture = createOwnerAIWorkDesktopProviderFixtureExecutor({
  loadConversation: loadOwnerAIWorkDesktopConversation,
  adapter: ownerAIWorkDesktopDisabledProviderAdapter,
  now: () => new Date(),
})

export async function runOwnerAIWorkDesktopProviderFixture(
  request: OwnerAIWorkDesktopProviderFixtureRequest,
) {
  return protectedProviderFixture(request)
}
