import { timingSafeEqual } from "node:crypto"

import { NextResponse, type NextRequest } from "next/server"

import { reminderPushConfig } from "@/lib/services/operating-reminder-plan"
import { dispatchDueReminders } from "@/lib/services/operating-reminders.service"
import { dispatchPersonalPushes } from "@/lib/services/line-personal-push.service"
import { loadYuanzhanSeatSnapshot } from "@/lib/services/yuanzhan-seat.service"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 60

/**
 * 到時間的提醒（新版介面 S-04）。由排程呼叫，帶 `Authorization: Bearer <CRON_SECRET>`；沒有 CRON_SECRET 一律拒絕。
 * LINE 私訊預設關閉：沒設 PERSONAL_OS_REMINDER_LINE_PUSH=on 時只把到時間的提醒改成站內通知，不會呼叫 LINE。
 * 送完提醒接著送個人私訊（每日摘要、收工摘要、回覆快到期、逾期、@我），一樣只在開關打開時才會碰 LINE。
 * 排程（vercel.json）每 5 分鐘一次（第 31 輪加上）；LINE 仍要 Owner 打開開關才會送，沒開時只寫站內通知。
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
  const config = reminderPushConfig()
  const report = await dispatchDueReminders({ config })
  // 每日摘要、收工摘要、回覆快到期、逾期、@我（S-09；PLN-077 #48）：同一個開關、同一個每日上限；
  // 開關沒開時這一步直接回傳，不會建立 LINE 用戶端。
  const personal = await dispatchPersonalPushes({ config })
  console.log("[cron/reminders]", JSON.stringify({ ...report, personal, linePush: config.enabled }))
  return NextResponse.json({ report, personal, linePush: config.enabled })
}
