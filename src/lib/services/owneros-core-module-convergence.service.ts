import "server-only"

import { createHash } from "node:crypto"

import {
  OWNEROS_CORE_MODULE_CONVERGENCE_TASK_ID,
  type OwnerOsCompanyOwnerPathLoadResult,
  type OwnerOsCompanyOwnerPathLoader,
  type OwnerOsCoreModuleConvergenceDependencies,
  type OwnerOsCoreModuleConvergenceRequest,
  type OwnerOsCoreModuleConvergenceResult,
  type OwnerOsCoreModuleResult,
  type OwnerOsResearchOwnerPathLoadResult,
  type OwnerOsResearchOwnerPathLoader,
  type OwnerOsWorkOwnerPathLoader,
} from "@/lib/contracts/owneros-core-module-convergence.contract"
import {
  resolveOwnerOsVisibilityCapability,
} from "@/lib/contracts/owneros-visibility-capability.contract"
import { requireUser } from "@/lib/services/auth.service"
import { mapAuthorizedResearchIssueRowsToDtos } from "@/lib/services/research-owner-read-issues-adapter.service"
import { getWorkspaceProjectIndexForProfile } from "@/lib/services/team-workspace.service"
import type { WorkspaceProjectIndexDto } from "@/types/workspace-project-index"

const NON_EMPTY = /\S/

export class OwnerOsCoreModuleConvergenceUnauthorizedError extends Error {
  constructor() {
    super("Owner identity required")
    this.name = "OwnerOsCoreModuleConvergenceUnauthorizedError"
  }
}

function opaqueRef(namespace: string, value: string): string {
  return `${namespace}_${createHash("sha256").update(value).digest("hex").slice(0, 24)}`
}

function normalizeRequestedWorkspaceId(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null
  const normalized = value.trim()
  return normalized.length > 0 ? normalized : null
}

function moduleResult(input: {
  module: OwnerOsCoreModuleResult["module"]
  state: OwnerOsCoreModuleResult["state"]
  source: OwnerOsCoreModuleResult["source"]
  dataMode: OwnerOsCoreModuleResult["dataMode"]
  itemCount?: number
  workspaceCount?: number
  opaqueRecordRefs?: readonly string[]
}): OwnerOsCoreModuleResult {
  const code: OwnerOsCoreModuleResult["code"] =
    input.state === "ready"
      ? "allowed"
      : input.state === "empty"
        ? "authorized_empty"
        : input.state === "not_found_or_forbidden"
          ? "not_found_or_forbidden"
          : input.state === "unavailable"
            ? "setup_required"
            : "temporary_unavailable"

  return {
    module: input.module,
    state: input.state,
    code,
    source: input.source,
    dataMode: input.dataMode,
    itemCount: input.itemCount ?? 0,
    workspaceCount: input.workspaceCount ?? 0,
    opaqueRecordRefs: input.opaqueRecordRefs ?? [],
    authorizationCheckedServerSide: true,
    mapperBoundaryApplied: true,
    sourceBodyExposed: false,
    rawOwnerIdExposed: false,
    mockFallbackUsed: false,
    auditRequired: true,
  }
}

function workDataMode(
  executionMode: OwnerOsCoreModuleConvergenceDependencies["executionMode"],
): OwnerOsCoreModuleResult["dataMode"] {
  return executionMode === "disposable_fixture"
    ? "disposable_fixture"
    : "db_backed_service"
}

function validWorkResult(result: WorkspaceProjectIndexDto): boolean {
  if (result.source === "unavailable") {
    return result.projects.length === 0 && result.workspaces.length === 0
  }

  if (result.state !== "ready" && result.state !== "empty") return true

  if (
    !result.selectedWorkspace ||
    typeof result.selectedWorkspaceId !== "string" ||
    result.selectedWorkspace.id !== result.selectedWorkspaceId ||
    !result.workspaces.some(
      (workspace) => workspace.id === result.selectedWorkspaceId,
    )
  ) {
    return false
  }

  const workspacesValid = result.workspaces.every(
    (workspace) =>
      NON_EMPTY.test(workspace.id) &&
      workspace.capability.decision === "ALLOW" &&
      workspace.capability.authorizedReadCapabilities.includes("workspace.read"),
  )

  const projectsValid = result.projects.every(
    (project) =>
      NON_EMPTY.test(project.project.id) &&
      project.capability.decision === "ALLOW" &&
      project.capability.canRead &&
      project.capability.authorizedReadCapabilities.includes("project.read") &&
      project.workspaceId ===
        result.workspaces.find((workspace) => workspace.id === project.workspaceId)?.id,
  )

  return workspacesValid && projectsValid
}

async function resolveWork(
  dependencies: OwnerOsCoreModuleConvergenceDependencies,
  profileId: string,
  requestedWorkspaceId: string | null,
): Promise<OwnerOsCoreModuleResult> {
  try {
    const loaded = await dependencies.loadWork({ profileId, requestedWorkspaceId })
    const dataMode = workDataMode(dependencies.executionMode)

    if (!validWorkResult(loaded)) {
      return moduleResult({
        module: "work",
        state: "not_found_or_forbidden",
        source: "existing_work_service",
        dataMode,
      })
    }

    if (loaded.state === "not_found_or_forbidden") {
      return moduleResult({
        module: "work",
        state: "not_found_or_forbidden",
        source: "existing_work_service",
        dataMode,
      })
    }

    if (loaded.state === "unavailable" || loaded.source === "unavailable") {
      return moduleResult({
        module: "work",
        state: "unavailable",
        source: "existing_work_service",
        dataMode,
      })
    }

    const state = loaded.projects.length > 0 ? "ready" : "empty"
    return moduleResult({
      module: "work",
      state,
      source: "existing_work_service",
      dataMode,
      itemCount: loaded.projects.length,
      workspaceCount: loaded.workspaces.length,
      opaqueRecordRefs: loaded.projects.map((entry) =>
        opaqueRef("work", entry.project.id),
      ),
    })
  } catch {
    return moduleResult({
      module: "work",
      state: "failure_safe",
      source: "existing_work_service",
      dataMode: workDataMode(dependencies.executionMode),
    })
  }
}

async function resolveResearch(
  dependencies: OwnerOsCoreModuleConvergenceDependencies,
  profileId: string,
): Promise<OwnerOsCoreModuleResult> {
  try {
    const loaded = await dependencies.loadResearch({ profileId })

    if (loaded.state === "not_found_or_forbidden") {
      return moduleResult({
        module: "research",
        state: "not_found_or_forbidden",
        source: loaded.source,
        dataMode: loaded.dataMode,
      })
    }

    if (loaded.state === "unavailable") {
      return moduleResult({
        module: "research",
        state: "unavailable",
        source: loaded.source,
        dataMode: loaded.dataMode,
      })
    }

    if (
      loaded.records.some(
        (record) =>
          record.ownerProfileId !== profileId ||
          !NON_EMPTY.test(record.row.id),
      )
    ) {
      return moduleResult({
        module: "research",
        state: "not_found_or_forbidden",
        source: loaded.source,
        dataMode: loaded.dataMode,
      })
    }

    const mapped = mapAuthorizedResearchIssueRowsToDtos(
      loaded.records.map((record) => record.row),
    )
    const state = mapped.length > 0 ? "ready" : "empty"

    return moduleResult({
      module: "research",
      state,
      source: loaded.source,
      dataMode: loaded.dataMode,
      itemCount: mapped.length,
      opaqueRecordRefs: mapped.map((record) => opaqueRef("research", record.id)),
    })
  } catch {
    return moduleResult({
      module: "research",
      state: "failure_safe",
      source: "research_selected_field_mapper",
      dataMode:
        dependencies.executionMode === "disposable_fixture"
          ? "disposable_fixture"
          : "model_and_mapper_ready_live_adapter_disabled",
    })
  }
}

async function resolveCompany(
  dependencies: OwnerOsCoreModuleConvergenceDependencies,
  profileId: string,
): Promise<OwnerOsCoreModuleResult> {
  try {
    const loaded = await dependencies.loadCompany({ profileId })

    if (loaded.state === "not_found_or_forbidden") {
      return moduleResult({
        module: "company",
        state: "not_found_or_forbidden",
        source: loaded.source,
        dataMode: loaded.dataMode,
      })
    }

    if (loaded.state === "unavailable") {
      return moduleResult({
        module: "company",
        state: "unavailable",
        source: loaded.source,
        dataMode: loaded.dataMode,
      })
    }

    const personalWorkspaceId = loaded.personalWorkspaceId
    if (
      typeof personalWorkspaceId !== "string" ||
      !NON_EMPTY.test(personalWorkspaceId)
    ) {
      return moduleResult({
        module: "company",
        state: "not_found_or_forbidden",
        source: loaded.source,
        dataMode: loaded.dataMode,
      })
    }

    const decisions = loaded.records.map((record) =>
      resolveOwnerOsVisibilityCapability({
        identity: {
          profileId,
          personalWorkspaceId,
        },
        operation: "READ",
        resource: record.resource,
        teamProjectContext: null,
        companyWorkspaceContext: record.companyWorkspaceContext,
        cLevelClearance: record.cLevelClearance,
      }),
    )

    if (decisions.some((decision) => !decision.allowed)) {
      return moduleResult({
        module: "company",
        state: "not_found_or_forbidden",
        source: loaded.source,
        dataMode: loaded.dataMode,
      })
    }

    const state = loaded.records.length > 0 ? "ready" : "empty"
    return moduleResult({
      module: "company",
      state,
      source: loaded.source,
      dataMode: loaded.dataMode,
      itemCount: loaded.records.length,
      opaqueRecordRefs: loaded.records.map((record) =>
        opaqueRef("company", record.resource.resourceId),
      ),
    })
  } catch {
    return moduleResult({
      module: "company",
      state: "failure_safe",
      source: "company_visibility_capability",
      dataMode:
        dependencies.executionMode === "disposable_fixture"
          ? "disposable_fixture"
          : "no_formal_persistence",
    })
  }
}

function convergenceStatus(
  results: readonly OwnerOsCoreModuleResult[],
): OwnerOsCoreModuleConvergenceResult["status"] {
  const ready = results.filter(
    (result) => result.state === "ready" || result.state === "empty",
  ).length
  const blocked = results.filter(
    (result) => result.state === "not_found_or_forbidden",
  ).length
  const unavailable = results.length - ready - blocked

  if (ready === results.length) return "ready"
  if (ready > 0) return "partial"
  if (blocked > 0) return "blocked"
  if (unavailable === results.length) return "unavailable"
  return "partial"
}

export function createExistingWorkOwnerPathLoader(
  load: typeof getWorkspaceProjectIndexForProfile =
    getWorkspaceProjectIndexForProfile,
): OwnerOsWorkOwnerPathLoader {
  return async ({ profileId, requestedWorkspaceId }) =>
    load(profileId, requestedWorkspaceId)
}

export function createDisabledResearchOwnerPathLoader(): OwnerOsResearchOwnerPathLoader {
  return async (): Promise<OwnerOsResearchOwnerPathLoadResult> => ({
    state: "unavailable",
    source: "disabled_research_live_adapter",
    dataMode: "model_and_mapper_ready_live_adapter_disabled",
    records: [],
  })
}

export function createDisabledCompanyOwnerPathLoader(): OwnerOsCompanyOwnerPathLoader {
  return async (): Promise<OwnerOsCompanyOwnerPathLoadResult> => ({
    state: "unavailable",
    source: "disabled_company_persistence",
    dataMode: "no_formal_persistence",
    personalWorkspaceId: null,
    records: [],
  })
}

export function createOwnerOsCoreModuleConvergenceOrchestrator(
  dependencies: OwnerOsCoreModuleConvergenceDependencies,
) {
  return async (
    request: OwnerOsCoreModuleConvergenceRequest = {},
  ): Promise<OwnerOsCoreModuleConvergenceResult> => {
    const user = await dependencies.resolveUser().catch(() => {
      throw new OwnerOsCoreModuleConvergenceUnauthorizedError()
    })

    if (!user || typeof user.id !== "string" || !NON_EMPTY.test(user.id)) {
      throw new OwnerOsCoreModuleConvergenceUnauthorizedError()
    }

    const requestedWorkWorkspaceId = normalizeRequestedWorkspaceId(
      request.requestedWorkWorkspaceId,
    )
    const [work, research, company] = await Promise.all([
      resolveWork(dependencies, user.id, requestedWorkWorkspaceId),
      resolveResearch(dependencies, user.id),
      resolveCompany(dependencies, user.id),
    ])
    const results = [work, research, company] as const
    const readyModuleCount = results.filter(
      (result) => result.state === "ready" || result.state === "empty",
    ).length
    const blockedModuleCount = results.filter(
      (result) => result.state === "not_found_or_forbidden",
    ).length
    const unavailableModuleCount = results.length - readyModuleCount - blockedModuleCount
    const recordedAt = dependencies.now().toISOString()

    return {
      taskId: OWNEROS_CORE_MODULE_CONVERGENCE_TASK_ID,
      status: convergenceStatus(results),
      executionMode: dependencies.executionMode,
      authenticated: true,
      identityRedacted: true,
      modules: { work, research, company },
      readyModuleCount,
      unavailableModuleCount,
      blockedModuleCount,
      mockFallbackUsed: false,
      configuredDatabaseWrite: false,
      providerCall: false,
      publicOutput: false,
      externalAgentDatabaseAccess: false,
      externalRegisterable: false,
      audit: {
        eventType: "OWNEROS_CORE_MODULE_CONVERGENCE_READ",
        recordedAt,
        identityRef: opaqueRef("identity", user.id),
        requestRef: opaqueRef(
          "request",
          `${user.id}:${requestedWorkWorkspaceId ?? "default"}:${recordedAt}`,
        ),
        moduleDecisions: results.map((result) => ({
          module: result.module,
          state: result.state,
          itemCount: result.itemCount,
        })),
        rawIdentityStored: false,
        sourceBodyStored: false,
        providerSecretStored: false,
        publicOutput: false,
        externalRegisterable: false,
      },
    }
  }
}

export async function getOwnerOsCoreModuleConvergence(
  request: OwnerOsCoreModuleConvergenceRequest = {},
): Promise<OwnerOsCoreModuleConvergenceResult> {
  return createOwnerOsCoreModuleConvergenceOrchestrator({
    executionMode: "protected_runtime_composition",
    resolveUser: requireUser,
    loadWork: createExistingWorkOwnerPathLoader(),
    loadResearch: createDisabledResearchOwnerPathLoader(),
    loadCompany: createDisabledCompanyOwnerPathLoader(),
    now: () => new Date(),
  })(request)
}
