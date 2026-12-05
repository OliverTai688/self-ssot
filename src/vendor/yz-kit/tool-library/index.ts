// 產生的檔案，不要手改：來自 yz-ecosystem-kit@20bdae869640 packages/tool-library。
// 要改請改 kit，再跑 kit 的 scripts/sync-into.mjs（RES-046 ECO-3）。
/**
 * @yz-kit/tool-library — 組織 AI 工具的共用形狀（圓展 RES-042 §3）。
 *
 * 一個組織 AI＋一座工具庫：內建工具組與外部服務工具都登記成 ToolDef，回同一種 ToolOutcome，
 * 所以引用驗證、步驟列、提案卡不必分工具處理。「助理」只是工具組的預設組合，共用同一個 runner。
 *
 * 這裡只有形狀與執行入口；每個組織自己的 context（語料、外部 client）與提案形狀由型別參數帶進來。
 */
import type { ZodType } from "zod"

export type SentRef = { cite: string; label: string; chars: number }
/** failed：這一步出錯（工具錯誤、外部服務拒絕）。用量統計只算成功的。 */
export type ToolStep = { tool: string; label: string; hits: number; failed?: true }

/** 工具的回傳。Extra 是組織自己的附加欄位（例如檔案區塊、提案草稿）。 */
export type ToolOutcome<Extra extends object = object> = { content: string; isError: boolean; refs: SentRef[]; step: ToolStep } & Partial<Extra>

/**
 * read：只讀；propose：只出草稿、人確認才生效；external_*：呼叫外部服務。
 * 組織 AI 永遠沒有直接寫入的工具。
 */
export type ToolKind = "read" | "propose" | "external_read" | "external_propose"

/** 這支工具讀得到哪一類資料。research_participant＝受訪者資料，永遠不出組織。 */
export type ToolDataClass = "company" | "private" | "research_participant"

/** 送給模型的工具定義（Anthropic tool 形狀）。 */
export type ToolDefinition = {
  readonly name: string
  readonly description: string
  readonly strict: boolean
  readonly eager_input_streaming?: boolean
  readonly input_schema: { readonly type: "object"; readonly additionalProperties: false; readonly required: readonly string[]; readonly properties: Readonly<Record<string, unknown>> }
}

export type ToolDef<Ctx, Outcome extends ToolOutcome = ToolOutcome, Toolset extends string = string> = {
  /** 工具庫裡的 id，命名空間＝工具組，例如 journal.search。給人看、給稽核用。 */
  id: string
  toolset: Toolset
  /** 給人看的名字（工具庫頁、步驟列）。 */
  label: string
  kind: ToolKind
  risk: "low" | "medium" | "high"
  dataClass: ToolDataClass
  /**
   * 送給模型的定義。definition.name 是模型看到的名字，**上線後不改**：
   * 舊對話的 tool_use 用的是這個名字，改了會接不上，也會讓快取失效。
   */
  definition: ToolDefinition
  input: ZodType
  run: (ctx: Ctx, input: unknown) => Outcome | Promise<Outcome>
}

export function toolError(tool: string, message: string): ToolOutcome {
  return { content: JSON.stringify({ error: message }), isError: true, refs: [], step: { tool, label: message, hits: 0, failed: true } }
}

/** 用模型看到的名字找工具、驗參數、執行。工具只能從傳進來的這一組裡找：沒給的工具一律當不存在。 */
export async function runToolFrom<Ctx, Outcome extends ToolOutcome>(
  tools: readonly ToolDef<Ctx, Outcome, string>[],
  ctx: Ctx,
  name: string,
  rawInput: unknown,
): Promise<Outcome | ToolOutcome> {
  const tool = tools.find((t) => t.definition.name === name)
  if (!tool) return toolError(name, `沒有這個工具：${name}`)
  const parsed = tool.input.safeParse(rawInput)
  if (!parsed.success) return toolError(name, "參數不合格式：" + parsed.error.issues.map((i) => i.path.join(".") + " " + i.message).join("；"))
  return tool.run(ctx, parsed.data)
}
