# Source Provider Account Additive Migration Review

**Document ID:** `MIG-012`
**Task:** `AIINPUT-CONN-005`
**Date:** 2026-09-02
**Status:** `HUMAN_REVIEW_REQUIRED` / review only
**Apply state:** no SQL draft, no Prisma edit, no database read/write, no RLS/provider runtime

## 1. Non-Negotiable Current State

The future migration must not assume Source Workflow tables are absent.

Migration `20260722084811_add_file_media_assets` already created:

- `source_connections`
- `source_assets`
- `ai_workflow_runs`
- `ai_work_items`
- `source_naming_profiles`
- `data_unit_proposals`
- `module_write_intents`

`MIG-003` records that this happened as an unintended whole-schema `prisma migrate dev` side effect. The owner chose to keep the additive tables. Product DB reads/writes, RLS policies and connector runtime remain disabled.

Therefore `AIINPUT-CONN-005` creates no deployable or review-only SQL. A future implementation starts with an exact target-specific read-only inventory and a disposable rehearsal.

Machine truth:

```txt
liveApplyAuthorized: false
configuredDatabaseReadAuthorized: false
configuredDatabaseWriteAuthorized: false
productionDatabaseWriteAuthorized: false
prismaSchemaEditAuthorized: false
deployableMigrationAuthorized: false
rlsPolicyApplyAuthorized: false
providerRuntimeAuthorized: false
credentialWriteAuthorized: false
destructiveEnumRemovalAuthorized: false
automaticBackfillAuthorized: false
terminalPurgeAuthorized: false
```

## 2. Two Explicit Target Paths

### Path A — self-created disposable database

Allowed only after the exact approval phrase in section 10:

1. create an isolated local/Docker PostgreSQL target;
2. verify target fingerprint, database name, server address and empty/disposable marker;
3. apply the current canonical migration history;
4. apply a non-deployable additive draft generated from `SCH-010`;
5. insert bounded two-owner/provider/RSS/legacy fixtures;
6. run the full positive/negative/revoke/version/archive proof;
7. restore baseline or destroy the disposable target;
8. record commands, hashes, counts and cleanup evidence.

The proof runner removes configured database/provider/Auth fallback env values from child processes, rejects remote override URLs and pre-existing containers, and uses `try/finally` plus signal cleanup.

### Path B — valuable/configured database

Not authorized by this document.

Before any valuable-database migration can be proposed, an owner-approved read-only preflight must capture:

- `_prisma_migrations` rows/checksums and deployed application commit;
- exact table, enum, column, constraint, index, RLS/policy and trigger shape;
- row counts by owner/provider/status, without copying sensitive fields into evidence;
- null/non-null counts for `secret_ref`, `provider_account_ref`, `scope_summary`, `metadata`, `deleted_at`;
- `GOOGLE_DOCS` row count and whether exact Drive provenance exists;
- orphan/cross-owner/inconsistent relation counts;
- whether `operating_audit_events` writer catalog/trigger fingerprint matches the reviewed version;
- backup/restore readiness and forward-fix owner.

The preflight itself is a separate exact approval. It cannot be inferred from the accidental table creation.

## 3. Expand → Reconcile → Enforce → Contract

### Phase 1 — Expand

Add only nullable or independently insertable structures:

- new enums;
- `source_provider_accounts`;
- `source_credential_bindings`;
- `source_connection_scope_versions`;
- `source_connection_policy_versions`;
- `source_sync_cursors`;
- `source_connection_run_evidence`;
- nullable new `SourceConnection` account/current-version/fingerprint/lifecycle/health/retention/archive columns;
- indexes and `ON DELETE RESTRICT` foreign keys that are safe for the target data state.

Do not drop or rename physical legacy columns in the first phase.

### Phase 2 — Reconcile

Classify every existing `SourceConnection` without automatic provider access:

```txt
EMPTY_OR_CLEARLY_FIXTURE
EXACT_ACCOUNT_AND_SCOPE_PROVENANCE
LEGACY_GOOGLE_DOCS_EXACT_DRIVE_PROVENANCE
AMBIGUOUS_REFERENCE_OR_METADATA
REVOKED_OR_DELETED_LEGACY
OWNER_REVIEW_REQUIRED
```

Only exact, owner-reviewed rows may receive account/scope/policy/current-pointer records. Ambiguous rows remain paused/legacy and visible only through protected operator evidence.

No `secret_ref`, `provider_account_ref`, scope summary or JSON field is treated as a token, account identity or native scope without a separately reviewed parser and no-secret proof.

### Phase 3 — Enforce

After reconciliation counts are zero for blocking states:

- validate same-owner/provider/account foreign keys;
- validate same-connection scope/policy current pointers;
- create active account and active scope partial unique indexes;
- validate RSS/account and provider-account constraints;
- validate exact 180-day retention and archive coherence;
- add append-only protection for scope/policy/run evidence;
- confirm all new lineage foreign keys are `ON DELETE RESTRICT`;
- keep runtime disabled.

### Phase 4 — Dual-read/dual-write handoff

This phase is not authorized here. A future protected repository may read new fields with an explicit compatibility state and may dual-write only after disposable proof, configured target approval, signed-in owner proof and audit writer approval.

There is no mock fallback in formal mode. Product default remains `disabled_no_schema_or_runtime` until the formal repository is explicitly composed.

### Phase 5 — Contract

Destructive cleanup is a much later, separately approved migration after a sustained compatibility window and rollback/restore proof. It may retire legacy Prisma field names, but must preserve archived data and `GOOGLE_DOCS` provenance. Enum/value removal is not part of `AIINPUT-CONN-005A`.

## 4. Legacy `GOOGLE_DOCS` Plan

- Keep `GOOGLE_DOCS` in `SourceProvider` and the database enum.
- Reject new `GOOGLE_DOCS` drafts/activation in BFF/service code.
- Inventory existing rows without emitting provider/native identifiers.
- Remap only when exact Drive file/folder/account provenance exists and the owner approves the row set.
- Create a Google provider account, Drive connection, immutable scope/policy versions and audit/run evidence in one reviewed transaction.
- Preserve `legacyProvider = GOOGLE_DOCS`, original row ref/digest and Google Docs/Sheets/Slides MIME/subtype provenance.
- Ambiguous rows stay legacy/paused and `OWNER_REVIEW_REQUIRED`.
- Do not infer Drive folder ownership from display name, scope summary, freeform metadata or an opaque ref.
- Never delete or rewrite SourceAssets/provenance as part of provider remap.

## 5. Credential And Reference Plan

- Existing `secret_ref` and `provider_account_ref` are inventory inputs only.
- Raw token/secret values are forbidden in Source Workflow tables, SQL fixtures, logs and proof packets.
- A valid future binding stores only an opaque server secret-store reference and a digest.
- Moving/rotating/revoking actual credential material is a provider-specific secret-adapter task with its own approval and rollback.
- Account revoke stops all dependent connections immediately, but DB metadata and audit lineage remain archived.
- No credential material is seeded or simulated with production-shaped values.

## 6. Retention And Archive Migration

For a clearly empty/new row, set:

```txt
retentionStartedAt = substantive human-approved creation time
activeUntil = retentionStartedAt + 180 days
archivedAt = null
archiveReason = null
```

For an existing row:

- do not use `updated_at` as the retention basis because system operations may change it;
- use a proven substantive human-approved timestamp only;
- otherwise classify `OWNER_REVIEW_REQUIRED` and leave the new retention fields null until resolved;
- map legacy non-null `deleted_at` to an archive proposal, never a hard delete;
- cursor/run/health events do not reset retention;
- terminal purge is forbidden; legal hold remains preserved.

## 7. Required Disposable Proof

The approved disposable runner must prove:

1. current migration history applies before the additive draft;
2. additive draft applies twice only through clean reset/idempotent orchestration, never duplicate DDL;
3. two owners, two accounts for one provider, several connections per account and accountless RSS work;
4. cross-owner/account/provider mismatches fail;
5. active duplicate account identity and normalized scope fail while revoked/archive history can coexist;
6. `GOOGLE_DOCS` new activation fails and exact legacy remap preserves provenance;
7. ambiguous refs/metadata receive no automatic backfill;
8. scope/policy current pointers cannot cross connection;
9. append-only scope/policy/run rows reject update/delete;
10. cursor success/failure/reset behavior is atomic and evidence-linked;
11. revoke stops dependent connections and preserves SourceAssets/provenance;
12. 180-day and archive coherence constraints pass/fail correctly;
13. all new FKs are Restrict and no destructive cascade occurs;
14. UI mapper/audit/proof contain no credentials, raw IDs/cursors/payload/errors;
15. restore/cleanup leaves no container, anonymous volume, schema or process behind.

Required safe regressions include current Source Workflow schema/service/connector checkers, database validation/generation, typecheck and build.

## 8. Rollback And Forward-Fix

- Before valuable data exists, an approved disposable environment is destroyed after proof.
- After valuable data exists, rollback means feature-disable and forward-fix. Do not drop tables/columns or reverse enum changes ad hoc.
- Preserve old application compatibility during expand/reconcile phases.
- A failed new write path switches product composition back to disabled/old read state; it does not silently use mock data.
- Provider credentials have an independent kill/revoke path; DB rollback does not reactivate them.
- Every valuable-target change requires backup/restore evidence, deployed commit, migration checksum and operator runbook.

## 9. RLS And Runtime Separation

Schema proof does not select an RLS identity strategy. `AUT-006` remains authoritative:

- `auth.uid() = owner_id` is unproven;
- service-layer owner authorization remains mandatory;
- RLS policy apply is a separate approval and same-owner/cross-owner proof;
- provider activation is provider-by-provider under `AUT-007`;
- persisted connector audit writers require an exact `OperatingAuditEvent` action-catalog fingerprint;
- database existence or disposable proof does not enable product runtime or satisfy Gate A7/C1/C2/C3.

## 10. Exact Approval Phrase

The next bounded slice requires:

```txt
APPROVE_AIINPUT_CONN_005_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION
```

This authorizes only a non-deployable schema draft, server-only disabled repository boundary and self-created disposable PostgreSQL proof with cleanup.

It does not authorize configured/production DB read/write or apply, Supabase mutation, RLS, OAuth, token/secret writes, callbacks, webhooks, polling, provider/network calls, routes/UI, public output, module final writes, external database access or external registration.
