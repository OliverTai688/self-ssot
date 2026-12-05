import "./load-local-env"
import { db } from "@/lib/db"
import { driveOrganizerForConnection } from "@/lib/services/drive-reorg.service"
const WS = "17b55404-f208-414b-bae5-598db92b0f05"
async function main() {
  const removed = await db.driveFolder.findMany({ where: { workspaceId: WS, removedAt: { not: null } }, select: { driveFolderId: true, driveParentId: true, name: true, removedAt: true, ownerEmail: true } })
  const ids = new Set(removed.map((r) => r.driveFolderId))
  const tops = removed.filter((r) => !r.driveParentId || !ids.has(r.driveParentId))
  const c = await db.driveConnection.findFirstOrThrow()
  const api = driveOrganizerForConnection(c)
  for (const t of tops) {
    const parent = t.driveParentId ? await db.driveFolder.findFirst({ where: { workspaceId: WS, driveFolderId: t.driveParentId }, select: { name: true, removedAt: true } }) : null
    const live = await api.getAccess(t.driveFolderId)
    console.log("TOP removed:", t.name, "| owner", (t.ownerEmail ?? "").slice(0, 4), "| removedAt", t.removedAt?.toISOString(), "| db parent:", parent?.name, parent?.removedAt ? "(removed)" : "", "| live:", live ? { parents: live.parents, trashed: live.trashed, ownedByMe: live.ownedByMe } : null)
  }
  // older removals (before today)?
  console.log("folders removed before today:", removed.filter((r) => r.removedAt! < new Date("2026-12-05T00:00:00Z")).map((r) => r.name))
}
main().finally(() => db.$disconnect())
