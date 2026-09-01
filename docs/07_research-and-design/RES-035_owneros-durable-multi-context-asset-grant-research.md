# OwnerOS Durable Multi-Context Asset Grant Research

**Document ID:** `RES-035`

**Date:** 2026-09-01

**Task:** `R2STORE-010`

**Status:** Research complete; schema/migration review ready for human review; no Prisma/R2/runtime apply

## 1. Decision

Keep each uploaded byte object singular in `FileAsset` or `MediaAsset`, then persist separate authorization grants and origin/usage references. Do not copy the R2 object when it appears in another module, Project, conversation, Inbox thread, diary or Public Space.

The database implementation should use mirrored File and Media grant/origin tables instead of a polymorphic foreign key or a disruptive unified-asset migration:

- `FileAssetContextGrant`
- `MediaAssetContextGrant`
- `FileAssetOriginContext`
- `MediaAssetOriginContext`

The two grant tables implement one shared logical `LibraryAssetContextGrant` contract. They intentionally duplicate a small set of columns so every grant has a real relational asset foreign key.

## 2. Current Local State

The July research and schema proposal are partly stale because Stages 1–4A were implemented after their original audit:

- `FileAsset` and `MediaAsset` exist in Prisma and migration history.
- R2 client, server-generated object keys, presigned PUT/GET utilities, owner-scoped services and protected Server Actions exist.
- Formal Library reads are owner-scoped and hide mock fallback.
- One physical object is still only owner-private. No DB model persists `LibraryAssetModuleLink`, workspace/project visibility, origin/usage context, C-level scope, grant revoke/archive or multi-context authorization.
- `src/app/actions/storage.ts` returns different NotFound and Unauthorized messages and may return raw `Error.message`; shared download work must coalesce these before broader access is added.
- `FileAsset.deletedAt` / `MediaAsset.deletedAt` do not implement the confirmed 180-day active → indefinite archive lifecycle, and their Profile foreign keys still cascade-delete DB metadata.
- The current append-only `OperatingAuditEvent` database constraint allows only the reviewed Team collaboration catalog, so asset grant/download/archive events cannot be written until that exact catalog is expanded.

## 3. Research Gate

Requirement understanding score: **94/100 — High**.

| Dimension | Score | Evidence |
|---|---:|---|
| Actor/job clarity | 20/20 | Owner, teammate, Company member, C-level member and outsider access are explicit |
| PRD/local evidence fit | 19/20 | `RPT-062`, `PLN-067`, OD-04, `AUT-009`, `SCH-005`, `R2STORE-009`, `RES-016/019/022` align |
| Data/BFF/API clarity | 19/20 | Existing asset/service/presigner boundaries exist; missing grant/origin/archive models are isolated |
| Reference-pattern confidence | 14/15 | Current Cloudflare R2, PostgreSQL and Prisma behavior is verified from primary docs |
| Risk/auth/public-output clarity | 14/15 | Private bucket, bearer-URL TTL, archive/no purge and public-output stops are explicit |
| Acceptance/verification clarity | 8/10 | Proposal checker and disposable negative plan are exact; signed-in DB/R2 proof remains later work |

Three same-issue rounds were completed:

1. **Local reconciliation:** compared current Prisma/migrations/services/actions against `SCH-005`, `RES-016/019/022`, `R2STORE-009`, `AUT-009` and OD-04.
2. **Storage and lifecycle:** verified presigned URL, consistency and lifecycle behavior against current Cloudflare R2 documentation.
3. **Relational integrity and negative proof:** compared mirrored FK tables, polymorphic references, unified base asset and nullable compound uniqueness against PostgreSQL/Prisma behavior.

## 4. Primary Sources

- [Cloudflare R2 presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/) confirms signed URLs are bearer tokens, reusable until expiry, and should be short-lived.
- [Cloudflare R2 consistency](https://developers.cloudflare.com/r2/reference/consistency/) confirms S3 API object reads, writes, deletes, metadata and listings are strongly consistent; app authorization still remains separate.
- [Cloudflare R2 object lifecycles](https://developers.cloudflare.com/r2/buckets/object-lifecycles/) confirms lifecycle rules can automatically expire objects. OD-04 therefore requires that Personal OS asset prefixes have no automatic-expiration rule.
- [Cloudflare R2 delete objects](https://developers.cloudflare.com/r2/objects/delete-objects/) identifies object deletion as irreversible, matching the terminal-purge approval boundary.
- [PostgreSQL `CREATE INDEX`](https://www.postgresql.org/docs/current/sql-createindex.html) defines `NULLS NOT DISTINCT`, required when one logical scope contains a nullable `project_id`.
- [Prisma Schema API](https://docs.prisma.io/docs/orm/reference/prisma-schema-reference) documents that Prisma compound unique constraints require mandatory fields and treat null values as distinct, so the exact nullable-scope uniqueness must remain reviewed custom SQL rather than a misleading `@@unique`.

## 5. Selected Model

### 5.1 Canonical object versus grant versus origin

| Concern | Authoritative row | Meaning |
|---|---|---|
| Byte storage | existing `FileAsset` / `MediaAsset` | one bucket/object key per physical object |
| Who/where may use it | mirrored `*AssetContextGrant` | module plus Personal/Team/Company/C-level authorization scope |
| Where it entered/is used | mirrored `*AssetOriginContext` | typed opaque parent reference, resolved server-side for labels/routes |
| Security history | append-only `OperatingAuditEvent` | proposal/activation/revoke/archive/download allow/deny receipt without URL/body/object key |

Formal persistence must not store `contextLabel` or `href` from the current mock TypeScript model. Those values become stale after rename and may create unsafe links. Store only a typed opaque `originRef`; the BFF authorizes and resolves the current safe label/route.

### 5.2 Scope invariants

- `PERSONAL_PRIVATE`: exact asset owner plus active Personal Workspace; no Project.
- `TEAM_PROJECT`: active exact Team Workspace/Project plus `project.read`.
- `COMPANY_INTERNAL`: active Company membership and approved publication reference; no Project.
- `C_LEVEL`: active Company membership, active exact clearance and approval reference; no Project.
- `EXTERNAL_CLIENT`: absent from the v1 persistence enum and runtime.
- AI-created high-risk classification remains `PENDING_REVIEW`; it cannot become `ACTIVE` without a human approval reference.
- `ACTIVE` is the only status that may authorize reads. `PENDING_REVIEW`, `REVOKED` and `ARCHIVED` never mint a URL.

### 5.3 Signed download

```txt
asset kind + asset id + context grant id
  -> requireUser()
  -> load asset, grant, workspace/project/membership/publication/clearance server-side
  -> AUT-009 visibility decision
  -> scan/retention/grant state checks
  -> append no-secret decision receipt
  -> mint 300-second GET URL only on ALLOW
  -> no-store UI-safe response
```

Revoking a grant stops new URLs. A previously issued R2 presigned URL cannot be revoked early and remains usable until its TTL expires, so the v1 residual-access window is at most 300 seconds. A later server-streaming proxy could reduce that window but adds infrastructure and cost; it is rejected for the first protected implementation.

### 5.4 Retention and deletion

- Backfill every asset with `activeUntil = createdAt + 180 days`.
- Existing `deletedAt IS NULL` rows become `ACTIVE`; legacy deleted rows become `ARCHIVED` with `archivedAt = deletedAt`.
- At active expiry or product delete, archive the DB asset, every grant and origin row transactionally.
- Do not delete the R2 object and do not configure bucket lifecycle expiry for Personal OS asset prefixes.
- Change Profile→asset foreign keys from `ON DELETE CASCADE` to `ON DELETE RESTRICT` before relying on archive semantics.
- Terminal purge, restore, export and legal hold remain separate Gate C work and require explicit Owner approval.

## 6. Rejected Alternatives

- Polymorphic `assetKind + assetId` grant table without asset FK: loses database referential integrity.
- Unifying File/Media storage into a new base table now: disruptive migration with no benefit for the first safe slice.
- Copying an R2 object per module/project: creates duplication, drift, orphan and purge ambiguity.
- Persisting `href`/display label: becomes stale and can bypass current BFF route authorization.
- One numeric visibility rank: conflicts with `AUT-009`; Personal and C-level are non-interchangeable scopes.
- `@@unique` over nullable Project fields: Prisma does not express the required null equality; reviewed PostgreSQL `NULLS NOT DISTINCT` SQL is required.
- R2 lifecycle auto-delete after 180 days: violates OD-04 indefinite archive/no automatic purge.
- Treating grant revoke as immediate URL revocation: false for bearer presigned URLs already issued.
- Returning raw NotFound/Unauthorized/provider errors: leaks resource existence or provider details.

## 7. Due Three-Loop Maturity Gap Reassessment

Loop 239 is the third loop after the Loop 236 combined `RES-001`/`RES-002` research checkpoint. The required cross-surface reassessment was therefore run before final task routing:

| Maturity lens | Current evidence | Shortest executable gap / routing |
|---|---|---|
| Frontstage / public-safe entry | Protected product shell exists; Client Portal remains fail-closed/deferred | no Client Portal/public expansion; keep External Client absent |
| Member / owner settings | Simplified settings and Team membership/invitation contracts exist | real signed-in member proof still depends on Auth/environment and is not safer than the selected A3 slice |
| Admin / operator | Simplified Admin/readiness and append-only audit contracts exist | asset action catalog must expand only with the reviewed schema/runtime task; no admin UI prose added |
| Backend / BFF | `AUT-009`, owner-scoped storage services and presigner exist | `R2STORE-011` protected multi-context resolver is the nearest executable BFF delta |
| Module operating surfaces | Work has a DB path; Research/Company remain prototype/partial; Library tabs exist | one logical asset still cannot safely appear across Work/Research/Company without durable grant resolution |
| AI agent workspaces | Owner conversation, Inbox and diary fixtures exist; source retrieval uses protected contracts | asset retrieval must reuse `AUT-009`; no parallel per-agent file ACL |
| Agent operation API / CLI | protected dry-run and command-center contracts pass | no asset mutation/API exposure until resolver and audit proof exist |
| Internal multi-agent coordination | internal task/message bus contract passes | agents may receive only resolver-produced scoped context; no direct DB/R2 access |
| NANDA readiness | internal manifests pass; zero external-registerable/endpoints | keep `externalRegisterable: false`; context grant is an internal capability/auth/trust artifact |

The reassessment does not change the Gate order. `R2STORE-011` is the highest-leverage safe next task because it moves the shared A3/B3/C3 BFF boundary without waiting for schema approval or performing external writes. `OWNEROS-008` remains next for honest Work/Research/Company convergence. Real Auth evidence and either narrow schema approval may preempt. A new UI, public space, connector or external-agent task is rejected for this loop because it would bypass an earlier incomplete Gate A dependency or require separate high-risk approval.

## 8. Artifacts And Next Task

- `SCH-008_library-asset-context-grant-and-retention-schema-proposal.md`
- `MIG-010_library-asset-context-grant-additive-migration-review.md`
- `scripts/check-library-asset-context-grant-schema-review.mjs`
- `pnpm library:context-grant-schema-review:check`

After this review, `R2STORE-011` may implement a server-only resolver and injected presigner fixture against the proposal interface without editing Prisma or calling R2. Prisma/migration/disposable DB implementation requires the exact separate approval in `MIG-010`.
