/**
 * 新版介面第 26 輪補缺 26i（最終驗收剩下的小缺口）：V07 殘留、V13／V22 ⌘K 頁名與實況入口。
 *
 *   npx tsx scripts/check-r26i-gaps.mts
 *   npx tsx scripts/check-r26i-gaps.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點：
 *   A. ⌘K 頁名直達：「帳本」「月結」「訊號」「總表」第一列是那一頁，Enter 直接到；
 *      成員只列自己進得去的頁（帳本、月結、對帳、人事、承諾、LINE 官方帳號不出現；「我的憑證」「我的薪資」出現）
 *   B. ⌘K 搜「實況」：第一列是「實況訪談」，Enter 到營運 › 今天、右側是實況
 *   C. V07：就地編輯格子時，輸入框在重畫途中被移除（blur 發生在 innerHTML 裡）——存檔延到重畫之後，
 *      不會在 blur 裡又重畫；值照樣存進去
 *   D. #8 帳本、報帳進度的右側檢查器：「紀錄」只有一顆（模組自己的紀錄分段在時，容器不再多一顆）
 *   E. 帳本快速切格：編輯中按下另一格，第一格存檔重畫會把第二格換掉、點擊被吃掉——存完要打開剛按的那一格
 */
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { mountAll } from './operating-runtime-harness'

const args = process.argv.slice(2)
const at = args.indexOf('--runtime')
const runtimePath = at >= 0 ? pathToFileURL(path.resolve(args[at + 1])).href : undefined

let pass = 0
let fail = 0
function check(label: string, ok: unknown, detail?: unknown) {
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === undefined ? '' : '   → ' + JSON.stringify(detail).slice(0, 300)}`)
}
const tick = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms))
const text = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()
type Row = Record<string, unknown>
type Mounted = { root: HTMLElement; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): Row } }

const wide = (w: number) => {
  const win = (globalThis as unknown as { window: Record<string, unknown> }).window
  win.matchMedia = (q: string) => {
    const mn = /min-width:\s*(\d+)px/.exec(q),
      mx = /max-width:\s*(\d+)px/.exec(q)
    return { matches: (!mn || w >= +mn[1]) && (!mx || w <= +mx[1]), media: q, addEventListener() {}, removeEventListener() {} }
  }
}
async function mount(me: 'yz' | 'lily', width?: number) {
  const r = (await mountAll(
    'showcase',
    runtimePath,
    (state) => {
      if (width) wide(width)
      ;(state.data as Row).me = me
      return state
    },
    { walk: false },
  )) as unknown as Mounted
  const win = r.root.ownerDocument.defaultView as unknown as { Element: { prototype: Record<string, unknown> } }
  win.Element.prototype.scrollIntoView = function () {}
  return r
}
function kit(r: Mounted) {
  const one = (s: string, scope: ParentNode | null = r.root) => (scope ? (scope.querySelector(s) as HTMLElement | null) : null)
  const all = (s: string, scope: ParentNode | null = r.root) => (scope ? (Array.from(scope.querySelectorAll(s)) as HTMLElement[]) : [])
  const win = r.root.ownerDocument.defaultView as unknown as typeof globalThis & { KeyboardEvent: typeof KeyboardEvent; Event: typeof Event }
  const key = async (k: string, extra: Row = {}, target: Element | null = r.root, ms = 60) => {
    target?.dispatchEvent(new win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...extra }))
    await tick(ms)
  }
  const type = async (el: Element | null | undefined, value: string) => {
    if (!el) return
    ;(el as HTMLInputElement).value = value
    el.dispatchEvent(new win.Event('input', { bubbles: true }))
    await tick(60)
  }
  const search = async (q: string) => {
    if (!one('#cmdkWrap.on')) await key('k', { metaKey: true }, r.root, 80)
    await type(one('#cmdkInput'), q)
    return all('#cmdkList .cmdk-i')
  }
  const first = (q: string) => {
    const el = all('#cmdkList .cmdk-i')[0]
    return { t: text(el?.querySelector('.t')) || text(el), h: text(el?.querySelector('.h')), q }
  }
  return { one, all, key, type, search, first, win }
}

/* ------------------------------------------------------------------ */
/* A＋B. 負責人                                                          */
/* ------------------------------------------------------------------ */
{
  const r = await mount('yz')
  const { one, all, key, search, first } = kit(r)
  r.workbench.navigate('journal', 0)
  await tick(80)
  const want: Array<[string, RegExp, RegExp]> = [
    ['帳本', /^帳本$/, /金流/],
    ['月結', /^月結$/, /金流/],
    ['訊號', /^訊號$/, /訊號/],
    ['總表', /^總表$/, /營運/],
  ]
  for (const [q, t, h] of want) {
    await search(q)
    const f = first(q)
    check(`A ⌘K 打「${q}」：第一列就是那一頁（${f.t} · ${f.h}）`, t.test(f.t) && h.test(f.h), f)
  }
  await search('帳本')
  check('A 預覽寫前往哪一頁', /前往 金流 › 帳本/.test(text(one('#gsCkPrev'))), text(one('#gsCkPrev')))
  await key('Enter', {}, one('#cmdkInput'), 150)
  check('A Enter 直接到 金流 › 帳本（左樹亮帳本）', !one('#cmdkWrap.on') && !!one('#gsTree [data-cf-node="ledger"].on, [data-cf-node="ledger"].on'), [text(one('.gs-crumb')), !!one('#cmdkWrap.on')])
  await search('月結')
  await key('Enter', {}, one('#cmdkInput'), 150)
  check('A Enter 直接到 金流 › 月結', !!one('[data-cf-node="close"].on'), text(one('.gs-crumb')))
  await search('總表')
  await key('Enter', {}, one('#cmdkInput'), 150)
  check('A 「總表」Enter → 營運 › 總表', !!one('[data-om-node="all"].on'), text(one('.gs-crumb')))
  await search('訊號')
  await key('Enter', {}, one('#cmdkInput'), 150)
  check('A 「訊號」Enter → 訊號模組', /訊號/.test(text(one('.gs-crumb'))) && !!one('nav.sr-tree'), text(one('.gs-crumb')))

  await search('承諾')
  check('A 負責人：⌘K「承諾」仍有舊名稱表那一列（只對成員收起）', all('#cmdkList .cmdk-i').some((el) => /舊名稱 → 新位置/.test(el.getAttribute('title') || '') && /承諾/.test(text(el))), all('#cmdkList .cmdk-i').map((el) => el.getAttribute('title')).slice(0, 5))
  await key('Escape', {}, one('#cmdkInput'), 40)

  // B. 實況
  r.workbench.navigate('journal', 0)
  await tick(80)
  await search('實況')
  const f = first('實況')
  check('B ⌘K 打「實況」：第一列是「實況訪談」（營運）', /^實況訪談$/.test(f.t) && /營運/.test(f.h), f)
  await key('Enter', {}, one('#cmdkInput'), 200)
  check('B Enter → 營運 › 今天，右側是「實況」（本週實況）', !!one('[data-om-node="today"].on') && /本週實況/.test(text(one('.sitv'))), [text(one('.gs-crumb')), r.root.querySelector('.sitv')?.outerHTML.slice(0, 100), Array.from(r.root.querySelectorAll('[data-gs-itab], [data-sitv-tab]')).map((b) => b.outerHTML.slice(0, 80))])
  check('A／B 全程沒有 runtime 錯誤（負責人）', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* A. 成員只列自己進得去的頁                                              */
/* ------------------------------------------------------------------ */
{
  const r = await mount('lily')
  const { one, all, key, search, first } = kit(r)
  r.workbench.navigate('operating', 0)
  await tick(80)
  const pagesFor = async (q: string) => {
    await search(q)
    return all('#cmdkList .cmdk-i')
      .filter((el) => /頁面/.test(el.getAttribute('title') || ''))
      .map((el) => text(el.querySelector('.t')))
  }
  for (const q of ['帳本', '月結', '對帳', '人事', '承諾', 'LINE 官方帳號', '財務節奏']) {
    const p = await pagesFor(q)
    check(`A 成員：⌘K「${q}」沒有負責人才進得去的頁`, !p.some((t) => t.replace(/^我的/, '') === q), p)
  }
  {
    // fix1：舊名稱表的「承諾」也只給負責人（跟頁面來源一致）
    await search('承諾')
    const legacy = all('#cmdkList .cmdk-i').filter((el) => /舊名稱 → 新位置/.test(el.getAttribute('title') || '')).map((el) => text(el))
    check('A 成員：⌘K「承諾」也不出現舊名稱表的「承諾 → 專案 › 承諾」', legacy.length === 0, legacy)
  }
  for (const [q, t] of [['憑證', '我的憑證'], ['薪資', '我的薪資'], ['實況', '實況訪談'], ['訊號', '訊號']] as const) {
    await search(q)
    const f = first(q)
    check(`A 成員：⌘K「${q}」第一列是自己的「${t}」`, f.t === t, f)
  }
  await search('憑證')
  await key('Enter', {}, one('#cmdkInput'), 150)
  check('A 成員 Enter「我的憑證」→ 金流 › 我的憑證（自己的憑證）', !!one('[data-cf-node="vault"].on') && !!one('[data-fb-page="vault"]'), text(one('.gs-crumb')))
  check('A 成員全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* C. V07：重畫途中被移除的輸入框觸發 blur，不在 blur 裡又重畫                */
/* ------------------------------------------------------------------ */
{
  const r = await mount('yz')
  const { one, all } = kit(r)
  r.workbench.navigate('money', 0)
  await tick(80)
  ;(one('[data-cf-node="ledger"]') as HTMLElement | null)?.click()
  await tick(80)
  // 帳本的交易列（tr[data-tx]）上的摘要格：存檔會寫進那一筆交易
  const cell = all('#inner table[data-fb-ledger] tr[data-tx] button.tc-v').find((b) => /摘要/.test(b.getAttribute('aria-label') || '')) || all('#inner table[data-fb-ledger] tr[data-tx] button.tc-v')[0]
  const label = cell?.getAttribute('aria-label') || ''
  cell?.click()
  await tick(40)
  const input = one('[data-tc-in]') as HTMLInputElement | null
  check('C 點格子打開就地輸入框', !!input, label)
  // 模擬瀏覽器：重畫（innerHTML）移除正在編輯的輸入框時，同步觸發它的 blur；在 blur 裡重畫會被瀏覽器丟錯
  const inner = one('#inner') as HTMLElement
  const proto = Object.getPrototypeOf(inner)
  const desc = (() => {
    for (let p = proto; p; p = Object.getPrototypeOf(p)) {
      const d = Object.getOwnPropertyDescriptor(p, 'innerHTML')
      if (d) return d
    }
    return null
  })()!
  let depth = 0
  let nested = 0
  Object.defineProperty(inner, 'innerHTML', {
    configurable: true,
    get() { return desc.get!.call(this) },
    set(v: string) {
      depth++
      try {
        if (depth > 1) nested++
        const el = (this as HTMLElement).querySelector('[data-tc-in]')
        if (el && depth === 1) el.dispatchEvent(new (r.root.ownerDocument.defaultView as unknown as typeof globalThis).Event('blur'))
        desc.set!.call(this, v)
      } finally {
        depth--
      }
    },
  })
  if (input) input.value = String(input.value) + ' R26I'
  // 點格子後立刻貼上：貼上預覽會重畫整頁（輸入框還開著）
  const dt = { getData: (t: string) => (t === 'text/plain' ? '2026-12-01\tR26I 貼上\t-100' : '') }
  const ev = new (r.root.ownerDocument.defaultView as unknown as typeof globalThis).Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData?: unknown }
  Object.defineProperty(ev, 'clipboardData', { value: dt })
  ;(one('#inner table') || inner).dispatchEvent(ev)
  await tick(80)
  delete (inner as unknown as Record<string, unknown>).innerHTML
  check('C V07 輸入框在重畫途中被移除：blur 裡沒有再重畫（不會撞上 moved in a blur event handler）', nested === 0, { nested })
  // assert-change: 26i fix1 收緊——不再接受「輸入框不見了」當作存檔，一定要帳本那一筆交易真的存進了 R26I（只變嚴）
  const saved = ((r.workbench.snapshot().txns as Row[]) || []).filter((t) => Object.values(t).some((v) => typeof v === 'string' && / R26I$/.test(v)))
  check('C V07 存檔照樣發生（延到重畫之後）：帳本那一筆交易的值真的是「… R26I」', saved.length === 1, { saved, label })
  check('C 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* D. #8 檢查器「紀錄」只有一顆                                          */
/* ------------------------------------------------------------------ */
{
  const r = await mount('yz', 1440)
  const { one, all } = kit(r)
  const logTabs = () => all('#drawer .gs-itabs [data-gs-itab]').filter((b) => !b.hidden && text(b) === '紀錄').length + all('#drawer .ssot-seg button, #drawer .aii-seg button').filter((b) => !b.closest('.gs-absorbed') && text(b) === '紀錄').length
  r.workbench.navigate('money', 0)
  await tick(80)
  ;(one('[data-cf-node="ledger"]') as HTMLElement | null)?.click()
  await tick(80)
  ;(all('#inner table[data-fb-ledger] tr[data-tx] td')[1] as HTMLElement | undefined)?.click()
  await tick(120)
  const tabs1 = all('#drawer .gs-itabs [data-gs-itab]').filter((b) => !b.hidden).map(text)
  check('D 帳本的檢查器：分頁列只有一顆「紀錄」', !!one('#drawer .fb-insp, #gsIHost .fb-insp') && logTabs() === 1, tabs1)
  const logBtn = all('#drawer .gs-itabs [data-gs-itab]').find((b) => !b.hidden && text(b) === '紀錄')
  logBtn?.click()
  await tick(80)
  check('D 帳本：按「紀錄」打開這一筆的紀錄（模組自己的那一頁）', /紀錄|改動|建立/.test(text(one('#gsIHost .fb-insp, #drawer .fb-insp'))) && all('#drawer .gs-itabs [data-gs-itab]').filter((b) => !b.hidden && b.classList.contains('on')).map(text).join() === '紀錄', all('#drawer .gs-itabs [data-gs-itab]').filter((b) => !b.hidden).map((b) => text(b) + (b.classList.contains('on') ? '*' : '')))
  ;(one('[data-cf-node="mine"]') as HTMLElement | null)?.click()
  await tick(80)
  ;(all('#inner tr.ssot-r td')[1] as HTMLElement | undefined)?.click()
  await tick(120)
  const tabs2 = all('#drawer .gs-itabs [data-gs-itab]').filter((b) => !b.hidden).map(text)
  check('D 報帳進度的檢查器：分頁列只有一顆「紀錄」', !!one('[data-fb-insp]') && logTabs() === 1, tabs2)
  r.workbench.navigate('operating', 0)
  await tick(80)
  ;(all('#inner tr.ssot-r td')[1] as HTMLElement | undefined)?.click()
  await tick(120)
  check('D 沒有模組紀錄分段的頁（營運總表）：容器的「紀錄」照常在', all('#drawer .gs-itabs [data-gs-itab="log"]').some((b) => !b.hidden), all('#drawer .gs-itabs [data-gs-itab]').filter((b) => !b.hidden).map(text))
  check('D 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* E. 帳本快速切格                                                       */
/* ------------------------------------------------------------------ */
{
  const r = await mount('yz')
  const { one, all, win } = kit(r)
  r.workbench.navigate('money', 0)
  await tick(80)
  ;(one('[data-cf-node="ledger"]') as HTMLElement | null)?.click()
  await tick(80)
  const cells = () => all('#inner table[data-fb-ledger] tr[data-tx] button.tc-v').filter((b) => /摘要/.test(b.getAttribute('aria-label') || ''))
  const a = cells()[0]
  const aTx = a?.closest('tr')?.getAttribute('data-tx')
  a?.click()
  await tick(40)
  const input = one('[data-tc-in]') as HTMLInputElement | null
  const b = cells().find((x) => x.closest('tr')?.getAttribute('data-tx') !== aTx)
  const bTx = b?.closest('tr')?.getAttribute('data-tx')
  check('E 第一格在編輯、第二格是另一筆交易的摘要', !!input && !!b && !!bTx && bTx !== aTx, { aTx, bTx })
  if (input) input.value = String(input.value) + ' R26I-A'
  // 瀏覽器的順序：按下第二格（pointerdown）→ 第一格 blur 存檔重畫 → 放開時第二格已經被換掉，click 落空
  b?.dispatchEvent(new win.Event('pointerdown', { bubbles: true, composed: true }))
  input?.dispatchEvent(new win.Event('blur'))
  await tick(60)
  // 放開滑鼠：按下與放開不在同一個節點（舊的第二格已被換掉），瀏覽器把 click 送到兩者的共同祖先（表格），不是任何一格
  one('#inner table[data-fb-ledger]')?.dispatchEvent(new win.MouseEvent('click', { bubbles: true, composed: true }))
  await tick(60)
  const open = one('[data-tc-in]')
  check('E 第一格照樣存進去（R26I-A）', ((r.workbench.snapshot().txns as Row[]) || []).some((t) => t.id === aTx && Object.values(t).some((v) => typeof v === 'string' && / R26I-A$/.test(v))))
  check('E 快速切格：第二格打開成就地輸入框（不被存檔重畫吃掉）', !!open && open.closest('tr')?.getAttribute('data-tx') === bTx, { open: !!open, at: open?.closest('tr')?.getAttribute('data-tx'), bTx })
  check('E 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
