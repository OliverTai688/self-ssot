import "server-only"

import { createHash } from "node:crypto"

import {
  RESEARCH_OWNER_READ_ISSUES_PROTECTED_BFF_TASK_ID,
  type ResearchOwnerReadIssuesProtectedDependencies,
  type ResearchOwnerReadIssuesProtectedRepository,
  type ResearchOwnerReadIssuesProtectedRequest,
  type ResearchOwnerReadIssuesProtectedResult,
  type ResearchOwnerReadIssuesProtectedState,
} from "@/lib/contracts/research-owner-read-issues-protected-bff.contract"
import { requireUser } from "@/lib/services/auth.service"
import type { ResearchOwnerReadIssueReadDto } from "@/lib/services/research-owner-read-issues-adapter.service"

const MAX_RECORDS = 50
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const NON_EMPTY = /\S/
const LIST_KEYS = new Set(["operation", "limit"])
const DETAIL_KEYS = new Set(["operation", "issueId"])

type NormalizedRequest =
  | { valid: true; operation: "list"; limit: number; issueId: null }
  | { valid: true; operation: "detail"; limit: 1; issueId: string }
  | { valid: false; operation: "list" | "detail" }

export class ResearchOwnerReadIssuesProtectedUnauthorizedError extends Error {
  constructor() {
    super("Research identity required")
    this.name = "ResearchOwnerReadIssuesProtectedUnauthorizedError"
  }
}

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && NON_EMPTY.test(value)
}

function opaqueRef(namespace: string, value: string): string {
  return `${namespace}_${createHash("sha256").update(value).digest("hex").slice(0, 24)}`
}

function hasOnlyKeys(record: Record<string, unknown>, allowed: ReadonlySet<string>): boolean {
  return Object.keys(record).every((key) => allowed.has(key))
}

function normalizeRequest(request: unknown): NormalizedRequest {
  if (!request || typeof request !== "object" || Array.isArray(request)) {
    return { valid: false, operation: "list" }
  }

  const record = request as Record<string, unknown>
  const operation = record.operation ?? "list"

  if (operation === "list") {
    if (!hasOnlyKeys(record, LIST_KEYS)) return { valid: false, operation: "list" }
    const limit = record.limit ?? 20
    if (!Number.isInteger(limit) || Number(limit) < 1 || Number(limit) > MAX_RECORDS) {
      return { valid: false, operation: "list" }
    }
    return { valid: true, operation: "list", limit: Number(limit), issueId: null }
  }

  if (operation === "detail") {
    if (!hasOnlyKeys(record, DETAIL_KEYS)) return { valid: false, operation: "detail" }
    if (!nonEmpty(record.issueId)) return { valid: false, operation: "detail" }
    const issueId = record.issueId.trim()
    if (!UUID_PATTERN.test(issueId)) return { valid: false, operation: "detail" }
    return { valid: true, operation: "detail", limit: 1, issueId }
  }

  return { valid: false, operation: "list" }
}

function resolveDataMode(
  dependencies: ResearchOwnerReadIssuesProtectedDependencies,
): ResearchOwnerReadIssuesProtectedResult["dataMode"] | null {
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

function resultCode(
  state: ResearchOwnerReadIssuesProtectedState,
): ResearchOwnerReadIssuesProtectedResult["code"] {
  if (state === "ready") return "allowed"
  if (state === "empty") return "authorized_empty"
  if (state === "not_found_or_forbidden") return "not_found_or_forbidden"
  if (state === "invalid_request") return "invalid_request"
  if (state === "unavailable") return "setup_required"
  return "temporary_unavailable"
}

function validStringArray(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) &&
    value.length <= 100 &&
    value.every((item) => nonEmpty(item) && item.length <= 240)
  )
}

function validOptionalText(value: unknown, maxLength: number): value is string | null {
  return value === null || (typeof value === "string" && value.length <= maxLength)
}

function validCount(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) >= 0
}

function validIso(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value))
}

function sanitizeIssue(value: unknown): ResearchOwnerReadIssueReadDto | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Partial<ResearchOwnerReadIssueReadDto>
  if (
    !nonEmpty(row.id) ||
    !UUID_PATTERN.test(row.id) ||
    !nonEmpty(row.title) ||
    row.title.length > 240 ||
    !validOptionalText(row.description, 10_000) ||
    !nonEmpty(row.status) ||
    row.status.length > 80 ||
    !validStringArray(row.keywords) ||
    !validStringArray(row.disciplines) ||
    !validStringArray(row.regions) ||
    !validOptionalText(row.methodType, 240) ||
    !validOptionalText(row.mainResearchQuestion, 10_000) ||
    !validOptionalText(row.workLinkage, 1_000) ||
    !row.counts ||
    !validCount(row.counts.sources) ||
    !validCount(row.counts.concepts) ||
    !validCount(row.counts.writingProjects) ||
    !validIso(row.createdAt) ||
    !validIso(row.updatedAt)
  ) {
    return null
  }

  return {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status,
    keywords: [...row.keywords],
    disciplines: [...row.disciplines],
    regions: [...row.regions],
    methodType: row.methodType,
    mainResearchQuestion: row.mainResearchQuestion,
    workLinkage: row.workLinkage,
    counts: {
      sources: row.counts.sources,
      concepts: row.counts.concepts,
      writingProjects: row.counts.writingProjects,
    },
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
    auditRef: `research-owner-read:issues:${row.id}`,
  }
}

function makeResult(input: {
  state: ResearchOwnerReadIssuesProtectedState
  dataMode: ResearchOwnerReadIssuesProtectedResult["dataMode"]
  operation: "list" | "detail"
  profileId: string
  requestKey: string
  records?: readonly ResearchOwnerReadIssueReadDto[]
  repositoryReadAttempted?: boolean
  repositoryReadSucceeded?: boolean
  configuredDatabaseReadAttempted?: boolean
  configuredDatabaseReadSucceeded?: boolean
  now: Date
}): ResearchOwnerReadIssuesProtectedResult {
  const records = input.records ?? []
  return {
    taskId: RESEARCH_OWNER_READ_ISSUES_PROTECTED_BFF_TASK_ID,
    state: input.state,
    code: resultCode(input.state),
    dataMode: input.dataMode,
    operation: input.operation,
    authenticated: true,
    authorizationCheckedServerSide: true,
    ownerIdentitySource: "requireUser().profileId",
    records,
    mockFallbackUsed: false,
    repositoryReadAttempted: input.repositoryReadAttempted ?? false,
    repositoryReadSucceeded: input.repositoryReadSucceeded ?? false,
    configuredDatabaseReadAttempted: input.configuredDatabaseReadAttempted ?? false,
    configuredDatabaseReadSucceeded: input.configuredDatabaseReadSucceeded ?? false,
    configuredDatabaseWrite: false,
    routeHandlerEnabled: false,
    serverActionEnabled: false,
    publicOutput: false,
    externalAgentDatabaseAccess: false,
    externalRegisterable: false,
    audit: {
      eventType: "RESEARCH_OWNER_READ_ISSUES_PROTECTED",
      recordedAt: input.now.toISOString(),
      identityRef: opaqueRef("identity", input.profileId),
      requestRef: opaqueRef(
        "request",
        `${input.profileId}:${input.requestKey}:${input.now.toISOString()}`,
      ),
      state: input.state,
      authorizedRecordCount: records.length,
      rawIdentityStored: false,
      requestedIssueIdStored: false,
      issueContentStored: false,
      sourceBodyStored: false,
      providerSecretStored: false,
      publicOutput: false,
      externalRegisterable: false,
    },
  }
}

export function createDisabledResearchOwnerReadIssuesProtectedRepository(): ResearchOwnerReadIssuesProtectedRepository {
  return {
    mode: "disabled",
    async listForAuthorizedOwner() {
      throw new Error("research_owner_read_repository_disabled")
    },
    async findForAuthorizedOwner() {
      throw new Error("research_owner_read_repository_disabled")
    },
  }
}

export function createResearchOwnerReadIssuesProtectedBff(
  dependencies: ResearchOwnerReadIssuesProtectedDependencies,
) {
  return async function getResearchOwnerReadIssues(
    request: ResearchOwnerReadIssuesProtectedRequest = {},
  ): Promise<ResearchOwnerReadIssuesProtectedResult> {
    const user = await dependencies.resolveUser().catch(() => {
      throw new ResearchOwnerReadIssuesProtectedUnauthorizedError()
    })
    if (!user || !nonEmpty(user.id) || !UUID_PATTERN.test(user.id)) {
      throw new ResearchOwnerReadIssuesProtectedUnauthorizedError()
    }

    const now = dependencies.now()
    const normalized = normalizeRequest(request)
    const resolvedDataMode = resolveDataMode(dependencies)
    const dataMode = resolvedDataMode ?? "no_formal_persistence"

    if (resolvedDataMode === null) {
      return makeResult({
        state: "failure_safe",
        dataMode,
        operation: normalized.operation,
        profileId: user.id,
        requestKey: "repository_mode_mismatch",
        now,
      })
    }

    if (!normalized.valid) {
      return makeResult({
        state: "invalid_request",
        dataMode,
        operation: normalized.operation,
        profileId: user.id,
        requestKey: "invalid",
        now,
      })
    }

    const requestKey =
      normalized.operation === "list"
        ? `list:${normalized.limit}`
        : `detail:${opaqueRef("issue", normalized.issueId)}`

    if (dataMode === "no_formal_persistence") {
      return makeResult({
        state: "unavailable",
        dataMode,
        operation: normalized.operation,
        profileId: user.id,
        requestKey,
        now,
      })
    }

    const configuredDatabaseReadAttempted = dataMode === "formal_database"
    const identity = {
      profileId: user.id,
      source: "requireUser().profileId" as const,
    }

    try {
      const loaded =
        normalized.operation === "list"
          ? await dependencies.repository.listForAuthorizedOwner({
              identity,
              limit: normalized.limit,
            })
          : await dependencies.repository.findForAuthorizedOwner({
              identity,
              threadId: normalized.issueId,
            })

      const repositoryShapeInvalid =
        normalized.operation === "list"
          ? !Array.isArray(loaded)
          : loaded !== null &&
            (typeof loaded !== "object" || Array.isArray(loaded))
      if (repositoryShapeInvalid) {
        return makeResult({
          state: "failure_safe",
          dataMode,
          operation: normalized.operation,
          profileId: user.id,
          requestKey,
          repositoryReadAttempted: true,
          repositoryReadSucceeded: true,
          configuredDatabaseReadAttempted,
          configuredDatabaseReadSucceeded: configuredDatabaseReadAttempted,
          now,
        })
      }

      const candidates = Array.isArray(loaded) ? loaded : loaded ? [loaded] : []
      if (candidates.length > normalized.limit) {
        return makeResult({
          state: "failure_safe",
          dataMode,
          operation: normalized.operation,
          profileId: user.id,
          requestKey,
          repositoryReadAttempted: true,
          repositoryReadSucceeded: true,
          configuredDatabaseReadAttempted,
          configuredDatabaseReadSucceeded: configuredDatabaseReadAttempted,
          now,
        })
      }

      const records = candidates.map(sanitizeIssue)
      if (records.some((record) => record === null)) {
        return makeResult({
          state: "failure_safe",
          dataMode,
          operation: normalized.operation,
          profileId: user.id,
          requestKey,
          repositoryReadAttempted: true,
          repositoryReadSucceeded: true,
          configuredDatabaseReadAttempted,
          configuredDatabaseReadSucceeded: configuredDatabaseReadAttempted,
          now,
        })
      }

      const safeRecords = records as ResearchOwnerReadIssueReadDto[]
      if (new Set(safeRecords.map((record) => record.id)).size !== safeRecords.length) {
        return makeResult({
          state: "failure_safe",
          dataMode,
          operation: normalized.operation,
          profileId: user.id,
          requestKey,
          repositoryReadAttempted: true,
          repositoryReadSucceeded: true,
          configuredDatabaseReadAttempted,
          configuredDatabaseReadSucceeded: configuredDatabaseReadAttempted,
          now,
        })
      }

      if (
        normalized.operation === "detail" &&
        safeRecords.length === 1 &&
        safeRecords[0].id !== normalized.issueId
      ) {
        return makeResult({
          state: "failure_safe",
          dataMode,
          operation: normalized.operation,
          profileId: user.id,
          requestKey,
          repositoryReadAttempted: true,
          repositoryReadSucceeded: true,
          configuredDatabaseReadAttempted,
          configuredDatabaseReadSucceeded: configuredDatabaseReadAttempted,
          now,
        })
      }

      const state: ResearchOwnerReadIssuesProtectedState =
        safeRecords.length > 0
          ? "ready"
          : normalized.operation === "detail"
            ? "not_found_or_forbidden"
            : "empty"

      return makeResult({
        state,
        dataMode,
        operation: normalized.operation,
        profileId: user.id,
        requestKey,
        records: safeRecords,
        repositoryReadAttempted: true,
        repositoryReadSucceeded: true,
        configuredDatabaseReadAttempted,
        configuredDatabaseReadSucceeded: configuredDatabaseReadAttempted,
        now,
      })
    } catch {
      return makeResult({
        state: "failure_safe",
        dataMode,
        operation: normalized.operation,
        profileId: user.id,
        requestKey,
        repositoryReadAttempted: true,
        configuredDatabaseReadAttempted,
        now,
      })
    }
  }
}

const protectedResearchOwnerReadIssues = createResearchOwnerReadIssuesProtectedBff({
  executionMode: "protected_runtime_disabled",
  resolveUser: requireUser,
  repository: createDisabledResearchOwnerReadIssuesProtectedRepository(),
  now: () => new Date(),
})

export async function getResearchOwnerReadIssuesProtected(
  request: ResearchOwnerReadIssuesProtectedRequest = {},
): Promise<ResearchOwnerReadIssuesProtectedResult> {
  return protectedResearchOwnerReadIssues(request)
}
