/* ==================================================================
   營運 › 總表（O-01）＋項目檢查器與備註串（O-02）
   新版介面第 2 輪（PLN-077 · docx 第 7 章；Owner 決定 #18 #21 #22）

   任務、里程碑、節奏、活動、承諾放在同一張 ssotTable：
     - 篩選列：狀態、類型、專案、負責、日期（＋類型＝節奏時的「歸屬」）＋搜尋；
     - 左樹：總表／今天／我的／待收尾／日期待補（存好的篩選）、類型、人與時間（配置、出勤）；
     - 狀態欄點一下開 ssotStatusPop，選項依類型不同（#22）；寫入一律 commit()；
     - 勾選多列 → 右側變成批次修改（狀態、負責、日期往後移、同一則備註）；
     - 點一列 → 右側檢查器：欄位就地改、備註串（人／AI／變更紀錄）、開完整工作。
   原本的「清單」分頁併進總表；第 21 輪起「今天」是左樹存好的看法（總表依時序分組），
   日曆／甘特／節奏（原熱力）是右上視圖切換的看法，見 operating-views.source.js。
   流量指標與預測（容量 1、2）依 #21 移除畫面、資料不動，舊連結轉總表（見 operating-converge）。

   權限照伺服器（SSOT-10／11）：任務只有負責人、審核人、帶領人、或沒指派（pmCanWriteIssue）；
   里程碑「已達成」誰都能按、推導的里程碑也能標（只能標狀態，不能改內容）；
   節奏與活動的狀態照伺服器不限；承諾只有負責人或承諾的負責人。改不了的列只顯示狀態、不給下拉。
   ================================================================== */

const OM_KINDS = {
  task: { nm: '任務', ic: 'check' },
  milestone: { nm: '里程碑', ic: 'flag' },
  session: { nm: '節奏', ic: 'refresh' },
  occasion: { nm: '活動', ic: 'calendar' },
  commitment: { nm: '承諾', ic: 'link' }
};
const OM_KIND_ORDER = ['task', 'milestone', 'session', 'occasion', 'commitment'];

/* 每種類型的狀態選項（#22）。v 是寫進資料的值；任務與里程碑照現行狀態。 */
const OP_TASK_ST = [
  { v: 'Todo', label: '待辦', tone: 'muted' },
  { v: 'Doing', label: '進行中', tone: 'pri' },
  { v: 'Review', label: '審核中', tone: 'warn' },
  { v: 'Done', label: '完成', tone: 'ok' }
];
const OP_MS_ST = [
  { v: 'open', label: '進行中', tone: 'pri' },
  { v: 'done', label: '已達成', tone: 'ok' }
];
const OM_SESS_ST = [
  { v: 'planned', label: '待跑', tone: 'muted' },
  { v: 'done', label: '已跑', tone: 'ok' },
  { v: 'skip', label: '跳過', tone: 'muted' },
  { v: 'moved', label: '改期', tone: 'muted', hint: '選日期' }
];
const OM_OCC_ST = [
  { v: 'future', label: '未到', tone: 'muted' },
  { v: 'review', label: '待回顧', tone: 'warn' },
  { v: 'done', label: '已完成', tone: 'ok' }
];
const OM_CMT_ST = [
  { v: '履行中', label: '履行中', tone: 'pri' },
  { v: '落後', label: '落後', tone: 'warn' },
  { v: '已完成', label: '已完成', tone: 'ok' }
];
const OM_ST_OPTS = { task: OP_TASK_ST, milestone: OP_MS_ST, session: OM_SESS_ST, occasion: OM_OCC_ST, commitment: OM_CMT_ST };

/* ---------- 狀態（畫面狀態，不進 DB） ---------- */
S.omSel = '';
S.omOpen = false;
S.omQ = '';
S.omSt = 'open';
S.omType = '';
S.omProj = '';
S.omWho = '';
S.omDate = 'from';
S.omScope = '';
S.omNode = 'all';
S.omPick = {};
/** 剛改過狀態的列先留在畫面上（例如在「未完成」裡標了已完成），換篩選才收掉，免得一點就消失。 */
S.omKeep = {};

const omAdd = (d, n) => spineAddDays(d, n);
const omMonthFirst = () => S.opMonth + '-01';
const omMonthLast = () => omAdd(omAdd(S.opMonth + '-01', 32).slice(0, 7) + '-01', -1);
const omMonday = d => omAdd(d, -((new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7));
const omIso = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
const omDays = d => Math.max(1, Math.round((Date.parse(TODAY) - Date.parse(d)) / 86400000));
const omMd = d => (omIso(d) ? Number(d.slice(5, 7)) + '/' + d.slice(8, 10) : '');
const omStLabel = (kind, v) => ((OM_ST_OPTS[kind] || []).find(o => o.v === v) || {}).label || v;

/* ------------------------------------------------------------------ */
/* 列                                                                  */
/* ------------------------------------------------------------------ */

/** 節奏一個規則一列：顯示「該處理的那一次」——本月還沒收尾的最早一次，否則下一次，否則最後一次。 */
function omRhythmFocus(r) {
  const from = omAdd(TODAY, -62) < omMonthFirst() ? omAdd(TODAY, -62) : omMonthFirst();
  const list = spine(from, omAdd(TODAY, 120), { refTypes: ['session'] }).filter(i => String(i.refId).split('|')[0] === r.id);
  const open = list.find(i => i.date >= omMonthFirst() && i.date < TODAY && (i.state === 'missed' || i.state === 'late'));
  return open || list.find(i => i.date >= TODAY) || list[list.length - 1] || null;
}

function omRows() {
  const rows = [];
  (DB.issues || []).forEach(t =>
    rows.push({
      key: 'tk:' + t.id,
      kind: 'task',
      id: t.id,
      title: t.t,
      sub: [(P(t.p) || {}).t, t.size].filter(Boolean).join(' · '),
      date: t.due || t.done || '',
      who: t.owner ? [t.owner] : [],
      projectId: t.p || '',
      parent: t.id
    })
  );
  (DB.milestones || []).forEach(m => {
    const p = P(m.projectId) || {};
    rows.push({
      key: 'ms:' + m.id,
      kind: 'milestone',
      id: m.id,
      title: m.title,
      star: true,
      sub: [p.t, m.derivedFrom ? '契約推導' : !m.dueOn ? '由交付項轉入' : m.accept].filter(Boolean).join(' · '),
      date: m.dueOn || '',
      // 里程碑負責人（第 42 輪 Owner #63）：自己的欄位，沒填沿用專案帶領人（「我的」也照這個）。
      who: m.owner ? [m.owner] : p.owner ? [p.owner] : [],
      projectId: m.projectId || '',
      derivedFrom: m.derivedFrom || '',
      remind: m.remind || '',
      parent: m.id
    });
  });
  (DB.rhythms || [])
    .filter(r => r.active !== false)
    .forEach(r => {
      const occ = omRhythmFocus(r);
      rows.push({
        key: 'rh:' + r.id,
        kind: 'session',
        id: r.id,
        occ,
        title: r.title,
        sub: [(P(r.projectId) || {}).t, r.scope === 'personal' ? '個人' : '公司', r.kind === 'admin' ? '行政週期' : '', typeof opRuleText === 'function' ? opRuleText(r) : ''].filter(Boolean).join(' · '),
        date: occ ? occ.date : '',
        who: (r.ownerIds || []).slice(),
        // 掛到專案（P-07）：節奏也可以屬於某個專案
        projectId: r.projectId || '',
        scope: r.scope || 'company',
        derivedFrom: r.derivedFrom || '',
        remind: r.remind || '',
        parent: r.id
      });
    });
  (DB.occasions || []).forEach(o =>
    rows.push({
      key: 'oc:' + o.id,
      kind: 'occasion',
      id: o.id,
      title: o.title,
      star: !!o.star,
      sub: [(P(o.projectId) || {}).t, o.cat].filter(Boolean).join(' · '),
      date: o.onDate || '',
      who: (o.actorIds || []).slice(),
      projectId: o.projectId || '',
      derivedFrom: o.derivedFrom || '',
      remind: o.remind || '',
      parent: o.id
    })
  );
  (DB.commitments || []).forEach(c => {
    const doc = (DB.docs || []).find(d => d.id === c.doc);
    const cl = doc && (doc.clauses || []).find(x => x.id === c.clause);
    rows.push({
      key: 'cm:' + c.id,
      kind: 'commitment',
      id: c.id,
      title: c.id + ' ' + c.t,
      sub: [(P(c.projectId) || {}).t, c.dir, cl ? cl.ref : ''].filter(Boolean).join(' · '),
      date: omIso(c.due) ? c.due : '',
      cadence: omIso(c.due) ? '' : c.due || '',
      who: c.owner ? [c.owner] : [],
      projectId: c.projectId || '',
      parent: c.id
    });
  });
  rows.forEach(r => (r.st = omStatus(r)));
  return rows;
}

/** 這一列的狀態：label／tone 給畫面，v 是目前值，done／late／wrap 給篩選與左樹。 */
function omStatus(r) {
  if (r.kind === 'task') {
    const t = ISS(r.id) || {};
    const o = OP_TASK_ST.find(x => x.v === t.st) || OP_TASK_ST[0];
    const done = t.st === 'Done';
    const late = !done && omIso(t.due) && t.due < TODAY;
    // 逾期改成進行中／審核中之後仍要看得出來（第 1 輪帶過來的）：逾期與實際狀態一起寫。
    return late
      ? { v: o.v, label: '逾期 ' + omDays(t.due) + ' 天 · ' + o.label, tone: 'danger', done, late: true, wrap: true }
      : { v: o.v, label: o.label, tone: o.tone, done, late: false, wrap: false };
  }
  if (r.kind === 'milestone') {
    const m = MS(r.id) || {};
    const done = m.state === 'done';
    if (done) return { v: 'done', label: '已達成', tone: 'ok', done, late: false, wrap: false };
    if (!m.dueOn) return { v: 'open', label: '日期待補', tone: 'muted', done, late: false, wrap: false };
    const late = m.dueOn < TODAY;
    return late
      ? { v: 'open', label: '逾期 ' + omDays(m.dueOn) + ' 天 · 進行中', tone: 'danger', done, late: true, wrap: true }
      : { v: 'open', label: '進行中', tone: 'pri', done, late: false, wrap: false };
  }
  if (r.kind === 'session') {
    const occ = r.occ;
    if (!occ) return { v: 'planned', label: '待跑', tone: 'muted', done: false, late: false, wrap: false };
    const [rid, date] = String(occ.refId).split('|');
    const s = SESS(rid, date);
    if (s && s.state === 'moved') return { v: 'moved', label: '改期 → ' + omMd(s.movedTo), tone: 'muted', done: false, late: occ.state === 'missed' || occ.state === 'late', wrap: false };
    if (s && s.state === 'done') return { v: 'done', label: '已跑', tone: 'ok', done: true, late: false, wrap: false };
    if (s && s.state === 'skip') return { v: 'skip', label: '跳過', tone: 'muted', done: true, late: false, wrap: false };
    if (occ.state === 'missed') return { v: 'planned', label: '沒跑', tone: 'danger', done: false, late: true, wrap: true };
    if (occ.state === 'late') return { v: 'planned', label: '逾期 ' + omDays(occ.date) + ' 天', tone: 'danger', done: false, late: true, wrap: true };
    return { v: 'planned', label: '待跑', tone: 'muted', done: false, late: false, wrap: false };
  }
  if (r.kind === 'occasion') {
    const o = OCC(r.id) || {};
    if (o.recap) return { v: 'done', label: '已完成', tone: 'ok', done: true, late: false, wrap: false };
    if ((o.onDate || '') > TODAY) return { v: 'future', label: '未到', tone: 'muted', done: false, late: false, wrap: false };
    return { v: 'review', label: '待回顧', tone: 'warn', done: false, late: false, wrap: true };
  }
  const c = CMT(r.id) || { logs: [] };
  const cs = commitStatus(c);
  if (cs === '已完成') return { v: '已完成', label: '已完成', tone: 'ok', done: true, late: false, wrap: false };
  if (cs === '落後') return { v: '落後', label: '落後', tone: 'warn', done: false, late: true, wrap: true };
  if (cs === '待回顧') return { v: '履行中', label: '待回顧', tone: 'warn', done: false, late: false, wrap: true };
  return { v: '履行中', label: '履行中', tone: 'pri', done: false, late: false, wrap: false };
}

/* ------------------------------------------------------------------ */
/* 權限（與伺服器同一套，見檔頭）                                        */
/* ------------------------------------------------------------------ */
function omCanTask(t) {
  return typeof pmCanWriteIssue === 'function' ? pmCanWriteIssue(t) : progressable(t);
}
function omCanOccasion(o) {
  if (!o) return false;
  // 安全線 H2：掛在專案上的會議只有負責人、與會者本人或專案帶領人能改（伺服器 applyOccasion、畫面 pmtCanMeeting 同一條）
  if (o.projectId && !isOwner()) return (o.actorIds || []).includes(DB.me) || (typeof pmCanEditProject === 'function' && pmCanEditProject(P(o.projectId)));
  return isOwner() || !o.author || o.author === DB.me || (o.actorIds || []).includes(DB.me);
}
function omCanRhythmOwner(r) {
  return !!r && (isOwner() || (r.ownerIds || []).includes(DB.me));
}
function omCanCommit(c) {
  return !!c && (isOwner() || c.owner === DB.me);
}
/** 這一列的狀態能不能改。 */
function omCanStatus(r) {
  if (r.kind === 'task') return omCanTask(ISS(r.id));
  if (r.kind === 'milestone') return !!MS(r.id); // #18：誰都能按；推導的也能標（只標狀態）
  if (r.kind === 'session') return !!r.occ && !!RH(r.id);
  if (r.kind === 'occasion') return omCanOccasion(OCC(r.id));
  return omCanCommit(CMT(r.id));
}
/** 負責能不能改：里程碑沒有自己的負責人。 */
function omCanOwner(r) {
  if (r.kind === 'task') return omCanTask(ISS(r.id));
  if (r.kind === 'occasion') return omCanOccasion(OCC(r.id));
  if (r.kind === 'session') return omCanRhythmOwner(RH(r.id));
  if (r.kind === 'commitment') return omCanCommit(CMT(r.id));
  return false;
}
/** 日期能不能改：推導列不能改內容（SSOT-10）；節奏與承諾的日期由規則決定。 */
function omCanDate(r) {
  if (r.kind === 'task') return omCanTask(ISS(r.id));
  // 第 42 輪安全複驗：只能檢視的成員不能改里程碑日期（伺服器 applyMilestone 同一條）
  if (r.kind === 'milestone') return !!MS(r.id) && !MS(r.id).derivedFrom && (isOwner() || polishJoins(MS(r.id).projectId));
  if (r.kind === 'occasion') return omCanOccasion(OCC(r.id)) && !OCC(r.id).derivedFrom;
  return false;
}

/* ------------------------------------------------------------------ */
/* 寫入：只改記憶體＋推變更紀錄；呼叫端包 commit()                        */
/* ------------------------------------------------------------------ */
function omChangeNote(r, text, reason) {
  // 變更紀錄以 kind:'change' 標記（伺服器存進留言 meta），不靠文字開頭辨認。
  ssotNotePush(r.parent, text + (reason ? '。原因：' + reason : ''), { kind: 'change' });
}

/** 寫之前要擋的（回傳說明）：里程碑改回進行中要寫原因（O-07）。 */
function omStatusBlock(r, v, reason) {
  if (r.kind === 'milestone' && (MS(r.id) || {}).state === 'done' && v === 'open' && !reason) return '已達成改回進行中要寫原因';
  if (r.kind === 'occasion' && v === 'future' && ((OCC(r.id) || {}).onDate || '') <= TODAY) return '這個活動已經到了，不能改回未到';
  // 活動的狀態由「有沒有回顧」推導：已經寫了回顧就不能從這裡改回待回顧（那會清掉回顧），請到完整表單改回顧。
  if (r.kind === 'occasion' && v !== 'done' && (OCC(r.id) || {}).recap) return '這個活動已經有回顧，要改請到完整表單';
  // 節奏的這一次已有紀錄（可能有質性紀錄、錄音檔名）：改成待跑等於刪紀錄，不從狀態做。
  if (r.kind === 'session' && v === 'planned' && r.occ && SESS(...String(r.occ.refId).split('|'))) return '這一次已經有紀錄，要撤銷請到節奏表單';
  return '';
}

/** 改狀態（不 commit）。回傳一句變更說明；沒變就回傳空字串。 */
function omApplyStatus(r, v, reason) {
  const before = r.st || omStatus(r);
  if (r.kind === 'task') {
    const t = ISS(r.id);
    if (!t || t.st === v) return '';
    const from = omStLabel('task', t.st);
    t.st = v;
    if (v !== 'Todo' && !t.started) t.started = TODAY;
    t.done = v === 'Done' ? t.done || TODAY : '';
    omChangeNote(r, `狀態「${from}」→「${omStLabel('task', v)}」`, reason);
    return '任務 ' + t.t + ' → ' + omStLabel('task', v);
  }
  if (r.kind === 'milestone') {
    const m = MS(r.id);
    const cur = m && m.state === 'done' ? 'done' : 'open';
    if (!m || cur === v) return '';
    m.state = v;
    omChangeNote(r, `狀態「${omStLabel('milestone', cur)}」→「${omStLabel('milestone', v)}」`, reason);
    return '里程碑 ' + m.title + ' → ' + omStLabel('milestone', v);
  }
  if (r.kind === 'session') {
    const [rid, date] = String(r.occ.refId).split('|');
    const s = SESS(rid, date);
    // 待跑＝沒有紀錄：狀態從來不刪紀錄（omStatusBlock 先擋下有紀錄的情況）。
    if (v === 'planned') return '';
    if (s && s.state === v) return '';
    // 只改狀態欄：質性紀錄、錄音檔名原樣保留。
    if (s) Object.assign(s, { state: v, movedTo: '', author: DB.me });
    else DB.sessions.push({ id: nid('SE'), note: '', audio: '', rhythmId: rid, occurrenceDate: date, state: v, movedTo: '', author: DB.me });
    omChangeNote(r, `${omMd(date)} 這一次「${before.label}」→「${omStLabel('session', v)}」`, reason);
    return '節奏 ' + r.title + ' ' + omMd(date) + ' → ' + omStLabel('session', v);
  }
  if (r.kind === 'occasion') {
    const o = OCC(r.id);
    // 只有「已完成」會寫資料（補一句回顧）；未到／待回顧由日期與回顧推導，從來不清掉回顧。
    if (!o || before.v === v || v !== 'done' || o.recap) return '';
    o.recap = reason || '已完成（從總表標記）';
    omChangeNote(r, `狀態「${before.label}」→「${omStLabel('occasion', v)}」`);
    return '活動 ' + o.title + ' → ' + omStLabel('occasion', v);
  }
  const c = CMT(r.id);
  if (!c || before.label === v) return '';
  if (v === '已完成') c.st = '已完成';
  else {
    // 履行中／落後＝補一筆履行紀錄（跟「補 log」同一種資料），狀態由紀錄重算。
    c.st = '履行中';
    c.logs.unshift({ d: TODAY, t: reason || (v === '落後' ? '標記未履行' : '標記已履行'), src: '手動 · 總表 · ' + person(DB.me), ok: v !== '落後', author: DB.me, at: nowts() });
    c.st = commitStatus(c);
  }
  omChangeNote(r, `記一筆「${v === '落後' ? '未履行' : v === '已完成' ? '已完成' : '已履行'}」，狀態「${before.label}」→「${commitStatus(c)}」`, v === '已完成' ? reason : '');
  return '承諾 ' + c.t + ' → ' + v;
}

function omApplyOwner(r, who) {
  const nm = who ? person(who) : '未指派';
  if (r.kind === 'task') {
    const t = ISS(r.id);
    if (!t || (t.owner || '') === who) return '';
    t.owner = who;
  } else if (r.kind === 'occasion') {
    const o = OCC(r.id);
    if (!o || JSON.stringify(o.actorIds || []) === JSON.stringify(who ? [who] : [])) return '';
    o.actorIds = who ? [who] : [];
  } else if (r.kind === 'session') {
    const x = RH(r.id);
    if (!x || JSON.stringify(x.ownerIds || []) === JSON.stringify(who ? [who] : [])) return '';
    x.ownerIds = who ? [who] : [];
  } else if (r.kind === 'commitment') {
    const c = CMT(r.id);
    if (!c || c.owner === who || !who) return '';
    c.owner = who;
  } else return '';
  omChangeNote(r, '負責改為 ' + nm);
  return r.title + ' 負責 → ' + nm;
}

function omApplyDate(r, next) {
  if (!omIso(next)) return '';
  let before = '';
  if (r.kind === 'task') {
    const t = ISS(r.id);
    if (!t || t.due === next) return '';
    before = t.due;
    t.due = next;
  } else if (r.kind === 'milestone') {
    const m = MS(r.id);
    if (!m || m.dueOn === next) return '';
    before = m.dueOn;
    m.dueOn = next;
  } else if (r.kind === 'occasion') {
    const o = OCC(r.id);
    if (!o || o.onDate === next) return '';
    before = o.onDate;
    const len = o.endOn && o.endOn > o.onDate ? Math.round((Date.parse(o.endOn) - Date.parse(o.onDate)) / 86400000) : 0;
    o.onDate = next;
    o.endOn = len ? omAdd(next, len) : next;
  } else return '';
  omChangeNote(r, '日期 ' + (before ? omMd(before) : '待補') + ' → ' + omMd(next));
  return r.title + ' 日期 → ' + omMd(next);
}

const OM_ENT = { task: 'Issue 狀態', milestone: '里程碑', session: '節奏紀錄', occasion: '活動', commitment: '承諾紀錄' };

/** 單一列改狀態（狀態浮層、檢查器）。 */
function omSetStatus(r, v, reason) {
  if (!omCanStatus(r)) return deny();
  if (r.kind === 'session' && v === 'moved') {
    const [rid, date] = String(r.occ.refId).split('|');
    return formSession(rid, date);
  }
  const block = omStatusBlock(r, v, reason);
  if (block) return toast(esc(block));
  const label = r.title + ' → ' + omStLabel(r.kind, v);
  let changed = '';
  S.omKeep[r.key] = true;
  // 狀態沒變但寫了原因：只留一則備註。
  const cur = (r.st || omStatus(r)).v;
  if (cur === v && r.kind !== 'commitment') {
    if (reason) ssotAddNote(r.parent, reason);
    return render();
  }
  commit('update', OM_ENT[r.kind], label, () => {
    changed = omApplyStatus(r, v, reason);
    return changed ? [esc(changed)] : [];
  });
  render();
}

function omStatusPop(r) {
  if (!omCanStatus(r)) return null;
  if (r.kind === 'task') {
    const t = ISS(r.id);
    // 審核任務的狀態是送審／通過／退回，沿用專案模組那一套浮層（照現行狀態）。
    if (t && typeof pmIsReview === 'function' && pmIsReview(t) && typeof pmStatusOpen === 'function') return { open: el => pmStatusOpen(el, 'review', t.id) };
  }
  if (r.kind === 'occasion' && (OCC(r.id) || {}).recap) return null; // 已有回顧：狀態就是已完成，改回顧到完整表單
  const hasSess = r.kind === 'session' && r.occ && !!SESS(...String(r.occ.refId).split('|'));
  const opts = OM_ST_OPTS[r.kind].filter(
    o =>
      !(r.kind === 'occasion' && o.v === 'future' && (r.date || '') <= TODAY) &&
      !(r.kind === 'occasion' && o.v === 'review' && (r.date || '') > TODAY) &&
      !(hasSess && o.v === 'planned')
  );
  const st = r.st || omStatus(r);
  return {
    title: '改狀態 · ' + OM_KINDS[r.kind].nm + (r.kind === 'session' && r.occ ? ' · ' + omMd(r.occ.date) + ' 這一次' : ''),
    options: opts,
    current: r.kind === 'commitment' ? st.label : st.v,
    reasonField: true,
    onPick: (v, reason) => omSetStatus(r, v, reason)
  };
}

/* ------------------------------------------------------------------ */
/* 篩選                                                                */
/* ------------------------------------------------------------------ */
const OM_ST_FILTERS = [
  ['', '全部', () => true],
  ['open', '未完成', r => !r.st.done],
  ['late', '逾期', r => r.st.late],
  ['wrap', '待收尾', r => r.st.wrap],
  ['done', '已完成', r => r.st.done]
];
const OM_DATE_FILTERS = [
  ['', '全部', () => true],
  ['from', '本月起', r => !r.date || r.date >= omMonthFirst() || r.st.wrap],
  ['month', '本月', r => !!r.date && r.date >= omMonthFirst() && r.date <= omMonthLast()],
  ['week', '本週', r => !!r.date && r.date >= omMonday(TODAY) && r.date <= omAdd(omMonday(TODAY), 6)],
  ['today', '今天', r => r.date === TODAY || (r.st.wrap && !r.st.done)],
  ['none', '日期待補', r => !r.date && r.kind !== 'commitment' && r.kind !== 'session']
];
const omStTest = k => (OM_ST_FILTERS.find(x => x[0] === k) || OM_ST_FILTERS[0])[2];
const omDateTest = k => (OM_DATE_FILTERS.find(x => x[0] === k) || OM_DATE_FILTERS[0])[2];

function omQueryTest(r) {
  const q = (S.omQ || '').trim().toLowerCase();
  return !q || (r.title + ' ' + (r.sub || '') + ' ' + r.id).toLowerCase().includes(q);
}
function omFilter(rows, f) {
  const x = f || {};
  const st = omStTest(x.st != null ? x.st : S.omSt);
  const dt = omDateTest(x.date != null ? x.date : S.omDate);
  const type = x.type != null ? x.type : S.omType;
  const proj = x.proj != null ? x.proj : S.omProj;
  const who = x.who != null ? x.who : S.omWho;
  const scope = x.scope != null ? x.scope : S.omScope;
  const keep = x.st == null ? S.omKeep || {} : {};
  return rows.filter(
    r =>
      (st(r) || !!keep[r.key]) &&
      dt(r) &&
      (!type || r.kind === type) &&
      (!proj || r.projectId === proj) &&
      (!who || r.who.includes(who)) &&
      (!scope || r.kind !== 'session' || r.scope === scope) &&
      (x.q === false || omQueryTest(r))
  );
}

/* 左樹：存好的篩選。點了就換成那一組（其他篩選清掉），並回到總表。 */
const OM_NODES = {
  all: { label: '總表', f: () => ({ st: 'open', date: 'from' }) },
  today: { label: '今天', f: () => ({ st: 'open', date: 'today' }) },
  mine: { label: '我的', f: () => ({ st: 'open', date: '', who: DB.me }) },
  wrap: { label: '待收尾', f: () => ({ st: 'wrap', date: '' }) },
  nodate: { label: '日期待補', f: () => ({ st: 'open', date: 'none' }) }
};
OM_KIND_ORDER.forEach(k => (OM_NODES['k:' + k] = { label: OM_KINDS[k].nm, f: () => ({ st: '', date: '', type: k }) }));

function omNode(key) {
  const n = OM_NODES[key];
  if (!n) return;
  S.omNodeNav = key;
  const f = { st: '', date: '', type: '', proj: '', who: '', scope: '', ...n.f() };
  S.omSt = f.st;
  S.omDate = f.date;
  S.omType = f.type;
  S.omProj = f.proj;
  S.omWho = f.who;
  S.omScope = f.scope;
  S.omQ = '';
  S.omNode = key;
  S.omPick = {};
  S.omKeep = {};
  // 今天（O-03）：右側先看「實況」（第 23 輪的面板），檢查器等點了列才開
  if (key === 'today') S.omOpen = false;
  if (S.wb !== 'operating' || S.tab !== 0) return nav('operating', 0);
  render();
}
/** 手動改了篩選：左樹不再亮「存好的篩選」。 */
function omSetFilter(k, v) {
  S[k] = v;
  S.omNode = '';
  S.omPick = {};
  S.omKeep = {};
  render();
}

/* ------------------------------------------------------------------ */
/* 左樹                                                                */
/* ------------------------------------------------------------------ */
function omTree(viewTab) {
  const rows = omRows();
  const n = key => omFilter(rows, { st: '', date: '', type: '', proj: '', who: '', scope: '', q: false, ...OM_NODES[key].f() }).length;
  const onMaster = S.wb === 'operating' && S.tab === 0;
  // 日曆／甘特／節奏是總表的看法（O-04～O-06）：左樹亮「總表」，麵包屑是「營運 › 總表 › 日曆」。
  const onView = S.wb === 'operating' && S.tab >= 2;
  const lit = key => (onMaster && S.omNode === key) || (onView && key === 'all');
  const item = (key, count, warn) => `<button type="button" class="om-ti${lit(key) ? ' on' : ''}" data-om-node="${esc(key)}" ${bind('click', () => omNode(key))}><span>${esc(
    OM_NODES[key].label
  )}</span><em class="${warn && count ? 'warn' : ''}">${warn && count ? '!' : ''}${count}</em></button>`;
  const guest = (label, wb, tab) => `<button type="button" class="om-ti${S.wb === wb && S.tab === tab ? ' on' : ''}" ${bind('click', () => nav(wb, tab))}><span>${esc(label)}</span></button>`;
  return `<nav class="om-tree" aria-label="營運">
    <div class="om-th">營運</div>
    ${item('all', rows.length)}${item('today', n('today'))}${item('mine', n('mine'))}${item('wrap', n('wrap'), true)}${item('nodate', n('nodate'))}
    <div class="om-th">類型</div>
    <div class="om-sub">${OM_KIND_ORDER.map(k => item('k:' + k, rows.filter(r => r.kind === k).length)).join('')}</div>
    <div class="om-th">人與時間</div>
    ${typeof oplTreeNodes === 'function' ? oplTreeNodes() : guest('配置', 'capacity', 0) + guest('出勤', 'capacity', 3)}
    ${omCrumbNodes()}
  </nav>`;
}

/* ------------------------------------------------------------------ */
/* 總表                                                                */
/* ------------------------------------------------------------------ */
const omPick = {
  has: k => !!S.omPick[k],
  toggle: (k, on) => {
    if (on) S.omPick[k] = true;
    else delete S.omPick[k];
    render();
  },
  all: (keys, on) => {
    S.omPick = {};
    if (on) keys.forEach(k => (S.omPick[k] = true));
    render();
  }
};

const OM_COLS = [
  { k: 'title', label: '項目', type: 'text', get: r => (r.star ? '★ ' : '') + r.title, sub: r => [r.sub, r.remind ? '提醒 ' + r.remind : ''].filter(Boolean).join(' · '), lock: r => r.derivedFrom || '' },
  { k: 'kind', label: '類型', type: 'icon', w: '82px', opt: true, get: r => ({ ic: OM_KINDS[r.kind].ic, label: OM_KINDS[r.kind].nm }) },
  { k: 'who', label: '負責', type: 'person', w: '104px', get: r => r.who },
  { k: 'st', label: '狀態', type: 'status', w: '150px', get: r => r.st, pop: r => omStatusPop(r) },
  { k: 'date', label: '日期', type: 'date', w: '64px', get: r => r.date || r.cadence || '', tone: r => (r.st.late ? 'danger' : '') },
  // 最新備註（O-01 ③／O-01-b）：hover／focus 開浮層（原文、來源、開來源、套用），見 operating-views.source.js 的 omNoteCell。
  { k: 'note', label: '最新備註', type: 'html', opt: true, get: r => omNoteCell(r) }
];
/** 檢查器開著時（O-02）：表格收成重點欄，類型與最新備註收起，留下備註數。 */
const OM_NOTE_COUNT = { k: 'notec', label: '備註', type: 'html', w: '56px', get: r => omNoteCount(r) };

function omMasterView() {
  const rows = omRows();
  const today = S.omNode === 'today';
  const shown = today ? omTodayRows(rows) : omFilter(rows);
  const picked = rows.filter(r => S.omPick[r.key]);
  const sel = shown.find(r => r.key === S.omSel) || (S.omOpen ? rows.find(r => r.key === S.omSel) : null);
  const open = !picked.length && !!(S.omOpen && sel);
  const people = Object.keys(DB.people || {});
  const drops = [
    {
      label: '狀態',
      value: S.omSt,
      valueLabel: (OM_ST_FILTERS.find(x => x[0] === S.omSt) || [])[1],
      options: OM_ST_FILTERS.slice(1).map(([v, label]) => ({ v, label, hint: String(omFilter(rows, { st: v }).length) })),
      onPick: v => omSetFilter('omSt', v)
    },
    {
      label: '類型',
      value: S.omType,
      valueLabel: (OM_KINDS[S.omType] || {}).nm,
      options: OM_KIND_ORDER.map(k => ({ v: k, label: OM_KINDS[k].nm, hint: String(rows.filter(r => r.kind === k).length) })),
      onPick: v => omSetFilter('omType', v)
    },
    {
      label: '專案',
      value: S.omProj,
      valueLabel: (P(S.omProj) || {}).t,
      options: (DB.projects || []).map(p => ({ v: p.id, label: p.t })),
      onPick: v => omSetFilter('omProj', v)
    },
    {
      label: '負責',
      value: S.omWho,
      valueLabel: S.omWho ? person(S.omWho) : '',
      options: people.map(k => ({ v: k, label: person(k) })),
      onPick: v => omSetFilter('omWho', v)
    },
    {
      label: '日期',
      value: S.omDate,
      valueLabel: (OM_DATE_FILTERS.find(x => x[0] === S.omDate) || [])[1],
      options: OM_DATE_FILTERS.slice(1).map(([v, label]) => ({ v, label })),
      onPick: v => omSetFilter('omDate', v)
    },
    // 節奏的「歸屬」（公司／個人）：原本左軌道的切換，類型＝節奏時才出現。
    ...(S.omType === 'session'
      ? [
          {
            label: '歸屬',
            value: S.omScope,
            valueLabel: S.omScope === 'personal' ? '個人' : S.omScope ? '公司' : '',
            options: [
              { v: 'company', label: '公司' },
              { v: 'personal', label: '個人' }
            ],
            onPick: v => omSetFilter('omScope', v)
          }
        ]
      : [])
  ].map(d => ({ ...d, options: [{ v: '', label: '全部' }, ...d.options] }));
  const filters = ssotFilters({
    id: 'opMaster',
    drops: today ? omTodayDrops(rows) : drops,
    search: {
      value: S.omQ,
      placeholder: '搜尋',
      onInput: v => {
        S.omQ = v;
        S.omPick = {};
        render();
      }
    }
  });
  // 檢查器開著才收成重點欄（O-02）；勾選多列時欄位不變、右側換成批次面板（O-01-b）。
  // 今天的「實況（訪談＋日誌）」欄與右側「實況」分頁由第 23 輪（status-interview.source.js）掛上：它包住這個函式，
  // 負責人的今天把「最新備註」欄換成實況欄，右側沒有檢查器時放實況面板。這裡不另外畫一份（同一欄、同一分頁只出現一次）。
  const baseCols = OM_COLS;
  const table = ssotTable({
    id: 'opMaster',
    label: today ? '營運總表 · 今天' : '營運總表',
    cols: open ? baseCols.filter(c => !c.opt).concat(today ? [] : [OM_NOTE_COUNT]) : baseCols,
    rows: shown,
    groups: today ? omTodayGroups(shown) : null,
    selected: S.omSel,
    compact: open,
    pick: omPick,
    empty: '沒有符合篩選的項目',
    onRow: (r, how) => {
      S.omSel = r.key;
      if (how && how.open) S.omOpen = true;
      render();
    }
  });
  const ym = S.opMonth.replace('-', ' 年 ') + ' 月';
  // 第 36 輪（O-12）：快速新增的右側草稿（operating-desk.source.js 的 omSideExtra）優先於檢查器
  const side = picked.length ? omBatch(picked) : (typeof omSideExtra === 'function' && omSideExtra()) || (open ? omInspector(sel) : '');
  const cap = today
    ? omTodayCaption()
    : S.omNode && S.omNode.startsWith('k:')
      ? `總表 · 類型＝${OM_KINDS[S.omNode.slice(2)].nm} · ${shown.length} 項`
      : `${ym} · ${rows.length} 項${shown.length !== rows.length ? '，篩選後 ' + shown.length + ' 項' : ''}`;
  return `<div class="ssot-split${side ? ' open' : ''}"><div class="ssot-main">
      <div class="om-head"><div><div class="ssot-cap">${esc(cap)}</div><h3 class="om-title">${esc(
        S.omNode && OM_NODES[S.omNode] && S.omNode !== 'all' ? OM_NODES[S.omNode].label : '總表'
      )}</h3></div><button class="btn pri sm" type="button" data-om-new ${bind('click', () => (typeof omQaOpen === 'function' ? omQaOpen() : opNew()))}>${svg('plus', 13)} 新增</button></div>
      ${filters}${table}${today ? omTodayNext(rows, shown) : ''}
      <div class="ssot-hint">${open ? '檢查器開著時，表格自動收成重點欄；關掉就回到完整欄位' : '勾選多列可一次改狀態、負責或日期 · J／K 上下一列 · X 勾選 · Enter 開檢查器'}</div>
    </div>${side}</div>`;
}

/* ------------------------------------------------------------------ */
/* 檢查器（O-02）                                                      */
/* ------------------------------------------------------------------ */
function omInlineDate(r, value) {
  if (!omCanDate(r)) return esc(value ? value + '（' + '週' + '日一二三四五六'[new Date(value + 'T00:00:00Z').getUTCDay()] + '）' : '—');
  return `<input type="date" class="om-in" aria-label="日期" value="${esc(value || '')}" ${bind('change', (event, element) => {
    const v = element.value;
    if (!omIso(v)) return;
    commit('update', OM_ENT[r.kind] === 'Issue 狀態' ? 'Issue' : OM_ENT[r.kind], r.title + ' 日期 → ' + v, () => {
      const x = omApplyDate(r, v);
      return x ? [esc(x)] : [];
    });
  })}>`;
}
function omInlineOwner(r, cur) {
  const list = Object.keys(DB.people || {});
  if (!omCanOwner(r)) return ssotCell({ type: 'person', get: () => r.who }, r, 'opMaster');
  return `<select class="om-in" aria-label="負責" ${bind('change', (event, element) => {
    const v = element.value;
    commit('update', r.kind === 'task' ? 'Issue' : OM_ENT[r.kind], r.title + ' 負責 → ' + (v ? person(v) : '未指派'), () => {
      const x = omApplyOwner(r, v);
      return x ? [esc(x)] : [];
    });
  })}>${r.kind === 'task' ? `<option value="" ${cur ? '' : 'selected'}>未指派</option>` : ''}${list
    .map(k => `<option value="${esc(k)}" ${k === cur ? 'selected' : ''}>${esc(person(k))}</option>`)
    .join('')}</select>`;
}
function omInlineText(r, label, value, apply) {
  return `<input type="text" class="om-in" maxlength="200" aria-label="${esc(label)}" value="${esc(value || '')}" placeholder="—" ${bind('change', (event, element) => {
    const v = element.value.trim();
    if (v === (value || '')) return;
    commit('update', 'Issue', r.title + ' ' + label, () => {
      apply(v);
      omChangeNote(r, label + (v ? '改為「' + v + '」' : '清空'));
      return [esc(label + ' 已更新')];
    });
  })}>`;
}

/** AI 建議的「套用」：AI 備註帶 suggest（伺服器的 AI 流程寫入），人按了才改資料。 */
function omApplySuggestion(r, ai) {
  const s = ai && ai.suggest;
  if (!s || typeof s !== 'object') return;
  const value = String(s.value || '');
  const ok =
    (s.field === 'due' && omCanDate(r) && omIso(value)) ||
    (s.field === 'st' && omCanStatus(r) && (OM_ST_OPTS[r.kind] || []).some(o => o.v === value) && !omStatusBlock(r, value, 'AI 建議')) ||
    (s.field === 'owner' && omCanOwner(r) && !!DB.people[value]);
  if (!ok) return toast('這則建議你改不了，或已經不適用');
  commit('update', OM_ENT[r.kind], r.title + ' · 套用 AI 建議', () => {
    const x = s.field === 'due' ? omApplyDate(r, value) : s.field === 'st' ? omApplyStatus(r, value, '採用 AI 建議') : omApplyOwner(r, value);
    return x ? [esc(x)] : [];
  });
}

function omInspector(r) {
  const k = OM_KINDS[r.kind];
  const proj = r.projectId ? (P(r.projectId) || {}).t || '' : '';
  const kv = (label, html) => (html ? `<dt>${esc(label)}</dt><dd>${html}</dd>` : '');
  const st = ssotCell({ type: 'status', get: () => r.st, pop: () => omStatusPop(r) }, r, 'opMaster');
  let fields = '';
  let full = '';
  if (r.kind === 'task') {
    const t = ISS(r.id) || {};
    const ms = t.msId ? MS(t.msId) : null;
    const can = omCanTask(t);
    fields =
      kv('狀態', st) +
      kv('專案', esc(proj || '—')) +
      kv('負責', omInlineOwner(r, t.owner || '')) +
      kv('到期', omInlineDate(r, t.due || '')) +
      // O-01 檢查器：大小旁邊寫同尺寸的 P85 天數（流量資料有才寫）
      kv('大小', esc([t.size, (() => { try { const x = t.size && typeof sle === 'function' ? sle(t.size) : null; return x && x.n && x.p85 ? '同尺寸 P85 ' + x.p85 + ' 天' : ''; } catch { return ''; } })(), t.pri ? '優先 ' + t.pri : ''].filter(Boolean).join(' · ')) || '—') +
      kv('卡點', can ? omInlineText(r, '卡點', t.blocker, v => (t.blocker = v)) : esc(t.blocker || '—')) +
      kv('里程碑', ms ? esc(ms.title + (ms.dueOn ? ' · ' + omMd(ms.dueOn) : '')) : '') +
      kv('預期成果', esc(t.exp || '')) +
      kv('證據', esc(t.ev || ''));
    full = `<button class="om-full" type="button" ${bind('click', () => openDrawer('issue', t.id))}>開完整工作 ${svg('chevronRight', 12)}</button>`;
  } else if (r.kind === 'milestone') {
    // O-07／O-07-b：里程碑有自己的檢查器（分段鈕、獎金參考、推導鎖），見 operating-views.source.js。
    return omMsInspector(r);
  } else if (r.kind === 'session') {
    const x = RH(r.id) || {};
    const occs = spine(omMonthFirst(), omAdd(omMonthLast(), 31), { refTypes: ['session'] }).filter(i => String(i.refId).split('|')[0] === r.id).slice(0, 12);
    // 節奏的每一次（O-09 之前的過渡）：這個月起的每一次都能直接標。
    const each = occs
      .map(i => {
        const row = { ...r, occ: i, date: i.date };
        row.st = omStatus(row);
        const cell = ssotCell({ type: 'status', get: () => row.st, pop: () => omStatusPop(row) }, row, 'opMaster');
        return `<div class="om-occ"><span>${esc(omMd(i.date))}</span>${cell}</div>`;
      })
      .join('');
    fields =
      kv('這一次', st) +
      kv('規則', esc(typeof opRuleText === 'function' ? opRuleText(x) : x.rrule || '')) +
      kv('歸屬', x.scope === 'personal' ? '個人' : '公司') +
      kv('專案', pmLinkField('rhythm', x.id)) +
      kv('負責', omInlineOwner(r, (x.ownerIds || [])[0] || '')) +
      kv('推導', x.derivedFrom ? svg('lock', 12) + ' ' + esc(x.derivedFrom) : '') +
      kv('每一次', each ? `<div class="om-occs">${each}</div>` : '');
    full = `<button class="om-full" type="button" ${bind('click', () => formRhythm(x.id))}>節奏設定 ${svg('chevronRight', 12)}</button>`;
  } else if (r.kind === 'occasion') {
    const o = OCC(r.id) || {};
    fields =
      kv('狀態', st) +
      kv('日期', omInlineDate(r, o.onDate || '') + (o.endOn && o.endOn !== o.onDate ? ' ～ ' + esc(omMd(o.endOn)) : '')) +
      kv('類別', esc(o.cat || '')) +
      kv('專案', pmLinkField('occasion', o.id)) +
      kv('地點', esc(o.place || '')) +
      kv('參與', omInlineOwner(r, (o.actorIds || [])[0] || '')) +
      kv('回顧', esc(o.recap || '')) +
      kv('推導', o.derivedFrom ? svg('lock', 12) + ' ' + esc(o.derivedFrom) + '　只能標狀態' : '');
    full = `<button class="om-full" type="button" ${bind('click', () => formOccasion(o.id))}>開完整表單 ${svg('chevronRight', 12)}</button>`;
  } else {
    const c = CMT(r.id) || { logs: [] };
    const logs = (c.logs || [])
      .slice(0, 5)
      .map(l => `<div class="om-log ${l.ok === false ? 'bad' : 'ok'}">${svg(l.ok === false ? 'x' : 'check', 12)}<span>${esc(omMd(l.d))}</span><span>${esc(l.t || '')}</span></div>`)
      .join('');
    fields =
      kv('狀態', st) +
      kv('負責', omInlineOwner(r, c.owner || '')) +
      kv('節奏', esc(c.due || '')) +
      kv('方向', esc(c.dir || '')) +
      kv('專案', pmLinkField('commitment', c.id)) +
      kv('條文', esc(r.sub || '')) +
      kv('履行紀錄', logs ? `<div class="om-logs">${logs}</div>` : '<span class="ssot-dim">還沒有紀錄</span>');
    // 條文全文與「從條文建立承諾」留在專案（#18）。
    full = `<button class="om-full" type="button" ${bind('click', () => {
      S.doc = c.doc || S.doc;
      S.clause = c.clause || S.clause;
      nav('commit', c.dir === '外部' ? 1 : 0);
    })}>看條文 ${svg('chevronRight', 12)}</button>`;
  }
  return `<aside class="ssot-insp om-insp" aria-label="檢查器" data-om-insp="${esc(r.key)}">
    <div class="ssot-insp-crumb">${svg(k.ic, 12)} ${esc(k.nm)}${proj ? ' · ' + esc(proj) : ''} · ${esc(r.id)}${full}<button class="btn sm" type="button" aria-label="關閉檢查器" ${bind('click', () => {
      S.omOpen = false;
      render();
    })}>${svg('x', 13)}</button></div>
    <h4>${esc((r.star ? '★ ' : '') + r.title)}${r.derivedFrom ? ` <span class="ssot-lock" title="${esc(r.derivedFrom)}">${svg('lock', 11)} ${esc(r.derivedFrom)}</span>` : ''}</h4>
    <dl class="ssot-kv">${fields}</dl>
    ${ssotNotes({ parent: r.parent }, { onApply: ai => omApplySuggestion(r, ai), placeholder: '加備註…　@ 提及、/ 叫 AI' })}
  </aside>`;
}

/* ------------------------------------------------------------------ */
/* 批次修改（O-01-b）                                                  */
/* ------------------------------------------------------------------ */
function omCounts(list, f) {
  const m = {};
  list.forEach(x => {
    const k = f(x);
    if (k) m[k] = (m[k] || 0) + 1;
  });
  return Object.keys(m)
    .map(k => esc(k) + ' ' + m[k])
    .join('　');
}

function omBatch(picked) {
  const kinds = [...new Set(picked.map(r => r.kind))];
  const one = kinds.length === 1 ? kinds[0] : '';
  const dates = picked.map(r => r.date).filter(omIso).sort();
  const stSel = one
    ? `<select id="omBatchSt" class="om-in" aria-label="狀態"><option value="">選擇…</option>${OM_ST_OPTS[one]
        // 批次只給會寫資料、而且不會刪或清內容的選項。
        .filter(o => !['moved', 'future', 'review', 'planned'].includes(o.v))
        .map(o => `<option value="${esc(o.v)}">${esc(o.label)}</option>`)
        .join('')}</select>`
    : '<div class="ssot-dim om-bnote">類型不同時不能一次改狀態</div>';
  return `<aside class="ssot-insp om-batch" aria-label="批次修改">
    <div class="ssot-insp-crumb">批次修改<button class="btn sm" type="button" aria-label="清除選取" ${bind('click', () => {
      S.omPick = {};
      render();
    })}>${svg('x', 13)}</button></div>
    <h4>已選 ${picked.length} 項</h4>
    <dl class="ssot-kv">
      <dt>類型</dt><dd>${omCounts(picked, r => OM_KINDS[r.kind].nm)}</dd>
      <dt>負責</dt><dd>${omCounts(picked, r => r.who.map(person).join('、')) || '—'}</dd>
      <dt>狀態</dt><dd>${omCounts(picked, r => r.st.label)}</dd>
      <dt>日期</dt><dd>${dates.length ? esc(omMd(dates[0]) + (dates.length > 1 ? ' — ' + omMd(dates[dates.length - 1]) : '')) : '—'}</dd>
    </dl>
    <div class="om-bf"><b>一次改</b>
      <label>狀態${stSel}</label>
      <label>負責<select id="omBatchWho" class="om-in" aria-label="負責"><option value="">選擇…</option>${Object.keys(DB.people || {})
        .map(k => `<option value="${esc(k)}">${esc(person(k))}</option>`)
        .join('')}</select></label>
      <label>日期往後移<input id="omBatchShift" class="om-in" type="number" step="1" placeholder="N 天（負數往前）" aria-label="日期往後移幾天"></label>
      <label>加同一則備註到 ${picked.length} 項<input id="omBatchNote" class="om-in" type="text" maxlength="500" placeholder="例如：等客戶回覆，整批延到下週" aria-label="同一則備註"></label>
      <button class="btn pri" type="button" data-om-batch-apply ${bind('click', () => omBatchApply())}>套用到 ${picked.length} 項</button>
      <div class="ssot-dim om-bnote">每一項各寫一筆變更紀錄，可在備註串看到；改不了的項目會略過。</div>
    </div>
  </aside>`;
}

function omBatchEff(eff, x) {
  if (x) eff.push(esc(x));
  return !!x;
}

function omBatchApply() {
  const rows = omRows().filter(r => S.omPick[r.key]);
  if (!rows.length) return;
  const val = id => {
    const el = getById(id);
    return el ? String(el.value || '').trim() : '';
  };
  const st = val('omBatchSt');
  const who = val('omBatchWho');
  const shift = Math.trunc(Number(val('omBatchShift')) || 0);
  const note = val('omBatchNote');
  if (!st && !who && !shift && !note) return toast('先選要改的狀態、負責、日期或備註');
  let skipped = 0;
  let done = 0;
  rows.forEach(r => (S.omKeep[r.key] = true));
  commit('update', '批次修改', rows.length + ' 項', () => {
    const eff = [];
    rows.forEach(r => {
      let touched = false;
      let refused = false;
      if (st) {
        if (!omCanStatus(r) || omStatusBlock(r, st, note)) refused = true;
        else touched = omBatchEff(eff, omApplyStatus(r, st, '')) || touched;
      }
      if (who) {
        if (!omCanOwner(r)) refused = true;
        else touched = omBatchEff(eff, omApplyOwner(r, who)) || touched;
      }
      if (shift) {
        if (!omCanDate(r) || !omIso(r.date)) refused = true;
        else touched = omBatchEff(eff, omApplyDate(r, omAdd(r.date, shift))) || touched;
      }
      if (note) {
        ssotNotePush(r.parent, note);
        touched = true;
      }
      if (refused) skipped++;
      if (touched) done++;
    });
    return eff.length ? eff : [done + ' 項加了備註'];
  });
  S.omPick = {};
  if (skipped) toast(skipped + ' 項沒有權限或不適用，已略過');
  render();
}

/* ------------------------------------------------------------------ */
/* 掛上營運模組：總表是第一個分頁；今天／日曆／熱力／甘特是上方的「看法」     */
/* ------------------------------------------------------------------ */
/* 第 21 輪（O-03～O-06）：右上視圖切換是「表格｜日曆｜甘特｜節奏」；今天是左樹存好的看法（總表依時序分組），
   原「熱力」改名「節奏」排在最後。分頁 1（今天）留著給舊連結（工作台 · 時序 → 營運 · 今天），一進來就轉成總表的今天。 */
const OM_TABS = ['總表', '今天', '日曆', '甘特', '節奏'];
const OM_VIEW_TABS = { 總表: '表格', 日曆: '日曆', 甘特: '甘特', 節奏: '節奏' };
{
  const w = WB.find(x => x.id === 'operating');
  if (w) w.tabs = OM_TABS.slice();
}
VIEWS.operating = tab => {
  // 外殼的視圖切換表（global-shell.source.js 的 GS_VIEW_TABS）在畫面時才讀：這裡換成營運新的四個看法。
  if (typeof GS_VIEW_TABS === 'object' && GS_VIEW_TABS) GS_VIEW_TABS.operating = OM_VIEW_TABS;
  if (tab === 1) {
    setTimeout(() => omNode('today'), 0);
    return '';
  }
  // 換看法時收起上一個看法的檢查器（日曆換成當天清單、節奏換成節奏檢查器）
  if (S.omLastTab !== tab) {
    if (S.omLastTab != null) S.omOpen = false;
    // 從別的看法按「表格」回來：「今天」是左樹點的看法，回到表格就是總表（左樹點「今天」才會是今天）
    if (tab === 0 && S.omLastTab != null && S.omNode === 'today' && S.omNodeNav !== 'today') {
      Object.assign(S, { omSt: 'open', omDate: 'from', omType: '', omProj: '', omWho: '', omScope: '', omQ: '', omNode: 'all', omPick: {}, omKeep: {} });
    }
    S.omLastTab = tab;
  }
  S.omNodeNav = '';
  const views = [omMasterView, omMasterView, omCalView, omGanttView, omRhythmView];
  const body = views[tab] || omMasterView;
  return `<div class="op-shell om-shell">${omTree(false)}<div class="op-main">${body()}</div></div>`;
};

/* 流量指標、預測（容量 1、2）依 #21 移除畫面：資料不動，任何入口都轉到總表。 */
const omBaseSetTab = setTab;
setTab = function (i) {
  if (S.wb === 'capacity' && (i === 1 || i === 2)) return nav('operating', 0);
  return omBaseSetTab(i);
};
const omBaseCapacity = VIEWS.capacity;
VIEWS.capacity = tab => {
  if (tab === 1 || tab === 2) {
    setTimeout(() => nav('operating', 0), 0);
    return '';
  }
  return omBaseCapacity(tab);
};
