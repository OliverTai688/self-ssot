/**
 * 公司 AI 工具庫的共用形狀（RES-042 §3）。
 *
 * 一個公司 AI＋一座工具庫：日誌、專案、金流是內建工具組，訪談 AI 之類的外部服務是外部工具。
 * 「日誌助理」「專案助理」只是工具組的預設組合（registry.ts 的 AI_PRESETS），共用同一個 runner。
 *
 * 每支工具回同一種 ToolOutcome（沿用日誌 AI 的形狀），所以引用驗證、步驟列、提案卡不必分工具處理。
 */
import type { ZodType } from "zod"

import type { JournalCorpus } from "@/lib/ai/journal-ai/corpus"

import type { InterviewClient } from "./toolsets/interview"

export type SentRef = { cite: string; label: string; chars: number }
/** failed：這一步出錯（工具錯誤、外部服務拒絕）。用量統計（例如訪談 AI 問答次數，RES-042 TL-8）只算成功的。 */
export type ToolStep = { tool: string; label: string; hits: number; failed?: true }
/** 檔案記號：資料庫裡只存這個，送出前才由 attachments.ts 換成真的檔案區塊。 */
export type AssetRefBlock = { type: "asset_ref"; ref: string; title: string }
/** 狀態變更提案的對象（RES-042 TL-2）。與專案頁的狀態籤同一套值。 */
export type StatusChangeTarget = {
  ent: "project" | "cycle" | "milestone" | "task"
  id: string
  name: string
  from: string
  to: string
  fromLabel: string
  toLabel: string
  reason: string
}

/**
 * AI 草擬、等人確認的東西（RES-038 §5、RES-042 TL-2）。工具本身不寫任何東西：人在畫面上按「建立」或「套用」才生效。
 *   agenda／task     日誌裡的議題或任務
 *   project_task     某個專案底下的工作（project 必填，milestone 可選）
 *   status_change    專案、期、里程碑或工作的狀態（target 必填）
 */
export type ProposalDraft = {
  id: string
  kind: "agenda" | "task" | "project_task" | "status_change"
  title: string
  detail: string
  owner: string
  due: string
  sources: string[]
  status: "pending"
  project?: string
  milestone?: string
  target?: StatusChangeTarget
}
export type ToolOutcome = { content: string; isError: boolean; refs: SentRef[]; step: ToolStep; blocks?: AssetRefBlock[]; proposal?: ProposalDraft }

/** 工具組。內建：objects（共用物件與檔案）、journal、project、cashflow；外部：interview。 */
export type ToolsetId = "objects" | "journal" | "project" | "cashflow" | "interview"

/**
 * read：只讀；propose：只出草稿、人確認才生效；external_*：呼叫外部服務。
 * 公司 AI 永遠沒有直接寫入的工具（AGENTS.md §11）。
 */
export type ToolKind = "read" | "propose" | "external_read" | "external_propose"

/** 送給模型的工具定義（Anthropic tool 形狀；OpenAI 由 convert.ts 轉）。 */
export type ToolDefinition = {
  readonly name: string
  readonly description: string
  readonly strict: boolean
  readonly eager_input_streaming?: boolean
  readonly input_schema: { readonly type: "object"; readonly additionalProperties: false; readonly required: readonly string[]; readonly properties: Readonly<Record<string, unknown>> }
}

/** 工具執行時拿得到的東西：viewer 權限的語料（含專案），以及接上了的外部服務 client。 */
export type ToolContext = { corpus: JournalCorpus; interview?: InterviewClient }

export type ToolDef = {
  /** 工具庫裡的 id，命名空間＝工具組，例如 journal.search。給人看、給稽核用。 */
  id: string
  toolset: ToolsetId
  /** 給人看的名字（工具庫頁、步驟列）。 */
  label: string
  kind: ToolKind
  risk: "low" | "medium" | "high"
  /** 這支工具讀得到哪一類資料。research_participant＝受訪者資料（RES-042 §5）。 */
  dataClass: "company" | "private" | "research_participant"
  /**
   * 送給模型的定義。definition.name 是模型看到的名字，**上線後不改**：
   * 舊對話的 tool_use 用的是這個名字，改了會接不上，也會讓快取失效。
   */
  definition: ToolDefinition
  input: ZodType
  run: (ctx: ToolContext, input: unknown) => ToolOutcome | Promise<ToolOutcome>
}

export function toolError(tool: string, message: string): ToolOutcome {
  return { content: JSON.stringify({ error: message }), isError: true, refs: [], step: { tool, label: message, hits: 0, failed: true } }
}

/** 用模型看到的名字找工具、驗參數、執行。工具只能從傳進來的這一組裡找：沒給的工具一律當不存在。 */
export async function runToolFrom(tools: readonly ToolDef[], ctx: ToolContext, name: string, rawInput: unknown): Promise<ToolOutcome> {
  const tool = tools.find((t) => t.definition.name === name)
  if (!tool) return toolError(name, `沒有這個工具：${name}`)
  const parsed = tool.input.safeParse(rawInput)
  if (!parsed.success) return toolError(name, "參數不合格式：" + parsed.error.issues.map((i) => i.path.join(".") + " " + i.message).join("；"))
  return tool.run(ctx, parsed.data)
}
