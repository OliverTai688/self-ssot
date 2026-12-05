/**
 * ?@ 請求的可見度（RES-046 · ECO-2d，Owner 2026-12-05 採納「與畫面一致」）。
 *
 *   pnpm ops:request-scope:check
 *
 *   R1  寫在公司那一行上的 → company；私人日誌、找不到那一行 → personal
 *   R2  檢視者：company 全留；personal 只留自己發出或收到的；負責人也不例外
 *   R3  共享對話（companyCommonStore）：只留 company，連提問者自己的 personal 也不留
 *   R4  AI 語料：請求成為物件，狀態、選項、回覆都在全文；共享對話不帶 personal
 */
import { isDeepStrictEqual } from 'node:util'

import { corpusObjectsFromStore } from '../src/lib/ai/object-registry/index'
import { classifyRequestScope, companyCommonStore, hideOthersPersonalRequests } from '../src/lib/services/operating-private-objects'

const results: [string, string, string][] = []
const ok = (name: string, cond: boolean, extra = '') => results.push([cond ? 'PASS' : 'FAIL', name, cond ? '' : extra])

const requests = [
  { id: 'REQ-1', from: 'lily', to: 'yz', day: '2026-12-05', blockId: 'team-b1', text: '展場選 A 還是 B？', kind: 'decision', options: ['A', 'B'], choice: 'A', replies: [{ w: 'yz', ts: '12/05 10:00', choice: 'A' }] },
  { id: 'REQ-2', from: 'yz', to: 'lily', day: '2026-12-05', blockId: 'yz-private-b3', text: '私下問：薪資調整的想法？', kind: 'ask', options: [], replies: [{ w: 'lily', ts: '12/05 11:00', x: '再聊' }], firstReplyAt: 1 },
  { id: 'REQ-3', from: 'yz', to: 'share', day: '2026-12-04', blockId: 'deleted-line', text: '原行已刪除的請求', kind: 'ask', options: [], replies: [] },
  { id: 'REQ-4', from: 'lily', to: 'share', day: '2026-12-05', blockId: 'doc-b7', text: '會議紀錄裡的通知', kind: 'notice', options: [], replies: [] },
]
const companyBlocks = new Set(['team-b1', 'team-b2', 'doc-b7'])

const scoped = classifyRequestScope(requests, companyBlocks)
const scopeOf = (id: string) => scoped.find((r) => r.id === id)?.scope
ok('R1 公司日誌那一行上的 → company', scopeOf('REQ-1') === 'company')
ok('R1 公司可見物件裡那一行 → company', scopeOf('REQ-4') === 'company')
ok('R1 私人日誌 → personal', scopeOf('REQ-2') === 'personal')
ok('R1 那一行已刪除 → personal', scopeOf('REQ-3') === 'personal')
ok('R1 其他欄位原樣保留', isDeepStrictEqual({ ...scoped[1], scope: undefined }, { ...requests[1], scope: undefined }))

const store = { requests: scoped, other: [1] }
const ids = (s: Record<string, unknown>) => ((s.requests as Array<{ id: string }>) || []).map((r) => r.id).sort()
ok('R2 共用帳號：公司那一行上的，加上自己收到的；別人的私人往來看不到', isDeepStrictEqual(ids(hideOthersPersonalRequests(store, ['share'])), ['REQ-1', 'REQ-3', 'REQ-4']), JSON.stringify(ids(hideOthersPersonalRequests(store, ['share']))))
ok('R2 被問的 lily 看得到私人往來', ids(hideOthersPersonalRequests(store, ['lily'])).includes('REQ-2'))
ok('R2 沒有關係的席位看不到別人的私人往來', !ids(hideOthersPersonalRequests(store, ['other'])).includes('REQ-2') && !ids(hideOthersPersonalRequests(store, ['other'])).includes('REQ-3'))
ok('R2 負責人不是當事人時也看不到', isDeepStrictEqual(ids(hideOthersPersonalRequests({ requests: scoped.filter((r) => r.id === 'REQ-3' || r.id === 'REQ-1') }, ['boss'])), ['REQ-1']))
ok('R2 沒有 requests 的 store 原樣回傳', hideOthersPersonalRequests({ a: 1 } as Record<string, unknown>, ['yz']).a === 1)

const common = companyCommonStore({ requests: scoped, docObjects: [], objectComments: [] }, new Map())
ok('R3 共享對話只留 company（連提問者自己的私人往來也不留）', isDeepStrictEqual(ids(common), ['REQ-1', 'REQ-4']), JSON.stringify(ids(common)))

const objs = corpusObjectsFromStore({ requests: scoped })
const dec = objs.find((o) => o.rid === 'REQ-1')
ok('R4 決策卡進語料：選項、選定、回覆', !!dec && dec.ty === 'request' && dec.label === '決策卡' && dec.body.includes('選項：A／B') && dec.body.includes('選定：A') && dec.body.includes('狀態：已決定') && dec.body.includes('yz：選了「A」'), JSON.stringify(dec))
const ask = objs.find((o) => o.rid === 'REQ-2')
ok('R4 一般請求的狀態與回覆', !!ask && ask.label === '請求' && ask.body.includes('狀態：已回覆') && ask.body.includes('lily：再聊') && ask.body.includes('yz → lily'), JSON.stringify(ask))
ok('R4 通知標成通知', objs.find((o) => o.rid === 'REQ-4')?.label === '通知')
ok('R4 共享對話的語料不帶 personal', !corpusObjectsFromStore({ requests: scoped }, { companyOnly: true }).some((o) => o.rid === 'REQ-2' || o.rid === 'REQ-3'))

for (const [s, n, e] of results) console.log(`${s}  ${n}${e ? '  — ' + e : ''}`)
const failed = results.filter(([s]) => s === 'FAIL').length
console.log(`\n${results.length - failed}/${results.length} PASS`)
process.exit(failed ? 1 : 0)
