/**
 * 守門一致探針（品質探針 2/4）：前端說「可以」的寫入，伺服器也要接受；前端擋下的，伺服器也要拒絕。
 *
 * 做法（全部在本機、不需要伺服器）：
 *   1. 在拋棄式 DB 植入四種情境的專案：負責人帶、成員有工作（參與）、成員沒參與、成員帶領。
 *   2. 用伺服器真正的讀取（loadOperatingStore，含成員過濾）載入各身分的 store，
 *      在 jsdom 掛載**同一份 runtime.js**（複製到暫存檔並注入一個 eval 掛鉤，src 不動），
 *      以該身分（DB.me）呼叫畫面上真正用來決定按鈕／入口的權限函式（pmCanEditProject、polishJoins…）。
 *   3. 用伺服器真正的寫入（applyOperatingCommands，與 /api/company/operating/commands 同一個函式）
 *      以同一個身分送出對應的命令，看接受或拒絕。
 *   4. 兩邊不一致 → FAIL。
 *
 * 情境表（SCENARIOS）是「命令型別 ↔ 前端權限函式」的對照，這是人工維護的部分：
 * 新增寫入入口時把它加進來。沒有對照到的寫入集合會列進手查清單（--checklist <檔>）。
 *
 * 用法：
 *   pnpm ops:probes:guards -- --db ssot_probe [--checklist /tmp/guard-checklist.md] [--keep]
 *        --write-baseline（把目前的不一致寫成基準檔）、--strict（基準檔裡的既有不一致也判 FAIL）
 *
 * 基準檔 scripts/probes/guard-baseline.json：main 上已經存在、尚未修的不一致（情境＋身分）。
 * 只有新增的不一致才 FAIL；既有的每次都列出來（KNOWN），修好後請從基準檔移除。
 * 結束碼：0 一致、1 有不一致、2 探針自己壞了（植入失敗、權限函式在 runtime 裡找不到）。
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { randomBytes } from "node:crypto"

import { Pool } from "pg"

import { PROBE_MEMBER_EMAIL, PROBE_OWNER_EMAIL, PROBE_PEER_EMAIL, PROBE_PEER_KEY, REPO_ROOT, parseArgs, pointEnvAtDb, resolveDbUrl } from "./probe-env.mjs"

const args = parseArgs()
const dbUrl = resolveDbUrl(args)
pointEnvAtDb(dbUrl)

const RUN = randomBytes(4).toString("hex").toUpperCase()
const TAG = `GRD${RUN}`

type Actor = "yz" | "lily"
type Ctx = { key: string; label: string; actor: Actor; project: "X" | "A" | "L" | "V" | "U" }
/** 三種身分（另加「成員帶領的專案」一欄，帶領人與參與者的權限不同；安全線 H2 再加「只能檢視的成員」一欄）。 */
const CTXS: Ctx[] = [
  { key: "owner", label: "負責人", actor: "yz", project: "X" },
  { key: "member-in", label: "參與成員（有自己的工作）", actor: "lily", project: "A" },
  { key: "member-out", label: "沒參與成員", actor: "lily", project: "X" },
  { key: "member-lead", label: "成員帶領的專案", actor: "lily", project: "L" },
  { key: "member-view", label: "只能檢視的成員", actor: "lily", project: "V" },
  // 26e 安全修正 NB-d：專案裡只有一筆「沒有工作台編號」的工作掛在成員名下。store／畫面判不參與，伺服器也要判不參與
  { key: "member-unnumbered", label: "只有無編號工作的成員", actor: "lily", project: "U" },
]

type Change = { collection: string; id: string; op: "create" | "update" | "delete"; after?: unknown }
type Ids = { ord: number; pid: string; iss: string; ms: string; ph: string; cy: string; ch: string; msg: string; n: string; me: Actor; period: string; rh: string; cm: string; doc: string; ag: string; th: string; oc: string }
type Scenario = {
  id: string
  label: string
  /** 前端權限：在 runtime 閉包裡求值的運算式（可用 P、ISS、MS、DB、isOwner…） */
  fe: (ids: Ids) => string
  change: (ids: Ids) => Change[]
  /**
   * 前端要先載到的列（運算式）。可見性關卡（viewer-gate.ts）沒給這位檢視者的列，畫面上就沒有這一列、也沒有入口：
   * 這時前端判定為「擋」，不再去呼叫權限函式（函式拿到 undefined 會丟錯）。
   */
  needs?: (ids: Ids) => string
  /** 只跑這些情境（預設全部） */
  only?: string[]
  /**
   * 伺服器「照收但沿用資料庫值」的情境（第 41 輪：任務的重開、到期日）：命令被接受不代表改得動，
   * 讀回資料庫判斷這一筆寫入有沒有真的生效；沒生效算「伺」拒（代碼 kept）。
   */
  effect?: (ids: Ids, agenda: (id: string) => Promise<Record<string, unknown>>) => Promise<boolean>
  /**
   * 不走 operating 命令的寫入（第 26c 輪：專案硬碟上傳走 /api/company/operating/drive/uploads）：
   * 用路由真正呼叫的那一個伺服器函式判斷收或拒；有這個就不送 change。
   */
  server?: (ids: Ids, actor: Actor) => Promise<{ applied: boolean; code: string; message: string }>
}
/** 第 26c 輪：上傳路由的守門（drive-route-actor.canUploadToProjectDrive），main() 裡載入後填進來。 */
let uploadGate: ((ids: Ids, actor: Actor) => Promise<{ applied: boolean; code: string; message: string }>) | null = null
type GateFn = (ids: Ids, actor: Actor) => Promise<{ applied: boolean; code: string; message: string }>
/**
 * 第 26f 輪：專案硬碟路由（/api/company/operating/drive 的 POST／PATCH、drive/uploads 的 PATCH）的守門，
 * 用路由真正呼叫的同一個函式（drive-route-actor 的 projectWriteDenial／folderWriteDenial／uploadSettleDenial）。
 */
const driveGates: Record<"folderCreate" | "folderPatch" | "fileInto" | "settleOwn" | "settleOther", GateFn | null> = { folderCreate: null, folderPatch: null, fileInto: null, settleOwn: null, settleOther: null }
const gate = (k: keyof typeof driveGates): GateFn => (i, a) => driveGates[k]!(i, a)
/** 上傳情境用的資產（每個情境×身分一組）：自己發起的、負責人發起的。 */
const UPLOAD_SCENARIOS = new Set(["upload.finalize", "upload.fail-other"])

const project = (id: string, owner: string, t: string) => ({ id, t, client: "探針客戶", owner, status: "進行中", type: "顧問", repo: "—", start: "2026-11-01" })
const issue = (id: string, p: string, owner: string, st = "Todo") => ({ id, t: `探針工作 ${id}`, p, owner, st, pri: 2, size: "M", rel: [], cf: {}, sub: [] })
const milestone = (id: string, projectId: string, title: string, state = "open") => ({ id, projectId, title, dueOn: "2026-12-20", accept: "", state })
const repo = (frozen: boolean, version = frozen ? "v1.0" : "v0.1", readme = "探針證據庫") => ({ version, frozen, readme, versions: [], tree: [] })
const channel = (id: string, projectId: string, author: string) => ({ id, projectId, kind: "TOPIC", name: `探針主題 ${id}`, topic: "", readOnly: false, archived: false, sortOrder: 5, author })
const cycle = (id: string, projectId: string, budget: number, ordinal: number) => ({ id, projectId, ordinal, title: `第 ${ordinal} 期`, budget, startOn: "2026-11-01", endOn: "2026-12-31", status: "ACTIVE", note: "" })

const rhythm = (id: string, projectId: string, ownerIds: string[], extra: Record<string, unknown> = {}) => ({ id, title: `探針節奏 ${id}`, kind: "ritual", scope: "company", ownerIds, rrule: "FREQ=MONTHLY;BYDAY=+3FR", dtstart: "2026-11-01", projectId, ...extra })
const commitment = (id: string, projectId: string, doc: string, logs: unknown[] = []) => ({ id, doc, clause: "C1", dir: "內部", t: `探針承諾 ${id}`, owner: "yz", st: "履行中", due: "每週", logs, projectId })
const sourceDoc = (id: string, t: string) => ({ id, dir: "內部", t, clauses: [{ id: "C1", ref: "§1", text: `探針條文 ${id}` }] })
// 安全線 H2：議題串（負責人開的、第一則是負責人的訊息）與專案會議（與會者只有負責人）
const THREAD_FIRST = { w: "yz", ts: "11-20 09:00", x: "探針議題的第一則" }
const thread = (id: string, p: string, msgs: unknown[], extra: Record<string, unknown> = {}) => ({ id, p, t: `探針議題 ${id}`, closed: false, msgs, close: null, files: [], ...extra })
const meeting = (id: string, projectId: string, extra: Record<string, unknown> = {}) => ({ id, title: `探針會議 ${id}`, cat: "客戶會議", onDate: "2026-12-10", actorIds: ["yz"], projectId, recap: "探針紀要", cautions: "探針注意", prep: [], ...extra })

/** 第 41 輪：任務（議題物件）。建立者一律是負責人席位 yz；「參與成員」那一欄把任務指派給 lily（被指派的人）。 */
const AG_DONE = 1765000000000
const agendaTask = (id: string, owner: string, extra: Record<string, unknown> = {}) => ({ id, type: "agenda", subType: "agenda", title: `探針任務 ${id}`, titleAuto: false, author: "yz", day: "2026-12-07", space: "team", secs: [{ title: "內文", blocks: [] }, { title: "結論", blocks: [] }], agenda: { owner, due: "2026-12-10", bornDay: "2026-12-07", carried: [], doneAt: 0, watcher: "", msgs: [], files: [], fileIds: [], issueId: "", ...extra } })
const agOwnerOf = (i: Ids) => (i.ag.endsWith("-A") ? "lily" : "yz")

const SCENARIOS: Scenario[] = [
  { id: "project.rename", label: "改專案名稱", fe: (i) => `pmCanEditProject(P(${q(i.pid)}))`, change: (i) => [{ collection: "projects", id: i.pid, op: "update", after: { ...project(i.pid, "", ""), owner: undefined, t: `專案 ${i.pid} 改名 ${i.n}` } }] },
  { id: "issue.create", label: "在專案下新增自己的任務", fe: (i) => `pmCanLinkTo(P(${q(i.pid)}))`, change: (i) => [{ collection: "issues", id: `ISS-${i.n}-NEW`, op: "create", after: issue(`ISS-${i.n}-NEW`, i.pid, i.me) }] },
  { id: "issue.update-other", label: "改負責人的任務狀態", needs: (i) => `!!ISS(${q(i.iss)})`, fe: (i) => `pmCanWriteIssue(ISS(${q(i.iss)}))`, change: (i) => [{ collection: "issues", id: i.iss, op: "update", after: issue(i.iss, i.pid, "yz", "Doing") }] },
  { id: "issue.delete-other", label: "刪負責人的任務", needs: (i) => `!!ISS(${q(i.iss)})`, fe: (i) => `pmdCanDelIssue(ISS(${q(i.iss)}))`, change: (i) => [{ collection: "issues", id: i.iss, op: "delete" }] },
  { id: "milestone.edit", label: "改里程碑內容", needs: (i) => `!!MS(${q(i.ms)})`, fe: (i) => `pmdCanEditMs(MS(${q(i.ms)}))`, change: (i) => [{ collection: "milestones", id: i.ms, op: "update", after: milestone(i.ms, i.pid, `里程碑改名 ${i.n}`) }] },
  { id: "milestone.mark", label: "標記里程碑完成", needs: (i) => `!!MS(${q(i.ms)})`, fe: (i) => `pmdCanMarkMs(MS(${q(i.ms)}))`, change: (i) => [{ collection: "milestones", id: i.ms, op: "update", after: milestone(i.ms, i.pid, `探針里程碑 ${i.ms}`, "done") }] },
  { id: "phase.create", label: "新增階段", fe: (i) => `polishJoins(${q(i.pid)})`, change: (i) => [{ collection: "phases", id: `PH-${i.n}-NEW`, op: "create", after: { id: `PH-${i.n}-NEW`, projectId: i.pid, phase: "EXECUTION", label: "新階段", startOn: "2026-11-01", endOn: "2026-12-31" } }] },
  { id: "cycle.budget", label: "改期的預算", fe: (i) => `polishLeads(${q(i.pid)})`, change: (i) => [{ collection: "phaseCycles", id: i.cy, op: "update", after: cycle(i.cy, i.pid, 777, i.ord) }] },
  { id: "folder.create", label: "整理專案硬碟：新增團隊資料夾", fe: (i) => `polishFolderWritable({ projectId: ${q(i.pid)}, space: 'team' })`, change: (i) => [{ collection: "folders", id: `FLD-${i.n}-NEW`, op: "create", after: { id: `FLD-${i.n}-NEW`, projectId: i.pid, parentId: "", kind: "SHARED", visibility: "INTERNAL_ONLY", name: `資料夾 ${i.n}`, sortOrder: 10, isSystem: false, space: "team", author: i.me, note: "" } }] },
  { id: "note.create", label: "寫專案備註", fe: (i) => `pmIsMember(P(${q(i.pid)}))`, change: (i) => [{ collection: "objectComments", id: `${i.pid}|${i.me}|2026-11-2${i.n.length % 9}T10:00:00.000Z`, op: "create", after: { parent: i.pid, w: i.me, ts: `2026-11-2${i.n.length % 9}T10:00:00.000Z`, x: `備註 ${i.n}`, kind: "note" } }] },
  { id: "chat.post", label: "在專案聊天室發訊息", fe: (i) => `(() => { const c = DB.chatChannels.find((x) => x.id === ${q(i.ch)}); return !!c && !c.readOnly })()`, change: (i) => [{ collection: "chatMessages", id: `MSG-${i.n}-NEW`, op: "create", after: { id: `MSG-${i.n}-NEW`, channelId: i.ch, w: i.me, origin: "APP", text: `訊息 ${i.n}`, type: "text", at: Date.now(), mentions: [], meta: {} } }] },
  { id: "txn.create", label: "在專案記一筆交易", fe: () => `isOwner()`, change: (i) => [{ collection: "txns", id: `T-${i.n}-NEW`, op: "create", after: { id: `T-${i.n}-NEW`, d: "2026-11-20", t: "探針交易", p: i.pid, cat: "外包", amt: -100, pass: false, v: [], files: [], note: "" } }] },
  // 第 21 輪（營運總表的看法）：日曆／甘特拖曳、套用衝期建議改日期；里程碑檢查器的分段鈕標已達成
  { id: "om.ms-date", label: "拖曳／套用衝期改里程碑日期（O-04／O-05）", fe: (i) => `omCanDate({ kind: 'milestone', id: ${q(i.ms)} })`, change: (i) => [{ collection: "milestones", id: i.ms, op: "update", after: { ...milestone(i.ms, i.pid, `探針里程碑 ${i.ms}`), dueOn: "2026-12-18" } }] },
  { id: "om.ms-done", label: "里程碑檢查器標已達成（O-07）", fe: (i) => `omCanStatus({ kind: 'milestone', id: ${q(i.ms)} })`, change: (i) => [{ collection: "milestones", id: i.ms, op: "update", after: milestone(i.ms, i.pid, `探針里程碑 ${i.ms}`, "done") }] },
  { id: "om.task-date", label: "日曆拖曳改負責人任務的日期（O-04）", fe: (i) => `omCanDate({ kind: 'task', id: ${q(i.iss)} })`, change: (i) => [{ collection: "issues", id: i.iss, op: "update", after: { ...issue(i.iss, i.pid, "yz"), due: "2026-12-18" } }] },
  // 第 36 輪（O-08、O-11）：節奏規則與刪除只有參與者；承諾補紀錄與刪除只有負責人或承諾負責人；承諾的來源文件只有負責人
  { id: "om.rh-rule", label: "改負責人節奏的規則（O-08）", needs: (i) => `!!RH(${q(i.rh)})`, fe: (i) => `omCanRhEdit(RH(${q(i.rh)}))`, change: (i) => [{ collection: "rhythms", id: i.rh, op: "update", after: rhythm(i.rh, i.pid, ["yz"], { rrule: "FREQ=WEEKLY;BYDAY=MO" }) }] },
  { id: "om.rh-delete", label: "刪負責人的節奏（O-08 ⋯ 刪除）", needs: (i) => `!!RH(${q(i.rh)})`, fe: (i) => `omCanRhEdit(RH(${q(i.rh)}))`, change: (i) => [{ collection: "rhythms", id: i.rh, op: "delete" }] },
  { id: "om.cm-log", label: "在負責人的承諾補一筆紀錄（O-11）", needs: (i) => `!!CMT(${q(i.cm)})`, fe: (i) => `omCanCommit(CMT(${q(i.cm)})) && !omCmHidden(CMT(${q(i.cm)}))`, change: (i) => [{ collection: "commitments", id: i.cm, op: "update", after: commitment(i.cm, i.pid, i.doc, [{ d: "2026-11-20", t: "探針補紀錄", ok: true }]) }] },
  { id: "om.cm-delete", label: "刪負責人的承諾", needs: (i) => `!!CMT(${q(i.cm)})`, fe: (i) => `omCanCommit(CMT(${q(i.cm)})) && !omCmHidden(CMT(${q(i.cm)}))`, change: (i) => [{ collection: "commitments", id: i.cm, op: "delete" }] },
  { id: "doc.edit", label: "改承諾的來源文件（條文）", fe: () => `isOwner()`, change: (i) => [{ collection: "docs", id: i.doc, op: "update", after: sourceDoc(i.doc, `文件改名 ${i.n}`) }] },
  // 安全線 H1：Evidence Repo 凍結（P-14 的「標記 v1.0 · 凍結」按鈕：pmrCanEdit 且還沒凍結）與解凍。
  // 解凍：新版 P-14 對已凍結的版本不給任何人入口（「建立新版本」只留在舊版專案頁）；伺服器只收負責人，前端判定以負責人為準。
  { id: "repo.freeze", label: "凍結 Evidence Repo", needs: (i) => `!!DB.repos[${q(i.pid)}]`, fe: (i) => `pmrCanEdit(P(${q(i.pid)})) && !DB.repos[${q(i.pid)}].frozen`, change: (i) => [{ collection: "repos", id: i.pid, op: "update", after: repo(true, "v1.0") }] },
  { id: "repo.unfreeze", label: "解凍已凍結的 Evidence Repo", needs: (i) => `!!DB.repos[${q(i.pid)}]`, fe: () => `isOwner()`, change: (i) => [{ collection: "repos", id: i.pid, op: "update", after: repo(false, "v1.1", `解凍後改的 README ${i.n}`) }] },
  // 安全線 H1 B5：頻道的設定（名稱、說明、封存）與刪除——負責人或建立者；主頻道只有負責人能刪（畫面不給刪主頻道）。
  { id: "channel.edit", label: "改負責人建的主題頻道名稱", needs: (i) => `!!DB.chatChannels.find((c) => c.id === ${q(i.ch + "-T")})`, fe: (i) => `pmtCanChannel(P(${q(i.pid)}), DB.chatChannels.find((c) => c.id === ${q(i.ch + "-T")}))`, change: (i) => [{ collection: "chatChannels", id: `${i.ch}-T`, op: "update", after: { ...channel(`${i.ch}-T`, i.pid, "yz"), name: `改名 ${i.n}` } }] },
  { id: "channel.delete", label: "刪負責人建的主題頻道", needs: (i) => `!!DB.chatChannels.find((c) => c.id === ${q(i.ch + "-T")})`, fe: (i) => `(() => { const c = DB.chatChannels.find((x) => x.id === ${q(i.ch + "-T")}); return !!c && c.kind !== 'MAIN' && (isOwner() || c.author === DB.me) })()`, change: (i) => [{ collection: "chatChannels", id: `${i.ch}-T`, op: "delete" }] },
  { id: "channel.edit-own", label: "改成員自己建的主題頻道名稱", needs: (i) => `!!DB.chatChannels.find((c) => c.id === ${q(i.ch + "-L")})`, fe: (i) => `pmtCanChannel(P(${q(i.pid)}), DB.chatChannels.find((c) => c.id === ${q(i.ch + "-L")}))`, change: (i) => [{ collection: "chatChannels", id: `${i.ch}-L`, op: "update", after: { ...channel(`${i.ch}-L`, i.pid, "lily"), name: `自己改名 ${i.n}` } }] },
  { id: "period.edit", label: "月結（建立／改月結檢查）", fe: () => `isOwner()`, change: (i) => [{ collection: "periods", id: i.period, op: "update", after: { st: "open", by: i.me, at: Date.now(), checklist: [{ t: TAG }], log: [], findings: [], snapshots: [], mailing: {}, vat: {}, reports: [] } }] },
  // 第 41 輪：任務（議題物件）的結案、重開、改到期日；畫面規則 agCanClose／agReopen（agOwned 或負責人）／agSetDue（agOwned）
  { id: "agenda.close", label: "結案負責人建立的任務", needs: (i) => `!!agFind(${q(i.ag)})`, fe: (i) => `agCanClose(agFind(${q(i.ag)}))`, change: (i) => [{ collection: "docObjects", id: i.ag, op: "update", after: agendaTask(i.ag, agOwnerOf(i), { doneAt: Date.now(), closedBy: i.me }) }], effect: async (i, agenda) => Number((await agenda(i.ag)).doneAt) > 0 },
  { id: "agenda.reopen", label: "重新開啟已結案的任務", needs: (i) => `!!agFind(${q(i.ag)})`, fe: (i) => `(() => { const d = agFind(${q(i.ag)}); return agOwned(d) || isOwner() })()`, change: (i) => [{ collection: "docObjects", id: i.ag, op: "update", after: agendaTask(i.ag, agOwnerOf(i), { doneAt: 0, reopenOf: AG_DONE, reopenedAt: Date.now() }) }], effect: async (i, agenda) => !Number((await agenda(i.ag)).doneAt) },
  { id: "agenda.due", label: "改任務的到期日", needs: (i) => `!!agFind(${q(i.ag)})`, fe: (i) => `agOwned(agFind(${q(i.ag)}))`, change: (i) => [{ collection: "docObjects", id: i.ag, op: "update", after: agendaTask(i.ag, agOwnerOf(i), { due: "2027-01-15" }) }], effect: async (i, agenda) => (await agenda(i.ag)).due === "2027-01-15" },
  // 安全線 H2：議題串（開新、留言、收尾）、專案會議（改紀要）。只能檢視的成員可以在既有議題串留言（Owner #80）。
  { id: "thread.create", label: "開新議題串", fe: (i) => `pmCanLinkTo(P(${q(i.pid)}))`, change: (i) => [{ collection: "threads", id: `${i.th}-NEW`, op: "create", after: thread(`${i.th}-NEW`, i.pid, []) }] },
  { id: "thread.post", label: "在既有議題串留言", needs: (i) => `!!DB.threads.find((t) => t.id === ${q(i.th)})`, fe: (i) => `pmtCanPostThread(DB.threads.find((t) => t.id === ${q(i.th)}))`, change: (i) => [{ collection: "threads", id: i.th, op: "update", after: thread(i.th, i.pid, [THREAD_FIRST, { w: i.me, ts: "11-20 09:05", x: `留言 ${i.n}` }]) }] },
  { id: "thread.close", label: "議題串收尾（結案）", needs: (i) => `!!DB.threads.find((t) => t.id === ${q(i.th)})`, fe: (i) => `pmtCanCloseThread(P(${q(i.pid)}), DB.threads.find((t) => t.id === ${q(i.th)}))`, change: (i) => [{ collection: "threads", id: i.th, op: "update", after: thread(i.th, i.pid, [THREAD_FIRST], { closed: true, close: { q: "問題", dec: "決定", why: "理由", files: "", next: "下一步" } }) }] },
  // 安全線 H2 第一次修正：還沒指派負責人的工作——只有可以整理這個專案的人能改、認領
  { id: "issue.update-unassigned", label: "改還沒指派的任務（標題、狀態）", needs: (i) => `!!ISS(${q(i.iss + "-U")})`, fe: (i) => `pmCanWriteIssue(ISS(${q(i.iss + "-U")}))`, change: (i) => [{ collection: "issues", id: `${i.iss}-U`, op: "update", after: { ...issue(`${i.iss}-U`, i.pid, "", "Done"), t: `改標題 ${i.n}` } }] },
  { id: "issue.claim", label: "認領還沒指派的任務", needs: (i) => `!!ISS(${q(i.iss + "-U")})`, fe: (i) => `pmCanWriteIssue(ISS(${q(i.iss + "-U")}))`, change: (i) => [{ collection: "issues", id: `${i.iss}-U`, op: "update", after: issue(`${i.iss}-U`, i.pid, i.me) }] },
  { id: "meeting.recap", label: "改專案會議的紀要（不是與會者）", needs: (i) => `!!OCC(${q(i.oc)})`, fe: (i) => `pmtCanMeeting(OCC(${q(i.oc)}))`, change: (i) => [{ collection: "occasions", id: i.oc, op: "update", after: meeting(i.oc, i.pid, { recap: `改掉的紀要 ${i.n}` }) }] },
  // 第 26c 輪：權限死按鈕補缺
  { id: "channel.create", label: "在專案新建主題頻道", fe: (i) => `pmCanNewChannel(P(${q(i.pid)}))`, change: (i) => [{ collection: "chatChannels", id: `${i.ch}-NEW`, op: "create", after: channel(`${i.ch}-NEW`, i.pid, i.me) }] },
  { id: "intake.link", label: "收件匣把單據歸到這個專案（專案選單）", fe: (i) => `cfProjOptions().includes(${q(i.pid)})`, change: (i) => [{ collection: "intake", id: `IN-${i.n}-NEW`, op: "create", after: { id: `IN-${i.n}-NEW`, who: i.me, t: `探針單據 ${i.n}`, amt: 120, d: "2026-11-20", p: i.pid, st: "draft" } }] },
  // 這一場會議的與會者有成員（只是與會、在專案只能檢視時，會議欄位改得動，但上傳位不畫）
  { id: "meeting.upload", label: "會議四件套上傳位（上傳到專案硬碟）", needs: (i) => `!!OCC(${q(i.oc)})`, fe: (i) => `pmtCanMeeting(OCC(${q(i.oc)})) && pmCanLinkTo(P(${q(i.pid)}))`, change: () => [], server: (i, a) => uploadGate!(i, a) },
  // 第 26f 輪：專案硬碟路由的其他寫入（前端：檔案分頁「新增資料夾」、資料夾檢查器「編輯／搬移／刪除」、歸檔與檔案抽屜「搬到這裡」）
  { id: "drive.folder.create", label: "drive POST 建資料夾（檔案分頁「新增資料夾」）", fe: (i) => `pmCanLinkTo(P(${q(i.pid)}))`, change: () => [], server: gate("folderCreate") },
  { id: "drive.folder.patch", label: "drive PATCH 改名／搬移／可見性／刪除資料夾", needs: (i) => `!!pmFolder(${q(fldOf(i))})`, fe: (i) => `pmCanLinkTo(P(${q(i.pid)})) && !pmFolder(${q(fldOf(i))}).isSystem`, change: () => [], server: gate("folderPatch") },
  { id: "drive.file.file", label: "drive PATCH action:file 歸檔到專案資料夾", needs: (i) => `!!pmFolder(${q(fldOf(i))})`, fe: (i) => `pmCanLinkTo(P(${q(i.pid)}))`, change: () => [], server: gate("fileInto") },
  { id: "upload.finalize", label: "drive/uploads PATCH 完成自己發起的上傳", fe: (i) => `pmCanLinkTo(P(${q(i.pid)}))`, change: () => [], server: gate("settleOwn") },
  // 第 26j 輪（Owner #85）：另一位成員（工作台身分一樣是 lily）的收件。成員的畫面拿不到這一列（store 依交件人 Profile 過濾），
  // 伺服器也要拒；負責人看得到、改得動（與收件匣「交件人與負責人」同一條）。
  { id: "intake.edit-peer", label: "改另一位成員的收件", needs: (i) => `!!DB.intake.find((x) => x.id === ${q(peerIntakeOf(i))})`, fe: (i) => `(() => { const x = DB.intake.find((r) => r.id === ${q(peerIntakeOf(i))}); return !!x && (isOwner() || (x.st === 'draft' && x.who === DB.me)) })()`, change: (i) => [{ collection: "intake", id: peerIntakeOf(i), op: "update", after: { id: peerIntakeOf(i), who: PROBE_PEER_KEY, t: `改別人的收件 ${i.n}`, amt: 1, d: "2026-12-09", p: "", st: "draft" } }] },
  // 第 26l 輪（Owner #90）：另一位成員（自己的工作台身分）的報帳。成員的畫面拿不到這一列（store 只給自己的），伺服器也要拒；
  // 負責人看得到、改得動（核准前的內容）。
  { id: "reimb.edit-peer", label: "改另一位成員的報帳", needs: (i) => `!!DB.reimb.find((x) => x.id === ${q(peerReimbOf(i))})`, fe: (i) => `(() => { const r = DB.reimb.find((x) => x.id === ${q(peerReimbOf(i))}); return !!r && (isOwner() || r.who === DB.me) })()`, change: (i) => [{ collection: "reimb", id: peerReimbOf(i), op: "update", after: { id: peerReimbOf(i), who: PROBE_PEER_KEY, t: `改別人的報帳 ${i.n}`, amt: 1, st: "待送", d: "2026-12-09" } }] },
  // 第 26l 輪安全修正：連結（links）。另一位成員的私人連結誰都看不到（負責人也不行）、伺服器誰都不收；
  // 另一位成員的團隊連結：畫面 formLink 是「作者或負責人」才能改，伺服器同一條。
  { id: "link.edit-peer-private", label: "改另一位成員的私人連結", needs: (i) => `!!(DB.links || []).find((x) => x.id === ${q(peerLinkOf(i, "P"))})`, fe: (i) => `(() => { const e = (DB.links || []).find((x) => x.id === ${q(peerLinkOf(i, "P"))}); return !!e && (!e.author || e.author === DB.me || isOwner()) })()`, change: (i) => [{ collection: "links", id: peerLinkOf(i, "P"), op: "update", after: linkRow(peerLinkOf(i, "P"), "personal", `改別人的私人連結 ${i.n}`) }] },
  { id: "link.edit-peer-team", label: "改另一位成員的團隊連結", needs: (i) => `!!(DB.links || []).find((x) => x.id === ${q(peerLinkOf(i, "T"))})`, fe: (i) => `(() => { const e = (DB.links || []).find((x) => x.id === ${q(peerLinkOf(i, "T"))}); return !!e && (!e.author || e.author === DB.me || isOwner()) })()`, change: (i) => [{ collection: "links", id: peerLinkOf(i, "T"), op: "update", after: linkRow(peerLinkOf(i, "T"), "team", `改別人的團隊連結 ${i.n}`) }] },
  { id: "upload.fail-other", label: "drive/uploads PATCH 把負責人上傳中的檔標成失敗", fe: (i) => `(() => { const p = P(${q(i.pid)}); return !!p && (isOwner() || p.owner === DB.me) })()`, change: () => [], server: gate("settleOther") },
]

/** 情境表沒有對照到、需要人工查的寫入（命令集合）。 */
const COVERED = new Set(["projects", "issues", "milestones", "phases", "phaseCycles", "folders", "objectComments", "chatMessages", "txns", "periods", "rhythms", "commitments", "docs", "repos", "chatChannels", "docObjects", "threads", "occasions", "intake", "reimb", "links"])

function q(s: string) {
  return JSON.stringify(s)
}
/** 每個（情境×身分）另一位成員的收件（第 26j 輪）。 */
const peerIntakeOf = (i: Ids) => `IN-${i.n}-PEER`
/** 每個（情境×身分）另一位成員的連結（第 26l 輪安全修正）：P＝私人、T＝團隊。 */
const peerLinkOf = (i: Ids, k: "P" | "T") => `LNK-${i.n}-PEER${k}`
const linkRow = (id: string, space: string, title: string) => ({ id, url: `https://example.test/${id.toLowerCase()}`, title, titleAuto: false, day: "2026-12-09", author: PROBE_PEER_KEY, note: "", space, bornAt: 1765200000000 })
/** 每個（情境×身分）另一位成員的報帳（第 26l 輪）。 */
const peerReimbOf = (i: Ids) => `RMB-${i.n}-PEER`
/** 每個（情境×身分）專案裡負責人建的一個團隊資料夾（第 26f 輪）。 */
const fldOf = (i: Ids) => `FLD-${i.n}-D`

async function main() {
  // 被拒的命令服務層會印整段 stack（[operating] command failed）；探針自己會列出結果，這些只是雜訊
  for (const level of ["warn", "error"] as const) {
    const real = console[level]
    console[level] = (...a: unknown[]) => {
      const first = String(a[0] ?? "")
      if (first.startsWith("[operating] command failed") || first.startsWith("prisma:error")) return
      real(...a)
    }
  }
  const { db } = await import("../../src/lib/db")
  const { applyOperatingCommands, readOperatingVersion, OPERATING_WORKSPACE_SLUG } = await import("../../src/lib/services/operating-commands.service")
  const { findOperatingWorkspaceId, loadOperatingStore } = await import("../../src/lib/services/operating-store.service")
  const { WRITE_ENABLED_COLLECTIONS } = await import("../../src/lib/ui-data/yuanzhan/operating-commands")
  const { createV5State } = await import("../../src/lib/ui-data/yuanzhan/v5-state")
  const { mountAll } = await import("../operating-runtime-harness")

  const profiles = {
    yz: await db.profile.upsert({ where: { email: PROBE_OWNER_EMAIL }, create: { email: PROBE_OWNER_EMAIL, fullName: "Probe Owner", role: "OWNER" }, update: {}, select: { id: true, email: true } }),
    lily: await db.profile.upsert({ where: { email: PROBE_MEMBER_EMAIL }, create: { email: PROBE_MEMBER_EMAIL, fullName: "Probe Member", role: "PARTNER" }, update: {}, select: { id: true, email: true } }),
  }
  const who = (a: Actor) => ({
    user: { id: profiles[a].id, email: profiles[a].email, role: (a === "yz" ? "OWNER" : "PARTNER") as "OWNER" | "PARTNER" },
    seat: { email: profiles[a].email, actor: a, role: (a === "yz" ? "owner" : "member") as "owner" | "member", canSwitchActor: false },
  })

  let version = await readOperatingVersion()
  const send = async (a: Actor, label: string, changes: Change[]) => {
    const ref = `${TAG}-${label}`.slice(0, 64)
    const { user, seat } = who(a)
    const res = await applyOperatingCommands(user, seat, version, [{ clientRef: ref, op: changes[0].op, ent: "探針", label: ref, changes: changes as never }])
    version = res.version
    const rej = res.rejected.find((r) => r.clientRef === ref)
    return { applied: res.applied.includes(ref), code: rej?.code ?? "", message: rej?.message ?? "" }
  }

  // ---- 植入：每個（情境 × 身分）一組自己的列，互不干擾 ----
  const seedErrors: string[] = []
  const seedOk = async (a: Actor, label: string, changes: Change[]) => {
    const r = await send(a, label, changes).catch((e) => ({ applied: false, code: "throw", message: String(e) }))
    if (!r.applied) seedErrors.push(`${label}: ${r.code} ${r.message}`)
  }
  // 每個（情境 × 身分）一個自己的專案：前一個情境被接受的寫入（例如成員在專案裡建了工作，
  // 因此變成參與者）不會改變下一個情境的前提。
  const idsFor = new Map<string, Ids>()
  let n = 0
  for (const s of SCENARIOS) {
    for (const c of CTXS) {
      n++
      const k = `${TAG}-${n}`
      const pid = `PRJ-${k}`
      const flavor = { X: ["yz", "負責人帶·沒參與"], A: ["yz", "負責人帶·成員參與"], L: ["lily", "成員帶領"], V: ["yz", "負責人帶·成員只能檢視"], U: ["yz", "負責人帶·成員只有無編號工作"] }[c.project]
      await seedOk("yz", `project-${n}`, [
        { collection: "projects", id: pid, op: "create", after: { ...project(pid, flavor[0], `${k} ${flavor[1]}`), ...(c.project === "V" ? { members: { lily: "view" } } : {}) } },
        ...(c.project === "A" ? [{ collection: "issues", id: `ISS-${k}-L`, op: "create" as const, after: issue(`ISS-${k}-L`, pid, "lily") }] : []),
      ])
      // 無編號工作只能直接寫資料庫（命令一定帶編號）；標題帶 RUN，收尾時一起清掉
      if (c.project === "U") {
        const seedPool = new Pool({ connectionString: dbUrl })
        const r = await seedPool
          .query(`insert into project_tasks (project_id, title, owner_key, operating_status, updated_at) select project_id, $2, 'lily', 'Todo', now() from operating_project_profiles where workbench_ref = $1`, [pid, `${TAG} 無編號工作 ${k}`])
          .catch((e) => ({ rowCount: 0, error: String(e) }))
        await seedPool.end()
        if (r.rowCount !== 1) seedErrors.push(`unnumbered-task-${n}: ${"error" in r ? r.error : "專案沒有寫進資料庫"}`)
      }
      const ids: Ids = { ord: n, pid, iss: `ISS-${k}`, ms: `MS-${k}`, ph: `PH-${k}`, cy: `CY-${k}`, ch: `CH-${k}`, msg: `MSG-${k}`, n: k, me: c.actor, period: `2033-${String((n % 12) + 1).padStart(2, "0")}`, rh: `RH-${k}`, cm: `CMT-${k}`, doc: `DOC-${k}`, ag: `DOC-AG-${k}-${c.project}`, th: `TH-${k}`, oc: `OCC-${k}` }
      idsFor.set(`${s.id}|${c.key}`, ids)
      await seedOk("yz", `seed-${n}`, [
        { collection: "issues", id: ids.iss, op: "create", after: issue(ids.iss, pid, "yz") },
        { collection: "milestones", id: ids.ms, op: "create", after: milestone(ids.ms, pid, `探針里程碑 ${ids.ms}`) },
        { collection: "phaseCycles", id: ids.cy, op: "create", after: cycle(ids.cy, pid, 1000, n) },
        { collection: "chatChannels", id: ids.ch, op: "create", after: { id: ids.ch, projectId: pid, kind: "MAIN", name: `頻道 ${k}`, topic: "", readOnly: false, archived: false, sortOrder: n, author: "yz" } },
        { collection: "rhythms", id: ids.rh, op: "create", after: rhythm(ids.rh, pid, ["yz"]) },
        { collection: "docs", id: ids.doc, op: "create", after: sourceDoc(ids.doc, `探針文件 ${k}`) },
        { collection: "commitments", id: ids.cm, op: "create", after: commitment(ids.cm, pid, ids.doc) },
        { collection: "chatChannels", id: `${ids.ch}-T`, op: "create", after: channel(`${ids.ch}-T`, pid, "yz") },
        { collection: "chatChannels", id: `${ids.ch}-L`, op: "create", after: channel(`${ids.ch}-L`, pid, "lily") },
        { collection: "docObjects", id: ids.ag, op: "create", after: agendaTask(ids.ag, agOwnerOf(ids), s.id === "agenda.reopen" ? { doneAt: AG_DONE, closedBy: "yz" } : {}) },
        // 解凍情境的 repo 一開始就是凍結的
        { collection: "repos", id: pid, op: "create", after: repo(s.id === "repo.unfreeze") },
        { collection: "threads", id: ids.th, op: "create", after: thread(ids.th, pid, [THREAD_FIRST]) },
        { collection: "issues", id: `${ids.iss}-U`, op: "create", after: issue(`${ids.iss}-U`, pid, "") },
        { collection: "occasions", id: ids.oc, op: "create", after: meeting(ids.oc, pid, s.id === "meeting.upload" ? { actorIds: ["yz", "lily"] } : {}) },
        { collection: "folders", id: fldOf(ids), op: "create", after: { id: fldOf(ids), projectId: pid, parentId: "", kind: "GENERIC", visibility: "INTERNAL_ONLY", name: `探針資料夾 ${k}`, sortOrder: 10, isSystem: false, space: "team", author: "yz", note: "" } },
      ])
    }
  }
  if (seedErrors.length) {
    console.error(`植入失敗 ${seedErrors.length} 項：\n  ${seedErrors.slice(0, 10).join("\n  ")}`)
    await cleanup()
    process.exit(2)
  }

  // ---- 前端：以各身分掛載 runtime，求權限函式 ----
  const workspaceId = await findOperatingWorkspaceId(OPERATING_WORKSPACE_SLUG)
  if (!workspaceId) throw new Error("工作區不存在")
  {
    const { canUploadToProjectDrive } = await import("../../src/lib/services/drive-route-actor")
    const { resolveWorkbenchRowId } = await import("../../src/lib/services/operating-commands.service")
    uploadGate = async (i, a) => {
      const ok = await canUploadToProjectDrive({ profileId: profiles[a].id, workspaceId, seat: a }, resolveWorkbenchRowId("projects", i.pid))
      return { applied: ok, code: ok ? "" : "forbidden", message: ok ? "" : "drive/uploads 403（只能檢視、沒參與）" }
    }
    // 第 26f 輪：上傳情境的資產（上傳中），一筆自己發起、一筆負責人發起
    const { projectWriteDenial, folderWriteDenial, uploadSettleDenial } = await import("../../src/lib/services/drive-route-actor")
    const assets = new Map<string, { own: string; other: string }>()
    for (const s of SCENARIOS.filter((x) => UPLOAD_SCENARIOS.has(x.id))) {
      for (const c of CTXS) {
        const i = idsFor.get(`${s.id}|${c.key}`)!
        const projectId = resolveWorkbenchRowId("projects", i.pid)
        const mk = async (author: Actor, tag: string) =>
          (await db.operatingAsset.create({
            data: { workspaceId, refCode: `AST-${i.n}-${tag}`, kind: "pdf", displayName: `探針上傳 ${i.n}-${tag}.pdf`, bucket: `probe-${RUN}`, objectKey: `operating/${workspaceId}/project/${projectId}/2026-12/${i.n}-${tag}.pdf`, sizeBytes: 10, status: "uploading", space: "team", authorKey: author, origin: "library", projectId },
            select: { id: true },
          })).id
        assets.set(i.n, { own: await mk(c.actor, "OWN"), other: await mk("yz", "YZ") })
      }
    }
    // 第 26j 輪：另一位成員的收件，直接寫進資料庫（交件人 Profile＝另一位成員；第 26l 輪起工作台身分也是他自己的）
    const peer = await db.profile.upsert({ where: { email: PROBE_PEER_EMAIL }, create: { email: PROBE_PEER_EMAIL, fullName: "Probe Peer", role: "PARTNER" }, update: {}, select: { id: true } })
    for (const c of CTXS) {
      const i = idsFor.get(`intake.edit-peer|${c.key}`)!
      await db.operatingIntakeItem.create({
        data: { id: resolveWorkbenchRowId("intake", peerIntakeOf(i)), workspaceId, workbenchRef: peerIntakeOf(i), actorKey: PROBE_PEER_KEY, actorProfileId: peer.id, title: `${TAG} 另一位成員的收件 ${i.n}`, amount: 100, status: "draft" },
      })
      // 第 26l 輪安全修正：另一位成員的私人連結與團隊連結
      for (const [sid, k, space] of [["link.edit-peer-private", "P", "personal"], ["link.edit-peer-team", "T", "team"]] as const) {
        const li = idsFor.get(`${sid}|${c.key}`)!
        await db.operatingDocObject.create({
          data: { id: resolveWorkbenchRowId("links", peerLinkOf(li, k)), workspaceId, workbenchRef: peerLinkOf(li, k), kind: "link", title: `${TAG} 另一位成員的連結 ${li.n}`, authorKey: PROBE_PEER_KEY, payload: { url: `https://example.test/${peerLinkOf(li, k).toLowerCase()}`, note: "", space, bornAt: 1765200000000 } },
        })
      }
      // 第 26l 輪：另一位成員的報帳（待送）
      const r = idsFor.get(`reimb.edit-peer|${c.key}`)!
      await db.operatingReimbursement.create({
        data: { id: resolveWorkbenchRowId("reimb", peerReimbOf(r)), workspaceId, workbenchRef: peerReimbOf(r), actorKey: PROBE_PEER_KEY, title: `${TAG} 另一位成員的報帳 ${r.n}`, amount: 100, status: "待送" },
      })
    }
    const verdict = (denied: string | null) => ({ applied: !denied, code: denied ? "forbidden" : "", message: denied ?? "" })
    const member = (a: Actor) => ({ profileId: profiles[a].id, workspaceId, seat: a })
    driveGates.folderCreate = async (i, a) => verdict(await projectWriteDenial(member(a), resolveWorkbenchRowId("projects", i.pid), "建立資料夾"))
    driveGates.folderPatch = async (i, a) => verdict(await folderWriteDenial(member(a), resolveWorkbenchRowId("folders", fldOf(i)), "整理資料夾"))
    driveGates.fileInto = async (i, a) => verdict(await folderWriteDenial(member(a), resolveWorkbenchRowId("folders", fldOf(i)), "整理檔案"))
    driveGates.settleOwn = async (i, a) => verdict(await uploadSettleDenial(member(a), resolveWorkbenchRowId("projects", i.pid), assets.get(i.n)!.own))
    driveGates.settleOther = async (i, a) => verdict(await uploadSettleDenial(member(a), resolveWorkbenchRowId("projects", i.pid), assets.get(i.n)!.other))
  }
  const runtimeCopy = instrumentedRuntime()
  const realFetch = globalThis.fetch
  ;(globalThis as { fetch: unknown }).fetch = async () => new Response("{}", { status: 200, headers: { "content-type": "application/json" } })
  const feVerdicts = new Map<string, { ok: boolean; error?: string }>()
  for (const actor of ["yz", "lily"] as Actor[]) {
    const store = await loadOperatingStore(workspaceId, profiles[actor].id)
    const { seat } = who(actor)
    const mounted = (await mountAll("empty", runtimeCopy, () => JSON.parse(JSON.stringify(createV5State("empty", seat, null, "database", store as never, version))) as Record<string, unknown>, { walk: false })) as unknown as {
      root: { __probeEval?: (expr: string) => unknown }
      workbench: { destroy(): void }
    }
    const evalIn = mounted.root.__probeEval
    if (!evalIn) throw new Error("runtime 沒有注入成功（mountV5 的開頭改了？）")
    const me = evalIn("DB.me")
    if (me !== actor) throw new Error(`掛載的身分是 ${String(me)}，不是 ${actor}`)
    for (const s of SCENARIOS) {
      for (const c of CTXS.filter((x) => x.actor === actor)) {
        const ids = idsFor.get(`${s.id}|${c.key}`)!
        const expr = s.fe(ids)
        try {
          if (s.needs && !evalIn(s.needs(ids))) {
            feVerdicts.set(`${s.id}|${c.key}`, { ok: false })
            continue
          }
          feVerdicts.set(`${s.id}|${c.key}`, { ok: !!evalIn(expr) })
        } catch (error) {
          feVerdicts.set(`${s.id}|${c.key}`, { ok: false, error: `${expr} → ${(error as Error).message}` })
        }
      }
    }
    mounted.workbench.destroy()
  }
  ;(globalThis as { fetch: unknown }).fetch = realFetch

  // ---- 伺服器：同一身分送出命令 ----
  type Row = { scenario: string; label: string; ctx: string; ctxLabel: string; fe: boolean; server: boolean; serverCode: string; serverMessage: string; feError?: string }
  const rows: Row[] = []
  const readAgenda = async (id: string) => ((((await db.operatingDocObject.findFirst({ where: { workbenchRef: id }, select: { payload: true } }))?.payload ?? {}) as { agenda?: Record<string, unknown> }).agenda ?? {}) as Record<string, unknown>
  for (const s of SCENARIOS) {
    for (const c of CTXS) {
      const ids = idsFor.get(`${s.id}|${c.key}`)!
      const fe = feVerdicts.get(`${s.id}|${c.key}`)!
      const r = await (s.server ? s.server(ids, c.actor) : send(c.actor, `${s.id}-${c.key}`, s.change(ids))).catch((e) => ({ applied: false, code: "throw", message: String(e) }))
      if (r.applied && s.effect && !(await s.effect(ids, readAgenda))) Object.assign(r, { applied: false, code: "kept", message: "照收但沿用資料庫值（沒有生效）" })
      rows.push({ scenario: s.id, label: s.label, ctx: c.key, ctxLabel: c.label, fe: fe.ok, server: r.applied, serverCode: r.code, serverMessage: r.message, feError: fe.error })
    }
  }

  // ---- 報表 ----
  const PERMISSION_CODES = new Set(["forbidden", "period_closed", "", "kept"])
  const broken = rows.filter((r) => r.feError || (!r.server && !PERMISSION_CODES.has(r.serverCode)))
  const mismatch = rows.filter((r) => !broken.includes(r) && r.fe !== r.server)
  console.log(`\n守門一致探針  代號 ${RUN}  情境 ${SCENARIOS.length} × 身分 ${CTXS.length}\n`)
  const head = ["情境".padEnd(22), ...CTXS.map((c) => c.key.padEnd(14))].join("")
  console.log(head)
  for (const s of SCENARIOS) {
    const cells = CTXS.map((c) => {
      const r = rows.find((x) => x.scenario === s.id && x.ctx === c.key)!
      const mark = broken.includes(r) ? "??" : r.fe === r.server ? "  " : "✗ "
      return `${mark}前${r.fe ? "可" : "擋"}/伺${r.server ? "收" : "拒"}`.padEnd(14)
    })
    console.log([`${s.id}`.padEnd(22), ...cells].join(""))
  }
  if (mismatch.length) {
    console.log(`\n不一致 ${mismatch.length} 筆：`)
    for (const r of mismatch) {
      const kind = r.fe && !r.server ? "前端放行但伺服器拒絕（使用者填完才被打回）" : "前端擋下但伺服器接受（入口藏了、API 仍可寫）"
      console.log(`  ✗ ${r.label}［${r.ctxLabel}］：${kind}${r.serverMessage ? `｜伺服器：${r.serverMessage}` : ""}`)
    }
  }
  if (broken.length) {
    console.log(`\n無法判定 ${broken.length} 筆（探針的列或權限函式需要更新）：`)
    for (const r of broken) console.log(`  ?? ${r.label}［${r.ctxLabel}］${r.feError ? `前端：${r.feError}` : `伺服器：${r.serverCode} ${r.serverMessage}`}`)
  }

  // 兩邊一致、但都讓「沒參與成員」寫進別人的專案：不算不一致，列出來給人判斷規則對不對
  const bothOpen = rows.filter((r) => r.ctx === "member-out" && r.fe && r.server)
  if (bothOpen.length) {
    console.log(`\n注意：兩邊都放行「沒參與成員」${bothOpen.length} 筆（一致，但請確認規則本來就允許）：`)
    for (const r of bothOpen) console.log(`  ! ${r.label}`)
  }

  // ---- 基準檔 ----
  const baselineFile = path.join(REPO_ROOT, "scripts/probes/guard-baseline.json")
  const keyOf = (r: Row) => `${r.scenario}|${r.ctx}|fe=${r.fe ? "allow" : "deny"}|server=${r.server ? "accept" : "reject"}`
  const current = mismatch.map(keyOf).sort()
  if (args["write-baseline"]) {
    fs.writeFileSync(baselineFile, JSON.stringify({ note: "main 上既有、尚未修的前端／伺服器守門不一致。修好後移除；新增的不一致不得加進來。", generatedAt: new Date().toISOString(), entries: mismatch.map((r) => ({ key: keyOf(r), label: r.label, ctx: r.ctxLabel })) }, null, 2) + "\n")
    console.log(`寫入基準檔 ${path.relative(REPO_ROOT, baselineFile)}：${mismatch.length} 筆`)
  }
  const known = new Set<string>(fs.existsSync(baselineFile) ? (JSON.parse(fs.readFileSync(baselineFile, "utf8")).entries as Array<{ key: string }>).map((e) => e.key) : [])
  const fresh = current.filter((k) => !known.has(k))
  const fixed = [...known].filter((k) => !current.includes(k))
  if (current.length - fresh.length) console.log(`\nKNOWN 既有不一致（基準檔，main 就有，待修）：\n  ${current.filter((k) => known.has(k)).join("\n  ")}`)
  if (fixed.length) console.log(`\n基準檔裡已經一致 ${fixed.length} 筆（修好了，請從基準檔移除）：\n  ${fixed.join("\n  ")}`)
  if (fresh.length) console.log(`\nNEW 新增不一致：\n  ${fresh.join("\n  ")}`)

  // ---- 手查清單 ----
  const uncovered = WRITE_ENABLED_COLLECTIONS.filter((c) => !COVERED.has(c))
  const checklist = [
    "# 守門一致：需要人工對照的寫入入口",
    "",
    "自動探針（scripts/probes/guard-consistency.mts）只涵蓋情境表裡的命令。以下集合的寫入入口請實作 agent 逐條手查：",
    "以負責人、參與成員、沒參與成員三種身分，確認「畫面有入口／按鈕可按」與「伺服器接受」一致；不一致就修其中一邊。",
    "",
    ...uncovered.map((c) => `- [ ] \`${c}\`：建立／修改／刪除的入口（畫面權限函式 ↔ operating-commands.service.ts 的 apply 函式）`),
    "",
    "另外自動化做不到的：",
    "- [ ] 專案刪除、轉移帶領人（畫面入口散在總表與檢查器，沒有單一權限函式）",
    "- [ ] 非命令管線的寫入：/api/company/operating/uploads、drive/cloud、ai/*（POST/PATCH/DELETE 各自守門）；drive（POST／PATCH）與 drive/uploads（POST／PATCH）已在情境表（第 26c、26f 輪）",
    "- [ ] 已結帳月份（period_closed）的交易／發票／出勤：畫面唯讀與伺服器拒絕是否一致",
    "- [ ] 推導列（derivedFrom）：opGuard() 與 guardDerived() 是否一致",
  ].join("\n")
  const checklistFile = typeof args.checklist === "string" ? args.checklist : path.join(os.tmpdir(), "personal-os-probes", "guard-checklist.md")
  fs.mkdirSync(path.dirname(checklistFile), { recursive: true })
  fs.writeFileSync(checklistFile, checklist + "\n")
  console.log(`\n手查清單（${uncovered.length} 個集合＋4 項）：${checklistFile}`)

  const fail = args.strict ? mismatch.length > 0 : fresh.length > 0
  console.log(`\nGUARDS: ${broken.length ? "INCOMPLETE" : fail ? "FAIL" : "PASS"}`)
  process.exitCode = broken.length ? 2 : fail ? 1 : 0
  if (!args.keep) await cleanup()
}

/**
 * runtime.js 的暫存副本：在 mountV5 開頭注入 `root.__probeEval`，讓探針在同一個閉包裡呼叫權限函式。
 * `@/` 改成絕對路徑，讓副本放在暫存目錄也找得到依賴。src/ 裡的檔案不動。
 */
function instrumentedRuntime(): string {
  const src = fs.readFileSync(path.join(REPO_ROOT, "src/components/yuanzhan/v5/runtime.js"), "utf8")
  const anchor = "export function mountV5(root, initialState, hooks={}){"
  if (!src.includes(anchor)) throw new Error("runtime.js 找不到 mountV5 的開頭，探針需要更新")
  const out = src
    .replace(anchor, `${anchor}\nroot.__probeEval = (__expr) => eval(__expr);`)
    .replace(/from '@\//g, `from '${path.join(REPO_ROOT, "src")}/`)
  const dir = path.join(os.tmpdir(), "personal-os-probes")
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `runtime-guard-${RUN}.js`)
  fs.writeFileSync(file, out)
  return file
}

async function cleanup() {
  const pool = new Pool({ connectionString: dbUrl })
  try {
    const cols = await pool.query<{ table_name: string; column_name: string }>(
      `select c.table_name, c.column_name from information_schema.columns c
         join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
        where c.table_schema = 'public' and t.table_type = 'BASE TABLE'
          and c.data_type in ('text', 'character varying', 'json', 'jsonb', 'ARRAY') and c.table_name <> '_prisma_migrations'`,
    )
    let pending = cols.rows
    for (let pass = 0; pass < 6 && pending.length; pass++) {
      const retry: typeof pending = []
      for (const { table_name, column_name } of pending) {
        await pool.query(`delete from "${table_name}" where "${column_name}"::text like $1`, [`%${RUN}%`]).catch(() => retry.push({ table_name, column_name }))
      }
      pending = retry
    }
  } finally {
    await pool.end()
  }
  for (const f of fs.readdirSync(path.join(os.tmpdir(), "personal-os-probes")).filter((x) => x.includes(RUN))) fs.rmSync(path.join(os.tmpdir(), "personal-os-probes", f), { force: true })
}

main()
  .catch(async (error) => {
    console.error("探針執行失敗：", error)
    await cleanup().catch(() => {})
    process.exitCode = 2
  })
  .finally(() => setTimeout(() => process.exit(process.exitCode ?? 0), 50))
