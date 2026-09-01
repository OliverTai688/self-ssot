import "server-only"

import {
  hasTeamProjectCapability,
  resolveTeamProjectCapabilities,
  resolveTeamWorkspaceCapabilities,
  type TeamProjectCapabilityInput,
  type TeamWorkspaceCapabilityInput,
  type TeamWorkspaceRole,
} from "@/lib/contracts/team-workspace-capability.contract"

export const OWNEROS_VISIBILITY_CAPABILITY_TASK_ID = "OWNEROS-003" as const

export const OWNEROS_VISIBILITY_LEVELS = [
  "PERSONAL_PRIVATE",
  "TEAM_PROJECT",
  "COMPANY_INTERNAL",
  "C_LEVEL",
  "EXTERNAL_CLIENT",
] as const

export type OwnerOsVisibilityLevel = (typeof OWNEROS_VISIBILITY_LEVELS)[number]

export const OWNEROS_VISIBILITY_RESOURCE_TYPES = [
  "source",
  "file_asset",
  "media_asset",
  "conversation",
  "message",
  "work_record",
  "research_record",
  "company_record",
  "inbox_message",
  "agent_diary",
  "agent_summary",
  "public_space_transcript",
  "derived_output",
] as const

export type OwnerOsVisibilityResourceType =
  (typeof OWNEROS_VISIBILITY_RESOURCE_TYPES)[number]

export const OWNEROS_VISIBILITY_READ_OPERATIONS = [
  "READ",
  "SEARCH",
  "AI_RETRIEVE",
  "SIGNED_DOWNLOAD",
  "DERIVE",
] as const

export type OwnerOsVisibilityReadOperation =
  (typeof OWNEROS_VISIBILITY_READ_OPERATIONS)[number]

export type OwnerOsVisibilityResourceState = "ACTIVE" | "ARCHIVED" | "DELETED"

export type OwnerOsCompanyPublicationState =
  | "NOT_APPLICABLE"
  | "PRIVATE_DRAFT"
  | "PROPOSED"
  | "APPROVED"

export type OwnerOsCLevelClearance = {
  profileId: string
  workspaceId: string
  status: "ACTIVE" | "REVOKED"
  grantedByAuthority: "COMPANY_OWNER" | "DESIGNATED_C_LEVEL_ADMIN"
}

export type OwnerOsVisibilityIdentity = {
  profileId: string
  personalWorkspaceId: string
}

export type OwnerOsVisibilityResource = {
  resourceId: string
  resourceType: OwnerOsVisibilityResourceType
  visibility: OwnerOsVisibilityLevel
  state: OwnerOsVisibilityResourceState
  ownerProfileId: string | null
  personalWorkspaceId: string | null
  workspaceId: string | null
  projectId: string | null
  companyPublicationState: OwnerOsCompanyPublicationState
}

export type OwnerOsVisibilityCapabilityRequest = {
  identity: OwnerOsVisibilityIdentity | null
  operation: OwnerOsVisibilityReadOperation
  resource: OwnerOsVisibilityResource | null
  teamProjectContext: TeamProjectCapabilityInput | null
  companyWorkspaceContext: TeamWorkspaceCapabilityInput | null
  cLevelClearance: OwnerOsCLevelClearance | null
}

export type OwnerOsVisibilityDenialCode =
  | "identity_required"
  | "invalid_request"
  | "not_found_or_forbidden"
  | "resource_unavailable"
  | "personal_scope_mismatch"
  | "team_project_capability_required"
  | "company_membership_required"
  | "company_publication_required"
  | "c_level_clearance_required"
  | "external_client_disabled"

export type OwnerOsVisibilityCapabilityResolution = {
  allowed: boolean
  visibility: OwnerOsVisibilityLevel | null
  operation: OwnerOsVisibilityReadOperation
  denialCode: OwnerOsVisibilityDenialCode | null
  accessSource:
    | "personal_owner"
    | "team_project_capability"
    | "company_membership"
    | "c_level_clearance"
    | "none"
  auditRequired: true
  sourceAuthorizationRequired: true
  externalRegisterable: false
}

export type OwnerOsVisibilityCapabilityDecisionDto = {
  decision: "ALLOW" | "DENY"
  code:
    | "allowed"
    | "identity_required"
    | "not_found_or_forbidden"
    | "resource_unavailable"
    | "setup_or_approval_required"
  visibility: OwnerOsVisibilityLevel | null
  operation: OwnerOsVisibilityReadOperation
  auditRequired: true
  humanApprovalRequired: boolean
}

export type OwnerOsVisibilityLineageScope = {
  visibility: OwnerOsVisibilityLevel
  ownerProfileId: string | null
  personalWorkspaceId: string | null
  workspaceId: string | null
  projectId: string | null
}

export type OwnerOsDerivedVisibilityInput = {
  sources: readonly OwnerOsVisibilityLineageScope[]
  target: OwnerOsVisibilityLineageScope
}

export type OwnerOsDerivedVisibilityDenialCode =
  | "source_required"
  | "invalid_source_scope"
  | "mixed_source_scope_requires_repackaging"
  | "declassification_requires_separate_owner_decision"
  | "external_client_disabled"

export type OwnerOsDerivedVisibilityResolution = {
  allowed: boolean
  inheritedVisibility: OwnerOsVisibilityLevel | null
  denialCode: OwnerOsDerivedVisibilityDenialCode | null
  declassificationAllowed: false
  sourceCount: number
  externalRegisterable: false
}

export type OwnerOsVisibilityAdminAction =
  | "PROPOSE_COMPANY_PUBLICATION"
  | "APPROVE_COMPANY_PUBLICATION"
  | "GRANT_C_LEVEL_CLEARANCE"
  | "REVOKE_C_LEVEL_CLEARANCE"

export type OwnerOsVisibilityAdminRequest = {
  identity: OwnerOsVisibilityIdentity | null
  action: OwnerOsVisibilityAdminAction
  companyWorkspaceContext: TeamWorkspaceCapabilityInput | null
  designatedCLevelAdministrator: boolean
  humanApprovalRef: string | null
  targetIsLastActiveOwner: boolean
}

export type OwnerOsVisibilityAdminDenialCode =
  | "identity_required"
  | "invalid_request"
  | "company_membership_required"
  | "company_publication_authority_required"
  | "c_level_authority_required"
  | "human_approval_required"
  | "last_owner_cannot_be_removed"

export type OwnerOsVisibilityAdminResolution = {
  allowed: boolean
  action: OwnerOsVisibilityAdminAction
  denialCode: OwnerOsVisibilityAdminDenialCode | null
  proposalOnly: boolean
  permissionWritePerformed: false
  auditRequired: true
  externalRegisterable: false
}

const NON_EMPTY_ID = /^\S(?:.*\S)?$/

function isNonEmptyId(value: unknown): value is string {
  return typeof value === "string" && NON_EMPTY_ID.test(value)
}

function isVisibilityLevel(value: unknown): value is OwnerOsVisibilityLevel {
  return OWNEROS_VISIBILITY_LEVELS.includes(value as OwnerOsVisibilityLevel)
}

function isResourceType(value: unknown): value is OwnerOsVisibilityResourceType {
  return OWNEROS_VISIBILITY_RESOURCE_TYPES.includes(
    value as OwnerOsVisibilityResourceType,
  )
}

function isReadOperation(value: unknown): value is OwnerOsVisibilityReadOperation {
  return OWNEROS_VISIBILITY_READ_OPERATIONS.includes(
    value as OwnerOsVisibilityReadOperation,
  )
}

function denyRead(
  operation: OwnerOsVisibilityReadOperation,
  denialCode: OwnerOsVisibilityDenialCode,
  visibility: OwnerOsVisibilityLevel | null = null,
): OwnerOsVisibilityCapabilityResolution {
  return {
    allowed: false,
    visibility,
    operation,
    denialCode,
    accessSource: "none",
    auditRequired: true,
    sourceAuthorizationRequired: true,
    externalRegisterable: false,
  }
}

function allowRead(
  operation: OwnerOsVisibilityReadOperation,
  visibility: OwnerOsVisibilityLevel,
  accessSource: Exclude<OwnerOsVisibilityCapabilityResolution["accessSource"], "none">,
): OwnerOsVisibilityCapabilityResolution {
  return {
    allowed: true,
    visibility,
    operation,
    denialCode: null,
    accessSource,
    auditRequired: true,
    sourceAuthorizationRequired: true,
    externalRegisterable: false,
  }
}

function validIdentity(identity: OwnerOsVisibilityIdentity | null): identity is OwnerOsVisibilityIdentity {
  return Boolean(
    identity &&
      isNonEmptyId(identity.profileId) &&
      isNonEmptyId(identity.personalWorkspaceId),
  )
}

function validResource(resource: OwnerOsVisibilityResource | null): resource is OwnerOsVisibilityResource {
  return Boolean(
    resource &&
      isNonEmptyId(resource.resourceId) &&
      isResourceType(resource.resourceType) &&
      isVisibilityLevel(resource.visibility) &&
      ["ACTIVE", "ARCHIVED", "DELETED"].includes(resource.state) &&
      ["NOT_APPLICABLE", "PRIVATE_DRAFT", "PROPOSED", "APPROVED"].includes(
        resource.companyPublicationState,
      ),
  )
}

function identityMatchesContext(
  identity: OwnerOsVisibilityIdentity,
  context: TeamWorkspaceCapabilityInput | TeamProjectCapabilityInput | null,
): boolean {
  return context?.identity?.profileId === identity.profileId
}

export function resolveOwnerOsVisibilityCapability(
  request: OwnerOsVisibilityCapabilityRequest,
): OwnerOsVisibilityCapabilityResolution {
  const operation = isReadOperation(request.operation) ? request.operation : "READ"

  if (!request.identity) {
    return denyRead(operation, "identity_required")
  }

  if (!validIdentity(request.identity) || !isReadOperation(request.operation)) {
    return denyRead(operation, "invalid_request")
  }

  if (!validResource(request.resource)) {
    return denyRead(operation, "not_found_or_forbidden")
  }

  const { identity, resource } = request

  if (resource.state !== "ACTIVE") {
    return denyRead(operation, "resource_unavailable", resource.visibility)
  }

  if (resource.visibility === "EXTERNAL_CLIENT") {
    return denyRead(operation, "external_client_disabled", resource.visibility)
  }

  if (resource.visibility === "PERSONAL_PRIVATE") {
    if (
      resource.ownerProfileId !== identity.profileId ||
      resource.personalWorkspaceId !== identity.personalWorkspaceId ||
      resource.workspaceId !== null ||
      resource.projectId !== null
    ) {
      return denyRead(operation, "personal_scope_mismatch", resource.visibility)
    }

    return allowRead(operation, resource.visibility, "personal_owner")
  }

  if (resource.visibility === "TEAM_PROJECT") {
    const teamProjectContext = request.teamProjectContext
    if (
      !isNonEmptyId(resource.workspaceId) ||
      !isNonEmptyId(resource.projectId) ||
      !teamProjectContext ||
      !identityMatchesContext(identity, teamProjectContext)
    ) {
      return denyRead(operation, "team_project_capability_required", resource.visibility)
    }

    const teamDecision = resolveTeamProjectCapabilities(teamProjectContext)
    if (
      !teamDecision.allowed ||
      !hasTeamProjectCapability(teamDecision, "project.read") ||
      teamProjectContext.workspace?.id !== resource.workspaceId ||
      teamProjectContext.project?.id !== resource.projectId
    ) {
      return denyRead(operation, "team_project_capability_required", resource.visibility)
    }

    return allowRead(operation, resource.visibility, "team_project_capability")
  }

  if (
    !isNonEmptyId(resource.workspaceId) ||
    resource.projectId !== null ||
    !identityMatchesContext(identity, request.companyWorkspaceContext)
  ) {
    return denyRead(operation, "company_membership_required", resource.visibility)
  }

  const companyDecision = resolveTeamWorkspaceCapabilities(
    request.companyWorkspaceContext ?? {
      identity: null,
      workspace: null,
      membership: null,
    },
  )

  if (
    !companyDecision.allowed ||
    request.companyWorkspaceContext?.workspace?.id !== resource.workspaceId
  ) {
    return denyRead(operation, "company_membership_required", resource.visibility)
  }

  if (resource.visibility === "COMPANY_INTERNAL") {
    if (resource.companyPublicationState !== "APPROVED") {
      return denyRead(operation, "company_publication_required", resource.visibility)
    }

    return allowRead(operation, resource.visibility, "company_membership")
  }

  const clearance = request.cLevelClearance
  if (
    !clearance ||
    clearance.status !== "ACTIVE" ||
    clearance.profileId !== identity.profileId ||
    clearance.workspaceId !== resource.workspaceId
  ) {
    return denyRead(operation, "c_level_clearance_required", resource.visibility)
  }

  return allowRead(operation, resource.visibility, "c_level_clearance")
}

export function toOwnerOsVisibilityCapabilityDecisionDto(
  resolution: OwnerOsVisibilityCapabilityResolution,
): OwnerOsVisibilityCapabilityDecisionDto {
  let code: OwnerOsVisibilityCapabilityDecisionDto["code"] = "allowed"
  if (!resolution.allowed) {
    if (resolution.denialCode === "identity_required") {
      code = "identity_required"
    } else if (resolution.denialCode === "resource_unavailable") {
      code = "resource_unavailable"
    } else if (
      resolution.denialCode === "company_publication_required" ||
      resolution.denialCode === "c_level_clearance_required" ||
      resolution.denialCode === "external_client_disabled"
    ) {
      code = "setup_or_approval_required"
    } else {
      code = "not_found_or_forbidden"
    }
  }

  return {
    decision: resolution.allowed ? "ALLOW" : "DENY",
    code,
    visibility: resolution.visibility,
    operation: resolution.operation,
    auditRequired: true,
    humanApprovalRequired:
      resolution.denialCode === "company_publication_required" ||
      resolution.denialCode === "c_level_clearance_required" ||
      resolution.denialCode === "external_client_disabled",
  }
}

function validLineageScope(scope: OwnerOsVisibilityLineageScope): boolean {
  if (!isVisibilityLevel(scope.visibility)) return false

  if (scope.visibility === "PERSONAL_PRIVATE") {
    return (
      isNonEmptyId(scope.ownerProfileId) &&
      isNonEmptyId(scope.personalWorkspaceId) &&
      scope.workspaceId === null &&
      scope.projectId === null
    )
  }

  if (scope.visibility === "TEAM_PROJECT") {
    return (
      scope.ownerProfileId === null &&
      scope.personalWorkspaceId === null &&
      isNonEmptyId(scope.workspaceId) &&
      isNonEmptyId(scope.projectId)
    )
  }

  if (scope.visibility === "COMPANY_INTERNAL" || scope.visibility === "C_LEVEL") {
    return (
      scope.ownerProfileId === null &&
      scope.personalWorkspaceId === null &&
      isNonEmptyId(scope.workspaceId) &&
      scope.projectId === null
    )
  }

  return (
    scope.ownerProfileId === null &&
    scope.personalWorkspaceId === null &&
    isNonEmptyId(scope.workspaceId) &&
    scope.projectId === null
  )
}

function scopeKey(scope: OwnerOsVisibilityLineageScope): string {
  return [
    scope.visibility,
    scope.ownerProfileId ?? "-",
    scope.personalWorkspaceId ?? "-",
    scope.workspaceId ?? "-",
    scope.projectId ?? "-",
  ].join(":")
}

export function resolveOwnerOsDerivedVisibility(
  input: OwnerOsDerivedVisibilityInput,
): OwnerOsDerivedVisibilityResolution {
  if (input.sources.length === 0) {
    return {
      allowed: false,
      inheritedVisibility: null,
      denialCode: "source_required",
      declassificationAllowed: false,
      sourceCount: 0,
      externalRegisterable: false,
    }
  }

  if (!input.sources.every(validLineageScope) || !validLineageScope(input.target)) {
    return {
      allowed: false,
      inheritedVisibility: null,
      denialCode: "invalid_source_scope",
      declassificationAllowed: false,
      sourceCount: input.sources.length,
      externalRegisterable: false,
    }
  }

  if (
    input.target.visibility === "EXTERNAL_CLIENT" ||
    input.sources.some((source) => source.visibility === "EXTERNAL_CLIENT")
  ) {
    return {
      allowed: false,
      inheritedVisibility: null,
      denialCode: "external_client_disabled",
      declassificationAllowed: false,
      sourceCount: input.sources.length,
      externalRegisterable: false,
    }
  }

  const sourceKeys = new Set(input.sources.map(scopeKey))
  if (sourceKeys.size !== 1) {
    return {
      allowed: false,
      inheritedVisibility: null,
      denialCode: "mixed_source_scope_requires_repackaging",
      declassificationAllowed: false,
      sourceCount: input.sources.length,
      externalRegisterable: false,
    }
  }

  const source = input.sources[0]
  if (!source || scopeKey(source) !== scopeKey(input.target)) {
    return {
      allowed: false,
      inheritedVisibility: source?.visibility ?? null,
      denialCode: "declassification_requires_separate_owner_decision",
      declassificationAllowed: false,
      sourceCount: input.sources.length,
      externalRegisterable: false,
    }
  }

  return {
    allowed: true,
    inheritedVisibility: source.visibility,
    denialCode: null,
    declassificationAllowed: false,
    sourceCount: input.sources.length,
    externalRegisterable: false,
  }
}

function denyAdmin(
  action: OwnerOsVisibilityAdminAction,
  denialCode: OwnerOsVisibilityAdminDenialCode,
): OwnerOsVisibilityAdminResolution {
  return {
    allowed: false,
    action,
    denialCode,
    proposalOnly: action === "PROPOSE_COMPANY_PUBLICATION",
    permissionWritePerformed: false,
    auditRequired: true,
    externalRegisterable: false,
  }
}

function allowAdmin(
  action: OwnerOsVisibilityAdminAction,
): OwnerOsVisibilityAdminResolution {
  return {
    allowed: true,
    action,
    denialCode: null,
    proposalOnly: action === "PROPOSE_COMPANY_PUBLICATION",
    permissionWritePerformed: false,
    auditRequired: true,
    externalRegisterable: false,
  }
}

function canProposeCompanyPublication(role: TeamWorkspaceRole | null): boolean {
  return role === "OWNER" || role === "ADMIN" || role === "MEMBER"
}

export function resolveOwnerOsVisibilityAdminAction(
  request: OwnerOsVisibilityAdminRequest,
): OwnerOsVisibilityAdminResolution {
  if (!request.identity) return denyAdmin(request.action, "identity_required")
  if (!validIdentity(request.identity)) return denyAdmin(request.action, "invalid_request")
  if (!identityMatchesContext(request.identity, request.companyWorkspaceContext)) {
    return denyAdmin(request.action, "company_membership_required")
  }

  const companyDecision = resolveTeamWorkspaceCapabilities(
    request.companyWorkspaceContext ?? {
      identity: null,
      workspace: null,
      membership: null,
    },
  )
  if (!companyDecision.allowed) {
    return denyAdmin(request.action, "company_membership_required")
  }

  if (request.action === "PROPOSE_COMPANY_PUBLICATION") {
    return canProposeCompanyPublication(companyDecision.role)
      ? allowAdmin(request.action)
      : denyAdmin(request.action, "company_publication_authority_required")
  }

  if (!isNonEmptyId(request.humanApprovalRef)) {
    return denyAdmin(request.action, "human_approval_required")
  }

  if (request.action === "APPROVE_COMPANY_PUBLICATION") {
    return companyDecision.role === "OWNER" || companyDecision.role === "ADMIN"
      ? allowAdmin(request.action)
      : denyAdmin(request.action, "company_publication_authority_required")
  }

  const hasClearanceAuthority =
    companyDecision.role === "OWNER" ||
    (companyDecision.role === "ADMIN" && request.designatedCLevelAdministrator)
  if (!hasClearanceAuthority) {
    return denyAdmin(request.action, "c_level_authority_required")
  }

  if (
    request.action === "REVOKE_C_LEVEL_CLEARANCE" &&
    request.targetIsLastActiveOwner
  ) {
    return denyAdmin(request.action, "last_owner_cannot_be_removed")
  }

  return allowAdmin(request.action)
}

export const OWNEROS_VISIBILITY_DECLASSIFICATION_POLICY = {
  status: "BLOCKED_OWNER_DECISION_REQUIRED",
  runtimeAllowed: false,
  reason:
    "OD-01 and OD-02 define clearance and publication authority, but do not authorize a general declassification rule.",
} as const

export const OWNEROS_VISIBILITY_RUNTIME_BOUNDARY = {
  mode: "contract_and_disposable_negative_fixture_only",
  prismaSchemaEdited: false,
  migrationApplied: false,
  permissionWriteAllowed: false,
  companyPublicationWriteAllowed: false,
  clearanceWriteAllowed: false,
  publicOutputAllowed: false,
  externalClientEnabled: false,
  externalAgentDatabaseAccess: false,
  externalRegisterable: false,
} as const

export const OWNEROS_VISIBILITY_NANDA_POSTURE = {
  identity: "existing_internal_agent_identities_unchanged",
  provider: "none",
  lifecycle: "internal_protected_trust_policy_contract",
  endpoints: [] as const,
  protocols: ["internal_bff_service_contract"] as const,
  capabilities: [
    "evaluate_visibility_before_ai_retrieval",
    "preserve_source_scope_in_derived_output",
    "deny_external_and_cross_workspace_context",
  ] as const,
  skills: [] as const,
  auth: "requireUser_then_service_assembled_attributes_and_relationships",
  trust: "deny_by_default_no_caller_supplied_owner_workspace_role_or_clearance",
  observability: "ui_safe_decision_code_plus_no_secret_audit_ref_required",
  registryStatus: "not_registered",
  externalRegisterable: false,
} as const

export const OWNEROS_VISIBILITY_REJECTED_PATTERNS = [
  "global OWNER/PARTNER/CLIENT role as a cross-person bypass",
  "client-supplied owner, workspace, project, role, publication, or clearance as proof",
  "a simple numeric visibility rank that treats Personal Private and C-level as interchangeable",
  "derived output with broader visibility than any source",
  "signed URL generation before resource authorization",
  "AI retrieval, search, diary, Inbox, or Public Space access that skips the same resolver",
  "automatic declassification, external client output, public output, or external registration",
] as const
