import { NextResponse, type NextRequest } from "next/server"

import { resolveYuanzhanSeat } from "@/lib/auth/yuanzhan-actor"
import { readOperatingDataSource } from "@/lib/config/operating-data-source"
import { requireUser } from "@/lib/services/auth.service"
import {
  ArtifactForbiddenError,
  ArtifactInputError,
  ArtifactStateError,
  ForbiddenChangeError,
  PeriodClosedError,
  generateArtifact,
  parseTarget,
  uploadArtifactFinal,
  type ArtifactActor,
} from "@/lib/services/operating-artifacts.service"
import { ARTIFACT_MAX_BYTES } from "@/lib/finance/artifact-docx"
import { readCapped } from "@/lib/http/read-capped"
import { AiBudgetError } from "@/lib/services/operating-ai.service"
import { gateFile, withViewerGate } from "@/lib/services/viewer-gate-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

const noStore = { "Cache-Control": "private, no-store, max-age=0" }

function errorResponse(status: number, code: string, error: string) {
  return NextResponse.json({ error, code }, { status, headers: noStore })
}

/**
 * 確認文件（RES-048 ART-2、ART-3；PLN-077 第 15 輪）。
 *
 *   GET  ?kind=bonus|budget|quote|acceptance&project=PRJ-…&seat=lily&item=MS-…&period=2026-09[&ref=BS-…]  → 系統預設範本的 Word（已填好知道的數字）
 *   POST multipart：file（.docx）、kind、project、seat、item、period、ref?、clientRef  → 上傳定稿並讀回欄位
 *   定稿原檔下載在 ./file（第 43 輪）。
 *
 * 逐欄確認不在這裡：走命令管線（commit → /api/company/operating/commands 的 facts 集合）。
 * 只有負責人；成員與預覽模式一律拒絕（第二道：畫面本來就沒有入口）。
 */
async function resolveActor(): Promise<ArtifactActor | NextResponse> {
  const user = await requireUser()
  const seat = resolveYuanzhanSeat(user.email)
  if (!seat) return errorResponse(403, "no_seat", "這個帳號沒有營運工作台席位。")
  if (readOperatingDataSource() !== "database") return errorResponse(403, "source_not_database", "這個環境是預覽模式，不接受確認文件。")
  return { user, seat }
}

function handleError(scope: string, error: unknown) {
  if (error instanceof Error && error.message === "Unauthorized") return errorResponse(401, "unauthenticated", "請先登入。")
  if (error instanceof ArtifactForbiddenError || error instanceof ForbiddenChangeError) return errorResponse(403, "forbidden", error.message)
  if (error instanceof ArtifactInputError) return errorResponse(400, "invalid_input", error.message)
  if (error instanceof PeriodClosedError) return errorResponse(409, "period_closed", error.message)
  if (error instanceof ArtifactStateError) return errorResponse(409, "bad_state", error.message)
  if (error instanceof AiBudgetError) return errorResponse(429, "ai_budget", error.message)
  console.error("[api/company/operating/artifacts] " + scope + " failed:", error)
  return errorResponse(500, scope + "_failed", "操作失敗。")
}

export const GET = withViewerGate(async function GET(request: NextRequest) {
  try {
    const actor = await resolveActor()
    if (actor instanceof NextResponse) return actor
    const q = Object.fromEntries(request.nextUrl.searchParams.entries())
    const { fileName, bytes } = await generateArtifact(actor, q)
    return gateFile("artifact", new Uint8Array(bytes), {
      status: 200,
      headers: {
        ...noStore,
        "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="artifact.docx"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      },
    })
  } catch (error) {
    return handleError("generate", error)
  }
})

export async function POST(request: NextRequest) {
  try {
    const actor = await resolveActor()
    if (actor instanceof NextResponse) return actor
    const length = Number(request.headers.get("content-length") || 0)
    if (length > ARTIFACT_MAX_BYTES + 64 * 1024) return errorResponse(413, "too_large", "檔案太大（上限 2 MB）。")
    // 第 15 輪 carry：沒有 content-length（chunked）的請求也不整包進記憶體——邊讀邊數，超過上限立刻停
    const body = await readCapped(request, ARTIFACT_MAX_BYTES + 64 * 1024)
    if (body === "too_large") return errorResponse(413, "too_large", "檔案太大（上限 2 MB）。")
    const form = await new Response(body, { headers: { "content-type": request.headers.get("content-type") ?? "" } }).formData().catch(() => null)
    if (!form) return errorResponse(400, "invalid_input", "要用表單上傳檔案。")
    const file = form.get("file")
    if (!file || typeof file === "string") return errorResponse(400, "invalid_input", "缺少檔案。")
    if (file.size > ARTIFACT_MAX_BYTES) return errorResponse(413, "too_large", "檔案太大（上限 2 MB）。")
    const field = (k: string) => {
      const v = form.get(k)
      return typeof v === "string" ? v : undefined
    }
    const target = parseTarget({ kind: field("kind"), project: field("project"), seat: field("seat"), item: field("item"), period: field("period"), ref: field("ref") })
    const bytes = Buffer.from(await file.arrayBuffer())
    const out = await uploadArtifactFinal(actor, { target, fileName: file.name, bytes, clientRef: field("clientRef") ?? "" })
    return NextResponse.json(out, { headers: noStore })
  } catch (error) {
    return handleError("upload", error)
  }
}
