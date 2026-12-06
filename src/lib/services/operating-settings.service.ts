import "server-only"

import { randomUUID } from "node:crypto"

import { resolveYuanzhanSeat, type YuanzhanSeat, type YuanzhanSeatView } from "@/lib/auth/yuanzhan-actor"
import type { Prisma } from "@prisma/client"

import { db } from "@/lib/db"
import {
  OPERATING_SETTING_FIELDS,
  coerceStoredValue,
  defaultSettingValues,
  findSettingField,
  parseSettingValue,
  sectionFields,
  type SettingSection,
  type SettingValue,
} from "@/lib/settings/operating-settings.catalog"
import type { AuthenticatedUser } from "@/lib/services/auth.service"
import { canManageSeats, listOrgChanges, listSeatViews, orgSettingEventData, type OrgChange } from "@/lib/services/yuanzhan-seat.service"
import { visibilityRowsFor, type VisibilityRow } from "@/lib/settings/visibility-rules"

/** 目前只有一個組織；欄位留著是為了之後真的多租戶。 */
export const DEFAULT_ORG_KEY = "yzedtech"

export type OperatingSettingsSnapshot = {
  basic: Record<string, SettingValue>
  personal: Record<string, SettingValue>
  /** 組織設定全員可讀（它決定員工看得到什麼），但只有負責人席位可寫。 */
  org: Record<string, SettingValue>
  orgEditable: boolean
  orgUpdatedAt: string | null
  /** 席位名單只給負責人席位（不含共用帳號）：上面有同事的 email。第 32 輪起讀自 operating_seats（含已停用、最近登入）。 */
  seats: YuanzhanSeatView[] | null
  /** 只有負責人席位（不含共用帳號）能新增、停用、恢復席位；伺服器同一條規則（yuanzhan-seat.service）。 */
  seatsEditable: boolean
  /** 「誰改過」：組織設定與席位的變更紀錄，只給負責人席位。 */
  orgChanges: OrgChange[] | null
  /** 身分與可見性（G-11）：依目前組織設定在伺服器算出；成員只有自己的那一份，負責人多一欄 member。 */
  visibility: VisibilityRow[]
  /** true = 設定資料表還沒建立或資料庫讀不到，介面顯示的是預設值。 */
  degraded: boolean
  /** 你的個人設定變更（第 25 輪 G-07／G-08 右側）：只有登入者自己的，別人的永遠不在這裡。 */
  personalChanges: PersonalChange[]
}

export type PersonalChange = {
  at: string
  key: string
  label: string
  before: unknown
  after: unknown
}

/**
 * 只對負責人席位回傳的組織設定（第 25 輪 ai.dailyNotes；安全線 H1 加上實況訪談 AI 的開關）：
 * 成員讀設定時連值與目錄都不給，「組織設定最後更新」也不算它們（不洩漏負責人何時改過）。
 */
const OWNER_ONLY_ORG_KEYS = new Set(["ai.dailyNotes", "ai.statusInterview"])

export class SettingsAuthorizationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "SettingsAuthorizationError"
  }
}

export class SettingsValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "SettingsValidationError"
  }
}

export class SettingsUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "SettingsUnavailableError"
  }
}

function emptySnapshot(orgEditable: boolean, degraded: boolean): OperatingSettingsSnapshot {
  return {
    basic: defaultSettingValues("basic"),
    personal: defaultSettingValues("personal"),
    org: defaultSettingValues("org"),
    orgEditable,
    orgUpdatedAt: null,
    seats: null,
    seatsEditable: false,
    orgChanges: null,
    visibility: [],
    degraded,
    personalChanges: [],
  }
}

/** 成員拿到的組織設定不含負責人限定的開關。 */
function scopeOrgForViewer(snapshot: OperatingSettingsSnapshot): OperatingSettingsSnapshot {
  if (snapshot.orgEditable) return snapshot
  const org = { ...snapshot.org }
  for (const key of OWNER_ONLY_ORG_KEYS) delete org[key]
  return { ...snapshot, org }
}

/** 個人設定變更紀錄：一律以登入者的 profile 過濾。 */
async function listPersonalChanges(profileId: string, limit = 20): Promise<PersonalChange[]> {
  const rows = await db.operatingPersonalEvent.findMany({
    where: { profileId },
    orderBy: { occurredAt: "desc" },
    take: limit,
    select: { occurredAt: true, settingKey: true, label: true, before: true, after: true },
  })
  return rows.map((row) => ({
    at: row.occurredAt.toISOString(),
    key: row.settingKey,
    label: row.label,
    before: (row.before as { value?: unknown } | null)?.value ?? null,
    after: (row.after as { value?: unknown } | null)?.value ?? null,
  }))
}

/** 成員與席位（負責人限定）：從表讀，讀不到就留著快取版本、不能編輯。 */
async function attachSeats(snapshot: OperatingSettingsSnapshot, user: AuthenticatedUser): Promise<OperatingSettingsSnapshot> {
  if (!snapshot.orgEditable) return snapshot
  try {
    // 跟 /api/company/settings/seats 同一條規則：只有負責人席位拿得到名單（email、最近登入、停用）。
    // 共用帳號看得到組織設定，但看不到席位名單。
    if (!(await canManageSeats(user))) return snapshot
    const [seats, changes] = await Promise.all([listSeatViews(), listOrgChanges()])
    return { ...snapshot, seats, seatsEditable: true, orgChanges: changes }
  } catch (error) {
    console.warn("[operating-settings] 席位表讀取失敗，成員與席位改為唯讀：", error)
    return snapshot
  }
}

function scopeOf(section: SettingSection): "BASIC" | "PERSONAL" {
  return section === "basic" ? "BASIC" : "PERSONAL"
}

function canWriteOrg(seat: YuanzhanSeat | null): boolean {
  return seat?.role === "owner"
}

/**
 * 讀出這個人看到的設定。
 *
 * 遷移還沒跑、資料庫暫時連不上時不會擋住工作台：回傳預設值並標記 degraded，
 * 讓介面說明「現在看到的是預設值」而不是假裝存過了。
 */
export async function loadOperatingSettings(
  user: AuthenticatedUser,
  seat?: YuanzhanSeat | null,
): Promise<OperatingSettingsSnapshot> {
  const resolvedSeat = seat === undefined ? resolveYuanzhanSeat(user.email) : seat
  const orgEditable = canWriteOrg(resolvedSeat)

  try {
    const [userRows, orgRows] = await Promise.all([
      db.userSetting.findMany({
        where: { profileId: user.id },
        select: { scope: true, key: true, value: true },
      }),
      db.organizationSetting.findMany({
        where: { orgKey: DEFAULT_ORG_KEY },
        select: { key: true, value: true, updatedAt: true },
      }),
    ])

    const snapshot = emptySnapshot(orgEditable, false)

    for (const row of userRows) {
      const field = findSettingField(row.key)
      if (!field || field.section === "org") continue
      if (scopeOf(field.section) !== row.scope) continue
      snapshot[field.section][field.key] = coerceStoredValue(field, row.value)
    }

    let latest: Date | null = null
    for (const row of orgRows) {
      const field = findSettingField(row.key)
      if (!field || field.section !== "org") continue
      snapshot.org[field.key] = coerceStoredValue(field, row.value)
      // 成員的「組織設定最後更新」不算負責人限定的鍵（不洩漏負責人何時改過它）。
      if (!orgEditable && OWNER_ONLY_ORG_KEYS.has(field.key)) continue
      if (!latest || row.updatedAt > latest) latest = row.updatedAt
    }
    snapshot.orgUpdatedAt = latest ? latest.toISOString() : null

    snapshot.visibility = visibilityRowsFor(resolvedSeat?.role === "owner" ? "owner" : "member", snapshot.org)
    // 個人設定變更紀錄的表是第 25 輪才有：還沒 migrate 時不擋其他設定。
    snapshot.personalChanges = await listPersonalChanges(user.id).catch((error) => {
      console.warn("[operating-settings] 個人設定變更紀錄讀取失敗：", error)
      return []
    })
    return scopeOrgForViewer(await attachSeats(snapshot, user))
  } catch (error) {
    console.warn("[operating-settings] 讀取設定失敗，改用預設值：", error)
    const fallback = emptySnapshot(orgEditable, true)
    fallback.visibility = visibilityRowsFor(resolvedSeat?.role === "owner" ? "owner" : "member", fallback.org)
    return scopeOrgForViewer(fallback)
  }
}

/**
 * 寫一個設定。
 *
 * 授權在這一層，不在 route handler：組織設定只有負責人席位寫得動，
 * 基礎／個人設定只能寫到自己的 profile 上——呼叫端無法指定別人。
 */
export async function updateOperatingSetting(
  user: AuthenticatedUser,
  seat: YuanzhanSeat | null,
  key: string,
  rawValue: unknown,
): Promise<OperatingSettingsSnapshot> {
  const field = findSettingField(key)
  if (!field) {
    throw new SettingsValidationError("這個設定不存在。")
  }

  // 先看權限再驗格式（安全線 H1）：成員送組織設定一律 403，不因格式錯誤回出帶欄位標籤的訊息。
  if (field.section === "org" && !canWriteOrg(seat)) {
    throw new SettingsAuthorizationError("組織設定只有負責人可以修改。")
  }

  const parsed = parseSettingValue(field, rawValue)
  if (!parsed.ok) {
    throw new SettingsValidationError(parsed.error)
  }

  try {
    if (field.section === "org") {
      // 組織設定：寫值與「誰改過」在同一個交易裡（G-09）。值沒變就不記。
      await db.$transaction(async (tx) => {
        const previous = await tx.organizationSetting.findUnique({
          where: { orgKey_key: { orgKey: DEFAULT_ORG_KEY, key: field.key } },
          select: { value: true },
        })
        const before = previous ? coerceStoredValue(field, previous.value) : field.defaultValue
        await tx.organizationSetting.upsert({
          where: { orgKey_key: { orgKey: DEFAULT_ORG_KEY, key: field.key } },
          create: {
            orgKey: DEFAULT_ORG_KEY,
            key: field.key,
            value: parsed.value,
            updatedById: user.id,
          },
          update: { value: parsed.value, updatedById: user.id },
        })
        if (JSON.stringify(before) !== JSON.stringify(parsed.value)) {
          await tx.operatingOrgEvent.create({
            data: orgSettingEventData({
              actor: user,
              key: field.key,
              label: field.label,
              before: (before ?? null) as Prisma.InputJsonValue | null,
              after: (parsed.value ?? null) as Prisma.InputJsonValue | null,
            }),
          })
        }
      })
    } else {
      const scope = scopeOf(field.section)
      if (field.hidden) {
        // 已讀、上次位置、銀行格式這類工作台自己讀寫的狀態：不進變更紀錄（G-08 右側只列畫面上的設定）。
        await db.userSetting.upsert({
          where: { profileId_scope_key: { profileId: user.id, scope, key: field.key } },
          create: { profileId: user.id, scope, key: field.key, value: parsed.value },
          update: { value: parsed.value },
        })
      } else {
        // 值與「你的個人設定變更」在同一個交易裡（第 25 輪 G-07／G-08）。值沒變就不記。
        await db.$transaction(async (tx) => {
          const previous = await tx.userSetting.findUnique({
            where: { profileId_scope_key: { profileId: user.id, scope, key: field.key } },
            select: { value: true },
          })
          const before = previous ? coerceStoredValue(field, previous.value) : field.defaultValue
          await tx.userSetting.upsert({
            where: { profileId_scope_key: { profileId: user.id, scope, key: field.key } },
            create: { profileId: user.id, scope, key: field.key, value: parsed.value },
            update: { value: parsed.value },
          })
          if (JSON.stringify(before) !== JSON.stringify(parsed.value)) {
            await tx.operatingPersonalEvent.create({
              data: {
                profileId: user.id,
                section: field.section,
                settingKey: field.key,
                label: field.label,
                before: { value: before } as Prisma.InputJsonValue,
                after: { value: parsed.value } as Prisma.InputJsonValue,
                requestRef: randomUUID(),
              },
            })
          }
        })
      }
    }
  } catch (error) {
    console.warn("[operating-settings] 寫入設定失敗：", error)
    throw new SettingsUnavailableError("設定沒有存起來：資料表可能還沒建立，請先執行 pnpm db:migrate。")
  }

  return loadOperatingSettings(user, seat)
}

/** 給介面用的目錄（不含任何值），讓工作台不必自己硬寫一份選項。 */
export function operatingSettingsCatalog(viewerIsOwner = true) {
  // 負責人限定的開關（AI 每日備註、實況訪談 AI）連目錄都不給成員。
  const keep = (field: { key: string }) => viewerIsOwner || !OWNER_ONLY_ORG_KEYS.has(field.key)
  return {
    basic: sectionFields("basic"),
    personal: sectionFields("personal"),
    org: sectionFields("org").filter(keep),
    all: OPERATING_SETTING_FIELDS.filter(keep),
  }
}
