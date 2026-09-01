import assert from "node:assert/strict"
import { writeFile } from "node:fs/promises"
import { resolve } from "node:path"

import type {
  OwnerOsCompanyOwnerPathLoadResult,
  OwnerOsCompanyOwnerPathRecord,
  OwnerOsCoreModuleConvergenceDependencies,
  OwnerOsResearchOwnerPathLoadResult,
  OwnerOsResearchOwnerPathRecord,
} from "../src/lib/contracts/owneros-core-module-convergence.contract"
import {
  OwnerOsCoreModuleConvergenceUnauthorizedError,
  createDisabledCompanyOwnerPathLoader,
  createDisabledResearchOwnerPathLoader,
  createExistingWorkOwnerPathLoader,
  createOwnerOsCoreModuleConvergenceOrchestrator,
} from "../src/lib/services/owneros-core-module-convergence.service"
import type { WorkspaceProjectIndexDto } from "../src/types/workspace-project-index"

const NOW = new Date("2026-09-01T07:15:00.000Z")
const OWNER_ID = "profile-owner-241"
const OTHER_PROFILE_ID = "profile-other-241"
const PERSONAL_WORKSPACE_ID = "workspace-personal-241"
const TEAM_WORKSPACE_ID = "workspace-team-241"
const COMPANY_WORKSPACE_ID = "workspace-company-241"
const PROJECT_ID = "project-work-241"

type ProofCase = {
  id: string
  status: "PASS"
  expected: string
}

const proofCases: ProofCase[] = []

async function proofCase(
  id: string,
  expected: string,
  run: () => Promise<void> | void,
) {
  await run()
  proofCases.push({ id, status: "PASS", expected })
}

function workFixture(
  overrides: Partial<WorkspaceProjectIndexDto> = {},
): WorkspaceProjectIndexDto {
  const workspace = {
    id: TEAM_WORKSPACE_ID,
    name: "WORK_SECRET_WORKSPACE_NAME",
    type: "TEAM" as const,
    role: "OWNER" as const,
    memberCount: 2,
    projectCount: 1,
    isSelected: true,
    capability: {
      decision: "ALLOW" as const,
      role: "OWNER" as const,
      authorizedReadCapabilities: [
        "workspace.read" as const,
        "workspace.projects.list" as const,
      ],
      runtimeMode: "READ_ONLY" as const,
      canCreateProject: false as const,
    },
  }

  return {
    source: "team_membership",
    state: "ready",
    selectionResolution: "verified",
    notice: null,
    selectedWorkspaceId: TEAM_WORKSPACE_ID,
    selectedWorkspace: workspace,
    workspaces: [workspace],
    projects: [
      {
        project: {
          id: PROJECT_ID,
          name: "WORK_SECRET_PROJECT_TITLE",
          description: "WORK_SECRET_PROJECT_BODY",
          status: "active",
          phase: "execution",
          health: "good",
          visibility: "internal",
          tasksDone: 1,
          tasksTotal: 2,
          createdAt: NOW.toISOString(),
          updatedAt: NOW.toISOString(),
        },
        workspaceId: TEAM_WORKSPACE_ID,
        workspaceType: "TEAM",
        workspaceRole: "OWNER",
        projectRole: "MANAGER",
        accessSource: "workspace_manager",
        capability: {
          decision: "ALLOW",
          workspaceRole: "OWNER",
          projectRole: "MANAGER",
          accessSource: "workspace_manager",
          authorizedReadCapabilities: ["project.read"],
          runtimeMode: "READ_ONLY",
          canRead: true,
          canCreateFeedback: false,
          canWriteContent: false,
          canManageAccess: false,
          canTransfer: false,
        },
        detailHref: `/work/${PROJECT_ID}`,
        isReadOnly: true,
      },
    ],
    teamWorkspaceCreation: { available: false, code: "unavailable" },
    canUseLegacyPersonalWrites: false,
    ...overrides,
  }
}

function emptyWorkFixture(): WorkspaceProjectIndexDto {
  const base = workFixture()
  return {
    ...base,
    state: "empty",
    selectedWorkspace: base.selectedWorkspace
      ? { ...base.selectedWorkspace, projectCount: 0 }
      : null,
    workspaces: base.workspaces.map((workspace) => ({
      ...workspace,
      projectCount: 0,
    })),
    projects: [],
  }
}

function unavailableWorkFixture(
  state: "unavailable" | "not_found_or_forbidden" = "unavailable",
): WorkspaceProjectIndexDto {
  return {
    source: state === "unavailable" ? "unavailable" : "team_membership",
    state,
    selectionResolution: "unavailable",
    notice: state === "unavailable" ? "workspace_data_unavailable" : null,
    selectedWorkspaceId: null,
    selectedWorkspace: null,
    workspaces: [],
    projects: [],
    teamWorkspaceCreation: { available: false, code: "unavailable" },
    canUseLegacyPersonalWrites: false,
  }
}

function researchRecord(
  ownerProfileId = OWNER_ID,
): OwnerOsResearchOwnerPathRecord {
  return {
    ownerProfileId,
    row: {
      id: "research-thread-241",
      title: "RESEARCH_SECRET_TITLE",
      description: "RESEARCH_SECRET_BODY",
      status: "EXPLORING",
      keywords: ["RESEARCH_SECRET_KEYWORD"],
      disciplines: ["systems"],
      regions: ["private"],
      methodType: "proof",
      mainResearchQuestion: "RESEARCH_SECRET_QUESTION",
      workLinkage: PROJECT_ID,
      createdAt: NOW,
      updatedAt: NOW,
      _count: { sources: 2, concepts: 1, writingProjects: 1 },
    },
  }
}

function readyResearchFixture(
  records: readonly OwnerOsResearchOwnerPathRecord[] = [researchRecord()],
): OwnerOsResearchOwnerPathLoadResult {
  return {
    state: records.length > 0 ? "ready" : "empty",
    source: "research_selected_field_mapper",
    dataMode: "disposable_fixture",
    records,
  }
}

function companyContext(profileId = OWNER_ID, workspaceId = COMPANY_WORKSPACE_ID) {
  return {
    identity: { profileId },
    workspace: {
      id: workspaceId,
      status: "ACTIVE" as const,
      defaultProjectRole: "VIEWER" as const,
    },
    membership: {
      id: `membership-${profileId}-${workspaceId}`,
      workspaceId,
      profileId,
      role: "OWNER" as const,
      status: "ACTIVE" as const,
    },
  }
}

function personalCompanyRecord(
  ownerProfileId = OWNER_ID,
): OwnerOsCompanyOwnerPathRecord {
  return {
    resource: {
      resourceId: "company-private-241",
      resourceType: "company_record",
      visibility: "PERSONAL_PRIVATE",
      state: "ACTIVE",
      ownerProfileId,
      personalWorkspaceId: PERSONAL_WORKSPACE_ID,
      workspaceId: null,
      projectId: null,
      companyPublicationState: "NOT_APPLICABLE",
    },
    companyWorkspaceContext: null,
    cLevelClearance: null,
    sourceBody: "COMPANY_SECRET_PRIVATE_BODY",
  }
}

function internalCompanyRecord(
  publicationState: "PRIVATE_DRAFT" | "PROPOSED" | "APPROVED" = "APPROVED",
  context = companyContext(),
): OwnerOsCompanyOwnerPathRecord {
  return {
    resource: {
      resourceId: "company-internal-241",
      resourceType: "company_record",
      visibility: "COMPANY_INTERNAL",
      state: "ACTIVE",
      ownerProfileId: null,
      personalWorkspaceId: null,
      workspaceId: COMPANY_WORKSPACE_ID,
      projectId: null,
      companyPublicationState: publicationState,
    },
    companyWorkspaceContext: context,
    cLevelClearance: null,
    sourceBody: "COMPANY_SECRET_SHARED_BODY",
  }
}

function cLevelCompanyRecord(
  clearance: OwnerOsCompanyOwnerPathRecord["cLevelClearance"] = {
    profileId: OWNER_ID,
    workspaceId: COMPANY_WORKSPACE_ID,
    status: "ACTIVE",
    grantedByAuthority: "COMPANY_OWNER",
  },
): OwnerOsCompanyOwnerPathRecord {
  return {
    resource: {
      resourceId: "company-clevel-241",
      resourceType: "company_record",
      visibility: "C_LEVEL",
      state: "ACTIVE",
      ownerProfileId: null,
      personalWorkspaceId: null,
      workspaceId: COMPANY_WORKSPACE_ID,
      projectId: null,
      companyPublicationState: "APPROVED",
    },
    companyWorkspaceContext: companyContext(),
    cLevelClearance: clearance,
    sourceBody: "COMPANY_SECRET_CLEVEL_BODY",
  }
}

function readyCompanyFixture(
  records: readonly OwnerOsCompanyOwnerPathRecord[] = [personalCompanyRecord()],
): OwnerOsCompanyOwnerPathLoadResult {
  return {
    state: records.length > 0 ? "ready" : "empty",
    source: "company_visibility_capability",
    dataMode: "disposable_fixture",
    personalWorkspaceId: PERSONAL_WORKSPACE_ID,
    records,
  }
}

function dependencies(
  overrides: Partial<OwnerOsCoreModuleConvergenceDependencies> = {},
): OwnerOsCoreModuleConvergenceDependencies {
  return {
    executionMode: "disposable_fixture",
    resolveUser: async () => ({ id: OWNER_ID }),
    loadWork: async () => workFixture(),
    loadResearch: async () => readyResearchFixture(),
    loadCompany: async () => readyCompanyFixture(),
    now: () => NOW,
    ...overrides,
  }
}

function text(result: unknown) {
  return JSON.stringify(result)
}

async function main() {
  await proofCase(
    "honest-default-shape-is-partial-not-mock-success",
    "Work is ready while disabled Research and Company remain explicit unavailable states.",
    async () => {
      const run = createOwnerOsCoreModuleConvergenceOrchestrator(
        dependencies({
          executionMode: "protected_runtime_composition",
          loadResearch: createDisabledResearchOwnerPathLoader(),
          loadCompany: createDisabledCompanyOwnerPathLoader(),
        }),
      )
      const result = await run()
      assert.equal(result.status, "partial")
      assert.equal(result.modules.work.state, "ready")
      assert.equal(result.modules.work.dataMode, "db_backed_service")
      assert.equal(result.modules.research.state, "unavailable")
      assert.equal(result.modules.company.state, "unavailable")
      assert.equal(result.mockFallbackUsed, false)
    },
  )

  await proofCase(
    "one-request-authorizes-all-three-fixtures",
    "One protected request resolves Work, Research and Company through their own authorization/mapper boundaries.",
    async () => {
      const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
        dependencies({
          loadCompany: async () =>
            readyCompanyFixture([
              personalCompanyRecord(),
              internalCompanyRecord(),
              cLevelCompanyRecord(),
            ]),
        }),
      )()
      assert.equal(result.status, "ready")
      assert.equal(result.readyModuleCount, 3)
      assert.equal(result.modules.work.itemCount, 1)
      assert.equal(result.modules.research.itemCount, 1)
      assert.equal(result.modules.company.itemCount, 3)
    },
  )

  await proofCase(
    "authorized-empty-is-not-unavailable",
    "Authorized empty module states remain distinct from missing persistence.",
    async () => {
      const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
        dependencies({
          loadWork: async () => emptyWorkFixture(),
          loadResearch: async () => readyResearchFixture([]),
          loadCompany: async () => readyCompanyFixture([]),
        }),
      )()
      assert.equal(result.status, "ready")
      assert.deepEqual(
        Object.values(result.modules).map((module) => module.state),
        ["empty", "empty", "empty"],
      )
    },
  )

  await proofCase(
    "existing-work-service-adapter-forwards-server-identity",
    "The actual Work adapter accepts only the server-derived profile and requested workspace preference.",
    async () => {
      let received: readonly [string, string | null | undefined] | null = null
      const loader = createExistingWorkOwnerPathLoader(async (profileId, workspaceId) => {
        received = [profileId, workspaceId]
        return workFixture()
      })
      await loader({ profileId: OWNER_ID, requestedWorkspaceId: TEAM_WORKSPACE_ID })
      assert.deepEqual(received, [OWNER_ID, TEAM_WORKSPACE_ID])
    },
  )

  await proofCase("work-unavailable-stays-unavailable", "Work service unavailability never becomes an empty or mock-success result.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({ loadWork: async () => unavailableWorkFixture() }),
    )()
    assert.equal(result.modules.work.state, "unavailable")
    assert.equal(result.modules.work.itemCount, 0)
  })

  await proofCase("work-cross-owner-denial-coalesces", "A Work service not-found/forbidden result does not expose a project or workspace.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({
        loadWork: async () => unavailableWorkFixture("not_found_or_forbidden"),
      }),
    )()
    assert.equal(result.modules.work.state, "not_found_or_forbidden")
    assert.deepEqual(result.modules.work.opaqueRecordRefs, [])
  })

  await proofCase("work-invalid-project-capability-fails-closed", "A malformed Work DTO cannot bypass its read-capability snapshot.", async () => {
    const loaded = workFixture()
    loaded.projects[0].capability.decision = "DENY" as "ALLOW"
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({ loadWork: async () => loaded }),
    )()
    assert.equal(result.modules.work.state, "not_found_or_forbidden")
  })

  await proofCase("work-invalid-workspace-link-fails-closed", "A project referring to an unreturned workspace is denied.", async () => {
    const loaded = workFixture()
    loaded.projects[0].workspaceId = "workspace-guessed-241"
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({ loadWork: async () => loaded }),
    )()
    assert.equal(result.modules.work.state, "not_found_or_forbidden")
  })

  await proofCase("work-service-failure-is-safe", "Work adapter exceptions become failure-safe without raw error text.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({ loadWork: async () => { throw new Error("WORK_PROVIDER_SECRET") } }),
    )()
    assert.equal(result.modules.work.state, "failure_safe")
    assert.doesNotMatch(text(result), /WORK_PROVIDER_SECRET/)
  })

  await proofCase("research-mapper-positive", "Owner-scoped Research rows pass through the existing selected-field mapper and return only opaque refs/counts.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(dependencies())()
    assert.equal(result.modules.research.state, "ready")
    assert.equal(result.modules.research.itemCount, 1)
    assert.match(result.modules.research.opaqueRecordRefs[0] ?? "", /^research_[a-f0-9]{24}$/)
  })

  await proofCase("research-cross-owner-denied", "A Research row whose owner scope differs is coalesced before mapper output.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({
        loadResearch: async () => readyResearchFixture([researchRecord(OTHER_PROFILE_ID)]),
      }),
    )()
    assert.equal(result.modules.research.state, "not_found_or_forbidden")
    assert.deepEqual(result.modules.research.opaqueRecordRefs, [])
  })

  await proofCase("research-explicit-denial-stays-denied", "Research repository denial remains generic.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({
        loadResearch: async () => ({
          state: "not_found_or_forbidden",
          source: "research_selected_field_mapper",
          dataMode: "disposable_fixture",
          records: [],
        }),
      }),
    )()
    assert.equal(result.modules.research.code, "not_found_or_forbidden")
  })

  await proofCase("research-disabled-live-adapter-stays-unavailable", "The default Research adapter reports its live-read gate instead of returning proof fixture rows.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({ loadResearch: createDisabledResearchOwnerPathLoader() }),
    )()
    assert.equal(result.modules.research.state, "unavailable")
    assert.equal(
      result.modules.research.dataMode,
      "model_and_mapper_ready_live_adapter_disabled",
    )
  })

  await proofCase("research-loader-failure-is-safe", "Research errors do not leak private source fields.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({ loadResearch: async () => { throw new Error("RESEARCH_DB_SECRET") } }),
    )()
    assert.equal(result.modules.research.state, "failure_safe")
    assert.doesNotMatch(text(result), /RESEARCH_DB_SECRET/)
  })

  await proofCase("company-personal-private-owner-allowed", "Personal Private Company thinking is readable only for the same owner/personal workspace.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(dependencies())()
    assert.equal(result.modules.company.state, "ready")
  })

  await proofCase("company-internal-approved-member-allowed", "Approved Company Internal knowledge is readable for an active company member.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({ loadCompany: async () => readyCompanyFixture([internalCompanyRecord()]) }),
    )()
    assert.equal(result.modules.company.state, "ready")
  })

  await proofCase("company-clevel-active-clearance-allowed", "C-level knowledge requires an active matching clearance.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({ loadCompany: async () => readyCompanyFixture([cLevelCompanyRecord()]) }),
    )()
    assert.equal(result.modules.company.state, "ready")
  })

  await proofCase("company-personal-cross-owner-denied", "Cross-owner private Company thinking is denied without body/source leakage.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({
        loadCompany: async () => readyCompanyFixture([personalCompanyRecord(OTHER_PROFILE_ID)]),
      }),
    )()
    assert.equal(result.modules.company.state, "not_found_or_forbidden")
    assert.doesNotMatch(text(result), /COMPANY_SECRET_PRIVATE_BODY/)
  })

  await proofCase("company-private-draft-not-shared", "A Company Internal private draft is not treated as approved shared knowledge.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({
        loadCompany: async () => readyCompanyFixture([internalCompanyRecord("PRIVATE_DRAFT")]),
      }),
    )()
    assert.equal(result.modules.company.state, "not_found_or_forbidden")
  })

  await proofCase("company-proposed-not-shared", "A proposed Company record still fails the approved-publication read gate.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({
        loadCompany: async () => readyCompanyFixture([internalCompanyRecord("PROPOSED")]),
      }),
    )()
    assert.equal(result.modules.company.state, "not_found_or_forbidden")
  })

  await proofCase("company-missing-membership-denied", "Company Internal data stops when server-loaded membership is absent.", async () => {
    const record = internalCompanyRecord()
    record.companyWorkspaceContext = null
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({ loadCompany: async () => readyCompanyFixture([record]) }),
    )()
    assert.equal(result.modules.company.state, "not_found_or_forbidden")
  })

  await proofCase("company-cross-profile-membership-denied", "A membership for another profile cannot authorize Company data.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({
        loadCompany: async () =>
          readyCompanyFixture([
            internalCompanyRecord("APPROVED", companyContext(OTHER_PROFILE_ID)),
          ]),
      }),
    )()
    assert.equal(result.modules.company.state, "not_found_or_forbidden")
  })

  await proofCase("company-cross-workspace-membership-denied", "A membership in another workspace cannot authorize Company data.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({
        loadCompany: async () =>
          readyCompanyFixture([
            internalCompanyRecord("APPROVED", companyContext(OWNER_ID, "workspace-other-241")),
          ]),
      }),
    )()
    assert.equal(result.modules.company.state, "not_found_or_forbidden")
  })

  await proofCase("company-clevel-missing-clearance-denied", "C-level content stops without clearance.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({ loadCompany: async () => readyCompanyFixture([cLevelCompanyRecord(null)]) }),
    )()
    assert.equal(result.modules.company.state, "not_found_or_forbidden")
  })

  await proofCase("company-clevel-revoked-clearance-denied", "Revoked C-level clearance cannot read.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({
        loadCompany: async () =>
          readyCompanyFixture([
            cLevelCompanyRecord({
              profileId: OWNER_ID,
              workspaceId: COMPANY_WORKSPACE_ID,
              status: "REVOKED",
              grantedByAuthority: "COMPANY_OWNER",
            }),
          ]),
      }),
    )()
    assert.equal(result.modules.company.state, "not_found_or_forbidden")
  })

  await proofCase("company-clevel-other-profile-denied", "Another profile's active clearance cannot be replayed.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({
        loadCompany: async () =>
          readyCompanyFixture([
            cLevelCompanyRecord({
              profileId: OTHER_PROFILE_ID,
              workspaceId: COMPANY_WORKSPACE_ID,
              status: "ACTIVE",
              grantedByAuthority: "COMPANY_OWNER",
            }),
          ]),
      }),
    )()
    assert.equal(result.modules.company.state, "not_found_or_forbidden")
  })

  await proofCase("company-clevel-other-workspace-denied", "A clearance for another workspace cannot authorize this Company record.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({
        loadCompany: async () =>
          readyCompanyFixture([
            cLevelCompanyRecord({
              profileId: OWNER_ID,
              workspaceId: "workspace-other-241",
              status: "ACTIVE",
              grantedByAuthority: "COMPANY_OWNER",
            }),
          ]),
      }),
    )()
    assert.equal(result.modules.company.state, "not_found_or_forbidden")
  })

  await proofCase("company-archived-record-denied", "Archived Company data is not returned through the active owner path.", async () => {
    const record = internalCompanyRecord()
    record.resource.state = "ARCHIVED"
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({ loadCompany: async () => readyCompanyFixture([record]) }),
    )()
    assert.equal(result.modules.company.state, "not_found_or_forbidden")
  })

  await proofCase("company-external-client-disabled", "External Client visibility is excluded from the internal convergence path.", async () => {
    const record = internalCompanyRecord()
    record.resource.visibility = "EXTERNAL_CLIENT"
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({ loadCompany: async () => readyCompanyFixture([record]) }),
    )()
    assert.equal(result.modules.company.state, "not_found_or_forbidden")
  })

  await proofCase("company-disabled-persistence-stays-unavailable", "The default Company loader does not reuse page mock records.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({ loadCompany: createDisabledCompanyOwnerPathLoader() }),
    )()
    assert.equal(result.modules.company.state, "unavailable")
    assert.equal(result.modules.company.dataMode, "no_formal_persistence")
  })

  await proofCase("company-loader-failure-is-safe", "Company repository failures do not expose source bodies or raw errors.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({ loadCompany: async () => { throw new Error("COMPANY_DB_SECRET") } }),
    )()
    assert.equal(result.modules.company.state, "failure_safe")
    assert.doesNotMatch(text(result), /COMPANY_DB_SECRET/)
  })

  await proofCase("auth-failure-stops-all-loaders", "Authentication failure stops before every module loader.", async () => {
    let loaderCalls = 0
    const run = createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({
        resolveUser: async () => { throw new Error("unauthenticated") },
        loadWork: async () => { loaderCalls += 1; return workFixture() },
        loadResearch: async () => { loaderCalls += 1; return readyResearchFixture() },
        loadCompany: async () => { loaderCalls += 1; return readyCompanyFixture() },
      }),
    )
    await assert.rejects(run(), OwnerOsCoreModuleConvergenceUnauthorizedError)
    assert.equal(loaderCalls, 0)
  })

  await proofCase("empty-auth-profile-stops-all-loaders", "An empty identity is not accepted as an owner scope.", async () => {
    let loaderCalls = 0
    const run = createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({
        resolveUser: async () => ({ id: "  " }),
        loadWork: async () => { loaderCalls += 1; return workFixture() },
      }),
    )
    await assert.rejects(run(), OwnerOsCoreModuleConvergenceUnauthorizedError)
    assert.equal(loaderCalls, 0)
  })

  await proofCase("guessed-workspace-preference-not-exposed", "A caller workspace preference is passed only to Work and never echoed in the convergence DTO.", async () => {
    const guessed = "WORKSPACE_GUESSED_SECRET_241"
    let received: string | null = null
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({
        loadWork: async ({ requestedWorkspaceId }) => {
          received = requestedWorkspaceId
          return unavailableWorkFixture("not_found_or_forbidden")
        },
      }),
    )({ requestedWorkWorkspaceId: ` ${guessed} ` })
    assert.equal(received, guessed)
    assert.doesNotMatch(text(result), new RegExp(guessed))
  })

  await proofCase("module-failure-does-not-upgrade-overall-state", "A failure in one module yields partial convergence, never ready.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({ loadCompany: async () => { throw new Error("failure") } }),
    )()
    assert.equal(result.status, "partial")
    assert.equal(result.readyModuleCount, 2)
    assert.equal(result.unavailableModuleCount, 1)
  })

  await proofCase("all-unavailable-is-unavailable", "Three unavailable modules cannot be represented as a usable owner path.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({
        loadWork: async () => unavailableWorkFixture(),
        loadResearch: createDisabledResearchOwnerPathLoader(),
        loadCompany: createDisabledCompanyOwnerPathLoader(),
      }),
    )()
    assert.equal(result.status, "unavailable")
    assert.equal(result.readyModuleCount, 0)
  })

  await proofCase("all-denied-is-blocked", "Denied module paths produce a blocked overall result.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({
        loadWork: async () => unavailableWorkFixture("not_found_or_forbidden"),
        loadResearch: async () => ({
          state: "not_found_or_forbidden",
          source: "research_selected_field_mapper",
          dataMode: "disposable_fixture",
          records: [],
        }),
        loadCompany: async () => ({
          state: "not_found_or_forbidden",
          source: "company_visibility_capability",
          dataMode: "disposable_fixture",
          personalWorkspaceId: null,
          records: [],
        }),
      }),
    )()
    assert.equal(result.status, "blocked")
    assert.equal(result.blockedModuleCount, 3)
  })

  await proofCase("no-private-content-or-raw-identity-in-success", "Success exposes counts and opaque refs, not Work/Research/Company content or raw Profile ids.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(
      dependencies({
        loadCompany: async () =>
          readyCompanyFixture([
            personalCompanyRecord(),
            internalCompanyRecord(),
            cLevelCompanyRecord(),
          ]),
      }),
    )()
    const serialized = text(result)
    for (const forbidden of [
      "WORK_SECRET_WORKSPACE_NAME",
      "WORK_SECRET_PROJECT_TITLE",
      "WORK_SECRET_PROJECT_BODY",
      "RESEARCH_SECRET_TITLE",
      "RESEARCH_SECRET_BODY",
      "RESEARCH_SECRET_KEYWORD",
      "RESEARCH_SECRET_QUESTION",
      "COMPANY_SECRET_PRIVATE_BODY",
      "COMPANY_SECRET_SHARED_BODY",
      "COMPANY_SECRET_CLEVEL_BODY",
      OWNER_ID,
      OTHER_PROFILE_ID,
      PERSONAL_WORKSPACE_ID,
      TEAM_WORKSPACE_ID,
      COMPANY_WORKSPACE_ID,
      PROJECT_ID,
    ]) {
      assert.equal(serialized.includes(forbidden), false, forbidden)
    }
  })

  await proofCase("audit-envelope-is-no-secret", "Audit records only opaque identity/request refs and module decisions.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(dependencies())()
    assert.match(result.audit.identityRef, /^identity_[a-f0-9]{24}$/)
    assert.match(result.audit.requestRef, /^request_[a-f0-9]{24}$/)
    assert.equal(result.audit.rawIdentityStored, false)
    assert.equal(result.audit.sourceBodyStored, false)
    assert.equal(result.audit.providerSecretStored, false)
  })

  await proofCase("runtime-safety-flags-remain-disabled", "The convergence result cannot claim provider, write, public, external DB or registration capability.", async () => {
    const result = await createOwnerOsCoreModuleConvergenceOrchestrator(dependencies())()
    assert.equal(result.configuredDatabaseWrite, false)
    assert.equal(result.providerCall, false)
    assert.equal(result.publicOutput, false)
    assert.equal(result.externalAgentDatabaseAccess, false)
    assert.equal(result.externalRegisterable, false)
  })

  const output = {
    taskId: "OWNEROS-008",
    status: "PASS_PROTECTED_CORE_MODULE_CONVERGENCE_FIXTURE",
    generatedAt: NOW.toISOString(),
    caseCount: proofCases.length,
    positiveCaseCount: proofCases.filter((item) =>
      [
        "honest-default-shape-is-partial-not-mock-success",
        "one-request-authorizes-all-three-fixtures",
        "authorized-empty-is-not-unavailable",
        "existing-work-service-adapter-forwards-server-identity",
        "research-mapper-positive",
        "company-personal-private-owner-allowed",
        "company-internal-approved-member-allowed",
        "company-clevel-active-clearance-allowed",
        "audit-envelope-is-no-secret",
        "runtime-safety-flags-remain-disabled",
      ].includes(item.id),
    ).length,
    negativeCaseCount: proofCases.filter((item) =>
      ![
        "honest-default-shape-is-partial-not-mock-success",
        "one-request-authorizes-all-three-fixtures",
        "authorized-empty-is-not-unavailable",
        "existing-work-service-adapter-forwards-server-identity",
        "research-mapper-positive",
        "company-personal-private-owner-allowed",
        "company-internal-approved-member-allowed",
        "company-clevel-active-clearance-allowed",
        "audit-envelope-is-no-secret",
        "runtime-safety-flags-remain-disabled",
      ].includes(item.id),
    ).length,
    cases: proofCases,
    coverage: {
      workExistingServiceAdapter: true,
      researchExistingSelectedFieldMapper: true,
      companyExistingVisibilityCapability: true,
      defaultResearchUnavailableNoMock: true,
      defaultCompanyUnavailableNoMock: true,
      oneRequestThreeModuleFixture: true,
      crossOwnerAndWorkspaceNegatives: true,
      companyPrivateSharedAndCLevelNegatives: true,
      authBeforeModuleLoaders: true,
      noBodySourceIdentityLeak: true,
    },
    runtime: {
      configuredDatabaseReadPerformedByProof: false,
      configuredDatabaseWrite: false,
      schemaOrMigrationChange: false,
      routeOrServerAction: false,
      productUiChanged: false,
      providerCall: false,
      deployment: false,
      publicOutput: false,
      externalAgentDatabaseAccess: false,
      externalRegisterable: false,
    },
    gates: {
      gateA4Achieved: false,
      gateA8Achieved: false,
      gateB3Achieved: false,
      gateC4Achieved: false,
      humanAcceptanceReady: false,
      gmailSendAttempted: false,
    },
  }

  const outIndex = process.argv.indexOf("--out")
  if (outIndex >= 0) {
    const outPath = process.argv[outIndex + 1]
    assert.ok(outPath, "--out requires a path")
    await writeFile(resolve(outPath), `${JSON.stringify(output, null, 2)}\n`, "utf8")
  }

  process.stdout.write(`${JSON.stringify(output, null, 2)}\n`)
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`)
  process.exitCode = 1
})

