import "server-only"

import type { ResearchOwnerReadIssueReadDto } from "@/lib/services/research-owner-read-issues-adapter.service"
import type { ResearchOwnerReadIssuesRepository } from "@/lib/services/research-owner-read-issues.repository"

export const RESEARCH_OWNER_READ_ISSUES_PROTECTED_BFF_TASK_ID =
  "RESEARCH-BFF-019-RESEARCH-OWNER-READ-ISSUES-PROTECTED-BFF-FACADE" as const

export type ResearchOwnerReadIssuesProtectedExecutionMode =
  | "protected_runtime_disabled"
  | "disposable_fixture"
  | "formal_database"

export type ResearchOwnerReadIssuesProtectedRepositoryMode =
  | "disabled"
  | "disposable_fixture"
  | "formal_database"

export type ResearchOwnerReadIssuesProtectedRequest =
  | {
      operation?: "list"
      limit?: number | null
    }
  | {
      operation: "detail"
      issueId: string
    }

export type ResearchOwnerReadIssuesProtectedRepository =
  ResearchOwnerReadIssuesRepository & {
    mode: ResearchOwnerReadIssuesProtectedRepositoryMode
  }

export type ResearchOwnerReadIssuesProtectedState =
  | "ready"
  | "empty"
  | "not_found_or_forbidden"
  | "invalid_request"
  | "unavailable"
  | "failure_safe"

export type ResearchOwnerReadIssuesProtectedResult = {
  taskId: typeof RESEARCH_OWNER_READ_ISSUES_PROTECTED_BFF_TASK_ID
  state: ResearchOwnerReadIssuesProtectedState
  code:
    | "allowed"
    | "authorized_empty"
    | "not_found_or_forbidden"
    | "invalid_request"
    | "setup_required"
    | "temporary_unavailable"
  dataMode:
    | "no_formal_persistence"
    | "disposable_fixture"
    | "formal_database"
  operation: "list" | "detail"
  authenticated: true
  authorizationCheckedServerSide: true
  ownerIdentitySource: "requireUser().profileId"
  records: readonly ResearchOwnerReadIssueReadDto[]
  mockFallbackUsed: false
  repositoryReadAttempted: boolean
  repositoryReadSucceeded: boolean
  configuredDatabaseReadAttempted: boolean
  configuredDatabaseReadSucceeded: boolean
  configuredDatabaseWrite: false
  routeHandlerEnabled: false
  serverActionEnabled: false
  publicOutput: false
  externalAgentDatabaseAccess: false
  externalRegisterable: false
  audit: {
    eventType: "RESEARCH_OWNER_READ_ISSUES_PROTECTED"
    recordedAt: string
    identityRef: string
    requestRef: string
    state: ResearchOwnerReadIssuesProtectedState
    authorizedRecordCount: number
    rawIdentityStored: false
    requestedIssueIdStored: false
    issueContentStored: false
    sourceBodyStored: false
    providerSecretStored: false
    publicOutput: false
    externalRegisterable: false
  }
}

export type ResearchOwnerReadIssuesProtectedUser = {
  id: string
}

export type ResearchOwnerReadIssuesProtectedDependencies = {
  executionMode: ResearchOwnerReadIssuesProtectedExecutionMode
  resolveUser: () => Promise<ResearchOwnerReadIssuesProtectedUser>
  repository: ResearchOwnerReadIssuesProtectedRepository
  now: () => Date
}

export const RESEARCH_OWNER_READ_ISSUES_PROTECTED_BFF_PATH = [
  "protected Research request",
  "requireUser()",
  "server-derived owner Profile identity",
  "exact execution/repository mode gate",
  "owner-scoped selected-field repository",
  "defensive minimal DTO remap",
  "protected Research consumer",
] as const

export const RESEARCH_OWNER_READ_ISSUES_PROTECTED_RUNTIME = {
  serverOnly: true,
  productDefaultMode: "protected_runtime_disabled",
  defaultRepositoryEnabled: false,
  formalDatabaseRepositoryModeRepresentable: true,
  formalDatabaseRepositoryEnabledByDefault: false,
  configuredDatabaseReadExecutedByThisTask: false,
  prismaImportedByFacade: false,
  environmentReadByFacade: false,
  prismaSchemaEdited: false,
  migrationApplied: false,
  configuredDatabaseWriteEnabled: false,
  routeHandlerEnabled: false,
  serverActionEnabled: false,
  productUiChanged: false,
  publicOutputEnabled: false,
  externalAgentDatabaseAccessAllowed: false,
  externalRegisterable: false,
} as const

export const RESEARCH_OWNER_READ_ISSUES_PROTECTED_NANDA = {
  applies: false,
  reason:
    "This façade exposes an owner-authorized human Research read only; it does not create, route, register, or change a ResearchAgent capability.",
  externalRegisterable: false,
} as const
