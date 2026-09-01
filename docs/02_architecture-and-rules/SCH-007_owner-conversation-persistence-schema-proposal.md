# OwnerConversation Persistence Schema Proposal

**Document ID:** `SCH-007`
**Task ID:** `OWNEROS-002C`
**Last updated:** 2026-09-01
**Status:** HUMAN_REVIEW_REQUIRED — proposal only; not present in Prisma schema
**Research:** `RES-029`
**Contract sources:** `ARC-035`, `OWNEROS-002B`, `OWNEROS-002D`

## 1. Decision

Use one owner-scoped conversation aggregate for unified chat, module chat, and Inbox free-text return paths. The first runtime scope is only an authenticated Profile's active Personal Workspace with `PERSONAL_PRIVATE` visibility.

The proposal adds six models:

1. `OwnerConversation`
2. `OwnerConversationMessage`
3. `OwnerContextPackage`
4. `OwnerContextReference`
5. `OwnerContextResolutionCheck`
6. `OwnerInboxReturnPath`

No code in `prisma/schema.prisma` or `prisma/migrations` is changed by this document.

## 2. Proposed Enums

```prisma
enum OwnerConversationSurface {
  AI_INPUT
  INBOX
  DASHBOARD
  AGENTS

  @@map("owner_conversation_surface")
}

enum OwnerConversationKind {
  OWNER_PRIVATE_CHAT
  MODULE_SCOPED_CHAT
  INBOX_RETURN_THREAD

  @@map("owner_conversation_kind")
}

enum OwnerConversationStatus {
  DRAFT
  OPEN
  WAITING_ON_OWNER
  ASSISTANT_PROPOSED
  ACTION_REVIEW_REQUIRED
  ARCHIVED
  BLOCKED_AUTHZ
  BLOCKED_RETENTION_REVIEW

  @@map("owner_conversation_status")
}

enum OwnerConversationVisibility {
  PERSONAL_PRIVATE

  @@map("owner_conversation_visibility")
}

enum OwnerConversationMessageRole {
  OWNER
  ASSISTANT
  SYSTEM
  INTERNAL_AGENT_PROPOSAL
  INBOX_SENDER

  @@map("owner_conversation_message_role")
}

enum OwnerConversationMessageStatus {
  DRAFT
  SUBMITTED
  CONTEXT_RESOLVED
  ASSISTANT_READY
  INBOX_RETURNED
  ACTION_PENDING_REVIEW
  FAILED_REDACTED
  BLOCKED_AUTHZ

  @@map("owner_conversation_message_status")
}

enum OwnerContextPackageStatus {
  DRAFT
  RESOLVED
  DENIED
  EXPIRED
  RETENTION_REVIEW_REQUIRED

  @@map("owner_context_package_status")
}

enum OwnerContextResolutionStatus {
  ALLOWED
  DENIED_CROSS_OWNER
  DENIED_VISIBILITY
  DENIED_MISSING_SOURCE
  DENIED_HIGH_RISK
  DENIED_RETENTION

  @@map("owner_context_resolution_status")
}

enum OwnerInboxReturnPathStatus {
  DRAFT
  OPEN
  RETURNED_TO_CONVERSATION
  CLOSED
  BLOCKED_AUTHZ

  @@map("owner_inbox_return_path_status")
}

enum OwnerReplyPolicy {
  FREE_TEXT_ONLY
  LOW_RISK_DRAFT_ONLY
  PROPOSAL_REQUIRES_OWNER_REVIEW
  FORMAL_WRITE_BLOCKED
  PUBLIC_OUTPUT_BLOCKED

  @@map("owner_reply_policy")
}

enum OwnerRetentionState {
  ACTIVE
  ARCHIVED
  LEGAL_OR_HIGH_RISK_REVIEW

  @@map("owner_retention_state")
}
```

Only `PERSONAL_PRIVATE` is available in the first enum. Team, Company Internal, C-level, and external visibility require `OWNEROS-003` and a later reviewed migration; they are not dormant values that runtime code could accidentally enable.

## 3. Proposed Models

The following is a review shape, not copy-ready runtime code. Final named inverse relations and index names must pass Prisma validation after approval.

```prisma
model OwnerConversation {
  id               String                      @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  ownerProfileId   String                      @map("owner_profile_id") @db.Uuid
  ownerProfile     Profile                     @relation(fields: [ownerProfileId], references: [id], onDelete: Restrict)
  workspaceId      String                      @map("workspace_id") @db.Uuid
  workspace        Workspace                   @relation(fields: [workspaceId], references: [id], onDelete: Restrict)
  surface          OwnerConversationSurface
  kind             OwnerConversationKind
  status           OwnerConversationStatus     @default(DRAFT)
  visibility       OwnerConversationVisibility @default(PERSONAL_PRIVATE)
  title            String
  moduleKey        String?                     @map("module_key")
  version          Int                         @default(1)
  retentionState   OwnerRetentionState         @default(ACTIVE) @map("retention_state")
  activeUntil      DateTime                    @map("active_until")
  archivedAt       DateTime?                   @map("archived_at")
  archiveReason    String?                     @map("archive_reason")
  createdAt        DateTime                    @default(now()) @map("created_at")
  updatedAt        DateTime                    @updatedAt @map("updated_at")

  messages         OwnerConversationMessage[]
  contextPackages  OwnerContextPackage[]
  inboxReturnPath  OwnerInboxReturnPath?

  @@index([ownerProfileId, workspaceId, status, updatedAt], map: "owner_conversations_owner_workspace_status_updated_idx")
  @@index([ownerProfileId, retentionState, activeUntil], map: "owner_conversations_owner_retention_active_idx")
  @@map("owner_conversations")
}

model OwnerConversationMessage {
  id                 String                         @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  conversationId     String                         @map("conversation_id") @db.Uuid
  conversation       OwnerConversation              @relation(fields: [conversationId], references: [id], onDelete: Restrict)
  sequence           Int
  role               OwnerConversationMessageRole
  status             OwnerConversationMessageStatus @default(DRAFT)
  bodyText           String                         @map("body_text")
  contextPackageId   String?                        @map("context_package_id") @db.Uuid
  contextPackage     OwnerContextPackage?            @relation(fields: [contextPackageId], references: [id], onDelete: Restrict)
  returnPathId       String?                        @map("return_path_id") @db.Uuid
  returnPath         OwnerInboxReturnPath?           @relation(fields: [returnPathId], references: [id], onDelete: Restrict)
  auditEventRef      String?                        @map("audit_event_ref")
  idempotencyKey     String?                        @map("idempotency_key")
  createdAt          DateTime                       @default(now()) @map("created_at")

  @@unique([conversationId, sequence], map: "owner_conversation_messages_conversation_sequence_unique")
  @@unique([conversationId, idempotencyKey], map: "owner_conversation_messages_conversation_idempotency_unique")
  @@index([conversationId, createdAt], map: "owner_conversation_messages_conversation_created_idx")
  @@map("owner_conversation_messages")
}

model OwnerContextPackage {
  id                String                    @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  conversationId    String                    @map("conversation_id") @db.Uuid
  conversation      OwnerConversation         @relation(fields: [conversationId], references: [id], onDelete: Restrict)
  status            OwnerContextPackageStatus @default(DRAFT)
  visibility        OwnerConversationVisibility @default(PERSONAL_PRIVATE)
  deniedRefCount    Int                       @default(0) @map("denied_ref_count")
  redactionApplied  Boolean                   @default(false) @map("redaction_applied")
  providerSafe      Boolean                   @default(false) @map("provider_safe")
  retentionState    OwnerRetentionState       @default(ACTIVE) @map("retention_state")
  expiresAt         DateTime?                 @map("expires_at")
  archivedAt        DateTime?                 @map("archived_at")
  createdAt         DateTime                  @default(now()) @map("created_at")
  updatedAt         DateTime                  @updatedAt @map("updated_at")

  sourceRefs        OwnerContextReference[]
  resolutionChecks  OwnerContextResolutionCheck[]
  messages          OwnerConversationMessage[]

  @@index([conversationId, status, createdAt], map: "owner_context_packages_conversation_status_created_idx")
  @@map("owner_context_packages")
}

model OwnerContextReference {
  id                 String                       @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  contextPackageId   String                       @map("context_package_id") @db.Uuid
  contextPackage     OwnerContextPackage          @relation(fields: [contextPackageId], references: [id], onDelete: Restrict)
  sourceType         String                       @map("source_type")
  sourceId           String                       @map("source_id")
  sourceDisplayLabel String                       @map("source_display_label")
  visibility         OwnerConversationVisibility  @default(PERSONAL_PRIVATE)
  redactionClass     String                       @map("redaction_class")
  retentionClass     String                       @map("retention_class")
  auditSourcePath    String                       @map("audit_source_path")
  resolvedStatus     OwnerContextResolutionStatus @map("resolved_status")
  archivedAt         DateTime?                    @map("archived_at")
  createdAt          DateTime                     @default(now()) @map("created_at")

  @@unique([contextPackageId, sourceType, sourceId], map: "owner_context_refs_package_source_unique")
  @@index([sourceType, sourceId], map: "owner_context_refs_source_idx")
  @@map("owner_context_references")
}

model OwnerContextResolutionCheck {
  id                String              @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  contextPackageId  String              @map("context_package_id") @db.Uuid
  contextPackage    OwnerContextPackage @relation(fields: [contextPackageId], references: [id], onDelete: Restrict)
  checkId           String              @map("check_id")
  passed            Boolean
  failureCode       String?             @map("failure_code")
  redactedReason    String?             @map("redacted_reason")
  createdAt         DateTime            @default(now()) @map("created_at")

  @@unique([contextPackageId, checkId], map: "owner_context_checks_package_check_unique")
  @@map("owner_context_resolution_checks")
}

model OwnerInboxReturnPath {
  id                       String                       @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  conversationId           String                       @unique @map("conversation_id") @db.Uuid
  conversation             OwnerConversation            @relation(fields: [conversationId], references: [id], onDelete: Restrict)
  inboxItemId              String                       @map("inbox_item_id")
  originSurface            OwnerConversationSurface     @map("origin_surface")
  originTaskId             String?                      @map("origin_task_id")
  status                   OwnerInboxReturnPathStatus   @default(DRAFT)
  replyPolicy              OwnerReplyPolicy             @default(FREE_TEXT_ONLY) @map("reply_policy")
  allowedActionRiskClasses String[]                     @default([]) @map("allowed_action_risk_classes")
  blockedActionRiskClasses String[]                     @default([]) @map("blocked_action_risk_classes")
  retentionState           OwnerRetentionState          @default(ACTIVE) @map("retention_state")
  activeUntil              DateTime                     @map("active_until")
  archivedAt               DateTime?                    @map("archived_at")
  createdAt                DateTime                     @default(now()) @map("created_at")
  updatedAt                DateTime                     @updatedAt @map("updated_at")

  messages                 OwnerConversationMessage[]

  @@unique([conversationId, inboxItemId], map: "owner_inbox_return_paths_conversation_item_unique")
  @@index([inboxItemId, status], map: "owner_inbox_return_paths_item_status_idx")
  @@map("owner_inbox_return_paths")
}
```

## 4. Required Existing-Model Inverse Relations

After approval, the Prisma implementation must add named inverse relations to `Profile` and `Workspace`. The final names are implementation details, but the ownership meaning is not:

```prisma
model Profile {
  ownerConversations OwnerConversation[]
}

model Workspace {
  ownerConversations OwnerConversation[]
}
```

The Profile relation is the authenticated data owner. The Workspace relation must point to that Profile's active `PERSONAL` workspace in the first runtime slice. A Team workspace is rejected even if the Profile is a member.

## 5. Invariants

Database-enforceable:

1. Every conversation references an existing Profile and Workspace.
2. Visibility is only `PERSONAL_PRIVATE` in the first schema.
3. Message sequence is unique inside a conversation.
4. Optional idempotency key is unique inside a conversation.
5. Each ContextReference is unique per package/source pair.
6. Each resolution check id appears once per package.
7. A conversation has at most one Inbox return path.
8. Foreign keys use `Restrict`; user-facing deletion cannot cascade into history loss.

Service/transaction-enforced:

1. `ownerProfileId` equals the Profile from `requireUser()`; callers cannot provide owner identity.
2. `workspaceId` belongs to the same Profile and is active `PERSONAL`.
3. Message `contextPackageId` and `returnPathId` belong to the same conversation.
4. Every source reference resolves through an authorized server adapter and remains Personal Private.
5. `providerSafe=true` requires all mandatory checks to pass and `deniedRefCount=0`.
6. Inbox return origin, item, task, policy, and target conversation match.
7. Archive operations update the aggregate and append an `OperatingAuditEvent`; no terminal purge follows automatically.

PostgreSQL `CHECK` is not used for cross-table rules 1–6 because those rules depend on other rows. Disposable integration proof is mandatory.

## 6. Retention And Deletion

- Creation services set `activeUntil = createdAt + 180 days`.
- After 180 days, an audited archiver moves the conversation, packages, references, and return path to `ARCHIVED` and sets `archivedAt`.
- User-visible delete is the same archive transition with an explicit reason.
- Archived data remains in the database and is excluded from ordinary active queries.
- There is no terminal purge command, cascade, background job, or retention claim in this task.
- Restore/export/legal hold and future terminal deletion require a separate owner-approved policy.

## 7. Audit And Secret Boundary

The existing `OperatingAuditEvent` remains the append-only envelope. Conversation records keep only opaque audit references where needed. Audit metadata may contain ids, counts, decisions, redaction version, retention state, and proof references; it must not contain message bodies, provider payloads, OAuth secrets, raw signed URLs, or unredacted source content.

Required event families for the later writer review:

- `owner-conversation.create`
- `owner-conversation.read.allowed`
- `owner-conversation.read.denied`
- `owner-conversation.message.submit`
- `owner-conversation.context.resolve`
- `owner-conversation.inbox.return`
- `owner-conversation.archive`
- `owner-conversation.restore` (not enabled in the first runtime slice)

## 8. Query And BFF Boundary

```txt
UI need
  -> OwnerConversation UI-safe contract
  -> Server Component loader / Server Action
  -> requireUser()
  -> find conversation WHERE id = ? AND ownerProfileId = authenticated profile
  -> verify active Personal Workspace and aggregate state
  -> resolve source authorization
  -> map redacted DTO
```

Missing and cross-owner reads return the same `not_found_or_forbidden` result. Client Components never receive owner ids, workspace ids, raw Prisma models, provider payloads, or secret-bearing metadata.

## 9. NANDA Agent Protocol Gate

| AgentFacts-lite field | Proposal posture |
|---|---|
| identity | Existing `owner-ai-work-desktop-conversation-loader`; no public identity. |
| provider | None. |
| lifecycle | `internal_protected_persistence_review`. |
| endpoints | None. |
| protocols | Internal BFF/service contract. |
| capabilities | Proposed durable Personal Private conversation/context/Inbox history. |
| skills | Authorized context resolution only. |
| auth | `requireUser()` plus service authorization. |
| trust | Personal Private fail-closed. |
| observability | Proposal checker and future append-only audit envelope. |
| registry | `externalRegisterable=false`; not registered. |

External agents never receive database access.

## 10. Approval And Stop Conditions

Human approval of this schema packet may authorize a separate disposable implementation task. Stop before:

- editing or applying a production/configured migration without separate approval;
- widening visibility to Team, Company Internal, C-level, Client Portal, or public;
- using an RLS claim as a substitute for service authorization;
- implementing terminal purge;
- importing mock/localStorage conversations into real owner history without an explicit import policy;
- provider activation, public endpoints, external agent access, or external registration.
