/**
 * 第 26c 輪：權限死按鈕與畫面補缺（伺服器與畫面一致）。
 *
 *   A. 專案對話的訊息登記成 message 型別：右鍵開的清單＝hover 工具列的權限（回覆、轉任務、開議題、加備註、複製、刪除）。
 *   B. 只是與會、在專案只能檢視的成員：會議四件套不畫上傳位（伺服器 drive/uploads 同一條 pmCanLinkTo）。
 *   C. 沒參與／只能檢視的人打開剛建的專案：不畫「開始設定這個專案」（用範本初始化、啟用專案硬碟）。
 *   D. 收件匣的專案選單只列能寫入的專案（只能檢視的不列）。
 *   E. 時長全站同一個格式：48 小時以上寫天（不再出現「8800h」）。
 *   F. 確認浮層的說明字含 HTML（凍結確認、「客戶看得到這裡」）：照純文字畫，不把標籤或 &amp; 印出來。
 *   G. 沒參與的成員：專案檢查器「類型」不出現 NaN／undefined（寫「限參與者」）、底部與頁首的「編輯」不畫、
 *      專案快覽沒有「編輯階段」；手機對話頁的頻道檢查器預設收起。
 *   H. 第 26f 輪：專案硬碟路由（drive 的 POST／PATCH 全部動作、drive/uploads 的 PATCH）先過專案守門才呼叫服務層。
 *   I. 第 26f 輪：只能檢視的成員看不到專案硬碟的整理入口（新增資料夾、上傳、搬到這裡、啟用、對話附件）。
 *   J. 第 26 輪補缺 26h：只能檢視的成員看不到「按了會被伺服器拒」的整理入口——總覽的「待整理檔案」與收件匣「歸檔」、
 *      我的待處理的「歸檔」、計劃的「＋階段」（樹狀表與期檢查器）、會議的「建立資料夾」（連結既有資料夾照留）、
 *      對話的「加入附件」。可以整理的成員（編輯）同一個專案都有（對照組）。
 *   K. 26h 第 2 次修正（畫面驗證）：金流「我的專案」列出檢視的專案並寫「限參與者」（全是檢視時說清楚）、總覽「可分配毛利」
 *      寫出「限參與者」鎖、成員矩陣「檢視」看不到財務與預算、沒有主頻道時檢視成員標完成不建頻道（伺服器會拒）、
 *      期／階段檢查器的權限說明照檢視寫、營運快速新增不帶只能檢視的專案、負責人按「編輯」會收掉蓋在上面的抽屜。
 *
 * 用 runtime 的複本（開頭注入 eval 掛鉤，src 不動）在 jsdom 掛載；--runtime <檔> 可換成別的 runtime（換回舊版應該失敗）。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { mountAll } from './operating-runtime-harness'

const args = process.argv.slice(2)
const at = args.indexOf('--runtime')
const runtimeSrc = at >= 0 ? path.resolve(args[at + 1]) : path.resolve('src/components/yuanzhan/v5/runtime.js')

let pass = 0
let fail = 0
function check(label: string, ok: unknown, detail?: unknown) {
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === undefined ? '' : '   → ' + JSON.stringify(detail).slice(0, 300)}`)
}
const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms))
const text = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()

function instrumented(): string {
  const src = fs.readFileSync(runtimeSrc, 'utf8')
  const anchor = 'export function mountV5(root, initialState, hooks={}){'
  if (!src.includes(anchor)) throw new Error('runtime.js 找不到 mountV5 的開頭')
  const out = src.replace(anchor, `${anchor}\nroot.__probeEval = (__expr) => eval(__expr);`).replace(/from '@\//g, `from '${path.resolve('src')}/`)
  const dir = path.join(os.tmpdir(), 'personal-os-checks')
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `runtime-deadends-${process.pid}.js`)
  fs.writeFileSync(file, out)
  return file
}
const RUNTIME = instrumented()

type Row = Record<string, unknown>
type Mounted = { root: HTMLElement & { __probeEval?: (e: string) => unknown }; errors: string[]; workbench: { navigate(w: string, t?: number): void; destroy(): void } }
const g = globalThis as unknown as Record<string, unknown>
const PJ = 'PRJ-2026-004'

/** viewOnly：專案改成負責人帶、Lily 被設成「檢視」（仍是會議 OC-PM-2 的與會者、對話裡有她自己的訊息）。 */
async function mount(me: 'yz' | 'lily', opts: { viewOnly?: boolean; prep?: (d: Row) => void } = {}) {
  const r = (await mountAll(
    'showcase',
    RUNTIME,
    (state) => {
      const w = g.window as Record<string, unknown>
      for (const name of ['KeyboardEvent', 'MouseEvent', 'Event', 'CustomEvent']) if (w[name] && !g[name]) g[name] = w[name]
      const data = state.data as Row
      data.me = me
      if (opts.viewOnly) {
        const p = (data.projects as Row[]).find((x) => x.id === PJ)!
        p.owner = 'yz'
        p.members = { lily: 'view' }
      }
      opts.prep?.(data)
      return state
    },
    { walk: false },
  )) as unknown as Mounted
  const win = r.root.ownerDocument.defaultView as unknown as Window & typeof globalThis
  ;(win.Element.prototype as unknown as Row).scrollIntoView = function () {}
  const ev = (expr: string) => r.root.__probeEval!(expr)
  const one = (sel: string) => r.root.querySelector(sel) as HTMLElement | null
  const all = (sel: string) => Array.from(r.root.querySelectorAll(sel)) as HTMLElement[]
  const click = async (el: Element | null | undefined, ms = 50) => {
    ;(el as HTMLElement | null)?.click()
    await tick(ms)
  }
  const toProject = async (tab: string) => {
    r.workbench.navigate('project', 0)
    await tick(40)
    await click(one('.pm-tree [data-pm-tree="index"]'), 60)
    await click(one(`.pm-tree [data-pm-tree-proj="${PJ}"]`), 60)
    if (tab) await click(one(`.pm-tree [data-pm-tree-tab="${tab}"]`), 60)
  }
  /** 在元素上按右鍵，回傳我們的選單項目（沒有就是空陣列＝瀏覽器原生選單）。 */
  const menuOf = async (el: HTMLElement | null) => {
    if (!el) return null
    const rect = { clientX: 40, clientY: 40 }
    el.dispatchEvent(new win.MouseEvent('mousedown', { bubbles: true, button: 2, ...rect }))
    el.dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, ...rect }))
    await tick(60)
    const items = all('.ui-menu .ui-mi, [role="menu"] .ui-mi').map((b) => text(b.querySelector('.ui-ml')) || text(b))
    ;(one('.ui-menu') as HTMLElement | null)?.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    ev(`typeof gsClosePop === 'function' && gsClosePop()`)
    await tick(30)
    return items
  }
  return { r, ev, one, all, click, toProject, menuOf, win }
}

/* ================================================================== */
/* A. 專案對話的訊息：右鍵清單＝hover 工具列                               */
/* ================================================================== */
for (const who of [
  { me: 'yz' as const, viewOnly: false, label: '負責人' },
  { me: 'lily' as const, viewOnly: true, label: '只能檢視的成員' },
]) {
  const v = await mount(who.me, { viewOnly: who.viewOnly })
  try {
    await v.toProject('chat')
    await v.click(v.one('[data-pmt-ch="CH-A-1"]'), 60)
    const msgOf = (id: string) => v.one(`.pmt-msg[data-pmt-msg="${id}"]`)
    const other = who.me === 'yz' ? 'MSG-A-1' : 'MSG-A-2'
    const own = who.me === 'yz' ? 'MSG-A-2' : 'MSG-A-1'
    check(`A ${who.label}：訊息是動作宿主（data-obj-ty="message"）`, msgOf(other)?.getAttribute('data-obj-ty') === 'message' && msgOf(other)?.getAttribute('data-obj-id') === other, msgOf(other)?.outerHTML.slice(0, 160))
    const a = await v.menuOf(msgOf(other))
    const b = await v.menuOf(msgOf(own))
    const tools = (id: string) => ({
      promote: !!msgOf(id)?.querySelector('[data-pmt-promote-msg]'),
      thread: !!msgOf(id)?.querySelector('[data-pmt-thread-msg]'),
      del: !!msgOf(id)?.querySelector('.pmt-tools [aria-label="刪除訊息"]'),
    })
    const ta = tools(other)
    const tb = tools(own)
    check(`A ${who.label}：別人的訊息右鍵有「回覆、加備註、複製文字」`, !!a && ['回覆', '加備註', '複製文字'].every((x) => a.includes(x)), a)
    check(`A ${who.label}：轉任務、開議題與 hover 工具列一致（能整理才有）`, !!a && a.includes('轉任務') === ta.promote && a.includes('開議題') === ta.thread && ta.promote === !who.viewOnly, { a, ta })
    check(`A ${who.label}：刪除只在自己的訊息（與工具列的垃圾桶一致）`, !!a && !!b && !a.includes('刪除') && b.includes('刪除') && tb.del && !ta.del, { a, b })
    // 回覆：把引用放進輸入框、焦點在輸入框（不送出）
    const host = msgOf(other)!
    host.dispatchEvent(new v.win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 40, clientY: 40 }))
    await tick(60)
    await v.click(v.all('.ui-menu .ui-mi').find((x) => /回覆/.test(text(x))), 60)
    const input = v.one('#pmChatInput') as HTMLTextAreaElement | null
    check(`A ${who.label}：回覆＝引用放進輸入框（還沒送出）`, !!input && /「/.test(input.value) && (v.ev(`DB.chatMessages.length`) as number) === 5, input?.value)
    if (who.viewOnly) {
      const sent = v.ev(`(() => { const p = P('${PJ}'); return [pmCanLinkTo(p), pmIsMember(p)] })()`) as boolean[]
      check('A 只能檢視的成員：pmCanLinkTo＝否、pmIsMember＝是（轉任務／開議題不出現、加備註出現的依據）', sent[0] === false && sent[1] === true, sent)
    }
  } finally {
    v.r.workbench.destroy()
  }
}

/* ================================================================== */
/* B. 會議四件套上傳位                                                    */
/* ================================================================== */
async function kitOf(me: 'yz' | 'lily', viewOnly: boolean) {
  const v = await mount(me, { viewOnly })
  await v.toProject('meeting')
  await v.click(v.all('.pm-subnav button').find((b) => text(b) === '表格'), 50)
  await v.click(v.all('[data-ssot-tbl="pmtMt"] tr.ssot-r').find((tr) => text(tr).includes('驗收前確認'))?.querySelector('td'), 60)
  await v.click(v.all('[data-pmt-mt-insp] .pmr-seg button').find((b) => /^四件套/.test(text(b))), 40)
  return v
}
{
  const v = await kitOf('lily', true)
  try {
    const slots = v.all('[data-pmt-kit] [data-ev-slot]')
    const canMeeting = v.ev(`pmtCanMeeting(OCC('OC-PM-2'))`)
    check('B 只能檢視的與會者：會議欄位仍改得動（與會者）', canMeeting === true, canMeeting)
    check('B 只能檢視的與會者：四件套四格照樣列出（已有的檔讀回）', slots.length === 4, slots.length)
    check('B 只能檢視的與會者：沒有拖放格、沒有「再上傳」（伺服器 drive/uploads 會拒）', v.all('[data-pmt-kit] .pmt-kit-drop').length === 0 && !v.one('[data-pmt-kit] [data-ev-up]'), v.all('[data-pmt-kit] .pmt-kit-drop').length)
  } finally {
    v.r.workbench.destroy()
  }
}
{
  const v = await kitOf('yz', true)
  try {
    check('B 負責人：同一場會議有上傳位', v.all('[data-pmt-kit] .pmt-kit-drop').length > 0 || !!v.one('[data-pmt-kit] [data-ev-up]'))
  } finally {
    v.r.workbench.destroy()
  }
}

/* ================================================================== */
/* C. 剛建的專案的設定引導卡                                              */
/* ================================================================== */
const FRESH = (owner: string, members?: Row) => (d: Row) => {
  ;(d.projects as Row[]).push({ id: 'PRJ-R26C-F', t: 'R26C 新專案', client: '探針客戶', owner, status: '進行中', type: '顧問', repo: '—', start: '2026-09-01', delivery: [], ...(members ? { members } : {}) })
}
for (const c of [
  { me: 'lily' as const, prep: FRESH('yz'), label: '沒參與的成員', want: false },
  { me: 'lily' as const, prep: FRESH('yz', { lily: 'view' }), label: '只能檢視的成員', want: false },
  { me: 'lily' as const, prep: FRESH('lily'), label: '帶領人（成員）', want: true },
  { me: 'yz' as const, prep: FRESH('yz'), label: '負責人', want: true },
]) {
  const v = await mount(c.me, { prep: c.prep })
  try {
    v.r.workbench.navigate('project', 0)
    await tick(40)
    v.ev(`pmOpen('PRJ-R26C-F')`)
    await tick(80)
    const has = !!v.one('.pm-setup') || /開始設定這個專案/.test(text(v.r.root))
    check(`C ${c.label}：剛建的專案${c.want ? '有' : '沒有'}「開始設定這個專案」（用範本初始化、啟用專案硬碟）`, has === c.want, { has, fresh: v.ev(`pmIsFresh(P('PRJ-R26C-F'))`) })
  } finally {
    v.r.workbench.destroy()
  }
}

/* ================================================================== */
/* D. 收件匣的專案選單                                                    */
/* ================================================================== */
{
  const v = await mount('lily', { viewOnly: true })
  try {
    const opts = v.ev(`cfProjOptions()`) as string[]
    check('D 只能檢視的成員：收件匣專案選單不列只能檢視的專案（伺服器 applyIntakeItem 同一條）', Array.isArray(opts) && !opts.includes(PJ) && opts.includes('公司層級'), opts)
  } finally {
    v.r.workbench.destroy()
  }
  const w = await mount('lily')
  try {
    const opts = w.ev(`cfProjOptions()`) as string[]
    check('D 帶領人：自己帶的專案在選單裡', opts.includes(PJ), opts)
  } finally {
    w.r.workbench.destroy()
  }
}

/* ================================================================== */
/* E. 時長格式、F. 確認浮層的說明字                                       */
/* ================================================================== */
{
  const v = await mount('yz')
  try {
    const d = v.ev(`[rqDur(0.5), rqDur(3), rqDur(47.9), rqDur(48), rqDur(8800), rqDur(8824)]`) as string[]
    check('E 時長：不到 1 小時寫分鐘、48 小時內寫小時、再長寫天（不再出現 8800h）', JSON.stringify(d) === JSON.stringify(['30m', '3h', '47h', '2 天', '366 天', '367 天']), d)
    const late = v.ev(`(() => { const r = { id: 'R26C', from: 'lily', to: 'yz', sentAt: Date.now() - 400 * 86400000, kind: 'ask' }; return [rqOver(r), srDue(r).text] })()`) as string[]
    check('E 逾期一年多：「逾期」與期限欄都寫天（同一個格式函式）', /^\d+ 天$/.test(late[0]) && late[1] === '超過 ' + late[0], late)
    const src = fs.readFileSync(runtimeSrc, 'utf8')
    check('E 沒有別處自己把小時換成天（期限欄改用 rqOver）', !/'超過 ' \+ Math\.floor/.test(src) && (src.match(/Math\.floor\(h \/ 24\) \+ ' 天'/g) || []).length === 1)

    // F. 凍結確認（原型的說明字含 <b>、<br>、<span>）與「客戶看得到這裡」（資料夾名先 esc 過）
    v.ev(`typeToConfirm('標記 v1.0 並凍結？', '凍結之後這個版本的內容<b style="color:var(--text)">不能再改</b>，版本快照會保留於本頁記憶體。<br><span style="color:var(--text-3)">這個動作不可復原。</span>', 'v1.0', () => {})`)
    await tick(40)
    const box = v.one('.gs-pop.if-confirm .if-cb')
    check('F 凍結確認：說明照純文字畫，沒有照字面印出的 HTML 標籤', !!box && /不能再改/.test(text(box)) && /這個動作不可復原/.test(text(box)) && !/[<>]|&lt;|&gt;|style=/.test(text(box)), text(box))
    check('F 凍結確認：仍要打字確認（#ttc）', !!v.one('.gs-pop.if-confirm #ttc'))
    v.ev(`gsClosePop()`)
    v.ev(`pmcConfirm('客戶看得到這裡', '「' + esc('合約 & 報價 <v2>') + '」對客戶共用，歸檔之後客戶看得到這個檔案。確定要繼續？', '歸檔')`)
    await tick(40)
    const box2 = v.one('.gs-pop.if-confirm .if-cb')
    check('F 客戶看得到這裡：資料夾名照原樣（不是 &amp;、&lt;）', !!box2 && text(box2).includes('「合約 & 報價 <v2>」') && !/&amp;|&lt;/.test(text(box2)), text(box2))
    check('F 客戶看得到這裡：資料夾名當文字畫，不會變成 HTML 元素', !!box2 && !box2.querySelector('v2'))
    v.ev(`gsClosePop()`)
  } finally {
    v.r.workbench.destroy()
  }
}

/* ================================================================== */
/* G. 沒參與的成員：檢查器與頁首的權限死按鈕、手機頻道檢查器              */
/* ================================================================== */
for (const c of [
  { me: 'lily' as const, prep: FRESH('yz'), label: '沒參與的成員', lead: false, masked: true },
  // 26h（Owner #84）：只能檢視的成員看不到專案金額，「類型」副行與沒參與一樣寫「限參與者」
  { me: 'lily' as const, prep: FRESH('yz', { lily: 'view' }), label: '只能檢視的成員', lead: false, masked: true },
  { me: 'yz' as const, prep: FRESH('yz'), label: '負責人', lead: true, masked: false },
]) {
  const v = await mount(c.me, { prep: c.prep })
  try {
    v.r.workbench.navigate('project', 0)
    await tick(40)
    v.ev(`peek('project', 'PRJ-R26C-F')`)
    await tick(80)
    const body = text(v.one('#drBody'))
    check(`G ${c.label}：專案檢查器「類型」沒有 NaN／undefined`, !!body && !/NaN|undefined/.test(body), body.slice(0, 160))
    if (c.masked) check(`G ${c.label}：「類型」副行寫「限參與者」`, /獎金比例限參與者/.test(body), body.slice(0, 160))
    const footEdit = v.all('#drFoot button').some((b) => /編輯/.test(text(b)))
    check(`G ${c.label}：專案檢查器底部的「編輯」${c.lead ? '有' : '不畫'}（伺服器 applyProject 同一條）`, footEdit === c.lead, v.all('#drFoot button').map(text))
    v.ev(`closeDrawer && closeDrawer(true)`)
    await tick(40)
    v.ev(`openDrawer('g21proj', 'PRJ-R26C-F', true)`)
    await tick(80)
    check(`G ${c.label}：專案快覽${c.lead ? '有' : '沒有'}「編輯階段」`, !!v.one('[data-g21-stage]') === c.lead, text(v.one('#drBody')).slice(0, 120))
    v.ev(`closeDrawer && closeDrawer(true)`)
    await tick(40)
    v.ev(`pmOpen('PRJ-R26C-F')`)
    await tick(80)
    const headEdit = v.all('.pm-ph-act button, .pm-ph-act a').some((b) => /編輯/.test(text(b)))
    const anyHead = !!v.one('.pm-ph-act')
    check(`G ${c.label}：頁首「編輯」${c.lead ? '有' : '不畫'}`, !anyHead || headEdit === c.lead, v.all('.pm-ph-act button').map(text))
    const src = fs.readFileSync(runtimeSrc, 'utf8')
    check(`G ${c.label}：頁首「編輯」與快覽「編輯階段」的條件寫在畫面裡（不是按了才擋）`, /pmCanEditProject\(p\) \? `<button type="button" class="btn sm"/.test(src) && /\*\/\s*lead \? `<div class="g21-acts">/.test(src))
  } finally {
    v.r.workbench.destroy()
  }
}
{
  // 手機（≤760）：對話頁的頻道檢查器預設收成一條「頻道資訊」，點了才展開，再點收起
  const v = await mount('lily')
  try {
    v.ev(`(() => { const w = doc.defaultView; const mm = w.matchMedia; w.matchMedia = q => /max-width:\\s*760px/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : (mm ? mm.call(w, q) : { matches: false, media: q, addEventListener() {}, removeEventListener() {} }) })()`)
    await v.toProject('chat')
    await v.click(v.one('[data-pmt-ch="CH-A-1"]'), 60)
    const aside = () => v.one('aside[data-pmt-ch-side]')
    check('G 手機：頻道檢查器預設收起（只有一條「頻道資訊」，名稱與說明欄不在）', !!aside() && aside()!.classList.contains('pmt-sheet-min') && !!v.one('[data-pmt-sheet]') && !aside()!.querySelector('input'), aside()?.outerHTML.slice(0, 200))
    await v.click(v.one('[data-pmt-sheet]'), 60)
    check('G 手機：點「頻道資訊」展開，看得到頻道欄位', !!aside() && !aside()!.classList.contains('pmt-sheet-min') && !!aside()!.querySelector('input[aria-label="頻道名稱"]'))
    await v.click(v.one('[data-pmt-sheet]'), 60)
    check('G 手機：再點收起', !!aside() && aside()!.classList.contains('pmt-sheet-min'))
  } finally {
    v.r.workbench.destroy()
  }
  const w = await mount('lily')
  try {
    await w.toProject('chat')
    await w.click(w.one('[data-pmt-ch="CH-A-1"]'), 60)
    check('G 桌機：頻道檢查器照舊展開，沒有收合條', !w.one('[data-pmt-sheet]') && !!w.one('aside[data-pmt-ch-side] input[aria-label="頻道名稱"]'))
  } finally {
    w.r.workbench.destroy()
  }
}

/* ================================================================== */
/* H. 專案硬碟路由（第 26f 輪）：每個寫入都先過專案守門，再呼叫服務層      */
/* ================================================================== */
{
  const drive = fs.readFileSync('src/app/api/company/operating/drive/route.ts', 'utf8')
  const uploads = fs.readFileSync('src/app/api/company/operating/drive/uploads/route.ts', 'utf8')
  const handler = (src: string, name: string) => {
    const at = src.indexOf(`export async function ${name}(`)
    const end = src.indexOf('\nexport ', at + 10)
    return at < 0 ? '' : src.slice(at, end < 0 ? undefined : end)
  }
  /** 這段程式裡 gate 第一次出現的位置，要在每一個服務呼叫之前。 */
  const before = (body: string, gate: RegExp, calls: string[]) => {
    const g = body.search(gate)
    return g >= 0 && calls.every((c) => body.indexOf(c + '(') > g)
  }
  const post = handler(drive, 'POST')
  const patch = handler(drive, 'PATCH')
  check('H drive POST（建資料夾、bootstrap）先過 projectWriteDenial 才呼叫服務', before(post, /projectWriteDenial\(member, projectId/, ['createProjectFolder', 'ensureProjectRootAndInbox', 'resolveProjectWorkspaceId']))
  check('H drive PATCH action:file 先過 folderWriteDenial（目標資料夾的專案）才歸檔', before(patch, /folderWriteDenial\(member, folderId, "整理檔案"\)/, ['fileAssetIntoFolder']))
  check('H drive PATCH 改名／搬移／可見性／刪除 先過 folderWriteDenial', before(patch, /folderWriteDenial\(member, folderId, "整理資料夾"\)/, ['renameProjectFolder', 'moveProjectFolder', 'setProjectFolderVisibility', 'softDeleteProjectFolder']))
  const upPatch = handler(uploads, 'PATCH')
  check('H drive/uploads PATCH（finalize、outcome:failed）先過 uploadSettleDenial', before(upPatch, /uploadSettleDenial\(member, projectId, assetId\)/, ['failProjectDriveAsset', 'finalizeProjectDriveAsset']))
  check('H drive/uploads POST 把發起上傳的席位寫進 authorKey（PATCH 才分得出發起人）', /authorKey: member\.seat/.test(handler(uploads, 'POST')))
  const actor = fs.readFileSync('src/lib/services/drive-route-actor.ts', 'utf8')
  check('H 被拒的說法沿用「沒參與／只能檢視」、不帶專案名稱', /你在這個專案只能檢視，不能" \+ verb/.test(actor) && /你沒有參與這個專案，不能" \+ verb/.test(actor) && !/project\.name|\.name \+/.test(actor.slice(actor.indexOf('function denialFor'))))
}

/* ================================================================== */
/* I. 只能檢視的成員：專案硬碟的整理入口不畫（第 26f 輪）                 */
/* ================================================================== */
for (const who of [
  { me: 'yz' as const, viewOnly: true, label: '負責人', can: true },
  { me: 'lily' as const, viewOnly: false, label: '帶領人（成員）', can: true },
  { me: 'lily' as const, viewOnly: true, label: '只能檢視的成員', can: false },
]) {
  const v = await mount(who.me, { viewOnly: who.viewOnly, prep: FRESH(who.me === 'yz' ? 'yz' : who.viewOnly ? 'yz' : 'lily', who.viewOnly && who.me === 'lily' ? { lily: 'view' } : undefined) })
  try {
    await v.toProject('files')
    const seen = v.ev(`(() => {
      const p = P('${PJ}');
      const inbox = pmInbox(p.id);
      const sys = pmFolders(p.id).find(f => f.kind !== 'ROOT' && f.kind !== 'INBOX');
      const a = pmAssets(p.id)[0];
      const out = { folders: pmFolders(p.id).length, assets: pmAssets(p.id).length };
      const acts = h => { const i = h.indexOf('class="pm-mt-acts">'); return i < 0 ? '' : h.slice(i, h.indexOf('</span></div>', i)).replace(/<[^>]+>/g, ' '); };
      if (inbox) out.inboxUp = /上傳/.test(acts(pmfInboxMain(p, inbox)));
      // 頁首按鈕列（pm-mt-acts，上面的 acts）裡的字樣；舊版沒有 data 標記也判得出來
      if (sys) { const h = acts(pmfSysFolderMain(p, sys)); out.sysNew = /新增資料夾/.test(h); out.sysUp = /上傳/.test(h); }
      if (a) { pmAssetDrawer(a.id); const box = getById('pmDrBody'); out.drawerOpen = !!box && !!(box.textContent || '').trim(); out.drawerMove = !!box && /整理到別的資料夾|搬到這裡/.test(box.textContent || ''); pmDrawerClose(); }
      const fresh = P('PRJ-R26C-F');
      pmfState(fresh).src = 'system';
      const empty = PMV.drive(fresh);
      // 按鈕的 onclick 在產生 runtime 時已編成閉包，這裡看按鈕字樣（pm-rest 的「到開始設定」也算）
      const words = empty.replace(/<[^>]+>/g, ' ');
      out.enable = /啟用並建立預設資料夾|只建立收件匣|到「開始設定」連結雲端資料夾/.test(words);
      return out;
    })()`) as Record<string, unknown>
    check(`I ${who.label}：示範資料有專案硬碟（收件匣、資料夾、檔案）`, (seen.folders as number) > 2 && (seen.assets as number) > 0, seen)
    check(`I ${who.label}：收件匣頁首「上傳」${who.can ? '有' : '不畫'}（伺服器 drive/uploads 同一條）`, seen.inboxUp === who.can, seen)
    check(`I ${who.label}：系統資料夾頁首「新增資料夾」「上傳」${who.can ? '有' : '不畫'}（伺服器 drive POST 同一條）`, seen.sysNew === who.can && seen.sysUp === who.can, seen)
    check(`I ${who.label}：檔案抽屜「整理到別的資料夾／搬到這裡」${who.can ? '有' : '不畫'}（伺服器 drive PATCH action:file 同一條）`, seen.drawerOpen === true && seen.drawerMove === who.can, seen)
    const lead = who.me === 'yz' || !who.viewOnly
    check(`I ${who.label}：還沒啟用的專案硬碟的啟用鈕${lead ? '有' : '不畫（只留說明）'}（pmDriveEnable 對非帶領人會拒）`, seen.enable === lead, seen)
    await v.toProject('chat')
    await v.click(v.one('[data-pmt-ch="CH-A-1"]'), 60)
    const attach = !!v.one('[aria-label="加入附件（先進收件匣）"]')
    check(`I ${who.label}：對話的「加入附件」${who.can ? '有' : '不畫'}（附件會上傳進專案收件匣）`, attach === who.can, attach)
  } finally {
    v.r.workbench.destroy()
  }
}

try {
  fs.unlinkSync(RUNTIME)
} catch {}
/* ================================================================== */
/* J. 26h：只能檢視的成員的整理入口（伺服器會拒的不畫）                    */
/* ================================================================== */
for (const c of [
  { level: 'view', label: '只能檢視的成員', want: false },
  { level: 'edit', label: '編輯成員（對照）', want: true },
]) {
  const v = await mount('lily', { prep: (d) => { const p = (d.projects as Row[]).find((x) => x.id === PJ)!; p.owner = 'yz'; p.members = { lily: c.level } } })
  try {
    const helpers = v.ev(`(() => { const p = P('${PJ}'); return { link: pmCanLinkTo(p), member: pmIsMember(p), unfiled: pmUnfiled(p.id).length } })()`) as Row
    check(`J ${c.label}：前提（看得到專案、收件匣有待整理的檔；可以整理＝${c.want}）`, helpers.member === true && (helpers.unfiled as number) > 0 && helpers.link === c.want, helpers)
    await v.toProject('overview')
    const numFiles = !!v.one('[data-pmd-num="files"]')
    const fileAct = v.all('[data-pmd-act]').some((b) => text(b) === '歸檔')
    check(`J ${c.label}：總覽的「待整理檔案」數字與收件匣「歸檔」${c.want ? '有' : '不畫'}`, numFiles === c.want && fileAct === c.want, { numFiles, fileAct })
    const firstCycle = v.ev(`pmdLadder({ id: 'PRJ-R26H-NONE', owner: 'yz' }).includes('到計劃建立第一期')`)
    check(`J ${c.label}：還沒分期的專案不給「到計劃建立第一期」（只有專案負責人建得了期）`, firstCycle === false, firstCycle)
    const todo = v.ev(`pmrMyTodo().filter(x => x.k === 'f:${PJ}').length`) as number
    const others = v.ev(`pmmOthers(P('${PJ}')).filter(x => /收件匣/.test(x.text)).length`) as number
    check(`J ${c.label}：我的待處理與總表「其他待處理」的收件匣歸檔${c.want ? '有' : '不列'}`, (todo > 0) === c.want && (others > 0) === c.want, { todo, others })
    await v.toProject('plan')
    const addStage = !!v.one('[data-pmd-add-stage]')
    const cyc = v.ev(`(() => { const c = pmCycles('${PJ}')[0]; return c ? pmdCycleInsp(P('${PJ}'), c) : '' })()`) as string
    check(`J ${c.label}：計劃樹狀表與期檢查器的「＋階段」${c.want ? '有' : '不畫'}（伺服器 applyPhase 同一條）`, addStage === c.want && !!cyc && cyc.includes('data-pmd-cycle-add-stage') === c.want, { addStage, cyc: !!cyc })
    await v.toProject('meeting')
    const meetText = text(v.r.root)
    check(`J ${c.label}：會議「建立資料夾」${c.want ? '有' : '不畫'}，「連結既有資料夾」照留（與會者改得了會議）`, /連結既有資料夾/.test(meetText) && /建立資料夾/.test(meetText) === c.want, { link: /連結既有資料夾/.test(meetText), create: /建立資料夾/.test(meetText) })
    await v.toProject('chat')
    const attach = !!v.one('[aria-label="加入附件（先進收件匣）"]')
    check(`J ${c.label}：對話的「加入附件」${c.want ? '有' : '不畫'}（附件上傳到專案硬碟，drive/uploads 同一條）`, attach === c.want && !!v.one('#pmChatInput'), attach)
    if (!c.want) {
      const src = fs.readFileSync(runtimeSrc, 'utf8')
      check('J 條件寫在畫面裡（不是按了才擋）：歸檔、＋階段、建立資料夾、附件都先問 pmCanLinkTo', /unfiled\.length && pmCanLinkTo\(p\)/.test(src) && /pmCanLinkTo\(p\) \? pmdBtn\(svg\('plus', 11\) \+ ' 階段'/.test(src) && /pmCanLinkTo\(p\) \? pmtBtn\('建立資料夾'/.test(src) && /pmCanLinkTo\(p\) \? pmtBtn\(svg\('upload', 15\), \(\) => pmChatAttach/.test(src))
    }
  } finally {
    v.r.workbench.destroy()
  }
}

/* ================================================================== */
/* K. 26h 第 2 次修正                                                   */
/* ================================================================== */
{
  const viewPrep = (d: Row) => { const p = (d.projects as Row[]).find((x) => x.id === PJ)!; p.owner = 'yz'; p.members = { lily: 'view' } }
  const v = await mount('lily', { prep: viewPrep })
  try {
    // 1. 金流 › 我的專案：檢視的那筆列出、寫「限參與者」
    const mixed = v.ev(`(() => { const ids = flProjIds(); const html = flProjectView(); return { ids, html } })()`) as { ids: string[]; html: string }
    const voBlock = /data-fl-viewonly[\s\S]*data-fl-vo="PRJ-2026-004"[\s\S]*限參與者/.test(mixed.html)
    check('K1 金流我的專案：檢視的專案不在金額表，但列在「你是『檢視』的專案」並寫「限參與者」', !mixed.ids.includes(PJ) && voBlock, mixed.ids)
    const allView = v.ev(`(() => { const keep = DB.projects.map(p => [p.owner, p.members]); DB.projects.forEach(p => { if (p.owner === DB.me) p.owner = 'yz'; if (myProjects().includes(p.id)) p.members = { ...(p.members || {}), [DB.me]: 'view' } }); DB.issues.filter(i => i.owner === DB.me).forEach(i => { const p = P(i.p); if (p) p.members = { ...(p.members || {}), [DB.me]: 'view' } }); const out = { ids: flProjIds(), mine: myProjects().length, html: flProjectView() }; DB.projects.forEach((p, i) => { p.owner = keep[i][0]; p.members = keep[i][1] }); return out })()`) as { ids: string[]; mine: number; html: string }
    check('K1 金流我的專案：全部是檢視時寫「你參與的專案都是『檢視』」，不寫「你目前沒有參與的專案」', allView.ids.length === 0 && allView.mine > 0 && /你參與的專案都是「檢視」/.test(allView.html) && !/你目前沒有參與的專案/.test(allView.html), { ids: allView.ids, mine: allView.mine })
    // 2. 總覽可分配毛利：看得到的「限參與者」
    const nums = v.ev(`pmdNums(P('${PJ}'))`) as string
    check('K2 總覽「可分配毛利」寫出「限參與者」鎖（不是只有「—」與 hover）', /data-pmd-num="gross"[^]*?data-pmd-num-lock[^]*?限參與者/.test(nums), nums.slice(-300))
    // 3. 成員矩陣
    const can = v.ev(`[pmrCan('view','fin'), pmrCan('view','budget'), pmrCan('view','cycle'), pmrCan('edit','fin'), pmrCan('edit','budget'), PMR_SCOPES.map(x => x[1]).join('|')]`) as string[]
    check('K3 成員矩陣：檢視看不到財務與預算、看得到期的範圍與狀態；編輯照舊看得到；期的列不再寫「預算」', can[0] === 'none' && can[1] === 'none' && can[2] === 'see' && can[3] === 'see' && can[4] === 'see' && /期的範圍與狀態/.test(can[5]) && !/期的範圍、預算與狀態/.test(can[5]), can)
    // 4. 沒有主頻道時標完成：不建頻道、不寫狀態訊息（伺服器 applyChatChannel 對檢視一律拒）
    const rec = v.ev(`(() => { DB.chatMessages = DB.chatMessages.filter(m => !DB.chatChannels.some(c => c.id === m.channelId && c.projectId === '${PJ}')); DB.chatChannels = DB.chatChannels.filter(c => c.projectId !== '${PJ}'); const ch = DB.chatChannels.length, msg = DB.chatMessages.length; pmStatusRecord('${PJ}', { kind: '任務', ent: 'task', ref: 'X', name: 'X', from: '進行中', to: '完成', reason: '' }); return [DB.chatChannels.length - ch, DB.chatMessages.length - msg] })()`) as number[]
    check('K4 沒有主頻道的專案：檢視成員標完成不建頻道、不寫狀態訊息（只送完成本身）', rec[0] === 0 && rec[1] === 0, rec)
    // 5. 期／階段檢查器的權限說明
    const perm = v.ev(`typeof pmdPerm === 'function' ? pmdPerm('${PJ}') : PMD_PERM`) as string
    check('K5 期／階段檢查器的權限說明照「檢視」寫（不寫「階段、里程碑、任務：參與這個專案的人」）', /「檢視」/.test(perm) && !/參與這個專案的人/.test(perm), perm)
    // 6. 營運快速新增：只能檢視的專案不帶
    const qa = v.ev(`(() => { S.omQa = { kind: 'task', text: '寫報告', presetDate: '', presetProj: '${PJ}', edits: {}, ai: null, fixMs: false }; const d = omQaDraft(); S.omQa = null; return [d.projectId, omQaProjects('task').some(p => p.id === '${PJ}')] })()`) as unknown[]
    check('K6 營運快速新增任務：篩選帶入的只能檢視的專案不帶、也不在選項裡', qa[0] === '' && qa[1] === false, qa)
  } finally {
    v.r.workbench.destroy()
  }
  const e = await mount('lily', { prep: (d) => { const p = (d.projects as Row[]).find((x) => x.id === PJ)!; p.owner = 'yz'; p.members = { lily: 'edit' } } })
  try {
    const rec = e.ev(`(() => { DB.chatChannels = DB.chatChannels.filter(c => c.projectId !== '${PJ}'); const ch = DB.chatChannels.length; pmStatusRecord('${PJ}', { kind: '任務', ent: 'task', ref: 'X', name: 'X', from: '進行中', to: '完成', reason: '' }); return DB.chatChannels.length - ch })()`) as number
    check('K4 對照：可以整理的成員照舊替狀態紀錄建主頻道', rec === 1, rec)
  } finally {
    e.r.workbench.destroy()
  }
  // 7. 負責人按「編輯」：蓋在上面的抽屜收掉、編輯器出現
  const o = await mount('yz')
  try {
    await o.toProject('overview')
    o.ev(`peek('project', '${PJ}')`)
    await tick(120)
    const opened = !!o.one('#drawer.on')
    await o.click(o.all('.pm-ph-act button').find((b) => text(b) === '編輯'), 150)
    check('K7 負責人按專案「編輯」：抽屜收掉，右側是編輯專案（成員與權限的入口在這裡）', opened && !o.one('#drawer.on') && !!o.one('.pmr-insp-in') && /編輯專案/.test(text(o.one('.pmr-ititle'))), { opened, drawer: !!o.one('#drawer.on') })
    await o.click(o.all('.pm-ph-act button').find((b) => text(b) === '成員'), 150)
    check('K7 再按「成員」：離開編輯，檢查器出現「成員與權限」段與對照表', !o.one('.pmr-insp-in') && /成員與權限/.test(text(o.one('.pmd-insp'))) && !!o.one('[data-pmr-perm]'), text(o.one('.pmd-insp')).slice(0, 120))
  } finally {
    o.r.workbench.destroy()
  }
}

try {
  fs.unlinkSync(RUNTIME)
} catch {}
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
