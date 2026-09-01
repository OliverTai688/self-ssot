# Library Asset Context Grant And Retention Schema Proposal

**Document ID:** `SCH-008`

**Task:** `R2STORE-010`

**Date:** 2026-09-01

**Status:** HUMAN_REVIEW_REQUIRED — proposal only; not present in Prisma schema

**Research:** `RES-035`

**Authorization:** `AUT-009`

## 1. Decision

Extend the existing `FileAsset` and `MediaAsset` records with an explicit 180-day archive lifecycle and mirrored relational context-grant/origin tables. One R2 object remains canonical; adding a module, Project, conversation or other authorized context never copies bytes.

This proposal supersedes only `SCH-005`'s decision to defer `LibraryAssetModuleLink` persistence and its pre-implementation statement that File/Media models were absent. The existing File/Media storage shape and private-R2 decision remain valid.

## 2. Proposed Enums

```prisma
enum LibraryAssetContextVisibility {
  PERSONAL_PRIVATE
  TEAM_PROJECT
  COMPANY_INTERNAL
  C_LEVEL

  @@map("library_asset_context_visibility")
}

enum LibraryAssetContextGrantStatus {
  PENDING_REVIEW
  ACTIVE
  REVOKED
  ARCHIVED

  @@map("library_asset_context_grant_status")
}

enum LibraryAssetContextGrantSource {
  OWNER_UPLOAD
  OWNER_ATTACH
  OWNER_CLASSIFICATION
  AI_PROPOSAL
  SYSTEM_BACKFILL

  @@map("library_asset_context_grant_source")
}

enum LibraryAssetOriginType {
  PROJECT
  TASK
  DELIVERABLE
  DISCUSSION_THREAD
  CHAT_MESSAGE
  NOTE
  CONVERSATION
  INBOX_THREAD
  AGENT_DIARY
  PUBLIC_SPACE

  @@map("library_asset_origin_type")
}

enum LibraryAssetRetentionState {
  ACTIVE
  ARCHIVED

  @@map("library_asset_retention_state")
}
```

`EXTERNAL_CLIENT` is deliberately absent. Client Portal is deferred/disabled and cannot become active through a dormant enum.

## 3. Existing Asset Delta

The proposal adds identical lifecycle fields to `FileAsset` and `MediaAsset`:

```prisma
retentionState LibraryAssetRetentionState @default(ACTIVE) @map("retention_state")
activeUntil    DateTime                   @map("active_until")
archivedAt     DateTime?                  @map("archived_at")
archiveReason  String?                    @map("archive_reason")
```

Relation changes:

- Profile→FileAsset and Profile→MediaAsset change from `onDelete: Cascade` to `onDelete: Restrict`.
- Existing `deletedAt` remains temporarily for reversible reconciliation but becomes deprecated. Runtime active queries move to `retentionState = ACTIVE`; they must not interpret product deletion as terminal delete.
- Add inverse `contextGrants` and `originContexts` relations to each asset.

No terminal-purge timestamp or automatic-delete flag is added. Terminal purge remains a separate Owner-approved Gate C operation.

## 4. Shared Logical Grant Shape

The following abstract fields are implemented twice, once with a real `FileAsset` FK and once with a real `MediaAsset` FK:

| Field | Contract |
|---|---|
| `id` | UUID primary key |
| `assetId` | real FK to the canonical asset; `onDelete: Restrict` |
| `workspaceId` | required FK to Personal or Team/Company Workspace; `onDelete: Restrict` |
| `projectId` | required only for `TEAM_PROJECT`; `onDelete: Restrict` |
| `moduleKey` | validated module identifier; never authorization by itself |
| `visibility` | four internal scopes only |
| `status` | only `ACTIVE` authorizes use |
| `source` | upload/attach/classification/AI proposal/backfill origin |
| `createdByProfileId` | optional Profile FK for a human actor |
| `reviewedByProfileId` | optional Profile FK for approval/revoke/archive reviewer |
| `approvalRef` | required for Company/C-level activation and every AI-proposal activation |
| `requestRefHash` | 64-character idempotency hash; never raw request/body |
| `auditEventRef` | append-only no-secret operating-audit reference |
| lifecycle timestamps | created/activated/revoked/archived |
| `version` | optimistic stale-review guard |

Proposed review shape:

```prisma
model FileAssetContextGrant {
  id                  String                         @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  assetId             String                         @map("asset_id") @db.Uuid
  asset               FileAsset                      @relation(fields: [assetId], references: [id], onDelete: Restrict)
  workspaceId         String                         @map("workspace_id") @db.Uuid
  workspace           Workspace                      @relation(fields: [workspaceId], references: [id], onDelete: Restrict)
  projectId           String?                        @map("project_id") @db.Uuid
  project             Project?                       @relation(fields: [projectId], references: [id], onDelete: Restrict)
  moduleKey           String                         @map("module_key")
  visibility          LibraryAssetContextVisibility
  status              LibraryAssetContextGrantStatus @default(PENDING_REVIEW)
  source              LibraryAssetContextGrantSource
  createdByProfileId  String?                        @map("created_by_profile_id") @db.Uuid
  reviewedByProfileId String?                        @map("reviewed_by_profile_id") @db.Uuid
  approvalRef         String?                        @map("approval_ref")
  requestRefHash      String                         @map("request_ref_hash")
  auditEventRef       String                         @map("audit_event_ref")
  version             Int                            @default(1)
  activatedAt         DateTime?                      @map("activated_at")
  revokedAt           DateTime?                      @map("revoked_at")
  archivedAt          DateTime?                      @map("archived_at")
  createdAt           DateTime                       @default(now()) @map("created_at")
  updatedAt           DateTime                       @updatedAt @map("updated_at")

  origins             FileAssetOriginContext[]

  @@index([assetId, status], map: "file_asset_context_grants_asset_status_idx")
  @@index([workspaceId, projectId, moduleKey, status], map: "file_asset_context_grants_scope_status_idx")
  @@index([requestRefHash], map: "file_asset_context_grants_request_idx")
  @@map("file_asset_context_grants")
}
```

`MediaAssetContextGrant` is identical except `asset` points to `MediaAsset` and indexes/tables use the `media_` prefix.

Profile actor relations and inverse Workspace/Project arrays must receive explicit relation names in the approved Prisma implementation; omitted here only to keep the review shape readable.

## 5. Origin / Usage Shape

```prisma
model FileAssetOriginContext {
  id                 String                 @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  assetId            String                 @map("asset_id") @db.Uuid
  asset              FileAsset              @relation(fields: [assetId], references: [id], onDelete: Restrict)
  contextGrantId     String                 @map("context_grant_id") @db.Uuid
  contextGrant       FileAssetContextGrant  @relation(fields: [contextGrantId], references: [id], onDelete: Restrict)
  originType         LibraryAssetOriginType @map("origin_type")
  originRef          String                 @map("origin_ref")
  capturedByProfileId String?               @map("captured_by_profile_id") @db.Uuid
  requestRefHash     String                 @map("request_ref_hash")
  auditEventRef      String                 @map("audit_event_ref")
  archivedAt         DateTime?              @map("archived_at")
  createdAt          DateTime               @default(now()) @map("created_at")

  @@index([assetId, archivedAt], map: "file_asset_origins_asset_archived_idx")
  @@index([originType, originRef], map: "file_asset_origins_origin_idx")
  @@map("file_asset_origin_contexts")
}
```

`MediaAssetOriginContext` mirrors this with Media relations.

Formal rows store no `contextLabel` and no `href`. A server-side type-specific resolver authorizes `originRef` and maps the current safe label/route. The generic reference is not proof that the target exists or is readable.

## 6. Database Constraints Requiring Reviewed SQL

Prisma cannot express every invariant. `MIG-010` must add and prove named PostgreSQL checks/indexes:

1. `TEAM_PROJECT` requires non-null `project_id`; every other visibility requires null `project_id`.
2. `PERSONAL_PRIVATE` requires a PERSONAL workspace; Team/Company/C-level require a TEAM workspace. The current value may require a trigger or service/repository transaction check because a CHECK cannot query the Workspace table.
3. `ACTIVE` requires `activated_at`; `REVOKED` requires `revoked_at`; `ARCHIVED` requires `archived_at`.
4. `COMPANY_INTERNAL`, `C_LEVEL` and activated `AI_PROPOSAL` require `approval_ref` and `reviewed_by_profile_id`.
5. `request_ref_hash` matches `^[0-9a-f]{64}$`.
6. One logical scope per asset uses a custom unique index over `(asset_id, visibility, workspace_id, project_id, module_key) NULLS NOT DISTINCT`.
7. One origin link uses `(asset_id, origin_type, origin_ref)` unique while active; archived historical duplicates require an explicit version/relink policy before implementation.
8. Cross-table invariant: the Project must belong to the same Workspace. Repository transaction and disposable negative proof are mandatory.

The approved implementation must decide whether origin re-link creates a new version or restores the archived row. This review selects new versioned history and no in-place history erasure.

## 7. BFF Signed Download Contract

Input is a validated asset kind, asset UUID and context-grant UUID. It is a selector, not authority.

The BFF must:

1. call `requireUser()`;
2. load asset, grant, Workspace/Project membership, publication and C-level clearance server-side;
3. require asset/grant `ACTIVE`, exact asset relation and allowed scan status;
4. call the `AUT-009` `SIGNED_DOWNLOAD` visibility decision;
5. coalesce missing, cross-owner, unrelated scope and denial to `not_found_or_forbidden`;
6. append an allowed/denied no-secret audit receipt;
7. mint a 300-second R2 GET URL only after allow;
8. return the URL with `Cache-Control: no-store` semantics and never persist/log it.

UI-safe success fields: `downloadUrl`, `expiresInSeconds`, `receiptRef`. Denial fields: only `decision`, coalesced `code`, `retryable` and `receiptRef`; never asset owner, workspace/project, object key, bucket, provider error or clearance detail.

## 8. Audit Catalog

The existing DB constraint must be expanded only after exact prior-catalog verification. Required new action families:

- `library.asset.context_grant.proposed`
- `library.asset.context_grant.activated`
- `library.asset.context_grant.revoked`
- `library.asset.context_grant.archived`
- `library.asset.origin.linked`
- `library.asset.download.allowed`
- `library.asset.download.denied`
- `library.asset.archived`

Metadata remains `{}` or a separately reviewed fixed no-secret shape. No signed URL, bucket, object key, filename, body, provider error, raw request or C-level reason is stored.

## 9. Non-Claims

- No Prisma or migration file is created by `R2STORE-010`.
- No configured/disposable/production DB write is authorized.
- No R2 lifecycle, object, token, CORS or presigned request is changed.
- No permission, Company publication, C-level clearance, public output or external agent access is enabled.
- This proposal does not satisfy Gate A3/B3/C3/C4 or human acceptance without later runtime and owner evidence.
