# OwnerOS Cross-Surface Visibility Capability Research

**Document ID:** `RES-034`

**Date:** 2026-09-01

**Task:** `OWNEROS-003`

**Status:** Completed research-to-executable-contract decision; runtime permission writes remain disabled

## 1. Decision

OwnerOS will use one deny-by-default server-side policy decision for human reads, search, AI retrieval, signed download and derived output. The decision combines:

- subject attributes from the authenticated Profile and active workspace membership;
- object attributes from the server-loaded resource, publication state and lifecycle state;
- relationships from Personal Workspace ownership, Team Project capability and C-level clearance;
- the requested operation and an auditable policy result.

Personal Private, Team Project, Company Internal and C-level are separate scopes, not a numeric rank. A derived output inherits one exact homogeneous source scope. Mixed sources require a separately authorized repackaging workflow. Any visibility change, including C-level to Company Internal, is blocked until the Product Owner approves a declassification rule. External Client remains disabled.

## 2. Local Gap

Local evidence already provides:

- authenticated Profile and Personal Workspace boundaries;
- deny-by-default Team Workspace and Project capability resolution in `AUT-008` and `team-workspace-capability.contract.ts`;
- owner decisions for C-level grant/revoke authority, Company publication approval and 180-day archive behavior;
- protected owner chat, Inbox, diary, file and Work service boundaries.

The missing shared prerequisite was a single capability decision that every surface can call before it returns or uses a resource. Without it, AI retrieval, search, signed download, conversations, Inbox, diaries and Public Space could each interpret visibility differently. Persistent context grants and Gate B negative proof would then lack a stable trust vocabulary.

## 3. Research Gate

Requirement understanding score: **92/100 — High**.

| Dimension | Score | Evidence |
|---|---:|---|
| Actor/job clarity | 19/20 | Owner, member, admin, guest and outsider reads/admin actions are explicit |
| PRD/local evidence fit | 19/20 | `RPT-062`, `PLN-067`, `AUT-003`, `AUT-008`, `ARC-028` and owner decisions align |
| Data/BFF/API clarity | 18/20 | UI-safe decision and resolver inputs are defined; persistence schema is intentionally deferred |
| Reference-pattern confidence | 14/15 | NIST ABAC, Zanzibar ReBAC and OWASP authorization guidance agree on the selected boundary |
| Risk/auth/public-output clarity | 14/15 | Permission writes, declassification, External Client and public output stop conditions are explicit |
| Acceptance/verification clarity | 8/10 | Deterministic contract proof is complete; signed-in DB/deployed proof remains later work |

Three same-issue rounds were required and completed:

1. **Local contract fit:** reuse the existing Team capability resolver and owner/workspace service boundary instead of creating a parallel global role system.
2. **Authorization method:** use subject/object/operation/environment attributes with workspace/project relationships, deny-by-default, and a uniform enforcement point.
3. **AI and derived-content trust:** require the same authorization for AI retrieval and preserve exact source scope; block silent declassification and external registration.

## 4. Primary Sources

- [NIST SP 800-162, Guide to Attribute Based Access Control](https://csrc.nist.gov/pubs/sp/800/162/upd2/final) supplies the subject, object, operation and environment policy model.
- [Google Zanzibar](https://research.google/pubs/zanzibar-googles-consistent-global-authorization-system/) supports a uniform relationship-based authorization service rather than route-specific permission interpretations.
- [OWASP Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html) supports least privilege, deny-by-default, validation on every request and explicit negative authorization tests.

These sources inform the method. The final scope and authority remain repo-specific and follow the Product Owner decisions.

## 5. Selected Contract Shape

```txt
UI need / agent retrieval request
  -> protected BFF loader or action
  -> requireUser()
  -> server loads resource + membership/project relationship + publication/clearance
  -> resolveOwnerOsVisibilityCapability()
  -> deny or continue to domain service / presigner / provider-safe context builder
  -> UI-safe DTO + no-secret audit reference
```

Read operations share the decision vocabulary:

- `READ`
- `SEARCH`
- `AI_RETRIEVE`
- `SIGNED_DOWNLOAD`
- `DERIVE`

Final administrative operations are separate from reads. Company members may propose publication. Company Owner/Admin may approve publication only with a human approval reference. C-level clearance may be granted or revoked only by the Company Owner or a workspace Admin explicitly designated for C-level administration, again with human approval. The last active Owner cannot be removed by this contract.

## 6. Rejected Patterns

- Global `OWNER`/`PARTNER`/`CLIENT` role as a cross-person bypass: it loses workspace and project relationships.
- Client-supplied owner, workspace, role, publication or clearance fields as proof: those values must be assembled server-side.
- Numeric visibility ranking: Personal Private and C-level are not interchangeable levels on one ladder.
- Wider derived-output visibility: it silently changes source disclosure.
- Signed URL generation before resource authorization: possession of an asset ID is not permission.
- Separate authorization paths for search, AI retrieval, diary, Inbox and Public Space: they would drift.
- Automatic declassification or External Client/public output: no owner decision authorizes this.

## 7. Executable Artifact And Stop Conditions

Artifacts:

- `AUT-009_owneros-cross-surface-visibility-capability-contract.md`
- `src/lib/contracts/owneros-visibility-capability.contract.ts`
- `scripts/owneros-visibility-capability-proof.ts`
- `pnpm owner:visibility-capability:proof`

The proof covers two Profiles, multiple personal/workspace/project scopes, all five read operations, publication/clearance authority, lifecycle denial, guessed IDs, signed download, AI retrieval, exact-scope derivation and declassification denial.

Stop before:

- Prisma/schema/migration or configured database changes;
- permission, Company publication or C-level final writes;
- route/UI binding, signed R2 calls or real provider calls;
- public/External Client output;
- external agent database access or registration;
- any Gate, launch-level or human-acceptance promotion based only on this fixture.

The next implementation-ready task is `R2STORE-010`: review durable multi-context asset grants and signed-download authorization against this contract before any schema apply.
