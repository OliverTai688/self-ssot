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
  // 只能檢視的成員看得到專案財務（pmIsMember），沒填比例時副行不畫
  { me: 'lily' as const, prep: FRESH('yz', { lily: 'view' }), label: '只能檢視的成員', lead: false, masked: false },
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
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
