import { timingSafeEqual } from "node:crypto"

import { NextResponse, type NextRequest } from "next/server"

import { liveDailyNotesGenerator, runDailyNotes } from "@/lib/services/ai-daily-notes.service"
import { loadYuanzhanSeatSnapshot } from "@/lib/services/yuanzhan-seat.service"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 300

/**
 * AI 每日備註（PLN-077 第 31 輪 · Owner #45）：每天凌晨（台灣 04:00）讀前一天的圓展空間日誌，
 * 在相關的專案、工作、里程碑寫「待確認」AI 備註。由排程呼叫，帶 `Authorization: Bearer <CRON_SECRET>`；
 * 沒有 CRON_SECRET 一律拒絕。沒接上 Claude（或 JOURNAL_AI_PROVIDER=mock）就不跑：不寫規則版的假 AI 備註。
 * 每日上限 US$1、算進公司 AI 月預算、負責人可在組織設定（ai.dailyNotes）關閉 —— 都在 ai-daily-notes.service.ts。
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
  const generator = liveDailyNotesGenerator()
  if (!generator) return NextResponse.json({ skipped: "ai_not_connected" })
  const report = await runDailyNotes({ generator })
  console.log("[cron/ai-notes]", JSON.stringify(report))
  return NextResponse.json({ report }, { status: report.status === "error" ? 500 : 200 })
}
