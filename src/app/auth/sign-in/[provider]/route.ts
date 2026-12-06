import { NextResponse, type NextRequest } from "next/server"

import { EXTERNAL_PROVIDER_INFO, parseExternalProvider } from "@/lib/auth/external-identity-contract"
import { normalizeNextPath } from "@/lib/auth/redirect"
import { enabledExternalProviders } from "@/lib/services/external-identity.service"
import { createServerSupabaseClient } from "@/lib/supabase/server"

export const dynamic = "force-dynamic"

function loginUrl(request: NextRequest, status: string, nextPath: string) {
  const url = new URL("/login", request.url)
  url.searchParams.set("status", status)
  url.searchParams.set("next", nextPath)
  return url
}

/**
 * 用已連結的外部帳號登入（RES-040 §5 · EXTID-001）。
 *
 * 這裡只負責把人送去平台授權；能不能進來由 `/auth/callback` 決定：
 * 只有 external_identities 裡 status=linked、subject 一致的才放行，否則登出並回登入頁。
 */
export async function GET(request: NextRequest, ctx: { params: Promise<{ provider: string }> }) {
  const { provider: rawProvider } = await ctx.params
  const nextPath = normalizeNextPath(request.nextUrl.searchParams.get("next"))
  const provider = parseExternalProvider(rawProvider)

  if (!provider || !enabledExternalProviders().includes(provider)) {
    return NextResponse.redirect(loginUrl(request, "link_disabled", nextPath))
  }

  const supabase = await createServerSupabaseClient()
  if (!supabase) {
    return NextResponse.redirect(loginUrl(request, "missing-env", nextPath))
  }

  const redirectTo = `${request.nextUrl.origin}/auth/callback?next=${encodeURIComponent(nextPath)}&via=${provider}`
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: EXTERNAL_PROVIDER_INFO[provider].supabaseProvider,
    options: { redirectTo },
  })

  if (error || !data?.url) {
    console.warn("[auth] external sign-in request failed", {
      provider,
      code: error?.code,
      status: error?.status,
      name: error?.name,
      message: error?.message,
    })
    return NextResponse.redirect(loginUrl(request, "external_request_failed", nextPath))
  }

  return NextResponse.redirect(data.url)
}
