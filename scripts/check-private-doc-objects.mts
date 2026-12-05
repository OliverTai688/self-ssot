/**
 * 私人日誌裡誕生的文件物件只有作者讀得到（operating-private-objects.ts）：規則單元檢查。
 *
 *   pnpm exec tsx scripts/check-private-doc-objects.mts
 *
 * 跟 check-store-scope.mts 同一類：只驗純函式。資料庫兩席位交叉實測在
 * scripts/verify-private-doc-objects.mts（只對本機拋棄式 Postgres 跑）。
 */
import {
  classifyPrivateDocObjects,
  companyCommonStore,
  docRefFloor,
  embeddedRefs,
  hidePrivateDocObjects,
  type DocObjectForPrivacy,
  type JournalForPrivacy,
} from '../src/lib/services/operating-private-objects'

let checks = 0
let failed = 0
function check(name: string, condition: boolean, detail = '') {
  checks += 1
  if (condition) return console.log(`PASS  ${name}`)
  failed += 1
  console.error(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`)
}

const D = '2026-12-05'
const obj = (rid: string, id = `b-${rid}`) => ({ id, t: 'obj', ind: 0, obj: { ty: 'doc_object', rid } })
const p = (id: string, text: string) => ({ id, t: 'p', ind: 0, text })
const doc = (ref: string, author: string, day: string, blocks: unknown[] = []): DocObjectForPrivacy => ({ ref, author, day, secs: [{ title: '內容', blocks }] })

const journals: JournalForPrivacy[] = [
  // yz 的私人日誌：召喚了會議紀錄（裡面又開了議題）、也把一個舊的公司 Standup 嵌進來、提到了一個公司議題
  {
    author: 'yz',
    day: D,
    visibility: 'private',
    blocks: [p('yp1', '私人心事'), obj('MEET-PRIV'), obj('STANDUP-OLD'), { id: 'yp2', t: 'p', text: '提到', refs: [{ ty: 'doc_object', rid: 'AGENDA-CO' }] }],
  },
  // yz 的團隊日誌：公司會議紀錄；還把一個私人誕生、後來決定公開的物件搬過來
  { author: 'yz', day: D, visibility: 'company', blocks: [obj('MEET-CO'), obj('MEET-PUBLISHED')] },
  // lily 的私人日誌
  { author: 'lily', day: D, visibility: 'private', blocks: [p('lp1', 'lily 的私事'), obj('AGENDA-LILY')] },
  // yz 的私人日誌也嵌了 MEET-PUBLISHED（它在這裡誕生）
  { author: 'yz', day: '2026-12-04', visibility: 'private', blocks: [obj('MEET-PUBLISHED')] },
  // lily 把 yz 的物件嵌進自己私人日誌（作者不符 → 不會因此變私人）
  { author: 'lily', day: D, visibility: 'private', blocks: [obj('AGENDA-CO', 'b-lily-co')] },
]

const docs: DocObjectForPrivacy[] = [
  doc('MEET-PRIV', 'yz', D, [p('mp1', 'PRIVATE-MEETING-SECRET'), obj('AGENDA-PRIV')]),
  doc('AGENDA-PRIV', 'yz', D, [p('ap1', 'PRIVATE-AGENDA-SECRET')]),
  doc('STANDUP-OLD', 'yz', '2026-11-30', [p('so1', 'old standup')]),
  doc('MEET-CO', 'yz', D, [p('mc1', 'company meeting'), obj('AGENDA-UNDER-CO')]),
  doc('AGENDA-UNDER-CO', 'yz', D, [p('ac1', 'agenda under company meeting')]),
  doc('AGENDA-CO', 'yz', D, [p('aco1', 'company agenda')]),
  doc('AGENDA-LILY', 'lily', D, [p('al1', 'LILY-PRIVATE-SECRET')]),
  doc('MEET-PUBLISHED', 'yz', '2026-12-04', [p('mpub1', 'published later')]),
  doc('ORPHAN', 'yz', D, [p('or1', 'orphan')]),
]

const owners = classifyPrivateDocObjects(journals, docs)

check('embeddedRefs 只認 obj 區塊，不認行內提及', embeddedRefs(journals[0].blocks).join(',') === 'MEET-PRIV,STANDUP-OLD')
check('私人日誌召喚的會議紀錄是私人的，主人是作者', owners.get('MEET-PRIV') === 'yz')
check('私人會議紀錄裡開的議題跟著變私人', owners.get('AGENDA-PRIV') === 'yz')
check('lily 私人日誌的議題是 lily 的', owners.get('AGENDA-LILY') === 'lily')
check('舊的公司物件嵌進私人日誌不會變私人（日期對不上）', !owners.has('STANDUP-OLD'))
check('團隊日誌的會議紀錄是公司的', !owners.has('MEET-CO') && !owners.has('AGENDA-UNDER-CO'))
check('在私人日誌被提到的公司議題不會變私人', !owners.has('AGENDA-CO'))
check('私人誕生、後來搬進團隊日誌的物件是公司的', !owners.has('MEET-PUBLISHED'))
check('孤兒物件照舊當公司物件', !owners.has('ORPHAN'))
check('只有這三個是私人的，沒有誤判', owners.size === 3, [...owners.keys()].join(','))

// ---- 讀取端 ----
const storeDoc = (d: DocObjectForPrivacy) => ({ id: d.ref, author: d.author, day: d.day, secs: d.secs })
const store = {
  docObjects: docs.map(storeDoc),
  objectComments: [
    { id: 'c1', parent: 'MEET-PRIV', w: 'yz', x: 'COMMENT-ON-PRIVATE' },
    { id: 'c2', parent: 'MEET-CO', w: 'lily', x: 'company comment' },
  ],
  lineComments: [
    { id: 'l1', parent: D, blockId: 'mp1', x: 'LINECOMMENT-PRIVATE' },
    { id: 'l2', parent: D, blockId: 'lp1', x: 'LINECOMMENT-LILY-PRIVATE' },
    { id: 'l3', parent: D, blockId: 'mc1', x: 'company line comment' },
  ],
  todayIssues: [
    { id: 't1', author: 'yz', blockId: 'yp1', text: 'TODAY-PRIVATE' },
    { id: 't2', author: 'yz', blockId: 'mc1', text: 'today company' },
  ],
  txns: [
    { id: 'TX1', t: 'TXN-COMPANY-LEVEL', p: '', amt: -5000 },
    { id: 'TX2', t: 'TXN-PROJECT', p: 'P1', amt: 12000 },
  ],
  projects: [{ id: 'P1', t: '專案一', owner: 'lily', budget: 300000, rate: 0.1, cap: 50000 }],
  issues: [],
}
const ids = (rows: unknown) => (rows as Array<{ id: string }>).map((r) => r.id)

// lily 看：yz 的私人日誌區塊由呼叫端給（那幾本不在 store 裡）
const lilyView = hidePrivateDocObjects(store, owners, ['lily'], ['yp1', 'yp2'])
check('lily 看不到 yz 私人誕生的物件', !ids(lilyView.docObjects).some((id) => id === 'MEET-PRIV' || id === 'AGENDA-PRIV'))
check('lily 看得到自己的私人物件與公司物件', ['AGENDA-LILY', 'MEET-CO', 'AGENDA-CO', 'STANDUP-OLD', 'ORPHAN', 'MEET-PUBLISHED'].every((id) => ids(lilyView.docObjects).includes(id)))
check('lily 看不到掛在 yz 私人物件上的留言', ids(lilyView.objectComments).join(',') === 'c2')
check('lily 看不到 yz 私人物件裡某一行的行內留言', !ids(lilyView.lineComments).includes('l1') && ids(lilyView.lineComments).includes('l3'))
check('lily 看不到 yz 私人日誌行標的今日議題', ids(lilyView.todayIssues).join(',') === 't2')

const yzView = hidePrivateDocObjects(store, owners, ['yz'], ['lp1'])
check('yz（負責人）看不到 lily 的私人物件', !ids(yzView.docObjects).includes('AGENDA-LILY'))
check('yz 看得到自己私人誕生的物件與留言', ids(yzView.docObjects).includes('MEET-PRIV') && ids(yzView.objectComments).includes('c1'))
check('yz 看不到 lily 私人日誌行的行內留言', !ids(yzView.lineComments).includes('l2') && ids(yzView.lineComments).includes('l1'))

check('沒有要藏的東西時原樣回傳', hidePrivateDocObjects(store, new Map(), ['yz']) === store)

// ---- AI 共享對話 ----
const shared = companyCommonStore(yzView, owners)
check('共享對話連提問者自己的私人物件都不帶', !ids(shared.docObjects).some((id) => owners.has(id)))
check('共享對話不帶掛在私人物件上的留言', !ids(shared.objectComments).includes('c1'))
check('共享對話不帶任何交易（負責人問也一樣）', ids(shared.txns).length === 0)
const sharedProject = (shared.projects as Array<Record<string, unknown>>)[0]
check('共享對話的專案只留清單，沒有預算、獎金率、上限', sharedProject.t === '專案一' && !('budget' in sharedProject) && !('rate' in sharedProject) && !('cap' in sharedProject))
check('共享對話保留公司物件', ids(shared.docObjects).includes('MEET-CO'))
check('非共享的那一份不受影響', ids(yzView.txns).length === 2)

// ---- 存下來的可見度（CAI-PRIV-2）----
{
  const stored = classifyPrivateDocObjects(
    [
      // 作者刪掉了私人日誌裡那一行：KEEP-PRIV 沒有被任何日誌嵌入（孤兒）
      { author: 'yz', day: D, visibility: 'private', blocks: [p('x1', '刪掉那一行之後')] },
      // 團隊日誌嵌了一個存著 company 的物件，和一個存著 private、後來被搬過來的物件
      { author: 'yz', day: D, visibility: 'company', blocks: [obj('CO-STORED'), obj('PRIV-MOVED')] },
      // 私人日誌嵌了一個存著 company 的物件（作者、日期都對得上）
      { author: 'yz', day: D, visibility: 'private', blocks: [obj('CO-IN-PRIVATE')] },
    ],
    [
      { ...doc('KEEP-PRIV', 'yz', D, [obj('CHILD-NULL')]), visibility: 'private' },
      doc('CHILD-NULL', 'yz', D, [p('c1', 'child')]),
      { ...doc('CO-STORED', 'yz', D), visibility: 'company' },
      { ...doc('PRIV-MOVED', 'yz', D), visibility: 'private' },
      { ...doc('CO-IN-PRIVATE', 'yz', D), visibility: 'company' },
      { ...doc('LILY-STORED', 'lily', D), visibility: 'private' },
    ],
  )
  check('存著 private 的孤兒仍然是私人的（刪掉那一行不會外洩）', stored.get('KEEP-PRIV') === 'yz')
  check('私人物件裡欄位空的子物件跟著變私人', stored.get('CHILD-NULL') === 'yz')
  check('存著 private、被搬進團隊日誌的物件是公司的', !stored.has('PRIV-MOVED'))
  check('存著 company 的物件嵌在私人日誌裡也不會變私人', !stored.has('CO-IN-PRIVATE') && !stored.has('CO-STORED'))
  check('存著 private 的物件，主人是物件作者', stored.get('LILY-STORED') === 'lily')
}

// ---- 續號下限 ----
check('續號下限算上所有物件（含看不到的）', docRefFloor(['MEETING-JRNL-000007-20261205', 'AGENDA-JRNL-000012-20261205', 'DOC-AGENDA-b1', '']) === 12)

console.log(`\n${checks - failed}/${checks} 項通過`)
if (failed) process.exit(1)
