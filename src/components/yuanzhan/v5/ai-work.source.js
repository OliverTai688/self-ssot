/* ==================================================================
   AI › 聊天／工作／待確認（新版介面 A-01～A-05，PLN-077 第 18 輪）

   同一個公司 AI（RES-042）：「日誌助理」「專案助理」「金流助理」只是工具組預設。
   這個檔案管 AI 模組的版面：
     左樹       聊天（對話）／工作 · 連結雲端資料夾／待確認（提案、文件草稿，含計數）／設定
     聊天       A-01 對話（引用 hover 原文、答案下方動作、提案卡一行摘要）；A-02 新對話（模式、預設、模型、起手問題）
     工作       A-03 連結專案雲端資料夾（檔案表、這次讀了沒、換資料夾）、生成文件 → 文件草稿
     文件草稿   A-04 狀態列、欄位表（草稿值／系統試算／來源／差）、改值、在對話裡改、存到雲端、送去確認
     待確認     A-05 提案＋文件草稿一張表：勾選批次建立、J／K、Enter、狀態變更列內展開、已處理 7 天
   另外接兩個模組的 AI 草稿：F-02（上傳 401 後 AI 讀數字，只限負責人）、S-02-b 在 signal-requests 那一頭。

   全部只寫草稿：建立任務、套用狀態、寫進帳、結案、確認層，都是人按的（AGENTS.md §11）。
   伺服器：/api/company/operating/ai/{sessions,drafts,pending}；樣板一律 bind() 綁事件。
   ================================================================== */


const AW_API = '/api/company/operating/ai';
const AW = {
  /** chat（聊天／工作對話或新對話）｜pending（待確認）｜draft（文件草稿）｜usage（用量與預算） */
  page: 'chat',
  /** 待確認：null＝還沒讀 */
  pending: null, pendingBusy: false, pendingErr: '',
  ptab: 'all', pWho: '', pFrom: '', pq: '', pview: 'table', psel: '', popen: '', picked: new Set(),
  /** sessionId → 這個對話的文件草稿 */
  sdrafts: Object.create(null),
  /** sessionId → 連結的資料夾（workFolderView） */
  folder: Object.create(null), folderBusy: '',
  /** 換資料夾浮層 { sid, project, view, pick, busy } */
  fpop: null,
  /** 文件草稿 */
  draftId: '', drafts: Object.create(null), editKey: '', busy: '', reviseText: '',
  /** 新對話的選擇（A-02） */
  pick: { mode: 'chat', agent: 'journal' },
  /** 右側分頁：memory｜skills｜habits */
  side: 'memory',
  /** 左樹「所有對話」展開 */
  all: false,
  /** 生成文件的範本選單 */
  tplOpen: false,
  /** 401 讀數：runRef → { draft, busy, err }（只有負責人） */
  vat: Object.create(null),
  /** 討論結論草稿：requestRef → { draft, busy, err, applied } */
  disc: Object.create(null)
};

const AW_TPL = [
  { id: 'quote', label: '報價單' },
  { id: 'budget', label: '預算單' },
  { id: 'bonus', label: '獎金單' }
];
const AW_KIND = {
  task: { label: '任務', tone: 'warn' },
  agenda: { label: '議題', tone: 'info' },
  project_task: { label: '專案工作', tone: 'warn' },
  status_change: { label: '狀態變更', tone: 'pri' },
  document: { label: '文件草稿', tone: 'ok' }
};

/* ---------- 共用 ---------- */

async function awFetch(url, opts) {
  const res = await fetch(url, Object.assign({ headers: { 'Content-Type': 'application/json' } }, opts || {}));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || '處理失敗，請再試一次。'); e.code = data.code; e.status = res.status; throw e; }
  return data;
}
function awAgo(iso) {
  const t = Date.parse(iso || '');
  if (!isFinite(t)) return '';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return '剛剛';
  if (m < 60) return m + ' 分鐘前';
  if (m < 24 * 60) return Math.round(m / 60) + ' 小時前';
  if (m < 48 * 60) return '昨天';
  return Number(String(iso).slice(5, 7)) + '/' + String(iso).slice(8, 10);
}
function awMd(iso) { return iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? Number(iso.slice(5, 7)) + '/' + iso.slice(8, 10) : ''; }
function awMoney(v) { return typeof v === 'number' && isFinite(v) ? Math.round(v).toLocaleString('en-US') : v == null || v === '' ? '—' : String(v); }
function awWho(k) { return k ? `<span class="aw-who">${typeof av === 'function' ? av(k) : ''}${esc(person(k) || k)}</span>` : '<span class="ssot-dim">—</span>'; }

/* hover 浮層：引用原文、預設說明、檔案、來源。內容在畫的當下登記，指上去才顯示。 */
const AW_TIPS = new Map();
let awTipSeq = 0;
function awTip(html) { const k = 't' + ++awTipSeq; AW_TIPS.set(k, html); if (AW_TIPS.size > 400) AW_TIPS.delete(AW_TIPS.keys().next().value); return `data-aw-tip="${k}"`; }
function awTipEl() {
  let el = root.querySelector('#awTip');
  if (el) return el;
  root.insertAdjacentHTML('beforeend', '<div class="aw-tip" id="awTip" role="tooltip"></div>');
  el = root.querySelector('#awTip');
  el.addEventListener('pointerleave', () => awTipHideSoon(), { signal: controller.signal });
  el.addEventListener('pointerenter', () => clearTimeout(AW.tipT), { signal: controller.signal });
  return el;
}
const awVw = () => (doc.defaultView && doc.defaultView.innerWidth) || 1280;
const awVh = () => (doc.defaultView && doc.defaultView.innerHeight) || 800;
function awTipShow(anchor) {
  const html = AW_TIPS.get(anchor.getAttribute('data-aw-tip'));
  if (!html) return;
  clearTimeout(AW.tipT);
  const el = awTipEl();
  el.innerHTML = html;
  el.classList.add('on');
  const r = anchor.getBoundingClientRect();
  const w = Math.min(340, awVw() - 16);
  el.style.width = w + 'px';
  el.style.left = Math.max(8, Math.min(awVw() - w - 8, r.left)) + 'px';
  const below = r.bottom + 6, h = el.offsetHeight || 120;
  el.style.top = (below + h > awVh() - 8 ? Math.max(8, r.top - h - 6) : below) + 'px';
}
function awTipHideSoon() { clearTimeout(AW.tipT); AW.tipT = setTimeout(() => { const el = root.querySelector('#awTip'); if (el) el.classList.remove('on'); }, 220); }
root.addEventListener('pointerover', e => { const a = e.target.closest && e.target.closest('[data-aw-tip]'); if (a) awTipShow(a); }, { signal: controller.signal });
root.addEventListener('pointerout', e => { const a = e.target.closest && e.target.closest('[data-aw-tip]'); if (a && !a.contains(e.relatedTarget)) awTipHideSoon(); }, { signal: controller.signal });
root.addEventListener('focusin', e => { const a = e.target.closest && e.target.closest('[data-aw-tip]'); if (a) awTipShow(a); }, { signal: controller.signal });

/* ---------- 版面 ---------- */

function awGo(page, extra) {
  AW.page = page;
  if (extra) Object.assign(AW, extra);
  JA.drawer = false;
  if (page === 'pending') awLoadPending();
  if (S.wb !== 'ai' || S.tab !== JA_TAB) nav('ai', JA_TAB); else render();
}
function awOpenSession(id) { AW.page = 'chat'; AW.fpop = null; jaOpen(id); }
function awNewChat() {
  if (JA.live) return toast('上一則還在回答中');
  AW.page = 'chat'; JA.active = null; JA.fresh = true; JA.draft = ''; JA.files = []; JA.lines = [];
  AW.pick = { mode: 'chat', agent: (jaPresets()[0] || { id: 'journal' }).id };
  jaFocusSoon(); render();
}

function awTop(crumbs, seg) {
  // 第 19 輪修正：位置只留外殼那一條麵包屑（第 33 輪全域外殼）。段落交給外殼（ai-memory.source.js 接 gsPmfCrumb），
  // 能點的段落（例如文件草稿頁回到對話）在外殼麵包屑一樣能點；這裡只留右上的視圖切換。
  // 段落：[文字] 或 [文字, 點了去哪]；第一段「AI」是模組名，外殼自己會寫。
  AW.crumb = (crumbs || []).slice(1).map(c => (Array.isArray(c) ? c : [c, null]));
  return seg ? `<div class="aw-top"><span class="sp"></span>${seg}</div>` : '';
}
function awSeg(items, cur, onPick, label) {
  return `<div class="aw-seg" role="tablist" aria-label="${esc(label)}">${items.map(([k, l]) => `<button type="button" role="tab" aria-selected="${k === cur}" class="${k === cur ? 'on' : ''}" ${bind('click', () => onPick(k))}>${esc(l)}</button>`).join('')}</div>`;
}

function awTreeRow(label, on, fn, count, extra) {
  return `<button type="button" class="aw-tr${on ? ' on' : ''}" ${bind('click', fn)} ${extra || ''}><span>${esc(label)}</span>${count != null ? `<em>${esc(String(count))}</em>` : ''}</button>`;
}
function awTree() {
  const list = (JA.sessions || []).filter(s => !s.archived || !s.isOwner);
  const chat = list.filter(s => s.mode !== 'work'), work = list.filter(s => s.mode === 'work');
  const top = arr => arr.slice().sort((a, b) => (b.pinned - a.pinned) || String(b.lastMessageAt || b.createdAt).localeCompare(String(a.lastMessageAt || a.createdAt)));
  // 第 35 輪（A-16 ①）：同事分享的那一串標出來，hover 寫誰分享
  const row = s => awTreeRow(s.isOwner === false ? '同事分享的 · ' + s.title : s.title, AW.page === 'chat' && JA.active === s.id, () => awOpenSession(s.id), null, `title="${esc(s.isOwner === false ? (person(s.ownerKey) || s.ownerKey) + ' 分享的「' + s.title + '」' : s.title)}"`);
  const c = AW.pending ? AW.pending.counts : null;
  // 第 20 輪（A-12）：「所有對話」改成一張表（ai-settings.source.js 的 asAllPage），搜尋、分組、封存都在表上
  const all = '';
  return `<aside class="ja-list aw-tree" aria-label="AI">
    <button type="button" class="aw-tr aw-new" ${bind('click', () => awNewChat())}>${svg('plus', 12)}<span>新對話</span></button>
    <div class="aw-tg">聊天</div>${top(chat).slice(0, 6).map(row).join('') || '<div class="ja-empty-l">還沒有對話</div>'}
    ${awTreeRow('所有對話', AW.page === 'all', () => awGo('all'), (JA.sessions || []).length)}${all}
    <div class="aw-tg">工作 · 連結雲端資料夾</div>${top(work).slice(0, 8).map(row).join('') || '<div class="ja-empty-l">還沒有工作對話</div>'}
    <div class="aw-tg">待確認</div>
    ${awTreeRow('提案', AW.page === 'pending' && AW.ptab !== 'document', () => awGo('pending', { ptab: 'all' }), c ? c.proposals : '…', 'data-aw-count="proposals"')}
    ${awTreeRow('文件草稿', AW.page === 'pending' && AW.ptab === 'document' || AW.page === 'draft', () => awGo('pending', { ptab: 'document' }), c ? c.drafts : '…', 'data-aw-count="drafts"')}
    <div class="aw-tg">設定</div>
    ${awTreeRow('用量與預算', AW.page === 'usage', () => awGo('usage'))}
    ${awTreeRow('模型與連線', AW.page === 'models', () => awGo('models'))}
    ${awTreeRow('工具庫', AW.page === 'toolbox', () => awGo('toolbox'))}
    ${JA.err ? `<div class="sg-warn">${svg('warn', 12)} ${esc(JA.err)}</div>` : ''}
  </aside>`;
}

/* 右側：長期記憶｜技能｜對話習慣（A-01 ⑤、A-02 ⑤）。記憶與習慣的資料表在第 19 輪。 */
const AW_SKILLS = [
  { k: 'journal', name: '日誌與物件', mode: '讀', tone: 'muted', desc: '搜尋日誌、讀一天的日誌、讀物件與檔案、草擬議題／任務', on: () => true },
  { k: 'project', name: '專案', mode: '讀＋提案', tone: 'warn', desc: '專案、期、里程碑、規則找風險、草擬工作與狀態變更', on: (a) => a === 'project' },
  { k: 'drive', name: '雲端資料夾', mode: '讀', tone: 'muted', desc: '讀連結的資料夾與檔案', on: (a, m) => m === 'work' },
  { k: 'docs', name: '文件生成', mode: '提案', tone: 'warn', desc: '報價單、預算單、獎金單草稿', on: (a, m) => m === 'work' },
  { k: 'interview', name: '訪談 AI', mode: '讀', tone: 'muted', desc: '商務／內部訪談問答（研究訪談不開放）', on: (a) => a === 'project' },
  { k: 'cashflow', name: '金流', mode: '唯讀 · 負責人', tone: 'danger', desc: '月結摘要、異常說明', on: (a) => a === 'cashflow', owner: true }
];
function awSide(s) {
  // 第 19 輪：長期記憶、技能、對話習慣接上伺服器（ai-memory.source.js）
  if (typeof amSide === 'function') return amSide(s);
  const agent = s ? s.agent || 'journal' : AW.pick.agent;
  const mode = s ? s.mode : AW.pick.mode;
  const tabs = [['memory', '長期記憶'], ['skills', '技能'], ['habits', '對話習慣']];
  let body = '';
  if (AW.side === 'skills') {
    const presets = awPresets();
    body = `<div class="aw-sh"><b>工具組預設</b><button type="button" class="aw-link" ${bind('click', () => nav('ai', 1))}>工具庫</button></div>
      <div class="aw-chips">${presets.map(p => `<span class="aw-chip${p.id === agent ? ' on' : ''}">${esc(p.nm)}</span>`).join('')}</div>
      ${AW_SKILLS.filter(x => !x.owner || isOwner()).map(x => `<div class="aw-skill"><div><b>${esc(x.name)}</b> <span class="ssot-tag ${x.tone}">${esc(x.mode)}</span><div class="aw-dim">${esc(x.desc)}</div></div><span class="aw-sw${x.on(agent, mode) ? ' on' : ''}" role="switch" aria-checked="${!!x.on(agent, mode)}" aria-label="${esc(x.name)}" title="這個對話的工具組預設${x.on(agent, mode) ? '有' : '沒有'}這組工具"></span></div>`).join('')}`;
  } else if (AW.side === 'habits') {
    body = `<div class="aw-sh"><b>對話習慣</b></div><div class="ja-empty-l">還沒有對話習慣。</div>`;
  } else {
    body = `<div class="aw-sh"><b>這個對話用到的記憶</b></div><div class="ja-empty-l">還沒有長期記憶。</div>`;
  }
  return `<aside class="ja-side aw-side" aria-label="記憶與技能">
    <div class="aw-stabs" role="tablist">${tabs.map(([k, l]) => `<button type="button" role="tab" aria-selected="${AW.side === k}" class="${AW.side === k ? 'on' : ''}" ${bind('click', () => { AW.side = k; AW.sidePicked = true; render(); })}>${esc(l)}</button>`).join('')}<button class="btn sm ja-mob" aria-label="關閉" onclick="jaToggleSheet(false)">${svg('x', 12)}</button></div>
    ${body}
    <div class="aw-lock">${svg('lock', 11)} 研究訪談、私人日誌不進公司記憶；金流記憶只給負責人</div>
  </aside>`;
}

function awView() {
  if (!OP_LIVE) {
    return panel('問 AI', '', `<div class="note">${svg('lock', 12)} 這個環境是預覽模式，資料只在這個瀏覽器裡，日誌 AI 查不到。到正式資料的環境才能使用。</div>`);
  }
  if (JA.sessions === null) jaLoadSessions();
  if (!AW.pending && !AW.pendingBusy && !AW.pendingErr) awLoadPending();
  if (AW.page === 'pending') return `<div class="ja aw aw-p2 ${JA.drawer ? 'drawer' : ''}">${awTree()}<section class="ja-main aw-main">${awPendingView()}</section></div>`;
  if (AW.page === 'usage') return `<div class="ja aw aw-p2 ${JA.drawer ? 'drawer' : ''}">${awTree()}<section class="ja-main aw-main">${awTop(['AI', '設定', '用量與預算'])}<div class="aw-pad">${jaUsageHtml()}</div></section></div>`;
  if (AW.page === 'draft') return awDraftPage();
  // 第 19 輪：設定 › 長期記憶（A-06-b）、設定 › 工具庫（A-07-b）
  if (AW.page === 'memories') return `<div class="ja aw aw-p2 ${JA.drawer ? 'drawer' : ''}">${awTree()}<section class="ja-main aw-main">${amMemoriesPage()}</section></div>`;
  if (AW.page === 'toolbox') return `<div class="ja aw aw-p2 ${JA.drawer ? 'drawer' : ''}">${awTree()}<section class="ja-main aw-main">${amToolboxPage()}</section></div>`;
  return awChatPage();
}

/* ---------- A-01／A-02／A-03：對話頁 ---------- */

function awSetMode(m) {
  const s = jaSession(JA.active);
  if (!s) { AW.pick.mode = m; return render(); }
  if (!s.isOwner) return toast('只有建立者能換模式');
  if (s.mode === m) return;
  jaFetch(JA_API + '/' + encodeURIComponent(s.id), { method: 'PATCH', body: JSON.stringify({ mode: m }) })
    .then(d => { jaPatchSession(d.session); if (m === 'work') { awLoadFolder(s.id); if (!d.session.work) awFolderOpen(); } render(); })
    .catch(e => toast(esc(e.message)));
}

function awSentChip(msgs) {
  let n = 0, chars = 0; const seen = new Set();
  msgs.forEach(m => (m.sentRefs || []).forEach(r => { chars += r.chars || 0; if (!seen.has(r.cite)) { seen.add(r.cite); n++; } }));
  if (!n) return '';
  const wan = chars >= 10000 ? (chars / 10000).toFixed(1) + ' 萬字' : chars + ' 字';
  return `<button type="button" class="aw-sent" ${awTip(`<div class="aw-tip-h">這個對話送出的資料</div><div class="aw-tip-src">${jaSources(msgs)}</div>`)}>${svg('lock', 11)} 送出 ${n} 項、約 ${esc(wan)}</button>`;
}

function awChatPage() {
  // 從物件檢查器「在 AI 開啟完整對話」進來時，對話清單可能還沒讀到這一串：先用帶進來的訊息畫（標題列用最少的資訊）
  const s = jaSession(JA.active) || (JA.active && (JA.msgs[JA.active] || []).length ? { id: JA.active, title: '對話', mode: 'chat', agent: 'journal', isOwner: false, shared: false } : null), msgs = (JA.active && JA.msgs[JA.active]) || [];
  // 月結對話（A-13，第 20 輪）：AI 模組裡只能讀，接著問到金流
  if (s && s.monthClose && typeof asMonthClosePage === 'function') return asMonthClosePage(s, msgs);
  const mode = s ? s.mode : AW.pick.mode;
  const crumbs = s ? ['AI', mode === 'work' ? '工作' : '聊天', s.title] : ['AI', '新對話'];
  const live = JA.live && JA.live.sessionId === JA.active ? JA.live : null;
  const fresh = !s;
  const head = s ? `<div class="ja-head aw-head">
      <button class="btn sm ja-mob" aria-label="對話清單" onclick="jaToggleDrawer()">${svg('list', 12)}</button>
      <b title="${esc(s.title)}">${esc(s.title)}</b>
      <span class="ssot-tag ${mode === 'work' ? 'ok' : 'pri'}">${mode === 'work' ? '工作' : '聊天'}</span><span class="ssot-tag info">${esc(jaAgentName(s))}</span>
      ${s.shared ? `<span class="ssot-tag pri">共享${s.isOwner ? '' : ' · ' + esc(person(s.ownerKey) || s.ownerKey)}</span>` : ''}<span class="sp"></span>
      ${awSentChip(msgs)}${typeof asModelCapsule === 'function' ? `<span id="awModelSlot" class="ja-model-slot">${asModelCapsule(s)}</span>` : `<span id="jaModelSlot" class="ja-model-slot">${jaModelPicker()}</span>`}
      ${typeof asShareEntry === 'function' ? asShareEntry(s, msgs) : s.isOwner && s.agent !== 'cashflow' && msgs.length ? `<button class="btn sm" onclick="jaShareOpen()">${svg('users', 12)} ${s.shared ? '共享中' : '分享'}</button>` : ''}
      <button class="btn sm ja-mob" onclick="jaToggleSheet()">${svg('layers', 12)} 記憶與技能</button>
    </div>${jaSharePanel(s)}` : `<div class="ja-head aw-head"><button class="btn sm ja-mob" aria-label="對話清單" onclick="jaToggleDrawer()">${svg('list', 12)}</button><b>新對話</b><span class="sp"></span><button class="btn sm ja-mob" onclick="jaToggleSheet()">${svg('layers', 12)} 技能</button></div>`;
  const thread = JA.sessions === null ? '<div class="ja-empty-l">讀取中…</div>'
    : fresh ? awNewChatBody()
    : jaThreadWait(msgs) ? jaThreadWait(msgs)
    : awThreadHtml(JA.active, msgs) + (live ? `${live.user ? jaMsgHtml(live.user, -1) : ''}<div class="ja-msg ja-a" id="jaLive">${jaLiveInner(live)}</div>` : '');
  // 新對話預設看「技能」（A-02 ⑤），進到某個對話回到「長期記憶」（A-01 ⑤）；使用者自己點過的分頁不改
  // 工作對話預設也看「技能」（A-03：雲端資料夾與文件生成兩組自動打開）
  if (!AW.sidePicked) AW.side = fresh || mode === 'work' ? 'skills' : 'memory';
  return `<div class="ja aw ${JA.drawer ? 'drawer' : ''} ${JA.sheet ? 'sheet' : ''}">${awTree()}
    <section class="ja-main aw-main" ondragover="jaDragOver(event)" ondrop="jaDrop(event)">
      ${awTop(crumbs, awSeg([['chat', '聊天'], ['work', '工作']], mode, awSetMode, '模式'))}
      ${head}
      <div class="ja-thread" id="jaThread">${thread}</div>
      ${jaComposer()}
    </section>${awSide(s)}</div>`;
}

/** A-02：模式、工具組預設、模型、起手問題。 */
/** 工具組預設的順序照 after：日誌、專案、金流（金流只有負責人看得到）。 */
function awPresets() { const order = ['journal', 'project', 'cashflow']; return jaPresets().slice().sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)); }
function awNewChatBody() {
  const presets = awPresets();
  if (!presets.some(p => p.id === AW.pick.agent)) AW.pick.agent = (presets[0] || { id: 'journal' }).id;
  const desc = { journal: '日誌與物件工具在前：搜尋日誌、讀物件與檔案、草擬議題／任務', project: '專案工具在前：讀專案、找風險、草擬工作與狀態變更；日誌工具照樣帶著', cashflow: '只讀月結快照與 401 勾稽，金流對話不能分享' };
  const presetBtn = p => `<button type="button" class="aw-chip${p.id === AW.pick.agent ? ' on' : ''}" data-aw-preset="${esc(p.id)}" ${awTip(`<div class="aw-tip-h">${esc(p.nm)}</div><div>${esc(desc[p.id] || p.does)}</div><div class="aw-dim aw-tip-f">同一個公司 AI，只是預設不同</div>`)} ${bind('click', () => { AW.pick.agent = p.id; render(); })}>${esc(p.nm)}${p.ownerOnly ? ' · 只有負責人' : ''}</button>`;
  const starters = awStarters();
  return `<div class="aw-new-pg">
    <div class="aw-row"><span class="aw-rl">模式</span>${awSeg([['chat', '聊天'], ['work', '工作']], AW.pick.mode, m => { AW.pick.mode = m; render(); }, '新對話的模式')}<span class="aw-dim">聊天：單純問答　工作：連結雲端資料夾、生成文件</span></div>
    <div class="aw-row"><span class="aw-rl">工具組預設</span><div class="aw-chips">${presets.map(presetBtn).join('')}</div></div>
    <div class="aw-row"><span class="aw-rl">模型</span>${jaModelPicker() || '<span class="aw-dim">讀取中…</span>'}</div>
    <div class="aw-start-h">從這裡開始（依你最近的資料）</div>
    <div class="aw-starters">${starters.map(q => `<button type="button" class="aw-q" ${bind('click', () => jaSend(q.q))}>${svg('message', 13)}<span>${esc(q.q)}</span><span class="ssot-chip">${esc(q.src)}</span></button>`).join('')}</div>
  </div>`;
}
/** 起手問題：從最近的專案、日誌、議題、請求挑，不寫死（A-02 ④）。 */
function awStarters() {
  const out = [];
  const proj = (DB.projects || []).filter(p => p.status !== '已結案').slice(0, 1)[0];
  if (proj) out.push({ q: '「' + proj.t + '」這週有什麼進展？', src: '專案' });
  out.push({ q: '這一週我在日誌裡做了哪些事？', src: '日誌' });
  if ((DB.docObjects || []).some(d => d.type === 'agenda')) out.push({ q: '還沒結案的議題有哪些？', src: '議題' });
  const rq = (DB.requests || []).filter(r => r.to === DB.me && !r.resolvedAt).slice(-1)[0];
  if (rq) out.push({ q: (person(rq.from) || rq.from) + ' 問的「' + String(rq.text || '').slice(0, 16) + '」要怎麼回？', src: '請求' });
  return out.slice(0, 4);
}

/** 對話串：工作模式在最上面放連結的資料夾與檔案表；文件草稿依時間插在訊息之間（綠底一列）。 */
function awThreadHtml(sid, msgs) {
  const s = jaSession(sid);
  const drafts = (AW.sdrafts[sid] || []).slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (s && s.mode === 'work' && !AW.sdrafts[sid] && !AW['dl' + sid]) { AW['dl' + sid] = 1; awLoadSessionDrafts(sid); }
  let html = s && s.mode === 'work' ? awFolderBlock(s) : '';
  let di = 0;
  msgs.forEach((m, i) => {
    while (di < drafts.length && m.createdAt && drafts[di].createdAt < m.createdAt) html += awDraftRow(drafts[di++]);
    html += jaMsgHtml(m, i);
  });
  while (di < drafts.length) html += awDraftRow(drafts[di++]);
  return html;
}

/* ---------- 工作模式：資料夾（A-03） ---------- */

async function awLoadFolder(sid) {
  AW.folderBusy = sid;
  // 第 26 輪 26b：讀取有上限（25 秒）；失敗或逾時在資料夾那一行原處顯示錯誤＋重試，不會一直「讀取資料夾…」
  try { AW.folder[sid] = await awFetch(JA_API + '/' + encodeURIComponent(sid) + '/folder', { signal: typeof ssotTimeoutSignal === 'function' ? ssotTimeoutSignal(25000) : undefined }); }
  catch (e) { AW.folder[sid] = { linked: false, files: [], folders: [], access: 'error', err: typeof jaReadErr === 'function' ? jaReadErr(e, '資料夾讀不到') : e.message }; }
  AW.folderBusy = '';
  if (jaOnPage() && JA.active === sid) { if (!jaPaintThread()) render(); }
}
async function awLoadSessionDrafts(sid) {
  try { AW.sdrafts[sid] = (await awFetch(AW_API + '/drafts?sessionId=' + encodeURIComponent(sid))).drafts || []; }
  catch { AW.sdrafts[sid] = []; }
  if (jaOnPage() && JA.active === sid) { if (!jaPaintThread()) render(); }
}
function awFolderBlock(s) {
  const f = AW.folder[s.id];
  if (!f && AW.folderBusy !== s.id) awLoadFolder(s.id);
  if (!f) return '<div class="aw-folder"><div class="ja-empty-l">讀取資料夾…</div></div>';
  const change = s.isOwner ? `<button type="button" class="aw-link" data-aw-folder-open ${bind('click', () => awFolderOpen())}>${f.linked ? '換資料夾' : '連結資料夾'}</button>` : '';
  if (!f.linked && f.access === 'error' && typeof ssotLoadErr === 'function') {
    return `<div class="aw-folder">${ssotLoadErr(f.err || '資料夾讀不到，請再試一次', () => { delete AW.folder[s.id]; awLoadFolder(s.id); if (!jaPaintThread()) render(); }, 'data-aw-folder-err')}${awFolderPop(s)}</div>`;
  }
  if (!f.linked) {
    const why = f.access === 'no_drive_seat' ? '你的席位不能連結公司雲端資料夾。' : f.access === 'not_visible' ? '你看不到這個專案的雲端資料夾。' : f.err ? esc(f.err) : '還沒有連結資料夾：連一次，AI 就知道專案有哪些檔案與版本。';
    return `<div class="aw-folder"><div class="aw-fbar">${svg('folder', 14)}<span class="aw-dim">${why}</span><span class="sp"></span>${change}</div>${awFolderPop(s)}</div>`;
  }
  const kindIc = k => (k === '圖片' ? 'image' : k === '試算表' ? 'table' : 'file');
  const rows = f.files.map(x => `<tr data-aw-file="${esc(x.ref)}"><td><span class="aw-fn" ${awTip(`<div class="aw-tip-h">${esc(x.name)}</div><div>原始檔名：${esc(x.original || x.name)}</div><div>擁有者：${esc(x.owner || '—')} · 等級：${x.sensitivity === 'confidential' ? '機密' : '一般'}</div><div class="aw-dim aw-tip-f">所在：${esc(x.folder)}</div>`)}>${svg(kindIc(x.kind), 13)}<span>${esc(x.name)}</span></span></td><td class="aw-dim aw-orig">${esc(x.original || '')}</td><td>${esc(x.kind)}</td><td>${esc(awMd(x.modifiedAt))}</td><td>${x.read ? '<span class="ssot-tag ok">已讀</span>' : '<span class="aw-dim">沒有讀</span>'}</td></tr>`).join('');
  return `<div class="aw-folder">
    <div class="aw-fbar">${svg('folder', 14)}<span class="aw-path" title="${esc(f.folder.path)}">${esc(f.folder.path)}</span>${f.folder.shared ? '<span class="ssot-tag warn" title="客戶看得到這個資料夾；存到雲端時會先問你">客戶共用</span>' : ''}<span class="sp"></span>${change}</div>
    ${awFolderPop(s)}
    <div class="aw-ftbl-wrap"><table class="aw-ftbl"><thead><tr><th>AI 檔名</th><th class="aw-orig">原始檔名</th><th>類型</th><th>修改</th><th>這次</th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="aw-dim">這個資料夾還沒有檔案</td></tr>'}</tbody></table></div>
  </div>`;
}
async function awFolderOpen(projectRef) {
  const s = jaSession(JA.active);
  if (!s || !s.isOwner) return;
  const f = AW.folder[s.id] || {};
  const proj = projectRef || (f.project && f.project.id) || '';
  AW.fpop = { sid: s.id, project: proj, view: null, pick: (f.folder && f.folder.id) || '', busy: true, err: '' };
  if (!jaPaintThread()) render();
  if (!proj) { AW.fpop.busy = false; if (!jaPaintThread()) render(); return; }
  try { AW.fpop.view = await awFetch(JA_API + '/' + encodeURIComponent(s.id) + '/folder?projectId=' + encodeURIComponent(proj), { signal: typeof ssotTimeoutSignal === 'function' ? ssotTimeoutSignal(25000) : undefined }); }
  catch (e) { AW.fpop.err = typeof jaReadErr === 'function' ? jaReadErr(e, '資料夾讀不到') : e.message; }
  if (AW.fpop) AW.fpop.busy = false;
  if (!jaPaintThread()) render();
}
function awFolderPop(s) {
  const p = AW.fpop;
  if (!p || p.sid !== s.id) return '';
  const projects = (DB.projects || []).filter(x => x.status !== '已結案');
  const v = p.view;
  const kids = id => (v ? v.folders.filter(x => x.parentId === id) : []);
  const tree = (id, depth) => kids(id).map(x => `<button type="button" class="aw-fo${p.pick === x.id ? ' on' : ''}${x.archive ? ' arch' : ''}" style="padding-left:${10 + depth * 16}px" ${bind('click', () => { p.pick = x.id; if (!jaPaintThread()) render(); })}>${svg('folder', 12)}<span>${esc(x.name)}</span>${x.shared ? '<span class="ssot-tag warn">客戶共用</span>' : ''}</button>${tree(x.id, depth + 1)}`).join('');
  const body = p.busy ? '<div class="ja-empty-l">讀取中…</div>'
    : !p.project ? '<div class="aw-dim">先選專案</div>'
    : p.err ? (typeof ssotLoadErr === 'function' ? ssotLoadErr(p.err, () => awFolderOpen(p.project), 'data-aw-fpop-err') : `<div class="sg-warn">${esc(p.err)}</div>`)
    : v && v.access === 'no_drive_seat' ? '<div class="aw-dim">你的席位不能連結公司雲端資料夾。</div>'
    : v && v.folders.length ? tree(null, 0) : '<div class="aw-dim">這個專案還沒有對應的雲端資料夾（或你看不到）。</div>';
  return `<div class="aw-fpop" role="dialog" aria-label="連結資料夾">
    <div class="aw-fpop-h">連結資料夾（只列你在雲端看得到的）</div>
    <select class="om-in" aria-label="專案" ${bind('change', (event, element) => awFolderOpen(element.value))}><option value="">選專案…</option>${projects.map(x => `<option value="${esc(x.id)}" ${x.id === p.project || (v && v.project && (v.project.ref === x.id || v.project.id === x.id)) ? 'selected' : ''}>${esc(x.t)}</option>`).join('')}</select>
    <div class="aw-fo-list">${body}</div>
    <div class="aw-fpop-a"><span class="aw-dim">研究訪談資料夾不列出</span><span class="sp"></span><button type="button" class="btn sm" ${bind('click', () => { AW.fpop = null; if (!jaPaintThread()) render(); })}>取消</button><button type="button" class="btn sm pri" ${p.pick && p.project ? '' : 'disabled'} ${bind('click', () => awFolderLink())}>連結</button></div>
  </div>`;
}
async function awFolderLink() {
  const p = AW.fpop;
  if (!p || !p.pick || !p.project) return;
  try {
    const d = await jaFetch(JA_API + '/' + encodeURIComponent(p.sid), { method: 'PATCH', body: JSON.stringify({ projectId: p.project, folderId: p.pick }) });
    jaPatchSession(d.session);
    AW.fpop = null;
    toast('已連結資料夾：AI 讀得到這裡的檔案');
    await awLoadFolder(p.sid);
  } catch (e) { toast(esc(e.message)); }
  render();
}

/* ---------- 生成文件（A-03 ⑥）與文件草稿列（A-03 ⑤） ---------- */

async function awGenerate(tpl) {
  AW.tplOpen = false;
  const s = jaSession(JA.active);
  if (!s) return toast('先送出一則，讓 AI 讀過資料再生成');
  if (s.mode !== 'work') return toast('先切到工作模式');
  const instruction = String(JA.draft || '').trim();
  AW.busy = 'gen';
  render();
  try {
    const { draft } = await awFetch(AW_API + '/drafts', { method: 'POST', body: JSON.stringify({ action: 'generate', sessionId: s.id, template: tpl, instruction }) });
    (AW.sdrafts[s.id] = AW.sdrafts[s.id] || []).push(draft);
    AW.drafts[draft.id] = draft;
    if (instruction) { JA.draft = ''; orClear(JA_KEY); }
    awLoadPending();
    toast('已產生文件草稿：打開草稿逐欄確認');
  } catch (e) { toast(esc(e.message)); }
  AW.busy = '';
  render();
  jaScrollEnd();
}
function awDraftMeta(d) {
  const open = (d.fields || []).filter(f => f.value != null && f.source && f.source.kind !== 'system').length;
  const st = d.status === 'submitted' ? '審閱中（已送去確認）' : d.status === 'dismissed' ? '不要了' : `草稿 v${d.version} · ${open} 個欄位待確認`;
  return `確認文件 · ${st} · ${d.cloud ? '已存進雲端' : '還沒存進雲端'}`;
}
function awDraftRow(d) {
  return `<div class="aw-drow" data-aw-draft="${esc(d.id)}">${svg('file', 18)}<div class="aw-drow-x"><b>${esc(d.title)}（草稿）</b><span class="aw-dim">${esc(awDraftMeta(d))}</span></div><button type="button" class="btn sm aw-open" ${bind('click', () => awOpenDraft(d.id))}>${svg('external', 12)} 打開草稿</button></div>`;
}

/* ---------- A-04：文件草稿 ---------- */

async function awOpenDraft(id) {
  AW.draftId = id; AW.reviseText = '';
  if (!AW.drafts[id]) {
    try { AW.drafts[id] = (await awFetch(AW_API + '/drafts/' + encodeURIComponent(id))).draft; } catch (e) { return toast(esc(e.message)); }
  }
  const d = AW.drafts[id];
  if (d.sessionId && !JA.msgs[d.sessionId] && jaSession(d.sessionId)) { JA.active = d.sessionId; jaLoadMsgs(d.sessionId); }
  awGo('draft');
}
function awPutDraft(d) {
  AW.drafts[d.id] = d;
  if (d.sessionId) { const list = AW.sdrafts[d.sessionId] || []; const i = list.findIndex(x => x.id === d.id); if (i >= 0) list[i] = d; else list.push(d); AW.sdrafts[d.sessionId] = list; }
}
const AW_STAGES = ['草稿', '審閱中', '定稿上傳', '欄位讀回', '已確認'];
function awSrcTone(src) { return !src ? 'muted' : src.kind === 'system' || src.kind === 'none' ? 'muted' : src.kind === 'chat' || src.kind === 'human' ? 'pri' : 'info'; }
function awDraftPage() {
  const d = AW.drafts[AW.draftId];
  if (!d) { AW.page = 'chat'; return awChatPage(); }
  const s = d.sessionId ? jaSession(d.sessionId) : null;
  const msgs = (d.sessionId && JA.msgs[d.sessionId]) || [];
  const stage = d.status === 'submitted' ? 1 : 0;
  const editable = d.status === 'draft';
  const rows = (d.fields || []).map(f => {
    const diff = typeof f.value === 'number' && f.system != null ? f.value - f.system : null;
    const off = diff != null && Math.abs(diff) > 1;
    const src = f.source || {};
    const tip = `<div class="aw-tip-h aw-ai">${esc(src.label || '')}${src.page ? ' · p.' + src.page : ''}</div>${src.quote ? `<div>「${esc(src.quote)}」</div>` : '<div class="aw-dim">沒有原文引句</div>'}<div class="aw-tip-a">${editable ? `<button type="button" class="aw-link" ${bind('click', () => { AW.editKey = f.key; AW.editDraft = d.id; render(); awFocusEdit(); })}>改值</button>` : ''}${src.cite ? `<button type="button" class="aw-link" ${bind('click', () => awOpenCite(src.cite))}>回到原文</button>` : ''}<span class="sp"></span>${src.confidence ? `<span class="aw-conf">信心 ${src.confidence === 'high' ? '高' : src.confidence === 'medium' ? '中' : '低'}</span>` : ''}</div>`;
    const val = AW.editKey === f.key && AW.editDraft === d.id && editable
      ? `<input class="om-in aw-edit" data-aw-edit="${esc(f.key)}" value="${esc(f.value == null ? '' : String(f.value))}" aria-label="${esc(f.label)}" ${bind('keydown', (event, element) => awEditKey(event, element, f.key))} ${bind('blur', (event, element) => awEditSave(f.key, element.value))}>`
      : `<button type="button" class="aw-val${editable ? '' : ' ro'}" title="${editable ? '點一下就地改' : ''}" ${bind('click', () => { if (editable) { AW.editKey = f.key; AW.editDraft = d.id; render(); awFocusEdit(); } })}>${esc(awMoney(f.value))}</button>`;
    return `<tr data-aw-field="${esc(f.key)}" class="${off ? 'off' : ''}"><td>${esc(f.label)}</td><td class="num">${val}</td><td class="num aw-dim">${f.system == null ? '—' : esc(awMoney(f.system))}</td><td><span class="ssot-tag ${awSrcTone(src)} aw-src" tabindex="0" ${awTip(tip)}>${esc(src.label || '—')}</span></td><td class="num ${off ? 'aw-bad' : diff === 0 ? 'aw-ok' : 'aw-dim'}">${diff == null ? '—' : diff === 0 ? '一致' : (diff > 0 ? '+' : '−') + Math.abs(diff).toLocaleString('en-US')}</td></tr>`;
  }).join('');
  const preview = (d.fields || []).map(f => `<div class="aw-pv-l"><span>${esc(f.label)}</span><span>${esc(awMoney(f.value))}</span></div>`).join('');
  const left = `<section class="aw-dl">
      <div class="aw-dl-h"><b>${esc(s ? s.title : d.title)}</b><div><span class="ssot-tag ok">工作</span>${s ? `<span class="ssot-tag info">${esc(jaAgentName(s))}</span>` : ''}</div></div>
      <div class="aw-dl-t">${msgs.map(jaMsgHtml).join('') || '<div class="ja-empty-l">這份草稿從對話產生</div>'}${(d.history || []).map(h => `<div class="aw-dim aw-hist">v${h.version} → v${h.version + 1} · ${h.via === 'chat' ? '在對話裡改' : '人改的'} · ${esc(person(h.by) || h.by)} ${esc(awAgo(h.at))}</div>`).join('')}</div>
      <div class="ja-comp aw-dl-c"><textarea id="awRevise" rows="1" aria-label="要改哪裡" placeholder="要改哪裡？（例如：人力改成 2 人月）" ${editable ? '' : 'disabled'} ${bind('input', (event, element) => { AW.reviseText = element.value; })} ${bind('keydown', (event, element) => awReviseKey(event, element))}>${esc(AW.reviseText)}</textarea>
        <div class="ja-comp-b"><span class="sp"></span><button type="button" class="btn sm pri" ${editable && AW.busy !== 'revise' ? '' : 'disabled'} ${bind('click', () => awRevise())}>${svg('send', 12)} ${AW.busy === 'revise' ? '改中…' : '送出'}</button></div></div>
    </section>`;
  const main = `<section class="ja-main aw-dm">
      <div class="aw-dm-h"><h2>${esc(d.title)}</h2><span class="sp"></span>
        <button type="button" class="btn sm" data-aw-save-cloud ${d.cloud ? 'title="已存進雲端：' + esc(d.cloud.name) + '"' : ''} ${bind('click', () => awSaveCloud(d.id))}>${svg('folder', 12)} ${d.cloud ? '再存一次到雲端' : '存到雲端'}</button>
        <button type="button" class="btn sm pri" data-aw-submit ${editable ? '' : 'disabled'} ${bind('click', () => awSubmit(d.id))}>${d.status === 'submitted' ? '已送去確認' : '送去確認'}</button></div>
      <ol class="aw-stages" aria-label="確認文件的狀態">${AW_STAGES.map((l, i) => `<li class="${i === stage ? 'on' : i < stage ? 'done' : ''}">${i === 0 ? '草稿 v' + d.version : esc(l)}</li>`).join('<li class="aw-arr" aria-hidden="true">›</li>')}</ol>
      ${d.mock ? '<div class="aw-dim aw-mock">示範模式：沒有接上模型，只帶入你寫明的數字與系統試算。</div>' : ''}
      <table class="aw-fields"><thead><tr><th>欄位</th><th class="num">草稿值</th><th class="num">系統試算</th><th>來源</th><th class="num">差</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="aw-pv-h">文件預覽</div>
      <div class="aw-pv"><b>${esc(d.title)}</b>${preview}</div>
      <div class="aw-lock">${svg('lock', 11)} 送去確認後走確認流程：每改一次是新版本；金額欄位由另一人確認（兩人公司可自核，標「自核」）；確認後專案財務改讀確認值，系統試算只當參考。</div>
    </section>`;
  const crumbs = [['AI', () => awGo('chat')], ['工作', () => awGo('chat')], s ? [s.title, () => awOpenSession(s.id)] : d.title, '草稿'];
  return `<div class="ja aw aw-draft ${JA.sheet ? 'sheet' : ''}"><div class="aw-dtop">${awTop(crumbs, awSeg([['chat', '聊天'], ['work', '工作']], 'work', m => { if (m === 'chat') awGo('chat'); }, '模式'))}</div>${left}${main}${awSide(s)}</div>`;
}
function awFocusEdit() { runtime._afterRender = () => { const el = root.querySelector('[data-aw-edit]'); if (el) { el.focus(); el.select(); } }; }
function awEditKey(e, el, key) {
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === 'Enter') { e.preventDefault(); awEditSave(key, el.value); }
  if (e.key === 'Escape') { e.preventDefault(); AW.editKey = ''; render(); }
}
async function awEditSave(key, value) {
  if (AW.editKey !== key) return;
  AW.editKey = '';
  // 綁的是開始改的那一份草稿：改到一半換了草稿，仍寫回原本那一份（SELF-CHECK 4）
  const d = AW.drafts[AW.editDraft || AW.draftId];
  const f = d && d.fields.find(x => x.key === key);
  if (!d || !f) return render();
  const same = String(f.value == null ? '' : f.value) === String(value).trim();
  if (same) return render();
  const id = d.id;
  try { awPutDraft((await awFetch(AW_API + '/drafts/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify({ fields: [{ key, value: String(value).trim() }] }) })).draft); toast('已改成新版本'); }
  catch (e) { toast(esc(e.message)); }
  render();
}
function awReviseKey(e) {
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return;
  e.preventDefault();
  awRevise();
}
async function awRevise() {
  const id = AW.draftId, text = String(AW.reviseText || '').trim();
  if (!text || AW.busy) return;
  AW.busy = 'revise'; render();
  try { awPutDraft((await awFetch(AW_API + '/drafts/' + encodeURIComponent(id), { method: 'POST', body: JSON.stringify({ action: 'revise', text }) })).draft); AW.reviseText = ''; toast('已改成草稿 v' + AW.drafts[id].version); }
  catch (e) { toast(esc(e.message)); }
  AW.busy = ''; render();
}
async function awSubmit(id) {
  try { awPutDraft((await awFetch(AW_API + '/drafts/' + encodeURIComponent(id), { method: 'POST', body: JSON.stringify({ action: 'submit' }) })).draft); toast('已送去確認：確認流程接手後逐欄確認'); awLoadPending(); }
  catch (e) { toast(esc(e.message)); }
  render();
}
function awOpenCite(cite) {
  const m = String(cite).match(/^line:(\d{4}-\d{2}-\d{2}):([^:]+):(.+)$/);
  if (m) return jaJumpLine(m[1], m[2], m[3]);
  const i = String(cite).indexOf(':');
  if (i > 0) objRefOpen(cite.slice(0, i), cite.slice(i + 1));
}
/** 存到雲端：走專案雲端資料夾既有的上傳（客戶共用資料夾 409 → 先問你），再記到草稿上。 */
async function awSaveCloud(id) {
  const d = AW.drafts[id];
  const s = d && d.sessionId ? jaSession(d.sessionId) : null;
  const f = s && AW.folder[s.id];
  if (!f || !f.linked || !f.project) return toast('這個工作對話還沒有連結雲端資料夾');
  const fmt = v => (typeof v === 'number' ? v.toLocaleString('en-US') : v == null ? '—' : String(v));
  const md = [`# ${d.title}`, '', `草稿 v${d.version}（AI 草擬，送去確認前不是定稿）`, '', '| 欄位 | 值 | 來源 |', '| --- | --- | --- |', ...d.fields.map(x => `| ${x.label} | ${fmt(x.value)} | ${(x.source && x.source.label) || ''} |`), ''].join('\n');
  const name = d.title.replace(/[\\/:*?"<>|]/g, '_') + '_v' + d.version + '_' + TODAY.replace(/-/g, '') + '.md';
  const file = new File([md], name, { type: 'text/markdown' });
  try {
    if (typeof pmcUploadOne !== 'function') throw Error('雲端上傳還沒載入');
    const out = await pmcUploadOne(f.project.id, f.folder.id, file);
    awPutDraft((await awFetch(AW_API + '/drafts/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify({ cloud: { fileId: out.id, name: out.name || name } }) })).draft);
    toast('已存到雲端「' + esc(f.folder.path) + '」');
    awLoadFolder(s.id);
  } catch (e) { toast(esc(e.message)); }
  render();
}

/* ---------- A-05：待確認 ---------- */

async function awLoadPending() {
  if (!OP_LIVE || AW.pendingBusy) return;
  AW.pendingBusy = true;
  try { AW.pending = await awFetch(AW_API + '/pending'); AW.pendingErr = ''; }
  catch (e) { AW.pendingErr = e.message; }
  AW.pendingBusy = false;
  if (S.wb === 'ai' && S.tab === JA_TAB) render();
}
function awPendRows() {
  const p = AW.pending;
  if (!p) return [];
  const q = AW.pq.trim().toLowerCase();
  return p.pending.map(x => {
    const pr = x.proposal || {}, d = x.draft || null;
    const title = d ? d.title + '（草稿 v' + d.version + '）' : pr.kind === 'status_change' ? `${(pr.target && pr.target.name) || pr.title}：${(pr.target && pr.target.fromLabel) || ''} → ${(pr.target && pr.target.toLabel) || ''}` : pr.title;
    const proj = pr.project && typeof P === 'function' ? P(pr.project) : null;
    return { key: x.key, kind: x.kind, title: (proj && pr.kind !== 'status_change' ? proj.t + '：' : '') + title, owner: d ? DB.me : pr.owner || (pr.kind === 'task' || pr.kind === 'project_task' ? DB.me : ''), due: pr.due || '', from: x.sessionTitle, sid: x.sessionId, mid: x.messageId, pid: pr.id, at: x.at, item: x, group: x.sessionId };
  }).filter(r => (AW.ptab === 'all' || r.kind === AW.ptab) && (!AW.pWho || r.owner === AW.pWho) && (!AW.pFrom || r.sid === AW.pFrom) && (!q || String(r.title).toLowerCase().includes(q) || String(r.from).toLowerCase().includes(q)));
}
const awBatchable = r => r.kind === 'task' || r.kind === 'agenda' || r.kind === 'project_task';
function awPendingView() {
  const p = AW.pending;
  if (!p) return `${awTop(['AI', '待確認', '提案'])}<div class="aw-pad">${AW.pendingErr ? `<div class="sg-warn">${esc(AW.pendingErr)}</div>` : '<div class="ja-empty-l">讀取中…</div>'}</div>`;
  const rows = awPendRows();
  for (const k of [...AW.picked]) if (!rows.some(r => r.key === k && awBatchable(r))) AW.picked.delete(k);
  const n = AW.picked.size;
  const kinds = ['all', 'task', 'agenda', 'project_task', 'status_change', 'document'];
  const countOf = k => p.pending.filter(x => k === 'all' || x.kind === k).length;
  const sessions = [...new Map(p.pending.map(x => [x.sessionId, x.sessionTitle])).entries()].filter(([id]) => id);
  const filters = ssotFilters({
    id: 'awp',
    chips: kinds.filter(k => k === 'all' || k !== 'agenda' || countOf(k)).map(k => ({ label: k === 'all' ? '全部' : AW_KIND[k].label, count: countOf(k) || null, on: AW.ptab === k, onClick: () => { AW.ptab = k; render(); } })),
    drops: [
      { label: '負責', value: AW.pWho, valueLabel: person(AW.pWho), options: [{ v: '', label: '全部' }, ...Object.keys(DB.people || {}).map(k => ({ v: k, label: person(k) }))], onPick: v => { AW.pWho = v; render(); } },
      { label: '來自對話', value: AW.pFrom, valueLabel: (sessions.find(([id]) => id === AW.pFrom) || [])[1], options: [{ v: '', label: '全部' }, ...sessions.map(([id, t]) => ({ v: id, label: t }))], onPick: v => { AW.pFrom = v; render(); } }
    ],
    search: { value: AW.pq, placeholder: '搜尋', onInput: q => { AW.pq = q; render(); } }
  });
  const table = ssotTable({
    id: 'awPending',
    label: '待確認',
    rows,
    groups: AW.pview === 'session' ? sessions.map(([id, t]) => ({ k: id, label: t })) : null,
    selected: AW.psel,
    pick: { has: k => AW.picked.has(k), toggle: (k, on) => { const r = rows.find(x => x.key === k); if (r && !awBatchable(r)) return toast(r.kind === 'status_change' ? '狀態變更要寫理由，請在列內展開套用' : '文件草稿請打開後送去確認'); if (on) AW.picked.add(k); else AW.picked.delete(k); render(); }, all: (keys, on) => { keys.forEach(k => { const r = rows.find(x => x.key === k); if (r && awBatchable(r)) { if (on) AW.picked.add(k); else AW.picked.delete(k); } }); render(); } },
    cols: [
      { k: 'kind', label: '種類', type: 'html', w: '96px', get: r => `<span class="ssot-tag ${AW_KIND[r.kind].tone}">${AW_KIND[r.kind].label}</span>` },
      { k: 'title', label: '提案', type: 'html', get: r => `<span class="aw-pt" ${r.item.proposal && r.item.proposal.sources && r.item.proposal.sources.length ? awTip(`<div class="aw-tip-h aw-ai">AI 依據</div><div>${esc(r.item.proposal.sources.slice(0, 3).join('、'))}</div>`) : ''}>${esc(r.title)}</span>` },
      { k: 'owner', label: '負責', type: 'person', w: '120px' },
      { k: 'due', label: '到期', type: 'date', w: '70px', opt: true },
      { k: 'from', label: '來自對話', type: 'html', w: '220px', opt: true, get: r => r.sid ? `<button type="button" class="aw-from" ${awTip(`<button type="button" class="aw-link" ${bind('click', () => awOpenFrom(r))}>在對話裡打開這個提案（同一張卡）</button>`)} ${bind('click', event => { event.stopPropagation(); awOpenFrom(r); })}>${svg('message', 12)}<span>${esc(r.from || '對話')}</span></button>` : '' },
      { k: 'at', label: '草擬', type: 'html', w: '86px', opt: true, get: r => `<span class="aw-dim">${esc(awAgo(r.at))}</span>` },
      { k: 'act', label: '', type: 'html', w: '64px', get: r => (awBatchable(r) ? `<button type="button" class="btn sm aw-make" data-aw-make="${esc(r.key)}" ${bind('click', event => { event.stopPropagation(); awPendSettle(r, true); })}>建立</button>` : '') }
    ],
    // 點列只選取（狀態變更展開理由、文件草稿打開來看；都不寫入）；建立只由 Enter、列尾「建立」或批次按鈕（第 18 輪 B2）
    onRow: (r, how) => {
      AW.psel = r.key;
      if (how.open && how.via === 'key') return awPendOpen(r);
      if (how.open && r.kind === 'status_change') { AW.popen = AW.popen === r.key ? '' : r.key; return render(); }
      if (how.open && r.kind === 'document') return awOpenDraft(r.item.draft.id);
      render();
    },
    after: (r, span) => (AW.popen === r.key && r.kind === 'status_change' ? awStatusExpand(r, span) : ''),
    empty: p.pending.length ? '沒有符合篩選的提案' : 'AI 還沒有草擬要你決定的事'
  });
  const done = p.processed.map(x => {
    const pr = x.proposal || {}, d = x.draft || null;
    const what = d ? (d.status === 'submitted' ? `送去確認「${d.title}」` : d.status === 'dismissed' ? `不要文件草稿「${d.title}」` : `文件草稿「${d.title}」`) : `${pr.status === 'accepted' ? '已建立' : '略過'}${AW_KIND[pr.kind] ? AW_KIND[pr.kind].label : ''}「${pr.kind === 'status_change' ? (pr.target && pr.target.name) || pr.title : pr.title}」`;
    const who = d ? (d.handoff && d.handoff.by) || d.settledBy || DB.me : pr.by;
    const objBtn = pr.rid && pr.status === 'accepted' ? `<button type="button" class="aw-link" ${bind('click', () => awOpenResult(pr))}>看物件</button>` : d ? `<button type="button" class="aw-link" ${bind('click', () => awOpenDraft(d.id))}>打開</button>` : '';
    return `<tr><td>${svg(pr.status === 'dismissed' || (d && d.status === 'dismissed') ? 'x' : 'check', 12)} ${esc(what)} ${objBtn}</td><td>${awWho(who)}</td><td class="aw-dim">${esc(awMd(x.at))} · ${esc(person(who) || who || '')}${pr.status === 'dismissed' ? '按了不要' : ''}</td></tr>`;
  }).join('');
  return `${awTop(['AI', '待確認', AW.ptab === 'document' ? '文件草稿' : '提案'], awSeg([['table', '表格'], ['session', '依對話']], AW.pview, v => { AW.pview = v; render(); }, '檢視'))}
    <div class="aw-pad">
      <div class="aw-ph"><div><div class="aw-dim">待確認 · ${p.counts.proposals} 個提案、${p.counts.drafts} 份文件草稿</div><h2>AI 草擬的，等你決定</h2></div><span class="sp"></span>
        <button type="button" class="btn pri" data-aw-batch ${n ? '' : 'disabled'} ${bind('click', (event, el) => awBatchCreate(el))}>${svg('check', 13)} 建立選取的 ${n} 項</button></div>
      ${filters}${table}
      <div class="aw-done-h">已處理（最近 ${p.processedDays} 天）</div>
      <table class="aw-done"><thead><tr><th>結果</th><th>誰</th><th>何時</th></tr></thead><tbody>${done || '<tr><td colspan="3" class="aw-dim">最近 7 天沒有處理過的</td></tr>'}</tbody></table>
    </div>`;
}
function awStatusExpand(r, span) {
  const pr = r.item.proposal, t = pr.target || {};
  const src = (pr.sources || [])[0];
  return `<tr class="aw-x"><td colspan="${span}"><div class="aw-x-in" data-prop-inline="${esc(r.key)}">
    <label class="aw-x-r"><span>理由</span><input class="om-in" data-f="reason" value="${esc(t.reason || '')}" placeholder="${esc(t.reason ? '' : '往回改、結案、取消一定要寫')}" aria-label="理由" ${bind('keydown', (event, element) => { if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); awPendSettle(r, true); } })}></label>
    <button type="button" class="aw-link" ${bind('click', () => awPendSettle(r, false))}>不要</button><button type="button" class="btn sm pri" ${bind('click', () => awPendSettle(r, true))}>${svg('check', 12)} 套用狀態變更</button>
    <div class="aw-dim aw-x-f">目前狀態：${esc(t.fromLabel || '')}${src ? ' · AI 依 ' + esc(src) : ''} · 套用時若狀態已經變了會擋下來</div></div></td></tr>`;
}
function awPendOpen(r) {
  if (r.kind === 'document') return awOpenDraft(r.item.draft.id);
  if (r.kind === 'status_change') { AW.popen = AW.popen === r.key ? '' : r.key; return render(); }
  awPendSettle(r, true);
}
async function awOpenFrom(r) {
  if (!r.sid) return;
  AW.page = 'chat';
  jaOpen(r.sid);
  const k = r.mid + '|' + r.pid;
  runtime._afterRender = () => { const el = root.querySelector('[data-prop="' + CSS.escape(k) + '"]'); if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('rq-flash'); setTimeout(() => el.classList.remove('rq-flash'), 2900); } };
  nav('ai', JA_TAB);
}
function awOpenResult(pr) {
  if (pr.kind === 'project_task' && typeof ISS === 'function' && ISS(pr.rid)) return objRefOpen('issue', pr.rid);
  if (pr.kind === 'status_change') return toast('已套用：' + ((pr.target && pr.target.name) || ''));
  objRefOpen('doc_object', pr.rid);
}

/** 建一個提案（不換頁）：議題／任務寫進「我」今天的日誌（agCreate），專案工作走專案頁同一條，狀態變更走 pmStatusApply。 */
function awCreateOne(r, reason) {
  const p = r.item.proposal;
  if (!p || p.status !== 'pending') return '';
  if (p.kind === 'project_task') return jaPropMakeTask(p, { title: p.title, owner: p.owner || DB.me, due: p.due || '', detail: p.detail || '' });
  if (p.kind === 'status_change') return jaPropApplyStatus(p, reason) ? p.target.id : '';
  saveJournalDraft();
  const back = S.jday;
  S.jday = TODAY;
  if (!canWriteJournal()) { S.jday = back; toast('現在看的不是你的日誌，切回自己的日誌再建立'); return ''; }
  const arr = currentJournal().blocks;
  const last = arr[arr.length - 1];
  if (last && TEXTY(last.t) && !String(last.text || '').trim() && !(last.refs && last.refs.length)) arr.pop();
  const head = { id: newBid(), t: 'p', ind: 0, text: p.title };
  arr.push(head);
  String(p.detail || '').split('\n').map(x => x.trim()).filter(Boolean).slice(0, 20).forEach(line => arr.push({ id: newBid(), t: 'p', ind: 1, text: line }));
  const d = agCreate(head, p.kind === 'task' ? { owner: p.owner || DB.me, ...(p.due ? { due: p.due } : {}) } : (p.due ? { due: p.due } : {}));
  return d ? d.id : '';
}
async function awPendSettle(r, accept) {
  const p = r.item.proposal;
  if (!p) return;
  let rid = '';
  if (accept) {
    const reasonEl = root.querySelector('[data-prop-inline="' + CSS.escape(r.key) + '"] [data-f="reason"]');
    rid = awCreateOne(r, reasonEl ? String(reasonEl.value || '').trim() : '');
    if (!rid) return render();
  }
  try { await jaPropRecord(r.sid, r.mid, r.pid, accept ? 'accepted' : 'dismissed', rid || undefined); }
  catch (e) { toast((accept ? '已建立，但沒有記回對話：' : '') + esc(e.message)); }
  // 處理完自動到下一筆（DP9）
  const rows = awPendRows(), at = rows.findIndex(x => x.key === r.key);
  const next = rows.slice(at + 1).find(x => x.key !== r.key) || rows.slice(0, at).reverse()[0];
  AW.popen = ''; AW.picked.delete(r.key); AW.psel = next ? next.key : '';
  await awLoadPending();
  if (next) ssotRefocus('awPending', next.key);
}
function awBatchCreate(anchor) {
  const rows = awPendRows().filter(r => AW.picked.has(r.key) && awBatchable(r));
  if (!rows.length) return;
  // 批次寫入先問一次（第 18 輪 B2）：會寫進今天的日誌與專案。
  // 第 26c 輪：不用瀏覽器原生 confirm（置中），改成貼著這顆按鈕的確認（全站同一個 ifConfirm）。
  const at = anchor && anchor.isConnected ? anchor : root.querySelector('[data-aw-batch]');
  const ask = { title: `建立選取的 ${rows.length} 項？`, body: '任務與議題會寫進你今天的日誌，專案工作會建在專案裡。', verb: '建立', danger: false, onConfirm: () => awBatchRun(rows) };
  if (typeof ifConfirm === 'function' && at) return ifConfirm(at, ask);
  return awBatchRun(rows);
}
async function awBatchRun(rows) {
  let ok = 0;
  for (const r of rows) {
    const rid = awCreateOne(r, '');
    if (!rid) continue;
    try { await jaPropRecord(r.sid, r.mid, r.pid, 'accepted', rid); ok++; } catch (e) { toast('已建立，但沒有記回對話：' + esc(e.message)); }
  }
  AW.picked.clear();
  toast(`已建立 ${ok} 項`);
  await awLoadPending();
}

/* ---------- F-02：上傳 401 後 AI 讀數字（只限負責人，#44 收據不在這裡） ---------- */

const AW_VAT_KEYS = ['sales', 'salesTax', 'purchase', 'purchaseTax', 'payable'];
async function awVatRead(x, again) {
  if (!OP_LIVE || !isOwner() || !x.run || !x.run.file) return;
  const st = AW.vat[x.key] = AW.vat[x.key] || {};
  if (st.busy || (st.draft && !again)) return;
  st.busy = true; st.err = '';
  try { st.draft = (await awFetch(AW_API + '/drafts', { method: 'POST', body: JSON.stringify({ action: 'read401', runRef: x.key }) })).draft; }
  catch (e) { st.err = e.message; }
  st.busy = false;
  // 正在檢查器裡打數字：不整頁重畫（會吃掉輸入與注音組字），等下一次重畫再帶入
  const focus = (typeof shadow !== 'undefined' && shadow.activeElement) || doc.activeElement;
  if (focus && focus.closest && focus.closest('[data-fr-insp]') && /^(INPUT|TEXTAREA)$/.test(focus.tagName)) return;
  if (root.querySelector('[data-fr-insp]')) render();
}
function awVatWhy(k, diff, d) {
  if (d && d.reason) return d.reason;
  if (Math.abs(diff) <= 10) return '差額很小，多半是稅額四捨五入';
  if (k === 'purchase' || k === 'purchaseTax') return '可能有進項發票還沒歸帳，或記在別的月份';
  if (k === 'sales' || k === 'salesTax') return '可能有銷項發票開在別的月份，或還沒開立';
  return '跟著銷項或進項的差異一起變';
}
if (typeof frVatBlock === 'function') {
  const awBaseVatBlock = frVatBlock;
  frVatBlock = function (x) {
    const owner = isOwner() && OP_LIVE;
    const st = owner ? AW.vat[x.key] : null;
    // 上傳過（伺服器存的是 objectKey；伺服器自己用它找那一份檔案）才請 AI 讀
    if (owner && !x.done && x.run && x.run.file && (x.run.file.objectKey || x.run.file.refCode) && !st) setTimeout(() => awVatRead(x), 0);
    const ai = st && st.draft && st.draft.status === 'draft' ? st.draft : null;
    const byKey = {};
    if (ai) (ai.fields || []).forEach(f => (byKey[f.key] = f));
    // 待確認的值先放進欄位（人還沒打過的那幾格），按「確認數字並完成」才寫進帳
    if (ai && !x.done) {
      const d = (S.fr.draft[x.key] = S.fr.draft[x.key] || {});
      const vat = (finPeriodRec(x.period) && finPeriodRec(x.period).vat) || {};
      AW_VAT_KEYS.forEach(k => { if (d[k] === undefined && vat[k] == null && byKey[k] && byKey[k].value != null) d[k] = String(byKey[k].value); });
    }
    let html = awBaseVatBlock(x);
    if (!owner || x.done) return html;
    const tag = st && st.busy ? `<span class="ssot-tag info">${svg('sparkles', 11)} AI 讀取中…</span>`
      : ai ? `<span class="ssot-tag info" data-aw-vat-tag>${svg('sparkles', 11)} AI 讀取 · 待確認</span>${ai.mock ? '<span class="aw-dim">示範模式沒有讀檔，請照檔案填</span>' : ''}`
      : st && st.err ? `<span class="ssot-tag danger">${esc(st.err)}</span>` : '';
    html = html.replace(/<div class="fr-sec-h">401 表的數字 <span class="ssot-chip">照檔案填，可手改<\/span><\/div>/, `<div class="fr-sec-h">AI 讀到的數字 ${tag}${x.run && x.run.file && !(st && st.busy) ? `<button type="button" class="fr-link" ${bind('click', () => awVatRead(x, true))}>${ai ? '重讀' : 'AI 讀數字'}</button>` : ''}</div>`);
    if (!ai) return html;
    html = html.replace(/class="om-in fr-num" data-fr-vatk="(\w+)"/g, (m, k) => {
      const f = byKey[k];
      if (!f || f.value == null) return m;
      const d = S.fr.draft[x.key] || {};
      const same = String(d[k] ?? '') === String(f.value);
      const src = f.source || {};
      return `class="om-in fr-num${same ? ' aw-ai-val' : ''}" data-fr-vatk="${k}" data-aw-ai="${same ? 'pending' : 'edited'}" title="${esc((src.page ? 'AI 依 401 表 p.' + src.page : 'AI 依 401 表') + (src.quote ? '「' + src.quote + '」' : '') + (same ? ' · 待確認' : ' · 你改過'))}" ${awTip(`<div class="aw-tip-h aw-ai">${esc(src.page ? '401 表 p.' + src.page : '401 表')}</div>${src.quote ? `<div>「${esc(src.quote)}」</div>` : '<div class="aw-dim">模型沒有給原文引句</div>'}<div class="aw-dim aw-tip-f">只顯示頁碼與原文引句（位置不可信時不畫框）</div>`)}`;
    });
    // 差異標紅＋可能原因
    const ours = typeof frVatOurs === 'function' ? frVatOurs(x.period) : {};
    const d = S.fr.draft[x.key] || {};
    const whys = AW_VAT_KEYS.map(k => {
      const filed = String(d[k] ?? '').trim() === '' ? null : Number(d[k]);
      const our = ours[k];
      if (filed == null || our == null || !isFinite(filed) || filed === our) return '';
      const diff = filed - our;
      const label = (byKey[k] && byKey[k].label) || k;
      return `<li data-aw-why="${esc(k)}"><b>${esc(label)}</b> 差 ${diff > 0 ? '+' : '−'}${esc(Math.abs(diff).toLocaleString('en-US'))}：${esc(awVatWhy(k, diff, byKey[k]))}</li>`;
    }).filter(Boolean);
    if (whys.length) html = html.replace(/(<\/table>)/, `$1<ul class="aw-vat-why">${whys.join('')}</ul>`);
    return html;
  };
}
if (typeof frVatConfirm === 'function') {
  const awBaseVatConfirm = frVatConfirm;
  frVatConfirm = function (x) {
    const st = AW.vat[x.key];
    const r = awBaseVatConfirm(x);
    // 人按了「確認數字並完成」：AI 讀數的草稿標成已採用（數字本身由上面那一筆命令寫進帳）
    if (st && st.draft && st.draft.status === 'draft') setTimeout(() => {
      const run = (DB.finRuns || []).find(z => z.id === x.key);
      if (run && run.st === 'done') awFetch(AW_API + '/drafts/' + encodeURIComponent(st.draft.id), { method: 'POST', body: JSON.stringify({ action: 'apply' }) }).then(o => { st.draft = o.draft; }).catch(() => {});
    }, 0);
    return r;
  };
}

/* ---------- S-02-b：持續討論的目前結論＋下一步（只有發起人，signal-requests 呼叫） ---------- */

async function awDiscLoad(id) {
  const st = AW.disc[id] = AW.disc[id] || {};
  if (st.loaded || st.busy || !OP_LIVE) return;
  st.loaded = true;
  try { const list = (await awFetch(AW_API + '/drafts?kind=request_summary&subject=' + encodeURIComponent(id))).drafts || []; st.draft = list.find(d => d.status === 'draft') || null; }
  catch { st.draft = null; }
  if (st.draft) render();
}
async function awDiscSummarize(id) {
  const st = AW.disc[id] = AW.disc[id] || {};
  if (st.busy) return;
  st.busy = true; st.err = ''; render();
  try { st.draft = (await awFetch(AW_API + '/drafts', { method: 'POST', body: JSON.stringify({ action: 'summarize', requestRef: id }) })).draft; st.filled = false; }
  catch (e) { st.err = e.message; }
  st.busy = false; render();
}
/** 把 AI 草稿帶進結論框與下一步（人還沒寫的時候），人按「確認結論並結案」才寫入。 */
function awDiscFill(id) {
  const st = AW.disc[id];
  if (!st || !st.draft || st.filled) return;
  st.filled = true;
  const c = (st.draft.fields || []).find(f => f.key === 'conclusion');
  if (c && !String(S.sr.concl[id] || '').trim()) S.sr.concl[id] = String(c.value || '');
  const steps = (st.draft.fields || []).filter(f => /^next\d+$/.test(f.key) && String(f.value || '').trim());
  if (steps.length && typeof srNextOf === 'function') {
    const list = srNextOf(id);
    if (!list.some(s => String(s.x || '').trim())) S.sr.next[id] = steps.map(f => ({ who: DB.people && DB.people[f.label] ? f.label : DB.me, x: String(f.value), due: /^\d{4}-\d{2}-\d{2}$/.test((f.source || {}).label || '') ? f.source.label : '' }));
  }
}
function awDiscApplied(id) {
  const st = AW.disc[id];
  if (st && st.draft && st.draft.status === 'draft') awFetch(AW_API + '/drafts/' + encodeURIComponent(st.draft.id), { method: 'POST', body: JSON.stringify({ action: 'apply' }) }).then(o => { st.draft = o.draft; }).catch(() => {});
}
/** 目前結論那一列的標籤與按鈕（signal-requests 的 srDiscussX 呼叫）。 */
function awDiscHead(r) {
  if (!OP_LIVE) return `<span class="ssot-tag info">${svg('sparkles', 11)} AI 摘要 · 未接上</span>`;
  if (r.from !== DB.me) return '';
  awDiscLoad(r.id);
  const st = AW.disc[r.id] || {};
  if (st.busy) return `<span class="ssot-tag info">${svg('sparkles', 11)} AI 整理中…</span>`;
  if (st.draft) { awDiscFill(r.id); return `<span class="ssot-tag info" data-aw-disc="draft" title="${esc((st.draft.fields[0] && st.draft.fields[0].source && st.draft.fields[0].source.label) || '')}">${svg('sparkles', 11)} AI 摘要 · 未確認${st.draft.mock ? '（示範）' : ''}</span><button type="button" class="sr-link" ${bind('click', () => awDiscSummarize(r.id))}>重新整理</button>`; }
  return `${st.err ? `<span class="ssot-tag danger">${esc(st.err)}</span>` : ''}<button type="button" class="sr-link" data-aw-disc="ask" ${bind('click', () => awDiscSummarize(r.id))}>${svg('sparkles', 11)} AI 整理目前結論</button>`;
}
