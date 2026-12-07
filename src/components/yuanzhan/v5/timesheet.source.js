/* ==================================================================
   出勤紀錄（容量 · 第 4 分頁）—— RES-044 FIN-9
   原型的出勤頁寫死了 2026-09、lily、130h／143h，也沒有發布開關與專案分配。
   這個檔案整頁接手：
   - 設定存在 DB.timesheet.__settings（同一張 OperatingTimesheet 表、保留鍵，免 migration；
     伺服器只允許負責人寫 __ 開頭的鍵）。
   - published=false 時，成員看不到這個分頁；負責人看得到並可預先準備。
   - 每週可把時間分配到專案（w.alloc = { 專案id: 分鐘 }），沒分配的算公司層級。
     出勤本身（days、確認、更正、鎖定）的規則不變：本人填、本人確認、更正留痕。
   - 法規說明移到 docs/04_playbook/PBK-002_attendance-record-guide.md，頁面只留一行。
   ================================================================== */
const TS_SETTINGS_KEY = '__settings';
function tsCfg() { return (DB.timesheet && DB.timesheet[TS_SETTINGS_KEY]) || {}; }
function tsPublished() { return !!tsCfg().published; }
/** 約定月工時（分鐘）；0 = 未設定。 */
function tsNormal(who) { const h = +((tsCfg().normal || {})[who] || 0); return h > 0 ? Math.round(h * 60) : 0; }
function tsYm() { if (!S.tsYm) S.tsYm = TODAY.slice(0, 7); return S.tsYm; }
function tsShiftYm(d) { const [y, m] = tsYm().split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 + d, 1)); S.tsYm = t.toISOString().slice(0, 7); render(); }
function tsYmLabel(ym) { const [y, m] = ym.split('-'); return `${y} 年 ${+m} 月`; }
function tsWho() { if (!isOwner()) return DB.me; if (!S.tsWho || !DB.people[S.tsWho]) S.tsWho = DB.me; return S.tsWho; }
function tsSeats() { return Object.keys(DB.people); }

/* 原型與 extensions 已宣告的函式在模組內不能重複宣告，一律用指派覆寫。
   原型的 tsMonth 只要週次碰到該月就把整週算進去，跨月的週會被算兩次。改成逐日判斷。 */
tsMonth = function (who, ym) {
  return tsWeeks(who).reduce((a, w) => a + w.days.reduce((s, m, di) => s + (dadd(w.from, di).slice(0, 7) === ym ? (+m || 0) : 0), 0), 0);
}
hoursUsed = function () { return Math.round(tsMonth(DB.me, TODAY.slice(0, 7)) / 60 * 10) / 10; }
function tsWeekInMonth(w, ym) { return [0, 1, 2, 3, 4, 5, 6].some(di => dadd(w.from, di).slice(0, 7) === ym); }

/** 專案分配：每週的分配依「該週落在本月的分鐘比例」攤到月份。給 FIN-5 專案人力成本用。 */
function tsProjectMinutes(who, ym) {
  const out = {};
  tsWeeks(who).forEach(w => {
    const total = tsTotal(w); if (!total) return;
    const inMonth = w.days.reduce((s, m, di) => s + (dadd(w.from, di).slice(0, 7) === ym ? (+m || 0) : 0), 0);
    if (!inMonth) return;
    const ratio = inMonth / total; let used = 0;
    Object.entries(w.alloc || {}).forEach(([p, m]) => { const v = Math.round((+m || 0) * ratio); if (v > 0) { out[p] = (out[p] || 0) + v; used += v; } });
    if (inMonth - used > 0) out['公司層級'] = (out['公司層級'] || 0) + inMonth - used;
  });
  return out;
}
function tsAllocText(w) {
  const e = Object.entries(w.alloc || {}).filter(([, m]) => +m > 0);
  if (!e.length) return '';
  const rest = tsTotal(w) - e.reduce((a, [, m]) => a + (+m), 0);
  return e.map(([p, m]) => `${esc(P(p)?.t || p)} ${hm(+m)}`).join('、') + (rest > 0 ? `、公司層級 ${hm(rest)}` : '');
}

/* ---------- 設定與發布（只有負責人） ---------- */
function tsSaveCfg(label, mutate, effects) {
  if (!isOwner()) return deny();
  const before = JSON.parse(JSON.stringify(tsCfg()));
  commit('update', '出勤設定', label, () => {
    const next = { ...before, normal: { ...(before.normal || {}) } };
    mutate(next);
    DB.timesheet[TS_SETTINGS_KEY] = next;
    return effects;
  }, () => { DB.timesheet[TS_SETTINGS_KEY] = before; });
}
function tsPublish(on) {
  if (!isOwner()) return deny();
  tsSaveCfg(on ? '發布給成員' : '撤回發布', c => { c.published = !!on; c.publishedAt = on ? TODAY : ''; c.publishedBy = on ? DB.me : ''; },
    on ? ['成員的「容量」會出現「出勤紀錄」分頁', '成員只看得到、也只能填自己的紀錄'] : ['成員的「出勤紀錄」分頁隱藏', '已填的紀錄保留不動']);
}
function tsSettingsForm() {
  if (!isOwner()) return deny();
  const seats = tsSeats(), cfg = tsCfg();
  openForm({
    crumb: '出勤', title: '工時設定', sub: '約定月工時用來計算累計比例與 110% 警戒；空白表示不設上限',
    fields: seats.map(k => ({ k: 'n_' + k, label: `${DB.people[k].n} · 約定月工時（小時）`, type: 'number', step: '0.5', ph: '不設上限' })),
    values: Object.fromEntries(seats.map(k => [`n_${k}`, (cfg.normal || {})[k] || ''])),
    onSave: v => {
      const normal = {};
      seats.forEach(k => { const h = String(v['n_' + k] ?? '').trim(); if (!h) return; const n = +h; if (!(n > 0 && n <= 400)) throw Error('約定月工時請填 0–400 小時'); normal[k] = n; });
      tsSaveCfg('約定月工時', c => { c.normal = normal; }, ['累計比例與 110% 警戒改用新的約定工時']);
    }
  });
}

/* ---------- 鎖定與更正（PLN-077 · SSOT-14，審查決定 D18） ----------
   負責人發薪後鎖定月份（__settings.locks，伺服器只讓負責人寫、鎖定與解鎖都記在 lockLog）。
   鎖定月份裡的每一天都唯讀；碰到鎖定月份的週不能再分配、整週都在鎖定月份就不能更正。
   本人確認過的週要先「更正」（理由必填，記在 w.amends）才能改。伺服器擋同一套規則。 */
const TS_WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
function tsLocks() { return tsCfg().locks || {}; }
function tsMonthLocked(ym) { return !!tsLocks()[ym]; }
function tsDayLocked(w, di) { return tsMonthLocked(dadd(w.from, di).slice(0, 7)); }
function tsTouchesLock(w) { return TS_WEEKDAYS.some(di => tsDayLocked(w, di)); }
function tsFullyLocked(w) { return w.st === 'locked' || TS_WEEKDAYS.every(di => tsDayLocked(w, di)); }
const TS_LOCKED_NOTE = '這個月的出勤已在發薪後鎖定，不能再改；需要時請負責人先解鎖。';

function tsLockMonth(ym) {
  if (!isOwner()) return deny();
  // 第 42 輪（第 49 輪盤點 O-c）：置中彈窗改成貼著按鈕的確認（ifConfirm），一步步寫出會發生什麼；鎖定本身走 O-14 同一條 oplLock。
  const open = [];
  tsSeats().forEach(k => tsWeeks(k).filter(w => tsWeekInMonth(w, ym) && w.st === 'draft').forEach(w => open.push(person(k) + ' ' + tsWk(w))));
  const steps = [`${tsYmLabel(ym)}每一天的出勤都改成唯讀，也不能更正`, ...(open.length ? [`還有 ${open.length} 週沒確認（${open.join('、')}），會一起凍結`] : []), '要再改得先解鎖，解鎖要寫原因、會留下紀錄'];
  const go = () =>
    typeof oplLock === 'function'
      ? oplLock(ym)
      : tsSaveCfg(`鎖定${tsYmLabel(ym)}`, c => {
          c.locks = { ...(c.locks || {}), [ym]: { at: TODAY, by: DB.me } };
          c.lockLog = [...(c.lockLog || []), { month: ym, action: 'lock', at: new Date().toISOString(), by: DB.me }];
        }, [`${tsYmLabel(ym)}出勤改為唯讀`, '解鎖要填原因，會留下紀錄']);
  const anchor = typeof IF !== 'undefined' && IF.lastClick && IF.lastClick.isConnected ? IF.lastClick : null;
  if (!anchor || typeof ifConfirm !== 'function') {
    // 找不到按鈕（鍵盤、程式呼叫）：開 O-14 的鎖定浮層（同樣貼在頁面上、不是置中彈窗）
    S.oplPop = { kind: 'lock' };
    return render();
  }
  ifConfirm(anchor, {
    title: `鎖定 ${+ym.slice(5)} 月出勤？`,
    bodyHtml: true,
    body: `<ol class="if-steps">${steps.map(t => `<li>${esc(t)}</li>`).join('')}</ol>`,
    verb: open.length ? '仍然鎖定' : '鎖定',
    danger: false,
    onConfirm: go
  });
}
function tsUnlockForm(ym) {
  if (!isOwner()) return deny();
  openForm({
    crumb: '出勤', title: `解鎖${tsYmLabel(ym)}出勤`, sub: '解鎖原因會和鎖定紀錄一起保存',
    fields: [{ k: 'why', label: '解鎖原因', req: true, ph: '例如：發薪後發現 9/23 漏登加班，需要本人更正' }],
    values: { why: '' },
    onSave: v => {
      const why = String(v.why || '').trim();
      if (why.length < 2) throw Error('請寫解鎖原因');
      tsSaveCfg(`解鎖${tsYmLabel(ym)}`, c => {
        const locks = { ...(c.locks || {}) };
        delete locks[ym];
        c.locks = locks;
        c.lockLog = [...(c.lockLog || []), { month: ym, action: 'unlock', at: new Date().toISOString(), by: DB.me, why }];
      }, [`${tsYmLabel(ym)}出勤可以再更正`, '解鎖原因已記錄']);
    }
  });
}

const tsBaseSetDay = setDay;
setDay = function (who, wi, di, v) {
  const w = tsWeeks(who)[wi];
  if (w && tsDayLocked(w, di)) { toast(TS_LOCKED_NOTE); render(); return false; }
  return tsBaseSetDay(who, wi, di, v);
};
amendWeek = function (who, wi) {
  if (who !== DB.me) return deny();
  const w = tsWeeks(who)[wi];
  if (!w) return;
  if (tsFullyLocked(w)) return toast(TS_LOCKED_NOTE);
  openForm({
    crumb: '更正', title: '更正出勤紀錄', sub: `${tsWk(w)}　理由會和更正前的時間一起保存`,
    fields: [{ k: 'why', label: '更正理由', req: true, ph: '例如：週三實際到 19:30，原紀錄漏登' }],
    values: { why: '' },
    onSave: v => {
      const why = String(v.why || '').trim();
      if (why.length < 2) throw Error('請寫更正理由');
      const before = { st: w.st, amends: (w.amends || []).slice() };
      commit('update', '出勤紀錄', tsWk(w) + ' 更正', () => {
        w.amends = [...before.amends, { at: new Date().toISOString(), by: DB.me, why, days: w.days.slice() }];
        w.st = 'draft';
        return ['退回填寫中，改完再確認一次', '更正理由與更正前的時間已保存'];
      }, () => { w.st = before.st; w.amends = before.amends; });
    }
  });
}

/* ---------- 週次與分配（只有本人） ---------- */
newAttendanceWeek = function (who) {
  if (who !== DB.me) return deny();
  openForm({
    crumb: '出勤', title: '新增出勤週次', fields: [{ k: 'from', label: '週一日期', type: 'date', req: true }],
    values: { from: (() => { const d = new Date(TODAY + 'T00:00:00Z'); const back = (d.getUTCDay() + 6) % 7; return dadd(TODAY, -back); })() },
    onSave: v => {
      const date = new Date(v.from + 'T00:00:00Z');
      if (date.getUTCDay() !== 1) throw Error('請選擇週一');
      if (tsWeeks(who).some(w => w.from === v.from)) throw Error('此週已存在');
      commit('create', '出勤週次', v.from, () => {
        if (!Array.isArray(DB.timesheet[who])) DB.timesheet[who] = [];
        DB.timesheet[who].push({ wk: v.from, from: v.from, days: Array(7).fill(0), est: Array(7).fill(0), st: 'draft', conf: '', alloc: {} });
        DB.timesheet[who].sort((a, b) => a.from < b.from ? 1 : -1);
        // 本週的週一可能落在上個月；只有新週次和目前看的月份沒有交集時才切換月份。
        if (![0, 1, 2, 3, 4, 5, 6].some(di => dadd(v.from, di).slice(0, 7) === tsYm())) S.tsYm = v.from.slice(0, 7);
        return ['逐日填寫後由本人確認'];
      });
    }
  });
}
function tsAllocForm(who, wi) {
  if (who !== DB.me) return deny();
  const w = tsWeeks(who)[wi];
  if (!w || w.st === 'locked') return deny();
  if (tsTouchesLock(w)) return toast(TS_LOCKED_NOTE);
  const total = tsTotal(w);
  if (!total) return toast('請先填這週每天的時間，再分配到專案');
  const ids = myProjects();
  if (!ids.length) return toast('你目前沒有參與的專案；這週的時間都算公司層級');
  openForm({
    crumb: '出勤', title: '分配到專案', sub: `${tsWk(w)}　合計 ${hm(total)}；沒分配的時間算公司層級。可填 H:MM 或小時數`,
    fields: ids.map(p => ({ k: 'p_' + p, label: P(p)?.t || p, ph: '0:00' })),
    values: Object.fromEntries(ids.map(p => [`p_${p}`, (w.alloc || {})[p] ? hm(w.alloc[p]) : ''])),
    onSave: v => {
      const alloc = {}; let sum = 0;
      ids.forEach(p => {
        const raw = String(v['p_' + p] ?? '').trim(); if (!raw) return;
        let m;
        if (/^\d{1,3}:[0-5]\d$/.test(raw)) { const [a, b] = raw.split(':'); m = +a * 60 + +b; }
        else if (/^\d+(\.\d+)?$/.test(raw)) m = Math.round(parseFloat(raw) * 60);
        else throw Error('請填 H:MM 或小時數');
        if (m > 0) { alloc[p] = m; sum += m; }
      });
      if (sum > total) throw Error(`分配合計 ${hm(sum)} 超過這週的 ${hm(total)}`);
      const before = JSON.parse(JSON.stringify(w.alloc || {}));
      commit('update', '出勤紀錄', tsWk(w) + ' 專案分配', () => {
        w.alloc = alloc;
        return [`${Object.keys(alloc).length} 個專案、公司層級 ${hm(total - sum)}`, '專案的人力成本讀這份分配'];
      }, () => { w.alloc = before; });
    }
  });
}
/** 週次文案全站同一種（W38），不用資料裡的 2026-W38（第 22 輪畫面 carry，第 42 輪收）。 */
function tsWk(w) {
  return 'W' + String((w && w.wk) || '').replace(/^.*-W/, '');
}
doConfirmWeek = function (who, wi) {
  if (who !== DB.me) return deny();
  const w = tsWeeks(who)[wi];
  if (!w || w.st === 'locked') return deny();
  const ym = w.from.slice(0, 7);
  commit('update', '出勤紀錄', tsWk(w) + ' 已確認', () => {
    w.st = 'confirmed';
    w.conf = TODAY;
    const mo = tsMonth(who, ym), normal = tsNormal(who);
    const ef = [`${tsWk(w)} 標記為本人已確認`, `${tsYmLabel(ym)}累計 → <b>${(mo / 60).toFixed(1)} h</b>`];
    if (normal && mo > normal * 1.1) ef.push(`<b style="color:var(--warn)">已超過約定工時的 110%</b>（${(normal * 1.1 / 60).toFixed(1)} h）`);
    else if (normal && mo > normal) ef.push(`超過約定工時 ${((mo - normal) / 60).toFixed(1)} h`);
    return ef;
  }, () => { w.st = 'draft'; w.conf = ''; });
}
/* 按鈕直接畫在表格裡，不再事後改 DOM。 */
enhanceTimesheet = function () {}

/* ---------- 畫面 ---------- */
function tsBoundary() {
  return `<div class="panel cf-empty"><h3>${svg('lock', 14)} 出勤紀錄尚未開放</h3><p>負責人開放後，你可以在這裡逐日填寫出勤時間並確認。</p></div>`;
}
timesheetView = function () {
  if (!isOwner() && !tsPublished()) return tsBoundary();
  const who = tsWho(), mine = who === DB.me, ym = tsYm();
  const ws = tsWeeks(who).map((w, wi) => ({ w, wi })).filter(x => tsWeekInMonth(x.w, ym));
  const mo = tsMonth(who, ym), normal = tsNormal(who), warn = normal ? normal * 1.1 : 0;
  const alloc = tsProjectMinutes(who, ym), allocated = Object.entries(alloc).filter(([k]) => k !== '公司層級').reduce((a, [, m]) => a + m, 0);
  const cfg = tsCfg();
  const ownerBar = isOwner() ? `<div class="panel" style="margin-bottom:12px"><div class="panel-h" style="border-bottom:0">
      <h3>${svg(tsPublished() ? 'check' : 'lock', 13)} ${tsPublished() ? `已發布給成員${cfg.publishedAt ? ' · ' + cfg.publishedAt : ''}` : '尚未發布：成員目前看不到這個分頁'}</h3>
      <span class="sp"></span><span style="display:flex;gap:6px"><button class="btn sm" ${bind('click', () => tsSettingsForm())}>${svg('pen', 12)} 工時設定</button>
      ${tsMonthLocked(ym) ? `<button class="btn sm" ${bind('click', () => tsUnlockForm(ym))}>解鎖 ${+ym.slice(5)} 月</button>` : `<button class="btn sm" ${bind('click', () => tsLockMonth(ym))}>${svg('lock', 12)} 鎖定 ${+ym.slice(5)} 月</button>`}
      ${tsPublished() ? `<button class="btn sm" ${bind('click', () => tsPublish(false))}>撤回發布</button>` : `<button class="btn sm pri" ${bind('click', () => tsPublish(true))}>發布給成員</button>`}</span>
    </div></div>` : '';
  const seg = isOwner() ? `<div class="seg" style="margin-bottom:12px">${tsSeats().map(k => `<button class="${who === k ? 'on' : ''}" ${bind('click', () => { S.tsWho = k; render(); })}>${person(k)}</button>`).join('')}</div>` : '';
  const monthNav = `<span style="display:inline-flex;align-items:center;margin-right:8px"><button class="btn sm" aria-label="上個月" ${bind('click', () => tsShiftYm(-1))}>${svg('chevronLeft', 12)}</button>
      <b style="padding:0 8px">${tsYmLabel(ym)}</b><button class="btn sm" aria-label="下個月" ${bind('click', () => tsShiftYm(1))}>${svg('chevronRight', 12)}</button>
      ${tsMonthLocked(ym) ? `<span class="masked" style="margin-left:8px">${svg('lock', 11)} 已鎖定 · ${esc(tsLocks()[ym].at || '')}</span>` : ''}</span>`;
  const kpis = `<div class="kpis" style="margin-bottom:12px">
      <div class="kpi"><div class="lb">${tsYmLabel(ym)}累計</div><div class="v">${(mo / 60).toFixed(1)}<span style="font-size:12px;color:var(--text-3)"> / ${normal ? (normal / 60).toFixed(1) : '—'} h</span></div>
        ${normal ? `<div class="meter"><i style="width:${Math.min(100, mo / normal * 100)}%;background:${mo > warn ? 'var(--warn)' : 'var(--ok)'}"></i></div>` : ''}
        <div class="s">${normal ? '約定月工時 ' + (normal / 60).toFixed(1) + ' h' : (isOwner() ? '尚未設定約定工時' : '未設定約定工時')}</div></div>
      <div class="kpi"><div class="lb">110% 警戒</div><div class="v" style="color:${warn && mo > warn ? 'var(--warn)' : 'var(--text)'}">${warn ? (mo > warn ? '已觸發' : '未觸發') : '—'}</div>
        <div class="s">${warn ? `超過 ${(warn / 60).toFixed(1)} h 時提醒` : '設定約定工時後計算'}</div></div>
      <div class="kpi"><div class="lb">待確認週數</div><div class="v">${ws.filter(x => x.w.st === 'draft').length}</div><div class="s">發薪前須完成確認</div></div>
      <div class="kpi"><div class="lb">已分配到專案</div><div class="v">${mo ? Math.round(allocated / mo * 100) : 0}<span style="font-size:12px;color:var(--text-3)"> %</span></div>
        <div class="s">${mo ? `公司層級 ${hm(alloc['公司層級'] || 0)}` : '本月尚無時間'}</div></div>
    </div>`;
  const rows = ws.map(({ w, wi }) => {
    const edit = mine && w.st === 'draft', canAlloc = mine && w.st !== 'locked' && !tsTouchesLock(w);
    const shut = tsFullyLocked(w), amends = w.amends || [];
    const at = tsAllocText(w);
    return `<tr class="${w.st === 'locked' ? 'locked' : ''}">
      <td class="k">${w.wk}<span style="display:block;font-size:10.5px;color:var(--text-3);font-family:var(--mono)">${w.from.slice(5)}起</span>
        ${at ? `<span style="display:block;font-size:10.5px;color:var(--text-3)">${at}</span>` : ''}</td>
      ${w.days.map((m, di) => `<td class="num">${edit && !tsDayLocked(w, di) ? `<input type="text" inputmode="decimal" aria-label="${w.wk} 週${WDAY[di]}" value="${m ? hm(m) : ''}" placeholder="—" ${bind('change', (event, element) => { setDay(who, wi, di, element.value); })}>` : m ? hm(m) : '—'}</td>`).join('')}
      <td class="num" style="color:var(--text)">${(tsTotal(w) / 60).toFixed(1)}h</td>
      <td><span class="tsbadge ts-${shut ? 'lock' : w.st === 'draft' ? 'draft' : 'conf'}">${shut ? '已鎖定' : w.st === 'draft' ? '填寫中' : '本人已確認'}</span>
        ${w.conf ? `<span style="display:block;font-size:10px;color:var(--text-3);font-family:var(--mono)">${w.conf}</span>` : ''}
        ${amends.length ? `<span style="display:block;font-size:10px;color:var(--text-3)" title="${esc(amends[amends.length - 1].why || '')}">更正 ${amends.length} 次</span>` : ''}</td>
      <td style="white-space:nowrap">${canAlloc ? `<button class="btn sm" ${bind('click', () => tsAllocForm(who, wi))}>分配</button> ` : ''}${!mine ? '' : shut ? `<span class="masked">${svg('lock', 11)} 發薪後鎖定</span>` : w.st === 'draft' ? `<button class="btn sm pri" ${bind('click', () => confirmWeek(who, wi))}>確認</button>` : `<button class="btn sm" ${bind('click', () => amendWeek(who, wi))}>更正</button>`}</td></tr>`;
  }).join('');
  const table = ws.length ? `<div class="tsheet"><table class="ts">
      <thead><tr><th>週次</th>${WDAY.map(d => `<th>週${d}</th>`).join('')}<th class="num">合計</th><th>狀態</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table></div>` : `<div class="empty">${tsYmLabel(ym)}還沒有出勤週次${mine ? '。按「新增週次」開始填寫。' : '。'}</div>`;
  const addBtn = mine ? `<button class="btn sm" ${bind('click', () => newAttendanceWeek(who))}>${svg('plus', 12)} 新增週次</button>` : '';
  return guide('逐日填到分鐘，本人確認後才算數；發薪前可以更正（會留紀錄），發薪後鎖定。完整規則見《出勤紀錄說明》。', 'i')
    + ownerBar + seg + kpis
    + panel(mine ? '我的出勤紀錄' : `${DB.people[who]?.n || who} 的出勤紀錄`, mine ? '可填 H:MM 或小時數' : '只能由本人填寫與確認', table, `${monthNav}${addBtn}`, true);
}

/* 未發布時，成員的「容量」不顯示出勤分頁。DB.me 會在執行期切換，所以每次畫完再處理。 */
const tsPrevCapacity = VIEWS.capacity;
VIEWS.capacity = tab => (tab === 3 ? timesheetView() : tsPrevCapacity(tab));
const tsPrevEnhance = enhanceView;
enhanceView = function () {
  tsPrevEnhance();
  if (S.wb !== 'capacity' || isOwner() || tsPublished()) return;
  const tab = $('#tabs')?.children[3];
  if (tab) tab.style.display = 'none';
};

/* 首頁「本月工時」原本寫死 Lily 與 130h／143h；改成看目前登入的人與他的約定工時。 */
const tsPrevDesk = VIEWS.desk;
VIEWS.desk = tab => {
  let out = tsPrevDesk(tab);
  if (tab !== 0) return out;
  const start = out.indexOf('<div class="kpi"><div class="lb">本月工時 · Lily</div>');
  if (start < 0) return out;
  const end = out.indexOf('<div class="kpi">', start + 10);
  if (end < 0) return out;
  const who = DB.me, mo = tsMonth(who, TODAY.slice(0, 7)), normal = tsNormal(who);
  const visible = isOwner() || tsPublished();
  const kpi = `<div class="kpi"><div class="lb">本月工時 · ${esc(DB.people[who]?.n || who)}</div>
      <div class="v">${visible && tsWeeks(who).length ? (mo / 60).toFixed(1) : '—'}<span style="font-size:12px;color:var(--text-3)"> / ${normal ? (normal / 60).toFixed(1) : '—'} h</span></div>
      ${normal && visible ? `<div class="meter"><i style="width:${Math.min(100, mo / normal * 100)}%;background:${mo > normal * 1.1 ? 'var(--warn)' : 'var(--ok)'}"></i></div>` : ''}
      <div class="s">${!visible ? '出勤紀錄尚未開放' : !tsWeeks(who).length ? '尚無出勤紀錄' : normal ? (mo > normal * 1.1 ? '已超過約定工時 110%' : '在約定工時內') : '未設定約定工時'}</div></div>
    `;
  return out.slice(0, start) + kpi + out.slice(end);
};
