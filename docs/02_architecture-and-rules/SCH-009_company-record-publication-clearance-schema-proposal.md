# Company Record, Publication And Clearance Schema Proposal

**Document ID:** `SCH-009`
**Task:** `COMPANY-003`
**Date:** 2026-09-01
**Status:** HUMAN_REVIEW_REQUIRED — proposal only; not present in Prisma schema
**Research:** `RES-039`
**Authorization:** `AUT-009`
**Read BFF:** `COMPANY-002`

## 1. Decision

Use a designated Company Workspace, one stable Company record identity, immutable content versions, one mutable current-publication projection whose history lives in append-only audit, typed workspace grants, and typed SourceAsset lineage.

The proposal adds six models:

1. `CompanyWorkspace`
2. `CompanyRecord`
3. `CompanyRecordVersion`
4. `CompanyPublication`
5. `CompanyWorkspaceGrant`
6. `CompanyRecordSourceReference`

`CompanyRecordProjectLink` and `CompanyPrivateAnnotation` are deliberately deferred. Project links need a separate cross-module capability decision, and private annotations need a clear job distinct from Personal Private versions. File/Media lineage waits for the separately approved durable context-grant schema rather than storing unverified generic asset IDs.

No code in `prisma/schema.prisma`, `prisma/migrations` or `prisma/migration-drafts` is changed by this document.

## 2. Proposed Enums

```prisma
enum CompanyRecordType {
  STRATEGY_INITIATIVE
  COMPETITOR_ENTRY
  PARTNERSHIP_PIPELINE
  STRATEGY_NOTE
  COMPANY_KNOWLEDGE

  @@map("company_record_type")
}

enum CompanyRecordLane {
  PRIVATE_THINKING
  FORMAL_KNOWLEDGE
  POLICY
  CONTRACT

  @@map("company_record_lane")
}

enum CompanyRecordVisibility {
  PERSONAL_PRIVATE
  COMPANY_INTERNAL
  C_LEVEL

  @@map("company_record_visibility")
}

enum CompanyRecordLifecycleState {
  ACTIVE
  ARCHIVED

  @@map("company_record_lifecycle_state")
}

enum CompanyPublicationStatus {
  PROPOSED
  APPROVED
  WITHDRAWN
  ARCHIVED

  @@map("company_publication_status")
}

enum CompanyWorkspaceGrantKind {
  C_LEVEL_READ
  C_LEVEL_ADMINISTRATION

  @@map("company_workspace_grant_kind")
}

enum CompanyWorkspaceGrantStatus {
  ACTIVE
  REVOKED
  ARCHIVED

  @@map("company_workspace_grant_status")
}
```

`EXTERNAL_CLIENT` is deliberately absent. Client Portal/public output cannot be activated through a dormant Company enum.

## 3. Company Workspace Designation

The existing `WorkspaceType` has only `PERSONAL` and `TEAM`. An ordinary Team Workspace must not silently become the Company authorization root. Add a one-to-one marker:

```prisma
model CompanyWorkspace {
  workspaceId           String               @id @map("workspace_id") @db.Uuid
  workspace             Workspace            @relation("CompanyWorkspaceMarker", fields: [workspaceId], references: [id], onDelete: Restrict)
  designatedByProfileId String               @map("designated_by_profile_id") @db.Uuid
  designatedBy          Profile              @relation("CompanyWorkspaceDesignator", fields: [designatedByProfileId], references: [id], onDelete: Restrict)
  humanApprovalRef      String               @map("human_approval_ref")
  auditEventId          String               @map("audit_event_id") @db.Uuid
  auditEvent            OperatingAuditEvent  @relation("CompanyWorkspaceDesignationAudit", fields: [auditEventId], references: [id], onDelete: Restrict)
  archivedAt            DateTime?            @map("archived_at")
  createdAt             DateTime             @default(now()) @map("created_at")

  records               CompanyRecord[]
  publications          CompanyPublication[]
  grants                CompanyWorkspaceGrant[]

  @@map("company_workspaces")
}
```

Designation requires an active `TEAM` Workspace, its active Owner, explicit human approval and an audit event. The first migration never auto-designates existing Team Workspaces.

## 4. Record Aggregate And Retention

```prisma
model CompanyRecord {
  id                  String                      @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  recordType          CompanyRecordType           @map("record_type")
  lane                CompanyRecordLane
  visibility          CompanyRecordVisibility
  ownerProfileId      String?                     @map("owner_profile_id") @db.Uuid
  ownerProfile        Profile?                    @relation("CompanyRecordPrivateOwner", fields: [ownerProfileId], references: [id], onDelete: Restrict)
  personalWorkspaceId String?                     @map("personal_workspace_id") @db.Uuid
  personalWorkspace   Workspace?                  @relation("CompanyRecordPersonalWorkspace", fields: [personalWorkspaceId], references: [id], onDelete: Restrict)
  companyWorkspaceId  String?                     @map("company_workspace_id") @db.Uuid
  companyWorkspace    CompanyWorkspace?           @relation(fields: [companyWorkspaceId], references: [workspaceId], onDelete: Restrict)
  createdByProfileId  String                      @map("created_by_profile_id") @db.Uuid
  createdBy           Profile                     @relation("CompanyRecordCreator", fields: [createdByProfileId], references: [id], onDelete: Restrict)
  lifecycleState      CompanyRecordLifecycleState @default(ACTIVE) @map("lifecycle_state")
  retentionStartedAt  DateTime                    @map("retention_started_at")
  activeUntil         DateTime                    @map("active_until")
  archivedAt          DateTime?                   @map("archived_at")
  archiveReasonCode   String?                     @map("archive_reason_code")
  currentVersionId    String?                     @unique @map("current_version_id") @db.Uuid
  createdAt           DateTime                    @default(now()) @map("created_at")
  updatedAt           DateTime                    @updatedAt @map("updated_at")

  versions            CompanyRecordVersion[]      @relation("CompanyRecordVersions")
  currentVersion      CompanyRecordVersion?       @relation("CompanyRecordCurrentVersion", fields: [id, currentVersionId], references: [recordId, id], onDelete: Restrict)
  publication         CompanyPublication?

  @@index([ownerProfileId, personalWorkspaceId, lifecycleState, updatedAt], map: "company_records_private_scope_state_updated_idx")
  @@index([companyWorkspaceId, visibility, lifecycleState, updatedAt], map: "company_records_company_scope_state_updated_idx")
  @@index([lifecycleState, activeUntil], map: "company_records_retention_active_idx")
  @@map("company_records")
}
```

Required scope XOR:

- `PERSONAL_PRIVATE`: `owner_profile_id` and `personal_workspace_id` are non-null, `company_workspace_id` is null, and lane is `PRIVATE_THINKING`.
- `COMPANY_INTERNAL`/`C_LEVEL`: `company_workspace_id` is non-null, private ownership columns are null, and lane is `FORMAL_KNOWLEDGE`, `POLICY` or `CONTRACT`.
- Personal Workspace must be active, `PERSONAL` and belong to the exact Profile. Shared records must join an active `CompanyWorkspace` marker and active non-Guest membership. These are cross-table transaction checks.

Retention is deterministic: `active_until = retention_started_at + interval '180 days'`. For Personal Private, `retentionStartedAt` is the last substantive human update. For shared/C-level records, it is the last substantive human update that also reset publication to review or received approval. `updatedAt` is never used as the retention clock because system maintenance may change it.

`ACTIVE` requires no archive timestamp/reason; `ARCHIVED` requires both. Product deletion is reversible archive. There is no automatic terminal deletion.

## 5. Immutable Version Shape

```prisma
model CompanyRecordVersion {
  id                   String                 @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  recordId             String                 @map("record_id") @db.Uuid
  record               CompanyRecord          @relation("CompanyRecordVersions", fields: [recordId], references: [id], onDelete: Restrict)
  currentForRecord     CompanyRecord?          @relation("CompanyRecordCurrentVersion")
  version              Int
  title                String
  summary              String
  bodyText             String                 @map("body_text")
  recordStatus         String                 @map("record_status")
  horizon              String?
  priority             String?
  successCriteria      String?                @map("success_criteria")
  resourceNeeds        String?                @map("resource_needs")
  riskNotes            String?                @map("risk_notes")
  category             String?
  strengths            String[]               @default([])
  weaknesses           String[]               @default([])
  recentSignals        String?                @map("recent_signals")
  partnerName          String?                @map("partner_name")
  partnerType          String?                @map("partner_type")
  mutualValue          String?                @map("mutual_value")
  nextAction           String?                @map("next_action")
  targetDate           DateTime?              @db.Date @map("target_date")
  derivedFromVersionId String?                @map("derived_from_version_id") @db.Uuid
  derivedFromVersion   CompanyRecordVersion?  @relation("CompanyRecordVersionLineage", fields: [derivedFromVersionId], references: [id], onDelete: Restrict)
  derivedVersions      CompanyRecordVersion[] @relation("CompanyRecordVersionLineage")
  createdByProfileId   String                 @map("created_by_profile_id") @db.Uuid
  createdBy            Profile                @relation("CompanyRecordVersionCreator", fields: [createdByProfileId], references: [id], onDelete: Restrict)
  auditEventId         String                 @map("audit_event_id") @db.Uuid
  auditEvent           OperatingAuditEvent    @relation("CompanyRecordVersionAudit", fields: [auditEventId], references: [id], onDelete: Restrict)
  createdAt            DateTime               @default(now()) @map("created_at")

  proposedPublications CompanyPublication[]   @relation("CompanyPublicationProposedVersion")
  approvedPublications CompanyPublication[]   @relation("CompanyPublicationApprovedVersion")
  sourceReferences     CompanyRecordSourceReference[]

  @@id([recordId, id], map: "company_record_versions_record_id_pk")
  @@unique([recordId, version], map: "company_record_versions_record_version_unique")
  @@unique([id], map: "company_record_versions_id_unique")
  @@index([derivedFromVersionId], map: "company_record_versions_lineage_idx")
  @@map("company_record_versions")
}
```

Versions have no `isCurrent` field and are never updated or deleted. `CompanyRecord.currentVersionId` is a real composite relation to a version of the same record, so it cannot drift across records. Creating version `n + 1`, changing the current-version FK, resetting publication, refreshing the retention clock and appending audit are one short serializable transaction with bounded retry.

The wide typed row preserves the `PLN-028` initiative/competitor/partnership fields without a generic JSON blob. Repository validation rejects fields that do not apply to the parent record type. A later normalization proposal is allowed only after disposable proof shows this shape inadequate.

## 6. Current Publication Projection

```prisma
model CompanyPublication {
  recordId                 String                   @id @map("record_id") @db.Uuid
  record                   CompanyRecord            @relation(fields: [recordId], references: [id], onDelete: Restrict)
  companyWorkspaceId       String                   @map("company_workspace_id") @db.Uuid
  companyWorkspace         CompanyWorkspace         @relation(fields: [companyWorkspaceId], references: [workspaceId], onDelete: Restrict)
  targetVisibility         CompanyRecordVisibility  @map("target_visibility")
  status                   CompanyPublicationStatus @default(PROPOSED)
  proposedVersionId        String                   @map("proposed_version_id") @db.Uuid
  proposedVersion          CompanyRecordVersion     @relation("CompanyPublicationProposedVersion", fields: [recordId, proposedVersionId], references: [recordId, id], onDelete: Restrict)
  approvedVersionId        String?                  @map("approved_version_id") @db.Uuid
  approvedVersion          CompanyRecordVersion?    @relation("CompanyPublicationApprovedVersion", fields: [recordId, approvedVersionId], references: [recordId, id], onDelete: Restrict)
  proposedByProfileId      String                   @map("proposed_by_profile_id") @db.Uuid
  proposedBy               Profile                  @relation("CompanyPublicationProposer", fields: [proposedByProfileId], references: [id], onDelete: Restrict)
  approvedByProfileId      String?                  @map("approved_by_profile_id") @db.Uuid
  approvedBy               Profile?                 @relation("CompanyPublicationApprover", fields: [approvedByProfileId], references: [id], onDelete: Restrict)
  humanApprovalRef         String?                  @map("human_approval_ref")
  proposalAuditEventId     String                   @map("proposal_audit_event_id") @db.Uuid
  proposalAuditEvent       OperatingAuditEvent      @relation("CompanyPublicationProposalAudit", fields: [proposalAuditEventId], references: [id], onDelete: Restrict)
  decisionAuditEventId     String?                  @map("decision_audit_event_id") @db.Uuid
  decisionAuditEvent       OperatingAuditEvent?     @relation("CompanyPublicationDecisionAudit", fields: [decisionAuditEventId], references: [id], onDelete: Restrict)
  proposedAt               DateTime                 @default(now()) @map("proposed_at")
  decidedAt                DateTime?                @map("decided_at")
  updatedAt                DateTime                 @updatedAt @map("updated_at")

  @@index([companyWorkspaceId, targetVisibility, status], map: "company_publications_workspace_visibility_status_idx")
  @@map("company_publications")
}
```

This row is explicitly a mutable current-state projection. Append-only OperatingAuditEvent rows preserve proposal, approval, withdrawal, archive and replacement history. The publication row itself is not called append-only.

Rules:

- only `COMPANY_INTERNAL` or `C_LEVEL`, and the target equals the record visibility;
- `APPROVED` requires approved version, approver, human approval reference, decision audit and decision timestamp;
- approved version equals the record's current version;
- any new substantive version or source change resets status to `PROPOSED`, clears approval fields, creates a new proposal audit and remains unreadable until re-approved;
- member proposals are allowed; approval requires active Company Owner/Admin and excludes Guest;
- C-level approval does not replace the separate active `C_LEVEL_READ` grant.

The Company BFF deliberately applies a stricter rule than the generic `AUT-009` resolver: both Company Internal and C-level records require approved publication, and C-level additionally requires clearance. Future repositories must preserve this Company-specific gate.

Private-to-shared and C-level-to-internal output creates a new record/version with `derivedFromVersionId`; it never changes the source visibility in place.

## 7. Typed Workspace Grants

```prisma
model CompanyWorkspaceGrant {
  id                   String                      @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  companyWorkspaceId   String                      @map("company_workspace_id") @db.Uuid
  companyWorkspace     CompanyWorkspace            @relation(fields: [companyWorkspaceId], references: [workspaceId], onDelete: Restrict)
  profileId            String                      @map("profile_id") @db.Uuid
  profile              Profile                     @relation("CompanyWorkspaceGrantProfile", fields: [profileId], references: [id], onDelete: Restrict)
  kind                 CompanyWorkspaceGrantKind
  status               CompanyWorkspaceGrantStatus @default(ACTIVE)
  grantedByProfileId   String                      @map("granted_by_profile_id") @db.Uuid
  grantedBy            Profile                     @relation("CompanyWorkspaceGrantor", fields: [grantedByProfileId], references: [id], onDelete: Restrict)
  revokedByProfileId   String?                     @map("revoked_by_profile_id") @db.Uuid
  revokedBy            Profile?                    @relation("CompanyWorkspaceRevoker", fields: [revokedByProfileId], references: [id], onDelete: Restrict)
  humanApprovalRef     String                      @map("human_approval_ref")
  grantAuditEventId    String                      @map("grant_audit_event_id") @db.Uuid
  grantAuditEvent      OperatingAuditEvent         @relation("CompanyWorkspaceGrantAudit", fields: [grantAuditEventId], references: [id], onDelete: Restrict)
  revokeAuditEventId   String?                     @map("revoke_audit_event_id") @db.Uuid
  revokeAuditEvent     OperatingAuditEvent?        @relation("CompanyWorkspaceRevokeAudit", fields: [revokeAuditEventId], references: [id], onDelete: Restrict)
  grantedAt            DateTime                    @default(now()) @map("granted_at")
  revokedAt            DateTime?                   @map("revoked_at")
  archivedAt           DateTime?                   @map("archived_at")

  @@index([profileId, status, kind], map: "company_workspace_grants_profile_status_kind_idx")
  @@index([companyWorkspaceId, kind, status], map: "company_workspace_grants_workspace_kind_status_idx")
  @@map("company_workspace_grants")
}
```

A reviewed partial unique index permits at most one ACTIVE `(company_workspace_id, profile_id, kind)` row while retaining revoked rows and allowing later re-grant. `C_LEVEL_READ` is the `AUT-009` clearance fact. `C_LEVEL_ADMINISTRATION` is a separate designation and never implies record read by itself.

Only the active workspace Owner may grant/revoke `C_LEVEL_ADMINISTRATION`. Owner or active `C_LEVEL_ADMINISTRATION` holder may grant/revoke `C_LEVEL_READ`. Every action reloads active non-Guest membership, requires human approval and audit, and preserves the last active workspace Owner safeguard.

## 8. Typed SourceAsset Lineage

The first schema slice supports the existing owner-scoped `SourceAsset` only. File/Media lineage waits for durable context grants.

```prisma
model CompanyRecordSourceReference {
  id                     String               @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  recordId               String               @map("record_id") @db.Uuid
  recordVersionId        String               @map("record_version_id") @db.Uuid
  recordVersion          CompanyRecordVersion @relation(fields: [recordId, recordVersionId], references: [recordId, id], onDelete: Restrict)
  sourceAssetId          String               @map("source_asset_id") @db.Uuid
  sourceAsset            SourceAsset          @relation(fields: [sourceAssetId], references: [id], onDelete: Restrict)
  sourceOwnerProfileId   String               @map("source_owner_profile_id") @db.Uuid
  sourceOwnerProfile     Profile              @relation("CompanySourceOwnerSnapshot", fields: [sourceOwnerProfileId], references: [id], onDelete: Restrict)
  repackagingApprovalRef String?              @map("repackaging_approval_ref")
  auditEventId           String               @map("audit_event_id") @db.Uuid
  auditEvent             OperatingAuditEvent  @relation("CompanySourceReferenceAudit", fields: [auditEventId], references: [id], onDelete: Restrict)
  createdAt              DateTime             @default(now()) @map("created_at")

  @@unique([recordVersionId, sourceAssetId], map: "company_record_sources_version_source_unique")
  @@index([sourceAssetId], map: "company_record_sources_source_idx")
  @@map("company_record_source_references")
}
```

`sourceOwnerProfileId` is an integrity snapshot, not authority. Repository creation reloads the actual SourceAsset owner and authorization. Shared/C-level versions derived from Personal Private sources require explicit `repackagingApprovalRef`; normal shared readers receive only source counts, never source IDs or bodies. AI retrieval must separately authorize each current source through `AUT-009`; the lineage row cannot grant access.

## 9. Database Constraints Requiring Reviewed SQL

`MIG-011` must name and prove:

1. private versus Company scope XOR and lane coherence;
2. `active_until = retention_started_at + interval '180 days'` plus archive state/timestamp/reason coherence;
3. positive version numbers and immutable-version update/delete triggers;
4. current-version composite FK and same-record publication version FKs;
5. publication target/status/actor/version/audit/timestamp coherence;
6. one ACTIVE grant per Company Workspace/Profile/kind through a partial unique index;
7. grant status/revoke-audit/timestamp coherence;
8. shared/C-level source repackaging approval presence;
9. exact OperatingAuditEvent action-catalog and append-only-trigger fingerprint before any catalog expansion.

Workspace type/ownership, membership state/role, publication approver authority, grant authority, last-Owner, parent record type, source ownership and source visibility are cross-table invariants. PostgreSQL `CHECK` constraints do not safely query other rows; the repository enforces them in one short transaction and disposable proof attacks each case.

## 10. Audit Boundary

The schema references proposed no-secret events for designation, record/version, publication, grants, source links and archive/restore. The existing exact audit action catalog must not be widened merely to install dormant tables. Catalog expansion belongs to the separately reviewed writer slice after exact current fingerprint verification.

Audit metadata stays `{}` or a separately reviewed fixed no-secret shape. It never stores Company title, summary, body, approval reason, SourceAsset body, Profile email, raw request, provider payload, token or secret.

## 11. Repository/BFF Handoff

The later contract delta must be explicit:

- add a `formal_database` repository mode and matching `dataMode` without changing the disabled default;
- make `configuredDatabaseRead` truthful rather than hard-coded false for the injected formal adapter;
- add a separate server-only Prisma repository factory; do not import Prisma in the existing BFF contract/service;
- select only BFF fields and `_count` source references; do not load restricted bodies into list mapping;
- reject Guest for Company Internal/C-level reads even if generic Team membership capability would otherwise be active;
- retain Company-specific approved-publication gate for C-level plus clearance.

```txt
COMPANY-002 protected BFF
  -> requireUser()
  -> injected server-only formal Company repository
  -> designated CompanyWorkspace + active non-Guest membership
  -> current version + publication + typed grants
  -> Company-specific publication gate + AUT-009
  -> active retention
  -> existing minimal Company DTO
```

Missing, guessed, cross-owner, cross-workspace and denied selectors coalesce to `not_found_or_forbidden`. The product default remains disabled until approved signed-in configured evidence exists.

## 12. Non-Claims

- Prisma schema and migration directories are unchanged.
- No configured, disposable or production database was read or written.
- No designation, record, version, publication, grant, source, audit, archive or restore row exists because of this review.
- No Project link, private annotation, File/Media lineage, RLS policy, scheduler, UI, route, Server Action, provider, deployment, public output or external agent path is enabled.
- Gate A/B/C and human acceptance remain not achieved.
