/**
 * 私人日誌裡誕生的文件物件：資料庫兩席位交叉實測（operating-private-objects.ts）。
 *
 * 只對本機拋棄式 Postgres 跑（DATABASE_URL 不是 127.0.0.1／localhost 就拒絕）。
 * 種一份最小資料：yz（負責人）的私人日誌召喚了一份會議紀錄、會議紀錄裡又開了議題，
 * lily（成員）的私人日誌召喚了一個議題，另有團隊日誌的公司會議紀錄、公司層級交易。
 * 然後用兩個席位分別讀 store 與 AI 語料（含共享對話 companyOnly），斷言誰看得到什麼。
 *
 * 種的列 visibility 都是空的（＝舊資料），先驗讀取端的推導；再跑 CAI-PRIV-2 migration 的回填 SQL，
 * 驗回填結果、刪掉私人日誌那一行之後仍不外洩（孤兒），以及寫入端照 space 存 visibility。
 *
 *   DATABASE_URL=postgresql://postgres@127.0.0.1:5547/pdo_proof \
 *   NODE_OPTIONS='--conditions react-server' pnpm exec tsx scripts/verify-private-doc-objects.mts [--seed-only]
 *
 * --seed-only 只種資料，給路由／頁面 HTML 實測用（dev server 指向同一個資料庫）。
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

const YZ = "owner.proof@example.test"
const LILY = "lily.proof@example.test"
process.env.YUANZHAN_SEATS = `${YZ}:yz,${LILY}:lily`

const { db } = await import("../src/lib/db")
const { loadOperatingStore, loadPrivateDocObjectOwners } = await import("../src/lib/services/operating-store.service")
const { loadJournalCorpus } = await import("../src/lib/ai/journal-ai/corpus-loader")
const { applyOperatingCommands, readOperatingVersion } = await import("../src/lib/services/operating-commands.service")
const fs = await import("node:fs")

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
const obj = (rid: string, id: string) => ({ id, t: "obj", ind: 0, obj: { ty: "doc_object", rid } })
const p = (id: string, text: string) => ({ id, t: "p", ind: 0, text })

async function seed() {
  const yz = await db.profile.upsert({ where: { email: YZ }, create: { email: YZ, fullName: "Owner Proof" }, update: {} })
  const lily = await db.profile.upsert({ where: { email: LILY }, create: { email: LILY, fullName: "Lily Proof" }, update: {} })
  const ws = await db.workspace.upsert({
    where: { slug: "yzedtech" },
    create: { slug: "yzedtech", name: "Proof", type: "TEAM", createdByProfileId: yz.id },
    update: {},
  })
  const workspaceId = ws.id
  // 重跑時從乾淨開始
  await db.operatingJournalEntry.deleteMany({ where: { workspaceId } })
  await db.operatingDocObject.deleteMany({ where: { workspaceId } })
  await db.operatingComment.deleteMany({ where: { workspaceId } })
  await db.operatingTodayIssue.deleteMany({ where: { workspaceId } })
  await db.operatingTransaction.deleteMany({ where: { workspaceId } })

  await db.operatingJournalEntry.createMany({
    data: [
      { workspaceId, authorId: yz.id, onDate: date(D), visibility: "private", title: D, blocks: [p("yp1", "YZ-PRIVATE-LINE"), obj("MEETING-JRNL-000001-20261205", "yp2")] },
      { workspaceId, authorId: yz.id, onDate: date(D), visibility: "company", title: D, blocks: [p("yc1", "公司日誌"), obj("MEETING-JRNL-000003-20261205", "yc2")] },
      { workspaceId, authorId: lily.id, onDate: date(D), visibility: "private", title: D, blocks: [p("lp1", "LILY-PRIVATE-LINE"), obj("AGENDA-JRNL-000004-20261205", "lp2")] },
    ],
  })
  const doc = (ref: string, kind: string, author: string, title: string, blocks: Array<Record<string, unknown>>) => ({
    workspaceId, workbenchRef: ref, kind, subKind: kind, title, onDate: date(D), authorKey: author,
    payload: JSON.parse(JSON.stringify({ collapsed: false, secs: [{ title: "內容", blocks }] })) as Record<string, string>,
  })
  await db.operatingDocObject.createMany({
    data: [
      doc("MEETING-JRNL-000001-20261205", "meeting", "yz", "YZ-PRIVATE-MEETING", [p("mp1", "PRIVATE-MEETING-SECRET"), obj("AGENDA-JRNL-000002-20261205", "mp2")]),
      doc("AGENDA-JRNL-000002-20261205", "agenda", "yz", "YZ-PRIVATE-AGENDA", [p("ap1", "PRIVATE-AGENDA-SECRET")]),
      doc("MEETING-JRNL-000003-20261205", "meeting", "yz", "COMPANY-MEETING", [p("mc1", "COMPANY-MEETING-OK")]),
      doc("AGENDA-JRNL-000004-20261205", "agenda", "lily", "LILY-PRIVATE-AGENDA", [p("al1", "LILY-PRIVATE-SECRET")]),
    ],
  })
  await db.operatingComment.createMany({
    data: [
      { workspaceId, authorId: yz.id, authorKey: "yz", workbenchRef: "CMT-1", targetType: "object", targetRef: "MEETING-JRNL-000001-20261205", body: "COMMENT-ON-PRIVATE" },
      { workspaceId, authorId: yz.id, authorKey: "yz", workbenchRef: "CMT-2", targetType: "line", targetRef: D, body: "LINECOMMENT-PRIVATE", meta: { blockId: "mp1", day: D, lineAuthor: "yz" } },
      { workspaceId, authorId: lily.id, authorKey: "lily", workbenchRef: "CMT-3", targetType: "object", targetRef: "MEETING-JRNL-000003-20261205", body: "COMMENT-ON-COMPANY" },
    ],
  })
  await db.operatingTodayIssue.createMany({
    data: [
      { workspaceId, workbenchRef: "TDY-1", authorId: yz.id, authorKey: "yz", onDate: date(D), blockId: "yp1", text: "TODAY-FROM-PRIVATE" },
      { workspaceId, workbenchRef: "TDY-2", authorId: yz.id, authorKey: "yz", onDate: date(D), blockId: "yc1", text: "TODAY-FROM-COMPANY" },
    ],
  })
  await db.operatingTransaction.createMany({
    data: [{ workspaceId, workbenchRef: "TXN-1", onDate: date(D), title: "TXN-COMPANY-LEVEL", amount: -5000 }],
  })
  return { workspaceId, yz, lily }
}

const { workspaceId, yz, lily } = await seed()
if (process.argv.includes("--seed-only")) {
  console.log(`seeded workspace ${workspaceId}`)
  await db.$disconnect()
  process.exit(0)
}

const text = (v: unknown) => JSON.stringify(v)
const SECRETS_YZ = ["PRIVATE-MEETING-SECRET", "PRIVATE-AGENDA-SECRET", "YZ-PRIVATE-MEETING", "COMMENT-ON-PRIVATE", "LINECOMMENT-PRIVATE", "TODAY-FROM-PRIVATE"]
const leaks = (blob: string, secrets: string[]) => secrets.filter((s) => blob.includes(s))

// ---- store ----
const lilyStore = text(await loadOperatingStore(workspaceId, lily.id))
const yzStore = text(await loadOperatingStore(workspaceId, yz.id))
check("lily 的 store 沒有 yz 私人誕生的物件、留言、今日議題", leaks(lilyStore, SECRETS_YZ).length === 0, leaks(lilyStore, SECRETS_YZ).join(","))
check("lily 的 store 有公司會議紀錄與它的留言", lilyStore.includes("COMPANY-MEETING-OK") && lilyStore.includes("COMMENT-ON-COMPANY") && lilyStore.includes("TODAY-FROM-COMPANY"))
check("lily 的 store 有自己的私人議題", lilyStore.includes("LILY-PRIVATE-SECRET"))
check("lily 的 store 沒有公司層級交易", !lilyStore.includes("TXN-COMPANY-LEVEL"))
check("yz 的 store 有自己私人誕生的物件與留言", leaks(yzStore, SECRETS_YZ).length === SECRETS_YZ.length, SECRETS_YZ.filter((s) => !yzStore.includes(s)).join(","))
check("yz（負責人）的 store 沒有 lily 的私人議題", !yzStore.includes("LILY-PRIVATE-SECRET"))
check("兩邊的續號下限都算上看不到的物件", lilyStore.includes('"docRefFloor":4') && yzStore.includes('"docRefFloor":4'))

// ---- AI 語料 ----
const lilyCorpus = text(await loadJournalCorpus({ workspaceId, viewerProfileId: lily.id, viewerKey: "lily", today: D }))
const lilyShared = text(await loadJournalCorpus({ workspaceId, viewerProfileId: lily.id, viewerKey: "lily", companyOnly: true, today: D }))
const yzCorpus = text(await loadJournalCorpus({ workspaceId, viewerProfileId: yz.id, viewerKey: "yz", today: D }))
const yzShared = text(await loadJournalCorpus({ workspaceId, viewerProfileId: yz.id, viewerKey: "yz", companyOnly: true, today: D }))
check("lily 問 AI：語料沒有 yz 的私人物件", leaks(lilyCorpus, SECRETS_YZ).length === 0, leaks(lilyCorpus, SECRETS_YZ).join(","))
check("lily 在共享對話問：語料沒有 yz 的私人物件，也沒有自己的", leaks(lilyShared, [...SECRETS_YZ, "LILY-PRIVATE-SECRET", "LILY-PRIVATE-LINE"]).length === 0)
check("yz 自己問：語料有自己私人誕生的物件", yzCorpus.includes("PRIVATE-MEETING-SECRET") && yzCorpus.includes("PRIVATE-AGENDA-SECRET"))
check("yz 自己問：語料有公司層級交易", yzCorpus.includes("TXN-COMPANY-LEVEL"))
check("yz 在共享對話問：語料沒有自己的私人物件與私人日誌", leaks(yzShared, [...SECRETS_YZ, "YZ-PRIVATE-LINE"]).length === 0, leaks(yzShared, SECRETS_YZ).join(","))
check("yz 在共享對話問：語料沒有交易", !yzShared.includes("TXN-COMPANY-LEVEL"))
check("共享對話仍有公司會議紀錄", yzShared.includes("COMPANY-MEETING-OK") && lilyShared.includes("COMPANY-MEETING-OK"))

// ---- 分享前清單用的判斷 ----
const owners = await loadPrivateDocObjectOwners(workspaceId)
check(
  "分享前清單認得私人誕生的物件",
  owners.get("MEETING-JRNL-000001-20261205") === "yz" && owners.get("AGENDA-JRNL-000002-20261205") === "yz" && owners.get("AGENDA-JRNL-000004-20261205") === "lily" && !owners.has("MEETING-JRNL-000003-20261205"),
  text([...owners]),
)

// ---- CAI-PRIV-2：回填 SQL ----
const migration = fs.readFileSync("prisma/migrations/20261205160000_doc_object_visibility/migration.sql", "utf8")
const backfill = migration.slice(migration.indexOf("WITH RECURSIVE"))
await db.operatingDocObject.updateMany({ where: { workspaceId }, data: { visibility: null } })
await db.$executeRawUnsafe(backfill)
const vis = Object.fromEntries(
  (await db.operatingDocObject.findMany({ where: { workspaceId }, select: { workbenchRef: true, visibility: true } })).map((r) => [r.workbenchRef, r.visibility]),
)
check(
  "回填：私人誕生的三個存成 private，公司會議紀錄維持空值",
  vis["MEETING-JRNL-000001-20261205"] === "private" && vis["AGENDA-JRNL-000002-20261205"] === "private" && vis["AGENDA-JRNL-000004-20261205"] === "private" && vis["MEETING-JRNL-000003-20261205"] === null,
  text(vis),
)
await db.$executeRawUnsafe(backfill)
check("回填重跑結果不變", (await db.operatingDocObject.count({ where: { workspaceId, visibility: "private" } })) === 3)

// ---- 孤兒：yz 在私人日誌刪掉召喚那一行 ----
await db.operatingJournalEntry.updateMany({
  where: { workspaceId, authorId: yz.id, visibility: "private" },
  data: { blocks: [p("yp1", "YZ-PRIVATE-LINE")] },
})
const lilyAfterDelete = text(await loadOperatingStore(workspaceId, lily.id))
check("刪掉那一行之後，lily 仍看不到 yz 的私人會議紀錄與議題", !lilyAfterDelete.includes("PRIVATE-MEETING-SECRET") && !lilyAfterDelete.includes("PRIVATE-AGENDA-SECRET"))
const lilySharedAfter = text(await loadJournalCorpus({ workspaceId, viewerProfileId: lily.id, viewerKey: "lily", companyOnly: true, today: D }))
check("刪掉那一行之後，共享對話語料仍沒有", !lilySharedAfter.includes("PRIVATE-MEETING-SECRET"))
const yzAfter = (await loadOperatingStore(workspaceId, yz.id)) as { docObjects: Array<{ id: string; space: string }> }
check("yz 的工作台拿到生效的空間（私人＝personal、公司＝team）",
  yzAfter.docObjects.find((d) => d.id === "MEETING-JRNL-000001-20261205")?.space === "personal" &&
  yzAfter.docObjects.find((d) => d.id === "MEETING-JRNL-000003-20261205")?.space === "team")

// ---- 寫入端 ----
const lilyUser = { id: lily.id, email: lily.email, role: "CLIENT" as const }
const lilySeat = { email: LILY, actor: "lily" as const, role: "member" as const, canSwitchActor: false }
const sec = (text: string) => [{ title: "內容", blocks: [p("n-" + text, text)] }]
let version = await readOperatingVersion()
const created = await applyOperatingCommands(lilyUser, lilySeat, version, [
  {
    clientRef: "cai-priv-2-create-" + Date.now(),
    op: "create",
    ent: "日誌物件",
    label: "MEETING-JRNL-000005-20261205",
    changes: [
      { collection: "docObjects", id: "MEETING-JRNL-000005-20261205", op: "create", after: { id: "MEETING-JRNL-000005-20261205", type: "meeting", subType: "meeting", title: "LILY-NEW", day: D, author: "lily", space: "personal", secs: sec("LILY-NEW-PRIVATE") } },
    ],
  },
])
const newRow = await db.operatingDocObject.findFirst({ where: { workspaceId, workbenchRef: "MEETING-JRNL-000005-20261205" }, select: { visibility: true } })
check("lily 在個人空間召喚的新物件存成 private", newRow?.visibility === "private", text(created))
check("yz 讀不到 lily 剛建的私人物件（沒被任何日誌嵌入也一樣）", !text(await loadOperatingStore(workspaceId, yz.id)).includes("LILY-NEW-PRIVATE"))
version = await readOperatingVersion()
await applyOperatingCommands(lilyUser, lilySeat, version, [
  {
    clientRef: "cai-priv-2-flip-" + Date.now(),
    op: "update",
    ent: "日誌物件",
    label: "MEETING-JRNL-000003-20261205",
    changes: [
      { collection: "docObjects", id: "MEETING-JRNL-000003-20261205", op: "update", after: { id: "MEETING-JRNL-000003-20261205", type: "meeting", subType: "meeting", title: "COMPANY-MEETING", day: D, author: "yz", space: "personal", secs: sec("COMPANY-MEETING-OK") } },
    ],
  },
])
const flipped = await db.operatingDocObject.findFirst({ where: { workspaceId, workbenchRef: "MEETING-JRNL-000003-20261205" }, select: { visibility: true } })
check("lily 改不了 yz 公司物件的可見度", flipped?.visibility === null, text(flipped))
check("yz 仍看得到那份公司會議紀錄", text(await loadOperatingStore(workspaceId, yz.id)).includes("COMPANY-MEETING-OK"))

console.log(`\n${checks - failed}/${checks} 項通過`)
await db.$disconnect()
if (failed) process.exit(1)
