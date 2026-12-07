import { NextResponse, type NextRequest } from "next/server"

import { createPersonalMemory, deletePersonalMemory, listPersonalMemories, updatePersonalMemory } from "@/lib/services/personal-ai-store.service"
import { isPersonalResponse, personalHandleError, personalNoStore, resolvePersonalCaller } from "@/lib/services/personal-ai-route"
import { gateJson, withViewerGate } from "@/lib/services/viewer-gate-route"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/**
 * 個人 AI 的記憶（A-15 ④：只有「私人」一種，只有本人）。公司 AI 的記憶 API 讀不到這些，這裡也讀不到公司 AI 的。
 *   GET                                 → { memories }
 *   POST   { body, conversationId?, messageId? }  記住（直接生效）
 *   PATCH  { id, body?, status? }       改內容、記住候選（active）、不要（rejected）、停用（disabled）
 *   DELETE ?id=                         刪除（軟刪除）
 */
export const GET = withViewerGate(async function GET() {
  try {
    const caller = await resolvePersonalCaller()
    if (isPersonalResponse(caller)) return caller
    return gateJson("personal-ai.own", { memories: await listPersonalMemories(caller) }, { headers: personalNoStore })
  } catch (error) {
    return personalHandleError("GET memories", error)
  }
})

export async function POST(request: NextRequest) {
  try {
    const caller = await resolvePersonalCaller()
    if (isPersonalResponse(caller)) return caller
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>
    return NextResponse.json({ memory: await createPersonalMemory(caller, body) }, { status: 201, headers: personalNoStore })
  } catch (error) {
    return personalHandleError("POST memory", error)
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const caller = await resolvePersonalCaller()
    if (isPersonalResponse(caller)) return caller
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>
    return NextResponse.json({ memory: await updatePersonalMemory(caller, body.id, { body: body.body, status: body.status }) }, { headers: personalNoStore })
  } catch (error) {
    return personalHandleError("PATCH memory", error)
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const caller = await resolvePersonalCaller()
    if (isPersonalResponse(caller)) return caller
    await deletePersonalMemory(caller, new URL(request.url).searchParams.get("id"))
    return NextResponse.json({ ok: true }, { headers: personalNoStore })
  } catch (error) {
    return personalHandleError("DELETE memory", error)
  }
}
