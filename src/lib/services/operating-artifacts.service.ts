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
  ARTIFACT_REF_RE,
  artifactRefCode,
  fieldsFromControls,
  isArtifactKind,
  isItemRef,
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
import { findProjectMilestone, findWorkbenchProject, prefillValues, type ProjectSummary } from "@/lib/services/confirmation-system-values"
import { artifactObjectKey, artifactVaultStore, DOCX_MIME } from "@/lib/services/artifact-vault"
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
 *   - 第 43 輪：四種文件（＋報價單、驗收單；驗收單的對象細項＝里程碑，存 item_ref）；定稿原檔存 R2 保險庫
 *     （OperatingAsset，status=vault 不進物件索引）；AI 抽取呼叫前先原子預留費用（帳本一列＝一次呼叫）。
 */

export class ArtifactForbiddenError extends Error {}
export class ArtifactInputError extends Error {}
export class ArtifactStateError extends Error {}
export class ArtifactNotFoundError extends Error {
  constructor() {
    super("找不到這份文件。")
  }
}

export type ArtifactActor = { user: AuthenticatedUser; seat: YuanzhanSeat }

function assertOwner(actor: ArtifactActor) {
  if (actor.seat.actor !== OPERATING_OWNER_ACTOR) throw new ArtifactForbiddenError("確認文件只有負責人能產生與上傳。")
}

type Target = { kind: ArtifactKind; project: string; seat: string | null; item: string | null; period: string; ref: string | null }

export function parseTarget(input: Record<string, unknown>): Target {
  const kind = input.kind
  if (!isArtifactKind(kind)) throw new ArtifactInputError("文件類型只能是獎金單、預算單、報價單或驗收單。")
  const project = typeof input.project === "string" ? input.project.trim() : ""
  if (!/^[A-Za-z0-9_-]{2,80}$/.test(project)) throw new ArtifactInputError("缺少專案。")
  const period = input.period
  if (!isPeriod(period)) throw new ArtifactInputError("期間要是 YYYY-MM。")
  let seat: string | null = null
  if (ARTIFACT_KINDS[kind].needsSeat) {
    seat = typeof input.seat === "string" ? input.seat.trim() : ""
    if (!getYuanzhanSeats().some((s) => s.actor === seat)) throw new ArtifactInputError("獎金單要選是誰的。")
  }
  let item: string | null = null
  if (ARTIFACT_KINDS[kind].needsItem) {
    item = typeof input.item === "string" ? input.item.trim() : ""
    if (!isItemRef(item)) throw new ArtifactInputError("驗收單要選是哪個里程碑。")
  }
  const ref = typeof input.ref === "string" && input.ref ? input.ref.trim() : null
  if (ref && !ARTIFACT_REF_RE.test(ref)) throw new ArtifactInputError("文件代號格式不對。")
  return { kind, project, seat, item, period, ref }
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

/** 驗收單的里程碑要屬於這個專案；回傳里程碑名稱（標題用）。 */
async function itemOrThrow(target: Target, project: ProjectSummary, client: Prisma.TransactionClient = db): Promise<string> {
  if (!target.item) return ""
  const ms = await findProjectMilestone(client, project, target.item)
  if (!ms) throw new ArtifactInputError("這個專案沒有這個里程碑。")
  return ms.title
}

const sameSubject = (a: { kind: string; subjectRef: string; period: string; seatKey: string | null; itemRef: string | null }, t: Target) =>
  a.kind === t.kind && a.subjectRef === t.project && a.period === t.period && (a.seatKey ?? null) === t.seat && (a.itemRef ?? null) === t.item

const titleOf = (project: ProjectSummary, t: Target, itemTitle: string) =>
  `${project.name} · ${Number(t.period.slice(5))} 月${ARTIFACT_KINDS[t.kind].label}${t.seat ? " · " + t.seat : ""}${itemTitle ? " · " + itemTitle : ""}`

/** 產生 Word：系統預設範本，已知的數字先填好；有文件代號時改填那一份最新一版讀回的值。 */
export async function generateArtifact(actor: ArtifactActor, input: Record<string, unknown>): Promise<{ fileName: string; bytes: Buffer }> {
  assertOwner(actor)
  const target = parseTarget(input)
  const workspaceId = await workspaceIdOrThrow()
  const project = await projectOrThrow(workspaceId, target.project)
  const itemTitle = await itemOrThrow(target, project)
  let values: Record<string, number | string | null> = await prefillValues(db, workspaceId, target.kind, project, target.seat, target.item)
  let ref = target.ref
  const existing = ref
    ? await db.artifact.findFirst({ where: { workspaceId, refCode: ref }, include: { extractions: { orderBy: { versionSeq: "desc" }, take: 1 } } })
    : null
  if (ref && !existing) throw new ArtifactInputError("找不到這份確認文件。")
  if (existing) {
    if (!sameSubject(existing, target)) throw new ArtifactInputError("文件代號和選的對象不一致。")
    const fields = Array.isArray(existing.extractions[0]?.fields) ? (existing.extractions[0].fields as Array<Record<string, unknown>>) : []
    values = { ...values }
    for (const f of fields) if (typeof f.key === "string" && (typeof f.value === "number" || typeof f.value === "string")) values[f.key] = f.value
  } else ref = null
  const def = ARTIFACT_KINDS[target.kind]
  const seatName = target.seat ? target.seat : ""
  const title = titleOf(project, target, itemTitle)
  const bytes = renderArtifactDocx({ kind: target.kind, title, project: target.project, seat: target.seat, item: target.item, period: target.period, values })
  const fileName = `${def.label}_${target.period}_${safeName(project.name)}${seatName ? "_" + safeName(seatName) : ""}${itemTitle ? "_" + safeName(itemTitle) : ""}${ref ? "_" + ref : ""}.docx`
  return { fileName, bytes }
}

/* ---------- AI 抽取（讀不到內容控制項時；走公司 AI，沒接上就示範） ---------- */

/** 與 AI 文件草稿同一條：接上 Claude 且不是 JOURNAL_AI_PROVIDER=mock 才真的呼叫模型。 */
async function aiLive(): Promise<boolean> {
  const { draftAiLive } = await import("@/lib/services/operating-ai-drafts.service")
  return draftAiLive()
}

type Usage = { costMicroUsd: number; model: string; mock: boolean; at: string; by: string }

/**
 * AI 抽取的費用帳本（第 43 輪 · 第 15 輪 carry「並發抽取費用漏記」）：
 * 呼叫模型「之前」先在公司 AI 帳本原子佔一列（advisory lock 排隊 → 檢查月預算 → 寫入預留額），呼叫後改成實際費用。
 * 一次模型呼叫＝帳本一列；並發的兩個上傳各自佔一列，沒有任何一次呼叫不留帳。
 * 帳本是 operating_ai_drafts（status=discarded；kind 沿用第 15 輪的名稱 artifact_extract_miss，草稿清單與用 id 讀都排除它），
 * spendBetween 讀得到。ArtifactExtraction.usage 帶 ledger＝這一列的 id，spendBetween 就不重複計算。
 */
export const ARTIFACT_EXTRACT_MISS_KIND = "artifact_extract_miss"
export const ARTIFACT_EXTRACT_LEDGER_KIND = ARTIFACT_EXTRACT_MISS_KIND

type ExtractModel = (input: { model: string; system: string; text: string; def: (typeof ARTIFACT_KINDS)[ArtifactKind] }) => Promise<{ data: Record<string, unknown>; tokens: { input: number; output: number; cacheRead: number; cacheWrite: number } }>
/** 檢查腳本用：非正式環境可換成假的模型（驗「帳本筆數＝呼叫次數」）。正式環境一律不採用。 */
const testExtractModel = (): ExtractModel | null =>
  process.env.NODE_ENV === "production" ? null : ((globalThis as { __yzArtifactExtractModel?: ExtractModel }).__yzArtifactExtractModel ?? null)

async function reserveExtractCost(actor: ArtifactActor, workspaceId: string, target: Target, sha: string, model: string, estimateMicro: number): Promise<string> {
  const { assertAiBudget } = await import("@/lib/services/operating-ai.service")
  return db.$transaction(
    async (tx) => {
      // 同一個工作區的抽取排隊：前一個預留 commit 之後，下一個的預算檢查就看得到它
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${"artifact-ai-budget:" + workspaceId}))::text AS locked`
      await assertAiBudget({ profileId: actor.user.id, seatKey: actor.seat.actor, workspaceId })
      const row = await tx.operatingAiDraft.create({
        data: {
          workspaceId,
          ownerId: actor.user.id,
          ownerKey: actor.seat.actor,
          kind: ARTIFACT_EXTRACT_LEDGER_KIND,
          // subjectType／subjectRef 留空：這列只是帳，不指向任何物件（第 15 輪 carry：用 id 讀不再撞到雲端範圍）
          title: `AI 抽取 · ${target.kind} ${target.project} ${target.period} · ${sha.slice(0, 12)}`,
          status: "discarded",
          usage: [{ costMicroUsd: estimateMicro, model, mock: false, at: new Date().toISOString(), by: actor.seat.actor, reserved: true }] as unknown as Prisma.InputJsonValue,
        },
        select: { id: true },
      })
      return row.id
    },
    { timeout: 20_000 },
  )
}

async function settleExtractCost(ledgerId: string, usage: Usage & { failed?: boolean }) {
  await db.operatingAiDraft.update({ where: { id: ledgerId }, data: { usage: [usage] as unknown as Prisma.InputJsonValue } })
}

async function aiExtract(actor: ArtifactActor, workspaceId: string, target: Target, sha: string, paragraphs: Array<{ page: number; text: string }>): Promise<{ fields: ExtractedField[]; usage: Usage & { ledger?: string } }> {
  const kind = target.kind
  const at = new Date().toISOString()
  const fake = testExtractModel()
  if (!fake && !(await aiLive())) {
    // 示範抽取不呼叫模型、不花錢；額度用完照樣停（第 15 輪行為）
    const { assertAiBudget } = await import("@/lib/services/operating-ai.service")
    await assertAiBudget({ profileId: actor.user.id, seatKey: actor.seat.actor, workspaceId })
    return { fields: mockExtract(kind, paragraphs), usage: { costMicroUsd: 0, model: "mock", mock: true, at, by: actor.seat.actor } }
  }
  const def = ARTIFACT_KINDS[kind]
  const preferred = journalAiModel()
  const model = providerOfModel(preferred) === "anthropic" ? preferred : "claude-sonnet-5-5"
  const text = paragraphs.slice(0, 400).map((p) => `[p.${p.page}] ${p.text}`).join("\n").slice(0, 40_000)
  const system = `你在讀一份公司的${def.label}，只抽出指定欄位的值。每一欄都要附頁碼（文字前面的 [p.N]）與照抄的原文引句（30 字內）。沒有依據的欄不要猜，不要回。`
  // 預留額：輸入以字數估（中文約一字一 token，再加系統提示與工具定義），輸出以 max_tokens 計
  const estimate = costMicroUsd(model, { input: text.length + 1500, output: 1500, cacheRead: 0, cacheWrite: 0 })
  const ledger = await reserveExtractCost(actor, workspaceId, target, sha, model, estimate)
  let out: { data: Record<string, unknown>; tokens: { input: number; output: number; cacheRead: number; cacheWrite: number } }
  try {
    out = fake ? await fake({ model, system, text, def }) : await callExtractModel(model, system, text, def)
  } catch (error) {
    // 呼叫失敗：費用不明，保留預留額（寧可多算，不漏算）
    await settleExtractCost(ledger, { costMicroUsd: estimate, model, mock: false, at, by: actor.seat.actor, failed: true }).catch(() => {})
    throw error
  }
  const usage: Usage & { ledger: string } = { costMicroUsd: costMicroUsd(model, out.tokens), model, mock: false, at, by: actor.seat.actor, ledger }
  await settleExtractCost(ledger, { costMicroUsd: usage.costMicroUsd, model, mock: false, at, by: actor.seat.actor })
  return { fields: normalizeAiFields(kind, out.data.fields), usage }
}

async function callExtractModel(model: string, system: string, text: string, def: (typeof ARTIFACT_KINDS)[ArtifactKind]) {
  await warmClaudeAuth()
  const res = await claudeClient().beta.messages.create({
    model,
    max_tokens: 1500,
    system,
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
  const data = block && "input" in block ? (block.input as Record<string, unknown>) : {}
  return { data, tokens: { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0 } }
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

/** 上傳前的守門（不寫任何東西）：動作重放、已結帳月份、專案（與里程碑）、文件代號與對象、作廢、同一個檔重傳。 */
async function precheckUpload(workspaceId: string, target: Target, sha: string, clientRef: string): Promise<void> {
  const clientRefHash = createHash("sha256").update(clientRef).digest("hex")
  if (await db.operatingCommandLog.findUnique({ where: { workspaceId_clientRefHash: { workspaceId, clientRefHash } }, select: { id: true } })) {
    throw new ArtifactStateError("這個動作已經處理過了。")
  }
  if (await db.operatingPeriod.findFirst({ where: { workspaceId, period: target.period, status: "closed" }, select: { id: true } })) {
    throw new PeriodClosedError(target.period)
  }
  const project = await projectOrThrow(workspaceId, target.project)
  await itemOrThrow(target, project)
  const artifact = await findTargetArtifact(db, workspaceId, target)
  if (target.ref && !artifact) throw new ArtifactInputError("找不到這份確認文件。")
  if (artifact) {
    if (!sameSubject(artifact, target)) throw new ArtifactInputError("文件代號和選的對象不一致。")
    if (artifact.status === "voided" || artifact.status === "superseded") throw new ArtifactStateError("這份文件已作廢。")
    if (artifact.fileSha256 === sha) throw new ArtifactStateError("這個檔案已經上傳過了（內容一樣）。")
  }
}

function findTargetArtifact(client: Prisma.TransactionClient, workspaceId: string, target: Target) {
  return target.ref
    ? client.artifact.findFirst({ where: { workspaceId, refCode: target.ref } })
    : client.artifact.findFirst({
        where: { workspaceId, kind: target.kind, subjectRef: target.project, seatKey: target.seat, itemRef: target.item, period: target.period, status: { notIn: ["voided", "superseded"] } },
        orderBy: { createdAt: "desc" },
      })
}

/**
 * 定稿原檔存進保險庫（第 43 輪 · 第 15 輪 carry）：key 以內容雜湊命名、只新增；OperatingAsset 一列（status=vault，
 * 不進物件索引、@ 選單與專案硬碟；space=personal、作者＝負責人，一般檔案下載路由也只有負責人讀得到）。
 * 位元組先寫（交易外，同 key 重寫是無作用），資料列在確認文件的交易裡建，交易失敗只會留下一個沒人指向的物件。
 */
async function putOriginal(workspaceId: string, sha: string, bytes: Buffer): Promise<{ bucket: string; objectKey: string }> {
  const store = artifactVaultStore()
  const objectKey = artifactObjectKey(workspaceId, sha)
  await store.put(objectKey, bytes, DOCX_MIME)
  return { bucket: store.bucket, objectKey }
}

async function originalAssetRow(tx: Prisma.TransactionClient, input: { workspaceId: string; bucket: string; objectKey: string; sha: string; fileName: string; bytes: number; actorKey: string }) {
  const found = await tx.operatingAsset.findFirst({ where: { bucket: input.bucket, objectKey: input.objectKey }, select: { id: true, workspaceId: true } })
  if (found) {
    if (found.workspaceId !== input.workspaceId) throw new ArtifactStateError("保險庫物件不屬於這個工作區。")
    return found.id
  }
  const row = await tx.operatingAsset.create({
    data: {
      workspaceId: input.workspaceId,
      refCode: `AST-ARTF-${input.sha.slice(0, 24)}`,
      kind: "doc",
      displayName: input.fileName,
      bucket: input.bucket,
      objectKey: input.objectKey,
      mimeType: DOCX_MIME,
      sizeBytes: input.bytes,
      contentHash: input.sha,
      status: "vault",
      space: "personal",
      authorKey: input.actorKey,
      origin: "artifact",
      originalName: input.fileName,
    },
    select: { id: true },
  })
  return row.id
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
    (target.seat && meta.seat && meta.seat !== target.seat) ||
    (target.item && meta.item && meta.item !== target.item)
  if (mismatch) throw new ArtifactInputError(`這份檔案是 ${meta.project ?? "?"} ${meta.period ?? ""}${meta.seat ? " · " + meta.seat : ""}${meta.item ? " · " + meta.item : ""} 的文件，和選的不一樣。`)
  const workspaceId = await workspaceIdOrThrow()
  const sha = createHash("sha256").update(input.bytes).digest("hex")
  // 便宜的守門全部在呼叫模型之前（第 15 輪安全修正 B1）：被拒的上傳不呼叫模型、不花錢。交易裡會再查一次（防並發）。
  await precheckUpload(workspaceId, target, sha, input.clientRef)

  let fields = fieldsFromControls(target.kind, reading.controls)
  let method: "sdt" | "ai" = "sdt"
  let usage: Array<Usage & { ledger?: string }> = []
  if (!fields.length) {
    // 呼叫模型前已在帳本佔好一列（reserveExtractCost）：沒讀到欄位、交易失敗，費用都已經記了
    const out = await aiExtract(actor, workspaceId, target, sha, reading.paragraphs)
    fields = out.fields
    method = "ai"
    usage = [out.usage]
  }
  if (!fields.length) throw new ArtifactInputError("讀不到任何欄位：請用系統產生的範本，或確認文件裡有欄名與數字。")

  const stored = await putOriginal(workspaceId, sha, input.bytes)
  const def = ARTIFACT_KINDS[target.kind]
  const { result, version } = await runOperatingSideCommand(
    actor.user,
    actor.seat,
    {
      clientRef: input.clientRef,
      op: "update",
      ent: "確認文件",
      label: `上傳定稿 · ${def.label} ${target.project} ${target.period}${target.seat ? " · " + target.seat : ""}${target.item ? " · " + target.item : ""}`,
      detail: `${method === "sdt" ? "內容控制項讀回" : usage[0]?.mock ? "示範抽取（附頁碼與原文）" : "AI 抽取（附頁碼與原文）"} ${fields.length} 欄 · sha256 ${sha.slice(0, 12)} · 原檔已存保險庫`,
      collections: ["artifacts"],
    },
    async ({ workspaceId: ws, actorKey, tx, closedPeriods }) => {
      if (closedPeriods.has(target.period)) throw new PeriodClosedError(target.period)
      // 和確認、退回、作廢同一把鎖（第 34 輪安全修正 B2）：上傳新版本不會和確認互相蓋掉
      await lockConfirmationKey(tx, { workspaceId: ws, kind: target.kind, subjectRef: target.project, seatKey: target.seat, itemRef: target.item, period: target.period })
      const project = await projectOrThrow(ws, target.project, tx)
      const itemTitle = await itemOrThrow(target, project, tx)
      let artifact = await findTargetArtifact(tx, ws, target)
      if (target.ref && !artifact) throw new ArtifactInputError("找不到這份確認文件。")
      if (artifact) {
        if (!sameSubject(artifact, target)) throw new ArtifactInputError("文件代號和選的對象不一致。")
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
            itemRef: target.item,
            period: target.period,
            title: titleOf(project, target, itemTitle),
            status: "draft",
            createdBy: actorKey,
            templateId: await ensureTemplate(tx, ws, target.kind),
          },
        })
      }
      const assetId = await originalAssetRow(tx, { workspaceId: ws, bucket: stored.bucket, objectKey: stored.objectKey, sha, fileName, bytes: input.bytes.length, actorKey })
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
          assetId,
          uploadedBy: actorKey,
          uploadedAt: now,
          history: [...history, { at: now.toISOString(), by: actorKey, status: "extracted", versionSeq: v, note: `${method} ${fields.length} 欄` }] as Prisma.InputJsonValue,
        },
      })
      await tx.artifactExtraction.create({
        data: { artifactId: artifact.id, versionSeq: v, fileSha256: sha, assetId, method, fields: fields as unknown as Prisma.InputJsonValue, usage: usage as unknown as Prisma.InputJsonValue, createdBy: actorKey },
      })
      return { refCode: updated.refCode, versionSeq: v }
    },
  )
  return { ...result, method, fields, version }
}

/* ---------- 定稿原檔下載（第 43 輪） ---------- */

/**
 * 權限同確認文件：負責人每一版都能下載；成員只能下載「自己那一列」相關的——自己獎金的確認值指向的那一份獎金單、
 * 那一版。其他一律當作不存在（不透露有沒有這份文件）。
 */
export async function readArtifactOriginal(actor: ArtifactActor, input: { ref: string; v?: number | null }): Promise<{ fileName: string; bytes: Buffer }> {
  if (!ARTIFACT_REF_RE.test(input.ref)) throw new ArtifactNotFoundError()
  const workspaceId = await workspaceIdOrThrow()
  const artifact = await db.artifact.findFirst({ where: { workspaceId, refCode: input.ref } })
  if (!artifact) throw new ArtifactNotFoundError()
  let v = Number.isInteger(input.v) && (input.v as number) > 0 ? (input.v as number) : artifact.versionSeq
  if (actor.seat.actor !== OPERATING_OWNER_ACTOR) {
    if (artifact.kind !== "bonus" || artifact.seatKey !== actor.seat.actor) throw new ArtifactNotFoundError()
    const mine = await db.confirmedFact.findFirst({
      where: { workspaceId, sourceKind: "artifact", sourceId: artifact.id, seatKey: actor.seat.actor, field: "bonus.amount", ...(input.v ? { versionSeq: v } : {}) },
      orderBy: { confirmedAt: "desc" },
      select: { versionSeq: true },
    })
    if (!mine || mine.versionSeq == null) throw new ArtifactNotFoundError()
    v = mine.versionSeq
  }
  const ext = await db.artifactExtraction.findFirst({ where: { artifactId: artifact.id, versionSeq: v }, select: { assetId: true, fileSha256: true } })
  if (!ext?.assetId) throw new ArtifactNotFoundError()
  const asset = await db.operatingAsset.findFirst({ where: { id: ext.assetId, workspaceId, origin: "artifact" }, select: { bucket: true, objectKey: true, displayName: true, contentHash: true } })
  if (!asset) throw new ArtifactNotFoundError()
  const store = artifactVaultStore()
  if (store.bucket !== asset.bucket) throw new ArtifactNotFoundError()
  const bytes = await store.get(asset.objectKey)
  if (!bytes) throw new ArtifactNotFoundError()
  // 保險庫的位元組要和上傳當時的雜湊一致，才交出去
  if (createHash("sha256").update(bytes).digest("hex") !== (ext.fileSha256 ?? asset.contentHash)) throw new ArtifactStateError("保險庫裡的檔案和上傳時不一致。")
  return { fileName: asset.displayName, bytes }
}

/**
 * 定稿封存的原檔（26k · Owner #89）：只有負責人。sha＝狀態紀錄裡那一筆 seal 的雜湊；紀錄裡沒有這一筆、保險庫讀不到、
 * 雜湊對不上，一律當作不存在。成員一律 404（不透露有沒有這份文件）。
 */
export async function readArtifactSeal(actor: ArtifactActor, input: { ref: string; sha: string }): Promise<{ fileName: string; bytes: Buffer }> {
  if (actor.seat.actor !== OPERATING_OWNER_ACTOR) throw new ArtifactNotFoundError()
  if (!ARTIFACT_REF_RE.test(input.ref) || !/^[a-f0-9]{64}$/.test(input.sha)) throw new ArtifactNotFoundError()
  const workspaceId = await workspaceIdOrThrow()
  const artifact = await db.artifact.findFirst({ where: { workspaceId, refCode: input.ref }, select: { title: true, history: true } })
  if (!artifact) throw new ArtifactNotFoundError()
  const { readSealBytes } = await import("@/lib/services/artifact-final-seal")
  const entry = (Array.isArray(artifact.history) ? (artifact.history as Array<Record<string, unknown>>) : []).find(
    (h) => h && (h.status === "confirmed" || h.status === "sealed") && h.seal && typeof h.seal === "object" && (h.seal as Record<string, unknown>).sha256 === input.sha,
  )
  if (!entry) throw new ArtifactNotFoundError()
  const seal = entry.seal as { key: string; sha256: string; source: "original" | "rendered" }
  const bytes = await readSealBytes(workspaceId, seal)
  if (!bytes) throw new ArtifactNotFoundError()
  return { fileName: `${safeName(artifact.title)}_定稿_v${String(entry.versionSeq ?? "")}${seal.source === "rendered" ? "_重製" : ""}.docx`, bytes }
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
