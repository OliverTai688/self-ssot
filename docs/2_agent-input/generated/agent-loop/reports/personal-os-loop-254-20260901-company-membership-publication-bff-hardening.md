# Personal OS Loop 254 — Company Membership And Repository Handoff Hardening

## Task

- Task ID: `COMPANY-004`
- Run ID: `goal-20260901T211000-loop-254-company-004`
- Date: 2026-09-01
- Start commit: `ba41627a3b8d6cfe54ff212fa8651f107ba153e2`
- Agent: primary `/root`; no sub-agent used

## Outcome

The protected Company read BFF now explicitly rejects active Team Guests from both Company Internal and C-level data, preserves approved publication for both shared lanes and active exact clearance for C-level, and represents an injected `formal_database` repository path without enabling the product default.

The result reports configured-read attempted/succeeded truth separately. Mode mismatches stop before repository load. The formal success/failure cases are injected contract simulations; this run connected to no configured database.

Formal launch remains L0. Gate A/B/C remain 0/8, 0/6 and 0/6; Gmail remains `NOT_TRIGGERED`; human acceptance remains false.

## Strategic Review

- Last three reports: Loop 251 provider/readiness reconciliation; Loop 252 Company persistence research/proposal; Loop 253 launch/Gate review.
- Anti-repeat: Loop 254 had to produce runtime/proof rather than another proposal or status packet.
- Top candidates: `COMPANY-004` 23/25 selected; approval-blocked `DEPLOY-002` 21/25; `ENV-006` 17/25 routed to Loop 255.
- Mapping: Gate A4 configured Company owner path prerequisite; Gate B3 Company/C-level negative authorization prerequisite; Gate C4 adversarial isolation prerequisite; explicit `COMPANY-004` backlog row.
- More true: generic Team Guest status can no longer leak into Company authority, and a later server-only formal repository can report read truth without changing the disabled default.

## Research / Reference Basis

- Local: `RES-038`, `RES-039`, `AUT-009`, `SCH-009`, `MIG-011`, `RPT-062`, `PLN-067`, Company/Team contracts and proof.
- Bundled framework: Next.js 16.2.4 data security, backend-for-frontend, and Server/Client Component guides.
- Prior same-issue research: three rounds in `RES-039`; no new ambiguity or external research required.
- Page requirement score: not applicable; no UI/page task.
- Selected: Company-specific non-Guest gate, exact mode pairing, disabled default, attempted/succeeded read semantics, minimal DTO.
- Rejected: generic Team policy change, caller authority, clearance-only C-level read, Prisma/env import in BFF, UI/formal activation.

## NANDA

Not applicable to this human-read BFF delta. AgentFacts-lite fields, capabilities, endpoints, manifests and registry state are unchanged; `externalRegisterable=false` and external agent database access remains false.

## Changes

- `src/lib/contracts/company-private-shared-read-bff.contract.ts`: added `COMPANY-004`, `formal_database` injection shape and configured-read truth fields.
- `src/lib/services/company-private-shared-read-bff.service.ts`: added exact mode pairing, explicit non-Guest Company gate, truthful formal read attempt/success output and fail-safe mismatch behavior.
- `scripts/company-private-shared-read-bff-proof.ts`: expanded from 35 to 41 cases with Guest, formal-mode and no-Prisma/env-import proofs.
- Product default, UI, schema, DB, provider and external state remain unchanged.

## Verification

| Command | Result |
|---|---|
| `pnpm company:private-shared-read:proof -- --out ...` | PASS 41/41 |
| `pnpm owner:visibility-capability:proof` | PASS 48/48 |
| `pnpm teamcollab:capability:check` | PASS 45/45 |
| `pnpm owner:core-module-convergence:proof` | PASS 40/40 |
| `pnpm owneros:qa-semantic:check` | PASS |
| `pnpm company:persistence-schema-review:check` | PASS 10/10 mutations |
| `pnpm company:simplified:check` | PASS |
| `pnpm audit:ops:check` | PASS |
| `pnpm db:validate` / `pnpm db:generate` | PASS |
| `pnpm exec tsc --noEmit --pretty false` | PASS |
| `pnpm build` | PASS |

## Evidence And Safety

- Proof: `docs/2_agent-input/generated/agent-loop/reports/personal-os-loop-254-20260901-company-private-shared-read-hardening-proof.json`.
- Gate score before/after: A 0/100, B 0/100, C 0/100; no achievement change.
- Product capability delta: stricter Company membership authorization and formal repository handoff semantics.
- Proof delta: 41 cases including two Guest negatives, publication/clearance all-of coverage, exact mode matching and no direct DB/env import.
- Configured DB/provider/external actions: none.
- Active UI: none; product UI unchanged.
- Sub-agents/touched files: none.
- Gmail: `NOT_TRIGGERED`; no send attempt.

## Remaining Risks

- No Prisma Company repository, configured/deployed owner read or signed-in two-profile proof exists.
- `COMPANY-003` still needs exact disposable implementation approval before schema/repository work.
- Generic `AUT-009` continues to allow active Team Guest as a workspace member; the Company BFF now correctly applies the stricter Company-specific rule, while other consumers must not assume generic Team membership equals Company authority.
- Gate A4/B3/C4 remain unproven in the target environment.

## Final Status

- Status: `COMPANY-004` complete at runtime contract/proof scope; no Gate change.
- Next: Loop 255 `RES-001`/`RES-002` cadence plus `ENV-006`, unless exact approved deployment/Auth/schema work preempts.
