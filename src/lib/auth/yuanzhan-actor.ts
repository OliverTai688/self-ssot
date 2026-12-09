/**
 * 營運工作台的「席位」：把登入帳號對應到 v5 工作台裡的人。
 *
 * v5 runtime 內部用 `DB.me`（'yz' | 'lily'）決定看得到什麼：
 * `isOwner()` 就是 `DB.me === 'yz'`，其餘欄位依契約 §18 保密、§20.4 資安遮蔽。
 * 過去那個右上角的「切換視角」把這件事變成一個按鈕；現在它由登入身分決定，
 * 每個帳號進來就是自己，不能在介面上換人。
 *
 * 例外只有一個：共用帳號（例如 team.yzedtech@gmail.com）保留切換，
 * 用於對外展示與檢查「員工實際看得到什麼」。
 */

import { workAsyncStorage } from "next/dist/server/app-render/work-async-storage.external"
import { cache } from "react"

import type { PeerAccessKind } from "@/lib/auth/author-identity"

/** 席位表 actor 欄的「角色」：'yz'＝負責人、'lily'＝成員。 */
export type YuanzhanActorId = "yz" | "lily"

/**
 * 工作台身分（第 26l 輪 · Owner #90；AUT-011 §2）：一個人一個代號，資料上的 who／owner／memberAccess／
 * 出勤與配置的 key 都用它。負責人（與共用帳號）是 'yz'；成員各自不同——第一位（遷移時的現任成員）沿用 'lily'，
 * 之後新增的成員是 'm' 加上席位 id 的前 10 碼。角色另看 role，不從代號猜。
 */
export type YuanzhanPersonKey = string

export const MEMBER_ROLE_ACTOR = "lily"
export const LEGACY_MEMBER_KEY = "lily"
const PERSON_KEY_PATTERN = /^[a-z][a-z0-9_-]{0,31}$/

/**
 * 成員席位沒有存代號時的代號：'m'＋席位 id 前 10 碼（穩定）。full＝'m'＋前 31 碼（32 字元，格式上限）：前 10 碼跟別人撞號時用
 * （新增席位與 migration 回填都會先查有沒有人用了）。
 */
export function derivedMemberKey(seatId: string, full = false): string {
  const hex = seatId.replace(/[^0-9a-f]/gi, "").toLowerCase()
  return "m" + hex.slice(0, full ? MEMBER_KEY_LONG_HEX : MEMBER_KEY_SHORT_HEX)
}

/** 代號長度（第 26l 輪安全修正）：短＝10 碼；撞號時的長代號＝31 碼，'m'＋31＝32 字元，剛好是工作台身分格式的上限。
 *  migration（20261209130000）的 substr 用同樣的 10／31。 */
export const MEMBER_KEY_SHORT_HEX = 10
export const MEMBER_KEY_LONG_HEX = 31

/** 存在席位表的成員代號是否可用（不能是負責人的 'yz'、要合 memberAccess 的格式）。 */
export function isValidMemberKey(value: unknown): value is string {
  return typeof value === "string" && value !== "yz" && PERSON_KEY_PATTERN.test(value)
}

/**
 * 席位表一列 → 工作台身分。負責人與共用帳號用 actor 本身；成員用存的 member_key，沒有就用 derivedMemberKey。
 */
export function seatPersonKey(row: { id: string; actor: string | null; canSwitchActor: boolean; memberKey?: string | null }): YuanzhanPersonKey | null {
  if (row.actor !== "yz" && row.actor !== "lily") return null
  // 第 26l 輪安全修正：可切換視角的共用帳號一律當負責人（'yz'）。它本來就拿完整資料；若照 actor 給 'lily'，
  // 會跟持有 'lily' 的成員撞成同一個工作台身分（成員被當成共用帳號、或共用帳號被當成那位成員）。
  if (row.actor === "yz" || row.canSwitchActor) return "yz"
  if (row.memberKey == null || row.memberKey === "") return derivedMemberKey(row.id)
  // 存了卻不合格式的代號：不靜默退回短代號（可能跟別人撞成同一個身分），當作沒有席位（拒絕）
  return isValidMemberKey(row.memberKey) ? row.memberKey : null
}

export type YuanzhanSeat = {
  email: string
  /** 工作台身分（每人一個，見 YuanzhanPersonKey）。負責人是 'yz'。 */
  actor: YuanzhanPersonKey
  /** 席位表上的顯示名稱（成員名單、畫面上的人名）。環境變數的席位沒有。 */
  name?: string | null
  /** owner 由 actor 推導（與 runtime 的 isOwner() 同一個定義），不獨立設定以免兩邊不一致。 */
  role: "owner" | "member"
  /** 共用帳號才為 true：可在介面上切換公司／員工視角。 */
  canSwitchActor: boolean
  /** 負責人替這位成員打開的「看其他成員的…」（第 26j 輪 · Owner #85）。沒給＝空＝只看自己的。 */
  peerAccess?: PeerAccessKind[]
}

const ACTOR_IDS: YuanzhanActorId[] = ["yz", "lily"]

const DEFAULT_SEATS: Array<{ email: string; actor: YuanzhanActorId; canSwitchActor: boolean }> = [
  { email: "taioliver688@gmail.com", actor: "yz", canSwitchActor: false },
  { email: "lilyzuo405@gmail.com", actor: "lily", canSwitchActor: false },
  { email: "team.yzedtech@gmail.com", actor: "yz", canSwitchActor: true },
]

function isActorId(value: string): value is YuanzhanActorId {
  return (ACTOR_IDS as string[]).includes(value)
}

function toSeat(entry: { email: string; actor: YuanzhanActorId; canSwitchActor: boolean }, key: YuanzhanPersonKey = entry.canSwitchActor ? "yz" : entry.actor): YuanzhanSeat {
  return {
    email: entry.email,
    actor: key,
    // 角色跟著工作台身分：負責人與可切換視角的共用帳號（一律 'yz'）是 owner
    role: key === "yz" ? "owner" : "member",
    canSwitchActor: entry.canSwitchActor,
    // 環境變數的席位沒有「看其他成員的…」（只有席位表能設）；形狀與表裡的席位一致
    peerAccess: [],
  }
}

/**
 * 解析 `YUANZHAN_SEATS`：`email:actor[:switch]`，以逗號分隔。
 * 第 26l 輪：好幾位成員（actor lily、非共用帳號）時，第一位是 'lily'，之後依序 'lily2'、'lily3'…（環境變數沒有席位 id）。
 * 例：`taioliver688@gmail.com:yz,lilyzuo405@gmail.com:lily,team.yzedtech@gmail.com:yz:switch`
 * 格式錯誤不丟例外——席位設定壞掉不應該讓整個工作台打不開，而是退回預設名單。
 */
export function parseYuanzhanSeatsEnv(raw: string | undefined | null): YuanzhanSeat[] {
  if (!raw) return []

  const seats: YuanzhanSeat[] = []
  let members = 0
  for (const entry of raw.split(",")) {
    const [email, actor, flag] = entry.trim().split(":").map((part) => part.trim())
    if (!email || !email.includes("@") || !actor || !isActorId(actor)) {
      console.warn(`[yuanzhan] 略過無法解析的席位設定："${entry.trim()}"`)
      continue
    }
    const canSwitchActor = (flag ?? "").toLowerCase() === "switch"
    const key = canSwitchActor ? "yz" : actor === "lily" ? (++members === 1 ? LEGACY_MEMBER_KEY : `${LEGACY_MEMBER_KEY}${members}`) : actor
    seats.push(toSeat({ email: email.toLowerCase(), actor, canSwitchActor }, key))
  }
  return seats
}

/** 環境變數（或預設名單）裡的席位。只給 bootstrap 與「表仍為空」的後備用。 */
export function getYuanzhanSeatsFromEnv(): YuanzhanSeat[] {
  const configured = parseYuanzhanSeatsEnv(process.env.YUANZHAN_SEATS)
  return configured.length > 0 ? configured : DEFAULT_SEATS.map((entry) => toSeat(entry))
}

/* ── 席位快取（第 32 輪，Owner #30、#46；安全驗證第一次修正）──────────────────────
   席位改由資料表 operating_seats 管。呼叫端（20 多處）維持同步簽名不變：
   非同步入口（resolveCurrentUser、cron／webhook）先 await loadYuanzhanSeatSnapshot()
   （yuanzhan-seat.service.ts）把表讀進來，同步函式再讀。

   兩層：
   1. 每請求：掛在 Next 每請求的 work store 上（route handler、Server Component 都有；請求之間不共用），
      沒有就用 React cache 的請求範圍。有就只讀這份 —— 別的請求較晚寫回的舊名單碰不到這個請求。
   2. 行程後備：沒有請求範圍時（cron 的 after()、腳本）才用。每次讀表在開始時領一個遞增序號，
      序號較小（較早開始）的讀取不能蓋掉較新的；有效 60 秒，過期就當作沒有席位。
   放在 globalThis：Next 會把同一個模組打包進不同的 route bundle，模組層變數不共用。 */

export type YuanzhanSeatSnapshot = {
  seats: YuanzhanSeat[]
  /** table＝讀自 operating_seats；env＝表還沒建立、或表為空且這個環境不寫入，暫用環境變數。 */
  source: "table" | "env"
  loadedAt: number
  ticket: number
}

/** 行程後備快取最長能用多久。超過就當作沒有快取（收緊），不拿舊名單放人進來。 */
export const SEAT_SNAPSHOT_MAX_AGE_MS = 60 * 1000

const SNAPSHOT_KEY = Symbol.for("personal-os.yuanzhan-seat-snapshot")
const TICKET_KEY = Symbol.for("personal-os.yuanzhan-seat-ticket")

type SnapshotHolder = { [SNAPSHOT_KEY]?: YuanzhanSeatSnapshot; [TICKET_KEY]?: number }
const holder = globalThis as SnapshotHolder

type RequestSeatBox = { seats: YuanzhanSeat[] | null; ticket: number }
const requestSeatBox = cache((): RequestSeatBox => ({ seats: null, ticket: -1 }))
const requestScopeProbe = cache((): object => ({}))

const BOXES_KEY = Symbol.for("personal-os.yuanzhan-seat-request-boxes")
type BoxHolder = { [BOXES_KEY]?: WeakMap<object, RequestSeatBox> }

/** 有 React 請求範圍時 cache() 會回同一個物件；沒有（route handler、腳本）時每次都是新的。 */
function inReactRequestScope(): boolean {
  try {
    return requestScopeProbe() === requestScopeProbe()
  } catch {
    return false
  }
}

/**
 * 這個請求自己的那一格。route handler 沒有 React cache 範圍，改掛在 Next 的每請求 work store 上
 * （每個請求一個物件；WeakMap，請求結束就回收）。都沒有（腳本、背景工作）就回 null，用行程後備。
 */
function currentRequestBox(): RequestSeatBox | null {
  try {
    const store = workAsyncStorage.getStore()
    if (store) {
      const holder = globalThis as BoxHolder
      const boxes = (holder[BOXES_KEY] ??= new WeakMap())
      let box = boxes.get(store)
      if (!box) {
        box = { seats: null, ticket: -1 }
        boxes.set(store, box)
      }
      return box
    }
  } catch {
    /* 不在 Next 伺服器裡 */
  }
  return inReactRequestScope() ? requestSeatBox() : null
}

/** 讀表開始時領號：較早開始的讀取序號較小。 */
export function beginYuanzhanSeatLoad(): number {
  const next = (holder[TICKET_KEY] ?? 0) + 1
  holder[TICKET_KEY] = next
  return next
}

export function setYuanzhanSeatSnapshot(
  seats: YuanzhanSeat[],
  source: YuanzhanSeatSnapshot["source"],
  ticket: number = beginYuanzhanSeatLoad(),
): void {
  const box = currentRequestBox()
  if (box && ticket >= box.ticket) {
    box.seats = seats
    box.ticket = ticket
  }
  const current = holder[SNAPSHOT_KEY]
  if (!current || ticket >= current.ticket) holder[SNAPSHOT_KEY] = { seats, source, loadedAt: Date.now(), ticket }
}

/**
 * 讀表失敗：這個請求當作沒有席位（收緊）；行程後備若沒有更新的讀取，也一併作廢
 * （沒有請求範圍的背景工作不該拿失敗前的名單繼續放人）。不動其他請求自己的那一格。
 */
export function failYuanzhanSeatLoad(ticket: number): void {
  const box = currentRequestBox()
  if (box && ticket >= box.ticket) {
    box.seats = []
    box.ticket = ticket
  }
  const current = holder[SNAPSHOT_KEY]
  if (current && ticket >= current.ticket) delete holder[SNAPSHOT_KEY]
}

export function readYuanzhanSeatSnapshot(): YuanzhanSeatSnapshot | null {
  return holder[SNAPSHOT_KEY] ?? null
}

/** 測試用：清掉行程後備，模擬「沒經過非同步入口」。 */
export function clearYuanzhanSeatSnapshot(): void {
  delete holder[SNAPSHOT_KEY]
}

/** 在 Next 伺服器裡（處理請求）才失效即收緊；CLI 腳本與檢查沒有請求，沿用環境變數。 */
function insideNextServer(): boolean {
  return typeof process !== "undefined" && Boolean(process.env.NEXT_RUNTIME)
}

export function getYuanzhanSeats(): YuanzhanSeat[] {
  const box = currentRequestBox()
  if (box?.seats) return box.seats
  const snapshot = readYuanzhanSeatSnapshot()
  if (snapshot && Date.now() - snapshot.loadedAt <= SEAT_SNAPSHOT_MAX_AGE_MS) return snapshot.seats
  // 伺服器裡拿不到（或拿到過期的）快取：當作沒有席位，而不是退回環境變數 ——
  // 環境變數可能還列著已經被停用的人。
  if (insideNextServer()) return []
  return getYuanzhanSeatsFromEnv()
}

/**
 * 工作台身分 → 顯示名稱（與工作台 DB.people 同一份來源，第 26l 輪）。負責人沿用原型的名字；
 * 成員用席位表的顯示名稱，沒有就用代號（舊的 'lily' 是「Lily」）。共用帳號不代表任何人，不列。
 */
export function seatDisplayNames(): Map<string, string> {
  const names = new Map<string, string>([["yz", "戴宇星"], [LEGACY_MEMBER_KEY, "Lily"]])
  for (const seat of getYuanzhanSeats()) {
    if (seat.canSwitchActor || seat.role === "owner") continue
    if (seat.name?.trim()) names.set(seat.actor, seat.name.trim())
    else if (!names.has(seat.actor)) names.set(seat.actor, seat.actor)
  }
  return names
}

/** 沒有席位就是 null：可以登入 Personal OS，但進不了公司營運工作台。 */
export function resolveYuanzhanSeat(email: string | null | undefined): YuanzhanSeat | null {
  if (!email) return null
  const normalized = email.trim().toLowerCase()
  return getYuanzhanSeats().find((seat) => seat.email === normalized) ?? null
}

/** 成員與席位頁看到的一列（只給負責人席位）。不含 Profile id、不含任何工作資料。 */
export type YuanzhanSeatView = {
  id: string | null
  email: string
  displayName: string | null
  /** 席位表的角色欄（'yz'｜'lily'）。 */
  actor: YuanzhanActorId
  /** 工作台身分（第 26l 輪）：成員各自不同。 */
  key: YuanzhanPersonKey
  role: "owner" | "member"
  canSwitchActor: boolean
  status: "ACTIVE" | "DISABLED"
  /** 負責人席位：畫面上不能停用、降級、改 email。 */
  locked: boolean
  lastSeenAt: string | null
  /** 「看其他成員的…」（第 26j 輪）。只有成員席位會有值。 */
  peerAccess: PeerAccessKind[]
}

export function isActorIdValue(value: unknown): value is YuanzhanActorId {
  return typeof value === "string" && isActorId(value)
}

/** 負責人席位＝負責人身分、而且不是共用帳號。全公司只有這一種席位不能從畫面動。 */
export function isOwnerSeatEntry(entry: { actor: string | null; canSwitchActor: boolean }): boolean {
  return entry.actor === "yz" && !entry.canSwitchActor
}
