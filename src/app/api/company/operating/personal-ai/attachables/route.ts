import type { NextRequest } from "next/server"

import { attachableFiles } from "@/lib/services/personal-ai-store.service"
import { isPersonalResponse, personalHandleError, personalNoStore, resolvePersonalCaller } from "@/lib/services/personal-ai-route"
import { gateJson, withViewerGate } from "@/lib/services/viewer-gate-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/**
 * 個人 AI 的「檔案」：本人可以附進這一問的檔（A-15，第 35 輪第一次修正）。GET ?q= → { files:[{ ref, name, kind, bytes, where }], maxPerTurn }。
 * 只列本人上傳過的（私人日誌附件、個人空間、AI 上傳）與本人看得到的專案文件；金流文件、影音、超過大小的不列。
 */
export const GET = withViewerGate(async function GET(request: NextRequest) {
  try {
    const caller = await resolvePersonalCaller()
    if (isPersonalResponse(caller)) return caller
    const q = new URL(request.url).searchParams.get("q")
    return gateJson("personal-ai.files", await attachableFiles(caller, q), { headers: personalNoStore })
  } catch (error) {
    return personalHandleError("GET attachables", error)
  }
})
