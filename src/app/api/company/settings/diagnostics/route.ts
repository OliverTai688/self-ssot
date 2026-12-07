import { NextResponse } from "next/server"

import { requireUser } from "@/lib/services/auth.service"
import { loadOperatingDataSourceReport } from "@/lib/services/operating-data-source-report.service"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

const noStoreHeaders = { "Cache-Control": "private, no-store, max-age=0" }

/**
 * 工作台資料來源（唯讀診斷，第 32 輪）。原本在 設定 › 組織 底部的 orgSourcesHtml。
 * Next 的 /admin 頁已整個導回工作台（next.config.ts RETIRED_ROUTE_PREFIXES），所以放在工作台
 * 設定 › 組織設定 › 系統診斷，資料走這支：只給負責人席位，其他人 403（第 46 輪拿掉 Profile 角色 OWNER 的旁路）。
 */
export async function GET() {
  try {
    const user = await requireUser()
    const report = await loadOperatingDataSourceReport(user)
    if (!report) {
      return NextResponse.json({ error: "系統診斷只有負責人可以查看。", code: "not_owner" }, { status: 403, headers: noStoreHeaders })
    }
    return NextResponse.json({ report }, { headers: noStoreHeaders })
  } catch (error) {
    if (error instanceof Error && error.message === "Unauthorized") {
      return NextResponse.json({ error: "請先登入。", code: "unauthenticated" }, { status: 401, headers: noStoreHeaders })
    }
    console.error("[api/company/settings/diagnostics] GET failed:", error)
    return NextResponse.json({ error: "系統診斷讀取失敗。", code: "diagnostics_failed" }, { status: 500, headers: noStoreHeaders })
  }
}
