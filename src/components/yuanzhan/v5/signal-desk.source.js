/* ==================================================================
   訊號 › 提醒（S-04）、系統發現（S-05）、通知（S-06）、收工檢查（S-07）、處理紀錄（S-08）
   新版介面第 16 輪（PLN-077 · docx 第 7 章；#31 提醒新表只新增；Owner #37 S-01 三種視圖）

   S-04 提醒：一張表放「接下來／自動（回覆規則，不能改）／已送出」。AI 從自然語言推測的時間標
        「待確認」與推測依據，確認前不會送出。點「什麼時候」開小浮層：今天 18:00／明天 09:00／
        下週一 09:00 快選或自訂；同一個浮層有「確認並排定」「取消這個提醒」，並寫出會私訊誰。
        右上「表格｜日曆」；「送出的樣子」看本人手機上的 LINE 私訊與按鈕回寫到哪裡（-b）。
        資料：DB.reminders（operating_reminders）。送出由伺服器排程做，LINE 私訊預設關閉、
        只推本人、每日上限（operating-reminder-plan.ts）；這裡不會呼叫 LINE。
   S-05 系統發現：buildSignals() 的結果，同一個任務多個原因合併成一列多個標籤；類型白話；
        右側唯讀檢查器（打開任務、標記已處理、最近動靜）；右上「表格｜依專案」。
   S-06 通知：一張表（誰、什麼事、內容、種類、時間），未讀藍點；點列跳到落點；全部標為已讀只標
        只通知等種類（請你回覆的要打開那一列，D1）；取消 20 則上限，往下載入更早的。
        右上鈴鐺改成小浮層（最近 4 則、全部已讀、在訊號看全部、G 然後 N）。
   S-07 收工檢查（唯一的家）：擋收工／任務與議題／今日議題三組，每列就地處理；底部條擋收工時
        紅色＋停用的確認收工；右側「收工後」列出按下後的連動與明天日誌開頭的提示。
   S-08 處理紀錄：回覆、延後、結案、LINE 判讀的分流、標記已處理、提醒改時間／取消／完成、收工，
        依時間倒序；可逆的動作有「放回」「撤回」；右上「表格｜時間軸」。
   ================================================================== */

I.bellRing ??= '<path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/>';
I.repeat ??= '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>';
I.smartphone ??= '<rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/>';

if (!Array.isArray(DB.reminders)) DB.reminders = [];
S.sd = S.sd || {
  rmChip: 'all', rmWho: '', rmQ: '', rmView: 'table', rmLook: false, rmSel: '',
  fdChip: 'all', fdView: 'table', fdSel: '',
  ntChip: 'all', ntQ: '', ntShow: 30, ntFresh: null,
  clChip: 'all', clReply: '',
  hdChip: 'all', hdWho: '', hdSpan: '', hdQ: '', hdView: 'table',
  pop: null, doneAt: {}, gAt: 0
};

/* ------------------------------------------------------------------ */
/* 小工具                                                              */
/* ------------------------------------------------------------------ */
const SD_WD = '日一二三四五六';
const sdPad = n => String(n).padStart(2, '0');
const sdHm = ms => { const d = new Date(ms); return sdPad(d.getHours()) + ':' + sdPad(d.getMinutes()); };
const sdYmd = ms => { const d = new Date(ms); return d.getFullYear() + '-' + sdPad(d.getMonth() + 1) + '-' + sdPad(d.getDate()); };
const sdMd = ms => { const d = new Date(ms); return (d.getMonth() + 1) + '/' + sdPad(d.getDate()); };
const sdWhen = ms => { if (!ms) return '—'; const d = new Date(ms); return `${sdMd(ms)}（${SD_WD[d.getDay()]}）${sdHm(ms)}`; };
const sdStamp = ms => (ms ? sdMd(ms) + ' ' + sdHm(ms) : '');
function sdName(k) { return !k ? '' : k === DB.me ? '我' : person(k); }
function sdAv(k, name) {
  if (k && DB.people[k]) return `<span class="av sd-av ${DB.people[k].cls}">${DB.people[k].s}</span>`;
  return `<span class="sd-av sd-av-x">${esc(String(name || k || '?').slice(0, 1))}</span>`;
}
function sdWho(k) { return k ? `<span class="sd-who">${sdAv(k)}<span>${esc(sdName(k))}</span></span>` : '<span class="ssot-dim">—</span>'; }
/** 視窗外的說明文字（螢幕報讀用）：表格列讀得出「為什麼出現」，畫面不多佔一行。 */
const sdSr = t => `<span class="sd-sr">${esc(t)}</span>`;
function sdHeadR(views, cur, onPick, extra) {
  const seg = views.length > 1
    ? `<span class="ssot-seg" role="group" aria-label="視圖">${views.map(([k, label]) => `<button type="button" class="${cur === k ? 'on' : ''}" aria-pressed="${cur === k}" data-sd-view="${esc(k)}" ${bind('click', () => onPick(k))}>${esc(label)}</button>`).join('')}</span>`
    : '';
  return `<div class="sr-head-r">${seg}${extra || ''}</div>`;
}
function sdHead(cap, title, sub, right) {
  return `<div class="om-head"><div><div class="ssot-cap">${esc(cap)}</div><h3 class="om-title">${esc(title)}</h3>${sub ? `<div class="sr-sum">${sub}</div>` : ''}</div>${right || ''}</div>`;
}
function sdSet(k, v) { S.sd[k] = v; render(); }
/** 這個人收得到 LINE 私訊嗎（已連結且沒封鎖）。只看伺服器給的連結狀態，預覽模式一律否。 */
function sdLinked(k) {
  const line = typeof sgLine === 'function' ? sgLine() : null;
  if (!line) return false;
  if (k === DB.me) return line.me.state === 'linked' && !!line.me.pushEnabled;
  const t = (line.team || []).find(x => x.actor === k);
  return !!t && t.state === 'linked' && !!t.pushEnabled;
}

/* ------------------------------------------------------------------ */
/* 浮層（提醒時間、新增提醒、鈴鐺）                                     */
/* ------------------------------------------------------------------ */
root.insertAdjacentHTML(
  'beforeend',
  `<div class="sd-pop-wrap" id="sdPopWrap" ${bind('click', (event, element) => {
    if (event.target === element) sdPopClose();
  })}><div class="sd-pop" id="sdPop" role="dialog" aria-modal="false" ${bind('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); sdPopClose(); }
  })}></div></div>`
);
getById('sdPopWrap').inert = true;
function sdPopClose() {
  S.sd.pop = null;
  const w = getById('sdPopWrap');
  if (!w) return;
  w.classList.remove('on');
  w.inert = true;
}
function sdPopOpen(anchor, html, width = 380, cfg = {}) {
  const w = getById('sdPopWrap'), pop = getById('sdPop');
  if (!w || !pop) return;
  S.sd.pop = cfg;
  pop.innerHTML = html;
  pop.style.width = width + 'px';
  w.inert = false;
  w.classList.add('on');
  const vw = window.innerWidth || 1200, vh = window.innerHeight || 800, h = pop.offsetHeight || 220;
  let r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : null;
  // 錨點不在畫面上（例如佈景把頂列的鈴鐺藏起來）：貼右上角開，不要跑到左上。
  if (!r || (!r.width && !r.height)) r = { left: vw - 24, right: vw - 24, top: 16, bottom: 56 };
  const left = cfg.alignRight ? r.right - width : r.left;
  pop.style.left = Math.max(12, Math.min(left, vw - width - 12)) + 'px';
  pop.style.top = (r.bottom + 6 + h > vh - 12 ? Math.max(12, r.top - h - 6) : r.bottom + 6) + 'px';
  setTimeout(() => pop.querySelector('[data-sd-focus]')?.focus(), 0);
}

/* ------------------------------------------------------------------ */
/* S-04 提醒                                                           */
/* ------------------------------------------------------------------ */
const SD_RM_ST = {
  pending: { label: '待確認', tone: 'info', ic: 'sparkles' },
  scheduled: { label: '已排定', tone: 'pri', ic: 'clock' },
  sending: { label: '送出中', tone: 'pri', ic: 'clock' },
  sent: { label: '已送出', tone: 'ok', ic: 'check' },
  failed: { label: '送不到', tone: 'danger', ic: '' },
  done: { label: '已完成', tone: 'ok', ic: 'check' },
  auto: { label: '自動', tone: 'muted', ic: 'repeat' }
};
const sdRmVisible = r => !!r && (r.who === DB.me || r.by === DB.me);
const sdRm = id => (DB.reminders || []).find(r => r.id === id);
function sdRmSrc(r) {
  const k = (r.src && r.src.kind) || 'manual';
  const label = (r.src && r.src.label) || (k === 'manual' ? '訊號 › 提醒' : '');
  return { ic: k === 'line' ? 'msgSq' : k === 'journal' ? 'notebook' : k === 'rhythm' ? 'calendar' : 'bell', text: `${sdName(r.by)} · ${label}` };
}
function sdRmVia(r) {
  if (r.st === 'failed') return { text: '改站內通知', dim: true };
  if (r.st === 'sent' && r.via === 'site') return { text: '站內通知', dim: true };
  return r.ch === 'line' ? { text: 'LINE 私訊', dim: false } : { text: '站內通知', dim: true };
}
/** 自動提醒（回覆規則推算）：16 小時提醒回覆方；逾期後每 4 小時提醒雙方。只能看，不能改。 */
function sdRmAuto() {
  return (typeof srReminders === 'function' ? srReminders() : []).map(x => {
    const late = x.what !== '16 小時提醒';
    const who = x.r.to === '*' || x.r.from === DB.me ? (late ? DB.me : x.r.to === '*' ? DB.me : x.r.to) : DB.me;
    return {
      key: 'a:' + x.r.id, kind: 'auto', x, group: 'auto', at: x.next, who, st: SD_RM_ST.auto,
      text: rqText(x.r) + (late ? ' · 逾期未回' : ''),
      title: rqText(x.r)
    };
  });
}
function sdRmRows() {
  const mine = (DB.reminders || []).filter(r => sdRmVisible(r) && r.st !== 'cancelled').map(r => ({
    key: 'm:' + r.id, kind: 'mine', r, at: r.at, who: r.who,
    group: r.st === 'pending' || r.st === 'scheduled' || r.st === 'sending' ? 'next' : 'sent',
    st: SD_RM_ST[r.st] || SD_RM_ST.scheduled, text: r.text, title: r.text
  }));
  const order = { next: 0, auto: 1, sent: 2 };
  // 接下來：待你確認的排最前面（after ①），其餘依時間。
  const pend = x => (x.kind === 'mine' && x.r.st === 'pending' ? 0 : 1);
  return [...mine, ...sdRmAuto()].sort((a, b) => order[a.group] - order[b.group] || (a.group === 'next' ? pend(a) - pend(b) : 0) || (a.group === 'sent' ? (b.at || 0) - (a.at || 0) : (a.at || 0) - (b.at || 0)));
}
const SD_RM_CHIPS = [
  ['all', '全部', () => true],
  ['set', '我設的', x => x.kind === 'mine' && x.r.by === DB.me],
  ['me', '提醒我的', x => x.who === DB.me],
  ['pending', '待確認', x => x.kind === 'mine' && x.r.st === 'pending'],
  ['auto', '自動', x => x.kind === 'auto'],
  ['sent', '已送出', x => x.group === 'sent']
];
function sdRmFilter(rows, f = S.sd) {
  const test = (SD_RM_CHIPS.find(c => c[0] === f.rmChip) || SD_RM_CHIPS[0])[2];
  const q = String(f.rmQ || '').trim().toLowerCase();
  return rows.filter(x => test(x) && (!f.rmWho || x.who === f.rmWho) && (!q || [x.text, person(x.who), x.kind === 'mine' ? sdRmSrc(x.r).text : ''].some(v => String(v || '').toLowerCase().includes(q))));
}
/** 提醒表與左樹的計數：還沒送出的（待確認＋已排定）＋自動。 */
function sdRmCount() { return sdRmRows().filter(x => x.group !== 'sent').length; }
function sdRmWhenCell(x) {
  if (x.kind === 'auto') {
    const late = x.x.what !== '16 小時提醒';
    return `<span class="sd-when ro"><span>${esc(late ? '每 4h · 下次 ' + sdHm(x.at) : sdWhen(x.at))}</span><em>推算 · ${late ? '逾期規則' : '回覆規則'}</em></span>`;
  }
  const r = x.r;
  const sub = r.st === 'pending' ? (r.guess ? `AI 推測「${r.guess}」` : 'AI 推測，等你確認')
    : r.st === 'sent' ? (r.via === 'line' ? 'LINE 已送達' : '已改站內通知')
      : r.st === 'failed' ? (r.fail || '送不到，已改站內通知')
        : r.st === 'done' ? '已完成' : r.snoozed ? `改過 ${r.snoozed} 次` : '';
  const can = r.st !== 'done';
  return `<button type="button" class="sd-when${can ? '' : ' ro'}" data-sd-when="${esc(r.id)}" ${can ? bind('click', (event, element) => { event.stopPropagation(); sdTimePop(element, r.id); }) : 'disabled'} title="${r.st === 'failed' ? esc(r.fail || '') : '改時間'}"><span>${esc(sdWhen(r.at))}</span>${sub ? `<em>${esc(sub)}</em>` : ''}</button>`;
}
const SD_RM_COLS = [
  { k: 'st', label: '狀態', type: 'html', w: '128px', get: x => `<span class="ssot-st ${ssotTone(x.st.tone)} sr-st">${x.st.ic ? svg(x.st.ic, 11) : ''}${esc(x.st.label)}</span>` },
  { k: 'when', label: '什麼時候', type: 'html', w: '180px', get: sdRmWhenCell },
  { k: 'who', label: '提醒誰', type: 'html', w: '130px', get: x => sdWho(x.who) },
  { k: 'text', label: '內容', type: 'html', get: x => `<span class="sd-q" title="${esc(x.title)}">${esc(x.text)}</span>` },
  {
    k: 'src', label: '誰設的 · 從哪裡', type: 'html', w: '230px',
    get: x => {
      if (x.kind === 'auto') return `<span class="sd-src dim">系統 · 回覆規則</span>`;
      const s = sdRmSrc(x.r);
      return `<span class="sd-src" title="${esc((x.r.src && x.r.src.label) || '')}">${svg(s.ic, 12)}<span>${esc(s.text)}</span></span>`;
    }
  },
  {
    k: 'via', label: '方式', type: 'html', w: '120px',
    get: x => {
      if (x.kind === 'auto') return `<span class="sd-via">${svg('msgSq', 12)}${esc(sdLinked(x.who) ? 'LINE＋站內' : '站內')}</span>`;
      const v = sdRmVia(x.r);
      return `<span class="sd-via${v.dim ? ' dim' : ''}">${v.dim ? '' : svg('msgSq', 12)}${esc(v.text)}</span>`;
    }
  }
];
const SD_RM_GROUPS = [{ k: 'next', label: '接下來' }, { k: 'auto', label: '自動（回覆規則，不能改）' }, { k: 'sent', label: '已送出' }];

/* 快選時間 */
function sdQuickTimes() {
  const now = new Date();
  const at = (d, h) => { const x = new Date(d); x.setHours(h, 0, 0, 0); return x.getTime(); };
  const tmr = new Date(now); tmr.setDate(now.getDate() + 1);
  const mon = new Date(now); do mon.setDate(mon.getDate() + 1); while (mon.getDay() !== 1);
  return [
    { k: 'today', label: '今天 18:00', at: at(now, 18) },
    { k: 'tmr', label: '明天 09:00', at: at(tmr, 9) },
    { k: 'mon', label: '下週一 09:00', at: at(mon, 9) }
  ].filter(q => q.at > now.getTime());
}
function sdPopTimeFields(at) {
  const quick = sdQuickTimes().map(q => `<button type="button" class="sd-qt${at === q.at ? ' on' : ''}" data-sd-qt="${q.at}" ${bind('click', (event, element) => {
    const v = Number(element.getAttribute('data-sd-qt'));
    const d = getById('sdPopDate'), t = getById('sdPopTime');
    if (d) d.value = sdYmd(v);
    if (t) t.value = sdHm(v);
    getById('sdPop').querySelectorAll('.sd-qt').forEach(b => b.classList.toggle('on', b === element));
    if (S.sd.pop) S.sd.pop.touched = true;
  })}>${esc(q.label)}</button>`).join('');
  const base = at || sdQuickTimes()[0]?.at || Date.now() + 3600e3;
  return `<div class="sd-qts">${quick}</div>
    <div class="sd-dt"><label>${svg('calendar', 13)}<input type="date" id="sdPopDate" aria-label="日期" value="${esc(sdYmd(base))}" ${bind('change', () => { if (S.sd.pop) S.sd.pop.touched = true; })}></label><label>${svg('clock', 13)}<input type="time" id="sdPopTime" aria-label="時間" value="${esc(sdHm(base))}" ${bind('change', () => { if (S.sd.pop) S.sd.pop.touched = true; })}></label></div>`;
}
function sdPopAt() {
  const d = getById('sdPopDate'), t = getById('sdPopTime');
  if (!d || !t || !/^\d{4}-\d{2}-\d{2}$/.test(d.value) || !/^\d{2}:\d{2}$/.test(t.value)) return 0;
  const ms = new Date(d.value + 'T' + t.value + ':00').getTime();
  return Number.isFinite(ms) ? ms : 0;
}
function sdViaHint(k) { return sdLinked(k) ? `會私訊 ${person(k)} 本人` : `${person(k)} 沒連結 LINE，到時改站內通知`; }
function sdTimePop(anchor, id) {
  const r = sdRm(id);
  if (!r) return;
  const html = `<div class="sd-pop-h">改提醒時間</div>${sdPopTimeFields(r.at)}
    <div class="sd-pop-a"><button type="button" class="btn pri sm" data-sd-focus data-sd-confirm="${esc(id)}" ${bind('click', () => sdRmConfirm(id))}>${svg('check', 12)} ${r.st === 'pending' ? '確認並排定' : '改成這個時間'}</button><button type="button" class="sd-link" data-sd-cancel="${esc(id)}" ${bind('click', () => sdRmCancel(id))}>取消這個提醒</button><span class="ssot-fsp"></span><span class="sd-hint">${esc(sdViaHint(r.who))}</span></div>`;
  sdPopOpen(anchor, html, 400, { id });
}
function sdRmSave(id, label, patch, eff) {
  const r = sdRm(id);
  if (!r) return false;
  if (!sdRmVisible(r)) { deny(); return false; }
  commit('update', '提醒', label + '：' + r.text, () => { Object.assign(r, typeof patch === 'function' ? patch(r) : patch, { changed: Date.now() }); return eff; });
  return true;
}
function sdRmConfirm(id) {
  const at = sdPopAt();
  if (!at) return toast('選一個日期與時間');
  if (at <= Date.now()) return toast('選一個還沒到的時間');
  const r = sdRm(id);
  if (!r) return;
  sdPopClose();
  sdRmSave(id, r.st === 'pending' ? '確認提醒' : '改提醒時間', { at, st: 'scheduled', guess: r.st === 'pending' ? r.guess : '' }, [`排定在 <b>${esc(sdWhen(at))}</b>`, sdViaHint(r.who)]);
}
function sdRmCancel(id) {
  sdPopClose();
  sdRmSave(id, '取消提醒', { st: 'cancelled' }, ['取消了；在處理紀錄看得到']);
}
/** LINE 私訊上的三顆按鈕（-b）：完成了／1 小時後再提醒／打開網站。網站上同一套動作。 */
function sdRmDone(id) {
  const r = sdRm(id);
  if (!r) return;
  if (!sdRmVisible(r)) return deny();
  commit('update', '提醒', '完成了：' + r.text, () => {
    r.st = 'done';
    r.changed = Date.now();
    // 連到任務時只留一則留言，不自動完成任務。
    if (r.task && Array.isArray(DB.objectComments)) DB.objectComments.push({ parent: r.task, w: DB.me, x: `提醒「${r.text}」按了完成了`, ts: nowts() });
    return ['提醒列改成已完成', r.task ? '任務只加了一則留言，沒有自動完成' : ''].filter(Boolean);
  });
}
function sdRmSnooze(id) {
  const r = sdRm(id);
  if (!r) return;
  const at = Math.max(Date.now(), r.at || 0) + 3600e3;
  sdRmSave(id, '1 小時後再提醒', x => ({ at, st: 'scheduled', snoozed: (x.snoozed || 0) + 1 }), [`改到 <b>${esc(sdWhen(at))}</b>，處理紀錄記一筆`]);
}
/** 從一句話推測提醒時間（規則判讀，只在本機）：今天／明天／後天／下週一／週五／12/8、早上／下午／晚上／10 點。
    推測出來的一律是「待確認」並寫出依據，確認前不會送出。AI 接上之後換成 AI 判讀，這裡是沒有 AI 時的後備。 */
function sdGuessTime(text, now = Date.now()) {
  const t = String(text || '');
  const base = new Date(now);
  let day = null, hits = [];
  const wd = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0 };
  let m;
  if ((m = t.match(/(今天|今晚|今早)/))) { day = new Date(base); hits.push(m[1]); }
  else if ((m = t.match(/(明天|明早|明晚)/))) { day = new Date(base); day.setDate(day.getDate() + 1); hits.push(m[1]); }
  else if ((m = t.match(/(後天)/))) { day = new Date(base); day.setDate(day.getDate() + 2); hits.push(m[1]); }
  else if ((m = t.match(/下(?:週|周|星期|禮拜)([一二三四五六日天])/))) {
    day = new Date(base); const target = wd[m[1]];
    const toMon = ((8 - day.getDay()) % 7) || 7; day.setDate(day.getDate() + toMon + ((target + 6) % 7)); hits.push(m[0]);
  } else if ((m = t.match(/(?:週|周|星期|禮拜)([一二三四五六日天])/))) {
    day = new Date(base); const target = wd[m[1]]; let add = (target - day.getDay() + 7) % 7; if (add === 0) add = 7; day.setDate(day.getDate() + add); hits.push(m[0]);
  } else if ((m = t.match(/(\d{1,2})\s*[\/月]\s*(\d{1,2})\s*[日號]?/))) {
    day = new Date(base.getFullYear(), Number(m[1]) - 1, Number(m[2])); if (day.getTime() < now - 864e5) day.setFullYear(day.getFullYear() + 1); hits.push(m[0]);
  }
  let hour = null, min = 0;
  const part = (m = t.match(/(早上|上午|中午|下午|傍晚|晚上|今晚|明晚)/)) ? m[1] : '';
  if (part && !hits.includes(part)) hits.push(part);
  if ((m = t.match(/(\d{1,2})\s*(?:點|:|：|時)\s*(半|\d{2})?/))) { hour = Number(m[1]); min = m[2] === '半' ? 30 : Number(m[2] || 0); hits.push(m[0].trim()); }
  if (hour == null) hour = { 早上: 9, 上午: 9, 中午: 12, 下午: 14, 傍晚: 18, 晚上: 20, 今晚: 20, 明晚: 20 }[part] ?? (day ? 9 : null);
  else if (/(下午|傍晚|晚上|今晚|明晚)/.test(part) && hour < 12) hour += 12;
  if (!day && hour == null) return null;
  if (!day) { day = new Date(base); if (hour * 60 + min <= base.getHours() * 60 + base.getMinutes()) day.setDate(day.getDate() + 1); }
  day.setHours(hour, min, 0, 0);
  if (day.getTime() <= now) return null;
  return { at: day.getTime(), guess: hits.join(' ') };
}
function sdRmNewPop(anchor) {
  const people = Object.keys(DB.people || {});
  const html = `<div class="sd-pop-h">新增提醒</div>
    <input type="text" class="om-in sd-in" id="sdNewText" maxlength="200" placeholder="提醒什麼（例如：下週一早上寄報價單給柏翰）" aria-label="提醒什麼" data-sd-focus ${bind('input', (event, element) => {
      if (event.isComposing) return;
      const g = sdGuessTime(element.value);
      const hint = getById('sdNewGuess');
      if (hint) hint.textContent = g && !(S.sd.pop && S.sd.pop.touched) ? `推測 ${sdWhen(g.at)}（依據「${g.guess}」）· 建立後待確認` : '';
      if (g && !(S.sd.pop && S.sd.pop.touched)) {
        const d = getById('sdPopDate'), t = getById('sdPopTime');
        if (d) d.value = sdYmd(g.at);
        if (t) t.value = sdHm(g.at);
      }
    })}>
    <div class="sd-hint sd-guess" id="sdNewGuess" aria-live="polite"></div>
    <div class="sd-row"><span class="sd-lbl">提醒誰</span><select class="om-in sd-in" id="sdNewWho" aria-label="提醒誰">${people.map(k => `<option value="${esc(k)}" ${k === DB.me ? 'selected' : ''}>${esc(k === DB.me ? '我自己' : person(k))}</option>`).join('')}</select></div>
    ${sdPopTimeFields(0)}
    <div class="sd-pop-a"><button type="button" class="btn pri sm" data-sd-new-save ${bind('click', () => sdRmCreate())}>${svg('check', 12)} 排定提醒</button><span class="ssot-fsp"></span><span class="sd-hint">只私訊本人，不推群組</span></div>`;
  sdPopOpen(anchor, html, 400, { alignRight: true, mode: 'new' });
}
function sdRmCreate() {
  const text = String(getById('sdNewText')?.value || '').trim();
  const who = String(getById('sdNewWho')?.value || DB.me);
  const at = sdPopAt();
  if (!text) return toast('寫下要提醒什麼');
  if (!DB.people[who]) return toast('選一個要提醒的人');
  if (!at || at <= Date.now()) return toast('選一個還沒到的時間');
  // 時間是從句子推測的（人沒有自己挑時間）：先是「待確認」並記下依據，確認前不會送出。
  const g = !(S.sd.pop && S.sd.pop.touched) ? sdGuessTime(text) : null;
  const pending = !!g && g.at === at;
  sdPopClose();
  const id = nid('RMD');
  commit('create', '提醒', text, () => {
    DB.reminders.push({ id, who, by: DB.me, text: text.slice(0, 200), at, st: pending ? 'pending' : 'scheduled', guess: pending ? g.guess : '', src: { kind: 'manual', label: '訊號 › 提醒', ref: '' }, task: '', ch: sdLinked(who) ? 'line' : 'site', sentAt: 0, via: '', fail: '', snoozed: 0, created: Date.now() });
    return [pending ? `推測 <b>${esc(sdWhen(at))}</b>（依據「${esc(g.guess)}」），待確認後才會送出` : `排定在 <b>${esc(sdWhen(at))}</b>`, sdViaHint(who)];
  });
  S.sd.rmSel = 'm:' + id;
}
function sdRmCalendar(rows) {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const days = Array.from({ length: 7 }, (_, i) => start.getTime() + i * 864e5);
  const col = d => {
    const list = rows.filter(x => x.at && x.at >= d && x.at < d + 864e5).sort((a, b) => a.at - b.at);
    const wd = new Date(d);
    return `<div class="sd-cal-d${d === start.getTime() ? ' today' : ''}"><div class="sd-cal-h">${esc(sdMd(d))}（${SD_WD[wd.getDay()]}）<em>${list.length || ''}</em></div>${list
      .map(x => `<button type="button" class="sd-cal-i ${ssotTone(x.st.tone)}" title="${esc(x.text)}" ${bind('click', (event, element) => { if (x.kind === 'mine' && x.r.st !== 'done') sdTimePop(element, x.r.id); else if (x.kind === 'auto') srFocus(x.x.r.id); })}><b>${esc(sdHm(x.at))}</b> ${esc(x.text)}</button>`)
      .join('') || '<div class="ssot-dim sd-cal-e">—</div>'}</div>`;
  };
  return `<div class="sd-cal" data-sd-cal>${days.map(col).join('')}</div>`;
}
function sdRmLook() {
  const mine = (DB.reminders || []).filter(r => r.who === DB.me && r.st !== 'cancelled');
  const r = mine.find(x => x.st === 'scheduled') || mine.find(x => x.st === 'sent') || mine[0];
  const late = rqLate().length, wait = rqToMe().filter(x => rqState(x) !== 'late').length, todayRm = mine.filter(x => x.at && sdYmd(x.at) === sdYmd(Date.now())).length;
  const bubble = r
    ? `<div class="sd-ph-t">${esc(r.at ? (sdYmd(r.at) === sdYmd(Date.now()) ? '今天 ' + sdHm(r.at) : sdWhen(r.at)) : '')}</div>
      <div class="sd-ph-b" data-sd-look="${esc(r.id)}"><div class="sd-ph-m">${esc(r.by === DB.me ? '提醒' : '提醒 · ' + person(r.by) + ' 幫你設的')}</div><div class="sd-ph-x">${esc(r.text)}</div>${r.src && r.src.label ? `<div class="sd-ph-m">來自：${esc(r.src.label)}</div>` : ''}
        <div class="sd-ph-acts"><button type="button" class="ok" data-sd-look-done ${bind('click', () => sdRmDone(r.id))}>完成了</button><button type="button" data-sd-look-snooze ${bind('click', () => sdRmSnooze(r.id))}>1 小時後再提醒</button><button type="button" ${bind('click', () => { S.sd.rmLook = false; S.sd.rmSel = 'm:' + r.id; render(); })}>打開網站</button></div></div>`
    : '<div class="sd-ph-t">還沒有提醒你的事</div>';
  const digest = `<div class="sd-ph-t">今天 09:00</div><div class="sd-ph-b"><div class="sd-ph-m">每日摘要 · ${esc(sdMd(Date.now()))}</div><div class="sd-ph-x n">等你回 ${wait} · 逾期 ${late} · 今天提醒 ${todayRm}</div><button type="button" class="sd-link" ${bind('click', () => srGo('rq'))}>打開訊號</button></div>`;
  const map = [
    ['完成了', '提醒列 → 已完成；連到的任務只加一則留言，不自動完成'],
    ['1 小時後再提醒', '提醒列改時間，狀態維持「已排定」，處理紀錄記一筆'],
    ['打開網站', '開到 訊號 › 提醒，選中這一列'],
    ['封鎖官方帳號', '提醒列 → 送不到，自動改發站內通知，並在「我的 LINE」標推播失效']
  ];
  return `<div class="sd-look">
    <div class="sd-phone" aria-label="LINE 私訊預覽"><div class="sd-ph-hd">圓展 OS（官方帳號）</div><div class="sd-ph-body">${bubble}${digest}</div></div>
    <div class="sd-look-r"><h4>按鈕回寫到哪裡</h4>
      <table class="ssot-tbl sd-map"><thead><tr><th>LINE 裡的動作</th><th>網站上發生什麼</th></tr></thead><tbody>${map.map(([a, b]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join('')}</tbody></table>
      <h4>只私訊本人</h4><p class="sd-p">提醒只推給已連結 LINE 的那個人，不推進任何群組。沒連結的人改收站內通知，提醒列會標出來。</p></div></div>`;
}
/* 金流節奏的「提醒 N 天前」（第 5 輪 carry）：節奏規則設了提前 N 天，就在提醒表產生對應的提醒，
   同一張表、同樣由伺服器排程送（LINE 預設關閉、只推本人、每日上限）。節奏只有負責人看得到（Owner #24），
   所以只在負責人打開提醒時補上還沒有的那幾筆；id 固定成 RMD-FR-<規則>|<期間>，重複打開不會多建。 */
function sdRhythmPlan() {
  if (typeof frInstances !== 'function' || !isOwner()) return [];
  const now = Date.now();
  return frInstances()
    // 到期那天還沒過完的才排（提醒時刻已過但還沒到期的，改成幾分鐘後送）。
    .filter(x => !x.done && !x.skipped && x.rule.active !== false && Number(x.rule.remind) > 0 && x.due >= TODAY && new Date(x.due + 'T23:59:00').getTime() > now)
    .map(x => {
      const d = new Date(dadd(x.due, -Number(x.rule.remind)) + 'T09:00:00');
      const at = Math.max(d.getTime(), now + 5 * 60e3);
      return { id: 'RMD-FR-' + x.key, who: DB.people[x.rule.owner] ? x.rule.owner : DB.me, text: `${x.title}（${srMd(x.due)} 到期）`, at, rule: x.rule };
    })
    .filter(p => !(DB.reminders || []).some(r => r.id === p.id));
}
function sdRhythmSync() {
  const plan = sdRhythmPlan();
  if (!plan.length) return;
  commit('create', '提醒', `節奏提醒 ${plan.length} 則`, () => {
    plan.forEach(p => DB.reminders.push({ id: p.id, who: p.who, by: DB.me, text: p.text.slice(0, 200), at: p.at, st: 'scheduled', guess: '', src: { kind: 'rhythm', label: `金流 › 節奏 · 提前 ${p.rule.remind} 天`, ref: p.rule.id }, task: '', ch: sdLinked(p.who) ? 'line' : 'site', sentAt: 0, via: '', fail: '', snoozed: 0, created: Date.now() }));
    return [`依金流節奏的「提前 N 天提醒」排定 ${plan.length} 則`];
  });
}
function sdRemindView() {
  if (S.sd.rhythmDay !== TODAY) {
    S.sd.rhythmDay = TODAY;
    setTimeout(() => { if (S.wb === 'signal' && S.sr.node === 'remind') sdRhythmSync(); }, 0);
  }
  const all = sdRmRows();
  const shown = sdRmFilter(all);
  const pending = all.filter(x => x.kind === 'mine' && x.r.st === 'pending').length;
  const newBtn = `<button class="btn pri sm" type="button" data-sd-new ${bind('click', (event, element) => sdRmNewPop(element))}>新增提醒</button>`;
  if (S.sd.rmLook) {
    return sdHead('提醒送出時', '本人手機上的 LINE 私訊長這樣', '一則提醒一則私訊；按鈕直接回寫到網站，不用打開電腦',
      sdHeadR([], '', () => {}, `<button type="button" class="btn sm" ${bind('click', () => sdSet('rmLook', false))}>回到提醒</button>${newBtn}`)) + sdRmLook();
  }
  const d = new Date();
  const cap = `訊號 · ${sdMd(d.getTime())}（${SD_WD[d.getDay()]}）${sdHm(d.getTime())}`;
  const count = k => sdRmFilter(all, { ...S.sd, rmChip: k, rmWho: '', rmQ: '' }).length;
  const people = Object.keys(DB.people || {});
  const filters = ssotFilters({
    id: 'sdRemind',
    chips: SD_RM_CHIPS.map(([k, label]) => ({ label, count: k === 'sent' && !count(k) ? null : count(k), on: S.sd.rmChip === k, onClick: () => sdSet('rmChip', k) })),
    drops: [{ label: '提醒誰', value: S.sd.rmWho, valueLabel: S.sd.rmWho ? sdName(S.sd.rmWho) : '', options: [{ v: '', label: '全部' }, ...people.map(k => ({ v: k, label: sdName(k) }))], onPick: v => sdSet('rmWho', v) }],
    search: { value: S.sd.rmQ, placeholder: '搜尋提醒', onInput: v => sdSet('rmQ', v) }
  });
  const body = S.sd.rmView === 'cal'
    ? sdRmCalendar(shown)
    : ssotTable({
      id: 'sdRemind', label: '提醒', cols: SD_RM_COLS, rows: shown, groups: SD_RM_GROUPS, selected: S.sd.rmSel,
      empty: all.length ? '沒有符合篩選的提醒' : '還沒有提醒。按右上「新增提醒」；句子裡寫了時間（例如「下週一早上寄報價單」）會先推測、等你確認',
      onRow: (x, how) => {
        S.sd.rmSel = x.key;
        if (how && how.open && x.kind === 'auto') return srFocus(x.x.r.id);
        if (how && how.open && x.kind === 'mine' && x.r.src && x.r.src.kind === 'journal' && x.r.src.ref && typeof rqFind === 'function' && rqFind(x.r.src.ref)) return srFocus(x.r.src.ref);
        render();
      }
    });
  return sdHead(cap, '提醒', esc(`到時間送到本人：站內通知，LINE 私訊開啟時也私訊本人${pending ? ' · 待你確認 ' + pending : ''}`),
    sdHeadR([['table', '表格'], ['cal', '日曆']], S.sd.rmView, k => sdSet('rmView', k), `<button type="button" class="sd-link" data-sd-look ${bind('click', () => sdSet('rmLook', true))}>${svg('smartphone', 12)} 送出的樣子</button>${newBtn}`)) +
    filters + body;
}

/* ------------------------------------------------------------------ */
/* S-05 系統發現                                                        */
/* ------------------------------------------------------------------ */
const SD_FD_TYPES = {
  overdue: { label: '任務逾期', tone: 'danger', rule: '到期日已過、還沒完成。' },
  stale: { label: '停滯', tone: 'warn', rule: '開始太久沒有完成，超過同尺寸任務的 P85。' },
  blocker: { label: 'Blocker', tone: 'danger', rule: '任務上寫了 Blocker，卡住了。' },
  decide: { label: '待決事項', tone: 'info', rule: '日誌的 Need Decision 底下還有沒決定的事。' },
  writeback: { label: '未回寫', tone: 'info', rule: '討論串有三則以上、還沒寫結論回寫。' },
  evidence: { label: '缺 Evidence', tone: 'muted', rule: '已完成但沒有留下可觀察的成果。' },
  promise: { label: '承諾落後', tone: 'warn', rule: '承諾最近一次紀錄是未履行。' },
  voucher: { label: '缺憑證', tone: 'muted', rule: '交易沒有原始憑證，沒有入帳依據。' },
  attend: { label: '出勤未確認', tone: 'muted', rule: '出勤紀錄要本人確認，發薪前要完成。' }
};
const SD_FD_ORDER = ['overdue', 'stale', 'blocker', 'writeback', 'decide', 'promise', 'voucher', 'evidence', 'attend'];
function sdFdType(id) {
  if (id.startsWith('sig-due-') || id.startsWith('sig-ag-')) return 'overdue';
  if (id.startsWith('sig-age-')) return 'stale';
  if (id.startsWith('sig-blk-')) return 'blocker';
  if (id.startsWith('sig-dec-')) return 'decide';
  if (id.startsWith('sig-thr-')) return 'writeback';
  if (id.startsWith('sig-ev-')) return 'evidence';
  if (id.startsWith('sig-cmt-')) return 'promise';
  if (id.startsWith('sig-vch')) return 'voucher';
  if (id.startsWith('sig-ts-')) return 'attend';
  return 'decide';
}
/** 同一件事（同一個任務、議題物件、討論串）多個原因合併成一列（SIG-03）。 */
function sdFdSubject(id) {
  const m = id.match(/^sig-(due|age|blk|ev)-(.+)$/);
  if (m) return 'i:' + m[2];
  const a = id.match(/^sig-ag-(.+)$/);
  if (a) return 'd:' + a[1];
  return 's:' + id;
}
function sdFdRows(all = buildSignals()) {
  const map = new Map();
  for (const s of all.filter(x => !x.done)) {
    const k = sdFdSubject(s.id);
    if (!map.has(k)) map.set(k, { key: k, sigs: [] });
    map.get(k).sigs.push(s);
  }
  return [...map.values()].map(row => {
    const types = [...new Set(row.sigs.map(s => sdFdType(s.id)))].sort((a, b) => SD_FD_ORDER.indexOf(a) - SD_FD_ORDER.indexOf(b));
    const s0 = row.sigs[0];
    const sub = row.key.slice(2);
    let title = s0.ti, who = '', proj = '', due = '', st = '', age = '—', open = '打開', ageDays = 0, ref = '';
    if (row.key.startsWith('i:')) {
      const i = DB.issues.find(x => x.id === sub);
      if (i) {
        title = i.t; who = i.owner; proj = P(i.p) ? P(i.p).t : ''; due = i.due || ''; st = i.st; ref = i.id;
        if (types.includes('overdue') && due) ageDays = ddiff(due, TODAY);
        else if (typeof ageOf === 'function') ageDays = ageOf(i) || 0;
        open = '打開任務';
      }
    } else if (row.key.startsWith('d:')) {
      const d = typeof agFind === 'function' ? agFind(sub) : null;
      if (d) {
        title = docObjectName(d); who = agResponsible(d); due = agState(d).due || ''; ref = d.id;
        if (due) ageDays = ddiff(due, TODAY);
        open = '打開任務';
      }
    } else if (s0.id.startsWith('sig-thr-')) {
      const t = DB.threads.find(x => 'sig-thr-' + x.id === s0.id);
      if (t) { title = `討論串「${t.t}」`; who = t.owner || ''; proj = P(t.p) ? P(t.p).t : ''; }
      open = '打開討論串';
    } else if (s0.id.startsWith('sig-cmt-')) {
      const c = DB.commitments.find(x => 'sig-cmt-' + x.id === s0.id);
      if (c) { title = c.t; who = c.owner || ''; }
      open = '打開承諾'; age = '本週';
    } else if (s0.id.startsWith('sig-vch')) { who = 'yz'; open = '到金流'; }
    else if (s0.id.startsWith('sig-ts-')) { who = DB.me; open = '到出勤'; }
    else if (s0.id.startsWith('sig-dec-')) { title = s0.ti; open = '打開日誌'; }
    if (ageDays > 0) age = ageDays + ' 天';
    return { ...row, types, title, who, proj, due, st, age, ageDays, open, ref, src: sgSourceOf(s0.id), jump: s0.jump };
  }).sort((a, b) => SD_FD_ORDER.indexOf(a.types[0]) - SD_FD_ORDER.indexOf(b.types[0]) || b.ageDays - a.ageDays);
}
function sdFdDone(row) {
  const now = Date.now();
  row.sigs.forEach((s, i) => {
    S.sd.doneAt[s.id] = now;
    if (i < row.sigs.length - 1) DB.signalDone[s.id] = true;
    else doneSignal(s.id);
  });
}
const SD_FD_COLS = [
  { k: 'type', label: '類型', type: 'html', w: '190px', get: x => x.types.map(t => `<span class="ssot-tag ${ssotTone(SD_FD_TYPES[t].tone)}" title="${esc(SD_FD_TYPES[t].rule)}">${esc(SD_FD_TYPES[t].label)}</span>`).join('') },
  { k: 'text', label: '事項', type: 'html', get: x => `<span class="sd-q">${esc(x.title)}</span>${sdSr(x.sigs.map(s => s.ti + '。' + s.ds).join(' '))}` },
  { k: 'who', label: '負責', type: 'html', w: '140px', get: x => sdWho(x.who) },
  { k: 'age', label: '多久', type: 'html', w: '72px', get: x => `<span class="ssot-date ${x.types[0] === 'overdue' ? 'danger' : ''}">${esc(x.age)}</span>` },
  {
    k: 'act', label: '', type: 'html', w: '104px',
    get: x => `<button type="button" class="btn sm sd-hov" data-sd-fd-done="${esc(x.key)}" ${bind('click', event => { event.stopPropagation(); sdFdDone(x); })}>${svg('check', 12)} 已處理</button>`
  }
];
function sdFdInsp(x) {
  if (!x) return '<aside class="ssot-insp sd-insp"><div class="ssot-dim">沒有需要注意的事</div></aside>';
  const t = SD_FD_TYPES[x.types[0]];
  const kv = (k, v) => (v ? `<dt>${esc(k)}</dt><dd>${v}</dd>` : '');
  const notes = x.ref && typeof ssotNotesOf === 'function' ? ssotNotesOf(x.ref).slice(-3) : [];
  const acts = notes.length
    ? notes.map(n => `<div class="sd-act">${n.aiNote ? '<span class="sd-av sd-av-ai">AI</span>' : sdAv(n.w)}<div><div class="sd-act-h"><b>${esc(n.aiNote ? 'AI' : person(n.w))}</b>${n.aiNote ? '<span class="ssot-tag info">AI 備註</span>' : ''}<em>${esc(String(n.ts || '').slice(0, 5))}</em></div><div class="sd-act-x">${esc(n.x || '')}</div></div></div>`).join('')
    : '<div class="ssot-dim">還沒有動靜</div>';
  return `<aside class="ssot-insp sd-insp" aria-label="檢查器" data-sd-fd-insp="${esc(x.key)}">
    <div class="sd-tabs"><button type="button" class="on">檢查器</button><button type="button" disabled title="AI 還沒接上">AI <span class="ssot-tag info">未接上</span></button></div>
    <div class="sd-insp-k ${ssotTone(t.tone)}">${esc(x.types.map(k => SD_FD_TYPES[k].label).join(' · '))}</div>
    <h4>${esc(x.title)}</h4>
    <dl class="ssot-kv">${kv('專案', esc(x.proj))}${kv('負責', x.who ? sdWho(x.who) : '')}${kv('到期', esc(x.due))}${kv('已過', x.ageDays > 0 ? `<span class="ssot-date danger">${x.ageDays} 天</span>` : '')}${kv('狀態', x.st ? `<span class="ssot-st pri">${esc(x.st)}</span>` : '')}${kv('來源', esc(x.src))}</dl>
    <div class="sd-lbl">為什麼出現</div><div class="sd-p">${esc(x.types.map(k => SD_FD_TYPES[k].rule).join(''))}這是唯讀的摘要，要改日期或狀態請打開來源（照它本身的權限）。</div>
    <div class="sr-acts"><button type="button" class="btn pri sm" data-sd-fd-open ${bind('click', () => x.jump && x.jump())}>${svg('chevronRight', 12)} ${esc(x.open)}</button><button type="button" class="btn sm" ${bind('click', () => sdFdDone(x))}>${svg('check', 12)} 標記已處理</button></div>
    <div class="sd-hint">標記已處理後，同一件事再發生（例如改期後又逾期）會再出現。</div>
    <div class="sd-lbl">最近動靜</div>${acts}
  </aside>`;
}
function sdFindView() {
  const all = sdFdRows();
  const types = SD_FD_ORDER.filter(t => all.some(x => x.types.includes(t)));
  if (S.sd.fdChip !== 'all' && !types.includes(S.sd.fdChip)) S.sd.fdChip = 'all';
  const shown = S.sd.fdChip === 'all' ? all : all.filter(x => x.types.includes(S.sd.fdChip));
  const sel = shown.find(x => x.key === S.sd.fdSel) || shown[0];
  const filters = ssotFilters({
    id: 'sdFind',
    chips: [{ label: '全部', count: all.length, on: S.sd.fdChip === 'all', onClick: () => sdSet('fdChip', 'all') }, ...types.map(t => ({ label: SD_FD_TYPES[t].label, count: all.filter(x => x.types.includes(t)).length, on: S.sd.fdChip === t, onClick: () => sdSet('fdChip', t) }))]
  });
  const byProj = S.sd.fdView === 'proj';
  const rows = byProj ? shown.map(x => ({ ...x, group: 'p:' + (x.proj || '沒有專案') })) : shown;
  const table = ssotTable({
    id: 'sdFind', label: '系統發現', cols: SD_FD_COLS, rows,
    groups: byProj ? [...new Set(rows.map(x => x.group))].map(k => ({ k, label: k.slice(2) })) : null,
    selected: sel ? sel.key : '', empty: '沒有需要注意的事',
    onRow: x => { S.sd.fdSel = x.key; render(); }
  });
  const blockN = typeof rqBlockers === 'function' ? rqBlockers().length : 0;
  return `<div class="ssot-split open sd-split"><div class="ssot-main">${sdHead('確定訊號 · 從紀錄推導，一定成立', '系統發現', esc(`${all.length} 件 · 會擋收工的 ${blockN} 件`), sdHeadR([['table', '表格'], ['proj', '依專案']], S.sd.fdView, k => sdSet('fdView', k)))}${filters}${table}</div>${sdFdInsp(sel)}</div>`;
}

/* ------------------------------------------------------------------ */
/* S-06 通知                                                           */
/* ------------------------------------------------------------------ */
const SD_NT_KIND = {
  notice: { label: '只通知', tone: 'muted' },
  ask: { label: '需要回覆', tone: 'pri' },
  late: { label: '逾期未回', tone: 'danger' },
  reply: { label: '回覆我的', tone: 'ok' },
  task: { label: '指派', tone: 'info' },
  agclose: { label: '議題結論', tone: 'warn' },
  agverdict: { label: '議題結論', tone: 'warn' },
  remind: { label: '提醒', tone: 'warn' },
  line: { label: '留言', tone: 'muted' },
  page: { label: '留言', tone: 'muted' }
};
const SD_NT_CHIPS = [
  ['all', '全部', () => true],
  ['unread', '未讀', i => sdNtDot(i)],
  ['at', '@ 我', i => i.kind === 'notice'],
  ['reply', '回覆我的', i => i.kind === 'reply'],
  ['task', '指派給我', i => i.kind === 'task'],
  ['note', '留言', i => i.kind === 'line' || i.kind === 'page'],
  ['remind', '提醒', i => i.kind === 'remind']
];
function sdNtWho(i) {
  if (i.kind === 'notice' || i.kind === 'ask') return (rqFind(i.ref) || {}).from || '';
  if (i.kind === 'reply') {
    const r = rqFind(i.ref);
    if (!r) return '';
    const last = (r.replies || []).filter(m => m.w !== DB.me && !m.note).pop();
    return last ? last.w : r.to;
  }
  if (i.kind === 'line') return ((DB.lineComments || []).find(c => c.id === i.ref) || {}).w || '';
  if (i.kind === 'remind') return (sdRm(i.ref) || {}).by || '';
  if (i.kind === 'page') return ((DB.journalComments || []).find(c => c.id === i.ref) || {}).w || '';
  if (i.kind === 'agclosed') { const d = typeof agFind === 'function' ? agFind(i.ref) : null; return (sdAgClosed(d) || {}).by || ''; }
  const d = typeof agFind === 'function' ? agFind(i.ref) : null;
  if (!d) return '';
  const st = agState(d);
  return i.kind === 'task' ? st.assigner : i.kind === 'agclose' ? st.proposal && st.proposal.by : st.verdict && st.verdict.by;
}
const sdNtKey = i => i.kind + ':' + i.ref;
function sdNtDot(i) { return !i.seen || !!(S.sd.ntFresh && S.sd.ntFresh.has(sdNtKey(i))); }
function sdNtKind(i) { return i.kind === 'ask' && i.tone === 'late' ? SD_NT_KIND.late : SD_NT_KIND[i.kind] || SD_NT_KIND.notice; }
/* 留言類通知的逐人已讀（S-06）：存成個人設定 notice.seen（不新增資料表）。
   格式 since:<開始記錄的時刻>|kind:id,…；開始記錄之前的留言算讀過，不會一上線就整排變未讀。
   沒有個人設定（離線預覽、檢查腳本）時維持原本的行為：留言列出來但不算未讀。 */
const SD_SEEN_KEY = 'notice.seen';
const SD_SEEN = (() => {
  if (typeof SETTINGS === 'undefined' || !SETTINGS || !SETTINGS.personal) return null;
  const m = String(SETTINGS.personal[SD_SEEN_KEY] || '').match(/^since:(\d+)\|?(.*)$/);
  return m ? { since: Number(m[1]), ids: new Set(m[2].split(',').filter(Boolean)) } : { since: Date.now(), ids: new Set() };
})();
const sdNtComment = i => i.kind === 'line' || i.kind === 'page';
function sdNtSeenSave(keys) {
  if (!SD_SEEN || !keys.length) return;
  keys.forEach(k => SD_SEEN.ids.add(k));
  const ids = [...SD_SEEN.ids];
  let value = `since:${SD_SEEN.since}|${ids.join(',')}`;
  while (value.length > 3900 && ids.length) { ids.shift(); value = `since:${SD_SEEN.since}|${ids.join(',')}`; }
  SD_SEEN.ids = new Set(ids);
  SETTINGS.personal[SD_SEEN_KEY] = value;
  if ((initialState.dataSource || 'prototype') !== 'database') return;
  fetch('/api/company/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: SD_SEEN_KEY, value }) })
    .then(res => { if (!res.ok) throw new Error(String(res.status)); })
    .catch(() => toast('留言的已讀沒有存起來，重新整理後會再顯示成未讀'));
}
/* 到時間的提醒＝本人的站內通知（S-04 ④、S-06）：排程送出（站內，或 LINE 開啟時兩者都有）、或送不到改站內的那幾則。
   只給被提醒的本人（設的人看得到提醒列，但不會收到這則通知）；已讀記在提醒列的 seenAt（伺服器只收本人寫的）。 */
function sdRmNotices() {
  return (DB.reminders || [])
    .filter(r => r.who === DB.me && (r.st === 'sent' || r.st === 'failed' || (r.st === 'done' && r.sentAt)))
    .map(r => ({
      kind: 'remind', ref: r.id, at: r.sentAt || r.at || 0, seen: !!r.seenAt || r.st === 'done', tone: r.st === 'failed' ? 'late' : 'ask',
      title: r.by === DB.me ? '提醒' : `提醒 · ${person(r.by)} 幫你設的`, text: r.text
    }));
}
function sdRmSeen(id) {
  const r = sdRm(id);
  if (!r || r.who !== DB.me || r.seenAt) return;
  commit('update', '提醒', '已讀：' + r.text, () => { r.seenAt = Date.now(); return ['標為已讀']; });
}
const sdBaseNtItems = ntItems;
ntItems = function () {
  // 第 45 輪：伺服器寫的議題結案通知（給建立者）；同一次結案的「結案了你建立的議題」（工作台推導的 verdict）不重複列
  const closed = sdAgClosedNotices();
  const closedDocs = new Set(closed.map(i => i.ref));
  // 已重開（doneAt 0）的議題不列結案類通知（verdict 的結案／同意並結案）：伺服器重開時也會清掉 act:'close'
  const base = sdBaseNtItems().filter(i => !(i.kind === 'agverdict' && ((closedDocs.has(i.ref) && sdAgVerdictIsClose(i.ref)) || sdAgReopenedClosure(i.ref))));
  const all = base.concat(sdRmNotices(), closed).sort((a, b) => (b.at || 0) - (a.at || 0));
  const items = SD_SEEN ? all.map(i => (sdNtComment(i) ? { ...i, seen: (i.at || 0) < SD_SEEN.since || SD_SEEN.ids.has(sdNtKey(i)) } : i)) : all;
  // 通知動作（S-e）：這類不再通知、標為未讀（個人設定 notice.prefs）
  // 只認可以關掉的種類（D1 縱深：設定被手動改成 mute:ask 也不會把「請你回覆」藏起來；伺服器也只收這幾種）
  return items.filter(i => !(SD_NT_PREF.mute.has(sdNtMuteKey(i.kind)) && SD_NT_MUTABLE[sdNtMuteKey(i.kind)])).map(i => (SD_NT_PREF.unread.has(sdNtKey(i)) ? { ...i, seen: false } : i));
};
/* ------------------------------------------------------------------ */
/* 第 45 輪：議題結案通知（Owner 2026-12-07）                            */
/* 負責人結案了別人建立的議題：伺服器在 agenda.closedNotice 寫一則給建立者（operating-commands.service.ts       */
/* withAgendaClosedNotice）。這裡只讀：內容是議題標題、誰結的、結論段有沒有寫；結論本身留在議題裡。       */
/* 站內通知，不走 LINE／Email。已讀寫回 closedNotice.seenAt（伺服器只收通知對象本人寫的）。                  */
/* ------------------------------------------------------------------ */
NT_LABEL.agclosed = '你建立的議題已結案';
SD_NT_KIND.agclosed = { label: '議題結案', tone: 'ok' };
function sdAgClosed(d) { const n = d && d.agenda && d.agenda.closedNotice; return n && typeof n === 'object' ? n : null; }
function sdAgReopenedClosure(id) { const d = typeof agFind === 'function' ? agFind(id) : null; const v = d && d.agenda && d.agenda.verdict; return !!v && (v.act === 'close' || v.act === 'accept') && !(Number(d.agenda.doneAt) > 0); }
function sdAgVerdictIsClose(id) { const d = typeof agFind === 'function' ? agFind(id) : null; const v = d && d.agenda && d.agenda.verdict; return !!v && v.act === 'close'; }
function sdAgClosedNotices(who = DB.me) {
  if (typeof agAll !== 'function') return [];
  // 重開了（含 ⌘Z 復原結案）就不再列這則結案通知；伺服器也在重開時拿掉 closedNotice
  return agAll().filter(d => { const n = sdAgClosed(d); return n && n.to === who && n.by !== who && Number(agState(d).doneAt) > 0; }).map(d => {
    const n = sdAgClosed(d);
    return { kind: 'agclosed', ref: d.id, at: Number(n.at) || 0, seen: !!n.seenAt, tone: 'replied', title: `${person(n.by)} 結案了你建立的議題`, text: docObjectName(d) + (n.conclusion ? ' · 有寫結論' : ' · 沒有寫結論') };
  });
}
function sdAgClosedSeen(id) {
  const d = typeof agFind === 'function' ? agFind(id) : null;
  const n = sdAgClosed(d);
  if (!n || n.to !== DB.me || n.seenAt) return false;
  n.seenAt = Date.now();
  return true;
}
const sdBaseMarkAll45 = ntMarkAllSeen;
ntMarkAllSeen = function () {
  let n = sdBaseMarkAll45();
  let k = 0;
  sdAgClosedNotices().forEach(i => { if (!i.seen && sdAgClosedSeen(i.ref)) k++; });
  if (k && typeof opTouch === 'function') opTouch();
  if (SD_NT_PREF.unread.size) { SD_NT_PREF.unread.clear(); sdNtPrefSave(); }
  return n + k;
};

/* ------------------------------------------------------------------ */
/* 第 45 輪（S-e）：通知動作——開來源、標已讀／未讀、這類不再通知                                 */
/* 列帶 data-obj-ty="notice" data-obj-id="<種類>:<ref>"；動作清單 sdNoticeUiDef() 給第 49a 輪的共用動作核心登記  */
/* （⋯、右鍵、Shift+F10、長按共用），這裡不自己做選單。                                              */
/* ------------------------------------------------------------------ */
const SD_NT_PREF_KEY = 'notice.prefs';
const SD_NT_PREF = (() => {
  const raw = typeof SETTINGS !== 'undefined' && SETTINGS && SETTINGS.personal ? String(SETTINGS.personal[SD_NT_PREF_KEY] || '') : '';
  const m = raw.match(/^mute:([^|]*)\|unread:(.*)$/);
  return { mute: new Set(m ? m[1].split(',').filter(Boolean) : []), unread: new Set(m ? m[2].split(',').filter(Boolean) : []) };
})();
/** 可以關掉的種類（要你回覆、做決定、提醒的不能關：那是要做的事，不只是通知）。留言兩種一起算。 */
const SD_NT_MUTABLE = { notice: '@ 我', line: '留言', reply: '回覆我的', task: '指派給我', agverdict: '議題結論', agclosed: '議題結案' };
const sdNtMuteKey = kind => (kind === 'page' ? 'line' : kind);
function sdNtPrefSave() {
  const unread = [...SD_NT_PREF.unread];
  let value = `mute:${[...SD_NT_PREF.mute].join(',')}|unread:${unread.join(',')}`;
  while (value.length > 1900 && unread.length) { unread.shift(); value = `mute:${[...SD_NT_PREF.mute].join(',')}|unread:${unread.join(',')}`; }
  SD_NT_PREF.unread = new Set(unread);
  if (typeof SETTINGS === 'undefined' || !SETTINGS || !SETTINGS.personal) return;
  SETTINGS.personal[SD_NT_PREF_KEY] = value;
  if ((initialState.dataSource || 'prototype') !== 'database') return;
  fetch('/api/company/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: SD_NT_PREF_KEY, value }) })
    .then(res => { if (!res.ok) throw new Error(String(res.status)); })
    .catch(() => toast('通知設定沒有存起來，重新整理後會回到原本的樣子'));
}
/** 找回一則（列上的 data-obj-id＝種類:ref）。 */
function sdNtFind(objId) {
  const k = String(objId || '');
  // 用畫面上的那一份（已套用留言已讀、標為未讀、這類不再通知），選單的「標為已讀／未讀」才跟列上的藍點一致
  return ntItems().find(i => sdNtKey(i) === k) || null;
}
/** 標為已讀：照種類寫回各自的已讀欄位（請你回覆的要打開那一列才算，D1）。 */
function sdNtMarkOne(i) {
  SD_NT_PREF.unread.delete(sdNtKey(i));
  if (i.kind === 'notice') { const r = rqFind(i.ref); if (r && !r.seenAt) commit('update', '通知已讀', rqText(r), () => { r.seenAt = Date.now(); return ['標為已讀']; }); }
  else if (i.kind === 'remind') sdRmSeen(i.ref);
  else if (sdNtComment(i)) sdNtSeenSave([sdNtKey(i)]);
  else if (i.kind === 'agclosed') { if (sdAgClosedSeen(i.ref) && typeof opTouch === 'function') opTouch(); }
  else if (i.kind === 'task' || i.kind === 'agclose' || i.kind === 'agverdict') {
    const d = typeof agFind === 'function' ? agFind(i.ref) : null;
    const st = d ? agState(d) : null;
    const slot = !st ? null : i.kind === 'task' ? null : i.kind === 'agclose' ? st.proposal : st.verdict;
    if (st && i.kind === 'task' && !st.assignSeenAt) { st.assignSeenAt = Date.now(); if (typeof opTouch === 'function') opTouch(); }
    if (slot && !slot.seenAt) { slot.seenAt = Date.now(); if (typeof opTouch === 'function') opTouch(); }
  }
}
/** 動作：開來源（同點一列）。 */
function sdNtActOpen(i) { SD_NT_PREF.unread.delete(sdNtKey(i)); sdNtPrefSave(); return sdNtOpen(i); }
/** 動作：標為已讀／未讀。未讀只記在自己的通知設定（不改對方看到的「已讀」）。 */
function sdNtActToggleSeen(i) {
  const k = sdNtKey(i);
  if (sdNtDot(i)) {
    if (i.kind === 'ask' && !SD_NT_PREF.unread.has(k)) return toast('請你回覆的要打開那一列才算已讀');
    sdNtMarkOne(i);
    if (S.sd.ntFresh) S.sd.ntFresh.delete(k);
  } else {
    SD_NT_PREF.unread.add(k);
  }
  sdNtPrefSave();
  render();
  if (typeof paintNoticeBadge === 'function') paintNoticeBadge();
}
/** 動作：這類不再通知（可復原：toast 的復原，或通知頁標題列的「恢復」）。 */
function sdNtActMute(i) {
  const key = sdNtMuteKey(i.kind);
  if (!SD_NT_MUTABLE[key]) return toast('要你回覆、做決定或提醒的通知不能關');
  SD_NT_PREF.mute.add(key);
  sdNtPrefSave();
  render();
  if (typeof paintNoticeBadge === 'function') paintNoticeBadge();
  toast(`「${SD_NT_MUTABLE[key]}」不再通知`, () => sdNtUnmute(key));
}
function sdNtUnmute(key) {
  if (key) SD_NT_PREF.mute.delete(key); else SD_NT_PREF.mute.clear();
  sdNtPrefSave();
  render();
  if (typeof paintNoticeBadge === 'function') paintNoticeBadge();
}
/** 給第 49a 輪的動作核心：UI_ACTIONS.register('notice', sdNoticeUiDef())（完整寫法；函式宣告會提升）。
    物件 { ty:'notice', id:'<種類>:<ref>', i }；id 就是列上的 data-obj-id。 */
function sdNoticeUiDef() {
  return {
    name: '通知',
    title: o => o.i.title,
    resolve: id => {
      const i = sdNtFind(id);
      return i ? { ty: 'notice', id, i } : null;
    },
    actions: o => [
      { id: 'seen', label: sdNtDot(o.i) ? '標為已讀' : '標為未讀', icon: sdNtDot(o.i) ? 'check' : 'dot', key: 'U', g: 1, star: true, can: x => !(x.i.kind === 'ask' && sdNtDot(x.i) && !SD_NT_PREF.unread.has(sdNtKey(x.i))), run: x => sdNtActToggleSeen(x.i) },
      { id: 'mute', label: '這類不再通知', icon: 'bell', g: 1, can: x => !!SD_NT_MUTABLE[sdNtMuteKey(x.i.kind)], run: x => sdNtActMute(x.i) },
      { id: 'open', label: '開來源', icon: 'goto', key: '↵', g: 3, star: true, run: x => sdNtActOpen(x.i) }
    ]
  };
}
const sdBaseMarkAll = ntMarkAllSeen;
ntMarkAllSeen = function () {
  const unreadComments = SD_SEEN ? ntItems().filter(i => sdNtComment(i) && !i.seen).map(sdNtKey) : [];
  const unreadRm = (DB.reminders || []).filter(r => r.who === DB.me && !r.seenAt && (r.st === 'sent' || r.st === 'failed'));
  // 第 26 輪補缺 26g：已讀標記全部在同一個動作的 apply() 裡做（通知、議題、提醒的 seenAt），排進佇列的是「這次動作」——
  // 先前在動作之外標、靠自動保存送：未讀超過 200 則時被「自動保存一次改了 200 列以上」攔下換回未讀，每次打開都重來、
  // 還跳「資料沒有載入完整」；1.5 秒內做了別的事也會被當成漂移換回。打開通知匣不出「已更新」提示（opQuietCommit）。
  let n = 0;
  const mark = () => {
    n = sdBaseMarkAll();
    const t = Date.now();
    unreadRm.forEach(r => { r.seenAt = t; });
  };
  if (typeof opQuietCommit === 'function') opQuietCommit('通知', '通知已讀', mark);
  else mark();
  sdNtSeenSave(unreadComments);
  return n + unreadComments.length + unreadRm.length;
};
const sdBaseNtOpen = ntOpen;
ntOpen = function (kind, ref) {
  if (kind === 'agclosed') {
    if (sdAgClosedSeen(ref) && typeof opTouch === 'function') opTouch();
    if (typeof closeDrawer === 'function') closeDrawer();
    return openDocPage(ref);
  }
  if (kind !== 'remind') return sdBaseNtOpen(kind, ref);
  if (typeof closeDrawer === 'function') closeDrawer();
  sdRmSeen(ref);
  S.sd.rmSel = 'm:' + ref;
  S.sd.rmLook = false;
  srGo('remind');
};
/** 點一則：請你回覆／回覆我的打開詢問與回覆那一列；只通知標已讀後跳到那一行；其他照原本的落點。 */
function sdNtOpen(i) {
  if (SD_NT_PREF.unread.delete(sdNtKey(i))) sdNtPrefSave();
  if (i.kind === 'ask' || i.kind === 'reply') return srFocus(i.ref);
  if (sdNtComment(i) && !i.seen) sdNtSeenSave([sdNtKey(i)]);
  if (i.kind === 'notice') {
    const r = rqFind(i.ref);
    if (r && !r.seenAt) commit('update', '通知已讀', rqText(r), () => { r.seenAt = Date.now(); return ['標為已讀']; });
  }
  return ntOpen(i.kind, i.ref);
}
function sdNtMarkAll() {
  const n = ntMarkAllSeen();
  render();
  toast(n ? `${n} 則標為已讀；請你回覆的要打開那一列才算已讀` : '沒有可以標為已讀的通知');
}
const SD_NT_COLS = [
  { k: 'dot', label: '', type: 'html', w: '24px', get: x => (sdNtDot(x.i) ? '<span class="nt-dot" aria-label="未讀"></span>' : '') },
  { k: 'who', label: '誰', type: 'html', w: '140px', get: x => sdWho(x.who) },
  { k: 'title', label: '什麼事', type: 'html', w: '260px', get: x => `<span class="sd-q${sdNtDot(x.i) ? ' b' : ''}">${esc(x.i.title)}</span><span class="sd-q sd-q2">${esc(x.i.text || '')}</span>` },
  { k: 'text', label: '內容', type: 'html', get: x => `<span class="sd-q" title="${esc(x.i.text || '')}">${esc(x.i.text || '')}</span>` },
  { k: 'kind', label: '種類', type: 'html', w: '104px', get: x => `<span class="ssot-tag ${ssotTone(sdNtKind(x.i).tone)}">${esc(sdNtKind(x.i).label)}</span>` },
  { k: 'at', label: '時間', type: 'html', w: '104px', get: x => `<span class="ssot-date">${esc(ntTime(x.i.at))}</span>` }
];
function sdNotifyView() {
  const items = typeof ntItems === 'function' ? ntItems() : [];
  if (!S.sd.ntFresh) S.sd.ntFresh = new Set(items.filter(i => !i.seen).map(sdNtKey));
  const test = (SD_NT_CHIPS.find(c => c[0] === S.sd.ntChip) || SD_NT_CHIPS[0])[2];
  const q = String(S.sd.ntQ || '').trim().toLowerCase();
  const shown = items.filter(i => test(i) && (!q || [i.title, i.text].some(v => String(v || '').toLowerCase().includes(q))));
  const unread = items.filter(i => !i.seen).length;
  const page = shown.slice(0, S.sd.ntShow);
  const rows = page.map(i => ({ key: sdNtKey(i), i, who: sdNtWho(i), title: i.title }));
  const filters = ssotFilters({
    id: 'sdNotify',
    chips: SD_NT_CHIPS.map(([k, label, f]) => ({ label, count: k === 'all' || k === 'unread' ? items.filter(f).length : null, on: S.sd.ntChip === k, onClick: () => sdSet('ntChip', k) })),
    search: { value: S.sd.ntQ, placeholder: '搜尋通知', onInput: v => sdSet('ntQ', v) }
  });
  const table = ssotTable({ id: 'sdNotify', label: '通知', cols: SD_NT_COLS, rows, empty: items.length ? '沒有符合篩選的通知' : '沒有通知', onRow: (x, how) => { if (how && how.open) sdNtOpen(x.i); } });
  const more = shown.length > page.length ? `<div class="sd-more"><button type="button" class="btn sm" data-sd-nt-more ${bind('click', () => sdSet('ntShow', S.sd.ntShow + 30))}>載入更早的（還有 ${shown.length - page.length} 則）</button></div>` : '';
  const all = `<button class="btn sm sd-soft" type="button" data-sd-nt-all ${bind('click', () => sdNtMarkAll())}>全部標為已讀</button>`;
  const muted = [...SD_NT_PREF.mute].filter(k => SD_NT_MUTABLE[k]);
  const restore = muted.length ? ` <button type="button" class="sd-link" data-sd-nt-unmute ${bind('click', () => sdNtUnmute(''))}>恢復「${esc(muted.map(k => SD_NT_MUTABLE[k]).join('、'))}」通知</button>` : '';
  return sdHead('跟我有關、不一定要我做事', '通知', esc(`${unread} 則未讀 · 請你回覆 / 做決定的另外在「詢問與回覆」計時`) + restore, sdHeadR([], '', () => {}, all)) + filters + table + more +
    '<div class="ssot-hint">點一列：請你回覆的會跳到「詢問與回覆」並展開那一列；留言跳到那一天的日誌那一行</div>';
}
/* 鈴鐺（-b）：小浮層，不再蓋住半頁。打開＝讀過只通知那幾種（與原本的通知匣相同），這一次仍看得出哪幾則是新的。 */
function sdBell() {
  const anchor = root.querySelector('#noticeBtn');
  const items = typeof ntItems === 'function' ? ntItems() : [];
  ntFresh = new Set(items.filter(i => !i.seen).map(ntKey));
  ntMarkAllSeen();
  // 請你回覆／做決定的那一則：在浮層裡就地回（決策點選項、一般請求打一句就送出），不用跳頁。
  const quick = i => {
    if (i.kind !== 'ask') return '';
    const r = rqFind(i.ref);
    if (!r || !rqCanAnswer(r) || r.firstReplyAt) return '';
    if (r.kind === 'decision' && r.choice == null) return `<div class="sd-bell-q">${(r.options || []).map((o, k) => `<button type="button" class="btn sm" data-sd-bell-opt="${esc(r.id)}:${k}" ${bind('click', () => { rqChoose(r.id, k); sdBell(); })}>${esc(o)}</button>`).join('')}</div>`;
    return `<div class="sd-bell-q"><input type="text" class="om-in" maxlength="500" data-sd-bell-reply="${esc(r.id)}" placeholder="回覆 ${esc(person(r.from))}…" aria-label="回覆" ${bind('keydown', (event, element) => {
      if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      sdBellReply(r.id, element.value);
    })}><button type="button" class="btn sm pri" ${bind('click', (event, element) => sdBellReply(r.id, element.previousElementSibling ? element.previousElementSibling.value : ''))}>送出</button></div>`;
  };
  const row = i => `<div class="sd-bell-i"><button type="button" class="sd-bell-o" title="${esc(i.title + '：' + (i.text || ''))}" ${bind('click', () => { sdPopClose(); sdNtOpen(i); })}>${ntFresh.has(ntKey(i)) ? '<span class="nt-dot" aria-label="新的"></span>' : '<span class="sd-dot-x"></span>'}${sdAv(sdNtWho(i))}<span class="sd-bell-b"><b>${esc(i.title)}</b><span>${esc(i.text || '')}</span></span><em>${esc(ntTime(i.at))}</em></button>${quick(i)}</div>`;
  const html = `<div class="sd-pop-h sd-bell-h"><span>通知</span><button type="button" class="sd-link" ${bind('click', () => { sdNtMarkAll(); sdBell(); })}>全部已讀</button></div>
    <div class="sd-bell-l">${items.slice(0, 4).map(row).join('') || '<div class="ssot-dim sd-cal-e">目前沒有通知</div>'}</div>
    <div class="sd-pop-a"><button type="button" class="sd-link" data-sd-focus data-sd-bell-all ${bind('click', () => { sdPopClose(); srGo('notify'); })}>在訊號看全部通知</button><span class="ssot-fsp"></span><span class="sd-hint">G 然後 N</span></div>`;
  sdPopOpen(anchor, html, 380, { alignRight: true, mode: 'bell' });
  if (typeof paintNoticeBadge === 'function') paintNoticeBadge();
}
function sdBellReply(id, value) {
  const x = String(value || '').trim();
  if (!x) return toast('先寫下回覆');
  rqDrafts.set(id, x);
  rqReply(id);
  sdBell();
}
openNotices = function () { sdBell(); };
NT_LABEL.remind = '到時間的提醒';

/* ------------------------------------------------------------------ */
/* S-07 收工檢查                                                        */
/* ------------------------------------------------------------------ */
const SD_CL_GROUPS = [{ k: 'block', label: '擋收工' }, { k: 'task', label: '任務與議題' }, { k: 'today', label: '今日議題' }];
function sdClRows() {
  const blockers = new Set(rqBlockers().map(r => r.id));
  const late = rqLate().map(r => ({ key: 'l:' + r.id, group: 'block', kind: 'late', r, blocking: blockers.has(r.id), title: rqText(r) }));
  const tasks = (typeof agOpenToday === 'function' ? agOpenToday() : []).map(d => ({ key: 'g:' + d.id, group: 'task', kind: 'agenda', d, title: docObjectName(d) }));
  const today = rqTodayOpen().map(t => ({ key: 't:' + t.id, group: 'today', kind: 'today', t, title: rqTodayText(t) }));
  return [...late, ...tasks, ...today];
}
function sdClDefer(id) {
  const el = root.querySelector('[data-sd-defer="' + CSS.escape(id) + '"]');
  rqDeferDrafts.set(id, el ? el.value : rqDeferDrafts.get(id) || '');
  rqDeferStay = true;
  try { rqDefer(id); } finally { rqDeferStay = false; }
}
function sdClBtn(label, fn, cls, attr) {
  return `<button type="button" class="btn sm ${cls || ''}" ${attr || ''} ${bind('click', event => { event.stopPropagation(); fn(); })}>${label}</button>`;
}
function sdClStatus(x) {
  if (x.kind === 'late') {
    const r = x.r;
    if (!x.blocking) return `<span class="ssot-st muted">${r.deferReason ? '已延後' : '已追蹤'}</span>`;
    return `<span class="ssot-st danger">逾期未回</span>`;
  }
  if (x.kind === 'agenda') {
    const st = agState(x.d);
    if (agOverdue(x.d)) return `<span class="ssot-st danger">任務逾期</span>`;
    return `<span class="ssot-st warn">${agIsTask(x.d) ? '任務' : '議題'} · ${esc(agDueLabel(st.due))}</span>`;
  }
  return `<span class="ssot-st warn">今日議題</span>`;
}
function sdClActs(x) {
  if (x.kind === 'late') {
    const r = x.r;
    if (r.to === DB.me) {
      if (r.deferReason) return `<span class="sd-hint">已延後：${esc(r.deferReason)}</span>`;
      return sdClBtn('現在回', () => { S.sd.clReply = S.sd.clReply === r.id ? '' : r.id; render(); setTimeout(() => root.querySelector('[data-sr-input="' + CSS.escape(r.id) + '"]')?.focus(), 0); }, (S.sd.clMain === r.id ? 'pri sd-main' : 'sd-soft'), `data-sd-reply="${esc(r.id)}"`) +
        `<input type="text" class="om-in sd-defer" maxlength="200" data-sd-defer="${esc(r.id)}" placeholder="延後理由（一次）" aria-label="延後理由" value="${esc(rqDeferDrafts.get(r.id) || '')}" ${bind('input', (event, element) => rqDeferDrafts.set(r.id, element.value))} ${bind('keydown', event => {
          if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
          event.preventDefault();
          sdClDefer(r.id);
        })} ${bind('click', event => event.stopPropagation())}>` +
        `<button type="button" class="sd-link" data-sd-defer-go="${esc(r.id)}" ${bind('click', event => { event.stopPropagation(); sdClDefer(r.id); })}>延後</button>`;
    }
    if (rqNudgedAfterLate(r)) return `<span class="sd-hint">${svg('check', 11)} 已追蹤</span>`;
    return sdClBtn(svg('bell', 12) + ' 提醒他', () => rqNudge(r.id), 'red', `data-sd-nudge="${esc(r.id)}"`) + `<span class="sd-hint">${esc(sdLinked(r.to) ? 'LINE 私訊' : '站內通知')}</span>`;
  }
  if (x.kind === 'agenda') {
    const over = agOverdue(x.d);
    return `<button type="button" class="sd-link" ${bind('click', event => { event.stopPropagation(); openDocPage(x.d.id); })}>打開</button>` +
      sdClBtn(svg('check', 12) + ' 完成', () => agComplete(x.d.id), 'sd-soft') +
      (over ? '<span class="sd-hint">逾期的不會自動延</span>' : `<button type="button" class="sd-link" ${bind('click', event => { event.stopPropagation(); agCarryTo(x.d.id, dadd(TODAY, 1)); render(); })}>明天</button>`);
  }
  return sdClBtn(svg('check', 12) + ' 完成', () => rqCompleteToday(x.t.id), 'sd-soft', `data-sd-today-done="${esc(x.t.id)}"`) +
    `<button type="button" class="sd-link" data-sd-today-defer="${esc(x.t.id)}" ${bind('click', event => { event.stopPropagation(); rqDeferToday(x.t.id); })}>明天</button>`;
}
/** 收工檢查的窄版（第 45 輪畫面修正）：1280 以下（含 1180 右側「收工後」開著）處理欄不放在表格欄裡橫捲，
    改成列下方一行（理由輸入＋按鈕）；狀態欄也收窄。 */
const sdClNarrow = () => (typeof gsMedia === 'function' ? gsMedia('(max-width: 1279px)') === true : false);
let sdClWasNarrow = null;
doc.defaultView && doc.defaultView.addEventListener('resize', () => {
  const now = sdClNarrow();
  if (sdClWasNarrow !== null && now !== sdClWasNarrow && S.wb === 'signal' && S.sr && S.sr.node === 'close') render();
  sdClWasNarrow = now;
}, { signal: controller.signal });
/* 量容器：寬版畫出來後處理欄撐出橫捲 → 記下需要的寬度、改窄版；容器之後夠寬（≥ 記下的寬度）→ 回寬版。
   ResizeObserver 看的是外框裡高度 0 的探針（ssotTable 自帶），寬度變了才叫，下一個畫面再量，不會觸發 ResizeObserver 迴圈。 */
function sdClFitCheck() {
  if (!(S.wb === 'signal' && S.sr && S.sr.node === 'close')) return;
  const t = root.querySelector('[data-ssot-tbl="sdClose"]');
  const w = t && t.closest('.ssot-tbl-wrap');
  if (!w || !w.clientWidth) return;
  if (!S.sd.clNarrow && !sdClNarrow() && w.scrollWidth > w.clientWidth + 1) {
    S.sd.clNeed = w.scrollWidth;
    S.sd.clNarrow = true;
    render();
    return;
  }
  if (S.sd.clNarrow && S.sd.clNeed && w.clientWidth >= S.sd.clNeed) {
    S.sd.clNarrow = false;
    render();
  }
}
// 量測放到下一個畫面（版面排完，字型、側欄都到位）再做，不在重畫的當下量到過渡中的寬度
const sdClNextFrame = f => (doc.defaultView && doc.defaultView.requestAnimationFrame ? doc.defaultView.requestAnimationFrame(() => f()) : setTimeout(f, 16));
const sdClRo = typeof ResizeObserver === 'function' ? new ResizeObserver(() => sdClNextFrame(sdClFitCheck)) : null;
let sdClRoProbe = null;
if (sdClRo) controller.signal.addEventListener('abort', () => sdClRo.disconnect());
function sdClWatch() {
  const t = root.querySelector('[data-ssot-tbl="sdClose"]');
  const probe = t && t.closest('.ssot-tbl-wrap') ? t.closest('.ssot-tbl-wrap').querySelector(':scope > .ssot-fit-probe') : null;
  if (sdClRo && probe && probe !== sdClRoProbe) {
    if (sdClRoProbe) sdClRo.unobserve(sdClRoProbe);
    sdClRo.observe(probe);
    sdClRoProbe = probe;
  }
  sdClNextFrame(sdClFitCheck);
}
const SD_CL_COLS = [
  {
    k: 'ck', label: '', type: 'html', w: '34px',
    get: x => x.kind === 'late'
      ? `<input type="checkbox" class="ssot-pick" disabled aria-label="回覆或寫延後理由才能結束" title="回覆或寫延後理由才能結束">`
      : `<input type="checkbox" class="ssot-pick" aria-label="完成：${esc(x.title)}" ${bind('click', event => { event.stopPropagation(); if (x.kind === 'agenda') agComplete(x.d.id); else rqCompleteToday(x.t.id); })}>`
  },
  { k: 'text', label: '事項', type: 'html', get: x => `<span class="sd-q" title="${esc(x.title)}">${esc(x.title)}${x.kind === 'late' ? `<span class="ssot-dim">（${esc(x.r.to === DB.me ? person(x.r.from) + ' 問' : '問 ' + rqName(x.r.to))}）</span>` : ''}</span>` },
  { k: 'st', label: '狀態', type: 'html', w: '150px', get: sdClStatus },
  { k: 'act', label: '處理', type: 'html', w: '400px', get: x => `<span class="sd-acts">${sdClActs(x)}</span>` }
];
function sdCloseView() {
  const all = sdClRows();
  const blockers = rqBlockers();
  const closed = DB.dayClose[DB.me] && DB.dayClose[DB.me][TODAY];
  const chip = S.sd.clChip;
  const shown = chip === 'all' ? all : all.filter(x => x.group === chip);
  const count = g => all.filter(x => x.group === g).length;
  const filters = ssotFilters({
    id: 'sdClose',
    chips: [{ label: '全部', count: all.length, on: chip === 'all', onClick: () => sdSet('clChip', 'all') }, ...SD_CL_GROUPS.map(g => ({ label: g.label, count: count(g.k), on: chip === g.k, onClick: () => sdSet('clChip', g.k) }))]
  });
  // 依表格容器的實際寬度決定（第 45 輪畫面複驗）：放不下完整處理欄（含右側「收工後」、檢查器等任何面板組合）就改列下方一行
  const narrow = sdClNarrow() || S.sd.clNarrow === true;
  sdClWasNarrow = sdClNarrow();
  // 一個畫面一顆實心主按鈕：擋收工時，第一件「要我回」的「現在回」；不擋時是底部的「確認收工」
  S.sd.clMain = blockers.length ? (blockers.find(r => r.to === DB.me && !r.deferReason) || {}).id || '' : '';
  const cols = narrow ? SD_CL_COLS.filter(c => c.k !== 'act').map(c => (c.k === 'st' ? { ...c, w: '104px' } : c)) : SD_CL_COLS;
  const table = ssotTable({
    id: 'sdClose', label: '收工檢查', cols, rows: shown, groups: SD_CL_GROUPS, keyNav: false,
    empty: '都處理完了', onRow: () => {},
    after: (x, span) =>
      (narrow ? `<tr class="sd-cl-ar" data-sd-cl-ar="${esc(x.key)}"><td colspan="${span}"><div class="sd-acts sd-acts-row">${sdClActs(x)}</div></td></tr>` : '') +
      (x.kind === 'late' && S.sd.clReply === x.r.id ? `<tr class="sr-xr"><td colspan="${span}"><div class="sr-x">${rqMsgs(x.r)}${srCompose(x.r)}</div></td></tr>` : '')
  });
  const d = new Date(TODAY + 'T00:00:00');
  const cap = `${srMd(TODAY)}（${SD_WD[d.getDay()]}）· ${person(DB.me)}`;
  const title = all.length ? `收工前，還有 ${all.length} 件沒結束` : '收工檢查';
  const top = closed ? `<div class="sd-closed" data-sd-closed>${svg('moon', 12)} 已於 ${esc(closed)} 收工 · <button type="button" class="sd-link" ${bind('click', () => { S.sd.clChip = 'all'; render(); })}>再檢查一次</button></div>` : '';
  const bar = blockers.length
    ? `<div class="sd-closebar block" data-sd-closebar>${svg('lock', 14)}<b id="sdCloseWhy">還差 ${blockers.length} 件才能收工：回覆或寫下延後理由</b><span class="ssot-fsp"></span>${sdDisabledWhy('<button type="button" class="btn" disabled aria-describedby="sdCloseWhy" data-sd-confirm-close>確認收工</button>', sdCloseWhyText(blockers))}</div>`
    : `<div class="sd-closebar" data-sd-closebar>${svg(closed ? 'moon' : 'check', 14)}<b>${closed ? '已收工；有新的事再按一次' : '擋收工的都處理完了，可以收工'}</b><span class="ssot-fsp"></span><button type="button" class="btn pri" data-sd-confirm-close ${bind('click', () => rqConfirmClose())}>確認收工</button></div>`;
  const carried = rqTodayOpen();
  const side = `<aside class="ssot-insp sd-insp" aria-label="收工後">
    <div class="sd-tabs"><button type="button" class="on">收工後</button><button type="button" disabled title="AI 還沒接上">AI <span class="ssot-tag info">未接上</span></button></div>
    <div class="sd-lbl b">按下確認收工後</div>
    <div class="sd-after">${[['repeat', '沒動的今日議題延到明天，記下帶過幾次'], ['calendar', '議題物件一起帶到明天；逾期任務不延，留在原地'], ['clock', '記下收工時間，訊號頁顯示「已於 HH:MM 收工」'], ['msgSq', '18:00 的 LINE 收工摘要改成「已收工」']].map(([ic, t]) => `<div>${svg(ic, 14)}<span>${esc(t)}</span></div>`).join('')}</div>
    <div class="sd-lbl">明天 ${esc(srMd(dadd(TODAY, 1)))} 日誌開頭會出現</div>
    <div class="sd-carry">${carried.map(t => `<span class="ssot-tag warn">從昨天帶來 · ${esc(rqTodayText(t))}</span>`).join('') || '<span class="ssot-dim">沒有要帶過去的</span>'}</div>
  </aside>`;
  return `<div class="ssot-split open sd-split"><div class="ssot-main">${top}${sdHead(cap, title, esc('擋收工的要先處理；其他逐項決定，沒動的今日議題會自動延到明天'), '')}${filters}${table}${bar}</div>${side}</div>`;
}
/* 停用的按鈕要說原因（第 45 輪 S-c · C-12；第 37 輪 G-20 的共用機制上線前的接點）：
   外層 span 可聚焦、hover／聚焦時貼著按鈕出現原因；data-disabled-why 帶同一句，給第 37 輪的機制接手。 */
function sdDisabledWhy(buttonHtml, why) {
  return `<span class="sd-why" tabindex="0" data-disabled-why="${esc(why)}">${buttonHtml}<span class="sd-why-t" role="tooltip">${esc(why)}</span></span>`;
}
/** 收工停用的原因：擋著的是哪幾件、要怎麼解（自己回覆或延後；對方的就提醒他）。 */
function sdCloseWhyText(blockers) {
  const name = r => `「${String(rqText(r)).slice(0, 18)}」${r.to === DB.me ? '要回覆或寫延後理由' : '要提醒 ' + rqName(r.to)}`;
  const head = blockers.slice(0, 2).map(name).join('；');
  return `還不能收工：${head}${blockers.length > 2 ? `，還有 ${blockers.length - 2} 件` : ''}`;
}
/* 收工的家在訊號（J-14、S-07）：⌘K「我收工了」、延後理由送出後、看板舊入口都打開這一頁。
   日誌今天的右側收工分頁（A 線 journal-assist）維持原樣，只有別處改成到這裡。 */
const sdBaseOpenClose = rqOpenClose;
rqOpenClose = function () {
  const inJournal = S.wb === 'journal' && space === 'team' && (S.tab === 0 || S.tab === undefined);
  if (inJournal || space !== 'team') return sdBaseOpenClose();
  if (typeof closeModal === 'function') closeModal();
  srGo('close');
};

/* ------------------------------------------------------------------ */
/* S-08 處理紀錄                                                        */
/* ------------------------------------------------------------------ */
const SD_HD_ACT = {
  ignore: ['忽略', 'muted'], done: ['標記已處理', 'ok'], adopt: ['納入追蹤', 'pri'], task: ['建成任務', 'pri'], merge: ['併入', 'info'],
  retime: ['改時間', 'info'], cancel: ['取消提醒', 'muted'], rmdone: ['完成了', 'ok'], reply: ['已回覆', 'ok'], defer: ['延後', 'warn'], resolve: ['結案', 'ok'], close: ['收工', 'muted']
};
const SD_HD_CHIPS = [['all', '全部'], ['rq', '詢問與回覆'], ['line', 'LINE 判讀'], ['find', '系統發現'], ['remind', '提醒']];
function sdHdAt(s) { const t = Date.parse(String(s || '').replace(' ', 'T')); return Number.isFinite(t) ? t : 0; }
function sdHdRows() {
  const out = [];
  const push = (o) => out.push({ key: o.cat + ':' + o.act + ':' + o.id, ...o });
  for (const r of (DB.requests || []).filter(x => srVisible(x))) {
    const src = srSource(r).label;
    if (r.firstReplyAt && r.kind !== 'discuss' && r.kind !== 'promise') {
      const last = (r.replies || []).filter(m => !m.note && !m.defer).pop();
      push({ cat: 'rq', act: 'reply', id: r.id, at: r.firstReplyAt, item: srText(r), src, who: last ? last.w : r.to, result: '花 ' + rqDur((r.firstReplyAt - r.sentAt) / HOUR), undo: rqCanUndoReply(r) ? { label: '撤回', fn: () => srUndo(r.id) } : null, open: () => srFocus(r.id) });
    }
    if (r.deferredAt) push({ cat: 'rq', act: 'defer', id: r.id, at: r.deferredAt, item: srText(r), src, who: r.to, result: '理由：' + (r.deferReason || ''), fixed: '只能一次', open: () => srFocus(r.id) });
    if (r.resolvedAt) push({ cat: 'rq', act: 'resolve', id: r.id, at: r.resolvedAt, item: srText(r), src, who: (r.conclusion && r.conclusion.by) || '', result: r.conclusion ? '結論：' + r.conclusion.text : '', open: () => srFocus(r.id) });
  }
  for (const c of (typeof SG === 'object' ? SG.cands : []).filter(x => x.st === 'adopted' || x.st === 'merged' || x.st === 'ignored')) {
    const rq = c.target && rqFind(c.target), it = c.target && DB.issues.find(i => i.id === c.target);
    const act = c.st === 'ignored' ? 'ignore' : c.st === 'merged' ? 'merge' : rq ? 'adopt' : 'task';
    push({
      cat: 'line', act, id: c.id, at: sdHdAt(c.handledAt), item: c.quote, src: 'LINE · ' + c.group, who: DB.me,
      result: c.st === 'ignored' ? '理由：' + (c.reason || '') : rq ? '→ 詢問與回覆' : it ? `→ 任務「${it.t}」` : '→ 已併入',
      undo: c.st === 'ignored' ? { label: '放回', fn: () => sgReopen(c.id) } : null,
      open: () => (rq ? srFocus(rq.id) : it ? openDrawer('issue', it.id) : null)
    });
  }
  const live = new Map(buildSignals().map(s => [s.id, s]));
  for (const id of Object.keys(DB.signalDone || {}).filter(k => DB.signalDone[k] && live.has(k))) {
    const s = live.get(id);
    push({ cat: 'find', act: 'done', id, at: S.sd.doneAt[id] || 0, item: s.ti, src: '系統發現 · ' + sgSourceOf(id), who: DB.me, result: '再發生會再出現', undo: { label: '放回', fn: () => sdUndone(id) }, open: () => s.jump && s.jump() });
  }
  for (const r of (DB.reminders || []).filter(sdRmVisible)) {
    const open = () => { S.sd.rmSel = 'm:' + r.id; srGo('remind'); };
    // 動作發生的時刻：伺服器的 updatedAt（讀回來是 changed）；沒有就用建立時間。
    const when = r.changed || r.created || 0;
    if (r.st === 'cancelled') push({ cat: 'remind', act: 'cancel', id: r.id, at: when, item: r.text, src: '提醒', who: r.by, result: '', open });
    else if (r.st === 'done') push({ cat: 'remind', act: 'rmdone', id: r.id, at: when, item: r.text, src: '提醒', who: r.who, result: r.task ? '任務只加一則留言' : '', open });
    if (r.snoozed > 0 && r.st !== 'cancelled') push({ cat: 'remind', act: 'retime', id: r.id, at: when, item: r.text, src: '提醒', who: r.who, result: `改過 ${r.snoozed} 次 → ${sdWhen(r.at)}`, open });
  }
  for (const l of (DB.dayLogs || []).filter(x => x.kind === 'close')) {
    push({ cat: 'close', act: 'close', id: (l.w || '') + l.day, at: l.at || sdHdAt(l.day + ' ' + (l.t || '00:00')), item: `${person(l.w)} ${srMd(l.day)}`, src: '收工檢查', who: l.w, result: l.text || '', open: null });
  }
  return out.sort((a, b) => (b.at || 0) - (a.at || 0));
}
function sdUndone(id) {
  delete DB.signalDone[id];
  delete S.sd.doneAt[id];
  if (typeof polishSaveSignalDone === 'function') polishSaveSignalDone();
  render();
  toast('放回系統發現');
}
function sdHdFilter(rows) {
  const q = String(S.sd.hdQ || '').trim().toLowerCase();
  const span = { today: 1, week: 7, month: 30 }[S.sd.hdSpan] || 0;
  const since = span ? new Date(new Date().setHours(0, 0, 0, 0)).getTime() - (span - 1) * 864e5 : 0;
  return rows.filter(x => (S.sd.hdChip === 'all' || x.cat === S.sd.hdChip) && (!S.sd.hdWho || x.who === S.sd.hdWho) && (!since || (x.at && x.at >= since)) && (!q || [x.item, x.src, x.result, person(x.who)].some(v => String(v || '').toLowerCase().includes(q))));
}
const SD_HD_COLS = [
  { k: 'at', label: '時間', type: 'html', w: '110px', get: x => `<span class="ssot-date">${esc(x.at ? sdStamp(x.at) : '—')}</span>` },
  { k: 'act', label: '動作', type: 'html', w: '112px', get: x => `<span class="ssot-tag ${ssotTone(SD_HD_ACT[x.act][1])}">${esc(SD_HD_ACT[x.act][0])}</span>` },
  { k: 'item', label: '項目', type: 'html', get: x => `<span class="sd-q" title="${esc(x.item)}">${esc(x.item)}</span>` },
  { k: 'src', label: '來源', type: 'html', w: '190px', get: x => `<span class="sd-src dim">${esc(x.src)}</span>` },
  { k: 'who', label: '誰', type: 'html', w: '120px', get: x => sdWho(x.who) },
  { k: 'res', label: '結果 / 理由', type: 'html', w: '220px', get: x => `<span class="sd-q" title="${esc(x.result)}">${esc(x.result)}</span>` },
  {
    k: 'undo', label: '', type: 'html', w: '90px',
    get: x => x.undo ? `<button type="button" class="sd-link" data-sd-undo="${esc(x.key)}" ${bind('click', event => { event.stopPropagation(); x.undo.fn(); })}>${svg('repeat', 12)} ${esc(x.undo.label)}</button>` : x.fixed ? `<span class="ssot-dim">${esc(x.fixed)}</span>` : ''
  }
];
function sdHandledView() {
  const all = sdHdRows();
  const shown = sdHdFilter(all);
  const people = Object.keys(DB.people || {});
  const filters = ssotFilters({
    id: 'sdHandled',
    chips: SD_HD_CHIPS.map(([k, label]) => ({ label, on: S.sd.hdChip === k, onClick: () => sdSet('hdChip', k) })),
    drops: [
      { label: '誰', value: S.sd.hdWho, valueLabel: S.sd.hdWho ? sdName(S.sd.hdWho) : '', options: [{ v: '', label: '全部' }, ...people.map(k => ({ v: k, label: sdName(k) }))], onPick: v => sdSet('hdWho', v) },
      { label: '期間', value: S.sd.hdSpan, valueLabel: { today: '今天', week: '近 7 天', month: '近 30 天' }[S.sd.hdSpan] || '', options: [{ v: '', label: '全部' }, { v: 'today', label: '今天' }, { v: 'week', label: '近 7 天' }, { v: 'month', label: '近 30 天' }], onPick: v => sdSet('hdSpan', v) }
    ],
    search: { value: S.sd.hdQ, placeholder: '搜尋', onInput: v => sdSet('hdQ', v) }
  });
  const timeline = S.sd.hdView === 'time';
  const rows = timeline ? shown.map(x => ({ ...x, group: 'd:' + (x.at ? sdYmd(x.at) : '時間不明') })) : shown;
  const today = sdYmd(Date.now()), yday = sdYmd(Date.now() - 864e5);
  const groups = timeline ? [...new Set(rows.map(x => x.group))].map(k => ({ k, label: k.slice(2) === today ? '今天' : k.slice(2) === yday ? '昨天' : k.slice(2) })) : null;
  const table = ssotTable({ id: 'sdHandled', label: '處理紀錄', cols: SD_HD_COLS, rows, groups, empty: all.length ? '沒有符合篩選的紀錄' : '還沒有處理紀錄', onRow: (x, how) => { if (how && how.open && x.open) x.open(); } });
  return sdHead('誰在什麼時候處理了什麼', '處理紀錄', esc('採納、忽略、標記已處理、結案、延後、提醒改時間都在這裡，可以放回'), sdHeadR([['table', '表格'], ['time', '時間軸']], S.sd.hdView, k => sdSet('hdView', k))) + filters +
    `<div class="${timeline ? 'sd-tl' : ''}">${table}</div>`;
}

/* ------------------------------------------------------------------ */
/* 掛上：訊號頁不再多一條紅色逾期橫幅（S-01 稽核）；離開通知頁就清掉「這一次的新的」；
   G 然後 N 到通知；⌘K「通知」開到 S-06。                                */
/* ------------------------------------------------------------------ */
/* 動作清單的接點（第 45 輪 S-a／S-e）：第 49a 輪的 ui-actions.source.js 用 UI_ACTIONS.register('request', srRequestUiDef())、
   register('notice', sdNoticeUiDef()) 登記同一份；在那之前（與檢查腳本）從 root.uiActionSources 讀，
   排序照 49a 的組（g）、只列 can() 成立的，執行前再判斷一次。 */
const SD_ACTION_DEFS = { request: () => srRequestUiDef(), notice: () => sdNoticeUiDef() };
function sdActionItems(type, id) {
  const def = SD_ACTION_DEFS[type] ? SD_ACTION_DEFS[type]() : null;
  const obj = def ? def.resolve(id) : null;
  if (!obj) return { obj: null, items: [] };
  const items = def.actions(obj, { surface: 'row' }).map((a, k) => ({ a, k })).filter(({ a }) => !a.can || a.can(obj, { surface: 'row' }));
  items.sort((p, q) => (p.a.g || 9) - (q.a.g || 9) || p.k - q.k);
  return { obj, items: items.map(({ a }) => a) };
}
root.uiActionSources = Object.freeze({
  list: (type, id) => sdActionItems(type, id).items.map(a => ({ id: a.id, label: a.label || '', icon: a.icon || '', key: a.key || '', g: a.g || 0, star: !!a.star })),
  run: (type, id, actionId) => {
    const { obj, items } = sdActionItems(type, id);
    const a = items.find(x => x.id === actionId);
    if (!obj || !a || !a.run) return false;
    a.run(obj, { surface: 'row' });
    return true;
  }
});
/* 接上第 49a 輪的動作核心（ui-actions.source.js 最後載入）：等整個工作台跑完再登記，蓋掉核心裡 request 的暫時版本，
   通知與收工檢查的列也交給核心加標記。⋯、右鍵、Shift+F10、長按都讀這一份。 */
queueMicrotask(() => {
  if (typeof UI_ACTIONS !== 'object' || !UI_ACTIONS || typeof UI_ACTIONS.register !== 'function') return;
  UI_ACTIONS.register('request', srRequestUiDef());
  UI_ACTIONS.register('notice', sdNoticeUiDef());
  UI_ACTIONS.table('sdNotify', x => (x && x.i ? { ty: 'notice', id: sdNtKey(x.i) } : null));
  UI_ACTIONS.table('sdClose', x => (x && x.kind === 'late' && x.r ? { ty: 'request', id: x.r.id } : null));
});
/** 列的物件標記（principles §2.1；第 49a 輪的動作核心用事件委派讀 data-obj-ty／data-obj-id）。 */
function sdMarkObjRows() {
  root.querySelectorAll('[data-ssot-tbl="srMaster"] tr[data-ssot-key^="r:"], [data-ssot-tbl="sdClose"] tr[data-ssot-key^="l:"]').forEach(tr => {
    tr.dataset.objTy = 'request';
    tr.dataset.objId = tr.dataset.ssotKey.slice(2);
  });
  root.querySelectorAll('[data-ssot-tbl="sdNotify"] tr[data-ssot-key]').forEach(tr => {
    tr.dataset.objTy = 'notice';
    tr.dataset.objId = tr.dataset.ssotKey;
  });
}
const sdBaseEnhance = enhanceView;
enhanceView = function () {
  sdBaseEnhance();
  if (S.wb === 'signal' && space === 'team') sdMarkObjRows();
  if (S.wb === 'signal' && space === 'team' && S.sr && S.sr.node === 'close') sdClWatch();
  const alarm = getById('rqAlarm');
  if (alarm && S.wb === 'signal' && space === 'team') alarm.innerHTML = '';
  if (!(S.wb === 'signal' && S.sr && S.sr.node === 'notify')) S.sd.ntFresh = null;
};
listen('keydown', e => {
  const tag = (e.target && e.target.tagName) || '';
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag) || (e.target && e.target.isContentEditable) || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
  if (space !== 'team') return;
  const k = String(e.key || '').toLowerCase();
  if (k === 'g') { S.sd.gAt = Date.now(); return; }
  if (k === 'n' && S.sd.gAt && Date.now() - S.sd.gAt < 1200) {
    S.sd.gAt = 0;
    e.preventDefault();
    sdPopClose();
    srGo('notify');
  }
});
const sdBaseCmdk = buildCmdk;
buildCmdk = () => {
  const items = sdBaseCmdk().map(i => (i.g === '訊號' && i.t === '通知' ? { ...i, run: () => srGo('notify') } : i));
  if (space !== 'team') return items;
  return [...items, { g: '訊號', t: '提醒', s: '待確認、已排定、自動', h: '提醒 reminder', ic: 'goto', run: () => srGo('remind') }, { g: '訊號', t: '處理紀錄', s: '放回、撤回', h: '已處理 紀錄', ic: 'goto', run: () => srGo('handled') }];
};

/* ------------------------------------------------------------------ */
/* 示範資料（只在 showcase）：讓 after 圖上的內容在示範站看得到。          */
/* 示範原話不含帳號、手機、email。                                       */
/* ------------------------------------------------------------------ */
/* 系統發現的示範：一件停滯的任務同時有 Blocker，合併成一列兩個標籤（S-05 ②）。 */
const SD_DEMO = initialState.mode === 'showcase' && (initialState.dataSource || 'prototype') !== 'database';
if (SD_DEMO) {
  const age = buildSignals().find(s => s.id.startsWith('sig-age-'));
  const stuck = age && (DB.issues || []).find(i => 'sig-age-' + i.id === age.id);
  if (stuck && !stuck.blocker) stuck.blocker = '等租戶測試帳號';
}
if (SD_DEMO && !DB.reminders.length) {
  const now = Date.now(), H = 3600e3;
  const at = (days, h) => { const d = new Date(now); d.setDate(d.getDate() + days); d.setHours(h, 0, 0, 0); return d.getTime(); };
  const mon = (() => { const d = new Date(now); do d.setDate(d.getDate() + 1); while (d.getDay() !== 1); d.setHours(9, 0, 0, 0); return d.getTime(); })();
  const md = ms => sdMd(ms);
  DB.reminders.push(
    { id: 'RMD-DEMO-1', who: 'yz', by: 'yz', text: '寄報價單給柏翰', at: mon, st: 'pending', guess: '下週一早上', src: { kind: 'line', label: 'LINE 圓展內部群', ref: '' }, task: '', ch: 'line', sentAt: 0, via: '', fail: '', snoozed: 0, created: now - 2 * H },
    { id: 'RMD-DEMO-2', who: 'yz', by: 'lily', text: '交教育訓練簡報定稿', at: at(1, 10), st: 'scheduled', guess: '', src: { kind: 'journal', label: `日誌 ${md(now - 864e5)} · L8`, ref: '' }, task: '', ch: 'line', sentAt: 0, via: '', fail: '', snoozed: 0, created: now - 20 * H },
    { id: 'RMD-DEMO-3', who: 'yz', by: 'yz', text: '確認營業稅申報資料給會計師', at: at(2, 9), st: 'scheduled', guess: '', src: { kind: 'line', label: 'LINE 柏翰客戶群', ref: '' }, task: '', ch: 'line', sentAt: 0, via: '', fail: '', snoozed: 1, created: now - 30 * H },
    { id: 'RMD-DEMO-4', who: 'yz', by: 'yz', text: '營業稅申報資料給會計師', at: at(0, 9) < now ? at(0, 9) : at(-1, 9), st: 'sent', guess: '', src: { kind: 'journal', label: `日誌 ${md(now - 3 * 864e5)} · L3`, ref: '' }, task: '', ch: 'line', sentAt: at(0, 9), via: 'line', fail: '', snoozed: 0, created: now - 72 * H },
    { id: 'RMD-DEMO-5', who: 'lily', by: 'yz', text: '確認攝影棚租約', at: at(-1, 18), st: 'failed', guess: '', src: { kind: 'journal', label: `日誌 ${md(now - 2 * 864e5)} · L6`, ref: '' }, task: '', ch: 'line', sentAt: at(-1, 18), via: 'site', fail: 'Lily 封鎖官方帳號', snoozed: 0, created: now - 50 * H },
    { id: 'RMD-DEMO-6', who: 'yz', by: 'yz', text: '燈具廠商報價比較', at: at(-1, 15), st: 'cancelled', guess: '', src: { kind: 'journal', label: `日誌 ${md(now - 864e5)} · L4`, ref: '' }, task: '', ch: 'line', sentAt: 0, via: '', fail: '', snoozed: 0, created: now - 40 * H }
  );
  // 詢問與回覆：持續討論、今天已回覆、我答應的、LINE 內部群的討論（S-01 after 的四組都看得到）。
  // 只補在純示範資料上：初始狀態已經帶了別的請求（存檔、檢查腳本）就不加，免得混進去。
  if (Array.isArray(DB.requests) && DB.requests.every(r => /^REQ-DEMO-/.test(r.id)) && !DB.requests.some(r => r.id === 'REQ-DEMO-D1')) {
    DB.requests.push(
      { id: 'REQ-DEMO-D1', from: 'yz', to: '*', day: TODAY, blockId: '', text: 'tenant 測試資料誰來備？下週一要跑', kind: 'discuss', options: [], sentAt: now - 30 * H, due: dadd(TODAY, 3), via: 'line', replies: [{ w: 'lily', x: '我可以先整理一份樣本', at: now - 26 * H, ts: '10:12:00' }, { w: 'yz', x: '好，欄位先照上次的', at: now - 25 * H, ts: '11:02:00' }, { w: 'lily', x: '缺兩個欄位，週五前補上', at: now - H, ts: '22:40:00' }], nudges: [], pinged: {}, origin: { kind: 'line', group: '圓展內部群', speaker: '戴宇星', speakerKey: 'yz', toName: '', quote: 'tenant 測試資料誰來備？下週一要跑', at: '', context: [], conf: 'high', hint: '' } },
      { id: 'REQ-DEMO-D2', from: 'lily', to: 'yz', day: TODAY, blockId: '', text: '會計 SSOT 月結要不要改成每週對一次？', kind: 'discuss', options: [], sentAt: now - 50 * H, replies: [{ w: 'yz', x: '我覺得可以先試一個月', at: now - 28 * H, ts: '09:20:00' }, { w: 'lily', x: '那下週開始', at: now - 27 * H, ts: '10:05:00' }], nudges: [], pinged: {} },
      { id: 'REQ-DEMO-R1', from: 'lily', to: 'yz', day: TODAY, blockId: '', text: '教育訓練簡報要用新版 logo 嗎？', kind: 'ask', options: [], sentAt: now - 4 * H, seenAt: now - 3.5 * H, firstReplyAt: now - H, replies: [{ w: 'yz', x: '要，用 v2', at: now - H, ts: '10:20:00' }], nudges: [], pinged: {} },
      { id: 'REQ-DEMO-N1', from: 'lily', to: 'yz', day: TODAY, blockId: '', text: '燈具廠商我聯絡過了 @戴宇星', kind: 'notice', options: [], sentAt: now - 9 * H, replies: [], nudges: [], pinged: {} },
      { id: 'REQ-DEMO-R2', from: 'yz', to: 'lily', day: TODAY, blockId: '', text: '週五的場勘可以改到下午嗎？', kind: 'ask', options: [], sentAt: now - 6 * H, seenAt: now - 5 * H, firstReplyAt: now - 2 * H, replies: [{ w: 'lily', x: '可以，改兩點', at: now - 2 * H, ts: '16:10:00' }], nudges: [], pinged: {} },
      { id: 'REQ-DEMO-X1', from: 'lily', to: 'yz', day: dadd(TODAY, -2), blockId: '', text: '燈具廠商報價要不要再比一家？', kind: 'ask', options: [], sentAt: now - 60 * H, seenAt: now - 59 * H, deferReason: '等廠商週一回', deferredAt: now - 34 * H, firstReplyAt: now - 30 * H, resolvedAt: now - 30 * H, replies: [{ w: 'yz', x: '延後：等廠商週一回', defer: true, note: true, at: now - 34 * H, ts: '22:00:00' }, { w: 'yz', x: '比過了，用原本那家', at: now - 30 * H, ts: '10:00:00' }], nudges: [], pinged: {} }
    );
  }
  // 系統發現：最近動靜（含 AI 備註）。
  const late = (DB.issues || []).find(i => i.st !== 'Done' && i.due && i.due < TODAY);
  if (late && Array.isArray(DB.objectComments) && !DB.objectComments.some(n => n.parent === late.id && n.aiNote)) {
    DB.objectComments.push({ id: 'NOTE-DEMO-AI1', parent: late.id, w: 'yz', x: `日誌 ${srMd(dadd(TODAY, -2))}：「${late.t}等設計稿」`, ts: '09:12:00', aiNote: true }, { id: 'NOTE-DEMO-H1', parent: late.id, w: late.owner || 'yz', x: '設計稿週一到', ts: '18:20:00' });
  }
}
