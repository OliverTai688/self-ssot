# OwnerOS Agent Diary And Rule/Skill Candidate Research

**Document ID:** `RES-032`
**Date:** 2026-09-01
**Status:** Implementation-ready research for `OWNEROS-005A`

## 1. Decision

Gate A6 should start with one protected, source-linked, disposable agent-learning runtime rather than a dashboard-only mock or direct skill-file mutation. It will aggregate authorized Personal Private evidence into per-agent daily diaries, per-agent weekly rollups, system-wide rollups, and inactive Rule/Skill candidates. A separate fixture-only lifecycle will prove review, versioning, simulated activation, rejection, and rollback while leaving `AGENTS.md`, every `SKILL.md`, runtime rules, and external registries unchanged.

The first core-agent set reuses existing AgentFacts-lite identities:

| Product role | Existing identity | Module |
|---|---|---|
| General Coordinator AI | `ProductManagerAgent` | product/coordinator |
| File Organization / AI Input AI | `IngestionAgent` | ai-input |
| Work AI | `WorkAgent` | work |
| Research AI | `ResearchAgent` | research |
| Company AI | `CompanyAgent` | company |

No parallel agent identity or public runtime is created.

## 2. Local Evidence

- `RPT-062` Scenario F requires every core agent to record completed work, thinking, blockers, source references, and next actions; the owner needs daily/weekly per-agent and system rollups; repeated instructions, corrections, and successful methods become reviewable candidates.
- `PLN-067` Stage 5 requires sourced diaries, candidate scope/evidence/risk/visibility/version, activation and rollback, with high-risk/formal/shared writes unable to bypass review.
- `ARC-020` and the generated AgentFacts-lite inventory are the source of truth for internal agent identity and keep every agent governance-only, internally discoverable, not registered, and `externalRegisterable: false`.
- `AGENT-011` provides the internal task/message/audit vocabulary and explicit proposal-only/no-write posture.
- `ARC-034` defines `DevExperienceMemory`, `DevSkillCandidate`, evidence-linked promotion, owner review, passing tests, and explicit skill-manifest rewrite approval.
- `AIDEVTEAM-005` asks for source-linked, time-aware, reviewable, reversible memory and candidate versioning; `.codex/skills` changes require separate explicit owner approval.
- `OWNEROS-002D`, `OWNEROS-002E`, and `OWNEROS-004B` establish the protected dependency-injection pattern: `requireUser()` at entry, Personal Private authorization, disabled production repository, deterministic fixture, typed safe failure, and no false Gate claim.
- No UI Registry ID is active; no product UI may change in this task.

## 3. Runtime Boundary

```text
request { windowStartIso, windowEndIso, dailyFocusDate }
  -> protected server-only aggregator
  -> requireUser()
  -> injected Personal Private source repository
  -> owner/workspace/source/agent/time/no-secret validation
  -> per-agent daily + weekly rollups
  -> system daily + weekly rollups
  -> repeated verified signal grouping
  -> inactive versioned Rule/Skill candidates
  -> UI-safe result + no-identity audit

candidate + explicit fixture lifecycle request
  -> owner/stale-version/evidence/transition checks
  -> approve/reject/activate_fixture/rollback_fixture
  -> governanceFilesModified=false + runtimeRuleChanged=false
```

The caller cannot submit an owner/profile/workspace id or source records. Production/default storage stays unavailable; only the injected disposable fixture supplies evidence.

## 4. Diary And Rollup Contract

For the selected focus date, every core agent must have verified Personal Private events for:

- completed work;
- current thinking;
- blocker state, including an explicit no-blocker observation;
- next action;
- at least one opaque source reference.

Daily and weekly output preserves source references, counts and time range. System rollups aggregate those agent summaries without erasing the per-agent source chain. Missing any core agent or required section returns an explicit incomplete-coverage state rather than a misleading complete diary.

## 5. Candidate Contract

- Only verified `correction` or `successful_method` signals can produce a candidate.
- A candidate requires at least three distinct events across at least two dates for the same agent, signal kind and normalized pattern key.
- Corrections produce `rule` candidates; successful methods produce `skill` candidates.
- New candidates start at version 1 as `pending_owner_review`, Personal Private, inactive, source-linked, and write-blocked.
- Candidate DTOs include scope, evidence, occurrence count, distinct days, risk, target kind, review/test requirements and rollback support. They contain no filesystem target path.
- Production governance activation is always blocked by this contract and requires a later individually approved skill/governance-file mutation task.
- Fixture-only activation exists solely to prove lifecycle/version/rollback semantics. It never changes a runtime rule, `AGENTS.md`, `SKILL.md`, registry record, or provider state.

## 6. Three Same-Issue Research Lenses

### Round 1 — Product and identity fit

Selected: reuse five existing AgentFacts-lite labels and map the owner’s product names onto them.

Rejected: inventing `GeneralCoordinatorAI` or `FileOrganizationAI` as new runtime agents; aggregating all fifteen governance agents into the owner’s first product diary; diary cards without evidence links.

### Round 2 — BFF, authorization, and provenance

Selected: `requireUser()` plus injected owner/workspace-scoped source repository, strict Personal Private/source/time/no-secret validation, disabled default repository, and UI-safe derived DTOs.

Rejected: client-supplied source events; caller-supplied owner id; localStorage diary truth; direct Prisma; provider summarization; partial cross-owner filtering; raw adapter/audit payload exposure.

### Round 3 — Learning governance and acceptance

Selected: deterministic aggregation plus thresholded candidate generation and an explicit fixture lifecycle for owner review, optimistic version checks, test evidence, simulated activation, rejection and rollback.

Rejected: one observation creating a rule; silent self-modification; direct `.codex/skills` output; LLM-decided activation; unversioned overwrite; activation without tests; fixture proof promoted to Gate A6 PASS.

No external research was required. This slice chooses no current model/provider, memory engine, framework API, auth provider, deployment target, public protocol, or external registry behavior.

## 7. NANDA Agent Protocol Gate

This task expands an internal agent-learning capability and therefore runs the NANDA Gate.

| AgentFacts-lite field | Posture |
|---|---|
| identity | Existing five agent URNs plus `owner-ai-work-desktop-agent-learning-aggregator` service identity |
| provider | none |
| lifecycle | internal protected disposable aggregation and candidate fixture |
| endpoints | none |
| protocols | internal BFF/service contract |
| capabilities | source-linked diary aggregation; daily/weekly rollup; inactive candidate generation; fixture lifecycle proof |
| skills | no skill invoked, created, activated, or edited |
| auth | `requireUser()` plus owner/workspace/source validation |
| trust | Personal Private, proposal-only, explicit owner review, no silent mutation |
| observability | deterministic proof, opaque source refs, safe audit envelope |
| registry | existing agents remain not registered; aggregator not registered; `externalRegisterable: false` |

The concrete artifacts are a typed contract, protected server-only aggregator, deterministic fixture, candidate lifecycle simulator, and negative proof.

## 8. Executable Task Shape

### Scope

- Add the typed diary/source/rollup/candidate/lifecycle/result contract.
- Add the protected aggregator, disabled repository, fixture repository and fixture-only lifecycle transition function.
- Add one replayable package proof covering the five agents and failure boundaries.
- Update product/architecture, acceptance, backlog, sprint, completed log, Gate/loop memory and evidence.

### Acceptance

1. Five existing core-agent identities produce source-linked focus-day diaries and weekly rollups, plus system rollups.
2. Missing agent/section coverage is explicit and cannot be reported as complete.
3. Three verified repeated corrections or successful methods across at least two days create inactive version-1 Rule or Skill candidates; lower counts do not.
4. Cross-owner, unknown-agent, unverified, out-of-window, malformed, secret-like and unavailable inputs fail closed.
5. Candidate lifecycle proves owner-only review, stale-version rejection, test-required fixture activation, rejection and rollback.
6. Actual governance activation remains blocked and no result contains a filesystem target or changes rules/skills.
7. Output and audit omit raw owner/workspace identity, secrets and raw repository errors.
8. Gate A6 and Gate A/B/C remain `NOT_ACHIEVED` until durable signed-in UI/deployed evidence and separately approved activation/rollback proof exist.

### Verification

- `pnpm owner:agent-learning:proof`
- `pnpm agent:registry:check`
- `pnpm agent:bus:check`
- `pnpm owneros:qa-semantic:check`
- `pnpm exec tsc --noEmit --pretty false`
- `pnpm db:validate`
- `pnpm db:generate`
- `pnpm build`
- `git diff --check`

### Stop conditions

- Stop before editing `AGENTS.md`, any `SKILL.md`, `.codex/skills`, agent registry manifests, runtime rule files, Prisma schema/migrations, or configured DB.
- Stop before product UI without an owner-named UI Registry ID and approved proposal.
- Stop before provider calls, provider secrets, Auth/permission final writes, deployment, public/shared/C-level output, external agent access, or registration.
- Stop if owner/workspace/source checks, five-agent coverage, evidence thresholds, version conflict, tests, rollback, no-secret audit, or fail-closed default storage proof is missing.
