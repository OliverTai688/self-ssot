# Loop 249 Personal OS Vercel Project, Domain And DNS Setup

**Document ID:** `RPT-081`

**Date:** 2026-09-01

**Selected task:** `DEPLOY-005-PERSONAL-OS-VERCEL-PROJECT-DOMAIN-SETUP`

**Status:** Completed approved project/link/domain/DNS setup; current release deployment and environment proof remain separately gated

---

## 1. Outcome

The exact Product Owner approval `APPROVE_DEPLOY_004_PERSONAL_OS_PROJECT_DOMAIN_DNS_SETUP` was applied only to the approved target `www.person.yzedtech.com`.

Read-only inspection corrected the Loop 248 provider inference: the existing Vercel project `self-ssot` is connected to the same GitHub repository as this release worktree, so it is the dedicated Personal OS project. No duplicate project was created and no unrelated project was repurposed.

The release worktree now has a Git-ignored, parseable `.vercel/project.json` link. The exact hostname is assigned to the identified Vercel project. Cloudflare had no pre-existing record for that exact name; one provider-required CNAME was added with Proxy disabled and automatic TTL. Vercel now reports `Valid Configuration`, public DNS returns one CNAME plus two Vercel A answers, and HTTPS returns 200 with a valid certificate.

This completion does not satisfy Gate A A8. The custom hostname currently aliases the project's existing Production deployment, whose Git commit is `463c6a15f7c95f28c334b61d139748e9ee554bb0`; it is not the tested release checkpoint `44610eae5826e5431677094a10f1e2c956f94924`. No deployment, promotion, environment-secret change, Auth/provider change, database action or schema/migration apply was performed.

## 2. Approved Actions And Boundaries

Completed:

- identified the existing repository-matching Vercel project;
- linked only the dedicated release worktree using a Git-ignored local project file;
- assigned only `www.person.yzedtech.com` to Production;
- captured the prior exact DNS state as absent;
- added exactly one Vercel-required CNAME with Cloudflare Proxy disabled;
- verified provider configuration, public DNS, TLS and HTTP reachability;
- recorded a reversible rollback sequence.

Not performed:

- new deployment, redeploy, promotion or alias to the current release checkpoint;
- environment-variable read/write or secret transmission;
- Supabase, database, R2, Gmail, LINE, Drive or Auth provider activation;
- permission, public-route, application UI, BFF, schema or migration change;
- Gate A/B/C, formal L1 or human-acceptance claim.

The exact hostname becoming publicly reachable is the direct and expected consequence of the expressly approved domain/DNS assignment. No other hostname, application permission, public route or deployment target was expanded.

## 3. Verification

| Check | Result |
|---|---|
| Vercel project/repository match | PASS; existing `self-ssot` matches the release worktree remote |
| Duplicate or forced reassignment | PASS; neither occurred |
| Local release link | PASS; parseable, required ID fields present, Git ignored |
| Prior exact DNS state | PASS; no existing `www.person.yzedtech.com` record |
| Cloudflare record | PASS; CNAME, DNS-only, automatic TTL, no replacement/deletion |
| Public DNS | PASS; CNAME count 1, A count 2 |
| Vercel domain status | PASS; `Valid Configuration`, Production |
| HTTPS | PASS; status 200, certificate verification 0 |
| Current deployment relationship | BLOCKED for release proof; existing Production commit differs from release checkpoint |
| `pnpm deploy:target-readiness:check` | PASS; project/domain/DNS ready, primary status `deployed_commit_unknown` for current-release proof |
| `pnpm gate:all:check -- --allow-incomplete` | PASS truthful incomplete; all 20 criteria remain blocked |

The checker label `deployed_commit_unknown` means the current tested release checkpoint is not established at the target. Provider inspection additionally proves that the presently served deployment is an older Git commit.

## 4. Rollback

The pre-change exact DNS state was absent and the Vercel project pre-existed. If rollback is required:

1. remove only `www.person.yzedtech.com` from the identified Vercel project;
2. delete only the new exact-host Cloudflare CNAME;
3. verify the exact hostname no longer resolves.

No prior record needs restoration. Rollback was captured but not executed because all exact-scope checks passed.

## 5. Gate Truth And Next Approval

Formal launch remains `L0_LOCAL_PROTOTYPE`; Manual Ops remains `M1_MANUAL_OPS_READY`; conditional product maturity remains `C3_ARCHITECTURE_GATE_READY`. Gate A, Gate B and Gate C remain `NOT_ACHIEVED`, Gmail remains `NOT_TRIGGERED`, and human acceptance remains false.

The shortest next deployment task is `DEPLOY-002`: deploy the exact release checkpoint to the identified target, configure only the reviewed target-scoped launch environment, then collect no-secret deployment/Auth/route evidence. It requires the separate exact token:

`APPROVE_DEPLOY_002_PERSONAL_OS_PRIVATE_DEPLOYMENT_ENV_PROOF`

That later approval must still stop before migrations, seed, configured database writes, Auth/permission final writes, public-route expansion beyond the exact approved target, or any Gate claim unsupported by same-target runtime evidence.
