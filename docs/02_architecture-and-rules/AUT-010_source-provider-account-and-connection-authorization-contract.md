# Source Provider Account And Connection Authorization Contract

**Document ID:** `AUT-010`
**Task:** `AIINPUT-CONN-005`
**Date:** 2026-09-02
**Status:** `HUMAN_REVIEW_REQUIRED` / no RLS or runtime activation

## 1. Authority Boundary

Source provider accounts and connections are `PERSONAL_PRIVATE` owner data in this slice.

```txt
protected BFF request
  -> requireUser() first
  -> derive Profile.id on the server
  -> validate opaque local selector/action
  -> owner-scoped repository predicate
  -> same-owner/provider/account/version checks
  -> lifecycle/retention/capability decision
  -> proposal or reviewed mutation
  -> append-only run/audit evidence
  -> whitelist DTO
```

The caller never supplies or overrides:

- `ownerId`, workspace/member/role, provider subject or account identity;
- credential, scope-envelope or cursor reference;
- provider native folder/file/chat/mailbox/repository/message ID;
- scope fingerprint, idempotency hash, audit actor/result or retention clock.

Every not-found, cross-owner, provider mismatch, account mismatch and version mismatch result is externally coalesced to `not_found_or_forbidden`. Raw database/provider errors and identifiers are not returned.

## 2. Identity And Workspace

- `requireUser()` returns the authenticated `Profile` identity before clock, mode inspection, input validation, repository or provider work.
- The repository predicate includes `ownerId = authenticatedProfile.id` for every read and mutation.
- Source accounts/connections do not inherit Team membership, Work project access, Company publication, C-level clearance or Client Portal visibility.
- Sharing a derived source result requires an explicit later context/repackaging grant with homogeneous lineage. It never grants access to the provider account, credential, raw scope or cursor.
- External agents receive no database or provider access. They may later receive a scoped redacted context package and return a proposal only.

Current RLS truth:

```txt
identityStrategySelected: false
rlsPolicyApplyAllowed: false
serviceLayerAuthorizationRequired: true
```

`auth.uid() = profiles.id` is not assumed. RLS selection/apply remains blocked until `AUTH-005` proves the identity mapping or a reviewed transaction-scoped server claim exists.

## 3. Protected Operation Matrix

| Operation | Current availability | Required authorization | Side effect |
|---|---|---|---|
| list provider manifests | existing protected static read | signed-in Profile | none |
| list account/connection summaries | disabled | owner predicate; whitelist DTO | none |
| read connection detail/health/runs | disabled | owner predicate; active/archive visibility | none |
| create connection draft | disabled | owner; provider allowed; idempotency | draft only |
| update scope | disabled | owner; same account/provider; human approval for widening | append scope version + current pointer |
| update policy | disabled | owner; high-risk/public target rejected | append policy version + current pointer |
| test/preview | disabled | owner; approved account/scope; no final write | run evidence/proposal only |
| pause/resume | disabled | owner; resume needs healthy account/current versions | lifecycle projection + audit |
| archive/delete request | disabled | owner; impact preview | archive, never terminal delete |
| revoke one connection | disabled | owner; impact preview | stop connection, preserve lineage |
| revoke provider account | disabled | owner; exact dependency list; confirmation | retire credential, stop all dependents, preserve rows |
| activate provider runtime | blocked | separate provider-specific approval and proof | not authorized here |

No operation in `AIINPUT-CONN-005` is product-runtime enabled. The table defines the future authorization contract.

## 4. Exact Account And Provider Rules

- `RSS` is the only active accountless provider in this track.
- `LINE`, `GOOGLE_DRIVE`, `GMAIL`, `GITHUB_MARKDOWN` and `TELEGRAM` require a non-revoked provider account owned by the same Profile and matching the connection provider.
- `GOOGLE_DOCS` remains a legacy enum only. New draft/activate operations reject it.
- `MANUAL`, `LOCAL_FILE` and `URL` are outside this connector-account slice and cannot become active through this BFF.
- Reauthorization of the same provider subject creates/rotates credential binding metadata without silently changing connection identity or scope.
- A different provider subject is a different account. Replacing it requires dependency impact preview and every scope must be revalidated.
- Duplicate account and source scope decisions use server-generated hashes; visible labels are never identity keys.

## 5. Version And Mutation Rules

- Scope and policy records are immutable after insert.
- Current scope/policy pointers can be switched only in a short transaction that validates owner, connection, version, approval and active fingerprint.
- Scope widening, broader OAuth scopes, attachment/body enablement, retention change, high-risk routing and public-output intent require explicit human approval; public output remains rejected in this track.
- Cursor writes are authorized only for an approved internal adapter run. The owner-facing BFF cannot submit a raw cursor.
- A run records immutable evidence before or atomically with cursor advance.
- Failed, replayed, out-of-order or malformed provider events cannot advance the cursor.
- Gmail history expiration and equivalent provider states set `RESYNC_REQUIRED` and require an audited resync decision.
- Archive and revoke do not delete SourceAssets, proposals, module intents or provenance.

## 6. OAuth Callback And Webhook Exceptions

OAuth callbacks and provider webhooks are not ordinary owner form submissions, but they do not weaken ownership.

### OAuth callback

Future callback handling must:

1. load a server-created, single-use, expiring authorization transaction;
2. validate exact state, PKCE verifier binding, provider and redirect target;
3. require the expected signed-in owner session or an equally reviewed transaction binding;
4. exchange codes only on the server;
5. hash provider subject identity and store only an opaque credential reference;
6. reject account/owner/provider mismatch and replay generically;
7. write append-only audit evidence.

It cannot accept caller-supplied owner/account identity or return tokens/codes/raw claims.

### Provider webhook

Future webhook handling must:

1. read the exact raw request body under size/time limits;
2. verify the provider signature/secret before parsing or trusting JSON;
3. resolve a server-owned endpoint-to-account/connection mapping;
4. validate timestamp/delivery identity and deduplicate/replay-protect;
5. persist only bounded event/run evidence and enqueue a proposal workflow;
6. return provider-safe generic responses without private state.

A webhook is a connector endpoint, not an external agent endpoint. No webhook/provider runtime is authorized here.

## 7. DTO And Selected-Field Contract

Allowed summary/detail fields:

- opaque local account/connection/run IDs;
- provider family;
- redacted account and scope labels;
- account auth status, connection lifecycle and health;
- granted scope labels that contain no native identifiers;
- policy summary, retention/archive state, last/next timestamps;
- counts and allowed actions;
- redacted audit/proof references suitable for owner navigation.

Never select or return:

- `credentialRef`, `credentialRefDigest`, provider subject/fingerprint;
- `scopeEnvelopeRef`, scope fingerprint, `cursorRef`, cursor digest;
- native provider identity, raw provider scope/body/payload/error;
- access/refresh token, code, cookie, bot/channel/webhook/client secret;
- service-role key, database URL or raw owner/Profile identity.

Every mapper rebuilds a fixed DTO. It never spreads Prisma rows, repository results or adapter payloads.

## 8. Retention, Revoke And Archive Authority

- `retentionStartedAt` changes only after a substantive human-approved account/connection change.
- Operational sync/health/cursor events cannot extend the active window.
- At exactly 180 days, an authorized archive job may mark the aggregate archived and stop external activity. The job cannot purge rows.
- An owner delete request maps to archive reason `OWNER_DELETE_REQUEST`.
- Account revoke immediately retires credential material through a separately approved secret adapter and stops dependent connections. Database metadata and lineage remain.
- Legal hold blocks removal/export lifecycle changes but never keeps credentials active.
- Archive reads are owner-only and unavailable to normal module agents unless explicitly repackaged.

## 9. Audit Catalog Proposal

No connector audit writer is enabled by this contract. A later writer slice must fingerprint and review exact `OperatingAuditEvent.action` values before use:

```txt
ai-input.source-account.authorization.started
ai-input.source-account.authorization.completed
ai-input.source-account.authorization.failed
ai-input.source-account.credential.rotated
ai-input.source-account.revoked
ai-input.source-connection.draft.created
ai-input.source-connection.scope.versioned
ai-input.source-connection.policy.versioned
ai-input.source-connection.test.completed
ai-input.source-connection.activated
ai-input.source-connection.paused
ai-input.source-connection.resumed
ai-input.source-connection.revoked
ai-input.source-connection.archived
ai-input.source-connection.cursor.advanced
ai-input.source-connection.resync.required
ai-input.source-connection.run.failed
```

Audit metadata contains action/result/risk/approval/source kind, opaque local refs, bounded counts, hashes of idempotency/provider event identity and redacted proof refs. It excludes all forbidden DTO fields, raw payloads and secret material.

## 10. Required Negative Authorization Proof

The future disposable implementation must prove at least:

- auth failure occurs before clock, parsing, repository, provider, audit or write;
- malformed/secret-like caller input after auth causes zero repository/provider/write work;
- owner A cannot list, infer, read, mutate, revoke or archive owner B's account/connection;
- owner/provider/account/connection/version mismatch returns `not_found_or_forbidden`;
- RSS/account XOR and credentialed-provider/account requirement are enforced;
- legacy `GOOGLE_DOCS` creation/activation is denied;
- scope widening without approval is denied;
- cross-connection current-version pointer is denied;
- duplicate account/scope, replayed callback/webhook and duplicate run idempotency are denied;
- revoke stops dependent activity without deletion;
- expired/archive/legal-hold states fail closed;
- mapper, audit, error and serialized proof contain no forbidden values;
- product default dependencies have no callable DB/provider/secret capability;
- external agent database/provider access and `externalRegisterable` remain false.

## 11. NANDA / External Boundary

This affects a future internal IngestionAgent capability but creates no agent identity, endpoint or registration.

```txt
lifecycle: governance_schema_auth_review
protocols: [internal]
endpoints: []
internalDiscoverable: true
externalAgentDatabaseAccess: false
externalRegisterable: false
registrationStatus: not-registered
```

Public output, cross-organization sharing, external registration and external-agent access remain `HUMAN_APPROVAL_REQUIRED` and outside this task.
