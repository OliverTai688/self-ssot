export const OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_TASK_ID = "OWNEROS-005A" as const

export const OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_MODE =
  "protected_personal_private_disposable_agent_learning" as const

export const OWNER_AI_WORK_DESKTOP_CORE_AGENT_PROFILES = [
  {
    label: "ProductManagerAgent",
    agentUrn: "urn:agent:personal-os:ProductManagerAgent",
    productRole: "general_coordinator_ai",
    module: "product",
  },
  {
    label: "IngestionAgent",
    agentUrn: "urn:agent:personal-os:IngestionAgent",
    productRole: "file_organization_ai",
    module: "ai-input",
  },
  {
    label: "WorkAgent",
    agentUrn: "urn:agent:personal-os:WorkAgent",
    productRole: "work_ai",
    module: "work",
  },
  {
    label: "ResearchAgent",
    agentUrn: "urn:agent:personal-os:ResearchAgent",
    productRole: "research_ai",
    module: "research",
  },
  {
    label: "CompanyAgent",
    agentUrn: "urn:agent:personal-os:CompanyAgent",
    productRole: "company_ai",
    module: "company",
  },
] as const

export type OwnerAIWorkDesktopCoreAgentLabel =
  (typeof OWNER_AI_WORK_DESKTOP_CORE_AGENT_PROFILES)[number]["label"]

export type OwnerAIWorkDesktopAgentLearningEventKind =
  | "completed_work"
  | "thinking"
  | "blocker"
  | "next_action"
  | "correction"
  | "successful_method"

export type OwnerAIWorkDesktopAgentLearningSourceEvent = {
  eventId: string
  agentLabel: OwnerAIWorkDesktopCoreAgentLabel
  occurredAtIso: string
  kind: OwnerAIWorkDesktopAgentLearningEventKind
  statement: string
  sourceRefs: readonly string[]
  patternKey: string | null
  visibility: "personal_private"
  evidenceStatus: "verified"
}

export type OwnerAIWorkDesktopAgentLearningSourceRecord = {
  ownerProfileId: string
  workspaceOwnerProfileId: string
  event: OwnerAIWorkDesktopAgentLearningSourceEvent
}

export type OwnerAIWorkDesktopAgentLearningRepositoryResult =
  | {
      status: "found"
      records: readonly OwnerAIWorkDesktopAgentLearningSourceRecord[]
    }
  | {
      status: "not_found"
    }
  | {
      status: "unavailable"
      reasonCode: "agent_learning_schema_not_approved" | "repository_unavailable"
    }

export type OwnerAIWorkDesktopAgentLearningRepository = {
  mode: "disabled_no_schema" | "fixture_disposable"
  loadPersonalPrivateEvents(input: {
    ownerProfileId: string
    workspaceOwnerProfileId: string
    windowStartIso: string
    windowEndIso: string
  }): Promise<OwnerAIWorkDesktopAgentLearningRepositoryResult>
}

export type OwnerAIWorkDesktopAgentLearningRequest = {
  windowStartIso: string
  windowEndIso: string
  dailyFocusDate: string
}

export type OwnerAIWorkDesktopAgentDiaryLine = {
  eventRef: string
  summary: string
  sourceRefs: readonly string[]
}

export type OwnerAIWorkDesktopAgentDailyDiary = {
  diaryRef: string
  date: string
  agentLabel: OwnerAIWorkDesktopCoreAgentLabel
  agentUrn: string
  productRole: string
  module: string
  completedWork: readonly OwnerAIWorkDesktopAgentDiaryLine[]
  thinking: readonly OwnerAIWorkDesktopAgentDiaryLine[]
  blockers: readonly OwnerAIWorkDesktopAgentDiaryLine[]
  nextActions: readonly OwnerAIWorkDesktopAgentDiaryLine[]
  learningSignalRefs: readonly string[]
  sourceRefs: readonly string[]
  allSourcesVerified: true
  visibility: "personal_private"
}

export type OwnerAIWorkDesktopAgentWeeklyRollup = {
  rollupRef: string
  agentLabel: OwnerAIWorkDesktopCoreAgentLabel
  agentUrn: string
  windowStartIso: string
  windowEndIso: string
  representedDates: readonly string[]
  dailyDiaryRefs: readonly string[]
  completedCount: number
  thinkingCount: number
  blockerCount: number
  nextActionCount: number
  learningSignalCount: number
  sourceRefs: readonly string[]
  visibility: "personal_private"
}

export type OwnerAIWorkDesktopSystemDailyRollup = {
  date: string
  agentDiaryRefs: readonly string[]
  representedAgentLabels: readonly OwnerAIWorkDesktopCoreAgentLabel[]
  completedCount: number
  blockerCount: number
  nextActionCount: number
  sourceRefs: readonly string[]
  visibility: "personal_private"
}

export type OwnerAIWorkDesktopSystemWeeklyRollup = {
  windowStartIso: string
  windowEndIso: string
  agentRollupRefs: readonly string[]
  representedAgentLabels: readonly OwnerAIWorkDesktopCoreAgentLabel[]
  totalDailyDiaries: number
  totalCompleted: number
  totalBlockers: number
  totalNextActions: number
  totalLearningSignals: number
  sourceRefs: readonly string[]
  visibility: "personal_private"
}

export type OwnerAIWorkDesktopLearningCandidateKind = "rule" | "skill"

export type OwnerAIWorkDesktopLearningCandidateStatus =
  | "pending_owner_review"
  | "approved_inactive_fixture"
  | "rejected_fixture"
  | "active_fixture_only"
  | "rolled_back_fixture_only"

export type OwnerAIWorkDesktopLearningCandidate = {
  candidateRef: string
  candidateKind: OwnerAIWorkDesktopLearningCandidateKind
  agentLabel: OwnerAIWorkDesktopCoreAgentLabel
  agentUrn: string
  module: string
  patternRef: string
  summary: string
  version: number
  status: OwnerAIWorkDesktopLearningCandidateStatus
  visibility: "personal_private"
  riskLevel: "LOW" | "MEDIUM"
  targetKind: "operating_rule_candidate" | "skill_template_candidate"
  evidenceEventRefs: readonly string[]
  sourceRefs: readonly string[]
  occurrenceCount: number
  distinctDays: number
  requiresOwnerReview: true
  requiresPassingTests: true
  requiresExplicitGovernanceFileApproval: true
  writesBlocked: true
  fixtureStateOnly: true
  reviewRef: string | null
  activationTestRefs: readonly string[]
  rollbackOfVersion: number | null
}

export type OwnerAIWorkDesktopAgentLearningFailureCode =
  | "invalid_request"
  | "source_records_unavailable"
  | "not_found_or_forbidden"
  | "unsafe_source_records"
  | "incomplete_core_agent_coverage"
  | "agent_learning_schema_not_approved"
  | "repository_unavailable"
  | "repository_failure"

export type OwnerAIWorkDesktopAgentLearningAuditEnvelope = {
  eventRef:
    | "owner-agent-learning.fixture-ready"
    | "owner-agent-learning.blocked"
    | "owner-agent-learning.unavailable"
    | "owner-agent-learning.failed"
  decision: "allow_fixture" | "deny" | "unavailable" | "failure"
  reasonCode: OwnerAIWorkDesktopAgentLearningFailureCode | null
  windowRef: string | null
  recordCount: number
  representedAgentCount: number
  dailyDiaryCount: number
  candidateCount: number
  generatedAt: string
  auditPersisted: false
  identityRedacted: true
  sourceStatementsStoredInAudit: false
  secretStoredInAudit: false
  governanceFilesModified: false
  runtimeRuleChanged: false
}

export type OwnerAIWorkDesktopAgentLearningResult = {
  taskId: typeof OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_TASK_ID
  mode: typeof OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_MODE
  status:
    | "rollups_and_candidates_fixture_ready"
    | "invalid_request"
    | "not_found_or_forbidden"
    | "blocked_unsafe_source"
    | "incomplete_core_agent_coverage"
    | "unavailable_no_persistence"
    | "failure_safe"
  generatedAt: string
  failureCode: OwnerAIWorkDesktopAgentLearningFailureCode | null
  missingCoverage: readonly string[]
  focusDailyDiaries: readonly OwnerAIWorkDesktopAgentDailyDiary[]
  allDailyDiaries: readonly OwnerAIWorkDesktopAgentDailyDiary[]
  weeklyRollups: readonly OwnerAIWorkDesktopAgentWeeklyRollup[]
  systemDailyRollups: readonly OwnerAIWorkDesktopSystemDailyRollup[]
  systemWeeklyRollup: OwnerAIWorkDesktopSystemWeeklyRollup | null
  candidates: readonly OwnerAIWorkDesktopLearningCandidate[]
  audit: OwnerAIWorkDesktopAgentLearningAuditEnvelope
  runtime: typeof OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_RUNTIME
  nanda: typeof OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_NANDA
}

export type OwnerAIWorkDesktopCandidateFixtureAction =
  | "review_approve"
  | "review_reject"
  | "activate_fixture"
  | "rollback_fixture"
  | "activate_governance_runtime"

export type OwnerAIWorkDesktopCandidateFixtureRequest = {
  action: OwnerAIWorkDesktopCandidateFixtureAction
  actor: "owner" | "agent"
  expectedVersion: number
  reviewRef: string | null
  testEvidenceRefs: readonly string[]
}

export type OwnerAIWorkDesktopCandidateFixtureFailureCode =
  | "owner_review_required"
  | "stale_version"
  | "invalid_transition"
  | "review_evidence_required"
  | "passing_tests_required"
  | "separate_governance_file_approval_required"

export type OwnerAIWorkDesktopCandidateFixtureResult = {
  status: "advanced_fixture" | "blocked"
  failureCode: OwnerAIWorkDesktopCandidateFixtureFailureCode | null
  candidate: OwnerAIWorkDesktopLearningCandidate
  governanceFilesModified: false
  runtimeRuleChanged: false
  externalRegistrationChanged: false
}

export const OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_RUNTIME = {
  protectedServiceCreated: true,
  requireUserAtEntry: true,
  callerSuppliedOwnerIdAllowed: false,
  personalPrivateOnly: true,
  disposableFixtureReadEnabled: true,
  dailyRollupEnabled: true,
  weeklyRollupEnabled: true,
  inactiveCandidateGenerationEnabled: true,
  fixtureLifecycleSimulationEnabled: true,
  durablePersistenceEnabled: false,
  databaseReadEnabled: false,
  databaseWriteEnabled: false,
  providerExecutionEnabled: false,
  routeHandlerCreated: false,
  serverActionCreated: false,
  productUiChanged: false,
  governanceFilesModified: false,
  skillFilesModified: false,
  runtimeRuleChanged: false,
  publicOutputEnabled: false,
  externalAgentDatabaseAccess: false,
  externalRegisterable: false,
} as const

export const OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_NANDA = {
  identity: "owner-ai-work-desktop-agent-learning-aggregator",
  provider: "none",
  lifecycle: "internal_protected_disposable_agent_learning",
  endpoints: [] as const,
  protocols: ["internal_bff_service_contract"] as const,
  capabilities: [
    "aggregate_source_linked_daily_agent_diaries",
    "aggregate_weekly_and_system_rollups",
    "propose_inactive_rule_skill_candidates",
    "prove_fixture_review_version_activation_rollback",
  ] as const,
  skills: [] as const,
  auth: "requireUser_plus_owner_workspace_source_validation",
  trust: "personal_private_owner_review_no_silent_modification",
  observability: "deterministic_fixture_proof_and_no_identity_audit",
  registryStatus: "not_registered",
  externalRegisterable: false,
} as const

export const OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_STOP_CONDITIONS = [
  "Stop before AGENTS.md, SKILL.md, .codex/skills, registry manifest, runtime rule, Prisma, migration, or configured database edits.",
  "Stop before product UI work without an owner-named UI Registry ID and approved proposal.",
  "Stop before provider execution, Auth/permission final writes, deployment, public/shared/C-level output, or external-agent exposure.",
  "Stop if protected source authorization, five-agent coverage, evidence threshold, version/test/rollback, no-secret, or disabled-default proof is absent.",
] as const
