import "server-only"

import {
  OWNER_SOURCE_CONTINUITY_BFF_MODE,
  OWNER_SOURCE_CONTINUITY_BFF_TASK_ID,
  OWNER_SOURCE_CONTINUITY_NANDA,
  OWNER_SOURCE_CONTINUITY_PROVIDERS,
  OWNER_SOURCE_CONTINUITY_RUNTIME,
  type OwnerSourceContinuityAdapter,
  type OwnerSourceContinuityAdapterRequest,
  type OwnerSourceContinuityAuditEnvelope,
  type OwnerSourceContinuityConnectionRecord,
  type OwnerSourceContinuityFailureCode,
  type OwnerSourceContinuityNormalizedItem,
  type OwnerSourceContinuityProvider,
  type OwnerSourceContinuityRepository,
  type OwnerSourceContinuityRequest,
  type OwnerSourceContinuityResult,
} from "@/lib/contracts/owner-source-continuity-bff.contract"
import {
  requireUser,
  type AuthenticatedUser,
} from "@/lib/services/auth.service"

const CONNECTION_ID_PATTERN = /^conn_[a-zA-Z0-9_-]{6,80}$/
const OPAQUE_REF_PATTERN = /^[a-z][a-z0-9_-]{5,100}$/
const MAX_ITEMS = 20

const EXPECTED_SCOPE_KIND: Record<
  OwnerSourceContinuityProvider,
  OwnerSourceContinuityConnectionRecord["scope"]["kind"]
> = {
  line: "line_group",
  google_drive: "drive_folder",
  gmail: "gmail_query",
}

const EXPECTED_ITEM: Record<
  OwnerSourceContinuityProvider,
  {
    eventKinds: readonly OwnerSourceContinuityNormalizedItem["eventKind"][]
    sourceKind: OwnerSourceContinuityNormalizedItem["sourceKind"]
  }
> = {
  line: {
    eventKinds: ["message_created", "message_unsent"],
    sourceKind: "line_message",
  },
  google_drive: {
    eventKinds: ["file_revision_created", "file_trashed"],
    sourceKind: "drive_file_revision",
  },
  gmail: {
    eventKinds: ["message_discovered", "message_deleted"],
    sourceKind: "gmail_message_metadata",
  },
}

type OwnerSourceContinuityDependencies = {
  resolveUser: () => Promise<AuthenticatedUser>
  repository: OwnerSourceContinuityRepository
  adapters: Record<OwnerSourceContinuityProvider, OwnerSourceContinuityAdapter>
  now: () => Date
}

function requestRef(connectionOpaqueId: string, provider: OwnerSourceContinuityProvider) {
  return `source-continuity:${provider}:${connectionOpaqueId}`
}

function auditEnvelope({
  eventRef,
  decision,
  reasonCode,
  generatedAt,
  requestRef: resolvedRequestRef = null,
  connectionRef = null,
  provider = null,
  itemRefs = [],
}: {
  eventRef: OwnerSourceContinuityAuditEnvelope["eventRef"]
  decision: OwnerSourceContinuityAuditEnvelope["decision"]
  reasonCode: OwnerSourceContinuityFailureCode | null
  generatedAt: string
  requestRef?: string | null
  connectionRef?: string | null
  provider?: OwnerSourceContinuityProvider | null
  itemRefs?: readonly string[]
}): OwnerSourceContinuityAuditEnvelope {
  return {
    eventRef,
    decision,
    reasonCode,
    requestRef: resolvedRequestRef,
    connectionRef,
    provider,
    itemRefs: [...itemRefs],
    itemCount: itemRefs.length,
    generatedAt,
    persisted: false,
    identityRedacted: true,
    sourceBodyStored: false,
    rawProviderPayloadStored: false,
    nativeProviderIdStored: false,
    providerSecretStored: false,
    rawCursorStored: false,
  }
}

function result({
  status,
  generatedAt,
  failureCode,
  continuity = null,
  audit,
}: {
  status: OwnerSourceContinuityResult["status"]
  generatedAt: string
  failureCode: OwnerSourceContinuityFailureCode | null
  continuity?: OwnerSourceContinuityResult["continuity"]
  audit: OwnerSourceContinuityAuditEnvelope
}): OwnerSourceContinuityResult {
  return {
    taskId: OWNER_SOURCE_CONTINUITY_BFF_TASK_ID,
    mode: OWNER_SOURCE_CONTINUITY_BFF_MODE,
    status,
    generatedAt,
    failureCode,
    continuity,
    audit,
    runtime: OWNER_SOURCE_CONTINUITY_RUNTIME,
    nanda: OWNER_SOURCE_CONTINUITY_NANDA,
  }
}

function blocked(
  generatedAt: string,
  failureCode: OwnerSourceContinuityFailureCode,
  refs: Partial<
    Pick<
      OwnerSourceContinuityAuditEnvelope,
      "requestRef" | "connectionRef" | "provider" | "itemRefs"
    >
  > = {},
) {
  const unavailable = ["connection_unavailable", "adapter_unavailable"].includes(failureCode)
  return result({
    status: "blocked",
    generatedAt,
    failureCode,
    audit: auditEnvelope({
      eventRef: unavailable
        ? "owner-source.continuity.unavailable"
        : "owner-source.continuity.blocked",
      decision: unavailable ? "unavailable" : "deny",
      reasonCode: failureCode,
      generatedAt,
      ...refs,
    }),
  })
}

function requestIsValid(request: OwnerSourceContinuityRequest) {
  return (
    request.operation === "preview_incremental_continuity" &&
    CONNECTION_ID_PATTERN.test(request.connectionOpaqueId.trim()) &&
    OWNER_SOURCE_CONTINUITY_PROVIDERS.includes(request.expectedProvider)
  )
}

function connectionFailure(
  record: OwnerSourceContinuityConnectionRecord,
  ownerProfileId: string,
  connectionOpaqueId: string,
  expectedProvider: OwnerSourceContinuityProvider,
): OwnerSourceContinuityFailureCode | null {
  if (
    record.ownerProfileId !== ownerProfileId ||
    record.connectionOpaqueId !== connectionOpaqueId
  ) {
    return "connection_unavailable"
  }
  if (record.provider !== expectedProvider) return "provider_mismatch"
  if (record.lifecycle !== "active_owner_consented") return "connection_not_active"
  if (record.authorizationState !== "connected") return "authorization_not_connected"
  if (
    record.scope.kind !== EXPECTED_SCOPE_KIND[record.provider] ||
    record.scope.visibility !== "personal_private_owner" ||
    record.scope.redactionVersion !== "source-redaction-v1" ||
    !OPAQUE_REF_PATTERN.test(record.scope.scopeOpaqueRef)
  ) {
    return "scope_not_approved"
  }
  if (record.scope.consentVersion !== "owner-source-consent-v1") return "consent_invalid"
  if (record.scope.retentionDays !== 180) return "retention_policy_mismatch"
  if (
    !Number.isSafeInteger(record.cursor.version) ||
    record.cursor.version < 0 ||
    !OPAQUE_REF_PATTERN.test(record.cursor.cursorOpaqueRef)
  ) {
    return "cursor_invalid"
  }
  return null
}

function adapterContractFailure(
  provider: OwnerSourceContinuityProvider,
  cursorVersion: number,
  adapterResult: Extract<
    Awaited<ReturnType<OwnerSourceContinuityAdapter["preview"]>>,
    { status: "success" }
  >,
): OwnerSourceContinuityFailureCode | null {
  if (adapterResult.provider !== provider) return "adapter_contract_invalid"
  if (adapterResult.replayState === "replayed") return "replay_rejected"
  if (adapterResult.cursorVersionBefore !== cursorVersion) return "stale_cursor"
  if (adapterResult.cursorVersionAfter !== cursorVersion + 1) return "adapter_contract_invalid"
  if (
    adapterResult.rawProviderPayloadIncluded !== false ||
    adapterResult.nativeProviderIdIncluded !== false ||
    adapterResult.secretMaterialIncluded !== false ||
    adapterResult.items.length > MAX_ITEMS
  ) {
    return "adapter_contract_invalid"
  }

  const expected = EXPECTED_ITEM[provider]
  const refs = new Set<string>()
  for (const item of adapterResult.items) {
    if (
      !OPAQUE_REF_PATTERN.test(item.itemRefToken) ||
      !OPAQUE_REF_PATTERN.test(item.sourceVersionRefToken) ||
      refs.has(item.itemRefToken) ||
      !expected.eventKinds.includes(item.eventKind) ||
      item.sourceKind !== expected.sourceKind ||
      item.contentIncluded !== false ||
      !Number.isFinite(Date.parse(item.observedAtIso))
    ) {
      return "adapter_contract_invalid"
    }
    refs.add(item.itemRefToken)
  }
  return null
}

export function createOwnerSourceContinuityBff(
  dependencies: OwnerSourceContinuityDependencies,
) {
  return async function previewOwnerSourceContinuity(
    request: OwnerSourceContinuityRequest,
  ): Promise<OwnerSourceContinuityResult> {
    const user = await dependencies.resolveUser()
    if (!user.id) throw new Error("Unauthorized")

    const generatedAt = dependencies.now().toISOString()
    if (!requestIsValid(request)) return blocked(generatedAt, "invalid_request")

    const connectionOpaqueId = request.connectionOpaqueId.trim()
    const repositoryResult = await dependencies.repository.findForOwner({
      ownerProfileId: user.id,
      connectionOpaqueId,
    })
    if (repositoryResult.status !== "found") {
      return blocked(generatedAt, "connection_unavailable", {
        connectionRef: connectionOpaqueId,
        provider: request.expectedProvider,
      })
    }

    const record = repositoryResult.record
    const resolvedRequestRef = requestRef(connectionOpaqueId, request.expectedProvider)
    const recordFailure = connectionFailure(
      record,
      user.id,
      connectionOpaqueId,
      request.expectedProvider,
    )
    if (recordFailure) {
      return blocked(generatedAt, recordFailure, {
        requestRef: resolvedRequestRef,
        connectionRef: connectionOpaqueId,
        provider: request.expectedProvider,
      })
    }

    const adapter = dependencies.adapters[record.provider]
    if (adapter.mode !== "deterministic_fixture") {
      return blocked(generatedAt, "adapter_unavailable", {
        requestRef: resolvedRequestRef,
        connectionRef: connectionOpaqueId,
        provider: record.provider,
      })
    }

    const adapterRequest: OwnerSourceContinuityAdapterRequest = {
      operation: "preview_incremental_continuity",
      provider: record.provider,
      requestRef: resolvedRequestRef,
      connectionToken: "connection-1",
      scopeToken: "scope-1",
      cursorVersion: record.cursor.version,
    }

    let adapterResult
    try {
      adapterResult = await adapter.preview(adapterRequest)
    } catch {
      adapterResult = { status: "failure", code: "fixture_failure" } as const
    }

    const auditRefs = {
      requestRef: resolvedRequestRef,
      connectionRef: connectionOpaqueId,
      provider: record.provider,
    } as const
    if (adapterResult.status === "failure") {
      if (adapterResult.code === "adapter_unavailable") {
        return blocked(generatedAt, "adapter_unavailable", auditRefs)
      }
      return result({
        status: "fixture_failure_safe",
        generatedAt,
        failureCode: "adapter_failure",
        audit: auditEnvelope({
          eventRef: "owner-source.continuity.fixture.failed",
          decision: "failure",
          reasonCode: "adapter_failure",
          generatedAt,
          ...auditRefs,
        }),
      })
    }

    const contractFailure = adapterContractFailure(
      record.provider,
      record.cursor.version,
      adapterResult,
    )
    if (contractFailure) {
      return blocked(generatedAt, contractFailure, auditRefs)
    }

    const items = adapterResult.items.map((item) => ({
      itemRef: item.itemRefToken,
      provider: record.provider,
      eventKind: item.eventKind,
      sourceKind: item.sourceKind,
      sourceVersionRef: item.sourceVersionRefToken,
      observedAtIso: item.observedAtIso,
      contentIncluded: false as const,
    }))

    return result({
      status: "continuity_proposal_ready",
      generatedAt,
      failureCode: null,
      continuity: {
        connectionRef: connectionOpaqueId,
        provider: record.provider,
        items,
        cursorReceipt: {
          versionBefore: adapterResult.cursorVersionBefore,
          versionAfter: adapterResult.cursorVersionAfter,
          replaySafe: true,
          persisted: false,
        },
        ownerReviewRequired: true,
        providerCallExecuted: false,
        persisted: false,
      },
      audit: auditEnvelope({
        eventRef: "owner-source.continuity.fixture.ready",
        decision: "allow_fixture",
        reasonCode: null,
        generatedAt,
        itemRefs: items.map((item) => item.itemRef),
        ...auditRefs,
      }),
    })
  }
}

export const ownerSourceContinuityDisabledRepository: OwnerSourceContinuityRepository = {
  mode: "disabled_no_schema",
  async findForOwner() {
    return {
      status: "unavailable",
      reasonCode: "source_connection_schema_not_approved",
    }
  },
}

export const ownerSourceContinuityDisabledAdapter: OwnerSourceContinuityAdapter = {
  mode: "disabled_no_provider",
  async preview() {
    return { status: "failure", code: "adapter_unavailable" }
  },
}

function deterministicItem(provider: OwnerSourceContinuityProvider, observedAtIso: string) {
  if (provider === "line") {
    return {
      itemRefToken: "line_item_001",
      eventKind: "message_created",
      sourceKind: "line_message",
      sourceVersionRefToken: "line_version_001",
      observedAtIso,
      contentIncluded: false,
    } as const
  }
  if (provider === "google_drive") {
    return {
      itemRefToken: "drive_item_001",
      eventKind: "file_revision_created",
      sourceKind: "drive_file_revision",
      sourceVersionRefToken: "drive_version_001",
      observedAtIso,
      contentIncluded: false,
    } as const
  }
  return {
    itemRefToken: "gmail_item_001",
    eventKind: "message_discovered",
    sourceKind: "gmail_message_metadata",
    sourceVersionRefToken: "gmail_version_001",
    observedAtIso,
    contentIncluded: false,
  } as const
}

export function createOwnerSourceContinuityDeterministicAdapter(
  provider: OwnerSourceContinuityProvider,
  observedAtIso = "2026-09-01T14:30:00.000Z",
): OwnerSourceContinuityAdapter {
  return {
    mode: "deterministic_fixture",
    async preview(request) {
      return {
        status: "success",
        provider,
        cursorVersionBefore: request.cursorVersion,
        cursorVersionAfter: request.cursorVersion + 1,
        replayState: "new",
        items: [deterministicItem(provider, observedAtIso)],
        rawProviderPayloadIncluded: false,
        nativeProviderIdIncluded: false,
        secretMaterialIncluded: false,
      }
    },
  }
}

const protectedOwnerSourceContinuity = createOwnerSourceContinuityBff({
  resolveUser: requireUser,
  repository: ownerSourceContinuityDisabledRepository,
  adapters: {
    line: ownerSourceContinuityDisabledAdapter,
    google_drive: ownerSourceContinuityDisabledAdapter,
    gmail: ownerSourceContinuityDisabledAdapter,
  },
  now: () => new Date(),
})

export async function previewOwnerSourceContinuity(
  request: OwnerSourceContinuityRequest,
) {
  return protectedOwnerSourceContinuity(request)
}
