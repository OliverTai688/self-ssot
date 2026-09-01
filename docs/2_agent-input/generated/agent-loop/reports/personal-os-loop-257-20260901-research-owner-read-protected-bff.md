# Personal OS Loop 257 — Research Owner Read Protected BFF Façade

## Task

- Task ID: `RESEARCH-BFF-019-RESEARCH-OWNER-READ-ISSUES-PROTECTED-BFF-FACADE`
- Run ID: `goal-20260901T231000-loop-257-gate-a-runtime-proof`
- Date: 2026-09-01
- Start commit: `9109c58ea22ee6236bbd6fffa4b604daaafdf76b`
- Agent: primary `/root`; no sub-agent used in this loop

## Outcome

The selected-field Research issues repository proved in Loop 246 now has a product-facing server-only façade. It resolves `requireUser()` before input or repository work, derives owner scope internally, accepts only bounded list/detail selectors, pairs execution and repository modes exactly, and defensively reconstructs the existing 14-key UI-safe DTO.

The product composition remains disabled. This loop connected to no configured database and added no UI, route, Server Action, schema, migration, provider, deployment or external surface. Formal launch remains L0; Gate A/B/C remain 0/8, 0/6 and 0/6; Gmail remains `NOT_TRIGGERED`; human acceptance remains false.

## Source Docs Read

- Required `AGENTS.md`, MAN-000/001/002, PRD-001/005, ACC-001/002, ARC-028, RES-001/002/005, PLN-060/061/063/067, RPT-062, active strategy/state/Gate prompt and state.
- Last three completed reports: Loop 254 Company membership/repository hardening, Loop 255 launch evidence consumer alignment and Loop 256 owner-source continuity BFF.
- Research architecture and runtime chain: `DBS-003`, `RESEARCH-BFF-010/012/013/018` contracts, services, repository, scripts and evidence.
- Current bundled Next.js 16.2.4 data-security and Backend-for-Frontend guides.
- Known required-reading defect: `PRD-004_next-stage-development-plan.md` remains absent and was not recreated.

## Scope

In scope:

- caller-minimal owner issues list/detail contract;
- `requireUser()`-first server-only composition;
- exact disabled/disposable/formal repository-mode pairing;
- disabled product repository with no-read unavailable state;
- generic missing/cross-owner detail outcome;
- defensive selected DTO reconstruction and no-content opaque audit;
- 42 positive/adversarial cases and existing Research/core regressions;
- product, architecture, acceptance, plan and loop memory updates.

Out of scope:

- configured or valuable database connection/read/write;
- Prisma schema/migration/seed changes;
- product UI, UI Registry, route handler or Server Action;
- formal repository activation, Research writes or shared Research grants;
- Auth/env/provider/deployment/DNS/Gmail/public/external-agent changes;
- Gate achievement or human-acceptance claim.

## Strategic Review

- Current target: Gate A `OWNER_PRIVATE_AI_WORK_DESKTOP_READY` from formal `L0_LOCAL_PROTOTYPE`; Manual Ops remains M1 and conditional product maturity remains C3.
- Last-three delta: Loop 254 added Company runtime/authz hardening; Loop 255 repaired evidence consumers during the research cadence; Loop 256 added the common protected LINE/Drive/Gmail continuity path.
- Repetition check: no hard repetition violation. Because Loop 255 was evidence-heavy and Loops 254/256 were runtime slices, Loop 257 correctly remained runtime/BFF/negative-proof rather than creating another readiness artifact.
- Strongest blockers: exact `OWNEROS-002C` and `DEPLOY-002` approvals, fresh signed-in `AUTH-005` evidence, durable R2/Company persistence and configured/deployed owner proof remain absent.
- Selected: `RESEARCH-BFF-019` at 24/25. Alternatives were `OWNEROS-004C` Inbox repository-mode hardening at 22/25 and `R2STORE-012` File Library resolver-mode hardening at 21/25.
- Acceptance mapping: Gate A4 configured Work/Research/Company owner path prerequisite; Gate C4 adversarial isolation prerequisite; `RPT-062` Scenario C and `PLN-067` Stage 3.
- More true: the already-proved Research repository can now be consumed through one authenticated product boundary without enabling configured reads or leaking repository payloads.

## Research / Reference Basis

- Local lenses: repository ownership/query/mapper contract; protected BFF composition; failure/mode/no-secret acceptance.
- External websites: none. The task changed no current provider API or deployment behavior. The current framework basis came from bundled Next.js 16.2.4 docs in `node_modules`.
- Page requirement score: not applicable; no page/UI task and Active UI ID remains `NONE`.
- Research cadence: not due. Loop 255 completed the last cadence; Loop 258 owes the next `RES-001`/`RES-002` review if exact approved work does not preempt.
- Selected pattern: server-only DAL/BFF; auth first; caller-minimal request; exact mode pair; owner-scoped repository; defensive DTO re-map; generic denial; disabled default.
- Rejected: Prisma/env import in the façade, caller owner identity, route/API expansion, direct raw DTO passthrough, disabled mode calling a repository, fixture evidence promoted to configured proof and another approval packet/readiness-only loop.
- Executable task shape was recorded in backlog, sprint, tasks, acceptance, `DBS-003`, `PLN-067`, `PRD-005` and `RPT-062`.

## NANDA / Agent Protocol Alignment

- Applies: no.
- Reason: this is an owner-authorized human Research read façade. It does not create, route, evaluate, expose or register a ResearchAgent capability.
- AgentFacts-lite and internal registry state are unchanged; external database access and `externalRegisterable` remain false.

## Changes

- Added `src/lib/contracts/research-owner-read-issues-protected-bff.contract.ts`.
- Added `src/lib/services/research-owner-read-issues-protected-bff.service.ts`.
- Added `scripts/research-owner-read-issues-protected-bff-proof.ts` and `pnpm research:read-issues-protected-bff:proof`.
- Added Loop 257 BFF proof, explicit Loop 246 disposable-regression packet and truthful all-Gate packet.
- Updated `DBS-003`, `PRD-005`, `PLN-060/061/067`, `RPT-007/062`, `ACC-002`, `tasks.md`, formal report/index and loop/Gate state.

## Verification

| Command | Result | Notes |
|---|---|---|
| `pnpm research:read-issues-protected-bff:proof -- --out ...` | PASS | 42/42; configured DB execution false; A4 false |
| `pnpm research:read-issues-disposable:check` | INITIAL EVIDENCE-CURSOR MISS | Default untracked latest path absent in release worktree; no code/proof semantic failure |
| `pnpm research:read-issues-disposable:check -- --docker-proof <Loop246> --child-proof <Loop246> --out ... --json` | PASS | Full disposable semantics plus 6/6 fail-closed mutations |
| `pnpm research:read-issues-service-authz-runtime:check` | PASS | Existing `requireUser()` preflight contract |
| `pnpm research:read-issues-selected-field-runtime-adapter:check` | PASS | Existing selected-field gate |
| `pnpm research:read-issues-adapter:check` | PASS | Existing mapper/interface proof |
| `pnpm owner:core-module-convergence:proof` | PASS | 40 cases; configured Research remains unavailable |
| `pnpm owneros:qa-semantic:check` | PASS | 12/12 normal, 12/12 negative, 13 self-tests |
| `pnpm db:validate` | PASS | Existing schema valid |
| `pnpm db:generate` | PASS | Prisma Client 7.8 generated |
| `pnpm exec tsc --noEmit --pretty false` | PASS | Whole project typecheck |
| `pnpm build` | PASS | Next.js 16.2.4 production build |
| `pnpm gate:all:check -- --allow-incomplete --out ...` | PASS truthful incomplete | All 20 criteria BLOCKED; no Gmail send |
| `git diff --check` | PASS | No whitespace errors before closeout |

## Evidence And Delta

- Machine proof: `personal-os-loop-257-20260901-research-owner-read-protected-bff-proof.json`.
- Disposable regression: `personal-os-loop-257-20260901-research-disposable-regression.json`.
- Gate packet: `personal-os-loop-257-20260901-gate-all.json`.
- Product capability delta: a protected owner-authenticated Research issues list/detail façade now exists over the selected-field repository.
- Proof delta: auth-first order, six mode mismatches, disabled no-read, fixture/formal success/failure, generic detail denial, strict input, malformed/oversized/mismatched output, raw-field stripping and opaque audit are executable.
- Blocker delta: A4 is no longer missing the repository-to-product BFF handoff, but configured/signed-in/deployed Research operation is still absent.
- Gate delta: none. A4/C4 and every Gate criterion remain blocked.
- External actions: no DB connection/write, schema/migration, UI, Auth/env, provider, deploy/DNS, Gmail, public output or external-agent action.

## Remaining Risks

- The formal repository is not composed into the default product path and no signed-in configured database read has been performed.
- Research workflow persistence beyond the transitional issues read, including sources/evidence/notes/outputs, audit and Personal/Team sharing, remains incomplete.
- `AUTH-005`, `DEPLOY-002`, `OWNEROS-002C`, `R2STORE-010` and `COMPANY-003` retain their approval/evidence boundaries.
- The BFF-018 semantic checker defaults to an untracked latest proof path; immutable Loop 246 paths pass when supplied explicitly. This evidence-cursor ergonomics issue does not invalidate the prior proof and should be handled during a future evidence-consumer task only if it becomes launch-critical.

## Final Status

- Status: `COMPLETED_PROTECTED_RESEARCH_BFF_NO_CONFIGURED_DB_NO_GATE_CHANGE`.
- Recommended next: exact approved durable/deployment/Auth work preempts. Otherwise Loop 258 must run the `RES-001`/`RES-002` cadence and select the shortest remaining runtime/durability gap, with `OWNEROS-004C` and `R2STORE-012` as current safe candidates.
