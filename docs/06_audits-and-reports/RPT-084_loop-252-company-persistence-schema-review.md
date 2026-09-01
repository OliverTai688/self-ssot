# Loop 252 — Company Persistence Schema And Migration Review

**Document ID:** `RPT-084`
**Task:** `COMPANY-003`
**Date:** 2026-09-01
**Status:** Human-review-ready proposal; no Prisma schema, migration or database apply

## 1. Outcome

Company persistence now has one reviewable, fail-closed implementation boundary instead of an ambiguous extension of the page prototype. The selected aggregate uses six proposed models:

1. `CompanyWorkspace` — explicit one-to-one designation of an existing Workspace as Company authority;
2. `CompanyRecord` — exact Personal Private or Company scope, current-version pointer and deterministic 180-day retention clock;
3. `CompanyRecordVersion` — immutable typed content and lineage;
4. `CompanyPublication` — current proposal/approval projection whose decision history remains in append-only operating audit events;
5. `CompanyWorkspaceGrant` — typed C-level read or administration grants with revocation and re-grant history;
6. `CompanyRecordSourceReference` — version-bound `SourceAsset` lineage with owner snapshot and explicit repackaging approval.

`ProjectLink`, `PrivateAnnotation`, File and Media lineage are deferred until their cross-module authorization and job boundaries are defined. No proposed model was added to `prisma/schema.prisma`, no executable migration was created, and no database was contacted.

## 2. Strategic Review

- Current formal launch level remains `L0_LOCAL_PROTOTYPE`; Gate A/B/C remain `NOT_ACHIEVED`.
- Loops 249–251 completed project/domain/DNS setup, Company protected read BFF proof and idempotent deployment-target revalidation.
- The current deployment still lacks exact `DEPLOY-002` authorization and current release/Auth evidence.
- The overdue `RES-001`/`RES-002` research cadence and Company persistence ambiguity were the strongest safe convergence work available.
- This loop moves a named Gate A4/Gate B3/Gate C3-C4 blocker from unbounded design ambiguity to an approval-gated schema, migration and proof shape. It does not claim runtime persistence or launch evidence.

## 3. Research And Reconciliation

`RES-039` scores requirement understanding 95/100 and completes three same-issue rounds:

1. local product/code fit, actor scopes and existing BFF authority;
2. schema integrity, BFF/repository and authorization boundaries;
3. migration, retention, audit, negative proof and recovery.

The initial seven-model draft was rejected after read-only adversarial review because prose-only model names could pass a marker checker, `isCurrent` contradicted immutable versions, publication lifecycle and audit references were inconsistent, clearance uniqueness prevented historical re-grants, any Team Workspace could become Company authority, and retention lacked a stable schema clock.

The revised proposal resolves those faults with:

- complete model blocks checked structurally rather than keyword presence;
- a real composite same-record current-version reference;
- a mutable current publication projection plus append-only audit history;
- active partial uniqueness for typed grant history;
- a separately approved Company Workspace marker;
- `retentionStartedAt` and a named 180-day database constraint;
- source scope snapshots and explicit cross-scope repackaging;
- Company-specific stricter rules: C-level reads require both approved current publication and active C-level clearance;
- explicit Guest denial in the future Company repository/service path.

Primary references used were Prisma referential actions, indexes and transactions plus PostgreSQL constraints and row-security documentation. RLS is defense in depth only; identity and service-layer authorization remain mandatory.

## 4. Proposal And Migration Boundary

`SCH-009` defines exact fields, foreign keys, indexes, constraints, record/version/publication/grant/source invariants, BFF DTO boundaries and prohibited expansion. `MIG-011` defines an additive, empty-table, no-backfill sequence with disposable-only apply, cleanup, rollback and configured-database stop conditions.

Implementation requires the exact future approval:

`APPROVE_COMPANY_003_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION`

Even after that approval, the first implementation must remain disposable/local, must not touch valuable configured data, and must not enable production Company writes, publication, C-level administration, public output or external registration.

The next no-schema slice is `COMPANY-004`: exclude Guest from Company reads and define a server-only `formal_database` repository factory/DTO contract without importing Prisma into the existing BFF service.

## 5. Verification

| Check | Result |
|---|---|
| `node --check scripts/check-company-persistence-schema-review.mjs` | PASS |
| `pnpm company:persistence-schema-review:check -- --out ...` | PASS — 6/6 model blocks, 10/10 negative mutations, 0 issues |
| `pnpm company:private-shared-read:proof` | PASS — 35/35 |
| `pnpm owner:visibility-capability:proof` | PASS — 48/48 |
| `pnpm owner:core-module-convergence:proof` | PASS — 40/40 |
| `pnpm owneros:qa-semantic:check` | PASS — 12/12 normal checks and 13 mutation checks |
| `pnpm teamcollab:capability:check` | PASS — 20 built-in and 25 extended fixtures |
| `pnpm audit:ops:check` | PASS — 21 fields across 7 event families |
| `pnpm db:validate` | PASS; existing Prisma schema remains valid |
| `pnpm db:generate` | PASS; client generation only, no database connection |
| `pnpm exec tsc --noEmit --pretty false` | PASS |
| `pnpm build` | PASS |
| `pnpm gate:all:check -- --allow-incomplete --out ...` | PASS truthful incomplete — all 20 criteria blocked |
| JSON parse and `git diff --check` | PASS |

The pre/post `prisma/schema.prisma` SHA-256 is `21e10c0fa9ae3a0f9af6b968613b84664d0bd03a205935a80faa1e7c80d5dab4`; its Git diff is empty. No Company migration directory exists.

## 6. Gate, Agent And Safety Truth

- Gate A/B/C: `NOT_ACHIEVED`.
- Human acceptance: false.
- Gmail: `NOT_TRIGGERED`; no send attempt.
- Gate A4 remains blocked on a durable/configured/deployed Company repository and signed-in owner path.
- Gate B3 remains blocked on signed-in two-profile Company pilot evidence.
- Gate C3/C4 remain blocked on durable archive/revocation/audit/adversarial isolation evidence.
- No UI, UI Registry state, Prisma schema, executable migration, configured database, provider, deployment, Auth, public output, Company final write, terminal purge or Gmail state changed.

This schema review does not create or alter an AI agent capability, identity, endpoint, protocol, skill, manifest or registry. The NANDA gate is not applicable and `externalRegisterable` remains false.

The bounded sub-agent performed read-only architecture/adversarial review, touched no files and made no external call. The primary agent owns the revised proposal, checker, integration and evidence.

## 7. Next Task

Loop 253 is due for the short fifth-loop launch/Gate review. Exact approved deployment/Auth/schema work may preempt. Otherwise the highest safe runtime-oriented candidate is `COMPANY-004`; it must remain no-schema and must not restore rule prose into product UI.
