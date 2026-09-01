# Company Persistence And Loop 252 Maturity Research

**Document ID:** `RES-039`
**Task:** `COMPANY-003`
**Date:** 2026-09-01
**Status:** Completed research-to-schema-review decision; no Prisma, migration, database, publication or clearance write authorized

## 1. Decision

Company needs one durable, versioned record aggregate rather than three disconnected strategy tables or a generic JSON document store. The aggregate must keep these scopes structurally distinct:

- `PERSONAL_PRIVATE`: one Profile and that Profile's Personal Workspace; only the `PRIVATE_THINKING` lane;
- `COMPANY_INTERNAL`: one active Company/Team Workspace; only approved formal publication;
- `C_LEVEL`: one active Company/Team Workspace; approved formal publication plus active exact Profile/workspace C-level clearance.

A private record never changes visibility in place. Publishing private thinking creates a new Company-scoped record/version with a source-lineage reference, then enters proposal and human approval. The private source remains private. C-level content cannot be silently declassified: a Company Internal result requires another reviewed copy/version and publication decision.

The executable outcome of this research is a proposal-only packet:

- `SCH-009_company-record-publication-clearance-schema-proposal.md`;
- `MIG-011_company-record-additive-migration-review.md`;
- `pnpm company:persistence-schema-review:check`.

The next separately approved slice may edit Prisma and rehearse on an owned disposable database only. This loop does not authorize it.

The review also creates `COMPANY-004` as a no-schema runtime follow-up: explicitly reject Guest in Company reads, preserve the Company-specific C-level publication-plus-clearance gate, and make a disabled-by-default future `formal_database` repository mode representable without importing Prisma into the current BFF service.

## 2. Strategic Review

- Formal launch remains `L0_LOCAL_PROTOTYPE`; Gate A is the ordered target.
- Loop 249 established the approved project/domain/DNS chain, Loop 250 added the Company protected read BFF, and Loop 251 reconciled repeated provider approval while fixing a stale readiness evidence cursor.
- The current release deployment/env/Auth proof remains behind exact `DEPLOY-002` approval. The strongest safe Gate A4 progression is the named `COMPANY-003` persistence review.
- This task directly closes `COMPANY_003_SCHEMA_MIGRATION_REVIEW_PENDING`; it is not generic documentation cleanup.
- More true after this loop: Company persistence, publication, C-level clearance, source lineage, audit, retention, migration, recovery and negative proof have one human-reviewable contract and fail-closed checker.

`PRD-004_next-stage-development-plan.md` remains absent from the release worktree. The review therefore relies on `PRD-001`, `PRD-005`, `RPT-062`, `PLN-028`, `PLN-067`, `AUT-009`, `RES-038`, owner decisions OD-01/02/04 and current code/schema evidence.

## 3. RES-001 / RES-002 Cadence Review

Loop 252 is an overdue research-to-task review. The review inspected the required maturity lenses before selecting the data slice:

| Lens | Current Company gap | Routing consequence |
|---|---|---|
| Frontstage | Company data must never appear in public or Client Portal output | no public Company route or output |
| Member / owner settings | no persisted C-level clearance or Company publication authority | schema first; settings/UI later and separately approved |
| Admin / operator | no archive, publication, clearance or recovery audit surface | define audit catalog and safe future read model |
| Backend / BFF | `COMPANY-002` is executable but the default repository is disabled | preserve the BFF; add a later server-only repository factory |
| Module operating surface | Company remains an explicit prototype | no UI cutover until durable repository and UI Registry approval |
| Real data | no Company tables exist | additive schema review is the shortest safe prerequisite |
| AI agent workspace | Company AI must not convert private thought into shared truth | proposals only; human publication approval remains mandatory |
| Agent API / CLI | no Company final-write command is safe | keep high-risk writes disabled |
| Multi-agent coordination | Company/C-level context could leak through Public Space | exact-scope lineage and `AUT-009` remain mandatory |
| NANDA readiness | no agent identity/capability changes in this slice | `externalRegisterable=false`; external agents receive no DB access |

Selected task: finish the Company persistence review now, then require the exact disposable-only approval before Prisma implementation. Rejected routing: another deployment readiness check, a Company page redesign, a generic audit dashboard, or a publication write path before storage and negative authorization are proven.

## 4. Requirement Understanding

This is a data/BFF review, not a page task; the page requirement score gate is not applicable. Research understanding is **95/100 — High**.

| Dimension | Score | Evidence |
|---|---:|---|
| Actor/job clarity | 20/20 | owner, member, Company Admin, designated C-level admin and non-C-level member boundaries are explicit |
| PRD/local evidence fit | 19/20 | current BFF, owner decisions and scenario audit align; `PRD-004` is missing |
| Data/BFF/API clarity | 19/20 | Company Workspace designation, aggregate, immutable versions, publication projection, typed grants, SourceAsset lineage and repository handoff are defined |
| Reference-pattern confidence | 14/15 | current Prisma/PostgreSQL relation, transaction, constraint and index behavior were checked |
| Risk/auth/public-output clarity | 15/15 | final writes, configured DB, declassification, public output and external agents remain blocked |
| Acceptance/verification clarity | 8/10 | static checker is executable; disposable DB and signed-in proof require later approval |

## 5. Research Optimization Rounds

### Round 1 — Local Product, BFF And Existing-Schema Fit

Selected:

- preserve all five `COMPANY-002` record types and four lanes;
- make one `CompanyRecord` the stable identity and `CompanyRecordVersion` the immutable content history;
- use exact Profile/Personal Workspace ownership for private records and a one-to-one Company Workspace marker for shared/C-level records;
- keep `COMPANY-002` identity-before-repository and minimal DTO boundary unchanged;
- use explicit relations to existing Profile, Workspace, SourceAsset and OperatingAuditEvent records; defer Project/File/Media linkage until their capability/grant contracts can be preserved.

Rejected:

- applying the old `PLN-028` tables directly: they predate workspace, publication, clearance and retention decisions;
- using the Company page's static rows as backfill or formal data;
- reusing Work tables or joining Company authority through caller-supplied project state;
- adding a public Route Handler or UI cutover.

### Round 2 — Relational Integrity, Versioning And Retention

Selected:

- explicit `onDelete: Restrict` for Company history and audit-linked records;
- named row-local PostgreSQL `CHECK` constraints for scope/lane/lifecycle/publication coherence;
- a real same-record `currentVersionId` FK, immutable versions, one current publication projection and a partial unique index for one ACTIVE typed grant;
- repository transactions for cross-table membership, workspace type, clearance authority, last-Owner and Project/workspace consistency;
- `activeUntil = retentionStartedAt + 180 days`, where private uses the last substantive human update and shared/C-level uses the last substantive reviewed update; then reversible archive with no automatic terminal deletion;
- no backfill because current Company content is prototype/mock.

PostgreSQL notes that a `CHECK` should describe the current row and is not a safe way to inspect other table data. Cross-table facts therefore remain transaction/service checks with disposable negative proof. PostgreSQL also supports partial unique indexes and `NULLS NOT DISTINCT`; both require reviewed migration SQL when the Prisma representation is incomplete or preview-dependent.

Rejected:

- JSON-only structured strategy data: it weakens constraints, indexes and migration review;
- separate unversioned initiative/competitor/partnership roots: publication and retention would drift across tables;
- cascade deletion or a scheduled hard-delete job;
- trusting a nullable unique constraint to collapse all null scope values without reviewed SQL.

### Round 3 — Publication, C-level Authority, Audit And Recovery

Selected:

- members may create proposals; Company Owner/Admin approves publication and visibility with a human approval reference;
- Company Owner or explicitly designated C-level administrator may grant/revoke clearance; only the Owner can designate a C-level administrator;
- the last active workspace Owner cannot be removed through this capability;
- record versions and audit events are append-only; the current publication projection may change state only while each proposal/decision/replacement remains preserved by separate audit references;
- private-to-shared and C-level-to-internal changes create a new record/version with lineage rather than mutating visibility;
- every final publication, clearance, archive, restore and copy decision references an append-only no-secret audit event;
- configured/production apply requires target fingerprint, backup/recovery evidence, reviewed SQL hash, drift, window and owner acceptance.

Rejected:

- in-place visibility updates;
- C-level authority inferred from global `UserRole`, UI state or a caller claim;
- generic audit JSON containing Company text, reasons or source bodies;
- enabling RLS without a separately reviewed end-user database identity path. App-layer `requireUser()` and service authorization remain the current boundary.

## 6. Primary Sources

- [Prisma referential actions](https://docs.prisma.io/docs/orm/v7/prisma-schema/data-model/relations/referential-actions) confirms that relation delete/update actions map to database foreign-key behavior; this supports explicit `Restrict` for history.
- [Prisma indexes](https://docs.prisma.io/docs/orm/prisma-schema/data-model/indexes) documents partial-index support and the preview/custom-SQL boundary that must be reviewed against the installed Prisma version.
- [Prisma transactions](https://docs.prisma.io/docs/orm/v7/prisma-client/queries/transactions) documents atomic multi-write transactions and serializable isolation/retry behavior for concurrency-sensitive reviews.
- [PostgreSQL constraints](https://www.postgresql.org/docs/current/ddl-constraints.html) defines row-local checks, foreign keys, partial unique indexes and `NULLS NOT DISTINCT` behavior.
- [PostgreSQL row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) states that enabled RLS with no applicable policy defaults to deny; this review does not claim or enable RLS because the current Prisma server path and end-user DB identity strategy need separate proof.

These sources define platform behavior only. Product authority remains governed by the owner decisions and `AUT-009`.

## 7. Executable Task Shape

### Scope

- proposal-only schema and additive migration review;
- exact model/enums/index/check/backfill/audit/rollback boundaries;
- static checker that fails if proposed models or executable migration appear prematurely;
- acceptance/backlog/sprint/task/evidence updates.

### Acceptance

- `SCH-009` reconciles the five Company record types, Company Workspace designation, private/shared/C-level scopes, immutable typed version content, current publication, typed grants, SourceAsset lineage, audit and 180-day archive;
- `MIG-011` defines additive order, no-backfill, disposable rehearsal, negative proof, forward-fix and configured-apply prerequisites;
- the checker passes without any proposed Company model in `prisma/schema.prisma` or Company migration directory;
- `COMPANY-002` and `AUT-009` regressions still pass;
- Gate A/B/C and Gmail status remain unchanged.

### Likely Next Implementation Files

After exact approval only: `prisma/schema.prisma`, a review-only migration draft, a server-only Prisma repository factory injected behind `COMPANY-002`, disposable proof scripts and acceptance evidence. Product UI remains separate.

Without schema approval, `COMPANY-004` may safely harden only the BFF contract/service/fixture around Guest denial and formal repository injection semantics; it performs no DB read/write and does not enable the formal adapter.

### Stop Conditions

Stop before Prisma or migration editing in this loop; any configured/production DB read/write; publication/clearance/permission final write; Company UI cutover; public/Client Portal output; provider/deployment mutation; external agent access/registration; terminal purge; Gate or launch claim.

## 8. Next Approval Boundary

The exact next phrase is:

`APPROVE_COMPANY_003_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION`

It authorizes Prisma editing, review-only migration generation and proof against an owned local/disposable PostgreSQL target. It does not authorize configured/production DB apply, importing prototype data, Company publication or C-level clearance final writes, RLS activation, provider/deployment changes, public output, external agents, Gate promotion or terminal purge.

## 9. Gate And NANDA Impact

- Gate A4 remains `NOT_ACHIEVED`: review artifacts are not durable owner data.
- Gate B3 remains `NOT_ACHIEVED`: fixture/review evidence is not a two-user signed-in C-level isolation proof.
- Gate C1/C3/C4 remain `NOT_ACHIEVED`: no migration recovery, deployed audit/retention or adversarial runtime proof exists.
- This human persistence review does not create or change an agent capability, endpoint, provider, protocol, skill, manifest or registry entry. `externalRegisterable=false`; external agents receive no database access.
