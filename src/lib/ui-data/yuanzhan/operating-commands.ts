/**
 * 營運工作台寫入管線的共用契約（ARC-042）。
 *
 * 這個檔案同時被三個地方讀：
 *   - v5 runtime 的 `operating-persistence.source.js`（瀏覽器，Shadow DOM 內）
 *   - `/api/company/operating/commands` 的 route handler（伺服器）
 *   - `scripts/check-operating-commands.mjs` 的契約測試（node，不需 DB）
 *
 * 所以它必須是純的：沒有 DOM、沒有 Prisma、沒有 "server-only"。
 */

/* ------------------------------------------------------------------ */
/* 集合                                                                */
/* ------------------------------------------------------------------ */

/**
 * 有穩定業務 id、可以逐列比對的集合。
 *
 * `dayLogs`（今日脈絡）與 `todayIssues`（今日議題）在這裡是**一筆事件一列**，不是「一天一列」：
 * 一天一列的話，兩個席位同一天各寫一筆就會互相覆蓋整天的內容，最後只剩後寫的那個人的脈絡。
 *
 * 刻意不含 `journal`／`repos`（以 key 索引的物件）、`weekly`／`capacity`／`timesheet`
 * （陣列的陣列）、`changelog`／`history`（前端 undo 暫存）。它們各自需要不同的比對策略，
 * 在能處理之前列進來只會產生假的變更。
 */
export const PERSISTED_COLLECTIONS = [
  'journal',
  // 工作台個人空間的日誌：同一張表、visibility=private，只有作者讀得到
  'privateJournal',
  'dayLogs',
  'todayIssues',
  'phases',
  'milestones',
  'objectives',
  'rhythms',
  'sessions',
  'occasions',
  'projects',
  'issues',
  'goals',
  'decisions',
  'threads',
  'docs',
  'commitments',
  'repos',
  'capacity',
  'timesheet',
  'lineComments',
  'journalComments',
  'objectComments',
  'requests',
  'files',
  'docObjects',
  'txns',
  'reimb',
  'bank',
  'payroll',
  'intake',
  'periods',
  'contracts',
  'terms',
  'accounts',
  'cashConfig',
  // PLN-075 S2：專案工作區五大資源。資料夾樹、期、聊天室頻道與訊息。
  // 檔案 bytes 不在這裡 —— 上傳走預簽 URL 的 route handler，diff 佇列只送座標與關聯。
  'folders',
  'phaseCycles',
  'chatChannels',
  'chatMessages',
  // 連結物件：日誌裡貼上的網址。與文件物件同一張表（kind = 'link'），不另開表。
  'links',
  // RES-044 FIN-2：從記帳士（Simpany）匯出檔匯入的發票
  'invoices',
  // 新版介面 F-01／F-02：財務節奏的規則（負責人改過或新增的）與每一期的完成紀錄
  'finRhythms',
  'finRuns',
  // 新版介面 S-04：提醒（新表；LINE 私訊推送預設關閉，只推本人）
  'reminders',
  // 第 15 輪 確認層（RES-048 ART-1～4）：確認文件（定稿上傳走 /api/company/operating/artifacts，
  // 這裡只收作廢）與確認值（只新增；被取代只由伺服器補標記）
  'artifacts',
  'facts',
] as const

export type PersistedCollection = (typeof PERSISTED_COLLECTIONS)[number]

/**
 * 以 key 索引的集合：`DB.journal` 是 `{ '2026-09-22': { title, blocks } }` 而不是陣列。
 * 比對時把 key 當作列的 id，其餘與陣列集合完全相同。
 */
export const KEYED_COLLECTIONS: readonly PersistedCollection[] = [
  'journal',
  'privateJournal',
  'repos',
  'capacity',
  'timesheet',
  // 支出假設與門檻是「一個工作區一份」，用固定的 key 當列的身分
  'cashConfig',
]

/**
 * PLN-074 M1 開放寫入的集合。
 *
 * 選它們先行不是因為重要，是因為 Prisma 表已經存在且形狀正確（PLN-073 T1–T5），
 * 接錯了可以 drop 重來，沒有既有資料受影響。等於用零風險的集合把整條管線跑通一次。
 *
 * `phases`／`milestones`／`objectives` 原本列在 M1，當時退了出來：三者都掛在 `Project`
 * 上，而 v5 的 `PRJ-2026-004` 在 Prisma 裡還沒有對應列。M2 把專案接上之後它們才回來，
 * 而且各自會在專案尚未存下時拒絕，而不是造一個空殼專案。
 */
export const WRITE_ENABLED_COLLECTIONS: readonly PersistedCollection[] = [
  // M1：節奏／場合（專案無關）
  'rhythms',
  'sessions',
  'occasions',
  // M2 之後才接得上：三者都掛在 Project 上，專案側表定案後才有對應列
  'phases',
  'milestones',
  'objectives',
  // M2：日常協作
  'journal',
  'privateJournal',
  'projects',
  'issues',
  'goals',
  'decisions',
  // M3：Evidence、承諾、容量
  'docs',
  'commitments',
  'threads',
  'repos',
  'capacity',
  'timesheet',
  // M7：日誌右欄的兩人共用狀態（今日脈絡、今日議題）
  'dayLogs',
  'todayIssues',
  // M5：留言與請求
  'lineComments',
  'journalComments',
  'objectComments',
  'requests',
  // M6：文件庫與文件物件
  'files',
  'docObjects',
  // M4：帳務
  'txns',
  'reimb',
  'bank',
  'payroll',
  // RES-032：金流三面的收件匣與月結
  'intake',
  'periods',
  // 合約金流：合約、期款、現金帳戶與支出假設
  'contracts',
  'terms',
  'accounts',
  'cashConfig',
  // PLN-075 S2：專案工作區五大資源。
  // Owner 決策 OD-B 要求這條路只有一個寫入入口 —— commit() + opEnqueue 的 diff 佇列
  // （ARC-042），不另開 Server Action 旁路。所以新集合一樣在這份名單裡，
  // 而不是在 src/app/actions/ 底下另長一條。
  'folders',
  'phaseCycles',
  'chatChannels',
  'chatMessages',
  // 連結物件
  'links',
  // RES-044 FIN-2：發票（只有負責人能寫）
  'invoices',
  // F-01／F-02：財務節奏（規則與每期紀錄都只有負責人能寫，Owner #24）
  'finRhythms',
  'finRuns',
  // S-04：提醒（只有設的人與被提醒的人能改；送出時刻與結果只由伺服器排程寫）
  'reminders',
  // 第 15 輪 確認層：只有負責人能確認、作廢；成員送一律拒收（operating-commands.service.ts）
  'artifacts',
  'facts',
]

/**
 * 高風險集合（AGENTS.md §11 的 Finance）。
 *
 * M4 之前這份名單是硬性拒絕；現在它改為**提高稽核層級**——寫入照走，但稽核列
 * 標記 riskLevel=high，讓這些變更在紀錄裡與一般編輯分得開。
 *
 * 改變的理由是原本的顧慮已經不成立：擋住寫入是為了避免把原型的合成費率變成帳實，
 * 而 database 模式根本不載入 fixture，這些表只會收到使用者自己輸入的數字。
 * 獎金公式、稅務與薪資級距仍然不在系統裡 —— 工作台是在前端試算，
 * runtime 自己對薪資的說明就是「只更新本頁示例試算，不付款」。
 */
export const HIGH_RISK_COLLECTIONS: readonly PersistedCollection[] = [
  'txns',
  'reimb',
  'bank',
  'payroll',
  'intake',
  'periods',
  // 合約與期款決定推演與兩顆燈：改一筆金額就改變「還能活幾個月」的答案。
  'contracts',
  'terms',
  'accounts',
  'cashConfig',
  'invoices',
  'finRhythms',
  'finRuns',
  // 會排定對外的 LINE 私訊（預設關閉）：提高稽核層級
  'reminders',
  // 確認層：獎金、預算的確認值
  'artifacts',
  'facts',
]

export function isPersistedCollection(value: unknown): value is PersistedCollection {
  return typeof value === 'string' && (PERSISTED_COLLECTIONS as readonly string[]).includes(value)
}

/* ------------------------------------------------------------------ */
/* 列的身分                                                            */
/* ------------------------------------------------------------------ */

/**
 * 大部分集合用 `row.id`。`sessions` 是例外：它是節奏的單次覆寫，
 * 業務鍵是 (rhythmId, occurrenceDate)，Prisma 的 `rhythm_sessions_occurrence_key` 同樣以此為唯一鍵。
 */
export function identifyRow(collection: PersistedCollection, row: Record<string, unknown>): string | null {
  // 薪資試算一人一列，沒有 id；席位字串就是它的身分。
  // 支出假設一個工作區一份，沒有 id：固定用 'default' 當身分。
  if (collection === 'cashConfig') return 'default'

  if (collection === 'payroll') {
    return typeof row.who === 'string' && row.who.length > 0 ? row.who : null
  }

  // 物件留言沒有 id：它的身分是「誰、在哪個物件上、什麼時候說的」。
  if (collection === 'objectComments') {
    const { parent, w, ts } = row
    if (typeof parent !== 'string' || typeof w !== 'string' || typeof ts !== 'string') return null
    return `${parent}|${w}|${ts}`
  }

  if (collection === 'sessions') {
    const rhythmId = row.rhythmId
    const occurrenceDate = row.occurrenceDate
    if (typeof rhythmId !== 'string' || typeof occurrenceDate !== 'string') return null
    return `${rhythmId}|${occurrenceDate}`
  }

  return typeof row.id === 'string' && row.id.length > 0 ? row.id : null
}

/* ------------------------------------------------------------------ */
/* 快照與比對                                                          */
/* ------------------------------------------------------------------ */

export type CollectionSnapshot = Record<string, Record<string, string>>

export type RowChange = {
  collection: PersistedCollection
  id: string
  op: 'create' | 'update' | 'delete'
  /** delete 時省略。 */
  after?: unknown
}

/**
 * 穩定序列化：鍵依字典序輸出，讓「同樣的內容」永遠得到同一個字串。
 * 沒有這個，物件屬性的插入順序改變就會被誤判成 update。
 */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`

  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))

  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`
}

/** 只快照可比對的集合；其餘一律略過，不產生噪音。 */
export function snapshotCollections(
  db: Record<string, unknown>,
  collections: readonly PersistedCollection[] = PERSISTED_COLLECTIONS,
): CollectionSnapshot {
  const out: CollectionSnapshot = {}

  for (const collection of collections) {
    const source = db[collection]

    // 支出假設與燈號門檻（cashConfig）是一個物件、不是陣列：以前在這裡被略過，畫面改了門檻與支出估值
    // 卻從來沒有送出（第 34 輪 F-23 發現；它列在 KEYED_COLLECTIONS，但值是數字不是列，整份被跳過）。當成身分固定為 'default' 的一列；空物件＝還沒設定，不產生列。
    if (collection === 'cashConfig' && source && typeof source === 'object' && !Array.isArray(source)) {
      out[collection] = Object.keys(source as Record<string, unknown>).length ? { default: stableStringify(source) } : {}
      continue
    }

    if (KEYED_COLLECTIONS.includes(collection)) {
      if (!source || typeof source !== 'object' || Array.isArray(source)) continue
      const byKey: Record<string, string> = {}
      for (const [key, row] of Object.entries(source as Record<string, unknown>)) {
        if (!row || typeof row !== 'object') continue
        byKey[key] = stableStringify(row)
      }
      out[collection] = byKey
      continue
    }

    if (!Array.isArray(source)) continue

    const byId: Record<string, string> = {}
    for (const row of source) {
      if (!row || typeof row !== 'object') continue
      const id = identifyRow(collection, row as Record<string, unknown>)
      if (!id) continue
      byId[id] = stableStringify(row)
    }
    out[collection] = byId
  }

  return out
}

/**
 * 比對兩份快照，回傳被改動的列。
 *
 * 未變動的集合完全不出現在輸出裡 —— 這是「只送改動的列，不送整包 store」
 * （PLN-071 YZLIVE-005 的停止條件）在程式上的落點。
 */
export function diffCollections(before: CollectionSnapshot, after: CollectionSnapshot): RowChange[] {
  const changes: RowChange[] = []
  const collections = new Set([...Object.keys(before), ...Object.keys(after)])

  for (const key of collections) {
    if (!isPersistedCollection(key)) continue
    const prev = before[key] ?? {}
    const next = after[key] ?? {}

    for (const [id, json] of Object.entries(next)) {
      const had = Object.prototype.hasOwnProperty.call(prev, id)
      if (!had) changes.push({ collection: key, id, op: 'create', after: JSON.parse(json) })
      else if (prev[id] !== json) changes.push({ collection: key, id, op: 'update', after: JSON.parse(json) })
    }

    for (const id of Object.keys(prev)) {
      if (!Object.prototype.hasOwnProperty.call(next, id)) {
        changes.push({ collection: key, id, op: 'delete' })
      }
    }
  }

  return changes
}

/* ------------------------------------------------------------------ */
/* 線上契約                                                            */
/* ------------------------------------------------------------------ */

export const OPERATING_COMMANDS_ENDPOINT = '/api/company/operating/commands'

export type OperatingCommand = {
  /** 前端生成的冪等鍵：重送同一個 clientRef 不會產生第二列。 */
  clientRef: string
  op: 'create' | 'update' | 'delete'
  /** 稽核顯示用的中文物種名，不參與路由判斷。 */
  ent: string
  /** 稽核顯示用的這一筆名字。 */
  label: string
  /**
   * 稽核顯示用的「改了什麼」一句話（commit() 的第一條下游影響）。
   * 選填：自動保存沒有這句話，舊版前端也不會送。伺服器存之前會再清一次。
   */
  detail?: string
  /**
   * 新版介面第 25 輪 G-15：這是「復原」，復原的是自己哪一筆命令的 clientRef。
   * 伺服器依它找到原本那一筆（存的是雜湊），守門通過才套用（operating-undo.service）。
   */
  undoOf?: string
  /**
   * 第 26 輪補缺 26a：明確的批次操作（目前只有復原）。前端用它跳過「比對出大量刪除／漂移」的攔截；
   * 伺服器不採信它（修正 2）——一個請求的數量上限只豁免帶 undoOf、過了復原守門的命令。
   */
  bulk?: boolean
  changes: RowChange[]
}

export type CommandBatchRequest = {
  baseVersion: number
  commands: OperatingCommand[]
}

export type CommandRejection = {
  clientRef: string
  code:
    | 'write_not_enabled'
    | 'unknown_collection'
    | 'invalid_payload'
    | 'apply_failed'
    /** 該月已結帳：金額、日期、歸屬唯讀（RES-032 §5.4 B-3） */
    | 'period_closed'
    /** 席位沒有這個動作的權限（例如非負責人鎖帳） */
    | 'forbidden'
    /** G-15 復原被守門擋下：不是自己的、超過 10 分鐘、不是最新一筆、別人改過、已經復原過 */
    | 'undo_refused'
  message: string
  collection?: string
}

export type CommandBatchResponse = {
  version: number
  applied: string[]
  rejected: CommandRejection[]
}

/** 單次 commit 通常只動 1–3 列；超過這個數量代表比對出了問題，寧可擋下來。 */
export const MAX_CHANGES_PER_COMMAND = 200

/**
 * 一個請求裡、沒有批次旗標（bulk）也不是復原（undoOf）的刪除，最多幾列（第 26 輪補缺 26a 修正 1，伺服器第二道）。
 * 前端在比對時先攔（opEnqueue），這裡防的是前端的基準線出錯（載入不完整、集合換成過濾後的副本）時一次刪掉一大片。
 */
export const MAX_UNFLAGGED_DELETES_PER_REQUEST = 200

/**
 * 一個請求裡「不是復原」的修改最多幾列（第 26 輪補缺 26a 修正 2，最後防線）。前端每個請求本來就切在這以內
 * （opNextBatch），所以合法的大量修改（全部標已讀、批次改類別）只會分成幾個請求送，不會被擋。
 */
export const MAX_UNFLAGGED_UPDATES_PER_REQUEST = 2000

/**
 * 同一筆命令裡的套用順序（伺服器 orderByDependency 用；前端切批前也照這個順序排，
 * 不會把「新專案」與「它的階段」、「解除勾稽」與「刪交易」切到不同批而變成半套）。沒列的集合排 20。
 */
export const APPLY_PRIORITY: Partial<Record<PersistedCollection, number>> = {
  projects: 0,
  contracts: 5,
  folders: 10,
  phaseCycles: 11,
  phases: 12,
  milestones: 13,
  objectives: 14,
  // 狀態變更會在同一筆命令裡建立專案主頻道並寫一則系統訊息；頻道要先落地。
  chatChannels: 15,
  // 第 26f 輪：轉任務＝同一筆命令建任務、再把訊息標上 taskId；任務先落地，訊息那一列才查得到它（不論 diff 的順序）。
  issues: 16,
  // 解除勾稽要先於交易的刪除與改金額落地（已勾稽的交易不能刪、金額鎖定；見 applyTransaction）。
  bank: 18,
}
export const MAX_COMMANDS_PER_BATCH = 50

/**
 * 單次 commit 的變更量上限（位元組）。
 *
 * 守的是「bytes 不該走這條路」：檔案內容應該走 R2 預簽網址，而不是以 base64
 * 夾在某個欄位裡被 diff 一起送上來。真的有那種東西時，寧可擋下來並說清楚，
 * 也不要讓一張 5 MB 的圖變成 7 MB 的 JSON 悄悄送出去。
 */
export const MAX_COMMAND_BYTES = 512 * 1024

/* ------------------------------------------------------------------ */
/* 稽核軌跡（命令紀錄的讀取面）                                        */
/* ------------------------------------------------------------------ */

export const OPERATING_AUDIT_ENDPOINT = '/api/company/operating/audit'

/** 稽核抽屜一行放得下的長度。超過的部分對「誰在何時改了什麼」沒有幫助。 */
export const MAX_COMMAND_DETAIL = 280
export const MAX_COMMAND_LABEL = 120

/**
 * 稽核文字進資料庫之前的最後一道：控制字元與換行壓成單一空白、截長。
 *
 * 刻意**不**去標記。這句話在前端已經從畫面用的 HTML 片段還原成純文字（opDetail），
 * 到這裡時裡面的 < > 是使用者自己打的字 —— 「預算 <100 萬且 >50 萬」被當成標記拿掉，
 * 稽核上就少了半句。安全靠的是顯示端：抽屜一律 escape 之後才放進畫面。
 */
export function cleanAuditText(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  const text = value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

/** 自動保存：打字停下來 1.5 秒就會有一筆，量是其他命令的好幾倍，稽核抽屜預設收起。 */
export const AUTOSAVE_ENTITY = '日誌'
export const AUTOSAVE_LABEL = '自動保存'

export type OperatingAuditRow = {
  id: string
  /** ISO 8601（UTC）。顯示成當地時間是前端的事。 */
  at: string
  /** 席位字串（'yz' | 'lily'）；早期的列可能沒有。 */
  actor: string
  op: string
  entity: string
  label: string
  /** 2026-10-07 之前的列是空字串：那句話當時沒有送到伺服器。 */
  detail: string
  collections: string[]
  changeCount: number
  riskLevel: string
}

export type OperatingAuditResponse = {
  rows: OperatingAuditRow[]
  /** 這次查詢條件下的總筆數（不含自動保存，除非 includeAutosave）。 */
  total: number
  /** 自動保存的筆數，讓抽屜能說「另有 N 筆自動保存」而不是默默藏起來。 */
  autosaveTotal: number
  /** 還有更舊的列時，下一頁的游標（上一頁最後一列的 at）。 */
  nextBefore: string | null
}

export const AUDIT_PAGE_SIZE = 100

/* ------------------------------------------------------------------ */
/* 命令紀錄裡的列代號（新版介面第 33 輪 G-13）                          */
/* ------------------------------------------------------------------ */

/** 命令紀錄最多記幾個列代號；超過的列在衝突時寫「對方」（大批匯入不必逐列記名）。 */
export const MAX_COMMAND_ROW_REFS = 200

/** 「集合:列 id」。集合名沒有冒號，所以第一個冒號之後都是列 id（物件留言的 id 本身可能含冒號）。 */
export function commandRowRef(collection: string, id: string): string {
  return `${collection}:${id}`
}

export function parseCommandRowRef(ref: string): { collection: string; id: string } | null {
  const at = ref.indexOf(':')
  if (at <= 0 || at === ref.length - 1) return null
  return { collection: ref.slice(0, at), id: ref.slice(at + 1) }
}

/** 一筆命令碰到的列，去重、限長（只存代號，不存內容）。 */
export function commandRowRefs(changes: readonly Pick<RowChange, 'collection' | 'id'>[]): string[] {
  const out = new Set<string>()
  for (const change of changes) {
    if (typeof change.id !== 'string' || !change.id || change.id.length > 300) continue
    out.add(commandRowRef(change.collection, change.id))
    if (out.size >= MAX_COMMAND_ROW_REFS) break
  }
  return [...out]
}
