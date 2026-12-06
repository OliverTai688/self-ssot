/**
 * 日誌 › 回顧的切換鈕（期間、成員、敘事流／雙軌／任務）要真的會切換。
 *
 *   npx tsx scripts/check-journal-review-switch.mts
 *
 * 2026-12-06 發現：chip() 把動作當字串放進 onclick="${…}"，產生器把它編成「呼叫這個值」，
 * 於是按下去跳「操作未完成：click is not a function」，畫面不換。改成傳函式。
 */
import { mountAll } from './operating-runtime-harness'

let pass = 0
let fail = 0
function check(label: string, ok: boolean, detail?: unknown) {
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === undefined ? '' : '   → ' + JSON.stringify(detail)}`)
}
const tick = (ms = 80) => new Promise((resolve) => setTimeout(resolve, ms))
const text = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()
type Mounted = { root: HTMLElement; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void } }

const r = (await mountAll('showcase', undefined, undefined, { walk: false })) as unknown as Mounted
r.workbench.navigate('journal', 1)
await tick(150)
// 第 8 輪（J-10）：視圖切換搬到標題列右邊（[data-js-view]），期間在篩選列（[data-jr-span]）；斷言不變，只改找元素的方式。
const btn = (name: string) => Array.from(r.root.querySelectorAll('[data-js-view]')).find((b) => text(b) === name) as HTMLElement | undefined
const toasts = () => Array.from(r.root.ownerDocument.body.querySelectorAll('.toast')).map((t) => text(t)).join(' | ')
const page = () => r.root.querySelector('#inner [data-jr-page]')?.getAttribute('data-jr-page') || ''
for (const [name, panel] of [['雙軌', 'dual'], ['任務', 'task'], ['敘事流', 'flow']] as const) {
  const b = btn(name)
  check(`回顧有「${name}」`, !!b)
  b?.click()
  await tick(150)
  check(`按「${name}」沒有錯誤`, !/not a function|操作未完成/.test(toasts()), toasts())
  check(`按「${name}」後換到「${panel}」`, (btn(name)?.className || '').includes('on') && page() === panel)
}
const span = r.root.querySelector('[data-jr-span="0"]') as HTMLElement | null
span?.click()
await tick(150)
check('期間「全部」可以切換', (r.root.querySelector('[data-jr-span="0"]')?.className || '').includes('on'), toasts())
check('全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
r.workbench.destroy()
console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
