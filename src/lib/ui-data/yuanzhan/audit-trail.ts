/**
 * 稽核紀錄（新版介面第 37 輪 G-18）與垃圾桶的線上契約。伺服器與工作台共用型別；不含任何資料。
 */

export const AUDIT_TRAIL_ENDPOINT = '/api/company/operating/audit/trail'
export const TRASH_ENDPOINT = '/api/company/operating/restore'

/** 篩選：全部、金額、權限與設定、AI 動作、被拒。 */
export const AUDIT_TRAIL_KINDS = ['all', 'money', 'perm', 'ai', 'rejected'] as const
export type AuditTrailKind = (typeof AUDIT_TRAIL_KINDS)[number]

export type AuditTrailChange = {
  /** 「集合:列 id」 */
  ref: string
  collection: string
  id: string
  op: 'create' | 'update' | 'delete' | 'unknown'
  /** 私人內容：只有代號。 */
  priv?: boolean
  /** 這一列在本輪之前沒有紀錄：沒有前值。 */
  nb?: boolean
  /** 這個檢視者現在看不到這一列（讀取端關卡）：只給動作。 */
  hidden?: boolean
  /** 讀回時這一列已被後續的命令改過（或讀回失敗）：只記動作，沒有值。 */
  stale?: boolean
  /** 改了哪些欄位（前後值都是伺服器讀回、依檢視者過關卡與 finance-mask 的結果）。被拒的只有 after（想改成什麼）。 */
  fields: Array<{ k: string; before: string | null; after: string | null; masked?: 'money' }>
}

export type AuditTrailRow = {
  id: string
  at: string
  actor: string
  /** 人／AI／AI 試算（RES-048） */
  source: 'human' | 'ai' | 'ai_trial'
  status: 'applied' | 'rejected'
  /** 被拒的原因 */
  reason: string
  op: string
  entity: string
  /** 私人內容對非本人是空字串（masked＝true） */
  label: string
  detail: string
  masked: boolean
  collections: string[]
  risk: string
  changes: AuditTrailChange[]
  /** 資料流：這一筆連動的列 */
  links: string[]
  /** 可以按「還原」的列（30 天內刪除；真正能不能還原在伺服器重跑刪除守門） */
  restore: string[]
}

export type AuditTrailResponse = {
  rows: AuditTrailRow[]
  nextBefore: string | null
  /** 只給負責人整頁：筆數、被拒筆數、最後更新、登入方式 */
  meta: { total: number; rejected: number; lastAt: string | null; authMode: string } | null
}

export type TrashEntry = {
  ref: string
  entity: string
  label: string
  at: string
  actor: string
  daysLeft: number
}

export type TrashResponse = { rows: TrashEntry[] }

/** 搜尋字最長幾個字。 */
export const AUDIT_TRAIL_MAX_Q = 60
