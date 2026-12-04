import { timingSafeEqual } from "node:crypto"

import { NextResponse, type NextRequest } from "next/server"

import { db } from "@/lib/db"
import { DriveApiError } from "@/lib/drive/drive-api"
import {
  acquireSyncLease,
  driveApiForConnection,
  releaseSyncLease,
  runIncrementalSync,
} from "@/lib/services/drive-vault.service"
import { createR2VaultStore } from "@/lib/storage/r2-vault-store"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 300

const BUDGET_MS = 240_000
const LEASE_MS = 290_000

/**
 * 公司雲端的增量同步（RES-043 GD-1）。由排程呼叫，帶 `Authorization: Bearer <CRON_SECRET>`。
 *
 * 沒有 CRON_SECRET 一律拒絕；第一次完整抓取還沒做的連線直接略過（那一步由 CLI 執行、人看著跑）。
 * token 被撤銷（invalid_grant）就把連線標成 error，不要每一輪都重試。
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret) return NextResponse.json({ error: "not_configured" }, { status: 503 })
  const given = Buffer.from(request.headers.get("authorization") ?? "")
  const want = Buffer.from(`Bearer ${secret}`)
  if (given.length !== want.length || !timingSafeEqual(given, want)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }

  const connections = await db.driveConnection.findMany({ where: { status: "active" } })
  const results: Record<string, unknown>[] = []
  for (const connection of connections) {
    if (!connection.changesPageToken) {
      results.push({ workspaceId: connection.workspaceId, skipped: "initial_crawl_required" })
      continue
    }
    if (!(await acquireSyncLease(connection.id, LEASE_MS))) {
      results.push({ workspaceId: connection.workspaceId, skipped: "sync_in_progress" })
      continue
    }
    try {
      const report = await runIncrementalSync({
        connection,
        api: driveApiForConnection(connection),
        store: createR2VaultStore(),
        budgetMs: BUDGET_MS,
      })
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
      console.error("[cron/drive-sync] failed", error instanceof Error ? error.message : error)
      results.push({ workspaceId: connection.workspaceId, error: revoked ? "token_revoked" : "sync_failed" })
    } finally {
      await releaseSyncLease(connection.id)
    }
  }
  console.log("[cron/drive-sync]", JSON.stringify(results))
  return NextResponse.json({ results })
}
