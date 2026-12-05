/**
 * ?@ 請求的可見度：資料庫三席位交叉實測（ECO-2d，operating-private-objects.ts 的 classifyRequestScope）。
 *
 * 只對本機拋棄式 Postgres 跑（DATABASE_URL 不是 127.0.0.1／localhost 就拒絕）。
 * 目前只有兩個席位（yz、lily；共用帳號算 yz），兩人之間的請求兩人都是當事人。第三人用一個沒有席位的
 * profile 代表「之後加入的第三個席位」（Gate B 團隊試行）。
 * 種：yz 私人日誌那一行發給 lily 的請求（含回覆）、lily 在公司日誌那一行問 yz 的決策卡、
 * yz 在私人日誌那一行發給 lily 的通知。然後 yz、lily、第三人分別讀 store 與 AI 語料（含共享對話）。
 *
 *   DATABASE_URL=postgresql://postgres@127.0.0.1:5548/req_proof \
 *   NODE_OPTIONS='--conditions react-server' pnpm exec tsx scripts/verify-request-scope.mts
 */
const url = process.env.DATABASE_URL ?? ""
const host = (() => {
  try {
    return new URL(url).hostname
  } catch {
    return ""
  }
})()
if (host !== "127.0.0.1" && host !== "localhost") {
  console.error("拒絕執行：DATABASE_URL 必須指向本機拋棄式資料庫（目前是 " + (host || "未設定") + "）。")
  process.exit(2)
}

const YZ = "owner.req@example.test"
const LILY = "lily.req@example.test"
const THIRD = "third.req@example.test"
process.env.YUANZHAN_SEATS = `${YZ}:yz,${LILY}:lily`

const { db } = await import("../src/lib/db")
const { loadOperatingStore } = await import("../src/lib/services/operating-store.service")
const { loadJournalCorpus } = await import("../src/lib/ai/journal-ai/corpus-loader")

let checks = 0
let failed = 0
function check(name: string, condition: boolean, detail = "") {
  checks += 1
  if (condition) return console.log(`PASS  ${name}`)
  failed += 1
  console.error(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`)
}

const D = "2026-12-05"
const date = (d: string) => new Date(`${d}T00:00:00.000Z`)
const p = (id: string, text: string) => ({ id, t: "p", ind: 0, text })

const yz = await db.profile.upsert({ where: { email: YZ }, create: { email: YZ, fullName: "Owner Req" }, update: {} })
const lily = await db.profile.upsert({ where: { email: LILY }, create: { email: LILY, fullName: "Lily Req" }, update: {} })
const third = await db.profile.upsert({ where: { email: THIRD }, create: { email: THIRD, fullName: "Third Req" }, update: {} })
const ws = await db.workspace.upsert({
  where: { slug: "yzedtech" },
  create: { slug: "yzedtech", name: "Proof", type: "TEAM", createdByProfileId: yz.id },
  update: {},
})
const workspaceId = ws.id
await db.operatingJournalEntry.deleteMany({ where: { workspaceId } })
await db.operatingRequest.deleteMany({ where: { workspaceId } })

await db.operatingJournalEntry.createMany({
  data: [
    { workspaceId, authorId: yz.id, onDate: date(D), visibility: "private", title: D, blocks: [p("yp1", "私下想問 lily 薪資調整"), p("yp2", "順便通知 lily")] },
    { workspaceId, authorId: lily.id, onDate: date(D), visibility: "company", title: D, blocks: [p("lc1", "展場選 A 還是 B？")] },
  ],
})
await db.operatingRequest.createMany({
  data: [
    { workspaceId, workbenchRef: "REQ-PRIV", fromKey: "yz", toKey: "lily", onDate: date(D), blockId: "yp1", text: "PRIVATE-REQ-SECRET", kind: "ask", sentAt: new Date(), payload: { replies: [{ w: "lily", x: "PRIVATE-REPLY-SECRET", ts: "12/05 10:00" }], options: [] } },
    { workspaceId, workbenchRef: "REQ-CO", fromKey: "lily", toKey: "yz", onDate: date(D), blockId: "lc1", text: "COMPANY-REQ-OK", kind: "decision", sentAt: new Date(), payload: { options: ["A", "B"], replies: [], choice: "A" } },
    { workspaceId, workbenchRef: "REQ-NOTE", fromKey: "yz", toKey: "lily", onDate: date(D), blockId: "yp2", text: "NOTICE-PRIVATE", kind: "notice", sentAt: new Date(), payload: {} },
  ],
})

const text = (v: unknown) => JSON.stringify(v)
const PRIV = ["PRIVATE-REQ-SECRET", "PRIVATE-REPLY-SECRET"]
const has = (blob: string, xs: string[]) => xs.every((x) => blob.includes(x))
const none = (blob: string, xs: string[]) => xs.every((x) => !blob.includes(x))

// ---- store ----
const thirdStore = text(await loadOperatingStore(workspaceId, third.id))
const lilyStore = text(await loadOperatingStore(workspaceId, lily.id))
const yzStore = text(await loadOperatingStore(workspaceId, yz.id))
check("第三人的 store：沒有 yz 與 lily 的私人往來（請求、回覆、通知）", none(thirdStore, [...PRIV, "NOTICE-PRIVATE"]))
check("第三人的 store：有公司日誌那一行上的決策卡", thirdStore.includes("COMPANY-REQ-OK"))
check("lily 的 store：有 yz 私下問她的請求、自己的回覆與通知", has(lilyStore, [...PRIV, "NOTICE-PRIVATE"]))
check("yz 的 store：自己發的私人請求與通知、公司決策卡都在", has(yzStore, [...PRIV, "NOTICE-PRIVATE", "COMPANY-REQ-OK"]))
check("store 的請求帶 scope", thirdStore.includes('"scope":"company"') && lilyStore.includes('"scope":"personal"'))

// ---- AI 語料 ----
const thirdCorpus = text(await loadJournalCorpus({ workspaceId, viewerProfileId: third.id, viewerKey: "third", today: D }))
const lilyCorpus = text(await loadJournalCorpus({ workspaceId, viewerProfileId: lily.id, viewerKey: "lily", today: D }))
const yzShared = text(await loadJournalCorpus({ workspaceId, viewerProfileId: yz.id, viewerKey: "yz", companyOnly: true, today: D }))
check("第三人問 AI：讀不到別人的私人往來", none(thirdCorpus, [...PRIV, "NOTICE-PRIVATE"]))
check("第三人問 AI：讀得到公司那一行上的決策卡（request:REQ-CO）", thirdCorpus.includes('"ty":"request","rid":"REQ-CO"'))
check("lily 問 AI：讀得到 yz 私下問她的請求與回覆", has(lilyCorpus, PRIV) && lilyCorpus.includes('"rid":"REQ-PRIV"'))
check("yz 在共享對話問：只有公司那一行上的請求，連自己發的私人請求也不帶", none(yzShared, [...PRIV, "NOTICE-PRIVATE"]) && yzShared.includes("COMPANY-REQ-OK"))

console.log(`\n${checks - failed}/${checks} PASS`)
await db.$disconnect()
process.exit(failed ? 1 : 0)
