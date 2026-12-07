import { NextResponse, type NextRequest } from "next/server"

import { importLocal } from "@/lib/services/personal-ai-store.service"
import { isPersonalResponse, personalError, personalHandleError, personalNoStore, resolvePersonalCaller } from "@/lib/services/personal-ai-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/**
 * 「搬到伺服器」（A-15，Owner #27）：本人按一次，把這個瀏覽器裡的舊對話搬成一個伺服器對話。
 * { ref, messages:[{ sender:'user'|'ai', content, at }] } → { conversation }。同一個 ref 重送回同一個對話，不重複建立。
 * 錯誤與示範說明不搬；最多 80 則。
 */
/** 一次搬移最多多少位元組（80 則 × 8000 字的中文約 1.9MB，再留一點 JSON 的餘量）。 */
const IMPORT_MAX_BYTES = 2_000_000

export async function POST(request: NextRequest) {
  try {
    const caller = await resolvePersonalCaller()
    if (isPersonalResponse(caller)) return caller
    const declared = Number(request.headers.get("content-length") || 0)
    if (declared > IMPORT_MAX_BYTES) return personalError(413, "too_large", "要搬的對話太大（上限 2MB），請先清掉一些再搬。")
    const raw = await request.text()
    if (Buffer.byteLength(raw, "utf8") > IMPORT_MAX_BYTES) return personalError(413, "too_large", "要搬的對話太大（上限 2MB），請先清掉一些再搬。")
    let parsed: unknown = null
    try { parsed = JSON.parse(raw) } catch { parsed = null }
    const body = ((parsed && typeof parsed === "object" ? parsed : {}) ?? {}) as { ref?: unknown; messages?: unknown }
    return NextResponse.json({ conversation: await importLocal(caller, body) }, { status: 201, headers: personalNoStore })
  } catch (error) {
    return personalHandleError("POST import", error)
  }
}
