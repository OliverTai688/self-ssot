# OwnerOS Inbox Free-Text Return Executor Research

**Document ID:** `RES-031`
**Date:** 2026-09-01
**Status:** Implementation-ready research for `OWNEROS-004B`

## 1. Decision

The next safe Gate A5 slice is a protected server-only Inbox return executor that accepts owner-authored free text and returns it to the already-authorized Personal Private `OwnerConversation` as a proposal entry. It must not interpret the text as approval, execute an action, call a provider, publish output, or claim durable persistence.

This slice will use the existing `OWNEROS-002D` protected conversation loader as the authorization boundary and an injected repository as the write boundary. The default repository remains disabled; a disposable in-memory fixture proves lifecycle, origin, idempotency, conflict, and failure behavior without Prisma or configured-database changes.

## 2. Local Evidence

- `RPT-062` and `PLN-067` require Inbox messages to support free-text human replies that return to the originating conversation or task.
- `PRD-005` makes unified chat, module chat, and Inbox replies share `OwnerConversation` / `ContextPackage` authorization logic.
- `ARC-035` and `OWNEROS-002B` define `InboxReturnPath`, `free_text_only`, Personal Private first scope, service authorization, audit, and fail-closed runtime flags.
- `OWNEROS-002D` already calls `requireUser()`, coalesces missing and cross-owner records, validates the Personal Private conversation graph, and returns a UI-safe thread DTO.
- `OWNEROS-002E` establishes the local pattern for a server-only executor, injected disabled/fixture adapter, typed safe failures, no-secret audit envelope, and `externalRegisterable: false`.
- The current `/inbox` page is mock UI. No Product Owner-approved UI ID is active, so this task must not edit it.
- `OWNEROS-002C` schema implementation still requires the exact approval phrase; therefore this task cannot add Prisma models, migrations, configured DB reads/writes, or durability claims.

## 3. Requirement Synthesis

### 3.1 Actor and job

The authenticated owner needs to type a normal reply to an Inbox item and have the system bind it to the item’s original Personal Private conversation. Text is conversation input, not an approval token and not an instruction that the runtime may execute autonomously.

### 3.2 BFF boundary

```text
owner request { conversationId, inboxItemId, clientRequestId, bodyText }
  -> protected server executor
  -> OWNEROS-002D loader -> requireUser() + Personal Private authorization
  -> return-path/origin/lifecycle/policy validation
  -> injected repository append-as-proposal
  -> UI-safe receipt + no-body audit envelope
```

Caller-supplied owner/workspace/profile identity is absent. The executor accepts only opaque resource/request refs and bounded text.

### 3.3 Lifecycle and policy

- Only an open, non-archived `inbox_return_thread` on `/inbox` is eligible.
- The return path must match the conversation and caller-supplied Inbox item, be `open`, and use `free_text_only`.
- The policy must allow `low_risk_draft` and continue to block `owner_review_required` and `high_risk_blocked` actions.
- Any text, including action-shaped prose, remains a proposal entry with `actionExecuted: false` and `ownerReviewRequired: true`.
- Empty, oversized, malformed, secret-like, wrong-origin, closed/archived, unavailable, and unauthorized input fails closed before append.

### 3.4 Idempotency and audit

- `clientRequestId` is mandatory and repository-scoped to one conversation.
- Repeating the same request id with the same normalized content returns the same receipt and creates no second entry.
- Reusing the same request id with different content returns `idempotency_conflict` and creates no entry.
- The response/audit includes opaque conversation, Inbox item, return path, request, message, and audit refs plus body length; it excludes owner identity, workspace identity, message text, secret, and raw repository errors.
- Fixture storage is disposable and explicitly non-durable. Default runtime storage remains unavailable.

## 4. Three Research Lenses

### Round 1 — Product and existing-contract fit

Selected: extend the existing `OwnerConversation`/`InboxReturnPath` aggregate and loader.
Rejected: a second Inbox thread model, because it would split history, authorization, and audit; treating the reply as approval, because the owner explicitly requires free text rather than approval-only interaction.

### Round 2 — BFF, authorization, and trust boundary

Selected: compose the protected loader, validate return-path invariants server-side, and inject a repository with a disabled production default.
Rejected: caller-supplied owner/profile IDs; client-side localStorage; public Route Handler; direct Prisma import; autonomous task/provider/public writes.

### Round 3 — Acceptance, idempotency, and failure recovery

Selected: one replayable fixture proof covering positive append, action-shaped text as non-executing proposal, duplicate replay, conflicting reuse, concurrent duplicate, auth/origin/lifecycle/policy/input failures, disabled storage, safe repository failure, and no-secret result assertions.
Rejected: happy-path-only proof; claiming Gate A5 from an in-memory fixture; audit payloads containing reply text; silently retrying non-idempotent writes.

No external research was required: this slice selects no current provider, framework API, auth provider, storage service, deployment behavior, or public protocol.

## 5. NANDA Agent Protocol Gate

This task modifies the internal AI Work Desktop conversation capability.

| AgentFacts-lite field | Posture |
|---|---|
| identity | `owner-ai-work-desktop-inbox-return-executor` |
| provider | none |
| lifecycle | internal protected proposal-only fixture |
| endpoints | none |
| protocols | internal BFF/service contract only |
| capabilities | validate Personal Private Inbox return; append disposable proposal; emit safe receipt/audit |
| skills | owner Inbox reply routing |
| auth | `requireUser()` through protected conversation loader plus service checks |
| trust | Personal Private; no autonomous action; no external DB access |
| observability | deterministic proof and no-body audit envelope |
| registry | not registered; `externalRegisterable: false` |

The concrete protocol artifact is the typed executor/repository/result contract plus its deterministic negative proof. No endpoint, public discovery, MCP/A2A bridge, external collaboration, or registration is introduced.

## 6. Executable Task Shape

### Scope

- Add a typed `OWNEROS-004B` contract.
- Add a server-only executor, disabled default repository, and disposable in-memory fixture repository.
- Add one package command and deterministic machine-readable proof.
- Update acceptance, backlog, sprint, task memory, completed log, Gate/loop memory, and loop evidence.

### Acceptance

1. Protected Personal Private open Inbox return paths accept bounded owner free text as proposal-only entries.
2. Origin, item, lifecycle, policy, secret-like input, and authorization negatives fail before append.
3. Duplicate requests are exactly-once at fixture scope; conflicting idempotency reuse fails closed.
4. Action-shaped text never executes an action or changes an approval state.
5. Output/audit contains no body, owner/workspace identity, secret, or raw adapter error.
6. Default runtime remains unavailable with no schema, configured DB, route/action, provider, UI, deploy, public, or external runtime.
7. Gate A5 and Gate A/B/C remain `NOT_ACHIEVED` until durable signed-in browser/deployed round-trip evidence exists.

### Verification

- `pnpm owner:inbox-return:proof`
- `pnpm owner:conversation-loader:proof`
- `pnpm owner:conversation-runtime:check`
- `pnpm owneros:qa-semantic:check`
- `pnpm exec tsc --noEmit --pretty false`
- `pnpm db:validate`
- `pnpm db:generate`
- `git diff --check`

### Stop conditions

- Stop before Prisma/schema/migration/configured DB work without `APPROVE_OWNEROS_002C_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION`.
- Stop before product UI work without an owner-named UI Registry ID and approved proposal.
- Stop before real provider, provider secret, external message, deployment, public/shared/C-level output, permission mutation, or external agent exposure.
- Stop if protected loader authorization, return-path origin validation, exactly-once proof, or fail-closed default storage is absent.
