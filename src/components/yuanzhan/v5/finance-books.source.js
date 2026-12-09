/* ==================================================================
   金流 › 收單與帳務（新版介面第 13 輪 · docx F-06～F-12；並補第 5 輪 F-01／F-02 的 after 對照）
   PLN-077 §5 Owner 決定 #24、#25、#26、#44、#47；§5.1 #33、#34

   一、導覽（F-01 稽核 blocking①）
       四顆膠囊＋第二列「財務節奏」分頁 → 一棵左樹：節奏／收單／帳務／洞察，各帶計數。
       樹由 CF_NAV 這份「資料」描述（不寫死 DOM）：
         root.__navTree.money() 回傳 [{ id, label, items:[{ key, label, count, warn, on, go() }] }]
       第 24 輪的全域左樹上線後直接讀它；在那之前，金流頁自己把它畫在內容左邊。
       舊的面切換器（#tabs 裡的 .cf-faces／.cf-subtabs）仍然畫，只是收起來：
       訊號、指令面板與既有檢查用它導覽，畫面上不出現（同訊號頁 #tabs.sr-hide 的作法）。
       成員的樹只有收單（收件匣、我的報帳、我的憑證）與洞察（我的專案、我的薪資）——
       看不到的頁面整個不出現（Owner #25；伺服器本來就擋）。
   二、財務節奏（F-01 blocking②、F-02 blocking②）
       「編輯規則」改成貼在那一列的小浮層（頻率、期限、怎麼完成、負責、提醒＋取消／儲存）；
       全部規則清單收成「編輯規則」按鈕下的小選單。右側面板只給檢查器，頂端「檢查器｜AI」。
       401 的 AI 讀數字是 needs_owner（#44 只決定收據不送 AI），這輪不做。
   三、F-06 成員收件匣：寬螢幕左照片右三欄、第 N 張／共 M 張＋進度點、Enter／Esc、
       底部「我最近送出的」表（只列自己的單）。收據照片不送 AI（#44），欄位照舊手填。
   四、F-07 報帳進度：進度四顆點、卡在、天；勾選「標記已付（N 筆）」；右側狀態軸（誰、何時）、
       收據、「核准，進待歸帳」「退回補件（寫原因，成員在收件匣看到）」。
   五、F-08 憑證庫：缺憑證列在最上面就地上傳；篩選 全部／缺憑證／待歸帳／已入帳／紙本待寄＋種類＋搜尋；
       右側預覽（上傳者、種類、對到的交易、月份是否結帳、大小、看這筆交易、下載原檔）。
   六、F-09 帳本：固定列號、公式列（只算本列）、表頭篩選（全部／待歸帳／未勾稽／缺憑證／收入／支出／代收付
       ＋專案＋類別＋搜尋）、已勾稽金額鎖定並說明、勾選批次改類別（清單選、已結帳月份不能勾）、
       列尾更多選單、淨額表尾。
   七、F-10 交易檢查器：檢查器／勾稽／紀錄／AI。已結帳六欄唯讀、加註只新增（伺服器擋）、
       解除勾稽（負責人、要確認；伺服器擋成員與已結帳月份）。AI 分頁：負責人走金流助理、不釘；成員拒絕。
   八、F-11 貼上預覽：欄位對應、可新增／要修／被擋（已結帳月份）、類別浮層只列固定清單、
       每批 150 列、整批一次 commit（復原以整次為單位）；最後一列「新增一列」，Enter 長出新列。
   九、F-12 待歸帳：帳本最上面一組（列號「新」）、類別浮層附「建議（上月同店家，紫色）」、
       「確認入帳 N 筆」「全部 M」；右側憑證／來源。

   寫入一律走 commit() → 既有命令管線；伺服器守門在 operating-commands.service.ts。
   ================================================================== */

S.fb = S.fb || {};
Object.assign(S.fb, {
  frSide: S.fb.frSide || 'insp',
  // 報帳進度
  rF: S.fb.rF || 'move', rWho: S.fb.rWho || '', rSel: S.fb.rSel || '', rTab: S.fb.rTab || 'insp', rPick: S.fb.rPick || [], rView: S.fb.rView || 'table', rBack: '',
  // 憑證庫
  vF: S.fb.vF || 'all', vKind: S.fb.vKind || '', vQ: S.fb.vQ || '', vSel: S.fb.vSel || '', vTab: S.fb.vTab || 'pre',
  // 帳本
  lF: S.fb.lF || 'all', lProj: S.fb.lProj || '', lCat: S.fb.lCat || '', lQ: S.fb.lQ || '', lPick: S.fb.lPick || [], lSort: S.fb.lSort || null, lView: S.fb.lView || 'table',
  tTab: S.fb.tTab || 'insp', unAsk: '', note: S.fb.note || {},
  // 待歸帳
  fSel: S.fb.fSel || '', fTab: S.fb.fTab || 'vch',
  // 貼上預覽與新增一列
  paste: S.fb.paste || null, add: S.fb.add || null
});

const fbStamp = () => TODAY + ' ' + nowts().slice(0, 5);
/** 表格裡的日期：09–12（after 的寫法）。 */
const fbDay = d => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(5, 10).replace('-', '–') : '');
const fbMd = d => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? Number(d.slice(5, 7)) + '/' + d.slice(8, 10) : '');
const fbDays = (from, to) => {
  const a = Date.parse(String(from || '').slice(0, 10) + 'T00:00:00Z'), b = Date.parse(String(to || TODAY).slice(0, 10) + 'T00:00:00Z');
  return Number.isFinite(a) && Number.isFinite(b) ? Math.max(0, Math.round((b - a) / 864e5)) : null;
};
/** 中文三字名只叫名（戴宇星 → 宇星）；其他照原樣。 */
const fbGiven = k => { const n = person(k) || ''; return /^[\u4e00-\u9fff]{3}$/.test(n) ? n.slice(1) : n || '負責人'; };
/** 表格裡的專案短名：「柏翰 · Google Workspace 導入」→「柏翰 GWS」、「AI landoffice SSOT」→「landoffice SSOT」；全名放 title。 */
function fbProjShort(p) {
  if (!p || p === '公司層級') return '公司';
  const x = P(p);
  if (!x) return p;
  if (x.s) return x.s;
  const [a, b] = String(x.t).split(/\s*·\s*/);
  if (b) { const ini = (b.match(/[A-Za-z][A-Za-z]*/g) || []).map(w => w[0].toUpperCase()).join(''); return ini.length >= 2 ? a + ' ' + ini : a; }
  return String(x.t).replace(/^AI\s+/, '');
}
const fbProjChip = p => (!p ? '<span class="ssot-dim">—</span>' : `<span class="fb-pchip${p.startsWith('PRJ') ? ' prj' : ''}" title="${esc(cfProjLabel(p))}">${esc(fbProjShort(p))}</span>`);
function fbSeg(key, opts, label) {
  const cur = S.fb[key];
  return `<span class="ssot-seg fb-seg" role="tablist" aria-label="${esc(label || '檢視')}">${opts
    .map(([k, nm]) => `<button type="button" role="tab" data-fb-seg="${esc(key)}:${esc(k)}" aria-selected="${cur === k}" class="${cur === k ? 'on' : ''}" ${bind('click', () => { S.fb[key] = k; render(); })}>${nm}</button>`)
    .join('')}</span>`;
}

/* ==================================================================
   小浮層：類別清單、列尾更多選單、規則清單共用（貼著錨點開，Esc／點外面關）
   ================================================================== */
root.insertAdjacentHTML('beforeend', `<div class="fb-popwrap" id="fbPopWrap" ${bind('click', (event, element) => { if (event.target === element) fbPopClose(); })}><div class="fb-pop" id="fbPop" role="dialog" aria-modal="false" ${bind('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); fbPopClose(); } })}></div></div>`);
getById('fbPopWrap').inert = true;
/** position:fixed 的元素若有祖先帶 transform／filter，座標會以那個祖先為準：放好之後量一次，把差補回來。 */
function fbFixAt(el, left, top) {
  el.style.left = left + 'px';
  el.style.top = top + 'px';
  const got = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
  if (!got || (!got.width && !got.height)) return;
  const dx = got.left - left, dy = got.top - top;
  if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) { el.style.left = left - dx + 'px'; el.style.top = top - dy + 'px'; }
}
function fbPopClose() {
  const w = getById('fbPopWrap');
  if (!w) return;
  w.classList.remove('on');
  w.inert = true;
}
function fbPopOpen(anchor, html, width) {
  const w = getById('fbPopWrap'), pop = getById('fbPop');
  if (!w || !pop) return;
  pop.innerHTML = html;
  pop.style.width = (width || 260) + 'px';
  w.inert = false;
  w.classList.add('on');
  const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: 80, right: 340, bottom: 120, top: 100 };
  const vw = window.innerWidth || 1200, vh = window.innerHeight || 800;
  const h = pop.offsetHeight || 220, wd = width || 260;
  fbFixAt(pop, Math.max(12, Math.min(r.left, vw - wd - 12)), r.bottom + 6 + h > vh - 12 ? Math.max(12, r.top - h - 6) : r.bottom + 6);
  setTimeout(() => { const f = pop.querySelector('[data-fb-first]') || pop.querySelector('button'); if (f) f.focus(); }, 0);
}
/** 類別浮層：只列固定清單（CATS），建議（上月同店家）標紫色。 */
function fbCatPop(anchor, o) {
  const sug = o.suggest || null;
  const chip = c => `<button type="button" class="fb-cat${c === o.current ? ' on' : ''}${sug && sug.cat === c ? ' sug' : ''}" data-fb-cat="${esc(c)}" ${c === (o.current || (sug && sug.cat)) ? 'data-fb-first' : ''} ${bind('click', () => { fbPopClose(); o.onPick(c); })}>${esc(c)}</button>`;
  fbPopOpen(anchor, `<div class="fb-pop-h">${esc(o.title || '選類別（清單固定）')}</div><div class="fb-cats">${CATS.map(chip).join('')}</div>${
    sug ? `<button type="button" class="fb-sug" data-fb-sug="${esc(sug.cat)}" ${bind('click', () => { fbPopClose(); o.onPick(sug.cat); })}>${svg('sparkles', 12)} 建議：${esc(sug.cat)}（${esc(sug.why)}）</button>` : ''
  }`, 280);
}
/** 列尾更多選單。items: [{ label, ic, run, danger }] */
function fbMenu(anchor, items) {
  fbPopOpen(anchor, `<div class="fb-menu" role="menu">${items.map((it, i) => `<button type="button" role="menuitem" class="${it.danger ? 'dgr' : ''}" ${i ? '' : 'data-fb-first'} ${bind('click', () => { fbPopClose(); it.run(); })}>${it.ic ? svg(it.ic, 12) : ''} ${esc(it.label)}</button>`).join('')}</div>`, 180);
}

/* ==================================================================
   新能力一：待歸帳類別建議（規則：上個月同店家用過的類別；不呼叫模型）
   店家＝摘要的第一個詞（去掉 ×4、數字與標點，英文轉小寫）。只看上一個月；
   同店家有多種類別時取次數最多的，平手取最近一筆。沒有就不建議。
   ================================================================== */
function fbVendor(title) {
  const s = String(title || '').trim().replace(/[×x]\s*\d+$/i, '').replace(/[（(].*?[）)]/g, ' ');
  const first = s.split(/[\s／/·・,，、:：\-—]+/).filter(Boolean)[0] || '';
  return first.replace(/\d+/g, '').toLowerCase();
}
function fbSuggestCat(title, day) {
  const v = fbVendor(title);
  if (!v || !/^\d{4}-\d{2}/.test(day || '')) return null;
  const prev = frMonthAdd(String(day).slice(0, 7), -1);
  const hits = (DB.txns || []).filter(t => t.d && t.d.slice(0, 7) === prev && t.cat && CATS.includes(t.cat) && fbVendor(t.t) === v);
  if (!hits.length) return null;
  const n = {};
  hits.forEach(t => { n[t.cat] = (n[t.cat] || 0) + 1; });
  const best = Object.keys(n).sort((a, b) => n[b] - n[a] || (hits.filter(t => t.cat === b).map(t => t.d).sort().pop() || '').localeCompare(hits.filter(t => t.cat === a).map(t => t.d).sort().pop() || ''))[0];
  return { cat: best, why: '上月同店家', from: hits.filter(t => t.cat === best).map(t => t.id) };
}

/* ==================================================================
   一、左樹（資料描述）
   ================================================================== */
const fbLateRhythm = () => (isOwner() && typeof frInstances === 'function' ? frInstances().filter(x => !x.done && !x.skipped && x.due < TODAY).length : 0);
const CF_NAV = [
  { id: 'rhythm', label: '節奏', owner: true, items: [{ k: 'rhythm', label: '財務節奏', n: fbLateRhythm, warn: true }] },
  { id: 'intake', label: '收單', items: [
    { k: 'inbox', label: '收件匣', n: () => (isOwner() ? cfQueue().length : cfDrafts().length) },
    { k: 'mine', label: () => (isOwner() ? '報帳進度' : '我的報帳'), n: () => (isOwner() ? DB.reimb.filter(r => r.st === '已送').length : DB.reimb.filter(r => r.who === DB.me && r.st !== '已付').length) },
    { k: 'vault', label: () => (isOwner() ? '憑證庫' : '我的憑證') }
  ] },
  { id: 'books', label: '帳務', owner: true, items: [
    { k: 'ledger', label: '帳本', n: () => cfUnfiled().length },
    { k: 'recon', label: '對帳', n: () => DB.bank.filter(b => !b.m && String(b.d).slice(0, 7) === cfMonth()).length },
    { k: 'close', label: '月結' }
  ] },
  { id: 'insight', label: '洞察', items: [
    { k: 'company', label: '公司', owner: true },
    { k: 'project', label: () => (isOwner() ? '專案' : '我的專案') },
    { k: 'people', label: () => (isOwner() ? '人事' : '我的薪資') },
    { k: 'contract', label: '合約與期款', owner: true },
    { k: 'report', label: '報告', owner: true }
  ] }
];
/** 頁面選單（金流子分頁、麵包屑下拉）的名稱跟左樹同一份：成員看到「我的憑證」，負責人看到「憑證庫」。 */
function cfTabLabel(k, fallback) {
  for (const g of CF_NAV) for (const it of g.items) if (it.k === k) return typeof it.label === 'function' ? it.label() : it.label;
  return fallback;
}
function cfNavModel() {
  const cur = S.wb === 'money' ? cfKey() : '';
  return CF_NAV.filter(g => !g.owner || isOwner()).map(g => ({
    id: g.id,
    label: g.label,
    items: g.items.filter(it => (!it.owner || isOwner()) && cfIdx(it.k) >= 0).map(it => {
      let count = 0;
      try { count = it.n ? Number(it.n()) || 0 : 0; } catch { count = 0; }
      return { key: it.k, label: typeof it.label === 'function' ? it.label() : it.label, count, warn: !!it.warn && count > 0, on: cur === it.k, go: () => cfGo(it.k) };
    })
  })).filter(g => g.items.length);
}
root.__navTree = root.__navTree || {};
root.__navTree.money = cfNavModel;
function cfTree() {
  return `<nav class="om-tree cf-tree" aria-label="金流" data-cf-tree>${cfNavModel().map(g => `<div class="om-th" data-cf-group="${esc(g.id)}">${esc(g.label)}</div>${g.items.map(it => `<button type="button" class="om-ti${it.on ? ' on' : ''}" data-cf-node="${esc(it.key)}" aria-current="${it.on ? 'page' : 'false'}" ${bind('click', () => it.go())}><span>${esc(it.label)}</span>${it.count ? `<em class="${it.warn ? 'warn' : ''}">${it.warn ? '!' : ''}${it.count}</em>` : ''}</button>`).join('')}`).join('')}</nav>`;
}
const fbBaseMoney = VIEWS.money;
VIEWS.money = tab => {
  const inner = fbBaseMoney(tab);
  if (!inner) return inner;
  return `<div class="op-shell cf-shell" data-cf-shell>${cfTree()}<div class="op-main">${inner}</div></div>`;
};
const fbBaseEnhance = enhanceView;
enhanceView = function () {
  fbBaseEnhance();
  const tabs = $('#tabs');
  if (tabs) tabs.classList.toggle('cf-hide', S.wb === 'money');
  fbPlaceRulePop();
};

/* ==================================================================
   二、財務節奏：規則浮層（F-01 ④）與「檢查器｜AI」（F-02）
   ================================================================== */
const fbBaseFrMaster = frMaster;
frMaster = function () {
  const rule = S.fr.rule, menu = S.fr.insp === '__rules';
  S.fr.rule = null;
  if (menu) S.fr.insp = '';
  let html;
  try { html = fbBaseFrMaster(); } finally { S.fr.rule = rule; if (menu) S.fr.insp = '__rules'; }
  if (menu) setTimeout(fbRuleMenu, 0);
  return html + (rule ? `<div class="fb-rpop-bg" ${bind('click', () => frSet('rule', null))}></div><div class="fb-rpop" data-fb-rpop="${esc(rule.id || 'new')}" ${bind('keydown', event => { if (event.key === 'Escape' && !event.isComposing) { event.preventDefault(); frSet('rule', null); } })}>${frRuleEditor()}</div>` : '');
};
/** 規則浮層貼在那一列：有選到同一條規則的列就貼那一列，否則貼第一個用這條規則的列；新增事項貼按鈕。 */
function fbPlaceRulePop() {
  const pop = root.querySelector('.fb-rpop');
  if (!pop || !S.fr.rule) return;
  const id = S.fr.rule.id;
  let anchor = null;
  if (id) {
    const rows = typeof frRows === 'function' ? frRows() : [];
    const sel = rows.find(x => x.key === S.fr.sel && x.rule.id === id) || rows.find(x => x.rule.id === id);
    if (sel) anchor = root.querySelector('[data-ssot-tbl="frMaster"] tr[data-ssot-key="' + CSS.escape(sel.key) + '"]');
  }
  if (!anchor) anchor = [...root.querySelectorAll('[data-fr-page] .fr-acts button')].find(b => /新增事項|編輯規則/.test(b.textContent || '')) || null;
  const r = anchor ? anchor.getBoundingClientRect() : { left: 200, right: 600, top: 120, bottom: 150 };
  const vw = window.innerWidth || 1200, vh = window.innerHeight || 800, w = Math.min(320, vw - 24), h = pop.offsetHeight || 380;
  pop.style.width = w + 'px';
  fbFixAt(pop, Math.max(12, Math.min(r.right - w, vw - w - 12)), r.bottom + 4 + h > vh - 12 ? Math.max(12, r.top - h - 4) : r.bottom + 4);
  pop.setAttribute('data-fb-anchor', anchor && anchor.getAttribute ? anchor.getAttribute('data-ssot-key') || 'button' : 'none');
}
/** 「編輯規則」：這一列的規則在最上面，下面是所有規則（停用的也列）＋新增事項。 */
function fbRuleMenu() {
  const btn = [...root.querySelectorAll('[data-fr-page] .fr-acts button')].find(b => /編輯規則/.test(b.textContent || ''));
  const rows = typeof frRows === 'function' ? frRows() : [];
  const cur = rows.find(x => x.key === S.fr.sel);
  const list = frRules(true);
  const item = (r, lead) => `<button type="button" role="menuitem" class="fb-rule fr-rule${r.active === false ? ' off' : ''}" data-fb-rule="${esc(r.id)}" ${lead ? 'data-fb-first' : ''} ${bind('click', () => { fbPopClose(); S.fr.insp = ''; frEditRule(r.id); })}><span>${esc(String(r.t).replace(/\s*[（(]?\{期\}[）)]?\s*/, ' ').trim())}</span><small>${esc(frRuleText(r))} · ${esc(FR_HOW[r.how].label)}${r.active === false ? ' · 已停用' : ''}</small></button>`;
  fbPopOpen(btn, `<div class="fb-menu fb-rules" role="menu">${cur ? `<div class="fb-pop-h">這一列</div>${item(cur.rule, true)}<div class="fb-pop-h">所有規則 · ${list.length}</div>` : `<div class="fb-pop-h">所有規則 · ${list.length}</div>`}${list.map((r, i) => item(r, !cur && !i)).join('')}<button type="button" class="fb-add" ${bind('click', () => { fbPopClose(); S.fr.insp = ''; frEditRule(''); })}>${svg('plus', 12)} 新增事項</button></div>`, 300);
  S.fr.insp = '';
}
/* 規則名稱不帶期間：{期} 換空字串會留下空括號（F-01 文案）。 */
const fbBaseRuleEditor = frRuleEditor;
frRuleEditor = function () {
  return fbBaseRuleEditor().replace(/<h4>([^<]*)/, (m0, t) => '<h4>' + t.replace(/\s*[（(]\s*[）)]\s*/g, ' ').replace(/\s{2,}/g, ' ').trim());
};
/* F-02：檢查器頂端「檢查器｜AI」。財務節奏的事項還不是 AI 物件（finRuns 在登錄表是「還沒接」），
   AI 這一段說清楚、給月結助理（金流助理、不釘對話）的入口；成員根本看不到節奏面。 */
const fbBaseFrInsp = frInspector;
frInspector = function (x) {
  const seg = fbSeg('frSide', [['insp', '檢查器'], ['ai', svg('sparkles', 12) + ' AI']], '右側面板');
  if (S.fb.frSide !== 'ai') return fbBaseFrInsp(x).replace(/(<aside[^>]*>)/, '$1' + seg);
  const m = x.rule.freq === 'weekly' ? TODAY.slice(0, 7) : frEndMonth(x.rule.freq, x.period);
  return `<aside class="ssot-insp fr-insp" aria-label="檢查器" data-fr-insp="${esc(x.key)}">${seg}<h4>${esc(x.title)}</h4>
    <div class="aii"><div class="aii-note" data-aii-state="${isOwner() ? 'fin-owner' : 'finance'}">${svg('lock', 12)} ${isOwner() ? '金流的事用金流助理問；金流對話不釘在物件上、也不能分享。' : '金流資料只有負責人能問 AI。'}</div>
    ${isOwner() ? `<div class="fr-row"><button class="btn sm pri" type="button" ${bind('click', () => frGoClose(m))}>${svg('sparkles', 12)} 開 ${esc(cfMonthLabel(m))} 月結助理</button></div>` : ''}</div></aside>`;
};

/* ==================================================================
   三、F-06 成員收件匣：寬螢幕左照片右欄位、進度點、Enter／Esc、我最近送出的
   ================================================================== */
const fbBaseCardBody = fcCardBody;
fcCardBody = function () {
  let html = fbBaseCardBody();
  // 清空時（成績單）也一樣：「最近送出」換成底部表格（F-06 ④），不重複列兩次。
  if (!/data-fc-card=/.test(html)) return /data-fc-cleared/.test(html) && !fcNarrow() ? html.replace(cfQuiet(), '') + fbSentTable() : html;
  const keys = fcCardKeys(), i = fcCardCur(keys), n = keys.length;
  const dots = `<span class="fb-dots" aria-hidden="true">${keys.slice(0, 12).map((k, j) => `<i class="${j < i ? 'done' : j === i ? 'now' : ''}"></i>`).join('')}</span>`;
  html = html.replace(/<div class="fc-sheet fc-card"/, `<div class="fc-sheet fc-card${fcNarrow() ? '' : ' fb-wide'}" ${bind('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    fcCardMove(-1);
  })}`);
  html = html.replace(/<h3>(\d+) \/ (\d+)<\/h3>/, (m0, a, b) => `<div class="ssot-cap">收單 · 只有你自己的單</div><h3 class="fb-cardn"><span class="fb-cardn-t">第 ${a} 張 / 共 ${b} 張</span>${dots}</h3><span class="fb-sr">${a} / ${b}</span>`);
  html = html.replace(/<div class="fc-foot">/, `<div class="fb-keys"><kbd>Enter</kbd> 確認並下一張 <kbd>Esc</kbd> 回上一題</div><div class="fc-foot">`);
  return html + (fcNarrow() ? '' : fbSentTable());
};
/** 送出的單在哪一步（給成員看自己的錢）。 */
function fbReimbStage(r) {
  if (!r) return { label: '已送出', tone: 'muted' };
  if (r.st === '待送') return r.steps && r.steps.returned ? { label: '退回補件', tone: 'danger' } : { label: '待送出', tone: 'muted' };
  if (r.st === '已送') return { label: '等' + fbGiven('yz') + '核准', tone: 'pri' };
  if (r.st === '已核') return { label: '已核准 · 待付款', tone: 'warn' };
  return { label: '已付款', tone: 'ok' };
}
function fbStepsTip(r) {
  if (!r) return '';
  const s = r.steps || {};
  return RSTEPS.map((k, j) => {
    const at = j === 1 ? s.sent : j === 2 ? s.approved : j === 3 ? s.paid : null;
    return k + (at ? ' · ' + at.at : RSTEPS.indexOf(r.st) >= j ? ' ✓' : '');
  }).join(' → ');
}
function fbSentTable() {
  const sent = cfSentList().slice(0, 8);
  if (!sent.length) return '';
  return `<div class="fb-sent" data-fb-sent><div class="ssot-cap">我最近送出的 · 只看得到自己的</div><table class="fb-mini"><thead><tr><th>日期</th><th>項目</th><th class="num">金額</th><th>進度</th><th class="num"></th></tr></thead><tbody>${sent.map(x => {
    const r = cfReimbOf(x);
    const st = x.st === 'posted' && !(r && r.st === '已付') ? { label: '已入帳', tone: 'pri' } : fbReimbStage(r);
    const paid = r && r.st === '已付' && r.steps && r.steps.paid ? fbMd(r.steps.paid.at) : '';
    const days = fbDays((r && r.steps && r.steps.sent && r.steps.sent.at) || x.d);
    return `<tr><td>${esc(fbDay(x.d))}</td><td>${esc(x.t)}</td><td class="num">${x.amt != null ? nt(x.amt) : '—'}</td><td><span class="ssot-st ${st.tone}" title="${esc(fbStepsTip(r))}">${esc(st.label)}</span></td><td class="num ssot-dim">${paid || (days != null ? days + ' 天' : '')}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}
/* 收件匣「其他成員」唯讀分頁（第 26l 輪 · Owner #92；AUT-011 §3）：只有負責人替這位成員打開「看其他成員的收據與收件」
   （store.viewerPeer 有 receipts）才出現；列的是伺服器標 peer 的收件（交件人只給顯示名稱、作者欄清空），只能看、不能改。
   沒權限時伺服器根本不送這些列，分頁也不畫。 */
const fbPeerOn = () => !isOwner() && Array.isArray(DB.viewerPeer) && DB.viewerPeer.includes('receipts');
const fbPeerRows = () => (DB.intake || []).filter(x => x && x.peer && x.st !== 'discarded').sort((a, b) => (b.at || 0) - (a.at || 0));
const FB_PEER_ST = { draft: '待補', posted: '已入帳' };
function fbPeerSeg() {
  const on = !!S.fc.peer, n = fbPeerRows().length;
  const seg = (peer, label) => `<button type="button" class="${on === peer ? 'on' : ''}" aria-pressed="${on === peer}" data-fb-peer-tab="${peer ? 'peer' : 'mine'}" ${bind('click', () => { S.fc.peer = peer; S.fc.sheet = ''; render(); })}>${label}</button>`;
  return `<span class="cf-seg fb-peer-seg" role="group" aria-label="誰的收件">${seg(false, '我的')}${seg(true, '其他成員' + (n ? ' ' + n : ''))}</span>`;
}
function fbPeerTable() {
  const rows = fbPeerRows();
  if (!rows.length) return '<div class="fb-peer-empty" data-fb-peer-empty>其他成員還沒有交件。</div>';
  return `<table class="fb-mini fb-peer" data-fb-peer><thead><tr><th>日期</th><th>項目</th><th>交件人</th><th class="num">金額</th><th>狀態</th><th></th></tr></thead><tbody>${rows.map(x => `<tr data-fb-peer-row="${esc(x.id)}"><td>${esc(fbDay(x.d) || '—')}</td><td>${esc(x.t || '（未命名）')}</td><td>${esc(x.peerName || '其他成員')}</td><td class="num">${x.amt != null ? nt(x.amt) : '—'}</td><td><span class="ssot-st muted">${esc(FB_PEER_ST[x.st] || '已送出')}</span></td><td class="num">${x.file ? `<button type="button" class="btn sm" ${bind('click', () => cfOpenIntakeFile(x.id))}>${svg('eye', 12)} 收據</button>` : ''}</td></tr>`).join('')}</tbody></table>`;
}
const fbBaseInboxBar = cfInboxBar;
cfInboxBar = function () {
  if (!fbPeerOn()) { S.fc.peer = false; return fbBaseInboxBar(); }
  if (S.fc.peer) return `<div class="cf-deck-h"><span class="cf-deck-t">其他成員的收件</span><span class="ssot-st muted" data-fb-readonly>${svg('lock', 11)} 唯讀</span><span class="sp"></span>${fbPeerSeg()}</div>`;
  return fbBaseInboxBar().replace('<span class="sp"></span>', '<span class="sp"></span>' + fbPeerSeg());
};
/* 手機（375）的收件匣是「拍照首頁」，沒有標題列；被打開權限的成員在「我的收單」上方也看得到同一組切換（與 820 一致）。 */
const fbBaseFcHome = fcHome;
fcHome = function () {
  const html = fbBaseFcHome();
  if (!fbPeerOn()) return html;
  return html.replace('<div class="fc-sec-h">我的收單', `<div class="fc-sec-h fb-peer-home" data-fb-peer-home>${fbPeerSeg()}</div><div class="fc-sec-h">我的收單`);
};
const fbBaseInboxView = cfInboxView;
cfInboxView = function () {
  if (fbPeerOn() && S.fc.peer) return cfDeck(cfInboxBar(), fbPeerTable());
  return fbBaseInboxView();
};

/* 退回補件的原因：成員在卡片（與清單的檢查器）最上面看到。 */
const fbBaseFields = fcFields;
fcFields = function (x, onEnter) {
  const r = x && x.reimb ? DB.reimb.find(y => y.id === x.reimb) : null;
  const back = r && r.st === '待送' && r.steps && r.steps.returned;
  return (back ? `<div class="fb-back" role="note" data-fb-back>${svg('undo', 12)} 退回補件 · ${esc(person(back.by))}：${esc(back.why)}</div>` : '') + fbBaseFields(x, onEnter);
};

/* ==================================================================
   四、F-07 報帳進度（負責人）；成員照舊是自己的狀態軸
   ================================================================== */
const fbBaseMine = cfMineView;
const FB_R_FILTERS = [['move', '在途', r => r.st !== '已付'], ['appr', '等核准', r => r.st === '已送'], ['pay', '待付款', r => r.st === '已核'], ['paid', '已付款', r => r.st === '已付'], ['all', '全部', () => true]];
function fbReimbStuck(r) {
  if (r.st === '已送') return { label: '等你核准', tone: 'pri' };
  if (r.st === '已核') return { label: r.who === DB.me ? '自己 · 待付款' : '待付款', tone: 'warn' };
  if (r.st === '已付') return { label: '已付款' + (r.steps && r.steps.paid ? ' ' + fbMd(r.steps.paid.at) : ''), tone: 'ok' };
  return r.steps && r.steps.returned ? { label: '退回補件', tone: 'danger' } : { label: '待' + person(r.who) + '送出', tone: 'muted' };
}
function fbReimbSince(r) {
  const s = r.steps || {};
  const at = r.st === '已送' ? s.sent : r.st === '已核' ? s.approved : r.st === '待送' ? s.returned : null;
  return r.st === '已付' ? null : fbDays((at && at.at) || r.d);
}
const fbIntakeOf = r => DB.intake.find(x => x.reimb === r.id) || null;
function fbTrack(r) {
  const i = RSTEPS.indexOf(r.st);
  return `<span class="fb-track" title="${esc(fbStepsTip(r))}">${RSTEPS.map((s, j) => `<i class="${j <= i ? 'done' : j === i + 1 ? 'now' : ''}" title="${esc(s)}"></i>`).join('')}</span>`;
}
cfMineView = function () {
  if (!isOwner()) return fbBaseMine();
  const all = DB.reimb.slice();
  const people = [...new Set(all.map(r => r.who))];
  if (S.fb.rWho && !people.includes(S.fb.rWho)) S.fb.rWho = '';
  const f = FB_R_FILTERS.find(x => x[0] === S.fb.rF) || FB_R_FILTERS[0];
  const rows = all.filter(f[2]).filter(r => !S.fb.rWho || r.who === S.fb.rWho);
  const owe = all.filter(r => r.who !== DB.me && r.st !== '已付');
  const oweSum = owe.reduce((a, r) => a + (Number(r.amt) || 0), 0);
  S.fb.rPick = S.fb.rPick.filter(id => all.some(r => r.id === id && r.st === '已核'));
  const sel = all.find(r => r.id === S.fb.rSel) || null;
  const filters = ssotFilters({
    id: 'fbReimb',
    chips: FB_R_FILTERS.map(([k, nm, fn]) => ({ label: nm, count: k === 'all' || k === 'paid' ? null : all.filter(fn).length || null, on: S.fb.rF === k, onClick: () => { S.fb.rF = k; render(); } })),
    drops: [{ label: '交件人', value: S.fb.rWho, valueLabel: S.fb.rWho ? person(S.fb.rWho) : '', options: [{ v: '', label: '全部' }, ...people.map(k => ({ v: k, label: person(k) }))], onPick: v => { S.fb.rWho = v; render(); } }]
  });
  const pickN = S.fb.rPick.length;
  const table = S.fb.rView === 'board' ? fbReimbBoard(rows) : `<div class="ssot-tbl-wrap"><table class="ssot-tbl fb-rtbl" data-fb-reimb><thead><tr><th class="ssot-h-pick"></th><th>項目</th><th>交件</th><th class="num">金額</th><th>進度</th><th>卡在</th><th class="num">天</th></tr></thead><tbody>${rows.map(r => {
    const can = r.st === '已核';
    const st = fbReimbStuck(r), days = fbReimbSince(r);
    return `<tr class="ssot-r${r.id === S.fb.rSel ? ' on' : ''}${S.fb.rPick.includes(r.id) ? ' picked' : ''}" data-fb-r="${esc(r.id)}" ${bind('click', event => { if (event.target.closest('input,button')) return; S.fb.rSel = r.id; render(); })}>
      <td class="ssot-d-pick">${can ? `<input type="checkbox" class="ssot-pick" aria-label="選取：${esc(r.t)}" ${S.fb.rPick.includes(r.id) ? 'checked' : ''} ${bind('click', (event, el) => { event.stopPropagation(); S.fb.rPick = el.checked ? [...S.fb.rPick, r.id] : S.fb.rPick.filter(x => x !== r.id); render(); })}>` : ''}</td>
      <td>${esc(r.t)}</td><td><span class="ssot-who">${typeof av === 'function' ? av(r.who) : ''}${esc(person(r.who))}</span></td>
      <td class="num ssot-money">${nt(r.amt)}</td><td>${fbTrack(r)}</td>
      <td><span class="ssot-st ${st.tone}">${esc(st.label)}</span></td><td class="num ssot-dim">${days == null ? '—' : days}</td></tr>`;
  }).join('') || `<tr><td colspan="7"><div class="ssot-empty">這個篩選底下沒有報帳</div></td></tr>`}</tbody></table></div>`;
  const bulk = pickN ? `<div class="fb-bulk" data-fb-bulk><span>已選 ${pickN} 筆待付款</span><span class="sp"></span><button class="btn sm" type="button" ${bind('click', () => { S.fb.rPick = []; render(); })}>取消</button><button class="btn sm pri" type="button" ${bind('click', () => fbMarkPaid(S.fb.rPick.slice()))}>${svg('check', 12)} 標記已付（${pickN} 筆）</button></div>` : '';
  const head = `<div class="om-head"><div><div class="ssot-cap">收單 · 報帳（代墊）</div><h3 class="om-title">${owe.length ? `還沒付清 ${owe.length} 筆，共 ${nt(oweSum)}` : '代墊都付清了'}</h3></div><div class="fb-acts">${fbSeg('rView', [['table', '表格'], ['board', '看板']])}</div></div>`;
  return `<div class="ssot-split fb-page${sel ? ' open' : ''}" data-fb-page="reimb"><div class="ssot-main">${head}${filters}${table}${bulk}</div>${sel ? fbReimbInsp(sel) : ''}</div>`;
};
function fbReimbBoard(rows) {
  return `<div class="fb-board">${RSTEPS.map(s => `<div class="fb-col"><div class="fb-col-h">${esc(s)} <em>${rows.filter(r => r.st === s).length}</em></div>${rows.filter(r => r.st === s).map(r => `<button type="button" class="fb-card${r.id === S.fb.rSel ? ' on' : ''}" ${bind('click', () => { S.fb.rSel = r.id; render(); })}><b>${esc(r.t)}</b><span>${esc(person(r.who))} · ${nt(r.amt)}</span></button>`).join('')}</div>`).join('')}</div>`;
}
function fbReimbInsp(r) {
  const x = fbIntakeOf(r);
  const s = r.steps || {};
  const i = RSTEPS.indexOf(r.st);
  const who = person(r.who);
  const lines = [
    ['待送', s.sent ? `${fbMd(s.sent.at)} ${s.sent.at.slice(11)} · ${who} 拍照交件` : `${fbMd(r.d)} · ${who} 交件`],
    ['已送', s.sent ? `${fbMd(s.sent.at)} ${s.sent.at.slice(11)} · ${s.returned && r.st !== '待送' ? '退回補件後重送' : '送出'}，通知${person('yz')}` : r.st === '待送' ? (s.returned ? `退回補件：${s.returned.why}` : '還沒送出') : '已送出'],
    ['已核', s.approved ? `${fbMd(s.approved.at)} · ${person(s.approved.by)} 核准` : r.st === '已送' ? `等你核准 · 已 ${fbReimbSince(r) || 0} 天` : '核准後進待歸帳'],
    ['已付', s.paid ? `${fbMd(s.paid.at)} · ${person(s.paid.by)} 付款` : '核准後出納付款']
  ];
  // 走過的步驟（含目前這一步）是綠的，正在等的「下一步」是藍的（after F-07 ③）。
  const trail = `<div class="fb-trail" data-fb-trail>${lines.map(([k, t], j) => `<div class="fb-tn ${j <= i ? 'done' : j === i + 1 ? 'now' : ''}"><span class="bul">${j <= i ? svg('check', 11) : ''}</span><b>${esc(k)}</b><small>${esc(t)}</small></div>`).join('')}</div>`;
  // 報帳歷程（只追加）：每次送出、退回、重送、核准、付款；退回過就顯示完整金額鏈 400 → 450 → 480
  const FB_ACT = { sent: '送出', returned: '退回補件', approved: '核准', paid: '付款' };
  const hlog = (s.log || []).slice();
  const hist = hlog.some(e => e.act === 'returned') ? `<div class="fb-amthist" data-fb-amthist><div>${svg('undo', 12)} 金額歷程 ${esc(cfAmtChain(r))}</div><ol class="fb-loglist">${hlog.map((e, j) => `<li><span>${esc(fbMd(e.at))}</span><b>${esc(e.act === 'sent' && hlog.slice(0, j).some(y => y.act === 'returned') ? '重送' : FB_ACT[e.act] || e.act)}</b>${typeof e.amt === 'number' ? ` ${nt(e.amt)}` : ''} · ${esc(person(e.by))}${e.why ? `（${esc(e.why)}）` : ''}</li>`).join('')}</ol></div>` : '';
  const shot = x && x.file ? `<button type="button" class="fb-shot" ${bind('click', () => cfOpenIntakeFile(x.id))}>${cfFileTile(x.file, 'fbR-' + r.id)}<span>${esc(x.file.name || '收據')}</span></button>` : `<div class="fb-shot none">${svg('file', 16)}<span>沒有附收據</span></div>`;
  let acts = '';
  if (r.st === '已送') {
    acts = S.fb.rBack === r.id
      ? `<div class="fb-backf"><input type="text" class="om-in" id="fbBackWhy" maxlength="200" placeholder="退回原因（${esc(who)} 會在收件匣看到）" aria-label="退回原因" ${bind('keydown', (event, el) => { if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); fbReturn(r.id, el.value); } })}><div class="fr-row"><button class="btn sm" type="button" ${bind('click', () => { S.fb.rBack = ''; render(); })}>取消</button><button class="btn sm dgr" type="button" ${bind('click', () => fbReturn(r.id, (getById('fbBackWhy') || {}).value || ''))}>退回</button></div></div>`
      : `<div class="fr-row"><button class="btn sm pri" type="button" ${bind('click', () => advReimb(r.id))}>${svg('check', 12)} 核准，進待歸帳</button><button class="btn sm" type="button" ${bind('click', () => { S.fb.rBack = r.id; render(); setTimeout(() => getById('fbBackWhy') && getById('fbBackWhy').focus(), 0); })}>退回補件</button></div><div class="ssot-dim fb-hint">退回要寫原因，${esc(who)} 會在收件匣看到</div>`;
  } else if (r.st === '已核') acts = `<div class="fr-row"><button class="btn sm pri" type="button" ${bind('click', () => fbMarkPaid([r.id]))}>${svg('check', 12)} 標記已付</button></div>`;
  else if (r.st === '待送' && r.who === DB.me) acts = `<div class="fr-row"><button class="btn sm pri" type="button" ${bind('click', () => advReimb(r.id))}>送出</button></div>`;
  const log = (DB.audit || []).filter(a => a.ent === '報帳狀態' && String(a.label || '').startsWith(r.t)).slice(0, 10);
  const body = S.fb.rTab === 'log'
    ? `<div class="fb-log">${[...log.map(a => `<div><span>${esc(String(a.ts).slice(5, 16))}</span><b>${esc(person(a.actor))}</b><em>${esc(a.label)}</em></div>`), ...lines.filter((_, j) => j <= i).map(([k, t]) => `<div><span>${esc(k)}</span><em>${esc(t)}</em></div>`)].join('') || '<div class="ssot-dim">還沒有紀錄</div>'}</div>`
    : `${trail}${hist}${shot}${acts}`;
  return `<aside class="ssot-insp fb-insp" aria-label="報帳檢查器" data-fb-insp="${esc(r.id)}">${fbSeg('rTab', [['insp', '檢查器'], ['log', '紀錄']], '右側面板')}
    <h4>${esc(r.t)}</h4><div class="ssot-dim">${esc(who)} 代墊 · ${nt(r.amt)} · ${esc(cfProjLabel(x && x.p))}</div>${body}</aside>`;
}
function fbMarkPaid(ids) {
  if (!isOwner()) return deny();
  const list = ids.map(id => DB.reimb.find(r => r.id === id)).filter(r => r && r.st === '已核');
  if (!list.length) return;
  const before = list.map(r => ({ st: r.st, steps: r.steps }));
  const at = fbStamp();
  S.fb.rPick = [];
  commit('update', '報帳狀態', list.length === 1 ? list[0].t + ' → 已付' : list.length + ' 筆 → 已付', () => {
    list.forEach(r => { r.st = '已付'; r.steps = { ...(r.steps || {}), paid: { at, by: DB.me, amt: Number(r.amt) || 0 }, log: cfStepLog(r, 'paid', { amt: Number(r.amt) || 0 }) }; });
    return [`標記已付 ${list.length} 筆，共 ${nt(list.reduce((a, r) => a + (Number(r.amt) || 0), 0))}`];
  }, () => list.forEach((r, i) => Object.assign(r, before[i])));
}
function fbReturn(id, why) {
  if (!isOwner()) return deny();
  const r = DB.reimb.find(x => x.id === id);
  const text = String(why || '').trim();
  if (!r || r.st !== '已送') return;
  if (!text) { toast('退回要寫原因'); return; }
  const x = fbIntakeOf(r);
  const before = { st: r.st, steps: r.steps }, xb = x ? { st: x.st } : null;
  S.fb.rBack = '';
  commit('update', '報帳狀態', r.t + ' → 退回補件', () => {
    r.st = '待送';
    r.steps = { ...(r.steps || {}), returned: { at: fbStamp(), by: DB.me, why: text.slice(0, 200), amt: Number(r.amt) || 0 }, log: cfStepLog(r, 'returned', { amt: Number(r.amt) || 0, why: text.slice(0, 200) }) };
    if (x) x.st = 'draft';
    return [`退回給 ${esc(person(r.who))}（退回時金額 ${nt(r.amt)}）：${esc(text.slice(0, 40))}`, '回到對方的收件匣，補好再送'];
  }, () => { Object.assign(r, before); if (x && xb) x.st = xb.st; });
}

/* ==================================================================
   五、F-08 憑證庫
   ================================================================== */
const FB_V_FILTERS = [['all', '全部'], ['miss', '缺憑證'], ['unfiled', '待歸帳'], ['posted', '已入帳'], ['paper', '紙本待寄']];
function fbVaultTiles(m) {
  const txns = DB.txns.filter(t => t.d && t.d.slice(0, 7) === m);
  const mailed = typeof finMailed === 'function' ? finMailed(m) : new Set();
  const tiles = [];
  txns.forEach(t => (t.files || []).forEach((f, i) => tiles.push({
    key: t.id + '-' + i, f, label: t.t, d: t.d, amt: t.amt, kind: (t.v || [])[i] || (t.v || [])[0] || (cfIsPdf(f) ? '發票' : '收據'),
    st: 'posted', paper: (typeof finIsPaper === 'function' && finIsPaper(t) && !mailed.has(t.id)), txn: t.id, open: () => cfOpenTxnFile(t.id, i), by: f.by || '', at: f.at || ''
  })));
  DB.intake.filter(x => x.file && x.st !== 'posted' && x.st !== 'discarded' && (isOwner() || x.who === DB.me) && (!x.d || x.d.slice(0, 7) === m)).forEach(x => tiles.push({
    key: x.id, f: x.file, label: x.t, d: x.d, amt: x.amt == null ? null : -Math.abs(Number(x.amt)), kind: cfIsPdf(x.file) ? '發票' : '收據',
    st: x.st === 'draft' ? 'draft' : 'unfiled', paper: false, intake: x.id, open: () => cfOpenIntakeFile(x.id), by: x.file.by || x.who, at: x.file.at || ''
  }));
  return tiles;
}
function fbVaultMatch(v, f) {
  if (f === 'unfiled') return v.st === 'unfiled' || v.st === 'draft';
  if (f === 'posted') return v.st === 'posted';
  if (f === 'paper') return v.paper;
  return true;
}
cfVaultView = function () {
  const m = cfMonth(), locked = cfLocked(m);
  const all = fbVaultTiles(m);
  const txns = DB.txns.filter(t => t.d && t.d.slice(0, 7) === m);
  // 「只標了種類、沒有檔案」也算缺：記帳士要的是那張紙（functions_kept：合併進缺憑證）。
  const missing = isOwner() ? txns.filter(t => !(t.files || []).length) : [];
  const kinds = [...new Set(all.map(v => v.kind))];
  if (S.fb.vKind && !kinds.includes(S.fb.vKind)) S.fb.vKind = '';
  const q = S.fb.vQ.trim().toLowerCase();
  const shown = S.fb.vF === 'miss' ? [] : all.filter(v => fbVaultMatch(v, S.fb.vF)).filter(v => !S.fb.vKind || v.kind === S.fb.vKind).filter(v => !q || (v.label + ' ' + v.kind).toLowerCase().includes(q));
  const cnt = k => (k === 'miss' ? missing.length : all.filter(v => fbVaultMatch(v, k)).length);
  const filters = ssotFilters({
    id: 'fbVault',
    chips: FB_V_FILTERS.filter(([k]) => isOwner() || (k !== 'miss' && k !== 'paper')).map(([k, nm]) => ({ label: nm, count: cnt(k) || (k === 'all' ? 0 : null), on: S.fb.vF === k, onClick: () => { S.fb.vF = k; render(); } })),
    drops: [{ label: '種類', value: S.fb.vKind, valueLabel: S.fb.vKind, options: [{ v: '', label: '全部' }, ...kinds.map(k => ({ v: k, label: k }))], onPick: v => { S.fb.vKind = v; render(); } }],
    search: { value: S.fb.vQ, placeholder: '搜尋', onInput: v => { S.fb.vQ = v; render(); } }
  });
  const missRows = (S.fb.vF === 'all' || S.fb.vF === 'miss') && missing.length
    ? missing.map(t => `<div class="fb-miss" data-fb-miss="${esc(t.id)}">${svg('file', 13)}<span>缺憑證：${esc(fbMd(t.d))} ${esc(t.t)} ${nt(t.amt)}${t.v.length ? ` <em class="ssot-dim">（只標了${esc(t.v.join('、'))}，沒有檔案）</em>` : ''}</span><span class="sp"></span><button class="btn sm" type="button" ${bind('click', () => cfAttach(t.id))}>${svg('upload', 12)} 上傳</button></div>`).join('')
    : '';
  const sel = all.find(v => v.key === S.fb.vSel) || null;
  const tile = v => `<button type="button" class="fb-vt${v.key === S.fb.vSel ? ' on' : ''}" data-fb-v="${esc(v.key)}" title="${esc((v.amt != null ? nt(v.amt) + ' · ' : '') + (v.d || ''))}" ${bind('click', () => { S.fb.vSel = v.key; render(); })}>
      <span class="fb-vt-img">${cfIsPdf(v.f) ? '<span class="fb-pdf">PDF</span>' : ''}${cfFileTile(v.f, 'fbV-' + v.key)}</span>
      <b>${esc(v.label)} · ${v.paper ? '紙本待寄' : v.st === 'posted' ? esc(fbMd(v.d).replace('/', '–')) : v.st === 'draft' ? '待補' : '待歸帳'}</b></button>`;
  const grid = S.cfVaultMode === 'list'
    ? `<div class="ssot-tbl-wrap"><table class="ssot-tbl fb-vtbl"><thead><tr><th></th><th>檔名</th><th>種類</th><th>日期</th><th class="num">金額</th><th>狀態</th></tr></thead><tbody>${shown.map(v => `<tr class="ssot-r${v.key === S.fb.vSel ? ' on' : ''}" data-fb-v="${esc(v.key)}" data-obj-ty="voucher" data-obj-id="${esc(v.key)}" ${bind('click', () => { S.fb.vSel = v.key; render(); })}><td class="thc">${cfFileTile(v.f, 'fbVl-' + v.key)}</td><td>${esc(v.label)}</td><td>${esc(v.kind)}</td><td>${esc(fbMd(v.d))}</td><td class="num">${v.amt == null ? '—' : nt(v.amt)}</td><td>${v.paper ? '<span class="ssot-st warn">紙本待寄</span>' : v.st === 'posted' ? '<span class="ssot-st ok">已入帳</span>' : '<span class="ssot-st pri">待歸帳</span>'}</td></tr>`).join('')}</tbody></table></div>`
    : `<div class="fb-vault">${shown.map(tile).join('')}<button type="button" class="fb-vt fb-vadd" ${bind('click', () => cfPick(false, cfIngest))}><span class="fb-vt-img">${svg('plus', 18)}</span><b>補上憑證</b></button></div>`;
  const empty = !shown.length && !missRows ? `<div class="ssot-empty">${all.length ? '沒有符合篩選的憑證' : `${cfMonthLabel(m)}還沒有憑證；收件匣交出的收據、帳本補上的發票都會收在這裡`}</div>` : '';
  const head = `<div class="om-head"><div><div class="ssot-cap">${cfPeriodBar()} ${locked ? '' : ''}</div><h3 class="om-title">${isOwner() ? `本月 ${all.length} 份憑證${missing.length ? `，缺 ${missing.length} 份` : ''}` : `我交的憑證 ${all.length} 份`}</h3></div><div class="fb-acts"><span class="ssot-seg fb-seg" role="tablist" aria-label="憑證檢視"><button type="button" class="${S.cfVaultMode !== 'list' ? 'on' : ''}" aria-pressed="${S.cfVaultMode !== 'list'}" ${bind('click', () => cfSetVaultMode('grid'))}>格狀</button><button type="button" class="${S.cfVaultMode === 'list' ? 'on' : ''}" aria-pressed="${S.cfVaultMode === 'list'}" ${bind('click', () => cfSetVaultMode('list'))}>表格</button></span></div></div>`;
  return `<div class="ssot-split fb-page${sel ? ' open' : ''}" data-fb-page="vault" ${bind('dragover', event => event.preventDefault())} ${bind('drop', event => { event.preventDefault(); const f0 = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]; if (f0) cfIngest(f0); })}><div class="ssot-main">${head}${filters}${missRows}${empty}${S.fb.vF === 'miss' ? '' : grid}</div>${sel ? fbVaultPreview(sel) : ''}</div>`;
};
function fbVaultPreview(v) {
  const t = v.txn ? TX(v.txn) : null;
  const m = (v.d || TODAY).slice(0, 7);
  const big = cfIsImage(v.f) && (v.f.objectKey || v.f.data) ? cfHoldImg(v.f, 'fbVp-' + v.key, 'fb-vbig') : `<div class="fb-vnone">${svg('file', 26)}<span>${esc(v.f.name || '檔案')}</span></div>`;
  const kv = (l, h) => `<dt>${esc(l)}</dt><dd>${h}</dd>`;
  const rel = S.fb.vTab === 'rel';
  const relHtml = `<dl class="ssot-kv">${t ? kv('對到交易', `<button class="fr-link" type="button" ${bind('click', () => fbOpenTxn(t.id))}>${svg('link', 11)} ${esc(fbMd(t.d))} ${esc(t.t)} ${nt(t.amt)}</button>`) : v.intake ? kv('來源', `收件 ${esc(v.intake)} · ${v.st === 'draft' ? '待補' : '待歸帳'}`) : ''}${t && t.p ? kv('專案', esc(cfProjLabel(t.p))) : ''}${kv('月份', esc(Number(m.slice(5)) + ' 月 · ' + (cfLocked(m) ? '已結帳' : '未結帳')))}</dl>`;
  return `<aside class="ssot-insp fb-insp" aria-label="憑證預覽" data-fb-vprev="${esc(v.key)}">${fbSeg('vTab', [['pre', '預覽'], ['rel', '關聯']], '右側面板')}
    ${rel ? relHtml : `<button type="button" class="fb-vframe" title="放大看" ${bind('click', () => v.open())}>${big}</button>
    <h4>${esc(v.f.name || v.label)}</h4>
    <dl class="ssot-kv">${kv('上傳', esc([fbMd((v.at || '').slice(0, 10)), v.by ? person(v.by) : ''].filter(Boolean).join(' · ') || '—'))}${kv('種類', `<span class="ssot-tag">${esc(v.kind)}</span>`)}${t ? kv('對到交易', `<button class="fr-link" type="button" ${bind('click', () => fbOpenTxn(t.id))}>${svg('link', 11)} ${esc(fbMd(t.d))} ${esc(t.t)} ${nt(t.amt)}</button>`) : ''}${kv('月份', esc(Number(m.slice(5)) + ' 月 · ' + (cfLocked(m) ? '已結帳' : '未結帳')))}${v.f.bytes ? kv('大小', esc(Math.round(v.f.bytes / 1024) + ' KB')) : ''}</dl>
    <div class="fr-row">${t && isOwner() ? `<button class="btn sm" type="button" ${bind('click', () => fbOpenTxn(t.id))}>看這筆交易</button>` : ''}<button class="btn sm" type="button" ${bind('click', () => { S.cfViewing = v.f; cfDownloadViewing(); })}>${svg('download', 12)} 下載原檔</button></div>`}
  </aside>`;
}
/** 從別處跳到帳本的某一列並打開檢查器（期間跟著那一筆）。 */
function fbOpenTxn(id) {
  const t = TX(id);
  if (!t) return;
  S.cfMonth = t.d.slice(0, 7);
  S.selTxn = id;
  S.fb.tTab = 'insp';
  S.fb.lF = 'all';
  cfGo('ledger');
}

/* ==================================================================
   六～九、帳本（F-09）＋交易檢查器（F-10）＋貼上預覽（F-11）＋待歸帳（F-12）
   ================================================================== */
const FB_L_FILTERS = [
  ['all', '全部', () => true],
  ['unfiled', '待歸帳', () => false],
  ['unrec', '未勾稽', t => !cfMatched(t)],
  ['novch', '缺憑證', t => !(t.files || []).length && !t.v.length],
  ['income', '收入', t => t.amt > 0],
  ['expense', '支出', t => t.amt < 0],
  ['pass', '代收付', t => !!t.pass]
];
const fbBaseLedger = cfLedgerView;
/* 原型的 enhanceLedger 假設帳本包在 .panel 裡、表頭再加「表格操作」——新版的篩選、排序、貼上、批次都在表頭與標題列，
   這張表不需要它（固定列號已經是第一欄）。 */
const fbBaseEnhanceLedger = enhanceLedger;
enhanceLedger = function () {
  if (root.querySelector('table[data-fb-ledger]')) return;
  return fbBaseEnhanceLedger();
};
function fbLedgerRows(m) {
  const f = FB_L_FILTERS.find(x => x[0] === S.fb.lF) || FB_L_FILTERS[0];
  const q = S.fb.lQ.trim().toLowerCase();
  let rows = DB.txns.filter(t => t.d && t.d.slice(0, 7) === m).filter(f[2])
    .filter(t => !S.fb.lProj || (S.fb.lProj === '公司層級' ? !String(t.p || '').startsWith('PRJ') : t.p === S.fb.lProj))
    .filter(t => !S.fb.lCat || t.cat === S.fb.lCat)
    .filter(t => !q || (t.t + ' ' + t.cat + ' ' + cfProjLabel(t.p)).toLowerCase().includes(q));
  const s = S.fb.lSort;
  rows = rows.sort((a, b) => (s && s.k === 'amt' ? (a.amt - b.amt) * (s.dir === 'asc' ? 1 : -1) : s && s.k === 'd' && s.dir === 'asc' ? (a.d < b.d ? -1 : a.d > b.d ? 1 : 0) : (a.d < b.d ? 1 : a.d > b.d ? -1 : (b.ledgerRow || 0) - (a.ledgerRow || 0))));
  return rows;
}
const FB_COLS = ['#', '日期', '摘要', '專案', '類別', '金額', '代收付', '憑證', '狀態', ''];
function fbSortTh(k, label, cls) {
  const s = S.fb.lSort, on = s && s.k === k;
  return `<th class="${cls || ''}"${on ? ` aria-sort="${s.dir === 'asc' ? 'ascending' : 'descending'}"` : ''}><button type="button" class="ssot-sort${on ? ' on' : ''}" aria-label="依${esc(label)}排序" ${bind('click', () => { S.fb.lSort = on ? (s.dir === 'desc' ? { k, dir: 'asc' } : null) : { k, dir: 'desc' }; render(); })}>${esc(label)}${on ? svg(s.dir === 'asc' ? 'chevronUp' : 'chevronDown', 11) : ''}</button></th>`;
}
function fbAmtCell(t) {
  const matched = cfMatched(t), locked = cfTxLocked(t);
  if (matched || locked) {
    const why = locked ? `⑤ ${cfMonthLabel(t.d.slice(0, 7))}已結帳，金額唯讀；要改到「月結」解鎖並寫原因` : '④ 已和銀行勾稽，金額鎖定；要改先到「勾稽」解除勾稽';
    return `<span class="fb-lockamt${t.amt > 0 && !t.pass ? ' pos' : ''}${t.pass ? ' pass' : ''}" tabindex="0" title="${esc(why)}" data-fb-lock="${locked ? 'closed' : 'matched'}">${locked ? svg('lock', 11) : ''}${nt(t.amt)}<span class="fb-tip" role="tooltip">${esc(why)}</span></span>`;
  }
  return tcCell({ kind: 'txn', id: t.id, k: 'amt', type: 'num', lb: '金額', val: t.formula != null ? t.formula : t.amt, text: nt(t.amt), cls: t.pass ? 'fb-pass' : t.amt > 0 ? 'fb-pos' : '' });
}
function fbLedgerRow(t) {
  const c = (k, o) => tcCell(Object.assign({ kind: 'txn', id: t.id, k }, o));
  const locked = cfTxLocked(t);
  const files = (t.files || []).length;
  const pick = !locked;
  const picked = S.fb.lPick.includes(t.id);
  return `<tr data-tx="${esc(t.id)}" data-obj-ty="txn" data-obj-id="${esc(t.id)}" class="fb-lr${S.selTxn === t.id ? ' sel on' : ''}${picked ? ' picked' : ''}${locked ? ' locked' : ''}" ${bind('click', event => { if (event.target.closest('button,input,select,a,label')) return; fbSelTxn(t.id); })}>
    <td class="ssot-d-pick">${pick ? `<input type="checkbox" class="ssot-pick" aria-label="選取：${esc(t.t)}" ${picked ? 'checked' : ''} ${bind('click', (event, el) => { event.stopPropagation(); S.fb.lPick = el.checked ? [...S.fb.lPick, t.id] : S.fb.lPick.filter(x => x !== t.id); render(); })}>` : `<span class="fb-nopick" title="${esc(cfMonthLabel(t.d.slice(0, 7)))}已結帳，不能批次改">${svg('lock', 11)}</span>`}</td>
    <td class="fb-rn">${esc(String(t.ledgerRow || ''))}</td>
    <td>${c('d', { type: 'date', lb: '日期', val: t.d, text: fbDay(t.d) })}</td>
    <td class="k">${c('t', { type: 'text', lb: '摘要', val: t.t })}</td>
    <td>${c('p', { type: 'select', lb: '專案', val: t.p, text: fbProjChip(t.p), html: true, opts: cfProjOptions().map(o => [o, cfProjLabel(o)]) })}</td>
    <td>${c('cat', { type: 'select', lb: '類別', val: t.cat, opts: CATS.map(k => [k, k]) })}</td>
    <td class="num">${fbAmtCell(t)}</td>
    <td>${c('pass', { type: 'toggle', lb: '代收付', val: t.pass, text: t.pass ? '<span class="ssot-st warn">是</span>' : '—', html: true })}</td>
    <td>${files ? `<span class="fb-vn">${files}</span>` : t.v.length ? `<span class="fb-vn" title="只標了種類：${esc(t.v.join('、'))}">${t.v.length}</span>` : '<span class="fb-vn miss">缺</span>'}</td>
    <td>${cfStage(t).replace(/chip c-n/, 'chip c-n fb-st5').replace(/chip c-t/, 'chip c-t fb-st4').replace(/chip c-p/, 'chip c-p fb-st3')}</td>
    <td class="fb-more">${typeof uaRowActsHtml === 'function' ? '' : `<button type="button" class="miniact" aria-label="更多：${esc(t.t)}" ${bind('click', (event, el) => { event.stopPropagation(); fbMenu(el, [
      { label: '上傳憑證', ic: 'paperclip', run: () => cfAttach(t.id) },
      { label: locked ? '加註' : '編輯（完整欄位）', ic: 'pen', run: () => { if (locked) { fbSelTxn(t.id); } else formTxn(t.id); } },
      ...(locked || cfMatched(t) ? [] : [{ label: '刪除', ic: 'trash', danger: true, run: () => delTxn(t.id) }])
    ]); })}>${svg('chevronDown', 13)}</button>`}</td></tr>`;
}
/* 已勾稽的交易不能直接刪（伺服器同樣擋）：刪掉再重建同一個代號就繞過了金額鎖。 */
const fbBaseDelTxn = delTxn;
delTxn = function (id) {
  if (DB.bank.some(b => b.m === id)) return toast('已和銀行勾稽：先到檢查器的「勾稽」解除，才能刪除');
  return fbBaseDelTxn(id);
};
function fbSelTxn(id) {
  S.selTxn = S.selTxn === id && S.fb.selOpen ? '' : id;
  S.fb.selOpen = !!S.selTxn;
  S.fb.fSel = '';
  S.fb.unAsk = '';
  render();
}
/* ---------- F-12 待歸帳：最上面一組 ---------- */
function fbFilingRow(x) {
  const dr = cfFilingDraft(x.id);
  if (!dr) return '';
  const c = (k, o) => tcCell(Object.assign({ kind: 'filing', id: dr.id, k }, o));
  const sug = fbSuggestCat(dr.t, dr.d);
  const on = S.fb.fSel === x.id;
  const catBtn = `<button type="button" class="${dr.cat ? 'tc-v tc-pick' : 'cf-gap'}${!dr.cat && sug ? ' fb-hassug' : ''}" aria-label="歸帳預覽 · 類別" data-fb-catbtn="${esc(x.id)}" ${bind('click', (event, el) => { event.stopPropagation(); fbCatPop(el, { current: dr.cat, suggest: sug, onPick: v => { cfDraftSet(x.id, 'cat', v); render(); } }); })}>${dr.cat ? esc(dr.cat) : svg('plus', 11) + ' 類別'}</button>`;
  return `<tr class="cf-fil fb-fil${on ? ' on' : ''}" data-fb-fil="${esc(x.id)}" ${bind('click', event => { if (event.target.closest('button,input,select')) return; S.fb.fSel = on ? '' : x.id; S.selTxn = ''; render(); })}>
    <td class="ssot-d-pick"></td><td class="fb-rn fb-new">新</td>
    <td>${c('d', { type: 'date', lb: '日期', val: dr.d, text: fbDay(dr.d) })}</td>
    <td class="k">${c('t', { type: 'text', lb: '摘要', val: dr.t })}</td>
    <td>${c('p', { type: 'select', lb: '專案', val: dr.p, text: fbProjChip(dr.p), html: true, gap: '歸屬', opts: cfProjOptions().map(o => [o, cfProjLabel(o)]) })}</td>
    <td>${catBtn}</td>
    <td class="num">${c('amt', { type: 'num', lb: '金額', val: dr.amt, text: nt(dr.amt) })}</td>
    <td>${c('pass', { type: 'toggle', lb: '代收付', val: dr.pass, text: dr.pass ? '<span class="ssot-st warn">是</span>' : '—', html: true })}</td>
    <td>${x.file ? '<span class="fb-vn">1</span>' : '<span class="fb-vn miss">缺</span>'}</td>
    <td><span class="ssot-st warn fb-prev" tabindex="0" title="預覽：還沒寫進帳本，按「確認入帳」才入帳">預覽<span class="fb-tip" role="tooltip">還沒寫進帳本；補齊琥珀色格子、按「確認入帳」才入帳</span></span></td>
    <td></td></tr>`;
}
function fbFilingReady(id) { const dr = cfFilingDraft(id); return !!(dr && dr.p && dr.cat && !cfLocked(dr.d.slice(0, 7))); }
function fbFileMany(ids) {
  const ok = ids.filter(fbFilingReady);
  const miss = ids.length - ok.length;
  if (!ok.length) { toast(miss ? `還有 ${miss} 筆缺類別或歸屬（或落在已結帳月份）` : '沒有可以入帳的'); return; }
  ok.forEach(id => cfFileConfirm(id));
  if (miss) toast(`已入帳 ${ok.length} 筆；還有 ${miss} 筆缺類別或歸屬`);
}
function fbFilingSide(x) {
  const r = cfReimbOf(x);
  const dr = cfFilingDraft(x.id);
  const s = (r && r.steps) || {};
  const kv = (l, h) => `<dt>${esc(l)}</dt><dd>${h}</dd>`;
  const m = dr.d.slice(0, 7);
  const vch = x.file ? `<button type="button" class="fb-vframe" ${bind('click', () => cfOpenIntakeFile(x.id))}>${cfIsImage(x.file) && (x.file.objectKey || x.file.data) ? cfHoldImg(x.file, 'fbF-' + x.id, 'fb-vbig') : `<div class="fb-vnone">${svg('file', 26)}<span>${esc(x.file.name || '收據')}</span></div>`}</button>` : `<div class="fb-vnone">${svg('file', 22)}<span>這一筆沒有附收據</span></div>`;
  const src = `<dl class="ssot-kv">${kv('來源', `收件 ${esc(x.id)} · ${esc(person(x.who))}${x.reimb ? ' 代墊' : ' 交件'}`)}${s.approved ? kv('核准', esc(fbMd(s.approved.at) + ' · ' + person(s.approved.by))) : r && r.st === '已核' ? kv('核准', '已核准') : ''}${r ? kv('報帳', `<span class="ssot-st ${r.st === '已付' ? 'ok' : 'warn'}">${r.st === '已付' ? '已付款' : r.st === '已核' ? '已核 · 待付款' : esc(r.st)}</span>`) : ''}${kv('月份', esc(Number(m.slice(5)) + ' 月 · ' + (cfLocked(m) ? '已結帳' : '未結帳')))}</dl>`;
  return `<aside class="ssot-insp fb-insp" aria-label="待歸帳" data-fb-fside="${esc(x.id)}">${fbSeg('fTab', [['vch', '憑證'], ['src', '來源']], '右側面板')}${S.fb.fTab === 'src' ? src : vch + src}</aside>`;
}

cfLedgerView = function () {
  if (!isOwner()) return fbBaseLedger();
  if (S.fb.paste && S.fb.paste.rows) return fbPasteView();
  const m = cfMonth(), locked = cfLocked(m);
  const monthRows = DB.txns.filter(t => t.d && t.d.slice(0, 7) === m);
  const rows = S.fb.lF === 'unfiled' ? [] : fbLedgerRows(m);
  const unfiled = cfUnfiled();
  // 歸帳預覽的日期可能落在別的月份（改日期會切期間）：只放在它所在月份的帳本上面。
  const fil = unfiled.filter(x => (cfFilingDraft(x.id).d || '').slice(0, 7) === m || S.fb.lF === 'unfiled');
  const sum = monthRows.filter(t => !t.pass).reduce((a, t) => a + t.amt, 0);
  const per = cfPeriod(m);
  const lockAt = per && per.log && per.log.length ? per.log.filter(l => l.action === 'close').map(l => l.at).pop() : '';
  const cnt = k => (k === 'unfiled' ? unfiled.length : monthRows.filter((FB_L_FILTERS.find(x => x[0] === k) || FB_L_FILTERS[0])[2]).length);
  const projOpts = [...new Set(monthRows.map(t => (String(t.p || '').startsWith('PRJ') ? t.p : '公司層級')))];
  const filters = ssotFilters({
    id: 'fbLedger',
    chips: FB_L_FILTERS.filter(([k]) => k !== 'unfiled' || unfiled.length).map(([k, nm]) => ({ label: nm, count: ['unfiled', 'unrec', 'novch'].includes(k) ? cnt(k) || null : null, on: S.fb.lF === k, onClick: () => { S.fb.lF = k; render(); } })),
    drops: [
      { label: '專案', value: S.fb.lProj, valueLabel: S.fb.lProj ? fbProjShort(S.fb.lProj) : '', options: [{ v: '', label: '全部' }, ...projOpts.map(p => ({ v: p, label: cfProjLabel(p) }))], onPick: v => { S.fb.lProj = v; render(); } },
      { label: '類別', value: S.fb.lCat, valueLabel: S.fb.lCat, options: [{ v: '', label: '全部' }, ...CATS.map(k => ({ v: k, label: k }))], onPick: v => { S.fb.lCat = v; render(); } }
    ],
    search: { value: S.fb.lQ, placeholder: '搜尋', onInput: v => { S.fb.lQ = v; render(); } }
  });
  const sel = S.selTxn && S.fb.selOpen !== false ? TX(S.selTxn) : null;
  const selShown = sel && sel.d && sel.d.slice(0, 7) === m ? sel : null;
  const fsel = S.fb.fSel ? unfiled.find(x => x.id === S.fb.fSel) : null;
  const fx = selShown ? `<div class="fb-fx" data-fb-fx><span class="fb-fx-ref">${esc('F' + (selShown.ledgerRow || ''))}</span><i>fx</i><code>${esc(selShown.formula != null && String(selShown.formula).startsWith('=') ? String(selShown.formula).replace(/^=\s*/, '= ').replace(/\*/g, ' * ') : '= ' + selShown.amt)}</code><span class="sp"></span><small>公式只算本列（數量 × 單價、加減），不跨列參照</small></div>` : '';
  const span = FB_COLS.length;
  const groupFil = fil.length ? `<tr class="ssot-g fb-g"><td colspan="${span}"><span>待歸帳 · ${fil.length}（核准後的代墊、自己送出的單）</span></td></tr>${fil.map(fbFilingRow).join('')}${rows.length ? `<tr class="ssot-g fb-g"><td colspan="${span}"><span>已入帳</span></td></tr>` : ''}` : '';
  const body = rows.map(fbLedgerRow).join('');
  const add = locked ? '' : fbAddRowHtml(rows);
  const none = !rows.length && !fil.length ? `<tr><td colspan="${span}"><div class="ssot-empty">${monthRows.length ? '沒有符合篩選的交易' : `${cfMonthLabel(m)}還沒有交易：貼上試算表、或在下面新增一列`}</div></td></tr>` : '';
  const head = `<thead><tr><th class="ssot-h-pick"></th><th class="fb-rn">#</th>${fbSortTh('d', '日期')}<th>摘要</th><th>專案</th><th>類別</th>${fbSortTh('amt', '金額', 'num')}<th>代收付</th><th>憑證</th><th>狀態</th><th></th></tr></thead>`;
  const table = `<div class="ssot-tbl-wrap"><table class="tbl ssot-tbl fb-ledger" data-fb-ledger aria-label="帳本" ${bind('keydown', event => fbLedgerKey(event))} tabindex="0">${head}<tbody>${groupFil}${body}${none}${add}</tbody>
    <tfoot><tr><td></td><td colspan="5">${esc(cfMonthLabel(m).replace(/^\d+ 年 /, ''))}淨額（不含代收代付）</td><td class="num fb-net ${sum < 0 ? 'neg' : 'pos'}">${nt(sum)}</td><td colspan="4"></td></tr></tfoot></table></div>`;
  const readyIds = fil.map(x => x.id).filter(fbFilingReady);
  const filBar = fil.length ? `<div class="fb-filbar" data-fb-filbar><span>預覽列和入帳後那一列長得一樣；補齊琥珀色格子就能入帳</span><span class="sp"></span><button class="btn sm pri" type="button" ${readyIds.length ? '' : 'disabled title="還有欄位沒填"'} ${bind('click', () => fbFileMany(readyIds))}>${svg('check', 12)} 確認入帳 ${readyIds.length} 筆</button>${fil.length > 1 ? `<button class="btn sm" type="button" ${bind('click', () => fbFileMany(fil.map(x => x.id)))}>全部 ${fil.length}</button>` : ''}</div>` : '';
  const picks = S.fb.lPick.filter(id => monthRows.some(t => t.id === id && !cfTxLocked(t)));
  S.fb.lPick = picks;
  const bulk = picks.length ? `<div class="fb-bulk" data-fb-lbulk><span>已選 ${picks.length} 筆</span><span class="sp"></span><button class="btn sm" type="button" ${bind('click', () => { S.fb.lPick = []; render(); })}>取消</button><button class="btn sm pri" type="button" ${bind('click', (event, el) => fbCatPop(el, { title: `把 ${picks.length} 筆改成（清單固定）`, onPick: v => fbBatchCat(picks, v) }))}>改類別</button></div>` : '';
  // 期間下拉旁邊本來就有「未結帳／已結帳」標籤；這裡只補結帳日與能做什麼、淨額。
  const cap = `${cfPeriodBar()}${locked ? ` ${lockAt ? esc(fbMd(String(lockAt).slice(0, 10))) + ' · ' : ''}只能加註與補憑證` : ''} · 淨額 ${nt(sum)}（不含代收代付）`;
  const title = `<h3 class="om-title">帳本${locked ? ` · ${Number(m.slice(5))} 月已結帳` : ''}${unfiled.length ? ` <button type="button" class="fb-unchip" data-fb-unchip ${bind('click', () => { S.fb.lF = S.fb.lF === 'unfiled' ? 'all' : 'unfiled'; render(); })}>待歸帳 ${unfiled.length} → 放在最上面</button>` : ''}</h3>`;
  const acts = `<div class="fb-acts">${fbSeg('lView', [['table', '表格'], ['proj', '依專案']])}<button class="btn sm" type="button" ${bind('click', () => fbPasteOpen())}>${svg('upload', 12)} 匯入</button><button class="btn sm pri" type="button" ${locked ? 'disabled title="已結帳月份不能新增"' : ''} ${bind('click', () => fbAddStart())}>${svg('plus', 12)} 新增一列</button></div>`;
  const projView = S.fb.lView === 'proj' ? fbByProject(rows) : '';
  const side = fsel ? fbFilingSide(fsel) : selShown ? fbTxnInsp(selShown) : '';
  return `<div class="ssot-split fb-page${side ? ' open' : ''}${!fsel && selShown ? ' fb-tside' : ''}" data-fb-page="ledger"><div class="ssot-main">
    <div class="om-head"><div><div class="ssot-cap">${cap}</div>${title}</div>${acts}</div>
    ${filters}${fx}${projView || table}${!projView && typeof kbdHint === 'function' ? kbdHint([['Tab／Enter', '移動'], ['⇧F10', '這一筆的動作'], ['⌘V', '貼上試算表先預覽']]) : ''}${filBar}${bulk}
  </div>${side}</div>`;
};
function fbByProject(rows) {
  const groups = [...new Set(rows.map(t => (String(t.p || '').startsWith('PRJ') ? t.p : '公司層級')))];
  return `<div class="ssot-tbl-wrap"><table class="ssot-tbl fb-byproj"><thead><tr><th>#</th><th>日期</th><th>摘要</th><th>類別</th><th class="num">金額</th><th>狀態</th></tr></thead><tbody>${groups.map(g => {
    const list = rows.filter(t => (String(t.p || '').startsWith('PRJ') ? t.p : '公司層級') === g);
    const net = list.filter(t => !t.pass).reduce((a, t) => a + t.amt, 0);
    return `<tr class="ssot-g"><td colspan="6"><span>${esc(cfProjLabel(g))}</span><em>${list.length} 筆 · 淨額 ${nt(net)}</em></td></tr>${list.map(t => `<tr class="ssot-r${S.selTxn === t.id ? ' on' : ''}" data-tx="${esc(t.id)}" data-obj-ty="txn" data-obj-id="${esc(t.id)}" ${bind('click', () => fbSelTxn(t.id))}><td class="fb-rn">${esc(String(t.ledgerRow || ''))}</td><td>${esc(fbMd(t.d))}</td><td>${esc(t.t)}</td><td>${esc(t.cat || '')}</td><td class="num">${nt(t.amt)}</td><td>${cfStage(t)}</td></tr>`).join('')}`;
  }).join('')}</tbody></table></div>`;
}
function fbBatchCat(ids, cat) {
  if (!isOwner() || !CATS.includes(cat)) return deny();
  // CASH-08：已結帳月份不能勾，也不會被改到（再擋一次，資料可能在勾選後被鎖）。
  const list = ids.map(TX).filter(t => t && editable(t) && !cfTxLocked(t));
  if (!list.length) return toast('沒有可以改的列（已結帳月份不能改）');
  const before = list.map(t => t.cat);
  S.fb.lPick = [];
  commit('update', '交易', list.length + ' 筆類別 → ' + cat, () => { list.forEach(t => { t.cat = cat; }); return [`批次改類別 ${list.length} 筆 → <b>${esc(cat)}</b>`]; }, () => list.forEach((t, i) => { t.cat = before[i]; }));
}
/** J／K 在帳本上下移選取列（ssot 表格同一組鍵）。 */
function fbLedgerKey(e) {
  const tag = (e.target && e.target.tagName) || '';
  if (/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(tag) || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
  if (!/^[jJkK]$|^Arrow(Up|Down)$/.test(e.key)) return;
  const ids = [...root.querySelectorAll('table[data-fb-ledger] tr[data-tx]')].map(tr => tr.getAttribute('data-tx'));
  if (!ids.length) return;
  e.preventDefault();
  const at = ids.indexOf(S.selTxn), down = /^[jJ]$|ArrowDown/.test(e.key);
  const next = ids[at < 0 ? 0 : Math.max(0, Math.min(ids.length - 1, at + (down ? 1 : -1)))];
  S.selTxn = next;
  S.fb.selOpen = true;
  render();
  setTimeout(() => { const tb = root.querySelector('table[data-fb-ledger]'); if (tb) tb.focus(); }, 0);
}

/* ---------- F-10 交易檢查器 ---------- */
function fbNotesOf(t) {
  const list = Array.isArray(t.notes) ? t.notes.slice() : [];
  return list;
}
function fbAddNote(id) {
  const t = TX(id);
  if (!t) return;
  if (!(isOwner() || t.author === DB.me)) return deny();
  const el = getById('fbNote-' + id);
  const text = String((el && el.value) || S.fb.note[id] || '').trim();
  if (!text) return toast('先寫一句');
  const before = Array.isArray(t.notes) ? t.notes.slice() : undefined;
  const n = { at: fbStamp(), by: DB.me, text: text.slice(0, 2000) };
  delete S.fb.note[id];
  commit('update', cfTxLocked(t) ? '交易加註' : '交易備註', t.t, () => { t.notes = [...(Array.isArray(t.notes) ? t.notes : []), n]; return [cfTxLocked(t) ? '加註（只新增，金額、日期、歸屬維持鎖定）' : '備註 +1']; }, () => { if (before === undefined) delete t.notes; else t.notes = before; });
}
function fbTxnInsp(t) {
  const locked = cfTxLocked(t);
  const m = t.d.slice(0, 7);
  const banks = DB.bank.filter(b => b.m === t.id);
  const invs = (DB.invoices || []).filter(i => i.m === t.id);
  const tab = S.fb.tTab;
  const seg = fbSeg('tTab', [['insp', '檢查器'], ['rec', '勾稽'], ['log', '紀錄'], ['ai', svg('sparkles', 12) + ' AI']], '右側面板');
  const kv = (l, h) => `<dt>${esc(l)}</dt><dd>${h}</dd>`;
  const c = (k, o) => (locked ? (o.html ? o.text : esc(o.text != null ? o.text : o.val)) : tcCell(Object.assign({ kind: 'txn', id: t.id, k }, o)));
  let body = '';
  if (tab === 'insp') {
    const files = t.files || [];
    const formula = t.formula != null && String(t.formula).startsWith('=') ? `<span class="fb-fml">${esc(String(t.formula).replace(/^=\s*/, '= ').replace(/\*/g, ' × '))}</span>` : '';
    const impact = String(t.p || '').startsWith('PRJ') && P(t.p)
      ? `${esc(fbProjShort(t.p))} 可分配毛利 → ${nt(gross(t.p))} <span class="ssot-tag">系統試算</span>`
      : '公司層級支出，不進入任何專案毛利';
    const notes = fbNotesOf(t);
    const legacy = t.note ? `<div class="fb-note old"><b>原備註</b><p>${esc(t.note)}</p></div>` : '';
    body = `${locked ? `<div class="fb-lockbox">${svg('lock', 13)} ${esc(Number(m.slice(5)))} 月已結帳：日期、摘要、專案、類別、金額、代收付 六欄唯讀</div>` : ''}
      <dl class="ssot-kv fb-kv">${kv('日期', c('d', { type: 'date', lb: '日期', val: t.d }))}${kv('專案', c('p', { type: 'select', lb: '專案', val: t.p, text: `<span class="fb-pchip${String(t.p).startsWith('PRJ') ? ' prj' : ''}">${esc(cfProjLabel(t.p))}</span>`, html: true, opts: cfProjOptions().map(o => [o, cfProjLabel(o)]) }))}${kv('類別', c('cat', { type: 'select', lb: '類別', val: t.cat, opts: CATS.map(k => [k, k]) }))}${kv('金額', (cfMatched(t) || locked ? `<span class="${locked ? 'ssot-dim' : ''}">${nt(t.amt)}</span>` : tcCell({ kind: 'txn', id: t.id, k: 'amt', type: 'num', lb: '金額', val: t.formula != null ? t.formula : t.amt, text: nt(t.amt) })) + formula)}${kv('代收付', locked ? (t.pass ? '是' : '否') : tcCell({ kind: 'txn', id: t.id, k: 'pass', type: 'toggle', lb: '代收付', val: t.pass, text: t.pass ? '是' : '否' }))}${locked ? '' : kv('勾稽', banks.length ? banks.map(b => `<span class="fb-rec">${svg('link', 11)} 銀行 ${esc(fbMd(b.d).replace('/', '–'))} ${esc(b.t)} ${nt(b.amt)}</span>`).join('') : '<span class="ssot-dim">還沒勾稽</span>')}</dl>
      <div class="fb-sec"><div class="fb-sec-h">憑證${locked ? '（可以補）' : ' ' + (files.length || t.v.length || '')}</div>
        ${!files.length && !t.v.length ? `<div class="fb-warnbox">${svg('file', 12)} 缺原始憑證：沒有附隨傳票，這筆缺入帳依據</div>` : ''}
        <div class="fb-vrow">${files.map((f, i) => `<button type="button" class="fb-vth" title="${esc(f.name || '')}" ${bind('click', () => cfOpenTxnFile(t.id, i))}>${cfFileTile(f, 'fbT-' + t.id + '-' + i)}</button>`).join('')}${(t.v || []).map((k, i) => `<span class="ssot-tag fb-vk">${esc(k)}${locked ? '' : `<button type="button" class="fb-x" aria-label="移除憑證：${esc(k)}" ${bind('click', () => delVoucher(t.id, i))}>${svg('x', 10)}</button>`}</span>`).join('')}<button type="button" class="fb-vth fb-vplus" aria-label="${locked ? '補上憑證' : '加憑證'}" ${bind('click', () => cfAttach(t.id))}>${svg(locked ? 'upload' : 'plus', 14)}${locked ? ' 補上憑證' : ''}</button></div></div>
      ${locked ? '' : `<div class="fb-sec"><div class="fb-sec-h">影響</div><div>${impact}</div></div>`}
      <div class="fb-sec" data-fb-notes><div class="fb-sec-h">${locked ? '加註（只新增，不改原值）' : '備註'}</div>${legacy}${notes.map(n => `<div class="fb-note"><span class="ssot-who">${typeof av === 'function' ? av(n.by) : ''}<b>${esc(person(n.by))}</b></span><em>${esc(fbMd(String(n.at).slice(0, 10)))}</em><p>${esc(n.text)}</p></div>`).join('')}
        <div class="fb-notein"><textarea id="fbNote-${esc(t.id)}" class="om-in" rows="2" maxlength="2000" placeholder="${locked ? '補充用途…（會留下時間與作者）' : '加備註…（會留下時間與作者）'}" aria-label="${locked ? '加註' : '加備註'}" ${bind('input', (event, el) => { S.fb.note[t.id] = el.value; })} ${bind('keydown', (event) => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.isComposing) { event.preventDefault(); fbAddNote(t.id); } })}>${esc(S.fb.note[t.id] || '')}</textarea><button class="btn sm pri" type="button" ${bind('click', () => fbAddNote(t.id))}>${locked ? '加註' : '加備註'}</button></div></div>
      ${locked ? `<div class="ssot-dim fb-hint">要改金額：到「月結」解鎖，必填原因並留紀錄 <button class="fr-link" type="button" ${bind('click', () => { S.cfMonth = m; cfGo('close'); })}>去月結</button></div>` : ''}`;
  } else if (tab === 'rec') {
    const ask = S.fb.unAsk;
    const sug = locked || banks.length ? [] : DB.bank.filter(b => !b.m && b.amt === t.amt && Math.abs(Date.parse(b.d) - Date.parse(t.d)) <= 3 * 864e5);
    body = `<div class="fb-sec"><div class="fb-sec-h">銀行明細</div>${banks.length ? banks.map(b => `<div class="fb-recrow" data-fb-bank="${esc(b.id)}"><span>${svg('link', 11)} ${esc(fbMd(b.d))} ${esc(b.t)}</span><b>${nt(b.amt)}</b>${
        locked ? '' : ask === b.id
          ? `<div class="fb-confirm" role="alertdialog" aria-label="確認解除勾稽"><p>解除後這筆金額可以改，銀行明細回到對帳的差異清單。</p><div class="fr-row"><button class="btn sm" type="button" ${bind('click', () => { S.fb.unAsk = ''; render(); })}>取消</button><button class="btn sm dgr" type="button" ${bind('click', () => { S.fb.unAsk = ''; cfUnmatch(b.id); })}>確認解除</button></div></div>`
          : `<button class="btn sm" type="button" ${bind('click', () => { if (!isOwner()) return deny(); S.fb.unAsk = b.id; render(); })}>解除勾稽</button>`}</div>`).join('') : `<div class="ssot-dim">還沒有和銀行勾稽</div>${sug.map(b => `<div class="fb-recrow"><span>${esc(fbMd(b.d))} ${esc(b.t)}</span><b>${nt(b.amt)}</b><button class="btn sm" type="button" data-fb-match="${esc(b.id)}" ${bind('click', () => cfAccept(b.id, t.id))}>勾稽</button></div>`).join('')}`}</div>
      <div class="fb-sec"><div class="fb-sec-h">發票</div>${invs.length ? invs.map(i => `<div class="fb-recrow"><span>${esc(i.no)} ${esc(i.party || '')}</span><b>${nt(i.total)}</b></div>`).join('') : '<div class="ssot-dim">沒有對到發票</div>'}</div>
      ${locked ? `<div class="ssot-dim fb-hint">${esc(Number(m.slice(5)))} 月已結帳，勾稽不能動</div>` : ''}`;
  } else if (tab === 'log') {
    const log = (DB.audit || []).filter(a => ['交易', '憑證', '交易加註', '交易備註', '對帳', '交易（歸帳）'].includes(a.ent) && String(a.label || '').includes(t.t)).slice(0, 20);
    body = `<div class="fb-log">${log.map(a => `<div><span>${esc(String(a.ts).slice(5, 16))}</span><b>${esc(person(a.actor))}</b><em>${esc(a.ent)} · ${esc(a.label)}${a.after ? ' · ' + esc(a.after) : ''}</em></div>`).join('') || '<div class="ssot-dim">這個工作階段還沒有改過這筆；伺服器的完整紀錄在「月結 › 紀錄」</div>'}</div>`;
  } else {
    body = typeof aiInspectorHtml === 'function' ? aiInspectorHtml({ type: 'txn', id: t.id, label: t.t }) : '';
  }
  return `<aside class="ssot-insp fb-insp" aria-label="交易檢查器" data-fb-tinsp="${esc(t.id)}">${seg}<div class="fb-ih"><h4>${esc(t.t)}</h4><button class="btn sm" type="button" aria-label="關閉檢查器" ${bind('click', () => { S.fb.selOpen = false; S.selTxn = ''; render(); })}>${svg('x', 13)}</button></div>
    <div class="fr-chips">${cfStage(t)}<span class="ssot-tag">列 ${esc(String(t.ledgerRow || ''))}</span></div>${body}</aside>`;
}
/* 解除勾稽：負責人、要確認（伺服器另外擋成員與已結帳月份，見 applyBankEntry）。舊入口（對帳頁）也先問一次。 */
const fbBaseUnmatch = cfUnmatch;
cfUnmatch = function (bid, ok) {
  const b = DB.bank.find(x => x.id === bid);
  if (!isOwner() || !b) return deny();
  if (S.wb === 'money' && cfKey() === 'recon' && !ok && !S.fb.unOk) {
    S.fb.unOk = bid;
    toast(`解除「${esc(b.t)}」的勾稽？再按一次「解除」確認`);
    setTimeout(() => { if (S.fb.unOk === bid) S.fb.unOk = ''; }, 6000);
    return;
  }
  S.fb.unOk = '';
  return fbBaseUnmatch(bid);
};

/* ---------- F-11 貼上預覽 ---------- */
const FB_PASTE_MAX = 150;
function fbPasteOpen() {
  if (!isOwner()) return deny();
  S.fb.paste = { raw: '', rows: null };
  openModal('匯入：從試算表或網銀貼上', '欄位依序：日期、摘要、金額（可寫公式）、專案、類別，Tab 分隔；先預覽再新增', `<textarea id="fbPasteIn" rows="8" class="om-in fb-pastein" aria-label="貼上多列" placeholder="2026-09-12&#9;影印 驗收文件&#9;-380&#9;公司層級&#9;其他"></textarea>`, `<button class="btn" type="button" ${bind('click', () => { closeModal(); S.fb.paste = null; })}>取消</button><button class="btn pri" type="button" ${bind('click', () => { const v = (getById('fbPasteIn') || {}).value || ''; closeModal(); fbPastePreview(v); })}>預覽</button>`);
  setTimeout(() => getById('fbPasteIn') && getById('fbPasteIn').focus(), 0);
}
function fbParseDate(s) {
  const v = String(s || '').trim().replace(/\//g, '-').replace(/\./g, '-');
  let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
  m = v.match(/^(\d{1,2})-(\d{1,2})$/);
  if (m) return cfMonth().slice(0, 4) + '-' + m[1].padStart(2, '0') + '-' + m[2].padStart(2, '0');
  return '';
}
function fbParseProj(s) {
  const v = String(s || '').trim();
  if (!v || /^公司(層級)?$/.test(v)) return '公司層級';
  if (P(v)) return v;
  const hit = DB.projects.find(p => p.t === v || p.s === v || (v.length >= 2 && (p.t.includes(v) || (p.s && p.s.includes(v)))));
  return hit ? hit.id : null;
}
function fbPasteRow(r) {
  const why = [];
  if (!r.d || !/^\d{4}-\d{2}-\d{2}$/.test(r.d) || Number.isNaN(Date.parse(r.d))) why.push('日期看不懂');
  if (!String(r.t || '').trim()) why.push('沒有摘要');
  const f = evaluateRowFormula(String(r.formula || ''));
  r.amt = f.error ? null : f.value;
  if (f.error || r.amt == null) why.push(formulaHasCellReference(String(r.formula || '')) ? '公式只算本列，不能參照其他列' : '金額看不懂');
  if (r.p == null) why.push(`「${r.pRaw}」不在專案清單`);
  if (!CATS.includes(r.cat)) why.push(`「${r.cat}」不在類別清單`);
  r.why = why;
  r.blocked = !!(r.d && /^\d{4}-\d{2}/.test(r.d) && cfLocked(r.d.slice(0, 7)));
  r.res = r.blocked ? 'blocked' : why.length ? 'fix' : 'ok';
  return r;
}
function fbPastePreview(raw) {
  const lines = String(raw || '').split(/\r?\n/).map(l => l.replace(/\s+$/, '')).filter(l => l.trim());
  if (!lines.length) { S.fb.paste = null; return toast('請貼上資料'); }
  if (lines.length > FB_PASTE_MAX) { S.fb.paste = null; return toast(`每批最多 ${FB_PASTE_MAX} 列（這次 ${lines.length} 列），請分批貼`); }
  const rows = lines.map((line, i) => {
    const [d, t, formula, p, cat] = line.split('\t');
    const pr = fbParseProj(p);
    return fbPasteRow({ i, d: fbParseDate(d), dRaw: d || '', t: String(t || '').trim(), formula: String(formula || '').trim(), p: pr, pRaw: String(p || '').trim(), cat: String(cat || '').trim() || '其他' });
  });
  S.fb.paste = { raw, rows };
  S.selTxn = '';
  render();
}
function fbPasteSet(i, k, v) {
  const r = S.fb.paste && S.fb.paste.rows.find(x => x.i === i);
  if (!r) return;
  if (k === 'cat') r.cat = v;
  if (k === 'p') { r.p = v; r.pRaw = cfProjLabel(v); }
  if (k === 'd') { const d = fbParseDate(v); if (!d) return toast('日期格式錯誤'); r.d = d; }
  fbPasteRow(r);
  render();
}
function fbPasteDrop(i) { S.fb.paste.rows = S.fb.paste.rows.filter(r => r.i !== i); if (!S.fb.paste.rows.length) S.fb.paste = null; render(); }
function fbPasteCommit() {
  if (!isOwner()) return deny();
  const ok = (S.fb.paste ? S.fb.paste.rows : []).filter(r => r.res === 'ok');
  if (!ok.length) return toast('沒有可以新增的列');
  let seq = DB.seq.ledger || 0;
  const made = ok.map(r => ({ id: nid('TXN'), d: r.d, t: r.t, p: r.p, cat: r.cat, amt: r.amt, ...(String(r.formula).startsWith('=') ? { formula: r.formula } : {}), pass: false, v: [], files: [], note: '', author: DB.me, ledgerRow: ++seq }));
  const left = S.fb.paste.rows.filter(r => r.res !== 'ok');
  S.fb.paste = left.length ? { raw: '', rows: left } : null;
  const was = DB.seq.ledger;
  // 一次 commit：復原就是整批一起復原（CASH-06）。
  commit('create', '交易', `貼上 ${made.length} 列`, () => {
    DB.seq.ledger = seq;
    DB.txns.push(...made);
    return [`新增 ${made.length} 列${left.length ? `；${left.length} 列留在預覽等你改或移除` : ''}`, '表格與專案財務連動'];
  }, () => { DB.txns = DB.txns.filter(t => !made.some(x => x.id === t.id)); DB.seq.ledger = was; });
}
function fbPasteView() {
  const p = S.fb.paste;
  const rows = p.rows;
  const n = k => rows.filter(r => r.res === k).length;
  const m = cfMonth();
  const res = r => (r.res === 'ok' ? '<span class="ssot-st ok">可新增</span>' : r.res === 'fix' ? '<span class="ssot-st warn">要修</span>' : '<span class="ssot-st danger">被擋</span>');
  const why = r => (r.res === 'blocked' ? `<span class="fb-blocked">${esc(Number(r.d.slice(5, 7)))} 月已結帳：改日期或移除</span>` : r.why.length ? `<span class="ssot-dim">${esc(r.why.join('；'))}</span>` : String(r.formula).startsWith('=') ? `<span class="ssot-dim" title="算出來是 ${esc(String(r.amt))}">${esc(r.formula.replace(/^=\s*/, '= '))}</span>` : '');
  const catCell = r => (CATS.includes(r.cat) ? esc(r.cat) : `<button type="button" class="fb-bad" data-fb-pcat="${r.i}" ${bind('click', (event, el) => fbCatPop(el, { current: '', suggest: fbSuggestCat(r.t, r.d), onPick: v => fbPasteSet(r.i, 'cat', v) }))}>${esc(r.cat)} ？</button>`);
  const projCell = r => (r.p != null ? fbProjChip(r.p) : `<button type="button" class="fb-bad" ${bind('click', (event, el) => fbMenu(el, cfProjOptions().map(o => ({ label: cfProjLabel(o), run: () => fbPasteSet(r.i, 'p', o) }))))}>${esc(r.pRaw)} ？</button>`);
  const dateCell = r => (r.res === 'blocked' || !r.d ? `<input type="date" class="om-in fb-pdate" aria-label="改日期" value="${esc(r.d)}" ${bind('change', (event, el) => fbPasteSet(r.i, 'd', el.value))}>` : esc(fbDay(r.d)));
  const existing = DB.txns.filter(t => t.d && t.d.slice(0, 7) === m).sort((a, b) => (b.ledgerRow || 0) - (a.ledgerRow || 0));
  return `<div class="fb-page" data-fb-page="paste"><div class="om-head"><div><div class="ssot-cap">${esc(cfMonthLabel(m))} · ${cfLocked(m) ? '已結帳' : '未結帳'}</div><h3 class="om-title">從試算表貼上 ${rows.length} 列 → 先預覽再新增</h3></div>
    <div class="fb-acts"><button class="btn sm" type="button" ${bind('click', () => { S.fb.paste = null; render(); })}>取消</button><button class="btn sm pri" type="button" data-fb-paste-ok ${n('ok') ? '' : 'disabled'} ${bind('click', () => fbPasteCommit())}>新增 ${n('ok')} 列</button></div></div>
    <div class="fb-map" data-fb-map><span>欄位對應：</span><b>A 日期</b><b>B 摘要</b><b>C 金額（可寫公式）</b><b>D 專案</b><b>E 類別</b><span class="sp"></span><span data-fb-counts>可新增 ${n('ok')} · 要修 ${n('fix')} · 被擋 ${n('blocked')}</span></div>
    <div class="ssot-tbl-wrap"><table class="ssot-tbl fb-paste" data-fb-paste><thead><tr><th>結果</th><th>日期</th><th>摘要</th><th>專案</th><th>類別</th><th class="num">金額</th><th>說明</th><th></th></tr></thead><tbody>${rows.map(r => `<tr class="ssot-r fb-p-${r.res}" data-fb-prow="${r.i}"><td>${res(r)}</td><td>${dateCell(r)}</td><td>${esc(r.t)}</td><td>${projCell(r)}</td><td>${catCell(r)}</td><td class="num">${r.amt == null ? '<span class="ssot-dim">—</span>' : nt(r.amt)}</td><td>${why(r)}</td><td>${r.res === 'ok' ? '' : `<button type="button" class="miniact" aria-label="移除這一列" ${bind('click', () => fbPasteDrop(r.i))}>${svg('x', 12)}</button>`}</td></tr>`).join('')}</tbody></table></div>
    <div class="ssot-cap fb-exist">帳本（既有 ${existing.length} 列）</div>
    <div class="ssot-tbl-wrap"><table class="ssot-tbl fb-mini"><thead><tr><th>#</th><th>日期</th><th>摘要</th><th>專案</th><th>類別</th><th class="num">金額</th></tr></thead><tbody>${existing.slice(0, 5).map(t => `<tr><td class="fb-rn">${esc(String(t.ledgerRow || ''))}</td><td>${esc(fbDay(t.d))}</td><td>${esc(t.t)}</td><td>${fbProjChip(t.p)}</td><td>${esc(t.cat || '')}</td><td class="num">${nt(t.amt)}</td></tr>`).join('')}</tbody></table></div>
    ${cfLocked(m) ? '' : `<button type="button" class="fb-addbtn" data-fb-add-paste ${bind('click', () => { S.fb.paste = null; fbAddStart(); })}>${svg('plus', 12)} 新增一列（在最後一列按 Enter 也會長出新列；預設日期今天、類別上一列）</button>`}
  </div>`;
}
/* 帳本上直接貼（不在輸入框裡）：多列 Tab 分隔就進預覽。 */
listen('paste', event => {
  if (!(S.wb === 'money' && cfKey() === 'ledger' && isOwner())) return;
  const tg = event.composedPath ? event.composedPath()[0] : event.target;
  if (tg && tg.closest && tg.closest('input,textarea,select,[contenteditable]')) return;
  const text = event.clipboardData ? event.clipboardData.getData('text/plain') : '';
  if (!text || !/\t/.test(text)) return;
  event.preventDefault();
  fbPastePreview(text);
});

/* ---------- F-11 ④ 最後一列新增（Enter 長出新列；預設今天、類別同上一列） ---------- */
function fbAddStart() {
  if (!isOwner()) return deny();
  const m = cfMonth();
  if (cfLocked(m)) return toast(cfMonthLabel(m) + ' 已結帳，不能新增');
  const last = DB.txns.filter(t => t.d && t.d.slice(0, 7) === m).sort((a, b) => (b.ledgerRow || 0) - (a.ledgerRow || 0))[0];
  S.fb.add = { m, d: TODAY.slice(0, 7) === m ? TODAY : m + '-01', t: '', amt: '', p: (last && last.p) || '公司層級', cat: (last && last.cat) || '其他', pass: false };
  S.fb.lF = 'all';
  render();
  setTimeout(() => getById('fbAddT') && getById('fbAddT').focus(), 0);
}
function fbAddRowHtml() {
  const a = S.fb.add && S.fb.add.m === cfMonth() ? S.fb.add : null;
  if (!a) return `<tr class="fb-addrow"><td></td><td colspan="${FB_COLS.length - 1}"><button type="button" class="fb-addbtn" data-fb-add ${bind('click', () => fbAddStart())}>${svg('plus', 12)} 新增一列（在最後一列按 Enter 也會長出新列；預設日期今天、類別上一列）</button></td></tr>`;
  const enter = bind('keydown', (event, el) => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') { event.preventDefault(); S.fb.add = null; render(); return; }
    if (event.key === 'Enter') { event.preventDefault(); fbAddRead(); fbAddSave(); }
  });
  const keep = k => bind('input', (event, el) => { a[k] = el.value; });
  return `<tr class="fb-addrow on" data-fb-addrow><td></td><td class="fb-rn fb-new">新</td>
    <td><input type="date" id="fbAddD" class="om-in" aria-label="日期" value="${esc(a.d)}" ${keep('d')} ${enter}></td>
    <td><input type="text" id="fbAddT" class="om-in" aria-label="摘要" maxlength="120" value="${esc(a.t)}" placeholder="摘要" ${keep('t')} ${enter}></td>
    <td><select id="fbAddP" class="om-in" aria-label="專案" ${bind('change', (event, el) => { a.p = el.value; })}>${cfProjOptions().map(o => `<option value="${esc(o)}" ${o === a.p ? 'selected' : ''}>${esc(cfProjLabel(o))}</option>`).join('')}</select></td>
    <td><select id="fbAddC" class="om-in" aria-label="類別" ${bind('change', (event, el) => { a.cat = el.value; })}>${CATS.map(k => `<option ${k === a.cat ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select></td>
    <td class="num"><input type="text" id="fbAddA" class="om-in num" inputmode="decimal" aria-label="金額（可寫公式）" placeholder="-1200 或 =2*600" value="${esc(a.amt)}" ${keep('amt')} ${enter}></td>
    <td><input type="checkbox" aria-label="代收付" ${a.pass ? 'checked' : ''} ${bind('change', (event, el) => { a.pass = el.checked; })}></td>
    <td colspan="2"><button class="btn sm pri" type="button" ${bind('click', () => { fbAddRead(); fbAddSave(); })}>新增</button></td>
    <td><button type="button" class="miniact" aria-label="取消新增" ${bind('click', () => { S.fb.add = null; render(); })}>${svg('x', 12)}</button></td></tr>`;
}
function fbAddRead() {
  const a = S.fb.add;
  if (!a) return;
  const v = id => (getById(id) || {}).value;
  if (v('fbAddD') != null) a.d = v('fbAddD');
  if (v('fbAddT') != null) a.t = v('fbAddT');
  if (v('fbAddA') != null) a.amt = v('fbAddA');
  if (v('fbAddP') != null) a.p = v('fbAddP');
  if (v('fbAddC') != null) a.cat = v('fbAddC');
}
function fbAddSave() {
  const a = S.fb.add;
  if (!a || !isOwner()) return;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a.d)) return toast('日期格式錯誤');
  if (cfLocked(a.d.slice(0, 7))) return toast(cfMonthLabel(a.d.slice(0, 7)) + ' 已結帳：改日期');
  if (!String(a.t).trim()) { toast('先寫摘要'); setTimeout(() => getById('fbAddT') && getById('fbAddT').focus(), 0); return; }
  const f = evaluateRowFormula(String(a.amt));
  if (f.error || f.value == null) { toast(f.error ? '金額：' + f.error : '先填金額'); setTimeout(() => getById('fbAddA') && getById('fbAddA').focus(), 0); return; }
  const t = { id: nid('TXN'), d: a.d, t: String(a.t).trim(), p: a.p, cat: CATS.includes(a.cat) ? a.cat : '其他', amt: f.value, ...(String(a.amt).trim().startsWith('=') ? { formula: String(a.amt).trim() } : {}), pass: !!a.pass, v: [], files: [], note: '', author: DB.me, ledgerRow: (DB.seq.ledger || 0) + 1 };
  // 下一列：日期與專案、類別沿用這一列（設計 F-11 ④「類別同上一列」）
  S.fb.add = { m: a.m, d: a.d, t: '', amt: '', p: a.p, cat: t.cat, pass: false };
  commit('create', '交易', t.t, () => { DB.seq.ledger = t.ledgerRow; DB.txns.push(t); return [`新增一列 ${nt(t.amt)}`, ...(String(t.p).startsWith('PRJ') ? effProject(t.p) : [])]; }, () => { DB.txns = DB.txns.filter(x => x.id !== t.id); });
  setTimeout(() => getById('fbAddT') && getById('fbAddT').focus(), 0);
}
