#!/usr/bin/env node

import { runSemanticSurfaceChecker } from "./lib/owneros-semantic-surface-checker.mjs"

const PAGE = "src/app/(dashboard)/settings/page.tsx"
const CLIENT = "src/app/(dashboard)/settings/settings-hub-client.tsx"

await runSemanticSurfaceChecker({
  id: "OWNEROS-UI-003",
  checkerCommand: "pnpm settings:simplified:check",
  summaryLabel: "current protected Settings BFF summaries and boundaries",
  checks: [
    {
      path: PAGE,
      markers: [
        'export const dynamic = "force-dynamic"',
        "resolveCurrentUser",
        "getModulePermissionSnapshotForProfile",
        "buildAgentProtocolReadinessContract",
        "getOwnerAuthBoundaryContract",
        "getOwnerEvidenceConsoleContract",
        "buildAIInputSourceWorkflowOpsReadinessContract",
        "const model: SettingsHubModel",
        "proofHandoff:",
        "SettingsHubClient",
      ],
      forbidden: [
        { label: "Prisma client import", pattern: /@prisma\/client/ },
        { label: "database client import", pattern: /from\s+["']@\/lib\/db["']/ },
        { label: "provider fetch", pattern: /\bfetch\s*\(/ },
      ],
    },
    {
      path: CLIENT,
      markers: [
        "ControlPlaneShell",
        "model.modulePermissionSource",
        "model.sourceConnectionSummary",
        "model.manualOpsCount",
        "model.proofHandoff",
        'href="/admin/ai-governance"',
        'href="/admin/system-readiness"',
        "SettingsClient permissionSnapshot={permissionSnapshot}",
        '"No permission writes"',
        '"No provider activation"',
        '"No public output"',
      ],
      forbidden: [
        { label: "Prisma client import", pattern: /@prisma\/client/ },
        { label: "database client import", pattern: /from\s+["']@\/lib\/db["']/ },
        { label: "environment access", pattern: /\bprocess\.env\b/ },
        { label: "permission write enabled", pattern: /permissionWrite(?:Allowed|Enabled)?\s*[:=]\s*true/ },
        { label: "provider runtime enabled", pattern: /providerApiRuntime(?:Allowed|Enabled)?\s*[:=]\s*true/ },
        { label: "public output enabled", pattern: /publicOutput(?:Expanded|Allowed|Enabled)?\s*[:=]\s*true/ },
        { label: "external registration enabled", pattern: /externalRegisterable\s*[:=]\s*true/ },
      ],
    },
    {
      path: "docs/03_feature-reference/REF-003_ui-screen-registry.md",
      markers: ["`UI-070`", "`OWNEROS-UI-003` Settings simplification", "BFF-First UI Boundary"],
    },
    { path: "package.json", markers: ['"settings:simplified:check"'] },
  ],
  selfTests: [{ id: "settings-owner-evidence-removal", path: PAGE, marker: "getOwnerEvidenceConsoleContract" }],
  surface: {
    route: "/settings",
    mode: "protected_server_loader_plus_ui_safe_settings_model",
    semantics: ["identity", "module permissions", "source readiness", "agent boundary", "proof handoff"],
  },
  gateMapping: { gateA: "owner settings prerequisite only", gateB: "writes remain gated", gateC: "C5 prerequisite only", gateAchieved: false },
  nanda: { lifecycle: "protected_owner_visible", endpointChanged: false, externalRegisterable: false },
  safety: { permissionWrite: false, envMutation: false, providerCall: false, publicOutputExpanded: false, externalRegisterable: false },
})
