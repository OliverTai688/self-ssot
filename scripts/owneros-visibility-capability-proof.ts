import assert from "node:assert/strict"
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"

import {
  OWNEROS_VISIBILITY_DECLASSIFICATION_POLICY,
  OWNEROS_VISIBILITY_NANDA_POSTURE,
  OWNEROS_VISIBILITY_RUNTIME_BOUNDARY,
  OWNEROS_VISIBILITY_CAPABILITY_TASK_ID,
  resolveOwnerOsDerivedVisibility,
  resolveOwnerOsVisibilityAdminAction,
  resolveOwnerOsVisibilityCapability,
  toOwnerOsVisibilityCapabilityDecisionDto,
  type OwnerOsDerivedVisibilityInput,
  type OwnerOsVisibilityAdminRequest,
  type OwnerOsVisibilityCapabilityRequest,
  type OwnerOsVisibilityIdentity,
  type OwnerOsVisibilityLineageScope,
  type OwnerOsVisibilityResource,
} from "../src/lib/contracts/owneros-visibility-capability.contract"
import type {
  TeamProjectCapabilityInput,
  TeamWorkspaceCapabilityInput,
  TeamWorkspaceRole,
} from "../src/lib/contracts/team-workspace-capability.contract"

const PROFILE_OWNER = "profile-owner-alpha"
const PROFILE_MEMBER = "profile-member-alpha"
const PROFILE_OUTSIDER = "profile-outsider-beta"
const PERSONAL_OWNER = "personal-owner-alpha"
const PERSONAL_MEMBER = "personal-member-alpha"
const PERSONAL_OUTSIDER = "personal-outsider-beta"
const WORKSPACE_ALPHA = "workspace-company-alpha"
const WORKSPACE_BETA = "workspace-company-beta"
const PROJECT_ALPHA = "project-alpha"
const PROJECT_BETA = "project-beta"

const identities = {
  owner: { profileId: PROFILE_OWNER, personalWorkspaceId: PERSONAL_OWNER },
  member: { profileId: PROFILE_MEMBER, personalWorkspaceId: PERSONAL_MEMBER },
  outsider: { profileId: PROFILE_OUTSIDER, personalWorkspaceId: PERSONAL_OUTSIDER },
} as const satisfies Record<string, OwnerOsVisibilityIdentity>

function workspaceContext(
  identity: OwnerOsVisibilityIdentity,
  role: TeamWorkspaceRole = "MEMBER",
  workspaceId = WORKSPACE_ALPHA,
): TeamWorkspaceCapabilityInput {
  return {
    identity: { profileId: identity.profileId },
    workspace: {
      id: workspaceId,
      status: "ACTIVE",
      defaultProjectRole: "VIEWER",
    },
    membership: {
      id: `membership-${identity.profileId}-${workspaceId}`,
      workspaceId,
      profileId: identity.profileId,
      role,
      status: "ACTIVE",
    },
  }
}

function projectContext(
  identity: OwnerOsVisibilityIdentity,
  options: {
    role?: TeamWorkspaceRole
    workspaceId?: string
    projectId?: string
    accessMode?: "PRIVATE" | "WORKSPACE_VISIBLE"
    directRole?: "VIEWER" | "COMMENTER" | "EDITOR" | "MANAGER"
  } = {},
): TeamProjectCapabilityInput {
  const workspaceId = options.workspaceId ?? WORKSPACE_ALPHA
  const projectId = options.projectId ?? PROJECT_ALPHA
  const base = workspaceContext(identity, options.role ?? "MEMBER", workspaceId)
  return {
    ...base,
    project: {
      id: projectId,
      workspaceId,
      status: "ACTIVE",
      accessMode: options.accessMode ?? "WORKSPACE_VISIBLE",
    },
    directGrant: options.directRole
      ? {
          projectId,
          workspaceId,
          membershipId: base.membership!.id,
          role: options.directRole,
          status: "ACTIVE",
        }
      : null,
  }
}

const personalResource: OwnerOsVisibilityResource = {
  resourceId: "resource-personal-alpha",
  resourceType: "conversation",
  visibility: "PERSONAL_PRIVATE",
  state: "ACTIVE",
  ownerProfileId: PROFILE_OWNER,
  personalWorkspaceId: PERSONAL_OWNER,
  workspaceId: null,
  projectId: null,
  companyPublicationState: "NOT_APPLICABLE",
}

const teamResource: OwnerOsVisibilityResource = {
  resourceId: "resource-team-alpha",
  resourceType: "work_record",
  visibility: "TEAM_PROJECT",
  state: "ACTIVE",
  ownerProfileId: null,
  personalWorkspaceId: null,
  workspaceId: WORKSPACE_ALPHA,
  projectId: PROJECT_ALPHA,
  companyPublicationState: "NOT_APPLICABLE",
}

const companyResource: OwnerOsVisibilityResource = {
  resourceId: "resource-company-alpha",
  resourceType: "company_record",
  visibility: "COMPANY_INTERNAL",
  state: "ACTIVE",
  ownerProfileId: null,
  personalWorkspaceId: null,
  workspaceId: WORKSPACE_ALPHA,
  projectId: null,
  companyPublicationState: "APPROVED",
}

const cLevelResource: OwnerOsVisibilityResource = {
  ...companyResource,
  resourceId: "resource-c-level-alpha",
  visibility: "C_LEVEL",
  companyPublicationState: "NOT_APPLICABLE",
}

function readRequest(
  identity: OwnerOsVisibilityIdentity | null,
  resource: OwnerOsVisibilityResource | null,
  overrides: Partial<OwnerOsVisibilityCapabilityRequest> = {},
): OwnerOsVisibilityCapabilityRequest {
  const activeIdentity = identity ?? identities.outsider
  return {
    identity,
    operation: "READ",
    resource,
    teamProjectContext: projectContext(activeIdentity),
    companyWorkspaceContext: workspaceContext(activeIdentity),
    cLevelClearance: null,
    ...overrides,
  }
}

const personalScope: OwnerOsVisibilityLineageScope = {
  visibility: "PERSONAL_PRIVATE",
  ownerProfileId: PROFILE_OWNER,
  personalWorkspaceId: PERSONAL_OWNER,
  workspaceId: null,
  projectId: null,
}

const teamScope: OwnerOsVisibilityLineageScope = {
  visibility: "TEAM_PROJECT",
  ownerProfileId: null,
  personalWorkspaceId: null,
  workspaceId: WORKSPACE_ALPHA,
  projectId: PROJECT_ALPHA,
}

const companyScope: OwnerOsVisibilityLineageScope = {
  visibility: "COMPANY_INTERNAL",
  ownerProfileId: null,
  personalWorkspaceId: null,
  workspaceId: WORKSPACE_ALPHA,
  projectId: null,
}

const cLevelScope: OwnerOsVisibilityLineageScope = {
  ...companyScope,
  visibility: "C_LEVEL",
}

function derived(
  sources: readonly OwnerOsVisibilityLineageScope[],
  target: OwnerOsVisibilityLineageScope,
): OwnerOsDerivedVisibilityInput {
  return { sources, target }
}

function adminRequest(
  identity: OwnerOsVisibilityIdentity | null,
  role: TeamWorkspaceRole,
  action: OwnerOsVisibilityAdminRequest["action"],
  overrides: Partial<OwnerOsVisibilityAdminRequest> = {},
): OwnerOsVisibilityAdminRequest {
  return {
    identity,
    action,
    companyWorkspaceContext: identity ? workspaceContext(identity, role) : null,
    designatedCLevelAdministrator: false,
    humanApprovalRef: "approval-owner-001",
    targetIsLastActiveOwner: false,
    ...overrides,
  }
}

type ProofCase = {
  id: string
  expected: "ALLOW" | "DENY"
  actual: "ALLOW" | "DENY"
  code: string | null
}

const cases: ProofCase[] = []

function record(
  id: string,
  expectedAllowed: boolean,
  result: { allowed: boolean; denialCode: string | null },
): void {
  assert.equal(result.allowed, expectedAllowed, id)
  cases.push({
    id,
    expected: expectedAllowed ? "ALLOW" : "DENY",
    actual: result.allowed ? "ALLOW" : "DENY",
    code: result.denialCode,
  })
}

for (const operation of ["READ", "SEARCH", "AI_RETRIEVE", "SIGNED_DOWNLOAD", "DERIVE"] as const) {
  record(
    `personal-owner-${operation.toLowerCase()}`,
    true,
    resolveOwnerOsVisibilityCapability(
      readRequest(identities.owner, personalResource, { operation }),
    ),
  )
}

for (const operation of ["READ", "SEARCH", "AI_RETRIEVE", "SIGNED_DOWNLOAD", "DERIVE"] as const) {
  record(
    `team-member-${operation.toLowerCase()}`,
    true,
    resolveOwnerOsVisibilityCapability(
      readRequest(identities.member, teamResource, {
        operation,
        teamProjectContext: projectContext(identities.member),
      }),
    ),
  )
}

record(
  "company-member-approved-publication",
  true,
  resolveOwnerOsVisibilityCapability(readRequest(identities.member, companyResource)),
)
record(
  "c-level-cleared-member",
  true,
  resolveOwnerOsVisibilityCapability(
    readRequest(identities.member, cLevelResource, {
      cLevelClearance: {
        profileId: PROFILE_MEMBER,
        workspaceId: WORKSPACE_ALPHA,
        status: "ACTIVE",
        grantedByAuthority: "COMPANY_OWNER",
      },
    }),
  ),
)

record("missing-identity", false, resolveOwnerOsVisibilityCapability(readRequest(null, personalResource)))
record(
  "guessed-personal-resource-by-other-profile",
  false,
  resolveOwnerOsVisibilityCapability(readRequest(identities.member, personalResource)),
)
record(
  "cross-owner-signed-download-denied",
  false,
  resolveOwnerOsVisibilityCapability(
    readRequest(identities.member, personalResource, { operation: "SIGNED_DOWNLOAD" }),
  ),
)
record(
  "personal-workspace-mismatch",
  false,
  resolveOwnerOsVisibilityCapability(
    readRequest(identities.owner, { ...personalResource, personalWorkspaceId: PERSONAL_MEMBER }),
  ),
)
record(
  "team-project-workspace-mismatch",
  false,
  resolveOwnerOsVisibilityCapability(
    readRequest(identities.member, teamResource, {
      teamProjectContext: projectContext(identities.member, { workspaceId: WORKSPACE_BETA }),
    }),
  ),
)
record(
  "team-project-id-mismatch",
  false,
  resolveOwnerOsVisibilityCapability(
    readRequest(identities.member, teamResource, {
      teamProjectContext: projectContext(identities.member, { projectId: PROJECT_BETA }),
    }),
  ),
)
record(
  "team-guest-without-direct-grant",
  false,
  resolveOwnerOsVisibilityCapability(
    readRequest(identities.member, teamResource, {
      teamProjectContext: projectContext(identities.member, { role: "GUEST" }),
    }),
  ),
)
record(
  "company-unapproved-draft",
  false,
  resolveOwnerOsVisibilityCapability(
    readRequest(identities.member, {
      ...companyResource,
      companyPublicationState: "PRIVATE_DRAFT",
    }),
  ),
)
record(
  "company-proposed-not-approved",
  false,
  resolveOwnerOsVisibilityCapability(
    readRequest(identities.member, {
      ...companyResource,
      companyPublicationState: "PROPOSED",
    }),
  ),
)
record(
  "company-other-workspace-membership",
  false,
  resolveOwnerOsVisibilityCapability(
    readRequest(identities.member, companyResource, {
      companyWorkspaceContext: workspaceContext(identities.member, "MEMBER", WORKSPACE_BETA),
    }),
  ),
)
record(
  "c-level-without-clearance",
  false,
  resolveOwnerOsVisibilityCapability(readRequest(identities.member, cLevelResource)),
)
record(
  "c-level-revoked-clearance",
  false,
  resolveOwnerOsVisibilityCapability(
    readRequest(identities.member, cLevelResource, {
      cLevelClearance: {
        profileId: PROFILE_MEMBER,
        workspaceId: WORKSPACE_ALPHA,
        status: "REVOKED",
        grantedByAuthority: "COMPANY_OWNER",
      },
    }),
  ),
)
record(
  "c-level-clearance-for-other-profile",
  false,
  resolveOwnerOsVisibilityCapability(
    readRequest(identities.member, cLevelResource, {
      cLevelClearance: {
        profileId: PROFILE_OUTSIDER,
        workspaceId: WORKSPACE_ALPHA,
        status: "ACTIVE",
        grantedByAuthority: "COMPANY_OWNER",
      },
    }),
  ),
)
record(
  "c-level-clearance-for-other-workspace",
  false,
  resolveOwnerOsVisibilityCapability(
    readRequest(identities.member, cLevelResource, {
      cLevelClearance: {
        profileId: PROFILE_MEMBER,
        workspaceId: WORKSPACE_BETA,
        status: "ACTIVE",
        grantedByAuthority: "COMPANY_OWNER",
      },
    }),
  ),
)
record(
  "external-client-disabled",
  false,
  resolveOwnerOsVisibilityCapability(
    readRequest(identities.owner, { ...companyResource, visibility: "EXTERNAL_CLIENT" }),
  ),
)
record(
  "archived-resource-unavailable",
  false,
  resolveOwnerOsVisibilityCapability(
    readRequest(identities.owner, { ...personalResource, state: "ARCHIVED" }),
  ),
)
record(
  "deleted-resource-unavailable",
  false,
  resolveOwnerOsVisibilityCapability(
    readRequest(identities.owner, { ...personalResource, state: "DELETED" }),
  ),
)

record("derived-personal-exact-scope", true, resolveOwnerOsDerivedVisibility(derived([personalScope], personalScope)))
record("derived-team-exact-scope", true, resolveOwnerOsDerivedVisibility(derived([teamScope], teamScope)))
record("derived-company-exact-scope", true, resolveOwnerOsDerivedVisibility(derived([companyScope], companyScope)))
record("derived-c-level-exact-scope", true, resolveOwnerOsDerivedVisibility(derived([cLevelScope], cLevelScope)))
record("derived-zero-source", false, resolveOwnerOsDerivedVisibility(derived([], personalScope)))
record(
  "derived-mixed-scope",
  false,
  resolveOwnerOsDerivedVisibility(derived([personalScope, teamScope], teamScope)),
)
record(
  "derived-personal-to-company-broader-scope",
  false,
  resolveOwnerOsDerivedVisibility(derived([personalScope], companyScope)),
)
record(
  "derived-c-level-to-company-declassification",
  false,
  resolveOwnerOsDerivedVisibility(derived([cLevelScope], companyScope)),
)
record(
  "derived-cross-project-team-scope",
  false,
  resolveOwnerOsDerivedVisibility(
    derived([teamScope], { ...teamScope, projectId: PROJECT_BETA }),
  ),
)

record(
  "member-proposes-company-publication",
  true,
  resolveOwnerOsVisibilityAdminAction(
    adminRequest(identities.member, "MEMBER", "PROPOSE_COMPANY_PUBLICATION"),
  ),
)
record(
  "guest-cannot-propose-company-publication",
  false,
  resolveOwnerOsVisibilityAdminAction(
    adminRequest(identities.member, "GUEST", "PROPOSE_COMPANY_PUBLICATION"),
  ),
)
record(
  "owner-approves-company-publication",
  true,
  resolveOwnerOsVisibilityAdminAction(
    adminRequest(identities.owner, "OWNER", "APPROVE_COMPANY_PUBLICATION"),
  ),
)
record(
  "member-cannot-approve-company-publication",
  false,
  resolveOwnerOsVisibilityAdminAction(
    adminRequest(identities.member, "MEMBER", "APPROVE_COMPANY_PUBLICATION"),
  ),
)
record(
  "admin-approval-requires-human-reference",
  false,
  resolveOwnerOsVisibilityAdminAction(
    adminRequest(identities.member, "ADMIN", "APPROVE_COMPANY_PUBLICATION", {
      humanApprovalRef: null,
    }),
  ),
)
record(
  "owner-grants-c-level-clearance",
  true,
  resolveOwnerOsVisibilityAdminAction(
    adminRequest(identities.owner, "OWNER", "GRANT_C_LEVEL_CLEARANCE"),
  ),
)
record(
  "designated-admin-grants-c-level-clearance",
  true,
  resolveOwnerOsVisibilityAdminAction(
    adminRequest(identities.member, "ADMIN", "GRANT_C_LEVEL_CLEARANCE", {
      designatedCLevelAdministrator: true,
    }),
  ),
)
record(
  "non-designated-admin-cannot-grant-clearance",
  false,
  resolveOwnerOsVisibilityAdminAction(
    adminRequest(identities.member, "ADMIN", "GRANT_C_LEVEL_CLEARANCE"),
  ),
)
record(
  "designated-member-still-cannot-grant-clearance",
  false,
  resolveOwnerOsVisibilityAdminAction(
    adminRequest(identities.member, "MEMBER", "GRANT_C_LEVEL_CLEARANCE", {
      designatedCLevelAdministrator: true,
    }),
  ),
)
record(
  "last-active-owner-cannot-be-revoked",
  false,
  resolveOwnerOsVisibilityAdminAction(
    adminRequest(identities.owner, "OWNER", "REVOKE_C_LEVEL_CLEARANCE", {
      targetIsLastActiveOwner: true,
    }),
  ),
)

const safeDto = toOwnerOsVisibilityCapabilityDecisionDto(
  resolveOwnerOsVisibilityCapability(readRequest(identities.member, personalResource)),
)
assert.equal(safeDto.decision, "DENY")
assert.equal(safeDto.code, "not_found_or_forbidden")
for (const forbiddenKey of ["profileId", "personalWorkspaceId", "workspaceId", "projectId", "resourceId"]) {
  assert.equal(forbiddenKey in safeDto, false, `safe DTO must omit ${forbiddenKey}`)
}

assert.equal(OWNEROS_VISIBILITY_RUNTIME_BOUNDARY.prismaSchemaEdited, false)
assert.equal(OWNEROS_VISIBILITY_RUNTIME_BOUNDARY.migrationApplied, false)
assert.equal(OWNEROS_VISIBILITY_RUNTIME_BOUNDARY.permissionWriteAllowed, false)
assert.equal(OWNEROS_VISIBILITY_RUNTIME_BOUNDARY.publicOutputAllowed, false)
assert.equal(OWNEROS_VISIBILITY_RUNTIME_BOUNDARY.externalRegisterable, false)
assert.equal(OWNEROS_VISIBILITY_DECLASSIFICATION_POLICY.runtimeAllowed, false)
assert.equal(OWNEROS_VISIBILITY_NANDA_POSTURE.externalRegisterable, false)
assert.equal(OWNEROS_VISIBILITY_NANDA_POSTURE.endpoints.length, 0)

const expectedCaseCount = 48
assert.equal(cases.length, expectedCaseCount)

const proof = {
      taskId: OWNEROS_VISIBILITY_CAPABILITY_TASK_ID,
      status: "PASS_VISIBILITY_CAPABILITY_CONTRACT_FIXTURE_NO_RUNTIME_APPLY",
      caseCount: cases.length,
      positiveCaseCount: cases.filter((item) => item.actual === "ALLOW").length,
      negativeCaseCount: cases.filter((item) => item.actual === "DENY").length,
      cases,
      coverage: {
        actors: ["owner", "company_member", "company_admin", "guest", "outsider"],
        scopes: ["PERSONAL_PRIVATE", "TEAM_PROJECT", "COMPANY_INTERNAL", "C_LEVEL", "EXTERNAL_CLIENT"],
        operations: ["READ", "SEARCH", "AI_RETRIEVE", "SIGNED_DOWNLOAD", "DERIVE"],
        crossScopeNegativeProof: true,
        guessedIdNegativeProof: true,
        publicationAndClearanceAuthorityProof: true,
        derivedOutputNoDeclassificationProof: true,
        uiSafeDecisionDtoProof: true,
      },
      runtimeBoundary: OWNEROS_VISIBILITY_RUNTIME_BOUNDARY,
      declassificationPolicy: OWNEROS_VISIBILITY_DECLASSIFICATION_POLICY,
      nanda: OWNEROS_VISIBILITY_NANDA_POSTURE,
      gateClaims: {
        gateA: false,
        gateB: false,
        gateC: false,
        humanAcceptanceReady: false,
      },
    }

const serializedProof = `${JSON.stringify(proof, null, 2)}\n`
const outputFlagIndex = process.argv.indexOf("--out")
if (outputFlagIndex >= 0) {
  const outputPath = process.argv[outputFlagIndex + 1]
  assert.ok(outputPath, "--out requires a path")
  const absoluteOutputPath = resolve(outputPath)
  mkdirSync(dirname(absoluteOutputPath), { recursive: true })
  writeFileSync(absoluteOutputPath, serializedProof, "utf8")
}

process.stdout.write(serializedProof)
