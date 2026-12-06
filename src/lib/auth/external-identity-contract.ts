/**
 * 外部帳號（LINE／Telegram／Discord）連結契約（RES-040 §5 · EXTID-001）。
 *
 * Owner 決定（2026-12-04，RES-040 §9 Q1）：外部帳號**只能連結、不能註冊**。
 * 成員先用 Email OTP 或 Google 登入，再到「連結的帳號」連結；之後才能用外部帳號登入，
 * 而且只登入到已連結的那個人。席位與白名單規則不變。
 *
 * 純資料與純函式：不讀資料庫、不讀 cookie，所以 scripts/check-external-identity.mts 可以直接呼叫。
 */

export const EXTERNAL_PROVIDERS = ["discord", "line", "telegram"] as const
export type ExternalProvider = (typeof EXTERNAL_PROVIDERS)[number]

export type ExternalProviderInfo = {
  id: ExternalProvider
  label: string
  /** 傳給 Supabase signInWithOAuth／linkIdentity 的 provider。LINE 與 Telegram 是 Supabase 自訂 provider。 */
  supabaseProvider: "discord" | `custom:${string}`
}

export const EXTERNAL_PROVIDER_INFO: Record<ExternalProvider, ExternalProviderInfo> = {
  discord: { id: "discord", label: "Discord", supabaseProvider: "discord" },
  // LINE 網頁登入的 ID token 是 HS256（channel secret），沒有 JWKS，所以在 Supabase 設成 OAuth2（不是 OIDC），
  // 使用者資料從 https://api.line.me/v2/profile 取（RES-040 §5）。
  line: { id: "line", label: "LINE", supabaseProvider: "custom:line" },
  // Telegram 新版登入是標準 OIDC（issuer https://oauth.telegram.org，RS256）。
  telegram: { id: "telegram", label: "Telegram", supabaseProvider: "custom:telegram" },
}

/** Supabase 不屬於「外部帳號」的登入方式：Email OTP、Google。這些照舊。 */
const PRIMARY_SUPABASE_PROVIDERS = new Set(["email", "google"])

export function isExternalProvider(value: unknown): value is ExternalProvider {
  return typeof value === "string" && (EXTERNAL_PROVIDERS as readonly string[]).includes(value)
}

/** 網址參數 → provider；不認得的一律 null（不猜）。 */
export function parseExternalProvider(value: string | null | undefined): ExternalProvider | null {
  const v = (value ?? "").trim().toLowerCase()
  return isExternalProvider(v) ? v : null
}

/** Supabase identity.provider（discord、custom:line…）→ 我們的 provider。 */
export function externalProviderFromSupabase(provider: string | null | undefined): ExternalProvider | null {
  if (!provider) return null
  for (const id of EXTERNAL_PROVIDERS) {
    if (EXTERNAL_PROVIDER_INFO[id].supabaseProvider === provider) return id
  }
  return null
}

/**
 * 哪些 provider 在這個環境開了。由 `PERSONAL_OS_EXTERNAL_LOGIN_PROVIDERS`（逗號分隔）決定，
 * 因為 Supabase 那邊有沒有設好，程式看不到；沒設等於全部關閉，按鈕不出現、路由拒絕。
 */
export function parseEnabledExternalProviders(raw: string | null | undefined): ExternalProvider[] {
  const seen = new Set<ExternalProvider>()
  for (const part of (raw ?? "").split(",")) {
    const p = parseExternalProvider(part)
    if (p) seen.add(p)
  }
  return EXTERNAL_PROVIDERS.filter((p) => seen.has(p))
}

/** Supabase UserIdentity 我們用得到的欄位（不依賴 SDK 型別，方便測試）。 */
export type AuthIdentityLike = {
  /** 平台的使用者 id（Discord user id、LINE userId、Telegram sub） */
  id: string
  /** Supabase identity 的 uuid，解除連結時要用 */
  identity_id?: string
  provider: string
  identity_data?: Record<string, unknown> | null
}

export type ExternalIdentityOnUser = {
  provider: ExternalProvider
  subject: string
  authIdentityId: string | null
  displayName: string | null
}

/** 從 Supabase 使用者身上挑出外部帳號。 */
export function externalIdentitiesOnUser(identities: readonly AuthIdentityLike[] | null | undefined): ExternalIdentityOnUser[] {
  const out: ExternalIdentityOnUser[] = []
  for (const identity of identities ?? []) {
    const provider = externalProviderFromSupabase(identity.provider)
    if (!provider || !identity.id) continue
    out.push({
      provider,
      subject: identity.id,
      authIdentityId: identity.identity_id ?? null,
      displayName: displayNameFromIdentityData(identity.identity_data),
    })
  }
  return out
}

/** 使用者身上有沒有「主要」登入方式（Email 或 Google）。沒有的話，這個 Supabase 使用者是外部帳號自己建出來的。 */
export function hasPrimaryIdentity(identities: readonly AuthIdentityLike[] | null | undefined): boolean {
  return (identities ?? []).some((identity) => PRIMARY_SUPABASE_PROVIDERS.has(identity.provider))
}

const NAME_KEYS = ["global_name", "full_name", "name", "display_name", "displayName", "preferred_username", "user_name", "username"]

/** 平台給的顯示名稱；只用來在設定頁讓本人認得是哪個帳號。截到 60 字。 */
export function displayNameFromIdentityData(data: Record<string, unknown> | null | undefined): string | null {
  if (!data) return null
  for (const key of NAME_KEYS) {
    const value = data[key]
    if (typeof value === "string" && value.trim()) return value.trim().slice(0, 60)
  }
  return null
}

/** 資料庫裡已記錄、狀態是 linked 的連結。 */
export type RecordedLink = { provider: ExternalProvider; subject: string }

export type CallbackDecision =
  /** 連結流程：把這個 identity 記下來 */
  | { kind: "record_link"; identity: ExternalIdentityOnUser }
  /** 連結流程，但 Supabase 回來的使用者身上找不到那個 provider（多半是 Supabase 沒開手動連結或 provider 設定錯） */
  | { kind: "link_failed" }
  /** 一般登入，照原本流程走 */
  | { kind: "continue" }
  /** 擋下並登出 */
  | { kind: "refuse"; reason: "external_not_linked" | "external_profile_missing" }

/**
 * `/auth/callback` 換到 session 之後要怎麼處理外部帳號。
 *
 * - `linkProvider`：從 `/auth/link/[provider]` 來的（已登入的人在連結帳號）。
 * - `viaProvider`：從 `/auth/sign-in/[provider]` 來的（用外部帳號登入）。
 * - 兩者都沒有：Email magic link、Google 等原本的流程。
 *
 * 規則：
 *   1. 連結：使用者身上要有那個 provider 的 identity，否則算失敗。
 *   2. 外部登入：要有 Profile（用 Auth UID 找，不退回 email），而且那個 provider 的 identity
 *      要已經記錄為 linked、而且是同一個 subject。否則拒絕。
 *   3. 其他流程：如果這個 Supabase 使用者**只有**外部帳號（沒有 Email／Google），
 *      代表它是外部登入自己建出來的新帳號，一律拒絕 —— 這樣就不會走到
 *      resolveSupabaseCurrentUser 的「用 email 找 Profile 再綁 UID」那條路。
 */
export function decideExternalCallback(input: {
  linkProvider: ExternalProvider | null
  viaProvider: ExternalProvider | null
  identities: readonly AuthIdentityLike[] | null | undefined
  hasProfile: boolean
  recorded: readonly RecordedLink[]
}): CallbackDecision {
  const external = externalIdentitiesOnUser(input.identities)

  if (input.linkProvider) {
    const identity = external.find((e) => e.provider === input.linkProvider)
    return identity ? { kind: "record_link", identity } : { kind: "link_failed" }
  }

  if (input.viaProvider) {
    if (!input.hasProfile) return { kind: "refuse", reason: "external_profile_missing" }
    const identity = external.find((e) => e.provider === input.viaProvider)
    const ok = Boolean(identity && input.recorded.some((r) => r.provider === identity.provider && r.subject === identity.subject))
    return ok ? { kind: "continue" } : { kind: "refuse", reason: "external_not_linked" }
  }

  if (external.length > 0 && !hasPrimaryIdentity(input.identities)) {
    return { kind: "refuse", reason: "external_not_linked" }
  }
  return { kind: "continue" }
}

/** 設定頁一列要顯示的東西。不含 subject（平台 userId 不進畫面）。 */
export type ExternalAccountRow = {
  provider: ExternalProvider
  label: string
  enabled: boolean
  /** linked：已連結；pending：Supabase 已掛上但我們沒記錄（例如同 email 自動連結），要本人確認；none：沒有 */
  state: "linked" | "pending" | "none"
  displayName: string | null
  linkedAt: string | null
}

export function buildExternalAccountRows(input: {
  enabled: readonly ExternalProvider[]
  onUser: readonly ExternalIdentityOnUser[]
  recorded: readonly (RecordedLink & { displayName: string | null; linkedAt: Date | null })[]
}): ExternalAccountRow[] {
  return EXTERNAL_PROVIDERS.map((provider) => {
    const live = input.onUser.find((e) => e.provider === provider) ?? null
    const rec = input.recorded.find((r) => r.provider === provider) ?? null
    // 記錄的與 Supabase 上的一致才算已連結；Supabase 上已經沒有（在別處被解除）就當沒有。
    const linked = Boolean(live && rec && rec.subject === live.subject)
    const state: ExternalAccountRow["state"] = linked ? "linked" : live ? "pending" : "none"
    return {
      provider,
      label: EXTERNAL_PROVIDER_INFO[provider].label,
      enabled: input.enabled.includes(provider),
      state,
      displayName: (linked ? rec?.displayName : null) ?? live?.displayName ?? null,
      linkedAt: linked && rec?.linkedAt ? rec.linkedAt.toISOString() : null,
    }
  })
}

/** 登入頁與設定頁的狀態訊息。 */
export const EXTERNAL_STATUS_MESSAGES: Record<string, string> = {
  linked: "已連結。之後可以用這個帳號登入。",
  unlinked: "已解除連結。",
  link_failed: "連結沒有完成。請確認 Supabase 已開啟「手動連結」，而且這個登入方式已設定好。",
  link_unavailable: "目前的登入方式不能連結外部帳號，請用 Email 或 Google 登入後再試。",
  link_disabled: "這個環境還沒有開啟這個登入方式。",
  link_conflict: "這個帳號已經連結到另一位成員，請聯絡管理者。",
  unlink_failed: "解除連結沒有成功。帳號至少要保留一種登入方式。",
  external_not_linked: "這個帳號還沒有連結到任何成員。請先用 Email 或 Google 登入，到「設定 → 連結的帳號」連結後再用它登入。",
  external_profile_missing: "這個帳號沒有對應的成員資料，請聯絡管理者。",
  external_request_failed: "外部帳號登入沒有成功啟動，請稍後再試。",
}
