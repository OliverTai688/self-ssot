import { existsSync, readdirSync, statSync } from "node:fs"
import { isAbsolute, resolve } from "node:path"

export function loopFromEvidenceFileName(name) {
  const match = name.match(/personal-os-loop-(\d+)-/)
  if (!match) return null
  const value = Number.parseInt(match[1], 10)
  return Number.isInteger(value) && value > 0 ? value : null
}

export function sortEvidenceFiles(files) {
  return [...files].sort((left, right) => {
    if ((right.loop ?? -1) !== (left.loop ?? -1)) {
      return (right.loop ?? -1) - (left.loop ?? -1)
    }
    return right.mtimeMs - left.mtimeMs
  })
}

export function listJsonEvidenceFiles({ root, reportsDirectory }) {
  const absoluteDirectory = resolve(root, reportsDirectory)
  if (!existsSync(absoluteDirectory)) return []

  return sortEvidenceFiles(
    readdirSync(absoluteDirectory)
      .filter((name) => name.endsWith(".json"))
      .map((name) => {
        const absolutePath = resolve(absoluteDirectory, name)
        const stat = statSync(absolutePath)
        return {
          name,
          path: isAbsolute(reportsDirectory)
            ? absolutePath
            : `${reportsDirectory}/${name}`,
          absolutePath,
          mtimeMs: stat.mtimeMs,
          loop: loopFromEvidenceFileName(name),
        }
      }),
  )
}

export function latestEvidenceByPattern(files, pattern) {
  return files.find((file) => pattern.test(file.name)) ?? null
}

export function selectCurrentLaunchAuthEvidence(files) {
  const ordered = sortEvidenceFiles(files)
  const launch = latestEvidenceByPattern(ordered, /launch-proof\.json$/)
  const auth = latestEvidenceByPattern(ordered, /auth-proof\.json$/)

  if (!launch || !auth) {
    return {
      launch,
      auth,
      coherent: false,
      error: !launch && !auth
        ? "launch_and_auth_evidence_missing"
        : !launch
          ? "launch_evidence_missing"
          : "auth_evidence_missing",
    }
  }

  const bothCurrent =
    Number.isInteger(launch.loop) &&
    Number.isInteger(auth.loop) &&
    launch.loop === auth.loop
  const bothLegacy = launch.loop === null && auth.loop === null

  return {
    launch,
    auth,
    coherent: bothCurrent || bothLegacy,
    error: bothCurrent || bothLegacy ? null : "launch_auth_evidence_generation_mismatch",
  }
}

export function resolveWork009Completion(preemption) {
  const candidate = Array.isArray(preemption?.candidates)
    ? preemption.candidates.find((item) => item?.id === "WORK-009")
    : null
  const evidencePath = preemption?.latestEvidence?.workEvidence?.path
  const blockerLabels = Array.isArray(candidate?.blockerLabels)
    ? candidate.blockerLabels
    : null
  const evidenceSignal =
    typeof candidate?.evidenceSignal === "string" ? candidate.evidenceSignal : ""

  const checks = {
    candidatePresent: Boolean(candidate),
    stateCompletedProof: candidate?.state === "completed_proof",
    completedTrue: candidate?.completed === true,
    readyFalse: candidate?.ready === false,
    blockerLabelsEmpty: blockerLabels !== null && blockerLabels.length === 0,
    refreshCleanupSignal:
      evidenceSignal.startsWith("passing refresh-and-cleanup proof:") &&
      evidenceSignal.length > "passing refresh-and-cleanup proof:".length,
    workEvidencePathPresent:
      typeof evidencePath === "string" &&
      evidencePath.endsWith("work-proof-evidence-check.json"),
  }

  return {
    taskId: "WORK-009",
    completed: Object.values(checks).every(Boolean),
    evidencePath: checks.workEvidencePathPresent ? evidencePath : null,
    checks,
  }
}
