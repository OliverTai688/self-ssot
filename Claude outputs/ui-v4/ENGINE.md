# ui-v4 引擎 API（給模組子 agent）

檔案：`index.html`（外框）、`engine.js`（`window.UI`）、`engine.css`（token 與元件樣式）、`modules/_demo.js`（完整範例，開 `index.html?demo#demo/all/table` 看）。
模組只寫 `modules/<id>.js`（id：journal、operating、project、money、signal、ai），**不要改引擎三個檔**；引擎缺什麼就在模組裡自己做，並在日誌寫下缺口。

## 0. 硬性規則

1. 整支包 IIFE：`(function(){ 'use strict'; var UI = window.UI, S = UI.S, h = UI.h; ... })();`。沒包的話，兩個模組頂層同名 `const` 會讓後載入的那支整支失效。
2. CSS class 一律加前綴 `m-<id>-`。以下 class 引擎已用，不可重用：app left right center main view tab tabs list li col card chip btn f field fields msg evt empty sec stats stat seg menu dlg tree tl cal tbl cell grp add grow muted num sr count avatar person tags progress detail actions composer。
3. 顏色只用 CSS 變數（見第 9 節）。除了表格不畫隔線與框；不做巢狀卡片；產品畫面不放說明文字（說明放 `spec`）。
4. 所有寫入走 `UI.mutate`（或表格／細節／表單，它們內部已走 mutate）。資料直接改 `UI.S`（= `window.SHOWCASE`）。
5. 事件處理器若是用 `UI.h` 的 `onXxx` 掛的，錯誤會被接住；自己 `addEventListener` 的不會，請小心。
6. 不用 alert／confirm／prompt／print／`<a download>`。

## 1. 註冊

```js
UI.register({
  id: 'money',                    // 必填
  title: '金流', icon: 'wallet',  // 可省（六個核心模組有預設）。icon 是 lucide kebab-case 名稱
  defaultNode: 'inbox',
  css: '.m-money-x{color:var(--text-2)}',
  badge: function () { return 3; },                 // 側欄紅點；null＝不顯示
  tree: function (ctx) { return [ {group, items}... ]; },   // 左面板，見 2
  views: [ {id:'table', label:'表格', icon:'table-2', count?} ],  // 或 function(ctx)，依 ctx.node 回傳；少於 2 個時整列隱藏
  path: function (ctx) { return [ {label:'帳本', node:'ledger'}, {label:'9 月', run:fn} ]; },  // 可省；省略時依樹推出。模組名會自動放最前面
  actions: function (ctx) { return [ {label:'記一筆', icon:'plus', tonal:true, primary?, iconOnly?, run:function(buttonEl){}} ]; }, // 路徑列右側；少放
  render: function (el, ctx) { /* 把內容 append 進 el，或回傳一個 node */ },   // 必填
  right: function (ctx) { return { context: fn(el, ctx), activity: {ty,id,label} | fn(el, ctx), inspector: fn(el, ctx) }; },
  create: [ {label:'交易', icon:'receipt', run:function(anchorEl){}} ],   // 側欄「建立」；可為 function(ctx)
  commands: function (ctx) { return [ {label:'月結', icon:'lock', hint?, run} ]; },   // ⌘K
  search: function (ctx) { return [ {label, sub, icon, open:function(){}} ]; },      // ⌘K 打字才出現
  records: { txn: { open: function (id, o) {}, find?, label?, icon? } },             // 跨模組開啟，見 7
  keys: function (e, ctx) {},     // 全域按鍵（焦點不在輸入框、沒有 dialog 時）；處理了就 e.preventDefault()
  leftFooter: function (el, ctx) {},
  spec: { summary: '一段話', decisions: [ { title:'換層方式', options:['浮現',{name:'縮放',note:'…'},'檢查器'], choice:'檢查器', why:'理由' } ] },
  coverage: [ { old:'收件匣', where:'左：收單面 › 收件匣', status:'done'|'partial'|'missing', note:'' } ]
});
```

`choice` 要和某個 option 的名稱完全相同才會打勾。`spec`／`coverage` 顯示在舞台下方分頁。

### ctx

`ctx.S, ctx.me, ctx.today, ctx.space('team'|'personal'), ctx.node, ctx.view, ctx.param, ctx.state`（這個模組自己的暫存物件，切換模組後還在），
`ctx.go(node, {view, param})`、`ctx.setView(id)`、`ctx.refresh()`，以及 `ctx.select / inspect / open / zoom / float / form / mutate / toast`（同 UI.*）。

- `ctx.refresh()` 重畫整個外框與主內容，會依 `data-focus-key` 放回焦點、保留捲動；**游標位置不保留**。打字中的畫布（日誌）不要呼叫它；用 `UI.mutate({..., refresh:false, silent:true})`。
- 自己做的可聚焦元素，請給穩定的 `data-focus-key`。
- 同一筆紀錄在不同視圖給同樣的 `data-flip-id="rec-<id>"`，切視圖時會平順移位（清單、看板、表格已自動給）。超過 120 個就不播。
- 跨模組：`UI.go('money', node, view, param)`。不知道別人的 node id 就用 `UI.open({ty,id})`。
- 除錯網址：`index.html#<模組>/<node>/<view>`。

## 2. 階層樹（左面板）

```js
tree: function () { return [
  { group: '收單面', id: 'intake', closed: false, action: {label:'新增', icon:'plus', run: function (btn) {}},
    items: [ { id:'inbox', label:'收件匣', icon:'inbox', count: 3, tone:'warn'|'danger'|'info',
               person: 'lily', open: true, children: [ {id:'inbox-lily', label:'Lily'} ], run: function (ctx) {} } ] }
]; }
```

- 點節點 → `ctx.node = id`，重畫；有 `run` 的節點改執行 run（用於動作型節點）。
- 展開狀態會記住；鍵盤上下／左右／Home／End／Enter 已內建。
- node id 在模組內要唯一。要帶參數就自己編碼（`p:PRJ-2026-007`）。
- 另有 `UI.tree(el, groups, {id, selected, onSelect(id,item), label})` 可在別處用。

## 3. 欄位定義（表格、細節、表單共用）

```js
{ key:'amt', label:'金額',
  type:'text'|'multiline'|'number'|'money'|'date'|'select'|'person'|'check'|'tags'|'rel'|'progress',
  editable: true | function(row){},      // rel、progress 恆唯讀
  options: ['a'] | [{value:'Doing',label:'進行',tone:'info'}] | function(row){},   // select 用；person 自動帶 people
  get: function(row){}, set: function(row, value){},   // 沒給就讀寫 row[key]
  render: function(row, value){ return node; },        // 自訂顯示
  format: function(value, row){}, width: 120, sum: true, tone: function(v,row){} }
```
`date` 值是 `YYYY-MM-DD`；`money`/`number` 是數字；`rel` 的 get 回傳 `[{ty,id,t?}]`，會變成可點的 chip。

## 4. 元件（都回傳 DOM node，自己 append）

### UI.table(opts)
```js
el.appendChild(UI.table({
  id: 'ledger',                    // 必填且唯一（排序、焦點記憶）
  caption: '帳本', ent: '交易',     // ent 寫進變更紀錄
  columns: cols,
  rows: function () { return S.txns; },   // 陣列或函式
  rowKey: function (r) { return r.id; },
  onOpen: function (row, tr) {},          // 第一欄的開啟鈕、點唯讀格、⌘Enter
  onChange: function (row, key, value, old) {},   // 需要重算畫面時可在這裡 ctx.refresh()
  create: function (values) { var r = {...values, id: UI.uid('T')}; S.txns.push(r); return r; },  // 有給才有「新增一列」與貼上多出列時新增
  addLabel: '記一筆',
  onPaste: function (matrix, {row,rowIndex,colIndex,rows,columns,refresh}) {},  // 有給就完全接手貼上
  groupBy: function (r) {}, groupLabel: function (key, rows) {},
  quickLook: function (row) { return {title, render(box)}; },  // Space；省略時列出各欄
  toastEdits: false, empty: '沒有資料'
}));
```
已可用：欄位型別圖示、點欄名排序、單擊可編輯格直接改（Owner 決策）、方向鍵／Home／End、Enter 或 F2 編輯、直接打字覆寫、Enter 下移、Tab 右移、Esc 取消、Delete 清空、⌘C 複製單格、⌘V 貼上 TSV（依型別解析；單次貼上可整批復原）、IME 組字中不誤送、分組收合、合計列、窄容器自動改堆疊。回傳的 node 有 `.update(rows?)` 與 `.paste(tsvText, rowIndex, colIndex)`（給「貼上」按鈕或測試用）。
沒有：框選多格、欄寬拖曳、凍結欄、公式、虛擬捲動。

### UI.list(opts)
```js
UI.list({ id:'inbox', items: arr, getKey, label,
  row: function (x) { return { title, sub, icon, tone, leading: node, meta, chips: [UI.chip(..)], person:'yz', done, selected }; },
  onOpen: function (x, rowEl) {}, quickLook: function (x) { return {title, render}; },
  actions: function (x) { return [ {icon:'check', label:'採納', text:'採納'/*有 text 才顯示字*/, run:function(x,rowEl){}} ]; },
  groupBy, groupLabel, empty:'收完了', emptyAction:{label,icon,run} })
```
上下鍵移動、Enter 開啟、Space 快速查看（上下鍵可在查看中換筆）。

### UI.board(opts)
```js
UI.board({ id, items, getKey,
  columns: [ {id:'Todo', label:'待辦', tone:'neutral'} ],
  columnOf: function (x) {}, card: function (x) { return {title, sub, chips, meta, person}; },
  onMove: function (x, toId, fromId) { /* 在這裡 UI.mutate({..., refresh:false})；return false 取消 */ },
  onOpen: function (x, cardEl) {}, onAdd: function (colId) {}, quickLook })
```
拖放；鍵盤 `⌥←／⌥→` 移欄；方向鍵移焦點；Flip 移位。

### UI.calendar(opts)
```js
UI.calendar({ id, month:'2026-09', events:[{id, date, end?, time?, label, tone}], max:3,
  onOpen(ev, el), onDay(day, events, cellEl), onCreate(day, cellEl), onMove(ev, newDay), onMonth(ym) })
```
週一起始、不畫格線、跨日事件每天出現、可拖曳改日（onMove 要自己改資料並把 `ev.date` 一起改）、方向鍵移日期、上下月切換（月份記在 id 上）。沒有週視圖與時段格。回傳 node 有 `.update(events)`、`.go('2026-10')`。

### UI.timeline(opts)
```js
UI.timeline({ rows:[{id, label, sub, group?, bars:[{id,start,end,label,tone}], points:[{id,date,label,tone}]}],
  start?, end?, today?, dayWidth: 9, onOpen(barOrPoint, el, row), label })
```
左欄固定、今天以淺藍色帶標示、自動捲到今天。唯讀（不能拖長條）。同一列的長條重疊不會自動分行。

### UI.detail(opts)
```js
UI.detail({ title, eyebrow, subtitle, record, id: record.id, ent:'工作',
  onTitle: function (v) { record.t = v; },   // 有給就能點標題改
  fields: [欄位定義], actions:[{label,icon,primary,tonal,danger,run}],
  body: function (el) {}, tabs:[{id,label,icon,count,render(el)}], tab:'初始分頁', onChange(rec,key,v,old) })
```
放進 float／zoom／inspect 用。點欄位值就地改；在右面板改時中間會自動跟上。

### UI.activity(target, opts)
`UI.activity({ty:'issue', id:'LAND-012'}, {comments?, events?:[{who,at,text,icon}], onComment?(text), composer:false?})`
預設留言讀 `S.objectComments`（`parent === id`），變更讀 `S.changelog`（`id` 相同）。模組自己的留言集合（lineComments、chatMessages、threads…）用 `comments:[{w,x,ts}]` 帶進來並給 `onComment`。

### 小元件
`UI.h(sel, attrs?, ...kids)`（`h('div.m-x#y', {onClick, style, dataset, 'aria-label'}, 'text', node)`）、`UI.clear(el)`、`UI.icon(name, size)`、
`UI.btn(label, {icon, primary, tonal, danger, label/*純圖示時的可及名稱*/, onClick})`（label 傳 `''` ＝純圖示鈕）、`UI.chip(text, tone, {icon, onClick})`、`UI.avatar(id, withName)`、`UI.person(id)`、
`UI.stats([{label,value,sub,tone,onClick}])`、`UI.progress(pct, tone)`、`UI.section(title, ...kids)`、`UI.empty(text, {label,icon,run})`、
`UI.seg([{id,label,icon}], value, onChange, ariaLabel)`、`UI.tabs([{id,label,icon,count}], value, onChange)`（回傳分頁列，會立即呼叫一次 onChange）、
`UI.editor(欄位定義, value, {row, commit(v,key), cancel(key)})`、`UI.parseTSV(text)`、`UI.markdown(md)`、`UI.roving(container, selector)`、
`UI.ref(ty, id, label?)`（紀錄 chip）、`UI.find(ty,id)`、`UI.label(ty,id)`、`UI.uid(prefix)`、
`UI.date.{today,add(iso,n),diff(a,b),md(iso),rel(iso),weekday(iso),parse,iso}`、`UI.fmt.{money(n,{sign}),num,date,bytes}`。

色調 `tone`：`neutral info ok warn danger teal violet`。任何元素加 `data-tone="warn"` 後可用 `var(--tone)`、`var(--tone-bg)`。

## 5. 換層方式（每個模組自己選）

| 方式 | 呼叫 | 行為 |
|---|---|---|
| 檢查器 | `UI.inspect({title, target:{ty,id,label}, render(el)})`；`UI.inspect(null)` 關閉 | 右面板「檢查器」分頁，自動展開右面板；主表格仍可操作 |
| 活動 | `UI.select({ty,id,label, options?}, {tab?, reveal:false?})` | 右面板「活動」分頁顯示該筆留言與變更。options 傳給 UI.activity |
| 焦點浮面 | `UI.float({title, width, from: el, closedby?, render(box, api), onClose})` → `{close, el, body}` | 原生 modal dialog，從 from 長出；點外面或 Esc 關 |
| 縮放進入 | `UI.zoom({title, from: el, actions, render(box, api), onClose})` → `{close}` | 蓋住中間區、從 from 放大；「返回」或 Esc；可疊多層；左右面板仍可用 |
| 快速查看 | `UI.quickLook({title, render, from, onNav(dir)})` | Space 開關 |

縮放裡改了資料，通常在 `onClose` 呼叫 `ctx.refresh()`。浮面裡的內容不會因 `refresh` 重畫，需要的話自己清掉重畫 `box`。

## 6. 寫入、表單、確認

```js
UI.mutate({ ent:'訊號', id: x.id, op:'忽略', label: x.t,
  apply: function () { x.st = 'ignored'; }, undo: function () { x.st = old; },
  silent: false, refresh: true });     // 寫一筆 S.changelog、toast 附「復原」、重畫
UI.log({ent,id,op,label});   UI.comment(parentId, text);   UI.on('change', function(entry){});
```
變更紀錄寫在 `S.changelog`（形狀同正式站 `{ts,op,ent,label}`，另加 `id,w,at`）。`S.history` 是工作完成週期的統計資料，不要寫進去。

```js
UI.form({ title:'記一筆', from: btn, submitLabel:'儲存', width,
  fields:[{key,label,type,options,required,value,placeholder,hint,rows,multiple}],  // type 另可 'file'（值是 File[]）
  // A：自動存進集合
  collection:'txns', ent:'交易', idPrefix:'T', defaults:{...}, record: 編輯既有時帶入, onCreated(made),
  // B：自己處理
  onSubmit: function (values, api) { return '錯誤訊息則不關閉'; }, onClose })
```
必填檢查、型別解析、髒表單第一次 Esc 只提醒。B 模式自己呼叫 `UI.mutate`。

```js
UI.confirm({title, body, confirmLabel, danger:true, from}).then(function (ok) {});        // 預設焦點在「取消」
UI.ask({title, label, type, options, required, value, submitLabel}).then(function (text) {}); // 取消＝null（忽略要原因用這個）
UI.toast('已存', {undo: fn} | {action:{label,run}});
UI.menu(anchorEl, [{heading:'排序'}, {label, icon, run, checked, danger, disabled, hint}]);
UI.palette(query?);  UI.addCommand({label,icon,run});  UI.togglePanel('left'|'right', true|false);
UI.flip(rootEl, mutateDom);  UI.enter(el, {x,y,scale});  UI.growFrom(el, fromElOrRect);  UI.canMove();
```
自訂動畫只動 transform／opacity，先判斷 `UI.canMove()`。

## 7. 紀錄開啟的分工

`UI.open({ty,id}, {from})`、chip 與 ⌘K 都走 `records[ty].open`；沒人註冊時引擎用通用浮面列出欄位。同一型別只能有一個擁有者（後註冊蓋前面），分工：

| 模組 | ty |
|---|---|
| project | project issue commitment doc decision milestone goal asset thread |
| money | txn reimb contract |
| operating | occasion event rhythm |
| signal | request |
| journal | doc_object |

模組要能在「自己不是目前模組」時被呼叫 open：用 `UI.float`／`UI.inspect`，或先 `UI.go('<自己>', node)` 再開。不要依賴 render 時的區域變數。

## 8. 外框已經做好的事

側欄（建立選單、搜尋、帳號：空間／佈景／密度／顯示名稱／稽核紀錄）、左右面板收合（按鈕與 ⌘[ ⌘]，窄寬度自動變抽屜）、路徑列、視圖列、右面板三分頁、⌘K、模組錯誤隔離、`prefers-reduced-motion`、舞台下方三分頁。
沒做、需要時由模組處理：通知鈴（歸 signal）、逾期警示（放自己模組的右面板情境）、`/work` 個人專案（project 依 `ctx.space` 處理）、真正的檔案上傳（只能記 File 的名稱與大小到 `S.assets`）。

## 9. CSS 變數

`--surface --surface-2 --surface-3 --surface-4`（白到深一階底色，用底色與留白分區）、`--text --text-2 --text-3`、`--pri --pri-bg --pri-br --pri-hover --pri-text --on-pri`、`--ok --warn --danger --info --teal --violet`（各有 `-bg`）、`--hover --shadow --elev-1 --scrim --field --glass-solid --r --row --sans --grid`（`--grid` 只給表格）。
主內容寬度請用容器查詢：`@container main (width < 560px)`（zoom 內是 `zoom`、浮面內是 `dlg`）。

## 10. 驗證

```js
const { chromium } = require('/Users/pzps0964713/Documents/github/self-stucture-v1-ssot-polish/node_modules/playwright');
const b = await chromium.launch({ executablePath: '/Users/pzps0964713/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell' });
// page.goto('file://.../ui-v4/index.html#money/inbox')
```
- `UI.errors()` 回傳載入失敗的模組。其他模組檔案還不存在時主控台會有 `ERR_FILE_NOT_FOUND`，屬正常。
- 同時有人在寫別的模組：別人的錯誤不是你的，過濾訊息時看檔名。
- 面板收合、佈景、樹展開、上次模組會記在 localStorage（鍵 `v4:*`）。
