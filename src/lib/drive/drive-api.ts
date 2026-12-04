/**
 * Google Drive API v3 的最小用戶端（RES-043 GD-1）。
 *
 * 直接打 REST，不引入 `googleapis`（數十 MB、我們只用到 7 個端點）。
 * 同步服務只認 `DriveApi` 介面：正式環境用 `createGoogleDriveApi()`，驗證腳本用假的雲端樹，
 * 所以抓取、版本、刪除標記這些邏輯不用連 Google 也驗得到。
 *
 * 這一層**只讀**：GD-1 不寫雲端。改名、搬移在 GD-4 才會加，而且要經過人核准。
 */

export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive"
export const FOLDER_MIME = "application/vnd.google-apps.folder"

const API = "https://www.googleapis.com/drive/v3"
const TOKEN_URL = "https://oauth2.googleapis.com/token"
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"

export const FILE_FIELDS =
  "id,name,mimeType,parents,trashed,version,md5Checksum,size,modifiedTime,webViewLink,owners(emailAddress)"

export type DriveFileMeta = {
  id: string
  name: string
  mimeType: string
  parents?: string[]
  trashed?: boolean
  version?: string
  md5Checksum?: string
  size?: string
  modifiedTime?: string
  webViewLink?: string
  owners?: { emailAddress?: string }[]
}

export type DriveChange = {
  fileId: string
  removed?: boolean
  file?: DriveFileMeta
}

export type DriveChangesPage = {
  changes: DriveChange[]
  nextPageToken?: string
  newStartPageToken?: string
}

export interface DriveApi {
  about(): Promise<{ emailAddress: string }>
  getFile(fileId: string): Promise<DriveFileMeta | null>
  listChildren(folderId: string): Promise<DriveFileMeta[]>
  download(fileId: string): Promise<Buffer>
  exportFile(fileId: string, mimeType: string): Promise<Buffer>
  getStartPageToken(): Promise<string>
  listChanges(pageToken: string): Promise<DriveChangesPage>
}

export class DriveApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly reason: string,
    message?: string,
  ) {
    super(message ?? `drive_api_${status}_${reason}`)
    this.name = "DriveApiError"
  }
}

/* ------------------------------------------------------------------ */
/* OAuth                                                               */
/* ------------------------------------------------------------------ */

export type DriveOAuthConfig = {
  clientId: string
  clientSecret: string
  redirectUri: string
}

/**
 * `access_type=offline` 才拿得到 refresh token；`prompt=consent` 讓重新連線時一定再發一次 ——
 * 否則 Google 只在第一次同意時給 refresh token，重連會拿到一個存不了的空值。
 */
export function buildDriveAuthUrl(input: { clientId: string; redirectUri: string; state: string; loginHint?: string }): string {
  const params = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: "code",
    scope: DRIVE_SCOPE,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state: input.state,
  })
  if (input.loginHint) params.set("login_hint", input.loginHint)
  return AUTH_URL + "?" + params.toString()
}

export async function exchangeDriveAuthCode(
  config: DriveOAuthConfig,
  code: string,
): Promise<{ refreshToken: string; accessToken: string; scope: string }> {
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
      grant_type: "authorization_code",
    }),
  })
  const body = (await response.json().catch(() => ({}))) as Record<string, string>
  if (!response.ok) throw new DriveApiError(response.status, body.error ?? "token_exchange_failed")
  if (!body.refresh_token) throw new DriveApiError(400, "no_refresh_token")
  return { refreshToken: body.refresh_token, accessToken: body.access_token, scope: body.scope ?? "" }
}

async function refreshAccessToken(
  config: Pick<DriveOAuthConfig, "clientId" | "clientSecret">,
  refreshToken: string,
): Promise<{ accessToken: string; expiresAt: number }> {
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      grant_type: "refresh_token",
    }),
  })
  const body = (await response.json().catch(() => ({}))) as Record<string, string | number>
  if (!response.ok) {
    // invalid_grant＝token 被撤銷或過期（例如測試狀態的 7 天上限）。呼叫端據此把連線標成 error。
    throw new DriveApiError(response.status, String(body.error ?? "refresh_failed"))
  }
  const expiresIn = Number(body.expires_in ?? 3600)
  return { accessToken: String(body.access_token), expiresAt: Date.now() + (expiresIn - 60) * 1000 }
}

/* ------------------------------------------------------------------ */
/* REST 用戶端                                                          */
/* ------------------------------------------------------------------ */

const RETRYABLE = new Set([429, 500, 502, 503, 504])

export function createGoogleDriveApi(input: {
  clientId: string
  clientSecret: string
  refreshToken: string
}): DriveApi {
  let cached: { accessToken: string; expiresAt: number } | null = null

  async function token(): Promise<string> {
    if (!cached || cached.expiresAt <= Date.now()) {
      cached = await refreshAccessToken(input, input.refreshToken)
    }
    return cached.accessToken
  }

  async function call(path: string, params: Record<string, string>, as: "json" | "bytes"): Promise<unknown> {
    const url = API + path + "?" + new URLSearchParams(params).toString()
    for (let attempt = 0; ; attempt += 1) {
      const response = await fetch(url, { headers: { Authorization: "Bearer " + (await token()) } })
      if (response.ok) {
        return as === "json" ? response.json() : Buffer.from(await response.arrayBuffer())
      }
      if (RETRYABLE.has(response.status) && attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt))
        continue
      }
      const body = (await response.json().catch(() => ({}))) as {
        error?: { errors?: { reason?: string }[]; status?: string }
      }
      const reason = body.error?.errors?.[0]?.reason ?? body.error?.status ?? "http_" + response.status
      throw new DriveApiError(response.status, reason)
    }
  }

  const shared = { supportsAllDrives: "true" }

  return {
    async about() {
      const body = (await call("/about", { fields: "user(emailAddress)" }, "json")) as {
        user?: { emailAddress?: string }
      }
      return { emailAddress: body.user?.emailAddress ?? "" }
    },
    async getFile(fileId) {
      try {
        return (await call("/files/" + encodeURIComponent(fileId), { ...shared, fields: FILE_FIELDS }, "json")) as DriveFileMeta
      } catch (error) {
        if (error instanceof DriveApiError && error.status === 404) return null
        throw error
      }
    },
    async listChildren(folderId) {
      const out: DriveFileMeta[] = []
      let pageToken: string | undefined
      do {
        const params: Record<string, string> = {
          ...shared,
          includeItemsFromAllDrives: "true",
          q: `'${folderId.replace(/'/g, "\\'")}' in parents and trashed = false`,
          fields: `nextPageToken,files(${FILE_FIELDS})`,
          pageSize: "1000",
        }
        if (pageToken) params.pageToken = pageToken
        const body = (await call("/files", params, "json")) as { files?: DriveFileMeta[]; nextPageToken?: string }
        out.push(...(body.files ?? []))
        pageToken = body.nextPageToken
      } while (pageToken)
      return out
    },
    async download(fileId) {
      return (await call("/files/" + encodeURIComponent(fileId), { ...shared, alt: "media" }, "bytes")) as Buffer
    },
    async exportFile(fileId, mimeType) {
      return (await call("/files/" + encodeURIComponent(fileId) + "/export", { mimeType }, "bytes")) as Buffer
    },
    async getStartPageToken() {
      const body = (await call("/changes/startPageToken", shared, "json")) as { startPageToken: string }
      return body.startPageToken
    },
    async listChanges(pageToken) {
      return (await call(
        "/changes",
        {
          ...shared,
          pageToken,
          includeItemsFromAllDrives: "true",
          includeRemoved: "true",
          restrictToMyDrive: "false",
          spaces: "drive",
          pageSize: "1000",
          fields: `nextPageToken,newStartPageToken,changes(fileId,removed,file(${FILE_FIELDS}))`,
        },
        "json",
      )) as DriveChangesPage
    },
  }
}
