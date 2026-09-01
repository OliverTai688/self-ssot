# Source Connection Persistence And Loop 261 Maturity Research

**Document ID:** `RES-041`
**Task:** `AIINPUT-CONN-005`
**Date:** 2026-09-02
**Status:** Research complete; schema/auth/migration review required; no persistence or provider runtime enabled

## 1. Decision

The next Source Connection persistence boundary must be additive and owner-private. It separates:

```txt
ProviderAccount
  -> CredentialBinding (server-only reference, never a token)
  -> SourceConnection
    -> immutable ScopeVersion
    -> immutable PolicyVersion
    -> current SyncCursor projection
    -> append-only RunEvidence + OperatingAuditEvent
```

The existing `SourceConnection` row is too compressed: provider account, credential reference, scope, lifecycle, health, cursor, retention and compatibility metadata currently share one record. Runtime must not be enabled by filling more JSON into that row.

This research chooses:

- one authorized provider account reused by several independently managed connections;
- accountless RSS, while the five credentialed provider families require an owner-matched account;
- immutable scope and policy versions with same-connection current pointers;
- opaque server-only credential, scope-envelope and cursor references plus hashes/digests;
- separate connection lifecycle and health states;
- append-only run evidence and `OperatingAuditEvent` history;
- 180 active days followed by archive, with delete requests represented as archive transitions;
- additive compatibility for existing rows and the `GOOGLE_DOCS` enum;
- no automatic backfill from ambiguous `secretRef`, `providerAccountRef` or `metadata`.

The proposal remains owner-private. Team/Company sharing happens only through a later explicit context/repackaging grant, never by widening a source connection.

## 2. Strategic Review

- Formal launch remains `L0_LOCAL_PROTOTYPE`; conditional states remain `M1_MANUAL_OPS_READY` and `C3_ARCHITECTURE_GATE_READY`.
- Gate A/B/C remain 0/8, 0/6 and 0/6. This task advances prerequisites for Gate A7 and Gate C1/C2/C3; it achieves none of them.
- Loops 258 and 260 were runtime trust-boundary slices and Loop 259 was a current-commit launch review. Loop 261 is the due `RES-001`/`RES-002` research-to-task pass, not a repeated readiness display.
- The repeated shortest-path blockers remain signed-in owner Auth, approved durable repositories, configured provider/R2 paths and deployed-current-release evidence.
- After this review, another adjacent fixture-hardening loop is not preferred. The next source slice must be an explicitly approved disposable schema implementation, or the loop must hand the owner one consolidated approval/evidence request.

## 3. Local Reconciliation

### 3.1 What already exists

`prisma/schema.prisma` already contains `SourceConnection`, `SourceAsset`, `AIWorkflowRun`, `AIWorkItem`, `SourceNamingProfile`, `DataUnitProposal` and `ModuleWriteIntent`.

`MIG-003` records that these seven tables were unintentionally included in live migration `20260722084811_add_file_media_assets` when an unrelated `prisma migrate dev` diff applied all pending schema changes. The owner chose to retain the additive tables. This means a future migration must reconcile an existing valuable-database shape; it must not assume empty or absent tables.

Current application truth is still disabled:

- Source Workflow services hard-code database read/write disabled.
- Provider account, OAuth, webhook, polling and provider API runtime are disabled.
- RLS identity strategy and policies are not selected/applied.
- `AIINPUT-CONN-004` only returns a protected static provider/setup catalog.
- `OWNEROS-009` proves deterministic LINE/Drive/Gmail metadata continuity only; it does not persist or contact providers.

### 3.2 Current structural gaps

| Gap | Current evidence | Required correction |
|---|---|---|
| Account, credential and scope conflated | `SourceConnection.secretRef`, `providerAccountRef`, `scopeSummary`, `metadata` | First-class account, credential binding and versioned scope |
| Lifecycle and health conflated | one `SourceConnection.status` | separate lifecycle and health enums |
| Cursor embedded/implicit | `lastSyncAt`, `nextSyncAt`, metadata | explicit provider-scoped cursor projection |
| Policy unversioned | `inputMode`, retention class, metadata | immutable policy version and current pointer |
| Destructive ownership semantics | Profile and child relations use Cascade/SetNull | new relations use Restrict; deletion becomes archive |
| Duplicate identity undefined | no active account/scope uniqueness | owner/provider/subject and account/provider/scope partial unique indexes |
| Provider provenance drift | `GOOGLE_DOCS` remains selectable in schema | block new creation; preserve legacy provenance until reviewed remap |
| Audit incomplete | refs exist but no connector event catalog/writer | exact future catalog, append-only audit and run evidence |

## 4. Research Optimization Rounds

### Round 1 — Local data and migration archaeology

Selected: treat the current seven tables as valuable compatibility state and evolve them through expand/reconcile/enforce/contract phases.

Rejected:

- generating a clean create-all migration;
- dropping and recreating `source_connections`;
- treating the accidental migration as authorization to use the tables;
- automatically reading legacy JSON or refs as proven provider identity.

Requirement update: every migration path must start with read-only inventory and distinguish clean disposable targets from existing valuable databases.

### Round 2 — OAuth, account identity and provider cursors

OAuth Security BCP requires authorization transaction binding, PKCE and replay-resistant refresh-token handling. Google recommends state validation, offline-access review, incremental authorization and revocation. Drive change tokens belong to an account/change-feed context; Gmail history IDs can expire and require a full resync. LINE redelivery can duplicate or reorder events and must be verified from the raw body before parsing.

Selected:

- provider subject stored only as a keyed hash/fingerprint;
- tokens stored outside normal Source Workflow rows behind an opaque server reference;
- cursor values stored behind a server-only reference, with digests in run evidence;
- provider event/idempotency keys hashed;
- resync/reset is an explicit audited state, not a silent cursor overwrite.

Rejected:

- browser/localStorage token persistence;
- raw provider account IDs, native source IDs or cursors in DTOs/audit;
- one universal cursor field;
- treating webhook receipt as complete synchronization.

### Round 3 — Authorization, RLS, retention and operational recovery

Supabase RLS requires explicit policies and does not replace service authorization; service roles may bypass RLS. The repo still lacks an approved mapping between Supabase identity and `Profile.id`, so `auth.uid() = owner_id` cannot be assumed. Prisma migration baselining/reconciliation must reflect actual valuable-database history before deploy.

Selected:

- `requireUser()` first for protected BFF operations;
- server-derived owner predicates and same-owner/provider/account checks;
- Personal Private only for this slice;
- 180-day active window followed by archive, with no terminal purge;
- account revoke immediately stops credentials and dependent connections while preserving DB lineage;
- service authorization remains authoritative until a separately reviewed RLS identity strategy exists.

Rejected:

- enabling RLS with an unproven identity expression;
- Cascade or SetNull for new lineage relations;
- team/public access inferred from a connected source;
- overwriting immutable scope/policy history;
- silently purging provider records after revoke.

## 5. Provider Rules

| Provider | Account rule | Scope/cursor rule | First-pilot constraint |
|---|---|---|---|
| LINE | one server-owned Official Account/channel account | group/room scope; verified `webhookEventId` replay key | verify raw signature before parsing; no historical chat import claim |
| Google Drive | Google account required | folder/file scope; account/shared-drive change token context | prefer least-privilege `drive.file`; broader scopes require separate review |
| Gmail | Google account required | labels/query/thread scope; history ID with audited full-resync fallback | metadata first; restricted body scopes require separate verification/security review |
| GitHub | GitHub App installation account required | repository/branch/glob scope; delivery/change identity | read-only installation permissions |
| Telegram | bot identity required | chat scope; update ID cursor | webhook secret or polling, never both |
| RSS | no provider account | canonical safe feed URL; ETag/Last-Modified/item identity | SSRF, redirect, size, type and timeout policy |

New `GOOGLE_DOCS` connections are forbidden. A Google Doc is a Drive file subtype. Existing `GOOGLE_DOCS` rows stay paused/legacy until exact Drive provenance supports a reviewed reversible remap.

## 6. BFF And DTO Boundary

Protected operations use this order:

```txt
requireUser()
  -> execution/dependency mode gate
  -> validate opaque selector/action
  -> owner-scoped account/connection repository predicate
  -> same-owner/provider/current-version validation
  -> policy/capability/retention gate
  -> proposal or reviewed mutation
  -> append-only audit/run evidence
  -> whitelist UI DTO
```

OAuth callbacks are a special server boundary: they validate the server-generated state/PKCE transaction and the signed-in session before resolving the account. Provider webhooks are also special: they verify the provider signature on the raw body, resolve a server-owned endpoint mapping, deduplicate, and only then create an intake proposal. Neither accepts caller-supplied `ownerId`, account subject, credential ref, native scope ID or cursor.

UI DTOs may include opaque local IDs, provider family, redacted account/scope labels, lifecycle/health, policy summary, last/next timestamps and allowed actions. They exclude credential refs, provider subject/fingerprint, native scope IDs, raw scope envelope, raw cursor, payload, secrets and raw provider errors.

## 7. Retention And Archive Interpretation

- The aggregate is active for exactly 180 days from the last substantive human-approved account/connection change recorded as `retentionStartedAt`.
- `activeUntil = retentionStartedAt + interval '180 days'` is a named database check in the future migration.
- System health checks, sync attempts and cursor advances do not reset the 180-day clock.
- At `activeUntil`, the account/connection aggregate moves to archive; scheduled/provider activity stops.
- Delete requests set archive reason `OWNER_DELETE_REQUEST`; rows and lineage remain in the database archive.
- Account revocation immediately retires the external credential in the approved secret store, sets dependent connections unavailable/paused and writes audit evidence. Credential metadata remains archived; raw token material was never in these rows.
- Child scope/policy/cursor/run rows inherit active/archive visibility from their parent aggregate and remain queryable only through authorized archive tooling.
- Legal hold prevents archive export/removal transitions but does not reactivate provider access.

## 8. NANDA Agent Protocol Gate

- Affected capability: future IngestionAgent source-account/scope review and metadata-ingest proposals.
- Lifecycle: governance/schema/auth review only; no connector endpoint or agent endpoint was created.
- Identity/provider: no new agent identity; provider connections are data adapters, not externally registered agents.
- Trust: owner-private, proposal-only, no direct external-agent database or credential access.
- Observability: future connector runs require bounded run evidence and exact append-only audit actions.
- Registry: internal-only, not registered, `externalRegisterable: false`.
- Concrete artifact: `SCH-010`, `AUT-010`, `MIG-012` and the structural mutation checker.

## 9. Executable Next Slice

`AIINPUT-CONN-005A` — approved disposable implementation only:

- add the reviewed enum/model shape to a non-deployable migration draft;
- create a server-only repository factory that defaults disabled;
- run a self-created disposable PostgreSQL proof with two owners, two accounts, RSS, duplicate, cross-owner, version-pointer, revoke, archive and legacy rows;
- restore/cleanup the disposable target and emit machine evidence;
- do not contact providers, write credentials, apply RLS, mutate a configured database, add UI/routes, or enable product runtime.

Exact future approval phrase:

```txt
APPROVE_AIINPUT_CONN_005_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION
```

This phrase authorizes only the bounded disposable slice. It does not authorize configured/production database apply, OAuth, tokens, callbacks, webhooks, polling, provider calls, RLS, product writes, public output or external registration.

## 10. Acceptance And Stop Conditions

This research is accepted when `SCH-010`, `AUT-010`, `MIG-012` and `pnpm ai-input:connection-persistence-schema-review:check` agree on the seven-model split, migration history, authorization matrix, negative proof and disabled runtime truth.

Stop before:

- editing `prisma/schema.prisma` or creating a deployable migration;
- reading/writing configured or valuable database rows;
- token/credential/provider account writes;
- OAuth callback, webhook, polling, provider or network runtime;
- RLS policy apply or identity-strategy selection;
- Team/Company/public sharing, module final writes or external registration.

## 11. Primary Sources

- [OAuth 2.0 Security Best Current Practice (RFC 9700)](https://datatracker.ietf.org/doc/html/rfc9700)
- [Google OAuth 2.0 for web server applications](https://developers.google.com/identity/protocols/oauth2/web-server)
- [Google OAuth policy](https://developers.google.com/identity/protocols/oauth2/policies)
- [Google Drive API scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)
- [Google Drive changes](https://developers.google.com/workspace/drive/api/guides/about-changes)
- [Gmail users.history.list](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.history/list)
- [LINE webhook signature verification](https://developers.line.biz/en/docs/messaging-api/verify-webhook-signature/)
- [LINE webhook redelivery and event ordering](https://developers.line.biz/en/docs/messaging-api/receiving-messages)
- [Supabase Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Supabase API security](https://supabase.com/docs/guides/api/securing-your-api)
- [Prisma baselining](https://www.prisma.io/docs/orm/prisma-migrate/workflows/baselining)
- [Prisma Migrate CLI](https://www.prisma.io/docs/orm/reference/prisma-cli-reference#migrate)
