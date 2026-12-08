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
   第 44 輪（F 線 · Owner 2026-12-07）：
   - #69 里程碑回顧訪談：標已達成後 7 天內，參與者在「我的實況」看到入口；四題可跳過；本人確認後負責人才看到。
   - #70 每月抽樣複核（只有負責人）：上個月本人確認過的觀察抽 10 筆，判分類對不對；結果只到分類層級。
   - #71 團隊狀態自評：每週第 5 題（可不答）；全隊同一份分布，旁邊一行「目前 N 人回答」。
   ================================================================== */

const SITV_API = '/api/company/operating/status-interview';
const SITV_CODE = { doing: '正在做', blocked: '卡點', waiting: '等外部', todo: '要補的事', done: '本週完成', next: '下週要做', confidence: '進度信心', good: '做得好', surprise: '意外', risk: '風險', support: '需要支援' };
const SITV_MS_CODES = ['good', 'surprise', 'risk', 'support'];
const SITV_WK_CODES = ['doing', 'blocked', 'waiting', 'todo', 'done', 'next', 'confidence'];
const SITV_STRENGTH = { signal: ['訊號', 'pri'], clue: ['線索', 'muted'], talk: ['需要對話', 'warn'], self: ['自評', 'muted'] };
const SITV = { data: null, loading: false, loaded: false, err: '', tab: 'live', view: '', draft: {}, editing: '', editText: '', busy: false, demo: null, lastKey: '', sid: '', fix: {}, rec: {}, blobs: {}, playing: null, stt: null, sttModel: '', sug: {}, quote: '' };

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
    // 第 26 輪 26b：讀取有上限（20 秒），失敗在右側原處一行錯誤＋重試，不會停在「讀取中…」
    const res = await fetch(SITV_API, { headers: { 'Content-Type': 'application/json' }, signal: typeof ssotTimeoutSignal === 'function' ? ssotTimeoutSignal(20000) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '讀不到實況訪談。');
    SITV.data = data;
    SITV.err = '';
  } catch (e) {
    SITV.err = e && (e.name === 'TimeoutError' || e.name === 'AbortError') ? '讀不到實況訪談：伺服器沒有回應，請再試一次' : e instanceof TypeError ? '讀不到實況訪談：連線中斷，請再試一次' : (e && e.message) || '讀不到實況訪談。';
  }
  SITV.loading = false;
  SITV.loaded = true;
  if (!root.isConnected) return;
  render();
}
async function sitvPost(body, okMsg, onError) {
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
    // 有指定 onError（例如建議卡）：錯誤貼著那顆按鈕顯示，不只跳底部 toast
    if (onError) onError(e.message || '沒有存成功');
    else toast(esc(e.message || '沒有存成功'));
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
  const ms = (DB.milestones || []).find(m => m.state === 'done') || (DB.milestones || [])[0];
  const msTitle = ms ? ms.title || ms.t || '里程碑' : '里程碑';
  const mq = (n, text) => ({ kind: 'answer', label: '里程碑回顧 · 第 ' + n + ' 題', ref: 'sitv:demo-ms#' + n, text });
  const mo = (seat, id, code, value, quote, personState) => ({ id, seat, kind: 'milestone', week: 'M-demo', itemRef: ms ? 'ms:' + ms.id : null, itemLabel: msTitle, code, value, quotes: [mq(SITV_MS_CODES.indexOf(code) + 1, quote)], strength: 'self', personState, confidence: null });
  return {
    window: w,
    pulse: { week: '2026-W37', label: 'W37', n: 2, dist: [0, 0, 1, 1, 0], median: 3.5 },
    // 狀態更新建議（#75）：示範只造目前視角本人的
    sug: {
      lily: [{ id: 'd-s1', kind: 'task_blocker', targetRef: 'tk:ISS-PM-2', targetLabel: '驗收報告送審', value: '等客戶簽回驗收單（客戶說週三前）', health: null, source: { questionKey: 'stuck', n: 2, label: '實況訪談 W37 · 第 2 題', segments: [1], quote: '客戶說週三前會簽回' }, state: 'pending' }],
      yz: [{ id: 'd-s2', kind: 'project_health', targetRef: 'pj:demo', targetLabel: (DB.projects || [])[0] ? (DB.projects[0].t || '示範專案') : '示範專案', value: '邀請函等設計稿，交付可能延後', health: 'WATCH', source: { questionKey: 'stuck', n: 2, label: '實況訪談 W37 · 第 2 題', segments: [1], quote: '邀請函在等設計稿' }, state: 'pending' }]
    },
    milestone: {
      title: msTitle,
      ref: ms ? ms.id : null,
      lily: [mo('lily', 'd-m1', 'good', '客戶當場確認流程', '客戶當場確認流程', isOwner() ? 'confirmed' : 'pending'), mo('lily', 'd-m2', 'support', '需要一位設計支援兩天', '需要一位設計支援兩天', 'pending')]
    },
    review: {
      month: '2026-08',
      items: [
        { id: 'd-r1', kind: 'weekly', code: 'waiting', itemLabel: '驗收報告送審', value: '等客戶簽回', quotes: [q(2, '客戶說週三前會簽回')], verdict: null, correctCode: null },
        { id: 'd-r2', kind: 'weekly', code: 'doing', itemLabel: '教育訓練簡報', value: 'Lily 說正在做', quotes: [q(1, '教育訓練簡報、成效數據')], verdict: 'right', correctCode: null }
      ],
      summary: [
        { code: 'waiting', label: '等外部', reviewed: 0, right: 0, decided: 3, edited: 1, hidden: 0 },
        { code: 'doing', label: '正在做', reviewed: 1, right: 1, decided: 6, edited: 0, hidden: 1 }
      ]
    },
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
    teamPulse: seed.pulse,
    me: {
      seat: me,
      session: own.session && own.session.id ? own.session : null,
      observations: own.obs.map(x => ({ ...x })),
      history: [],
      suggestions: seed.sug[me] || [],
      milestones: me === 'lily' ? [{ id: 'd-ms', kind: 'milestone', milestoneRef: seed.milestone.ref, title: seed.milestone.title, status: 'answered', opensAt: win.opensAt, closesAt: win.closesAt, answers: [], observations: seed.milestone.lily }] : []
    }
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
    view.milestoneReviews = seed.milestone.lily.filter(x => x.personState === 'confirmed' || x.personState === 'edited');
    view.codingReview = { month: seed.review.month, items: seed.review.items, pending: seed.review.items.filter(i => !i.verdict).length, summary: seed.review.summary };
  }
  return view;
}
const SITV_DEMO_QUESTIONS = [
  { key: 'done', n: 1, q: '本週完成了什麼？', hint: '一兩件就好，寫項目名稱' },
  { key: 'stuck', n: 2, q: '現在卡在哪？在等誰？', hint: '沒有就寫「沒有」' },
  { key: 'next', n: 3, q: '下週要做什麼？', hint: '寫項目名稱' },
  { key: 'confidence', n: 4, q: '這週的進度信心（1～5）', hint: '1＝很沒把握，5＝很有把握', scale: true },
  { key: 'team', n: 5, q: '這週團隊合作得順不順？（1～5，可不答）', hint: '1＝很不順，5＝很順', scale: true, optional: true }
];
function sitvDemoPost(body, okMsg) {
  const seed = SITV.demo || (SITV.demo = sitvDemoSeed());
  const mine = (seed[DB.me] || { obs: [] }).obs.concat(DB.me === 'lily' ? seed.milestone.lily : []);
  if (body.action === 'suggestion') {
    const x = (seed.sug[DB.me] || []).find(y => y.id === body.id);
    if (x) Object.assign(x, { state: body.decision === 'apply' ? 'applied' : 'dismissed', value: body.text || x.value });
  }
  if (body.action === 'review' && isOwner()) {
    const it = seed.review.items.find(i => i.id === body.id);
    if (it) Object.assign(it, { verdict: body.verdict, correctCode: body.verdict === 'wrong' ? body.correctCode || null : null });
  }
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
/** V23：卡點來源的「第 N 題」→ 那個人的原話列出來、那一題標出並捲到看得到；再點一次收起。 */
function sitvQuote(seat, n) {
  const k = seat + ':' + n;
  SITV.quote = SITV.quote === k ? '' : k;
  if (SITV.quote)
    runtime._afterRender = () => {
      const el = root.querySelector(`[data-sitv-ans-list="${seat}"] .sitv-ans.on`);
      if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
    };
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
      // V23：每一題的原話（本人確認過的觀察所引用的那一段），「第 N 題」點了在下面列出、標出那一題
      const ans = {};
      obs.forEach(o => (o.quotes || []).filter(x => x.kind === 'answer').forEach(x => {
        const n = (String(x.label).match(/第 (\d) 題/) || [])[1];
        if (n && !(n in ans)) ans[n] = String(x.text || '');
      }));
      const nums = Object.keys(ans).sort();
      const pick = String(SITV.quote || '').startsWith(t.seat + ':') ? SITV.quote.slice(t.seat.length + 1) : '';
      const doing = obs.filter(o => o.code === 'doing');
      const line = (tag, tone, list, fmt) =>
        list.length
          ? `<div class="sitv-ol"><span class="ssot-tag ${tone}">${tag}</span><span class="sitv-ot">${list
              .map(o => (o.itemRef ? `<button type="button" class="sitv-lk" ${bind('click', () => sitvJump(o.itemRef))}>${esc(fmt(o))}</button>` : `<span>${esc(fmt(o))}</span>`))
              .join('、')}</span></div>`
          : '';
      const body = obs.length
        ? line('一致', 'ok', doing, o => o.itemLabel) +
          line('卡點', 'warn', obs.filter(o => o.code === 'blocked'), sitvItemWithValue) +
          line('等外部', 'warn', obs.filter(o => o.code === 'waiting'), sitvItemWithValue) +
          `<div class="sitv-from">${svg('link', 12)}<span>實況訪談 ${esc(wk)} · ${esc(person(t.seat))}</span>${nums
            .map(n => `<button type="button" class="sitv-lk sitv-qn${n === pick ? ' on' : ''}" data-sitv-qn="${esc(n)}" aria-expanded="${n === pick}" ${bind('click', () => sitvQuote(t.seat, n))}>第 ${esc(n)} 題</button>`)
            .join('')}<span class="ssot-chip ok">本人已確認</span></div>` +
          (pick
            ? `<div class="sitv-ans-list" data-sitv-ans-list="${esc(t.seat)}">${nums
                .map(n => `<div class="sitv-ans${n === pick ? ' on' : ''}" data-sitv-ans="${esc(n)}"><em>第 ${esc(n)} 題</em><span>「${esc(ans[n])}」</span></div>`)
                .join('')}</div>`
            : '')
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
    ${sitvPulse(d)}
    ${sitvMsOwner(d)}
    ${sitvReviewEntry(d)}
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
  const msPending = sitvMsList(d).reduce((n, m) => n + (m.observations || []).filter(o => o.personState === 'pending').length, 0);
  const sugPending = ((d.me && d.me.suggestions) || []).filter(x => x.state === 'pending').length;
  const pending = ((d.me && d.me.observations) || []).filter(o => o.personState === 'pending').length + msPending + sugPending;
  const open = s && s.status === 'open';
  if (!open && !pending) return sitvMsEntries(d);
  // 作答開放中又有待確認（例如建議更新）時兩個入口都要有，不然負責人在作答期間看不到自己的建議
  const go = view => bind('click', () => {
    SITV.view = view;
    render();
  });
  const openBtn = open ? `<button type="button" class="sitv-entry" ${go('answer')}>${svg('pen', 13)}<span>你的 ${esc(s.label || '')} 實況訪談開放中，到 ${esc(sitvMd(s.closesAt))} 週${sitvWeekday(s.closesAt)} ${esc(sitvHm(s.closesAt))}</span>${svg('chevronRight', 12)}</button>` : '';
  const pendingBtn = pending ? `<button type="button" class="sitv-entry" data-sitv-mine-entry ${go('mine')}>${svg('checkCircle', 13)}<span>你有 ${pending} 筆實況待確認</span>${svg('chevronRight', 12)}</button>` : '';
  return openBtn + pendingBtn + sitvMsEntries(d);
}

/* ---------- 第 44 輪：里程碑回顧（#69）、團隊狀態自評（#71）、每月抽樣複核（#70） ---------- */
const sitvMsList = d => (d && d.me && d.me.milestones) || [];
/** 開放中、還沒送出的里程碑回顧：一行一個入口。 */
function sitvMsEntries(d) {
  return sitvMsList(d)
    .filter(m => m.status === 'open')
    .map(
      m => `<button type="button" class="sitv-entry" data-sitv-ms="${esc(m.id)}" ${bind('click', () => {
        SITV.sid = m.id;
        SITV.view = 'answer';
        render();
      })}>${svg('flag', 13)}<span>里程碑「${esc(m.title)}」回顧開放中，到 ${esc(sitvMd(m.closesAt))} 週${sitvWeekday(m.closesAt)}</span>${svg('chevronRight', 12)}</button>`
    )
    .join('');
}
/** 團隊狀態：全隊同一份分布，旁邊一行「目前 N 人回答」。 */
function sitvPulse(d) {
  const p = d && d.teamPulse;
  if (!p) return '';
  const max = Math.max(1, ...(p.dist || [0]));
  const bars = (p.dist || [0, 0, 0, 0, 0])
    .map((c, i) => `<span class="sitv-pb" title="${i + 1} 分：${c} 人"><i style="height:${Math.round((c / max) * 100)}%"></i><em>${i + 1}</em></span>`)
    .join('');
  // 伺服器在少於 2 人回答時不給分布（hidden）：畫面只寫人數，不畫任何一格
  const body = p.hidden || !p.dist ? (p.n ? '<div class="ssot-dim" data-sitv-pulse-hidden>回答人數不足，暫不顯示</div>' : '') : p.n ? `<div class="sitv-pbars">${bars}</div>` : '';
  return `<div class="sitv-pulse" data-sitv-pulse><div class="sitv-ph"><b>團隊狀態 · ${esc(p.label || d.label || '')}</b><em>目前 ${p.n} 人回答</em></div>${body}</div>`;
}
/** 負責人：本人確認過的里程碑回顧。 */
function sitvMsOwner(d) {
  const list = d.milestoneReviews || [];
  if (!list.length) return '';
  return `<div class="sitv-ms" data-sitv-ms-owner><div class="sitv-ph"><b>里程碑回顧</b><span class="ssot-chip ok">本人已確認</span></div>${list
    .slice(0, 12)
    .map(o => `<div class="sitv-ol"><span class="ssot-tag muted">${esc(SITV_CODE[o.code] || o.code)}</span><span class="sitv-ot">${esc(o.itemLabel)}：${esc(o.value)}　<em>${esc(person(o.seat))}</em></span></div>`)
    .join('')}</div>`;
}
function sitvReviewEntry(d) {
  const r = d.codingReview;
  if (!r || !(r.items || []).length) return '';
  return `<button type="button" class="sitv-entry" data-sitv-review-entry ${bind('click', () => {
    SITV.view = 'review';
    render();
  })}>${svg('checkCircle', 13)}<span>${esc(Number(String(r.month).slice(5)) + ' 月')}抽樣複核 · ${r.pending ? r.pending + ' 筆待看' : '看完了'}</span>${svg('chevronRight', 12)}</button>`;
}
/** 每月抽樣複核（只有負責人）：判 AI 的分類對不對；結果只到分類層級。 */
function sitvReviewPanel(d) {
  const r = d.codingReview;
  const back = `<button type="button" class="btn sm sitv-back" ${bind('click', () => {
    SITV.view = '';
    render();
  })}>${svg('chevronLeft', 12)} 本週實況</button>`;
  if (!r) return back + '<div class="ssot-dim sitv-none">沒有可以複核的樣本</div>';
  const btn = (label, fn, cls, attr) => `<button type="button" class="btn sm ${cls || ''}" ${attr || ''} ${SITV.busy ? 'disabled' : ''} ${bind('click', fn)}>${label}</button>`;
  const items = (r.items || [])
    .map(it => {
      const codes = it.kind === 'milestone' ? SITV_MS_CODES : SITV_WK_CODES;
      const fix = SITV.fix[it.id] || it.correctCode || '';
      const quote = (it.quotes || []).find(x => x.kind !== 'task');
      const verdict = it.verdict === 'right' ? '<span class="ssot-chip ok">對</span>' : it.verdict === 'wrong' ? `<span class="ssot-chip warn">不對${it.correctCode ? '，應為' + esc(SITV_CODE[it.correctCode] || it.correctCode) : ''}</span>` : '';
      return `<div class="sitv-card" data-sitv-review="${esc(it.id)}">
        <div class="sitv-ch"><span>${esc(it.itemLabel)}</span><span class="ssot-tag pri">${esc(SITV_CODE[it.code] || it.code)}</span></div>
        <b class="sitv-cb">${esc(it.value)}</b>
        ${quote ? `<div class="sitv-q">「${esc(quote.text)}」</div>` : ''}
        <div class="sitv-acts">${verdict}${btn('分類對', () => sitvPost({ action: 'review', id: it.id, verdict: 'right' }), it.verdict === 'right' ? 'pri' : '', 'data-sitv-right')}<select class="om-in sitv-fix" aria-label="正確分類" ${bind('change', (event, element) => (SITV.fix[it.id] = element.value))}><option value="">正確分類…</option>${codes
          .filter(c => c !== it.code)
          .map(c => `<option value="${c}" ${fix === c ? 'selected' : ''}>${esc(SITV_CODE[c])}</option>`)
          .join('')}</select>${btn('分類不對', () => sitvPost({ action: 'review', id: it.id, verdict: 'wrong', correctCode: SITV.fix[it.id] || '' }), it.verdict === 'wrong' ? 'pri' : '', 'data-sitv-wrong')}</div>
      </div>`;
    })
    .join('');
  const pct = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '—');
  const table = (r.summary || []).length
    ? `<table class="sitv-rt" data-sitv-review-summary><thead><tr><th>分類</th><th>抽樣正確</th><th>本人修改</th><th>本人隱藏</th></tr></thead><tbody>${r.summary
        .map(x => `<tr><td>${esc(x.label)}</td><td>${x.reviewed ? x.right + ' / ' + x.reviewed : '—'}</td><td>${pct(x.edited, x.decided)}</td><td>${pct(x.hidden, x.decided)}</td></tr>`)
        .join('')}</tbody></table>`
    : '';
  return `${back}<div class="sitv-h"><b>${esc(Number(String(r.month).slice(5)) + ' 月')}抽樣複核</b>${d.demo ? '<span class="ssot-chip">示範</span>' : ''}<em>${(r.items || []).length} 筆 · ${r.pending} 筆待看</em></div>
    ${items || '<div class="ssot-dim sitv-none">上個月沒有本人確認過的觀察</div>'}
    ${table}`;
}

function sitvHeadline(o) {
  if (SITV_MS_CODES.includes(o.code)) return SITV_CODE[o.code] + '：' + o.value;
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
        // 第 49 輪 C-08：實況卡片一疊，每張的「確認」是列內重複動作（次要），不是這個畫面的主按鈕
        state === 'confirmed' || state === 'edited' ? '' : btn('確認', () => decide('confirm', '', '已確認'), '')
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
    ${sitvMsEntries(d)}
    ${sitvSuggestions(d)}
    ${list.length ? list.map(sitvCard).join('') : `<div class="ssot-dim sitv-none">${s && s.status === 'answered' ? '這週的回答沒有整理出觀察' : '這週還沒有實況'}</div>`}
    ${sitvMsMine(d)}
    ${sitvPulse(d)}
    <div class="sitv-foot ssot-dim">不做個人分數與排名；隱藏的不會給任何人看</div>
    ${!open && d.window && d.window.next ? `<div class="sitv-next">${svg('clock', 13)}<span>${esc(d.window.next.label || '')} 訪談：${esc(sitvMd(d.window.next.opensAt))} 週${sitvWeekday(d.window.next.opensAt)}開放，48 小時內作答</span></div>` : ''}`;
}

/** 本人的里程碑回顧觀察（待確認的在前），一樣可確認／修改／隱藏。 */
function sitvMsMine(d) {
  const ms = sitvMsList(d).filter(m => (m.observations || []).length);
  if (!ms.length) return '';
  return ms
    .map(m => {
      const list = (m.observations || []).slice().sort((a, b) => (a.personState === 'pending' ? 0 : 1) - (b.personState === 'pending' ? 0 : 1));
      return `<div class="sitv-ms" data-sitv-ms-mine="${esc(m.id)}"><div class="sitv-ph"><b>里程碑回顧 · ${esc(m.title)}</b></div>${list.map(sitvCard).join('')}</div>`;
    })
    .join('');
}

/* ---------- 作答（ITV-2） ---------- */
function sitvAnswerPanel(d) {
  // 第 44 輪：作答的可能是每週實況，也可能是某一場里程碑回顧（SITV.sid）
  const msS = SITV.sid ? sitvMsList(d).find(m => m.id === SITV.sid) : null;
  const s = msS || (d.me && d.me.session);
  if (!s || s.status !== 'open') {
    SITV.view = '';
    SITV.sid = '';
    return isOwner() ? sitvTeamPanel(d) : sitvMinePanel(d);
  }
  const byKey = Object.fromEntries((s.answers || []).map(a => [a.questionKey, a]));
  const btn = (label, fn, cls) => `<button type="button" class="btn sm ${cls || ''}" ${SITV.busy ? 'disabled' : ''} ${bind('click', fn)}>${label}</button>`;
  const ta = (k, ph) => `<textarea class="sitv-ta" rows="2" maxlength="2000" placeholder="${esc(ph)}" aria-label="${esc(ph)}" ${bind('input', (e, el) => (SITV.draft[k] = el.value))}>${esc(SITV.draft[k] || '')}</textarea>`;
  const qs = ((msS ? d.milestoneQuestions : d.questions) || [])
    .map(q => {
      const a = byKey[q.key];
      if (q.scale) {
        return `<div class="sitv-qa${q.optional ? ' opt' : ''}" data-sitv-q="${q.key}"><div class="sitv-qh">${q.n}. ${esc(q.q)}</div><div class="${q.key === 'team' ? 'sitv-scale sitv-team' : 'sitv-scale'}">${[1, 2, 3, 4, 5]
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
        : `${sitvRecRow(s, q, true)}${ta(q.key, q.hint)}<div class="sitv-acts">${btn('存這題', () => {
            const t = String(SITV.draft[q.key] || '').trim();
            if (!t) return toast('先寫點什麼，或跳過這一題');
            SITV.draft[q.key] = '';
            sitvPost({ action: 'answer', sessionId: s.id, questionKey: q.key, text: t });
          })}</div>`;
      return `<div class="sitv-qa" data-sitv-q="${q.key}"><div class="sitv-qh">${q.n}. ${esc(q.q)}</div>${body}${a ? sitvRecRow(s, q, false) : ''}</div>`;
    })
    .join('');
  const n = (s.answers || []).length;
  return `<button type="button" class="btn sm sitv-back" ${bind('click', () => {
      SITV.view = '';
      SITV.sid = '';
      render();
    })}>${svg('chevronLeft', 12)} ${isOwner() ? '本週實況' : '我的實況'}</button>
    <div class="sitv-h"><b>${msS ? '里程碑「' + esc(msS.title) + '」回顧' : esc(s.label) + ' 實況訪談'}</b><em>到 ${esc(sitvMd(s.closesAt))} 週${sitvWeekday(s.closesAt)} ${esc(sitvHm(s.closesAt))}</em></div>
    <div class="sitv-cap">回答與錄音只有你看得到；你確認後${esc(isOwner() ? '才算數' : sitvOwnerName() + '才看得到')}。</div>
    ${qs}
    <div class="sitv-acts sitv-submit">${btn(`送出（${n} 題已答）`, () => {
      if (!n) return toast('至少回答一題，或按「跳過這週」');
      SITV.view = isOwner() ? 'mine' : '';
      SITV.sid = '';
      sitvPost({ action: 'submit', sessionId: s.id }, '已送出，AI 整理好的草稿在「我的實況」');
    }, 'pri')}${btn(msS ? '跳過這次' : '跳過這週', () => {
      SITV.view = '';
      SITV.sid = '';
      sitvPost({ action: 'skip', sessionId: s.id }, msS ? '這次回顧跳過了' : '這週跳過了');
    })}</div>`;
}

function sitvPanel() {
  const d = sitvData();
  // 共用帳號切成別人的視角（資料庫模式）：伺服器認的是登入的人，實況不能代別人看或寫，只標示預覽
  if (OP_LIVE && d && d.me && d.me.seat !== DB.me) return `<div class="sitv" data-sitv-view="preview"><div class="sitv-h"><b>${esc(person(DB.me))} 的實況</b><span class="ssot-chip">視角預覽</span></div><div class="ssot-dim sitv-none">實況只能用本人的帳號作答與確認；切回自己的視角就看得到你的實況。</div></div>`;
  if (!d) return `<div class="sitv">${SITV.err ? (typeof ssotLoadErr === 'function' ? ssotLoadErr(SITV.err, () => { SITV.err = ''; SITV.loaded = false; render(); }, 'data-sitv-err') : `<div class="ssot-dim sitv-none">${esc(SITV.err)}</div>`) : '<div class="ssot-dim sitv-none">讀取中…</div>'}</div>`;
  const review = SITV.view === 'review' && isOwner();
  const view = SITV.view === 'answer' ? sitvAnswerPanel(d) : review ? sitvReviewPanel(d) : isOwner() && SITV.view !== 'mine' ? sitvTeamPanel(d) : sitvMinePanel(d);
  return `<div class="sitv" data-sitv-view="${esc(SITV.view === 'answer' ? 'answer' : review ? 'review' : isOwner() && SITV.view !== 'mine' ? 'team' : 'mine')}">${view}</div>`;
}

/* ------------------------------------------------------------------ */
/* 掛上營運總表：右側「檢查器｜實況」＋今天的實況欄                          */
/* ------------------------------------------------------------------ */
/** 哪些看法右側預設放實況：今天（負責人與成員），成員的總表也放（O-16）。 */
/** 收起的實況抽屜把手上的數字：本人待確認的觀察、里程碑回顧、建議更新，加上開放中還沒作答的訪談（同 sitvMyEntry 的算法）。 */
function sitvSheetCount() {
  const d = OP_LIVE ? SITV.data : sitvDemoView();
  if (!d || !d.me) return 0;
  const s = d.me.session;
  const msPending = sitvMsList(d).reduce((n, m) => n + (m.observations || []).filter(o => o.personState === 'pending').length, 0);
  const sugPending = (d.me.suggestions || []).filter(x => x.state === 'pending').length;
  const obs = (d.me.observations || []).filter(o => o.personState === 'pending').length;
  return obs + msPending + sugPending + (s && s.status === 'open' ? 1 : 0);
}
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
  // 第 44 輪：實況欄出現時，「日期」「負責」變成可收的欄（共用排欄放不下時先收日期、再收負責；負責人在分組標題與檢查器裡看得到）。
  // 1181～1300 寬右側停靠時表格只剩約 470px，這樣實況欄不會被擠到捲動區外。換完馬上還原。
  const sitvOptSaved = liveCol ? OM_COLS.filter(c => c.k === 'date' || c.k === 'who').map(c => [c, c.priority]) : [];
  sitvOptSaved.forEach(([c]) => (c.priority = c.k === 'date' ? 1 : 2));
  let out;
  try {
    out = sitvBaseMaster();
  } finally {
    sitvOptSaved.forEach(([c, p]) => {
      if (p === undefined) delete c.priority;
      else c.priority = p;
    });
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
  // 第 26 輪 26b：手機（≤760）沒選列時，右側實況是底部抽屜——預設收起只露把手（有待處理時帶數字），按一下才展開
  const fold = !SITV.sheet;
  const n = sitvSheetCount();
  const grab = `<button type="button" class="sitv-grab" data-sitv-grab aria-expanded="${!fold}" aria-label="${fold ? '展開' : '收起'}實況${n ? '（' + n + ' 件待處理）' : ''}" ${bind('click', () => {
    SITV.sheet = !SITV.sheet;
    render();
  })}><span>實況</span>${n ? `<i class="sitv-grab-n">${n}</i>` : ''}</button>`;
  return '<div class="ssot-split open sitv-open">' + out.slice('<div class="ssot-split">'.length, -'</div>'.length) + `<aside class="ssot-insp om-insp sitv-side${fold ? ' sitv-fold' : ''}" aria-label="${SITV.tab === 'insp' ? '檢查器' : '實況'}">${grab}${sitvSeg(SITV.tab)}${inner}</aside></div>`;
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
    const ms = d && d.me && d.me.seat === DB.me ? sitvMsList(d).find(m => m.status === 'open' && !(m.answers || []).length) : null;
    const msLine = ms
      ? `<button type="button" class="sitv-sig" data-sitv-signal-ms ${bind('click', () => {
          SITV.sid = ms.id;
          SITV.view = 'answer';
          SITV.tab = 'live';
          omNode('today');
        })}>${svg('flag', 13)}<span>里程碑「${esc(ms.title)}」回顧開放中，到 ${esc(sitvMd(ms.closesAt))} 週${sitvWeekday(ms.closesAt)}</span><em>去作答</em>${svg('chevronRight', 12)}</button>`
      : '';
    if (!s || s.status !== 'open' || (s.answers || []).length) return msLine + out;
    return msLine + `<button type="button" class="sitv-sig" data-sitv-signal ${bind('click', () => {
      SITV.sid = '';
      SITV.view = 'answer';
      SITV.tab = 'live';
      omNode('today');
    })}>${svg('pen', 13)}<span>${esc(s.label)} 實況訪談開放中，到 ${esc(sitvMd(s.closesAt))} 週${sitvWeekday(s.closesAt)} ${esc(sitvHm(s.closesAt))}</span><em>去作答</em>${svg('chevronRight', 12)}</button>` + out;
  };
}

/* 切換視角（共用帳號）：清掉畫面狀態，免得負責人的資料留在成員畫面上。
   帳號選單走 switchActorView → seatSwitchUser（早先抓住的 switchUser），兩個入口都包。 */
function sitvResetView() {
  SITV.rec = {};
  SITV.blobs = {};
  SITV.playing = null;
  SITV.sug = {};
  if (SITV.stt && SITV.stt.ctrl) SITV.stt.ctrl.abort();
  SITV.stt = null;
  SITV.view = '';
  SITV.sid = '';
  SITV.fix = {};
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


/* ================================================================== */
/* 第 44 輪（Owner #74／#75／#76）：看著題目錄音回答、離線轉文字、狀態更新建議          */
/*   - 錄音＝訪談原文：只有本人可聽、永久保存、90 天後封存、沒有刪除鈕。                  */
/*   - 「轉成文字」在本人的瀏覽器裡跑 Whisper（Web Worker），音檔不離開裝置；第一次先顯示  */
/*     模型大小、可取消；轉出的文字轉成繁體後放進回答框，本人看過、改好才按「存這題」。      */
/*     跑不動或不想等就直接打字、或用鍵盤的聽寫。不用 Web Speech API、不接雲端轉寫。        */
/*   - 建議：AI 只讀本人存下的文字；每筆附題號、錄音段與原話；本人按「套用」伺服器才寫。     */
/* ================================================================== */
const SITV_SUG_LABEL = { task_blocker: '任務卡點', milestone_risk: '里程碑風險', project_health: '專案健康' };
const SITV_HEALTH = { GOOD: ['良好', 'ok'], WATCH: ['注意', 'warn'], RISK: ['有風險', 'danger'] };
const sitvKb = b => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
const sitvCanRecord = () => typeof MediaRecorder !== 'undefined' && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

/** 一題的錄音列：錄音／上傳、已錄的每一段（播放、轉成文字）。editable＝這題還沒存，可以錄、可以轉文字。 */
function sitvRecRow(s, q, editable) {
  if (!OP_LIVE && !editable) return '';
  const recs = (s.recordings || []).filter(r => r.questionKey === q.key);
  const st = SITV.rec[q.key] || {};
  const btn = (label, fn, attr, cls) => `<button type="button" class="btn sm ${cls || ''}" ${attr || ''} ${st.busy ? 'disabled' : ''} ${bind('click', fn)}>${label}</button>`;
  const stt = SITV.stt && SITV.stt.qkey === q.key ? SITV.stt : null;
  const list = recs
    .map(r => {
      const playing = SITV.playing && SITV.playing.id === r.id;
      return `<div class="sitv-rec" data-sitv-rec="${esc(r.id)}"><span>${svg('clock', 12)} 錄音第 ${r.seq} 段 · ${esc(sitvKb(r.bytes))}${r.archived ? ' · 已封存' : ''}</span>${btn(playing ? '收起' : '播放', () => sitvPlay(r.id), 'data-sitv-play')}${editable ? btn('轉成文字', () => sitvToText(s, q, r), 'data-sitv-stt') : ''}${playing ? `<audio class="omm-player" controls preload="metadata" src="${esc(SITV.playing.url)}"></audio>` : ''}</div>`;
    })
    .join('');
  const tools = editable && OP_LIVE
    ? `<div class="sitv-acts sitv-rec-tools">${
        sitvCanRecord() ? btn(st.recording ? `${svg('dot', 12)} 停止錄音` : `${svg('dot', 12)} 錄音`, () => (st.recording ? sitvRecStop(q) : sitvRecStart(s, q)), 'data-sitv-record', st.recording ? 'pri' : '') : ''
      }<label class="btn sm sitv-recup" data-sitv-recup>${svg('upload', 12)} ${st.busy ? esc(st.busy) : '上傳錄音檔'}<input type="file" accept="audio/*,.m4a,.mp3,.wav,.webm,.ogg,.aac" hidden ${st.busy ? 'disabled' : ''} ${bind('change', (event, element) => {
        const f = element.files && element.files[0];
        element.value = '';
        if (f) sitvRecUpload(s, q, f, f.name);
      })}></label></div>`
    : editable && !OP_LIVE
      ? '<div class="ssot-dim sitv-rec-tools">預覽模式不錄音</div>'
      : '';
  return `<div class="sitv-recs" data-sitv-recs="${q.key}">${list}${tools}${stt ? sitvSttBox(stt) : ''}</div>`;
}

async function sitvRecStart(s, q) {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mr = new MediaRecorder(stream);
    const chunks = [];
    mr.ondataavailable = e => e.data && e.data.size && chunks.push(e.data);
    mr.onstop = () => {
      stream.getTracks().forEach(t => t.stop());
      const type = (mr.mimeType || 'audio/webm').split(';')[0];
      const ext = /mp4|m4a|aac/.test(type) ? 'm4a' : /ogg/.test(type) ? 'ogg' : 'webm';
      const blob = new Blob(chunks, { type });
      SITV.rec[q.key] = { busy: '' };
      if (blob.size) sitvRecUpload(s, q, blob, `錄音-${q.key}.${ext}`);
      else render();
    };
    SITV.rec[q.key] = { recording: true, mr };
    mr.start();
    render();
  } catch (e) {
    toast('沒有拿到麥克風（' + esc((e && e.message) || '被拒絕') + '）；可以直接打字');
  }
}
function sitvRecStop(q) {
  const st = SITV.rec[q.key];
  if (st && st.mr && st.mr.state !== 'inactive') st.mr.stop();
}
/** 上傳一段錄音：伺服器建一列並簽網址 → 直接傳到 R2 → 伺服器對大小與型別。這段錄音留在本機一份，轉文字不用再下載。 */
async function sitvRecUpload(s, q, blob, name) {
  if (blob.size > 200 * 1024 * 1024) return toast('錄音最大 200 MB');
  SITV.rec[q.key] = { busy: '上傳中…' };
  render();
  try {
    const post = async body => {
      const res = await fetch(SITV_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '沒有存成功');
      return data;
    };
    const start = await post({ action: 'recStart', sessionId: s.id, questionKey: q.key, name, bytes: blob.size, contentType: blob.type || '' });
    const put = await fetch(start.uploadUrl, { method: 'PUT', headers: { 'Content-Type': start.contentType }, body: blob });
    if (!put.ok) throw new Error('傳到一半中斷了，請重試');
    SITV.data = await post({ action: 'recFinish', id: start.id });
    SITV.blobs[start.id] = blob;
    toast('錄音第 ' + start.seq + ' 段存好了；可以按「轉成文字」或直接打字');
  } catch (e) {
    toast(esc((e && e.message) || '錄音沒有存成功'));
  }
  SITV.rec[q.key] = {};
  render();
}
async function sitvPlay(id) {
  if (SITV.playing && SITV.playing.id === id) {
    SITV.playing = null;
    return render();
  }
  try {
    const res = await fetch(SITV_API + '?rec=' + encodeURIComponent(id));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '讀不到這一段錄音');
    SITV.playing = { id, url: data.url };
  } catch (e) {
    toast(esc((e && e.message) || '讀不到這一段錄音'));
  }
  render();
}

/* ---------- 轉成文字（裝置上的 Whisper） ---------- */
function sitvSttBox(st) {
  const btn = (label, fn, attr, cls) => `<button type="button" class="btn sm ${cls || ''}" ${attr || ''} ${bind('click', fn)}>${label}</button>`;
  if (st.phase === 'ask') {
    const opt = k => `<button type="button" class="${SITV.sttModel === k ? 'on' : ''}" aria-pressed="${SITV.sttModel === k}" ${bind('click', () => {
      SITV.sttModel = k;
      render();
    })}>${esc(st.models[k].label)} · ${st.models[k].mb} MB</button>`;
    return `<div class="sitv-stt" data-sitv-stt-ask><b>第一次轉文字要先下載語音辨識模型</b><div class="ssot-dim">轉文字在這台裝置上進行，不會把聲音送到其他服務；只會下載一次辨識模型。</div><span class="ssot-seg sitv-stt-m">${opt('small')}${opt('base')}</span><div class="ssot-dim">${esc(st.models[SITV.sttModel].hint)}</div><div class="sitv-acts">${btn('下載並轉文字', () => sitvSttGo(true), 'data-sitv-stt-go', 'pri')}${btn('取消', () => sitvSttCancel(), 'data-sitv-stt-cancel')}</div></div>`;
  }
  const pct = Math.round((st.ratio || 0) * 100);
  const label = st.phase === 'loading' ? `下載模型 ${pct}%` : '轉文字中…（在你的裝置上）';
  return `<div class="sitv-stt" data-sitv-stt-run><span>${esc(label)}</span>${st.phase === 'loading' ? `<span class="sitv-stt-bar"><i style="width:${pct}%"></i></span>` : ''}${btn('取消', () => sitvSttCancel(), 'data-sitv-stt-cancel')}</div>`;
}
function sitvSttCancel() {
  if (SITV.stt && SITV.stt.ctrl) SITV.stt.ctrl.abort();
  SITV.stt = null;
  render();
}
const sitvSttFallback = why => toast('這台裝置沒辦法轉文字' + (why ? '（' + esc(why) + '）' : '') + '；請直接打字，或用鍵盤的聽寫');
async function sitvToText(s, q, rec) {
  if (SITV.stt && SITV.stt.phase !== 'ask') return toast('上一段還在轉');
  let mod;
  try {
    mod = await import('@/lib/status-interview/stt/whisper-client');
  } catch (e) {
    return sitvSttFallback('載入失敗');
  }
  if (!mod.sttSupported()) return sitvSttFallback('瀏覽器不支援');
  if (!SITV.sttModel) SITV.sttModel = mod.recommendedModel();
  SITV.stt = { qkey: q.key, recId: rec.id, sid: s.id, phase: 'ask', models: mod.STT_MODELS, mod, ratio: 0 };
  if (await mod.modelCached(SITV.sttModel)) return sitvSttGo(false);
  render();
}
async function sitvSttGo(download) {
  const st = SITV.stt;
  if (!st) return;
  const ctrl = new AbortController();
  Object.assign(st, { phase: download ? 'loading' : 'running', ctrl, ratio: 0 });
  render();
  try {
    await st.mod.loadModel(SITV.sttModel, ratio => {
      if (SITV.stt !== st) return;
      st.ratio = ratio;
      render();
    }, ctrl.signal);
    if (SITV.stt !== st) return;
    st.phase = 'running';
    render();
    let blob = SITV.blobs[st.recId];
    if (!blob) {
      // 之前錄的：用本人的短效網址把自己的錄音拿回瀏覽器（不經過任何轉寫服務）
      const res = await fetch(SITV_API + '?rec=' + encodeURIComponent(st.recId) + '&download=1');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '讀不到這一段錄音');
      blob = await (await fetch(data.url)).blob();
      SITV.blobs[st.recId] = blob;
    }
    const text = await st.mod.transcribe(blob);
    if (SITV.stt !== st) return;
    SITV.stt = null;
    if (!text) return sitvSttFallback('沒有聽到內容'), render();
    const cur = String(SITV.draft[st.qkey] || '').trim();
    SITV.draft[st.qkey] = cur ? cur + '\n' + text : text;
    toast('轉好了（繁體）。請看過、改好再按「存這題」——AI 只讀你存下的文字');
    render();
  } catch (e) {
    const canceled = ctrl.signal.aborted || String((e && e.message) || '') === 'canceled';
    SITV.stt = null;
    render();
    if (!canceled) sitvSttFallback((e && e.message) || '');
  }
}

/* ---------- 狀態更新建議（#75） ---------- */
function sitvSuggestions(d) {
  const all = (d.me && d.me.suggestions) || [];
  const pending = all.filter(x => x.state === 'pending');
  if (!all.length) return '';
  const btn = (label, fn, attr, cls) => `<button type="button" class="btn sm ${cls || ''}" ${attr || ''} ${SITV.busy ? 'disabled' : ''} ${bind('click', fn)}>${label}</button>`;
  const card = x => {
    const src = x.source || {};
    const seg = (src.segments || []).length ? '錄音第 ' + src.segments.join('、') + ' 段' : '文字回答';
    const h = x.health && SITV_HEALTH[x.health];
    const draft = SITV.sug[x.id] != null ? SITV.sug[x.id] : x.value;
    return `<div class="sitv-card pending" data-sitv-sug="${esc(x.id)}">
      <div class="sitv-ch"><span>${esc(SITV_SUG_LABEL[x.kind] || x.kind)} · ${esc(x.targetLabel)}</span>${h ? `<span class="ssot-tag ${h[1]}">${h[0]}</span>` : ''}</div>
      <textarea class="sitv-ed" rows="2" maxlength="200" aria-label="要寫進去的內容" ${bind('input', (event, element) => (SITV.sug[x.id] = element.value))}>${esc(draft)}</textarea>
      <div class="sitv-src">${svg('link', 12)}<span>${esc((src.label || '') + ' · ' + seg)}</span></div>
      ${src.quote ? `<div class="sitv-q">「${esc(src.quote)}」</div>` : ''}
      <div class="sitv-acts">${btn('套用', () => {
        const t = String(SITV.sug[x.id] != null ? SITV.sug[x.id] : x.value).trim();
        if (!t) return toast('要寫進去的內容是空的');
        SITV.sugErr = { ...(SITV.sugErr || {}), [x.id]: '' };
        sitvPost({ action: 'suggestion', id: x.id, decision: 'apply', text: t }, '已寫進' + (SITV_SUG_LABEL[x.kind] || ''), msg => (SITV.sugErr = { ...(SITV.sugErr || {}), [x.id]: msg }));
      }, 'data-sitv-sug-apply', 'pri')}${btn('不要', () => sitvPost({ action: 'suggestion', id: x.id, decision: 'dismiss' }, '已略過', msg => (SITV.sugErr = { ...(SITV.sugErr || {}), [x.id]: msg })), 'data-sitv-sug-dismiss')}</div>
      ${(SITV.sugErr || {})[x.id] ? `<div class="sitv-err" role="alert" data-sitv-sug-err>${esc(SITV.sugErr[x.id])}</div>` : ''}
    </div>`;
  };
  const done = all.filter(x => x.state !== 'pending').slice(0, 5);
  return `<div class="sitv-ms" data-sitv-sugs><div class="sitv-ph"><b>建議更新</b></div>
    ${pending.map(card).join('') || '<div class="ssot-dim sitv-none">沒有待確認的建議</div>'}
    ${done.map(x => `<div class="sitv-ol"><span class="ssot-tag ${x.state === 'applied' ? 'ok' : 'muted'}">${x.state === 'applied' ? '已寫入' : '已略過'}</span><span class="sitv-ot">${esc(SITV_SUG_LABEL[x.kind] || '')} · ${esc(x.targetLabel)}：${esc(x.value)}</span></div>`).join('')}</div>`;
}

/** 「項目：說明」；項目本身就是那一句（規則版常把整句當項目）時只寫一次，不重複。 */
function sitvItemWithValue(o) {
  const item = String(o.itemLabel || '').trim();
  const value = String(o.value || '').trim();
  if (!value || value === item || value.startsWith(item) || item.startsWith(value)) return value.length >= item.length ? value : item;
  return item + '：' + value;
}
