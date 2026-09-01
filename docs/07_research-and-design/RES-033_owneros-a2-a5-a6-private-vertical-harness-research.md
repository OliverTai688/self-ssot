# OwnerOS A2/A5/A6 Private Vertical Harness Research

**Document ID:** `RES-033`
**Date:** 2026-09-01
**Status:** Completed research-to-task bridge for Loop 236
**Scope:** Gate A2 conversation/provider proposal, Gate A5 Inbox return, Gate A6 agent diary/candidate, protected BFF sequencing, opaque correlation, fail-closed integration

## 1. Decision

Loop 236 selects `OWNEROS-QA-002`: compose the existing protected conversation/provider fixture, Inbox return fixture, and agent-learning fixture into one ordered Personal Private vertical harness.

The harness is a server-only disposable integration proof. It is not a durable workflow, real provider, UI, deployment, or Gate achievement claim. It exists to prove that the three components share an authorization boundary, preserve only opaque cross-stage references, stop downstream work when any stage fails, replay Inbox writes exactly once, and refuse a successful claim when the learning outputs do not carry the same correlation source.

## 2. Strategic Review

- Current formal launch level: `L0_LOCAL_PROTOTYPE`; the next binary target remains Gate A `OWNER_PRIVATE_AI_WORK_DESKTOP_READY`.
- Last three completed loops: Loop 233 converged semantic acceptance checks; Loop 234 implemented protected proposal-only Inbox return with exactly-once fixture semantics; Loop 235 implemented protected source-linked daily/weekly agent rollups and inactive Rule/Skill candidates.
- Strongest blockers: real owner Google auth and deployment evidence, approved durable conversation/Inbox/agent-learning persistence, R2 multi-context file library, real Work/Research/Company owner paths, real provider/connectors, and deployed no-mock proof.
- Repetition check: the previous two loops created runtime fixture services and executable negative proofs, not documentation-only cleanup. This loop advances from isolated component proofs to an end-to-end BFF integration path.
- Acceptance mapping: Gate A2/A5/A6 prerequisites, `RPT-062` main owner narrative, `PLN-067` Stages 2/3/5, and backlog row `OWNEROS-QA-002`.
- Expected delta: one component-level private-owner flow will be more true; Gate A remains false because durability, browser, real provider, connector, and deployment evidence remain absent.

## 3. Due RES-001 / RES-002 Gap Review

This is the required third-loop research-to-task review. The assessment uses `RES-001` and the `RES-002` operating-surface standard without initiating an unapproved product-page slice.

| Lens | Current state | Highest remaining gap | Loop 236 action |
|---|---|---|---|
| Public frontstage | Public-safe entry exists; formal launch remains L0. | Deployed auth/no-mock proof remains owner/operator work. | No change; do not expose the private vertical. |
| Member / owner | Simplified protected owner surfaces and isolated A2/A5/A6 contracts exist. | No component-level proof that one owner journey preserves authorization and correlation across all three. | Select the private vertical harness. |
| Admin / operator | Launch and evidence packets are inspectable; no-secret state exists. | No unified A2/A5/A6 vertical receipt yet. | Emit machine-readable integration evidence only; no Admin UI change. |
| Backend / BFF | Protected loader, provider fixture, Inbox executor, and learning aggregator pass separately. | Sequencing, downstream-stop behavior, and cross-stage correlation are unproven. | Add one typed server-only orchestrator. |
| Data / persistence | All three selected components use disabled production repositories and disposable fixtures. | Schema approval, DB durability, reload, migration, and recovery remain absent. | Preserve disabled defaults; do not edit Prisma or migrations. |
| Module operating surfaces | Work/Research/Company simplified desks exist with honest readiness states. | Real owner-path persistence and browser acceptance remain absent. | No page edit; route later runtime results through an approved UI ID. |
| AI agent workspace / operation API/CLI | Five existing core agents have source-linked fixture rollups and governed candidates. | The owner interaction that becomes agent evidence is not correlated across services. | Add correlation to daily, weekly, system, and candidate outputs. |
| Internal multi-agent coordination | Registry, bus, command center, and AgentFacts checks exist. | No authorization to expand Public Space or autonomous multi-agent writes. | Reuse existing identities only; no new agent or bus behavior. |
| NANDA / external protocols | Internal AgentFacts-lite posture exists; external registration is false. | Endpoints, auth/scopes, trust, rollback, public safety, and approval remain incomplete. | Keep internal protected fixture lifecycle and `externalRegisterable: false`. |
| Auth / provider / connectors / deploy | Contracts and readiness tooling exist. | Real signed-in owner, provider, LINE/Drive/Gmail, Vercel and no-mock evidence are missing. | No activation; retain Gate blockers. |

### Candidate scoring

| Candidate | Launch leverage | Safety / readiness | Score | Decision |
|---|---:|---:|---:|---|
| `OWNEROS-QA-002` A2/A5/A6 vertical harness | 48/50 | 46/50 | **94** | Selected; closes the isolated-component integration gap without new authority. |
| `OWNEROS-002C` disposable schema implementation | 50/50 | 42/50 | 92 | Blocked until exact `APPROVE_OWNEROS_002C_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION`. |
| `AUTH-005` real owner proof | 49/50 | 40/50 | 89 | Owner/browser evidence absent; preserve the existing handoff. |
| Gate A3 R2 multi-context slice | 43/50 | 39/50 | 82 | High value, but the current A2/A5/A6 path is already staged and ready to converge. |

## 4. Same-Issue Research Rounds

This is not a page-level UI task, so the Page Requirement Understanding Score Gate is not applicable. Three research rounds were still applied to the same backend/BFF issue.

### Round 1 — Local scenario and component fit

Selected: reuse `OWNEROS-002D`, `OWNEROS-002E`, `OWNEROS-004B`, and `OWNEROS-005A` through dependency-injected service boundaries; use one combined `/inbox` Personal Private fixture record with an owner message, provider-safe ContextPackage, and open free-text return path.

Rejected:

- Reimplementing authorization inside the vertical service.
- Creating a second conversation or Inbox data model.
- Passing owner/workspace/source ownership from the caller.
- Treating three independent green commands as an end-to-end proof.

### Round 2 — BFF, correlation, and failure boundary

Selected: preflight all caller inputs before stage execution; derive a deterministic opaque correlation hash; execute provider → Inbox → learning in order; pass only opaque component receipts to the next stage; require the correlation source in focus-day diary, weekly rollup, system rollup, and at least one inactive candidate.

Rejected:

- Carrying provider or owner reply bodies in the integration receipt.
- Logging owner/Profile/workspace identity.
- Starting stages concurrently.
- Continuing with “best effort” after an upstream denial or failure.
- Treating a ready learning response without the expected source ref as success.

### Round 3 — Acceptance, trust, and Gate truth

Selected: deterministic positive and replay proof plus invalid-input, secret-like reply, cross-owner, provider safety/failure, Inbox origin/failure, learning coverage/failure, and missing-correlation negatives. The output declares no durability, real provider, UI, governance mutation, public output, external access, Gate, or human-acceptance claim.

Rejected:

- Promoting fixture evidence to A2, A5, or A6 PASS.
- Activating a real provider or configured repository to strengthen the demo.
- Editing `AGENTS.md`, a `SKILL.md`, registry manifest, or runtime rule from a candidate.
- Adding a product UI without an active UI Registry ID and approved proposal.

## 5. Selected BFF Contract

```txt
caller-minimal request
  -> validate opaque ids, bounded text, and learning window
  -> provider fixture
       -> existing protected loader
       -> requireUser + Personal Private authorization
       -> provider-safe redacted proposal receipt
  -> Inbox return
       -> same protected loader boundary
       -> origin/lifecycle/policy/idempotency checks
       -> proposal-only opaque receipt
  -> agent-learning stage
       -> protected source repository
       -> five-agent focus coverage
       -> correlation source in diary/weekly/system/candidate
  -> no-body, no-identity correlation manifest
```

Any preflight or stage failure returns a typed safe result, records only the completed stage prefixes, and does not start a downstream stage.

## 6. NANDA Agent Protocol Gate

- Affected capability: sequencing existing protected provider-proposal, Inbox-return, and agent-learning component capabilities.
- Agent identities: reuse the five existing AgentFacts identities; no new module partner or external agent is created.
- Service lifecycle: `internal_protected_disposable_vertical_proof`.
- Provider: deterministic fixture only; no network or secret selection.
- Endpoints: none.
- Protocol: internal BFF service contract only.
- Auth/trust: authorization is inherited from existing protected component loaders; Personal Private, proposal-only, no autonomous action, no silent rule/skill change.
- Observability: opaque correlation plus no-body/no-identity stage audit and machine proof.
- Registry: not registered; `externalRegisterable: false`.
- Unchanged AgentFacts-lite fields: public endpoints, external protocols, auth scopes, external trust attestations, registry target, and external registration stay absent/blocked.

## 7. Executable Task Shape

| Field | Decision |
|---|---|
| Task | `OWNEROS-QA-002` |
| Scope | Typed contract, server-only orchestrator, disposable actual-component integration proof, research/acceptance/task/evidence updates |
| Acceptance | One Personal Private flow completes provider → Inbox → learning; correlation reaches focus diary, weekly/system rollup and candidate; repeated request replays exactly once; all failure classes stop downstream; result/audit contain no body, identity, secret, provider payload, or durability claim |
| Likely files | `src/lib/contracts/owner-ai-work-desktop-private-vertical.contract.ts`, `src/lib/services/owner-ai-work-desktop-private-vertical.service.ts`, proof script, package script, research/acceptance/loop memory |
| Verification | new 15-case proof; component regressions; semantic/agent regressions; TypeScript; Prisma validate/generate; production build; Gate A/B/C fail-closed checks; JSON/hash/diff validation |
| Stop conditions | No schema/migration/configured DB, product UI, real provider/network, Auth/permission final write, deployment, public/shared/C-level output, governance/skill/runtime mutation, external agent access/registration, Gate promotion, or Gmail send |

## 8. What This Does Not Prove

- A2 durable signed-in chat/context reload.
- A5 durable Inbox browser round trip.
- A6 persistent diary/candidate UI or real approved Rule/Skill activation.
- Real Google auth, R2 file library, Work/Research/Company real paths, LINE/Drive/Gmail connectors, private deployment, Gate A/B/C, or `HUMAN_ACCEPTANCE_READY`.

The next loop must run the short launch-level review due after four normal loops since Loop 232, then select the shortest still-authorized Gate A blocker.
