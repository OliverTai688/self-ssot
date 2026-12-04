import { randomBytes } from "node:crypto"

import { NextResponse, type NextRequest } from "next/server"

import { buildDriveAuthUrl } from "@/lib/drive/drive-api"
import { driveErrorResponse, resolveDriveOwner } from "@/lib/services/drive-route-actor"
import { DriveNotConfiguredError, readDriveConfig } from "@/lib/services/drive-vault.service"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

const DRIVE_STATE_COOKIE = "drive_oauth_state"

/**
 * 連線公司雲端的第一步：Owner 按下後導到 Google 同意畫面（RES-043 GD-1）。
 *
 * state 存在 httpOnly cookie，回呼時比對 —— 擋掉別人把他自己的授權碼塞進我們的回呼（CSRF）。
 * redirect_uri 由這次請求的網址推出來，所以正式站與 localhost 各自對到 GCP 登記的那一個。
 * login_hint 帶團隊帳號，Google 會直接把它放在帳號選擇的第一個（回呼仍會再檢查一次）。
 */
export async function GET(request: NextRequest) {
  const actor = await resolveDriveOwner()
  if (actor instanceof NextResponse) return actor

  let config
  try {
    config = readDriveConfig()
  } catch (error) {
    if (error instanceof DriveNotConfiguredError) {
      return driveErrorResponse(503, "not_configured", "伺服器還沒設定 Google 雲端連線：" + error.missing.join("、"))
    }
    throw error
  }

  const state = randomBytes(32).toString("base64url")
  const redirectUri = new URL("/api/drive/oauth/callback", request.nextUrl.origin).toString()
  const response = NextResponse.redirect(buildDriveAuthUrl({ clientId: config.clientId, redirectUri, state, loginHint: config.accountEmail }))
  response.cookies.set(DRIVE_STATE_COOKIE, state, {
    httpOnly: true,
    secure: request.nextUrl.protocol === "https:",
    sameSite: "lax",
    path: "/api/drive/oauth",
    maxAge: 600,
  })
  return response
}
