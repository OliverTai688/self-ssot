import { timingSafeEqual } from "node:crypto"

import { NextResponse, type NextRequest } from "next/server"

import { interviewClientFromEnv } from "@/lib/ai/tool-library/toolsets/interview"
import { redactWithdrawnInterviews } from "@/lib/services/interview-redaction.service"
import { loadYuanzhanSeatSnapshot } from "@/lib/services/yuanzhan-seat.service"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 120

/**
 * 訪談撤回同步（RES-042 TL-7）：每小時把存下來的公司 AI 對話裡、已撤回或要求刪除的訪談內容拿掉。
 * 由排程呼叫，帶 `Authorization: Bearer <CRON_SECRET>`；沒有 CRON_SECRET 一律拒絕。
 * 沒接上訪談 AI（或只是示範資料）就什麼都不做：示範資料不會撤回。
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret) return NextResponse.json({ error: "not_configured" }, { status: 503 })
  const given = Buffer.from(request.headers.get("authorization") ?? "")
  const want = Buffer.from(`Bearer ${secret}`)
  if (given.length !== want.length || !timingSafeEqual(given, want)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }
  // 第 32 輪：席位改由資料表管。這條路不經過 resolveCurrentUser，過了密鑰檢查才把席位表讀進快取，
  // 否則同步的 getYuanzhanSeats() 會當作沒有席位（收緊）。
  await loadYuanzhanSeatSnapshot()

  const client = interviewClientFromEnv()
  if (!client || client.mode !== "live") return NextResponse.json({ skipped: "interview_ai_not_connected" })

  const report = await redactWithdrawnInterviews(client)
  console.log("[cron/interview-redact]", JSON.stringify(report))
  return NextResponse.json({ report }, { status: report.statusErrors ? 502 : 200 })
}
