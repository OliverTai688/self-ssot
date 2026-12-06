import "server-only"

import { timingSafeEqual } from "node:crypto"

import { NextResponse, type NextRequest } from "next/server"

import { db } from "@/lib/db"
import { DriveApiError } from "@/lib/drive/drive-api"
import {
  acquireSyncLease,
  driveApiForConnection,
  releaseSyncLease,
  runIncrementalSync,
  runVersionSweep,
} from "@/lib/services/drive-vault.service"
import { createR2VaultStore } from "@/lib/storage/r2-vault-store"
import { loadYuanzhanSeatSnapshot } from "@/lib/services/yuanzhan-seat.service"

const BUDGET_MS = 240_000
const LEASE_MS = 290_000

/**
 * 公司雲端排程（RES-043 GD-1）的共用處理，帶 `Authorization: Bearer <CRON_SECRET>`。
 *   incremental：每 10 分鐘，讀 changes 游標
 *   sweep：每天一次，逐一比對雲端每個檔案的版本，補增量同步漏掉的
 *
 * 沒有 CRON_SECRET 一律拒絕；第一次完整抓取還沒做的連線直接略過（那一步由 CLI 執行、人看著跑）。
 * token 被撤銷（invalid_grant）就把連線標成 error，不要每一輪都重試。
 */
export async function handleDriveCron(request: NextRequest, mode: "incremental" | "sweep") {
  const secret = process.env.CRON_SECRET
  if (!secret) return NextResponse.json({ error: "not_configured" }, { status: 503 })
  const given = Buffer.from(request.headers.get("authorization") ?? "")
  const want = Buffer.from(`Bearer ${secret}`)
  if (given.length !== want.length || !timingSafeEqual(given, want)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }
  // 第 32 輪：席位改由資料表管。這條路不經過 resolveCurrentUser，過了密鑰檢查才把席位表讀進快取，
  // 否則同步的 getYuanzhanSeats() 會當作沒有席位（收緊）。
  await loadYuanzhanSeatSnapshot()

  const connections = await db.driveConnection.findMany({ where: { status: "active" } })
  const results: Record<string, unknown>[] = []
  for (const connection of connections) {
    if (!connection.changesPageToken) {
      results.push({ workspaceId: connection.workspaceId, skipped: "initial_crawl_required" })
      continue
    }
    // 每日比對和每 10 分鐘的增量同步可能撞在一起：比對多等一下（最多約 1 分鐘），增量同步直接略過、下一輪再跑。
    let leased = await acquireSyncLease(connection.id, LEASE_MS)
    for (let attempt = 0; !leased && mode === "sweep" && attempt < 6; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10_000))
      leased = await acquireSyncLease(connection.id, LEASE_MS)
    }
    if (!leased) {
      results.push({ workspaceId: connection.workspaceId, skipped: "sync_in_progress" })
      continue
    }
    try {
      const input = { connection, api: driveApiForConnection(connection), store: createR2VaultStore(), budgetMs: BUDGET_MS }
      const report = mode === "sweep" ? await runVersionSweep(input) : await runIncrementalSync(input)
      const { errors, ...summary } = report
      results.push({ workspaceId: connection.workspaceId, ...summary, errorCount: errors.length })
    } catch (error) {
      const revoked = error instanceof DriveApiError && error.reason === "invalid_grant"
      await db.driveConnection.update({
        where: { id: connection.id },
        data: {
          ...(revoked ? { status: "error" } : {}),
          lastError: revoked ? "token_revoked" : error instanceof Error ? error.message.slice(0, 200) : "sync_failed",
        },
      })
      console.error(`[cron/drive-${mode}] failed`, error instanceof Error ? error.message : error)
      results.push({ workspaceId: connection.workspaceId, error: revoked ? "token_revoked" : "sync_failed" })
    } finally {
      await releaseSyncLease(connection.id)
    }
  }
  console.log(`[cron/drive-${mode}]`, JSON.stringify(results))
  return NextResponse.json({ results })
}
