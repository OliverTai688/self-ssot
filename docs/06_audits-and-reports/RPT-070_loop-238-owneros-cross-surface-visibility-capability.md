# Loop 238 OwnerOS Cross-Surface Visibility Capability

**Document ID:** `RPT-070`

**Date:** 2026-09-01

**Selected task:** `OWNEROS-003`

**Status:** Completed contract/research/deterministic fixture; no runtime permission apply or Gate promotion

**Evidence:** `docs/2_agent-input/generated/agent-loop/reports/personal-os-loop-238-20260901-owneros-visibility-capability.md`

## 1. Outcome

OwnerOS now has one executable, UI-safe and deny-by-default visibility capability contract for Personal Private, Team Project, Company Internal, C-level and disabled External Client resources. It covers human read, search, AI retrieval, signed download and derived output, so those surfaces no longer need independent permission interpretations.

The 48-case proof passes with 20 allowed and 28 denied scenarios. It covers two Profiles, multiple Personal/Team workspaces and projects, publication/clearance authority, lifecycle denial, guessed identifiers, exact-scope lineage, mixed sources and declassification denial.

This closes the contract prerequisite for Gate A3/A4 and Gate B3. It does not satisfy those criteria because no persistence, signed-in multi-user runtime, real R2 round trip, deployed environment or owner acceptance evidence exists.

## 2. Strategic Review

- Primary target: Gate A `OWNER_PRIVATE_AI_WORK_DESKTOP_READY`, then Gate B and Gate C, ending only at `HUMAN_ACCEPTANCE_READY`.
- Last three loops: Loop 235 implemented diary/Rule-Skill fixture; Loop 236 integrated the private A2/A5/A6 fixture; Loop 237 refreshed the binary Gate review and selected this trust prerequisite.
- Repetition check: pass. This loop adds an executable server contract and adversarial proof rather than another status-only report.
- Strongest blockers unchanged: real Google owner Auth/Profile proof, durable OwnerConversation, durable multi-context R2 assets, real Work/Research/Company paths, real connectors and private deployment.
- More true after this loop: all source consumers have one explicit trust vocabulary, and persistent asset grants can now be reviewed against it.

## 3. Research And Architecture Decision

`RES-034` scored requirement understanding 92/100 High and completed three rounds:

1. reuse the local Personal and Team capability boundaries;
2. combine attribute and relationship authorization at one server enforcement point;
3. preserve source scope through AI and derived outputs, with declassification fail-closed.

The method was checked against NIST ABAC, Google Zanzibar and OWASP authorization guidance. The repo-specific decision rejects a global role bypass, client-supplied authority, numeric visibility ranks, authorization after presigning and separate AI/search/Inbox/Public Space permission paths.

`AUT-009` defines:

- `requireUser()` and server-assembled resource/relationship/publication/clearance inputs;
- exact Personal Profile/Workspace ownership;
- reuse of `AUT-008` Team Project `project.read`;
- approved-publication Company reads;
- exact active C-level clearance;
- coalesced UI-safe denial codes;
- exact homogeneous derived scope and no inferred declassification;
- proposal/final Company publication and C-level authority boundaries;
- no-secret audit and internal-only NANDA posture.

## 4. NANDA / Agent Protocol Gate

Affected fields are capability, auth, trust and observability. No agent identity, provider, runtime endpoint or registry status changed.

- classification: internal protected trust-policy contract;
- capability: visibility evaluation before AI retrieval and source-scope preservation;
- auth: `requireUser()` plus server-loaded attributes and relationships;
- trust: caller-supplied owner/workspace/project/role/publication/clearance is never authority;
- observability: UI-safe decision plus no-secret audit reference;
- registry: not registered; `externalRegisterable: false`;
- external agent database access: false.

## 5. Verification

| Command | Result |
|---|---|
| `pnpm owner:visibility-capability:proof` | PASS, 48/48 (20 allow, 28 deny) |
| `pnpm teamcollab:capability:check` | PASS, 20 built-in + 25 extended fixtures; 13/13 AUT-008 negatives covered |
| `pnpm agent:registry:check` | PASS, 15 internal manifests, zero external-registerable/runtime endpoints |
| `pnpm agent:bus:check` | PASS |
| `pnpm agent:command-center:check` | PASS |
| `pnpm owneros:qa-semantic:check` | PASS, 12/12 normal + 12/12 negative + 13 self-tests |
| `pnpm db:validate` | PASS |
| `pnpm db:generate` | PASS |
| `pnpm exec tsc --noEmit --pretty false` | PASS |
| `pnpm build` | PASS, Next.js production build and route generation |
| `pnpm gate:all:check -- --allow-incomplete` | Expected truth: `NOT_ACHIEVED`; all criteria remain blocked without runtime/owner evidence |
| `git diff --check` | PASS |

## 6. Safety And Claims

- No product UI or active UI ID changed.
- No Prisma model, migration, configured database or permission record changed.
- No Company publication or C-level clearance was written.
- No R2 presigner/network, provider, deployment, public/External Client output, Gmail or external registration action ran.
- Formal launch remains `L0_LOCAL_PROTOTYPE`.
- Gate A/B/C remain `NOT_ACHIEVED`; Gmail remains `NOT_TRIGGERED`; human acceptance remains false.
- `PRD-004` remains absent from the release worktree and is still a required-reading warning.

## 7. Next Task

Loop 239 selects `R2STORE-010`: research and review the additive durable multi-context asset-grant, origin, audit, archive and signed-download schema/BFF boundary using `AUT-009`. It must stop before Prisma edit, executable migration, configured DB/R2 write, permission apply, deployment, public output or external access.

`AUTH-005` signed-in owner evidence or the exact `APPROVE_OWNEROS_002C_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION` instruction may preempt.
