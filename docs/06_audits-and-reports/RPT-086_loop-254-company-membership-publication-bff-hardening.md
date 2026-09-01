# Loop 254 Company Membership, Publication And Repository Handoff Hardening

**Document ID:** `RPT-086`

**Date:** 2026-09-01

**Selected task:** `COMPANY-004`

**Status:** Completed runtime contract/proof slice; formal repository remains disabled; Gate status unchanged

## 1. Decision

The Company protected read BFF now closes the gap between generic Team membership and Company membership. An active Team `GUEST` no longer qualifies for Company Internal or C-level reads. Company Internal and C-level records still require an approved publication; C-level additionally requires the existing active exact Profile/workspace clearance.

The repository handoff now represents an injected `formal_database` mode without enabling it by default or importing Prisma/database/environment clients into the existing contract or service. Execution mode and repository mode must match exactly. The result separately reports whether a configured read was attempted and whether the protected formal load succeeded; default and disposable paths remain false.

This is a runtime authorization and proof delta, not a durable Company-data claim. The default product composition still returns `unavailable`, no configured database was connected, and Gate A4/B3/C4 remain `NOT_ACHIEVED`.

## 2. Strategic Review

| Candidate | Gate leverage | Risk reduction | End-to-end | Proof | Reversible / executable | Total | Decision |
|---|---:|---:|---:|---:|---:|---:|---|
| `COMPANY-004` | 4 | 5 | 4 | 5 | 5 | 23 | Selected runtime/proof slice |
| `DEPLOY-002` | 5 | 5 | 5 | 5 | 1 | 21 | Exact owner approval absent |
| `ENV-006` | 3 | 3 | 3 | 4 | 4 | 17 | Route to Loop 255 research cadence |

The last three completed loops were provider/readiness reconciliation, Company persistence research/schema review, and a launch/Gate review. After the proposal/evidence-heavy pattern, another architecture-only packet was rejected. `COMPANY-004` directly moves the Gate A4/B3/C4 authorization and repository-handoff prerequisites while remaining inside the no-schema/no-provider boundary.

## 3. Research And Framework Basis

No new requirement ambiguity was discovered. The implementation consumes the three completed Company research rounds in `RES-039`, the existing `RES-038` BFF decision, `AUT-009`, `SCH-009`, `MIG-011`, and current source code.

The bundled Next.js 16.2.4 data-security, BFF, and Server/Client Component guides were re-read. The selected pattern remains a server-only DAL/BFF that authorizes before mapping and returns a minimal DTO. No public Route Handler or product page was added.

Selected patterns:

- apply a Company-specific non-Guest membership gate before `AUT-009`;
- retain the stricter shared-publication gate already enforced structurally by the Company BFF;
- require an exact `formal_database` execution/repository pair;
- preserve the disabled default composition;
- distinguish configured-read attempted versus successful states;
- prove the formal path with an injected simulation while stating that the proof itself performed no configured DB read.

Rejected patterns:

- changing the generic Team capability contract so Guest loses unrelated Team workspace behavior;
- treating any active Team membership as Company authority;
- letting C-level clearance bypass publication;
- importing Prisma or `DATABASE_URL` into the BFF service;
- enabling the formal adapter or Company UI without schema/runtime approval and signed-in evidence.

## 4. Runtime Delta

Changed contract and service behavior:

1. `CompanyPrivateSharedReadRepository.mode` and dependency execution mode can represent `formal_database`.
2. The product default remains `protected_runtime_disabled` plus the disabled repository.
3. Mismatched execution/repository modes fail before repository load.
4. Formal results expose `configuredDatabaseReadAttempted` and `configuredDatabaseReadSucceeded`; the compatibility field `configuredDatabaseRead` is true only for an accepted successful formal load.
5. Company Internal and C-level candidates must resolve to an allowed non-Guest Team workspace decision before the existing visibility capability runs.
6. Approved publication remains mandatory for both shared lanes; C-level still requires active exact clearance.
7. Restricted body, owner notes, raw identity, provider secrets and raw repository errors remain outside DTO/audit output.

## 5. Proof

`pnpm company:private-shared-read:proof` passes 41/41 cases:

- 10 positive/composition cases;
- 31 negative/failure cases;
- active Team Guest denied for Company Internal;
- active Team Guest denied for C-level even with otherwise active clearance;
- approved Company Internal and approved-plus-cleared C-level remain allowed;
- proposed/unapproved shared records, missing/revoked/cross-scope clearance and inactive/cross-scope membership remain denied;
- exact formal-mode matching, mismatch refusal, successful simulation and failure-safe simulation pass;
- contract/service source scan confirms no Prisma client, configured DB/environment import or `DATABASE_URL` use.

The machine packet explicitly records `formalDatabaseContractSimulation=true`, `configuredDatabaseReadPerformedByProof=false`, no schema/migration/UI/write/provider/public/external action, and `gateA4Achieved=false`.

## 6. Verification

| Command | Result |
|---|---|
| `pnpm company:private-shared-read:proof -- --out ...loop-254...json` | PASS 41/41 |
| `pnpm owner:visibility-capability:proof` | PASS 48/48 |
| `pnpm teamcollab:capability:check` | PASS 20 built-in + 25 extended |
| `pnpm owner:core-module-convergence:proof` | PASS 40/40 |
| `pnpm owneros:qa-semantic:check` | PASS normal 12/12, negative 12/12, self-tests 13 |
| `pnpm company:persistence-schema-review:check` | PASS proposal-only, 10/10 mutations |
| `pnpm company:simplified:check` | PASS |
| `pnpm audit:ops:check` | PASS |
| `pnpm db:validate` | PASS |
| `pnpm db:generate` | PASS Prisma 7.8.0 |
| `pnpm exec tsc --noEmit --pretty false` | PASS |
| `pnpm build` | PASS Next.js 16.2.4 production build |

## 7. Gate, NANDA And Safety

- Formal launch remains `L0_LOCAL_PROTOTYPE`; Manual Ops remains M1; conditional maturity remains C3.
- Gate A/B/C remain `NOT_ACHIEVED`; no binary criterion becomes PASS from this local contract fixture.
- Gmail remains `NOT_TRIGGERED`; no connection or send action occurred.
- This human Company-read slice changes no agent identity, provider, lifecycle, endpoint, protocol, skill, manifest or registry state. NANDA does not apply; `externalRegisterable=false` and external agent DB access stays false.
- No product UI or Active UI ID, Prisma schema, migration, configured/disposable/production DB connection, publication/clearance final write, environment, Auth, provider, deployment, DNS, public output or external collaboration changed.

## 8. Next Slice

Loop 255 is the required `RES-001`/`RES-002` research cadence. It should combine that review with `ENV-006`, repairing current launch/Auth packet selection and omitting the already-completed Work proof step from the owner plan. It must remain a code/proof artifact, not a status-only report.

Exact `APPROVE_DEPLOY_002_PERSONAL_OS_PRIVATE_DEPLOYMENT_ENV_PROOF`, real `AUTH-005` owner evidence, or another exact reviewed approval may preempt according to the Gate prompt.
