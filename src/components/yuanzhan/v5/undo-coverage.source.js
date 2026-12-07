/* ==================================================================
   全域外殼延後項（新版介面第 46 輪 · docx G-15、G-17 · Owner #56、#66）

   ① 刪除確認改成貼著按鈕的小浮層（G-17）：
      各模組仍走原型的 confirmDelete（專案裡的期／階段／里程碑／任務／會議／頻道／訊息／資料夾，
      連結、交易、事件、報帳、檔案、履行紀錄、交付標準……）。這裡把它換成共用的 ifConfirm：
      貼著剛按的那顆按鈕、不罩灰，寫「30 天內可以從「紀錄」還原」（第 40 輪起刪除是軟刪除）。
      原本那一句「刪了會怎樣」（例如「底下的任務不會被刪除」）保留成浮層裡的一行。
      找不到剛按的按鈕（鍵盤快捷、程式呼叫）時退回原本的彈窗。伺服器的刪除守門完全不變。

   ② 「剛剛做的事」補齊（G-15）：
      commit() 有傳復原函式的才進得了「剛剛做的事」；很多主要編輯（任務、里程碑、節奏、活動、承諾、
      交易草稿、議題、日誌物件……）沒傳。這裡替沒傳的 commit 自動產生一個：記下這一筆碰過的列在
      commit 之前的樣子，復原時只把那幾列換回去（新增的拿掉、刪掉的放回原位、改過的換回舊值）。
      資料庫模式下，比對的起點與終點就是存檔管線的基準線，所以復原送出的變更剛好落在原本那一筆的列上
      （伺服器只收原本那幾列，見 operating-undo.service）。日誌的行內編輯有自己的編輯器復原，不納入。
   ================================================================== */

const UC = { depth: 0, click: null, clickAt: 0, hist: [] };
const UC_SKIP_COLLECTIONS = new Set(['journal', 'privateJournal']);
const UC_CLICK_FRESH_MS = 1500;

/* ------------------------------------------------------------------ */
/* ① 刪除確認                                                           */
/* ------------------------------------------------------------------ */
/* 最近幾次點擊（新的在前）。刪除常常是「⋯／⌄ → 刪除」：按的那一項在選單裡，選單一關它就被藏起來或拿掉
   （位置全 0）。所以錨點從這串裡往回找第一顆「還在、看得見、不在暫時浮層裡」的按鈕＝打開選單的那顆。 */
const UC_TRANSIENT = '.gs-pop, .fb-popwrap, #fbPop, .ssot-pop-wrap, .ssot-pop, [role="menu"], [role="listbox"], .if-menu, .if-confirm';
const UC_ANCHOR_MAX_MS = 30000;
UC.hist = [];
root.addEventListener('click', e => {
  const b = e.target && e.target.closest ? e.target.closest('button, [role="button"], [role="menuitem"], [role="option"]') : null;
  if (!b) return;
  const r = b.getBoundingClientRect ? b.getBoundingClientRect() : null;
  UC.click = b;
  UC.clickAt = Date.now();
  UC.hist.unshift({ el: b, at: UC.clickAt, transient: !!b.closest(UC_TRANSIENT), rect: r && r.width && r.height ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height } : null, popAnchor: b.closest('.gs-pop') && typeof GS !== 'undefined' ? GS.popAnchor : null });
  if (UC.hist.length > 6) UC.hist.length = 6;
}, { capture: true, signal: controller.signal });

/** 這個環境有沒有排版（測試用的 jsdom 一律回 0 大小）：沒有排版就不拿大小判斷看不看得見。 */
function ucHasLayout() {
  const r = doc.documentElement && doc.documentElement.getBoundingClientRect ? doc.documentElement.getBoundingClientRect() : null;
  return !!(r && r.width);
}
/** 看得見：還在文件裡、沒被藏起來（不在關掉的浮層裡）、有大小、在視窗內。 */
function ucVisible(el) {
  if (!el || !el.isConnected || !el.getBoundingClientRect) return false;
  if (el.closest('[inert], [hidden], [aria-hidden="true"]')) return false;
  if (!ucHasLayout()) return true;
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return false;
  const vw = (doc.defaultView && doc.defaultView.innerWidth) || 1440, vh = (doc.defaultView && doc.defaultView.innerHeight) || 900;
  return !(r.bottom < 0 || r.right < 0 || r.top > vh || r.left > vw);
}
/** 錨點：剛剛（1.5 秒內）一定要有一次點擊；從最近往回找第一顆看得見、不在暫時浮層裡的按鈕。都沒有就用剛按那一下的位置（點擊當下記下的）。 */
function ucPickAnchor() {
  const now = Date.now();
  if (!UC.hist.length || now - UC.hist[0].at > UC_CLICK_FRESH_MS) return null;
  for (const h of UC.hist) {
    if (now - h.at > UC_ANCHOR_MAX_MS) break;
    if (h.popAnchor && ucVisible(h.popAnchor) && !h.popAnchor.closest(UC_TRANSIENT)) return h.popAnchor;
    if (!h.transient && ucVisible(h.el)) return h.el;
  }
  const r = UC.hist[0].rect;
  if (!r) return null;
  // 按鈕已經不在了：用點擊當下的位置當錨點（不會落到左上角）。
  return ucGhost(r);
}
/** 沒有實體按鈕時的錨點（點擊當下的位置、或固定的位置）。gsOpenPop 的「點外面就關」會問 contains，一併補上。 */
function ucGhost(r) {
  return { getBoundingClientRect: () => r, closest: () => null, contains: () => false, setAttribute() {}, removeAttribute() {}, isConnected: true, ucGhost: true };
}
/**
 * 第 49b 輪（C-07）：找不到剛按的那顆按鈕（鍵盤快捷、程式呼叫）也不再退回置中彈窗。
 * 依序貼著：目前焦點所在的那個元素（鍵盤操作時就是那一列或那顆按鈕）→ 開著的檢查器標題列 → 中間面板上緣。
 */
function ucFallbackAnchor() {
  const a = (shadow && shadow.activeElement) || null;
  if (a && a !== root && root.contains(a) && !a.closest(UC_TRANSIENT) && ucVisible(a)) return a;
  for (const sel of ['#drawer.on .dr-head', '#drawer.on .gs-ihead', '.ssot-insp .ssot-insp-crumb', '#inner .om-head', '#inner']) {
    const el = root.querySelector(sel);
    if (el && ucVisible(el)) return el;
  }
  const vw = (doc.defaultView && doc.defaultView.innerWidth) || 1440;
  const x = Math.round(vw / 2);
  return ucGhost({ left: x - 160, right: x + 160, top: 56, bottom: 64, width: 320, height: 8 });
}
/* 刪掉的東西能不能從「已刪除」（設定 › 我的設定）還原：整列刪除的（任務、里程碑、活動、交易……）可以；
   只是某一列裡的一項（交付標準、履行紀錄、證據庫裡的檔案）或沒有存進資料庫的舊時間線事件不行，
   那幾種寫「10 分鐘內可以按「復原」」（剛剛做的事的期限），不寫做不到的 30 天。 */
const UC_SUB_WHAT = new Set(['交付標準', '履行紀錄', '檔案', '事件']);
const UC_SUB_TITLE = new Set(['刪除這筆紀錄']);
/* AI 對話不在營運的「已刪除」裡、也沒有「復原」：只寫它自己那一句（內容保存在系統裡），不寫還原期限。 */
const UC_NOLINE_WHAT = new Set(['對話']);
const UC_RESTORE_LINE = '30 天內可以從「紀錄」還原。';
const UC_UNDO_LINE = '10 分鐘內可以按「復原」。';

const ucText = html => String(html || '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

const ucBaseConfirmDelete = confirmDelete;
confirmDelete = function (what, name, ripple, onOk) {
  if (typeof ifConfirm !== 'function' || typeof gsOpenPop !== 'function') return ucBaseConfirmDelete(what, name, ripple, onOk);
  const anchor = ucPickAnchor() || ucFallbackAnchor();
  let note = ucText(ripple);
  // 階段刪除：資料庫模式下伺服器把底下的里程碑移到專案的「執行」階段（沒有就建一個），不是「未分階段」。
  if (what === '階段' && ucLive()) note = '底下的里程碑不會被刪除，會移到這個專案的「執行」階段。';
  _pendingOk = onOk;
  ifConfirm(anchor, {
    title: `刪除「${ucText(name)}」？`,
    body: UC_NOLINE_WHAT.has(what) ? esc(note) : `${note ? esc(note) + '<br>' : ''}<span class="ssot-dim">${UC_SUB_WHAT.has(what) ? UC_UNDO_LINE : UC_RESTORE_LINE}</span>`,
    bodyHtml: true,
    verb: '刪除',
    cls: 'uc-del',
    onConfirm: () => runPending(),
    onCancel: () => { _pendingOk = null; }
  });
  ucKeepAnchorVisible(anchor);
};
/**
 * 一律貼著錨點擺：下方放得下就放下方，否則放上方（不蓋住按鈕）；按鈕在左半邊靠左緣、在右半邊靠右緣。
 * 共用 ifConfirm 只會往下放、放不下就被夾回視窗內，可能蓋住按鈕；錨點位置不對時也絕不落到左上角。
 */
function ucKeepAnchorVisible(anchor) {
  const el = root.querySelector('.gs-pop.if-confirm.uc-del');
  if (!el || !anchor || !anchor.getBoundingClientRect) return;
  const a = anchor.getBoundingClientRect();
  if (!a.width && !a.height && !a.left && !a.top) return; // 沒有排版（測試環境）：維持共用元件的位置
  const vw = (doc.defaultView && doc.defaultView.innerWidth) || 1440, vh = (doc.defaultView && doc.defaultView.innerHeight) || 900;
  const w = Math.min(el.offsetWidth || 320, vw - 16), h = el.offsetHeight || 140;
  let x = a.left < vw / 2 ? a.left : a.right - w;
  x = Math.max(8, Math.min(x, vw - w - 8));
  let y = a.bottom + 6;
  if (y + h > vh - 8) y = a.top - h - 6 >= 8 ? a.top - h - 6 : Math.max(8, vh - h - 8);
  el.style.left = Math.round(x) + 'px';
  el.style.top = Math.round(y) + 'px';
}

/* 第 49b 輪（C-07）：其他還在用別種確認的刪除也收進同一個浮層。 */
/* 營運檢查器 ⋯ 裡的「刪除活動」「刪除節奏」與承諾的「刪除這筆紀錄」原本是 ssotStatusPop 的「刪除／取消」兩個選項；
   形狀固定（第一個 v='del' 紅色、第二個 v='' 取消、標題以「刪除」開頭），認得出來就改走 ifConfirm，
   onPick('del') 照舊由原本的程式執行（權限、commit 都不變）。 */
if (typeof ssotStatusPop === 'function') {
  const ucBaseStatusPop = ssotStatusPop;
  ssotStatusPop = function (anchor, cfg) {
    const o = (cfg && cfg.options) || [];
    const del = o.length === 2 && o[0].v === 'del' && o[0].tone === 'danger' && o[1].v === '' && /^刪除/.test((cfg && cfg.title) || '');
    if (!del || !anchor || typeof ifConfirm !== 'function' || typeof gsOpenPop !== 'function') return ucBaseStatusPop.apply(this, arguments);
    const line = UC_SUB_TITLE.has(cfg.title) ? UC_UNDO_LINE : UC_RESTORE_LINE;
    ifConfirm(anchor, {
      title: cfg.title + '？',
      body: `${o[0].hint ? esc(o[0].hint) + '<br>' : ''}<span class="ssot-dim">${line}</span>`,
      bodyHtml: true,
      verb: '刪除',
      cls: 'uc-del',
      onConfirm: () => cfg.onPick && cfg.onPick('del')
    });
    ucKeepAnchorVisible(anchor);
  };
}
/* 打字確認（只有不可逆的才要）找不到按鈕時同樣貼著焦點或檢查器，不開置中彈窗。 */
if (typeof typeToConfirm === 'function') {
  const ucBaseTypeToConfirm = typeToConfirm;
  typeToConfirm = function (title, desc, word, onOk) {
    if (IF.lastClick && IF.lastClick.isConnected) return ucBaseTypeToConfirm.apply(this, arguments);
    if (typeof ifConfirm !== 'function' || typeof gsOpenPop !== 'function') return ucBaseTypeToConfirm.apply(this, arguments);
    _pendingOk = onOk;
    ifConfirm(ucFallbackAnchor(), { title, body: desc, word, verb: '確認', onConfirm: () => runPending() });
  };
}
/* 文案裡的「紀錄」就是入口：點了到 設定 › 我的設定 › 已刪除（30 天內你能還原的列）。不另加說明字。 */
if (typeof ifConfirm === 'function') {
  const ucBaseIfConfirm = ifConfirm;
  ifConfirm = function (anchor, o) {
    const out = ucBaseIfConfirm.apply(this, arguments);
    ucTrashLink(o);
    return out;
  };
}
function ucTrashLink(o) {
  const cb = root.querySelector('.gs-pop.if-confirm .if-cb');
  if (!cb || cb.querySelector('[data-uc-trash]') || typeof openSettings !== 'function') return;
  const walker = doc.createTreeWalker(cb, 4);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const i = n.nodeValue.indexOf('天內可以從「紀錄」還原');
    if (i < 0) continue;
    const at = n.nodeValue.indexOf('紀錄', i);
    const tail = n.splitText(at);
    tail.nodeValue = tail.nodeValue.slice(2);
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = 'btn link uc-trash';
    b.dataset.ucTrash = '';
    b.textContent = '紀錄';
    b.setAttribute('aria-label', '紀錄：打開「已刪除」');
    b.addEventListener('click', e => {
      e.stopPropagation();
      if (typeof gsClosePop === 'function') gsClosePop();
      if (typeof IF !== 'undefined') IF.conf = null;
      _pendingOk = null;
      if (o && o.onCancel) o.onCancel();
      openSettings('trash');
    });
    tail.parentNode.insertBefore(b, tail);
    return;
  }
}
/* 文件物件（議題、Standup…）的刪除原本是瀏覽器原生的 confirm()（置中）：改走同一個 confirmDelete。 */
if (typeof deleteDocObject === 'function') {
  const ucBaseDeleteDoc = deleteDocObject;
  deleteDocObject = function (id) {
    const target = (DB.docObjects || []).find(d => d.id === id);
    if (!target || (typeof docWritable === 'function' && !docWritable(target))) return ucBaseDeleteDoc.apply(this, arguments);
    // 已經在浮層確認過了：原本的刪除照跑，那一句原生 confirm() 這一次直接回「是」（不改原本的刪除程式）。
    const hosts = [...new Set([doc.defaultView, globalThis].filter(Boolean))];
    confirmDelete(target.type === 'agenda' ? '議題' : '物件', target.title || '未命名', '日誌中的卡片也將一併移除。', () => {
      const saved = hosts.map(h => h.confirm);
      hosts.forEach(h => (h.confirm = () => true));
      try { ucBaseDeleteDoc(id); } finally { hosts.forEach((h, i) => (h.confirm = saved[i])); }
    });
  };
}

/* ------------------------------------------------------------------ */
/* ② 自動產生的復原                                                     */
/* ------------------------------------------------------------------ */
/**
 * 比對的起點與終點。資料庫模式用存檔管線的滾動基準線（commit 前後），所以碰到的列＝送出的那一筆命令的列；
 * 原型模式沒有基準線，就在 commit 前後各快照一次（先改資料才呼叫 commit 的那種，原型模式只換回 apply 裡改的）。
 */
const ucLive = () => typeof OP_LIVE !== 'undefined' && !!OP_LIVE;
function ucBefore() {
  return ucLive() ? OP_BASELINE || opSnap() : snapshotCollections(DB);
}
function ucAfter(before) {
  return ucLive() ? OP_BASELINE || before : snapshotCollections(DB);
}
function ucRowsOf(collection) {
  const v = DB[collection];
  return Array.isArray(v) ? v : null;
}
function ucFind(collection, id) {
  const rows = ucRowsOf(collection);
  if (!rows) return -1;
  return rows.findIndex(r => r && typeof r === 'object' && identifyRow(collection, r) === id);
}
function ucReplace(target, value) {
  for (const k of Object.keys(target)) if (!(k in value)) delete target[k];
  Object.assign(target, value);
  return target;
}
/** 把這幾列換回 before 的樣子。只碰 changes 列出的列。 */
function ucRestore(before, changes) {
  for (const c of changes) {
    if (UC_SKIP_COLLECTIONS.has(c.collection)) continue;
    const prevJson = (before[c.collection] || {})[c.id];
    const prev = prevJson == null ? null : JSON.parse(prevJson);
    if (c.collection === 'cashConfig') {
      if (DB.cashConfig && typeof DB.cashConfig === 'object') ucReplace(DB.cashConfig, prev || {});
      continue;
    }
    const rows = ucRowsOf(c.collection);
    if (!rows) {
      // 以鍵為身分的集合（例如每人一份的設定）
      const map = DB[c.collection];
      if (!map || typeof map !== 'object') continue;
      if (!prev) delete map[c.id];
      else if (map[c.id] && typeof map[c.id] === 'object') ucReplace(map[c.id], prev);
      else map[c.id] = prev;
      continue;
    }
    const at = ucFind(c.collection, c.id);
    if (c.op === 'create') {
      // 這一筆新增的：拿掉
      if (at >= 0) rows.splice(at, 1);
      continue;
    }
    if (!prev) continue;
    if (at >= 0) {
      ucReplace(rows[at], prev);
      continue;
    }
    // 這一筆刪掉的：放回原本的位置（排在它前面那一列之後）
    const order = Object.keys(before[c.collection] || {});
    let pos = 0;
    for (let i = order.indexOf(c.id) - 1; i >= 0; i--) {
      const j = ucFind(c.collection, order[i]);
      if (j >= 0) { pos = j + 1; break; }
    }
    rows.splice(pos, 0, prev);
  }
}

const ucBaseCommit = commit;
commit = function (op, ent, label, apply, undoFn) {
  if (undoFn || UC.depth > 0) return ucBaseCommit.call(this, op, ent, label, apply, undoFn);
  const ctx = { before: null, changes: null };
  const auto = function () {
    if (!ctx.changes || !ctx.changes.length) return;
    ucRestore(ctx.before, ctx.changes);
  };
  auto.ucAuto = true;
  UC.depth += 1;
  let out;
  try {
    ctx.before = ucBefore();
    out = ucBaseCommit.call(this, op, ent, label, apply, auto);
  } finally {
    UC.depth -= 1;
  }
  try {
    const after = ucAfter(ctx.before);
    ctx.changes = diffCollections(ctx.before, after).filter(c => !UC_SKIP_COLLECTIONS.has(c.collection));
  } catch (err) {
    console.error('[undo-coverage] diff failed', err);
    ctx.changes = [];
  }
  // 第 49b 輪：跨模組「這筆變了」（ui-actions 的 objChanged）沿用這一次比出來的列，不再整份序列化一次。
  UC.seq = (UC.seq || 0) + 1;
  UC.lastChanges = ctx.changes;
  // 沒有碰到任何可以換回去的列（例如只改了日誌、或只是畫面狀態）：不給「復原」。
  if (!ctx.changes.length) ucDropUndo(auto);
  return out;
};
/** 這一筆其實沒有東西可以復原：從「剛剛做的事」拿掉，提示上的「復原」與倒數圈也收掉。 */
function ucDropUndo(fn) {
  if (typeof GU === 'undefined') return;
  const entry = GU.list.find(e => e.undoFn === fn);
  if (!entry) return;
  GU.list = GU.list.filter(e => e !== entry);
  const el = root.querySelector(`#toasts [data-gu-entry="${entry.id}"]`);
  if (el) el.querySelectorAll('button.undo, .gu-ring').forEach(n => n.remove());
}
