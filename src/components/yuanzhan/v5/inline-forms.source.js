/* ==================================================================
   共用表單與確認（新版介面第 25 輪 · docx G-17）

   各模組自己的表單由各自輪次採用；這一層只提供共用元件，並套在兩處示範：
   - 專案 › 任務：表格最下面的「＋」列（取代表格上方的快速新增框）。
   - 設定 › 成員與席位：停用／恢復的確認改成貼著按鈕的小浮層。

   ① 列內新增：ssotTable({ …, addRow: { key, placeholder, chips, onCreate, canOpen } })
      表格最下面一列：打標題，必要欄位以膠囊顯示（負責、期限…）。
      Enter 建立、Tab 下一欄、⌘Enter 建立並在右邊打開、Esc 取消；注音組字中不送出。
      onCreate({ title, values, open }) 回傳字串＝驗證錯誤，顯示在那一列（不走 toast）。
   ② 確認浮層：ifConfirm(anchor, { title, body, verb, restoreDays, word, onConfirm, steps })
      貼著按鈕的小浮層，不罩灰。restoreDays 有給才寫「N 天內可以從「紀錄」還原」；
      只有不可逆的動作（word）才要打字確認。
   顏色走 token，圖示只用 svg()。
   ================================================================== */

const IF = { rows: {}, conf: null, lastClick: null };
I.moreH ??= '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>';
I.trash ??= '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>';

/* ------------------------------------------------------------------ */
/* ① 列內新增                                                            */
/* ------------------------------------------------------------------ */
function ifRowState(a) {
  const st = IF.rows[a.key] || (IF.rows[a.key] = { values: {}, err: '' });
  for (const c of a.chips || []) if (!(c.k in st.values)) st.values[c.k] = c.value == null ? '' : c.value;
  return st;
}
function ifChipText(c, v) {
  const shown = c.fmt ? c.fmt(v) : c.kind === 'date' ? (v ? String(v).slice(5).replace('-', '/') : '') : ((c.options || []).find(o => o.v === v) || {}).label || '';
  return shown ? `${c.label} · ${shown}` : c.label;
}
function ifChipHtml(a, c, v) {
  const ctl = c.kind === 'date'
    ? `<input type="date" class="if-cs" aria-label="${esc(c.label)}" value="${esc(v || '')}" ${bind('change', (e, el) => ifChipSet(a, c, el.value, el))}>`
    : `<select class="if-cs" aria-label="${esc(c.label)}" ${bind('change', (e, el) => ifChipSet(a, c, el.value, el))}>${(c.options || []).map(o => `<option value="${esc(o.v)}"${o.v === v ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`;
  return `<span class="if-chip${v ? ' on' : ''}" data-if-chip="${esc(c.k)}"><span class="if-cl">${esc(ifChipText(c, v))}</span>${ctl}</span>`;
}
function ifChipSet(a, c, v, el) {
  const st = ifRowState(a);
  st.values[c.k] = v;
  const chip = el.closest('.if-chip');
  if (chip) { chip.classList.toggle('on', !!v); const t = chip.querySelector('.if-cl'); if (t) t.textContent = ifChipText(c, v); }
  ifPreview(a);
}
/* 右側「新任務 · 正在建立」（after G-17 ③）：打字時右側檢查器先顯示這一筆的預覽；清空或 Esc 收回原本的內容。
   只是畫面上的預覽，沒有存任何東西；Enter／⌘Enter 建立後由模組自己重畫成正式的檢查器。 */
function ifPreview(a) {
  if (!a.preview || !a.previewTarget) return;
  const host = root.querySelector(a.previewTarget);
  if (!host) return;
  const input = root.querySelector(`[data-if-add="${CSS.escape(a.key)}"] .if-in`);
  const title = String((input && input.value) || '').trim();
  let el = host.querySelector(':scope > .if-preview');
  if (!title) {
    if (el) el.remove();
    host.classList.remove('if-previewing');
    return;
  }
  if (!el) {
    el = doc.createElement('div');
    el.className = 'if-preview';
    el.setAttribute('aria-live', 'polite');
    el.dataset.ifPreview = a.key;
    host.appendChild(el);
  }
  host.classList.add('if-previewing');
  el.innerHTML = a.preview({ title, values: { ...ifRowState(a).values } });
}
function ifAddRowHtml(a, span) {
  const st = ifRowState(a);
  const hint = ['Enter 建立', 'Tab 下一欄', a.canOpen ? '⌘Enter 建立並在右邊打開' : '', 'Esc 取消'].filter(Boolean).join(' · ');
  return `<tr class="if-add-tr" data-if-add="${esc(a.key)}"><td colspan="${span}">
    <div class="if-add${st.err ? ' bad' : ''}" ${bind('keydown', (e, el) => ifAddKey(a, e, el))}>
      <span class="if-plus" aria-hidden="true">${svg('plus', 14)}</span>
      <input type="text" class="if-in" placeholder="${esc(a.placeholder || '新增一筆')}" aria-label="${esc(a.label || a.placeholder || '新增一筆')}" autocomplete="off" ${a.inputAttrs || ''} ${bind('input', () => ifPreview(a))}>
      <span class="if-chips">${(a.chips || []).map(c => ifChipHtml(a, c, st.values[c.k])).join('')}</span>
    </div>
    <div class="if-err" role="alert">${esc(st.err || '')}</div>
    <div class="if-hint">${esc(hint)}</div>
  </td></tr>`;
}
function ifAddKey(a, e, box) {
  if (e.isComposing || e.keyCode === 229) return;
  const input = box.querySelector('.if-in');
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    const st = ifRowState(a);
    st.err = '';
    st.values = {};
    ifRowState(a);
    if (input) { input.value = ''; input.blur(); }
    ifPreview(a);
    box.classList.remove('bad');
    const err = box.parentElement && box.parentElement.querySelector('.if-err');
    if (err) err.textContent = '';
    return;
  }
  if (e.key !== 'Enter') return;
  e.preventDefault();
  e.stopPropagation();
  ifAddCreate(a, box, !!(e.metaKey || e.ctrlKey) && !!a.canOpen);
}
function ifAddCreate(a, box, open) {
  const input = box.querySelector('.if-in');
  const st = ifRowState(a);
  const title = String((input && input.value) || '').trim();
  const fail = msg => {
    st.err = msg;
    box.classList.add('bad');
    const err = box.parentElement && box.parentElement.querySelector('.if-err');
    if (err) err.textContent = msg;
    if (input) input.focus();
  };
  if (!title) return fail(a.required || '先打一個標題');
  // 建好之後表格會重畫：焦點回到新的那一列，可以接著打下一筆（⌘Enter 則交給右邊的檢查器）。
  if (!open) runtime._afterRender = () => { const again = root.querySelector(`[data-if-add="${CSS.escape(a.key)}"] .if-in`); if (again) again.focus(); };
  // 建立時表格會重畫：膠囊先回到預設值，重畫出來的新一列就是空的；驗證沒過再放回去。
  const values = { ...st.values };
  st.err = '';
  st.values = {};
  ifRowState(a);
  const res = a.onCreate({ title, values, open });
  if (typeof res === 'string' && res) { runtime._afterRender = null; st.values = values; return fail(res); }
  if (input && input.isConnected) input.value = '';
}
/* ssotTable 多兩個選項：addRow（列內新增）、rowAction（列尾的「…」→ 動作 → 貼著的確認浮層）。沒給的表格完全不變。 */
const ifBaseTable = ssotTable;
ssotTable = function (cfg) {
  let html = ifBaseTable(cfg);
  if (!cfg) return html;
  if (cfg.rowAction) html = ifRowActions(cfg, html);
  if (!cfg.addRow) return html;
  const span = (cfg.cols || []).filter(c => !(cfg.compact && c.opt)).length + (cfg.pick ? 1 : 0);
  const at = html.lastIndexOf('</tbody>');
  return at < 0 ? html : html.slice(0, at) + ifAddRowHtml(cfg.addRow, span) + html.slice(at);
};
/* 列尾「…」：只放在 can(row) 為真的列（沒權限的列沒有入口；伺服器同樣會擋）。 */
function ifRowActions(cfg, html) {
  const act = cfg.rowAction;
  for (const r of cfg.rows || []) {
    if (act.can && !act.can(r)) continue;
    const key = `data-ssot-key="${esc(r.key)}"`;
    const at = html.indexOf(key);
    if (at < 0) continue;
    const end = html.indexOf('</td></tr>', at);
    if (end < 0) continue;
    const label = String(r.title || r.key);
    const btn = `<button type="button" class="if-rowact" aria-label="${esc('更多：' + label)}" aria-haspopup="menu" data-if-rowact="${esc(r.key)}" ${bind('click', (e, el) => { e.stopPropagation(); ifRowMenu(act, r, el); })}>${svg('moreH', 15)}</button>`;
    html = html.slice(0, end) + btn + html.slice(end);
  }
  return html;
}
function ifRowMenu(act, r, anchor) {
  if (typeof gsOpenPop !== 'function') return act.run(r, anchor);
  const el = gsOpenPop('rowact', anchor, `<button type="button" class="if-mi" role="menuitem" data-if-mi>${svg('trash', 14)}<span>${esc(act.label || '刪除')}</span></button>`, 'below', 'if-menu');
  if (!el) return;
  const r0 = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : null;
  const vw = (doc.defaultView && doc.defaultView.innerWidth) || 1440;
  if (r0 && r0.width) el.style.left = Math.round(Math.max(8, Math.min(vw - (el.offsetWidth || 160) - 8, r0.right - (el.offsetWidth || 160)))) + 'px';
  el.querySelector('[data-if-mi]')?.addEventListener('click', () => { if (typeof gsClosePop === 'function') gsClosePop(); act.run(r, anchor); });
  setTimeout(() => el.querySelector('[data-if-mi]')?.focus(), 0);
}

/* ------------------------------------------------------------------ */
/* ② 確認浮層                                                            */
/* ------------------------------------------------------------------ */
/** 第 26c 輪：呼叫端沿用舊彈窗寫法，說明字可能帶 HTML（凍結確認的 <b>、「客戶看得到這裡」裡先 esc 過的資料夾名）。
 *  沒標 bodyHtml 的一律先轉成純文字再 esc：不會把標籤或 &amp; 照字面印出來，也不會把資料內容當 HTML 畫。 */
const ifPlain = v => String(v == null ? '' : v).replace(/<br\s*\/?>/gi, ' ').replace(/<\/?[a-z][^>]*>/gi, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').trim();
function ifConfirmBody(o) {
  const body = o.restoreDays ? `${o.restoreDays} 天內可以從「紀錄」還原。` : o.body || '';
  // 舊的打字確認用 #ttc／#ttcBtn；保留同樣的 id，既有的操作腳本照樣找得到。
  const word = o.word
    ? `<label class="if-word"><span>輸入 <b>${esc(o.word)}</b> 以確認</span><input type="text" id="ttc" autocomplete="off" spellcheck="false" data-if-word placeholder="${esc(o.word)}"></label>`
    : '';
  return `<div class="if-ct">${o.titleHtml || esc(ifPlain(o.title))}</div>${body ? `<div class="if-cb">${o.bodyHtml ? body : esc(ifPlain(body))}</div>` : ''}${word}
    <div class="if-ca"><button type="button" class="btn sm ${o.danger === false ? 'pri' : 'dgr'}" data-if-ok ${o.word ? 'id="ttcBtn" disabled' : ''}>${esc(o.verb || '刪除')}</button><button type="button" class="btn sm if-cancel" data-if-cancel>取消</button></div>`;
}
function ifWireConfirm(el, o) {
  const ok = el.querySelector('[data-if-ok]');
  const word = el.querySelector('[data-if-word]');
  const go = () => {
    if (ok && ok.disabled) return;
    if (o.next) {
      // 多一步確認（例如共用帳號）：同一個浮層換內容，不重開。
      const n = o.next();
      if (n) { IF.conf = n; el.innerHTML = ifConfirmBody(n); ifWireConfirm(el, n); return; }
    }
    if (typeof gsClosePop === 'function') gsClosePop();
    IF.conf = null;
    o.onConfirm && o.onConfirm();
  };
  if (ok) ok.addEventListener('click', go);
  el.querySelector('[data-if-cancel]')?.addEventListener('click', () => { if (typeof gsClosePop === 'function') gsClosePop(); IF.conf = null; o.onCancel && o.onCancel(); });
  if (word) {
    word.addEventListener('input', () => { if (ok) ok.disabled = word.value !== o.word; });
    word.addEventListener('keydown', e => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') { e.preventDefault(); go(); } });
    setTimeout(() => word.focus(), 0);
  } else if (ok) setTimeout(() => ok.focus(), 0);
}
function ifConfirm(anchor, o) {
  if (typeof gsOpenPop !== 'function') {
    // 沒有外殼（極少數嵌入情境）：退回原本的打字確認或直接確認視窗。
    if (o.word) return typeToConfirm(o.title || '', o.body || '', o.word, o.onConfirm);
    return o.onConfirm && o.onConfirm();
  }
  if (typeof gsClosePop === 'function') gsClosePop();
  IF.conf = o;
  const el = gsOpenPop('confirm', anchor, ifConfirmBody(o), 'below', 'if-confirm' + (o.cls ? ' ' + o.cls : ''));
  if (!el) return;
  el.setAttribute('role', 'alertdialog');
  el.setAttribute('aria-label', o.title || '確認');
  // 貼著按鈕：右緣對齊按鈕右緣（按鈕通常在列的右邊）。
  const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : null;
  const vw = (doc.defaultView && doc.defaultView.innerWidth) || 1440;
  if (r && r.width) {
    const w = el.offsetWidth || 320;
    el.style.left = Math.round(Math.max(8, Math.min(vw - w - 8, r.right - w))) + 'px';
  }
  ifWireConfirm(el, o);
}

/* 「只有不可逆的才要打字確認」：原本的 typeToConfirm（置中彈窗）改成貼著剛按的那顆按鈕的確認浮層，
   一樣要打字。呼叫端：凍結 Evidence Repo（freezeRepo）。找不到按鈕（鍵盤快捷、程式呼叫）時退回原本的彈窗。
   照舊設 _pendingOk 並由 runPending() 執行，包在 freezeRepo 外面的那一層（凍結快照）不受影響。 */
root.addEventListener('click', e => { const b = e.target && e.target.closest ? e.target.closest('button, [role="button"]') : null; if (b) IF.lastClick = b; }, { capture: true, signal: controller.signal });
const ifBaseTypeToConfirm = typeToConfirm;
typeToConfirm = function (title, desc, word, onOk) {
  const anchor = IF.lastClick && IF.lastClick.isConnected ? IF.lastClick : null;
  if (!anchor || typeof gsOpenPop !== 'function') return ifBaseTypeToConfirm(title, desc, word, onOk);
  _pendingOk = onOk;
  ifConfirm(anchor, { title, body: desc, word, verb: '確認', onConfirm: () => runPending() });
};

