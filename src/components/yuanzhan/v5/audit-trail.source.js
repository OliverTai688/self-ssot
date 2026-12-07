/* ==================================================================
   稽核紀錄（新版介面第 37 輪 · docx G-18）＋已刪除（垃圾桶）＋檢查器「紀錄」分頁

   - 設定 › 組織設定 › 稽核紀錄（只有負責人）：篩選 全部／金額／權限與設定／AI 動作／被拒、誰、物件、搜尋；
     表格 時間｜誰｜物件｜欄位｜之前 → 之後｜來源；點一列右側看這一筆的完整前後值、結果、原因、規則、
     「打開這筆…」（G-23 轉址表）；列內展開＝資料流（這一筆連動了哪些物件）；30 天內刪除的列可按「還原」。
     「表格｜時間軸」兩種看法。不能刪、不能改：這一頁沒有任何寫入，只有還原（POST /restore，伺服器重跑刪除守門）。
   - 設定 › 我的設定 › 已刪除：30 天內、而且「你」能還原的列（伺服器過濾＋還原試算，成員只看得到自己刪的）。
   - 右側檢查器「紀錄」分頁：這一筆的修改紀錄。負責人看全部；成員只看自己的改動（伺服器以列代號＋本人過濾）。
   遮蔽都在伺服器做（私人只給代號、金額只給負責人、被拒那筆目前的值只給負責人），這裡只負責畫。
   正式資料（資料庫模式）讀 /api/company/operating/audit/trail；示例模式讀這次瀏覽的 DB.audit（不是伺服器紀錄，頁首寫明）。
   顏色只用 token，圖示只用 svg()。
   ================================================================== */

I.history ??= '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>';
I.undo2 ??= '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/>';
I.trash2 ??= '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>';
I.gitBranch ??= '<line x1="6" x2="6" y1="3" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>';

const AT_TRAIL = '/api/company/operating/audit/trail';
const AT_TRASH = '/api/company/operating/restore';
const AT = {
  kind: 'all', who: '', col: '', q: '', view: 'table',
  rows: [], next: null, meta: null, state: 'idle', err: '', seq: 0, key: '',
  sel: '', open: '', tab: 'one', restoring: '', done: {}, fail: {},
  trash: null, trashState: 'idle', trashErr: '',
  rec: {}, recBusy: ''
};
const atLive = () => initialState.dataSource === 'database' && typeof OP_LIVE !== 'undefined' && !!OP_LIVE;
const AT_KINDS = [['all', '全部'], ['money', '金額'], ['perm', '權限與設定'], ['ai', 'AI 動作'], ['rejected', '被拒']];
const AT_COL_NM = { issues: '任務', projects: '專案', txns: '交易', reimb: '報帳', occasions: '活動', rhythms: '節奏', sessions: '節奏紀錄', commitments: '承諾', decisions: '決定', threads: '議題串', requests: '請求', files: '檔案', docObjects: '文件', links: '連結', folders: '資料夾', journal: '日誌', privateJournal: '私人日誌', dayLogs: '脈絡', objectComments: '備註', lineComments: '行內留言', journalComments: '日誌留言', bank: '銀行明細', payroll: '薪資', intake: '單據', contracts: '合約', terms: '條款', invoices: '發票', phaseCycles: '期', phases: '階段', milestones: '里程碑', objectives: '目標', goals: '目標', chatMessages: '訊息', chatChannels: '頻道', timesheet: '工時', capacity: '配置', accounts: '現金帳戶', repos: '證據庫', periods: '期間', finRhythms: '財務節奏', finRuns: '財務節奏紀錄', todayIssues: '今日議題', docs: '文件' };
const AT_FIELD_EXTRA = { cat: '類別', name: '名稱', status: '狀態', amount: '金額', onDate: '日期', budget: '預算', who: '誰', visibility: '可見', space: '空間', kind: '種類', stage: '階段' };
const AT_MONEY = /^(amt|amount|amountCents|total|price|cost|fee|salary|pay|gross|net|tax|bonus|budget|rev|revenue|income|expense|balance|cash)$/i;
const atFieldNm = k => (typeof GS_FIELD_NM !== 'undefined' && GS_FIELD_NM[k]) || AT_FIELD_EXTRA[k] || k;
const atColNm = c => AT_COL_NM[c] || c || '';
const atP = n => String(n).padStart(2, '0');
function atStamp(iso, full) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso || '');
  return atP(d.getMonth() + 1) + '/' + atP(d.getDate()) + ' ' + atP(d.getHours()) + ':' + atP(d.getMinutes()) + (full ? ':' + atP(d.getSeconds()) : '');
}
function atDayKey(iso) { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.getFullYear() + '-' + atP(d.getMonth() + 1) + '-' + atP(d.getDate()); }
function atWho(actor) { return actor ? (actor === 'ai' ? 'AI' : person(actor)) : '系統'; }
function atAv(actor) {
  if (actor === 'ai') return `<span class="av at-av at-av-ai">AI</span>`;
  const p = DB.people[actor];
  return p ? `<span class="av rq-av at-av ${p.cls || ''}">${esc(p.s || '')}</span>` : `<span class="av at-av at-av-x">${svg('clock', 10)}</span>`;
}
function atMain(row) { return (row.changes || []).find(c => c.fields && c.fields.length) || (row.changes || [])[0] || null; }
function atField(row) { const c = atMain(row); const f = c && c.fields && c.fields[0]; return f || null; }
function atObjName(row) {
  if (row.masked) return `${row.entity || atColNm((row.collections || [])[0])} · 內容不顯示`;
  return row.label || row.entity || '—';
}
function atSourceChip(row) {
  if (row.source === 'ai') return '<span class="at-src ai">AI · 已確認</span>';
  if (row.source === 'ai_trial') return '<span class="at-src trial">AI · 試算</span>';
  return '<span class="at-src">人</span>';
}
function atBeforeAfter(row) {
  if (row.status === 'rejected') return `<span class="at-rej">被拒：${esc(row.reason || '伺服器沒有接受')}</span>`;
  if (row.masked) return `<span class="at-dim">${svg('lock', 11)} 私人內容只存代號</span>`;
  const f = atField(row);
  const c = atMain(row);
  if (c && c.hidden && !f) return `<span class="at-dim">${svg('lock', 11)} 你現在看不到這一筆的內容</span>`;
  if (c && c.stale && !f) return `<span class="at-dim">只記動作（讀回時這一列已被後續改動）</span>`;
  if (c && c.op === 'delete') return '<span class="at-dim">刪除</span>';
  if (!f) return `<span class="at-dim">${esc(row.detail || ({ create: '新增', update: '更新', delete: '刪除', restore: '還原' }[row.op] || row.op || ''))}</span>`;
  if (f.masked === 'money') return `<span class="at-dim">${svg('lock', 11)} 金額只給負責人</span>`;
  const b = f.before == null ? (c && c.op === 'create' ? '' : '—') : f.before;
  return `<span class="at-ba">${b ? esc(b) + ' <i>→</i> ' : ''}${esc(f.after == null ? '—' : f.after)}</span>`;
}

/* ---------- 資料：伺服器（正式）或這次瀏覽的 DB.audit（示例） ---------- */
function atDemoRows() {
  // 示例資料（只在示例站：demoInjectAllowed）：照 after 圖的六種情境，讓負責人看得到被拒、AI、金額這幾種列長什麼樣。
  const day = (n, hm) => { const d = new Date(TODAY + 'T' + hm + ':00'); d.setDate(d.getDate() - n); return d.toISOString(); };
  const txn = (DB.txns || [])[0];
  const row = (id, at, actor, source, entity, label, k, before, after, extra) => ({ id, at, actor, source, status: 'applied', reason: '', op: 'update', entity, label, detail: '', masked: false, collections: [], risk: AT_MONEY.test(k) ? 'high' : 'low', changes: [{ ref: '', collection: '', id: '', op: 'update', fields: [{ k, before, after }] }], links: [], restore: [], demo: true, ...(extra || {}) });
  return [
    row('D1', day(0, '10:14'), 'lily', 'human', '專案', '補光燈租借', 'p', '公司層級', '柏翰 · Google Workspace', { links: ['projects:PRJ-2026-004', 'txns:' + (txn ? txn.id : '')] }),
    row('D2', day(0, '10:12'), 'yz', 'human', '交易', 'Google Workspace 授權費', 'amt', '-4,320', '-4,500', { status: 'rejected', reason: '已配對銀行明細', risk: 'high', links: txn ? ['txns:' + txn.id] : [] }),
    row('D3', day(1, '22:10'), 'yz', 'human', '組織設定', '組織設定', '週配置', '關', '開', { perm: true }),
    row('D4', day(1, '18:02'), 'ai', 'ai', '備註', '柏翰驗收', 'note', '', '新增 AI 備註', { op: 'create' }),
    row('D5', day(1, '09:40'), 'lily', 'human', '任務', '帳號轉移清單', 'st', '未開始', '進行中'),
    row('D6', day(2, '16:21'), 'yz', 'human', '合約', '柏翰一期款', 'amt', '0', '120,000'),
    row('D7', day(2, '11:05'), 'ai', 'ai_trial', '交易', '影印紙與文具', 'cat', '其他', '辦公'),
  ];
}
function atLocalRows() {
  const local = (DB.audit || []).map((a, i) => {
    const at = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(String(a.ts || '')) ? new Date(String(a.ts).replace(' ', 'T') + (String(a.ts).length <= 19 ? 'Z' : '')).toISOString() : new Date().toISOString();
    const field = a.field || '';
    return { id: 'L' + i, at, actor: a.actor || '', source: 'human', status: 'applied', reason: '', op: 'update', entity: a.ent || '', label: a.label || '', detail: '', masked: false, collections: [], risk: AT_MONEY.test(field) || /金額/.test(field) ? 'high' : 'low', changes: [{ ref: '', collection: '', id: '', op: 'update', fields: field ? [{ k: field, before: a.before == null ? null : String(a.before), after: a.after == null ? null : String(a.after) }] : [] }], links: [], restore: [] };
  });
  return local.concat(demoInjectAllowed() ? atDemoRows() : []);
}
/** 組織設定的變更（operating_org_events，只給負責人）併進同一張表，歸在「權限與設定」。 */
function atOrgRows() {
  const list = (typeof SETTINGS !== 'undefined' && SETTINGS && SETTINGS.orgChanges) || [];
  return list.map((c, i) => {
    const seat = (SETTINGS.seats || []).find(x => x.email === c.by);
    const field = c.targetType === 'setting' && typeof settingField === 'function' ? settingField(c.ref) : null;
    const fmt = v => (typeof osFmt === 'function' ? osFmt(field, v) : v == null ? '—' : String(v));
    const isSetting = c.targetType === 'setting';
    return {
      id: 'O' + i, at: c.at, actor: seat ? seat.actor : '', source: 'human', status: 'applied', reason: '', op: 'update',
      entity: '組織設定', label: c.label || c.ref || '組織設定', detail: typeof osChangeText === 'function' ? osChangeText(c) : '', masked: false, collections: [], risk: 'low', perm: true,
      changes: [{ ref: '', collection: '', id: '', op: 'update', fields: isSetting ? [{ k: c.label || c.ref, before: fmt(c.before && c.before.value), after: fmt(c.after && c.after.value) }] : [] }], links: [], restore: []
    };
  });
}
function atMatchLocal(r) {
  if (AT.kind === 'money' && !(r.risk === 'high' || (atMain(r) || { fields: [] }).fields.some(f => AT_MONEY.test(f.k) || /金額/.test(f.k)))) return false;
  if (AT.kind === 'perm' && !(r.perm || /權限|設定|成員|席位|可見/.test(r.entity))) return false;
  if (AT.kind === 'ai' && r.source === 'human') return false;
  if (AT.kind === 'rejected' && r.status !== 'rejected') return false;
  if (AT.who && r.actor !== AT.who) return false;
  if (AT.col && !(r.collections.includes(AT.col) || r.entity === atColNm(AT.col))) return false;
  if (AT.q && !`${r.entity} ${r.label} ${r.detail} ${r.reason}`.toLowerCase().includes(AT.q.toLowerCase())) return false;
  return true;
}
function atQueryKey() { return [AT.kind, AT.who, AT.col, AT.q].join('|'); }
async function atLoad(more) {
  if (!atLive()) {
    const rows = atLocalRows().concat(atOrgRows()).filter(atMatchLocal).sort((a, b) => String(b.at).localeCompare(String(a.at)));
    AT.rows = rows; AT.next = null; AT.state = 'ready'; AT.err = ''; AT.key = atQueryKey();
    AT.meta = { total: (DB.audit || []).length, rejected: rows.filter(r => r.status === 'rejected').length, lastAt: rows[0] ? rows[0].at : null, authMode: 'preview' };
    return;
  }
  const seq = ++AT.seq;
  AT.state = 'loading';
  AT.key = atQueryKey();
  const qs = new URLSearchParams();
  if (AT.kind !== 'all') qs.set('kind', AT.kind);
  if (AT.who) qs.set('who', AT.who);
  if (AT.col) qs.set('col', AT.col);
  if (AT.q) qs.set('q', AT.q.slice(0, 60));
  if (more && AT.next) qs.set('before', AT.next);
  try {
    const res = await fetch(AT_TRAIL + (String(qs) ? '?' + qs : ''));
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error || '稽核紀錄讀取失敗。');
    if (seq !== AT.seq) return;
    const org = more ? [] : atOrgRows().filter(atMatchLocal);
    AT.rows = more ? AT.rows.concat(payload.rows || []) : (payload.rows || []).concat(org).sort((a, b) => String(b.at).localeCompare(String(a.at)));
    AT.next = payload.nextBefore || null;
    AT.meta = payload.meta || AT.meta;
    AT.state = 'ready';
    AT.err = '';
  } catch (err) {
    if (seq !== AT.seq) return;
    AT.state = 'error';
    AT.err = (err && err.message) || '稽核紀錄讀取失敗。';
  }
  atRepaint();
}
function atRepaint() {
  const top = S.stack[S.stack.length - 1];
  if (top && top.type === 'settings' && (top.id === 'audit' || top.id === 'trash') && typeof repaintSettings === 'function') repaintSettings();
}
function atSet(patch) {
  Object.assign(AT, patch);
  AT.sel = ''; AT.open = '';
  if (atLive()) { atRepaint(); atLoad(false); } else { atLoad(false); atRepaint(); }
}

/* ---------- 頁面：表格／時間軸 ---------- */
function atWhoOptions() {
  const people = Object.keys(DB.people || {}).map(k => ({ v: k, label: person(k) }));
  return [{ v: '', label: '所有人' }, ...people, { v: 'ai', label: 'AI' }];
}
function atColOptions() {
  const cols = ['projects', 'issues', 'txns', 'reimb', 'contracts', 'occasions', 'rhythms', 'commitments', 'requests', 'files', 'folders', 'bank', 'invoices'];
  return [{ v: '', label: '所有物件' }, ...cols.map(c => ({ v: c, label: atColNm(c) }))];
}
function atFilters() {
  return ssotFilters({
    id: 'at-f',
    chips: AT_KINDS.map(([k, nm]) => ({ label: nm, on: AT.kind === k, onClick: () => atSet({ kind: k }) })),
    drops: [
      { label: '誰', value: AT.who, valueLabel: AT.who ? atWho(AT.who) : '', options: atWhoOptions(), onPick: v => atSet({ who: v }) },
      { label: '物件', value: AT.col, valueLabel: atColNm(AT.col), options: atColOptions(), onPick: v => atSet({ col: v }) },
    ],
    search: { value: AT.q, placeholder: '搜尋', onInput: q => { AT.q = q; clearTimeout(AT.qt); AT.qt = setTimeout(() => atSet({ q: AT.q }), atLive() ? 280 : 0); } },
  });
}
function atFlowRow(row, span) {
  if (AT.open !== row.id) return '';
  const links = (row.links || []).filter(Boolean);
  const items = links.length
    ? links.map(ref => { const i = ref.indexOf(':'); const c = i > 0 ? ref.slice(0, i) : ref; const id = i > 0 ? ref.slice(i + 1) : ''; const nm = typeof gsRefName === 'function' ? gsRefName(c, id) : id; return `<button type="button" class="at-flow-i" data-at-flow="${esc(ref)}" ${bind('click', e => { e.stopPropagation(); if (typeof gsGoRef === 'function') gsGoRef(c, id); })}>${svg('gitBranch', 12)}<em>${esc(atColNm(c))}</em><b>${esc(nm || id || '代號不顯示')}</b></button>`; }).join('')
    : '<span class="at-dim">這一筆只動到自己，沒有連動其他物件。</span>';
  return `<tr class="at-flow" data-at-flow-row="${esc(row.id)}"><td colspan="${span}"><div class="at-flow-b"><span class="at-flow-h">連動了</span>${items}</div></td></tr>`;
}
function atTable() {
  const rows = AT.rows.map(r => ({ ...r, key: r.id }));
  return ssotTable({
    id: 'at-tbl',
    label: '稽核紀錄',
    rows,
    selected: AT.sel,
    empty: AT.state === 'loading' ? '讀取中…' : '還沒有稽核紀錄',
    cols: [
      { k: 'at', label: '時間', type: 'html', w: '104px', minWidth: 92, get: r => `<span class="at-t">${esc(atStamp(r.at))}</span>` },
      { k: 'who', label: '誰', type: 'html', w: '110px', minWidth: 88, get: r => `<span class="at-who">${atAv(r.actor)}${esc(atWho(r.actor))}</span>` },
      { k: 'obj', label: '物件', type: 'text', primary: true, get: r => atObjName(r) },
      { k: 'field', label: '欄位', type: 'text', w: '76px', minWidth: 56, get: r => { const f = atField(r); return f ? atFieldNm(f.k) : r.status === 'rejected' ? '—' : atColNm((atMain(r) || {}).collection) || r.entity; } },
      { k: 'ba', label: '之前 → 之後', type: 'html', minWidth: 150, get: r => `<span class="at-bac">${atBeforeAfter(r)}${(r.links || []).length > 1 || (r.links || []).length === 1 ? `<button type="button" class="at-x" aria-expanded="${AT.open === r.id}" aria-label="展開連動的物件" title="連動了哪些物件（資料流）" ${bind('click', e => { e.stopPropagation(); AT.open = AT.open === r.id ? '' : r.id; atRepaint(); })}>${svg(AT.open === r.id ? 'chevronUp' : 'chevronDown', 12)}</button>` : ''}</span>` },
      { k: 'src', label: '來源', type: 'html', w: '96px', minWidth: 72, get: r => atSourceChip(r) },
    ],
    after: (r, span) => atFlowRow(r, span),
    onRow: r => { AT.sel = r.key; AT.tab = 'one'; atRepaint(); },
  });
}
function atTimeline() {
  if (!AT.rows.length) return `<div class="ssot-empty">${AT.state === 'loading' ? '讀取中…' : '還沒有稽核紀錄'}</div>`;
  const groups = [];
  for (const r of AT.rows) { const k = atDayKey(r.at); const g = groups[groups.length - 1]; if (g && g.k === k) g.rows.push(r); else groups.push({ k, rows: [r] }); }
  return `<div class="at-tl">${groups.map(g => `<div class="at-tl-g"><div class="at-tl-d">${esc(g.k.slice(5).replace('-', '/'))}</div>${g.rows.map(r => `<button type="button" class="at-tl-i${AT.sel === r.id ? ' on' : ''}${r.status === 'rejected' ? ' rej' : ''}" data-at-tl="${esc(r.id)}" ${bind('click', () => { AT.sel = r.id; AT.tab = 'one'; atRepaint(); })}><span class="at-tl-h">${esc(atStamp(r.at).slice(6))}</span>${atAv(r.actor)}<span class="at-tl-b"><b>${esc(atObjName(r))}</b><span>${atBeforeAfter(r)}</span></span>${atSourceChip(r)}</button>`).join('')}</div>`).join('')}</div>`;
}
function atPage() {
  if (AT.state === 'idle' || AT.key !== atQueryKey()) atLoad(false);
  const views = `<div class="at-views" role="group" aria-label="看法">${[['table', '表格'], ['time', '時間軸']].map(([k, nm]) => `<button type="button" class="${AT.view === k ? 'on' : ''}" aria-pressed="${AT.view === k}" data-at-view="${k}" ${bind('click', () => { AT.view = k; atRepaint(); })}>${nm}</button>`).join('')}</div>`;
  const note = atLive() ? '' : `<div class="at-note">${svg('lock', 12)} 介面示例：這裡是這次瀏覽的紀錄${demoInjectAllowed() ? '＋示例列' : ''}；正式模式讀伺服器，不能刪也不能改。</div>`;
  const err = AT.state === 'error' ? `<div class="at-err">${svg('warn', 13)} ${esc(AT.err)} <button type="button" class="os-link" ${bind('click', () => atLoad(false))}>再試一次</button></div>` : '';
  const more = AT.next ? `<div class="at-more"><button type="button" class="btn sm" ${AT.state === 'loading' ? 'disabled' : ''} ${bind('click', () => atLoad(true))}>${AT.state === 'loading' ? '讀取中…' : '載入更早的紀錄'}</button></div>` : '';
  return `<div class="at" data-at-page>${views}${note}${atFilters()}${err}${AT.view === 'time' ? atTimeline() : atTable()}${more}</div>`;
}

/* ---------- 右側：這一筆｜說明 ---------- */
const AT_RULES = [[/對帳|勾稽|配對/, 'SSOT-13 對帳鎖'], [/結帳|月結|已鎖/, '月結鎖（RES-032 §5.4）'], [/負責人|僅|只有|權限|參與/, '契約 §18 權限'], [/推導/, '推導紀錄由負責人建立'], [/尚未開放/, '正式寫入範圍（PLN-074）']];
function atRule(row) { const hit = AT_RULES.find(([re]) => re.test(row.reason || '')); return hit ? hit[1] : '伺服器守門'; }
function atTypeOfCol(c) { return { txns: '交易', projects: '專案', issues: '任務', occasions: '活動', reimb: '報帳', contracts: '合約', requests: '請求', files: '檔案' }[c] || atColNm(c); }
async function atRestore(ref, after) {
  const i = ref.indexOf(':');
  if (i <= 0) return;
  AT.restoring = ref;
  delete AT.fail[ref];
  after && after();
  try {
    if (!atLive()) throw new Error('介面示例沒有伺服器，刪除不會保留，所以沒有東西可以還原。');
    const res = await fetch(AT_TRASH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientRef: 'restore-' + nid('R') + '-' + Date.now(), collection: ref.slice(0, i), id: ref.slice(i + 1) }) });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error || '找不到可以還原的資料。');
    AT.done[ref] = true;
    if (AT.trash) AT.trash = AT.trash.filter(x => x.ref !== ref);
    if (typeof opCheckRemoteVersion === 'function') opCheckRemoteVersion();
  } catch (err) {
    AT.fail[ref] = (err && err.message) || '找不到可以還原的資料。';
  }
  AT.restoring = '';
  after && after();
}
function atRestoreBtn(ref, repaint) {
  if (AT.done[ref]) return `<span class="at-ok">${svg('check', 12)} 已還原</span>`;
  const busy = AT.restoring === ref;
  return `<button type="button" class="btn sm at-restore" data-at-restore="${esc(ref)}" ${busy ? 'disabled' : ''} ${bind('click', (e, el) => {
    e.stopPropagation();
    // 第 25 輪共用的貼著按鈕確認浮層（ifConfirm）；還原不是破壞性動作，主按鈕用藍色。
    const run = () => atRestore(ref, repaint);
    if (typeof ifConfirm === 'function') ifConfirm(el, { title: '還原這一筆？', verb: '還原', danger: false, onConfirm: run });
    else run();
  })}>${svg('undo2', 12)} ${busy ? '還原中…' : '還原'}</button>${AT.fail[ref] ? `<span class="at-fail">${esc(AT.fail[ref])}</span>` : ''}`;
}
function atDetail(row) {
  const f = atField(row);
  const main = atMain(row);
  const kv = (k, v) => `<div class="at-kv"><span>${esc(k)}</span><div>${v}</div></div>`;
  const title = atObjName(row) + (f ? ' · ' + atFieldNm(f.k) : '');
  const parts = [kv('時間', esc(atStamp(row.at, true))), kv('誰', `<span class="at-who">${atAv(row.actor)}${esc(atWho(row.actor))}</span>`)];
  if (row.masked) parts.push(kv('內容', `<span class="at-dim">${svg('lock', 11)} 私人日誌、個人 AI、訪談原文只存代號，負責人也看不到內容。</span>`));
  else if (row.status === 'rejected') {
    if (f && f.masked !== 'money') parts.push(kv('想改成', esc(f.after == null ? '—' : f.after)));
    parts.push(kv('結果', '<b class="at-rej">被拒（資料沒有改）</b>'));
    parts.push(kv('原因', esc(row.reason || '伺服器沒有接受')));
    parts.push(kv('規則', esc(atRule(row))));
  } else {
    const fields = main && main.fields || [];
    if (fields.length) parts.push(kv(main.nb ? '之後' : '之前 → 之後', fields.map(x => x.masked === 'money' ? `<div class="at-f"><em>${esc(atFieldNm(x.k))}</em><span class="at-dim">${svg('lock', 11)} 金額只給負責人</span></div>` : `<div class="at-f"><em>${esc(atFieldNm(x.k))}</em><span>${main.nb ? '' : esc(x.before == null ? '—' : x.before) + ' → '}${esc(x.after == null ? '—' : x.after)}</span></div>`).join('')));
    else parts.push(kv('改了什麼', esc(row.detail || ({ create: '新增', update: '更新', delete: '刪除', restore: '還原' }[row.op] || row.op || '—'))));
    if (main && main.nb) parts.push(kv('之前', '<span class="at-dim">這一筆在稽核前後值上線之前沒有紀錄。</span>'));
    parts.push(kv('結果', row.op === 'restore' ? '已還原' : '已套用'));
  }
  const goRef = (row.links || []).find(Boolean);
  const go = goRef && !row.masked && typeof gsGoRef === 'function'
    ? (() => { const i = goRef.indexOf(':'); const c = goRef.slice(0, i); const id = goRef.slice(i + 1); return `<button type="button" class="at-go" data-at-go="${esc(goRef)}" title="${esc(typeof gsRefPath === 'function' ? gsRefPath(c, id) : '')}" ${bind('click', () => gsGoRef(c, id))}>${svg('chevronRight', 13)} 打開這筆${esc(atTypeOfCol(c))}</button>`; })()
    : '';
  const restore = (row.restore || []).length ? `<div class="at-rs"><div class="at-ah">30 天內可以還原</div>${row.restore.map(ref => `<div class="at-rs-i"><span>${esc(atColNm(ref.slice(0, ref.indexOf(':'))))}</span>${atRestoreBtn(ref, atRepaint)}</div>`).join('')}</div>` : '';
  const flow = (row.links || []).length > 1 ? `<div class="at-ah">資料流</div><div class="at-dim">這一筆連動了 ${row.links.length} 個物件；在表格裡展開這一列看是哪些。</div>` : '';
  return `<h4 class="at-dt">${esc(title)}</h4>${parts.join('')}${go}${restore}${flow}`;
}
function atHelp() {
  const m = AT.meta;
  const auth = m ? ({ mock: '開發用模擬登入', supabase: 'Google 登入（Supabase）', preview: '介面示例（沒有登入）' }[m.authMode] || m.authMode) : '—';
  return `<div class="at-kv"><span>筆數</span><div>${m ? esc(String(m.total)) + ' 筆' : '—'}</div></div>
    <div class="at-kv"><span>被拒</span><div>${m ? esc(String(m.rejected)) + ' 筆' : '—'}</div></div>
    <div class="at-kv"><span>最後更新</span><div>${m && m.lastAt ? esc(atStamp(m.lastAt, true)) : '—'}</div></div>
    <div class="at-kv"><span>登入方式</span><div>${esc(auth)}</div></div>
    <p class="at-dim">資料流（舊「每次寫入串到哪」）併在這裡：每一列都能展開看連動了哪些物件。</p>`;
}
function atAside() {
  const row = AT.rows.find(r => r.id === AT.sel);
  const tabs = `<div class="at-tabs" role="tablist">${[['one', '這一筆'], ['help', '說明']].map(([k, nm]) => `<button type="button" role="tab" class="${AT.tab === k ? 'on' : ''}" aria-selected="${AT.tab === k}" data-at-tab="${k}" ${bind('click', () => { AT.tab = k; atRepaint(); })}>${nm}</button>`).join('')}</div>`;
  const body = AT.tab === 'help' ? atHelp() : row ? atDetail(row) : `<div class="at-pick">${svg('panelRight', 22)}<b>選一列，這一筆的前後值會在這裡展開</b></div>`;
  return `<aside class="os-aside at-aside" data-at-aside>${tabs}<div class="at-ab">${body}</div></aside>`;
}

/* ---------- 已刪除（垃圾桶） ---------- */
async function atLoadTrash() {
  if (AT.trashState === 'loading') return;
  if (!atLive()) { AT.trash = []; AT.trashState = 'ready'; return; }
  AT.trashState = 'loading';
  try {
    const res = await fetch(AT_TRASH);
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error || '已刪除清單讀取失敗。');
    AT.trash = payload.rows || [];
    AT.trashState = 'ready';
    AT.trashErr = '';
  } catch (err) {
    AT.trashState = 'error';
    AT.trashErr = (err && err.message) || '已刪除清單讀取失敗。';
  }
  atRepaint();
}
function atTrashPage() {
  if (AT.trashState === 'idle') atLoadTrash();
  if (AT.trashState === 'error') return `<div class="at-err">${svg('warn', 13)} ${esc(AT.trashErr)} <button type="button" class="os-link" ${bind('click', () => { AT.trashState = 'idle'; atRepaint(); })}>再試一次</button></div>`;
  const rows = (AT.trash || []).map(t => ({ ...t, key: t.ref }));
  if (AT.trashState !== 'ready') return '<div class="ssot-empty">讀取中…</div>';
  if (!rows.length) {
    return `<div class="g19-empty" data-g19="first"><span class="g19-ic">${svg('trash2', 26)}</span><b>沒有可以還原的資料</b><p>${atLive() ? (isOwner() ? '30 天內刪掉的資料會列在這裡；別人的私人內容不會出現。' : '你 30 天內刪掉的資料會列在這裡。') : '介面示例沒有伺服器，刪除不會保留；正式模式下 30 天內可以在這裡還原。'}</p></div>`;
  }
  return ssotTable({
    id: 'at-trash', label: '已刪除', rows,
    cols: [
      { k: 'obj', label: '物件', type: 'text', primary: true, get: r => r.label || atColNm(r.ref.slice(0, r.ref.indexOf(':'))), sub: r => r.entity },
      { k: 'who', label: '刪除的人', type: 'html', w: '120px', get: r => `<span class="at-who">${atAv(r.actor)}${esc(atWho(r.actor))}</span>` },
      { k: 'at', label: '刪除時間', type: 'html', w: '110px', get: r => esc(atStamp(r.at)) },
      { k: 'left', label: '還剩', type: 'html', w: '70px', get: r => `<span class="${r.daysLeft <= 3 ? 'at-rej' : ''}">${esc(String(r.daysLeft))} 天</span>` },
      { k: 'act', label: '', type: 'html', w: '150px', get: r => atRestoreBtn(r.ref, atRepaint) },
    ],
    onRow: () => {},
  });
}

/* ---------- 接到設定：組織設定 › 稽核紀錄、我的設定 › 已刪除 ---------- */
OS_PAGES.audit = { t: '稽核紀錄', s: '組織設定 · 只有負責人看得到 · 不能刪也不能改' };
OS_PAGES.trash = { t: '已刪除', s: '30 天內刪掉、而且你能還原的資料' };
const atBaseSections = osSections;
osSections = function () {
  // 稽核紀錄整頁沿用第 32 輪的規則（管席位的負責人才有；共用帳號、成員沒有），伺服器路由另外只給負責人。
  let secs = atBaseSections.apply(this, arguments);
  if (!isOwner()) secs = secs.filter(k => k !== 'audit');
  if (secs.includes('trash')) return secs;
  // 「已刪除」排在我的設定最後（身分與可見性之後）
  const at = secs.indexOf('identity');
  return at >= 0 ? [...secs.slice(0, at + 1), 'trash', ...secs.slice(at + 1)] : secs.concat(['trash']);
};
const atBaseTree = osTree;
osTree = function (sec) {
  const html = atBaseTree.apply(this, arguments);
  if (html.includes('data-os-sec="trash"')) return html;
  const item = `<button class="os-ti${sec === 'trash' ? ' on' : ''}" data-os-sec="trash" ${bind('click', () => openSettings('trash'))}><span>${OS_PAGES.trash.t}</span></button>`;
  // 「已刪除」在我的設定的最後一項（身分與可見性之後）
  return html.replace(/(<button class="os-ti[^"]*" data-os-sec="identity"[\s\S]*?<\/button>)/, '$1' + item);
};
const atBaseBody = osBody;
osBody = function (sec) {
  if (sec === 'audit') return atPage();
  if (sec === 'trash') return atTrashPage();
  return atBaseBody.apply(this, arguments);
};
const atBaseAside = osAside;
osAside = function (sec) {
  if (sec === 'audit') return atAside();
  return atBaseAside.apply(this, arguments);
};

/* ---------- 右側檢查器「紀錄」分頁（G-16 容器）：這一筆的修改紀錄 ---------- */
const AT_TYPE_COL = { issue: 'issues', project: 'projects', occasion: 'occasions', rhythm: 'rhythms', txn: 'txns', asset: 'files', link: 'links', commitment: 'commitments', decision: 'decisions', thread: 'threads', request: 'requests' };
function atRefOf(obj) { return obj && AT_TYPE_COL[obj.type] ? AT_TYPE_COL[obj.type] + ':' + obj.id : ''; }
function atRecRowHtml(r) {
  const f = atField(r);
  return `<div class="gs-ip-r at-rec${r.status === 'rejected' ? ' rej' : ''}" data-at-rec="${esc(r.id)}">${atAv(r.actor)}<b>${esc(atWho(r.actor))}</b><span>${f ? esc(atFieldNm(f.k)) + '：' : ''}${atBeforeAfter(r)}</span><em>${esc(atStamp(r.at))}</em>${(r.restore || []).map(ref => atRestoreBtn(ref, () => { delete AT.rec[ref]; if (typeof gsPaintInspector === 'function') { GS.paneKey = ''; gsPaintInspector(); } })).join('')}</div>`;
}
/** 由 global-shell 的 gsPaintInspector 呼叫：pane 是右側容器的內容區。 */
function atRecordPane(pane, title, obj) {
  const ref = atRefOf(obj);
  const mineNote = isOwner() ? '' : `<p class="at-dim at-rec-n">只列你自己的改動（稽核紀錄整頁只有負責人）。</p>`;
  const head = `<div class="gs-ip-h">${esc(title)}</div>${mineNote}`;
  if (atLive() && ref) {
    const cached = AT.rec[ref];
    if (!cached) {
      if (AT.recBusy !== ref) {
        AT.recBusy = ref;
        fetch(AT_TRAIL + '?ref=' + encodeURIComponent(ref))
          .then(res => res.json().then(p => ({ res, p })).catch(() => ({ res, p: {} })))
          .then(({ res, p }) => { AT.rec[ref] = res.ok ? { rows: p.rows || [] } : { err: p.error || '紀錄讀取失敗。' }; })
          .catch(() => { AT.rec[ref] = { err: '紀錄讀取失敗。' }; })
          .finally(() => { AT.recBusy = ''; GS.paneKey = ''; gsPaintInspector(); });
      }
      pane.innerHTML = head + '<div class="gs-empty">讀取中…</div>';
      return;
    }
    pane.innerHTML = head + (cached.err ? `<div class="gs-empty">${esc(cached.err)}</div>` : cached.rows.length ? cached.rows.map(atRecRowHtml).join('') : `<div class="gs-empty">這一筆還沒有${isOwner() ? '' : '你的'}修改紀錄</div>`);
    return;
  }
  // 示例模式：這次瀏覽的修改紀錄（成員只看自己的）
  const rows = (DB.audit || []).filter(a => a.label && title && (a.label === title || title.includes(a.label) || a.label.includes(title)) && (isOwner() || a.actor === DB.me)).slice(0, 40);
  pane.innerHTML = head + (rows.length
    ? rows.map(a => `<div class="gs-ip-r"><b>${esc(person(a.actor))}</b><span>${esc(a.ent)} · ${esc(a.field || '')}${a.after ? ' → ' + esc(a.after) : ''}</span><em>${esc(a.ts)}</em></div>`).join('')
    : `<div class="gs-empty">這一筆還沒有${isOwner() ? '' : '你的'}修改紀錄</div>`);
}
