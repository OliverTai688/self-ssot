import type { NextRequest } from "next/server"

import { handleDriveCron } from "@/lib/services/drive-cron"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 300

/** 公司雲端的增量同步，每 10 分鐘（RES-043 GD-1）。邏輯在 `drive-cron.ts`。 */
export async function GET(request: NextRequest) {
  return handleDriveCron(request, "incremental")
}
