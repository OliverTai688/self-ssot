import "server-only"

import type { TeamWorkspaceCapabilityInput } from "@/lib/contracts/team-workspace-capability.contract"
import type {
  OwnerOsCLevelClearance,
  OwnerOsVisibilityLevel,
  OwnerOsVisibilityResource,
} from "@/lib/contracts/owneros-visibility-capability.contract"

export const COMPANY_PRIVATE_SHARED_READ_TASK_ID = "COMPANY-002" as const
export const COMPANY_PRIVATE_SHARED_READ_HARDENING_TASK_ID = "COMPANY-004" as const

export const COMPANY_RECORD_TYPES = [
  "STRATEGY_INITIATIVE",
  "COMPETITOR_ENTRY",
  "PARTNERSHIP_PIPELINE",
  "STRATEGY_NOTE",
  "COMPANY_KNOWLEDGE",
] as const

export type CompanyRecordType = (typeof COMPANY_RECORD_TYPES)[number]

export const COMPANY_RECORD_LANES = [
  "PRIVATE_THINKING",
  "FORMAL_KNOWLEDGE",
  "POLICY",
  "CONTRACT",
] as const

export type CompanyRecordLane = (typeof COMPANY_RECORD_LANES)[number]

export type CompanyReadVisibility = Extract<
  OwnerOsVisibilityLevel,
  "PERSONAL_PRIVATE" | "COMPANY_INTERNAL" | "C_LEVEL"
>

export type CompanyPrivateSharedReadRequest = {
  recordId?: string | null
  visibility?: CompanyReadVisibility | null
  limit?: number | null
}

export type CompanyPrivateSharedReadRawRecord = {
  resource: OwnerOsVisibilityResource
  companyWorkspaceContext: TeamWorkspaceCapabilityInput | null
  cLevelClearance: OwnerOsCLevelClearance | null
  record: {
    id: string
    type: CompanyRecordType
    lane: CompanyRecordLane
    title: string
    summary: string
    status: string
    sourceCount: number
    activeUntilIso: string
    archivedAtIso: string | null
    updatedAtIso: string
    restrictedBody: string | null
    ownerNotes: string | null
  }
}

export type CompanyPrivateSharedReadRepositoryResult =
  | {
      state: "ready"
      personalWorkspaceId: string
      records: readonly CompanyPrivateSharedReadRawRecord[]
    }
  | {
      state: "unavailable"
      personalWorkspaceId: null
      records: readonly []
    }

export type CompanyPrivateSharedReadRepository = {
  mode: "disabled" | "disposable_fixture" | "formal_database"
  load: (input: {
    profileId: string
    requestedRecordId: string | null
  }) => Promise<CompanyPrivateSharedReadRepositoryResult>
}

export type CompanyPrivateSharedReadRecordDto = {
  id: string
  type: CompanyRecordType
  lane: CompanyRecordLane
  title: string
  summary: string
  status: string
  visibility: CompanyReadVisibility
  sourceCount: number
  updatedAtIso: string
  humanAuthorized: true
  publicationApprovedWhenShared: true
  restrictedBodyExposed: false
  ownerNotesExposed: false
}

export type CompanyPrivateSharedReadResultState =
  | "ready"
  | "empty"
  | "not_found_or_forbidden"
  | "invalid_request"
  | "unavailable"
  | "failure_safe"

export type CompanyPrivateSharedReadAudit = {
  eventType: "COMPANY_PRIVATE_SHARED_READ"
  recordedAt: string
  identityRef: string
  requestRef: string
  state: CompanyPrivateSharedReadResultState
  authorizedRecordCount: number
  rawIdentityStored: false
  titleOrSummaryStored: false
  restrictedBodyStored: false
  ownerNotesStored: false
  providerSecretStored: false
  publicOutput: false
  externalRegisterable: false
}

export type CompanyPrivateSharedReadResult = {
  taskId: typeof COMPANY_PRIVATE_SHARED_READ_TASK_ID
  state: CompanyPrivateSharedReadResultState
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
  authenticated: true
  authorizationCheckedServerSide: true
  records: readonly CompanyPrivateSharedReadRecordDto[]
  mockFallbackUsed: false
  configuredDatabaseRead: boolean
  configuredDatabaseReadAttempted: boolean
  configuredDatabaseReadSucceeded: boolean
  configuredDatabaseWrite: false
  providerCall: false
  publicOutput: false
  externalAgentDatabaseAccess: false
  externalRegisterable: false
  audit: CompanyPrivateSharedReadAudit
}

export type CompanyPrivateSharedReadUser = {
  id: string
}

export type CompanyPrivateSharedReadDependencies = {
  executionMode:
    | "protected_runtime_disabled"
    | "disposable_fixture"
    | "formal_database"
  resolveUser: () => Promise<CompanyPrivateSharedReadUser>
  repository: CompanyPrivateSharedReadRepository
  now: () => Date
}

export const COMPANY_PRIVATE_SHARED_READ_BFF_PATH = [
  "protected Company request",
  "requireUser()",
  "server-loaded Personal Workspace and Company relationships",
  "AUT-009 visibility capability",
  "active-retention and publication gates",
  "minimal Company DTO",
  "protected Company surface",
] as const

export const COMPANY_PRIVATE_SHARED_READ_RUNTIME = {
  serverOnly: true,
  defaultRepositoryEnabled: false,
  formalDatabaseRepositoryModeRepresentable: true,
  formalDatabaseRepositoryEnabledByDefault: false,
  prismaSchemaEdited: false,
  migrationApplied: false,
  configuredDatabaseReadEnabled: false,
  configuredDatabaseWriteEnabled: false,
  routeHandlerEnabled: false,
  serverActionEnabled: false,
  productUiChanged: false,
  companyPublicationWriteEnabled: false,
  cLevelClearanceWriteEnabled: false,
  publicOutputEnabled: false,
  externalAgentDatabaseAccessAllowed: false,
  externalRegisterable: false,
} as const

export const COMPANY_PRIVATE_SHARED_READ_NANDA = {
  applies: false,
  reason: "Human-authorized Company reads only; no AI capability, routing, provider, endpoint, skill, manifest or registry behavior changes.",
  externalRegisterable: false,
} as const
