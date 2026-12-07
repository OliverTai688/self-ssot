import { NextResponse, type NextRequest } from "next/server"

import { resolveYuanzhanSeat } from "@/lib/auth/yuanzhan-actor"
import { readOperatingDataSource } from "@/lib/config/operating-data-source"
import { readCapped } from "@/lib/http/read-capped"
import { requireUser } from "@/lib/services/auth.service"
import { DriveUnavailableError, exportReportPdf, REPORT_PDF_MAX_HTML, ReportPdfForbiddenError, ReportPdfInputError } from "@/lib/services/report-pdf.service"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

const noStore = { "Cache-Control": "private, no-store, max-age=0" }
const error = (status: number, code: string, message: string) => NextResponse.json({ error: message, code }, { status, headers: noStore })

/**
 * 對外報告雲端轉 PDF（第 43 輪 · RES-048 ART-6）：POST { host, id, html } → application/pdf（只回給這台瀏覽器下載）。
 * 只有負責人、只收已核准的報告；雲端不可用回 503 drive_unavailable，畫面退回瀏覽器列印並標示。
 */
export async function POST(request: NextRequest) {
  try {
    const user = await requireUser()
    const seat = resolveYuanzhanSeat(user.email)
    if (!seat) return error(403, "no_seat", "這個帳號沒有營運工作台席位。")
    if (readOperatingDataSource() !== "database") return error(503, "drive_unavailable", "預覽模式不連雲端。")
    const length = Number(request.headers.get("content-length") || 0)
    if (length > REPORT_PDF_MAX_HTML + 4096) return error(413, "too_large", "報告太大。")
    const buf = await readCapped(request, REPORT_PDF_MAX_HTML + 4096)
    if (buf === "too_large") return error(413, "too_large", "報告太大。")
    const raw = new TextDecoder().decode(buf)
    const body = (() => {
      try {
        return JSON.parse(raw) as Record<string, unknown>
      } catch {
        return null
      }
    })()
    if (!body || typeof body !== "object") return error(400, "invalid_input", "格式不對。")
    const out = await exportReportPdf({ user, seat }, { host: body.host, id: body.id, html: body.html })
    return new NextResponse(new Uint8Array(out.pdf), {
      status: 200,
      headers: {
        ...noStore,
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="report.pdf"; filename*=UTF-8''${encodeURIComponent(out.fileName)}`,
        "X-Temp-Trashed": out.trashed ? "1" : "0",
      },
    })
  } catch (err) {
    if (err instanceof Error && err.message === "Unauthorized") return error(401, "unauthenticated", "請先登入。")
    if (err instanceof ReportPdfForbiddenError) return error(403, "forbidden", err.message)
    if (err instanceof ReportPdfInputError) return error(400, "invalid_input", err.message)
    if (err instanceof DriveUnavailableError) return error(503, "drive_unavailable", "雲端轉檔不可用，改用瀏覽器列印。")
    console.error("[api/company/operating/reports/pdf] failed:", err)
    return error(500, "pdf_failed", "匯出失敗。")
  }
}
