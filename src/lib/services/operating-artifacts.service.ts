import "server-only"

import { createHash } from "node:crypto"

import type Anthropic from "@anthropic-ai/sdk"
import type { Prisma } from "@prisma/client"

import type { YuanzhanSeat } from "@/lib/auth/yuanzhan-actor"
import { getYuanzhanSeats } from "@/lib/auth/yuanzhan-actor"
import { db } from "@/lib/db"
import { ArtifactFileError, readArtifactDocx, renderArtifactDocx, TEMPLATE_VERSION } from "@/lib/finance/artifact-docx"
import {
  ARTIFACT_KINDS,
  artifactRefCode,
  fieldsFromControls,
  isArtifactKind,
  isPeriod,
  metaFromControls,
  mockExtract,
  normalizeAiFields,
  type ArtifactKind,
  type ExtractedField,
} from "@/lib/finance/confirmation-layer"
import { claudeClient, warmClaudeAuth } from "@/lib/ai/journal-ai/claude-auth"
import { costMicroUsd, providerOfModel } from "@/lib/ai/journal-ai/models"
import { journalAiModel } from "@/lib/ai/journal-ai/runner"
import type { AuthenticatedUser } from "@/lib/services/auth.service"
import { findWorkbenchProject, prefillValues, type ProjectSummary } from "@/lib/services/confirmation-system-values"
import { OPERATING_OWNER_ACTOR, PeriodClosedError, runOperatingSideCommand, ForbiddenChangeError, lockConfirmationKey } from "@/lib/services/operating-commands.service"
import { findOperatingWorkspaceId } from "@/lib/services/operating-store.service"
import { OPERATING_WORKSPACE_SLUG } from "@/lib/services/operating-commands.service"

/**
 * 確認文件：產生（系統預設範本）、上傳定稿 → 讀回欄位（RES-048 ART-2、ART-3；PLN-077 第 15 輪）。
 *
 * 守門（AGENTS.md §11：金流高風險）：
 *   - 只有負責人：產生、上傳。成員一律 403，不透露有沒有這份文件。
 *   - 已結帳月份：不能上傳新版本（確認也會被命令管線擋）。
 *   - 上傳的檔要是 .docx（zip 且有 word/document.xml，2 MB 內，解壓後也有上限）。
 *   - 範本裡的文件資訊（類型、專案、對象、期間）和這次選的不一樣就拒收：擋「傳錯檔」。
 *   - 讀回優先用 Word 內容控制項（確定性）；讀不到才用 AI，附頁碼＋原文引句（#49），沒有接上 Claude 或
 *     JOURNAL_AI_PROVIDER=mock 時用示範抽取（不呼叫模型）。AI 讀到的值一律要人逐欄確認才進確認層。
 *   - 寫入走 runOperatingSideCommand：同一個交易寫資料與命令紀錄（riskLevel high）、推進版本號。
 */

export class ArtifactForbiddenError extends Error {}
export class ArtifactInputError extends Error {}
export class ArtifactStateError extends Error {}

export type ArtifactActor = { user: AuthenticatedUser; seat: YuanzhanSeat }

function assertOwner(actor: ArtifactActor) {
  if (actor.seat.actor !== OPERATING_OWNER_ACTOR) throw new ArtifactForbiddenError("確認文件只有負責人能產生與上傳。")
}

type Target = { kind: ArtifactKind; project: string; seat: string | null; period: string; ref: string | null }

export function parseTarget(input: Record<string, unknown>): Target {
  const kind = input.kind
  if (!isArtifactKind(kind)) throw new ArtifactInputError("文件類型只能是獎金單或預算單。")
  const project = typeof input.project === "string" ? input.project.trim() : ""
  if (!/^[A-Za-z0-9_-]{2,80}$/.test(project)) throw new ArtifactInputError("缺少專案。")
  const period = input.period
  if (!isPeriod(period)) throw new ArtifactInputError("期間要是 YYYY-MM。")
  let seat: string | null = null
  if (ARTIFACT_KINDS[kind].needsSeat) {
    seat = typeof input.seat === "string" ? input.seat.trim() : ""
    if (!getYuanzhanSeats().some((s) => s.actor === seat)) throw new ArtifactInputError("獎金單要選是誰的。")
  }
  const ref = typeof input.ref === "string" && input.ref ? input.ref.trim() : null
  if (ref && !/^(BS|BG)-\d{4}-\d{2}-\d{3}$/.test(ref)) throw new ArtifactInputError("文件代號格式不對。")
  return { kind, project, seat, period, ref }
}

async function workspaceIdOrThrow(): Promise<string> {
  const id = await findOperatingWorkspaceId(OPERATING_WORKSPACE_SLUG)
  if (!id) throw new ArtifactStateError("找不到營運工作區。")
  return id
}

async function projectOrThrow(workspaceId: string, ref: string, client: Prisma.TransactionClient = db): Promise<ProjectSummary> {
  const project = await findWorkbenchProject(client, workspaceId, ref)
  if (!project) throw new ArtifactInputError("找不到這個專案。")
  return project
}

const safeName = (s: string) => s.replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 60)

/** 產生 Word：系統預設範本，已知的數字先填好；有文件代號時改填那一份最新一版讀回的值。 */
export async function generateArtifact(actor: ArtifactActor, input: Record<string, unknown>): Promise<{ fileName: string; bytes: Buffer }> {
  assertOwner(actor)
  const target = parseTarget(input)
  const workspaceId = await workspaceIdOrThrow()
  const project = await projectOrThrow(workspaceId, target.project)
  let values: Record<string, number | string | null> = await prefillValues(db, workspaceId, target.kind, project, target.seat)
  let ref = target.ref
  const existing = ref
    ? await db.artifact.findFirst({ where: { workspaceId, refCode: ref }, include: { extractions: { orderBy: { versionSeq: "desc" }, take: 1 } } })
    : null
  if (ref && !existing) throw new ArtifactInputError("找不到這份確認文件。")
  if (existing) {
    if (existing.kind !== target.kind || existing.subjectRef !== target.project || existing.period !== target.period || (existing.seatKey ?? null) !== target.seat) {
      throw new ArtifactInputError("文件代號和選的對象不一致。")
    }
    const fields = Array.isArray(existing.extractions[0]?.fields) ? (existing.extractions[0].fields as Array<Record<string, unknown>>) : []
    values = { ...values }
    for (const f of fields) if (typeof f.key === "string" && (typeof f.value === "number" || typeof f.value === "string")) values[f.key] = f.value
  } else ref = null
  const def = ARTIFACT_KINDS[target.kind]
  const seatName = target.seat ? target.seat : ""
  const title = `${project.name} · ${Number(target.period.slice(5))} 月${def.label}${seatName ? " · " + seatName : ""}`
  const bytes = renderArtifactDocx({ kind: target.kind, title, project: target.project, seat: target.seat, period: target.period, values })
  const fileName = `${def.label}_${target.period}_${safeName(project.name)}${seatName ? "_" + safeName(seatName) : ""}${ref ? "_" + ref : ""}.docx`
  return { fileName, bytes }
}

/* ---------- AI 抽取（讀不到內容控制項時；走公司 AI，沒接上就示範） ---------- */

/** 與 AI 文件草稿同一條：接上 Claude 且不是 JOURNAL_AI_PROVIDER=mock 才真的呼叫模型。 */
async function aiLive(): Promise<boolean> {
  const { draftAiLive } = await import("@/lib/services/operating-ai-drafts.service")
  return draftAiLive()
}

type Usage = { costMicroUsd: number; model: string; mock: boolean; at: string; by: string }

/** AI 抽取沒讀到欄位時的費用紀錄：寫一筆 kind=artifact_extract_miss、status=discarded 的草稿列，只為了讓 spendBetween 算到；草稿清單排除這個 kind。 */
export const ARTIFACT_EXTRACT_MISS_KIND = "artifact_extract_miss"
async function recordExtractMiss(actor: ArtifactActor, workspaceId: string, target: { kind: ArtifactKind; project: string; period: string }, sha: string, usage: Usage[]) {
  const billable = usage.filter((u) => !u.mock && (Number(u.costMicroUsd) || 0) > 0)
  if (!billable.length) return
  await db.operatingAiDraft.create({
    data: {
      workspaceId,
      ownerId: actor.user.id,
      ownerKey: actor.seat.actor,
      kind: ARTIFACT_EXTRACT_MISS_KIND,
      subjectType: "project",
      subjectRef: target.project,
      title: `抽取未讀到欄位 · ${target.kind} ${target.period} · ${sha.slice(0, 12)}`,
      status: "discarded",
      usage: billable as unknown as Prisma.InputJsonValue,
    },
  })
}

async function aiExtract(actor: ArtifactActor, workspaceId: string, kind: ArtifactKind, paragraphs: Array<{ page: number; text: string }>): Promise<{ fields: ExtractedField[]; usage: Usage }> {
  const at = new Date().toISOString()
  // 公司 AI 月預算先檢查（示範模式也檢查，額度用完就停，回明確錯誤）；費用寫在 ArtifactExtraction.usage，
  // operating-ai.service 的 spendBetween 會算進同一本帳（第 15 輪安全修正 B1）
  const { assertAiBudget } = await import("@/lib/services/operating-ai.service")
  await assertAiBudget({ profileId: actor.user.id, seatKey: actor.seat.actor, workspaceId })
  if (!(await aiLive())) return { fields: mockExtract(kind, paragraphs), usage: { costMicroUsd: 0, model: "mock", mock: true, at, by: actor.seat.actor } }
  const def = ARTIFACT_KINDS[kind]
  const preferred = journalAiModel()
  const model = providerOfModel(preferred) === "anthropic" ? preferred : "claude-sonnet-5-5"
  await warmClaudeAuth()
  const text = paragraphs.slice(0, 400).map((p) => `[p.${p.page}] ${p.text}`).join("\n").slice(0, 40_000)
  const res = await claudeClient().beta.messages.create({
    model,
    max_tokens: 1500,
    system: `你在讀一份公司的${def.label}，只抽出指定欄位的值。每一欄都要附頁碼（文字前面的 [p.N]）與照抄的原文引句（30 字內）。沒有依據的欄不要猜，不要回。`,
    tools: [
      {
        name: "fields",
        description: "抽出的欄位",
        input_schema: {
          type: "object",
          additionalProperties: false,
          required: ["fields"],
          properties: {
            fields: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["key", "value", "page", "quote", "confidence"],
                properties: {
                  key: { type: "string", enum: def.fields.map((f) => f.key) },
                  value: { type: "string", description: "數字只寫阿拉伯數字（不要千分位）" },
                  page: { type: "integer" },
                  quote: { type: "string" },
                  confidence: { type: "string", enum: ["high", "medium", "low"] },
                },
              },
            },
          },
        },
      } as unknown as Anthropic.Beta.Messages.BetaTool,
    ],
    tool_choice: { type: "tool", name: "fields" },
    messages: [{ role: "user", content: `欄位：${def.fields.map((f) => `${f.key}＝${f.label}`).join("、")}\n\n文件內容：\n${text}` }],
  })
  const block = res.content.find((b) => b.type === "tool_use")
  const u = res.usage
  const usage: Usage = {
    costMicroUsd: costMicroUsd(model, { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0 }),
    model,
    mock: false,
    at,
    by: actor.seat.actor,
  }
  const data = block && "input" in block ? (block.input as Record<string, unknown>) : {}
  return { fields: normalizeAiFields(kind, data.fields), usage }
}

/* ---------- 上傳定稿 ---------- */

export type UploadInput = { target: Target; fileName: string; bytes: Buffer; clientRef: string }

async function nextRefCode(tx: Prisma.TransactionClient, workspaceId: string, kind: ArtifactKind, period: string): Promise<string> {
  const n = await tx.artifact.count({ where: { workspaceId, kind, period } })
  for (let seq = n + 1; seq < n + 50; seq++) {
    const ref = artifactRefCode(kind, period, seq)
    if (!(await tx.artifact.findFirst({ where: { workspaceId, refCode: ref }, select: { id: true } }))) return ref
  }
  throw new ArtifactStateError("文件代號用完了。")
}

/** 上傳前的守門（不寫任何東西）：動作重放、已結帳月份、專案、文件代號與對象、作廢、同一個檔重傳。 */
async function precheckUpload(workspaceId: string, target: Target, sha: string, clientRef: string): Promise<void> {
  const clientRefHash = createHash("sha256").update(clientRef).digest("hex")
  if (await db.operatingCommandLog.findUnique({ where: { workspaceId_clientRefHash: { workspaceId, clientRefHash } }, select: { id: true } })) {
    throw new ArtifactStateError("這個動作已經處理過了。")
  }
  if (await db.operatingPeriod.findFirst({ where: { workspaceId, period: target.period, status: "closed" }, select: { id: true } })) {
    throw new PeriodClosedError(target.period)
  }
  await projectOrThrow(workspaceId, target.project)
  const artifact = target.ref
    ? await db.artifact.findFirst({ where: { workspaceId, refCode: target.ref } })
    : await db.artifact.findFirst({
        where: { workspaceId, kind: target.kind, subjectRef: target.project, seatKey: target.seat, period: target.period, status: { notIn: ["voided", "superseded"] } },
        orderBy: { createdAt: "desc" },
      })
  if (target.ref && !artifact) throw new ArtifactInputError("找不到這份確認文件。")
  if (artifact) {
    if (artifact.kind !== target.kind || artifact.subjectRef !== target.project || artifact.period !== target.period || (artifact.seatKey ?? null) !== target.seat) {
      throw new ArtifactInputError("文件代號和選的對象不一致。")
    }
    if (artifact.status === "voided" || artifact.status === "superseded") throw new ArtifactStateError("這份文件已作廢。")
    if (artifact.fileSha256 === sha) throw new ArtifactStateError("這個檔案已經上傳過了（內容一樣）。")
  }
}

export async function uploadArtifactFinal(actor: ArtifactActor, input: UploadInput) {
  assertOwner(actor)
  const { target } = input
  if (!/^[A-Za-z0-9_.:-]{8,64}$/.test(input.clientRef)) throw new ArtifactInputError("缺少動作代號。")
  const fileName = String(input.fileName || "").replace(/[\u0000-\u001f]/g, "").slice(0, 160)
  if (!/\.docx$/i.test(fileName)) throw new ArtifactInputError("只收 Word 檔（.docx）。")
  let reading
  try {
    reading = readArtifactDocx(input.bytes)
  } catch (error) {
    if (error instanceof ArtifactFileError) throw new ArtifactInputError(error.message)
    throw error
  }
  const meta = metaFromControls(reading.controls)
  const mismatch =
    (meta.kind && meta.kind !== target.kind) ||
    (meta.project && meta.project !== target.project) ||
    (meta.period && meta.period !== target.period) ||
    (target.seat && meta.seat && meta.seat !== target.seat)
  if (mismatch) throw new ArtifactInputError(`這份檔案是 ${meta.project ?? "?"} ${meta.period ?? ""}${meta.seat ? " · " + meta.seat : ""} 的文件，和選的不一樣。`)
  const workspaceId = await workspaceIdOrThrow()
  const sha = createHash("sha256").update(input.bytes).digest("hex")
  // 便宜的守門全部在呼叫模型之前（第 15 輪安全修正 B1）：被拒的上傳不呼叫模型、不花錢。交易裡會再查一次（防並發）。
  await precheckUpload(workspaceId, target, sha, input.clientRef)

  let fields = fieldsFromControls(target.kind, reading.controls)
  let method: "sdt" | "ai" = "sdt"
  let usage: Usage[] = []
  if (!fields.length) {
    const out = await aiExtract(actor, workspaceId, target.kind, reading.paragraphs)
    fields = out.fields
    method = "ai"
    usage = [out.usage]
  }
  if (!fields.length) {
    // 模型已經呼叫過：沒讀到欄位也要把費用記進公司 AI 月預算（第 15 輪安全複驗 B1），否則同一個檔可無限重送、不受上限
    await recordExtractMiss(actor, workspaceId, target, sha, usage)
    throw new ArtifactInputError("讀不到任何欄位：請用系統產生的範本，或確認文件裡有欄名與數字。")
  }

  const def = ARTIFACT_KINDS[target.kind]
  const { result, version } = await runOperatingSideCommand(
    actor.user,
    actor.seat,
    {
      clientRef: input.clientRef,
      op: "update",
      ent: "確認文件",
      label: `上傳定稿 · ${def.label} ${target.project} ${target.period}${target.seat ? " · " + target.seat : ""}`,
      detail: `${method === "sdt" ? "內容控制項讀回" : usage[0]?.mock ? "示範抽取（附頁碼與原文）" : "AI 抽取（附頁碼與原文）"} ${fields.length} 欄 · sha256 ${sha.slice(0, 12)}`,
      collections: ["artifacts"],
    },
    async ({ workspaceId: ws, actorKey, tx, closedPeriods }) => {
      if (closedPeriods.has(target.period)) throw new PeriodClosedError(target.period)
      // 和確認、退回、作廢同一把鎖（第 34 輪安全修正 B2）：上傳新版本不會和確認互相蓋掉
      await lockConfirmationKey(tx, { workspaceId: ws, kind: target.kind, subjectRef: target.project, seatKey: target.seat, period: target.period })
      const project = await projectOrThrow(ws, target.project, tx)
      let artifact = target.ref
        ? await tx.artifact.findFirst({ where: { workspaceId: ws, refCode: target.ref } })
        : await tx.artifact.findFirst({
            where: { workspaceId: ws, kind: target.kind, subjectRef: target.project, seatKey: target.seat, period: target.period, status: { notIn: ["voided", "superseded"] } },
            orderBy: { createdAt: "desc" },
          })
      if (target.ref && !artifact) throw new ArtifactInputError("找不到這份確認文件。")
      if (artifact) {
        if (artifact.kind !== target.kind || artifact.subjectRef !== target.project || artifact.period !== target.period || (artifact.seatKey ?? null) !== target.seat) {
          throw new ArtifactInputError("文件代號和選的對象不一致。")
        }
        if (artifact.status === "voided" || artifact.status === "superseded") throw new ArtifactStateError("這份文件已作廢。")
        if (artifact.fileSha256 === sha) throw new ArtifactStateError("這個檔案已經上傳過了（內容一樣）。")
      } else {
        const refCode = await nextRefCode(tx, ws, target.kind, target.period)
        artifact = await tx.artifact.create({
          data: {
            workspaceId: ws,
            refCode,
            kind: target.kind,
            subjectType: "project",
            subjectRef: target.project,
            seatKey: target.seat,
            period: target.period,
            title: `${project.name} · ${Number(target.period.slice(5))} 月${def.label}${target.seat ? " · " + target.seat : ""}`,
            status: "draft",
            createdBy: actorKey,
            templateId: await ensureTemplate(tx, ws, target.kind),
          },
        })
      }
      const v = artifact.versionSeq + 1
      const history = Array.isArray(artifact.history) ? (artifact.history as unknown[]) : []
      const now = new Date()
      const updated = await tx.artifact.update({
        where: { id: artifact.id },
        data: {
          status: "extracted",
          versionSeq: v,
          fileName,
          fileSha256: sha,
          fileBytes: input.bytes.length,
          uploadedBy: actorKey,
          uploadedAt: now,
          history: [...history, { at: now.toISOString(), by: actorKey, status: "extracted", versionSeq: v, note: `${method} ${fields.length} 欄` }] as Prisma.InputJsonValue,
        },
      })
      await tx.artifactExtraction.create({
        data: { artifactId: artifact.id, versionSeq: v, fileSha256: sha, method, fields: fields as unknown as Prisma.InputJsonValue, usage: usage as unknown as Prisma.InputJsonValue, createdBy: actorKey },
      })
      return { refCode: updated.refCode, versionSeq: v }
    },
  )
  return { ...result, method, fields, version }
}

/** 系統預設範本登記一次（ArtifactTemplate，欄位 schema 有版本）。 */
async function ensureTemplate(tx: Prisma.TransactionClient, workspaceId: string, kind: ArtifactKind): Promise<string> {
  const def = ARTIFACT_KINDS[kind]
  const row = await tx.artifactTemplate.upsert({
    where: { workspaceId_kind_version: { workspaceId, kind, version: TEMPLATE_VERSION } },
    create: { workspaceId, kind, version: TEMPLATE_VERSION, label: `${def.label}（系統預設）`, fieldSchema: def.fields as unknown as Prisma.InputJsonValue, origin: "system" },
    update: {},
    select: { id: true },
  })
  return row.id
}

export { ForbiddenChangeError, PeriodClosedError }
