/**
 * Owner 2026-12-05 對「原型遷移問題清單」的決定，已經可以在現行工作台落地的三項。
 *
 *   npx tsx scripts/check-owner-decisions.mts
 *
 * 4.（CASH-05）帳本公式只算本列：舊的跨列公式載入後不重算、金額不變；本列公式照算。
 * 5.（JRN-17／D1）請求要打開那一筆才算已讀：看到今天的日誌、訊號頁、打開通知匣都不算。
 * 8.（SIG-04）日誌用 !任務 建的議題物件逾期，會出現在訊號。
 */
import { mountAll } from './operating-runtime-harness'

let pass = 0
let fail = 0
function check(label: string, ok: boolean, detail?: unknown) {
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === undefined ? '' : '   → ' + JSON.stringify(detail)}`)
}
const tick = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms))
const text = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()
type Root = HTMLElement
type Bench = { navigate(w: string, t?: number): void; destroy(): void; snapshot(): Record<string, unknown> }
type Mounted = { root: Root; errors: string[]; workbench: Bench }

const pad = (n: number) => String(n).padStart(2, '0')
const now = new Date()
const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`

/* ------------------------------------------------------------------ */
/* 4. 帳本公式只算本列                                                  */
/* ------------------------------------------------------------------ */
{
  const r = (await mountAll('showcase', undefined, (state) => {
    const data = state.data as Record<string, unknown>
    data.txns = [
      { id: 'TXN-T-1', d: '2026-09-02', t: '舊公式', p: '公司層級', cat: '其他', amt: -500, formula: '=D2*2', pass: false, v: ['收據'], note: '' },
      { id: 'TXN-T-2', d: '2026-09-03', t: '本列公式', p: '公司層級', cat: '其他', amt: 0, formula: '=-(1200*3+ROUND(10.6,0))', pass: false, v: ['收據'], note: '' },
      { id: 'TXN-T-3', d: '2026-09-04', t: '一般金額', p: '公司層級', cat: '其他', amt: -999, pass: false, v: ['收據'], note: '' },
    ]
    data.requests = [{ id: 'REQ-T-0', from: 'lily', to: 'yz', day: today, blockId: 'x', text: '收據拍了嗎？', kind: 'ask', options: [], sentAt: Date.now() - 600_000, seenAt: 0, replies: [], nudges: [], pinged: {} }]
  }, { walk: false })) as unknown as Mounted
  // recalcLedger 只在 commit 時跑：在今天的日誌按「收到，晚點處理」觸發一次 commit
  r.workbench.navigate('journal', 0)
  await tick(120)
  const ack = Array.from(r.root.querySelectorAll('[data-rq-in="REQ-T-0"] button')).find((b) => /收到/.test(b.textContent || '')) as HTMLElement | undefined
  check('找得到觸發 commit 的按鈕', !!ack)
  ack?.click()
  await tick(120)
  const db = r.workbench.snapshot() as { txns: Array<{ id: string; amt: number; formula?: string }> }
  const byId = (id: string) => db.txns.find((t) => t.id === id)
  check('舊的跨列公式不重算，金額保持 -500', byId('TXN-T-1')?.amt === -500, byId('TXN-T-1'))
  check('本列公式照算（formulajs 的 ROUND）', byId('TXN-T-2')?.amt === -3611, byId('TXN-T-2'))
  check('沒有公式的金額不動', byId('TXN-T-3')?.amt === -999, byId('TXN-T-3'))
  check('4 · 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* 5. 打開那一筆才算已讀                                                */
/* ------------------------------------------------------------------ */
{
  const ask = { id: 'REQ-T-1', from: 'lily', to: 'yz', day: today, blockId: 'x', text: '要不要多加一台補光燈？', kind: 'ask', options: [], sentAt: Date.now() - 3600_000, seenAt: 0, replies: [], nudges: [], pinged: {} }
  const r = (await mountAll('showcase', undefined, (state) => {
    state.dataSource = 'database'
    state.settings = { basic: {}, personal: {}, org: {}, catalog: [] }
    ;(state.data as { requests?: unknown[] }).requests = [ask]
  }, { walk: false })) as unknown as Mounted
  const seenAt = () => ((r.workbench.snapshot() as { requests: Array<{ id: string; seenAt: number }> }).requests.find((x) => x.id === 'REQ-T-1')?.seenAt || 0)
  r.workbench.navigate('journal', 0)
  await tick(120)
  check('看到今天的日誌不算已讀', !seenAt())
  r.workbench.navigate('signal', 0)
  await tick(120)
  check('打開訊號頁不算已讀', !seenAt())
  ;(r.root.querySelector('#noticeBtn') as HTMLElement | null)?.click()
  await tick(120)
  check('打開通知匣不算已讀（等你回覆的請求）', !seenAt())
  r.workbench.navigate('journal', 0)
  await tick(120)
  const card = r.root.querySelector('[data-rq-in="REQ-T-1"]') as HTMLElement | null
  check('今天的日誌有這一筆請求', !!card)
  card?.click()
  await tick(80)
  check('點開那一筆才算已讀', seenAt() > 0, seenAt())
  check('5 · 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* 8. 日誌建的任務逾期進訊號                                            */
/* ------------------------------------------------------------------ */
{
  const r = (await mountAll('showcase', undefined, (state) => {
    const data = state.data as { docObjects?: unknown[] }
    data.docObjects = [
      ...(Array.isArray(data.docObjects) ? data.docObjects : []),
      { id: 'DOC-T-AG1', type: 'agenda', name: '補拍產品照', title: '補拍產品照', author: 'yz', day: '2020-01-01', secs: [], blocks: [], agenda: { owner: 'yz', due: '2020-01-02', bornDay: '2020-01-01', carried: [], doneAt: 0, watcher: '', msgs: [], files: [], fileIds: [], issueId: '' } },
      { id: 'DOC-T-AG2', type: 'agenda', name: '已完成的任務', title: '已完成的任務', author: 'yz', day: '2020-01-01', secs: [], blocks: [], agenda: { owner: 'yz', due: '2020-01-02', bornDay: '2020-01-01', carried: [], doneAt: Date.now(), watcher: '', msgs: [], files: [], fileIds: [], issueId: '' } },
    ]
  }, { walk: false })) as unknown as Mounted
  r.workbench.navigate('signal', 0)
  await tick(150)
  const pending = Array.from(r.root.querySelectorAll('#tabs .tab')).find((x) => text(x) === '待處理') as HTMLElement | undefined
  pending?.click()
  await tick(150)
  const body = text(r.root.querySelector('#inner'))
  // 名稱由物件內容自動產生（這裡沒有內容，會是「任務 · 2020-01-01」），所以用到期日認
  const hits = (body.match(/到期日 2020-01-02/g) || []).length
  check('逾期的日誌任務出現在訊號', hits >= 1, (body.match(/.{0,40}已逾期.{0,40}/g) || []).slice(0, 6))
  check('已完成的日誌任務不出現（同一天到期的兩筆只出現一筆）', hits === 1, hits)
  check('8 · 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
