import { PrismaClient } from "@prisma/client"
import { Pool } from "pg"
import { PrismaPg } from "@prisma/adapter-pg"

import { withSoftDelete } from "@/lib/soft-delete"

const connectionString = process.env.DATABASE_URL
const pool = new Pool({ connectionString })
const adapter = new PrismaPg(pool)

const globalForPrisma = global as unknown as { prisma: PrismaClient }

const baseClient =
  globalForPrisma.prisma ||
  new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["query", "error", "warn"] : ["error"],
  })

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = baseClient

/**
 * 全站用的 client：登記為軟刪除的 model，刪除改成寫 deleted_at、讀取自動排除已刪列
 * （第 40 輪 Owner #57；規則與登記表在 src/lib/soft-delete.ts）。交易裡的 tx 也一樣。
 */
export const db: PrismaClient = withSoftDelete(baseClient)

/**
 * 真的刪除用的 client（不經軟刪除）。**只給 30 天清除排程與測試清理用**；
 * 請求路徑一律用 `db`。`scripts/check-soft-delete.mjs` 會擋其他檔案引用它。
 */
export const hardDeleteDb: PrismaClient = baseClient

let databaseDisposal: Promise<void> | null = null

/**
 * Process-shutdown/test seam for callers that own the database lifecycle.
 * PrismaPg receives an external pg Pool, so PrismaClient.$disconnect() alone
 * does not close every socket. Runtime request paths must never call this.
 */
export function disposeDatabaseConnections(): Promise<void> {
  const target = connectionString ? new URL(connectionString) : null
  const loopbackTarget =
    target?.hostname === "127.0.0.1" || target?.hostname === "::1"
  if (
    process.env.PERSONAL_OS_ALLOW_DATABASE_POOL_DISPOSAL !==
      "self_created_disposable" ||
    !loopbackTarget
  ) {
    throw new Error(
      "Database pool disposal is limited to an explicitly owned loopback disposable target.",
    )
  }

  databaseDisposal ??= (async () => {
    await baseClient.$disconnect()
    await pool.end()
  })()

  return databaseDisposal
}
