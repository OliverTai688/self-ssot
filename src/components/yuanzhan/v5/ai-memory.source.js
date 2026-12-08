/* ==================================================================
   AI › 長期記憶、技能、對話習慣（新版介面 A-06～A-08，PLN-077 第 19 輪）

   同一個公司 AI（RES-042）：記憶與習慣只是「這一輪送給模型的資料」，技能是工具庫的工具組開關。
     右側分頁    長期記憶（這個對話用到的、新學到等你確認）｜技能（工具組預設、每組開關）｜對話習慣
     答案下方    「記住這件事」（人按了才生效）、「用了 N 則記憶」（hover 看是哪幾則）
     設定        長期記憶（A-06-b 全部記憶表）、工具庫（A-07-b 工具組表，負責人逐組開關）

   伺服器：/api/company/operating/ai/{memories,toolsets,habits}。權限全部在伺服器（ai-memory.service.ts）：
   看不到的記憶回 404；公司、專案、金流記憶只有負責人能建立與管理；共享對話不用私人記憶；金流記憶只在負責人的金流對話。
   這裡只照伺服器回來的 canManage／isOwner 畫按鈕。事件一律 bind()；輸入框打字不整頁重畫，注音組字中的 Enter 不送出。
   ================================================================== */

const AM = {
  /** sessionId → { used, hiddenUsed, byMessage, candidates, key } */
  sess: Object.create(null), sessBusy: Object.create(null),
  /** sessionId → 技能分頁資料 */
  skills: Object.create(null),
  /** 全部記憶表 */
  all: null, allBusy: false, allErr: '', filter: 'all', q: '', proj: '', src: '', view: 'table', picked: new Set(), open: '', uses: Object.create(null), menu: '',
  /** 新增記憶表單 { body, scope, projectRef } */
  add: null,
  /** 編輯浮層 { id, body, scope, projectRef, confirmDel } */
  edit: null,
  /** 「記住這件事」 { sid, mid, body, scope, projectRef } */
  rem: null,
  /** 工具庫 */
  lib: null, libBusy: false, libErr: '', libFilter: 'all', libRisk: '', libQ: '', libView: 'table', libOpen: '',
  /** 對話習慣 */
  habits: null, habitsBusy: false, companyEdit: null,
  busy: ''
};

/* lucide 圖示（eye、ellipsis、pause、user）：圖示表裡還沒有的才補 */
I.eye ??= '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>';
I.more ??= '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>';
I.pause ??= '<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>';
I.user ??= '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>';

const AM_SCOPE = {
  personal: { label: '私人', tone: 'info' },
  project: { label: '專案', tone: 'ok' },
  company: { label: '公司', tone: 'pri' },
  finance: { label: '金流 · 只負責人', tone: 'danger' }
};
/** 與 src/lib/ai/memory/memory.ts 的 presetGroups 一致（伺服器才是權威，新對話頁只用來畫開關）。 */
function amPresetGroups(agent, mode) {
  const base = agent === 'project' ? ['journal', 'project', 'interview'] : agent === 'cashflow' ? ['cashflow', 'journal'] : ['journal'];
  return mode === 'work' ? base.concat(['drive', 'docs']) : base;
}
const AM_ABILITY_TONE = { '讀': 'muted', '讀＋提案': 'warn', '提案': 'warn', '唯讀 · 高風險': 'danger' };
const AM_STATUS_TONE = { '上線': 'ok', '示範': 'warn', '規劃中': 'warn', '只在月結': 'muted' };

/* ---------- 伺服器 ---------- */

async function amLoadSession(sid, key) {
  if (!OP_LIVE || !sid || AM.sessBusy[sid]) return;
  AM.sessBusy[sid] = true;
  try { AM.sess[sid] = Object.assign(await awFetch(AW_API + '/memories?session=' + encodeURIComponent(sid)), { key }); }
  catch (e) { AM.sess[sid] = { used: [], hiddenUsed: 0, byMessage: {}, candidates: [], key, err: e.message }; }
  AM.sessBusy[sid] = false;
  if (jaOnPage()) render();
}
/** 對話的訊息變了（新的回答、停止、錯誤）就重讀一次用到的記憶與候選。 */
function amSessionData(sid) {
  if (!sid) return null;
  const msgs = JA.msgs[sid] || [];
  const last = msgs[msgs.length - 1];
  const key = msgs.length + ':' + (last ? last.status : '') + ':' + (JA.live && JA.live.sessionId === sid ? 'live' : '');
  const cur = AM.sess[sid];
  if ((!cur || cur.key !== key) && !(JA.live && JA.live.sessionId === sid) && !AM.sessBusy[sid]) amLoadSession(sid, key);
  return cur || null;
}
async function amLoadAll() {
  if (!OP_LIVE || AM.allBusy) return;
  AM.allBusy = true;
  try { const d = await awFetch(AW_API + '/memories'); AM.all = d.memories || []; AM.isOwner = !!d.isOwner; AM.allErr = ''; }
  catch (e) { AM.allErr = e.message; AM.all = AM.all || []; }
  AM.allBusy = false;
  if (jaOnPage()) render();
}
async function amLoadSkills(sid) {
  if (!OP_LIVE || !sid || AM.skills[sid] === 'loading') return;
  AM.skills[sid] = 'loading';
  try { AM.skills[sid] = await awFetch(AW_API + '/toolsets?session=' + encodeURIComponent(sid)); }
  catch (e) { AM.skills[sid] = { err: e.message, groups: [] }; }
  if (jaOnPage()) render();
}
async function amLoadLib() {
  if (!OP_LIVE || AM.libBusy) return;
  AM.libBusy = true;
  try { AM.lib = await awFetch(AW_API + '/toolsets'); AM.libErr = ''; }
  catch (e) { AM.libErr = e.message; }
  AM.libBusy = false;
  if (jaOnPage()) render();
}
async function amLoadHabits() {
  if (!OP_LIVE || AM.habitsBusy) return;
  AM.habitsBusy = true;
  try { AM.habits = await awFetch(AW_API + '/habits'); }
  catch (e) { AM.habits = { err: e.message }; }
  AM.habitsBusy = false;
  if (jaOnPage()) render();
}
/** 記憶改了：右側、全部記憶表都重讀（伺服器回來的才算數）。 */
function amRefreshMemories() {
  Object.keys(AM.sess).forEach(k => { if (AM.sess[k]) AM.sess[k].key = 'stale'; });
  if (AM.all) amLoadAll();
  render();
}

/* ---------- 共用 ---------- */

function amScopeTag(m) {
  if (m.status === 'candidate') return '<span class="ssot-tag warn">等確認</span>';
  const s = AM_SCOPE[m.scope] || AM_SCOPE.personal;
  const proj = m.scope === 'project' && m.projectRef && typeof P === 'function' && P(m.projectRef) ? ' · ' + P(m.projectRef).t : '';
  // 第 35 輪（A-16）：成員的記憶分「我的」與「公司」；公司那一種 hover 寫由負責人確認
  const label = !isOwner() && (m.scope || 'personal') === 'personal' ? '我的' : s.label;
  const tip = m.scope === 'company' ? '公司記憶 · 由負責人確認，大家的公司 AI 都會用' : label + proj;
  return `<span class="ssot-tag ${s.tone}" title="${esc(tip)}">${esc(label + proj)}</span>${m.status === 'disabled' ? '<span class="ssot-tag muted">停用</span>' : ''}`;
}
function amSrcLabel(m) {
  const s = m.source || {};
  if (s.kind === 'said') return !m.isMine && m.ownerKey && String(s.label || '').startsWith(m.ownerKey + ' ') ? (person(m.ownerKey) || m.ownerKey) + ' ' + String(s.label).slice(m.ownerKey.length + 1) : s.label || '你說的';
  return '學自' + (s.label || '對話');
}
function amSrcIcon(m) { return (m.source || {}).kind === 'said' ? 'user' : (m.source || {}).kind === 'close' ? 'file' : 'message'; }
function amOpenSource(m) {
  const s = m.source || {};
  if ((s.kind === 'conversation' || s.kind === 'close') && s.ref) { AM.edit = null; awOpenSession(s.ref); }
}
function amUsed(m) { return m.useCount ? m.useCount + ' 次' : '—'; }
/** 範圍選項：成員只有私人；負責人有私人／專案／公司；金流對話學到的只能是金流。 */
function amScopeOptions(fromCashflow) {
  if (fromCashflow) return [['finance', '金流 · 只負責人']];
  return isOwner() ? [['personal', '私人'], ['project', '專案'], ['company', '公司']] : [['personal', '私人']];
}
function amScopeSeg(cur, options, onPick, label) {
  if (options.length === 1) return `<span class="ssot-tag ${(AM_SCOPE[options[0][0]] || {}).tone || 'muted'}">${esc(options[0][1])}</span>${options[0][0] === 'personal' && !isOwner() ? '<span class="aw-dim">成員的記憶是私人的</span>' : ''}`;
  return `<div class="am-seg" role="radiogroup" aria-label="${esc(label || '範圍')}">${options.map(([k, l]) => `<button type="button" role="radio" aria-checked="${k === cur}" class="${k === cur ? 'on ' + ((AM_SCOPE[k] || {}).tone || '') : ''}" ${bind('click', () => onPick(k))}>${esc(l)}</button>`).join('')}</div>`;
}
function amProjectPick(cur, onPick) {
  const list = (DB.projects || []).filter(p => p.status !== '已結案');
  return `<select class="am-sel" aria-label="哪個專案" ${bind('change', (event, element) => onPick(element.value))}><option value="">選專案…</option>${list.map(p => `<option value="${esc(p.id)}" ${p.id === cur ? 'selected' : ''}>${esc(p.t)}</option>`).join('')}</select>`;
}
function amKeyGuard(event) { return event.isComposing || event.keyCode === 229; }

/* ---------- 寫入（全部走伺服器；回來的才算數） ---------- */

async function amPatch(id, patch, okText) {
  try {
    await awFetch(AW_API + '/memories/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify(patch) });
    if (okText) toast(okText);
    AM.edit = null;
    amRefreshMemories();
  } catch (e) { toast(esc(e.message)); }
}
async function amDelete(id) {
  if (!AM.edit || AM.edit.id !== id || !AM.edit.confirmDel) { AM.edit = Object.assign(AM.edit || { id }, { confirmDel: true }); return render(); }
  try {
    await awFetch(AW_API + '/memories/' + encodeURIComponent(id), { method: 'DELETE' });
    toast('已刪除，AI 不會再用這則記憶');
    AM.edit = null; AM.picked.delete(id);
    amRefreshMemories();
  } catch (e) { toast(esc(e.message)); }
}
function amEditOpen(m) {
  const t = root.querySelector('#awTip'); if (t) t.classList.remove('on');
  AM.edit = AM.edit && AM.edit.id === m.id ? null : { id: m.id, body: m.body, scope: m.scope, projectRef: m.projectRef || '', confirmDel: false, pos: null };
  runtime._afterRender = () => amPlacePop();
  render();
}
function amEditSave(m) {
  const e = AM.edit;
  if (!e) return;
  const body = String(e.body || '').trim();
  if (!body) return toast('記憶不能是空的');
  if (e.scope === 'project' && !e.projectRef) return toast('專案記憶要選一個專案');
  const patch = {};
  if (body !== m.body) patch.body = body;
  if (e.scope !== m.scope || (e.scope === 'project' && e.projectRef !== (m.projectRef || ''))) { patch.scope = e.scope; if (e.scope === 'project') patch.projectRef = e.projectRef; }
  if (!Object.keys(patch).length) { AM.edit = null; return render(); }
  amPatch(m.id, patch, '已存檔');
}
/** 浮層看得到的範圍：視窗，再扣掉會裁切它的祖先。position:fixed 的浮層只有在某個祖先變成它的定位基準
 *  （transform／filter／backdrop-filter，例如工作台主面板的毛玻璃）時，才會被那個祖先與更外層的 overflow 裁切。 */
function amPopBounds(pop) {
  const b = { left: 8, top: 8, right: awVw() - 8, bottom: awVh() - 8 };
  const css = el => (doc.defaultView && doc.defaultView.getComputedStyle ? doc.defaultView.getComputedStyle(el) : null);
  const isCb = cs => !!cs && ((cs.transform && cs.transform !== 'none') || (cs.filter && cs.filter !== 'none') || (cs.backdropFilter && cs.backdropFilter !== 'none') || (cs.webkitBackdropFilter && cs.webkitBackdropFilter !== 'none') || /paint|layout|strict|content/.test(cs.contain || ''));
  let el = pop.parentElement;
  while (el && el.nodeType === 1 && !isCb(css(el))) el = el.parentElement;
  for (; el && el.nodeType === 1; el = el.parentElement) {
    const cs = css(el);
    if (!cs || (cs.overflowX === 'visible' && cs.overflowY === 'visible')) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    b.left = Math.max(b.left, r.left + 8); b.top = Math.max(b.top, r.top + 8);
    b.right = Math.min(b.right, r.right - 8); b.bottom = Math.min(b.bottom, r.bottom - 8);
  }
  return b.right - b.left < 200 ? { left: 8, top: 8, right: awVw() - 8, bottom: awVh() - 8 } : b;
}
/** 浮層貼著觸發點：右側清單的那一則放在它左邊（窄的時候放在下面）；「全部記憶」表格那一列貼著列尾的鉛筆。
 *  一律夾在看得到的範圍裡（第 26c 輪：1440 表格列寬到左緣時曾畫到左軌外面被切掉），跟著畫面捲動。 */
function amPlacePop() {
  const pop = root.querySelector('.am-pop');
  if (!pop || !AM.edit) return;
  const item = root.querySelector('[data-am-mem="' + CSS.escape(AM.edit.id) + '"]') || root.querySelector('[data-ssot-key="' + CSS.escape(AM.edit.id) + '"]');
  if (!item) return;
  const pen = item.matches('[data-am-mem]') ? null : item.querySelector('[data-am-act][aria-label="改"]');
  const r = (pen || item).getBoundingClientRect();
  const box = amPopBounds(pop);
  const w = Math.min(340, box.right - box.left);
  pop.style.width = w + 'px';
  const h = pop.offsetHeight || 260;
  const clampX = x => Math.max(box.left, Math.min(box.right - w, x));
  const clampY = y => Math.max(box.top, Math.min(box.bottom - h, y));
  const left = r.left - w - 10;
  const below = r.bottom + 6 + h <= box.bottom ? r.bottom + 6 : r.top - h - 6;
  const pos = pen
    ? { left: clampX(r.right - w), top: clampY(below), w }
    : left >= box.left
      ? { left, top: clampY(r.top), w }
      : { left: clampX(r.left), top: clampY(below), w };
  // 記下位置：之後整頁重畫時浮層照樣在原處（amEditPop 用 AM.edit.pos 畫 style）
  pop.style.left = pos.left + 'px'; pop.style.top = pos.top + 'px';
  // 外殼有 backdrop-filter 的祖先會變成 fixed 的定位基準：量一次實際位置，差多少補多少
  const got = pop.getBoundingClientRect();
  if (got.width) { pos.left -= got.left - pos.left; pos.top -= got.top - pos.top; pop.style.left = pos.left + 'px'; pop.style.top = pos.top + 'px'; }
  AM.edit.pos = pos;
}
function amPopStyle() {
  const p = AM.edit && AM.edit.pos;
  return p ? `style="left:${Math.round(p.left)}px;top:${Math.round(p.top)}px;width:${Math.round(p.w)}px"` : '';
}
root.addEventListener('scroll', () => { if (AM.edit) amPlacePop(); }, { capture: true, passive: true, signal: controller.signal });

function amFindMemory(id) {
  for (const k of Object.keys(AM.sess)) {
    const d = AM.sess[k];
    if (!d) continue;
    const hit = (d.used || []).concat(d.candidates || []).find(m => m.id === id);
    if (hit) return hit;
  }
  return (AM.all || []).find(m => m.id === id) || null;
}
function amEditPop() {
  const e = AM.edit;
  if (!e) return '';
  const m = amFindMemory(e.id);
  if (!m) return '';
  const src = m.source || {};
  const srcBtn = (src.kind === 'conversation' || src.kind === 'close') && src.ref
    ? `<button type="button" class="aw-link" ${bind('click', () => amOpenSource(m))}>${esc(src.label || '對話')}${m.ownerKey ? ' · ' + esc(person(m.ownerKey) || m.ownerKey) : ''}</button>`
    : `<span>${esc(amSrcLabel(m))}</span>`;
  const used = `${m.useCount || 0} 次${m.lastUsedAt ? ' · 最後 ' + esc(awAgo(m.lastUsedAt)) : ''}${m.scope === 'project' && m.projectRef && typeof P === 'function' && P(m.projectRef) ? ' · 只在「' + esc(P(m.projectRef).t) + '」的對話用' : ''}`;
  if (!m.canManage) {
    return `<div class="am-pop" role="dialog" aria-label="這則記憶" ${amPopStyle()}>
      <div class="am-pop-h">這則記憶<button type="button" class="am-x" aria-label="關閉" ${bind('click', () => { AM.edit = null; render(); })}>${svg('x', 12)}</button></div>
      <div class="am-ro">${esc(m.body)}</div>
      <div class="am-row"><span>範圍</span>${amScopeTag(m)}</div><div class="am-row"><span>學自</span>${srcBtn}</div><div class="am-row"><span>用過</span><span>${used}</span></div>
      <div class="aw-dim">${m.scope === 'company' || m.scope === 'project' ? '公司與專案記憶只有負責人能改' : '只有記憶的主人能改'}</div></div>`;
  }
  const fromCash = m.scope === 'finance' || src.kind === 'close';
  return `<div class="am-pop" role="dialog" aria-label="改這則記憶" ${amPopStyle()}>
    <div class="am-pop-h">改這則記憶<button type="button" class="am-x" aria-label="關閉" ${bind('click', () => { AM.edit = null; render(); })}>${svg('x', 12)}</button></div>
    <textarea class="am-ta" rows="3" data-am-edit aria-label="記憶內容" ${bind('input', (event, element) => { if (AM.edit) AM.edit.body = element.value; })} ${bind('keydown', (event) => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !amKeyGuard(event)) { event.preventDefault(); amEditSave(m); } if (event.key === 'Escape' && !amKeyGuard(event)) { AM.edit = null; render(); } })}>${esc(e.body)}</textarea>
    <div class="am-row"><span>範圍</span>${m.status === 'candidate' && !isOwner() ? amScopeTag({ scope: 'personal' }) : amScopeSeg(e.scope, amScopeOptions(fromCash), k => { AM.edit.scope = k; runtime._afterRender = () => amPlacePop(); render(); }, '範圍')}</div>
    ${e.scope === 'project' ? `<div class="am-row"><span>專案</span>${amProjectPick(e.projectRef, v => { AM.edit.projectRef = v; })}</div>` : ''}
    <div class="am-row"><span>學自</span>${srcBtn}</div>
    <div class="am-row"><span>用過</span><span>${used}</span></div>
    <div class="am-pop-a"><button type="button" class="aw-link am-del" ${bind('click', () => amDelete(m.id))}>${e.confirmDel ? '確定刪除？' : '刪除'}</button><span class="sp"></span>
      ${m.status === 'candidate' ? '' : `<button type="button" class="aw-link" ${bind('click', () => amPatch(m.id, { status: m.status === 'disabled' ? 'active' : 'disabled' }, m.status === 'disabled' ? '重新啟用了' : '先停用了，AI 不會用它'))}>${m.status === 'disabled' ? '重新啟用' : '先停用'}</button>`}
      <button type="button" class="btn sm pri" data-am-save ${bind('click', () => amEditSave(m))}>存檔</button></div>
  </div>`;
}

/* ---------- 右側分頁 ---------- */

function amMemItem(m, extra) {
  const tip = `<div class="aw-tip-h">${esc(m.body)}</div><div>${esc(amSrcLabel(m))}</div><div class="aw-dim">用過 ${esc(amUsed(m))}${m.lastUsedAt ? ' · 最後 ' + esc(awAgo(m.lastUsedAt)) : ''}</div><div class="aw-dim aw-tip-f">${m.canManage ? '點一下改內容、範圍、停用或刪除' : '點一下看這則記憶'}</div>`;
  return `<div class="am-it${AM.edit && AM.edit.id === m.id ? ' on' : ''}${m.status === 'disabled' ? ' off' : ''}" data-am-mem="${esc(m.id)}" role="button" tabindex="0" ${AM.edit && AM.edit.id === m.id ? '' : awTip(tip)} ${bind('click', (event) => { if (event.target.closest && event.target.closest('[data-am-act]')) return; amEditOpen(m); })} ${bind('keydown', (event, element) => { if (event.key === 'Enter' && !amKeyGuard(event) && event.target === element) amEditOpen(m); })}>
    <div class="am-b">${esc(m.body)}</div>
    <div class="am-m">${amScopeTag(m)}<span class="am-src">${svg(amSrcIcon(m), 11)} ${esc(amSrcLabel(m))}</span><span class="sp"></span><span class="aw-dim">${esc(extra || (m.lastUsedAt ? awAgo(m.lastUsedAt) : ''))}</span></div>
  </div>`;
}
function amMemoryTab(s) {
  const head = `<div class="aw-sh"><b>這個對話用到的記憶</b><button type="button" class="aw-link" data-am-all ${bind('click', () => awGo('memories'))}>全部記憶</button></div>`;
  if (!s) return head + '<div class="ja-empty-l">開始對話後，這裡列出 AI 用到的記憶。</div>';
  const d = amSessionData(s.id);
  if (!d) return head + '<div class="ja-empty-l">讀取中…</div>';
  const used = (d.used || []).map(m => amMemItem(m, m.lastUsedHere ? awAgo(m.lastUsedHere) : '')).join('');
  const hidden = d.hiddenUsed ? `<div class="aw-dim am-hidden">${svg('lock', 11)} 另有 ${d.hiddenUsed} 則提問者自己的私人記憶，看不到內容</div>` : '';
  const cands = (d.candidates || []).map(m => `<div class="am-it am-cand" data-am-mem="${esc(m.id)}">
      <div class="am-b">${esc(m.body)}</div>
      <div class="am-m">${amScopeTag({ scope: m.scope, status: 'active' })}<span class="am-src">${svg('message', 11)} 這次對話</span><span class="sp"></span><span class="aw-dim">${esc(awAgo(m.createdAt))}</span></div>
      <div class="am-ca"><button type="button" class="btn sm am-keep" data-am-act data-am-keep="${esc(m.id)}" ${bind('click', () => amPatch(m.id, { status: 'active' }, '記住了，下一則起會用'))}>${svg('check', 12)} 記住</button><button type="button" class="aw-link" data-am-act ${bind('click', () => amPatch(m.id, { status: 'rejected' }, '不記，也不會再提議這一句'))}>不要</button></div>
    </div>`).join('');
  return head + (used || hidden ? used + hidden : '<div class="ja-empty-l">這個對話還沒用到任何記憶。</div>')
    + (cands ? `<div class="aw-sh am-cand-h"><b>新學到、等你確認</b></div>${cands}` : '')
    + (d.err ? `<div class="sg-warn">${esc(d.err)}</div>` : '');
}

function amToolTip(g, onText) {
  return `<div class="aw-tip-h">${esc(g.label)}（${g.tools.length} 支工具）</div>${g.tools.map(t => `<div class="am-tool${t.propose ? ' prop' : ''}"><code>${esc(t.id)}</code><span>${esc(t.label)}${t.propose ? ' · 只出提案卡' : ''}</span></div>`).join('')}<div class="aw-dim aw-tip-f">${esc(onText)}</div>`;
}
async function amToggleGroup(s, g, on) {
  if (!s) {
    // 新對話：記在畫面上，建立對話時一起送（jaSend）
    const off = new Set(AW.pick.off || []);
    if (on) off.delete(g.id); else off.add(g.id);
    AW.pick.off = [...off];
    return render();
  }
  try {
    AM.skills[s.id] = await awFetch(AW_API + '/toolsets', { method: 'PATCH', body: JSON.stringify({ session: s.id, group: g.id, on }) });
    toast(`${esc(g.label)}${on ? '打開' : '關掉'}了，下一則起生效`);
  } catch (e) { toast(esc(e.message)); }
  render();
}
async function amSetPreset(s, agent) {
  if (!s) { AW.pick.agent = agent; return render(); }
  try {
    AM.skills[s.id] = await awFetch(AW_API + '/toolsets', { method: 'PATCH', body: JSON.stringify({ session: s.id, agent }) });
    const cur = jaSession(s.id);
    if (cur) cur.agent = agent;
    toast('換成' + esc((JA_TEAM.find(a => a.id === agent) || {}).nm || agent) + '，下一則起生效');
  } catch (e) { toast(esc(e.message)); }
  render();
}
function amSkillsTab(s) {
  const presets = awPresets();
  let groups, canToggle, agent;
  if (s && s.id && s.isOwner !== undefined) {
    const d = AM.skills[s.id];
    if (d === undefined) amLoadSkills(s.id);
    if (!d || d === 'loading') return `<div class="aw-sh"><b>工具組預設</b></div><div class="ja-empty-l">讀取中…</div>`;
    groups = d.groups || []; canToggle = !!d.canToggle; agent = d.agent || s.agent;
  } else {
    // 新對話頁：照新對話的選擇畫（伺服器建立時再算一次）
    agent = AW.pick.agent; canToggle = true;
    const inPreset = new Set(amPresetGroups(agent, AW.pick.mode));
    const off = new Set(AW.pick.off || []);
    groups = AW_SKILLS.filter(x => !x.owner || isOwner()).map(x => ({ id: x.k, label: x.name, ability: x.mode, desc: x.desc, tools: [], inPreset: inPreset.has(x.k), orgOff: false, sessionOff: off.has(x.k), on: inPreset.has(x.k) && !off.has(x.k) }));
  }
  const chips = presets.map(p => {
    const locked = !canToggle || (s && (agent === 'cashflow' || p.id === 'cashflow'));
    const why = !canToggle ? '只有建立者能換' : p.id === 'cashflow' ? '金流助理要開新的金流對話' : agent === 'cashflow' ? '金流對話不能換成別的工具組' : '切換就換整組，下一則起生效';
    return `<button type="button" class="aw-chip${p.id === agent ? ' on' : ''}" data-am-preset="${esc(p.id)}" title="${esc(why)}" ${locked && p.id !== agent ? 'disabled' : ''} ${bind('click', () => { if (p.id !== agent && !locked) amSetPreset(s && s.id ? s : null, p.id); })}>${esc(p.nm)}</button>`;
  }).join('');
  const rows = groups.map(g => {
    const why = g.orgOff ? '負責人已關閉整組' : !g.inPreset ? '這個工具組預設沒有這組，換預設才有' : !canToggle ? '只有建立者能開關' : g.on ? '這個對話開著；關掉後下一則起不用' : '這個對話關著；打開後下一則起可以用';
    const can = canToggle && g.inPreset && !g.orgOff;
    const tone = AM_ABILITY_TONE[g.ability] || 'muted';
    const tip = g.tools && g.tools.length ? awTip(amToolTip(g, why)) : `title="${esc(why)}"`;
    return `<div class="aw-skill am-skill" data-am-group="${esc(g.id)}"><div><b ${tip}>${esc(g.label)}</b> <span class="ssot-tag ${tone}">${esc(g.ability)}</span><div class="aw-dim">${esc(g.desc)}</div></div>
      <button type="button" class="aw-sw${g.on ? ' on' : ''}" role="switch" aria-checked="${!!g.on}" aria-label="${esc(g.label)}" title="${esc(why)}" ${can ? '' : 'disabled'} ${bind('click', () => { if (can) amToggleGroup(s && s.id ? s : null, g, !g.on); })}></button></div>`;
  }).join('');
  // 第 35 輪（A-16）：成員的 AI 模組沒有工具庫（左樹、這裡都不給入口）
  return `<div class="aw-sh"><b>工具組預設</b>${isOwner() ? `<button type="button" class="aw-link" data-am-lib ${bind('click', () => awGo('toolbox'))}>工具庫</button>` : ''}</div>
    <div class="aw-chips">${chips}</div>${rows}`;
}

async function amHabitsPatch(body, okText) {
  try { AM.habits = await awFetch(AW_API + '/habits', { method: 'PATCH', body: JSON.stringify(body) }); if (okText) toast(okText); }
  catch (e) { toast(esc(e.message)); }
  render();
}
function amHabitsTab() {
  const h = AM.habits;
  if (!h) { amLoadHabits(); return '<div class="aw-sh"><b>我的對話習慣</b></div><div class="ja-empty-l">讀取中…</div>'; }
  if (h.err) return `<div class="sg-warn">${esc(h.err)}</div>`;
  const rows = (h.fields || []).map(f => `<div class="am-hr"><span class="am-hl">${esc(f.label)}</span><div class="am-seg am-hseg" role="radiogroup" aria-label="${esc(f.label)}">${f.options.map(o => `<button type="button" role="radio" aria-checked="${h.mine[f.key] === o.v}" class="${h.mine[f.key] === o.v ? 'on' : ''}" data-am-habit="${esc(f.key)}:${esc(o.v)}" ${awTip(`<div class="aw-tip-h">${esc(o.l)}</div><div>${esc(o.effect)}</div>`)} ${bind('click', () => { if (h.mine[f.key] !== o.v) { h.mine[f.key] = o.v; render(); amHabitsPatch({ mine: { [f.key]: o.v } }); } })}>${esc(o.l)}</button>`).join('')}</div></div>`).join('');
  const sug = (h.suggestions || []).map(x => `<div class="am-sug" data-am-sug="${esc(x.id)}"><div class="am-b">${esc(x.text)}</div>
      <div class="am-m"><span class="ssot-tag warn">建議</span><span class="am-src" ${awTip(`<div class="aw-tip-h">觀察到的對話</div>${(x.seen || []).map(t => `<div>${svg('message', 11)} ${esc(t)}</div>`).join('') || '<div class="aw-dim">你自己的對話</div>'}`)}>${svg('link', 11)} 近 7 天 ${x.count} 次</span></div>
      <div class="am-ca"><button type="button" class="btn sm am-keep" ${bind('click', () => amHabitsPatch({ adopt: x.id }, '採用了，下一則起照這樣回答'))}>${svg('check', 12)} 採用</button><button type="button" class="aw-link" ${bind('click', () => amHabitsPatch({ dismiss: x.id }, '不採用，也不會再提議'))}>不要</button></div></div>`).join('');
  const ce = AM.companyEdit;
  const company = ce
    ? `<div class="am-cform">${(h.companyFields || []).map(f => `<label class="am-row"><span>${esc(f.label)}</span><input class="om-in" data-am-co="${esc(f.key)}" value="${esc(ce[f.key] || '')}" aria-label="${esc(f.label)}" ${bind('input', (event, element) => { if (AM.companyEdit) AM.companyEdit[f.key] = element.value; })}></label>`).join('')}
        <div class="am-pop-a"><span class="sp"></span><button type="button" class="aw-link" ${bind('click', () => { AM.companyEdit = null; render(); })}>取消</button><button type="button" class="btn sm pri" ${bind('click', () => { const v = AM.companyEdit; AM.companyEdit = null; amHabitsPatch({ company: v }, '公司預設已更新，大家下一則起生效'); })}>存檔</button></div></div>`
    : (h.companyFields || []).map(f => `<div class="am-row am-co"><span>${esc(f.label)}</span><span>${esc(h.company[f.key] || '—')}</span></div>`).join('');
  return `<div class="aw-sh"><b>我的對話習慣</b>${h.isOwner
      ? `<button type="button" class="aw-link" data-am-company ${bind('click', () => { AM.companyEdit = AM.companyEdit ? null : Object.assign({}, h.company); render(); })}>公司預設</button>`
      : `<span class="aw-dim" title="只有負責人可改">公司預設</span>`}</div>
    ${rows}
    ${sug ? `<div class="aw-sh am-cand-h"><b>從對話學到的習慣</b></div>${sug}` : ''}
    <div class="aw-sh am-cand-h"><b>公司預設（負責人設定，大家一樣）</b></div>${company}
    <div class="aw-dim">你的習慣只影響你的對話，蓋過公司預設。</div>`;
}

/** 右側：長期記憶｜技能｜對話習慣（取代第 18 輪的空殼）。 */
function amSide(s) {
  const tabs = [['memory', '長期記憶'], ['skills', '技能'], ['habits', '對話習慣']];
  const body = AW.side === 'skills' ? amSkillsTab(s) : AW.side === 'habits' ? amHabitsTab() : amMemoryTab(s);
  return `<aside class="ja-side aw-side am-side" aria-label="記憶與技能">
    <div class="aw-stabs" role="tablist">${tabs.map(([k, l]) => `<button type="button" role="tab" aria-selected="${AW.side === k}" class="${AW.side === k ? 'on' : ''}" ${bind('click', () => { AW.side = k; AW.sidePicked = true; AM.edit = null; render(); })}>${esc(l)}</button>`).join('')}<button class="btn sm ja-mob" aria-label="關閉" onclick="jaToggleSheet(false)">${svg('x', 12)}</button></div>
    ${body}
    <div class="aw-lock" data-am-lock>${svg('lock', 11)} ${isOwner() ? '研究訪談、私人日誌不進公司記憶；金流記憶只給負責人' : '你只看得到自己的記憶與公司記憶；別人的私人記憶不顯示。'}</div>
    ${AW.side === 'memory' ? amEditPop() : ''}
  </aside>`;
}

/* ---------- 答案下方：「記住這件事」與「用了 N 則記憶」 ---------- */

function amFirstSentence(text) {
  const plain = String(text || '').replace(/⟦[^⟧]*⟧/g, '').replace(/[*#>`_]/g, '').replace(/\s+/g, ' ').trim();
  const cut = plain.split(/(?<=[。！？!?])/)[0] || plain;
  return cut.slice(0, 120);
}
function amRememberOpen(sid, m) {
  const s = jaSession(sid);
  const cash = s && s.agent === 'cashflow';
  AM.rem = AM.rem && AM.rem.mid === m.id ? null : { sid, mid: m.id, body: amFirstSentence(m.text), scope: cash ? 'finance' : 'personal', projectRef: '' };
  const focus = () => { const el = root.querySelector('[data-am-rem-body]'); if (el) el.focus(); };
  runtime._afterRender = focus;
  if (jaPaintThread()) { runtime._afterRender = null; focus(); } else render();
}
async function amRememberSave() {
  const r = AM.rem;
  if (!r) return;
  const body = String(r.body || '').trim();
  if (!body) return toast('記憶不能是空的');
  if (r.scope === 'project' && !r.projectRef) return toast('專案記憶要選一個專案');
  try {
    await awFetch(AW_API + '/memories', { method: 'POST', body: JSON.stringify({ body, scope: r.scope, projectRef: r.scope === 'project' ? r.projectRef : undefined, source: { kind: 'conversation', sessionId: r.sid, messageId: r.mid } }) });
    AM.rem = null;
    toast('記住了，下一則起會用');
    amRefreshMemories();
  } catch (e) { toast(esc(e.message)); }
}
function amRememberBox(m) {
  const r = AM.rem;
  if (!r || r.mid !== m.id) return '';
  const s = jaSession(r.sid);
  return `<div class="am-rem" data-am-rem>
    <textarea class="am-ta" rows="2" data-am-rem-body aria-label="要記住的事" ${bind('input', (event, element) => { if (AM.rem) AM.rem.body = element.value; })} ${bind('keydown', (event) => { if (event.key === 'Enter' && !event.shiftKey && !amKeyGuard(event)) { event.preventDefault(); amRememberSave(); } if (event.key === 'Escape' && !amKeyGuard(event)) { AM.rem = null; render(); } })}>${esc(r.body)}</textarea>
    <div class="am-row"><span>範圍</span>${amScopeSeg(r.scope, amScopeOptions(s && s.agent === 'cashflow'), k => { AM.rem.scope = k; if (!jaPaintThread()) render(); }, '範圍')}${r.scope === 'project' ? amProjectPick(r.projectRef, v => { AM.rem.projectRef = v; }) : ''}</div>
    <div class="am-pop-a"><span class="aw-dim">按「記住」才生效；可以在右側改、停用或刪除</span><span class="sp"></span><button type="button" class="aw-link" ${bind('click', () => { AM.rem = null; if (!jaPaintThread()) render(); })}>取消</button><button type="button" class="btn sm pri" data-am-rem-save ${bind('click', () => amRememberSave())}>${svg('check', 12)} 記住</button></div>
  </div>`;
}
const amBaseMsgHtml = jaMsgHtml;
jaMsgHtml = function (m, i) {
  const html = amBaseMsgHtml(m, i);
  if (!m || m.role !== 'assistant' || i < 0 || !m.text || !OP_LIVE || typeof AW === 'undefined' || !jaOnPage()) return html;
  if (m.status === 'streaming' || m.status === 'stopping') return html;
  const sid = JA.active;
  const d = AM.sess[sid];
  const ids = (d && d.byMessage && d.byMessage[m.id]) || [];
  const mems = ids.map(id => (d.used || []).find(x => x.id === id)).filter(Boolean);
  const usedChip = mems.length ? `<button type="button" class="ja-by am-usedchip" data-am-used="${mems.length}" ${awTip(`<div class="aw-tip-h">這一則用了 ${mems.length} 則記憶</div>${mems.map(x => `<div class="am-tool">${amScopeTag(x)}<span>${esc(x.body)}</span></div>`).join('')}`)} ${bind('click', () => { AW.side = 'memory'; AW.sidePicked = true; render(); })}>${svg('layers', 11)} 用了 ${mems.length} 則記憶</button>` : '';
  const btn = `<button class="btn sm" data-am-remember="${esc(m.id)}" ${bind('click', () => amRememberOpen(sid, m))}>${svg('star', 12)} 記住這件事</button>`;
  const anchor = '存進今天的日誌</button>';
  const at = html.indexOf(anchor);
  if (at < 0) return html;
  const cut = at + anchor.length;
  const close = html.indexOf('</div>', cut);
  const withBtn = html.slice(0, cut) + btn + usedChip + html.slice(cut, close + 6) + amRememberBox(m) + html.slice(close + 6);
  return withBtn;
};

/* ---------- 設定 › 長期記憶（A-06-b） ---------- */

function amMemRows() {
  const q = AM.q.trim().toLowerCase();
  return (AM.all || []).map(m => ({ key: m.id, m, title: m.body, owner: m.ownerKey, group: (m.source || {}).kind === 'said' ? 'said' : (m.source || {}).kind === 'close' ? 'close' : 'conversation' }))
    .filter(r => {
      const m = r.m;
      const f = AM.filter;
      if (f === 'candidate') { if (m.status !== 'candidate') return false; }
      else if (f === 'disabled') { if (m.status !== 'disabled') return false; }
      else if (f !== 'all') { if (m.scope !== f || m.status === 'candidate') return false; }
      if (AM.proj && m.projectRef !== AM.proj) return false;
      if (AM.src && r.group !== AM.src) return false;
      return !q || String(m.body).toLowerCase().includes(q) || String((m.source || {}).label || '').toLowerCase().includes(q);
    });
}
async function amLoadUses(id) {
  try { AM.uses[id] = await awFetch(AW_API + '/memories/' + encodeURIComponent(id)); }
  catch (e) { AM.uses[id] = { err: e.message, uses: [] }; }
  render();
}
async function amBatchDisable() {
  const ids = [...AM.picked];
  if (!ids.length) return;
  try {
    const d = await awFetch(AW_API + '/memories', { method: 'PATCH', body: JSON.stringify({ ids, status: 'disabled' }) });
    toast('停用了 ' + d.disabled + ' 則');
    AM.picked.clear();
    amRefreshMemories();
  } catch (e) { toast(esc(e.message)); }
}
async function amAddSave() {
  const a = AM.add;
  if (!a) return;
  const body = String(a.body || '').trim();
  if (!body) return toast('記憶不能是空的');
  if (a.scope === 'project' && !a.projectRef) return toast('專案記憶要選一個專案');
  try {
    await awFetch(AW_API + '/memories', { method: 'POST', body: JSON.stringify({ body, scope: a.scope, projectRef: a.scope === 'project' ? a.projectRef : undefined, source: { kind: 'said' } }) });
    AM.add = null;
    toast('記住了');
    amRefreshMemories();
  } catch (e) { toast(esc(e.message)); }
}
function amMenu(m) {
  if (AM.menu !== m.id) return '';
  return `<span class="am-menu" role="menu">${m.status === 'candidate'
      ? `<button type="button" role="menuitem" ${bind('click', event => { event.stopPropagation(); AM.menu = ''; amPatch(m.id, { status: 'active' }, '記住了'); })}>記住</button><button type="button" role="menuitem" ${bind('click', event => { event.stopPropagation(); AM.menu = ''; amPatch(m.id, { status: 'rejected' }, '不記了'); })}>不要</button>`
      : `<button type="button" role="menuitem" ${bind('click', event => { event.stopPropagation(); AM.menu = ''; amPatch(m.id, { status: m.status === 'disabled' ? 'active' : 'disabled' }, m.status === 'disabled' ? '重新啟用了' : '停用了'); })}>${m.status === 'disabled' ? '重新啟用' : '停用'}</button>`}
    <button type="button" role="menuitem" class="am-del" ${bind('click', event => { event.stopPropagation(); AM.menu = ''; AM.edit = { id: m.id, body: m.body, scope: m.scope, projectRef: m.projectRef || '', confirmDel: true }; amDelete(m.id); })}>刪除</button></span>`;
}
function amMemoriesPage() {
  if (AM.all === null) amLoadAll();
  const all = AM.all || [];
  const live = all.filter(m => m.status !== 'candidate');
  const count = k => k === 'candidate' ? all.filter(m => m.status === 'candidate').length : k === 'disabled' ? all.filter(m => m.status === 'disabled').length : live.filter(m => m.scope === k).length;
  const rows = amMemRows();
  for (const k of [...AM.picked]) if (!rows.some(r => r.key === k && r.m.canManage)) AM.picked.delete(k);
  const projects = [...new Set(all.filter(m => m.projectRef).map(m => m.projectRef))];
  const chips = [['all', '全部'], ['company', '公司'], ['project', '專案'], ['personal', '私人'], ['candidate', '等你確認'], ['disabled', '停用']].concat(isOwner() ? [['finance', '金流']] : [])
    .filter(([k]) => k !== 'finance' || count('finance'))
    .map(([k, l]) => ({ label: l, count: k === 'all' ? null : count(k) || null, on: AM.filter === k, onClick: () => { AM.filter = k; render(); } }));
  const filters = ssotFilters({
    id: 'amf', chips,
    drops: [
      { label: '專案', value: AM.proj, valueLabel: AM.proj && typeof P === 'function' && P(AM.proj) ? P(AM.proj).t : AM.proj, options: [{ v: '', label: '全部' }, ...projects.map(p => ({ v: p, label: (typeof P === 'function' && P(p) ? P(p).t : p) }))], onPick: v => { AM.proj = v; render(); } },
      { label: '學自', value: AM.src, valueLabel: { said: '你說的', conversation: '對話', close: '月結' }[AM.src], options: [{ v: '', label: '全部' }, { v: 'said', label: '你說的' }, { v: 'conversation', label: '對話' }, { v: 'close', label: '月結' }], onPick: v => { AM.src = v; render(); } }
    ],
    search: { value: AM.q, placeholder: '搜尋', onInput: q => { AM.q = q; render(); } }
  });
  const groups = AM.view === 'source' ? [{ k: 'said', label: '你說的' }, { k: 'conversation', label: '學自對話' }, { k: 'close', label: '學自月結' }] : null;
  const table = ssotTable({
    id: 'amMem', label: '長期記憶', rows, groups, selected: AM.open,
    pick: { has: k => AM.picked.has(k), toggle: (k, on) => { const r = rows.find(x => x.key === k); if (r && !r.m.canManage) return toast('這則你不能改'); if (on) AM.picked.add(k); else AM.picked.delete(k); render(); }, all: (keys, on) => { keys.forEach(k => { const r = rows.find(x => x.key === k); if (r && r.m.canManage) { if (on) AM.picked.add(k); else AM.picked.delete(k); } }); render(); } },
    cols: [
      { k: 'title', label: '記憶', type: 'html', get: r => `<span class="am-tb${r.m.status === 'disabled' ? ' off' : ''}">${esc(r.m.body)}</span>` },
      { k: 'scope', label: '範圍', type: 'html', w: '150px', get: r => amScopeTag(r.m) },
      { k: 'owner', label: '誰的', type: 'person', w: '110px' },
      { k: 'src', label: '學自', type: 'html', w: '220px', opt: true, get: r => { const t = (r.m.source || {}).kind === 'said' ? amSrcLabel(r.m) : ((r.m.source || {}).label) || '對話'; return `<span class="am-src" title="${esc(t)}">${svg(amSrcIcon(r.m), 12)} ${esc(t)}</span>`; } },
      { k: 'uses', label: '用過', type: 'html', w: '64px', get: r => `<span class="aw-dim">${esc(amUsed(r.m))}</span>` },
      { k: 'last', label: '最後', type: 'html', w: '72px', opt: true, get: r => `<span class="aw-dim">${esc(r.m.lastUsedAt ? awAgo(r.m.lastUsedAt) : r.m.status === 'candidate' ? awAgo(r.m.createdAt) : '—')}</span>` },
      { k: 'act', label: '', type: 'html', w: '96px', get: r => `<span class="am-acts" ${awTip('改內容 · 看學自哪裡 · 停用／刪除')}>
          <button type="button" aria-label="改" title="改" data-am-act ${bind('click', event => { event.stopPropagation(); amEditOpen(r.m); })}>${svg('pen', 12)}</button>
          <button type="button" aria-label="看來源" title="看來源" ${(r.m.source || {}).ref ? '' : 'disabled'} ${bind('click', event => { event.stopPropagation(); amOpenSource(r.m); })}>${svg('eye', 12)}</button>
          ${r.m.canManage ? `<button type="button" aria-label="更多" title="更多" data-am-more="${esc(r.m.id)}" ${bind('click', event => { event.stopPropagation(); AM.menu = AM.menu === r.m.id ? '' : r.m.id; render(); })}>${svg('more', 12)}</button>${amMenu(r.m)}` : ''}</span>` }
    ],
    onRow: (r, how) => {
      if (how.open) { AM.open = AM.open === r.key ? '' : r.key; if (AM.open && !AM.uses[r.key]) amLoadUses(r.key); }
      else AM.open = r.key;
      render();
    },
    after: (r, span) => AM.open === r.key ? amUsesRow(r, span) : '',
    empty: all.length ? '沒有符合篩選的記憶' : '還沒有任何記憶：在對話裡按「記住這件事」，或按右上「新增記憶」'
  });
  const add = AM.add ? `<div class="am-add" data-am-add>
      <textarea class="am-ta" rows="2" aria-label="新的記憶" placeholder="例如：報價一律分兩期，簽約 50%、驗收 50%" data-am-add-body ${bind('input', (event, element) => { if (AM.add) AM.add.body = element.value; })}>${esc(AM.add.body)}</textarea>
      <div class="am-row"><span>範圍</span>${amScopeSeg(AM.add.scope, amScopeOptions(false), k => { AM.add.scope = k; render(); }, '範圍')}${AM.add.scope === 'project' ? amProjectPick(AM.add.projectRef, v => { AM.add.projectRef = v; }) : ''}</div>
      <div class="am-pop-a"><span class="sp"></span><button type="button" class="aw-link" ${bind('click', () => { AM.add = null; render(); })}>取消</button><button type="button" class="btn sm pri" data-am-add-save ${bind('click', () => amAddSave())}>${svg('check', 12)} 記住</button></div></div>` : '';
  const n = AM.picked.size;
  return `${awTop(['AI', '設定', '長期記憶'], awSeg([['table', '表格'], ['source', '依來源']], AM.view, v => { AM.view = v; render(); }, '檢視'))}
    <div class="aw-pad am-page">
      <div class="aw-ph"><div><div class="aw-dim">長期記憶 · ${all.length} 則${count('candidate') ? '（等你確認 ' + count('candidate') + '）' : ''}</div><h2>AI 記得的事，誰的、從哪裡學到、私人還是公司</h2></div><span class="sp"></span>
        ${n ? `<button type="button" class="btn" data-am-batch ${bind('click', () => amBatchDisable())}>${svg('pause', 13)} 停用選取的 ${n} 則</button>` : ''}
        <button type="button" class="btn pri" data-am-new ${bind('click', () => { AM.add = AM.add ? null : { body: '', scope: 'personal', projectRef: '' }; render(); })}>${svg('plus', 13)} 新增記憶</button></div>
      ${add}${filters}${AM.allErr ? `<div class="sg-warn">${esc(AM.allErr)}</div>` : ''}${AM.all === null ? '<div class="ja-empty-l">讀取中…</div>' : table}
      <div class="aw-lock am-foot">${svg('lock', 12)} 永遠不會變成記憶：研究訪談（IRB）、別人的私人日誌與私人對話。私人日誌學到的只會是你的私人記憶。金流記憶只在負責人的金流對話裡用，不會進公司範圍。成員只看到自己的與公司的記憶。</div>
      ${AM.edit ? `<div class="am-side-pop">${amEditPop()}</div>` : ''}
    </div>`;
}
function amUsesRow(r, span) {
  const u = AM.uses[r.key];
  const body = !u ? '<span class="aw-dim">讀取中…</span>' : u.err ? `<span class="sg-warn">${esc(u.err)}</span>`
    : (u.uses.length ? u.uses.map(x => `<button type="button" class="am-use" ${bind('click', event => { event.stopPropagation(); awOpenSession(x.sessionId); })}>${svg('message', 12)} ${esc(x.title)}<span class="aw-dim">${esc(awAgo(x.at))}</span></button>`).join('') : '<span class="aw-dim">還沒有用在任何你看得到的對話</span>')
      + (u.hidden ? `<span class="aw-dim">另有 ${u.hidden} 個你看不到的對話</span>` : '');
  return `<tr class="aw-x"><td colspan="${span}"><div class="am-uses"><span class="aw-dim">歷次使用的對話</span>${body}</div></td></tr>`;
}

/* ---------- 設定 › 工具庫（A-07-b） ---------- */

async function amSetOrgGroup(g, on) {
  try { AM.lib = await awFetch(AW_API + '/toolsets', { method: 'PATCH', body: JSON.stringify({ group: g.id, on }) }); toast(`整個公司的「${esc(g.label)}」${on ? '打開' : '關掉'}了，下一則起生效`); Object.keys(AM.skills).forEach(k => { delete AM.skills[k]; }); }
  catch (e) { toast(esc(e.message)); }
  render();
}
function amToolboxPage() {
  if (!AM.lib && !AM.libBusy && !AM.libErr) amLoadLib();
  const lib = AM.lib;
  const q = AM.libQ.trim().toLowerCase();
  const groups = lib ? lib.groups : [];
  const risk = g => g.ability.includes('高風險') ? 'high' : g.ability.includes('提案') ? 'propose' : 'read';
  const filtered = groups.filter(g => (AM.libFilter === 'all' || g.status === AM.libFilter) && (!AM.libRisk || risk(g) === AM.libRisk)
    && (!q || g.label.toLowerCase().includes(q) || g.tools.some(t => t.id.toLowerCase().includes(q) || String(t.label).toLowerCase().includes(q))));
  const byPreset = AM.libView === 'preset';
  const rows = byPreset
    ? filtered.flatMap(g => g.presets.map(p => ({ key: g.id + '|' + p, g, title: g.label, group: p })))
    : filtered.map(g => ({ key: g.id, g, title: g.label }));
  const presetNames = [...new Set(groups.flatMap(g => g.presets))];
  const filters = ssotFilters({
    id: 'aml',
    chips: [['all', '全部'], ['上線', '上線'], ['示範', '示範'], ['規劃中', '規劃中']].map(([k, l]) => ({ label: l, count: k === 'all' ? null : groups.filter(g => g.status === k).length || null, on: AM.libFilter === k, onClick: () => { AM.libFilter = k; render(); } })),
    drops: [{ label: '風險', value: AM.libRisk, valueLabel: { read: '讀', propose: '提案', high: '高風險' }[AM.libRisk], options: [{ v: '', label: '全部' }, { v: 'read', label: '讀' }, { v: 'propose', label: '讀＋提案' }, { v: 'high', label: '高風險' }], onPick: v => { AM.libRisk = v; render(); } }],
    search: { value: AM.libQ, placeholder: '搜尋', onInput: v => { AM.libQ = v; render(); } }
  });
  const onCell = g => {
    if (g.ownerOnly) return `<span class="am-lockc">${svg('lock', 12)} 負責人</span>`;
    if (!lib.isOwner) return `<span class="aw-dim" title="只有負責人能開關整個公司的工具">${g.on ? '開' : '關'}</span>`;
    return `<button type="button" class="am-onbtn${g.on ? ' on' : ''}" role="switch" aria-checked="${g.on}" aria-label="整個公司的${esc(g.label)}" data-am-org="${esc(g.id)}" ${bind('click', event => { event.stopPropagation(); amSetOrgGroup(g, !g.on); })}>${g.on ? svg('check', 12) + ' 開' : '關'}</button>`;
  };
  const table = ssotTable({
    id: 'amLib', label: '工具庫', rows, selected: AM.libOpen,
    groups: byPreset ? presetNames.map(p => ({ k: p, label: p })) : null,
    cols: [
      { k: 'title', label: '工具組', type: 'html', get: r => `<b>${esc(r.g.label)}</b>` },
      { k: 'n', label: '工具', type: 'html', w: '56px', get: r => String(r.g.toolCount) },
      { k: 'ab', label: '能做到', type: 'html', w: '120px', get: r => `<span class="ssot-tag ${AM_ABILITY_TONE[r.g.ability] || 'muted'}">${esc(r.g.ability)}</span>` },
      { k: 'st', label: '狀態', type: 'html', w: '90px', get: r => `<span class="ssot-tag ${AM_STATUS_TONE[r.g.status] || 'muted'}">${esc(r.g.status)}</span>` },
      { k: 'who', label: '誰能用', type: 'html', w: '150px', opt: true, get: r => esc(r.g.who) },
      { k: 'pre', label: '在哪些預設', type: 'html', w: '150px', opt: true, get: r => r.g.presets.map(p => `<span class="ssot-tag info">${esc(p)}</span>`).join('') },
      { k: 'on', label: '開關', type: 'html', w: '90px', get: r => onCell(r.g) }
    ],
    onRow: (r, how) => { if (how.open) AM.libOpen = AM.libOpen === r.key ? '' : r.key; render(); },
    after: (r, span) => AM.libOpen === r.key ? `<tr class="aw-x"><td colspan="${span}"><div class="am-tools">${r.g.tools.map(t => `<div class="am-tool${t.propose ? ' prop' : ''}"><code>${esc(t.id)}</code><span>${esc(t.label)}${t.propose ? ' · 只出提案卡' : ''}</span></div>`).join('')}${r.g.limits ? `<div class="am-tool"><code class="am-no">不開放</code><span>${esc(r.g.limits)}</span></div>` : ''}</div></td></tr>` : '',
    empty: groups.length ? '沒有符合篩選的工具組' : '讀取中…'
  });
  return `${awTop(['AI', '設定', '工具庫'], awSeg([['table', '表格'], ['preset', '依預設']], AM.libView, v => { AM.libView = v; render(); }, '檢視'))}
    <div class="aw-pad am-page">
      <div class="aw-ph"><div><div class="aw-dim">工具庫 · 一個公司 AI、${groups.length} 組工具</div><h2>助理只是工具組預設；誰能用、能做到哪一步都在這裡</h2></div></div>
      ${filters}${AM.libErr ? `<div class="sg-warn">${esc(AM.libErr)}</div>` : ''}${table}
      <div class="aw-dim am-foot">所有工具只讀得到「這個人看得到的資料」；能寫的只有提案卡，人按下才寫。工具越少答得越準，每次只給模型被選中的那一組。</div>
    </div>`;
}

/* ---------- 麵包屑併到外殼（第 19 輪修正：只留一條） ----------
   外殼（global-shell.source.js）的檔案頁已經用 gsPmfCrumb 把頁內段落搬到外殼麵包屑；AI 模組照同一條路：
   AI 頁畫面時 awTop 記下段落（AW.crumb），外殼畫麵包屑時拿去用，能點的段落一樣能點。 */
if (typeof gsPmfCrumb === 'function') {
  const amBasePmfCrumb = gsPmfCrumb;
  gsPmfCrumb = function () {
    if (S.wb === 'ai' && S.tab === JA_TAB && OP_LIVE && Array.isArray(AW.crumb) && AW.crumb.length) {
      return AW.crumb.map(([label, go]) => ({ label: String(label || ''), el: go ? { click: go } : null })).filter(x => x.label);
    }
    return amBasePmfCrumb();
  };
}
