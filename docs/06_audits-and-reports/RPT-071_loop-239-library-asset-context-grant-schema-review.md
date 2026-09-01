# Loop 239 Library Asset Context Grant Schema Review

**Document ID:** `RPT-071`

**Date:** 2026-09-01

**Selected task:** `R2STORE-010`

**Status:** `HUMAN_REVIEW_REQUIRED`; proposal/checker complete, no Prisma or executable migration apply

**Evidence:** `docs/2_agent-input/generated/agent-loop/reports/personal-os-loop-239-20260901-library-context-grant-schema-review.md`

## 1. Outcome

The multi-context file requirement is now reviewable as one coherent storage, authorization and retention design. Existing `FileAsset` and `MediaAsset` rows remain the one canonical R2 object. Four proposed typed relations attach authorized Personal Private, Team Project, Company Internal or C-level contexts and opaque origin references without copying bytes or persisting display labels/routes as security facts.

Only ACTIVE grants can authorize. The protected signed-download path must reload current server facts, evaluate `AUT-009` `SIGNED_DOWNLOAD`, enforce asset lifecycle and scan state, write a no-secret audit event, and only then mint the existing maximum 300-second presigned URL. Missing and forbidden results are coalesced. Already-issued R2 URLs remain bearer tokens until expiry, so revocation stops new URLs immediately but does not pretend to revoke an issued token early.

Retention is fixed to 180 active days followed by indefinite database/R2 archive. Product deletion becomes soft archive; automatic R2 lifecycle deletion and cascade deletion from Profile are rejected. Terminal purge remains a separate explicit Owner-approved Gate C operation.

This reduces the Gate A3 ambiguity but does not achieve Gate A3: the proposed schema is not in Prisma, no disposable migration has run, the runtime resolver is not implemented, and no authenticated R2 upload/reload/download proof exists.

## 2. Strategic Review

- Primary target: Gate A `OWNER_PRIVATE_AI_WORK_DESKTOP_READY`, then Gate B/C and `HUMAN_ACCEPTANCE_READY`.
- Last three loops: Loop 236 integrated A2/A5/A6 fixture flow; Loop 237 refreshed binary Gate routing; Loop 238 established the shared visibility contract.
- Repetition check: pass. This loop converts a named persistence blocker into a human-reviewable schema/migration decision and executable no-apply checker.
- Strongest blockers: real Google Auth/Profile proof, approved durable conversation and asset persistence, real R2/browser round trip, real Work/Research/Company paths, connectors and deployment.
- More true after this loop: an approver can evaluate exact models, indexes, backfill, retention, audit and rollback before allowing any schema implementation.

## 3. Research And Architecture Decision

`RES-035` scored requirement understanding 94/100 High and completed three same-issue rounds:

1. local reconciliation with current R2/FileAsset/MediaAsset services and `AUT-009`;
2. Cloudflare signed-URL, lifecycle, consistency and irreversible-delete behavior;
3. PostgreSQL/Prisma nullable-scope uniqueness, referential integrity and negative-proof design.

Because Loop 239 is the third loop after the prior combined maturity checkpoint, `RES-035` also reassesses `RES-001`/`RES-002` across frontstage, member/owner, admin, BFF, module surfaces, agent workspaces, agent API/CLI, internal multi-agent coordination and NANDA readiness. That review preserves `R2STORE-011` as the shortest safe next capability: every wider UI/public/connector/external-agent route either depends on the same protected asset resolver, waits for real Auth/environment evidence, or crosses a separate high-risk approval boundary.

The selected model uses mirrored File/Media context-grant and origin tables because Prisma then retains real foreign keys to each asset kind. A polymorphic `assetType + assetId` table, object duplication per module, one JSON grants column and a destructive unified-asset rewrite were rejected.

`SCH-008` and `MIG-010` define:

- ACTIVE-only grants and explicit propose/activate/revoke/archive lifecycle;
- typed opaque origin references and BFF-resolved safe labels/routes;
- exact Personal/Team/Company/C-level scope fields, with External Client absent;
- `NULLS NOT DISTINCT` custom indexes for nullable project scope;
- `onDelete: Restrict` for Profile-to-asset ownership after migration;
- 180-day active state, indefinite archive, no automatic purge;
- additive backfill, disposable rehearsal, negative fixtures, rollback and forward-fix;
- append-only context-grant/origin/download/archive audit actions;
- a strict production/configured-DB/R2 stop boundary.

## 4. Human Review Boundary

The exact phrase for a future local disposable implementation is:

`APPROVE_R2STORE_010_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION`

That approval would permit editing Prisma, creating reviewed SQL and running a local disposable migration/negative proof. It would not permit applying to a configured or production database, mutating R2, changing production permissions, deploying, publishing output, registering an external agent or promoting a Gate.

## 5. NANDA / Agent Protocol Gate

The asset resolver will affect AI retrieval and signed-download capabilities, so the NANDA gate applies to auth, trust and observability. No identity, provider, endpoint, skill or registry state changed.

- lifecycle: protected internal schema review;
- auth: `requireUser()` plus server-loaded resource/grant/relationship facts;
- trust: selector is never authority and external agents never access the database;
- observability: no-secret append-only audit contract;
- registry: not registered; `externalRegisterable: false`.

## 6. Verification

| Command | Result |
|---|---|
| `pnpm library:context-grant-schema-review:check -- --out ...proof.json` | PASS, `PASS_PROPOSAL_READY_FOR_HUMAN_REVIEW`; four proposed models, zero issues |
| `pnpm library:formal:check` | PASS, 21/21 current formal Library checks |
| `pnpm owner:visibility-capability:proof` | PASS, 48/48 visibility cases |
| `pnpm teamcollab:capability:check` | PASS, built-in/extended fixtures and 13/13 negative scenarios |
| `pnpm agent:registry:check` | PASS, 15 internal, zero external-registerable/runtime endpoints |
| `pnpm agent:bus:check` | PASS |
| `pnpm agent:command-center:check` | PASS |
| `pnpm owneros:qa-semantic:check` | PASS, 12 normal, 12 negative, 13 self-tests |
| `pnpm db:validate` | PASS; current Prisma unchanged |
| `pnpm db:generate` | PASS |
| `pnpm build` | PASS, Next.js 16.2.4 Webpack production build |
| `pnpm exec tsc --noEmit --pretty false` | PASS when rerun after build; an earlier concurrent build/typecheck attempt produced transient missing `.next/types` files |
| `pnpm gate:all:check -- --allow-incomplete` | Expected truth: all Gates `NOT_ACHIEVED` |
| `git diff --check` | PASS at closeout |

## 7. Safety And Claims

- No product UI, active UI ID or UI Registry state changed.
- No Prisma model, executable migration, configured database, R2 object/lifecycle or provider state changed.
- No permission/publication/clearance record, deployment, public output, Gmail or external registration action ran.
- Formal launch remains `L0_LOCAL_PROTOTYPE`.
- Gate A/B/C remain `NOT_ACHIEVED`; Gmail remains `NOT_TRIGGERED`; human acceptance remains false.
- `PRD-004` remains absent from the release worktree and is still a required-reading warning.

## 8. Next Task

Loop 240 selects `R2STORE-011`: implement an injected, server-only multi-context asset resolver and fake presigner that composes current owner-scoped storage lookup with `AUT-009`, emits UI-safe/no-secret receipts, and proves fail-closed behavior before presigning. It must not call real R2/network, edit Prisma/migrations, write a configured database, expose a route/UI, change permission state, deploy, publish or promote a Gate.

Owner Auth evidence, `APPROVE_R2STORE_010_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION`, or `APPROVE_OWNEROS_002C_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION` may preempt.
