import "server-only"

import { createHash } from "node:crypto"

import {
  OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_MODE,
  OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_NANDA,
  OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_RUNTIME,
  OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_TASK_ID,
  OWNER_AI_WORK_DESKTOP_CORE_AGENT_PROFILES,
  type OwnerAIWorkDesktopAgentDailyDiary,
  type OwnerAIWorkDesktopAgentDiaryLine,
  type OwnerAIWorkDesktopAgentLearningAuditEnvelope,
  type OwnerAIWorkDesktopAgentLearningFailureCode,
  type OwnerAIWorkDesktopAgentLearningRepository,
  type OwnerAIWorkDesktopAgentLearningRequest,
  type OwnerAIWorkDesktopAgentLearningResult,
  type OwnerAIWorkDesktopAgentLearningSourceEvent,
  type OwnerAIWorkDesktopAgentLearningSourceRecord,
  type OwnerAIWorkDesktopAgentWeeklyRollup,
  type OwnerAIWorkDesktopCandidateFixtureRequest,
  type OwnerAIWorkDesktopCandidateFixtureResult,
  type OwnerAIWorkDesktopCoreAgentLabel,
  type OwnerAIWorkDesktopLearningCandidate,
  type OwnerAIWorkDesktopSystemDailyRollup,
} from "@/lib/contracts/owner-ai-work-desktop-agent-learning.contract"
import { requireUser, type AuthenticatedUser } from "@/lib/services/auth.service"

const EVENT_ID_PATTERN = /^evt_[a-zA-Z0-9_-]{6,120}$/
const SOURCE_REF_PATTERN = /^src_[a-zA-Z0-9_-]{6,120}$/
const PATTERN_KEY_PATTERN = /^[a-z0-9][a-z0-9._-]{2,80}$/
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const MAX_STATEMENT_LENGTH = 500
const MAX_SOURCE_REFS = 12
const MAX_WINDOW_MS = 7 * 24 * 60 * 60 * 1_000
const SECRET_LIKE_PATTERN =
  /(?:postgres(?:ql)?:\/\/|supabase_|service[_-]?role|bearer\s+[a-z0-9._-]+|api[_-]?key\s*[:=]|access[_-]?token\s*[:=]|refresh[_-]?token\s*[:=]|sk-(?:live|test|proj)-[a-z0-9_-]+)/i

const CORE_AGENT_LABELS = OWNER_AI_WORK_DESKTOP_CORE_AGENT_PROFILES.map(
  (profile) => profile.label,
) as readonly OwnerAIWorkDesktopCoreAgentLabel[]
const CORE_AGENT_SET = new Set<string>(CORE_AGENT_LABELS)
const REQUIRED_FOCUS_KINDS = [
  "completed_work",
  "thinking",
  "blocker",
  "next_action",
] as const

type AgentLearningDependencies = {
  resolveUser: () => Promise<AuthenticatedUser>
  repository: OwnerAIWorkDesktopAgentLearningRepository
  now: () => Date
}

function unique(values: readonly string[]) {
  return [...new Set(values)]
}

function hashRef(prefix: string, value: string) {
  return `${prefix}:${createHash("sha256").update(value).digest("hex").slice(0, 24)}`
}

function parseRequest(request: OwnerAIWorkDesktopAgentLearningRequest) {
  const start = new Date(request.windowStartIso)
  const end = new Date(request.windowEndIso)
  const focusDate = request.dailyFocusDate.trim()
  const focusStart = new Date(`${focusDate}T00:00:00.000Z`)
  const focusEnd = new Date(`${focusDate}T23:59:59.999Z`)
  const valid =
    Number.isFinite(start.getTime()) &&
    Number.isFinite(end.getTime()) &&
    DATE_PATTERN.test(focusDate) &&
    Number.isFinite(focusStart.getTime()) &&
    start.getTime() < end.getTime() &&
    end.getTime() - start.getTime() <= MAX_WINDOW_MS &&
    focusStart.getTime() >= start.getTime() &&
    focusEnd.getTime() < end.getTime()
  return valid ? { start, end, focusDate } : null
}

function eventIsSafe(
  event: OwnerAIWorkDesktopAgentLearningSourceEvent,
  start: Date,
  end: Date,
) {
  const occurredAt = new Date(event.occurredAtIso)
  const statement = event.statement.trim()
  const uniqueSources = unique(event.sourceRefs)
  const isLearningSignal =
    event.kind === "correction" || event.kind === "successful_method"
  return (
    EVENT_ID_PATTERN.test(event.eventId) &&
    CORE_AGENT_SET.has(event.agentLabel) &&
    Number.isFinite(occurredAt.getTime()) &&
    occurredAt.getTime() >= start.getTime() &&
    occurredAt.getTime() < end.getTime() &&
    statement.length > 0 &&
    statement.length <= MAX_STATEMENT_LENGTH &&
    !SECRET_LIKE_PATTERN.test(statement) &&
    event.visibility === "personal_private" &&
    event.evidenceStatus === "verified" &&
    uniqueSources.length === event.sourceRefs.length &&
    uniqueSources.length > 0 &&
    uniqueSources.length <= MAX_SOURCE_REFS &&
    uniqueSources.every((sourceRef) => SOURCE_REF_PATTERN.test(sourceRef)) &&
    (isLearningSignal
      ? event.patternKey !== null && PATTERN_KEY_PATTERN.test(event.patternKey)
      : event.patternKey === null)
  )
}

function profileFor(agentLabel: OwnerAIWorkDesktopCoreAgentLabel) {
  const profile = OWNER_AI_WORK_DESKTOP_CORE_AGENT_PROFILES.find(
    (candidate) => candidate.label === agentLabel,
  )
  if (!profile) throw new Error("Unknown core agent profile")
  return profile
}

function diaryLine(event: OwnerAIWorkDesktopAgentLearningSourceEvent): OwnerAIWorkDesktopAgentDiaryLine {
  return {
    eventRef: event.eventId,
    summary: event.statement.trim(),
    sourceRefs: [...event.sourceRefs],
  }
}

function buildDailyDiaries(events: readonly OwnerAIWorkDesktopAgentLearningSourceEvent[]) {
  const groups = new Map<string, OwnerAIWorkDesktopAgentLearningSourceEvent[]>()
  for (const event of events) {
    const date = event.occurredAtIso.slice(0, 10)
    const key = `${date}:${event.agentLabel}`
    groups.set(key, [...(groups.get(key) ?? []), event])
  }

  return [...groups.entries()]
    .map(([key, groupEvents]): OwnerAIWorkDesktopAgentDailyDiary => {
      const [date, agentLabelRaw] = key.split(":")
      const agentLabel = agentLabelRaw as OwnerAIWorkDesktopCoreAgentLabel
      const profile = profileFor(agentLabel)
      const byKind = (kind: OwnerAIWorkDesktopAgentLearningSourceEvent["kind"]) =>
        groupEvents.filter((event) => event.kind === kind).map(diaryLine)
      return {
        diaryRef: `diary:${date}:${agentLabel}`,
        date,
        agentLabel,
        agentUrn: profile.agentUrn,
        productRole: profile.productRole,
        module: profile.module,
        completedWork: byKind("completed_work"),
        thinking: byKind("thinking"),
        blockers: byKind("blocker"),
        nextActions: byKind("next_action"),
        learningSignalRefs: groupEvents
          .filter(
            (event) =>
              event.kind === "correction" || event.kind === "successful_method",
          )
          .map((event) => event.eventId),
        sourceRefs: unique(groupEvents.flatMap((event) => event.sourceRefs)),
        allSourcesVerified: true,
        visibility: "personal_private",
      }
    })
    .sort((a, b) => {
      const dateOrder = a.date.localeCompare(b.date)
      return dateOrder || CORE_AGENT_LABELS.indexOf(a.agentLabel) - CORE_AGENT_LABELS.indexOf(b.agentLabel)
    })
}

function missingFocusCoverage(
  events: readonly OwnerAIWorkDesktopAgentLearningSourceEvent[],
  focusDate: string,
) {
  const missing: string[] = []
  for (const agentLabel of CORE_AGENT_LABELS) {
    const focusEvents = events.filter(
      (event) =>
        event.agentLabel === agentLabel && event.occurredAtIso.slice(0, 10) === focusDate,
    )
    for (const kind of REQUIRED_FOCUS_KINDS) {
      if (!focusEvents.some((event) => event.kind === kind)) {
        missing.push(`${agentLabel}:${kind}`)
      }
    }
    if (unique(focusEvents.flatMap((event) => event.sourceRefs)).length === 0) {
      missing.push(`${agentLabel}:source_ref`)
    }
  }
  return missing
}

function buildWeeklyRollups(
  events: readonly OwnerAIWorkDesktopAgentLearningSourceEvent[],
  dailyDiaries: readonly OwnerAIWorkDesktopAgentDailyDiary[],
  windowStartIso: string,
  windowEndIso: string,
) {
  return CORE_AGENT_LABELS.map((agentLabel): OwnerAIWorkDesktopAgentWeeklyRollup => {
    const profile = profileFor(agentLabel)
    const agentEvents = events.filter((event) => event.agentLabel === agentLabel)
    const agentDiaries = dailyDiaries.filter((diary) => diary.agentLabel === agentLabel)
    const count = (kind: OwnerAIWorkDesktopAgentLearningSourceEvent["kind"]) =>
      agentEvents.filter((event) => event.kind === kind).length
    return {
      rollupRef: `weekly:${windowStartIso}:${windowEndIso}:${agentLabel}`,
      agentLabel,
      agentUrn: profile.agentUrn,
      windowStartIso,
      windowEndIso,
      representedDates: unique(agentDiaries.map((diary) => diary.date)),
      dailyDiaryRefs: agentDiaries.map((diary) => diary.diaryRef),
      completedCount: count("completed_work"),
      thinkingCount: count("thinking"),
      blockerCount: count("blocker"),
      nextActionCount: count("next_action"),
      learningSignalCount: count("correction") + count("successful_method"),
      sourceRefs: unique(agentEvents.flatMap((event) => event.sourceRefs)),
      visibility: "personal_private",
    }
  })
}

function buildSystemDailyRollups(
  diaries: readonly OwnerAIWorkDesktopAgentDailyDiary[],
): OwnerAIWorkDesktopSystemDailyRollup[] {
  const dates = unique(diaries.map((diary) => diary.date)).sort()
  return dates.map((date) => {
    const dateDiaries = diaries.filter((diary) => diary.date === date)
    return {
      date,
      agentDiaryRefs: dateDiaries.map((diary) => diary.diaryRef),
      representedAgentLabels: dateDiaries.map((diary) => diary.agentLabel),
      completedCount: dateDiaries.reduce(
        (total, diary) => total + diary.completedWork.length,
        0,
      ),
      blockerCount: dateDiaries.reduce((total, diary) => total + diary.blockers.length, 0),
      nextActionCount: dateDiaries.reduce(
        (total, diary) => total + diary.nextActions.length,
        0,
      ),
      sourceRefs: unique(dateDiaries.flatMap((diary) => diary.sourceRefs)),
      visibility: "personal_private",
    }
  })
}

function buildCandidates(events: readonly OwnerAIWorkDesktopAgentLearningSourceEvent[]) {
  const groups = new Map<string, OwnerAIWorkDesktopAgentLearningSourceEvent[]>()
  for (const event of events) {
    if (!event.patternKey) continue
    const key = `${event.agentLabel}:${event.kind}:${event.patternKey}`
    groups.set(key, [...(groups.get(key) ?? []), event])
  }

  return [...groups.entries()]
    .filter(([, groupEvents]) => {
      const dates = unique(groupEvents.map((event) => event.occurredAtIso.slice(0, 10)))
      return groupEvents.length >= 3 && dates.length >= 2
    })
    .map(([key, groupEvents]): OwnerAIWorkDesktopLearningCandidate => {
      const first = groupEvents[0]
      const profile = profileFor(first.agentLabel)
      const candidateKind = first.kind === "correction" ? "rule" : "skill"
      return {
        candidateRef: hashRef("candidate", key),
        candidateKind,
        agentLabel: first.agentLabel,
        agentUrn: profile.agentUrn,
        module: profile.module,
        patternRef: hashRef("pattern", `${first.agentLabel}:${first.patternKey}`),
        summary: `Propose a versioned ${candidateKind} candidate from ${groupEvents.length} verified ${first.kind} signals.`,
        version: 1,
        status: "pending_owner_review",
        visibility: "personal_private",
        riskLevel: candidateKind === "rule" ? "MEDIUM" : "LOW",
        targetKind:
          candidateKind === "rule"
            ? "operating_rule_candidate"
            : "skill_template_candidate",
        evidenceEventRefs: groupEvents.map((event) => event.eventId).sort(),
        sourceRefs: unique(groupEvents.flatMap((event) => event.sourceRefs)).sort(),
        occurrenceCount: groupEvents.length,
        distinctDays: unique(
          groupEvents.map((event) => event.occurredAtIso.slice(0, 10)),
        ).length,
        requiresOwnerReview: true,
        requiresPassingTests: true,
        requiresExplicitGovernanceFileApproval: true,
        writesBlocked: true,
        fixtureStateOnly: true,
        reviewRef: null,
        activationTestRefs: [],
        rollbackOfVersion: null,
      }
    })
    .sort((a, b) => a.candidateRef.localeCompare(b.candidateRef))
}

function auditEnvelope({
  eventRef,
  decision,
  reasonCode,
  windowRef,
  recordCount = 0,
  representedAgentCount = 0,
  dailyDiaryCount = 0,
  candidateCount = 0,
  generatedAt,
}: {
  eventRef: OwnerAIWorkDesktopAgentLearningAuditEnvelope["eventRef"]
  decision: OwnerAIWorkDesktopAgentLearningAuditEnvelope["decision"]
  reasonCode: OwnerAIWorkDesktopAgentLearningFailureCode | null
  windowRef: string | null
  recordCount?: number
  representedAgentCount?: number
  dailyDiaryCount?: number
  candidateCount?: number
  generatedAt: string
}): OwnerAIWorkDesktopAgentLearningAuditEnvelope {
  return {
    eventRef,
    decision,
    reasonCode,
    windowRef,
    recordCount,
    representedAgentCount,
    dailyDiaryCount,
    candidateCount,
    generatedAt,
    auditPersisted: false,
    identityRedacted: true,
    sourceStatementsStoredInAudit: false,
    secretStoredInAudit: false,
    governanceFilesModified: false,
    runtimeRuleChanged: false,
  }
}

function emptyResult({
  status,
  failureCode,
  generatedAt,
  audit,
  missingCoverage = [],
}: {
  status: OwnerAIWorkDesktopAgentLearningResult["status"]
  failureCode: OwnerAIWorkDesktopAgentLearningFailureCode
  generatedAt: string
  audit: OwnerAIWorkDesktopAgentLearningAuditEnvelope
  missingCoverage?: readonly string[]
}): OwnerAIWorkDesktopAgentLearningResult {
  return {
    taskId: OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_TASK_ID,
    mode: OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_MODE,
    status,
    generatedAt,
    failureCode,
    missingCoverage,
    focusDailyDiaries: [],
    allDailyDiaries: [],
    weeklyRollups: [],
    systemDailyRollups: [],
    systemWeeklyRollup: null,
    candidates: [],
    audit,
    runtime: OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_RUNTIME,
    nanda: OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_NANDA,
  }
}

export function createOwnerAIWorkDesktopAgentLearningAggregator(
  dependencies: AgentLearningDependencies,
) {
  return async function aggregateOwnerAIWorkDesktopAgentLearning(
    request: OwnerAIWorkDesktopAgentLearningRequest,
  ): Promise<OwnerAIWorkDesktopAgentLearningResult> {
    const generatedAt = dependencies.now().toISOString()
    const parsed = parseRequest(request)
    if (!parsed) {
      return emptyResult({
        status: "invalid_request",
        failureCode: "invalid_request",
        generatedAt,
        audit: auditEnvelope({
          eventRef: "owner-agent-learning.blocked",
          decision: "deny",
          reasonCode: "invalid_request",
          windowRef: null,
          generatedAt,
        }),
      })
    }

    const user = await dependencies.resolveUser()
    if (!user.id) throw new Error("Unauthorized")
    const windowRef = hashRef(
      "window",
      `${request.windowStartIso}:${request.windowEndIso}:${request.dailyFocusDate}`,
    )

    let repositoryResult
    try {
      repositoryResult = await dependencies.repository.loadPersonalPrivateEvents({
        ownerProfileId: user.id,
        workspaceOwnerProfileId: user.id,
        windowStartIso: request.windowStartIso,
        windowEndIso: request.windowEndIso,
      })
    } catch {
      return emptyResult({
        status: "failure_safe",
        failureCode: "repository_failure",
        generatedAt,
        audit: auditEnvelope({
          eventRef: "owner-agent-learning.failed",
          decision: "failure",
          reasonCode: "repository_failure",
          windowRef,
          generatedAt,
        }),
      })
    }

    if (repositoryResult.status === "unavailable") {
      return emptyResult({
        status: "unavailable_no_persistence",
        failureCode: repositoryResult.reasonCode,
        generatedAt,
        audit: auditEnvelope({
          eventRef: "owner-agent-learning.unavailable",
          decision: "unavailable",
          reasonCode: repositoryResult.reasonCode,
          windowRef,
          generatedAt,
        }),
      })
    }

    if (repositoryResult.status === "not_found") {
      return emptyResult({
        status: "not_found_or_forbidden",
        failureCode: "source_records_unavailable",
        generatedAt,
        audit: auditEnvelope({
          eventRef: "owner-agent-learning.blocked",
          decision: "deny",
          reasonCode: "source_records_unavailable",
          windowRef,
          generatedAt,
        }),
      })
    }

    if (
      repositoryResult.records.some(
        (record) =>
          record.ownerProfileId !== user.id || record.workspaceOwnerProfileId !== user.id,
      )
    ) {
      return emptyResult({
        status: "not_found_or_forbidden",
        failureCode: "not_found_or_forbidden",
        generatedAt,
        audit: auditEnvelope({
          eventRef: "owner-agent-learning.blocked",
          decision: "deny",
          reasonCode: "not_found_or_forbidden",
          windowRef,
          generatedAt,
        }),
      })
    }

    const events = repositoryResult.records.map((record) => record.event)
    if (events.some((event) => !eventIsSafe(event, parsed.start, parsed.end))) {
      return emptyResult({
        status: "blocked_unsafe_source",
        failureCode: "unsafe_source_records",
        generatedAt,
        audit: auditEnvelope({
          eventRef: "owner-agent-learning.blocked",
          decision: "deny",
          reasonCode: "unsafe_source_records",
          windowRef,
          recordCount: events.length,
          generatedAt,
        }),
      })
    }

    const missingCoverage = missingFocusCoverage(events, parsed.focusDate)
    if (missingCoverage.length > 0) {
      return emptyResult({
        status: "incomplete_core_agent_coverage",
        failureCode: "incomplete_core_agent_coverage",
        generatedAt,
        missingCoverage,
        audit: auditEnvelope({
          eventRef: "owner-agent-learning.blocked",
          decision: "deny",
          reasonCode: "incomplete_core_agent_coverage",
          windowRef,
          recordCount: events.length,
          representedAgentCount: unique(events.map((event) => event.agentLabel)).length,
          generatedAt,
        }),
      })
    }

    const allDailyDiaries = buildDailyDiaries(events)
    const focusDailyDiaries = allDailyDiaries.filter(
      (diary) => diary.date === parsed.focusDate,
    )
    const weeklyRollups = buildWeeklyRollups(
      events,
      allDailyDiaries,
      request.windowStartIso,
      request.windowEndIso,
    )
    const systemDailyRollups = buildSystemDailyRollups(allDailyDiaries)
    const candidates = buildCandidates(events)
    const systemWeeklyRollup = {
      windowStartIso: request.windowStartIso,
      windowEndIso: request.windowEndIso,
      agentRollupRefs: weeklyRollups.map((rollup) => rollup.rollupRef),
      representedAgentLabels: [...CORE_AGENT_LABELS],
      totalDailyDiaries: allDailyDiaries.length,
      totalCompleted: weeklyRollups.reduce(
        (total, rollup) => total + rollup.completedCount,
        0,
      ),
      totalBlockers: weeklyRollups.reduce(
        (total, rollup) => total + rollup.blockerCount,
        0,
      ),
      totalNextActions: weeklyRollups.reduce(
        (total, rollup) => total + rollup.nextActionCount,
        0,
      ),
      totalLearningSignals: weeklyRollups.reduce(
        (total, rollup) => total + rollup.learningSignalCount,
        0,
      ),
      sourceRefs: unique(weeklyRollups.flatMap((rollup) => rollup.sourceRefs)),
      visibility: "personal_private" as const,
    }

    return {
      taskId: OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_TASK_ID,
      mode: OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_MODE,
      status: "rollups_and_candidates_fixture_ready",
      generatedAt,
      failureCode: null,
      missingCoverage: [],
      focusDailyDiaries,
      allDailyDiaries,
      weeklyRollups,
      systemDailyRollups,
      systemWeeklyRollup,
      candidates,
      audit: auditEnvelope({
        eventRef: "owner-agent-learning.fixture-ready",
        decision: "allow_fixture",
        reasonCode: null,
        windowRef,
        recordCount: events.length,
        representedAgentCount: CORE_AGENT_LABELS.length,
        dailyDiaryCount: allDailyDiaries.length,
        candidateCount: candidates.length,
        generatedAt,
      }),
      runtime: OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_RUNTIME,
      nanda: OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_NANDA,
    }
  }
}

export const ownerAIWorkDesktopDisabledAgentLearningRepository: OwnerAIWorkDesktopAgentLearningRepository = {
  mode: "disabled_no_schema",
  async loadPersonalPrivateEvents() {
    return {
      status: "unavailable",
      reasonCode: "agent_learning_schema_not_approved",
    }
  },
}

export function createOwnerAIWorkDesktopAgentLearningFixtureRepository(
  records: readonly OwnerAIWorkDesktopAgentLearningSourceRecord[],
) {
  let readCount = 0
  const repository: OwnerAIWorkDesktopAgentLearningRepository = {
    mode: "fixture_disposable",
    async loadPersonalPrivateEvents() {
      readCount += 1
      return { status: "found", records: records.map((record) => ({ ...record })) }
    },
  }
  return { repository, readCount: () => readCount }
}

export function advanceOwnerAIWorkDesktopCandidateFixture(
  candidate: OwnerAIWorkDesktopLearningCandidate,
  request: OwnerAIWorkDesktopCandidateFixtureRequest,
): OwnerAIWorkDesktopCandidateFixtureResult {
  const blocked = (
    failureCode: NonNullable<OwnerAIWorkDesktopCandidateFixtureResult["failureCode"]>,
  ): OwnerAIWorkDesktopCandidateFixtureResult => ({
    status: "blocked",
    failureCode,
    candidate,
    governanceFilesModified: false,
    runtimeRuleChanged: false,
    externalRegistrationChanged: false,
  })

  if (request.actor !== "owner") return blocked("owner_review_required")
  if (request.expectedVersion !== candidate.version) return blocked("stale_version")
  if (request.action === "activate_governance_runtime") {
    return blocked("separate_governance_file_approval_required")
  }

  let next: OwnerAIWorkDesktopLearningCandidate | null = null
  if (
    (request.action === "review_approve" || request.action === "review_reject") &&
    candidate.status === "pending_owner_review"
  ) {
    if (!request.reviewRef || !/^review_[a-zA-Z0-9_-]{6,120}$/.test(request.reviewRef)) {
      return blocked("review_evidence_required")
    }
    next = {
      ...candidate,
      version: candidate.version + 1,
      status:
        request.action === "review_approve"
          ? "approved_inactive_fixture"
          : "rejected_fixture",
      reviewRef: request.reviewRef,
    }
  } else if (
    request.action === "activate_fixture" &&
    candidate.status === "approved_inactive_fixture"
  ) {
    if (
      request.testEvidenceRefs.length === 0 ||
      request.testEvidenceRefs.some(
        (ref) => !/^test_[a-zA-Z0-9_-]{6,120}$/.test(ref),
      )
    ) {
      return blocked("passing_tests_required")
    }
    next = {
      ...candidate,
      version: candidate.version + 1,
      status: "active_fixture_only",
      activationTestRefs: unique(request.testEvidenceRefs),
    }
  } else if (
    request.action === "rollback_fixture" &&
    candidate.status === "active_fixture_only"
  ) {
    next = {
      ...candidate,
      version: candidate.version + 1,
      status: "rolled_back_fixture_only",
      rollbackOfVersion: candidate.version,
    }
  }

  if (!next) return blocked("invalid_transition")
  return {
    status: "advanced_fixture",
    failureCode: null,
    candidate: next,
    governanceFilesModified: false,
    runtimeRuleChanged: false,
    externalRegistrationChanged: false,
  }
}

const protectedAgentLearningAggregator = createOwnerAIWorkDesktopAgentLearningAggregator({
  resolveUser: requireUser,
  repository: ownerAIWorkDesktopDisabledAgentLearningRepository,
  now: () => new Date(),
})

export async function aggregateOwnerAIWorkDesktopAgentLearning(
  request: OwnerAIWorkDesktopAgentLearningRequest,
) {
  return protectedAgentLearningAggregator(request)
}
