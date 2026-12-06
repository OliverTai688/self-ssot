/**
 * 只進 AI 語料的物件型別，在工作台上的引用膠囊要認得、點得開（RES-046 ECO-2b／2c）。
 *
 *   pnpm exec tsx scripts/check-ai-object-refs.mts
 *
 * 在 showcase 資料的今天日誌放一行引用（承諾、承諾文件、議題串、活動、節律），
 * 斷言膠囊顯示正確的型別與名稱；點膠囊彈出來看得到重點；按「開啟」落到原本的頁面並選到那一筆。
 */
import { mountAll } from './operating-runtime-harness'

const results: [string, string, string][] = []
const ok = (name: string, cond: boolean, extra = '') => results.push([cond ? 'PASS' : 'FAIL', name, cond ? '' : extra])
const tick = () => new Promise((r) => setTimeout(r, 0))

// 彈窗定位會讀視窗大小；JSDOM 的 harness 沒有把它們掛到全域
Object.assign(globalThis, { innerHeight: 800, innerWidth: 1280 })

type Ref = { ty: string; rid: string }
type Row = Record<string, any>
let refs: Ref[] = []
let expected: Record<string, { label: string; name: string }> = {}

const { root, errors } = await mountAll('showcase', undefined, (state) => {
  // JSDOM 沒有 scrollIntoView（跳回那一行會捲動）：掛載前補一個空的
  const El = (globalThis as Row).Element
  if (El && !El.prototype.scrollIntoView) El.prototype.scrollIntoView = () => {}
  const d = (state as Row).data as Row
  const cmt = d.commitments[0]
  const doc = d.docs.find((x: Row) => x.id === cmt.doc) || d.docs[0]
  const thr = d.threads[0]
  const occ = (d.occasions || [])[0]
  const rhy = (d.rhythms || [])[0]
  refs = [
    { ty: 'commitment', rid: cmt.id },
    { ty: 'commit_doc', rid: doc.id },
    { ty: 'thread', rid: thr.id },
  ]
  expected = {
    commitment: { label: '承諾', name: cmt.t },
    commit_doc: { label: '承諾文件', name: doc.t },
    thread: { label: '議題串', name: thr.t },
  }
  if (occ) { refs.push({ ty: 'occasion', rid: occ.id }); expected.occasion = { label: '活動', name: occ.title } }
  if (rhy) { refs.push({ ty: 'rhythm', rid: rhy.id }); expected.rhythm = { label: '節律', name: rhy.title } }
  // showcase 的示範請求由 replies.source.js 在掛載時建立（REQ-DEMO-2：yz 問 lily 燈具預算）
  refs.push({ ty: 'request', rid: 'REQ-DEMO-2' }); expected.request = { label: '請求', name: '燈具預算上限可以到 15,000 嗎？' }
  const day = d.journal[d.today] ?? (d.journal[d.today] = { title: d.today, blocks: [] })
  day.blocks.push({ id: 'bref', t: 'p', ind: 0, text: '引用測試', refs })
})

const doc = root.ownerDocument
const one = (sel: string) => root.querySelector(sel) as HTMLElement | null
const all = (sel: string) => Array.from(root.querySelectorAll(sel)) as HTMLElement[]
const flat = (s: string | null | undefined) => (s || '').replace(/\s+/g, ' ')

async function toJournal() {
  const rail = all('.rail-i').find((r) => flat(r.textContent).includes('日誌'))
  rail?.click()
  await tick()
  // 第 24 輪 G-02：點左軌回到上次停的位置（Owner #29）；要的是「今天」，從麵包屑下拉選今天。
  const pick = one('.gs-cpick')
  if (pick && flat(one('#tabs .tab.on')?.textContent).trim() !== '今天') {
    pick.click()
    await tick()
    ;(all('.gs-pop-pages [data-gs-page]').find((b) => flat(b.textContent).trim() === '今天') as HTMLElement | undefined)?.click()
    await tick()
  }
}

for (const ref of refs) {
  await toJournal()
  const exp = expected[ref.ty]
  const chip = all('.obj-ref').find((c) => flat(c.textContent).includes(exp.name))
  ok(`${ref.ty} 膠囊存在`, !!chip, all('.obj-ref').map((c) => flat(c.textContent)).join(' | ').slice(0, 300))
  if (!chip) continue
  const text = flat(chip.textContent)
  ok(`${ref.ty} 膠囊顯示型別與名稱`, text.includes(exp.label) && !chip.classList.contains('gone'), text)
  chip.click()
  await tick()
  const peek = (doc.querySelector('.obj-peek') || one('.obj-peek')) as HTMLElement | null
  const peekText = flat(peek?.textContent)
  ok(`${ref.ty} 彈窗有內容`, !!peek && peekText.includes(exp.name) && !peekText.includes('已經不存在'), peekText.slice(0, 200))
  const open = Array.from(peek?.querySelectorAll('button') || []).find((b) => flat(b.textContent).includes('開啟')) as HTMLElement | undefined
  ok(`${ref.ty} 彈窗有「開啟」`, !!open)
  open?.click()
  await tick()
  await tick()
  const inner = flat(one('#inner')?.textContent)
  // 第 11 輪（P-17）：議題串改成 ssotTable，選到的列是 tr.ssot-r.on（舊版 .row.sel 照收）
  const selRows = all('#inner .row.sel, #inner tr.ssot-r.on').map((r) => flat(r.textContent))
  if (ref.ty === 'commitment') ok('commitment 開啟後在承諾頁、選到那一筆', inner.includes('履行證據') && selRows.some((t) => t.includes(exp.name)), selRows.join(' | '))
  if (ref.ty === 'commit_doc') ok('commit_doc 開啟後在承諾頁、選到那份文件', inner.includes('履行證據') && selRows.some((t) => t.includes(exp.name)), selRows.join(' | '))
  if (ref.ty === 'thread') ok('thread 開啟後在議題串、選到那一串', selRows.some((t) => t.includes(exp.name)), selRows.join(' | ') + ' / ' + inner.slice(0, 160))
  if (ref.ty === 'request') ok('request 開啟後回到日誌那一行', flat(one('#inner')?.textContent).includes(exp.name) && !!root.querySelector('[data-bid="yz-rq1"], #yz-rq1, .eb.rq-line'), inner.slice(0, 160))
  if (ref.ty === 'occasion' || ref.ty === 'rhythm') {
    const body = flat(doc.body.textContent)
    ok(`${ref.ty} 開啟後出現表單`, body.includes('儲存') || body.includes('取消'), body.slice(0, 160))
  }
}

ok('過程中沒有 runtime 錯誤', errors.length === 0, errors.slice(0, 3).join(' / '))
for (const [s, n, e] of results) console.log(`${s}  ${n}${e ? '  — ' + e : ''}`)
const failed = results.filter(([s]) => s === 'FAIL').length
console.log(`\n${results.length - failed}/${results.length} PASS`)
// JSDOM 的計時器會讓程序一直活著：結果印完就結束
process.exit(failed ? 1 : 0)
