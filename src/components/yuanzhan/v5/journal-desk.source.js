/* ==================================================================
   日誌 › 今天：主從並排、每天的節奏與小提示、日期切換（新版介面第 6 輪 · docx J-01／J-02／J-03）

   Owner 原話：「我希望看一下更新後並排的樣子會是什麼，以及每天幾點做什麼和提的小提示區域在新版
   會在哪裡有，還有就是那這盎日誌怎麼隨意切換日期」。

   J-01 並排：自己的畫布寬、是唯一能寫的地方；同事欄窄、較淡、唯讀（點一行在那行下方留言）；
        欄頭「換人」；視圖「並排｜專注」（⌘\）；左樹在今天預設收起。畫面太窄（< 1200）時
        同事改到右側面板的分頁。日誌畫布永遠是焦點：只動右側的事情只重畫右側，
        要重畫整頁時先記下游標再放回去；組字中一律不重畫。
   J-02 每天的節奏與小提示：日期列旁的膠囊「HH:MM 開始 · HH:MM 收工」；右側「今天」分頁由上
        而下：一則小提示（固定排序：逾期 → 今天到期 → 等你回覆 → 還沒做的節奏，一次一則，
        不用 AI）、每天的節奏（預設五段，每人可調，存個人設定 journal.rhythm）、計畫 vs 實際、
        紅色「現在」線、hover 一格看明細、今日脈絡（含事後補記）。
        收工的家在訊號（Owner #6）：這裡只放入口，按下去到訊號 › 收工檢查。
   J-03 日期切換：‹ ›、日曆（點分兩色＝誰寫過、hover 看摘要、底部「跳到…」）、回到今天；
        ← → 換天、T 回今天（編輯中不攔字）；跳到某天用 ⌘K 打日期（9/24、上週五、-3，Owner #17）。
        從物件索引、AI 引用、訊號跳進某天某一行：那一行閃一下，上方一條「從哪裡來 · 返回」。
        換日一律先 saveJournalDraft()，未存的內容照日誌保存規則 J1～J6 處理（operating-persistence）。
   ================================================================== */

I.panelLeft ??= '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>';

const JD = {
  /** side＝並排；focus＝專注（收起同事欄） */
  view: 'side',
  /** 左樹：在今天預設收起，讓兩欄放得下 */
  tree: false,
  /** 右側面板分頁：today｜reply｜insp（檢查器，第 7 輪）｜peer（窄螢幕才有 peer） */
  side: 'today',
  /** 要並排的同事；空字串＝第一位同事 */
  peer: '',
  swap: false,
  /** 小提示：稍後提醒到什麼時候（id → ms），目前翻到第幾則 */
  snooze: Object.create(null),
  tipAt: 0,
  /** 今日脈絡展開 */
  ctx: true,
  /** 調整節奏：null 或草稿 [{k,t,on}] */
  adjust: null,
  /** 從別處跳進來：{ from, what, back, backLabel, bid } */
  arrive: null,
  narrow: false,
  /** 點一下固定開著的明細浮層（例如 'slot:standup'）：hover 離開、失焦都不收 */
  pin: '',
  /** 把焦點還給節奏格時不重開浮層 */
  quiet: false
};
const JD_SNOOZE_MS = 60 * 60e3;

/* ------------------------------------------------------------------ */
/* 共用：時間、焦點、重畫                                              */
/* ------------------------------------------------------------------ */
function jdHM(ms) { const d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
function jdNowHM() { return jdHM(Date.now()); }
function jdMD(day) { return (+day.slice(5, 7)) + '/' + (+day.slice(8, 10)); }
/** 焦點在可以打字的地方（日誌、留言框、輸入框）：快捷鍵不攔、計時器不重畫。 */
function jdBusy() {
  const a = shadow.activeElement;
  return !!(a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)));
}
function jdComposing() { return typeof COMPOSING !== 'undefined' && !!COMPOSING; }
/** 要重畫整頁（換欄、換人）時：記下游標、畫完放回去；組字中不重畫（會打斷注音）。 */
function jdRender() {
  if (jdComposing()) return;
  const a = shadow.activeElement;
  const id = a && a.classList && a.classList.contains('eb-tx') && a.dataset ? a.dataset.id : '';
  if (typeof opRenderKeepingFocus === 'function') opRenderKeepingFocus();
  else render();
  // 游標放不回去（例如瀏覽器不給選取範圍）時，至少把焦點放回原本那一行。
  if (id && shadow.activeElement?.dataset?.id !== id) {
    const el = root.querySelector('#doc .eb-tx[data-id="' + CSS.escape(id) + '"]');
    if (el) try { el.focus(); } catch { /* 焦點放不回去不影響資料 */ }
  }
}
/** 只動右側面板：不碰 #doc，所以日誌的游標與組字不受影響。 */
function jdPaintSide() {
  const el = root.querySelector('#jdSide');
  if (!el) return;
  const scroll = el.querySelector('[data-jd-pane]:not([hidden])')?.scrollTop || 0;
  el.outerHTML = jdSideHtml();
  const pane = root.querySelector('#jdSide [data-jd-pane]:not([hidden])');
  if (pane) pane.scrollTop = scroll;
}
/** 工具列按鈕：按下去不把焦點從日誌搶走。 */
const jdKeep = () => bind('mousedown', event => event.preventDefault());
/** 寬度不夠時（< 1200）同事欄退到右側分頁。jsdom 沒有 matchMedia，視為寬螢幕。 */
function jdNarrow() {
  const win = doc.defaultView;
  return !!(win && typeof win.matchMedia === 'function' && win.matchMedia('(max-width: 1199px)').matches);
}

/* ------------------------------------------------------------------ */
/* J-01 並排：同事、換人、專注                                         */
/* ------------------------------------------------------------------ */
const jdBasePeer = jcPeer;
jcPeer = function () {
  const others = Object.keys(DB.people).filter(w => w !== DB.me);
  return others.includes(JD.peer) ? JD.peer : (others[0] || jdBasePeer());
};
function jdPeerSwitch(peer) {
  const others = Object.keys(DB.people).filter(w => w !== DB.me);
  if (!others.length) return '';
  return `<div class="jd-swap">
    <button type="button" class="btn sm jd-swap-b" aria-haspopup="menu" aria-expanded="${JD.swap}" title="換要並排的同事" ${jdKeep()} ${bind('click', () => { JD.swap = !JD.swap; jdRender(); })}>換人 ${svg('chevronDown', 12)}</button>
    ${JD.swap ? `<div class="jd-menu" role="menu">${others.map(w => `<button type="button" role="menuitemradio" aria-checked="${w === peer}" class="jd-mi${w === peer ? ' on' : ''}" data-jd-peer="${esc(w)}" ${jdKeep()} ${bind('click', () => jdSetPeer(w))}>${rqAv(w)} ${esc(person(w))}${w === peer ? svg('check', 12) : ''}</button>`).join('')}</div>` : ''}
  </div>`;
}
function jdSetPeer(w) {
  if (jdComposing()) return;
  JD.swap = false;
  if (!DB.people[w] || w === DB.me) return;
  JD.peer = w;
  if (JD.view !== 'side') JD.view = 'side';
  jcLineOpen = '';
  jdRender();
  const col = root.querySelector('#jcPeer');
  if (col) col.classList.add('rq-flash');
}
function jdSetView(v) {
  // 注音選字中不換版：重畫會把還沒確定的字打斷。
  if ((v !== 'side' && v !== 'focus') || jdComposing()) return;
  JD.view = v;
  JD.swap = false;
  if (v === 'focus') jcLineOpen = jcLineOpen.startsWith(DB.me + ':') ? jcLineOpen : '';
  jdRender();
}
function jdSetSide(k) {
  if (k === 'ai') jsAiPrepare();
  JD.side = k;
  jdPaintSide();
}

/* ---- 左樹（今天預設收起；回顧、物件索引、團隊一律開著）：日誌、團隊、最近三天、個人（第 8 輪）---- */
function jdTreeHtml() {
  const item = (label, on, fn, extra, attr) => `<button type="button" class="om-ti${on ? ' on' : ''}" ${attr || ''} ${bind('click', fn)}><span>${label}</span>${extra ? `<em>${extra}</em>` : ''}</button>`;
  const recent = [1, 2, 3].map(n => dadd(TODAY, -n));
  const peer = jcPeer(), tab = S.wb === 'journal' ? S.tab : -1;
  const count = typeof oiRows === 'function' ? oiRows().length : 0;
  // 同事：在今天就是並排；在別的頁先回到今天再並排
  const pickPeer = w => (tab === 0 ? jdSetPeer(w) : jsSideBySide(w));
  return `<nav class="om-tree jd-tree" aria-label="日誌">
    <div class="om-th">日誌</div>
    ${item('今天', tab === 0 && S.jday === TODAY, () => (tab === 0 ? jcToday() : jdGoDay(TODAY)), '', 'data-jd-tree="today"')}
    ${item('回顧', tab === 1, () => setTab(1), '', 'data-jd-tree="review"')}
    ${item('物件索引', tab === 2, () => setTab(2), count ? String(count) : '', 'data-jd-tree="index"')}
    <button type="button" class="om-th jd-th-b${tab === 3 ? ' on' : ''}" data-jd-tree="team" title="今天大家的日誌" ${bind('click', () => setTab(3))}>團隊</button>
    ${Object.keys(DB.people).map(w => w === DB.me
      ? item(esc(person(w)) + '（你）', false, () => (tab === 0 ? jdFocusDoc() : jsSideBySide(w)), '', `data-jd-tree="p:${esc(w)}"`)
      : item(esc(person(w)), tab === 3 && JSH.tmSel === w, () => pickPeer(w), JD.view === 'side' && w === peer ? '並排' : '', `data-jd-tree="p:${esc(w)}"`)).join('')}
    <div class="om-th">最近</div>
    ${recent.map(d => item(jdMD(d) + ' ' + jcWeek(d), tab === 0 && S.jday === d, () => jdGoDay(d), '', `data-jd-tree="d:${d}"`)).join('')}
    <div class="om-th">個人</div>
    ${item('私人日誌', false, () => switchSpace('personal'), svg('lock', 11), 'data-jd-tree="private" title="獨立的個人空間：只有你看得到"')}
    ${item('個人 AI', false, () => { switchSpace('personal'); JSH.side = 'pai'; render(); }, '', 'data-jd-tree="pai"')}
  </nav>`;
}
function jdToggleTree() { if (jdComposing()) return; JD.tree = !JD.tree; jdRender(); }

/* ------------------------------------------------------------------ */
/* J-02 每天的節奏                                                     */
/* ------------------------------------------------------------------ */
const JD_RHYTHM_KEY = 'journal.rhythm';
/** Owner 決定的預設五段（PLN-077 §5 · 第 6 輪）；每個人在「調整」改成自己的時段。 */
const JD_SLOTS = [
  { k: 'start', nm: '開始一天', t: '09:00' },
  { k: 'standup', nm: '寫 Standup', t: '09:30' },
  { k: 'reply', nm: '回覆請求', t: '11:00' },
  { k: 'project', nm: '專案時段', t: '15:00' },
  { k: 'close', nm: '收工', t: '18:00' }
];
const JD_HM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** 介面示例沒有登入帳號：調整只留在這一頁。 */
let JD_RHYTHM_MEM = null;
function jdRhythmRaw() {
  if (JD_RHYTHM_MEM != null) return JD_RHYTHM_MEM;
  return (SETTINGS && SETTINGS.personal && typeof SETTINGS.personal[JD_RHYTHM_KEY] === 'string') ? SETTINGS.personal[JD_RHYTHM_KEY] : '';
}
/** 存的是跟預設不同的部分：{ "standup": { "t": "10:00" }, "project": { "on": false } }。壞掉的值退回預設。 */
function jdRhythm() {
  let saved = {};
  try {
    const v = jdRhythmRaw() ? JSON.parse(jdRhythmRaw()) : {};
    if (v && typeof v === 'object' && !Array.isArray(v)) saved = v;
  } catch { saved = {}; }
  return JD_SLOTS.map(s => {
    const x = saved[s.k] && typeof saved[s.k] === 'object' ? saved[s.k] : {};
    return { ...s, t: JD_HM.test(x.t || '') ? x.t : s.t, on: x.on !== false };
  }).sort((a, b) => a.t.localeCompare(b.t));
}
/** 收工前 30 分提醒（第 27 輪 · after J-02-b）：預設開；關掉後收工前 30 分鐘不自動換成「收工」分頁。 */
function jdRemindOn() {
  try { const v = jdRhythmRaw() ? JSON.parse(jdRhythmRaw()) : {}; return !(v && v.remind && v.remind.on === false); } catch { return true; }
}
function jdRhythmValue(slots) {
  const out = {};
  if (slots && slots.remind === false) out.remind = { on: false };
  for (const s of slots) {
    const d = JD_SLOTS.find(x => x.k === s.k);
    if (!d) continue;
    const x = {};
    if (JD_HM.test(s.t) && s.t !== d.t) x.t = s.t;
    if (s.on === false) x.on = false;
    if (Object.keys(x).length) out[s.k] = x;
  }
  return Object.keys(out).length ? JSON.stringify(out) : '';
}
/** 存回個人設定（只影響自己）。失敗就退回原本的節奏並說清楚。 */
async function jdSaveRhythm(slots) {
  const bad = slots.find(s => !JD_HM.test(s.t));
  if (bad) return toast('時間格式是 HH:MM，例如 09:30');
  const value = jdRhythmValue(slots);
  if (!SETTINGS || !SETTINGS.personal) {
    JD_RHYTHM_MEM = value;
    JD.adjust = null;
    jdPaintSide(); jdPaintHead();
    return toast('介面示例：節奏只在這一頁有效，重新整理會回到預設');
  }
  const previous = SETTINGS.personal[JD_RHYTHM_KEY];
  SETTINGS.personal[JD_RHYTHM_KEY] = value;
  JD.adjust = null;
  jdPaintSide(); jdPaintHead();
  try {
    const res = await fetch('/api/company/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: JD_RHYTHM_KEY, value }) });
    if (!res.ok) throw new Error(String(res.status));
    toast('已存：每天的節奏（只影響你自己）');
  } catch {
    SETTINGS.personal[JD_RHYTHM_KEY] = previous;
    jdPaintSide(); jdPaintHead();
    toast('節奏沒有存起來，已退回原本的時段');
  }
}

/** 一段節奏在某一天實際的狀態：done（附實際時間）、late／open（附件數），或 null＝沒有可判斷的事。 */
function jdSlotState(s, day) {
  const me = DB.me, today = day === TODAY;
  if (s.k === 'start') { const t = jcStartAt(me, day); return t ? { st: 'done', at: t } : null; }
  if (s.k === 'standup') {
    const d = jdStandupOf(me, day);
    if (!d) return null;
    return { st: 'done', at: d.createdAt && jcDayOf(d.createdAt) === day ? jdHM(d.createdAt) : '已寫' };
  }
  if (s.k === 'reply') {
    const replied = jcDayRows(day).filter(r => r.w === me && (r.text === '回覆請求' || r.text === '做出決定') && !jcLate(r)).map(r => r.t).sort();
    if (!today) return replied.length ? { st: 'done', at: replied[replied.length - 1] } : null;
    const late = rqLate().filter(r => r.to === me).length, wait = rqToMe().length;
    if (late) return { st: 'late', label: late + ' 件逾期' };
    if (wait) return { st: 'open', label: wait + ' 件待回' };
    return { st: 'done', at: replied[replied.length - 1] || '', label: '全部回了' };
  }
  if (s.k === 'close') { const t = DB.dayClose?.[me]?.[day]; return t ? { st: 'done', at: t } : null; }
  return null;
}
/** 那天自己的 Standup：日誌裡嵌著的那一張優先（舊資料的 day 不一定是 ISO 日期），其次是那天建立的。 */
function jdStandupOf(who, day) {
  const docs = DB.docObjects || [];
  for (const b of journals.team[who]?.[day]?.blocks || []) {
    if (b.t !== 'obj' || !b.obj || b.obj.ty !== 'doc_object') continue;
    const d = docs.find(x => x.id === b.obj.rid);
    if (d && d.type === 'standup') return d;
  }
  return docs.find(x => x.type === 'standup' && x.author === who && x.day === day) || null;
}
/** 每一列的顏色與右邊那個字。 */
function jdSlotView(s, day, now, state) {
  const today = day === TODAY, st = state;
  if (st && st.st === 'done') return { cls: 'done', right: st.at || st.label || '完成' };
  if (st && st.st === 'late') return { cls: 'late', right: st.label };
  if (st && st.st === 'open') return { cls: 'open', right: st.label };
  if (!today) return { cls: 'none', right: day < TODAY ? '沒有紀錄' : '' };
  if (s.t <= now) return s.k === 'project' ? { cls: 'past', right: '' } : { cls: 'miss', right: s.k === 'start' ? '還沒開始' : '還沒做' };
  return { cls: 'todo', right: '' };
}
function jdRhythmHtml() {
  const day = S.jday, today = day === TODAY, now = jdNowHM(), slots = jdRhythm().filter(s => s.on);
  let rows = '', nowShown = !today, nextShown = false;
  const nowLine = () => `<div class="jd-now" data-jd-now="${now}"><i></i><span>${now} 現在</span></div>`;
  for (const s of slots) {
    if (!nowShown && s.t > now) { rows += nowLine(); nowShown = true; }
    const v = jdSlotView(s, day, now, jdSlotState(s, day));
    if (v.cls === 'todo' && !nextShown) { v.cls = 'next'; v.right = '下一個'; nextShown = true; }
    rows += `<div class="jd-rh-row st-${v.cls}" data-jd-slot="${s.k}" tabindex="0" role="button" aria-label="${esc(s.t + ' ' + s.nm + (v.right ? '：' + v.right : ''))}"
      ${bind('mouseenter', (event, element) => jdSlotPop(s.k, element))} ${bind('mouseleave', () => jdPopLater())}
      ${bind('focus', (event, element) => jdSlotPop(s.k, element))} ${bind('blur', () => jdPopLater())}
      ${bind('click', (event, element) => jdSlotPop(s.k, element, true))} ${bind('keydown', (event, element) => jdSlotKey(s.k, event, element))} aria-haspopup="dialog">
      <span class="jd-rh-t">${s.t}</span><i class="jd-rh-dot"></i><span class="jd-rh-nm">${esc(s.nm)}</span><span class="jd-rh-a">${esc(v.right)}</span></div>`;
  }
  if (!nowShown) rows += nowLine();
  const head = `<div class="jd-sec-h"><span>${today ? '每天的節奏 · 今天' : '那天的節奏（實際）'}</span>${today ? `<button type="button" class="jd-link" data-jd-adjust ${jdKeep()} ${bind('click', () => { JD.adjust = JD.adjust ? null : Object.assign(jdRhythm().map(s => ({ k: s.k, t: s.t, on: s.on })), { remind: jdRemindOn() }); jdPaintSide(); })}>${JD.adjust ? '取消' : '調整'}</button>` : ''}</div>`;
  return `<section class="jc-sec jd-rh" aria-label="每天的節奏">${head}<div class="jd-rh-list">${rows || '<div class="rq-empty">節奏都關掉了</div>'}</div></section>`;
}
/** 個人節奏設定（after J-02-b）：浮在右側面板左邊的 popover「調整我的節奏 · 只影響你自己」；
    每列＝時間＋項目＋勾選，底下「收工前 30 分提醒」，左下「回到預設」、右下「儲存」。 */
function jdAdjustHtml() {
  const draft = JD.adjust;
  return `<div class="jd-adj jd-adj-pop" role="dialog" aria-label="調整我的節奏" ${bind('keydown', event => { if (event.key === 'Escape' && !event.isComposing) { event.preventDefault(); event.stopPropagation(); JD.adjust = null; jdPaintSide(); root.querySelector('#jdSide [data-jd-adjust]')?.focus(); } })}>
    <div class="jd-adj-h"><b>調整我的節奏</b><span>只影響你自己</span></div>
    ${draft.map((s, i) => {
      const d = JD_SLOTS.find(x => x.k === s.k);
      return `<label class="jd-adj-r"><input type="text" inputmode="numeric" maxlength="5" class="jd-adj-t" data-jd-adj-t="${s.k}" value="${esc(s.t)}" aria-label="${esc(d.nm)}的時間（HH:MM）" ${bind('input', (event, element) => { draft[i].t = element.value.trim(); })}><span>${esc(d.nm)}</span><input type="checkbox" data-jd-adj-on="${s.k}" ${s.on ? 'checked' : ''} aria-label="${esc(d.nm)}：開或關" ${bind('change', (event, element) => { draft[i].on = element.checked; })}></label>`;
    }).join('')}
    <label class="jd-adj-r jd-adj-rm"><span>收工前 30 分提醒</span><input type="checkbox" data-jd-adj-remind ${draft.remind !== false ? 'checked' : ''} ${bind('change', (event, element) => { draft.remind = element.checked; })}></label>
    <div class="jd-adj-f"><button type="button" class="jd-link" data-jd-adj-reset ${bind('click', () => { JD.adjust = Object.assign(JD_SLOTS.map(s => ({ k: s.k, t: s.t, on: true })), { remind: true }); jdPaintSide(); })}>回到預設</button><span class="sp"></span><button type="button" class="btn sm pri" data-jd-adj-save ${bind('click', () => jdSaveRhythm(JD.adjust || []))}>儲存</button></div>
  </div>`;
}

/* ---- hover 一格看明細（浮在面板左邊，不被側欄的捲動區裁掉）----
   點一下固定開著（再點一下或 Esc 收起）；鍵盤：Enter／空白固定並進到浮層，Tab 從那一格進到浮層的按鈕，
   浮層最後一顆再 Tab 回到下一格；Esc 收起並回到那一格。 */
let jdPopTimer = 0;
function jdPopEl() {
  let el = root.querySelector('#jdPop');
  if (!el) {
    root.insertAdjacentHTML('beforeend', '<div class="jd-pop" id="jdPop" role="dialog" hidden></div>');
    el = root.querySelector('#jdPop');
    el.addEventListener('mouseenter', () => { clearTimeout(jdPopTimer); }, { signal: controller.signal });
    el.addEventListener('mouseleave', () => jdPopLater(), { signal: controller.signal });
    el.addEventListener('focusin', () => { clearTimeout(jdPopTimer); }, { signal: controller.signal });
    el.addEventListener('focusout', e => { if (!el.contains(e.relatedTarget)) jdPopLater(); }, { signal: controller.signal });
    el.addEventListener('keydown', e => jdPopKey(e), { signal: controller.signal });
  }
  return el;
}
function jdPopHide() { clearTimeout(jdPopTimer); JD.pin = ''; const el = root.querySelector('#jdPop'); if (el) { el.hidden = true; el.innerHTML = ''; delete el.dataset.for; } }
function jdPopLater() { clearTimeout(jdPopTimer); if (JD.pin) return; jdPopTimer = setTimeout(jdPopHide, 180); }
function jdPopShow(key, html, anchor, side) {
  clearTimeout(jdPopTimer);
  const el = jdPopEl();
  el.dataset.for = key;
  el.innerHTML = html;
  el.hidden = false;
  const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: 0, right: 0, top: 0 };
  const w = el.offsetWidth || 320;
  const left = side === 'right' ? r.right + 8 : Math.max(8, r.left - w - 12);
  el.style.left = Math.round(left) + 'px';
  el.style.top = Math.round(Math.max(8, r.top - 8)) + 'px';
}
function jdPopFocusables() { return [...(root.querySelector('#jdPop:not([hidden])')?.querySelectorAll('button:not([disabled]), a[href], input, [tabindex="0"]') || [])]; }
function jdSlotRow(k) { return root.querySelector(`#jdSide [data-jd-slot="${CSS.escape(k)}"]`); }
function jdSlotPop(k, anchor, pin) {
  const key = 'slot:' + k, el = root.querySelector('#jdPop'), open = !!el && !el.hidden && el.dataset.for === key;
  if (pin) {
    // 點一下：固定開著；固定中再點一下才收起。
    if (open && JD.pin === key) return jdPopHide();
    JD.pin = key;
    if (open) { clearTimeout(jdPopTimer); return; }
  } else if (JD.quiet || (JD.pin && JD.pin !== key)) return;
  const s = jdRhythm().find(x => x.k === k);
  if (!s) return;
  const pinned = JD.pin;
  jdPopShow(key, jdSlotDetail(s), anchor, 'left');
  JD.pin = pinned;
}
/** 節奏格上的鍵盤：Enter／空白固定並進到浮層；Tab 進到浮層；Esc 收起。 */
function jdSlotKey(k, event, element) {
  if (event.isComposing) return;
  const key = 'slot:' + k, el = root.querySelector('#jdPop'), open = !!el && !el.hidden && el.dataset.for === key;
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    if (!(open && JD.pin === key)) jdSlotPop(k, element, true);
    const first = jdPopFocusables()[0];
    if (first) first.focus();
    return;
  }
  if (event.key === 'Tab' && !event.shiftKey && open) {
    const first = jdPopFocusables()[0];
    if (first) { event.preventDefault(); clearTimeout(jdPopTimer); first.focus(); }
    return;
  }
  if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); jdPopHide(); }
}
/** 把焦點還給那一格，但不要因為 focus 又把浮層打開。 */
function jdQuietFocus(el) {
  if (!el) return;
  JD.quiet = true;
  try { el.focus(); } finally { JD.quiet = false; }
}
function jdPopKey(e) {
  const el = root.querySelector('#jdPop');
  const key = el?.dataset.for || '';
  const row = key.startsWith('slot:') ? jdSlotRow(key.slice(5)) : null;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); jdPopHide(); jdQuietFocus(row); return; }
  if (e.key !== 'Tab' || !row) return;
  const list = jdPopFocusables(), i = list.indexOf(shadow.activeElement);
  if (e.shiftKey && i <= 0) { e.preventDefault(); row.focus(); return; }
  if (!e.shiftKey && i === list.length - 1) {
    e.preventDefault();
    let next = row.nextElementSibling;
    while (next && !next.hasAttribute('data-jd-slot')) next = next.nextElementSibling;
    jdPopHide();
    if (next) next.focus(); else jdQuietFocus(row);
  }
}
/* 固定開著的浮層：點到浮層與那一格以外的地方就收起。 */
root.addEventListener('mousedown', e => {
  if (!JD.pin) return;
  const t = e.composedPath ? e.composedPath()[0] : e.target;
  if (t && t.closest && (t.closest('#jdPop') || t.closest('[data-jd-slot]'))) return;
  jdPopHide();
}, { capture: true, signal: controller.signal });
function jdReqRow(r) {
  const mine = r.to === DB.me, late = rqState(r) === 'late';
  const who = mine ? (r.kind === 'decision' ? person(r.from) + ' 的決策卡' : person(r.from) + ' 問你') : '你問 ' + rqName(r.to);
  const pill = !rqPending(r) ? '' : late ? `<span class="rq-pill late">逾期 ${rqOver(r)}</span>` : `<span class="rq-pill ${mine ? 'ask' : 'wait'}">剩 ${rqLeft(r)}</span>`;
  return `<button type="button" class="jd-pop-r" data-jd-req="${esc(r.id)}" ${bind('click', () => { jdPopHide(); rqJump(r.id); })}><span class="jd-pop-x"><b>${esc(rqText(r))}</b><em>${esc(who)}</em></span>${pill}</button>`;
}
function jdSlotDetail(s) {
  const day = S.jday, today = day === TODAY;
  const head = (extra) => `<div class="jd-pop-h"><b>${s.t} ${esc(s.nm)}</b>${extra ? `<span>${extra}</span>` : ''}</div>`;
  if (s.k === 'start') {
    const rows = Object.keys(DB.people).map(w => { const t = jcStartAt(w, day); return `<div class="jd-pop-l"><span>${rqAv(w)} ${esc(person(w))}</span><span class="${t ? 'ok' : ''}">${t || (today ? '尚未開始' : '沒有紀錄')}</span></div>`; }).join('');
    return head(today ? '打第一個字就記為開始一天' : '') + rows;
  }
  if (s.k === 'standup') {
    const d = jdStandupOf(DB.me, day);
    if (d) return head('') + `<button type="button" class="jd-pop-r" ${bind('click', () => { jdPopHide(); jdJumpStandup(d.id); })}><span class="jd-pop-x"><b>${esc(docObjectName(d))}</b><em>點一下跳到那一行</em></span></button>`;
    return head('') + `<div class="jd-pop-e">${today ? '今天還沒寫 Standup' : '那天沒有寫 Standup'}</div>` + (today ? `<div class="jd-pop-f"><button type="button" class="btn sm pri" ${bind('click', () => { jdPopHide(); jdWriteStandup(); })}>寫 Standup</button></div>` : '');
  }
  if (s.k === 'reply') {
    if (!today) return head('回覆追蹤一律依今天計算') + `<div class="jd-pop-e">那天回覆了 ${jcDayRows(day).filter(r => r.w === DB.me && (r.text === '回覆請求' || r.text === '做出決定')).length} 件</div>`;
    const list = [...rqLate(), ...rqToMe().filter(r => rqState(r) !== 'late'), ...rqFromMe().filter(r => rqState(r) !== 'late')];
    return head(`規則：${WARN_HOURS}h 提醒、${REPLY_HOURS}h 逾期`) + (list.map(jdReqRow).join('') || '<div class="jd-pop-e">沒有待回的請求</div>');
  }
  if (s.k === 'project') {
    const todays = rqTodayOpen(), ags = agOpenToday();
    const rows = ags.map(d => `<button type="button" class="jd-pop-r" ${bind('click', () => { jdPopHide(); openDocPage(d.id); })}><span class="jd-pop-x"><b>${esc(docObjectName(d))}</b><em>${agIsTask(d) ? '任務' : '議題'} · ${esc(agDueLabel(agState(d).due))}</em></span></button>`).join('')
      + todays.map(t => `<button type="button" class="jd-pop-r" ${bind('click', () => { jdPopHide(); jdJumpTodayIssue(t); })}><span class="jd-pop-x"><b>${esc(rqTodayText(t))}</b><em>今日議題${t.deferred ? ' · 從昨天帶來' : ''}</em></span></button>`).join('');
    return head('今天要推進的事') + (rows || '<div class="jd-pop-e">這一段沒有排定的事</div>');
  }
  if (s.k === 'close') {
    const at = DB.dayClose?.[DB.me]?.[day], blockers = today ? rqBlockers().length : 0;
    return head('收工檢查在訊號') + `<div class="jd-pop-e">${at ? '已於 ' + at + ' 收工' : today ? (blockers ? `還有 ${blockers} 件逾期要先處理` : '可以收工') : '那天沒有收工紀錄'}</div>`
      + (today ? `<div class="jd-pop-f"><button type="button" class="btn sm${blockers ? '' : ' pri'}" data-jd-close ${bind('click', () => { jdPopHide(); jdGoClose(); })}>去收工檢查</button></div>` : '');
  }
  return head('');
}

/* ---- 節奏的動作 ---- */
function jdFocusDoc() {
  if (S.wb !== 'journal' || S.tab !== 0) { S.jday = TODAY; nav('journal', 0); }
  const last = [...root.querySelectorAll('#doc .eb-tx')].pop();
  if (last) { last.focus(); last.scrollIntoView?.({ block: 'nearest' }); }
}
function jdWriteStandup() {
  if (S.wb !== 'journal' || S.tab !== 0 || S.jday !== TODAY) jdGoDay(TODAY);
  jdInsertTemplate('standup');
}
/** 直接把模板物件（Standup、1:1、會議紀錄）接在今天日誌的最後，跟 # 召喚走同一條路（createDocObject＋commit）。 */
function jdInsertTemplate(k) {
  if (!canWriteJournal() || typeof TPL === 'undefined' || !TPL[k]) return;
  const arr = blks();
  syncAll();
  snap();
  const docObj = createDocObject(k, S.jday || TODAY, TPL[k], arr);
  const last = arr[arr.length - 1];
  const block = { id: newBid(), t: 'obj', ind: 0, obj: { ty: 'doc_object', rid: docObj.id } };
  if (last && TEXTY(last.t) && last.t === 'p' && !String(last.text || '').trim() && !last.req && !last.today) arr.splice(arr.length - 1, 1, block);
  else arr.push(block);
  if (jcStart()) opTouch();
  commit('create', '日誌物件', TPL[k].h, () => [`建立 <b>${TPL[k].h}</b> 獨立物件卡片`]);
  render();
}
/** 早上還沒開始（J-02 -b）：畫布上方「今天還沒寫」＋三列模板（與 # 選單的模板同一份）；打第一個字就記為開始一天。 */
const JD_START_TPL = [['standup', 'Standup', ''], ['1on1', '1:1 檢核', ''], ['meeting', '會議紀錄', '有會議再開']];
function jdStartHtml() {
  if (S.jday !== TODAY || jcStartAt(DB.me, TODAY)) return '';
  const blocks = jdoc()?.blocks || [];
  if (blocks.some(b => b.t === 'obj' || String(b.text || '').trim())) return '';
  const start = (jdRhythm().find(s => s.k === 'start' && s.on) || {}).t || '09:00';
  const peer = jcPeer();
  const ds = (k, d) => d || (k === '1on1' && peer ? `跟 ${jcShort(peer)} 的固定一對一` : (TPL[k].secs || []).join(' / '));
  const tpl = JD_START_TPL.filter(([k]) => typeof TPL !== 'undefined' && TPL[k]);
  return `<div class="jd-start" contenteditable="false"><h3>今天還沒寫</h3><p>一打字就是「開始一天」，時間記在右側節奏的 ${esc(start)} 那一格。</p>${tpl.map(([k, nm, d]) => `<button type="button" class="jd-start-r" data-jd-tpl="${k}" ${bind('click', () => jdInsertTemplate(k))}>${svg('fileLc', 15)}<b>${esc(nm)}</b><span>${esc(ds(k, d))}</span><em>#${esc(k)}</em></button>`).join('')}</div>`;
}
function jdJumpStandup(id) {
  const b = (jdoc()?.blocks || []).find(x => x.t === 'obj' && x.obj && x.obj.rid === id);
  const el = b && root.querySelector('#doc .eb[data-id="' + CSS.escape(b.id) + '"]');
  if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('rq-flash'); }
  else openDocPage(id);
}
function jdJumpTodayIssue(t) {
  const b = typeof rqTodayBlock === 'function' ? rqTodayBlock(t) : null;
  if (t.day && t.day !== S.jday && /^\d{4}-\d{2}-\d{2}$/.test(t.day)) jdGoDay(t.day);
  const el = b && root.querySelector('#doc .eb[data-id="' + CSS.escape(b.id) + '"]');
  if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('rq-flash'); }
}
/** 收工的家在訊號（Owner #6）：日誌只放入口。 */
function jdGoClose() {
  if (typeof srGo === 'function') return srGo('close');
  rqOpenClose();
}

/* ------------------------------------------------------------------ */
/* J-02 小提示：固定規則，一次一則，不用 AI                             */
/* ------------------------------------------------------------------ */
function jdTips() {
  if (S.jday !== TODAY || space !== 'team') return [];
  const out = [], now = Date.now();
  // ① 逾期：要我回的、我問了對方還沒回的
  for (const r of rqLate()) {
    const mine = r.to === DB.me;
    out.push({
      id: 'late:' + r.id, kind: 'late',
      text: mine ? `${person(r.from)} 問「${rqText(r)}」已逾期 ${rqOver(r)}；有逾期不能收工。` : `你問 ${rqName(r.to)}「${rqText(r)}」已逾期 ${rqOver(r)} 沒回，要追蹤。`,
      main: mine ? ['回覆 ' + jcShort(r.from), () => rqJump(r.id, true)] : ['追蹤回覆', () => rqNudge(r.id)],
      jump: () => rqJump(r.id)
    });
  }
  const ags = agOpenToday();
  // 逾期的任務也算 ①（排在請求之後）
  for (const d of ags.filter(agOverdue)) out.push({ id: 'ag:' + d.id, kind: 'late', text: `任務「${docObjectName(d)}」已逾期。`, main: ['開啟', () => openDocPage(d.id)] });
  // ② 今天到期：今日議題（含從昨天帶來的）、今天到期的任務與議題物件
  for (const t of rqTodayOpen()) out.push({ id: 'today:' + t.id, kind: 'today', text: `今日議題「${rqTodayText(t)}」今天要處理${t.deferred ? '（從昨天帶來）' : ''}。`, main: ['標記完成', () => rqCompleteToday(t.id)], jump: () => jdJumpTodayIssue(t) });
  for (const d of ags.filter(d => !agOverdue(d))) out.push({ id: 'ag:' + d.id, kind: 'today', text: `${agIsTask(d) ? '任務' : '議題'}「${docObjectName(d)}」今天到期。`, main: ['開啟', () => openDocPage(d.id)] });
  // ③ 等你回覆（還沒逾期）
  for (const r of rqToMe().filter(r => rqState(r) !== 'late')) out.push({ id: 'ask:' + r.id, kind: 'ask', text: `${person(r.from)} 在等你回覆「${rqText(r)}」，還剩 ${rqLeft(r)}。`, main: ['回覆', () => rqJump(r.id, true)], jump: () => rqJump(r.id) });
  // ④ 還沒做的節奏：時間到了還沒做（回覆請求由 ①③ 涵蓋；專案時段沒有完成與否）
  const nowHM = jdNowHM();
  const RH = {
    start: s => [`${s.t} 該開始一天了：在日誌寫下第一行。`, ['開始寫', () => jdFocusDoc()]],
    standup: s => [`${s.t} 的 Standup 還沒寫。`, ['寫 Standup', () => jdWriteStandup()]],
    close: s => [`${s.t} 收工時間到了：到收工檢查結束今天。`, ['去收工檢查', () => jdGoClose()]]
  };
  for (const s of jdRhythm()) {
    if (!s.on || s.t > nowHM || !RH[s.k]) continue;
    const st = jdSlotState(s, TODAY);
    if (st && st.st === 'done') continue;
    const [text, main] = RH[s.k](s);
    out.push({ id: 'rh:' + s.k + ':' + TODAY, kind: 'rhythm', text, main });
  }
  return out.filter(t => !(JD.snooze[t.id] > now));
}
function jdTipHtml() {
  const tips = jdTips();
  if (!tips.length) return '';
  const i = ((JD.tipAt % tips.length) + tips.length) % tips.length, t = tips[i];
  return `<section class="jd-tip k-${t.kind}" data-jd-tip="${esc(t.id)}" aria-label="小提示">
    <div class="jd-tip-h">${svg('flagLc', 13)}<b>小提示</b>${tips.length > 1 ? `<button type="button" class="jd-tip-n" data-jd-tip-next aria-label="下一則小提示" ${jdKeep()} ${bind('click', () => { JD.tipAt = i + 1; jdPaintSide(); })}>${i + 1} / ${tips.length} ${svg('chevronRight', 11)}</button>` : ''}</div>
    <div class="jd-tip-x">${esc(t.text)}</div>
    <div class="jd-tip-a"><button type="button" class="btn sm pri" data-jd-tip-main ${bind('click', () => t.main[1]())}>${esc(t.main[0])}</button>${t.jump ? `<button type="button" class="btn sm jd-ghost" data-jd-tip-jump title="到發問的那一天、那一行（回覆框在今天）" ${bind('click', () => t.jump())}>跳到那一行</button>` : ''}<button type="button" class="btn sm jd-ghost" data-jd-tip-later title="一小時後再提醒" ${jdKeep()} ${bind('click', () => { JD.snooze[t.id] = Date.now() + JD_SNOOZE_MS; jdPaintSide(); })}>稍後提醒</button></div>
  </section>`;
}

/* ------------------------------------------------------------------ */
/* 右側面板：今天（那天）／回覆／（窄螢幕）同事                          */
/* ------------------------------------------------------------------ */
function jdSideHtml() {
  const narrow = jdNarrow(), peer = jcPeer(), past = S.jday !== TODAY;
  let tab = JD.side;
  if (tab === 'peer' && !(narrow && peer)) tab = 'today';
  const late = rqLate().length, pend = late + rqToMe().filter(r => rqState(r) !== 'late').length;
  const closing = jsCloseMode();
  const tabs = [['today', closing ? '收工' : past ? '那天' : '今天', ''], ['reply', '回覆', pend ? `<em class="${late ? 'warn' : ''}" title="${late} 件逾期">${pend}</em>` : ''], ['insp', '檢查器', ''], ['ai', 'AI', '']];
  if (narrow && peer) tabs.push(['peer', jcShort(peer), '']);
  return `<aside class="jc-side jd-side" id="jdSide" data-jd-tab="${tab}">
    <div class="jd-stabs" role="tablist" aria-label="右側面板">${tabs.map(([k, l, b]) => `<button type="button" role="tab" class="jd-stab${k === tab ? ' on' : ''}" aria-selected="${k === tab}" data-jd-stab="${k}" ${jdKeep()} ${bind('click', () => jdSetSide(k))}>${esc(l)}${b}</button>`).join('')}</div>
    <div class="jc-side-b" data-jd-pane="today"${tab === 'today' ? '' : ' hidden'}>${jdTodayPane(closing ? jsClosePane() : jsClosedLine())}</div>
    <div class="jc-side-b" data-jd-pane="reply"${tab === 'reply' ? '' : ' hidden'}>${past ? `<div class="jd-past">${svg('clock', 13)}<span>回覆追蹤與今日議題依今天計算</span></div>` : ''}${rqSideBody()}</div>
    <div class="jc-side-b jo-insp" data-jd-pane="insp"${tab === 'insp' ? '' : ' hidden'}>${joInspPane()}</div>
    <div class="jc-side-b js-side-b" data-jd-pane="ai"${tab === 'ai' ? '' : ' hidden'}>${tab === 'ai' ? jsAiPane() : ''}</div>
    ${narrow && peer ? `<div class="jc-side-b jd-side-peer" data-jd-pane="peer"${tab === 'peer' ? '' : ' hidden'}>${jcPeerColumn(peer)}</div>` : ''}
    ${JD.adjust && tab === 'today' && !past ? jdAdjustHtml() : ''}
  </aside>`;
}
/** close：收工分頁（J-14，收工前 30 分鐘起）或「已於 HH:MM 收工」那一行，接在小提示後面。 */
function jdTodayPane(close = '') {
  const day = S.jday, today = day === TODAY, objs = jcObjects();
  const note = today ? '' : `<div class="jd-past">${svg('clock', 13)}<span>你在看 ${jdMD(day)}（${day < TODAY ? '過去' : '之後'}）。回覆追蹤一律依今天計算，在「回覆」分頁。</span></div>`;
  const objRows = objs.map(({ who, line, o }) => { const [nm, cls] = jcObjChip(o); return `<button class="jc-obj" ${bind('click', () => objJump(o.ty, o.rid))}><span class="chip ${cls}">${nm}</span><span class="jc-obj-t" title="${esc(jcObjName(o))}">${esc(jcObjName(o))}</span><span class="jc-obj-s">${esc(jcShort(who))} L${line}</span></button>`; }).join('');
  const ctx = `<section class="jc-sec jd-ctx"><div class="jd-sec-h"><span>${today ? '今日脈絡' : '那天的脈絡'}（實際發生的）</span><button type="button" class="jd-link" data-jd-ctx ${jdKeep()} ${bind('click', () => { JD.ctx = !JD.ctx; jdPaintSide(); })}>${JD.ctx ? '收合' : '展開'}</button></div>${JD.ctx ? jcTimeline() : ''}</section>`;
  const born = `<section class="jc-sec"><div class="jd-sec-h"><span>${today ? '今天誕生的物件' : '那天誕生的物件'}</span><em>${objs.length || ''}</em></div>${objRows || '<div class="rq-empty">沒有</div>'}</section>`;
  // 過去那天（after J-03-b）：節奏實際、脈絡與事後補記、那天的統計（第 6 輪 carry「那天物件」）、那天誕生的物件；
  // 那天頁面上有貼紙時，「正在做／完成的小事」照樣列出、只列那一天的（從「從昨天帶來」點過去就是看這個）；
  // 那天一張貼紙都沒有就不畫兩個空區（after J-03-b 那天沒有貼紙）。
  if (!today) {
    const stk = stkDayLines().length || stkDoingLines().length ? stkCockpitHtml() : '';
    return note + jdRhythmHtml() + ctx + jcStats(objs) + stk + born;
  }
  return note + jdTipHtml() + close + jdRhythmHtml() + ctx + jcStats(objs) + stkCockpitHtml() + born;
}

/* ------------------------------------------------------------------ */
/* 日期列：膠囊、並排｜專注、左樹開關                                   */
/* ------------------------------------------------------------------ */
function jdCapHtml() {
  const day = S.jday, start = jcStartAt(DB.me, day), closed = DB.dayClose?.[DB.me]?.[day];
  const plan = jdRhythm().find(s => s.k === 'close' && s.on);
  const a = start ? start + ' 開始' : day === TODAY ? '尚未開始' : '沒有開始紀錄';
  const b = closed ? closed + ' 收工' : plan && day === TODAY ? plan.t + ' 收工' : '';
  const summary = jdRhythm().filter(s => s.on).map(s => { const st = jdSlotState(s, day); return s.t + ' ' + s.nm + (st && st.st === 'done' && st.at ? '（' + st.at + '）' : st && st.label ? '（' + st.label + '）' : ''); }).join('\n');
  return `<button type="button" class="jd-cap${start ? ' on' : ''}" data-jd-cap title="${esc(summary)}" aria-label="${esc(a + (b ? ' · ' + b : '') + '：打開每天的節奏')}" ${jdKeep()} ${bind('click', () => { JD.side = 'today'; if (day === TODAY && jsCloseDue()) JSH.closeOpen = true; jdPaintSide(); root.querySelector('#jdSide .jd-rh')?.scrollIntoView?.({ block: 'nearest' }); })}>${esc(a)}${b ? ' · ' + esc(b) : ''}</button>`;
}
function jdPaintHead() {
  const rule = root.querySelector('#wbRule');
  if (rule && S.wb === 'journal' && space === 'team' && S.tab === 0) rule.innerHTML = jdCapHtml();
}
function jdHeadExtras() {
  const head = root.querySelector('.wbhead');
  if (!head) return;
  root.querySelector('#wbName')?.insertAdjacentHTML('beforebegin', `<button type="button" class="btn sm jc-ico jd-head-x jd-tree-b${JD.tree ? ' on' : ''}" aria-label="${JD.tree ? '收起左樹' : '打開左樹'}" aria-pressed="${JD.tree}" title="左樹：最近三天、團隊、回顧" ${jdKeep()} ${bind('click', () => jdToggleTree())}>${svg('panelLeft', 14)}</button>`);
  head.insertAdjacentHTML('beforeend', `<div class="jd-seg jd-head-x" role="group" aria-label="視圖">
    <button type="button" class="${JD.view === 'side' ? 'on' : ''}" aria-pressed="${JD.view === 'side'}" data-jd-view="side" title="自己＋同事並排" ${jdKeep()} ${bind('click', () => jdSetView('side'))}>並排</button>
    <button type="button" class="${JD.view === 'focus' ? 'on' : ''}" aria-pressed="${JD.view === 'focus'}" data-jd-view="focus" title="收起同事欄（⌘\\）" ${jdKeep()} ${bind('click', () => jdSetView('focus'))}>專注</button>
  </div>`);
}

/* ------------------------------------------------------------------ */
/* J-03 日期：解析、日曆摘要、跳到輸入、⌘K、來源條                       */
/* ------------------------------------------------------------------ */
const JD_WD = '日一二三四五六';
function jdIso(y, m, d) {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : '';
}
/** 打字跳日期：9/24、2026-09-24、9月24日、今天、昨天、前天、-3、3天前、上週五、週一。不是日期就回空字串。 */
function jdParseDay(raw, base = TODAY) {
  const q = String(raw || '').trim().replace(/\s+/g, '').replace(/^(跳到|到)/, '');
  if (!q) return '';
  const by = +base.slice(0, 4);
  let m;
  if (/^(今天|今日)$/.test(q)) return base;
  if (/^(昨天|昨日)$/.test(q)) return dadd(base, -1);
  if (q === '前天') return dadd(base, -2);
  if (q === '明天') return dadd(base, 1);
  if (q === '後天') return dadd(base, 2);
  if ((m = q.match(/^([+-])(\d{1,3})天?$/))) return dadd(base, (m[1] === '-' ? -1 : 1) * +m[2]);
  if ((m = q.match(/^(\d{1,3})天(前|後)$/))) return dadd(base, (m[2] === '前' ? -1 : 1) * +m[1]);
  if ((m = q.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/))) return jdIso(+m[1], +m[2], +m[3]);
  if ((m = q.match(/^(\d{1,2})[/.月](\d{1,2})[日號]?$/))) return jdIso(by, +m[1], +m[2]);
  if ((m = q.match(/^(上上|上|這|本|下)?(週|周|星期|禮拜)([一二三四五六日天])$/))) {
    const wd = m[3] === '天' ? 0 : JD_WD.indexOf(m[3]);
    const bw = (new Date(base + 'T00:00:00Z').getUTCDay() + 6) % 7, tw = (wd + 6) % 7;
    return dadd(base, tw - bw + ({ 上上: -14, 上: -7, 下: 7 }[m[1]] || 0));
  }
  return '';
}
/** 日曆的「跳到…」也收關鍵字：有「補光燈」的那天＝最近一天兩人日誌裡有那個字的。 */
function jdJumpResolve(raw) {
  const day = jdParseDay(raw);
  if (day) return { day, why: '' };
  const kw = String(raw || '').trim().replace(/^有/, '').replace(/的那天$|那天$/, '').replace(/^[「『"]|[」』"]$/g, '').trim();
  if (!kw) return null;
  const hits = new Set();
  for (const w of Object.keys(DB.people)) {
    const book = journals.team[w] || {};
    for (const d of Object.keys(book)) if ((book[d]?.blocks || []).some(b => String(b.text || '').includes(kw))) hits.add(d);
  }
  const days = [...hits].filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  return days.length ? { day: days[days.length - 1], why: `有「${kw}」` } : null;
}
function jdJumpInputHtml() {
  return `<div class="jd-jump">${svg('search', 13)}<input type="text" data-jd-jump placeholder="跳到…　9/3、上週五、-3、有「補光燈」的那天" aria-label="跳到某一天" autocomplete="off" spellcheck="false"
    ${bind('input', (event, element) => jdJumpPreview(element))}
    ${bind('keydown', (event, element) => { if (event.isComposing) return; if (event.key === 'Enter') { event.preventDefault(); const hit = jdJumpResolve(element.value); if (hit) jdGoDay(hit.day); else jdJumpPreview(element, true); } if (event.key === 'Escape') { event.preventDefault(); jcClosePicker(); } })}><span class="jd-jump-p" data-jd-jump-p></span></div>`;
}
function jdJumpPreview(input, miss) {
  const out = root.querySelector('[data-jd-jump-p]');
  if (!out) return;
  const hit = jdJumpResolve(input.value);
  out.textContent = hit ? '→ ' + jdMD(hit.day) + ' ' + jcWeek(hit.day) + (hit.why ? ' · ' + hit.why : '') : (miss || input.value.trim() ? '找不到這一天' : '');
  out.classList.toggle('miss', !hit && !!input.value.trim());
}
/** 誰寫過那一天（日曆上的兩色點）。 */
function jdWrittenBy(day) {
  return Object.keys(DB.people).filter(w => (journals.team[w]?.[day]?.blocks || []).some(b => b.t === 'obj' || String(b.text || '').trim() || (b.refs && b.refs.length)));
}
function jdDaySummary(day) {
  const parts = [];
  let objs = 0, first = '';
  for (const w of Object.keys(DB.people)) {
    const blocks = journals.team[w]?.[day]?.blocks || [];
    const lines = blocks.filter(b => TEXTY(b.t) && String(b.text || '').trim()).length;
    const o = blocks.filter(b => b.t === 'obj' && b.obj);
    objs += o.length;
    if (lines || o.length) parts.push(`${jcShort(w)} ${lines} 行`);
    if (!first) {
      const b = blocks.find(x => (TEXTY(x.t) && String(x.text || '').trim()) || (x.t === 'obj' && x.obj));
      if (b) first = b.t === 'obj' ? jcObjName(b.obj) : b.text.trim();
    }
  }
  if (objs) parts.push(`物件 ${objs}`);
  return { line: parts.join(' · ') || '那天沒有人寫', first };
}
function jdDayPop(day, anchor) {
  const s = jdDaySummary(day);
  jdPopShow('day:' + day, `<div class="jd-pop-h"><b>${jdMD(day)} ${jcWeek(day)}</b></div><div class="jd-pop-e">${esc(s.line)}</div>${s.first ? `<div class="jd-pop-q">「${esc(s.first.length > 40 ? s.first.slice(0, 40) + '…' : s.first)}」</div>` : ''}`, anchor, 'right');
}
/** 換到某一天（⌘K、日曆跳到、左樹最近）：先存草稿，換日不丟未存內容。 */
function jdGoDay(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) return;
  saveJournalDraft();
  jcPickerOn = false;
  JD.arrive = null;
  jcLineOpen = '';
  S.jday = day;
  if (S.wb !== 'journal' || S.tab !== 0) nav('journal', 0);
  else render();
}

/* ---- ⌘K 打日期（Owner #17：不另設 ⌘G）---- */
const jdBaseFilterCmdk = filterCmdk;
filterCmdk = function (q) {
  cmdkItems = cmdkItems.filter(i => !i.jdDay);
  const day = jdParseDay(q);
  if (day) cmdkItems.unshift({ g: '日期', t: '日誌 ' + day + ' ' + jcWeek(day) + (day === TODAY ? '（今天）' : ''), h: String(q).trim(), ic: 'journal', jdDay: day, run: () => jdGoDay(day) });
  return jdBaseFilterCmdk(q);
};
(function jdCmdkHint() {
  const input = root.querySelector('#cmdkInput');
  if (input) input.placeholder = '搜尋物件、輸入「新增」開始建立，或打日期（9/24、上週五）跳到那天的日誌…';
})();

/* ---- 從別處跳進某天某一行：閃一下、上方一條「從哪裡來 · 返回」---- */
function jdArriveHtml() {
  const a = JD.arrive;
  if (!a) return '';
  return `<div class="jd-from" role="status" data-jd-from>${svg('link', 13)}<span class="jd-from-t">從「${esc(a.from)}」跳來${a.what ? ' · ' + esc(a.what) : ''}</span><span class="sp"></span>${a.back ? `<button type="button" class="jd-link" data-jd-back ${bind('click', () => { const back = a.back; JD.arrive = null; back(); })}>${esc(a.backLabel || '返回')}</button>` : ''}<button type="button" class="jd-x" aria-label="關閉來源條" ${bind('click', () => { JD.arrive = null; jdRender(); })}>${svg('x', 12)}</button></div>`;
}
function jdFlash(bid) {
  if (!bid) return null;
  const q = CSS.escape(bid);
  const el = root.querySelector(`#doc .eb[data-id="${q}"], #jcPeer [data-jc-bid="${q}"]`);
  if (!el) return null;
  el.scrollIntoView?.({ block: 'center' });
  el.classList.add('rq-flash', 'jd-target');
  setTimeout(() => el.classList.remove('rq-flash'), 1500);
  return el;
}
/** 從某處跳到某天某一行。who 不是自己時並排那個人（窄螢幕就打開右側的同事分頁）。 */
function jdGoLine(day, who, bid, arrive) {
  saveJournalDraft();
  if (space !== 'team' && typeof switchSpace === 'function') switchSpace('team');
  closeDrawer(true);
  journalAuthor = DB.me;
  if (who && who !== DB.me && DB.people[who]) { JD.peer = who; JD.view = 'side'; if (jdNarrow()) JD.side = 'peer'; }
  jcPickerOn = false;
  jcLineOpen = '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(day || '')) S.jday = day;
  JD.arrive = arrive ? { ...arrive, bid } : null;
  nav('journal', 0);
  return jdFlash(bid);
}
/** 呼叫端不在「日誌 › 今天」時，記下回去的路。 */
function jdBackTo() {
  const wb = S.wb, tab = S.tab, w = WB.find(x => x.id === wb);
  if (wb === 'journal' && tab === 0) return null;
  const nm = w ? (wb === 'journal' ? (w.tabs[tab] || w.nm) : w.nm) : '上一頁';
  return { from: nm, back: () => nav(wb, tab), backLabel: '返回' + nm };
}

// 物件索引「回到來源那一行」
const jdBaseOiJump = oiJump;
oiJump = function (rid) {
  const s = oiSourceIndex()[rid];
  if (!s || s.docId) return jdBaseOiJump(rid);
  const r = oiRows().find(x => x.id === rid);
  const back = jdBackTo() || { from: '物件索引', back: () => nav('journal', 2), backLabel: '返回物件索引' };
  if (!jdGoLine(s.day, s.who, s.bid, { ...back, what: (r ? `${r.tyNm} ${r.code || ''} 的來源行` : '來源行') + ' L' + s.line })) toast('已跳到 ' + jdMD(s.day) + '；那一行已不在');
};
// AI 對話裡的日誌引用
const jdBaseJaJump = jaJumpLine;
jaJumpLine = function (day, author, bid) {
  const back = jdBackTo() || {};
  const line = (journals.team[author]?.[day]?.blocks || []).findIndex(b => b.id === bid);
  if (!jdGoLine(day, author, bid, { from: back.from === 'AI' ? 'AI 引用' : (back.from || 'AI 引用'), back: back.back, backLabel: back.backLabel, what: person(author) + ' 的那一行' + (line >= 0 ? ' L' + (line + 1) : '') })) toast('已跳到 ' + jdMD(day) + '；那一行已不在');
};
// 訊號（詢問與回覆、通知…）「跳到那一行」：原本的定位與閃爍照舊，多一條來源條
const jdBaseRqJump = rqJump;
rqJump = function (id, reply) {
  const back = jdBackTo(), r = rqFind(id);
  const out = jdBaseRqJump(id, reply);
  // 落地之後才掛來源條，而且只插那一條：整頁重畫會把剛標上的閃爍與捲動位置洗掉。
  if (back && r && S.wb === 'journal' && S.tab === 0 && space === 'team') {
    JD.arrive = { ...back, what: (reply ? '回覆' : '詢問') + '「' + rqText(r).slice(0, 24) + '」' + (reply ? '' : '的來源行'), bid: reply ? '' : r.blockId };
    jdPaintArrive();
  }
  return out;
};
function jdPaintArrive() {
  const canvas = root.querySelector('.jd-canvas');
  if (!canvas) return;
  canvas.querySelector('[data-jd-from]')?.remove();
  canvas.insertAdjacentHTML('afterbegin', jdArriveHtml());
  if (JD.arrive && JD.arrive.bid) root.querySelector(`#doc .eb[data-id="${CSS.escape(JD.arrive.bid)}"], #jcPeer [data-jc-bid="${CSS.escape(JD.arrive.bid)}"]`)?.classList.add('jd-target');
}

/* ------------------------------------------------------------------ */
/* 鍵盤：← → 換天、T 回今天、⌘\ 專注（編輯中不攔字）                    */
/* ------------------------------------------------------------------ */
doc.addEventListener('keydown', e => {
  if (!active || S.wb !== 'journal' || S.tab !== 0 || space !== 'team') return;
  if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key === '\\') {
    e.preventDefault();
    jdSetView(JD.view === 'side' ? 'focus' : 'side');
    return;
  }
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || jdBusy()) return;
  // 停靠在右側的檢查器（第 7 輪）不擋 ← → T；焦點在檢查器裡時才不攔。
  if (root.querySelector('#modalWrap.on, #cmdkWrap.on, #summon.on, #formModalWrap.on:not(.jo-dock), #drawer.on:not(.jo-dock)')) return;
  if (shadow.activeElement?.closest?.('#drawer, #formModalWrap')) return;
  if (e.key === 'ArrowLeft') { e.preventDefault(); jcShift(-1); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); jcShift(1); }
  else if (e.key === 't' || e.key === 'T') { e.preventDefault(); jcToday(); }
  else if (e.key === 'Escape' && jcPickerOn) { e.preventDefault(); jcClosePicker(); }
}, { signal: controller.signal });

/* ---- 組合：標題列、橫幅、計時器 ---- */
const jdBaseEnhance = enhanceView;
enhanceView = function () {
  jdBaseEnhance();
  root.querySelectorAll('.jd-head-x').forEach(e => e.remove());
  jdPopHide();
  const on = S.wb === 'journal' && space === 'team' && S.tab === 0;
  if (!on) { JD.arrive = null; JD.swap = false; return; }
  // 全站逾期橫幅在日誌裡不另佔一列：合併進小提示與「回覆」分頁的紅色計數（J-01）。
  const alarm = root.querySelector('#rqAlarm');
  if (alarm) alarm.innerHTML = '';
  jdPaintHead();
  jdHeadExtras();
  JD.narrow = jdNarrow();
  if (JD.arrive && JD.arrive.bid) root.querySelector(`#doc .eb[data-id="${CSS.escape(JD.arrive.bid)}"], #jcPeer [data-jc-bid="${CSS.escape(JD.arrive.bid)}"]`)?.classList.add('jd-target');
};
const jdBaseSwitchUser = switchUser;
switchUser = function () { JD.peer = ''; JD.arrive = null; JD.swap = false; JD.adjust = null; JD.snooze = Object.create(null); return jdBaseSwitchUser(); };

/* 「現在」線與小提示每分鐘更新：只重畫右側面板，正在右側打字（調整節奏）時跳過。 */
function jdTick() {
  if (!active) return;
  const side = root.querySelector('#jdSide');
  const a = shadow.activeElement;
  if (side && S.wb === 'journal' && S.tab === 0 && !(a && side.contains(a))) jdPaintSide();
  setTimeout(jdTick, 60e3);
}
setTimeout(jdTick, 60e3);
/* 跨過 1200 寬時換版（同事欄 ↔ 右側分頁）；正在打字就等下一次。 */
if (doc.defaultView) doc.defaultView.addEventListener('resize', () => {
  if (!active || S.wb !== 'journal' || S.tab !== 0 || space !== 'team') return;
  if (jdNarrow() === JD.narrow || jdBusy()) return;
  render();
}, { signal: controller.signal });
