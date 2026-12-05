/**
 * 雲端 AI 命名（RES-043 GD-4 第二段）。提案內容有客戶名稱，--show 的輸出請導到 repo 以外的地方。
 *
 *   pnpm ops:drive-naming -- --propose <batchId> [--exclude-from-batch <重組批號>] [--limit N] [--concurrency 4]
 *   pnpm ops:drive-naming -- --check <batchId> [--include-confidential] [--accept-no-copy <ID,...>]
 *   pnpm ops:drive-naming -- --show <batchId>
 *   pnpm ops:drive-naming -- --apply <batchId> --confirm <batchId> [--include-confidential] [--accept-no-copy <ID,...>]
 *   pnpm ops:drive-naming -- --undo <batchId> --confirm <batchId> [--seq 3,4]
 *
 * --exclude-from-batch：重組時整個搬到專案底下、名稱沒變的資料夾（就是對客戶共用的那些），裡面的檔不命名。
 */
import "./load-local-env"

import { claudeClient } from "../src/lib/ai/journal-ai/claude-auth"
import { db } from "../src/lib/db"
import {
  applyRenameBatch,
  checkRenameBatch,
  claudeNamer,
  collectNamingCandidates,
  proposeNames,
  renameSummary,
  undoRenameBatch,
} from "../src/lib/services/drive-naming.service"
import { driveOrganizerForConnection } from "../src/lib/services/drive-reorg.service"

const args = process.argv.slice(2).filter((arg) => arg !== "--")
const value = (flag: string) => {
  const at = args.indexOf(flag)
  return at >= 0 ? args[at + 1] : undefined
}
const has = (flag: string) => args.includes(flag)

function brief(summary: Awaited<ReturnType<typeof renameSummary>> & Record<string, unknown>) {
  const { rows, ...rest } = summary
  console.log(JSON.stringify(rest, null, 2))
  const attention = rows.filter((r) => r.status === "blocked" || r.status === "failed")
  for (const row of attention) console.log(`  [${row.status}] #${row.seq} ${row.oldName}：${row.note}`)
}

async function sharedFolderIds(reorgBatch: string): Promise<string[]> {
  // 重組時放在專案資料夾正下方、名稱不變的資料夾＝對客戶或外部共用的資料夾。
  const rows = await db.driveAction.findMany({ where: { batchId: reorgBatch, kind: "move_folder", status: "done", newName: null }, select: { targetId: true, toPath: true } })
  return rows.filter((r) => /^(1_專案|9_封存)\/[^/]+\/[^/]+$/.test(r.toPath)).map((r) => r.targetId as string)
}

async function main() {
  const connection = await db.driveConnection.findFirst({ select: { workspaceId: true, encryptedRefreshToken: true } })
  if (!connection) throw new Error("drive_not_connected")
  const workspaceId = connection.workspaceId
  const log = (line: string) => console.log(line)

  const propose = value("--propose")
  if (propose) {
    const reorg = value("--exclude-from-batch")
    const excludeFolderIds = reorg ? await sharedFolderIds(reorg) : []
    const { candidates, skipped } = await collectNamingCandidates({ workspaceId, excludeFolderIds })
    const limit = Number(value("--limit") ?? candidates.length)
    console.log(`候選 ${candidates.length} 個（共用資料夾略過 ${skipped.shared}、已符合規則 ${skipped.conforming}），這次處理 ${Math.min(limit, candidates.length)} 個`)
    const result = await proposeNames({
      workspaceId,
      batchId: propose,
      candidates: candidates.slice(0, limit),
      namer: claudeNamer(claudeClient()),
      concurrency: Number(value("--concurrency") ?? 4),
      log,
    })
    console.log(JSON.stringify(result, null, 2))
    return
  }
  const show = value("--show")
  if (show) {
    console.log(JSON.stringify((await renameSummary({ workspaceId, batchId: show })).rows, null, 1))
    return
  }

  const api = driveOrganizerForConnection(connection)
  const includeConfidential = has("--include-confidential")
  const acceptNoCopy = value("--accept-no-copy")?.split(",").filter(Boolean)
  const check = value("--check")
  if (check) return brief(await checkRenameBatch({ workspaceId, batchId: check, api, includeConfidential, acceptNoCopy }))
  const apply = value("--apply")
  if (apply) {
    if (value("--confirm") !== apply) throw new Error("執行要加 --confirm <同一個批號>")
    return brief(await applyRenameBatch({ workspaceId, batchId: apply, api, includeConfidential, acceptNoCopy, log }))
  }
  const undo = value("--undo")
  if (undo) {
    if (value("--confirm") !== undo) throw new Error("復原要加 --confirm <同一個批號>")
    return brief(await undoRenameBatch({ workspaceId, batchId: undo, api, seqs: value("--seq")?.split(",").map(Number), log }))
  }
  console.log("用法見檔案開頭的說明")
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
