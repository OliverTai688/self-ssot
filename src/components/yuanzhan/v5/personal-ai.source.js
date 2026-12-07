/* ==================================================================
   個人空間 · 個人 AI（AIINPUT-LEGACY-2 → 新版介面 A-15，PLN-077 第 35 輪）

   你自己的 AI，不是公司 AI（AIINPUT-LEGACY-1，RES-040 §3.1）：
   - 只在個人空間出現；圓展空間的側欄沒有它。
   - 只讀你自己的私人資料：私人日誌、私人日誌裡誕生的物件、個人空間的檔案與連結（AIINPUT-LEGACY-3）。
     讀不到公司資料（團隊日誌、專案、金流），也讀不到別人的任何東西；公司 AI 也讀不到這裡。答案裡的依據是「［名稱］」。
   - 第 35 輪（Owner #27）：對話改存伺服器（personal_ai_conversations），只有本人讀得到，換裝置也在；可以有很多個對話。
     瀏覽器裡的舊紀錄不自動上傳：本人按一次「搬到伺服器」才搬（Owner 預檢 35-2）。刪除是軟刪除，30 天內可以還原（#61）。
   - 版面同 AI 模組（A-15）：左樹（對話、所有對話、我的記憶、我的習慣、我的用量）、中間對話、右側長期記憶｜技能｜對話習慣。
     記憶只有「私人」一種（第 19 輪 AI 記憶表的私人範圍、來源標個人 AI；公司 AI 讀不到）；習慣自己一份。
   - 狀態（A-17）：回答中（離開這頁也會在伺服器跑完，回來自動接上）＋停止；已停止＋再問一次；沒有完成寫原因；
     本月額度用完時輸入框先停用；示範模式；連不上伺服器時問題放回輸入框。個人 AI 一問一答，伺服器不續寫，所以是「再問一次」。
   - 額度、頻率、模型錯誤由伺服器照實回覆，畫面照實顯示。樣板事件一律 bind()；顏色只用 token；圖示走 svg()。
   ================================================================== */

const PAI_API = '/api/company/operating/personal-ai';
/** 瀏覽器版保留的則數（「搬到伺服器」也最多搬這麼多；伺服器端同一個上限） */
const PAI_KEEP = 80;
/** 回答在伺服器上跑：每 1.5 秒讀一次，最多讀 3 分鐘（伺服器超過函式時限的會標「已停止」） */
const PAI_POLL_MS = 1500;
const PAI_POLL_MAX_MS = 3 * 60 * 1000;
const PAI = {
  list: null, deleted: [], loading: false, err: '', active: null, fresh: false, msgs: Object.create(null), mem: Object.create(null),
  draft: '', busy: false, blocked: null, model: null, memCount: 0, page: 'chat', side: 'memory', poll: 0, pollSince: 0,
  drawer: false, sheet: false, legacy: null, importing: false, remember: null, settings: null, settingsBusy: false, memories: null, renaming: '', offline: '', crumb: null,
  /** 這一問附的檔：{ k, ref, name, kind, status: ready|uploading|failed, err, assetId }（第 35 輪第一次修正） */
  files: [],
  /** 「檔案」浮層：{ q, list, busy, err } */
  picker: null
};
/** 一次最多附幾個檔（伺服器同一個上限，ATTACH_MAX_PER_TURN）。 */
const PAI_MAX_FILES = 5;

I.brain ??= '<path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z"/><path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z"/><path d="M15 13a4.5 4.5 0 0 1-3-4 4.5 4.5 0 0 1-3 4"/><path d="M17.599 6.5a3 3 0 0 0 .399-1.375"/><path d="M6.003 5.125A3 3 0 0 0 6.401 6.5"/><path d="M3.477 10.896a4 4 0 0 1 .585-.396"/><path d="M19.938 10.5a4 4 0 0 1 .585.396"/><path d="M6 18a4 4 0 0 1-1.967-.516"/><path d="M19.967 17.484A4 4 0 0 1 18 18"/>';
I.moreH ??= '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>';
I.repeat ??= '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>';

if (!WB.some(w => w.id === 'pai')) WB.push({ id: 'pai', nm: '個人 AI', ic: 'bot', scn: '', rule: '', tabs: ['對話'] });

/* ---------- 伺服器 ---------- */

async function paiFetch(url, opts) {
  const res = await fetch(url, Object.assign({ headers: { 'Content-Type': 'application/json' } }, opts || {}));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || data.message || '個人 AI 暫時無法處理，請再試一次。'), { status: res.status, code: data.code });
  return data;
}
function paiOnPage() { return S.wb === 'pai' || (S.wb === 'journal' && space === 'personal' && typeof JSH !== 'undefined' && JSH.side === 'pai'); }

async function paiLoadList() {
  if (PAI.loading || !OP_LIVE) return;
  PAI.loading = true; PAI.err = '';
  try {
    const d = await paiFetch(PAI_API + '/conversations');
    PAI.list = d.conversations || []; PAI.deleted = d.deleted || []; PAI.blocked = d.blocked || null; PAI.model = d.model || null; PAI.memCount = Number(d.memoryCount) || 0;
    if (!PAI.active && !PAI.fresh && PAI.list.length) paiOpen(PAI.list[0].id, true);
  } catch (e) { PAI.err = e.message; PAI.list = PAI.list || []; }
  PAI.loading = false;
  if (paiOnPage()) render();
}
function paiConv(id) { return (PAI.list || []).find(c => c.id === id) || null; }
function paiPatchConv(c) {
  if (!c || !PAI.list) return;
  const i = PAI.list.findIndex(x => x.id === c.id);
  if (c.deletedAt) { if (i >= 0) PAI.list.splice(i, 1); PAI.deleted = [c, ...PAI.deleted.filter(x => x.id !== c.id)]; return; }
  PAI.deleted = PAI.deleted.filter(x => x.id !== c.id);
  if (i >= 0) PAI.list[i] = c; else PAI.list.unshift(c);
}
function paiOpen(id, quiet) {
  PAI.fresh = false; PAI.active = id; PAI.page = 'chat'; PAI.drawer = false; PAI.remember = null;
  if (!PAI.msgs[id]) paiLoadConv(id);
  if (!quiet) { paiFocusSoon(); render(); }
}
async function paiLoadConv(id, fromPoll) {
  try {
    const d = await paiFetch(PAI_API + '/conversations/' + encodeURIComponent(id));
    PAI.msgs[id] = d.messages || [];
    PAI.mem[id] = d.memories || { used: [], candidates: [] };
    paiPatchConv(d.conversation);
    PAI.offline = '';
    const last = PAI.msgs[id][PAI.msgs[id].length - 1];
    if (last && (last.status === 'running' || last.status === 'stopping')) paiPollSoon(id);
    else { PAI.pollSince = 0; if (fromPoll) paiRefreshBlocked(); }
  } catch (e) {
    if (e.status === 404) { PAI.list = (PAI.list || []).filter(c => c.id !== id); if (PAI.active === id) PAI.active = null; }
    else if (!fromPoll) toast(esc(e.message));
    else { PAI.offline = '連不上伺服器；回答還在伺服器上跑，回來會自動接上。'; paiPollSoon(id); }
  }
  if (paiOnPage()) { if (!(fromPoll && paiRepaint())) render(); }
}
/** 回答在伺服器上跑（例如剛從別頁回來）：每 1.5 秒讀一次，直到它結束。 */
function paiPollSoon(id) {
  clearTimeout(PAI.poll);
  if (!PAI.pollSince) PAI.pollSince = Date.now();
  if (Date.now() - PAI.pollSince > PAI_POLL_MAX_MS) { PAI.pollSince = 0; return; }
  PAI.poll = setTimeout(() => { if (PAI.active === id) paiLoadConv(id, true); else PAI.pollSince = 0; }, PAI_POLL_MS);
}
/** 額度用完的提示（輸入框提前停用）跟著回答結束重讀一次。 */
async function paiRefreshBlocked() {
  try { const d = await paiFetch(PAI_API + '/conversations'); PAI.blocked = d.blocked || null; PAI.memCount = Number(d.memoryCount) || 0; } catch { /* 下次再讀 */ }
}

/* ---------- 送出、停止、再問一次 ---------- */

function paiFocusSoon() { runtime._afterRender = () => { const el = root.querySelector('#paiInput'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }; }
function paiRunning(id) { const list = PAI.msgs[id] || []; const last = list[list.length - 1]; return !!(last && (last.status === 'running' || last.status === 'stopping')); }

async function paiSend(preset) {
  if (PAI.busy) return;
  const input = root.querySelector('#paiInput');
  const text = String(preset ?? (input ? input.value : PAI.draft)).trim();
  if (!text) return;
  if (PAI.blocked) return toast(esc(PAI.blocked));
  if (PAI.active && paiRunning(PAI.active)) return toast('上一則還在回答中');
  if (PAI.files.some(f => f.status === 'uploading')) return toast('檔案還在上傳，傳完再送出');
  const files = PAI.files.filter(f => f.status === 'ready');
  PAI.busy = true; PAI.offline = ''; PAI.picker = null;
  if (preset == null) { PAI.draft = ''; if (input) { input.value = ''; paiInput(input); } }
  try {
    if (!PAI.active) {
      const { conversation } = await paiFetch(PAI_API + '/conversations', { method: 'POST' });
      paiPatchConv(conversation); PAI.active = conversation.id; PAI.msgs[conversation.id] = []; PAI.mem[conversation.id] = { used: [], candidates: [] }; PAI.fresh = false;
    }
    const id = PAI.active;
    const d = await paiFetch(PAI_API + '/conversations/' + encodeURIComponent(id) + '/messages', { method: 'POST', body: JSON.stringify(files.length ? { text, attachments: files.map(f => f.ref) } : { text }) });
    (PAI.msgs[id] || (PAI.msgs[id] = [])).push(d.user, d.assistant);
    PAI.files = PAI.files.filter(f => !files.includes(f));
    paiPatchConv(d.conversation);
    PAI.busy = false;
    paiPollSoon(id);
  } catch (e) {
    PAI.busy = false;
    // 連不上或被拒：問題放回輸入框（A-17 離線、沒有完成）
    PAI.draft = text;
    if (!e.status) PAI.offline = '連不上伺服器，問題已放回輸入框。';
    else toast(esc(e.message));
  }
  if (!paiRepaint(true)) render();
  // 附件膠囊在輸入框裡（paiRepaint 不重建輸入框）：送出去的那幾個拿掉
  const fl = root.querySelector('[data-pai-files]');
  if (fl) { if (PAI.files.length) fl.outerHTML = paiFilesHtml(); else fl.remove(); }
  if (PAI.draft) { const el = root.querySelector('#paiInput'); if (el && !el.value) { el.value = PAI.draft; paiInput(el); } }
}
async function paiStop() {
  const id = PAI.active;
  if (!id) return;
  try { await paiFetch(PAI_API + '/conversations/' + encodeURIComponent(id) + '/stop', { method: 'POST' }); toast('停止中…'); }
  catch (e) { toast(esc(e.message)); }
  paiLoadConv(id, true);
}
/** 再問一次：把這則回答前面那個問題重送（個人 AI 不續寫，A-17 退回再問一次）。 */
function paiRetry(i) {
  const list = PAI.msgs[PAI.active] || [];
  const q = list.slice(0, i).reverse().find(m => m.role === 'user');
  if (q) paiSend(q.text);
}
function paiInputKey(e) {
  if (e.key !== 'Enter') return;
  e.stopPropagation();
  // Shift+Enter 換行；注音／拼音選字中的 Enter（isComposing、keyCode 229）不是送出
  if (!e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); paiSend(); }
}
function paiInput(el) {
  PAI.draft = el.value;
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 200) + 'px';
}

/* ---------- 對話管理：新對話、改名、釘選、刪除、還原 ---------- */

function paiNew() {
  if (PAI.busy) return;
  PAI.active = null; PAI.fresh = true; PAI.page = 'chat'; PAI.draft = ''; PAI.drawer = false; PAI.remember = null;
  paiFocusSoon(); render();
}
async function paiPatch(id, patch) {
  try { paiPatchConv((await paiFetch(PAI_API + '/conversations/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify(patch) })).conversation); }
  catch (e) { toast(esc(e.message)); }
  render();
}
async function paiDelete(id) {
  try {
    const d = await paiFetch(PAI_API + '/conversations/' + encodeURIComponent(id), { method: 'DELETE' });
    paiPatchConv(d.conversation);
    if (PAI.active === id) { PAI.active = null; PAI.fresh = true; }
    toast('已刪除；30 天內可以在「所有對話」還原', () => paiPatch(id, { restore: true }));
  } catch (e) { toast(esc(e.message)); }
  render();
}
function paiClear() { if (PAI.active) paiDelete(PAI.active); }
function paiRenameDone(id, value) { PAI.renaming = ''; const v = String(value || '').trim(); const c = paiConv(id); if (v && c && v !== c.title) paiPatch(id, { title: v }); else render(); }

/* ---------- 搬到伺服器（瀏覽器裡的舊紀錄；本人按一次才搬） ---------- */

function paiLegacyKey() { return 'personal-ai:v1:' + DB.me; }
function paiLegacyLoad() {
  if (PAI.legacy) return PAI.legacy;
  PAI.legacy = [];
  try {
    const saved = JSON.parse(localStorage.getItem(paiLegacyKey()) || '[]');
    // 錯誤與示範說明不是 AI 說過的話，不搬（伺服器 cleanImport 也一樣擋）
    if (Array.isArray(saved)) PAI.legacy = saved.filter(m => m && (m.sender === 'user' || m.sender === 'ai') && typeof m.content === 'string' && !m.err && !m.demo).slice(-PAI_KEEP);
  } catch (_) { /* 私密瀏覽或被封鎖：沒有舊紀錄 */ }
  return PAI.legacy;
}
function paiLegacyRef() {
  const k = paiLegacyKey() + ':ref';
  try {
    let ref = localStorage.getItem(k);
    if (!ref) { ref = 'local' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10); localStorage.setItem(k, ref); }
    return ref;
  } catch (_) { return 'local' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }
}
async function paiImport() {
  const msgs = paiLegacyLoad();
  if (!msgs.length || PAI.importing) return;
  PAI.importing = true; render();
  try {
    const { conversation } = await paiFetch(PAI_API + '/import', { method: 'POST', body: JSON.stringify({ ref: paiLegacyRef(), messages: msgs.map(m => ({ sender: m.sender, content: m.content, at: m.at })) }) });
    try { localStorage.removeItem(paiLegacyKey()); localStorage.removeItem(paiLegacyKey() + ':ref'); } catch (_) { /* 同上 */ }
    PAI.legacy = [];
    paiPatchConv(conversation);
    paiOpen(conversation.id, true);
    toast('已搬到伺服器：' + esc(conversation.title));
  } catch (e) { toast(esc(e.message)); }
  PAI.importing = false; render();
}

/* ---------- 答案下方：複製、存進私人日誌、記住這件事 ---------- */

function paiPlain(m) { return String(m.text || '').replace(/\*\*/g, ''); }
function paiCopy(i) {
  const m = (PAI.msgs[PAI.active] || [])[i];
  if (!m) return;
  try { navigator.clipboard.writeText(paiPlain(m)).then(() => toast('已複製'), () => toast('沒有複製成功')); } catch { toast('沒有複製成功'); }
}
/** 存進今天的私人日誌（個人空間的日誌就是私人日誌；人按才寫，只寫本人那一本）。 */
function paiToJournal(i) {
  const list = PAI.msgs[PAI.active] || [], m = list[i];
  if (!m || !m.text) return;
  if (space !== 'personal') return toast('私人日誌只在個人空間');
  const prev = list.slice(0, i).reverse().find(x => x.role === 'user');
  saveJournalDraft();
  S.wb = 'journal'; S.tab = 0; S.jday = TODAY;
  if (!canWriteJournal()) { render(); return toast('現在看的不是你的日誌，切回自己的日誌再存'); }
  const arr = currentJournal().blocks;
  const head = { id: newBid(), t: 'p', ind: 0, text: '個人 AI' + (prev ? '：「' + String(prev.text).replace(/\s+/g, ' ').slice(0, 40) + '」' : '') };
  const body = paiPlain(m).split('\n').map(x => x.trim()).filter(Boolean).slice(0, 30)
    .map(line => ({ id: newBid(), t: 'quote', ind: 0, text: line.replace(/^(?:[-*•]|\d+[.、])\s+/, '').replace(/^#{1,4}\s+/, '') })).filter(b => b.text);
  const last = arr[arr.length - 1];
  if (last && TEXTY(last.t) && !String(last.text || '').trim() && !(last.refs && last.refs.length)) arr.pop();
  arr.push(head, ...body, { id: newBid(), t: 'p', ind: 0, text: '' });
  saveJournalDraft();
  render();
  toast('已存進今天的私人日誌');
}
function paiFirstSentence(text) { return String(text || '').replace(/\*\*/g, '').replace(/［[^］]*］/g, '').split(/[\n。！？!?]/).map(s => s.replace(/^\s*(?:[-*•]|\d+[.、])\s+/, '').trim()).find(s => s.length >= 4) || ''; }
function paiRememberOpen(i) {
  const m = (PAI.msgs[PAI.active] || [])[i];
  if (!m) return;
  PAI.remember = { i, text: paiFirstSentence(m.text).slice(0, 120), busy: false };
  render();
  runtime._afterRender = () => { const el = root.querySelector('[data-pai-remember-in]'); if (el) { el.focus(); el.select(); } };
}
async function paiRememberSave() {
  const r = PAI.remember;
  if (!r || r.busy) return;
  const m = (PAI.msgs[PAI.active] || [])[r.i];
  if (!String(r.text || '').trim()) return toast('先寫要記住什麼');
  r.busy = true; render();
  try {
    await paiFetch(PAI_API + '/memories', { method: 'POST', body: JSON.stringify({ body: r.text, conversationId: PAI.active, messageId: m ? m.id : undefined }) });
    PAI.remember = null; PAI.memCount += 1; PAI.memories = null;
    toast('記住了；只有你的個人 AI 讀得到');
  } catch (e) { r.busy = false; toast(esc(e.message)); }
  render();
}
async function paiCandidate(mem, status) {
  try {
    await paiFetch(PAI_API + '/memories', { method: 'PATCH', body: JSON.stringify({ id: mem.id, status }) });
    const box = PAI.mem[PAI.active];
    if (box) box.candidates = (box.candidates || []).filter(x => x.id !== mem.id);
    if (status === 'active') { PAI.memCount += 1; PAI.memories = null; toast('記住了'); }
  } catch (e) { toast(esc(e.message)); }
  render();
}

/* ---------- 對話串 ---------- */

/** 答案裡的「［名稱］」是伺服器驗證過的依據（私人日誌、私人物件、個人檔案），畫成膠囊；hover 寫它是什麼。 */
function paiCites(html) {
  return html.replace(/［([^［］<>]{1,80})］/g, (_a, label) => `<span class="ja-cite pai-cite" title="${label}（只有你看得到的資料）">${svg(/日誌/.test(label) ? 'journal' : 'file', 11)}<span>${label}</span></span>`);
}
function paiStatusRow(m, i) {
  if (m.status === 'running' || m.status === 'stopping') {
    return `<div class="ai-st run" data-pai-st="running"><span class="ja-think"><i></i><i></i><i></i></span><span>${m.status === 'stopping' ? '停止中…' : '還在回答中（離開這頁也會在伺服器上跑完）'}</span><span class="sp"></span>${m.status === 'running' ? `<button type="button" class="aw-link" data-pai-stop ${bind('click', () => paiStop())}>停止</button>` : ''}</div>`;
  }
  if (m.status === 'stopped') {
    return `<div class="ai-st stop" data-pai-st="stopped" title="${esc(m.error || '')}">${svg('clock', 13)}<span>已停止 · ${esc(m.error || '答案只到這裡')}</span><span class="sp"></span><button type="button" class="ai-again" data-pai-retry ${bind('click', () => paiRetry(i))}>${svg('repeat', 12)} 再問一次</button></div>`;
  }
  if (m.status === 'blocked' || m.status === 'error') {
    const cap = m.status === 'blocked' && /額度/.test(m.error || '');
    return `<div class="ai-st bad" data-pai-st="${esc(m.status)}" title="${esc(m.error || '')}">${svg('flag', 13)}<span>沒有完成：${esc(m.error || '個人 AI 沒有回答')}</span><span class="sp"></span>${cap ? '' : `<button type="button" class="ai-again" data-pai-retry ${bind('click', () => paiRetry(i))}>${svg('repeat', 12)} 再問一次</button>`}</div>`;
  }
  return '';
}
function paiMsgHtml(m, i) {
  if (m.role === 'user') {
    const att = (m.attachments || []).length ? `<div class="pai-att">${(m.attachments || []).map(a => `<span class="ja-cite" title="${esc(a.name)}（只附在這個對話）">${svg('paperclip', 11)}<span>${esc(a.name)}</span></span>`).join('')}</div>` : '';
    return `<div class="ja-msg ja-u"><div class="ja-bubble">${esc(m.text).replace(/\n/g, '<br>')}${att}</div></div>`;
  }
  const st = paiStatusRow(m, i);
  if (!m.text) return `<div class="ja-msg ja-a" data-pai-msg="${esc(m.id)}">${st}</div>`;
  const memN = (m.memoryIds || []).length;
  const r = PAI.remember && PAI.remember.i === i ? PAI.remember : null;
  const remember = r ? `<div class="pai-remember" data-pai-remember><input type="text" maxlength="300" data-pai-remember-in value="${esc(r.text)}" aria-label="要記住的事" ${bind('input', (event, el) => { if (PAI.remember) PAI.remember.text = el.value; })} ${bind('keydown', (event) => { if (event.isComposing || event.keyCode === 229) return; if (event.key === 'Enter') { event.preventDefault(); paiRememberSave(); } if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); PAI.remember = null; render(); } })}><button type="button" class="btn sm pri" data-pai-remember-save ${r.busy ? 'disabled' : ''} ${bind('click', () => paiRememberSave())}>${svg('check', 12)} 記住</button><button type="button" class="aw-link" ${bind('click', () => { PAI.remember = null; render(); })}>取消</button></div>` : '';
  const acts = m.status === 'done' && !m.demo ? `<div class="ja-acts pai-acts">${m.modelLabel ? `<span class="aw-dim">${esc(m.modelLabel)}</span>` : ''}${memN ? `<span class="aw-dim" title="這一則用了你記下的 ${memN} 件事">用了 ${memN} 則記憶</span>` : ''}
      <button type="button" class="aw-link" data-pai-copy ${bind('click', () => paiCopy(i))}>${svg('copy', 12)} 複製</button>
      <button type="button" class="aw-link" data-pai-journal ${bind('click', () => paiToJournal(i))}>${svg('journal', 12)} 存進私人日誌</button>
      <button type="button" class="aw-link" data-pai-remember-open ${bind('click', () => paiRememberOpen(i))}>${svg('brain', 12)} 記住這件事</button></div>` : '';
  const demo = m.demo ? '<div class="ja-acts"><span class="chip c-w" title="伺服器沒有接上模型：答案標示範，不扣額度">示範模式</span></div>' : '';
  const imported = m.imported ? '<div class="ja-acts"><span class="ssot-tag muted" title="從這個瀏覽器搬來的舊回答：沒有經過伺服器，送模型時也標成搬來的">搬來的</span></div>' : '';
  return `<div class="ja-msg ja-a" data-pai-msg="${esc(m.id)}">${paiSourcesRow(m)}<div class="ja-ans">${paiCites(jaFormat(m.text, () => ''))}</div>${st}${acts}${remember}${demo}${imported}</div>`;
}
/**
 * 答案上方的來源列（A-15）：「讀私人日誌 12/01—12/05 · 讀個人文件 1 份 ∨」。
 * 摘要與清單都是伺服器組好的（這一輪工具真的回傳過的資料＋本人附的檔），前端不猜；展開看步驟與讀過的資料。
 */
function paiSourcesRow(m) {
  const steps = m.steps || [], sources = m.sources || [], files = m.attachments || [];
  if (!m.sourcesLine && !steps.length) return '';
  const items = [...steps.map(x => `<li>${esc(x.label)}<span class="sg-meta">${x.hits ? x.hits + ' 筆' : '沒有結果'}</span></li>`),
    ...files.map(a => `<li>${svg('paperclip', 11)} ${esc(a.name)}<span class="sg-meta">你附的</span></li>`),
    ...sources.map(x => `<li>${esc(x.label)}</li>`)].join('');
  return `<details class="ja-steps pai-src" data-pai-src><summary>${svg('search', 11)} ${esc(m.sourcesLine || steps.map(x => x.label).slice(0, 2).join('　'))}</summary><ol>${items}</ol></details>`;
}

/* ---------- 「檔案」：附進這一問（本人看得到的檔；金流不行；伺服器再查） ---------- */

async function paiPickerLoad(q) {
  if (!PAI.picker) return;
  PAI.picker.busy = true; PAI.picker.err = '';
  paiPaintPicker();
  try { const d = await paiFetch(PAI_API + '/attachables' + (q ? '?q=' + encodeURIComponent(q) : '')); if (PAI.picker) PAI.picker.list = d.files || []; }
  catch (e) { if (PAI.picker) PAI.picker.err = e.message; }
  if (PAI.picker) PAI.picker.busy = false;
  paiPaintPicker();
}
function paiPickerToggle() {
  PAI.picker = PAI.picker ? null : { q: '', list: null, busy: false, err: '' };
  if (PAI.picker) paiPickerLoad('');
  render();
}
function paiAttach(f) {
  if (PAI.files.some(x => x.ref === f.ref)) return;
  if (PAI.files.length >= PAI_MAX_FILES) return toast('一次最多附 ' + PAI_MAX_FILES + ' 個檔');
  PAI.files.push({ k: 'pf' + Date.now() + Math.random().toString(36).slice(2, 6), ref: f.ref, name: f.name, kind: f.kind, status: 'ready', err: '' });
  PAI.picker = null;
  render();
}
function paiDropFile(k) {
  const f = PAI.files.find(x => x.k === k);
  if (f && f.status === 'uploading' && f.assetId) finalizeUpload(f.assetId, 'failed').catch(() => {});
  PAI.files = PAI.files.filter(x => x.k !== k);
  render();
}
/** 從電腦新上傳：走既有的私人上傳（space=personal、作者是本人，只有本人讀得到），傳完才附上。 */
async function paiUploadLocal(input) {
  const list = [...(input.files || [])]; input.value = '';
  PAI.picker = null;
  for (const raw of list) {
    if (PAI.files.length >= PAI_MAX_FILES) { toast('一次最多附 ' + PAI_MAX_FILES + ' 個檔'); break; }
    const item = { k: 'pf' + Date.now() + Math.random().toString(36).slice(2, 6), ref: '', name: raw.name, kind: '', status: 'uploading', err: '', assetId: '' };
    PAI.files.push(item); render();
    try {
      const verdict = astClassify({ name: raw.name, bytes: raw.size, mimeType: raw.type });
      if (!verdict.ok) throw new Error(verdict.error);
      if (verdict.kind === 'audio' || verdict.kind === 'video') throw new Error('影音檔 AI 還讀不了');
      if (verdict.kind === 'image' && raw.size > 5 * 1024 * 1024) throw new Error('圖片超過 5MB');
      if (raw.size > 20 * 1024 * 1024) throw new Error('檔案超過 20MB');
      const signed = await presignUpload(raw, { origin: 'ai', space: 'personal', bornDay: TODAY });
      item.assetId = signed.assetId; item.ref = signed.refCode; item.kind = signed.kind || verdict.kind;
      try {
        const typed = signed.contentType && signed.contentType !== raw.type ? new File([raw], raw.name, { type: signed.contentType }) : raw;
        await putToR2(signed.uploadUrl, typed);
        await finalizeUpload(signed.assetId);
      } catch (e) { await finalizeUpload(signed.assetId, 'failed').catch(() => {}); throw e; }
      item.status = 'ready';
      if (!PAI.files.includes(item)) await finalizeUpload(signed.assetId, 'failed').catch(() => {});
    } catch (e) { item.status = 'failed'; item.err = e.message || '上傳失敗'; }
    render();
  }
}
function paiFilesHtml() {
  if (!PAI.files.length) return '';
  return `<div class="ja-files pai-files" data-pai-files>${PAI.files.map(f => `<span class="ja-file ${f.status}" title="${esc(f.err || f.name)}">${svg(f.status === 'failed' ? 'warn' : f.status === 'uploading' ? 'clock' : 'paperclip', 11)}<span>${esc(f.name)}</span>${f.status === 'uploading' ? '<i>上傳中</i>' : f.status === 'failed' ? '<i>' + esc(f.err) + '</i>' : ''}<button type="button" aria-label="移除 ${esc(f.name)}" ${bind('click', () => paiDropFile(f.k))}>${svg('x', 10)}</button></span>`).join('')}</div>`;
}
function paiPickerInner() {
  const p = PAI.picker;
  if (!p) return '';
  const rows = !p.list ? `<div class="ja-empty-l">${p.busy ? '讀取中…' : ''}</div>` : p.list.length
    ? p.list.map(f => `<button type="button" role="option" class="pai-pick-r" data-pai-pick="${esc(f.ref)}" ${bind('click', () => paiAttach(f))}>${svg(f.kind === 'image' ? 'image' : 'file', 12)}<span class="pai-pick-n">${esc(f.name)}</span><em>${esc(f.where)}</em></button>`).join('')
    : '<div class="ja-empty-l">沒有可以附的檔</div>';
  return `<div class="pai-pick-h"><input type="search" placeholder="找檔名…" aria-label="找檔名" value="${esc(p.q)}" data-pai-pick-q ${bind('input', (event, el) => { if (PAI.picker) { PAI.picker.q = el.value; clearTimeout(PAI.pickT); PAI.pickT = setTimeout(() => paiPickerLoad(el.value), 250); } })} ${bind('keydown', (event) => { if (event.key === 'Escape' && !event.isComposing) { event.preventDefault(); event.stopPropagation(); PAI.picker = null; render(); } })}></div>
    <div class="pai-pick-l" role="listbox" aria-label="可以附的檔">${rows}</div>
    ${p.err ? `<div class="sg-warn">${esc(p.err)}</div>` : ''}
    <label class="pai-pick-up" data-pai-upload>${svg('upload', 12)} 從電腦上傳（只存在你的個人空間）<input type="file" multiple hidden accept="image/*,.pdf,.txt,.md,.csv,.json,.docx,.xlsx,.pptx" ${bind('change', (event, el) => paiUploadLocal(el))}></label>
    <div class="aw-dim pai-pick-f">私人日誌的附件、你上傳過的檔、你看得到的專案文件；金流文件不能附</div>`;
}
function paiPaintPicker() { const el = root.querySelector('[data-pai-picker]'); if (el) el.innerHTML = paiPickerInner(); }

/** 目前這個對話的訊息（舊名稱保留：日誌的右側分頁照樣呼叫）。 */
function paiLoad() { return (PAI.active && PAI.msgs[PAI.active]) || []; }
function paiThreadHtml() {
  if (!OP_LIVE) return '';
  if (PAI.list === null) { paiLoadList(); return '<div class="ja-empty-l">讀取中…</div>'; }
  const msgs = paiLoad();
  const legacy = paiLegacyLoad();
  const move = legacy.length ? `<div class="pai-move" data-pai-move>${svg('upload', 13)}<span>這個瀏覽器裡還有 ${legacy.length} 則舊對話，沒有自動上傳。</span><span class="sp"></span><button type="button" class="btn sm" data-pai-import ${PAI.importing ? 'disabled' : ''} ${bind('click', () => paiImport())}>${PAI.importing ? '搬移中…' : '搬到伺服器'}</button></div>` : '';
  if (!msgs.length) {
    return `${move}<div class="ja-start"><div class="ja-start-h">${svg('bot', 18)} 你的個人 AI</div>
      <p class="pai-note">它讀得到你的私人日誌與個人檔案，讀不到公司資料。</p></div>`;
  }
  // 邊界說明（A-15 ③）：一直標在對話串最後（hover 列出讀得到的資料種類）
  const bound = `<div class="pai-bound" data-pai-bound title="讀得到：你的私人日誌、私人物件、個人空間的檔案與連結">${svg('lock', 13)}<span>個人 AI 讀不到公司資料（團隊日誌、專案、金流），也讀不到別人的東西；公司 AI 也讀不到這裡。</span></div>`;
  return move + msgs.map(paiMsgHtml).join('') + (PAI.offline ? `<div class="ai-st bad" data-pai-st="offline">${svg('warn', 13)}<span>${esc(PAI.offline)}</span></div>` : '') + bound;
}
/** 只換對話串、右側與按鈕，不重建輸入框：游標與注音組字不會被打斷。 */
function paiRepaint(toEnd) {
  const thread = root.querySelector('#paiThread');
  if (!thread) return false;
  const atEnd = toEnd || thread.scrollHeight - thread.scrollTop - thread.clientHeight < 80;
  thread.innerHTML = paiThreadHtml();
  const send = root.querySelector('#paiSendBtn');
  if (send) send.disabled = PAI.busy || !!PAI.blocked || !!(PAI.active && paiRunning(PAI.active));
  const side = root.querySelector('#paiSide');
  if (side) side.innerHTML = paiSideInner();
  if (atEnd) requestAnimationFrame(() => { thread.scrollTop = thread.scrollHeight; });
  return true;
}
function paiComposer() {
  // 本月額度用完：輸入框先停用，不讓人打完一大段才被拒（A-17 ⑤）
  if (PAI.blocked) return `<div class="ja-comp pai-comp off" data-pai-blocked>${svg('lock', 13)}<span>${esc(PAI.blocked)}</span></div>`;
  const busy = PAI.busy || !!(PAI.active && paiRunning(PAI.active));
  return `<div class="ja-comp pai-comp">
    <textarea id="paiInput" rows="1" aria-label="問你的個人 AI" placeholder="問你的個人 AI…" title="Enter 送出 · Shift+Enter 換行" oninput="paiInput(this)" onkeydown="paiInputKey(event)">${esc(PAI.draft)}</textarea>
    ${paiFilesHtml()}
    <div class="ja-comp-b"><span class="pai-pickwrap"><button type="button" class="btn sm" data-pai-files-btn aria-haspopup="listbox" aria-expanded="${!!PAI.picker}" title="附上你看得到的檔（私人日誌附件、上傳過的檔、參與專案的文件）" ${bind('click', () => paiPickerToggle())}>${svg('upload', 12)} 檔案</button>${PAI.picker ? `<div class="pai-pick" data-pai-picker role="dialog" aria-label="附上檔案">${paiPickerInner()}</div>` : ''}</span><span class="sp"></span><button type="button" class="btn sm pri" id="paiSendBtn" ${busy ? 'disabled' : ''} onclick="paiSend()">${svg('send', 12)} 送出</button></div>
  </div>`;
}

/* ---------- 左樹 ---------- */

function paiGo(page) {
  PAI.page = page; PAI.drawer = false;
  if (page === 'memories' && !PAI.memories) paiLoadMemories();
  if ((page === 'habits' || page === 'usage') && !PAI.settings) paiLoadSettings();
  if (S.wb !== 'pai') nav('pai', 0); else render();
}
function paiTree() {
  const list = (PAI.list || []).slice().sort((a, b) => (b.pinned - a.pinned) || String(b.lastMessageAt || b.createdAt).localeCompare(String(a.lastMessageAt || a.createdAt)));
  const row = c => awTreeRow(c.title, PAI.page === 'chat' && PAI.active === c.id, () => paiOpen(c.id), null, `title="${esc(c.title)}" data-pai-conv="${esc(c.id)}"`);
  return `<aside class="ja-list aw-tree pai-tree" aria-label="個人 AI">
    <button type="button" class="aw-tr aw-new" data-pai-new ${bind('click', () => paiNew())}>${svg('plus', 12)}<span>新對話</span></button>
    <div class="aw-tg">個人 AI</div>${list.slice(0, 8).map(row).join('') || '<div class="ja-empty-l">還沒有對話</div>'}
    ${awTreeRow('所有對話', PAI.page === 'all', () => paiGo('all'), list.length, 'data-pai-page="all"')}
    <div class="aw-tg">設定</div>
    ${awTreeRow('我的記憶', PAI.page === 'memories', () => paiGo('memories'), PAI.memCount, 'data-pai-page="memories"')}
    ${awTreeRow('我的習慣', PAI.page === 'habits', () => paiGo('habits'), null, 'data-pai-page="habits"')}
    ${awTreeRow('我的用量', PAI.page === 'usage', () => paiGo('usage'), null, 'data-pai-page="usage"')}
    ${PAI.err ? `<div class="sg-warn">${svg('warn', 12)} ${esc(PAI.err)}</div>` : ''}
  </aside>`;
}

/* ---------- 右側：長期記憶｜技能｜對話習慣（記憶只有私人一種） ---------- */

const PAI_SKILLS = [
  { name: '私人日誌', desc: '搜尋與讀你的私人日誌（某一天、某個詞）' },
  { name: '私人物件', desc: '讀你在私人日誌裡召喚出的物件' },
  { name: '個人檔案與連結', desc: '讀個人空間的檔案、連結與文件' }
];
function paiMemRow(mem, extra) {
  return `<div class="pai-mem" data-pai-mem="${esc(mem.id)}"><div class="pai-mem-b">${esc(mem.body)}</div><div class="pai-mem-m"><span class="ssot-tag pri">私人</span><span class="aw-dim" title="${esc(mem.source && mem.source.label || '')}">${svg('link', 11)} ${esc(mem.source && mem.source.label || '你說的')}</span></div>${extra || ''}</div>`;
}
function paiSideInner() {
  const box = (PAI.active && PAI.mem[PAI.active]) || { used: [], candidates: [] };
  const tabs = [['memory', '長期記憶'], ['skills', '技能'], ['habits', '對話習慣']];
  let body = '';
  if (PAI.side === 'skills') {
    body = `<div class="aw-sh"><b>個人 AI 的技能</b><span class="ssot-tag muted">只讀</span></div>
      ${PAI_SKILLS.map(x => `<div class="aw-skill"><div><b>${esc(x.name)}</b><div class="aw-dim">${esc(x.desc)}</div></div><span class="aw-sw on" role="switch" aria-checked="true" aria-label="${esc(x.name)}" title="個人 AI 一律帶著這組（只讀）"></span></div>`).join('')}
      <div class="aw-dim">沒有提案卡、不寫任何東西；團隊日誌、專案、金流不在這裡。</div>`;
  } else if (PAI.side === 'habits') {
    if (!PAI.settings) paiLoadSettings();
    body = `<div class="aw-sh"><b>對話習慣</b><span class="aw-dim">只套用在個人 AI</span></div>${paiHabitsForm()}`;
  } else {
    const used = box.used || [], cands = box.candidates || [];
    body = `<div class="aw-sh"><b>這個對話用到的記憶</b><button type="button" class="aw-link" data-pai-allmem ${bind('click', () => paiGo('memories'))}>全部記憶</button></div>
      ${used.length ? used.map(m => paiMemRow(m)).join('') : '<div class="ja-empty-l">這個對話還沒用到記憶。</div>'}
      ${cands.length ? `<div class="aw-sh"><b>新學到、等你確認</b></div>${cands.map(m => paiMemRow(m, `<div class="pai-mem-a"><button type="button" class="btn sm" data-pai-cand-ok ${bind('click', () => paiCandidate(m, 'active'))}>${svg('check', 12)} 記住</button><button type="button" class="aw-link" data-pai-cand-no ${bind('click', () => paiCandidate(m, 'rejected'))}>不要</button></div>`)).join('')}` : ''}`;
  }
  return `<div class="aw-stabs" role="tablist">${tabs.map(([k, l]) => `<button type="button" role="tab" aria-selected="${PAI.side === k}" class="${PAI.side === k ? 'on' : ''}" data-pai-side="${k}" ${bind('click', () => { PAI.side = k; render(); })}>${esc(l)}</button>`).join('')}<button class="btn sm ja-mob" aria-label="關閉" ${bind('click', () => { PAI.sheet = false; render(); })}>${svg('x', 12)}</button></div>
    ${body}
    <div class="aw-lock" data-pai-lock>${svg('lock', 11)} 個人 AI 的記憶只有你看得到，公司 AI 讀不到。</div>`;
}
function paiSide() { return `<aside class="ja-side aw-side pai-side" id="paiSide" aria-label="記憶、技能與習慣">${paiSideInner()}</aside>`; }

/* ---------- 設定頁：所有對話、我的記憶、我的習慣、我的用量 ---------- */

async function paiLoadSettings() {
  if (PAI.settingsBusy) return;
  PAI.settingsBusy = true;
  try { PAI.settings = await paiFetch(PAI_API + '/settings'); } catch (e) { PAI.settings = { err: e.message }; }
  PAI.settingsBusy = false;
  if (paiOnPage()) render();
}
async function paiSetHabit(key, value) {
  try { PAI.settings = await paiFetch(PAI_API + '/settings', { method: 'PATCH', body: JSON.stringify({ mine: { [key]: value } }) }); toast('下一則起照這個習慣回答'); }
  catch (e) { toast(esc(e.message)); }
  render();
}
function paiHabitsForm() {
  const st = PAI.settings;
  if (!st) return '<div class="ja-empty-l">讀取中…</div>';
  if (st.err) return `<div class="sg-warn">${esc(st.err)}</div>`;
  const mine = (st.habits && st.habits.mine) || {};
  return ((st.habits && st.habits.fields) || []).map(f => `<div class="pai-habit" data-pai-habit="${esc(f.key)}"><span class="aw-rl">${esc(f.label)}</span><span class="aw-seg">${f.options.map(o => `<button type="button" class="${(mine[f.key] || '') === o.v ? 'on' : ''}" aria-pressed="${(mine[f.key] || '') === o.v}" title="${esc(o.effect)}" ${bind('click', () => paiSetHabit(f.key, o.v))}>${esc(o.l)}</button>`).join('')}</span></div>`).join('');
}
async function paiLoadMemories() {
  try { PAI.memories = (await paiFetch(PAI_API + '/memories')).memories || []; } catch (e) { PAI.memories = []; toast(esc(e.message)); }
  if (paiOnPage()) render();
}
async function paiMemoryAct(mem, act) {
  try {
    if (act === 'delete') await paiFetch(PAI_API + '/memories?id=' + encodeURIComponent(mem.id), { method: 'DELETE' });
    else await paiFetch(PAI_API + '/memories', { method: 'PATCH', body: JSON.stringify({ id: mem.id, status: act }) });
    await paiLoadMemories();
    paiRefreshBlocked();
  } catch (e) { toast(esc(e.message)); render(); }
}
function paiTop(crumbs, seg) {
  PAI.crumb = crumbs.slice(1);
  return seg ? `<div class="aw-top"><span class="sp"></span>${seg}</div>` : '';
}
function paiAllPage() {
  const rows = (PAI.list || []).map(c => `<tr data-pai-row="${esc(c.id)}"><td class="pai-tt">${PAI.renaming === c.id
      ? `<input type="text" maxlength="80" value="${esc(c.title)}" data-pai-rename aria-label="對話名稱" ${bind('keydown', (event, el) => { if (event.isComposing || event.keyCode === 229) return; if (event.key === 'Enter') { event.preventDefault(); paiRenameDone(c.id, el.value); } if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); PAI.renaming = ''; render(); } })}>`
      : `<button type="button" class="aw-link" ${bind('click', () => paiOpen(c.id))}>${c.pinned ? svg('pin', 11) + ' ' : ''}${esc(c.title)}</button>${c.imported ? ' <span class="ssot-tag muted" title="從這個瀏覽器搬來的">搬來的</span>' : ''}`}</td>
      <td class="aw-dim">${esc(awAgo(c.lastMessageAt || c.createdAt))}</td>
      <td class="pai-acts-c"><button type="button" class="aw-link" ${bind('click', () => paiPatch(c.id, { pinned: !c.pinned }))}>${c.pinned ? '取消釘選' : '釘選'}</button><button type="button" class="aw-link" ${bind('click', () => { PAI.renaming = c.id; render(); runtime._afterRender = () => { const el = root.querySelector('[data-pai-rename]'); if (el) { el.focus(); el.select(); } }; })}>改名</button><button type="button" class="aw-link pai-del" data-pai-del ${bind('click', () => paiDelete(c.id))}>刪除</button></td></tr>`).join('');
  const del = PAI.deleted.length ? `<div class="as-sh">最近刪除 · 30 天內可以還原</div><div class="as-tbl-wrap"><table class="ssot-tbl" data-pai-deleted><tbody>${PAI.deleted.map(c => `<tr><td>${esc(c.title)}</td><td class="aw-dim">還原期限 ${esc(awMd(c.restorableUntil))}</td><td><button type="button" class="aw-link" data-pai-restore ${bind('click', () => paiPatch(c.id, { restore: true }))}>還原</button></td></tr>`).join('')}</tbody></table></div>` : '';
  return `${paiTop(['個人 AI', '所有對話'])}<div class="aw-pad" data-pai-all>
    <div class="aw-ph"><div><div class="aw-dim">只有你看得到</div><h2>所有對話 ${(PAI.list || []).length}</h2></div></div>
    <div class="as-tbl-wrap"><table class="ssot-tbl" data-pai-table><thead><tr><th>對話</th><th>最後</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="3" class="aw-dim">還沒有對話</td></tr>'}</tbody></table></div>${del}
  </div>`;
}
function paiMemoriesPage() {
  const list = PAI.memories;
  const rows = list ? list.map(m => `<tr data-pai-memrow="${esc(m.id)}"><td>${esc(m.body)}</td><td>${m.status === 'candidate' ? '<span class="ssot-tag warn">等你確認</span>' : m.status === 'disabled' ? '<span class="ssot-tag muted">停用</span>' : '<span class="ssot-tag pri">私人</span>'}</td><td class="aw-dim">${esc(m.source && m.source.label || '')}</td><td class="aw-dim">${m.useCount ? m.useCount + ' 次' : '—'}</td>
      <td class="pai-acts-c">${m.status === 'candidate' ? `<button type="button" class="aw-link" ${bind('click', () => paiMemoryAct(m, 'active'))}>記住</button><button type="button" class="aw-link" ${bind('click', () => paiMemoryAct(m, 'rejected'))}>不要</button>` : m.status === 'disabled' ? `<button type="button" class="aw-link" ${bind('click', () => paiMemoryAct(m, 'active'))}>啟用</button>` : `<button type="button" class="aw-link" ${bind('click', () => paiMemoryAct(m, 'disabled'))}>停用</button>`}<button type="button" class="aw-link pai-del" ${bind('click', () => paiMemoryAct(m, 'delete'))}>刪除</button></td></tr>`).join('') : '';
  return `${paiTop(['個人 AI', '設定', '我的記憶'])}<div class="aw-pad" data-pai-memories>
    <div class="aw-ph"><div><div class="aw-dim">只有「私人」一種 · 公司 AI 讀不到</div><h2>我的記憶 ${list ? list.filter(m => m.status === 'active').length : '…'}</h2></div></div>
    ${list ? `<div class="as-tbl-wrap"><table class="ssot-tbl"><thead><tr><th>記憶</th><th>狀態</th><th>學自</th><th>用過</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="aw-dim">還沒有記憶。答案下方按「記住這件事」就會記在這裡。</td></tr>'}</tbody></table></div>` : '<div class="ja-empty-l">讀取中…</div>'}
  </div>`;
}
function paiHabitsPage() {
  return `${paiTop(['個人 AI', '設定', '我的習慣'])}<div class="aw-pad" data-pai-habits-page><div class="aw-ph"><div><div class="aw-dim">只套用在個人 AI</div><h2>我的習慣</h2></div></div>${paiHabitsForm()}</div>`;
}
function paiUsagePage() {
  const st = PAI.settings;
  const u = st && st.usage;
  const body = !st ? '<div class="ja-empty-l">讀取中…</div>' : st.err ? `<div class="sg-warn">${esc(st.err)}</div>` : `<div class="as-ms" data-pai-usage>
      <div class="as-m"><span class="as-ml">你本月</span><b>${esc(asUsd2(u.spentUsd))} / ${esc(asUsd(u.capUsd))}</b>${asBar(u.capUsd ? Math.round(u.spentUsd / u.capUsd * 100) : 0, !!u.blocked)}</div>
      <div class="as-m"><span class="as-ml">本月問了</span><b>${Number(u.runs) || 0} 次</b></div>
      <div class="as-m"><span class="as-ml">每分鐘最多</span><b>${Number(u.perMinute) || 0} 次</b></div>
    </div>${u.blocked ? `<div class="sg-warn">${svg('warn', 12)} ${esc(u.blocked)}</div>` : ''}<div class="aw-lock as-foot">${svg('lock', 12)} 個人 AI 的額度每人一份，用完只停你自己的，不算進公司 AI 的預算。</div>`;
  return `${paiTop(['個人 AI', '設定', '我的用量'])}<div class="aw-pad" data-pai-usage-page><div class="aw-ph"><div><div class="aw-dim">台灣時間 · 每月 1 號重新開始</div><h2>我的用量</h2></div></div>${body}</div>`;
}

/* ---------- 對話頁 ---------- */

function paiChatPage() {
  const c = PAI.active ? paiConv(PAI.active) : null;
  const title = c ? c.title : '新對話';
  const head = `<div class="ja-head aw-head pai-head">
      <button class="btn sm ja-mob" aria-label="對話清單" ${bind('click', () => { PAI.drawer = !PAI.drawer; PAI.sheet = false; render(); })}>${svg('chevronLeft', 12)}</button>
      <b title="${esc(title)}">${esc(title)}</b>
      <span class="ssot-tag pri pai-hide-m">聊天</span><span class="ssot-tag info pai-hide-m">個人 AI</span><span class="ssot-tag muted pai-only" data-pai-only title="讀得到：你的私人日誌、私人物件、個人空間的檔案與連結。讀不到：團隊日誌、專案、金流、別人的任何東西。公司 AI 也讀不到這裡。">只有你看得到</span>
      <span class="sp"></span>
      ${PAI.model ? `<span class="as-cap ro pai-hide-m" title="個人 AI 用的模型">${svg('sparkles', 12)} ${esc(String(PAI.model.label || '').replace(/^Claude\s+/, ''))}</span>` : ''}
      ${c ? `<span class="pai-morewrap"><button type="button" class="btn sm pai-more-b" aria-label="更多" aria-expanded="${!!PAI.more}" data-pai-more ${bind('click', () => { PAI.more = !PAI.more; render(); })}>${svg('moreH', 14)}</button>${PAI.more ? `<span class="pai-more" role="menu"><button type="button" role="menuitem" ${bind('click', () => { PAI.more = false; PAI.page = 'all'; PAI.renaming = c.id; render(); runtime._afterRender = () => { const el = root.querySelector('[data-pai-rename]'); if (el) { el.focus(); el.select(); } }; })}>${svg('pen', 12)} 改名</button><button type="button" role="menuitem" class="pai-del" data-pai-del-cur ${bind('click', () => { PAI.more = false; paiDelete(c.id); })}>${svg('trash', 12)} 刪除（30 天內可以還原）</button></span>` : ''}</span>` : ''}
      <button class="btn sm ja-mob pai-brain" aria-label="記憶、技能與習慣" ${bind('click', () => { PAI.sheet = !PAI.sheet; PAI.drawer = false; PAI.more = false; render(); })}>${svg('brain', 14)}</button>
    </div>`;
  if (!runtime._afterRender) runtime._afterRender = () => { const t = root.querySelector('#paiThread'); if (t) t.scrollTop = t.scrollHeight; };
  return `<section class="ja-main aw-main pai-main">${paiTop(['個人 AI', title], awSeg([['chat', '聊天']], 'chat', () => {}, '模式'))}${head}
      <div class="ja-thread" id="paiThread" role="log" aria-label="和個人 AI 的對話">${paiThreadHtml()}</div>
      ${paiComposer()}
    </section>`;
}

function paiView() {
  if (!OP_LIVE) return panel('個人 AI', '', `<div class="note">${svg('lock', 12)} 這個環境是預覽模式，個人 AI 沒有接上。</div>`);
  if (PAI.list === null) paiLoadList();
  const page = PAI.page;
  const main = page === 'all' ? `<section class="ja-main aw-main">${paiAllPage()}</section>`
    : page === 'memories' ? `<section class="ja-main aw-main">${paiMemoriesPage()}</section>`
    : page === 'habits' ? `<section class="ja-main aw-main">${paiHabitsPage()}</section>`
    : page === 'usage' ? `<section class="ja-main aw-main">${paiUsagePage()}</section>`
    : paiChatPage();
  const chat = page === 'chat';
  return `<div class="ja aw pai ${chat ? '' : 'aw-p2'} ${PAI.drawer ? 'drawer' : ''} ${PAI.sheet ? 'sheet' : ''}">${paiTree()}${main}${chat ? paiSide() : ''}</div>`;
}

VIEWS.pai = () => {
  // 重新整理後落在圓展空間：個人 AI 只屬於個人空間
  if (space !== 'personal') { S.wb = 'journal'; S.tab = 0; return VIEWS.journal(0); }
  return paiView();
};

/* ---------- 側欄與 ⌘K：只在個人空間 ---------- */
const paiBaseRenderRail = renderRail;
renderRail = function () {
  paiBaseRenderRail();
  const rail = root.querySelector('#rail');
  if (!rail) return;
  if (space === 'team') {
    rail.querySelectorAll('.rail-i').forEach(b => { if (b.querySelector('em')?.textContent.trim() === '個人 AI') b.remove(); });
    return;
  }
  const first = rail.querySelector('.rail-i');
  if (!first || rail.querySelector('.pai-rail')) return;
  if (S.wb === 'pai') first.classList.remove('on');
  first.insertAdjacentHTML('afterend', `<button type="button" class="rail-i pai-rail ${S.wb === 'pai' ? 'on' : ''}" onclick="nav('pai',0)">${svg('bot')}<em>個人 AI</em></button>`);
};
const paiBaseCmdk = buildCmdk;
buildCmdk = function () {
  const items = paiBaseCmdk();
  if (space !== 'personal') return items.filter(x => x.t !== '個人 AI');
  return [items[0], { g: '個人空間', t: '個人 AI', s: '只有你看得到', run: () => nav('pai', 0) }, ...items.slice(1)];
};

/* ---------- 日誌右側的「個人 AI」分頁（journal-shell 的 jsPaiPane，D 線檔案；這裡只換掉函式，不改那個檔） ----------
   原本寫「對話只存在這個瀏覽器 · 最多 80 則」；第 35 輪改存伺服器後換成實話，並給「在個人 AI 開啟完整對話」。
   函式宣告會提升，journal-shell 的那一份在這裡已經是同一個名字；這裡重新指定，之後的檔案不會再蓋回去。 */
jsPaiPane = function () {
  if (!OP_LIVE) return `<div class="js-src">個人 AI · 只讀你的私人資料</div><div class="ssot-empty">${svg('lock', 12)} 這個環境是預覽模式，個人 AI 沒有接上。</div>`;
  const c = PAI.active ? paiConv(PAI.active) : null;
  return `<div class="js-src">個人 AI · 只讀你的私人資料</div>
    <div class="ja-thread js-pai-thread" id="paiThread" role="log" aria-label="和個人 AI 的對話">${paiThreadHtml()}</div>
    <div class="js-pai-meta"><span>存在伺服器 · 只有你看得到${c ? ' · ' + esc(c.title) : ''}</span><button type="button" class="jd-link" data-pai-full ${bind('click', () => { saveJournalDraft(); nav('pai', 0); })}>在個人 AI 開啟完整對話</button></div>
    ${paiComposer()}`;
};

/* 麵包屑（外殼 global-shell 的 gsCrumbParts，D 線檔案；這裡只包一層）：個人空間 › 個人 AI › 對話名稱／設定頁 */
if (typeof gsCrumbParts === 'function') {
  const paiBaseCrumbParts = gsCrumbParts;
  gsCrumbParts = function () {
    const parts = paiBaseCrumbParts();
    if (space !== 'team' && S.wb === 'pai' && OP_LIVE && Array.isArray(PAI.crumb) && PAI.crumb.length) return [...parts, ...PAI.crumb.map(x => String(x || '')).filter(Boolean)];
    return parts;
  };
}
