/**
 * 外部帳號連結的資料庫整合測試（RES-040 §5 · EXTID-001）。
 *
 * 真的寫進本機拋棄式資料庫再讀出來；Supabase 那一頭用假的 identity。
 * 護欄與 check-line-identity 相同：三個環境變數同時到齊、只接受本機目標、
 * 而且不能與執行期的資料庫是同一個。
 *
 *   OPERATING_PROOF_DATABASE_URL=postgresql://postgres@127.0.0.1:5544/operating_proof pnpm ops:proof:migrate
 *   OPERATING_PROOF_DATABASE_URL=postgresql://postgres@127.0.0.1:5544/operating_proof \
 *   PERSONAL_OS_OPERATING_PROOF_ALLOW_WRITES=1 \
 *   PERSONAL_OS_OPERATING_PROOF_CONFIRM=I_UNDERSTAND_THIS_WRITES_TEST_DATA \
 *   pnpm ops:external-identity:proof
 */
import "./load-local-env"

import { randomUUID } from "node:crypto"

const CONFIRMATION_TEXT = "I_UNDERSTAND_THIS_WRITES_TEST_DATA"
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "::1"]

function resolveTarget(): string {
  const reasons: string[] = []
  const url = process.env.OPERATING_PROOF_DATABASE_URL
  if (!url) reasons.push("OPERATING_PROOF_DATABASE_URL is missing.")
  if (process.env.PERSONAL_OS_OPERATING_PROOF_ALLOW_WRITES !== "1") reasons.push("PERSONAL_OS_OPERATING_PROOF_ALLOW_WRITES=1 is missing.")
  if (process.env.PERSONAL_OS_OPERATING_PROOF_CONFIRM !== CONFIRMATION_TEXT) reasons.push(`PERSONAL_OS_OPERATING_PROOF_CONFIRM=${CONFIRMATION_TEXT} is missing.`)
  const identity = (value: string | undefined) => {
    if (!value) return null
    try {
      const parsed = new URL(value)
      return `${parsed.hostname}${parsed.pathname}`
    } catch {
      return null
    }
  }
  if (url) {
    let host = ""
    try {
      host = new URL(url).hostname
    } catch {
      reasons.push("OPERATING_PROOF_DATABASE_URL is not a valid URL.")
    }
    // 這支會清空 external_identities，所以只接受本機，沒有「可拋棄的遠端」這個選項。
    if (host && !LOCAL_HOSTS.includes(host)) reasons.push(`target host "${host}" is not local.`)
    for (const name of ["DATABASE_URL", "DIRECT_URL", "DIRECT_DATABASE_URL"]) {
      if (identity(process.env[name]) === identity(url)) reasons.push(`OPERATING_PROOF_DATABASE_URL points at the same database as ${name}.`)
    }
  }
  if (reasons.length) {
    console.error("external identity proof refused to run:\n" + reasons.map((r) => "  - " + r).join("\n"))
    process.exit(1)
  }
  return url as string
}

const target = resolveTarget()
process.env.DATABASE_URL = target
process.env.DIRECT_DATABASE_URL = target
process.env.DIRECT_URL = target

let pass = 0
let fail = 0
function check(label: string, ok: unknown, detail?: unknown) {
  if (ok) pass++
  else fail++
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok || detail === undefined ? "" : "   → " + (typeof detail === "string" ? detail : JSON.stringify(detail))}`)
}

async function main() {
  const { db } = await import("../src/lib/db")
  const svc = await import("../src/lib/services/external-identity.service")
  const contract = await import("../src/lib/auth/external-identity-contract")

  await db.externalIdentity.deleteMany({})

  const authA = randomUUID()
  const a = await db.profile.upsert({ where: { email: "ext-proof-a@example.test" }, create: { email: "ext-proof-a@example.test", authUserId: authA }, update: { authUserId: authA }, select: { id: true } })
  const b = await db.profile.upsert({ where: { email: "ext-proof-b@example.test" }, create: { email: "ext-proof-b@example.test", authUserId: null }, update: { authUserId: null }, select: { id: true } })

  check("用 Auth UID 找得到 Profile", (await svc.findProfileIdByAuthUserId(authA)) === a.id)
  check("沒有 Auth UID 的 Profile 不會被找到（不退回 email）", (await svc.findProfileIdByAuthUserId(randomUUID())) === null && (await svc.findProfileIdByAuthUserId(null)) === null)

  const discord1 = { provider: "discord" as const, subject: "81234", authIdentityId: randomUUID(), displayName: "小明" }
  const discord2 = { provider: "discord" as const, subject: "99999", authIdentityId: randomUUID(), displayName: "小明分身" }

  check("A 連結 Discord", (await svc.recordExternalLink(a.id, discord1)).ok)
  let linked = await svc.listLinkedExternalIdentities(a.id)
  check("A 的已連結清單有 Discord", linked.length === 1 && linked[0].subject === "81234" && linked[0].displayName === "小明", linked)
  check("重複連結同一個帳號是冪等的", (await svc.recordExternalLink(a.id, discord1)).ok && (await db.externalIdentity.count()) === 1)

  const conflict = await svc.recordExternalLink(b.id, discord1)
  check("B 想連結 A 已連結的 Discord → conflict", !conflict.ok && conflict.reason === "conflict", conflict)
  check("conflict 不動 A 的資料", (await svc.listLinkedExternalIdentities(a.id))[0]?.subject === "81234")

  check("A 換成另一個 Discord 帳號", (await svc.recordExternalLink(a.id, discord2)).ok)
  linked = await svc.listLinkedExternalIdentities(a.id)
  check("A 一個平台只留一列，subject 換成新的", linked.length === 1 && linked[0].subject === "99999" && (await db.externalIdentity.count({ where: { profileId: a.id } })) === 1, linked)
  check("舊的 Discord 帳號釋出，B 可以連結", (await svc.recordExternalLink(b.id, discord1)).ok)

  // callback 的判斷用資料庫裡的記錄
  const identitiesA = [
    { id: "a-email", provider: "email", identity_data: {} },
    { id: "99999", identity_id: discord2.authIdentityId, provider: "discord", identity_data: {} },
  ]
  const allowed = contract.decideExternalCallback({ linkProvider: null, viaProvider: "discord", identities: identitiesA, hasProfile: true, recorded: await svc.listLinkedExternalIdentities(a.id) })
  check("A 用已連結的 Discord 登入 → 放行", allowed.kind === "continue", allowed)

  await svc.markExternalUnlinked(a.id, "discord")
  const afterUnlink = await db.externalIdentity.findFirst({ where: { profileId: a.id, provider: "discord" } })
  check("解除連結：列還在、狀態 unlinked、有時間", afterUnlink?.status === "unlinked" && afterUnlink.unlinkedAt instanceof Date, afterUnlink)
  check("解除後不在已連結清單", (await svc.listLinkedExternalIdentities(a.id)).length === 0)
  const refused = contract.decideExternalCallback({ linkProvider: null, viaProvider: "discord", identities: identitiesA, hasProfile: true, recorded: await svc.listLinkedExternalIdentities(a.id) })
  check("解除後再用 Discord 登入 → 拒絕", refused.kind === "refuse", refused)

  // B 已經有一列 discord（81234）；改連 99999 會把 A 那列 unlinked 的清掉，B 的列改成 99999
  const reuse = await svc.recordExternalLink(b.id, discord2)
  const bRows = await db.externalIdentity.findMany({ where: { provider: "discord" }, select: { profileId: true, subject: true, status: true } })
  check("A 解除的帳號可被重新使用（舊列清掉、不撞 unique）", reuse.ok && bRows.length === 1 && bRows[0].profileId === b.id && bRows[0].subject === "99999", bRows)

  await db.externalIdentity.deleteMany({})
  await db.profile.deleteMany({ where: { email: { in: ["ext-proof-a@example.test", "ext-proof-b@example.test"] } } })
  await db.$disconnect()

  console.log(`\n${pass}/${pass + fail} passed`)
  if (fail) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
