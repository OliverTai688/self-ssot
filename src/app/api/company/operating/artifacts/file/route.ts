import { NextResponse, type NextRequest } from "next/server"

import { resolveYuanzhanSeat } from "@/lib/auth/yuanzhan-actor"
import { readOperatingDataSource } from "@/lib/config/operating-data-source"
import { requireUser } from "@/lib/services/auth.service"
import { ArtifactNotFoundError, ArtifactStateError, readArtifactOriginal, readArtifactSeal } from "@/lib/services/operating-artifacts.service"
import { DOCX_MIME } from "@/lib/services/artifact-vault"
import { gateFile, withViewerGate } from "@/lib/services/viewer-gate-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

const noStore = { "Cache-Control": "private, no-store, max-age=0" }
const error = (status: number, code: string, message: string) => NextResponse.json({ error: message, code }, { status, headers: noStore })

/**
 * 確認文件的定稿原檔（第 43 輪 · RES-048 ART-2 carry）：GET ?ref=BS-2026-09-001[&v=2]
 * 定稿封存（26k · Owner #89）：GET ?ref=…&seal=<sha256>——狀態紀錄裡那一筆「已確認」封進保險庫的檔，只給負責人。
 *
 * 權限同確認文件：負責人每一版都能下載；成員只能下載自己獎金確認值指向的那一份、那一版。
 * 其他一律 404（不透露有沒有這份文件）；預覽模式不提供。
 */
export const GET = withViewerGate(async function GET(request: NextRequest) {
  try {
    const user = await requireUser()
    const seat = resolveYuanzhanSeat(user.email)
    if (!seat) return error(403, "no_seat", "這個帳號沒有營運工作台席位。")
    if (readOperatingDataSource() !== "database") return error(403, "source_not_database", "這個環境是預覽模式，沒有定稿原檔。")
    const ref = request.nextUrl.searchParams.get("ref") ?? ""
    const vRaw = request.nextUrl.searchParams.get("v")
    const v = vRaw && /^\d{1,4}$/.test(vRaw) ? Number(vRaw) : null
    // 定稿封存（26k · Owner #89）：?ref=&seal=<sha256> 只給負責人
    const sealSha = request.nextUrl.searchParams.get("seal")
    const { fileName, bytes } = sealSha ? await readArtifactSeal({ user, seat }, { ref, sha: sealSha }) : await readArtifactOriginal({ user, seat }, { ref, v })
    return gateFile("artifact.file", new Uint8Array(bytes), {
      status: 200,
      headers: {
        ...noStore,
        "Content-Type": DOCX_MIME,
        "Content-Disposition": `attachment; filename="artifact.docx"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      },
    })
  } catch (err) {
    if (err instanceof Error && err.message === "Unauthorized") return error(401, "unauthenticated", "請先登入。")
    if (err instanceof ArtifactNotFoundError) return error(404, "not_found", "找不到這份文件。")
    if (err instanceof ArtifactStateError) return error(409, "bad_state", err.message)
    console.error("[api/company/operating/artifacts/file] failed:", err)
    return error(500, "file_failed", "讀取失敗。")
  }
})
