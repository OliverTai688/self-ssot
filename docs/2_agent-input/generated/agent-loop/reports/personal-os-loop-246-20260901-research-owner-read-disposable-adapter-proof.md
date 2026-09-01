# Agent Loop Evidence Report

## Task

- Task ID: `RESEARCH-BFF-018-RESEARCH-OWNER-READ-ISSUES-DISPOSABLE-ADAPTER-PROOF`
- Title: Prove the owner-scoped Research issues adapter against a self-created disposable database
- Date: 2026-09-01
- Run ID: `goal-20260901T171000-loop-246-research-bff-018`
- Agent: primary Codex loop agent; one read-only safety/repository reviewer, no sub-agent edits

## Source Docs Read

- `AGENTS.md` and all required reading named there
- Last three completed reports: Loops 243, 244 and 245
- `RES-001`, `RES-002`, `RES-005`, `RES-036`, `ARC-028`, `DBS-003`, `ACC-002`
- `RESEARCH-BFF-010` through `RESEARCH-BFF-017` contracts, services, checkers and generated packets
- Current Prisma Research models/migrations and current Next 16 server-only/BFF guidance already recorded in `RES-036`

## Scope

- In scope: injected server-only repository, local self-created Docker proof target, two-profile positive/negative proof, reconnect, selected-field/count/mapper proof, refusal tests, zero-row and container cleanup.
- Out of scope: configured/default Research repository, product UI/routes/actions, schema/migration source, configured/valuable DB, signed-in Auth, provider/deploy, Gmail, public output, external collaboration and Gate claims.

## Strategic Review

- Current launch level / target: formal L0; Gate A remains the next target.
- Last-three-loop delta: real Work DB proof, Work evidence-consumer alignment, then a three-round Research durability review selecting this real adapter proof.
- Repetition check: this loop produced executable runtime/proof code and actual disposable DB evidence, not another proposal-only packet.
- Current strongest blocker: signed-in owner evidence, exact conversation/R2 schema approvals, configured Research/Company paths, connector runtime and deployment remain absent.
- Acceptance / blocker mapping: `RESEARCH-BFF-018`, `ACC-002`, Gate A4 prerequisite only.
- More true after this loop: the existing owner-scoped Research DTO query is proven against real PostgreSQL with cross-owner denial and deterministic cleanup.

## Research / Reference Basis

- Requirement understanding: inherited 92/100 High from Loop 245 for this bounded non-UI proof.
- Required/completed rounds: 3/3 in `RES-036` — local schema fit; BFF/auth/data minimization; disposable proof and cleanup.
- Selected pattern: separate `server-only` repository with injected Prisma client; outer Docker lifecycle controller; isolated writable child; semantic evidence consumer.
- Rejected: importing `@/lib/db`, reusing an existing container, remote/configured targets, raw row evidence, provider/Auth activation and product-path enablement.
- Task shape: completed without scope expansion.

## NANDA / Agent Protocol Alignment

- Applies: yes, adjacent to Research-agent private-context access; no agent capability or manifest changed.
- Identity/auth/trust/visibility: protected profile identity, owner predicate before mapper, disposable local target, sanitized counts/booleans/hashes only.
- Registry state: internal protected only; external database access and `externalRegisterable` remain false.
- Concrete trust artifact: injected repository, guarded runner and fail-closed semantic checker.

## Changes

- Added `src/lib/services/research-owner-read-issues.repository.ts`.
- Added guarded child, Docker lifecycle and semantic checker scripts plus three package commands.
- Added actual/dry-run/refusal evidence packets and this report.
- Updated acceptance, task routing, sprint/completed/index and loop/Gate state.
- No product UI or configured runtime behavior changed.

## Verification

| Command | Result | Notes |
|---|---|---|
| `node --check scripts/research-owner-read-issues-docker-disposable.mjs` | PASS | Syntax |
| `node --check scripts/check-research-owner-read-issues-disposable-adapter.mjs` | PASS | Syntax |
| child dry run | PASS | Target absent; no DB access |
| Docker dry run | PASS | Self-created target readiness only |
| remote target refusal | PASS / expected exit 1 | Child not started |
| valuable-name refusal | PASS / expected exit 1 | Child not started |
| pre-existing exact-container refusal | PASS / expected exit 1 | Existing container untouched by runner, then test fixture removed |
| actual Docker disposable proof | PASS | Existing migrations, reconnect, owner denial, DTO and cleanup |
| `pnpm research:read-issues-disposable:check -- ...` | PASS | 6/6 negative self-tests |
| `pnpm research:model:check` and BFF-010..016 chain | PASS | Existing contract chain preserved |
| `pnpm owner:core-module-convergence:proof` | PASS | 40 checks |
| `pnpm owneros:qa-semantic:check` | PASS | 12/12 plus 13 self-tests |
| `pnpm gate:all:check -- --allow-incomplete` | PASS | A/B/C remain incomplete |
| `pnpm build` | PASS | Production route graph |
| `pnpm exec tsc --noEmit --pretty false` | PASS | Rerun after build; first concurrent run only raced `.next/types` regeneration |
| `pnpm db:validate` / `pnpm db:generate` | PASS | No schema change |
| `pnpm research:readiness:check` | EXPECTED EXISTING FAILURE | Four legacy page-copy markers conflict with concise UI/manual policy; no UI edit authorized |
| JSON/no-secret/container/port assertions | PASS | No raw IDs, URLs, emails, canary or live resource remained |

## Evidence

- Actual child proof: `personal-os-loop-246-20260901-research-adapter-proof.json`
- Docker lifecycle proof: `personal-os-loop-246-20260901-research-docker-proof.json`
- Semantic checker: `personal-os-loop-246-20260901-research-adapter-check.json`
- Refusal packets: remote, valuable-name and pre-existing-container JSON files for Loop 246.
- Product capability delta: a real server-only owner-scope Prisma repository exists for injection into explicitly authorized contexts.
- Proof delta: owner-positive/cross-owner-negative/reconnect/mapper/cleanup behavior is real PostgreSQL evidence.
- Blocker delta: disposable adapter uncertainty is removed; configured Auth/Research/Company/deploy evidence remains.
- Agent protocol delta: executable least-data, owner-private, non-registerable trust boundary.

## Remaining Risks

- The default product repository remains disabled, so this is not signed-in/configured owner evidence and does not close A4.
- `RESEARCH-BFF-017`, `AUTH-005`, Company persistence, connectors and deployment still require owner/environment evidence or explicit approval.
- The legacy Research readiness checker still asserts rule prose on `/research`; it must be retired or re-pointed through a separately authorized non-UI maintenance task, not repaired by reintroducing manuals into product UI.

## Final Status

- Status: DONE; Gate and formal launch unchanged.
- Recommended next task: Loop 247 launch-level review; rerank current Gate A blockers before selecting another implementation slice.
