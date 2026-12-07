/* ==================================================================
   營運 · 總表的看法（新版介面第 21 輪 · PLN-077 · docx 第 7 章）
     O-03 今天（總表依時序分組＋右側「實況」）
     O-04 日曆（衝期紅旗、拖曳改日期、右側當天清單與衝期建議「套用」）
     O-05 甘特（專案可展開、菱形拖曳改日期、hover 卡、日期待補表就地設日期）
     O-06 節奏（原熱力：點格子補記、右側節奏檢查器與 AI 會議議題建議）
     O-07 里程碑檢查器（分段鈕、獎金參考、推導鎖）
   並補 O-01／O-02 對照稽核的項目：最新備註 hover 浮層（O-01-b）、「/ 叫 AI」（/摘要、/找來源、/下一步）、
   AI 備註「本人已確認」、建議卡「忽略」。

   寫入一律走既有命令管線（commit → operating-commands.service）：改日期與總表的 omApplyDate 同一條、
   改狀態與 omSetStatus 同一條，伺服器照原本的守門（SSOT-10／11）。畫面上改不了的列不給拖、不給下拉。
   衝期建議先用規則產生（同日兩個 ★ 節點），附規則來源，人按「套用」才改（預檢第 21 輪 B5）。
   「/ 叫 AI」走 /api/company/operating/ai/note-command：伺服器用提問者的權限讀這一項、只讀圓展空間日誌，
   結果寫成一則 AI 備註（附來源）；預覽模式不呼叫伺服器，用同一套規則在畫面上示範（不保存）。
   顏色只用 token；圖示只用 svg()。
   ================================================================== */

/* ---------- 畫面狀態（不進 DB） ---------- */
S.omGroupBy = 'time';
S.omNextDays = 3;
S.omCalDay = '';
S.omClashOn = true;
S.omClashIgnore = {};
S.omGx = {};
S.omGShow = 'both';
S.omGProj = 'active';
S.omGZoom = 'week';
S.omRhScope = '';
S.omRhWho = '';
S.omRhGap = true;
S.omRhSel = '';
S.omRhOpen = '';
S.omAgenda = {};
S.omMsReason = '';
S.omMsMenu = '';
S.omSetDate = '';
S.omAiBusy = {};

const omWd = d => '週' + '日一二三四五六'[new Date(d + 'T00:00:00Z').getUTCDay()];
const omDow = d => new Date(d + 'T00:00:00Z').getUTCDay();
const omShort = (t, n) => (String(t || '').length > (n || 8) ? String(t).slice(0, n || 8) + '…' : String(t || ''));
function omWorkday(d, step) {
  let x = d;
  do x = omAdd(x, step);
  while (omDow(x) === 0 || omDow(x) === 6);
  return x;
}
/** 列代號 → 總表那一列（日曆、甘特、套用建議都用同一份）。 */
function omRowOf(key) {
  return omRows().find(r => r.key === key) || null;
}

/* ================================================================== */
/* 衝期規則（O-04 ③、O-05 ②、O-07 ③）：同一天兩個以上的 ★ 關鍵節點      */
/* ================================================================== */
const OM_CLASH_RULE = '衝期規則 · 同日 2 個 ★ 節點';

function omStarNodes(from, to) {
  const out = [];
  (DB.milestones || []).forEach(m => {
    if (m.dueOn && m.dueOn >= from && m.dueOn <= to && m.state !== 'done') out.push({ key: 'ms:' + m.id, kind: 'milestone', id: m.id, title: m.title, date: m.dueOn, derived: !!m.derivedFrom });
  });
  (DB.occasions || []).forEach(o => {
    if (o.star && o.onDate && o.onDate >= from && o.onDate <= to && !o.recap) out.push({ key: 'oc:' + o.id, kind: 'occasion', id: o.id, title: o.title, date: o.onDate, derived: !!o.derivedFrom });
  });
  return out;
}

/**
 * from～to 之間的衝期日。每一天給一個建議：把一個「日期能改、不是推導」的節點挪到前一個沒有 ★ 的工作天
 * （不早於今天；前面沒有就往後挪）。推導的節點（條文）不動。忽略過的建議這次登入內不再出現。
 */
function omClashes(from, to) {
  const nodes = omStarNodes(omAdd(from, -21), omAdd(to, 21));
  const by = {};
  nodes.forEach(n => (by[n.date] = by[n.date] || []).push(n));
  const busy = d => (by[d] || []).length > 0;
  return Object.keys(by)
    .filter(d => d >= from && d <= to && by[d].length > 1)
    .sort()
    .map(date => {
      const list = by[date];
      const mover = list.find(n => !n.derived && omCanDate({ kind: n.kind, id: n.id }));
      let suggestion = null;
      if (mover && !S.omClashIgnore[date + '|' + mover.key]) {
        let d = date;
        for (let i = 0; i < 10 && (d === date || busy(d)); i++) d = omWorkday(d, -1);
        if (d < TODAY || busy(d)) {
          d = date;
          for (let i = 0; i < 10 && (d === date || busy(d)); i++) d = omWorkday(d, 1);
        }
        const other = list.find(n => n !== mover) || {};
        const earlier = d < date;
        suggestion = {
          key: mover.key,
          id: mover.id,
          kind: mover.kind,
          title: mover.title,
          from: date,
          to: d,
          label: omShort(mover.title, 6) + ' 改 ' + omMd(d),
          text: `${mover.title}${earlier ? '提前' : '延後'}到 ${omMd(d)}（${omWd(d)}）${earlier ? `，留 1 個工作天給「${other.title}」前修正` : '，避開同一天'}。`
        };
      }
      return { date, nodes: list, why: `同一天有 ${list.length} 個關鍵節點`, suggestion };
    });
}
function omClashOn(date) {
  return omClashes(date, date)[0] || null;
}

/** 改日期（拖曳、套用建議、日期待補）：走總表同一條 omApplyDate，寫進備註串；toast 帶「復原」。 */
function omMoveDate(r, next, why) {
  if (!r || !omIso(next)) return;
  if (!omCanDate(r)) return r.derivedFrom || (r.kind === 'milestone' && (MS(r.id) || {}).derivedFrom) ? toast('這是由條文推導的節點，日期跟著條文，不能改') : deny();
  const before = r.kind === 'task' ? (ISS(r.id) || {}).due : r.kind === 'milestone' ? (MS(r.id) || {}).dueOn : (OCC(r.id) || {}).onDate;
  if (before === next) return;
  const ent = r.kind === 'task' ? 'Issue' : OM_ENT[r.kind];
  commit(
    'update',
    ent,
    r.title + ' 日期 → ' + omMd(next),
    () => {
      const x = omApplyDate(r, next);
      // 同一筆變更紀錄寫出是怎麼改的（拖曳、套用衝期建議＋規則來源），不另外多一則
      const last = (DB.objectComments || [])[DB.objectComments.length - 1];
      if (x && why && last && last.parent === (r.parent || r.id) && last.kind === 'change') last.x = String(last.x) + '（' + why + '）';
      return x ? [esc(x)] : [];
    },
    before
      ? () =>
          commit('update', ent, r.title + ' 日期復原 → ' + omMd(before), () => {
            const x = omApplyDate(r, before);
            return x ? [esc(x)] : [];
          })
      : undefined
  );
}

function omApplyClash(sug) {
  const r = omRowOf(sug.key);
  if (!r) return toast('這個節點已經不在了');
  omMoveDate(r, sug.to, '套用衝期建議：' + sug.text + '（' + OM_CLASH_RULE + '）');
}
function omIgnoreClash(sug) {
  S.omClashIgnore[sug.from + '|' + sug.key] = true;
  render();
}

/** 衝期建議卡（日曆右側、里程碑檢查器的備註串、甘特 hover）：附規則來源，按「套用」才改。 */
function omClashCard(c, opts) {
  const o = opts || {};
  const s = c.suggestion;
  return `<div class="om-clash${o.compact ? ' compact' : ''}" data-om-clash="${esc(c.date)}">
    <div class="om-clash-h">${svg('flag', 13)} ${esc(o.title || '同一天有 ' + c.nodes.length + ' 個關鍵節點')}</div>
    ${s ? `<div class="om-clash-x">建議：${esc(s.text)}</div>` : `<div class="om-clash-x">${esc(c.nodes.map(n => n.title).join('、'))}都落在 ${esc(omMd(c.date))}；${c.nodes.some(n => n.derived) ? '條文推導的節點不能挪，' : ''}要錯開請改其中一個的日期。</div>`}
    <div class="om-clash-src">${svg('link', 12)} ${esc(OM_CLASH_RULE)}</div>
    ${s ? `<div class="om-clash-a"><button class="btn sm pri" type="button" data-om-apply-clash="${esc(s.key)}" ${bind('click', event => {
      event.stopPropagation();
      omApplyClash(s);
    })}>套用：${esc(s.label)}</button><button class="btn sm" type="button" ${bind('click', event => {
      event.stopPropagation();
      omIgnoreClash(s);
    })}>不要</button></div>` : ''}
  </div>`;
}

/* ================================================================== */
/* 浮層（最新備註 hover、甘特菱形 hover）：一次一個，貼著錨點、不越出視窗 */
/* ================================================================== */
let omPopTimer = 0;
/*
 * 不在會被重畫掉的元素上綁 blur：點了之後 render() 換掉 #inner，瀏覽器會在換的當下對被移除的焦點元素發 blur，
 * 那個 blur 的處理器跑完會 wire() 並清掉還沒綁上的事件 —— 新畫出來的整頁按鈕（含檢查器的 ×、設日期）就全部失效
 * （第 21 輪畫面驗證：甘特點兩下開檢查器後卡死）。焦點移開時收浮層改用這一個委派的 focusin。
 */
/* hover／focus 開浮層也改用委派（不在每個菱形、備註格上綁）：瀏覽器在 render() 移除元素的當下會對它發滑鼠／焦點事件，
   綁在元素上的處理器跑完的 wire() 會清掉新畫面還沒綁上的事件（甘特點兩下後整頁按鈕失效）。 */
function omPopTarget(t) {
  const el = t && t.closest ? t.closest('[data-om-gms],.om-nc[data-om-note]') : null;
  if (!el || !el.isConnected) return;
  if (el.hasAttribute('data-om-gms')) {
    const m = MS(el.getAttribute('data-om-gms'));
    if (m) omGanttCard(m, el);
    return;
  }
  const r = omRowOf(el.getAttribute('data-om-note'));
  if (r) omNotePop(r, el);
}
listen('mouseover', e => {
  const el = e.target && e.target.closest ? e.target.closest('[data-om-gms],.om-nc[data-om-note]') : null;
  if (el && !(e.relatedTarget && el.contains(e.relatedTarget))) omPopTarget(el);
});
listen('mouseout', e => {
  const el = e.target && e.target.closest ? e.target.closest('[data-om-gms],.om-nc[data-om-note]') : null;
  if (el && !(e.relatedTarget && el.contains(e.relatedTarget))) omPopLater();
});
listen('focusin', e => {
  const t = e.target;
  if (t && t.closest && t.closest('[data-om-gms],.om-nc[data-om-note]')) return omPopTarget(t);
  if (!t || !t.closest || !t.closest('#omPop')) omPopLater();
});
function omPopEl() {
  let el = root.querySelector('#omPop');
  if (!el) {
    el = doc.createElement('div');
    el.id = 'omPop';
    el.className = 'om-pop';
    el.setAttribute('role', 'dialog');
    el.hidden = true;
    el.addEventListener('mouseenter', () => clearTimeout(omPopTimer));
    el.addEventListener('mouseleave', () => omPopLater());
    el.addEventListener('keydown', e => {
      if (e.key === 'Escape') omPopHide();
    });
    (root.querySelector('#app') || root).appendChild(el);
  }
  return el;
}
function omPopShow(anchor, html, key) {
  clearTimeout(omPopTimer);
  const el = omPopEl();
  el.innerHTML = html;
  el.dataset.omPop = key || '';
  el.hidden = false;
  const a = anchor.getBoundingClientRect();
  const vw = (doc.defaultView && doc.defaultView.innerWidth) || 1440;
  const vh = (doc.defaultView && doc.defaultView.innerHeight) || 900;
  const w = Math.min(340, vw - 16);
  el.style.width = w + 'px';
  const left = Math.max(8, Math.min(a.left, vw - w - 8));
  el.style.left = left + 'px';
  el.style.top = '0px';
  const h = el.offsetHeight;
  const below = a.bottom + 6;
  el.style.top = (below + h > vh - 8 ? Math.max(8, a.top - h - 6) : below) + 'px';
}
function omPopLater() {
  clearTimeout(omPopTimer);
  omPopTimer = setTimeout(omPopHide, 220);
}
function omPopHide() {
  clearTimeout(omPopTimer);
  const el = root.querySelector('#omPop');
  if (el) {
    el.hidden = true;
    el.innerHTML = '';
  }
}

/* ---------- 最新備註格（O-01 ③、O-01-b） ---------- */
function omLastNote(parent) {
  const list = ssotNotesOf(parent).filter(n => !n.aiRef && !ssotIsChange(n) && omNoteVisible(n));
  return list[list.length - 1] || null;
}
function omNoteCell(r) {
  const n = ssotNoteSummary(r.parent);
  if (!n.text) return `<span class="ssot-note-add">${svg('plus', 12)} 備註</span>`;
  return `<span class="ssot-note om-nc${n.ai ? ' ai' : ''}" tabindex="0" data-om-note="${esc(r.key)}" aria-label="${esc(n.full || n.text)}">${svg(n.ai ? 'sparkles' : 'stickyNote', 12)}<span class="ssot-note-x">${esc(n.text)}</span></span>${
    n.count ? `<span class="ssot-note-n">${svg('message', 12)}${n.count}</span>` : ''
  }`;
}
function omNoteCount(r) {
  const n = ssotNoteSummary(r.parent);
  return n.count ? `<span class="ssot-note-n">${svg('message', 12)}${n.count}</span>` : '';
}
function omNotePop(r, anchor) {
  const n = omLastNote(r.parent);
  if (!n) return;
  const src = n.source || null;
  const srcLabel = ssotSourceLabel(src);
  const quote = src && typeof src.quote === 'string' ? src.quote : '';
  const verdict = n.aiNote ? ssotVerdictOf(n) : null;
  const s = n.aiNote && n.suggest && !verdict ? n.suggest : null;
  const canApply = s && ((s.field === 'due' && omCanDate(r)) || (s.field === 'st' && omCanStatus(r)) || (s.field === 'owner' && omCanOwner(r)));
  const head = n.aiNote
    ? `${svg('sparkles', 13)}<b>${n.suggest ? 'AI 建議' : 'AI 備註'} · ${esc(ssotMd(n.day) || '')}</b><span class="ssot-chip ${n.confirmed ? 'ok' : 'muted'}">${n.confirmed ? '本人已確認' : verdict ? (verdict.verdict === 'applied' ? '已套用' : '已忽略') : '待確認'}</span>`
    : `${svg('stickyNote', 13)}<b>${esc(person(n.w))} · ${esc(ssotMd(n.day) || '')}</b><span class="ssot-chip muted">人</span>`;
  omPopShow(
    anchor,
    `<div class="om-np-h${n.aiNote ? ' ai' : ''}">${head}</div>
    <div class="om-np-x">${esc(n.x || '')}</div>
    ${quote ? `<div class="om-np-q"><span>原文</span>「${esc(quote)}」</div>` : ''}
    ${srcLabel ? `<div class="om-np-src">${svg('link', 12)} ${esc(srcLabel)}</div>` : ''}
    <div class="om-np-a">${src && srcLabel ? `<button class="btn sm" type="button" ${bind('click', () => {
      omPopHide();
      ssotOpenSource(src);
    })}>開來源</button>` : ''}${canApply ? `<button class="btn sm pri" type="button" ${bind('click', () => {
      omPopHide();
      ssotVerdict(r.parent, ssotNoteId(n), 'applied', { onApply: ai => omApplySuggestion(r, ai) });
    })}>套用：${esc(s.label || s.value)}</button>` : ''}<button class="btn sm" type="button" ${bind('click', () => {
      omPopHide();
      S.omSel = r.key;
      S.omOpen = true;
      render();
    })}>開檢查器</button></div>`,
    'note:' + r.key
  );
}

/* ---------- 備註串：本人已確認、未確認的訪談備註只給本人、「忽略」（O-02 ②、文案） ---------- */
function omNoteVisible(n) {
  if (!n || !n.aiNote || !n.source || n.source.kind !== 'interview') return true;
  return !!n.confirmed || n.subject === DB.me;
}
const omNoteItemBase = ssotNoteItem;
ssotNoteItem = function (n, target, opts) {
  if (!omNoteVisible(n)) return '';
  let h = omNoteItemBase(n, target, opts);
  if (!n || !n.aiNote) return h;
  if (n.suggest) h = h.replace('class="ssot-n ai', 'class="ssot-n ai om-sug').replace('<span class="ssot-chip info">AI 備註</span>', '<span class="ssot-chip info">AI 建議</span>');
  if (n.confirmed) {
    h = h.replace('<span class="ssot-n-t">', '<span class="ssot-chip ok om-ok">本人已確認</span><span class="ssot-n-t">');
    // 本人已確認的實況（O-02 ④）是事實，不是待決定的建議：不給套用／改寫／忽略
    if (!n.suggest) h = h.replace(/<span class="ssot-n-acts">[\s\S]*?<\/span>(?=<\/div><\/div>$)/, '');
  }
  // 「不要」→「忽略」是 after 的文案（OPSF 列 non_blocking）：AI 每日備註的檢查（第 31 輪）以「不要」為準，先不改字
  return h;
};

/* ================================================================== */
/* 「/ 叫 AI」（O-02 ⑤）                                               */
/* ================================================================== */
const OM_SLASH = [
  { k: 'summary', slash: '/摘要', ic: 'sparkles', hint: '把這項的備註、日誌、訪談整理成三句' },
  { k: 'sources', slash: '/找來源', ic: 'search', hint: '找日誌與訪談裡提到這項的段落' },
  { k: 'next', slash: '/下一步', ic: 'flag', hint: '建議下一步與日期（要你按套用）' }
];
SSOT.slashAt = 0;

function omSlashQuery(el) {
  const upto = el.value.slice(0, el.selectionStart == null ? el.value.length : el.selectionStart);
  const m = upto.match(/(?:^|\s)\/([^\s/]*)$/);
  return m ? m[1] : null;
}
function omSlashList(q) {
  const cmds = OM_SLASH.filter(c => !q || c.slash.slice(1).startsWith(q) || c.k.startsWith(q.toLowerCase()));
  const people = Object.keys(DB.people || {})
    .filter(k => k !== DB.me)
    .filter(k => !q || person(k).toLowerCase().includes(q.toLowerCase()))
    .map(k => ({ k: '@' + k, slash: '@' + person(k), ic: 'users', hint: '提及，會進' + (person(k).length ? '對方' : '') + '的訊號', person: k }));
  return cmds.concat(people);
}
function omSlashTarget(el) {
  const box = el && el.closest ? el.closest('[data-ssot-notes]') : null;
  return box ? box.getAttribute('data-ssot-notes') : '';
}
const omMentionBase = ssotMention;
ssotMention = function (el) {
  const q = el && el.id === 'ssotNoteIn' ? omSlashQuery(el) : null;
  const box = getById('ssotMention');
  if (q == null || !box) {
    if (box) box.classList.remove('om-slash');
    return omMentionBase(el);
  }
  const list = omSlashList(q);
  if (!list.length) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  SSOT.slashAt = Math.min(SSOT.slashAt, list.length - 1);
  box.classList.add('om-slash');
  box.innerHTML = list
    .map(
      (c, i) => `<button type="button" role="option" data-om-slash="${esc(c.k)}" class="${i === SSOT.slashAt ? 'on' : ''}" ${bind('mousedown', event => {
        event.preventDefault();
        omSlashPick(el, c);
      })}>${svg(c.ic, 13)}<b>${esc(c.slash)}</b><span>${esc(c.hint)}</span></button>`
    )
    .join('');
  box.hidden = false;
};
function omSlashPick(el, c) {
  const box = getById('ssotMention');
  if (box) {
    box.hidden = true;
    box.classList.remove('om-slash');
  }
  const pos = el.selectionStart == null ? el.value.length : el.selectionStart;
  if (c.person) {
    const before = el.value.slice(0, pos).replace(/\/([^\s/]*)$/, '@' + person(c.person) + ' ');
    el.value = before + el.value.slice(pos);
    el.setSelectionRange(before.length, before.length);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.focus();
    return;
  }
  const parent = omSlashTarget(el);
  el.value = el.value.slice(0, pos).replace(/\/([^\s/]*)$/, '').trimEnd() + el.value.slice(pos);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  omRunCommand(parent, c.k);
}
const omNoteKeyBase = ssotNoteKey;
ssotNoteKey = function (e, el, target, repaint, draftKey) {
  if (e.isComposing || e.keyCode === 229) return;
  const box = getById('ssotMention');
  const slash = box && !box.hidden && box.classList.contains('om-slash');
  if (slash && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault();
    const n = box.querySelectorAll('button').length;
    SSOT.slashAt = (SSOT.slashAt + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
    ssotMention(el);
    return;
  }
  if (slash && (e.key === 'Enter' || e.key === 'Tab')) {
    e.preventDefault();
    const list = omSlashList(omSlashQuery(el) || '');
    if (list[SSOT.slashAt]) omSlashPick(el, list[SSOT.slashAt]);
    return;
  }
  if (slash && e.key === 'Escape') {
    box.hidden = true;
    box.classList.remove('om-slash');
    return;
  }
  // 整句就是指令（打完 /摘要 直接 Enter）也算
  if (e.key === 'Enter' && !e.shiftKey) {
    const hit = OM_SLASH.find(c => el.value.trim() === c.slash);
    if (hit) {
      e.preventDefault();
      el.value = '';
      textDrafts.delete(draftKey);
      return omRunCommand(target.parent, hit.k);
    }
  }
  return omNoteKeyBase(e, el, target, repaint, draftKey);
};

/** 預覽模式（不保存）：用跟伺服器同一套規則在畫面上示範，不呼叫伺服器。 */
function omMockCommand(parent, cmd) {
  const r = omRows().find(x => x.parent === parent) || null;
  const name = r ? r.title.replace(/^C-\d+\s*/, '') : parent;
  const lines = [];
  const team = (typeof journals === 'object' && journals && journals.team) || {};
  Object.keys(team).forEach(w =>
    Object.keys(team[w] || {}).forEach(day =>
      ((team[w][day] || {}).blocks || []).forEach((b, i) => {
        const t = String(b.text || '');
        if (name.length >= 4 && t.includes(name)) lines.push({ day, author: w, line: i + 1, blockId: b.id || '', text: t });
      })
    )
  );
  lines.sort((a, b) => (a.day < b.day ? -1 : 1));
  const first = lines[0];
  const human = ssotNotesOf(parent).filter(n => !n.aiNote && !ssotIsChange(n));
  const lastHuman = human[human.length - 1];
  // 來源：日誌提到它的那一行；日誌沒提到就指回這一項最近一則人寫的備註
  const source = first ? { kind: 'journal', ref: first.author, day: first.day, line: first.line, quote: first.text.slice(0, 80) } : lastHuman ? { kind: 'task', ref: r && r.kind === 'task' ? r.id : '', day: lastHuman.day || TODAY, quote: String(lastHuman.x || '').slice(0, 80) } : null;
  const st = r ? r.st.label : '';
  if (cmd === 'sources') return { x: lines.length ? `日誌有 ${lines.length} 行提到「${name}」，最早的是 ${omMd(first.day)}：「${first.text.slice(0, 60)}」` : `最近 30 天的圓展空間日誌沒有提到「${name}」。`, source };
  if (cmd === 'summary') {
    const last = human[human.length - 1];
    return { x: `「${name}」目前是${st || '—'}${r && r.date ? `，到期 ${omMd(r.date)}` : ''}。` + (last ? `最近的備註（${person(last.w)}）：${String(last.x).slice(0, 40).replace(/[。.！!？?\s]+$/, '')}。` : '還沒有人寫備註。') + (lines.length ? `日誌有 ${lines.length} 行提到它。` : '日誌還沒有提到它。'), source };
  }
  if (r && omCanDate(r) && (!r.date || r.date < TODAY)) {
    const due = omWorkday(omWorkday(TODAY, 1), 1);
    return { x: r.date ? `已經過了到期日 ${omMd(r.date)}。建議先跟負責人確認卡在哪裡，到期改到 ${omMd(due)}。` : `還沒有日期。建議先定在 ${omMd(due)}，之後再調整。`, source, suggest: { field: 'due', value: due, label: '到期改 ' + omMd(due) } };
  }
  return { x: r && r.date ? `照目前的到期日 ${omMd(r.date)} 進行；到期前一天再確認一次進度。` : '這一項的日期由規則或條文決定，下一步是照規則跑完這一次。', source };
}

async function omRunCommand(parent, cmd) {
  if (!parent) return;
  if (S.omAiBusy[parent]) return toast('AI 還在處理上一個指令');
  const c = OM_SLASH.find(x => x.k === cmd);
  S.omAiBusy[parent] = cmd;
  render();
  try {
    if (initialState.dataSource !== 'database') {
      const out = omMockCommand(parent, cmd);
      DB.objectComments.push({ id: 'AICMD-PREVIEW-' + Date.now().toString(36), parent, w: 'ai', x: out.x, ts: nowts(), day: TODAY, aiNote: true, command: cmd, ...(out.source ? { source: out.source } : {}), ...(out.suggest ? { suggest: out.suggest } : {}) });
      toast(esc(c.slash) + ' 完成（預覽模式：示範結果，不保存）');
      return;
    }
    const res = await fetch('/api/company/operating/ai/note-command', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ parent, command: cmd }) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.note) return toast(esc((body && body.error) || 'AI 指令沒有完成，請再試一次'));
    if (!DB.objectComments.some(n => n.id === body.note.id)) DB.objectComments.push(body.note);
    toast(esc(c.slash) + ' 完成，寫成一則 AI 備註' + (body.note.mock ? '（示範模式）' : ''));
  } catch {
    toast('連不上伺服器，AI 指令沒有完成');
  } finally {
    delete S.omAiBusy[parent];
    render();
  }
}

/* ================================================================== */
/* O-03 今天：總表依時序分組＋實況欄＋右側實況                          */
/* ================================================================== */
const omByDate = (a, b) => (a.date || '9999') < (b.date || '9999') ? -1 : (a.date || '9999') > (b.date || '9999') ? 1 : 0;
/** 同一件只出現一次：逾期／未收尾優先歸「過去」，再來是每個人進行中的工作，最後是接下來 N 天。 */
function omTodayRows(rows) {
  const base = rows.filter(r => (!S.omWho || r.who.includes(S.omWho)) && omQueryTest(r));
  const out = [];
  const seen = new Set();
  const push = (r, g) => {
    if (seen.has(r.key)) return;
    seen.add(r.key);
    out.push({ ...r, group: g });
  };
  base.filter(r => !r.st.done && (r.st.late || r.st.wrap)).sort(omByDate).forEach(r => push(r, 'past'));
  base
    .filter(r => r.kind === 'task' && ['Doing', 'Review'].includes((ISS(r.id) || {}).st))
    .sort(omByDate)
    .forEach(r => push(r, 'now:' + (r.who[0] || '-')));
  const end = omAdd(TODAY, S.omNextDays);
  base.filter(r => !r.st.done && r.date && r.date >= TODAY && r.date <= end).sort(omByDate).forEach(r => push(r, 'next'));
  if (S.omGroupBy === 'kind') out.forEach(r => (r.group = 'k:' + r.kind));
  return out;
}
function omTaskWip(seat) {
  const mine = (DB.issues || []).filter(t => t.owner === seat);
  const doing = mine.filter(t => t.st === 'Doing').length;
  const review = mine.filter(t => t.st === 'Review').length;
  return { doing, review, n: doing + review };
}
/** 分組標題的 WIP：有第 23 輪的實況（本人已確認、負責人看得到）就寫實況 WIP，否則依任務狀態。 */
function omWipLabel(seat) {
  const d = typeof sitvData === 'function' && isOwner() ? sitvData() : null;
  const t = d && Array.isArray(d.team) ? d.team.find(x => x.seat === seat && (x.observations || []).length) : null;
  const w = omTaskWip(seat);
  if (t) return `實況 WIP ${t.wip}${t.waiting ? '＋等外部 ' + t.waiting : ''}（任務進行中 ${w.doing}＋審核 ${w.review}）`;
  return `任務 WIP ${w.n}（進行中 ${w.doing}＋審核 ${w.review}）` + (w.n > 3 ? ' · 超過約定上限 3（參考）' : '');
}
function omTodayGroups(shown) {
  if (S.omGroupBy === 'kind') return OM_KIND_ORDER.map(k => ({ k: 'k:' + k, label: OM_KINDS[k].nm }));
  const inNow = new Set(shown.filter(r => r.group.startsWith('now:')).map(r => r.group.slice(4)));
  const people = [...Object.keys(DB.people || {}), '-'].filter(k => inNow.has(k));
  return [
    { k: 'past', label: '過去 · 未收尾' },
    ...people.map(p => ({ k: 'now:' + p, label: '現在 · ' + (p === '-' ? '未指派' : person(p)) + '　' + omWipLabel(p) })),
    { k: 'next', label: '接下來 ' + S.omNextDays + ' 天' }
  ];
}
function omTodayCaption() {
  return `${TODAY} ${omWd(TODAY)} · 總表的「今天」看法：未收尾＋正在做＋接下來`;
}
function omTodayDrops() {
  const people = Object.keys(DB.people || {});
  return [
    { label: '負責', value: S.omWho, valueLabel: S.omWho ? person(S.omWho) : '全部', options: [{ v: '', label: '全部' }, ...people.map(k => ({ v: k, label: person(k) }))], onPick: v => omSetFilter('omWho', v) },
    {
      label: '分組',
      value: S.omGroupBy,
      valueLabel: S.omGroupBy === 'kind' ? '類型' : '時序',
      options: [
        { v: 'time', label: '時序' },
        { v: 'kind', label: '類型' }
      ],
      onPick: v => {
        S.omGroupBy = v || 'time';
        render();
      }
    },
    {
      label: '接下來',
      value: String(S.omNextDays),
      valueLabel: S.omNextDays + ' 天',
      options: [3, 7, 14].map(n => ({ v: String(n), label: n + ' 天' })),
      onPick: v => {
        S.omNextDays = Number(v) || 3;
        render();
      }
    }
  ];
}
/** 接下來 N 天沒有排定：直接給「下一個」，可開檢查器（O-03 ④）。 */
function omTodayNext(rows, shown) {
  if (S.omGroupBy === 'kind' || shown.some(r => r.group === 'next')) return '';
  const end = omAdd(TODAY, S.omNextDays);
  const next = rows.filter(r => !r.st.done && r.date && r.date > end && (!S.omWho || r.who.includes(S.omWho))).sort(omByDate)[0];
  const days = next ? Math.round((Date.parse(next.date) - Date.parse(TODAY)) / 86400000) : 0;
  return `<div class="om-next" data-om-next><div class="om-next-h">接下來 ${S.omNextDays} 天</div><div class="om-next-e">${svg('calendar', 13)}<span>${
    next ? `沒有排定。下一個：${esc(omMd(next.date))} ${esc(omWd(next.date))} ${esc(next.title)}（${days} 天後）` : '沒有排定，之後也還沒有排定的事'
  }</span>${next ? `<button class="om-full" type="button" ${bind('click', () => {
    S.omSel = next.key;
    S.omOpen = true;
    render();
  })}>開檢查器 ${svg('chevronRight', 12)}</button>` : ''}</div></div>`;
}

/* ================================================================== */
/* 麵包屑：左樹沒有的那一段（看法、正在看的那一列）                     */
/* ================================================================== */
function omCrumbNodes() {
  if (S.wb !== 'operating') return '';
  const segs = [];
  if (S.tab === 2) segs.push('日曆');
  if (S.tab === 3) segs.push('甘特');
  if (S.tab === 4) segs.push('節奏');
  // 窄螢幕（手機）麵包屑放不下第三段：正在看的那一列只在寬螢幕寫進麵包屑
  const roomy = ((doc.defaultView && doc.defaultView.innerWidth) || 1440) >= 600;
  if (S.omOpen && S.omSel && roomy) {
    const r = omRowOf(S.omSel);
    if (r) segs.push(r.title.replace(/^C-\d+\s*/, ''));
  } else if (S.tab === 4 && S.omRhSel && RH(S.omRhSel)) segs.push(RH(S.omRhSel).title);
  return segs.map(t => `<button type="button" class="om-ti on om-crumb" hidden tabindex="-1" aria-hidden="true"><span>${esc(t)}</span></button>`).join('');
}

/* ================================================================== */
/* O-07 里程碑檢查器                                                    */
/* ================================================================== */
/** 看得到里程碑獎金金額的人：負責人與這個專案的帶領人（伺服器 viewer-gate 同一條；Owner #9、#79）。 */
function omMsBonusSee(m) {
  if (!m || m.bonusHidden === true) return false;
  return isOwner() || (P(m.projectId) || {}).owner === DB.me;
}
function omMsBonusVisible(m) {
  return omMsBonusSee(m) && Number(m.bonus) > 0;
}
/**
 * 獎金確認單有沒有確認（第 15 輪確認層 · RES-048）：確認層以「專案 × 席位 × 月份」的專案獎金為單位，
 * 這裡只回答 hover 要的那一句；金額仍是里程碑上的試算（一律不入帳）。成員的確認值伺服器只給自己的。
 */
function omBonusConfirm(m) {
  const facts = (DB.facts || []).filter(f => f && f.f === 'bonus.amount' && f.p === m.projectId && !f.sup);
  if (facts.length) {
    const f = facts[facts.length - 1];
    return `獎金確認單已確認（${f.period || ''}${f.seat ? ' · ' + person(f.seat) : ''}）`;
  }
  const arts = (DB.artifacts || []).filter(a => a && a.kind === 'bonus' && a.p === m.projectId && a.st !== 'void');
  if (arts.some(a => a.confirmedV)) return '獎金確認單已確認';
  if (arts.length) return `獎金確認單 ${arts[0].id} 還沒確認`;
  return '還沒有獎金確認單';
}
function omMsSetState(r, v) {
  const m = MS(r.id);
  if (!m) return;
  const cur = m.state === 'done' ? 'done' : 'open';
  if (cur === v) return;
  if (v === 'open' && cur === 'done') {
    S.omMsReason = r.key;
    return render();
  }
  omSetStatus(r, v, '');
}
function omMsInspector(r) {
  const m = MS(r.id) || {};
  const p = P(m.projectId) || {};
  const derived = !!m.derivedFrom;
  const done = m.state === 'done';
  const canDate = omCanDate(r);
  const kv = (label, html, cls) => (html ? `<dt>${esc(label)}</dt><dd${cls ? ` class="${cls}"` : ''}>${html}</dd>` : '');
  const locked = v => `<span class="om-locked">${esc(v || '—')}${svg('lock', 12)}</span>`;
  const tasks = (DB.issues || []).filter(t => t.msId === m.id);
  const tDone = tasks.filter(t => t.st === 'Done').length;
  const objs = (DB.objectives || []).filter(o => o.milestoneId === m.id).length;
  const pct = tasks.length ? Math.round((tDone / tasks.length) * 100) : 0;
  const seg = `<span class="ssot-seg om-msseg" role="group" aria-label="里程碑狀態">${[
    ['open', '進行中'],
    ['done', '已達成']
  ]
    .map(([v, nm]) => `<button type="button" class="${(done ? 'done' : 'open') === v ? 'on' : ''}" aria-pressed="${(done ? 'done' : 'open') === v}" data-om-ms-st="${v}" ${bind('click', () => omMsSetState(r, v))}>${nm}</button>`)
    .join('')}</span>`;
  const reason =
    S.omMsReason === r.key
      ? `<div class="om-ms-why"><input id="omMsWhy" class="om-in" maxlength="200" placeholder="為什麼改回進行中？（會存成備註）" aria-label="改回進行中的原因"><button class="btn sm pri" type="button" ${bind('click', () => {
          const el = getById('omMsWhy');
          const why = el ? el.value.trim() : '';
          if (!why) return toast('改回進行中要寫原因');
          S.omMsReason = '';
          omSetStatus(r, 'open', why);
        })}>改回進行中</button><button class="btn sm" type="button" ${bind('click', () => {
          S.omMsReason = '';
          render();
        })}>取消</button></div>`
      : '';
  const dateField = derived || !canDate
    ? locked(m.dueOn ? omMd(m.dueOn) + '（' + omWd(m.dueOn) + '）' : '日期待補')
    : `<input type="date" class="om-in" aria-label="目標日" value="${esc(m.dueOn || '')}" ${bind('change', (event, element) => {
        if (omIso(element.value)) omMoveDate(r, element.value);
      })}>`;
  const acceptField = derived
    ? ''
    : !(isOwner() || polishJoins(m.projectId))
      ? esc(m.accept || '—')
    : `<input type="text" class="om-in" maxlength="200" aria-label="驗收方式" value="${esc(m.accept || '')}" placeholder="—" ${bind('change', (event, element) => {
        const v = element.value.trim();
        if (v === (m.accept || '')) return;
        commit('update', '里程碑', m.title + ' 驗收方式', () => {
          m.accept = v;
          omChangeNote(r, '驗收方式' + (v ? '改為「' + v + '」' : '清空'));
          return ['驗收方式已更新'];
        });
      })}>`;
  // 第 42 輪：提醒只給可以整理的人（只能檢視的成員、別人專案的里程碑只顯示；伺服器 applyMilestone 同一條）
  const canTidy = isOwner() || polishJoins(m.projectId);
  const remindField = !canTidy ? esc(m.remind || '不提醒') : `<select class="om-in" aria-label="提醒" ${bind('change', (event, element) => {
    const v = element.value;
    if (v === (m.remind || '')) return;
    commit('update', '里程碑', m.title + ' 提醒 → ' + (v || '不提醒'), () => {
      m.remind = v;
      omChangeNote(r, '提醒改為 ' + (v || '不提醒'));
      return ['提醒已更新'];
    });
  })}>${['', ...opRemindOpts.filter(o => o !== '不提醒')].map(o => `<option value="${esc(o)}" ${o === (m.remind || '') ? 'selected' : ''}>${esc(o || '不提醒')}</option>`).join('')}</select>`;
  // 第 42 輪畫面驗證（O-07 照 after）：獎金參考一直在。有權看金額（負責人、這個專案的參與者，伺服器 viewer-gate 同一條）
  // 但這個里程碑沒設獎金：寫「沒有設獎金」；伺服器把金額拿掉（bonusHidden）：只寫「金額只有本人與負責人看得到」，沒有數字。
  // Owner #79：沒權限的人不論有沒有設獎金都只看到同一句；有權看的人才分「金額／沒有設獎金」
  const bonusLine = !omMsBonusVisible(m)
    ? !omMsBonusSee(m)
      ? `<div class="om-bonus" data-om-bonus data-om-bonus-hidden><div class="om-bonus-r"><span class="om-bonus-l">獎金參考</span><span class="ssot-dim">${svg('lock', 12)} ${esc(PMA_BONUS_HIDDEN)}</span></div></div>`
      : `<div class="om-bonus" data-om-bonus data-om-bonus-none><div class="om-bonus-r"><span class="om-bonus-l">獎金參考</span><span class="ssot-dim">這個里程碑沒有設獎金，按「已達成」不影響獎金</span></div></div>`
    : '';
  const bonus = omMsBonusVisible(m)
    ? `<div class="om-bonus" data-om-bonus title="${esc('參考來源：里程碑上設定的試算金額（不入帳）。' + omBonusConfirm(m) + '。')}" data-om-bonus-confirm="${esc(omBonusConfirm(m))}"><div class="om-bonus-r"><span class="om-bonus-l">獎金參考</span><b>NT$ ${esc(Number(m.bonus).toLocaleString('en-US'))}</b><span class="ssot-chip muted">參考 · 試算</span><button class="om-full" type="button" ${bind('click', () =>
        typeof cfGo === 'function' ? cfGo('people') : nav('money', 0)
      )}>金流 › 獎金 ${svg('chevronRight', 12)}</button></div><div class="ssot-dim">不因按「已達成」自動入帳；以獎金確認單為準</div></div>`
    : '';
  const clash = !done && m.dueOn ? omClashOn(m.dueOn) : null;
  const doc = derived ? omDerivedDoc(m) : null;
  const crumbLink = derived
    ? `<button class="om-full" type="button" ${bind('click', () => omOpenClause(doc))}>看條文${doc && doc.ref ? ' ' + esc(doc.ref) : ''} ${svg('chevronRight', 12)}</button>`
    : `<button class="om-full" type="button" ${bind('click', () => {
        S.proj = m.projectId;
        if (typeof pmdOpen === 'function') return pmdOpen(m.projectId, 'plan');
        nav('project', 0);
      })}>在專案看樹 ${svg('chevronRight', 12)}</button>`;
  // ⋯ 選單（functions_kept：刪除在這裡；推導的不能刪，只留「開完整表單」——表單會說明不能編輯）
  const menu = `<div class="om-ms-menu" role="menu" ${S.omMsMenu === r.key ? '' : 'hidden'}><button type="button" role="menuitem" ${bind('click', () => {
          S.omMsMenu = '';
          formMilestone(m.id);
        })}>開完整表單</button>${derived ? '' : `<button type="button" role="menuitem" class="danger" data-om-ms-delete ${bind('click', () => {
          S.omMsMenu = '';
          if (!opGuard(m)) return;
          commit('delete', '里程碑', m.title, () => {
            DB.milestones = DB.milestones.filter(x => x.id !== m.id);
            DB.objectives = (DB.objectives || []).filter(o => o.milestoneId !== m.id);
            return ['日曆與甘特移除該節點', '底下的目標一併移除'];
          });
          S.omOpen = false;
          render();
        })}>刪除里程碑</button>`}</div>`;
  return `<aside class="ssot-insp om-insp om-ms" aria-label="檢查器" data-om-insp="${esc(r.key)}">
    <div class="ssot-insp-crumb om-ms-crumb">${svg('flag', 12)}<span class="om-crumbt" title="${esc('里程碑 · ' + (p.t || '—') + (derived ? ' · 契約推導' : ''))}">里程碑 · ${esc(p.t || '—')}${derived ? ' · 契約推導' : ''}</span>${crumbLink}<button class="btn sm" type="button" aria-label="更多" aria-haspopup="menu" aria-expanded="${S.omMsMenu === r.key}" ${bind('click', () => {
        S.omMsMenu = S.omMsMenu === r.key ? '' : r.key;
        render();
      })}>${svg('list', 13)}</button><button class="btn sm" type="button" aria-label="關閉檢查器" ${bind('click', () => {
      S.omOpen = false;
      render();
    })}>${svg('x', 13)}</button></div>${menu}
    <h4>${esc(m.title || r.title)}</h4>
    ${derived ? `<div class="om-derived" data-om-derived title="${esc(doc && doc.text ? doc.text : m.derivedFrom)}">${svg('lock', 13)}<div><b>由${esc(doc && doc.title ? '《' + doc.title + '》' : '')}${esc(doc && doc.ref ? doc.ref : m.derivedFrom)} 推導</b><span>名稱與日期跟著條文，要改請另行協議；這裡只能標狀態、改提醒</span></div></div>` : ''}
    <div class="om-ms-st">${seg}<span class="om-ms-who"><b>${derived ? '推導的也能標已達成' : '誰都可以按'}</b>${derived ? '' : '<em>改回進行中要寫原因</em>'}</span></div>${reason}
    <dl class="ssot-kv">
      ${derived ? kv('名稱', locked(m.title)) : ''}
      ${kv('目標日', dateField)}
      ${kv('驗收方式', acceptField)}
      ${kv('負責', pmaMsOwnerCell(m))}
      ${kv('需求書出處', pmaSrcField(m))}
      ${kv('提醒', remindField)}
      ${derived ? '' : kv('進度', `<div class="om-prog"><i><b style="width:${pct}%"></b></i><span>工作 ${tDone} / ${tasks.length}${objs ? ' · 目標 ' + objs : ''}</span></div>`)}
    </dl>
    ${bonus || bonusLine}
    ${omMsNotesWithClash(r, m, clash)}
    ${derived ? '<div class="ssot-dim om-ms-foot">推導紀錄不能刪除；可以加備註、標已達成</div>' : ''}
  </aside>`;
}
/** 推導里程碑的來源條文（derivedFrom 像「契約 §13.2」）：找得到文件就帶文件名與條文原文。 */
function omDerivedDoc(m) {
  const ref = String(m.derivedFrom || '');
  const sec = (ref.match(/§\s*[\d.]+/) || [''])[0].replace(/\s+/g, '');
  for (const d of DB.docs || []) {
    const cl = (d.clauses || []).find(c => sec && String(c.ref || '').replace(/\s+/g, '') === sec);
    if (cl) return { title: d.t, ref: cl.ref, text: cl.t || cl.text || '', doc: d.id, clause: cl.id };
  }
  return { title: '', ref: sec || ref, text: ref };
}
function omOpenClause(doc) {
  if (doc && doc.doc) {
    S.doc = doc.doc;
    S.clause = doc.clause || S.clause;
    return nav('commit', 0);
  }
  toast('條文：' + esc((doc && doc.text) || '—'));
}

/* ================================================================== */
/* O-04 日曆                                                            */
/* ================================================================== */
const OM_CAL_CLS = { task: 'tk', milestone: 'ms', session: 'rh', occasion: 'oc' };
function omCalItems(from, to) {
  const rowMap = new Map(omRows().map(r => [r.key, r]));
  const allowed = new Set(omFilter([...rowMap.values()], { date: '' }).map(r => r.key));
  const out = [];
  (DB.issues || []).forEach(t => {
    const d = t.due || t.done;
    const r = rowMap.get('tk:' + t.id);
    if (d && d >= from && d <= to && r && allowed.has(r.key)) out.push({ key: r.key, kind: 'task', date: d, title: t.t, row: r, done: t.st === 'Done' });
  });
  (DB.milestones || []).forEach(m => {
    const r = rowMap.get('ms:' + m.id);
    if (m.dueOn && m.dueOn >= from && m.dueOn <= to && r && allowed.has(r.key)) out.push({ key: r.key, kind: 'milestone', date: m.dueOn, title: m.title, row: r, star: true, done: m.state === 'done', derived: !!m.derivedFrom });
  });
  (DB.occasions || []).forEach(o => {
    const r = rowMap.get('oc:' + o.id);
    if (o.onDate && o.onDate >= from && o.onDate <= to && r && allowed.has(r.key)) out.push({ key: r.key, kind: 'occasion', date: o.onDate, title: o.title, row: r, star: !!o.star, done: !!o.recap, derived: !!o.derivedFrom });
  });
  // 節奏：每一次都上日曆（狀態依那一次的紀錄）
  spine(from, to, { refTypes: ['session'] }).forEach(i => {
    const [rid] = String(i.refId).split('|');
    const base = rowMap.get('rh:' + rid);
    if (!base || !(S.omType === '' || S.omType === 'session') || (S.omWho && !base.who.includes(S.omWho))) return;
    const row = { ...base, occ: i, date: i.date };
    row.st = omStatus(row);
    if (!omStTest(S.omSt)(row) || !omQueryTest(row)) return;
    out.push({ key: base.key, occKey: i.refId, kind: 'session', date: i.date, title: base.title, row, done: row.st.done, derived: !!base.derivedFrom });
  });
  return out;
}
function omCalChip(i) {
  const r = i.row;
  const can = i.kind !== 'session' && omCanDate(r);
  const late = !i.done && r.st && r.st.late;
  const why = i.derived ? '（條文推導，日期鎖住）' : i.kind === 'session' ? '（節奏的日期由規則決定）' : can ? '（可拖到別天）' : '（你不能改這一項的日期）';
  const tip = [i.title, r.who && r.who.length ? r.who.map(person).join('、') : '', r.st ? r.st.label : ''].filter(Boolean).join(' · ') + why;
  return `<button type="button" class="om-cc ${OM_CAL_CLS[i.kind]}${i.done ? ' done' : ''}${late ? ' late' : ''}${S.omSel === r.key && S.omOpen ? ' on' : ''}" title="${esc(tip)}" data-om-cal-item="${esc(i.key)}" ${
    can ? `draggable="true" ${bind('dragstart', event => omDragStart(event, i))} ${bind('dragend', () => omDragEnd())}` : ''
  } ${bind('click', event => {
    event.stopPropagation();
    S.omSel = r.key;
    S.omOpen = true;
    render();
  })}>${i.done ? svg('check', 11) : ''}<span class="om-cct">${i.star && !i.done ? '★ ' : ''}${esc(i.title)}</span>${i.derived ? svg('lock', 10) : ''}</button>`;
}
let omDrag = null;
function omDragStart(event, i) {
  omDrag = { key: i.key, from: i.date, title: i.title, kind: i.kind };
  try {
    event.dataTransfer.setData('text/plain', i.key);
    event.dataTransfer.effectAllowed = 'move';
  } catch {
    /* 舊瀏覽器 */
  }
}
function omDragEnd() {
  omDrag = null;
  root.querySelectorAll('.om-cd.drop').forEach(x => {
    x.classList.remove('drop');
    x.removeAttribute('data-om-hint');
  });
}
function omDragOver(event, el, date) {
  if (!omDrag) return;
  event.preventDefault();
  if (el.classList.contains('drop')) return;
  root.querySelectorAll('.om-cd.drop').forEach(x => x.classList.remove('drop'));
  el.classList.add('drop');
  el.setAttribute('data-om-hint', `拖到 ${omMd(date)}：${omDrag.kind === 'occasion' ? '日期' : omDrag.kind === 'milestone' ? '目標日' : '到期日'}改 ${omMd(date)}（可復原）`);
}
function omDrop(event, date) {
  event.preventDefault();
  const d = omDrag;
  omDragEnd();
  if (!d || d.from === date) return;
  const r = omRowOf(d.key);
  omMoveDate(r, date, `拖曳改日期：${omMd(d.from)} → ${omMd(date)}`);
}
function omCalDrops(rows) {
  const people = Object.keys(DB.people || {});
  return [
    { label: '狀態', value: S.omSt, valueLabel: (OM_ST_FILTERS.find(x => x[0] === S.omSt) || [])[1] || '全部', options: OM_ST_FILTERS.map(([v, label]) => ({ v, label })), onPick: v => omSetFilter('omSt', v) },
    { label: '類型', value: S.omType, valueLabel: (OM_KINDS[S.omType] || {}).nm || '全部', options: [{ v: '', label: '全部' }, ...OM_KIND_ORDER.filter(k => k !== 'commitment').map(k => ({ v: k, label: OM_KINDS[k].nm }))], onPick: v => omSetFilter('omType', v) },
    { label: '負責', value: S.omWho, valueLabel: S.omWho ? person(S.omWho) : '全部', options: [{ v: '', label: '全部' }, ...people.map(k => ({ v: k, label: person(k) }))], onPick: v => omSetFilter('omWho', v) },
    {
      label: '疊加',
      value: S.omClashOn ? 'clash' : 'none',
      valueLabel: S.omClashOn ? '衝期' : '無',
      options: [
        { v: 'clash', label: '衝期' },
        { v: 'none', label: '無' }
      ],
      onPick: v => {
        S.omClashOn = v === 'clash';
        render();
      }
    }
  ];
}
function omCalView() {
  const first = omMonthFirst();
  const gridStart = omMonday(first);
  const gridEnd = omAdd(gridStart, 41);
  const items = omCalItems(gridStart, gridEnd);
  const by = {};
  items.forEach(i => (by[i.date] = by[i.date] || []).push(i));
  const clashes = S.omClashOn ? omClashes(gridStart, gridEnd) : [];
  const clashBy = {};
  clashes.forEach(c => (clashBy[c.date] = c));
  if (!S.omCalDay && clashes.length) S.omCalDay = (clashes.find(c => c.date.slice(0, 7) === S.opMonth) || {}).date || '';
  let cells = '';
  for (let k = 0; k < 42; k++) {
    const d = omAdd(gridStart, k);
    const list = (by[d] || []).sort((a, b) => (b.star ? 1 : 0) - (a.star ? 1 : 0));
    const c = clashBy[d];
    cells += `<div class="om-cd${d.slice(0, 7) !== S.opMonth ? ' out' : ''}${d === TODAY ? ' today' : ''}${c ? ' clash' : ''}${S.omCalDay === d ? ' sel' : ''}" data-om-day="${d}" ${bind('click', () => {
      S.omCalDay = d;
      S.omOpen = false;
      render();
    })} ${bind('dragover', (event, element) => omDragOver(event, element, d))} ${bind('dragleave', (event, element) => {
      if (!element.contains(event.relatedTarget)) {
        element.classList.remove('drop');
        element.removeAttribute('data-om-hint');
      }
    })} ${bind('drop', event => omDrop(event, d))}>
      <div class="om-cdn"><span>${Number(d.slice(8))}</span>${c ? `<span class="om-cflag" title="${esc(c.why + '：' + c.nodes.map(n => n.title).join('、'))}">${svg('flag', 12)}</span>` : ''}</div>
      ${list.slice(0, 3).map(omCalChip).join('')}
      ${list.length > 3 ? `<button type="button" class="om-more" ${bind('click', event => {
        event.stopPropagation();
        S.omCalDay = d;
        S.omOpen = false;
        render();
      })}>+${list.length - 3}</button>` : ''}
    </div>`;
  }
  const rows = omRows();
  const sel = S.omOpen && S.omSel ? rows.find(r => r.key === S.omSel) : null;
  const side = sel ? omInspector(sel) : S.omCalDay ? omCalDaySide(S.omCalDay, by[S.omCalDay] || [], clashBy[S.omCalDay]) : '';
  const filters = ssotFilters({ id: 'opCal', drops: omCalDrops(rows), search: { value: S.omQ, placeholder: '搜尋', onInput: v => ((S.omQ = v), render()) } });
  return `<div class="ssot-split${side ? ' open' : ''}"><div class="ssot-main om-cal-main">
    <div class="om-head"><div><div class="ssot-cap">總表的日曆看法 · 篩選跟表格共用</div><h3 class="om-title om-cal-title">${esc(S.opMonth.replace('-', ' 年 ').replace(/ 0/, ' ') + ' 月')}
      <button class="om-nav" type="button" aria-label="上個月" ${bind('click', () => opShiftMonth(-1))}>${svg('chevronLeft', 16)}</button><button class="om-nav" type="button" aria-label="下個月" ${bind('click', () =>
    opShiftMonth(1)
  )}>${svg('chevronRight', 16)}</button><button class="om-today" type="button" ${bind('click', () => opToday())}>今天</button></h3></div>
      <button class="btn pri sm" type="button" ${bind('click', () => opNew(S.omCalDay || TODAY))}>${svg('plus', 13)} 新增</button></div>
    ${filters}
    <div class="om-cal" role="grid" aria-label="日曆">${['一', '二', '三', '四', '五', '六', '日'].map(x => `<div class="om-cw">週${x}</div>`).join('')}${cells}</div>
    <div class="om-leg"><span><i class="tk"></i>任務</span><span><i class="ms"></i>里程碑</span><span><i class="rh"></i>節奏</span><span><i class="oc"></i>活動</span><span>${svg('lock', 11)} 條文推導</span><span class="om-leg-c">${svg('flag', 11)} 衝期</span></div>
  </div>${side}</div>`;
}
function omCalDaySide(date, list, clash) {
  return `<aside class="ssot-insp om-day" aria-label="${esc(omMd(date))} 當天" data-om-day-side="${date}">
    <div class="om-day-h"><h4>${esc(omMd(date))} ${esc(omWd(date))}</h4><em>${list.length} 項</em><button class="btn sm" type="button" aria-label="關閉" ${bind('click', () => {
      S.omCalDay = '';
      render();
    })}>${svg('x', 13)}</button></div>
    ${clash ? omClashCard(clash) : ''}
    <div class="om-day-l">${list
      .map(i => {
        const r = i.row;
        return `<button type="button" class="om-day-i" ${bind('click', () => {
          S.omSel = r.key;
          S.omOpen = true;
          render();
        })}><span class="om-day-ic ${OM_CAL_CLS[i.kind]}">${svg(OM_KINDS[i.kind].ic, 13)}</span><span class="om-day-t"><b>${esc(i.title)}</b><span>${esc([(P(r.projectId) || {}).t, r.st ? r.st.label : ''].filter(Boolean).join(' · '))}${i.derived ? ' · 日期不可改' : ''}</span></span>${i.derived ? svg('lock', 12) : ''}${(r.who || []).slice(0, 2).map(av).join('')}</button>`;
      })
      .join('') || '<div class="ssot-dim">這一天沒有排定的事</div>'}</div>
    <button class="om-addday" type="button" ${bind('click', () => (typeof omQaOpen === 'function' ? omQaOpen('', date) : opNew(date)))}>${svg('plus', 13)} 在 ${esc(omMd(date))} 新增…</button>
  </aside>`;
}

/* ================================================================== */
/* O-05 甘特＋日期待補                                                  */
/* ================================================================== */
const OM_CLOSED = /結案|封存|取消|關閉/;
function omGanttProjects() {
  const all = (DB.projects || []).filter(p => !S.omProj || p.id === S.omProj);
  const active = all.filter(p => !OM_CLOSED.test(String(p.st || p.status || p.stage || '')));
  return { all, active, list: S.omGProj === 'active' ? active : all };
}
function omGanttView() {
  const { list, active, all } = omGanttProjects();
  const weeksBack = S.omGZoom === 'month' ? 20 : 10;
  const weeksAhead = S.omGZoom === 'month' ? 12 : 6;
  const min = omAdd(omMonday(TODAY), -7 * weeksBack);
  const max = omAdd(omMonday(TODAY), 7 * weeksAhead + 6);
  const span = Math.round((Date.parse(max) - Date.parse(min)) / 86400000) + 1;
  const nw = Math.ceil(span / 7);
  const pos = d => ((Date.parse(d) - Date.parse(min)) / 86400000 / span) * 100;
  const inRange = d => !!d && d >= min && d <= max;
  const clashes = omClashes(min, max);
  const clashKeys = new Set(clashes.flatMap(c => c.nodes.map(n => n.key)));
  const q = (S.omQ || '').trim().toLowerCase();
  const showMs = S.omGShow !== 'oc';
  const showOc = S.omGShow !== 'ms';
  const grid = `<div class="om-gg" style="grid-template-columns:repeat(${nw},1fr)">${Array(nw).fill('<i></i>').join('')}</div>`;
  const now = inRange(TODAY) ? `<span class="om-gnow" style="left:${pos(TODAY)}%"></span>` : '';
  const head = `<div class="om-gr head"><div class="om-gl"></div><div class="om-gt">${Array.from({ length: nw }, (_, i) => {
    const w = omAdd(min, i * 7);
    return i % 2 === 0 ? `<span class="om-gwk" style="left:${(i / nw) * 100}%">W${spineIsoWeek(w)}<em>${esc(omMd(w))}</em></span>` : '';
  }).join('')}${inRange(TODAY) ? `<span class="om-gtoday" style="left:${pos(TODAY)}%">今天</span>` : ''}</div></div>`;
  const rows = list
    .map(p => {
      const ms = showMs ? (DB.milestones || []).filter(m => m.projectId === p.id && m.dueOn) : [];
      const oc = showOc ? (DB.occasions || []).filter(o => o.projectId === p.id && o.onDate) : [];
      const kids = [...ms.map(m => ({ k: 'ms', m, d: m.dueOn, t: m.title })), ...oc.map(o => ({ k: 'oc', o, d: o.onDate, t: o.title }))].filter(x => !q || x.t.toLowerCase().includes(q) || p.t.toLowerCase().includes(q)).sort((a, b) => (a.d < b.d ? -1 : 1));
      if (q && !kids.length && !p.t.toLowerCase().includes(q)) return '';
      const ends = (DB.milestones || []).filter(m => m.projectId === p.id && m.dueOn).map(m => m.dueOn).concat((DB.issues || []).filter(i => i.p === p.id).map(i => i.due || i.done)).filter(Boolean);
      const start = p.start && p.start !== '—' ? p.start : ends.slice().sort()[0] || '';
      const end = ends.length ? ends.reduce((a, b) => (b > a ? b : a)) : start ? omAdd(start, 30) : '';
      const bar =
        start && end && end >= min && start <= max
          ? `<span class="om-gbar" title="${esc(p.t + ' · ' + omMd(start) + '～' + omMd(end))}" style="left:${Math.max(0, pos(start))}%;width:${Math.max(1.5, Math.min(100, pos(end)) - Math.max(0, pos(start)))}%"></span><span class="om-gbl" style="left:${Math.max(0, pos(start))}%">${esc(p.t)}</span>`
          : '';
      const open = S.omGx[p.id] != null ? S.omGx[p.id] : kids.length > 0;
      const head = `<div class="om-gr proj" data-om-gproj="${esc(p.id)}"><div class="om-gl"><button type="button" class="om-gx" aria-expanded="${open}" aria-label="${open ? '收合' : '展開'}" ${bind('click', () => {
        S.omGx[p.id] = !open;
        render();
      })}>${svg(open ? 'chevronDown' : 'chevronRight', 13)}</button><button type="button" class="om-gname" title="到專案總覽" ${bind('click', () => {
        S.proj = p.id;
        nav('project', 0);
      })}>${esc(p.t)}</button></div><div class="om-gt">${grid}${now}${bar}</div></div>`;
      const sub = open
        ? kids
            .map(x => {
              if (x.k === 'oc') {
                const o = x.o;
                const end2 = o.endOn && o.endOn > o.onDate ? o.endOn : o.onDate;
                const multi = end2 > o.onDate;
                const r = { kind: 'occasion', id: o.id, title: o.title, parent: o.id, derivedFrom: o.derivedFrom || '' };
                return `<div class="om-gr kid"><div class="om-gl"><span class="om-gk" title="${esc(o.title)}">${esc(o.title)}</span></div><div class="om-gt">${grid}${now}${
                  inRange(o.onDate)
                    ? `<span class="om-goc${multi ? ' bar' : ''}" data-om-gocc="${esc(o.id)}" style="left:${pos(o.onDate)}%${multi ? ';width:' + Math.max(0.8, pos(end2) - pos(o.onDate) + 100 / span) + '%' : ''}" title="${esc(o.title + ' · ' + omMd(o.onDate) + (multi ? '～' + omMd(end2) : ''))}" ${omGanttDragAttrs(r, o.onDate, span)}>${svg('calendar', 12)}</span>`
                    : ''
                }</div></div>`;
              }
              const m = x.m;
              const r = { kind: 'milestone', id: m.id, title: m.title, parent: m.id, derivedFrom: m.derivedFrom || '' };
              const cls = m.state === 'done' ? 'done' : m.derivedFrom ? 'derived' : 'open';
              return `<div class="om-gr kid"><div class="om-gl"><span class="om-gk" title="${esc(m.title)}">${esc(m.title)}</span></div><div class="om-gt">${grid}${now}${
                inRange(m.dueOn)
                  ? `<span class="om-gms ${cls}${clashKeys.has('ms:' + m.id) && m.state !== 'done' ? ' clash' : ''}" data-om-gms="${esc(m.id)}" tabindex="0" role="button" aria-label="${esc(m.title + ' ' + omMd(m.dueOn))}" style="left:${pos(m.dueOn)}%" ${bind('dblclick', () => {
                      omPopHide();
                      S.omSel = 'ms:' + m.id;
                      S.omOpen = true;
                      render();
                    })} ${bind('keydown', event => {
                      if (event.key !== 'Enter') return;
                      S.omSel = 'ms:' + m.id;
                      S.omOpen = true;
                      render();
                    })} ${omGanttDragAttrs(r, m.dueOn, span)}><i></i>${m.derivedFrom ? svg('lock', 11) : ''}</span>`
                  : ''
              }</div></div>`;
            })
            .join('')
        : '';
      return head + sub;
    })
    .join('');
  const pending = (DB.milestones || []).filter(m => !m.dueOn && (!S.omProj || m.projectId === S.omProj));
  const pendingTable = `<div class="om-pend" data-om-pending><div class="om-pend-h"><b>日期待補</b><span>${pending.length} 項 · 由專案交付項轉入，填了日期才上日曆與甘特</span></div>
    ${
      pending.length
        ? `<table class="ssot-tbl om-pend-t"><thead><tr><th>專案</th><th>里程碑</th><th>目標日</th><th>驗收方式</th><th>負責</th></tr></thead><tbody>${pending
            .map(m => {
              const p = P(m.projectId) || {};
              const r = { kind: 'milestone', id: m.id, title: m.title, parent: m.id, derivedFrom: m.derivedFrom || '' };
              const can = omCanDate(r);
              const editing = S.omSetDate === m.id;
              return `<tr class="ssot-r${editing ? ' on' : ''}" data-om-pend="${esc(m.id)}"><td>${esc(p.t || '—')}</td><td><button type="button" class="om-plink" ${bind('click', () => {
                S.omSel = 'ms:' + m.id;
                S.omOpen = true;
                render();
              })}>${esc(m.title)}</button></td><td>${
                !can
                  ? '<span class="ssot-dim">—</span>'
                  : editing
                    ? `<input type="date" class="om-in om-setd" aria-label="${esc(m.title)} 的目標日" ${bind('change', (event, element) => {
                        if (!omIso(element.value)) return;
                        S.omSetDate = '';
                        omMoveDate(r, element.value, '日期待補 → ' + omMd(element.value));
                      })} ${bind('keydown', event => {
                        if (event.key === 'Escape') {
                          S.omSetDate = '';
                          render();
                        }
                      })}>`
                    : `<button type="button" class="om-setbtn" data-om-setdate="${esc(m.id)}" ${bind('click', () => {
                        S.omSetDate = m.id;
                        render();
                        setTimeout(() => {
                          const el = root.querySelector('.om-setd');
                          if (el) {
                            el.focus();
                            try {
                              el.showPicker();
                            } catch {
                              /* 沒有 showPicker 的瀏覽器就讓使用者點 */
                            }
                          }
                        }, 0);
                      })}>${svg('plus', 12)} 設日期</button>`
              }</td><td>${esc(m.accept || '—')}</td><td>${p.owner ? esc(person(p.owner)) : '<span class="ssot-dim">未指定</span>'}</td></tr>`;
            })
            .join('')}</tbody></table>`
        : '<div class="ssot-dim">沒有日期待補的里程碑</div>'
    }</div>`;
  const allRows = omRows();
  const sel = S.omOpen && S.omSel ? allRows.find(r => r.key === S.omSel) : null;
  const side = sel ? omInspector(sel) : '';
  const filters = ssotFilters({
    id: 'opGantt',
    drops: [
      {
        label: '專案',
        value: S.omGProj === 'active' ? 'active' : 'all',
        valueLabel: S.omGProj === 'active' ? '進行中 ' + active.length : '全部 ' + all.length,
        options: [
          { v: 'active', label: '進行中', hint: String(active.length) },
          { v: 'all', label: '全部', hint: String(all.length) }
        ],
        onPick: v => {
          S.omGProj = v || 'active';
          render();
        }
      },
      {
        label: '顯示',
        value: S.omGShow,
        valueLabel: S.omGShow === 'ms' ? '里程碑' : S.omGShow === 'oc' ? '活動' : '里程碑＋活動',
        options: [
          { v: 'both', label: '里程碑＋活動' },
          { v: 'ms', label: '里程碑' },
          { v: 'oc', label: '活動' }
        ],
        onPick: v => {
          S.omGShow = v || 'both';
          render();
        }
      },
      {
        label: '縮放',
        value: '',
        valueLabel: '',
        options: [
          { v: 'week', label: '週' },
          { v: 'month', label: '月' }
        ],
        onPick: v => {
          S.omGZoom = v || 'week';
          render();
        }
      }
    ].map(d => (d.label === '縮放' ? { ...d, value: S.omGZoom, valueLabel: S.omGZoom === 'month' ? '月' : '週' } : d)),
    search: { value: S.omQ, placeholder: '搜尋', onInput: v => ((S.omQ = v), render()) }
  });
  return `<div class="ssot-split${side ? ' open' : ''}"><div class="ssot-main om-gantt-main">
    <div class="om-head"><div><div class="ssot-cap">總表的甘特看法 · 只列有日期的專案、里程碑與活動</div><h3 class="om-title">專案時程</h3></div>
      <button class="btn pri sm" type="button" ${bind('click', () => opNew())}>${svg('plus', 13)} 新增</button></div>
    ${filters}
    <div class="om-gantt">${head}${rows || '<div class="ssot-empty">沒有符合的專案</div>'}</div>
    ${pendingTable}
  </div>${side}</div>`;
}
/** 菱形／活動拖曳改日期（按住左右拖；放開才寫入）。改不了的不給拖。 */
function omGanttDragAttrs(r, date, span) {
  if (!omCanDate(r)) return `title="${esc(r.derivedFrom ? '條文推導，日期鎖住' : '你不能改這一項的日期')}"`;
  return `data-om-drag="1" ${bind('pointerdown', (event, element) => omGanttDrag(event, element, r, date, span))}`;
}
function omGanttDrag(event, el, r, date, span) {
  if (event.button !== 0) return;
  const track = el.closest('.om-gt');
  if (!track) return;
  const px = track.getBoundingClientRect().width / span;
  const x0 = event.clientX;
  const left0 = parseFloat(el.style.left) || 0;
  let days = 0;
  let moved = false;
  const move = ev => {
    days = Math.round((ev.clientX - x0) / px);
    if (Math.abs(ev.clientX - x0) > 3) moved = true;
    if (!moved) return;
    omPopHide();
    el.classList.add('dragging');
    el.style.left = left0 + (days * 100) / span + '%';
    el.setAttribute('data-om-hint', omMd(omAdd(date, days)));
  };
  const up = () => {
    doc.removeEventListener('pointermove', move);
    doc.removeEventListener('pointerup', up);
    el.classList.remove('dragging');
    el.removeAttribute('data-om-hint');
    if (!moved || !days) {
      el.style.left = left0 + '%';
      return;
    }
    const row = omRowOf((r.kind === 'milestone' ? 'ms:' : 'oc:') + r.id);
    omMoveDate(row, omAdd(date, days), `甘特拖曳改日期：${omMd(date)} → ${omMd(omAdd(date, days))}`);
  };
  doc.addEventListener('pointermove', move);
  doc.addEventListener('pointerup', up);
}
function omGanttCard(m, anchor) {
  const p = P(m.projectId) || {};
  const tasks = (DB.issues || []).filter(t => t.msId === m.id);
  const tDone = tasks.filter(t => t.st === 'Done').length;
  const c = m.state !== 'done' && m.dueOn ? omClashOn(m.dueOn) : null;
  const sug = c && c.suggestion && c.suggestion.id === m.id ? c.suggestion : null;
  const others = c ? c.nodes.filter(n => n.id !== m.id).map(n => n.title).join('、') : '';
  const can = omCanDate({ kind: 'milestone', id: m.id });
  omPopShow(
    anchor,
    `<div class="om-np-h"><b>${esc(m.title)} · ${esc(omMd(m.dueOn))}</b>${m.derivedFrom ? `<span class="ssot-chip muted">${svg('lock', 10)} ${esc(m.derivedFrom)}</span>` : ''}</div>
    <div class="om-np-x">${esc([p.t, m.accept ? '驗收方式：' + m.accept : ''].filter(Boolean).join(' · '))}</div>
    <div class="om-np-x">底下工作 ${tDone} / ${tasks.length} 完成${p.owner ? ' · 負責 ' + esc(person(p.owner)) : ''}</div>
    ${c ? `<div class="om-np-sug">${svg('sparkles', 12)} 與「${esc(others)}」同日${sug ? '，建議' + esc(sug.to < sug.from ? '提前' : '延後') + '到 ' + esc(omMd(sug.to)) : ''}<em>${esc(OM_CLASH_RULE)}</em></div>` : ''}
    ${sug ? `<div class="om-np-a"><button class="btn sm pri" type="button" ${bind('click', () => {
      omPopHide();
      omApplyClash(sug);
    })}>套用：${esc(sug.label)}</button></div>` : ''}
    <div class="ssot-dim om-np-hint">${can ? '拖曳菱形改日期 · 點兩下開檢查器' : '日期鎖住 · 點兩下開檢查器'}</div>`,
    'gms:' + m.id
  );
}

/* ================================================================== */
/* O-06 節奏（原熱力）                                                  */
/* ================================================================== */
function omRhWeeks() {
  return weekStarts(omAdd(omMonday(TODAY), 21), 16);
}
/** 一個節奏在某一週的格子：已跑／跳過或改期／該跑沒跑（斷層）／未來／那一週沒有。 */
function omRhCell(r, w) {
  const occ = spine(w, omAdd(w, 6), { refTypes: ['session'] }).filter(i => String(i.refId).split('|')[0] === r.id);
  if (!occ.length) return { st: 'none', date: '' };
  const marks = occ.map(i => {
    const date = String(i.refId).split('|')[1] || i.date;
    const s = SESS(r.id, date);
    if (s && s.state === 'done') return { st: 'done', date, s };
    if (s && (s.state === 'skip' || s.state === 'moved')) return { st: 'skip', date, s };
    if (date >= TODAY) return { st: 'fut', date };
    return { st: 'miss', date };
  });
  return marks.find(m => m.st === 'miss') || marks.find(m => m.st === 'done') || marks.find(m => m.st === 'skip') || marks[0];
}
const OM_RH_TXT = { done: '已跑', skip: '跳過／改期', miss: '沒有標記', fut: '未來', none: '' };
function omRhRow(r, weeks, admin) {
  const cells = weeks.map(w => ({ w, ...omRhCell(r, w) }));
  const past = cells.filter(c => c.st !== 'none' && c.st !== 'fut');
  const done = past.filter(c => c.st === 'done').length;
  const pct = admin ? '—' : past.length ? Math.round((done / past.length) * 100) + '%' : '—';
  const next = spine(TODAY, omAdd(TODAY, 120), { refTypes: ['session'] }).find(i => String(i.refId).split('|')[0] === r.id);
  const open = S.omRhOpen && S.omRhOpen.split('|')[0] === r.id ? S.omRhOpen.split('|')[1] : '';
  const sub = [r.scope === 'personal' ? '個人' : '公司', (r.ownerIds || []).length === 1 ? person(r.ownerIds[0]) : '', typeof opRuleText === 'function' ? opRuleText(r) : '', r.derivedFrom || ''].filter(Boolean).join(' · ');
  const html = `<div class="om-rh-r${S.omRhSel === r.id ? ' on' : ''}" data-om-rh="${esc(r.id)}" ${bind('click', () => {
    S.omRhSel = r.id;
    S.omOpen = false;
    render();
  })}><div class="om-rh-l"><b title="${esc(r.title)}">${esc(r.title)}</b><span title="${esc(sub)}">${esc(sub)}</span></div><div class="om-rh-c">${cells
    .map(c => {
      const st = c.st === 'miss' && !S.omRhGap ? 'past' : c.st;
      const tip = c.date ? `W${spineIsoWeek(c.w)} · ${omMd(c.date)} ${r.title}：${OM_RH_TXT[c.st]}${c.st === 'miss' ? ' · 點格子補記' : c.st === 'done' || c.st === 'skip' ? ' · 點格子改' : ''}` : `W${spineIsoWeek(c.w)} · 這一週沒有`;
      const can = c.date && c.st !== 'fut' && c.st !== 'none';
      return `<span class="om-hc ${st}${open && open === c.date ? ' sel' : ''}" title="${esc(tip)}" ${can ? `role="button" tabindex="0" data-om-rh-cell="${esc(r.id + '|' + c.date)}" ${bind('click', event => {
        event.stopPropagation();
        S.omRhOpen = S.omRhOpen === r.id + '|' + c.date ? '' : r.id + '|' + c.date;
        render();
      })}` : ''}></span>`;
    })
    .join('')}</div><span class="om-rh-p${!admin && past.length && done / past.length < 0.8 ? ' bad' : ''}">${pct}</span><span class="om-rh-n">${next ? esc(omMd(next.date)) : '—'}</span></div>`;
  return html + (open ? omRhFill(r, open) : '');
}
/** 點格子：列內展開補記那一次（O-06 ①）。走總表同一條 omSetStatus，從不刪紀錄。 */
function omRhFill(r, date) {
  const item = spine(date, date, { refTypes: ['session'] }).find(i => i.refId === r.id + '|' + date);
  const base = omRowOf('rh:' + r.id);
  if (!item || !base) return '';
  const row = { ...base, occ: item, date };
  row.st = omStatus(row);
  const s = SESS(r.id, date);
  const can = omCanStatus(row);
  const btn = (v, nm) => `<button class="btn sm${row.st.v === v ? ' pri' : ''}" type="button" data-om-rh-mark="${v}" ${can ? '' : 'disabled'} ${bind('click', event => {
    event.stopPropagation();
    S.omRhOpen = '';
    omSetStatus(row, v, '');
  })}>${nm}</button>`;
  return `<div class="om-rh-fill" data-om-rh-fill="${esc(r.id + '|' + date)}"><span>補記 ${esc(omMd(date))} ${esc(omWd(date))} 這一次：</span>${btn('done', '已跑')}${btn('skip', '跳過')}<button class="btn sm" type="button" ${can ? '' : 'disabled'} ${bind('click', event => {
    event.stopPropagation();
    formSession(r.id, date);
  })}>改期或寫紀錄…</button>${s && s.note ? `<span class="ssot-dim">紀錄：${esc(String(s.note).slice(0, 40))}</span>` : ''}${can ? '' : '<span class="ssot-dim">你不能改這個節奏</span>'}</div>`;
}
function omRhythmView() {
  const weeks = omRhWeeks();
  const q = (S.omQ || '').trim().toLowerCase();
  const pick = r => (!S.omRhScope || (r.scope || 'company') === S.omRhScope) && (!S.omRhWho || (r.ownerIds || []).includes(S.omRhWho)) && (!q || String(r.title).toLowerCase().includes(q));
  const rhythms = (DB.rhythms || []).filter(r => r.active !== false && pick(r));
  const ritual = rhythms.filter(r => (r.kind || 'ritual') !== 'admin');
  const admin = rhythms.filter(r => r.kind === 'admin');
  // 週次每三格寫一次，跨三格（窄欄也放得下「W37」）
  const n = weeks.length;
  const headCells = weeks
    .map((w, i) => {
      if (i % 3 !== 0) return '';
      // 最後一格不夠三欄寬：往左借兩欄、靠右對齊（字的右緣就是那一週）
      const last = i + 3 > n;
      return `<span class="om-wk${last ? ' end' : ''}" style="grid-column:${last ? n - 2 : i + 1} / span 3">W${spineIsoWeek(w)}</span>`;
    })
    .join('');
  const head = `<div class="om-rh-r head"><div class="om-rh-l"></div><div class="om-rh-c">${headCells}</div><span class="om-rh-p">履行</span><span class="om-rh-n">下一次</span></div>`;
  const load = (DB.projects || [])
    .filter(p => !OM_CLOSED.test(String(p.st || p.status || '')))
    .map(p => {
      let tot = 0;
      const cells = weeks
        .map(w => {
          const to = omAdd(w, 6);
          const n =
            (DB.issues || []).filter(t => t.p === p.id && (t.due || t.done) >= w && (t.due || t.done) <= to).length +
            (DB.milestones || []).filter(m => m.projectId === p.id && m.dueOn >= w && m.dueOn <= to).length * 2;
          tot += n;
          return `<span class="om-hc b${n === 0 ? 0 : n <= 1 ? 1 : n <= 2 ? 2 : n <= 4 ? 3 : 4}" title="${esc(`W${spineIsoWeek(w)} · ${p.t}：${n}`)}"></span>`;
        })
        .join('');
      return `<div class="om-rh-r flat"><div class="om-rh-l"><b title="${esc(p.t)}">${esc(p.t)}</b></div><div class="om-rh-c">${cells}</div><span class="om-rh-p">${tot}</span><span class="om-rh-n"></span></div>`;
    })
    .join('');
  let occTot = 0;
  const occCells = weeks
    .map(w => {
      const to = omAdd(w, 6);
      let n = 0;
      (DB.occasions || []).forEach(o => {
        for (let d = o.onDate; d && d <= (o.endOn || o.onDate); d = omAdd(d, 1)) if (d >= w && d <= to) n++;
      });
      occTot += n;
      return `<span class="om-hc b${n === 0 ? 0 : n === 1 ? 1 : n === 2 ? 2 : n <= 3 ? 3 : 4}" title="${esc(`W${spineIsoWeek(w)} · 活動佔用 ${n} 天`)}"></span>`;
    })
    .join('');
  const sel = S.omRhSel ? RH(S.omRhSel) : null;
  const rows = omRows();
  const selRow = S.omOpen && S.omSel ? rows.find(r => r.key === S.omSel) : null;
  const side = selRow ? omInspector(selRow) : sel ? omRhInspector(sel, weeks) : '';
  const people = Object.keys(DB.people || {});
  const filters = ssotFilters({
    id: 'opRhythm',
    drops: [
      {
        label: '歸屬',
        value: S.omRhScope || 'all',
        valueLabel: S.omRhScope === 'company' ? '公司' : S.omRhScope === 'personal' ? '個人' : '公司＋個人',
        options: [
          { v: 'all', label: '公司＋個人' },
          { v: 'company', label: '公司' },
          { v: 'personal', label: '個人' }
        ],
        onPick: v => {
          S.omRhScope = v === 'all' ? '' : v;
          render();
        }
      },
      { label: '參與', value: S.omRhWho || 'all', valueLabel: S.omRhWho ? person(S.omRhWho) : '全部', options: [{ v: 'all', label: '全部' }, ...people.map(k => ({ v: k, label: person(k) }))], onPick: v => ((S.omRhWho = v === 'all' ? '' : v), render()) },
      {
        label: '疊加',
        value: S.omRhGap ? 'gap' : 'none',
        valueLabel: S.omRhGap ? '斷層' : '無',
        options: [
          { v: 'gap', label: '斷層' },
          { v: 'none', label: '無' }
        ],
        onPick: v => ((S.omRhGap = v === 'gap'), render())
      }
    ],
    search: { value: S.omQ, placeholder: '搜尋', onInput: v => ((S.omQ = v), render()) }
  });
  const empty = !rhythms.length && !(DB.projects || []).length;
  return `<div class="ssot-split${side ? ' open' : ''}"><div class="ssot-main om-rh-main">
    <div class="om-head"><div><div class="ssot-cap">原「熱力」 · 近 16 週（W${spineIsoWeek(weeks[0])}–W${spineIsoWeek(weeks[weeks.length - 1])}）</div><h3 class="om-title">節奏有沒有照跑</h3></div>
      <button class="btn pri sm" type="button" ${bind('click', () => formRhythm(null, TODAY))}>${svg('plus', 13)} 新增節奏</button></div>
    ${filters}
    ${
      empty
        ? '<div class="ssot-empty">建立節奏、專案或活動之後，這裡會把它們疊在同一個時間軸上。</div>'
        : `<div class="om-rh">${head}
      ${ritual.length ? `<div class="om-rh-g ok">節奏（會議／習慣）</div>${ritual.map(r => omRhRow(r, weeks, false)).join('')}` : ''}
      ${admin.length ? `<div class="om-rh-g">行政週期（只提醒，不算履行率）</div>${admin.map(r => omRhRow(r, weeks, true)).join('')}` : ''}
      ${load ? `<div class="om-rh-g pri">專案負載 · 每週到期＋完成件數（里程碑算 2）</div>${load}` : ''}
      <div class="om-rh-g">活動佔用 · 每週天數</div><div class="om-rh-r flat"><div class="om-rh-l"><b>活動</b></div><div class="om-rh-c">${occCells}</div><span class="om-rh-p">${occTot} 天</span><span class="om-rh-n"></span></div>
      <div class="om-leg"><span><i class="done"></i>已跑</span><span><i class="miss"></i>該跑沒跑（斷層）</span><span><i class="skip"></i>跳過／改期</span><span><i class="fut"></i>未來</span></div>
    </div>`
    }
  </div>${side}</div>`;
}
function omRhInspector(r, weeks) {
  const cells = weeks.map(w => omRhCell(r, w)).filter(c => c.st !== 'none' && c.st !== 'fut');
  const done = cells.filter(c => c.st === 'done').length;
  const recent = [
    ...spine(TODAY, omAdd(TODAY, 60), { refTypes: ['session'] })
      .filter(i => String(i.refId).split('|')[0] === r.id)
      .slice(0, 1)
      .map(i => ({ date: String(i.refId).split('|')[1] || i.date, st: 'fut' })),
    ...(DB.sessions || [])
      .filter(s => s.rhythmId === r.id && s.occurrenceDate < TODAY)
      .sort((a, b) => (a.occurrenceDate < b.occurrenceDate ? 1 : -1))
      .slice(0, 3)
      .map(s => ({ date: s.occurrenceDate, st: s.state === 'done' ? 'done' : 'skip', s }))
  ];
  const ag = S.omAgenda[r.id];
  const canEdit = omCanRhythmOwner(r);
  const agenda = `<div class="om-ag" data-om-agenda="${esc(r.id)}"><div class="om-ag-h">${svg('sparkles', 13)}<b>AI 建議帶到會議的議題</b><button class="btn sm" type="button" ${ag && ag.busy ? 'disabled' : ''} ${bind('click', () => omAskAgenda(r))}>${
    ag && ag.busy ? '整理中…' : ag ? '重新建議' : '請 AI 建議'
  }</button></div>${
    ag && ag.topics
      ? ag.topics.length
        ? ag.topics.map(t => `<div class="om-ag-t"><span>${esc(t.text)}</span>${t.source ? `<button type="button" class="ssot-src" ${bind('click', () => (t.source.kind === 'journal' ? ssotOpenSource(t.source) : omNode('all')))}>${svg('link', 12)} ${esc(t.source.label)}</button>` : ''}</div>`).join('') +
          `<div class="ssot-dim">只是建議，不會寫進節奏或紀錄${ag.mock ? '（示範模式）' : ''}</div>`
        : '<div class="ssot-dim">目前沒有需要特別帶到會議的事</div>'
      : '<div class="ssot-dim">只讀圓展空間日誌與總表；結果是建議、不寫入</div>'
  }</div>`;
  return `<aside class="ssot-insp om-insp om-rhi" aria-label="節奏檢查器" data-om-rh-insp="${esc(r.id)}">
    <div class="ssot-insp-crumb">${svg('refresh', 12)} 節奏 · ${r.scope === 'personal' ? '個人' : '公司'}${
      canEdit
        ? `<button class="om-full" type="button" data-om-rh-edit ${bind('click', () => {
            // 第 36 輪：規則在節奏規則檢查器（O-08）就地改，不再開表單
            S.omSel = 'rh:' + r.id;
            S.omOpen = true;
            render();
          })}>編輯規則 ${svg('chevronRight', 12)}</button>`
        : ''
    }<button class="btn sm" type="button" aria-label="關閉檢查器" ${bind('click', () => {
      S.omRhSel = '';
      render();
    })}>${svg('x', 13)}</button></div>
    <h4>${esc(r.title)}</h4>
    <dl class="ssot-kv">
      <dt>規則</dt><dd>${esc(typeof opRuleText === 'function' ? opRuleText(r) : r.rrule || '—')}</dd>
      <dt>參與</dt><dd>${(r.ownerIds || []).length ? esc((r.ownerIds || []).map(person).join('、')) : '—'}</dd>
      <dt>記錄</dt><dd>${esc(r.record || r.recordKind || '質性紀錄')}</dd>
      <dt>履行</dt><dd>${r.kind === 'admin' ? '只提醒，不算履行率' : `近 16 週 ${done} / ${cells.length}`}</dd>
    </dl>
    <div class="om-rec"><div class="om-rec-h">最近幾次</div>${
      recent
        .map(x => `<div class="om-rec-i"><b>${esc(omMd(x.date))} ${esc(omWd(x.date).slice(1))}</b><span class="ssot-chip ${x.st === 'done' ? 'ok' : 'muted'}">${x.st === 'done' ? '已跑' : x.st === 'fut' ? '待跑' : x.s && x.s.state === 'moved' ? '改期' : '跳過'}</span>${
          x.s && x.s.note ? `<span class="om-rec-x">${esc(String(x.s.note).slice(0, 80))}</span>` : ''
        }</div>`)
        .join('') || '<div class="ssot-dim">還沒有紀錄</div>'
    }</div>
    ${agenda}
    ${ssotNotes({ parent: r.id }, { placeholder: '加備註…　@ 提及、/ 叫 AI' })}
  </aside>`;
}
/** 會議議題：呼叫公司 AI（只讀圓展空間日誌），結果只放在檢查器，不寫入（預檢 B5）。預覽模式用規則示範。 */
async function omAskAgenda(r) {
  S.omAgenda[r.id] = { busy: true };
  render();
  try {
    if (initialState.dataSource !== 'database') {
      const topics = [];
      omClashes(TODAY, omAdd(TODAY, 45))
        .slice(0, 2)
        .forEach(c => topics.push({ text: `${omMd(c.date)} 有 ${c.nodes.length} 個關鍵節點撞在一起（${c.nodes.map(n => n.title).join('、')}），要不要錯開？`, source: { kind: 'master', label: '總表 · 衝期' } }));
      (DB.issues || [])
        .filter(t => t.st !== 'Done' && t.due && t.due < TODAY)
        .slice(0, 2)
        .forEach(t => topics.push({ text: `「${t.t}」已過到期日 ${omMd(t.due)}，確認新的日期`, source: { kind: 'master', label: '總表 · 逾期' } }));
      (DB.issues || [])
        .filter(t => t.st !== 'Done' && t.blocker)
        .slice(0, 2)
        .forEach(t => topics.push({ text: `「${t.t}」卡在：${t.blocker}`, source: { kind: 'master', label: '總表 · 卡點' } }));
      (DB.milestones || [])
        .filter(m => m.state !== 'done' && m.dueOn && m.dueOn >= TODAY && m.dueOn <= omAdd(TODAY, 21))
        .slice(0, 2)
        .forEach(m => topics.push({ text: `${omMd(m.dueOn)}「${m.title}」要到了，確認驗收準備`, source: { kind: 'master', label: '總表 · 里程碑' } }));
      S.omAgenda[r.id] = { topics, mock: true };
      return;
    }
    const res = await fetch('/api/company/operating/ai/rhythm-agenda', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rhythmId: r.id }) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      S.omAgenda[r.id] = null;
      return toast(esc((body && body.error) || 'AI 沒有完成，請再試一次'));
    }
    S.omAgenda[r.id] = { topics: Array.isArray(body.topics) ? body.topics : [], mock: !!body.mock };
  } catch {
    S.omAgenda[r.id] = null;
    toast('連不上伺服器，AI 沒有完成');
  } finally {
    render();
  }
}

/* ================================================================== */
/* 示範資料（只在 showcase 的純示範資料上補；不得含帳號、手機、email）    */
/* ================================================================== */
if (demoInjectAllowed()) {
  const find = t => (DB.issues || []).find(i => i.t === t);
  const ms = t => (DB.milestones || []).find(m => m.title === t);
  const inv = find('邀請函模組');
  const rep = find('驗收報告送審');
  const dev = find('develop interface and tenant test');
  const pos = find('10 月發表計劃簡報海報整理');
  const edu = find('教育訓練簡報定稿');
  const data = find('彙整導入後 30 日成效數據');
  const m03 = ms('M03 內部驗收');
  const notes = DB.objectComments || (DB.objectComments = []);
  const has = id => notes.some(n => n.id === id);
  const day = n => omAdd(TODAY, n);
  // 邀請函模組只補來源（備註數與最新一則維持原本的示範，第 1 輪的檢查以它為準）
  if (inv) {
    const ai1 = notes.find(n => n.id === 'NOTE-DEMO-AI1');
    if (ai1 && !ai1.source) Object.assign(ai1, { day: day(-2), source: { kind: 'journal', ref: 'yz', day: day(-2), line: 2, quote: '邀請函模組等設計稿' } });
  }
  if (rep && !has('NOTE-R21-2')) {
    notes.push(
      { id: 'NOTE-R21-2', parent: rep.id, w: 'lily', x: '送審版本已寄出，客戶窗口是王經理。', ts: '16:20:00', day: day(-2) },
      { id: 'NOTE-R21-3', parent: rep.id, w: 'yz', x: '狀態「進行中」→「審核中」', ts: '16:25:00', day: day(-2), kind: 'change' },
      { id: 'NOTE-R21-4', parent: rep.id, w: 'ai', x: 'W37 實況訪談：Lily 進度信心 4 / 5，卡點是「等客戶簽回（等外部）」。', ts: '10:02:00', day: day(-1), aiNote: true, confirmed: true, subject: 'lily', source: { kind: 'interview', ref: 'W37 · Lily · 第 2、4 題', day: day(-1) } },
      { id: 'NOTE-R21-5', parent: rep.id, w: 'ai', x: '客戶說週三前簽回；沒簽回就建議到期改 ' + omMd(day(11)) + '，並帶到月營運會議。', ts: '09:12:00', day: TODAY, aiNote: true, source: { kind: 'journal', ref: 'lily', day: day(-1), line: 1, quote: '驗收單客戶說週三前簽回' }, suggest: { field: 'due', value: day(11), label: '到期改 ' + omMd(day(11)) } }
    );
  }
  if (m03 && !has('NOTE-R21-6')) notes.push({ id: 'NOTE-R21-6', parent: m03.id, w: 'lily', x: '走查清單 9/24 先跑一輪。', ts: '11:40:00', day: TODAY });
  // 節奏歷史（O-06 要看得到已跑／斷層／跳過）：示範節奏的起始日往前推 16 週，補上過去每一次的紀錄
  if (!DB.__omR21Rh) {
    DB.__omR21Rh = true;
    DB.sessions = DB.sessions || [];
    let firstRitual = true;
    (DB.rhythms || []).forEach(r => {
      if (!r.dtstart || r.dtstart < omAdd(TODAY, -100)) return;
      const orig = r.dtstart;
      r.dtstart = omAdd(orig, -16 * 7);
      // 往前推只補「過去」：今天到原本起始日之間若多出新的一次，就不推（未來的資料不能變）
      const leak = orig > TODAY && spine(TODAY, omAdd(orig, -1), { refTypes: ['session'] }).some(i => String(i.refId).split('|')[0] === r.id);
      if (leak) {
        r.dtstart = orig;
        return;
      }
      const occ = spine(omAdd(TODAY, -16 * 7), omAdd(TODAY, -1), { refTypes: ['session'] }).filter(i => String(i.refId).split('|')[0] === r.id);
      const ritual = r.kind !== 'admin';
      occ.forEach((i, k) => {
        const date = String(i.refId).split('|')[1] || i.date;
        if (SESS(r.id, date)) return;
        // 第一個會議類節奏留一格沒標（斷層）；其他都跑了
        if (ritual && firstRitual && k === 1) return;
        DB.sessions.push({ id: 'SE-R21-' + r.id + '-' + k, rhythmId: r.id, occurrenceDate: date, state: 'done', movedTo: '', note: k === occ.length - 1 ? '決定下個月的里程碑與 WIP 上限' : '', audio: '', author: (r.ownerIds || [])[0] || 'yz' });
      });
      if (ritual && occ.length) firstRitual = false;
    });
  }
}

/**
 * O-07 照 after：衝期建議是備註串裡的一則「AI 備註」（紫色、附規則來源、套用／不要），不是串外的紅色卡片。
 * 這一則是規則即時算出來的（不存進資料庫），所以放在串的最上面；套用／不要沿用衝期卡的 omApplyClash／omIgnoreClash。
 */
function omMsNotesWithClash(r, m, clash) {
  const notes = ssotNotes({ parent: r.parent }, { onApply: ai => omApplySuggestion(r, ai), placeholder: '加備註…　@ 提及、/ 叫 AI' });
  const s = clash && clash.suggestion && clash.suggestion.id === m.id ? clash.suggestion : null;
  if (!s || SSOT.noteFilter === 'human') return notes;
  const others = clash.nodes.filter(n => n.id !== m.id).map(n => n.title).join('、');
  const item = `<div class="ssot-n ai" data-note-kind="ai" data-om-clash="${esc(clash.date)}"><span class="ssot-av ai" aria-hidden="true">${svg('sparkles', 12)}</span><div class="ssot-n-b">
      <div class="ssot-n-h"><b>AI</b><span class="ssot-chip info">AI 備註</span><span class="ssot-n-t">${esc(ssotMd(TODAY))}</span></div>
      <div class="ssot-n-x">跟「${esc(others)}」同一天，${esc(s.text)}</div>
      <span class="ssot-src" title="${esc(OM_CLASH_RULE)}">${svg('link', 12)} ${esc(OM_CLASH_RULE)}</span>
      <span class="ssot-n-acts"><button class="btn sm pri" type="button" data-om-apply-clash="${esc(s.key)}" ${bind('click', event => {
        event.stopPropagation();
        omApplyClash(s);
      })}>套用：${esc(s.label)}</button><button class="btn sm" type="button" ${bind('click', event => {
        event.stopPropagation();
        omIgnoreClash(s);
      })}>不要</button></span></div></div>`;
  return notes.replace('<div class="ssot-nl">', '<div class="ssot-nl">' + item).replace(/<div class="ssot-dim ssot-n-empty">[^<]*<\/div>/, '');
}
