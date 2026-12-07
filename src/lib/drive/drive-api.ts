/**
 * Google Drive API v3 的最小用戶端（RES-043 GD-1）。
 *
 * 直接打 REST，不引入 `googleapis`（數十 MB、我們只用到 7 個端點）。
 * 同步服務只認 `DriveApi` 介面：正式環境用 `createGoogleDriveApi()`，驗證腳本用假的雲端樹，
 * 所以抓取、版本、刪除標記這些邏輯不用連 Google 也驗得到。
 *
 * `DriveApi` 只讀，同步服務只用它。GD-4 的重組另外用 `DriveOrganizerApi`（建資料夾、搬移、改名、讀權限），
 * 只有 `drive-reorg.service.ts` 拿得到，而且每一批都要 Owner 核准。永遠沒有刪除或改共用設定的方法。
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

/** 試跑時要知道的：這個帳號能不能搬它、現在在哪裡、內容是哪一版。 */
export type DriveAccess = {
  id: string
  name: string
  mimeType: string
  parents: string[]
  trashed: boolean
  version?: string
  md5Checksum?: string
  ownedByMe: boolean
  description?: string
  /** capabilities.canMoveItemWithinDrive；沒回傳時當作可以，交給實際呼叫判斷。 */
  canMove: boolean
  canRename: boolean
  canAddChildren: boolean
}

export type DrivePermission = {
  id: string
  type: "user" | "group" | "domain" | "anyone"
  role: string
  emailAddress?: string
  domain?: string
}

/** GD-4 重組用的寫入方法。刻意沒有 delete、trash、permissions.create／update。 */
export interface DriveOrganizerApi {
  getAccess(id: string): Promise<DriveAccess | null>
  listPermissions(id: string): Promise<DrivePermission[]>
  findChildFolder(parentId: string, name: string): Promise<string | null>
  createFolder(name: string, parentId: string): Promise<DriveFileMeta>
  moveItem(input: { id: string; addParent: string; removeParent: string; newName?: string | null }): Promise<DriveFileMeta>
  /** 只改名稱與說明欄（AI 命名）；appProperties 是只有本應用程式讀得到的私有欄位。 */
  renameItem(input: { id: string; name: string; description?: string; appProperties?: Record<string, string> }): Promise<DriveFileMeta>
  /**
   * 開一個可續傳上傳的工作階段，回傳上傳網址；瀏覽器直接把檔案 PUT 到這個網址（RES-047 D4）。
   * 帶 origin 才能讓瀏覽器跨來源上傳。網址本身就是授權，只交給發起上傳的那個人。
   */
  createUploadSession(input: { name: string; parentId: string; mimeType: string; size: number; origin: string }): Promise<string>
}

/**
 * 雲端轉 PDF（第 43 輪 · RES-048 ART-6 · Owner #67 Q4）：把核准版報告（HTML）上傳成連線帳號「我的雲端硬碟」裡的
 * 一份暫存 Google 文件（檔名前綴「[暫存·PDF匯出]」、不放進任何共用資料夾、不建任何權限＝不分享），匯出 PDF，
 * 再把暫存文件移到垃圾桶（不永久刪除；Google 30 天後自動清）。刻意沒有 delete／permissions。
 */
export interface DriveConvertApi {
  convertHtmlToPdf(input: { name: string; html: string }): Promise<{ pdf: Buffer; tempId: string; trashed: boolean }>
}

export const PDF_TEMP_PREFIX = "[暫存·PDF匯出]"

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
}): DriveApi & DriveOrganizerApi & DriveConvertApi {
  let cached: { accessToken: string; expiresAt: number } | null = null

  async function token(): Promise<string> {
    if (!cached || cached.expiresAt <= Date.now()) {
      cached = await refreshAccessToken(input, input.refreshToken)
    }
    return cached.accessToken
  }

  async function call(
    path: string,
    params: Record<string, string>,
    as: "json" | "bytes",
    init?: { method: "POST" | "PATCH"; body: unknown },
  ): Promise<unknown> {
    const url = API + path + "?" + new URLSearchParams(params).toString()
    for (let attempt = 0; ; attempt += 1) {
      const headers: Record<string, string> = { Authorization: "Bearer " + (await token()) }
      if (init) headers["Content-Type"] = "application/json"
      const response = await fetch(url, init ? { method: init.method, headers, body: JSON.stringify(init.body) } : { headers })
      if (response.ok) {
        return as === "json" ? response.json() : Buffer.from(await response.arrayBuffer())
      }
      // POST（建資料夾）不自動重試：第一次可能其實成功了，重試會多建一個同名資料夾。呼叫端先查再建。
      if (RETRYABLE.has(response.status) && attempt < 3 && init?.method !== "POST") {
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
  const quote = (value: string) => "'" + value.replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "'"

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

    /* ── GD-4 重組 ─────────────────────────────────────────────────── */
    async getAccess(id) {
      try {
        const body = (await call(
          "/files/" + encodeURIComponent(id),
          {
            ...shared,
            fields:
              "id,name,mimeType,parents,trashed,version,md5Checksum,ownedByMe,description,capabilities(canMoveItemWithinDrive,canRename,canAddChildren)",
          },
          "json",
        )) as DriveFileMeta & {
          ownedByMe?: boolean
          capabilities?: { canMoveItemWithinDrive?: boolean; canRename?: boolean; canAddChildren?: boolean }
        }
        return {
          id: body.id,
          name: body.name,
          mimeType: body.mimeType,
          parents: body.parents ?? [],
          trashed: Boolean(body.trashed),
          version: body.version,
          md5Checksum: body.md5Checksum,
          ownedByMe: Boolean(body.ownedByMe),
          description: (body as { description?: string }).description,
          canMove: body.capabilities?.canMoveItemWithinDrive !== false,
          canRename: body.capabilities?.canRename !== false,
          canAddChildren: body.capabilities?.canAddChildren !== false,
        }
      } catch (error) {
        if (error instanceof DriveApiError && error.status === 404) return null
        throw error
      }
    },
    async listPermissions(id) {
      const out: DrivePermission[] = []
      let pageToken: string | undefined
      do {
        const params: Record<string, string> = { ...shared, fields: "nextPageToken,permissions(id,type,role,emailAddress,domain)", pageSize: "100" }
        if (pageToken) params.pageToken = pageToken
        const body = (await call("/files/" + encodeURIComponent(id) + "/permissions", params, "json")) as {
          permissions?: DrivePermission[]
          nextPageToken?: string
        }
        out.push(...(body.permissions ?? []))
        pageToken = body.nextPageToken
      } while (pageToken)
      return out
    },
    async findChildFolder(parentId, name) {
      const body = (await call(
        "/files",
        {
          ...shared,
          includeItemsFromAllDrives: "true",
          q: `${quote(parentId)} in parents and name = ${quote(name)} and mimeType = '${FOLDER_MIME}' and trashed = false`,
          fields: "files(id)",
          pageSize: "10",
        },
        "json",
      )) as { files?: { id: string }[] }
      return body.files?.[0]?.id ?? null
    },
    async createFolder(name, parentId) {
      return (await call("/files", { ...shared, fields: FILE_FIELDS }, "json", {
        method: "POST",
        body: { name, mimeType: FOLDER_MIME, parents: [parentId] },
      })) as DriveFileMeta
    },
    async createUploadSession(input) {
      const url = "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=" + encodeURIComponent(FILE_FIELDS)
      const response = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + (await token()),
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Type": input.mimeType || "application/octet-stream",
          "X-Upload-Content-Length": String(input.size),
          Origin: input.origin,
        },
        body: JSON.stringify({ name: input.name, parents: [input.parentId] }),
      })
      const location = response.headers.get("location")
      if (!response.ok || !location) {
        const body = (await response.json().catch(() => ({}))) as { error?: { errors?: { reason?: string }[] } }
        throw new DriveApiError(response.status, body.error?.errors?.[0]?.reason ?? "upload_session_failed")
      }
      return location
    },
    async renameItem(input) {
      const body: Record<string, unknown> = { name: input.name }
      if (input.description !== undefined) body.description = input.description
      if (input.appProperties) body.appProperties = input.appProperties
      return (await call("/files/" + encodeURIComponent(input.id), { ...shared, fields: FILE_FIELDS }, "json", { method: "PATCH", body })) as DriveFileMeta
    },
    async convertHtmlToPdf(input) {
      const boundary = "yz-" + Math.random().toString(36).slice(2)
      const meta = JSON.stringify({ name: (PDF_TEMP_PREFIX + " " + input.name).slice(0, 200), mimeType: "application/vnd.google-apps.document" })
      const body = Buffer.concat([
        Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: text/html; charset=UTF-8\r\n\r\n`, "utf8"),
        Buffer.from(input.html, "utf8"),
        Buffer.from(`\r\n--${boundary}--`, "utf8"),
      ])
      // 不帶 parents：建在連線帳號自己的「我的雲端硬碟」；不重試（第一次可能其實成功了，重試會多一份暫存）
      const created = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id", {
        method: "POST",
        headers: { Authorization: "Bearer " + (await token()), "Content-Type": `multipart/related; boundary=${boundary}` },
        body,
      })
      if (!created.ok) {
        const err = (await created.json().catch(() => ({}))) as { error?: { errors?: { reason?: string }[] } }
        throw new DriveApiError(created.status, err.error?.errors?.[0]?.reason ?? "convert_upload_failed")
      }
      const tempId = ((await created.json()) as { id?: string }).id ?? ""
      if (!tempId) throw new DriveApiError(502, "convert_no_id")
      // 匯出成功與否都把暫存移到垃圾桶；移不動就回報 trashed=false，畫面註明留下一份暫存
      const trash = () =>
        call("/files/" + encodeURIComponent(tempId), { fields: "id,trashed" }, "json", { method: "PATCH", body: { trashed: true } })
          .then(() => true)
          .catch(() => false)
      let pdf: Buffer
      try {
        pdf = (await call("/files/" + encodeURIComponent(tempId) + "/export", { mimeType: "application/pdf" }, "bytes")) as Buffer
      } catch (error) {
        await trash()
        throw error
      }
      return { pdf, tempId, trashed: await trash() }
    },
    async moveItem(input) {
      return (await call(
        "/files/" + encodeURIComponent(input.id),
        { ...shared, addParents: input.addParent, removeParents: input.removeParent, fields: FILE_FIELDS },
        "json",
        { method: "PATCH", body: input.newName ? { name: input.newName } : {} },
      )) as DriveFileMeta
    },
  }
}
