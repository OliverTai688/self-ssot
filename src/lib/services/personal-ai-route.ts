import "server-only"

import { NextResponse } from "next/server"

import { resolveYuanzhanSeat } from "@/lib/auth/yuanzhan-actor"
import { readOperatingDataSource } from "@/lib/config/operating-data-source"
import { requireUser } from "@/lib/services/auth.service"
import { OPERATING_WORKSPACE_SLUG } from "@/lib/services/operating-commands.service"
import { findOperatingWorkspaceId } from "@/lib/services/operating-store.service"

import { PersonalAiInputError, PersonalAiNotFoundError, PersonalAiStateError, type PersonalCaller } from "./personal-ai-store.service"

/**
 * 個人 AI（伺服器存的對話，第 35 輪 A-15）路由共用的入口：登入 → 席位 → 資料來源 → 工作區，與公司 AI 同一個順序。
 * 呼叫者只會是登入者本人（profileId＝user.id）；沒有「代別人讀」的參數。
 */
export const personalNoStore = { "Cache-Control": "private, no-store, max-age=0" }

export function personalError(status: number, code: string, error: string) {
  return NextResponse.json({ ok: false, error, code }, { status, headers: personalNoStore })
}

export async function resolvePersonalCaller(): Promise<PersonalCaller | NextResponse> {
  const user = await requireUser()
  const seat = resolveYuanzhanSeat(user.email)
  if (!seat) return personalError(403, "no_seat", "這個帳號沒有營運工作台席位。")
  if (readOperatingDataSource() !== "database") return personalError(403, "source_not_database", "這個環境是預覽模式，個人 AI 沒有接上。")
  const workspaceId = await findOperatingWorkspaceId(OPERATING_WORKSPACE_SLUG)
  if (!workspaceId) return personalError(404, "no_workspace", "找不到營運工作區。")
  return { profileId: user.id, email: user.email, workspaceId, seatKey: seat.actor }
}

export function isPersonalResponse(v: PersonalCaller | NextResponse): v is NextResponse {
  return v instanceof NextResponse
}

export function personalHandleError(scope: string, error: unknown) {
  if (error instanceof Error && error.message === "Unauthorized") return personalError(401, "unauthenticated", "請先登入。")
  if (error instanceof PersonalAiNotFoundError) return personalError(404, "not_found", error.message)
  if (error instanceof PersonalAiInputError) return personalError(400, "bad_request", error.message)
  if (error instanceof PersonalAiStateError) return personalError(409, "busy", error.message)
  console.error(`[api/company/operating/personal-ai] ${scope} failed:`, error instanceof Error ? error.message : error)
  return personalError(500, "personal_ai_failed", "個人 AI 暫時無法處理，請稍後再試。")
}
