/* ==================================================================
   檢查器「AI」分頁（A-14 模組右側 AI 分段 · AI-07 · Owner #47）—— 第 30 輪，B 線

   共用元件：任何模組的檢查器只要給物件型別與代號就能用，不依賴外殼 DOM。
     字串樣板裡：  ${aiInspectorHtml({ type: 'issue', id: i.id, label: i.t })}
     任意容器：    aiInspectorMount(el, { type, id, label })   // 回傳 { refresh(), destroy() }

   - 伺服器：/api/company/operating/ai/objects（GET 狀態、POST 問並串流、PATCH 釘／取消釘）。
     讀取權限、金流擋、預算、接續規則全部在伺服器；這裡只是畫面，伺服器拒絕時照代碼顯示一句話。
   - 對話與 AI 模組是同一串（JA.msgs 共用同一份陣列）：提案卡用 AI 模組的 jaProposals，處理結果兩邊同步；
     「在 AI 開啟完整對話」直接打開這一串。
   - 接續規則（伺服器決定）：只自動接續自己建立、未分享的那一串；同事分享的要自己選。
   - 金流物件：成員不顯示輸入框（伺服器也拒絕）；負責人可以問，但不釘、不能分享。
   - 預覽模式：只顯示說明，不打伺服器（functions_kept：預覽模式不能問 AI）。
   - 事件用自己的 addEventListener 掛在容器上（不經 bind／整頁重畫），注音組字中的 Enter 不送出。
   ================================================================== */

const AII_API = '/api/company/operating/ai/objects';
/** 與 src/lib/ai/object-access.ts 的 FINANCE_OBJECT_TYPES 一致（伺服器才是權威）。 */
const AII_FINANCE = new Set(['txn', 'period', 'contract', 'term', 'invoice', 'reimb', 'payroll', 'bank', 'intake', 'account']);
const AII_NOUN = { issue: '工作', project: '專案', doc_object: '文件', decision: '決策', txn: '交易', asset: '檔案', link: '連結', occasion: '活動', rhythm: '節律', library_file: '文件', commitment: '承諾', commit_doc: '承諾文件', thread: '議題串', request: '請求' };
/** 伺服器回的代碼 → 畫面說法（伺服器的訊息優先；這裡是斷線或舊伺服器的後備）。 */
const AII_CODE_TEXT = {
  finance_object_denied: '金流資料只有負責人能問 AI。',
  finance_unpinnable: '金流物件不能釘對話。',
  object_not_visible: '找不到這個物件，或你沒有權限。',
  monthly_cap: '這個月的 AI 額度用完了。',
  unsupported_object_type: '這種物件還不能問 AI。'
};
const AII_IDLE_MS = 45 * 1000;
/** 每個物件一份畫面狀態（重畫、換分頁回來都還在）。 */
const AII = Object.create(null);

function aiiState(type, id, label) {
  const k = type + ':' + id;
  const st = AII[k] || (AII[k] = { k, type, id, label: label || '', loading: false, loaded: false, err: null, object: null, resume: null, sessions: [], sid: null, messages: [], draft: '', pin: !AII_FINANCE.has(type), live: null, blocked: null, memN: null, memKey: '', els: new Set() });
  if (label) st.label = label;
  return st;
}

/** 檢查器裡用的字串版本：先放一個容器，這一輪重畫結束後掛上（render 是同步的，microtask 在它之後）。 */
function aiInspectorHtml(o) {
  aiiState(o.type, o.id, o.label);
  queueMicrotask(aiiMountPending);
  return `<div class="aii-host" data-aii-type="${esc(o.type)}" data-aii-id="${esc(o.id)}" data-aii-label="${esc(o.label || '')}"></div>`;
}
function aiiMountPending() {
  root.querySelectorAll('.aii-host:not([data-aii-on])').forEach(el => aiInspectorMount(el, { type: el.getAttribute('data-aii-type'), id: el.getAttribute('data-aii-id'), label: el.getAttribute('data-aii-label') }));
}

/** 掛到任意元素上。同一個物件可以同時掛在好幾個地方（例如檢查器與全螢幕），狀態共用。 */
function aiInspectorMount(el, o) {
  if (!el || !o || !o.type || !o.id) return { refresh() {}, destroy() {} };
  const st = aiiState(o.type, o.id, o.label);
  el.setAttribute('data-aii-on', '1');
  el.classList.add('aii-host');
  st.els.add(el);
  const onClick = event => aiiClick(st, event);
  const onCapture = event => {
    // 提案卡（AI 模組的 jaProposals）用 JA.active 找對話：按之前先指到這一串
    if (event.target.closest && event.target.closest('.ja-prop') && st.sid) JA.active = st.sid;
  };
  const onKey = event => aiiKey(st, event);
  const onInput = event => { if (event.target.matches && event.target.matches('[data-aii-in]')) aiiInput(st, event.target); };
  el.addEventListener('click', onClick);
  el.addEventListener('click', onCapture, true);
  el.addEventListener('keydown', onKey);
  el.addEventListener('input', onInput);
  aiiPaintEl(st, el);
  if (!st.loaded && !st.loading && aiiCanAsk(st).ok) aiiLoad(st);
  return {
    refresh() { st.loaded = false; aiiLoad(st); },
    destroy() {
      el.removeEventListener('click', onClick);
      el.removeEventListener('click', onCapture, true);
      el.removeEventListener('keydown', onKey);
      el.removeEventListener('input', onInput);
      el.removeAttribute('data-aii-on');
      st.els.delete(el);
    }
  };
}

/** 畫面這一端先判斷的情況（伺服器仍會再查一次）。 */
function aiiCanAsk(st) {
  if (!OP_LIVE) return { ok: false, why: 'preview' };
  if (AII_FINANCE.has(st.type) && !isOwner()) return { ok: false, why: 'finance' };
  return { ok: true };
}

/* ---------- 伺服器 ---------- */

async function aiiLoad(st) {
  st.loading = true; st.err = null; aiiPaint(st);
  try {
    const res = await fetch(AII_API + '?type=' + encodeURIComponent(st.type) + '&id=' + encodeURIComponent(st.id), { headers: { 'Content-Type': 'application/json' } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || AII_CODE_TEXT[data.code] || '讀不到 AI 分段，請再試一次。'), { code: data.code || 'error' });
    st.object = data.object || null;
    st.sessions = data.sessions || [];
    st.resume = data.resume || null;
    st.blocked = data.blocked || null;
    if (st.object && st.object.label) st.label = st.object.label;
    if (st.object) st.pin = st.object.pinnable !== false && st.pin;
    // 正在看同事分享的那一串時不換掉；否則接續自己的（伺服器挑好的）
    if (!st.sid || (st.resume && st.sid === st.resume.id)) {
      st.sid = st.resume ? st.resume.id : null;
      st.messages = aiiShare(st.sid, data.messages || []);
    }
    st.loaded = true;
  } catch (e) {
    st.err = { code: e.code || 'error', msg: e.message };
  }
  st.loading = false;
  aiiPaint(st);
  if (st.loaded) aiiSummary(st);
}

/* ---------- 底部摘要（A-14 ④）：記憶 N、技能、習慣；點了到 AI 模組右側對應分頁 ---------- */

/** 我的對話習慣（一份；換物件不重讀）。 */
let AII_HABITS = null;
let aiiHabitsBusy = false;
/** 這一串用了幾則記憶（看得到的那幾則；別人的私人記憶只給數字，不算進來）。 */
async function aiiSummary(st) {
  if (!OP_LIVE) return;
  if (!AII_HABITS && !aiiHabitsBusy) {
    aiiHabitsBusy = true;
    fetch('/api/company/operating/ai/habits').then(r => (r.ok ? r.json() : null)).then(d => { if (d && d.mine) { AII_HABITS = d; aiiPaint(st); } }).catch(() => {}).finally(() => { aiiHabitsBusy = false; });
  }
  const key = (st.sid || '') + ':' + st.messages.length;
  if (!st.sid) { st.memN = 0; st.memKey = key; return; }
  if (st.memKey === key) return;
  st.memKey = key;
  try {
    const res = await fetch('/api/company/operating/ai/memories?session=' + encodeURIComponent(st.sid));
    const d = await res.json().catch(() => ({}));
    if (res.ok) { st.memN = (d.used || []).length; aiiPaint(st); }
  } catch { /* 摘要讀不到就不顯示數字 */ }
}
function aiiHabitLabel() {
  const h = AII_HABITS;
  if (!h || !h.mine) return '';
  const f = (h.fields || []).find(x => x.key === 'tone');
  const o = f && f.options.find(x => x.v === h.mine.tone);
  return o ? o.l : '';
}
/** 在 AI 模組打開這一串，右側停在記憶／技能／習慣。 */
function aiiOpenSide(st, side) {
  if (typeof AW !== 'undefined') { AW.side = side; AW.sidePicked = true; }
  aiiOpenFull(st);
  if (typeof JA !== 'undefined' && typeof awVw === 'function' && awVw() <= 760) { JA.sheet = true; render(); }
}

/** 與 AI 模組共用同一份訊息陣列：兩邊看到的是同一串、提案處理結果同步。 */
function aiiShare(sid, list) {
  if (!sid) return list;
  if (typeof JA !== 'undefined') JA.msgs[sid] = list;
  return list;
}

async function aiiLoadThread(st, sid) {
  try {
    const res = await fetch('/api/company/operating/ai/sessions/' + encodeURIComponent(sid) + '/messages');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '讀不到這個對話。');
    st.sid = sid; st.messages = aiiShare(sid, data.messages || []); st.err = null;
  } catch (e) { st.err = { code: 'error', msg: e.message }; }
  aiiPaint(st);
}

async function aiiSend(st) {
  const q = String(st.draft || '').trim();
  if (!q || st.live) return;
  if (!aiiCanAsk(st).ok) return;
  const body = { objectType: st.type, objectId: st.id, question: q, pin: st.pin && !AII_FINANCE.has(st.type) };
  if (st.sid) body.sessionId = st.sid; else body.fresh = !!st.fresh;
  const ctl = new AbortController();
  const live = st.live = { text: '', steps: [], ctl, q };
  st.draft = ''; st.err = null;
  aiiPaint(st, true);
  let idle = setTimeout(() => ctl.abort(), AII_IDLE_MS);
  const touch = () => { clearTimeout(idle); idle = setTimeout(() => ctl.abort(), AII_IDLE_MS); };
  let res;
  try {
    res = await fetch(AII_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal });
  } catch {
    clearTimeout(idle);
    if (st.live !== live) return;
    st.live = null; st.draft = q; st.err = { code: 'network', msg: '連不上伺服器，問題已放回輸入框。' };
    return aiiPaint(st);
  }
  if (!res.ok || !res.body) {
    clearTimeout(idle);
    const data = await res.json().catch(() => ({}));
    if (st.live !== live) return;
    st.live = null; st.draft = q;
    st.err = { code: data.code || 'error', msg: data.error || AII_CODE_TEXT[data.code] || '送不出去，問題已放回輸入框。' };
    if (data.code === 'monthly_cap') st.blocked = st.err.msg;
    return aiiPaint(st);
  }
  try { await aiiReadStream(st, res.body, touch); } catch { /* 串流中斷：伺服器仍在跑，下面重讀 */ }
  clearTimeout(idle);
  if (st.live !== live) return;
  const done = live.done;
  st.live = null;
  if (!done && st.sid) return aiiLoadThread(st, st.sid);
  aiiPaint(st, true);
}

async function aiiReadStream(st, body, touch) {
  const reader = body.getReader(), dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    touch();
    buf += dec.decode(value, { stream: true });
    let cut;
    while ((cut = buf.indexOf('\n\n')) >= 0) {
      const raw = buf.slice(0, cut); buf = buf.slice(cut + 2);
      let event = 'message', data = '';
      for (const line of raw.split('\n')) {
        if (line.startsWith('event: ')) event = line.slice(7);
        else if (line.startsWith('data: ')) data += line.slice(6);
      }
      if (data) aiiOnEvent(st, event, JSON.parse(data));
    }
  }
}

function aiiOnEvent(st, event, data) {
  const live = st.live;
  if (!live) return;
  if (event === 'meta') {
    const s = data.session;
    if (s && s.id !== st.sid) { st.sid = s.id; st.messages = aiiShare(s.id, []); }
    if (s && !s.shared) st.resume = s;
    if (s && !st.sessions.some(x => x.id === s.id)) st.sessions = [s, ...st.sessions];
    if (s && typeof JA !== 'undefined' && Array.isArray(JA.sessions) && !JA.sessions.some(x => x.id === s.id)) JA.sessions.unshift(s);
    st.fresh = false;
    live.meta = true;
    st.messages.push(data.user);
    aiiPaint(st, true);
  } else if (event === 'delta') { live.text += data.text; aiiPaintLive(st); }
  else if (event === 'reset') { live.text = ''; aiiPaintLive(st); }
  else if (event === 'step') { live.steps.push(data); aiiPaintLive(st); }
  else if (event === 'done') { st.messages.push(data.message); live.done = true; queueMicrotask(() => aiiSummary(st)); }
}

/** 繼續（A-17）：最後一則是自己問的、停下來的回答時，伺服器接著做完（POST /sessions/:id/continue，同一個 SSE 契約）。 */
async function aiiContinue(st) {
  if (!st.sid || st.live) return;
  const ctl = new AbortController();
  const live = st.live = { text: '', steps: [], ctl, q: '', meta: false };
  st.err = null;
  aiiPaint(st, true);
  let idle = setTimeout(() => ctl.abort(), AII_IDLE_MS);
  const touch = () => { clearTimeout(idle); idle = setTimeout(() => ctl.abort(), AII_IDLE_MS); };
  let res;
  try {
    res = await fetch('/api/company/operating/ai/sessions/' + encodeURIComponent(st.sid) + '/continue', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', signal: ctl.signal });
  } catch {
    clearTimeout(idle);
    if (st.live !== live) return;
    st.live = null; st.err = { code: 'network', msg: '連不上伺服器；回來後再按一次繼續。' };
    return aiiPaint(st);
  }
  if (!res.ok || !res.body) {
    clearTimeout(idle);
    const data = await res.json().catch(() => ({}));
    if (st.live !== live) return;
    st.live = null; st.err = { code: data.code || 'error', msg: data.error || '沒有接上，請再問一次。' };
    if (data.code === 'monthly_cap') st.blocked = st.err.msg;
    return aiiPaint(st);
  }
  try { await aiiReadStream(st, res.body, touch); } catch { /* 串流中斷：伺服器仍在跑，下面重讀 */ }
  clearTimeout(idle);
  if (st.live !== live) return;
  const done = live.done;
  st.live = null;
  if (!done) return aiiLoadThread(st, st.sid);
  aiiPaint(st, true);
  aiiSummary(st);
}
/** 再問一次：把那一則前面的問題放回輸入框再送（不能續寫、或不是自己問的）。 */
function aiiRetry(st, i) {
  const q = st.messages.slice(0, i).reverse().find(m => m.role === 'user');
  if (!q) return;
  if (q.text === '繼續') return aiiContinue(st);
  st.draft = q.text;
  aiiSend(st);
}

async function aiiTogglePin(st) {
  if (AII_FINANCE.has(st.type)) return toast('金流物件不能釘對話');
  const s = st.sid && st.sessions.find(x => x.id === st.sid);
  // 還沒開對話：只改下一則要不要釘
  if (!s || !s.isOwner) { st.pin = !st.pin; return aiiPaint(st); }
  const pinned = !!(s.object && s.object.ref === st.id);
  try {
    const res = await fetch(AII_API, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pinned ? { sessionId: s.id, unpin: true } : { sessionId: s.id, objectType: st.type, objectId: st.id }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || AII_CODE_TEXT[data.code] || '沒有改成。');
    Object.assign(s, data.session);
    st.pin = !pinned;
    toast(pinned ? '已取消釘選' : '已釘在這一筆上');
  } catch (e) { toast(esc(e.message)); }
  aiiPaint(st);
}

function aiiOpenFull(st) {
  if (typeof JA === 'undefined') return;
  JA.fresh = !st.sid; JA.active = st.sid || null; JA.drawer = false;
  if (typeof AW !== 'undefined') AW.page = 'chat'; // 第 18 輪：AI 模組有待確認／文件草稿頁，回到對話頁
  if (st.sid) JA.msgs[st.sid] = st.messages;
  nav('ai', JA_TAB);
}

/* ---------- 事件 ---------- */

function aiiClick(st, event) {
  const btn = event.target.closest && event.target.closest('[data-aii-act]');
  if (!btn || !btn.closest('.aii-host')) return;
  const act = btn.getAttribute('data-aii-act');
  if (act === 'send') return aiiSend(st);
  if (act === 'pin') return aiiTogglePin(st);
  if (act === 'full') return aiiOpenFull(st);
  if (act === 'retry') { st.loaded = false; return aiiLoad(st); }
  if (act === 'new') { st.sid = null; st.messages = []; st.fresh = true; st.err = null; return aiiPaint(st, true); }
  if (act === 'thread') return aiiLoadThread(st, btn.getAttribute('data-aii-sid'));
  if (act === 'continue') return aiiContinue(st);
  if (act === 'retry') return aiiRetry(st, Number(btn.getAttribute('data-aii-i')));
  if (act === 'side') return aiiOpenSide(st, btn.getAttribute('data-aii-side') || 'memory');
}
function aiiKey(st, event) {
  if (!event.target.matches || !event.target.matches('[data-aii-in]')) return;
  event.stopPropagation();
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  aiiSend(st);
}
function aiiInput(st, el) {
  st.draft = el.value;
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 160) + 'px';
  st.els.forEach(x => { const b = x.querySelector('[data-aii-act="send"]'); if (b) b.disabled = !st.draft.trim() || !!st.live; });
}

/* ---------- 渲染 ---------- */

function aiiPaint(st, focus) {
  st.els.forEach(el => { if (!el.isConnected) { st.els.delete(el); return; } aiiPaintEl(st, el, focus); });
}
function aiiPaintEl(st, el, focus) {
  const had = el.contains(el.ownerDocument.activeElement) && el.ownerDocument.activeElement.matches('[data-aii-in]');
  el.innerHTML = aiiInner(st);
  const t = el.querySelector('.aii-thread');
  if (t) t.scrollTop = t.scrollHeight;
  if (had || focus) { const i = el.querySelector('[data-aii-in]'); if (i) i.focus(); }
}
function aiiPaintLive(st) {
  st.els.forEach(el => {
    const box = el.querySelector('[data-aii-live]');
    if (!box || !st.live) return;
    box.innerHTML = aiiLiveInner(st.live);
    const t = el.querySelector('.aii-thread');
    if (t) t.scrollTop = t.scrollHeight;
  });
}
function aiiLiveInner(live) {
  const pending = live.text ? jaFormat(live.text, () => '<span class="ja-pend">引用</span>') : '';
  return `${jaSteps(live.steps, true)}${pending ? `<div class="ja-ans">${pending}</div>` : `<div class="ja-think"><i></i><i></i><i></i> ${live.steps.length ? '整理答案中' : '查資料中'}</div>`}`;
}

function aiiMsg(st, m, i) {
  if (m.role === 'user') {
    const who = m.authorKey && m.authorKey !== DB.me ? `<div class="ja-who">${esc(person(m.authorKey) || m.authorKey)}</div>` : '';
    return `<div class="aii-msg aii-u">${who}<div class="aii-bubble">${esc(m.text).replace(/\n/g, '<br>')}</div></div>`;
  }
  const st2 = aiiStatusRow(st, m, i);
  const mock = m.mock ? '<span class="chip c-w aii-mock">示範模式</span>' : '';
  return `<div class="aii-msg aii-a">${jaSteps(m.steps)}${m.text ? `<div class="ja-ans">${jaAnswerHtml(m)}</div>` : ''}${jaProposals(m, i)}${st2}${mock}</div>`;
}

/** A-17 狀態列（與 AI 模組同一種寫法）：回答中、已停止／先停在這裡＋繼續、沒有完成＋再問一次。 */
function aiiStatusRow(st, m, i) {
  if (m.status === 'done') return '';
  if (m.status === 'streaming' || m.status === 'stopping') return `<div class="ai-st run" data-ai-st="running"><span class="ja-think"><i></i><i></i><i></i></span><span>${m.status === 'stopping' ? '停止中…' : '還在回答中（離開這頁也會在伺服器上跑完）'}</span></div>`;
  const last = st.messages[st.messages.length - 1] === m;
  const s = st.sid ? st.sessions.find(x => x.id === st.sid) : null;
  const own = m.authorKey ? m.authorKey === DB.me : !!(s && s.isOwner);
  const kind = m.continueKind || null;
  const btn = !last || !own || st.live ? '' : kind
    ? `<button type="button" class="ai-again" data-aii-act="continue">${svg('repeat', 12)} 繼續</button>`
    : m.status !== 'refused' ? `<button type="button" class="ai-again" data-aii-act="retry" data-aii-i="${i}">${svg('repeat', 12)} 再問一次</button>` : '';
  const err = String(m.error || '');
  if (m.status === 'stopped') return `<div class="ai-st stop" data-ai-st="stopped" title="${esc(err)}">${svg('clock', 13)}<span>已停止 · ${esc(err || '你按了停止，答案只到這裡')}</span><span class="aii-sp"></span>${btn}</div>`;
  if (kind) return `<div class="ai-st pause" data-ai-st="${esc(kind)}" title="${esc(err)}">${svg('clock', 13)}<span>先停在這裡 · ${kind === 'steps' ? '工具用了 8 步還沒答完' : esc(err)}</span><span class="aii-sp"></span>${btn}</div>`;
  if (m.status === 'refused') return `<div class="ai-st bad" data-ai-st="refused">${svg('flag', 13)}<span>這一題模型沒有回答；換個問法再問</span></div>`;
  return `<div class="ai-st bad" data-ai-st="error" title="${esc(err)}">${svg('flag', 13)}<span>沒有完成：${esc(err || '這一則沒有完成')}</span><span class="aii-sp"></span>${btn}</div>`;
}

function aiiInner(st) {
  const noun = AII_NOUN[st.type] || '物件';
  const can = aiiCanAsk(st);
  if (!can.ok && can.why === 'preview') return `<div class="aii"><div class="aii-note" data-aii-state="preview">${svg('lock', 12)} 預覽模式不能問 AI：這裡的資料只在這個瀏覽器，伺服器沒有可以查的東西。</div></div>`;
  if (!can.ok && can.why === 'finance') return `<div class="aii"><div class="aii-note" data-aii-state="finance">${svg('lock', 12)} 金流資料只有負責人能問 AI。</div></div>`;
  const o = st.object;
  const presetLabel = o ? o.presetLabel : '';
  const s = st.sid ? st.sessions.find(x => x.id === st.sid) : null;
  const mineOpen = s && s.isOwner;
  const top = `<div class="aii-top">${presetLabel ? `<span class="aii-preset" data-aii-preset>${esc(presetLabel)}</span>` : ''}<span class="aii-sp"></span><button type="button" class="aii-link" data-aii-act="full">在 AI 開啟完整對話 ${svg('external', 11)}</button></div>`;
  const ctx = s
    ? `<div class="aii-ctx" data-aii-ctx="${mineOpen ? 'resume' : 'shared'}">${mineOpen ? '接續你的對話' : esc(person(s.ownerKey) || s.ownerKey) + ' 分享的對話'}「${esc(s.title)}」${st.messages.length ? `<button type="button" class="aii-link" data-aii-act="new">開新對話</button>` : ''}</div>`
    : `<div class="aii-ctx" data-aii-ctx="new">新對話</div>`;
  const financial = AII_FINANCE.has(st.type);
  const pinOn = financial ? false : s ? !!(s.object && s.object.ref === st.id) : st.pin;
  const pinChip = financial
    ? `<div class="aii-pin off" data-aii-pin="no">${svg('lock', 11)} 金流物件不釘對話、不能分享</div>`
    : pinOn ? `<div class="aii-pin" data-aii-pin="on">${svg('pin', 11)} 釘上：${esc(st.label || st.id)}</div>` : '';
  const others = st.sessions.filter(x => !x.isOwner && x.id !== st.sid);
  const sharedRows = others.length
    ? `<details class="aii-shared"><summary>同事分享的對話 ${others.length}</summary>${others.map(x => `<button type="button" class="aii-srow" data-aii-act="thread" data-aii-sid="${esc(x.id)}" title="${esc((person(x.ownerKey) || x.ownerKey) + ' 分享')}"><span>${esc(x.title)}</span><span class="aii-meta">${esc(person(x.ownerKey) || x.ownerKey)}</span></button>`).join('')}</details>`
    : '';
  const msgs = st.messages.map((m, i) => aiiMsg(st, m, i)).join('');
  const pendingUser = st.live && !st.live.meta
    ? `<div class="aii-msg aii-u"><div class="aii-bubble">${esc(st.live.q)}</div></div>` : '';
  const live = st.live ? `<div class="aii-msg aii-a" data-aii-live>${aiiLiveInner(st.live)}</div>` : '';
  const empty = !msgs && !live && !pendingUser ? `<div class="aii-empty">${st.loading ? '讀取中…' : '問這個' + esc(noun) + '的事，答案會附上來源。'}</div>` : '';
  const err = st.err ? `<div class="aii-err" role="alert" data-aii-err="${esc(st.err.code)}">${svg('warn', 12)} ${esc(st.err.msg)}${st.err.code === 'error' || st.err.code === 'network' ? ` <button type="button" class="aii-link" data-aii-act="retry">再試一次</button>` : ''}</div>` : '';
  const blockedNoInput = st.err && (st.err.code === 'object_not_visible' || st.err.code === 'finance_object_denied' || st.err.code === 'unsupported_object_type');
  // A-14 ④：記憶 N、技能、習慣——點了到 AI 模組右側對應分頁（同一個公司 AI、同一份記憶與習慣）
  const habit = aiiHabitLabel();
  const foot = `<div class="aii-foot" data-aii-foot>
      <button type="button" class="aii-sum" data-aii-act="side" data-aii-side="memory" title="這一串用到的記憶；在 AI 模組右側看是哪幾則">${svg('brain', 12)} 記憶${st.memN == null ? '' : ' ' + st.memN}</button>
      ${presetLabel ? `<button type="button" class="aii-sum" data-aii-act="side" data-aii-side="skills" title="這一串用的工具組">${svg('wrench', 12)} 技能：${esc(presetLabel)}</button>` : ''}
      <button type="button" class="aii-sum" data-aii-act="side" data-aii-side="habits" title="你的對話習慣（全部的公司 AI 對話都一樣）">${svg('message', 12)} 習慣${habit ? '：' + esc(habit) : ''}</button>
    </div>`;
  // A-17 ⑤：本月額度用完時輸入框先停用，寫原因（不讓人打完一大段才被拒）
  //       問題留在（停用的）輸入框裡，額度恢復後還在
  if (st.blocked && !blockedNoInput) return `<div class="aii" data-aii-k="${esc(st.k)}">${top}${ctx}${pinChip}${sharedRows}<div class="aii-thread">${msgs}${pendingUser}${live}${empty}</div>${err}${foot}<div class="aii-comp aii-comp-off" data-aii-blocked><div class="aii-cap" data-aii-cap>${svg('lock', 12)} ${esc(st.blocked)}</div><textarea data-aii-in rows="1" disabled aria-label="本月額度用完，輸入框停用">${esc(st.draft)}</textarea></div></div>`;
  const composer = blockedNoInput ? '' : `<div class="aii-comp">
      <textarea data-aii-in rows="1" maxlength="8000" aria-label="問這個${esc(noun)}" placeholder="問這個${esc(noun)}…">${esc(st.draft)}</textarea>
      <div class="aii-comp-r">${financial ? '' : `<button type="button" class="aii-pin-t ${pinOn ? 'on' : ''}" data-aii-act="pin" aria-pressed="${pinOn}" title="${pinOn ? '對話釘在這一筆上，下次打開會接續' : '不釘：每次都是新對話'}">${svg('pin', 12)} 釘選</button>`}<span class="aii-sp"></span><button type="button" class="aii-send" data-aii-act="send" ${!String(st.draft).trim() || st.live ? 'disabled' : ''}>${svg('send', 12)} 送出</button></div>
    </div>`;
  return `<div class="aii" data-aii-k="${esc(st.k)}">${top}${ctx}${pinChip}${sharedRows}<div class="aii-thread">${msgs}${pendingUser}${live}${empty}</div>${err}${foot}${composer}</div>`;
}

/* ---------- 示範接法：專案工作項檢查器（P-08）頂端多「檢查器｜AI」兩段（A-14 設計；只追加，不改 pm-detail） ----------
   D 線的 G-16 檢查器容器（檢查器／AI／紀錄）上線後，這段換成在容器的「AI」分頁呼叫 aiInspectorHtml／aiInspectorMount。
   選了 AI 之後換一筆仍停在 AI（同一個右側面板），各物件的草稿與對話分開存。 */

/** 右側面板停在哪一段：'insp' 檢查器、'ai' AI。整個工作台一份（換物件不跳回檢查器）。 */
let AII_SIDE = 'insp';
function aiiSideSeg(on) {
  const b = (k, nm) => `<button type="button" role="tab" data-aii-side="${k}" class="${on === k ? 'on' : ''}" aria-selected="${on === k}" ${bind('click', () => { AII_SIDE = k; render(); })}>${nm}</button>`;
  return `<span class="ssot-seg aii-seg" role="tablist" aria-label="右側面板">${b('insp', '檢查器')}${b('ai', svg('sparkles', 12) + ' AI')}</span>`;
}
// 任務表、計劃、總覽三處的工作項檢查器都經過 pmdIssueInsp：包它一層（函式宣告可以重新指定）
const aiiBaseIssueInsp = pmdIssueInsp;
pmdIssueInsp = function (p, i, x) {
  if (!i || !i.id) return aiiBaseIssueInsp(p, i, x);
  if (AII_SIDE !== 'ai') return aiiSideSeg('insp') + aiiBaseIssueInsp(p, i, x);
  return `${aiiSideSeg('ai')}<div class="pmd-issue aii-side" data-pmd-issue="${esc(i.id)}"><div class="pmd-ih"><h4>${esc(i.t)}</h4></div>${aiInspectorHtml({ type: 'issue', id: i.id, label: i.t })}</div>`;
};

/* 島外的容器（例如 React 寫的面板、檢查腳本）拿得到同一個掛載函式：只掛在這個工作台的根元素上，不放 window。 */
root.__aiInspector = { mount: aiInspectorMount, html: aiInspectorHtml };
