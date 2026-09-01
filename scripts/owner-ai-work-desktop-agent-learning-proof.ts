import assert from "node:assert/strict"

import {
  OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_RUNTIME,
  OWNER_AI_WORK_DESKTOP_CORE_AGENT_PROFILES,
  type OwnerAIWorkDesktopAgentLearningRepository,
  type OwnerAIWorkDesktopAgentLearningSourceEvent,
  type OwnerAIWorkDesktopAgentLearningSourceRecord,
  type OwnerAIWorkDesktopCoreAgentLabel,
} from "../src/lib/contracts/owner-ai-work-desktop-agent-learning.contract"
import {
  advanceOwnerAIWorkDesktopCandidateFixture,
  createOwnerAIWorkDesktopAgentLearningAggregator,
  createOwnerAIWorkDesktopAgentLearningFixtureRepository,
  ownerAIWorkDesktopDisabledAgentLearningRepository,
} from "../src/lib/services/owner-ai-work-desktop-agent-learning.service"

const NOW = new Date("2026-09-01T13:25:50+08:00")
const OWNER_ID = "profile_owner_agent_learning_fixture"
const REQUEST = {
  windowStartIso: "2026-08-26T00:00:00.000Z",
  windowEndIso: "2026-09-02T00:00:00.000Z",
  dailyFocusDate: "2026-09-01",
}

function event(
  agentLabel: OwnerAIWorkDesktopCoreAgentLabel,
  kind: OwnerAIWorkDesktopAgentLearningSourceEvent["kind"],
  suffix: string,
  occurredAtIso = "2026-09-01T03:00:00.000Z",
  patternKey: string | null = null,
  statement = `${agentLabel} ${kind} ${suffix}`,
): OwnerAIWorkDesktopAgentLearningSourceEvent {
  return {
    eventId: `evt_${agentLabel.toLowerCase()}_${suffix}`,
    agentLabel,
    occurredAtIso,
    kind,
    statement,
    sourceRefs: [`src_${agentLabel.toLowerCase()}_${suffix}`],
    patternKey,
    visibility: "personal_private",
    evidenceStatus: "verified",
  }
}

function baseEvents() {
  return OWNER_AI_WORK_DESKTOP_CORE_AGENT_PROFILES.flatMap((profile) => [
    event(profile.label, "completed_work", "focus_completed"),
    event(profile.label, "thinking", "focus_thinking"),
    event(profile.label, "blocker", "focus_blocker", undefined, null, "No blocker recorded."),
    event(profile.label, "next_action", "focus_next"),
  ])
}

function learningSignals() {
  return [
    event(
      "WorkAgent",
      "correction",
      "correction_1",
      "2026-08-30T03:00:00.000Z",
      "preserve-owner-review-boundary",
    ),
    event(
      "WorkAgent",
      "correction",
      "correction_2",
      "2026-08-31T03:00:00.000Z",
      "preserve-owner-review-boundary",
    ),
    event(
      "WorkAgent",
      "correction",
      "correction_3",
      "2026-09-01T04:00:00.000Z",
      "preserve-owner-review-boundary",
    ),
    event(
      "ResearchAgent",
      "successful_method",
      "method_1",
      "2026-08-30T04:00:00.000Z",
      "retain-source-provenance",
    ),
    event(
      "ResearchAgent",
      "successful_method",
      "method_2",
      "2026-08-31T04:00:00.000Z",
      "retain-source-provenance",
    ),
    event(
      "ResearchAgent",
      "successful_method",
      "method_3",
      "2026-09-01T05:00:00.000Z",
      "retain-source-provenance",
    ),
  ]
}

function records(
  events: readonly OwnerAIWorkDesktopAgentLearningSourceEvent[] = [
    ...baseEvents(),
    ...learningSignals(),
  ],
) {
  return events.map(
    (sourceEvent): OwnerAIWorkDesktopAgentLearningSourceRecord => ({
      ownerProfileId: OWNER_ID,
      workspaceOwnerProfileId: OWNER_ID,
      event: sourceEvent,
    }),
  )
}

function makeAggregator(
  sourceRecords: readonly OwnerAIWorkDesktopAgentLearningSourceRecord[],
  repositoryOverride?: OwnerAIWorkDesktopAgentLearningRepository,
  unauthorized = false,
) {
  const fixture = createOwnerAIWorkDesktopAgentLearningFixtureRepository(sourceRecords)
  return {
    fixture,
    aggregate: createOwnerAIWorkDesktopAgentLearningAggregator({
      async resolveUser() {
        if (unauthorized) throw new Error("Unauthorized")
        return { id: OWNER_ID, email: "owner@example.invalid", role: "OWNER" }
      },
      repository: repositoryOverride ?? fixture.repository,
      now: () => NOW,
    }),
  }
}

const cases: Array<{ id: string; passed: true }> = []
function pass(id: string, assertion: () => void) {
  assertion()
  cases.push({ id, passed: true })
}

async function main() {
  const sourceRecords = records()
  const { aggregate } = makeAggregator(sourceRecords)
  const result = await aggregate(REQUEST)

  pass("five_core_agents_have_complete_focus_daily_diaries", () => {
    assert.equal(result.status, "rollups_and_candidates_fixture_ready")
    assert.equal(result.focusDailyDiaries.length, 5)
    for (const diary of result.focusDailyDiaries) {
      assert.equal(diary.completedWork.length, 1)
      assert.equal(diary.thinking.length, 1)
      assert.equal(diary.blockers.length, 1)
      assert.equal(diary.nextActions.length, 1)
      assert.ok(diary.sourceRefs.length >= 4)
      assert.equal(diary.allSourcesVerified, true)
    }
  })

  pass("weekly_and_system_rollups_preserve_all_agents", () => {
    assert.equal(result.weeklyRollups.length, 5)
    assert.deepEqual(
      result.weeklyRollups.map((rollup) => rollup.agentLabel),
      OWNER_AI_WORK_DESKTOP_CORE_AGENT_PROFILES.map((profile) => profile.label),
    )
    assert.equal(result.systemWeeklyRollup?.representedAgentLabels.length, 5)
    assert.equal(result.systemWeeklyRollup?.totalCompleted, 5)
    assert.equal(
      result.systemDailyRollups.find((rollup) => rollup.date === REQUEST.dailyFocusDate)
        ?.representedAgentLabels.length,
      5,
    )
  })

  pass("source_refs_remain_linked_per_agent_and_system", () => {
    const allSourceRefs = new Set(
      sourceRecords.flatMap((record) => record.event.sourceRefs),
    )
    for (const rollup of result.weeklyRollups) {
      assert.ok(rollup.sourceRefs.every((ref) => allSourceRefs.has(ref)))
      assert.ok(rollup.sourceRefs.length > 0)
    }
    assert.equal(
      result.systemWeeklyRollup?.sourceRefs.every((ref) => allSourceRefs.has(ref)),
      true,
    )
  })

  const ruleCandidate = result.candidates.find(
    (candidate) => candidate.candidateKind === "rule",
  )
  const skillCandidate = result.candidates.find(
    (candidate) => candidate.candidateKind === "skill",
  )
  pass("thresholded_rule_and_skill_candidates_are_inactive_and_versioned", () => {
    assert.equal(result.candidates.length, 2)
    assert.ok(ruleCandidate)
    assert.ok(skillCandidate)
    for (const candidate of result.candidates) {
      assert.equal(candidate.version, 1)
      assert.equal(candidate.status, "pending_owner_review")
      assert.equal(candidate.occurrenceCount, 3)
      assert.ok(candidate.distinctDays >= 2)
      assert.equal(candidate.writesBlocked, true)
      assert.equal(candidate.requiresExplicitGovernanceFileApproval, true)
      assert.equal("targetSkillPath" in candidate, false)
    }
  })

  const rerun = await aggregate(REQUEST)
  pass("aggregation_is_deterministic", () => {
    assert.deepEqual(rerun, result)
  })

  pass("output_and_audit_omit_identity_secret_and_governance_paths", () => {
    const serialized = JSON.stringify(result)
    assert.equal(serialized.includes(OWNER_ID), false)
    assert.equal(serialized.includes("owner@example.invalid"), false)
    assert.equal(serialized.includes("AGENTS.md"), false)
    assert.equal(serialized.includes("SKILL.md"), false)
    assert.equal(result.audit.sourceStatementsStoredInAudit, false)
    assert.equal(result.audit.secretStoredInAudit, false)
  })

  assert.ok(ruleCandidate)
  assert.ok(skillCandidate)
  const nonOwnerReview = advanceOwnerAIWorkDesktopCandidateFixture(ruleCandidate, {
    action: "review_approve",
    actor: "agent",
    expectedVersion: 1,
    reviewRef: "review_owner_001",
    testEvidenceRefs: [],
  })
  pass("candidate_review_is_owner_only", () => {
    assert.equal(nonOwnerReview.status, "blocked")
    assert.equal(nonOwnerReview.failureCode, "owner_review_required")
  })

  const approved = advanceOwnerAIWorkDesktopCandidateFixture(ruleCandidate, {
    action: "review_approve",
    actor: "owner",
    expectedVersion: 1,
    reviewRef: "review_owner_001",
    testEvidenceRefs: [],
  })
  pass("owner_review_approves_inactive_fixture_version", () => {
    assert.equal(approved.status, "advanced_fixture")
    assert.equal(approved.candidate.status, "approved_inactive_fixture")
    assert.equal(approved.candidate.version, 2)
    assert.equal(approved.governanceFilesModified, false)
  })

  const stale = advanceOwnerAIWorkDesktopCandidateFixture(approved.candidate, {
    action: "activate_fixture",
    actor: "owner",
    expectedVersion: 1,
    reviewRef: "review_owner_001",
    testEvidenceRefs: ["test_candidate_pass_001"],
  })
  pass("stale_candidate_version_is_rejected", () => {
    assert.equal(stale.failureCode, "stale_version")
  })

  const governanceActivation = advanceOwnerAIWorkDesktopCandidateFixture(
    approved.candidate,
    {
      action: "activate_governance_runtime",
      actor: "owner",
      expectedVersion: 2,
      reviewRef: "review_owner_001",
      testEvidenceRefs: ["test_candidate_pass_001"],
    },
  )
  pass("real_governance_activation_requires_separate_approval", () => {
    assert.equal(
      governanceActivation.failureCode,
      "separate_governance_file_approval_required",
    )
    assert.equal(governanceActivation.runtimeRuleChanged, false)
  })

  const missingTests = advanceOwnerAIWorkDesktopCandidateFixture(approved.candidate, {
    action: "activate_fixture",
    actor: "owner",
    expectedVersion: 2,
    reviewRef: "review_owner_001",
    testEvidenceRefs: [],
  })
  pass("fixture_activation_requires_passing_test_refs", () => {
    assert.equal(missingTests.failureCode, "passing_tests_required")
  })

  const activated = advanceOwnerAIWorkDesktopCandidateFixture(approved.candidate, {
    action: "activate_fixture",
    actor: "owner",
    expectedVersion: 2,
    reviewRef: "review_owner_001",
    testEvidenceRefs: ["test_candidate_pass_001"],
  })
  pass("fixture_activation_is_versioned_without_runtime_change", () => {
    assert.equal(activated.status, "advanced_fixture")
    assert.equal(activated.candidate.status, "active_fixture_only")
    assert.equal(activated.candidate.version, 3)
    assert.equal(activated.runtimeRuleChanged, false)
  })

  const rolledBack = advanceOwnerAIWorkDesktopCandidateFixture(activated.candidate, {
    action: "rollback_fixture",
    actor: "owner",
    expectedVersion: 3,
    reviewRef: "review_owner_001",
    testEvidenceRefs: [],
  })
  pass("active_fixture_candidate_can_roll_back_with_version_history", () => {
    assert.equal(rolledBack.status, "advanced_fixture")
    assert.equal(rolledBack.candidate.status, "rolled_back_fixture_only")
    assert.equal(rolledBack.candidate.version, 4)
    assert.equal(rolledBack.candidate.rollbackOfVersion, 3)
    assert.equal(rolledBack.governanceFilesModified, false)
  })

  const rejected = advanceOwnerAIWorkDesktopCandidateFixture(skillCandidate, {
    action: "review_reject",
    actor: "owner",
    expectedVersion: 1,
    reviewRef: "review_owner_002",
    testEvidenceRefs: [],
  })
  pass("owner_can_reject_candidate_without_activation", () => {
    assert.equal(rejected.candidate.status, "rejected_fixture")
    assert.equal(rejected.candidate.version, 2)
    assert.equal(rejected.runtimeRuleChanged, false)
  })

  const belowThreshold = await makeAggregator(
    records([...baseEvents(), ...learningSignals().slice(0, 2)]),
  ).aggregate(REQUEST)
  pass("fewer_than_three_repeated_signals_create_no_candidate", () => {
    assert.equal(belowThreshold.status, "rollups_and_candidates_fixture_ready")
    assert.equal(belowThreshold.candidates.length, 0)
  })

  const crossOwnerRecords = records()
  crossOwnerRecords[0] = {
    ...crossOwnerRecords[0],
    ownerProfileId: "profile_other_owner",
  }
  const crossOwner = await makeAggregator(crossOwnerRecords).aggregate(REQUEST)
  pass("cross_owner_source_records_fail_without_partial_output", () => {
    assert.equal(crossOwner.status, "not_found_or_forbidden")
    assert.equal(crossOwner.allDailyDiaries.length, 0)
  })

  const missingCompany = await makeAggregator(
    records(
      [...baseEvents(), ...learningSignals()].filter(
        (sourceEvent) => sourceEvent.agentLabel !== "CompanyAgent",
      ),
    ),
  ).aggregate(REQUEST)
  pass("missing_core_agent_coverage_is_explicit", () => {
    assert.equal(missingCompany.status, "incomplete_core_agent_coverage")
    assert.ok(
      missingCompany.missingCoverage.includes("CompanyAgent:completed_work"),
    )
  })

  const unsafeEvents = [...baseEvents(), ...learningSignals()]
  unsafeEvents[0] = {
    ...unsafeEvents[0],
    statement: "api_key=sk-live-do-not-store",
  }
  const unsafe = await makeAggregator(records(unsafeEvents)).aggregate(REQUEST)
  pass("secret_like_source_is_blocked_without_echo", () => {
    assert.equal(unsafe.status, "blocked_unsafe_source")
    assert.equal(JSON.stringify(unsafe).includes("sk-live-do-not-store"), false)
  })

  const unverifiedEvents = [...baseEvents(), ...learningSignals()]
  unverifiedEvents[0] = {
    ...unverifiedEvents[0],
    evidenceStatus: "unverified" as "verified",
  }
  const unverified = await makeAggregator(records(unverifiedEvents)).aggregate(REQUEST)
  pass("unverified_source_is_blocked", () => {
    assert.equal(unverified.status, "blocked_unsafe_source")
  })

  const outsideEvents = [...baseEvents(), ...learningSignals()]
  outsideEvents[0] = {
    ...outsideEvents[0],
    occurredAtIso: "2026-09-03T00:00:00.000Z",
  }
  const outside = await makeAggregator(records(outsideEvents)).aggregate(REQUEST)
  pass("out_of_window_source_is_blocked", () => {
    assert.equal(outside.status, "blocked_unsafe_source")
  })

  const disabled = await makeAggregator(
    records(),
    ownerAIWorkDesktopDisabledAgentLearningRepository,
  ).aggregate(REQUEST)
  pass("default_repository_is_explicitly_unavailable", () => {
    assert.equal(disabled.status, "unavailable_no_persistence")
    assert.equal(disabled.failureCode, "agent_learning_schema_not_approved")
  })

  let invalidReadCount = 0
  const invalid = await makeAggregator(records(), {
    mode: "fixture_disposable",
    async loadPersonalPrivateEvents() {
      invalidReadCount += 1
      return { status: "found", records: records() }
    },
  }).aggregate({ ...REQUEST, dailyFocusDate: "not-a-date" })
  pass("invalid_request_is_rejected_before_auth_and_repository", () => {
    assert.equal(invalid.status, "invalid_request")
    assert.equal(invalidReadCount, 0)
  })

  const failed = await makeAggregator(records(), {
    mode: "fixture_disposable",
    async loadPersonalPrivateEvents() {
      throw new Error("sk-live-raw-repository-error")
    },
  }).aggregate(REQUEST)
  pass("raw_repository_failure_maps_to_safe_result", () => {
    assert.equal(failed.status, "failure_safe")
    assert.equal(JSON.stringify(failed).includes("sk-live-raw-repository-error"), false)
  })

  const unauthorizedAggregator = makeAggregator(records(), undefined, true).aggregate
  let unauthorizedMessage = ""
  try {
    await unauthorizedAggregator(REQUEST)
  } catch (error) {
    unauthorizedMessage = error instanceof Error ? error.message : "unknown"
  }
  pass("unauthenticated_entry_is_rejected", () => {
    assert.equal(unauthorizedMessage, "Unauthorized")
  })

  pass("runtime_and_nanda_keep_persistence_skill_ui_provider_and_external_writes_off", () => {
    assert.equal(OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_RUNTIME.durablePersistenceEnabled, false)
    assert.equal(OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_RUNTIME.databaseWriteEnabled, false)
    assert.equal(OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_RUNTIME.providerExecutionEnabled, false)
    assert.equal(OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_RUNTIME.productUiChanged, false)
    assert.equal(OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_RUNTIME.governanceFilesModified, false)
    assert.equal(OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_RUNTIME.skillFilesModified, false)
    assert.equal(OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_RUNTIME.runtimeRuleChanged, false)
    assert.equal(OWNER_AI_WORK_DESKTOP_AGENT_LEARNING_RUNTIME.externalRegisterable, false)
    assert.equal(result.nanda.externalRegisterable, false)
  })

  process.stdout.write(
    `${JSON.stringify(
      {
        taskId: "OWNEROS-005A",
        status: "PASS_PROTECTED_AGENT_LEARNING_FIXTURE_NO_SILENT_MODIFICATION",
        checkedAt: NOW.toISOString(),
        caseCount: cases.length,
        cases,
        proofSummary: {
          coreAgentCount: result.focusDailyDiaries.length,
          allDailyDiaryCount: result.allDailyDiaries.length,
          weeklyRollupCount: result.weeklyRollups.length,
          systemDailyRollupCount: result.systemDailyRollups.length,
          candidateCount: result.candidates.length,
          candidateKinds: result.candidates.map((candidate) => candidate.candidateKind),
          fixtureLifecycleVersions: [
            ruleCandidate.version,
            approved.candidate.version,
            activated.candidate.version,
            rolledBack.candidate.version,
          ],
        },
        runtime: result.runtime,
        nanda: result.nanda,
        gateClaims: {
          gateA6Achieved: false,
          gateAAchieved: false,
          humanAcceptanceReady: false,
          gmailSendAttempted: false,
        },
      },
      null,
      2,
    )}\n`,
  )
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`)
  process.exitCode = 1
})
