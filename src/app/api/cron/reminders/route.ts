import { timingSafeEqual } from "node:crypto"

import { NextResponse, type NextRequest } from "next/server"

import { reminderPushConfig } from "@/lib/services/operating-reminder-plan"
import { dispatchDueReminders } from "@/lib/services/operating-reminders.service"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 60

/**
 * 到時間的提醒（新版介面 S-04）。由排程呼叫，帶 `Authorization: Bearer <CRON_SECRET>`；沒有 CRON_SECRET 一律拒絕。
 * LINE 私訊預設關閉：沒設 PERSONAL_OS_REMINDER_LINE_PUSH=on 時只把到時間的提醒改成站內通知，不會呼叫 LINE。
 * 這支路由還沒有加進 vercel.json 的排程；要開始送，由 Owner 加排程並打開開關。
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret) return NextResponse.json({ error: "not_configured" }, { status: 503 })
  const given = Buffer.from(request.headers.get("authorization") ?? "")
  const want = Buffer.from(`Bearer ${secret}`)
  if (given.length !== want.length || !timingSafeEqual(given, want)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }
  const config = reminderPushConfig()
  const report = await dispatchDueReminders({ config })
  console.log("[cron/reminders]", JSON.stringify({ ...report, linePush: config.enabled }))
  return NextResponse.json({ report, linePush: config.enabled })
}
