#!/usr/bin/env node

import { runSemanticSurfaceChecker } from "./lib/owneros-semantic-surface-checker.mjs"

const PAGE = "src/app/(dashboard)/ai-input/page.tsx"
const CLIENT = "src/app/(dashboard)/ai-input/ai-input-client.tsx"

await runSemanticSurfaceChecker({
  id: "OWNEROS-AIINPUT-UI-001",
  checkerCommand: "pnpm ai-input:simplified:check",
  summaryLabel: "current AI Workbench chat, source, proposal and readiness flows",
  checks: [
    {
      path: PAGE,
      markers: [
        'export const dynamic = "force-dynamic"',
        "buildAIInputFormalReadinessContract",
        "loadAIInputSourceConnectionCatalog",
        "Promise.all",
        "formalReadiness={formalReadiness}",
        "sourceConnectionCatalog={sourceConnectionCatalog}",
        "AIInputClient",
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
        "AIInputHeaderBar",
        "workspaceView === \"chat\"",
        "handleSend",
        "getAIResponse",
        "sourceIndexRows",
        "sourceConnectionCatalog.summary.providerCount",
        "formalReadiness.sourceControlMatrix",
        "FormalReadinessContractPanel",
        "FormalSourceWorkflowGateMatrixTable",
        "TriageProposalCard",
        "resolveProposal",
        "MockModeInlineNotice",
      ],
      forbidden: [
        { label: "Prisma client import", pattern: /@prisma\/client/ },
        { label: "database client import", pattern: /from\s+["']@\/lib\/db["']/ },
        { label: "environment access", pattern: /\bprocess\.env\b/ },
        { label: "external registration enabled", pattern: /externalRegisterable\s*[:=]\s*true/ },
        { label: "public output enabled", pattern: /publicOutput(?:Expanded|Allowed|Enabled)?\s*[:=]\s*true/ },
        { label: "provider runtime enabled", pattern: /providerApiRuntime(?:Allowed|Enabled)?\s*[:=]\s*true/ },
        { label: "external agent DB enabled", pattern: /externalAgentDatabaseAccess(?:Allowed|Enabled)?\s*[:=]\s*true/ },
      ],
    },
    {
      path: "docs/03_feature-reference/REF-003_ui-screen-registry.md",
      markers: ["`UI-011`", "`OWNEROS-AIINPUT-UI-001` AI Input simplification", "Operational UI Does Not Contain Rule Manuals"],
    },
    { path: "package.json", markers: ['"ai-input:simplified:check"'] },
  ],
  selfTests: [{ id: "ai-input-readiness-loader-removal", path: PAGE, marker: "buildAIInputFormalReadinessContract" }],
  surface: {
    route: "/ai-input",
    mode: "protected_server_readiness_loader_plus_interactive_workbench",
    semantics: ["chat", "source index", "context", "triage proposal", "formal readiness", "mock-state disclosure"],
  },
  gateMapping: { gateA: "AI Work Desktop prerequisite only", gateB: "no team claim", gateC: "C5 prerequisite only", gateAchieved: false },
  nanda: { lifecycle: "protected_internal_ui", endpointChanged: false, externalRegisterable: false },
  safety: { databaseWriteAdded: false, providerCallAdded: false, publicOutputExpanded: false, externalRegisterable: false },
})
