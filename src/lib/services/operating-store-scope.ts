/**
 * 讀取端的席位過濾（RES-044 後續：成員資料隔離）。
 *
 * 在這之前，loadOperatingStore() 把整個工作區的金流與人事資料送進每一個成員的瀏覽器，
 * 畫面上靠 isOwner()／canSeeTxn() 藏起來。藏起來不等於看不到：打開開發者工具就讀得到。
 * 這一層在伺服器把成員不該拿到的列拿掉，畫面、重新整理（/store）、AI 語料走的都是同一份。
 *
 * 規則跟畫面的判斷一致（runtime 的 myProjects()、canSeeTxn()、can()）：
 *   - 專案：清單照給，但非參與專案的預算、獎金率、上限拿掉（寫入端只讓負責人改這三欄）。
 *   - 交易：只有「參與的專案」的交易（專案負責人，或專案裡有自己負責的工作）。公司層級的交易不給。
 *   - 薪資試算、出勤：只有自己的。出勤設定只留「有沒有發布」、自己的約定工時與哪些月份已鎖定。
 *   - 報帳、收件匣：只有自己送的。
 *   - 合約、期款：只有參與的專案。
 *   - 銀行明細、現金帳戶、支出假設、發票：不給（對帳、現金燈、發票都是負責人的頁面）。
 *   - 專案備註（掛在專案上的留言，P-18）：只有參與的專案。
 *   - 月結：只留「哪個月鎖了」，異常說明、快照、401、寄件、報告都拿掉。
 *   - 財務節奏（F-01）的規則與每期紀錄：不給（Owner #24：節奏規則不開放成員；整頁成員看不到）。
 *   - 檔案物件（assets）：掛在專案上的只給這個專案的參與者（projectAccessLevel 不是 none），
 *     機密檔（sensitivity=confidential）只給帶領人（canSeeConfidential）；自己上傳的非機密檔照給；
 *     不屬於任何專案的照資料庫讀取規則（團隊的、自己的私人檔），但機密檔只給負責人。
 *     物件索引、⌘K、AI 語料、在物件上問 AI（object-access.ts）讀的都是這一份。
 *
 * 寫入不受影響：寫入管線比的是瀏覽器載到的列之間的差異，沒載到的列不會被當成刪除；
 * 這些集合的寫入權限也已經在 operating-commands.service.ts 裡擋了。
 *
 * 純函式、不碰資料庫，方便用腳本檢查（scripts/check-store-scope.mts）。
 */

import { findingScopeFor } from "@/lib/services/operating-findings-scope"
import { canSeeAsset, projectAccessLevel, type MemberLevel, type ProjectAccessLevel } from "./project-member-access"

type Row = Record<string, unknown>

export type StoreViewerScope = {
  /** 負責人或可以切換身分的共用帳號：拿完整資料 */
  full: boolean
  /** 檢視者的席位代號（yz、lily…） */
  seatKeys: string[]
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

/** 這個檔案物件成員看不看得到（full 的檢視者不經過這裡）。規則在 project-member-access.ts 的 canSeeAsset。 */
export function memberCanSeeAsset(asset: Row, levels: Map<string, ProjectAccessLevel>, seatKeys: string[]): boolean {
  const projectId = str(asset.projectId)
  // projectOrphan：資料庫有 project_id，但對不到工作台的專案（被刪掉、沒有編號）→ 當成沒參與
  const projectBound = !!projectId || asset.projectOrphan === true
  return canSeeAsset({
    full: false,
    projectBound,
    level: projectId ? (levels.get(projectId) ?? "none") : "none",
    confidential: str(asset.sensitivity) === "confidential",
    isAuthor: !!str(asset.author) && seatKeys.includes(str(asset.author)),
  })
}

export function scopeOperatingStore<T extends Record<string, unknown>>(store: T, scope: StoreViewerScope): T {
  if (scope.full) return store
  const mine = new Set(scope.seatKeys)
  const projects = memberProjectIds(store, scope.seatKeys)
  const out: Record<string, unknown> = { ...store }

  // 專案清單成員都看得到（專案頁、指派），但預算、獎金率與上限只留參與的專案
  if ("projects" in store) {
    out.projects = arr(store.projects).map((p) => {
      if (projects.has(str(p.id))) return p
      const rest: Row = { ...p }
      delete rest.budget
      delete rest.rate
      delete rest.cap
      return rest
    })
  }
  if ("txns" in store) out.txns = arr(store.txns).filter((t) => projects.has(str(t.p)))
  // 專案備註串（P-18）：掛在專案上的備註只給參與這個專案的人（寫入端 applyComment 同一條）
  if ("objectComments" in store) {
    const allProjects = new Set(arr(store.projects).map((p) => str(p.id)).filter(Boolean))
    out.objectComments = arr(store.objectComments).filter((n) => !allProjects.has(str(n.parent)) || projects.has(str(n.parent)))
  }
  // 檔案物件：別的專案的檔（含檔名、objectKey、抽出的文字）不給，機密檔只給帶領人
  if ("assets" in store) {
    const levels = memberProjectLevels(store, scope.seatKeys)
    out.assets = arr(store.assets).filter((a) => memberCanSeeAsset(a, levels, scope.seatKeys))
  }
  if ("payroll" in store) out.payroll = arr(store.payroll).filter((p) => mine.has(str(p.who)))
  if ("reimb" in store) out.reimb = arr(store.reimb).filter((r) => mine.has(str(r.who)))
  if ("intake" in store) out.intake = arr(store.intake).filter((x) => mine.has(str(x.who)))

  if ("contracts" in store) out.contracts = arr(store.contracts).filter((c) => projects.has(str(c.p)))
  if ("terms" in store) {
    const contracts = new Set(arr(out.contracts).map((c) => str(c.id)))
    out.terms = arr(store.terms).filter((t) => contracts.has(str(t.c)))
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

  return out as T
}
