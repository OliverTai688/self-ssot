# Loop 246 Research Owner Read Issues Disposable Adapter Proof

**Document ID:** `RPT-078`

**Date:** 2026-09-01

**Selected task:** `RESEARCH-BFF-018-RESEARCH-OWNER-READ-ISSUES-DISPOSABLE-ADAPTER-PROOF`

**Status:** Completed; real disposable owner-scope proof passed without enabling configured Research reads

---

## 1. Decision

Loop 246 implements a separate server-only Prisma repository for the existing Research issues read contract and proves it only through a self-created local Docker PostgreSQL target. The default product path does not import or instantiate this repository. The proof therefore closes the bounded `RESEARCH-BFF-018` adapter-proof task, but it does not make the configured owner read eligible, replace `RESEARCH-BFF-017`, satisfy Gate A4, or change formal launch/Gate status.

## 2. Capability and Proof Delta

- The repository receives an injected Prisma client and a server-resolved profile identity; it never imports the configured database singleton.
- List and direct-id reads apply `ResearchThread.ownerId` before mapping.
- Reads use the existing 12 selected scalar fields, three `_count` relations, stable `updatedAt desc, id asc` ordering, and a bounded default limit of 50.
- The disposable proof created two profiles, three owner threads, one other-profile thread, and one related source/concept/writing-project set.
- A new client connection read the data after fixture creation. The owner received three rows, limit 2 returned two, the other profile received its one row, and cross-owner direct-id lookup returned `null`.
- The existing mapper returned the expected 14-key UI-safe DTO; raw Prisma rows and the private source canary did not enter any evidence packet.
- Proof cleanup reported zero profiles, threads, sources, concepts and writing projects. The outer runner removed the created container and anonymous volume with `docker rm -fv`, and released the host port.

## 3. Refusal and Safety Boundary

The runner accepts only a loop-created, proof-marked local target. It refuses an external URL, a valuable-looking database name, an occupied port and a pre-existing exact container. Child process environment removes configured DB, Supabase, Auth and other proof fallback variables before injecting only the Research proof URL and explicit disposable-write confirmation. Signal and `finally` cleanup remain active.

No product page, route/action, configured repository, Prisma schema/migration source, configured/valuable database, Auth state, provider, deployment, Gmail, public output or external-agent access changed. One read-only review sub-agent inspected the boundary and changed no files.

## 4. Verification

| Check | Result |
|---|---|
| Child and Docker dry runs | PASS; no database access |
| Remote URL / valuable-name / pre-existing-container refusal | PASS; writable child did not start |
| Actual Docker disposable proof | PASS; migrations, reconnect, owner scope, DTO and cleanup verified |
| Semantic checker | PASS; 6/6 fail-closed mutation tests |
| BFF-010 through BFF-016 checks | PASS |
| Core convergence and OwnerOS semantic QA | PASS; 40 checks and 12/12 plus 13 self-tests |
| Production build, standalone TypeScript, Prisma validate/generate | PASS |
| Gate all allow-incomplete | PASS; Gate A/B/C remain truthfully incomplete |
| Legacy `research:readiness:check` | Expected existing 4-marker failure; obsolete page-rule text, not a runtime regression |
| Container/port absence and JSON/no-secret assertions | PASS |

## 5. Current Truth and Next Review

- Formal launch: `L0_LOCAL_PROTOTYPE`.
- Manual Ops: `M1_MANUAL_OPS_READY`.
- Conditional product maturity: `C3_ARCHITECTURE_GATE_READY`.
- Gate A/B/C: `NOT_ACHIEVED`.
- Gmail: `NOT_TRIGGERED`; no send attempted.
- Human acceptance: false.

Four normal loops have now completed since Loop 242. Loop 247 must run the scheduled launch-level review and rerank the shortest authorized Gate A route. Signed-in `AUTH-005` evidence or either exact disposable-schema approval may preempt the next safe implementation slice. No product screen may be selected without a named UI ID and approved `saas-ui-refactor-director` proposal.
