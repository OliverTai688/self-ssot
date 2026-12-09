/**
 * 讀取端的席位過濾（RES-044 後續：成員資料隔離）。
 *
 * 在這之前，loadOperatingStore() 把整個工作區的金流與人事資料送進每一個成員的瀏覽器，
 * 畫面上靠 isOwner()／canSeeTxn() 藏起來。藏起來不等於看不到：打開開發者工具就讀得到。
 * 這一層在伺服器把成員不該拿到的列拿掉，畫面、重新整理（/store）、AI 語料走的都是同一份。
 *
 * 規則跟畫面的判斷一致（runtime 的 myProjects()、canSeeTxn()、can()）：
 *   - 「參與」分兩層（26h · Owner #84）：看得到專案（memberProjectIds，含明確設成「檢視」的成員）與
 *     看得到金額（financeProjectIds，canSeeProjectFinance：帶領人、編輯、有自己負責的工作；「檢視」不算）。
 *     檢視成員只看進度、任務、文件；下面標「金額」的各項比照不參與。
 *   - 專案：清單照給，但看不到金額的專案拿掉預算、獎金率、上限（寫入端只讓負責人改這三欄）。
 *   - 交易（金額）：只有看得到金額的專案的交易。公司層級的交易不給。
 *   - 期的預算（金額）：看不到金額的專案拿掉 phaseCycles[].budget（期本身照給，關卡另依參與過濾）。
 *   - 薪資試算、出勤：只有自己的。出勤設定只留「有沒有發布」、自己的約定工時與哪些月份已鎖定。
 *   - 報帳、收件匣：只有自己送的。
 *   - 合約、期款（金額）：只有看得到金額的專案。
 *   - 銀行明細、現金帳戶、支出假設、發票：不給（對帳、現金燈、發票都是負責人的頁面）。
 *   - 專案備註（掛在專案上的留言，P-18）：只有參與的專案。
 *   - 月結：只留「哪個月鎖了」，異常說明、快照、401、寄件、報告都拿掉。
 *   - 財務節奏（F-01）的規則與每期紀錄：不給（Owner #24：節奏規則不開放成員；整頁成員看不到）。
 *   - 檔案物件（assets）：掛在專案上的只給這個專案的參與者（projectAccessLevel 不是 none），
 *     機密檔（sensitivity=confidential）只給帶領人（canSeeConfidential）；自己上傳的非機密檔照給；
 *     財務類資料夾（合約與報價、專案財務；26k · Owner #86）裡的檔比照金額：「檢視」成員不給；
 *     不屬於任何專案的照資料庫讀取規則（團隊的、自己的私人檔），但機密檔只給負責人。
 *     物件索引、⌘K、AI 語料、在物件上問 AI（object-access.ts）讀的都是這一份。
 *
 * 寫入不受影響：寫入管線比的是瀏覽器載到的列之間的差異，沒載到的列不會被當成刪除；
 * 這些集合的寫入權限也已經在 operating-commands.service.ts 裡擋了。
 *
 * 純函式、不碰資料庫，方便用腳本檢查（scripts/check-store-scope.mts）。
 */

import { isOwnAuthor, readsAsAuthor, type PeerAccessKind } from "@/lib/auth/author-identity"
import { findingScopeFor } from "@/lib/services/operating-findings-scope"
import { canSeeAsset, canSeeProjectFinance, financeFolderIds, isFinanceFolderKind, isReceiptAsset, projectAccessLevel, type MemberLevel, type ProjectAccessLevel } from "./project-member-access"
import { KEYED_COLLECTIONS, PERSISTED_COLLECTIONS, identifyRow, snapshotCollections, type CollectionSnapshot, type PersistedCollection } from "@/lib/ui-data/yuanzhan/operating-commands"

type Row = Record<string, unknown>

export type StoreViewerScope = {
  /** 負責人或可以切換身分的共用帳號：拿完整資料 */
  full: boolean
  /** 檢視者的席位代號（yz、lily…） */
  seatKeys: string[]
  /** 檢視者的 Profile.id（第 26j 輪 · Owner #85：以作者為界的列以它判斷本人）。 */
  profileId?: string | null
  /** 負責人替這位成員打開的「看其他成員的…」（只放寬讀取）。 */
  peer?: PeerAccessKind[]
  /**
   * 以作者為界的列的作者 Profile（id → Profile.id；null＝舊列）。伺服器讀資料庫時給，不進瀏覽器。
   * 沒給（檢查腳本、AI 共享對話的交集檢視者）＝只比對席位，與遷移前一樣。
   */
  authors?: { assets: Map<string, string | null>; intake: Map<string, string | null> }
  /**
   * 工作台身分 → 顯示名稱（第 26l 輪 · Owner #92）。「只能看」的別人的列作者欄會清空，畫面靠這個寫出交件人的名字。
   * 沒給＝寫「其他成員」。
   */
  names?: Map<string, string>
}

/**
 * 負責人打開「看其他成員的…」後讀到的別人的列（第 26j 輪）：作者欄清空、標 peer，
 * 畫面上就不會把它當成自己的（不出現改、刪、送出的入口；伺服器寫入守門本來就擋）。
 */
function asPeerRow(row: Row, field: "author" | "who", scope: StoreViewerScope, authorProfileId: string | null | undefined): Row {
  const key = str(row[field])
  if (!key || !scope.authors) return row
  if (isOwnAuthor({ authorKey: key, authorProfileId: authorProfileId ?? null }, { profileId: scope.profileId ?? null, seatKeys: scope.seatKeys })) return row
  // 第 26l 輪（Owner #92）：交件人／上傳者只給顯示名稱（不給工作台身分），唯讀分頁與檢查器寫得出是誰的
  return { ...row, [field]: "", peer: true, peerName: scope.names?.get(key) ?? "其他成員" }
}

/** 一列以作者為界的東西，這位檢視者讀起來算不算本人（第 26j 輪；規則在 author-identity.ts）。 */
function scopeReadsAsAuthor(scope: Pick<StoreViewerScope, "seatKeys" | "profileId" | "peer" | "authors"> | undefined, seatKeys: string[], authorKey: string, authorProfileId: string | null | undefined, kind: PeerAccessKind): boolean {
  if (!authorKey) return false
  return readsAsAuthor(
    { authorKey, authorProfileId: authorProfileId ?? null },
    { profileId: scope?.profileId ?? null, seatKeys, peer: scope?.peer ?? [] },
    kind,
  )
}

const arr = (value: unknown): Row[] => (Array.isArray(value) ? (value as Row[]) : [])
const str = (value: unknown): string => (typeof value === "string" ? value : "")

/** 參與的專案：專案負責人，或專案裡有自己負責的工作（與 runtime 的 myProjects() 同一條）。 */
export function memberProjectIds(store: Record<string, unknown>, seatKeys: string[]): Set<string> {
  const mine = new Set(seatKeys)
  const ids = new Set<string>()
  for (const p of arr(store.projects)) if (mine.has(str(p.owner)) && str(p.id)) ids.add(str(p.id))
  for (const i of arr(store.issues)) if (mine.has(str(i.owner)) && str(i.p)) ids.add(str(i.p))
  // 負責人在專案頁「成員」明確加進來的（PROJ-03）：檢視或編輯都算參與
  for (const p of arr(store.projects)) {
    const members = p.members && typeof p.members === "object" ? (p.members as Record<string, unknown>) : {}
    if (str(p.id) && [...mine].some((seat) => members[seat] === "view" || members[seat] === "edit")) ids.add(str(p.id))
  }
  return ids
}

/**
 * 看得到金額的專案（26h · Owner #84）：參與等級是帶領人或編輯（含沒設定但有自己負責的工作）。
 * 明確設成「檢視」的成員不在裡面——交易、預算、獎金比例與上限、期的預算、合約與期款、預算確認值都比照不參與。
 * 與下載授權的 canReadTxnInScope、畫面的 can('projectFinance')／pmSeesFinance 同一條。
 */
export function financeProjectIds(store: Record<string, unknown>, seatKeys: string[]): Set<string> {
  const ids = new Set<string>()
  for (const [id, level] of memberProjectLevels(store, seatKeys)) if (canSeeProjectFinance(level)) ids.add(id)
  return ids
}

/**
 * 每個專案對這個檢視者的參與等級（與 project-member-access.ts 的 projectAccessLevel 同一條；
 * 伺服器端雲端資料夾路由用的是同一個函式，只是那裡從資料庫讀）。
 */
export function memberProjectLevels(store: Record<string, unknown>, seatKeys: string[]): Map<string, ProjectAccessLevel> {
  const mine = new Set(seatKeys)
  const withTask = new Set<string>()
  for (const i of arr(store.issues)) if (mine.has(str(i.owner)) && str(i.p)) withTask.add(str(i.p))
  const levels = new Map<string, ProjectAccessLevel>()
  for (const p of arr(store.projects)) {
    const id = str(p.id)
    if (!id) continue
    const members = p.members && typeof p.members === "object" ? (p.members as Record<string, unknown>) : {}
    const granted = seatKeys.map((seat) => members[seat]).filter((v): v is MemberLevel => v === "view" || v === "edit")
    const explicit = granted.includes("edit") ? "edit" : granted.includes("view") ? "view" : null
    levels.set(id, projectAccessLevel({ isOwner: false, lead: mine.has(str(p.owner)), hasTask: withTask.has(id), explicit }))
  }
  return levels
}

/** 專案硬碟上的財務類資料夾（26k · Owner #86）：用途是合約／專案財務，或在這種資料夾底下。store 的 folders 列。 */
export function storeFinanceFolderIds(store: Record<string, unknown>): Set<string> {
  return financeFolderIds(arr(store.folders).map((f) => ({ id: str(f.id), parentId: str(f.parentId) || null, own: isFinanceFolderKind(f.kind) })))
}

/** 這個檔案物件成員看不看得到（full 的檢視者不經過這裡）。規則在 project-member-access.ts 的 canSeeAsset。
 *  financeFolders：storeFinanceFolderIds（沒給＝只看伺服器算好的 finFolder 旗標）。 */
export function memberCanSeeAsset(asset: Row, levels: Map<string, ProjectAccessLevel>, seatKeys: string[], scope?: StoreViewerScope, financeFolders?: Set<string>): boolean {
  const projectId = str(asset.projectId)
  // projectOrphan：資料庫有 project_id，但對不到工作台的專案（被刪掉、沒有編號）→ 當成沒參與
  const projectBound = !!projectId || asset.projectOrphan === true
  return canSeeAsset({
    full: false,
    projectBound,
    level: projectId ? (levels.get(projectId) ?? "none") : "none",
    confidential: str(asset.sensitivity) === "confidential",
    // 第 26j 輪（Owner #85）：本人以上傳者的 Profile 為準（舊列退回席位）；負責人打開的「看其他成員的…」只放寬讀取
    isAuthor: scopeReadsAsAuthor(scope, seatKeys, str(asset.author), scope?.authors?.assets.get(str(asset.id)), isReceiptAsset(asset) ? "receipts" : "uploads"),
    // 金額那一層（歸進專案的收據、財務類資料夾）只認真正的上傳者，不吃 peer（26k · SEC4-PEER）
    isOwnAuthor: !!str(asset.author) && isOwnAuthor({ authorKey: str(asset.author), authorProfileId: scope?.authors?.assets.get(str(asset.id)) ?? null }, { profileId: scope?.profileId ?? null, seatKeys }),
    receipt: isReceiptAsset(asset),
    // finFolder：伺服器照完整路徑（含已刪、看不到的上層夾）算好的旗標（安全驗證 B2：寧可多鎖，與下載判斷一致）
    financeFolder: asset.finFolder === true || (!!financeFolders && !!str(asset.folderId) && financeFolders.has(str(asset.folderId))),
  })
}

/**
 * 實況訪談來的 AI 備註（第 21 輪 O-02 ②／RES-048 §6.3）：還沒「本人已確認」的，只有本人（subject）看得到，
 * 負責人也一樣（Owner #54：確認後才給負責人）。其他 AI 備註、人的備註不受這一條影響。
 */
export function visibleInterviewNote(n: Row, seatKeys: string[]): boolean {
  if (n.aiNote !== true) return true
  const src = n.source && typeof n.source === "object" ? (n.source as Row) : null
  if (!src || str(src.kind) !== "interview") return true
  if (n.confirmed === true) return true
  return !!str(n.subject) && seatKeys.includes(str(n.subject))
}

/** 送給 AI（/ 叫 AI 寫備註）的某物件備註：不含變更紀錄，也不含未確認的訪談 AI 備註——不論誰叫都不送，
 *  否則 AI 結果寫成一般 AI 備註就繞過「確認前只給本人」（第 21 輪安全驗證）。 */
export function aiContextNotes(comments: unknown, parent: string): Row[] {
  return arr(comments).filter((n) => str(n.parent) === parent && n.kind !== "change" && visibleInterviewNote(n, []))
}

/** 每一位檢視者都要過的（含負責人）：未確認的訪談 AI 備註。實況本身由第 23 輪的 /status-interview 給（權限在那邊）。 */
function scopeForEveryone(store: Record<string, unknown>, scope: StoreViewerScope): Record<string, unknown> {
  const out: Record<string, unknown> = { ...store }
  if ("objectComments" in store) out.objectComments = arr(store.objectComments).filter((n) => visibleInterviewNote(n, scope.seatKeys))
  return out
}

export function scopeOperatingStore<T extends Record<string, unknown>>(input: T, scope: StoreViewerScope): T {
  const touches = arr(input.objectComments).some((n) => !visibleInterviewNote(n, scope.seatKeys))
  const store = (touches ? scopeForEveryone(input, scope) : input) as T
  if (scope.full) return store
  const mine = new Set(scope.seatKeys)
  const projects = memberProjectIds(store, scope.seatKeys)
  // 看得到金額的專案（26h · Owner #84）：參與裡扣掉明確設成「檢視」的
  const finance = financeProjectIds(store, scope.seatKeys)
  const out: Record<string, unknown> = { ...store }

  // 專案清單成員都看得到（專案頁、指派），但預算、獎金率與上限只留看得到金額的專案
  if ("projects" in store) {
    out.projects = arr(store.projects).map((p) => {
      const id = str(p.id)
      if (finance.has(id)) return p
      const rest: Row = { ...p }
      delete rest.budget
      delete rest.rate
      delete rest.cap
      // 專案健康（第 42 輪）是帶領人對專案的判斷，只給參與的人（「檢視」也算參與：健康不是金額）
      if (!projects.has(id)) delete rest.health
      return rest
    })
  }
  // 里程碑獎金（O-07 獎金參考；Owner #9）：只給看得到金額的專案。之前專案的 budget／rate／cap 拿掉了，
  // milestones[].bonus 卻還在（既有外洩，第 21 輪收掉）。寫入端沒收到 bonus 就沿用資料庫的值，不會被清成 0。
  // 關卡（viewer-gate.ts）再收一層：不是帶領人一律 bonusHidden、沒有 bonus 欄（Owner #79），「檢視」也一樣。
  if ("milestones" in store) {
    out.milestones = arr(store.milestones).map((m) => {
      if (finance.has(str(m.projectId)) || !("bonus" in m)) return m
      const rest: Row = { ...m }
      delete rest.bonus
      return rest
    })
  }
  // 期的預算（26h）：期本身是進度，照給（關卡另依參與過濾）；預算是金額，看不到金額的專案拿掉。
  // 寫入端：期的預算只有帶領人能改（applyPhaseCycle），檢視成員改不了，不會因為沒收到而被清掉。
  if ("phaseCycles" in store) {
    out.phaseCycles = arr(store.phaseCycles).map((c) => {
      if (finance.has(str(c.projectId)) || !("budget" in c)) return c
      const rest: Row = { ...c }
      delete rest.budget
      return rest
    })
  }
  if ("txns" in store) out.txns = arr(store.txns).filter((t) => finance.has(str(t.p)))
  // 專案備註串（P-18）：掛在專案上的備註只給參與這個專案的人（寫入端 applyComment 同一條）
  if ("objectComments" in store) {
    const allProjects = new Set(arr(store.projects).map((p) => str(p.id)).filter(Boolean))
    out.objectComments = arr(store.objectComments).filter((n) => !allProjects.has(str(n.parent)) || projects.has(str(n.parent)))
  }
  // 檔案物件：別的專案的檔（含檔名、objectKey、抽出的文字）不給，機密檔只給帶領人
  if ("assets" in store) {
    const levels = memberProjectLevels(store, scope.seatKeys)
    // 財務類資料夾裡的檔（報價、合約、預算；26k · Owner #86）：「檢視」成員比照金額不給（peer 放寬不放寬財務）
    const financeFolders = storeFinanceFolderIds(store)
    out.assets = arr(store.assets)
      .filter((a) => memberCanSeeAsset(a, levels, scope.seatKeys, scope, financeFolders))
      // 只有「因為打開了才看得到」的別人的檔才標 peer；本來就看得到的團隊檔照原樣（作者照顯示）
      .map((a) => (scope.peer?.length && !memberCanSeeAsset(a, levels, scope.seatKeys, { ...scope, peer: [] }, financeFolders) ? asPeerRow(a, "author", scope, scope.authors?.assets.get(str(a.id))) : a))
  }
  // 第 42 輪安全驗證 B2：系統寫的變更備註（kind=change）若提到這位成員看不到的檔案名稱（舊版畫面寫過
  // 「需求書出處：＜檔名＞ 第 N 段」），讀回時把檔名換掉；現在的畫面已經不寫檔名，這一層擋舊資料與舊分頁。
  if ("objectComments" in out && "assets" in store) {
    const seen = new Set(arr(out.assets).map((a) => str(a.id)))
    const hidden = arr(store.assets)
      .filter((a) => !seen.has(str(a.id)))
      .map((a) => str(a.name))
      .filter((name) => name.length >= 3)
      .sort((a, b) => b.length - a.length)
    if (hidden.length) {
      out.objectComments = arr(out.objectComments).map((n) => {
        if (n.kind !== "change" || typeof n.x !== "string") return n
        let x = n.x as string
        for (const name of hidden) if (x.includes(name)) x = x.split(name).join("（你看不到的文件）")
        return x === n.x ? n : { ...n, x }
      })
    }
  }
  // 里程碑的需求書出處（第 42 輪 Owner #73）：指向的檔案這位成員看不到（機密、別專案、自己沒參與）就整個拿掉，
  // 連 refCode 都不給；看得到的照給（段落文字由畫面從那份檔案讀回）。
  if ("milestones" in out) {
    const seen = new Set(arr(out.assets).map((a) => str(a.id)))
    out.milestones = arr(out.milestones).map((m) => {
      const src = m.src && typeof m.src === "object" ? (m.src as Row) : null
      if (!src || seen.has(str(src.asset))) return m
      const rest: Row = { ...m }
      delete rest.src
      return rest
    })
  }
  if ("payroll" in store) out.payroll = arr(store.payroll).filter((p) => mine.has(str(p.who)))
  if ("reimb" in store) out.reimb = arr(store.reimb).filter((r) => mine.has(str(r.who)))
  // 收件（第 26j 輪 · Owner #85）：交件人以 Profile 為準（舊列退回席位）；負責人打開「看其他成員的收據與收件」才加上其他成員的
  if ("intake" in store) {
    out.intake = arr(store.intake)
      .filter((x) => (scope.authors ? scopeReadsAsAuthor(scope, scope.seatKeys, str(x.who), scope.authors.intake.get(str(x.id)), "receipts") : mine.has(str(x.who))))
      .map((x) => (scope.peer?.length ? asPeerRow(x, "who", scope, scope.authors?.intake.get(str(x.id))) : x))
  }

  if ("contracts" in store) out.contracts = arr(store.contracts).filter((c) => finance.has(str(c.p)))
  if ("terms" in store) {
    const contracts = new Set(arr(out.contracts).map((c) => str(c.id)))
    out.terms = arr(store.terms).filter((t) => contracts.has(str(t.c)))
  }

  // 確認層（第 15 輪 · Owner #9／RES-048 Q3）：確認文件只有負責人看；確認值成員只拿到
  // 自己的獎金（seat 是自己）與參與專案的預算。別人的獎金連列都不給（名稱、金額、確認人都不出伺服器）。
  if ("artifacts" in store) out.artifacts = []
  if ("facts" in store) {
    out.facts = arr(store.facts).filter((f) => {
      const field = str(f.f)
      if (field.startsWith("bonus.")) return mine.has(str(f.seat))
      if (field.startsWith("budget.")) return finance.has(str(f.p))
      return false
    })
  }
  if ("bank" in store) out.bank = []
  if ("accounts" in store) out.accounts = []
  if ("invoices" in store) out.invoices = []
  if ("cashConfig" in store) out.cashConfig = {}
  if ("finRhythms" in store) out.finRhythms = []
  if ("finRuns" in store) out.finRuns = []

  if ("periods" in store) {
    // 鎖帳狀態成員需要（已結帳月份的交易要唯讀）；其餘都是負責人的東西
    out.periods = arr(store.periods).map((p) => ({
      id: p.id, st: p.st, by: "", at: 0, checklist: [], log: [], findings: [], snapshots: [], mailing: {}, vat: {}, reports: [],
    }))
  }

  if (store.timesheet && typeof store.timesheet === "object") {
    const sheet = store.timesheet as Record<string, unknown>
    const scoped: Record<string, unknown> = {}
    for (const key of scope.seatKeys) if (key in sheet) scoped[key] = sheet[key]
    const settings = sheet.__settings
    if (settings && typeof settings === "object") {
      const s = settings as Row
      const normal = (s.normal && typeof s.normal === "object" ? s.normal : {}) as Row
      scoped.__settings = {
        published: s.published === true,
        publishedAt: str(s.publishedAt),
        normal: Object.fromEntries(scope.seatKeys.filter((k) => k in normal).map((k) => [k, normal[k]])),
        // 哪些月份已鎖定（發薪後）成員要知道，畫面才會把那幾天畫成唯讀；鎖定紀錄（含解鎖原因）不給。
        ...(s.locks && typeof s.locks === "object" ? { locks: s.locks } : {}),
      }
    }
    out.timesheet = scoped
  }

  // 系統發現的範圍（S-12；第 17 輪從瀏覽器移到伺服器）：工作台只照這一份過濾成員看得到的系統發現。
  out.findingScope = findingScopeFor(store, scope.seatKeys, projects)
  // 負責人替這位成員打開的「看其他成員的…」（第 26l 輪 · Owner #92）：畫面只用來決定要不要畫「其他成員」唯讀分頁；
  // 列本身由上面的過濾決定（沒打開就不送），所以這個旗標放寬不了任何東西。
  out.viewerPeer = [...(scope.peer ?? [])]

  return out as T
}

/* ------------------------------------------------------------------ */
/* 哪些列可以附上「最後是誰改的」（新版介面第 33 輪 G-13／E33）           */
/* ------------------------------------------------------------------ */

/**
 * 成員可以拿到編輯者的集合（白名單；新集合預設不給）。
 * 金流、月結、薪資、帳戶、出勤設定這類負責人的東西一律不在裡面，即使成員看得到自己的那幾列。
 */
const MEMBER_EDITOR_COLLECTIONS: ReadonlySet<PersistedCollection> = new Set<PersistedCollection>([
  "journal", "privateJournal", "dayLogs", "todayIssues",
  "projects", "issues", "phases", "milestones", "objectives", "phaseCycles",
  "goals", "decisions", "threads", "docs", "commitments", "rhythms", "sessions", "occasions",
  "lineComments", "journalComments", "objectComments", "requests", "docObjects", "links",
  "folders", "chatChannels", "chatMessages", "reminders",
  // 以席位為 key 的兩張表：只有自己那一列（__settings 等設定列不給）
  "capacity", "timesheet",
])
const SEAT_KEYED: ReadonlySet<string> = new Set(["capacity", "timesheet"])

function rowsOf(store: Record<string, unknown>, collection: PersistedCollection): Array<[string, Row]> {
  const source = store[collection]
  if (KEYED_COLLECTIONS.includes(collection)) {
    if (!source || typeof source !== "object" || Array.isArray(source)) return []
    return Object.entries(source as Record<string, unknown>).filter(([, row]) => row && typeof row === "object").map(([k, row]) => [k, row as Row])
  }
  return arr(source).flatMap((row) => { const id = identifyRow(collection, row); return id ? [[id, row] as [string, Row]] : [] })
}

/** 一列直接寫在身上的專案代號（p、projectId、議題物件的 agenda.projectId） */
function directProjectRefs(row: Row): string[] {
  const agenda = row.agenda && typeof row.agenda === "object" ? (row.agenda as Row) : {}
  return [str(row.p), str(row.projectId), str(row.project), str(agenda.projectId)].filter(Boolean)
}

/**
 * 可以附上編輯者的列：{ 集合: 列 id 的集合 }。由 store 的過濾層回報，規則是「失效即收緊」：
 *   1. 只有過濾前後**一字不差**的列（完整給檢視者的列）。被裁切欄位、被換成佔位、被拿掉的列都不給——
 *      以後 scope／redact 新增任何裁切，這裡自動跟著收緊，不必逐集合補洞。
 *   2. 成員（非 full）：只限白名單集合；屬於沒參與專案的列（專案本身、任務、階段、里程碑、期、資料夾、
 *      頻道與訊息、議題物件、掛在這些東西上的備註）不給；找不到掛在哪裡的備註／訊息也不給；
 *      以席位為 key 的出勤、配置只有自己那一列。
 * raw：過濾前 store 的快照（snapshotCollections，必須在任何 hide／redact／scope 之前取；是字串，之後原地改列也不受影響）；
 * after：給這位檢視者的 store。
 */
export function editorRowIds(
  raw: CollectionSnapshot,
  after: Record<string, unknown>,
  scope: StoreViewerScope,
): Record<string, Set<string>> {
  const kept = snapshotCollections(after)
  const out: Record<string, Set<string>> = {}
  const allProjects = new Set(arr(after.projects).map((p) => str(p.id)).filter(Boolean))
  const myProjects = scope.full ? null : memberProjectIds(after, scope.seatKeys)
  // 每一列（任何集合）掛在哪個專案：'' ＝ 不屬於任何專案
  const projectOf = new Map<string, string>()
  if (myProjects) {
    for (const c of PERSISTED_COLLECTIONS) for (const [id, row] of rowsOf(after, c)) {
      const ref = c === "projects" ? id : directProjectRefs(row).find((x) => allProjects.has(x)) ?? ""
      if (!projectOf.has(id) || ref) projectOf.set(id, ref)
    }
    for (const a of arr(after.assets)) if (str(a.id)) projectOf.set(str(a.id), allProjects.has(str(a.projectId)) ? str(a.projectId) : "")
  }
  const memberAllows = (c: PersistedCollection, id: string, row: Row): boolean => {
    if (!myProjects) return true
    if (!MEMBER_EDITOR_COLLECTIONS.has(c)) return false
    if (SEAT_KEYED.has(c)) return scope.seatKeys.includes(id)
    const refs = c === "projects" ? [id] : directProjectRefs(row).filter((x) => allProjects.has(x))
    if (c === "objectComments" || c === "chatMessages") {
      const parent = c === "objectComments" ? str(row.parent) : str(row.channelId)
      if (!parent || !projectOf.has(parent)) return false
      const ref = projectOf.get(parent)!
      if (ref) refs.push(ref)
    }
    return refs.every((ref) => myProjects.has(ref))
  }
  for (const c of PERSISTED_COLLECTIONS) {
    const before_ = raw[c] ?? {}
    const after_ = kept[c] ?? {}
    const rows = new Map(rowsOf(after, c))
    for (const [id, json] of Object.entries(after_)) {
      if (!Object.prototype.hasOwnProperty.call(before_, id) || before_[id] !== json) continue
      const row = rows.get(id)
      if (!row || !memberAllows(c, id, row)) continue
      ;(out[c] ??= new Set()).add(id)
    }
  }
  return out
}
