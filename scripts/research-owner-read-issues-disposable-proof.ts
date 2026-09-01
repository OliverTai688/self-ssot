#!/usr/bin/env tsx

import crypto from "node:crypto"
import { spawnSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"

import { PrismaClient } from "@prisma/client"
import { PrismaPg } from "@prisma/adapter-pg"
import pg from "pg"

import {
  createPrismaResearchOwnerReadIssuesRepository,
  RESEARCH_OWNER_READ_ISSUES_DEFAULT_LIMIT,
  RESEARCH_OWNER_READ_ISSUES_DISPOSABLE_ADAPTER_TASK_ID,
  RESEARCH_OWNER_READ_ISSUES_ORDER_BY,
  RESEARCH_OWNER_READ_ISSUES_SELECT,
} from "../src/lib/services/research-owner-read-issues.repository"

const { Pool } = pg

const CONFIRMATION_TEXT = "I_UNDERSTAND_THIS_WRITES_DISPOSABLE_RESEARCH_TEST_DATA"
const DEFAULT_OUT =
  "docs/2_agent-input/generated/agent-loop/research-owner-read-proof/latest-research-owner-read-disposable-proof.json"
const PROOF_MARKER_RE = /personal[_-]?os[_-]?research[_-]?proof|research[_-]?proof|disposable|scratch|tmp/i
const EXPECTED_DTO_KEYS = [
  "auditRef",
  "counts",
  "createdAt",
  "description",
  "disciplines",
  "id",
  "keywords",
  "mainResearchQuestion",
  "methodType",
  "regions",
  "status",
  "title",
  "updatedAt",
  "workLinkage",
] as const

type Args = {
  run: boolean
  setup: boolean
  json: boolean
  out: string
  help: boolean
}

type ProofFixture = {
  marker: string
  ownerEmail: string
  otherEmail: string
  ownerProfileId: string
  otherProfileId: string
  countedThreadId: string
}

function parseArgs(argv: string[]): Args {
  const args: Args = {
    run: false,
    setup: false,
    json: false,
    out: DEFAULT_OUT,
    help: false,
  }
  const filtered = argv.filter((arg) => arg !== "--")

  for (let index = 0; index < filtered.length; index += 1) {
    const arg = filtered[index]
    if (arg === "--run") args.run = true
    else if (arg === "--setup") args.setup = true
    else if (arg === "--json") args.json = true
    else if (arg === "--out") {
      const value = filtered[index + 1]
      if (!value || value.startsWith("--")) throw new Error("out_path_required")
      args.out = value
      index += 1
    } else if (arg === "--help" || arg === "-h") args.help = true
    else throw new Error("unknown_argument")
  }

  if (args.setup && !args.run) throw new Error("setup_requires_run")
  return args
}

function printHelp(): void {
  console.log("Run the disposable Research owner-read issues adapter proof")
  console.log("")
  console.log("Dry-run only: pnpm research:read-issues-disposable-proof")
  console.log("Run only through the guarded Docker helper: pnpm research:read-issues-disposable:docker -- --run")
}

function selectedTarget(): { provided: boolean; source: string; value: string | null } {
  const value = process.env.RESEARCH_PROOF_DATABASE_URL ?? null
  return {
    provided: Boolean(value),
    source: "RESEARCH_PROOF_DATABASE_URL",
    value,
  }
}

function classifyTarget(value: string | null) {
  if (!value) {
    return {
      provided: false,
      parseable: false,
      protocolAllowed: false,
      hostClass: "missing",
      databaseNameHasProofMarker: false,
    }
  }

  try {
    const url = new URL(value)
    const localHosts = new Set(["localhost", "127.0.0.1", "::1"])
    return {
      provided: true,
      parseable: true,
      protocolAllowed: url.protocol === "postgres:" || url.protocol === "postgresql:",
      hostClass: localHosts.has(url.hostname.toLowerCase()) ? "local" : "remote",
      databaseNameHasProofMarker: PROOF_MARKER_RE.test(url.pathname.replace(/^\//, "")),
    }
  } catch {
    return {
      provided: true,
      parseable: false,
      protocolAllowed: false,
      hostClass: "unknown",
      databaseNameHasProofMarker: false,
    }
  }
}

function buildSafety(args: Args, targetInfo: ReturnType<typeof classifyTarget>) {
  const writesRequested = args.run
  const allowWrites = process.env.PERSONAL_OS_RESEARCH_PROOF_ALLOW_WRITES === "1"
  const confirmed = process.env.PERSONAL_OS_RESEARCH_PROOF_CONFIRM === CONFIRMATION_TEXT
  const targetSafe =
    targetInfo.provided &&
    targetInfo.parseable &&
    targetInfo.protocolAllowed &&
    targetInfo.hostClass === "local" &&
    targetInfo.databaseNameHasProofMarker
  const reasons: string[] = []

  if (!writesRequested) reasons.push("No --run flag; dry-run only.")
  if (!targetInfo.provided) reasons.push("Disposable Research proof target is absent.")
  if (targetInfo.provided && !targetInfo.parseable) reasons.push("Target URL is not parseable.")
  if (targetInfo.parseable && !targetInfo.protocolAllowed) reasons.push("Target protocol is not PostgreSQL.")
  if (targetInfo.parseable && targetInfo.hostClass !== "local") reasons.push("Remote targets are refused.")
  if (targetInfo.parseable && !targetInfo.databaseNameHasProofMarker) {
    reasons.push("Database name lacks the Research proof marker.")
  }
  if (!allowWrites) reasons.push("Disposable Research write flag is absent.")
  if (!confirmed) reasons.push("Disposable Research confirmation is absent.")

  return {
    writesRequested,
    writesAllowed: writesRequested && allowWrites && confirmed && targetSafe,
    targetSafe,
    allowWrites,
    confirmed,
    reasons,
  }
}

function publicSafety(safety: ReturnType<typeof buildSafety>) {
  return {
    writesRequested: safety.writesRequested,
    writesAllowed: safety.writesAllowed,
    targetSafe: safety.targetSafe,
    allowWritesPresent: safety.allowWrites,
    confirmationPresent: safety.confirmed,
    reasons: safety.reasons,
    usesOnlyResearchProofDatabaseUrl: true,
    databaseUrlFallbackAllowed: false,
    remoteTargetAllowed: false,
    printsSecrets: false,
    excludedValues: [
      "database URLs",
      "database hosts",
      "database passwords",
      "Profile ids",
      "Profile emails",
      "ResearchThread ids",
      "Research titles or descriptions",
      "source bodies",
      "raw Prisma rows",
      "cookies",
      "tokens",
      "raw errors",
    ],
  }
}

function createClient(connectionString: string) {
  const pool = new Pool({ connectionString })
  const adapter = new PrismaPg(pool)
  const prisma = new PrismaClient({ adapter })
  return { prisma, pool }
}

async function closeClient(client: ReturnType<typeof createClient>): Promise<void> {
  await client.prisma.$disconnect()
  await client.pool.end()
}

function assertProof(condition: unknown, code: string): asserts condition {
  if (!condition) throw new Error(code)
}

async function runSetup(connectionString: string) {
  const child = spawnSync("pnpm", ["db:deploy"], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: {
      ...process.env,
      DATABASE_URL: connectionString,
      DIRECT_DATABASE_URL: connectionString,
    },
  })

  if (child.error || child.status !== 0) throw new Error("migration_setup_failed")
  return { command: "pnpm db:deploy", status: "passed" as const }
}

function makeMarker(): string {
  return `RESEARCH-PROOF-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`
}

async function writeFixture(connectionString: string): Promise<ProofFixture> {
  const marker = makeMarker()
  const ownerEmail = `${marker.toLowerCase()}-owner@example.invalid`
  const otherEmail = `${marker.toLowerCase()}-other@example.invalid`
  const client = createClient(connectionString)

  try {
    const owner = await client.prisma.profile.create({
      data: { email: ownerEmail, fullName: "Research Proof Owner", role: "OWNER" },
    })
    const other = await client.prisma.profile.create({
      data: { email: otherEmail, fullName: "Research Proof Other", role: "CLIENT" },
    })

    const ownerThreads = await Promise.all([
      client.prisma.researchThread.create({
        data: {
          ownerId: owner.id,
          title: `${marker} Owner A`,
          description: "Private disposable Research proof description A.",
          status: "EXPLORING",
          keywords: ["proof", "owner"],
          disciplines: ["software-architecture"],
          regions: ["private-owner"],
          methodType: "disposable-proof",
          mainResearchQuestion: "Does the authorized owner receive only selected fields?",
          workLinkage: RESEARCH_OWNER_READ_ISSUES_DISPOSABLE_ADAPTER_TASK_ID,
          createdAt: new Date("2026-01-01T00:00:00.000Z"),
          updatedAt: new Date("2026-01-03T00:00:00.000Z"),
        },
      }),
      client.prisma.researchThread.create({
        data: {
          ownerId: owner.id,
          title: `${marker} Owner B`,
          description: "Private disposable Research proof description B.",
          status: "ACTIVE",
          updatedAt: new Date("2026-01-02T00:00:00.000Z"),
        },
      }),
      client.prisma.researchThread.create({
        data: {
          ownerId: owner.id,
          title: `${marker} Owner C`,
          description: "Private disposable Research proof description C.",
          status: "EXPLORING",
          updatedAt: new Date("2026-01-01T00:00:00.000Z"),
        },
      }),
    ])

    await client.prisma.researchThread.create({
      data: {
        ownerId: other.id,
        title: `${marker} Other`,
        description: "Other profile disposable Research proof description.",
        status: "EXPLORING",
        updatedAt: new Date("2026-01-04T00:00:00.000Z"),
      },
    })

    await Promise.all([
      client.prisma.researchSource.create({
        data: {
          threadId: ownerThreads[0].id,
          title: `${marker} Source`,
          originalText: "PRIVATE-SOURCE-CANARY-MUST-NOT-REACH-DTO-OR-PACKET",
        },
      }),
      client.prisma.researchConcept.create({
        data: { threadId: ownerThreads[0].id, name: `${marker} Concept` },
      }),
      client.prisma.researchWritingProject.create({
        data: { threadId: ownerThreads[0].id, title: `${marker} Writing` },
      }),
    ])

    return {
      marker,
      ownerEmail,
      otherEmail,
      ownerProfileId: owner.id,
      otherProfileId: other.id,
      countedThreadId: ownerThreads[0].id,
    }
  } catch (error) {
    await client.prisma.profile.deleteMany({
      where: { email: { in: [ownerEmail, otherEmail] } },
    }).catch(() => undefined)
    throw error
  } finally {
    await closeClient(client)
  }
}

function isStableOrder(items: readonly { updatedAt: string; id: string }[]): boolean {
  return items.every((item, index) => {
    if (index === 0) return true
    const previous = items[index - 1]
    if (previous.updatedAt > item.updatedAt) return true
    if (previous.updatedAt < item.updatedAt) return false
    return previous.id.localeCompare(item.id) <= 0
  })
}

async function readAndVerify(connectionString: string, fixture: ProofFixture) {
  const client = createClient(connectionString)

  try {
    const repository = createPrismaResearchOwnerReadIssuesRepository(client.prisma)
    const ownerIdentity = {
      profileId: fixture.ownerProfileId,
      source: "disposable_proof_profile" as const,
    }
    const otherIdentity = {
      profileId: fixture.otherProfileId,
      source: "disposable_proof_profile" as const,
    }

    const ownerAll = await repository.listForAuthorizedOwner({ identity: ownerIdentity })
    const ownerLimited = await repository.listForAuthorizedOwner({ identity: ownerIdentity, limit: 2 })
    const otherAll = await repository.listForAuthorizedOwner({ identity: otherIdentity })
    const ownerCounted = await repository.findForAuthorizedOwner({
      identity: ownerIdentity,
      threadId: fixture.countedThreadId,
    })
    const crossOwner = await repository.findForAuthorizedOwner({
      identity: otherIdentity,
      threadId: fixture.countedThreadId,
    })

    assertProof(ownerAll.length === 3, "owner_scope_count_failed")
    assertProof(ownerLimited.length === 2, "bounded_limit_failed")
    assertProof(otherAll.length === 1, "other_scope_count_failed")
    assertProof(crossOwner === null, "cross_owner_direct_id_denial_failed")
    assertProof(ownerCounted, "owner_direct_read_failed")
    assertProof(
      ownerCounted.counts.sources === 1 &&
        ownerCounted.counts.concepts === 1 &&
        ownerCounted.counts.writingProjects === 1,
      "relation_count_selection_failed",
    )
    assertProof(isStableOrder(ownerAll), "stable_order_failed")
    assertProof(
      ownerAll.every(
        (item) => JSON.stringify(Object.keys(item).sort()) === JSON.stringify(EXPECTED_DTO_KEYS),
      ),
      "dto_shape_failed",
    )

    return {
      reconnectedBeforeRead: true,
      ownerScopedListCount: ownerAll.length,
      boundedListCount: ownerLimited.length,
      boundedLimitRequested: 2,
      otherProfileOwnListCount: otherAll.length,
      crossOwnerDirectIdDenied: true,
      ownerDirectReadPassed: true,
      relationCountsPassed: true,
      stableSortPassed: true,
      defaultLimit: RESEARCH_OWNER_READ_ISSUES_DEFAULT_LIMIT,
      selectedScalarFieldCount: Object.keys(RESEARCH_OWNER_READ_ISSUES_SELECT).length - 1,
      selectedRelationCountKeyCount: 3,
      orderByClauseCount: RESEARCH_OWNER_READ_ISSUES_ORDER_BY.length,
      dtoShapePassed: true,
      dtoKeyCount: EXPECTED_DTO_KEYS.length,
      dtoPayloadSha256: crypto.createHash("sha256").update(JSON.stringify(ownerAll)).digest("hex"),
      rawRowsReturnedToProofPacket: false,
    }
  } finally {
    await closeClient(client)
  }
}

async function cleanupFixture(
  connectionString: string,
  fixture: Pick<ProofFixture, "marker" | "ownerEmail" | "otherEmail">,
) {
  const client = createClient(connectionString)
  try {
    await client.prisma.researchSource.deleteMany({
      where: { title: { startsWith: fixture.marker } },
    })
    await client.prisma.researchConcept.deleteMany({
      where: { name: { startsWith: fixture.marker } },
    })
    await client.prisma.researchWritingProject.deleteMany({
      where: { title: { startsWith: fixture.marker } },
    })
    await client.prisma.researchThread.deleteMany({
      where: { title: { startsWith: fixture.marker } },
    })
    await client.prisma.profile.deleteMany({
      where: { email: { in: [fixture.ownerEmail, fixture.otherEmail] } },
    })

    const remaining = {
      profiles: await client.prisma.profile.count({
        where: { email: { in: [fixture.ownerEmail, fixture.otherEmail] } },
      }),
      threads: await client.prisma.researchThread.count({
        where: { title: { startsWith: fixture.marker } },
      }),
      sources: await client.prisma.researchSource.count({
        where: { title: { startsWith: fixture.marker } },
      }),
      concepts: await client.prisma.researchConcept.count({
        where: { name: { startsWith: fixture.marker } },
      }),
      writingProjects: await client.prisma.researchWritingProject.count({
        where: { title: { startsWith: fixture.marker } },
      }),
    }
    assertProof(Object.values(remaining).every((count) => count === 0), "cleanup_failed")
    return { status: "passed" as const, remaining }
  } finally {
    await closeClient(client)
  }
}

async function cleanupByMarker(connectionString: string, fixture: ProofFixture | null): Promise<void> {
  if (!fixture) return
  await cleanupFixture(connectionString, fixture).catch(() => undefined)
}

function buildPreflight(args: Args, targetInfo: ReturnType<typeof classifyTarget>, safety: ReturnType<typeof buildSafety>) {
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    taskId: RESEARCH_OWNER_READ_ISSUES_DISPOSABLE_ADAPTER_TASK_ID,
    mode: args.run ? "blocked_run_preflight" : "dry_run",
    status: args.run && !safety.writesAllowed ? "blocked" : "ready_for_guarded_docker_child",
    target: {
      provided: targetInfo.provided,
      source: "RESEARCH_PROOF_DATABASE_URL",
      parseable: targetInfo.parseable,
      protocolAllowed: targetInfo.protocolAllowed,
      hostClass: targetInfo.hostClass,
      databaseNameHasProofMarker: targetInfo.databaseNameHasProofMarker,
      urlRedacted: true,
    },
    plannedProof: {
      model: "ResearchThread",
      ownerPredicate: "ResearchThread.ownerId equals protected identity profileId",
      selectedFieldsAndCounts: true,
      stableSortAndBoundedLimit: true,
      twoProfileNegativeProof: true,
      reconnectBeforeRead: true,
      mapperOutputOnly: true,
      zeroRowCleanup: true,
      configuredProductRepositoryEnabled: false,
    },
    safety: publicSafety(safety),
  }
}

async function runProof(connectionString: string, args: Args) {
  const setup = args.setup ? await runSetup(connectionString) : null
  let fixture: ProofFixture | null = null

  try {
    fixture = await writeFixture(connectionString)
    const verification = await readAndVerify(connectionString, fixture)
    const cleanup = await cleanupFixture(connectionString, fixture)

    return {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      taskId: RESEARCH_OWNER_READ_ISSUES_DISPOSABLE_ADAPTER_TASK_ID,
      mode: "run",
      status: "passed",
      target: {
        source: "RESEARCH_PROOF_DATABASE_URL",
        hostClass: "local",
        databaseNameHasProofMarker: true,
        urlRedacted: true,
      },
      setup,
      fixture: {
        profileCount: 2,
        researchThreadCount: 4,
        sourceCount: 1,
        conceptCount: 1,
        writingProjectCount: 1,
        markerSha256: crypto.createHash("sha256").update(fixture.marker).digest("hex"),
      },
      verification,
      cleanup,
      safety: {
        configuredProductRepositoryEnabled: false,
        configuredDatabaseUsed: false,
        schemaOrMigrationSourceChanged: false,
        publicRouteOrActionAdded: false,
        productUiChanged: false,
        externalAgentDatabaseAccessAllowed: false,
        externalRegisterable: false,
        gateA4Claimed: false,
        printsSecrets: false,
        rawRowsInPacket: false,
      },
      secretPolicy: publicSafety({
        writesRequested: true,
        writesAllowed: true,
        targetSafe: true,
        allowWrites: true,
        confirmed: true,
        reasons: [],
      }),
    }
  } catch (error) {
    await cleanupByMarker(connectionString, fixture)
    throw error
  }
}

function safeFailurePayload(
  args: Args,
  targetInfo: ReturnType<typeof classifyTarget>,
  safety: ReturnType<typeof buildSafety>,
  category: string,
) {
  return {
    ...buildPreflight(args, targetInfo, safety),
    mode: "run",
    status: "failed",
    failure: {
      category,
      messageRedacted: true,
      printsSecrets: false,
    },
  }
}

function writeOut(path: string, payload: unknown): void {
  const outPath = resolve(process.cwd(), path)
  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`)
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    printHelp()
    return
  }

  const target = selectedTarget()
  const targetInfo = classifyTarget(target.value)
  const safety = buildSafety(args, targetInfo)
  let payload: unknown

  if (!args.run) {
    payload = buildPreflight(args, targetInfo, safety)
  } else if (!safety.writesAllowed || !target.value) {
    payload = buildPreflight(args, targetInfo, safety)
    process.exitCode = 1
  } else {
    try {
      payload = await runProof(target.value, args)
    } catch (error) {
      const category = error instanceof Error && /^[a-z0-9_]+$/.test(error.message)
        ? error.message
        : "disposable_research_proof_failed"
      payload = safeFailurePayload(args, targetInfo, safety, category)
      process.exitCode = 1
    }
  }

  writeOut(args.out, payload)
  if (args.json) console.log(JSON.stringify(payload, null, 2))
  else {
    const result = payload as { mode?: string; status?: string }
    console.log(`Research disposable adapter proof: ${result.status ?? "unknown"} (${result.mode ?? "unknown"})`)
  }
}

main().catch(() => {
  console.error("Research disposable adapter proof failed; inspect the sanitized proof packet.")
  process.exitCode = 1
})
