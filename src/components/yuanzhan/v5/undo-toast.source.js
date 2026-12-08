/* ==================================================================
   Toast 與復原（新版介面第 25 輪 · docx G-15 · Owner #56）

   - 提示改成中間面板下方置中的單則：寫「做了什麼」，有復原時附「復原」與 5 秒倒數圈；
     被改的列同時淡淡標亮。舊的 toast(msg, undo) 介面不變（各模組照舊呼叫）。
   - 點倒數圈：「剛剛做的事」最近 5 筆。可以復原的有「復原」，超過 10 分鐘寫「已過期」，
     伺服器說不行的寫「不能復原」（hover 看原因）。按較早那一筆的「復原」＝從最新一筆依序復原到它。
   - ⌘Z：游標在輸入框或日誌畫布時是編輯器自己的復原；其他地方是全站復原（最新一筆）。
   - 全站復原在資料庫模式下送一筆帶 undoOf 的命令，伺服器再檢查一次：只自己的、10 分鐘內、依序、
     沒被別人改過、只復原一次（operating-undo.service）。被擋下時那幾列換回伺服器上的值，原因在存檔膠囊（G-13）
     與這個浮層裡，不另跳 toast。
   - 錯誤與權限不走這個提示的「復原」：沒有 undo 的提示照舊顯示一則，不進「剛剛做的事」。
   ================================================================== */

I.rotateCcw ??= '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>';

const GU_WINDOW_MS = 10 * 60 * 1000;
const GU_MAX = 5;
const GU_SECONDS = 5;
const GU = { list: [], pending: null, busy: false, status: {}, statusAt: 0, timer: 0, toastEl: null, seq: 0 };
const guAutosave = c => c && c.ent === '日誌' && c.label === '自動保存';
const guText = html => String(html || '').replace(/<span[^>]*>\s*·\s*連動[^<]*<\/span>/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const guLive = () => typeof OP_LIVE !== 'undefined' && !!OP_LIVE;

/* commit() 是唯一的寫入入口：記下這次 commit 排進佇列的那一筆命令，toast 時才知道「復原」對到哪一筆。 */
const guBaseCommit = commit;
commit = function (op, ent, label, apply, undoFn) {
  const outer = GU.pending;
  GU.pending = { op, ent, label, q0: typeof OP_QUEUE !== 'undefined' ? OP_QUEUE.slice() : [] };
  // 議題串留言（原型的 sendMsg：commit('create', '訊息', …) 往 DB.threads[].msgs 推一則）：記下之前的則數，見 guAppendOnly
  if (ent === '訊息' && op === 'create') GU.pending.msgs0 = guThreadMsgCount();
  try {
    return guBaseCommit(op, ent, label, apply, undoFn);
  } finally {
    GU.pending = outer;
  }
};
function guNewCommand(p) {
  if (!p || typeof OP_QUEUE === 'undefined') return null;
  const added = OP_QUEUE.filter(c => !p.q0.includes(c) && !guAutosave(c));
  return added.length ? added[added.length - 1] : null;
}

/* ------------------------------------------------------------------ */
/* 單則提示                                                             */
/* ------------------------------------------------------------------ */
const guBaseToast = toast;
toast = function (msg, undo) {
  const box = $('#toasts');
  const before = box ? box.lastElementChild : null;
  let entry = null;
  if (undo && GU.pending) entry = guRegister(msg, undo, GU.pending);
  const out = guBaseToast(msg, undo);
  const el = box ? box.lastElementChild : null;
  if (!el || el === before) return out;
  // 一次一則：新的出現，舊的收掉。
  [...box.children].forEach(c => { if (c !== el) c.remove(); });
  guDecorate(el, entry, !!undo);
  if (entry && entry.blocked) guNoUndo(el, entry);
  return out;
};
const GU_APPEND_ONLY = '留言送出後不能收回；要更正請再補一則。';
/** 議題串的留言總則數（只在「訊息」新增時算一次前後）。 */
function guThreadMsgCount() {
  let n = 0;
  for (const t of (typeof DB !== 'undefined' && DB.threads) || []) n += Array.isArray(t && t.msgs) ? t.msgs.length : 0;
  return n;
}
/** 在 commit 的 apply() 裡呼叫：這一筆是只能新增的留言（議題討論），不提供復原。 */
function guAppendOnly(reason) {
  if (GU.pending) GU.pending.appendOnly = reason || GU_APPEND_ONLY;
}
/** 這一筆不能復原：提示上不放「復原」，寫一句原因（倒數圈照留，點開看得到「剛剛做的事」）。 */
function guNoUndo(el, entry) {
  const b = el.querySelector('button.undo');
  if (b) b.remove();
  if (!el.querySelector('.gu-note')) {
    const note = doc.createElement('span');
    note.className = 'gu-note';
    note.textContent = entry.appendOnly ? '送出後不能收回' : '不能一鍵復原';
    const ring = el.querySelector('.gu-ring');
    el.insertBefore(note, ring || null);
  }
}

/* ------------------------------------------------------------------ */
/* 被伺服器拒絕：剛才那則成功提示原地改成拒絕原因（第 26 輪補缺 26a）       */
/* ------------------------------------------------------------------ */
/* 提示是在送出前就出現的（樂觀）。伺服器擋下那一筆時（權限、月結…），不能留著「已新增…復原」、
   另外在存檔膠囊寫「沒存進去」——兩則互相矛盾。同一個提示位置換成拒絕原因；那則提示已經收掉的話，
   在同一個位置出一則。那一筆標成不能復原（伺服器上本來就沒有它）。 */
function guShowRejected() {
  if (typeof GS === 'undefined' || !GS.rejected || !GS.rejected.length) return;
  for (const e of GU.list) {
    if (!e.cmd || e.rejShown || e.undoCmd) continue;
    const r = GS.rejected.find(x => x.ref === e.cmd.clientRef);
    if (!r) continue;
    e.rejShown = true;
    e.blocked = '伺服器沒有接受：' + (r.reason || '沒有權限');
    const text = (r.rolledBack ? '沒存進去：' : '暫時沒存進去：') + esc(r.reason || '伺服器沒有接受') + (r.rolledBack ? '　已換回伺服器上的值。' : '　稍後自動重送。');
    const box = $('#toasts');
    if (!box) continue;
    const old = box.querySelector('[data-gu-entry="' + e.id + '"]');
    const el = doc.createElement('div');
    el.className = 'toast gu-toast gu-bad';
    el.setAttribute('role', 'alert');
    el.dataset.guRejected = e.cmd.clientRef;
    el.innerHTML = `<span class="gu-ok" aria-hidden="true">${svg('warn', 14)}</span><span>${text}</span>`;
    // 成功提示還在：原地換掉（同一個位置）；已經收掉：同一個提示位置出一則（一次一則）。
    if (old) old.replaceWith(el);
    else box.appendChild(el);
    [...box.children].forEach(c => { if (c !== el) c.remove(); });
    guPlaceBox();
    setTimeout(() => {
      el.style.transition = 'opacity .3s';
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 320);
    }, 6000);
  }
}
function guRegister(msg, undoFn, p) {
  const cmd = guLive() ? guNewCommand(p) : null;
  const entry = { id: ++GU.seq, at: Date.now(), text: guText(msg), op: p.op, ent: p.ent, label: p.label, undoFn, cmd, undone: false, blocked: '' };
  // 只能新增的留言（第 26 輪補缺 26a）：伺服器的議題串與議題討論只能新增（安全線 H2 · Owner #80），
  // 復原送出去之後訊息仍留在伺服器、畫面卻以為已撤回。這類不提供復原，原因寫在提示與「剛剛做的事」裡。
  if (p.appendOnly || (typeof p.msgs0 === 'number' && guThreadMsgCount() > p.msgs0)) {
    entry.appendOnly = true;
    entry.blocked = typeof p.appendOnly === 'string' ? p.appendOnly : GU_APPEND_ONLY;
  }
  // 超量時一次變更會被存檔管線切成好幾批（第 26 輪補缺 26a · V09）：伺服器的復原一次只認一筆，不提供一鍵復原。
  if (guLive() && typeof OP_QUEUE !== 'undefined') {
    const parts = OP_QUEUE.filter(c => !p.q0.includes(c) && !guAutosave(c)).length;
    if (parts > 1 && !entry.blocked) entry.blocked = '這次變更較大、分成 ' + parts + ' 批保存，不能一鍵復原。';
  }
  GU.list.unshift(entry);
  if (GU.list.length > GU_MAX) GU.list.length = GU_MAX;
  return entry;
}
function guPlaceBox() {
  const box = $('#toasts');
  if (!box) return;
  const main = root.querySelector('.main');
  const vw = (doc.defaultView && doc.defaultView.innerWidth) || 1440;
  if (main && vw > 760) {
    const r = main.getBoundingClientRect();
    box.style.left = Math.round(r.left + r.width / 2) + 'px';
  } else box.style.left = '50%';
}
function guDecorate(el, entry, hasUndo) {
  guPlaceBox();
  el.classList.add('gu-toast');
  // 26i fix3：手機上一行放不下會截斷，整句放在 title（看得到全文）
  if (!el.title) el.title = (el.textContent || '').replace(/\s+/g, ' ').trim();
  if (!el.querySelector('.gu-ok')) el.insertAdjacentHTML('afterbegin', `<span class="gu-ok" aria-hidden="true">${svg('check', 14)}</span>`);
  el.setAttribute('role', 'status');
  if (!hasUndo) return;
  const b = el.querySelector('button.undo');
  if (b && entry) b.onclick = () => guUndo(entry);
  if (!entry) return;
  el.dataset.guEntry = String(entry.id);
  const ring = doc.createElement('button');
  ring.type = 'button';
  ring.className = 'gu-ring';
  ring.setAttribute('aria-label', '剛剛做的事');
  ring.setAttribute('aria-haspopup', 'dialog');
  ring.dataset.guRing = '';
  ring.innerHTML = `<span>${GU_SECONDS}</span>`;
  ring.onclick = e => { e.stopPropagation(); guOpenPop(ring); };
  el.appendChild(ring);
  guFlash(entry);
  // 倒數：圈從滿到空，數字 5 → 1。
  const start = Date.now();
  const tick = () => {
    if (!ring.isConnected) return;
    const left = Math.max(0, GU_SECONDS * 1000 - (Date.now() - start));
    ring.style.setProperty('--gu-p', String(Math.round((left / (GU_SECONDS * 1000)) * 100)));
    ring.firstElementChild.textContent = String(Math.max(1, Math.ceil(left / 1000)));
    if (left > 0) setTimeout(tick, 200);
  };
  tick();
}
/* 被改的列淡淡標亮（表格列、卡片：data-ssot-key／data-id）。 */
function guFlash(entry) {
  const ids = new Set(((entry.cmd && entry.cmd.changes) || []).map(c => c.id));
  if (!ids.size || typeof gsRowEl !== 'function') return;
  ids.forEach(id => {
    const row = gsRowEl(id);
    if (!row) return;
    row.classList.add('gu-flash');
    setTimeout(() => row.classList.remove('gu-flash'), 1600);
  });
}

/* ------------------------------------------------------------------ */
/* 剛剛做的事                                                           */
/* ------------------------------------------------------------------ */
function guState(e) {
  if (e.undone) return 'undone';
  if (e.blocked) return 'blocked';
  if (Date.now() - e.at > GU_WINDOW_MS) return 'expired';
  const s = e.cmd && GU.status[e.cmd.clientRef];
  // 「要先復原比它新的」不是不能復原：按它就從最新一筆依序復原到它（#56）。
  if (s && s.status !== 'ok' && s.status !== 'not_latest') return s.status === 'expired' ? 'expired' : s.status === 'already_undone' ? 'undone' : 'blocked';
  return 'ok';
}
function guReason(e) {
  if (e.blocked) return e.blocked;
  const s = e.cmd && GU.status[e.cmd.clientRef];
  return (s && s.message) || '';
}
/** 依序：從最新一筆往回，遇到第一筆不能復原的，它與更早的都不能復原。 */
function guRows() {
  let stop = false;
  return GU.list.map(e => {
    let st = guState(e);
    if (st === 'undone') return { e, st };
    if (stop && st === 'ok') st = 'behind';
    if (st !== 'ok') stop = true;
    return { e, st };
  });
}
function guPopHtml() {
  const rows = guRows();
  const body = rows.length
    ? rows.map(({ e, st }) => {
        const right = st === 'ok' ? `<button type="button" class="gu-do" data-gu-undo="${e.id}">復原</button>`
          : st === 'undone' ? '<span class="gu-dim">已復原</span>'
          : st === 'expired' ? '<span class="gu-dim">已過期</span>'
          : st === 'behind' ? '<span class="gu-dim" title="要先復原比它新的那一筆">不能復原</span>'
          : `<span class="gu-dim" title="${esc(guReason(e) || '不能復原')}">不能復原</span>`;
        return `<div class="gu-r${st === 'ok' ? '' : ' off'}" data-gu-row="${e.id}" data-gu-state="${st}"><span class="gu-t">${esc(e.text)}</span>${right}</div>`;
      }).join('')
    : '<div class="gu-r off"><span class="gu-t">還沒有可以復原的事</span></div>';
  const err = rows.find(r => r.st === 'blocked');
  return `<div class="gu-ph">剛剛做的事 · 可以一筆一筆復原</div>${body}${err && guReason(err.e) ? `<div class="gu-why" role="note">${esc(guReason(err.e))}</div>` : ''}<div class="gu-pf">⌘Z 復原上一步 · 編輯器裡 ⌘⇧Z 重做</div>`;
}
function guOpenPop(anchor) {
  // 已經開著（例如再按一次 ⌘Z）：重畫內容，不要開關切換成關掉。
  if (typeof GS !== 'undefined' && GS.pop === 'undo' && root.querySelector('.gs-pop.gu-pop')) {
    guRepaintPop();
    guRefreshStatus().then(changed => { if (changed) guRepaintPop(); });
    return;
  }
  // 記錄說開著、畫面上卻沒有（被別的重畫拿掉）：先收掉，免得 gsOpenPop 當成「再按一次＝關掉」。
  if (typeof GS !== 'undefined' && GS.pop === 'undo' && typeof gsClosePop === 'function') gsClosePop();
  const el = typeof gsOpenPop === 'function' ? gsOpenPop('undo', anchor, guPopHtml(), 'up', 'gu-pop') : null;
  if (!el) return;
  guWirePop(el);
  // 置中在提示上方
  const r = anchor.closest('.toast') ? anchor.closest('.toast').getBoundingClientRect() : anchor.getBoundingClientRect();
  const vw = (doc.defaultView && doc.defaultView.innerWidth) || 1440;
  const w = el.offsetWidth || 360;
  el.style.left = Math.round(Math.max(8, Math.min(vw - w - 8, r.left + r.width / 2 - w / 2))) + 'px';
  guRefreshStatus().then(changed => { if (changed) guRepaintPop(); });
}
function guWirePop(el) {
  el.querySelectorAll('[data-gu-undo]').forEach(b => b.addEventListener('click', () => {
    const e = GU.list.find(x => String(x.id) === b.dataset.guUndo);
    if (e) guUndo(e);
  }));
}
function guRepaintPop() {
  const el = root.querySelector('.gs-pop.gu-pop');
  if (!el) return;
  el.innerHTML = guPopHtml();
  guWirePop(el);
}
/** 問伺服器：最近幾筆還能不能復原（只是讓畫面寫得出原因，送出復原時伺服器會再檢查一次）。 */
async function guRefreshStatus() {
  if (!guLive()) return false;
  const refs = GU.list.filter(e => e.cmd && !e.undone && !OP_QUEUE.includes(e.cmd)).map(e => e.cmd.clientRef).slice(0, GU_MAX);
  if (!refs.length) return false;
  try {
    const res = await fetch('/api/company/operating/undo?refs=' + encodeURIComponent(refs.join(',')), { signal: typeof opSignal === 'function' ? opSignal() : undefined });
    if (!res.ok) return false;
    const payload = await res.json();
    for (const it of payload.items || []) GU.status[it.ref] = { status: it.status, message: it.message || '' };
    GU.statusAt = Date.now();
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* 復原                                                                 */
/* ------------------------------------------------------------------ */
const GU_INVERSE = { create: 'delete', delete: 'create', update: 'update' };
async function guUndo(target, fromKey) {
  if (GU.busy) { if (fromKey) GU.again = (GU.again || 0) + 1; return; }
  const idx = GU.list.indexOf(target);
  if (idx < 0) return;
  // 依序：比它新、還沒復原的先復原（#56）。資料庫模式一筆一筆送：送出 → 等伺服器收下 → 確認這一筆真的復原了，
  // 才輪到下一筆；任何一筆被擋下就停在那裡，原因寫在「剛剛做的事」。
  const chain = GU.list.slice(0, idx + 1).filter(e => !e.undone);
  GU.busy = true;
  let done = 0;
  try {
    for (const e of chain) {
      if (!(await guUndoOne(e))) break;
      done++;
    }
  } finally {
    GU.busy = false;
  }
  if (done) {
    render();
    if (typeof paintFlowBadge === 'function') paintFlowBadge();
    const last = chain[done - 1];
    guBaseToast(done > 1 ? `已復原 ${done} 筆：<b>${esc(last.text)}</b>` : `已復原：<b>${esc(last.text)}</b>`);
    const box = $('#toasts');
    if (box && box.lastElementChild) { [...box.children].forEach(c => { if (c !== box.lastElementChild) c.remove(); }); guDecorate(box.lastElementChild, null, false); }
  }
  guRepaintPop();
  // 復原進行中又按了 ⌘Z：接著復原下一筆（不開清單）。
  if (GU.again) { GU.again -= 1; if (done) guUndoLatest(); else GU.again = 0; }
}
/** 問伺服器這一筆現在的狀態（已復原？能復原？為什麼不能）。 */
async function guAsk(e) {
  try {
    const res = await fetch('/api/company/operating/undo?refs=' + encodeURIComponent(e.cmd.clientRef), { signal: typeof opSignal === 'function' ? opSignal() : undefined });
    if (!res.ok) return null;
    const payload = await res.json();
    const it = (payload.items || [])[0];
    if (it) GU.status[it.ref] = { status: it.status, message: it.message || '' };
    return it || null;
  } catch {
    return null;
  }
}
/** 等這一筆命令送出去（離開佇列、沒有正在送的批次）。 */
async function guWaitSent(cmd, ms) {
  const until = Date.now() + (ms || 20000);
  if (typeof opFlush === 'function') opFlush();
  while (Date.now() < until) {
    if (!OP_QUEUE.includes(cmd) && !OP_SENDING) return true;
    await new Promise(r => setTimeout(r, 120));
    if (OP_QUEUE.includes(cmd) && !OP_SENDING && typeof opFlush === 'function') opFlush();
  }
  return false;
}
async function guUndoOne(e) {
  if (e.undone) return true;
  if (Date.now() - e.at > GU_WINDOW_MS) { e.blocked = '超過 10 分鐘，不能復原了。'; return false; }
  if (e.blocked) return false;
  if (!(guLive() && e.cmd)) {
    e.undoFn();
    e.undone = true;
    return true;
  }
  // 原本那一筆還沒送出：先等它送到伺服器，才問得到。
  if (OP_QUEUE.includes(e.cmd) && !(await guWaitSent(e.cmd))) { e.blocked = '還在保存，稍後再試。'; return false; }
  const s = await guAsk(e);
  if (!s) { e.blocked = '連不上伺服器，稍後再試。'; return false; }
  if (s.status === 'already_undone') { e.undone = true; return true; }
  if (s.status !== 'ok') { e.blocked = s.message || '不能復原。'; return false; }
  // 還沒排進佇列的打字先收成一筆自動保存，復原那一筆只帶這次要還原的列。
  if (typeof opCapture === 'function') opCapture();
  e.undoFn();
  const n0 = OP_QUEUE.length;
  // 復原是明確的批次操作（例如復原一次貼上的多列）：不套用「比對出大量刪除」的攔截（第 26 輪補缺 26a 修正 1）；
  // 伺服器另以 undoOf 守門（只碰原本那一筆的列、本人、10 分鐘內）。
  opEnqueue(GU_INVERSE[e.op] || 'update', e.ent, '復原：' + e.label, OP_BASELINE, undefined, { flush: false, bulk: true });
  const cmd = OP_QUEUE.slice(n0).filter(c => !guAutosave(c)).pop();
  if (!cmd) { e.undone = true; return true; } // 沒有要送的列（原本那一筆沒有落到伺服器的內容）
  cmd.undoOf = e.cmd.clientRef;
  e.undoCmd = cmd;
  render();
  if (!(await guWaitSent(cmd))) { e.blocked = '復原還在保存，稍後再看。'; return false; }
  // 伺服器收下了沒：被擋下的那幾列已由存檔管線換回伺服器上的值。
  const v = await guAsk(e);
  e.undoCmd = null;
  if (v && v.status === 'already_undone') { e.undone = true; return true; }
  e.undone = false;
  e.blocked = (v && v.status !== 'ok' && v.message) || (typeof OP_STATUS_NOTE === 'string' && OP_STATUS_NOTE && OP_STATUS === 'error' ? OP_STATUS_NOTE.replace(/\s*已還原成伺服器上的內容。?$/, '') : '伺服器沒有接受這次復原。');
  return false;
}
/* 伺服器擋下復原：那幾列已由存檔管線換回伺服器上的值；這裡把那一筆標回「不能復原」並寫原因。 */
function guSyncRejected() {
  if (typeof GS === 'undefined' || !GS.rejected) return;
  for (const e of GU.list) {
    if (!e.undoCmd) continue;
    const r = GS.rejected.find(x => x.ref === e.undoCmd.clientRef);
    if (r) { e.undone = false; e.blocked = r.reason || '伺服器沒有接受這次復原。'; e.undoCmd = null; }
  }
}
/* 存檔管線把被拒的原因寫在狀態（opSetStatus('error', 第一筆被拒的原因)）。送出去的復原不在佇列裡了、
   而原因是復原的守門（伺服器的訊息都提到「復原」）→ 那一筆標回「不能復原」。 */
if (typeof opSetStatus === 'function') {
  const guBaseSetStatus = opSetStatus;
  opSetStatus = function (status, note) {
    // 送完、沒有錯：已經送出的復原都被伺服器收下了，不再追蹤。
    if (status !== 'error') for (const e of GU.list) if (e.undoCmd && !OP_QUEUE.includes(e.undoCmd) && !OP_SENDING) e.undoCmd = null;
    return guBaseSetStatus(status, note);
  };
}
if (typeof gsPaintSave === 'function') {
  const guBasePaintSave = gsPaintSave;
  gsPaintSave = function () { guSyncRejected(); guShowRejected(); return guBasePaintSave(); };
}

function guUndoLatest() {
  if (GU.busy) { GU.again = (GU.again || 0) + 1; return; }
  const first = guRows().find(r => r.st !== 'undone');
  if (!first) return guBaseToast('沒有可以復原的事');
  if (first.st === 'ok') return guUndo(first.e, true);
  // 不能復原：把原因放在「剛剛做的事」裡，不另跳錯誤提示。
  const anchor = root.querySelector('#toasts .gu-ring') || root.querySelector('#toasts') || root.querySelector('.main');
  if (anchor) guOpenPop(anchor);
}

/* ⌘Z：輸入框、日誌畫布裡是編輯器的復原；其他地方是全站復原。
   監聽掛在 document 的捕捉階段：復原後表格重畫、焦點掉回 body，掛在 shadow root 上的監聽收不到下一次 ⌘Z。
   真正的目標從 composedPath() 取（事件穿出 shadow root 後 target 會被改成 host）。 */
function guKey(e) {
  if (!active || e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
  if (!(e.metaKey || e.ctrlKey) || e.altKey || String(e.key).toLowerCase() !== 'z') return;
  const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
  const t = path[0] || e.target;
  const inside = path.includes(root);
  // 焦點不在工作台裡、也不在頁面本身（body／html）：不是我們的事（例如別的嵌入元件）。
  if (!inside && t !== doc.body && t !== doc.documentElement && t !== doc) return;
  const editing = (typeof gsTyping === 'function' ? gsTyping(t) : /^(INPUT|TEXTAREA|SELECT)$/.test((t && t.tagName) || '')) || !!(t && t.closest && t.closest('[contenteditable], .doc, #doc, .eb'));
  if (editing) {
    // 日誌畫布上但焦點不在某一行：仍交給日誌編輯器的復原。
    if (!e.shiftKey && S.wb === 'journal' && t.closest && t.closest('.doc, #doc') && !t.closest('.eb-tx') && typeof undo === 'function') { e.preventDefault(); undo(); }
    return;
  }
  if (root.querySelector('#modalWrap.on, #cmdkWrap.on, #formModalWrap.on')) return;
  if (e.shiftKey) return; // 全站沒有重做；編輯器裡的 ⌘⇧Z 照舊
  e.preventDefault();
  guUndoLatest();
}
doc.addEventListener('keydown', guKey, { capture: true, signal: controller.signal });

/* 換人看（共用帳號切視角）時，剛剛做的事不跟著帶過去。 */
if (typeof switchUser === 'function') {
  const guBaseSwitchUser = switchUser;
  switchUser = function (...a) { GU.list = []; GU.status = {}; return guBaseSwitchUser(...a); };
}
if (typeof doc !== 'undefined' && doc.defaultView) doc.defaultView.addEventListener('resize', () => guPlaceBox(), { signal: controller.signal });
