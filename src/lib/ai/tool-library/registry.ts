/**
 * 公司 AI 的工具庫（RES-042 §3，Owner 2026-12-04 採納 Q1：一個公司 AI＋工具庫）。
 *
 * TOOL_LIBRARY  所有登記的工具（內建工具組與外部服務工具）
 * AI_PRESETS    「日誌助理」「專案助理」這類入口：一份工具清單＋系統提示。它們不是不同的 agent，
 *               全部走同一個 runner、同一套預算、引用驗證與稽核。
 *
 * 模型每一輪只看得到它那個預設選中的工具；工具清單之外的名字一律當不存在（runToolFrom）。
 */
import { JOURNAL_AI_SYSTEM } from "@/lib/ai/journal-ai/system-prompt"
import { JOURNAL_TOOL_DEFS } from "@/lib/ai/journal-ai/tools"

import { FINANCE_AI_SYSTEM, FINANCE_TOOL_DEFS } from "./toolsets/finance"
import { DRIVE_PROMPT_ADDENDUM, DRIVE_TOOL_DEFS } from "./toolsets/drive"
import { INTERVIEW_PROMPT_ADDENDUM, INTERVIEW_TOOL_DEFS } from "./toolsets/interview"
import { PROJECT_AI_SYSTEM, PROJECT_TOOL_DEFS } from "./toolsets/project"
import type { ToolDef, ToolDefinition, ToolsetId } from "./types"

/** 所有登記的工具。新的工具組（interview…）在這裡加。 */
export const TOOL_LIBRARY: readonly ToolDef[] = [...JOURNAL_TOOL_DEFS, ...PROJECT_TOOL_DEFS, ...INTERVIEW_TOOL_DEFS, ...FINANCE_TOOL_DEFS, ...DRIVE_TOOL_DEFS]

const JOURNAL_TOOL_IDS = ["journal.search", "journal.read_day", "objects.search", "objects.get", "journal.activity", "files.read", "journal.propose_item"] as const

export type AiPresetId = "journal" | "cashflow" | "project"

export type AiPreset = {
  id: AiPresetId
  label: string
  /** 開放了沒有：還沒開放的預設不能建立新對話。 */
  live: boolean
  /** 工具的 id，依序。順序就是送給模型的順序：工具在快取前綴最前面，改順序會讓整段快取失效。 */
  tools: readonly string[]
  /** 系統提示。一字不改才吃得到快取。 */
  system: string
  /** 外部服務接上了才加的工具（加在最後；沒接上時工具清單與快取都不變）。 */
  external?: { interview?: readonly string[] }
}

export const AI_PRESETS: Record<AiPresetId, AiPreset> = {
  journal: { id: "journal", label: "日誌助理", live: true, tools: JOURNAL_TOOL_IDS, system: JOURNAL_AI_SYSTEM },
  // RES-044 FIN-7：只讀封帳快照，只有負責人能開（operating-ai.service.ts 擋成員）
  cashflow: { id: "cashflow", label: "金流助理", live: true, tools: ["finance.months", "finance.period", "finance.projects", ...JOURNAL_TOOL_IDS], system: FINANCE_AI_SYSTEM },
  // 專案工具在前（入口的重點），日誌與物件工具照樣帶著：專案的脈絡常在日誌裡（RES-042 §3.3）。
  project: {
    id: "project",
    label: "專案助理",
    live: true,
    tools: ["project.list", "project.get", "project.risks", "project.propose_task", "project.propose_status", ...JOURNAL_TOOL_IDS],
    system: PROJECT_AI_SYSTEM,
    // 訪談 AI 先只給專案助理：商務需求訪談多半跟專案有關（RES-042 §5，Q2 未定前不擴大）
    external: { interview: ["interview.list", "interview.get", "interview.ask"] },
  },
}

export function isAiPresetId(id: string): id is AiPresetId {
  return Object.prototype.hasOwnProperty.call(AI_PRESETS, id)
}

/** 開放中的預設（建立對話時檢查）。 */
export function livePresetIds(): AiPresetId[] {
  return (Object.values(AI_PRESETS) as AiPreset[]).filter((p) => p.live).map((p) => p.id)
}

/**
 * 這個預設拿到哪些工具。未知的預設回日誌助理那一組 —— 舊對話的 agent 欄位一律是 journal，
 * 這樣即使資料庫裡出現沒登記的值，也只會拿到最保守、早已上線的那一組。
 */
export function presetFor(presetId: string): AiPreset {
  return isAiPresetId(presetId) && AI_PRESETS[presetId].tools.length ? AI_PRESETS[presetId] : AI_PRESETS.journal
}

function lookup(id: string): ToolDef {
  const tool = TOOL_LIBRARY.find((t) => t.id === id)
  if (!tool) throw new Error(`工具庫沒有登記這支工具：${id}`)
  return tool
}

/** 工作模式（A-03）連結了雲端資料夾才加的工具：放在最後，聊天模式的工具清單與快取不變。 */
export const DRIVE_TOOL_IDS = ["drive.list", "drive.read"] as const

export function toolsForPreset(presetId: string, external: { interview?: boolean; drive?: boolean } = {}): ToolDef[] {
  const preset = presetFor(presetId)
  const extra = external.interview ? (preset.external?.interview ?? []) : []
  return [...preset.tools, ...extra, ...(external.drive ? DRIVE_TOOL_IDS : [])].map(lookup)
}

/** 這一輪實際要用的工具與系統提示（外部服務接上了、工作模式連了資料夾，才加它們的工具與提示）。 */
export function presetRuntime(presetId: string, external: { interview?: boolean; drive?: boolean } = {}): { tools: ToolDef[]; system: string } {
  const preset = presetFor(presetId)
  const interview = !!external.interview && !!preset.external?.interview?.length
  const drive = !!external.drive
  return { tools: toolsForPreset(presetId, { interview, drive }), system: preset.system + (interview ? INTERVIEW_PROMPT_ADDENDUM : "") + (drive ? DRIVE_PROMPT_ADDENDUM : "") }
}

/** 送給模型的工具定義（Anthropic 形狀）。 */
export function toolDefinitions(tools: readonly ToolDef[]): ToolDefinition[] {
  return tools.map((t) => t.definition)
}

/** 依工具組分組，給之後的工具庫頁與 manifest 用。 */
export function toolsByToolset(): Record<ToolsetId, ToolDef[]> {
  const out: Record<ToolsetId, ToolDef[]> = { objects: [], journal: [], project: [], cashflow: [], interview: [], drive: [] }
  for (const t of TOOL_LIBRARY) out[t.toolset].push(t)
  return out
}

/**
 * 每支工具讀到的資料屬於哪一類（第 19 輪 · 長期記憶的來源判斷，安全驗證 B1）。
 *   team       讀的是提問者看得到的公司資料（日誌、物件、專案、雲端）：讀了哪些私人項目由分享前清單同一條規則判斷
 *   interview  訪談 AI（外部）：讀過就只能記成私人記憶
 *   finance    金流：只在負責人的金流對話
 *   private    其他一律當成敏感（沒登記在這裡的新工具也是這一類：失效即收緊）
 * 判斷用的是步驟裡的工具名（模型看到的名字），不比對字串片段。
 */
export type ToolSensitivity = "team" | "interview" | "finance" | "private"
export const TOOL_SENSITIVITY: Readonly<Record<string, ToolSensitivity>> = {
  "journal.search": "team",
  "journal.read_day": "team",
  "objects.search": "team",
  "objects.get": "team",
  "journal.activity": "team",
  "files.read": "team",
  "journal.propose_item": "team",
  "project.list": "team",
  "project.get": "team",
  "project.risks": "team",
  "project.propose_task": "team",
  "project.propose_status": "team",
  "drive.list": "team",
  "drive.read": "team",
  "interview.list": "interview",
  "interview.get": "interview",
  "interview.ask": "interview",
  "finance.months": "finance",
  "finance.period": "finance",
  "finance.projects": "finance",
}

/** 步驟裡記的工具名（definition.name）→ 資料類別。沒登記的工具、認不得的名字一律 private。 */
export function toolSensitivityByName(name: unknown): ToolSensitivity {
  if (typeof name !== "string" || !name) return "private"
  const tool = TOOL_LIBRARY.find((t) => t.definition.name === name || t.id === name)
  return (tool && TOOL_SENSITIVITY[tool.id]) || "private"
}
