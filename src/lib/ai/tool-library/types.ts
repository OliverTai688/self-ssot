/**
 * 公司 AI 工具庫的共用形狀（RES-042 §3）。
 *
 * 一個公司 AI＋一座工具庫：日誌、專案、金流是內建工具組，訪談 AI 之類的外部服務是外部工具。
 * 「日誌助理」「專案助理」只是工具組的預設組合（registry.ts 的 AI_PRESETS），共用同一個 runner。
 *
 * 每支工具回同一種 ToolOutcome（沿用日誌 AI 的形狀），所以引用驗證、步驟列、提案卡不必分工具處理。
 */
import { runToolFrom as kitRunToolFrom, toolError as kitToolError, type ToolDef as KitToolDef, type ToolOutcome as KitToolOutcome } from "@yz-kit/tool-library"

import type { JournalCorpus } from "@/lib/ai/journal-ai/corpus"

import type { DriveToolClient } from "./toolsets/drive"
import type { InterviewClient } from "./toolsets/interview"

// 形狀與執行入口在共用套件 @yz-kit/tool-library（RES-046 ECO-3）；這裡放圓展自己的 context、提案與工具組。
export type { SentRef, ToolStep, ToolKind, ToolDefinition } from "@yz-kit/tool-library"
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
/** 圓展的工具回傳：共用形狀加上檔案區塊與提案草稿。 */
export type ToolOutcome = KitToolOutcome<{ blocks: AssetRefBlock[]; proposal: ProposalDraft }>

/** 工具組。內建：objects（共用物件與檔案）、journal、project、cashflow、drive（工作模式的雲端資料夾）；外部：interview。 */
export type ToolsetId = "objects" | "journal" | "project" | "cashflow" | "interview" | "drive"

/** 工具執行時拿得到的東西：viewer 權限的語料（含專案），以及接上了的外部服務 client。 */
export type ToolContext = { corpus: JournalCorpus; interview?: InterviewClient; drive?: DriveToolClient }

/** 圓展的工具：context 是 viewer 權限的語料與外部 client，工具組是 ToolsetId。 */
export type ToolDef = KitToolDef<ToolContext, ToolOutcome, ToolsetId>

export function toolError(tool: string, message: string): ToolOutcome {
  return kitToolError(tool, message)
}

/** 用模型看到的名字找工具、驗參數、執行。工具只能從傳進來的這一組裡找：沒給的工具一律當不存在。 */
export async function runToolFrom(tools: readonly ToolDef[], ctx: ToolContext, name: string, rawInput: unknown): Promise<ToolOutcome> {
  return kitRunToolFrom(tools, ctx, name, rawInput)
}
