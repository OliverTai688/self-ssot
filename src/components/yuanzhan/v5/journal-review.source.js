/* ==================================================================
   日誌 › 回顧（新版介面第 8 輪 · docx J-10）

   回顧的工作是「比較」與「找某天」：表格為主、右側預覽（DP2／DP3）。
     ① 視圖：雙軌（預設）｜敘事流｜任務 —— 在標題列右邊（journal-shell 掛上去）。
     ② 篩選：本週（近 7 天）、近 14 天、全部；成員；有物件；搜尋內文。
     ③ 雙軌：一天一列、兩人各一格：第一個物件膠囊（＋N）與兩行摘要；沒寫顯示「沒有寫」。
     ④ 選中那一列（＝日期列上的那一天，S.jday）有「到這一天」；雙擊一列也是。
     ⑤ 右側「那天」：兩人那天的唯讀預覽，主按鈕「到這一天」（在那天的畫布可補記）。
     -b 任務：統計（議題／任務、已結案、逾期任務、未排期）＋分組表；右側檢查器依角色給動作
        （建立者：同意並結案、繼續討論 —— 沿用 agenda-object 的 agConcHtml）。
   敘事流保留給想一路讀的人（每天完整唯讀內容，文件物件可收合）。

   讀的是 journals[space] 這本總帳（兩個席位一起取），不是 DB.journal 那個一次只回一個人的 getter。
   回顧唯讀：要改就「到這一天」，那天的畫布可以補記。
   ================================================================== */

let jrView = 'dual';   // dual | flow | task
let jrWho = 'all';     // all | <席位 key>
let jrSpan = 14;       // 天；0 = 全部
let jrObj = false;     // 只看有物件的日子
let jrQ = '';          // 搜尋內文
let jrTask = '';       // 任務視圖選中的那一筆
let jrMemOpen = false;

const JR_SPANS = [[7, '本週', '近 7 天'], [14, '近 14 天', ''], [0, '全部', '']];

/* ---------- 資料 ---------- */

/** 這個空間裡有日誌的席位。個人空間只有自己，圓展空間是所有席位（沒寫的人也要看得到「沒有寫」）。 */
function jrMembers() {
  if (space === 'personal') return [DB.me];
  const book = journals[space] || {};
  return [...new Set([...Object.keys(DB.people || {}), ...Object.keys(book)])];
}
function jrBook(who) { return (journals[space] || {})[who] || {}; }
function jrShown() { return jrWho === 'all' ? jrMembers() : jrMembers().filter(w => w === jrWho); }

/** 一則日誌有沒有實際內容。只有空白段落的那天不該佔一整塊版面。 */
function jrHasBody(d) {
  return !!d && (d.blocks || []).some(b => b.t === 'obj' || b.t === 'divider' || (b.text || '').trim() || (b.refs && b.refs.length));
}
/** 只有標題符號、沒有內容的那種（只有 `#` 的一天）。 */
function jrIsHollow(d) {
  if (!d) return false;
  const body = (d.blocks || []).filter(b => b.t === 'obj' || b.t === 'divider' || (b.text || '').trim() || (b.refs && b.refs.length));
  return body.length > 0 && body.every(b => TEXTY(b.t) && /^#+$/.test((b.text || '').trim()));
}
function jrCut() { return jrSpan ? dadd(TODAY, -(jrSpan - 1)) : ''; }
/** 一天裡某人寫的所有字（搜尋用）：日誌行＋嵌著的物件名稱。 */
function jrDayText(w, day) {
  const d = jrBook(w)[day];
  if (!d) return '';
  return (d.blocks || []).map(b => b.t === 'obj' && b.obj ? jcObjName(b.obj) : String(b.text || '')).join(' ');
}
/** 至少有一個人真的寫了東西的日子，新的在前（「全部」用）。 */
function jrDays() {
  const cut = jrCut();
  const set = new Set();
  jrShown().forEach(w => Object.keys(jrBook(w)).forEach(day => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
    if (cut && day < cut) return;
    if (jrHasBody(jrBook(w)[day])) set.add(day);
  }));
  return [...set].sort().reverse();
}
/** 雙軌要列的日子：有期間時期間內每一天都列（空白的那天也要看得到「沒有寫」）；再套「有物件」與搜尋。 */
function jrDayList() {
  let days;
  if (jrSpan) { days = []; for (let d = TODAY, n = 0; n < jrSpan; d = dadd(d, -1), n++) days.push(d); }
  else days = jrDays();
  if (jrObj) days = days.filter(d => jrShown().some(w => (jrBook(w)[d]?.blocks || []).some(b => b.t === 'obj' && b.obj)));
  const q = jrQ.trim().toLowerCase();
  if (q) days = days.filter(d => jrShown().some(w => jrDayText(w, d).toLowerCase().includes(q)));
  return days;
}
function jrCount(who) {
  return Object.keys(jrBook(who)).filter(day => jrHasBody(jrBook(who)[day])).length;
}

/* ---------- 同步狀態（標題列「已保存」的位置）---------- */

/**
 * 只講真的。`OP_LIVE` 為假時（prototype／showcase）根本沒有同步管道，
 * 這時顯示「已同步」是騙人的 —— 跟 opPaintStatus() 在非 database 模式直接不畫徽章是同一個判斷。
 */
function jrSyncBar() {
  if (!OP_LIVE) return `<span class="jr-sync off" title="沒有連資料庫，這一頁不會同步，也不會保存">${svg('bolt', 12)}<b>原型模式</b></span>`;
  const label = { idle: '已保存', sending: '保存中…', error: '未保存', conflict: '有衝突', stale: '有新變更' }[OP_STATUS] || OP_STATUS;
  const bad = OP_STATUS === 'error' || OP_STATUS === 'conflict';
  const warn = OP_STATUS === 'stale';
  const pending = OP_QUEUE.length;
  return `<span class="jr-sync ${bad ? 'bad' : warn ? 'warn' : 'ok'}" title="${esc((OP_STATUS_NOTE ? OP_STATUS_NOTE + ' · ' : '') + '版本 ' + OP_VERSION)}">${svg(bad ? 'warn' : 'check', 12)}<b>${esc(label)}</b>${pending ? `<span class="jr-pend">待送出 ${pending} 筆</span>` : ''}<button type="button" class="jr-sync-r" aria-label="檢查更新" title="檢查更新" ${bind('click', () => opCheckRemoteVersion())}>${svg('refresh', 11)}</button></span>`;
}

/* ---------- 篩選列 ---------- */

function jrSpanLabel() { const s = JR_SPANS.find(x => x[0] === jrSpan) || JR_SPANS[1]; return s[2] || s[1]; }
function jrWhoLabel() { return jrWho === 'all' ? (jrMembers().length > 1 ? '兩人' : '只有你') : person(jrWho); }
function jrFilters() {
  const members = jrMembers();
  const chip = (on, label, fn, attr, title) => `<button type="button" class="ssot-fc${on ? ' on' : ''}" aria-pressed="${!!on}" ${attr || ''}${title ? ` title="${esc(title)}"` : ''} ${bind('click', fn)}>${label}</button>`;
  const spans = JR_SPANS.map(([n, nm, tip]) => chip(jrSpan === n, esc(nm), () => jrSet('span', n), `data-jr-span="${n}"`, tip)).join('');
  const menu = jrMemOpen ? `<div class="jd-menu" role="menu">${[['all', members.length > 1 ? '兩人' : '全部'], ...members.map(w => [w, person(w)])].map(([k, nm]) => `<button type="button" role="menuitemradio" aria-checked="${jrWho === k}" class="jd-mi${jrWho === k ? ' on' : ''}" data-jr-who="${esc(k)}" ${bind('click', () => { jrMemOpen = false; jrSet('who', k); })}>${k === 'all' ? '' : rqAv(k)} ${esc(nm)}${jrWho === k ? svg('check', 12) : ''}</button>`).join('')}</div>` : '';
  const who = members.length > 1 ? `<div class="jr-mem">${chip(jrWho !== 'all', svg('users', 12) + ' 成員' + (jrWho === 'all' ? '' : '：' + esc(jcShort(jrWho))), () => { jrMemOpen = !jrMemOpen; render(); }, 'data-jr-mem aria-haspopup="menu"')}${menu}</div>` : '';
  const hasObj = jrEff() === 'task' ? '' : chip(jrObj, svg('layers', 12) + ' 有物件', () => jrSet('obj', !jrObj), 'data-jr-obj');
  return `<div class="ssot-filters jr-filters" role="toolbar" aria-label="篩選">${spans}<span class="ssot-fsp"></span>${who}${hasObj}<label class="ssot-fs">${svg('search', 13)}<input type="search" data-jr-q value="${esc(jrQ)}" placeholder="${jrEff() === 'task' ? '搜尋標題與結論' : '搜尋內文'}" aria-label="搜尋內文" ${bind('input', (event, element) => { if (event.isComposing) return; jrSetQ(element); })} ${bind('compositionend', (event, element) => jrSetQ(element))}></label></div>`;
}
function jrSetQ(element) {
  jrQ = element.value;
  const caret = element.selectionStart;
  render();
  const el = root.querySelector('[data-jr-q]');
  if (el) { el.focus(); try { el.setSelectionRange(caret, caret); } catch { /* type=search 不一定支援 */ } }
}
function jrSet(k, v) {
  if (k === 'who') jrWho = v;
  else if (k === 'span') jrSpan = v;
  else if (k === 'view') jrView = v;
  else if (k === 'obj') jrObj = !!v;
  render();
}

/* ---------- 共用：一天的內容 ---------- */

function jrBlockHtml(b) {
  if (b.t === 'divider') return `<div class="eb ind${b.ind}"><div class="eb-div"></div></div>`;
  if (b.t === 'obj') return `<div class="eb ind${b.ind}">${objHtml(b)}</div>`;
  if (!(b.text || '').trim()) return '';
  const bul = b.t === 'p' && b.ind > 0 ? '<span class="eb-bul">·</span>' : '';
  const ck = b.t === 'todo' ? `<span class="eb-ck ${b.done ? 'on' : ''}">${svg('check')}</span>` : '';
  return `<div class="eb ind${b.ind} ${stkOf(b) ? 'stk-on' : ''} ${lkHas(b) ? 'has-links' : ''}" data-t="${b.t}">${bul}${ck}<div class="eb-tx ${b.done ? 'done' : ''}">${esc(b.text)}</div>${stkHtml(b)}${lkRoChips(b)}</div>`;
}
function jrBody(d) { return `<div class="doc jr-doc">${(d.blocks || []).map(jrBlockHtml).join('')}</div>`; }

/**
 * 到這一天：停在「今天」分頁的那一天（在那天的畫布可以補記）。看的是同事那一格就並排那個人。
 * 不把 journalAuthor 指到對方 —— 那樣 DB.journal 會變成對方那一本，自動保存就會拿錯本子比對
 * （2026-10-06 事故，check-journal-space-switch 守著）。
 */
function jrGoto(day, who) {
  saveJournalDraft();
  S.jday = day;
  journalAuthor = DB.me;
  if (space === 'team' && who && who !== DB.me && DB.people[who]) { JD.peer = who; JD.view = 'side'; }
  JD.arrive = null;
  setTab(0);
}
function jrPick(day) {
  if (S.jday === day) return;
  saveJournalDraft();
  S.jday = day;
  render();
}

/* ---------- 雙軌：一天一列、兩人各一格 ---------- */

function jrSpanOf(day) {
  const shown = jrShown();
  const starts = shown.map(w => jcStartAt(w, day)).filter(Boolean).sort();
  const closes = shown.map(w => DB.dayClose?.[w]?.[day]).filter(Boolean).sort();
  if (!starts.length) return '—';
  return starts[0] + '–' + (closes.length ? closes[closes.length - 1] : '');
}
/** 一格：第一個物件膠囊（＋N）、兩行摘要。hover 膠囊看那天所有物件。 */
function jrCell(w, day, extra) {
  const d = jrBook(w)[day];
  if (!jrHasBody(d)) return `<td class="jr-c" data-jr-who="${esc(w)}"><span class="jr-none">沒有寫</span>${extra || ''}</td>`;
  const objs = (d.blocks || []).filter(b => b.t === 'obj' && b.obj);
  const lines = (d.blocks || []).filter(b => TEXTY(b.t) && String(b.text || '').trim() && !/^#+$/.test(String(b.text).trim())).slice(0, 2).map(b => String(b.text).trim());
  let chip = '';
  if (objs.length) {
    const [nm, cls] = jcObjChip(objs[0].obj);
    const all = objs.map(b => jcObjChip(b.obj)[0] + '：' + jcObjName(b.obj)).join('\n');
    chip = `<div class="jr-ob" title="${esc(all)}"><span class="chip ${cls}">${esc(nm)}</span><span class="jr-ob-t">${esc(jcObjName(objs[0].obj))}</span>${objs.length > 1 ? `<em>+${objs.length - 1}</em>` : ''}</div>`;
  }
  return `<td class="jr-c" data-jr-who="${esc(w)}"><div class="jr-card">${chip}${lines.map(l => `<div class="jr-l" title="${esc(l)}">${esc(l)}</div>`).join('')}${!chip && !lines.length ? '<div class="jr-l jr-dim">（只有分隔線或空白）</div>' : ''}</div>${extra || ''}</td>`;
}
function jrDual() {
  const shown = jrShown(), days = jrDayList();
  if (!days.length) return `<div class="ssot-empty">這段期間沒有符合的日子。${jrQ || jrObj ? ` <button type="button" class="jd-link" ${bind('click', () => { jrQ = ''; jrObj = false; render(); })}>清除條件</button>` : ''}</div>`;
  const head = `<thead><tr><th class="jr-dcol">日期</th>${shown.map(w => `<th data-min="200">${rqAv(w)} ${esc(person(w))}</th>`).join('')}</tr></thead>`;
  const rows = days.map(day => {
    const on = day === S.jday;
    const go = on ? `<button type="button" class="jd-link jr-go" data-jr-go ${bind('click', (event) => { event.stopPropagation(); jrGoto(day, ''); })}>到這一天</button>` : '';
    const cells = shown.map((w, i) => jrCell(w, day, i === shown.length - 1 ? go : '')).join('');
    return `<tr class="jr-row ssot-r${on ? ' on' : ''}${day === TODAY ? ' today' : ''}" data-jr-day="${day}" aria-selected="${on}" ${bind('click', () => jrPick(day))} ${bind('dblclick', () => jrGoto(day, ''))}><td class="jr-dcol"><b>${jdMD(day)} ${jcWeek(day)}</b><span>${esc(jrSpanOf(day))}</span></td>${cells}</tr>`;
  }).join('');
  return `<div class="ssot-tbl-wrap"><table class="ssot-tbl jr-tbl" data-jr-tbl="dual" aria-label="雙軌：一天一列">${head}<tbody>${rows}</tbody></table></div>`;
}

/* ---------- 敘事流：每天完整唯讀內容 ---------- */

function jrFlow() {
  const days = jrDayList().filter(day => jrShown().some(w => jrHasBody(jrBook(w)[day])));
  if (!days.length) return `<div class="ssot-empty">這段期間沒有日誌。換個期間，或到「今天」開始寫。</div>`;
  return days.map(day => {
    const cards = jrShown().map(w => {
      const d = jrBook(w)[day];
      if (!jrHasBody(d)) return '';
      const hollow = jrIsHollow(d);
      return `<div class="jr-entry ${hollow ? 'hollow' : ''}">
        <div class="jr-who">${rqAv(w)}<b>${esc(person(w))}</b>${w === DB.me ? '' : '<span class="jr-tag">同事</span>'}<span class="jr-gap"></span><button type="button" class="btn sm" ${bind('click', () => jrGoto(day, w))}>${svg('goto', 11)} 到這一天</button></div>
        ${hollow
          ? `<button type="button" class="jr-hollow" ${bind('click', (event, element) => element.nextElementSibling.classList.toggle('on'))}>${svg('chevronRight', 11)} 這天只有標題符號、沒有內容（點開看）</button><div class="jr-fold">${jrBody(d)}</div>`
          : jrBody(d)}
      </div>`;
    }).filter(Boolean).join('');
    return `<div class="jr-day jr-row" data-jr-day="${day}"><div class="jr-date"><span class="chip ${day === TODAY ? 'c-p' : 'c-n'}">${jdMD(day)} ${jcWeek(day)}</span><i class="jr-line"></i></div>${cards}</div>`;
  }).join('');
}

/* ---------- 任務：這段期間的議題與任務成一張表 ---------- */

function jrTaskList() {
  const cut = jrCut(), q = jrQ.trim().toLowerCase();
  return agAll().filter(d => {
    const st = agState(d);
    if (cut && (st.bornDay || d.day || '') < cut && st.doneAt) return false;
    if (jrWho !== 'all' && agResponsible(d) !== jrWho && d.author !== jrWho) return false;
    if (q && !(docObjectName(d) + ' ' + agConclusion(d) + ' ' + (st.proposal ? st.proposal.text : '')).toLowerCase().includes(q)) return false;
    return true;
  }).sort((a, b) => (agState(a).due || '9999').localeCompare(agState(b).due || '9999'));
}
function jrSrcLabel(id) {
  const s = typeof oiSourceIndex === 'function' ? oiSourceIndex()[id] : null;
  return s && s.day ? jdMD(s.day) + ' L' + s.line : '—';
}
function jrConcCell(d) {
  const st = agState(d);
  if (st.proposal) return `<span class="jr-prop">${svg('sparkles', 11)} ${esc(jcShort(st.proposal.by))} 提出：${esc(st.proposal.text.split('\n')[0].slice(0, 18))}</span>`;
  const c = agConclusion(d);
  return c ? esc(c.split('\n')[0].slice(0, 24)) : '<span class="jr-dim">—</span>';
}
function jrTaskView() {
  const list = jrTaskList();
  const tasks = list.filter(agIsTask), done = list.filter(d => agState(d).doneAt);
  const over = tasks.filter(agOverdue), nodue = list.filter(d => !agState(d).doneAt && !agState(d).due);
  const stats = `<div class="jr-kpi"><div><b>${list.length}</b><span>議題 / 任務</span></div><div><b class="ok">${done.length}</b><span>已結案</span></div><div><b class="${over.length ? 'bad' : ''}">${over.length}</b><span>逾期任務</span></div><div><b class="${nodue.length ? 'warn' : ''}">${nodue.length}</b><span>未排期</span></div></div>`;
  if (!list.length) return stats + `<div class="ssot-empty">這段期間沒有議題或任務。在日誌打 ! 標成議題或任務。</div>`;
  if (!jrTask || !list.some(d => d.id === jrTask)) jrTask = (list.find(d => !agState(d).doneAt) || list[0]).id;
  const row = d => {
    const st = agState(d), k = agTaskState(d), on = d.id === jrTask, owner = agIsTask(d) ? st.owner : '';
    return `<tr class="ssot-r${on ? ' on' : ''}" data-jr-task="${esc(d.id)}" aria-selected="${on}" ${bind('click', () => { jrTask = d.id; render(); })} ${bind('dblclick', () => openDocPage(d.id))}>
      <td class="jr-tt">${esc(docObjectName(d))}</td>
      <td><span class="chip ${agIsTask(d) ? 'c-p' : 'c-w'}">${agIsTask(d) ? '任務' : '議題'}</span></td>
      <td>${owner ? rqAv(owner) + ' ' + esc(jcShort(owner)) : '<span class="jr-dim">—</span>'}</td>
      <td class="${k === 'over' ? 'jr-bad' : ''}">${st.due ? esc(jdMD(st.due)) : '<span class="jr-dim">未排期</span>'}</td>
      <td>${agStatePill(d)}</td>
      <td class="jr-conc">${jrConcCell(d)}</td>
      <td class="jr-dim">${esc(jrSrcLabel(d.id))}</td></tr>`;
  };
  const groups = [['open', '逾期與開放', list.filter(d => !agState(d).doneAt)], ['done', '已結案', done]].filter(g => g[2].length);
  const body = groups.map(([k, nm, ds]) => `<tr class="ssot-g"><td colspan="7"><span>${nm}</span><em>${ds.length}</em></td></tr>` + ds.map(row).join('')).join('');
  return stats + `<div class="ssot-tbl-wrap"><table class="ssot-tbl jr-tbl" data-jr-tbl="task" aria-label="議題與任務"><thead><tr><th>標題</th><th>型別</th><th>負責</th><th>到期</th><th>狀態</th><th>結論</th><th>來源</th></tr></thead><tbody>${body}</tbody></table></div>`;
}
/** 任務視圖的右側檢查器：欄位、結論（提案），動作照角色（agConcHtml）。 */
function jrTaskInsp() {
  const d = agFind(jrTask);
  if (!d) return '<div class="ssot-empty">選一筆議題或任務看細節</div>';
  const st = agState(d), src = typeof oiSourceIndex === 'function' ? oiSourceIndex()[d.id] : null;
  const head = [agIsTask(d) ? '任務' : '議題', d.id, src && src.day ? '來源 ' + jcShort(src.who) + ' ' + jdMD(src.day) + ' L' + src.line : ''].filter(Boolean).join(' · ');
  const fld = (k, v) => `<div class="js-f"><span>${k}</span><div>${v}</div></div>`;
  const conc = st.proposal ? `<div class="js-sec-h">結論（提案）</div><div class="js-x">${esc(st.proposal.text)}</div>` : agConclusion(d) ? `<div class="js-sec-h">結論</div><div class="js-x">${esc(agConclusion(d))}</div>` : '';
  return `<div class="js-insp" data-jr-insp="${esc(d.id)}"><div class="js-src">${esc(head)}</div><h3 class="js-title">${esc(docObjectName(d))}</h3>
    ${fld('狀態', agStatePill(d))}${fld('負責', agIsTask(d) ? rqAv(st.owner) + ' ' + esc(person(st.owner)) : '<span class="jr-dim">—（議題）</span>')}${fld('到期', st.due ? esc(st.due) : '未排期')}${fld('建立者', rqAv(d.author) + ' ' + esc(person(d.author)))}
    ${conc}${agConcHtml(d, 'jr')}
    <div class="js-foot"><button type="button" class="btn sm" ${bind('click', () => openDocPage(d.id))}>${svg('arrowin', 12)} 開啟</button>${src && src.day && !src.docId ? `<button type="button" class="btn sm" ${bind('click', () => oiJump(d.id))}>${svg('goto', 11)} 回到來源那一行</button>` : ''}</div></div>`;
}

/* ---------- 右側「那天」：兩人那天的唯讀預覽 ---------- */

/** 精簡預覽：物件只畫膠囊與名稱（hover 看型別），文字照縮排一行一行；要看全文用敘事流或「到這一天」。 */
function jrPreviewHtml(d) {
  return `<div class="jr-pvl">${(d.blocks || []).map(b => {
    const pad = `padding-left:${Math.min(4, b.ind || 0) * 16}px`;
    if (b.t === 'obj' && b.obj) { const [nm, cls] = jcObjChip(b.obj); return `<div class="jr-ob" style="${pad}" title="${esc(nm + '：' + jcObjName(b.obj))}"><span class="chip ${cls}">${esc(nm)}</span><span class="jr-ob-t">${esc(jcObjName(b.obj))}</span></div>`; }
    if (!TEXTY(b.t) || !String(b.text || '').trim()) return '';
    const head = /^h[1-3]$/.test(b.t);
    return `<div class="jr-pl${head ? ' h' : ''}${b.t === 'todo' && b.done ? ' done' : ''}" style="${pad}">${b.t === 'todo' ? (b.done ? svg('check', 11) + ' ' : '<i class="jr-box"></i>') : (b.ind || b.t === 'bullet') && !head ? '<i class="jr-dot"></i>' : ''}${esc(String(b.text).trim())}</div>`;
  }).join('')}</div>`;
}

function jrDaySide() {
  const day = S.jday, shown = jrShown();
  const parts = shown.map(w => {
    const d = jrBook(w)[day];
    return `<div class="js-pv" data-jr-pv="${esc(w)}"><div class="js-pv-h">${rqAv(w)}<b>${esc(person(w))}</b></div>${jrHasBody(d) ? jrPreviewHtml(d) : '<div class="jr-none">沒有寫</div>'}</div>`;
  }).join('');
  return `<div class="js-src">${jdMD(day)} ${jcWeek(day)} · 唯讀預覽</div>${parts}<div class="js-foot"><button type="button" class="btn sm pri" data-jr-goto ${bind('click', () => jrGoto(day, ''))}>到這一天</button><span class="js-note">在那天的畫布可補記</span></div>`;
}

/* ---------- 組合 ---------- */

/** 個人空間只有自己：沒有雙軌與任務，一律敘事流（不改使用者在圓展空間選的視圖）。 */
function jrEff() { return space === 'personal' ? 'flow' : jrView; }
function jrPageHtml() {
  const who = jrWhoLabel(), view = jrEff();
  if (view === 'task') {
    return `<div class="js-page" data-jr-page="task"><div class="js-sub">${esc(jrSpanLabel())} · ${esc(who)} · 議題與任務（來自日誌的 ! 與 #議題）</div><h2 class="js-h">這段時間的結論</h2>${jrFilters()}${jrTaskView()}</div>`;
  }
  return `<div class="js-page" data-jr-page="${view}"><div class="js-sub">${esc(jrSpanLabel())} · ${esc(who)}${view === 'flow' ? ' · 敘事流' : ''}</div><h2 class="js-h">${space === 'personal' ? '私人日誌回顧' : '這段時間各自寫了什麼'}</h2>${jrFilters()}${view === 'flow' ? jrFlow() : jrDual()}</div>`;
}
function jrSidePane() { return jrEff() === 'task' ? jrTaskInsp() : jrDaySide(); }
/** 標題列右邊的視圖切換（journal-shell 畫）。個人空間只有自己：沒有雙軌。 */
function jrViewSeg() {
  if (space === 'personal') return [];
  const views = [['dual', '雙軌'], ['flow', '敘事流'], ['task', '任務']].filter(([v]) => !(v === 'dual' && space === 'personal') && !(v === 'task' && space === 'personal'));
  return views.map(([v, nm]) => ({ k: v, label: nm, on: jrView === v, run: () => jrSet('view', v) }));
}

/* 沒有外殼時的退路（journal-shell 會接手回顧分頁）。 */
const jrBaseJournal = VIEWS.journal;
VIEWS.journal = function (tab) {
  if (tab !== 1) return jrBaseJournal(tab);
  return jrPageHtml();
};
