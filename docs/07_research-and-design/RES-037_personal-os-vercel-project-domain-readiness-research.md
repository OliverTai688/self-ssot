# Personal OS Vercel Project And Domain Readiness Research

**Document ID:** `RES-037`

**Date:** 2026-09-01

**Task:** `DEPLOY-004-PERSONAL-OS-VERCEL-PROJECT-DOMAIN-READINESS`

**Status:** Implementation-ready; provider mutation remains separately approval-gated

---

## 1. Problem

The target deployment entry is known (`www.person.yzedtech.com`), but Loop 247 found no DNS A/CNAME answer, no reachable HTTP entry, no Personal OS project/domain in the connected Vercel account, and no `.vercel/project.json` in the release worktree. Existing launch proof therefore compresses several different blockers into a generic deployment-marker absence.

The immediate need is not a production deployment. It is a deterministic, no-secret way to distinguish project absence, local unlink, domain assignment, DNS, deployment/commit, launch env and Auth evidence so the owner can approve the next provider mutation with an exact scope and rollback.

## 2. Requirement Understanding

- Actor/job clarity: 20/20 — owner/operator needs one deployment-target truth packet.
- Local evidence fit: 20/20 — exact hostname, provider snapshot, launch/Auth packets and local link path are known.
- Data/API boundary: 19/20 — only sanitized booleans and safe status labels are required.
- Provider/reference confidence: 14/15 — official project/domain/DNS/link commands and order are documented.
- Risk/approval boundary: 15/15 — every project/domain/DNS/env/deploy write remains a separate approval.
- Acceptance/verification: 10/10 — blocker taxonomy, fail-closed fixtures, no-secret output and stop conditions are explicit.

Total: 98/100, High. No page-level UI task is involved.

## 3. Three Research Rounds

### Round 1 — Local And Provider Fit

Selected:

- exact hostname only; no guessed variants;
- current local project-link presence as a boolean;
- a sanitized provider packet with connector/project/domain/deployment/commit booleans;
- current launch/Auth proof packets without raw values.

Rejected:

- treating the unrelated connected Vercel project as Personal OS;
- storing team/project/deployment IDs or raw provider payloads;
- considering a local production build or disposable DB proof equivalent to deployment evidence.

### Round 2 — Official Provider Sequence

Vercel's official flow assigns a custom domain to a project, then inspects/verifies the expected DNS configuration. Local CLI operations require a project link or explicit project/org targeting, and project environment proof belongs to the linked target.

Selected sequence:

1. Personal OS project exists.
2. Release worktree is linked to that project.
3. Exact domain is assigned to it.
4. Exact DNS resolves and passes provider verification.
5. A separately approved private deployment exists with a known tested commit.
6. Launch env and signed-in Auth/Profile evidence pass on that target.

Sources:

- [Vercel custom-domain setup](https://vercel.com/docs/domains/set-up-custom-domain)
- [Vercel domains CLI](https://vercel.com/docs/cli/domains)
- [Vercel CLI](https://vercel.com/docs/cli)
- [Vercel environment variables](https://vercel.com/docs/cli/env)

Rejected:

- adding DNS before the target project/domain relationship is known;
- `--force` reassignment;
- writing `.vercel` metadata, env files or tokens during a readiness check;
- deploying to discover which project should own the domain.

### Round 3 — Risk, Approval And Acceptance Split

Selected:

- one read-only checker with ordered blocker IDs and 10 fail-closed classification fixtures;
- actual DNS lookup only for the exact hostname;
- safe provider/link/launch/Auth booleans only;
- two staged approval requests: project/domain/DNS setup, then private deployment/env proof;
- stop and rollback text attached to each request.

Rejected:

- a single implicit blanket approval;
- secret entry through CLI prompts;
- provider mutation inside the checker;
- A8, Gate A or L1 claims before same-target commit/env/Auth/browser proof.

## 4. Selected Implementation Pattern

`scripts/check-personal-os-vercel-target-readiness.mjs` will:

- accept only `www.person.yzedtech.com`;
- read one sanitized provider packet, current launch/Auth packets and local link presence;
- perform read-only A/CNAME lookup;
- classify `provider_evidence_missing`, `project_missing`, `project_unlinked`, `domain_unassigned`, `dns_unresolved`, `deployment_missing`, `deployed_commit_unknown`, `environment_proof_missing`, `auth_status_unreachable`, or `ready`;
- expose all ordered blockers, the first blocker, exact next action, staged approval requests and safety flags;
- run 10 deterministic classification self-tests;
- write no provider IDs, URLs containing credentials, secrets, raw env/provider bodies, cookies, claims, Profile identifiers or deployment logs.

## 5. Executable Task Shape

Scope:

- checker, package command, current evidence packet, acceptance/task/state/report updates.

Acceptance:

- 10/10 classification self-tests;
- exact target current result is `project_missing` with downstream unlink/domain/DNS/deployment/env/Auth blockers visible;
- output no-secret scan passes;
- product/provider mutation flags remain false.

Verification:

- `node --check scripts/check-personal-os-vercel-target-readiness.mjs`;
- current exact-host run and JSON assertions;
- wrong-host refusal;
- malformed/secret-bearing provider packet refusal;
- TypeScript, Prisma validate/generate and `git diff --check`.

Stop conditions:

- stop if evidence requires raw provider IDs/secrets;
- stop before project/domain/DNS/env/deploy/Auth/provider mutation;
- stop before claiming `DEPLOY-002`, A8, Gate A or formal L1.

## 6. Result

The implementation can make the deployment blocker smaller and auditable without changing any external state. The next external action will remain a staged Product Owner approval, not an inferred consequence of running the development loop.
