# Gate A Durability Shortest-Path Research

**Document ID:** `RES-036`

**Date:** 2026-09-01

**Loop:** 245

**Status:** Completed research-to-task review; one executable next slice selected

---

## 1. Decision

After the passing disposable Work persistence proof and its semantic evidence alignment, the shortest safe Gate A capability slice is:

`RESEARCH-BFF-018-RESEARCH-OWNER-READ-ISSUES-DISPOSABLE-ADAPTER-PROOF`

The slice will implement a server-only Research issues repository/adapter and prove its real Prisma read behavior only against a loop-created disposable PostgreSQL database. It must use the existing `ResearchThread` schema, filter by the authenticated-profile-shaped `ownerId`, select only the current BFF fields plus `_count`, map through the UI-safe DTO mapper, prove a second profile cannot read the first profile's rows, remove every fixture row, and remove the created database container.

This is not the configured owner live-read path. The default product adapter remains disabled, `RESEARCH-BFF-017` remains blocked on owner/Auth evidence, and this proof cannot satisfy Gate A criterion A4 by itself.

## 2. Strategic Review

- Current formal launch level: `L0_LOCAL_PROTOTYPE`.
- Current delivery target: Gate A `OWNER_PRIVATE_AI_WORK_DESKTOP_READY`.
- Last three completed loops: Loop 242 selected the actual Work proof path; Loop 243 passed disposable Work persistence; Loop 244 made that proof durable launch input.
- Anti-repeat result: another proposal-only checker would not move a user-data capability. The next safe task must exercise an actual data adapter boundary.
- Strongest blockers: signed-in Auth proof, exact conversation/R2 schema approvals, configured Research/Company owner paths, connector activation and deployment proof.
- More true after the selected task: the Research issues BFF path will have a real, bounded, negative-tested database adapter proof instead of only contracts, fixtures and dry-run eligibility.

## 3. Current Gate A Durability Inventory

| Gap | Current state | Highest-leverage next action | Selectable now? |
|---|---|---|---|
| A1 Owner Auth | Sanitized proof tooling exists; Supabase public env and signed-in `/auth/status?proof=1` evidence are absent | Run `AUTH-005` with owner session evidence | No — owner/environment input |
| A2/A5 Conversation + Inbox | Protected loader, provider fixture and free-text executor pass; durable schema packet is complete | Apply `OWNEROS-002C` only after exact approval | No — exact schema approval absent |
| A3 File Library | Resolver and R2 grant schema packet exist | Apply `R2STORE-010` only after exact approval | No — exact schema approval absent |
| A4 Work | Disposable persistence proof passes and is recognized as `completed_proof` | Preserve evidence; do not route `WORK-009` again | Completed prerequisite, not full A4 |
| A4 Research | `ResearchThread`, query plan, authz shape, selected-field mapper and dry-run proof exist; no real DB adapter proof | Prove owner-scoped repository against a self-created disposable target | Yes |
| A4 Company | Visibility contract exists; durable Company service/schema is absent | Define high-risk Company data boundary with owner approval | No — high-risk scope and schema unclear |
| A6 Diary / Skill | Source-linked daily/weekly/candidate fixture passes; no durable persistence | Follow durable conversation/event storage | No — dependent on A2 durability |
| A7 LINE / Drive / Gmail | Connector boundaries pass; runtime flags are false | Provider consent, secrets, callbacks and owner proof | No — provider activation approval/input |
| A8 Deploy | Work disposable proof exists; Auth, Research, Company and deployed journeys do not | Complete upstream criteria, then deploy/prove | No — downstream |

## 4. Candidate Ranking

Scoring dimensions: launch leverage 30, implementation readiness 25, authorization clarity 20, safe proofability 15, dependency reduction 10. `Selectable` is binary and overrides score.

| Candidate | Score | Selectable | Decision |
|---|---:|---|---|
| `AUTH-005` signed-in owner proof | 100 | No | Preempts immediately if owner evidence appears |
| `OWNEROS-002C` disposable conversation schema implementation | 94 | No | Exact phrase `APPROVE_OWNEROS_002C_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION` is absent |
| `R2STORE-010` disposable asset-grant schema implementation | 92 | No | Exact phrase `APPROVE_R2STORE_010_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION` is absent |
| `RESEARCH-BFF-018` disposable Research repository/adapter proof | 88 | Yes | Selected shortest safe capability/proof delta |
| Company durable owner path | 64 | No | High-risk Company boundary and storage design require owner review |
| A7 connector runtime activation | 61 | No | Provider consent, secrets and callbacks are absent |
| A6 durable diary/skill records | 58 | No | Durable source-event/conversation storage is a prerequisite |

## 5. Three Research Rounds

### Round 1 — Local product, schema and code fit

The repo already contains `ResearchThread.ownerId`, selected scalar fields, `_count` requirements, a stable sort/limit contract, an authorized-row mapper, service-authz proof shape and a protected readiness loader. The missing delta is an executable repository that performs the planned Prisma query. Creating a second competing Research model or widening all read families was rejected.

### Round 2 — BFF, authorization and data minimization

The selected pattern keeps the repository server-only and close to the data source, receives an already-resolved profile identity instead of a caller-supplied owner id, applies `where: { ownerId }` before mapping, uses Prisma `select` rather than returning raw records, and proves denial with two profiles. A public Route Handler was rejected because Next.js Route Handlers are public endpoints and would add an unnecessary attack surface. Supabase RLS remains a defense-in-depth requirement for configured production use, but this disposable application-layer proof must not falsely claim RLS.

Primary references:

- [Next.js authentication guide](https://nextjs.org/docs/app/guides/authentication)
- [Next.js data security guide](https://nextjs.org/docs/app/guides/data-security)
- [Next.js Backend for Frontend guide](https://nextjs.org/docs/app/guides/backend-for-frontend)
- [Prisma select fields](https://www.prisma.io/docs/orm/prisma-client/queries/select-fields)
- [Supabase Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)

Local framework sources reviewed: `node_modules/next/dist/docs/01-app/02-guides/authentication.md`, `data-security.md`, and `backend-for-frontend.md`.

### Round 3 — Proof, cleanup and acceptance split

The proof must create its own local container, apply only the repo's existing migrations, write two profiles and clearly proof-marked Research rows, disconnect/reconnect before reading, verify owner isolation and bounded DTO output, delete every proof row, and remove the container/port. Evidence may contain counts, booleans, safe state labels and hashes, but not Profile ids, emails, raw private descriptions, DB URLs/hosts, cookies, tokens or source bodies.

The product repository stays disabled by default. A passing disposable packet advances only an A4 prerequisite; a configured signed-in owner read, Company path, deployment and the rest of A1–A8 are still required for Gate A.

## 6. Executable Task Shape

### `RESEARCH-BFF-018-RESEARCH-OWNER-READ-ISSUES-DISPOSABLE-ADAPTER-PROOF`

**Scope**

- Add a server-only Research issues repository interface and Prisma implementation using the existing `ResearchThread` model.
- Accept an authenticated-profile-shaped owner id only from a server/service boundary; do not expose a client-supplied owner selector.
- Use the existing selected scalar fields, `_count` relation keys, stable sort and bounded limit.
- Return only `mapAuthorizedResearchIssueRowsToDtos(...)` output or an explicit unavailable state.
- Add a guarded Docker/local disposable proof runner and a no-secret semantic checker.

**Acceptance**

- The positive profile reads only its own proof rows after reconnect.
- The negative profile reads zero rows belonging to the positive profile, including a direct-id attempt if a single-item method is included.
- Query selection contains no owner relation, raw source/body relation or unselected payload.
- DTO fields and counts match the existing contract; order and limit are deterministic.
- Cleanup reports zero remaining Research and Profile proof rows; a newly created container and loop port are removed.
- Default product runtime, route/actions and configured databases remain untouched and disabled.

**Likely files**

- `src/lib/services/research-owner-read-issues.repository.ts`
- `scripts/research-owner-read-issues-docker-disposable.mjs`
- `scripts/check-research-owner-read-issues-disposable-adapter.mjs`
- `package.json`
- `docs/08_acceptance-and-qa/ACC-002_module-acceptance-criteria.md`
- loop evidence and state files

**Verification**

- `node --check` for new scripts
- guarded dry run and refusal tests
- Docker disposable positive/negative/reconnect/cleanup proof
- existing BFF-010 through BFF-016 contract/check chain
- JSON parse, `pnpm db:validate`, `pnpm db:generate`, `pnpm exec tsc --noEmit --pretty false`, `git diff --check`

**Stop conditions**

- Stop before any configured/valuable database read or write, production migration, new schema/migration, seed edit, public route, server action, UI edit, provider activation or deployment.
- Stop if the target is not self-created/local/proof-marked or cleanup/container removal cannot be guaranteed.
- Stop if owner scope, selected fields, mapper redaction, two-profile denial or no-secret evidence cannot be proven.
- Do not upgrade Gate A, formal launch or `RESEARCH-BFF-017` eligibility from this packet.

## 7. NANDA / Agent Boundary

The Research agent remains `protected_owner_visible_proposal_only`. The selected task does not add an agent endpoint, capability, registry entry or final-write authority. Identity remains the protected owner Profile; auth and trust are enforced before the adapter; visibility is owner-private; observability is sanitized proof metadata; `externalRegisterable` and external-agent database access remain `false`. This trust/data-access boundary is the concrete protocol artifact for the review.

## 8. Rejected Alternatives

- Treat the general Loop authorization as either exact schema approval. Rejected: approval scope would be expanded.
- Run the configured owner Research read without `AUTH-005` and owner confirmation. Rejected: identity and target proof are absent.
- Enable a public API/route or product Research UI first. Rejected: it would expose an unproven data path and violates the unique UI Registry approval rule.
- Start Company persistence. Rejected: Company is high-risk and lacks an approved storage/auth model.
- Activate LINE, Drive or Gmail connectors. Rejected: provider consent, secrets, callbacks and audit proof are absent.
- Create another readiness-only checker. Rejected: it would not add real data behavior after several proof/architecture-heavy loops.
- Count the disposable adapter proof as Gate A A4. Rejected: configured signed-in Work/Research/Company owner journeys and A8 deployment evidence remain absent.

## 9. Routing

Loop 246 should implement `RESEARCH-BFF-018` unless one of these preemption conditions appears before selection:

1. signed-in `AUTH-005` evidence becomes available;
2. the exact `OWNEROS-002C` disposable schema approval is recorded; or
3. the exact `R2STORE-010` disposable schema approval is recorded.

No UI ID is selected, so product UI work remains prohibited.
