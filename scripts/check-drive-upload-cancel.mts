/**
 * 專案檔案上傳可以手動取消（RES-045 SSOT-5）。
 *
 *   npx tsx scripts/check-drive-upload-cancel.mts
 *
 * database 模式掛起來，假的預簽 API ＋ 一個永遠傳不完的 XHR，真的去點「上傳」與「取消」：
 * - 上傳中看得到進度與取消鈕；
 * - 按取消後請求被中止、伺服器那一列被標成 failed（不會變成 24 小時後才清掉的孤兒）；
 * - 同一批還沒開始的檔案不再上傳，也不會一個檔案跳一則錯誤；
 * - 進度列收起、檔案沒有被當成上傳成功。
 */
import { mountAll } from './operating-runtime-harness'

let pass = 0
let fail = 0
function check(label: string, ok: boolean, detail?: unknown) {
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === undefined ? '' : '   → ' + JSON.stringify(detail)}`)
}
const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))
const text = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()

type Call = { method: string; url: string; body: Record<string, unknown> | null }
const calls: Call[] = []
const g = globalThis as unknown as Record<string, unknown>
g.fetch = async (url: unknown, init?: { method?: string; body?: string }) => {
  const method = init?.method || 'GET'
  const body = init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : null
  calls.push({ method, url: String(url), body })
  const json = async () =>
    String(url).includes('/drive/uploads') && method === 'POST'
      ? { uploadUrl: 'https://r2.invalid/put', assetId: 'ASSET-' + calls.length, refCode: 'AST-T-' + calls.length, objectKey: 'k/' + calls.length, kind: 'document' }
      : { version: 1, applied: [], rejected: [] }
  return { ok: true, status: 200, json }
}

let opened = 0
let aborted = 0
class HangingXhr {
  upload: { onprogress?: (e: { lengthComputable: boolean; loaded: number; total: number }) => void } = {}
  onabort?: () => void
  onload?: () => void
  onerror?: () => void
  ontimeout?: () => void
  status = 0
  open() {
    opened++
  }
  setRequestHeader() {}
  send() {
    setTimeout(() => this.upload.onprogress?.({ lengthComputable: true, loaded: 30, total: 100 }), 5)
  }
  abort() {
    aborted++
    this.onabort?.()
  }
}

const base = { client: '', goal: '', type: '', rate: 0, cap: 0, budget: 0, repo: '—', delivery: [] }
const folder = (id: string, parentId: string, kind: string, name: string) => ({
  id, projectId: 'PRJ-D-1', parentId, kind, name, visibility: 'INTERNAL_ONLY', sortOrder: 0,
  isSystem: true, space: 'team', author: 'yz', note: '', createdAt: 0,
})
const r = await mountAll('empty', undefined, (state) => {
  state.dataSource = 'database'
  const data = state.data as Record<string, unknown>
  data.projects = [{ ...base, id: 'PRJ-D-1', t: '上傳取消測試專案', owner: 'yz', status: '進行中', start: '2026-09-01' }]
  data.folders = [folder('FLD-R', '', 'ROOT', '專案硬碟'), folder('FLD-I', 'FLD-R', 'INBOX', '收件匣')]
})
g.XMLHttpRequest = HangingXhr
const root = r.root as unknown as HTMLElement
const all = (sel: string) => Array.from(root.querySelectorAll(sel)) as HTMLElement[]
const byText = (sel: string, needle: string) => all(sel).find((el) => text(el).includes(needle))

r.workbench.navigate('project', 0)
await tick(20)
byText('.pm-ix-row', '上傳取消測試專案')?.click()
await tick(20)
byText('#tabs .tab', '檔案')?.click()
await tick(20)
// RES-047：檔案分頁預設是雲端資料夾；系統上傳的資料夾樹與上傳在「系統上傳」。
byText('.pmc-switch button', '系統上傳')?.click()
// 第 10 輪（P-11／P-13）：切換鈕合進檔案左樹的「系統上傳」節點；步驟多點一下樹，斷言不變。
;(root.querySelector('[data-pmf-sys="FLD-I"]') as HTMLElement | null)?.click()
await tick(20)
const uploadBtn = byText('.btn.pri', '上傳')
check('專案檔案頁有上傳鈕', Boolean(uploadBtn))
uploadBtn?.click()
await tick(5)
const input = root.querySelector('input[type=file]') as HTMLInputElement | null
check('按上傳會開檔案選擇', Boolean(input))
const files = [new File(['a'.repeat(20)], '合約.pdf', { type: 'application/pdf' }), new File(['b'.repeat(20)], '報價.pdf', { type: 'application/pdf' })]
Object.defineProperty(input, 'files', { value: files })
input!.dispatchEvent(new (root.ownerDocument.defaultView as unknown as { Event: typeof Event }).Event('change'))
await tick(40)

const state = () => root.querySelector('#pmUpState') as HTMLElement | null
check('上傳中看得到檔名與進度', /上傳中\s*合約\.pdf\s*30%/.test(text(state())) && /還有 1 個/.test(text(state())), text(state()))
const cancel = state()?.querySelector('button')
check('上傳中有取消鈕', Boolean(cancel) && /取消/.test(text(cancel)))
const before = calls.length
cancel?.click()
await tick(40)

const patches = calls.slice(before).filter((c) => c.method === 'PATCH' && c.url.includes('/drive/uploads'))
check('取消會中止正在傳的請求', aborted === 1, { aborted })
check('伺服器那一列被標成失敗', patches.length === 1 && patches[0].body?.outcome === 'failed', patches)
check('同一批第二個檔案不再上傳', opened === 1 && !calls.some((c) => c.method === 'POST' && c.body?.name === '報價.pdf'), { opened })
check('進度列收起', Boolean(state()?.hidden) && !text(state()))
const toasts = text(root.querySelector('#toasts'))
check('只說一次「已取消上傳」，不是每個檔案一則錯誤', /已取消上傳/.test(toasts) && !/沒有上傳：/.test(toasts), toasts)
const assets = (r.workbench.snapshot() as { assets?: Array<{ name: string }> }).assets || []
check('取消的檔案沒有被當成上傳成功', !assets.some((a) => a.name === '合約.pdf' || a.name === '報價.pdf'), assets.map((a) => a.name))
check('全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
r.workbench.destroy()

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
