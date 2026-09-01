#!/usr/bin/env node

import { runSemanticSurfaceChecker } from "./lib/owneros-semantic-surface-checker.mjs"

const PAGE = "src/app/(dashboard)/work/page.tsx"
const CLIENT = "src/app/(dashboard)/work/work-client.tsx"

await runSemanticSurfaceChecker({
  id: "OWNEROS-UI-005-WORK",
  taskId: "OWNEROS-UI-005",
  checkerCommand: "pnpm work:simplified:check",
  summaryLabel: "current authorized Personal/Team workspace and project index",
  checks: [
    {
      path: PAGE,
      markers: [
        'export const dynamic = "force-dynamic"',
        "requireUser",
        "getWorkspaceProjectIndexForProfile",
        "getTeamWorkspaceCreateReadinessForProfile",
        "getTeamWorkspaceInvitationIndexForProfile",
        "workspaceParam",
        "initialIndex={initialIndex}",
        "initialTeamCollaboration={initialTeamCollaboration}",
        "WorkClient",
      ],
      forbidden: [
        { label: "Prisma client import", pattern: /@prisma\/client/ },
        { label: "database client import", pattern: /from\s+["']@\/lib\/db["']/ },
        { label: "environment access", pattern: /\bprocess\.env\b/ },
      ],
    },
    {
      path: CLIENT,
      markers: [
        '"use client"',
        "initialIndex.projects",
        "initialIndex.selectedWorkspace",
        "item.projectRole",
        "item.isReadOnly",
        "initialIndex.canUseLegacyPersonalWrites",
        "CreateTeamWorkspaceDialog",
        "TeamCollaborationSheet",
        'data-owneros-slot="agent-proposal-pane proposal-review"',
        'data-owneros-slot="records-audit work-audit"',
        'data-owneros-slot="settings-boundaries work-boundary"',
        "workCopy.boundary.noPublicOutput",
        "workCopy.boundary.noExternalAgent",
        "workCopy.boundary.teamWritesGated",
      ],
      forbidden: [
        { label: "Prisma client import", pattern: /@prisma\/client/ },
        { label: "database client import", pattern: /from\s+["']@\/lib\/db["']/ },
        { label: "environment access", pattern: /\bprocess\.env\b/ },
        { label: "provider runtime enabled", pattern: /providerApiRuntime(?:Allowed|Enabled)?\s*[:=]\s*true/ },
        { label: "public output enabled", pattern: /publicOutput(?:Expanded|Allowed|Enabled)?\s*[:=]\s*true/ },
        { label: "external registration enabled", pattern: /externalRegisterable\s*[:=]\s*true/ },
      ],
    },
    {
      path: "docs/03_feature-reference/REF-003_ui-screen-registry.md",
      markers: ["`UI-020`", "`OWNEROS-UI-005` Work/Research/Company passes", "BFF-First UI Boundary"],
    },
    { path: "package.json", markers: ['"work:simplified:check"'] },
  ],
  selfTests: [{ id: "work-authorized-index-removal", path: PAGE, marker: "getWorkspaceProjectIndexForProfile" }],
  surface: {
    route: "/work",
    mode: "protected_db_backed_authorized_workspace_index",
    semantics: ["personal workspace", "team workspace", "project index", "role/read-only state", "agent proposal", "audit/boundaries"],
  },
  gateMapping: { gateA: "Work owner path prerequisite only", gateB: "shared visibility/role prerequisite only", gateC: "C5 prerequisite only", gateAchieved: false },
  nanda: { lifecycle: "protected_internal_agent_proposal_surface", endpointChanged: false, externalRegisterable: false },
  safety: { databaseRead: true, databaseWriteAdded: false, providerCallAdded: false, publicOutputExpanded: false, externalRegisterable: false },
})
