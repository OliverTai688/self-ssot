#!/usr/bin/env node

import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"

const DEFAULT_DOCKER_PROOF =
  "docs/2_agent-input/generated/agent-loop/research-owner-read-proof/latest-research-owner-read-docker-proof.json"
const DEFAULT_CHILD_PROOF =
  "docs/2_agent-input/generated/agent-loop/research-owner-read-proof/latest-research-owner-read-disposable-proof.json"
const DEFAULT_OUT =
  "docs/2_agent-input/generated/agent-loop/research-owner-read-proof/latest-research-owner-read-disposable-check.json"
const REPOSITORY_PATH = "src/lib/services/research-owner-read-issues.repository.ts"
const CHILD_PATH = "scripts/research-owner-read-issues-disposable-proof.ts"
const DOCKER_PATH = "scripts/research-owner-read-issues-docker-disposable.mjs"

function parseArgs(argv) {
  const args = {
    dockerProof: DEFAULT_DOCKER_PROOF,
    childProof: DEFAULT_CHILD_PROOF,
    out: DEFAULT_OUT,
    json: false,
  }
  const filtered = argv.filter((arg) => arg !== "--")

  for (let index = 0; index < filtered.length; index += 1) {
    const arg = filtered[index]
    if (arg === "--docker-proof") {
      args.dockerProof = requiredValue(filtered, index, "--docker-proof")
      index += 1
    } else if (arg === "--child-proof") {
      args.childProof = requiredValue(filtered, index, "--child-proof")
      index += 1
    } else if (arg === "--out") {
      args.out = requiredValue(filtered, index, "--out")
      index += 1
    } else if (arg === "--json") args.json = true
    else throw new Error(`Unknown argument: ${arg}`)
  }

  return args
}

function requiredValue(args, index, flag) {
  const value = args[index + 1]
  if (!value || value.startsWith("--")) throw new Error(`${flag} requires a value`)
  return value
}

function readText(path) {
  return readFileSync(resolve(process.cwd(), path), "utf8")
}

function readJson(path) {
  return JSON.parse(readText(path))
}

function assertCheck(condition, message) {
  if (!condition) throw new Error(message)
}

function hasAll(source, markers) {
  return markers.every((marker) => source.includes(marker))
}

function validateRepositorySource(source) {
  assertCheck(source.startsWith('import "server-only"'), "Repository must remain server-only.")
  assertCheck(
    hasAll(source, [
      "RESEARCH_OWNER_READ_ISSUES_SELECT",
      "id: true",
      "description: true",
      "_count:",
      "sources: true",
      "concepts: true",
      "writingProjects: true",
      'RESEARCH_OWNER_READ_ISSUES_DEFAULT_LIMIT = 50',
      '{ updatedAt: "desc" }',
      '{ id: "asc" }',
      "createPrismaResearchOwnerReadIssuesRepository",
      "prisma.researchThread.findMany",
      "where: { ownerId: identity.profileId }",
      "select: RESEARCH_OWNER_READ_ISSUES_SELECT",
      "take: normalizeLimit(limit)",
      "mapAuthorizedResearchIssueRowsToDtos(rows)",
      "prisma.researchThread.findFirst",
      "id: threadId",
      "ownerId: identity.profileId",
      "mapAuthorizedResearchIssueRowToDto(row)",
    ]),
    "Repository owner scope, selected fields, stable window, mapper, or direct-id denial markers are incomplete.",
  )
  assertCheck(!source.includes("include:"), "Repository must not include raw relations.")
  assertCheck(!source.includes('from "@/lib/db"'), "Repository must receive an injected Prisma client.")
  return true
}

function validateChildSource(source) {
  assertCheck(
    hasAll(source, [
      "RESEARCH_PROOF_DATABASE_URL",
      "I_UNDERSTAND_THIS_WRITES_DISPOSABLE_RESEARCH_TEST_DATA",
      'databaseUrlFallbackAllowed: false',
      'remoteTargetAllowed: false',
      "createPrismaResearchOwnerReadIssuesRepository",
      "reconnectedBeforeRead: true",
      "crossOwnerDirectIdDenied: true",
      "relationCountsPassed: true",
      "stableSortPassed: true",
      "dtoShapePassed: true",
      "rawRowsReturnedToProofPacket: false",
      "profile.deleteMany",
      "Object.values(remaining).every((count) => count === 0)",
      "configuredProductRepositoryEnabled: false",
      "gateA4Claimed: false",
    ]),
    "Child proof safety, repository, negative authorization, DTO, or cleanup markers are incomplete.",
  )
  assertCheck(!source.includes("process.env.DATABASE_URL"), "Child proof must not fall back to DATABASE_URL.")
  assertCheck(!source.includes("PERSONAL_OS_RESEARCH_PROOF_ALLOW_REMOTE"), "Remote override must not exist.")
  return true
}

function validateDockerSource(source) {
  assertCheck(
    hasAll(source, [
      "External or existing target URLs are refused.",
      "A container with the exact proof name already exists.",
      "VALUABLE_NAME_RE.test(args.databaseName)",
      'run("docker", ["rm", "-fv", containerName])',
      "removeContainerAndVolumes",
      "process.once(\"SIGINT\"",
      "process.once(\"SIGTERM\"",
      'delete env[key]',
      'env.RESEARCH_PROOF_DATABASE_URL = buildTargetUrl(args)',
      'env.PERSONAL_OS_RESEARCH_PROOF_ALLOW_WRITES = "1"',
      "containerAbsentAfterRun",
      "hostPortReleased",
      "childPacketPassed",
      "semanticsPassed: childPacketSemanticsPassed",
      "outputCapturedButNotEmbedded: true",
      "configuredProductRepositoryEnabled: false",
    ]),
    "Docker proof refusal, child-env, cleanup, signal, or no-embedded-output markers are incomplete.",
  )
  assertCheck(!source.includes("--keep-container"), "Docker proof must not allow keeping a created container.")
  return true
}

function validateDockerProof(proof) {
  assertCheck(proof.taskId === "RESEARCH-BFF-018-RESEARCH-OWNER-READ-ISSUES-DISPOSABLE-ADAPTER-PROOF", "Docker task id mismatch.")
  assertCheck(proof.mode === "run" && proof.status === "passed", "Docker run did not pass.")
  assertCheck(proof.canRunDockerProof === true, "Docker proof completion is false.")
  assertCheck(proof.target?.inputKind === "self_created_local_docker", "Target was not self-created.")
  assertCheck(proof.target?.hostClass === "local", "Target was not local.")
  assertCheck(proof.target?.databaseNameHasProofMarker === true, "Target lacks proof marker.")
  assertCheck(proof.target?.externalTargetProvided === false, "External target was provided.")
  assertCheck(proof.dockerLifecycle?.existedBeforeRun === false, "Pre-existing container was reused.")
  assertCheck(proof.dockerLifecycle?.postgresReady === true, "PostgreSQL did not become ready.")
  assertCheck(proof.dockerLifecycle?.cleanup?.removed === true, "Container was not removed.")
  assertCheck(proof.dockerLifecycle?.cleanup?.anonymousVolumesRemoved === true, "Anonymous volumes were not removed.")
  assertCheck(proof.dockerLifecycle?.containerAbsentAfterRun === true, "Container remains after run.")
  assertCheck(proof.dockerLifecycle?.hostPortReleased === true, "Proof port remains occupied.")
  assertCheck(proof.childProof?.started === true && proof.childProof?.exitCode === 0, "Child proof did not pass.")
  assertCheck(proof.childProof?.semanticsPassed === true, "Outer runner did not validate child semantics.")
  assertCheck(proof.childProof?.outputCapturedButNotEmbedded === true, "Child output boundary is missing.")
  assertCheck(proof.safety?.printsSecrets === false, "Docker packet may print secrets.")
  return true
}

function validateNoSecretPacket(raw, label) {
  const forbidden = [
    "postgresql://",
    "postgres://",
    "@example.invalid",
    "PRIVATE-SOURCE-CANARY",
    "ownerProfileId",
    "otherProfileId",
    "countedThreadId",
    "databasePassword",
  ]
  for (const marker of forbidden) {
    assertCheck(!raw.includes(marker), `${label} contains forbidden marker: ${marker}`)
  }
  assertCheck(
    !/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i.test(raw),
    `${label} contains a raw UUID.`,
  )
  return true
}

function validateChildProof(proof) {
  assertCheck(proof.taskId === "RESEARCH-BFF-018-RESEARCH-OWNER-READ-ISSUES-DISPOSABLE-ADAPTER-PROOF", "Child task id mismatch.")
  assertCheck(proof.mode === "run" && proof.status === "passed", "Child proof did not pass.")
  assertCheck(proof.setup?.status === "passed", "Existing migrations were not applied in the disposable target.")
  assertCheck(proof.fixture?.profileCount === 2, "Two-profile fixture is missing.")
  assertCheck(proof.fixture?.researchThreadCount === 4, "Research fixture count mismatch.")
  assertCheck(proof.verification?.reconnectedBeforeRead === true, "Reconnect proof is missing.")
  assertCheck(proof.verification?.ownerScopedListCount === 3, "Owner scoped count mismatch.")
  assertCheck(proof.verification?.boundedListCount === 2, "Bounded list count mismatch.")
  assertCheck(proof.verification?.otherProfileOwnListCount === 1, "Other-profile own list proof mismatch.")
  assertCheck(proof.verification?.crossOwnerDirectIdDenied === true, "Cross-owner direct-id denial failed.")
  assertCheck(proof.verification?.ownerDirectReadPassed === true, "Owner direct read failed.")
  assertCheck(proof.verification?.relationCountsPassed === true, "Relation count proof failed.")
  assertCheck(proof.verification?.stableSortPassed === true, "Stable sort proof failed.")
  assertCheck(proof.verification?.dtoShapePassed === true, "DTO shape proof failed.")
  assertCheck(proof.verification?.rawRowsReturnedToProofPacket === false, "Raw rows reached the packet.")
  assertCheck(proof.cleanup?.status === "passed", "Child cleanup failed.")
  assertCheck(
    proof.cleanup?.remaining && Object.values(proof.cleanup.remaining).every((count) => count === 0),
    "Proof rows remain after cleanup.",
  )
  assertCheck(proof.safety?.configuredProductRepositoryEnabled === false, "Configured product repository was enabled.")
  assertCheck(proof.safety?.configuredDatabaseUsed === false, "Configured database was used.")
  assertCheck(proof.safety?.gateA4Claimed === false, "Disposable proof claimed Gate A4.")
  assertCheck(proof.secretPolicy?.printsSecrets === false, "Child packet may print secrets.")
  return true
}

function expectFailure(fn) {
  try {
    fn()
    return false
  } catch {
    return true
  }
}

function runSelfTests(repositorySource, dockerSource, dockerProof, childProof) {
  const tests = [
    expectFailure(() => validateRepositorySource(repositorySource.replace("where: { ownerId: identity.profileId }", "where: {}"))),
    expectFailure(() => validateRepositorySource(repositorySource.replace("select: RESEARCH_OWNER_READ_ISSUES_SELECT", "include: { owner: true }"))),
    expectFailure(() => validateRepositorySource(repositorySource.replace("ownerId: identity.profileId", "ownerId: threadId"))),
    expectFailure(() => validateDockerSource(dockerSource.replace('run("docker", ["rm", "-fv", containerName])', 'run("docker", ["stop", containerName])'))),
    expectFailure(() => validateDockerProof({ ...dockerProof, status: "failed" })),
    expectFailure(() =>
      validateChildProof({
        ...childProof,
        cleanup: { ...childProof.cleanup, remaining: { ...childProof.cleanup.remaining, threads: 1 } },
      }),
    ),
  ]
  assertCheck(tests.every(Boolean), "One or more fail-closed self-tests did not fail as expected.")
  return { passed: tests.length, total: tests.length }
}

function writeOut(path, payload) {
  const outPath = resolve(process.cwd(), path)
  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`)
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  const repositorySource = readText(REPOSITORY_PATH)
  const childSource = readText(CHILD_PATH)
  const dockerSource = readText(DOCKER_PATH)
  const dockerProofRaw = readText(args.dockerProof)
  const childProofRaw = readText(args.childProof)
  const dockerProof = JSON.parse(dockerProofRaw)
  const childProof = JSON.parse(childProofRaw)

  validateRepositorySource(repositorySource)
  validateChildSource(childSource)
  validateDockerSource(dockerSource)
  validateDockerProof(dockerProof)
  validateChildProof(childProof)
  validateNoSecretPacket(dockerProofRaw, "Docker proof packet")
  validateNoSecretPacket(childProofRaw, "Child proof packet")
  const selfTests = runSelfTests(repositorySource, dockerSource, dockerProof, childProof)

  const payload = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    taskId: "RESEARCH-BFF-018-RESEARCH-OWNER-READ-ISSUES-DISPOSABLE-ADAPTER-PROOF",
    status: "passed",
    source: {
      repositoryServerOnly: true,
      injectedPrismaClient: true,
      ownerScopeBeforeMapper: true,
      selectedFieldsAndCounts: true,
      stableBoundedWindow: true,
      directIdOwnerScope: true,
      configuredProductRepositoryEnabled: false,
    },
    proof: {
      dockerProofPath: args.dockerProof,
      childProofPath: args.childProof,
      selfCreatedLocalTarget: true,
      twoProfileNegativeProof: true,
      reconnectProof: true,
      mapperDtoProof: true,
      zeroRowCleanup: true,
      containerAndVolumeRemoved: true,
      hostPortReleased: true,
      disposableOnlyNoGateA4Claim: true,
    },
    selfTests,
    safety: {
      printsSecrets: false,
      configuredDatabaseUsed: false,
      schemaOrMigrationSourceChanged: false,
      productUiChanged: false,
      publicOutputChanged: false,
      externalAgentDatabaseAccessAllowed: false,
      externalRegisterable: false,
      gateAchievementChanged: false,
    },
  }

  writeOut(args.out, payload)
  if (args.json) console.log(JSON.stringify(payload, null, 2))
  else console.log(`RESEARCH-BFF-018: PASS (${selfTests.passed}/${selfTests.total} fail-closed self-tests)`)
}

try {
  main()
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
