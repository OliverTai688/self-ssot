#!/usr/bin/env node

import { runSemanticSurfaceChecker } from "./lib/owneros-semantic-surface-checker.mjs"

const PAGE = "src/app/(dashboard)/dashboard/page.tsx"
const CLIENT = "src/app/(dashboard)/dashboard/today-client.tsx"

await runSemanticSurfaceChecker({
  id: "OWNEROS-UI-002",
  checkerCommand: "pnpm dashboard:simplified:check",
  summaryLabel: "current DailyCommandCenter → UI-safe Today surface",
  checks: [
    {
      path: PAGE,
      markers: [
        'export const dynamic = "force-dynamic"',
        "getDailyCommandCenter",
        "commandCenter.actions.map",
        "commandCenter.summary.primaryAction",
        "actionQueue={actionQueue}",
        "TodayClient",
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
        'data-owneros-ui="today-daily-loop"',
        "useActionState",
        "form action={proposalAction}",
        "primaryActions.slice(0, 3)",
        'href="/admin/system-readiness"',
        'href="/ai-input"',
        'href="/inbox"',
        "proposal.governance.providerCallEnabled",
        "proposal.governance.databaseWriteEnabled",
        "proposal.auditPreview",
      ],
      forbidden: [
        { label: "Prisma client import", pattern: /@prisma\/client/ },
        { label: "database client import", pattern: /from\s+["']@\/lib\/db["']/ },
        { label: "environment access", pattern: /\bprocess\.env\b/ },
        { label: "external registration enabled", pattern: /externalRegisterable\s*[:=]\s*true/ },
        { label: "public output enabled", pattern: /publicOutput(?:Expanded|Allowed|Enabled)?\s*[:=]\s*true/ },
      ],
    },
    {
      path: "docs/03_feature-reference/REF-003_ui-screen-registry.md",
      markers: ["`UI-010`", "`OWNEROS-UI-002` dashboard simplification", "Operational UI Does Not Contain Rule Manuals"],
    },
    { path: "package.json", markers: ['"dashboard:simplified:check"'] },
  ],
  selfTests: [{ id: "dashboard-loader-removal", path: PAGE, marker: "getDailyCommandCenter" }],
  surface: {
    route: "/dashboard",
    mode: "protected_server_loader_plus_interactive_client",
    semantics: ["daily action queue", "owner comment", "proposal draft", "AI summary", "Admin proof handoff"],
  },
  gateMapping: { gateA: "operating-entry prerequisite only", gateB: "no claim", gateC: "C5 prerequisite only", gateAchieved: false },
  safety: { databaseWriteAdded: false, providerCallAdded: false, publicOutputExpanded: false, externalRegisterable: false },
})
