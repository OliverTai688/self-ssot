/* ── 第 41 輪（D 線）日誌：行首把手選單、物件膠囊、正在做的事的動作與任務連動 ────────────────
   J-a 行首把手：點 ⠿ 開小選單（取代舊原型「區塊選項 · 目前型別：obj」置中彈窗），型別用中文。
   J-b 空行提示：只在游標所在的空行顯示（journal-actions.css 的 :focus），範本段落保留各自的短提示。
   J-c 膠囊去重：同一頁同一個檔案／連結只畫一張（依物件 rid）；行內引用、今天誕生的物件依 ty＋rid 去重；
       同一個檔案再插一次只跳到原本那一張。
   J-d 正在做的事：列 hover（觸控常駐）露出 完成、改期 ▸、轉任務；超過 7 天提示收尾；不必翻回原日。
       轉任務＝建一張任務（負責人自己），那一行留著並引用這張任務（b.stk.task）。之後以任務為準：
       任務在任何地方結案 → 那一行顯示完成章、從「正在做」移走；重新開啟 → 回到進行中；改期兩邊同一個日期。
       日誌只寫作者自己的本子（伺服器以登入者為 authorId），所以別人結案時，那一行由作者自己的畫面補存；
       私人日誌的行不轉任務（原文不離開個人空間，伺服器也會丟掉指向私人日誌的連結）。
   J-e／J-f 右鍵與長按：膠囊、正在做的事、今天誕生的物件列右鍵開同一份清單；日誌編輯區（contenteditable）
       保留瀏覽器原生右鍵；手機長按一行（500ms、移動 < 8px）開底部動作表。
   動作清單照 principles §2.1 的格式：jrnBlockUiDef()、jrnChipUiDef()、jrnDoingUiDef() 各回傳 (obj, ctx) => [...]；
   元素帶 data-obj-ty／data-obj-id。第 49b 輪起三份清單登記在 UI_ACTIONS（ui-actions.source.js 尾端），右鍵、Shift+F10、
   長按都走共用委派；畫法仍是這裡的 jrnMenu（建在 gsOpenPop 上，與行首把手同一個小選單）。
   ───────────────────────────────────────────────────────────────────────── */
const JRN = { lp: null, lpFired: 0, lpUntil: 0, anchor: null, returnTo: null, stack: [] };
const JRN_TURN = [['p', '內文'], ['h1', '標題 1'], ['h2', '標題 2'], ['h3', '標題 3'], ['bullet', '項目'], ['todo', '待辦'], ['quote', '引言'], ['code', '程式碼'], ['divider', '分隔線']];
const JRN_STALE_DAYS = 7;
const JRN_ISS_ST = { Todo: '待辦', Doing: '進行中', Review: '審核中', Done: '完成' };

/* ------------------------------------------------------------------ */
/* 資料：哪一行、連到哪張任務、現在算什麼狀態                            */
/* ------------------------------------------------------------------ */
function jrnTask(b) {
  const id = b && b.stk && b.stk.task;
  return id && typeof agFind === 'function' ? agFind(id) : null;
}
/** 連了任務的行以任務為準：任務結案＝完成章，沒結案＝進行中。沒連任務就是那一行自己的貼紙。 */
function jrnEff(b) {
  if (!b || !b.stk) return '';
  const d = jrnTask(b);
  if (d && (b.stk.k === 'doing' || b.stk.k === 'done')) return agDone(d) ? 'done' : 'doing';
  return b.stk.k;
}
function jrnDue(b) {
  const d = jrnTask(b);
  return (d ? agState(d).due : b && b.stk && b.stk.due) || '';
}
/** 一行（自己的日誌、自己能寫的物件段落、前幾天帶來的進行中）。 */
function jrnBlockObj(id, day) {
  day = day || S.jday;
  if (day === S.jday) {
    const b = (jdoc()?.blocks || []).find(x => x.id === id);
    if (b) return { ty: 'block', id, b, day, author: space === 'personal' ? DB.me : journalAuthor, own: canWriteJournal(), priv: space === 'personal' };
  }
  const hit = typeof stkLocate === 'function' ? stkLocate(id) : null;
  if (hit && hit.doc) return { ty: 'block', id, b: hit.b, day, author: DB.me, own: canWriteJournal(), doc: hit.doc, priv: hit.doc.space === 'personal' };
  const pg = journals.team?.[DB.me]?.[day];
  const b = pg && (pg.blocks || []).find(x => x.id === id);
  return b ? { ty: 'block', id, b, day, author: DB.me, own: true, priv: false } : null;
}
function jrnDoingObj(id) {
  const row = (typeof stkDoingLines === 'function' ? stkDoingLines() : []).find(x => x.b.id === id);
  if (!row) return null;
  const own = row.who === DB.me && space === 'team';
  return { ty: 'doing', id, b: row.b, day: row.day, who: row.who, own, priv: false };
}
function jrnChipObj(el) {
  const ref = (el.getAttribute('data-obj-ref') || '').split(':');
  if (ref.length < 2) return null;
  const bid = el.getAttribute('data-obj-id') || '', day = el.getAttribute('data-obj-day') || S.jday;
  const who = el.getAttribute('data-obj-who') || (el.closest('#jcPeer') ? el.closest('#jcPeer').getAttribute('data-author') : DB.me);
  const own = who === DB.me && canWriteJournal() && day === S.jday;
  return { ty: 'chip', id: bid, bid, day, who, own, ref: { ty: ref[0], rid: ref.slice(1).join(':') }, surface: el.closest('.jd-side') ? 'side' : 'canvas' };
}
function jrnDaysOld(day) { return Math.round((Date.parse(TODAY + 'T00:00:00Z') - Date.parse(day + 'T00:00:00Z')) / 864e5); }
function jrnNextMon() {
  const dow = new Date(TODAY + 'T00:00:00Z').getUTCDay();
  return dadd(TODAY, ((1 - dow + 7) % 7) || 7);
}

/* ------------------------------------------------------------------ */
/* 動作                                                                 */
/* ------------------------------------------------------------------ */
/** 任務結案：結論段空的就寫一行「在日誌標完成」，跟收工、議題頁的結案是同一筆狀態。 */
function jrnCloseTask(d) {
  const st = agState(d), now = Date.now();
  const sec = d.secs && d.secs[1];
  if (sec && !agConclusion(d)) {
    const body = ensureSecBlocks(sec);
    if (body.length === 1 && !String(body[0].text || '').trim()) body.pop();
    body.push({ id: newBid(), t: 'p', ind: 0, text: '在日誌標完成（' + jdMD(TODAY) + '）' });
  }
  st.doneAt = now;
  st.concBy = st.concBy || DB.me;
  st.concAt = now;
  st.closedBy = DB.me;
  st.concLog.push({ act: 'close', by: DB.me, at: now, from: 'journal' });
  d.updatedAt = now;
}
function jrnSnapTask(d) {
  if (!d) return null;
  return { st: JSON.stringify(agState(d)), sec: JSON.stringify((d.secs && d.secs[1] && d.secs[1].blocks) || []) };
}
function jrnRestoreTask(d, snap) {
  if (!d || !snap) return;
  d.agenda = JSON.parse(snap.st);
  if (d.secs && d.secs[1]) d.secs[1].blocks = JSON.parse(snap.sec);
}
function jrnSync(o) { if (o && o.day === S.jday && typeof syncAll === 'function') syncAll(); }

/** 完成：這一行換成完成章；連著任務、而且你可以結案，任務一起完成。 */
function jrnDone(o) {
  if (!o || !o.own || !o.b) return;
  const b = o.b;
  if (!String(b.text || '').trim()) return toast('這一行還沒有字；寫下是什麼事再標完成');
  jrnSync(o);
  const prev = b.stk ? { ...b.stk } : null, d = jrnTask(b), snap = jrnSnapTask(d);
  const close = !!d && !agDone(d) && agCanClose(d);
  commit('update', '日誌', String(b.text).trim(), () => {
    b.stk = { ...(b.stk || {}), k: STK_DONE, at: Date.now(), by: DB.me };
    if (close) jrnCloseTask(d);
    if (o.doc) o.doc.updatedAt = Date.now();
    return ['這一行換成完成章', ...(close ? [`任務「${esc(docObjectName(d))}」一起標完成`] : d && !agDone(d) ? [`任務要由 ${esc(person(d.author))} 結案`] : [])];
  }, () => { if (prev) b.stk = prev; else delete b.stk; if (close) jrnRestoreTask(d, snap); });
}
/** 標進行中（還沒有貼紙的行）。 */
function jrnDoing(o) {
  if (!o || !o.own || !o.b || !String(o.b.text || '').trim()) return;
  jrnSync(o);
  const b = o.b, prev = b.stk ? { ...b.stk } : null;
  commit('update', '日誌', String(b.text).trim(), () => {
    b.stk = { ...(b.stk || {}), k: STK_DOING, at: Date.now(), by: DB.me };
    if (o.doc) o.doc.updatedAt = Date.now();
    return ['這一行標成進行中', '右側「正在做的事」會一直帶著它，直到換成完成章'];
  }, () => { if (prev) b.stk = prev; else delete b.stk; });
}
/** 改期：那一行記一個預定日；連著任務、你又能改任務時，任務的到期日一起改。 */
function jrnSetDue(o, day) {
  if (!o || !o.own || !o.b || !o.b.stk) return;
  jrnSync(o);
  const b = o.b, prev = { ...b.stk }, d = jrnTask(b), snap = jrnSnapTask(d);
  const both = !!d && agOwned(d);
  commit('update', '日誌', String(b.text || '').trim(), () => {
    if (day) b.stk.due = day; else delete b.stk.due;
    if (both) { agState(d).due = day || ''; d.updatedAt = Date.now(); }
    if (o.doc) o.doc.updatedAt = Date.now();
    return [day ? `預定 ${jdMD(day)} 做完` : '清掉預定日', ...(both ? ['任務的到期日一起改'] : d ? ['任務的到期日要由負責的人改'] : [])];
  }, () => { b.stk = prev; if (both) jrnRestoreTask(d, snap); });
}
/** 轉任務：正在做的行建一張任務（負責人＝自己），那一行留著並引用它；已經轉過就打開那張任務。 */
function jrnToTask(o) {
  if (!o || !o.b) return;
  const linked = jrnTask(o.b);
  if (linked) return typeof openDocPage === 'function' ? openDocPage(linked.id) : objJump('doc_object', linked.id);
  // 私人日誌的行不轉任務：原文不離開個人空間（第 41 輪）。畫面上不出現這個動作，這裡再擋一次。
  if (!o.own || o.priv || o.doc || space !== 'team') return;
  const b = o.b, title = String(b.text || '').trim();
  if (!title) return toast('先寫下是什麼事，再轉成任務');
  jrnSync(o);
  const prev = b.stk ? { ...b.stk } : null, prevRefs = Array.isArray(b.refs) ? b.refs.slice() : null;
  let made = null;
  commit('create', '任務物件', title, () => {
    const d = createDocObject('agenda', o.day, TPL.agenda, null);
    if (typeof DOC_OPEN !== 'undefined') DOC_OPEN.delete(d.id);
    d.space = 'team';
    const st = agState(d);
    st.bornDay = o.day;
    st.due = (b.stk && b.stk.due) || '';
    st.owner = DB.me;
    st.assigner = DB.me;
    st.lineLink = { day: o.day, bid: b.id };
    const body = ensureSecBlocks(d.secs[0]);
    body.length = 0;
    body.push({ id: newBid(), t: 'p', ind: 0, text: title });
    b.stk = { ...(b.stk || { k: STK_DOING, at: Date.now(), by: DB.me }), task: d.id };
    b.refs = lineRefs(b).filter(r => !(r.ty === 'doc_object' && r.rid === d.id)).concat({ ty: 'doc_object', rid: d.id }).slice(-LINE_REFS_MAX);
    made = d;
    return ['把這件正在做的事建成任務（負責人：你）', '日誌那一行留著並引用這張任務；之後以任務狀態為準', '同時進入物件索引'];
  }, () => {
    if (made) { const i = DB.docObjects.indexOf(made); if (i >= 0) DB.docObjects.splice(i, 1); }
    if (prev) b.stk = prev; else delete b.stk;
    if (prevRefs) b.refs = prevRefs; else delete b.refs;
  });
  return made;
}
/** 不是進行中的行：「轉成 › 任務」跟行內打 !任務 一樣（那一行收成一張任務卡）。 */
function jrnLineToTask(o) {
  if (o.b.stk && jrnEff(o.b) === STK_DOING) return jrnToTask(o);
  return agCreate(o.b, { parse: true });
}
/** 請人回覆：在行尾補一個 ?@，叫出跟行內一樣的「請回覆」選單。 */
function jrnAsk(o) {
  const b = o.b;
  b.text = String(b.text || '').replace(/\s+$/, '') + ' ?@';
  render();
  const tx = root.querySelector(`.eb-tx[data-id="${CSS.escape(b.id)}"]`);
  if (!tx) return;
  focusB(b.id, b.text.length);
  tx.dispatchEvent(new (doc.defaultView.Event)('input', { bubbles: true }));
}
function jrnAskAi(o) {
  if (space !== 'team') { PAI.draft = '「' + String(o.b.text || '').trim() + '」\n'; JSH.side = 'pai'; return render(); }
  return jaAsk([{ day: o.day, author: o.author || DB.me, bid: o.b.id }], []);
}
function jrnCopyText(t, ok) {
  const nav = doc.defaultView && doc.defaultView.navigator;
  if (nav && nav.clipboard && nav.clipboard.writeText) nav.clipboard.writeText(t).then(() => toast(ok), () => toast('複製失敗'));
  else toast('這個瀏覽器不能直接複製');
}

/* ------------------------------------------------------------------ */
/* 動作清單（principles §2.1：(obj, ctx) => [...]；can 只決定顯示與否）   */
/* ------------------------------------------------------------------ */
function jrnDueItems(o) {
  const cur = jrnDue(o.b);
  const pick = (label, day) => ({ id: 'due-' + (day || 'x'), label, hint: day ? jdMD(day) : '', on: !!day && cur === day, run: () => jrnSetDue(o, day) });
  return [pick('今天', TODAY), pick('明天', dadd(TODAY, 1)), pick('下週一', jrnNextMon()), pick('3 天後', dadd(TODAY, 3)), pick('7 天後', dadd(TODAY, 7)), ...(cur ? [{ id: 'sep' }, { ...pick('清掉預定日', ''), on: false }] : [])];
}
function jrnBlockUiDef() {
  return (o, ctx = {}) => {
    const b = o && o.b;
    if (!b) return [];
    const texty = TEXTY(b.t), text = texty && !!String(b.text || '').trim(), eff = jrnEff(b), team = !o.priv && space === 'team';
    return [
      { id: 'done', label: '標完成', icon: 'checkCircle', key: 'D', star: true, can: () => o.own && text && eff !== STK_DONE, run: () => jrnDone(o) },
      { id: 'doing', label: '標進行中', icon: 'clock', can: () => o.own && text && !eff, run: () => jrnDoing(o) },
      { id: 'convert', label: '轉成', icon: 'arrowRight', can: () => o.own && team && text && !o.doc && o.day === S.jday, sub: () => [
        { id: 'task', label: jrnTask(b) ? '打開任務' : '任務', icon: 'issue', run: () => jrnLineToTask(o) },
        { id: 'agenda', label: '議題', icon: 'flag', can: () => !jrnTask(b), run: () => agCreate(b) },
        { id: 'ask', label: '請人回覆', icon: 'message', can: () => !b.req, run: () => jrnAsk(o) },
      ] },
      { id: 'due', label: '改期', icon: 'calendar', can: () => o.own && eff === STK_DOING && (!jrnTask(b) || agOwned(jrnTask(b))), sub: () => jrnDueItems(o) },
      { id: 'sep' },
      { id: 'comment', label: '留言', icon: 'message', can: () => team && text && !o.doc && o.day === S.jday, run: () => jcOpenLine(o.author || DB.me, b.id) },
      { id: 'ai', label: '問 AI', icon: 'sparkles', can: () => text && o.day === S.jday && typeof jaAsk === 'function', run: () => jrnAskAi(o) },
      { id: 'sep' },
      { id: 'turn', label: '轉換型別', icon: 'list', can: () => o.own && b.t !== 'obj', sub: () => JRN_TURN.map(([t, l]) => ({ id: 't-' + t, label: l, on: b.t === t, run: () => turnInto(b.id, t) })) },
      { id: 'dup', label: '複製這一行', icon: 'copy', can: () => o.own, run: () => dupBlock(b.id) },
      { id: 'share', label: '複製到圓展日誌', icon: 'copy', can: () => o.own && o.priv && !o.doc && typeof jxCopyText === 'function' && !!jxCopyText(b), run: () => jxCopyOpen([b.id]) },
      { id: 'sep' },
      { id: 'delete', label: '刪除這一行', icon: 'trash', danger: true, can: () => o.own, run: () => delBlock(b.id) },
    ];
  };
}
function jrnChipUiDef() {
  return (o, ctx = {}) => {
    if (!o || !o.ref) return [];
    const { ty, rid } = o.ref;
    const ag = ty === 'doc_object' && typeof agFind === 'function' ? agFind(rid) : null;
    const iss = ty === 'issue' ? ISS(rid) : null;
    const gone = typeof objFind === 'function' && ['asset', 'link', 'doc_object'].includes(ty) ? !objFind(ty, rid) : ty === 'issue' ? !iss : false;
    return [
      { id: 'open', label: '開檢查器', icon: 'maximize', key: 'Space', can: () => !gone, run: () => joInspect(ty, rid) },
      { id: 'status', label: '改狀態', icon: 'refresh', can: () => (!!ag && (agOwned(ag) || agCanClose(ag))) || (!!iss && progressable(iss)), sub: () => ag
        ? [{ id: 'complete', label: '完成', icon: 'checkCircle', can: () => !agDone(ag), run: () => agComplete(ag.id) }, { id: 'reopen', label: '重新開啟', icon: 'undo', can: () => agDone(ag), run: () => agReopen(ag.id) }]
        : Object.keys(JRN_ISS_ST).map(k => ({ id: 'st-' + k, label: (typeof PM_TASK_ST === 'object' && PM_TASK_ST[k]) || JRN_ISS_ST[k], on: iss.st === k, run: () => setIssueStatus(iss.id, k) })) },
      { id: 'jump', label: '回到來源行', icon: 'goto', can: () => !!o.bid && o.surface === 'side', run: () => stkJump(o.bid, o.day) },
      { id: 'code', label: '複製參考碼', icon: 'hash', can: () => !gone, run: () => jrnCopyText(rid, '已複製參考碼 ' + rid) },
      { id: 'sep' },
      { id: 'remove', label: '從這行移除', icon: 'x', danger: true, can: () => o.own && !!o.bid && o.surface === 'canvas', run: () => delBlock(o.bid) },
    ];
  };
}
function jrnDoingUiDef() {
  return (o, ctx = {}) => {
    if (!o || !o.b) return [];
    const task = jrnTask(o.b);
    return [
      { id: 'done', label: '完成', icon: 'checkCircle', key: 'D', star: true, can: () => o.own, run: () => jrnDone(o) },
      { id: 'due', label: '改期', icon: 'calendar', star: true, can: () => o.own && (!task || agOwned(task)), sub: () => jrnDueItems(o) },
      { id: 'task', label: task ? '打開任務' : '轉成任務', icon: 'issue', can: () => !!task || o.own, run: () => jrnToTask(o) },
      { id: 'sep' },
      { id: 'jump', label: '回到那一行', icon: 'goto', run: () => stkJump(o.b.id, o.day) },
    ];
  };
}
const JRN_DEFS = { block: jrnBlockUiDef(), chip: jrnChipUiDef(), doing: jrnDoingUiDef() };
function jrnObjFor(el) {
  const ty = el && el.getAttribute('data-obj-ty');
  if (ty === 'doing') return jrnDoingObj(el.getAttribute('data-obj-id'));
  if (ty === 'chip') return jrnChipObj(el);
  if (ty === 'block') return jrnBlockObj(el.getAttribute('data-obj-id'), el.getAttribute('data-obj-day') || S.jday);
  return null;
}
/** 過濾 can、拿掉頭尾與連續的分隔線（同 UI_ACTIONS.list 的規則）。 */
function jrnList(items) {
  const out = [];
  for (const x of items || []) {
    if (!x) continue;
    if (x.id === 'sep') { if (out.length && out[out.length - 1].id !== 'sep') out.push(x); continue; }
    try { if (x.can && !x.can()) continue; } catch { continue; }
    out.push(x);
  }
  while (out.length && out[out.length - 1].id === 'sep') out.pop();
  return out;
}

/* ------------------------------------------------------------------ */
/* 選單：建在 gsOpenPop 上（點外面、Esc 關；一次一個）；子選單在同一個浮層換內容 */
/* ------------------------------------------------------------------ */
function jrnMenuHtml() {
  const top = JRN.stack[JRN.stack.length - 1];
  if (!top) return '';
  const back = JRN.stack.length > 1 ? `<button type="button" role="menuitem" class="jrn-mi jrn-back" data-jrn-back>${svg('chevronLeft', 13)}<span>${esc(top.title || '返回')}</span></button><div class="jrn-sep" role="separator"></div>` : top.title ? `<div class="jrn-mh">${esc(top.title)}</div>` : '';
  return back + top.items.map((x, i) => x.id === 'sep'
    ? '<div class="jrn-sep" role="separator"></div>'
    : `<button type="button" role="menuitem" class="jrn-mi${x.danger ? ' danger' : ''}${x.on ? ' on' : ''}" data-jrn-mi="${i}" data-jrn-id="${esc(x.id)}"${x.sub ? ' aria-haspopup="menu"' : ''}>${x.icon ? svg(x.icon, 14) : '<i class="jrn-noi"></i>'}<span class="jrn-ml">${esc(x.label)}</span>${x.hint ? `<em>${esc(x.hint)}</em>` : ''}${x.on ? svg('check', 13) : ''}${x.key ? `<kbd>${esc(x.key)}</kbd>` : ''}${x.sub ? svg('chevronRight', 12) : ''}</button>`).join('');
}
function jrnMenuFocus(el, at = 0) {
  const items = [...el.querySelectorAll('[role="menuitem"]')];
  (items[Math.max(0, Math.min(at, items.length - 1))] || null)?.focus?.();
}
function jrnMenuPaint(el) {
  el.innerHTML = jrnMenuHtml();
  jrnMenuFocus(el, 0);
}
function jrnRun(el, i) {
  const top = JRN.stack[JRN.stack.length - 1];
  const x = top && top.items[i];
  if (!x || x.id === 'sep') return;
  if (x.sub) {
    const items = jrnList(typeof x.sub === 'function' ? x.sub() : x.sub);
    JRN.stack.push({ title: x.label, items });
    return jrnMenuPaint(el);
  }
  gsClosePop();
  JRN.stack = [];
  jrnRestoreFocus();
  if (typeof x.run === 'function') x.run();
}
/** 關選單後焦點回去：從日誌行（Shift+F10／選單鍵）開的回到原本的文字游標；其他回到打開它的那個元素。 */
function jrnRestoreFocus() {
  const back = JRN.returnTo, anchor = JRN.anchor;
  JRN.returnTo = null;
  // 用「第幾個字」記游標，不記 Range：焦點離開那一行時編輯器會回寫文字，舊的 Range 會被收回行首
  const el = back && (back.el && back.el.isConnected ? back.el : back.id ? root.querySelector(`.eb[data-id="${CSS.escape(back.id)}"] .eb-tx`) : null);
  if (el) {
    el.focus({ preventScroll: true });
    try { setCaret(el, Math.min(back.off || 0, (el.textContent || '').length)); } catch { /* 游標放不回去不影響資料 */ }
    return;
  }
  if (anchor && anchor.focus && anchor.isConnected) anchor.focus({ preventScroll: true });
}
/** items：完整清單（未過濾）。opts.at＝{x,y} 貼游標開；opts.sheet＝手機底部動作表；opts.title＝標題（多選時「已選 N 項」）。 */
function jrnMenu(anchor, items, opts = {}) {
  const list = jrnList(items);
  if (!list.length) return null;
  const at = opts.at;
  const fake = at ? { getBoundingClientRect: () => ({ left: at.x, right: at.x, top: at.y, bottom: at.y, width: 0, height: 0 }), setAttribute() {}, contains: () => false, closest: () => null } : null;
  const sheet = !!opts.sheet || jsPhone();
  JRN.stack = [{ title: opts.title || '', items: list }];
  JRN.ctx = jrnCtxKey();
  JRN.anchor = anchor && anchor.focus ? anchor : null;
  JRN.returnTo = opts.returnTo || null;
  const el = gsOpenPop('jrnmenu', fake || anchor, jrnMenuHtml(), 'below', 'jrn-menu' + (sheet ? ' jrn-sheet' : ''));
  if (!el) { JRN.stack = []; return null; }
  el.setAttribute('role', 'menu');
  if (opts.label) el.setAttribute('aria-label', opts.label);
  if (sheet) { el.style.left = '0px'; el.style.top = 'auto'; }
  el.addEventListener('mousedown', e => { if (e.target.closest && e.target.closest('[role="menuitem"]')) e.preventDefault(); });
  el.addEventListener('click', e => {
    const t = e.target.closest ? e.target.closest('[data-jrn-mi],[data-jrn-back]') : null;
    if (!t) return;
    e.stopPropagation();
    if (t.hasAttribute('data-jrn-back')) { JRN.stack.pop(); return jrnMenuPaint(el); }
    jrnRun(el, +t.getAttribute('data-jrn-mi'));
  });
  el.addEventListener('keydown', e => {
    if (e.isComposing || e.keyCode === 229) return;
    const items = [...el.querySelectorAll('[role="menuitem"]')], i = items.indexOf(shadow.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = items.length; jrnMenuFocus(el, ((i < 0 ? -1 : i) + (e.key === 'ArrowDown' ? 1 : n - 1)) % n); }
    else if (e.key === 'ArrowRight') { const cur = items[i]; if (cur && cur.hasAttribute('aria-haspopup')) { e.preventDefault(); cur.click(); } }
    else if (e.key === 'ArrowLeft') { if (JRN.stack.length > 1) { e.preventDefault(); JRN.stack.pop(); jrnMenuPaint(el); } }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); gsClosePop(); JRN.stack = []; jrnRestoreFocus(); }
    else if (e.key === 'Tab') { e.preventDefault(); }
    else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      // 項目右側的單鍵（D＝完成）
      const top = JRN.stack[JRN.stack.length - 1], k = e.key.toUpperCase();
      const i2 = top ? top.items.findIndex(x => x.key && x.key.toUpperCase() === k) : -1;
      if (i2 >= 0) { e.preventDefault(); jrnRun(el, i2); }
    }
  });
  jrnMenuFocus(el, 0);
  return el;
}
function jrnOpenFor(el, opts = {}) {
  const ty = el && el.getAttribute('data-obj-ty');
  const o = jrnObjFor(el);
  if (!o || !JRN_DEFS[ty]) return null;
  return jrnMenu(opts.anchor || el, JRN_DEFS[ty](o, { surface: o.surface || (ty === 'doing' ? 'row' : 'canvas') }), { ...opts, label: ty === 'doing' ? '正在做的事的動作' : ty === 'chip' ? '物件的動作' : '這一行的動作' });
}

/* J-a 行首把手：點一下開小選單（原本是置中彈窗「區塊選項 · 目前型別：obj」） */
blockMenu = function (id) {
  const h = root.querySelector(`.eb[data-id="${CSS.escape(id)}"] > .eb-h`);
  const row = h && h.closest('[data-obj-ty]');
  if (!row) return;
  if (h) { h.setAttribute('aria-haspopup', 'menu'); h.setAttribute('aria-expanded', 'false'); }
  jrnOpenFor(row, { anchor: h });
};

/* ------------------------------------------------------------------ */
/* 畫面：data-obj-ty／id、把手的名稱、膠囊去重、貼紙名稱                 */
/* ------------------------------------------------------------------ */
const jrnBaseEb = ebHtml;
ebHtml = function (b) {
  const html = jrnBaseEb.apply(this, arguments);
  if (!b || !b.id || typeof html !== 'string' || html.indexOf('class="eb ') < 0) return html;
  const ref = b.t === 'obj' && b.obj ? ` data-obj-ref="${esc(b.obj.ty + ':' + b.obj.rid)}"` : '';
  return html
    .replace('class="eb ', `data-obj-ty="${b.t === 'obj' ? 'chip' : 'block'}" data-obj-id="${esc(b.id)}"${ref} class="eb `)
    .replace('<span class="eb-h" title="拖曳排序 · 點擊開選項"', '<span class="eb-h" role="button" tabindex="0" aria-label="這一行的選單（拖曳可排序）" aria-haspopup="menu" title="拖曳排序 · 點一下開選單"');
};
/* C-11：貼紙按鈕有名稱（原本只有圖片 alt） */
const jrnBaseStkHtml = stkHtml;
stkHtml = function (b, own) {
  const html = jrnBaseStkHtml.apply(this, arguments);
  const s = stkOf(b);
  return s && own ? html.replace('<button type="button" class="stk', `<button type="button" aria-label="${esc(s.nm)}貼紙 · 點一下撕掉" class="stk`) : html;
};
/* 連著任務的行，貼紙照任務的狀態畫；統計（完成的小事、正在做的事）也照它算 */
stkOf = function (b) { return (b && b.stk && STK_BY[jrnEff(b)]) || null; };
stkCounts = function (b, k = STK_DONE) { return !!b && TEXTY(b.t) && !!b.stk && jrnEff(b) === k && !!String(b.text || '').trim(); };
/* 行尾打 /done：連著任務、你可以結案時，任務一起完成 */
const jrnBaseStamp = stkStamp;
stkStamp = function (b, k) {
  const d = jrnTask(b), open = d && !agDone(d);
  const out = jrnBaseStamp.apply(this, arguments);
  if (k === STK_DONE && open && agCanClose(d) && jrnEff(b) !== STK_DONE) {
    commit('update', '任務物件', docObjectName(d), () => { jrnCloseTask(d); return ['日誌那一行蓋了完成章，任務一起標完成']; });
  }
  return out;
};
/* J-c 行內引用依 ty＋rid 去重（舊資料、合併過的資料可能重複） */
const jrnBaseLineRefs = lineRefs;
lineRefs = function (b) {
  const seen = new Set();
  return jrnBaseLineRefs.apply(this, arguments).filter(r => { const k = r.ty + ':' + r.rid; if (seen.has(k)) return false; seen.add(k); return true; });
};
/* J-c 今天誕生的物件：同一個物件只列一次（第一次出現的那一行） */
const jrnBaseObjects = jcObjects;
jcObjects = function () {
  const seen = new Set();
  return jrnBaseObjects.apply(this, arguments).filter(x => { const k = x.o.ty + ':' + x.o.rid; if (seen.has(k)) return false; seen.add(k); return true; });
};
/* J-c 同一個檔案再插一次（重試、重複送出）：不再多一張，跳到原本那一張 */
const jrnBaseAstInsert = astInsert;
astInsert = function (rid, anchorId) {
  const hit = blks().find(x => x.t === 'obj' && x.obj && x.obj.ty === 'asset' && x.obj.rid === rid);
  if (hit) { render(); return hit.id; }
  return jrnBaseAstInsert.apply(this, arguments);
};

/* ------------------------------------------------------------------ */
/* J-d 正在做的事：列 hover 露出 完成、改期 ▸、轉任務；超過 7 天提示收尾   */
/* ------------------------------------------------------------------ */
const jrnBaseCockpit = stkCockpitHtml;
stkCockpitHtml = function () {
  const html = jrnBaseCockpit.apply(this, arguments);
  const rows = stkDoingLines();
  if (!rows.length) return html;
  const box = doc.createElement('div');
  box.innerHTML = html;
  const btns = [...box.querySelectorAll('#stkDoing .jo-doing')];
  btns.forEach((btn, i) => {
    const row = rows[i];
    if (!row) return;
    const b = row.b, own = row.who === DB.me && space === 'team', task = jrnTask(b), due = jrnDue(b);
    const old = jrnDaysOld(row.day), stale = row.day < TODAY && old >= JRN_STALE_DAYS;
    const sub = btn.querySelector('.jo-doing-x em');
    if (sub) {
      const bits = [sub.textContent];
      if (task) bits.push('任務');
      if (due) bits.push(due < TODAY ? `過了預定 ${jdMD(due)}` : `預定 ${jdMD(due)}`);
      if (stale) bits.push('該收尾了');
      sub.textContent = bits.join(' · ');
      if (stale || (due && due < TODAY)) sub.classList.add('jrn-stale');
    }
    const r = doc.createElement('div');
    r.className = 'jrn-doing' + (stale ? ' stale' : '');
    r.setAttribute('data-obj-ty', 'doing');
    r.setAttribute('data-obj-id', b.id);
    r.setAttribute('data-obj-day', row.day);
    btn.setAttribute('aria-haspopup', 'menu');
    btn.replaceWith(r);
    r.appendChild(btn);
    if (own) {
      r.insertAdjacentHTML('beforeend', `<span class="jrn-acts" role="group" aria-label="這件事的動作">`
        + `<button type="button" class="jrn-act" data-jrn-act="done" aria-label="完成：${esc(String(b.text || '').trim().slice(0, 24))}" title="完成">${svg('check', 13)}</button>`
        + `<button type="button" class="jrn-act" data-jrn-act="due" aria-haspopup="menu" aria-label="改期" title="改期">${svg('calendar', 13)}</button>`
        + `<button type="button" class="jrn-act" data-jrn-act="task" aria-label="${task ? '打開任務' : '轉成任務'}" title="${task ? '打開任務' : '轉成任務'}">${svg('issue', 13)}</button></span>`);
    }
  });
  return box.innerHTML;
};
/* 列上的三顆：委派（stkCockpitHtml 回傳字串，不能用 bind） */
root.addEventListener('click', e => {
  const t = e.composedPath ? e.composedPath()[0] : e.target;
  const btn = t && t.closest && t.closest('[data-jrn-act]');
  if (!btn) return;
  const row = btn.closest('[data-obj-ty="doing"]');
  const o = row && jrnDoingObj(row.getAttribute('data-obj-id'));
  e.preventDefault();
  e.stopPropagation();
  if (!o) return;
  const k = btn.getAttribute('data-jrn-act');
  if (k === 'done') return jrnDone(o);
  if (k === 'task') return jrnToTask(o);
  if (k === 'due') return jrnMenu(btn, jrnDueItems(o), { title: '改期', label: '改期' });
}, { capture: true, signal: controller.signal });
root.addEventListener('mousedown', e => {
  const t = e.composedPath ? e.composedPath()[0] : e.target;
  if (t && t.closest && t.closest('[data-jrn-act]')) e.preventDefault();
}, { signal: controller.signal });

/* ------------------------------------------------------------------ */
/* J-e 右鍵、鍵盤（Shift+F10／選單鍵）、J-f 手機長按                     */
/* ------------------------------------------------------------------ */
/* 右鍵、聚焦列的 Shift+F10／選單鍵、手機長按：第 49b 輪起由 ui-actions 的共用委派打開（UI_ACTIONS 登記 block／chip／doing，
   清單就是下面這三份 jrn*UiDef）。這裡只留共用委派管不到的一種：游標在日誌行的文字裡按 Shift+F10（那裡是 contenteditable，
   共用委派刻意不碰），開那一行的選單、關掉後游標回到原處。日誌編輯區的右鍵仍是瀏覽器原生的。 */
/* 行首把手可以用鍵盤：Tab 到把手，Enter 或空白鍵開同一份選單 */
root.addEventListener('keydown', e => {
  if ((e.key !== 'Enter' && e.key !== ' ') || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
  const t = e.composedPath ? e.composedPath()[0] : e.target;
  const h = t && t.classList && t.classList.contains('eb-h') ? t : null;
  const line = h && h.closest('.eb[data-id]');
  if (!line) return;
  e.preventDefault();
  e.stopPropagation();
  blockMenu(line.getAttribute('data-id'));
}, { signal: controller.signal });
root.addEventListener('keydown', e => {
  if (!(e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) || e.isComposing) return;
  const a = shadow.activeElement;
  const editing = !!a && (a.isContentEditable || !!(a.closest && a.closest('[contenteditable="true"]')));
  if (!editing || a.closest('.jd-side')) return;
  // 游標在日誌行裡：開那一行的選單（不攔截原生右鍵，只接鍵盤）
  const line = a.closest && a.closest('[data-obj-ty="block"]');
  if (!line) return;
  e.preventDefault();
  let off = 0;
  try { off = caretOff(a); } catch { off = 0; }
  return jrnOpenFor(line, { anchor: line.querySelector('.eb-h') || line, returnTo: { el: a, id: line.getAttribute('data-id'), off } });
}, { signal: controller.signal });
root.addEventListener('touchend', () => {
  if (JRN.lp) { clearTimeout(JRN.lp.timer); JRN.lp = null; }
  // 這一次按住已經開了動作表：放開手指之後補發的 mousedown／click（文件卡會補兩次 click）一律不算，
  // 從「放開」起算，按多久都一樣（原本從開表時起算，按久一點放開就又打開了文件頁）
  if (JRN.lpFired) { JRN.lpUntil = Date.now() + 650; JRN.lpFired = 0; }
}, { passive: true, signal: controller.signal });
/* 長按開了動作表：放開手指後補發的滑鼠事件不要再打開文件頁、也不要把剛開的動作表關掉 */
for (const type of ['mousedown', 'mouseup', 'click']) {
  root.addEventListener(type, e => {
    if (!JRN.lpUntil || Date.now() > JRN.lpUntil) return;
    const t = e.composedPath ? e.composedPath()[0] : e.target;
    if (t && t.closest && t.closest('.jrn-menu')) return;
    e.preventDefault();
    e.stopPropagation();
  }, { capture: true, signal: controller.signal });
}

/* ------------------------------------------------------------------ */
/* 組合：重畫後補屬性、去重、連動任務的行由作者自己的畫面補存               */
/* ------------------------------------------------------------------ */
/** 別人（或別的地方）把連著的任務結案／重開：那一行的貼紙是作者的資料，只在作者自己的畫面改。 */
function jrnSettleLinked() {
  if (space !== 'team') return false;
  const book = journals.team && journals.team[DB.me];
  if (!book) return false;
  let changed = false;
  for (const day of Object.keys(book)) {
    for (const b of (book[day] && book[day].blocks) || []) {
      if (!b || !b.stk || !b.stk.task) continue;
      const eff = jrnEff(b);
      if (eff && eff !== b.stk.k) {
        const d = jrnTask(b);
        b.stk.k = eff;
        b.stk.at = eff === STK_DONE ? (d && agState(d).doneAt) || Date.now() : b.stk.at;
        changed = true;
      }
      const due = jrnDue(b);
      if (jrnTask(b) && (b.stk.due || '') !== due) { if (due) b.stk.due = due; else delete b.stk.due; changed = true; }
    }
  }
  return changed;
}
function jrnDedupe() {
  root.querySelectorAll('.jc-col, .eb-doc-secbody, #doc').forEach(scope => {
    const seen = new Set();
    scope.querySelectorAll(':scope .eb[data-obj-ref], :scope [data-jc-bid][data-obj-ref]').forEach(el => {
      const k = el.getAttribute('data-obj-ref') || '';
      if (!/^(asset|link):/.test(k)) return;
      if (seen.has(k)) { el.hidden = true; el.setAttribute('data-jrn-dup', ''); }
      else seen.add(k);
    });
  });
}
function jrnDecorate() {
  if (S.wb !== 'journal') return;
  // 今天誕生的物件：右鍵／長按同一份物件清單
  const objs = jcObjects();
  root.querySelectorAll('#jdSide .jc-sec').forEach(sec => {
    const h = sec.querySelector('.jd-sec-h span');
    if (!h || !/誕生的物件/.test(h.textContent || '')) return;
    [...sec.querySelectorAll(':scope > .jc-obj')].forEach((el, i) => {
      const x = objs[i];
      if (!x) return;
      const blk = (jcDoc(x.who)?.blocks || [])[x.line - 1];
      el.setAttribute('data-obj-ty', 'chip');
      el.setAttribute('data-obj-ref', x.o.ty + ':' + x.o.rid);
      if (blk) el.setAttribute('data-obj-id', blk.id);
      el.setAttribute('data-obj-day', S.jday);
      el.setAttribute('data-obj-who', x.who);
    });
  });
  // C-11：檢查器的圖示鈕（只有 title）補上名稱
  root.querySelectorAll('#drawer .iconbtn[title]:not([aria-label])').forEach(el => el.setAttribute('aria-label', el.getAttribute('title')));
  jrnDedupe();
}
function jrnCtxKey() { return [S.wb, S.tab, S.jday, space].join('|'); }
const jrnBaseEnhance = enhanceView;
enhanceView = function () {
  const out = jrnBaseEnhance.apply(this, arguments);
  // 換了頁、換了日子、換了空間：選單跟著關（不留在別頁上）
  if (GS.pop === 'jrnmenu' && JRN.ctx !== jrnCtxKey()) { gsClosePop(); JRN.stack = []; }
  // 回顧／物件索引／團隊的標題列照 after（J-10～J-12）不放日期列：期間由篩選（本週／近 14 天）、
  // 「只看 9/12」與「今天｜本週」決定；手機上這三頁頂端因此少一層（J-17／G-22）
  if (S.wb === 'journal' && space === 'team' && S.tab >= 1) root.querySelector('#jcDate.js-head-x')?.remove();
  if (S.wb === 'journal') {
    jrnSettleLinked();
    jrnDecorate();
    if (typeof jrnCasPaintNote === 'function') jrnCasPaintNote();
  }
  return out;
};
const jrnBasePaintSide = jdPaintSide;
jdPaintSide = function () {
  const out = jrnBasePaintSide.apply(this, arguments);
  jrnDecorate();
  return out;
};

/* ------------------------------------------------------------------ */
/* #66 延後項                                                           */
/* ------------------------------------------------------------------ */
/* J-14：收工前 30 分自動換成「收工」分頁時也只放收工清單（after J-14；原本清單下面還接著節奏與統計） */
const jrnBaseTodayPane = jdTodayPane;
jdTodayPane = function (close = '') {
  if (S.jday === TODAY && space === 'team' && close && jsCloseMode()) return close;
  return jrnBaseTodayPane.apply(this, arguments);
};
/* J-09：/ 選單照 after 的順序：進行中在前、完成在後 */
STICKERS.sort((a, z) => (a.k === STK_DOING ? -1 : z.k === STK_DOING ? 1 : 0));

/* J-g 手機文件頁：底部「刪除物件」（紅色實心外露）收進標題列 ⋯，用貼著的確認 */
const jrnBasePaintDrawer = paintDrawer;
paintDrawer = function () {
  const out = jrnBasePaintDrawer.apply(this, arguments);
  jrnDocPageMore();
  return out;
};
function jrnDocPageMore() {
  if (!jsPhone()) return;
  const top = (S.stack || [])[(S.stack || []).length - 1];
  if (!top || top.type !== 'doc_object') return;
  const drawer = root.querySelector('#drawer');
  if (!drawer) return;
  const del = [...drawer.querySelectorAll('.dr-foot button, .jo-doc-f button')].filter(b => /刪除物件/.test(b.textContent || ''));
  if (!del.length) return;
  del.forEach(b => b.remove());
  const bar = drawer.querySelector('.dr-top');
  if (!bar || bar.querySelector('[data-jrn-doc-more]')) return;
  const id = top.id;
  bar.insertAdjacentHTML('beforeend', `<button type="button" class="iconbtn" data-jrn-doc-more aria-haspopup="menu" aria-label="更多：刪除物件" title="更多">${svg('moreH', 15)}</button>`);
  bar.querySelector('[data-jrn-doc-more]').addEventListener('click', ev => {
    const btn = ev.currentTarget;
    jrnMenu(btn, [{ id: 'copy', label: '複製全文', icon: 'copy', run: () => copyDocMarkdown(id) }, { id: 'sep' }, { id: 'delete', label: '刪除物件', icon: 'trash', danger: true, run: () => jrnDocDelete(btn, id) }], { label: '文件物件的動作' });
  });
}
function jrnDocDelete(anchor, id) {
  const d = (DB.docObjects || []).find(x => x.id === id);
  if (!d || !docWritable(d)) return deny();
  ifConfirm(anchor, {
    title: `刪除「${docObjectName(d)}」？`, body: '日誌裡的這張卡片也一起移除。', verb: '刪除物件', restoreDays: 30,
    onConfirm: () => jrnDocDeleteNow(id),
  });
}
/** 同 deleteDocObject，但確認已經在貼著的浮層做過，不再跳瀏覽器 confirm。 */
function jrnDocDeleteNow(id) {
  const d = (DB.docObjects || []).find(x => x.id === id);
  if (!d || !docWritable(d)) return deny();
  const at = DB.docObjects.indexOf(d);
  const arr = blks(), bi = arr.findIndex(b => b.t === 'obj' && b.obj && b.obj.rid === id), card = bi >= 0 ? arr[bi] : null;
  commit('delete', '文件物件', docObjectName(d), () => {
    DB.docObjects.splice(at, 1);
    if (bi >= 0) arr.splice(bi, 1);
    return ['刪除這個物件', '日誌裡的卡片一起移除'];
  }, () => { DB.docObjects.splice(at, 0, d); if (card) arr.splice(bi, 0, card); });
  closeDrawer();
}

/* 物件索引：不是從日誌召喚的物件，來源寫「人工 · 誰」（after J-11），不寫「非日誌召喚」 */
function jrnManualSrc(r) {
  const x = r && typeof objFind === 'function' ? objFind(r.ty, r.id) : null;
  const who = x && (x.author || x.owner);
  return '人工' + (who && DB.people[who] ? ' · ' + jcShort(who) : '');
}
for (const name of ['oiSrcCell', 'oiSrcCell2']) {
  const base = name === 'oiSrcCell' ? oiSrcCell : oiSrcCell2;
  const wrapped = function (r) {
    const html = base.apply(this, arguments);
    return r && !r.src && r.ty !== 'doc_object' ? html.replace('非日誌召喚', esc(jrnManualSrc(r))) : html;
  };
  if (name === 'oiSrcCell') oiSrcCell = wrapped; else oiSrcCell2 = wrapped;
}
/* 示範站：Lily 的每天的節奏是她自己調過的（09:30 開始、10:00 寫 Standup、沒有專案時段），示範「個人節奏」 */
const jrnBaseRhythmRaw = jdRhythmRaw;
jdRhythmRaw = function () {
  const raw = jrnBaseRhythmRaw.apply(this, arguments);
  if (raw || JD_RHYTHM_MEM != null || DB.me !== 'lily' || typeof jxDemoOn !== 'function' || !jxDemoOn()) return raw;
  return JSON.stringify({ start: { t: '09:30' }, standup: { t: '10:00' }, project: { on: false } });
};

/* ------------------------------------------------------------------ */
/* 日誌儲存不完整（Owner 回報）：兩個分頁／裝置同時改同一天的不同行        */
/* ------------------------------------------------------------------ */
/* 日誌一天一列。分頁 B 帶著舊版本送出時伺服器回 409，合併後以本地為準整列重送 ——
   原本只把「本地沒有的行」補進來，分頁 A 改過的既有行就被 B 的舊內容蓋回去（實測重現）。
   改成逐行三方合併：記住每一行「上次從伺服器看到的樣子」，本地那一行沒動過、伺服器那一行變了
   ＝別處改的，採伺服器的；本地動過的照舊以本地為準；別處刪掉、本地沒動的行跟著刪。同一行兩邊都改仍以本地為準。 */
const JRN_SEEN = new Map();
const JRN_MERGED_DAYS = new Set();
/** 這一次合併時，伺服器上那一天（佇列裡還有待送內容的那幾天）的雜湊。 */
const JRN_REMOTE_HASH = new Map();
function jrnCanon(v) {
  if (Array.isArray(v)) return '[' + v.map(jrnCanon).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + jrnCanon(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}
/** 伺服器上同 id 的那一行是不是「另一行」（而不是本地這一行較早送出的版本）：有字、而且不是本地內容的開頭（打字中途送出過的舊版）。 */
function jrnIsOtherLine(lb, rb) {
  const theirs = String((rb && rb.text) || '');
  const mine = String((lb && lb.text) || '');
  if (rb && rb.t === 'obj') return !(lb && lb.t === 'obj' && jrnCanon(lb.obj) === jrnCanon(rb.obj));
  if (!theirs.trim()) return false;
  return !mine.startsWith(theirs);
}
function jrnFreshBid(blocks) {
  const have = new Set((blocks || []).map(b => b && b.id));
  let id;
  do id = (typeof newBid === 'function' ? newBid() : 'blk' + Date.now().toString(36)) + Math.random().toString(36).slice(2, 5);
  while (have.has(id));
  return id;
}
/* 第 26 輪補缺 26g（Owner 2026-12-08「日誌儲存不完整」）：兩個分頁／裝置同時改「同一行」。
   先前同一行兩邊都改就以本地為準，另一邊的字被整行蓋掉、沒有提示。改成以「上次從伺服器看到的那一行」為共同基準三方合併：
     - 兩邊改的地方不重疊（一邊在前面加字、一邊在後面加字、改不同段）→ 字元級合併成一行，兩邊的字都在；
     - 兩邊改成一樣 → 一行；
     - 重疊（同一段兩邊都改、或在同一個位置各打了不同的字）→ 不丟任何一邊：伺服器版留在原位，本機版作為緊接的下一行（新 id），
       提示一行「另一個分頁也改了這一行，兩個版本都留著」；
     - 一邊刪掉、一邊改 → 保留改過的那行；本地刪掉、伺服器那一行沒動 → 照刪（不讓刪掉的行在合併重送後復活）。
   只對文字行做（物件卡、分隔線維持本地為準）。409 journal_stale 重送與遠端合併（輪詢、回到分頁、BroadcastChannel）都走這裡；
   注音組字中整個合併照 26a 延後。 */
let JRN_FORKS = 0;
/** 這一次合併併過某一天（JRN_REMOTE_HASH 已是伺服器現況）：合併尾端那一次送出之前就要重算 baseHash（見 opFlush）。 */
let JRN_REBASE_DUE = false;
function jrnForkNote(n) { return n > 1 ? '另一個分頁也改了這 ' + n + ' 行，兩個版本都留著' : '另一個分頁也改了這一行，兩個版本都留著'; }
function jrnTexty(b) { return !!b && typeof b === 'object' && b.t !== 'obj' && b.t !== 'divider' && (b.text == null || typeof b.text === 'string'); }
/** 兩串字元的最長共同子序列，回傳配對 [i, j]（遞增）。先去掉共同的頭尾；中段太大就放棄（回 null，交給呼叫端當成重疊）。 */
function jrnLcsPairs(a, b) {
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  const n = a.length - p - s, m = b.length - p - s;
  if (n * m > 1000000) return null;
  const w = m + 1;
  const dp = new Uint16Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) dp[i * w + j] = a[p + i] === b[p + j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
  }
  const pairs = [];
  for (let k = 0; k < p; k++) pairs.push([k, k]);
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[p + i] === b[p + j]) { pairs.push([p + i, p + j]); i++; j++; }
    else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) i++;
    else j++;
  }
  for (let k = 0; k < s; k++) pairs.push([a.length - s + k, b.length - s + k]);
  return pairs;
}
/** 由配對算出改動段：基準 [bS, bE) 換成這一邊的 [sS, sE)。 */
function jrnHunks(pairs, n, m) {
  const out = [];
  let pi = -1, pj = -1;
  for (const [i, j] of pairs.concat([[n, m]])) {
    if (i > pi + 1 || j > pj + 1) out.push({ bS: pi + 1, bE: i, sS: pj + 1, sE: j });
    pi = i; pj = j;
  }
  return out;
}
/** 一行字的三方合併（diff3）：改動段不重疊就合成一段字；重疊（含在同一個位置各插入不同的字）回 null。 */
function jrnMerge3Text(base, mine, theirs) {
  if (mine === theirs) return mine;
  if (mine === base) return theirs;
  if (theirs === base) return mine;
  const O = Array.from(base), A = Array.from(mine), B = Array.from(theirs);
  const pa = jrnLcsPairs(O, A), pb = jrnLcsPairs(O, B);
  if (!pa || !pb) return null;
  const hunks = jrnHunks(pa, O.length, A.length).map(h => ({ ...h, side: A }))
    .concat(jrnHunks(pb, O.length, B.length).map(h => ({ ...h, side: B })))
    .sort((x, y) => x.bS - y.bS || x.bE - y.bE);
  const out = [];
  let at = 0, k = 0;
  while (k < hunks.length) {
    const group = [hunks[k]];
    const rS = hunks[k].bS;
    let rE = hunks[k].bE;
    k++;
    // 相接（含同一個插入點）也算重疊：兩邊誰先誰後說不準，寧可兩個版本都留
    while (k < hunks.length && hunks[k].bS <= rE) { rE = Math.max(rE, hunks[k].bE); group.push(hunks[k]); k++; }
    out.push(...O.slice(at, rS));
    const part = side => {
      const hs = group.filter(h => h.side === side);
      if (!hs.length) return null;
      return side.slice(hs[0].sS - (hs[0].bS - rS), hs[hs.length - 1].sE + (rE - hs[hs.length - 1].bE)).join('');
    };
    const a = part(A), b = part(B);
    if (a != null && b != null && a !== b) return null;
    out.push(a != null ? a : b);
    at = rE;
  }
  out.push(...O.slice(at));
  return out.join('');
}
/** 一行（區塊）的三方合併：逐欄位，只有 text 兩邊都改時做字元級合併。合不起來回 null。 */
function jrnMerge3Block(base, mine, theirs) {
  const out = { id: mine.id };
  const keys = new Set([...Object.keys(base), ...Object.keys(mine), ...Object.keys(theirs)]);
  keys.delete('id');
  for (const key of keys) {
    const b = jrnCanon(base[key]), m = jrnCanon(mine[key]), t = jrnCanon(theirs[key]);
    let v;
    if (m === t || t === b) v = mine[key];
    else if (m === b) v = theirs[key];
    else if (key === 'text' && typeof (mine.text ?? '') === 'string' && typeof (theirs.text ?? '') === 'string') {
      v = jrnMerge3Text(String(base.text ?? ''), String(mine.text ?? ''), String(theirs.text ?? ''));
      if (v == null) return null;
    } else return null;
    if (v !== undefined) out[key] = JSON.parse(JSON.stringify(v));
  }
  return out;
}
/** 正在打字的那一行被分成兩個版本：本機版換了新 id，游標跟著它（不要落進伺服器版那一行），之後從畫面抄回的字也寫進本機版。 */
function jrnRetarget(oldId, newId, text) {
  try {
    const a = typeof shadow !== 'undefined' && shadow ? shadow.activeElement : null;
    if (!a || !a.classList || !a.classList.contains('eb-tx') || !a.dataset || a.dataset.id !== oldId) return;
    if (String(a.innerText ?? a.textContent ?? '').replace(/\n$/, '') !== String(text ?? '')) return;
    a.dataset.id = newId;
    const host = a.closest && a.closest('.eb');
    if (host && host.dataset && host.dataset.id === oldId) host.dataset.id = newId;
    if (typeof S !== 'undefined' && S && S.curBlock === oldId) S.curBlock = newId;
  } catch {
    /* 游標放不回去不影響資料 */
  }
}
function jrnSeenKey(coll, day, id) { return coll + '\u0000' + day + '\u0000' + id; }
/** 每一天看過哪些行（JRN_SEEN 的索引，給「那一天已經沒有的行」從 JRN_SEEN 拿掉用）。 */
const JRN_SEEN_IDS = new Map();
function jrnSeenPut(coll, day, id, canon) {
  JRN_SEEN.set(jrnSeenKey(coll, day, id), canon);
  const dk = coll + '\u0000' + day;
  let ids = JRN_SEEN_IDS.get(dk);
  if (!ids) JRN_SEEN_IDS.set(dk, (ids = new Set()));
  ids.add(id);
}
/** 伺服器上那一天現在就是 row（送出成功、或合併時收下）：記下每一行；row 裡已經沒有的行從 JRN_SEEN 拿掉。
    第 26 輪補缺 26g 修正 2（B1）：自己的刪除被伺服器收下後，JRN_SEEN 若還留著那幾行，之後「復原」把它們放回本地、
    合併時伺服器沒有那幾行，就被當成「遠端刪掉、本地沒動」又刪掉（提示寫已復原、行卻沒回來）。
    JRN_SEEN 只代表伺服器上現在有的行：復原放回的行就是本地新增，保留並送出。 */
function jrnSeenDay(coll, day, row) {
  const dk = coll + '\u0000' + day;
  const now = new Set();
  for (const b of (row && row.blocks) || []) if (b && b.id) { now.add(b.id); jrnSeenPut(coll, day, b.id, jrnCanon(b)); }
  const ids = JRN_SEEN_IDS.get(dk);
  if (ids) for (const id of [...ids]) if (!now.has(id)) { ids.delete(id); JRN_SEEN.delete(jrnSeenKey(coll, day, id)); }
}
function jrnSeenBook(coll, skip) {
  const book = typeof opRead === 'function' ? opRead(coll) : null;
  if (!book || typeof book !== 'object') return;
  for (const [day, row] of Object.entries(book)) if (!skip || !skip.has(coll + '\u0000' + day)) jrnSeenDay(coll, day, row);
}
if (typeof OP_LIVE !== 'undefined' && OP_LIVE) { jrnSeenBook('journal'); jrnSeenBook('privateJournal'); }
/* 第 26 輪補缺 26g 修正 2：合併改到了哪幾天（清掉編輯器的 ⌘Z 快照用），以及游標所在那一行合併後字變了多少（重畫後游標要跟著移）。 */
const JRN_UNION_CHANGED = new Set();
let JRN_CARET_MAP = null;
/** 書寫區裡游標所在那一行的 id（沒有就 ''）。 */
function jrnActiveLineId() {
  try {
    const a = typeof shadow !== 'undefined' && shadow ? shadow.activeElement : null;
    return a && a.classList && a.classList.contains('eb-tx') && a.dataset ? String(a.dataset.id || '') : '';
  } catch {
    return '';
  }
}
/** 一行字從 from 變成 to（合併在前面插了字、或別處改了別段）：原本在 from 第 c 個字的游標，在 to 裡應該在第幾個字。以 UTF-16 長度算（與 caretOff 相同）。 */
function jrnMapCaret(from, to, c) {
  if (from === to) return c;
  const pairs = jrnLcsPairs(String(from).split(''), String(to).split(''));
  if (!pairs) return Math.min(c, String(to).length);
  let best = null;
  for (const p of pairs) { if (p[0] < c) best = p; else break; }
  const out = best ? best[1] + 1 + (c - best[0] - 1) : c;
  return Math.max(0, Math.min(out, String(to).length));
}
const jrnBaseUnion = opUnionJournalDay;
opUnionJournalDay = function (local, remote) {
  if (!local || !remote || !Array.isArray(local.blocks) || !Array.isArray(remote.blocks)) return jrnBaseUnion.apply(this, arguments);
  let coll = '', day = '';
  for (const c of ['journal', 'privateJournal']) {
    const book = opRead(c) || {};
    const hit = Object.keys(book).find(k => book[k] === local);
    if (hit) { coll = c; day = hit; break; }
  }
  if (!coll) return jrnBaseUnion.apply(this, arguments);
  JRN_REMOTE_HASH.set(coll + '\u0000' + day, jrnBlocksHash(remote.blocks));
  JRN_REBASE_DUE = true;
  const blocksBefore = jrnCanon(local.blocks);
  const activeId = jrnActiveLineId();
  const activeBlock = activeId ? local.blocks.find(b => b && b.id === activeId) : null;
  const activeText = activeBlock && typeof activeBlock.text === 'string' ? activeBlock.text : null;
  const byId = new Map(remote.blocks.filter(b => b && b.id).map(b => [b.id, b]));
  for (let i = local.blocks.length - 1; i >= 0; i--) {
    const lb = local.blocks[i];
    if (!lb || !lb.id) continue;
    const seen = JRN_SEEN.get(jrnSeenKey(coll, day, lb.id)), mine = jrnCanon(lb), rb = byId.get(lb.id);
    if (!rb) { if (seen !== undefined && mine === seen) local.blocks.splice(i, 1); continue; }
    const theirs = jrnCanon(rb);
    if (mine === theirs) jrnSeenPut(coll, day, lb.id, theirs);
    else if (seen !== undefined && mine === seen) { local.blocks[i] = JSON.parse(JSON.stringify(rb)); jrnSeenPut(coll, day, lb.id, theirs); }
    else if (seen === undefined && jrnIsOtherLine(lb, rb)) {
      // 第 26 輪補缺 26a 修正 1：這一行本地還沒被伺服器收下過（沒看過），伺服器上卻有同一個 id、內容不同的一行
      // ＝另一個分頁／裝置同時新增、拿到同一個 id 的另一行（舊版 newBid 在同一毫秒會撞）。以本地為準整份重送
      // 會把那一行蓋掉、永久遺失。兩行都留：伺服器那一行換一個新 id 接在本地這一行後面。
      const twin = JSON.parse(JSON.stringify(rb));
      twin.id = jrnFreshBid(local.blocks);
      local.blocks.splice(i + 1, 0, twin);
    }
    else if (seen !== undefined && theirs !== seen) {
      // 第 26 輪補缺 26g：同一行兩邊都從同一個基準改過（本地 ≠ 基準、伺服器 ≠ 基準、兩邊不同）
      let base = null;
      try { base = JSON.parse(seen); } catch { base = null; }
      if (!jrnTexty(base) || !jrnTexty(lb) || !jrnTexty(rb)) continue;
      const merged = jrnMerge3Block(base, lb, rb);
      if (merged) local.blocks[i] = merged;
      else {
        // 重疊：伺服器版留在原位（原 id），本機版接在下一行（新 id）
        const own = JSON.parse(JSON.stringify(lb));
        own.id = jrnFreshBid(local.blocks.concat(remote.blocks));
        local.blocks[i] = JSON.parse(JSON.stringify(rb));
        local.blocks.splice(i + 1, 0, own);
        jrnRetarget(lb.id, own.id, lb.text);
        JRN_FORKS += 1;
      }
      // 伺服器那一行已經併進來了：之後的比對以它為基準
      jrnSeenPut(coll, day, lb.id, theirs);
    }
  }
  // 伺服器有、本地沒有的行（第 26 輪補缺 26g 修正 1）：
  //   - 看過（JRN_SEEN 有）而且伺服器那一行還是上次看到的樣子 ＝ 本地刪掉的 → 不補回（否則刪掉的行在 409 重送後復活）；
  //   - 看過但伺服器那一行變了 ＝ 一邊刪、一邊改 → 補回（保留修改，不讓修改被刪除吃掉）；
  //   - 沒看過 ＝ 別處新增的行 → 補回。
  // 本地改過、伺服器刪掉：上面 !rb 那一支保留本地這一行。
  const localIds = new Set(local.blocks.map(b => b && b.id).filter(Boolean));
  const deletedHere = remote.blocks.filter(rb => rb && rb.id && !localIds.has(rb.id) && JRN_SEEN.get(jrnSeenKey(coll, day, rb.id)) === jrnCanon(rb));
  const out = deletedHere.length
    ? jrnBaseUnion.call(this, local, { ...remote, blocks: remote.blocks.filter(rb => !deletedHere.includes(rb)) })
    : jrnBaseUnion.apply(this, arguments);
  const have = new Set(local.blocks.map(b => b && b.id));
  for (const rb of remote.blocks) if (rb && rb.id && have.has(rb.id) && !JRN_SEEN.has(jrnSeenKey(coll, day, rb.id))) jrnSeenPut(coll, day, rb.id, jrnCanon(rb));
  JRN_MERGED_DAYS.add(coll + '\u0000' + day);
  if (jrnCanon(local.blocks) !== blocksBefore) JRN_UNION_CHANGED.add(coll + '\u0000' + day);
  if (activeText != null) {
    const nb = local.blocks.find(b => b && b.id === activeId);
    if (nb && typeof nb.text === 'string' && nb.text !== activeText) JRN_CARET_MAP = { id: activeId, from: activeText, to: nb.text };
  }
  return out;
};
/* 送出成功：那一批日誌的行現在就是伺服器上的樣子，記下來（第 41 輪安全驗證順手項）。
   不記的話，這一頁之前改過、已經存好的行，在下一次 409 合併時仍被當成「本地改過」：
   另一個分頁之後再改或刪掉那一行，就會被這一頁的舊內容蓋回去（刪了又出現）。
   被拒或 409 的這一批不記（伺服器沒有收下）。 */
function jrnSeenSent(batch) {
  for (const command of batch || []) {
    for (const change of (command && command.changes) || []) {
      if ((change.collection !== 'journal' && change.collection !== 'privateJournal') || change.op === 'delete' || !change.after) continue;
      jrnSeenDay(change.collection, change.id, change.after);
    }
  }
}
const jrnBaseFlush = opFlush;
opFlush = async function () {
  // 第 26 輪補缺 26g：合併的最後一步就是送出（opMergeRemoteOnce 尾端的 opFlush），請求本文在合併回傳之前就組好了——
  // 等合併包裝裡的 jrnRebase 才重算，送出的仍是舊的 baseHash，必定再撞一次 journal_stale、多繞一圈才存進去。
  if (JRN_REBASE_DUE) { JRN_REBASE_DUE = false; jrnRebase(); }
  // 與存檔管線這一次真的送出的那一批相同（opNextBatch 依筆數與請求大小切）：多算的那幾筆還在佇列裡，不能記成已送出。
  const batch = typeof opNextBatch === 'function' ? opNextBatch() : OP_QUEUE.slice(0, typeof OP_MAX_COMMANDS === 'number' ? OP_MAX_COMMANDS : OP_QUEUE.length);
  if (typeof OP_LAST_409 !== 'undefined') OP_LAST_409 = '';
  const out = await jrnBaseFlush.apply(this, arguments);
  // 409 時佇列前面可能已被移出（修正 2：已套用的那幾筆），不能拿「batch[0] 不在佇列」當成整批收下
  const ok = batch.length > 0 && !(typeof OP_LAST_409 !== 'undefined' && OP_LAST_409) && !OP_QUEUE.includes(batch[0]) && OP_STATUS !== 'error';
  if (ok) jrnSeenSent(batch);
  // 修正 2：整批回 journal_stale，但前面幾筆已經套用（伺服器附上 applied）：那幾筆的日誌行也記成已確認
  else if (typeof OP_LAST_409_APPLIED !== 'undefined' && OP_LAST_409_APPLIED.length) jrnSeenSent(batch.filter(c => OP_LAST_409_APPLIED.includes(c.clientRef)));
  if (batch.length) { jrnCasAfterFlush(typeof OP_LAST_409 !== 'undefined' ? OP_LAST_409 : '', ok); jrnCasPaintNote(); }
  return out;
};
/* 合併完：沒有待送內容的那幾天＝伺服器的樣子，整天記下來 */
const jrnBaseMergeOnce = opMergeRemoteOnce;
/** 目前畫面上那一天（自己的團隊本與個人本）此刻的內容，給「合併有沒有改到這一天」比對。 */
function jrnCurDaySig() {
  const day = typeof S !== 'undefined' && S ? S.jday : '';
  if (!day) return null;
  return ['journal', 'privateJournal'].map(c => { const row = (opRead(c) || {})[day]; return [c + '\u0000' + day, jrnCanon(row && row.blocks)]; });
}
opMergeRemoteOnce = async function () {
  JRN_MERGED_DAYS.clear();
  JRN_REMOTE_HASH.clear();
  JRN_UNION_CHANGED.clear();
  JRN_CARET_MAP = null;
  JRN_FORKS = 0;
  const sig = jrnCurDaySig();
  const out = await jrnBaseMergeOnce.apply(this, arguments);
  // 第 26 輪補缺 26g 修正 2（B2）：合併改到目前這一天（補進、換掉、刪掉行）→ 這一天的 ⌘Z／⌘⇧Z 快照作廢。
  // 快照是合併之前的整天內容，退回去會把另一個分頁新增、已經併進來的行刪掉（存回伺服器就真的不見）。切空間、換人時也是這樣清。
  if (sig && out !== false && typeof UNDO !== 'undefined') {
    const changed = sig.some(([k, before]) => {
      if (JRN_UNION_CHANGED.has(k)) return true;
      if (JRN_MERGED_DAYS.has(k)) return false;
      const [c, d] = k.split('\u0000');
      const row = (opRead(c) || {})[d];
      return jrnCanon(row && row.blocks) !== before;
    });
    if (changed && (UNDO.length || REDO.length)) { UNDO = []; REDO = []; }
  }
  if (out !== false) {
    jrnSeenBook('journal', JRN_MERGED_DAYS);
    jrnSeenBook('privateJournal', JRN_MERGED_DAYS);
    JRN_REBASE_DUE = false;
    jrnRebase();
  }
  // 第 26 輪補缺 26g：同一行兩邊改的地方重疊、兩個版本都留著 → 一行提示（共用的提示元件，不另開卡片）
  if (JRN_FORKS && typeof toast === 'function') {
    const note = jrnForkNote(JRN_FORKS);
    JRN_FORKS = 0;
    try { toast(esc(note)); } catch { /* 提示失敗不影響保存 */ }
  }
  return out;
};

/* 第 26 輪補缺 26g 修正 2：合併在游標所在那一行的前面插了字（另一個分頁在行首補字），重畫後游標要往後移插入的字數；
   否則游標落回原本的位移、接著打的字（含注音組好的字）插進錯的位置（「報告完成」變「報成告完」）。 */
if (typeof opFocusMemo === 'function') {
  const jrnBaseFocusMemo = opFocusMemo;
  opFocusMemo = function () {
    const memo = jrnBaseFocusMemo.apply(this, arguments);
    const map = JRN_CARET_MAP;
    JRN_CARET_MAP = null;
    if (memo && map && memo.caret != null && memo.sel && memo.sel.indexOf(map.id) >= 0) memo.caret = jrnMapCaret(map.from, map.to, memo.caret);
    return memo;
  };
}

/* ------------------------------------------------------------------ */
/* 日誌 compare-and-set（第 41 輪畫面複驗 B2，伺服器端見 src/lib/services/journal-cas.ts）    */
/* ------------------------------------------------------------------ */
/* 兩個裝置在幾毫秒內存同一天：兩筆命令都過了全公司版本號的檢查，後到的整列蓋掉先到的，兩邊都回 200。
   現在每一筆日誌變更帶 baseHash＝「送出時以為伺服器上那一天的樣子」；伺服器在交易裡、鎖著這個人這一天比對，
   不一致就整批 409 → 這裡照既有流程併回伺服器現況（逐行三方合併）→ 用合併時看到的伺服器那一天重算 baseHash 再送。
   雜湊算法與伺服器的 journalBlocksHash 一模一樣（鍵排序 JSON ＋ cyrb53）。 */
function jrnCyrb53(text) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}
function jrnBlocksHash(blocks) { return jrnCyrb53(jrnCanon(Array.isArray(blocks) ? blocks : [])); }
const JRN_JOURNAL_COLLS = { journal: 1, privateJournal: 1 };
/* 不放棄比對：別人寫任何東西造成的全公司版本號 409（version_conflict）不算；只有 journal_stale（日誌那一天真的被別處改過）
   才計數，持續合併再重送（逐行三方合併會收斂）。連續 3 次起在日誌頁頂端提示一行。
   唯一停用比對的情況：合併後要送的內容已經和伺服器那一天一模一樣、卻連續兩次仍是 journal_stale ——
   只可能是兩邊的雜湊算法不一致，再送下去永遠存不進去；這時停用比對並 console.warn。 */
const JRN_CAS = { off: false, stale: 0, sameStale: 0, lastSame: false, noteAt: 3 };
function jrnCasOn() { return !JRN_CAS.off; }
/** 一次送出之後的結果：code＝這次的 409 原因（沒有 409 是 ''），ok＝這一批被伺服器收下。回傳要不要顯示提示。 */
function jrnCasAfterFlush(code, ok) {
  if (code === 'journal_stale') {
    JRN_CAS.stale += 1;
    JRN_CAS.sameStale = JRN_CAS.lastSame ? JRN_CAS.sameStale + 1 : 0;
    if (JRN_CAS.sameStale >= 2 && !JRN_CAS.off) {
      JRN_CAS.off = true;
      console.warn('[journal] 合併後內容與伺服器相同仍被判定過期：兩邊的雜湊算法不一致，這一頁先停用日誌比對（照舊保存）');
    }
  } else if (ok) {
    JRN_CAS.stale = 0;
    JRN_CAS.sameStale = 0;
  }
  return JRN_CAS.stale >= JRN_CAS.noteAt;
}
/** 日誌頁頂端一行：另一個裝置也在寫這一天，已自動合併（不擋操作、不要點）。 */
function jrnCasPaintNote() {
  const show = JRN_CAS.stale >= JRN_CAS.noteAt && S.wb === 'journal';
  const host = root.querySelector('#jcMine .jc-col-b');
  const cur = root.querySelector('[data-jrn-cas-note]');
  if (!show || !host) { cur?.remove(); return; }
  if (cur) return;
  host.insertAdjacentHTML('afterbegin', `<div class="jrn-cas-note" role="status" data-jrn-cas-note>${svg('refresh', 12)}<span>另一個裝置也在寫這一天，已自動合併</span></div>`);
}
function jrnRowHash(raw) {
  if (raw == null) return '';
  try { const row = typeof raw === 'string' ? JSON.parse(raw) : raw; return jrnBlocksHash(row && row.blocks); } catch { return ''; }
}
/** 合併之後：佇列裡每一筆日誌變更的 baseHash 依序重算（第一筆＝合併時伺服器上的那一天，之後每一筆接前一筆送出的內容）。 */
function jrnRebase() {
  const last = new Map();
  JRN_CAS.lastSame = false;
  for (const command of OP_QUEUE) {
    for (const change of (command && command.changes) || []) {
      if (!JRN_JOURNAL_COLLS[change.collection]) continue;
      const k = change.collection + '\u0000' + change.id;
      if (!last.has(k)) last.set(k, JRN_REMOTE_HASH.has(k) ? JRN_REMOTE_HASH.get(k) : '');
      if (jrnCasOn()) change.baseHash = last.get(k);
      else delete change.baseHash;
      const afterHash = change.op === 'delete' ? '' : jrnRowHash(change.after);
      // 合併後要送的內容與伺服器那一天一模一樣：這時再被判定過期，只可能是雜湊算法不一致
      if (change.op !== 'delete' && afterHash === last.get(k)) JRN_CAS.lastSame = true;
      last.set(k, afterHash);
    }
  }
}
/* 排進佇列時帶上 baseHash：比對的起點（基準線）就是「送出這一筆之前以為的伺服器那一天」。
   先不送（flush:false），標好再送，第一次送出的內容就帶著它。 */
const jrnBaseEnqueue = opEnqueue;
opEnqueue = function (op, ent, label, before, detail, options) {
  const from = OP_BASELINE || before;
  const n = OP_QUEUE.length;
  const wantFlush = !(options && options.flush === false);
  const out = jrnBaseEnqueue.call(this, op, ent, label, before, detail, { ...(options || {}), flush: false });
  // 超量時一次比對會切成好幾筆命令（第 26 輪補缺 26a）：每一筆裡的日誌列都要帶 baseHash，不只最後一筆。
  for (const command of OP_QUEUE.slice(n)) {
    for (const change of command.changes || []) {
      if (!JRN_JOURNAL_COLLS[change.collection] || !jrnCasOn()) continue;
      change.baseHash = jrnRowHash(from && from[change.collection] ? from[change.collection][change.id] : null);
    }
  }
  if (wantFlush) opFlush();
  return out;
};
/* 物件索引的檢查器「來源」欄也一樣（after J-11 ④）：不是日誌召喚的寫「人工 · 誰」 */
const jrnBaseOiInsp = oiInspHtml;
oiInspHtml = function () {
  const html = jrnBaseOiInsp.apply(this, arguments);
  const r = oiRows().find(x => x.id === OI.sel);
  return r && !r.src && r.ty !== 'doc_object' ? html.replace('<span class="oi-dim">非日誌召喚</span>', esc(jrnManualSrc(r))) : html;
};
