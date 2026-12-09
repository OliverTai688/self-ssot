import "server-only"

import { storedSource } from "@/lib/services/milestone-source"
import { ownAuthorWhere, peerMemberWhere } from "@/lib/auth/author-identity"
import { getYuanzhanSeats, seatDisplayNames } from "@/lib/auth/yuanzhan-actor"
import { db } from "@/lib/db"
import { blockIds, classifyPrivateDocObjects, classifyRequestScope, docObjectBlockIds, docRefFloor, hideOthersPersonalRequests, hidePrivateDocObjects, redactCommentLineOrigins, redactRequestOrigins } from "@/lib/services/operating-private-objects"
import { editorRowIds } from "@/lib/services/operating-store-scope"
import { commonViewerFor, presentStoreForViewer, type GateViewer } from "@/lib/services/viewer-gate"
import { findSettingField, parseSettingValue } from "@/lib/settings/operating-settings.catalog"
import { DEFAULT_ORG_KEY } from "@/lib/services/operating-settings.service"
import { parseCommandRowRef, snapshotCollections } from "@/lib/ui-data/yuanzhan/operating-commands"
import { normalizeMemberAccess } from "@/lib/services/project-member-access"
import { financeProjectFolderSet } from "@/lib/services/asset-project-access"
import { loadConfirmationLayer } from "@/lib/services/confirmation-layer-store"

/**
 * 讀取路徑（PLN-074 M5）。
 *
 * 寫入走 `commit()` → diff → commands；讀取是它的鏡像：把資料庫的列還原成
 * v5 runtime 認得的 `DB` 形狀。少了這一半，寫進去的東西讀不回來，
 * 工作台每次打開都會回到 seed —— 那比不保存更糟，因為它看起來保存了。
 *
 * 兩條規則：
 *   1. 讀取不建立任何東西。沒有 workspace 就回空，不 create（ARC-040）。
 *   2. `workbench_ref` 為空的列一律略過。它們是在反查欄位存在之前寫入的，
 *      還原不出工作台需要的 id，硬塞進去只會產生指不到東西的關聯。
 */

/** 只取工作台需要的欄位形狀；與 v5-seed 的鍵名一致。 */
export type OperatingStore = Record<string, unknown>

function iso(value: Date | null | undefined): string {
  return value ? value.toISOString().slice(0, 10) : ""
}

function dayStateSince(): Date {
  const since = new Date()
  since.setUTCHours(0, 0, 0, 0)
  since.setUTCDate(since.getUTCDate() - DAY_STATE_WINDOW_DAYS)
  return since
}

function seatKeyMap(profiles: Array<{ id: string; email: string }>): Map<string, string> {
  const seats = getYuanzhanSeats()
  const byEmail = new Map(profiles.map((p) => [p.email.toLowerCase(), p.id]))
  const map = new Map<string, string>()
  for (const seat of seats) {
    const profileId = byEmail.get(seat.email.toLowerCase())
    if (profileId) map.set(profileId, seat.actor)
  }
  return map
}

function toActorKeys(ids: string[], seatByProfile: Map<string, string>): string[] {
  return ids.map((id) => seatByProfile.get(id)).filter((key): key is string => Boolean(key))
}

/**
 * 有 ref 才還原得回去；沒有的列在工作台裡沒有身分可言。
 *
 * 泛型刻意不加 `extends { workbenchRef }` 約束：加了之後，在 Prisma client 尚未
 * 重新產生（欄位還不在生成型別裡）時 T 會塌成約束本身，讓整個檔案的欄位存取全部報錯，
 * 把真正的錯誤埋在噪音裡。不加約束則推導保有完整的列型別。
 */
/** AI 備註上的建議：只收 due／st／owner 三種欄位與短字串，其他一律丟掉。 */
const AI_SUGGEST_FIELDS = new Set(["due", "st", "owner"])
function aiSuggestion(value: unknown): { field: string; value: string; label: string } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const v = value as Record<string, unknown>
  const field = typeof v.field === "string" ? v.field : ""
  const next = typeof v.value === "string" ? v.value.slice(0, 40) : ""
  if (!AI_SUGGEST_FIELDS.has(field) || !next) return null
  return { field, value: next, label: typeof v.label === "string" ? v.label.slice(0, 40) : "" }
}

function withRef<T>(rows: T[]): Array<T & { workbenchRef: string }> {
  return (rows as Array<T & { workbenchRef: string | null }>).filter(
    (row): row is T & { workbenchRef: string } => Boolean(row.workbenchRef),
  )
}

/**
 * 今日脈絡與今日議題讀回多久。
 *
 * 這兩張表是一筆事件一列，會一直長；每次開頁都把一整年搬進瀏覽器沒有意義，
 * 日誌的日期選擇器實際上也只走得到最近這一段。超過視窗的列留在資料庫裡，
 * 不會被刪 —— 比對只發生在本地載到的列之間，沒載到的不會被當成「已刪除」送上去。
 */
const DAY_STATE_WINDOW_DAYS = 90

/** 聊天室訊息一次載回多少則（全專案合計）。 */
const CHAT_MESSAGE_WINDOW = 1500

/** 連結物件在 operating_doc_objects 裡的 kind（寫入端在 operating-commands.service）。 */
const LINK_KIND = "link"

const PROJECT_STATUS_FALLBACK = "進行中"
const TASK_STATUS_FALLBACK = "Todo"

const OCCASION_CATEGORY_LABEL: Record<string, string> = {
  COMPANY_EVENT: "公司活動",
  CLIENT_MEETING: "客戶會議",
  TRAVEL: "出差",
  BIRTHDAY: "生日",
  VISIT: "拜訪",
  ADMIN: "行政",
}

export async function findOperatingWorkspaceId(slug: string): Promise<string | null> {
  const workspace = await db.workspace.findUnique({ where: { slug }, select: { id: true } })
  return workspace?.id ?? null
}

/**
 * 整個工作區裡私人誕生的文件物件 → 主人。給分享前的私人資料清單用（operating-ai.service.ts 的 sharePreview）。
 * 只回傳物件代號與主人，日誌內容不出這個函式。
 */
export async function loadPrivateDocObjectOwners(workspaceId: string): Promise<Map<string, string>> {
  const seats = getYuanzhanSeats()
  const [profiles, journals, docs] = await Promise.all([
    db.profile.findMany({ where: { email: { in: seats.map((seat) => seat.email) } }, select: { id: true, email: true } }),
    db.operatingJournalEntry.findMany({ where: { workspaceId }, select: { authorId: true, onDate: true, visibility: true, blocks: true } }),
    db.operatingDocObject.findMany({ where: { workspaceId, kind: { not: LINK_KIND } } }),
  ])
  const seatByProfile = seatKeyMap(profiles)
  return classifyPrivateDocObjects(
    journals.map((row) => ({
      author: seatByProfile.get(row.authorId) ?? `profile:${row.authorId}`,
      day: iso(row.onDate),
      visibility: row.visibility,
      blocks: row.blocks,
    })),
    withRef(docs).map((row) => ({
      ref: row.workbenchRef,
      author: row.authorKey ?? "",
      day: iso(row.onDate),
      secs: ((row.payload ?? {}) as Record<string, unknown>).secs,
      visibility: row.visibility,
    })),
  )
}

/**
 * Owner §20.4「員工看得到負責人的週配置」。沒存過＝預設值（開）；讀不到或存的值壞了＝關（失效即收緊）。
 * 組織只有一個（operating-settings.service.ts 的 DEFAULT_ORG_KEY）。
 */
async function readMemberSeesOwnerCapacity(): Promise<boolean> {
  const field = findSettingField("org.memberSeesOwnerCapacity")
  if (!field) return false
  try {
    const row = await db.organizationSetting.findUnique({ where: { orgKey_key: { orgKey: DEFAULT_ORG_KEY, key: field.key } }, select: { value: true } })
    if (!row) return field.defaultValue === true
    const parsed = parseSettingValue(field, row.value)
    return parsed.ok && parsed.value === true
  } catch {
    return false
  }
}

export async function loadOperatingStore(workspaceId: string, viewerProfileId: string): Promise<OperatingStore> {
  return (await loadOperatingStoreWithPrivacy(workspaceId, viewerProfileId)).store
}

/**
 * 同 loadOperatingStore，另外回傳「私人誕生的文件物件 → 主人」（operating-private-objects.ts）。
 * AI 的共享對話要用它把連提問者自己的私人物件都排除（RES-038 §4）。
 */
export async function loadOperatingStoreWithPrivacy(
  workspaceId: string,
  viewerProfileId: string,
): Promise<{ store: OperatingStore; privateDocOwners: Map<string, string>; editorRows: () => Record<string, Set<string>>; viewerSeatKeys: string[]; commonViewer: () => GateViewer; viewer: GateViewer }> {
  const seats = getYuanzhanSeats()
  const profiles = await db.profile.findMany({
    where: { email: { in: seats.map((seat) => seat.email) } },
    select: { id: true, email: true },
  })
  const seatByProfile = seatKeyMap(profiles)
  const viewerSeatKeys = [seatByProfile.get(viewerProfileId)].filter((key): key is string => Boolean(key))
  // 負責人或可切換身分的共用帳號拿完整資料；其他人只拿自己該看的（operating-store-scope.ts）
  const ownerSeats = [...new Set(seats.filter((seat) => seat.role === "owner").map((seat) => seat.actor))]
  // 第 26j 輪（Owner #85）：同一個工作台身分可能有好幾位成員——「這位檢視者」的席位以 email 找，不用 actor 找
  const viewerEmail = profiles.find((p) => p.id === viewerProfileId)?.email.toLowerCase() ?? ""
  const viewerOwnSeat = viewerEmail ? seats.find((seat) => seat.email === viewerEmail) ?? null : null
  const viewerPeer = viewerOwnSeat?.peerAccess ?? []
  const ownAuthor = ownAuthorWhere({ profileId: viewerProfileId, seatKeys: viewerSeatKeys })
  const ownIntake = ownAuthorWhere({ profileId: viewerProfileId, seatKeys: viewerSeatKeys }, { key: "actorKey", pid: "actorProfileId" })
  const viewerScope: GateViewer = {
    // 第 26l 輪安全修正：完整資料只看「這位檢視者自己的席位」（以 email 找），不看同代號的其他席位
    full: !!viewerOwnSeat && (viewerOwnSeat.role === "owner" || viewerOwnSeat.canSwitchActor),
    seatKeys: viewerSeatKeys,
    profileId: viewerProfileId,
    peer: viewerPeer,
    // 可見性關卡要的組織設定（Owner §20.4）與負責人席位；讀不到設定＝收緊
    org: { memberSeesOwnerCapacity: await readMemberSeesOwnerCapacity() },
    ownerSeats,
  }

  const [
    goals,
    profileRows,
    taskRows,
    phaseRows,
    milestoneRows,
    objectiveRows,
    rhythmRows,
    sessionRows,
    occasionRows,
    journalRows,
    commentRows,
    requestRows,
    decisionRows,
    documentRows,
    commitmentRows,
    threadRows,
    repoRows,
    capacityRows,
    timesheetRows,
    txnRows,
    reimbRows,
    bankRows,
    payrollRows,
    fileRows,
    docObjectRows,
    peerPrivateJournalRows,
    dayLogRows,
    todayIssueRows,
    intakeRows,
    periodRows,
    contractRows,
    termRows,
    accountRows,
    assumptionRow,
    assetRows,
    folderRows,
    cycleRows,
    channelRows,
    messageRows,
    invoiceRows,
    finRhythmRows,
    finRunRows,
    reminderRows,
  ] = await Promise.all([
    db.operatingGoal.findMany({ where: { workspaceId } }),
    // 只讀這個工作區的專案（工作、階段、里程碑本來就這樣篩；RES-042 §11）。
    db.operatingProjectProfile.findMany({ where: { project: { workspaceId } }, include: { project: true } }),
    db.projectTask.findMany({ where: { project: { workspaceId } } }),
    db.projectPhaseNode.findMany({ where: { project: { workspaceId } } }),
    db.projectMilestone.findMany({ where: { phaseNode: { project: { workspaceId } } } }),
    db.projectObjective.findMany({ where: { milestone: { phaseNode: { project: { workspaceId } } } } }),
    db.rhythm.findMany({ where: { workspaceId } }),
    db.rhythmSession.findMany({ where: { rhythm: { workspaceId } }, include: { rhythm: true } }),
    db.occasion.findMany({ where: { workspaceId } }),
    // 私人日誌只有作者讀得到，即使同 workspace（契約 §18）。
    db.operatingJournalEntry.findMany({
      where: { workspaceId, OR: [{ visibility: "company" }, { authorId: viewerProfileId }] },
    }),
    db.operatingComment.findMany({ where: { workspaceId, deletedAt: null } }),
    db.operatingRequest.findMany({ where: { workspaceId } }),
    db.operatingDecision.findMany({ where: { workspaceId } }),
    db.operatingDocument.findMany({ where: { workspaceId } }),
    db.operatingCommitment.findMany({ where: { workspaceId } }),
    db.operatingThread.findMany({ where: { workspaceId } }),
    db.operatingEvidenceRepo.findMany({ where: { workspaceId } }),
    db.operatingCapacityPlan.findMany({ where: { workspaceId } }),
    db.operatingTimesheet.findMany({ where: { workspaceId } }),
    db.operatingTransaction.findMany({ where: { workspaceId }, orderBy: { onDate: "desc" } }),
    db.operatingReimbursement.findMany({ where: { workspaceId } }),
    db.operatingBankEntry.findMany({ where: { workspaceId }, orderBy: { onDate: "asc" } }),
    db.operatingPayrollDraft.findMany({ where: { workspaceId } }),
    // 私人文件只有作者看得到，與日誌同一條界線（契約 §18）。
    db.operatingLibraryFile.findMany({
      where: { workspaceId, OR: [{ space: "team" }, ...ownAuthor] },
    }),
    db.operatingDocObject.findMany({ where: { workspaceId } }),
    // 別人的私人日誌：只拿來判斷哪些物件是在私人日誌裡誕生的（契約 §18），內容不進 store。
    db.operatingJournalEntry.findMany({
      where: { workspaceId, visibility: "private", authorId: { not: viewerProfileId } },
      select: { authorId: true, onDate: true, blocks: true },
    }),
    db.operatingDayLog.findMany({
      where: { workspaceId, onDate: { gte: dayStateSince() } },
      orderBy: [{ onDate: "asc" }, { atTime: "asc" }, { createdAt: "asc" }],
    }),
    db.operatingTodayIssue.findMany({
      where: { workspaceId, onDate: { gte: dayStateSince() } },
      orderBy: [{ onDate: "asc" }, { createdAt: "asc" }],
    }),
    // 收件是個人的：成員只讀得到自己交的，負責人讀全部（RES-032 §5.7）。
    db.operatingIntakeItem.findMany({
      where: {
        workspaceId,
        status: { not: "discarded" },
        // 第 26j 輪（Owner #85）：交件人以 Profile 為準（舊列退回席位）；負責人打開「看其他成員的收據與收件」才加上其他成員的
        ...(viewerSeatKeys.includes("yz")
          ? {}
          : { OR: ownIntake.length ? [...ownIntake, ...(viewerPeer.includes("receipts") ? [peerMemberWhere({ key: "actorKey" })] : [])] : [{ id: { in: [] } }] }),
      },
      orderBy: { createdAt: "desc" },
    }),
    db.operatingPeriod.findMany({ where: { workspaceId }, orderBy: { period: "desc" } }),
    db.operatingContract.findMany({ where: { workspaceId } }),
    db.operatingContractTerm.findMany({ where: { workspaceId }, orderBy: { seq: "asc" } }),
    db.operatingCashAccount.findMany({ where: { workspaceId } }),
    db.operatingCashAssumption.findUnique({ where: { workspaceId } }),
    // 檔案物件：只讀得到團隊的與自己的私人檔（與文件庫同一條規則）。
    // 傳到一半與失敗的不送進工作台 —— 它們在畫面上由當下那一次上傳自己維持狀態，
    // 讀回來只會變成一張永遠 62% 的殭屍卡片。
    db.operatingAsset.findMany({
      where: {
        workspaceId,
        status: "ready",
        deletedAt: null,
        OR: [{ space: "team" }, ...ownAuthor],
      },
      orderBy: { createdAt: "desc" },
    }),
    // 專案硬碟的資料夾樹（PLN-075）。私人資料夾只有建立者讀得到，與檔案同一條規則。
    db.projectFolder.findMany({
      where: {
        workspaceId,
        deletedAt: null,
        OR: [{ space: "team" }, { createdByProfileId: viewerProfileId }],
      },
      orderBy: [{ depth: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
    }),
    db.projectPhaseCycle.findMany({ where: { workspaceId, deletedAt: null }, orderBy: { ordinal: "asc" } }),
    db.projectChatChannel.findMany({ where: { workspaceId, deletedAt: null }, orderBy: { sortOrder: "asc" } }),
    // 訊息一列一則，會一直長。只載最近這一段；沒載到的列留在資料庫裡，
    // 比對只發生在本地載到的列之間，不會被當成「已刪除」送上去。
    db.projectChatMessage.findMany({
      where: { workspaceId, deletedAt: null },
      orderBy: { sentAt: "desc" },
      take: CHAT_MESSAGE_WINDOW,
    }),
    // RES-044 FIN-2：從記帳士匯出檔匯入的發票
    db.operatingInvoice.findMany({ where: { workspaceId }, orderBy: { issuedOn: "desc" } }),
    // 財務節奏（F-01）：成員拿不到（scopeOperatingStore 清空），所以這裡不用先篩。
    db.operatingFinanceRhythm.findMany({ where: { workspaceId }, orderBy: { sortOrder: "asc" } }),
    db.operatingFinanceRhythmRun.findMany({ where: { workspaceId }, orderBy: { periodKey: "desc" } }),
    // 提醒（S-04）：只讀「提醒我的」與「我設的」；別人之間的提醒不進這個檢視者的畫面。
    db.operatingReminder.findMany({
      where: { workspaceId, OR: [{ targetKey: { in: viewerSeatKeys } }, { setByKey: { in: viewerSeatKeys } }] },
      orderBy: { remindAt: "asc" },
    }),
  ])

  /** 主鍵 → 工作台 id，讓子列的關聯接得回父列。 */
  const projectRefById = new Map(withRef(profileRows).map((row) => [row.projectId, row.workbenchRef]))
  // 期款掛在合約上，合約掛在專案上；工作台兩邊都用業務 id 串，所以要兩張對照表。
  const contractRefById = new Map(withRef(contractRows).map((row) => [row.id, row.workbenchRef]))
  const phaseRefById = new Map(withRef(phaseRows).map((row) => [row.id, row.workbenchRef]))
  const phaseProjectById = new Map(phaseRows.map((row) => [row.id, row.projectId]))
  const milestoneRefById = new Map(withRef(milestoneRows).map((row) => [row.id, row.workbenchRef]))
  const rhythmRefById = new Map(withRef(rhythmRows).map((row) => [row.id, row.workbenchRef]))
  const objectiveRefById = new Map(withRef(objectiveRows).map((row) => [row.id, row.workbenchRef]))
  const cycleRefById = new Map(withRef(cycleRows).map((row) => [row.id, row.workbenchRef]))
  const channelRefById = new Map(withRef(channelRows).map((row) => [row.id, row.workbenchRef]))
  const messageRefById = new Map(withRef(messageRows).map((row) => [row.id, row.workbenchRef]))
  // 資料夾不過 withRef：ROOT／INBOX 可能由上傳路徑的 bootstrap 建立，沒有業務 id。
  // 那種列直接用主鍵當身分，寫入端的 resolveWorkbenchRowId() 認得它。
  const folderRefById = new Map(folderRows.map((row) => [row.id, row.workbenchRef ?? row.id]))
  const folderRef = (id: string | null | undefined) => (id ? (folderRefById.get(id) ?? "") : "")
  // 財務類資料夾（26k · Owner #86，安全驗證 B2）：照完整路徑（含已刪、這位檢視者看不到的上層夾）在伺服器算好，
  // 與下載授權（financeProjectFolderSet）同一條；store 過濾讀 finFolder，不靠 store 裡剛好載到的資料夾樹
  const financeAssetFolders = await financeProjectFolderSet(assetRows.map((row) => row.folderId))

  /**
   * 日誌一定要分作者。
   *
   * 資料庫那一頭是 (workspace, author, date) 唯一，寫入也是照作者寫的；但讀回來時
   * 只用日期當鍵的話，同一天兩個人的日誌會互相覆蓋，最後由查詢順序決定誰留下來——
   * 看的人會在自己的編輯區看到對方的內容，一存檔就把它抄進自己那一列。
   *
   * `journalPeer` 只給右欄唯讀顯示用，不在可寫入的集合清單裡，所以它不會被比對、
   * 也不會被送回伺服器。
   */
  const journal: Record<string, unknown> = {}
  /**
   * 第 26l 輪（Owner #90）：別人的日誌依作者分本——`journalPeers[作者的工作台身分][日期]`。
   * 之前只有一本 `journalPeer`（以日期當鍵），好幾位成員同一天都寫時會互相蓋掉，負責人右欄標頭是 A、內容卻是 C。
   * 範圍：負責人（與共用帳號）拿每一位的公司日誌；成員只拿負責人那幾本（右欄只有負責人那一篇，維持原本的畫面）。
   * 對不到工作台身分的作者（停用、沒有席位）不送。
   */
  const journalPeers: Record<string, Record<string, unknown>> = {}
  // 個人空間的那一本：查詢已經只取得到自己的 private 列，這裡再擋一次，別人的不可能進來。
  const privateJournal: Record<string, unknown> = {}
  const viewerKey = viewerSeatKeys[0] ?? ""
  for (const row of journalRows) {
    const entry = { title: row.title ?? iso(row.onDate), blocks: row.blocks }
    if (row.visibility === "private") {
      if (row.authorId === viewerProfileId) privateJournal[iso(row.onDate)] = entry
      continue
    }
    if (row.authorId === viewerProfileId) {
      journal[iso(row.onDate)] = entry
      continue
    }
    const key = seatByProfile.get(row.authorId)
    if (!key || key === viewerKey) continue
    if (!viewerScope.full && !ownerSeats.includes(key)) continue
    ;(journalPeers[key] ??= {})[iso(row.onDate)] = entry
  }
  // 舊形狀（還沒換新的工作台分頁）：右欄那一位的那一本——與舊畫面的 jPeerKey 同一位（DB.people 裡第一位不是自己的人：
  // 負責人看到的是第一位成員、成員看到的是負責人）。只有一位成員時與之前完全一樣。
  const peerOrder = [...ownerSeats, ...seats.filter((seat) => seat.role !== "owner" && !seat.canSwitchActor).map((seat) => seat.actor)]
  const legacyPeerKey = peerOrder.find((key) => key !== viewerKey) ?? ""
  const journalPeer: Record<string, unknown> = journalPeers[legacyPeerKey] ?? {}

  const repos: Record<string, unknown> = {}
  for (const row of repoRows) {
    const ref = row.workbenchRef ?? projectRefById.get(row.projectId)
    if (!ref) continue
    // `pending`（待歸檔）沒有對應的欄位、不會被存下來，但工作台的 Evidence Repo 畫面直接讀
    // `r.pending.length`：少了這個空陣列，任何已經建過 repo 的專案一開那個畫面就會整頁不畫。
    repos[ref] = { version: row.version, frozen: row.frozen, readme: row.readme ?? "", versions: row.versions, tree: row.tree, pending: [] }
  }

  const capacity: Record<string, unknown> = {}
  for (const row of capacityRows) capacity[row.actorKey] = row.allocations
  const timesheet: Record<string, unknown> = {}
  for (const row of timesheetRows) timesheet[row.actorKey] = row.weeks

  /**
   * 行內留言的 `author` 是那一行的日誌作者，工作台靠 (author, blockId, day) 把留言掛回那一行。
   * 新列在 meta.lineAuthor 存了它；之前寫的列沒有，只能從「哪一份日誌或文件物件含這個
   * blockId」反查 —— 拿留言者 authorKey 頂替的話，留在對方日誌上的留言重整後就找不到行了。
   */
  const lineOwnerByBlock = new Map<string, string>()
  const indexBlocks = (blocks: unknown, owner: string | undefined | null) => {
    if (!owner || !Array.isArray(blocks)) return
    for (const block of blocks) {
      const id = (block as { id?: unknown } | null)?.id
      if (typeof id === "string" && !lineOwnerByBlock.has(id)) lineOwnerByBlock.set(id, owner)
    }
  }
  for (const row of journalRows) indexBlocks(row.blocks, seatByProfile.get(row.authorId))
  for (const row of docObjectRows) {
    const secs = ((row.payload ?? {}) as Record<string, unknown>).secs
    if (Array.isArray(secs)) for (const sec of secs) indexBlocks((sec as { blocks?: unknown } | null)?.blocks, row.authorKey)
  }

  const commentsByKind: Record<string, unknown[]> = { line: [], journal: [], object: [] }
  for (const row of commentRows) {
    const bucket = commentsByKind[row.targetType]
    if (!bucket) continue
    const meta = (row.meta ?? {}) as Record<string, unknown>
    const lineAuthor =
      (typeof meta.lineAuthor === "string" && meta.lineAuthor) ||
      (typeof meta.blockId === "string" && lineOwnerByBlock.get(meta.blockId)) ||
      row.authorKey ||
      ""
    bucket.push({
      id: row.workbenchRef ?? row.id,
      parent: row.targetRef,
      w: row.authorKey ?? "",
      author: row.targetType === "line" ? lineAuthor : (row.authorKey ?? ""),
      x: row.body,
      ts: meta.ts ?? "",
      day: meta.day ?? "",
      blockId: meta.blockId ?? "",
      // 留言裡引用的物件（{ty, rid}）；寫入端已經清洗過，這裡只確認是陣列。
      ...(Array.isArray(meta.refs) && meta.refs.length ? { refs: meta.refs } : {}),
      // 備註串：AI 備註（只有伺服器的 AI 流程寫得進來）、來源、人對 AI 備註的套用／不要。
      ...(meta.aiNote === true ? { aiNote: true } : {}),
      // AI 建議（O-02）：AI 流程寫的 { field, value, label }，人按「套用」才改資料。只讀回 AI 備註上的。
      ...(meta.aiNote === true && aiSuggestion(meta.suggest) ? { suggest: aiSuggestion(meta.suggest) } : {}),
      ...(meta.source && typeof meta.source === "object" && !Array.isArray(meta.source) ? { source: meta.source } : {}),
      // 實況訪談來的 AI 備註（第 21 輪 O-02 ②）：本人已確認、說話的是誰（未確認只有本人看得到，operating-store-scope.ts）
      ...(meta.aiNote === true && meta.confirmed === true ? { confirmed: true } : {}),
      ...(meta.aiNote === true && typeof meta.subject === "string" && meta.subject ? { subject: meta.subject.slice(0, 40) } : {}),
      // 「/ 叫 AI」寫回的 AI 備註（第 21 輪）：哪一個指令
      ...(meta.aiNote === true && typeof meta.command === "string" && meta.command ? { command: meta.command.slice(0, 20) } : {}),
      // LINE 原話（Owner #4）：先原樣帶出，下面 redactCommentLineOrigins 依檢視者遮蔽。
      ...(meta.lineOrigin && typeof meta.lineOrigin === "object" && !Array.isArray(meta.lineOrigin) ? { lineOrigin: meta.lineOrigin } : {}),
      ...(typeof meta.aiRef === "string" && meta.aiRef ? { aiRef: meta.aiRef, verdict: meta.verdict ?? "" } : {}),
      ...(meta.kind === "change" && meta.aiNote !== true ? { kind: "change" } : {}),
      ...(meta.pin === true && meta.aiNote !== true ? { pin: true } : {}),
    })
  }

  const store: OperatingStore = {
    goals: withRef(goals).map((row) => ({
      id: row.workbenchRef,
      t: row.title,
      period: row.period,
      pct: row.progressPct,
      ...(row.warning ? { warn: row.warning } : {}),
    })),

    projects: withRef(profileRows).map((row) => ({
      id: row.workbenchRef,
      t: row.project.name,
      client: row.client ?? "",
      goal: row.goalId ? (goals.find((g) => g.id === row.goalId)?.workbenchRef ?? "") : "",
      type: row.engagementType ?? "",
      owner: seatByProfile.get(row.project.ownerId) ?? "",
      status: row.operatingStatus || PROJECT_STATUS_FALLBACK,
      rate: row.bonusRatePct,
      cap: row.bonusCapPct,
      budget: row.budgetAmount,
      line: row.productLine ?? "",
      repo: row.evidenceRepoTag ?? "—",
      start: iso(row.startedOn) || "—",
      delivery: [],
      // 專案總表用的四欄（RES-034）。no 是 `0_工作區` 的資料夾序號，唯讀；
      // 其餘三欄由工作台的「下一步與重要度」表單寫回。
      no: row.project.legacyFolderNo ?? "",
      tier: row.project.priorityTier ?? 0,
      next: row.project.nextAction ?? "",
      // 第 42 輪（Owner 2026-12-07 專案列表）：專案健康 good｜watch｜risk；沒參與的成員由 operating-store-scope.ts 拿掉。
      health: row.project.health.toLowerCase(),
      desc: row.project.description ?? "",
      // 專案參與者與權限（PROJ-03）：{ 席位: view|edit }，負責人在專案頁「成員」調整
      members: normalizeMemberAccess(row.memberAccess),
    })),

    issues: withRef(taskRows).map((row) => ({
      id: row.workbenchRef,
      t: row.title,
      p: projectRefById.get(row.projectId) ?? "",
      owner: row.ownerKey ?? "",
      started: iso(row.startedOn),
      size: row.sizeClass ?? "M",
      st: row.operatingStatus || TASK_STATUS_FALLBACK,
      created: iso(row.createdAt),
      done: iso(row.completedAt),
      blocker: row.blocker ?? "",
      exp: row.expectation ?? "",
      ev: row.evidenceCount,
      pri: row.priority,
      due: iso(row.dueAt),
      rel: row.relations,
      cf: row.customFields,
      sub: row.subtasks,
      objectiveId: row.objectiveId ? (objectiveRefById.get(row.objectiveId) ?? "") : "",
      // 審核任務與「直接掛里程碑」（PLN-075）。舊列的 kind 是 TODO、其餘為空。
      kind: row.kind,
      msId: row.milestoneId ? (milestoneRefById.get(row.milestoneId) ?? "") : "",
      reviewer: row.reviewerKey ?? "",
      reviewResult: row.reviewResult ?? "",
      reviewedAt: row.reviewedAt ? row.reviewedAt.getTime() : 0,
      reviewNote: row.reviewNote ?? "",
    })),

    phases: withRef(phaseRows).map((row) => ({
      id: row.workbenchRef,
      projectId: projectRefById.get(row.projectId) ?? "",
      phase: row.phase.toLowerCase(),
      label: row.label,
      startOn: iso(row.startDate),
      endOn: iso(row.endDate),
      cycleId: row.phaseCycleId ? (cycleRefById.get(row.phaseCycleId) ?? "") : "",
      ordinal: row.ordinal ?? 0,
      stageKind: row.stageKind ?? "",
    })),

    milestones: withRef(milestoneRows).map((row) => ({
      id: row.workbenchRef,
      projectId: projectRefById.get(phaseProjectById.get(row.phaseNodeId) ?? "") ?? "",
      phaseId: phaseRefById.get(row.phaseNodeId) ?? "",
      title: row.title,
      // 空字串＝日期待補，不進日曆 —— 與寫入端的約定相同
      dueOn: iso(row.date),
      accept: row.acceptance ?? "",
      derivedFrom: row.derivedFrom ?? "",
      remind: row.remind ?? "",
      bonus: row.bonusAmount,
      state: row.status === "COMPLETED" ? "done" : "open",
      folderId: folderRef(row.folderId),
      // 第 42 輪（Owner #63）：里程碑自己的負責人；空字串＝沿用專案帶領人。
      owner: row.ownerKey ?? "",
      // 第 42 輪（Owner #73）：需求書出處 { asset, para, h }；看不到那份檔案的成員由 operating-store-scope.ts 拿掉。
      ...(storedSource(row.sourceRef) ? { src: storedSource(row.sourceRef) } : {}),
    })),

    objectives: withRef(objectiveRows).map((row) => ({
      id: row.workbenchRef,
      milestoneId: milestoneRefById.get(row.milestoneId) ?? "",
      title: row.title,
    })),

    rhythms: withRef(rhythmRows).map((row) => ({
      id: row.workbenchRef,
      title: row.title,
      kind: row.kind.toLowerCase(),
      scope: row.scope.toLowerCase(),
      ownerIds: toActorKeys(row.ownerIds, seatByProfile),
      rrule: row.rrule,
      dtstart: iso(row.dtstart),
      until: row.until ? iso(row.until) : null,
      timeOfDay: row.timeOfDay ?? "",
      timezone: row.timezone,
      expectMedia: row.expectMedia,
      derivedFrom: row.derivedFrom ?? "",
      remind: row.remind ?? "",
      active: row.active,
      // 屬於哪個專案（P-07）；空字串＝不屬於任何專案
      projectId: row.projectId ? (projectRefById.get(row.projectId) ?? "") : "",
    })),

    sessions: sessionRows
      .filter((row) => rhythmRefById.has(row.rhythmId))
      .map((row) => ({
        rhythmId: rhythmRefById.get(row.rhythmId) ?? "",
        occurrenceDate: iso(row.occurrenceDate),
        state: row.state.toLowerCase(),
        movedTo: row.movedTo ? iso(row.movedTo) : "",
        note: row.note ?? "",
        // 誰記的（第 42 輪）：別人記的那一次只有本人或負責人能刪或清掉，畫面據此不給入口
        author: row.recordedById ? (seatByProfile.get(row.recordedById) ?? "") : "",
        media: [],
      })),

    occasions: withRef(occasionRows).map((row) => ({
      id: row.workbenchRef,
      title: row.title,
      cat: OCCASION_CATEGORY_LABEL[row.category] ?? "公司活動",
      onDate: iso(row.onDate),
      endOn: row.endOn ? iso(row.endOn) : "",
      place: row.place ?? "",
      actorIds: toActorKeys(row.actorIds, seatByProfile),
      projectId: row.projectId ? (projectRefById.get(row.projectId) ?? "") : "",
      star: row.star,
      prep: row.prep,
      recap: row.recap ?? "",
      media: [],
      derivedFrom: row.derivedFrom ?? "",
      remind: row.remind ?? "",
      // 會議（PLN-075 OD-D）：資料夾 1:1、外部與會者、注意事項、產生時間。
      folderId: folderRef(row.folderId),
      guests: row.externalGuests ?? "",
      cautions: row.cautions ?? "",
      at: row.timeText ?? "",
      createdAt: row.createdAt.getTime(),
    })),

    decisions: withRef(decisionRows).map((row) => ({
      id: row.workbenchRef,
      t: row.title,
      body: row.body ?? "",
      d: iso(row.decidedOn),
    })),

    docs: withRef(documentRows).map((row) => ({
      id: row.workbenchRef,
      dir: row.direction,
      t: row.title,
      clauses: row.clauses,
    })),

    commitments: withRef(commitmentRows).map((row) => ({
      id: row.workbenchRef,
      doc: row.documentRef ?? "",
      clause: row.clauseRef ?? "",
      dir: row.direction,
      t: row.title,
      owner: row.ownerKey ?? "",
      st: row.status,
      due: row.cadence ?? "",
      logs: row.logs,
      projectId: row.projectId ? (projectRefById.get(row.projectId) ?? "") : "",
    })),

    threads: withRef(threadRows).map((row) => ({
      id: row.workbenchRef,
      p: row.projectId ? (projectRefById.get(row.projectId) ?? "") : "",
      t: row.title,
      closed: row.closed,
      msgs: row.messages,
      close: row.closeNote,
      files: row.files,
    })),

    txns: withRef(txnRows).map((row) => ({
      id: row.workbenchRef,
      d: iso(row.onDate),
      t: row.title,
      p: row.projectRef ?? "",
      cat: row.category ?? "",
      amt: row.amount,
      ...(row.formula ? { formula: row.formula } : {}),
      pass: row.passThrough,
      v: row.vouchers,
      files: Array.isArray(row.attachments) ? row.attachments : [],
      note: row.note ?? "",
      ...(row.taxAmount == null ? {} : { tax: row.taxAmount }),
      ...(Array.isArray(row.notes) && row.notes.length ? { notes: row.notes } : {}),
    })),

    intake: withRef(intakeRows).map((row) => ({
      id: row.workbenchRef,
      who: row.actorKey ?? "",
      t: row.title,
      amt: row.amount,
      d: iso(row.onDate),
      p: row.projectRef ?? "",
      st: row.status,
      file: row.file ?? null,
      reimb: row.reimbRef ?? "",
      txn: row.postedRef ?? "",
      at: row.createdAt.getTime(),
    })),

    contracts: withRef(contractRows).map((row) => ({
      id: row.workbenchRef,
      p: projectRefById.get(row.projectId) ?? "",
      total: row.totalAmount,
      termsDays: row.paymentTermsDays,
      clause: row.clauseRef ?? "",
      signedOn: iso(row.signedOn),
      st: row.status,
    })),

    terms: withRef(termRows).map((row) => ({
      id: row.workbenchRef,
      c: contractRefById.get(row.contractId) ?? "",
      seq: row.seq,
      label: row.label,
      amount: row.amount,
      pct: row.pctOfTotal,
      trigger: row.triggerKind,
      ms: row.milestoneRef ?? "",
      // 兩個日期分開存，差值就是這個客戶的付款落差；推演靠它平移。
      expectedOn: iso(row.expectedOn),
      invoicedOn: iso(row.invoicedOn),
      settledOn: iso(row.settledOn),
      st: row.status,
      txn: row.txnRef ?? "",
      // 催款紀錄（F-22，第 15 輪；只追加）
      dunning: Array.isArray(row.dunning) ? row.dunning : [],
    })),

    accounts: withRef(accountRows).map((row) => ({
      id: row.workbenchRef,
      name: row.name,
      kind: row.kind,
      opening: row.openingBalance,
      asOf: iso(row.openingAsOf),
    })),

    // 一個工作區一份。門檻與機率在資料庫存百分比整數，讀回工作台才換成倍數。
    cashConfig: assumptionRow
      ? {
          monthlyBurn: assumptionRow.monthlyBurn,
          runwayGreen: assumptionRow.runwayGreenMonths,
          runwayAmber: assumptionRow.runwayAmberMonths,
          coverageGreen: assumptionRow.coverageGreenPct / 100,
          coverageAmber: assumptionRow.coverageAmberPct / 100,
          overdueAmber: assumptionRow.overdueAmberDays,
          overdueRed: assumptionRow.overdueRedDays,
          probCHALLENGEABLE: assumptionRow.probChallengeablePct / 100,
          probPROPOSED: assumptionRow.probProposedPct / 100,
        }
      : {},

    // 月份本身就是身分（YYYY-MM），不需要 workbenchRef。
    periods: periodRows.map((row) => ({
      id: row.period,
      st: row.status,
      by: row.closedBy ?? "",
      at: row.closedAt ? row.closedAt.getTime() : 0,
      checklist: row.checklist,
      log: row.log,
      findings: row.findings,
      snapshots: row.snapshots,
      mailing: row.mailing,
      vat: row.vat,
      reports: row.reports,
    })),

    invoices: withRef(invoiceRows).map((row) => ({
      id: row.workbenchRef,
      dir: row.direction,
      no: row.invoiceNo,
      d: iso(row.issuedOn),
      taxId: row.counterpartyTaxId ?? "",
      party: row.counterpartyName ?? "",
      detail: row.detail ?? "",
      net: row.netAmount,
      tax: row.taxAmount,
      total: row.totalAmount,
      taxType: row.taxType ?? "",
      st: row.status,
      usage: row.usage ?? "",
      m: row.matchedRef ?? "",
    })),

    // 財務節奏：負責人改過或新增的規則（其餘用工作台內建的預設值）與每一期的完成紀錄。
    finRhythms: finRhythmRows.map((row) => ({
      id: row.workbenchRef,
      t: row.title,
      freq: row.frequency,
      day: row.dueDay,
      offset: row.dueOffset,
      how: row.method,
      sys: row.systemKey ?? "",
      owner: row.ownerKey ?? "",
      remind: row.remindDays,
      active: row.active,
      order: row.sortOrder,
      note: row.note ?? "",
      // 建立日：自訂規則從這一天之後到期的期間才列（不會一建立就把上一期列成逾期）
      since: iso(row.createdAt),
    })),
    finRuns: finRunRows.map((row) => ({
      id: row.workbenchRef,
      rule: row.rhythmRef,
      period: row.periodKey,
      st: row.status,
      on: row.doneOn ? iso(row.doneOn) : "",
      at: row.doneAt ? row.doneAt.getTime() : 0,
      by: row.doneBy ?? "",
      note: row.note ?? "",
      file: row.file ?? null,
    })),

    // 提醒（S-04）：時刻用毫秒；送出結果是伺服器排程寫的，工作台只讀。
    reminders: reminderRows.map((row) => ({
      id: row.workbenchRef,
      who: row.targetKey,
      by: row.setByKey,
      text: row.text,
      at: row.remindAt ? row.remindAt.getTime() : 0,
      st: row.status,
      guess: row.guess ?? "",
      src: { kind: row.sourceKind, label: row.sourceLabel ?? "", ref: row.sourceRef ?? "" },
      task: row.taskRef ?? "",
      ch: row.channel,
      sentAt: row.deliveredAt ? row.deliveredAt.getTime() : 0,
      via: row.deliveredVia ?? "",
      fail: row.failReason ?? "",
      snoozed: row.snoozed,
      created: row.createdAt.getTime(),
      changed: row.updatedAt.getTime(),
      seenAt: row.seenAt ? row.seenAt.getTime() : 0,
    })),

    reimb: withRef(reimbRows).map((row) => ({
      id: row.workbenchRef,
      who: row.actorKey ?? "",
      t: row.title,
      amt: row.amount,
      st: row.status,
      d: iso(row.onDate),
      ...(row.steps && typeof row.steps === "object" ? { steps: row.steps } : {}),
    })),

    bank: withRef(bankRows).map((row) => ({
      id: row.workbenchRef,
      d: iso(row.onDate),
      t: row.title,
      amt: row.amount,
      m: row.matchedRef ?? "",
      ...(row.balance == null ? {} : { bal: row.balance }),
    })),

    payroll: payrollRows.map((row) => ({
      who: row.actorKey,
      base: row.baseAmount,
      overtime: row.overtime,
      milestone: row.milestone,
      separate: row.separate,
    })),

    requests: withRef(requestRows).map((row) => {
      const payload = (row.payload ?? {}) as Record<string, unknown>
      return {
        id: row.workbenchRef,
        from: row.fromKey ?? "",
        to: row.toKey ?? "",
        day: iso(row.onDate),
        blockId: row.blockId ?? "",
        text: row.text,
        kind: row.kind,
        sentAt: row.sentAt ? row.sentAt.getTime() : 0,
        options: payload.options ?? [],
        replies: payload.replies ?? [],
        nudges: payload.nudges ?? [],
        pinged: payload.pinged ?? {},
        // 讀回已讀／已回覆／已結案，否則重整之後所有請求都會回到「沒人讀過」的狀態，
        // 逾期提醒重新開始跑，通知匣的未讀數也會一直是滿的。
        ...(payload.via == null ? {} : { via: payload.via }),
        ...(payload.seenAt == null ? {} : { seenAt: payload.seenAt }),
        ...(payload.firstReplyAt == null ? {} : { firstReplyAt: payload.firstReplyAt }),
        ...(payload.resolvedAt == null ? {} : { resolvedAt: payload.resolvedAt }),
        ...(payload.choice == null ? {} : { choice: payload.choice }),
        ...(payload.deferReason == null ? {} : { deferReason: payload.deferReason }),
        ...(payload.deferredAt == null ? {} : { deferredAt: payload.deferredAt }),
        // 撤回過哪幾則回覆：前端下一次整列寫回時要帶著，伺服器的合併才不會把它們當成「舊副本漏掉的」。
        ...(Array.isArray(payload.withdrawn) && payload.withdrawn.length ? { withdrawn: payload.withdrawn } : {}),
        // 詢問與回覆（S-01～S-03）：LINE 原話（讀的人不是當事人就遮掉，見 redactRequestOrigins）、
        // 持續討論的結論、承諾的期限、歸到哪個專案。
        ...(payload.origin && typeof payload.origin === "object" ? { origin: payload.origin } : {}),
        ...(payload.conclusion && typeof payload.conclusion === "object" ? { conclusion: payload.conclusion } : {}),
        ...(typeof payload.due === "string" && payload.due ? { due: payload.due } : {}),
        ...(typeof payload.projectId === "string" && payload.projectId ? { projectId: payload.projectId } : {}),
      }
    }),

    files: withRef(fileRows).map((row) => ({
      id: row.workbenchRef,
      name: row.name,
      category: row.category,
      tags: row.tags,
      space: row.space,
      author: row.authorKey ?? "",
      versions: row.versions,
    })),

    /** 檔案物件。id 用 refCode —— 它是伺服器指派、永不重生成的那一個身分（RES-018）。 */
    assets: assetRows.map((row) => ({
      id: row.refCode,
      assetId: row.id,
      name: row.displayName,
      kind: row.kind,
      objectKey: row.objectKey,
      bytes: row.sizeBytes ?? 0,
      mime: row.mimeType ?? "",
      status: row.status,
      space: row.space,
      origin: row.origin,
      author: row.authorKey ?? "",
      day: iso(row.bornDay),
      bornAt: row.bornAt ? row.bornAt.getTime() : row.createdAt.getTime(),
      text: row.extractedText ?? "",
      // 專案硬碟上的位置。projectId 為空＝不在任何專案硬碟上（日誌／文件庫／金流的檔）。
      projectId: row.projectId ? (projectRefById.get(row.projectId) ?? "") : "",
      // 有 project_id 但對不到工作台專案（專案被刪、沒有編號）：成員一律看不到（operating-store-scope.ts）
      ...(row.projectId && !projectRefById.has(row.projectId) ? { projectOrphan: true } : {}),
      folderId: folderRef(row.folderId),
      ...(row.folderId && financeAssetFolders.has(row.folderId) ? { finFolder: true } : {}),
      filedAt: row.filedAt ? row.filedAt.getTime() : 0,
      credit: row.creditCategory ?? "",
      // 機密等級（雲端檔才有）：成員的讀取過濾要用（operating-store-scope.ts，機密只給帶領人）
      sensitivity: row.sensitivity ?? "",
    })),

    folders: folderRows
      .filter((row) => projectRefById.has(row.projectId))
      .map((row) => ({
        id: row.workbenchRef ?? row.id,
        projectId: projectRefById.get(row.projectId) ?? "",
        parentId: folderRef(row.parentId),
        kind: row.kind,
        visibility: row.visibility,
        name: row.name,
        sortOrder: row.sortOrder,
        isSystem: row.isSystem,
        space: row.space,
        author: row.createdByProfileId ? (seatByProfile.get(row.createdByProfileId) ?? "") : "",
        note: row.note ?? "",
        createdAt: row.createdAt.getTime(),
      })),

    phaseCycles: withRef(cycleRows)
      .filter((row) => projectRefById.has(row.projectId))
      .map((row) => ({
        id: row.workbenchRef,
        projectId: projectRefById.get(row.projectId) ?? "",
        ordinal: row.ordinal,
        title: row.title ?? "",
        contractId: row.contractId ? (contractRefById.get(row.contractId) ?? "") : "",
        // 「還沒編預算」與「預算是 0」不是同一件事：沒編的不帶這個欄位。
        ...(row.budgetAmount == null ? {} : { budget: row.budgetAmount }),
        startOn: iso(row.startOn),
        endOn: iso(row.endOn),
        status: row.status,
        note: row.note ?? "",
      })),

    chatChannels: withRef(channelRows)
      .filter((row) => projectRefById.has(row.projectId))
      .map((row) => ({
        id: row.workbenchRef,
        projectId: projectRefById.get(row.projectId) ?? "",
        kind: row.kind,
        name: row.name,
        topic: row.topic ?? "",
        readOnly: row.isReadOnly,
        archived: row.isArchived,
        sortOrder: row.sortOrder,
        dropFolderId: folderRef(row.dropFolderId),
        author: row.createdByProfileId ? (seatByProfile.get(row.createdByProfileId) ?? "") : "",
      })),

    // 查詢是新到舊（為了只取最近一段），工作台要的是舊到新。
    chatMessages: withRef(messageRows)
      .filter((row) => channelRefById.has(row.channelId))
      .reverse()
      .map((row) => ({
        id: row.workbenchRef,
        channelId: channelRefById.get(row.channelId) ?? "",
        w: row.authorKey ?? "",
        ...(row.authorDisplayName ? { authorName: row.authorDisplayName } : {}),
        origin: row.origin,
        text: row.body,
        type: row.messageType,
        at: row.sentAt.getTime(),
        ...(row.editedAt ? { editedAt: row.editedAt.getTime() } : {}),
        ...(row.replyToId && messageRefById.has(row.replyToId) ? { replyTo: messageRefById.get(row.replyToId) } : {}),
        mentions: row.mentions,
        meta: row.meta,
      })),

    // 連結物件與文件物件同一張表，依 kind 分開。私人的只有作者讀得到。
    links: withRef(docObjectRows)
      .filter((row) => row.kind === LINK_KIND)
      .flatMap((row) => {
        const payload = (row.payload ?? {}) as Record<string, unknown>
        const space = payload.space === "personal" ? "personal" : "team"
        if (space === "personal" && !(row.authorKey && viewerSeatKeys.includes(row.authorKey))) return []
        if (typeof payload.url !== "string") return []
        return [
          {
            id: row.workbenchRef,
            url: payload.url,
            title: row.title,
            titleAuto: row.titleAuto,
            note: typeof payload.note === "string" ? payload.note : "",
            space,
            author: row.authorKey ?? "",
            day: iso(row.onDate),
            bornAt: typeof payload.bornAt === "number" ? payload.bornAt : row.createdAt.getTime(),
          },
        ]
      }),

    docObjects: withRef(docObjectRows.filter((row) => row.kind !== LINK_KIND)).map((row) => {
      const payload = (row.payload ?? {}) as Record<string, unknown>
      return {
        id: row.workbenchRef,
        type: row.kind,
        subType: row.subKind ?? row.kind,
        title: row.title,
        titleAuto: row.titleAuto,
        day: iso(row.onDate),
        author: row.authorKey ?? "",
        collapsed: payload.collapsed === true,
        createdAt: row.createdAt.getTime(),
        updatedAt: row.updatedAt.getTime(),
        secs: payload.secs ?? [],
        // 議題物件把到期日、負責人、帶過紀錄、討論與附件放在 payload.agenda，原樣帶回工作台。
        // owner／assigner（任務化）也在這一包裡，所以加欄位不動 schema、不用遷移。
        // 不攤平成欄位是刻意的：docObject 的 payload 是 JSON，議題多一個欄位不必動 schema。
        ...(payload.agenda ? { agenda: payload.agenda } : {}),
      }
    }),

    journal,
    journalPeer,
    journalPeers,
    privateJournal,
    repos,
    capacity,
    timesheet,
    lineComments: commentsByKind.line,
    journalComments: commentsByKind.journal,
    objectComments: commentsByKind.object,

    dayLogs: withRef(dayLogRows).map((row) => ({
      id: row.workbenchRef,
      day: iso(row.onDate),
      w: row.actorKey ?? "",
      t: row.atTime,
      kind: row.kind,
      text: row.text,
      // 真實時刻。occurredAt 是這個欄位上線後寫的列才有，之前的列由 createdAt 頂上 ——
      // createdAt 一直都是真實寫入時刻，只是從來沒被讀回工作台，所以舊脈絡也分得出補記。
      at: (row.occurredAt ?? row.createdAt).getTime(),
    })),

    todayIssues: withRef(todayIssueRows).map((row) => ({
      id: row.workbenchRef,
      author: row.authorKey ?? "",
      day: iso(row.onDate),
      blockId: row.blockId ?? "",
      text: row.text,
      at: row.flaggedAt ? row.flaggedAt.getTime() : row.createdAt.getTime(),
      // 沒完成的議題不帶 doneAt：工作台判斷的是「這個欄位在不在」，帶個 0 會被當成已完成。
      ...(row.doneAt ? { doneAt: row.doneAt.getTime() } : {}),
      ...(row.deferred > 0 ? { deferred: row.deferred } : {}),
      projectId: row.projectId ? (projectRefById.get(row.projectId) ?? "") : "",
    })),
  }
  // 私人日誌裡誕生的物件只有作者讀得到，負責人也一樣（與日誌同一條界線）。先拿掉，再做席位過濾。
  const journalAuthor = (authorId: string) => seatByProfile.get(authorId) ?? `profile:${authorId}`
  const privateDocOwners = classifyPrivateDocObjects(
    [...journalRows, ...peerPrivateJournalRows.map((row) => ({ ...row, visibility: "private" }))].map((row) => ({
      author: journalAuthor(row.authorId),
      day: iso(row.onDate),
      visibility: row.visibility,
      blocks: row.blocks,
    })),
    withRef(docObjectRows.filter((row) => row.kind !== LINK_KIND)).map((row) => ({
      ref: row.workbenchRef,
      author: row.authorKey ?? "",
      day: iso(row.onDate),
      secs: ((row.payload ?? {}) as Record<string, unknown>).secs,
      visibility: row.visibility,
    })),
  )
  // 工作台拿到的是實際生效的空間：新建子物件時沿用、編輯存檔時原樣帶回（operating-commands.service 的 applyDocObject）
  store.docObjects = (store.docObjects as Array<Record<string, unknown>>).map((doc) => ({
    ...doc,
    space: privateDocOwners.has(String(doc.id)) ? "personal" : "team",
  }))
  const peerPrivateBlocks = peerPrivateJournalRows.flatMap((row) => blockIds(row.blocks))
  // 文件物件的續號下限要算上看不到的物件，否則成員新建的物件會撞到別人私人物件的代號（template-objects.source.js）
  store.docRefFloor = docRefFloor(docObjectRows.map((row) => row.workbenchRef ?? ""))
  // ?@ 請求：寫在公司那一行上的每個席位都讀得到，其他只有當事人（ECO-2d，與畫面一致）
  const companyBlocks = new Set<string>([
    ...journalRows.filter((row) => row.visibility !== "private").flatMap((row) => blockIds(row.blocks)),
    ...withRef(docObjectRows.filter((row) => row.kind !== LINK_KIND))
      .filter((row) => !privateDocOwners.has(row.workbenchRef))
      .flatMap((row) => docObjectBlockIds(((row.payload ?? {}) as Record<string, unknown>).secs)),
  ])
  store.requests = classifyRequestScope(store.requests as Array<Record<string, unknown>>, companyBlocks)
  // 確認層（第 15 輪 · RES-048）：確認文件與確認值；成員的範圍在 scopeOperatingStore 收斂
  Object.assign(store, await loadConfirmationLayer(workspaceId))
  // 以作者為界的列的作者 Profile（第 26j 輪）：給席位過濾判斷本人，不放進 store（不送進瀏覽器）
  viewerScope.authors = {
    assets: new Map(assetRows.map((row) => [row.refCode, row.authorProfileId ?? null])),
    intake: new Map(intakeRows.filter((row) => row.workbenchRef).map((row) => [row.workbenchRef as string, row.actorProfileId ?? null])),
  }
  // 第 26l 輪（Owner #92）：「只能看」的別人的列寫交件人的名字
  viewerScope.names = seatDisplayNames()
  // 過濾前的快照（字串）：editors 只給過濾前後一字不差的列（editorRowIds，第 33 輪 E33）
  const rawRows = snapshotCollections(store)
  const visible = stripOthersClosedNotices(redactCommentLineOrigins(redactRequestOrigins(
    hideOthersPersonalRequests(hidePrivateDocObjects(store, privateDocOwners, viewerSeatKeys, peerPrivateBlocks), viewerSeatKeys),
    viewerSeatKeys,
    viewerScope.full,
  ), viewerSeatKeys, viewerScope.full), viewerSeatKeys)
  // 可見性集中關卡（第 39 輪）：席位過濾＋沒參與專案的子列與獎金，集合採白名單（viewer-gate.ts）
  const scoped = presentStoreForViewer(visible, viewerScope)
  // AI 共享對話：所有非負責人席位可見集合的交集（viewer-gate.ts commonViewerFor）
  const memberSeats = [...new Set(seats.filter((seat) => seat.role !== "owner").map((seat) => seat.actor))]
  const commonViewer = () => commonViewerFor(scoped as Record<string, unknown>, memberSeats, { org: viewerScope.org, ownerSeats })
  // viewer：這位檢視者的關卡情境（含作者 Profile、打開的「看其他成員的…」、名字）。稽核讀取用同一份（第 26l 輪 · 26j NB4）
  return { store: scoped, privateDocOwners, editorRows: () => editorRowIds(rawRows, scoped as Record<string, unknown>, viewerScope), viewerSeatKeys, commonViewer, viewer: viewerScope }
}

/**
 * 議題的結案通知（payload.agenda.closedNotice，第 45 輪）只給通知的對象本人：其他人（包括負責人）讀到的議題拿掉這個欄位，
 * 免得看得到建立者有沒有讀（已讀回條）。寫入端（withAgendaClosedNotice）沒收到這個欄位時沿用資料庫值，不會被清掉。
 */
function stripOthersClosedNotices<T extends Record<string, unknown>>(store: T, viewerSeatKeys: readonly string[]): T {
  if (!Array.isArray(store.docObjects)) return store
  const mine = new Set(viewerSeatKeys)
  return {
    ...store,
    docObjects: (store.docObjects as Array<Record<string, unknown>>).map((doc) => {
      const agenda = doc && doc.agenda && typeof doc.agenda === "object" && !Array.isArray(doc.agenda) ? (doc.agenda as Record<string, unknown>) : null
      const notice = agenda && agenda.closedNotice && typeof agenda.closedNotice === "object" ? (agenda.closedNotice as Record<string, unknown>) : null
      if (!agenda || !("closedNotice" in agenda) || (notice && mine.has(String(notice.to ?? "")))) return doc
      const { closedNotice: _hidden, ...rest } = agenda
      return { ...doc, agenda: rest }
    }),
  }
}

/** 每一列最後的編輯者：{ 集合: { 列 id: { actor, at } } } */
export type OperatingRowEditors = Record<string, Record<string, { actor: string; at: string }>>

/**
 * 每一列最後一次是誰寫的（新版介面 G-13：存檔衝突要寫出「誰」也改了這一筆）。
 *
 * 只對 allowed 裡的列給（第 33 輪 E1／E33）：allowed 由 store 的過濾層回報（editorRowIds）——
 * 只有完整給這位檢視者的列；被裁切、被換成佔位、被拿掉、屬於沒參與專案的列，以及白名單以外的集合都不在裡面。
 * 日誌（團隊、私人）以日期當 key，兩個人同一天各一本 key 相同：只回傳檢視者自己寫的。
 * 只回傳席位代號（yz／lily）與時間，不回傳內容；讀最近的命令紀錄，不建立任何資料。
 * 第 33 輪之前的命令紀錄沒有列代號，那些列不出現（工作台寫「對方」）。
 */
/** 一人一天一本的日誌（團隊、私人）：key 是日期，store 裡只有檢視者自己那一本，別人同一天的編輯不能配到這裡 */
const AUTHOR_BOOKS: ReadonlySet<string> = new Set(["journal", "privateJournal"])

export async function latestOperatingEditors(
  workspaceId: string,
  allowed: Record<string, Set<string>>,
  viewerSeatKeys: readonly string[],
): Promise<OperatingRowEditors> {
  if (!Object.keys(allowed).length) return {}
  const rows = await db.operatingCommandLog.findMany({
    where: { workspaceId, NOT: { rowRefs: { isEmpty: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 300,
    select: { actorKey: true, rowRefs: true, createdAt: true },
  })
  const out: OperatingRowEditors = {}
  for (const row of rows) {
    if (!row.actorKey) continue
    for (const ref of row.rowRefs ?? []) {
      const parsed = parseCommandRowRef(ref)
      if (!parsed) continue
      const { collection, id } = parsed
      if (!allowed[collection]?.has(id)) continue
      if (AUTHOR_BOOKS.has(collection) && !viewerSeatKeys.includes(row.actorKey)) continue
      const byId = (out[collection] ??= {})
      if (!byId[id]) byId[id] = { actor: row.actorKey, at: row.createdAt.toISOString() }
    }
  }
  return out
}

/** store 路由用：過濾後的 store，加上只對完整給這位檢視者的列算出的編輯者。 */
export async function loadOperatingStoreWithEditors(
  workspaceId: string,
  viewerProfileId: string,
): Promise<{ store: OperatingStore; editors: OperatingRowEditors }> {
  const { store, editorRows, viewerSeatKeys } = await loadOperatingStoreWithPrivacy(workspaceId, viewerProfileId)
  const editors = await latestOperatingEditors(workspaceId, editorRows(), viewerSeatKeys).catch(() => ({}))
  return { store, editors }
}
