import "server-only"

import { randomUUID } from "node:crypto"

import type { Prisma, UserRole } from "@prisma/client"

import {
  type YuanzhanSeat,
  type YuanzhanSeatView,
  beginYuanzhanSeatLoad,
  failYuanzhanSeatLoad,
  getYuanzhanSeatsFromEnv,
  isActorIdValue,
  isOwnerSeatEntry,
  LEGACY_MEMBER_KEY,
  derivedMemberKey,
  seatPersonKey,
  setYuanzhanSeatSnapshot,
} from "@/lib/auth/yuanzhan-actor"
import { type PeerAccessKind, normalizePeerAccess } from "@/lib/auth/author-identity"
import { type TeamProfileEntry, getConfiguredTeamProfiles } from "@/lib/auth/team-profiles"
import { buildSeatBootstrapRows } from "@/lib/auth/yuanzhan-seat-policy"
import { db } from "@/lib/db"

/**
 * 營運工作台席位（PLN-077 第 32 輪 · Owner #30、#46；安全驗證第一次修正）。
 *
 * 席位與登入白名單原本是兩個環境變數（YUANZHAN_SEATS、PERSONAL_OS_TEAM_PROFILES），
 * 現在由 operating_seats 這張表管：
 *   - 表為空時，只有「可以寫入的環境」才把兩個環境變數一次性寫進來（skipDuplicates，可重入）：
 *       正式部署（VERCEL_ENV=production），或明確標成本機拋棄式資料庫
 *       （PERSONAL_OS_SEATS_LOCAL_BOOTSTRAP=1 而且 DATABASE_URL 是 127.0.0.1／localhost／::1）。
 *     其他環境（本機連遠端庫、Preview）表為空時只讀環境變數、不寫 —— 免得用錯的環境變數把正式表寫死。
 *     PERSONAL_OS_TEAM_PROFILES 沒設也不寫（寫出來的列全部不能登入）。
 *   - 表裡沒有任何有效的負責人席位時，把環境變數裡的負責人當負責人（工作台、成員與席位頁、登入白名單都放行），
 *     讓負責人能進來修正。
 *   - 第一版只能新增「成員」（actor lily）；負責人席位畫面上不能停用、降級、改 email。
 *   - 第 26l 輪（Owner #90）：每位成員有自己的工作台身分（member_key），可以同時有好幾位有效成員。
 *     第一位拿 'lily'（舊的 lily 資料是他的），之後的人拿 derivedMemberKey；停用再恢復沿用原本的代號。
 *   - 移除＝停用，資料保留；停用的人下一次請求就解析不到席位，resolveCurrentUser 也不再認得他（seat_disabled）。
 *   - 每一筆變更（含 bootstrap）寫 operating_org_events（只能新增，資料庫擋改、刪、TRUNCATE）；組織設定的變更也寫在同一張。
 * 授權在這一層：呼叫端無法指定「我是負責人」，一律用登入者的 email 重新從表裡查。
 */

const ORG_KEY = "yzedtech"
const MEMBER_ACTOR = "lily"
const LAST_SEEN_THROTTLE_MS = 10 * 60 * 1000
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"])

/** dbmode.sh、探針、roundtrip 設這個旗標，表示資料庫是本機拋棄式、可以從環境變數 bootstrap。 */
export const SEAT_LOCAL_BOOTSTRAP_FLAG = "PERSONAL_OS_SEATS_LOCAL_BOOTSTRAP"

type SeatRow = {
  id: string
  email: string
  displayName: string | null
  actor: string | null
  canSwitchActor: boolean
  profileRole: UserRole
  loginAllowed: boolean
  status: string
  position: number
  lastSeenAt: Date | null
  peerAccess: string[]
  memberKey: string | null
}

const SEAT_SELECT = {
  id: true,
  email: true,
  displayName: true,
  actor: true,
  canSwitchActor: true,
  profileRole: true,
  loginAllowed: true,
  status: true,
  position: true,
  lastSeenAt: true,
  peerAccess: true,
  memberKey: true,
} as const

export class SeatManagementError extends Error {
  constructor(
    readonly code:
      | "not_owner"
      | "invalid_input"
      | "not_found"
      | "owner_seat_locked"
      | "member_only"
      | "duplicate_email"
      | "member_seat_taken"
      | "confirm_shared_required"
      | "table_not_ready"
      | "unavailable",
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = "SeatManagementError"
  }
}

/* ------------------------------------------------------------------ */
/* 讀表與 bootstrap                                                     */
/* ------------------------------------------------------------------ */

/**
 * 只有 Prisma P2021（表不存在＝migration 還沒套用）才當缺表、沿用環境變數。
 * 其他錯誤（含 P2022 欄位不存在這種 schema 漂移、連線失敗）一律當讀取失敗，收緊。
 */
function isMissingTableError(error: unknown): boolean {
  return (error as { code?: string })?.code === "P2021"
}

function isLoopbackDatabase(): boolean {
  try {
    const url = process.env.DATABASE_URL
    return Boolean(url) && LOOPBACK_HOSTS.has(new URL(url as string).hostname)
  } catch {
    return false
  }
}

/** 只有正式部署、或明確標成本機拋棄式資料庫，才准從環境變數寫進空表。 */
export function seatBootstrapAllowed(): boolean {
  if (process.env.VERCEL_ENV === "production") return true
  return process.env[SEAT_LOCAL_BOOTSTRAP_FLAG] === "1" && isLoopbackDatabase()
}

async function readSeatRows(): Promise<SeatRow[]> {
  return db.operatingSeat.findMany({
    where: { orgKey: ORG_KEY },
    select: SEAT_SELECT,
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
  })
}

/** 讀到的席位狀態。fromTable=false：表為空（或還沒建立）且這個環境不寫，席位與白名單沿用環境變數。 */
type SeatState = { rows: SeatRow[]; fromTable: boolean }

async function loadSeatState(): Promise<SeatState> {
  let rows: SeatRow[]
  try {
    rows = await readSeatRows()
  } catch (error) {
    if (isMissingTableError(error)) return { rows: [], fromTable: false }
    throw error
  }
  if (rows.length > 0) return { rows, fromTable: true }
  if (!seatBootstrapAllowed()) return { rows, fromTable: false }

  const teamProfiles = getConfiguredTeamProfiles()
  if (teamProfiles.length === 0) {
    console.warn("[seats] PERSONAL_OS_TEAM_PROFILES 沒設：不從環境變數寫入席位表，先沿用環境變數")
    return { rows, fromTable: false }
  }
  const bootstrap = buildSeatBootstrapRows(getYuanzhanSeatsFromEnv(), teamProfiles)
  if (bootstrap.length === 0) return { rows, fromTable: false }

  const created = await db.operatingSeat.createMany({
    data: bootstrap.map((row) => ({ ...row, orgKey: ORG_KEY, source: "env_bootstrap" })),
    skipDuplicates: true,
  })
  if (created.count > 0) {
    await db.operatingOrgEvent
      .create({
        data: auditData({
          action: "org.seat.bootstrapped",
          actorType: "system",
          actorRef: null,
          actorDisplay: null,
          targetRef: null,
          targetDisplay: null,
          before: null,
          after: { count: created.count, rows: bootstrap.map((row) => ({ email: row.email, actor: row.actor, canSwitchActor: row.canSwitchActor, loginAllowed: row.loginAllowed })) },
        }),
      })
      .catch((error) => console.warn("[seats] bootstrap 稽核事件沒有寫進去：", error))
  }
  return { rows: await readSeatRows(), fromTable: true }
}

function activeSeat(row: SeatRow): YuanzhanSeat | null {
  const key = seatPersonKey(row)
  if (row.status !== "ACTIVE" || !isActorIdValue(row.actor) || !key) return null
  return {
    email: row.email.toLowerCase(),
    actor: key,
    name: row.displayName,
    // 角色跟著工作台身分（第 26l 輪：可切換視角的共用帳號一律 'yz'＝owner）
    role: key === "yz" ? "owner" : "member",
    canSwitchActor: row.canSwitchActor,
    peerAccess: memberPeerAccess(row),
  }
}

/** 只有成員席位（非負責人、非共用帳號）有「看其他成員的…」；其他席位一律空（第 26j 輪）。 */
function memberPeerAccess(row: { actor: string | null; canSwitchActor: boolean; peerAccess: string[] }): PeerAccessKind[] {
  if (row.actor === "yz" || row.canSwitchActor) return []
  return normalizePeerAccess(row.peerAccess)
}

/** 表裡沒有有效負責人席位時，環境變數裡的負責人（非共用帳號）暫代。 */
function fallbackOwners(state: SeatState): YuanzhanSeat[] {
  if (!state.fromTable) return []
  if (state.rows.some((row) => row.status === "ACTIVE" && isOwnerSeatEntry(row))) return []
  const activeEmails = new Set(state.rows.filter((row) => activeSeat(row)).map((row) => row.email))
  const owners = getYuanzhanSeatsFromEnv().filter((seat) => isOwnerSeatEntry(seat) && !activeEmails.has(seat.email))
  if (owners.length) console.warn("[seats] 席位表沒有有效的負責人席位：暫用環境變數裡的負責人", owners.map((seat) => seat.email))
  return owners
}

function effectiveSeats(state: SeatState): YuanzhanSeat[] {
  if (!state.fromTable) return getYuanzhanSeatsFromEnv()
  return [
    ...state.rows.map(activeSeat).filter((seat): seat is YuanzhanSeat => Boolean(seat)),
    ...fallbackOwners(state),
  ]
}

/* ------------------------------------------------------------------ */
/* 每請求：讀表 → 快取                                                  */
/* ------------------------------------------------------------------ */

/**
 * 非同步入口呼叫：把席位表讀進這個請求的快取，之後同一個請求裡的同步 getYuanzhanSeats() 都讀這份。
 * 讀取失敗 → 這個請求當作沒有席位（收緊）。
 */
export async function loadYuanzhanSeatSnapshot(): Promise<SeatState | null> {
  const ticket = beginYuanzhanSeatLoad()
  try {
    const state = await loadSeatState()
    rememberTableOwners(state)
    setYuanzhanSeatSnapshot(effectiveSeats(state), state.fromTable ? "table" : "env", ticket)
    return state
  } catch (error) {
    console.warn("[seats] 席位表讀取失敗，這個請求當作沒有席位：", error)
    failYuanzhanSeatLoad(ticket)
    return null
  }
}

/**
 * 第 46 輪：這個行程最後一次讀到的「表裡的負責人席位」（非共用帳號）。席位表讀取失敗時，
 * 連同環境變數裡的負責人一起當作「仍可登入的負責人」。負責人席位畫面上不能停用、降級、改 email，
 * 所以記住舊值不會放寬給別人。
 */
let lastKnownTableOwners = new Set<string>()

function rememberTableOwners(state: SeatState): void {
  if (!state.fromTable) return
  lastKnownTableOwners = new Set(state.rows.filter((row) => row.status === "ACTIVE" && isOwnerSeatEntry(row)).map((row) => row.email.trim().toLowerCase()))
}

/** 席位表讀不到時，誰還算負責人：環境變數的負責人（非共用帳號），或這個行程上次讀到的表裡負責人。 */
export function isOwnerDuringSeatOutage(email: string): boolean {
  const normalized = email.trim().toLowerCase()
  if (!normalized) return false
  if (lastKnownTableOwners.has(normalized)) return true
  return getYuanzhanSeatsFromEnv().some((seat) => isOwnerSeatEntry(seat) && seat.email === normalized)
}

/**
 * resolveCurrentUser 用：讀表、記下最近登入（同一人 10 分鐘內只寫一次），
 * 並回報這個登入者的席位是不是被停用（停用的人整個 Personal OS 都不再認得他）。
 * 第 46 輪：讀表失敗（不是缺表，例如欄位漂移、連線或權限錯誤）時只讓負責人保持登入，其他人回
 * checkFailed —— 否則停用的人在讀表失敗期間又能用 /work（/work 只比 ownerId，席位擋不到）。
 */
export async function refreshYuanzhanSeatsForRequest(user: { email: string } | null): Promise<{ disabled: boolean; checkFailed: boolean }> {
  const state = await loadYuanzhanSeatSnapshot()
  if (!user) return { disabled: false, checkFailed: false }
  if (!state) return { disabled: false, checkFailed: !isOwnerDuringSeatOutage(user.email) }
  if (!state.fromTable) return { disabled: false, checkFailed: false }
  const email = user.email.trim().toLowerCase()
  const row = state.rows.find((candidate) => candidate.email === email)
  if (!row) return { disabled: false, checkFailed: false }
  if (row.status === "DISABLED") {
    const owner = fallbackOwners(state).some((seat) => seat.email === email)
    return { disabled: !owner, checkFailed: false }
  }
  if (!activeSeat(row)) return { disabled: false, checkFailed: false }
  const cutoff = new Date(Date.now() - LAST_SEEN_THROTTLE_MS)
  if (row.lastSeenAt && row.lastSeenAt > cutoff) return { disabled: false, checkFailed: false }
  await db.operatingSeat
    .updateMany({
      // 條件寫在 where 裡：同時進來的兩個請求只有一個會真的寫。
      where: { id: row.id, OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: cutoff } }] },
      data: { lastSeenAt: new Date() },
    })
    .catch((error) => console.warn("[seats] 最近登入沒有記下：", error))
  return { disabled: false, checkFailed: false }
}

/* ------------------------------------------------------------------ */
/* 登入白名單                                                           */
/* ------------------------------------------------------------------ */

export type LoginAllowlistLookup =
  | { ok: true; entry: TeamProfileEntry }
  | { ok: false; reason: "not_allowed" | "allowlist_not_configured" | "profile_lookup_failed" }

/** Google／信箱登入的白名單改讀席位表；停用的人不在名單上。 */
export async function findLoginAllowlistEntry(email: string | null | undefined): Promise<LoginAllowlistLookup> {
  const normalized = (email ?? "").trim().toLowerCase()
  let state: SeatState
  try {
    state = await loadSeatState()
  } catch (error) {
    console.warn("[seats] 登入白名單讀取失敗：", error)
    return { ok: false, reason: "profile_lookup_failed" }
  }

  const teamProfiles = getConfiguredTeamProfiles()
  if (!state.fromTable) {
    if (teamProfiles.length === 0) return { ok: false, reason: "allowlist_not_configured" }
    const entry = teamProfiles.find((candidate) => candidate.email === normalized)
    return entry ? { ok: true, entry } : { ok: false, reason: "not_allowed" }
  }

  const owners = fallbackOwners(state)
  const allowed = state.rows.filter((row) => row.loginAllowed && row.status === "ACTIVE")
  if (allowed.length === 0 && owners.length === 0) return { ok: false, reason: "allowlist_not_configured" }
  const row = allowed.find((candidate) => candidate.email === normalized)
  if (row) return { ok: true, entry: { email: row.email, role: row.profileRole, fullName: row.displayName } }
  const owner = owners.find((seat) => seat.email === normalized)
  if (owner) {
    const profile = teamProfiles.find((candidate) => candidate.email === normalized)
    return { ok: true, entry: { email: owner.email, role: "OWNER", fullName: profile?.fullName ?? null } }
  }
  return { ok: false, reason: "not_allowed" }
}

/* ------------------------------------------------------------------ */
/* 成員與席位頁（負責人席位限定）                                        */
/* ------------------------------------------------------------------ */

function toView(row: SeatRow): YuanzhanSeatView | null {
  // 代號不合格式的席位仍列出來（負責人才看得到、才能停用），但工作台身分是空的，登入也進不了工作台（activeSeat 回 null）
  const key = seatPersonKey(row) ?? ""
  if (!isActorIdValue(row.actor)) return null
  return {
    id: row.id,
    email: row.email,
    displayName: row.displayName,
    actor: row.actor,
    key,
    role: row.actor === "yz" ? "owner" : "member",
    canSwitchActor: row.canSwitchActor,
    status: row.status === "DISABLED" ? "DISABLED" : "ACTIVE",
    locked: isOwnerSeatEntry(row),
    lastSeenAt: row.lastSeenAt ? row.lastSeenAt.toISOString() : null,
    peerAccess: memberPeerAccess(row),
  }
}

function seatOnlyView(seat: YuanzhanSeat): YuanzhanSeatView {
  return {
    id: null,
    email: seat.email,
    displayName: seat.name ?? null,
    actor: seat.role === "owner" ? "yz" : "lily",
    key: seat.actor,
    role: seat.role,
    canSwitchActor: seat.canSwitchActor,
    status: "ACTIVE",
    locked: isOwnerSeatEntry(seat),
    lastSeenAt: null,
    peerAccess: [],
  }
}

export async function listSeatViews(): Promise<YuanzhanSeatView[]> {
  const state = await loadSeatState()
  if (!state.fromTable) return getYuanzhanSeatsFromEnv().map(seatOnlyView)
  return [
    ...state.rows.map(toView).filter((view): view is YuanzhanSeatView => Boolean(view)),
    ...fallbackOwners(state).map(seatOnlyView),
  ]
}

/**
 * 已停用成員的工作台身分與名字（第 26l 輪）：他們以前寫的今日脈絡、任務、報帳在畫面上要顯示名字而不是代號，
 * 但不能出現在指派選單（DB.people 只放有效席位）。讀表失敗或表還沒建立＝空（失效即收緊：顯示代號）。
 * 只有代號與顯示名稱，沒有 email。
 */
export async function listInactiveMemberPeople(): Promise<Array<{ key: string; name: string }>> {
  try {
    const rows = await readSeatRows()
    return rows
      .filter((row) => row.status !== "ACTIVE" && row.actor === MEMBER_ACTOR && !row.canSwitchActor)
      .map((row) => ({ key: seatPersonKey(row), name: (row.displayName ?? "").trim() }))
      .filter((p): p is { key: string; name: string } => !!p.key && !!p.name)
  } catch {
    return []
  }
}

/** 「誰改過」的一列：組織設定或席位的變更。只給負責人席位讀。 */
export type OrgChange = {
  at: string
  action: string
  targetType: string
  /** 設定 key 或席位 id */
  ref: string | null
  /** 設定名稱或席位 email */
  label: string | null
  by: string | null
  before: unknown
  after: unknown
}

export async function listOrgChanges(limit = 20): Promise<OrgChange[]> {
  const events = await db.operatingOrgEvent.findMany({
    where: { orgKey: ORG_KEY },
    orderBy: { occurredAt: "desc" },
    take: limit,
    select: { occurredAt: true, action: true, targetType: true, targetRef: true, targetLabel: true, actorEmail: true, before: true, after: true },
  })
  return events.map((event) => ({
    at: event.occurredAt.toISOString(),
    action: event.action,
    targetType: event.targetType,
    ref: event.targetRef,
    label: event.targetLabel,
    by: event.actorEmail,
    before: event.before ?? null,
    // bootstrap 那筆的 after 是整份名單（有同事 email），畫面只需要筆數。
    after: event.action === "org.seat.bootstrapped" ? { count: (event.after as { count?: number } | null)?.count ?? null } : event.after ?? null,
  }))
}

/** 組織設定寫入時的變更紀錄（operating-settings.service 在同一個交易裡呼叫）。 */
export function orgSettingEventData(input: {
  actor: { id: string; email: string }
  key: string
  label: string
  before: Prisma.InputJsonValue | null
  after: Prisma.InputJsonValue | null
}): Prisma.OperatingOrgEventCreateInput {
  return {
    orgKey: ORG_KEY,
    occurredAt: new Date(),
    action: "org.setting.changed",
    actorType: "profile",
    actorProfileId: input.actor.id,
    actorEmail: input.actor.email,
    targetType: "setting",
    targetRef: input.key,
    targetLabel: input.label,
    before: input.before === null ? undefined : { value: input.before },
    after: input.after === null ? undefined : { value: input.after },
    requestRef: randomUUID(),
  }
}

/** 只有「負責人席位」能管理席位：共用帳號不行，成員更不行。每次都從表重新查，不信快取。 */
export async function canManageSeats(user: { email: string }): Promise<boolean> {
  const state = await loadSeatState()
  const email = user.email.trim().toLowerCase()
  return effectiveSeats(state).some((seat) => seat.email === email && isOwnerSeatEntry(seat))
}

/** 表還沒從環境變數建立（這個環境不寫）時不能從畫面改：改了表就不再是空的，環境變數裡其他人會被擋在外面。 */
async function assertTableReady(): Promise<void> {
  const state = await loadSeatState()
  if (!state.fromTable) {
    throw new SeatManagementError("table_not_ready", 409, "席位表還沒建立：正式站第一次使用時會自動從環境變數匯入，之後才能在這裡改。")
  }
}

async function assertSeatManager(user: { email: string }): Promise<void> {
  if (!(await canManageSeats(user))) {
    throw new SeatManagementError("not_owner", 403, "成員與席位只有負責人可以修改。")
  }
}

const EMAIL_PATTERN = /^[^\s@,:]+@[^\s@,:]+\.[^\s@,:]+$/

function auditData(input: {
  action: string
  actorType: "profile" | "system"
  actorRef: string | null
  actorDisplay: string | null
  targetRef: string | null
  targetDisplay: string | null
  before: Prisma.InputJsonValue | null
  after: Prisma.InputJsonValue | null
}): Prisma.OperatingOrgEventCreateInput {
  return {
    orgKey: ORG_KEY,
    occurredAt: new Date(),
    action: input.action,
    actorType: input.actorType,
    actorProfileId: input.actorRef,
    actorEmail: input.actorDisplay,
    targetType: "seat",
    targetRef: input.targetRef,
    targetLabel: input.targetDisplay,
    before: input.before ?? undefined,
    after: input.after ?? undefined,
    requestRef: randomUUID(),
  }
}

type Actor = { id: string; email: string }

/** 第一版只新增「成員」：工作台身分固定是成員席位，負責人與共用帳號都不能從這裡生出來。 */
export async function addMemberSeat(
  user: Actor,
  input: { email?: unknown; displayName?: unknown; role?: unknown; actor?: unknown; canSwitchActor?: unknown },
): Promise<YuanzhanSeatView> {
  await assertSeatManager(user)
  await assertTableReady()

  if ((input.role !== undefined && input.role !== "member") || (input.actor !== undefined && input.actor !== MEMBER_ACTOR) || input.canSwitchActor === true) {
    throw new SeatManagementError("member_only", 400, "第一版只能新增「成員」，負責人維持一位。")
  }
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : ""
  const displayName = typeof input.displayName === "string" ? input.displayName.trim() : ""
  if (!EMAIL_PATTERN.test(email) || email.length > 254) {
    throw new SeatManagementError("invalid_input", 400, "請填對方用來登入的 Google email。")
  }
  if (!displayName || displayName.length > 40) {
    throw new SeatManagementError("invalid_input", 400, "顯示名稱必填，最多 40 字。")
  }

  try {
    const view = await db.$transaction(
      async (tx) => {
        const rows = await tx.operatingSeat.findMany({ where: { orgKey: ORG_KEY }, select: SEAT_SELECT })
        const existing = rows.find((row) => row.email === email)
        if (existing) {
          throw new SeatManagementError(
            "duplicate_email",
            409,
            existing.status === "DISABLED" && existing.actor ? "這個 email 的席位已停用，按「恢復」就好。" : "這個 email 已經在名單上。",
          )
        }
        // 第 26l 輪（Owner #90）：可以同時有好幾位有效成員，每位成員一個工作台身分。
        // 還沒有人持有 'lily'（舊的共用資料）時第一位拿它；否則用自己的代號，看不到別人的東西（#85）。
        const id = randomUUID()
        const taken = new Set(rows.flatMap((row) => [seatPersonKey(row), row.memberKey]).filter((key): key is string => !!key))
        // 'm'＋id 前 10 碼萬一跟別人撞號，改用 'm'＋前 31 碼（32 字元，格式上限）；連那個都撞（實務上不會）就拒絕這次新增
        const memberKey = !taken.has(LEGACY_MEMBER_KEY) ? LEGACY_MEMBER_KEY : !taken.has(derivedMemberKey(id)) ? derivedMemberKey(id) : derivedMemberKey(id, true)
        if (taken.has(memberKey)) throw new SeatManagementError("unavailable", 409, "成員代號撞號，請再試一次。")
        const created = await tx.operatingSeat.create({
          data: {
            id,
            orgKey: ORG_KEY,
            email,
            displayName,
            actor: MEMBER_ACTOR,
            memberKey,
            canSwitchActor: false,
            profileRole: "PARTNER",
            loginAllowed: true,
            status: "ACTIVE",
            source: "ui",
            position: rows.reduce((max, row) => Math.max(max, row.position), -1) + 1,
            createdById: user.id,
            updatedById: user.id,
          },
          select: SEAT_SELECT,
        })
        await tx.operatingOrgEvent.create({
          data: auditData({
            action: "org.seat.added",
            actorType: "profile",
            actorRef: user.id,
            actorDisplay: user.email,
            targetRef: created.id,
            targetDisplay: email,
            before: null,
            after: { email, displayName, actor: MEMBER_ACTOR, memberKey, status: "ACTIVE" },
          }),
        })
        return toView(created) as YuanzhanSeatView
      },
      { isolationLevel: "Serializable" },
    )
    // 改完立刻重讀：同一個行程裡接下來的請求不會再拿到改之前的名單。
    await loadYuanzhanSeatSnapshot()
    return view
  } catch (error) {
    throw normalizeWriteError(error)
  }
}

/** 停用／恢復。負責人席位不能動；共用帳號要帶 confirmShared（畫面上的第二次確認）。 */
export async function setSeatStatus(
  user: Actor,
  input: { seatId?: unknown; status?: unknown; confirmShared?: unknown },
): Promise<YuanzhanSeatView> {
  await assertSeatManager(user)
  await assertTableReady()

  const seatId = typeof input.seatId === "string" ? input.seatId : ""
  const status = input.status === "DISABLED" || input.status === "ACTIVE" ? input.status : null
  if (!/^[0-9a-f-]{36}$/i.test(seatId) || !status) {
    throw new SeatManagementError("invalid_input", 400, "請指定席位與狀態（ACTIVE／DISABLED）。")
  }

  try {
    const view = await db.$transaction(
      async (tx) => {
        const rows = await tx.operatingSeat.findMany({ where: { orgKey: ORG_KEY }, select: SEAT_SELECT })
        const target = rows.find((row) => row.id === seatId)
        if (!target || !isActorIdValue(target.actor)) {
          throw new SeatManagementError("not_found", 404, "找不到這個席位。")
        }
        if (isOwnerSeatEntry(target)) {
          throw new SeatManagementError("owner_seat_locked", 403, "負責人席位不能停用、降級或改 email。")
        }
        if (target.canSwitchActor && input.confirmShared !== true) {
          throw new SeatManagementError("confirm_shared_required", 409, "這是共用帳號（可以切換視角），請再確認一次。")
        }
        if (target.status === status) return toView(target) as YuanzhanSeatView
        // 第 26l 輪（Owner #90）：不再限制「同時只能一位有效成員」。恢復時沿用他原本的工作台身分；
        // 舊列沒存代號的，把現在算出的代號存下來（之後不會因為名單變動而換人）。
        const otherKeys = new Set(rows.filter((row) => row.id !== target.id).flatMap((row) => [seatPersonKey(row), row.memberKey]).filter((key): key is string => !!key))
        const derivedKey = seatPersonKey(target)
        const keepKey = target.actor === MEMBER_ACTOR && !target.canSwitchActor && !target.memberKey
          ? (derivedKey && otherKeys.has(derivedKey) ? derivedMemberKey(target.id, true) : derivedKey)
          : null
        if (keepKey && otherKeys.has(keepKey)) throw new SeatManagementError("unavailable", 409, "成員代號撞號，請再試一次。")
        const updated = await tx.operatingSeat.update({
          where: { id: target.id },
          data: { status, disabledAt: status === "DISABLED" ? new Date() : null, updatedById: user.id, ...(keepKey ? { memberKey: keepKey } : {}) },
          select: SEAT_SELECT,
        })
        await tx.operatingOrgEvent.create({
          data: auditData({
            action: status === "DISABLED" ? "org.seat.disabled" : "org.seat.restored",
            actorType: "profile",
            actorRef: user.id,
            actorDisplay: user.email,
            targetRef: target.id,
            targetDisplay: target.email,
            before: { status: target.status },
            after: { status },
          }),
        })
        return toView(updated) as YuanzhanSeatView
      },
      { isolationLevel: "Serializable" },
    )
    // 改完立刻重讀：同一個行程裡接下來的請求不會再拿到改之前的名單。
    await loadYuanzhanSeatSnapshot()
    return view
  } catch (error) {
    throw normalizeWriteError(error)
  }
}

const PEER_ACCESS_LABEL: Record<PeerAccessKind, string> = { receipts: "收據與收件", uploads: "上傳的檔" }

/**
 * 「看其他成員的…」（第 26j 輪 · Owner #85）：只有負責人席位能改，只能改成員席位（負責人與共用帳號本來就看得到全部）。
 * 只放寬讀取（store、下載、搜尋），寫入守門不看這一欄。每次變更寫 operating_org_events。
 */
export async function setSeatPeerAccess(user: Actor, input: { seatId?: unknown; peerAccess?: unknown }): Promise<YuanzhanSeatView> {
  await assertSeatManager(user)
  await assertTableReady()

  const seatId = typeof input.seatId === "string" ? input.seatId : ""
  if (!/^[0-9a-f-]{36}$/i.test(seatId) || !Array.isArray(input.peerAccess)) {
    throw new SeatManagementError("invalid_input", 400, "請指定席位與要打開的項目（peerAccess 陣列）。")
  }
  const next = normalizePeerAccess(input.peerAccess)
  if (next.length !== new Set(input.peerAccess).size) {
    throw new SeatManagementError("invalid_input", 400, "peerAccess 只接受 receipts、uploads。")
  }

  try {
    const view = await db.$transaction(
      async (tx) => {
        const target = await tx.operatingSeat.findFirst({ where: { id: seatId, orgKey: ORG_KEY }, select: SEAT_SELECT })
        if (!target || !isActorIdValue(target.actor)) throw new SeatManagementError("not_found", 404, "找不到這個席位。")
        if (target.actor === "yz" || target.canSwitchActor) {
          throw new SeatManagementError("member_only", 400, "負責人與共用帳號本來就看得到全部，這個設定只給成員。")
        }
        const before = memberPeerAccess(target)
        if (before.join(",") === next.join(",")) return toView(target) as YuanzhanSeatView
        const updated = await tx.operatingSeat.update({
          where: { id: target.id },
          data: { peerAccess: next, updatedById: user.id },
          select: SEAT_SELECT,
        })
        await tx.operatingOrgEvent.create({
          data: auditData({
            action: "org.seat.access_changed",
            actorType: "profile",
            actorRef: user.id,
            actorDisplay: user.email,
            targetRef: target.id,
            targetDisplay: target.email,
            before: { peerAccess: before.map((k) => PEER_ACCESS_LABEL[k]) },
            after: { peerAccess: next.map((k) => PEER_ACCESS_LABEL[k]) },
          }),
        })
        return toView(updated) as YuanzhanSeatView
      },
      { isolationLevel: "Serializable" },
    )
    // 改完立刻重讀：同一個行程裡接下來的請求拿到新的權限（關掉時立刻收緊）。
    await loadYuanzhanSeatSnapshot()
    return view
  } catch (error) {
    throw normalizeWriteError(error)
  }
}

function normalizeWriteError(error: unknown): Error {
  if (error instanceof SeatManagementError) return error
  const code = (error as { code?: string })?.code
  if (code === "P2002") return new SeatManagementError("duplicate_email", 409, "這個 email 已經在名單上。")
  if (code === "P2034") return new SeatManagementError("unavailable", 409, "同時有另一筆席位變更，請重新整理後再試。")
  console.error("[seats] 席位寫入失敗：", error)
  return new SeatManagementError("unavailable", 503, "席位沒有存起來，請稍後再試。")
}
