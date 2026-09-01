# Loop 250 — Company Private / Shared Read BFF

**Document ID:** `RPT-082`  
**Task:** `COMPANY-002`  
**Date:** 2026-09-01  
**Status:** Completed server-only contract and disposable proof; formal persistence and Gate A4 remain incomplete

## 1. Outcome

Company now has a protected read BFF contract that can distinguish owner-private thinking, approved company-internal knowledge and C-level records without trusting caller-supplied authority or reusing the page's static prototype rows.

The production composition remains explicitly unavailable because no formal Company persistence exists. This is an authorization and DTO capability delta, not a configured database, deployed runtime, browser journey, Gate A4 or human-acceptance claim.

## 2. Strategic Selection

Loop 249 completed the approved project/domain/DNS setup, but the target still serves an older Production commit. `DEPLOY-002` cannot run without the separate exact token `APPROVE_DEPLOY_002_PERSONAL_OS_PRIVATE_DEPLOYMENT_ENV_PROOF`.

The strongest safe Gate A fallback was the unresolved Company portion of A4:

- Work has real disposable persistence proof and an existing protected service;
- Research has a selected-field repository and real disposable PostgreSQL proof;
- Company had only `AUT-009`, a convergence fixture and a hard-coded prototype page.

`COMPANY-002` therefore creates the missing Company-specific protected read contract while stopping before schema, configured database, UI and final high-risk writes.

## 3. Research And Selected Pattern

`RES-038` scores requirement understanding 94/100 and completes three rounds:

1. Local product/code fit: preserve prototype rows as non-formal and add an independent server-only BFF.
2. Data/BFF/authorization: identity first, server-loaded relationships, per-row `AUT-009`, minimal DTO and coalesced denial.
3. Lifecycle/proof/persistence split: active window plus archive exclusion, adversarial fixture, and separate `COMPANY-003` schema/migration review.

The implementation follows current bundled Next.js 16 Data Access Layer guidance: server-only authorization and minimal DTOs. It adds no Route Handler or Server Action.

## 4. Capability Added

- `src/lib/contracts/company-private-shared-read-bff.contract.ts`
  - caller-minimal record, visibility and bounded-list selectors;
  - Company object and lane vocabulary;
  - repository fact, UI-safe DTO, explicit state and no-secret audit contracts;
  - disabled runtime and external-registration flags.
- `src/lib/services/company-private-shared-read-bff.service.ts`
  - `requireUser()`-shaped identity before repository access;
  - disabled default repository;
  - structural, lane, publication and active-retention checks;
  - `AUT-009` authorization before mapping;
  - targeted missing/denied coalescing and safe failure behavior.
- `scripts/company-private-shared-read-bff-proof.ts`
  - disposable in-memory repository only;
  - 35 deterministic positive, negative and failure cases;
  - machine-readable proof packet.

Authorized DTOs expose id, type, lane, title, summary, status, visibility, source count and update time. Restricted body, owner notes, raw identity/workspace facts, provider values, secrets and raw errors remain outside result/audit.

## 5. Verification

| Check | Result |
|---|---|
| `pnpm company:private-shared-read:proof` | PASS — 35/35; 8 positive/composition, 27 negative/failure |
| Personal Private / Company Internal / C-level positives | PASS |
| Cross-owner/workspace/membership/publication/clearance/lifecycle negatives | PASS |
| Targeted missing/denied coalescing | PASS |
| Restricted body / owner notes / raw identity / raw error absence | PASS |
| `pnpm owner:visibility-capability:proof` | PASS — 48/48 |
| `pnpm owner:core-module-convergence:proof` | PASS — 40/40 |
| `pnpm owneros:qa-semantic:check` | PASS — 12/12 normal, 13 negative mutations |
| `pnpm company:simplified:check` | PASS — prototype remains explicit |
| `pnpm db:validate && pnpm db:generate` | PASS — schema unchanged |
| `pnpm exec tsc --noEmit --pretty false` | PASS |
| `pnpm build` | PASS |
| `pnpm gate:all:check -- --allow-incomplete` | PASS truthful incomplete — all 20 criteria blocked |
| `git diff --check` | PASS |

## 6. Gate And Safety Truth

- Formal launch: `L0_LOCAL_PROTOTYPE`.
- Gate A/B/C: `NOT_ACHIEVED`.
- Gmail: `NOT_TRIGGERED`; no send attempt.
- Human acceptance: false.
- Gate A4 remains blocked because Company has no durable/configured/deployed repository or signed-in owner path.
- Gate B3 remains blocked because a disposable two-Profile fixture is not a signed-in two-user company pilot.
- Gate C3/C4 remain blocked because archive/revocation/adversarial isolation is not proven on durable deployed data.

No product UI, UI Registry state, Prisma schema, migration, configured database read/write, Company publication/clearance final write, provider, deployment, public output, external agent access/registration or Gmail action occurred.

NANDA does not apply to this human read slice: no AI identity, provider, lifecycle, endpoint, protocol, capability, skill, manifest or registry behavior changed; `externalRegisterable` remains false.

## 7. Next Task

Loop 251 is due for the `RES-001`/`RES-002` research-to-task cadence. The shortest safe convergence task is `COMPANY-003`: reconcile the older `PLN-028` proposal with Profile/Personal Workspace ownership, Company Workspace membership, publication, C-level visibility, source references, append-only audit, 180-day archive/no automatic purge, indexes, migration sequence, rollback and adversarial proof.

`COMPANY-003` is review-only and must stop before Prisma or migration implementation. The separately approved deployment path may preempt only if the owner provides:

`APPROVE_DEPLOY_002_PERSONAL_OS_PRIVATE_DEPLOYMENT_ENV_PROOF`

