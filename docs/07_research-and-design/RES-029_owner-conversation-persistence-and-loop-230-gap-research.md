# OwnerConversation Persistence And Loop 230 Gap Research

**Document ID:** `RES-029`
**Task ID:** `OWNEROS-002C`
**Last updated:** 2026-09-01
**Status:** Research-to-task complete; proposal only, no schema or migration apply
**Gate mapping:** Gate A `A2_DURABLE_AUTHORIZED_CHAT_CONTEXT`, `A5_INBOX_FREE_TEXT_RETURN_PATH`; Gate C `C1_MIGRATION_AND_RECOVERY`, `C3_AUDIT_RETENTION_REVOCATION`

## 1. Decision

Loop 230 is the third normal loop since the last launch-level review, so it must run the `RES-001` / `RES-002` research-to-task gap gate. The selected executable output is `OWNEROS-002C`: a reviewable additive persistence design for the protected Personal Private `OwnerConversation` loader completed in Loop 229.

This loop does not edit `prisma/schema.prisma`, create executable SQL, apply a migration, connect a database, enable a provider, select a UI, or change Gate status. It produces the human-review packet required before the next persistence implementation slice.

## 2. Strategic Review

- Current primary target: Gate A `OWNER_PRIVATE_AI_WORK_DESKTOP_READY`; formal launch remains `L0_LOCAL_PROTOTYPE`.
- Last three completed reports: Gate-loop activation, Loop 228 initial-run QA, and Loop 229 protected OwnerConversation loader.
- Last-three delta: a clean release path exists; automation and proof guards are active; Personal Private conversation reads now have executable service authorization and negative fixtures.
- Strongest movable blocker: Gate A2/A5 still have no durable Conversation, Message, ContextPackage, or Inbox return-path storage.
- Anti-repeat: Loop 228 was release QA and Loop 229 was runtime service work. This research loop is mandatory by cadence and directly narrows a named launch blocker into an approval-ready schema task.
- What becomes more true: the model set, ownership, visibility, retention, audit, migration, rollback, negative proof, and approval boundaries are explicit enough for one human schema review.

## 3. Whole-Site Gap Review

| Lens | Current state | Highest remaining gap | Routing after this review |
|---|---|---|---|
| Frontstage | Public-safe shell exists; Client Portal remains deferred and fail-closed. | No deployed private owner proof. | `AUTH-005` / `DEPLOY-002`; no public expansion. |
| Member / owner settings | Simplified protected settings exists. | Real Google owner session/Profile mapping proof missing. | Owner-run `AUTH-005` may preempt. |
| Admin / operator | Readiness and audit surfaces exist. | Conversation persistence has no stored audit linkage or retention operation. | `OWNEROS-002C`, then reviewed audit writer. |
| Backend / BFF | `OWNEROS-002D` protected loader and UI-safe mapper pass ten fixtures. | Repository remains `disabled_no_schema`; no create/send transaction. | `OWNEROS-002C`, then disposable repository adapter. |
| Module operating surfaces | Work is DB-backed; Research and Company owner surfaces are prototype/formal-readiness. | Unified/module chat cannot reload durable context. | Shared conversation root first; module widening later. |
| AI agent workspaces | Protected internal contracts and command surfaces exist. | Agent output cannot attach to a durable authorized conversation history. | ContextPackage storage stays internal/proposal-only. |
| Agent API / CLI | Dry-run and protected contracts exist. | No approved operation for conversation persistence. | Add only after schema/service review; no public endpoint. |
| Multi-agent coordination | Internal bus contracts exist; external registration disabled. | No durable owner-visible transcript tied to authorized context. | Defer shared/Public Space runtime to Gate B and `OWNEROS-003/006`. |
| NANDA readiness | AgentFacts-lite and internal registries exist. | No externally safe endpoint/auth/trust/rollback proof. | `externalRegisterable=false`; this slice is an internal data contract only. |

## 4. Candidate Scoring

Scoring uses launch leverage, risk reduction, completeness, reversibility, and post-30 convergence fit, each from 1–3.

| Candidate | Leverage | Risk reduction | Completeness | Reversible | Convergence | Total | Decision |
|---|---:|---:|---:|---:|---:|---:|---|
| `OWNEROS-002C` schema/migration review | 3 | 3 | 2 | 3 | 3 | 14 | Selected; unlocks A2/A5 without applying data changes. |
| `AUTH-005` signed-in proof | 3 | 3 | 3 | 3 | 3 | 15 | Not selectable autonomously; requires owner environment/session evidence. |
| `OWNEROS-004A` Inbox UI binding | 2 | 2 | 2 | 3 | 2 | 11 | Blocked until Product Owner names a UI ID and approves its proposal. |

`AUTH-005` remains the highest-preemption item when owner evidence appears. Among safe autonomous tasks, `OWNEROS-002C` is the shortest path.

## 5. Research Rounds

Page Requirement Understanding Score: N/A. This is a data/BFF persistence review, not a page task.

### Round 1 — Local Contract And Code Fit

Selected:

- one `OwnerConversation` root shared by unified chat, module chat, and Inbox return threads;
- Personal Private only in the first schema/runtime slice;
- `Profile` plus existing `Workspace` relations; no new Tenant abstraction;
- children resolve authorization through the conversation root;
- polymorphic source references remain opaque `{sourceType, sourceId}` pairs and are authorized by service adapters.

Rejected:

- separate Inbox and chat history tables, because return-path audit and replay would fork;
- browser/localStorage as the durable source, because it cannot prove reload or cross-owner isolation;
- direct foreign keys to every Work/Research/Company/File source, because the source catalog is heterogeneous and not all proposed sources are persisted yet.

### Round 2 — Migration And Constraint Boundary

Prisma's official migration guidance supports a reviewed, versioned plan and an expand/contract approach for production data changes. PostgreSQL documents that cross-row or cross-table rules should not be presented as `CHECK` constraints; foreign keys, unique constraints, or service transactions must carry those invariants.

Selected:

- additive tables and enums only;
- reviewable migration generation only after approval;
- foreign keys and unique indexes for structural integrity;
- service/transaction proof for owner/workspace, package/conversation, and Inbox-origin invariants;
- disposable rehearsal before any configured database use.

Rejected:

- `db push` as a production evolution path;
- a live migration generated/applied in this research loop;
- cross-table `CHECK` constraints that PostgreSQL cannot reliably maintain.

### Round 3 — Auth, RLS, Retention, And Audit

Supabase documents that grants and RLS policies are separate, and that privileged service credentials can bypass RLS. This repo's Prisma server path therefore keeps `requireUser()` plus service-layer authorization canonical; RLS is defense-in-depth only after a separate JWT-aware policy review.

Selected:

- owner-scoped service queries must filter by both opaque id and authenticated profile;
- first-slice visibility enum contains only `PERSONAL_PRIVATE`;
- active records remain available for 180 days, then move to archive state;
- user-visible delete means archive; no terminal purge is defined or automated;
- audit references use the existing append-only `OperatingAuditEvent` envelope without storing secrets or raw provider payloads.

Rejected:

- relying on RLS alone for a privileged Prisma connection;
- hard-delete cascade for user actions;
- automatic terminal purge after 180 days;
- storing provider request/response bodies in conversation metadata or audit rows.

### Round 4 — Proof, Rollback, And NANDA Boundary

Selected:

- negative proof must cover unauthenticated, missing/cross-owner coalescing, non-Personal visibility, source denial, package/conversation mismatch, Inbox origin mismatch, archived state, and idempotent message/return handling;
- rollback before live data may remove additive tables in a disposable target; after any valuable data exists, rollback is feature-disable plus forward-fix/export, not destructive table removal;
- NANDA lifecycle remains internal protected proposal; no endpoint, provider, external agent database access, or registration.

Rejected:

- calling a static proposal Gate A evidence;
- enabling team/company/C-level visibility in the first migration;
- external MCP/A2A/NANDA exposure.

## 6. Selected Integrated Pattern

```txt
Protected owner intent
  -> requireUser()
  -> owner + Personal Workspace authorization
  -> OwnerConversation root
  -> ordered OwnerConversationMessage rows
  -> authorized OwnerContextPackage snapshot
  -> source references + resolution checks
  -> optional OwnerInboxReturnPath
  -> append-only OperatingAuditEvent references
  -> UI-safe DTO mapper
```

The concrete schema is in `SCH-007_owner-conversation-persistence-schema-proposal.md`. The nondeployable migration review is in `MIG-009_owner-conversation-additive-migration-review.md`.

## 7. Executable Task Shape

| Field | OWNEROS-002C decision |
|---|---|
| Scope | Review-only additive schema for Conversation, Message, ContextPackage, ContextReference, ResolutionCheck, and InboxReturnPath. |
| Acceptance | Model/enum/invariant/index/retention/audit/migration/rollback/negative-proof decisions are explicit; a checker passes; no Prisma or SQL apply exists. |
| Likely next files after approval | `prisma/schema.prisma`, a review-only path outside `prisma/migrations`, repository adapter, disposable proof. |
| Verification now | `pnpm owner:conversation-schema-review:check`, existing loader/runtime/chat checks, `pnpm db:validate`, JSON/diff checks. |
| Risk | Auth/schema/retention boundary. Production apply and configured DB writes require separate explicit approval. |
| Stop conditions | Ambiguous ownership/visibility; non-disposable target; production migration; RLS claim without policy proof; terminal purge; shared/C-level/public/external expansion. |

## 8. External Primary Sources

- [Prisma expand-and-contract data migration guide](https://www.prisma.io/docs/guides/database/data-migration)
- [Prisma Migrate development and production workflow](https://www.prisma.io/docs/orm/v6/prisma-migrate/workflows/development-and-production)
- [PostgreSQL constraints](https://www.postgresql.org/docs/current/ddl-constraints.html)
- [Supabase Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)

## 9. Human Approval Boundary

Approval of this packet would authorize only the next disposable implementation slice: editing Prisma schema, generating a review-only migration outside deployable history, and running local/disposable validation. It would not authorize a configured or production database apply, seed, provider call, deployment, public output, shared/C-level data, or external agent access.
