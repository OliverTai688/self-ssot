/**
 * 兩位以上有效成員、其中一位沒有任何日誌：專案檢查器、反向連結、⌘K、日誌換人都不得 pageerror（第 26n 輪熱修）。
 *
 *   npx tsx scripts/check-backlinks-multi-member.mts
 *   npx tsx scripts/check-backlinks-multi-member.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 事故的形狀（26k 合併後畫面驗證 blocking）：26l 讓 DB.people 可以有多位成員，但伺服器只給「寫過日誌的人」的那一本
 * （DB.journalPeers）。extensions 的 backlinks 覆寫逐一 Object.keys(DB.people) 把 journalAuthor 切過去再呼叫原始 backlinks，
 * 沒寫過日誌的人 DB.journal 是 undefined，Object.keys(undefined) 丟 TypeError——負責人或成員在專案總表點一列就炸。
 * 這支用 database 模式掛三位成員（lily 有日誌、lily2 沒有），負責人與成員各走一次，並確認有日誌本的作者反向連結照舊。
 */
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { JSDOM, VirtualConsole } from 'jsdom'

import type { YuanzhanSeat } from '../src/lib/auth/yuanzhan-actor'
import { operatingToday } from '../src/lib/ui-data/yuanzhan/v5-state'

const args = process.argv.slice(2)
const at = args.indexOf('--runtime')
const runtimePath = at >= 0 ? pathToFileURL(path.resolve(args[at + 1])).href : '../src/components/yuanzhan/v5/runtime.js'

let pass = 0
let fail = 0
function check(label: string, ok: unknown, detail?: unknown) {
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === undefined ? '' : '   → ' + JSON.stringify(detail).slice(0, 300)}`)
}
const tick = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms))
const text = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()

const errors: string[] = []
const virtualConsole = new VirtualConsole()
virtualConsole.on('jsdomError', (error: Error) => errors.push(String(error?.message || error)))
const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true, virtualConsole })
Object.defineProperty(dom.window, 'innerWidth', { value: 1440, configurable: true })
Object.defineProperty(dom.window, 'innerHeight', { value: 900, configurable: true })
{
  const g = globalThis as unknown as Record<string, unknown>
  g.window = dom.window
  g.document = dom.window.document
  try {
    Object.defineProperty(g, 'navigator', { value: dom.window.navigator, configurable: true })
  } catch {
    /* 某些 node 版本的 navigator 是唯讀 getter */
  }
  const win = dom.window as unknown as Record<string, unknown>
  for (const key of ['Node', 'Element', 'HTMLElement', 'CustomEvent', 'Event', 'KeyboardEvent', 'MutationObserver', 'AbortController', 'AbortSignal', 'DataTransfer', 'CSS', 'DOMParser', 'XMLSerializer']) {
    if (win[key]) g[key] = win[key]
  }
  const css = g.CSS as { escape?: (v: string) => string } | undefined
  if (!css || !css.escape) g.CSS = { escape: (v: string) => String(v).replace(/[^a-zA-Z0-9_-]/g, (c) => '\\' + c) }
  g.getComputedStyle = dom.window.getComputedStyle
  g.requestAnimationFrame = (fn: () => void) => setTimeout(fn, 0)
  g.cancelAnimationFrame = (id: number) => clearTimeout(id)
  g.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
  g.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} }
  g.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ version: 0, applied: [], rejected: [] }) })
  // 頁面上的錯誤（點擊處理器丟出來的）在瀏覽器是 pageerror；jsdom 走 window error 事件
  dom.window.addEventListener('error', (event) => errors.push(String((event as ErrorEvent).message || (event as ErrorEvent).error)))
  // 計時器裡丟出來的（例如點了之後延遲重畫）在 node 會變成未捕捉例外；收進同一份清單，舊程式才是 FAIL 而不是直接當掉
  process.on('uncaughtException', (error) => errors.push(String(error?.message || error)))
}

const { createV5State } = await import('../src/lib/ui-data/yuanzhan/v5-state')
const mod = await import(runtimePath)
const mountV5 = mod.mountV5 as (root: unknown, state: unknown) => { destroy(): void; navigate(wb: string, tab?: number): void }

const DAY = operatingToday()
const PID = 'PRJ-2026-004' // 示範資料裡 Lily 帶領的專案（柏翰）
const NOBOOK = 'mabcdef0123' // 第二位成員：沒有寫過任何日誌
const PEOPLE = [
  { key: 'yz', name: '戴宇星', role: 'owner' as const },
  { key: 'lily', name: 'Lily', role: 'member' as const },
  { key: NOBOOK, name: 'Mia', role: 'member' as const },
]
const showcase = createV5State('showcase').data as unknown as Record<string, unknown>
const projects = JSON.parse(JSON.stringify(showcase.projects)) as Array<Record<string, unknown>>
const pageWithRef = (who: string, line: string) => ({
  [DAY]: {
    title: DAY,
    visibility: 'company',
    blocks: [
      { id: `${who}-ctx`, t: 'p', ind: 0, text: line },
      { id: `${who}-obj`, t: 'obj', ind: 0, obj: { ty: 'project', rid: PID } },
    ],
  },
})

async function run(label: string, seat: YuanzhanSeat, store: Record<string, unknown>, expectCtx: string[], switchToMember = false) {
  errors.length = 0
  const state = createV5State('empty', seat, null, 'database', { dayLogs: [], todayIssues: [], lineComments: [], journalComments: [], projects, ...store }, undefined, PEOPLE)
  const root = dom.window.document.createElement('div')
  root.className = 'v5-root'
  dom.window.document.body.replaceChildren(root)
  const all = (sel: string) => Array.from(root.querySelectorAll(sel)) as HTMLElement[]
  const one = (sel: string) => root.querySelector(sel) as HTMLElement | null
  const safe = async (step: string, fn: () => unknown, ms = 60) => {
    try {
      fn()
    } catch (error) {
      errors.push(`${step}: ${String(error)}`)
    }
    await tick(ms)
  }
  let workbench: ReturnType<typeof mountV5> | null = null
  await safe('mount', () => (workbench = mountV5(root, JSON.parse(JSON.stringify(state)))))
  check(`${label}：掛載成功、DB.people 有三位（含沒有日誌的成員）`, !!workbench && errors.length === 0, errors)
  if (!workbench) return
  const wb = workbench as ReturnType<typeof mountV5>
  if (switchToMember) {
    // 共用帳號（版面探針 --actor member 走的路）：帳號選單「用 X 的視角看」切成成員；那位成員沒有任何日誌
    await safe('帳號選單', () => one('#userBtn')?.click(), 80)
    const item = all('.acct-i').find((x) => /用 .+ 的視角看/.test(text(x)))
    await safe('切成成員', () => item?.click(), 150)
    check(`${label}：切成成員視角，0 pageerror`, !!item && /員工|成員/.test(text(one('#userBtn')) + (one('#userBtn')?.getAttribute('title') || '')) && errors.length === 0, [!!item, one('#userBtn')?.getAttribute('title'), errors])
  }

  // 1. 專案 › 總表 點一列 → 專案快覽（檢查器）
  await safe('總表', () => wb.navigate('project', 0))
  await safe('總表', () => one('.pm-tree [data-pm-tree="index"]')?.click())
  const row = all('[data-ssot-tbl="pmMt"] .pm-mt-name[data-pm-open], [data-ssot-tbl="pmMtMine"] .pm-mt-name[data-pm-open]').find((b) => b.dataset.pmOpen === PID)
  check(`${label}：總表有這個專案的列`, !!row, all('[data-pm-open]').map((b) => b.dataset.pmOpen))
  const before = errors.length
  await safe('點一列', () => row?.click(), 120)
  check(`${label}：總表點一列 0 pageerror`, errors.length === before, errors.slice(before))
  const go = one('[data-g21-go]')
  if (go) {
    const b2 = errors.length
    await safe('前往專案', () => go.click(), 120)
    check(`${label}：檢查器「前往專案」0 pageerror`, errors.length === b2, errors.slice(b2))
  }

  // 2. 反向連結：專案抽屜（舊抽屜，反向連結 Backlinks 在這裡）
  const b3 = errors.length
  await safe('反向連結', () => wb.navigate('project', 0), 60)
  // 從日誌裡的專案卡開專案抽屜（反向連結 Backlinks 在抽屜裡）
  await safe('日誌', () => wb.navigate('journal', 0), 80)
  const card = all(`[data-obj-ty="project"][data-obj-id="${PID}"], [data-rid="${PID}"]`)[0]
  if (card) await safe('開物件卡', () => card.click(), 120)
  const blTexts = all('.blk-i').map((x) => text(x))
  check(`${label}：反向連結 0 pageerror`, errors.length === b3, errors.slice(b3))
  check(`${label}：有日誌本的作者反向連結照舊（${expectCtx.join('、')}）`, expectCtx.every((c) => blTexts.some((t) => t.includes(c))), blTexts)

  // 3. ⌘K 搜專案名
  const b4 = errors.length
  await safe('⌘K', () => wb.navigate('project', 0))
  await safe('⌘K', () => root.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true, cancelable: true })), 80)
  const input = one('#cmdkInput') as HTMLInputElement | null
  check(`${label}：⌘K 開得起來`, !!input)
  if (input) {
    input.value = '柏翰'
    await safe('⌘K 輸入', () => input.dispatchEvent(new dom.window.Event('input', { bubbles: true })), 80)
    const hit = all('#cmdkList .cmdk-i').find((x) => /柏翰/.test(text(x)))
    if (hit) await safe('⌘K 選專案', () => hit.click(), 120)
  }
  check(`${label}：⌘K 0 pageerror`, errors.length === b4, errors.slice(b4))

  // 4. 日誌換人：換到沒有日誌的成員、再換回來
  const b5 = errors.length
  await safe('日誌', () => wb.navigate('journal', 0), 80)
  await safe('換人', () => one('.jd-swap-b')?.click())
  await safe('換人', () => one(`[data-jd-peer="${NOBOOK}"]`)?.click(), 80)
  await safe('換人', () => one('.jd-swap-b')?.click())
  await safe('換人', () => one(`[data-jd-peer="${seat.actor === 'yz' ? 'lily' : 'yz'}"]`)?.click(), 80)
  check(`${label}：日誌換人（含沒有日誌的成員）0 pageerror`, errors.length === b5, errors.slice(b5))

  check(`${label}：整段流程 0 pageerror`, errors.length === 0, errors)
  wb.destroy()
}

await run(
  '負責人',
  { email: 'owner@example.test', actor: 'yz', role: 'owner', canSwitchActor: false },
  { journal: pageWithRef('yz', '負責人提到柏翰YZ'), journalPeers: { lily: pageWithRef('lily', 'Lily提到柏翰LL') } },
  ['負責人提到柏翰YZ', 'Lily提到柏翰LL'],
)
await run(
  '成員 Lily',
  { email: 'lily@example.test', actor: 'lily', role: 'member', canSwitchActor: false },
  { journal: pageWithRef('lily', 'Lily提到柏翰LL'), journalPeers: { yz: pageWithRef('yz', '負責人提到柏翰YZ') } },
  ['負責人提到柏翰YZ', 'Lily提到柏翰LL'],
)
await run(
  '負責人（自己也還沒寫日誌）',
  { email: 'owner@example.test', actor: 'yz', role: 'owner', canSwitchActor: false },
  { journalPeers: { lily: pageWithRef('lily', 'Lily提到柏翰LL') } },
  ['Lily提到柏翰LL'],
)

await run(
  '共用帳號切成成員（成員都沒寫過日誌）',
  { email: 'shared@example.test', actor: 'yz', role: 'owner', canSwitchActor: true },
  { journal: pageWithRef('yz', '負責人提到柏翰YZ'), journalPeers: {} },
  ['負責人提到柏翰YZ'],
  true,
)

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail ? 1 : 0)
