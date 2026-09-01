import assert from "node:assert/strict"
import { readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"

import type {
  OwnerSourceContinuityAdapter,
  OwnerSourceContinuityAdapterRequest,
  OwnerSourceContinuityAdapterResult,
  OwnerSourceContinuityConnectionRecord,
  OwnerSourceContinuityProvider,
  OwnerSourceContinuityRepository,
  OwnerSourceContinuityRepositoryResult,
  OwnerSourceContinuityResult,
} from "../src/lib/contracts/owner-source-continuity-bff.contract"
import {
  createOwnerSourceContinuityBff,
  createOwnerSourceContinuityDeterministicAdapter,
  ownerSourceContinuityDisabledAdapter,
  ownerSourceContinuityDisabledRepository,
} from "../src/lib/services/owner-source-continuity-bff.service"

const NOW = new Date("2026-09-01T14:30:00.000Z")
const OWNER_ID = "profile_owner_source_continuity"
const CONNECTION_ID = "conn_owner_source_001"

const PROVIDER_SHAPES = {
  line: {
    scopeKind: "line_group",
    scopeRef: "line_scope_001",
  },
  google_drive: {
    scopeKind: "drive_folder",
    scopeRef: "drive_scope_001",
  },
  gmail: {
    scopeKind: "gmail_query",
    scopeRef: "gmail_scope_001",
  },
} as const

type RecordOverrides = {
  ownerProfileId?: string
  connectionOpaqueId?: string
  lifecycle?: OwnerSourceContinuityConnectionRecord["lifecycle"]
  authorizationState?: OwnerSourceContinuityConnectionRecord["authorizationState"]
  scopeKind?: OwnerSourceContinuityConnectionRecord["scope"]["kind"]
  scopeOpaqueRef?: string
  consentVersion?: string
  retentionDays?: number
  visibility?: string
  redactionVersion?: string
  cursorVersion?: number
  cursorOpaqueRef?: string
}

function makeRecord(
  provider: OwnerSourceContinuityProvider = "line",
  overrides: RecordOverrides = {},
): OwnerSourceContinuityConnectionRecord {
  const shape = PROVIDER_SHAPES[provider]
  return {
    ownerProfileId: overrides.ownerProfileId ?? OWNER_ID,
    connectionOpaqueId: overrides.connectionOpaqueId ?? CONNECTION_ID,
    provider,
    lifecycle: overrides.lifecycle ?? "active_owner_consented",
    authorizationState: overrides.authorizationState ?? "connected",
    scope: {
      kind: overrides.scopeKind ?? shape.scopeKind,
      scopeOpaqueRef: overrides.scopeOpaqueRef ?? shape.scopeRef,
      consentVersion:
        (overrides.consentVersion as "owner-source-consent-v1" | undefined) ??
        "owner-source-consent-v1",
      retentionDays: overrides.retentionDays ?? 180,
      visibility:
        (overrides.visibility as "personal_private_owner" | undefined) ??
        "personal_private_owner",
      redactionVersion:
        (overrides.redactionVersion as "source-redaction-v1" | undefined) ??
        "source-redaction-v1",
    },
    cursor: {
      version: overrides.cursorVersion ?? 4,
      cursorOpaqueRef: overrides.cursorOpaqueRef ?? `${provider}_cursor_004`,
    },
  }
}

function repositoryReturning(
  result: OwnerSourceContinuityRepositoryResult,
  onRead: (input: { ownerProfileId: string; connectionOpaqueId: string }) => void = () => {},
): OwnerSourceContinuityRepository {
  return {
    mode: "fixture_disposable",
    async findForOwner(input) {
      onRead(input)
      return result
    },
  }
}

function adapters(
  overrides: Partial<Record<OwnerSourceContinuityProvider, OwnerSourceContinuityAdapter>> = {},
) {
  return {
    line: overrides.line ?? createOwnerSourceContinuityDeterministicAdapter("line"),
    google_drive:
      overrides.google_drive ?? createOwnerSourceContinuityDeterministicAdapter("google_drive"),
    gmail: overrides.gmail ?? createOwnerSourceContinuityDeterministicAdapter("gmail"),
  }
}

function unsafeAdapter(result: unknown): OwnerSourceContinuityAdapter {
  return {
    mode: "deterministic_fixture",
    async preview() {
      return result as OwnerSourceContinuityAdapterResult
    },
  }
}

function makeBff({
  record = makeRecord(),
  repositoryResult,
  adapterOverrides,
  resolveUser,
  onRead,
}: {
  record?: OwnerSourceContinuityConnectionRecord
  repositoryResult?: OwnerSourceContinuityRepositoryResult
  adapterOverrides?: Partial<Record<OwnerSourceContinuityProvider, OwnerSourceContinuityAdapter>>
  resolveUser?: () => Promise<{ id: string; email: string; role: "OWNER" }>
  onRead?: (input: { ownerProfileId: string; connectionOpaqueId: string }) => void
} = {}) {
  return createOwnerSourceContinuityBff({
    resolveUser:
      resolveUser ??
      (async () => ({
        id: OWNER_ID,
        email: "owner@example.invalid",
        role: "OWNER" as const,
      })),
    repository: repositoryReturning(
      repositoryResult ?? { status: "found", record },
      onRead,
    ),
    adapters: adapters(adapterOverrides),
    now: () => NOW,
  })
}

function request(provider: OwnerSourceContinuityProvider = "line") {
  return {
    operation: "preview_incremental_continuity" as const,
    connectionOpaqueId: CONNECTION_ID,
    expectedProvider: provider,
  }
}

function validAdapterResult(
  provider: OwnerSourceContinuityProvider = "line",
): Extract<OwnerSourceContinuityAdapterResult, { status: "success" }> {
  const source = {
    line: {
      eventKind: "message_created",
      sourceKind: "line_message",
    },
    google_drive: {
      eventKind: "file_revision_created",
      sourceKind: "drive_file_revision",
    },
    gmail: {
      eventKind: "message_discovered",
      sourceKind: "gmail_message_metadata",
    },
  } as const
  return {
    status: "success",
    provider,
    cursorVersionBefore: 4,
    cursorVersionAfter: 5,
    replayState: "new",
    items: [
      {
        itemRefToken: `${provider}_item_001`,
        eventKind: source[provider].eventKind,
        sourceKind: source[provider].sourceKind,
        sourceVersionRefToken: `${provider}_version_001`,
        observedAtIso: NOW.toISOString(),
        contentIncluded: false,
      },
    ],
    rawProviderPayloadIncluded: false,
    nativeProviderIdIncluded: false,
    secretMaterialIncluded: false,
  }
}

const cases: Array<{ id: string; passed: true }> = []
function pass(id: string, assertion: () => void) {
  assertion()
  cases.push({ id, passed: true })
}

async function main() {
  const capturedRequests: OwnerSourceContinuityAdapterRequest[] = []
  const outputs: OwnerSourceContinuityResult[] = []
  for (const provider of ["line", "google_drive", "gmail"] as const) {
    const capture: OwnerSourceContinuityAdapter = {
      mode: "deterministic_fixture",
      async preview(adapterRequest) {
        capturedRequests.push(adapterRequest)
        return createOwnerSourceContinuityDeterministicAdapter(provider).preview(adapterRequest)
      },
    }
    const output = await makeBff({
      record: makeRecord(provider),
      adapterOverrides: { [provider]: capture },
    })(request(provider))
    outputs.push(output)
    pass(`${provider}_owner_continuity_fixture_ready`, () => {
      assert.equal(output.status, "continuity_proposal_ready")
      assert.equal(output.continuity?.provider, provider)
      assert.equal(output.continuity?.ownerReviewRequired, true)
      assert.equal(output.continuity?.providerCallExecuted, false)
      assert.equal(output.continuity?.persisted, false)
      assert.equal(output.continuity?.items.length, 1)
      assert.equal(output.continuity?.items[0]?.contentIncluded, false)
    })
  }

  pass("adapter_request_uses_tokens_not_owner_or_native_scope_identity", () => {
    const serialized = JSON.stringify(capturedRequests)
    assert.equal(serialized.includes(OWNER_ID), false)
    assert.equal(serialized.includes("owner@example.invalid"), false)
    assert.equal(serialized.includes("line_scope_001"), false)
    assert.equal(serialized.includes("drive_scope_001"), false)
    assert.equal(serialized.includes("gmail_scope_001"), false)
    assert.equal(capturedRequests.every((item) => item.connectionToken === "connection-1"), true)
    assert.equal(capturedRequests.every((item) => item.scopeToken === "scope-1"), true)
  })

  let authResolved = false
  let repositoryReads = 0
  const invalid = await makeBff({
    resolveUser: async () => {
      authResolved = true
      return { id: OWNER_ID, email: "owner@example.invalid", role: "OWNER" }
    },
    onRead: () => {
      repositoryReads += 1
    },
  })({ ...request(), connectionOpaqueId: "bad" })
  pass("require_user_resolves_before_request_validation", () => {
    assert.equal(authResolved, true)
    assert.equal(invalid.failureCode, "invalid_request")
    assert.equal(repositoryReads, 0)
  })

  let unauthenticatedError = ""
  try {
    await makeBff({
      resolveUser: async () => {
        throw new Error("Unauthorized")
      },
      onRead: () => {
        repositoryReads += 1
      },
    })(request())
  } catch (error) {
    unauthenticatedError = error instanceof Error ? error.message : "unknown"
  }
  pass("unauthenticated_request_stops_before_repository", () => {
    assert.equal(unauthenticatedError, "Unauthorized")
    assert.equal(repositoryReads, 0)
  })

  let repositoryInput: { ownerProfileId: string; connectionOpaqueId: string } | null = null
  await makeBff({ onRead: (input) => (repositoryInput = input) })(request())
  pass("repository_owner_scope_comes_only_from_authenticated_user", () => {
    assert.deepEqual(repositoryInput, {
      ownerProfileId: OWNER_ID,
      connectionOpaqueId: CONNECTION_ID,
    })
    assert.equal("ownerProfileId" in request(), false)
  })

  const crossOwner = await makeBff({
    record: makeRecord("line", { ownerProfileId: "profile_other_owner" }),
  })(request())
  pass("cross_owner_record_coalesces_to_connection_unavailable", () => {
    assert.equal(crossOwner.status, "blocked")
    assert.equal(crossOwner.failureCode, "connection_unavailable")
  })

  const mismatchedConnection = await makeBff({
    record: makeRecord("line", { connectionOpaqueId: "conn_other_source_001" }),
  })(request())
  pass("mismatched_connection_record_coalesces_to_unavailable", () => {
    assert.equal(mismatchedConnection.failureCode, "connection_unavailable")
  })

  for (const lifecycle of ["paused", "revoked", "blocked"] as const) {
    const response = await makeBff({ record: makeRecord("line", { lifecycle }) })(request())
    pass(`${lifecycle}_connection_blocks_before_adapter`, () => {
      assert.equal(response.failureCode, "connection_not_active")
    })
  }

  const reauth = await makeBff({
    record: makeRecord("line", { authorizationState: "reauth_required" }),
  })(request())
  pass("reauth_required_connection_blocks", () => {
    assert.equal(reauth.failureCode, "authorization_not_connected")
  })

  const providerMismatch = await makeBff({ record: makeRecord("google_drive") })(request("line"))
  pass("expected_provider_mismatch_blocks", () => {
    assert.equal(providerMismatch.failureCode, "provider_mismatch")
  })

  const scopeMismatch = await makeBff({
    record: makeRecord("line", { scopeKind: "gmail_query" }),
  })(request())
  pass("provider_scope_kind_mismatch_blocks", () => {
    assert.equal(scopeMismatch.failureCode, "scope_not_approved")
  })

  const nonPrivateScope = await makeBff({
    record: makeRecord("line", { visibility: "team_shared" }),
  })(request())
  pass("non_personal_private_scope_blocks", () => {
    assert.equal(nonPrivateScope.failureCode, "scope_not_approved")
  })

  const invalidConsent = await makeBff({
    record: makeRecord("line", { consentVersion: "legacy-consent" }),
  })(request())
  pass("invalid_consent_version_blocks", () => {
    assert.equal(invalidConsent.failureCode, "consent_invalid")
  })

  const wrongRetention = await makeBff({
    record: makeRecord("line", { retentionDays: 30 }),
  })(request())
  pass("non_180_day_retention_blocks", () => {
    assert.equal(wrongRetention.failureCode, "retention_policy_mismatch")
  })

  const invalidCursor = await makeBff({
    record: makeRecord("line", { cursorVersion: -1 }),
  })(request())
  pass("invalid_cursor_blocks", () => {
    assert.equal(invalidCursor.failureCode, "cursor_invalid")
  })

  const missing = await makeBff({ repositoryResult: { status: "not_found" } })(request())
  const unavailable = await makeBff({
    repositoryResult: { status: "unavailable", reasonCode: "repository_unavailable" },
  })(request())
  pass("missing_and_unavailable_repository_coalesce", () => {
    assert.equal(missing.failureCode, "connection_unavailable")
    assert.equal(unavailable.failureCode, "connection_unavailable")
    assert.equal(missing.audit.decision, "unavailable")
    assert.equal(unavailable.audit.decision, "unavailable")
  })

  const disabledRepository = createOwnerSourceContinuityBff({
    resolveUser: async () => ({
      id: OWNER_ID,
      email: "owner@example.invalid",
      role: "OWNER" as const,
    }),
    repository: ownerSourceContinuityDisabledRepository,
    adapters: adapters(),
    now: () => NOW,
  })
  const disabledRepositoryResult = await disabledRepository(request())
  pass("product_default_repository_is_explicitly_unavailable", () => {
    assert.equal(disabledRepositoryResult.failureCode, "connection_unavailable")
  })

  const disabledAdapterResult = await makeBff({
    adapterOverrides: { line: ownerSourceContinuityDisabledAdapter },
  })(request())
  pass("disabled_adapter_blocks_without_execution", () => {
    assert.equal(disabledAdapterResult.failureCode, "adapter_unavailable")
  })

  const thrown = await makeBff({
    adapterOverrides: {
      line: {
        mode: "deterministic_fixture",
        async preview() {
          throw new Error("raw provider failure with secret material")
        },
      },
    },
  })(request())
  pass("adapter_exception_maps_to_typed_safe_failure", () => {
    assert.equal(thrown.status, "fixture_failure_safe")
    assert.equal(thrown.failureCode, "adapter_failure")
    assert.equal(JSON.stringify(thrown).includes("raw provider failure"), false)
  })

  const typedFailure = await makeBff({
    adapterOverrides: {
      line: unsafeAdapter({ status: "failure", code: "fixture_timeout" }),
    },
  })(request())
  pass("typed_adapter_failure_is_safe", () => {
    assert.equal(typedFailure.status, "fixture_failure_safe")
    assert.equal(typedFailure.failureCode, "adapter_failure")
  })

  const adapterMutations: Array<{
    id: string
    result: unknown
    expectedFailure: string
  }> = [
    {
      id: "adapter_provider_mismatch",
      result: { ...validAdapterResult(), provider: "gmail" },
      expectedFailure: "adapter_contract_invalid",
    },
    {
      id: "adapter_stale_cursor",
      result: { ...validAdapterResult(), cursorVersionBefore: 3 },
      expectedFailure: "stale_cursor",
    },
    {
      id: "adapter_invalid_cursor_advance",
      result: { ...validAdapterResult(), cursorVersionAfter: 9 },
      expectedFailure: "adapter_contract_invalid",
    },
    {
      id: "adapter_replay",
      result: { ...validAdapterResult(), replayState: "replayed" },
      expectedFailure: "replay_rejected",
    },
    {
      id: "adapter_raw_payload",
      result: { ...validAdapterResult(), rawProviderPayloadIncluded: true },
      expectedFailure: "adapter_contract_invalid",
    },
    {
      id: "adapter_native_provider_id",
      result: { ...validAdapterResult(), nativeProviderIdIncluded: true },
      expectedFailure: "adapter_contract_invalid",
    },
    {
      id: "adapter_secret_material",
      result: { ...validAdapterResult(), secretMaterialIncluded: true },
      expectedFailure: "adapter_contract_invalid",
    },
    {
      id: "adapter_wrong_event_kind",
      result: {
        ...validAdapterResult(),
        items: [{ ...validAdapterResult().items[0], eventKind: "file_revision_created" }],
      },
      expectedFailure: "adapter_contract_invalid",
    },
    {
      id: "adapter_wrong_source_kind",
      result: {
        ...validAdapterResult(),
        items: [{ ...validAdapterResult().items[0], sourceKind: "gmail_message_metadata" }],
      },
      expectedFailure: "adapter_contract_invalid",
    },
    {
      id: "adapter_invalid_observed_at",
      result: {
        ...validAdapterResult(),
        items: [{ ...validAdapterResult().items[0], observedAtIso: "not-a-date" }],
      },
      expectedFailure: "adapter_contract_invalid",
    },
    {
      id: "adapter_duplicate_item_refs",
      result: {
        ...validAdapterResult(),
        items: [validAdapterResult().items[0], validAdapterResult().items[0]],
      },
      expectedFailure: "adapter_contract_invalid",
    },
    {
      id: "adapter_over_limit",
      result: {
        ...validAdapterResult(),
        items: Array.from({ length: 21 }, (_, index) => ({
          ...validAdapterResult().items[0],
          itemRefToken: `line_item_${String(index).padStart(3, "0")}`,
        })),
      },
      expectedFailure: "adapter_contract_invalid",
    },
  ]

  for (const mutation of adapterMutations) {
    const response = await makeBff({
      adapterOverrides: { line: unsafeAdapter(mutation.result) },
    })(request())
    pass(`${mutation.id}_fails_closed`, () => {
      assert.equal(response.status, "blocked")
      assert.equal(response.failureCode, mutation.expectedFailure)
      assert.equal(response.continuity, null)
    })
  }

  pass("success_output_and_audit_have_no_body_identity_secret_native_id_or_raw_cursor", () => {
    const serialized = JSON.stringify(outputs)
    assert.equal(serialized.includes(OWNER_ID), false)
    assert.equal(serialized.includes("owner@example.invalid"), false)
    assert.equal(serialized.includes("scope_001"), false)
    assert.equal(outputs.every((output) => output.audit.sourceBodyStored === false), true)
    assert.equal(outputs.every((output) => output.audit.rawProviderPayloadStored === false), true)
    assert.equal(outputs.every((output) => output.audit.nativeProviderIdStored === false), true)
    assert.equal(outputs.every((output) => output.audit.providerSecretStored === false), true)
    assert.equal(outputs.every((output) => output.audit.rawCursorStored === false), true)
  })

  const runtime = outputs[0].runtime
  pass("runtime_and_nanda_claim_no_db_provider_network_public_or_external_runtime", () => {
    assert.equal(runtime.formalDatabaseReadEnabled, false)
    assert.equal(runtime.databaseWriteEnabled, false)
    assert.equal(runtime.realProviderExecutionEnabled, false)
    assert.equal(runtime.networkCallEnabled, false)
    assert.equal(runtime.providerSecretReadEnabled, false)
    assert.equal(runtime.publicOutputEnabled, false)
    assert.equal(runtime.externalAgentDatabaseAccess, false)
    assert.equal(runtime.externalRegisterable, false)
    assert.equal(outputs[0].nanda.registryStatus, "not_registered")
    assert.equal(outputs[0].nanda.externalRegisterable, false)
  })

  const serviceSource = readFileSync(
    resolve("src/lib/services/owner-source-continuity-bff.service.ts"),
    "utf8",
  )
  pass("service_has_no_direct_prisma_db_provider_sdk_or_environment_import", () => {
    assert.doesNotMatch(serviceSource, /from ["']@prisma\/client["']/)
    assert.doesNotMatch(serviceSource, /from ["']@\/lib\/db["']/)
    assert.doesNotMatch(serviceSource, /process\.env/)
    assert.doesNotMatch(serviceSource, /googleapis|@line\/bot-sdk|gmail\/v1/i)
  })

  const proof = {
    taskId: "OWNEROS-009",
    status: "PASS_PROTECTED_LINE_DRIVE_GMAIL_CONTINUITY_FIXTURE",
    checkedAt: NOW.toISOString(),
    caseCount: cases.length,
    cases,
    providers: ["line", "google_drive", "gmail"],
    runtime,
    nanda: outputs[0].nanda,
    gateClaims: {
      gateA7Achieved: false,
      gateC2Achieved: false,
      gateAAchieved: false,
      gmailSendAttempted: false,
    },
  }

  const outputIndex = process.argv.indexOf("--out")
  const outputPath = outputIndex >= 0 ? process.argv[outputIndex + 1] : undefined
  if (outputPath) writeFileSync(resolve(outputPath), `${JSON.stringify(proof, null, 2)}\n`)
  process.stdout.write(`${JSON.stringify(proof, null, 2)}\n`)
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`)
  process.exitCode = 1
})
