# Inbox Return Trust Boundary And Loop 258 Maturity Research

**Document ID:** `RES-040`
**Date:** 2026-09-01
**Status:** Implemented research-to-runtime bridge for `OWNEROS-004C`
**Scope:** Loop 258 `RES-001`/`RES-002` cadence, Gate A5/C4, protected Inbox return execution/repository boundary

## 1. Decision

Loop 258 selects `OWNEROS-004C` rather than another readiness artifact or the adjacent `R2STORE-012` candidate. The existing Inbox return executor already proves proposal-only free text, origin routing and fixture idempotency, but it did not bind an explicit execution mode to its repository mode and trusted repository success payloads at runtime.

The selected implementation keeps formal/durable writes impossible. It adds an authenticated, allowlisted two-mode boundary, a disabled zero-invocation path, defensive receipt reconstruction and truthful per-run write signals. It does not add Prisma, a migration, configured database access, product UI, routes, providers, public output or Gate achievement.

## 2. Strategic Review

- Formal launch remains `L0_LOCAL_PROTOTYPE`; conditional states remain M1/C3.
- Gate A/B/C remain 0/8, 0/6 and 0/6. Gate A5 still requires a durable signed-in, deployed Inbox-to-origin round trip.
- Loop 255 repaired evidence consumers during the last research cadence; Loop 256 added protected LINE/Drive/Gmail continuity; Loop 257 added the protected Research owner-read façade.
- The last two loops were runtime/BFF work, so a cadence review may continue with a runtime change instead of becoming a status-only report.
- Exact `OWNEROS-002C`, `R2STORE-010`, `COMPANY-003` and `DEPLOY-002` approvals remain absent; fresh `AUTH-005` actor evidence is absent. This loop cannot lawfully create durable persistence or a deployed proof.

## 3. RES-001 / RES-002 Cross-Surface Gap Review

| Surface | Current evidence | Highest remaining gap | Loop 258 decision |
|---|---|---|---|
| Public frontstage | Public entry and exact domain exist. | Deployed commit/env/Auth proof is absent. | Do not mutate deployment without `DEPLOY-002` approval. |
| Owner/member access | Login/Profile contracts exist. | Signed-in owner evidence and invited non-owner journey are absent. | Keep `AUTH-005` owner handoff; no adjacent proof loop. |
| Settings | Protected control plane exists. | Real account/source/member write lifecycles remain unproved. | No UI ID is active; no page edit. |
| Admin/operator | Read-only diagnostics and proof routing exist. | Formal environment, incident and recovery evidence remain absent. | Preserve truthful Gate state. |
| Backend/BFF | Work, Research, Company and OwnerOS protected compositions exist. | Inbox executor mode/receipt trust drift is an executable P1. | Select `OWNEROS-004C`. |
| Module operation | Work disposable persistence passes; Research/Company product defaults remain disabled. | Configured owner paths and approved schemas are absent. | Do not simulate configured runtime. |
| Agent workspaces/diaries | Protected fixture capabilities and five-agent diary/candidate proof exist. | Durability and human activation governance remain absent. | No silent rule/skill activation. |
| Agent API/CLI | Protected dry-run catalog/API exists. | No approved bounded final-write runtime. | No operation expansion. |
| Multi-agent coordination | Proposal-only task/message contracts exist. | Public Space runtime/transcript/pilot evidence is absent. | Defer to Gate B and owner-approved envelope. |
| NANDA readiness | Internal AgentFacts-lite validation exists. | Runtime endpoint/auth/trust/rollback/public-safety approval is absent. | Keep this capability internal and `externalRegisterable: false`. |

## 4. Local Defect Evidence

Before `OWNEROS-004C`:

1. `OwnerAIWorkDesktopInboxReturnRepository` exposed one `appendProposal` method for both disabled and fixture modes.
2. The executor invoked an injected clock and validated request fields before its first explicit `requireUser()` boundary.
3. It never checked an execution/repository mode pair before append.
4. Any unknown non-unavailable/non-conflict repository status could fall through as success.
5. A success receipt was returned without runtime validation or field-by-field reconstruction.
6. Replay audit still said a fixture entry had been newly recorded.
7. Disabled results inherited a fixture-oriented global mode/write claim.
8. Secret-like content could be embedded in an otherwise pattern-valid caller identifier and reflected through audit refs.
9. A malformed or secret-like `returnPathId` from the protected loader could be reflected through repository receipts or audit without executor-side validation.

`R2STORE-012` remains valid follow-up work, but its resolver is already auth-first, builds its own receipt, validates URL/TTL and has a 53-case adversarial proof. Inbox therefore has the higher immediate trust and actor-journey leverage.

## 5. External Primary Security Basis

- OWASP Authorization Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html
  - Selected guidance: deny by default, validate authorization on every request, define trust boundaries and test their enforcement.
- OWASP Business Logic Security Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Business_Logic_Security_Cheat_Sheet.html
  - Selected guidance: derive identity/ownership server-side, enforce workflow invariants as explicit state machines, validate legal field combinations, test concurrency and ordering.
- NIST SP 800-53 Rev. 5: https://csrc.nist.gov/pubs/sp/800/53/r5/final
  - Selected principle: least functionality and explicit assurance evidence for security-relevant behavior.

The sources justify explicit allowlisted mode pairs and adversarial invariant tests. They do not authorize a provider, database, public endpoint or new runtime scope.

## 6. Three Same-Issue Research Rounds

### Round 1 — Product And Actor Journey

Selected: preserve the Owner's free-text Inbox reply as a proposal that returns to the existing Personal Private conversation.

Rejected: approval-only Inbox controls; a second Inbox-specific conversation model; broad UI work without an owner-named Screen ID.

### Round 2 — BFF, Authorization And Repository Trust

Selected order:

```text
requireUser preflight
  -> exact execution/repository mode allowlist
  -> request and secret-like identifier validation
  -> protected conversation loader and return-path authorization
  -> fixture-only append
  -> defensive receipt reconstruction
```

Allowed pairs are only:

- `protected_runtime_disabled` + `disabled_no_schema`
- `disposable_fixture` + `fixture_disposable`

Rejected: inferring a mode, calling a disabled repository, adding `formal_database`, trusting TypeScript as runtime validation, or passing repository objects through unchanged.

### Round 3 — Truth, Failure And Verification

Selected: per-result `dataMode`, append attempted/succeeded flags, configured/durable write false flags, generic auth/loader/repository failure behavior, replay-not-new-write semantics and field-by-field receipt validation.

Rejected: one global fixture label for every result; body-bearing audit; raw error propagation; happy-path-only proof; treating fixture proof as Gate A5.

## 7. Candidate Scoring

Scores use Gate leverage, risk reduction, end-to-end completeness, proof value and reversibility; maximum 25.

| Candidate | Score | Decision |
|---|---:|---|
| `OWNEROS-004C` Inbox execution/repository/receipt hardening | 24 | Selected: closes multiple current A5/C4 P1 trust drifts and strengthens a core owner journey. |
| `R2STORE-012` File Library resolver mode hardening | 22 | Retained next: important A3/C4 gap, but current resolver has stronger auth/output defenses. |
| `DEPLOY-002` private deployment/env proof | 20 | Higher direct A8 leverage but not executable without exact approval and actor evidence. |

## 8. Implemented Task Shape

### Scope

- Extend the existing Inbox return contract with execution/data modes and truthful write signals.
- Make the disabled repository a no-method discriminated branch.
- Add explicit auth preflight and exact mode pairing before request, loader or append work.
- Reject secret-like identifiers without reflecting them.
- Validate repository status and reconstruct receipts from allowlisted fields.
- Expand the existing proof rather than create a parallel harness.

### Acceptance

1. Auth failure preempts the injected clock plus malformed, unsafe and mismatched requests without loader or append execution.
2. Only the two explicit mode pairs are representable at runtime; both mismatches fail before loader/append.
3. Disabled mode never calls a repository even if a runtime object carries an illicit extra append method.
4. Unknown statuses, malformed runtime request shapes, unsafe upstream return-path IDs and malformed/cross-resource/durable/unsafe receipts fail closed and expose no raw payload.
5. A valid receipt is rebuilt from exact input-bound fields; caller mutation cannot poison replay.
6. Replay reports no new append success and no new fixture-recorded audit event.
7. Configured database and durable write claims remain false; Gate A5 remains incomplete.

### Likely/Actual Files

- `src/lib/contracts/owner-ai-work-desktop-inbox-return.contract.ts`
- `src/lib/services/owner-ai-work-desktop-inbox-return.service.ts`
- `scripts/owner-ai-work-desktop-inbox-return-proof.ts`
- `scripts/owner-ai-work-desktop-private-vertical-proof.ts`
- formal research, acceptance, plan/task memory, evidence and Gate/loop state files

### Verification

- `pnpm owner:inbox-return:proof`
- `pnpm owner:conversation-loader:proof`
- `pnpm owner:private-vertical:proof`
- `pnpm owneros:qa-semantic:check`
- `pnpm agent:registry:check`
- `pnpm db:validate`
- `pnpm db:generate`
- `pnpm exec tsc --noEmit --pretty false`
- `pnpm build`
- no-forbidden-import scan, JSON validation and `git diff --check`

### Stop Conditions

- No `formal_database`, Prisma/schema/migration/configured DB work without the exact `OWNEROS-002C` disposable approval and a separate selected task.
- No product page edit without an owner-named UI ID and approved `saas-ui-refactor-director` proposal.
- No provider, route, public/shared/C-level output, deployment, permission mutation, external collaboration or registration.
- Do not promote fixture proof to Gate A5, Gate A or human acceptance.

## 9. NANDA Gate

This changes one existing protected internal capability, not an endpoint or agent registration.

| AgentFacts-lite field | Posture after Loop 258 |
|---|---|
| identity | unchanged `owner-ai-work-desktop-inbox-return-executor` |
| provider | none |
| lifecycle | internal protected proposal fixture |
| endpoints | none |
| protocols | internal BFF service contract |
| capabilities | adds exact mode gate and defensive receipt revalidation |
| auth | explicit `requireUser` preflight plus protected conversation loader |
| trust | Personal Private, fixture-only append, no autonomous action |
| observability | no-body audit plus truthful per-result append state |
| registry | not registered; `externalRegisterable: false` |

The concrete protocol artifact is the revised typed contract plus its executable adversarial proof.

## 10. Outcome And Next Route

`OWNEROS-004C` makes the current fixture executor safe to compose behind a future route or durable repository, but it does not make the journey durable or visible in the product. Exact approved durable conversation work, real owner Auth evidence or exact deployment approval should preempt. Otherwise `R2STORE-012` is the next bounded runtime trust hardening candidate.
