# Company Private / Shared Read BFF Research

**Document ID:** `RES-038`  
**Task:** `COMPANY-002`  
**Date:** 2026-09-01  
**Status:** Research converted to an executable server-only contract and proof; persistence remains disabled

## 1. Decision

The next Company capability must not connect the current hard-coded page to a database or treat prototype rows as company truth. The selected first slice is a protected read BFF that can later sit in front of formal persistence:

```txt
protected Company request
  -> requireUser()
  -> server-loaded Personal Workspace and Company relationships
  -> AUT-009 Personal Private / Company Internal / C-level decision
  -> active-retention and publication gates
  -> minimal Company DTO
  -> protected Company surface
```

The product composition stays explicitly unavailable until a separately reviewed Company schema and repository exist. A disposable repository proves authorization and mapping only; it is not a mock fallback and cannot make Gate A4 pass.

## 2. Strategic Review

- Current target: Gate A `OWNER_PRIVATE_AI_WORK_DESKTOP_READY`; formal launch remains `L0_LOCAL_PROTOTYPE`.
- Last three loop changes: Loop 247 located the missing deployment target; Loop 248 created the read-only target classifier; Loop 249 applied the exact project/domain/DNS approval but proved Production is still an older commit.
- Current deployment blocker: `DEPLOY-002` still requires `APPROVE_DEPLOY_002_PERSONAL_OS_PRIVATE_DEPLOYMENT_ENV_PROOF`.
- Highest safe fallback: Gate A4 still has no formal Company read path, while Work and Research already have stronger real/disposable service evidence.
- Repetition check: pass. This slice adds an executable BFF and adversarial authorization proof after an external provider setup loop; it is not another launch-readiness report.
- More true after this loop: Company has one server-only read contract that distinguishes private thinking, approved company knowledge and C-level records without trusting caller-supplied authority or page mock data.

## 3. Local Evidence

Reviewed:

- `RPT-062` and `PLN-067`: Company requires separate owner-private and approved company-shared lanes; Company is the first non-Work module intended for real data.
- Owner decisions OD-01, OD-02 and OD-04: C-level clearance authority, Company publication responsibility, and 180 active days followed by indefinite archive are settled.
- `AUT-009`: one deny-by-default ABAC/ReBAC decision already covers Personal Private, Company Internal and C-level reads.
- `OWNEROS-008`: the convergence harness correctly keeps Company unavailable because no formal persistence exists; it returns only counts and opaque references.
- `PLN-028`: the older MVP proposes initiatives, competitors, partnerships and strategy notes, but uses an owner-only confidentiality vocabulary that does not yet align with Personal Workspace, Company Workspace, formal publication, C-level clearance or the current archive rule.
- `src/app/(dashboard)/company/page.tsx`: the current rows are static prototype content and must never become BFF data.
- `prisma/schema.prisma`: no formal Company record model exists.

## 4. Current Framework And Authorization Basis

Current bundled Next.js 16 documentation was read before implementation:

- `node_modules/next/dist/docs/01-app/02-guides/data-security.md`
- `node_modules/next/dist/docs/01-app/02-guides/backend-for-frontend.md`
- `node_modules/next/dist/docs/01-app/01-getting-started/05-server-and-client-components.md`

The selected pattern follows the current Data Access Layer guidance: server-only modules perform authorization and return minimal DTOs. No Route Handler is added because such endpoints are public HTTP surfaces and no public-safe Company API was requested. Existing `RES-034`/`AUT-009` already records the NIST ABAC, Google Zanzibar and OWASP authorization basis for server-loaded attributes, exact relationships and deny-by-default behavior; this task reuses it rather than creating a second ACL.

## 5. Requirement Understanding

This is a service/BFF task, not a page implementation task. The page UI remains blocked by the UI Registry approval rule.

| Dimension | Score | Reason |
|---|---:|---|
| Actor/job clarity | 19/20 | Owner and active Company members read only records authorized for their current identity. |
| PRD/local evidence fit | 19/20 | `RPT-062`, `PLN-067`, OD-01/02/04 and `AUT-009` converge; `PRD-004` remains missing from the release worktree. |
| Data/BFF/API clarity | 18/20 | Read contract and authorization inputs are clear; durable schema/repository remain deliberately absent. |
| Interaction/reference confidence | 13/15 | Human read DTO is clear; no page interaction is implemented. |
| Risk/auth/public-output clarity | 15/15 | No write, public route, external client, provider or external agent path is added. |
| Acceptance/verification clarity | 10/10 | Disposable positive/negative fixture and no-secret assertions are deterministic. |
| **Total** | **94/100** | High understanding; three same-issue rounds completed. |

## 6. Research Optimization Rounds

### Round 1 — Product And Existing-Code Fit

Selected:

- preserve the Company page as an explicit prototype;
- add an independent server-only contract/service;
- make the production repository disabled and unavailable;
- use `STRATEGY_INITIATIVE`, `COMPETITOR_ENTRY`, `PARTNERSHIP_PIPELINE`, `STRATEGY_NOTE`, and `COMPANY_KNOWLEDGE` as the read vocabulary;
- use `PRIVATE_THINKING`, `FORMAL_KNOWLEDGE`, `POLICY`, and `CONTRACT` lanes.

Rejected:

- reading the static page array as formal data;
- attaching Company strategy to Work tables as a shortcut;
- silently using localStorage or a fixture in the protected runtime;
- doing a Company UI pass without an active UI ID and owner-approved proposal.

Requirement update: the protected default must be visibly unavailable until formal persistence exists.

### Round 2 — Data, BFF And Authorization Boundary

Selected:

- caller supplies only record, visibility and bounded-list selectors;
- identity is resolved before the repository;
- Personal Workspace, membership, publication and clearance are repository/server facts;
- `AUT-009` authorizes every row before mapping;
- targeted missing and denied records coalesce into `not_found_or_forbidden`;
- shared Company Internal and C-level rows both require `APPROVED` publication;
- the DTO exposes only authorized title, summary, status, lane, visibility, source count and update time;
- restricted body, owner notes, raw identity, provider data and raw failures stay outside DTO/audit.

Rejected:

- client-supplied owner, role, membership, publication or C-level authority;
- loading all Prisma fields into a Client Component;
- a numeric privacy rank that makes Personal Private and C-level interchangeable;
- creating a public Route Handler for an internal read.

Requirement update: filtering is post-authorization and never grants authority.

### Round 3 — Lifecycle, Proof And Future Persistence Split

Selected:

- active reads require `ACTIVE`, a future server-loaded `activeUntilIso`, and no archive timestamp;
- archived Company data stays out of the active BFF and needs a later archive surface;
- the fixture covers two Profiles, multiple workspaces, publication states, membership state, C-level clearance, lifecycle, malformed rows and failure safety;
- durable schema, migration and repository design become a separate review task.

Rejected:

- automatic terminal deletion after 180 days;
- applying the old `PLN-028` Prisma proposal without reconciling workspaces, publication, clearance, audit and retention;
- claiming Gate A4 from fixture data;
- adding write actions in the read slice.

Requirement update: Company persistence cannot be implemented until `COMPANY-003` reconciles the formal schema/migration boundary.

## 7. Executable Artifact

Implemented by `COMPANY-002`:

- `src/lib/contracts/company-private-shared-read-bff.contract.ts`
- `src/lib/services/company-private-shared-read-bff.service.ts`
- `scripts/company-private-shared-read-bff-proof.ts`
- `pnpm company:private-shared-read:proof`

The proof covers authorized Personal Private, approved Company Internal and C-level reads plus cross-owner/workspace/membership/clearance/publication/lifecycle/shape/failure denials. The production repository remains disabled, no configured database is read, and no product page consumes the fixture.

## 8. Follow-Up Task Shape

### `COMPANY-003` — Company Persistence Schema And Migration Review

- Scope: reconcile `PLN-028` with Profile/Personal Workspace ownership, Company Workspace membership, formal publication, C-level visibility, source references, append-only audit, 180-day archive, no automatic purge and the new read repository contract.
- Acceptance: formal `SCH` and `MIG` artifacts define additive models, uniqueness, indexes, backfill, rollback/forward-fix, two-user/two-workspace/C-level negative proof and an exact disposable-implementation approval phrase.
- Likely files: new `SCH-*`, `MIG-*`, `RES-*` if the cadence review changes direction, backlog/sprint/tasks/acceptance/evidence; no Prisma edit in the review task.
- Verification: proposal checker, `pnpm db:validate`, `pnpm db:generate`, Company BFF proof, visibility proof, JSON/diff checks.
- Risks: schema ambiguity, private-to-shared declassification, publication/clearance final writes, offboarding, legal hold/export/restore and terminal purge.
- Stop conditions: no Prisma/migration/configured DB apply, Company publication/clearance write, public output, external-agent access or Gate claim without the separately defined approval.

## 9. Boundary And Gate Impact

- Gate A4 remains `NOT_ACHIEVED`: no durable/configured/deployed Company owner path exists.
- Gate B3 remains `NOT_ACHIEVED`: fixture negatives do not replace a two-user signed-in pilot.
- Gate C3/C4 remain `NOT_ACHIEVED`: archive/revocation/adversarial behavior is not backed by durable deployed data.
- NANDA Gate does not apply to this human read slice; AI identities, providers, endpoints, protocols, capabilities, skills, manifests and registry state do not change. `externalRegisterable` remains false.
- No UI, Prisma schema, migration, configured DB, provider, deployment, public output, Company publication/clearance write or external agent access is authorized or performed.

