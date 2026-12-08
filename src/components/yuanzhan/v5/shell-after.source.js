/* ==================================================================
   全域外殼後半（新版介面第 37 輪 · docx G-19～G-23）。最後載入，只包既有函式，不改各模組的畫面。

   G-19 空狀態：篩選後沒有（已套用的篩選變膠囊、清除全部／只拿掉一個）、第一次用、都處理完了、⌘K 搜尋沒結果。
   G-20 錯誤與權限遮蔽：
     - 權限的拒絕不再是 toast：貼著剛按的那顆按鈕出一張小卡（為什麼、找誰）；成員可以按「請○○開放」走站內請求回覆（G-11），
       不走 LINE／Email。真的送出被伺服器擋下的，照 G-13 標那一列，並在列下寫原因與已換回的值。
     - 遮蔽格（MASK）：鎖＋hover／聚焦說明為什麼看不到、找誰開放。資料本來就沒送到前端（伺服器關卡），這裡只說明。
     - 檢查器打不開那一筆分三種：已刪除（30 天內去還原）、沒權限（不露標題與金額）、搬家了（前往新位置）。
     - 整頁讀不到：自動再試 2 次，還是不行才顯示「這一頁暫時讀不到」＋再試一次＋錯誤代碼；其他模組照常。
   G-21 平板（761～1100）：窄左軌（圖示＋徽章）、麵包屑下拉＝左樹、檢查器浮在右側（不罩灰，可釘住）、被蓋住的欄 hover 顯示。
   G-22 手機（≤760）：頂端一行全域列（模組▾、搜尋、通知、頭像）、底部分頁（日誌、營運、專案、金流、訊號、AI、設定——第 26i 輪 Owner #83：換模組只靠這一列）、
       建立浮鈕、細節用底部抽屜（半高→上滑全高、左右滑換筆）、位置抽屜（左樹＋空間切換＋通知＋帳號，不放模組）。日誌照 J-17（Owner #55）。
   G-23 全站切換規則：一張轉址表（GS_ROUTES）——「前往」查 home、舊連結「搬家了」查 legacy（就是 ⌘K 的舊名稱表）；
       ⌘[ 回到原分頁、原捲動、原選取；轉場只動中間，「減少動態」時直接切換。
   顏色只用 token，圖示只用 svg()。
   ================================================================== */

I.filter2 ??= '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>';
I.arrowLeftRight ??= '<path d="M8 3 4 7l4 4"/><path d="M4 7h16"/><path d="m16 21 4-4-4-4"/><path d="M20 17H4"/>';
I.fileX ??= '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="m14.5 12.5-5 5"/><path d="m9.5 12.5 5 5"/>';
I.pinLc ??= '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>';
I.menuLc ??= '<line x1="4" x2="20" y1="12" y2="12"/><line x1="4" x2="20" y1="6" y2="6"/><line x1="4" x2="20" y1="18" y2="18"/>';

// pin：平板上檢查器預設釘住（表格讓出右側，不蓋住頁首的主要按鈕）；按圖釘改成浮在表格上（被蓋住的欄 hover 顯示）。
const SA = { anchor: null, refuse: null, refuseT: 0, back: [], moved: null, viewFail: {}, loc: false, pin: true, sheetFull: false, touch: null, hoverTip: null };
const saPhone = () => gsMedia('(max-width: 760px)') === true;
const saTablet = () => gsMedia('(min-width: 761px) and (max-width: 1100px)') === true;
const saOwnerName = () => (typeof osOwnerName === 'function' ? osOwnerName() : person('yz'));
const saStrip = h => String(h == null ? '' : h).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

/* 最後按到的那個元素：拒絕卡貼著它出現 */
root.addEventListener('pointerdown', e => { SA.anchor = (e.composedPath ? e.composedPath()[0] : e.target) || null; }, { capture: true, signal: controller.signal });
root.addEventListener('click', e => { const t = e.composedPath ? e.composedPath()[0] : e.target; if (t && t.nodeType === 1) SA.anchor = t; }, { capture: true, signal: controller.signal });

/* ------------------------------------------------------------------ */
/* G-23 轉址表：前往（home）＋舊連結（legacy，就是 ⌘K 的 GS_LEGACY）       */
/* ------------------------------------------------------------------ */
const saFind = (list, id) => (list || []).find(x => x && String(x.id) === String(id));
const GS_ROUTES = {
  home: {
    projects: { nm: '專案', find: id => saFind(DB.projects, id), name: o => o.t, path: o => `專案 › ${o.t}`, go: o => pmOpen(o.id) },
    issues: { nm: '任務', find: id => saFind(DB.issues, id), name: o => o.t, path: o => `專案 › ${(P(o.p) || {}).t || '—'} › 任務`, go: o => { if (P(o.p)) { if (typeof pmmGo === 'function') pmmGo(o.p, 'tasks'); else pmOpen(o.p); } else nav('operating', 0); } },
    txns: { nm: '交易', find: id => saFind(DB.txns, id), name: o => o.t, path: () => '金流 › 帳本', go: () => (typeof cfGo === 'function' ? cfGo('ledger') : nav('money', 0)) },
    reimb: { nm: '報帳', find: id => saFind(DB.reimb, id), name: o => o.t, path: () => (isOwner() ? '金流 › 收件匣' : '金流 › 我的報帳'), go: () => (typeof cfGo === 'function' ? cfGo(isOwner() ? 'inbox' : 'mine') : nav('money', 0)) },
    occasions: { nm: '活動', find: id => saFind(DB.occasions, id), name: o => o.title || o.t, path: () => '營運 › 日曆', go: () => nav('operating', 2) },
    rhythms: { nm: '節奏', find: id => saFind(DB.rhythms, id), name: o => o.t || o.title, path: () => '營運 › 總表', go: () => nav('operating', 0) },
    requests: { nm: '請求', find: id => saFind(DB.requests, id), name: o => o.text, path: () => '訊號 › 詢問與回覆', go: o => (typeof srFocus === 'function' ? srFocus(o.id) : nav('signal', 0)) },
    commitments: { nm: '承諾', find: id => saFind(DB.commitments, id), name: o => o.t || o.title, path: () => '專案 › 承諾', go: () => nav('commit', 0) },
    contracts: { nm: '合約', find: id => saFind(DB.contracts, id), name: o => o.t || o.title, path: () => '金流 › 合約金流', go: () => (typeof cfGo === 'function' ? cfGo('contract') : nav('money', 0)) },
    files: { nm: '檔案', find: id => saFind(DB.files, id), name: o => o.name, path: () => '專案 › 文件庫', go: () => (typeof openFiles === 'function' ? openFiles() : nav('project', 0)) },
  },
  legacy: GS_LEGACY
};
// 舊連結對照：同一張表（⌘K 的「舊名稱 → 新位置」）補上它原本的模組／分頁，「搬家了」查這裡。
[['時間線', 'timeline', null], ['工作台（舊）', 'desk', null], ['流量指標／預測', 'capacity', [1, 2]]].forEach(([t, wb, tabs]) => {
  const item = GS_LEGACY.find(x => x.t === t);
  if (item) item.from = { wb, tabs };
});
/** 物件的名字（資料流、稽核用）：看得到的才給名字。 */
function gsRefName(c, id) {
  const r = GS_ROUTES.home[c];
  const o = r && r.find(id);
  return o ? saStrip(r.name(o) || '') : '';
}
function gsRefPath(c, id) {
  const r = GS_ROUTES.home[c];
  const o = r && r.find(id);
  return o ? '前往 ' + r.path(o) : '';
}
/** 回到原位置要記的東西：空間、模組、分頁、捲動、選取列（與它的下一列：處理完那列不見了就選下一列）。 */
function saPosition() {
  const sel = root.querySelector('#inner tr.ssot-r.on, #inner tr.sel, #inner .ssot-r[aria-selected="true"]');
  let next = sel && sel.nextElementSibling;
  while (next && !(next.dataset && next.dataset.ssotKey)) next = next.nextElementSibling;
  return {
    space, wb: S.wb, tab: S.tab, sr: S.sr ? { ...S.sr } : null,
    scroll: (root.querySelector('#surface') || {}).scrollTop || 0,
    sel: sel ? sel.dataset.ssotKey || '' : '', next: next ? next.dataset.ssotKey || '' : '',
    label: gsModName() || ''
  };
}
/** 「前往」：跳到物件的家，落地後選取那一列、捲到看得見；記下原位置給 ⌘[。 */
function gsGoRef(c, id) {
  const r = GS_ROUTES.home[c];
  const o = r && r.find(id);
  if (!r || !o) return g20State('denied', { what: r ? r.nm : '這一筆' });
  SA.back.push(saPosition());
  if (SA.back.length > 8) SA.back.shift();
  if (space !== 'team') switchSpace('team');
  r.go(o);
  saLanded();
  setTimeout(() => { if (typeof gsGoRow === 'function') gsGoRow({ c, id }); saPaintBack(); }, 60);
  return true;
}
/** ⌘[：回到上一個位置（原分頁、原捲動、原選取；那列不在了就選下一列）。不經過舊連結轉址（索引是新的）。 */
function gsGoBack() {
  const b = SA.back.pop();
  if (!b) return false;
  if (space !== b.space) switchSpace(b.space);
  if (b.sr && S.sr) Object.assign(S.sr, b.sr);
  saveJournalDraft();
  S.wb = b.wb;
  S.tab = b.tab;
  closeDrawer(true);
  renderRail();
  render();
  saLanded();
  setTimeout(() => {
    const surface = root.querySelector('#surface');
    if (surface) surface.scrollTop = b.scroll;
    const pick = k => k && root.querySelector(`#inner [data-ssot-key="${CSS.escape(k)}"]`);
    const row = pick(b.sel) || pick(b.next);
    if (row) { if (row.dataset.ssotKey !== b.sel) row.classList.add('g23-next'); row.click(); }
    saPaintBack();
  }, 40);
  return true;
}
/** 轉場只動中間：中間面板橫移 180ms；左軌、左樹、檢查器不動。「減少動態」時直接切換。 */
function saLanded() {
  const inner = root.querySelector('#inner');
  if (!inner || gsMedia('(prefers-reduced-motion: reduce)') === true) return;
  inner.classList.remove('g23-slide');
  void inner.offsetWidth;
  inner.classList.add('g23-slide');
  setTimeout(() => inner.classList.remove('g23-slide'), 220);
}
/** 到了目的地：右上（與檢查器頂端）出現「回到○○ ⌘[」。 */
function saPaintBack() {
  root.querySelectorAll('.g23-back-w').forEach(el => el.remove());
  root.querySelectorAll('[data-g23-back]').forEach(el => el.remove());
  const b = SA.back[SA.back.length - 1];
  if (!b) return;
  const html = `<button type="button" class="g23-back" data-g23-back title="回到${esc(b.label)}原本的位置（⌘[）">${svg('chevronLeft', 13)} 回到${esc(b.label)} <kbd>⌘[</kbd></button>`;
  // 到了之後檢查器的主按鈕變成「回到○○ ⌘[」（G-23 ③）：檢查器開著就放在檢查器頂端，否則放在頁頂右側。
  const dr = root.querySelector('#drawer');
  const insp = dr && (dr.classList.contains('on') ? dr.querySelector('#drBody') : dr.classList.contains('gs-hosting') ? dr.querySelector('#gsIHost') : null);
  const hr = root.querySelector('.gs-hr');
  if (insp) insp.insertAdjacentHTML('afterbegin', `<div class="g23-back-w">${html}</div>`);
  else if (hr) hr.insertAdjacentHTML('afterbegin', html);
  root.querySelectorAll('[data-g23-back]').forEach(el => el.addEventListener('click', () => gsGoBack()));
}
/** 檢查器（抽屜或停靠的模組檢查器）主按鈕「前往」：只有一顆，hover 顯示目的地。 */
const SA_TYPE_COL = { issue: 'issues', tk: 'issues', project: 'projects', txn: 'txns', occasion: 'occasions', oc: 'occasions', rhythm: 'rhythms', rh: 'rhythms', request: 'requests', gsreq: 'requests', commitment: 'commitments', cm: 'commitments' };
function saInjectGo() {
  root.querySelectorAll('[data-g23-go]').forEach(el => el.remove());
  const dr = root.querySelector('#drawer');
  const cur = S.stack.length ? S.stack[S.stack.length - 1] : null;
  // 平板與手機：模組的檢查器留在頁內（沒有放進右側容器），從它的代號認物件。
  const inline = !GS.side ? root.querySelector('#inner .ssot-split.open > aside.ssot-insp') : null;
  let obj = typeof gsCurObject === 'function' ? gsCurObject(cur) : null;
  if (!obj && inline) { const m = /^([a-z_]+):(.+)$/.exec(inline.getAttribute('data-om-insp') || inline.getAttribute('data-ssot-key') || ''); if (m && SA_TYPE_COL[m[1]]) obj = { type: m[1], id: m[2] }; }
  if (!obj) return;
  const c = SA_TYPE_COL[obj.type];
  const r = c && GS_ROUTES.home[c];
  const o = r && r.find(obj.id);
  if (!o) return;
  // 已經在它的家（同模組）就不放；模組自己已經有「前往…」的也不重複。
  const homeWb = { projects: 'project', issues: 'project', txns: 'money', reimb: 'money', occasions: 'operating', rhythms: 'operating', requests: 'signal', commitments: 'commit', contracts: 'money', files: 'project' }[c];
  const inHome = c === 'projects' ? S.wb === 'project' && !S.pmList && S.proj === o.id : c === 'issues' ? S.wb === 'project' && !S.pmList && S.proj === o.p : homeWb === gsHost(S.wb);
  if (inHome) return;
  const host = cur && dr && dr.classList.contains('on') ? dr.querySelector('#drBody') : GS.side || inline;
  if (!host || [...host.querySelectorAll('button')].some(b => /^前往/.test(gsTxt(b)))) return;
  const h = host.querySelector('.dr-h, h4, h3');
  const btn = `<button type="button" class="g23-go" data-g23-go title="${esc(r.path(o))}" aria-label="前往${esc(r.nm)}：${esc(r.path(o))}">${svg('chevronRight', 13)} 前往${esc(c === 'issues' ? '專案' : r.nm)}</button>`;
  if (h) h.insertAdjacentHTML('afterend', btn); else host.insertAdjacentHTML('afterbegin', btn);
  host.querySelector('[data-g23-go]')?.addEventListener('click', () => gsGoRef(c, obj.id));
}

/* 自己從左軌／底部分頁換模組＝換了主題，「回到…」不再成立 */
root.addEventListener('click', e => {
  const t = e.target && e.target.closest ? e.target.closest('#rail .rail-i, [data-g22-tab]') : null;
  if (t && SA.back.length) { SA.back = []; saPaintBack(); }
}, { capture: true, signal: controller.signal });

/* 舊連結：轉到新位置時說「搬家了」（同一張表） */
const saBaseRedirect = opRedirect;
opRedirect = (wb, tab) => {
  const r = saBaseRedirect(wb, tab);
  const item = GS_LEGACY.find(x => x.from && x.from.wb === wb && (!x.from.tabs || x.from.tabs.includes(tab)));
  if (item && (r[0] !== wb || r[1] !== tab)) SA.moved = { name: item.t.replace('（舊）', ''), to: item.to, at: Date.now() };
  return r;
};
/** 模組內的舊分頁（例如容量的流量指標／預測，第 36 輪 setTab 直接轉總表）：一樣查這張表說「搬家了」。 */
const saBaseSetTab = setTab;
setTab = function (i) {
  const item = GS_LEGACY.find(x => x.from && x.from.wb === S.wb && x.from.tabs && x.from.tabs.includes(i));
  if (item) SA.moved = { name: item.t.replace('（舊）', ''), to: item.to, at: Date.now() };
  return saBaseSetTab.apply(this, arguments);
};

/* ------------------------------------------------------------------ */
/* G-20 拒絕卡（取代權限 toast）、遮蔽格說明、檢查器三種狀態、整頁讀不到     */
/* ------------------------------------------------------------------ */
// 只認「整句就是權限說明」的 toast（開頭就是）：成功訊息裡引用到這些字（例如請求內容）不算。
const SA_PERM = /^(?:此操作僅|僅|只有|帳本由負責人|專案成員由負責人|這則你不能改|審核中的任務只有|期的範圍、預算與狀態只有|請專案負責人|你沒有權限|沒有權限)/;
const SA_GONE = /已不存在|可能已刪除|已經不在了/;
function saCloseRefuse() { root.querySelectorAll('[data-g20-refuse]').forEach(el => el.remove()); SA.refuse = null; }
/** 站內請求回覆（G-11）：成員請負責人開放或處理。不走 LINE／Email。 */
function g20Ask(text) {
  if (isOwner()) return;
  const owner = Object.keys(DB.people).find(k => k === 'yz') || Object.keys(DB.people).find(k => k !== DB.me) || 'yz';
  const r = { id: nid('REQ'), from: DB.me, to: owner, day: TODAY, blockId: '', text, kind: 'ask', options: [], via: 'ask', sentAt: Date.now(), replies: [], nudges: [], pinged: {} };
  commit('create', '請求', text, () => {
    DB.requests.push(r);
    return [`已請 <b>${esc(person(owner))}</b> 回覆，24 小時內要回`, '訊號 › 詢問與回覆同步出現'];
  });
  return r;
}
function g20Refuse(message) {
  const text = saStrip(message);
  saCloseRefuse();
  const anchor = SA.anchor && SA.anchor.isConnected ? SA.anchor.closest('button, a, [role="button"], tr, .ssot-stb, .tab, .chip, label') || SA.anchor : null;
  const ask = !isOwner() && VIEWER !== false;
  const el = doc.createElement('div');
  el.className = 'g20-rf';
  el.setAttribute('role', 'alert');
  el.dataset.g20Refuse = '1';
  el.innerHTML = `<div class="g20-rf-h">${svg('lock', 13)}<b>這一步要有權限</b><button type="button" class="g20-rf-x" aria-label="關閉">${svg('x', 12)}</button></div><p>${esc(text)}</p>${ask ? `<button type="button" class="g20-rf-a" data-g20-ask>請${esc(saOwnerName())}處理 ${svg('arrowRight', 12)}</button>` : ''}`;
  (root.querySelector('.app') || root).appendChild(el);
  el.querySelector('.g20-rf-x').addEventListener('click', saCloseRefuse);
  el.querySelector('[data-g20-ask]')?.addEventListener('click', () => {
    g20Ask(`請幫我處理：${text}`);
    el.querySelector('[data-g20-ask]').outerHTML = `<span class="g20-rf-ok">${svg('check', 12)} 已請${esc(saOwnerName())}回覆（訊號 › 詢問與回覆）</span>`;
  });
  saPlace(el, anchor);
  SA.refuse = el;
  clearTimeout(SA.refuseT);
  SA.refuseT = setTimeout(() => { if (SA.refuse === el && !el.matches(':hover') && !el.contains(shadow.activeElement)) saCloseRefuse(); }, 7000);
  return false;
}
/** 浮層貼著 anchor（下方，放不下就上方）；沒有 anchor 就放在中間面板頂端。 */
function saPlace(el, anchor) {
  const w = doc.defaultView;
  const vw = (w && w.innerWidth) || 1280, vh = (w && w.innerHeight) || 800;
  el.style.position = 'fixed';
  const box = el.getBoundingClientRect();
  const bw = box.width || 300, bh = box.height || 110;
  let x = vw / 2 - bw / 2, y = 72;
  if (anchor && anchor.getBoundingClientRect) {
    const a = anchor.getBoundingClientRect();
    if (a.width || a.height) {
      x = Math.min(Math.max(8, a.left), vw - bw - 8);
      y = a.bottom + 6 + bh > vh - 8 ? Math.max(8, a.top - bh - 6) : a.bottom + 6;
    }
  }
  // fixed 的參考框可能是有 backdrop-filter 的祖先：量一次再換算回視窗座標
  el.style.left = x + 'px';
  el.style.top = y + 'px';
  const got = el.getBoundingClientRect();
  if (got.width && (Math.abs(got.left - x) > 1 || Math.abs(got.top - y) > 1)) { el.style.left = (2 * x - got.left) + 'px'; el.style.top = (2 * y - got.top) + 'px'; }
}
const saBaseDeny = deny;
deny = function () { return g20Refuse('此操作僅由作者或指定負責人進行；其他成員可留言協作。'); };
const saBaseRefuse = polishRefuse;
polishRefuse = function (message) { return g20Refuse(message); };
const saBaseToast = toast;
toast = function (msg, ...rest) {
  const text = saStrip(msg);
  if (SA_PERM.test(text)) return g20Refuse(msg);
  if (SA_GONE.test(text)) return g20State('deleted', { msg: text });
  return saBaseToast(msg, ...rest);
};

/* 遮蔽格：鎖＋為什麼看不到＋請負責人開放（只對成員；負責人本來就看得到） */
function saMaskTip(el) {
  root.querySelectorAll('[data-g20-mtip]').forEach(x => x.remove());
  const why = saStrip(el.textContent) || '依 §18 限閱';
  const row = el.closest('tr, .fld, .panel, [data-ssot-key]');
  const name = row ? saStrip((row.querySelector('.ssot-t1, .k, b, h4') || {}).textContent || '') : '';
  // 26h（Owner #84）：「檢視」成員是參與者，只是看不到金額——原因要說對
  const named = name ? DB.projects.find(x => x.t === name) : null;
  const viewOnly = typeof pmIsViewOnly === 'function' && (named ? pmIsViewOnly(named) : S.wb === 'project' && !S.pmList && pmIsViewOnly(P(S.proj)));
  const who = viewOnly ? `你在${name ? `「${esc(name)}」` : '這個專案'}是「檢視」成員：看得到進度、任務與文件。` : name ? `你沒有參與「${esc(name)}」。` : '';
  const tip = doc.createElement('div');
  tip.className = 'g20-mt';
  tip.dataset.g20Mtip = '1';
  tip.setAttribute('role', 'tooltip');
  tip.innerHTML = `<div class="g20-mt-h">${svg('lock', 13)}<b>為什麼看不到</b></div><p>${who}${esc(why)}：依契約 §18，這些數字只有編輯以上的參與者與負責人看得到；伺服器也不會送出它們，不是載入失敗。</p>${isOwner() ? '' : `<button type="button" class="g20-rf-a" data-g20-mask-ask>請${esc(saOwnerName())}開放 ${svg('arrowRight', 12)}</button>`}`;
  (root.querySelector('.app') || root).appendChild(tip);
  tip.querySelector('[data-g20-mask-ask]')?.addEventListener('click', () => {
    g20Ask(`請開放：${name ? name + ' 的' : ''}${why}`);
    tip.querySelector('[data-g20-mask-ask]').outerHTML = `<span class="g20-rf-ok">${svg('check', 12)} 已請${esc(saOwnerName())}回覆</span>`;
  });
  tip.addEventListener('mouseleave', () => tip.remove());
  saPlace(tip, el);
}
function saMarkMasks() {
  root.querySelectorAll('#inner .masked:not([data-g20-mask]), #drawer .masked:not([data-g20-mask])').forEach(el => {
    el.dataset.g20Mask = '1';
    el.tabIndex = 0;
    el.setAttribute('aria-label', saStrip(el.textContent) + '：為什麼看不到');
    el.addEventListener('mouseenter', () => saMaskTip(el));
    el.addEventListener('focus', () => saMaskTip(el));
    el.addEventListener('click', e => { e.stopPropagation(); saMaskTip(el); });
  });
}

/* 檢查器打不開那一筆：已刪除／沒權限／搬家了（右側檢查器原位，不跳頁、不開視窗） */
DRAWERS.g20state = (kind, extra) => {
  const x = extra || {};
  if (kind === 'deleted') {
    return {
      crumb: '已刪除', title: `<span class="g20-st-h">${svg('fileX', 18)} 這一筆已刪除</span>`,
      sub: esc(x.msg ? x.msg + '。' : '') + '30 天內可以從「紀錄」還原。',
      body: `<div class="g20-st-a"><button type="button" class="os-link" data-g20-back>回到清單</button><span>·</span><button type="button" class="os-link" data-g20-restore>去還原</button></div>`,
      foot: '',
      after: () => {
        root.querySelector('[data-g20-back]')?.addEventListener('click', () => closeDrawer());
        root.querySelector('[data-g20-restore]')?.addEventListener('click', () => openSettings(isOwner() ? 'audit' : 'trash'));
      }
    };
  }
  if (kind === 'moved') {
    return {
      crumb: '搬家了', title: `<span class="g20-st-h">${svg('arrowLeftRight', 18)} 這一筆搬家了</span>`,
      sub: `「${esc(x.name || '')}」已併進 ${esc(x.to || '')}；已幫你找到新位置。`,
      body: `<div class="g20-st-a"><button type="button" class="os-link" data-g20-moved>前往新位置 ${svg('arrowRight', 12)}</button></div>`,
      foot: '',
      after: () => root.querySelector('[data-g20-moved]')?.addEventListener('click', () => { closeDrawer(); const s = root.querySelector('#surface'); if (s) s.scrollTop = 0; })
    };
  }
  return {
    crumb: '沒有權限', title: `<span class="g20-st-h">${svg('lock', 18)} 你沒有權限看這一筆</span>`,
    sub: '不顯示標題與金額。需要的話請負責人開放。',
    body: isOwner() ? '' : `<div class="g20-st-a"><button type="button" class="os-link" data-g20-open-ask>請${esc(saOwnerName())}開放 ${svg('arrowRight', 12)}</button></div>`,
    foot: '',
    after: () => root.querySelector('[data-g20-open-ask]')?.addEventListener('click', e => { g20Ask(`請開放一筆${x.what || '資料'}給我看`); e.target.closest('button').outerHTML = `<span class="g20-rf-ok">${svg('check', 12)} 已請${esc(saOwnerName())}回覆</span>`; })
  };
};
function g20State(kind, extra) {
  S.stack.push({ type: 'g20state', id: kind, extra });
  paintDrawer();
  root.querySelector('#drawer')?.classList.add('on');
  root.querySelector('#scrim')?.classList.add('on');
  if (typeof gsSync === 'function') gsSync();
  return false;
}

/* 整頁讀不到：模組畫面丟錯時自動再試 2 次；還是不行才顯示錯誤（其他模組照常可用）。錯誤仍寫進 console。 */
function saErrCode(wb, err) {
  const s = wb + ':' + String(err && err.message || err);
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return 'E-VIEW-' + h.toString(16).slice(0, 4);
}
/* G-19 ①：專案第一次用（還沒有任何專案）——表頭照常，表身是「還沒有專案＋建立第一個專案」，不是整頁說明。 */
if (VIEWS.project) {
  const saBaseProjectView = VIEWS.project;
  VIEWS.project = function (tab) {
    if (space !== 'team' || (DB.projects || []).length) return saBaseProjectView.apply(this, arguments);
    const can = typeof canCreateProject === 'function' ? canCreateProject() : isOwner();
    return `<div class="g19-first-wrap" data-g19-projects><div class="om-head"><div><h3 class="om-title">所有專案</h3></div></div><table class="g19-ft"><thead><tr><th>專案</th><th>階段</th><th>負責</th></tr></thead></table><div class="ssot-empty g19-empty" data-g19="first"><span class="g19-ic">${svg('folder', 26)}</span><b>還沒有專案</b><p>專案是一個客戶案子或內部產品。建立後，日誌、任務、檔案、錢都會掛在它下面。</p>${can ? `<div class="g19-acts"><button type="button" class="btn pri" data-g19-first ${bind('click', () => formProject())}>建立第一個專案</button></div>` : '<p class="g19-dim">請負責人建立第一個專案。</p>'}</div></div>`;
  };
}
Object.keys(VIEWS).forEach(wb => {
  const base = VIEWS[wb];
  if (typeof base !== 'function' || base.saWrapped) return;
  const wrapped = function (tab) {
    let last;
    for (let i = 0; i < 3; i++) {
      try { const out = base.apply(this, arguments); delete SA.viewFail[wb]; return out; } catch (err) { last = err; }
    }
    console.error('[v5] 畫面讀不到', wb, tab, last);
    const code = saErrCode(wb, last);
    SA.viewFail[wb] = code;
    return `<div class="g19-empty g20-err" data-g20-err="${esc(code)}"><span class="g19-ic g20-err-ic">${svg('clock', 26)}</span><b>這一頁暫時讀不到</b><p>已自動重試 2 次。其他模組照常可用。</p><div class="g19-acts"><button type="button" class="btn pri sm" data-g20-retry ${bind('click', () => render())}>再試一次</button><button type="button" class="os-link" data-g20-copy="${esc(code)}">複製錯誤代碼</button></div><p class="g19-dim">代碼 ${esc(code)} · 給負責人看的細節在 Admin</p></div>`;
  };
  wrapped.saWrapped = true;
  VIEWS[wb] = wrapped;
});
root.addEventListener('click', e => {
  const b = e.target && e.target.closest ? e.target.closest('[data-g20-copy]') : null;
  if (!b) return;
  try { doc.defaultView.navigator.clipboard.writeText(b.dataset.g20Copy); } catch { /* 沒有剪貼簿權限：代碼在畫面上 */ }
  b.textContent = '已複製';
}, { signal: controller.signal });

/* 被伺服器擋下的那一列：列下寫原因與已換回的值（G-20 ③，接 G-13 的被拒紀錄） */
function saRejRows() {
  root.querySelectorAll('#inner tr.g20-rej-x').forEach(r => r.remove());
  (GS.rejected || []).forEach(x => {
    const tr = typeof gsRowEl === 'function' ? gsRowEl(x.id) : null;
    if (!tr || tr.tagName !== 'TR' || !tr.parentElement) return;
    const e = GS.edits && GS.edits[gsKey(x.c, x.id)];
    const f = e && e.before && e.fields && [...e.fields][0];
    const was = f && e.before[f] != null ? String(e.before[f]) : '';
    const span = tr.cells.length || 1;
    tr.insertAdjacentHTML('afterend', `<tr class="g20-rej-x" data-g20-rej="${esc(x.id)}"><td colspan="${span}"><div class="g20-rej">${svg('lock', 13)}<div><b>沒改成：${esc(x.reason)}</b>${x.rolledBack ? `<p>${was ? `已換回原本的「${esc(was)}」。` : '已換回伺服器上的值。'}</p>` : ''}${isOwner() ? '' : `<button type="button" class="os-link" data-g20-rej-ask>請${esc(saOwnerName())}處理 ${svg('arrowRight', 12)}</button>`}</div></div></td></tr>`);
    const row = root.querySelector(`#inner [data-g20-rej="${CSS.escape(x.id)}"]`);
    row?.querySelector('[data-g20-rej-ask]')?.addEventListener('click', ev => { g20Ask(`請幫我處理：${x.label}（${x.reason}）`); ev.target.closest('button').outerHTML = `<span class="g20-rf-ok">${svg('check', 12)} 已請${esc(saOwnerName())}回覆</span>`; });
  });
}

/* ------------------------------------------------------------------ */
/* G-19 空狀態：篩選膠囊、篩選後沒有、第一次用、都處理完了                 */
/* ------------------------------------------------------------------ */
let saFiltersNow = null;
function saActiveFilters(cfg) {
  const out = [];
  const chips = cfg.chips || [];
  const on = chips.findIndex(c => c.on);
  if (on > 0 && chips[0] && chips[0].onClick) out.push({ label: chips[on].label, drop: () => chips[0].onClick() });
  (cfg.drops || []).forEach(d => { if (d.value) out.push({ label: `${d.label}：${d.valueLabel || d.value}`, short: d.valueLabel || String(d.value), key: d.label, value: d.value, drop: () => d.onPick && d.onPick('') }); });
  if (cfg.search && cfg.search.value) out.push({ label: `「${cfg.search.value}」`, short: cfg.search.value, key: '搜尋', drop: () => cfg.search.onInput && cfg.search.onInput('') });
  return out;
}
const saBaseFilters = ssotFilters;
ssotFilters = function (cfg) {
  const html = saBaseFilters.apply(this, arguments);
  const active = saActiveFilters(cfg || {});
  saFiltersNow = { cfg, active };
  Promise.resolve().then(() => { saFiltersNow = null; });
  if (!active.length) return html;
  const caps = active.map((a, i) => `<span class="g19-cap">${esc(a.label)}<button type="button" aria-label="拿掉「${esc(a.label)}」" data-g19-drop="${i}" ${bind('click', () => a.drop())}>${svg('x', 11)}</button></span>`).join('');
  return html + `<div class="g19-caps" role="group" aria-label="已套用的篩選"><span class="g19-caps-l">篩選：</span>${caps}</div>`;
};
/** 第一次用（還沒有任何資料、也沒有篩選）與都處理完了：依表格代號。after 的「從商機匯入」「看示例專案」現行沒有，不做。 */
function saDoneHtml() {
  const mine = (DB.requests || []).flatMap(r => (r.replies || []).filter(x => x && x.w === DB.me && x.at && new Date(x.at).toISOString().slice(0, 10) === TODAY).map(x => ({ r, x })));
  const mins = mine.map(({ r, x }) => (r.sentAt && x.at ? Math.max(0, Math.round((x.at - r.sentAt) / 60000)) : null)).filter(v => v != null);
  const dur = m => (m >= 60 ? Math.round(m / 60) + ' 小時' : m + ' 分鐘');
  const fact = mine.length ? `今天回了 ${mine.length} 則${mins.length ? `，最快 ${dur(Math.min(...mins))}、最慢 ${dur(Math.max(...mins))}` : ''}` : '今天還沒有要你回的事';
  const end = dadd(TODAY, 3);
  const next = (DB.issues || []).filter(i => i && i.due && i.due > TODAY && i.due <= end && !/Done|完成|Cancel/.test(i.st || '') && (isOwner() || i.owner === DB.me)).sort((a, b) => String(a.due).localeCompare(String(b.due))).slice(0, 5);
  const list = next.length ? `<div class="g19-next"><div class="g19-nh">接下來 3 天</div><table class="g19-nt"><thead><tr><th>日期</th><th>項目</th><th>誰</th></tr></thead><tbody>${next.map(i => `<tr data-g19-next="${esc(i.id)}"><td>${esc(String(i.due).slice(5).replace('-', '/'))}</td><td>${esc(((P(i.p) || {}).t ? (P(i.p) || {}).t + ' · ' : '') + i.t)}</td><td>${esc(person(i.owner))}</td></tr>`).join('')}</tbody></table></div>` : '';
  return `<div class="g19-empty" data-g19="done"><span class="g19-ic g19-ok">${svg('check', 28)}</span><b>都處理完了</b><p>${esc(fact)}</p>${list}<button type="button" class="os-link g19-hl" data-g19-handled>已處理的在左樹「處理紀錄」</button></div>`;
}
const SA_FIRST = {
  pmMt: { when: () => !(DB.projects || []).length, html: () => `<div class="g19-empty" data-g19="first"><span class="g19-ic">${svg('folder', 26)}</span><b>還沒有專案</b><p>專案是一個客戶案子或內部產品。建立後，日誌、任務、檔案、錢都會掛在它下面。</p><div class="g19-acts"><button type="button" class="btn pri" data-g19-first ${bind('click', () => formProject())}>建立第一個專案</button></div></div>` },
  srMaster: { when: () => true, html: saDoneHtml },
};
// 都處理完了的兩個入口：接下來那一列點了在右側打開；處理紀錄
root.addEventListener('click', e => {
  const t = e.target && e.target.closest ? e.target : null;
  const row = t && t.closest('[data-g19-next]');
  if (row && typeof DRAWERS !== 'undefined' && DRAWERS.issue) { openDrawer('issue', row.dataset.g19Next); return; }
  if (t && t.closest('[data-g19-handled]') && typeof srGo === 'function') srGo('handled');
}, { signal: controller.signal });
/** G-19 ②：篩選後沒有時的一句事實（最近一筆是什麼、在什麼狀態）。只用這個人看得到的資料（DB 已過伺服器關卡）。 */
const SA_FACT_TABLES = new Set(['opMaster', 'pmTk', 'pmMt', 'sdRemind', 'srMaster']);
function saFact(cfg, active) {
  const md = d => (/^\d{4}-\d{2}-\d{2}/.test(String(d || '')) ? String(d).slice(5, 10).replace('-', '/') : '');
  const who = active.map(a => a.value).find(v => v && DB.people && DB.people[v]);
  if (cfg.id === 'pmMt') {
    const list = (DB.projects || []).filter(p => !who || p.owner === who);
    const last = list.slice().sort((a, b) => String(b.start || '').localeCompare(String(a.start || '')))[0];
    return last ? `${who ? person(who) + ' 目前沒有符合的專案。' : ''}最近一個是「${last.t}」，狀態 ${last.status || '商機'}。` : '';
  }
  if (cfg.id === 'srMaster') {
    const list = (DB.requests || []).filter(r => !who || r.from === who || r.to === who).sort((a, b) => (b.sentAt || 0) - (a.sentAt || 0));
    const last = list[0];
    return last ? `最近一則是 ${person(last.from)} 問「${String(typeof rqText === "function" ? rqText(last) : last.text || '').slice(0, 24)}」${last.firstReplyAt ? '，已回覆' : ''}。` : '';
  }
  const list = (DB.issues || []).filter(t => t && (!who || t.owner === who));
  const done = t => /Done|完成|已完成/.test(String(t.st || ''));
  const last = list.filter(t => t.due).sort((a, b) => String(b.due).localeCompare(String(a.due)))[0];
  if (!last) return who ? `${person(who)} 目前沒有任何項目。` : '';
  return `${who ? person(who) + ' 目前沒有符合的項目。' : ''}最近一筆是 ${md(last.due)} ${last.t}${done(last) ? '，已完成' : '，狀態 ' + (last.st || '未開始')}。`;
}

const saBaseTable = ssotTable;
ssotTable = function (cfg) {
  // G-21／G-22：專案總表點一列（含點專案名稱）＝快速檢視：桌機與平板是右側檢查器、手機是底部抽屜，不直接換頁；
  // 快覽裡的「前往專案」才進去。鍵盤 Enter 照舊直接進專案。
  if (cfg && (cfg.id === 'pmMt' || cfg.id === 'pmMtMine') && typeof cfg.onRow === 'function') {
    const baseRow = cfg.onRow;
    cfg = { ...cfg, onRow: (r, how) => { const out = baseRow(r, how); if (how && how.open && how.via === 'click' && r && r.p) setTimeout(() => saQuick(r.p.id), 0); return out; } };
    arguments[0] = cfg;
  }
  // G-20：成員的「我參與的專案」也有這兩欄——看得到財務的（參與工作或帶領）顯示試算，其餘（例如只被設成檢視）鎖格＋為什麼。
  // G-20（Owner #77）：成員總表一打開就列出所有看得到的專案（after「你參與 2 個 · 看得到 4 個」）；
  // 沒參與的那幾列只有名稱與狀態，金額格是鎖。「我負責的」篩選不加。沒參與專案的金額與交易伺服器一律不送。
  const mineChip = !saFiltersNow || !saFiltersNow.cfg || !Array.isArray(saFiltersNow.cfg.chips) || !!(saFiltersNow.cfg.chips[0] && saFiltersNow.cfg.chips[0].on);
  if (cfg && cfg.id === 'pmMtMine' && mineChip && Array.isArray(cfg.rows)) {
    const have = new Set(cfg.rows.map(r => r && r.p && r.p.id));
    const q = String((saFiltersNow && saFiltersNow.cfg && saFiltersNow.cfg.search && saFiltersNow.cfg.search.value) || '').trim().toLowerCase();
    const extra = (DB.projects || []).filter(p => p && !have.has(p.id) && (!q || [p.t, p.client, p.next].join(' ').toLowerCase().includes(q))).map(p => ({ key: 'pj:' + p.id, p, group: pmGroupOf(p).st, title: p.t, pending: [], late: false, saOutside: true }));
    cfg = { ...cfg, rows: cfg.rows.concat(extra).sort(typeof pmIxSort === 'function' ? pmIxSort : () => 0) };
    arguments[0] = cfg;
  }
  if (cfg && cfg.id === 'pmMtMine' && Array.isArray(cfg.cols) && !cfg.cols.some(c => c.k === 'g20rev')) {
    const at = cfg.cols.findIndex(c => c.k === 'role');
    const add = saMoneyCols();
    cfg = { ...cfg, cols: at >= 0 ? [...cfg.cols.slice(0, at + 1), ...add, ...cfg.cols.slice(at + 1)] : cfg.cols.concat(add) };
    arguments[0] = cfg;
  }
  const html = saBaseTable.apply(this, arguments);
  const rows = (cfg && cfg.rows) || [];
  if (rows.length) return html;
  const defaultEmpty = `<div class="ssot-empty">${esc(cfg.empty || '沒有符合篩選的項目')}</div>`;
  if (!html.includes(defaultEmpty)) return html;
  const f = saFiltersNow;
  let state = '';
  if (f && f.active.length) {
    const names = f.active.map(a => a.short || a.label.replace(/^「|」$/g, '')).join(' · ');
    const last = f.active[f.active.length - 1];
    const all = f.active.slice();
    const fact = SA_FACT_TABLES.has(String(cfg.id || '')) ? saFact(cfg, f.active) : '';
    const line = fact || (cfg.empty && cfg.empty !== '沒有符合篩選的項目' ? cfg.empty : '');
    state = `<div class="g19-empty" data-g19="filtered"><span class="g19-ic">${svg('filter2', 26)}</span><b>沒有符合「${esc(names)}」的項目</b>${line ? `<p data-g19-fact>${esc(line)}</p>` : ''}<div class="g19-acts"><button type="button" class="g19-pri" data-g19-clear ${bind('click', () => all.slice().reverse().forEach(a => a.drop()))}>清除全部篩選</button>${all.length > 1 ? `<button type="button" class="os-link" data-g19-one ${bind('click', () => last.drop())}>只拿掉「${esc(last.key || last.label)}」</button>` : ''}</div></div>`;
  } else {
    const fx = SA_FIRST[String(cfg.id || '')];
    state = fx && fx.when() ? fx.html() : `<div class="g19-empty g19-quiet" data-g19="none"><b>${esc(cfg.empty || '沒有符合篩選的項目')}</b></div>`;
  }
  // 還是這張表的空狀態（保留 ssot-empty：別處找「表格的空狀態」用同一個 class）
  return html.replace(defaultEmpty, state.replace('class="g19-empty', 'class="ssot-empty g19-empty'));
};

/* ⌘K 搜尋沒結果：找不到「…」、找過哪些、建立任務、寫進日誌、問 AI、拼字相近 */
function saSimilar(q) {
  const grams = [];
  for (let i = 0; i < q.length - 1; i++) grams.push(q.slice(i, i + 2).toLowerCase());
  if (!grams.length) return [];
  return (cmdkItems || []).filter(i => !i.gsLegacy && i.t && grams.some(g => String(i.t).toLowerCase().includes(g))).slice(0, 3);
}
function saWriteJournal(q) {
  if (space !== 'team') switchSpace('team');
  nav('journal', 0);
  setTimeout(() => {
    const ed = root.querySelector('#inner [contenteditable="true"]');
    if (ed) { ed.focus(); try { doc.execCommand && doc.execCommand('insertText', false, q); } catch { /* 沒有 execCommand：游標已經在日誌裡 */ } }
  }, 80);
}
function saCreateTask(q) {
  if (space !== 'team') return;
  if (typeof formIssue === 'function') formIssue(null);
  setTimeout(() => { const t = root.querySelector('#f_t, #formModalWrap input[type="text"], #drawer input[type="text"]'); if (t && !t.value) { t.value = q; t.dispatchEvent(new Event('input', { bubbles: true })); } }, 30);
}
let saMissSel = -1;
const keepMissSel = () => saMissSel;
const saBaseFilterCmdk = filterCmdk;
filterCmdk = function (q) {
  saMissSel = cmdkSel;
  const out = saBaseFilterCmdk.apply(this, arguments);
  const query = String(q || '').trim().replace(/^[>#]/, '').trim();
  const hits = runtime._hits || [];
  const real = hits.filter(i => !i.gsCreate && !i.gsAsk);
  const missBefore = GS.ckMissQ || '';
  GS.ckMiss = query && !real.length ? query : '';
  GS.ckMissQ = GS.ckMiss;
  if (GS.ckMiss && space === 'team') {
    runtime._hits = [
      { g: '找不到', t: `建立任務「${query}」`, h: '⌘Enter', ic: 'plus', gsCreate: true, d: '建立一個新任務，標題先帶入你打的字。', run: () => saCreateTask(query) },
      { g: '找不到', t: '寫進今天的日誌', h: '', ic: 'journal', gsCreate: true, d: '在今天的日誌寫下這一行。', run: () => saWriteJournal(query) },
      { g: '找不到', t: '問 AI：可能是什麼的舊名稱？', h: '', ic: 'sparkles', gsAsk: true, run: () => gsAskAi(query) },
    ];
    // 第 26 輪 V13：沒結果時不預選任何一項，Enter 不會直接建立；↓ 選了哪一項，Enter 才執行那一項（⌘Enter＝建立任務照舊）。
    // 同一個查詢（按 ↑↓ 重畫）保留目前的選取。
    cmdkSel = missBefore === GS.ckMiss ? Math.max(-1, Math.min(keepMissSel(), runtime._hits.length - 1)) : -1;
    gsRenderCmdk(runtime._hits);
  }
  return out;
};
const saBaseRenderCmdk = gsRenderCmdk;
gsRenderCmdk = function (hits) {
  saBaseRenderCmdk.apply(this, arguments);
  const list = root.querySelector('#cmdkList');
  if (!list || !GS.ckMiss) return;
  list.querySelectorAll('.cmdk-g').forEach(g => { if (gsTxt(g) === '找不到') g.remove(); });
  list.insertAdjacentHTML('afterbegin', `<div class="g19-ck" data-g19-ck><b>找不到「${esc(GS.ckMiss)}」</b><span>找過：專案、任務、日誌、交易、檔案、人</span></div>`);
  const sim = saSimilar(GS.ckMiss);
  if (sim.length) {
    list.insertAdjacentHTML('beforeend', `<div class="g19-ck-sim"><span>拼字相近：</span>${sim.map((s, i) => `<button type="button" class="g19-cap" data-g19-sim="${i}">${esc(s.t)}</button>`).join('')}</div>`);
    list.querySelectorAll('[data-g19-sim]').forEach(b => b.addEventListener('click', () => { const s = sim[+b.dataset.g19Sim]; closeCmdk(); s.run(); }));
  }
};
// 沒結果時 ⌘Enter＝建立任務（第一個動作）
root.addEventListener('keydown', e => {
  if (!GS.ckMiss || e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return;
  const t = e.composedPath ? e.composedPath()[0] : e.target;
  if (!t || t.id !== 'cmdkInput') return;
  e.preventDefault();
  e.stopImmediatePropagation();
  const q = GS.ckMiss;
  closeCmdk();
  saCreateTask(q);
}, { capture: true, signal: controller.signal });

/* ------------------------------------------------------------------ */
/* G-21 平板：麵包屑下拉＝左樹；檢查器浮在右側（可釘住）；被蓋住的欄 hover 顯示 */
/* ------------------------------------------------------------------ */
function saOwnTree() { return root.querySelector('#inner nav.om-tree:not(.jd-tree)'); }
const saBaseOpenPages = gsOpenPages;
gsOpenPages = function (anchor) {
  const tree = saOwnTree();
  if (GS.wide || !tree) return saBaseOpenPages.apply(this, arguments);
  // 這個模組自己的左樹（平板與手機收起來了）：下拉就是它。點項目＝按原本那顆。
  const items = [...tree.querySelectorAll('.om-th, .om-ti')];
  const firstTh = items[0] && items[0].classList.contains('om-th') && gsTxt(items[0]) === gsModName();
  const html = (firstTh ? '' : `<div class="gs-ph">${esc(gsModName())}</div>`) + items.map((el, i) => el.classList.contains('om-th') ? `<div class="gs-ph g21-th">${esc(gsTxt(el))}</div>` : `<button type="button" role="menuitem" class="gs-pi${el.classList.contains('on') ? ' on' : ''}${el.closest('.om-sub') ? ' sub' : ''}" data-g21-ti="${i}">${esc(gsLabel(el))}${gsTxt(el.querySelector('em')) ? `<em>${esc(gsTxt(el.querySelector('em')))}</em>` : ''}</button>`).join('');
  const el = gsOpenPop('pages', anchor, html, 'below', 'g21-pages');
  if (!el) return;
  el.querySelectorAll('[data-g21-ti]').forEach(b => b.addEventListener('click', () => { gsClosePop(); items[+b.dataset.g21Ti].click(); }));
  el.querySelector('.gs-pi.on, .gs-pi')?.focus();
};
function saPaintPin() {
  const side = saTablet() ? root.querySelector('#inner .ssot-split.open > aside.ssot-insp') : null;
  const bar = root.querySelector('#drawer.on') ? root.querySelector('#drawer .gs-itabs') : side ? (side.querySelector('.ssot-insp-crumb') || side) : root.querySelector('#drawer .gs-itabs');
  if (!bar) return;
  root.querySelectorAll('[data-g21-pin]').forEach(x => { if (x.parentElement !== bar) x.remove(); });
  let b = bar.querySelector('[data-g21-pin]');
  const show = !saPhone() && !gsCanDock();
  if (!show) { b?.remove(); root.classList.remove('g21-pinned'); return; }
  if (!b) {
    b = doc.createElement('button');
    b.type = 'button';
    b.className = 'gs-ix g21-pin';
    b.dataset.g21Pin = '1';
    b.innerHTML = svg('pinLc', 14);
    b.addEventListener('click', () => { SA.pin = !SA.pin; saPaintPin(); });
    const fold = bar.querySelector('[data-gs-ifold]');
    if (fold) bar.insertBefore(b, fold); else bar.appendChild(b);
  }
  b.classList.toggle('on', SA.pin);
  b.setAttribute('aria-pressed', String(SA.pin));
  b.title = SA.pin ? '取消釘住（檢查器浮在表格上）' : '釘住（表格讓出右側，不被蓋住）';
  b.setAttribute('aria-label', b.title);
  root.classList.toggle('g21-pinned', SA.pin && !!(root.querySelector('#drawer.on') || side));
}
/** 浮著的檢查器蓋住表格最右的欄：滑到那一列時，被蓋住的欄位值顯示在檢查器左緣。 */
root.addEventListener('mouseover', e => {
  const dr = root.querySelector('#drawer.on:not(.gs-docked)') || (saTablet() ? root.querySelector('#inner .ssot-split.open > aside.ssot-insp') : null);
  const tr = e.target && e.target.closest ? e.target.closest('#inner tr.ssot-r') : null;
  root.querySelectorAll('[data-g21-tip]').forEach(x => x.remove());
  if (!dr || !tr || SA.pin || saPhone()) return;
  const edge = dr.getBoundingClientRect().left;
  const table = tr.closest('table');
  const heads = table ? [...table.querySelectorAll('thead th')] : [];
  const hid = [...tr.cells].map((td, i) => ({ td, i })).filter(({ td }) => { const r = td.getBoundingClientRect(); return r.width && r.left + r.width / 2 > edge; });
  const parts = hid.map(({ td, i }) => [gsTxt(heads[i]), gsTxt(td)]).filter(([k, v]) => k && v);
  if (!parts.length) return;
  const tip = doc.createElement('div');
  tip.className = 'g21-tip';
  tip.dataset.g21Tip = '1';
  tip.innerHTML = parts.map(([k, v]) => `<div><em>${esc(k)}</em><b>${esc(v)}</b></div>`).join('');
  (root.querySelector('.app') || root).appendChild(tip);
  const r = tr.getBoundingClientRect();
  tip.style.position = 'fixed';
  tip.style.top = r.top + 'px';
  tip.style.left = Math.max(8, edge - (tip.getBoundingClientRect().width || 160) - 8) + 'px';
}, { signal: controller.signal });

/* ------------------------------------------------------------------ */
/* G-22 手機：頂端全域列、底部 5 分頁、建立浮鈕、位置抽屜、底部抽屜          */
/* ------------------------------------------------------------------ */
// 第 26i 輪（Owner #83）：手機換模組只靠底部分頁——AI 與設定也在這一列，位置抽屜不放模組
const SA_TABS = ['journal', 'operating', 'project', 'money', 'signal', 'ai'];
const saSettingsOn = () => { const top = S.stack && S.stack[S.stack.length - 1]; return !!top && top.type === 'settings'; };
(function saMount() {
  const app = root.querySelector('.app');
  if (!app) return;
  app.insertAdjacentHTML('afterbegin', `<header class="g22-top" aria-label="全域列"><button type="button" class="g22-mod" data-g22-loc aria-haspopup="dialog" aria-expanded="false"><b data-g22-modname></b>${svg('chevronDown', 14)}</button><span class="g22-sp"></span><button type="button" class="g22-ib" data-g22-search aria-label="搜尋">${svg('search', 19)}</button><button type="button" class="g22-ib" data-g22-bell aria-label="通知">${svg('bell', 19)}<i data-g22-bn hidden></i></button><button type="button" class="g22-av" data-g22-acct aria-label="帳號"></button><span class="g22-prev" data-g22-prev hidden>預覽</span></header>`);
  app.insertAdjacentHTML('beforeend', `<nav class="g22-tabs" aria-label="模組"></nav><button type="button" class="g22-fab" data-g22-fab aria-label="建立">${svg('plus', 22)}</button>`);
  app.querySelector('[data-g22-loc]').addEventListener('click', () => saLoc());
  app.querySelector('[data-g22-search]').addEventListener('click', () => openCmdk());
  app.querySelector('[data-g22-bell]').addEventListener('click', () => root.querySelector('#noticeBtn')?.click());
  app.querySelector('[data-g22-acct]').addEventListener('click', () => root.querySelector('#userBtn')?.click());
  app.querySelector('[data-g22-fab]').addEventListener('click', () => polishCreate());
  // 底部抽屜的把手（上滑全高、下滑收起）
  const dr = root.querySelector('#drawer');
  if (dr) dr.insertAdjacentHTML('afterbegin', '<div class="g22-grab" data-g22-grab aria-hidden="true"></div>');
})();
function saRailBtn(wb) { return gsRailButtons().find(b => gsRailWb(b) === wb) || null; }
function saPaintPhone() {
  const app = root.querySelector('.app');
  if (!app) return;
  const top = app.querySelector('.g22-top');
  if (!top) return;
  top.querySelector('[data-g22-modname]').textContent = gsModName() || '';
  const n = gsTxt(root.querySelector('#noticeN'));
  const bn = top.querySelector('[data-g22-bn]');
  bn.textContent = n && n !== '0' ? n : '';
  bn.hidden = !n || n === '0';
  top.querySelector('[data-g22-acct]').innerHTML = `<span class="av ${(ME() || {}).cls || ''}">${esc((ME() || {}).s || '')}</span>`;
  const prev = root.querySelector('.gs-preview');
  const tag = top.querySelector('[data-g22-prev]');
  tag.hidden = !prev || prev.hidden;
  if (prev) tag.title = gsTxt(prev);
  top.querySelector('[data-g22-loc]').setAttribute('aria-expanded', String(SA.loc));
  const tabs = app.querySelector('.g22-tabs');
  const items = SA_TABS.map(wb => {
    const b = saRailBtn(wb);
    const w = WB.find(x => x.id === wb);
    if (!b || !w) return null;
    const bdg = b.querySelector('.bdg');
    const cls = bdg ? [...bdg.classList].filter(c => /^gs-b-/.test(c)).join(' ') : '';
    const n = bdg ? gsTxt(bdg) : '';
    return { wb, on: space === 'team' && gsHost(S.wb) === wb && !saSettingsOn(), body: `${svg(w.ic || 'goto', 19)}<span>${esc(w.nm)}</span>${n ? `<i class="${cls}">${esc(n)}</i>` : ''}` };
  }).filter(Boolean);
  if (typeof openSettings === 'function') items.push({ wb: 'settings', on: saSettingsOn(), body: `${svg('wrench', 19)}<span>設定</span>` });
  // 26i fix3：內容沒變就只換高亮，不重寫按鈕——抽屜在 pointerdown 時關掉、這裡跟著重畫，
  // 若把手指下的按鈕換掉，click 會落空（設定開著時點別的分頁要點兩次）
  const sig = items.map(x => x.wb + '\u0001' + x.body).join('\u0002');
  if (tabs.dataset.sig !== sig) {
    tabs.dataset.sig = sig;
    tabs.innerHTML = items.map(x => `<button type="button" class="g22-t" data-g22-tab="${x.wb}" aria-current="false">${x.body}</button>`).join('');
    tabs.querySelectorAll('[data-g22-tab]').forEach(b => b.addEventListener('click', () => saTab(b.dataset.g22Tab)));
  }
  items.forEach(x => {
    const b = tabs.querySelector(`[data-g22-tab="${x.wb}"]`);
    if (!b) return;
    b.classList.toggle('on', x.on);
    b.setAttribute('aria-current', x.on ? 'page' : 'false');
  });
  root.classList.toggle('g22-personal', space !== 'team');
  // 26i：AI 從底部分頁進得去之後，建立浮鈕不能蓋住 AI 輸入框的「送出」——AI 頁不放浮鈕（建立仍在 ⌘K／C）
  root.classList.toggle('g22-ai', space === 'team' && gsHost(S.wb) === 'ai');
}
// 26i fix2：設定（或任何抽屜）關掉之後，底部分頁的高亮回到目前的模組
const saBaseCloseDrawer = closeDrawer;
closeDrawer = function () {
  const out = saBaseCloseDrawer.apply(this, arguments);
  if (saPhone()) saPaintPhone();
  return out;
};
function saTab(wb) {
  if (wb === 'settings') { openSettings('basic'); saPaintPhone(); return; }
  if (saSettingsOn() && typeof closeDrawer === 'function') closeDrawer(true);
  if (space !== 'team') switchSpace('team');
  // 成員的金流分頁只到「我的報帳」（#25）；負責人照模組自己的落點。
  if (wb === 'money' && !isOwner() && typeof cfGo === 'function') { cfGo('mine'); return; }
  saRailBtn(wb)?.click();
}
/* 位置抽屜＝桌面的左樹（＋圓展｜個人、AI、通知、帳號） */
function saLocHtml() {
  const tree = saOwnTree();
  let items = '';
  if (tree) items = [...tree.querySelectorAll('.om-th, .om-ti')].map((el, i) => el.classList.contains('om-th') ? `<div class="g22-lt">${esc(gsTxt(el))}</div>` : `<button type="button" class="g22-li${el.classList.contains('on') ? ' on' : ''}${el.closest('.om-sub') ? ' sub' : ''}" data-g22-ti="${i}"><span>${esc(gsLabel(el))}</span>${gsTxt(el.querySelector('em')) ? `<em>${esc(gsTxt(el.querySelector('em')))}</em>` : ''}</button>`).join('');
  else items = `<div class="g22-lt">${esc(gsModName())}</div>` + gsFlatEntries().filter(e => e.button !== false || e.on).map((e, i) => `<button type="button" class="g22-li${e.on ? ' on' : ''}${e.parent ? ' sub' : ''}" data-g22-pg="${i}"><span>${esc(e.label)}</span>${e.count ? `<em>${esc(e.count)}</em>` : ''}</button>`).join('');
  const n = gsTxt(root.querySelector('#noticeN'));
  return `<div class="g22-loc-bd" data-g22-loc-bd></div><div class="g22-loc" role="dialog" aria-label="位置" data-g22-locd><div class="g22-grab" aria-hidden="true"></div><div class="g22-lb">${items}</div>
    <div class="g22-lf"><div class="g22-sw" role="group" aria-label="空間"><button type="button" class="${space === 'team' ? 'on' : ''}" data-g22-space="team">圓展空間</button><button type="button" class="${space !== 'team' ? 'on' : ''}" data-g22-space="personal">個人空間</button></div></div>
    <div class="g22-lx"><button type="button" class="g22-lr" data-g22-notice>${svg('bell', 16)}<span>通知</span>${n && n !== '0' ? `<i>${esc(n)}</i>` : ''}</button><button type="button" class="g22-lr" data-g22-me><span class="av ${(ME() || {}).cls || ''}">${esc((ME() || {}).s || '')}</span><span>${esc(person(DB.me))} · 帳號</span></button></div></div>`;
}
function saLoc(on) {
  SA.loc = on == null ? !SA.loc : !!on;
  root.querySelectorAll('[data-g22-locd],[data-g22-loc-bd]').forEach(el => el.remove());
  root.querySelector('[data-g22-loc]')?.setAttribute('aria-expanded', String(SA.loc));
  if (!SA.loc) return;
  const app = root.querySelector('.app');
  app.insertAdjacentHTML('beforeend', saLocHtml());
  const tree = saOwnTree();
  const items = tree ? [...tree.querySelectorAll('.om-th, .om-ti')] : [];
  const flat = gsFlatEntries().filter(e => e.button !== false || e.on);
  app.querySelector('[data-g22-loc-bd]').addEventListener('click', () => saLoc(false));
  app.querySelectorAll('[data-g22-ti]').forEach(b => b.addEventListener('click', () => { saLoc(false); items[+b.dataset.g22Ti]?.click(); }));
  app.querySelectorAll('[data-g22-pg]').forEach(b => b.addEventListener('click', () => { saLoc(false); gsGo(flat[+b.dataset.g22Pg].el); }));
  app.querySelectorAll('[data-g22-space]').forEach(b => b.addEventListener('click', () => { saLoc(false); gsSwitchSpace(b.dataset.g22Space); }));
  app.querySelector('[data-g22-notice]').addEventListener('click', () => { saLoc(false); root.querySelector('#noticeBtn')?.click(); });
  app.querySelector('[data-g22-me]').addEventListener('click', () => { saLoc(false); root.querySelector('#userBtn')?.click(); });
}
/* 底部抽屜：上滑全高、下滑收起／回半高、左右滑上一筆／下一筆 */
function saStep(dir) {
  const rows = [...root.querySelectorAll('#inner tr.ssot-r[data-ssot-key]')];
  const at = rows.findIndex(r => r.classList.contains('on') || r.getAttribute('aria-selected') === 'true');
  const next = rows[at + dir];
  if (next) next.click();
}
root.addEventListener('touchstart', e => {
  if (!saPhone()) return;
  const t = e.composedPath ? e.composedPath()[0] : e.target;
  const sheet = t && t.closest && t.closest('#drawer.on, .ssot-split.open > aside.ssot-insp');
  if (!sheet) { SA.touch = null; return; }
  const p = e.touches[0];
  SA.touch = { x: p.clientX, y: p.clientY, grab: !!t.closest('[data-g22-grab], .dr-top, .ssot-insp-crumb'), sheet };
}, { passive: true, signal: controller.signal });
root.addEventListener('touchend', e => {
  const s = SA.touch;
  SA.touch = null;
  if (!s || !saPhone()) return;
  const p = e.changedTouches[0], dx = p.clientX - s.x, dy = p.clientY - s.y;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) { saStep(dx < 0 ? 1 : -1); return; }
  if (!s.grab) return;
  if (dy < -40) { SA.sheetFull = true; root.classList.add('g22-full'); }
  else if (dy > 60) { if (SA.sheetFull) { SA.sheetFull = false; root.classList.remove('g22-full'); } else closeDrawer(); }
}, { passive: true, signal: controller.signal });

/* 平板／手機：空間切換收進帳號選單（左軌放不下） */
const saBaseAcctHtml = accountMenuHtml;
accountMenuHtml = function () {
  const html = saBaseAcctHtml.apply(this, arguments);
  if (!saTablet() && !saPhone()) return html;
  return html.replace('<div class="acct-sep"></div>', `<div class="gs-am-r g21-space"><span>空間</span><div class="seg"><button type="button" class="${space === 'team' ? 'on' : ''}" ${bind('click', () => { closeAccountMenu(); gsSwitchSpace('team'); })}>圓展</button><button type="button" class="${space !== 'team' ? 'on' : ''}" ${bind('click', () => { closeAccountMenu(); gsSwitchSpace('personal'); })}>個人</button></div></div><div class="acct-sep"></div>`);
};

/* ------------------------------------------------------------------ */
/* G-21／G-22 專案快覽（右側檢查器／底部抽屜）：照 after 的中文欄位，「前往專案」是唯一的主按鈕；     */
/* 成員沒有財務權限時「錢」整段是鎖卡；「編輯階段」只有專案負責人能按（其他人按了出拒絕卡，G-20 ④）。     */
/* ------------------------------------------------------------------ */
function saQuick(pid) {
  if (!P(pid)) return;
  openDrawer('g21proj', pid, true);
  // 焦點留在表格（選取列跟著）：J／K 換列、Enter 直接進專案
  setTimeout(() => { const tbl = root.querySelector('#inner [data-ssot-tbl="pmMt"], #inner [data-ssot-tbl="pmMtMine"]'); if (tbl && typeof tbl.focus === 'function') tbl.focus({ preventScroll: true }); }, 0);
}
DRAWERS.g21proj = pid => {
  const p = P(pid);
  if (!p) return { crumb: '專案', title: '找不到這個專案', sub: '', body: '', foot: '' };
  const kv = (k, v) => `<div class="g21-kv"><span>${esc(k)}</span><div>${v}</div></div>`;
  const pending = typeof pmLinked === 'function' ? pmLinked(p.id).filter(x => !x.done) : [];
  const late = pending.filter(x => x.late).length;
  const role = !isOwner() && typeof pmrMyRole === 'function' ? pmrMyRole(p) : '';
  const finance = isOwner() || can('projectFinance', p.id);
  const lead = typeof pmCanEditProject === 'function' ? pmCanEditProject(p) : isOwner();
  const money = finance
    ? kv('未稅收入', `<span class="ssot-money">${esc(nt(revenue(p.id)))}</span>`) + kv('可分配毛利', `<span class="ssot-chip warn">試算</span> <span class="ssot-money">${esc(nt(gross(p.id)))}</span>`)
    : `<div class="g21-lockcard" data-g20-moneylock>${svg('lock', 14)}<div><b>金額限參與者查看（§18）</b><p>${typeof pmIsViewOnly === 'function' && pmIsViewOnly(p) ? '你在這個專案是「檢視」：看得到進度、任務與文件；金額只給編輯以上的參與者與負責人。' : ''}不是載入失敗，是權限；伺服器也不會送出這些數字。</p></div></div>`;
  const body = `<button type="button" class="g23-go g21-go" data-g21-go title="前往 專案 › ${esc(p.t)}">${svg('chevronRight', 13)} 前往專案</button>
    <div class="g21-sub">${esc([p.no, p.status || '商機', p.owner ? '負責 ' + person(p.owner) : ''].filter(Boolean).join(' · '))}</div>
    ${kv('階段', `<span class="ssot-st muted">${esc((typeof pmStageLine === 'function' && pmStageLine(p)) || '未分期')}</span>`)}
    ${kv('負責', esc(p.owner ? person(p.owner) : '—'))}
    ${kv('下一步', esc(p.next || '還沒寫下一步'))}
    ${kv('待處理', esc(pending.length ? `${pending.length} 件${late ? ` · ${late} 件逾期` : ''}` : '沒有'))}
    ${role ? kv('你的角色', `<span class="ssot-dim">${esc(role)}${finance ? '' : ' · 可看進度'}</span>`) : ''}
    <div class="g21-h">錢</div>${money}
    ${/* 第 26c 輪：沒權限的人不畫（原本按了才出拒絕卡） */ lead ? `<div class="g21-acts"><button type="button" class="os-link" data-g21-stage>${svg('pen', 12)} 編輯階段</button></div>` : ''}`;
  return {
    crumb: '專案', title: esc(p.t), sub: '', body, foot: '',
    after: () => {
      root.querySelector('[data-g21-go]')?.addEventListener('click', () => gsGoRef('projects', p.id));
      const stage = root.querySelector('[data-g21-stage]');
      stage?.setAttribute('title', '到計劃調整期與階段');
      stage?.addEventListener('click', () => (lead ? (closeDrawer(), typeof pmmGo === 'function' ? pmmGo(p.id, 'plan') : pmOpen(p.id)) : g20Refuse('只有專案負責人可以調整階段與期的範圍。')));
    }
  };
};
// 點專案名稱也先開快覽（名稱按鈕原本直接進專案）
root.addEventListener('click', e => {
  const t = e.target && e.target.closest ? e.target.closest('[data-ssot-tbl="pmMt"] .pm-mt-name[data-pm-open], [data-ssot-tbl="pmMtMine"] .pm-mt-name[data-pm-open]') : null;
  if (!t) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  // 讓這一列照常被選取（onRow 會開快覽）；名稱所在的格子代按一次
  const td = t.closest('td');
  if (td) td.click(); else saQuick(t.dataset.pmOpen);
}, { capture: true, signal: controller.signal });

/* ------------------------------------------------------------------ */
/* G-20 專案總表：未稅收入／可分配毛利。負責人與參與者看帳本試算；沒參與的成員看到鎖格＋「為什麼」 */
/* （沒參與的專案，伺服器本來就不送它的交易：數字算不出來，也不在前端）                          */
/* ------------------------------------------------------------------ */
function saMoneyCols() {
  const cell = (r, kind) => {
    const pid = r && r.p && r.p.id;
    if (!pid) return '';
    if (!isOwner() && !can('projectFinance', pid)) return MASK('限參與者');
    const v = kind === 'rev' ? revenue(pid) : gross(pid);
    return `<span class="ssot-money">${esc(nt(v))}</span>`;
  };
  return [
    { k: 'g20rev', label: '未稅收入', type: 'html', w: '108px', minWidth: 84, priority: 2, get: r => cell(r, 'rev') },
    { k: 'g20gross', label: '可分配毛利', type: 'html', w: '108px', minWidth: 84, priority: 2, get: r => cell(r, 'gross') },
  ];
}
if (typeof pmmCols === 'function') {
  const saBasePmmCols = pmmCols;
  pmmCols = function () {
    const cols = saBasePmmCols.apply(this, arguments);
    if (cols.some(c => c.k === 'g20rev')) return cols;
    const add = saMoneyCols();
    const at = cols.findIndex(c => c.k === 'who');
    return at >= 0 ? [...cols.slice(0, at + 1), ...add, ...cols.slice(at + 1)] : cols.concat(add);
  };
}

/* ------------------------------------------------------------------ */
/* Owner #62：頂端逾期橫幅拿掉 → 逾期在通知鈴（浮層最上面一段、就地回覆）與各模組列內      */
/* ------------------------------------------------------------------ */
function saBellLate() {
  const pop = root.querySelector('#sdPop');
  if (!pop) return;
  pop.querySelector('[data-g62-late]')?.remove();
  const late = typeof gsLateList === 'function' ? gsLateList() : [];
  if (!late.length) return;
  const html = `<div class="g62-late" data-g62-late><div class="g62-h">${svg('clock', 13)} 逾期 ${late.length} 則</div>${late.slice(0, 4).map(r => {
    const mine = r.to === DB.me;
    return `<div class="g62-i" data-g62-rq="${esc(r.id)}"><span class="g62-b">逾期 ${esc(rqOver(r))}</span><span class="g62-t" title="${esc(rqText(r))}">${esc(mine ? person(r.from) + ' 問「' + rqText(r) + '」' : '你問 ' + person(r.to) + '「' + rqText(r) + '」')}</span>${mine ? `<button type="button" class="btn sm pri" data-g62-reply="${esc(r.id)}">回覆</button>` : `<button type="button" class="btn sm" data-g62-nudge="${esc(r.id)}">追蹤回覆</button>`}</div>`;
  }).join('')}</div>`;
  const head = pop.querySelector('.sd-bell-h');
  if (head) head.insertAdjacentHTML('afterend', html); else pop.insertAdjacentHTML('afterbegin', html);
  pop.querySelectorAll('[data-g62-reply]').forEach(b => b.addEventListener('click', () => { const id = b.dataset.g62Reply; if (typeof sdPopClose === 'function') sdPopClose(); gsOpenReply(id, root.querySelector('#noticeBtn')); }));
  pop.querySelectorAll('[data-g62-nudge]').forEach(b => b.addEventListener('click', () => { rqNudge(b.dataset.g62Nudge); saBellLate(); }));
}
if (typeof sdBell === 'function') {
  const saBaseBell = sdBell;
  sdBell = function () { const out = saBaseBell.apply(this, arguments); saBellLate(); return out; };
}
if (typeof paintNoticeBadge === 'function') {
  const saBaseBadge = paintNoticeBadge;
  // 鈴的徽章：未讀與逾期取大的；有逾期就是紅色（has-late），打開過也不會消失，直到回覆。
  paintNoticeBadge = function () {
    saBaseBadge.apply(this, arguments);
    const el = root.querySelector('#noticeN');
    const late = typeof gsLateList === 'function' ? gsLateList().filter(r => r.to === DB.me).length : 0;
    const btn = root.querySelector('#noticeBtn');
    btn?.classList.toggle('has-late', late > 0);
    if (btn) btn.setAttribute('aria-label', '通知' + (late ? `（逾期 ${late} 則）` : ''));
    if (el && late && !(+el.textContent > 0)) { el.textContent = String(late); el.style.display = 'grid'; }
  };
}

/* ------------------------------------------------------------------ */
/* 掛勾                                                                */
/* ------------------------------------------------------------------ */
listen('keydown', e => {
  if (e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
  if (e.key === 'Escape' && root.querySelector('[data-g20-refuse]')) { saCloseRefuse(); return; }
  if (e.key === 'Escape' && SA.loc) { e.preventDefault(); saLoc(false); return; }
  if ((e.metaKey || e.ctrlKey) && e.key === '[' && !gsTyping(e.target)) { if (SA.back.length) { e.preventDefault(); gsGoBack(); } }
});
root.addEventListener('pointerdown', e => {
  const t = e.composedPath ? e.composedPath()[0] : e.target;
  // 手機：底部抽屜開著時點抽屜外（變暗的地方）＝收起（遮罩不擋點擊，底下的按鈕照樣按得到）
  if (saPhone() && !root.classList.contains('jx-mob') && t && t.closest && root.querySelector('#drawer.on:not(.jo-dock)') && !t.closest('#drawer, [data-g20-refuse], [data-g20-mtip], .gs-pop, #cmdkWrap, #modalWrap, #formModalWrap')) closeDrawer();
  if (SA.refuse && t && t.closest && !t.closest('[data-g20-refuse]')) saCloseRefuse();
  if (t && t.closest && !t.closest('[data-g20-mtip], [data-g20-mask]')) root.querySelectorAll('[data-g20-mtip]').forEach(x => x.remove());
}, { signal: controller.signal });
/** 手機底部抽屜（模組檢查器）：手機上中間面板不做毛玻璃（backdrop-filter 會讓 fixed 跟著捲動），抽屜貼齊視窗底部。 */
function saPlaceSheet() {
  const el = saPhone() && !root.classList.contains('jx-mob') ? root.querySelector('#inner .ssot-split.open > aside.ssot-insp') : null;
  root.classList.toggle('g22-sheet', !!el || (saPhone() && !!root.querySelector('#drawer.on')));
}
const saBaseEnhance = enhanceView;
enhanceView = function () {
  saBaseEnhance.apply(this, arguments);
  root.classList.toggle('g21-tab', saTablet());
  saMarkMasks();
  saRejRows();
  // 「看得到的」時，成員總表底下那句「沒參與的不會出現」改成實情（只列名稱與狀態，金額、檔案、備註不給）
  // 成員總表（Owner #77）：底下說明照實寫、頁首計數「你參與 N 個 · 看得到 M 個」
  const lockLine = root.querySelector('#inner [data-pmr-lockline] > div > div');
  if (lockLine && !lockLine.dataset.g20) { lockLine.dataset.g20 = '1'; lockLine.textContent = '沒有參與的專案只列名稱與狀態；金額、檔案與備註伺服器不給，格子是鎖。'; }
  const cap = root.querySelector('#inner .pmr-mine .om-head .ssot-cap');
  if (cap && !cap.dataset.g20 && typeof pmIsMember === 'function') { cap.dataset.g20 = '1'; cap.textContent = `專案 · 你參與 ${(DB.projects || []).filter(pmIsMember).length} 個 · 看得到 ${(DB.projects || []).length} 個`; }
  saPaintPhone();
  saPaintBack();
  saPlaceSheet();
  if (SA.moved && Date.now() - SA.moved.at < 1500) { const m = SA.moved; SA.moved = null; setTimeout(() => g20State('moved', m), 0); }
};
const saBasePaintInspector = gsPaintInspector;
gsPaintInspector = function () {
  const out = saBasePaintInspector.apply(this, arguments);
  saInjectGo();
  saPaintPin();
  saMarkMasks();
  saPlaceSheet();
  // 專案快覽開著（桌機以外）：頁內的檢查器（例如成員的「我的待處理」）暫時收起，關掉快覽再回來，主欄不被兩個面板夾扁
  const topDrawer = S.stack.length ? S.stack[S.stack.length - 1] : null;
  root.classList.toggle('g21-quick', !saPhone() && !!root.querySelector('#drawer.on:not(.gs-docked)') && !!topDrawer && topDrawer.type === 'g21proj');
  // 1101～1279：抽屜開著時中間面板讓出右側（並排，不蓋表格）
  const wideSide = gsMedia('(min-width: 1101px) and (max-width: 1279px)') === true;
  root.classList.toggle('g21-side', wideSide && !!root.querySelector('#drawer.on:not(.gs-docked):not(.os-set-on)'));
  // 頁頂右側每次 gsSync 都重畫（gsPaintHead 在檢查器之前）：「回到○○ ⌘[」跟著補回去
  if (SA.back.length && !root.querySelector('[data-g23-back]')) saPaintBack();
  if (!root.querySelector('#drawer.on')) { SA.sheetFull = false; root.classList.remove('g22-full'); }
  return out;
};
if (doc.defaultView) doc.defaultView.addEventListener('resize', () => { root.classList.toggle('g21-tab', saTablet()); if (!saPhone() && SA.loc) saLoc(false); saPaintPhone(); }, { signal: controller.signal });
