/**
 * 可見性集中關卡（安全線第 39 輪 · src/lib/services/viewer-gate.ts）的檢查。
 *
 *   npx tsx scripts/check-viewer-gate.mts
 *
 * 1. 規則：用一份合成的 store，確認成員拿不到沒參與專案底下的任何列（任務、階段、里程碑、判準、期、資料夾、
 *    頻道、訊息、議題物件、掛在這些上面的備註），參與／帶領／「檢視」專案的照給；獎金只給帶領人；
 *    負責人拿到的跟席位過濾（scopeOperatingStore）一模一樣；白名單以外的鍵開發模式丟錯、正式環境成員不給。
 * 2. 接線：營運工作台每一條 GET 都包了 withViewerGate，成功回應只從 gateJson 出去；store 的唯一出口是
 *    presentStoreForViewer；工作台頁面確認 store 走過關卡；命令管線在每一筆變更之前呼叫 guardProjectMembership。
 * 3. 白名單完整：寫入管線的每一個集合都在 STORE_GATE 裡登記。
 *
 * 換回沒有關卡的程式（例如 origin/main 的 482f4b2abe）這支會失敗：viewer-gate.ts 不存在、路由沒有包。
 */
import fs from "node:fs"
import path from "node:path"

import { PERSISTED_COLLECTIONS } from "../src/lib/ui-data/yuanzhan/operating-commands"
import { scopeOperatingStore } from "../src/lib/services/operating-store-scope"
import { STORE_GATE, ViewerGateError, commonViewerFor, presentStoreForViewer, wasPresented } from "../src/lib/services/viewer-gate"

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..")

let checks = 0
let failed = 0
function check(name: string, condition: boolean, detail = "") {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failed += 1
  console.error(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`)
}

type Row = Record<string, unknown>

/* ------------------------------------------------------------------ */
/* 1. 規則                                                              */
/* ------------------------------------------------------------------ */

// PX：負責人帶、lily 沒參與；PA：負責人帶、lily 有工作；PL：lily 帶；PV：負責人把 lily 設成「檢視」
const project = (id: string, owner: string, members: Row = {}) => ({ id, t: `專案 ${id}`, owner, members, budget: 1000, rate: 10, cap: 20 })
const kids = (p: string) => ({
  issues: [{ id: `ISS-${p}`, t: `任務 ${p}`, p, owner: "yz" }],
  phases: [{ id: `PH-${p}`, projectId: p, label: `階段 ${p}` }],
  milestones: [{ id: `MS-${p}`, projectId: p, title: `里程碑 ${p}`, bonus: 5000, state: "open" }],
  objectives: [{ id: `OBJ-${p}`, milestoneId: `MS-${p}`, title: `判準 ${p}` }],
  phaseCycles: [{ id: `CY-${p}`, projectId: p, budget: 9 }],
  folders: [{ id: `FLD-${p}`, projectId: p, name: `資料夾 ${p}` }],
  chatChannels: [{ id: `CH-${p}`, projectId: p, topic: `頻道 ${p}` }],
  chatMessages: [{ id: `MSG-${p}`, channelId: `CH-${p}`, text: `訊息 ${p}` }],
  objectComments: [
    { id: `NOTE-P-${p}`, parent: p, x: `專案備註 ${p}` },
    { id: `NOTE-I-${p}`, parent: `ISS-${p}`, x: `任務備註 ${p}` },
  ],
  docObjects: [
    { id: `DOC-${p}`, author: "yz", agenda: { projectId: p }, title: `議題 ${p}` },
    { id: `DOCP-${p}`, author: "yz", p, title: `專案文件 ${p}` },
  ],
  threads: [{ id: `TH-${p}`, p, t: `議題串 ${p}`, msgs: [{ x: `議題串訊息 ${p}` }] }],
  occasions: [{ id: `OCC-${p}`, projectId: p, title: `會議 ${p}`, actorIds: ["yz"], recap: `會議紀要 ${p}` }],
  rhythms: [{ id: `RH-${p}`, projectId: p, title: `節奏 ${p}`, ownerIds: ["yz"] }],
  sessions: [{ rhythmId: `RH-${p}`, occurrenceDate: "2026-12-01", note: `節奏紀錄 ${p}` }],
  commitments: [{ id: `CM-${p}`, projectId: p, t: `承諾名稱-${p}`, st: "履行中", owner: "yz", logs: [{ t: `承諾紀錄 ${p}` }] }],
})
const PROJECTS = ["PX", "PA", "PL", "PV"]
function makeStore(): Row {
  const store: Row = {
    projects: [project("PX", "yz"), project("PA", "yz"), project("PL", "lily"), project("PV", "yz", { lily: "view" })],
    issues: [
      { id: "ISS-PA-LILY", t: "lily 的工作", p: "PA", owner: "lily" },
      // 沒參與的專案裡，審核人是 lily 的審核任務（等你審核）
      { id: "ISS-PX-REVIEW", t: "請 lily 審核", p: "PX", owner: "yz", reviewer: "lily", kind: "REVIEW", st: "In Review" },
    ],
    phases: [], milestones: [], objectives: [], phaseCycles: [], folders: [], chatChannels: [], chatMessages: [],
    objectComments: [{ id: "NOTE-JOURNAL", parent: "2026-12-01|b1", x: "日誌行上的留言" }],
    docObjects: [
      { id: "DOC-FREE", author: "yz", title: "不掛專案的文件" },
      { id: "DOC-LILY-PX", author: "lily", agenda: { projectId: "PX" }, title: "lily 自己建、掛在 PX" },
    ],
    threads: [], rhythms: [], sessions: [],
    occasions: [{ id: "OCC-PX-ATTEND", projectId: "PX", title: "lily 也出席的客戶會議", actorIds: ["yz", "lily"], recap: "" }],
    commitments: [{ id: "CM-PX-LILY", projectId: "PX", t: "lily 負責的承諾", st: "履行中", owner: "lily", logs: [{ t: "lily 自己的紀錄" }] }],
    repos: { PX: { readme: "Evidence PX", tree: [] }, PA: { readme: "Evidence PA", tree: [] } },
    capacity: { yz: [["Product", 50, null]], lily: [["Client Delivery", 60, null]] },
    goals: [{ id: "GOAL-1", t: "公司目標" }],
    txns: [], assets: [], reimb: [], payroll: [], intake: [], contracts: [], terms: [],
  }
  for (const p of PROJECTS) for (const [k, rows] of Object.entries(kids(p))) (store[k] as Row[]).push(...(rows as Row[]))
  return store
}

const ids = (store: Row, key: string) => new Set(((store[key] as Row[]) ?? []).map((r) => String(r.id)))
const lily = { full: false, seatKeys: ["lily"], org: { memberSeesOwnerCapacity: true }, ownerSeats: ["yz"] }
const owner = { full: true, seatKeys: ["yz"] }

const member = presentStoreForViewer(makeStore(), lily)
const text = JSON.stringify(member)
const SPECIAL = new Set(["DOC-LILY-PX", "OCC-PX-ATTEND", "CM-PX-LILY", "CM-PX"])
for (const key of ["issues", "phases", "milestones", "objectives", "phaseCycles", "folders", "chatChannels", "chatMessages", "docObjects", "threads", "occasions", "rhythms"]) {
  const got = ids(member, key)
  check(`成員拿不到沒參與專案的 ${key}`, ![...got].some((id) => id.endsWith("-PX") && !SPECIAL.has(id)), [...got].join(","))
  check(`成員拿得到參與／帶領／檢視專案的 ${key}`, ["PA", "PL", "PV"].every((p) => [...got].some((id) => id.endsWith(`-${p}`))), [...got].join(","))
}
check("沒參與專案的任何名稱、說明、訊息都不在成員的 store 裡", !/(任務|階段|里程碑|判準|資料夾|頻道|訊息|議題|專案備註|任務備註|專案文件|議題串|議題串訊息|會議|會議紀要|節奏|節奏紀錄|承諾紀錄|Evidence) PX/.test(text), text.match(/[^"]* PX/)?.[0] ?? "")
check("議題串、會議、節奏、節奏紀錄跟著專案：參與的照給", ["PA", "PL", "PV"].every((p) => ids(member, "threads").has(`TH-${p}`) && ids(member, "occasions").has(`OCC-${p}`) && ids(member, "rhythms").has(`RH-${p}`)) && ((member.sessions as Row[]) ?? []).length === 3)
check("文件物件本身掛在沒參與專案（p）也不給", !ids(member, "docObjects").has("DOCP-PX") && ids(member, "docObjects").has("DOCP-PA"))
const cm = (store: Row, id: string) => ((store.commitments as Row[]) ?? []).find((c) => c.id === id) ?? {}
check("沒參與專案的承諾：名稱與狀態照給、logs 拿掉（預檢 36-5）", cm(member, "CM-PX").t === "承諾名稱-PX" && cm(member, "CM-PX").st === "履行中" && JSON.stringify(cm(member, "CM-PX").logs) === "[]")
// 第 42 輪（預檢 36-5 收緊）：只剩名稱與狀態——負責、週期、專案、文件、條文都不出伺服器（不只是畫面藏）
check("沒參與專案的承諾：列上只有 id、t、st、logs:[]、limited（第 42 輪）", JSON.stringify(Object.keys(cm(member, "CM-PX")).sort()) === JSON.stringify(["id", "limited", "logs", "st", "t"]) && cm(member, "CM-PX").limited === true)
check("自己負責的承諾整列照給（第 42 輪不影響）", cm(member, "CM-PX-LILY").owner === "lily" && cm(member, "CM-PX-LILY").projectId === "PX")
check("參與專案的承諾 logs 照給", JSON.stringify(cm(member, "CM-PA").logs) === JSON.stringify([{ t: "承諾紀錄 PA" }]))
// 第 36 輪安全驗證：承諾的來源文件（docs）跟著承諾——只被沒參與專案的承諾引用的整列不給（名稱也是合約名）
{
  const st = makeStore()
  st.docs = [
    { id: "DOC-ONLY-PX", dir: "外部", t: "PX機密合約", clauses: [{ id: "C1", ref: "第 3 條", text: "PX機密條文原文" }] },
    { id: "DOC-SHARED", dir: "內部", t: "共用工作約定", clauses: [{ id: "C1", ref: "§3", text: "共用條文" }] },
    { id: "DOC-FREE", dir: "內部", t: "沒被引用的公司手冊", clauses: [] },
    { id: "DOC-PX-LILY", dir: "內部", t: "lily 負責承諾的文件", clauses: [] },
  ]
  ;(st.commitments as Row[]).push(
    { id: "CM-DOC-PX", projectId: "PX", doc: "DOC-ONLY-PX", clause: "C1", t: "PX 文件承諾", owner: "yz", st: "履行中", logs: [] },
    { id: "CM-DOC-SHARED-PX", projectId: "PX", doc: "DOC-SHARED", clause: "C1", t: "共用文件承諾 PX", owner: "yz", st: "履行中", logs: [] },
    { id: "CM-DOC-SHARED-PA", projectId: "PA", doc: "DOC-SHARED", clause: "C1", t: "共用文件承諾 PA", owner: "yz", st: "履行中", logs: [] },
  )
  ;(st.commitments as Row[]).find((c) => c.id === "CM-PX-LILY")!.doc = "DOC-PX-LILY"
  const mv = presentStoreForViewer(st, lily) as Row
  const docIds = ids(mv, "docs")
  check("承諾文件：只被沒參與專案的承諾引用 → 整列不給（名稱與條文都不在成員的 store）", !docIds.has("DOC-ONLY-PX") && !JSON.stringify(mv).includes("PX機密"), [...docIds].join(","))
  check("承諾文件：有一個看得到的承諾引用、沒被任何承諾引用、自己負責的承諾引用 → 照給", docIds.has("DOC-SHARED") && docIds.has("DOC-FREE") && docIds.has("DOC-PX-LILY"), [...docIds].join(","))
  check("承諾文件：負責人照舊全部看得到", ids(presentStoreForViewer(st, owner) as Row, "docs").size === 4)
}
check("Evidence Repo 依鍵過濾：沒參與的專案不給", JSON.stringify(Object.keys((member.repos as Row) ?? {})) === JSON.stringify(["PA"]))
// 被指定的人（第 39 輪修正：避免誤擋）
check("審核人是本人：沒參與專案的那一筆審核任務照給", ids(member, "issues").has("ISS-PX-REVIEW"))
check("審核人例外只給那一列：同專案其他任務、里程碑、頻道仍不給", !ids(member, "issues").has("ISS-PX") && !ids(member, "milestones").has("MS-PX") && !ids(member, "chatChannels").has("CH-PX"))
check("與會者是本人：沒參與專案的會議照給那一場", ids(member, "occasions").has("OCC-PX-ATTEND") && !ids(member, "occasions").has("OCC-PX"))
check("承諾的負責人是本人：沒參與專案的承諾整列照給（含 logs）", JSON.stringify(cm(member, "CM-PX-LILY").logs) === JSON.stringify([{ t: "lily 自己的紀錄" }]))
check("掛在沒參與專案（與它底下的任務）上的備註不給", !ids(member, "objectComments").has("NOTE-P-PX") && !ids(member, "objectComments").has("NOTE-I-PX"))
check("掛在參與專案的任務上的備註照給", ids(member, "objectComments").has("NOTE-I-PA") && ids(member, "objectComments").has("NOTE-P-PL"))
check("不掛專案的備註（日誌行）照給", ids(member, "objectComments").has("NOTE-JOURNAL"))
check("自己建的議題物件即使掛在沒參與的專案也照給（同 canSeeAsset 的 isAuthor）", ids(member, "docObjects").has("DOC-LILY-PX") && ids(member, "docObjects").has("DOC-FREE"))
check("專案清單照舊都給（既有規則），沒參與的拿掉預算／獎金率／上限", ids(member, "projects").size === 4 && !("budget" in ((member.projects as Row[]).find((p) => p.id === "PX") ?? {})))
check("自己的工作照給", ids(member, "issues").has("ISS-PA-LILY"))
const ms = (store: Row, p: string) => (store.milestones as Row[]).find((m) => m.id === `MS-${p}`) ?? {}
check("帶領人看得到自己專案的里程碑獎金", ms(member, "PL").bonus === 5000 && ms(member, "PL").bonusHidden === undefined)
check("參與但不是帶領人：獎金金額拿掉，標 bonusHidden", !("bonus" in ms(member, "PA")) && ms(member, "PA").bonusHidden === true && !("bonus" in ms(member, "PV")))
// Owner #79（第 42 輪）：連有沒有獎金都不透露——不是帶領人的人，沒設獎金的里程碑也拿到一樣的形狀（沒有 bonus、bonusHidden:true）
{
  const st79: Row = { projects: [{ id: "PA", owner: "yz", members: { lily: "edit" } }], issues: [], milestones: [{ id: "M-1", projectId: "PA", title: "有獎金", bonus: 7000 }, { id: "M-0", projectId: "PA", title: "沒獎金", bonus: 0 }] }
  const g79 = presentStoreForViewer(JSON.parse(JSON.stringify(st79)), { full: false, seatKeys: ["lily"], ownerSeats: ["yz"] }) as Row
  const shape = (id: string) => { const m = ((g79.milestones as Row[]) ?? []).find((x) => x.id === id) ?? {}; return JSON.stringify(Object.fromEntries(Object.entries(m).filter(([k]) => k !== "id" && k !== "title").sort())) }
  check("Owner #79：有獎金與沒設獎金的里程碑，成員拿到的形狀一模一樣", shape("M-1") === shape("M-0") && !shape("M-0").includes('"bonus"') && shape("M-0").includes('"bonusHidden":true'), JSON.stringify([shape("M-1"), shape("M-0")]))
}
// assert-change: Owner §20.4 org.memberSeesOwnerCapacity 由伺服器生效
check("週配置：§20.4 開關打開時，成員拿得到負責人那一列", JSON.stringify(member.capacity) === JSON.stringify(makeStore().capacity))
{
  const off = presentStoreForViewer(makeStore(), { ...lily, org: { memberSeesOwnerCapacity: false } }) as Row
  check("週配置：§20.4 開關關閉時，成員拿不到負責人那一列（換成空陣列，自己的照給）", JSON.stringify(off.capacity) === JSON.stringify({ yz: [], lily: [["Client Delivery", 60, null]] }), JSON.stringify(off.capacity))
  const unknownOrg = presentStoreForViewer(makeStore(), { full: false, seatKeys: ["lily"], ownerSeats: ["yz"] }) as Row
  check("週配置：讀不到組織設定＝關閉（失效即收緊）", JSON.stringify((unknownOrg.capacity as Row).yz) === "[]")
  const unknownOwner = presentStoreForViewer(makeStore(), { full: false, seatKeys: ["lily"], org: { memberSeesOwnerCapacity: true } }) as Row
  check("週配置：不知道誰是負責人時，只留自己的", JSON.stringify(unknownOwner.capacity) === JSON.stringify({ yz: [], lily: [["Client Delivery", 60, null]] }))
  const emptyOwners = presentStoreForViewer(makeStore(), { full: false, seatKeys: ["lily"], org: { memberSeesOwnerCapacity: true }, ownerSeats: [] }) as Row
  check("週配置：負責人席位清單是空的（席位表讀不到）也收緊，只留自己的", JSON.stringify(emptyOwners.capacity) === JSON.stringify({ yz: [], lily: [["Client Delivery", 60, null]] }))
  const ownerOff = presentStoreForViewer(makeStore(), { ...owner, org: { memberSeesOwnerCapacity: false } }) as Row
  check("週配置：開關關閉不影響負責人", JSON.stringify(ownerOff.capacity) === JSON.stringify(makeStore().capacity))
}
// assert-change: 第 22 輪預檢 B1：成員只看自己的配置（＋§20.4 的負責人那一列），其他成員的配置與配置備註串不給（只收緊）
{
  const three = { ...makeStore(), capacity: { yz: [["Product", 50, null]], lily: [["Client Delivery", 60, null]], mia: [["R22 其他成員的類別", 100, null]] }, objectComments: [{ id: "N-CAP-MIA", parent: "cap:mia", x: "R22 其他成員的配置備註" }, { id: "N-CAP-LILY", parent: "cap:lily", x: "自己的配置備註" }] }
  const v22 = presentStoreForViewer(three, lily) as Row
  check("週配置（第 22 輪）：其他成員的配置換成空陣列，自己的與負責人的照給", JSON.stringify(v22.capacity) === JSON.stringify({ yz: [["Product", 50, null]], lily: [["Client Delivery", 60, null]], mia: [] }), JSON.stringify(v22.capacity))
  check("週配置（第 22 輪）：配置備註串只給本人（cap:<席位>）", ids(v22, "objectComments").has("N-CAP-LILY") && !ids(v22, "objectComments").has("N-CAP-MIA") && !JSON.stringify(v22).includes("R22 其他成員"))
  check("週配置（第 22 輪）：負責人照舊全部", JSON.stringify((presentStoreForViewer(three, owner) as Row).capacity) === JSON.stringify(three.capacity))
}
check("公司層級的集合照給", ids(member, "goals").has("GOAL-1"))
check("成員的 store 標記為已過關卡", wasPresented(member))

// AI 共享對話：所有非負責人席位可見集合的交集（Owner #47＋失效即收緊）
{
  const fullStore = presentStoreForViewer(makeStore(), owner)
  // 兩個成員：lily（PA 有工作、PL 帶領、PV 檢視），mia（只在 PA 有工作）→ 交集只有 PA
  const twoMembers = { ...makeStore(), issues: [...(makeStore().issues as Row[]), { id: "ISS-PA-MIA", t: "mia 的工作", p: "PA", owner: "mia" }] }
  const v = commonViewerFor(presentStoreForViewer(twoMembers, owner) as Row, ["lily", "mia"], { org: { memberSeesOwnerCapacity: true }, ownerSeats: ["yz"] })
  const common = presentStoreForViewer(twoMembers, v) as Row
  check("共享對話：只有所有成員都參與的專案帶子列（交集）", ids(common, "issues").has("ISS-PA") && !ids(common, "issues").has("ISS-PL") && !ids(common, "issues").has("ISS-PX") && !ids(common, "milestones").has("MS-PV"))
  check("共享對話：被指定的人例外不適用（審核任務不進大家都讀得到的答案）", !ids(common, "issues").has("ISS-PX-REVIEW") && !ids(common, "occasions").has("OCC-PX-ATTEND"))
  check("共享對話：交集裡的里程碑獎金也拿掉（不是每個人都是帶領人）", !("bonus" in (((common.milestones as Row[]) ?? []).find((m) => m.id === "MS-PA") ?? { bonus: 1 })))
  const broken = commonViewerFor(null as unknown as Row, ["lily"], { ownerSeats: ["yz"] })
  check("共享對話：算交集失敗就退到不帶任何專案子列", broken.full === false && broken.seatKeys.length === 0 && !broken.levels && ((presentStoreForViewer(makeStore(), broken).issues as Row[]) ?? []).length === 0)
  check("共享對話：只有負責人席位時照給（讀答案的都是負責人）", ids(presentStoreForViewer(makeStore(), commonViewerFor(fullStore as Row, [], { ownerSeats: ["yz"] })) as Row, "issues").has("ISS-PX"))
}

const ownerStore = presentStoreForViewer(makeStore(), owner)
check("負責人拿到的與席位過濾一字不差（關卡不動負責人）", JSON.stringify(ownerStore) === JSON.stringify(scopeOperatingStore(makeStore(), owner)))
check("負責人看得到每個里程碑的獎金", PROJECTS.every((p) => ms(ownerStore, p).bonus === 5000))
check("負責人的 store 也標記為已過關卡", wasPresented(ownerStore))
check("沒經過關卡的 store 不算過關", !wasPresented(scopeOperatingStore(makeStore(), lily)))

// 白名單以外的鍵：開發模式丟錯；正式環境成員不給、負責人照給
const withNew = () => ({ ...makeStore(), brandNewCollection: [{ id: "X", secret: "新集合的內容" }] })
let threw = false
try {
  presentStoreForViewer(withNew(), lily)
} catch (error) {
  threw = error instanceof ViewerGateError
}
check("開發模式：沒登記的 store 鍵直接丟錯", threw)
const env = process.env as Record<string, string | undefined>
const prevEnv = env.NODE_ENV
const prevWarn = console.warn
console.warn = () => {}
env.NODE_ENV = "production"
try {
  check("正式環境：沒登記的鍵成員拿不到（失效即收緊）", !("brandNewCollection" in presentStoreForViewer(withNew(), lily)))
} finally {
  env.NODE_ENV = prevEnv
  console.warn = prevWarn
}

/* ------------------------------------------------------------------ */
/* 2. 接線                                                              */
/* ------------------------------------------------------------------ */

const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8")
function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) walk(full, out)
    else if (e.name === "route.ts") out.push(full)
  }
  return out
}
const routes = walk(path.join(ROOT, "src/app/api/company/operating")).filter((f) => /export\s+(async\s+function|const)\s+GET\b/.test(fs.readFileSync(f, "utf8")))
check("營運工作台有讀取路由可以檢查", routes.length >= 10, String(routes.length))
for (const file of routes) {
  const rel = path.relative(ROOT, file)
  const src = fs.readFileSync(file, "utf8")
  const start = src.indexOf("export const GET = withViewerGate(")
  check(`${rel}：GET 包了 withViewerGate`, start >= 0)
  if (start < 0) continue
  const end = src.indexOf("\n})\n", start)
  const body = src.slice(start, end < 0 ? undefined : end)
  check(`${rel}：成功回應從 gateJson／gateFile 出去`, body.includes("gateJson(") || body.includes("gateFile("))
  check(`${rel}：GET 裡沒有不經關卡的檔案回應`, !/new (Next)?Response\(/.test(body))
  // GET 裡直接 NextResponse.json 只能是錯誤回應（帶 status）
  const raw = [...body.matchAll(/NextResponse\.json\(/g)].map((m) => body.slice(m.index!, body.indexOf(")\n", m.index!) + 1))
  check(`${rel}：GET 裡沒有不經關卡的成功回應`, raw.every((call) => /status:\s*\d|status\b/.test(call)), raw.filter((c) => !/status/.test(c)).join(" | ").slice(0, 160))
}
const storeService = read("src/lib/services/operating-store.service.ts")
check("store 的出口是 presentStoreForViewer（不直接呼叫 scopeOperatingStore）", storeService.includes("presentStoreForViewer(visible, viewerScope)") && !/scopeOperatingStore\(/.test(storeService))
check("工作台頁面確認 store 走過關卡", read("src/app/(operating)/company/operating/page.tsx").includes("wasPresented(store)"))
const commands = read("src/lib/services/operating-commands.service.ts")
check("寫入守門涵蓋議題串、會議、Evidence Repo、承諾、節奏", ["case \"threads\"", "case \"occasions\"", "case \"repos\"", "case \"commitments\"", "case \"rhythms\""].every((c) => commands.slice(commands.indexOf("async function projectsTouchedBy("), commands.indexOf("async function guardProjectMembership(")).includes(c)))
check("寫入守門：審核人是本人時交給 applyIssue", /existing\.reviewerKey === actorKey/.test(commands))
{
  const guard = commands.slice(commands.indexOf("async function projectsTouchedBy("), commands.indexOf("async function guardProjectMembership("))
  check("寫入守門涵蓋節奏場次與議題物件（第 39 輪複驗 B2、B3）", guard.includes('case "sessions"') && guard.includes('case "docObjects"'))
  check("審核人例外只放行審核欄位：負責人、審核人、專案、里程碑、目標、種類、標題要跟資料庫一樣（B1）", ["row.owner", "row.reviewer", "row.msId", "row.objectiveId", "toTaskKind(row.kind)", "row.t)", "target === existing.projectId"].every((x) => guard.slice(guard.indexOf('case "issues"'), guard.indexOf('case "threads"')).includes(x)))
  check("被指定的人例外只在更新既有列時成立（不能新增、刪除）", (guard.match(/isUpdate && existing/g) ?? []).length >= 3 && guard.includes('const isUpdate = change.op === "update"'))
  check("與會者／節奏負責人不能改名單與專案", guard.includes("sameActors") && guard.includes("sameOwners"))
}
{
  // 第 21 輪：備註串「/ 叫 AI」與節奏的 AI 會議議題（POST 也走關卡；送 AI 的物件與備註都取自過關卡的 store）
  for (const f of ["src/app/api/company/operating/ai/note-command/route.ts", "src/app/api/company/operating/ai/rhythm-agenda/route.ts"]) {
    const src = read(f)
    check(`${f}：POST 包了 withViewerGate、成功回應從 gateJson 出去`, src.includes("export const POST = withViewerGate(async function POST(") && src.includes('gateJson("ai.note"') && !/return NextResponse\.json\(/.test(src))
  }
  const svc = read("src/lib/services/operating-note-command.service.ts")
  const loads = svc.match(/loadOperatingStoreWithPrivacy\(actor\.workspaceId, actor\.profileId\)/g) ?? []
  check("第 21 輪 AI 指令與會議議題的 store 都從過關卡的載入點來（runNoteCommand、suggestRhythmAgenda）", loads.length >= 2 && !/loadOperatingStore\(|scopeOperatingStore\(|db\.(projectTask|projectMilestone|rhythm)\.find/.test(svc))
  // 成員的 AI 上下文備註：沒參與專案的任務上的備註，在過關卡的 store 裡就不存在
  const member2 = presentStoreForViewer(makeStore(), lily) as Row
  check("aiContextNotes 讀的 store 已經沒有沒參與專案任務上的備註", !((member2.objectComments as Row[]) ?? []).some((n) => n.parent === "ISS-PX"))
}
check("實況訪談非同步回來時工作台已卸載就不畫（第 23 輪檔只加保護）", (read("src/components/yuanzhan/v5/status-interview.source.js").match(/if \(!root\.isConnected\) return;\n  render\(\);/g) ?? []).length === 2)
check("AI 共享對話的語料走可見性關卡（交集）", read("src/lib/services/operating-private-objects.ts").includes("presentStoreForViewer(store, commonViewer") && read("src/lib/ai/journal-ai/corpus-loader.ts").includes("loaded.commonViewer()"))
check("store 的組織設定由伺服器讀（§20.4）", storeService.includes("readMemberSeesOwnerCapacity()"))
check("命令管線每一筆變更之前先過專案參與檢查", /await guardProjectMembership\(change, ctx\)\s*\n\s*await HANDLERS\[change\.collection\]/.test(commands))
check("非負責人寫里程碑不會動到獎金", /bonusAmount: isOwnerActor\(ctx\)[^\n]*: \(existing\?\.bonusAmount \?\? 0\)/.test(commands))

/* ------------------------------------------------------------------ */
/* 3. 白名單完整                                                         */
/* ------------------------------------------------------------------ */

const missing = PERSISTED_COLLECTIONS.filter((c) => !Object.prototype.hasOwnProperty.call(STORE_GATE, c))
check("寫入管線的每一個集合都在 STORE_GATE 登記了成員看得到什麼", missing.length === 0, missing.join("、"))

console.log(`\n${checks - failed}/${checks} passed`)
if (failed) process.exit(1)
