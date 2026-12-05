/**
 * 專案工具讀的資料（RES-042 TL-2）。純函式，不碰資料庫。
 *
 * 來源就是畫面上那一份 store（loadOperatingStore(workspaceId, viewerProfileId)），由 corpus-loader 交過來：
 * 「AI 看得到的 ＝ 你看得到的」只在載入那一處成立，這裡不再判斷權限。
 *
 * 狀態的意思與專案頁一致（pm-status.source.js、pm-shell.source.js 的 pmStageState）：
 *   專案  商機 → 進行中 → 驗收中 → 已結案
 *   期    PLANNED → ACTIVE → ACCEPTED → CLOSED（另有 CANCELLED）
 *   階段  沒有狀態欄，由起訖日與里程碑推導：todo／now／late（過了結束日還有里程碑沒達成）／done
 *   里程碑 open／done
 *   工作  Todo → Doing →（審核任務才有 Review）→ Done
 */

export type ProjectInfo = {
  id: string
  name: string
  client: string
  owner: string
  status: string
  type: string
  start: string
  /** 重要度（RES-034）：0＝未設 */
  tier: number
  next: string
  desc: string
}
export type ProjectTask = {
  id: string
  projectId: string
  title: string
  owner: string
  status: string
  /** TODO 或 REVIEW（審核任務） */
  kind: string
  due: string
  started: string
  done: string
  created: string
  blocker: string
  milestoneId: string
  reviewer: string
  reviewResult: string
}
export type ProjectStage = { id: string; projectId: string; cycleId: string; label: string; start: string; end: string; ordinal: number }
export type ProjectMilestone = { id: string; projectId: string; stageId: string; title: string; due: string; state: "open" | "done"; accept: string
  /** 里程碑底下的目標（store 的 objectives；ECO-2 第二輪） */
  objectives: string[]
}
export type ProjectCycle = { id: string; projectId: string; ordinal: number; title: string; status: string; start: string; end: string }
export type ProjectData = {
  projects: ProjectInfo[]
  tasks: ProjectTask[]
  stages: ProjectStage[]
  milestones: ProjectMilestone[]
  cycles: ProjectCycle[]
}

export const EMPTY_PROJECT_DATA: ProjectData = { projects: [], tasks: [], stages: [], milestones: [], cycles: [] }

type Row = Record<string, unknown>
const list = (store: Record<string, unknown>, key: string): Row[] => (Array.isArray(store[key]) ? (store[key] as Row[]) : [])
const str = (v: unknown) => (typeof v === "string" ? v : "")
const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "")
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0)

/** 從工作台 store 取出專案相關的列。不屬於任何看得到的專案的工作、階段、里程碑一律不收。 */
export function projectDataFromStore(store: Record<string, unknown>): ProjectData {
  const projects: ProjectInfo[] = list(store, "projects")
    .filter((p) => str(p.id))
    .map((p) => ({
      id: str(p.id),
      name: str(p.t) || str(p.id),
      client: str(p.client),
      owner: str(p.owner),
      status: str(p.status) || "商機",
      type: str(p.type),
      start: day(p.start),
      tier: num(p.tier),
      next: str(p.next),
      desc: str(p.desc),
    }))
  const known = new Set(projects.map((p) => p.id))
  const tasks: ProjectTask[] = list(store, "issues")
    .filter((t) => str(t.id) && known.has(str(t.p)))
    .map((t) => ({
      id: str(t.id),
      projectId: str(t.p),
      title: str(t.t) || str(t.id),
      owner: str(t.owner),
      status: str(t.st) || "Todo",
      kind: str(t.kind) || "TODO",
      due: day(t.due),
      started: day(t.started),
      done: day(t.done),
      created: day(t.created),
      blocker: str(t.blocker),
      milestoneId: str(t.msId),
      reviewer: str(t.reviewer),
      reviewResult: str(t.reviewResult),
    }))
  const stages: ProjectStage[] = list(store, "phases")
    .filter((s) => str(s.id) && known.has(str(s.projectId)))
    .map((s) => ({ id: str(s.id), projectId: str(s.projectId), cycleId: str(s.cycleId), label: str(s.label) || str(s.phase), start: day(s.startOn), end: day(s.endOn), ordinal: num(s.ordinal) }))
  const objectivesByMilestone = new Map<string, string[]>()
  for (const o of list(store, "objectives")) {
    const ms = str(o.milestoneId)
    if (!ms || !str(o.title)) continue
    objectivesByMilestone.set(ms, [...(objectivesByMilestone.get(ms) ?? []), str(o.title)])
  }
  const milestones: ProjectMilestone[] = list(store, "milestones")
    .filter((m) => str(m.id) && known.has(str(m.projectId)))
    .map((m) => ({ id: str(m.id), projectId: str(m.projectId), stageId: str(m.phaseId), title: str(m.title) || str(m.id), due: day(m.dueOn), state: m.state === "done" ? "done" : "open", accept: str(m.accept), objectives: objectivesByMilestone.get(str(m.id)) ?? [] }))
  const cycles: ProjectCycle[] = list(store, "phaseCycles")
    .filter((c) => str(c.id) && known.has(str(c.projectId)))
    .map((c) => ({ id: str(c.id), projectId: str(c.projectId), ordinal: num(c.ordinal), title: str(c.title), status: str(c.status) || "PLANNED", start: day(c.startOn), end: day(c.endOn) }))
  return { projects, tasks, stages, milestones, cycles }
}

/** 與 pm-shell 的 pmStageState 相同。 */
export function stageState(stage: ProjectStage, milestones: ProjectMilestone[], today: string): "todo" | "now" | "late" | "done" {
  const open = milestones.filter((m) => m.stageId === stage.id && m.state !== "done").length
  if (stage.end && stage.end < today) return open ? "late" : "done"
  if (stage.start && stage.start <= today) return "now"
  return "todo"
}

export const TASK_STATUS_LABEL: Record<string, string> = { Todo: "待辦", Doing: "進行中", Review: "審核中", Done: "完成" }
export const CYCLE_STATUS_LABEL: Record<string, string> = { PLANNED: "規劃中", ACTIVE: "進行中", ACCEPTED: "已驗收", CLOSED: "已結案", CANCELLED: "已取消" }
export const STAGE_STATE_LABEL = { todo: "未開始", now: "進行中", late: "逾期", done: "已完成" } as const

/** 天數差（b − a），兩個都是 YYYY-MM-DD。 */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86_400_000)
}

/**
 * 可以提案的狀態變更（與專案頁的狀態籤同一套選項與理由規則，pm-status.source.js 的 PM_ST／pmStatusMust）。
 * 階段不在這裡：階段的狀態是改日期，留給人在專案頁按。審核任務的送審、通過、退回要審核人決定，也不在這裡。
 */
export const STATUS_TARGETS = {
  project: { name: "專案", order: ["商機", "進行中", "驗收中", "已結案"], mustTo: ["已結案"] },
  cycle: { name: "期", order: ["PLANNED", "ACTIVE", "ACCEPTED", "CLOSED", "CANCELLED"], mustTo: ["CANCELLED"] },
  milestone: { name: "里程碑", order: ["open", "done"], mustTo: [] as string[] },
  task: { name: "工作", order: ["Todo", "Doing", "Done"], mustTo: [] as string[] },
} as const
export type StatusTarget = keyof typeof STATUS_TARGETS

/** 往回走或改成 mustTo 的值要寫理由。 */
export function statusNeedsReason(target: StatusTarget, from: string, to: string): boolean {
  const cfg = STATUS_TARGETS[target]
  if ((cfg.mustTo as readonly string[]).includes(to)) return true
  const order = cfg.order as readonly string[]
  return order.indexOf(to) < order.indexOf(from)
}

export function statusLabel(target: StatusTarget, value: string): string {
  if (target === "task") return TASK_STATUS_LABEL[value] ?? value
  if (target === "cycle") return CYCLE_STATUS_LABEL[value] ?? value
  if (target === "milestone") return value === "done" ? "已達成" : "未達成"
  return value
}
