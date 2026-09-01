# Loop 255 Launch Evidence Consumer Alignment

**Document ID:** `RPT-087`

**Date:** 2026-09-01

**Selected task:** `ENV-006`

**Status:** Completed research-to-task and executable proof repair; launch and Gate status unchanged

## 1. Decision

Launch evidence consumers now use one shared, fail-closed selection rule instead of a hardcoded Loop 248 cursor or independent mtime-only guesses. A discovered launch/Auth pair is selected by highest Loop number first and mtime second, must come from the same Loop, and still accepts an explicit same-Loop pair. Two legacy packets without Loop numbers remain readable as a pair.

The Owner proof plan now consumes the existing preemption router's strict `WORK-009=completed_proof` result. It omits `work_proof_target` and `work_proof_run` only when all seven completion facts are present: the exact candidate, completed state, `completed=true`, `ready=false`, no blockers, passing refresh-and-cleanup signal, and a current Work evidence-check packet path. Any mutation restores the two Work steps rather than trusting incomplete evidence.

Loop 255 packets prove the end-to-end result: deployment readiness names Loop 255 launch/Auth evidence, the Owner plan contains only four remaining steps, freshness reports all five required Loop 255 families current and ordered, and no readiness or Gate result is promoted.

## 2. Strategic Review

| Candidate | Gate leverage | Risk reduction | Executability | Anti-repeat fit | Total | Decision |
|---|---:|---:|---:|---:|---:|---|
| `ENV-006` | 4 | 5 | 5 | 5 | 19 | Selected; executable evidence consumer defect |
| `DEPLOY-002` | 5 | 5 | 1 | 5 | 16 | Exact approval absent |
| `OWNEROS-002C` disposable implementation | 5 | 5 | 1 | 4 | 15 | Exact schema approval absent |

Formal launch remains `L0_LOCAL_PROTOTYPE`; Manual Ops remains M1; conditional maturity remains C3. The last three loops were a Company schema review, a launch review, and Company runtime authorization proof. Loop 255 was the required `RES-001`/`RES-002` cadence and could not be a status-only review. Repairing the actual stale consumer path produces executable QA value without bypassing deployment/Auth/schema approval.

## 3. Research Lenses

### Lens A — Local evidence and packet chronology

`check-personal-os-vercel-target-readiness.mjs` still defaulted to Loop 248 even though current Loop 253 launch/Auth packets existed. `check-launch-proof-freshness-gate.mjs` already established the correct local pattern: parse Loop numbers, prefer the highest Loop, then mtime. The selected pattern extracts that rule into `scripts/lib/launch-evidence-consumer.mjs` and requires a coherent launch/Auth generation.

### Lens B — Work completion semantics

The current Loop 253 router correctly reports `WORK-009` as `completed_proof`, backed by the passing Loop 243 refresh/cleanup proof and Loop 244 evidence resolver. The Owner plan looked only at the latest target-readiness packet and therefore asked the owner to repeat Work setup. The selected all-of predicate consumes the router result without turning a target-readiness packet into completion evidence.

### Lens C — Compatibility and negative acceptance

Explicit evidence injection remains available for deterministic checks. Two legacy unnumbered packets remain parseable. Mixed current/legacy or different-Loop discovery fails closed. Seven individual completion mutations each invalidate the completed state. The selected pattern does not infer deployment, Auth, database, Gate or launch readiness from packet recency alone.

Rejected alternatives:

- replacing hardcoded Loop 248 with hardcoded Loop 253;
- mtime-only discovery, which can select an older packet after a touch or copy;
- omitting Work steps from `workTarget.canRunWork009` alone;
- trusting only `candidate.completed=true` without refresh/cleanup and evidence-path facts;
- refreshing product UI or adding rule prose to pages.

## 4. Implementation

- `scripts/lib/launch-evidence-consumer.mjs` owns Loop-aware discovery, coherent launch/Auth pairing and strict Work completion resolution.
- `scripts/check-personal-os-vercel-target-readiness.mjs` discovers the latest coherent pair by default, accepts an explicit pair, records selection mode/Loop, and fails on mixed generations.
- `scripts/check-launch-owner-proof-plan.mjs` uses Loop-aware evidence ordering and removes the two Work steps only from strict completion proof.
- `src/lib/contracts/launch-owner-proof-plan.contract.ts` records the completed-proof omission policy and its required signals.
- `scripts/check-env-006-evidence-consumer-alignment.mjs` supplies 12 semantic cases, including seven fail-closed completion mutations and filesystem discovery.

This is a launch-QA proof repair. There is no product page, BFF, database, environment, provider or agent runtime change.

## 5. Verification

| Command | Result |
|---|---|
| Node syntax checks for four changed/new scripts | PASS |
| `pnpm env:evidence-consumer:check -- --out ...loop-255...json` | PASS 12/12; 7 mutations |
| `pnpm deploy:target-readiness:check` with discovered Loop 255 pair | PASS; primary blocker remains `deployed_commit_unknown` |
| Explicit Loop 248 legacy-compatible pair | PASS; no readiness change |
| `pnpm launch:preempt:check` | PASS; `WORK-009=completed_proof` |
| `pnpm launch:owner-plan:check` | PASS; four steps, Work steps omitted |
| `pnpm launch:freshness:check -- --loop 255` | PASS; five current ordered families |
| `pnpm work:proof-evidence:check` | PASS |
| `pnpm owneros:qa-semantic:check` | PASS normal 12/12, negative 12/12, self-tests 13 |
| `pnpm exec tsc --noEmit --pretty false` | PASS |
| `pnpm db:validate` / `pnpm db:generate` | PASS |
| `pnpm build` | PASS Next.js 16.2.4 production build |

## 6. Gate, NANDA And Safety

- Gate A/B/C remain `NOT_ACHIEVED`; this evidence repair passes no binary criterion.
- Gmail remains `NOT_TRIGGERED`; no send or re-verification occurs.
- No environment values, Auth provider state, provider project/domain/DNS/deployment, database rows, Prisma schema, migration, product UI, public output or external state changed.
- The task creates or routes no AI capability. AgentFacts-lite identity, endpoint, protocol, trust, observability and registry fields are unchanged; NANDA gate is not applicable and `externalRegisterable=false` remains exact.

## 7. Next Shortest Path

The highest multi-criterion Gate A unlock is the already reviewed Personal Private conversation persistence boundary because it underpins A2 durable chat, A5 Inbox return and A6 durable diary/candidate history. The next implementation requires the existing exact disposable-only phrase:

`APPROVE_OWNEROS_002C_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION`

That approval would authorize only additive Prisma/migration work and a self-created disposable proof. It would not authorize production migration, configured production DB writes, provider activation, deployment, public/shared/C-level output, external agents or a Gate claim. Exact `DEPLOY-002` approval or fresh `AUTH-005` owner evidence may preempt it.
