# RPT-073 — Loop 241 Work/Research/Company Protected Owner-Path Convergence

## 1. Decision

`OWNEROS-008` is `DONE` at protected server-only composition and disposable-fixture proof scope.

The result is intentionally asymmetric:

- Work uses the existing DB-backed, service-authorized workspace/project index adapter.
- Research has formal models and an existing selected-field mapper, but its live read adapter remains disabled and returns `unavailable` in the default composition.
- Company has an existing visibility capability contract but no formal persistence, so the default composition returns `unavailable` and never reuses page prototype records.

This is the first executable BFF that represents the three module states together without silently upgrading incomplete modules to mock success. It does not satisfy Gate A4/A8, Gate B3, Gate C4, any delivery Gate or human acceptance.

## 2. Strategic Review

- Current launch level: `L0_LOCAL_PROTOTYPE`; target sequence remains Gate A → Gate B → Gate C → `HUMAN_ACCEPTANCE_READY`.
- Last three completed loops: Loop 238 shared visibility capability, Loop 239 human-review-required multi-context asset schema, Loop 240 protected File/Media resolver.
- Anti-repeat: pass. This loop adds a runtime service composition and adversarial proof after a trust contract, proposal and resolver.
- Strongest blocker: real owner Auth/Profile, approved durable conversation/file/core-module persistence, connectors and same-commit private deployment evidence.
- Acceptance mapping: Gate A4/A8 prerequisite, Gate B3/C4 negative-proof prerequisite, `PLN-067` Stage 3.
- Capability delta: one protected request can now distinguish real Work, gated Research and absent Company persistence through one minimal DTO.

## 3. Requirement Understanding And Research Rounds

Understanding score: 95/100 High.

| Dimension | Score | Evidence |
|---|---:|---|
| Actor/job | 20/20 | Owner needs one honest Work/Research/Company operating view |
| PRD/local fit | 19/20 | `RPT-062`, `PLN-067`, `RES-001/002/035`, module contracts and code agree |
| BFF/data/API | 20/20 | Work service exists; Research mapper/live gate and Company absence are explicit |
| Interaction/reference confidence | 14/15 | No product page selected; output contract follows current module surfaces |
| Risk/auth/public output | 14/15 | `AUT-009`, service auth, no public/external path and high-risk Company stop are explicit |
| Acceptance/verification | 8/10 | Deterministic proof is strong; signed-in/configured/deployed evidence remains absent |

Three rounds were completed on the same convergence issue:

1. Local product/code fit: selected the existing Work service, Research selected-field mapper/readiness gate and Company prototype/persistence split. Rejected a new generic module repository and reuse of page constants.
2. Data/BFF boundary: followed the repository BFF-first rule and current Next.js DAL guidance: server-only identity, module service authorization, mapper, minimal DTO. Rejected raw module DTO aggregation and caller-supplied owner/workspace/role/clearance facts.
3. Permission/acceptance boundary: reused `AUT-009` and Team capability decisions; separated default protected composition from disposable fixtures. Rejected fixture promotion, Company draft sharing, C-level fallback and any Gate claim without live owner/deployed proof.

No new requirement gap was found beyond the already-routed Research live-read and Company persistence blockers, so no new `RES` artifact was required. The executable artifact is the typed contract/service plus 40-case proof.

## 4. BFF And Trust Shape

```text
protected request
  -> requireUser()
  -> Work: existing workspace/project service
  -> Research: selected-field mapper or explicit live-adapter unavailable
  -> Company: AUT-009 visibility capability or explicit persistence unavailable
  -> counts + opaque refs + safe states
  -> no-secret audit envelope
```

The request accepts only an optional Work workspace preference. Owner/Profile, membership, publication, clearance and resource authority are never accepted from the browser.

## 5. Adversarial Proof

`pnpm owner:core-module-convergence:proof` passes 40 cases:

- 10 positive/composition cases: honest partial default, one-request three-module disposable proof, authorized empty, actual Work adapter invocation, Research mapper, Personal Private Company, approved Company Internal, C-level, audit and runtime safety.
- 30 deny/unavailable/failure cases: Work unavailable/cross-owner/malformed capability/workspace link/error; Research cross-owner/denied/disabled/error; Company private/proposed publication, missing or mismatched membership, missing/revoked/wrong clearance, archive/external-client/error; auth-before-loader; guessed workspace; partial/all-unavailable/all-denied; and no private content/raw identity.

Successful output contains only module state, counts, workspace count and opaque refs. Work/Research/Company titles, descriptions, source bodies, raw Profile/workspace/project ids and provider/DB errors are absent.

## 6. NANDA Gate

- Lifecycle: protected internal runtime composition.
- Identity/provider/endpoints/protocols/skills: unchanged; no new provider, endpoint or protocol.
- Capabilities: `work.owner-path.read`, `research.owner-path.readiness`, `company.owner-path.readiness`.
- Auth/trust: `requireUser()` plus existing module service authorization; server-loaded scope; minimal DTO; no hidden mock fallback.
- Observability: no-secret convergence audit envelope and Loop 241 machine proof.
- Registry: internal-only; `externalRegisterable: false`; external agent DB access false.

The concrete AgentFacts-lite artifact is the contract's capability/auth/trust/observability/NANDA declaration. No external registration or agent runtime was added.

## 7. Verification

Passed:

- `pnpm owner:core-module-convergence:proof`
- `pnpm owner:visibility-capability:proof` — 48/48
- `pnpm teamcollab:capability:check`
- `pnpm research:read-issues-adapter:check`
- `pnpm research:read-issues-runtime-readiness:check`
- `pnpm research:read-issues-selected-field-runtime-adapter:check`
- `pnpm work:simplified:check`
- `pnpm research:simplified:check`
- `pnpm company:simplified:check`
- `pnpm agent:registry:check` — internal only, 0 external-registerable
- `pnpm agent:bus:check`
- `pnpm agent:command-center:check`
- `pnpm owneros:qa-semantic:check`
- `pnpm db:validate`
- `pnpm db:generate`
- `pnpm build`
- `pnpm exec tsc --noEmit --pretty false`

Final Gate/diff/JSON/hash checks are recorded in the Loop 241 evidence packet.

## 8. Remaining Risk And Next Route

- Work needs a signed-in configured owner/member journey, not only a composed service adapter.
- Research live selected-field read is still disabled; its fixture mapper is not durable evidence.
- Company has no formal private/shared persistence, publication runtime or clearance repository.
- No product UI consumes this convergence DTO; a future UI change remains Registry/owner-proposal gated.
- Auth, durable conversations/files, connectors and deployment remain Gate A blockers.

Loop 242 should run the due current-commit launch/Gate review after Loops 238–241, then select the earliest executable Gate A blocker or present one exact owner approval/handoff. Fixture evidence must remain prerequisite-only.

## 9. Safety Statement

No product UI, Prisma schema, executable migration, configured database proof read/write, Company publication/clearance final write, provider call, deployment, public output, Gmail send, external agent database access or external registration occurred. Gate A/B/C remain `NOT_ACHIEVED`; human acceptance remains false.

