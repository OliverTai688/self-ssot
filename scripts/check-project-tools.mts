/**
 * 公司 AI 專案工具（RES-042 TL-2）純邏輯的驗收：從工作台 store 取資料、五支工具、風險規則、提案驗證、專案助理預設。
 *
 *   pnpm ops:project-tools:check
 *
 * 權限不在這裡驗：store 由 loadOperatingStore 用 viewer 的權限載入，這裡拿到的已經是「看得到的那一份」。
 */
import { createHash } from 'node:crypto'

import type { JournalCorpus } from '../src/lib/ai/journal-ai/corpus'
import { JOURNAL_AI_SYSTEM } from '../src/lib/ai/journal-ai/system-prompt'
import { projectDataFromStore, stageState, statusNeedsReason } from '../src/lib/ai/tool-library/project-data'
import { AI_PRESETS, presetFor, toolDefinitions, toolsForPreset } from '../src/lib/ai/tool-library/registry'
import { PROJECT_AI_TOOLS, projectRisks } from '../src/lib/ai/tool-library/toolsets/project'
import { runToolFrom } from '../src/lib/ai/tool-library/types'

const results: [string, string, string][] = []
const ok = (name: string, cond: boolean, extra?: string) => results.push([cond ? 'PASS' : 'FAIL', name, cond ? '' : extra ?? ''])

const TODAY = '2026-12-04'
// 形狀與 loadOperatingStore 回傳的一致（operating-store.service.ts 的 projects／issues／phases／milestones／phaseCycles）
const store = {
  projects: [
    { id: 'PRJ-01', t: '鑫判官網', client: '鑫判', owner: 'yz', status: '進行中', type: '產品交付型', start: '2026-10-01', tier: 3, next: '設計稿確認', desc: '官網改版' },
    { id: 'PRJ-02', t: '行銷月報', client: '霽雲', owner: 'lily', status: '商機', type: '', start: '—', tier: 0, next: '', desc: '' },
    { id: 'PRJ-03', t: '舊案', client: '', owner: 'yz', status: '已結案', type: '', start: '2026-01-01', tier: 1, next: '', desc: '' },
  ],
  issues: [
    { id: 'ISS-1', t: '設計稿第一版', p: 'PRJ-01', owner: 'lily', st: 'Doing', kind: 'TODO', due: '2026-11-30', started: '2026-11-20', done: '', created: '2026-11-18', blocker: '', msId: 'MS-1', reviewer: '', reviewResult: '' },
    { id: 'ISS-2', t: '文案到齊', p: 'PRJ-01', owner: '', st: 'Todo', kind: 'TODO', due: '2026-12-10', started: '', done: '', created: '2026-11-18', blocker: '等客戶給素材', msId: '', reviewer: '', reviewResult: '' },
    { id: 'ISS-3', t: '部署環境', p: 'PRJ-01', owner: 'yz', st: 'Doing', kind: 'TODO', due: '', started: '2026-11-01', done: '', created: '2026-10-30', blocker: '', msId: '', reviewer: '', reviewResult: '' },
    { id: 'ISS-4', t: '需求書', p: 'PRJ-01', owner: 'yz', st: 'Done', kind: 'TODO', due: '2026-10-15', started: '2026-10-02', done: '2026-10-14', created: '2026-10-01', blocker: '', msId: '', reviewer: '', reviewResult: '' },
    { id: 'ISS-5', t: '驗收報告送審', p: 'PRJ-01', owner: 'lily', st: 'Review', kind: 'REVIEW', due: '2026-12-20', started: '2026-12-01', done: '', created: '2026-12-01', blocker: '', msId: '', reviewer: 'yz', reviewResult: 'IN_REVIEW' },
    { id: 'ISS-9', t: '沒有專案的工作', p: '', owner: 'yz', st: 'Todo', kind: 'TODO', due: '2026-01-01' },
    { id: 'ISS-8', t: '舊案的逾期工作', p: 'PRJ-03', owner: 'yz', st: 'Todo', kind: 'TODO', due: '2026-02-01' },
  ],
  phases: [
    { id: 'PH-1', projectId: 'PRJ-01', phase: 'contract', label: '簽約', startOn: '2026-10-01', endOn: '2026-10-20', cycleId: 'CY-1', ordinal: 1 },
    { id: 'PH-2', projectId: 'PRJ-01', phase: 'execution', label: '執行', startOn: '2026-10-21', endOn: '2026-11-30', cycleId: 'CY-1', ordinal: 2 },
    { id: 'PH-3', projectId: 'PRJ-01', phase: 'acceptance', label: '驗收', startOn: '2026-12-15', endOn: '2026-12-31', cycleId: 'CY-1', ordinal: 3 },
  ],
  milestones: [
    { id: 'MS-1', projectId: 'PRJ-01', phaseId: 'PH-2', title: 'M05 設計稿', dueOn: '2026-11-28', state: 'open', accept: '客戶確認' },
    { id: 'MS-2', projectId: 'PRJ-01', phaseId: 'PH-1', title: 'M02 回簽', dueOn: '2026-10-18', state: 'done', accept: '' },
    { id: 'MS-3', projectId: 'PRJ-01', phaseId: 'PH-3', title: 'M08 驗收', dueOn: '', state: 'open', accept: '' },
  ],
  phaseCycles: [{ id: 'CY-1', projectId: 'PRJ-01', ordinal: 1, title: '第一期', status: 'ACTIVE', startOn: '2026-10-01', endOn: '2026-12-31' }],
}
const data = projectDataFromStore(store)
const corpus: JournalCorpus = { viewer: 'yz', seats: ['yz', 'lily'], lines: [], dayTitles: {}, objects: [], activity: [], today: TODAY, projects: data }
const tools = toolsForPreset('project')
const run = (name: string, input: unknown) => runToolFrom(tools, { corpus }, name, input)
const body = (o: { content: string }) => JSON.parse(o.content)

/* 資料 */
ok('D1 沒有專案或專案看不到的工作不收', data.tasks.every((t) => t.projectId) && !data.tasks.some((t) => t.id === 'ISS-9'))
ok('D2 欄位對應（st→status、msId→milestoneId、phaseId→stageId）', data.tasks.find((t) => t.id === 'ISS-1')?.status === 'Doing' && data.tasks.find((t) => t.id === 'ISS-1')?.milestoneId === 'MS-1' && data.milestones.find((m) => m.id === 'MS-1')?.stageId === 'PH-2')
ok('D3 「—」不是日期', data.projects.find((p) => p.id === 'PRJ-02')?.start === '')
const ph2 = data.stages.find((s) => s.id === 'PH-2')!
ok('D4 階段狀態與 pmStageState 一致：過了結束日還有里程碑 → late', stageState(ph2, data.milestones, TODAY) === 'late' && stageState(data.stages.find((s) => s.id === 'PH-1')!, data.milestones, TODAY) === 'done' && stageState(data.stages.find((s) => s.id === 'PH-3')!, data.milestones, TODAY) === 'todo')

/* list_projects */
const lp = await run('list_projects', { query: null, status: null })
const lpb = body(lp)
ok('P1 進行中在前、已結案在後', lpb.projects[0].cite === 'project:PRJ-01' && lpb.projects.at(-1).cite === 'project:PRJ-03', JSON.stringify(lpb.projects.map((p: { cite: string }) => p.cite)))
const p1 = lpb.projects[0]
ok('P2 未完成／逾期的工作與里程碑數', p1.openTasks === 4 && p1.overdueTasks === 1 && p1.openMilestones === 2 && p1.overdueMilestones === 1, JSON.stringify(p1))
ok('P3 目前階段＝第一個進行中或逾期的，附 cite 並進允許集合', p1.stage?.label === '執行' && p1.stage?.state === '逾期' && p1.stage?.cite === 'phase:PH-2' && lp.refs.some((r) => r.cite === 'phase:PH-2'))
ok('P4 每個專案的 cite 進允許引用集合', lp.refs.filter((r) => r.cite.startsWith('project:')).length === 3)
ok('P5 狀態與關鍵字篩選', body(await run('list_projects', { query: null, status: '商機' })).total === 1 && body(await run('list_projects', { query: '鑫判', status: null })).projects[0]?.cite === 'project:PRJ-01')
ok('P6 不合格的狀態被擋', (await run('list_projects', { query: null, status: '暫停' })).isError)
const noToday = await runToolFrom(tools, { corpus: { ...corpus, today: undefined } }, 'list_projects', { query: null, status: null })
ok('P7 沒有今天日期時說查不了，不亂算', noToday.isError)

/* get_project */
const gp = await run('get_project', { cite: 'project:PRJ-01' })
const gpb = body(gp)
ok('G1 未完成的工作依到期日排序、附 issue cite', gpb.openTasks.map((t: { cite: string }) => t.cite).join() === 'issue:ISS-1,issue:ISS-2,issue:ISS-5,issue:ISS-3', gpb.openTasks.map((t: { cite: string }) => t.cite).join())
ok('G2 逾期標記、里程碑名稱、卡點、審核任務', gpb.openTasks[0].overdue === true && gpb.openTasks[0].milestone === 'M05 設計稿' && gpb.openTasks[1].blocker === '等客戶給素材' && gpb.openTasks[2].review?.reviewer === 'yz')
ok('G3 里程碑、期、階段都有自己的 cite（TL-2b）', gpb.milestones.every((m: { cite: string }) => m.cite.startsWith('milestone:')) && gpb.cycles[0].cite === 'cycle:CY-1' && gpb.cycles[0].statusLabel === '進行中' && gpb.stages.every((x: { cite: string }) => x.cite.startsWith('phase:')))
ok('G4 完成的工作只給數量與最近幾件', gpb.doneTasks.total === 1 && gpb.doneTasks.recent[0].cite === 'issue:ISS-4')
ok('G5 專案、工作、里程碑、期、階段的 cite 都進允許集合', ['project:PRJ-01', 'issue:ISS-1', 'milestone:MS-1', 'cycle:CY-1', 'phase:PH-2'].every((c) => gp.refs.some((r) => r.cite === c)))
ok('G6 找不到的專案回錯誤、不洩漏', (await run('get_project', { cite: 'project:PRJ-99' })).isError && (await run('get_project', { cite: 'issue:ISS-1' })).isError)

/* project_risks */
const groups = projectRisks(data, TODAY)
const kinds = (groups.find((g) => g.project.id === 'PRJ-01')?.risks ?? []).map((r) => r.kind)
ok('R1 逾期工作、逾期里程碑、階段逾期、進行太久、卡點、沒有負責人、里程碑沒有日期', ['逾期工作', '逾期里程碑', '階段逾期', '進行太久', '有卡點', '沒有負責人', '里程碑沒有日期'].every((k) => kinds.includes(k)), kinds.join())
ok('R2 嚴重的排前面', groups[0].risks[0].level === 'high')
ok('R3 已結案的專案不看（除非指定）', !groups.some((g) => g.project.id === 'PRJ-03') && projectRisks(data, TODAY, 'PRJ-03')[0].risks.length === 1)
ok('R4 已完成的工作不算逾期', !(groups[0].risks.some((r) => r.cite === 'issue:ISS-4')))
const pr = await run('project_risks', { cite: null })
ok('R5 工具回傳總數與 cite', body(pr).total === groups.reduce((n, g) => n + g.risks.length, 0) && pr.refs.some((r) => r.cite === 'issue:ISS-1'))
ok('R6 里程碑與階段的風險引用它們自己（TL-2b）', groups[0].risks.some((r) => r.kind === '逾期里程碑' && r.cite === 'milestone:MS-1') && groups[0].risks.some((r) => r.kind === '階段逾期' && r.cite === 'phase:PH-2') && pr.refs.some((r) => r.cite === 'milestone:MS-1') && pr.refs.some((r) => r.cite === 'phase:PH-2'))

/* propose_project_task */
const pt = await run('propose_project_task', { project: 'project:PRJ-01', title: '補設計稿第二版', detail: '依客戶意見', owner: 'lily', due: '2026-12-12', milestone: 'milestone:MS-1', sources: ['issue:ISS-1', 'bad source'] })
ok('T1 草擬專案工作：只是草稿，帶專案與里程碑', !pt.isError && pt.proposal?.kind === 'project_task' && pt.proposal.project === 'PRJ-01' && pt.proposal.milestone === 'MS-1' && pt.proposal.status === 'pending', pt.content)
ok('T2 sources 只留 cite 形狀的', JSON.stringify(pt.proposal?.sources) === JSON.stringify(['issue:ISS-1']))
ok('T3 負責人不是席位時改成提問者', (await run('propose_project_task', { project: 'project:PRJ-01', title: 'x', detail: null, owner: 'stranger', due: null, milestone: null, sources: [] })).proposal?.owner === 'yz')
ok('T4 里程碑不在這個專案底下被擋', (await run('propose_project_task', { project: 'project:PRJ-02', title: 'x', detail: null, owner: null, due: null, milestone: 'milestone:MS-1', sources: [] })).isError)
ok('T5 已結案的專案不能加工作', (await run('propose_project_task', { project: 'project:PRJ-03', title: 'x', detail: null, owner: null, due: null, milestone: null, sources: [] })).isError)

/* propose_status_change */
const sc = (target: string, to: string, reason: string | null = null) => run('propose_status_change', { target, to, reason, sources: [] })
const fw = await sc('project:PRJ-01', '驗收中')
ok('S1 往前推進不必理由', !fw.isError && fw.proposal?.kind === 'status_change' && fw.proposal.target?.ent === 'project' && fw.proposal.target.from === '進行中' && fw.proposal.title === '鑫判官網：進行中 → 驗收中')
ok('S2 結案一定要理由', (await sc('project:PRJ-01', '已結案')).isError && !(await sc('project:PRJ-01', '已結案', '客戶驗收完成')).isError)
ok('S3 往回改一定要理由', (await sc('issue:ISS-1', 'Todo')).isError && (await sc('cycle:CY-1', 'PLANNED')).isError && !(await sc('issue:ISS-1', 'Done')).isError)
ok('S4 期取消要理由', (await sc('cycle:CY-1', 'CANCELLED')).isError && statusNeedsReason('cycle', 'ACTIVE', 'CANCELLED'))
ok('S5 里程碑達成', (await sc('milestone:MS-1', 'done')).proposal?.target?.toLabel === '已達成')
ok('S6 審核任務不能提案', (await sc('issue:ISS-5', 'Done')).isError)
ok('S7 不合格的值、同一個值、找不到的對象都被擋', (await sc('issue:ISS-1', '完成')).isError && (await sc('project:PRJ-01', '進行中')).isError && (await sc('issue:ISS-99', 'Done')).isError && (await sc('phase:PH-2', 'done')).isError)
ok('S8 提案帶所屬專案', (await sc('milestone:MS-1', 'done')).proposal?.project === 'PRJ-01')

/* 預設 */
ok('A1 專案助理開放、專案工具在前、日誌工具照樣帶著', AI_PRESETS.project.live && toolDefinitions(tools).map((t) => t.name).slice(0, 5).join() === 'list_projects,get_project,project_risks,propose_project_task,propose_status_change' && toolDefinitions(tools).some((t) => t.name === 'search_journal'))
ok('A2 專案助理用自己的系統提示；日誌助理的系統提示不變', presetFor('project').system !== JOURNAL_AI_SYSTEM && presetFor('journal').system === JOURNAL_AI_SYSTEM)
ok('A3 日誌助理的工具不含專案工具（既有對話的快取不變）', !toolDefinitions(toolsForPreset('journal')).some((t) => t.name.includes('project')))
ok('A4 工具名合 Anthropic 規則、全部 strict', PROJECT_AI_TOOLS.every((t) => /^[a-zA-Z0-9_-]{1,64}$/.test(t.name) && t.strict && t.input_schema.additionalProperties === false))
ok('A5 schema 的 required 列出所有欄位（strict 的要求）', PROJECT_AI_TOOLS.every((t) => JSON.stringify([...t.input_schema.required].sort()) === JSON.stringify(Object.keys(t.input_schema.properties).sort())))
console.log('project preset tools sha', createHash('sha256').update(JSON.stringify(toolDefinitions(tools))).digest('hex').slice(0, 12))

const failed = results.filter((r) => r[0] === 'FAIL')
for (const [s, n, e] of results) console.log(`${s}  ${n}${e ? '  → ' + e : ''}`)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
if (failed.length) process.exit(1)
