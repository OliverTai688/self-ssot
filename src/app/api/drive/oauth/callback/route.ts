import { timingSafeEqual } from "node:crypto"

import { NextResponse, type NextRequest } from "next/server"

import { createGoogleDriveApi, DriveApiError, exchangeDriveAuthCode, FOLDER_MIME } from "@/lib/drive/drive-api"
import { resolveDriveOwner } from "@/lib/services/drive-route-actor"
import { readDriveConfig, saveDriveConnection } from "@/lib/services/drive-vault.service"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

const STATE_COOKIE = "drive_oauth_state"

function sameState(a: string | undefined, b: string | null): boolean {
  if (!a || !b) return false
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

/**
 * Google 同意畫面回來的地方。
 *
 * 成功與否都導回設定頁並帶一個代碼，不把 Google 的錯誤原文或任何 token 放進網址。
 * 連線前先確認這個帳號真的讀得到同步範圍的根資料夾 —— 連了一個看不到公司雲端的帳號，
 * 比連不上更難發現。
 */
export async function GET(request: NextRequest) {
  const back = (params: Record<string, string>) => {
    const url = new URL("/settings", request.nextUrl.origin)
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
    const response = NextResponse.redirect(url)
    response.cookies.set(STATE_COOKIE, "", { path: "/api/drive/oauth", maxAge: 0 })
    return response
  }

  const actor = await resolveDriveOwner()
  if (actor instanceof NextResponse) return actor

  const params = request.nextUrl.searchParams
  if (params.get("error")) return back({ drive_error: "consent_denied" })
  if (!sameState(request.cookies.get(STATE_COOKIE)?.value, params.get("state"))) {
    return back({ drive_error: "bad_state" })
  }
  const code = params.get("code")
  if (!code) return back({ drive_error: "no_code" })

  try {
    const config = readDriveConfig()
    const redirectUri = new URL("/api/drive/oauth/callback", request.nextUrl.origin).toString()
    const tokens = await exchangeDriveAuthCode(
      { clientId: config.clientId, clientSecret: config.clientSecret, redirectUri },
      code,
    )
    if (!tokens.scope.split(" ").includes("https://www.googleapis.com/auth/drive")) {
      return back({ drive_error: "scope_not_granted" })
    }
    const api = createGoogleDriveApi({ ...config, refreshToken: tokens.refreshToken })
    const [about, root] = await Promise.all([api.about(), api.getFile(config.rootFolderId)])
    // 只接受團隊帳號：個人帳號也看得到共用資料夾，所以只檢查根資料夾擋不住選錯帳號。
    if (about.emailAddress.trim().toLowerCase() !== config.accountEmail) return back({ drive_error: "wrong_account" })
    if (!root || root.mimeType !== FOLDER_MIME) return back({ drive_error: "root_folder_not_visible" })

    await saveDriveConnection({
      workspaceId: actor.workspaceId,
      accountEmail: about.emailAddress,
      refreshToken: tokens.refreshToken,
      scope: tokens.scope,
      rootFolderId: config.rootFolderId,
      tokenKey: config.tokenKey,
      connectedByProfileId: actor.profileId,
    })
    return back({ drive: "connected" })
  } catch (error) {
    const code = error instanceof DriveApiError ? error.reason : "connect_failed"
    console.error("[api/drive/oauth/callback] failed:", error instanceof Error ? error.message : error)
    return back({ drive_error: code.replace(/[^a-z0-9_]/gi, "").slice(0, 40) || "connect_failed" })
  }
}
