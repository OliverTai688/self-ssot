/**
 * 物件登錄與覆蓋率檢查（RES-046 §6 · ECO-2）。
 *
 *   pnpm ops:object-coverage:check          檢查並印出覆蓋率表
 *
 * 檢查：
 *   C1  operating store 的每一格都在 STORE_COVERAGE 分好類（新增欄位沒分類就失敗 —— 模組要登記才算完工）
 *   C2  STORE_COVERAGE 沒有 store 裡已經不存在的格子
 *   C3  OBJECT_REGISTRY 與 STORE_COVERAGE 的 object 分類一一對應（型別、storeKey 一致）
 *   C4  物件型別順序與 OBJECT_TYPES（search_objects 的 enum）一致
 *   C5  corpusObjectsFromStore 與 ECO-2 之前的寫法輸出完全相同（一般與共享對話兩種）
 *
 * store 的欄位直接從 operating-store.service.ts 的原始碼讀（`const store: OperatingStore = {` 那一層），
 * 不連資料庫。讀到的欄位少於 30 個就當解析失敗，不會默默通過。
 */
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'

import { flattenObject, OBJECT_TYPE_LABEL, OBJECT_TYPES, type CorpusObject, type ObjectType, type RawBlock } from '../src/lib/ai/journal-ai/corpus'
import { corpusObjectsFromStore, coverageRows, coverageSummary, EXTRA_OBJECT_TYPES, OBJECT_REGISTRY, OBJECT_TYPE_DEFS, STORE_COVERAGE } from '../src/lib/ai/object-registry/index'
import { projectDataFromStore } from '../src/lib/ai/tool-library/project-data'

const results: [string, string, string][] = []
const ok = (name: string, cond: boolean, extra = '') => results.push([cond ? 'PASS' : 'FAIL', name, cond ? '' : extra])

/* ---------- store 的欄位（從原始碼） ---------- */

function storeKeysFromSource(): string[] {
  const src = readFileSync(new URL('../src/lib/services/operating-store.service.ts', import.meta.url), 'utf8').split('\n')
  const start = src.findIndex((l) => l.includes('const store: OperatingStore = {'))
  if (start < 0) return []
  const keys: string[] = []
  for (let i = start + 1; i < src.length; i++) {
    const line = src[i]
    if (/^  \}/.test(line)) break // store 物件結束（兩格縮排的右大括號）
    const m = /^    ([A-Za-z_]\w*)(?=[:,]|$)/.exec(line)
    if (m) keys.push(m[1])
  }
  return keys
}

const storeKeys = storeKeysFromSource()
ok('store 欄位解析（至少 30 個）', storeKeys.length >= 30, `只讀到 ${storeKeys.length} 個：${storeKeys.join(', ')}`)
const unclassified = storeKeys.filter((k) => !(k in STORE_COVERAGE))
ok('C1 每一格都已分類', unclassified.length === 0, `沒分類：${unclassified.join(', ')}（請在 src/lib/ai/object-registry/index.ts 的 STORE_COVERAGE 加上）`)
const stale = Object.keys(STORE_COVERAGE).filter((k) => !storeKeys.includes(k))
ok('C2 沒有過期的分類', stale.length === 0, `store 已沒有：${stale.join(', ')}`)

/* ---------- 登錄與分類一致 ---------- */

const mismatch: string[] = []
for (const def of OBJECT_TYPE_DEFS) {
  const c = STORE_COVERAGE[def.storeKey]
  if (!c || c.use !== 'object' || c.type !== def.type) mismatch.push(`${def.type}→${def.storeKey}`)
  if (c && c.module !== def.module) mismatch.push(`${def.type} 模組不一致（${def.module}／${c.module}）`)
}
for (const [key, c] of Object.entries(STORE_COVERAGE)) {
  if (c.use === 'object' && OBJECT_REGISTRY[c.type]?.storeKey !== key) mismatch.push(`${key} 標 object:${c.type} 但登錄表不是這一格`)
}
ok('C3 登錄表與分類一致', mismatch.length === 0, mismatch.join('；'))
ok('C4 型別順序：先 OBJECT_TYPES（search_objects 的 enum），再接只進語料的型別', isDeepStrictEqual(OBJECT_TYPE_DEFS.map((d) => d.type), [...OBJECT_TYPES, ...EXTRA_OBJECT_TYPES]))
ok('C4 只進語料的型別不在 enum 裡（工具定義不變）', EXTRA_OBJECT_TYPES.every((t) => !(OBJECT_TYPES as readonly string[]).includes(t)))

/* ---------- C5：與 ECO-2 之前的寫法等價 ---------- */

// ECO-2 之前 corpus-loader.ts 的物件段落，原樣保留做對照
function legacyObjects(store: Record<string, unknown>, companyOnly: boolean): CorpusObject[] {
  type Row = Record<string, unknown>
  const list = (s: Record<string, unknown>, key: string): Row[] => (Array.isArray(s[key]) ? (s[key] as Row[]) : [])
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  const TEXTY = (t: unknown) => t !== 'divider' && t !== 'obj'
  const DOC_SUBTYPE_LABEL: Record<string, string> = { agenda: '議題', meeting: '會議紀錄', interview: '訪談稿', standup: 'Standup', review: '回顧' }
  function docObjectText(d: Row): string {
    const parts: string[] = []
    const secs = Array.isArray(d.secs) ? (d.secs as Row[]) : []
    for (const sec of secs) {
      if (str(sec.title)) parts.push(`## ${str(sec.title)}`)
      const blocks = Array.isArray(sec.blocks) ? (sec.blocks as RawBlock[]) : []
      if (blocks.length) for (const b of blocks) { if (TEXTY(b.t) && typeof b.text === 'string' && b.text.trim()) parts.push(b.text) }
      else if (str(sec.text)) parts.push(str(sec.text))
    }
    if (d.agenda) parts.push(flattenObject(d.agenda, 4000))
    return parts.join('\n')
  }
  const commentsByParent = new Map<string, CorpusObject['comments']>()
  for (const c of list(store, 'objectComments')) {
    const parent = str(c.parent)
    if (!parent) continue
    const bucket = commentsByParent.get(parent) ?? []
    bucket.push({ who: str(c.w), text: str(c.x), day: str(c.day) })
    commentsByParent.set(parent, bucket)
  }
  const objects: CorpusObject[] = []
  const add = (ty: ObjectType, rid: string, name: string, day: string, body: string, label?: string) => {
    if (!rid) return
    objects.push({ ty, rid, label: label ?? OBJECT_TYPE_LABEL[ty], name: name || rid, day, body, comments: commentsByParent.get(rid) ?? [] })
  }
  for (const d of list(store, 'docObjects')) add('doc_object', str(d.id), str(d.title), str(d.day), docObjectText(d), DOC_SUBTYPE_LABEL[str(d.type)] ?? OBJECT_TYPE_LABEL.doc_object)
  for (const x of list(store, 'issues')) add('issue', str(x.id), str(x.t), str(x.created), flattenObject(x))
  for (const x of list(store, 'projects')) add('project', str(x.id), str(x.t), '', flattenObject(x))
  for (const x of list(store, 'decisions')) add('decision', str(x.id), str(x.t), str(x.d), flattenObject(x))
  for (const x of list(store, 'txns')) add('txn', str(x.id), str(x.t), str(x.d), flattenObject(x))
  for (const x of list(store, 'assets')) if (!companyOnly || str(x.space) === 'team') add('asset', str(x.id), str(x.name), str(x.day), [str(x.name), `kind: ${str(x.kind)}`, str(x.text)].filter(Boolean).join('\n'))
  for (const x of list(store, 'links')) if (!companyOnly || str(x.space) === 'team') add('link', str(x.id), str(x.title), str(x.day), [str(x.title), str(x.url), str(x.note)].filter(Boolean).join('\n'))
  return objects
}

const fixture: Record<string, unknown> = {
  docObjects: [
    { id: 'MTG-3', type: 'meeting', title: '週會', day: '2026-12-01', secs: [{ title: '結論', blocks: [{ t: 'p', text: '報價分兩期' }, { t: 'divider' }, { t: 'obj', text: 'x' }] }, { title: '', text: '舊格式的段落' }], agenda: { items: ['議題 A'] } },
    { id: 'AGD-9', type: 'agenda', title: '', day: '2026-12-02', secs: [] },
    { id: 'X-1', type: 'unknown_kind', title: '未知型別', day: '2026-12-02', secs: [] },
    { id: '', type: 'meeting', title: '沒有 id 的不收', day: '2026-12-02' },
  ],
  issues: [{ id: 'ISS-12', t: '寄出報價', p: 'PRJ-1', created: '2026-11-30', st: 'Doing' }, { t: '沒有 id' }],
  projects: [{ id: 'PRJ-1', t: '鑫判導入', status: 'active', delivery: [] }],
  decisions: [{ id: 'DEC-31', t: '分期付款', d: '2026-12-01' }],
  txns: [{ id: 'TX-1', t: '第一期', d: '2026-12-03', amt: 100000 }],
  assets: [
    { id: 'AST-1', name: '報價單.pdf', kind: 'pdf', day: '2026-12-03', space: 'team', text: '內文' },
    { id: 'AST-2', name: '私人筆記.pdf', kind: 'pdf', day: '2026-12-03', space: 'personal', text: '' },
  ],
  links: [
    { id: 'LNK-1', title: '官網', url: 'https://example.com', note: '', day: '2026-12-01', space: 'team' },
    { id: 'LNK-2', title: '私人連結', url: 'https://example.org', note: '備註', day: '2026-12-01', space: 'personal' },
  ],
  objectComments: [{ parent: 'ISS-12', w: 'lily', x: '已寄', day: '2026-12-04' }, { parent: '', w: 'yz', x: '沒有 parent 的不收' }],
  goals: [{ id: 'G-1', t: '不在物件登錄裡的格子不進語料' }],
  occasions: [{ id: 'OCC-1', title: '鑫判啟動會', cat: '客戶會議', onDate: '2026-12-10', endOn: '', place: '台北', actorIds: ['yz', 'lily'], projectId: 'PRJ-1', prep: [{ t: '準備收料清單' }, '帶合約'], guests: '鑫判兩位主管', cautions: '', recap: '' }],
  rhythms: [{ id: 'RHY-1', title: '週一晨會', kind: 'meeting', scope: 'company', rrule: 'FREQ=WEEKLY;BYDAY=MO', timeOfDay: '09:30', dtstart: '2026-09-01', until: null, ownerIds: ['yz'], active: true }],
  files: [
    { id: 'FILE-1', name: '鑫判合約.pdf', category: 'contract', tags: '鑫判,合約', space: 'team', author: 'yz', versions: [{ text: '第一版' }, { text: '甲方鑫判，總價二十萬', at: '2026-12-02T10:00:00Z' }] },
    { id: 'FILE-2', name: '私人草稿.docx', category: 'material', tags: '', space: 'personal', author: 'yz', versions: [] },
  ],
  objectives: [{ id: 'OBJ-1', milestoneId: 'MS-1', title: '客戶簽核收料清單' }, { id: 'OBJ-2', milestoneId: 'MS-1', title: '' }],
  milestones: [{ id: 'MS-1', projectId: 'PRJ-1', phaseId: '', title: '啟動', dueOn: '2026-12-15', state: 'open', accept: '' }],
  docs: [{ id: 'DOC-1', dir: '外部', t: '鑫判導入合約', clauses: [{ id: 'C-1', ref: '第 3 條', text: '每月 5 日前交付月報' }, { id: 'C-2', ref: '第 4 條', text: '維護回應時間兩個工作天' }] }],
  commitments: [
    { id: 'CMT-1', doc: 'DOC-1', clause: 'C-1', dir: '外部', t: '每月交付月報', owner: 'yz', st: '履行中', due: '每月 5 日', logs: [{ d: '2026-11-05', t: '十月月報', src: '寄送紀錄', ok: false }, { d: '2026-10-05', t: '九月月報', src: '', ok: true }] },
    { id: 'CMT-2', doc: 'DOC-1', clause: 'C-2', dir: '外部', t: '維護回應', owner: 'lily', st: '履行中', due: '', logs: [] },
  ],
  threads: [{ id: 'THR-1', p: 'PRJ-1', t: '收料範圍', closed: true, msgs: [{ w: 'yz', ts: '12-01 10:00', x: '先收前五名產出物' }, { w: 'lily', ts: '12-02 09:00', x: '同意' }], close: { sum: '收前五名', dec: '先做 P0', act: '寄收料表', un: '', files: '' }, files: [] }],
}

for (const companyOnly of [false, true]) {
  const legacyTypes = new Set<string>(OBJECT_TYPES)
  const now = corpusObjectsFromStore(fixture, { companyOnly }).filter((o) => legacyTypes.has(o.ty))
  const before = legacyObjects(fixture, companyOnly)
  ok(`C5 與舊寫法等價（companyOnly=${companyOnly}）`, isDeepStrictEqual(now, before), JSON.stringify({ now, before }).slice(0, 600))
}
ok('C5 共享對話不帶私人檔案與連結', !corpusObjectsFromStore(fixture, { companyOnly: true }).some((o) => o.rid === 'AST-2' || o.rid === 'LNK-2'))
ok('C5 空 store 不出錯', corpusObjectsFromStore({}).length === 0)

/* ---------- C6：第二輪接上的格子 ---------- */

const all = corpusObjectsFromStore(fixture)
const occ = all.find((o) => o.ty === 'occasion' && o.rid === 'OCC-1')
ok('C6 活動進語料，全文有日期、參與、準備', !!occ && occ.label === '活動' && occ.day === '2026-12-10' && occ.body.includes('參與：yz、lily') && occ.body.includes('準備：準備收料清單；帶合約'), JSON.stringify(occ))
const rhy = all.find((o) => o.ty === 'rhythm')
ok('C6 節律進語料', !!rhy && rhy.name === '週一晨會' && rhy.body.includes('FREQ=WEEKLY'), JSON.stringify(rhy))
const lf = all.find((o) => o.ty === 'library_file' && o.rid === 'FILE-1')
ok('C6 文件庫取最新版本內文', !!lf && lf.body.includes('總價二十萬') && !lf.body.includes('第一版') && lf.day === '2026-12-02', JSON.stringify(lf))
ok('C6 共享對話不帶私人文件', !corpusObjectsFromStore(fixture, { companyOnly: true }).some((o) => o.rid === 'FILE-2') && all.some((o) => o.rid === 'FILE-2'))
const pd = projectDataFromStore(fixture)
const cmt1 = all.find((o) => o.ty === 'commitment' && o.rid === 'CMT-1')
ok('C6 承諾：狀態與工作台 commitStatus 一致（最近兩筆有未履行→落後）', !!cmt1 && cmt1.body.includes('狀態：落後') && cmt1.body.includes('未履行：十月月報') && cmt1.day === '2026-11-05', JSON.stringify(cmt1))
const cmt2 = all.find((o) => o.ty === 'commitment' && o.rid === 'CMT-2')
ok('C6 承諾：沒有紀錄→待回顧', !!cmt2 && cmt2.body.includes('狀態：待回顧'), JSON.stringify(cmt2))
const doc1 = all.find((o) => o.ty === 'commit_doc')
ok('C6 承諾文件帶條文', !!doc1 && doc1.body.includes('第 3 條 每月 5 日前交付月報') && doc1.label === '承諾文件', JSON.stringify(doc1))
const thr = all.find((o) => o.ty === 'thread')
ok('C6 議題串帶訊息與結案五欄', !!thr && thr.body.includes('決定：先做 P0') && thr.body.includes('yz：先收前五名') && thr.body.includes('狀態：已結案') && thr.day === '12-02 09:00', JSON.stringify(thr))
ok('C6 里程碑帶上目標（空標題不收）', isDeepStrictEqual(pd.milestones.find((m) => m.id === 'MS-1')?.objectives, ['客戶簽核收料清單']), JSON.stringify(pd.milestones))

/* ---------- 結果與覆蓋率表 ---------- */

for (const [s, n, e] of results) console.log(`${s}  ${n}${e ? '  — ' + e : ''}`)

const USE_LABEL = { object: '物件', toolset: '工具組', attached: '附在物件上', excluded: '刻意不給', not_yet: '還沒接' } as const
const byModule = new Map<string, string[]>()
for (const r of coverageRows()) {
  const detail = r.use === 'object' ? r.type : r.use === 'toolset' ? r.toolset : r.use === 'attached' ? r.to : r.use === 'excluded' ? r.reason : r.note
  const line = `  ${r.storeKey.padEnd(16)} ${USE_LABEL[r.use].padEnd(6)} ${detail}`
  byModule.set(r.module, [...(byModule.get(r.module) ?? []), line])
}
console.log('\n覆蓋率（store 每一格，AI 怎麼用）')
for (const [m, lines] of byModule) console.log(`\n${m}\n${lines.join('\n')}`)
const sum = coverageSummary()
const total = Object.values(sum).reduce((a, b) => a + b, 0)
console.log(`\n合計 ${total} 格：物件 ${sum.object}、工具組 ${sum.toolset}、附在物件上 ${sum.attached}、刻意不給 ${sum.excluded}、還沒接 ${sum.not_yet}`)

const failed = results.filter(([s]) => s === 'FAIL').length
console.log(`\n${results.length - failed}/${results.length} PASS`)
if (failed) process.exit(1)
