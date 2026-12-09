/**
 * 多位成員同一天都寫日誌：負責人的「並排」右欄逐一換人，看到的是各自的內容（第 26l 輪 · Owner #90）。
 *
 *   npx tsx scripts/check-journal-peers.ts
 *
 * 事故的形狀（26l 畫面驗證 blocking）：store 把別人的日誌收成一本 journalPeer、以日期當鍵，
 * 好幾位成員同一天都寫時互相蓋掉——右欄標頭是 A、內容卻是 C；換到 B 是空白。
 * 修正後伺服器給 journalPeers[作者][日期]，工作台依所選的人取。這支把 database 模式掛起來，真的去按「換人」。
 * 舊程式（只認 journalPeer）跑這支會 FAIL：新形狀它不讀，右欄是空的。
 */
import { JSDOM } from 'jsdom'

import type { YuanzhanSeat } from '../src/lib/auth/yuanzhan-actor'
import { operatingToday } from '../src/lib/ui-data/yuanzhan/v5-state'

let checks = 0
let failed = 0

function check(name: string, condition: boolean, detail = '') {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}${detail ? `   → ${detail}` : ''}`)
    return
  }
  failed += 1
  console.error(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`)
}

/** jsdom 沒有的瀏覽器全域，補到剛好夠 runtime 跑起來為止（與 check-journal-day-state 同一套）。 */
function installGlobals(dom: JSDOM) {
  const g = globalThis as unknown as Record<string, unknown>
  g.window = dom.window
  g.document = dom.window.document
  try {
    Object.defineProperty(g, 'navigator', { value: dom.window.navigator, configurable: true })
  } catch {
    /* 某些 node 版本的 navigator 是唯讀 getter */
  }
  const win = dom.window as unknown as Record<string, unknown>
  for (const key of [
    'Node', 'Element', 'HTMLElement', 'CustomEvent', 'Event', 'MutationObserver',
    'AbortController', 'AbortSignal', 'DataTransfer', 'CSS', 'DOMParser', 'XMLSerializer',
  ]) {
    if (win[key]) g[key] = win[key]
  }
  const css = g.CSS as { escape?: (v: string) => string } | undefined
  if (!css || !css.escape) {
    g.CSS = { escape: (v: string) => String(v).replace(/[^a-zA-Z0-9_-]/g, (c) => '\\' + c) }
  }
  g.getComputedStyle = dom.window.getComputedStyle
  g.requestAnimationFrame = (fn: () => void) => setTimeout(fn, 0)
  g.cancelAnimationFrame = (id: number) => clearTimeout(id)
  g.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
  g.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} }
}

type Change = { collection: string; id: string; op: string }
type SentCommand = { op: string; ent: string; label: string; changes: Change[] }
const sent: SentCommand[] = []

function installFetch() {
  const g = globalThis as unknown as Record<string, unknown>
  g.fetch = (_url: string, init?: { method?: string; body?: string }) => {
    if (init?.method === 'POST' && init.body) {
      const payload = JSON.parse(init.body) as { commands?: SentCommand[] }
      for (const command of payload.commands ?? []) sent.push(command)
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ version: sent.length, applied: [], rejected: [] }),
      })
    }
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ version: 0 }) })
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 30))
/** opTouch() 是 1.5 秒的延遲比對；等它跑完才看得到送出去的東西。 */
const settle = () => new Promise((resolve) => setTimeout(resolve, 2200))

const DAY = operatingToday()
const page = (who: string, text: string) => ({ [DAY]: { title: DAY, visibility: 'company', blocks: [{ id: `${who}-1`, t: 'p', ind: 0, text }] } })
const KA = 'lily'
const KB = 'mabcdef0123'
const KC = 'mfedcba9876'
const PEOPLE = [
  { key: 'yz', name: '戴宇星', role: 'owner' as const },
  { key: KA, name: '陳阿甲', role: 'member' as const },
  { key: KB, name: '李阿乙', role: 'member' as const },
  { key: KC, name: '張阿丙', role: 'member' as const },
]

async function main() {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true })
  Object.defineProperty(dom.window, 'innerWidth', { value: 1440, configurable: true })
  Object.defineProperty(dom.window, 'innerHeight', { value: 900, configurable: true })
  installGlobals(dom)
  installFetch()

  const { createV5State } = await import('../src/lib/ui-data/yuanzhan/v5-state')
  const mod = await import('../src/components/yuanzhan/v5/runtime.js')
  const mountV5 = mod.mountV5 as (root: unknown, state: unknown) => { destroy(): void; navigate(wb: string, tab?: number): void }

  const mount = async (seat: YuanzhanSeat, store: Record<string, unknown>) => {
    const state = createV5State('empty', seat, null, 'database', { dayLogs: [], todayIssues: [], lineComments: [], journalComments: [], ...store }, undefined, PEOPLE)
    const root = dom.window.document.createElement('div')
    root.className = 'v5-root'
    dom.window.document.body.replaceChildren(root)
    const workbench = mountV5(root, JSON.parse(JSON.stringify(state)))
    await tick()
    workbench.navigate('journal', 0)
    await tick()
    return { root, workbench }
  }
  const peerText = (root: HTMLElement) => (root.querySelector('#jcPeer') as HTMLElement | null)?.textContent || ''
  const swapTo = async (root: HTMLElement, key: string) => {
    ;(root.querySelector('.jd-swap-b') as HTMLElement | null)?.click()
    await tick()
    ;(root.querySelector(`[data-jd-peer="${key}"]`) as HTMLElement | null)?.click()
    await tick()
  }

  // ── 負責人：三位成員同一天都寫 ─────────────────────────────────────────────
  const owner: YuanzhanSeat = { email: 'owner@example.test', actor: 'yz', role: 'owner', canSwitchActor: false }
  {
    const { root, workbench } = await mount(owner, {
      journal: page('yz', '負責人自己的今天'),
      // 舊形狀：伺服器仍然給「右欄那一位」的那一本（這裡故意放 C，驗證新形狀優先）
      journalPeer: page(KC, '張阿丙的日誌CCC'),
      journalPeers: { [KA]: page(KA, '陳阿甲的日誌AAA'), [KB]: page(KB, '李阿乙的日誌BBB'), [KC]: page(KC, '張阿丙的日誌CCC') },
    })
    check('右欄存在（並排）', !!root.querySelector('#jcPeer'), String(dom.window.innerWidth))
    const first = peerText(root)
    check('負責人右欄預設是第一位成員（陳阿甲），內容是他自己的', first.includes('陳阿甲的日誌AAA') && !first.includes('CCC') && !first.includes('BBB'), first.slice(0, 160))
    await swapTo(root, KB)
    const b = peerText(root)
    check('換到李阿乙：內容是李阿乙的', b.includes('李阿乙的日誌BBB') && !b.includes('AAA') && !b.includes('CCC'), b.slice(0, 160))
    await swapTo(root, KC)
    const c = peerText(root)
    check('換到張阿丙：內容是張阿丙的', c.includes('張阿丙的日誌CCC') && !c.includes('AAA') && !c.includes('BBB'), c.slice(0, 160))
    await swapTo(root, KA)
    const a2 = peerText(root)
    check('換回陳阿甲：仍是陳阿甲的', a2.includes('陳阿甲的日誌AAA') && !a2.includes('CCC'), a2.slice(0, 160))
    const own = (root.querySelector('#inner') as HTMLElement | null)?.textContent || ''
    check('自己的編輯區仍是自己的（別人的本子沒有蓋到自己）', own.includes('負責人自己的今天'))
    check('換人不會送出任何日誌變更', sent.flatMap((x) => x.changes).filter((ch) => ch.collection === 'journal').length === 0)
    workbench.destroy()
  }

  // ── 成員：右欄只有負責人那一篇 ─────────────────────────────────────────────
  {
    const member: YuanzhanSeat = { email: 'a@example.test', actor: KA, role: 'member', canSwitchActor: false }
    const { root, workbench } = await mount(member, {
      journal: page(KA, '陳阿甲的日誌AAA'),
      journalPeer: page('yz', '負責人的今天YYY'),
      journalPeers: { yz: page('yz', '負責人的今天YYY') },
    })
    const t = peerText(root)
    check('成員右欄預設是負責人那一篇', t.includes('負責人的今天YYY'), t.slice(0, 160))
    await swapTo(root, KB)
    const tb = peerText(root)
    check('成員換到另一位成員：沒有內容（伺服器不給別的成員的日誌）', !tb.includes('BBB') && !tb.includes('YYY'), tb.slice(0, 160))
    workbench.destroy()
  }

  // ── 舊形狀相容：只有 journalPeer（單一成員）照舊 ──────────────────────────────
  {
    const { root, workbench } = await mount(owner, { journal: page('yz', '負責人自己的今天'), journalPeer: page(KA, '陳阿甲的日誌AAA') })
    const t = peerText(root)
    check('舊形狀（只有 journalPeer）：右欄照舊是第一位成員的內容', t.includes('陳阿甲的日誌AAA'), t.slice(0, 160))
    workbench.destroy()
  }

  console.log(`\n${checks - failed}/${checks} passed`)
  process.exit(failed ? 1 : 0)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
