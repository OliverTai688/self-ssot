# Library Asset Context Grant Additive Migration Review

**Document ID:** `MIG-010`

**Task:** `R2STORE-010`

**Date:** 2026-09-01

**Status:** HUMAN_REVIEW_REQUIRED — no Prisma edit, executable SQL or database apply

**Related:** `RES-035`, `SCH-008`, `AUT-009`, `SCH-005`, `MIG-001`

## 1. Decision

The proposed change is mostly additive but includes two reviewed constraint transitions:

- Profile→File/Media asset foreign keys change from `CASCADE` to `RESTRICT` so Profile removal cannot bypass archive/no-purge policy.
- the exact append-only `OperatingAuditEvent` action catalog expands beyond Team collaboration to the reviewed asset grant/download/archive actions.

`liveApplyAuthorized: false`. This document contains no executable migration and creates no directory under `prisma/migrations` or `prisma/migration-drafts`.

## 2. Expected Delta

- add five enums from `SCH-008`;
- add four tables: mirrored File/Media context grant and origin context;
- add four retention fields to each existing File/Media asset table;
- add named relations and supporting indexes;
- add reviewed CHECK constraints and `NULLS NOT DISTINCT` unique indexes;
- replace the two owner FKs with `ON DELETE RESTRICT` without changing owner IDs;
- expand the exact audit catalog while preserving request-hash, empty-metadata, idempotency and append-only trigger invariants;
- preserve every existing asset ID, bucket, object key, hash, scan/visibility value and R2 object.

## 3. Backfill Plan

In one approved disposable transaction:

1. add nullable lifecycle fields;
2. set `active_until = created_at + interval '180 days'` for every File/Media asset;
3. set `retention_state = ACTIVE` when `deleted_at IS NULL`;
4. set `retention_state = ARCHIVED`, `archived_at = deleted_at` and a fixed legacy archive reason when `deleted_at IS NOT NULL`;
5. create exactly one `PERSONAL_PRIVATE`/default-module backfill grant only when the asset owner has exactly one active PERSONAL/OWNER Workspace membership;
6. stop and report assets with zero or multiple eligible Personal Workspaces; do not guess;
7. create no origin row from mock/localStorage labels or hrefs;
8. make lifecycle columns non-null where required only after zero invalid rows are proven;
9. replace asset owner FK actions and add custom constraints/indexes;
10. expand the audit catalog only after exact previous-catalog/trigger/index definitions match.

The default module for an existing asset is not safely inferable from File/Media rows. Backfill grants should use a reviewed `library` module key or pause for explicit classification; do not infer from filenames or current mock links.

## 4. Disposable Rehearsal

After exact approval:

1. create a loopback-only PostgreSQL target owned by the run;
2. apply canonical migrations and verify current asset/audit constraint fingerprints;
3. seed synthetic Owner/member/outsider Profiles, Personal/Team Workspaces, Projects, File/Media assets and clearances/publication fixtures;
4. generate and apply review SQL once;
5. prove preserved asset/storage snapshots and zero R2/network calls;
6. prove all named constraints, indexes, FKs and audit protections;
7. run two-user/two-workspace positive and negative grant/download eligibility fixtures;
8. prove 180-day archive transitions every grant/origin row without deleting asset rows or objects;
9. capture rollback/forward-fix and clean the owned disposable target.

## 5. Required Negative Proof

- missing/guessed/cross-owner asset and grant IDs are coalesced;
- File grant cannot reference Media and vice versa;
- grant asset/workspace/project mismatch is rejected;
- Project from another Workspace is rejected;
- Personal scope with Project and Team scope without Project are rejected;
- duplicate nullable no-Project scope is rejected by `NULLS NOT DISTINCT` uniqueness;
- Company/C-level/AI-proposal activation without reviewer and approval reference is rejected;
- pending/revoked/archived grants cannot authorize download or AI retrieval;
- archived/deleted/failed-scan asset cannot authorize download;
- non-C-level member cannot use C-level grant; revoked/wrong-workspace clearance fails;
- origin type/ref is validated by its type-specific service; persisted label/href is absent;
- Profile deletion cannot cascade-delete asset metadata;
- archive transition never calls R2 delete and no lifecycle auto-expiry is configured;
- a signed URL is never generated before authorization and never appears in audit/error evidence;
- NotFound/Unauthorized/provider errors map to UI-safe no-secret codes;
- append-only audit events cannot update/delete and unreviewed actions remain rejected.

## 6. Rollback And Forward-Fix

Before valuable data, the disposable rehearsal may drop the four new tables/enums and restore the original FK definitions after collecting proof.

After any real grant/origin history exists:

- disable new sharing and presigning behind a reviewed feature gate;
- retain all asset, grant, origin and audit rows;
- correct through an additive forward-fix;
- do not drop tables, cascade-delete metadata, remove R2 objects, recreate signed URLs, or fall back to mock links;
- preserve original asset/storage snapshots and export only redacted evidence.

Already issued presigned URLs remain usable until their five-minute expiry. Rollback/revoke stops new URL issuance but does not claim immediate bearer-token revocation.

## 7. Configured / Production Apply

Not authorized. It requires a separate approval containing:

- exact target fingerprint and tested existing migration/audit constraint state;
- backup and recovery evidence;
- reviewed SQL hash and drift report;
- row/backfill counts including ambiguous-owner rows;
- R2 inventory reconciliation without object mutation;
- deployment window, feature gate and forward-fix plan;
- owner plus marketing-partner signed-in positive/negative acceptance script.

## 8. Approval Request

The next narrow phrase is:

`APPROVE_R2STORE_010_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION`

It authorizes Prisma editing, review-only migration generation and an owned local/disposable DB rehearsal. It does not authorize configured/production DB apply, R2/network/object/lifecycle changes, permission publication/clearance final writes, deployment, public output, external agent access, Gate promotion or terminal purge.
