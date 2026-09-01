#!/usr/bin/env node

import { promises as dns } from "node:dns"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"

import {
  listJsonEvidenceFiles,
  loopFromEvidenceFileName,
  selectCurrentLaunchAuthEvidence,
} from "./lib/launch-evidence-consumer.mjs"

const TASK_ID = "DEPLOY-004-PERSONAL-OS-VERCEL-PROJECT-DOMAIN-READINESS"
const ALLOWED_HOSTNAME = "www.person.yzedtech.com"
const DEFAULT_PROVIDER_PACKET =
  "docs/2_agent-input/generated/agent-loop/gates/owner-ai-work-desktop-gate-state.json"
const DEFAULT_REPORTS_DIRECTORY =
  "docs/2_agent-input/generated/agent-loop/reports"
const DEFAULT_PROJECT_LINK = ".vercel/project.json"
const DEFAULT_OUT =
  "docs/2_agent-input/generated/agent-loop/deployment-readiness/latest-personal-os-vercel-target-readiness.json"

const BLOCKER_ORDER = [
  "provider_evidence_missing",
  "project_missing",
  "project_unlinked",
  "domain_unassigned",
  "dns_unresolved",
  "deployment_missing",
  "deployed_commit_unknown",
  "environment_proof_missing",
  "auth_status_unreachable",
]

function parseArgs(argv) {
  const args = {
    hostname: ALLOWED_HOSTNAME,
    providerPacket: DEFAULT_PROVIDER_PACKET,
    launchProof: null,
    authProof: null,
    reportsDirectory: DEFAULT_REPORTS_DIRECTORY,
    projectLink: DEFAULT_PROJECT_LINK,
    out: DEFAULT_OUT,
    json: false,
    help: false,
  }
  const filtered = argv.filter((arg) => arg !== "--")

  for (let index = 0; index < filtered.length; index += 1) {
    const arg = filtered[index]
    if (arg === "--hostname") {
      args.hostname = requiredValue(filtered, index, arg)
      index += 1
    } else if (arg === "--provider-packet") {
      args.providerPacket = requiredValue(filtered, index, arg)
      index += 1
    } else if (arg === "--launch-proof") {
      args.launchProof = requiredValue(filtered, index, arg)
      index += 1
    } else if (arg === "--auth-proof") {
      args.authProof = requiredValue(filtered, index, arg)
      index += 1
    } else if (arg === "--reports-dir") {
      args.reportsDirectory = requiredValue(filtered, index, arg)
      index += 1
    } else if (arg === "--project-link") {
      args.projectLink = requiredValue(filtered, index, arg)
      index += 1
    } else if (arg === "--out") {
      args.out = requiredValue(filtered, index, arg)
      index += 1
    } else if (arg === "--json") args.json = true
    else if (arg === "--help" || arg === "-h") args.help = true
    else throw new Error("unknown_argument")
  }

  if (args.hostname !== ALLOWED_HOSTNAME) throw new Error("hostname_not_allowlisted")
  if (Boolean(args.launchProof) !== Boolean(args.authProof)) {
    throw new Error("launch_and_auth_proof_must_be_injected_together")
  }
  return args
}

function requiredValue(args, index, flag) {
  const value = args[index + 1]
  if (!value || value.startsWith("--")) throw new Error(`${flag}_requires_value`)
  return value
}

function printHelp() {
  console.log("Check Personal OS Vercel project/domain readiness without provider mutation")
  console.log("")
  console.log("Usage: pnpm deploy:target-readiness:check -- --json --out <path>")
  console.log(`Only ${ALLOWED_HOSTNAME} is accepted.`)
}

function resolveLaunchAuthEvidence(args) {
  if (args.launchProof && args.authProof) {
    const launchLoop = loopFromEvidenceFileName(args.launchProof)
    const authLoop = loopFromEvidenceFileName(args.authProof)
    const bothCurrent =
      Number.isInteger(launchLoop) &&
      Number.isInteger(authLoop) &&
      launchLoop === authLoop
    const bothLegacy = launchLoop === null && authLoop === null
    if (!bothCurrent && !bothLegacy) {
      throw new Error("launch_auth_evidence_generation_mismatch")
    }
    return {
      launchProofPath: args.launchProof,
      authProofPath: args.authProof,
      selectionMode: "explicit_pair",
      selectedLoop: bothCurrent ? launchLoop : null,
      legacyPair: bothLegacy,
    }
  }

  const files = listJsonEvidenceFiles({
    root: process.cwd(),
    reportsDirectory: args.reportsDirectory,
  })
  const selected = selectCurrentLaunchAuthEvidence(files)
  if (!selected.coherent) throw new Error(selected.error)
  return {
    launchProofPath: selected.launch.path,
    authProofPath: selected.auth.path,
    selectionMode: "latest_coherent_loop_pair",
    selectedLoop: selected.launch.loop,
    legacyPair: selected.launch.loop === null,
  }
}

function readJson(path, label) {
  const raw = readFileSync(resolve(process.cwd(), path), "utf8")
  const forbidden = [
    "postgresql://",
    "postgres://",
    "SUPABASE_SERVICE_ROLE_KEY",
    "VERCEL_TOKEN",
    "authorization: bearer",
    "cookie:",
  ]
  for (const marker of forbidden) {
    if (raw.toLowerCase().includes(marker.toLowerCase())) throw new Error(`${label}_contains_forbidden_secret_marker`)
  }
  return JSON.parse(raw)
}

function inspectProjectLink(path) {
  const absolute = resolve(process.cwd(), path)
  if (!existsSync(absolute)) {
    return { filePresent: false, parseable: false, projectIdPresent: false, orgIdPresent: false }
  }

  try {
    const packet = JSON.parse(readFileSync(absolute, "utf8"))
    return {
      filePresent: true,
      parseable: true,
      projectIdPresent: typeof packet.projectId === "string" && packet.projectId.length > 0,
      orgIdPresent: typeof packet.orgId === "string" && packet.orgId.length > 0,
    }
  } catch {
    return { filePresent: true, parseable: false, projectIdPresent: false, orgIdPresent: false }
  }
}

async function safeResolve(method, hostname) {
  try {
    const records = await dns[method](hostname)
    return { count: records.length, errorCategory: null }
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : "DNS_LOOKUP_FAILED"
    return { count: 0, errorCategory: code }
  }
}

function providerSignals(packet) {
  const provider = packet?.providerReadOnly ?? {}
  const classification = packet?.classification ?? {}
  const current = packet?.deploymentDomainReadiness ?? {}
  return {
    evidencePresent:
      packet?.target?.hostname === ALLOWED_HOSTNAME || current.hostname === ALLOWED_HOSTNAME,
    connectorConnected:
      provider.connectorConnected === true || current.vercelConnectorConnected === true,
    projectFound:
      provider.personalOsProjectFound === true || current.personalOsProjectFound === true,
    domainAssigned: provider.targetDomainFound === true || current.targetDomainFound === true,
    deploymentExists:
      provider.deploymentExists === true ||
      provider.targetUrlFetchSucceeded === true ||
      current.browserResult === "HTTPS_200_TLS_VALID",
    deployedCommitKnown:
      classification.deployedCommitKnown === true || current.deployedCommitKnown === true,
  }
}

function runProviderSignalSelfTests() {
  const legacy = providerSignals({
    target: { hostname: ALLOWED_HOSTNAME },
    providerReadOnly: {
      connectorConnected: true,
      personalOsProjectFound: true,
      targetDomainFound: true,
      deploymentExists: true,
    },
    classification: { deployedCommitKnown: true },
  })
  const current = providerSignals({
    deploymentDomainReadiness: {
      hostname: ALLOWED_HOSTNAME,
      vercelConnectorConnected: true,
      personalOsProjectFound: true,
      targetDomainFound: true,
      browserResult: "HTTPS_200_TLS_VALID",
      deployedCommitKnown: false,
    },
  })
  const cases = [
    {
      name: "legacy_provider_packet",
      passed: Object.values(legacy).every((value) => value === true),
    },
    {
      name: "current_gate_state_cursor",
      passed:
        current.evidencePresent &&
        current.connectorConnected &&
        current.projectFound &&
        current.domainAssigned &&
        current.deploymentExists &&
        !current.deployedCommitKnown,
    },
  ]
  if (!cases.every((item) => item.passed)) throw new Error("provider_signal_self_test_failed")
  return { passed: cases.length, total: cases.length, cases }
}

function launchSignals(packet) {
  return {
    environmentProofReady: packet?.proofSummary?.canClaimL1 === true,
    launchPrerequisitesReady:
      packet?.proofSummary?.overallStatus === "ready" &&
      Array.isArray(packet?.proofSummary?.blockedLabels) &&
      packet.proofSummary.blockedLabels.length === 0,
  }
}

function authSignals(packet) {
  return {
    auth005Runnable: packet?.proofSummary?.canRunAuth005 === true,
    authenticated: packet?.authStatusEvidence?.authenticated === true,
    authStatusParseable: packet?.authStatusEvidence?.parseable === true,
  }
}

function classify(signals) {
  const checks = {
    provider_evidence_missing: signals.providerEvidencePresent && signals.connectorConnected,
    project_missing: signals.projectFound,
    project_unlinked: signals.projectLinked,
    domain_unassigned: signals.domainAssigned,
    dns_unresolved: signals.dnsResolves,
    deployment_missing: signals.deploymentExists,
    deployed_commit_unknown: signals.deployedCommitKnown,
    environment_proof_missing: signals.environmentProofReady && signals.launchPrerequisitesReady,
    auth_status_unreachable: signals.auth005Runnable && signals.authenticated && signals.authStatusParseable,
  }
  const blockerIds = BLOCKER_ORDER.filter((id) => !checks[id])
  const primaryBlocker = blockerIds[0] ?? null
  const projectDomainDnsReady =
    checks.provider_evidence_missing &&
    checks.project_missing &&
    checks.project_unlinked &&
    checks.domain_unassigned &&
    checks.dns_unresolved

  return {
    checks,
    blockerIds,
    primaryBlocker,
    status: primaryBlocker ?? "ready",
    projectDomainDnsReady,
    deploy002SelectionState:
      projectDomainDnsReady && !checks.deployment_missing
        ? "ready_for_separately_approved_DEPLOY_002"
        : projectDomainDnsReady
          ? "deployment_exists_continue_same_target_proof"
          : "blocked_before_DEPLOY_002",
    ready: blockerIds.length === 0,
  }
}

function runSelfTests() {
  const all = {
    providerEvidencePresent: true,
    connectorConnected: true,
    projectFound: true,
    projectLinked: true,
    domainAssigned: true,
    dnsResolves: true,
    deploymentExists: true,
    deployedCommitKnown: true,
    environmentProofReady: true,
    launchPrerequisitesReady: true,
    auth005Runnable: true,
    authenticated: true,
    authStatusParseable: true,
  }
  const cases = [
    ["provider_evidence_missing", { providerEvidencePresent: false }],
    ["project_missing", { projectFound: false }],
    ["project_unlinked", { projectLinked: false }],
    ["domain_unassigned", { domainAssigned: false }],
    ["dns_unresolved", { dnsResolves: false }],
    ["deployment_missing", { deploymentExists: false }],
    ["deployed_commit_unknown", { deployedCommitKnown: false }],
    ["environment_proof_missing", { environmentProofReady: false }],
    ["auth_status_unreachable", { authenticated: false }],
    ["ready", {}],
  ]
  const results = cases.map(([expected, override]) => ({
    expected,
    actual: classify({ ...all, ...override }).status,
    passed: classify({ ...all, ...override }).status === expected,
  }))
  if (!results.every((item) => item.passed)) throw new Error("classification_self_test_failed")
  return { passed: results.length, total: results.length, cases: results }
}

function nextAction(primaryBlocker) {
  const actions = {
    provider_evidence_missing: "Provide a sanitized read-only Vercel project/domain packet for the connected owner account.",
    project_missing: "Approve creation or identification of a dedicated Personal OS Vercel project; do not repurpose an unrelated project.",
    project_unlinked: "After project approval, link the release worktree to the exact Personal OS project and verify only boolean link evidence.",
    domain_unassigned: "After project link proof, approve assignment of www.person.yzedtech.com to that project.",
    dns_unresolved: "Inspect the provider-required records, then approve the exact DNS change with rollback values.",
    deployment_missing: "Record separate private-deployment approval before running DEPLOY-002.",
    deployed_commit_unknown: "Collect the deployed commit marker and compare it to the tested release commit.",
    environment_proof_missing: "Configure launch env only in the approved target, then rerun no-secret launch proof.",
    auth_status_unreachable: "Use the reachable deployed login and provide sanitized signed-in /auth/status?proof=1 evidence.",
    ready: "Run the Gate checker with same-target commit, environment and signed-in owner evidence.",
  }
  return actions[primaryBlocker ?? "ready"]
}

function writeOut(path, payload) {
  const outPath = resolve(process.cwd(), path)
  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`)
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    printHelp()
    return
  }

  const providerPacket = readJson(args.providerPacket, "provider_packet")
  const selectedEvidence = resolveLaunchAuthEvidence(args)
  const launchProof = readJson(selectedEvidence.launchProofPath, "launch_proof")
  const authProof = readJson(selectedEvidence.authProofPath, "auth_proof")
  const link = inspectProjectLink(args.projectLink)
  const [aRecords, cnameRecords] = await Promise.all([
    safeResolve("resolve4", args.hostname),
    safeResolve("resolveCname", args.hostname),
  ])
  const provider = providerSignals(providerPacket)
  const launch = launchSignals(launchProof)
  const auth = authSignals(authProof)
  const signals = {
    providerEvidencePresent: provider.evidencePresent,
    connectorConnected: provider.connectorConnected,
    projectFound: provider.projectFound,
    projectLinked:
      link.filePresent && link.parseable && link.projectIdPresent && link.orgIdPresent,
    domainAssigned: provider.domainAssigned,
    dnsResolves: aRecords.count > 0 || cnameRecords.count > 0,
    deploymentExists: provider.deploymentExists,
    deployedCommitKnown: provider.deployedCommitKnown,
    environmentProofReady: launch.environmentProofReady,
    launchPrerequisitesReady: launch.launchPrerequisitesReady,
    auth005Runnable: auth.auth005Runnable,
    authenticated: auth.authenticated,
    authStatusParseable: auth.authStatusParseable,
  }
  const classification = classify(signals)
  const selfTests = runSelfTests()
  const providerSignalSelfTests = runProviderSignalSelfTests()
  const payload = {
    schemaVersion: 1,
    taskId: TASK_ID,
    generatedAt: new Date().toISOString(),
    status: classification.status,
    target: { hostname: ALLOWED_HOSTNAME, ownerSpecified: true, exactAllowlistEnforced: true },
    evidence: {
      providerPacketPath: args.providerPacket,
      launchProofPath: selectedEvidence.launchProofPath,
      authProofPath: selectedEvidence.authProofPath,
      selectionMode: selectedEvidence.selectionMode,
      selectedLoop: selectedEvidence.selectedLoop,
      legacyPair: selectedEvidence.legacyPair,
      reportsDirectory: args.reportsDirectory,
      projectLinkPath: args.projectLink,
      providerIdsStored: false,
      rawProviderPayloadStored: false,
    },
    signals,
    dns: {
      queried: true,
      aRecordCount: aRecords.count,
      cnameRecordCount: cnameRecords.count,
      aErrorCategory: aRecords.errorCategory,
      cnameErrorCategory: cnameRecords.errorCategory,
      rawRecordValuesStored: false,
    },
    localLink: link,
    classification: {
      ...classification,
      nextAction: nextAction(classification.primaryBlocker),
      deploy002Claimed: false,
      gateA8Claimed: false,
      formalLaunchUpgradeClaimed: false,
    },
    approvalRequests: [
      {
        token: "APPROVE_DEPLOY_004_PERSONAL_OS_PROJECT_DOMAIN_DNS_SETUP",
        scope: "Create or identify the dedicated Personal OS Vercel project, link the release target, assign the exact hostname, and apply only provider-required DNS records.",
        stopCondition: "Stop before env secrets, database/provider activation, production deployment, public access expansion, or forced domain reassignment.",
        rollback: "Remove the project-domain assignment and restore the exact prior DNS records captured immediately before mutation.",
      },
      {
        token: "APPROVE_DEPLOY_002_PERSONAL_OS_PRIVATE_DEPLOYMENT_ENV_PROOF",
        scope: "Configure the separately reviewed launch env in the exact linked project and create a private deployment for same-commit Auth/route proof.",
        stopCondition: "Stop if project/domain/DNS proof is incomplete, env ownership is ambiguous, DB migration is required, or access would become public.",
        rollback: "Roll back to the prior Vercel deployment and remove only the newly added target-scoped env values after recording no-secret evidence.",
      },
    ],
    selfTests,
    providerSignalSelfTests,
    safety: {
      readOnlyDnsLookup: true,
      projectCreatedOrLinked: false,
      domainAssignedOrReassigned: false,
      dnsChanged: false,
      environmentReadOrWritten: false,
      deploymentStarted: false,
      authProviderChanged: false,
      databaseConnectedOrWritten: false,
      providerApiMutation: false,
      productUiChanged: false,
      publicOutputChanged: false,
      printsSecrets: false,
      externalRegisterable: false,
    },
  }

  writeOut(args.out, payload)
  if (args.json) console.log(JSON.stringify(payload, null, 2))
  else console.log(`${TASK_ID}: ${payload.status} (${selfTests.passed}/${selfTests.total} self-tests)`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
