# Source Provider Account And Connection Persistence Schema Proposal

**Document ID:** `SCH-010`
**Task:** `AIINPUT-CONN-005`
**Date:** 2026-09-02
**Status:** `HUMAN_REVIEW_REQUIRED` / proposal only
**Runtime:** disabled; no Prisma/schema/migration/configured-database/provider change

## 1. Scope And Truth

This proposal defines seven first-class persistence objects for owner-private source connections:

1. `SourceProviderAccount`
2. `SourceCredentialBinding`
3. evolved `SourceConnection`
4. `SourceConnectionScopeVersion`
5. `SourceConnectionPolicyVersion`
6. `SourceSyncCursor`
7. `SourceConnectionRunEvidence`

`OperatingAuditEvent` already exists and remains the append-only cross-module audit envelope. Its connector action catalog and writer are separate reviewed runtime work.

The seven existing Source Workflow tables were already included in live migration `20260722084811_add_file_media_assets`. This packet does not claim an empty database and does not authorize using, altering or backfilling those rows.

Machine truth:

```txt
proposalOnly: true
humanReviewRequired: true
prismaSchemaEdited: false
executableMigrationCreated: false
configuredDatabaseReadAllowed: false
configuredDatabaseWriteAllowed: false
rlsPolicyApplyAllowed: false
providerRuntimeAllowed: false
credentialWriteAllowed: false
publicOutputAllowed: false
externalRegisterable: false
```

## 2. Enum Shape

Existing `SourceProvider` retains all values for compatibility, including `GOOGLE_DOCS`. Product creation supports only the six reviewed families in this track: `LINE`, `GOOGLE_DRIVE`, `GMAIL`, `GITHUB_MARKDOWN`, `TELEGRAM`, and accountless `RSS`.

```prisma
enum SourceProviderAccountStatus {
  CONNECTED
  REAUTH_REQUIRED
  SCOPE_CHANGE_REQUIRED
  REVOKED
  ERROR
  ARCHIVED
}

enum SourceCredentialBindingStatus {
  ACTIVE
  ROTATED
  REVOKED
  EXPIRED
  ARCHIVED
}

enum SourceConnectionLifecycleStatus {
  DRAFT
  AWAITING_AUTHORIZATION
  AWAITING_SCOPE
  AWAITING_TEST
  AWAITING_APPROVAL
  ACTIVE
  PAUSED
  REVOKED
  ARCHIVED
}

enum SourceConnectionHealthStatus {
  UNKNOWN
  HEALTHY
  RUNNING
  STALE
  PERMISSION_ERROR
  RATE_LIMITED
  PROVIDER_ERROR
  WEBHOOK_ERROR
  RESYNC_REQUIRED
  FAILED
}

enum SourceConnectionArchiveReason {
  RETENTION_WINDOW_ELAPSED
  OWNER_DELETE_REQUEST
  ACCOUNT_REVOKED
  CONNECTION_REVOKED
  SUPERSEDED
  POLICY_VIOLATION
}

enum SourceSyncCursorKind {
  LINE_WEBHOOK_EVENT
  DRIVE_CHANGE_TOKEN
  GMAIL_HISTORY_ID
  GITHUB_DELIVERY_OR_CHANGE
  TELEGRAM_UPDATE_ID
  RSS_VALIDATOR_AND_ITEM
}

enum SourceConnectionRunOperation {
  TEST
  PREVIEW
  INITIAL_IMPORT
  INCREMENTAL_SYNC
  RESYNC
  PAUSE
  RESUME
  REVOKE
  ARCHIVE
}

enum SourceConnectionRunStatus {
  STARTED
  PROPOSAL_READY
  SUCCEEDED
  BLOCKED
  FAILED_RETRYABLE
  FAILED_TERMINAL
}
```

`GOOGLE_DOCS` must not be removed or renamed in this task. New creation is rejected in the BFF; legacy rows retain provider provenance until reviewed remap.

## 3. Proposed Prisma Shape

These blocks are implementation-review shapes. They are not copied into `prisma/schema.prisma` in `AIINPUT-CONN-005`.

```prisma
model SourceProviderAccount {
  id                   String                      @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  ownerId              String                      @map("owner_id") @db.Uuid
  owner                Profile                     @relation(fields: [ownerId], references: [id], onDelete: Restrict)
  provider             SourceProvider
  providerSubjectHash  String                      @map("provider_subject_hash")
  accountLabel         String                      @map("account_label")
  status               SourceProviderAccountStatus @default(CONNECTED)
  grantedScopesDigest  String                      @map("granted_scopes_digest")
  grantedScopeLabels   String[]                    @default([]) @map("granted_scope_labels")
  lastAuthorizedAt     DateTime                    @map("last_authorized_at")
  revokedAt            DateTime?                   @map("revoked_at")
  retentionStartedAt   DateTime                    @map("retention_started_at")
  activeUntil          DateTime                    @map("active_until")
  archivedAt           DateTime?                   @map("archived_at")
  archiveReason        SourceConnectionArchiveReason? @map("archive_reason")
  createdAt            DateTime                    @default(now()) @map("created_at")
  updatedAt            DateTime                    @updatedAt @map("updated_at")

  credentials SourceCredentialBinding[]
  connections SourceConnection[]

  @@unique([ownerId, id], map: "source_provider_accounts_owner_id_unique")
  @@unique([ownerId, provider, id], map: "source_provider_accounts_owner_provider_id_unique")
  @@index([ownerId, provider, status], map: "source_provider_accounts_owner_provider_status_idx")
  @@index([activeUntil, status], map: "source_provider_accounts_active_until_status_idx")
  @@map("source_provider_accounts")
}

model SourceCredentialBinding {
  id                    String                        @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  ownerId               String                        @map("owner_id") @db.Uuid
  owner                 Profile                       @relation(fields: [ownerId], references: [id], onDelete: Restrict)
  providerAccountId     String                        @map("provider_account_id") @db.Uuid
  providerAccount       SourceProviderAccount         @relation(fields: [ownerId, providerAccountId], references: [ownerId, id], onDelete: Restrict)
  version               Int
  credentialRef         String                        @map("credential_ref")
  credentialRefDigest   String                        @map("credential_ref_digest")
  status                SourceCredentialBindingStatus @default(ACTIVE)
  boundAt               DateTime                      @default(now()) @map("bound_at")
  rotatedAt             DateTime?                     @map("rotated_at")
  revokedAt             DateTime?                     @map("revoked_at")
  archivedAt            DateTime?                     @map("archived_at")
  auditRef              String                        @map("audit_ref")

  @@unique([providerAccountId, version], map: "source_credential_bindings_account_version_unique")
  @@index([ownerId, status], map: "source_credential_bindings_owner_status_idx")
  @@map("source_credential_bindings")
}

model SourceConnection {
  id                       String                           @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  ownerId                  String                           @map("owner_id") @db.Uuid
  owner                    Profile                          @relation(fields: [ownerId], references: [id], onDelete: Restrict)
  provider                 SourceProvider
  providerAccountId        String?                          @map("provider_account_id") @db.Uuid
  providerAccount          SourceProviderAccount?           @relation(fields: [ownerId, provider, providerAccountId], references: [ownerId, provider, id], onDelete: Restrict)
  displayName              String                           @map("display_name")
  lifecycleStatus          SourceConnectionLifecycleStatus  @default(DRAFT) @map("lifecycle_status")
  healthStatus             SourceConnectionHealthStatus     @default(UNKNOWN) @map("health_status")
  currentScopeVersion      Int?                             @map("current_scope_version")
  currentScope             SourceConnectionScopeVersion?    @relation("CurrentSourceScope", fields: [id, currentScopeVersion], references: [sourceConnectionId, version], onDelete: Restrict)
  activeScopeFingerprintHash String?                        @map("active_scope_fingerprint_hash")
  currentPolicyVersion     Int?                             @map("current_policy_version")
  currentPolicy            SourceConnectionPolicyVersion?   @relation("CurrentSourcePolicy", fields: [id, currentPolicyVersion], references: [sourceConnectionId, version], onDelete: Restrict)
  lastSuccessfulRunAt      DateTime?                        @map("last_successful_run_at")
  nextRunAt                DateTime?                        @map("next_run_at")
  revokedAt                DateTime?                        @map("revoked_at")
  retentionStartedAt       DateTime                         @map("retention_started_at")
  activeUntil              DateTime                         @map("active_until")
  archivedAt               DateTime?                        @map("archived_at")
  archiveReason            SourceConnectionArchiveReason?   @map("archive_reason")
  legacyStatus             SourceConnectionStatus           @default(SETUP_REQUIRED) @map("status") // COMPATIBILITY_ONLY_READ_ONLY
  legacyInputMode          String?                          @map("input_mode") // COMPATIBILITY_ONLY_READ_ONLY
  legacyScopeSummary       String?                          @map("scope_summary") // COMPATIBILITY_ONLY_READ_ONLY
  legacySecretRef          String?                          @map("secret_ref") // COMPATIBILITY_ONLY_READ_ONLY
  legacyProviderAccountRef String?                          @map("provider_account_ref") // COMPATIBILITY_ONLY_READ_ONLY
  legacyLastSyncAt         DateTime?                        @map("last_sync_at") // COMPATIBILITY_ONLY_READ_ONLY
  legacyNextSyncAt         DateTime?                        @map("next_sync_at") // COMPATIBILITY_ONLY_READ_ONLY
  legacyDeletedAt          DateTime?                        @map("deleted_at") // COMPATIBILITY_ONLY_READ_ONLY
  legacyRetentionClass     SourceRetentionClass             @default(STANDARD) @map("retention_class") // COMPATIBILITY_ONLY_READ_ONLY
  legacyRedactionVersion   Int                              @default(1) @map("redaction_version") // COMPATIBILITY_ONLY_READ_ONLY
  legacyMetadata           Json                             @default("{}") @map("metadata") // COMPATIBILITY_ONLY_READ_ONLY
  createdAt                DateTime                         @default(now()) @map("created_at")
  updatedAt                DateTime                         @updatedAt @map("updated_at")

  scopeVersions  SourceConnectionScopeVersion[]  @relation("SourceScopeHistory")
  policyVersions SourceConnectionPolicyVersion[] @relation("SourcePolicyHistory")
  cursors        SourceSyncCursor[]
  runEvidence    SourceConnectionRunEvidence[]
  assets         SourceAsset[]
  workflowRuns   AIWorkflowRun[]

  @@unique([ownerId, id], map: "source_connections_owner_id_unique")
  @@unique([ownerId, provider, id], map: "source_connections_owner_provider_id_unique")
  @@index([ownerId, legacyStatus])
  @@index([ownerId, provider, legacyStatus])
  @@index([ownerId, updatedAt])
  @@index([ownerId, lifecycleStatus, healthStatus], map: "source_connections_owner_lifecycle_health_idx")
  @@index([providerAccountId, lifecycleStatus], map: "source_connections_account_lifecycle_idx")
  @@index([activeUntil, lifecycleStatus], map: "source_connections_active_until_lifecycle_idx")
  @@map("source_connections")
}

model SourceConnectionScopeVersion {
  id                 String           @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  ownerId            String           @map("owner_id") @db.Uuid
  owner              Profile          @relation("SourceScopeOwner", fields: [ownerId], references: [id], onDelete: Restrict)
  sourceConnectionId String           @map("source_connection_id") @db.Uuid
  sourceConnection   SourceConnection @relation("SourceScopeHistory", fields: [ownerId, sourceConnectionId], references: [ownerId, id], onDelete: Restrict)
  version            Int
  scopeKind          String           @map("scope_kind")
  scopeEnvelopeRef   String           @map("scope_envelope_ref")
  scopeFingerprintHash String         @map("scope_fingerprint_hash")
  redactedScopeLabel String           @map("redacted_scope_label")
  approvedByProfileId String          @map("approved_by_profile_id") @db.Uuid
  approvedBy         Profile          @relation("SourceScopeApprover", fields: [approvedByProfileId], references: [id], onDelete: Restrict)
  approvalRef        String           @map("approval_ref")
  createdAt          DateTime         @default(now()) @map("created_at")
  currentFor         SourceConnection? @relation("CurrentSourceScope")

  @@unique([sourceConnectionId, version], map: "source_connection_scope_versions_connection_version_unique")
  @@index([ownerId, createdAt], map: "source_connection_scope_versions_owner_created_idx")
  @@map("source_connection_scope_versions")
}

model SourceConnectionPolicyVersion {
  id                  String           @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  ownerId             String           @map("owner_id") @db.Uuid
  owner               Profile          @relation("SourcePolicyOwner", fields: [ownerId], references: [id], onDelete: Restrict)
  sourceConnectionId  String           @map("source_connection_id") @db.Uuid
  sourceConnection    SourceConnection @relation("SourcePolicyHistory", fields: [ownerId, sourceConnectionId], references: [ownerId, id], onDelete: Restrict)
  version             Int
  syncMode            String           @map("sync_mode")
  analysisMode        String           @map("analysis_mode")
  targetModule        String           @map("target_module")
  riskLevel           String           @map("risk_level")
  retentionDays       Int              @default(180) @map("retention_days")
  redactionVersion    Int              @default(1) @map("redaction_version")
  validatedPolicy     Json             @map("validated_policy")
  approvedByProfileId String           @map("approved_by_profile_id") @db.Uuid
  approvedBy          Profile          @relation("SourcePolicyApprover", fields: [approvedByProfileId], references: [id], onDelete: Restrict)
  approvalRef         String           @map("approval_ref")
  createdAt           DateTime         @default(now()) @map("created_at")
  currentFor          SourceConnection? @relation("CurrentSourcePolicy")

  @@unique([sourceConnectionId, version], map: "source_connection_policy_versions_connection_version_unique")
  @@index([ownerId, createdAt], map: "source_connection_policy_versions_owner_created_idx")
  @@map("source_connection_policy_versions")
}

model SourceSyncCursor {
  id                 String               @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  ownerId            String               @map("owner_id") @db.Uuid
  owner              Profile              @relation(fields: [ownerId], references: [id], onDelete: Restrict)
  sourceConnectionId String               @map("source_connection_id") @db.Uuid
  sourceConnection   SourceConnection     @relation(fields: [ownerId, sourceConnectionId], references: [ownerId, id], onDelete: Restrict)
  cursorKind         SourceSyncCursorKind @map("cursor_kind")
  cursorRef          String               @map("cursor_ref")
  cursorDigest       String               @map("cursor_digest")
  generation         Int                  @default(1)
  lastAdvancedAt     DateTime?            @map("last_advanced_at")
  resetRequiredAt    DateTime?            @map("reset_required_at")
  updatedAt          DateTime             @updatedAt @map("updated_at")

  @@unique([sourceConnectionId, cursorKind], map: "source_sync_cursors_connection_kind_unique")
  @@index([ownerId, updatedAt], map: "source_sync_cursors_owner_updated_idx")
  @@map("source_sync_cursors")
}

model SourceConnectionRunEvidence {
  id                       String                       @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  ownerId                  String                       @map("owner_id") @db.Uuid
  owner                    Profile                      @relation(fields: [ownerId], references: [id], onDelete: Restrict)
  sourceConnectionId       String                       @map("source_connection_id") @db.Uuid
  sourceConnection         SourceConnection             @relation(fields: [ownerId, sourceConnectionId], references: [ownerId, id], onDelete: Restrict)
  scopeVersion             Int                          @map("scope_version")
  scope                    SourceConnectionScopeVersion @relation(fields: [sourceConnectionId, scopeVersion], references: [sourceConnectionId, version], onDelete: Restrict)
  policyVersion            Int                          @map("policy_version")
  policy                   SourceConnectionPolicyVersion @relation(fields: [sourceConnectionId, policyVersion], references: [sourceConnectionId, version], onDelete: Restrict)
  operation                SourceConnectionRunOperation
  status                   SourceConnectionRunStatus
  idempotencyKeyHash       String                       @map("idempotency_key_hash")
  providerEventKeyHash     String?                      @map("provider_event_key_hash")
  cursorBeforeDigest       String?                      @map("cursor_before_digest")
  cursorAfterDigest        String?                      @map("cursor_after_digest")
  itemCount                Int                          @default(0) @map("item_count")
  proposalCount            Int                          @default(0) @map("proposal_count")
  errorClass               String?                      @map("error_class")
  proofRef                 String                       @map("proof_ref")
  auditRef                 String                       @map("audit_ref")
  startedAt                DateTime                     @map("started_at")
  completedAt              DateTime?                    @map("completed_at")
  createdAt                DateTime                     @default(now()) @map("created_at")

  @@unique([sourceConnectionId, idempotencyKeyHash], map: "source_connection_run_evidence_connection_idempotency_unique")
  @@index([ownerId, status, createdAt], map: "source_connection_run_evidence_owner_status_created_idx")
  @@index([sourceConnectionId, operation, createdAt], map: "source_connection_run_evidence_connection_operation_created_idx")
  @@map("source_connection_run_evidence")
}
```

## 4. Required SQL Constraints And Indexes

Prisma cannot express all required constraints. A reviewed future SQL draft must include these named invariants:

```sql
-- Exactly one active account identity; revoked/archive history remains insertable.
CREATE UNIQUE INDEX source_provider_accounts_active_identity_unique
ON source_provider_accounts (owner_id, provider, provider_subject_hash)
WHERE status IN ('CONNECTED', 'REAUTH_REQUIRED', 'SCOPE_CHANGE_REQUIRED', 'ERROR');

-- Exactly one active credential binding per account.
CREATE UNIQUE INDEX source_credential_bindings_active_account_unique
ON source_credential_bindings (provider_account_id)
WHERE status = 'ACTIVE';

-- Exact duplicate active source scope is blocked while history remains insertable.
CREATE UNIQUE INDEX source_connections_active_scope_unique
ON source_connections (
  owner_id,
  provider,
  COALESCE(provider_account_id, '00000000-0000-0000-0000-000000000000'::uuid),
  active_scope_fingerprint_hash
)
WHERE lifecycle_status NOT IN ('REVOKED', 'ARCHIVED')
  AND active_scope_fingerprint_hash IS NOT NULL;

ALTER TABLE source_connections
  ADD CONSTRAINT source_connections_account_provider_xor_check
  CHECK (
    (provider = 'RSS' AND provider_account_id IS NULL)
    OR
    (provider IN ('LINE', 'GOOGLE_DRIVE', 'GMAIL', 'GITHUB_MARKDOWN', 'TELEGRAM') AND provider_account_id IS NOT NULL)
    OR
    (provider IN ('MANUAL', 'LOCAL_FILE', 'URL', 'GOOGLE_DOCS') AND lifecycle_status <> 'ACTIVE')
  );

ALTER TABLE source_connections
  ADD CONSTRAINT source_connections_active_until_check
  CHECK (active_until = retention_started_at + interval '180 days');

ALTER TABLE source_provider_accounts
  ADD CONSTRAINT source_provider_accounts_active_until_check
  CHECK (active_until = retention_started_at + interval '180 days');

ALTER TABLE source_connections
  ADD CONSTRAINT source_connections_archive_coherence_check
  CHECK (
    (lifecycle_status = 'ARCHIVED' AND archived_at IS NOT NULL AND archive_reason IS NOT NULL)
    OR
    (lifecycle_status <> 'ARCHIVED' AND archived_at IS NULL AND archive_reason IS NULL)
  );

ALTER TABLE source_provider_accounts
  ADD CONSTRAINT source_provider_accounts_archive_coherence_check
  CHECK (
    (status = 'ARCHIVED' AND archived_at IS NOT NULL AND archive_reason IS NOT NULL)
    OR
    (status <> 'ARCHIVED' AND archived_at IS NULL AND archive_reason IS NULL)
  );

ALTER TABLE source_connection_scope_versions
  ADD CONSTRAINT source_connection_scope_versions_approver_is_owner_check
  CHECK (approved_by_profile_id = owner_id);

ALTER TABLE source_connection_policy_versions
  ADD CONSTRAINT source_connection_policy_versions_approver_is_owner_check
  CHECK (approved_by_profile_id = owner_id);
```

`activeScopeFingerprintHash` is a denormalized current-pointer projection. The same transaction that switches `currentScopeVersion` must copy the selected immutable version's fingerprint into this field. The repository must re-read both values and reject drift.

All new foreign keys use `ON DELETE RESTRICT`. `Cascade` and `SetNull` are forbidden for the seven new/evolved lineage relations.

The implementation must also add the named reverse relation collections to `Profile` for the proposed owner/approver relations. The block retains every current physical `source_connections` column and the existing `SourceAsset`/`AIWorkflowRun` relations; compatibility fields remain read-only until reconciliation, so the first additive migration does not silently drop legacy data or indexes.

## 5. Immutable And Mutable Boundaries

- `SourceConnectionScopeVersion`, `SourceConnectionPolicyVersion` and `SourceConnectionRunEvidence` are append-only after insert.
- `SourceProviderAccount`, `SourceConnection`, `SourceCredentialBinding` and `SourceSyncCursor` are current projections with append-only OperatingAuditEvent history.
- `currentScopeVersion` and `currentPolicyVersion` use composite same-connection foreign keys; a version from another connection cannot become current.
- Scope or policy updates insert a new immutable version, write audit evidence, then atomically switch the current pointer.
- Cursor update and successful run evidence commit in one short transaction; the cursor is never advanced before evidence exists.
- A Gmail history `404` or provider-equivalent expiration sets `RESYNC_REQUIRED`; it does not silently replace the cursor.

## 6. Secret And Sensitive-Identifier Rules

Allowed persistence:

- opaque `credentialRef`, `scopeEnvelopeRef` and `cursorRef` usable only by a reviewed server adapter;
- keyed hashes/digests for provider subject, duplicate scope, cursor and idempotency comparison;
- redacted human-readable account/scope labels;
- bounded error classes and counts.

Forbidden in these models, UI DTOs, audit metadata and proof packets:

- access/refresh tokens, authorization codes, bot tokens, channel/webhook/client secrets;
- cookies, service-role keys and database URLs;
- raw provider subject/account ID, folder/file/chat/mailbox/repository IDs;
- raw cursor, raw source body, provider payload or unrestricted provider error.

Credential and scope/cursor refs are server-only selected fields. Normal read mappers never select or return them.

## 7. Retention And Archive

- Active retention is exactly 180 days from the latest substantive human-approved account/connection change.
- System sync, cursor, retry and health changes do not reset `retentionStartedAt`.
- At expiry, provider activity stops and the aggregate becomes archived.
- Delete requests become `OWNER_DELETE_REQUEST` archive transitions. There is no terminal delete or purge in this proposal.
- Child rows remain linked under `Restrict` and inherit archive visibility through the parent.
- Revocation immediately retires external credential material through a later approved secret adapter, while the DB metadata and audit lineage are preserved.

## 8. Required Negative Proof

A disposable implementation is not accepted until it proves:

1. two owners cannot list, resolve, mutate, revoke or infer each other's accounts/connections;
2. child rows with an owner different from their provider account/connection are rejected by composite foreign keys;
3. caller-supplied owner/account/provider/native IDs are rejected or ignored;
4. account owner/provider mismatch is rejected by FK/service checks;
5. RSS with an account and credentialed provider without an account are rejected;
6. new `GOOGLE_DOCS` connection creation and activation are rejected;
7. active duplicate provider subject and active duplicate normalized scope are rejected;
8. revoked account history can coexist with a reauthorized account row;
9. scope/policy current pointers cannot reference another connection;
10. immutable scope/policy/run rows cannot be updated or deleted;
11. cursor failure leaves the prior cursor unchanged; success commits evidence before/with advance;
12. archive/retention timestamp and reason coherence are enforced;
13. account revoke stops all dependent connections without deleting SourceAssets or provenance;
14. mapper and audit output contain no credential/scope/cursor refs, hashes, provider native IDs, source body, raw errors or secrets;
15. unknown/malformed repository/provider output fails closed;
16. external agents, public output and final module writes remain unavailable.

## 9. Approval Boundary

Future disposable implementation requires the exact phrase:

```txt
APPROVE_AIINPUT_CONN_005_SCHEMA_FOR_DISPOSABLE_IMPLEMENTATION
```

It does not authorize configured/production database apply, RLS, OAuth, credential writes, callbacks, webhooks, polling, provider calls, product runtime, public output, module final writes, external database access or external registration.
