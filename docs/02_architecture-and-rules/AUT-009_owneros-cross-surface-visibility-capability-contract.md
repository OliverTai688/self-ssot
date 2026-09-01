# OwnerOS Cross-Surface Visibility Capability Contract

**Document ID:** `AUT-009`

**Date:** 2026-09-01

**Task:** `OWNEROS-003`

**Status:** Contract and deterministic fixture complete; runtime policy persistence/apply disabled

## 1. Security Objective

One authorization decision must protect every source and derived resource before human read, search, AI retrieval, signed download or derivation. A surface cannot infer permission from navigation state, an ID, a client payload, a global role, a prior response or a generated signed URL.

The authoritative executable contract is `src/lib/contracts/owneros-visibility-capability.contract.ts`.

## 2. BFF Enforcement Sequence

```txt
UI or internal-agent need
  -> Server Component loader / Server Action / protected route
  -> requireUser()
  -> load resource by opaque selector without exposing existence
  -> load Personal ownership or Team/Company relationships server-side
  -> load publication / C-level clearance when required
  -> resolveOwnerOsVisibilityCapability()
  -> deny with coalesced UI-safe DTO OR continue
  -> domain service / search / context builder / presigner
  -> UI-safe result + append-only audit reference
```

The client never supplies trusted owner, workspace, project, membership role, publication state or clearance. Route handlers validate selectors but treat them only as requested targets.

## 3. Resource Visibility Contract

| Visibility | Required server proof | Project scope | Company publication | External output |
|---|---|---|---|---|
| `PERSONAL_PRIVATE` | exact Profile owner and Personal Workspace match | none | not applicable | denied |
| `TEAM_PROJECT` | active membership plus `project.read` from `AUT-008`, exact workspace and project | required | not applicable | denied |
| `COMPANY_INTERNAL` | active Company workspace membership and approved formal publication | none | `APPROVED` | denied |
| `C_LEVEL` | active Company membership plus active exact Profile/workspace clearance | none | not applicable | denied |
| `EXTERNAL_CLIENT` | no v1 proof exists | reserved | reserved | denied |

`ARCHIVED` and `DELETED` resources are not operational reads. Archive/restore/export behavior is a separate lifecycle service; this decision does not treat archive as a readable fallback.

## 4. Operation Contract

The same decision applies to:

- normal record reads;
- resource and full-text search;
- AI context retrieval and prompt packaging;
- generation of signed FileAsset and MediaAsset downloads; executable resource types `file_asset` and `media_asset` deliberately share this policy and may not fork into separate ACLs;
- source use in summaries, diaries, Inbox responses and Public Space;
- creation of derived outputs.

Authorization occurs before a source body, R2 object key, signed URL, provider payload or resource-existence detail leaves the service boundary.

## 5. Derived Output And Lineage

- At least one authorized source is required.
- Every source must have a valid lineage scope.
- All sources must share one exact scope key: visibility plus Personal owner/workspace or Team workspace/project.
- The target must exactly match the source scope.
- Mixed scopes require an explicit repackaging workflow that re-authorizes each source and target.
- A visibility/scope change is not inferred as safe, even when it appears to move from C-level to Company Internal.
- External Client is disabled for both sources and targets.

General declassification is `BLOCKED_OWNER_DECISION_REQUIRED`. `OD-01` and `OD-02` define clearance and publication authority but do not authorize a general declassification policy.

## 6. Administrative Authority

| Action | Allowed proposer/final authority | Human approval reference | Runtime write in this task |
|---|---|---|---|
| Propose Company publication | active Owner, Admin or Member | proposal itself is non-final | none |
| Approve Company publication | active Owner or Admin | required | none |
| Grant C-level clearance | Owner, or active Admin explicitly designated for C-level administration | required | none |
| Revoke C-level clearance | same as grant; cannot remove the last active Owner | required | none |

The resolver returns an authorization proposal only. It never writes membership, publication or clearance state.

## 7. UI-Safe Decision And Audit

The public decision DTO contains only:

- `ALLOW` or `DENY`;
- a coalesced code such as `not_found_or_forbidden`;
- requested operation and visibility category;
- audit and human-approval indicators.

It omits Profile, Personal Workspace, Team Workspace, Project and resource IDs. Audit storage may retain server-side actor/target references, policy version, operation, outcome, reason family and approval reference, but must not retain source body, prompt body, provider secret or signed URL.

## 8. NANDA / Agent Protocol Boundary

Affected AgentFacts-lite fields are capability, auth, trust and observability. Existing internal identities and providers do not change.

- lifecycle: internal protected trust-policy contract;
- protocol: internal BFF/service contract;
- capability: evaluate visibility before retrieval and preserve source scope in derived output;
- auth: `requireUser()` plus server-assembled attributes/relationships;
- trust: deny caller-supplied authority and cross-workspace context;
- observability: UI-safe result plus no-secret audit reference;
- registry status: not registered;
- `externalRegisterable: false`;
- external endpoints: none.

No external agent receives database access or private context through this contract.

## 9. Deterministic Proof

Run:

```bash
pnpm owner:visibility-capability:proof
```

The 48-case fixture proves:

- all five read operations on authorized Personal and Team scopes;
- approved Company and cleared C-level positive cases;
- missing identity, guessed Profile/workspace/project, Guest and cross-workspace denial;
- unapproved Company, missing/revoked/wrong C-level clearance and disabled External Client denial;
- archived/deleted and cross-owner signed-download denial;
- exact-scope derived output plus zero-source, mixed-scope, broader-scope, cross-project and C-level declassification denial;
- proposal/final authority, required human approval and last-Owner safeguards;
- a UI-safe decision with no raw identity/resource IDs;
- no Prisma, migration, permission write, public output or external registration.

## 10. Runtime Stop Boundary

This task authorizes contract and local deterministic fixture work only. It does not authorize:

- Prisma/schema/migration or configured database writes;
- permission, publication or clearance persistence;
- route/UI integration;
- R2 presigning/network operations;
- real provider context execution;
- deployment, public/External Client output or external registration;
- Gate A/B/C or human-acceptance promotion.

Persistent asset grants must first pass `R2STORE-010` schema/migration review. Production permission behavior requires a separately approved, authenticated, DB-backed implementation and signed-in negative proof.
