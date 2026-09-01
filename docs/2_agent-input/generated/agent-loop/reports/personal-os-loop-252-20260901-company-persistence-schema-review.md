# Agent Loop Evidence Report — Loop 252

## Task

- Task ID: `COMPANY-003`
- Title: Company persistence schema and migration review
- Date: 2026-09-01
- Agent: primary `/root`; bounded read-only reviewer `/root/loop246_readonly_review`
- Run ID: `goal-20260901T200000-loop-252-company-003`
- Start commit: `98b50140197d65c5ae6cf6f4f174632aaf4250cb`

## Source Docs Read

- `AGENTS.md`
- `MAN-000`, `MAN-001`, `PRD-001`, `PRD-005`, `ACC-001`, `MAN-002`, `ARC-028`, `RES-001`, `RES-002`, `RES-005`, `PLN-063`, active strategy/state/sprint/backlog and the last three loop reports
- `RPT-062`, `PLN-028`, `PLN-067`, `RES-034`, `RES-038`, `AUT-009`, schema/migration exemplars, `DBS-006`, `MIG-001`, current Prisma schema and Company BFF contract/service
- `PRD-004` is still absent from the release worktree and remains a known documentation defect.

## Scope

- In scope: overdue three-loop maturity review; exact Company scope/version/publication/C-level/source/retention schema proposal; additive migration review; structural proposal checker and fail-closed mutation tests; tracking and evidence.
- Out of scope: Prisma edits, migrations, DB connection/apply, seed/backfill, production repository, UI, UI Registry, Company writes, provider/deploy/Auth changes, public output, external agents and Gmail.

## Strategic Review

- Current launch level / target: formal L0; conditional M1/C3; Gate A is current target.
- Last three reports reviewed: Loops 249, 250 and 251.
- Last-three-loop delta: project/domain/DNS setup and revalidation plus protected Company read BFF proof.
- Repetition check: this is the overdue research-to-task review but it closes a named persistence ambiguity with executable schema/checker artifacts, not another status-only report.
- Current strongest blocker: current release/Auth and durable authorized module paths are unproven; `DEPLOY-002` exact approval is absent.
- Mapping: Gate A4, Gate B3, Gate C3/C4; `RES-001` and `RES-002`; `COMPANY-003`.
- More true after this loop: Company persistence has one internally coherent, adversarially checked, human-reviewable implementation boundary.

## Research / Reference Basis

- External primary sources: Prisma referential actions, indexes and transactions; PostgreSQL constraints and row security.
- Page requirement understanding score: 95/100, High.
- Completed rounds: 3 — local product/actor fit; schema/BFF/authz integrity; migration/retention/audit/proof/recovery.
- Selected pattern: explicit Company Workspace marker; exact-scope aggregate; immutable versions; mutable current publication projection backed by append-only audit; typed grant history; SourceAsset lineage; deterministic 180-day archive; no automatic purge.
- Rejected: arbitrary Team-as-Company authority, `isCurrent` on immutable version rows, append-only claim on mutable publication row, overwrite-only clearance, generic asset IDs, ProjectLink/PrivateAnnotation before authority, JSON blobs for launch-critical fields, cascade deletion and prototype backfill.
- Task shape updated: `COMPANY-003` is human-review-ready; `COMPANY-004` is the no-schema Guest-denial/formal-repository-contract slice.

## NANDA / Agent Protocol Alignment

- Applies: no. This loop changes no agent capability or routing.
- External registration: false.
- Trust boundary: external agents have no DB access; all future Company reads remain identity- and service-authorized.

## Changes

- Research: `RES-039`.
- Architecture: `SCH-009`, `MIG-011`.
- Executable proof: `scripts/check-company-persistence-schema-review.mjs`, package script and machine proof JSON.
- Tracking: `tasks.md`, `PLN-060`, `PLN-061`, `ACC-002`, `RPT-007`, `MAN-001`, Gate state and loop state.
- Formal report: `RPT-084`.
- Sub-agent touched files: none.

## Verification

| Command | Result | Notes |
|---|---|---|
| `node --check scripts/check-company-persistence-schema-review.mjs` | PASS | JavaScript syntax |
| `pnpm company:persistence-schema-review:check -- --out docs/2_agent-input/generated/agent-loop/reports/personal-os-loop-252-20260901-company-persistence-schema-review-proof.json` | PASS | 6 models; 10/10 mutations; 0 issues |
| `pnpm company:private-shared-read:proof` | PASS | 35/35 |
| `pnpm owner:visibility-capability:proof` | PASS | 48/48 |
| `pnpm owner:core-module-convergence:proof` | PASS | 40/40 |
| `pnpm owneros:qa-semantic:check` | PASS | 12/12 normal; 13 self-tests |
| `pnpm teamcollab:capability:check` | PASS | 20 built-in and 25 extended fixtures |
| `pnpm audit:ops:check` | PASS | 21 fields; 7 event families |
| `pnpm db:validate` | PASS | No DB connection |
| `pnpm db:generate` | PASS | Existing schema only |
| `pnpm exec tsc --noEmit --pretty false` | PASS | No type errors |
| `pnpm build` | PASS | Next.js 16 production build |
| `pnpm gate:all:check -- --allow-incomplete --out docs/2_agent-input/generated/agent-loop/reports/personal-os-loop-252-20260901-gate-all.json` | PASS truthful incomplete | 20/20 criteria blocked |
| JSON parse and `git diff --check` | PASS | Closeout packet and tracked diff are valid |

## Evidence

- Machine proof: `personal-os-loop-252-20260901-company-persistence-schema-review-proof.json`.
- Proposal count: 6 complete model blocks.
- Checker negative proof: 10/10 destructive mutations fail.
- Prisma schema hash unchanged: `21e10c0fa9ae3a0f9af6b968613b84664d0bd03a205935a80faa1e7c80d5dab4`.
- DB/provider actions: none.
- Product capability delta: implementation-ready persistence boundary only; runtime capability unchanged.
- Proof/blocker delta: schema ambiguity reduced to exact approval plus disposable implementation/proof.
- Gate score before/after: A 0/100, B 0/100, C 0/100; no Gate achievement changed.

## Remaining Risks

- No durable Company repository, signed-in owner path or two-profile pilot proof exists.
- `formal_database` repository mode and Guest denial must be defined without weakening the existing BFF.
- Schema and migrations cannot be implemented without exact owner approval.
- Deployment/Auth evidence remains independently approval-gated.

## Final Status

- Status: `HUMAN_REVIEW_REQUIRED`; Gate A/B/C `NOT_ACHIEVED`; human acceptance false; Gmail `NOT_TRIGGERED`.
- Recommended next task: Loop 253 short launch/Gate review, then `COMPANY-004` unless an exact authorized blocker-removal task preempts.
- Schema implementation approval phrase: `APPROVE_COMPANY_003_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION`.
