import "server-only"

import Anthropic from "@anthropic-ai/sdk"
import { oidcFederationProvider } from "@anthropic-ai/sdk/lib/credentials/oidc-federation"
import type { AccessToken, AccessTokenProvider } from "@anthropic-ai/sdk/lib/credentials/types"
import { WorkloadIdentityError } from "@anthropic-ai/sdk/lib/credentials/types"
import { getVercelOidcToken } from "@vercel/oidc"

/**
 * Claude 怎麼登入（RES-040，沿用 take-seat 阿麒的接法）：
 *   api_key     伺服器有 ANTHROPIC_API_KEY（或 ANTHROPIC_AUTH_TOKEN）
 *   federation  沒有金鑰、有 ANTHROPIC_FEDERATION_RULE_ID 與 ANTHROPIC_ORGANIZATION_ID：
 *               用這次部署的 Vercel OIDC token 換一張短期的 Claude token（工作負載身份聯合），
 *               伺服器上不存任何 Claude 金鑰
 *   none        都沒有 → 示範模式
 * 兩者都設時用金鑰，與 SDK 相同。
 *
 * 回答在 after() 裡跑（畫面關掉也會跑完），那時能不能拿到 Vercel 的請求 token 沒有文件保證；
 * 所以路由在回應之前先呼叫 warmClaudeAuth()，在請求當下換好 Claude token 並快取。
 * 一輪最長 300 秒（maxDuration），Claude token 至少要剩 RENEW_BEFORE_S 才沿用。
 */

export type ClaudeAuthMode = "api_key" | "federation" | "none"

const API_BASE_URL = "https://api.anthropic.com"
/** 快取的 Claude token 剩不到這麼多秒，就在請求當下先換新的（一輪最多 300 秒）。 */
const RENEW_BEFORE_S = 6 * 60

export function claudeAuthMode(): ClaudeAuthMode {
  if (process.env.ANTHROPIC_API_KEY?.trim() || process.env.ANTHROPIC_AUTH_TOKEN?.trim()) return "api_key"
  if (process.env.ANTHROPIC_FEDERATION_RULE_ID?.trim() && process.env.ANTHROPIC_ORGANIZATION_ID?.trim()) return "federation"
  return "none"
}

export const CLAUDE_AUTH_LABEL: Record<ClaudeAuthMode, string> = {
  api_key: "API 金鑰",
  federation: "身份聯合（Vercel OIDC）",
  none: "未設定",
}

/* ---------- 身份聯合：換到的 Claude token 快取在這個伺服器實例 ---------- */

let cached: AccessToken | null = null
let pending: Promise<AccessToken> | null = null

const nowS = () => Math.floor(Date.now() / 1000)

function exchange(): Promise<AccessToken> {
  const provider = oidcFederationProvider({
    // Claude 只收 audience 是它的 API 的身份 token；請 Vercel 依這次請求重新簽一張。
    // issuer 的 jti 只能用一次，所以每次換都拿新的（skipCache）。
    identityTokenProvider: () => getVercelOidcToken({ audience: API_BASE_URL, skipCache: true }),
    federationRuleId: process.env.ANTHROPIC_FEDERATION_RULE_ID!.trim(),
    organizationId: process.env.ANTHROPIC_ORGANIZATION_ID!.trim(),
    serviceAccountId: process.env.ANTHROPIC_SERVICE_ACCOUNT_ID?.trim() || undefined,
    workspaceId: process.env.ANTHROPIC_WORKSPACE_ID?.trim() || undefined,
    baseURL: API_BASE_URL,
    fetch: globalThis.fetch,
  })
  pending ??= provider()
    .then((token) => {
      cached = token
      return token
    })
    .finally(() => {
      pending = null
    })
  return pending
}

function fresh(token: AccessToken | null, minSeconds: number): token is AccessToken {
  return !!token && (token.expiresAt == null || token.expiresAt - nowS() > minSeconds)
}

/** 交給 SDK 的 credentials：有夠新的就用快取，沒有才換（SDK 自己再包一層 TokenCache）。 */
const federationCredentials: AccessTokenProvider = async (opts) => {
  if (!opts?.forceRefresh && fresh(cached, 30)) return cached
  return exchange()
}

/**
 * 在請求當下（after() 之前）把 Claude token 換好。不是身份聯合、或快取還夠新就什麼都不做。
 * 失敗不丟出：這一輪照常開始，真的送出時會再換一次，錯誤記在那一則回答上。
 */
export async function warmClaudeAuth(): Promise<void> {
  if (claudeAuthMode() !== "federation" || fresh(cached, RENEW_BEFORE_S)) return
  try {
    await exchange()
  } catch (err) {
    console.error("[journal-ai] claude federation warm-up failed:", describeClaudeAuthError(err) ?? err)
  }
}

let client: Anthropic | null = null
let clientMode: ClaudeAuthMode | null = null

/** 同一個伺服器實例共用一個 client；SDK 重試 429、5xx 與連線錯誤（預設 2 次）。 */
export function claudeClient(): Anthropic {
  const mode = claudeAuthMode()
  if (client && clientMode === mode) return client
  client = mode === "federation" ? new Anthropic({ credentials: federationCredentials }) : new Anthropic()
  clientMode = mode
  return client
}

/** 登入失敗時給畫面與記錄用的一句話；不含任何 token。不是登入問題回傳 null。 */
export function describeClaudeAuthError(err: unknown): string | null {
  if (err instanceof WorkloadIdentityError) return `身份聯合換 token 失敗：${err.message.slice(0, 300)}`
  // @vercel/oidc 4.x 拿不到請求 token 時丟 VercelOidcTokenError（舊版叫 AccessTokenMissingError）
  if (err instanceof Error && (err.name === "VercelOidcTokenError" || err.name === "AccessTokenMissingError" || err.name === "RefreshAccessTokenFailedError")) {
    return "身份聯合：拿不到 Vercel OIDC token（這個 Vercel 專案的 OIDC Federation 有開嗎？）"
  }
  if (err instanceof Anthropic.AuthenticationError) {
    return claudeAuthMode() === "federation" ? "Claude 登入失敗（請檢查 Claude Console 的身份聯合規則與工作區）" : "Claude 登入失敗（請檢查 ANTHROPIC_API_KEY）"
  }
  if (err instanceof Anthropic.PermissionDeniedError) return "Claude 拒絕存取（服務帳號或工作區沒有權限）"
  return null
}
