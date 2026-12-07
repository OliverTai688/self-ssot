import { NextResponse, type NextRequest } from "next/server"

import { resolveYuanzhanSeat } from "@/lib/auth/yuanzhan-actor"
import { readOperatingDataSource } from "@/lib/config/operating-data-source"
import { requireUser } from "@/lib/services/auth.service"
import { OPERATING_WORKSPACE_SLUG } from "@/lib/services/operating-commands.service"
import {
  finishUpload,
  listMedia,
  MediaError,
  mediaUrl,
  removeMedia,
  restoreMedia,
  startUpload,
  type MediaActor,
  type MediaStorage,
  type MediaTarget,
} from "@/lib/services/operating-media.service"
import { findOperatingWorkspaceId } from "@/lib/services/operating-store.service"
import { gateJson, withViewerGate } from "@/lib/services/viewer-gate-route"
import { liveMediaStorage } from "@/lib/operating-media/live-storage"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

const noStore = { "Cache-Control": "private, no-store, max-age=0" }
const fail = (status: number, code: string, error: string) => NextResponse.json({ ok: false, code, error }, { status, headers: noStore })

/**
 * 節奏紀錄與活動的錄音（第 44 輪 · F 線 · Owner 2026-12-07 #68）。
 *
 * GET  ?target=session&rhythm=<節奏編號>&date=YYYY-MM-DD｜?target=occasion&occasion=<活動編號> → 這裡看得到的錄音清單
 * GET  ?id=<錄音 id>[&download=1] → 5 分鐘的播放（或下載）網址；每次查權限
 * POST { action: upload, target, name, bytes, contentType } → 建一列＋15 分鐘的上傳網址（只收音訊、200 MB）
 * POST { action: finish | remove | restore, id }
 *
 * 席位、資料庫模式、參與者判斷都在伺服器；看不到的一律 404，不帶檔名。不做逐字稿、AI 不讀音檔。
 */
const liveStorage: MediaStorage = liveMediaStorage

async function actorOf(): Promise<MediaActor | NextResponse> {
  const user = await requireUser()
  const seat = resolveYuanzhanSeat(user.email)
  if (!seat) return fail(403, "no_seat", "這個帳號沒有營運工作台席位。")
  if (readOperatingDataSource() !== "database") return fail(403, "source_not_database", "這個環境是預覽模式，錄音不會上傳。")
  const workspaceId = await findOperatingWorkspaceId(OPERATING_WORKSPACE_SLUG)
  if (!workspaceId) return fail(404, "no_workspace", "找不到營運工作區。")
  return { workspaceId, profileId: user.id, seat: seat.actor, owner: seat.role === "owner" }
}

function handle(error: unknown, where: string) {
  if (error instanceof MediaError) return fail(error.status, error.code, error.message)
  if (error instanceof Error && error.message === "Unauthorized") return fail(401, "unauthenticated", "請先登入。")
  console.error(`[api/company/operating/media] ${where} failed:`, error instanceof Error ? error.message : error)
  return fail(500, "media_failed", "錄音暫時無法使用，請稍後再試。")
}

const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 200) : "")
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function targetOf(raw: Record<string, unknown>): MediaTarget | null {
  if (raw.target === "session") return { type: "session", rhythmRef: str(raw.rhythm), date: str(raw.date) }
  if (raw.target === "occasion") return { type: "occasion", occasionRef: str(raw.occasion) }
  return null
}

export const GET = withViewerGate(async function GET(request: NextRequest) {
  try {
    const actor = await actorOf()
    if (actor instanceof NextResponse) return actor
    const q = request.nextUrl.searchParams
    const id = q.get("id") ?? ""
    if (id) {
      if (!uuid.test(id)) return fail(404, "not_found", "找不到這一筆錄音。")
      return gateJson("media", await mediaUrl(actor, id, q.get("download") === "1", liveStorage), { headers: noStore })
    }
    const target = targetOf(Object.fromEntries(q.entries()))
    if (!target) return fail(400, "bad_target", "要指定是哪一次或哪個活動。")
    return gateJson("media", await listMedia(actor, target), { headers: noStore })
  } catch (error) {
    return handle(error, "GET")
  }
})

export async function POST(request: NextRequest) {
  try {
    const actor = await actorOf()
    if (actor instanceof NextResponse) return actor
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body || typeof body !== "object") return fail(400, "bad_request", "格式不對。")
    const action = str(body.action)
    if (action === "upload") {
      const target = targetOf((body.target && typeof body.target === "object" ? body.target : {}) as Record<string, unknown>)
      if (!target) return fail(400, "bad_target", "要指定是哪一次或哪個活動。")
      return NextResponse.json(await startUpload(actor, target, { name: body.name, bytes: body.bytes, mimeType: body.contentType }, liveStorage), { headers: noStore })
    }
    const id = str(body.id)
    if (!uuid.test(id)) return fail(404, "not_found", "找不到這一筆錄音。")
    if (action === "finish") return NextResponse.json(await finishUpload(actor, id, liveStorage), { headers: noStore })
    if (action === "remove") {
      await removeMedia(actor, id)
      return NextResponse.json({ ok: true }, { headers: noStore })
    }
    if (action === "restore") {
      await restoreMedia(actor, id)
      return NextResponse.json({ ok: true }, { headers: noStore })
    }
    return fail(400, "bad_action", "不支援的動作。")
  } catch (error) {
    return handle(error, "POST")
  }
}
