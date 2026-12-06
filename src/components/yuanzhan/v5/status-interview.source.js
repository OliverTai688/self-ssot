/* ==================================================================
   實況訪談（RES-048 ITV-2～5）—— 營運右側「實況」分頁＋今天的「實況」欄
   新版介面第 23 輪，F 線（PLN-077 · docx O-03、O-16；Owner 2026-12-06）

   - 右側面板的分段：檢查器｜實況（G-16 容器把它收進右上的分頁列，和 AI、紀錄並排）。
   - 負責人（O-03）：本週實況 · 每個人「本人確認過」的觀察、實況 WIP、進度信心、來源；
     「今天」表格多一欄「實況（訪談＋日誌）」，hover 看原話。WIP 上限 3 只當參考，不擋任何操作。
   - 成員（O-16）：我的實況 · 只有你看得到；每筆觀察可確認／修改／隱藏；不做分數與排名。
     成員的畫面、DOM、title 裡都沒有別人的實況（伺服器本來就不回；示範資料也只造本人的）。
   - 作答：週五 09:00 開、48 小時（台灣時間）；四題、AI 追問每題最多 2 次、可以跳過。
   - 資料：資料庫模式打 /api/company/operating/status-interview（權限全在伺服器）；
     預覽模式用標了「示範」的本機資料，不打伺服器、不存。
   - 不寫共用備註、不進共享對話、不進任何人的 AI 上下文（伺服器端也沒有這條路）。
   ================================================================== */

const SITV_API = '/api/company/operating/status-interview';
const SITV_CODE = { doing: '正在做', blocked: '卡點', waiting: '等外部', todo: '要補的事', done: '本週完成', next: '下週要做', confidence: '進度信心' };
const SITV_STRENGTH = { signal: ['訊號', 'pri'], clue: ['線索', 'muted'], talk: ['需要對話', 'warn'], self: ['自評', 'muted'] };
const SITV = { data: null, loading: false, loaded: false, err: '', tab: 'live', view: '', draft: {}, editing: '', editText: '', busy: false, demo: null, lastKey: '' };

const sitvMd = iso => {
  const d = new Date(new Date(iso).getTime() + 8 * 3600 * 1000);
  return d.getUTCMonth() + 1 + '/' + d.getUTCDate();
};
const sitvWeekday = iso => '日一二三四五六'[new Date(new Date(iso).getTime() + 8 * 3600 * 1000).getUTCDay()];
const sitvHm = iso => new Date(new Date(iso).getTime() + 8 * 3600 * 1000).toISOString().slice(11, 16);
const sitvOwnerName = () => person('yz');

/* ------------------------------------------------------------------ */
/* 資料                                                                */
/* ------------------------------------------------------------------ */
function sitvData() {
  if (!OP_LIVE) return sitvDemoView();
  if (!SITV.loaded && !SITV.loading) sitvLoad();
  return SITV.data;
}
async function sitvLoad() {
  SITV.loading = true;
  try {
    const res = await fetch(SITV_API, { headers: { 'Content-Type': 'application/json' } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '讀不到實況訪談。');
    SITV.data = data;
    SITV.err = '';
  } catch (e) {
    SITV.err = e.message || '讀不到實況訪談。';
  }
  SITV.loading = false;
  SITV.loaded = true;
  if (!root.isConnected) return;
  render();
}
async function sitvPost(body, okMsg) {
  if (!OP_LIVE) return sitvDemoPost(body, okMsg);
  if (SITV.busy) return;
  SITV.busy = true;
  render();
  try {
    // clientRef：同一次按下只算一次（伺服器端冪等；重送不重複呼叫模型）
    const clientRef = 'sitv-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    const res = await fetch(SITV_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, clientRef }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '沒有存成功，請再試一次。');
    SITV.data = data;
    if (okMsg) toast(okMsg);
  } catch (e) {
    toast(esc(e.message || '沒有存成功'));
  }
  SITV.busy = false;
  if (!root.isConnected) return;
  render();
}

/* ---------- 預覽模式的示範資料（標「示範」；只造得出目前視角本人看得到的） ---------- */
function sitvDemoWindow() {
  // 示範時鐘的今天（TODAY）所在週：週五 09:00 開、週日 09:00 關
  const d = new Date(TODAY + 'T12:00:00Z');
  const dow = (d.getUTCDay() + 6) % 7;
  const fri = new Date(d.getTime() + (4 - dow) * 86400000).toISOString().slice(0, 10);
  const at = (day, h) => new Date(day + 'T' + String(h - 8).padStart(2, '0') + ':00:00Z').toISOString();
  const nextFri = new Date(new Date(fri + 'T00:00:00Z').getTime() + 7 * 86400000).toISOString().slice(0, 10);
  const sun = day => new Date(new Date(day + 'T00:00:00Z').getTime() + 2 * 86400000).toISOString().slice(0, 10);
  return { fri, opensAt: at(fri, 9), closesAt: at(sun(fri), 9), next: { label: 'W38', opensAt: at(nextFri, 9), closesAt: at(sun(nextFri), 9) } };
}
function sitvDemoSeed() {
  const w = sitvDemoWindow();
  const q = (n, text) => ({ kind: 'answer', label: '實況訪談 W37 · 第 ' + n + ' 題', ref: 'sitv:demo#' + n, text });
  const occ = (DB.occasions || []).find(o => String(o.t || o.title || '').includes('驗收前確認'));
  const o = (seat, id, itemRef, itemLabel, code, value, quotes, strength, personState, confidence) => ({ id, seat, week: '2026-W37', itemRef, itemLabel, code, value, quotes, strength, personState, confidence: confidence || null });
  return {
    window: w,
    yz: {
      session: { status: 'answered', answeredAt: w.opensAt },
      obs: [
        o('yz', 'd-y1', 'tk:LAND-012', 'develop interface and tenant test', 'doing', '宇星說正在做', [q(1, 'develop interface、10 月發表海報'), { kind: 'task', label: '任務狀態：Doing', ref: 'tk:LAND-012', text: 'develop interface and tenant test' }], 'signal', 'confirmed'),
        o('yz', 'd-y2', 'tk:OCE-004', '10 月發表計劃簡報海報整理', 'doing', '宇星說正在做', [q(1, 'develop interface、10 月發表海報'), { kind: 'task', label: '任務狀態：Review', ref: 'tk:OCE-004', text: '10 月發表計劃簡報海報整理' }], 'signal', 'confirmed'),
        o('yz', 'd-y3', 'tk:BA-031', '邀請函模組', 'blocked', '任務是進行中，訪談說在等設計稿', [q(2, '邀請函在等設計稿'), { kind: 'task', label: '任務狀態：Doing', ref: 'tk:BA-031', text: '邀請函模組' }], 'signal', 'confirmed'),
        o('yz', 'd-y4', null, '本週', 'confidence', '進度信心 3 / 5', [q(4, '3')], 'self', 'confirmed', 3)
      ]
    },
    lily: {
      session: { status: 'answered', answeredAt: w.opensAt },
      obs: [
        // 示範的兩個時間點：成員自己看時還沒確認（O-16）；負責人看時已確認（O-03）
        o('lily', 'd-l1', 'tk:ISS-PM-2', '驗收報告送審', 'waiting', '等客戶簽回', [q(2, '客戶說週三前會簽回')], 'signal', isOwner() ? 'confirmed' : 'pending'),
        o('lily', 'd-l2', 'tk:ISS-PM-3', '教育訓練簡報定稿', 'todo', '還差 Q&A 頁，預計 9/15 完成', [{ kind: 'journal', label: '日誌 9/11 · 第 2 行', ref: 'journal:2026-09-11#b2', text: '簡報還差 Q&A' }], 'clue', 'pending'),
        o('lily', 'd-l3', null, '本週', 'confidence', '進度信心 4 / 5', [q(4, '4')], 'self', 'pending', 4),
        o('lily', 'd-l4', 'tk:ISS-PM-3', '教育訓練簡報', 'doing', 'Lily 說正在做', [q(1, '教育訓練簡報、成效數據')], 'clue', 'confirmed'),
        o('lily', 'd-l6', 'tk:ISS-PM-1', '成效數據', 'doing', 'Lily 說正在做', [q(1, '教育訓練簡報、成效數據')], 'clue', 'confirmed'),
        ...(occ ? [o('lily', 'd-l5', 'oc:' + occ.id, occ.t || occ.title, 'todo', '還沒寫回顧；日誌提到客戶要補簽名', [{ kind: 'journal', label: '日誌 9/11 · 第 4 行', ref: 'journal:2026-09-11#b4', text: '驗收前確認還沒寫回顧' }], 'clue', 'confirmed')] : [])
      ]
    }
  };
}
/** 示範資料照伺服器的規則切：本人看自己的全部；負責人只看別人確認過的；成員看不到別人的。 */
function sitvDemoView() {
  const seed = SITV.demo || (SITV.demo = sitvDemoSeed());
  const me = DB.me;
  const own = seed[me] || { session: null, obs: [] };
  const win = seed.window;
  const view = {
    ok: true,
    demo: true,
    week: '2026-W37',
    label: 'W37',
    window: { open: false, opensAt: win.opensAt, closesAt: win.closesAt, next: win.next },
    questions: SITV_DEMO_QUESTIONS,
    maxFollowups: 2,
    aiEnabled: true,
    me: { seat: me, session: own.session && own.session.id ? own.session : null, observations: own.obs.map(x => ({ ...x })), history: [] }
  };
  if (isOwner()) {
    view.team = ['yz', 'lily'].map(seat => {
      const s = seed[seat] || { session: null, obs: [] };
      const rows = s.obs.filter(x => x.seat === me || x.personState === 'confirmed' || x.personState === 'edited');
      const doing = new Set(rows.filter(x => x.code === 'doing').map(x => x.itemRef || x.itemLabel));
      const waiting = new Set(rows.filter(x => x.code === 'waiting').map(x => x.itemRef || x.itemLabel));
      const conf = rows.find(x => x.code === 'confidence');
      return { seat, status: s.session ? s.session.status : null, answeredAt: s.session ? s.session.answeredAt : null, wip: doing.size, waiting: waiting.size, confidence: conf ? conf.confidence : null, observations: rows.filter(x => x.personState === 'confirmed' || x.personState === 'edited') };
    });
    view.teamHistory = [];
  }
  return view;
}
const SITV_DEMO_QUESTIONS = [
  { key: 'done', n: 1, q: '本週完成了什麼？', hint: '一兩件就好，寫項目名稱' },
  { key: 'stuck', n: 2, q: '現在卡在哪？在等誰？', hint: '沒有就寫「沒有」' },
  { key: 'next', n: 3, q: '下週要做什麼？', hint: '寫項目名稱' },
  { key: 'confidence', n: 4, q: '這週的進度信心（1～5）', hint: '1＝很沒把握，5＝很有把握', scale: true }
];
function sitvDemoPost(body, okMsg) {
  const seed = SITV.demo || (SITV.demo = sitvDemoSeed());
  const mine = (seed[DB.me] || { obs: [] }).obs;
  if (body.action === 'decide') {
    const x = mine.find(o => o.id === body.id);
    if (!x) return;
    if (body.decision === 'confirm') x.personState = 'confirmed';
    else if (body.decision === 'hide') x.personState = 'hidden';
    else if (body.decision === 'edit' && body.text) Object.assign(x, { personState: 'edited', value: String(body.text).slice(0, 200) });
  }
  if (okMsg) toast(okMsg + '（示範，不會存）');
  render();
}

/* ------------------------------------------------------------------ */
/* 「今天」的實況欄（只有負責人；成員視角整欄不出現）                        */
/* ------------------------------------------------------------------ */
function sitvTeamObs() {
  const d = sitvData();
  if (!d || !isOwner() || !d.team) return [];
  return d.team.flatMap(t => t.observations || []);
}
function sitvCellOf(r) {
  const obs = sitvTeamObs().filter(o => o.itemRef === r.key);
  if (!obs.length) return '';
  const o = obs.find(x => x.code === 'blocked' || x.code === 'waiting') || obs.find(x => x.code === 'todo') || obs[0];
  const d = sitvData();
  const wk = d ? d.label : '';
  const quote = (o.quotes || []).filter(x => x.kind !== 'task').map(x => '「' + x.text + '」' + x.label).join('\n');
  const [ic, tone, text] =
    o.code === 'doing'
      ? ['check', 'ok', wk + ' ' + person(o.seat) + '說正在做']
      : o.code === 'blocked' || o.code === 'waiting'
        ? ['sparkles', 'info', wk + (o.code === 'blocked' ? ' 卡點：' : '：') + o.value]
        : o.code === 'todo'
          ? ['flag', 'warn', o.value]
          : ['check', 'muted', wk + ' ' + (SITV_CODE[o.code] || '')];
  return `<span class="sitv-cell ${tone}" title="${esc(text + (quote ? '\n' + quote : ''))}">${svg(ic, 12)}<span>${esc(text)}</span></span>`;
}
const SITV_COL = { k: 'live', label: '實況（訪談＋日誌）', type: 'html', w: '190px', get: r => sitvCellOf(r) };

/* ------------------------------------------------------------------ */
/* 右側「實況」面板                                                     */
/* ------------------------------------------------------------------ */
function sitvSeg(on) {
  const b = (k, nm) => `<button type="button" role="tab" data-sitv-tab="${k}" class="${on === k ? 'on' : ''}" aria-selected="${on === k}" ${bind('click', () => {
    SITV.tab = k;
    render();
  })}>${nm}</button>`;
  return `<span class="ssot-seg sitv-seg" role="tablist" aria-label="右側面板">${b('insp', '檢查器')}${b('live', '實況')}</span>`;
}
function sitvJump(ref) {
  if (!ref) return;
  S.omSel = ref;
  S.omOpen = true;
  SITV.tab = 'insp';
  render();
}
function sitvSourceLine(o) {
  const qs = (o.quotes || []).filter(x => x.kind !== 'task');
  return qs.map(x => `<span class="sitv-src">${svg('link', 12)}<span>${esc(x.label)}</span></span>`).join('');
}
const sitvAvatar = seat => (typeof av === 'function' ? av(seat) : '');

function sitvTeamPanel(d) {
  const wk = d.label;
  const answered = (d.team || []).map(t => t.answeredAt).filter(Boolean).sort();
  const rows = (d.team || [])
    .map(t => {
      const obs = t.observations || [];
      const nums = [...new Set(obs.flatMap(o => (o.quotes || []).filter(x => x.kind === 'answer').map(x => (String(x.label).match(/第 (\d) 題/) || [])[1]).filter(Boolean)))].sort();
      const doing = obs.filter(o => o.code === 'doing');
      const line = (tag, tone, list, fmt) =>
        list.length
          ? `<div class="sitv-ol"><span class="ssot-tag ${tone}">${tag}</span><span class="sitv-ot">${list
              .map(o => (o.itemRef ? `<button type="button" class="sitv-lk" ${bind('click', () => sitvJump(o.itemRef))}>${esc(fmt(o))}</button>` : `<span>${esc(fmt(o))}</span>`))
              .join('、')}</span></div>`
          : '';
      const body = obs.length
        ? line('一致', 'ok', doing, o => o.itemLabel) +
          line('卡點', 'warn', obs.filter(o => o.code === 'blocked'), o => o.itemLabel + '：' + o.value) +
          line('等外部', 'warn', obs.filter(o => o.code === 'waiting'), o => o.itemLabel + '：' + o.value) +
          `<div class="sitv-from">${svg('link', 12)}<span>實況訪談 ${esc(wk)} · ${esc(person(t.seat))}${nums.length ? ' · 第 ' + nums.join('、') + ' 題' : ''}</span><span class="ssot-chip ok">本人已確認</span></div>`
        : `<div class="ssot-dim sitv-none">${t.status === 'skipped' ? '這週跳過' : t.status === 'answered' ? '回答了，還沒有本人確認的觀察' : '這週還沒有本人確認的實況'}</div>`;
      return `<div class="sitv-p" data-sitv-seat="${esc(t.seat)}"><div class="sitv-ph">${sitvAvatar(t.seat)}<b>${esc(person(t.seat))}</b><span class="sitv-wip">實況 WIP ${t.wip}${t.waiting ? '+' + t.waiting : ''}</span><em>${t.confidence ? '信心 ' + t.confidence + ' / 5' : ''}</em></div>${body}</div>`;
    })
    .join('');
  // 第 21 輪：舊連結「今天」（分頁 1）現在直接到總表的今天看法；伺服器回應缺 window 時不讓整頁壞掉
  const n = (d.window && d.window.next) || null;
  return `<div class="sitv-h"><b>本週實況 · ${esc(wk)}</b>${d.demo ? '<span class="ssot-chip">示範</span>' : ''}<em>${answered.length ? esc(sitvMd(answered[0])) + ' 回答' : ''}</em></div>
    <div class="sitv-cap">WIP 由每週實況訪談＋任務狀態交叉判斷（RES-048）</div>
    ${sitvMyEntry(d)}
    ${rows}
    <div class="sitv-foot">
      <div class="ssot-dim">上限 3 是約定的參考，不擋任何操作</div>
      ${n && n.opensAt ? `<div class="sitv-next">${svg('clock', 13)}<span>${esc(n.label || '')} 訪談：${esc(sitvMd(n.opensAt))} 週${sitvWeekday(n.opensAt)}開放，48 小時內作答</span></div>` : ''}
      <button type="button" class="btn sm sitv-all" ${bind('click', () => {
        SITV.view = SITV.view === 'history' ? '' : 'history';
        render();
      })}>${SITV.view === 'history' ? '收起實況紀錄' : '看全部實況紀錄'}</button>
      ${SITV.view === 'history' ? sitvHistory(d.teamHistory || []) : ''}
    </div>`;
}
function sitvHistory(list) {
  if (!list.length) return '<div class="ssot-dim sitv-none">還沒有更早的實況</div>';
  return `<div class="sitv-hist">${list
    .slice(0, 60)
    .map(o => `<div class="sitv-hr"><em>${esc('W' + Number(String(o.week).slice(-2)))}</em><span>${esc(person(o.seat))}</span><span class="sitv-ht">${esc(SITV_CODE[o.code] || o.code)}：${esc(o.itemLabel)}${o.code === 'doing' ? '' : '　' + esc(o.value)}</span></div>`)
    .join('')}</div>`;
}
/** 負責人自己也是受訪者：自己的作答與待確認，收成一行入口。 */
function sitvMyEntry(d) {
  const s = d.me && d.me.session;
  const pending = ((d.me && d.me.observations) || []).filter(o => o.personState === 'pending').length;
  const open = s && s.status === 'open';
  if (!open && !pending) return '';
  return `<button type="button" class="sitv-entry" ${bind('click', () => {
    SITV.view = open ? 'answer' : 'mine';
    render();
  })}>${svg(open ? 'pen' : 'checkCircle', 13)}<span>${open ? `你的 ${esc(s.label || '')} 實況訪談開放中，到 ${esc(sitvMd(s.closesAt))} 週${sitvWeekday(s.closesAt)} ${esc(sitvHm(s.closesAt))}` : `你有 ${pending} 筆實況待確認`}</span>${svg('chevronRight', 12)}</button>`;
}

function sitvHeadline(o) {
  if (o.code === 'confidence') return o.value;
  if (o.code === 'blocked') return '卡點：' + o.value;
  if (o.code === 'waiting') return '卡點：' + o.value + '（等外部）';
  if (o.code === 'doing') return '正在做：' + o.value;
  // 本人修改過的說法優先（不然改了看不出來）
  if ((o.code === 'done' || o.code === 'next') && o.personState === 'edited') return o.value;
  if (o.code === 'done') return '本週完成';
  if (o.code === 'next') return '下週要做';
  return o.value;
}
function sitvCard(o) {
  const [sl, st] = SITV_STRENGTH[o.strength] || SITV_STRENGTH.clue;
  const quote = (o.quotes || []).find(x => x.kind !== 'task');
  const state = o.personState;
  const editing = SITV.editing === o.id;
  const btn = (label, fn, cls) => `<button type="button" class="btn sm ${cls || ''}" ${SITV.busy ? 'disabled' : ''} ${bind('click', fn)}>${label}</button>`;
  const decide = (decision, msg, text) => sitvPost({ action: 'decide', id: o.id, decision, text }, msg);
  const acts = editing
    ? `<textarea class="sitv-ed" rows="2" maxlength="200" aria-label="改成什麼" ${bind('input', (e, el) => (SITV.editText = el.value))}>${esc(SITV.editText)}</textarea>
       <div class="sitv-acts">${btn('存修改', () => {
         const t = String(SITV.editText || '').trim();
         if (!t) return toast('改成什麼？');
         SITV.editing = '';
         decide('edit', '已修改並確認', t);
       }, 'pri')}${btn('取消', () => {
         SITV.editing = '';
         render();
       })}</div>`
    : `<div class="sitv-acts">${state === 'confirmed' || state === 'edited' ? `<span class="ssot-chip ok">${state === 'edited' ? '已修改' : '已確認'}</span>` : state === 'hidden' ? '<span class="ssot-chip">已隱藏</span>' : ''}${
        state === 'confirmed' || state === 'edited' ? '' : btn('確認', () => decide('confirm', '', '已確認'), 'pri')
      }${btn('修改', () => {
        SITV.editing = o.id;
        SITV.editText = o.value;
        render();
      })}${state === 'hidden' ? '' : btn('隱藏', () => decide('hide', '', '已隱藏，不會給任何人看'))}</div>`;
  return `<div class="sitv-card ${state}" data-sitv-obs="${esc(o.id)}">
    <div class="sitv-ch"><span>${esc(o.itemLabel)}</span><span class="ssot-tag ${st}">${sl}</span></div>
    <b class="sitv-cb">${esc(sitvHeadline(o))}</b>
    ${o.code === 'confidence' ? `<div class="ssot-dim">你在第 4 題選的</div>` : quote ? `<div class="sitv-q">「${esc(quote.text)}」</div>` : ''}
    ${sitvSourceLine(o)}
    ${acts}
  </div>`;
}
function sitvMinePanel(d) {
  const list = ((d.me && d.me.observations) || []).slice().sort((a, b) => (a.personState === 'pending' ? 0 : 1) - (b.personState === 'pending' ? 0 : 1));
  const back = isOwner()
    ? `<button type="button" class="btn sm sitv-back" ${bind('click', () => {
        SITV.view = '';
        render();
      })}>${svg('chevronLeft', 12)} 本週實況</button>`
    : '';
  const s = d.me && d.me.session;
  const open = s && s.status === 'open';
  return `${back}<div class="sitv-h"><b>我的實況 · ${esc(d.label)}</b>${d.demo ? '<span class="ssot-chip">示範</span>' : ''}<span class="ssot-chip sitv-only">只有你看得到</span></div>
    <div class="sitv-cap">AI 從你的訪談回答與日誌整理；你確認後${esc(isOwner() ? '才算數' : sitvOwnerName() + '才看得到')}。</div>
    ${open ? `<button type="button" class="sitv-entry" ${bind('click', () => {
      SITV.view = 'answer';
      render();
    })}>${svg('pen', 13)}<span>${esc(s.label)} 實況訪談開放中，到 ${esc(sitvMd(s.closesAt))} 週${sitvWeekday(s.closesAt)} ${esc(sitvHm(s.closesAt))}</span>${svg('chevronRight', 12)}</button>` : ''}
    ${list.length ? list.map(sitvCard).join('') : `<div class="ssot-dim sitv-none">${s && s.status === 'answered' ? '這週的回答沒有整理出觀察' : '這週還沒有實況'}</div>`}
    <div class="sitv-foot ssot-dim">不做個人分數與排名；隱藏的不會給任何人看</div>
    ${!open && d.window && d.window.next ? `<div class="sitv-next">${svg('clock', 13)}<span>${esc(d.window.next.label || '')} 訪談：${esc(sitvMd(d.window.next.opensAt))} 週${sitvWeekday(d.window.next.opensAt)}開放，48 小時內作答</span></div>` : ''}`;
}

/* ---------- 作答（ITV-2） ---------- */
function sitvAnswerPanel(d) {
  const s = d.me && d.me.session;
  if (!s || s.status !== 'open') {
    SITV.view = '';
    return isOwner() ? sitvTeamPanel(d) : sitvMinePanel(d);
  }
  const byKey = Object.fromEntries((s.answers || []).map(a => [a.questionKey, a]));
  const btn = (label, fn, cls) => `<button type="button" class="btn sm ${cls || ''}" ${SITV.busy ? 'disabled' : ''} ${bind('click', fn)}>${label}</button>`;
  const ta = (k, ph) => `<textarea class="sitv-ta" rows="2" maxlength="2000" placeholder="${esc(ph)}" aria-label="${esc(ph)}" ${bind('input', (e, el) => (SITV.draft[k] = el.value))}>${esc(SITV.draft[k] || '')}</textarea>`;
  const qs = (d.questions || [])
    .map(q => {
      const a = byKey[q.key];
      if (q.scale) {
        return `<div class="sitv-qa" data-sitv-q="${q.key}"><div class="sitv-qh">${q.n}. ${esc(q.q)}</div><div class="sitv-scale">${[1, 2, 3, 4, 5]
          .map(n => `<button type="button" class="${a && a.text === String(n) ? 'on' : ''}" aria-pressed="${!!a && a.text === String(n)}" ${SITV.busy ? 'disabled' : ''} ${bind('click', () => sitvPost({ action: 'answer', sessionId: s.id, questionKey: q.key, text: String(n) }))}>${n}</button>`)
          .join('')}</div><div class="ssot-dim">${esc(q.hint)}</div></div>`;
      }
      const fus = (a && a.followups) || [];
      const pending = fus.find(f => !f.a);
      const fuHtml = fus
        .filter(f => f.a)
        .map(f => `<div class="sitv-fu"><span class="sitv-fq">${svg('sparkles', 11)} ${esc(f.q)}</span><span>${esc(f.a)}</span></div>`)
        .join('');
      const body = a
        ? `<div class="sitv-ans">${esc(a.text)}</div>${fuHtml}${
            pending
              ? `<div class="sitv-fu ask"><span class="sitv-fq">${svg('sparkles', 11)} ${esc(pending.q)}</span>${ta('fu:' + q.key, '回答追問（也可以不答）')}<div class="sitv-acts">${btn('回答', () => {
                  const t = String(SITV.draft['fu:' + q.key] || '').trim();
                  if (!t) return toast('先寫點什麼');
                  SITV.draft['fu:' + q.key] = '';
                  sitvPost({ action: 'followup', sessionId: s.id, questionKey: q.key, text: t });
                }, 'pri')}</div></div>`
              : ''
          }`
        : `${ta(q.key, q.hint)}<div class="sitv-acts">${btn('存這題', () => {
            const t = String(SITV.draft[q.key] || '').trim();
            if (!t) return toast('先寫點什麼，或跳過這一題');
            SITV.draft[q.key] = '';
            sitvPost({ action: 'answer', sessionId: s.id, questionKey: q.key, text: t });
          }, 'pri')}</div>`;
      return `<div class="sitv-qa" data-sitv-q="${q.key}"><div class="sitv-qh">${q.n}. ${esc(q.q)}</div>${body}</div>`;
    })
    .join('');
  const n = (s.answers || []).length;
  return `<button type="button" class="btn sm sitv-back" ${bind('click', () => {
      SITV.view = '';
      render();
    })}>${svg('chevronLeft', 12)} ${isOwner() ? '本週實況' : '我的實況'}</button>
    <div class="sitv-h"><b>${esc(s.label)} 實況訪談</b><em>到 ${esc(sitvMd(s.closesAt))} 週${sitvWeekday(s.closesAt)} ${esc(sitvHm(s.closesAt))}</em></div>
    <div class="sitv-cap">回答只有你看得到；你確認後${esc(isOwner() ? '才算數' : sitvOwnerName() + '才看得到')}。</div>
    ${qs}
    <div class="sitv-acts sitv-submit">${btn(`送出（${n} 題已答）`, () => {
      if (!n) return toast('至少回答一題，或按「跳過這週」');
      SITV.view = isOwner() ? 'mine' : '';
      sitvPost({ action: 'submit', sessionId: s.id }, '已送出，AI 整理好的草稿在「我的實況」');
    }, 'pri')}${btn('跳過這週', () => {
      SITV.view = '';
      sitvPost({ action: 'skip', sessionId: s.id }, '這週跳過了');
    })}</div>`;
}

function sitvPanel() {
  const d = sitvData();
  // 共用帳號切成別人的視角（資料庫模式）：伺服器認的是登入的人，實況不能代別人看或寫，只標示預覽
  if (OP_LIVE && d && d.me && d.me.seat !== DB.me) return `<div class="sitv" data-sitv-view="preview"><div class="sitv-h"><b>${esc(person(DB.me))} 的實況</b><span class="ssot-chip">視角預覽</span></div><div class="ssot-dim sitv-none">實況只能用本人的帳號作答與確認；切回自己的視角就看得到你的實況。</div></div>`;
  if (!d) return `<div class="sitv">${SITV.err ? `<div class="ssot-dim sitv-none">${esc(SITV.err)}</div>` : '<div class="ssot-dim sitv-none">讀取中…</div>'}</div>`;
  const view = SITV.view === 'answer' ? sitvAnswerPanel(d) : isOwner() && SITV.view !== 'mine' ? sitvTeamPanel(d) : sitvMinePanel(d);
  return `<div class="sitv" data-sitv-view="${esc(SITV.view === 'answer' ? 'answer' : isOwner() && SITV.view !== 'mine' ? 'team' : 'mine')}">${view}</div>`;
}

/* ------------------------------------------------------------------ */
/* 掛上營運總表：右側「檢查器｜實況」＋今天的實況欄                          */
/* ------------------------------------------------------------------ */
/** 哪些看法右側預設放實況：今天（負責人與成員），成員的總表也放（O-16）。 */
const sitvSideOn = () => S.wb === 'operating' && S.tab === 0 && (S.omNode === 'today' || (!isOwner() && S.omNode === 'all'));

const sitvBaseMaster = omMasterView;
omMasterView = function () {
  // 負責人的「今天」：「最新備註」欄換成「實況」欄（O-03 的欄位）；換完馬上還原，其他看法不受影響
  const liveCol = isOwner() && S.omNode === 'today';
  const noteAt = OM_COLS.findIndex(c => c.k === 'note');
  const noteCol = noteAt >= 0 ? OM_COLS[noteAt] : null;
  if (liveCol) {
    if (noteCol) OM_COLS.splice(noteAt, 1, SITV_COL);
    else OM_COLS.push(SITV_COL);
  }
  let out;
  try {
    out = sitvBaseMaster();
  } finally {
    const i = OM_COLS.indexOf(SITV_COL);
    if (i >= 0) {
      if (noteCol && liveCol) OM_COLS.splice(i, 1, noteCol);
      else OM_COLS.splice(i, 1);
    }
  }
  // 沒選任何一列、沒勾選：右側放「實況」（檢查器分段顯示空狀態）
  if (!sitvSideOn() || out.indexOf('<div class="ssot-split">') !== 0 || !out.endsWith('</div></div>')) return out;
  // 剛關掉檢查器：回到實況
  if (SITV.lastKey) {
    SITV.lastKey = '';
    SITV.tab = 'live';
  }
  const inner = SITV.tab === 'insp' ? '<div class="ssot-dim sitv-none">點一列開檢查器</div>' : sitvPanel();
  return '<div class="ssot-split open sitv-open">' + out.slice('<div class="ssot-split">'.length, -'</div>'.length) + `<aside class="ssot-insp om-insp sitv-side" aria-label="${SITV.tab === 'insp' ? '檢查器' : '實況'}">${sitvSeg(SITV.tab)}${inner}</aside></div>`;
};

/* 選了一列：檢查器上面多一排「檢查器｜實況」，切到實況就整個右側換成實況面板（同一個 aside，AI 分頁仍認得這一筆）。 */
const sitvBaseInspector = omInspector;
omInspector = function (r) {
  const base = sitvBaseInspector(r);
  if (!(S.wb === 'operating' && S.tab === 0)) return base;
  // 點了另一列：右側換回檢查器（O-03：點列開右側檢查器）
  if (SITV.lastKey !== r.key) {
    SITV.lastKey = r.key;
    SITV.tab = 'insp';
  }
  const at = base.indexOf('>');
  if (at < 0) return base;
  if (SITV.tab === 'live') return base.slice(0, at + 1) + sitvSeg('live') + sitvPanel() + '</aside>';
  return base.slice(0, at + 1) + sitvSeg('insp') + base.slice(at + 1);
};

/* 訊號（S-01 待處理）：這週還沒作答時，表格上方多一行入口（只加這一行，訊號本身不動）。 */
if (typeof srMaster === 'function') {
  const sitvBaseSr = srMaster;
  srMaster = function () {
    const out = sitvBaseSr();
    const d = OP_LIVE ? SITV.data : null;
    if (!OP_LIVE) return out;
    if (!SITV.loaded && !SITV.loading) sitvLoad();
    const s = d && d.me && d.me.seat === DB.me && d.me.session;
    if (!s || s.status !== 'open' || (s.answers || []).length) return out;
    return `<button type="button" class="sitv-sig" data-sitv-signal ${bind('click', () => {
      SITV.view = 'answer';
      SITV.tab = 'live';
      omNode('today');
    })}>${svg('pen', 13)}<span>${esc(s.label)} 實況訪談開放中，到 ${esc(sitvMd(s.closesAt))} 週${sitvWeekday(s.closesAt)} ${esc(sitvHm(s.closesAt))}</span><em>去作答</em>${svg('chevronRight', 12)}</button>` + out;
  };
}

/* 切換視角（共用帳號）：清掉畫面狀態，免得負責人的資料留在成員畫面上。
   帳號選單走 switchActorView → seatSwitchUser（早先抓住的 switchUser），兩個入口都包。 */
function sitvResetView() {
  SITV.view = '';
  SITV.editing = '';
  SITV.draft = {};
  SITV.demo = null;
  SITV.lastKey = '';
  SITV.tab = 'live';
  if (OP_LIVE) {
    SITV.data = null;
    SITV.loaded = false;
  }
}
if (typeof switchUser === 'function') {
  const sitvBaseSwitch = switchUser;
  switchUser = function () {
    sitvResetView();
    return sitvBaseSwitch();
  };
}
if (typeof switchActorView === 'function') {
  const sitvBaseActorView = switchActorView;
  switchActorView = function () {
    const before = DB.me;
    sitvResetView();
    const out = sitvBaseActorView();
    if (DB.me !== before) render();
    return out;
  };
}

/* 右側分頁順序照圖：檢查器｜實況｜AI｜紀錄（G-16 容器把模組分段插在「紀錄」前面；這裡只把「實況」挪到「AI」前面）。 */
if (typeof gsPaintInspector === 'function') {
  const sitvBasePaint = gsPaintInspector;
  gsPaintInspector = function (...a) {
    const out = sitvBasePaint(...a);
    const bar = root.querySelector('#drawer .gs-itabs');
    const live = bar && bar.querySelector('[data-gs-itab="x:實況"]');
    const ai = bar && bar.querySelector('[data-gs-itab="ai"]');
    if (live && ai && live.compareDocumentPosition(ai) & Node.DOCUMENT_POSITION_PRECEDING) bar.insertBefore(live, ai);
    return out;
  };
}
