#!/usr/bin/env node

import { runSemanticSurfaceChecker } from "./lib/owneros-semantic-surface-checker.mjs"

const PAGE = "src/app/(dashboard)/company/page.tsx"

await runSemanticSurfaceChecker({
  id: "OWNEROS-UI-005-COMPANY",
  taskId: "OWNEROS-UI-005",
  checkerCommand: "pnpm company:simplified:check",
  summaryLabel: "current protected Company lane and approval-boundary prototype",
  checks: [
    {
      path: PAGE,
      markers: [
        'moduleKey="company"',
        "companyRecords",
        "readinessRows",
        "boundaryRows",
        "auditRows",
        "companyRecords.map",
        "readinessRows.map",
        "boundaryRows.map",
        "auditRows.map",
        'data-owneros-slot="resource-index company-lanes"',
        "公司 AI 提案",
        "不公開輸出",
        "不自動發布",
        "不做高風險寫入",
        "不讓外部讀 DB",
        "對外登錄關閉",
      ],
      forbidden: [
        { label: "Prisma client import", pattern: /@prisma\/client/ },
        { label: "database client import", pattern: /from\s+["']@\/lib\/db["']/ },
        { label: "environment access", pattern: /\bprocess\.env\b/ },
        { label: "provider runtime enabled", pattern: /providerApiRuntime(?:Allowed|Enabled)?\s*[:=]\s*true/ },
        { label: "public output enabled", pattern: /publicOutput(?:Expanded|Allowed|Enabled)?\s*[:=]\s*true/ },
        { label: "Company publication enabled", pattern: /companyPublication(?:Allowed|Enabled|Runtime)?\s*[:=]\s*true/ },
        { label: "high-risk write enabled", pattern: /highRiskWrite(?:Allowed|Enabled)?\s*[:=]\s*true/ },
        { label: "external registration enabled", pattern: /externalRegisterable\s*[:=]\s*true/ },
      ],
    },
    {
      path: "docs/03_feature-reference/REF-003_ui-screen-registry.md",
      markers: ["`UI-050`", "`OWNEROS-UI-005` Work/Research/Company passes", "Operational UI Does Not Contain Rule Manuals"],
    },
    { path: "package.json", markers: ['"company:simplified:check"'] },
  ],
  selfTests: [{ id: "company-publication-lock-removal", path: PAGE, marker: "不自動發布" }],
  surface: {
    route: "/company",
    mode: "protected_prototype_company_lane_surface",
    semantics: ["private/formal lanes", "readiness", "AI proposal", "audit", "locked publication boundaries"],
  },
  gateMapping: { gateA: "Company owner-path prerequisite only", gateB: "no public/member claim", gateC: "C5 prerequisite only", gateAchieved: false },
  nanda: { lifecycle: "protected_internal_proposal_surface", endpointChanged: false, externalRegisterable: false },
  safety: { databaseWriteAdded: false, providerCallAdded: false, publicOutputExpanded: false, companyPublicationRuntimeAdded: false, highRiskWriteAdded: false, externalRegisterable: false },
})
