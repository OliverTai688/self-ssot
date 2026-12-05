/**
 * 公司雲端 → 保險庫的 CLI（RES-043 GD-1）。對**正式**資料庫與 R2 執行（讀 .env.local）。
 *
 *   pnpm ops:drive-vault -- --status              連線與數量（唯讀）
 *   pnpm ops:drive-vault -- --dry-run             走訪雲端、列出會存什麼（不寫任何東西）
 *   pnpm ops:drive-vault -- --full --apply        第一次完整抓取（寫正式庫與 R2）
 *   pnpm ops:drive-vault -- --incremental --apply 手動跑一輪增量同步
 *   pnpm ops:drive-vault -- --sweep --apply       手動跑一次每日版本比對（逐一核對版本，補存漏掉的新版）
 *   pnpm ops:drive-vault -- --reconcile [--sample 20]  對帳：雲端數量 vs 登記 vs 保險庫，抽驗 sha256
 *   pnpm ops:drive-vault -- --classify [--apply]       依資料夾與檔名重新判斷機密等級（GD-2）
 *   pnpm ops:drive-vault -- --propose-links [--apply]  比對系統專案 ↔ 雲端資料夾，寫成 PROPOSED
 *   pnpm ops:drive-vault -- --list-links               列出所有對應與狀態
 *   pnpm ops:drive-vault -- --confirm-links <id…|all-proposed>   Owner 確認（--reject-links 拒絕）
 *   pnpm ops:drive-vault -- --add-link <專案編號> <資料夾名稱的一段> [角色]   Owner 手動指定
 *
 * 沒有 --apply 的 --full／--incremental 會拒絕執行：寫入正式環境要明說。
 */
import "./load-local-env"

import { db } from "../src/lib/db"
import { FOLDER_MIME, type DriveApi } from "../src/lib/drive/drive-api"
import { planCapture } from "../src/lib/drive/drive-capture"
import {
  acquireSyncLease,
  driveApiForConnection,
  readDriveStatus,
  reconcileVault,
  releaseSyncLease,
  runFullCrawl,
  runIncrementalSync,
  runVersionSweep,
} from "../src/lib/services/drive-vault.service"
import {
  addProjectLink,
  applySensitivityRules,
  computeProjectLinkProposals,
  decideProjectLinks,
  listProjectLinks,
  saveProjectLinkProposals,
} from "../src/lib/services/drive-projects.service"
import { OPERATING_WORKSPACE_SLUG } from "../src/lib/services/operating-commands.service"
import { findOperatingWorkspaceId } from "../src/lib/services/operating-store.service"
import { createR2VaultStore } from "../src/lib/storage/r2-vault-store"

const args = process.argv.slice(2)
const has = (flag: string) => args.includes(flag)
const sampleArg = args.indexOf("--sample")
const sample = sampleArg >= 0 ? Number(args[sampleArg + 1]) : 20

async function main() {
  const workspaceId = await findOperatingWorkspaceId(OPERATING_WORKSPACE_SLUG)
  if (!workspaceId) throw new Error("找不到營運工作區")

  if (has("--status")) {
    console.log(JSON.stringify(await readDriveStatus(workspaceId), null, 2))
    return
  }

  // ── GD-2：機密等級與專案對應（只寫中繼資料，不改任何人看得到什麼）────────
  if (has("--classify")) {
    const result = await applySensitivityRules({ workspaceId, apply: has("--apply") })
    console.log(JSON.stringify({ applied: has("--apply"), total: result.total, counts: result.counts, human: result.human, changed: result.changed }, null, 2))
    for (const change of result.changes.filter((c) => c.to !== "general").slice(0, 80)) {
      console.log(`  ${change.to.padEnd(12)} ${change.name}  ← ${change.reason}`)
    }
    return
  }
  if (has("--propose-links")) {
    const result = await computeProjectLinkProposals({ workspaceId })
    const label = (p: { projectId: string; driveFolderId: string }) =>
      `${result.names.project.get(p.projectId)}  ⇄  ${result.names.folder.get(p.driveFolderId)}`
    console.log(`提案 ${result.proposals.length} 筆（新的 ${result.fresh.length}，已存在 ${result.existing}）`)
    for (const p of result.proposals) console.log(`  [${p.role}] ${label(p)}  （${p.reason}）`)
    console.log(`\n雲端有、系統沒有對應專案的資料夾 ${result.unmatchedFolders.length} 個：`)
    for (const f of result.unmatchedFolders) console.log(`  [${f.kind}] ${f.name}`)
    if (has("--apply")) console.log(`\n已寫入提案：${await saveProjectLinkProposals({ workspaceId, proposals: result.fresh })} 筆（PROPOSED）`)
    return
  }
  if (has("--list-links")) {
    for (const link of await listProjectLinks({ workspaceId })) {
      console.log(`${link.id}  ${link.status.padEnd(9)} [${link.role}] ${link.project}  ⇄  ${link.folder}  （${link.reason ?? ""}）`)
    }
    return
  }
  if (has("--add-link")) {
    // --add-link <專案編號 legacyFolderNo> <資料夾名稱的一段> [MAIN|LEGACY_WORKSPACE|CLIENT_SHARED|ARCHIVE]
    const at = args.indexOf("--add-link")
    const [no, folderPart, roleArg] = args.slice(at + 1)
    if (!no || !folderPart) throw new Error("--add-link <專案編號> <資料夾名稱的一段> [角色]")
    const projects = await db.project.findMany({ where: { workspaceId, legacyFolderNo: no }, select: { id: true, name: true } })
    const folders = await db.driveFolder.findMany({
      where: { workspaceId, removedAt: null, name: { contains: folderPart } },
      select: { driveFolderId: true, name: true },
    })
    if (projects.length !== 1) throw new Error(`編號 ${no} 對到 ${projects.length} 個專案：${projects.map((p) => p.name).join("、")}`)
    if (folders.length !== 1) throw new Error(`「${folderPart}」對到 ${folders.length} 個資料夾：${folders.map((f) => f.name).join("、")}`)
    const role = (roleArg ?? (/共用/.test(folders[0].name) ? "CLIENT_SHARED" : "MAIN")) as "MAIN" | "LEGACY_WORKSPACE" | "CLIENT_SHARED" | "ARCHIVE"
    await addProjectLink({ workspaceId, projectId: projects[0].id, driveFolderId: folders[0].driveFolderId, role, decidedByProfileId: null })
    console.log(`CONFIRMED（HUMAN）[${role}] ${projects[0].name}  ⇄  ${folders[0].name}`)
    return
  }
  const decide = has("--confirm-links") ? "CONFIRMED" : has("--reject-links") ? "REJECTED" : null
  if (decide) {
    const flag = decide === "CONFIRMED" ? "--confirm-links" : "--reject-links"
    const ids = args.slice(args.indexOf(flag) + 1).filter((arg) => !arg.startsWith("--"))
    if (ids.length === 0) throw new Error(`${flag} 後面要接提案 id，或 all-proposed`)
    const count = await decideProjectLinks({
      workspaceId,
      ids: ids[0] === "all-proposed" ? "all-proposed" : ids,
      decision: decide,
      decidedByProfileId: null,
    })
    console.log(`${decide}：${count} 筆`)
    return
  }

  const connection = await db.driveConnection.findUnique({ where: { workspaceId } })
  if (!connection) throw new Error("還沒有公司雲端連線：請先由 Owner 在 /api/drive/oauth/start 完成授權")
  const api = driveApiForConnection(connection)

  if (has("--dry-run")) {
    await dryRun(api, connection.rootFolderId)
    return
  }

  if (has("--reconcile")) {
    const cloud = await countCloud(api, connection.rootFolderId)
    const rec = await reconcileVault({ workspaceId, store: createR2VaultStore(), sample })
    console.log(JSON.stringify({ cloudFiles: cloud.files, cloudFolders: cloud.folders, ...rec }, null, 2))
    const ok = cloud.files === rec.registered && rec.mismatches.length === 0
    console.log(ok ? "對帳通過" : "對帳不通過")
    if (!ok) process.exitCode = 1
    return
  }

  const mode = has("--full") ? "full" : has("--incremental") ? "incremental" : has("--sweep") ? "sweep" : null
  if (!mode) throw new Error("要指定 --status、--dry-run、--full、--incremental、--sweep 或 --reconcile")
  if (!has("--apply")) throw new Error(`--${mode} 會寫入正式資料庫與 R2，請加上 --apply`)

  if (!(await acquireSyncLease(connection.id, 6 * 60 * 60 * 1000))) {
    throw new Error("另一個同步正在執行（租約未過期）")
  }
  try {
    const store = createR2VaultStore()
    const log = (line: string) => console.log(line)
    const report =
      mode === "full"
        ? await runFullCrawl({ connection, api, store, log })
        : mode === "sweep"
          ? await runVersionSweep({ connection, api, store, budgetMs: 30 * 60 * 1000, log })
          : await runIncrementalSync({ connection, api, store, budgetMs: 30 * 60 * 1000, log })
    console.log(JSON.stringify(report, null, 2))
    if (report.errors.length > 0) process.exitCode = 1
  } finally {
    await releaseSyncLease(connection.id)
  }
}

/** 只讀走訪：每種處理方式各幾個、總大小多少。 */
async function dryRun(api: DriveApi, rootId: string) {
  const tally: Record<string, { count: number; bytes: number }> = {}
  const owners: Record<string, number> = {}
  const largest: { name: string; bytes: number }[] = []
  let folders = 0
  const walk = async (folderId: string, depth: number) => {
    for (const child of await api.listChildren(folderId)) {
      if (child.mimeType === FOLDER_MIME) {
        folders += 1
        if (depth < 1) console.log("  ".repeat(depth) + "📁 " + child.name)
        await walk(child.id, depth + 1)
        continue
      }
      const plan = planCapture(child)
      const bucket = plan.mode === "skip" ? "skip:" + plan.reason : plan.mode
      tally[bucket] ??= { count: 0, bytes: 0 }
      tally[bucket].count += 1
      tally[bucket].bytes += Number(child.size ?? 0)
      const owner = child.owners?.[0]?.emailAddress ?? "(unknown)"
      owners[owner] = (owners[owner] ?? 0) + 1
      largest.push({ name: child.name, bytes: Number(child.size ?? 0) })
    }
  }
  await walk(rootId, 0)
  largest.sort((a, b) => b.bytes - a.bytes)
  console.log(JSON.stringify({ folders, byPlan: tally, byOwner: owners, largest: largest.slice(0, 5) }, null, 2))
  console.log("（Google 原生檔案的大小要匯出後才知道，這裡算 0）")
}

async function countCloud(api: DriveApi, rootId: string) {
  let files = 0
  let folders = 0
  const walk = async (folderId: string) => {
    for (const child of await api.listChildren(folderId)) {
      if (child.mimeType === FOLDER_MIME) {
        folders += 1
        await walk(child.id)
      } else if (child.mimeType !== "application/vnd.google-apps.shortcut") {
        files += 1
      }
    }
  }
  await walk(rootId)
  return { files, folders }
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
