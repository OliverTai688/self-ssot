/* ui-v4 共用引擎。只暴露一個全域 window.UI。API 文件見 ENGINE.md。
   資料一律來自 window.SHOWCASE，只改記憶體（原型不存檔）。 */
(function () {
  'use strict';

  var S = window.SHOWCASE || { people: {}, today: '2026-01-01', changelog: [], objectComments: [] };
  S.changelog = S.changelog || [];
  S.objectComments = S.objectComments || [];

  var CORE = ['journal', 'operating', 'project', 'money', 'signal', 'ai'];
  var CORE_META = {
    journal: { title: '日誌', icon: 'notebook-pen' },
    operating: { title: '營運', icon: 'calendar-range' },
    project: { title: '專案', icon: 'folder-kanban' },
    money: { title: '金流', icon: 'wallet' },
    signal: { title: '訊號', icon: 'radio' },
    ai: { title: 'AI', icon: 'sparkles' }
  };

  var mods = {};          // id -> spec
  var failed = {};        // id -> message
  var absent = {};        // id -> true（檔案不存在）
  var records = {};       // ty -> {label, find, open, icon}
  var cur = null;         // 目前模組 id
  var memo = {};          // moduleId -> {node, view, param, state}
  var booted = false;
  var els = {};
  var rightState = { tab: 'context', target: null, inspector: null };
  var zoomStack = [];
  var listeners = { change: [] };
  var space = 'team';

  /* ---------------- 基本工具 ---------------- */
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem('v4:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('v4:' + k, JSON.stringify(v)); } catch (e) { /* sandbox 可能禁用 */ } }
  };

  function append(el, kid) {
    if (kid == null || kid === false || kid === true) return;
    if (Array.isArray(kid)) { kid.forEach(function (k) { append(el, k); }); return; }
    el.appendChild(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }

  /** h('div.a.b#id', {onClick, style, dataset, ...attrs}, ...kids) */
  function h(sel, attrs) {
    var m = String(sel).match(/^([a-z0-9-]*)((?:[.#][^.#]+)*)$/i);
    var el = document.createElement((m && m[1]) || 'div');
    if (m && m[2]) m[2].match(/[.#][^.#]+/g).forEach(function (p) { if (p[0] === '.') el.classList.add(p.slice(1)); else el.id = p.slice(1); });
    var start = 2;
    if (attrs != null && (typeof attrs !== 'object' || attrs.nodeType || Array.isArray(attrs))) { start = 1; attrs = null; }
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k.slice(0, 2) === 'on' && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), guard(v));
      else if (k === 'style' && typeof v === 'object') Object.keys(v).forEach(function (p) { if (p.slice(0, 2) === '--') el.style.setProperty(p, v[p]); else el.style[p] = v[p]; });
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'class') String(v).split(/\s+/).filter(Boolean).forEach(function (c) { el.classList.add(c); });
      else if (k === 'text') el.textContent = v;
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = !!v;
      else el.setAttribute(k, v === true ? '' : v);
    });
    for (var i = start; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }

  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

  function report(where, err) {
    console.error('[ui-v4] ' + where, err);
    try { toast('「' + where + '」發生錯誤：' + (err && err.message || err)); } catch (e) { /* ignore */ }
  }
  /** 包住事件處理器：模組的錯誤不往外炸。 */
  function guard(fn) {
    return function () {
      try { return fn.apply(this, arguments); } catch (e) { report(cur || 'shell', e); }
    };
  }
  function safe(where, fn, fallback) {
    try { return fn(); } catch (e) { report(where, e); return fallback; }
  }

  function icon(name, size) {
    var lib = window.lucide;
    var pascal = String(name || 'circle').replace(/(^|-)([a-z0-9])/g, function (_, a, b) { return b.toUpperCase(); });
    var node = lib && lib.icons && (lib.icons[pascal] || lib.icons.Circle);
    var svg;
    if (node && lib.createElement) svg = lib.createElement(node);
    else svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', size || 18);
    svg.setAttribute('height', size || 18);
    svg.setAttribute('stroke-width', '1.75');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('ic');
    return svg;
  }

  var uidN = 0;
  function uid(prefix) { uidN += 1; return (prefix || 'N') + '-' + Date.now().toString(36).slice(-5).toUpperCase() + uidN; }

  /* ---------------- 日期與格式 ---------------- */
  var DAY = 864e5;
  var date = {
    today: S.today,
    parse: function (iso) { var p = String(iso).slice(0, 10).split('-'); return new Date(Date.UTC(+p[0], (+p[1] || 1) - 1, +p[2] || 1)); },
    iso: function (d) { return d.toISOString().slice(0, 10); },
    add: function (iso, n) { return date.iso(new Date(date.parse(iso).getTime() + n * DAY)); },
    diff: function (a, b) { return Math.round((date.parse(a) - date.parse(b)) / DAY); },
    weekday: function (iso) { return '日一二三四五六'[date.parse(iso).getUTCDay()]; },
    md: function (iso) { if (!iso || iso === '—') return ''; var d = date.parse(iso); return isNaN(d) ? String(iso) : (d.getUTCMonth() + 1) + '/' + d.getUTCDate(); },
    rel: function (iso) {
      if (!iso) return '';
      var n = date.diff(iso, S.today);
      return n === 0 ? '今天' : n === 1 ? '明天' : n === -1 ? '昨天' : n > 0 ? n + ' 天後' : -n + ' 天前';
    }
  };
  var fmt = {
    num: function (n) { return n == null || n === '' || isNaN(n) ? '' : Number(n).toLocaleString('en-US'); },
    money: function (n, o) {
      if (n == null || n === '' || isNaN(n)) return '';
      var v = Number(n), s = Math.abs(v).toLocaleString('en-US');
      return (v < 0 ? '−' : (o && o.sign && v > 0 ? '+' : '')) + '$' + s;
    },
    date: date.md,
    bytes: function (n) { return n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB'; }
  };

  function person(id) { return (S.people && S.people[id]) || { n: id || '未指派', s: (id || '?').slice(0, 1).toUpperCase() }; }
  function avatar(id, withName) {
    if (!id) return h('span.muted', '—');
    var p = person(id);
    var a = h('span.avatar', { dataset: { who: id }, title: p.n }, p.s);
    return withName ? h('span.person', a, h('span', p.n)) : a;
  }
  function chip(text, tone, o) {
    o = o || {};
    var el = h(o.onClick ? 'button.chip' : 'span.chip', { dataset: { tone: tone || 'neutral' }, type: o.onClick ? 'button' : null, onClick: o.onClick }, o.icon ? icon(o.icon, 13) : null, text);
    return el;
  }
  function btn(label, o) {
    o = o || {};
    return h('button.btn', {
      type: o.type || 'button', class: [o.primary ? 'primary' : '', o.tonal ? 'tonal' : '', o.danger ? 'danger' : '', !label ? 'icon-only' : '', o.class || ''].join(' '),
      title: o.title || (!label ? o.label : null), 'aria-label': !label ? (o.label || o.title) : null,
      onClick: o.onClick, disabled: o.disabled
    }, o.icon ? icon(o.icon, o.size || 18) : null, label || null);
  }
  function empty(text, action) {
    return h('div.empty', h('p', text), action ? btn(action.label, { tonal: true, icon: action.icon, onClick: action.run }) : null);
  }
  function section(title) {
    var el = h('section.sec', title ? h('h3.sec-t', title) : null);
    for (var i = 1; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function stats(items) {
    return h('div.stats', items.map(function (s) {
      return h(s.onClick ? 'button.stat' : 'div.stat', { type: s.onClick ? 'button' : null, onClick: s.onClick, dataset: { tone: s.tone || '' } },
        h('span.stat-l', s.label), h('strong.stat-v', s.value), s.sub ? h('span.stat-s', s.sub) : null);
    }));
  }
  function progress(pct, tone) {
    var v = Math.max(0, Math.min(100, Number(pct) || 0));
    return h('span.progress', { dataset: { tone: tone || '' }, role: 'img', 'aria-label': v + '%' }, h('span.progress-track', h('span.progress-fill', { style: { transform: 'scaleX(' + v / 100 + ')' } })), h('span.progress-n', v + '%'));
  }
  function seg(options, value, onChange, label) {
    var wrap = h('div.seg', { role: 'radiogroup', 'aria-label': label || '切換' });
    options.forEach(function (o) {
      var on = o.id === value;
      wrap.appendChild(h('button', { type: 'button', role: 'radio', 'aria-checked': String(on), tabindex: on ? '0' : '-1', dataset: { focusKey: 'seg:' + (label || '') + ':' + o.id }, onClick: function () { onChange(o.id); } }, o.icon ? icon(o.icon, 15) : null, o.label));
    });
    roving(wrap, 'button', { activate: true });
    return wrap;
  }

  /* ---------------- 方向鍵焦點（Modern Web Guidance: spatial-navigation） ---------------- */
  function spatial(from, candidates, dir) {
    var a = from.getBoundingClientRect(), tol = 2, best = null, bestScore = Infinity, bestAligned = false;
    candidates.forEach(function (c) {
      if (c === from || (c.checkVisibility && !c.checkVisibility())) return;
      var b = c.getBoundingClientRect(), gap, off, aligned;
      if (dir === 'right') { if (b.left < a.right - tol) return; gap = b.left - a.right; }
      if (dir === 'left') { if (b.right > a.left + tol) return; gap = a.left - b.right; }
      if (dir === 'down') { if (b.top < a.bottom - tol) return; gap = b.top - a.bottom; }
      if (dir === 'up') { if (b.bottom > a.top + tol) return; gap = a.top - b.bottom; }
      if (dir === 'left' || dir === 'right') { aligned = b.top < a.bottom && b.bottom > a.top; off = Math.abs((a.top + a.bottom) - (b.top + b.bottom)) / 2; }
      else { aligned = b.left < a.right && b.right > a.left; off = Math.abs((a.left + a.right) - (b.left + b.right)) / 2; }
      var score = aligned ? gap + off / 1000 : gap + 2 * off;
      if ((aligned && !bestAligned) || (aligned === bestAligned && score < bestScore)) { best = c; bestScore = score; bestAligned = aligned; }
    });
    return best;
  }
  var ARROWS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
  /** 單一 Tab 停駐＋方向鍵移動。o.activate：移到就點。 */
  function roving(container, selector, o) {
    o = o || {};
    function items() { return Array.prototype.slice.call(container.querySelectorAll(selector)); }
    function setStop(el) { items().forEach(function (i) { i.tabIndex = i === el ? 0 : -1; }); }
    container.addEventListener('focusin', function (e) { if (e.target.matches(selector)) setStop(e.target); });
    container.addEventListener('keydown', function (e) {
      var dir = ARROWS[e.key];
      if (!dir || e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
      if (!e.target.matches(selector)) return;
      var next = spatial(e.target, items(), dir);
      if (!next) return; // 沒有候選就讓瀏覽器原生捲動
      e.preventDefault();
      setStop(next); next.focus(); next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      if (o.activate) next.click();
    });
    queueMicrotask(function () {
      var list = items();
      if (!list.length) return;
      var on = list.filter(function (i) { return i.tabIndex === 0 && i.hasAttribute('tabindex'); })[0] || list[0];
      setStop(on);
    });
  }

  /* ---------------- 動態（GSAP Flip，只動 transform／opacity） ---------------- */
  var reduceMq = window.matchMedia('(prefers-reduced-motion: reduce)');
  function canMove() { return !!window.gsap && !reduceMq.matches && !document.hidden; }
  function enter(el, o) {
    if (!el || !canMove()) return;
    o = o || {};
    window.gsap.fromTo(el, { opacity: 0, x: o.x || 0, y: o.y == null ? 8 : o.y, scale: o.scale || 1 },
      { opacity: 1, x: 0, y: 0, scale: 1, duration: o.duration || 0.32, ease: 'power3.out', delay: o.delay || 0, clearProps: 'transform,opacity' });
  }
  function flipState(root) {
    if (!canMove() || !window.Flip) return null;
    var t = root.querySelectorAll('[data-flip-id]');
    if (!t.length || t.length > 120) return null;
    return window.Flip.getState(t);
  }
  function flipPlay(state, root) {
    if (!state) return false;
    var t = root.querySelectorAll('[data-flip-id]');
    if (!t.length) return false;
    var matched = false, ids = {};
    state.elementStates.forEach(function (s) { ids[s.element.getAttribute('data-flip-id')] = 1; });
    Array.prototype.forEach.call(t, function (n) { if (ids[n.getAttribute('data-flip-id')]) matched = true; });
    if (!matched) return false;
    window.Flip.from(state, {
      targets: t, duration: 0.42, ease: 'power3.inOut', scale: true, simple: true,
      onEnter: function (n) { return window.gsap.fromTo(n, { opacity: 0 }, { opacity: 1, duration: 0.3, clearProps: 'opacity' }); },
      onComplete: function () { window.gsap.set(t, { clearProps: 'transform' }); }
    });
    return true;
  }
  /** 在 root 內做 DOM 變更，同 data-flip-id 的元素會平順移位。 */
  function flip(root, mutate) {
    var st = flipState(root);
    var held = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.focusKey : null;
    mutate();
    flipPlay(st, root);
    if (held) restoreFocus(held);
  }
  function restoreFocus(key) {
    if (!key) return;
    var el = document.querySelector('[data-focus-key="' + String(key).replace(/["\\]/g, '\\$&') + '"]');
    if (el) el.focus({ preventScroll: true });
  }
  /** 從 from 的位置長到自己的位置 */
  function growFrom(el, from) {
    if (!canMove()) return;
    if (from && from.getBoundingClientRect) from = from.getBoundingClientRect();
    if (!from || !from.width) { enter(el, { y: 12, scale: 0.97 }); return; }
    var to = el.getBoundingClientRect();
    if (!to.width) return;
    window.gsap.fromTo(el,
      { x: from.left - to.left, y: from.top - to.top, scaleX: from.width / to.width, scaleY: Math.max(from.height / to.height, 0.04), transformOrigin: '0 0', opacity: 0.2 },
      { x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 1, duration: 0.42, ease: 'power3.out', clearProps: 'transform,opacity' });
  }

  /* ---------------- 寫入：改記憶體＋記一筆 ---------------- */
  function nowts() { var d = new Date(); return [d.getHours(), d.getMinutes(), d.getSeconds()].map(function (n) { return String(n).padStart(2, '0'); }).join(':'); }
  function log(e) {
    var entry = { ts: nowts(), at: Date.now(), w: S.me, op: e.op || '更新', ent: e.ent || '紀錄', label: e.label || '', id: e.id || '' };
    S.changelog.unshift(entry);
    listeners.change.forEach(function (f) { safe('change', function () { f(entry); }); });
    return entry;
  }
  /** 所有寫入走這裡。{ent,id,op,label,apply,undo,silent,refresh} */
  function mutate(o) {
    o.apply();
    var entry = log(o);
    if (o.refresh !== false) refresh();
    else renderRight(false, true);
    if (!o.silent) toast((o.op || '已更新') + (o.label ? '：' + o.label : ''), o.undo ? {
      undo: function () {
        o.undo();
        var i = S.changelog.indexOf(entry); if (i >= 0) S.changelog.splice(i, 1);
        if (o.onUndo) o.onUndo();
        refresh();
      }
    } : null);
    return entry;
  }
  function comment(parent, x) {
    S.objectComments.push({ parent: parent, w: S.me, x: x, ts: nowts() });
    listeners.change.forEach(function (f) { safe('change', function () { f({ id: parent }); }); });
  }

  /* ---------------- 欄位型別與就地編輯 ---------------- */
  var TYPE_ICON = { text: 'type', multiline: 'text', number: 'hash', money: 'circle-dollar-sign', date: 'calendar', select: 'circle-chevron-down', person: 'user', check: 'square-check', tags: 'tags', rel: 'link-2', progress: 'gauge', file: 'paperclip' };

  function optList(col, row) {
    var o = typeof col.options === 'function' ? col.options(row) : col.options;
    if (!o && col.type === 'person') o = Object.keys(S.people).map(function (k) { return { value: k, label: S.people[k].n }; });
    return (o || []).map(function (x) { return typeof x === 'object' ? x : { value: x, label: String(x) }; });
  }
  function valueOf(col, row) { return col.get ? col.get(row) : row[col.key]; }
  function isEditable(col, row) {
    if (col.type === 'rel' || col.type === 'progress') return false;
    return typeof col.editable === 'function' ? !!col.editable(row) : !!col.editable;
  }
  function display(col, row) {
    var v = valueOf(col, row);
    if (col.render) return col.render(row, v);
    var t = col.type || 'text';
    if (t === 'money') return h('span.num', { dataset: { tone: v < 0 ? 'neg' : '' } }, fmt.money(v));
    if (t === 'number') return h('span.num', fmt.num(v));
    if (t === 'date') return h('span', col.format ? col.format(v, row) : date.md(v));
    if (t === 'person') return avatar(v, true);
    if (t === 'check') return h('span.check', { dataset: { on: v ? '1' : '' } }, icon(v ? 'square-check-big' : 'square', 17));
    if (t === 'progress') return progress(v);
    if (t === 'tags') return h('span.tags', (v || []).map(function (x) { return chip(x); }));
    if (t === 'rel') return h('span.tags', [].concat(v || []).filter(Boolean).map(function (r) { return typeof r === 'object' ? ref(r.ty, r.id || r.rid, r.t) : chip(r); }));
    if (t === 'select') {
      var o = optList(col, row).filter(function (x) { return x.value === v; })[0];
      return v == null || v === '' ? h('span.muted', '—') : chip(o ? o.label : v, o && o.tone || (col.tone && col.tone(v, row)));
    }
    return h('span', col.format ? col.format(v, row) : (v == null ? '' : String(v)));
  }
  function parseValue(col, raw, row) {
    var t = col.type || 'text', s = String(raw == null ? '' : raw).trim();
    if (t === 'number' || t === 'money') {
      if (s === '') return null;
      var neg = /^\(.*\)$/.test(s);
      var n = Number(s.replace(/NT|[$,\s()]/g, '').replace('−', '-'));
      return isNaN(n) ? undefined : (neg ? -n : n);
    }
    if (t === 'date') {
      if (!s) return '';
      var m = s.match(/^(?:(\d{4})[-\/.])?(\d{1,2})[-\/.](\d{1,2})$/);
      if (!m || +m[2] > 12 || +m[3] > 31) return undefined;
      return (m[1] || S.today.slice(0, 4)) + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
    }
    if (t === 'check') return /^(1|true|是|v|✓|y|yes)$/i.test(s);
    if (t === 'select' || t === 'person') {
      if (!s) return '';
      var hit = optList(col, row).filter(function (o) { return String(o.value).toLowerCase() === s.toLowerCase() || String(o.label).toLowerCase() === s.toLowerCase(); })[0];
      return hit ? hit.value : undefined;
    }
    if (t === 'tags') return s ? s.split(/[,、;]/).map(function (x) { return x.trim(); }).filter(Boolean) : [];
    return s;
  }
  /** 回傳 input 元素；commit(value, key) 與 cancel() 只會呼叫其中一個一次。 */
  function editor(col, value, o) {
    var t = col.type || 'text', el, done = false;
    if (t === 'select' || t === 'person') {
      el = h('select.editor', h('option', { value: '' }, '—'), optList(col, o.row).map(function (x) { return h('option', { value: x.value }, x.label); }));
      el.value = value == null ? '' : value;
    } else if (t === 'multiline') {
      el = h('textarea.editor', { rows: 3 }); el.value = value == null ? '' : value;
    } else {
      el = h('input.editor', { type: t === 'date' ? 'date' : 'text', inputmode: (t === 'number' || t === 'money') ? 'decimal' : null });
      el.value = value == null ? '' : (t === 'tags' ? [].concat(value).join('、') : value);
    }
    el.setAttribute('aria-label', col.label || col.key);
    function finish(save, key) {
      if (done) return;
      if (save) {
        var v = (t === 'date') ? el.value : parseValue(col, el.value, o.row);
        if (v === undefined) { toast('看不懂這個' + (col.label || '值') + '：' + el.value); done = true; o.cancel(key); return; }
        done = true; o.commit(v, key);
      } else { done = true; o.cancel(key); }
    }
    el.addEventListener('keydown', guard(function (e) {
      if (e.isComposing || e.keyCode === 229) return; // 注音／拼音組字中
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false, 'esc'); }
      else if (e.key === 'Enter' && !(t === 'multiline' && !e.metaKey)) { e.preventDefault(); e.stopPropagation(); finish(true, e.shiftKey ? 'up' : 'down'); }
      else if (e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); finish(true, e.shiftKey ? 'left' : 'right'); }
      else e.stopPropagation();
    }));
    el.addEventListener('blur', guard(function () { finish(true, 'blur'); }));
    if (t === 'select' || t === 'person') el.addEventListener('change', guard(function () { finish(true, 'change'); }));
    return el;
  }
  function parseTSV(text) {
    return String(text).replace(/\r/g, '').replace(/\n$/, '').split('\n').map(function (l) { return l.split('\t'); });
  }

  /* ---------------- 表格 ---------------- */
  var tableMemo = {};
  function table(opts) {
    var id = opts.id || 'tbl';
    var mem = tableMemo[id] = tableMemo[id] || { sort: null, closed: {}, active: null };
    var cols = opts.columns;
    var rows = opts.rows;
    var keyOf = opts.rowKey || function (r) { return r.id; };
    var flat = [];
    var wrap = h('div.tbl-wrap', { role: 'region', tabindex: '-1', 'aria-label': opts.caption || '資料表' });
    var tbl = h('table.tbl', { role: 'grid' });
    wrap.appendChild(tbl);

    function setValue(row, col, v) { if (col.set) col.set(row, v); else row[col.key] = v; }
    function write(changes, label) {
      if (!changes.length) return;
      var olds = changes.map(function (c) { return valueOf(c.col, c.row); });
      var one = changes.length === 1;
      mutate({
        ent: opts.ent || '紀錄', id: keyOf(changes[0].row), refresh: false,
        label: label || (changes[0].col.label || changes[0].col.key) + ' · ' + keyOf(changes[0].row),
        silent: one && !opts.toastEdits,
        apply: function () { changes.forEach(function (c) { setValue(c.row, c.col, c.v); }); },
        undo: function () { changes.forEach(function (c, i) { setValue(c.row, c.col, olds[i]); }); },
        onUndo: function () { draw(); }
      });
      if (opts.onChange) changes.forEach(function (c, i) { opts.onChange(c.row, c.col.key, c.v, olds[i]); });
    }

    function cellEl(r, c) { return tbl.querySelector('[data-r="' + r + '"][data-c="' + c + '"]'); }
    function focusCell(r, c) {
      var el = cellEl(r, c);
      if (!el) return false;
      tbl.querySelectorAll('[tabindex="0"]').forEach(function (x) { x.tabIndex = -1; });
      el.tabIndex = 0; el.focus(); el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      return true;
    }
    function fill(td, row, col) {
      clear(td);
      var ci = cols.indexOf(col);
      var body = h('span.cell', safe('table:' + id, function () { return display(col, row); }, '!'));
      td.appendChild(body);
      if (ci === 0 && opts.onOpen) td.appendChild(h('button.row-open', { type: 'button', tabindex: '-1', 'aria-label': '打開這一列', onClick: function (e) { e.stopPropagation(); opts.onOpen(row, td.parentNode); } }, icon('panel-right-open', 15)));
    }
    function startEdit(td, seed) {
      var row = flat[+td.dataset.r], col = cols[+td.dataset.c];
      if (!row || !isEditable(col, row) || td.querySelector('.editor')) return false;
      if (col.type === 'check') { write([{ row: row, col: col, v: !valueOf(col, row) }]); fill(td, row, col); td.focus(); return true; }
      var r = +td.dataset.r, c = +td.dataset.c;
      var ed = editor(col, seed != null ? seed : valueOf(col, row), {
        row: row,
        commit: function (v, key) {
          var old = valueOf(col, row);
          if (v !== old && !(v === '' && old == null) && !(v === null && old == null)) write([{ row: row, col: col, v: v }]);
          fill(td, row, col);
          if (key === 'blur') return;
          var nr = r + (key === 'down' ? 1 : key === 'up' ? -1 : 0), nc = c + (key === 'right' ? 1 : key === 'left' ? -1 : 0);
          if (!focusCell(nr, nc)) focusCell(r, c);
        },
        cancel: function (key) { fill(td, row, col); if (key !== 'blur') td.focus(); }
      });
      ed.addEventListener('paste', guard(function (e) {
        var text = e.clipboardData.getData('text/plain');
        if (!/[\t\n]/.test(text.replace(/\n$/, ''))) return;
        e.preventDefault(); ed.value = valueOf(col, row) == null ? '' : valueOf(col, row); fill(td, row, col); td.focus();
        paste(parseTSV(text), r, c);
      }));
      clear(td); td.appendChild(ed); ed.focus(); if (ed.select && seed == null) ed.select();
      return true;
    }
    function paste(matrix, r0, c0) {
      if (opts.onPaste) { opts.onPaste(matrix, { row: flat[r0], rowIndex: r0, colIndex: c0, rows: flat, columns: cols, refresh: draw }); return; }
      var changes = [], created = 0, skipped = 0;
      matrix.forEach(function (line, i) {
        var row = flat[r0 + i];
        if (!row) {
          if (!opts.create) { skipped += line.length; return; }
          var values = {};
          line.forEach(function (raw, j) { var col = cols[c0 + j]; if (col) { var v = parseValue(col, raw, {}); if (v !== undefined) values[col.key] = v; } });
          opts.create(values); created++; return;
        }
        line.forEach(function (raw, j) {
          var col = cols[c0 + j];
          if (!col || !isEditable(col, row)) { skipped++; return; }
          var v = parseValue(col, raw, row);
          if (v === undefined) { skipped++; return; }
          changes.push({ row: row, col: col, v: v });
        });
      });
      write(changes, '貼上 ' + changes.length + ' 格');
      if (created) log({ op: '新增', ent: opts.ent, label: '貼上新增 ' + created + ' 列' });
      if (created || skipped) toast('貼上：改 ' + changes.length + ' 格、新增 ' + created + ' 列、略過 ' + skipped + ' 格');
      draw();
      queueMicrotask(function () { focusCell(r0, c0); });
    }

    function sorted(list) {
      if (!mem.sort) return list;
      var col = cols.filter(function (c) { return c.key === mem.sort.key; })[0];
      if (!col) return list;
      return list.slice().sort(function (a, b) {
        var x = valueOf(col, a), y = valueOf(col, b);
        if (x == null || x === '') return 1;
        if (y == null || y === '') return -1;
        return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y), 'zh-Hant')) * mem.sort.dir;
      });
    }

    function draw() {
      var list = typeof opts.rows === 'function' ? opts.rows() : rows;
      var held = tbl.contains(document.activeElement) ? document.activeElement.dataset.focusKey : null;
      clear(tbl); flat = [];
      tbl.appendChild(h('caption.sr', opts.caption || '資料表'));
      tbl.appendChild(h('thead', h('tr', cols.map(function (col) {
        var s = mem.sort && mem.sort.key === col.key ? mem.sort.dir : 0;
        return h('th', { scope: 'col', style: col.width ? { width: col.width + 'px', minWidth: col.width + 'px' } : null, 'aria-sort': s ? (s > 0 ? 'ascending' : 'descending') : null, dataset: { type: col.type || 'text' } },
          h('button.th', { type: 'button', onClick: function () {
            mem.sort = !s ? { key: col.key, dir: 1 } : s > 0 ? { key: col.key, dir: -1 } : null; draw();
          } }, icon(TYPE_ICON[col.type || 'text'], 13), h('span', col.label), s ? icon(s > 0 ? 'arrow-up' : 'arrow-down', 13) : null));
      }))));
      var groups = [{ key: null, rows: list }];
      if (opts.groupBy) {
        var map = {}; groups = [];
        list.forEach(function (r) {
          var k = opts.groupBy(r);
          if (!map[k]) { map[k] = { key: k, rows: [] }; groups.push(map[k]); }
          map[k].rows.push(r);
        });
      }
      var tb = h('tbody'); tbl.appendChild(tb);
      groups.forEach(function (g) {
        if (g.key !== null) {
          var closed = !!mem.closed[g.key];
          tb.appendChild(h('tr.grp', h('th', { colspan: cols.length, scope: 'colgroup' }, h('button.th', { type: 'button', 'aria-expanded': String(!closed), onClick: function () { mem.closed[g.key] = !closed; draw(); } },
            icon(closed ? 'chevron-right' : 'chevron-down', 14), h('span', opts.groupLabel ? opts.groupLabel(g.key, g.rows) : String(g.key)), h('span.count', g.rows.length)))));
          if (closed) return;
        }
        sorted(g.rows).forEach(function (row) {
          var r = flat.push(row) - 1;
          var k = keyOf(row);
          var tr = h('tr', { dataset: { key: k, flipId: (opts.flipPrefix || 'rec') + '-' + k, flip: '' } });
          tr.setAttribute('data-flip-id', (opts.flipPrefix || 'rec') + '-' + k);
          cols.forEach(function (col, c) {
            var td = h(c === 0 ? 'th' : 'td', {
              tabindex: r === 0 && c === 0 ? '0' : '-1', role: c === 0 ? 'rowheader' : 'gridcell', scope: c === 0 ? 'row' : null,
              'data-label': col.label, 'data-r': r, 'data-c': c, 'data-focus-key': id + ':' + k + ':' + col.key,
              class: (isEditable(col, row) ? 'editable ' : '') + ((col.type === 'money' || col.type === 'number') ? 'ta-r' : '')
            });
            fill(td, row, col);
            tr.appendChild(td);
          });
          tb.appendChild(tr);
        });
      });
      if (!flat.length && !opts.create) tb.appendChild(h('tr', h('td.muted', { colspan: cols.length }, opts.empty || '沒有資料')));
      if (opts.create) {
        tb.appendChild(h('tr.add', h('td', { colspan: cols.length }, h('button.th', { type: 'button', onClick: function () {
          var made = opts.create({});
          log({ op: '新增', ent: opts.ent, label: '新增一列', id: made && keyOf(made) });
          draw();
          queueMicrotask(function () {
            var i = made ? flat.indexOf(made) : flat.length - 1;
            var first = cols.findIndex(function (c) { return isEditable(c, flat[i] || {}); });
            if (i >= 0 && first >= 0 && focusCell(i, first)) startEdit(cellEl(i, first));
          });
        } }, icon('plus', 15), h('span', opts.addLabel || '新增一列')))));
      }
      if (cols.some(function (c) { return c.sum; })) {
        tbl.appendChild(h('tfoot', h('tr', cols.map(function (col, c) {
          if (!col.sum) return h('td', c === 0 ? '合計 ' + flat.length + ' 列' : '');
          var total = flat.reduce(function (a, r) { return a + (Number(valueOf(col, r)) || 0); }, 0);
          return h('td.ta-r', { 'data-label': col.label + '合計' }, col.type === 'money' ? fmt.money(total) : fmt.num(total));
        }))));
      }
      if (held) { var el = tbl.querySelector('[data-focus-key="' + held.replace(/["\\]/g, '\\$&') + '"]'); if (el) { el.tabIndex = 0; el.focus({ preventScroll: true }); } }
    }

    tbl.addEventListener('click', guard(function (e) {
      var td = e.target.closest('[data-r]');
      if (!td || e.target.closest('button, a, .editor')) return;
      var row = flat[+td.dataset.r], col = cols[+td.dataset.c];
      focusCell(+td.dataset.r, +td.dataset.c);
      if (isEditable(col, row)) startEdit(td);
      else if (opts.onOpen) opts.onOpen(row, td.parentNode);
    }));
    tbl.addEventListener('keydown', guard(function (e) {
      var td = e.target;
      if (!td.dataset || td.dataset.r == null || e.defaultPrevented || e.isComposing) return;
      var r = +td.dataset.r, c = +td.dataset.c, row = flat[r], col = cols[c];
      var mod = e.metaKey || e.ctrlKey;
      var move = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
      if (move && !mod && !e.altKey) { if (cellEl(r + move[0], c + move[1])) { e.preventDefault(); focusCell(r + move[0], c + move[1]); } return; }
      if (e.key === 'Home') { e.preventDefault(); focusCell(r, 0); return; }
      if (e.key === 'End') { e.preventDefault(); focusCell(r, cols.length - 1); return; }
      if (e.key === 'Enter' && mod) { if (opts.onOpen) { e.preventDefault(); opts.onOpen(row, td.parentNode); } return; }
      if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); if (!startEdit(td) && opts.onOpen) opts.onOpen(row, td.parentNode); return; }
      if (e.key === ' ' && !mod) {
        e.preventDefault();
        if (col.type === 'check' && isEditable(col, row)) { startEdit(td); return; }
        var look = function (i) {
          var rw = flat[i];
          var spec = opts.quickLook ? opts.quickLook(rw) : { title: String(valueOf(cols[0], rw)), render: function (box) { box.appendChild(detail({ fields: cols.map(function (cc) { return Object.assign({}, cc, { editable: false }); }), record: rw })); } };
          spec.onNav = function (d) { var n = i + d; if (flat[n]) { focusCell(n, c); look(n); } };
          quickLook(spec);
        };
        look(r); return;
      }
      if (mod && (e.key === 'c' || e.key === 'C')) return;
      if ((e.key === 'Backspace' || e.key === 'Delete') && isEditable(col, row) && col.type !== 'check') { e.preventDefault(); write([{ row: row, col: col, v: (col.type === 'number' || col.type === 'money') ? null : '' }]); fill(td, row, col); return; }
      if (!mod && !e.altKey && e.key.length === 1 && isEditable(col, row) && /^(text|number|money|undefined)$/.test(String(col.type))) { e.preventDefault(); startEdit(td, e.key); }
    }));
    tbl.addEventListener('copy', guard(function (e) {
      var td = document.activeElement;
      if (!td || td.dataset.r == null) return;
      var v = valueOf(cols[+td.dataset.c], flat[+td.dataset.r]);
      e.clipboardData.setData('text/plain', v == null ? '' : String(v)); e.preventDefault();
    }));
    tbl.addEventListener('paste', guard(function (e) {
      var td = document.activeElement;
      if (!td || td.dataset.r == null) return;
      e.preventDefault();
      paste(parseTSV(e.clipboardData.getData('text/plain')), +td.dataset.r, +td.dataset.c);
    }));

    draw();
    wrap.update = function (next) { if (next) { rows = next; opts.rows = next; } draw(); };
    wrap.paste = function (text, r, c) { paste(parseTSV(text), r || 0, c || 0); };
    return wrap;
  }

  /* ---------------- 清單 ---------------- */
  function list(opts) {
    var keyOf = opts.getKey || function (x) { return x.id; };
    var id = opts.id || 'list';
    var wrap = h('div.list', { role: 'list', 'aria-label': opts.label || '清單' });
    var items = opts.items || [];
    if (!items.length) { wrap.appendChild(empty(opts.empty || '這裡是空的', opts.emptyAction)); return wrap; }
    var order = [];
    var groups = [{ k: null, items: items }];
    if (opts.groupBy) {
      var map = {}; groups = [];
      items.forEach(function (it) { var k = opts.groupBy(it); if (!map[k]) { map[k] = { k: k, items: [] }; groups.push(map[k]); } map[k].items.push(it); });
    }
    function look(i) {
      var it = order[i]; if (!it) return;
      var spec = opts.quickLook ? opts.quickLook(it.item) : { title: opts.row(it.item).title, render: function (b) { var r = opts.row(it.item); append(b, h('p', r.sub || '')); } };
      spec.onNav = function (d) { if (order[i + d]) { order[i + d].el.focus(); look(i + d); } };
      quickLook(spec);
    }
    groups.forEach(function (g) {
      if (g.k !== null) wrap.appendChild(h('h3.sec-t', opts.groupLabel ? opts.groupLabel(g.k, g.items) : g.k, h('span.count', g.items.length)));
      g.items.forEach(function (item) {
        var r = safe('list:' + id, function () { return opts.row(item); }, { title: '!' });
        var k = keyOf(item);
        var idx = order.length;
        var main = h('button.li-main', {
          type: 'button', 'data-focus-key': id + ':' + k,
          onClick: function () { if (opts.onOpen) opts.onOpen(item, row); },
          onKeydown: function (e) { if (e.key === ' ') { e.preventDefault(); look(idx); } },
          onKeyup: function (e) { if (e.key === ' ') e.preventDefault(); }
        },
          r.leading ? r.leading : r.icon ? h('span.li-ic', { dataset: { tone: r.tone || '' } }, icon(r.icon, 18)) : null,
          h('span.li-body', h('span.li-title', { dataset: { done: r.done ? '1' : '' } }, r.title), r.sub ? h('span.li-sub', r.sub) : null),
          h('span.li-meta', r.chips || null, r.meta ? h('span.muted', r.meta) : null, r.person ? avatar(r.person) : null));
        var row = h('div.li', { role: 'listitem', 'data-flip-id': (opts.flipPrefix || 'rec') + '-' + k, dataset: { selected: r.selected ? '1' : '' } }, main,
          opts.actions ? h('span.li-actions', (opts.actions(item) || []).map(function (a) {
            return btn(a.text || '', { icon: a.icon, label: a.label, title: a.label, tonal: !!a.text, onClick: function (e) { a.run(item, row, e); } });
          })) : null);
        order.push({ item: item, el: main });
        wrap.appendChild(row);
      });
    });
    roving(wrap, '.li-main');
    return wrap;
  }

  /* ---------------- 看板 ---------------- */
  function board(opts) {
    var keyOf = opts.getKey || function (x) { return x.id; };
    var id = opts.id || 'board';
    var wrap = h('div.board', { 'aria-label': opts.label || '看板' });
    function draw() {
      clear(wrap);
      opts.columns.forEach(function (col, ci) {
        var items = opts.items.filter(function (it) { return opts.columnOf(it) === col.id; });
        var body = h('div.col-body', { role: 'list' });
        var colEl = h('section.col', { dataset: { tone: col.tone || 'neutral', col: col.id }, 'aria-label': col.label },
          h('header.col-h', h('span.col-t', col.label), h('span.count', items.length),
            opts.onAdd ? btn('', { icon: 'plus', label: '在「' + col.label + '」新增', onClick: function () { opts.onAdd(col.id); } }) : null),
          body);
        if (opts.onMove) {
          colEl.addEventListener('dragover', function (e) { e.preventDefault(); colEl.dataset.over = '1'; });
          colEl.addEventListener('dragleave', function (e) { if (!colEl.contains(e.relatedTarget)) delete colEl.dataset.over; });
          colEl.addEventListener('drop', guard(function (e) {
            e.preventDefault(); delete colEl.dataset.over;
            var k = e.dataTransfer.getData('text/plain');
            var it = opts.items.filter(function (x) { return String(keyOf(x)) === k; })[0];
            if (it) move(it, col.id);
          }));
        }
        items.forEach(function (it) {
          var c = safe('board:' + id, function () { return opts.card(it); }, { title: '!' });
          var k = keyOf(it);
          var card = h('button.card', {
            type: 'button', role: 'listitem', draggable: opts.onMove ? 'true' : null, 'data-flip-id': (opts.flipPrefix || 'rec') + '-' + k, 'data-focus-key': id + ':' + k,
            'aria-keyshortcuts': opts.onMove ? 'Alt+ArrowLeft Alt+ArrowRight' : null,
            onClick: function () { if (opts.onOpen) opts.onOpen(it, card); },
            onDragstart: function (e) { e.dataTransfer.setData('text/plain', String(k)); e.dataTransfer.effectAllowed = 'move'; },
            onKeydown: function (e) {
              if (opts.onMove && e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
                e.preventDefault();
                var next = opts.columns[ci + (e.key === 'ArrowRight' ? 1 : -1)];
                if (next) move(it, next.id);
              } else if (e.key === ' ' && opts.quickLook) { e.preventDefault(); quickLook(opts.quickLook(it)); }
            },
            onKeyup: function (e) { if (e.key === ' ' && opts.quickLook) e.preventDefault(); }
          }, h('span.card-t', c.title), c.sub ? h('span.card-s', c.sub) : null,
            (c.chips || c.person || c.meta) ? h('span.card-m', c.chips || null, c.meta ? h('span.muted', c.meta) : null, c.person ? avatar(c.person) : null) : null);
          body.appendChild(card);
        });
        wrap.appendChild(colEl);
      });
    }
    function move(item, to) {
      var from = opts.columnOf(item);
      if (from === to) return;
      var k = keyOf(item);
      flip(wrap, function () {
        var ok = opts.onMove(item, to, from);
        if (ok !== false) draw();
      });
      restoreFocus(id + ':' + k);
    }
    draw();
    roving(wrap, '.card');
    wrap.update = function (items) { if (items) opts.items = items; flip(wrap, draw); };
    return wrap;
  }

  /* ---------------- 日曆（月） ---------------- */
  var calMemo = {};
  function calendar(opts) {
    var id = opts.id || 'cal';
    var today = opts.today || S.today;
    var month = calMemo[id] || (opts.month || today).slice(0, 7);
    var wrap = h('div.cal');
    function shift(n) {
      var d = date.parse(month + '-01'); d.setUTCMonth(d.getUTCMonth() + n);
      month = date.iso(d).slice(0, 7); calMemo[id] = month; draw(); enter(wrap.querySelector('.cal-grid'), { x: n * 24, y: 0 });
      if (opts.onMonth) opts.onMonth(month);
    }
    function draw() {
      clear(wrap);
      var first = date.parse(month + '-01');
      var start = date.add(month + '-01', -((first.getUTCDay() + 6) % 7));
      wrap.appendChild(h('div.cal-head',
        h('h2.cal-title', { 'aria-live': 'polite' }, first.getUTCFullYear() + ' 年 ' + (first.getUTCMonth() + 1) + ' 月'),
        btn('', { icon: 'chevron-left', label: '上個月', onClick: function () { shift(-1); } }),
        btn('今天', { onClick: function () { month = today.slice(0, 7); calMemo[id] = month; draw(); } }),
        btn('', { icon: 'chevron-right', label: '下個月', onClick: function () { shift(1); } })));
      var grid = h('div.cal-grid', { role: 'group', 'aria-label': month + ' 月曆' });
      '一二三四五六日'.split('').forEach(function (d) { grid.appendChild(h('span.cal-dow', { 'aria-hidden': 'true' }, d)); });
      for (var i = 0; i < 42; i++) {
        var day = date.add(start, i);
        var out = day.slice(0, 7) !== month;
        if (i === 35 && out) break;
        var evs = opts.events.filter(function (e) { return e.date <= day && (e.end || e.date) >= day; });
        (function (day, evs, out) {
          var cell = h('div.cal-day', { dataset: { out: out ? '1' : '', today: day === today ? '1' : '' } });
          cell.appendChild(h('button.cal-num', {
            type: 'button', 'data-focus-key': id + ':' + day, 'aria-label': date.md(day) + ' 週' + date.weekday(day) + '，' + evs.length + ' 件',
            onClick: function () { if (opts.onDay) opts.onDay(day, evs, cell); else if (opts.onCreate) opts.onCreate(day, cell); }
          }, String(+day.slice(8))));
          var max = opts.max || 3;
          evs.slice(0, max).forEach(function (ev) {
            var pill = h('button.cal-ev', {
              type: 'button', dataset: { tone: ev.tone || 'info' }, title: ev.label, 'data-flip-id': 'cal-' + ev.id + '-' + day, draggable: opts.onMove ? 'true' : null,
              onClick: function () { if (opts.onOpen) opts.onOpen(ev, pill); },
              onDragstart: function (e) { e.dataTransfer.setData('text/plain', String(ev.id)); }
            }, ev.time ? h('span.muted', ev.time + ' ') : null, ev.label);
            cell.appendChild(pill);
          });
          if (evs.length > max) cell.appendChild(h('button.cal-more', { type: 'button', onClick: function (e) {
            menu(e.currentTarget, evs.map(function (ev) { return { label: ev.label, run: function () { if (opts.onOpen) opts.onOpen(ev, cell); } }; }));
          } }, '另 ' + (evs.length - max) + ' 件'));
          if (opts.onCreate) cell.appendChild(h('button.cal-add', { type: 'button', tabindex: '-1', 'aria-label': date.md(day) + ' 新增', onClick: function () { opts.onCreate(day, cell); } }, icon('plus', 14)));
          if (opts.onMove) {
            cell.addEventListener('dragover', function (e) { e.preventDefault(); cell.dataset.over = '1'; });
            cell.addEventListener('dragleave', function () { delete cell.dataset.over; });
            cell.addEventListener('drop', guard(function (e) {
              e.preventDefault(); delete cell.dataset.over;
              var k = e.dataTransfer.getData('text/plain');
              var ev = opts.events.filter(function (x) { return String(x.id) === k; })[0];
              if (ev) { flip(wrap, function () { opts.onMove(ev, day); draw(); }); }
            }));
          }
          grid.appendChild(cell);
        })(day, evs, out);
      }
      roving(grid, '.cal-num');
      wrap.appendChild(grid);
    }
    draw();
    wrap.update = function (events) { if (events) opts.events = events; draw(); };
    wrap.go = function (m) { month = m; calMemo[id] = m; draw(); };
    return wrap;
  }

  /* ---------------- 時間軸／甘特 ---------------- */
  function timeline(opts) {
    var rows = opts.rows || [];
    var all = [];
    rows.forEach(function (r) {
      (r.bars || []).forEach(function (b) { all.push(b.start, b.end || b.start); });
      (r.points || []).forEach(function (p) { all.push(p.date); });
    });
    all = all.filter(function (x) { return /^\d{4}-\d\d-\d\d$/.test(x || ''); }).sort();
    var start = opts.start || date.add(all[0] || S.today, -7);
    var end = opts.end || date.add(all[all.length - 1] || S.today, 14);
    var days = Math.max(1, date.diff(end, start) + 1);
    var pxDay = opts.dayWidth || 9;
    var width = days * pxDay;
    function x(d) { return date.diff(d, start) * pxDay; }
    var wrap = h('div.tl', { role: 'region', tabindex: '0', 'aria-label': opts.label || '時間軸' });
    var inner = h('div.tl-inner', { style: { width: 'calc(var(--tl-label) + ' + width + 'px)' } });
    var head = h('div.tl-row.tl-head', h('span.tl-label'), h('span.tl-track', { style: { width: width + 'px' } }));
    var d = date.parse(start.slice(0, 7) + '-01');
    while (date.iso(d) <= end) {
      var iso = date.iso(d);
      head.lastChild.appendChild(h('span.tl-month', { style: { left: Math.max(0, x(iso)) + 'px' } }, (d.getUTCMonth() + 1) + ' 月'));
      d.setUTCMonth(d.getUTCMonth() + 1);
    }
    var tx = x(opts.today || S.today);
    if (tx >= 0 && tx <= width) head.lastChild.appendChild(h('span.tl-todaytag', { style: { left: tx + 'px' } }, '今天'));
    inner.appendChild(head);
    var group;
    rows.forEach(function (r) {
      if (r.group && r.group !== group) { group = r.group; inner.appendChild(h('div.tl-group', r.group)); }
      var track = h('span.tl-track', { style: { width: width + 'px' } });
      if (tx >= 0 && tx <= width) track.appendChild(h('span.tl-today', { style: { left: tx + 'px', width: Math.max(2, pxDay) + 'px' } }));
      (r.bars || []).forEach(function (b) {
        if (!b.start) return;
        var w = Math.max(pxDay, x(b.end || b.start) - x(b.start) + pxDay);
        var el = h('button.tl-bar', { type: 'button', dataset: { tone: b.tone || 'info' }, style: { left: x(b.start) + 'px', width: w + 'px' }, title: (b.label || r.label) + '　' + date.md(b.start) + '–' + date.md(b.end || b.start), 'data-flip-id': 'tl-' + (b.id || r.id), 'data-focus-key': 'tl:' + (b.id || r.id), onClick: function () { if (opts.onOpen) opts.onOpen(b, el, r); } }, b.label || '');
        track.appendChild(el);
      });
      (r.points || []).forEach(function (p) {
        if (!p.date) return;
        var el = h('button.tl-point', { type: 'button', dataset: { tone: p.tone || 'warn' }, style: { left: x(p.date) + 'px' }, title: p.label + '　' + date.md(p.date), 'aria-label': p.label + ' ' + date.md(p.date), onClick: function () { if (opts.onOpen) opts.onOpen(p, el, r); } }, icon('diamond', 14));
        track.appendChild(el);
      });
      inner.appendChild(h('div.tl-row', h('span.tl-label', h('span', r.label), r.sub ? h('span.muted', r.sub) : null), track));
    });
    wrap.appendChild(inner);
    roving(wrap, '.tl-bar, .tl-point');
    queueMicrotask(function () { requestAnimationFrame(function () { wrap.scrollLeft = Math.max(0, tx - 160); }); });
    return wrap;
  }

  /* ---------------- 細節面 ---------------- */
  function detail(o) {
    var rec = o.record || {};
    var wrap = h('article.detail');
    if (o.title != null) {
      var titleEl = h('h2.detail-t', { tabindex: o.onTitle ? '0' : null }, o.title);
      if (o.onTitle) {
        var editTitle = function () {
          var ed = editor({ key: 't', label: '標題' }, titleEl.textContent, {
            commit: function (v) { var old = titleEl.textContent; if (v && v !== old) { mutate({ ent: o.ent, id: o.id, label: '標題', refresh: false, silent: true, apply: function () { o.onTitle(v); }, undo: function () { o.onTitle(old); } }); titleEl.textContent = v; } ed.replaceWith(titleEl); },
            cancel: function () { ed.replaceWith(titleEl); }
          });
          ed.classList.add('title');
          titleEl.replaceWith(ed); ed.focus(); ed.select();
        };
        titleEl.addEventListener('click', editTitle);
        titleEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); editTitle(); } });
      }
      wrap.appendChild(h('header.detail-h', o.eyebrow ? h('span.eyebrow', o.eyebrow) : null, titleEl, o.subtitle ? h('p.muted', o.subtitle) : null));
    }
    if (o.actions && o.actions.length) wrap.appendChild(h('div.actions', o.actions.map(function (a) { return btn(a.label, { icon: a.icon, primary: a.primary, tonal: a.tonal, danger: a.danger, onClick: a.run }); })));
    if (o.fields && o.fields.length) {
      var dl = h('dl.fields');
      o.fields.forEach(function (f) {
        var dd = h('dd');
        function paint() {
          clear(dd);
          var shown = safe('detail', function () { return display(f, rec); }, '!');
          if (isEditable(f, rec)) {
            var b = h('button.field', { type: 'button', 'aria-label': '編輯' + f.label, onClick: edit }, shown);
            if (!b.textContent.trim() && f.type !== 'check') b.appendChild(h('span.muted', '空白'));
            dd.appendChild(b);
          } else append(dd, shown);
        }
        function set(v) { if (f.set) f.set(rec, v); else rec[f.key] = v; }
        function commit(v) {
          var old = valueOf(f, rec);
          if (v === old) return;
          mutate({ ent: o.ent || '紀錄', id: o.id || rec.id, label: f.label, refresh: false, silent: true, apply: function () { set(v); }, undo: function () { set(old); } });
          if (o.onChange) o.onChange(rec, f.key, v, old);
          // 在右面板改欄位時，中間的畫面也要跟上；延後一點，免得吃掉正在進行的點擊
          if (els.rightBody && els.rightBody.contains(wrap)) setTimeout(softCenter, 200);
        }
        function edit() {
          if (f.type === 'check') { commit(!valueOf(f, rec)); paint(); return; }
          var ed = editor(f, valueOf(f, rec), { row: rec, commit: function (v, key) { commit(v); paint(); if (key !== 'blur' && dd.firstChild) dd.firstChild.focus(); }, cancel: function (key) { paint(); if (key !== 'blur' && dd.firstChild) dd.firstChild.focus(); } });
          clear(dd); dd.appendChild(ed); ed.focus();
        }
        paint();
        dl.appendChild(h('div.f', h('dt', icon(TYPE_ICON[f.type || 'text'], 14), h('span', f.label)), dd));
      });
      wrap.appendChild(dl);
    }
    if (o.body) { var body = h('div.detail-body'); wrap.appendChild(body); safe('detail.body', function () { var r = o.body(body); if (r && r.nodeType) body.appendChild(r); }); }
    if (o.tabs && o.tabs.length) {
      var panel = h('div.tab-panel', { role: 'tabpanel' });
      var bar = tabs(o.tabs, o.tab || o.tabs[0].id, function (tid) {
        clear(panel);
        var t = o.tabs.filter(function (x) { return x.id === tid; })[0];
        safe('detail.tab', function () { var r = t.render(panel); if (r && r.nodeType && !r.parentNode) panel.appendChild(r); });
        enter(panel, { y: 6 });
      }, '細節分頁');
      wrap.appendChild(bar); wrap.appendChild(panel);
    }
    return wrap;
  }
  /** 分頁列（tablist）。onChange(id) 會立即被呼叫一次畫出目前分頁。 */
  function tabs(items, value, onChange, label) {
    var bar = h('div.tabs', { role: 'tablist', 'aria-label': label || '分頁' });
    items.forEach(function (t) {
      bar.appendChild(h('button.tab', { type: 'button', role: 'tab', 'data-tab': t.id, 'aria-selected': String(t.id === value), tabindex: t.id === value ? '0' : '-1', onClick: function (e) {
        bar.querySelectorAll('[role=tab]').forEach(function (b) { var on = b === e.currentTarget; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
        onChange(t.id);
      } }, t.icon ? icon(t.icon, 15) : null, t.label, t.count != null ? h('span.count', t.count) : null));
    });
    roving(bar, '[role=tab]', { activate: true });
    queueMicrotask(function () { safe('tabs', function () { onChange(value); }); });
    return bar;
  }

  /* ---------------- 活動 ---------------- */
  function mentionText(text) {
    return String(text).split(/(@[^\s，。、,]+|#[^\s，。、,]+)/).map(function (p) { return /^[@#]/.test(p) ? h('span.mention', p) : p; });
  }
  function activity(target, o) {
    o = o || {};
    var wrap = h('div.activity');
    function draw() {
      clear(wrap);
      var cm = (o.comments || S.objectComments.filter(function (c) { return c.parent === target.id; }));
      var ev = (o.events || []).concat(S.changelog.filter(function (c) { return c.id === target.id; }).map(function (c) { return { who: c.w, at: c.ts, text: c.op + ' ' + c.ent + (c.label ? '：' + c.label : '') }; }));
      if (target.label) wrap.appendChild(h('p.act-title', target.label));
      if (!cm.length && !ev.length) wrap.appendChild(h('p.muted', '還沒有動靜'));
      cm.forEach(function (c) {
        wrap.appendChild(h('div.msg', avatar(c.w), h('div', h('div.msg-h', h('strong', person(c.w).n), h('span.muted', c.ts || '')), h('div.msg-x', mentionText(c.x || c.text || '')))));
      });
      ev.forEach(function (e) {
        wrap.appendChild(h('div.evt', icon(e.icon || 'history', 14), h('span', (e.who ? person(e.who).n + ' ' : '') + e.text), h('span.muted', e.at || '')));
      });
      if (o.composer !== false) {
        var input = h('textarea.composer', { rows: 2, placeholder: '留言…　@ 提及', 'aria-label': '留言' });
        var send = function () {
          var v = input.value.trim(); if (!v) return;
          if (o.onComment) o.onComment(v); else comment(target.id, v);
          draw(); var next = wrap.querySelector('.composer'); if (next) next.focus();
        };
        input.addEventListener('keydown', guard(function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); send(); } }));
        wrap.appendChild(h('div.composer-row', input, btn('', { icon: 'send-horizontal', label: '送出留言', tonal: true, onClick: send })));
      }
    }
    draw();
    return wrap;
  }

  /* ---------------- 紀錄註冊、跨模組開啟 ---------------- */
  var GENERIC = { issue: ['issues', '工作', 'circle-dot'], project: ['projects', '專案', 'folder'], txn: ['txns', '交易', 'receipt'], decision: ['decisions', '決策', 'git-fork'], commitment: ['commitments', '承諾', 'handshake'], doc: ['docs', '文件', 'file-text'], occasion: ['occasions', '行政活動', 'calendar-heart'], event: ['events', '事件', 'calendar'], milestone: ['milestones', '里程碑', 'diamond'], goal: ['goals', '目標', 'target'], contract: ['contracts', '合約', 'file-signature'], asset: ['assets', '檔案', 'paperclip'], request: ['requests', '回覆請求', 'reply'], reimb: ['reimb', '報帳', 'receipt-text'], rhythm: ['rhythms', '節奏', 'repeat'], thread: ['threads', '議題串', 'messages-square'], doc_object: ['docObjects', '文件物件', 'file-box'] };
  function registerRecord(ty, spec) { records[ty] = Object.assign({}, records[ty], spec); }
  function findRecord(ty, id) {
    var r = records[ty];
    if (r && r.find) return safe('find:' + ty, function () { return r.find(id); });
    var g = GENERIC[ty]; if (!g) return null;
    return (S[g[0]] || []).filter(function (x) { return x.id === id; })[0] || null;
  }
  function recordLabel(ty, id) {
    var r = records[ty];
    if (r && r.label) return safe('label:' + ty, function () { return r.label(id); }, id);
    var x = findRecord(ty, id);
    return x ? (x.t || x.title || x.label || x.name || id) : id;
  }
  function recordIcon(ty) { return (records[ty] && records[ty].icon) || (GENERIC[ty] && GENERIC[ty][2]) || 'link-2'; }
  function ref(ty, id, label) {
    return chip(label || recordLabel(ty, id), 'ref', { icon: recordIcon(ty), onClick: function (e) { e.stopPropagation(); open({ ty: ty, id: id }, { from: e.currentTarget }); } });
  }
  function open(r, o) {
    o = o || {};
    var spec = records[r.ty];
    if (spec && spec.open) return safe('open:' + r.ty, function () { return spec.open(r.id, o); });
    var rec = findRecord(r.ty, r.id);
    if (!rec) { toast('找不到 ' + r.ty + ' ' + r.id); return null; }
    return float({
      title: recordLabel(r.ty, r.id), from: o.from,
      render: function (box) {
        box.appendChild(detail({ record: rec, id: r.id, ent: (GENERIC[r.ty] || [0, r.ty])[1], fields: Object.keys(rec).filter(function (k) { return typeof rec[k] !== 'object' && k !== 't' && k !== 'title'; }).map(function (k) { return { key: k, label: k, type: typeof rec[k] === 'number' ? 'number' : typeof rec[k] === 'boolean' ? 'check' : 'text' }; }) }));
        box.appendChild(section('活動', activity({ ty: r.ty, id: r.id })));
      }
    });
  }

  /* ---------------- 浮層：dialog（Modern Web Guidance: dialog） ---------------- */
  var HAS_CLOSEDBY = 'closedBy' in HTMLDialogElement.prototype;
  function lightDismiss(d) {
    if (HAS_CLOSEDBY) return;
    var pressed = false;
    function outside(e) { var r = d.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; }
    d.addEventListener('pointerdown', function (e) { pressed = outside(e); });
    d.addEventListener('pointerup', function (e) { if (pressed && outside(e)) d.close(); });
  }
  function dialog(o) {
    var tid = uid('dlg');
    var opener = document.activeElement;
    var openerKey = opener && opener.dataset ? opener.dataset.focusKey : null;
    var d = h('dialog', { class: 'dlg ' + (o.class || ''), closedby: o.closedby || 'any', 'aria-labelledby': tid, style: o.width ? { '--dlg-w': o.width + 'px' } : null });
    var body = h('div.dlg-body');
    var api = { el: d, body: body, close: function (v) { if (d.open) d.close(v || ''); } };
    d.appendChild(h('header.dlg-h', h('h1.dlg-t', { id: tid, class: o.hideTitle ? 'sr' : '' }, o.title || '視窗'), o.hideClose ? null : btn('', { icon: 'x', label: '關閉', onClick: function () { api.close(); } })));
    d.appendChild(body);
    document.body.appendChild(d);
    d.addEventListener('close', guard(function () {
      // 還在顯示的 toast 如果掛在這個 dialog 裡，搬出來再顯示
      var carry = toastBox && d.contains(toastBox) && toastBox.matches(':popover-open');
      d.remove();
      if (carry) { (document.querySelector('dialog[open]') || document.body).appendChild(toastBox); toastBox.showPopover(); }
      if (o.onClose) o.onClose(d.returnValue);
      if (openerKey && !opener.isConnected) restoreFocus(openerKey);
    }));
    safe('dialog', function () { var r = o.render(body, api); if (r && r.nodeType && !r.parentNode) body.appendChild(r); });
    d.showModal();
    if ((o.closedby || 'any') === 'any') lightDismiss(d);
    if (o.animate !== false) growFrom(d, o.from);
    return api;
  }
  /** 焦點浮面 */
  function float(o) { return dialog(Object.assign({ class: 'float' }, o)); }

  var ql = null;
  function quickLook(spec) {
    if (ql && ql.el.isConnected && ql.el.open) {
      ql.el.querySelector('.dlg-t').textContent = spec.title || '快速查看';
      clear(ql.body); ql.spec = spec;
      safe('quickLook', function () { var r = spec.render(ql.body); if (r && r.nodeType && !r.parentNode) ql.body.appendChild(r); });
      return ql;
    }
    ql = dialog({ title: spec.title || '快速查看', class: 'ql', render: spec.render, from: spec.from });
    ql.spec = spec;
    var me = ql;
    me.el.tabIndex = -1; me.el.focus();
    me.el.addEventListener('keydown', guard(function (e) {
      if (e.target.matches('input, textarea, select')) return;
      if (e.key === ' ') { e.preventDefault(); me.close(); }
      else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && me.spec.onNav) { e.preventDefault(); me.spec.onNav(e.key === 'ArrowDown' ? 1 : -1); me.el.focus(); }
    }));
    me.el.addEventListener('keyup', function (e) { if (e.key === ' ') e.preventDefault(); });
    return me;
  }

  /** 確認：回傳 Promise<boolean>。安全按鈕拿 autofocus。 */
  function confirmDialog(o) {
    return new Promise(function (resolve) {
      dialog({
        title: o.title, class: 'confirm', closedby: 'closerequest', hideClose: true, from: o.from,
        render: function (box, api) {
          if (o.body) box.appendChild(h('p.muted', o.body));
          var cancel = h('button.btn', { type: 'button', autofocus: true, onClick: function () { api.close(''); } }, o.cancelLabel || '取消');
          box.appendChild(h('div.dlg-actions', cancel, btn(o.confirmLabel || '確定', { primary: !o.danger, danger: o.danger, onClick: function () { api.close('ok'); } })));
        },
        onClose: function (v) { resolve(v === 'ok'); }
      });
    });
  }
  /** 問一句話（例如忽略要原因）：Promise<string|null> */
  function ask(o) {
    return new Promise(function (resolve) {
      var result = null;
      form({ title: o.title, submitLabel: o.submitLabel || '送出', from: o.from, fields: [{ key: 'v', label: o.label || '內容', type: o.type || 'multiline', required: o.required !== false, value: o.value, options: o.options, placeholder: o.placeholder }], silent: true, onSubmit: function (v) { result = v.v; }, onClose: function () { resolve(result); } });
    });
  }

  /* ---------------- 表單 ---------------- */
  function form(o) {
    var dirty = false, warned = false;
    var api = dialog({
      title: o.title, class: 'form', closedby: 'closerequest', from: o.from, width: o.width,
      onClose: o.onClose,
      render: function (box, dapi) {
        var rec = o.record || {};
        var warn = h('p.form-msg', { role: 'status' });
        var inputs = {};
        var f = h('form', { novalidate: true });
        (o.fields || []).forEach(function (fd, i) {
          var id = uid('f'), el;
          var val = fd.value != null ? fd.value : rec[fd.key];
          if (fd.type === 'select' || fd.type === 'person') {
            el = h('select', { id: id }, fd.required ? null : h('option', { value: '' }, '—'), optList(fd, rec).map(function (x) { return h('option', { value: x.value }, x.label); }));
            if (val != null) el.value = val;
          } else if (fd.type === 'multiline') { el = h('textarea', { id: id, rows: fd.rows || 3, placeholder: fd.placeholder }); el.value = val || ''; }
          else if (fd.type === 'check') { el = h('input', { id: id, type: 'checkbox', checked: val }); }
          else {
            el = h('input', { id: id, type: fd.type === 'date' ? 'date' : fd.type === 'file' ? 'file' : 'text', inputmode: (fd.type === 'money' || fd.type === 'number') ? 'decimal' : null, placeholder: fd.placeholder, multiple: fd.multiple });
            if (fd.type !== 'file') el.value = val == null ? '' : val;
          }
          if (fd.required) el.required = true;
          if (i === 0) el.setAttribute('autofocus', '');
          inputs[fd.key] = { el: el, def: fd };
          f.appendChild(h('div.form-f', { dataset: { check: fd.type === 'check' ? '1' : '' } }, h('label', { for: id }, fd.label, fd.required ? h('span.req', { 'aria-hidden': 'true' }, ' *') : null), el, fd.hint ? h('span.muted', fd.hint) : null));
        });
        f.appendChild(warn);
        f.appendChild(h('div.dlg-actions', btn('取消', { onClick: function () { dapi.close(); } }), h('button.btn.primary', { type: 'submit' }, o.submitLabel || '儲存')));
        f.addEventListener('input', function () { dirty = true; });
        f.addEventListener('submit', guard(function (e) {
          e.preventDefault();
          var values = {}, bad = null;
          Object.keys(inputs).forEach(function (k) {
            var it = inputs[k], t = it.def.type;
            var v = t === 'check' ? it.el.checked : t === 'file' ? Array.prototype.slice.call(it.el.files) : (t === 'date' ? it.el.value : parseValue(it.def, it.el.value, rec));
            if (v === undefined) bad = bad || it;
            if (it.def.required && (v === '' || v == null || (v.length === 0))) bad = bad || it;
            values[k] = v;
          });
          if (bad) { warn.textContent = '請填好「' + bad.def.label + '」'; bad.el.setAttribute('aria-invalid', 'true'); bad.el.focus(); return; }
          var err = null;
          if (o.onSubmit) err = o.onSubmit(values, dapi);
          else if (o.collection) {
            var arr = S[o.collection] = S[o.collection] || [];
            if (o.record) {
              var before = Object.assign({}, o.record);
              mutate({ ent: o.ent, id: o.record.id, op: '更新', label: o.title, apply: function () { Object.assign(o.record, values); }, undo: function () { Object.assign(o.record, before); } });
            } else {
              var made = Object.assign({ id: uid(o.idPrefix), author: S.me }, o.defaults || {}, values);
              mutate({ ent: o.ent, id: made.id, op: '新增', label: made.t || made.title || o.title, apply: function () { arr.push(made); }, undo: function () { var i = arr.indexOf(made); if (i >= 0) arr.splice(i, 1); } });
              if (o.onCreated) o.onCreated(made);
            }
          }
          if (typeof err === 'string') { warn.textContent = err; return; }
          dirty = false; dapi.close('ok');
        }));
        box.appendChild(f);
        // 髒表單：第一次 Esc 只提醒，不直接丟掉
        queueMicrotask(function () {
          dapi.el.addEventListener('cancel', function (e) { if (dirty && !warned && !o.silent) { e.preventDefault(); warned = true; warn.textContent = '還沒儲存。再按一次 Esc 放棄。'; } });
        });
      }
    });
    return api;
  }

  /* ---------------- 彈出選單、toast ---------------- */
  function menu(anchor, items, o) {
    var pop = h('div.menu', { popover: 'auto', role: 'menu' });
    items.filter(Boolean).forEach(function (it) {
      if (it.heading) { pop.appendChild(h('div.menu-h', it.heading)); return; }
      pop.appendChild(h('button.menu-i', { type: 'button', role: it.checked != null ? 'menuitemcheckbox' : 'menuitem', 'aria-checked': it.checked != null ? String(!!it.checked) : null, dataset: { danger: it.danger ? '1' : '' }, disabled: it.disabled, onClick: function () { pop.hidePopover(); it.run(anchor); } },
        icon(it.icon || (it.checked ? 'check' : 'dot'), 16), h('span', it.label), it.hint ? h('kbd', it.hint) : null));
    });
    // 放在 anchor 所在的 dialog 裡，才不會被 modal 蓋住或 inert
    (anchor.closest && anchor.closest('dialog') || document.body).appendChild(pop);
    pop.addEventListener('toggle', function (e) { if (e.newState === 'closed') pop.remove(); });
    pop.showPopover();
    var a = anchor.getBoundingClientRect(), p = pop.getBoundingClientRect();
    var left = Math.min(Math.max(8, a.left), innerWidth - p.width - 8);
    var below = a.bottom + 4 + p.height < innerHeight - 8;
    var top = below ? a.bottom + 4 : Math.max(8, a.top - p.height - 4);
    pop.style.left = left + 'px'; pop.style.top = top + 'px';
    pop.style.transformOrigin = (below ? 'top ' : 'bottom ') + 'left';
    if (canMove()) window.gsap.fromTo(pop, { scale: 0.94, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.18, ease: 'power2.out', clearProps: 'transform,opacity' });
    var first = pop.querySelector('.menu-i'); if (first) first.focus();
    roving(pop, '.menu-i');
    return pop;
  }
  var toastBox = null, toastTimer = null;
  function toast(msg, o) {
    o = o || {};
    if (!toastBox) { toastBox = h('div.toast', { popover: 'manual', role: 'status', 'aria-live': 'polite' }); document.body.appendChild(toastBox); }
    var host = document.querySelector('dialog[open]') || document.body;
    if (toastBox.parentNode !== host) host.appendChild(toastBox);
    clear(toastBox);
    append(toastBox, h('span', msg));
    var act = o.action || (o.undo ? { label: '復原', run: o.undo } : null);
    if (act) toastBox.appendChild(h('button.toast-a', { type: 'button', onClick: function () { hide(); act.run(); } }, act.label));
    function hide() { if (toastBox.matches(':popover-open')) toastBox.hidePopover(); }
    hide(); toastBox.showPopover();
    enter(toastBox, { y: 12 });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hide, o.duration || (act ? 7000 : 3200));
  }

  /* ---------------- ⌘K ---------------- */
  var extraCommands = [];
  function addCommand(c) { extraCommands.push(c); }
  function allCommands() {
    var out = [];
    order().forEach(function (id) {
      var m = mods[id];
      out.push({ group: '前往', label: m.title, icon: m.icon, run: function () { go(id); } });
      safe(id + '.tree', function () {
        var walk = function (items) { (items || []).forEach(function (it) {
          out.push({ group: '前往', label: m.title + ' › ' + it.label, icon: it.icon || m.icon, run: function () { go(id, it.id); } });
          walk(it.children);
        }); };
        (m.tree ? m.tree(makeCtx(id)) : []).forEach(function (g) { walk(g.items); });
      });
      safe(id + '.commands', function () { (m.commands ? m.commands(makeCtx(id)) : []).forEach(function (c) { out.push(Object.assign({ group: m.title }, c)); }); });
      safe(id + '.create', function () { createItems(id).forEach(function (c) { out.push({ group: '建立', label: c.label, icon: c.icon || 'plus', run: c.run }); }); });
      safe(id + '.search', function () { (m.search ? m.search(makeCtx(id)) : []).forEach(function (r) { out.push({ group: m.title + ' 資料', label: r.label, hint: r.sub, icon: r.icon || m.icon, run: r.open, data: true }); }); });
    });
    [['issue', 'issues'], ['project', 'projects'], ['decision', 'decisions'], ['commitment', 'commitments'], ['txn', 'txns']].forEach(function (p) {
      (S[p[1]] || []).forEach(function (r) {
        var label = r.t || r.title || r.id;
        if (!out.some(function (x) { return x.data && x.label === label; })) out.push({ group: GENERIC[p[0]][1], label: label, hint: r.id, icon: recordIcon(p[0]), data: true, run: function () { open({ ty: p[0], id: r.id }); } });
      });
    });
    out.push({ group: '指令', label: '收合／展開左面板', icon: 'panel-left', run: function () { togglePanel('left'); } });
    out.push({ group: '指令', label: '收合／展開右面板', icon: 'panel-right', run: function () { togglePanel('right'); } });
    out.push({ group: '指令', label: '稽核紀錄', icon: 'scroll-text', run: auditLog });
    return out.concat(extraCommands.map(function (c) { return Object.assign({ group: '指令' }, c); }));
  }
  function palette(q) {
    if (document.querySelector('dialog.palette[open]')) return;
    var cmds = allCommands();
    dialog({
      title: '搜尋與指令', hideTitle: true, hideClose: true, class: 'palette',
      render: function (box, api) {
        var listId = uid('pl');
        var input = h('input.pal-in', { type: 'text', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': listId, 'aria-label': '搜尋與指令', placeholder: '搜尋紀錄、前往、下指令', autofocus: true, autocomplete: 'off' });
        var out = h('div.pal-list', { role: 'listbox', id: listId, 'aria-label': '結果' });
        var hits = [], at = 0;
        function mark() {
          out.querySelectorAll('[role=option]').forEach(function (o, i) { o.setAttribute('aria-selected', String(i === at)); if (i === at) { input.setAttribute('aria-activedescendant', o.id); o.scrollIntoView({ block: 'nearest' }); } });
        }
        function run(i) { var c = hits[i]; if (!c) return; api.close(); setTimeout(function () { safe('command', c.run); }, 0); }
        function draw() {
          var words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
          var found = cmds.filter(function (c) { var s = (c.label + ' ' + (c.hint || '') + ' ' + c.group).toLowerCase(); return words.every(function (w) { return s.indexOf(w) >= 0; }); });
          if (!words.length) found = found.filter(function (c) { return !c.data && c.label.indexOf('›') < 0; });
          found = found.slice(0, 40);
          var groups = {}, names = [];
          found.forEach(function (c) { if (!groups[c.group]) { groups[c.group] = []; names.push(c.group); } groups[c.group].push(c); });
          clear(out); hits = [];
          names.forEach(function (g) {
            out.appendChild(h('div.menu-h', { role: 'presentation' }, g));
            groups[g].forEach(function (c) {
              var i = hits.push(c) - 1;
              out.appendChild(h('div.menu-i', { role: 'option', id: listId + '-' + i, onClick: function () { run(i); }, onPointermove: function () { if (at !== i) { at = i; mark(); } } }, icon(c.icon || 'corner-down-right', 16), h('span', c.label), c.hint ? h('span.muted', c.hint) : null));
            });
          });
          if (!hits.length) out.appendChild(h('p.muted', '沒有符合的結果'));
          at = 0; mark();
        }
        input.addEventListener('input', guard(draw));
        input.addEventListener('keydown', guard(function (e) {
          if (e.isComposing || e.keyCode === 229) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); at = Math.min(hits.length - 1, at + 1); mark(); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); at = Math.max(0, at - 1); mark(); }
          else if (e.key === 'Enter') { e.preventDefault(); run(at); }
        }));
        input.value = q || '';
        box.appendChild(input); box.appendChild(out); draw();
      }
    });
  }

  /* ---------------- 階層樹 ---------------- */
  var treeMemo = store.get('tree', {});
  function tree(el, groups, o) {
    var id = o.id || 'tree';
    var openMap = treeMemo[id] = treeMemo[id] || {};
    var root = h('div.tree', { role: 'tree', 'aria-label': o.label || '階層' });
    function isOpen(key, def) { return openMap[key] == null ? def : openMap[key]; }
    function setOpen(key, v) { openMap[key] = v; store.set('tree', treeMemo); draw(); restoreFocus('tree:' + id + ':' + key); }
    function contains(it) { return (it.children || []).some(function (c) { return c.id === o.selected || contains(c); }); }
    function node(parent, it, depth, key, expandable, expanded, isGroup) {
      var row = h('div', {
        class: isGroup ? 'tree-g' : 'tree-i', role: 'treeitem', tabindex: '-1', 'aria-level': depth + 1,
        'aria-expanded': expandable ? String(expanded) : null, 'aria-selected': isGroup ? null : String(it.id === o.selected),
        'data-focus-key': 'tree:' + id + ':' + key, 'data-key': key, style: { '--depth': depth }
      },
        expandable ? h('span.tree-tw', { onClick: function (e) { e.stopPropagation(); setOpen(key, !expanded); } }, icon(expanded ? 'chevron-down' : 'chevron-right', 14)) : h('span.tree-tw'),
        !isGroup && it.icon ? icon(it.icon, 16) : null, !isGroup && it.person ? avatar(it.person) : null,
        h('span.tree-l', isGroup ? it.group : it.label),
        it.count != null && it.count !== '' ? h('span.count', { dataset: { tone: it.tone || '' } }, it.count) : null,
        isGroup && it.action ? h('button.tree-a', { type: 'button', 'aria-label': it.action.label, title: it.action.label, onClick: function (e) { e.stopPropagation(); it.action.run(e.currentTarget); } }, icon(it.action.icon || 'plus', 14)) : null);
      row._tree = { key: key, expandable: expandable, expanded: expanded, depth: depth, act: function () { if (isGroup) setOpen(key, !expanded); else o.onSelect(it.id, it); } };
      row.addEventListener('click', guard(row._tree.act));
      parent.appendChild(row);
    }
    function walk(parent, items, depth) {
      (items || []).forEach(function (it) {
        var expandable = !!(it.children && it.children.length);
        var expanded = expandable && (isOpen(it.id, !!it.open) || contains(it));
        node(parent, it, depth, it.id, expandable, expanded, false);
        if (expanded) { var g = h('div', { role: 'group' }); parent.appendChild(g); walk(g, it.children, depth + 1); }
      });
    }
    function draw() {
      clear(root);
      (groups || []).forEach(function (g, gi) {
        if (!g.group) { walk(root, g.items, 0); return; }
        var key = 'g:' + (g.id || g.group || gi);
        var expanded = isOpen(key, !g.closed);
        node(root, g, 0, key, true, expanded, true);
        if (expanded) { var box = h('div.tree-sub', { role: 'group' }); root.appendChild(box); walk(box, g.items, 0); }
      });
      var sel = root.querySelector('[aria-selected="true"]') || root.querySelector('[role=treeitem]');
      if (sel) sel.tabIndex = 0;
    }
    root.addEventListener('focusin', function (e) { if (e.target._tree) { root.querySelectorAll('[role=treeitem]').forEach(function (x) { x.tabIndex = x === e.target ? 0 : -1; }); } });
    root.addEventListener('keydown', guard(function (e) {
      var t = e.target; if (!t._tree || e.metaKey || e.ctrlKey || e.altKey) return;
      var all = Array.prototype.slice.call(root.querySelectorAll('[role=treeitem]'));
      var i = all.indexOf(t), info = t._tree, next = null;
      if (e.key === 'ArrowDown') next = all[i + 1];
      else if (e.key === 'ArrowUp') next = all[i - 1];
      else if (e.key === 'Home') next = all[0];
      else if (e.key === 'End') next = all[all.length - 1];
      else if (e.key === 'ArrowRight') { if (info.expandable && !info.expanded) { e.preventDefault(); setOpen(info.key, true); return; } if (info.expandable) next = all[i + 1]; }
      else if (e.key === 'ArrowLeft') {
        if (info.expandable && info.expanded) { e.preventDefault(); setOpen(info.key, false); return; }
        for (var j = i - 1; j >= 0; j--) { if (all[j].classList.contains('tree-g') || all[j]._tree.depth < info.depth) { next = all[j]; break; } }
      } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); info.act(); return; }
      if (next) { e.preventDefault(); next.focus(); next.scrollIntoView({ block: 'nearest' }); }
    }));
    draw();
    el.appendChild(root);
    return root;
  }

  /* ================= 外框 ================= */
  function order() { return CORE.filter(function (id) { return mods[id]; }).concat(Object.keys(mods).filter(function (id) { return CORE.indexOf(id) < 0; })); }
  function allIds() { return CORE.concat(Object.keys(mods).filter(function (id) { return CORE.indexOf(id) < 0; })); }
  function meta(id) { return mods[id] || CORE_META[id] || { title: id, icon: 'box' }; }

  function register(spec) {
    if (!spec || !spec.id) { console.error('[ui-v4] register 需要 id'); return; }
    spec.title = spec.title || (CORE_META[spec.id] || {}).title || spec.id;
    spec.icon = spec.icon || (CORE_META[spec.id] || {}).icon || 'box';
    mods[spec.id] = spec;
    delete failed[spec.id]; delete absent[spec.id];
    if (spec.css) {
      var old = document.querySelector('style[data-module="' + spec.id + '"]'); if (old) old.remove();
      document.head.appendChild(h('style', { 'data-module': spec.id }, spec.css));
    }
    Object.keys(spec.records || {}).forEach(function (ty) { registerRecord(ty, spec.records[ty]); });
    if (booted) { renderRail(); renderBelow(); if (cur === spec.id) renderAll(); }
  }
  function loaded(id) { if (!mods[id]) failed[id] = failed[id] || '檔案讀到了，但沒有完成註冊（語法錯誤或執行錯誤，詳見瀏覽器主控台）。'; }
  function missing(id) { absent[id] = true; if (booted) { renderRail(); if (cur === id) renderAll(); } }

  function state(id) {
    if (!memo[id]) {
      var m = mods[id];
      memo[id] = { node: (m && m.defaultNode) || null, view: null, param: null, state: {} };
    }
    return memo[id];
  }
  function flatTree(groups) {
    var out = [];
    (groups || []).forEach(function (g) {
      (function walk(items, trail) { (items || []).forEach(function (it) { var t = trail.concat(it); out.push({ item: it, trail: t, group: g.group }); walk(it.children, t); }); })(g.items, []);
    });
    return out;
  }
  function makeCtx(id) {
    var st = state(id);
    var ctx = {
      id: id, S: S, me: S.me, today: S.today,
      get node() { return st.node; }, get view() { return st.view; }, get param() { return st.param; }, state: st.state,
      get space() { return space; },
      go: function (node, o) { o = o || {}; go(id, node, o.view, o.param); },
      setView: function (v) { setView(v); },
      refresh: function () { refresh(); },
      select: select, inspect: inspect, open: open, zoom: zoom, float: float, form: form, mutate: mutate, toast: toast
    };
    return ctx;
  }
  function curCtx() { return makeCtx(cur); }

  function go(id, node, view, param) {
    if (CORE.indexOf(id) < 0 && !mods[id]) { toast('沒有這個模組：' + id); return; }
    var held = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.focusKey : null;
    var prevMod = cur;
    var st = state(id);
    var prevNode = st.node;
    var depthBefore = depthOf(id, prevNode);
    if (node != null) st.node = node;
    if (view != null) st.view = view;
    st.param = param === undefined ? (node != null && node !== prevNode ? null : st.param) : param;
    cur = id;
    zoomStack.length = 0;
    var changed = prevMod !== id || prevNode !== st.node;
    if (changed) { rightState = { tab: 'context', target: null, inspector: null }; }
    var dir = 0;
    if (prevMod === id && prevNode !== st.node) { var d = depthOf(id, st.node) - depthBefore; dir = d > 0 ? 1 : d < 0 ? -1 : 0; }
    renderAll({ animate: true, dir: dir });
    store.set('last', id);
    closeDrawers();
    // 重畫後把鍵盤焦點放回原來那個樹節點／模組鈕
    if (held && (!document.activeElement || document.activeElement === document.body)) restoreFocus(held);
  }
  function depthOf(id, node) {
    var m = mods[id]; if (!m || !m.tree) return 0;
    return safe(id + '.tree', function () { var hit = flatTree(m.tree(makeCtx(id))).filter(function (x) { return x.item.id === node; })[0]; return hit ? hit.trail.length : 0; }, 0);
  }
  function setView(v) { var st = state(cur); if (st.view === v) return; st.view = v; renderCenter({ animate: true }); renderViewbarState(); writeHash(); }
  function refresh() {
    if (!booted || !cur) return;
    var a = document.activeElement;
    var key = a && a.dataset ? a.dataset.focusKey : null;
    var top = els.main.scrollTop, ltop = els.leftBody.scrollTop;
    renderAll({ keepZoom: true });
    els.main.scrollTop = top; els.leftBody.scrollTop = ltop;
    restoreFocus(key);
  }

  function softCenter() {
    if (!booted || els.main.querySelector('.editor, textarea:focus, input:focus, [contenteditable]:focus')) return;
    var a = document.activeElement, key = a && a.dataset ? a.dataset.focusKey : null, top = els.main.scrollTop;
    safe(cur + '.refresh', function () { renderCenter({ keepZoom: true }); });
    els.main.scrollTop = top;
    if (key && !document.contains(a)) restoreFocus(key);
  }
  function writeHash() {
    if (!cur) return;
    var st = state(cur);
    try { history.replaceState(null, '', location.pathname + location.search + '#' + [cur, st.node || '', st.view || ''].map(encodeURIComponent).join('/')); } catch (e) { /* sandbox */ }
  }

  function renderRail() {
    clear(els.railMods);
    allIds().forEach(function (id) {
      var m = meta(id);
      var badge = mods[id] && mods[id].badge ? safe(id + '.badge', function () { return mods[id].badge(); }) : null;
      els.railMods.appendChild(h('button.rail-b', { type: 'button', 'aria-current': id === cur ? 'page' : null, 'data-focus-key': 'rail:' + id, dataset: { off: mods[id] ? '' : '1' }, onClick: function () { go(id); } },
        h('span.rail-i', icon(m.icon, 20), badge ? h('span.badge', badge) : null), h('span', m.title)));
    });
    roving(els.railMods, '.rail-b');
  }
  function createItems(id) {
    var m = mods[id]; if (!m || !m.create) return [];
    return typeof m.create === 'function' ? m.create(makeCtx(id)) : m.create;
  }
  function createMenu(anchor) {
    var items = [];
    var ids = order();
    if (mods[cur]) ids = [cur].concat(ids.filter(function (i) { return i !== cur; }));
    ids.forEach(function (id) {
      var list = safe(id + '.create', function () { return createItems(id); }, []);
      if (!list.length) return;
      items.push({ heading: mods[id].title });
      list.forEach(function (c) { items.push({ label: c.label, icon: c.icon || 'plus', run: function () { c.run(anchor); } }); });
    });
    if (!items.length) items.push({ label: '還沒有模組提供建立項目', run: function () {} });
    menu(anchor, items);
  }
  function auditLog() {
    float({ title: '稽核紀錄', width: 720, render: function (box) {
      if (!S.changelog.length) { box.appendChild(empty('這次操作還沒有任何變更')); return; }
      box.appendChild(table({ id: 'audit', caption: '稽核紀錄', rowKey: function (r) { return r.at + r.label + r.id; }, rows: S.changelog, columns: [
        { key: 'ts', label: '時間', width: 90 }, { key: 'w', label: '誰', type: 'person' }, { key: 'op', label: '動作' }, { key: 'ent', label: '對象' }, { key: 'label', label: '內容' }
      ] }));
    } });
  }
  var THEMES = [['glow', '柔光'], ['white', '白'], ['black', '黑']];
  function setTheme(t) { document.documentElement.dataset.theme = t; store.set('theme', t); }
  function setDensity(d) { document.documentElement.dataset.density = d; store.set('density', d); }
  function setSpace(v) { space = v; document.documentElement.dataset.space = v; zoomStack.length = 0; renderRail(); renderAll({ animate: true }); }
  function accountMenu(anchor) {
    var theme = document.documentElement.dataset.theme, den = document.documentElement.dataset.density;
    menu(anchor, [
      { heading: '空間' },
      { label: '圓展', checked: space === 'team', run: function () { setSpace('team'); } },
      { label: '個人', checked: space === 'personal', run: function () { setSpace('personal'); } },
      { heading: '佈景' }
    ].concat(THEMES.map(function (t) { return { label: t[1], checked: theme === t[0], run: function () { setTheme(t[0]); } }; }), [
      { heading: '密度' },
      { label: '舒適', checked: den !== 'compact', run: function () { setDensity('cozy'); } },
      { label: '緊湊', checked: den === 'compact', run: function () { setDensity('compact'); } },
      { heading: person(S.me).n },
      { label: '顯示名稱', icon: 'user-pen', run: function () { form({ title: '顯示名稱', fields: [{ key: 'n', label: '名稱', required: true, value: person(S.me).n }], onSubmit: function (v) { var p = S.people[S.me], old = p.n; mutate({ ent: '帳號', id: S.me, label: '顯示名稱', apply: function () { p.n = v.n; p.s = v.n.slice(-1); }, undo: function () { p.n = old; p.s = old.slice(-1); } }); } }); } },
      { label: '稽核紀錄', icon: 'scroll-text', run: auditLog }
    ]));
  }

  /* ---- 面板 ---- */
  var panels = store.get('panels', { left: true, right: true });
  function narrow(side) { var w = els.app.clientWidth; return side === 'left' ? w < 760 : w < 1100; }
  function applyPanels() {
    ['left', 'right'].forEach(function (s) {
      var drawer = narrow(s);
      var shown = drawer ? els.app.dataset['drawer' + s] === '1' : panels[s] !== false;
      els.app.dataset[s] = shown ? 'open' : 'closed';
      els.app.dataset[s + 'mode'] = drawer ? 'drawer' : 'dock';
      els[s].inert = !shown;
      els['toggle_' + s].setAttribute('aria-expanded', String(shown));
    });
  }
  function togglePanel(side, force) {
    var shown = els.app.dataset[side] === 'open';
    var next = force == null ? !shown : force;
    if (next === shown) return;
    var before = els.center.getBoundingClientRect();
    if (narrow(side)) { els.app.dataset['drawer' + side] = next ? '1' : ''; }
    else { panels[side] = next; store.set('panels', panels); }
    applyPanels();
    if (canMove()) {
      var after = els.center.getBoundingClientRect();
      if (before.left !== after.left) window.gsap.fromTo(els.center, { x: before.left - after.left }, { x: 0, duration: 0.3, ease: 'power3.out', clearProps: 'transform' });
      if (next) enter(els[side], { x: side === 'left' ? -24 : 24, y: 0 });
    }
  }
  function closeDrawers() { if (!els.app) return; els.app.dataset.drawerleft = ''; els.app.dataset.drawerright = ''; applyPanels(); }

  /* ---- 右面板 ---- */
  function rightSpec() {
    var m = mods[cur];
    if (!m || !m.right) return {};
    return safe(cur + '.right', function () { return m.right(curCtx()) || {}; }, {});
  }
  function select(target, o) {
    rightState.target = target;
    rightState.tab = (o && o.tab) || 'activity';
    if (!(o && o.reveal === false)) togglePanel('right', true);
    renderRight(true);
  }
  function inspect(spec) {
    rightState.inspector = spec;
    if (spec && spec.target) rightState.target = spec.target;
    rightState.tab = spec ? 'inspector' : 'context';
    if (spec) togglePanel('right', true);
    renderRight(true);
  }
  /** soft：資料有變時的順手更新。使用者正在右面板裡操作時不重建。 */
  function renderRight(animate, soft) {
    if (!els.rightBody) return;
    if (soft && (els.rightBody.contains(document.activeElement) || (rightState.tab === 'inspector' && rightState.inspector))) return;
    if (els.rightBody.contains(document.activeElement) && document.activeElement.matches('textarea, input, select') && !animate) return;
    var spec = rightSpec();
    clear(els.rightTabs); clear(els.rightBody);
    var items = [{ id: 'context', label: '情境' }, { id: 'activity', label: '活動' }, { id: 'inspector', label: '檢查器' }];
    items.forEach(function (t) {
      els.rightTabs.appendChild(h('button.tab', { type: 'button', role: 'tab', 'aria-selected': String(rightState.tab === t.id), tabindex: rightState.tab === t.id ? '0' : '-1', 'data-focus-key': 'right:' + t.id, onClick: function () { rightState.tab = t.id; renderRight(true); restoreFocus('right:' + t.id); } }, t.label));
    });
    var box = h('div.right-in');
    els.rightBody.appendChild(box);
    safe(cur + '.right.' + rightState.tab, function () {
      var out = null;
      if (rightState.tab === 'context') {
        if (spec.context) out = spec.context(box, curCtx()); else box.appendChild(h('p.muted', '這裡沒有需要注意的事'));
      } else if (rightState.tab === 'activity') {
        if (rightState.target) box.appendChild(activity(rightState.target, rightState.target.options));
        else if (typeof spec.activity === 'function') out = spec.activity(box, curCtx());
        else if (spec.activity) box.appendChild(activity(spec.activity, spec.activity.options));
        else {
          var recent = S.changelog.slice(0, 20);
          if (!recent.length) box.appendChild(h('p.muted', '點一筆紀錄，這裡會顯示它的留言與變更'));
          recent.forEach(function (c) { box.appendChild(h('div.evt', icon('history', 14), h('span', c.op + ' ' + c.ent + (c.label ? '：' + c.label : '')), h('span.muted', c.ts))); });
        }
      } else {
        var ins = rightState.inspector;
        if (ins) {
          if (ins.title) box.appendChild(h('div.ins-h', h('h2', ins.title), btn('', { icon: 'x', label: '關閉檢查器', onClick: function () { inspect(null); } })));
          out = ins.render(box);
        } else if (spec.inspector) out = spec.inspector(box, curCtx());
        else box.appendChild(h('p.muted', '選一個項目看它的屬性'));
      }
      if (out && out.nodeType && !out.parentNode) box.appendChild(out);
    });
    if (animate) enter(box, { y: 6 });
  }

  /* ---- 中間 ---- */
  function currentViews() {
    var m = mods[cur]; if (!m) return [];
    var v = typeof m.views === 'function' ? safe(cur + '.views', function () { return m.views(curCtx()); }, []) : m.views;
    return v || [];
  }
  function renderViewbarState() {
    var st = state(cur);
    els.views.querySelectorAll('[role=tab]').forEach(function (b) { var on = b.dataset.view === st.view; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
  }
  function renderViews() {
    var st = state(cur);
    var views = currentViews();
    if (views.length && !views.some(function (v) { return v.id === st.view; })) st.view = views[0].id;
    clear(els.views);
    els.views.hidden = views.length < 2;
    views.forEach(function (v) {
      els.views.appendChild(h('button.view', { type: 'button', role: 'tab', 'data-view': v.id, 'data-focus-key': 'view:' + v.id, 'aria-selected': String(v.id === st.view), tabindex: v.id === st.view ? '0' : '-1', onClick: function () { setView(v.id); } }, v.icon ? icon(v.icon, 16) : null, v.label, v.count != null ? h('span.count', v.count) : null));
    });
  }
  function renderPath() {
    var m = mods[cur], st = state(cur);
    clear(els.path); clear(els.actions);
    var crumbs = [];
    if (m) {
      crumbs = m.path ? safe(cur + '.path', function () { return m.path(curCtx()); }, []) : null;
      if (!crumbs) {
        var hit = m.tree ? safe(cur + '.tree', function () { return flatTree(m.tree(curCtx())).filter(function (x) { return x.item.id === st.node; })[0]; }) : null;
        crumbs = hit ? hit.trail.map(function (it) { return { label: it.label, node: it.id }; }) : [];
      }
    }
    var all = [{ label: meta(cur).title, node: m && m.defaultNode, root: true }].concat(crumbs || []);
    all.forEach(function (c, i) {
      var last = i === all.length - 1;
      if (i) els.path.appendChild(icon('chevron-right', 14));
      els.path.appendChild(h(last ? 'h1.crumb' : 'button.crumb', { type: last ? null : 'button', 'aria-current': last ? 'location' : null, onClick: last ? null : function () { if (zoomStack.length) closeZoom(true); if (c.run) c.run(); else if (c.node) go(cur, c.node); else go(cur); } }, c.label));
    });
    if (m && m.actions) safe(cur + '.actions', function () {
      (m.actions(curCtx()) || []).forEach(function (a) {
        els.actions.appendChild(btn(a.iconOnly ? '' : a.label, { icon: a.icon, label: a.label, title: a.title || a.label, primary: a.primary, tonal: a.tonal, onClick: function (e) { a.run(e.currentTarget); } }));
      });
    });
  }
  function renderLeft() {
    var m = mods[cur], st = state(cur);
    els.leftTitle.textContent = meta(cur).title + (space === 'personal' ? ' · 個人' : '');
    clear(els.leftBody);
    if (!m || !m.tree) { els.leftBody.appendChild(h('p.muted', m ? '' : '尚未載入')); return; }
    safe(cur + '.tree', function () {
      var groups = m.tree(curCtx()) || [];
      if (!st.node) { var first = flatTree(groups)[0]; if (first) st.node = first.item.id; }
      tree(els.leftBody, groups, { id: cur, label: m.title + '階層', selected: st.node, onSelect: function (nid, it) { if (it.run) it.run(curCtx()); else go(cur, nid); } });
      if (m.leftFooter) { var f = h('div.left-foot'); els.leftBody.appendChild(f); m.leftFooter(f, curCtx()); }
    });
  }
  function errorPanel(title, text, err) {
    return h('div.empty.err', icon('triangle-alert', 28), h('h2', title), h('p', text), err ? h('pre', String(err.stack || err.message || err)) : null);
  }
  function renderCenter(o) {
    o = o || {};
    var m = mods[cur], st = state(cur);
    var keep = o.animate ? flipState(els.main) : null;
    if (o.animate) els.main.scrollTop = 0;
    if (!o.keepZoom) { zoomStack.length = 0; clear(els.zoomHost); els.zoomHost.hidden = true; els.under.inert = false; }
    clear(els.main);
    var view = h('div.view-root', { 'data-module': cur, 'data-view': st.view || '' });
    view.classList.add('m-' + cur);
    els.main.appendChild(view);
    if (!m) {
      if (failed[cur]) view.appendChild(errorPanel(meta(cur).title + '載入失敗', failed[cur]));
      else view.appendChild(h('div.empty', icon(meta(cur).icon, 32), h('h2', '此模組尚未載入'), h('p.muted', 'modules/' + cur + '.js')));
      return;
    }
    try {
      var out = m.render(view, curCtx());
      if (out && out.nodeType && !out.parentNode) view.appendChild(out);
    } catch (e) {
      console.error('[ui-v4] ' + cur + '.render', e);
      clear(view); view.appendChild(errorPanel(m.title + '畫面發生錯誤', '其他模組不受影響。', e));
    }
    if (o.animate) {
      var moved = flipPlay(keep, els.main);
      if (!moved) enter(view, o.dir ? { x: o.dir * 28, y: 0 } : { y: 8 });
    }
  }
  function renderAll(o) {
    if (!booted || !cur) return;
    o = o || {};
    renderRail();
    renderLeft();
    renderViews();
    renderPath();
    renderCenter(o);
    renderRight(!!o.animate);
    applyPanels();
    writeHash();
  }

  /* ---- 縮放進入 ---- */
  function zoom(o) {
    var from = o.from && o.from.getBoundingClientRect ? o.from.getBoundingClientRect() : o.from;
    var opener = document.activeElement;
    var openerKey = opener && opener.dataset ? opener.dataset.focusKey : null;
    var layer = h('div.zoom', { role: 'region', 'aria-label': o.title || '細節' });
    var api = { el: layer, close: function () { if (zoomStack[zoomStack.length - 1] === entry) closeZoom(); } };
    var entry = { layer: layer, from: from, opener: opener, openerKey: openerKey, onClose: o.onClose };
    var below = zoomStack[zoomStack.length - 1];
    if (below) below.layer.inert = true;
    els.under.inert = true;
    els.zoomHost.hidden = false;
    var body = h('div.zoom-body');
    layer.appendChild(h('div.zoom-h', btn('返回', { icon: 'arrow-left', onClick: function () { api.close(); } }), h('span.zoom-t', o.title || ''), h('span.grow'), (o.actions || []).map(function (a) { return btn(a.label, { icon: a.icon, primary: a.primary, tonal: a.tonal, onClick: a.run }); })));
    layer.appendChild(body);
    els.zoomHost.appendChild(layer);
    zoomStack.push(entry);
    safe('zoom', function () { var r = o.render(body, api); if (r && r.nodeType && !r.parentNode) body.appendChild(r); });
    growFrom(layer, from);
    var back = layer.querySelector('.zoom-h button'); if (back) back.focus({ preventScroll: true });
    return api;
  }
  function closeZoom(all) {
    var entry = zoomStack.pop();
    if (!entry) return;
    function done() {
      entry.layer.remove();
      var below = zoomStack[zoomStack.length - 1];
      if (below) below.layer.inert = false;
      else { els.zoomHost.hidden = true; els.under.inert = false; }
      if (entry.onClose) safe('zoom.onClose', entry.onClose);
      if (entry.opener && entry.opener.isConnected) entry.opener.focus({ preventScroll: true }); else restoreFocus(entry.openerKey);
    }
    if (canMove() && !all) {
      var to = entry.layer.getBoundingClientRect(), f = entry.from;
      var vars = f && f.width ? { x: f.left - to.left, y: f.top - to.top, scaleX: f.width / to.width, scaleY: Math.max(0.04, f.height / to.height), transformOrigin: '0 0' } : { scale: 0.97 };
      window.gsap.to(entry.layer, Object.assign(vars, { opacity: 0, duration: 0.28, ease: 'power3.in', onComplete: done }));
    } else done();
    if (all) while (zoomStack.length) closeZoom(true);
  }

  /* ---- 舞台下方 ---- */
  var belowTab = 'spec';
  function mdToDom(md) {
    var root = h('div.md');
    function inline(el, s) {
      String(s).split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\)|https?:\/\/[^\s)）」]+)/).forEach(function (p) {
        if (!p) return;
        var m;
        if (p[0] === '`' && p.length > 1) el.appendChild(h('code', p.slice(1, -1)));
        else if (p.slice(0, 2) === '**') el.appendChild(h('strong', p.slice(2, -2)));
        else if ((m = p.match(/^\[([^\]]+)\]\((https?:[^)]+)\)$/))) el.appendChild(h('a', { href: m[2], target: '_blank', rel: 'noopener noreferrer' }, m[1]));
        else if (/^https?:\/\//.test(p)) el.appendChild(h('a', { href: p, target: '_blank', rel: 'noopener noreferrer' }, p));
        else el.appendChild(document.createTextNode(p));
      });
      return el;
    }
    var lines = String(md).split('\n'), i = 0, lists = [];
    while (i < lines.length) {
      var line = lines[i], m;
      if (/^```/.test(line)) { var code = []; i++; while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++]); i++; root.appendChild(h('pre', h('code', code.join('\n')))); lists = []; continue; }
      if (/^\s*\|.*\|\s*$/.test(line)) {
        var tr = [];
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) tr.push(lines[i].trim().slice(1, -1).split('|')); i++; }
        root.appendChild(h('div.tbl-wrap', { tabindex: '0', role: 'region', 'aria-label': '日誌表格' }, h('table.tbl.static', h('thead', h('tr', tr[0].map(function (c) { return inline(h('th'), c.trim()); }))), h('tbody', tr.slice(1).map(function (r) { return h('tr', r.map(function (c) { return inline(h('td'), c.trim()); })); })))));
        lists = []; continue;
      }
      if ((m = line.match(/^(#{1,6})\s+(.*)/))) { root.appendChild(inline(h('h' + Math.min(6, m[1].length + 2)), m[2])); lists = []; }
      else if ((m = line.match(/^(\s*)([-*]|\d+\.)\s+(.*)/))) {
        var depth = Math.floor(m[1].length / 2), tag = /\d/.test(m[2]) ? 'ol' : 'ul';
        lists.length = Math.min(lists.length, depth + 1);
        while (lists.length < depth + 1) { var nl = h(tag); var parent = lists.length ? (lists[lists.length - 1].lastChild || lists[lists.length - 1]) : root; parent.appendChild(nl); lists.push(nl); }
        lists[lists.length - 1].appendChild(inline(h('li'), m[3]));
      } else if (!line.trim()) lists = [];
      else if (/^>/.test(line)) root.appendChild(inline(h('blockquote'), line.replace(/^>\s?/, '')));
      else if (/^---+$/.test(line)) root.appendChild(h('div.gap'));
      else root.appendChild(inline(h('p'), line));
      i++;
    }
    return root;
  }
  var journalTried = false;
  function loadJournal(done) {
    if (window.JOURNAL != null || journalTried) { done(); return; }
    journalTried = true;
    var s = document.createElement('script');
    s.src = 'journal/all.js';
    s.onload = done; s.onerror = done;
    document.head.appendChild(s);
  }
  var STATUS = { done: ['已有', 'ok'], partial: ['部分', 'warn'], missing: ['缺', 'danger'] };
  function renderBelow() {
    var box = els.belowBody; if (!box) return;
    clear(box);
    if (belowTab === 'spec') {
      allIds().forEach(function (id) {
        var m = mods[id], sp = m && m.spec;
        var sec = h('section.spec', h('h3', icon(meta(id).icon, 18), meta(id).title));
        if (!m) sec.appendChild(h('p.muted', failed[id] ? '此模組載入失敗' : '此模組尚未載入'));
        else if (!sp) sec.appendChild(h('p.muted', '沒有提供提案摘要'));
        else safe(id + '.spec', function () {
          if (sp.summary) sec.appendChild(h('p.spec-sum', sp.summary));
          (sp.decisions || []).forEach(function (d) {
            sec.appendChild(h('div.decision', h('h4', d.title),
              d.options ? h('ul', d.options.map(function (op) { var name = typeof op === 'string' ? op : op.name; var chosen = d.choice === name; return h('li', { dataset: { chosen: chosen ? '1' : '' } }, chosen ? icon('check', 14) : null, h('strong', name), typeof op === 'object' && op.note ? h('span', '　' + op.note) : null); })) : null,
              d.choice ? h('p', h('span.eyebrow', '決定　'), d.choice) : null, d.why ? h('p.muted', d.why) : null));
          });
        });
        box.appendChild(sec);
      });
    } else if (belowTab === 'cov') {
      allIds().forEach(function (id) {
        var m = mods[id];
        var cov = m ? safe(id + '.coverage', function () { return typeof m.coverage === 'function' ? m.coverage() : m.coverage; }, []) : null;
        var head = h('h3', icon(meta(id).icon, 18), meta(id).title);
        var sec = h('section.spec', head);
        if (!cov || !cov.length) sec.appendChild(h('p.muted', m ? '沒有提供對照' : '此模組尚未載入'));
        else {
          var n = { done: 0, partial: 0, missing: 0 };
          cov.forEach(function (c) { n[c.status] = (n[c.status] || 0) + 1; });
          Object.keys(STATUS).forEach(function (k) { head.appendChild(chip(STATUS[k][0] + ' ' + (n[k] || 0), STATUS[k][1])); });
          sec.appendChild(table({ id: 'cov-' + id, caption: meta(id).title + '功能與資料對照', rows: cov, rowKey: function (r) { return id + '-' + cov.indexOf(r); }, flipPrefix: 'cov', columns: [
            { key: 'old', label: '現有功能或資料' }, { key: 'where', label: '新介面位置' },
            { key: 'status', label: '狀態', type: 'select', width: 90, options: Object.keys(STATUS).map(function (k) { return { value: k, label: STATUS[k][0], tone: STATUS[k][1] }; }) },
            { key: 'note', label: '備註' }
          ] }));
        }
        box.appendChild(sec);
      });
    } else {
      box.appendChild(h('p.muted', '讀取中'));
      loadJournal(function () {
        if (belowTab !== 'journal') return;
        clear(box);
        if (typeof window.JOURNAL !== 'string') box.appendChild(empty('設計日誌尚未彙整（journal/all.js 不存在）'));
        else box.appendChild(mdToDom(window.JOURNAL));
      });
    }
  }

  /* ---- 啟動 ---- */
  function boot() {
    if (booted) return;
    var $ = function (id) { return document.getElementById(id); };
    els = { app: $('app'), rail: $('rail'), railMods: $('rail-mods'), left: $('left'), leftTitle: $('left-title'), leftBody: $('left-body'), center: $('center'), path: $('path'), actions: $('actions'), views: $('views'), under: $('under'), main: $('main'), zoomHost: $('zoom-host'), right: $('right'), rightTabs: $('right-tabs'), rightBody: $('right-body'), belowBody: $('below-body'), belowTabs: $('below-tabs'), toggle_left: $('toggle-left'), toggle_right: $('toggle-right') };
    CORE.forEach(function (id) { if (!mods[id] && !absent[id]) loaded(id); });
    setTheme(store.get('theme', 'glow')); setDensity(store.get('density', 'cozy'));
    $('toggle-left').appendChild(icon('panel-left', 18));
    $('toggle-right').appendChild(icon('panel-right', 18));
    $('toggle-left').addEventListener('click', function () { togglePanel('left'); });
    $('toggle-right').addEventListener('click', function () { togglePanel('right'); });
    [['rail-create', 'plus', '建立', createMenu], ['rail-search', 'search', '搜尋', function () { palette(); }], ['rail-account', 'circle-user', '帳號', accountMenu]].forEach(function (b) {
      var el = $(b[0]);
      el.appendChild(h('span.rail-i', icon(b[1], 20))); el.appendChild(h('span', b[2]));
      el.addEventListener('click', guard(function () { b[3](el); }));
    });
    roving(els.views, '[role=tab]', { activate: true });
    roving(els.rightTabs, '[role=tab]', { activate: true });
    booted = true;

    var hash = location.hash.slice(1).split('/').map(function (x) { try { return decodeURIComponent(x); } catch (e) { return ''; } });
    var start = hash[0] && (mods[hash[0]] || CORE.indexOf(hash[0]) >= 0) ? hash[0] : store.get('last', 'journal');
    if (!mods[start] && CORE.indexOf(start) < 0) start = 'journal';
    cur = start;
    if (hash[0] === start) { if (hash[1]) state(start).node = hash[1]; if (hash[2]) state(start).view = hash[2]; }

    var bt = tabs([{ id: 'spec', label: '提案說明' }, { id: 'cov', label: '功能與資料對照' }, { id: 'journal', label: '設計日誌' }], belowTab, function (id) { belowTab = id; renderBelow(); }, '舞台下方');
    els.belowTabs.appendChild(bt);

    window.addEventListener('keydown', guard(function (e) {
      var mod = e.metaKey || e.ctrlKey;
      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); palette(); return; }
      if (document.querySelector('dialog[open]')) return;
      if (mod && e.code === 'BracketLeft') { e.preventDefault(); togglePanel('left'); return; }
      if (mod && e.code === 'BracketRight') { e.preventDefault(); togglePanel('right'); return; }
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[popover]:popover-open.menu')) {
        if (zoomStack.length) { e.preventDefault(); closeZoom(); }
        else if (els.app.dataset.drawerleft || els.app.dataset.drawerright) closeDrawers();
      }
      var m = mods[cur];
      if (m && m.keys && !e.defaultPrevented && !(e.target.matches && e.target.matches('input, textarea, select, [contenteditable], [contenteditable] *'))) m.keys(e, curCtx());
    }));
    $('scrim').addEventListener('click', closeDrawers);
    var lastW = 0;
    new ResizeObserver(function () { if (els.app.clientWidth !== lastW) { lastW = els.app.clientWidth; applyPanels(); } }).observe(els.app);
    listeners.change.push(function () { renderRight(false, true); });
    renderAll();
    if (!mods[cur]) applyPanels();
  }

  window.UI = {
    S: S, h: h, clear: clear, icon: icon, uid: uid, date: date, fmt: fmt,
    person: person, avatar: avatar, chip: chip, btn: btn, empty: empty, section: section, stats: stats, progress: progress, seg: seg, tabs: tabs,
    table: table, list: list, board: board, calendar: calendar, timeline: timeline, tree: tree,
    detail: detail, activity: activity, editor: editor, parseTSV: parseTSV, markdown: mdToDom,
    float: float, dialog: dialog, zoom: zoom, closeZoom: closeZoom, inspect: inspect, select: select, quickLook: quickLook,
    confirm: confirmDialog, ask: ask, form: form, menu: menu, toast: toast, palette: palette, addCommand: addCommand,
    mutate: mutate, log: log, comment: comment, on: function (ev, f) { (listeners[ev] = listeners[ev] || []).push(f); },
    record: registerRecord, find: findRecord, label: recordLabel, ref: ref, open: open,
    flip: flip, enter: enter, growFrom: growFrom, roving: roving, canMove: canMove,
    register: register, loaded: loaded, missing: missing, boot: boot,
    go: go, refresh: refresh, togglePanel: togglePanel, setView: setView,
    ctx: function () { return curCtx(); }, store: store,
    modules: function () { return order(); }, errors: function () { return Object.assign({}, failed); }
  };
})();
