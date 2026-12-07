import "server-only"

import { db } from "@/lib/db"
import { confirmedKeysOf } from "@/lib/finance/confirmation-layer"

/**
 * 確認層讀回工作台的形狀（第 15 輪；RES-048 §5.1 讀取規則在 confirmation-layer.ts）。
 *
 *   artifacts：[{ id: refCode, kind, p, seat, period, title, st, v, file, ext, confirmedV, confirmedBy, confirmedAt, self, draft, voidReason, history }]
 *              ext 是最新一版的讀回（method、fields 附頁碼與原文引句）。只有負責人拿得到（operating-store-scope.ts）。
 *   facts：    [{ id, f, p, seat, period, value, src, label, a, v, method, sys, by, at, self, note, sup }]
 *              被取代的也讀回（sup 有值），確認後被覆寫的歷程才查得到。成員只拿到自己的獎金、參與專案的預算。
 */
export async function loadConfirmationLayer(workspaceId: string): Promise<{ artifacts: Array<Record<string, unknown>>; facts: Array<Record<string, unknown>> }> {
  const [artifacts, facts] = await Promise.all([
    db.artifact.findMany({
      where: { workspaceId },
      orderBy: [{ period: "desc" }, { refCode: "asc" }],
      // F-25 版本分頁（第 34 輪）：每一版讀回都帶（最多 12 版），比較 v2 與 v3 用；只有負責人拿得到 artifacts
      include: { extractions: { orderBy: { versionSeq: "desc" }, take: 12 } },
    }),
    db.confirmedFact.findMany({ where: { workspaceId }, orderBy: { confirmedAt: "asc" } }),
  ])
  const refById = new Map(artifacts.map((a) => [a.id, a.refCode]))
  return {
    artifacts: artifacts.map((a) => {
      const ext = a.extractions[0]
      return {
        id: a.refCode,
        kind: a.kind,
        p: a.subjectRef,
        seat: a.seatKey ?? "",
        // 驗收單的里程碑（第 43 輪 · Owner #67）
        item: a.itemRef ?? "",
        period: a.period,
        title: a.title,
        st: a.status,
        v: a.versionSeq,
        file: a.fileName ? { name: a.fileName, sha: a.fileSha256 ?? "", bytes: a.fileBytes ?? 0, at: a.uploadedAt?.toISOString() ?? "", by: a.uploadedBy ?? "" } : null,
        ext: ext ? { v: ext.versionSeq, method: ext.method, fields: Array.isArray(ext.fields) ? ext.fields : [], at: ext.createdAt.toISOString(), by: ext.createdBy } : null,
        confirmedV: a.confirmedVersionSeq,
        confirmedBy: a.confirmedBy ?? "",
        confirmedAt: a.confirmedAt?.toISOString() ?? "",
        self: a.selfReviewed,
        // 這一版已確認的欄位（部分確認，第 43 輪 · Owner #64）
        ck: confirmedKeysOf(a.history, a.versionSeq),
        // 每一版有沒有存進保險庫的原檔（負責人可下載）
        files: a.extractions.filter((x) => x.assetId).map((x) => x.versionSeq),
        versions: a.extractions.map((x) => ({ v: x.versionSeq, method: x.method, fields: Array.isArray(x.fields) ? x.fields : [], at: x.createdAt.toISOString(), by: x.createdBy })),
        supersededBy: a.supersededById ? (refById.get(a.supersededById) ?? "") : "",
        draft: a.sourceDraftId ? true : false,
        voidReason: a.voidReason ?? "",
        createdAt: a.createdAt.toISOString(),
        history: Array.isArray(a.history) ? a.history : [],
      }
    }),
    facts: facts.map((f) => {
      return {
        // 工作台的 id：確認時由工作台給（rowUuid 對回這一列）
        id: f.workbenchRef ?? `CF-${f.id}`,
        f: f.field,
        p: f.subjectRef,
        seat: f.seatKey ?? "",
        item: f.itemRef ?? "",
        period: f.period,
        value: f.value,
        src: f.sourceKind,
        label: f.sourceLabel,
        a: f.sourceId ? (refById.get(f.sourceId) ?? "") : "",
        v: f.versionSeq,
        method: f.method ?? "",
        sys: f.systemValueAtConfirm,
        by: f.confirmedBy,
        at: f.confirmedAt.toISOString(),
        self: f.selfReviewed,
        note: f.note ?? "",
        sup: f.supersededAt?.toISOString() ?? "",
      }
    }),
  }
}
