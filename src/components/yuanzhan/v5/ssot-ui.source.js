/* ==================================================================
   SSOT 共用元件（PLN-077 · docx 第 7 章 · 新版介面第 1 輪）

   之後每一張主表（營運總表 O-01、專案總表 P-01、詢問與回覆 S-01、財務節奏 F-01）
   共用的四個零件。都是「回傳 HTML 字串」的純畫面函式，狀態放在呼叫端（S.xxx），
   寫入一律由呼叫端在 commit() 裡做 —— 這裡不碰資料規則。

     ssotTable(cfg)                 型別化表格：分組列、選取列、J／K／方向鍵、Enter 開檢查器
     ssotStatusPop(anchor, cfg)     就地狀態浮層：選項依類型不同、數字鍵直選、可附原因
     ssotFilters(cfg)               篩選列：快速篩選籤＋下拉篩選＋搜尋
     ssotNotes(target, opts)        右側備註串：人／AI 兩種、AI 附來源與「套用／不要」、@ 提及

   備註串沿用既有留言（DB.objectComments ↔ OperatingComment），不另開表：
     { parent, w, x, ts, day,
       aiNote?: true,                       只有伺服器端 AI 流程寫得進來（applyComment 會擋）
       source?: { kind, ref, day, line },   kind: journal | interview | task
       aiRef?, verdict?: applied|dismissed  人對某則 AI 備註的回應，寫成自己的一則備註 }

   注意：這個檔案的樣板一律用 bind() 綁事件，不寫 on*="…" 屬性 ——
   產生器會把屬性字串編成「呼叫這個值」，傳函式進去就會壞（SSOT-15 的教訓）。
   ================================================================== */

const SSOT = {
  /** 每張表最後一次畫出來的設定與列順序：鍵盤移動要用。 */
  tables: {},
  /** 浮層目前的設定。 */
  pop: null,
  /** 備註串篩選：all | human | ai */
  noteFilter: 'all',
  /** 備註串 @ 提及的候選目前選到第幾個。 */
  mentionAt: 0,
  /** 正在改寫的 AI 備註（第 31 輪）。 */
  rewrite: ''
};

const SSOT_TONES = { pri: 1, ok: 1, warn: 1, danger: 1, info: 1, muted: 1 };
const ssotTone = t => (SSOT_TONES[t] ? t : 'muted');
const ssotMd = d => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? Number(d.slice(5, 7)) + '/' + d.slice(8, 10) : '');

/* ------------------------------------------------------------------ */
/* 型別化表格                                                          */
/* ------------------------------------------------------------------ */

/** 單一格的內容。欄位型別：text | person | status | date | money | tags | note。 */
function ssotCell(col, row, tableId) {
  const v = col.get ? col.get(row) : row[col.k];
  const t = col.type || 'text';
  if (t === 'text') {
    const sub = col.sub ? col.sub(row) : '';
    const lock = col.lock ? col.lock(row) : '';
    return `<div class="ssot-c-t"><span class="ssot-t1">${esc(v == null ? '' : String(v))}${
      lock ? `<span class="ssot-lock" title="${esc(lock)}">${svg('lock', 11)} ${esc(lock)}</span>` : ''
    }</span>${sub ? `<span class="ssot-t2">${esc(sub)}</span>` : ''}</div>`;
  }
  if (t === 'person') {
    const ids = (Array.isArray(v) ? v : v ? [v] : []).filter(Boolean);
    if (!ids.length) return '<span class="ssot-dim">—</span>';
    const avs = ids.map(k => (typeof av === 'function' ? av(k) : '')).join('');
    const nm = ids.length === 1 ? esc(person(ids[0])) : ids.length === 2 ? '兩人' : ids.length + ' 人';
    return `<span class="ssot-who"><span class="ssot-avs">${avs}</span>${nm}</span>`;
  }
  // html：呼叫端自己組好的格子（例如列首的完成勾選、可就地改的重要度），內容由呼叫端負責跳脫。
  if (t === 'html') return v == null ? '' : String(v);
  if (t === 'icon') {
    const x = v || {};
    return `<span class="ssot-ic">${x.ic ? svg(x.ic, 13) : ''}${esc(x.label || '')}</span>`;
  }
  if (t === 'status') {
    const s = v || { label: '—', tone: 'muted' };
    const pop = col.pop ? col.pop(row) : null;
    const chip = `<span class="ssot-st ${ssotTone(s.tone)}">${esc(s.label)}</span>`;
    if (!pop) return chip;
    // pop.open：這一類的狀態有自己的浮層（例如審核任務的送審／通過），交給它開。
    return `<button class="ssot-stb" type="button" aria-haspopup="listbox" aria-label="改狀態：${esc(s.label)}" ${bind(
      'click',
      (event, element) => {
        event.stopPropagation();
        if (typeof pop.open === 'function') pop.open(element);
        else ssotStatusPop(element, pop);
      }
    )}>${chip}${svg('chevronDown', 12)}</button>`;
  }
  if (t === 'date') {
    if (!v) return '<span class="ssot-dim">—</span>';
    const tone = col.tone ? col.tone(row) : '';
    return `<span class="ssot-date ${tone ? ssotTone(tone) : ''}">${esc(/^\d{4}-/.test(v) ? ssotMd(v) : String(v))}</span>`;
  }
  if (t === 'money') {
    const n = Number(v);
    if (v == null || v === '' || !isFinite(n)) return '<span class="ssot-dim">—</span>';
    return `<span class="ssot-money ${n < 0 ? 'danger' : ''}">${n < 0 ? '-' : ''}${Math.abs(Math.round(n)).toLocaleString('en-US')}</span>`;
  }
  if (t === 'tags') {
    const list = (Array.isArray(v) ? v : v ? [v] : []).filter(Boolean);
    return list.map(x => (typeof x === 'object' ? `<span class="ssot-tag ${ssotTone(x.tone)}">${esc(x.label)}</span>` : `<span class="ssot-tag">${esc(x)}</span>`)).join('');
  }
  if (t === 'note') {
    const n = v || {};
    if (!n.text) return `<span class="ssot-note-add">${svg('plus', 12)} 備註</span>`;
    return `<span class="ssot-note ${n.ai ? 'ai' : ''}" title="${esc(n.full || n.text)}">${svg(n.ai ? 'sparkles' : 'stickyNote', 12)}<span class="ssot-note-x">${esc(n.text)}</span></span>${
      n.count ? `<span class="ssot-note-n">${svg('message', 12)}${n.count}</span>` : ''
    }`;
  }
  return esc(v == null ? '' : String(v));
}

/**
 * cfg: { id, cols, rows, groups, selected, onRow, keyNav=true, compact, empty, label, pick }
 *   pick:   { has(key), toggle(key), all(keys, on) } —— 有給就在最前面多一欄勾選（多選批次改）。
 *   cols:   [{ k, label, type, w, get(row), sub(row), lock(row), tone(row), pop(row), opt }]
 *           opt:true 的欄在 compact（檢查器開著）時收起來。
 *   rows:   [{ key, group?, ... }]
 *   groups: [{ k, label }]，依這個順序分組；沒有就是一張平的表。
 *   onRow(row, { open, via })：點列／Enter 是 open:true；J／K／方向鍵是 open:false。
 *   after(row, span)：這一列下面要接的 HTML（例如列內展開的小表）；回傳空字串就沒有。
 *   sort:   { k, dir:'asc'|'desc', onSort(k) } —— 有給就把 sort:true 的欄位表頭變成排序按鈕。
 *   每個 th／td 帶 data-col＝欄位 k，窄螢幕可以用 CSS 收欄。
 *
 *   欄寬規則（工具輪：表格欄寬統一，見下方 ssotFit）：
 *     primary:true    主要欄：最小寬度預設 SSOT_FIT.primary（160px），永遠不收起，橫捲時固定在左側。
 *                     沒有任何欄標 primary 時，自動挑第一個沒有固定寬度的 text 欄（再退而求其次：
 *                     第一個沒有固定寬度的 text／html／note／tags 欄）—— 舊呼叫端不必改。
 *     minWidth:N      這一欄的最小寬度（px）；沒寫就依型別給預設（數字、日期、狀態較小）。
 *     optional／opt   容器（不是視窗）放不下時先收起這一欄；priority:N 也算可收，數字小的先收。
 *   容器變窄：先收可收的欄 → 還放不下就在表格框內橫捲，主要欄固定在左側；被截斷的格子自動帶 title。
 */
function ssotTable(cfg) {
  const id = cfg.id || 'ssot';
  const cols = (cfg.cols || []).filter(c => !(cfg.compact && c.opt));
  const fit = ssotFitMeta(cols, !!cfg.pick);
  const rows = cfg.rows || [];
  const groups = cfg.groups && cfg.groups.length ? cfg.groups : null;
  const ordered = [];
  const sections = groups
    ? groups.map(g => ({ g, rows: rows.filter(r => r.group === g.k) })).filter(s => s.rows.length)
    : [{ g: null, rows }];
  sections.forEach(s => s.rows.forEach(r => ordered.push(r)));
  SSOT.tables[id] = { ...cfg, order: ordered.map(r => r.key), byKey: new Map(ordered.map(r => [r.key, r])) };

  const pick = cfg.pick || null;
  const allKeys = ordered.map(r => r.key);
  const allOn = !!pick && allKeys.length > 0 && allKeys.every(k => pick.has(k));
  const pickHead = pick
    ? `<th class="ssot-h-pick"${fit.pickStk}><input type="checkbox" class="ssot-pick" aria-label="全選" ${allOn ? 'checked' : ''} ${bind('click', (event, element) => {
        event.stopPropagation();
        pick.all(allKeys, element.checked);
      })}></th>`
    : '';
  const pickCell = r =>
    pick
      ? `<td class="ssot-d-pick"${fit.pickStk}><input type="checkbox" class="ssot-pick" aria-label="選取：${esc(String(r.title || r.key))}" ${pick.has(r.key) ? 'checked' : ''} ${bind('click', (event, element) => {
          event.stopPropagation();
          pick.toggle(r.key, element.checked);
        })}></td>`
      : '';
  const span = cols.length + (pick ? 1 : 0);
  const sort = cfg.sort || null;
  const headLabel = c => {
    if (!sort || !c.sort) return esc(c.label || '');
    const on = sort.k === c.k;
    return `<button class="ssot-sort${on ? ' on' : ''}" type="button" aria-label="依${esc(c.label || '')}排序" ${bind('click', () => sort.onSort && sort.onSort(c.k))}>${esc(c.label || '')}${
      on ? svg(sort.dir === 'asc' ? 'chevronUp' : 'chevronDown', 11) : ''
    }</button>`;
  };
  const head = `<thead><tr>${pickHead}${cols.map((c, i) => `<th class="ssot-h-${esc(c.type || 'text')}" data-col="${esc(c.k || '')}"${c.w ? ` style="width:${esc(String(c.w))}"` : ''}${fit.th[i]}${
    sort && sort.k === c.k ? ` aria-sort="${sort.dir === 'asc' ? 'ascending' : 'descending'}"` : ''
  }>${headLabel(c)}</th>`).join('')}</tr></thead>`;
  const rowHtml = r => `<tr class="ssot-r${r.key === cfg.selected ? ' on' : ''}${pick && pick.has(r.key) ? ' picked' : ''}" data-ssot-key="${esc(r.key)}" aria-selected="${r.key === cfg.selected}" ${bind(
    'click',
    (event, element) => ssotRowActivate(id, r.key, { open: true, via: 'click' }, element)
  )}>${pickCell(r)}${cols.map((c, i) => `<td class="ssot-d-${esc(c.type || 'text')}" data-col="${esc(c.k || '')}"${fit.td[i]}>${ssotCell(c, r, id)}</td>`).join('')}</tr>${
    cfg.after ? cfg.after(r, span) || '' : ''
  }`;
  const body = sections
    .map(
      s =>
        (s.g ? `<tr class="ssot-g"><td colspan="${span}"><span>${esc(s.g.label)}</span><em>${s.rows.length}</em></td></tr>` : '') +
        s.rows.map(rowHtml).join('')
    )
    .join('');
  const empty = rows.length ? '' : `<div class="ssot-empty">${esc(cfg.empty || '沒有符合篩選的項目')}</div>`;
  const keys = cfg.keyNav === false ? '' : bind('keydown', (event, element) => ssotTableKey(id, event, element));
  return `<div class="ssot-tbl-wrap${cfg.compact ? ' compact' : ''}" data-ssot-fit><table class="ssot-tbl" data-ssot-tbl="${esc(id)}" tabindex="0" role="grid" aria-label="${esc(cfg.label || '表格')}" ${keys}>${head}<tbody>${body}</tbody></table>${empty}<div class="ssot-fit-probe" aria-hidden="true"></div></div>`;
}

/* ------------------------------------------------------------------ */
/* 欄寬規則（工具輪：第 7、10、11、14 輪各修一次的「主要欄被擠成 0」統一收在這裡）   */
/* ------------------------------------------------------------------ */

/** 各型別欄位的預設最小寬度（px）。主要欄另計（adopted：模組自己組的表的主要欄）；有固定寬度 w 的欄取兩者較小值。 */
const SSOT_FIT = { primary: 160, adopted: 140, content: 120, text: 100, note: 120, html: 64, tags: 72, person: 72, status: 72, icon: 64, money: 72, date: 56, pick: 34, stick: 4 };
const ssotPx = w => (typeof w === 'number' ? w : /^\s*\d+(\.\d+)?px\s*$/.test(String(w || '')) ? parseFloat(w) : 0);

/** 依欄位宣告算出每一欄的最小寬度、主要欄、可收順序，以及 th／td 要帶的屬性字串。 */
function ssotFitMeta(cols, hasPick) {
  const flex = c => !c.w && !c.opt && !c.optional;
  let p = cols.findIndex(c => c.primary);
  if (p < 0) p = cols.findIndex(c => (c.type || 'text') === 'text' && flex(c));
  if (p < 0) p = cols.findIndex(c => /^(text|html|note|tags)$/.test(c.type || 'text') && flex(c));
  if (p < 0) p = cols.findIndex(c => (c.type || 'text') === 'text' && !c.opt && !c.optional);
  const off = hasPick ? 1 : 0;
  // 主要欄左邊的欄（含勾選欄）一起固定，最多 SSOT_FIT.stick 欄；再多就不固定，只橫捲。
  const stick = p >= 0 && p + off < SSOT_FIT.stick;
  const min = cols.map((c, i) => {
    const own = Number(c.minWidth);
    if (own > 0) return Math.round(own);
    if (i === p) return SSOT_FIT.primary;
    // 沒有固定寬度的內容欄（文字、html、備註、標籤）也是內容，保底 SSOT_FIT.content
    if (!c.w && /^(text|html|note|tags)$/.test(c.type || 'text')) return Math.max(SSOT_FIT.content, SSOT_FIT[c.type || 'text'] || 0);
    const d = SSOT_FIT[c.type || 'text'] || SSOT_FIT.html;
    const w = ssotPx(c.w);
    return w ? Math.min(w, d) : d;
  });
  const th = cols.map((c, i) => {
    let a = ` data-min="${min[i]}"`;
    if (i === p) a += ' data-primary';
    else if (c.opt || c.optional || typeof c.priority === 'number') a += ` data-hide="${typeof c.priority === 'number' ? Number(c.priority) : 0}"`;
    if (stick && i <= p) a += ` data-stk="${i + off}"`;
    return a;
  });
  const td = cols.map((c, i) => (i === p ? ' data-primary' : '') + (stick && i <= p ? ` data-stk="${i + off}"` : ''));
  return { p, min, th, td, pickStk: stick && hasPick ? ' data-stk="0"' : '' };
}

/** 表頭那一列以外、格數跟表頭一樣的列（分組列、列內展開列不算）。 */
const ssotFitRows = tbl => [...tbl.querySelectorAll(':scope > tbody > tr')].filter(tr => tr.cells.length === tbl.tHead.rows[0].cells.length);

/** 不是 ssotTable 畫的表（各模組自己組的 <table class="ssot-tbl">）：補上主要欄與固定欄標記。
 *  主要欄＝第一個沒有固定寬度、不是數字欄、表頭有字、也不是序號／日期／金額／狀態這類短欄的欄。 */
const SSOT_FIT_META = /^(#|列|No\.?|日期|時間|期限|到期|金額|含稅|未稅|狀態|結果|方向|號碼|型別|類別|種類|進度)$/;
function ssotFitAdopt(tbl) {
  const ths = [...tbl.tHead.rows[0].cells];
  const cols = tbl.querySelector(':scope > colgroup') ? [...tbl.querySelectorAll(':scope > colgroup > col')] : [];
  const fixed = (th, i) => /width/.test(th.getAttribute('style') || '') || (cols[i] && /width/.test(cols[i].getAttribute('style') || ''));
  const meta = th => th.classList.contains('num') || !(th.textContent || '').trim() || SSOT_FIT_META.test((th.textContent || '').trim());
  // 內容欄：沒有固定寬度、不是序號／日期／金額這類短欄。每一欄都要保底（不只主要欄），
  // 不然像日誌回顧那種「每個人一欄」的表，主要欄以外的人欄會被擠到卡片只剩一兩個字。
  // 格子裡真的有一段字（最長 ≥ 8 字）才算內容欄：「建立 9/12」「代收付」這類短欄不保底
  const rows = ssotFitRows(tbl).slice(0, 30);
  const long = i => rows.some(tr => tr.cells[i] && (tr.cells[i].textContent || '').replace(/\s+/g, ' ').trim().length >= 8);
  const flex = ths.map((th, i) => !meta(th) && !fixed(th, i) && (th.colSpan || 1) === 1 && long(i));
  let p = ths.findIndex((th, i) => !meta(th) && !fixed(th, i) && (th.colSpan || 1) === 1);
  if (p < 0) p = ths.findIndex(th => !meta(th));
  tbl.setAttribute('data-ssot-adopted', '');
  if (p < 0) return;
  ths[p].setAttribute('data-primary', '');
  // 模組自己組的表欄寬已經各自排過（colgroup、固定寬度），保底給小一點，避免原本放得下的表變成要橫捲；
  // 模組在 th 上自己寫了 data-min 就照它的。
  ths.forEach((th, i) => {
    if ((i === p || flex[i]) && !th.hasAttribute('data-min')) th.setAttribute('data-min', String(i === p ? SSOT_FIT.adopted : SSOT_FIT.content));
  });
  if (ths.slice(0, p + 1).some(th => (th.colSpan || 1) !== 1) || p >= SSOT_FIT.stick) return;
  for (let i = 0; i <= p; i++) ths[i].setAttribute('data-stk', String(i));
  ssotFitRows(tbl).forEach(tr => {
    for (let i = 0; i <= p; i++) tr.cells[i].setAttribute('data-stk', String(i));
    tr.cells[p].setAttribute('data-primary', '');
  });
}

/** 一張表依「它的容器」寬度排欄：先收可收的欄，還放不下就框內橫捲、主要欄固定在左側。 */
function ssotFit(wrap) {
  const tbl = wrap.querySelector(':scope > table.ssot-tbl');
  if (!tbl || !tbl.tHead || !tbl.tHead.rows.length) return;
  const avail = wrap.clientWidth;
  if (!avail) return; // 看不到（隱藏的分頁）就先不排，出現時 ResizeObserver 會再叫一次
  if (!tbl.hasAttribute('data-ssot-tbl') && !tbl.hasAttribute('data-ssot-adopted')) ssotFitAdopt(tbl);
  const ths = [...tbl.tHead.rows[0].cells];
  // 最小寬度記在 data-min（th 的 style 只留呼叫端給的 width，表頭 HTML 跟以前一樣），這裡才補上
  ths.forEach(th => {
    const m = th.getAttribute('data-min');
    if (m && th.style.minWidth !== m + 'px') th.style.minWidth = m + 'px';
  });
  const pth = ths.find(th => th.hasAttribute('data-primary'));
  const pmin = pth ? Number(pth.getAttribute('data-min')) || SSOT_FIT.primary : 0;
  const cells = k => tbl.querySelectorAll(`:scope > thead > tr > [data-col="${CSS.escape(k)}"], :scope > tbody > tr > [data-col="${CSS.escape(k)}"]`);
  // 1. 回到原狀再量（ssot-fitted：全域外殼給所有表的 600px 保底改由這裡的規則接手，見 ssot-ui.css）
  wrap.classList.add('ssot-fitted');
  tbl.querySelectorAll(':scope > thead > tr > .ssot-xh, :scope > tbody > tr > .ssot-xh').forEach(el => el.classList.remove('ssot-xh'));
  tbl.style.minWidth = '';
  wrap.classList.remove('ssot-scroll');
  const shown = th => th.getClientRects().length > 0;
  const pw = () => (pth && shown(pth) ? pth.getBoundingClientRect().width : Infinity);
  // 每一個看得到、有 data-min 的欄都要到最小寬度（主要欄也在裡面）；回傳差最多的那一欄差多少
  const mins = ths.filter(th => th.hasAttribute('data-min')).map(th => ({ th, min: Number(th.getAttribute('data-min')) || 0 }));
  const short = () => mins.reduce((d, x) => (shown(x.th) ? Math.max(d, x.min - x.th.getBoundingClientRect().width) : d), pth && shown(pth) ? pmin - pw() : 0);
  const fits = () => tbl.getBoundingClientRect().width <= wrap.clientWidth + 1 && short() <= 1;
  // 2. 先收可收的欄：數字小的先收，同級從右邊收
  if (!fits()) {
    const order = ths
      .map((th, i) => ({ th, i, rank: Number(th.getAttribute('data-hide')) }))
      .filter(x => x.th.hasAttribute('data-hide') && x.th.dataset.col && shown(x.th))
      .sort((a, b) => a.rank - b.rank || b.i - a.i);
    for (const x of order) {
      cells(x.th.dataset.col).forEach(el => el.classList.add('ssot-xh'));
      if (fits()) break;
    }
  }
  // 3. 還放不下：主要欄撐到最小寬度，整張表在框內橫捲，主要欄（與它左邊的欄）固定在左側
  if (!fits()) {
    // 加寬的部分會分給所有沒定寬的欄，主要欄只拿到一份：差多少補多少、還不夠就加倍
    for (let n = 0, k = 1; n < 6 && short() > 1; n++, k *= 2) tbl.style.minWidth = Math.ceil(tbl.getBoundingClientRect().width + short() * k) + 'px';
    if (tbl.getBoundingClientRect().width > wrap.clientWidth + 1) {
      wrap.classList.add('ssot-scroll');
      const stk = ths.filter(th => th.hasAttribute('data-stk') && shown(th));
      const span = stk.reduce((sum, th) => sum + th.getBoundingClientRect().width, 0);
      // 固定欄超過框寬六成就不固定，不然剩下的欄沒有地方捲
      wrap.classList.toggle('ssot-stk-off', span > wrap.clientWidth * 0.6);
      let left = 0;
      stk.forEach(th => {
        wrap.style.setProperty('--ssot-l' + th.getAttribute('data-stk'), left + 'px');
        left += th.getBoundingClientRect().width;
      });
      if (!wrap.style.getPropertyValue('--ssot-stk-bg')) {
        // 固定欄要有底色蓋住捲過去的格子：沿用表格所在面板的不透明底色（token 算出來的值，不寫死）；
        // 一路上都是半透明（毛玻璃）就用 CSS 的 --surface 退路。
        let el = wrap;
        let bg = '';
        while (el && !bg) {
          const c = getComputedStyle(el).backgroundColor;
          if (/^rgb\(/.test(c) || /^rgba\([^)]*,\s*1\)$/.test(c)) bg = c;
          el = el.parentElement || (el.getRootNode && el.getRootNode().host) || null;
        }
        if (bg) wrap.style.setProperty('--ssot-stk-bg', bg);
      }
    }
  }
  ssotFitTitles(tbl);
}

/** 被截斷的格子帶 title（滑過看全文）；不再被截斷時拿掉自己加的 title。 */
function ssotFitTitles(tbl) {
  ssotFitRows(tbl).forEach(tr => {
    for (const td of tr.cells) {
      if (td.classList.contains('ssot-xh') || td.classList.contains('ssot-d-pick')) continue;
      const auto = td.hasAttribute('data-ssot-autotitle');
      if (td.hasAttribute('title') && !auto) continue;
      let cut = td.scrollWidth > td.clientWidth + 1;
      if (!cut) {
        const kids = td.querySelectorAll('*');
        if (kids.length <= 16) for (const el of kids) if (el.clientWidth && el.scrollWidth > el.clientWidth + 1 && !el.hasAttribute('title')) { cut = true; break; }
      }
      const text = cut ? (td.textContent || '').replace(/\s+/g, ' ').trim() : '';
      if (text) {
        td.setAttribute('title', text);
        td.setAttribute('data-ssot-autotitle', '');
      } else if (auto) {
        td.removeAttribute('title');
        td.removeAttribute('data-ssot-autotitle');
      }
    }
  });
}

/** 每張表的外框都交給 ResizeObserver：量的是容器寬度，不是視窗寬度。
 *  新畫出來的表（重畫、換分頁）由 MutationObserver 接上；沒有 ResizeObserver（jsdom）就只靠 th 的最小寬度。 */
const SSOT_FIT_SEEN = new WeakSet();
// 觀察的是外框裡一個高度 0 的探針（只跟外框寬度有關）：收欄會改變外框高度，直接觀察外框會觸發
// 「ResizeObserver loop」錯誤。ssotTable 畫的表自帶探針；模組自己組的表由這裡補一個。
const ssotFitRo = typeof ResizeObserver === 'function' ? new ResizeObserver(list => list.forEach(e => e.target.parentElement && ssotFit(e.target.parentElement))) : null;
function ssotFitScan(records) {
  if (!ssotFitRo) return;
  root.querySelectorAll('.ssot-tbl-wrap').forEach(w => {
    if (SSOT_FIT_SEEN.has(w)) return;
    SSOT_FIT_SEEN.add(w);
    let probe = w.querySelector(':scope > .ssot-fit-probe');
    if (!probe) {
      probe = doc.createElement('div');
      probe.className = 'ssot-fit-probe';
      probe.setAttribute('aria-hidden', 'true');
      w.appendChild(probe);
    }
    ssotFitRo.observe(probe);
  });
  // 同一個外框裡的表格內容換了（寬度沒變，ResizeObserver 不會叫）：重排那一張
  const again = new Set();
  (records || []).forEach(r => {
    const w = r.target && r.target.closest ? r.target.closest('.ssot-tbl-wrap') : null;
    if (w && SSOT_FIT_SEEN.has(w)) again.add(w);
  });
  again.forEach(ssotFit);
}
if (ssotFitRo) {
  const mo = new MutationObserver(ssotFitScan);
  mo.observe(root, { childList: true, subtree: true });
  controller.signal.addEventListener('abort', () => {
    mo.disconnect();
    ssotFitRo.disconnect();
  });
  ssotFitScan();
}

function ssotRowActivate(id, key, how, element) {
  const t = SSOT.tables[id];
  if (!t || !t.onRow) return;
  const row = t.byKey.get(key);
  if (!row) return;
  t.onRow(row, how);
  ssotRefocus(id, key);
}

/** 重畫之後把焦點與捲動放回同一張表的選取列，鍵盤可以接著按。 */
function ssotRefocus(id, key) {
  setTimeout(() => {
    const tbl = root.querySelector('[data-ssot-tbl="' + CSS.escape(id) + '"]');
    if (!tbl) return;
    try {
      tbl.focus({ preventScroll: true });
    } catch {
      /* 舊瀏覽器沒有 preventScroll */
    }
    const tr = tbl.querySelector('[data-ssot-key="' + CSS.escape(key) + '"]');
    if (tr && typeof tr.scrollIntoView === 'function') tr.scrollIntoView({ block: 'nearest' });
  }, 0);
}

function ssotTableKey(id, e) {
  const tag = (e.target && e.target.tagName) || '';
  if (/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(tag) || (e.target && e.target.isContentEditable)) return;
  if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
  const t = SSOT.tables[id];
  if (!t || !t.order.length) return;
  const at = t.order.indexOf(t.selected);
  const k = e.key;
  if (k === 'j' || k === 'J' || k === 'ArrowDown' || k === 'k' || k === 'K' || k === 'ArrowUp') {
    e.preventDefault();
    const down = k === 'j' || k === 'J' || k === 'ArrowDown';
    const next = at < 0 ? 0 : Math.max(0, Math.min(t.order.length - 1, at + (down ? 1 : -1)));
    ssotRowActivate(id, t.order[next], { open: false, via: 'key' });
    return;
  }
  if (k === 'Enter' && at >= 0) {
    e.preventDefault();
    ssotRowActivate(id, t.order[at], { open: true, via: 'key' });
    return;
  }
  if ((k === 'x' || k === 'X') && at >= 0 && t.pick) {
    e.preventDefault();
    t.pick.toggle(t.order[at], !t.pick.has(t.order[at]));
    ssotRefocus(id, t.order[at]);
  }
}

/* ------------------------------------------------------------------ */
/* 浮層（狀態、下拉篩選共用）                                           */
/* ------------------------------------------------------------------ */
root.insertAdjacentHTML(
  'beforeend',
  `<div class="ssot-pop-wrap" id="ssotPopWrap" ${bind('click', (event, element) => {
    if (event.target === element) ssotPopClose();
  })}><div class="ssot-pop" id="ssotPop" role="dialog" aria-modal="false" ${bind('keydown', (event, element) => ssotPopKey(event))}></div></div>`
);
getById('ssotPopWrap').inert = true;

function ssotPopClose() {
  const was = !!SSOT.pop;
  SSOT.pop = null;
  const w = getById('ssotPopWrap');
  if (!w) return;
  w.classList.remove('on');
  w.inert = true;
  if (was) ssotPopReturn();
}
/**
 * 浮層關掉（Esc、點外面、選好）後焦點回到打開它的地方（第 26 輪 V14）：
 * 錨點還在就回錨點；選完重畫、錨點換新了，就回同一張表的那一列（表格鍵盤接著用）。
 */
function ssotPopReturn() {
  const from = SSOT.popFrom;
  SSOT.popFrom = null;
  if (!from) return;
  setTimeout(() => {
    if (SSOT.pop) return;
    const a = shadow.activeElement;
    // 選項的動作自己把焦點放到別處（輸入框、別的浮層）：不搶回來
    if (a && a !== doc.body && !getById('ssotPopWrap')?.contains(a) && a.isConnected) return;
    // 從表格的某一列打開：回到那張表（選取列不變），J／K／Enter 接著用
    if (from.tbl && root.querySelector('[data-ssot-tbl="' + CSS.escape(from.tbl) + '"]')) {
      if (from.key) return ssotRefocus(from.tbl, from.key);
      return root.querySelector('[data-ssot-tbl="' + CSS.escape(from.tbl) + '"]').focus({ preventScroll: true });
    }
    if (from.el && from.el.isConnected && typeof from.el.focus === 'function') from.el.focus({ preventScroll: true });
  }, 0);
}

/**
 * cfg: { title, options:[{ v, label, tone, hint }], current, onPick(v, reason), reasonField }
 * reasonField:true 時下方有一格「原因（選填，會存成備註）」，選項連同原因一起交給 onPick。
 */
function ssotStatusPop(anchor, cfg) {
  if (!cfg || !cfg.options || !cfg.options.length) return;
  // 記住從哪裡打開的（第 26 輪 V14）：關掉後焦點回到那顆鈕，或同一張表的那一列
  const prevFocus = shadow.activeElement;
  const fromEl = anchor && anchor.focus ? (anchor.matches && anchor.matches('button, [tabindex], a, input, select, textarea') ? anchor : anchor.closest && anchor.closest('button, [tabindex]')) : null;
  const tr = anchor && anchor.closest ? anchor.closest('[data-ssot-key]') : null;
  const tbl = anchor && anchor.closest ? anchor.closest('[data-ssot-tbl]') : null;
  SSOT.popFrom = {
    el: fromEl || (prevFocus && prevFocus !== doc.body && !getById('ssotPopWrap')?.contains(prevFocus) ? prevFocus : null),
    tbl: tbl ? tbl.getAttribute('data-ssot-tbl') : '',
    key: tr ? tr.getAttribute('data-ssot-key') : ''
  };
  SSOT.pop = cfg;
  const w = getById('ssotPopWrap');
  const pop = getById('ssotPop');
  if (!w || !pop) return;
  const opt = (o, i) => `<button class="ssot-po${o.v === cfg.current ? ' on' : ''}" type="button" role="option" aria-selected="${o.v === cfg.current}" data-v="${esc(o.v)}" ${bind(
    'click',
    () => ssotPopPick(o.v)
  )}><span class="ssot-st ${ssotTone(o.tone)}">${esc(o.label)}</span>${o.hint ? `<em>${esc(o.hint)}</em>` : ''}<kbd>${i + 1}</kbd>${
    o.v === cfg.current ? svg('check', 13) : ''
  }</button>`;
  pop.innerHTML = `${cfg.title ? `<div class="ssot-pop-h">${esc(cfg.title)}</div>` : ''}<div class="ssot-pos" role="listbox">${cfg.options.map(opt).join('')}</div>${
    cfg.reasonField ? `<input class="ssot-pop-r" id="ssotPopReason" type="text" maxlength="200" placeholder="原因（選填，會存成備註）" aria-label="原因">` : ''
  }`;
  w.inert = false;
  w.classList.add('on');
  // 貼著錨點開；右邊或下面放不下就往回收。
  const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: 80, bottom: 120, top: 100 };
  const vw = window.innerWidth || 1200,
    vh = window.innerHeight || 800;
  const width = 260,
    height = pop.offsetHeight || 240;
  pop.style.left = Math.max(12, Math.min(r.left, vw - width - 12)) + 'px';
  pop.style.top = (r.bottom + 6 + height > vh - 12 ? Math.max(12, r.top - height - 6) : r.bottom + 6) + 'px';
  setTimeout(() => {
    const first = pop.querySelector('.ssot-po.on') || pop.querySelector('.ssot-po');
    if (first) first.focus();
  }, 0);
}

/**
 * 點選項：沒有原因欄就直接套用；有原因欄時先選起來、游標跳到原因，Enter 或再點一次才套用。
 * 數字鍵（direct）一律直接套用 —— 「1～4 直選」。
 */
function ssotPopPick(v, direct) {
  const cfg = SSOT.pop;
  if (!cfg) return;
  const input = getById('ssotPopReason');
  if (input && !direct && cfg.pending !== v) {
    cfg.pending = v;
    getById('ssotPop')
      .querySelectorAll('.ssot-po')
      .forEach(b => b.classList.toggle('pick', b.getAttribute('data-v') === v));
    input.focus();
    return;
  }
  const reason = input ? input.value.trim() : '';
  ssotPopClose();
  if (cfg.onPick) cfg.onPick(v, reason);
}

function ssotPopKey(e) {
  const cfg = SSOT.pop;
  if (!cfg) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    ssotPopClose();
    return;
  }
  const inReason = e.target && e.target.id === 'ssotPopReason';
  if (inReason) {
    // 注音／倉頡選字用的 Enter 不是送出。Enter 送出目前選中的（沒選就是原本的）選項。
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    if (cfg.pending != null) ssotPopPick(cfg.pending, true);
    return;
  }
  if (/^[1-9]$/.test(e.key)) {
    const o = cfg.options[Number(e.key) - 1];
    if (o) {
      e.preventDefault();
      ssotPopPick(o.v, true);
    }
    return;
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const list = [...getById('ssotPop').querySelectorAll('.ssot-po')];
    const at = list.indexOf(e.target);
    const next = list[Math.max(0, Math.min(list.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))];
    if (next) next.focus();
  }
}

/* ------------------------------------------------------------------ */
/* 篩選列                                                              */
/* ------------------------------------------------------------------ */

/**
 * cfg: { id, chips:[{ label, count, on, onClick }],
 *        drops:[{ label, value, valueLabel, options:[{ v, label, hint }], onPick(v) }],
 *        search:{ value, placeholder, onInput(q) } }
 * 已套用的下拉篩選變藍（.on）；快速篩選籤是單選或多選由呼叫端決定。
 */
function ssotFilters(cfg) {
  const id = cfg.id || 'ssotf';
  const chips = (cfg.chips || [])
    .map(
      c => `<button class="ssot-fc${c.on ? ' on' : ''}" type="button" aria-pressed="${!!c.on}" ${bind('click', () => c.onClick && c.onClick())}>${esc(c.label)}${
        c.count != null ? `<em>${esc(String(c.count))}</em>` : ''
      }</button>`
    )
    .join('');
  const drops = (cfg.drops || [])
    .map(
      d => `<button class="ssot-fd${d.value ? ' on' : ''}" type="button" aria-haspopup="listbox" ${bind('click', (event, element) =>
        ssotStatusPop(element, { title: d.label, options: d.options, current: d.value, onPick: v => d.onPick && d.onPick(v) })
      )}>${esc(d.label)}${d.value ? '：' + esc(d.valueLabel || String(d.value)) : ''}${svg('chevronDown', 12)}</button>`
    )
    .join('');
  const s = cfg.search;
  const search = s
    ? `<label class="ssot-fs">${svg('search', 13)}<input type="search" data-ssot-search="${esc(id)}" value="${esc(s.value || '')}" placeholder="${esc(
        s.placeholder || '搜尋'
      )}" aria-label="${esc(s.placeholder || '搜尋')}" ${bind('input', (event, element) => {
        if (event.isComposing) return;
        ssotSearchInput(id, element, s);
      })} ${bind('compositionend', (event, element) => ssotSearchInput(id, element, s))}></label>`
    : '';
  return `<div class="ssot-filters" role="toolbar" aria-label="篩選">${chips}${chips && drops ? '<span class="ssot-fsep"></span>' : ''}${drops}<span class="ssot-fsp"></span>${search}</div>`;
}

function ssotSearchInput(id, element, s) {
  const q = element.value;
  const caret = element.selectionStart;
  if (s.onInput) s.onInput(q);
  // 呼叫端通常會 render()：把焦點與游標放回新的那一格。
  setTimeout(() => {
    const el = root.querySelector('[data-ssot-search="' + CSS.escape(id) + '"]');
    if (!el || el === (shadow.activeElement || doc.activeElement)) return;
    el.focus();
    try {
      el.setSelectionRange(caret, caret);
    } catch {
      /* type=search 在少數瀏覽器不支援 setSelectionRange */
    }
  }, 0);
}

/* ------------------------------------------------------------------ */
/* 備註串（沿用 DB.objectComments）                                    */
/* ------------------------------------------------------------------ */
DB.objectComments = DB.objectComments || [];

const ssotNoteId = n => n.id || [n.parent, n.w, n.ts].join('|');
/** 變更紀錄（狀態、負責、日期改了什麼）也寫成一則人的備註，帶 kind:'change'（伺服器存在留言 meta）：
 *  串裡顯示成一行灰字，不算進「最新備註」與備註數。不靠文字開頭辨認，人寫的備註不會被誤認。 */
const ssotIsChange = n => !!n && !n.aiNote && n.kind === 'change';
const ssotNotesOf = parent => (DB.objectComments || []).filter(n => n && n.parent === parent);

/** 一則 AI 備註目前有沒有人回應過（套用／不要）；有的話回傳那一則人的備註。 */
function ssotVerdictOf(note) {
  const id = ssotNoteId(note);
  return (DB.objectComments || []).find(n => n && n.aiRef === id && !n.aiNote) || null;
}

/** 來源的一行說明：日誌 9/11 · 第 1 行／實況訪談 W37／任務 ISS-019。 */
function ssotSourceLabel(src) {
  if (!src || typeof src !== 'object') return '';
  const day = src.day ? ssotMd(src.day) : '';
  const line = src.line != null && src.line !== '' ? ' · 第 ' + src.line + ' 行' : '';
  if (src.kind === 'journal') return '日誌 ' + day + (src.ref ? ' · ' + (DB.people[src.ref] ? person(src.ref) : src.ref) : '') + line;
  if (src.kind === 'interview') return '實況訪談' + (src.ref ? ' ' + src.ref : '') + (day ? ' · ' + day : '');
  if (src.kind === 'task') return '任務 ' + (src.ref || '') + (day ? ' · ' + day : '');
  return '';
}

/** 點來源：日誌跳到那一天；任務開它的抽屜；訪談原文在之後的輪次接上。 */
function ssotOpenSource(src) {
  if (!src) return;
  if (src.kind === 'journal' && src.day) {
    if (typeof space !== 'undefined' && space !== 'team' && typeof switchSpace === 'function') switchSpace('team');
    S.jday = src.day;
    nav('journal', 0);
    return;
  }
  if (src.kind === 'task' && src.ref && typeof ISS === 'function' && ISS(src.ref)) return openDrawer('issue', src.ref);
  toast('來源：' + esc(ssotSourceLabel(src)));
}

/** 備註的時間順序：day＋ts（同一秒的序號 .1、.2 也照字串排）；沒有 day 的舊資料排最前。 */
const ssotNoteAt = n => String((n && n.day) || '') + ' ' + String((n && n.ts) || '');
/** AI 備註裡的英文任務狀態（舊資料存成 Todo／Doing…）一律顯示中文。 */
const SSOT_ST_ZH = { Todo: '待辦', Doing: '進行中', Review: '審核中', Done: '完成' };
const ssotZhState = x => String(x || '').replace(/\b(Todo|Doing|Review|Done)\b/g, m => SSOT_ST_ZH[m]);
/**
 * 「最新備註」欄（第 26 輪 V26）：依 day＋ts 排序取最新，不是陣列最後一筆。
 * 先看人寫的；沒有人寫的才看已套用的 AI 備註，再沒有才顯示待套用的 AI 備註；被「不要」掉的 AI 備註不顯示。
 */
function ssotNoteSummary(parent) {
  const list = ssotNotesOf(parent).filter(n => !n.aiRef && !ssotIsChange(n));
  if (!list.length) return { text: '', ai: false, count: 0 };
  const byAt = (a, b) => (ssotNoteAt(a) < ssotNoteAt(b) ? -1 : ssotNoteAt(a) > ssotNoteAt(b) ? 1 : 0);
  const verdict = n => (n.aiNote ? ssotVerdictOf(n) : null);
  const human = list.filter(n => !n.aiNote).sort(byAt);
  const applied = list.filter(n => n.aiNote && verdict(n) && verdict(n).verdict === 'applied').sort(byAt);
  const pending = list.filter(n => n.aiNote && !verdict(n)).sort(byAt);
  const last = human[human.length - 1] || applied[applied.length - 1] || pending[pending.length - 1];
  if (!last) return { text: '', ai: false, count: list.length };
  const src = last.aiNote ? ssotSourceLabel(last.source) : '';
  const body = last.aiNote ? ssotZhState(last.x) : String(last.x || '');
  return {
    text: (src ? src + '：' : '') + body,
    full: body + (src ? '\n來源：' + src : ''),
    ai: !!last.aiNote,
    count: list.length
  };
}

/** 只推進記憶體，不 commit：給呼叫端在自己的 commit() 裡跟別的變更一起送（例如改狀態＋原因）。 */
function ssotNotePush(parent, x, extra) {
  let ts = nowts();
  // 物件留言的身分是 (parent, w, ts)：同一秒兩則會撞成一則，補一個序號。
  let n = 1;
  while ((DB.objectComments || []).some(c => c.parent === parent && c.w === DB.me && c.ts === ts)) ts = nowts() + '.' + n++;
  const note = { parent, w: DB.me, x: String(x).slice(0, 2000), ts, day: TODAY, ...(extra || {}) };
  DB.objectComments.push(note);
  return note;
}

/** 寫一則人的備註（走 commit，一則一筆命令）。 */
function ssotAddNote(parent, x, extra) {
  const text = String(x || '').trim();
  if (!parent || !text) return null;
  let note = null;
  commit('create', '備註', text.slice(0, 40), () => {
    note = ssotNotePush(parent, text, extra);
    return ['備註串多一則'];
  });
  return note;
}

/** 對 AI 備註按「套用」或「不要」：AI 備註本身不動，寫一則自己的備註指回它（留紀錄）。 */
function ssotVerdict(parent, aiNoteId, verdict, opts) {
  const ai = ssotNotesOf(parent).find(n => ssotNoteId(n) === aiNoteId && n.aiNote);
  if (!ai || ssotVerdictOf(ai)) return;
  if (verdict === 'applied' && opts && typeof opts.onApply === 'function') opts.onApply(ai);
  ssotAddNote(parent, verdict === 'applied' ? '採用 AI 備註：' + String(ai.x || '').slice(0, 80) : '不採用這則 AI 備註', { aiRef: aiNoteId, verdict });
  (opts && opts.repaint ? opts.repaint : render)();
}

function ssotNoteItem(n, target, opts) {
  const when = (n.day ? ssotMd(n.day) + ' ' : '') + String(n.ts || '').slice(0, 5);
  if (n.aiNote) {
    const v = ssotVerdictOf(n);
    const src = ssotSourceLabel(n.source);
    const rewritten = v && v.verdict === 'applied' && !/^採用 AI 備註：/.test(String(v.x || ''));
    const acts = v
      ? `<span class="ssot-chip ${v.verdict === 'applied' ? 'ok' : 'muted'}">${v.verdict === 'applied' ? (rewritten ? '已改寫' : '已套用') : '已不要'}</span>`
      : opts.readOnly
        ? ''
        : SSOT.rewrite === ssotNoteId(n)
          ? ssotRewriteBox(n, target, opts)
          : `<span class="ssot-n-acts"><button class="btn sm pri" type="button" ${bind('click', () => ssotVerdict(target.parent, ssotNoteId(n), 'applied', opts))}>${
              n.suggest && n.suggest.label ? '套用：' + esc(n.suggest.label) : '套用'
            }</button><button class="btn sm" type="button" data-ssot-rewrite ${bind('click', () => {
              SSOT.rewrite = ssotNoteId(n);
              (opts.repaint || render)();
            })}>改寫</button><button class="btn sm" type="button" ${bind(
              'click',
              () => ssotVerdict(target.parent, ssotNoteId(n), 'dismissed', opts)
            )}>不要</button></span>`;
    return `<div class="ssot-n ai${v && v.verdict === 'dismissed' ? ' dim' : ''}" data-note-kind="ai"><span class="ssot-av ai" aria-hidden="true">${svg('sparkles', 12)}</span><div class="ssot-n-b">
      <div class="ssot-n-h"><b>AI</b><span class="ssot-chip info">AI 備註</span><span class="ssot-n-t">${esc(when)}</span></div>
      <div class="ssot-n-x">${esc(ssotZhState(n.x))}</div>
      ${src ? `<button class="ssot-src" type="button" title="${esc(ssotSourceQuote(n.source))}" ${bind('click', () => ssotOpenSource(n.source))}>${svg('link', 12)} ${esc(src)}</button>` : ''}
      ${acts}</div></div>`;
  }
  if (ssotIsChange(n)) {
    return `<div class="ssot-n change" data-note-kind="change">${svg('refresh', 12)}<span class="ssot-n-cx"><b>${esc(person(n.w))}</b> ${esc(
      String(n.x || '')
    )}</span><span class="ssot-n-t">${esc(when)}</span></div>`;
  }
  const verdictLine = n.aiRef ? ' ssot-n-v' : '';
  return `<div class="ssot-n human${verdictLine}" data-note-kind="human">${typeof av === 'function' ? av(n.w) : ''}<div class="ssot-n-b">
    <div class="ssot-n-h"><b>${esc(person(n.w))}</b><span class="ssot-chip muted">人</span><span class="ssot-n-t">${esc(when)}</span></div>
    <div class="ssot-n-x">${esc(n.x || '')}</div>${typeof sgLineOriginHtml === 'function' ? sgLineOriginHtml(n) : ''}
    ${n.source && !n.aiNote && ssotSourceLabel(n.source) ? `<button class="ssot-src" type="button" ${bind('click', () => ssotOpenSource(n.source))}>${svg('link', 12)} ${esc(ssotSourceLabel(n.source))}</button>` : ''}
  </div></div>`;
}

/**
 * target: { parent }；opts: { repaint, readOnly, onApply(aiNote), placeholder }
 * 篩選（全部／人／AI）是畫面狀態；寫入走 ssotAddNote → commit()。
 */
function ssotNotes(target, opts) {
  const o = opts || {};
  const repaint = o.repaint || render;
  const all = ssotNotesOf(target.parent);
  const f = SSOT.noteFilter;
  const list = all.filter(n => (f === 'ai' ? n.aiNote : f === 'human' ? !n.aiNote && !ssotIsChange(n) : true));
  const seg = [
    ['all', '全部'],
    ['human', '人'],
    ['ai', 'AI']
  ]
    .map(
      ([k, nm]) => `<button class="${f === k ? 'on' : ''}" type="button" aria-pressed="${f === k}" ${bind('click', () => {
        SSOT.noteFilter = k;
        repaint();
      })}>${nm}</button>`
    )
    .join('');
  const draftKey = 'ssot:' + DB.me + ':' + target.parent;
  const composer = o.readOnly
    ? ''
    : `<div class="ssot-nc"><textarea id="ssotNoteIn" rows="2" maxlength="2000" aria-label="加備註" placeholder="${esc(o.placeholder || '加備註…　@ 提及')}" ${bind(
        'input',
        (event, element) => {
          textDrafts.set(draftKey, element.value);
          ssotMention(element);
        }
      )} ${bind('keydown', (event, element) => ssotNoteKey(event, element, target, repaint, draftKey))}>${esc(textDrafts.get(draftKey) || '')}</textarea><div class="ssot-mention" id="ssotMention" role="listbox" hidden></div></div>`;
  return `<section class="ssot-notes" data-ssot-notes="${esc(target.parent)}" aria-label="備註串">
    <div class="ssot-nh"><b>備註</b><em>${all.length}</em><span class="ssot-fsp"></span><span class="ssot-seg">${seg}</span></div>
    <div class="ssot-nl">${list.map(n => ssotNoteItem(n, target, o)).join('') || `<div class="ssot-dim ssot-n-empty">${f === 'ai' ? '還沒有 AI 備註' : '還沒有備註'}</div>`}</div>
    ${composer}</section>`;
}

/** @ 提及：游標前面是 @xxx 就列出符合的人；選了換成「@名字 」。 */
function ssotMentionQuery(el) {
  const upto = el.value.slice(0, el.selectionStart == null ? el.value.length : el.selectionStart);
  const m = upto.match(/@([^\s@]*)$/);
  return m ? m[1] : null;
}
function ssotMentionList(q) {
  return Object.keys(DB.people || {})
    .filter(k => k !== DB.me)
    .filter(k => !q || person(k).toLowerCase().includes(q.toLowerCase()) || k.includes(q.toLowerCase()));
}
function ssotMention(el) {
  const box = getById('ssotMention');
  if (!box) return;
  const q = ssotMentionQuery(el);
  const list = q == null ? [] : ssotMentionList(q);
  if (!list.length) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  SSOT.mentionAt = Math.min(SSOT.mentionAt, list.length - 1);
  box.innerHTML = list
    .map(
      (k, i) => `<button type="button" role="option" class="${i === SSOT.mentionAt ? 'on' : ''}" ${bind('mousedown', event => {
        event.preventDefault();
        ssotMentionPick(el, k);
      })}>${typeof av === 'function' ? av(k) : ''}${esc(person(k))}</button>`
    )
    .join('');
  box.hidden = false;
}
function ssotMentionPick(el, k) {
  const pos = el.selectionStart == null ? el.value.length : el.selectionStart;
  const before = el.value.slice(0, pos).replace(/@([^\s@]*)$/, '@' + person(k) + ' ');
  el.value = before + el.value.slice(pos);
  el.setSelectionRange(before.length, before.length);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  const box = getById('ssotMention');
  if (box) box.hidden = true;
  el.focus();
}

function ssotNoteKey(e, el, target, repaint, draftKey) {
  if (e.isComposing || e.keyCode === 229) return;
  const box = getById('ssotMention');
  const open = box && !box.hidden;
  if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault();
    const n = box.querySelectorAll('button').length;
    SSOT.mentionAt = (SSOT.mentionAt + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
    ssotMention(el);
    return;
  }
  if (open && (e.key === 'Enter' || e.key === 'Tab')) {
    e.preventDefault();
    const list = ssotMentionList(ssotMentionQuery(el) || '');
    if (list[SSOT.mentionAt]) ssotMentionPick(el, list[SSOT.mentionAt]);
    return;
  }
  if (open && e.key === 'Escape') {
    box.hidden = true;
    return;
  }
  if (e.key !== 'Enter' || e.shiftKey) return;
  e.preventDefault();
  const text = el.value.trim();
  if (!text) return;
  ssotAddNote(target.parent, text);
  textDrafts.delete(draftKey);
  repaint();
  setTimeout(() => {
    const again = getById('ssotNoteIn');
    if (again) again.focus();
  }, 0);
}

/* ------------------------------------------------------------------ */
/* 第 31 輪（AI 每日備註）：AI 備註的「改寫」、來源引句                    */
/* ------------------------------------------------------------------ */
/** 來源的原文引句（AI 每日備註寫在 source.quote）：hover 來源按鈕時看得到。 */
function ssotSourceQuote(src) {
  return src && typeof src === 'object' && typeof src.quote === 'string' ? '「' + src.quote.slice(0, 200) + '」' : '';
}
/** 改寫：把 AI 備註改成自己的話再採用（寫一則自己的備註指回它；AI 備註本身不動）。不套用 AI 的建議值。 */
function ssotRewriteBox(n, target, opts) {
  const id = ssotNoteId(n);
  const repaint = (opts && opts.repaint) || render;
  const done = () => {
    SSOT.rewrite = '';
    repaint();
  };
  return `<div class="ssot-rw" data-ssot-rewrite-box><textarea id="ssotRewriteIn" class="om-in" rows="2" maxlength="2000" aria-label="改寫後採用">${esc(n.x || '')}</textarea><span class="ssot-n-acts"><button class="btn sm pri" type="button" ${bind('click', () => {
    const el = getById('ssotRewriteIn');
    const text = el ? el.value.trim() : '';
    if (!text) return toast('寫下改寫後的內容');
    if (ssotVerdictOf(n)) return done();
    SSOT.rewrite = '';
    ssotAddNote(target.parent, text, { aiRef: id, verdict: 'applied' });
    repaint();
  })}>改寫後採用</button><button class="btn sm" type="button" ${bind('click', done)}>取消</button></span></div>`;
}

/* ------------------------------------------------------------------ */
/* 讀取／上傳失敗（第 26 輪 26b）：一行錯誤＋重試，貼在原處，不用 toast 堆疊   */
/* ------------------------------------------------------------------ */
/** msg 是給人看的一般說法（不帶伺服器內部訊息）；onRetry 省略就只有那一行字。 */
function ssotLoadErr(msg, onRetry, attrs) {
  return `<div class="ssot-lerr" role="alert" data-ssot-lerr${attrs ? ' ' + attrs : ''}>${svg('warn', 13)}<span>${esc(msg || '讀不到，請再試一次')}</span>${
    onRetry ? `<button type="button" class="btn sm" data-ssot-retry ${bind('click', event => { event.stopPropagation(); onRetry(); })}>重試</button>` : ''
  }</div>`;
}
/** 讀取的上限（預設 20 秒）：卡住的請求不會讓畫面永遠停在「讀取中…」。 */
function ssotTimeoutSignal(ms) {
  return typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ms || 20000) : undefined;
}
