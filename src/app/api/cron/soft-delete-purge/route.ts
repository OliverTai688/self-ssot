import { timingSafeEqual } from "node:crypto"

import { NextResponse, type NextRequest } from "next/server"

import { runSoftDeletePurge } from "@/lib/services/soft-delete-purge.service"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 300

/**
 * 30 天清除排程（第 40 輪 Owner #57）。排程帶 `Authorization: Bearer <CRON_SECRET>`；沒有 CRON_SECRET 一律拒絕。
 * 預設只計數（dry-run）：真的硬刪要 PERSONAL_OS_SOFT_DELETE_HARD_PURGE=1（Owner 另行開啟）。封存類永遠不刪。
 * 回應只有 model 名稱與數字。
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret) return NextResponse.json({ error: "not_configured" }, { status: 503 })
  const given = Buffer.from(request.headers.get("authorization") ?? "")
  const want = Buffer.from(`Bearer ${secret}`)
  if (given.length !== want.length || !timingSafeEqual(given, want)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }
  try {
    const report = await runSoftDeletePurge()
    console.log("[cron/soft-delete-purge]", JSON.stringify(report.totals), report.hardPurgeEnabled ? "apply" : "dry-run")
    return NextResponse.json({ report })
  } catch (error) {
    console.error("[cron/soft-delete-purge] failed:", error instanceof Error ? error.message : "unknown")
    return NextResponse.json({ error: "purge_failed" }, { status: 500 })
  }
}
