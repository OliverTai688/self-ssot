import { referenceSeed } from './v5-seed'
import { parseUiDataMode } from './mode'
import { attachOperatingTracks, type V5Data } from './operating-tracks-seed'
import { attachFinanceShowcase } from './finance-showcase-seed'
import type { YuanzhanSeat } from '@/lib/auth/yuanzhan-actor'
import type { SettingField, SettingValue } from '@/lib/settings/operating-settings.catalog'
import type { OperatingSettingsSnapshot } from '@/lib/services/operating-settings.service'
import { DEFAULT_OPERATING_DATA_SOURCE, type OperatingDataSource } from './data-source'
import type { UiDataMode } from '@/types/yuanzhan-ui'

/**
 * 工作台的「今天」屬於哪個時區。
 *
 * 與 `Rhythm.timezone` 的預設值同一個，理由也一樣：這是一間在台灣的兩人公司，
 * 「今天」對他們而言就是台北的今天。目前沒有把它做成可設定項。
 */
const OPERATING_TIMEZONE = "Asia/Taipei"

/**
 * database 模式的「今天」。
 *
 * prototype／showcase 的 fixture 全部掛在 seed 的 2026-09-12 上 —— 那個日期是展示
 * 資料的一部分，動了展示資料就對不起來。但 database 模式根本不載入 fixture，
 * `today` 還留著那個常數的話，工作台會一直以為今天是 2026-09-12：日誌寫進去的是
 * 那一天，今日脈絡與今日議題也掛在那一天，畫面上的日期跟真實時間對不起來。
 *
 * 用 Asia/Taipei 算而不是伺服器的時區：這一頁是 Server Component，部署環境跑在
 * UTC，台北時間 00:13 在 UTC 還是前一天，直接 `toISOString().slice(0,10)` 會整段
 * 凌晨都差一天。`en-CA` 的日期格式正好就是 YYYY-MM-DD。
 */
export function operatingToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: OPERATING_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now)
}

/** 誰在看這個工作台。由登入身分決定，序列化後交給 v5 runtime。 */
export interface V5Viewer {
  email: string
  /** 工作台身分（第 26l 輪：每位成員各自一個，負責人是 'yz'）。 */
  actor: string
  /** 工作台裡的顯示名稱（個人設定可覆寫，否則用 fixtures 的 people）。 */
  name: string
  /** fixtures 裡的原始名稱：個人設定清空時要還原成這個。 */
  defaultName: string
  role: 'owner' | 'member'
  canSwitchActor: boolean
}

/** 設定的初始快照＋目錄，讓設定抽屜開啟時就是已存的值，不用先打一次 API。 */
export interface V5Settings {
  basic: Record<string, SettingValue>
  personal: Record<string, SettingValue>
  org: Record<string, SettingValue>
  orgEditable: boolean
  orgUpdatedAt: string | null
  seats: Array<{ email: string; actor: string; role: string; canSwitchActor: boolean }> | null
  degraded: boolean
  catalog: SettingField[]
}

/** Serializable, synthetic-only contract for the faithfully ported v5 workbench. */
export interface V5State {
  mode: UiDataMode
  /**
   * 資料來源（ARC-042 §8）。prototype 代表這一份 store 只活在記憶體裡，
   * 工作台必須把這件事顯示出來，而不是讓人以為輸入的東西被保存了。
   */
  dataSource: OperatingDataSource
  fixtureVersion: string
  referenceDate: string
  /** null = 預覽／展示模式，沒有登入身分，維持原型的自由切換行為。 */
  viewer: V5Viewer | null
  /** null = 預覽／展示模式，設定面板改為唯讀說明。 */
  settings: V5Settings | null
  /** 三軌（phases/milestones/objectives/rhythms/sessions/occasions）由 operating-tracks-seed 掛上。 */
  data: V5Data
  /**
   * database 模式：讀取 store 之前的版本號。工作台以它為起點，之後伺服器上更新的版本一定會被併進來；
   * 若改用載入後另外取的版本，兩次讀取之間落地的寫入（例如上一頁關掉時送出的最後一段字）會被當成已經看過。
   */
  storeVersion?: number
}

export function createV5State(
  mode: UiDataMode,
  seat?: YuanzhanSeat | null,
  settings?: (OperatingSettingsSnapshot & { catalog: SettingField[] }) | null,
  dataSource: OperatingDataSource = DEFAULT_OPERATING_DATA_SOURCE,
  /** database 模式下由 operating-store.service 讀回來的實際資料。 */
  store?: Record<string, unknown> | null,
  storeVersion?: number,
  /**
   * 第 26l 輪（Owner #90）：目前有效的席位（工作台身分＋顯示名稱）。database 模式用它重建 DB.people——
   * 每位成員一個人，指派、專案成員、出勤與配置的人名都從這裡來；沒給就沿用原型的兩個人。
   */
  people?: ReadonlyArray<{ key: string; name?: string | null; role: 'owner' | 'member' }> | null,
  /** 已停用的成員（第 26l 輪）：只用來把代號顯示成名字（DB.peopleOff），不進 DB.people、不出現在指派選單。 */
  peopleOff?: ReadonlyArray<{ key: string; name: string }> | null,
): V5State {
  parseUiDataMode(mode)
  // 三軌在清空迴圈之前掛上，empty 模式才會一併被清成空陣列（ARC-040）。
  // 金流示範資料（第 13 輪）也在清空之前接上：empty／database 模式會一併清掉。
  const data = attachFinanceShowcase(attachOperatingTracks(referenceSeed()))
  // database 模式一律先清空再覆蓋：UI_DATA_MODE 不得把 fixture 注入正式資料（ARC-042 §8）。
  // 沒清空的話，資料庫裡沒有的那些集合會保留 showcase 的假資料，看起來像真的。
  if (mode === 'empty' || dataSource === 'database') {
    for (const key of Object.keys(data)) {
      const k = key as keyof typeof data
      if (Array.isArray(data[k])) (data as unknown as Record<string, unknown>)[key] = []
    }
    data.journal = {} as typeof data.journal
    data.repos = {} as typeof data.repos
    data.capacity = { yz: [], lily: [] }
    data.timesheet = { yz: [], lily: [] }
    // cashConfig 是物件不是陣列，上面的迴圈掃不到它。漏掉的話 database 模式會留著
    // showcase 的支出假設，而兩顆燈會拿它算出一個看起來很真的「還能活幾個月」。
    data.cashConfig = {} as typeof data.cashConfig
  }

  // fixture 的 2026-09-12 只對 prototype／showcase 有意義；接了資料庫就得用真的今天。
  if (dataSource === 'database') data.today = operatingToday()

  if (dataSource === 'database' && people && people.length) {
    // 負責人沿用原型的名字與色票（個人設定可覆寫）；成員一人一個，名字用席位表的顯示名稱。
    const seed = data.people as Record<string, { n: string; s: string; role: string; cls: string }>
    const next: Record<string, { n: string; s: string; role: string; cls: string }> = { yz: seed.yz }
    for (const p of people) {
      if (p.key === 'yz' || p.role === 'owner' || next[p.key]) continue
      const n = (p.name ?? '').trim() || seed[p.key]?.n || p.key
      next[p.key] = { n, s: Array.from(n)[0]?.toUpperCase() ?? 'M', role: 'member', cls: 'av-lily' }
    }
    ;(data as unknown as Record<string, unknown>).people = next
    const off: Record<string, { n: string; s: string; role: string; cls: string }> = {}
    for (const p of peopleOff ?? []) {
      if (next[p.key] || p.key === 'yz') continue
      // 只放名字（簡稱取名字後兩字，例如今日脈絡；加「已停用」字樣會被簡稱切成「用）」）
      off[p.key] = { n: p.name, s: Array.from(p.name)[0]?.toUpperCase() ?? 'M', role: 'member', cls: 'av-lily' }
    }
    ;(data as unknown as Record<string, unknown>).peopleOff = off
  }

  if (dataSource === 'database' && store) {
    Object.assign(data as unknown as Record<string, unknown>, store)
    // capacity／timesheet 以人為 key，會被資料庫的 map 整包換掉；還沒有資料列的人就變成 undefined，
    // 週配置（vAlloc）與首頁工時會在 `[who].reduce`／`.length` 上丟錯。每個人都補一個空陣列。
    const seats = new Set(['yz', 'lily', ...Object.keys((data as { people?: object }).people ?? {})])
    for (const key of ['capacity', 'timesheet'] as const) {
      const map = ((data as unknown as Record<string, unknown>)[key] ?? {}) as Record<string, unknown>
      for (const who of seats) if (!Array.isArray(map[who])) map[who] = []
      ;(data as unknown as Record<string, unknown>)[key] = map
    }
  }

  let viewer: V5Viewer | null = null
  if (seat) {
    const preferredName = typeof settings?.personal['profile.displayName'] === 'string'
      ? (settings.personal['profile.displayName'] as string).trim()
      : ''
    // 身分在伺服器就決定好：runtime 讀到的 DB.me 已經是登入者本人。
    data.me = seat.actor as typeof data.me
    const seedPerson = (data.people as Record<string, { n: string; s: string; role: string; cls: string } | undefined>)[seat.actor]
    const defaultName = seedPerson?.n ?? seat.email
    if (preferredName && seedPerson) seedPerson.n = preferredName

    viewer = {
      email: seat.email,
      actor: seat.actor,
      name: seedPerson?.n ?? seat.email,
      defaultName,
      role: seat.role,
      canSwitchActor: seat.canSwitchActor,
    }
  }

  return {
    mode,
    dataSource,
    fixtureVersion: 'yz-v5-20260913.1',
    referenceDate: data.today,
    viewer,
    settings: settings ?? null,
    data,
    ...(dataSource === 'database' && typeof storeVersion === 'number' ? { storeVersion } : {}),
  }
}
