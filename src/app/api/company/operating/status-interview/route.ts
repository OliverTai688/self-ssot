import { NextResponse, type NextRequest } from "next/server"

import { resolveYuanzhanSeat } from "@/lib/auth/yuanzhan-actor"
import { readOperatingDataSource } from "@/lib/config/operating-data-source"
import { requireUser } from "@/lib/services/auth.service"
import { OPERATING_WORKSPACE_SLUG } from "@/lib/services/operating-commands.service"
import { findOperatingWorkspaceId } from "@/lib/services/operating-store.service"
import {
  answerFollowup,
  answerQuestion,
  claimClientRef,
  decideObservation,
  getStatusInterviewView,
  liveStatusInterviewAi,
  ownSessionOrThrow,
  releaseClientRef,
  SitvError,
  skipSession,
  submitSession,
  type SitvActor,
} from "@/lib/services/status-interview.service"
import { gateJson, withViewerGate } from "@/lib/services/viewer-gate-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 60

const noStore = { "Cache-Control": "private, no-store, max-age=0" }
const fail = (status: number, code: string, error: string) => NextResponse.json({ ok: false, code, error }, { status, headers: noStore })

/**
 * 實況訪談（RES-048 ITV-2～5 · PLN-077 第 23 輪 · O-03、O-16 右側「實況」）。
 *
 * GET  → 本人的場次、回答、觀察；負責人另外拿到每個人「本人確認過」的觀察與實況 WIP。
 * POST → { action: answer | followup | skip | submit | decide, ... }，只能動自己的場次與觀察。
 *
 * 席位、資料庫模式、本人／負責人的判斷都在伺服器；畫面只是照著顯示。錯誤只回代碼與一句話，不帶別人的資料。
 */
async function actorOf(): Promise<SitvActor | NextResponse> {
  const user = await requireUser()
  const seat = resolveYuanzhanSeat(user.email)
  if (!seat) return fail(403, "no_seat", "這個帳號沒有營運工作台席位。")
  if (readOperatingDataSource() !== "database") return fail(403, "source_not_database", "這個環境是預覽模式，實況訪談沒有接上。")
  const workspaceId = await findOperatingWorkspaceId(OPERATING_WORKSPACE_SLUG)
  if (!workspaceId) return fail(404, "no_workspace", "找不到營運工作區。")
  return { seat: seat.actor, owner: seat.role === "owner", workspaceId, profileId: user.id }
}

function handle(error: unknown, where: string) {
  if (error instanceof SitvError) return fail(error.status, error.code, error.message)
  if (error instanceof Error && error.message === "Unauthorized") return fail(401, "unauthenticated", "請先登入。")
  console.error(`[api/company/operating/status-interview] ${where} failed:`, error instanceof Error ? error.message : error)
  return fail(500, "status_interview_failed", "實況訪談暫時無法使用，請稍後再試。")
}

export const GET = withViewerGate(async function GET() {
  try {
    const actor = await actorOf()
    if (actor instanceof NextResponse) return actor
    return gateJson("status-interview", await getStatusInterviewView(actor), { headers: noStore })
  } catch (error) {
    return handle(error, "GET")
  }
})

const str = (v: unknown) => (typeof v === "string" ? v : "")

export async function POST(request: NextRequest) {
  try {
    const actor = await actorOf()
    if (actor instanceof NextResponse) return actor
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body || typeof body !== "object") return fail(400, "bad_request", "格式不對。")
    const action = str(body.action)
    const sessionId = str(body.sessionId)
    const uuid = /^[0-9a-f-]{36}$/i
    if (["answer", "followup", "skip", "submit"].includes(action) && !uuid.test(sessionId)) return fail(404, "not_found", "找不到這一場訪談。")
    // clientRef：同一場次同一個只處理一次（網路重送、連點不重複呼叫模型）。只在場次動作上用；decide 本身冪等。
    const clientRef = str(body.clientRef).slice(0, 80)
    const sessionAction = ["answer", "followup", "skip", "submit"].includes(action)
    if (sessionAction && clientRef) {
      await ownSessionOrThrow(actor, sessionId)
      if (!(await claimClientRef(sessionId, clientRef))) return NextResponse.json({ ...(await getStatusInterviewView(actor)), replay: true }, { headers: noStore })
    }
    try {
      await act(actor, action, sessionId, body)
    } catch (error) {
      if (sessionAction && clientRef) await releaseClientRef(sessionId, clientRef)
      throw error
    }
    return NextResponse.json(await getStatusInterviewView(actor), { headers: noStore })
  } catch (error) {
    return handle(error, "POST")
  }
}

async function act(actor: SitvActor, action: string, sessionId: string, body: Record<string, unknown>) {
    const uuid = /^[0-9a-f-]{36}$/i
    const ai = liveStatusInterviewAi()
    if (action === "answer") await answerQuestion(actor, { sessionId, questionKey: str(body.questionKey), text: str(body.text) }, ai)
    else if (action === "followup") await answerFollowup(actor, { sessionId, questionKey: str(body.questionKey), text: str(body.text) }, ai)
    else if (action === "skip") await skipSession(actor, sessionId)
    else if (action === "submit") await submitSession(actor, sessionId, ai)
    else if (action === "decide") {
      const id = str(body.id)
      if (!uuid.test(id)) throw new SitvError("not_found", 404, "找不到這一筆觀察。")
      await decideObservation(actor, { id, action: str(body.decision), text: str(body.text) })
    } else throw new SitvError("bad_action", 400, "不支援的動作。")
}
