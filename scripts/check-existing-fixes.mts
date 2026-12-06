/**
 * 改版前先修掉的既有問題（2026-12-05，改版提案的子 agent 盤點時發現）。
 *
 *   npx tsx scripts/check-existing-fixes.mts
 *
 * 1. 確定訊號的「標記已處理」要記住：存成個人設定 signal.done，重新載入仍是已處理。
 * 2. 側欄訊號徽章不重複計算：「請你回覆」已經在回覆追蹤裡，通知未讀不再把它加一次。
 *    （實測：回覆追蹤畫完會整個覆寫徽章，所以目前畫面上重現不出重複；這裡是防倒退檢查，修正保留當防護。）
 * 3. 金流月結的 A6（期款逾期）與 A7（現金月數）會觸發：原本讀錯設定名稱，永遠是 undefined。
 *
 * 伺服器端「出勤與週配置只能本人寫」由 ops:roundtrip 驗（需要拋棄式資料庫；拿掉修正時 3 項會失敗）。
 */
import { mountAll } from './operating-runtime-harness'

let pass = 0
let fail = 0
function check(label: string, ok: boolean, detail?: unknown) {
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === undefined ? '' : '   → ' + JSON.stringify(detail)}`)
}
const tick = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms))
const text = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()
type Root = HTMLElement
const all = (root: Root, sel: string) => Array.from(root.querySelectorAll(sel)) as HTMLElement[]
const badgeOf = (root: Root, name: string) => {
  const rail = all(root, '.rail-i').find((b) => text(b).startsWith(name))
  return Number(text(rail?.querySelector('.bdg')) || 0)
}

/* ------------------------------------------------------------------ */
/* 1. 標記已處理要記住                                                  */
/* ------------------------------------------------------------------ */
{
  const patches: Array<{ key: string; value: string }> = []
  const g = globalThis as unknown as Record<string, unknown>
  const realFetch = g.fetch
  g.fetch = async (url: unknown, init?: { method?: string; body?: string }) => {
    if (String(url).includes('/api/company/settings') && init?.method === 'PATCH' && init.body) {
      patches.push(JSON.parse(init.body))
      return { ok: true, status: 200, json: async () => ({}) }
    }
    return { ok: true, status: 200, json: async () => ({ version: 0 }) }
  }
  const r = (await mountAll('showcase', undefined, (state) => {
    state.dataSource = 'database'
    state.settings = { basic: {}, personal: { 'signal.done': 'sig-vch' }, org: {}, catalog: [] }
  })) as unknown as { root: Root; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void } }
  r.workbench.navigate('signal', 0)
  await tick(120)
  // 新版訊號頁（S-01）：確定訊號在左樹「系統發現」，已處理的在「處理紀錄」。
  const doneTab = () => r.root.querySelector('.sr-tree [data-sr-node="handled"]') as HTMLElement | null
  const pendingTab = () => r.root.querySelector('.sr-tree [data-sr-node="find"]') as HTMLElement | null
  pendingTab()?.click()
  await tick(120)
  check('重新載入後，之前標記的訊號不在待處理', /確定訊號/.test(text(r.root.querySelector('#inner'))) && !/缺原始憑證/.test(text(r.root.querySelector('#inner'))))
  doneTab()?.click()
  await tick(120)
  check('之前標記的訊號出現在已處理', /缺原始憑證/.test(text(r.root.querySelector('#inner'))))
  pendingTab()?.click()
  await tick(120)
  const btn = all(r.root, 'button').find((b) => text(b) === '標記已處理')
  check('還有其他未處理的訊號可以標記', !!btn)
  btn?.click()
  await tick(120)
  const last = patches[patches.length - 1]
  check('標記後寫回個人設定 signal.done', !!last && last.key === 'signal.done', patches)
  check('寫回的值同時保留舊的與新的已處理訊號', !!last && last.value.split(',').includes('sig-vch') && last.value.split(',').length >= 2, last?.value)
  check('設定畫面不會列出這個內部設定', !all(r.root, '#drBody label, #drBody .setrow-k').some((el) => /已處理的訊號/.test(text(el))))
  check('1 · 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
  g.fetch = realFetch
}

/* ------------------------------------------------------------------ */
/* 2. 徽章不重複計算「請你回覆」                                         */
/* ------------------------------------------------------------------ */
{
  // 用資料庫模式、自己給一筆「請你回覆」，不讓 showcase 的示範請求混進來；落在專案頁，
  // 因為日誌頁的回覆追蹤一畫出來就會把請求標成已讀，重複計算只會發生在人在別頁的時候。
  const ask = (seenAt: number) => ({ id: 'REQ-T-1', from: 'lily', to: 'yz', day: '2026-12-05', blockId: 'x', text: '要不要多加一台補光燈？', kind: 'ask', options: [], sentAt: Date.now() - 3600_000, seenAt, replies: [], nudges: [], pinged: {} })
  const prep = (seenAt: number) => (state: Record<string, unknown>) => {
    state.dataSource = 'database'
    state.settings = { basic: { 'ui.landingWorkbench': 'project' }, personal: {}, org: {}, catalog: [] }
    ;(state.data as { requests?: unknown[] }).requests = [ask(seenAt)]
  }
  const seen = (await mountAll('showcase', undefined, prep(Date.now() - 60_000), { walk: false })) as unknown as { root: Root; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void } }
  await tick(80)
  const withSeen = badgeOf(seen.root, '訊號')
  seen.workbench.destroy()
  const unseen = (await mountAll('showcase', undefined, prep(0), { walk: false })) as unknown as { root: Root; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void } }
  await tick(80)
  const withUnseen = badgeOf(unseen.root, '訊號')
  check('有請求在等我時，徽章大於 0', withSeen > 0, withSeen)
  check('「請你回覆」沒讀過不會讓徽章多算一次', withUnseen === withSeen, { withSeen, withUnseen })
  check('2 · 全程沒有 runtime 錯誤', unseen.errors.length === 0, unseen.errors.slice(0, 3))
  unseen.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* 3. 月結的 A6、A7 會觸發                                              */
/* ------------------------------------------------------------------ */
{
  // 「高嚴重度異常」的數量：期款逾期 30 天以上是 A6 的高嚴重度，修好之前它永遠不會被算進去。
  async function closeView(overdue: boolean, lowCash: boolean) {
    const r = (await mountAll('showcase', undefined, (state) => {
      const data = state.data as Record<string, unknown> & { terms?: Array<Record<string, unknown>> }
      // 基準：一份合約、兩期都已收、沒有現金帳戶；再各自打開一種狀況。
      // 給了合約，cashflow-contract 就不會再灌 showcase 的期款。
      data.contracts = [{ id: 'CT-T', p: 'PRJ-2026-004', total: 200000, termsDays: 30, clause: '§9.1', signedOn: '2026-07-01', st: 'active' }]
      data.terms = [
        { id: 'TM-T-1', c: 'CT-T', seq: 1, label: '首期款', amount: 100000, pct: 50, trigger: 'date', ms: '', expectedOn: overdue ? '2026-08-01' : '2026-08-01', invoicedOn: '2026-07-20', settledOn: overdue ? '' : '2026-08-01', st: overdue ? 'invoiced' : 'settled', txn: '' },
        { id: 'TM-T-2', c: 'CT-T', seq: 2, label: '尾款', amount: 100000, pct: 50, trigger: 'date', ms: '', expectedOn: '2026-08-15', invoicedOn: '2026-08-10', settledOn: '2026-08-15', st: 'settled', txn: '' },
      ]
      data.accounts = lowCash ? [{ id: 'ACC-T', name: '測試帳戶', kind: 'bank', opening: 100000, asOf: '2026-09-01' }] : []
      data.cashConfig = { monthlyBurn: 100000, runwayGreen: 6, runwayAmber: 3, coverageGreen: 1.2, coverageAmber: 0.8, overdueAmber: 14, overdueRed: 30, probCHALLENGEABLE: 0.2, probPROPOSED: 0.5 }
    })) as unknown as { root: Root; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void } }
    r.workbench.navigate('money', 0)
    await tick(80)
    all(r.root, '.cf-face').find((b) => /帳務/.test(text(b)))?.click()
    await tick(80)
    all(r.root, '#tabs .tab').find((b) => text(b) === '月結')?.click()
    await tick(120)
    const body = text(r.root.querySelector('#inner'))
    const errors = r.errors.slice()
    r.workbench.destroy()
    // 第 14 輪 F-16：進度欄寫成「0 / 3」（斜線兩邊有空白）
    const m = body.match(/高嚴重度異常都已說明\s*(\d+)\s*\/\s*(\d+)/)
    return { body, high: m ? Number(m[2]) : -1, errors }
  }
  const base = await closeView(false, false)
  const late = await closeView(true, false)
  const cash = await closeView(false, true)
  check('A6：期款逾期 30 天以上會多一項高嚴重度異常', late.high === base.high + 1, { base: base.high, late: late.high })
  check('A7：現金月數低於門檻會列出', /現金只夠撐/.test(cash.body) && !/現金只夠撐/.test(base.body))
  check('3 · 全程沒有 runtime 錯誤', [...base.errors, ...late.errors, ...cash.errors].length === 0)
}

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
