# Company Record Additive Migration Review

**Document ID:** `MIG-011`
**Task:** `COMPANY-003`
**Date:** 2026-09-01
**Status:** HUMAN_REVIEW_REQUIRED — no Prisma edit, executable SQL or database apply
**Related:** `RES-039`, `SCH-009`, `AUT-009`, `COMPANY-002`, `MIG-001`

## 1. Decision

The Company persistence change is additive. `liveApplyAuthorized: false`. This review creates no Company model in `prisma/schema.prisma`, no executable SQL and no directory under `prisma/migrations` or `prisma/migration-drafts`.

## 2. Expected Additive Delta

After exact disposable-only approval:

- add seven Company enums and six models from `SCH-009`;
- add named inverse relations to Profile, Workspace, SourceAsset and OperatingAuditEvent;
- add foreign keys with `ON DELETE RESTRICT`, ordinary indexes, a same-record current-version FK and reviewed PostgreSQL checks/partial unique indexes;
- create no Project, FileAsset, MediaAsset or private-annotation link in this first slice;
- do not expand the OperatingAuditEvent action catalog merely to install dormant tables; writer/catalog expansion needs its own exact fingerprint review;
- add no UI, public route, RLS policy, scheduler, provider or external-agent path;
- preserve every existing Work, Research, collaboration, source, library, Client Portal, Agent and audit row.

## 3. No-Backfill Decision

The new Company tables start empty. Existing Team Workspaces are not auto-designated as Company Workspaces. Current Company page rows and old local/mock proposal content are not trusted as real Company records and are not imported. `PLN-028` is specification evidence only.

Any later import needs a separate reviewed process that proves source provenance, Profile and workspace ownership, record type/lane, visibility, publication approval, version timestamps, retention start, idempotency and reversible reconciliation. It must not infer Company Workspace, C-level or publication from a Team Workspace, global role or old `confidentialityLevel` string.

## 4. Proposed Migration Sequence

### Phase A — Approved Review Draft

1. Re-read installed Prisma 7.8 schema/migration docs and canonical migration history.
2. Record current schema and audit constraint/trigger/index fingerprints.
3. Edit `prisma/schema.prisma` only after exact approval.
4. Run `pnpm db:validate` and `pnpm db:generate`.
5. Generate review-only SQL without connecting to or applying against a configured database.
6. Add named scope-XOR, retention, lifecycle, immutable-version, publication and grant constraints/indexes in the reviewed SQL draft.
7. Keep the SQL outside canonical `prisma/migrations` until review and disposable proof pass.

### Phase B — Owned Disposable Rehearsal

1. Create a fresh loopback-only PostgreSQL container/database owned by the run; reject remote targets, valuable-looking names and pre-existing containers.
2. Remove inherited configured DB/Auth/Supabase/provider environment from the proof child.
3. Apply canonical migrations and verify the expected pre-change fingerprint.
4. Apply the reviewed Company draft once.
5. Seed synthetic owner, marketing partner, Guest, outsider, two Personal Workspaces, two designated Company Workspaces, ordinary Team Workspace, memberships and SourceAsset rows only.
6. Prove private, approved Company Internal and approved/cleared C-level positive reads through an injected repository and existing `COMPANY-002` service.
7. Prove the negative matrix in section 6.
8. Prove archive/restore and migration backup/restore without terminal deletion.
9. Clean proof rows, database, container, port and anonymous volumes in `finally` and signal handlers.

### Phase C — Server-only Repository Review

1. Add a separate server-only Prisma repository factory; do not add Prisma/database imports to the existing `COMPANY-002` contract/service.
2. Extend the injected contract with `formal_database` mode and truthful `configuredDatabaseRead`; the product default remains disabled.
3. Select current record/version/publication/Company Workspace/non-Guest membership/typed grants plus `_count` SourceAsset references only.
4. Preserve the stricter Company rule: Company Internal and C-level both require approved publication; C-level also requires active `C_LEVEL_READ`.
5. Reload Profile/workspace/membership/publication/grant/source authority server-side; never accept caller authority.
6. Keep product composition disabled until an approved configured target and signed-in proof exist. Add no Company write Server Action in this phase.

### Phase D — Configured / Production Apply

Not authorized. It needs a new approval with exact target fingerprint, backup/recovery proof, SQL hash, drift report, row/catalog counts, deployment window, feature gate, forward-fix plan and owner plus marketing-partner acceptance script.

## 5. Transaction And Concurrency Rules

- version creation, current-version FK change, publication reset, retention refresh and audit append are one short transaction;
- publication approval reloads designated Company Workspace, non-Guest membership/role and current version, then writes decision projection plus audit atomically;
- typed grant/revoke reloads membership, grantor authority and last-Owner safeguard atomically;
- use serializable isolation with bounded retry for version, publication and grant conflicts;
- do not perform network/provider/R2 calls inside a database transaction;
- request hashes and optimistic versions make replays idempotent and stale reviews fail closed.

## 6. Required Negative Proof

- unauthenticated and missing Profile fail before repository use;
- guessed, missing and cross-owner record IDs coalesce to `not_found_or_forbidden`;
- Personal Private record cannot reference a Team/other owner's Personal Workspace or a Company Workspace;
- Company Internal/C-level record cannot carry private owner/workspace columns or `PRIVATE_THINKING` lane;
- ordinary Team Workspace without a `CompanyWorkspace` marker cannot hold Company authority;
- inactive/suspended/removed/left membership cannot read, propose, approve or grant;
- Guest cannot read Company Internal/C-level, propose/approve publication or receive/administer Company grants;
- member may propose but cannot approve publication;
- non-C-level member cannot read C-level; revoked, wrong-kind or wrong-workspace grant fails;
- non-designated admin cannot grant/revoke `C_LEVEL_READ`; only Owner may grant/revoke `C_LEVEL_ADMINISTRATION`;
- the last active workspace Owner safeguard cannot be bypassed;
- publication without approver/human approval/decision audit/timestamp fails;
- approved version must equal current version and belong to the same record; cross-record publication version fails;
- new substantive version or source change resets publication to `PROPOSED`;
- immutable record version update/delete fails; currentVersionId cannot point to another record;
- private-to-shared and C-level-to-internal in-place visibility changes fail; copy/version lineage is required;
- SourceAsset owner snapshot mismatch fails; shared/C-level derivation from a private source requires repackaging approval;
- the SourceAsset reference never grants source read and source IDs/bodies remain absent from normal shared DTOs;
- archived/expired records are absent from active reads but remain recoverable;
- `active_until` not equal to `retention_started_at + interval '180 days'` fails;
- product delete produces archive/audit only; no SQL delete or R2 object deletion occurs;
- audit fingerprint mismatch stops the rehearsal; dormant schema installation does not silently widen the action catalog;
- audit contains no Company text, identity, source body, provider payload or secret;
- public/Client Portal and external-agent reads remain impossible.

The positive/negative fixture must include two Profiles and two workspaces at minimum, plus a Guest, outsider and ordinary non-Company Team Workspace, so same-id/global-role/general-Team bypasses cannot pass.

## 7. Audit And RLS Boundary

The current server-side Prisma path continues to use `requireUser()`, service authorization and `AUT-009`. This review does not enable or claim RLS. If a Supabase Data API/browser-authenticated database path is later proposed, its grants, RLS policies, ownership/bypass behavior and negative proof require a separate review.

The schema may reference audit events, but the exact action catalog expands only with the first reviewed writer after the disposable target proves the existing catalog and append-only trigger fingerprint. Any mismatch stops; do not replace or widen an unknown constraint.

## 8. Recovery, Rollback And Forward-Fix

Before valuable data, the owned disposable rehearsal may drop the new Company objects after evidence capture and verify cleanup.

After any real Company history exists:

- disable repository/write composition through a reviewed feature gate;
- retain records, immutable versions, publication projection, grant history, source lineage and audit;
- restore from a tested backup only through an approved recovery runbook;
- correct schema/data through additive forward-fix with new audit evidence;
- do not drop Company tables, cascade-delete history, rewrite immutable versions, remove R2 objects or fall back to mock data.

Recovery proof includes backup creation, restore to another owned disposable target, row/constraint/index comparison, authorized-read replay and cleanup. It does not count as Gate C1 until performed on the approved rollout path with operator evidence.

## 9. Verification After Approval

```bash
pnpm company:persistence-schema-review:check
pnpm company:private-shared-read:proof
pnpm owner:visibility-capability:proof
pnpm owner:core-module-convergence:proof
pnpm teamcollab:capability:check
pnpm audit:ops:check
pnpm db:validate
pnpm db:generate
pnpm exec tsc --noEmit --pretty false
pnpm build
```

The disposable proof also verifies migration apply, migration fingerprint, all named constraints/indexes/triggers, two-Profile/two-Company-Workspace/Guest/outsider behavior, reconnect persistence, archive/recovery, proof cleanup and container/volume removal. Evidence exposes only safe counts, states, hashes and paths.

## 10. Approval Request

The next exact phrase is:

`APPROVE_COMPANY_003_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION`

It authorizes Prisma editing, review-only migration generation and an owned local/disposable DB rehearsal. It does not authorize configured/production DB apply, importing prototype data, Company Workspace designation or publication/grant final writes on a valuable DB, audit catalog expansion on a valuable DB, RLS activation, provider/deployment changes, public output, Client Portal exposure, external agent access/registration, Gate promotion or terminal purge.

## 11. Gate Impact

This review is a Gate A4/B3/C1/C3/C4 prerequisite only. Gate A/B/C remain `NOT_ACHIEVED`; Gmail remains `NOT_TRIGGERED`; human acceptance remains false.
