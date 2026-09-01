#!/usr/bin/env tsx

import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import assert from "node:assert/strict"

import {
  RESEARCH_OWNER_READ_ISSUES_PROTECTED_BFF_PATH,
  RESEARCH_OWNER_READ_ISSUES_PROTECTED_BFF_TASK_ID,
  RESEARCH_OWNER_READ_ISSUES_PROTECTED_NANDA,
  RESEARCH_OWNER_READ_ISSUES_PROTECTED_RUNTIME,
  type ResearchOwnerReadIssuesProtectedExecutionMode,
  type ResearchOwnerReadIssuesProtectedRepository,
  type ResearchOwnerReadIssuesProtectedRepositoryMode,
} from "../src/lib/contracts/research-owner-read-issues-protected-bff.contract"
import {
  createDisabledResearchOwnerReadIssuesProtectedRepository,
  createResearchOwnerReadIssuesProtectedBff,
  ResearchOwnerReadIssuesProtectedUnauthorizedError,
} from "../src/lib/services/research-owner-read-issues-protected-bff.service"
import type { ResearchOwnerReadIssueReadDto } from "../src/lib/services/research-owner-read-issues-adapter.service"

const OWNER_ID = "00000000-0000-4000-8000-000000000101"
const ISSUE_ID = "00000000-0000-4000-8000-000000000201"
const OTHER_ISSUE_ID = "00000000-0000-4000-8000-000000000202"
const NOW = new Date("2026-09-01T15:10:00.000Z")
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

type CaseResult = { name: string; status: "PASS" }

function issue(id = ISSUE_ID): ResearchOwnerReadIssueReadDto {
  return {
    id,
    title: "Owner-scoped Research issue",
    description: "UI-safe selected-field description",
    status: "EXPLORING",
    keywords: ["owner-read", "proof"],
    disciplines: ["software-architecture"],
    regions: ["private-owner"],
    methodType: "implementation-proof",
    mainResearchQuestion: "Does the protected BFF preserve owner scope?",
    workLinkage: "RESEARCH-BFF-019",
    counts: { sources: 2, concepts: 1, writingProjects: 1 },
    createdAt: "2026-08-30T00:00:00.000Z",
    updatedAt: "2026-09-01T00:00:00.000Z",
    auditRef: `research-owner-read:issues:${id}`,
  }
}

function repository(input: {
  mode: ResearchOwnerReadIssuesProtectedRepositoryMode
  list?: readonly ResearchOwnerReadIssueReadDto[]
  detail?: ResearchOwnerReadIssueReadDto | null
  failList?: boolean
  failDetail?: boolean
  calls?: string[]
  identities?: Array<{ profileId: string; source: string }>
}): ResearchOwnerReadIssuesProtectedRepository {
  return {
    mode: input.mode,
    async listForAuthorizedOwner({ identity, limit }) {
      input.calls?.push(`list:${limit}`)
      input.identities?.push(identity)
      if (input.failList) throw new Error("private_repository_failure")
      return [...(input.list ?? [])]
    },
    async findForAuthorizedOwner({ identity, threadId }) {
      input.calls?.push(`detail:${threadId}`)
      input.identities?.push(identity)
      if (input.failDetail) throw new Error("private_repository_failure")
      return input.detail ?? null
    },
  }
}

function bff(input: {
  executionMode: ResearchOwnerReadIssuesProtectedExecutionMode
  repository: ResearchOwnerReadIssuesProtectedRepository
  auth?: "ready" | "throw" | "missing"
  sequence?: string[]
}) {
  return createResearchOwnerReadIssuesProtectedBff({
    executionMode: input.executionMode,
    resolveUser: async () => {
      input.sequence?.push("auth")
      if (input.auth === "throw") throw new Error("private_auth_failure")
      return { id: input.auth === "missing" ? "" : OWNER_ID }
    },
    repository: input.repository,
    now: () => NOW,
  })
}

async function runCase(
  results: CaseResult[],
  name: string,
  check: () => void | Promise<void>,
): Promise<void> {
  await check()
  results.push({ name, status: "PASS" })
}

function outputPath(): string | null {
  const separator = process.argv.indexOf("--")
  const args = separator >= 0 ? process.argv.slice(separator + 1) : process.argv.slice(2)
  const index = args.indexOf("--out")
  if (index === -1) return null
  const value = args[index + 1]
  if (!value || value.startsWith("--")) throw new Error("out_path_required")
  return resolve(value)
}

async function main(): Promise<void> {
  const results: CaseResult[] = []

  await runCase(results, "auth resolves before invalid request handling", async () => {
    const sequence: string[] = []
    const calls: string[] = []
    const result = await bff({
      executionMode: "disposable_fixture",
      repository: repository({ mode: "disposable_fixture", calls }),
      sequence,
    })({ operation: "list", limit: 0 })
    assert.equal(result.state, "invalid_request")
    assert.deepEqual(sequence, ["auth"])
    assert.deepEqual(calls, [])
  })

  await runCase(results, "auth failure throws one generic unauthorized error", async () => {
    const calls: string[] = []
    await assert.rejects(
      bff({
        executionMode: "disposable_fixture",
        repository: repository({ mode: "disposable_fixture", calls }),
        auth: "throw",
      })(),
      ResearchOwnerReadIssuesProtectedUnauthorizedError,
    )
    assert.deepEqual(calls, [])
  })

  await runCase(results, "missing authenticated Profile id fails before repository", async () => {
    const calls: string[] = []
    await assert.rejects(
      bff({
        executionMode: "disposable_fixture",
        repository: repository({ mode: "disposable_fixture", calls }),
        auth: "missing",
      })(),
      ResearchOwnerReadIssuesProtectedUnauthorizedError,
    )
    assert.deepEqual(calls, [])
  })

  await runCase(results, "disabled product pair is explicitly unavailable without a read", async () => {
    const result = await bff({
      executionMode: "protected_runtime_disabled",
      repository: createDisabledResearchOwnerReadIssuesProtectedRepository(),
    })()
    assert.equal(result.state, "unavailable")
    assert.equal(result.dataMode, "no_formal_persistence")
    assert.equal(result.repositoryReadAttempted, false)
    assert.equal(result.configuredDatabaseReadAttempted, false)
  })

  const mismatches: Array<[
    ResearchOwnerReadIssuesProtectedExecutionMode,
    ResearchOwnerReadIssuesProtectedRepositoryMode,
  ]> = [
    ["protected_runtime_disabled", "disposable_fixture"],
    ["protected_runtime_disabled", "formal_database"],
    ["disposable_fixture", "disabled"],
    ["disposable_fixture", "formal_database"],
    ["formal_database", "disabled"],
    ["formal_database", "disposable_fixture"],
  ]
  for (const [executionMode, repositoryMode] of mismatches) {
    await runCase(
      results,
      `mode mismatch ${executionMode} versus ${repositoryMode} fails before read`,
      async () => {
        const calls: string[] = []
        const result = await bff({
          executionMode,
          repository: repository({ mode: repositoryMode, calls, list: [issue()] }),
        })()
        assert.equal(result.state, "failure_safe")
        assert.equal(result.repositoryReadAttempted, false)
        assert.deepEqual(calls, [])
      },
    )
  }

  await runCase(results, "fixture list returns defensively remapped selected DTO", async () => {
    const calls: string[] = []
    const identities: Array<{ profileId: string; source: string }> = []
    const unsafe = { ...issue(), ownerId: OWNER_ID, rawSourceBody: "do-not-pass" }
    const result = await bff({
      executionMode: "disposable_fixture",
      repository: repository({
        mode: "disposable_fixture",
        list: [unsafe],
        calls,
        identities,
      }),
    })({ operation: "list", limit: 5 })
    assert.equal(result.state, "ready")
    assert.equal(result.dataMode, "disposable_fixture")
    assert.deepEqual(calls, ["list:5"])
    assert.deepEqual(identities, [
      { profileId: OWNER_ID, source: "requireUser().profileId" },
    ])
    assert.deepEqual(Object.keys(result.records[0]).sort(), [...EXPECTED_DTO_KEYS].sort())
    assert.equal("ownerId" in result.records[0], false)
    assert.equal("rawSourceBody" in result.records[0], false)
    assert.equal(result.configuredDatabaseReadAttempted, false)
  })

  await runCase(results, "fixture list empty is an authorized empty state", async () => {
    const result = await bff({
      executionMode: "disposable_fixture",
      repository: repository({ mode: "disposable_fixture", list: [] }),
    })()
    assert.equal(result.state, "empty")
    assert.equal(result.repositoryReadSucceeded, true)
    assert.deepEqual(result.records, [])
  })

  await runCase(results, "fixture detail uses owner-scoped repository identity", async () => {
    const calls: string[] = []
    const identities: Array<{ profileId: string; source: string }> = []
    const result = await bff({
      executionMode: "disposable_fixture",
      repository: repository({
        mode: "disposable_fixture",
        detail: issue(),
        calls,
        identities,
      }),
    })({ operation: "detail", issueId: ISSUE_ID })
    assert.equal(result.state, "ready")
    assert.deepEqual(calls, [`detail:${ISSUE_ID}`])
    assert.deepEqual(identities, [
      { profileId: OWNER_ID, source: "requireUser().profileId" },
    ])
  })

  await runCase(results, "missing or cross-owner detail is coalesced", async () => {
    const result = await bff({
      executionMode: "disposable_fixture",
      repository: repository({ mode: "disposable_fixture", detail: null }),
    })({ operation: "detail", issueId: ISSUE_ID })
    assert.equal(result.state, "not_found_or_forbidden")
    assert.equal(result.code, "not_found_or_forbidden")
    assert.deepEqual(result.records, [])
  })

  await runCase(results, "mismatched detail id fails safe", async () => {
    const result = await bff({
      executionMode: "disposable_fixture",
      repository: repository({ mode: "disposable_fixture", detail: issue(OTHER_ISSUE_ID) }),
    })({ operation: "detail", issueId: ISSUE_ID })
    assert.equal(result.state, "failure_safe")
    assert.deepEqual(result.records, [])
  })

  const invalidRequests = [
    { operation: "list", limit: 0 },
    { operation: "list", limit: 51 },
    { operation: "list", limit: 1.5 },
    { operation: "list", limit: "5" },
    { operation: "detail", issueId: "" },
    { operation: "detail", issueId: "not-a-uuid" },
    { operation: "list", ownerId: OWNER_ID },
    { operation: "detail", issueId: ISSUE_ID, limit: 1 },
    { operation: "unknown" },
  ] as const
  for (const [index, request] of invalidRequests.entries()) {
    await runCase(results, `invalid caller shape ${index + 1} never reaches repository`, async () => {
      const calls: string[] = []
      const result = await bff({
        executionMode: "disposable_fixture",
        repository: repository({ mode: "disposable_fixture", calls }),
      })(request as never)
      assert.equal(result.state, "invalid_request")
      assert.deepEqual(calls, [])
    })
  }

  await runCase(results, "repository list failure returns no private error or rows", async () => {
    const result = await bff({
      executionMode: "disposable_fixture",
      repository: repository({ mode: "disposable_fixture", failList: true }),
    })()
    assert.equal(result.state, "failure_safe")
    assert.equal(result.repositoryReadAttempted, true)
    assert.equal(result.repositoryReadSucceeded, false)
    assert.deepEqual(result.records, [])
    assert.equal(JSON.stringify(result).includes("private_repository_failure"), false)
  })

  await runCase(results, "repository detail failure returns no private error or rows", async () => {
    const result = await bff({
      executionMode: "disposable_fixture",
      repository: repository({ mode: "disposable_fixture", failDetail: true }),
    })({ operation: "detail", issueId: ISSUE_ID })
    assert.equal(result.state, "failure_safe")
    assert.equal(result.repositoryReadSucceeded, false)
    assert.deepEqual(result.records, [])
  })

  await runCase(results, "oversized repository response fails safe", async () => {
    const result = await bff({
      executionMode: "disposable_fixture",
      repository: repository({ mode: "disposable_fixture", list: [issue(), issue(OTHER_ISSUE_ID)] }),
    })({ operation: "list", limit: 1 })
    assert.equal(result.state, "failure_safe")
    assert.deepEqual(result.records, [])
  })

  await runCase(results, "list repository returning a non-array fails safe", async () => {
    const maliciousRepository = {
      mode: "disposable_fixture",
      async listForAuthorizedOwner() {
        return issue() as never
      },
      async findForAuthorizedOwner() {
        return null
      },
    } satisfies ResearchOwnerReadIssuesProtectedRepository
    const result = await bff({
      executionMode: "disposable_fixture",
      repository: maliciousRepository,
    })()
    assert.equal(result.state, "failure_safe")
  })

  await runCase(results, "detail repository returning an array fails safe", async () => {
    const maliciousRepository = {
      mode: "disposable_fixture",
      async listForAuthorizedOwner() {
        return []
      },
      async findForAuthorizedOwner() {
        return [issue()] as never
      },
    } satisfies ResearchOwnerReadIssuesProtectedRepository
    const result = await bff({
      executionMode: "disposable_fixture",
      repository: maliciousRepository,
    })({ operation: "detail", issueId: ISSUE_ID })
    assert.equal(result.state, "failure_safe")
  })

  await runCase(results, "duplicate repository issue ids fail safe", async () => {
    const result = await bff({
      executionMode: "disposable_fixture",
      repository: repository({ mode: "disposable_fixture", list: [issue(), issue()] }),
    })({ operation: "list", limit: 2 })
    assert.equal(result.state, "failure_safe")
  })

  const malformedDtos: unknown[] = [
    { ...issue(), id: "invalid" },
    { ...issue(), title: " " },
    { ...issue(), counts: { ...issue().counts, sources: -1 } },
    { ...issue(), updatedAt: "invalid" },
    { ...issue(), keywords: [""] },
  ]
  for (const [index, dto] of malformedDtos.entries()) {
    await runCase(results, `malformed repository DTO ${index + 1} fails safe`, async () => {
      const result = await bff({
        executionMode: "disposable_fixture",
        repository: repository({
          mode: "disposable_fixture",
          list: [dto as ResearchOwnerReadIssueReadDto],
        }),
      })()
      assert.equal(result.state, "failure_safe")
      assert.deepEqual(result.records, [])
    })
  }

  await runCase(results, "formal repository success reports configured read truth", async () => {
    const result = await bff({
      executionMode: "formal_database",
      repository: repository({ mode: "formal_database", list: [issue()] }),
    })()
    assert.equal(result.state, "ready")
    assert.equal(result.dataMode, "formal_database")
    assert.equal(result.repositoryReadAttempted, true)
    assert.equal(result.repositoryReadSucceeded, true)
    assert.equal(result.configuredDatabaseReadAttempted, true)
    assert.equal(result.configuredDatabaseReadSucceeded, true)
  })

  await runCase(results, "formal empty query still reports successful configured read", async () => {
    const result = await bff({
      executionMode: "formal_database",
      repository: repository({ mode: "formal_database", list: [] }),
    })()
    assert.equal(result.state, "empty")
    assert.equal(result.configuredDatabaseReadAttempted, true)
    assert.equal(result.configuredDatabaseReadSucceeded, true)
  })

  await runCase(results, "formal repository failure separates attempt from success", async () => {
    const result = await bff({
      executionMode: "formal_database",
      repository: repository({ mode: "formal_database", failList: true }),
    })()
    assert.equal(result.state, "failure_safe")
    assert.equal(result.configuredDatabaseReadAttempted, true)
    assert.equal(result.configuredDatabaseReadSucceeded, false)
  })

  await runCase(results, "formal invalid request does not claim configured read attempt", async () => {
    const result = await bff({
      executionMode: "formal_database",
      repository: repository({ mode: "formal_database" }),
    })({ operation: "list", limit: 0 })
    assert.equal(result.state, "invalid_request")
    assert.equal(result.configuredDatabaseReadAttempted, false)
  })

  await runCase(results, "audit is opaque and contains no identity, selector, or issue content", async () => {
    const result = await bff({
      executionMode: "disposable_fixture",
      repository: repository({ mode: "disposable_fixture", detail: issue() }),
    })({ operation: "detail", issueId: ISSUE_ID })
    const audit = JSON.stringify(result.audit)
    assert.equal(audit.includes(OWNER_ID), false)
    assert.equal(audit.includes(ISSUE_ID), false)
    assert.equal(audit.includes(issue().title), false)
    assert.equal(result.audit.rawIdentityStored, false)
    assert.equal(result.audit.requestedIssueIdStored, false)
    assert.equal(result.audit.issueContentStored, false)
  })

  await runCase(results, "facade source has no Prisma db or environment access", () => {
    const source = readFileSync(
      resolve("src/lib/services/research-owner-read-issues-protected-bff.service.ts"),
      "utf8",
    )
    for (const marker of ["@prisma/client", "@/lib/db", "process.env", "DATABASE_URL"]) {
      assert.equal(source.includes(marker), false, marker)
    }
    assert.equal(source.startsWith('import "server-only"'), true)
  })

  await runCase(results, "contract preserves disabled product and internal-only boundary", () => {
    assert.equal(RESEARCH_OWNER_READ_ISSUES_PROTECTED_RUNTIME.defaultRepositoryEnabled, false)
    assert.equal(
      RESEARCH_OWNER_READ_ISSUES_PROTECTED_RUNTIME.configuredDatabaseReadExecutedByThisTask,
      false,
    )
    assert.equal(RESEARCH_OWNER_READ_ISSUES_PROTECTED_RUNTIME.productUiChanged, false)
    assert.equal(RESEARCH_OWNER_READ_ISSUES_PROTECTED_NANDA.applies, false)
    assert.equal(RESEARCH_OWNER_READ_ISSUES_PROTECTED_NANDA.externalRegisterable, false)
    assert.equal(RESEARCH_OWNER_READ_ISSUES_PROTECTED_BFF_PATH.includes("requireUser()"), true)
  })

  const proof = {
    taskId: RESEARCH_OWNER_READ_ISSUES_PROTECTED_BFF_TASK_ID,
    status: "passed",
    generatedAt: new Date().toISOString(),
    casesPassed: results.length,
    casesTotal: results.length,
    cases: results,
    execution: {
      configuredDatabaseReadExecuted: false,
      configuredDatabaseWriteExecuted: false,
      prismaSchemaEdited: false,
      migrationApplied: false,
      productUiChanged: false,
      routeHandlerAdded: false,
      serverActionAdded: false,
      publicOutputChanged: false,
      externalAgentDatabaseAccess: false,
      externalRegisterable: false,
    },
    gateClaim: {
      gateA4Achieved: false,
      gateC4Achieved: false,
      reason:
        "The protected façade and injected mode handoff are prerequisites only; configured signed-in/deployed Research proof remains absent.",
    },
  }

  const out = outputPath()
  if (out) {
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, `${JSON.stringify(proof, null, 2)}\n`, "utf8")
  }

  console.log(
    JSON.stringify(
      {
        status: proof.status,
        taskId: proof.taskId,
        cases: `${proof.casesPassed}/${proof.casesTotal}`,
        configuredDatabaseReadExecuted: false,
        gateA4Achieved: false,
        output: out ? out.replace(`${process.cwd()}/`, "") : null,
      },
      null,
      2,
    ),
  )
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "proof_failed")
  process.exitCode = 1
})
