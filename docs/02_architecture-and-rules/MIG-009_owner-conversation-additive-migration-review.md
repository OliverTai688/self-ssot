# OwnerConversation Additive Migration Review

**Document ID:** `MIG-009`
**Task ID:** `OWNEROS-002C`
**Last updated:** 2026-09-01
**Status:** HUMAN_REVIEW_REQUIRED — no SQL generated or applied
**Related:** `RES-029`, `SCH-007`, `ARC-035`, `MIG-001`

## 1. Decision

The proposed persistence change is additive, Personal Private-only, and nondeployable until separately approved. This document contains no executable migration. There is no `OWNEROS-002C` directory under `prisma/migrations` or `prisma/migration-drafts`, and `liveApplyAuthorized: false`.

## 2. Expected Additive Delta

After human approval for the disposable implementation slice only:

- add the enums in `SCH-007`;
- add six new tables for conversations, messages, context packages, context references, resolution checks, and Inbox return paths;
- add named inverse relations to `Profile` and `Workspace`;
- add only foreign keys, unique constraints, and indexes described in `SCH-007`;
- do not alter existing Work, Research, FileAsset, SourceAsset, OperatingAuditEvent, Client Portal, collaboration, or auth records;
- do not backfill mock/localStorage history.

## 3. Proposed Migration Sequence

### Phase A — Approved Schema Draft

1. Re-read the exact installed Prisma 7.8 local docs and existing `MIG-001` history.
2. Edit `prisma/schema.prisma` only after owner approval of `SCH-007`.
3. Run `pnpm db:validate` and `pnpm db:generate`.
4. Generate review-only SQL from migration history to the proposed schema without applying it to a configured database.
5. Keep the draft outside `prisma/migrations` until SQL and disposable proof are reviewed.

### Phase B — Disposable Rehearsal

1. Create a fresh loopback-only PostgreSQL database in an owned temporary directory.
2. Apply canonical existing migrations, then the review draft once.
3. Seed only synthetic Profiles and Personal/Team workspaces.
4. Prove positive Personal Private and negative unauthenticated/cross-owner/Team/context/Inbox cases.
5. Prove 180-day archive transition without terminal deletion.
6. Capture schema, row-count, constraint, index, rollback, and cleanup evidence.

### Phase C — Runtime Adapter Review

1. Add a server-only Prisma repository behind the existing `OWNEROS-002D` service interface.
2. Keep create/send/provider/Inbox writes disabled until their separate service and audit reviews pass.
3. Run signed-in owner reload proof only in an approved environment.

### Phase D — Configured Or Production Apply

Not authorized by this packet. It requires a new approval with target fingerprint, backup/recovery evidence, reviewed SQL hash, deployment window, rollback/forward-fix plan, and owner-run acceptance script.

## 4. No-Backfill Decision

The new tables start empty. Current demo/mock/localStorage chat is not trusted as real owner history and is not imported automatically. Any later import must identify source, ownership, timestamp quality, visibility, retention start, and a reversible deduplication strategy.

## 5. RLS And Authorization

- The server-side Prisma path continues to use `requireUser()` and service-layer authorization.
- RLS is not enabled or claimed by this migration review.
- If a later Supabase Data API/browser path is proposed, grants and RLS policies need a separate review and negative test packet.
- Privileged database credentials remain server-only and are never treated as end-user identity.

## 6. Retention Job Impact

No scheduler is added in the schema migration. A later audited job may select `ACTIVE` rows whose `activeUntil <= now()`, mark them `ARCHIVED`, and set `archivedAt`. It must be idempotent, bounded, observable, and reversible. It must not delete rows or R2 objects.

## 7. Rollback / Forward-Fix

Before any valuable data:

- in a disposable target only, drop the new objects after proof and cleanup;
- never use reset against a valuable database.

After any real history exists:

- disable Conversation persistence through a reviewed feature gate;
- keep rows and audit history intact;
- export a no-secret evidence inventory;
- correct schema or records through an audited forward-fix;
- do not drop tables, cascade-delete history, or silently return to localStorage.

## 8. Required Negative Proof

- unauthenticated access rejected;
- missing and cross-owner ids coalesced;
- Team workspace rejected in the Personal Private slice;
- non-Personal visibility cannot be inserted or read;
- message/package/return-path cross-conversation mismatch rejected;
- missing/forbidden source reference denied;
- `providerSafe` cannot be true with failed checks or denied refs;
- Inbox origin/item/task mismatch rejected;
- idempotency keys prevent duplicate message/return processing;
- archived conversations are absent from active queries and remain recoverable;
- no terminal purge path exists;
- audit DTOs/logs contain no message body, provider payload, token, secret, or signed URL.

## 9. Verification After Approval

```bash
pnpm owner:conversation-schema-review:check
pnpm db:validate
pnpm db:generate
pnpm owner:conversation-loader:proof
pnpm owner:conversation-runtime:check
pnpm owner:chat-context:check
pnpm exec tsc --noEmit --pretty false
pnpm build
```

The disposable proof must also run migration twice only where idempotency is intentionally supported, capture before/after row counts, and prove cleanup. No environment secret may appear in evidence.

## 10. Human Approval Request

The next approval phrase is intentionally narrow:

`APPROVE_OWNEROS_002C_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION`

It authorizes Prisma schema editing, review-only migration generation, and local/disposable proof. It does not authorize configured/production DB apply, data import, seeding a valuable DB, provider activation, deployment, public output, shared/C-level data, or external agent access.
