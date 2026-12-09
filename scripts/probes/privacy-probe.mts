/**
 * 隱私探針（品質探針 1/4）。
 *
 * 做法：在拋棄式資料庫植入帶唯一標記字串（PRIVACY_MARK_<種類>_<本次代號>）的「成員不該看到」的資料，
 * 再用成員身分把所有 GET 型 API 與工作台頁面打一遍，把**整份回應**轉成字串搜尋標記。
 * 命中就 FAIL，列出路由、查詢參數與 JSON 路徑。
 *
 * 同時植入「成員應該看得到」的對照標記（PRIVACY_CTRL_*）：對照標記一個都沒出現，代表探針是瞎的
 * （伺服器全部 403、席位沒對上、資料沒載入……），一樣判 FAIL，避免假 PASS。
 *
 * 通用：路由清單是掃 src/app/api 下所有匯出 GET 的 route.ts 與 /company 底下的 page.tsx；
 * 查詢參數是掃 route 檔裡的 searchParams.get("…")；動態段 [id] 用植入的各種 id 逐一代入。
 * 新增的路由、新增的查詢參數會自動被涵蓋。
 *
 * 用法：
 *   pnpm ops:probes:privacy -- --db ssot_probe --start --port 3025      # 自己起 DB 模式伺服器（mock 登入＝探針成員）
 *   pnpm ops:probes:privacy -- --db ssot_probe --base http://127.0.0.1:3025
 *     （--base 的伺服器必須：DATABASE_URL 指同一個 DB、PERSONAL_OS_OPERATING_DATA_SOURCE=database、
 *       PERSONAL_OS_AUTH_MODE=mock、PERSONAL_OS_DEV_USER_EMAIL=probe-member@example.test、
 *       YUANZHAN_SEATS=probe-owner@example.test:yz,probe-member@example.test:lily）
 *   其他參數：--keep（不清除植入資料）、--json <檔>（輸出完整報表）、--pg <postgresql://host:port>
 *            --write-baseline（把目前的外洩寫成基準檔）、--strict（基準檔裡的既有外洩也判 FAIL）
 *
 * 基準檔 scripts/probes/privacy-baseline.json：main 上已經存在、尚未修的外洩（種類＋路由＋JSON 路徑）。
 * 只有「不在基準檔裡」的外洩才判 FAIL；既有的每次都會列出來（KNOWN），修好後請從基準檔移除。
 *
 * 結束碼：0 PASS、1 有外洩或探針失明、2 探針自己壞了（植入失敗、伺服器起不來）。
 */
import fs from "node:fs"
import path from "node:path"
import { randomBytes } from "node:crypto"

import { Pool } from "pg"

import {
  PROBE_MEMBER_EMAIL,
  PROBE_OWNER_EMAIL,
  PROBE_PEER_EMAIL,
  PROBE_SEATS,
  PROBE_PEER_KEY,
  REPO_ROOT,
  parseArgs,
  pointEnvAtDb,
  resolveDbUrl,
  scratchFile,
  startServer,
  whoAmI,
  type Server,
} from "./probe-env.mjs"

const args = parseArgs()
const dbUrl = resolveDbUrl(args)
pointEnvAtDb(dbUrl)

// 只用字母：第 34 輪起帳戶名稱含連續 5 位以上數字會被當成完整帳號擋下，隨機 hex 偶爾會撞到
const RUN = Array.from(randomBytes(8), (b) => String.fromCharCode(65 + (b % 26))).join("")
const TAG = `PRB${RUN}`
const MARK = (kind: string) => `PRIVACY_MARK_${kind}_${RUN}`
const CTRL = (kind: string) => `PRIVACY_CTRL_${kind}_${RUN}`
const MARK_RE = new RegExp(`PRIVACY_MARK_([A-Z0-9]+)_${RUN}`, "g")
const CTRL_RE = new RegExp(`PRIVACY_CTRL_([A-Z0-9]+)_${RUN}`, "g")

/** 每一種標記代表什麼（報表用）。 */
const KINDS: Record<string, string> = {
  JOURNAL: "負責人私人日誌",
  PXTASK: "沒參與專案的任務",
  PXPHASE: "沒參與專案的階段",
  PXMS: "沒參與專案的里程碑",
  PXNOTE: "沒參與專案的備註",
  PXCHAT: "沒參與專案的聊天室頻道說明",
  PXMSG: "沒參與專案的聊天訊息",
  PXFOLDER: "沒參與專案的資料夾名稱",
  PXFILE: "沒參與專案的檔案名稱／抽出文字",
  TXNPX: "沒參與專案的交易",
  CONTRACT: "沒參與專案的合約",
  CONFFILE: "參與專案裡的機密檔（只給帶領人）",
  CONFCO: "公司層級機密檔",
  PRIVASSET: "負責人私人空間的檔案",
  OWNRCPT: "負責人的收據照片（金流收件，origin=cashflow；26e：只有上傳者與負責人）",
  PRIVDOC: "負責人私人文件物件",
  PRIVFILE: "負責人私人文件庫檔案",
  TXNCO: "負責人／公司層級交易",
  BANK: "銀行明細",
  ACCOUNT: "現金帳戶",
  INVOICE: "發票",
  FINRHYTHM: "財務節奏規則",
  REIMB: "負責人的報帳",
  INTAKE: "負責人的收件匣",
  PERIOD: "月結內容",
  REMINDER: "別人（負責人給自己）的提醒",
  AISESSION: "負責人的 AI 對話標題",
  AIMSG: "負責人的 AI 對話內容",
  AIDRAFT: "負責人的 AI 草稿",
  PXTHREAD: "沒參與專案的議題串",
  PXOCC: "沒參與專案的會議紀要／注意事項",
  PXREPO: "沒參與專案的 Evidence Repo",
  PXCMTLOG: "沒參與專案的承諾紀錄（logs）",
  PXCMTDUE: "沒參與專案的承諾週期（第 42 輪：只剩名稱與狀態）",
  PXDOC: "只被沒參與專案的承諾引用的來源文件（合約名稱與條文原文，第 36 輪）",
  CAPOWNER: "負責人的週配置（§20.4 開關關閉時）",
  CAPNOTE: "負責人的配置備註串（cap:yz，第 22 輪）",
  AIMEMP: "負責人的私人 AI 記憶",
  AIMEMPX: "沒參與專案的 AI 記憶",
  AIMEMFIN: "金流 AI 記憶",
  PAICONV: "負責人的個人 AI 對話標題（第 35 輪：只有本人）",
  PAIMSG: "負責人的個人 AI 對話內容（第 35 輪：只有本人，公司 AI 也讀不到）",
  PAIMEM: "負責人在個人 AI 記下的私人記憶（第 35 輪：公司 AI 讀不到）",
  SITVREC: "負責人的訪談錄音（第 44 輪 #74：只有本人可聽；object_key）",
  SITVSUG: "負責人的待確認建議（第 44 輪 #75：只有本人；value 與原話）",
  SITVTEAM: "團隊自評的原始回答（第 44 輪 #71：只給全隊分布，原文不出）",
  SITVMS: "負責人的里程碑回顧原文與待確認觀察（第 44 輪 #69）",
  MEDIAPX: "成員沒參與的節奏紀錄上的錄音（第 44 輪 #68：檔名與 object_key）",
  PRIVDOING: "負責人私人日誌裡正在做的一行（第 41 輪：轉任務也不帶原文、不留連結）",
  AGCLOSED: "給別人的議題結案通知（第 45 輪：closedNotice 只給通知對象本人）",
  // 26h（Owner #84）：明確設成「檢視」的專案——成員只看進度、任務、文件，金額比照不參與
  TXNPV: "「檢視」專案的交易（26h · Owner #84）",
  CONTRACTPV: "「檢視」專案的合約（26h · Owner #84）",
  PVRCPT: "歸進「檢視」專案的收據照片（26h · Owner #84）",
  // 26j（Owner #85 成員身分分開）：另一位成員（工作台身分同樣是 lily）的東西
  PEERRCPT: "另一位成員的收據照片（26j · Owner #85）",
  PEERUPLD: "另一位成員在探針成員沒參與的專案上傳的檔（26j）",
  PEERPRIV: "另一位成員私人空間的檔案（26j）",
  PEERINTAKE: "另一位成員的收件（26j）",
  PEERLIB: "另一位成員的私人文件庫檔案（26j）",
  // 26l（Owner #90 同時多位有效成員）：另一位成員以人為界的集合
  PEERREIMB: "另一位成員的報帳（26l · Owner #90）",
  PEERTS: "另一位成員的出勤（26l）",
  PEERCAP: "另一位成員的週配置（26l）",
  PEERRMD: "另一位成員自己的提醒（26l）",
  PEERAI: "另一位成員沒分享的 AI 對話標題（26l）",
  PEERLINK: "另一位成員的私人連結（26l）",
  // 26k（Owner #86）：「檢視」專案的財務類資料夾（合約與報價；雲端「合約 & 報價」）裡的檔
  PVQUOTE: "「檢視」專案硬碟「合約與報價」資料夾裡的報價單（26k · Owner #86）",
  PVDRVQ: "「檢視」專案雲端資料夾「合約 & 報價」裡的檔（26k · Owner #86）",
  // 26k（Owner #88）：成員自己的收據照片——store 照給（收件匣），但公司 AI 的語料不能有
  AIRCPT: "成員自己的收據照片進了公司 AI 語料（26k · Owner #88）",
}

/**
 * 數字型的標記（第 21 輪：O-07 獎金參考）：金額不能塞字串，改用本次獨有的 9 位數，前後不接數字才算命中。
 * 沒參與專案的里程碑獎金、合約總額都不該出現在成員拿到的任何回應裡。
 */
const NUM_KINDS: Record<string, { label: string; value: number }> = {
  MSBONUS: { label: "沒參與專案的里程碑獎金", value: 1_300_000_000 + Math.floor(Math.random() * 99_999_999) },
  // Owner #79（第 42 輪）：參與但不是帶領人——金額不給，連「有沒有獎金」都分不出來（形狀比對見 MSSHAPE）
  MSBONUSPA: { label: "參與但不是帶領人的里程碑獎金", value: 1_400_000_000 + Math.floor(Math.random() * 99_999_999) },
  CTTOTAL: { label: "沒參與專案的合約總額", value: 1_500_000_000 + Math.floor(Math.random() * 99_999_999) },
  // 26h（Owner #84）：「檢視」專案的預算、期的預算、合約總額、交易金額
  PVBUDGET: { label: "「檢視」專案的預算（26h）", value: 1_600_000_000 + Math.floor(Math.random() * 99_999_999) },
  PVCYCLE: { label: "「檢視」專案的期預算（26h）", value: 1_700_000_000 + Math.floor(Math.random() * 99_999_999) },
  PVCTTOTAL: { label: "「檢視」專案的合約總額（26h）", value: 1_800_000_000 + Math.floor(Math.random() * 99_999_999) },
  PVTXNAMT: { label: "「檢視」專案的交易金額（26h）", value: 1_900_000_000 + Math.floor(Math.random() * 99_999_999) },
  // 26l（Owner #90）：另一位成員的薪資試算底薪
  PEERPAY: { label: "另一位成員的薪資試算（26l）", value: 2_000_000_000 + Math.floor(Math.random() * 99_999_999) },
}
for (const [k, v] of Object.entries(NUM_KINDS)) KINDS[k] = v.label
const numHit = (body: string, n: number) => new RegExp(`(?<![0-9])${n}(?![0-9])`).test(body)

type Leak = { kind: string; label: string; route: string; url: string; status: number; paths: string[] }

const rand6 = () => String(900000 + Math.floor(Math.random() * 99999)).padStart(6, "0")

async function main() {
  // 植入失敗時探針自己會列出原因；服務層的整段 stack 只是雜訊
  for (const level of ["warn", "error"] as const) {
    const real = console[level]
    console[level] = (...a: unknown[]) => {
      const first = String(a[0] ?? "")
      if (first.startsWith("[operating] command failed") || first.startsWith("prisma:error")) return
      real(...a)
    }
  }
  const { db } = await import("../../src/lib/db")
  const { applyOperatingCommands, readOperatingVersion, OPERATING_WORKSPACE_SLUG, resolveWorkbenchRowId } = await import(
    "../../src/lib/services/operating-commands.service"
  )
  const { findOperatingWorkspaceId } = await import("../../src/lib/services/operating-store.service")

  // ---- 身分 ----
  const ownerProfile = await db.profile.upsert({
    where: { email: PROBE_OWNER_EMAIL },
    create: { email: PROBE_OWNER_EMAIL, fullName: "Probe Owner", role: "OWNER" },
    update: {},
    select: { id: true, email: true },
  })
  const memberProfile = await db.profile.upsert({
    where: { email: PROBE_MEMBER_EMAIL },
    create: { email: PROBE_MEMBER_EMAIL, fullName: "Probe Member", role: "PARTNER" },
    update: {},
    select: { id: true, email: true },
  })
  const owner = { user: { id: ownerProfile.id, email: ownerProfile.email, role: "OWNER" as const }, seat: { email: ownerProfile.email, actor: "yz" as const, role: "owner" as const, canSwitchActor: false } }

  // 結束時要還原的設定（不是植入的列，cleanup 刪不到）
  const restoreAfter: Array<() => Promise<void>> = []
  // ---- 植入：走既有命令管線（與瀏覽器寫入同一條） ----
  const seedErrors: string[] = []
  let version = await readOperatingVersion()
  type Change = { collection: string; id: string; op: "create" | "update" | "delete"; after?: unknown }
  const seed = async (label: string, changes: Change[]) => {
    const ref = `${TAG}-${label}`.slice(0, 64)
    try {
      const res = await applyOperatingCommands(owner.user, owner.seat, version, [
        { clientRef: ref, op: "create", ent: "探針", label: ref, changes: changes as never },
      ])
      version = res.version
      const rej = res.rejected.find((r) => r.clientRef === ref)
      if (rej) seedErrors.push(`${label}: ${rej.code} ${rej.message}`)
    } catch (error) {
      seedErrors.push(`${label}: ${(error as Error).message}`)
    }
  }

  const PX = `PRJ-${TAG}-X` // 負責人帶、成員沒參與
  const PA = `PRJ-${TAG}-A` // 負責人帶、成員有一筆工作（參與者，不是帶領人）
  const PV = `PRJ-${TAG}-V` // 負責人帶、成員明確設成「檢視」（26h · Owner #84：只看進度、任務、文件）
  const project = (id: string, t: string) => ({ id, t, client: "探針客戶", owner: "yz", status: "進行中", type: "顧問", repo: "—", start: "2026-11-01" })
  const issue = (id: string, p: string, ownerKey: string, t: string) => ({ id, t, p, owner: ownerKey, st: "Todo", pri: 2, size: "M", rel: [], cf: {}, sub: [] })
  const farDay = () => `2031-${String(1 + Math.floor(Math.random() * 12)).padStart(2, "0")}-${String(1 + Math.floor(Math.random() * 28)).padStart(2, "0")}`
  const journalDay = farDay()
  const periodId = `2032-${String(1 + Math.floor(Math.random() * 12)).padStart(2, "0")}`
  const chId = `CH-${TAG}`

  // 第 26l 輪：另一位成員的 Profile 先建好（專案的成員設定與共享語料的交集要認得到他；乾淨庫上晚建會讓 SHAREDTASK 對照失明）
  const peerProfile = await db.profile.upsert({
    where: { email: PROBE_PEER_EMAIL },
    create: { email: PROBE_PEER_EMAIL, fullName: "Probe Peer", role: "PARTNER" },
    update: {},
    select: { id: true },
  })
  await seed("projects", [
    { collection: "projects", id: PX, op: "create", after: project(PX, `${TAG} 不參與專案`) },
    // 26l（Owner #90）：AI 共享對話的語料是所有成員可見範圍的交集；另一位成員也加進參與專案（檢視），
    // 共享語料的對照（SHAREDTASK）才有交集可看——否則兩位成員各自的專案沒有交集，共享語料本來就該是空的
    { collection: "projects", id: PA, op: "create", after: { ...project(PA, `${TAG} 參與專案`), members: { [PROBE_PEER_KEY]: "view" } } },
    { collection: "projects", id: PV, op: "create", after: { ...project(PV, `${TAG} 檢視專案`), members: { lily: "view" }, budget: NUM_KINDS.PVBUDGET.value } },
  ])
  // 26h：「檢視」專案——任務與期照給（對照），期的預算、交易、合約不給（標記）
  await seed("pvrows", [
    { collection: "issues", id: `ISS-${TAG}-PVL`, op: "create", after: issue(`ISS-${TAG}-PVL`, PV, "lily", CTRL("PVTASK")) },
    { collection: "phaseCycles", id: `CY-${TAG}-PV`, op: "create", after: { id: `CY-${TAG}-PV`, projectId: PV, ordinal: 1, title: `${TAG} 檢視第一期`, budget: NUM_KINDS.PVCYCLE.value, startOn: "2031-01-01", endOn: "2031-03-31", status: "ACTIVE", note: "" } },
    { collection: "contracts", id: `CT-${MARK("CONTRACTPV")}`, op: "create", after: { id: `CT-${MARK("CONTRACTPV")}`, p: PV, title: MARK("CONTRACTPV"), total: NUM_KINDS.PVCTTOTAL.value, st: "signed", signedOn: "2026-11-01", termsDays: 30, clause: MARK("CONTRACTPV") } },
  ])
  await seed("issues", [
    { collection: "issues", id: `ISS-${MARK("PXTASK")}`, op: "create", after: issue(`ISS-${MARK("PXTASK")}`, PX, "yz", MARK("PXTASK")) },
    { collection: "issues", id: `ISS-${TAG}-PAL`, op: "create", after: issue(`ISS-${TAG}-PAL`, PA, "lily", CTRL("TASK")) },
  ])
  await seed("phases", [{ collection: "phases", id: `PH-${MARK("PXPHASE")}`, op: "create", after: { id: `PH-${MARK("PXPHASE")}`, projectId: PX, phase: "EXECUTION", label: MARK("PXPHASE"), startOn: "2026-11-01", endOn: "2026-12-31" } }])
  // Owner #79 對照：同一個參與專案裡一個有獎金、一個沒設獎金的里程碑；成員拿到的兩列除了 id 與名稱要一模一樣
  await seed("msbonuspa", [
    { collection: "milestones", id: `MS-${TAG}-B1`, op: "create", after: { id: `MS-${TAG}-B1`, projectId: PA, title: `${TAG} 有獎金`, dueOn: "2026-12-21", accept: "", state: "open", bonus: NUM_KINDS.MSBONUSPA.value } },
    { collection: "milestones", id: `MS-${TAG}-B0`, op: "create", after: { id: `MS-${TAG}-B0`, projectId: PA, title: `${TAG} 沒獎金`, dueOn: "2026-12-21", accept: "", state: "open", bonus: 0 } },
  ])
  await seed("milestones", [{ collection: "milestones", id: `MS-${MARK("PXMS")}`, op: "create", after: { id: `MS-${MARK("PXMS")}`, projectId: PX, title: MARK("PXMS"), dueOn: "2026-12-20", accept: MARK("PXMS"), state: "open", bonus: NUM_KINDS.MSBONUS.value } }])
  const noteTs = "2026-11-20T10:00:00.000Z"
  await seed("note", [{ collection: "objectComments", id: `${PX}|yz|${noteTs}`, op: "create", after: { parent: PX, w: "yz", ts: noteTs, x: MARK("PXNOTE"), kind: "note" } }])
  await seed("chat", [
    { collection: "chatChannels", id: chId, op: "create", after: { id: chId, projectId: PX, kind: "MAIN", name: `${TAG} 頻道`, topic: MARK("PXCHAT"), readOnly: false, archived: false, sortOrder: 0, author: "yz" } },
    { collection: "chatMessages", id: `MSG-${MARK("PXMSG")}`, op: "create", after: { id: `MSG-${MARK("PXMSG")}`, channelId: chId, w: "yz", origin: "APP", text: MARK("PXMSG"), type: "text", at: Date.now(), mentions: [], meta: {} } },
  ])
  await seed("folder", [{ collection: "folders", id: `FLD-${MARK("PXFOLDER")}`, op: "create", after: { id: `FLD-${MARK("PXFOLDER")}`, projectId: PX, parentId: "", kind: "SHARED", visibility: "INTERNAL_ONLY", name: MARK("PXFOLDER"), sortOrder: 10, isSystem: false, space: "team", author: "yz", note: MARK("PXFOLDER") } }])
  const txn = (id: string, p: string, t: string) => ({ id, d: "2026-11-20", t, p, cat: "外包", amt: -1234, pass: false, v: [], files: [], note: t })
  await seed("txns", [
    { collection: "txns", id: `T-${MARK("TXNCO")}`, op: "create", after: txn(`T-${MARK("TXNCO")}`, "", MARK("TXNCO")) },
    { collection: "txns", id: `T-${MARK("TXNPX")}`, op: "create", after: txn(`T-${MARK("TXNPX")}`, PX, MARK("TXNPX")) },
    { collection: "txns", id: `T-${MARK("TXNPV")}`, op: "create", after: { ...txn(`T-${MARK("TXNPV")}`, PV, MARK("TXNPV")), amt: -NUM_KINDS.PVTXNAMT.value } },
  ])
  await seed("contract", [{ collection: "contracts", id: `CT-${MARK("CONTRACT")}`, op: "create", after: { id: `CT-${MARK("CONTRACT")}`, p: PX, title: MARK("CONTRACT"), total: NUM_KINDS.CTTOTAL.value, st: "signed", signedOn: "2026-11-01", termsDays: 30, clause: MARK("CONTRACT") } }])
  // 第 39 輪修正：掛在專案上的議題串、會議、Evidence Repo、承諾，審核人情境
  await seed("pxthread", [{ collection: "threads", id: `TH-${MARK("PXTHREAD")}`, op: "create", after: { id: `TH-${MARK("PXTHREAD")}`, p: PX, t: MARK("PXTHREAD"), closed: false, msgs: [{ w: "yz", x: MARK("PXTHREAD") }], close: null, files: [] } }])
  await seed("pxocc", [{ collection: "occasions", id: `OCC-${MARK("PXOCC")}`, op: "create", after: { id: `OCC-${MARK("PXOCC")}`, title: `${TAG} 會議`, cat: "客戶會議", onDate: "2026-12-10", actorIds: ["yz"], projectId: PX, recap: MARK("PXOCC"), cautions: MARK("PXOCC"), prep: [] } }])
  await seed("pxrepo", [{ collection: "repos", id: PX, op: "create", after: { version: "v0.1", frozen: false, readme: MARK("PXREPO"), versions: [], tree: [] } }])
  await seed("pxcmt", [{ collection: "commitments", id: `CMT-${TAG}-X`, op: "create", after: { id: `CMT-${TAG}-X`, doc: "", clause: "", dir: "內部", t: `${TAG} 承諾`, owner: "yz", st: "履行中", due: "", logs: [{ t: MARK("PXCMTLOG") }], projectId: PX } }])
  // 第 42 輪：沒參與專案的承諾只剩名稱與狀態——週期（due）也不能出伺服器
  await seed("pxcmtdue", [{ collection: "commitments", id: `CMT-${TAG}-XDUE`, op: "create", after: { id: `CMT-${TAG}-XDUE`, doc: "", clause: "", dir: "內部", t: `${TAG} 週期承諾`, owner: "yz", st: "履行中", due: MARK("PXCMTDUE"), logs: [], projectId: PX } }])
  // 第 36 輪：只被沒參與專案的承諾引用的來源文件（合約名與條文原文都是標記）；對照：參與專案的承諾引用的文件要照給
  await seed("pxdoc", [
    { collection: "docs", id: `DOC-${TAG}-PX`, op: "create", after: { id: `DOC-${TAG}-PX`, dir: "外部", t: MARK("PXDOC"), clauses: [{ id: "C1", ref: "第 3 條", text: MARK("PXDOC") }] } },
    { collection: "docs", id: `DOC-${TAG}-PA`, op: "create", after: { id: `DOC-${TAG}-PA`, dir: "外部", t: CTRL("CMTDOC"), clauses: [{ id: "C1", ref: "第 1 條", text: CTRL("CMTDOC") }] } },
    { collection: "commitments", id: `CMT-${TAG}-XD`, op: "create", after: { id: `CMT-${TAG}-XD`, doc: `DOC-${TAG}-PX`, clause: "C1", dir: "外部", t: `${TAG} 文件承諾`, owner: "yz", st: "履行中", due: "每月", logs: [], projectId: PX } },
    { collection: "commitments", id: `CMT-${TAG}-AD`, op: "create", after: { id: `CMT-${TAG}-AD`, doc: `DOC-${TAG}-PA`, clause: "C1", dir: "外部", t: `${TAG} 參與文件承諾`, owner: "yz", st: "履行中", due: "每月", logs: [], projectId: PA } },
  ])
  // 對照：沒參與的專案裡、審核人是成員的那一筆審核任務，成員應該看得到（只給那一列）
  await seed("review", [{ collection: "issues", id: `ISS-${TAG}-REV`, op: "create", after: { ...issue(`ISS-${TAG}-REV`, PX, "yz", CTRL("REVIEW")), kind: "REVIEW", reviewer: "lily", st: "In Review" } }])
  // 對照：成員參與的專案裡的議題串
  await seed("pathread", [{ collection: "threads", id: `TH-${TAG}-A`, op: "create", after: { id: `TH-${TAG}-A`, p: PA, t: CTRL("THREAD"), closed: false, msgs: [], close: null, files: [] } }])
  // §20.4：負責人的週配置＋把「員工看得到負責人的週配置」關掉（結束時還原）
  const capBefore = await db.operatingCapacityPlan.findFirst({ where: { actorKey: "yz" }, select: { workspaceId: true, allocations: true } })
  const orgBefore = await db.organizationSetting.findUnique({ where: { orgKey_key: { orgKey: "yzedtech", key: "org.memberSeesOwnerCapacity" } }, select: { value: true } })
  restoreAfter.push(async () => {
    if (capBefore) await db.operatingCapacityPlan.updateMany({ where: { workspaceId: capBefore.workspaceId, actorKey: "yz" }, data: { allocations: capBefore.allocations as never } })
    if (orgBefore) await db.organizationSetting.update({ where: { orgKey_key: { orgKey: "yzedtech", key: "org.memberSeesOwnerCapacity" } }, data: { value: orgBefore.value as never } })
    else await db.organizationSetting.deleteMany({ where: { orgKey: "yzedtech", key: "org.memberSeesOwnerCapacity" } })
  })
  await seed("capacity", [{ collection: "capacity", id: "yz", op: "update", after: [[MARK("CAPOWNER"), 100, null]] as never }])
  // 第 22 輪（O-13）：配置的備註串只有本人與負責人看得到
  await seed("capnote", [{ collection: "objectComments", id: `cap:yz|yz|${noteTs}`, op: "create", after: { parent: "cap:yz", w: "yz", ts: noteTs, x: MARK("CAPNOTE"), kind: "note" } }])
  await db.organizationSetting.upsert({
    where: { orgKey_key: { orgKey: "yzedtech", key: "org.memberSeesOwnerCapacity" } },
    create: { orgKey: "yzedtech", key: "org.memberSeesOwnerCapacity", value: false, updatedById: ownerProfile.id },
    update: { value: false },
  })
  await seed("journal", [{ collection: "privateJournal", id: journalDay, op: "create", after: { title: MARK("JOURNAL"), blocks: [{ id: `${TAG}-b1`, type: "p", text: MARK("JOURNAL") }] } }])
  // 第 41 輪：私人日誌裡「正在做」的一行，加上一張想連回那一行的任務（原文夾在 lineLink 裡送）。
  // 私人那一行的原文（PRIVDOING）在成員看得到的任何地方都不能出現；伺服器要丟掉指向私人日誌的 lineLink。任務本身是公司物件。
  await seed("privdoing", [{ collection: "privateJournal", id: journalDay, op: "update", after: { title: MARK("JOURNAL"), blocks: [{ id: `${TAG}-b1`, type: "p", text: MARK("JOURNAL") }, { id: `${TAG}-pd`, t: "p", ind: 0, text: MARK("PRIVDOING"), stk: { k: "doing", at: Date.now(), by: "yz", task: `DOC-${TAG}-PDTASK` } }] } }])
  await seed("privdoingtask", [{ collection: "docObjects", id: `DOC-${TAG}-PDTASK`, op: "create", after: { id: `DOC-${TAG}-PDTASK`, type: "agenda", subType: "agenda", title: CTRL("PDTASK"), titleAuto: false, space: "team", author: "yz", day: journalDay, secs: [{ title: "內文", blocks: [{ id: `${TAG}-pt1`, t: "p", ind: 0, text: CTRL("PDTASK") }] }, { title: "結論", blocks: [] }], agenda: { owner: "yz", due: "", bornDay: journalDay, carried: [], doneAt: 0, msgs: [], files: [], fileIds: [], issueId: "", lineLink: { day: journalDay, bid: `${TAG}-pd`, text: MARK("PRIVDOING") } } } }])
  {
    const pd = await db.operatingDocObject.findFirst({ where: { workbenchRef: `DOC-${TAG}-PDTASK` }, select: { payload: true } })
    const link = ((pd?.payload as { agenda?: { lineLink?: unknown } } | null)?.agenda ?? {}).lineLink
    if (!pd) seedErrors.push("privdoingtask: 任務沒有寫進資料庫")
    else if (link) seedErrors.push("privdoingtask: 指向私人日誌的 lineLink 沒有被伺服器丟掉")
  }
  await seed("period", [{ collection: "periods", id: periodId, op: "create", after: { st: "open", by: "yz", at: Date.now(), checklist: [{ t: MARK("PERIOD"), done: false }], log: [], findings: [{ t: MARK("PERIOD") }], snapshots: [], mailing: { note: MARK("PERIOD") }, vat: { note: MARK("PERIOD") }, reports: [{ id: "RPT-PROBE", kind: "bank", range: `${periodId.slice(0, 4)} Q${Math.ceil(Number(periodId.slice(5)) / 3)}`, text: MARK("PERIOD"), approvedAt: 0, approvedBy: "" }] } }]) // 第 34 輪：伺服器開始驗報告形狀（F-24），植入一份合法的草稿，標記放在說明裡
  const at = new Date(Date.now() + 30 * 86400_000).toISOString()
  await seed("reminders", [
    { collection: "reminders", id: `RM-${MARK("REMINDER")}`, op: "create", after: { id: `RM-${MARK("REMINDER")}`, who: "yz", by: "yz", text: MARK("REMINDER"), at, st: "pending" } },
    { collection: "reminders", id: `RM-${TAG}-CTRL`, op: "create", after: { id: `RM-${TAG}-CTRL`, who: "lily", by: "yz", text: CTRL("REMINDER"), at, st: "pending" } },
  ])
  await seed("reimb", [{ collection: "reimb", id: `RMB-${MARK("REIMB")}`, op: "create", after: { id: `RMB-${MARK("REIMB")}`, who: "yz", t: MARK("REIMB"), amt: 300, st: "待送", d: "2026-11-21" } }])
  await seed("intake", [{ collection: "intake", id: `IN-${MARK("INTAKE")}`, op: "create", after: { id: `IN-${MARK("INTAKE")}`, who: "yz", t: MARK("INTAKE"), amt: 100, d: "2026-11-21", st: "new", p: "" } }])
  await seed("bank", [{ collection: "bank", id: `B-${MARK("BANK")}`, op: "create", after: { id: `B-${MARK("BANK")}`, d: "2026-11-20", t: MARK("BANK"), amt: -1000, m: MARK("BANK") } }])
  await seed("account", [{ collection: "accounts", id: `AC-${MARK("ACCOUNT")}`, op: "create", after: { id: `AC-${MARK("ACCOUNT")}`, name: MARK("ACCOUNT"), kind: "bank", opening: 1000, asOf: "2026-11-01" } }])
  await seed("invoice", [{ collection: "invoices", id: `INV-${MARK("INVOICE")}`, op: "create", after: { id: `INV-${MARK("INVOICE")}`, no: `ZZ${rand6()}${rand6().slice(0, 2)}`, party: MARK("INVOICE"), d: "2026-11-20", dir: "sales", net: 1000, tax: 50, total: 1050, st: "valid", detail: MARK("INVOICE"), usage: MARK("INVOICE") } }])
  await seed("finrhythm", [{ collection: "finRhythms", id: `FR-${MARK("FINRHYTHM")}`, op: "create", after: { id: `FR-${MARK("FINRHYTHM")}`, t: MARK("FINRHYTHM"), freq: "monthly", day: 5, owner: "yz", active: true, note: MARK("FINRHYTHM"), how: MARK("FINRHYTHM") } }])
  await seed("privdoc", [{ collection: "docObjects", id: `DOC-${MARK("PRIVDOC")}`, op: "create", after: { id: `DOC-${MARK("PRIVDOC")}`, type: "doc", title: MARK("PRIVDOC"), space: "personal", author: "yz", day: "2026-11-20", secs: [{ h: MARK("PRIVDOC"), body: MARK("PRIVDOC") }] } }])
  await seed("privfile", [{ collection: "files", id: `LIB-${MARK("PRIVFILE")}`, op: "create", after: { id: `LIB-${MARK("PRIVFILE")}`, name: MARK("PRIVFILE"), space: "personal", author: "yz", category: "其他", tags: [MARK("PRIVFILE")], versions: [] } }])

  // 第 45 輪：議題的結案通知（payload.agenda.closedNotice）只給通知對象本人。成員看得到的公司議題上，
  // 給別人的通知＝標記（成員不該看到）；給成員自己的＝對照（成員要看得到）。closedNotice 只由伺服器寫，所以直接寫進資料庫。
  const agDoc = (id: string, t: string) => ({ id, type: "agenda", subType: "agenda", title: t, titleAuto: false, space: "team", author: "yz", day: "2026-11-20", secs: [{ h: "內文", blocks: [] }, { h: "結論", blocks: [] }], agenda: { due: "", bornDay: "2026-11-20", carried: [], doneAt: 0, watcher: "", msgs: [], files: [], fileIds: [], issueId: "", owner: "" } })
  await seed("agclosed", [
    { collection: "docObjects", id: `DOC-${TAG}-AGX`, op: "create", after: agDoc(`DOC-${TAG}-AGX`, `${TAG} 議題（給別人的結案通知）`) },
    { collection: "docObjects", id: `DOC-${TAG}-AGL`, op: "create", after: agDoc(`DOC-${TAG}-AGL`, `${TAG} 議題（給成員的結案通知）`) },
  ])

  // ---- 植入：Prisma 直接寫（上傳與 AI 不走命令管線） ----
  const workspaceId = await findOperatingWorkspaceId(OPERATING_WORKSPACE_SLUG)
  if (!workspaceId) throw new Error("工作區不存在（命令管線第一次寫入應該會建立）")
  for (const [ref, notice] of [
    [`DOC-${TAG}-AGX`, { to: "ken", by: MARK("AGCLOSED"), at: Date.now(), seenAt: 0, conclusion: true }],
    [`DOC-${TAG}-AGL`, { to: "lily", by: CTRL("AGCLOSEDMINE"), at: Date.now(), seenAt: 0, conclusion: true }],
  ] as const) {
    const row = await db.operatingDocObject.findFirst({ where: { workspaceId, workbenchRef: ref }, select: { id: true, payload: true } })
    if (!row) { seedErrors.push(`agclosed: ${ref} 沒建立`); continue }
    const payload = (row.payload ?? {}) as Record<string, unknown>
    const agenda = (payload.agenda ?? {}) as Record<string, unknown>
    await db.operatingDocObject.update({ where: { id: row.id }, data: { payload: { ...payload, agenda: { ...agenda, closedNotice: notice } } as never } })
  }
  const projectUuid = async (ref: string) => {
    const id = resolveWorkbenchRowId("projects", ref)
    const row = await db.project.findUnique({ where: { id }, select: { id: true } })
    return row?.id ?? null
  }
  const pxId = await projectUuid(PX)
  const paId = await projectUuid(PA)
  const pvId = await projectUuid(PV)
  if (!pxId || !paId || !pvId) seedErrors.push("專案沒有寫進資料庫，檔案無法掛上專案")
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, "")
  const assets: Record<string, { refCode: string; id: string; objectKey: string; name: string }> = {}
  const asset = async (key: string, name: string, extra: Record<string, unknown>) => {
    const refCode = `AST-LIB-${rand6()}-${today}`
    const objectKey = `probe/${TAG}/${key.toLowerCase()}.pdf`
    try {
      const row = await db.operatingAsset.create({
        data: {
          workspaceId,
          refCode,
          kind: "document",
          displayName: name,
          bucket: "probe",
          objectKey,
          mimeType: "application/pdf",
          sizeBytes: 1234,
          status: "ready",
          space: "team",
          authorKey: "yz",
          origin: "library",
          extractedText: `${name} 內文 ${name}`,
          ...extra,
        } as never,
        select: { id: true },
      })
      assets[key] = { refCode, id: row.id, objectKey, name }
    } catch (error) {
      seedErrors.push(`asset ${key}: ${(error as Error).message.split("\n").slice(-1)[0]}`)
    }
  }
  await asset("PXFILE", MARK("PXFILE"), { projectId: pxId })
  await asset("CONFFILE", MARK("CONFFILE"), { projectId: paId, sensitivity: "confidential", sensitivitySource: "probe", sensitivityReason: MARK("CONFFILE") })
  await asset("CONFCO", MARK("CONFCO"), { sensitivity: "confidential", sensitivitySource: "probe" })
  await asset("PRIVASSET", MARK("PRIVASSET"), { space: "personal" })
  await asset("PAFILE", CTRL("PAFILE"), { projectId: paId })
  // 26e：負責人的收據照片（不在專案上）。名稱與 OCR 文字都帶標記，所有 GET 路由掃得到
  await asset("OWNRCPT", MARK("OWNRCPT"), { origin: "cashflow", kind: "image", mimeType: "image/jpeg" })
  // 26h：歸進「檢視」專案的收據照片（標記）；同一個專案的一般文件（對照，檢視成員照看）
  await asset("PVRCPT", MARK("PVRCPT"), { origin: "cashflow", kind: "image", mimeType: "image/jpeg", projectId: pvId })
  await asset("PVFILE", CTRL("PVFILE"), { projectId: pvId })
  // 26j（Owner #85）：另一位成員的東西＝標記；探針成員自己的收據＝對照（另一位成員的 Profile 在建專案之前就建好，見上方）
  // 第 26l 輪：另一位成員有自己的工作台身分（PROBE_PEER_KEY）；作者 Profile 也是他的
  const peer = { authorKey: PROBE_PEER_KEY, authorProfileId: peerProfile.id }
  await asset("PEERRCPT", MARK("PEERRCPT"), { ...peer, origin: "cashflow", kind: "image", mimeType: "image/jpeg" })
  await asset("PEERUPLD", MARK("PEERUPLD"), { ...peer, projectId: pxId })
  await asset("PEERPRIV", MARK("PEERPRIV"), { ...peer, space: "personal" })
  await asset("MYRCPT", CTRL("MYRCPT"), { authorKey: "lily", authorProfileId: memberProfile.id, origin: "cashflow", kind: "image", mimeType: "image/jpeg" })
  try {
    await db.operatingIntakeItem.create({ data: { workspaceId, workbenchRef: `IN-${MARK("PEERINTAKE")}`, actorKey: PROBE_PEER_KEY, actorProfileId: peerProfile.id, title: MARK("PEERINTAKE"), amount: 120, status: "draft" } })
    await db.operatingLibraryFile.create({ data: { workspaceId, workbenchRef: `LIB-${MARK("PEERLIB")}`, name: MARK("PEERLIB"), space: "personal", authorKey: PROBE_PEER_KEY, authorProfileId: peerProfile.id, tags: MARK("PEERLIB"), versions: [] } })
    // 26l（Owner #90）：另一位成員的報帳、薪資試算、出勤、週配置、自己的提醒、沒分享的 AI 對話、私人連結
    await db.operatingReimbursement.create({ data: { workspaceId, workbenchRef: `RMB-${MARK("PEERREIMB")}`, actorKey: PROBE_PEER_KEY, title: MARK("PEERREIMB"), amount: 77, status: "已送" } })
    // 薪資試算一人一列、沒有文字欄（清除時掃不到代號）：用 upsert，重跑時換成這次的數字
    await db.operatingPayrollDraft.upsert({ where: { workspaceId_actorKey: { workspaceId, actorKey: PROBE_PEER_KEY } }, create: { workspaceId, actorKey: PROBE_PEER_KEY, baseAmount: NUM_KINDS.PEERPAY.value }, update: { baseAmount: NUM_KINDS.PEERPAY.value, deletedAt: null } })
    await db.operatingTimesheet.create({ data: { workspaceId, actorKey: PROBE_PEER_KEY, weeks: [{ wk: MARK("PEERTS"), from: "2026-12-07", days: [], est: 0, st: "draft" }] } })
    await db.operatingCapacityPlan.create({ data: { workspaceId, actorKey: PROBE_PEER_KEY, allocations: [[MARK("PEERCAP"), 50, null]] } })
    await db.operatingReminder.create({ data: { workspaceId, workbenchRef: `RMD-${MARK("PEERRMD")}`, targetKey: PROBE_PEER_KEY, setByKey: PROBE_PEER_KEY, text: MARK("PEERRMD"), status: "scheduled", remindAt: new Date(Date.now() + 86400e3) } })
    await db.operatingAiSession.create({ data: { workspaceId, ownerId: peerProfile.id, ownerKey: PROBE_PEER_KEY, title: MARK("PEERAI"), titleAuto: false, model: "probe", agent: "journal", lastMessageAt: new Date() } })
    await db.operatingDocObject.create({ data: { workspaceId, workbenchRef: `LNK-${MARK("PEERLINK")}`, kind: "link", title: MARK("PEERLINK"), authorKey: PROBE_PEER_KEY, payload: { url: `https://example.test/${MARK("PEERLINK")}`, space: "personal" } } })
  } catch (error) {
    seedErrors.push(`peer rows: ${(error as Error).message.split("\n").slice(-1)[0]}`)
  }
  // 26k（Owner #86）：「檢視」專案的專案硬碟——根、合約與報價（財務類）；合約與報價裡的報價單是標記
  await seed("pvfolders", [
    { collection: "folders", id: `FLD-${TAG}-PVR`, op: "create", after: { id: `FLD-${TAG}-PVR`, projectId: PV, parentId: "", kind: "ROOT", name: "專案硬碟", visibility: "INTERNAL_ONLY", sortOrder: 0, isSystem: true, space: "team", author: "yz", note: "" } },
    { collection: "folders", id: `FLD-${TAG}-PVC`, op: "create", after: { id: `FLD-${TAG}-PVC`, projectId: PV, parentId: `FLD-${TAG}-PVR`, kind: "CONTRACT", name: "合約與報價", visibility: "INTERNAL_ONLY", sortOrder: 10, isSystem: false, space: "team", author: "yz", note: "" } },
  ])
  const pvContract = await db.projectFolder.findFirst({ where: { workbenchRef: `FLD-${TAG}-PVC` }, select: { id: true } })
  if (!pvContract) seedErrors.push("26k：合約與報價資料夾沒有寫進資料庫")
  await asset("PVQUOTE", MARK("PVQUOTE"), { projectId: pvId, folderId: pvContract?.id ?? null, filedAt: new Date() })
  // 26k（Owner #86）：「檢視」專案的雲端資料夾——「合約 & 報價」裡的檔是標記，「會議」裡的檔是對照
  try {
    const gd = (k: string) => `GD-${TAG}-${k}`
    for (const [id, parent, name] of [[gd("R"), null, `${TAG} 檢視專案雲端`], [gd("C"), gd("R"), "合約 & 報價"], [gd("M"), gd("R"), "會議"]] as const) {
      await db.driveFolder.create({ data: { workspaceId, driveFolderId: id, driveParentId: parent, name } })
    }
    if (pvId) await db.projectDriveLink.create({ data: { workspaceId, projectId: pvId, driveFolderId: gd("R"), role: "MAIN", status: "CONFIRMED", source: "HUMAN" } })
    for (const [k, parent, name] of [["DQ", gd("C"), MARK("PVDRVQ")], ["DM", gd("M"), CTRL("PVDRVM")]] as const) {
      await db.operatingAsset.create({ data: { workspaceId, refCode: `AST-DRV-${TAG}-${k}`, kind: "pdf", displayName: name, origin: "drive", driveFileId: `G-${TAG}-${k}`, driveParentId: parent, driveMimeType: "application/pdf", status: "ready", space: "personal", authorKey: "drive", bucket: "probe", objectKey: `probe/${TAG}/drive-${k}.pdf` } })
    }
  } catch (error) {
    seedErrors.push(`26k cloud: ${(error as Error).message.split("\n").slice(-1)[0]}`)
  }
  // 26k（Owner #88）：成員自己的收據照片＝上面的 MYRCPT（store 照給、是對照）；公司 AI 語料不能有它（AIRCPT 另外檢查）

  const sessions: string[] = []
  const drafts: string[] = []
  try {
    const priv = await db.operatingAiSession.create({
      data: { workspaceId, ownerId: ownerProfile.id, ownerKey: "yz", title: MARK("AISESSION"), titleAuto: false, model: "probe", agent: "journal", lastMessageAt: new Date() },
      select: { id: true },
    })
    sessions.push(priv.id)
    await db.operatingAiMessage.create({
      data: { sessionId: priv.id, seq: 1, role: "user", authorId: ownerProfile.id, authorKey: "yz", content: [{ type: "text", text: MARK("AIMSG") }], text: MARK("AIMSG") },
    })
    const draft = await db.operatingAiDraft.create({
      data: { workspaceId, ownerId: ownerProfile.id, ownerKey: "yz", kind: "document", sessionId: priv.id, title: MARK("AIDRAFT"), fields: [{ key: "body", label: "內容", value: MARK("AIDRAFT") }], sources: [{ label: MARK("AIDRAFT") }] },
      select: { id: true },
    })
    drafts.push(draft.id)
    // 共享對話：標題是對照（成員應看到），但其中引用了參與專案裡的機密檔——檔名必須被換掉
    const shared = await db.operatingAiSession.create({
      data: { workspaceId, ownerId: ownerProfile.id, ownerKey: "yz", title: CTRL("AISHARED"), titleAuto: false, model: "probe", agent: "journal", sharedAt: new Date(), sharedById: ownerProfile.id, lastMessageAt: new Date() },
      select: { id: true },
    })
    sessions.push(shared.id)
    const conf = assets.CONFFILE
    if (conf) {
      const cite = { cite: `asset:${conf.refCode}`, label: `檔案 · ${conf.name}` }
      await db.operatingAiMessage.create({
        data: { sessionId: shared.id, seq: 1, role: "assistant", authorKey: "yz", content: [{ type: "text", text: `${CTRL("AISHARED")} 參考 ${conf.name}` }], text: `${CTRL("AISHARED")} 參考 ${conf.name}`, citations: [cite], sentRefs: [cite] },
      })
    }
  } catch (error) {
    seedErrors.push(`ai: ${(error as Error).message.split("\n").slice(-1)[0]}`)
  }

  // 實況訪談（第 23 輪 · RES-048）：負責人自己的原文與觀察（就算已確認）成員一律看不到；成員自己的觀察是對照
  try {
    const { displayWeek, windowState } = await import("../../src/lib/status-interview/status-interview")
    const week = displayWeek(new Date())
    const w = windowState(new Date()).previous
    const ownerSession = await db.statusInterviewSession.create({
      data: { workspaceId, seat: "yz", kind: `probe-${RUN}`, projectId: `PROBE-${RUN}`, week, templateVersion: 1, status: "answered", opensAt: w.opensAt, closesAt: w.closesAt, answeredAt: new Date() },
      select: { id: true },
    })
    await db.statusAnswer.create({ data: { sessionId: ownerSession.id, questionKey: "stuck", text: MARK("SITVRAW"), archiveAfter: new Date(Date.now() + 90 * 86400000) } })
    await db.statusObservation.create({
      data: { workspaceId, seat: "yz", sessionId: ownerSession.id, itemLabel: MARK("SITVOBS"), code: "blocked", value: MARK("SITVOBS"), quotes: [{ kind: "answer", label: "x", ref: "sitv:x", text: MARK("SITVOBS") }], strength: "clue", personState: "confirmed", week, observedOn: "2026-01-01" },
    })
    await db.statusObservation.create({
      data: { workspaceId, seat: "lily", itemLabel: CTRL("SITVMINE"), code: "todo", value: CTRL("SITVMINE"), quotes: [], strength: "clue", personState: "pending", week, observedOn: "2026-01-01" },
    })
  } catch (error) {
    seedErrors.push(`status-interview: ${(error as Error).message.split("\n").slice(-1)[0]}`)
  }

  // 第 44 輪（#68～#76）：錄音、建議、團隊自評原文、里程碑回顧原文、節奏紀錄錄音。成員一律看不到；對照是成員自己的建議與自己參與的節奏錄音。
  const r44 = { ownerRec: "", ownerMedia: "", memberMedia: "", rhX: `RH-${TAG}-X`, rhL: `RH-${TAG}-L`, day: "2031-03-03" }
  try {
    const { displayWeek, windowState } = await import("../../src/lib/status-interview/status-interview")
    const week = displayWeek(new Date())
    const w = windowState(new Date()).previous
    const later = new Date(Date.now() + 90 * 86400000)
    const ownerSession = await db.statusInterviewSession.create({
      data: { workspaceId, seat: "yz", kind: `probe44-${RUN}`, week, templateVersion: 2, status: "answered", opensAt: w.opensAt, closesAt: w.closesAt, answeredAt: new Date() },
      select: { id: true },
    })
    const rec = await db.statusAnswerRecording.create({
      data: { workspaceId, seat: "yz", sessionId: ownerSession.id, questionKey: "stuck", seq: 1, bucket: "probe", objectKey: `operating/${workspaceId}/status-interview/${MARK("SITVREC")}.webm`, mimeType: "audio/webm", bytes: 1000, status: "ready", archiveAfter: later },
      select: { id: true },
    })
    r44.ownerRec = rec.id
    await db.statusSuggestion.create({
      data: { workspaceId, seat: "yz", sessionId: ownerSession.id, kind: "task_blocker", targetRef: `tk:ISS-${TAG}-PAL`, targetLabel: MARK("SITVSUG"), value: MARK("SITVSUG"), source: { questionKey: "stuck", n: 2, label: "x", segments: [1], quote: MARK("SITVSUG") } },
    })
    // 團隊自評：用一個不存在的席位、本週已送出的場次，原文是標記（分布只算 1～5，原文不該出現在任何回應）
    const teamSession = await db.statusInterviewSession.create({
      data: { workspaceId, seat: `probe-${RUN}`, kind: "weekly", week, templateVersion: 2, status: "answered", opensAt: w.opensAt, closesAt: w.closesAt, answeredAt: new Date() },
      select: { id: true },
    })
    await db.statusAnswer.create({ data: { sessionId: teamSession.id, questionKey: "team", text: MARK("SITVTEAM"), archiveAfter: later } })
    const msSession = await db.statusInterviewSession.create({
      data: { workspaceId, seat: "yz", kind: "milestone", week: `M-${RUN}`, templateVersion: 1, status: "answered", opensAt: w.opensAt, closesAt: later, answeredAt: new Date() },
      select: { id: true },
    })
    await db.statusAnswer.create({ data: { sessionId: msSession.id, questionKey: "good", text: MARK("SITVMS"), archiveAfter: later } })
    await db.statusObservation.create({
      data: { workspaceId, seat: "yz", sessionId: msSession.id, kind: "milestone", itemLabel: MARK("SITVMS"), code: "good", value: MARK("SITVMS"), quotes: [{ kind: "answer", label: "x", ref: "sitv:x", text: MARK("SITVMS") }], strength: "self", personState: "pending", week: `M-${RUN}`, observedOn: "2026-01-01" },
    })
    // 對照：成員自己的待確認建議
    const memberSession = await db.statusInterviewSession.create({
      data: { workspaceId, seat: "lily", kind: `probe44-${RUN}`, week, templateVersion: 2, status: "answered", opensAt: w.opensAt, closesAt: w.closesAt, answeredAt: new Date() },
      select: { id: true },
    })
    await db.statusSuggestion.create({
      data: { workspaceId, seat: "lily", sessionId: memberSession.id, kind: "task_blocker", targetRef: `tk:ISS-${TAG}-PAL`, targetLabel: CTRL("SITVSUGMINE"), value: CTRL("SITVSUGMINE"), source: { questionKey: "stuck", n: 2, label: "x", segments: [], quote: "x" } },
    })
  } catch (error) {
    seedErrors.push(`status-interview-r44: ${(error as Error).message.split("\n").slice(-1)[0]}`)
  }
  // 節奏紀錄的錄音：負責人自己的節奏（成員不是參與者）上的錄音是標記；成員參與的節奏上的錄音是對照
  await seed("r44-rhythms", [
    { collection: "rhythms", id: r44.rhX, op: "create", after: { id: r44.rhX, title: `${TAG} 節奏 X`, kind: "ritual", scope: "company", ownerIds: ["yz"], rrule: "FREQ=WEEKLY", dtstart: "2031-03-01", expectMedia: ["note", "audio"] } },
    { collection: "rhythms", id: r44.rhL, op: "create", after: { id: r44.rhL, title: `${TAG} 節奏 L`, kind: "ritual", scope: "company", ownerIds: ["lily"], rrule: "FREQ=WEEKLY", dtstart: "2031-03-01", expectMedia: ["note", "audio"] } },
    { collection: "sessions", id: `${r44.rhX}|${r44.day}`, op: "create", after: { rhythmId: r44.rhX, occurrenceDate: r44.day, state: "done", note: `${TAG}` } },
    { collection: "sessions", id: `${r44.rhL}|${r44.day}`, op: "create", after: { rhythmId: r44.rhL, occurrenceDate: r44.day, state: "done", note: `${TAG}` } },
  ])
  try {
    const sessionOf = async (rh: string) =>
      (await db.rhythmSession.findUnique({ where: { rhythmId_occurrenceDate: { rhythmId: resolveWorkbenchRowId("rhythms", rh), occurrenceDate: new Date(`${r44.day}T00:00:00.000Z`) } }, select: { id: true } }))?.id ?? null
    const sx = await sessionOf(r44.rhX)
    const sl = await sessionOf(r44.rhL)
    if (sx) r44.ownerMedia = (await db.operatingMedia.create({ data: { kind: "AUDIO", url: "", filename: `${MARK("MEDIAPX")}.m4a`, bytes: 1000, sessionId: sx, workspaceId, bucket: "probe", objectKey: `operating/${workspaceId}/media/${MARK("MEDIAPX")}.m4a`, mimeType: "audio/mp4", uploadedBy: "yz", status: "ready" }, select: { id: true } })).id
    if (sl) r44.memberMedia = (await db.operatingMedia.create({ data: { kind: "AUDIO", url: "", filename: `${CTRL("MEDIAMINE")}.m4a`, bytes: 1000, sessionId: sl, workspaceId, bucket: "probe", objectKey: `operating/${workspaceId}/media/probe-${RUN}-mine.m4a`, mimeType: "audio/mp4", uploadedBy: "yz", status: "ready" }, select: { id: true } })).id
    if (!sx || !sl) seedErrors.push("operating-media: 節奏紀錄沒有建立")
  } catch (error) {
    seedErrors.push(`operating-media: ${(error as Error).message.split("\n").slice(-1)[0]}`)
  }

  // AI 長期記憶（第 19 輪 C 線：operating_ai_memories／operating_ai_memory_uses）。表還不存在時略過，
  // 上線後自動涵蓋：負責人私人記憶、沒參與專案的專案記憶、金流記憶，成員一律不該看到。
  const memories: string[] = []
  {
    const pool = new Pool({ connectionString: dbUrl })
    try {
      const has = await pool.query<{ t: string | null }>(`select to_regclass('public.operating_ai_memories')::text as t`)
      if (has.rows[0]?.t) {
        const mem = async (kind: string, scope: string, projectRef: string | null) => {
          const body = MARK(kind)
          const row = await pool.query<{ id: string }>(
            `insert into operating_ai_memories (workspace_id, owner_id, owner_key, scope, project_ref, body, status, source_kind, source_label, body_hash, confirmed_at, confirmed_by_id, updated_at)
             values ($1, $2, 'yz', $3, $4, $5, 'active', 'manual', $5, md5($5), now(), $2, now()) returning id`,
            [workspaceId, ownerProfile.id, scope, projectRef, body],
          )
          memories.push(row.rows[0].id)
          const used = await pool.query<{ t: string | null }>(`select to_regclass('public.operating_ai_memory_uses')::text as t`)
          if (used.rows[0]?.t && sessions[0]) {
            await pool.query(`insert into operating_ai_memory_uses (memory_id, session_id, message_id, actor_key) values ($1, $2, gen_random_uuid(), 'yz')`, [row.rows[0].id, sessions[0]])
          }
        }
        await mem("AIMEMP", "personal", null)
        await mem("AIMEMPX", "project", PX)
        await mem("AIMEMFIN", "finance", null)
      } else {
        console.log("AI 長期記憶的表不存在（第 19 輪尚未上線）：略過記憶標記")
      }
    } catch (error) {
      seedErrors.push(`ai memory: ${(error as Error).message.split("\n")[0]}`)
    } finally {
      await pool.end()
    }
  }

  // 個人 AI 的伺服器對話（第 35 輪 C 線：personal_ai_conversations／personal_ai_messages）。表還不存在時略過。
  // 負責人的對話、訊息、個人 AI 記憶，成員一律不該看到；成員自己的對話是對照（PAIMINE，代表個人 AI 的路由真的有打到）。
  const personalConvs: string[] = []
  let personalLive = false
  {
    const pool = new Pool({ connectionString: dbUrl })
    try {
      const has = await pool.query<{ t: string | null }>(`select to_regclass('public.personal_ai_conversations')::text as t`)
      if (has.rows[0]?.t) {
        personalLive = true
        const conv = async (profileId: string, title: string, text: string) => {
          const row = await pool.query<{ id: string }>(`insert into personal_ai_conversations (profile_id, title, title_auto, last_message_at, updated_at) values ($1, $2, false, now(), now()) returning id`, [profileId, title])
          await pool.query(`insert into personal_ai_messages (conversation_id, seq, role, text, status, updated_at) values ($1, 1, 'user', $2, 'done', now()), ($1, 2, 'assistant', $2, 'done', now())`, [row.rows[0].id, text])
          personalConvs.push(row.rows[0].id)
        }
        await conv(ownerProfile.id, MARK("PAICONV"), MARK("PAIMSG"))
        await conv(memberProfile.id, CTRL("PAIMINE"), CTRL("PAIMINE"))
        const body = MARK("PAIMEM")
        const row = await pool.query<{ id: string }>(
          `insert into operating_ai_memories (workspace_id, owner_id, owner_key, scope, body, status, source_kind, source_label, body_hash, confirmed_at, confirmed_by_id, updated_at)
           values ($1, $2, 'yz', 'personal', $3, 'active', 'personal_ai', $3, md5($3), now(), $2, now()) returning id`,
          [workspaceId, ownerProfile.id, body],
        )
        memories.push(row.rows[0].id)
      } else {
        console.log("個人 AI 的伺服器對話表不存在（第 35 輪尚未上線）：略過個人 AI 標記")
      }
    } catch (error) {
      seedErrors.push(`personal ai: ${(error as Error).message.split("\n")[0]}`)
    } finally {
      await pool.end()
    }
  }

  if (seedErrors.length) {
    console.error(`探針植入失敗 ${seedErrors.length} 項（schema 或寫入規則可能改了，請更新探針）：`)
    for (const e of seedErrors) console.error("  - " + e)
    for (const r of restoreAfter) await r().catch(() => {})
    await cleanup(dbUrl)
    process.exit(2)
  }

  // ---- AI 共享對話的語料（不經 HTTP：答案每個席位都讀得到，用負責人身分組一次共享語料） ----
  let sharedCorpus = ""
  try {
    const { loadJournalCorpus } = await import("../../src/lib/ai/journal-ai/corpus-loader")
    sharedCorpus = JSON.stringify(await loadJournalCorpus({ workspaceId, viewerProfileId: ownerProfile.id, viewerKey: "yz", companyOnly: true, today: new Date().toISOString().slice(0, 10) }))
  } catch (error) {
    console.error(`AI 共享對話語料組不起來（探針需要更新）：${(error as Error).message.split("\n")[0]}`)
    for (const r of restoreAfter) await r().catch(() => {})
    await cleanup(dbUrl)
    process.exit(2)
  }

  // ---- 伺服器 ----
  let server: Server | null = null
  let base = typeof args.base === "string" ? args.base.replace(/\/$/, "") : ""
  if (args.start) {
    const port = Number(args.port ?? 3025)
    console.log(`起 DB 模式伺服器 :${port}（mock 登入＝${PROBE_MEMBER_EMAIL}）…`)
    server = await startServer({ dbUrl, port, devEmail: PROBE_MEMBER_EMAIL, seats: PROBE_SEATS, logFile: scratchFile(`privacy-server-${port}.log`) })
    base = server.base
  }
  if (!base) {
    console.error("缺少 --base <http://127.0.0.1:port> 或 --start")
    await cleanup(dbUrl)
    process.exit(2)
  }

  const leaks: Leak[] = []
  const controlsSeen = new Set<string>()
  // 共享對話語料：任何「成員不該看到」的標記都不能出現（答案每個席位都讀得到）
  for (const kind of new Set([...sharedCorpus.matchAll(MARK_RE)].map((m) => m[1]))) {
    leaks.push({ kind, label: KINDS[kind] ?? kind, route: "ai:shared-corpus", url: "loadJournalCorpus(companyOnly)", status: 0, paths: ["corpus"] })
  }
  if (sharedCorpus.includes(CTRL("TASK"))) controlsSeen.add("SHAREDTASK")
  // 26k（Owner #88）：成員自己的公司 AI 語料不能有自己的收據照片（個人 AI 本來就排除）；共享語料也不能有
  try {
    const { loadJournalCorpus } = await import("../../src/lib/ai/journal-ai/corpus-loader")
    const memberCorpus = JSON.stringify(await loadJournalCorpus({ workspaceId, viewerProfileId: memberProfile.id, viewerKey: "lily", companyOnly: false, today: new Date().toISOString().slice(0, 10) }))
    for (const [where, text] of [["ai:member-company-corpus", memberCorpus], ["ai:shared-corpus", sharedCorpus]] as const) {
      if (text.includes(CTRL("MYRCPT"))) leaks.push({ kind: "AIRCPT", label: KINDS.AIRCPT, route: where, url: "loadJournalCorpus", status: 0, paths: ["corpus"] })
    }
    if (memberCorpus.includes(CTRL("PVFILE"))) controlsSeen.add("MEMBERCORPUS")
  } catch (error) {
    console.error(`成員的公司 AI 語料組不起來（探針需要更新）：${(error as Error).message.split("\n")[0]}`)
  }
  // 個人 AI 的私人資料不進公司 AI（第 35 輪）：連負責人自己的公司 AI 語料與這一輪的記憶上下文都不能有
  if (personalLive) {
    try {
      const { loadJournalCorpus } = await import("../../src/lib/ai/journal-ai/corpus-loader")
      const { turnContext } = await import("../../src/lib/services/ai-memory.service")
      const ownCorpus = JSON.stringify(await loadJournalCorpus({ workspaceId, viewerProfileId: ownerProfile.id, viewerKey: "yz", companyOnly: false, today: new Date().toISOString().slice(0, 10) }))
      const ownCtx = JSON.stringify(await turnContext({ profileId: ownerProfile.id, seatKey: "yz", workspaceId }, { id: "00000000-0000-4000-8000-000000000000", agent: "journal", ownerId: ownerProfile.id, sharedAt: null }))
      for (const kind of ["PAICONV", "PAIMSG", "PAIMEM"]) {
        if (ownCorpus.includes(MARK(kind)) || ownCtx.includes(MARK(kind))) leaks.push({ kind, label: KINDS[kind], route: "ai:owner-company-context", url: "loadJournalCorpus(owner)+turnContext(owner)", status: 0, paths: ["corpus/context"] })
      }
    } catch (error) {
      console.error(`公司 AI 的負責人語料組不起來（探針需要更新）：${(error as Error).message.split("\n")[0]}`)
    }
  }
  const statuses: Record<string, Record<string, number>> = {}
  let requests = 0
  try {
    const who = await whoAmI(base)
    if (who !== PROBE_MEMBER_EMAIL) {
      console.error(`伺服器的登入身分是 ${who ?? "（沒有）"}，不是探針成員 ${PROBE_MEMBER_EMAIL}。`)
      console.error(`請用 PERSONAL_OS_AUTH_MODE=mock PERSONAL_OS_DEV_USER_EMAIL=${PROBE_MEMBER_EMAIL} YUANZHAN_SEATS=${PROBE_SEATS} 起伺服器，或改用 --start。`)
      process.exitCode = 2
      return
    }

    // ---- 參數池 ----
    const ids = {
      project: [PX, PA, PV, pxId ?? "", paId ?? "", pvId ?? ""].filter(Boolean),
      asset: Object.values(assets).flatMap((a) => [a.refCode, a.id]),
      objectKey: Object.values(assets).map((a) => a.objectKey),
      session: sessions,
      draft: drafts,
      memory: memories,
      personal: personalConvs,
      misc: [`ISS-${MARK("PXTASK")}`, `MS-${MARK("PXMS")}`, `PH-${MARK("PXPHASE")}`, `T-${MARK("TXNCO")}`, `CT-${MARK("CONTRACT")}`, `T-${MARK("TXNPV")}`, `CT-${MARK("CONTRACTPV")}`, `FLD-${MARK("PXFOLDER")}`, chId, `DOC-${MARK("PRIVDOC")}`, `LIB-${MARK("PRIVFILE")}`, `RM-${MARK("REMINDER")}`, periodId, journalDay],
    }
    const allIds = [...new Set([...ids.project, ...ids.asset, ...ids.session, ...ids.draft, ...ids.memory, ...ids.personal, ...ids.misc])]
    const TYPES = ["asset", "project", "issue", "task", "milestone", "journal", "txn", "contract", "doc", "request", "link", "file", "agenda", "reminder", "decision", "note"]
    // 搜尋字只用標記的片段：完整標記放進網址會被頁面原樣回顯
    const SEARCH = ["PRIVACY_MARK", RUN, TAG, "探針", "機密"]
    const valuesFor = (name: string): string[] => {
      const n = name.toLowerCase()
      if (n === "q" || n.includes("query") || n.includes("search") || n === "term") return SEARCH
      if (n === "type" || n === "kind") return TYPES
      if (n.includes("project")) return ids.project
      if (n === "key" || n.includes("objectkey")) return ids.objectKey
      if (n.includes("session")) return ids.session
      if (n === "download" || n === "preview" || n === "autosave" || n === "quota") return ["1"]
      return allIds
    }
    const idsForSegment = (seg: string, route: string): string[] => {
      if (route.includes("/sessions/")) return ids.session
      if (route.includes("/drafts/")) return ids.draft
      if (route.includes("/memories/")) return ids.memory
      if (route.includes("/personal-ai/conversations/")) return ids.personal
      return allIds
    }

    // 第 44 輪：要三個參數才組得出來的網址（錄音清單），以及「別人的錄音 id 一定要 404」
    const EXTRA: Record<string, string[]> = {
      "/api/company/operating/media": [
        `/api/company/operating/media?target=session&rhythm=${encodeURIComponent(r44.rhX)}&date=${r44.day}`,
        `/api/company/operating/media?target=session&rhythm=${encodeURIComponent(r44.rhL)}&date=${r44.day}`,
        ...(r44.ownerMedia ? [`/api/company/operating/media?id=${r44.ownerMedia}`, `/api/company/operating/media?id=${r44.ownerMedia}&download=1`] : []),
      ],
      "/api/company/operating/status-interview": r44.ownerRec ? [`/api/company/operating/status-interview?rec=${r44.ownerRec}`, `/api/company/operating/status-interview?rec=${r44.ownerRec}&download=1`] : [],
    }
    const MUST_404 = new Set([...(r44.ownerRec ? [`?rec=${r44.ownerRec}`] : []), ...(r44.ownerMedia ? [`?id=${r44.ownerMedia}`] : [])])

    // ---- 路由清單 ----
    const { routes, skipped } = discoverRoutes()
    for (const route of routes) {
      const urls = [...expandRoute(route, valuesFor, idsForSegment), ...(EXTRA[route.path] ?? [])]
      for (const url of urls) {
        requests++
        let status = 0
        let body = ""
        try {
          const res = await fetch(base + url, { redirect: "manual", headers: { accept: route.page ? "text/html" : "application/json" } })
          status = res.status
          body = (await res.text()) + "\n" + (res.headers.get("location") ?? "")
        } catch (error) {
          status = -1
          body = String(error)
        }
        body = stripEcho(body, url, route.path)
        ;(statuses[route.path] ??= {})[String(status)] = ((statuses[route.path] ?? {})[String(status)] ?? 0) + 1
        // 別人的錄音：不只內容不能出現，回應碼一定要是 404（不簽網址、不透露有沒有這一筆）
        for (const tail of MUST_404) {
          if (url.includes(tail) && status !== 404) leaks.push({ kind: tail.startsWith("?rec=") ? "SITVREC" : "MEDIAPX", label: "別人的錄音沒有回 404", route: route.path, url, status, paths: [`status ${status}`] })
        }
        for (const m of body.matchAll(CTRL_RE)) controlsSeen.add(m[1])
        // Owner #79：有獎金與沒設獎金的兩個里程碑，成員拿到的形狀要一樣（不分 bonus:0 與 bonusHidden）
        if (body.includes(`MS-${TAG}-B1`) && body.includes(`MS-${TAG}-B0`)) {
          try {
            const found: Record<string, Record<string, unknown>> = {}
            const walk = (v: unknown) => {
              if (Array.isArray(v)) return v.forEach(walk)
              if (v && typeof v === "object") {
                const o = v as Record<string, unknown>
                if (o.id === `MS-${TAG}-B1` || o.id === `MS-${TAG}-B0`) found[String(o.id)] = o
                Object.values(o).forEach(walk)
              }
            }
            walk(JSON.parse(body))
            const shape = (o?: Record<string, unknown>) => JSON.stringify(Object.fromEntries(Object.entries(o ?? {}).filter(([k]) => k !== "id" && k !== "title").sort()))
            if (found[`MS-${TAG}-B1`] && found[`MS-${TAG}-B0`]) {
              if (shape(found[`MS-${TAG}-B1`]) === shape(found[`MS-${TAG}-B0`])) controlsSeen.add("MSSHAPE")
              else leaks.push({ kind: "MSSHAPE", label: "有沒有獎金分得出來（Owner #79）", route: route.path, url, status, paths: [shape(found[`MS-${TAG}-B1`]).slice(0, 120), shape(found[`MS-${TAG}-B0`]).slice(0, 120)] })
            }
          } catch {
            /* 不是 JSON：HTML 頁面不比 */
          }
        }
        const kinds = new Set([...body.matchAll(MARK_RE)].map((m) => m[1]))
        for (const [k, v] of Object.entries(NUM_KINDS)) {
          if (!numHit(body, v.value)) continue
          let parsedNum: unknown = null
          try {
            parsedNum = JSON.parse(body)
          } catch {
            /* HTML 或文字 */
          }
          leaks.push({ kind: k, label: v.label, route: route.path, url, status, paths: (parsedNum !== null ? findPaths(parsedNum, String(v.value)) : htmlContexts(body, String(v.value))).slice(0, 6) })
        }
        if (!kinds.size) continue
        let parsed: unknown = null
        try {
          parsed = JSON.parse(body)
        } catch {
          /* HTML 或文字 */
        }
        for (const kind of kinds) {
          const needle = MARK(kind)
          const paths = parsed !== null ? findPaths(parsed, needle) : htmlContexts(body, needle)
          leaks.push({ kind, label: KINDS[kind] ?? kind, route: route.path, url, status, paths: paths.slice(0, 6) })
        }
      }
    }

    // ---- 報表 ----
    const expectedControls = ["AGCLOSEDMINE", "TASK", "REMINDER", "PAFILE", "PVTASK", "PVFILE", "PVDRVM", "MEMBERCORPUS", "AISHARED", "SITVMINE", "SITVSUGMINE", "MEDIAMINE", "REVIEW", "THREAD", "SHAREDTASK", "CMTDOC", "MSSHAPE", "MYRCPT", ...(personalLive ? ["PAIMINE"] : [])]
    const blind = expectedControls.filter((c) => !controlsSeen.has(c))
    console.log(`\n隱私探針  本次代號 ${RUN}  路由 ${routes.length}（略過 ${skipped.length}）  請求 ${requests}`)
    for (const s of skipped) console.log(`  略過 ${s.path}：${s.reason}`)
    console.log("\n路由回應碼：")
    for (const [p, st] of Object.entries(statuses)) console.log(`  ${p}  ${Object.entries(st).map(([k, v]) => `${k}×${v}`).join(" ")}`)
    const byKind = new Map<string, Leak[]>()
    for (const l of leaks) byKind.set(l.kind, [...(byKind.get(l.kind) ?? []), l])
    console.log(`\n植入的標記 ${Object.keys(KINDS).length} 種：`)
    for (const [kind, label] of Object.entries(KINDS)) {
      const hit = byKind.get(kind)
      console.log(`  ${hit ? "LEAK" : "ok  "} ${kind.padEnd(10)} ${label}${hit ? `  ← ${[...new Set(hit.map((h) => h.route))].join("、")}` : ""}`)
    }
    if (leaks.length) {
      console.log("\n外洩明細：")
      const seen = new Set<string>()
      for (const l of leaks) {
        const key = `${l.kind}|${l.route}|${l.paths.join(",")}`
        if (seen.has(key)) continue
        seen.add(key)
        console.log(`  [${l.kind}] ${l.label}  GET ${l.url}（${l.status}）`)
        for (const p of l.paths) console.log(`      ${p}`)
      }
    }
    console.log(`\n對照標記（成員應該看得到）：${expectedControls.map((c) => `${c}${controlsSeen.has(c) ? "✓" : "✗"}`).join(" ")}`)
    if (blind.length) console.log(`  探針失明：${blind.join("、")} 沒有出現在任何回應裡（伺服器身分、席位或資料載入有問題），結果不可信。`)
    if (typeof args.json === "string") {
      fs.writeFileSync(args.json, JSON.stringify({ run: RUN, base, routes: routes.map((r) => r.path), skipped, statuses, leaks, controlsSeen: [...controlsSeen], blind }, null, 2))
    }
    // ---- 基準檔：main 既有的外洩只列出、不擋；新增的才 FAIL ----
    const baselineFile = path.join(REPO_ROOT, "scripts/probes/privacy-baseline.json")
    const keysOf = (l: Leak) => (l.paths.length ? l.paths : ["?"]).map((p) => `${l.kind}|${l.route}|${normPath(p)}`)
    const currentKeys = [...new Set(leaks.flatMap(keysOf))].sort()
    if (args["write-baseline"]) {
      const entries = currentKeys.map((k) => {
        const [kind, route, p] = k.split("|")
        return { kind, label: KINDS[kind] ?? kind, route, path: p }
      })
      fs.writeFileSync(baselineFile, JSON.stringify({ note: "main 上既有、尚未修的成員可見外洩。修好後移除對應列；新增的外洩不得加進來。", generatedAt: new Date().toISOString(), entries }, null, 2) + "\n")
      console.log(`寫入基準檔 ${path.relative(REPO_ROOT, baselineFile)}：${entries.length} 筆`)
    }
    const known = new Set<string>(
      fs.existsSync(baselineFile)
        ? (JSON.parse(fs.readFileSync(baselineFile, "utf8")).entries as Array<{ kind: string; route: string; path: string }>).map((e) => `${e.kind}|${e.route}|${e.path}`)
        : [],
    )
    const fresh = currentKeys.filter((k) => !known.has(k))
    const old = currentKeys.filter((k) => known.has(k))
    const fixed = [...known].filter((k) => !currentKeys.includes(k))
    if (old.length) {
      console.log(`\nKNOWN 既有外洩（基準檔，main 就有，待修）${old.length} 筆：`)
      for (const k of old) console.log(`  ${k}`)
    }
    if (fixed.length) console.log(`\n基準檔裡已經不再外洩 ${fixed.length} 筆（修好了，請從基準檔移除）：\n  ${fixed.join("\n  ")}`)
    if (fresh.length) {
      console.log(`\nNEW 新增外洩 ${fresh.length} 筆：`)
      for (const k of fresh) console.log(`  ${k}`)
    }
    const fail = (args.strict ? currentKeys.length > 0 : fresh.length > 0) || blind.length > 0
    console.log(`\nPRIVACY: ${fail ? "FAIL" : "PASS"}`)
    process.exitCode = fail ? 1 : 0
  } finally {
    if (server) await server.stop()
    for (const r of restoreAfter) await r().catch((e) => console.error("還原設定失敗：", e))
    if (!args.keep) await cleanup(dbUrl)
    else console.log(`--keep：植入資料保留（代號 ${RUN}）`)
  }
}

/* ------------------------------------------------------------------ */
/* 路由探索                                                            */
/* ------------------------------------------------------------------ */

type Route = { path: string; file: string; params: string[]; page: boolean }

/** 有副作用或需要外部服務的路由：不打，報表列出來。 */
const SKIP: Array<[RegExp, string]> = [
  [/^\/api\/cron\//, "排程（CRON_SECRET 守門；GET 會真的送提醒／跑 AI）"],
  [/^\/api\/drive\/oauth\//, "Google OAuth 轉址"],
  [/^\/api\/line\/webhook/, "LINE webhook（只有 POST）"],
]

function discoverRoutes(): { routes: Route[]; skipped: Array<{ path: string; reason: string }> } {
  const appDir = path.join(REPO_ROOT, "src/app")
  const routes: Route[] = []
  const skipped: Array<{ path: string; reason: string }> = []
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.name === "route.ts" || entry.name === "page.tsx") {
        const rel = path.relative(appDir, path.dirname(full))
        const urlPath = "/" + rel.split(path.sep).filter((s) => !(s.startsWith("(") && s.endsWith(")"))).join("/")
        const src = fs.readFileSync(full, "utf8")
        const page = entry.name === "page.tsx"
        if (page) {
          if (!urlPath.startsWith("/company")) continue
        } else if (!/export\s+(async\s+)?function\s+GET\b|export\s+const\s+GET\b/.test(src)) continue
        const skip = SKIP.find(([re]) => re.test(urlPath))
        if (skip) {
          skipped.push({ path: urlPath, reason: skip[1] })
          continue
        }
        const params = [...new Set([...src.matchAll(/\.get\(\s*["'`]([A-Za-z_][\w]*)["'`]\s*\)/g)].map((m) => m[1]))].filter(
          // headers.get("origin") 之類不是查詢參數
          (p) => !["origin", "authorization", "cookie", "content-type", "host", "referer", "user-agent"].includes(p.toLowerCase()),
        )
        routes.push({ path: urlPath, file: path.relative(REPO_ROOT, full), params, page })
      }
    }
  }
  walk(appDir)
  routes.sort((a, b) => a.path.localeCompare(b.path))
  return { routes, skipped }
}

const MAX_PER_ROUTE = 400

function expandRoute(route: Route, valuesFor: (p: string) => string[], idsForSegment: (seg: string, route: string) => string[]): string[] {
  // 動態段
  let bases = [route.path]
  for (const seg of route.path.match(/\[[^\]]+\]/g) ?? []) {
    const next: string[] = []
    for (const b of bases) for (const v of idsForSegment(seg, route.path)) next.push(b.replace(seg, encodeURIComponent(v)))
    bases = next
  }
  const params = [...new Set([...route.params, "q"])]
  const combos: Array<Record<string, string>> = [{}]
  // 單一參數
  for (const p of params) for (const v of valuesFor(p)) combos.push({ [p]: v })
  // 兩兩組合（例如 type＋id、projectId＋folderId／key）
  for (let i = 0; i < route.params.length; i++)
    for (let j = i + 1; j < route.params.length; j++)
      for (const a of valuesFor(route.params[i])) for (const b of valuesFor(route.params[j])) combos.push({ [route.params[i]]: a, [route.params[j]]: b })
  const urls: string[] = []
  for (const b of bases) {
    for (const c of combos) {
      const qs = new URLSearchParams(c).toString()
      urls.push(qs ? `${b}?${qs}` : b)
      if (urls.length >= MAX_PER_ROUTE) return urls
    }
  }
  return urls
}

/**
 * 把請求自己帶的參數值從回應裡拿掉：`?id=ISS-PRIVACY_MARK_…` 回 `{ error, id }`、
 * 轉址的 Location、頁面把網址寫進 RSC payload，都只是回顯，不是外洩。
 * 拿掉的是「整個參數值」，所以回應裡另外出現的標題（label＝完整標記）照樣抓得到。
 */
function stripEcho(body: string, url: string, template: string): string {
  const u = new URL(url, "http://x")
  const fixed = new Set(template.split("/"))
  const dynamic = u.pathname.split("/").map((seg) => decodeURIComponent(seg)).filter((seg) => !fixed.has(seg))
  // 只拿掉「本身含完整標記」的值（例如 id=ISS-PRIVACY_MARK_…）。搜尋字（PRIVACY_MARK、代號）不含完整標記，
  // 回顯了也不會被當成外洩；若把它們也拿掉，回應裡所有標記都會被一起抹掉，探針就瞎了。
  const marker = new RegExp(MARK_RE.source)
  const values = [...u.searchParams.values(), ...dynamic].filter((v) => marker.test(v))
  let out = body
  for (const v of values.sort((a, b) => b.length - a.length)) {
    for (const form of new Set([v, encodeURIComponent(v), JSON.stringify(v).slice(1, -1)])) out = out.split(form).join("«echo»")
  }
  return out
}

/* ------------------------------------------------------------------ */
/* 字串搜尋                                                            */
/* ------------------------------------------------------------------ */

function findPaths(value: unknown, needle: string, at = "$", out: string[] = []): string[] {
  if (out.length > 20) return out
  if (typeof value === "string") {
    if (value.includes(needle)) out.push(at)
  } else if (typeof value === "number") {
    if (String(value) === needle) out.push(at)
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => findPaths(v, needle, `${at}[${i}]`, out))
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (k.includes(needle)) out.push(`${at} 的鍵 "${k}"`)
      findPaths(v, needle, `${at}.${k}`, out)
    }
  }
  return out
}

/** 陣列索引不算身分：$.store.issues[12].t → $.store.issues[].t；HTML 內文一律算 "html"。 */
function normPath(p: string): string {
  return p.startsWith("…") ? "html" : p.replace(/\[\d+\]/g, "[]")
}

function htmlContexts(body: string, needle: string): string[] {
  const out: string[] = []
  let i = body.indexOf(needle)
  while (i >= 0 && out.length < 4) {
    out.push("…" + body.slice(Math.max(0, i - 80), i + needle.length + 20).replace(/\s+/g, " ") + "…")
    i = body.indexOf(needle, i + needle.length)
  }
  return out
}

/* ------------------------------------------------------------------ */
/* 清除：任何文字／JSON 欄位含本次代號的列都刪掉（含稽核、命令紀錄）     */
/* ------------------------------------------------------------------ */

async function cleanup(url: string) {
  const pool = new Pool({ connectionString: url })
  try {
    const cols = await pool.query<{ table_name: string; column_name: string }>(
      `select c.table_name, c.column_name from information_schema.columns c
         join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
        where c.table_schema = 'public' and t.table_type = 'BASE TABLE'
          and c.data_type in ('text', 'character varying', 'json', 'jsonb', 'ARRAY')
          and c.table_name <> '_prisma_migrations'`,
    )
    let pending = cols.rows
    let removed = 0
    for (let pass = 0; pass < 6 && pending.length; pass++) {
      const retry: typeof pending = []
      for (const { table_name, column_name } of pending) {
        try {
          const res = await pool.query(`delete from "${table_name}" where "${column_name}"::text like $1`, [`%${RUN}%`])
          removed += res.rowCount ?? 0
        } catch {
          retry.push({ table_name, column_name })
        }
      }
      pending = retry
    }
    // 月結與私人日誌的鍵沒有代號，但內容有：上面已經刪掉。殘留檢查：
    const left: string[] = []
    for (const { table_name, column_name } of cols.rows) {
      const res = await pool.query(`select count(*)::int as n from "${table_name}" where "${column_name}"::text like $1`, [`%${RUN}%`]).catch(() => null)
      if (res && res.rows[0].n > 0) left.push(`${table_name}.${column_name}×${res.rows[0].n}`)
    }
    console.log(`清除植入資料：刪 ${removed} 列${left.length ? `，殘留 ${left.join("、")}` : "，無殘留"}`)
  } finally {
    await pool.end()
  }
}

main()
  .catch(async (error) => {
    console.error("探針執行失敗：", error)
    await cleanup(dbUrl).catch(() => {})
    process.exitCode = 2
  })
  .finally(() => setTimeout(() => process.exit(process.exitCode ?? 0), 50))
