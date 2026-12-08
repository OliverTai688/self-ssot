/* ==================================================================
   專案 › 總表（P-01）＋任務（P-07）＋備註（P-18）
   新版介面第 3 輪（PLN-077 · docx 第 7 章；Owner 決定 #7 #8）

   P-01 總表：所有專案一張 ssotTable，依狀態分組（PM_IX_GROUPS 順序）。
     - 狀態欄點了開專案的狀態小視窗（pmStatusOpen／pmStatusApply，理由＋「會一起發生」）；
     - 重要度點格子直接改、下一步就地輸入 Enter 存；只有負責人或這個專案的帶領人改得動
       （伺服器 applyProject 同一條，SSOT-10／13）；
     - 「待處理」欄是這個專案所有還沒完成的相關任務（計劃、營運、日誌、會議），點一下在列下展開，
       可以就地勾完成、改狀態；檔案待整理、會議缺結論這種不是任務的，列在展開的最後一行；
     - 勾選多個專案 → 右側一次改狀態、重要度（負責人另可改帶領人）；
     - 左樹：總表／我的專案／承諾／文件庫，下面是依狀態分組的專案，取代「切換專案」下拉。
   P-07 任務：這個專案的任務只有一份。營運的活動、節奏、承諾與日誌的議題物件、今日議題
     多一個可空的 projectId（migration 只新增欄位），掛上之後在專案「任務」看得到、有「來源」欄；
     營運總表的檢查器、日誌的議題頁與今日議題卡都能設定「屬於哪個專案」。AI 建議掛專案這輪不做。
   P-18 備註：沿用留言（objectComments，parent＝專案代號），人／AI 分開標示、AI 只寫待確認
     （採用／修改／隱藏）、可釘選；專案的狀態變更紀錄（pmStatusLog）也在同一串。
     伺服器：只有參與這個專案的人寫得進、讀得到（applyComment／operating-store-scope）。

   權限一律與伺服器同一條：pmCanEditProject（負責人、帶領人）、pmCanLinkTo（負責人、帶領人、
   可以整理的參與者）、pmIsMember（看得到這個專案的備註與財務欄位）。
   ================================================================== */

var PMV = PMV || {};

/* ------------------------------------------------------------------ */
/* 分頁：總覽後面多「任務」，最後多「備註」                              */
/* ------------------------------------------------------------------ */
{
  const before = PM_TABS.map(t => t[0]);
  PM_TABS.splice(1, 0, ['tasks', '任務']);
  PM_TABS.push(['notes', '備註']);
  // 舊 index（訊號、指令面板、其他模組的深連結）照鍵名重新對到新的位置。
  Object.keys(PM_LEGACY).forEach(k => (PM_LEGACY[k] = pmIdx(before[PM_LEGACY[k]])));
  if (pmWb) pmWb.tabs = PM_TABS.map(t => t[1]);
}

// 視圖列（照 after 放在麵包屑那一行右邊）：任務 表格｜看板｜日曆、備註 串｜表格（第 10 輪）。
PM_SUBS.tasks = [['table', '表格'], ['board', '看板'], ['cal', '日曆']];
PM_SUBS.notes = [['thread', '串'], ['table', '表格']];

S.pmMt = S.pmMt || { chip: 'open', who: '', st: '', open: {}, sort: { k: '', dir: 'desc' }, pick: {}, sel: '', view: 'table' };
S.pmTk = S.pmTk || { f: 'open', src: '', who: '', group: 'done', q: '', sel: '', side: 'link', find: '' };
S.pmNt = S.pmNt || { f: 'all', q: '', about: '', pin: false, edit: '', side: 'write' };

const pmmMd = d => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d) ? Number(d.slice(5, 7)) + '/' + Number(d.slice(8, 10)) : '');
const pmmLateDays = d => Math.max(1, Math.round((Date.parse(TODAY) - Date.parse(d)) / 86400000));

/* ------------------------------------------------------------------ */
/* 權限（與伺服器同一條）                                               */
/* ------------------------------------------------------------------ */
/** 改專案的狀態、下一步、重要度：負責人全部、帶領人自己的（applyProject）。 */
function pmCanEditProject(p) {
  return !!p && (isOwner() || p.owner === DB.me);
}
/** 把東西掛到這個專案：負責人、帶領人、可以整理的參與者（projectAccess 的 lead／participant）。 */
function pmCanLinkTo(p) {
  if (!p) return false;
  if (isOwner() || p.owner === DB.me) return true;
  const level = pmMemberLevel(p, DB.me);
  if (level) return level === 'edit';
  return DB.issues.some(t => t.p === p.id && t.owner === DB.me);
}
/** 參與這個專案（含「檢視」）：看得到進度、任務、文件與專案備註（operating-store-scope 的 memberProjectIds 同一條）。 */
function pmIsMember(p) {
  return !!p && (isOwner() || myProjects().includes(p.id));
}
/**
 * 看得到這個專案的金額（第 26 輪補缺 26h · Owner #84）：負責人、帶領人、「編輯」（含沒設定但有自己負責的工作）。
 * 明確設成「檢視」的成員只看進度、任務、文件；交易、預算、獎金比例與上限、期的預算、合約與收據照片伺服器都不送
 * （operating-store-scope 的 financeProjectIds、下載授權的 canReadTxnInScope 同一條）。
 */
function pmSeesFinance(p) {
  if (!p) return false;
  if (isOwner() || p.owner === DB.me) return true;
  const level = pmMemberLevel(p, DB.me);
  if (level) return level === 'edit';
  return DB.issues.some(t => t.p === p.id && t.owner === DB.me);
}
/** 我看得到金額的專案（金流的專案分頁、合約、專案金流都用這一份）。 */
function myFinanceProjects() {
  return isOwner() ? DB.projects.map(p => p.id) : myProjects().filter(id => pmSeesFinance(P(id)));
}
/** 這個專案我是不是「檢視」成員（鎖卡與提示要說對原因：不是沒參與，是只能看進度）。 */
function pmIsViewOnly(p) {
  return !!p && !isOwner() && p.owner !== DB.me && pmMemberLevel(p, DB.me) === 'view';
}
// can() 的兩個專案金額鍵改走同一條（原型的 can 用 myProjects，現在 myProjects 含「檢視」）
const pmBaseCan = can;
can = function (k, ctx) {
  if (!isOwner() && (k === 'projectFinance' || k === 'budget')) return pmSeesFinance(P(ctx));
  return pmBaseCan(k, ctx);
};

/* ------------------------------------------------------------------ */
/* 掛到專案（P-07）：活動、節奏、承諾、議題物件、今日議題                 */
/* ------------------------------------------------------------------ */
DB.todayIssues = DB.todayIssues || [];
const PM_LINK = {
  occasion: {
    nm: '活動',
    get: id => OCC(id),
    cur: x => x.projectId || '',
    // 伺服器：負責人、活動的參與者，或還沒有參與者的活動
    can: x => isOwner() || !(x.actorIds || []).length || (x.actorIds || []).includes(DB.me),
    set: (x, v) => (x.projectId = v),
    label: x => x.title
  },
  rhythm: {
    nm: '節奏',
    get: id => RH(id),
    cur: x => x.projectId || '',
    can: x => omCanRhythmOwner(x),
    set: (x, v) => (x.projectId = v),
    label: x => x.title
  },
  commitment: {
    nm: '承諾',
    get: id => CMT(id),
    cur: x => x.projectId || '',
    can: x => omCanCommit(x),
    set: (x, v) => (x.projectId = v),
    label: x => x.t
  },
  agenda: {
    nm: '議題物件',
    get: id => agFind(id),
    cur: d => agState(d).projectId || '',
    can: d => isOwner() || agOwned(d),
    set: (d, v) => {
      agState(d).projectId = v;
      d.updatedAt = Date.now();
    },
    label: d => docObjectName(d)
  },
  today: {
    nm: '今日議題',
    get: id => DB.todayIssues.find(t => t.id === id),
    cur: t => t.projectId || '',
    can: t => t.author === DB.me,
    set: (t, v) => (t.projectId = v),
    label: t => t.text
  }
};

function pmLinkCan(kind, id) {
  const cfg = PM_LINK[kind];
  const x = cfg && cfg.get(id);
  return !!x && cfg.can(x);
}

/** 檢查器、議題頁、今日議題卡上的「專案」欄：改得動就是一顆按鈕，改不動就是字。 */
function pmLinkField(kind, id, opts) {
  const cfg = PM_LINK[kind];
  const x = cfg && cfg.get(id);
  if (!x) return '';
  const p = P(cfg.cur(x));
  const text = p ? p.t : opts && opts.compact ? '掛到專案' : '不屬於專案';
  if (!cfg.can(x)) return p ? esc(p.t) : '<span class="ssot-dim">—</span>';
  return `<button type="button" class="pm-link-btn${p ? ' on' : ''}${opts && opts.compact ? ' sm' : ''}" data-pm-link="${esc(kind + ':' + id)}" aria-haspopup="listbox" ${bind(
    'click',
    (event, element) => {
      event.stopPropagation();
      pmLinkPick(element, kind, id);
    }
  )}>${svg('project', 12)}<span>${esc(text)}</span>${svg('chevronDown', 11)}</button>`;
}

/** 選專案的小浮層（沿用 ssotStatusPop）：只列你能掛的專案；目前的那一個一定在。 */
function pmLinkPick(anchor, kind, id) {
  const cfg = PM_LINK[kind];
  const x = cfg && cfg.get(id);
  if (!x || !cfg.can(x)) return deny();
  const cur = cfg.cur(x);
  const list = DB.projects.filter(p => p.status !== '已結案' && (pmCanLinkTo(p) || p.id === cur));
  ssotStatusPop(anchor, {
    title: '屬於哪個專案',
    options: [{ v: '', label: '不屬於專案', tone: 'muted' }, ...list.map(p => ({ v: p.id, label: p.t, tone: p.id === cur ? 'pri' : 'muted', hint: p.status }))],
    current: cur,
    onPick: v => pmLinkSet(kind, id, v)
  });
}

function pmLinkSet(kind, id, v) {
  const cfg = PM_LINK[kind];
  const x = cfg && cfg.get(id);
  if (!x || !cfg.can(x)) return deny();
  const next = v || '';
  if (next === cfg.cur(x)) return;
  const p = next ? P(next) : null;
  if (next && (!p || !pmCanLinkTo(p))) return toast('只能掛到你參與（可以整理）的專案');
  commit('update', cfg.nm, cfg.label(x) + ' → ' + (p ? p.t : '不屬於專案'), () => {
    cfg.set(x, next);
    return p ? [`掛到專案 <b>${esc(p.t)}</b>`, '專案的「任務」看得到這一筆，來源照舊'] : ['從專案拿掉，留在原本的模組'];
  });
  if (S.stack && S.stack.length && typeof paintDrawer === 'function') paintDrawer();
}

/* ------------------------------------------------------------------ */
/* 相關任務：一個專案從計劃、營運、日誌、會議來的任務                     */
/* ------------------------------------------------------------------ */
const PM_SRC = {
  plan: { label: '計劃', ic: 'list' },
  review: { label: '計劃 · 審核', ic: 'list' },
  occasion: { label: '營運 · 活動', ic: 'calendar' },
  rhythm: { label: '營運 · 節奏', ic: 'refresh' },
  commitment: { label: '營運 · 承諾', ic: 'link' },
  journal: { label: '日誌', ic: 'journal' },
  meeting: { label: '會議', ic: 'calendar' }
};
const PM_SRC_GROUP = { plan: '計劃', review: '計劃', occasion: '營運', rhythm: '營運', commitment: '營運', journal: '日誌', meeting: '會議' };

/** 營運總表的列（狀態、浮層都沿用 O-01），一次畫面只算一次。 */
let PMM_OM = null;
function pmmOmRow(key) {
  if (!PMM_OM) {
    PMM_OM = new Map(omRows().map(r => [r.key, r]));
    setTimeout(() => (PMM_OM = null), 0);
  }
  return PMM_OM.get(key) || null;
}
const pmmIsMeeting = o => o.cat === '客戶會議' || !!o.folderId;

function pmmTaskSt(t) {
  if (pmIsReview(t)) {
    const r = t.reviewResult;
    const done = r === 'PASSED' || t.st === 'Done';
    if (r === 'IN_REVIEW') return { label: t.reviewer === DB.me ? '等你審核' : '審核中', tone: 'warn', done: false };
    if (r === 'CHANGES_REQUESTED') return { label: '已退回', tone: 'danger', done: false };
    if (done) return { label: '已通過', tone: 'ok', done: true };
    return { label: '未送審', tone: 'muted', done: false };
  }
  const row = { kind: 'task', id: t.id };
  const st = omStatus(row);
  return { label: st.label, tone: st.tone, done: st.done };
}

/**
 * 這個專案的相關任務。每一列：
 *   { key, kind, id, title, src, srcText, who, ms, st, due, done, late, note, open(), pop, check, link }
 */
function pmLinked(pid) {
  const out = [];
  const late = (due, done) => !done && !!due && due < TODAY;
  pmTasks(pid).forEach(t => {
    const review = pmIsReview(t);
    const st = pmmTaskSt(t);
    const ms = t.msId ? MS(t.msId) : null;
    out.push({
      key: 'tk:' + t.id,
      kind: review ? 'review' : 'plan',
      id: t.id,
      title: t.t,
      src: PM_SRC[review ? 'review' : 'plan'],
      srcText: ms ? '里程碑 ' + ms.title : '專案計劃',
      who: t.owner ? [t.owner] : [],
      ms: ms ? ms.title : '',
      st,
      due: t.due || '',
      done: st.done,
      late: late(t.due, st.done),
      note: review && t.reviewResult === 'CHANGES_REQUESTED' ? '退回：' + (t.reviewNote || '未填原因') : '',
      open: () => openDrawer('issue', t.id),
      pop: { open: el => pmStatusOpen(el, review ? 'review' : 'task', t.id) },
      check: review ? null : { on: t.st === 'Done', can: pmCanWriteIssue(t), toggle: el => pmTaskToggle(t.id, el) },
      issue: t
    });
  });
  (DB.occasions || [])
    .filter(o => o.projectId === pid)
    .forEach(o => {
      if (pmmIsMeeting(o)) {
        // 會議本身不是任務；會議待辦（還沒轉成任務的）才是。
        (Array.isArray(o.prep) ? o.prep : [])
          .filter(x => x.kind !== 'decision' && !x.issueId)
          .forEach(x => {
            out.push({
              key: 'pt:' + o.id + ':' + x.id,
              kind: 'meeting',
              id: x.id,
              title: x.t,
              src: { ...PM_SRC.meeting, label: '會議 ' + pmmMd(o.onDate) },
              srcText: '會議「' + o.title + '」的待辦',
              who: (o.actorIds || []).slice(0, 1),
              ms: '',
              st: x.done ? { label: '已完成', tone: 'ok', done: true } : { label: '未開始', tone: 'muted', done: false },
              due: x.dueOn || '',
              done: !!x.done,
              late: late(x.dueOn, !!x.done),
              note: '',
              open: () => pmmGo(pid, 'meeting', { meeting: o.id }),
              pop: null,
              check: { on: !!x.done, can: PM_LINK.occasion.can(o), toggle: () => pmMeetingTodoToggle(o.id, x.id) }
            });
          });
        return;
      }
      const row = pmmOmRow('oc:' + o.id);
      if (!row) return;
      out.push(pmmFromOm(row, 'occasion', () => formOccasion(o.id)));
    });
  (DB.rhythms || [])
    .filter(r => r.projectId === pid && r.active !== false)
    .forEach(r => {
      const row = pmmOmRow('rh:' + r.id);
      if (row) out.push(pmmFromOm(row, 'rhythm', () => formRhythm(r.id)));
    });
  (DB.commitments || [])
    .filter(c => c.projectId === pid)
    .forEach(c => {
      const row = pmmOmRow('cm:' + c.id);
      if (row)
        out.push(
          pmmFromOm(row, 'commitment', () => {
            S.doc = c.doc || S.doc;
            S.clause = c.clause || S.clause;
            nav('commit', c.dir === '外部' ? 1 : 0);
          })
        );
    });
  (DB.docObjects || [])
    .filter(d => agIs(d) && agState(d).projectId === pid)
    .forEach(d => {
      const st = agState(d);
      const info = agStatusInfo(d);
      const tone = { done: 'ok', review: 'warn', over: 'danger', doing: 'pri' }[info.cls] || 'muted';
      const done = !!st.doneAt;
      out.push({
        key: 'ag:' + d.id,
        kind: 'agenda',
        id: d.id,
        title: docObjectName(d),
        src: { ...PM_SRC.journal, label: '日誌 ' + pmmMd(st.bornDay || d.day) },
        srcText: '日誌 ' + (st.bornDay || d.day || '') + ' 的' + (agIsTask(d) ? '任務' : '議題') + '物件 ' + d.id,
        who: [agResponsible(d)].filter(Boolean),
        ms: '',
        st: { label: info.label, tone, done },
        due: st.due || '',
        done,
        late: late(st.due, done),
        note: '',
        open: () => openDocPage(d.id),
        pop: null,
        check: done ? null : { on: false, can: agCanClose(d), toggle: () => agComplete(d.id) },
        link: 'agenda'
      });
    });
  DB.todayIssues
    .filter(t => t.projectId === pid)
    .forEach(t => {
      const done = !!t.doneAt;
      out.push({
        key: 'td:' + t.id,
        kind: 'today',
        id: t.id,
        title: typeof rqTodayText === 'function' ? rqTodayText(t) : t.text,
        src: { ...PM_SRC.journal, label: '日誌 ' + pmmMd(t.day) },
        srcText: person(t.author) + ' 的日誌 ' + (t.day || '') + ' 標的今日議題',
        who: t.author ? [t.author] : [],
        ms: '',
        st: done ? { label: '已完成', tone: 'ok', done: true } : t.day < TODAY ? { label: '逾期 ' + pmmLateDays(t.day) + ' 天', tone: 'danger', done: false } : { label: '今天', tone: 'pri', done: false },
        due: t.day || '',
        done,
        late: !done && t.day < TODAY,
        note: '',
        open: () => {
          S.jday = t.day;
          nav('journal', 0);
        },
        pop: null,
        check: done ? null : { on: false, can: t.author === DB.me, toggle: () => rqCompleteToday(t.id) },
        link: 'today'
      });
    });
  return out.sort(
    (a, b) => Number(a.done) - Number(b.done) || Number(b.late) - Number(a.late) || String(a.due || '9999').localeCompare(String(b.due || '9999')) || String(a.title).localeCompare(String(b.title), 'zh-Hant')
  );
}

function pmmFromOm(row, kind, open) {
  const st = row.st;
  return {
    key: row.key,
    kind,
    id: row.id,
    title: row.title,
    src: PM_SRC[kind],
    srcText: '營運 › ' + OM_KINDS[row.kind].nm + (row.sub ? ' · ' + row.sub : ''),
    who: row.who.slice(),
    ms: '',
    st: { label: st.label, tone: st.tone, done: st.done },
    due: row.date || row.cadence || '',
    done: st.done,
    late: !!st.late,
    note: '',
    open,
    pop: omStatusPop(row),
    check: null,
    link: kind,
    omRow: row
  };
}

/** 不是任務、但要處理的：收件匣待整理、會議開完沒寫結論。 */
function pmmOthers(p) {
  const out = [];
  const unfiled = pmUnfiled(p.id).length;
  // 26h：收件匣待整理只給可以整理的人；會議缺結論只給改得了那場會議的人
  if (unfiled && pmCanLinkTo(p)) out.push({ text: '收件匣 ' + unfiled + ' 個檔案待整理', go: () => pmmGo(p.id, 'drive', null, 'tree') });
  (DB.occasions || [])
    .filter(o => o.projectId === p.id && pmmIsMeeting(o) && o.onDate <= TODAY && !o.recap && pmtCanMeeting(o))
    .forEach(o => out.push({ text: pmmMd(o.onDate) + ' ' + o.title + '缺結論', go: () => pmmGo(p.id, 'meeting', { meeting: o.id }) }));
  return out;
}

/** 進某個專案的某一頁（從總表、左樹）。 */
function pmmGo(pid, key, patch, sub) {
  if (!P(pid)) return;
  S.proj = pid;
  S.pmList = false;
  S.pmBack = [];
  pmGo(key, sub || null, patch || null);
}

/* ------------------------------------------------------------------ */
/* 共用：表格裡的一格                                                   */
/* ------------------------------------------------------------------ */
function pmmCheck(x) {
  const c = x.check;
  if (!c) return `<span class="pm-mt-ck none" aria-hidden="true"></span>`;
  return `<input type="checkbox" class="ssot-pick pm-mt-ck" aria-label="${esc((c.on ? '改回未完成：' : '標為完成：') + x.title)}" ${c.on ? 'checked' : ''} ${c.can ? '' : 'disabled'} ${bind(
    'click',
    (event, element) => {
      event.stopPropagation();
      event.preventDefault();
      if (!c.can) return deny();
      c.toggle(element);
    }
  )}>`;
}
function pmmSrc(x) {
  return `<span class="ssot-ic pm-src" title="${esc(x.srcText || x.src.label)}">${svg(x.src.ic, 13)}${esc(x.src.label)}</span>`;
}
function pmmStatusCell(x, tableId) {
  return ssotCell({ type: 'status', get: () => x.st, pop: () => x.pop }, x, tableId);
}

/* ------------------------------------------------------------------ */
/* P-01 總表                                                           */
/* ------------------------------------------------------------------ */
const PM_ST_TONE = { 進行中: 'pri', 驗收中: 'warn', 商機: 'muted', 已結案: 'ok' };
const PM_MT_CHIPS = [
  ['open', '進行與洽談', p => !pmIsClosed(p)],
  ['mine', '我的', p => !pmIsClosed(p) && (p.owner === DB.me || (!isOwner() && pmIsMember(p)))],
  ['late', '有逾期', p => !pmIsClosed(p) && pmLinked(p.id).some(x => x.late)],
  ['nonext', '沒寫下一步', p => !pmIsClosed(p) && !p.next],
  ['closed', '已結案', p => pmIsClosed(p)],
  ['all', '全部', () => true]
];
const pmmChipTest = k => (PM_MT_CHIPS.find(c => c[0] === k) || PM_MT_CHIPS[0])[2];

function pmmRows() {
  const st = pmIxState();
  const mt = S.pmMt;
  const q = (st.q || '').trim().toLowerCase();
  const test = pmmChipTest(mt.chip);
  const rows = DB.projects
    .filter(p => test(p))
    .filter(p => !mt.who || p.owner === mt.who)
    .filter(p => !mt.st || p.status === mt.st)
    .filter(p => !q || [p.t, p.client, p.no, p.next, p.id].join(' ').toLowerCase().includes(q))
    .map(p => {
      const linked = pmLinked(p.id);
      const pending = linked.filter(x => !x.done);
      return { key: 'pj:' + p.id, p, group: pmGroupOf(p).st, title: p.t, pending, late: pending.some(x => x.late) };
    });
  const s = mt.sort;
  const by = {
    title: (a, b) => String(a.p.t).localeCompare(String(b.p.t), 'zh-Hant'),
    tier: (a, b) => (Number(a.p.tier) || 0) - (Number(b.p.tier) || 0),
    todo: (a, b) => a.pending.length - b.pending.length,
    next: (a, b) => String(a.p.next || '').localeCompare(String(b.p.next || ''), 'zh-Hant'),
    who: (a, b) => String(person(a.p.owner)).localeCompare(String(person(b.p.owner)), 'zh-Hant')
  }[s.k];
  // 預設排序沿用現行：重要度高 → 資料夾序號 → 名稱。表頭點了才換。
  return rows.sort(by ? (a, b) => (s.dir === 'asc' ? 1 : -1) * by(a, b) || pmIxSort(a, b) : pmIxSort);
}

function pmmTier(p) {
  const n = Number(p.tier) || 0;
  if (!pmCanEditProject(p)) return pmTierMeter(p.tier);
  return `<span class="pm-tier pm-tier-ed" role="group" aria-label="重要度 ${n} / 5">${[1, 2, 3, 4, 5]
    .map(
      i => `<button type="button" class="${i <= n ? 'on' : ''}" aria-label="重要度 ${i}" title="重要度 ${i}${i === n ? '（再點一下取消）' : ''}" ${bind('click', event => {
        event.stopPropagation();
        pmmSetBrief(p, { tier: i === n ? 0 : i });
      })}><i></i></button>`
    )
    .join('')}</span>`;
}

function pmmNext(p) {
  if (!pmCanEditProject(p)) return `<span class="pm-mt-next${p.next ? '' : ' none'}">${esc(p.next || '—')}</span>`;
  return `<input type="text" class="pm-mt-in" maxlength="200" data-pm-next="${esc(p.id)}" aria-label="下一步：${esc(p.t)}" value="${esc(p.next || '')}" placeholder="點一下寫下一步" ${bind(
    'click',
    event => event.stopPropagation()
  )} ${bind('keydown', (event, element) => {
    event.stopPropagation();
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      element.value = p.next || '';
      element.blur();
      return;
    }
    if (event.key !== 'Enter') return;
    event.preventDefault();
    pmmSetBrief(p, { next: element.value.trim() });
  })}>`;
}

/** 下一步、重要度就地改：一筆 commit，與「下一步與重要度」視窗寫同兩個欄位。 */
function pmmSetBrief(p, patch) {
  if (!pmCanEditProject(p)) return deny();
  const keys = Object.keys(patch).filter(k => String(p[k] ?? '') !== String(patch[k]));
  if (!keys.length) return;
  const before = { next: p.next, tier: p.tier };
  commit(
    'update',
    '專案',
    p.t,
    () => {
      if ('next' in patch) p.next = String(patch.next || '').slice(0, 200);
      if ('tier' in patch) p.tier = Number(patch.tier) || 0;
      return ['next' in patch ? `下一步：<b>${esc(p.next || '（清空）')}</b>` : `重要度 → <b>${p.tier || '未分級'}</b>`, '專案總表的排序'];
    },
    () => Object.assign(p, before)
  );
}

function pmmTodoCell(row) {
  const n = row.pending.length;
  const others = pmmOthers(row.p);
  if (!n && !others.length) return '<span class="ssot-dim">—</span>';
  const open = !!S.pmMt.open[row.p.id];
  const tip = n ? n + ' 件：' + row.pending.slice(0, 3).map(x => x.title + ' · ' + x.src.label + (x.due ? ' · ' + pmmMd(x.due) : '')).join('；') + (n > 3 ? '…' : '') : others.map(o => o.text).join('；');
  return `<button type="button" class="pm-mt-todo${row.late ? ' late' : ''}${open ? ' open' : ''}" aria-expanded="${open}" title="${esc(tip)}" data-pm-todo="${esc(row.p.id)}" ${bind('click', event => {
    event.stopPropagation();
    S.pmMt.open[row.p.id] = !open;
    render();
  })}><span class="ssot-st ${row.late ? 'danger' : n ? 'warn' : 'muted'}">${n ? n + ' 件' : '其他'}</span>${svg(open ? 'chevronDown' : 'chevronRight', 12)}</button>`;
}

/** 列下展開：這個專案還沒完成的相關任務，可以就地勾完成、改狀態。 */
function pmmExpand(row, span) {
  if (!S.pmMt.open[row.p.id]) return '';
  const list = row.pending;
  const others = pmmOthers(row.p);
  const body = list
    .map(
      x => `<tr class="pm-x-r${x.late ? ' late' : ''}" data-pm-x="${esc(x.key)}">
        <td class="pm-x-ck">${pmmCheck(x)}</td>
        <td class="pm-x-t"><button type="button" class="pm-x-open" ${bind('click', () => x.open())}>${esc(x.title)}</button>${x.note ? `<span class="ssot-t2">${esc(x.note)}</span>` : ''}</td>
        <td>${pmmSrc(x)}</td>
        <td>${ssotCell({ type: 'person', get: () => x.who }, x, 'pmMtX')}</td>
        <td>${pmmStatusCell(x, 'pmMtX')}</td>
        <td><span class="ssot-date ${x.late ? 'danger' : ''}">${esc(x.due ? pmmMd(x.due) : '—')}</span></td>
      </tr>`
    )
    .join('');
  const foot = `<div class="pm-x-foot">${others.length ? `${svg('folder', 13)}<span>另有：</span>${others.map(o => `<button type="button" class="pm-x-other" ${bind('click', () => o.go())}>${esc(o.text)}</button>`).join('<span>·</span>')}` : ''}<span class="ssot-fsp"></span><button type="button" class="pm-x-all" ${bind(
    'click',
    () => pmmGo(row.p.id, 'tasks')
  )}>在專案裡看全部 ${pmLinked(row.p.id).length} 件 ${svg('chevronRight', 12)}</button></div>`;
  return `<tr class="pm-x" data-pm-x-of="${esc(row.p.id)}"><td colspan="${span}"><div class="pm-x-wrap">${
    list.length
      ? `<table class="pm-x-tbl" aria-label="${esc(row.p.t)} 的待處理任務"><thead><tr><th></th><th>任務</th><th>來源</th><th>負責</th><th>狀態</th><th>期限</th></tr></thead><tbody>${body}</tbody></table>`
      : '<div class="ssot-dim pm-x-none">沒有待處理的任務</div>'
  }${foot}</div></td></tr>`;
}

const pmmPick = {
  has: k => !!S.pmMt.pick[k],
  toggle: (k, on) => {
    if (on) S.pmMt.pick[k] = true;
    else delete S.pmMt.pick[k];
    render();
  },
  all: (keys, on) => {
    S.pmMt.pick = {};
    if (on) keys.forEach(k => (S.pmMt.pick[k] = true));
    render();
  }
};

function pmmCols() {
  const money = isOwner() || DB.projects.some(p => pmSeesFinance(p) && p.budget);
  return [
    {
      k: 'title',
      label: '專案 · 客戶',
      type: 'html',
      sort: true,
      get: r => `<button type="button" class="pm-ix-row pm-mt-name" data-pm-open="${esc(r.p.id)}" data-obj-ty="project" data-obj-id="${esc(r.p.id)}" ${bind('click', event => {
        event.stopPropagation();
        pmOpen(r.p.id);
      })}><b>${r.p.no ? `<span class="pm-ix-no">${esc(r.p.no)}</span>` : ''}${esc(r.p.t)}</b><em>${esc(r.p.client || '未填客戶')}</em></button>`
    },
    // 第 42 輪（Owner 2026-12-07）：欄位照 after 不增加；健康收在狀態下一行、下一個里程碑與進度收在期 · 階段下一行（pm-after.source.js）
    pmaStatusCol(),
    pmaStageCol(),
    // 第 26c 輪：1440 開檢查器時表格放不下，整張表改成框內橫捲、列尾動作疊到固定的專案名上、「下一步」被切。
    // 重要度、負責也列為可收的欄（在最新備註、期與階段之後收），表格先收欄、放得下就不橫捲。
    { k: 'who', label: '負責', type: 'person', w: '88px', sort: true, priority: 6, get: r => (r.p.owner ? [r.p.owner] : []) },
    { k: 'tier', label: '重要度', type: 'html', w: '76px', sort: true, priority: 5, get: r => pmmTier(r.p) },
    { k: 'todo', label: '待處理', type: 'html', w: '76px', sort: true, get: r => pmmTodoCell(r) },
    { k: 'next', label: '下一步', type: 'html', sort: true, get: r => pmmNext(r.p) },
    {
      k: 'note',
      label: '最新備註',
      type: 'html',
      opt: true,
      priority: 3,
      // 備註只給參與的人（伺服器同一條）；點了進這個專案的備註串。
      get: r =>
        pmIsMember(r.p)
          ? `<button type="button" class="pm-mt-note" data-pm-note-of="${esc(r.p.id)}" ${bind('click', event => {
              event.stopPropagation();
              pmmGo(r.p.id, 'notes');
            })}>${ssotCell({ type: 'note', get: () => ssotNoteSummary(r.p.id) }, r, 'pmMt')}</button>`
          : '<span class="ssot-dim">—</span>'
    },
    // 財務欄位：負責人全部，成員只有看得到金額的專案（「檢視」不算；伺服器 operating-store-scope 本來就不給其他的）。
    // 第 10 輪多出評估：保留（第 3 輪已驗證的財務可見範圍；opt 欄，右側批次面板開著時收起）。
    ...(money ? [{ k: 'budget', label: '預算', type: 'money', w: '90px', opt: true, priority: 0, get: r => (pmSeesFinance(r.p) && r.p.budget ? r.p.budget : '') }] : [])
  ];
}

PMV.index = function () {
  const st = pmIxState();
  const mt = S.pmMt;
  // 範圍分段（進行與洽談／已結案／全部）與快速篩選合成一排；舊的 seg 跟著快速篩選走。
  st.seg = mt.chip === 'closed' ? 'closed' : mt.chip === 'all' ? 'all' : 'open';
  const rows = pmmRows();
  const picked = rows.filter(r => S.pmMt.pick[r.key]);
  const chips = PM_MT_CHIPS.map(([k, label, test]) => ({
    label,
    count: DB.projects.filter(test).length,
    on: mt.chip === k,
    onClick: () => {
      mt.chip = k;
      mt.pick = {};
      render();
    }
  }));
  const drops = [
    {
      label: '負責人',
      value: mt.who,
      valueLabel: mt.who ? person(mt.who) : '',
      options: [{ v: '', label: '全部' }, ...Object.keys(DB.people || {}).map(k => ({ v: k, label: person(k) }))],
      onPick: v => {
        mt.who = v;
        render();
      }
    },
    {
      label: '狀態',
      value: mt.st,
      valueLabel: mt.st,
      options: [{ v: '', label: '全部' }, ...PM_IX_GROUPS.map(g => ({ v: g.st, label: g.st, tone: PM_ST_TONE[g.st], hint: String(DB.projects.filter(p => p.status === g.st).length) }))],
      onPick: v => {
        mt.st = v;
        render();
      }
    }
  ];
  const filters = ssotFilters({
    id: 'pmMt',
    chips,
    drops,
    search: {
      value: st.q,
      placeholder: '找專案、客戶或下一步',
      onInput: v => {
        st.q = v;
        render();
      }
    }
  });
  const table = ssotTable({
    id: 'pmMt',
    label: '專案總表',
    cols: pmmCols(),
    rows,
    groups: PM_IX_GROUPS.map(g => ({ k: g.st, label: g.st })),
    selected: mt.sel,
    compact: picked.length > 0,
    pick: pmmPick,
    after: pmmExpand,
    sort: {
      k: mt.sort.k,
      dir: mt.sort.dir,
      onSort: k => {
        mt.sort = mt.sort.k === k ? { k, dir: mt.sort.dir === 'asc' ? 'desc' : 'asc' } : { k, dir: k === 'title' || k === 'next' || k === 'who' ? 'asc' : 'desc' };
        render();
      }
    },
    empty: st.q.trim() ? '沒有符合「' + st.q.trim() + '」的專案' : mt.chip === 'closed' ? '還沒有已結案的專案' : '沒有符合篩選的專案',
    onRow: (r, how) => {
      mt.sel = r.key;
      if (how && how.open && how.via === 'key') return pmOpen(r.p.id);
      render();
    }
  });
  const side = picked.length ? pmmBatch(picked) : '';
  const view = mt.view === 'board' || mt.view === 'time' ? mt.view : 'table';
  const top = `<div class="pmd-top pmm-top"><nav class="pmd-crumb" aria-label="位置"><span class="pmd-cb-on">專案</span><span aria-hidden="true">›</span><span class="pmd-cb-on">總表</span></nav><span class="pmd-sp"></span>${
    typeof pmdSaved === 'function' ? pmdSaved() : ''
  }<span class="ssot-seg pmm-views" role="group" aria-label="視圖">${[
    ['table', '表格'],
    ['board', '看板'],
    ['time', '時間軸']
  ]
    .map(([k, nm]) => `<button type="button" class="${view === k ? 'on' : ''}" aria-pressed="${view === k}" data-pmm-view="${k}" ${bind('click', () => ((mt.view = k), (mt.pick = {}), render()))}>${nm}</button>`)
    .join('')}</span></div>`;
  const body = view === 'board' ? pmmBoard(rows) : view === 'time' ? pmmTimeline(rows) : table;
  return `${top}<div class="pm-view pm-view-index pm-mt"><div class="ssot-split${side ? ' open' : ''}"><div class="ssot-main">
    <div class="om-head"><div><div class="ssot-cap">專案 · ${esc(TODAY)}${(() => {
      // 原本數字列的「待處理」：進行與洽談中的專案合計（跨所有專案）
      const n = DB.projects.filter(p => !pmIsClosed(p)).reduce((sum, p) => sum + pmLinked(p.id).filter(x => !x.done).length, 0);
      return n ? ' · 待處理 ' + n + ' 件' : '';
    })()}</div><h3 class="om-title">所有專案</h3></div><span class="pm-mt-acts">
      <button type="button" class="btn" data-pm-lib-btn ${bind('click', () => (typeof pmrFace === 'function' ? pmrFace('lib') : openFiles()))}>${svg('file', 13)} 文件庫</button>
      <button type="button" class="btn pri" ${bind('click', () => formProject())}>${svg('plus', 13)} 新專案</button></span></div>
    ${filters}${body}
    ${view === 'board' || view === 'time' || typeof kbdHint !== 'function'
      ? `<div class="ssot-hint">${view === 'board' ? '拖到另一欄＝改狀態，會走同一個狀態視窗' : view === 'time' ? '每一條是一期；紅線是今天' : '勾選多個專案可以一次改狀態或重要度 · 表頭可排序 · J／K 上下一列、Enter 進專案'}</div>`
      : kbdHint([['J／K', '上下一列'], ['Enter', '進專案'], ['X', '勾選'], ['⇧F10', '動作']])}
  </div>${side}</div></div>`;
};

/* ---------- 批次：狀態、重要度、帶領人 ---------- */
function pmmBatch(picked) {
  const can = picked.filter(r => pmCanEditProject(r.p));
  return `<aside class="ssot-insp om-batch" aria-label="批次修改專案">
    <div class="ssot-insp-crumb">批次修改<button class="btn sm" type="button" aria-label="清除選取" ${bind('click', () => {
      S.pmMt.pick = {};
      render();
    })}>${svg('x', 13)}</button></div>
    <h4>已選 ${picked.length} 個專案</h4>
    <dl class="ssot-kv"><dt>狀態</dt><dd>${omCounts(picked, r => r.p.status)}</dd><dt>可以改</dt><dd>${can.length} 個${can.length < picked.length ? '（其他的不是你帶的）' : ''}</dd></dl>
    <div class="om-bf"><b>一次改</b>
      <label>狀態<select id="pmBatchSt" class="om-in" aria-label="狀態"><option value="">選擇…</option>${PM_IX_GROUPS.map(g => `<option value="${esc(g.st)}">${esc(g.st)}</option>`).join('')}</select></label>
      <label>理由（改成已結案、往回走要寫）<input id="pmBatchWhy" class="om-in" type="text" maxlength="200" aria-label="理由"></label>
      <label>重要度<select id="pmBatchTier" class="om-in" aria-label="重要度"><option value="">選擇…</option>${[5, 4, 3, 2, 1].map(n => `<option value="${n}">${n}</option>`).join('')}<option value="0">未分級</option></select></label>
      ${isOwner() ? `<label>帶領人<select id="pmBatchWho" class="om-in" aria-label="帶領人"><option value="">選擇…</option>${Object.keys(DB.people || {}).map(k => `<option value="${esc(k)}">${esc(person(k))}</option>`).join('')}</select></label>` : ''}
      <button class="btn pri" type="button" data-pm-batch-apply ${bind('click', () => pmmBatchApply())}>套用到 ${picked.length} 個專案</button>
    </div>
  </aside>`;
}

function pmmBatchApply() {
  const rows = pmmRows().filter(r => S.pmMt.pick[r.key]);
  if (!rows.length) return;
  const val = id => {
    const el = getById(id);
    return el ? String(el.value || '').trim() : '';
  };
  const st = val('pmBatchSt');
  const why = val('pmBatchWhy');
  const tier = val('pmBatchTier');
  const who = isOwner() ? val('pmBatchWho') : '';
  if (!st && tier === '' && !who) return toast('先選要改的狀態、重要度或帶領人');
  const cfg = PM_ST.project;
  if (st && rows.some(r => pmCanEditProject(r.p) && r.p.status !== st && pmStatusMust(cfg, r.p, st)) && !why) return toast('改成已結案或往回走要寫理由');
  let skipped = 0;
  commit('update', '批次修改', rows.length + ' 個專案', () => {
    const eff = [];
    rows.forEach(r => {
      const p = r.p;
      if (!pmCanEditProject(p)) {
        skipped++;
        return;
      }
      if (st && p.status !== st) {
        const from = p.status;
        p.status = st;
        pmStatusRecord(p.id, { kind: '專案', ent: 'project', ref: p.id, name: p.t, from, to: st, reason: why });
        eff.push(`${esc(p.t)}：${esc(from)} → <b>${esc(st)}</b>`);
      }
      if (tier !== '' && Number(p.tier || 0) !== Number(tier)) {
        p.tier = Number(tier) || 0;
        eff.push(`${esc(p.t)}：重要度 → ${p.tier || '未分級'}`);
      }
      if (who && p.owner !== who) {
        p.owner = who;
        eff.push(`${esc(p.t)}：帶領人 → ${esc(person(who))}`);
      }
    });
    return eff.length ? eff : ['沒有需要改的'];
  });
  S.pmMt.pick = {};
  if (skipped) toast(skipped + ' 個專案不是你帶的，已略過');
  render();
}

/* ---------- 狀態小視窗：專案狀態多一段「會一起發生」 ---------- */
function pmmProjectEffects(p, to) {
  if (!p || !to || to === p.status) return [];
  const out = [];
  const cyc = pmCycles(p.id).find(c => c.status === 'ACTIVE');
  const pending = pmLinked(p.id).filter(x => !x.done).length;
  const ms = pmMilestones(p.id).filter(m => m.state !== 'done').length;
  if (to === '已結案') {
    if (cyc) out.push(pmCycleName(cyc) + '還是「進行中」，要另外在計劃把它轉成已驗收或已結案');
    if (ms) out.push(ms + ' 個里程碑還沒達成（不擋結案）');
    if (pending) out.push('還有 ' + pending + ' 件待處理任務（不擋結案）');
    const unfiled = pmUnfiled(p.id).length;
    if (unfiled) out.push('收件匣仍有 ' + unfiled + ' 檔待整理（不擋結案）');
    out.push('從「進行與洽談」移到「已結案」');
  } else if (to === '驗收中') {
    if (ms) out.push(ms + ' 個里程碑還沒達成');
    out.push('總表移到「驗收中」分組');
  } else {
    out.push('總表移到「' + to + '」分組');
  }
  out.push('專案的狀態紀錄多一筆（備註串看得到）');
  return out;
}
const pmmBasePopPaint = pmPopPaint;
pmPopPaint = function () {
  pmmBasePopPaint();
  const st = PM.pop;
  if (!st || st.ent !== 'project') return;
  const eff = pmmProjectEffects(P(st.id), st.to);
  const foot = getById('pmPop') && getById('pmPop').querySelector('.pm-pop-f');
  if (eff.length && foot) foot.insertAdjacentHTML('beforebegin', `<div class="pm-pop-eff"><span class="pm-eyebrow">會一起發生</span>${eff.map(t => `<div>${esc(t)}</div>`).join('')}</div>`);
};

/* ------------------------------------------------------------------ */
/* 左樹：總表／我的專案／承諾／文件庫＋依狀態分組的專案                    */
/* ------------------------------------------------------------------ */
function pmTree() {
  const onIndex = S.wb === 'project' && S.pmList;
  const item = (label, count, on, fn, attrs, warn) =>
    `<button type="button" class="om-ti${on ? ' on' : ''}" ${attrs || ''} ${bind('click', () => fn())}><span>${esc(label)}</span>${
      count === '' || count == null ? '' : `<em class="${warn ? 'warn' : ''}">${esc(String(count))}</em>`
    }</button>`;
  const toIndex = chip => {
    S.pmMt.chip = chip;
    S.pmMt.pick = {};
    if (S.wb !== 'project') nav('project', 0);
    pmList();
  };
  const open = DB.projects.filter(p => !pmIsClosed(p));
  const mine = DB.projects.filter(pmmChipTest('mine'));
  const head =
    `<div class="om-th">專案</div>` +
    item('總表', open.length, onIndex && S.pmMt.chip !== 'mine', () => toIndex('open'), 'data-pm-tree="index"') +
    item('我的專案', mine.length, onIndex && S.pmMt.chip === 'mine', () => toIndex('mine'), 'data-pm-tree="mine"') +
    item('承諾', (DB.commitments || []).length, S.wb === 'commit', () => nav('commit', 0), 'data-pm-tree="commit"') +
    item('文件庫', '', false, () => openFiles(), 'data-pm-tree="files"');
  const groups = PM_IX_GROUPS.filter(g => g.st !== '已結案' || S.pmMt.chip === 'closed' || S.pmMt.chip === 'all' || (P(S.proj) || {}).status === '已結案')
    .map(g => {
      const list = DB.projects
        .filter(p => pmGroupOf(p) === g)
        .map(p => ({ p }))
        .sort(pmIxSort);
      if (!list.length) return '';
      return (
        `<div class="om-th">${esc(g.st)}</div>` +
        list
          .map(({ p }) => {
            const here = S.wb === 'project' && !S.pmList && S.proj === p.id;
            const n = pmIsClosed(p) ? 0 : pmLinked(p.id).filter(x => !x.done).length;
            const sub = here
              ? `<div class="om-sub pm-tree-sub">${PM_TABS.map((t, i) => {
                  const b = pmTabBadge(t[0], p);
                  return item(t[1], b || '', S.tab === i, () => pmTab(i), `data-pm-tree-tab="${esc(t[0])}"`);
                }).join('')}</div>`
              : '';
            return item(p.t, n || '', here, () => pmOpen(p.id), `data-pm-tree-proj="${esc(p.id)}" title="${esc(p.t)}"`) + sub;
          })
          .join('')
      );
    })
    .join('');
  return `<nav class="om-tree pm-tree" aria-label="專案">${head}${groups}</nav>`;
}

const pmmBaseProject = VIEWS.project;
VIEWS.project = tab => {
  const body = pmmBaseProject(tab);
  if (!DB.projects.length) return body;
  return `<div class="op-shell pm-mshell">${pmTree()}<div class="op-main">${body}</div></div>`;
};

/* 分頁上的數字：任務＝還沒完成的相關任務；備註＝待確認的 AI 備註。 */
const pmmBaseBadge = pmTabBadge;
pmTabBadge = function (key, p) {
  if (!p) return 0;
  if (key === 'tasks') return pmLinked(p.id).filter(x => !x.done).length;
  if (key === 'notes') return pmmNotes(p).filter(n => n.type === 'ai' && !n.verdict).length;
  return pmmBaseBadge(key, p);
};

/* ------------------------------------------------------------------ */
/* P-07 任務                                                           */
/* ------------------------------------------------------------------ */
const PM_TK_F = [
  ['open', '未完成', x => !x.done],
  ['mine', '我的', x => !x.done && x.who.includes(DB.me)],
  ['review', '等審核', x => x.kind === 'review' && x.issue && x.issue.reviewResult === 'IN_REVIEW'],
  ['all', '全部', () => true]
];
const PM_TK_GROUPS = [
  ['done', '完成與否'],
  ['owner', '負責人'],
  ['status', '狀態'],
  ['ms', '里程碑'],
  ['src', '來源']
];

function pmmTaskRows(p) {
  const tk = S.pmTk;
  const all = pmLinked(p.id);
  const test = (PM_TK_F.find(f => f[0] === tk.f) || PM_TK_F[0])[2];
  const q = (tk.q || '').trim().toLowerCase();
  const rows = all
    .filter(test)
    .filter(x => !tk.src || PM_SRC_GROUP[x.kind] === tk.src)
    .filter(x => !tk.who || x.who.includes(tk.who))
    .filter(x => !q || (x.title + ' ' + x.src.label + ' ' + x.srcText).toLowerCase().includes(q));
  const g = tk.group;
  rows.forEach(x => {
    x.group = g === 'owner' ? x.who[0] || '' : g === 'status' ? x.st.label : g === 'ms' ? x.ms || '' : g === 'src' ? PM_SRC_GROUP[x.kind] : x.done ? 'done' : 'open';
  });
  let groups;
  if (g === 'owner') groups = [...Object.keys(DB.people).map(k => ({ k, label: person(k) })), { k: '', label: '未指派' }];
  else if (g === 'status' || g === 'ms' || g === 'src') groups = [...new Set(rows.map(x => x.group))].map(k => ({ k, label: k || (g === 'ms' ? '未掛里程碑' : '—') }));
  else groups = [
    { k: 'open', label: '未完成' },
    { k: 'done', label: '已完成' }
  ];
  return { all, rows, groups };
}

const PM_TK_COLS = [
  { k: 'ck', label: '', type: 'html', w: '30px', get: x => pmmCheck(x) },
  { k: 'title', label: '任務', type: 'text', get: x => x.title, sub: x => x.note },
  { k: 'src', label: '來源', type: 'html', w: '118px', get: x => pmmSrc(x) },
  // 里程碑只顯示代號（M03），全名在 hover；期限欄不被裁切（第 10 輪稽核）。
  { k: 'ms', label: '里程碑', type: 'html', w: '64px', opt: true, get: x => `<span class="${x.ms ? '' : 'ssot-dim'}" title="${esc(x.ms)}">${esc(x.ms ? (String(x.ms).match(/^M\d+/) || [pmCut(x.ms, 4)])[0] : '未掛')}</span>` },
  { k: 'who', label: '負責', type: 'html', w: '96px', get: x => (x.issue ? pmOwnerBtn(x.issue) + ' ' + esc(x.issue.owner ? person(x.issue.owner) : '未指派') : ssotCell({ type: 'person', get: () => x.who }, x, 'pmTk')) },
  { k: 'st', label: '狀態', type: 'status', w: '120px', get: x => x.st, pop: x => x.pop },
  { k: 'due', label: '期限', type: 'date', w: '60px', get: x => x.due, tone: x => (x.late ? 'danger' : '') }
];

PMV.tasks = function (p) {
  if (!p) return '';
  const tk = S.pmTk;
  const { all, rows, groups } = pmmTaskRows(p);
  const chips = PM_TK_F.map(([k, label, test]) => ({
    label,
    count: all.filter(test).length,
    on: tk.f === k,
    onClick: () => {
      tk.f = k;
      render();
    }
  }));
  const srcs = ['計劃', '營運', '日誌', '會議'];
  const drops = [
    {
      label: '來源',
      value: tk.src,
      valueLabel: tk.src,
      options: [{ v: '', label: '全部' }, ...srcs.map(s => ({ v: s, label: s, hint: String(all.filter(x => PM_SRC_GROUP[x.kind] === s).length) }))],
      onPick: v => {
        tk.src = v;
        render();
      }
    },
    {
      label: '負責人',
      value: tk.who,
      valueLabel: tk.who ? person(tk.who) : '',
      options: [{ v: '', label: '全部' }, ...Object.keys(DB.people).map(k => ({ v: k, label: person(k) }))],
      onPick: v => {
        tk.who = v;
        render();
      }
    },
    {
      label: '分組',
      value: tk.group === 'done' ? '' : tk.group,
      valueLabel: (PM_TK_GROUPS.find(x => x[0] === tk.group) || [])[1],
      options: PM_TK_GROUPS.map(([v, label]) => ({ v: v === 'done' ? '' : v, label })),
      onPick: v => {
        tk.group = v || 'done';
        render();
      }
    }
  ];
  const sel = all.find(x => x.key === tk.sel) || null;
  const view = pmSub('tasks');
  const table = ssotTable({
    id: 'pmTk',
    label: p.t + ' 的任務',
    cols: PM_TK_COLS,
    rows,
    groups,
    selected: tk.sel,
    compact: tk.side === 'insp' && !!sel,
    empty: all.length ? '沒有符合篩選的任務' : '這個專案還沒有任務。在下面打一行字、按 Enter 就建立一件',
    // 第 25 輪 G-17：表格最下面的「＋」列（共用元件，見 inline-forms.source.js），取代表格上方的快速新增框。
    // 安全線 H2：只能檢視的成員不能在專案裡新增任務（伺服器 applyIssue 同一條）
    addRow: typeof ifAddRowHtml === 'function' && pmCanLinkTo(p) ? pmmAddRow(p) : undefined,
    // 第 25 輪 G-17：列尾「…」→ 刪除 → 貼著的確認浮層（軟刪除，30 天內可還原）。只有改得動這筆的人有入口。
    rowAction: typeof ifConfirm === 'function' ? { label: '刪除', can: x => !!x.issue && pmdCanDelIssue(x.issue), run: (x, el) => pmmDeleteTask(x.issue, el) } : undefined,
    onRow: (x, how) => {
      tk.sel = x.key;
      if (how && how.open) tk.side = 'insp';
      render();
    }
  });
  const quick = `<div class="pm-quick pm-tk-quick">${svg('plus', 12)}<input type="text" data-pm-tk-quick aria-label="新增任務" placeholder="新增任務，Enter 建立（@ 指派、# 掛里程碑）" ${bind('keydown', (event, element) =>
    pmmQuickKey(event, element, p)
  )}></div>`;
  // 看板照 after 佔滿寬度（右側面板收起；點卡片切回表格的檢查器看）。
  const board = view === 'board';
  return `<div class="ssot-split${board ? '' : ' open'} pm-tk"><div class="ssot-main">
    <div class="om-head"><div><h3 class="om-title">任務</h3><div class="ssot-cap">這個專案的所有任務：計劃、營運、日誌、會議、聊天來的都在這裡</div></div>
      ${/* 安全線 H2 畫面複驗 B1：只能檢視的成員沒有新增任務的入口（伺服器 applyIssue 同一條） */ pmCanLinkTo(p) ? `<button type="button" class="btn pri" ${bind('click', () => {
        const el = root.querySelector('[data-pm-tk-quick]');
        if (el) el.focus();
      })}>${svg('plus', 13)} 新增任務</button>` : ''}</div>
    ${ssotFilters({
      id: 'pmTk',
      chips,
      drops,
      search: {
        value: tk.q,
        placeholder: '找任務',
        onInput: v => {
          tk.q = v;
          render();
        }
      }
    })}
    ${view === 'table' ? (typeof ifAddRowHtml === 'function' || !pmCanLinkTo(p) ? table : quick + table) : view === 'board' ? pmmTaskBoard(p, rows) : pmmTaskCal(p, rows)}
  </div>${board ? '' : pmmTaskSide(p, sel)}</div>`;
};

/** 快速新增：Enter 建立；@名字 指派、#里程碑 掛上（沒寫就是我、不掛）。 */
function pmmQuickKey(e, el, p) {
  if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
  e.preventDefault();
  let text = String(el.value || '').trim();
  if (!text) return;
  if (!pmCanLinkTo(p)) return deny();
  let owner = DB.me;
  let msId = '';
  text = text.replace(/@(\S+)/g, (m, name) => {
    const k = Object.keys(DB.people).find(x => x === name.toLowerCase() || person(x) === name || person(x).toLowerCase().startsWith(name.toLowerCase()));
    if (!k) return m;
    owner = k;
    return '';
  });
  text = text.replace(/#(\S+)/g, (m, name) => {
    const ms = pmMilestones(p.id).find(x => x.title === name || x.title.startsWith(name) || x.title.split(/\s+/)[0] === name);
    if (!ms) return m;
    msId = ms.id;
    return '';
  });
  const title = text.replace(/\s+/g, ' ').trim();
  if (!title) return;
  if (owner !== DB.me && !isOwner() && p.owner !== DB.me) return toast('只有負責人或這個專案的帶領人可以指派給別人');
  runtime._afterRender = () => {
    const again = root.querySelector('[data-pm-tk-quick]');
    if (again) again.focus();
  };
  commit('create', 'TODO', title, () => {
    DB.issues.unshift({
      id: nid('ISS'), t: title, p: p.id, owner, size: 'M', pri: 3, st: 'Todo', created: TODAY, started: '', done: '',
      blocker: '', exp: '', ev: 0, rel: [], cf: {}, sub: [], due: '', kind: 'TODO', msId, reviewer: '',
      reviewResult: '', reviewNote: '', reviewedAt: 0
    });
    return [`負責 <b>${esc(person(owner))}</b>`, msId ? '掛在 ' + esc((MS(msId) || {}).title || '') : '未掛里程碑'];
  });
}

/** 右側：關聯（從其他模組找任務掛上）｜檢查器。 */
function pmmTaskSide(p, sel) {
  const tk = S.pmTk;
  const tab = tk.side === 'ai' ? 'ai' : sel && tk.side === 'insp' ? 'insp' : 'link';
  const seg = `<span class="ssot-seg pm-side-seg">${[
    ['link', '關聯'],
    ['insp', '檢查器'],
    ['ai', 'AI']
  ]
    .map(
      ([k, nm]) => `<button type="button" class="${tab === k ? 'on' : ''}" aria-pressed="${tab === k}" ${bind('click', () => {
        tk.side = k;
        render();
      })}>${nm}</button>`
    )
    .join('')}</span>`;
  const body = tab === 'ai' ? `<div class="pmf-ai-off" data-pm-tk-ai><span class="ssot-chip muted">AI 未接上</span></div>` : tab === 'insp' && sel ? pmmTaskInsp(p, sel) : tab === 'insp' ? '<div class="ssot-dim pm-tk-none">先選一個任務</div>' : pmmLinkPanel(p);
  return `<aside class="ssot-insp pm-tk-side" aria-label="${tab === 'insp' ? '檢查器' : tab === 'ai' ? 'AI' : '關聯'}">${seg}${body}</aside>`;
}

function pmmTaskInsp(p, x) {
  const kv = (label, html) => (html ? `<dt>${esc(label)}</dt><dd>${html}</dd>` : '');
  const canUnlink = x.link && pmLinkCan(x.link, x.id);
  return `<div class="ssot-insp-crumb">${pmmSrc(x)}</div>
    <h4>${esc(x.title)}</h4>
    <dl class="ssot-kv">
      ${kv('狀態', pmmStatusCell(x, 'pmTkInsp'))}
      ${kv('來源', esc(x.srcText))}
      ${kv('負責', ssotCell({ type: 'person', get: () => x.who }, x, 'pmTkInsp'))}
      ${kv('期限', esc(x.due || '—'))}
      ${kv('里程碑', esc(x.ms))}
      ${kv('說明', esc(x.note))}
    </dl>
    <div class="pm-tk-acts"><button type="button" class="btn sm" ${bind('click', () => x.open())}>${svg('goto', 12)} 開原本那一筆</button>${
      canUnlink ? `<button type="button" class="btn sm" data-pm-unlink="${esc(x.key)}" ${bind('click', () => pmLinkSet(x.link, x.id, ''))}>${svg('x', 12)} 從這個專案拿掉</button>` : ''
    }</div>
    ${x.kind === 'meeting' ? '' : ssotNotes({ parent: x.id })}`;
}

/** 從其他模組找還沒掛到專案的任務：營運的活動、節奏、承諾；日誌的議題物件、今日議題。 */
function pmmLinkCandidates() {
  const out = [];
  const docText = d => (d.secs || []).map(sec => (sec.blocks || []).map(b => b.text || '').join(' ')).join(' ');
  (DB.occasions || []).filter(o => !o.projectId && !o.derivedFrom && PM_LINK.occasion.can(o)).forEach(o => out.push({ kind: 'occasion', id: o.id, title: o.title, src: '營運 · 活動 ' + pmmMd(o.onDate), body: [o.guests, o.place, o.recap, o.client].join(' '), client: o.client || '', due: o.onDate }));
  (DB.rhythms || []).filter(r => !r.projectId && r.active !== false && PM_LINK.rhythm.can(r)).forEach(r => out.push({ kind: 'rhythm', id: r.id, title: r.title, src: '營運 · 節奏', body: r.note || '' }));
  (DB.commitments || []).filter(c => !c.projectId && PM_LINK.commitment.can(c)).forEach(c => {
    const doc = (DB.docs || []).find(d => d.id === c.doc);
    out.push({ kind: 'commitment', id: c.id, title: c.t, src: '營運 · 承諾 ' + c.id, body: (doc ? doc.t : '') + ' ' + (c.note || ''), due: c.due });
  });
  (DB.docObjects || []).filter(d => agIs(d) && !agState(d).projectId && !agState(d).doneAt && PM_LINK.agenda.can(d)).forEach(d => out.push({ kind: 'agenda', id: d.id, title: docObjectName(d), src: '日誌 ' + pmmMd(d.day), body: docText(d) }));
  DB.todayIssues.filter(t => !t.projectId && !t.doneAt && PM_LINK.today.can(t)).forEach(t => out.push({ kind: 'today', id: t.id, title: typeof rqTodayText === 'function' ? rqTodayText(t) : t.text, src: '日誌 ' + pmmMd(t.day) + ' · 今日議題', body: '' }));
  return out;
}

/**
 * 「還沒掛到專案、可能屬於這裡」（P-07，第 10 輪）：規則比對專案名、客戶與目前階段／里程碑的關鍵字，
 * 每一筆附理由；按「掛上」才寫（PM_LINK 同一條權限）。AI 版由伺服器補（c.ai＝{ reason }），這裡不呼叫模型。
 * 這個專案自己頻道裡、還沒轉成任務的待辦訊息也列進來（按了走「轉任務」）。
 */
function pmmLinkTokens(p) {
  const short = String(p.t || '').split('·')[0].trim();
  const client = String(p.client || '').trim();
  const names = [...new Set([short, client].filter(t => t.length >= 2))];
  const words = new Set();
  const stage = typeof pmCurrentStage === 'function' ? pmCurrentStage(p.id) : null;
  if (stage && stage.stage && stage.stage.label) words.add(String(stage.stage.label).replace(/期$/, ''));
  pmMilestones(p.id)
    .filter(m => m.state !== 'done')
    .forEach(m => String(m.title || '').split(/\s+/).forEach(w => w.length >= 2 && !/^M\d+$/.test(w) && words.add(w.replace(/^內部/, ''))));
  return { names, words: [...words].filter(w => w.length >= 2) };
}
function pmmLinkMatch(p, tokens, c) {
  const text = c.title + ' ' + (c.body || '');
  // 客戶全名對不上時，用中文名的末兩字（印刷業柏翰 → 柏翰）；英文名不截（「…SSOT」截成「OT」會亂中）。
  const han = t => /^[\u4e00-\u9fff]{3,}$/.test(t);
  const named = tokens.names.filter(t => text.includes(t) || (han(t) && text.includes(t.slice(-2))));
  const sameClient = !!c.client && !!p.client && c.client === p.client;
  if (!named.length && !sameClient) return null;
  const hits = [...new Set([...named.map(t => (text.includes(t) ? t : t.slice(-2))), ...tokens.words.filter(w => text.includes(w))])];
  return { score: named.length * 3 + hits.length + (sameClient ? 3 : 0), reason: sameClient ? '客戶相同' : '提到「' + hits.slice(0, 3).join('」「') + '」' };
}
function pmmLinkSuggest(p) {
  const tokens = pmmLinkTokens(p);
  const out = pmmLinkCandidates()
    .map(c => ({ c, m: c.ai ? { score: 99, reason: c.ai.reason } : pmmLinkMatch(p, tokens, c) }))
    .filter(x => x.m)
    .sort((a, b) => b.m.score - a.m.score)
    .map(x => ({ ...x.c, reason: x.m.reason, ai: !!x.c.ai }));
  const chans = (DB.chatChannels || []).filter(ch => ch.projectId === p.id);
  (DB.chatMessages || [])
    .filter(m => chans.some(ch => ch.id === m.channelId) && !(m.meta && m.meta.taskId) && m.type !== 'status' && /再催|記得|要|請|補|寄|安排|確認|週[一二三四五]/.test(m.text || ''))
    .sort((a, b) => (b.at || 0) - (a.at || 0))
    .slice(0, 3)
    .forEach(m => {
      const ch = chans.find(c => c.id === m.channelId);
      out.push({ kind: 'chat', id: m.id, title: person(m.w) + '：' + pmCut(m.text, 24), src: '聊天 · ' + (ch && ch.kind === 'MAIN' ? '主頻道' : (ch && ch.name) || '') + ' ' + pmmMd(pmDay(m.at)), reason: '可轉任務' });
    });
  return out;
}

function pmmLinkPanel(p) {
  const tk = S.pmTk;
  if (!pmCanLinkTo(p)) return `<div class="ssot-dim pm-tk-none">你沒有整理這個專案的權限，不能把任務掛進來。</div>`;
  const q = (tk.find || '').trim().toLowerCase();
  const card = c => `<div class="pm-cand${c.reason ? ' sug' : ''}" data-pm-cand="${esc(c.kind + ':' + c.id)}">${c.reason ? `<span class="pm-cand-ic${c.ai ? ' ai' : ''}">${svg(c.ai ? 'sparkles' : 'arrowin', 13)}</span>` : ''}<div class="pm-cand-b"><b>${esc(c.title)}</b><span>${esc(
    c.reason ? c.src + ' · ' + c.reason : c.src
  )}</span></div><button type="button" class="btn sm pri" ${bind('click', () => (c.kind === 'chat' ? pmChatPromote(c.id) : pmLinkSet(c.kind, c.id, p.id)))}>${c.kind === 'chat' ? '轉任務' : '掛上'}</button></div>`;
  const sug = pmmLinkSuggest(p);
  const sugRows = sug.slice(0, 6).map(card).join('');
  const list = q ? pmmLinkCandidates().filter(c => (c.title + ' ' + c.src + ' ' + (c.body || '')).toLowerCase().includes(q)) : [];
  const rows = list.slice(0, 12).map(card).join('');
  return `<div class="pm-link-h"><b>還沒掛到專案、可能屬於這裡</b></div>
    <div class="ssot-dim pm-link-sub">依名稱、客戶與日誌內容比對；按「掛上」才會改</div>
    <div class="pm-cands" data-pm-sugs>${sugRows || '<div class="ssot-dim pm-tk-none">沒有比對到可能屬於這裡的任務</div>'}</div>
    <div class="pm-link-h"><b>從其他模組找任務</b></div>
    <label class="ssot-fs pm-cand-q">${svg('search', 13)}<input type="search" data-ssot-search="pmTkFind" value="${esc(tk.find || '')}" placeholder="搜尋營運、日誌的任務" aria-label="搜尋營運、日誌的任務" ${bind('input', (event, element) => {
      if (event.isComposing) return;
      ssotSearchInput('pmTkFind', element, { onInput: v => ((tk.find = v), render()) });
    })}></label>
    ${q ? `<div class="pm-cands">${rows || '<div class="ssot-dim pm-tk-none">找不到符合的任務</div>'}${list.length > 12 ? `<div class="ssot-dim pm-tk-none">還有 ${list.length - 12} 筆，打字縮小範圍</div>` : ''}</div>` : ''}
    <div class="pm-link-h"><b>掛上之後</b></div>
    <div class="pm-link-note">任務留在原本的模組，同一筆資料多一個「專案」欄；在營運或日誌改狀態，這裡同時變。</div>`;
}


/* ------------------------------------------------------------------ */
/* 第 10 輪：P-01 看板／時間軸、P-07 任務看板／日曆                      */
/* ------------------------------------------------------------------ */
/** 拖曳：記住拖的是哪一筆；放下時走同一個狀態視窗（理由、連動），不直接改。 */
const PMM_DRAG = { key: '', from: '' };
const pmmDragAttrs = (key, from) =>
  `draggable="true" ${bind('dragstart', event => {
    PMM_DRAG.key = key;
    PMM_DRAG.from = from;
    if (event.dataTransfer) event.dataTransfer.setData('text/plain', key);
  })}`;
const pmmDropAttrs = onDrop =>
  `${bind('dragover', (event, element) => {
    event.preventDefault();
    element.classList.add('drop');
  })} ${bind('dragleave', (event, element) => element.classList.remove('drop'))} ${bind('drop', (event, element) => {
    event.preventDefault();
    element.classList.remove('drop');
    if (PMM_DRAG.key) onDrop(PMM_DRAG.key, PMM_DRAG.from, element);
    PMM_DRAG.key = '';
  })}`;

/** 專案看板：依狀態分欄（PM_IX_GROUPS 順序）；拖到另一欄開專案的狀態小視窗、預選那一欄。 */
function pmmBoard(rows) {
  const groups = PM_IX_GROUPS.filter(g => rows.some(r => (r.p.status || '商機') === g.st) || g.st !== '已結案');
  const drop = st => (key, from, el) => {
    const p = P(key);
    if (!p || (p.status || '商機') === st) return;
    if (!pmCanEditProject(p)) return deny();
    pmStatusOpen(el, 'project', p.id);
    if (PM.pop && PM.pop.id === p.id) {
      PM.pop.to = st;
      pmPopPaint();
    }
  };
  return `<div class="pmm-board" data-pmm-board>${groups
    .map(g => {
      const list = rows.filter(r => (r.p.status || '商機') === g.st);
      return `<section class="pmm-col" data-pmm-col="${esc(g.st)}" ${pmmDropAttrs(drop(g.st))}><header><span class="ssot-st ${PM_ST_TONE[g.st] || 'muted'}">${esc(g.st)}</span><em>${list.length}</em></header>${list
        .map(r => {
          const n = pmIsClosed(r.p) ? 0 : pmLinked(r.p.id).filter(x => !x.done).length;
          return `<button type="button" class="pmm-card" data-pmm-card="${esc(r.p.id)}" ${pmIsClosed(r.p) || !pmCanEditProject(r.p) ? '' : pmmDragAttrs(r.p.id, g.st)} ${bind('click', () => pmOpen(r.p.id))}><b>${esc(r.p.t)}</b><span class="ssot-dim">${esc(r.p.client || '未填客戶')}</span>${
            r.p.next ? `<span class="pmm-card-n">${esc(pmCut(r.p.next, 28))}</span>` : ''
          }<span class="pmm-card-f">${n ? `<span class="ssot-chip warn">${n} 件</span>` : ''}<span class="pmd-sp"></span>${r.p.owner ? av(r.p.owner) : ''}</span></button>`;
        })
        .join('') || '<div class="ssot-dim pm-tk-none">—</div>'}</section>`;
    })
    .join('')}</div>`;
}

/** 專案時間軸：每個專案一列，每一期一條（起訖），今天一條紅線。 */
function pmmTimeline(rows) {
  const spans = rows.map(r => ({ r, cycles: pmCycles(r.p.id).filter(c => c.startOn && c.endOn) }));
  const days = spans.flatMap(x => x.cycles.flatMap(c => [c.startOn, c.endOn])).concat([TODAY]).sort();
  const t0 = Date.parse(days[0]) - 7 * 864e5;
  const t1 = Date.parse(days[days.length - 1]) + 14 * 864e5;
  const pct = d => (((Date.parse(d) - t0) / (t1 - t0)) * 100).toFixed(2) + '%';
  const months = [];
  for (let d = new Date(t0); d.getTime() < t1; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    const first = new Date(d.getFullYear(), d.getMonth(), 1);
    if (first.getTime() >= t0) months.push(`<span style="left:${pct(pmDay(first.getTime()))}">${first.getMonth() + 1} 月</span>`);
  }
  const lines = spans
    .map(
      ({ r, cycles }) => `<div class="pmm-tl-r" data-pmm-tl="${esc(r.p.id)}"><button type="button" class="pmm-tl-n" ${bind('click', () => pmOpen(r.p.id))}><b>${esc(r.p.t)}</b><span class="ssot-dim">${esc(r.p.status || '商機')}</span></button><div class="pmm-tl-lane">${
        cycles.length
          ? cycles
              .map(c => `<span class="pmm-tl-bar ${PM_ST_TONE[r.p.status] || 'muted'}" style="left:${pct(c.startOn)};width:calc(${pct(c.endOn)} - ${pct(c.startOn)})" title="${esc(pmCycleName(c) + ' ' + c.startOn + ' → ' + c.endOn)}">${esc(pmCycleName(c))}</span>`)
              .join('')
          : '<span class="ssot-dim pmm-tl-none">未分期</span>'
      }<i class="pmm-tl-now" style="left:${pct(TODAY)}" aria-hidden="true"></i></div></div>`
    )
    .join('');
  return `<div class="pmm-tl" data-pmm-time><div class="pmm-tl-r head"><span></span><div class="pmm-tl-lane pmm-tl-m">${months.join('')}</div></div>${lines}</div>`;
}

/** 任務看板欄：未開始／進行中／審核中／已完成。 */
const PM_KB = [
  ['todo', '未開始', 'muted'],
  ['doing', '進行中', 'pri'],
  ['review', '審核中', 'warn'],
  ['done', '已完成', 'ok']
];
function pmmKbCol(x) {
  if (x.done) return 'done';
  if (x.kind === 'review' || /審核|退回/.test(x.st.label)) return 'review';
  if (/進行中|履行中|今天/.test(x.st.label) || x.st.tone === 'pri') return 'doing';
  return 'todo';
}
function pmmKbSub(x) {
  if (x.kind === 'review' && x.issue) {
    if (x.issue.reviewResult === 'CHANGES_REQUESTED') return { text: '已退回 · 重新送審', tone: '' };
    if (x.issue.reviewResult === 'IN_REVIEW') return { text: '等 ' + person(x.issue.reviewer || '') + (x.due ? ' · ' + pmmMd(x.due) : ''), tone: '' };
  }
  const late = x.late || (!x.done && /^\d{4}-\d{2}-\d{2}$/.test(x.due || '') && x.due < TODAY);
  if (late) return { text: String(x.src.label).split(' · ')[0] + ' · 逾期 ' + pmmLateDays(x.due) + ' 天', tone: 'danger' };
  const day = x.due || (x.done && x.issue && x.issue.done) || '';
  return { text: [x.done ? '' : x.src.label, day ? pmmMd(day) : ''].filter(Boolean).join(' · ') || x.src.label, tone: '' };
}
/** 放下：完成欄＝勾完成（有完成勾的才行）；其他欄開那一筆原本的狀態視窗。審核欄只有審核人能拖出去。 */
function pmmKbDrop(p, key, from, to, el) {
  const x = pmLinked(p.id).find(y => y.key === key);
  if (!x || from === to) return;
  if (from === 'review' && x.issue && x.issue.reviewer && x.issue.reviewer !== DB.me && !isOwner()) return toast('審核中的任務只有審核人能拖出去');
  if (to === 'done' && x.check && !x.done) {
    if (!x.check.can) return deny();
    return x.check.toggle(el);
  }
  if (x.pop && typeof x.pop.open === 'function') return x.pop.open(el);
  if (x.pop && x.pop.options) return ssotStatusPop(el, x.pop);
  toast('這一筆到原本的地方改狀態');
}
function pmmTaskBoard(p, rows) {
  const tk = S.pmTk;
  return `<div class="pmm-board pm-kb" data-pm-kb>${PM_KB.map(([k, label, tone]) => {
    const list = rows.filter(x => pmmKbCol(x) === k);
    return `<section class="pmm-col" data-pm-kb-col="${k}" ${pmmDropAttrs((key, from, el) => pmmKbDrop(p, key, from, k, el))}><header><span class="ssot-st ${tone}">${label}</span><em>${list.length}</em></header>${list
      .map(x => {
        const sub = pmmKbSub(x);
        return `<button type="button" class="pmm-card${tk.sel === x.key ? ' on' : ''}" data-pm-kb-card="${esc(x.key)}" ${pmmDragAttrs(x.key, k)} ${bind('click', () => {
          tk.sel = x.key;
          tk.side = 'insp';
          pmGo('tasks', 'table');
        })}><b>${esc(x.title)}</b><span class="pmm-card-s ${sub.tone ? 'ssot-danger-t' : 'ssot-dim'}">${esc(sub.text)}</span><span class="pmm-card-f"><span class="pmd-sp"></span>${x.who[0] ? av(x.who[0]) : ''}</span></button>`;
      })
      .join('') || '<div class="ssot-dim pm-tk-none">—</div>'}</section>`;
  }).join('')}</div>`;
}
/** 任務日曆：這個月，依期限放進格子；點一筆開檢查器。 */
function pmmTaskCal(p, rows) {
  const tk = S.pmTk;
  const base = new Date(TODAY + 'T00:00:00');
  const first = new Date(base.getFullYear(), base.getMonth(), 1);
  const startPad = first.getDay();
  const daysIn = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < startPad; i++) cells.push('<div class="pm-cal-d off"></div>');
  for (let d = 1; d <= daysIn; d++) {
    const ds = pmDay(new Date(base.getFullYear(), base.getMonth(), d).getTime());
    const list = rows.filter(x => x.due === ds);
    cells.push(
      `<div class="pm-cal-d${ds === TODAY ? ' today' : ''}" data-pm-cal="${ds}"><span class="pm-cal-n">${d}</span>${list
        .map(x => `<button type="button" class="pm-cal-t ${x.done ? 'done' : x.late ? 'late' : ''}" ${bind('click', () => ((tk.sel = x.key), (tk.side = 'insp'), render()))} title="${esc(x.title)}">${esc(pmCut(x.title, 10))}</button>`)
        .join('')}</div>`
    );
  }
  const none = rows.filter(x => !x.due || x.due.slice(0, 7) !== TODAY.slice(0, 7)).length;
  return `<div class="pm-cal" data-pm-cal-view><div class="pm-cal-h">${base.getFullYear()} 年 ${base.getMonth() + 1} 月</div><div class="pm-cal-g">${'日一二三四五六'
    .split('')
    .map(w => `<span class="pm-cal-w">${w}</span>`)
    .join('')}${cells.join('')}</div>${none ? `<div class="ssot-dim pm-tk-none">另有 ${none} 件沒有這個月的期限</div>` : ''}</div>`;
}

/* ------------------------------------------------------------------ */
/* P-18 備註                                                           */
/* ------------------------------------------------------------------ */
const pmmNoteTime = n => Date.parse((n.day || TODAY) + 'T' + String(n.ts || '00:00:00').slice(0, 8)) || 0;

/** 這個專案的備註串：人／AI 的備註（沿用留言）＋專案的狀態變更紀錄。新的在前，釘選的最前。 */
function pmmNotes(p) {
  const notes = ssotNotesOf(p.id);
  const out = [];
  notes.forEach(n => {
    if (n.aiRef) return; // 對 AI 備註的採用／修改／隱藏，畫在那一則 AI 備註上
    if (n.aiNote) {
      const v = ssotVerdictOf(n);
      out.push({ type: 'ai', n, at: pmmNoteTime(n), verdict: v ? v.verdict : '', edited: v && v.verdict === 'applied' && !/^採用 AI 備註：/.test(v.x || '') ? v.x : '' });
    } else if (ssotIsChange(n)) out.push({ type: 'status', n, at: pmmNoteTime(n) });
    else out.push({ type: 'human', n, at: pmmNoteTime(n), pin: !!n.pin });
  });
  pmStatusLog(p.id).forEach(m => out.push({ type: 'status', m, at: m.at || 0 }));
  return out.sort((a, b) => Number(!!b.pin) - Number(!!a.pin) || b.at - a.at);
}

const PM_NT_F = [
  ['all', '全部', () => true],
  ['human', '人寫的', x => x.type === 'human'],
  ['ai', 'AI', x => x.type === 'ai'],
  ['status', '狀態紀錄', x => x.type === 'status'],
  ['pin', '釘選', x => !!x.pin]
];

function pmmNoteAbout(n) {
  const ref = (n.refs || [])[0];
  if (!ref) return '專案';
  if (ref.ty === 'issue') return '任務 · ' + ((ISS(ref.rid) || {}).t || ref.rid);
  if (ref.ty === 'asset') {
    const f = pmmProjectFiles(P(n.parent) || { id: n.parent }).find(x => x.ref === ref.rid);
    return '檔案 · ' + (f ? f.name : ref.rid);
  }
  return ref.rid;
}

/** 這個專案的檔案（雲端已讀到的＋系統上傳），給備註的「# 關聯檔案」與「關於」用。 */
function pmmProjectFiles(p) {
  const out = [];
  const cloud = typeof PMC !== 'undefined' && PMC[p.id] && PMC[p.id].data ? PMC[p.id].data.files : [];
  (cloud || []).forEach(f => f.ref && out.push({ ref: f.ref, name: f.name }));
  (typeof pmAssets === 'function' ? pmAssets(p.id) : []).forEach(a => out.push({ ref: a.id, name: a.displayName || a.name }));
  return out;
}

/* 寫備註：# 關聯任務／檔案、/ 叫 AI（AI 未接上時選單只顯示「AI 未接上」，不送出）。 */
const PM_NT_SLASH = [
  ['/摘要', '摘要這個專案最近的進度'],
  ['/找來源', '找出這件事在日誌或對話的出處'],
  ['/下一步', '建議下一步']
];
function pmmNoteMenu(p, el) {
  const box = getById('pmNtMenu');
  if (!box) return;
  const before = String(el.value || '').slice(0, el.selectionStart == null ? el.value.length : el.selectionStart);
  const hash = before.match(/(?:^|\s)#([^\s#]*)$/);
  const slash = before.match(/(?:^|\s)\/([^\s/]*)$/);
  if (hash) {
    const q = hash[1].toLowerCase();
    const items = [
      ...pmTasks(p.id)
        .filter(t => t.st !== 'Done')
        .map(t => ({ ty: 'issue', rid: t.id, label: '任務 · ' + t.t })),
      ...pmmProjectFiles(p).map(f => ({ ty: 'asset', rid: f.ref, label: '檔案 · ' + f.name }))
    ]
      .filter(x => !q || x.label.toLowerCase().includes(q))
      .slice(0, 8);
    box.hidden = !items.length;
    box.innerHTML = items
      .map((x, i) => `<button type="button" class="ssot-mi${i === 0 ? ' on' : ''}" role="option" data-pm-nt-ref="${esc(x.ty + ':' + x.rid)}" ${bind('mousedown', event => {
        event.preventDefault();
        pmmNotePickRef(el, x, hash[0].length - (hash[0].startsWith('#') ? 0 : 1));
      })}>${esc(pmCut(x.label, 34))}</button>`)
      .join('');
    S.pmNt.menu = items.length ? { kind: 'hash', first: items[0], len: hash[0].length - (hash[0].startsWith('#') ? 0 : 1) } : null;
    return;
  }
  if (slash) {
    box.hidden = false;
    box.innerHTML = `<div class="pm-nt-ai-off"><span class="ssot-chip muted">AI 未接上</span></div>${PM_NT_SLASH.map(([k, d]) => `<div class="ssot-mi off" aria-disabled="true"><b>${esc(k)}</b> <span class="ssot-dim">${esc(d)}</span></div>`).join('')}`;
    S.pmNt.menu = { kind: 'slash' };
    return;
  }
  box.hidden = true;
  box.innerHTML = '';
  S.pmNt.menu = null;
}
function pmmNotePickRef(el, x, len) {
  const at = el.selectionStart == null ? el.value.length : el.selectionStart;
  const name = x.label.replace(/^(任務|檔案) · /, '');
  el.value = el.value.slice(0, at - len) + '#' + name + ' ' + el.value.slice(at);
  S.pmNt.about = x.ty === 'asset' ? 'asset:' + x.rid : x.rid;
  const sel = getById('pmNtAbout');
  if (sel) {
    if (![...sel.options].some(o => o.value === S.pmNt.about)) sel.insertAdjacentHTML('beforeend', `<option value="${esc(S.pmNt.about)}">${esc(pmCut(x.label, 24))}</option>`);
    sel.value = S.pmNt.about;
  }
  const box = getById('pmNtMenu');
  if (box) (box.hidden = true), (box.innerHTML = '');
  S.pmNt.menu = null;
  el.focus();
}

function pmmNoteItem(p, x, canWrite) {
  const when = item => (item.at ? pmmMd(pmDay(item.at)) + ' ' + pmClock(item.at) : '');
  if (x.type === 'status') {
    if (x.m) {
      const m = x.m.meta || {};
      return `<div class="pm-nt-i status" data-pm-note="status">${svg('refresh', 13)}<span class="pm-nt-s">${esc(m.kind || '')}狀態 ${esc(m.from || '')} → <b>${esc(m.to || '')}</b>${m.name && m.kind !== '專案' ? ' · ' + esc(pmCut(m.name, 30)) : ''}${
        m.reason ? ' · 理由：' + esc(m.reason) : ''
      }</span><span class="ssot-n-t">${esc(when(x))} · ${esc(person(x.m.w))}</span></div>`;
    }
    return `<div class="pm-nt-i status" data-pm-note="status">${svg('refresh', 13)}<span class="pm-nt-s">${esc(x.n.x || '')}</span><span class="ssot-n-t">${esc(when(x))} · ${esc(person(x.n.w))}</span></div>`;
  }
  const n = x.n;
  if (x.type === 'ai') {
    const id = ssotNoteId(n);
    const src = ssotSourceLabel(n.source);
    const chip = x.verdict === 'applied' ? '<span class="ssot-chip ok">已採用</span>' : x.verdict === 'dismissed' ? '<span class="ssot-chip muted">已隱藏</span>' : '<span class="ssot-chip warn">待確認</span>';
    const editing = S.pmNt.edit === id;
    const acts =
      !x.verdict && canWrite
        ? editing
          ? `<div class="pm-nt-edit"><textarea id="pmNtEdit" rows="2" maxlength="2000" aria-label="修改後採用">${esc(n.x || '')}</textarea><div class="pm-tk-acts"><button type="button" class="btn sm pri" ${bind('click', () => {
              const el = getById('pmNtEdit');
              const text = el ? el.value.trim() : '';
              if (!text) return toast('寫下修改後的內容');
              S.pmNt.edit = '';
              ssotAddNote(p.id, text, { aiRef: id, verdict: 'applied' });
            })}>修改後採用</button><button type="button" class="btn sm" ${bind('click', () => {
              S.pmNt.edit = '';
              render();
            })}>取消</button></div></div>`
          : `<span class="ssot-n-acts"><button type="button" class="btn sm pri" ${bind('click', () => ssotVerdict(p.id, id, 'applied'))}>採用</button><button type="button" class="btn sm" ${bind('click', () => {
              S.pmNt.edit = id;
              render();
            })}>修改</button><button type="button" class="btn sm" ${bind('click', () => ssotVerdict(p.id, id, 'dismissed'))}>隱藏</button></span>`
        : '';
    return `<div class="pm-nt-i ai${x.verdict === 'dismissed' ? ' dim' : ''}" data-pm-note="ai"><span class="ssot-av ai" aria-hidden="true">${svg('sparkles', 12)}</span><div class="ssot-n-b">
      <div class="ssot-n-h"><b>AI</b><span class="ssot-chip info">AI 備註</span>${chip}<span class="ssot-n-t">${esc(when(x))}</span></div>
      <div class="ssot-n-x">${esc(x.edited || n.x || '')}</div>${x.edited ? `<div class="ssot-dim pm-nt-orig">原本：${esc(n.x || '')}</div>` : ''}
      ${src ? `<button class="ssot-src" type="button" title="${esc(typeof ssotSourceQuote === 'function' ? ssotSourceQuote(n.source) : '')}" ${bind('click', () => ssotOpenSource(n.source))}>${svg('link', 12)} 來源：${esc(src)}</button>` : ''}
      ${acts}</div></div>`;
  }
  const mine = n.w === DB.me;
  const pinBtn = mine
    ? `<button type="button" class="pm-nt-pin${n.pin ? ' on' : ''}" aria-pressed="${!!n.pin}" title="${n.pin ? '取消釘選' : '釘選'}" ${bind('click', () =>
        commit('update', '備註', n.pin ? '取消釘選' : '釘選', () => {
          n.pin = !n.pin;
          return [n.pin ? '釘在備註串最上面' : '取消釘選'];
        })
      )}>${svg('pin', 12)}</button>`
    : '';
  return `<div class="pm-nt-i human" data-pm-note="human">${av(n.w)}<div class="ssot-n-b">
    <div class="ssot-n-h"><b>${esc(person(n.w))}</b><span class="ssot-chip muted">人</span>${n.pin ? '<span class="ssot-chip info pm-pin-chip">釘選</span>' : ''}<span class="ssot-n-t">${esc(when(x))}</span>${pinBtn}</div>
    <div class="ssot-n-x">${esc(n.x || '')}</div>
    <div class="ssot-dim pm-nt-about">關於：${esc(pmmNoteAbout(n))}</div>
  </div></div>`;
}

PMV.notes = function (p) {
  if (!p) return '';
  const nt = S.pmNt;
  const member = pmIsMember(p);
  if (!member) return pmEmpty('專案備註只給參與這個專案的人看。');
  const all = pmmNotes(p);
  const q = (nt.q || '').trim().toLowerCase();
  const test = (PM_NT_F.find(f => f[0] === nt.f) || PM_NT_F[0])[2];
  const list = all.filter(test).filter(x => !q || JSON.stringify(x.n ? [x.n.x, x.edited] : x.m ? [x.m.text] : '').toLowerCase().includes(q));
  const chips = PM_NT_F.map(([k, label, f]) => ({
    label,
    count: all.filter(f).length,
    on: nt.f === k,
    onClick: () => {
      nt.f = k;
      render();
    }
  }));
  const pending = all.filter(x => x.type === 'ai' && !x.verdict);
  const side = nt.side === 'ai' ? 'ai' : 'write';
  const seg = `<span class="ssot-seg pm-side-seg">${[
    ['write', '寫備註'],
    ['ai', 'AI 待確認 ' + pending.length]
  ]
    .map(
      ([k, nm]) => `<button type="button" class="${side === k ? 'on' : ''}" aria-pressed="${side === k}" ${bind('click', () => {
        nt.side = k;
        render();
      })}>${esc(nm)}</button>`
    )
    .join('')}</span>`;
  const draftKey = 'pmnt:' + DB.me + ':' + p.id;
  const linked = pmTasks(p.id).filter(t => t.st !== 'Done');
  const writer = `<div class="ssot-nc pm-nt-w"><textarea id="ssotNoteIn" rows="4" maxlength="2000" aria-label="寫一則備註" placeholder="寫一則備註…" ${bind('input', (event, element) => {
    textDrafts.set(draftKey, element.value);
    ssotMention(element);
    if (!event.isComposing) pmmNoteMenu(p, element);
  })} ${bind('keydown', (event, element) => {
    const box = getById('ssotMention');
    if (box && !box.hidden) return ssotNoteKey(event, element, { parent: p.id }, render, draftKey);
    const menu = S.pmNt.menu;
    if (menu && !event.isComposing && event.keyCode !== 229) {
      if (event.key === 'Escape') {
        event.preventDefault();
        pmmNoteMenu(p, { value: '', selectionStart: 0 });
        return;
      }
      if (event.key === 'Enter' && menu.kind === 'hash') {
        event.preventDefault();
        return pmmNotePickRef(element, menu.first, menu.len);
      }
      if (event.key === 'Enter' && menu.kind === 'slash') {
        event.preventDefault();
        return toast('AI 未接上');
      }
    }
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    pmmNoteSend(p, draftKey);
  })}>${esc(textDrafts.get(draftKey) || '')}</textarea><div class="ssot-mention" id="ssotMention" role="listbox" hidden></div><div class="ssot-mention pm-nt-menu" id="pmNtMenu" role="listbox" hidden></div>
    <div class="ssot-dim pm-nt-hint">@ 提及 · # 關聯任務／檔案 · / 叫 AI</div></div>
    <dl class="ssot-kv pm-nt-meta">
      <dt>關於</dt><dd><select class="om-in" id="pmNtAbout" aria-label="關於">${[['', '整個專案'], ...linked.map(t => [t.id, '任務 · ' + pmCut(t.t, 20)]), ...(nt.about && nt.about.startsWith('asset:') ? [[nt.about, '檔案 · ' + pmCut((pmmProjectFiles(p).find(f => 'asset:' + f.ref === nt.about) || { name: nt.about.slice(6) }).name, 20)]] : [])]
        .map(([v, l]) => `<option value="${esc(v)}" ${nt.about === v ? 'selected' : ''}>${esc(l)}</option>`)
        .join('')}</select></dd>
      <dt>誰看得到</dt><dd>參與這個專案的人</dd>
      <dt>釘選</dt><dd><input type="checkbox" id="pmNtPin" class="ssot-pick" aria-label="釘選" ${nt.pin ? 'checked' : ''}></dd>
    </dl>
    <button type="button" class="btn pri pm-nt-send" ${bind('click', () => pmmNoteSend(p, draftKey))}>送出</button>`;
  const aiList = pending.length ? pending.map(x => pmmNoteItem(p, x, member)).join('') : '<div class="ssot-dim pm-tk-none">沒有待確認的 AI 備註</div>';
  return `<div class="ssot-split open pm-nt"><div class="ssot-main">
    <div class="om-head"><div><h3 class="om-title">備註</h3><div class="ssot-cap">這個專案的備註：人寫的、AI 寫的分開標示；也收狀態變更紀錄</div></div></div>
    ${ssotFilters({
      id: 'pmNt',
      chips,
      search: {
        value: nt.q,
        placeholder: '找備註',
        onInput: v => {
          nt.q = v;
          render();
        }
      }
    })}
    ${pmSub('notes') === 'table' ? pmmNoteTable(p, list) : `<div class="pm-nt-list">${list.map(x => pmmNoteItem(p, x, member)).join('') || `<div class="ssot-empty">${all.length ? '沒有符合篩選的備註' : '還沒有備註'}</div>`}</div>`}
  </div><aside class="ssot-insp pm-nt-side" aria-label="${side === 'ai' ? 'AI 待確認' : '寫備註'}">${seg}${side === 'ai' ? `<div class="pm-nt-list">${aiList}</div>` : writer}</aside></div>`;
};

/** 備註「表格」視圖：同一批備註（照篩選），一列一則；點列回到串並捲到那裡。 */
function pmmNoteTable(p, list) {
  const kind = x => (x.type === 'ai' ? { label: 'AI', tone: 'info' } : x.type === 'status' ? { label: '狀態紀錄', tone: 'muted' } : { label: '人', tone: 'muted' });
  const rows = list.map((x, i) => {
    const n = x.n || {};
    const m = x.m ? x.m.meta || {} : null;
    return {
      key: 'nt' + i,
      x,
      at: x.at ? pmmMd(pmDay(x.at)) + ' ' + pmClock(x.at) : '',
      who: x.type === 'ai' ? 'AI' : person((x.n || x.m || {}).w),
      text: m ? (m.kind || '') + '狀態 ' + (m.from || '') + ' → ' + (m.to || '') + (m.reason ? ' · ' + m.reason : '') : x.edited || n.x || '',
      about: x.type === 'human' ? pmmNoteAbout(n) : x.type === 'ai' ? ssotSourceLabel(n.source) || '專案' : '專案',
      verdict: x.type === 'ai' ? (x.verdict === 'applied' ? { label: '已採用', tone: 'ok' } : x.verdict === 'dismissed' ? { label: '已隱藏', tone: 'muted' } : { label: '待確認', tone: 'warn' }) : x.pin ? { label: '釘選', tone: 'info' } : null
    };
  });
  return ssotTable({
    id: 'pmNtTbl',
    label: '備註表格',
    cols: [
      { k: 'at', label: '時間', type: 'html', w: '96px', get: r => `<span class="mono">${esc(r.at)}</span>` },
      { k: 'who', label: '誰', type: 'html', w: '72px', get: r => esc(r.who) },
      { k: 'kind', label: '類型', type: 'status', w: '84px', get: r => kind(r.x) },
      { k: 'text', label: '內容', type: 'text', get: r => r.text },
      { k: 'about', label: '關於', type: 'html', w: '140px', get: r => `<span class="ssot-dim">${esc(pmCut(r.about, 16))}</span>` },
      { k: 'v', label: '狀態', type: 'html', w: '72px', get: r => (r.verdict ? `<span class="ssot-chip ${r.verdict.tone}">${esc(r.verdict.label)}</span>` : '') }
    ],
    rows,
    empty: '還沒有備註',
    onRow: () => pmGo('notes', 'thread')
  });
}

function pmmNoteSend(p, draftKey) {
  const el = getById('ssotNoteIn');
  const text = el ? el.value.trim() : '';
  if (!text) return;
  if (!pmIsMember(p)) return deny();
  const about = getById('pmNtAbout') ? getById('pmNtAbout').value : '';
  const pin = !!(getById('pmNtPin') && getById('pmNtPin').checked);
  S.pmNt.about = '';
  S.pmNt.pin = false;
  textDrafts.delete(draftKey);
  const refs = about.startsWith('asset:') ? [{ ty: 'asset', rid: about.slice(6) }] : about && ISS(about) ? [{ ty: 'issue', rid: about }] : [];
  ssotAddNote(p.id, text, { ...(pin ? { pin: true } : {}), ...(refs.length ? { refs } : {}) });
  render();
  setTimeout(() => {
    const again = getById('ssotNoteIn');
    if (again) again.focus();
  }, 0);
}

/* ------------------------------------------------------------------ */
/* 日誌那一頭：議題物件頁與今日議題卡也能設定「屬於哪個專案」            */
/* ------------------------------------------------------------------ */
const pmmBaseAgFields = agFieldsHtml;
agFieldsHtml = function (d) {
  const html = pmmBaseAgFields(d);
  const row = `<div class="ag-f"><span class="k">專案</span><span class="v">${pmLinkField('agenda', d.id)}</span></div>`;
  return html.replace(/<\/div>\s*$/, row + '</div>');
};
const pmmBaseL1Card = agL1Card;
agL1Card = function (t) {
  const html = pmmBaseL1Card(t);
  return html.replace(/<\/div><\/div>\s*$/, pmLinkField('today', t.id, { compact: true }) + '</div></div>');
};

/* 第 25 輪 G-17 示範：任務表最下面的「＋」列。打標題；負責、期限是膠囊；@名字、#里程碑 照舊。
   ⌘Enter 建立並在右邊的檢查器打開。驗證錯誤顯示在那一列，不跳 toast。 */
function pmmAddRow(p) {
  return {
    key: 'pmTk:' + p.id,
    label: '新增任務',
    placeholder: '新任務（@ 指派、# 掛里程碑）',
    canOpen: true,
    inputAttrs: 'data-pm-tk-quick',
    // 打字時右側先顯示「新任務 · 正在建立」（after G-17 ③）
    previewTarget: '.pm-tk-side',
    preview: d => pmmTaskPreview(p, d),
    chips: [
      { k: 'owner', label: '負責', value: DB.me, options: Object.keys(DB.people).map(k => ({ v: k, label: person(k) })) },
      { k: 'due', label: '期限', kind: 'date', value: '' }
    ],
    onCreate: ({ title, values, open }) => pmmCreateTask(p, title, values, open)
  };
}
function pmmCreateTask(p, raw, values, open) {
  if (!pmCanLinkTo(p)) return '你在這個專案只能檢視，不能新增任務';
  let owner = values.owner && DB.people[values.owner] ? values.owner : DB.me;
  let msId = '';
  let text = String(raw || '').trim();
  text = text.replace(/@(\S+)/g, (m, name) => {
    const k = Object.keys(DB.people).find(x => x === name.toLowerCase() || person(x) === name || person(x).toLowerCase().startsWith(name.toLowerCase()));
    if (!k) return m;
    owner = k;
    return '';
  });
  text = text.replace(/#(\S+)/g, (m, name) => {
    const ms = pmMilestones(p.id).find(x => x.title === name || x.title.startsWith(name) || x.title.split(/\s+/)[0] === name);
    if (!ms) return m;
    msId = ms.id;
    return '';
  });
  const title = text.replace(/\s+/g, ' ').trim();
  if (!title) return '先打一個標題';
  if (owner !== DB.me && !isOwner() && p.owner !== DB.me) return '只有負責人或這個專案的帶領人可以指派給別人';
  const due = /^\d{4}-\d{2}-\d{2}$/.test(values.due || '') ? values.due : '';
  const id = nid('ISS');
  commit('create', 'TODO', title, () => {
    DB.issues.unshift({
      id, t: title, p: p.id, owner, size: 'M', pri: 3, st: 'Todo', created: TODAY, started: '', done: '',
      blocker: '', exp: '', ev: 0, rel: [], cf: {}, sub: [], due, kind: 'TODO', msId, reviewer: '',
      reviewResult: '', reviewNote: '', reviewedAt: 0
    });
    return [`負責 <b>${esc(person(owner))}</b>`, msId ? '掛在 ' + esc((MS(msId) || {}).title || '') : '未掛里程碑'];
  }, () => {
    // 復原（G-15）：拿掉剛建立的這一筆。
    const at = DB.issues.findIndex(i => i.id === id);
    if (at >= 0) DB.issues.splice(at, 1);
    if (S.pmTk.sel === 'tk:' + id) S.pmTk.sel = '';
  });
  if (open) {
    S.pmTk.sel = 'tk:' + id;
    S.pmTk.side = 'insp';
    render();
  }
}

/** 右側「新任務 · 正在建立」：只是預覽，沒有存；欄位用列內膠囊的值，其他的建立後再補。 */
function pmmTaskPreview(p, d) {
  const owner = d.values.owner && DB.people[d.values.owner] ? d.values.owner : DB.me;
  const due = /^\d{4}-\d{2}-\d{2}$/.test(d.values.due || '') ? d.values.due.slice(5).replace('-', '/') : '';
  const kv = (k, v) => `<dt>${esc(k)}</dt><dd>${v}</dd>`;
  return `<div class="if-pv-cap">新任務 · 正在建立</div><h4>${esc(d.title)}</h4><dl class="ssot-kv">${kv('專案', esc(p.t))}${kv('負責', esc(person(owner)))}${kv('期限', due ? esc(due) : '<span class="ssot-dim">—</span>')}${kv('狀態', '未開始')}${kv('大小', 'M')}${kv('預期產出', '<span class="ssot-dim">一句話：別人看到什麼算完成</span>')}</dl>`;
}
/** 刪除任務（第 25 輪 G-17 示範）：貼著「…」的確認浮層；第 40 輪起刪除是軟刪除，30 天內可以從紀錄還原。 */
function pmmDeleteTask(t, anchor) {
  if (!t || !pmdCanDelIssue(t)) return deny();
  ifConfirm(anchor, {
    title: `刪除「${t.t}」？`,
    restoreDays: 30,
    verb: '刪除',
    onConfirm: () => {
      const at = DB.issues.indexOf(t);
      commit('delete', 'TODO', t.t, () => {
        const i = DB.issues.indexOf(t);
        if (i >= 0) DB.issues.splice(i, 1);
        if (S.pmTk.sel === 'tk:' + t.id) S.pmTk.sel = '';
        return ['30 天內可以從紀錄還原'];
      }, () => {
        if (!DB.issues.includes(t)) DB.issues.splice(Math.max(0, at), 0, t);
      });
    }
  });
}

