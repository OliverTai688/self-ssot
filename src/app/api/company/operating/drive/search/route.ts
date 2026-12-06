import { NextResponse, type NextRequest } from "next/server"

import { resolveYuanzhanSeat } from "@/lib/auth/yuanzhan-actor"
import { readOperatingDataSource } from "@/lib/config/operating-data-source"
import { requireUser } from "@/lib/services/auth.service"
import { OPERATING_WORKSPACE_SLUG } from "@/lib/services/operating-commands.service"
import { findOperatingWorkspaceId } from "@/lib/services/operating-store.service"
import { searchProjectLibrary } from "@/lib/services/project-library-search.service"
import { normalizeLibraryQuery } from "@/lib/ui-data/yuanzhan/library-search"
import { gateJson, withViewerGate } from "@/lib/services/viewer-gate-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

const noStore = { "Cache-Control": "private, no-store, max-age=0" }
const fail = (status: number, code: string, error: string) => NextResponse.json({ error, code }, { status, headers: noStore })

/**
 * 文件庫跨專案全文搜尋（P-05）。
 *
 *   GET ?q=<字串>&offset=<n>  → { q, hits:[{ id, name, original, kind, projectId, origin, field, snippet }], total, next }（next＝下一頁的 offset，沒有就是 null）
 *
 * 順序與其他營運路由相同：登入 → 席位 → 資料來源 → 工作區。工作區一律伺服器解析，不收前端指定。
 * 結果先過 canSeeAsset 那一條（project-library-search.service.ts）；看不到的檔不出現在結果、片段或 total 裡。
 * 錯誤訊息不帶查詢字串與檔名。
 */
export const GET = withViewerGate(async function GET(request: NextRequest) {
  try {
    const user = await requireUser()
    const seat = resolveYuanzhanSeat(user.email)
    if (!seat) return fail(403, "no_seat", "這個帳號沒有營運工作台席位。")
    if (readOperatingDataSource() !== "database") return fail(403, "source_not_database", "這個環境是預覽模式，搜尋在瀏覽器裡做。")
    const url = new URL(request.url)
    if (url.searchParams.has("workspaceId")) return fail(400, "workspace_id_not_accepted", "workspaceId 由伺服器解析，不接受前端指定。")
    const q = normalizeLibraryQuery(url.searchParams.get("q"))
    if (q.length < 1) return gateJson("drive", { q: "", hits: [], total: 0, next: null }, { headers: noStore })
    const workspaceId = await findOperatingWorkspaceId(OPERATING_WORKSPACE_SLUG)
    if (!workspaceId) return fail(404, "no_workspace", "找不到營運工作區。")
    const offset = Number(url.searchParams.get("offset") || 0)
    return gateJson("drive", await searchProjectLibrary({ workspaceId, profileId: user.id, q, offset }), { headers: noStore })
  } catch (error) {
    if (error instanceof Error && error.message === "Unauthorized") return fail(401, "unauthenticated", "請先登入。")
    console.error("[api/company/operating/drive/search] GET failed:", error)
    return fail(500, "search_failed", "搜尋失敗，請再試一次。")
  }
})
