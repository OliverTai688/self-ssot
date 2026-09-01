# Loop 240 Library Asset Context Resolver

**Document ID:** `RPT-072`

**Date:** 2026-09-01

**Selected task:** `R2STORE-011`

**Status:** Completed protected server-only resolver and disposable proof; no persistent grant or real R2 claim

**Evidence:** `docs/2_agent-input/generated/agent-loop/reports/personal-os-loop-240-20260901-library-context-resolver.md`

## 1. Outcome

OwnerOS now has an executable server-only BFF/service boundary for one logical File or Media asset to be resolved through Personal Private, Team Project, Company Internal or C-level grants before download signing. The input contains only asset kind/id and grant id selectors. Owner, workspace, project, membership, publication and clearance authority are server-loaded facts.

The resolver derives identity from a `requireUser()`-shaped dependency, validates selector/record/grant coherence and ACTIVE grant state, reuses `AUT-009` `SIGNED_DOWNLOAD`, then checks authorized asset lifecycle, the proposed 180-day active window and scan state. Only after all checks may an injected network-disabled fake presigner create an HTTPS URL with exactly 300 seconds. Output uses opaque hashed asset/grant refs, `no-store`, a UI-safe capability decision and an audit envelope that stores no identity, bucket, object key or URL.

The 53-case proof passes with 9 allowed/adapter-positive cases and 44 deny/unavailable/failure cases. Four separate File grants produce the same object key while preserving distinct grant refs, proving the no-byte-duplication model at service boundary. File and Media share the same policy; `media_asset` was added to the common visibility resource vocabulary instead of creating a second ACL.

This moves the Gate A3 capability prerequisite but does not achieve Gate A3. Context grants and retention are not persisted, the protected default repository remains disabled, no real R2 presigner/network or authenticated browser round trip ran, and no deployed owner evidence exists.

## 2. Strategic Review

- Primary target: Gate A, then Gate B/C and `HUMAN_ACCEPTANCE_READY`.
- Last three loops: Loop 237 refreshed Gate routing, Loop 238 created shared visibility capability, Loop 239 made the persistence/migration design human-reviewable.
- Anti-repeat: pass. After a proposal-heavy loop, this loop adds a typed runtime service, actual owner-scoped adapter boundary and adversarial executable proof.
- Strongest blocker: real Auth plus approved persistent conversation/file models and authenticated environment/R2 proof.
- More true after this loop: the authorization-to-presign order and safe failure behavior are executable before schema or provider activation.

## 3. BFF And Trust Boundary

```txt
asset kind/id + grant id selector
  -> requireUser()-shaped authenticated Profile
  -> server repository loads identity, asset, grant, membership/project/publication/clearance
  -> selector / record / ACTIVE grant / exact-scope structural checks
  -> AUT-009 SIGNED_DOWNLOAD
  -> authorized lifecycle + activeUntil + scan checks
  -> network-disabled 300-second fake presigner
  -> opaque no-store receipt + no-secret audit envelope
```

Missing records and cross-scope/authorization failures coalesce to `not_found_or_forbidden`. Authorization precedes lifecycle disclosure: a guessed cross-owner archived asset does not reveal that it exists, while a legitimately authorized archived/expired asset may receive the UI-safe `resource_unavailable` state.

An exported adapter composes current `getFileAssetForProfile` and `getMediaAssetForProfile` with the authenticated Profile and coalesces their missing/cross-owner/error paths. Shared runtime loading remains disabled because the context-grant schema is not approved or implemented.

## 4. NANDA / Agent Protocol Gate

The resolver is a protected internal capability/auth/trust/observability artifact for future AI retrieval and download, not an external agent endpoint.

- identity: existing internal identities unchanged;
- provider: none, disposable fake only;
- lifecycle: protected internal resolver fixture;
- capability: authorize asset context before signing and emit safe receipts;
- auth: `requireUser()` plus server-loaded facts;
- trust: selector is never authority; external agents never access DB or R2;
- observability: UI-safe output and no-secret, non-persisted audit envelope;
- endpoints/registry: none/not registered; `externalRegisterable: false`.

## 5. Verification

| Command | Result |
|---|---|
| `pnpm library:context-resolver:proof -- --out ...proof.json` | PASS, 53/53; 9 allow/adapter positive, 44 deny/unavailable/failure |
| `pnpm library:context-grant-schema-review:check` | PASS, proposal remains human-reviewable and unapplied |
| `pnpm library:formal:check` | PASS, 21/21 current formal Library checks |
| `pnpm owner:visibility-capability:proof` | PASS, 48/48 after adding `media_asset` resource type |
| `pnpm teamcollab:capability:check` | PASS |
| `pnpm agent:registry:check` | PASS, 15 internal and zero external-registerable/endpoints |
| `pnpm agent:bus:check` | PASS |
| `pnpm agent:command-center:check` | PASS |
| `pnpm owneros:qa-semantic:check` | PASS, 12 normal, 12 negative, 13 self-tests |
| `pnpm db:validate` | PASS; Prisma unchanged |
| `pnpm db:generate` | PASS |
| `pnpm build` | PASS, Next.js 16.2.4 Webpack production build |
| `pnpm exec tsc --noEmit --pretty false` | PASS after build |
| `pnpm gate:all:check -- --allow-incomplete` | Expected truth: Gate A/B/C `NOT_ACHIEVED` |
| `git diff --check` | PASS at closeout |

## 6. Safety And Claims

- No product UI, active UI ID or UI Registry state changed.
- No Prisma model, migration, configured database read/write or retention job changed.
- No real R2 presign/network/object/lifecycle action ran.
- No route, Server Action, permission/publication/clearance write, deployment, public output, Gmail or external registration action ran.
- Formal launch remains `L0_LOCAL_PROTOTYPE`.
- Gate A/B/C remain `NOT_ACHIEVED`; Gmail remains `NOT_TRIGGERED`; human acceptance remains false.

## 7. Next Task

Loop 241 selects `OWNEROS-008`: one protected Work/Research/Company convergence harness using actual services where available and explicit unavailable states where persistence is absent. It must prove no mock-success fallback and stop cross-owner, Company private/shared and missing-clearance paths without leaking bodies or source identifiers.

Owner Auth evidence, `APPROVE_R2STORE_010_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION`, or `APPROVE_OWNEROS_002C_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION` may preempt.
