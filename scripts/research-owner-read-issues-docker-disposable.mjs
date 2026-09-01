#!/usr/bin/env node

import { spawnSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import net from "node:net"
import { dirname, resolve } from "node:path"

const DEFAULT_OUT =
  "docs/2_agent-input/generated/agent-loop/research-owner-read-proof/latest-research-owner-read-docker-proof.json"
const DEFAULT_PROOF_OUT =
  "docs/2_agent-input/generated/agent-loop/research-owner-read-proof/latest-research-owner-read-disposable-proof.json"
const DEFAULT_IMAGE = "postgres:16-alpine"
const DEFAULT_CONTAINER_NAME = "personal-os-research-proof-postgres"
const DEFAULT_DATABASE_NAME = "personal_os_research_proof"
const DEFAULT_PORT = "15433"
const DEFAULT_USER = "postgres"
const DEFAULT_PASSWORD = "personal_os_research_proof_password"
const CONFIRMATION_TEXT = "I_UNDERSTAND_THIS_WRITES_DISPOSABLE_RESEARCH_TEST_DATA"
const PROOF_MARKER_RE = /personal[_-]?os[_-]?research[_-]?proof|research[_-]?proof|disposable|scratch|tmp/i
const VALUABLE_NAME_RE = /prod|production|primary|main|launch|supabase|live|real/i

let activeContainerName = null

function parseArgs(argv) {
  const args = {
    run: false,
    json: false,
    out: DEFAULT_OUT,
    proofOut: DEFAULT_PROOF_OUT,
    containerName: DEFAULT_CONTAINER_NAME,
    databaseName: DEFAULT_DATABASE_NAME,
    port: DEFAULT_PORT,
    targetUrl: null,
    help: false,
  }
  const filtered = argv.filter((arg) => arg !== "--")

  for (let index = 0; index < filtered.length; index += 1) {
    const arg = filtered[index]
    if (arg === "--run") args.run = true
    else if (arg === "--json") args.json = true
    else if (arg === "--out") {
      args.out = requiredValue(filtered, index, "--out")
      index += 1
    } else if (arg === "--proof-out") {
      args.proofOut = requiredValue(filtered, index, "--proof-out")
      index += 1
    } else if (arg === "--container-name") {
      args.containerName = requiredValue(filtered, index, "--container-name")
      index += 1
    } else if (arg === "--database-name") {
      args.databaseName = requiredValue(filtered, index, "--database-name")
      index += 1
    } else if (arg === "--port") {
      args.port = requiredValue(filtered, index, "--port")
      index += 1
    } else if (arg === "--target-url") {
      args.targetUrl = requiredValue(filtered, index, "--target-url")
      index += 1
    } else if (arg === "--help" || arg === "-h") args.help = true
    else throw new Error("unknown_argument")
  }

  return args
}

function requiredValue(args, index, flag) {
  const value = args[index + 1]
  if (!value || value.startsWith("--")) throw new Error(`${flag}_value_required`)
  return value
}

function printHelp() {
  console.log("Create one local disposable PostgreSQL target and run the Research owner-read adapter proof")
  console.log("")
  console.log("Dry-run: pnpm research:read-issues-disposable:docker -- --json")
  console.log("Run: pnpm research:read-issues-disposable:docker -- --run --json")
  console.log("")
  console.log("External target URLs and pre-existing containers are always refused.")
}

function run(command, args, options = {}) {
  return spawnSync(command, args, {
    cwd: process.cwd(),
    encoding: "utf8",
    ...options,
  })
}

function probeDocker() {
  const version = run("docker", ["--version"])
  if (version.error || version.status !== 0) {
    return { cliAvailable: false, daemonAvailable: false, errorCategory: "docker_cli_unavailable" }
  }
  const info = run("docker", ["info", "--format", "{{.ServerVersion}}"])
  return {
    cliAvailable: true,
    daemonAvailable: info.status === 0,
    errorCategory: info.status === 0 ? null : "docker_daemon_unavailable",
  }
}

function containerExists(containerName) {
  const result = run("docker", [
    "ps",
    "-a",
    "--filter",
    `name=^/${containerName}$`,
    "--format",
    "{{.Names}}",
  ])
  return result.status === 0 && result.stdout.trim().split("\n").includes(containerName)
}

function isPortAvailable(port) {
  return new Promise((resolvePort) => {
    const server = net.createServer()
    server.unref()
    server.once("error", () => resolvePort(false))
    server.listen({ host: "127.0.0.1", port: Number(port), exclusive: true }, () => {
      server.close(() => resolvePort(true))
    })
  })
}

function buildSafety(args, docker, existedBeforeRun, portAvailable) {
  const missing = []
  const databaseNameValid = /^[a-z][a-z0-9_]{0,62}$/.test(args.databaseName)
  const databaseNameHasProofMarker = PROOF_MARKER_RE.test(args.databaseName)
  const databaseNameLooksValuable = VALUABLE_NAME_RE.test(args.databaseName)
  const containerNameValid = /^[a-z0-9][a-z0-9_.-]{0,127}$/.test(args.containerName)
  const containerNameHasProofMarker = PROOF_MARKER_RE.test(args.containerName)
  const portValid = /^[1-9][0-9]{1,4}$/.test(args.port) && Number(args.port) <= 65535

  if (args.targetUrl) missing.push("External or existing target URLs are refused.")
  if (!databaseNameValid) missing.push("Database name is invalid.")
  if (!databaseNameHasProofMarker) missing.push("Database name lacks a Research proof marker.")
  if (databaseNameLooksValuable) missing.push("Database name looks valuable.")
  if (!containerNameValid) missing.push("Container name is invalid.")
  if (!containerNameHasProofMarker) missing.push("Container name lacks a Research proof marker.")
  if (!portValid) missing.push("Host port is invalid.")
  if (existedBeforeRun) missing.push("A container with the exact proof name already exists.")
  if (!portAvailable) missing.push("The requested local proof port is unavailable.")
  if (!docker.cliAvailable) missing.push("Docker CLI is unavailable.")
  if (!docker.daemonAvailable) missing.push("Docker daemon is unavailable.")

  return {
    targetSafe: missing.length === 0,
    missing,
    databaseNameValid,
    databaseNameHasProofMarker,
    databaseNameLooksValuable,
    containerNameValid,
    containerNameHasProofMarker,
    portValid,
    portAvailable,
    preExistingContainerRefused: existedBeforeRun,
    externalTargetRefused: Boolean(args.targetUrl),
  }
}

function publicSafety(safety) {
  return {
    ...safety,
    createsOnlyOneLocalDockerTarget: true,
    refusesExternalTargetUrls: true,
    refusesPreExistingContainers: true,
    removesContainerAndAnonymousVolumes: true,
    childDatabaseFallbacksRemoved: true,
    confirmationInjectedOnlyIntoChild: true,
    printsSecrets: false,
    excludedValues: [
      "database URLs",
      "database hosts",
      "database passwords",
      "Docker socket paths",
      "Profile ids or emails",
      "Research ids, titles, descriptions, or source bodies",
      "raw child stdout or stderr",
      "cookies",
      "tokens",
      "provider secrets",
    ],
  }
}

function publicDocker(docker) {
  return {
    cliAvailable: docker.cliAvailable,
    daemonAvailable: docker.daemonAvailable,
    errorCategory: docker.errorCategory,
    imageSource: "pinned_default_postgres_16_alpine",
  }
}

function buildReadinessPayload(args, docker, safety) {
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    taskId: "RESEARCH-BFF-018-RESEARCH-OWNER-READ-ISSUES-DISPOSABLE-ADAPTER-PROOF",
    mode: args.run ? "blocked_run_preflight" : "dry_run",
    status: safety.targetSafe ? "ready_for_docker_disposable_run" : "blocked",
    canRunDockerProof: safety.targetSafe,
    docker: publicDocker(docker),
    target: {
      inputKind: args.targetUrl ? "refused_target_url" : "self_created_local_docker",
      hostClass: "local",
      databaseNameHasProofMarker: safety.databaseNameHasProofMarker,
      databaseNameLooksValuable: safety.databaseNameLooksValuable,
      externalTargetProvided: Boolean(args.targetUrl),
      urlRedacted: true,
      requestedPort: args.port,
    },
    plannedChild: {
      command: "pnpm research:read-issues-disposable-proof -- --run --setup",
      proofOut: args.proofOut,
      writesOnlyInsideChild: true,
      configuredProductRepositoryEnabled: false,
    },
    safety: publicSafety(safety),
  }
}

function startContainer(args) {
  return run("docker", [
    "run",
    "--name",
    args.containerName,
    "--label",
    "personal-os.proof=research-owner-read",
    "-e",
    `POSTGRES_USER=${DEFAULT_USER}`,
    "-e",
    `POSTGRES_PASSWORD=${DEFAULT_PASSWORD}`,
    "-e",
    `POSTGRES_DB=${args.databaseName}`,
    "-p",
    `127.0.0.1:${args.port}:5432`,
    "-d",
    DEFAULT_IMAGE,
  ])
}

function wait(milliseconds) {
  return new Promise((resolveWait) => setTimeout(resolveWait, milliseconds))
}

async function waitForPostgres(args) {
  for (let attempt = 1; attempt <= 30; attempt += 1) {
    const result = run("docker", [
      "exec",
      args.containerName,
      "pg_isready",
      "-U",
      DEFAULT_USER,
      "-d",
      args.databaseName,
    ])
    if (result.status === 0) return { ready: true, attempts: attempt }
    await wait(1000)
  }
  return { ready: false, attempts: 30 }
}

function removeContainerAndVolumes(containerName) {
  const result = run("docker", ["rm", "-fv", containerName])
  return {
    attempted: true,
    removed: result.status === 0,
    anonymousVolumesRemoved: result.status === 0,
    exitCode: result.status,
  }
}

function buildTargetUrl(args) {
  const url = new URL("postgresql://127.0.0.1")
  url.username = DEFAULT_USER
  url.password = DEFAULT_PASSWORD
  url.port = args.port
  url.pathname = `/${args.databaseName}`
  return url.toString()
}

function childEnvironment(args) {
  const env = { ...process.env }
  for (const key of [
    "DATABASE_URL",
    "DIRECT_DATABASE_URL",
    "WORK_PROOF_DATABASE_URL",
    "WORK_PROOF_LOCAL_TARGET_URL",
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "PERSONAL_OS_RESEARCH_READ_PROOF_TARGET",
  ]) {
    delete env[key]
  }
  env.RESEARCH_PROOF_DATABASE_URL = buildTargetUrl(args)
  env.PERSONAL_OS_RESEARCH_PROOF_ALLOW_WRITES = "1"
  env.PERSONAL_OS_RESEARCH_PROOF_CONFIRM = CONFIRMATION_TEXT
  return env
}

function runChild(args) {
  return run(
    "pnpm",
    [
      "research:read-issues-disposable-proof",
      "--",
      "--run",
      "--setup",
      "--out",
      args.proofOut,
    ],
    { env: childEnvironment(args) },
  )
}

function childPacketPassed(path) {
  try {
    const packet = JSON.parse(readFileSync(resolve(process.cwd(), path), "utf8"))
    return Boolean(
      packet?.taskId ===
        "RESEARCH-BFF-018-RESEARCH-OWNER-READ-ISSUES-DISPOSABLE-ADAPTER-PROOF" &&
        packet?.mode === "run" &&
        packet?.status === "passed" &&
        packet?.setup?.status === "passed" &&
        packet?.verification?.reconnectedBeforeRead === true &&
        packet?.verification?.crossOwnerDirectIdDenied === true &&
        packet?.verification?.relationCountsPassed === true &&
        packet?.verification?.stableSortPassed === true &&
        packet?.verification?.dtoShapePassed === true &&
        packet?.verification?.rawRowsReturnedToProofPacket === false &&
        packet?.cleanup?.status === "passed" &&
        Object.values(packet?.cleanup?.remaining ?? {}).length === 5 &&
        Object.values(packet.cleanup.remaining).every((count) => count === 0) &&
        packet?.safety?.configuredProductRepositoryEnabled === false &&
        packet?.safety?.configuredDatabaseUsed === false &&
        packet?.safety?.gateA4Claimed === false &&
        packet?.secretPolicy?.printsSecrets === false
    )
  } catch {
    return false
  }
}

function safeFailure(category) {
  return {
    category,
    messageRedacted: true,
    printsSecrets: false,
  }
}

async function buildRunPayload(args, docker, safety) {
  if (!safety.targetSafe) {
    process.exitCode = 1
    return buildReadinessPayload(args, docker, safety)
  }

  const start = startContainer(args)
  if (start.error || start.status !== 0) {
    const cleanup = containerExists(args.containerName)
      ? removeContainerAndVolumes(args.containerName)
      : { attempted: false, removed: true, anonymousVolumesRemoved: true, exitCode: null }
    process.exitCode = 1
    return {
      ...buildReadinessPayload(args, docker, safety),
      mode: "run",
      status: "failed",
      canRunDockerProof: false,
      dockerLifecycle: {
        existedBeforeRun: false,
        startAttempted: true,
        startExitCode: start.status,
        postgresReady: false,
        cleanup,
      },
      childProof: { started: false, proofOut: args.proofOut, exitCode: null },
      failure: safeFailure("docker_container_start_failed"),
    }
  }

  activeContainerName = args.containerName
  let ready = { ready: false, attempts: 0 }
  let child = null
  let cleanup

  try {
    ready = await waitForPostgres(args)
    if (ready.ready) child = runChild(args)
  } finally {
    cleanup = removeContainerAndVolumes(args.containerName)
    activeContainerName = null
  }

  const containerAbsentAfterRun = !containerExists(args.containerName)
  const hostPortReleased = await isPortAvailable(args.port)
  const childPacketSemanticsPassed = childPacketPassed(args.proofOut)
  const childPassed = Boolean(
    ready.ready && child && !child.error && child.status === 0 && childPacketSemanticsPassed,
  )
  const cleanupPassed = cleanup.removed && containerAbsentAfterRun && hostPortReleased
  const passed = childPassed && cleanupPassed
  if (!passed) process.exitCode = 1

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    taskId: "RESEARCH-BFF-018-RESEARCH-OWNER-READ-ISSUES-DISPOSABLE-ADAPTER-PROOF",
    mode: "run",
    status: passed ? "passed" : cleanupPassed ? "failed" : "failed_cleanup",
    canRunDockerProof: passed,
    docker: publicDocker(docker),
    target: {
      inputKind: "self_created_local_docker",
      hostClass: "local",
      databaseNameHasProofMarker: safety.databaseNameHasProofMarker,
      databaseNameLooksValuable: safety.databaseNameLooksValuable,
      externalTargetProvided: false,
      urlRedacted: true,
      requestedPort: args.port,
    },
    dockerLifecycle: {
      existedBeforeRun: false,
      startAttempted: true,
      startExitCode: start.status,
      postgresReady: ready.ready,
      readinessAttempts: ready.attempts,
      cleanup,
      containerAbsentAfterRun,
      hostPortReleased,
    },
    childProof: {
      started: Boolean(child),
      command: "pnpm research:read-issues-disposable-proof -- --run --setup",
      proofOut: args.proofOut,
      exitCode: child?.status ?? null,
      semanticsPassed: childPacketSemanticsPassed,
      outputCapturedButNotEmbedded: true,
    },
    safety: publicSafety(safety),
    failure: passed
      ? null
      : safeFailure(!ready.ready ? "docker_postgres_not_ready" : cleanupPassed ? "child_proof_failed" : "docker_cleanup_failed"),
  }
}

function emergencyCleanup(signal) {
  if (activeContainerName) removeContainerAndVolumes(activeContainerName)
  process.exit(signal === "SIGINT" ? 130 : 143)
}

process.once("SIGINT", () => emergencyCleanup("SIGINT"))
process.once("SIGTERM", () => emergencyCleanup("SIGTERM"))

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

  const docker = probeDocker()
  const existedBeforeRun = docker.daemonAvailable ? containerExists(args.containerName) : false
  const portAvailable = await isPortAvailable(args.port)
  const safety = buildSafety(args, docker, existedBeforeRun, portAvailable)
  const payload = args.run
    ? await buildRunPayload(args, docker, safety)
    : buildReadinessPayload(args, docker, safety)

  writeOut(args.out, payload)
  if (args.json) console.log(JSON.stringify(payload, null, 2))
  else console.log(`Research Docker disposable proof: ${payload.status} (${payload.mode})`)
}

main().catch(() => {
  if (activeContainerName) removeContainerAndVolumes(activeContainerName)
  console.error("Research Docker disposable proof failed; inspect the sanitized packet.")
  process.exitCode = 1
})
