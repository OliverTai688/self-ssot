import { NextResponse } from "next/server"

import { noStoreHeaders, resolveDriveOwner } from "@/lib/services/drive-route-actor"
import { readDriveStatus } from "@/lib/services/drive-vault.service"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/** 公司雲端連線與保險庫的狀態（只給 Owner）。不回任何 token 或密文。 */
export async function GET() {
  const actor = await resolveDriveOwner()
  if (actor instanceof NextResponse) return actor
  return NextResponse.json(await readDriveStatus(actor.workspaceId), { headers: noStoreHeaders })
}
