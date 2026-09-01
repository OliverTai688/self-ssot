import "server-only"

import type { TeamWorkspaceCapabilityInput } from "@/lib/contracts/team-workspace-capability.contract"
import type {
  OwnerOsCLevelClearance,
  OwnerOsVisibilityResource,
} from "@/lib/contracts/owneros-visibility-capability.contract"
import type { WorkspaceProjectIndexDto } from "@/types/workspace-project-index"

export const OWNEROS_CORE_MODULE_CONVERGENCE_TASK_ID = "OWNEROS-008" as const

export const OWNEROS_CORE_MODULE_IDS = ["work", "research", "company"] as const

export type OwnerOsCoreModuleId = (typeof OWNEROS_CORE_MODULE_IDS)[number]

export type OwnerOsCoreModuleState =
  | "ready"
  | "empty"
  | "not_found_or_forbidden"
  | "unavailable"
  | "failure_safe"

export type OwnerOsCoreModuleSource =
  | "existing_work_service"
  | "research_selected_field_mapper"
  | "company_visibility_capability"
  | "disabled_research_live_adapter"
  | "disabled_company_persistence"

export type OwnerOsCoreModuleDataMode =
  | "db_backed_service"
  | "model_and_mapper_ready_live_adapter_disabled"
  | "no_formal_persistence"
  | "disposable_fixture"

export type OwnerOsCoreModuleResult = {
  module: OwnerOsCoreModuleId
  state: OwnerOsCoreModuleState
  code:
    | "allowed"
    | "authorized_empty"
    | "not_found_or_forbidden"
    | "setup_required"
    | "temporary_unavailable"
  source: OwnerOsCoreModuleSource
  dataMode: OwnerOsCoreModuleDataMode
  itemCount: number
  workspaceCount: number
  opaqueRecordRefs: readonly string[]
  authorizationCheckedServerSide: true
  mapperBoundaryApplied: true
  sourceBodyExposed: false
  rawOwnerIdExposed: false
  mockFallbackUsed: false
  auditRequired: true
}

export type OwnerOsCoreModuleConvergenceStatus =
  | "ready"
  | "partial"
  | "blocked"
  | "unavailable"

export type OwnerOsCoreModuleExecutionMode =
  | "protected_runtime_composition"
  | "disposable_fixture"

export type OwnerOsCoreModuleConvergenceRequest = {
  requestedWorkWorkspaceId?: string | null
}

export type OwnerOsCoreModuleConvergenceAudit = {
  eventType: "OWNEROS_CORE_MODULE_CONVERGENCE_READ"
  recordedAt: string
  identityRef: string
  requestRef: string
  moduleDecisions: readonly {
    module: OwnerOsCoreModuleId
    state: OwnerOsCoreModuleState
    itemCount: number
  }[]
  rawIdentityStored: false
  sourceBodyStored: false
  providerSecretStored: false
  publicOutput: false
  externalRegisterable: false
}

export type OwnerOsCoreModuleConvergenceResult = {
  taskId: typeof OWNEROS_CORE_MODULE_CONVERGENCE_TASK_ID
  status: OwnerOsCoreModuleConvergenceStatus
  executionMode: OwnerOsCoreModuleExecutionMode
  authenticated: true
  identityRedacted: true
  modules: {
    work: OwnerOsCoreModuleResult
    research: OwnerOsCoreModuleResult
    company: OwnerOsCoreModuleResult
  }
  readyModuleCount: number
  unavailableModuleCount: number
  blockedModuleCount: number
  mockFallbackUsed: false
  configuredDatabaseWrite: false
  providerCall: false
  publicOutput: false
  externalAgentDatabaseAccess: false
  externalRegisterable: false
  audit: OwnerOsCoreModuleConvergenceAudit
}

export type OwnerOsCoreModuleUser = {
  id: string
}

export type OwnerOsCoreModuleResolveUser = () => Promise<OwnerOsCoreModuleUser>

export type OwnerOsWorkOwnerPathLoader = (input: {
  profileId: string
  requestedWorkspaceId: string | null
}) => Promise<WorkspaceProjectIndexDto>

export type OwnerOsResearchAuthorizedRow = {
  id: string
  title: string
  description: string | null
  status: string
  keywords: readonly string[]
  disciplines: readonly string[]
  regions: readonly string[]
  methodType: string | null
  mainResearchQuestion: string | null
  workLinkage: string | null
  createdAt: string | Date
  updatedAt: string | Date
  _count: {
    sources: number
    concepts: number
    writingProjects: number
  }
}

export type OwnerOsResearchOwnerPathRecord = {
  ownerProfileId: string
  row: OwnerOsResearchAuthorizedRow
}

export type OwnerOsResearchOwnerPathLoadResult =
  | {
      state: "ready" | "empty"
      source: "research_selected_field_mapper"
      dataMode: "disposable_fixture"
      records: readonly OwnerOsResearchOwnerPathRecord[]
    }
  | {
      state: "not_found_or_forbidden" | "unavailable"
      source:
        | "research_selected_field_mapper"
        | "disabled_research_live_adapter"
      dataMode:
        | "model_and_mapper_ready_live_adapter_disabled"
        | "disposable_fixture"
      records: readonly []
    }

export type OwnerOsResearchOwnerPathLoader = (input: {
  profileId: string
}) => Promise<OwnerOsResearchOwnerPathLoadResult>

export type OwnerOsCompanyOwnerPathRecord = {
  resource: OwnerOsVisibilityResource
  companyWorkspaceContext: TeamWorkspaceCapabilityInput | null
  cLevelClearance: OwnerOsCLevelClearance | null
  sourceBody: string
}

export type OwnerOsCompanyOwnerPathLoadResult =
  | {
      state: "ready" | "empty"
      source: "company_visibility_capability"
      dataMode: "disposable_fixture"
      personalWorkspaceId: string
      records: readonly OwnerOsCompanyOwnerPathRecord[]
    }
  | {
      state: "not_found_or_forbidden" | "unavailable"
      source:
        | "company_visibility_capability"
        | "disabled_company_persistence"
      dataMode: "no_formal_persistence" | "disposable_fixture"
      personalWorkspaceId: null
      records: readonly []
    }

export type OwnerOsCompanyOwnerPathLoader = (input: {
  profileId: string
}) => Promise<OwnerOsCompanyOwnerPathLoadResult>

export type OwnerOsCoreModuleConvergenceDependencies = {
  executionMode: OwnerOsCoreModuleExecutionMode
  resolveUser: OwnerOsCoreModuleResolveUser
  loadWork: OwnerOsWorkOwnerPathLoader
  loadResearch: OwnerOsResearchOwnerPathLoader
  loadCompany: OwnerOsCompanyOwnerPathLoader
  now: () => Date
}

export const OWNEROS_CORE_MODULE_CONVERGENCE_BFF_PATH = [
  "protected owner request",
  "requireUser()",
  "module-specific service authorization",
  "existing Work service or explicit unavailable adapter",
  "selected-field/visibility mapper",
  "minimal convergence DTO",
  "protected owner surface",
] as const

export const OWNEROS_CORE_MODULE_CONVERGENCE_RUNTIME = {
  serverOnly: true,
  defaultWorkAdapterUsesExistingService: true,
  defaultResearchLiveReadEnabled: false,
  defaultCompanyPersistenceEnabled: false,
  configuredDatabaseWriteEnabled: false,
  routeHandlerEnabled: false,
  serverActionEnabled: false,
  providerCallEnabled: false,
  productUiChanged: false,
  publicOutputEnabled: false,
  externalAgentDatabaseAccessAllowed: false,
  externalRegisterable: false,
} as const

export const OWNEROS_CORE_MODULE_CONVERGENCE_NANDA = {
  lifecycle: "protected_internal_runtime_composition",
  identitiesChanged: false,
  providersChanged: false,
  endpointsChanged: false,
  protocolsChanged: false,
  capabilities: [
    "work.owner-path.read",
    "research.owner-path.readiness",
    "company.owner-path.readiness",
  ],
  skillsChanged: false,
  auth: "requireUser() and module service authorization",
  trust: "server-loaded scope, minimal DTO, no hidden mock fallback",
  observability: "no-secret convergence audit envelope",
  internalDiscoverable: true,
  externalRegisterable: false,
} as const
