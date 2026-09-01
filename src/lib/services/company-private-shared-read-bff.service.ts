import "server-only"

import { createHash } from "node:crypto"

import {
  COMPANY_PRIVATE_SHARED_READ_TASK_ID,
  COMPANY_RECORD_LANES,
  COMPANY_RECORD_TYPES,
  type CompanyPrivateSharedReadDependencies,
  type CompanyPrivateSharedReadRawRecord,
  type CompanyPrivateSharedReadRecordDto,
  type CompanyPrivateSharedReadRepository,
  type CompanyPrivateSharedReadRequest,
  type CompanyPrivateSharedReadResult,
  type CompanyPrivateSharedReadResultState,
  type CompanyReadVisibility,
} from "@/lib/contracts/company-private-shared-read-bff.contract"
import { resolveOwnerOsVisibilityCapability } from "@/lib/contracts/owneros-visibility-capability.contract"
import { resolveTeamWorkspaceCapabilities } from "@/lib/contracts/team-workspace-capability.contract"
import { requireUser } from "@/lib/services/auth.service"

const NON_EMPTY = /\S/
const MAX_RECORDS = 50
const MAX_TITLE_LENGTH = 240
const MAX_SUMMARY_LENGTH = 2_000
const MAX_STATUS_LENGTH = 80
const ALLOWED_VISIBILITIES = new Set<CompanyReadVisibility>([
  "PERSONAL_PRIVATE",
  "COMPANY_INTERNAL",
  "C_LEVEL",
])

export class CompanyPrivateSharedReadUnauthorizedError extends Error {
  constructor() {
    super("Company identity required")
    this.name = "CompanyPrivateSharedReadUnauthorizedError"
  }
}

function opaqueRef(namespace: string, value: string): string {
  return `${namespace}_${createHash("sha256").update(value).digest("hex").slice(0, 24)}`
}

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && NON_EMPTY.test(value)
}

function normalizedRequest(request: CompanyPrivateSharedReadRequest):
  | {
      valid: true
      recordId: string | null
      visibility: CompanyReadVisibility | null
      limit: number
    }
  | { valid: false } {
  const recordId = request.recordId == null ? null : request.recordId.trim()
  if (request.recordId != null && !nonEmpty(recordId)) return { valid: false }

  const visibility = request.visibility ?? null
  if (visibility !== null && !ALLOWED_VISIBILITIES.has(visibility)) {
    return { valid: false }
  }

  const limit = request.limit ?? 20
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_RECORDS) {
    return { valid: false }
  }

  return { valid: true, recordId, visibility, limit }
}

function validDate(value: string): boolean {
  return nonEmpty(value) && Number.isFinite(Date.parse(value))
}

function laneMatchesVisibility(record: CompanyPrivateSharedReadRawRecord): boolean {
  if (record.resource.visibility === "PERSONAL_PRIVATE") {
    return record.record.lane === "PRIVATE_THINKING"
  }

  return (
    record.record.lane === "FORMAL_KNOWLEDGE" ||
    record.record.lane === "POLICY" ||
    record.record.lane === "CONTRACT"
  )
}

function structurallyValid(
  record: CompanyPrivateSharedReadRawRecord,
  now: Date,
): boolean {
  const { resource, record: value } = record
  const visibility = resource.visibility

  if (
    resource.resourceType !== "company_record" ||
    value.id !== resource.resourceId ||
    !COMPANY_RECORD_TYPES.includes(value.type) ||
    !COMPANY_RECORD_LANES.includes(value.lane) ||
    !nonEmpty(value.title) ||
    value.title.length > MAX_TITLE_LENGTH ||
    typeof value.summary !== "string" ||
    value.summary.length > MAX_SUMMARY_LENGTH ||
    !nonEmpty(value.status) ||
    value.status.length > MAX_STATUS_LENGTH ||
    !Number.isInteger(value.sourceCount) ||
    value.sourceCount < 0 ||
    !validDate(value.activeUntilIso) ||
    Date.parse(value.activeUntilIso) <= now.getTime() ||
    value.archivedAtIso !== null ||
    !validDate(value.updatedAtIso) ||
    !ALLOWED_VISIBILITIES.has(visibility as CompanyReadVisibility) ||
    !laneMatchesVisibility(record)
  ) {
    return false
  }

  if (visibility === "PERSONAL_PRIVATE") {
    return resource.companyPublicationState === "NOT_APPLICABLE"
  }

  return resource.companyPublicationState === "APPROVED"
}

function mapAuthorizedRecord(
  record: CompanyPrivateSharedReadRawRecord,
): CompanyPrivateSharedReadRecordDto {
  return {
    id: record.record.id,
    type: record.record.type,
    lane: record.record.lane,
    title: record.record.title,
    summary: record.record.summary,
    status: record.record.status,
    visibility: record.resource.visibility as CompanyReadVisibility,
    sourceCount: record.record.sourceCount,
    updatedAtIso: record.record.updatedAtIso,
    humanAuthorized: true,
    publicationApprovedWhenShared: true,
    restrictedBodyExposed: false,
    ownerNotesExposed: false,
  }
}

function hasEligibleCompanyMembership(
  record: CompanyPrivateSharedReadRawRecord,
): boolean {
  if (record.resource.visibility === "PERSONAL_PRIVATE") return true

  const context = record.companyWorkspaceContext
  if (!context) return false

  const decision = resolveTeamWorkspaceCapabilities(context)
  return decision.allowed && decision.role !== "GUEST"
}

function resolveDataMode(
  dependencies: CompanyPrivateSharedReadDependencies,
): CompanyPrivateSharedReadResult["dataMode"] | null {
  if (
    dependencies.executionMode === "protected_runtime_disabled" &&
    dependencies.repository.mode === "disabled"
  ) {
    return "no_formal_persistence"
  }

  if (
    dependencies.executionMode === "disposable_fixture" &&
    dependencies.repository.mode === "disposable_fixture"
  ) {
    return "disposable_fixture"
  }

  if (
    dependencies.executionMode === "formal_database" &&
    dependencies.repository.mode === "formal_database"
  ) {
    return "formal_database"
  }

  return null
}

function resultCode(state: CompanyPrivateSharedReadResultState): CompanyPrivateSharedReadResult["code"] {
  if (state === "ready") return "allowed"
  if (state === "empty") return "authorized_empty"
  if (state === "not_found_or_forbidden") return "not_found_or_forbidden"
  if (state === "invalid_request") return "invalid_request"
  if (state === "unavailable") return "setup_required"
  return "temporary_unavailable"
}

function makeResult(input: {
  state: CompanyPrivateSharedReadResultState
  dataMode: CompanyPrivateSharedReadResult["dataMode"]
  profileId: string
  requestKey: string
  records?: readonly CompanyPrivateSharedReadRecordDto[]
  configuredDatabaseReadAttempted?: boolean
  configuredDatabaseReadSucceeded?: boolean
  now: Date
}): CompanyPrivateSharedReadResult {
  const records = input.records ?? []
  const configuredDatabaseReadAttempted =
    input.configuredDatabaseReadAttempted ?? false
  const configuredDatabaseReadSucceeded =
    input.configuredDatabaseReadSucceeded ?? false
  return {
    taskId: COMPANY_PRIVATE_SHARED_READ_TASK_ID,
    state: input.state,
    code: resultCode(input.state),
    dataMode: input.dataMode,
    authenticated: true,
    authorizationCheckedServerSide: true,
    records,
    mockFallbackUsed: false,
    configuredDatabaseRead: configuredDatabaseReadSucceeded,
    configuredDatabaseReadAttempted,
    configuredDatabaseReadSucceeded,
    configuredDatabaseWrite: false,
    providerCall: false,
    publicOutput: false,
    externalAgentDatabaseAccess: false,
    externalRegisterable: false,
    audit: {
      eventType: "COMPANY_PRIVATE_SHARED_READ",
      recordedAt: input.now.toISOString(),
      identityRef: opaqueRef("identity", input.profileId),
      requestRef: opaqueRef("request", `${input.profileId}:${input.requestKey}:${input.now.toISOString()}`),
      state: input.state,
      authorizedRecordCount: records.length,
      rawIdentityStored: false,
      titleOrSummaryStored: false,
      restrictedBodyStored: false,
      ownerNotesStored: false,
      providerSecretStored: false,
      publicOutput: false,
      externalRegisterable: false,
    },
  }
}

export function createDisabledCompanyPrivateSharedReadRepository(): CompanyPrivateSharedReadRepository {
  return {
    mode: "disabled",
    load: async () => ({
      state: "unavailable",
      personalWorkspaceId: null,
      records: [],
    }),
  }
}

export function createCompanyPrivateSharedReadBff(
  dependencies: CompanyPrivateSharedReadDependencies,
) {
  return async (
    request: CompanyPrivateSharedReadRequest = {},
  ): Promise<CompanyPrivateSharedReadResult> => {
    const user = await dependencies.resolveUser().catch(() => {
      throw new CompanyPrivateSharedReadUnauthorizedError()
    })

    if (!user || !nonEmpty(user.id)) {
      throw new CompanyPrivateSharedReadUnauthorizedError()
    }

    const now = dependencies.now()
    const normalized = normalizedRequest(request)
    const resolvedDataMode = resolveDataMode(dependencies)
    const dataMode = resolvedDataMode ?? "no_formal_persistence"

    if (resolvedDataMode === null) {
      return makeResult({
        state: "failure_safe",
        dataMode,
        profileId: user.id,
        requestKey: "repository_mode_mismatch",
        now,
      })
    }

    if (!normalized.valid) {
      return makeResult({
        state: "invalid_request",
        dataMode,
        profileId: user.id,
        requestKey: "invalid",
        now,
      })
    }

    const requestKey = `${normalized.recordId ?? "list"}:${normalized.visibility ?? "all"}:${normalized.limit}`

    let loaded
    const configuredDatabaseReadAttempted = dataMode === "formal_database"
    try {
      loaded = await dependencies.repository.load({
        profileId: user.id,
        requestedRecordId: normalized.recordId,
      })
    } catch {
      return makeResult({
        state: "failure_safe",
        dataMode,
        profileId: user.id,
        requestKey,
        configuredDatabaseReadAttempted,
        now,
      })
    }

    if (loaded.state === "unavailable") {
      return makeResult({
        state: "unavailable",
        dataMode,
        profileId: user.id,
        requestKey,
        configuredDatabaseReadAttempted,
        now,
      })
    }

    if (!nonEmpty(loaded.personalWorkspaceId)) {
      return makeResult({
        state: "failure_safe",
        dataMode,
        profileId: user.id,
        requestKey,
        configuredDatabaseReadAttempted,
        now,
      })
    }

    const authorized = loaded.records
      .filter((candidate) =>
        normalized.recordId === null
          ? true
          : candidate.resource.resourceId === normalized.recordId,
      )
      .filter((candidate) => structurallyValid(candidate, now))
      .filter(hasEligibleCompanyMembership)
      .filter((candidate) => {
        if (
          normalized.visibility !== null &&
          candidate.resource.visibility !== normalized.visibility
        ) {
          return false
        }

        return resolveOwnerOsVisibilityCapability({
          identity: {
            profileId: user.id,
            personalWorkspaceId: loaded.personalWorkspaceId,
          },
          operation: "READ",
          resource: candidate.resource,
          teamProjectContext: null,
          companyWorkspaceContext: candidate.companyWorkspaceContext,
          cLevelClearance: candidate.cLevelClearance,
        }).allowed
      })
      .sort((left, right) =>
        right.record.updatedAtIso.localeCompare(left.record.updatedAtIso),
      )
      .slice(0, normalized.limit)
      .map(mapAuthorizedRecord)

    const state: CompanyPrivateSharedReadResultState =
      authorized.length > 0
        ? "ready"
        : normalized.recordId !== null
          ? "not_found_or_forbidden"
          : "empty"

    return makeResult({
      state,
      dataMode,
      profileId: user.id,
      requestKey,
      records: authorized,
      configuredDatabaseReadAttempted,
      configuredDatabaseReadSucceeded:
        configuredDatabaseReadAttempted && loaded.state === "ready",
      now,
    })
  }
}

export async function getCompanyPrivateSharedReadBff(
  request: CompanyPrivateSharedReadRequest = {},
): Promise<CompanyPrivateSharedReadResult> {
  return createCompanyPrivateSharedReadBff({
    executionMode: "protected_runtime_disabled",
    resolveUser: requireUser,
    repository: createDisabledCompanyPrivateSharedReadRepository(),
    now: () => new Date(),
  })(request)
}
