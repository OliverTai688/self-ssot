import "server-only"

import { createHash, randomUUID } from "node:crypto"

import type { YuanzhanSeat } from "@/lib/auth/yuanzhan-actor"
import { openSecret } from "@/lib/crypto/secret-box"
import { db } from "@/lib/db"
import { createGoogleDriveApi, type DriveConvertApi } from "@/lib/drive/drive-api"
import type { AuthenticatedUser } from "@/lib/services/auth.service"
import { readDriveConfig } from "@/lib/services/drive-vault.service"
import { OPERATING_OWNER_ACTOR, OPERATING_WORKSPACE_SLUG } from "@/lib/services/operating-commands.service"
import { findOperatingWorkspaceId } from "@/lib/services/operating-store.service"

/**
 * 對外報告「核准並匯出 PDF」的雲端轉檔（第 43 輪 · RES-048 ART-6 · Owner #67 Q4）。
 *
 *   - 只有負責人；只收已核准的報告（伺服器讀 OperatingPeriod.reports 的 approvedAt，草稿一律拒收）。
 *   - 用既有的 Google 雲端連線（DriveConnection）把報告 HTML 轉成 PDF，回傳給這台瀏覽器下載；
 *     暫存 Google 文件建在連線帳號自己的「我的雲端硬碟」、不分享、匯出後移到垃圾桶（drive-api.ts convertHtmlToPdf）。
 *   - 不寄出、不分享、不存任何地方。連線不可用（沒連線、權杖失效、環境沒設、Google 錯誤）→ DriveUnavailableError，
 *     畫面退回瀏覽器列印並標示。
 *   - 每次轉檔在稽核軌跡記一筆（報告內容曾送到公司自己的雲端帳號轉檔）。
 */

export class ReportPdfForbiddenError extends Error {}
export class ReportPdfInputError extends Error {}
export class DriveUnavailableError extends Error {}

/** 檢查腳本用：非正式環境可換成假的轉檔器。正式環境一律不採用。 */
const testConverter = (): DriveConvertApi | null =>
  process.env.NODE_ENV === "production" ? null : ((globalThis as { __yzReportPdfConverter?: DriveConvertApi }).__yzReportPdfConverter ?? null)

export const REPORT_PDF_MAX_HTML = 2 * 1024 * 1024

export async function exportReportPdf(actor: { user: AuthenticatedUser; seat: YuanzhanSeat }, input: { host: unknown; id: unknown; html: unknown }): Promise<{ pdf: Buffer; fileName: string; trashed: boolean }> {
  if (actor.seat.actor !== OPERATING_OWNER_ACTOR) throw new ReportPdfForbiddenError("對外報告只有負責人能匯出。")
  const host = typeof input.host === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(input.host) ? input.host : null
  const id = typeof input.id === "string" && /^[A-Za-z0-9_-]{2,80}$/.test(input.id) ? input.id : null
  const html = typeof input.html === "string" ? input.html : ""
  if (!host || !id) throw new ReportPdfInputError("缺少報告。")
  if (!html || Buffer.byteLength(html, "utf8") > REPORT_PDF_MAX_HTML) throw new ReportPdfInputError("報告內容不對。")
  const workspaceId = await findOperatingWorkspaceId(OPERATING_WORKSPACE_SLUG)
  if (!workspaceId) throw new ReportPdfInputError("缺少報告。")
  const period = await db.operatingPeriod.findFirst({ where: { workspaceId, period: host }, select: { reports: true } })
  const report = (Array.isArray(period?.reports) ? (period!.reports as Array<Record<string, unknown>>) : []).find((r) => r && r.id === id)
  if (!report) throw new ReportPdfInputError("缺少報告。")
  if (!(Number(report.approvedAt) > 0)) throw new ReportPdfForbiddenError("草稿只能預覽，核准之後才能匯出。")
  const name = `${report.kind === "bank" ? "銀行版" : "政府版"} ${String(report.range ?? "").slice(0, 40)}`.trim()

  let converter = testConverter()
  if (!converter) {
    const connection = await db.driveConnection.findUnique({ where: { workspaceId } }).catch(() => null)
    if (!connection || connection.status !== "active") throw new DriveUnavailableError("雲端連線不可用。")
    try {
      const config = readDriveConfig()
      converter = createGoogleDriveApi({ clientId: config.clientId, clientSecret: config.clientSecret, refreshToken: openSecret(connection.encryptedRefreshToken, config.tokenKey) })
    } catch {
      throw new DriveUnavailableError("雲端連線不可用。")
    }
  }
  let out: { pdf: Buffer; trashed: boolean }
  try {
    out = await converter.convertHtmlToPdf({ name, html })
  } catch (error) {
    console.error("[report-pdf] drive convert failed:", error instanceof Error ? error.message : "unknown")
    throw new DriveUnavailableError("雲端轉檔失敗。")
  }
  if (out.pdf.subarray(0, 5).toString("latin1") !== "%PDF-") throw new DriveUnavailableError("雲端轉檔沒有回 PDF。")
  await db.operatingCommandLog.create({
    data: {
      workspaceId,
      clientRefHash: createHash("sha256").update(randomUUID()).digest("hex"),
      actorProfileId: actor.user.id,
      actorKey: actor.seat.actor,
      op: "update",
      entity: "對外報告",
      label: `雲端轉 PDF · ${name}`.slice(0, 120),
      detail: `只下載、不寄出、不分享；暫存文件${out.trashed ? "已移到垃圾桶" : "沒能移到垃圾桶（留在連線帳號的我的雲端硬碟，檔名有 [暫存·PDF匯出]）"}`,
      collections: ["periods"],
      changeCount: 0,
      riskLevel: "medium",
    },
  })
  return { pdf: out.pdf, fileName: `${name || "對外報告"}.pdf`, trashed: out.trashed }
}
