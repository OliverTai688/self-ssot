import { KeyRoundIcon, MailIcon, RotateCcwIcon, ShieldCheckIcon } from "lucide-react"
import { headers } from "next/headers"
import { redirect } from "next/navigation"

import { requestEmailOtp, requestMagicLink, verifyEmailOtp } from "@/app/actions/auth"
import { DEFAULT_DEV_OTP_LOGIN_CODE, isDevOtpLoginAllowedForUrl } from "@/lib/auth/dev-otp"
import { DEFAULT_AUTHENTICATED_PATH, normalizeNextPath } from "@/lib/auth/redirect"
import { isMockAuthEnabled } from "@/lib/auth/runtime"
import { getCurrentUser } from "@/lib/services/auth.service"
import { getSupabasePublicConfig } from "@/lib/supabase/env"
import { AuthSubmitButton } from "@/components/auth/auth-submit-button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

type LoginSearchParams = Promise<{
  next?: string | string[]
  status?: string | string[]
  email?: string | string[]
  method?: string | string[]
}>

export const dynamic = "force-dynamic"

const tokenInputClassName =
  "h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 md:text-sm dark:bg-input/30 dark:disabled:bg-input/80 font-mono text-lg tracking-[0.35em]"

function firstParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value
}

async function getLoginRequestUrl() {
  const headerStore = await headers()
  const host = headerStore.get("host")

  if (!host) {
    return null
  }

  const protocol = headerStore.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https")

  return `${protocol}://${host}`
}

function getStatusMessage(status: string | undefined, email: string | undefined) {
  if (status === "sent") {
    return `已送出登入連結${email ? `到 ${email}` : ""}。`
  }

  if (status === "otp-sent") {
    return `六碼驗證碼已寄到 ${email ?? "你的信箱"}。請輸入信件中的驗證碼。`
  }

  if (status === "otp-request-failed") {
    return "驗證碼沒有成功寄出。請確認這是已允許的登入信箱，並等待 60 秒後重試。"
  }

  if (status === "otp-missing-email") {
    return "請輸入有效的登入信箱。"
  }

  if (status === "otp-format-invalid") {
    return "請輸入信件中的六位數字驗證碼。"
  }

  if (status === "otp-invalid") {
    return "驗證碼不正確或已失效。請重新確認，必要時寄送新驗證碼。"
  }

  if (status === "dev-otp-unavailable") {
    return "本機固定六碼只允許在非 production 的 localhost 使用。"
  }

  if (status === "request-failed") {
    return "登入連結沒有成功送出。請確認信箱已存在於 Supabase Auth Users、redirect URL 已允許，並等待 60 秒後重試。"
  }

  if (status === "missing-email") {
    return "請輸入被允許的登入信箱。"
  }

  if (status === "missing-env") {
    return "Supabase Auth 環境變數尚未設定。"
  }

  if (status === "invalid-callback") {
    return "登入連結已失效，請重新取得。"
  }

  if (status === "supabase_session_missing") {
    return "尚未取得有效 Supabase session。請從同一個瀏覽器重新送出並開啟登入連結。"
  }

  if (status === "supabase_profile_missing") {
    return "Supabase session 已建立，但這個信箱還沒有對應的 Profile。請先建立同 email 的 Profile 後再登入。"
  }

  if (status === "mock_profile_missing") {
    return "開發 mock user 找不到對應 Profile，請先 seed 或調整 PERSONAL_OS_DEV_USER_EMAIL。"
  }

  if (status === "signed-out") {
    return "你已登出。"
  }

  return null
}

export default async function LoginPage({ searchParams }: { searchParams: LoginSearchParams }) {
  const resolvedSearchParams = await searchParams
  const nextPath = normalizeNextPath(firstParam(resolvedSearchParams.next) ?? DEFAULT_AUTHENTICATED_PATH)
  const status = firstParam(resolvedSearchParams.status)
  const email = firstParam(resolvedSearchParams.email)
  const method = firstParam(resolvedSearchParams.method)
  const devOtpAvailable = isDevOtpLoginAllowedForUrl(await getLoginRequestUrl())
  const currentUser = await getCurrentUser()
  const hasSupabaseConfig = Boolean(getSupabasePublicConfig())
  const mockAuthEnabled = isMockAuthEnabled()
  const statusMessage = getStatusMessage(status, email)
  const canVerifyEmailOtp = hasSupabaseConfig || devOtpAvailable
  const isOtpVerificationStep =
    Boolean(email) &&
    (devOtpAvailable ||
      (method === "otp" && ["otp-sent", "otp-format-invalid", "otp-invalid"].includes(status ?? "")))

  if (currentUser) {
    redirect(nextPath)
  }

  return (
    <main className="min-h-screen bg-background px-6 py-10 text-foreground">
      <div className="mx-auto flex min-h-[calc(100vh-5rem)] w-full max-w-md flex-col justify-center gap-6">
        <div className="flex flex-col gap-3">
          <div className="flex size-10 items-center justify-center rounded-lg border bg-muted/40">
            <ShieldCheckIcon className="size-5 text-muted-foreground" />
          </div>
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">Personal OS</h1>
            <p className="text-sm text-muted-foreground">登入後進入你的私人工作系統。</p>
          </div>
        </div>

        <section className="rounded-lg border bg-card p-4 shadow-sm">
            <div className="flex flex-col gap-5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <KeyRoundIcon className="size-4 text-muted-foreground" />
                  <h2 className="text-sm font-medium">Email 驗證</h2>
                </div>
                <Badge variant="outline" className="shrink-0 text-[10px]">
                  {mockAuthEnabled ? "Dev mock" : devOtpAvailable ? "Local code" : "Supabase"}
                </Badge>
              </div>

              {statusMessage && (
                <div className="rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                  {statusMessage}
                </div>
              )}

              {isOtpVerificationStep ? (
                <div className="grid gap-3">
                  <form action={verifyEmailOtp} className="grid gap-3">
                    <input type="hidden" name="next" value={nextPath} />
                    <input type="hidden" name="email" value={email} />

                    <div className="grid gap-2">
                      <Label htmlFor="token">六碼驗證碼</Label>
                      {devOtpAvailable ? (
                        <>
                          <input type="hidden" name="token" value={DEFAULT_DEV_OTP_LOGIN_CODE} />
                          <div
                            id="token"
                            aria-label="六碼驗證碼"
                            className={`${tokenInputClassName} flex items-center`}
                          >
                            {DEFAULT_DEV_OTP_LOGIN_CODE}
                          </div>
                        </>
                      ) : (
                        <input
                          id="token"
                          name="token"
                          type="text"
                          data-slot="input"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          pattern="[0-9]{6}"
                          minLength={6}
                          maxLength={6}
                          placeholder="000000"
                          className={tokenInputClassName}
                          autoFocus
                          required
                        />
                      )}
                      {devOtpAvailable && (
                        <p className="text-xs text-muted-foreground">
                          本機固定驗證碼已預填；送出後會用這個 email 對應既有 Profile。
                        </p>
                      )}
                    </div>

                    <AuthSubmitButton
                      className="w-full"
                      disabled={!canVerifyEmailOtp}
                      pendingLabel="驗證中..."
                    >
                      <KeyRoundIcon className="size-4" />
                      驗證並登入
                    </AuthSubmitButton>
                  </form>

                  <form action={requestEmailOtp}>
                    <input type="hidden" name="next" value={nextPath} />
                    <input type="hidden" name="email" value={email} />
                    <AuthSubmitButton
                      variant="outline"
                      className="w-full"
                      disabled={!hasSupabaseConfig}
                      pendingLabel="重新寄送中..."
                    >
                      <RotateCcwIcon className="size-4" />
                      重新寄送驗證碼
                    </AuthSubmitButton>
                  </form>
                </div>
              ) : devOtpAvailable ? (
                <form action={verifyEmailOtp} className="grid gap-3">
                  <input type="hidden" name="next" value={nextPath} />

                  <div className="grid gap-2">
                    <Label htmlFor="dev-otp-email">Email</Label>
                    <Input
                      id="dev-otp-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      placeholder="you@example.com"
                      defaultValue={email}
                      required
                    />
                  </div>

                  <div className="grid gap-2">
                    <Label htmlFor="dev-token">本機六碼驗證</Label>
                    <input type="hidden" name="token" value={DEFAULT_DEV_OTP_LOGIN_CODE} />
                    <div
                      id="dev-token"
                      aria-label="本機六碼驗證"
                      className={`${tokenInputClassName} flex items-center`}
                    >
                      {DEFAULT_DEV_OTP_LOGIN_CODE}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      只在 localhost 非 production 可用；不寄信、不建立 Supabase session。
                    </p>
                  </div>

                  <AuthSubmitButton className="w-full" pendingLabel="登入中...">
                    <KeyRoundIcon className="size-4" />
                    用本機六碼登入
                  </AuthSubmitButton>
                </form>
              ) : (
                <form action={requestEmailOtp} className="grid gap-3">
                  <input type="hidden" name="next" value={nextPath} />

                  <div className="grid gap-2">
                    <Label htmlFor="otp-email">Email</Label>
                    <Input
                      id="otp-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      placeholder="you@example.com"
                      defaultValue={email}
                      disabled={!hasSupabaseConfig}
                      required
                    />
                  </div>

                  <AuthSubmitButton
                    className="w-full"
                    disabled={!hasSupabaseConfig}
                    pendingLabel="寄送中..."
                  >
                    <MailIcon className="size-4" />
                    寄送六碼驗證碼
                  </AuthSubmitButton>
                </form>
              )}

              <div className="border-t pt-4">
                <form action={requestMagicLink} className="grid gap-3">
                  <input type="hidden" name="next" value={nextPath} />

                  <div className="grid gap-2">
                    <Label htmlFor="magic-link-email">或使用 Magic link</Label>
                    <Input
                      id="magic-link-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      placeholder="you@example.com"
                      defaultValue={email}
                      disabled={!hasSupabaseConfig}
                      required
                    />
                  </div>

                  <AuthSubmitButton
                    variant="outline"
                    className="w-full"
                    disabled={!hasSupabaseConfig}
                    pendingLabel="寄送中..."
                  >
                    <MailIcon className="size-4" />
                    寄送登入連結
                  </AuthSubmitButton>
                </form>
              </div>
            </div>
        </section>

        {!hasSupabaseConfig && (
          <div className="rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-200">
            尚未設定登入服務。
            {devOtpAvailable ? ` 本機開發可使用 ${DEFAULT_DEV_OTP_LOGIN_CODE} 登入。` : ""}
          </div>
        )}
      </div>
    </main>
  )
}
