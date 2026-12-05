/**
 * 雲端重組（RES-043 GD-4）的操作指令。整理計畫本身有客戶名稱，不放進 repo，用 --plan 指定檔案路徑。
 *
 *   pnpm ops:drive-reorg -- --create <batchId> --plan <plan.json>    編譯成一批動作（不碰雲端）
 *   pnpm ops:drive-reorg -- --check <batchId> [--include-confidential]   試跑：只讀雲端，寫回每一步的狀態
 *   pnpm ops:drive-reorg -- --show <batchId>                          摘要與要處理的項目
 *   pnpm ops:drive-reorg -- --apply <batchId> --confirm <batchId> [--only create_folder|move_folder|move_file]
 *                                              [--include-confidential]   執行（會先重跑試跑）
 *   --accept-no-copy <雲端檔案ID,...>：Owner 破例，這些檔案沒有 R2 副本也可以搬（試跑與執行都要帶）
 *   pnpm ops:drive-reorg -- --undo <batchId> --confirm <batchId> [--seq 12,13]   把做過的搬移搬回去
 *
 * 執行與復原都要 --confirm 再寫一次批號：寫入雲端要明說。
 */
import "./load-local-env"

import { readFileSync } from "node:fs"

import { db } from "../src/lib/db"
import type { ReorgActionKind, ReorgPlan } from "../src/lib/drive/drive-reorg"
import {
  applyReorgBatch,
  checkReorgBatch,
  createReorgBatch,
  driveOrganizerForConnection,
  summarizeReorgBatch,
  undoReorgBatch,
} from "../src/lib/services/drive-reorg.service"

const args = process.argv.slice(2).filter((arg) => arg !== "--")
const value = (flag: string) => {
  const at = args.indexOf(flag)
  return at >= 0 ? args[at + 1] : undefined
}
const has = (flag: string) => args.includes(flag)

function print(summary: Awaited<ReturnType<typeof summarizeReorgBatch>> & Record<string, unknown>) {
  const { attention, ...rest } = summary
  console.log(JSON.stringify(rest, null, 2))
  if (attention.length) {
    console.log(`\n要處理的 ${attention.length} 項：`)
    for (const item of attention) console.log(`  [${item.status}] #${item.seq} ${item.kind} ${item.name ?? ""} → ${item.toPath}（${item.files} 檔）\n      ${item.note ?? ""}`)
  }
}

async function main() {
  const connection = await db.driveConnection.findFirst({ select: { workspaceId: true, encryptedRefreshToken: true } })
  if (!connection) throw new Error("drive_not_connected")
  const workspaceId = connection.workspaceId
  const log = (line: string) => console.log(line)

  const create = value("--create")
  if (create) {
    const planPath = value("--plan")
    if (!planPath) throw new Error("--create 要搭配 --plan <檔案>")
    const plan = JSON.parse(readFileSync(planPath, "utf8")) as ReorgPlan
    print(await createReorgBatch({ workspaceId, batchId: create, plan }))
    return
  }
  const show = value("--show")
  if (show) return print(await summarizeReorgBatch({ workspaceId, batchId: show }))

  const api = driveOrganizerForConnection(connection)
  const includeConfidential = has("--include-confidential")
  const acceptNoCopy = value("--accept-no-copy")?.split(",").filter(Boolean)
  const check = value("--check")
  if (check) return print(await checkReorgBatch({ workspaceId, batchId: check, api, includeConfidential, acceptNoCopy, log }))

  const apply = value("--apply")
  if (apply) {
    if (value("--confirm") !== apply) throw new Error("執行要加 --confirm <同一個批號>")
    const only = value("--only")
    const kinds = only ? (only.split(",") as ReorgActionKind[]) : undefined
    return print(await applyReorgBatch({ workspaceId, batchId: apply, api, kinds, includeConfidential, acceptNoCopy, log }))
  }
  const undo = value("--undo")
  if (undo) {
    if (value("--confirm") !== undo) throw new Error("復原要加 --confirm <同一個批號>")
    const seqs = value("--seq")?.split(",").map(Number)
    return print(await undoReorgBatch({ workspaceId, batchId: undo, api, seqs, log }))
  }
  console.log("用法見檔案開頭的說明")
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
