#!/usr/bin/env node

import { runSemanticSurfaceChecker } from "./lib/owneros-semantic-surface-checker.mjs"

const PAGE = "src/app/(dashboard)/admin/page.tsx"
const CLIENT = "src/app/(dashboard)/admin/admin-hub-client.tsx"

await runSemanticSurfaceChecker({
  id: "OWNEROS-UI-004",
  checkerCommand: "pnpm admin:simplified:check",
  summaryLabel: "current lightweight Admin overview and protected detail handoff",
  checks: [
    {
      path: PAGE,
      markers: [
        'export const dynamic = "force-dynamic"',
        "getAdminLaunchOverview",
        "overview.loop.currentLevel",
        "overview.summaryItems",
        "overview.launchBlockers",
        "const model: AdminHubModel",
        "AdminHubClient",
      ],
      forbidden: [
        { label: "Prisma client import", pattern: /@prisma\/client/ },
        { label: "database client import", pattern: /from\s+["']@\/lib\/db["']/ },
        { label: "provider fetch", pattern: /\bfetch\s*\(/ },
        { label: "environment access", pattern: /\bprocess\.env\b/ },
      ],
    },
    {
      path: CLIENT,
      markers: [
        "ControlPlaneShell",
        "model.summaryItems.map",
        "model.launchBlockers.map",
        'href="/admin/system-readiness"',
        'href="/admin/detail"',
        "ackStore.update",
        '"Read-only overview"',
        '"No production mutation"',
        '"Acknowledge ≠ resolve"',
      ],
      forbidden: [
        { label: "Prisma client import", pattern: /@prisma\/client/ },
        { label: "database client import", pattern: /from\s+["']@\/lib\/db["']/ },
        { label: "environment access", pattern: /\bprocess\.env\b/ },
        { label: "admin mutation enabled", pattern: /adminMutation(?:Allowed|Enabled)?\s*[:=]\s*true/ },
        { label: "deployment write enabled", pattern: /deployment(?:Api)?Write(?:Allowed|Enabled)?\s*[:=]\s*true/ },
        { label: "provider runtime enabled", pattern: /providerApiRuntime(?:Allowed|Enabled)?\s*[:=]\s*true/ },
        { label: "public output enabled", pattern: /publicOutput(?:Expanded|Allowed|Enabled)?\s*[:=]\s*true/ },
        { label: "external registration enabled", pattern: /externalRegisterable\s*[:=]\s*true/ },
      ],
    },
    {
      path: "src/app/(dashboard)/admin/detail/[section]/page.tsx",
      markers: ["getAdminOwnerEvidenceSection", "AdminDetailSectionPage", 'section !== "owner-evidence"', "OwnerEvidenceClient"],
    },
    {
      path: "docs/03_feature-reference/REF-003_ui-screen-registry.md",
      markers: ["`UI-080`", "`OWNEROS-UI-004` Admin simplification", "`UI-087`"],
    },
    { path: "package.json", markers: ['"admin:simplified:check"'] },
  ],
  selfTests: [{ id: "admin-overview-loader-removal", path: PAGE, marker: "getAdminLaunchOverview" }],
  surface: {
    route: "/admin",
    mode: "protected_read_only_overview_with_detail_routes",
    semantics: ["launch summary", "blocker queue", "system readiness", "full evidence handoff"],
  },
  gateMapping: { gateA: "proof handoff prerequisite only", gateB: "no claim", gateC: "C2/C3/C5 prerequisite only", gateAchieved: false },
  nanda: { lifecycle: "protected_operator_visible", endpointChanged: false, externalRegisterable: false },
  safety: { adminMutation: false, envMutation: false, deploymentApiWrite: false, databaseWrite: false, providerCall: false, externalRegisterable: false },
})
