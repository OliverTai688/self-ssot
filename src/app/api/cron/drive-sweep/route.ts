import type { NextRequest } from "next/server"

import { handleDriveCron } from "@/lib/services/drive-cron"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 300

/** 公司雲端的每日版本比對（RES-043 GD-1），補增量同步漏掉的編輯。邏輯在 `drive-cron.ts`。 */
export async function GET(request: NextRequest) {
  return handleDriveCron(request, "sweep")
}
