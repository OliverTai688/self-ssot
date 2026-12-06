import { timingSafeEqual } from "node:crypto"

import { NextResponse, type NextRequest } from "next/server"

import { runStatusInterviewMaintenance } from "@/lib/services/status-interview.service"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 60

/**
 * 實況訪談的關窗與封存（RES-048 ITV-6 · Owner 2026-12-06：原文一直保留，90 天後進入封存、不刪）。
 * 每小時：過了關窗時間還沒作答的場次改成 expired（不追討）；建立滿 90 天的回答標 archived_at；
 * 關窗滿 90 天的場次標 archived_at。只改狀態與封存時間，沒有任何刪除。
 * 由排程呼叫，帶 `Authorization: Bearer <CRON_SECRET>`；沒有 CRON_SECRET 一律拒絕。
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret) return NextResponse.json({ error: "not_configured" }, { status: 503 })
  const given = Buffer.from(request.headers.get("authorization") ?? "")
  const want = Buffer.from(`Bearer ${secret}`)
  if (given.length !== want.length || !timingSafeEqual(given, want)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }
  const report = await runStatusInterviewMaintenance()
  console.log("[cron/status-interview]", JSON.stringify(report))
  return NextResponse.json({ report })
}
