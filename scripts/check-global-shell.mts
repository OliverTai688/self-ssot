/**
 * 新版介面第 24 輪（PLN-077 · docx 第 7 章 G-01～G-06、G-12～G-14、G-16）：全域外殼。
 *
 *   npx tsx scripts/check-global-shell.mts
 *   npx tsx scripts/check-global-shell.mts --runtime <path-to-old-runtime.js>   # 換回舊程式，應該失敗
 *
 * 在 jsdom 裡真的點、打字、按鍵：
 *   A. G-01 四區：左軌（圓展＋建立＋模組＋搜尋＋通知＋空間＋頭像）、頂列空了、麵包屑「模組 › 頁」、左樹欄
 *   B. 原本 #tabs 能到的每一頁：每個模組逐頁從麵包屑下拉點進去，落在同一頁；每一頁在左樹、視圖切換或下拉裡看得到
 *   C. G-03 建立選單：C 打開、成員沒有「交易」、專案裡有「在這裡建立」
 *   D. G-04 ⌘K：舊名稱轉址第一列＋已改名、Enter 轉到新位置、空白時「現在需要你」在最前、Tab 切群組
 *   E. G-05 通知浮層：要我回的不算讀過、只通知的算讀過、底部到 訊號 › 通知
 *   F. G-06 帳號選單：佈景、密度、設定、鍵盤快捷鍵；G-12 ⌘⇧S 切空間、分段按鈕跟著
 *   G. G-14 警示列：一次一則、+N；就地回覆寫回原本那一筆（開著浮層時換頁也一樣）、送出後警示列消失
 *   H. G-16 右側檢查器：三個分頁、成員沒有「紀錄」；G-02 回到上次位置、⌘1–6、存個人設定
 *   I. G-13 存檔狀態膠囊（正式資料）：已保存、沒存進去、預覽模式小標籤
 *   J. 示範時鐘：預覽資料時新回覆記在參考日（9/12），不是真實的今天
 *   修正 1（驗證 FAIL 的五項）：
 *   K. 手機（≤760）：預覽標籤不藏、左軌不靠橫捲（頭像與「圓展｜個人」在第二列）；⌘K 有登出、切換視角、身分、設定
 *   L. 1440：沒選任何東西時右側檢查器不佔寬；選一列才停靠，模組的檢查器放進容器；容器 AI 分頁掛上 aiInspectorMount
 *   M. 專案內頁：頁內麵包屑與存檔字樣交給外殼（只一條）、視圖切換到右上；任務檢查器的「檢查器｜AI」「檢查器｜備註」收進容器分頁
 *   N. G-13 存檔：衝突逐筆「用 Lily 的／保留我的」、被拒列有色線且下一次保存成功後仍留著；G-14 回覆時右側顯示請求來源
 *   第 33 輪：editors 逐列（只有看得到的列；沒有這一列的紀錄就寫「對方」）；金流左樹改驗第 13 輪的 finance-books 樹；
 *   專案 › 檔案（第 10 輪）的完整麵包屑、「清單｜縮圖」在右上
 *   --styles <path>：換一份 styles.ts（配 --runtime 證明舊程式會失敗）
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { mountAll } from './operating-runtime-harness'

const args = process.argv.slice(2)
const at = args.indexOf('--runtime')
const runtimePath = at >= 0 ? pathToFileURL(path.resolve(args[at + 1])).href : undefined
const st = args.indexOf('--styles')
const stylesPath = st >= 0 ? path.resolve(args[st + 1]) : path.resolve('src/components/yuanzhan/v5/styles.ts')

let pass = 0
let fail = 0
function check(label: string, ok: unknown, detail?: unknown) {
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === undefined ? '' : '   → ' + JSON.stringify(detail).slice(0, 300)}`)
}
const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms))
const text = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()

type Row = Record<string, unknown> & { id: string }
type Mounted = {
  root: HTMLElement
  errors: string[]
  workbench: { navigate(w: string, t?: number): void; destroy(): void; snapshot(): Record<string, Row[]> }
}
const calls: Array<{ url: string; method: string; body: unknown }> = []
const g = globalThis as unknown as Record<string, unknown>
g.fetch = async (url: string, init?: { method?: string; body?: string }) => {
  calls.push({ url: String(url), method: init?.method || 'GET', body: init?.body ? JSON.parse(init.body) : null })
  return { ok: true, status: 200, json: async () => ({}) }
}

async function mount(prepare?: (s: Record<string, unknown>) => void) {
  return (await mountAll('showcase', runtimePath, (state) => { prepare?.(state) }, { walk: false })) as unknown as Mounted
}
function kit(r: Mounted) {
  const one = (s: string) => r.root.querySelector(s) as HTMLElement | null
  const all = (s: string) => Array.from(r.root.querySelectorAll(s)) as HTMLElement[]
  const win = r.root.ownerDocument.defaultView as unknown as typeof globalThis
  const click = async (el: Element | null | undefined, ms = 40) => { (el as HTMLElement | null)?.click(); await tick(ms) }
  const key = async (k: string, opts: Record<string, unknown> = {}, target: Element = r.root, ms = 40) => {
    target.dispatchEvent(new (win as unknown as { KeyboardEvent: typeof KeyboardEvent }).KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...opts }))
    await tick(ms)
  }
  const rail = (nm: string) => all('#rail .rail-i').find((b) => text(b.querySelector('em')) === nm)
  // 麵包屑的「›」是獨立元素，取字時補回空白：專案 › 總表
  const crumb = () => all('.gs-crumb > :not(.gs-preview)').map((x) => text(x)).filter(Boolean).join(' ')
  const tabOn = () => text(one('#tabs .tab.on, #tabs .cf-face.on'))
  return { one, all, click, key, rail, crumb, tabOn, win }
}

/* ------------------------------------------------------------------ */
/* A＋B：負責人                                                          */
/* ------------------------------------------------------------------ */
{
  const r = await mount()
  const { one, all, click, rail, crumb } = kit(r)
  await click(rail('專案'), 80)
  check('A 左軌：最上方是「圓展」', text(one('.gs-rail .gs-brand')) === '圓展', text(one('.gs-brand')))
  check('A 左軌：建立＋六個模組', !!one('.gs-rail #rail .rail-create') && all('#rail .rail-i').map((b) => text(b.querySelector('em'))).slice(0, 6).join('|') === '日誌|營運|專案|金流|訊號|AI', all('#rail .rail-i').map((b) => text(b.querySelector('em'))))
  check('A 左軌下方：搜尋 ⌘K、通知、圓展｜個人、頭像（全域工具都在這裡）', !!one('.gs-tools .omni') && !!one('.gs-tools #noticeBtn') && all('.gs-tools [data-gs-space]').length === 2 && !!one('.gs-tools #userBtn'))
  check('A 頂列空了：搜尋框、使用者、通知都不在頂列', !one('.topbar .omni') && !one('.topbar #userBtn') && !one('.topbar #noticeBtn'))
  check('A 頁頂是「專案 › 總表」麵包屑，最後一段可以下拉', /^專案 › 總表/.test(crumb()) && !!one('.gs-crumb .gs-cpick'), crumb())
  check('A 左樹在外框的一欄（不在中間面板裡）', !!one('#gsTree .pm-tree') && !one('#inner .pm-tree'))
  check('A 預覽模式縮成麵包屑旁的小標籤', text(one('.gs-crumb .gs-preview')) === '預覽模式 · 不保存')

  // B：逐模組逐頁，從麵包屑下拉點進去
  const reach: string[] = []
  const miss: string[] = []
  for (const mod of ['日誌', '營運', '專案', '金流', '訊號', 'AI']) {
    await click(rail(mod), 80)
    // 能點的分頁（專案總表的「所有專案」是目前這一頁的名字，不是按鈕；金流只有一個子分頁的那一面＝那一面本身）
    const flat = () => all('#tabs button.tab, #tabs .cf-face').filter((b) => !(b.closest('.cf-subtabs') && b.closest('.cf-subtabs')!.querySelectorAll('.tab').length < 2))
    const labels = flat().map((b) => (b.querySelector('b') ? text(b.querySelector('b')) : text(b).replace(/\s*\d+$/, '')))
    if (labels.length < 2) {
      // 只有一頁的模組（AI 的對話）：點左軌就是那一頁，麵包屑寫出來
      if (crumb().startsWith(mod)) reach.push(mod + '/' + (labels[0] || mod)); else miss.push(mod + '（只有一頁，麵包屑不是這個模組）')
      continue
    }
    for (const label of labels) {
      await click(one('.gs-cpick'), 30)
      const item = all('.gs-pop-pages [data-gs-page]').find((b) => text(b) === label)
      if (!item) { miss.push(mod + '/' + label + '（下拉沒有）'); continue }
      await click(item, 80)
      const on = text(one('#tabs .tab.on b, #tabs .cf-face.on b')) || text(one('#tabs .tab.on')).replace(/\s*\d+$/, '')
      // 第 13 輪起金流的四面是外框左樹裡的分組標題（finance-books 的樹，root.__navTree.money）：
      // 那一面＝分組標題在樹上、樹上選中的那一項就在這一組裡、麵包屑寫出那一項。
      const grpOn = (() => {
        const head = all('#gsTree .om-th').find((h) => text(h) === label)
        if (!head) return ''
        for (let el = head.nextElementSibling; el && !el.classList.contains('om-th'); el = el.nextElementSibling) if (el.classList.contains('om-ti') && el.classList.contains('on')) return text(el.querySelector('span')) || text(el)
        return ''
      })()
      const visible = all('#gsTree [data-gs-tab], #gsTree .om-ti, .gs-views [data-gs-view], .gs-crumb').some((b) => text(b).includes(label)) || (!!grpOn && crumb().endsWith(grpOn))
      if (on === label && visible) reach.push(mod + '/' + label)
      else miss.push(`${mod}/${label}（落在 ${on}${visible ? '' : '，左樹／視圖／麵包屑都看不到'}）`)
    }
  }
  // assert-change: 第 21 輪 O-03 營運的「今天」是總表的看法（左樹存好的篩選），從麵包屑下拉點「今天」會落在總表、左樹亮今天、麵包屑寫「營運 › 今天」；
  // 這一頁仍然到得了，只是「落在哪個分頁」是總表。其餘每一頁照舊要落在自己的分頁。
  const todayOk = (x: string) => x.startsWith('營運/今天（落在 總表）')
  check(`B 原本分頁列上的每一頁都從麵包屑下拉到得了（${reach.length} 頁）`, reach.length >= 15 && miss.every(todayOk), miss)
  r.workbench.navigate('operating', 0)
  await tick(80)
  // assert-change: 第 21 輪 O-01 ①／O-03～O-06 照 after 圖：右上視圖切換是「表格｜日曆｜甘特｜節奏」（今天是左樹的看法、熱力改名節奏）。
  check('B 營運的表格／日曆／甘特／節奏是右上視圖切換', all('.gs-views [data-gs-view]').map((b) => text(b)).join('|') === '表格|日曆|甘特|節奏', all('.gs-views button').map((b) => text(b)))
  await click(one('.gs-views [data-gs-view="日曆"]'), 80)
  check('B 視圖切換＝按原本那顆分頁（營運 › 日曆）', text(one('#tabs .tab.on')) === '日曆' && /營運 › /.test(crumb()), [text(one('#tabs .tab.on')), crumb()])
  r.workbench.navigate('commit', 0)
  await tick(60)
  await click(rail('專案'), 80)
  await click(one('#gsTree [data-pm-tree="index"]'), 80)
  // assert-change: Owner #72 照 after 拿掉重複入口——左樹已有「承諾」，「頁面·內部承諾／外部承諾」不再補；內部／外部承諾仍從「承諾」那一頁的分頁列到得了
  check('B 專案總表的左樹不再重複列內部／外部承諾（左樹已有「承諾」）', !all('#gsTree .gs-tx .om-ti').some((b) => /^(內部|外部)承諾$/.test(text(b))) && !!one('#gsTree [data-pm-tree="commit"]'), all('#gsTree .gs-tx .om-ti').map((b) => text(b)))
  await click(one('#gsTree [data-pm-tree="commit"]'), 80)
  check('B 左樹「承諾」→ 分頁列有內部承諾與外部承諾（入口還在）', ['內部承諾', '外部承諾'].every((l) => all('#tabs .tab').some((t) => text(t) === l)), all('#tabs .tab').map((t) => text(t)))
  await click(rail('專案'), 80)
  await click(one('#gsTree [data-pm-tree="index"]'), 80)
  r.workbench.navigate('money', 0)
  await tick(80)
  // 第 13 輪起金流有自己的樹（finance-books，root.__navTree.money）：外框把它搬進左樹欄，四面是樹上的四組。
  check('B 金流的四面在左樹（模組自己的樹搬進外框的一欄，不留在中間面板）', all('#gsTree .cf-tree > .om-th').map((b) => text(b)).join('|') === '節奏|收單|帳務|洞察' && !one('#inner .cf-tree') && !one('#gsTree[hidden]'), all('#gsTree .om-th').map((b) => text(b)))
  // 左樹「收單」這一組＝按金流的那一面，三個子分頁都列在組裡；逐項點：落在「收單」那一面、子分頁是對應的那一頁、樹上只有那一項亮
  {
    const keys = ['inbox', 'mine', 'vault']
    const listed = (() => { const head = all('#gsTree .om-th').find((h) => text(h) === '收單'); const out: string[] = []; for (let el = head?.nextElementSibling; el && !el.classList.contains('om-th'); el = el.nextElementSibling) out.push((el as HTMLElement).dataset.cfNode || ''); return out })()
    const landed: string[] = []
    for (const k of keys) {
      await click(one(`#gsTree [data-cf-node="${k}"]`), 80)
      landed.push([text(one('#tabs .cf-face.on b')), text(one('#tabs .cf-subtabs .tab.on')), all('#gsTree .om-ti.on').map((b) => b.dataset.cfNode).join(',')].join('/'))
    }
    // assert-change: V06 子分頁名稱改成跟左樹同一份（負責人的「mine」是「報帳進度」，不再是「我的報帳」）
    check('B 左樹點「收單」組的每一項＝按金流的那一面，子分頁跟著（收件匣｜報帳進度｜憑證庫，跟左樹同一個詞）', listed.join('|') === keys.join('|') && landed.join(' ') === '收單/收件匣/inbox 收單/報帳進度/mine 收單/憑證庫/vault', [listed, landed])
  }

  /* H：回到上次位置、⌘1–6、存個人設定 */
  r.workbench.navigate('operating', 0)
  await tick(80)
  await click(one('.gs-views [data-gs-view="甘特"]'), 80)
  await click(rail('訊號'), 80)
  await click(rail('營運'), 80)
  check('H 點模組回到上次停的位置（營運 › 甘特）', text(one('#tabs .tab.on')) === '甘特', text(one('#tabs .tab.on')))
  const { key } = kit(r)
  await key('3', { metaKey: true }, r.root, 80)
  check('H ⌘3 直達第 3 個模組（專案）', text(one('.gs-crumb .gs-cmod')) === '專案', crumb())
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* C～G：負責人的浮層與警示列                                            */
/* ------------------------------------------------------------------ */
{
  const r = await mount((s) => { s.demoClock = true })
  const { one, all, click, key, rail, crumb } = kit(r)
  r.workbench.navigate('operating', 0)
  await tick(80)

  // C 建立
  await key('c', {}, r.root, 60)
  const items = () => all('.gs-pop-create [data-gs-ci] b').map((b) => text(b))
  check('C 按 C 打開建立浮層（不是 ⌘K）', !!one('.gs-pop-create') && !one('#cmdkWrap.on'))
  check('C 常用：日誌一行、議題／請人回覆、營運事件、交易、拍單據／報帳、連結、新專案', items().join('|') === '日誌一行|議題／請人回覆|營運事件|交易|拍單據／報帳|連結|新專案', items())
  check('C 每一項有單鍵', all('.gs-pop-create [data-gs-ci] kbd').map((k) => text(k)).join('') === 'JIE$RLP')
  await key('Escape', {}, one('.gs-cf-in') || r.root, 40)
  check('C Esc 關掉', !one('.gs-pop-create'))
  const proj = (r.workbench.snapshot().projects || [])[0]
  r.workbench.navigate('project', 0)
  await tick(60)
  ;(all('#gsTree .pm-tree [data-pm-tree-proj]')[0] as HTMLElement | undefined)?.click()
  await tick(80)
  await click(one('#rail .rail-create'), 60)
  check('C 在專案裡按建立：上段「在這裡建立 · 專案名」＋任務', /^在這裡建立 · /.test(text(one('.gs-pop-create .gs-ch'))) && items()[0] === '任務', [text(one('.gs-pop-create .gs-ch')), items()[0], proj?.id])
  await click(one('#rail .rail-create'), 40)

  // D ⌘K
  r.workbench.navigate('project', 0)
  await tick(60)
  await key('k', { metaKey: true }, r.root, 60)
  const input = one('#cmdkInput') as HTMLInputElement | null
  const groups = () => all('#cmdkList .cmdk-g').map((x) => text(x))
  check('D ⌘K 空白時「現在需要你」排第一（逾期與待回）', groups()[0] === '現在需要你', groups())
  check('D 空白時有「跳到」模組直達（⌘1–6、設定 ⌘,），沒有一長串新增', groups().includes('跳到') && all('#cmdkList .gs-ck-chip').length === 7 && !groups().includes('新增'), groups())
  if (input) { input.value = '時間線'; input.dispatchEvent(new Event('input', { bubbles: true })) }
  await tick(40)
  check('D 打舊名稱：第一個群組是「舊名稱 → 新位置」、第一列標「已改名」', groups()[0] === '舊名稱 → 新位置' && /時間線.*營運 › 日曆.*已改名/.test(text(one('#cmdkList .cmdk-i'))), [groups()[0], text(one('#cmdkList .cmdk-i'))])
  check('D 右側預覽說明它現在在哪', /營運 › 日曆/.test(text(one('#gsCkPrev'))))
  check('D 動作群組：新增營運事件「時間線」、問 AI', all('#cmdkList .cmdk-i').some((x) => /新增營運事件「時間線」/.test(text(x))) && all('#cmdkList .cmdk-i').some((x) => /問 AI/.test(text(x))))
  await key('Tab', {}, input || r.root, 40)
  check('D Tab 切到「物件」群組：沒有舊名稱與動作', all('#cmdkList .cmdk-g').every((x) => !/舊名稱|動作|新增/.test(text(x))) && one('[data-gs-ck="obj"]')?.classList.contains('on'), groups())
  await key('Tab', { shiftKey: true }, input || r.root, 40)
  await key('Enter', {}, input || r.root, 80)
  check('D Enter：舊名稱轉到新位置（營運 › 日曆）', !one('#cmdkWrap.on') && text(one('#tabs .tab.on')) === '日曆' && /^營運/.test(crumb()), [text(one('#tabs .tab.on')), crumb()])

  // E 通知：左軌的「通知」打開小浮層（訊號線第 16 輪的 #sdPop；沒有它時是外殼自己的浮層）
  r.workbench.navigate('operating', 0)
  await tick(60)
  const before = r.workbench.snapshot().requests || []
  await click(one('#noticeBtn'), 60)
  const pop = () => one('#sdPopWrap.on #sdPop') || one('.gs-pop-notice')
  check('E 左軌「通知」打開小浮層（不是右側抽屜）', !!pop() && !one('#drawer.on'))
  const after = r.workbench.snapshot().requests || []
  const askSeen = after.filter((x) => x.to === 'yz' && x.kind !== 'notice' && !(before.find((b) => b.id === x.id) as Row | undefined)?.seenAt && x.seenAt)
  check('E 打開浮層：要我回的不算讀過', askSeen.length === 0, askSeen.map((x) => x.id))
  check('E 浮層裡就地回覆（請你回覆有回覆框或按鈕、做決定有選項）', !!pop()?.querySelector('[data-sd-bell-reply], [data-sd-bell-opt], [data-gs-nt-reply], [data-gs-nt-opt]'))
  await click(pop()?.querySelector('[data-sd-bell-all], [data-gs-nt-page]'), 80)
  check('E 底部：到 訊號 › 通知', !pop() && /^訊號 › 通知/.test(crumb()), crumb())

  // G 警示列＋就地回覆（換頁也寫回原本那一筆）
  r.workbench.navigate('project', 0)
  await tick(60)
  // assert-change: Owner #62 2026-12-07 頂端逾期橫幅照 after 拿掉——改驗「頂端沒有警示列、通知鈴有逾期項」，就地回覆從通知鈴的逾期項打開（流程與斷言同原本）
  check('G 頂端沒有逾期警示列', !one('#gsAlert') || one('#gsAlert')?.hidden === true, text(one('#gsAlert')))
  await click(one('#noticeBtn'), 60)
  const lateItem = all('[data-g62-late] [data-g62-rq]').find((n) => !!n.querySelector('[data-g62-reply]'))
  const rid = lateItem?.dataset.g62Rq || ''
  check('G 通知鈴有逾期項：要我回的那一則標「逾期」並有「回覆」', !!lateItem && /^逾期 /.test(text(lateItem)) && / 問「/.test(text(lateItem)) && !!rid && one('#noticeBtn')?.classList.contains('has-late'), text(one('[data-g62-late]')))
  await click(lateItem?.querySelector('[data-g62-reply]'), 40)
  const box = one('.gs-pop-reply textarea') as HTMLTextAreaElement | null
  check('G 回覆浮層：輸入框＋好／不用／我晚點回＋送出', !!box && all('.gs-pop-reply [data-gs-q]').map((b) => text(b)).join('|') === '好|不用|我晚點回' && !!one('.gs-pop-reply [data-gs-send]'))
  if (box) { box.value = '要，我週日先去拿'; box.dispatchEvent(new Event('input', { bubbles: true })) }
  // 浮層開著的時候畫面重畫（例如背景同步）：送出仍寫回原本那一筆
  const send = one('.gs-pop-reply [data-gs-send]')
  ;(r.root.querySelector('#inner') as HTMLElement).insertAdjacentHTML('beforeend', '<div></div>')
  await tick(20)
  await click(send, 80)
  const req = (r.workbench.snapshot().requests || []).find((x) => x.id === rid) as (Row & { replies?: Array<{ x: string; at: number }>; firstReplyAt?: number }) | undefined
  const last = req?.replies?.at(-1)
  check('G 送出：回覆寫回原本那一筆、計時停止', last?.x === '要，我週日先去拿' && !!req?.firstReplyAt, last)
  // assert-change: Owner #62 2026-12-07 頂端逾期橫幅照 after 拿掉——原本驗「從警示列消失」，改驗通知鈴裡那一則不再是逾期待回
  await click(one('#noticeBtn'), 60)
  check('G 送出後那一則不再是通知鈴的逾期待回', !all('[data-g62-late] [data-g62-rq]').some((n) => n.dataset.g62Rq === rid && !!n.querySelector('[data-g62-reply]')), rid)
  await key('Escape', {}, r.root, 40)
  const d = last ? new Date(last.at) : null
  const day = d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : ''
  check('J 示範時鐘：預覽資料新回覆記在參考日 2026-09-12（不是真實的今天）', day === '2026-09-12', day)

  // F 帳號選單、空間
  await click(one('#userBtn'), 60)
  check('F 帳號選單：佈景、密度、設定、身分與可見性、鍵盤快捷鍵、登出', /佈景.*密度.*設定.*身分與可見性.*鍵盤快捷鍵.*登出/.test(text(one('#acctMenu'))), text(one('#acctMenu')).slice(0, 120))
  check('F 帳號選單往上展開（貼著左下頭像）', one('#acctMenu')?.classList.contains('gs-am') && one('#acctMenu')?.style.bottom !== '')
  await key('Escape', {}, r.root, 40)
  check('F 帳號選單按 Esc 關掉（第 33 輪）', !one('#acctMenu') && !one('#acctScrim'))
  ;(r.root.querySelector('#acctScrim') as HTMLElement | null)?.click()
  await tick(30)
  await key('s', { metaKey: true, shiftKey: true }, r.root, 80)
  check('F ⌘⇧S 切到個人空間、分段按鈕跟著', r.root.dataset.space === 'personal' && !!one('[data-gs-space="personal"].on'), r.root.dataset.space)
  check('F 個人空間：麵包屑「個人空間 › 私人日誌」、不顯示警示列', /^個人空間 › 私人日誌/.test(crumb()) && (one('#gsAlert')?.hidden ?? true), crumb())
  await click(one('[data-gs-space="team"]'), 80)
  check('F 點「圓展」切回', r.root.dataset.space === 'team')
  check('C～G 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  // H 右側檢查器三分頁（負責人）
  r.workbench.navigate('operating', 0)
  await tick(60)
  ;(all('#inner tr.ssot-r')[0] as HTMLElement | undefined)?.click()
  await tick(60)
  await click(all('.ssot-insp button').find((b) => text(b).startsWith('開完整工作')), 60)
  check('H 右側檢查器：檢查器／AI／紀錄三個分頁', all('#drawer [data-gs-itab]').filter((b) => !b.hidden).map((b) => text(b)).join('|') === '檢查器|AI|紀錄')
  await click(one('#drawer [data-gs-itab="log"]'), 40)
  check('H 紀錄分頁：這一筆的修改紀錄（或「還沒有」）', /修改紀錄|·/.test(text(one('#gsIPane'))) && one('#drawer')?.dataset.gsItab === 'log', text(one('#gsIPane')).slice(0, 80))
  await key('Escape', {}, r.root, 40)
  check('H Esc 關掉後回到「檢查器」分頁', !one('#drawer.on') && one('#drawer')?.dataset.gsItab === 'insp')
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* 成員視角（Lily）                                                      */
/* ------------------------------------------------------------------ */
{
  const r = await mount((s) => { (s.data as { me: string }).me = 'lily' })
  const { one, all, click, key } = kit(r)
  r.workbench.navigate('operating', 0)
  await tick(80)
  await key('c', {}, r.root, 60)
  const items = all('.gs-pop-create [data-gs-ci] b').map((b) => text(b))
  check('成員 建立選單沒有「交易」與「新專案」，有「拍單據／報帳」', !items.includes('交易') && !items.includes('新專案') && items.includes('拍單據／報帳'), items)
  check('成員 建立選單的 DOM 裡沒有交易（不是藏起來）', !/記一筆收入或支出/.test(r.root.querySelector('.gs-pop-create')?.innerHTML || ''))
  await key('Escape', {}, one('.gs-cf-in') || r.root)
  // assert-change: Owner #62 2026-12-07 頂端逾期橫幅照 after 拿掉（「成員 警示列依角色換文案」改驗「成員 頂端沒有逾期警示列」，逾期在通知鈴）；同一區塊另有 after G-18 成員紀錄分頁（第 37 輪，見下一則註記）
  check('成員 頂端沒有逾期警示列', !one('#gsAlert') || one('#gsAlert')?.hidden === true, text(one('#gsAlert')))
  // 打開一筆的完整工作（右側檢查器）：第 37 輪起成員也有「紀錄」分頁（只列自己的改動）
  ;(all('#inner tr.ssot-r')[0] as HTMLElement | undefined)?.click()
  await tick(60)
  await click(all('.ssot-insp button').find((b) => text(b).startsWith('開完整工作')), 60)
  const logBtn = one('#drawer [data-gs-itab="log"]')
  // assert-change: Owner #62 2026-12-07 頂端逾期橫幅照 after 拿掉（本區塊原「成員 警示列依角色換文案」改驗上方「成員 頂端沒有逾期警示列」）＋after G-18 成員在自己物件的「紀錄」分頁看自己的改動（第 37 輪：原本驗「成員沒有紀錄分頁」，改驗分頁在、而且只列自己的改動）
  check('成員 右側檢查器有檢查器／AI／紀錄分頁（紀錄只列自己的改動）', !!one('#drawer.on') && !!one('#drawer [data-gs-itab="ai"]') && !!logBtn && logBtn.hidden === false)
  await click(logBtn, 40)
  const logText = text(one('#gsIPane'))
  check('成員 紀錄分頁寫明只列自己的改動，沒有負責人的改動', /只列你自己的改動/.test(logText) && !/戴宇星/.test(logText.replace(/^[^只]*只列你自己的改動[^。]*。/, '')), logText.slice(0, 120))
  await click(one('#drawer [data-gs-itab="insp"]'), 40)
  check('成員 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* I：正式資料的存檔膠囊；上次位置存個人設定                              */
/* ------------------------------------------------------------------ */
{
  calls.length = 0
  const r = await mount((s) => {
    s.dataSource = 'database'
    s.settings = { basic: {}, personal: { 'nav.last': JSON.stringify({ operating: { wb: 'operating', tab: 4, path: '營運 › 節奏' } }) }, org: {}, catalog: [] }
  })
  const { one, click, rail } = kit(r)
  r.workbench.navigate('journal', 0)
  await tick(80)
  check('I 正式資料：沒有預覽模式小標籤', !one('.gs-crumb .gs-preview'))
  check('I 存檔狀態膠囊在右上、寫「已保存」', text(one('.gs-hr #gsSave')) === '已保存' && one('#gsSave')?.dataset.state === 'idle', [text(one('#gsSave')), one('#gsSave')?.dataset.state])
  await click(rail('營運'), 80)
  // assert-change: 第 21 輪「熱力」改名「節奏」並排到分頁 4；上次位置的設定與期望值跟著換，驗的仍是跨裝置讀回。
  check('I 上次位置從個人設定讀回來（跨裝置）：點營運落在節奏（原熱力）', text(one('#tabs .tab.on')) === '節奏', text(one('#tabs .tab.on')))
  await click(rail('專案'), 80)
  await tick(900)
  const saved = calls.filter((c) => c.url.endsWith('/api/company/settings') && c.method === 'PATCH' && (c.body as { key?: string })?.key === 'nav.last')
  check('I 換模組時把上次位置存回個人設定 nav.last', saved.length >= 1 && /"operating"/.test(String((saved.at(-1)?.body as { value?: string })?.value)), saved.length)
  check('I 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}


/* ------------------------------------------------------------------ */
/* K：手機（靜態樣式）＋⌘K 的帳號動作                                    */
/* ------------------------------------------------------------------ */
let shellCss = ''
{
  const css = (() => { const t = fs.readFileSync(stylesPath, 'utf8'); return JSON.parse(t.slice(t.indexOf('=') + 1).trim().replace(/;?\s*$/, '')) as string })()
  const shell = css.slice(css.indexOf('全域外殼（新版介面第 24 輪'))
  const mobile = (() => { const i = shell.indexOf('@media (max-width:760px){'); if (i < 0) return ''; let d = 0, j = i; for (; j < shell.length; j++) { if (shell[j] === '{') d++; else if (shell[j] === '}') { d--; if (d === 0) break } } return shell.slice(i, j) })()
  check('K 手機：預覽模式標籤不藏（≤760 沒有 .gs-preview{display:none}）', !!mobile && !/\.gs-preview\{display:none/.test(mobile), mobile.match(/\.gs-preview\{[^}]*\}/)?.[0])
  check('K 手機：左軌不靠橫捲（換到第二列：flex-wrap:wrap、沒有 overflow-x:auto）', /\.gs-rail\{[^}]*flex-wrap:wrap/.test(mobile) && !/\.gs-rail\{[^}]*overflow-x:auto/.test(mobile), mobile.match(/\.gs-rail\{[^}]*\}/)?.[0])
  check('K 手機：工具列（搜尋、通知、空間、頭像）靠右排在同一組', /\.gs-tools\{[^}]*margin-left:auto/.test(mobile))
  shellCss = shell
  check('M 專案內頁的頁內麵包屑列交給外殼（.pmd-top 不顯示）', /#inner \.pmd-top\{display:none\}/.test(shell))

  const r = await mount()
  const { one, all, key } = kit(r)
  r.workbench.navigate('operating', 0)
  await tick(60)
  await key('k', { metaKey: true }, r.root, 60)
  const input = one('#cmdkInput') as HTMLInputElement | null
  const find = async (q: string) => { if (input) { input.value = q; input.dispatchEvent(new Event('input', { bubbles: true })) } await tick(30); return all('#cmdkList .cmdk-i').map((x) => text(x.querySelector('.t'))) }
  check('K ⌘K 找得到「登出」', (await find('登出')).includes('登出'))
  check('K ⌘K 找得到「用 Lily 的視角看」（打「切換視角」也找得到）', (await find('切換視角')).includes('用 Lily 的視角看'))
  check('K ⌘K 找得到「身分與可見性」與「設定」', (await find('身分')).includes('身分與可見性') && (await find('設定')).includes('設定'))
  await key('Escape', {}, input || r.root, 30)
  const sig = all('#rail .rail-i').find((b) => text(b.querySelector('em')) === '訊號')
  sig?.dispatchEvent(new Event('mouseenter'))
  await tick(500)
  check('K 訊號 hover 只有一張卡：外殼小卡呈現訊號線的徽章資料（sigBadgePopHtml），LINE 待確認 3', /訊號 · \d+ 件要你處理/.test(text(one('.gs-pop-card .gs-rc-sig'))) && /LINE 待確認 3/.test(text(one('.gs-pop-card'))) && all('.gs-pop-card').length === 1, text(one('.gs-pop-card')))
  check('K 訊號線自己的徽章浮層（#slBadgePop）由外殼收起（同一份資料不出現兩張卡）', /#slBadgePop\{display:none!important\}/.test(shellCss), '')
  r.workbench.destroy()
  const m = await mount((s) => { (s.data as { me: string }).me = 'lily' })
  const mk = kit(m)
  await mk.key('k', { metaKey: true }, m.root, 60)
  const mi = mk.one('#cmdkInput') as HTMLInputElement | null
  if (mi) { mi.value = '交易'; mi.dispatchEvent(new Event('input', { bubbles: true })) }
  await tick(30)
  check('K 成員 ⌘K 沒有「新增交易」（帳由負責人記，伺服器同一條規則）', !mk.all('#cmdkList .cmdk-i').some((x) => /新增交易/.test(text(x))))
  m.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* L＋M：1440 寬（matchMedia）：檢查器只在有東西時停靠；專案內頁           */
/* ------------------------------------------------------------------ */
const wide = (w: number) => () => {
  const win = (globalThis as unknown as { window: Record<string, unknown> }).window
  win.matchMedia = (q: string) => { const mn = /min-width:\s*(\d+)px/.exec(q), mx = /max-width:\s*(\d+)px/.exec(q); return { matches: (!mn || w >= +mn[1]) && (!mx || w <= +mx[1]), media: q, addEventListener() {}, removeEventListener() {} } }
}
{
  const r = await mount((s) => { wide(1440)(); s.demoClock = false })
  const { one, all, click, rail } = kit(r)
  r.workbench.navigate('operating', 0)
  await tick(80)
  check('L 1440 沒選任何東西：右側檢查器不佔寬（沒有停靠）', !r.root.classList.contains('gs-dock') && !one('#drawer.gs-docked'))
  ;(all('#inner tr.ssot-r')[0] as HTMLElement | undefined)?.click()
  await tick(80)
  check('L 選一列：檢查器停靠在右側，模組的檢查器放進容器（不在中間面板裡）', r.root.classList.contains('gs-dock') && !!one('#drawer.gs-docked #gsIHost .om-insp') && !one('#inner .om-insp'))
  await click(one('#drawer [data-gs-itab="ai"]'), 60)
  check('L 容器的 AI 分頁：在這一筆上問 AI（aiInspectorMount）', !!one('#gsIPane .aii-host[data-aii-on]') && one('#drawer')?.dataset.gsItab === 'ai', text(one('#gsIPane')).slice(0, 80))
  await click(one('#drawer [data-gs-itab="insp"]'), 60)
  ;(one('#gsIHost .om-insp button[aria-label^="關閉"]') as HTMLElement | null)?.click()
  await tick(80)
  check('L 關掉那一列：檢查器收起、不再佔寬', !r.root.classList.contains('gs-dock'))

  // M 專案內頁
  await click(rail('專案'), 80)
  await click(all('#gsTree [data-pm-tree-proj]')[0], 80)
  const crumbs = all('.gs-crumb').length
  check('M 專案內頁：外殼麵包屑一條（模組的 .pmd-top 交給 CSS 收起）、內容是「專案 › 專案名 › 頁」', crumbs === 1 && /^專案 ›.+›/.test(kit(r).crumb()), [crumbs, kit(r).crumb()])
  const tasks = all('#gsTree .pm-tree-sub [data-pm-tree-tab]').find((b) => /任務/.test(text(b)))
  await click(tasks, 80)
  check('M 視圖切換只在右上（頁內那一排搬走了）', !!one('.gs-hr .pm-subnav') || !one('#inner .pm-subnav'))
  ;(all('#inner tr.ssot-r')[0] as HTMLElement | undefined)?.click()
  await tick(80)
  const bar = () => all('#drawer .gs-itabs [data-gs-itab]').filter((b) => !b.hidden).map((b) => text(b))
  check('M 任務檢查器在容器裡，模組自己的「檢查器｜AI」分段收進容器分頁（只有一排）', !!one('#gsIHost .pmd-insp') && all('#gsIHost .aii-seg').every((x) => x.classList.contains('gs-absorbed')) && bar()[0] === '檢查器' && bar().includes('AI'), bar())
  await click(one('#drawer [data-gs-itab="ai"]'), 80)
  check('M 點容器的 AI：換成模組的 AI 內容（aiInspectorHtml）', !!one('#gsIHost .aii-host') && one('#drawer [data-gs-itab="ai"]')?.classList.contains('on'), bar())
  await click(one('#drawer [data-gs-itab="insp"]'), 80)
  // M 專案 › 檔案（main 第 10 輪 pm-files）：左樹欄換成資料夾樹，外殼麵包屑照頁內那一條寫完整位置，
  // 能點的段落照樣能點；「清單｜縮圖」搬到右上（頁內那一列收起後不能不見）（第 33 輪）
  await click(all('#gsTree [data-pm-tree-proj]').find((b) => /柏翰/.test(text(b))), 80)
  const files = all('#gsTree .pm-tree-sub [data-pm-tree-tab]').find((b) => /檔案/.test(text(b)))
  await click(files, 120)
  check('M 檔案頁：外殼麵包屑一條，寫出「專案 › 專案 › 檔案 › 雲端資料夾 › 資料夾」', all('.gs-crumb').length === 1 && /^專案 › 柏翰 › 檔案 › 雲端資料夾 › \S/.test(kit(r).crumb()) && all('.gs-crumb .gs-clink').map((b) => text(b)).join('|') === '柏翰|檔案|雲端資料夾', [kit(r).crumb(), all('.gs-crumb .gs-clink').map((b) => text(b))])
  check('M 檔案頁：「清單｜縮圖」在右上', all('.gs-hr .pmf-view button').map((b) => text(b)).join('|') === '清單|縮圖' && !one('#inner .pmf-view'), all('.pmf-view button').map((b) => text(b)))
  await click(all('.gs-hr .pmf-view button').find((b) => text(b) === '縮圖'), 80)
  check('M 檔案頁：右上點「縮圖」＝按原本那顆（換成格狀）', text(one('.gs-hr .pmf-view button.on')) === '縮圖', text(one('.gs-hr .pmf-view')))
  await click(all('.gs-crumb .gs-clink').find((b) => text(b) === '柏翰'), 120)
  check('M 檔案頁：點麵包屑「柏翰」回到這個專案（不在檔案頁）', /^專案 › 柏翰/.test(kit(r).crumb()) && !/檔案/.test(kit(r).crumb()), kit(r).crumb())
  check('L～M 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* N：正式資料的存檔（修正 2）：逐欄比對、對方是誰、被拒；G-14 回覆時右側顯示來源 */
/* ------------------------------------------------------------------ */
{
  type Iss = Row & { t: string; st: string }
  type Cmd = { clientRef: string; label?: string; changes: Array<{ collection: string; id: string; op: string; after?: Iss }> }
  const server = { version: 3, mode: 'ok' as 'conflict' | 'reject' | 'ok', store: {} as { issues: Iss[] }, editors: {} as Record<string, Record<string, { actor: string; at: string }>>, posts: [] as Cmd[][] }
  let target = null as Iss | null
  let other = null as Iss | null
  const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body })
  g.fetch = async (url: string, init?: { method?: string; body?: string }) => {
    const u = String(url), method = init?.method || 'GET'
    calls.push({ url: u, method, body: init?.body ? JSON.parse(init.body) : null })
    if (u.endsWith('/api/company/operating/commands') && method === 'POST') {
      const sent = JSON.parse(init!.body!) as { commands: Cmd[] }
      if (server.mode === 'conflict') { server.mode = 'ok'; server.version++; return reply(409, { version: server.version }) }
      if (server.mode === 'reject') { server.mode = 'ok'; server.version++; return reply(200, { version: server.version, applied: [], rejected: [{ clientRef: sent.commands[0].clientRef, code: 'forbidden', message: '這一筆只有負責人能改' }] }) }
      server.posts.push(sent.commands)
      // 跟真的伺服器一樣：收下的列寫進 store
      for (const ch of sent.commands.flatMap((c) => c.changes)) if (ch.collection === 'issues' && ch.after) server.store.issues = server.store.issues.map((x) => (x.id === ch.id ? JSON.parse(JSON.stringify(ch.after)) : x))
      server.version++
      return reply(200, { version: server.version, applied: sent.commands.map(() => 'ok'), rejected: [] })
    }
    if (u.endsWith('/api/company/operating/store')) return reply(200, { version: server.version, store: JSON.parse(JSON.stringify(server.store)), editors: server.editors })
    if (u.endsWith('/api/company/operating/commands')) return reply(200, { version: server.version })
    return reply(200, {})
  }
  const r = await mount((s) => {
    wide(1440)()
    s.dataSource = 'database'
    s.settings = { basic: {}, personal: {}, org: {}, catalog: [] }
    const issues = (s.data as { issues: Iss[] }).issues
    target = issues.find((x) => x.t === 'develop interface and tenant test') || issues[0]
    other = issues.find((x) => x.id !== target!.id) || null
    server.store = { issues: JSON.parse(JSON.stringify(issues)) }
    // 第 38 輪安全修正：正式資料（database）不再注入示範請求（demoInjectAllowed），G-14 要的逾期請求由夾具自己帶
    const data = s.data as Record<string, any>
    const day = String(data.today)
    data.journalPeer = { ...(data.journalPeer || {}), [day]: { title: day, blocks: [{ id: 'gs-rq1', t: 'p', ind: 0, text: '週一拍攝要不要多加一台補光燈？', req: 'REQ-GS-1' }] } }
    data.requests = [...(data.requests || []), { id: 'REQ-GS-1', from: 'lily', to: 'yz', day, blockId: 'gs-rq1', text: '週一拍攝要不要多加一台補光燈？', kind: 'ask', options: [], sentAt: Date.now() - 26 * 3600e3, replies: [], nudges: [], pinged: {} }]
  })
  const { one, all, click } = kit(r)
  const win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
  const iss = (id = target!.id) => ((r.workbench.snapshot().issues || []) as Iss[]).find((x) => x.id === id)
  const srv = (id = target!.id) => server.store.issues.find((x) => x.id === id)!
  const setSrv = (id: string, patch: Partial<Iss>) => { server.store.issues = server.store.issues.map((x) => (x.id === id ? { ...x, ...patch } : x)) }
  r.workbench.navigate('operating', 0)
  await tick(200)
  const row = () => all('[data-ssot-tbl="opMaster"] tr.ssot-r').find((x) => text(x.querySelector('.ssot-t1')).startsWith('develop interface'))
  const pickStatus = async (label: string) => {
    await click(row()?.querySelector('.ssot-st'), 60)
    ;(all('#ssotPop .ssot-po').find((b) => text(b.querySelector('.ssot-st')) === label) as HTMLElement | undefined)?.click()
    await tick(60)
    const reason = one('#ssotPopReason')
    if (reason && one('#ssotPopWrap.on')) { reason.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await tick(60) }
  }
  const sentFor = (id: string, from: number) => server.posts.slice(from).flat().flatMap((c) => c.changes).filter((ch) => ch.id === id)

  // N1：不同欄位（Lily 改標題、我改狀態）＋別的列也被改了 → 不是衝突，兩邊都留下
  const origTitle = target!.t
  setSrv(target!.id, { t: origTitle + '（Lily 改了標題）' })
  if (other) setSrv(other.id, { t: other.t + '（Lily 也改了這一筆）' })
  // editors 是逐列的（第 33 輪 E1：伺服器只對檢視者看得到的列給）
  server.editors = { issues: { [target!.id]: { actor: 'lily', at: new Date().toISOString() } } }
  server.mode = 'conflict'
  let p0 = server.posts.length
  await pickStatus('審核中')
  await tick(2600)
  check('N1 只改到不同欄位：不算衝突（別的列被改也不算）', !/衝突/.test(text(one('#gsSave'))) && !one('.gs-cfl'), text(one('#gsSave')))
  check('N1 對方的欄位併進來、我的欄位留著：標題是 Lily 的、狀態是我改的', iss()?.t === origTitle + '（Lily 改了標題）' && iss()?.st === 'Review', [iss()?.t, iss()?.st])
  const s1 = sentFor(target!.id, p0).at(-1)
  check('N1 送出去的那一列兩邊的改動都在（不蓋掉 Lily 的標題）', s1?.after?.t === origTitle + '（Lily 改了標題）' && s1?.after?.st === 'Review', s1?.after && [s1.after.t, s1.after.st])

  // N2：同一個欄位（狀態）兩邊都改了 → 衝突只列這一筆、寫出 Lily、命令先扣住
  setSrv(target!.id, { st: 'Done' })
  server.mode = 'conflict'
  p0 = server.posts.length
  await pickStatus('待辦')
  await tick(2600)
  check('N2 同一欄位兩邊都改：膠囊「1 筆衝突」、那一列琥珀色線', /^1 筆衝突/.test(text(one('#gsSave'))) && !!row()?.classList.contains('gs-cfl'), [text(one('#gsSave')), row()?.className])
  check('N2 衝突的命令先扣住不送（伺服器上還是 Lily 的值）', !sentFor(target!.id, p0).some((ch) => ch.after?.st === 'Todo') && srv().st === 'Done', sentFor(target!.id, p0).map((c) => c.after?.st))
  await click(one('#gsSave'), 40)
  check('N2 明細寫出欄位與對方：「Lily也改了「狀態」」、按鈕「用 Lily 的」「保留我的」', /Lily也改了「狀態」/.test(text(one('.gs-pop-save'))) && /用 Lily 的/.test(text(one('.gs-pop-save [data-gs-cf-theirs]'))) && !!one('.gs-pop-save [data-gs-cf-mine]'), text(one('.gs-pop-save')).slice(0, 160))
  await click(one('.gs-pop-save [data-gs-cf-theirs]'), 1800)
  check('N2 選「用 Lily 的」：狀態換成 Lily 的、不再送我的', iss()?.st === 'Done' && !sentFor(target!.id, p0).some((ch) => ch.after?.st === 'Todo') && !/衝突/.test(text(one('#gsSave'))), [iss()?.st, text(one('#gsSave'))])

  // N3：同一個人在另一個分頁改的 → 「你在另一個分頁」；保留我的 → 送我的
  setSrv(target!.id, { st: 'Doing' })
  server.editors = { issues: { [target!.id]: { actor: 'yz', at: new Date().toISOString() } } }
  server.mode = 'conflict'
  p0 = server.posts.length
  await pickStatus('審核中')
  await tick(2600)
  await click(one('#gsSave'), 40)
  check('N3 自己在另一個分頁改的：寫「你在另一個分頁」、按鈕「用另一個分頁的」', /你在另一個分頁也改了「狀態」/.test(text(one('.gs-pop-save'))) && /用另一個分頁的/.test(text(one('.gs-pop-save [data-gs-cf-theirs]'))), text(one('.gs-pop-save')).slice(0, 160))
  await click(one('.gs-pop-save [data-gs-cf-mine]'), 1800)
  check('N3 選「保留我的」：送出我的狀態', sentFor(target!.id, p0).some((ch) => ch.after?.st === 'Review') && iss()?.st === 'Review' && srv().st === 'Review', [iss()?.st, srv().st])

  // N4（第 33 輪 E1）：editors 只有別的列（不是衝突這一列）→ 不拿別列的編輯者頂替，寫「對方」
  setSrv(target!.id, { st: 'Done' })
  server.editors = other ? { issues: { [other.id]: { actor: 'lily', at: new Date().toISOString() } } } : {}
  server.mode = 'conflict'
  p0 = server.posts.length
  await pickStatus('進行中')
  await tick(2600)
  await click(one('#gsSave'), 40)
  check('N4 這一列沒有編輯者紀錄：寫「對方也改了」，不借用別列（或整個集合）的編輯者', /對方也改了「狀態」/.test(text(one('.gs-pop-save'))) && !/Lily也改了/.test(text(one('.gs-pop-save'))) && !/Lily/.test(text(one('.gs-pop-save [data-gs-cf-theirs]'))), text(one('.gs-pop-save')).slice(0, 160))
  await click(one('.gs-pop-save [data-gs-cf-mine]'), 1800)
  check('N4 選「保留我的」：送出我的狀態', sentFor(target!.id, p0).some((ch) => ch.after?.st === 'Doing') && srv().st === 'Doing', [iss()?.st, srv().st])

  // 被拒（等回應讀完才記）：明細一列、色線、下一次保存成功後仍在、「知道了」才收
  server.mode = 'reject'
  await pickStatus('待辦')
  await tick(2600)
  check('N 被拒：膠囊「沒存進去」、那一列紅色線', /\d+ 筆沒存進去/.test(text(one('#gsSave'))) && !!row()?.classList.contains('gs-rej'), [text(one('#gsSave')), row()?.className])
  await pickStatus('進行中')
  await tick(2600)
  check('N 下一次保存成功：被拒那一筆仍留著（要按「知道了」才收）', /沒存進去/.test(text(one('#gsSave'))), text(one('#gsSave')))
  await click(one('#gsSave'), 40)
  check('N 明細：「被拒 · 那一筆」＋原因＋「去處理」「知道了」', /被拒 · /.test(text(one('.gs-pop-save'))) && /這一筆只有負責人能改/.test(text(one('.gs-pop-save'))) && !!one('.gs-pop-save [data-gs-rej-go]') && !!one('.gs-pop-save [data-gs-rej-ok]'), text(one('.gs-pop-save')).slice(0, 120))
  await click(one('.gs-pop-save [data-gs-rej-ok]'), 60)
  check('N 按「知道了」：被拒清掉、色線拿掉', !/沒存進去/.test(text(one('#gsSave'))) && !row()?.classList.contains('gs-rej'), [text(one('#gsSave')), row()?.className])

  // G-14：從通知鈴的逾期項回覆時，右側檢查器顯示這則請求的來源
  // assert-change: Owner #62 2026-12-07 頂端逾期橫幅照 after 拿掉——入口從警示列改成通知鈴的逾期項，檢查器內容的斷言不變
  r.workbench.navigate('project', 0)
  await tick(80)
  await click(one('#noticeBtn'), 60)
  const lateBtn = all('[data-g62-late] [data-g62-reply]')[0]
  if (lateBtn) {
    await click(lateBtn, 80)
    check('N G-14 回覆時右側檢查器：來自、位置、狀態、期限', !!one('#drawer.on.gs-docked') && /來自.*位置.*狀態.*期限/.test(text(one('#drawer .gs-rq'))) && !!one('.gs-pop-reply'), text(one('#drawer .gs-rq')))
  } else {
    // assert-change: Owner #62 2026-12-07 頂端逾期橫幅照 after 拿掉——「有逾期請求可以回覆」的入口從警示列改成通知鈴
    check('N G-14 通知鈴有逾期請求可以回覆', false, text(one('.gs-pop')).slice(0, 80))
  }
  check('N 全程沒有 runtime 錯誤', r.errors.length === 0, r.errors.slice(0, 3))
  r.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* O：觸控不開 hover 小卡；訊號只有一張卡（訊號線的資料）                  */
/* ------------------------------------------------------------------ */
{
  const r = await mount((s) => { const win = (globalThis as unknown as { window: Record<string, unknown> }).window; win.matchMedia = (q: string) => ({ matches: /hover:\s*none/.test(q), media: q, addEventListener() {}, removeEventListener() {} }) })
  const { one, all } = kit(r)
  const win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
  r.workbench.navigate('operating', 0)
  await tick(60)
  const fin = all('#rail .rail-i').find((b) => text(b.querySelector('em')) === '金流')
  fin?.dispatchEvent(new win.MouseEvent('mouseenter'))
  await tick(500)
  check('O 觸控裝置（hover: none）：iPhone 點一下補的 mouseenter 不開小卡', !one('.gs-pop-card'))
  r.workbench.destroy()
  const m = await mount()
  const mk = kit(m)
  const w2 = m.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
  m.workbench.navigate('operating', 0)
  await tick(60)
  const fin2 = mk.all('#rail .rail-i').find((b) => text(b.querySelector('em')) === '金流')
  const pd = new w2.MouseEvent('pointerdown', { bubbles: true })
  Object.defineProperty(pd, 'pointerType', { value: 'touch' })
  fin2?.dispatchEvent(pd)
  fin2?.dispatchEvent(new w2.MouseEvent('mouseenter'))
  await tick(500)
  check('O 剛有觸控按壓（pointerType touch）：不開小卡', !mk.one('.gs-pop-card'))
  // 桌面點了模組、滑鼠停在原地：剛到的頁要看左樹，小卡不開（第 33 輪）；沒點、只是停著照常開
  await tick(1600)
  const pj = mk.all('#rail .rail-i').find((b) => text(b.querySelector('em')) === '專案')
  pj?.dispatchEvent(new w2.MouseEvent('mouseenter'))
  pj?.click()
  await tick(700)
  check('O 點了模組後滑鼠停著：0.7 秒內不開小卡（不蓋住左樹）', !mk.one('.gs-pop-card'))
  await tick(1500)
  const sg = mk.all('#rail .rail-i').find((b) => text(b.querySelector('em')) === '訊號')
  sg?.dispatchEvent(new w2.MouseEvent('mouseenter'))
  await tick(600)
  check('O 過一會兒只是停在別的模組上：小卡照常開', !!mk.one('.gs-pop-card'))
  m.workbench.destroy()
}

/* ------------------------------------------------------------------ */
/* P：載入後 1.5 秒不會無故整頁重畫（打字中的提及清單、游標不會被重建）   */
/* ------------------------------------------------------------------ */
{
  const r = await mount()
  r.workbench.navigate('operating', 0)
  await tick(60)
  const first = r.root.querySelector('#inner')?.firstElementChild
  await tick(1800)
  check('P 載入後沒有人改任何東西：回覆追蹤的第一次比對不重畫整頁（#inner 還是同一份）', !!first && first.isConnected && r.root.querySelector('#inner')?.firstElementChild === first)
  r.workbench.destroy()
}

console.log(`\n${pass}/${pass + fail} passed`)
if (fail) process.exit(1)
