import type { UserRole } from "@prisma/client"

import type { TeamProfileEntry } from "@/lib/auth/team-profiles"
import type { YuanzhanSeat } from "@/lib/auth/yuanzhan-actor"

/**
 * 席位表的純規則（第 32 輪）：不碰資料庫，檢查腳本可以直接比對。
 * 寫入與授權在 src/lib/services/yuanzhan-seat.service.ts。
 */

export type SeatBootstrapRow = {
  email: string
  displayName: string | null
  actor: string | null
  /** 第 26l 輪：成員的工作台身分（負責人、共用帳號、只在登入名單的人＝null）。 */
  memberKey: string | null
  canSwitchActor: boolean
  profileRole: UserRole
  loginAllowed: boolean
  position: number
}

/**
 * 兩個環境變數合成一份名單。純函式，給檢查腳本直接比對「bootstrap 後內容一致」。
 * - 席位上的 email：工作台身分照 YUANZHAN_SEATS；登入白名單只看它在不在 PERSONAL_OS_TEAM_PROFILES
 *   （跟現在一樣：只有席位、不在白名單上的人本來就登入不了）。
 * - 只在 PERSONAL_OS_TEAM_PROFILES 上的 email：actor 為 null，只是登入名單。
 */
export function buildSeatBootstrapRows(seats: YuanzhanSeat[], teamProfiles: TeamProfileEntry[]): SeatBootstrapRow[] {
  const team = new Map(teamProfiles.map((entry) => [entry.email.toLowerCase(), entry]))
  const rows: SeatBootstrapRow[] = []
  const seen = new Set<string>()
  for (const seat of seats) {
    const email = seat.email.toLowerCase()
    if (seen.has(email)) continue
    seen.add(email)
    const entry = team.get(email)
    rows.push({
      email,
      displayName: entry?.fullName ?? null,
      // 席位表的 actor 欄是角色（yz／lily）；成員各自的工作台身分（lily、lily2…）另存 member_key
      actor: seat.role === "owner" ? "yz" : "lily",
      memberKey: seat.role === "member" && !seat.canSwitchActor ? seat.actor : null,
      canSwitchActor: seat.canSwitchActor,
      profileRole: entry?.role ?? (seat.role === "owner" ? "OWNER" : "PARTNER"),
      loginAllowed: Boolean(entry),
      position: rows.length,
    })
  }
  for (const entry of teamProfiles) {
    const email = entry.email.toLowerCase()
    if (seen.has(email)) continue
    seen.add(email)
    rows.push({
      email,
      displayName: entry.fullName,
      actor: null,
      memberKey: null,
      canSwitchActor: false,
      profileRole: entry.role,
      loginAllowed: true,
      position: rows.length,
    })
  }
  return rows
}

