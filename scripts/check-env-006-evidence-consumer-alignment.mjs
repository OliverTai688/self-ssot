#!/usr/bin/env node

import assert from "node:assert/strict"
import { writeFileSync } from "node:fs"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { resolve } from "node:path"

import {
  listJsonEvidenceFiles,
  resolveWork009Completion,
  selectCurrentLaunchAuthEvidence,
} from "./lib/launch-evidence-consumer.mjs"

const TASK_ID = "ENV-006"

function packetFile(name, loop, mtimeMs) {
  return {
    name,
    path: `reports/${name}`,
    absolutePath: `/tmp/${name}`,
    loop,
    mtimeMs,
  }
}

function completedRouter() {
  return {
    latestEvidence: {
      workEvidence: {
        path: "docs/2_agent-input/generated/agent-loop/reports/personal-os-loop-244-20260901-work-proof-evidence-check.json",
      },
    },
    candidates: [
      {
        id: "WORK-009",
        state: "completed_proof",
        completed: true,
        ready: false,
        blockerLabels: [],
        evidenceSignal:
          "passing refresh-and-cleanup proof: docs/2_agent-input/generated/agent-loop/reports/personal-os-loop-243-20260901-work-refresh-proof.json",
      },
    ],
  }
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

async function main() {
  const cases = []
  const proofCase = (id, run) => {
    run()
    cases.push({ id, passed: true })
  }

  proofCase("loop-number-outranks-newer-mtime", () => {
    const selected = selectCurrentLaunchAuthEvidence([
      packetFile("personal-os-loop-254-20260901-launch-proof.json", 254, 9000),
      packetFile("personal-os-loop-254-20260901-auth-proof.json", 254, 9000),
      packetFile("personal-os-loop-255-20260901-launch-proof.json", 255, 1000),
      packetFile("personal-os-loop-255-20260901-auth-proof.json", 255, 1000),
    ])
    assert.equal(selected.coherent, true)
    assert.equal(selected.launch.loop, 255)
    assert.equal(selected.auth.loop, 255)
  })

  proofCase("mixed-loop-evidence-fails-closed", () => {
    const selected = selectCurrentLaunchAuthEvidence([
      packetFile("personal-os-loop-255-20260901-launch-proof.json", 255, 2000),
      packetFile("personal-os-loop-254-20260901-auth-proof.json", 254, 1000),
    ])
    assert.equal(selected.coherent, false)
    assert.equal(selected.error, "launch_auth_evidence_generation_mismatch")
  })

  proofCase("legacy-pair-remains-readable", () => {
    const selected = selectCurrentLaunchAuthEvidence([
      packetFile("legacy-launch-proof.json", null, 2000),
      packetFile("legacy-auth-proof.json", null, 1000),
    ])
    assert.equal(selected.coherent, true)
    assert.equal(selected.launch.loop, null)
    assert.equal(selected.auth.loop, null)
  })

  proofCase("completed-work-proof-is-accepted", () => {
    const completion = resolveWork009Completion(completedRouter())
    assert.equal(completion.completed, true)
    assert(Object.values(completion.checks).every(Boolean))
  })

  const mutations = [
    ["missing-candidate", (packet) => { packet.candidates = [] }],
    ["wrong-state", (packet) => { packet.candidates[0].state = "ready_to_run" }],
    ["completed-false", (packet) => { packet.candidates[0].completed = false }],
    ["ready-true", (packet) => { packet.candidates[0].ready = true }],
    ["blocker-present", (packet) => { packet.candidates[0].blockerLabels = ["cleanup missing"] }],
    ["refresh-cleanup-signal-missing", (packet) => { packet.candidates[0].evidenceSignal = "completed" }],
    ["work-evidence-path-missing", (packet) => { packet.latestEvidence.workEvidence.path = null }],
  ]

  for (const [id, mutate] of mutations) {
    proofCase(`completion-mutation-${id}-fails-closed`, () => {
      const packet = clone(completedRouter())
      mutate(packet)
      assert.equal(resolveWork009Completion(packet).completed, false)
    })
  }

  const temporaryDirectory = await mkdtemp(resolve(tmpdir(), "personal-os-env-006-"))
  try {
    writeFileSync(
      resolve(temporaryDirectory, "personal-os-loop-255-20260901-launch-proof.json"),
      "{}\n",
    )
    writeFileSync(
      resolve(temporaryDirectory, "personal-os-loop-255-20260901-auth-proof.json"),
      "{}\n",
    )
    proofCase("filesystem-discovery-preserves-loop", () => {
      const files = listJsonEvidenceFiles({
        root: process.cwd(),
        reportsDirectory: temporaryDirectory,
      })
      const selected = selectCurrentLaunchAuthEvidence(files)
      assert.equal(selected.coherent, true)
      assert.equal(selected.launch.loop, 255)
      assert.equal(selected.auth.loop, 255)
    })
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true })
  }

  const output = {
    schemaVersion: 1,
    taskId: TASK_ID,
    status: "PASS",
    recordedAt: new Date().toISOString(),
    casesPassed: cases.length,
    casesTotal: cases.length,
    mutationCases: mutations.length,
    cases,
    safety: {
      providerRead: false,
      providerMutation: false,
      dnsLookup: false,
      environmentReadOrWrite: false,
      authProviderReadOrWrite: false,
      databaseReadOrWrite: false,
      productUiChanged: false,
      gateAchievementChanged: false,
      gmailSendAttempted: false,
      externalRegisterable: false,
    },
  }

  const outIndex = process.argv.indexOf("--out")
  if (outIndex >= 0) {
    const out = process.argv[outIndex + 1]
    if (!out) throw new Error("--out requires a file path")
    writeFileSync(resolve(process.cwd(), out), `${JSON.stringify(output, null, 2)}\n`)
  }
  console.log(JSON.stringify(output, null, 2))
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
