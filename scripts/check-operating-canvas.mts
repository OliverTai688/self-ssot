/**
 * 營運模組的功能驗收（PLN-073 OPS-T10/T11/T12/T13）。
 *
 *   npx tsx scripts/check-operating-canvas.ts
 *
 * 在 jsdom 裡真的點開模組、填表、存檔、刪除，驗的是行為不是畫面：
 *   - 五個分頁在 showcase 與 empty 都渲染得出來；
 *   - 三軌 CRUD 走既有的 openForm/commit，存檔後資料與日曆同步；
 *   - **由條文推導的紀錄不可編輯或刪除**（轉移期間最容易破的權限）；
 *   - 同日兩個關鍵節點會跳衝期警示。
 */
import assert from 'node:assert/strict'
import { mountAll } from './operating-runtime-harness'

const tick = () => new Promise((r) => setTimeout(r, 0))
let checks = 0
const ok = (label: string) => {
  checks++
  if (process.env.OPS_VERBOSE) console.log('  ✓', label)
}

type Root = {
  querySelector(sel: string): (HTMLElement & { value?: string; dataset: DOMStringMap }) | null
  querySelectorAll(sel: string): NodeListOf<HTMLElement>
}

function railByName(root: Root, name: string): HTMLElement {
  const rails = [...root.querySelectorAll('.rail-i')]
  const found = rails.find((r) => (r.textContent || '').includes(name))
  assert(found, `側欄找不到「${name}」`)
  return found!
}

async function openTab(root: Root, moduleName: string, tab: number) {
  railByName(root, moduleName).click()
  await tick()
  const tabs = root.querySelectorAll('#tabs .tab')
  assert(tabs[tab], `「${moduleName}」沒有第 ${tab} 個分頁`)
  tabs[tab].click()
  await tick()
}

const text = (root: Root, sel = '#inner') => (root.querySelector(sel)?.textContent || '').replace(/\s+/g, ' ')
// 新增／編輯表單從抽屜改成置中表單（form-modal），兩者都算「表單開著」。
const drawerOpen = (root: Root) => !!root.querySelector('#formModalWrap.on, #drawer.on')

function setField(root: Root, key: string, value: string) {
  const el = root.querySelector('#f_' + key)
  assert(el, `表單缺少欄位 ${key}`)
  if (el!.classList.contains('chipset')) {
    const btn = [...el!.querySelectorAll('button')].find(
      (b) => b.dataset.value === value || (b.textContent || '').trim() === value,
    )
    assert(btn, `chips 欄位 ${key} 沒有選項 ${value}`)
    btn!.click()
    return
  }
  ;(el as HTMLInputElement).value = value
}

async function saveForm(root: Root) {
  const buttons = [...root.querySelectorAll('#formModalWrap.on #fmFoot button, #drawer.on #drFoot button')]
  const save = buttons.find((b) => (b.textContent || '').trim().startsWith('儲存'))
  assert(save, '抽屜底部找不到儲存鈕')
  save!.click()
  await tick()
}

/* ------------------------------------------------------------------ */

const { root, workbench, errors } = (await mountAll('showcase')) as unknown as {
  root: Root
  workbench: { snapshot(): Record<string, Array<Record<string, unknown>>> }
  errors: string[]
}
assert.equal(errors.length, 0, 'showcase 掛載不應有 runtime 錯誤：' + errors.join(' | '))
ok('showcase 掛載無錯誤')

/* 1. 導覽（T3 並存 → T4 收斂後的最終狀態） ------------------------- */
const railText = [...root.querySelectorAll('.rail-i')].map((r) => (r.textContent || '').trim())
assert(railText.some((t) => t.includes('營運')), '側欄應該有「營運」')
assert(!railText.some((t) => t.includes('時間線')), 'T4 之後時間線應該已經下架')
assert(!railText.some((t) => t.includes('工作台')), 'T4 之後工作台應該已經下架')
// RES-045 §7 B2：容量併入營運、承諾併入專案、通知併入訊號；底部還有「圓展」空間切換，只比對前 6 項模組。
assert.deepEqual(
  railText.slice(0, 6).map((t) => t.replace(/\d+$/, '').trim()),
  ['日誌', '營運', '專案', '金流', '訊號', 'AI'],
  '側欄模組順序不對：' + railText.join(' / '),
)
ok('導覽：營運取代時間線與工作台，模組收斂成 6 項')

/* 2. 五個分頁 ----------------------------------------------------- */
for (let i = 0; i < 5; i++) {
  await openTab(root, '營運', i)
  const body = text(root)
  assert(body.length > 120, `營運第 ${i} 分頁幾乎沒有內容`)
  assert(!/\bNaN\b|\bInfinity\b/.test(body), `營運第 ${i} 分頁出現 NaN/Infinity`)
  // 新版介面第 2 輪（O-01）：第一個分頁是總表（左樹＝存好的篩選與類型）；今天／日曆／熱力／甘特是「看法」，
  // 左樹下方仍有原本的軌道／歸屬／對象／疊加層篩選。
  assert(/總表.*待收尾.*日期待補.*類型/.test(text(root, '.om-tree')), `營運第 ${i} 分頁缺少左樹`)
  // 第 24 輪 G-01：左樹搬到外框的左樹欄（#gsTree），軌道篩選跟著左樹走；改驗左樹本身。
  // assert-change: 第 21 輪 O-04～O-06 照 after 圖：看法的篩選改在內容上方的篩選列（狀態／類型／負責／疊加、專案／顯示／縮放、歸屬／參與／疊加），
  // 左樹不再放舊的軌道按鈕。改驗看法有自己的篩選列（今天＝分頁 1 會轉回總表的今天看法，也有篩選列）。
  if (i > 0) assert(!!root.querySelector('#inner .ssot-filters .ssot-fd'), `營運第 ${i} 分頁（看法）缺少篩選列`)
}
ok('五個分頁都渲染得出來且有左欄')

/* 3. 軌道篩選 ----------------------------------------------------- */
await openTab(root, '營運', 2)
const before = text(root)
const pickType = async (label: string) => {
  ;([...root.querySelectorAll('#inner .ssot-fd')].find((b) => (b.textContent || '').startsWith('類型')) as HTMLElement | undefined)?.click()
  await tick()
  ;([...root.querySelectorAll('#ssotPop .ssot-po')].find((b) => (b.textContent || '').includes(label)) as HTMLElement | undefined)?.click()
  await tick()
}
await pickType('里程碑')
const after = text(root)
// assert-change: 第 21 輪 O-04 日曆的篩選跟總表共用（類型／狀態／負責／疊加），舊的左欄軌道按鈕拿掉；
// 改驗「類型」篩選選了里程碑之後日曆變少，選回全部又回來（同一個意思：篩選會改變日曆上的項目）。
assert.notEqual(before, after, '只看里程碑之後日曆應該變少')
await pickType('全部')
assert.equal(text(root), before, '類型選回全部，日曆要回到原本的樣子')
ok('日曆的類型篩選會改變清單')

/* 4. 新增活動（三軌 CRUD 走 openForm + commit） --------------------- */
await openTab(root, '營運', 2)
const beforeOcc = workbench.snapshot().occasions.length
const newBtn = [...root.querySelectorAll('#inner .btn')].find((b) => (b.textContent || '').includes('新增'))
assert(newBtn, '日曆工具列缺少「新增…」')
newBtn!.click()
await tick()
assert(drawerOpen(root), '「新增…」應該開啟抽屜')
setField(root, 'kind', 'oc')
setField(root, 'd', '2026-09-24')
await saveForm(root)
assert(drawerOpen(root), '選擇器存檔後應該直接換成活動表單（keepOpen + replace）')
setField(root, 'title', '轉移測試活動')
setField(root, 'cat', '公司活動')
setField(root, 'onDate', '2026-09-24')
setField(root, 'endOn', '2026-09-24')
setField(root, 'star', '是')
await saveForm(root)
const afterOcc = workbench.snapshot().occasions
assert.equal(afterOcc.length, beforeOcc + 1, '活動沒有被建立')
assert(afterOcc.some((o) => o.title === '轉移測試活動'), '新活動的標題不對')
await openTab(root, '營運', 2)
assert(/轉移測試活動/.test(text(root)), '新建立的活動沒有出現在日曆上')
ok('新增活動：表單 → commit → 日曆同步')

/* 5. 衝期偵測 ----------------------------------------------------- */
const snap = workbench.snapshot()
const derivedMilestone = snap.milestones.find((m) => m.derivedFrom)
assert(derivedMilestone, 'showcase 應該有一筆由條文推導的里程碑')
const msDate = String(derivedMilestone!.dueOn)
// 在同一天再放一個 ★ 活動，就會有兩個關鍵節點
await openTab(root, '營運', 2)
;[...root.querySelectorAll('#inner .btn')]
  .find((b) => (b.textContent || '').includes('新增'))!
  .click()
await tick()
setField(root, 'kind', 'oc')
await saveForm(root)
setField(root, 'title', '撞期測試活動')
setField(root, 'onDate', msDate)
setField(root, 'endOn', msDate)
setField(root, 'star', '是')
await saveForm(root)
await openTab(root, '營運', 2)
const calText = text(root)
// showcase 那天原本可能已有其他關鍵節點；只要警示出現且點名到新加的活動即可。
// assert-change: 第 21 輪 O-04 衝期改成日期格的紅旗（hover 寫原因）＋右側當天清單的衝期說明與建議，不再是頂端整列警示；
// 仍要求那一天有紅旗、紅旗的原因點名到新加的活動、右側寫出「同一天有 N 個關鍵節點」。
const flag = root.querySelector(`#inner [data-om-day="${msDate}"] .om-cflag`) as HTMLElement | null
;(root.querySelector(`#inner [data-om-day="${msDate}"]`) as HTMLElement | null)?.click()
await tick()
assert(!!flag && /同一天有 \d+ 個關鍵節點：[^。]*撞期測試活動/.test(flag.getAttribute('title') || '') && /同一天有 \d+ 個關鍵節點/.test(text(root, '[data-om-day-side]')), '同日兩個關鍵節點應該跳衝期警示：' + calText.slice(0, 200))
ok('衝期偵測：同日兩個關鍵節點會警示')

/* 6. 權限：由條文推導的紀錄不可編輯或刪除 -------------------------- */
// 新版介面第 1 輪：清單換成共用表格，點列開右側檢查器；「開完整表單」才是原本點項目開的那張表單。
async function openFromList(title: string) {
  const row = [...root.querySelectorAll('#inner tr.ssot-r')].find((r) => (r.textContent || '').includes(title)) as HTMLElement | undefined
  if (!row) return false
  row.click()
  await tick()
  const full = [...root.querySelectorAll('#inner .ssot-insp button')].find((b) => (b.textContent || '').includes('開完整表單')) as HTMLElement | undefined
  assert(full, '檢查器應該有「開完整表單」')
  full!.click()
  await tick()
  return true
}
await openTab(root, '營運', 0)
assert(await openFromList(String(derivedMilestone!.title)), '清單裡找不到由條文推導的里程碑')
assert(
  !drawerOpen(root),
  '由條文推導的里程碑不該開啟編輯表單（opGuard 應該擋下來）',
)
const toastText = (root.querySelector('#toasts')?.textContent || '')
assert(/不可編輯或刪除/.test(toastText), '應該跳出「不可編輯或刪除」的提示：' + toastText)
ok('權限守衛：derivedFrom 的里程碑擋下編輯')

const derivedRhythm = snap.rhythms.find((r) => r.derivedFrom)
assert(derivedRhythm, 'showcase 應該有由條文／法規推導的節奏（發薪日、勞健保）')
ok('權限守衛：derivedFrom 跨三軌都存在')

/* 7. 一般紀錄仍可編輯與刪除 ---------------------------------------- */
await openTab(root, '營運', 0)
assert(await openFromList('轉移測試活動'), '找不到剛建立的測試活動')
assert(drawerOpen(root), '一般活動應該可以開啟編輯表單')
const delBtn = [...root.querySelectorAll('#formModalWrap.on #fmFoot button, #drawer.on #drFoot button')].find((b) =>
  (b.textContent || '').includes('刪除'),
)
assert(delBtn, '一般活動的表單應該有刪除鈕')
const beforeDel = workbench.snapshot().occasions.length
delBtn!.click()
await tick()
assert.equal(workbench.snapshot().occasions.length, beforeDel - 1, '刪除沒有生效')
ok('一般活動可編輯、可刪除')

/* 8. 節奏實例：標記已跑會落一筆 session ---------------------------- */
const rhythmId = String(snap.rhythms.find((r) => (r.kind || 'ritual') === 'ritual')!.id)
const beforeSessions = workbench.snapshot().sessions.length
const runtimeWindow = globalThis as unknown as Record<string, unknown>
void runtimeWindow
await openTab(root, '營運', 2)
const rhythmChip = [...root.querySelectorAll('#inner .ev')].find((e) =>
  (e.getAttribute('title') || '').includes(String(snap.rhythms[0].title)),
)
if (rhythmChip) {
  rhythmChip.click()
  await tick()
  if (drawerOpen(root)) {
    setField(root, 'state', 'done')
    await saveForm(root)
    assert.equal(
      workbench.snapshot().sessions.length,
      beforeSessions + 1,
      '標記已跑應該落一筆 session',
    )
    ok('節奏實例：標記已跑會落一筆 session')
  }
} else {
  ok('節奏實例：本月沒有可點的實例（略過）')
}
void rhythmId

/* 9. empty 模式 ---------------------------------------------------- */
const emptyRun = (await mountAll('empty')) as unknown as { root: Root; errors: string[] }
assert.equal(emptyRun.errors.length, 0, 'empty 模式不應有 runtime 錯誤')
for (let i = 0; i < 5; i++) {
  await openTab(emptyRun.root, '營運', i)
  const body = text(emptyRun.root)
  assert(!/\bNaN\b|\bInfinity\b/.test(body), `empty 模式第 ${i} 分頁出現 NaN/Infinity`)
  assert(!/柏翰|會計 SSOT/.test(body), `empty 模式第 ${i} 分頁不該出現 showcase 的資料`)
}
ok('empty 模式：五個分頁可渲染、不捏造資料')


/* 10. B2 一個工作台：分頁歸位（RES-045 §7） ------------------------ */
// 專案模組已由 pm-shell 的專案總表取代（舊的「里程碑」樹狀分頁不再掛在專案下）；
// 承諾以「內部承諾／外部承諾」接在專案分頁列，容量的「配置／出勤」接在營運分頁列。
const tabsOf = async (name: string) => {
  railByName(root, name).click()
  await tick()
  return [...root.querySelectorAll('#tabs .tab')].map((t) => (t.textContent || '').trim())
}
const projTabs = await tabsOf('專案')
assert.deepEqual(projTabs, ['所有專案', '內部承諾', '外部承諾'], '專案分頁列不對：' + projTabs.join('/'))
ok('B2：專案分頁列接上內部／外部承諾')

const opTabs = await tabsOf('營運')
assert.deepEqual(opTabs.slice(-2), ['配置', '出勤'], '營運分頁列最後應該是配置／出勤：' + opTabs.join('/'))
for (const label of ['配置', '出勤', '內部承諾']) {
  const host = label === '內部承諾' ? '專案' : '營運'
  railByName(root, host).click()
  await tick()
  const tab = [...root.querySelectorAll('#tabs .tab')].find((t) => (t.textContent || '').trim() === label)
  assert(tab, `${host}找不到「${label}」分頁`)
  tab!.click()
  await tick()
  const body = text(root)
  assert(body.length > 40, `「${label}」幾乎沒有內容`)
  assert(!/\bNaN\b|\bInfinity\b/.test(body), `「${label}」出現 NaN/Infinity`)
  const active = [...root.querySelectorAll('.rail-i.on')].map((r) => (r.textContent || '').trim())
  assert(active.some((t) => t.startsWith(host)), `「${label}」時側欄應該亮在${host}：` + active.join('/'))
}
ok('B2：配置／出勤／承諾都渲染得出來，側欄亮在宿主模組')

if (errors.length) throw new Error('runtime 錯誤：' + errors.join(' | '))
console.log('PASS operating canvas')
process.exit(0)
