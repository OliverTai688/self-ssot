/* ==================================================================
   全站共用的動作核心（新版介面第 49 輪 · Owner #72／#73 · docx G-01／G-16／G-17／G-22）

   一份動作清單，四個入口：列尾 ⋯、右鍵（contextmenu）、Shift+F10／選單鍵、手機長按（底部動作表）。
   檢查器標題列的 ⋯ 與 ⌘K「對這筆…」也讀同一份。

     UI_ACTIONS.register(type, { name, resolve(id, el), actions(obj, ctx) })
         actions 回傳 [{ id, label, icon, key, g, star, can(obj, ctx), run(obj, ctx), runMany(objs, ctx),
                        sub(obj, ctx) → 子選單（items 或 { items, numKeys, filter, fx }）, danger }]
         g：1 更新（完成、改狀態、改期、指派）2 建立關聯 3 導航 4 危險。順序固定，組之間自動分隔線。
         star：列 hover／聚焦時露出的最常用 1～2 項。
     UI_ACTIONS.list(type, obj, ctx)   過濾 can、排好順序、超過 8 項收進「更多…」
     UI_ACTIONS.table(tableId, row => ({ ty, id }))   ssotTable 依這個在列上加 data-obj-ty／data-obj-id
     uiMenu(anchor, items, { at, title, sheet, obj, ctx })   建在 gsOpenPop 上（點外面關、一次一個浮層）
     ssotDatePop(anchor, cfg)、ssotPersonPop(anchor, cfg)   快選浮層（與子選單同一份項目）
     ssotStatusPop(…, { effects, reasonRequired })        原本的狀態浮層多「會一起發生」與「原因必填」
     uiTip(anchor, html)／uiTipAttr(html)、kbdHint(rows)、iconBtn(name, label)、btnBusy(el, promise)、uiInspHead(cfg)

   權限：can() 只決定「顯示與否」，用的是畫面已有的判斷（omCanTask、pmCanWriteIssue、rqCanAnswer、isOwner…），
   不新增前端專屬規則。執行一律走既有的命令管線（commit）；伺服器擋下時，存檔管線（gsRecordRejected）
   照舊把那一列換回伺服器值，這裡再把「被拒」卡片貼著剛按的那顆按鈕打開（不另跳 toast）。

   例外（保留瀏覽器原生右鍵）：input、textarea、select、contenteditable（日誌編輯區）、按住 Shift、
   選取了文字。圖示只用 svg()，顏色只用 token。
   ================================================================== */

const UA = { reg: {}, tables: {}, rows: new Map(), menu: null, lp: null, lpAt: 0, kbAt: 0, recent: [], last: null, tip: null, tipT: 0, tips: new Map(), tipSeq: 0, notes: new Map(), warned: '' };
I.circle ??= '<circle cx="12" cy="12" r="9"/>';
I.reply ??= '<polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/>';
I.moreH ??= '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>';
I.tag ??= '<path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z"/><circle cx="7.5" cy="7.5" r=".5"/>';

const uaKey = (ty, id) => ty + '\u0000' + id;
const uaVw = () => (doc.defaultView && doc.defaultView.innerWidth) || 1440;
const uaVh = () => (doc.defaultView && doc.defaultView.innerHeight) || 900;
const uaCoarse = () => (typeof gsMedia === 'function' ? gsMedia('(pointer: coarse)') === true : false);
const uaActive = () => (shadow && shadow.activeElement) || doc.activeElement;
/** 這些地方保留瀏覽器原生的右鍵與鍵盤（文字輸入、日誌編輯區）。 */
const uaNative = t => !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT|OPTION)$/.test(t.tagName || '') || !!(t.closest && t.closest('[contenteditable="true"], [data-ui-native]')));

/* ------------------------------------------------------------------ */
/* 登記表                                                                */
/* ------------------------------------------------------------------ */
const UI_ACTIONS = {
  /** 兩種寫法都收（principles §2.1）：
   *   register(type, (obj, ctx) => [...], { resolve, title })   ← §2.1 的短寫法
   *   register(type, { resolve, title, actions(obj, ctx) })    ← 完整寫法 */
  register(type, def, extra) {
    UA.reg[type] = typeof def === 'function' ? { ...(extra || {}), actions: def } : def;
  },
  table(id, map) {
    UA.tables[id] = map;
  },
  has(type) {
    return !!UA.reg[type];
  },
  resolve(type, id, el) {
    const def = UA.reg[type];
    if (!def || !id) return null;
    try {
      return def.resolve(id, el) || null;
    } catch (err) {
      console.warn('[ui-actions] resolve', type, err);
      return null;
    }
  },
  /** 依 can 過濾、照組排序、組之間分隔線；多選時只留每一筆都 can 而且有 runMany（或子選單可批次）的動作。 */
  list(type, obj, ctx) {
    const def = UA.reg[type];
    if (!def || !obj) return [];
    const c = ctx || {};
    const sel = c.selection && c.selection.length > 1 ? c.selection : null;
    let all = [];
    try {
      all = def.actions(obj, c) || [];
    } catch (err) {
      console.warn('[ui-actions] actions', type, err);
      return [];
    }
    const ok = a => {
      if (!a || a.sep) return false;
      if (a.surface && c.surface && a.surface !== c.surface && !(Array.isArray(a.surface) && a.surface.includes(c.surface))) return false;
      if (a.hideOn && a.hideOn === c.surface) return false;
      if (sel) {
        if (!a.runMany && !a.many) return false;
        return sel.every(o => !a.can || a.can(o, c));
      }
      return !a.can || !!a.can(obj, c);
    };
    const items = all.filter(ok).map((a, i) => ({ ...a, g: a.g || 2, _i: i }));
    items.sort((a, b) => a.g - b.g || a._i - b._i);
    // 最多 8 項：超過的（不含危險）收進「更多…」
    let out = items;
    const danger = items.filter(a => a.g >= 4);
    const rest = items.filter(a => a.g < 4);
    if (rest.length + danger.length > 8) {
      const keep = rest.slice(0, 7 - Math.min(1, danger.length));
      const more = rest.slice(keep.length);
      out = [...keep, { id: 'more', label: '更多…', icon: 'moreH', g: 3, sub: () => more }, ...danger];
    }
    const res = [];
    out.forEach((a, i) => {
      if (i && a.g !== out[i - 1].g) res.push({ sep: true });
      res.push(a);
    });
    return res;
  }
};

/* ------------------------------------------------------------------ */
/* 選單（建在 gsOpenPop 上）                                              */
/* ------------------------------------------------------------------ */
function uaItemHtml(a, i, level) {
  if (a.sep) return '<div class="ui-msep" role="separator"></div>';
  if (a.kind === 'date-input') {
    return `<label class="ui-mdate" data-ui-mi="${i}">${svg('calendar', 14)}<span class="ui-ml">${esc(a.label)}</span><input type="date" value="${esc(a.value || '')}" aria-label="${esc(a.label)}" data-ui-date></label>`;
  }
  const kbd = level.numKeys && a.n ? `<kbd>${a.n}</kbd>` : a.key ? `<kbd>${esc(a.key)}</kbd>` : '';
  const chip = a.tone ? `<span class="ssot-st ${typeof ssotTone === 'function' ? ssotTone(a.tone) : 'muted'}">${esc(a.label)}</span>` : `<span class="ui-ml">${esc(a.label)}</span>`;
  const legacy = a.id === 'delete' ? ' data-if-mi' : '';
  return `<button type="button" role="menuitem" class="ui-mi${a.danger ? ' danger' : ''}${a.on ? ' on' : ''}" data-ui-mi="${i}" data-ui-act="${esc(a.id || '')}"${legacy}${a.sub ? ' aria-haspopup="menu"' : ''}${a.on ? ' aria-checked="true"' : ''}>${
    a.icon ? svg(a.icon, 14) : a.av ? a.av : '<i class="ui-mi-sp"></i>'
  }${chip}${a.hint ? `<em>${esc(a.hint)}</em>` : ''}${kbd}${a.sub ? svg('chevronRight', 13) : a.on ? svg('check', 13) : ''}</button>`;
}
function uaPaint() {
  const m = UA.menu;
  if (!m || !m.el) return;
  const level = m.levels[m.levels.length - 1];
  const sel = m.ctx && m.ctx.selection && m.ctx.selection.length > 1 ? m.ctx.selection.length : 0;
  const head = m.levels.length > 1
    ? `<button type="button" class="ui-mback" data-ui-back aria-label="回上一層">${svg('chevronLeft', 13)}<span>${esc(level.title || '')}</span></button>`
    : sel
      ? `<div class="ui-mh">已選 ${sel} 項</div>`
      : m.title
        ? `<div class="ui-mh">${esc(m.title)}</div>`
        : '';
  const filter = level.filter ? `<label class="ui-mf">${svg('search', 13)}<input type="text" data-ui-filter placeholder="${esc(level.filterPlaceholder || '搜尋')}" aria-label="${esc(level.filterPlaceholder || '搜尋')}" value="${esc(level.q || '')}" autocomplete="off"></label>` : '';
  const q = String(level.q || '').trim().toLowerCase();
  const shown = level.items.map((a, i) => ({ a, i })).filter(({ a }) => !q || a.sep || String(a.label || '').toLowerCase().includes(q) || String(a.search || '').toLowerCase().includes(q));
  const body = shown.map(({ a, i }) => uaItemHtml(a, i, level)).join('') || (q ? '<div class="ui-mnone">沒有符合的</div>' : '');
  const fx = level.fx ? '<div class="ui-mfx" data-ui-fx aria-live="polite"></div>' : '';
  m.el.innerHTML = head + filter + `<div class="ui-mlist" role="none">${body}</div>` + fx;
  m.el.setAttribute('aria-label', m.levels.length > 1 ? level.title || '選單' : m.title || '動作');
}
function uaFocusFirst() {
  const m = UA.menu;
  if (!m || !m.el) return;
  const level = m.levels[m.levels.length - 1];
  const target = (level.filter && m.el.querySelector('[data-ui-filter]')) || m.el.querySelector('.ui-mi.on') || m.el.querySelector('.ui-mi, [data-ui-date]');
  if (target) {
    try {
      target.focus({ preventScroll: true });
    } catch {
      target.focus();
    }
  }
  uaFx();
}
/** 狀態子選單的「會一起發生」：焦點停在哪個選項就預覽哪個（只預覽，伺服器照舊決定）。 */
function uaFx(btn) {
  const m = UA.menu;
  if (!m || !m.el) return;
  const level = m.levels[m.levels.length - 1];
  const box = m.el.querySelector('[data-ui-fx]');
  if (!box || !level.fx) return;
  const b = btn || m.el.querySelector('.ui-mi:focus') || m.el.querySelector('.ui-mi.on') || m.el.querySelector('.ui-mi');
  const a = b ? level.items[Number(b.getAttribute('data-ui-mi'))] : null;
  let list = [];
  try {
    list = a ? level.fx(a) || [] : [];
  } catch {
    list = [];
  }
  box.innerHTML = list.length ? `<span class="ui-fxh">會一起發生</span>${list.map(x => `<span class="ui-fxi">${svg('arrowRight', 11)}${esc(x)}</span>`).join('')}` : '';
}
function uaPlace(el, anchor, o) {
  if (o.sheet) {
    el.style.left = '';
    el.style.top = '';
    el.style.maxHeight = '';
    return;
  }
  const w = el.offsetWidth || 240;
  const h = el.offsetHeight || 280;
  let x;
  let y;
  if (o.at) {
    x = o.at.x;
    y = o.at.y;
    if (x + w > uaVw() - 8) x = o.at.x - w;
    if (y + h > uaVh() - 8) y = o.at.y - h;
  } else {
    const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: 80, right: 160, top: 80, bottom: 100 };
    x = (o.alignLeft ? r.left : r.right - w);
    y = r.bottom + 4;
    if (y + h > uaVh() - 8) y = Math.max(8, r.top - h - 4);
  }
  el.style.left = Math.round(Math.max(8, Math.min(uaVw() - w - 8, x))) + 'px';
  el.style.top = Math.round(Math.max(8, Math.min(uaVh() - h - 8, y))) + 'px';
}
/**
 * 打開動作選單。items 是 UI_ACTIONS.list 的結果（或任何同樣形狀的陣列）。
 * o: { at:{x,y} 貼游標, title, sheet 底部動作表, obj, ctx, trigger 關閉時焦點回到哪裡, alignLeft }
 */
function uiMenu(anchor, items, o) {
  const opt = o || {};
  if (!items || !items.length) return null;
  if (typeof gsOpenPop !== 'function') return null;
  if (typeof gsClosePop === 'function') gsClosePop();
  uiTipHide(true);
  const sheet = opt.sheet || (uaCoarse() && uaVw() < 820);
  // 貼游標開（右鍵、鍵盤）時不把列當錨點：同一列上再點一下要能關掉選單
  const el = gsOpenPop('uimenu', opt.at ? null : anchor || null, '', 'below', 'ui-menu if-menu' + (sheet ? ' ui-sheet' : ''));
  if (!el) return null;
  el.setAttribute('role', 'menu');
  el.setAttribute('aria-orientation', 'vertical');
  UA.menu = { el, anchor, trigger: opt.trigger || anchor, title: opt.title || '', obj: opt.obj || null, ctx: opt.ctx || {}, levels: [{ items, numKeys: !!opt.numKeys, fx: opt.fx || null, filter: !!opt.filter, filterPlaceholder: opt.filterPlaceholder, title: opt.title }] };
  uaPaint();
  const row = (opt.ctx && opt.ctx.host && opt.ctx.host.closest && opt.ctx.host.closest('tr')) || null;
  if (row) {
    row.classList.add('ui-menu-on');
    UA.menu.row = row;
  }
  el.addEventListener('click', uaMenuClick);
  el.addEventListener('input', uaMenuInput);
  el.addEventListener('change', uaMenuChange);
  el.addEventListener('focusin', e => {
    const b = e.target.closest && e.target.closest('.ui-mi');
    if (b) uaFx(b);
  });
  el.addEventListener('pointerover', e => {
    const b = e.target.closest && e.target.closest('.ui-mi');
    if (b && b !== uaActive()) b.focus({ preventScroll: true });
  });
  if (sheet) root.classList.add('ui-sheet-on');
  uaPlace(el, anchor, { ...opt, sheet });
  if (anchor && anchor.setAttribute) anchor.setAttribute('aria-haspopup', 'menu');
  setTimeout(uaFocusFirst, 0);
  return el;
}
/** 浮層要貼的元素：列上露出的按鈕在滑鼠離開後是隱藏的（量不到位置），改貼那一列的最後一格。 */
function uaVisible(el) {
  if (!el || !el.isConnected) return null;
  const r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
  if (!r || r.width || r.height || !(doc.defaultView && doc.defaultView.innerWidth)) return el;
  const tr = el.closest && el.closest('tr');
  return (tr && tr.cells && tr.cells[tr.cells.length - 1]) || uaHostOf(el) || el;
}
function uaMenuOpen() {
  return !!(UA.menu && UA.menu.el && UA.menu.el.isConnected);
}
function uaClose(refocus) {
  const m = UA.menu;
  UA.menu = null;
  root.classList.remove('ui-sheet-on');
  if (m && m.el && m.el.isConnected && typeof gsClosePop === 'function') gsClosePop();
  if (refocus && m) {
    const t = uaFocusable(m.trigger);
    if (t) {
      try {
        t.focus({ preventScroll: true });
      } catch {
        t.focus();
      }
    }
  }
  // 焦點先回到 ⋯ 再收標記：列上的按鈕靠 focus-within 留著，後面的確認浮層才貼得到它
  if (m && m.row) m.row.classList.remove('ui-menu-on');
}
/** 關閉選單後焦點回到哪裡：按鈕本身；列沒有 tabindex 就回到它所在的表格（鍵盤可以接著按）。 */
function uaFocusable(el) {
  if (!el || !el.isConnected) return null;
  if (el.matches && el.matches('button, [tabindex], a[href], input, select, textarea')) return el;
  return (el.closest && el.closest('[tabindex], table')) || null;
}
function uaLevel() {
  const m = UA.menu;
  return m ? m.levels[m.levels.length - 1] : null;
}
/** 子選單：函式（回傳 items 或 { items, numKeys, filter, fx }）、或 §2.1 的簡寫——
 *  'date'（a.current(obj)、a.pick(obj, iso, ctx)）、'person'（同上，a.none＝「未指派」字樣）、
 *  狀態選項陣列 [{ v, label, tone }]（a.current(obj)、a.pick(obj, v, ctx)、a.effects(obj, v)）。 */
function uaSubOf(a, obj, ctx) {
  let sub = typeof a.sub === 'function' ? a.sub(obj, ctx) : a.sub;
  const cur = a.current ? a.current(obj) : '';
  if (sub === 'date') sub = { title: a.label, items: uaDateItems({ current: cur, pick: (iso, c) => a.pick(obj, iso, c) }) };
  else if (sub === 'person') sub = uaPersonItems({ current: cur, none: a.none, pick: (who, c) => a.pick(obj, who, c) });
  else if (Array.isArray(sub) && sub.length && sub.every(x => x && x.v != null && !x.run && !x.sub))
    sub = uaStatusItems({ title: a.label, options: sub, current: cur, pick: (v, c) => a.pick(obj, v, c), effects: a.effects ? v => a.effects(obj, v) : null });
  if (Array.isArray(sub)) sub = { items: sub };
  return sub && sub.items && sub.items.length ? sub : null;
}
function uaPush(a) {
  const m = UA.menu;
  if (!m) return;
  const sub = uaSubOf(a, m.obj, m.ctx);
  if (!sub) return;
  m.levels.push({ title: sub.title || a.label, items: sub.items, numKeys: !!sub.numKeys, filter: !!sub.filter, filterPlaceholder: sub.filterPlaceholder, fx: sub.fx || null, q: '' });
  uaPaint();
  setTimeout(uaFocusFirst, 0);
}
function uaBack() {
  const m = UA.menu;
  if (!m || m.levels.length < 2) return false;
  m.levels.pop();
  uaPaint();
  setTimeout(uaFocusFirst, 0);
  return true;
}
function uaPick(i) {
  const m = UA.menu;
  const level = uaLevel();
  if (!m || !level) return;
  const a = level.items[i];
  if (!a || a.sep) return;
  if (a.sub) return uaPush(a);
  uaClose(true);
  const ctx = { ...m.ctx, anchor: uaVisible(m.anchor && m.anchor.isConnected ? m.anchor : null) || uaFocusable(m.trigger) || m.anchor };
  uaRun(a, m.obj, ctx);
}
/** 執行：記下這次從哪裡按的（伺服器擋下時把「被拒」卡片貼回這裡），多選走 runMany。 */
function uaRun(a, obj, ctx) {
  const c = ctx || {};
  UA.last = { at: Date.now(), anchor: c.anchor || null, host: c.host || null, ty: obj && obj.ty, id: obj && obj.id, label: a.label };
  const sel = c.selection && c.selection.length > 1 ? c.selection : null;
  // §2.1 的 confirm：{ restoreDays, title, word }——先貼著按鈕確認（ifConfirm），確認了才執行
  if (a.confirm && !c.confirmed && typeof ifConfirm === 'function' && c.anchor) {
    const def = UA.reg[obj && obj.ty] || {};
    const nm = sel ? `${sel.length} 項` : `「${(def.title && def.title(obj)) || ''}」`;
    return ifConfirm(c.anchor, { title: a.confirm.title || `${a.label}${nm}？`, restoreDays: a.confirm.restoreDays, word: a.confirm.word, verb: a.label, onConfirm: () => uaRun(a, obj, { ...c, confirmed: true }) });
  }
  try {
    if (sel && a.runMany) return a.runMany(sel, c);
    if (sel && a.many) return sel.forEach(o => a.run(o, c));
    if (a.run) return a.run(obj, c);
    if (a.pick) return a.pick(c);
  } catch (err) {
    console.error('v5 action:', err);
    toast('操作未完成：' + esc(err && err.message ? err.message : '請再試一次'));
  }
}
function uaMenuClick(e) {
  if (e.target.closest('[data-ui-back]')) {
    e.stopPropagation();
    return uaBack();
  }
  const b = e.target.closest('.ui-mi');
  if (!b) return;
  e.stopPropagation();
  uaPick(Number(b.getAttribute('data-ui-mi')));
}
function uaMenuInput(e) {
  const f = e.target.closest('[data-ui-filter]');
  if (!f || e.isComposing) return;
  const level = uaLevel();
  if (!level) return;
  level.q = f.value;
  const pos = f.selectionStart;
  uaPaint();
  const again = UA.menu && UA.menu.el.querySelector('[data-ui-filter]');
  if (again) {
    again.focus();
    try {
      again.setSelectionRange(pos, pos);
    } catch {
      /* ignore */
    }
  }
}
function uaMenuChange(e) {
  const d = e.target.closest('[data-ui-date]');
  if (!d || !d.value) return;
  const level = uaLevel();
  const row = d.closest('[data-ui-mi]');
  const a = level && row ? level.items[Number(row.getAttribute('data-ui-mi'))] : null;
  if (!a || !a.pickDate) return;
  const m = UA.menu;
  const ctx = { ...(m ? m.ctx : {}), anchor: m && m.anchor };
  uaClose(true);
  a.pickDate(d.value, ctx);
}
/** 選單裡的鍵盤：↑↓ 移動、→／Enter 開子選單、← 回上層、Esc 關閉並把焦點還給觸發的地方、
 *  數字鍵直選（狀態）、單鍵（項目右側顯示的那個字）、首字跳轉。 */
function uaMenuKey(e) {
  const m = UA.menu;
  const level = uaLevel();
  if (!m || !level) return false;
  // document capture 收到的 target 是 shadow host：用 composedPath 的第一個才是真正的焦點元素
  const t = (e.composedPath && e.composedPath()[0]) || e.target;
  const inMenu = !!(t && t.closest && t.closest('.ui-menu') === m.el);
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    uaClose(true);
    return true;
  }
  if (!inMenu) return false;
  const items = [...m.el.querySelectorAll('.ui-mi, [data-ui-date], [data-ui-filter]')];
  const at = items.indexOf(t);
  const move = d => {
    const list = items.filter(x => !x.matches('[data-ui-filter]') || level.filter);
    const i = list.indexOf(t);
    const next = list[(i + d + list.length) % list.length];
    if (next) next.focus({ preventScroll: true });
  };
  if (t.matches('[data-ui-filter]')) {
    if (e.isComposing || e.keyCode === 229) return true;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      m.el.querySelector('.ui-mi')?.focus();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const first = m.el.querySelector('.ui-mi');
      if (first) uaPick(Number(first.getAttribute('data-ui-mi')));
    } else if (e.key === 'ArrowLeft' && !t.value && uaBack()) e.preventDefault();
    e.stopPropagation();
    return true;
  }
  if (t.matches('[data-ui-date]')) {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      uaMenuChange({ target: t });
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      move(e.key === 'ArrowDown' ? 1 : -1);
    }
    return true;
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  const k = e.key;
  let handled = true;
  if (k === 'ArrowDown') move(1);
  else if (k === 'ArrowUp') move(-1);
  else if (k === 'Home') items[0]?.focus();
  else if (k === 'End') items[items.length - 1]?.focus();
  else if (k === 'Tab') move(e.shiftKey ? -1 : 1);
  else if (k === 'ArrowLeft') handled = uaBack();
  else if (k === 'ArrowRight' || k === 'Enter' || k === ' ') {
    const a = at >= 0 && t.matches('.ui-mi') ? level.items[Number(t.getAttribute('data-ui-mi'))] : null;
    if (!a || (k === 'ArrowRight' && !a.sub)) handled = k !== 'ArrowRight';
    else uaPick(Number(t.getAttribute('data-ui-mi')));
  } else if (level.numKeys && /^[1-9]$/.test(k)) {
    const i = level.items.findIndex(a => a.n === Number(k));
    if (i >= 0) uaPick(i);
  } else if (k.length === 1) {
    const up = k.toUpperCase();
    const hit = level.items.findIndex(a => !a.sep && a.key && String(a.key).toUpperCase() === up);
    if (hit >= 0) uaPick(hit);
    else {
      const btns = [...m.el.querySelectorAll('.ui-mi')];
      const start = Math.max(0, btns.indexOf(t));
      const order = btns.slice(start + 1).concat(btns.slice(0, start + 1));
      const jump = order.find(b => (b.textContent || '').trim().toUpperCase().startsWith(up));
      if (jump) jump.focus();
      else handled = false;
    }
  } else handled = false;
  if (handled) {
    e.preventDefault();
    e.stopPropagation();
  }
  return handled;
}

/* ------------------------------------------------------------------ */
/* 四個入口：右鍵、列尾 ⋯、Shift+F10／選單鍵、手機長按                       */
/* ------------------------------------------------------------------ */
/** 從畫面上一個帶 data-obj-ty／data-obj-id 的元素打開它的動作。沒有動作就回傳 false（不攔原生選單）。 */
function uiActionsFor(host, o) {
  const opt = o || {};
  if (!host || !host.getAttribute) return false;
  const ty = host.getAttribute('data-obj-ty');
  const id = host.getAttribute('data-obj-id') || host.getAttribute('data-obj-ref');
  const obj = UI_ACTIONS.resolve(ty, id, host);
  if (!obj) return false;
  // 自己有呈現方式的型別（日誌：與行首把手同一個小選單）：清單仍是登記的那一份，只是畫法交給它
  if (UA.reg[ty] && UA.reg[ty].open) return !!UA.reg[ty].open(host, opt, obj);
  let sel = [obj];
  const tr = host.closest && host.closest('tr');
  const tbl = tr && tr.closest('table');
  if (tr && tbl && tr.classList.contains('picked')) {
    const picked = [...tbl.querySelectorAll('tr.picked[data-obj-ty]')].filter(x => x.getAttribute('data-obj-ty') === ty);
    if (picked.length > 1) sel = picked.map(x => UI_ACTIONS.resolve(ty, x.getAttribute('data-obj-id'), x)).filter(Boolean);
  }
  const ctx = { surface: opt.surface || 'row', selection: sel, host, anchor: opt.anchor || host };
  const items = UI_ACTIONS.list(ty, obj, ctx);
  if (!items.length) return false;
  const def = UA.reg[ty];
  const title = sel.length > 1 ? '' : opt.title != null ? opt.title : (def.title ? def.title(obj) : '');
  if (opt.only) {
    // 列上露出的那顆（例如「改期」）：直接打開它的子選單
    const a = items.find(x => x.id === opt.only);
    if (!a) return false;
    if (!a.sub) {
      uaRun(a, obj, ctx);
      return true;
    }
    const sub = uaSubOf(a, obj, ctx);
    if (!sub) return false;
    return !!uiMenu(opt.anchor || host, sub.items, { title: sub.title || a.label, obj, ctx, trigger: opt.trigger || opt.anchor || host, numKeys: sub.numKeys, fx: sub.fx, filter: sub.filter, filterPlaceholder: sub.filterPlaceholder });
  }
  return !!uiMenu(opt.anchor || host, items, { at: opt.at, title, obj, ctx, trigger: opt.trigger || host, sheet: opt.sheet });
}
const uaHostOf = t => (t && t.closest ? t.closest('[data-obj-ty][data-obj-id], [data-obj-ty][data-obj-ref]') : null);
/**
 * 「選了文字」只算按右鍵之前就已經選好的那一段，而且右鍵按在那一段上（第 49b 輪畫面驗證）。
 * macOS 的 Chrome 在文字上按右鍵會先把游標下那個字選起來；用 contextmenu 當下的選取判斷，
 * 會讓所有可選取的文字（專案對話的訊息、備註）永遠只開原生選單。所以在按下（mousedown，capture）時先記下當時的選取。
 */
function uaSelSnap() {
  try {
    const s = selection();
    const txt = s ? String(s.toString ? s.toString() : s) : '';
    if (!txt.trim() || !s.rangeCount) return null;
    return s.getRangeAt(0).cloneRange();
  } catch {
    return null;
  }
}
root.addEventListener('mousedown', e => { if (e.button === 2 || (e.button === 0 && e.ctrlKey)) { UA.preSel = uaSelSnap(); UA.preSelAt = Date.now(); } }, { capture: true, signal: controller.signal });
function uaHasTextSel(host, e) {
  // 沒有記到 mousedown（鍵盤選單鍵、程式觸發）：照當下的選取判斷
  const fresh = Date.now() - (UA.preSelAt || 0) < 1500;
  const r = fresh ? UA.preSel : uaSelSnap();
  if (!r || !host.contains(r.commonAncestorContainer)) return false;
  if (!e || (!e.clientX && !e.clientY) || !r.getClientRects) return true;
  try {
    return [...r.getClientRects()].some(b => e.clientX >= b.left - 2 && e.clientX <= b.right + 2 && e.clientY >= b.top - 2 && e.clientY <= b.bottom + 2);
  } catch {
    return true;
  }
}
// 右鍵：貼游標開。輸入框、日誌編輯區、按住 Shift、按在先前已選好的文字上 → 原生選單。
root.addEventListener(
  'contextmenu',
  e => {
    if (Date.now() - UA.kbAt < 500 || Date.now() - UA.lpAt < 900) {
      // 鍵盤（Shift+F10）或長按已經開了同一份選單：不再開原生的
      if (uaMenuOpen() || root.querySelector('.gs-pop.jrn-menu')) e.preventDefault();
      return;
    }
    const t = e.target;
    if (e.shiftKey || uaNative(t)) return;
    const host = uaHostOf(t);
    if (!host || uaHasTextSel(host, e)) return;
    const kb = !e.clientX && !e.clientY;
    const r = host.getBoundingClientRect ? host.getBoundingClientRect() : null;
    const at = kb && r ? { x: r.right - 8, y: r.bottom } : { x: e.clientX, y: e.clientY };
    if (!uiActionsFor(host, { at, trigger: host })) return;
    e.preventDefault();
  },
  { capture: true, signal: controller.signal }
);
// 列尾 ⋯ 與露出的快速動作（事件委派：重畫之後不必重綁）
root.addEventListener(
  'click',
  e => {
    if (Date.now() - UA.lpAt < 700 && uaHostOf(e.target) && !(e.target.closest && e.target.closest('.ui-menu'))) {
      // 長按放開時補出來的點擊：不開頁
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const b = e.target.closest && e.target.closest('[data-ui-more], [data-ui-star]');
    if (!b) return;
    const host = uaHostOf(b);
    if (!host) return;
    e.preventDefault();
    e.stopPropagation();
    if (b.hasAttribute('data-ui-more')) {
      if (uaMenuOpen() && UA.menu.anchor === b) return uaClose(true);
      uiActionsFor(host, { anchor: b, trigger: b });
    } else uiActionsFor(host, { anchor: b, trigger: b, only: b.getAttribute('data-ui-star') });
  },
  { capture: true, signal: controller.signal }
);
root.addEventListener(
  'mousedown',
  e => {
    if (Date.now() - UA.lpAt < 700 && uaHostOf(e.target)) {
      e.stopPropagation();
      e.preventDefault();
    }
  },
  { capture: true, signal: controller.signal }
);
// 鍵盤：document capture。選單開著時的方向鍵、Esc；聚焦列（或表格）上 Shift+F10／選單鍵開選單。
doc.addEventListener(
  'keydown',
  e => {
    if (e.isComposing || e.keyCode === 229) return;
    if (uaMenuOpen()) {
      if (uaMenuKey(e)) return;
    } else if (UA.menu) UA.menu = null;
    const open = (e.key === 'F10' && e.shiftKey) || e.key === 'ContextMenu';
    if (!open) {
      if (e.key === 'Escape' && UA.tip) uiTipHide(true);
      return;
    }
    if (!e.composedPath || !e.composedPath().includes(root)) return;
    const t = uaActive();
    if (!t || uaNative(t)) return;
    let host = uaHostOf(t);
    if (!host && t.matches && t.matches('table')) host = t.querySelector('tr.on[data-obj-ty], tr[aria-selected="true"][data-obj-ty]') || t.querySelector('tr[data-obj-ty]');
    if (!host) return;
    const r = host.getBoundingClientRect();
    const trigger = t.matches && t.matches('table') ? t : host;
    if (!uiActionsFor(host, { at: { x: Math.max(8, r.right - 260), y: r.bottom }, trigger })) return;
    UA.kbAt = Date.now();
    e.preventDefault();
    e.stopPropagation();
  },
  { capture: true, signal: controller.signal }
);
// 手機長按：500ms、移動 <8px → 底部動作表（同一份清單）。長按期間輕微縮放回饋；放開時補出的點擊不開頁。
function uaLpCancel() {
  const lp = UA.lp;
  if (!lp) return;
  clearTimeout(lp.t);
  if (lp.host) lp.host.classList.remove('ui-lp');
  UA.lp = null;
}
root.addEventListener(
  'pointerdown',
  e => {
    if (e.pointerType !== 'touch') return;
    const host = uaHostOf(e.target);
    const lpDef = host && UA.reg[host.getAttribute('data-obj-ty')];
    if (!host || (lpDef && lpDef.lpOk ? !lpDef.lpOk(e.target) : uaNative(e.target) || (e.target.closest && e.target.closest('button, a, input, select, label')))) return;
    uaLpCancel();
    host.classList.add('ui-lp');
    UA.lp = {
      host,
      x: e.clientX,
      y: e.clientY,
      t: setTimeout(() => {
        const lp = UA.lp;
        uaLpCancel();
        if (!lp || !lp.host.isConnected) return;
        if (uiActionsFor(lp.host, { trigger: lp.host, sheet: true })) UA.lpAt = Date.now();
      }, 500)
    };
  },
  { capture: true, signal: controller.signal }
);
root.addEventListener(
  'pointermove',
  e => {
    const lp = UA.lp;
    if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 8) uaLpCancel();
  },
  { capture: true, passive: true, signal: controller.signal }
);
['pointerup', 'pointercancel'].forEach(type => root.addEventListener(type, () => uaLpCancel(), { capture: true, signal: controller.signal }));
root.addEventListener(
  'touchend',
  e => {
    if (Date.now() - UA.lpAt < 700 && uaHostOf(e.target) && e.cancelable) e.preventDefault();
  },
  { capture: true, passive: false, signal: controller.signal }
);
root.addEventListener('scroll', () => uaLpCancel(), { capture: true, passive: true, signal: controller.signal });

/* ------------------------------------------------------------------ */
/* 被拒：伺服器擋下剛剛從選單做的事 → 存檔管線已換回伺服器值，把「被拒」卡片貼著那顆按鈕打開   */
/* ------------------------------------------------------------------ */
if (typeof opSetStatus === 'function') {
  const uaBaseSetStatus = opSetStatus;
  opSetStatus = function (status, note) {
    const out = uaBaseSetStatus(status, note);
    const last = UA.last;
    if (status === 'error' && last && Date.now() - last.at < 30000 && typeof gsOpenSave === 'function') {
      UA.last = null;
      // 存檔膠囊的那張卡（被拒 · 原因 · 已換回伺服器上的值／重試）貼著剛按的按鈕打開；有逐筆被拒的明細就等它讀完
      const show = () =>
        setTimeout(() => {
          // 重畫之後按鈕是新的：用物件標記找回同一列的 ⋯（或那一列）
          const again = last.ty && last.id ? root.querySelector(`[data-obj-ty="${CSS.escape(last.ty)}"][data-obj-id="${CSS.escape(last.id)}"]`) : null;
          const a = (last.anchor && last.anchor.isConnected && last.anchor) || (again && (again.querySelector('[data-ui-more]') || again)) || (last.host && last.host.isConnected && last.host) || root.querySelector('#gsSave');
          if (a && !(typeof GS !== 'undefined' && GS.pop === 'save')) gsOpenSave(a);
        }, 0);
      if (runtime._cmdSnapP && typeof runtime._cmdSnapP.then === 'function') runtime._cmdSnapP.then(show, show);
      else show();
    }
    return out;
  };
}

/* ------------------------------------------------------------------ */
/* 表格接線：列加物件標記、露出 1～2 項＋⋯（ssotTable 層一次做，模組只登記）            */
/* ------------------------------------------------------------------ */
function uaRowMap(cfg, r) {
  const map = cfg && UA.tables[cfg.id];
  if (!map || !r) return null;
  try {
    const m = map(r);
    return m && m.ty && m.id && UA.reg[m.ty] ? m : null;
  } catch {
    return null;
  }
}
function uaRowActsHtml(m) {
  const obj = UI_ACTIONS.resolve(m.ty, m.id, null);
  if (!obj) return '';
  const items = UI_ACTIONS.list(m.ty, obj, { surface: 'row', selection: [obj] });
  if (!items.length) return '';
  const stars = items.filter(a => a.star).slice(0, 2);
  const nm = (UA.reg[m.ty].title && UA.reg[m.ty].title(obj)) || '';
  return `<span class="ui-rowacts" data-ui-rowacts>${stars
    .map(a => `<button type="button" class="ui-ra" data-ui-star="${esc(a.id)}" aria-label="${esc(a.label + (nm ? '：' + nm : ''))}"${a.sub ? ' aria-haspopup="menu"' : ''} ${uiTipAttr(esc(a.label) + (a.key ? ` <kbd>${esc(a.key)}</kbd>` : ''))}>${svg(a.icon || 'check', 14)}</button>`)
    .join('')}<button type="button" class="ui-ra if-rowact" data-ui-more data-if-rowact="${esc(m.ty + ':' + m.id)}" aria-haspopup="menu" aria-expanded="false" aria-label="${esc('更多動作' + (nm ? '：' + nm : ''))}">${svg('moreH', 15)}</button></span>`;
}
const uaBaseTable = ssotTable;
ssotTable = function (cfg) {
  let html = uaBaseTable(cfg);
  if (!cfg || !UA.tables[cfg.id]) return html;
  // 裡層的包裝（例如成員專案總表補上的「沒參與」列）可能換過列：以 ssotTable 實際畫出的列為準
  const drawn = typeof SSOT !== 'undefined' && SSOT.tables[cfg.id] && SSOT.tables[cfg.id].byKey ? [...SSOT.tables[cfg.id].byKey.values()] : cfg.rows || [];
  for (const r of drawn) {
    const m = uaRowMap(cfg, r);
    if (!m) continue;
    UA.rows.set(uaKey(m.ty, m.id), r);
    const key = `data-ssot-key="${esc(r.key)}"`;
    const at = html.indexOf(key);
    if (at < 0) continue;
    const open = html.lastIndexOf('<tr', at);
    const close = html.indexOf('>', at);
    if (!html.slice(open, close).includes('data-obj-ty=')) {
      html = html.slice(0, at) + `data-obj-ty="${esc(m.ty)}" data-obj-id="${esc(m.id)}" ` + html.slice(at);
    }
    const end = html.indexOf('</td></tr>', at);
    if (end < 0 || html.slice(at, end).includes('data-ui-rowacts')) continue;
    html = html.slice(0, end) + uaRowActsHtml(m) + html.slice(end);
  }
  return html;
};
/* 舊的列尾「…」（inline-forms 的 rowAction，只能放一個動作）：有登記物件的列改用上面那一顆，不再畫第二顆。 */
if (typeof ifRowActions === 'function') {
  const uaBaseRowActions = ifRowActions;
  ifRowActions = function (cfg, html) {
    if (!cfg || !UA.tables[cfg.id]) return uaBaseRowActions(cfg, html);
    return uaBaseRowActions({ ...cfg, rows: (cfg.rows || []).filter(r => !uaRowMap(cfg, r)) }, html);
  };
}
/* 不是 ssotTable 畫的列（模組自己組的表、第 42 輪的新列）：只要帶了標記，滑過或聚焦時補上同一組按鈕。 */
function uaLazyRow(e) {
  const tr = e.target && e.target.closest ? e.target.closest('tr[data-obj-ty][data-obj-id]') : null;
  if (!tr) return;
  uaWireRow(tr);
  uaPlaceRow(tr);
}
/** 帶標記但還沒有按鈕的列（模組自己組的表、帳本、第 42 輪的新列）：補上同一組按鈕。 */
function uaWireRow(tr) {
  if (tr.hasAttribute('data-ui-wired') || tr.querySelector('[data-ui-rowacts]')) return;
  tr.setAttribute('data-ui-wired', '');
  const td = uaLastCell(tr);
  if (!td) return;
  const html = uaRowActsHtml({ ty: tr.getAttribute('data-obj-ty'), id: tr.getAttribute('data-obj-id') });
  if (html) td.insertAdjacentHTML('beforeend', html);
}
/** 最後一個看得到的格子：欄寬自適應收起的欄（.ssot-xh）不算。沒有排版（jsdom）就只看 class。 */
function uaLastCell(tr) {
  const cells = [...(tr.cells || [])];
  const layout = !!(doc.documentElement && doc.documentElement.getBoundingClientRect && doc.documentElement.getBoundingClientRect().width);
  // 表格在框內橫捲（窄螢幕）：最後一格常常捲在視窗外。
  // 主要欄固定在左側時放主要欄（一直看得到）；沒有固定欄時放「在框裡完整看得到」的最後一格。
  const wrap = tr.closest && tr.closest('.ssot-tbl-wrap.ssot-scroll');
  if (wrap) {
    const primary = !wrap.classList.contains('ssot-stk-off') && tr.querySelector(':scope > td[data-primary]');
    if (primary) return primary;
    if (layout) {
      const right = Math.min(wrap.getBoundingClientRect().right, (doc.defaultView && doc.defaultView.innerWidth) || Infinity);
      for (let i = cells.length - 1; i >= 0; i--) {
        const td = cells[i];
        if (td.classList.contains('ssot-xh') || !td.getClientRects().length) continue;
        const r = td.getBoundingClientRect();
        if (r.right <= right + 1 && r.width >= 40) return td;
      }
    }
  }
  for (let i = cells.length - 1; i >= 0; i--) {
    const td = cells[i];
    if (td.classList.contains('ssot-xh')) continue;
    if (layout && !td.getClientRects().length) continue;
    return td;
  }
  return cells[cells.length - 1] || null;
}
/** 按鈕永遠放在最後一個看得到的格子裡（表格變窄、收欄之後也看得到、點得到）。 */
const UA_MOVES = new WeakMap();
function uaPlaceRow(tr) {
  const box = tr.querySelector(':scope > td > [data-ui-rowacts]');
  if (!box) return;
  const td = uaLastCell(tr);
  if (!td || box.parentElement === td) return;
  // 保險：同一列一秒內換格超過 4 次就停在原處（避免排版與換格互相觸發）
  const now = Date.now();
  const m = UA_MOVES.get(tr) || { at: now, n: 0 };
  if (now - m.at > 1000) {
    m.at = now;
    m.n = 0;
  }
  if (++m.n > 4) return;
  UA_MOVES.set(tr, m);
  td.appendChild(box);
}
function uaPlaceActs(scope) {
  const at = scope && scope.querySelectorAll ? scope : root;
  at.querySelectorAll('tr[data-obj-ty][data-obj-id]').forEach(tr => {
    uaWireRow(tr);
    uaPlaceRow(tr);
  });
}
if (typeof ssotFit === 'function') {
  const uaBaseFit = ssotFit;
  ssotFit = function (wrap) {
    const out = uaBaseFit.apply(this, arguments);
    try {
      if (wrap) uaPlaceActs(wrap);
    } catch {
      /* 放按鈕失敗不影響排欄 */
    }
    return out;
  };
}
root.addEventListener('pointerover', uaLazyRow, { signal: controller.signal });
root.addEventListener('focusin', uaLazyRow, { signal: controller.signal });

/* ------------------------------------------------------------------ */
/* 快選浮層：日期、人、狀態（子選單與單獨的浮層是同一份項目）                      */
/* ------------------------------------------------------------------ */
const uaWd = d => '日一二三四五六'[new Date(d + 'T00:00:00Z').getUTCDay()];
const uaMd = d => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? Number(d.slice(5, 7)) + '/' + d.slice(8, 10) + '（' + uaWd(d) + '）' : '');
function uaNextMonday(d) {
  const wd = new Date(d + 'T00:00:00Z').getUTCDay();
  return dadd(d, ((8 - wd) % 7) || 7);
}
/** 日期快選：今天、明天、下週一、往後 1／3／7 天（從目前的日期算）、自選。pick(iso, ctx)。 */
function uaDateItems(cfg) {
  const c = cfg || {};
  const cur = /^\d{4}-\d{2}-\d{2}$/.test(c.current || '') ? c.current : '';
  const base = cur || TODAY;
  const mk = (label, iso, hint) => ({ id: 'd:' + iso, label, hint: hint || uaMd(iso), icon: 'calendar', on: iso === cur, run: (o, ctx) => c.pick(iso, ctx) });
  const items = [mk('今天', TODAY), mk('明天', dadd(TODAY, 1)), mk('下週一', uaNextMonday(TODAY))];
  if (c.shifts !== false) {
    items.push({ sep: true });
    [1, 3, 7].forEach(n => items.push({ ...mk(`往後 ${n} 天`, dadd(base, n)), icon: 'arrowRight' }));
  }
  items.push({ sep: true }, { kind: 'date-input', label: '自選', value: cur, pickDate: (iso, ctx) => c.pick(iso, ctx) });
  if (c.clear) items.push({ id: 'd:clear', label: c.clear, icon: 'x', run: (o, ctx) => c.pick('', ctx) });
  return items;
}
function ssotDatePop(anchor, cfg) {
  const c = cfg || {};
  return uiMenu(anchor, uaDateItems(c), { title: c.title || '改期', trigger: anchor, alignLeft: true });
}
/** 人：最近選過的在前，其他照名單；上面有搜尋。pick(who, ctx)。 */
function uaPersonItems(cfg) {
  const c = cfg || {};
  const all = (c.people || Object.keys(DB.people || {})).filter(Boolean);
  const recent = UA.recent.filter(k => all.includes(k));
  const order = [...recent, ...all.filter(k => !recent.includes(k))];
  const items = order.map(k => ({
    id: 'p:' + k,
    label: person(k),
    search: k,
    av: typeof av === 'function' ? av(k) : '',
    on: k === c.current,
    hint: recent.includes(k) && k !== c.current ? '最近' : '',
    run: (o, ctx) => {
      UA.recent = [k, ...UA.recent.filter(x => x !== k)].slice(0, 5);
      c.pick(k, ctx);
    }
  }));
  if (c.none) items.push({ sep: true }, { id: 'p:none', label: c.none, icon: 'x', on: !c.current, run: (o, ctx) => c.pick('', ctx) });
  return { items, filter: order.length > 4, filterPlaceholder: '找人' };
}
function ssotPersonPop(anchor, cfg) {
  const c = cfg || {};
  const sub = uaPersonItems(c);
  return uiMenu(anchor, sub.items, { title: c.title || '指派', trigger: anchor, alignLeft: true, filter: sub.filter, filterPlaceholder: sub.filterPlaceholder });
}
/** 狀態子選單：選項＋數字鍵直選＋「會一起發生」預覽。pick(v, ctx)。 */
function uaStatusItems(cfg) {
  const c = cfg || {};
  return {
    title: c.title || '改狀態',
    numKeys: true,
    fx: c.effects ? a => c.effects(a.v) : null,
    items: (c.options || []).map((o, i) => ({ id: 's:' + o.v, v: o.v, n: i + 1, label: o.label, tone: o.tone || 'muted', hint: o.hint || '', on: o.v === c.current, run: (x, ctx) => c.pick(o.v, ctx) }))
  };
}
/* 原本的狀態浮層（ssot-ui）多兩個選項：effects(v) → 「會一起發生」預覽欄；reasonRequired（或 (v) => bool）→ 原因必填。 */
if (typeof ssotStatusPop === 'function') {
  const uaBaseStatusPop = ssotStatusPop;
  ssotStatusPop = function (anchor, cfg) {
    if (!cfg || (!cfg.effects && !cfg.reasonRequired)) return uaBaseStatusPop(anchor, cfg);
    const need = v => (typeof cfg.reasonRequired === 'function' ? !!cfg.reasonRequired(v) : !!cfg.reasonRequired);
    const wrapped = {
      ...cfg,
      reasonField: cfg.reasonField || !!cfg.reasonRequired,
      onPick: (v, reason) => {
        if (need(v) && !String(reason || '').trim()) {
          // 原因必填：重開同一個浮層、選好那一項、游標在原因欄、寫出要寫什麼
          ssotStatusPop(anchor, { ...cfg, current: cfg.current });
          const p = SSOT.pop;
          if (p) p.pending = v;
          setTimeout(() => {
            const pop = getById('ssotPop');
            if (!pop) return;
            pop.querySelectorAll('.ssot-po').forEach(b => b.classList.toggle('pick', b.getAttribute('data-v') === v));
            const input = getById('ssotPopReason');
            if (input) {
              input.placeholder = '這一步要寫原因';
              input.classList.add('bad');
              input.focus();
            }
          }, 0);
          return;
        }
        return cfg.onPick && cfg.onPick(v, reason);
      }
    };
    uaBaseStatusPop(anchor, wrapped);
    if (!cfg.effects) return;
    const pop = getById('ssotPop');
    if (!pop) return;
    pop.insertAdjacentHTML('beforeend', '<div class="ui-mfx ssot-pop-fx" data-ui-fx aria-live="polite"></div>');
    const paint = b => {
      const box = pop.querySelector('[data-ui-fx]');
      const v = b && b.getAttribute('data-v');
      let list = [];
      try {
        list = v != null ? cfg.effects(v) || [] : [];
      } catch {
        list = [];
      }
      if (box) box.innerHTML = list.length ? `<span class="ui-fxh">會一起發生</span>${list.map(x => `<span class="ui-fxi">${svg('arrowRight', 11)}${esc(x)}</span>`).join('')}` : '';
    };
    pop.querySelectorAll('.ssot-po').forEach(b => {
      b.addEventListener('focus', () => paint(b));
      b.addEventListener('pointerenter', () => paint(b));
    });
    paint(pop.querySelector('.ssot-po.on') || pop.querySelector('.ssot-po'));
  };
}

/* ------------------------------------------------------------------ */
/* 就地加一句（加備註、寫下一步）：貼著按鈕的小輸入框，Enter 送出（注音組字中不送）     */
/* ------------------------------------------------------------------ */
function uiPrompt(anchor, cfg) {
  const c = cfg || {};
  if (typeof gsOpenPop !== 'function') return;
  if (typeof gsClosePop === 'function') gsClosePop();
  const el = gsOpenPop('uiprompt', anchor, `<div class="ui-ph">${esc(c.title || '加備註')}</div><textarea rows="2" maxlength="${c.max || 2000}" data-ui-pin aria-label="${esc(c.title || '加備註')}" placeholder="${esc(c.placeholder || '寫一句，Enter 送出')}">${esc(c.value || '')}</textarea><div class="ui-pa"><span class="ui-perr" role="alert"></span><button type="button" class="btn sm" data-ui-pcancel>取消</button><button type="button" class="btn sm pri" data-ui-pok>${esc(c.verb || '送出')}</button></div>`, 'below', 'ui-prompt');
  if (!el) return;
  uaPlace(el, anchor, { alignLeft: false });
  const ta = el.querySelector('[data-ui-pin]');
  const ok = () => {
    const v = String(ta.value || '').trim();
    if (!v) {
      el.querySelector('.ui-perr').textContent = '先寫一句';
      ta.focus();
      return;
    }
    if (typeof gsClosePop === 'function') gsClosePop();
    const back = uaFocusable(anchor);
    if (back) back.focus({ preventScroll: true });
    c.onSubmit && c.onSubmit(v);
  };
  el.querySelector('[data-ui-pok]').addEventListener('click', ok);
  el.querySelector('[data-ui-pcancel]').addEventListener('click', () => {
    if (typeof gsClosePop === 'function') gsClosePop();
    uaFocusable(anchor)?.focus();
  });
  ta.addEventListener('keydown', e => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      ok();
    }
  });
  setTimeout(() => ta.focus(), 0);
}

/* ------------------------------------------------------------------ */
/* hover 卡：uiTip（220ms、觸控不開、鍵盤聚焦也開、Esc 關）                    */
/* ------------------------------------------------------------------ */
function uiTipAttr(html) {
  const k = 'u' + ++UA.tipSeq;
  UA.tips.set(k, html);
  if (UA.tips.size > 600) UA.tips.delete(UA.tips.keys().next().value);
  return `data-ui-tip="${k}"`;
}
function uaTipEl() {
  let el = root.querySelector('#uiTip');
  if (el) return el;
  root.insertAdjacentHTML('beforeend', '<div class="ui-tip" id="uiTip" role="tooltip"></div>');
  el = root.querySelector('#uiTip');
  el.addEventListener('pointerenter', () => clearTimeout(UA.tipT), { signal: controller.signal });
  el.addEventListener('pointerleave', () => uiTipHide(), { signal: controller.signal });
  return el;
}
/** 立刻顯示（呼叫端自己控延遲時用）。 */
function uiTipShow(anchor, html, o) {
  const body = typeof html === 'function' ? html(anchor) : html;
  if (!anchor || !body) return;
  clearTimeout(UA.tipT);
  const el = uaTipEl();
  el.className = 'ui-tip on' + (o && o.cls ? ' ' + o.cls : '');
  el.innerHTML = body;
  UA.tip = anchor;
  if (anchor.id) el.setAttribute('aria-describedby', anchor.id);
  const r = anchor.getBoundingClientRect();
  const w = Math.min((o && o.width) || 320, uaVw() - 16);
  el.style.maxWidth = w + 'px';
  const ew = el.offsetWidth || w;
  const h = el.offsetHeight || 60;
  el.style.left = Math.round(Math.max(8, Math.min(uaVw() - ew - 8, r.left))) + 'px';
  el.style.top = Math.round(r.bottom + 6 + h > uaVh() - 8 ? Math.max(8, r.top - h - 6) : r.bottom + 6) + 'px';
}
function uiTip(anchor, html, o) {
  if (typeof gsNoHover === 'function' && gsNoHover()) return;
  clearTimeout(UA.tipT);
  UA.tipT = setTimeout(() => {
    if (anchor && anchor.isConnected) uiTipShow(anchor, html, o);
  }, (o && o.delay) != null ? o.delay : 220);
}
function uiTipHide(now) {
  clearTimeout(UA.tipT);
  const hide = () => {
    const el = root.querySelector('#uiTip');
    if (el) el.classList.remove('on');
    UA.tip = null;
  };
  if (now) hide();
  else UA.tipT = setTimeout(hide, 160);
}
root.addEventListener(
  'pointerover',
  e => {
    const a = e.target.closest && e.target.closest('[data-ui-tip]');
    if (a && a !== UA.tip) uiTip(a, UA.tips.get(a.getAttribute('data-ui-tip')));
  },
  { signal: controller.signal }
);
root.addEventListener(
  'pointerout',
  e => {
    const a = e.target.closest && e.target.closest('[data-ui-tip]');
    if (a && !a.contains(e.relatedTarget)) uiTipHide();
  },
  { signal: controller.signal }
);
root.addEventListener(
  'focusin',
  e => {
    const a = e.target.closest && e.target.closest('[data-ui-tip]');
    if (a) uiTip(a, UA.tips.get(a.getAttribute('data-ui-tip')), { delay: 0 });
  },
  { signal: controller.signal }
);
root.addEventListener('focusout', e => { if (e.target.closest && e.target.closest('[data-ui-tip]')) uiTipHide(); }, { signal: controller.signal });
/* AI 工作台（awTip，hover 可移進卡片裡點來源）與金流（flTip）、圖表（#vtip 跟著游標）各自的顯示時機照舊，
   外觀收斂成同一套（ui-actions.css）；新的 hover 說明一律用 uiTip。 */

/* ------------------------------------------------------------------ */
/* 按鈕：iconBtn、btnBusy；鍵盤提示 kbdHint；檢查器標題列 uiInspHead               */
/* ------------------------------------------------------------------ */
/** 圖示按鈕：label 必填（aria-label＋hover 卡），「更多」一律 moreH。 */
function iconBtn(name, label, attrs) {
  return `<button type="button" class="iconbtn ui-ib" aria-label="${esc(label)}" ${uiTipAttr(esc(label))} ${attrs || ''}>${svg(name === 'more' ? 'moreH' : name, 15)}</button>`;
}
/** 送出中：停用＋小轉圈＋aria-busy，完成後回原字；防重送。回傳原本的 promise。 */
function btnBusy(el, p) {
  if (!el || el.getAttribute('aria-busy') === 'true') return p;
  const was = el.disabled;
  el.disabled = true;
  el.setAttribute('aria-busy', 'true');
  el.classList.add('ui-busy');
  const done = () => {
    if (!el.isConnected) return;
    el.disabled = was;
    el.removeAttribute('aria-busy');
    el.classList.remove('ui-busy');
  };
  Promise.resolve(p).then(done, done);
  return p;
}
/** 表格取得焦點時才在底部顯示一行快捷鍵；操作說明放在 ? 快捷鍵表。rows: [[鍵, 動作]] */
function kbdHint(rows, cls) {
  return `<div class="ui-kbd${cls ? ' ' + esc(cls) : ''}" data-ui-kbd aria-hidden="true">${(rows || []).map(([k, d]) => `<span><kbd>${esc(k)}</kbd> ${esc(d)}</span>`).join('')}</div>`;
}
/** 提示對應的表格：往前找第一個含表格的兄弟元素（中間可以隔著批次列、更多按鈕）。 */
function uaKbdTable(h) {
  for (let el = h.previousElementSibling; el; el = el.previousElementSibling) if (el.matches('table') || el.querySelector('table')) return el;
  return null;
}
const uaKbdSync = () => {
  const a = uaActive();
  root.querySelectorAll('[data-ui-kbd]').forEach(h => {
    const wrap = uaKbdTable(h);
    h.classList.toggle('on', !!(a && wrap && wrap.contains(a) && a.matches && a.matches('table, tr, td')));
  });
};
root.addEventListener('focusin', uaKbdSync, { signal: controller.signal });
root.addEventListener('focusout', () => setTimeout(uaKbdSync, 0), { signal: controller.signal });
/** 檢查器標題列：麵包屑＋唯一主按鈕（標題旁）＋右上 ⋯（同一份動作）＋關閉。 */
function uiInspHead(cfg) {
  const c = cfg || {};
  const more = c.obj ? `<button type="button" class="iconbtn ui-ib" data-ui-insp-more data-obj-ty="${esc(c.obj.ty)}" data-obj-id="${esc(c.obj.id)}" aria-haspopup="menu" aria-label="更多動作">${svg('moreH', 15)}</button>` : '';
  return `<div class="ui-ih">${c.icon ? svg(c.icon, 12) : ''}<span class="ui-ih-c">${esc(c.crumb || '')}</span>${c.primary || ''}<span class="ui-ih-sp"></span>${more}${c.close ? `<button type="button" class="iconbtn ui-ib" aria-label="關閉檢查器" ${bind('click', () => c.close())}>${svg('x', 15)}</button>` : ''}</div>`;
}
root.addEventListener(
  'click',
  e => {
    const b = e.target.closest && e.target.closest('[data-ui-insp-more]');
    if (!b) return;
    e.stopPropagation();
    if (uaMenuOpen() && UA.menu.anchor === b) return uaClose(true);
    uiActionsFor(b, { anchor: b, trigger: b, surface: 'inspector' });
  },
  { signal: controller.signal }
);
/* ? 快捷鍵表多兩行（不改外殼的那份清單，畫完再補）。 */
if (typeof gsShortcuts === 'function') {
  const uaBaseShortcuts = gsShortcuts;
  gsShortcuts = function () {
    const out = uaBaseShortcuts();
    const kb = root.querySelector('#modalWrap .gs-kb');
    if (kb && !kb.querySelector('[data-ui-kb]')) {
      kb.insertAdjacentHTML('beforeend', [['⇧F10', '對選到的那一筆開動作（右鍵、列尾 ⋯ 同一份）'], ['J／K', '表格上下一列，Enter 打開'], ['1～9', '狀態選單裡直接選']].map(([k, d]) => `<div data-ui-kb><kbd>${esc(k)}</kbd><span>${esc(d)}</span></div>`).join(''));
    }
    return out;
  };
}
/* 開發期提醒：一個畫面只留一顆主按鈕（實心 pri）。只在本機開發網址提醒，不影響正式站。 */
function uaPriCheck() {
  const host = (doc.defaultView && doc.defaultView.location && doc.defaultView.location.hostname) || '';
  if (!/^(localhost|127\.0\.0\.1)$/.test(host)) return;
  const inner = root.querySelector('#inner');
  if (!inner) return;
  const pri = [...inner.querySelectorAll('.btn.pri')].filter(b => b.getClientRects().length);
  const sig = (S.wb || '') + ':' + (S.tab || 0) + ':' + pri.length;
  if (pri.length > 1 && UA.warned !== sig) {
    UA.warned = sig;
    console.warn('[ui] 一個畫面多顆主按鈕：' + pri.map(b => (b.textContent || '').trim().slice(0, 12)).join('、'));
  }
}
if (typeof enhanceView === 'function') {
  const uaBaseEnhance = enhanceView;
  enhanceView = function () {
    const out = uaBaseEnhance();
    try {
      uaPlaceActs(root);
      uaPriCheck();
    } catch {
      /* 只是提醒 */
    }
    return out;
  };
}

/* ================================================================== */
/* 物件登記                                                              */
/* ================================================================== */
const uaCopy = code => {
  if (typeof oiCopyCode === 'function') return oiCopyCode(code);
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(() => toast('已複製 ' + esc(code)), () => toast('複製失敗'));
};
const uaCopyItem = code => ({ id: 'copy', label: '複製參考碼', icon: 'copy', g: 3, run: () => uaCopy(code) });

/* ---------- 營運總表的五種物件共用：狀態、改期、指派、備註（沿用 operating-master 的寫入與權限） ---------- */
const UA_OM_TY = { task: 'issue', milestone: 'milestone', session: 'rhythm', occasion: 'event', commitment: 'commitment' };
const UA_OM_KIND = { issue: 'task', milestone: 'milestone', rhythm: 'session', event: 'occasion', commitment: 'commitment' };
/** 營運總表的那一列（狀態、這一次的節奏都在列上）：先用最近一次畫出來的，沒有再算一次。 */
function uaOmRow(ty, id) {
  const kind = UA_OM_KIND[ty];
  const cached = UA.rows.get(uaKey(ty, id));
  if (cached && cached.kind === kind) return { ...cached, st: typeof omStatus === 'function' ? omStatus(cached) : cached.st };
  if (typeof omRows !== 'function') return null;
  return omRows().find(r => r.kind === kind && r.id === id) || null;
}
function uaOmResolve(ty) {
  return id => {
    const r = uaOmRow(ty, id);
    return r ? { ty, id, row: r, title: r.title } : null;
  };
}
/** 打開營運總表的檢查器（在總表才有；其他地方回到總表選那一列）。 */
function uaOmOpen(o, tab) {
  if (S.wb !== 'operating' || typeof omMasterView !== 'function') {
    if (typeof nav === 'function') nav('operating', 0);
  }
  S.omSel = o.row.key;
  S.omOpen = true;
  render();
  if (tab && typeof gsSetITab === 'function') setTimeout(() => gsSetITab(tab), 0);
}
function uaOmDate(o, iso) {
  const r = o.row;
  commit('update', r.kind === 'task' ? 'Issue' : OM_ENT[r.kind], r.title + ' 日期 → ' + iso, () => {
    const x = omApplyDate(r, iso);
    return x ? [esc(x)] : [];
  });
}
function uaOmOwner(o, who) {
  const r = o.row;
  commit('update', r.kind === 'task' ? 'Issue' : OM_ENT[r.kind], r.title + ' 負責 → ' + (who ? person(who) : '未指派'), () => {
    const x = omApplyOwner(r, who);
    return x ? [esc(x)] : [];
  });
}
/** 多選：一次 commit、一則復原。 */
function uaOmMany(objs, label, apply) {
  const ent = objs.every(o => o.row.kind === 'task') ? 'Issue' : OM_ENT[objs[0].row.kind];
  commit('update', ent, label + ' · ' + objs.length + ' 項', () => objs.map(o => apply(o.row)).filter(Boolean).map(esc));
}
function uaOmCommon(o, opts) {
  const r = o.row;
  const p = opts || {};
  const stPop = typeof omStatusPop === 'function' ? omStatusPop(r) : null;
  const items = [];
  if (stPop && !stPop.open) {
    items.push({
      id: 'status',
      label: '改狀態',
      icon: 'circle',
      key: 'S',
      g: 1,
      can: x => omCanStatus(x.row),
      sub: () => uaStatusItems({ title: stPop.title, options: stPop.options, current: stPop.current, pick: v => omSetStatus(r, v, '') })
    });
  } else if (stPop && stPop.open) {
    items.push({ id: 'status', label: '改狀態', icon: 'circle', key: 'S', g: 1, can: x => omCanStatus(x.row), run: (x, ctx) => stPop.open(ctx.anchor) });
  }
  items.push({
    id: 'due',
    label: p.dueLabel || '改期',
    icon: 'calendar',
    key: 'T',
    g: 1,
    star: !!p.dueStar,
    many: true,
    can: x => omCanDate(x.row),
    sub: (x, ctx) => {
      const sel = ctx && ctx.selection && ctx.selection.length > 1 ? ctx.selection : null;
      return {
        title: sel ? `改期 · ${sel.length} 項` : p.dueLabel || '改期',
        items: uaDateItems({
          current: sel ? '' : r.date,
          shifts: !sel,
          pick: iso => (sel ? uaOmMany(sel, '日期 → ' + iso, row => omApplyDate(row, iso)) : uaOmDate(o, iso))
        })
      };
    }
  });
  if (p.owner !== false) {
    items.push({
      id: 'assign',
      label: p.ownerLabel || '指派',
      icon: 'user',
      key: 'A',
      g: 1,
      many: true,
      can: x => omCanOwner(x.row),
      sub: (x, ctx) => {
        const sel = ctx && ctx.selection && ctx.selection.length > 1 ? ctx.selection : null;
        return uaPersonItems({
          current: sel ? '' : (r.who || [])[0] || '',
          none: r.kind === 'task' ? '未指派' : '',
          pick: who => (sel ? uaOmMany(sel, '負責 → ' + (who ? person(who) : '未指派'), row => omApplyOwner(row, who)) : uaOmOwner(o, who))
        });
      }
    });
  }
  items.push(
    { id: 'note', label: '加備註', icon: 'stickyNote', key: 'N', g: 2, run: (x, ctx) => uiPrompt(ctx.anchor, { title: '加備註 · ' + r.title, onSubmit: v => ssotAddNote(r.parent, v) }) },
    { id: 'ai', label: '問 AI', icon: 'sparkles', g: 2, hideOn: 'inspector', run: x => uaOmOpen(x, 'ai') },
    { id: 'open', label: '打開', icon: 'maximize', key: '↵', g: 3, hideOn: 'inspector', run: x => uaOmOpen(x) }
  );
  if (r.projectId && P(r.projectId) && typeof pmOpen === 'function') items.push({ id: 'project', label: '前往專案', icon: 'folder', g: 3, run: () => pmOpen(r.projectId) });
  items.push(uaCopyItem(r.id));
  return items;
}

/* ---------- 任務（issue）：樣板 ---------- */
function uaIssueResolve(id) {
  const t = ISS(id);
  if (!t) return null;
  const row = uaOmRow('issue', id) || { key: 'tk:' + id, kind: 'task', id, title: t.t, parent: t.id, projectId: t.p || '', date: t.due || '', who: t.owner ? [t.owner] : [] };
  if (!row.st && typeof omStatus === 'function') row.st = omStatus(row);
  return { ty: 'issue', id, t, row, title: t.t };
}
UI_ACTIONS.register('issue', {
  name: '任務',
  title: o => o.t.t,
  resolve: uaIssueResolve,
  actions(o) {
    const t = o.t;
    const review = typeof pmIsReview === 'function' && pmIsReview(t);
    const items = [
      {
        id: 'done',
        label: '完成',
        icon: 'check',
        key: 'D',
        g: 1,
        star: true,
        can: x => omCanTask(x.t) && x.t.st !== 'Done' && !(typeof pmIsReview === 'function' && pmIsReview(x.t)),
        run: x => omSetStatus(x.row, 'Done', ''),
        runMany: objs => uaOmMany(objs, '完成', row => omApplyStatus(row, 'Done', ''))
      },
      ...uaOmCommon(o, { dueStar: true })
    ];
    if (review) items.find(a => a.id === 'status').run = (x, ctx) => pmStatusOpen(ctx.anchor, 'review', x.id);
    items.push({
      id: 'delete',
      label: '刪除',
      icon: 'trash',
      g: 4,
      danger: true,
      // 安全線 H2 複驗：刪除與伺服器 applyIssue 同一條（pmdCanDelIssue）
      can: x => (typeof pmdCanDelIssue === 'function' ? pmdCanDelIssue(x.t) : typeof pmCanWriteIssue === 'function' ? pmCanWriteIssue(x.t) : omCanTask(x.t)),
      run: (x, ctx) => {
        if (typeof pmmDeleteTask === 'function') return pmmDeleteTask(x.t, ctx.anchor);
        ifConfirm(ctx.anchor, { title: `刪除「${x.t.t}」？`, restoreDays: 30, verb: '刪除', onConfirm: () => commit('delete', 'TODO', x.t.t, () => { DB.issues = DB.issues.filter(i => i !== x.t); return ['30 天內可以從紀錄還原']; }) });
      }
    });
    return items;
  }
});

/* ---------- 營運的其他四種：里程碑、節奏、活動、承諾 ---------- */
UI_ACTIONS.register('milestone', {
  name: '里程碑',
  title: o => o.row.title,
  resolve: uaOmResolve('milestone'),
  actions: o => [
    { id: 'done', label: '標已達成', icon: 'flag', key: 'D', g: 1, star: true, can: x => omCanStatus(x.row) && (MS(x.id) || {}).state !== 'done', run: x => omSetStatus(x.row, 'done', '') },
    ...uaOmCommon(o, { dueLabel: '改目標日', owner: false })
  ]
});
UI_ACTIONS.register('rhythm', {
  name: '節奏',
  title: o => o.row.title,
  resolve: uaOmResolve('rhythm'),
  actions: o => [
    {
      id: 'log',
      label: '補記這一次',
      icon: 'pen',
      key: 'D',
      g: 1,
      star: true,
      can: x => !!x.row.occ && omCanStatus(x.row),
      run: x => {
        const [rid, date] = String(x.row.occ.refId).split('|');
        formSession(rid, date);
      }
    },
    ...uaOmCommon(o, { owner: true, ownerLabel: '負責人' }).filter(a => a.id !== 'due')
  ]
});
UI_ACTIONS.register('event', {
  name: '活動',
  title: o => o.row.title,
  resolve: uaOmResolve('event'),
  actions: o => uaOmCommon(o, { dueLabel: '改時間', dueStar: true, ownerLabel: '負責人' })
});
UI_ACTIONS.register('commitment', {
  name: '承諾',
  title: o => o.row.title,
  resolve: uaOmResolve('commitment'),
  actions: o => [
    { id: 'log', label: '補一筆紀錄', icon: 'pen', key: 'D', g: 1, star: true, can: x => omCanStatus(x.row) && x.row.st && x.row.st.v !== '已完成', run: x => omSetStatus(x.row, '履行中', '') },
    ...uaOmCommon(o, { ownerLabel: '負責人' }).filter(a => a.id !== 'due')
  ]
});
UI_ACTIONS.table('opMaster', r => ({ ty: UA_OM_TY[r.kind], id: r.id }));
// 專案 › 任務（P-07）：第 42 輪會在新列自己帶標記；這裡先依列上的任務接上（不改 pm-* 檔）。
UI_ACTIONS.table('pmTk', r => (r.issue ? { ty: 'issue', id: r.issue.id } : null));

/* ---------- 備註：樣板（AI 備註＝套用／改寫／不要；人＝引用回覆、複製） ---------- */
if (typeof ssotNoteItem === 'function') {
  const uaBaseNoteItem = ssotNoteItem;
  ssotNoteItem = function (n, target, opts) {
    const html = uaBaseNoteItem(n, target, opts);
    if (!n || !target || ssotIsChange(n)) return html;
    const id = ssotNoteId(n);
    UA.notes.set(id, { n, target, opts: opts || {} });
    if (UA.notes.size > 800) UA.notes.delete(UA.notes.keys().next().value);
    return html.replace(/^<div class="ssot-n /, `<div data-obj-ty="note" data-obj-id="${esc(id)}" class="ssot-n `);
  };
}
UI_ACTIONS.register('note', {
  name: '備註',
  title: o => (o.n.aiNote ? 'AI 備註' : person(o.n.w) + ' 的備註'),
  resolve: id => {
    const x = UA.notes.get(id);
    return x ? { ty: 'note', id, n: x.n, target: x.target, opts: x.opts } : null;
  },
  actions(o) {
    const n = o.n;
    const ai = !!n.aiNote;
    const open = ai && !ssotVerdictOf(n) && !o.opts.readOnly;
    const repaint = () => (o.opts.repaint || render)();
    return [
      { id: 'apply', label: n.suggest && n.suggest.label ? '套用：' + n.suggest.label : '套用', icon: 'check', key: 'Y', g: 1, can: () => open, run: () => ssotVerdict(o.target.parent, o.id, 'applied', o.opts) },
      { id: 'rewrite', label: '改寫', icon: 'pen', key: 'E', g: 1, can: () => open, run: () => { SSOT.rewrite = o.id; repaint(); } },
      { id: 'dismiss', label: '不要', icon: 'x', key: 'X', g: 1, can: () => open, run: () => ssotVerdict(o.target.parent, o.id, 'dismissed', o.opts) },
      {
        id: 'quote',
        label: '引用回覆',
        icon: 'reply',
        key: 'R',
        g: 2,
        can: () => !o.opts.readOnly && !!root.querySelector('#ssotNoteIn'),
        run: () => {
          const ta = root.querySelector('#ssotNoteIn');
          if (!ta) return;
          ta.value = (ai ? '' : '@' + person(n.w) + ' ') + '「' + String(n.x || '').slice(0, 60) + '」' + (ta.value ? ' ' + ta.value : ' ');
          ta.dispatchEvent(new (doc.defaultView.Event)('input', { bubbles: true }));
          ta.focus();
        }
      },
      { id: 'source', label: '開來源', icon: 'link', g: 3, can: () => !!(n.source && ssotSourceLabel(n.source)), run: () => ssotOpenSource(n.source) },
      {
        id: 'copytext',
        label: '複製文字',
        icon: 'copy',
        g: 3,
        run: () => {
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(String(n.x || '')).then(() => toast('已複製'), () => toast('複製失敗'));
        }
      }
    ];
  }
});

/* ---------- 專案（P-01）：第 42 輪重做總表時沿用這一份 ---------- */
// §2.1 的短寫法：register(type, (obj, ctx) => [...], { resolve, title })
UI_ACTIONS.register(
  'project',
  o => [
    {
      id: 'status',
      label: '改狀態',
      icon: 'circle',
      key: 'S',
      g: 1,
      star: true,
      can: x => (typeof pmCanEditProject === 'function' ? pmCanEditProject(x.p) : isOwner()),
      run: (x, ctx) => pmStatusOpen(ctx.anchor, 'project', x.id)
    },
    {
      id: 'note',
      label: '加備註',
      icon: 'stickyNote',
      key: 'N',
      g: 2,
      // 跟「掛到這個專案」同一條（負責人、帶領人、可整理的參與者）：沒參與的成員不出現
      can: x => (typeof pmCanLinkTo === 'function' ? pmCanLinkTo(x.p) : isOwner()),
      run: (x, ctx) => uiPrompt(ctx.anchor, { title: '加備註 · ' + x.p.t, onSubmit: v => ssotAddNote(x.p.id, v) })
    },
    { id: 'open', label: '前往專案', icon: 'folder', key: '↵', g: 3, star: true, run: x => pmOpen(x.id) },
    uaCopyItem(o.p.no || o.id)
  ],
  {
    name: '專案',
    title: o => o.p.t,
    resolve: id => {
      const p = P(id);
      return p ? { ty: 'project', id, p } : null;
    }
  }
);
UI_ACTIONS.table('pmMt', r => (r.p ? { ty: 'project', id: r.p.id } : null));
UI_ACTIONS.table('pmMtMine', r => (r.p ? { ty: 'project', id: r.p.id } : null));

/* ---------- 詢問（S-01）：第 45 輪補齊延後、輕推的細節 ---------- */
function uaSrOpen(r, focusReply) {
  if (typeof srFocus === 'function' && S.wb !== 'signal') return srFocus(r.id);
  S.sr.sel = 'r:' + r.id;
  S.sr.open = 'r:' + r.id;
  if (typeof rqSeen === 'function') rqSeen(r);
  render();
  if (focusReply) setTimeout(() => root.querySelector('[data-sr-input="' + CSS.escape(r.id) + '"]')?.focus(), 30);
}
UI_ACTIONS.register('request', {
  name: '詢問',
  title: o => rqText(o.r),
  resolve: id => {
    const r = typeof rqFind === 'function' ? rqFind(id) : null;
    return r ? { ty: 'request', id, r } : null;
  },
  actions: o => {
    const pending = x => !x.r.resolvedAt && !x.r.firstReplyAt;
    return [
      { id: 'reply', label: '回覆', icon: 'reply', key: 'R', g: 1, star: true, can: x => !x.r.resolvedAt && (rqCanAnswer(x.r) || rqInvolves(x.r)) && x.r.kind !== 'promise', run: x => uaSrOpen(x.r, true) },
      { id: 'ack', label: '收到，晚點處理', icon: 'clock', g: 1, can: x => pending(x) && rqCanAnswer(x.r) && x.r.kind !== 'promise' && !(x.r.kind === 'decision' && x.r.choice != null), run: x => rqAck(x.id) },
      {
        id: 'defer',
        label: '延後（寫理由，只能一次）',
        icon: 'clock',
        g: 1,
        can: x => pending(x) && rqCanAnswer(x.r) && x.r.kind !== 'promise' && !x.r.deferReason,
        run: (x, ctx) =>
          uiPrompt(ctx.anchor, {
            title: '延後的理由（只能延一次，逾期紀錄保留）',
            max: 200,
            verb: '延後',
            onSubmit: v => {
              rqDeferDrafts.set(x.id, v);
              rqDeferStay = true;
              try {
                rqDefer(x.id);
              } finally {
                rqDeferStay = false;
              }
            }
          })
      },
      { id: 'resolve', label: '結案', icon: 'checkCircle', key: 'D', g: 1, star: true, can: x => !x.r.resolvedAt && (rqInvolves(x.r) || rqCanAnswer(x.r)) && (x.r.kind !== 'discuss' || x.r.from === DB.me), run: x => rqResolve(x.id) },
      { id: 'nudge', label: '輕推', icon: 'bell', g: 2, can: x => pending(x) && x.r.from === DB.me && !rqCanAnswer(x.r), run: x => rqNudge(x.id) },
      { id: 'jump', label: '跳到那一行', icon: 'arrowRight', g: 3, run: x => rqJump(x.id) },
      uaCopyItem(o.id)
    ];
  }
});
UI_ACTIONS.table('srMaster', r => (r.kind === 'req' && r.r ? { ty: 'request', id: r.r.id } : null));

/* ---------- 金流：財務節奏項（F-01）、交易（F-09／F-10）、憑證（F-08）。權限同 SSOT-10／13（只有負責人寫） ---------- */
const uaFr = id => (typeof frRows === 'function' ? frRows().find(x => x.key === id) : null);
UI_ACTIONS.register('finrhythm', {
  name: '財務節奏',
  title: o => o.x.title,
  resolve: id => {
    const x = UA.rows.get(uaKey('finrhythm', id)) || uaFr(id);
    return x ? { ty: 'finrhythm', id, x: uaFr(id) || x } : null;
  },
  actions: () => {
    const check = x => x.rule.how === 'check' && !x.rule.sys;
    const open = x => {
      S.fr.sel = x.key;
      S.fr.rule = null;
      if (check(x) || x.rule.sys === 'mail') {
        S.fr.open = x.key;
        S.fr.insp = '';
      } else {
        S.fr.open = '';
        S.fr.insp = x.key;
      }
      render();
    };
    return [
      { id: 'done', label: '打勾完成', icon: 'check', key: 'D', g: 1, star: true, can: o => isOwner() && check(o.x) && !o.x.done && !o.x.skipped, run: o => frCheckDone(o.x) },
      { id: 'proof', label: '上傳完成證明', icon: 'upload', key: 'U', g: 1, star: true, can: o => isOwner() && !check(o.x) && o.x.rule.sys !== 'mail' && !o.x.done && !o.x.skipped && !(o.x.judge && o.x.rule.how === 'system'), run: o => open(o.x) },
      { id: 'skip', label: '這一期跳過（寫理由）', icon: 'skip', g: 1, can: o => isOwner() && !o.x.done && !o.x.skipped && check(o.x), run: (o, ctx) => uiPrompt(ctx.anchor, { title: '這一期不用做？寫一句原因', max: 200, verb: '跳過', onSubmit: v => { S.fr.draft[o.x.key] = { ...(S.fr.draft[o.x.key] || {}), skip: v }; frSkip(o.x); } }) },
      { id: 'undo', label: '取消完成', icon: 'undo', g: 1, can: o => isOwner() && !!o.x.run && (o.x.done || o.x.skipped), run: o => frUndoRun(o.x) },
      { id: 'rule', label: '改規則與負責人', icon: 'pen', g: 2, can: o => isOwner(), run: o => frEditRule(o.x.rule.id) },
      { id: 'open', label: '打開', icon: 'maximize', key: '↵', g: 3, hideOn: 'inspector', run: o => open(o.x) }
    ];
  }
});
UI_ACTIONS.table('frMaster', x => (x.rule ? { ty: 'finrhythm', id: x.key } : null));

UI_ACTIONS.register('txn', {
  name: '交易',
  title: o => o.t.t,
  resolve: id => {
    const t = TX(id);
    return t ? { ty: 'txn', id, t } : null;
  },
  actions: () => [
    {
      id: 'cat',
      label: '改類別',
      icon: 'tag',
      g: 1,
      many: true,
      can: o => isOwner() && !(typeof cfTxLocked === 'function' && cfTxLocked(o.t)),
      run: (o, ctx) => {
        const sel = ctx.selection && ctx.selection.length > 1 ? ctx.selection.map(x => x.id) : [o.id];
        if (typeof fbCatPop === 'function') fbCatPop(ctx.anchor, { title: sel.length > 1 ? `把 ${sel.length} 筆改成（清單固定）` : '改類別（清單固定）', current: sel.length > 1 ? '' : o.t.cat, onPick: v => fbBatchCat(sel, v) });
      },
      runMany: (objs, ctx) => fbCatPop(ctx.anchor, { title: `把 ${objs.length} 筆改成（清單固定）`, onPick: v => fbBatchCat(objs.map(x => x.id), v) })
    },
    { id: 'note', label: '加註', icon: 'stickyNote', key: 'N', g: 2, star: true, can: o => isOwner() || o.t.author === DB.me, run: (o, ctx) => uiPrompt(ctx.anchor, { title: (typeof cfTxLocked === 'function' && cfTxLocked(o.t) ? '加註（只新增）· ' : '備註 · ') + o.t.t, onSubmit: v => uaTxnNote(o.id, v) }) },
    { id: 'voucher', label: '補憑證', icon: 'upload', g: 2, can: o => isOwner() || o.t.author === DB.me, run: o => { S.fb.tTab = 'insp'; S.selTxn = o.id; S.fb.selOpen = true; render(); } },
    // 帳本列尾原本的 ⌄ 選單（上傳憑證、編輯、刪除）收進同一份清單（第 49 輪 C-02）
    { id: 'edit', label: '編輯（完整欄位）', icon: 'pen', g: 1, can: o => isOwner() && !(typeof cfTxLocked === 'function' && cfTxLocked(o.t)), run: o => formTxn(o.id) },
    { id: 'attach', label: '上傳憑證', icon: 'paperclip', g: 2, can: o => isOwner() && typeof cfAttach === 'function', run: o => cfAttach(o.id) },
    { id: 'delete', label: '刪除', icon: 'trash', g: 4, danger: true, can: o => isOwner() && !(typeof cfTxLocked === 'function' && cfTxLocked(o.t)) && !(typeof cfMatched === 'function' && cfMatched(o.t)), run: o => delTxn(o.id) },
    { id: 'rec', label: '開勾稽', icon: 'link', g: 3, can: () => isOwner(), run: o => { S.fb.tTab = 'rec'; S.selTxn = o.id; S.fb.selOpen = true; render(); } },
    { id: 'open', label: '打開檢查器', icon: 'maximize', key: '↵', g: 3, hideOn: 'inspector', run: o => { S.fb.tTab = 'insp'; S.selTxn = o.id; S.fb.selOpen = true; render(); } },
    { id: 'copy', label: '複製列號', icon: 'copy', g: 3, run: o => uaCopy(String(o.t.ledgerRow || o.id)) }
  ]
});
/** 交易加註：直接送選單裡寫的那一句（不碰檢查器裡打到一半的草稿）。規則同 fbAddNote：負責人或建立者；已結帳只新增。 */
function uaTxnNote(id, text) {
  const t = TX(id);
  const x = String(text || '').trim();
  if (!t || !x) return;
  if (!(isOwner() || t.author === DB.me)) return deny();
  const locked = typeof cfTxLocked === 'function' && cfTxLocked(t);
  const before = Array.isArray(t.notes) ? t.notes.slice() : undefined;
  const n = { at: typeof fbStamp === 'function' ? fbStamp() : nowts(), by: DB.me, text: x.slice(0, 2000) };
  commit('update', locked ? '交易加註' : '交易備註', t.t, () => {
    t.notes = [...(Array.isArray(t.notes) ? t.notes : []), n];
    return [locked ? '加註（只新增，金額、日期、歸屬維持鎖定）' : '備註 +1'];
  }, () => {
    if (before === undefined) delete t.notes;
    else t.notes = before;
    render();
  });
}
UI_ACTIONS.register('voucher', {
  name: '憑證',
  title: o => o.label,
  resolve: (id, el) => {
    const tr = el && el.closest ? el.closest('tr') : null;
    return { ty: 'voucher', id, label: tr ? (tr.cells[1] && tr.cells[1].textContent) || id : id };
  },
  actions: () => [
    { id: 'open', label: '預覽', icon: 'maximize', key: '↵', g: 3, star: true, run: o => { S.fb.vSel = o.id; render(); } },
    { id: 'copy', label: '複製參考碼', icon: 'copy', g: 3, run: o => uaCopy(o.id) }
  ]
});

/* 選單被別的方式關掉（點外面、另一個浮層）：把「選單開著」的列標記收掉 */
root.addEventListener(
  'mousedown',
  () =>
    setTimeout(() => {
      if (uaMenuOpen()) return;
      if (UA.menu && UA.menu.row) UA.menu.row.classList.remove('ui-menu-on');
      UA.menu = null;
      root.querySelectorAll('tr.ui-menu-on').forEach(tr => tr.classList.remove('ui-menu-on'));
    }, 0),
  { signal: controller.signal }
);

/* ==================================================================
   第 49b 輪 · 跨模組「這筆變了」（C-17 · principles U6）
     objChanged(ty, id, { src })   commit 成功、併回伺服器現況（另一個席位／分頁）時自動發；別的模組也可以自己發。
     OBJ_SYNC.on(fn)               訂閱；fn(items) 一個畫面幀只叫一次，items＝[{ ty, id, collection, src }]
     root 上同時發 'yz:objchanged'（detail.items），給不在同一個閉包裡的程式。
   規則：只讀畫面已經拿到的資料（伺服器依權限給的），不會因為事件去伺服器多拿任何一筆；
   聽的人不得 commit（發送中再發的事件一律丟掉），所以不會循環；同一幀合併，內容沒變的元素不重畫。
   內建的聽眾：開著的檢查器（抽屜）、日誌行裡的物件卡、日誌右側「正在做的事」（另一個席位寫入、你正在打字時）。
   同一個人開兩個分頁：存檔成功後用 BroadcastChannel 只傳「版本號」，另一個分頁立刻照平常的路徑去伺服器對版本（不用等輪詢、不用重新整理）。
   ================================================================== */
const OSY = { q: new Map(), t: 0, subs: [], emitting: false, seq: 0, bc: null, from: null };
const OSY_TY = { issues: 'issue', milestones: 'milestone', rhythms: 'rhythm', sessions: 'rhythm', occasions: 'occasion', commitments: 'commitment', projects: 'project', requests: 'request', txns: 'txn', reimb: 'reimb', docObjects: 'doc_object', files: 'asset', links: 'link', decisions: 'decision', threads: 'thread', phases: 'phase', phaseCycles: 'cycle', journal: 'journal', privateJournal: 'journal', todayIssues: 'todayIssue', dayLogs: 'dayLog', objectComments: 'note', lineComments: 'comment', journalComments: 'comment', chatMessages: 'message', chatChannels: 'channel', folders: 'folder', finRhythms: 'finrhythm', finRuns: 'finrhythm', contracts: 'contract', terms: 'term', invoices: 'invoice', intake: 'intake', bank: 'bank' };
const OBJ_SYNC = {
  on(fn) {
    OSY.subs.push(fn);
    return () => (OSY.subs = OSY.subs.filter(f => f !== fn));
  },
  emit: (ty, id, info) => objChanged(ty, id, info)
};
function objChanged(ty, id, info) {
  if (!ty || OSY.emitting) return;
  const i = info || {};
  const key = ty + '\u0000' + (id || '*');
  if (!OSY.q.has(key)) OSY.q.set(key, { ty, id: id || '*', collection: i.collection || '', src: i.src || 'local' });
  if (OSY.t) return;
  const w = doc.defaultView;
  const raf = w && typeof w.requestAnimationFrame === 'function' ? f => w.requestAnimationFrame(f) : f => setTimeout(f, 16);
  OSY.t = raf(osyFlush) || 1;
}
function osyFlush() {
  OSY.t = 0;
  if (!OSY.q.size || !root.isConnected) return OSY.q.clear();
  const items = [...OSY.q.values()];
  OSY.q.clear();
  OSY.emitting = true;
  try {
    for (const fn of OSY.subs) {
      try {
        fn(items);
      } catch (err) {
        console.warn('[obj-sync] listener', err);
      }
    }
    try {
      const Ev = doc.defaultView && doc.defaultView.CustomEvent;
      if (Ev) root.dispatchEvent(new Ev('yz:objchanged', { detail: { items } }));
    } catch {}
  } finally {
    OSY.emitting = false;
  }
}
function osyFromChanges(changes, src) {
  for (const c of changes || []) objChanged(OSY_TY[c.collection] || c.collection, c.id, { collection: c.collection, src });
}
/** 這一筆 commit 碰到了哪些列。資料庫模式比存檔管線的基準線（不另外序列化整份資料）；示範站沿用 undo-coverage 剛比出來的。 */
const osyBaseCommit = commit;
commit = function (op, ent, label, apply, undoFn) {
  if (OSY.emitting) return osyBaseCommit.apply(this, arguments);
  const live = typeof OP_LIVE !== 'undefined' && !!OP_LIVE;
  const before = live ? OP_BASELINE : null;
  const ucSeq = typeof UC !== 'undefined' ? UC.seq || 0 : 0;
  OSY.from = UA_LAST_SURFACE();
  const out = osyBaseCommit.apply(this, arguments);
  try {
    if (live && before && OP_BASELINE && OP_BASELINE !== before) osyFromChanges(diffCollections(before, OP_BASELINE), 'local');
    else if (typeof UC !== 'undefined' && (UC.seq || 0) !== ucSeq && UC.lastChanges) osyFromChanges(UC.lastChanges, 'local');
    else objChanged('*', '*', { src: 'local' });
  } catch (err) {
    console.warn('[obj-sync] diff', err);
  }
  return out;
};
/** 這次寫入是從哪裡按的：抽屜裡按的，抽屜自己已經重畫過，聽眾就不再畫一次（不閃）。 */
function UA_LAST_SURFACE() {
  const h = typeof UC !== 'undefined' && UC.hist && UC.hist[0];
  const el = (h && Date.now() - h.at < 1500 && h.el) || (shadow && shadow.activeElement) || null;
  return el && el.closest && el.closest('#drawer') ? 'drawer' : '';
}
/* 併回伺服器現況（另一個席位或分頁寫的）：比合併前後的基準線，發 src='remote'。 */
if (typeof opMergeRemoteOnce === 'function') {
  const osyBaseMerge = opMergeRemoteOnce;
  opMergeRemoteOnce = async function () {
    const before = typeof OP_BASELINE !== 'undefined' ? OP_BASELINE : null;
    const out = await osyBaseMerge.apply(this, arguments);
    try {
      if (before && OP_BASELINE && OP_BASELINE !== before) {
        OSY.from = '';
        osyFromChanges(diffCollections(before, OP_BASELINE), 'remote');
      }
    } catch (err) {
      console.warn('[obj-sync] merge diff', err);
    }
    return out;
  };
}
/* 同一個人另一個分頁：存檔成功（版本前進）就廣播版本號；收到比自己新的就照平常的路徑對一次版本。 */
if (typeof OP_LIVE !== 'undefined' && OP_LIVE && typeof opFlush === 'function') {
  try {
    const BC = doc.defaultView && doc.defaultView.BroadcastChannel;
    if (BC) {
      OSY.bc = new BC('yz-operating-sync');
      OSY.bc.onmessage = e => {
        const v = e && e.data && typeof e.data.v === 'number' ? e.data.v : 0;
        if (!v || v <= OP_VERSION || OP_SENDING) return;
        if (typeof opCheckRemoteVersion === 'function') opCheckRemoteVersion();
      };
      if (controller.signal) controller.signal.addEventListener('abort', () => { try { OSY.bc.close(); } catch {} });
      const osyBaseFlush = opFlush;
      opFlush = async function () {
        const v0 = OP_VERSION;
        const out = await osyBaseFlush.apply(this, arguments);
        try {
          if (OP_VERSION > v0 && OSY.bc) OSY.bc.postMessage({ v: OP_VERSION });
        } catch {}
        return out;
      };
    }
  } catch {}
}

/* ---------- 內建聽眾 ---------- */
OSY.sigs = new Map();
/** 抽屜看的那一筆目前的內容（只讀畫面已有的資料）。 */
function osySig(id) {
  const get = [typeof ISS === 'function' && ISS, typeof TX === 'function' && TX, typeof P === 'function' && P, typeof MS === 'function' && MS, typeof OCC === 'function' && OCC, typeof RH === 'function' && RH, typeof CMT === 'function' && CMT, typeof EVT === 'function' && EVT].filter(Boolean);
  for (const f of get) {
    try {
      const o = f(id);
      if (o && typeof o === 'object') return JSON.stringify(o);
    } catch {}
  }
  return '';
}
if (typeof openDrawer === 'function') {
  const osyBaseOpenDrawer = openDrawer;
  openDrawer = function (type, id) {
    const out = osyBaseOpenDrawer.apply(this, arguments);
    if (id) OSY.sigs.set(id, osySig(id));
    return out;
  };
}
const osyTyping = () => {
  const a = shadow && shadow.activeElement;
  return !!a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName || ''));
};
OBJ_SYNC.on(items => {
  // ① 開著的檢查器（抽屜，日誌裡停靠在右側的也是它）：看的那一筆變了、而且不是在抽屜裡改的、焦點不在抽屜裡 → 就地重畫、保留捲動位置。
  const dr = root.querySelector('#drawer.on');
  const top = typeof S !== 'undefined' && S.stack && S.stack.length ? S.stack[S.stack.length - 1] : null;
  const from = OSY.from;
  OSY.from = null;
  // 只知道「有寫入、不知道哪一列」（'*'）時，比這一筆的內容有沒有變，沒變就不重畫（不閃）。
  const sig = top && top.id ? osySig(top.id) : '';
  const prev = top && top.id ? OSY.sigs.get(top.id) : undefined;
  if (top && top.id) OSY.sigs.set(top.id, sig);
  const hit = top && top.id && (items.some(x => x.id === top.id) || (items.some(x => x.id === '*') && prev !== undefined && prev !== sig));
  if (dr && hit && from !== 'drawer' && !dr.contains(shadow && shadow.activeElement) && typeof paintDrawer === 'function') {
    const body = dr.querySelector('#drBody');
    const y = body ? body.scrollTop : 0;
    paintDrawer();
    const b2 = dr.querySelector('#drBody');
    if (b2) b2.scrollTop = y;
  }
  // ② 日誌：另一個席位寫進來、你正在打字（整頁暫不重畫）時，物件卡與右側「正在做的事」先就地更新。
  if (!items.some(x => x.src === 'remote') || typeof S === 'undefined' || S.wb !== 'journal' || !osyTyping()) return;
  const ids = new Set(items.map(x => x.id));
  root.querySelectorAll('.jd-canvas .eb[data-t="obj"][data-id]').forEach(eb => {
    if (eb.contains(shadow.activeElement)) return;
    const bid = eb.getAttribute('data-id');
    const peer = eb.closest('#jcPeer');
    const who = peer ? peer.getAttribute('data-author') : DB.me;
    const book = typeof journals !== 'undefined' && journals.team ? journals.team : null;
    const b = book && book[who] && book[who][S.jday] ? (book[who][S.jday].blocks || []).find(x => x.id === bid) : null;
    if (!b || !b.obj || !(ids.has(b.obj.rid) || ids.has('*')) || typeof objHtml !== 'function') return;
    const tmp = doc.createElement('div');
    tmp.innerHTML = objHtml(b);
    const fresh = [...tmp.children];
    const old = [...eb.children].slice(-fresh.length);
    if (!fresh.length || old.length !== fresh.length) return;
    if (old.map(e => e.textContent).join('\u0000') === fresh.map(e => e.textContent).join('\u0000')) return;
    old.forEach((e, i) => e.replaceWith(fresh[i]));
  });
  const doing = root.querySelector('#stkDoing');
  if (doing && !doing.contains(shadow.activeElement) && typeof jdPaintSide === 'function' && items.some(x => x.ty === 'journal' || x.ty === 'issue' || x.id === '*')) {
    try {
      jdPaintSide();
    } catch {}
  }
});

/* ==================================================================
   第 49b 輪 · 佐證上傳位 evidenceSlot（C-18 · #73 · principles U8）
   上傳 → 讀回（檔案抽出的文字第一段）→ 附出處（檔名 · 第 1 段，點了開原文）。
   第 42 輪 pm-after 的同名元件收編到這裡（同一組參數，資料端沿用專案硬碟的上傳）：
     evidenceSlot({ key, label, files:[asset], can, project, folderId, match(name)→bool, hint, attrs, upload(files) })
   files 只來自伺服器依權限給的那一份；別人私人空間的檔不列（連檔名都不出現）。can 只決定有沒有上傳位，
   上傳一律走伺服器（專案硬碟的守門）。
   ================================================================== */
I.file ??= '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>';
const evParas = text =>
  String(text || '')
    .split(/\n\s*\n|\r?\n/)
    .map(s => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
const evCut = (s, n) => (typeof pmCut === 'function' ? pmCut(s, n) : String(s || '').length > n ? String(s).slice(0, n - 1) + '…' : String(s || ''));
const evSeen = a => !!a && !(a.space === 'personal' && a.author && a.author !== DB.me);
function evidenceSlot(cfg) {
  const files = (cfg.files || []).filter(evSeen);
  const can = !!cfg.can && (!!cfg.upload || !!(cfg.project && cfg.folderId));
  const read = a => {
    const first = evParas(a.text)[0] || '';
    return first
      ? `<q class="pma-ev-q" title="${esc(a.name + ' · 第 1 段')}">${esc(evCut(first, 60))}</q><em class="pma-ev-s">${svg('file', 11)}${esc(evCut(a.name, 22))} · 第 1 段</em>`
      : `<em class="pma-ev-s">${svg('file', 11)}${esc(evCut(a.name, 22))} · 文字抽出後在這裡讀回</em>`;
  };
  const up = can && files.length ? `<button type="button" class="pma-ev-up" data-ev-up="${esc(cfg.key)}" title="${esc(cfg.hint || '上傳到這一格')}" ${bind('click', () => evidencePick(cfg))}>${svg('upload', 12)}再上傳</button>` : '';
  const empty = can
    ? `<button type="button" class="pma-ev-none pmt-kit-drop" title="${esc(cfg.hint || '或點一下選檔')}" ${bind('click', () => evidencePick(cfg))}>拖檔到這格</button>`
    : '<span class="ssot-dim pma-ev-none">還沒有</span>';
  return `<div class="pma-ev${files.length ? ' has' : ''}" data-ev-slot="${esc(cfg.key)}" data-obj-ty="evidence" data-obj-id="${esc(cfg.key)}" ${cfg.attrs || ''} ${can ? evidenceDrop(cfg) : ''}>
    <div class="pma-ev-h">${svg(files.length ? 'check' : 'upload', 13)}<b>${esc(cfg.label)}</b>${up}</div>
    ${files.map(a => `<button type="button" class="pma-ev-f" data-ev-file="${esc(a.id)}" ${bind('click', () => (typeof pmAssetDrawer === 'function' ? pmAssetDrawer(a.id) : openDrawer('asset', a.id)))}>${read(a)}</button>`).join('') || empty}
  </div>`;
}
/** 上傳時檔名不像這一格（例如「0911.m4a」放進「摘要」）：前面補格名，之後依檔名歸位。 */
function evidenceName(cfg, file) {
  if (!cfg.match || cfg.match(file.name)) return file;
  try {
    return new File([file], cfg.label + '_' + file.name, { type: file.type, lastModified: file.lastModified });
  } catch {
    return file;
  }
}
function evidenceDrop(cfg) {
  return `${bind('dragover', event => {
    event.preventDefault();
    event.currentTarget.classList.add('drag');
  })} ${bind('dragleave', event => event.currentTarget.classList.remove('drag'))} ${bind('drop', event => {
    event.preventDefault();
    event.currentTarget.classList.remove('drag');
    const files = event.dataTransfer && event.dataTransfer.files ? [...event.dataTransfer.files] : [];
    if (files.length) evidenceUpload(cfg, files);
  })}`;
}
function evidencePick(cfg) {
  const input = doc.createElement('input');
  input.type = 'file';
  input.setAttribute('aria-label', '選擇要上傳到「' + cfg.label + '」的檔案');
  input.style.display = 'none';
  root.append(input);
  input.onchange = () => {
    const files = [...(input.files || [])];
    input.remove();
    if (files.length) evidenceUpload(cfg, files);
  };
  input.click();
}
async function evidenceUpload(cfg, files) {
  if (!cfg.can) return deny();
  const named = files.map(f => evidenceName(cfg, f));
  let done = [];
  if (cfg.upload) done = (await cfg.upload(named)) || [];
  else if (cfg.project && cfg.folderId && typeof pmUploadFiles === 'function') done = await pmUploadFiles(cfg.project, cfg.folderId, named);
  else return;
  if (!active) return;
  if (done.length) toast(`已上傳 <b>${done.length}</b> 個檔案到「${esc(cfg.label)}」` + (OP_LIVE ? '' : '　<span style="color:var(--text-3)">· 預覽模式不保存</span>'));
  render();
}

/* ==================================================================
   第 49b 輪 · 訪談提案膠囊（C-19 · #73／#74 · principles U7）
   營運檢查器：任務的「卡點」、里程碑的「風險」旁，有實況訪談給你的待確認建議時才出現一顆膠囊
   「訪談 W37 第 2 題 · 待你確認」；點了到右側「實況」那一則建議（套用／修改／不要都在那裡，伺服器寫）。
   資料只讀第 44 輪 /status-interview 已經回給「本人」的建議（伺服器只給本人的），沒有就不顯示。
   ================================================================== */
const SITV_PILL_KIND = { task: ['task_blocker', 'tk:'], milestone: ['milestone_risk', 'ms:'] };
function sitvPillFor(r) {
  const k = r && SITV_PILL_KIND[r.kind];
  if (!k || typeof sitvData !== 'function' || typeof SITV === 'undefined') return null;
  if (OP_LIVE && !SITV.loaded) return null; // 還沒讀過就不為了膠囊另外去讀（實況面板讀到之後會重畫）
  const d = sitvData();
  if (!d || !d.me || d.me.seat !== DB.me) return null;
  return (d.me.suggestions || []).find(x => x.state === 'pending' && x.kind === k[0] && x.targetRef === k[1] + r.id) || null;
}
function sitvPillLabel(x) {
  const src = (x && x.source) || {};
  const lb = String(src.label || '實況訪談').replace(/^實況/, '').replace(/\s*·\s*/g, ' ');
  return lb + ' · 待你確認';
}
function sitvPillHtml(r) {
  const x = sitvPillFor(r);
  if (!x) return '';
  return `<button type="button" class="ui-itv" data-ui-itv="${esc(x.id)}" ${bind('click', () => sitvPillOpen(x.id))}>${svg('sparkles', 12)}<span>${esc(sitvPillLabel(x))}</span></button>`;
}
function sitvPillOpen(id) {
  SITV.tab = 'live';
  SITV.view = isOwner() ? 'mine' : '';
  render();
  setTimeout(() => {
    const card = root.querySelector('[data-sitv-sug="' + CSS.escape(id) + '"]');
    if (!card) return;
    if (card.scrollIntoView) card.scrollIntoView({ block: 'nearest' });
    const ta = card.querySelector('textarea');
    if (ta) ta.focus();
  }, 30);
}
if (typeof omInspector === 'function') {
  const uaItvBaseInspector = omInspector;
  omInspector = function (r) {
    const html = uaItvBaseInspector.apply(this, arguments);
    if (!r || !SITV_PILL_KIND[r.kind] || html.indexOf('ssot-kv') < 0) return html;
    const pill = sitvPillHtml(r);
    if (!pill) return html;
    if (r.kind === 'task') {
      const at = html.indexOf('<dt>卡點</dt><dd>');
      if (at < 0) return html;
      const end = html.indexOf('</dd>', at);
      return end < 0 ? html : html.slice(0, end) + pill + html.slice(end);
    }
    // 里程碑原本沒有「風險」欄：有建議時才多一列
    const end = html.indexOf('</dl>');
    return end < 0 ? html : html.slice(0, end) + `<dt>風險</dt><dd>${pill}</dd>` + html.slice(end);
  };
}

/* ==================================================================
   第 41 輪日誌的動作登記（第 49b 輪 · principles §2.1）
   日誌行 block、物件膠囊 chip、正在做的事 doing：清單就是 journal-actions 的 jrnBlockUiDef()／jrnChipUiDef()／jrnDoingUiDef()，
   右鍵、Shift+F10／選單鍵、手機長按一律由這裡的委派打開（journal-actions 不再自己攔，免得開兩次）；
   畫法用日誌自己的小選單（與行首把手同一個），日誌編輯區（contenteditable）仍保留原生右鍵。
   ================================================================== */
/** 把日誌的項目（{ id:'sep' } 分組、can()/run()/sub() 不帶參數）轉成 UI_ACTIONS 的格式（組號 g、sep:true）。 */
function uaJrnItems(list) {
  const out = [];
  let g = 1;
  for (const x of list || []) {
    if (!x) continue;
    if (x.id === 'sep') { g = Math.min(3, g + 1); continue; }
    out.push({
      id: x.id,
      label: x.label,
      icon: x.icon,
      key: x.key,
      star: !!x.star,
      danger: !!x.danger,
      g: x.danger ? 4 : g,
      can: x.can ? () => { try { return !!x.can(); } catch { return false; } } : undefined,
      run: x.run ? () => x.run() : undefined,
      sub: x.sub ? () => uaJrnItems(typeof x.sub === 'function' ? x.sub() : x.sub) : undefined
    });
  }
  return out;
}
if (typeof jrnBlockUiDef === 'function' && typeof jrnOpenFor === 'function') {
  const uaJrnLpOk = t => !(t && t.closest && t.closest('button:not(.jo-doing), a, input, textarea, .stk'));
  const uaJrnReg = (ty, name, mk) => {
    const fn = mk();
    UI_ACTIONS.register(ty, {
      name,
      title: () => '',
      resolve: (id, el) => (el && S.wb === 'journal' ? jrnObjFor(el) : null),
      actions: (o, ctx) => uaJrnItems(fn(o, ctx || {})),
      lpOk: uaJrnLpOk,
      open: (host, opt) => {
        const out = jrnOpenFor(host, { at: opt.at, anchor: opt.anchor, sheet: opt.sheet });
        // 長按開的：放開手指之後補發的滑鼠事件不再打開文件頁（journal-actions 的 touchend 依這個起算）
        if (out && opt.sheet) JRN.lpFired = Date.now();
        return out;
      }
    });
  };
  uaJrnReg('block', '日誌行', jrnBlockUiDef);
  uaJrnReg('chip', '物件', jrnChipUiDef);
  uaJrnReg('doing', '正在做的事', jrnDoingUiDef);
}

/* ==================================================================
   第 26c 輪：專案對話的訊息（P-16）登記成 message 型別
   右鍵、Shift+F10／選單鍵、手機長按都開這一份；權限照訊息 hover 工具列（pmtMsg）原本的判斷，不新增規則：
   回覆＝頻道不是唯讀（伺服器 chat.post 同一條）；轉任務、開議題＝pmCanLinkTo（可以整理這個專案）；
   加備註＝pmIsMember；刪除＝自己發的（伺服器只收本人刪自己的）。執行一律呼叫原本的函式（commit 管線）。
   ================================================================== */
if (typeof pmtMsg === 'function') {
  const uaMsgOf = id => (DB.chatMessages || []).find(m => m.id === id) || null;
  UI_ACTIONS.register('message', {
    name: '訊息',
    title: o => pmWho(o.m.w) + ' 的訊息',
    resolve: id => {
      const m = uaMsgOf(id);
      if (!m || (typeof pmIsStatusMsg === 'function' && pmIsStatusMsg(m))) return null;
      const c = (DB.chatChannels || []).find(x => x.id === m.channelId) || null;
      const p = c ? P(c.projectId) : null;
      return p ? { ty: 'message', id, m, c, p } : null;
    },
    actions(o) {
      const m = o.m;
      const meta = m.meta || {};
      return [
        {
          id: 'reply',
          label: '回覆',
          icon: 'reply',
          key: 'R',
          g: 1,
          star: true,
          can: () => !!o.c && !o.c.readOnly && !!root.querySelector('#pmChatInput'),
          run: () => {
            const ta = root.querySelector('#pmChatInput');
            if (!ta) return;
            const quote = (m.w === DB.me ? '' : '@' + pmWho(m.w) + ' ') + '「' + pmCut(m.text || '附件', 60) + '」 ';
            ta.value = quote + ta.value;
            ta.dispatchEvent(new (doc.defaultView.Event)('input', { bubbles: true }));
            ta.focus();
            try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch {}
          }
        },
        { id: 'promote', label: '轉任務', icon: 'check', key: 'T', g: 2, can: () => !meta.taskId && pmCanLinkTo(o.p), run: () => pmChatPromote(m.id) },
        { id: 'thread', label: '開議題', icon: 'flag', key: 'I', g: 2, can: () => pmCanLinkTo(o.p), run: () => pmtMsgThread(o.p, m.id) },
        { id: 'note', label: '加備註', icon: 'stickyNote', key: 'N', g: 2, can: () => pmIsMember(o.p), run: () => pmtMsgNote(o.p, m.id) },
        { id: 'task', label: '開已轉的任務', icon: 'goto', g: 3, can: () => !!meta.taskId, run: () => openDrawer('issue', meta.taskId) },
        {
          id: 'copytext',
          label: '複製文字',
          icon: 'copy',
          g: 3,
          can: () => !!String(m.text || '').trim(),
          run: () => {
            if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(String(m.text || '')).then(() => toast('已複製'), () => toast('複製失敗'));
          }
        },
        { id: 'delete', label: '刪除', icon: 'trash', g: 4, danger: true, can: () => m.w === DB.me, run: () => pmChatDrop(m.id) }
      ];
    }
  });
}
