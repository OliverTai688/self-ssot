import { NextResponse, type NextRequest } from "next/server"

import { EXTERNAL_PROVIDER_INFO, parseExternalProvider } from "@/lib/auth/external-identity-contract"
import { resolveCurrentUser } from "@/lib/services/auth.service"
import { enabledExternalProviders } from "@/lib/services/external-identity.service"
import { createServerSupabaseClient } from "@/lib/supabase/server"

export const dynamic = "force-dynamic"

const ACCOUNTS_PATH = "/settings/accounts"

function accountsUrl(request: NextRequest, status: string) {
  const url = new URL(ACCOUNTS_PATH, request.url)
  url.searchParams.set("status", status)
  return url
}

/**
 * 連結外部帳號（RES-040 §5 · EXTID-001）。已登入的成員按「連結」→ 這裡 → 平台授權 → `/auth/callback?link=…`。
 *
 * 和 `/auth/google` 一樣用 Route Handler：PKCE 的 code verifier cookie 與 302 要在同一個回應裡。
 * Supabase 要開「Enable Manual Linking」，否則 linkIdentity 會失敗。
 */
export async function GET(request: NextRequest, ctx: { params: Promise<{ provider: string }> }) {
  const { provider: rawProvider } = await ctx.params
  const provider = parseExternalProvider(rawProvider)
  if (!provider) {
    return NextResponse.redirect(accountsUrl(request, "link_disabled"))
  }

  const auth = await resolveCurrentUser()
  if (!auth.user) {
    const login = new URL("/login", request.url)
    login.searchParams.set("next", ACCOUNTS_PATH)
    return NextResponse.redirect(login)
  }
  // mock、dev OTP、demo 登入都沒有 Supabase session，無從連結。
  if (auth.mode !== "supabase") {
    return NextResponse.redirect(accountsUrl(request, "link_unavailable"))
  }
  if (!enabledExternalProviders().includes(provider)) {
    return NextResponse.redirect(accountsUrl(request, "link_disabled"))
  }

  const supabase = await createServerSupabaseClient()
  if (!supabase) {
    return NextResponse.redirect(accountsUrl(request, "link_unavailable"))
  }

  const redirectTo = `${request.nextUrl.origin}/auth/callback?next=${encodeURIComponent(ACCOUNTS_PATH)}&link=${provider}`
  const { data, error } = await supabase.auth.linkIdentity({
    provider: EXTERNAL_PROVIDER_INFO[provider].supabaseProvider,
    options: { redirectTo },
  })

  if (error || !data?.url) {
    console.warn("[auth] linkIdentity request failed", {
      provider,
      code: error?.code,
      status: error?.status,
      name: error?.name,
      message: error?.message,
    })
    return NextResponse.redirect(accountsUrl(request, "link_failed"))
  }

  return NextResponse.redirect(data.url)
}
