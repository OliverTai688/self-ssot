# OwnerOS Semantic Acceptance Harness Convergence Research

**Document ID:** `RES-030`

**Date:** 2026-09-01

**Status:** Implemented in Loop 233 `OWNEROS-QA-001`

**Scope:** Interface operability, backend operation catalog, owner access/evidence, Dashboard, Settings, Admin, Company, AI Input, Work, Research, Agent Command Center, BFF/service/view-model semantics, negative QA proof, and Gate truthfulness

---

## 1. Decision

Loop 233 began with four legacy source checkers, then the required regression exposed the same failure class in eight adjacent surface checkers. The executable scope therefore converges all 12 affected checkers so they verify the current protected product architecture rather than require superseded component names, tab names, or engineering prose inside normal product pages.

The selected acceptance chain is:

```txt
current route or screen
  -> current loader / BFF service
  -> current UI-safe view model or protected detail section
  -> current concise operating surface marker
  -> no-secret / no-public-output / no-unapproved-write boundary
  -> negative mutation proves the checker still fails closed
```

Passing this chain proves acceptance-harness alignment only. It does not prove a real owner session, database persistence, provider activation, deployment, Gate achievement, or human-acceptance readiness.

## 2. Strategic Review

- Primary product target: Gate A `OWNER_PRIVATE_AI_WORK_DESKTOP_READY` before Gate B and Gate C.
- Formal launch: `L0_LOCAL_PROTOTYPE`.
- Manual Ops: `M1_MANUAL_OPS_READY`.
- Conditional product maturity: `C3_ARCHITECTURE_GATE_READY`.
- Last three loops: Loop 230 produced a persistence research/schema review; Loop 231 added protected provider fixture runtime proof; Loop 232 refreshed the launch/Gate chain and isolated checker drift.
- Anti-repetition: pass. This third-loop research artifact is paired with executable checker changes and negative self-tests, not another report-only loop.
- Acceptance mapping: Gate C5 core-journey UI hardening prerequisite and the human-acceptance verification harness. No Gate criterion can pass from this static proof alone.

## 3. Whole-Site Gap Reassessment

| Surface | Current truth | Acceptance-harness implication | Next runtime gap |
|---|---|---|---|
| Frontstage/login | Public-safe root and functional email OTP/magic-link/local-dev OTP login exist | Check actual normalized-next, config gating, auth actions and no-secret behavior; do not require a readiness manual on `/login` | Real signed-in owner `/auth/status?proof=1` and Profile mapping |
| Dashboard/member | Daily command center loads a server contract and routes system proof to Admin | Validate `getDailyCommandCenter` → UI-safe queue → protected system-readiness handoff | Real owner/session and durable core data |
| Settings | Compact owner controls consume auth, permission, source, agent and owner-evidence summaries | Validate current BFF calls/model fields and explicit no-permission/provider/public-output boundaries | Real audited settings writes remain approval-gated |
| Admin/operator | Lightweight overview plus protected detail/owner-evidence section replace the old evidence wall | Validate overview/detail separation and the real owner-evidence section; do not require old catalog prose on the overview | Complete same-commit operator/deployment evidence |
| Backend/BFF | Backend operation and owner-evidence contracts remain in server-only services | Validate contract coverage, mapper construction, protected consumers and prohibited exposure | Some catalog rows are summarized rather than directly rendered; future UI work requires a named UI ID |
| Module surfaces | Shared shell now uses `project/library/agent/records/boundaries`; Company intentionally uses a custom concise lane surface | Validate the current tab semantics and distinct Company semantic slots | Research/Company persistence and full browser proof |
| Agent workspace/API/CLI | Registry, API, command, bus and provider-fixture checks exist and remain internal | Keep internal-only registry and no-external-registration assertions in regression | Durable task/message/diary and real provider operations |
| Multi-agent coordination | Internal contracts/proofs exist; no external/public runtime | Do not infer Gate B from static agent checks | Public Space, role/position context, transcript and intervention |
| NANDA readiness | Internal AgentFacts-lite inventory exists; `externalRegisterable: false` | No AgentFacts field or registry state changes in this task | Endpoint/auth/trust/rollback/human approval before any external registration |

## 4. Same-Issue Research Rounds

Although this is a QA harness task rather than a page implementation, three focused lenses were completed before code changes.

### Round 1 — Local product and code fit

Observed:

- `ModuleOperatingShell` implements the approved ARC-038 five-tab order: `project`, `library`, `agent`, `records`, `boundaries`.
- Finance, Chamber and Life still consume that shared shell.
- Company intentionally uses `ModuleGuard`, a Company lane resource index, readiness rows, AI proposal guidance, audit rows and locked boundaries without `ModuleOperatingShell`.
- `/login` implements email OTP, magic link and guarded local-dev OTP directly; it no longer renders `OwnerAccessReadinessContract` prose.

Selected: check current semantic structures and functional action wiring.

Rejected: restore obsolete `overview/operation/settings` tab literals, `libraryTabItem`, or the old Company component composition.

### Round 2 — BFF/service/view-model and actor routing

Observed:

- `buildBackendOperationCatalogSurfaceContract()` remains server-only and is integrated into `getAdminLaunchConsole()`.
- `/admin` uses a lightweight `getAdminLaunchOverview()` view model; protected deeper evidence is routed through `/admin/detail`.
- `/admin/detail/owner-evidence` uses `getAdminOwnerEvidenceSection()` and renders the actual `OwnerEvidenceConsoleContract` rows and prohibited-exposure summary.
- `/dashboard` consumes `getDailyCommandCenter()` and links proof work to protected system readiness.
- `/settings` consumes owner-evidence and auth/source/agent summaries into `SettingsHubModel`.

Selected: validate these current protected consumers and model fields, while treating full catalog rows as server contract evidence rather than requiring an obsolete page table.

Rejected: claim a direct catalog UI that no longer exists, or require every concise surface to import the same large readiness contract.

### Round 3 — Negative proof and Gate truthfulness

Observed:

- The old checkers had strong no-secret and forbidden-side-effect scans, but their positive assertions were coupled to stale strings.
- Simply deleting positive assertions would make the suite easier but weaker.

Selected:

- retain and broaden no-secret, no-Prisma/provider/env/public-registration scans on UI consumers;
- add at least one deterministic negative mutation/self-test to each corrected checker;
- add one aggregate `owneros:qa-semantic:check` proof that requires all 12 normal checks and all 12 checker-level self-test groups to pass;
- label the result as semantic harness readiness only.

Rejected: marker deletion without replacement, snapshot-only green checks, or any conversion of a static PASS into Gate evidence.

## 5. Implementation Contract

### 5.1 Interface operability

- Shared-shell required tab keys: `project`, `library`, `agent`, `records`, `boundaries`.
- Finance, Chamber and Life must retain `ModuleGuard`, `ModuleOperatingShell`, resource/proposal/audit/settings inputs and their risk/privacy boundary where applicable.
- Company must retain `ModuleGuard moduleKey="company"`, its lane resource index, readiness, AI proposal, audit and locked publication boundaries.
- Client Portal containment and build-manifest route coverage stay unchanged.

### 5.2 Backend operation catalog

- The catalog contract must retain operation IDs, auth/data/audit/idempotency/stop fields and high-risk approval rows.
- The server service must map the catalog and include it in the protected admin console contract.
- Current Admin overview and Settings view-model consumers must retain protected summaries and proof handoffs.
- UI/client files remain free of command execution, Server Actions, route handlers, secret-like values, Prisma/database clients and external-registration enablement.

### 5.3 Owner access

- `/login` must keep normalized internal `next`, current-user redirect, public Supabase config gating, email OTP request/verify, magic link request, guarded local-dev OTP and one-time-code semantics.
- Contract rows remain documented, but direct rendering of the readiness contract is not required.
- No URL, key, token, cookie, raw claim, Profile ID or private Work data may be embedded.

### 5.4 Owner evidence

- Server service keeps `OwnerEvidenceConsoleContract`, rows, summary, source refs and prohibited exposure.
- Dashboard keeps DailyCommandCenter and protected system-readiness handoff.
- Admin owner-evidence section must load the dedicated protected section service and render rows, pass/fail signals, primary owner action and prohibited exposure.
- Settings keeps the owner-evidence summary and proof handoff in a UI-safe model.

### 5.5 Negative self-tests

Each checker receives `--self-test`. It mutates one required semantic boundary in memory and passes only if its own validator rejects that mutation. `interface-operability` carries two distinct mutations, so the 12-checker aggregate contains 13 mutation cases. The aggregate command fails unless all normal checks and all negative self-tests pass.

### 5.6 Adjacent surface convergence discovered during regression

The initial implementation repaired interface operability, backend operation catalog, owner access and owner evidence. The mandatory adjacent regression then showed that Dashboard, Settings, Admin, Company, AI Input, Work, Research and Agent Command Center were still coupled to old display copy or superseded component composition.

Selected semantic replacements:

- Dashboard: `getDailyCommandCenter` → UI-safe action queue → owner proposal action → protected Admin handoff.
- Settings: auth/module/source/agent/evidence summaries → `SettingsHubModel` → concise protected control plane.
- Admin: `getAdminLaunchOverview` → summary/blockers → protected detail and owner-evidence routes.
- Company: current Company lanes, readiness, proposal guidance, audit rows and locked publication boundaries.
- AI Input: formal-readiness/source catalog loaders, live chat workflow, triage proposal, source/workflow inspection and explicit mock-state disclosure.
- Work: authenticated workspace/project index, Personal/Team role and read-only state, collaboration commands, proposal/audit/boundary panes.
- Research: prototype issue/source/writing navigation and readiness handoff only; no persistence or complete Research AI-workspace claim.
- Agent Command Center: owner role gate, operation catalog/message-bus backing, proposal packet, exactly one same-origin protected dry-run fetch, proof/audit/boundary drilldown and external-registration lock.

Rejected: treating a stale text assertion as a missing runtime feature, weakening no-secret/no-write scans, or promoting prototype Research semantics into a Gate claim.

## 6. NANDA Agent Protocol Gate

- Affected capabilities: verification of existing internal agent/operation readiness only.
- Identity/provider/lifecycle/endpoints/protocol/capabilities/skills/auth/trust/observability: unchanged.
- Registry state: internal only.
- External agent database access: false.
- `externalRegisterable`: false.
- Concrete protocol artifact: aggregate QA proof retains the no-external-registration assertion; no manifest or runtime capability is expanded.

## 7. Executable Task Shape

Task: `OWNEROS-QA-001`.

Files likely affected:

- `scripts/check-interface-operability.mjs`
- `scripts/check-backend-operation-catalog.mjs`
- `scripts/check-owner-access-readiness.mjs`
- `scripts/check-owner-evidence-console.mjs`
- `scripts/check-owneros-qa-semantic-convergence.mjs`
- `scripts/check-owner*-simplified-surface.mjs`
- `scripts/check-agent-command-center.mjs`
- `scripts/lib/owneros-semantic-surface-checker.mjs`
- `package.json`
- formal/generated task memory and evidence

Acceptance:

1. All 12 checkers pass against current code without product-page edits.
2. All 12 checker-level self-test groups reject 13 deterministic negative mutations.
3. Aggregate proof reports normal PASS and negative PASS for all checkers.
4. No auth/no-secret/public-output/provider/DB/external-registration guard is weakened.
5. TypeScript, DB validate/generate and production build pass.
6. Gate A/B/C and Gmail remain unchanged.

Stop conditions:

- no product UI or UI Registry lifecycle change;
- no Prisma/schema/migration or database access;
- no auth/permission final write;
- no provider activation, deployment, public output or external agent sharing;
- no Gate/launch/human-acceptance claim from static proof.

## 8. Next Route

After `OWNEROS-QA-001`, the shortest safe route remains:

1. `OWNEROS-004B` protected Inbox free-text return executor with idempotency and negative fixtures;
2. `OWNEROS-005A` sourced diary plus reviewed/versioned Rule/Skill candidate fixture;
3. A2/A5/A6 disposable private-owner vertical harness;
4. `OWNEROS-002C` disposable persistence implementation immediately if the exact approval arrives;
5. `AUTH-005` immediately when fresh signed-in owner evidence appears.

`PRD-004_next-stage-development-plan.md` remains absent in the release worktree and stays a required-reading warning.
