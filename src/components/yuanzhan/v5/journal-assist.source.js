/* ==================================================================
   日誌的右側助手：日誌 AI、收工、選取浮動列（新版介面第 8 輪 · docx J-13、J-14）

   J-13 日誌 AI：問 AI 不離開日誌。右側「AI」分頁（日誌助理）：頂端「讀得到什麼」與「釘了 3 行 · 宇星 9/12 L4–L6」，
        答案帶引用膠囊（點了捲到那一行）、提案卡要人按「建立任務」才寫，另有「不要」；
        「存進今天的日誌」存成標明是 AI 回答的引言行。走的是原本的 AI 路徑與權限
        （/api/company/operating/ai，伺服器驗證引用、照席位過濾資料、金流對話一律不能分享）；
        這裡不開新的模型呼叫，也不顯示分享。模型、附件以外的完整功能「在 AI 模組開啟」。
        選取多行浮出一列：問 AI、留言、複製、轉成待辦、標議題、更多（剪下、刪除），標出選了幾行。
        個人空間沒有公司 AI：問 AI 改成問個人 AI（J-15）。
   J-14 收工：右側「今天」在收工前 30 分鐘（預設 17:30）起換成「收工」分頁；⌘K「我收工了」、膠囊也會叫出來。
        資料與規則和訊號 › 收工檢查是同一份（rqBlockers、今日議題、議題物件、rqConfirmClose）：
        逾期擋住收工（現在回覆、寫延後理由 —— 只能延一次；我問的逾期要先追蹤），今日議題沒動就延到明天，
        逾期任務不自動延（可改到期），底下預覽會帶到明天的事；確認收工有逾期時停用並寫原因。
        收工後分頁收成一行「已於 18:12 收工 · 再檢查一次」。不發任何對外訊息（LINE／Email 一律不發）。
   ================================================================== */

/* ------------------------------------------------------------------ */
/* J-14 收工                                                            */
/* ------------------------------------------------------------------ */
function jsCloseAt() {
  const s = jdRhythm().find(x => x.k === 'close' && x.on);
  return s ? s.t : '18:00';
}
/** 收工前 30 分鐘：分頁自己換成「收工」。 */
function jsCloseDue() {
  // 「收工前 30 分提醒」關掉（個人節奏，第 27 輪）：不自動換成收工分頁；按膠囊或 ⌘K 照樣叫得出來
  if (typeof jdRemindOn === 'function' && !jdRemindOn()) return false;
  const [h, m] = jsCloseAt().split(':').map(Number);
  const at = Math.max(0, h * 60 + m - 30);
  const now = jdNowHM().split(':').map(Number);
  return now[0] * 60 + now[1] >= at;
}
function jsClosed() { return DB.dayClose?.[DB.me]?.[TODAY] || ''; }
function jsCloseMode() {
  if (space !== 'team' || S.jday !== TODAY) return false;
  if (JSH.closeOpen) return true;
  return jsCloseDue() && !jsClosed();
}
function jsCloseHM() {
  const [h, m] = jsCloseAt().split(':').map(Number);
  const t = Math.max(0, h * 60 + m - 30);
  return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
}
/** 收工後：分頁收成一行。 */
function jsClosedLine() {
  const at = jsClosed();
  if (!at || S.jday !== TODAY || space !== 'team') return '';
  return `<div class="js-closed" data-js-closed>${svg('moon', 13)}<span>已於 ${esc(at)} 收工</span><button type="button" class="jd-link" ${jdKeep()} ${bind('click', () => { JSH.closeOpen = true; JD.side = 'today'; jdPaintSide(); })}>再檢查一次</button></div>`;
}
const jsDeferOpen = new Set();
function jsCloseRows() {
  const late = rqLate(), today = rqTodayOpen(), agendas = typeof agOpenToday === 'function' ? agOpenToday() : [];
  const out = [];
  for (const r of late) {
    const mine = r.to === DB.me;
    const sub = mine ? `擋住收工 · ${person(r.from)} 問你 · ${rqOver(r)}` : `你問 ${rqName(r.to)} · 逾期 ${rqOver(r)}`;
    let acts;
    if (mine) {
      acts = r.deferReason
        ? `<span class="js-ok">${svg('check', 11)} 已延後：${esc(r.deferReason)}</span><button type="button" class="btn sm pri" ${bind('click', () => rqJump(r.id, true))}>現在回覆</button>`
        : `<button type="button" class="btn sm pri" data-js-close-reply="${esc(r.id)}" ${bind('click', () => rqJump(r.id, true))}>現在回覆</button><button type="button" class="btn sm" data-js-close-defer="${esc(r.id)}" ${bind('click', () => { if (jsDeferOpen.has(r.id)) jsDeferOpen.delete(r.id); else jsDeferOpen.add(r.id); jdPaintSide(); root.querySelector('[data-rq-defer="' + CSS.escape(r.id) + '"]')?.focus(); })}>寫延後理由</button>`
          + (jsDeferOpen.has(r.id) ? `<div class="js-defer"><input data-rq-defer="${esc(r.id)}" aria-label="延後理由" placeholder="延後理由（只能延一次）" value="${esc(rqDeferDrafts.get(r.id) || '')}" ${bind('input', (event, element) => rqDeferDrafts.set(r.id, element.value))} ${bind('keydown', (event) => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); rqDefer(r.id); } })}><button type="button" class="btn sm" ${bind('click', () => rqDefer(r.id))}>延後</button></div>` : '');
    } else {
      acts = rqNudgedAfterLate(r) ? `<span class="js-ok">${svg('check', 11)} 已追蹤</span>` : `<button type="button" class="btn sm pri" data-js-close-nudge="${esc(r.id)}" ${bind('click', () => { rqNudge(r.id); jdPaintSide(); })}>${svg('bell', 12)} 追蹤</button>`;
    }
    const block = mine ? !r.deferReason : !rqNudgedAfterLate(r);
    out.push(`<div class="js-cr${block ? ' block' : ''}" data-js-close-row="late"><div class="js-cr-t"><span class="ssot-st danger">逾期</span><b>${esc(rqText(r))}</b></div><div class="js-cr-s${block ? ' bad' : ''}">${esc(sub)}</div><div class="js-cr-a">${acts}</div></div>`);
  }
  for (const t of today) {
    out.push(`<div class="js-cr" data-js-close-row="today"><div class="js-cr-t"><span class="ssot-st warn">今日議題</span><b>${esc(rqTodayText(t))}</b></div><div class="js-cr-s">沒動的話 → 延到明天（第 ${(t.deferred || 0) + 1} 次）</div>
      <div class="js-cr-a"><button type="button" class="btn sm pri" ${bind('click', () => { rqCompleteToday(t.id); jdPaintSide(); })}>${svg('check', 12)} 完成</button><button type="button" class="btn sm" ${bind('click', () => { rqDeferToday(t.id); })}>延到明天</button></div></div>`);
  }
  for (const d of agendas) {
    const st = agState(d), over = agOverdue(d), task = agIsTask(d);
    const sub = [d.author === DB.me ? '你建立' : person(d.author) + ' 建立', st.due ? jdMD(st.due) + ' 到期' : '未排期', over ? '逾期任務不自動延' : '沒動的話 → 延到明天'].join(' · ');
    out.push(`<div class="js-cr" data-js-close-row="agenda"><div class="js-cr-t"><span class="ssot-st ${task ? 'pri' : 'warn'}">${task ? '任務' : '議題'}</span><b>${esc(docObjectName(d))}${task && st.owner !== DB.me ? '（' + esc(jcShort(st.owner)) + '）' : ''}</b></div><div class="js-cr-s${over ? ' bad' : ''}">${esc(sub)}</div>
      <div class="js-cr-a"><button type="button" class="btn sm" ${bind('click', () => openDocPage(d.id))}>開啟</button>${agOwned(d) ? `<label class="btn sm js-due">改到期<input type="date" aria-label="改到期" value="${esc(st.due || '')}" ${bind('change', (event, element) => { if (element.value) agSetDue(d.id, element.value); jdPaintSide(); })}></label>` : ''}${over ? '' : `<button type="button" class="btn sm" ${bind('click', () => { agComplete(d.id); jdPaintSide(); })}>${svg('check', 12)} 完成</button>`}</div></div>`);
  }
  return { html: out.join(''), n: late.length + today.length + agendas.length, late, today, agendas };
}
function jsClosePane() {
  const { html, n, today, agendas } = jsCloseRows();
  const blockers = rqBlockers(), closed = jsClosed();
  const carry = [...today.map(t => rqTodayText(t)), ...agendas.filter(d => !agOverdue(d)).map(d => docObjectName(d)), ...(typeof stkDoingLines === 'function' ? stkDoingLines().filter(x => x.who === DB.me).map(x => '正在做：' + String(x.b.text || '').trim()) : [])];
  const reason = blockers.length ? `先處理 ${blockers.length} 件逾期` : '';
  return `<div class="js-close" data-js-close>
    <div class="js-src">${jsCloseHM()} 收工檢查${closed ? ' · 已於 ' + esc(closed) + ' 收工' : ''}</div>
    <h3 class="js-title">${n ? `收工前，還有 ${n} 件事` : '可以收工了'}</h3>
    <div class="js-note">逾期一定要先處理；今日議題沒動的會自動延到明天。</div>
    ${html || '<div class="ssot-empty">都處理完了</div>'}
    ${carry.length ? `<div class="js-sec-h">帶到明天的預覽</div><div class="js-carry">${carry.map(x => `<div>${svg('refresh', 12)}<span>${esc(x)}</span></div>`).join('')}</div>` : ''}
    <div class="js-foot js-close-f"><button type="button" class="btn sm${blockers.length ? '' : ' pri'}" data-js-confirm-close ${blockers.length ? 'disabled' : ''} ${bind('click', () => jsConfirmClose())}>${svg('moon', 12)} 確認收工</button>${reason ? `<span class="js-bad" data-js-close-why>${esc(reason)}</span>` : ''}${closed || JSH.closeOpen ? `<button type="button" class="jd-link" ${jdKeep()} ${bind('click', () => { JSH.closeOpen = false; jdPaintSide(); })}>先不要</button>` : ''}</div>
  </div>`;
}
/** 與訊號 › 收工檢查同一條路（rqConfirmClose）：今日議題延到明天、議題物件帶過去、收工時刻寫進脈絡（kind=close）。 */
function jsConfirmClose() {
  if (rqBlockers().length) return jdPaintSide();
  JSH.closeOpen = false;
  jsDeferOpen.clear();
  rqConfirmClose();
}
/* ⌘K「我收工了」、延後理由送出後：在日誌「今天」就打開右側的收工分頁，不蓋住日誌；別的地方照舊是對話框。 */
const jsBaseOpenClose = rqOpenClose;
rqOpenClose = function () {
  const here = S.wb === 'journal' && space === 'team' && !jsPhone() && (S.tab === 0 || S.tab === undefined);
  if (!here) return jsBaseOpenClose();
  if (typeof closeModal === 'function') closeModal();
  JSH.closeOpen = true;
  JD.side = 'today';
  if (S.jday !== TODAY) { saveJournalDraft(); S.jday = TODAY; jcLineOpen = ''; render(); }
  else if (root.querySelector('#jdSide')) jdPaintSide();
  else render();
};

/* ------------------------------------------------------------------ */
/* J-13 日誌 AI                                                         */
/* ------------------------------------------------------------------ */
/** 右側 AI 分頁開著的時候，答案串流與輪詢照樣只重畫對話串。 */
function jsAiOpen() {
  if (S.wb !== 'journal' || space !== 'team') return false;
  return S.tab === 0 ? JD.side === 'ai' : JSH.side === 'ai';
}
const jsBaseJaOnPage = jaOnPage;
jaOnPage = function () { return jsBaseJaOnPage() || jsAiOpen(); };
/** 打開日誌的 AI 分頁：只接續日誌助理的對話；上次停在別的助理（例如金流）就開新的，不把那段帶進日誌。 */
function jsAiPrepare() {
  const s = JA.active ? jaSession(JA.active) : null;
  if (JA.active && (!s || (s.agent || 'journal') !== 'journal')) { JA.active = null; JA.fresh = true; }
  // 沒有進行中的對話：開一個新的，不要讓清單載入時自動打開第一個（可能是金流助理的）
  if (!JA.active) JA.fresh = true;
  if (OP_LIVE && JA.sessions === null) jaLoadSessions();
}
function jsPinLabel(lines) {
  if (!lines.length) return '';
  const first = lines[0], who = jcShort(first.author), day = first.day;
  const book = journals.team[first.author]?.[day]?.blocks || [];
  const idx = lines.map(l => book.findIndex(b => b.id === l.bid) + 1).filter(n => n > 0).sort((a, b) => a - b);
  const range = idx.length ? ' L' + idx[0] + (idx.length > 1 ? '–L' + idx[idx.length - 1] : '') : '';
  return `釘了 ${lines.length} 行 · ${who} ${jdMD(day)}${range}`;
}
function jsAiPane() {
  const head = `<div class="js-src">日誌助理 · 讀：日誌、物件、專案、決策</div>`;
  const s = JA.active ? jaSession(JA.active) : null;
  const usable = !s || (s.agent || 'journal') === 'journal';
  if (!usable) { JA.active = null; JA.fresh = true; }
  const msgs = usable && JA.active ? JA.msgs[JA.active] || [] : [];
  const lastUser = [...msgs].reverse().find(m => m.role === 'user');
  const pinned = JA.lines.length ? JA.lines : lastUser ? (lastUser.pins || []).filter(p => p.ty === 'line').map(p => { const l = jaLinePin(p); return { day: l.day, author: l.author, bid: l.bid }; }) : [];
  const pin = pinned.length ? `<div class="js-pin" data-js-pin>${svg('link', 12)}<span>${esc(jsPinLabel(pinned))}</span></div>` : '';
  if (!OP_LIVE) return head + pin + `<div class="ssot-empty" data-js-ai-preview>預覽模式不能問 AI；正式站在這裡直接回答，答案旁邊就是原文。</div>`;
  const live = usable && JA.live && JA.live.sessionId === JA.active ? JA.live : null;
  const body = msgs.map(jaMsgHtml).join('') + (live ? `${live.user ? jaMsgHtml(live.user, -1) : ''}<div class="ja-msg ja-a" id="jaLive">${jaLiveInner(live)}</div>` : '');
  const empty = !body ? `<div class="ja-start js-ai-start"><div class="ja-start-h">${svg('message', 16)} 選幾行，按「問 AI」</div><div class="ja-start-q">${jaStarters().slice(0, 3).map(q => `<button type="button" class="ja-q" ${bind('click', () => jaSend(q))}>${esc(q)}</button>`).join('')}</div></div>` : '';
  return head + pin + `<div class="ja-thread js-ai-thread" id="jaThread">${JA.loadingMsgs && JA.loadingMsgs === JA.active && !msgs.length ? '<div class="ja-empty-l">讀取中…</div>' : body || empty}</div>
    ${jaComposer()}
    <div class="js-ai-f"><button type="button" class="jd-link" data-js-ai-full ${bind('click', () => { saveJournalDraft(); nav('ai', JA_TAB); })}>在 AI 模組開啟（模型、附件、看過的資料）</button></div>`;
}
/* 從日誌（選取多行、物件檢查器）問 AI：開在右側的 AI 分頁，不切到 AI 模組（JAI-S3 → J-13）。 */
const jsBaseJaAsk = jaAsk;
jaAsk = function (lines, objs) {
  const here = S.wb === 'journal' && space === 'team' && !jsPhone();
  if (!here) return jsBaseJaAsk(lines, objs);
  saveJournalDraft();
  JA.active = null; JA.fresh = true; JA.draft = ''; JA.files = []; JA.lines = (lines || []).slice(0, 20); JA.drawer = false;
  orClear(JA_KEY);
  if (objs && objs.length) orRefs.set(JA_KEY, objs.slice(0, 10).map(o => ({ ty: o.ty, rid: o.rid })));
  JA_SEL.ids = [];
  if (typeof msClear === 'function') msClear();
  if (S.tab === 0) JD.side = 'ai'; else JSH.side = 'ai';
  if (OP_LIVE && JA.sessions === null) jaLoadSessions();
  jaFocusSoon();
  render();
};

/* ------------------------------------------------------------------ */
/* J-13 選取多行的浮動列                                                */
/* ------------------------------------------------------------------ */
I.ellipsis ??= '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>';
function jsSelBarEl() {
  let el = root.querySelector('#jsSelBar');
  if (el) return el;
  el = document.createElement('div');
  el.id = 'jsSelBar';
  el.className = 'js-selbar';
  el.setAttribute('role', 'toolbar');
  el.setAttribute('aria-label', '選取的行');
  const host = root.querySelector('#summon');
  (host && host.parentNode ? host.parentNode : root).appendChild(el);
  return el;
}
function jsSelBlocks() {
  const arr = (typeof msBlocks === 'function' ? msBlocks(MSEL.ref) : null) || [];
  const want = new Set(MSEL.ids);
  return arr.filter(b => want.has(b.id));
}
jaPaintSelAsk = function () {
  root.querySelector('#jaSelAsk')?.classList.remove('on');
  const bar = jsSelBarEl();
  const on = S.wb === 'journal' && MSEL.ids.length > 1 && MSEL.ref && MSEL.ref.k === 'doc' && canWriteJournal();
  if (!on) { bar.classList.remove('on'); bar.innerHTML = ''; JA_SEL.ids = []; return; }
  const picked = jaSelCollect();
  JA_SEL.ids = MSEL.ids.slice(); JA_SEL.lines = picked.lines; JA_SEL.objs = picked.objs;
  const team = space === 'team';
  const btn = (k, ic, label, aria) => `<button type="button" data-js-sel="${k}"${aria ? ` aria-label="${aria}" title="${aria}"` : ''}>${ic ? svg(ic, 13) : ''}${label ? `<span>${label}</span>` : ''}</button>`;
  bar.innerHTML = btn('ai', 'sparkles', team ? '問 AI' : '問個人 AI') + (team ? btn('comment', 'message', '留言') : '') + btn('copy', 'copy', '複製') + btn('todo', 'check', '轉成待辦') + (team ? btn('issue', 'flag', '標議題') : '')
    + `<span class="js-sel-more">${btn('more', 'ellipsis', '', '更多：剪下、刪除')}<span class="js-sel-menu">${btn('cut', '', '剪下')}${btn('del', 'trash', '刪除')}</span></span><em class="js-sel-n">${MSEL.ids.length} 行</em>`;
  const first = root.querySelector('#doc .eb.msel');
  if (!first) { bar.classList.remove('on'); return; }
  const r = first.getBoundingClientRect();
  bar.classList.add('on');
  bar.style.top = Math.max(8, r.top - 46) + 'px';
  bar.style.left = Math.max(8, Math.min((doc.defaultView?.innerWidth || 1200) - (bar.offsetWidth || 520) - 8, r.left)) + 'px';
};
function jsSelRun(k) {
  const blocks = jsSelBlocks();
  const texty = blocks.filter(b => TEXTY(b.t) && String(b.text || '').trim());
  if (k === 'ai') {
    if (space !== 'team') {
      PAI.draft = texty.map(b => '「' + String(b.text).trim() + '」').join('\n') + '\n';
      msClear(); JSH.side = 'pai'; render();
      runtime._afterRender = () => root.querySelector('#paiInput')?.focus();
      return;
    }
    return jaAsk(JA_SEL.lines, JA_SEL.objs);
  }
  if (k === 'copy') { msCopy(); return; }
  if (k === 'cut') { msCopy(); msDelete(); return; }
  if (k === 'del') { msDelete(); return; }
  if (k === 'comment') { const b = texty[0]; msClear(); if (b) jcOpenLine(DB.me, b.id); return; }
  if (k === 'issue') {
    const list = texty.filter(b => !(b.today && DB.todayIssues.some(t => t.id === b.today && !t.doneAt)));
    msClear();
    if (!list.length) return toast('選的這幾行都已經是今日議題');
    syncAll();
    list.forEach(b => rqFlagToday(b));
    return toast(`${list.length} 行標成今日議題，收工前會提醒處理`);
  }
  if (k === 'todo') {
    const list = blocks.filter(b => TEXTY(b.t) && b.t !== 'todo' && !/^h[1-3]$/.test(b.t) && String(b.text || '').trim());
    if (!list.length) { msClear(); return toast('選的這幾行已經是待辦'); }
    syncAll();
    snap();
    list.forEach(b => { b.t = 'todo'; b.done = false; });
    msClear();
    render();
    if (typeof opTouch === 'function') opTouch();
    return toast(`${list.length} 行轉成待辦`);
  }
  if (k === 'more') { root.querySelector('#jsSelBar .js-sel-more')?.classList.toggle('on'); }
}
/* 選取在 mousedown 就會被 block-select 清掉：按鈕要在 pointerdown 就接手。 */
root.addEventListener('pointerdown', e => {
  const t = e.composedPath ? e.composedPath()[0] : e.target;
  const btn = t && t.closest && t.closest('#jsSelBar [data-js-sel]');
  if (!btn || !MSEL.ids.length) return;
  e.preventDefault(); e.stopPropagation();
  jsSelRun(btn.dataset.jsSel);
}, { capture: true, signal: controller.signal });
root.addEventListener('mousedown', e => {
  const t = e.composedPath ? e.composedPath()[0] : e.target;
  if (t && t.closest && t.closest('#jsSelBar')) { e.preventDefault(); e.stopPropagation(); }
}, { capture: true, signal: controller.signal });
root.addEventListener('scroll', () => { if (MSEL.ids.length > 1) jaPaintSelAsk(); }, { capture: true, passive: true, signal: controller.signal });
