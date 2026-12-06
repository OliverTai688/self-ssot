import "server-only"

import { createHash } from "node:crypto"

import { hardDeleteDb } from "@/lib/db"
import { OPERATING_WORKSPACE_SLUG } from "@/lib/services/operating-commands.service"
import { SOFT_DELETE_MODELS, SOFT_DELETE_RESTORE_DAYS, delegateNameOf } from "@/lib/soft-delete"

/**
 * 30 天清除排程（第 40 輪 Owner #57、D1）。
 *
 * 超過 30 天的已刪列不再能還原。之後怎麼處理看物件性質（SOFT_DELETE_MODELS.purge）：
 *   - archive（專案、合約、帳本、單據、工時、期、留言、資料夾、聊天）：列保留，什麼都不做。
 *   - hard：可以真的刪。但不可逆，所以**只有環境變數 PERSONAL_OS_SOFT_DELETE_HARD_PURGE=1
 *     明確打開時才刪**；沒開就只計數（dry-run），並在稽核留一筆「可清除 N 筆」。
 * 稽核表、確認文件、月結紀錄、訪談原文都不在登記表裡，這支永遠不碰。
 * 只用 hardDeleteDb 掃 deleted_at 有值且早於期限的列；不會動到在用的列。
 */
export type PurgeReport = {
  cutoff: string
  hardPurgeEnabled: boolean
  /** 每個 model：超過期限的已刪列數、類別、這次真的刪掉幾筆。只有數字，沒有內容。 */
  models: Array<{ model: string; purge: "hard" | "archive"; expired: number; purged: number; keptForMedia: number }>
  totals: { expiredHard: number; expiredArchive: number; purged: number; keptForMedia: number }
}

type CountDelegate = {
  count: (args: unknown) => Promise<number>
  deleteMany: (args: unknown) => Promise<{ count: number }>
}

/** 硬刪會 cascade 到 OperatingMedia（R2 檔案）的 model：只清沒有媒體的列。 */
const MEDIA_GUARD: Record<string, Record<string, unknown>> = {
  Occasion: { mediaItems: { none: {} } },
  RhythmSession: { mediaItems: { none: {} } },
  Rhythm: { sessions: { none: { mediaItems: { some: {} } } } },
}

export function hardPurgeEnabled(): boolean {
  return process.env.PERSONAL_OS_SOFT_DELETE_HARD_PURGE === "1"
}

export async function runSoftDeletePurge(options: { now?: Date; enabled?: boolean } = {}): Promise<PurgeReport> {
  const now = options.now ?? new Date()
  const enabled = options.enabled ?? hardPurgeEnabled()
  const cutoff = new Date(now.getTime() - SOFT_DELETE_RESTORE_DAYS * 24 * 60 * 60 * 1000)
  const client = hardDeleteDb as unknown as Record<string, CountDelegate>

  const models: PurgeReport["models"] = []
  for (const [model, spec] of Object.entries(SOFT_DELETE_MODELS)) {
    if (!spec.own || !spec.purge) continue
    const delegate = client[delegateNameOf(model)]
    const where = { deletedAt: { lt: cutoff } }
    const expired = await delegate.count({ where })
    // 掛著錄音／錄影（OperatingMedia，檔案在 R2）的活動、節奏紀錄不硬刪：資料庫 cascade 會把媒體列一起刪掉，
    // R2 上的檔案就變成沒人指得到的孤兒。先略過並計數（carry：之後要連 R2 一起清時再另開）。
    const mediaGuard = MEDIA_GUARD[model]
    const eligibleWhere = mediaGuard ? { ...where, ...mediaGuard } : where
    const eligible = spec.purge === "hard" && mediaGuard && expired > 0 ? await delegate.count({ where: eligibleWhere }) : expired
    const keptForMedia = spec.purge === "hard" ? expired - eligible : 0
    let purged = 0
    if (spec.purge === "hard" && enabled && eligible > 0) {
      purged = (await delegate.deleteMany({ where: eligibleWhere })).count
    }
    models.push({ model, purge: spec.purge, expired, purged, keptForMedia })
  }

  const totals = {
    expiredHard: models.filter((m) => m.purge === "hard").reduce((sum, m) => sum + m.expired, 0),
    expiredArchive: models.filter((m) => m.purge === "archive").reduce((sum, m) => sum + m.expired, 0),
    purged: models.reduce((sum, m) => sum + m.purged, 0),
    keptForMedia: models.reduce((sum, m) => sum + m.keptForMedia, 0),
  }

  // 稽核：有可清除（或真的清除）的才留一筆，同一天只一筆（clientRefHash 唯一）。只記數字。
  if (totals.expiredHard > 0) {
    const workspace = await hardDeleteDb.workspace.findUnique({ where: { slug: OPERATING_WORKSPACE_SLUG }, select: { id: true } })
    if (workspace) {
      const day = now.toISOString().slice(0, 10)
      const clientRefHash = createHash("sha256").update(`soft-delete-purge:${day}:${enabled ? "apply" : "dry"}`).digest("hex")
      const detail = models
        .filter((m) => m.purge === "hard" && m.expired > 0)
        .map((m) => `${m.model} ${enabled ? m.purged : m.expired}`)
        .join(" · ")
        .slice(0, 500)
      await hardDeleteDb.operatingCommandLog
        .create({
          data: {
            workspaceId: workspace.id,
            clientRefHash,
            actorProfileId: null,
            actorKey: "system",
            op: enabled ? "purge" : "purge-dry-run",
            entity: "softDelete",
            label: enabled ? `清除超過 30 天的已刪除資料 ${totals.purged} 筆` : `可清除超過 30 天的已刪除資料 ${totals.expiredHard} 筆（未開啟清除）`,
            detail,
            collections: [],
            changeCount: enabled ? totals.purged : 0,
            riskLevel: "high",
          },
        })
        .catch(() => {
          // 同一天已經記過（唯一鍵）：不重複。
        })
    }
  }

  return { cutoff: cutoff.toISOString(), hardPurgeEnabled: enabled, models, totals }
}
