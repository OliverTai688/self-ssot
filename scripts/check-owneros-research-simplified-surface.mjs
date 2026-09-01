#!/usr/bin/env node

import { runSemanticSurfaceChecker } from "./lib/owneros-semantic-surface-checker.mjs"

const PAGE = "src/app/(dashboard)/research/page.tsx"

await runSemanticSurfaceChecker({
  id: "OWNEROS-UI-005-RESEARCH",
  taskId: "OWNEROS-UI-005",
  checkerCommand: "pnpm research:simplified:check",
  summaryLabel: "current Research prototype resource index and routed work areas",
  checks: [
    {
      path: PAGE,
      markers: [
        '"use client"',
        "useResearch",
        "issues",
        "questions",
        "sources",
        "writingProjects",
        "openQuestionCount",
        "recentIssues",
        'href: "/research/exploration"',
        'href: "/research/readiness"',
        'href: "/research/issues"',
        'href: "/research/sources"',
        'href: "/research/writing"',
        'data-owneros-slot="resource-index research-queue"',
        'data-owneros-slot="detail-pane research-recent"',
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
      markers: ["`UI-030`", "`UI-041`", "`OWNEROS-UI-005` Work/Research/Company passes"],
    },
    { path: "package.json", markers: ['"research:simplified:check"'] },
  ],
  selfTests: [{ id: "research-resource-index-removal", path: PAGE, marker: 'data-owneros-slot="resource-index research-queue"' }],
  surface: {
    route: "/research",
    mode: "protected_client_context_prototype",
    semantics: ["issue/question queue", "source collection", "writing output", "readiness handoff", "recent detail"],
    limitations: ["prototype context only", "no persistence or agent-workspace claim"],
  },
  gateMapping: { gateA: "Research navigation prerequisite only", gateB: "no collaboration claim", gateC: "C5 prerequisite only", gateAchieved: false },
  nanda: { lifecycle: "protected_prototype_no_new_capability", endpointChanged: false, externalRegisterable: false },
  safety: { databaseWriteAdded: false, providerCallAdded: false, publicOutputExpanded: false, externalRegisterable: false },
})
