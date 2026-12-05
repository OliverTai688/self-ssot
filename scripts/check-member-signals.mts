/**
 * 成員看「系統發現」只列自己負責或參與的（Owner 2026-12-06 決定，SIG-05）。
 *
 *   npx tsx scripts/check-member-signals.mts
 */
import { mountAll } from './operating-runtime-harness'

let pass = 0
let fail = 0
function check(label: string, ok: boolean, detail?: unknown) {
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === undefined ? '' : '   → ' + JSON.stringify(detail)}`)
}
const tick = (ms = 120) => new Promise((resolve) => setTimeout(resolve, ms))
const text = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()
type Mounted = { root: HTMLElement; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void } }

async function signals(me: 'yz' | 'lily') {
  const r = (await mountAll('showcase', undefined, (state) => {
    const data = state.data as Record<string, unknown> & { issues: Array<Record<string, unknown>> }
    data.me = me
    data.issues.push({ id: 'ISS-T-YZ', t: '宇星自己的逾期工作', p: 'PRJ-2026-004', owner: 'yz', st: 'Doing', due: '2020-01-01', pri: 2, size: 'S', rel: [], cf: {}, sub: [] })
    data.issues.push({ id: 'ISS-T-LILY', t: 'Lily 自己的逾期工作', p: 'PRJ-2026-004', owner: 'lily', st: 'Doing', due: '2020-01-01', pri: 2, size: 'S', rel: [], cf: {}, sub: [] })
  }, { walk: false })) as unknown as Mounted
  r.workbench.navigate('signal', 0)
  await tick()
  const pending = Array.from(r.root.querySelectorAll('#tabs .tab')).find((x) => text(x) === '待處理') as HTMLElement | undefined
  pending?.click()
  await tick()
  const body = text(r.root.querySelector('#inner'))
  const errors = r.errors.slice()
  r.workbench.destroy()
  return { body, errors }
}
const owner = await signals('yz')
const member = await signals('lily')
check('負責人看得到宇星的逾期工作', /宇星自己的逾期工作 已逾期/.test(owner.body))
check('負責人看得到 Lily 的逾期工作', /Lily 自己的逾期工作 已逾期/.test(owner.body))
check('成員看得到自己的逾期工作', /Lily 自己的逾期工作 已逾期/.test(member.body))
check('成員看不到別人的逾期工作', !/宇星自己的逾期工作 已逾期/.test(member.body))
check('成員看不到缺憑證（記帳是負責人的事）', !/筆交易缺原始憑證/.test(member.body))
check('全程沒有 runtime 錯誤', owner.errors.length === 0 && member.errors.length === 0, [...owner.errors, ...member.errors].slice(0, 3))
console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
