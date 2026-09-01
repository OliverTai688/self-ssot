# Loop 261 Source Connection Persistence Boundary Review

**Document ID:** `RPT-092`
**Task:** `AIINPUT-CONN-005`
**Run ID:** `goal-20260902T013000-loop-261-aiinput-conn-005`
**Date:** 2026-09-02
**Status:** `HUMAN_REVIEW_REQUIRED`; proposal/checker complete; no Gate change

## Outcome

Loop 261 completed the due `RES-001`/`RES-002` research cadence and converted the AI Input Source Connection persistence gap into one reviewable, executable boundary:

- `RES-041` reconciles current code/data history and current provider/security practice;
- `DBS-002` now points the coarse account/scope shape to the refined aggregate;
- `SCH-010` defines seven complete model blocks and required SQL invariants;
- `AUT-010` defines owner-private BFF, OAuth/webhook exception, revoke/archive and DTO authorization;
- `MIG-012` separates disposable and valuable-database paths and forbids automatic legacy backfill;
- `pnpm ai-input:connection-persistence-schema-review:check` passes 17 structural mutation self-tests.

No Prisma model, migration SQL/directory, database row, RLS policy, credential, OAuth callback, webhook, polling job, provider API, product UI/route, public output or external registration was created or activated.

## Strategic Review

- Formal target: `L0_LOCAL_PROTOTYPE` toward human-verifiable Gate A, then Gate B and Gate C.
- Conditional state: `M1_MANUAL_OPS_READY` and `C3_ARCHITECTURE_GATE_READY`.
- Last three loops: Inbox execution trust hardening, current-commit launch review, File/Media resolver trust hardening.
- Anti-repeat: Loop 261 is the due research-to-task pass after runtime/proof work, not a third consecutive readiness artifact.
- Launch blocker mapping: this packet advances Gate A7 and Gate C1/C2/C3 prerequisites; signed-in Auth, durable configured repositories, provider consent/runtime and deployed-current-release evidence remain absent.
- More true after this loop: there is now one machine-checked answer for how a real provider account/connection can be persisted without conflating credentials, scope, policy, cursor, run evidence or audit, and without erasing the database's actual history.

## Research Findings

### Existing state

The seven Source Workflow tables already exist because migration `20260722084811_add_file_media_assets` unintentionally applied the pending Source Workflow schema during an unrelated File/Media migration. `MIG-003` records the owner decision to retain them. Runtime remains disabled.

The current `SourceConnection` conflates account reference, credential reference, scope summary, lifecycle, sync timing, retention and metadata; it also uses Profile Cascade and child SetNull relationships. Expanding that one row or JSON would not create a safe durable connector boundary.

### Selected pattern

```txt
SourceProviderAccount
  -> SourceCredentialBinding
  -> SourceConnection
    -> SourceConnectionScopeVersion
    -> SourceConnectionPolicyVersion
    -> SourceSyncCursor
    -> SourceConnectionRunEvidence
    -> OperatingAuditEvent
```

Key invariants:

- same owner/provider enforced with composite foreign keys;
- RSS is the only active accountless provider in this track;
- scope/policy versions and run evidence are immutable;
- current pointers cannot cross connections;
- current scope fingerprint supports an active partial unique index;
- cursor advance is evidence-linked and expiry becomes `RESYNC_REQUIRED`;
- all new lineage relations use Restrict;
- 180 active days begin from a substantive human-approved change, then archive;
- delete requests archive; terminal purge is absent;
- existing columns/relations and `GOOGLE_DOCS` provenance are retained for compatibility;
- ambiguous legacy refs/metadata are never automatically backfilled;
- normal DTOs exclude credential/scope/cursor refs, hashes, provider-native IDs, payloads and raw errors.

### Provider-specific implications

- OAuth uses state/PKCE transaction binding and server-side code exchange.
- Drive uses account/change-feed tokens and explicit approved folder/file scope; Google Docs is a Drive subtype.
- Gmail history expiry requires an audited full-resync decision.
- LINE verifies the signature on the raw body before parsing; stable event IDs handle duplicate/out-of-order redelivery.
- Provider credentials remain outside normal Source Workflow rows behind an opaque server reference.
- Supabase RLS cannot assume `auth.uid() = profiles.id`; service authorization remains mandatory until `AUTH-005` or a reviewed transaction claim exists.

Primary references are listed in `RES-041`, including RFC 9700, Google OAuth/Drive/Gmail, LINE webhook, Supabase RLS/API security and Prisma baselining/Migrate documentation.

## Migration And Recovery Decision

`MIG-012` defines:

1. self-created disposable path after exact approval;
2. separately approved read-only valuable-target inventory;
3. expand → reconcile → enforce → dual-read/write → later contract phases;
4. exact `GOOGLE_DOCS` provenance remap or owner-review-required legacy pause;
5. no inference from display names, summaries, metadata or opaque refs;
6. feature-disable plus forward-fix after valuable data exists;
7. provider credential revoke independent from DB rollback;
8. no RLS/provider/product runtime implied by schema proof.

The exact next approval phrase is:

```txt
APPROVE_AIINPUT_CONN_005_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION
```

It authorizes only a non-deployable additive draft, disabled repository factory and self-created disposable PostgreSQL proof with cleanup.

## Legacy Checker Reconciliation

`pnpm ai-input:migration-draft:check` initially failed because its 2026-06 invariant rejected any `OperatingAuditEvent` model. That assumption became stale after the separately reviewed `TEAMCOLLAB-005B1`/`TEAMCOLLAB-006` audit migrations.

The checker now accepts the model only when all exact later evidence exists:

- the audit table create migration;
- append-only trigger;
- constrained invitation action catalog migration;
- `DBS-006` implementation markers for the two reviewed Work writer families.

It still does not authorize an AI Input audit writer. The repaired regression passes.

## NANDA Agent Protocol Gate

- Applies: yes, because this governs future IngestionAgent source capabilities.
- Lifecycle: governance/schema/auth review only.
- Identity: no new agent; provider adapters are not registered agents.
- Endpoints/protocols: none added; internal-only.
- Trust: authenticated owner, no external-agent DB/provider/credential access, proposal-first.
- Observability: future runs require bounded immutable evidence and exact audit catalog.
- Registry: not registered; `externalRegisterable: false`.

Concrete AgentFacts-lite artifact: the account/scope/credential/observability boundary and structural proof across `RES-041`, `SCH-010`, `AUT-010`, `MIG-012`.

## Verification

| Command | Result |
|---|---|
| `pnpm ai-input:connection-persistence-schema-review:check` | PASS; seven models, 17/17 mutation self-tests |
| `pnpm ai-input:schema-review:check` | PASS |
| `pnpm ai-input:split:check` | PASS |
| `pnpm ai-input:service-runtime:check` | PASS; DB/provider runtime false |
| `pnpm ai-input:rls-audit-storage:check` | PASS; identity/RLS/audit runtime false |
| `pnpm ai-input:connector-runtime:check` | PASS; OAuth/webhook/polling/provider/secret/DB false |
| `pnpm ai-input:migration-draft:check` | PASS after exact later-audit reconciliation |
| `pnpm ai-input:connection-manifest:check` | PASS; six providers/six steps |
| `pnpm owner:source-continuity:proof` | PASS 39/39; deterministic LINE/Drive/Gmail only |
| `pnpm audit:ops:check` | PASS |
| `pnpm audit:storage-review:check` | PASS |
| `pnpm owneros:qa-semantic:check` | PASS 12/12 normal, 12/12 negative, 13 mutations |
| `pnpm agent:registry:check` | PASS; 15 manifests, zero external |
| `pnpm db:validate` | PASS |
| `pnpm db:generate` | PASS |
| `pnpm exec tsc --noEmit --pretty false` | PASS |
| `pnpm build` | PASS |
| JSON parse, no-secret/source scan, `git diff --check` | PASS |

## Gate And Safety Truth

- Gate A/B/C remain `NOT_ACHIEVED` at 0/8, 0/6 and 0/6.
- Gate A7 lacks real consent/setup/import/provenance/revoke/recovery and signed-in configured/deployed proof for LINE, Drive and Gmail.
- Gate C1 lacks production migration/recovery proof.
- Gate C2 lacks provider outage/retry/revoke/monitoring evidence.
- Gate C3 lacks persisted audit/retention/archive/offboarding end-to-end evidence.
- Gmail remains `NOT_TRIGGERED`; no Gmail lookup/send occurred.
- Human acceptance remains false.
- Active UI ID remains `NONE`; no product screen was selected or changed.
- No sub-agent was used in this loop.

## Next Decision

If the owner provides `APPROVE_AIINPUT_CONN_005_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION`, Loop 262 may execute only `AIINPUT-CONN-005A` in a self-created disposable target.

Fresh `AUTH-005` signed-in evidence, exact `APPROVE_OWNEROS_002C_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION`, `APPROVE_R2STORE_010_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION`, `APPROVE_COMPANY_003_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION`, or `APPROVE_DEPLOY_002_PERSONAL_OS_PRIVATE_DEPLOYMENT_ENV_PROOF` may preempt within its exact scope.

If none exists, the automation must issue one consolidated owner handoff and pause adjacent fixture/proposal work rather than continue low-leverage hardening.
