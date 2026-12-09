/**
 * 可見性集中關卡（安全線第 39 輪，Owner 核准）。
 *
 * 在這之前，成員看得到什麼是一個一個補洞：store 的席位過濾（operating-store-scope.ts）擋了金流與檔案，
 * 但沒參與專案的任務、階段、里程碑、資料夾、聊天照樣送進成員的瀏覽器，AI「在物件上問」也讀得到它們的名稱。
 * 補洞補不完，所以改成一道關卡：送給檢視者的 store 一律經過 presentStoreForViewer()，集合採白名單。
 *
 * 規則不是新的，全部取自既有的權限函式：
 *   - 參與等級：project-member-access.ts 的 projectAccessLevel（經 memberProjectLevels 計算；負責人、帶領人、
 *     明確設定的 view／edit、有自己負責的工作）。等級是 none ＝ 沒參與。
 *   - 沒參與的專案：專案本身照舊給（既有規則：專案清單成員都看得到，預算／獎金率／上限已拿掉），
 *     但它底下的列一律不給——任務、階段、里程碑、判準、期、資料夾、頻道、訊息、議題物件、掛在它們上面的備註；
 *     哪些算「專案底下的列」與 editorRowIds() 的定義同一份。檔案與交易、合約沿用 scopeOperatingStore。
 *   - 里程碑獎金：只給負責人與這個專案的帶領人（Owner #9，畫面 pmdMsEffects 的 see 同一條）。
 *     其他人對每個里程碑都拿到 bonusHidden、沒有 bonus 欄（Owner #79：連有沒有獎金都不透露），畫面寫同一句「里程碑獎金只有本人與負責人看得到」。
 *   - 被指定的人：審核人是本人的任務、與會者是本人的會議、負責人是本人的節奏與承諾，照給那一列
 *     （只給那一列，不帶專案底下其他列）——讀得到才審得了、出席得了（第 39 輪修正：避免誤擋）。
 *   - 承諾（commitments）掛在沒參與的專案：只給名稱與狀態（id、t、st，limited:true），負責／週期／專案／條文與 logs 都拿掉（預檢 36-5、第 42 輪）。
 *   - 週配置（capacity）：Owner §20.4 的組織設定 org.memberSeesOwnerCapacity 關閉時，
 *     非 full 檢視者拿不到負責人席位那一列（換成空陣列，畫面形狀不變）；讀不到設定＝關閉（失效即收緊）。
 *     其他成員的配置一律不給（第 22 輪預檢 B1：成員只看自己的配置＋負責人那一列）；配置的備註串（cap:<席位>）同一條。
 *   - 負責人或可切換身分的共用帳號（full）：全部照給，關卡不動任何一列。
 *   - AI 共享對話（commonViewer）：答案每個席位都讀得到，所以專案子列只給「所有非 full 席位都看得到」的專案
 *     （逐席位參與等級取最低＝可見集合的交集），任何一步失敗就退到「不帶任何專案子列」。
 *
 * 白名單：STORE_GATE 列出每一個 store 鍵的處理方式。沒列到的鍵——
 *   - 開發模式（NODE_ENV 不是 production）：直接丟錯，讓新集合在第一次載入就被發現；
 *   - 正式環境：對成員不給（失效即收緊），並記一行警告。
 *
 * 純函式、不碰資料庫，檢查腳本（scripts/check-viewer-gate.mts）直接呼叫。
 */

import { canViewProject, type ProjectAccessLevel } from "./project-member-access"
import { memberProjectLevels, scopeOperatingStore, type StoreViewerScope } from "./operating-store-scope"

export type GateViewer = StoreViewerScope & {
  /** 組織設定（Owner §20.4）。沒有給＝讀不到＝收緊。 */
  org?: { memberSeesOwnerCapacity?: boolean } | null
  /** 負責人席位代號。沒有給或是空的＝不知道誰是負責人＝除了自己以外的週配置都不給。 */
  ownerSeats?: string[]
  /** 覆寫每個專案的參與等級（AI 共享對話的交集用）。有給就不從 seatKeys 推算。 */
  levels?: Map<string, ProjectAccessLevel>
}

type Row = Record<string, unknown>

/**
 * 每一個 store 鍵怎麼處理（白名單）。
 *   - pass：不掛在任何專案上，或已由上游依席位過濾（隱私層 hidePrivateDocObjects／hideOthersPersonalRequests、
 *     scopeOperatingStore 的金流與檔案規則）。後面的字是由誰過濾。
 *   - team：團隊共用、照給所有席位（見 capacity 的說明）。
 *   - project：列身上直接掛著專案（p／projectId）；沒參與就不給。
 *   - 其餘：掛在專案底下的列的子列，跟著父列走。
 */
export const STORE_GATE = {
  // ---- 專案底下的列（沒參與就不給） ----
  issues: "project+reviewer",
  phases: "project",
  milestones: "project+bonus",
  objectives: "child-of:milestones",
  phaseCycles: "project",
  folders: "project",
  chatChannels: "project",
  chatMessages: "child-of:chatChannels",
  objectComments: "child-of:any",
  docObjects: "agenda-project",
  threads: "project",
  occasions: "project-optional",
  rhythms: "project-optional",
  sessions: "child-of:rhythms",
  commitments: "project-optional+logs",
  repos: "keyed-by-project",
  // ---- 專案本身：清單照給，預算／獎金率／上限只給參與的（scopeOperatingStore） ----
  projects: "pass:scopeOperatingStore",
  // ---- 金流與人事：scopeOperatingStore 已依席位過濾 ----
  txns: "pass:scopeOperatingStore",
  contracts: "pass:scopeOperatingStore",
  terms: "pass:scopeOperatingStore",
  assets: "pass:scopeOperatingStore",
  payroll: "pass:scopeOperatingStore",
  reimb: "pass:scopeOperatingStore",
  intake: "pass:scopeOperatingStore",
  bank: "pass:scopeOperatingStore",
  accounts: "pass:scopeOperatingStore",
  invoices: "pass:scopeOperatingStore",
  cashConfig: "pass:scopeOperatingStore",
  finRhythms: "pass:scopeOperatingStore",
  finRuns: "pass:scopeOperatingStore",
  periods: "pass:scopeOperatingStore",
  timesheet: "pass:scopeOperatingStore",
  findingScope: "pass:scopeOperatingStore",
  // 第 26l 輪：這位成員被打開的「看其他成員的…」類別（只決定畫面要不要畫唯讀分頁）
  viewerPeer: "pass:scopeOperatingStore",
  // 確認層（第 15 輪）：確認文件成員拿不到；確認值只有自己的獎金與參與專案的預算
  artifacts: "pass:scopeOperatingStore",
  facts: "pass:scopeOperatingStore",
  // ---- 日誌與文件：隱私層（operating-private-objects.ts）已依作者過濾 ----
  journal: "pass:privacy",
  journalPeer: "pass:privacy",
  // 第 26l 輪：別人的日誌依作者分本（成員只有負責人那幾本，store 讀取時就篩好）
  journalPeers: "pass:privacy",
  privateJournal: "pass:privacy",
  dayLogs: "pass:privacy",
  todayIssues: "pass:privacy",
  requests: "pass:privacy",
  lineComments: "pass:privacy",
  journalComments: "pass:privacy",
  files: "pass:privacy",
  links: "pass:privacy",
  reminders: "pass:privacy",
  docRefFloor: "pass:counter",
  // ---- 公司層級、不掛專案 ----
  goals: "pass:company",
  decisions: "pass:company",
  // 承諾的來源文件（第 36 輪安全驗證）：文件本身沒有專案；只被「沒參與專案的承諾」引用的整列不給（名稱也是合約名），
  // 有一個看得到整列的承諾引用就給；沒被任何承諾引用的公司文件照舊。
  docs: "child-of:commitments",
  // 週配置：團隊的注意力比例，原型的「配置」頁並排畫出每個人；Owner §20.4 的 org.memberSeesOwnerCapacity
  // 關閉時，非 full 檢視者拿不到負責人那一列（伺服器生效，不只是前端拿掉面板）。
  capacity: "seat-keyed:capacity",
} as const satisfies Record<string, string>

export type GatedStoreKey = keyof typeof STORE_GATE

export class ViewerGateError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ViewerGateError"
  }
}

const isProduction = () => process.env.NODE_ENV === "production"

const arr = (value: unknown): Row[] => (Array.isArray(value) ? (value as Row[]) : [])
const str = (value: unknown): string => (typeof value === "string" ? value : "")

/** 已經過關卡的 store（與給誰）。回應邊界用它確認「這份 store 走過關卡」。 */
const PRESENTED = new WeakMap<object, GateViewer>()

export function wasPresented(store: unknown): boolean {
  return !!store && typeof store === "object" && PRESENTED.has(store as object)
}

type GateContext = {
  viewer: GateViewer
  levels: Map<string, ProjectAccessLevel>
  /** 各集合被關卡拿掉的列 id（備註、子列跟著父列走） */
  dropped: Set<string>
  /** 各集合留下的列 id */
  kept: Map<string, Set<string>>
}

const levelOf = (ctx: GateContext, projectRef: string): ProjectAccessLevel =>
  projectRef ? (ctx.levels.get(projectRef) ?? "none") : "none"

/** 參與等級不是 none。對不到專案（被刪、沒有編號）也算 none —— 失效即收緊。 */
const visibleProject = (ctx: GateContext, projectRef: string) => canViewProject(levelOf(ctx, projectRef))

function keep(ctx: GateContext, collection: string, rows: Row[], test: (row: Row) => boolean): Row[] {
  const kept = new Set<string>()
  const out: Row[] = []
  for (const row of rows) {
    const id = str(row.id)
    if (test(row)) {
      out.push(row)
      if (id) kept.add(id)
    } else if (id) ctx.dropped.add(id)
  }
  ctx.kept.set(collection, kept)
  return out
}

/** 配置的備註串掛在 cap:<席位>（第 22 輪 O-13）。 */
export const CAP_NOTE_PARENT = /^cap:([A-Za-z0-9_-]{1,40})$/
const mineSeat = (ctx: GateContext, key: unknown) => !!str(key) && ctx.viewer.seatKeys.includes(str(key))
const anyMine = (ctx: GateContext, keys: unknown) => Array.isArray(keys) && keys.some((k) => mineSeat(ctx, k))

/** 掛在專案上（可空）：沒掛專案照給；掛了就要看得到那個專案，或自己是被指定的人。 */
const projectOptional = (ctx: GateContext, row: Row, assigned: boolean) => {
  const ref = str(row.projectId)
  return !ref || assigned || visibleProject(ctx, ref)
}

/** 獎金只給負責人與這個專案的帶領人（Owner #9）。帶獎金的里程碑對其他人換成 bonusHidden。 */
function presentMilestoneBonus(ctx: GateContext, row: Row): Row {
  if (levelOf(ctx, str(row.projectId)) === "lead") return row
  // Owner #79（第 42 輪）：連「有沒有獎金」都保密——不是帶領人的人對每個里程碑都拿到同一種形狀
  // （沒有 bonus 欄、一律 bonusHidden:true），分不出 0 與有金額。
  const rest: Row = { ...row }
  delete rest.bonus
  rest.bonusHidden = true
  return rest
}

/**
 * 一個集合的列給這位檢視者看哪些。full 的檢視者原樣通過。
 * ctx 由 presentStoreForViewer 建立：子列（判準、訊息、備註）要先處理父列，順序見 PRESENT_ORDER。
 */
export function presentForViewer(collection: GatedStoreKey, value: unknown, ctx: GateContext): unknown {
  if (ctx.viewer.full) return value
  const rule = STORE_GATE[collection]
  switch (rule) {
    case "project":
      return keep(ctx, collection, arr(value), (row) => visibleProject(ctx, str(collection === "threads" ? row.p : row.projectId)))
    case "project+reviewer":
      // 任務：看得到專案，或審核人是本人（只給那一列）
      return keep(ctx, collection, arr(value), (row) => visibleProject(ctx, str(row.p)) || mineSeat(ctx, row.reviewer))
    case "project+bonus":
      return keep(ctx, collection, arr(value), (row) => visibleProject(ctx, str(row.projectId))).map((row) => presentMilestoneBonus(ctx, row))
    case "project-optional":
      // 會議：與會者是本人照給；節奏：負責人之一是本人照給
      return keep(ctx, collection, arr(value), (row) => projectOptional(ctx, row, anyMine(ctx, collection === "occasions" ? row.actorIds : row.ownerIds)))
    case "project-optional+logs": {
      // 承諾：沒參與的專案名稱與狀態照給（預檢 36-5），logs 拿掉；負責人是本人照給整列
      const out: Row[] = []
      // 引用到的文件：整列照給的承諾（看得到）與所有承諾各記一份，docs 規則用
      const docsFull = new Set<string>()
      const docsAny = new Set<string>()
      for (const row of arr(value)) {
        const full = projectOptional(ctx, row, mineSeat(ctx, row.owner))
        if (str(row.doc)) {
          docsAny.add(str(row.doc))
          if (full) docsFull.add(str(row.doc))
        }
        // 第 42 輪（預檢 36-5 收緊）：只剩名稱與狀態——負責、週期、專案、來源條文都不出伺服器（不只是畫面藏起來）
        out.push(full ? row : { id: row.id, t: row.t, st: row.st, logs: [], limited: true })
      }
      ctx.kept.set("commitmentDocs", docsFull)
      ctx.kept.set("commitmentDocsAny", docsAny)
      return out
    }
    case "child-of:commitments": {
      // 承諾的來源文件：只被沒參與專案的承諾引用 → 整列不給；有一個看得到的承諾引用、或沒被任何承諾引用 → 照給
      const full = ctx.kept.get("commitmentDocs") ?? new Set<string>()
      const any = ctx.kept.get("commitmentDocsAny") ?? new Set<string>()
      return keep(ctx, collection, arr(value), (row) => !any.has(str(row.id)) || full.has(str(row.id)))
    }
    case "child-of:rhythms": {
      const parents = ctx.kept.get("rhythms") ?? new Set<string>()
      return arr(value).filter((row) => parents.has(str(row.rhythmId)))
    }
    case "keyed-by-project": {
      // Evidence Repo：鍵是專案代號
      const src = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
      return Object.fromEntries(Object.entries(src).filter(([ref]) => visibleProject(ctx, ref)))
    }
    case "seat-keyed:capacity": {
      const src = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
      const ownerVisible = ctx.viewer.org?.memberSeesOwnerCapacity === true
      const owners = ctx.viewer.ownerSeats
      const out: Record<string, unknown> = {}
      for (const [seat, rows] of Object.entries(src)) {
        if (mineSeat(ctx, seat)) out[seat] = rows
        else if (!owners || !owners.length) out[seat] = [] // 不知道誰是負責人（沒給或席位表讀不到＝空）：只留自己的
        else if (owners.includes(seat)) out[seat] = ownerVisible ? rows : []
        // 第 22 輪預檢 B1（O-13／O-16 左樹「我的配置」）：成員只看自己的配置＋負責人那一列，其他成員的不給（只收緊）
        else out[seat] = []
      }
      return out
    }
    case "child-of:milestones": {
      const parents = ctx.kept.get("milestones") ?? new Set<string>()
      return keep(ctx, collection, arr(value), (row) => parents.has(str(row.milestoneId)))
    }
    case "child-of:chatChannels": {
      const parents = ctx.kept.get("chatChannels") ?? new Set<string>()
      return keep(ctx, collection, arr(value), (row) => parents.has(str(row.channelId)))
    }
    case "child-of:any":
      // 備註掛在專案上（沒參與就不給，與 applyComment 同一條），或掛在被拿掉的列上（跟著拿掉）
      return keep(ctx, collection, arr(value), (row) => {
        const parent = str(row.parent)
        if (ctx.levels.has(parent)) return visibleProject(ctx, parent)
        // 第 22 輪（O-13）：配置的備註串（parent＝cap:<席位>）跟著配置——只有那個人自己（與負責人，full）看得到
        const cap = CAP_NOTE_PARENT.exec(parent)
        if (cap) return mineSeat(ctx, cap[1])
        return !ctx.dropped.has(parent)
      })
    case "agenda-project":
      // 議題物件（docObject 的 agenda.projectId）：掛到沒參與的專案就不給；自己建的照給（與 canSeeAsset 的 isAuthor 同一條）
      return keep(ctx, collection, arr(value), (row) => {
        const agenda = row.agenda && typeof row.agenda === "object" ? (row.agenda as Row) : {}
        // 所屬專案：議題的 agenda.projectId，或物件本身的 p／projectId（與 editorRowIds 的 directProjectRefs 同一份）
        const refs = [str(agenda.projectId), str(row.p), str(row.projectId)].filter(Boolean)
        if (!refs.length) return true
        if (ctx.viewer.seatKeys.includes(str(row.author))) return true
        return refs.every((ref) => visibleProject(ctx, ref))
      })
    default:
      return value
  }
}

/** 子列在父列之後：判準跟里程碑、訊息跟頻道、備註跟所有專案底下的列。 */
const PRESENT_ORDER: GatedStoreKey[] = ["issues", "phases", "milestones", "objectives", "phaseCycles", "folders", "chatChannels", "chatMessages", "threads", "occasions", "rhythms", "sessions", "commitments", "docs", "repos", "capacity", "docObjects", "objectComments"]

/**
 * 送給檢視者的 store 唯一的出口：先做既有的席位過濾（scopeOperatingStore），再過這道關卡。
 * 回傳的物件記在 PRESENTED，回應邊界（viewer-gate-route.ts、工作台頁面）用 wasPresented() 確認。
 */
export function presentStoreForViewer<T extends Record<string, unknown>>(store: T, viewer: GateViewer): T {
  const scoped = scopeOperatingStore(store, viewer) as Record<string, unknown>
  const unknown = Object.keys(scoped).filter((key) => !Object.prototype.hasOwnProperty.call(STORE_GATE, key))
  if (unknown.length) {
    const message = `可見性關卡沒有登記這些 store 鍵：${unknown.join("、")}。請在 viewer-gate.ts 的 STORE_GATE 寫明成員看得到什麼。`
    if (!isProduction()) throw new ViewerGateError(message)
    console.warn(`[viewer-gate] ${message}（正式環境：成員不給）`)
  }
  let out: Record<string, unknown>
  if (viewer.full) {
    out = scoped
  } else {
    const ctx: GateContext = { viewer, levels: viewer.levels ?? memberProjectLevels(scoped, viewer.seatKeys), dropped: new Set(), kept: new Map() }
    out = {}
    for (const [key, value] of Object.entries(scoped)) {
      if (!Object.prototype.hasOwnProperty.call(STORE_GATE, key)) continue // 白名單以外：成員不給
      out[key] = value
    }
    for (const key of PRESENT_ORDER) if (key in out) out[key] = presentForViewer(key, out[key], ctx)
  }
  PRESENTED.set(out, { full: viewer.full, seatKeys: [...viewer.seatKeys] })
  return out as T
}

const RANK: Record<ProjectAccessLevel, number> = { none: 0, view: 1, edit: 2, lead: 3, owner: 4 }

/**
 * AI 共享對話（RES-038 §4、Owner #47）用的檢視者：答案每個席位都讀得到，所以每個專案的等級取
 * 「所有非 full 席位」裡最低的那一個（＝各席位可見集合的交集；獎金也只在每個人都是帶領人時才給）。
 * 沒有被指定的人例外（seatKeys 空）。任何一步失敗就退到 { full:false, seatKeys:[] }：不帶任何專案子列。
 * store 是提問者已過關卡的那一份：提問者看不到的專案本來就不在交集裡。
 */
export function commonViewerFor(store: Record<string, unknown>, memberSeats: string[], base: Pick<GateViewer, "org" | "ownerSeats">): GateViewer {
  const fallback: GateViewer = { full: false, seatKeys: [], org: base.org ?? null, ownerSeats: base.ownerSeats }
  try {
    const projects = arr(store.projects).map((p) => str(p.id)).filter(Boolean)
    const levels = new Map<string, ProjectAccessLevel>()
    if (!memberSeats.length) {
      // 沒有非 full 的席位：讀答案的人都是負責人
      for (const id of projects) levels.set(id, "owner")
      return { ...fallback, levels }
    }
    const perSeat = memberSeats.map((seat) => memberProjectLevels(store, [seat]))
    for (const id of projects) {
      let min: ProjectAccessLevel = "owner"
      for (const m of perSeat) {
        const l = m.get(id) ?? "none"
        if (RANK[l] < RANK[min]) min = l
      }
      levels.set(id, min)
    }
    return { ...fallback, levels }
  } catch {
    return fallback
  }
}
