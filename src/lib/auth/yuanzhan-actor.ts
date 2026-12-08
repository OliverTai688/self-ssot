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

export type YuanzhanActorId = "yz" | "lily"

export type YuanzhanSeat = {
  email: string
  actor: YuanzhanActorId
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

function toSeat(entry: { email: string; actor: YuanzhanActorId; canSwitchActor: boolean }): YuanzhanSeat {
  return {
    email: entry.email,
    actor: entry.actor,
    role: entry.actor === "yz" ? "owner" : "member",
    canSwitchActor: entry.canSwitchActor,
    // 環境變數的席位沒有「看其他成員的…」（只有席位表能設）；形狀與表裡的席位一致
    peerAccess: [],
  }
}

/**
 * 解析 `YUANZHAN_SEATS`：`email:actor[:switch]`，以逗號分隔。
 * 例：`taioliver688@gmail.com:yz,lilyzuo405@gmail.com:lily,team.yzedtech@gmail.com:yz:switch`
 * 格式錯誤不丟例外——席位設定壞掉不應該讓整個工作台打不開，而是退回預設名單。
 */
export function parseYuanzhanSeatsEnv(raw: string | undefined | null): YuanzhanSeat[] {
  if (!raw) return []

  const seats: YuanzhanSeat[] = []
  for (const entry of raw.split(",")) {
    const [email, actor, flag] = entry.trim().split(":").map((part) => part.trim())
    if (!email || !email.includes("@") || !actor || !isActorId(actor)) {
      console.warn(`[yuanzhan] 略過無法解析的席位設定："${entry.trim()}"`)
      continue
    }
    seats.push(
      toSeat({
        email: email.toLowerCase(),
        actor,
        canSwitchActor: (flag ?? "").toLowerCase() === "switch",
      }),
    )
  }
  return seats
}

/** 環境變數（或預設名單）裡的席位。只給 bootstrap 與「表仍為空」的後備用。 */
export function getYuanzhanSeatsFromEnv(): YuanzhanSeat[] {
  const configured = parseYuanzhanSeatsEnv(process.env.YUANZHAN_SEATS)
  return configured.length > 0 ? configured : DEFAULT_SEATS.map(toSeat)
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
  actor: YuanzhanActorId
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
