import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"

function parseArgs(argv, helpText) {
  const args = { json: false, out: null, selfTest: false }
  const filtered = argv.filter((arg) => arg !== "--")

  for (let index = 0; index < filtered.length; index += 1) {
    const arg = filtered[index]
    if (arg === "--json") {
      args.json = true
      continue
    }
    if (arg === "--self-test") {
      args.selfTest = true
      continue
    }
    if (arg === "--out") {
      const value = filtered[index + 1]
      if (!value || value.startsWith("--")) throw new Error("--out requires a file path")
      args.out = value
      index += 1
      continue
    }
    if (arg === "--help" || arg === "-h") {
      console.log(helpText)
      process.exit(0)
    }
    throw new Error(`Unknown argument: ${arg}`)
  }

  return args
}

function absolutePath(relativePath) {
  return resolve(process.cwd(), relativePath)
}

async function readSource(relativePath, issues) {
  try {
    return await readFile(absolutePath(relativePath), "utf8")
  } catch (error) {
    issues.push({
      code: "FILE_MISSING",
      path: relativePath,
      marker: null,
      line: null,
      message: `${relativePath} is missing or unreadable: ${error instanceof Error ? error.message : String(error)}`,
    })
    return ""
  }
}

function lineFor(source, token) {
  const index = source.split(/\r?\n/).findIndex((line) => line.includes(token))
  return index === -1 ? null : index + 1
}

function addIssue(issues, code, path, marker, message, line = null) {
  issues.push({ code, path, marker, line, message })
}

function validateSource(check, source, issues) {
  for (const marker of check.markers ?? []) {
    if (!source.includes(marker)) {
      addIssue(
        issues,
        check.missingCode ?? "SEMANTIC_MARKER_MISSING",
        check.path,
        marker,
        `${check.path} is missing required semantic marker: ${marker}`,
      )
    }
  }

  for (const group of check.anyOf ?? []) {
    if (!group.markers.some((marker) => source.includes(marker))) {
      addIssue(
        issues,
        group.code ?? "SEMANTIC_ALTERNATIVE_MISSING",
        check.path,
        group.markers.join(" | "),
        `${check.path} must contain at least one current semantic marker: ${group.markers.join(" | ")}`,
      )
    }
  }

  for (const item of check.forbidden ?? []) {
    item.pattern.lastIndex = 0
    const match = source.match(item.pattern)
    if (match) {
      addIssue(
        issues,
        item.code ?? "FORBIDDEN_RUNTIME_MARKER",
        check.path,
        item.label,
        `${check.path} contains forbidden runtime marker: ${item.label}`,
        lineFor(source, match[0]),
      )
    }
  }

  if (typeof check.validate === "function") check.validate(source, issues, addIssue)
}

function runNegativeSelfTest(test, check, source) {
  if (!check || !source.includes(test.marker)) {
    return {
      id: test.id,
      passed: false,
      reason: `${test.path} is missing the mutation marker before self-test: ${test.marker}`,
    }
  }

  const mutated = source.replaceAll(test.marker, "__OWNEROS_QA_NEGATIVE_MUTATION__")
  const mutationIssues = []
  validateSource(check, mutated, mutationIssues)
  const rejected = mutationIssues.some(
    (issue) => issue.marker === test.marker || String(issue.marker).includes(test.marker),
  )

  return {
    id: test.id,
    passed: rejected,
    reason: rejected
      ? `Removing ${test.marker} was rejected by the semantic validator.`
      : `Removing ${test.marker} was not rejected by the semantic validator.`,
  }
}

export async function runSemanticSurfaceChecker(config) {
  const args = parseArgs(
    process.argv.slice(2),
    `Usage: ${config.checkerCommand} [--json] [--self-test] [--out <path>]`,
  )
  const issues = []
  const sources = new Map()

  for (const check of config.checks) {
    const source = await readSource(check.path, issues)
    sources.set(check.path, source)
    validateSource(check, source, issues)
  }

  const negativeSelfTests = args.selfTest
    ? (config.selfTests ?? []).map((test) =>
        runNegativeSelfTest(
          test,
          config.checks.find((check) => check.path === test.path),
          sources.get(test.path) ?? "",
        ),
      )
    : []
  const selfTestsPassed = negativeSelfTests.every((test) => test.passed)
  const passed = issues.length === 0 && selfTestsPassed
  const proof = {
    schemaVersion: 2,
    id: config.id,
    taskId: config.taskId ?? config.id,
    generatedAt: new Date().toISOString(),
    checkerCommand: config.checkerCommand,
    status: passed ? config.passStatus ?? "PASS" : config.failStatus ?? "FAIL",
    scope: "semantic_structure_and_boundary_check_no_gate_claim",
    surface: config.surface,
    gateMapping: config.gateMapping,
    nanda: config.nanda,
    safety: config.safety,
    checkedPaths: config.checks.map((check) => check.path),
    negativeSelfTests,
    issues,
    errors: issues,
  }

  if (args.out) {
    const outPath = absolutePath(args.out)
    await mkdir(dirname(outPath), { recursive: true })
    await writeFile(outPath, `${JSON.stringify(proof, null, 2)}\n`, "utf8")
  }

  if (args.json || args.out) {
    console.log(JSON.stringify(proof, null, 2))
  } else if (passed) {
    console.log(`${config.id}: ${proof.status} (${config.summaryLabel})`)
  } else {
    console.error(`${config.id}: ${proof.status} (${issues.length} issue(s))`)
    for (const issue of issues) console.error(`- [${issue.code}] ${issue.message}`)
    for (const test of negativeSelfTests.filter((item) => !item.passed)) {
      console.error(`- [NEGATIVE_SELF_TEST_FAILED] ${test.reason}`)
    }
  }

  process.exit(passed ? 0 : 1)
}
