/* ==================================================================
   營運 · 總表的後半（新版介面第 36 輪 · PLN-077 · docx 第 7 章 O-08～O-12）
     O-08 節奏規則檢查器：每週／每月分段鈕、每月「第 N 個星期幾」（RRULE BYDAY=+3FR，不改表）或「幾號」、
          星期圓鈕、接下來三次預覽；「停用…」是獨立動作（寫 active／until，過去紀錄與履行率保留）；
          欄位就地改，一次只改那一欄（修 OP-15：存檔不會把停用改回啟用）。
     O-09 節奏的每一次（列內展開）：沒標記的那一次突出、已跑／跳過／改期到…、質性紀錄、
          AI 從參與者當天的圓展空間日誌帶入草稿（附來源，人改過才存）；Enter 存並跳到下一個沒標記的，Esc 收起。
          錄音檔名不顯示（D26：未接 R2 前不畫）。
     O-10 活動檢查器：類別、日期、時間、地點、參與、重要、提醒就地改；有會議資料夾時「連結專案」唯讀帶鎖（修 OP-14）；
          事後回顧活動結束後才要求；備註串「/待決」讓 AI 從參與者日誌的 Need Decision 找待決事項（附來源）。
     O-11 承諾檢查器：條文引用（文件名＋條號＋原文）、狀態由最近一筆紀錄算出、近 8 週履行格、補一筆紀錄（一行）、
          紀錄刪除；「/落後原因」讓 AI 從負責人日誌找原因。沒參與專案的成員只看名稱與狀態（預檢 36-5）。
     O-12 一句話快速新增：總表第一列＝類型膠囊＋一句話；右側是草稿（規則即時看懂，Tab 請 AI 看懂），
          只有一個主按鈕「建立」，人按了才寫；任務沿用專案權限；承諾導到專案條文建立（預檢 36-6）。

   寫入一律走既有命令管線（commit → operating-commands.service），伺服器照原本的守門（SSOT-10／11、第 39 輪關卡）。
   事件：按鈕用 click、欄位用 change、鍵盤用 keydown；不在會被 render() 換掉的元素上綁 blur／mouseout（第 21 輪教訓）。
   顏色只用 token；圖示只用 svg()。
   ================================================================== */

/* ---------- 畫面狀態（不進 DB） ---------- */
S.omRhExp = '';
S.omRhAt = '';
S.omRhMark = {};
S.omRhNote = {};
S.omRhAi = {};
S.omRhMenu = '';
S.omOcMenu = '';
S.omCmAdd = null;
S.omQa = null;
S.omOcEnd = '';

const OM_WD_ZH = ['一', '二', '三', '四', '五', '六', '日'];
const OM_NTH = [
  [1, '第一個'],
  [2, '第二個'],
  [3, '第三個'],
  [4, '第四個'],
  [-1, '最後一個']
];
const omWdShort = d => '日一二三四五六'[omDow(d)];

/* ================================================================== */
/* RRULE：每月第 N 個星期幾（O-08 ②）                                   */
/* ================================================================== */
/** 規則拆成畫面用的欄位。 */
function omRuleParts(rrule, dtstart) {
  const p = parseRule(rrule || '');
  const start = dtstart || TODAY;
  const wd = OP_WEEKDAYS[(omDow(start) + 6) % 7][0];
  if (p.freq === 'MONTHLY') {
    if (p.bynth && p.bynth.length) return { freq: 'monthly', mode: 'nth', nth: p.bynth[0].n, nthDay: p.bynth[0].day, monthday: Number(start.slice(8, 10)), interval: 1, byday: [wd] };
    return { freq: 'monthly', mode: 'day', nth: Math.min(4, Math.ceil(Number(start.slice(8, 10)) / 7)), nthDay: wd, monthday: p.bymonthday[0] || Number(start.slice(8, 10)), interval: 1, byday: [wd] };
  }
  return { freq: 'weekly', mode: 'day', nth: 1, nthDay: wd, monthday: Number(start.slice(8, 10)), interval: p.interval || 1, byday: p.byday.length ? p.byday.slice() : [wd] };
}
function omRuleBuild(x) {
  if (x.freq === 'monthly') {
    if (x.mode === 'nth') return `FREQ=MONTHLY;BYDAY=${x.nth > 0 ? '+' : ''}${x.nth}${x.nthDay}`;
    return `FREQ=MONTHLY;BYMONTHDAY=${Math.max(1, Math.min(31, Number(x.monthday) || 1))}`;
  }
  const order = OP_WEEKDAYS.map(w => w[0]);
  const days = [...new Set(x.byday)].filter(d => order.includes(d)).sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return `FREQ=WEEKLY;INTERVAL=${Math.max(1, Number(x.interval) || 1)};BYDAY=${(days.length ? days : [x.nthDay]).join(',')}`;
}
/** 規則的一句話（取代 opRuleText：多了「每月第 N 個星期幾」）。 */
const omRuleTextR21 = opRuleText;
opRuleText = function (r) {
  const p = parseRule((r && r.rrule) || '');
  if (p.freq === 'MONTHLY' && p.bynth && p.bynth.length) {
    const x = p.bynth[0];
    const wd = (OP_WEEKDAYS.find(w => w[0] === x.day) || [x.day, x.day])[1];
    return '每月' + ((OM_NTH.find(n => n[0] === x.n) || [0, '第 ' + x.n + ' 個'])[1]) + '週' + wd;
  }
  if (p.freq === 'MONTHLY') return `每月 ${p.bymonthday.join('、') || Number(String((r && r.dtstart) || TODAY).slice(8, 10))} 日`;
  return omRuleTextR21(r);
};
/** 接下來 n 次（從今天起；停用的沒有下一次）。 */
function omNextOcc(rhythm, n, override) {
  const x = { ...rhythm, ...(override || {}) };
  if (x.active === false) return [];
  return expandRule(x.rrule, x.dtstart, { from: TODAY, to: omAdd(TODAY, 800) }, x.until || null).slice(0, n || 3);
}

/* ================================================================== */
/* 總表的列：停用的節奏也在（狀態「已停用」，未完成篩選看不到）           */
/* ================================================================== */
const OM_INACTIVE_ST = { v: 'inactive', label: '已停用', tone: 'muted', done: true, late: false, wrap: false };
const omRowsR21 = omRows;
omRows = function () {
  const rows = omRowsR21();
  rows.forEach(r => {
    if (r.kind !== 'session') return;
    const x = RH(r.id);
    if (x && x.timeOfDay && r.sub && !r.sub.endsWith(x.timeOfDay)) r.sub += ' ' + x.timeOfDay;
  });
  (DB.rhythms || [])
    .filter(x => x.active === false)
    .forEach(x => {
      const row = {
        key: 'rh:' + x.id,
        kind: 'session',
        id: x.id,
        occ: null,
        inactive: true,
        title: x.title,
        sub: [(P(x.projectId) || {}).t, x.scope === 'personal' ? '個人' : '公司', x.kind === 'admin' ? '行政週期' : '', opRuleText(x)].filter(Boolean).join(' · '),
        date: '',
        who: (x.ownerIds || []).slice(),
        projectId: x.projectId || '',
        scope: x.scope || 'company',
        derivedFrom: x.derivedFrom || '',
        remind: x.remind || '',
        parent: x.id
      };
      row.st = OM_INACTIVE_ST;
      rows.push(row);
    });
  return rows;
};
const omStatusR21 = omStatus;
omStatus = function (r) {
  if (r && r.inactive) return OM_INACTIVE_ST;
  if (r && r.kind === 'commitment') {
    const c = CMT(r.id);
    // 沒參與專案的承諾：關卡拿掉了 logs，狀態照伺服器存的那一個（不從空紀錄推「待回顧」）
    if (c && omCmHidden(c)) {
      const st = String(c.st || '履行中');
      const o = OM_CMT_ST.find(x => x.v === st) || OM_CMT_ST[0];
      return { v: o.v, label: o.label, tone: o.tone, done: st === '已完成', late: st === '落後', wrap: false };
    }
  }
  const st = omStatusR21(r);
  // 節奏：這一列顯示下一次，但上一次該跑沒標（after O-08／O-09「上次沒跑」）
  if (r && r.kind === 'session' && st.v === 'planned' && !st.late) {
    const prev = spine(omAdd(TODAY, -62), omAdd(TODAY, -1), { refTypes: ['session'] })
      .filter(i => String(i.refId).split('|')[0] === r.id)
      .sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    if (prev && (prev.state === 'missed' || prev.state === 'late')) return { v: 'planned', label: '上次沒跑', tone: 'danger', done: false, late: true, wrap: true };
  }
  return st;
};
const omCanStatusR21 = omCanStatus;
omCanStatus = function (r) {
  if (r && r.inactive) return false;
  if (r && r.kind === 'commitment' && omCmHidden(CMT(r.id))) return false;
  // 節奏的每一次只有參與者能記（伺服器 applySession 同一條）
  if (r && r.kind === 'session' && !omCanMark(RH(r.id))) return false;
  return omCanStatusR21(r);
};
const omCanOwnerR21 = omCanOwner;
omCanOwner = function (r) {
  if (r && r.inactive) return false;
  if (r && r.kind === 'commitment' && omCmHidden(CMT(r.id))) return false;
  return omCanOwnerR21(r);
};

/* ================================================================== */
/* 檢查器：節奏、活動、承諾換成新版；任務與里程碑照第 2、21 輪           */
/* ================================================================== */
const omInspectorR21 = omInspector;
omInspector = function (r) {
  if (!r) return '';
  if (r.kind === 'session') return omRhRuleInsp(r);
  if (r.kind === 'occasion') return omOcInsp(r);
  if (r.kind === 'commitment') return omCmInsp(r);
  return omInspectorR21(r);
};

/** 一列欄位（標籤＋內容）。 */
const omKv = (label, html, cls) => (html ? `<dt${cls ? ` class="${cls}"` : ''}>${esc(label)}</dt><dd${cls ? ` class="${cls}"` : ''}>${html}</dd>` : '');
const omLocked = v => `<span class="om-locked">${esc(v || '—')}${svg('lock', 12)}</span>`;
/** 分段鈕。opts：[[值, 文字, 說明]]。 */
function omSeg(label, cur, opts, onPick, can, attr) {
  return `<span class="ssot-seg om-seg2" role="group" aria-label="${esc(label)}">${opts
    .map(([v, nm, tip]) => `<button type="button" class="${String(cur) === String(v) ? 'on' : ''}" aria-pressed="${String(cur) === String(v)}" ${tip ? `title="${esc(tip)}"` : ''} ${attr ? `${attr}="${esc(String(v))}"` : ''} ${can ? bind('click', () => String(cur) === String(v) || onPick(v)) : 'disabled'}>${esc(nm)}</button>`)
    .join('')}</span>`;
}
/** 參與者：每個人一顆圓鈕（至少留一位）。 */
function omWhoPick(label, cur, onSet, can) {
  const list = Object.keys(DB.people || {});
  return `<span class="om-who" role="group" aria-label="${esc(label)}">${list
    .map(k => {
      const on = cur.includes(k);
      return `<button type="button" class="om-who-b${on ? ' on' : ''}" aria-pressed="${on}" title="${esc(person(k))}" data-om-who="${esc(k)}" ${
        can
          ? bind('click', () => {
              const next = on ? cur.filter(x => x !== k) : cur.concat(k);
              if (!next.length) return toast('至少要有一位參與者');
              onSet(next);
            })
          : 'disabled'
      }><span class="ssot-avs">${av(k)}</span>${esc(person(k))}</button>`;
    })
    .join('')}<em class="om-who-n">${cur.length === list.length && list.length === 2 ? '兩人' : cur.length + ' 人'}</em></span>`;
}
const omRemindSel = (cur, can, onSet) =>
  `<select class="om-in" aria-label="提醒" ${can ? '' : 'disabled'} ${bind('change', (event, element) => {
    if (element.value !== (cur || '')) onSet(element.value);
  })}>${['', ...opRemindOpts.filter(o => o !== '不提醒')].map(o => `<option value="${esc(o)}" ${o === (cur || '') ? 'selected' : ''}>${esc(o || '不提醒')}</option>`).join('')}</select>`;
function omCrumbMenu(key, items) {
  if (!items.length) return '';
  return `<button class="btn sm" type="button" aria-label="更多" aria-haspopup="menu" aria-expanded="${S.omRhMenu === key}" data-om-more="${esc(key)}" ${bind('click', () => {
    S.omRhMenu = S.omRhMenu === key ? '' : key;
    render();
  })}>${svg('moreH', 15)}</button>`;
}
function omMenuList(key, items) {
  return `<div class="om-ms-menu" role="menu" ${S.omRhMenu === key ? '' : 'hidden'}>${items
    .map(([nm, fn, danger, attr]) => `<button type="button" role="menuitem" class="${danger ? 'danger' : ''}" ${attr || ''} ${bind('click', () => {
      S.omRhMenu = '';
      fn();
    })}>${esc(nm)}</button>`)
    .join('')}</div>`;
}
const omCloseInsp = () =>
  `<button class="btn sm" type="button" aria-label="關閉檢查器" ${bind('click', () => {
    S.omOpen = false;
    S.omRhMenu = '';
    render();
  })}>${svg('x', 13)}</button>`;

/* ================================================================== */
/* O-08 節奏規則檢查器                                                  */
/* ================================================================== */
function omCanRhEdit(x) {
  return !!x && !x.derivedFrom && omCanRhythmOwner(x);
}
/** 改一欄（只改那一欄，修 OP-15）。 */
function omRhSet(x, patch, label) {
  if (!omCanRhEdit(x)) return deny();
  commit('update', '節奏', x.title + ' · ' + label, () => {
    Object.assign(x, patch);
    omChangeNote({ parent: x.id }, label);
    return [esc(label)];
  });
}
/** 改規則：只影響未來（開始日在今天以前時，從今天起照新規則；已跑的紀錄不動，spine 照舊算進來）。 */
function omRhSetRule(x, parts) {
  const rrule = omRuleBuild(parts);
  if (rrule === x.rrule) return;
  const patch = { rrule };
  const past = x.dtstart && x.dtstart < TODAY && spine(x.dtstart, omAdd(TODAY, -1), { refTypes: ['session'] }).some(i => String(i.refId).split('|')[0] === x.id);
  if (past) patch.dtstart = TODAY;
  const text = opRuleText({ ...x, ...patch });
  omRhSet(x, patch, `規則改為「${text}」${past ? `，${omMd(TODAY)} 起生效；之前的紀錄不動` : ''}`);
}
function omRhDisable(x, anchor) {
  if (!omCanRhEdit(x)) return deny();
  ssotStatusPop(anchor, {
    title: '停用這個節奏',
    options: [
      { v: 'off', label: '停用', tone: 'danger', hint: '之後不再產生新的一次；過去的紀錄與履行率保留' },
      { v: '', label: '取消', tone: 'muted' }
    ],
    current: '',
    onPick: v => {
      if (v !== 'off') return;
      const until = x.dtstart && x.dtstart > TODAY ? x.dtstart : TODAY;
      omRhSet(x, { active: false, until }, `停用（${omMd(until)} 之後不再產生新的一次，過去紀錄保留）`);
    }
  });
}
function omRhEnable(x) {
  omRhSet(x, { active: true, until: null }, '恢復啟用');
}
/** 這個節奏有沒有別人記的那一次（第 42 輪：只有記的本人或負責人能刪；刪節奏會連紀錄一起刪）。 */
function omRhOthersLogged(x) {
  return (DB.sessions || []).some(s => s.rhythmId === x.id && s.author && s.author !== DB.me);
}
function omRhDelete(x, anchor) {
  if (!opGuard(x) || !omCanRhEdit(x)) return;
  if (!isOwner() && omRhOthersLogged(x)) return toast('這個節奏有別人記的紀錄，只有負責人能刪；不想再產生新的一次請用「停用」');
  ssotStatusPop(anchor, {
    title: '刪除節奏',
    options: [
      { v: 'del', label: '刪除', tone: 'danger', hint: '規則與每一次的紀錄一起刪除；只想不再產生新的一次請用「停用」' },
      { v: '', label: '取消', tone: 'muted' }
    ],
    current: '',
    onPick: v => {
      if (v !== 'del') return;
      commit('delete', '節奏', x.title, () => {
        DB.rhythms = DB.rhythms.filter(r => r.id !== x.id);
        DB.sessions = (DB.sessions || []).filter(s => s.rhythmId !== x.id);
        return ['日曆移除所有未來實例', '既有的履行紀錄一併移除'];
      });
      S.omOpen = false;
      S.omRhExp = '';
      render();
    }
  });
}
function omRhRuleInsp(r) {
  const x = RH(r.id);
  if (!x) return '';
  const can = omCanRhEdit(x);
  const on = x.active !== false;
  const parts = omRuleParts(x.rrule, x.dtstart);
  const set = patch => omRhSetRule(x, { ...parts, ...patch });
  const wdBtns = (sel, multi) =>
    `<span class="om-wd" role="group" aria-label="星期">${OP_WEEKDAYS.map(([k, zh]) => {
      const hit = multi ? sel.includes(k) : sel === k;
      return `<button type="button" class="om-wd-b${hit ? ' on' : ''}" aria-pressed="${hit}" aria-label="週${zh}" data-om-wd="${k}" ${
        can
          ? bind('click', () => {
              if (!multi) return hit || set({ nthDay: k });
              const next = hit ? sel.filter(d => d !== k) : sel.concat(k);
              if (!next.length) return toast('至少要選一天');
              set({ byday: next });
            })
          : 'disabled'
      }>${zh}</button>`;
    }).join('')}</span>`;
  const monthly = parts.freq === 'monthly';
  const ruleRow = monthly
    ? `<div class="om-rule-r"><select class="om-in om-nth" aria-label="每月哪一個" data-om-nth ${can ? '' : 'disabled'} ${bind('change', (event, element) => {
        const v = element.value;
        if (v === 'day') return set({ mode: 'day' });
        set({ mode: 'nth', nth: Number(v) });
      })}>${OM_NTH.map(([n, nm]) => `<option value="${n}" ${parts.mode === 'nth' && parts.nth === n ? 'selected' : ''}>${nm}</option>`).join('')}<option value="day" ${parts.mode === 'day' ? 'selected' : ''}>幾號</option></select>${
        parts.mode === 'nth'
          ? wdBtns(parts.nthDay, false)
          : `<input type="number" min="1" max="31" class="om-in om-mday" aria-label="每月幾號" value="${esc(String(parts.monthday))}" ${can ? '' : 'disabled'} ${bind('change', (event, element) => {
              const n = Math.round(Number(element.value));
              if (n >= 1 && n <= 31) set({ monthday: n });
            })}><span class="ssot-dim">號</span>`
      }</div>`
    : `<div class="om-rule-r"><span class="ssot-dim">每</span><select class="om-in om-ivl" aria-label="幾週一次" ${can ? '' : 'disabled'} ${bind('change', (event, element) => set({ interval: Number(element.value) || 1 }))}>${[1, 2, 3, 4]
        .map(n => `<option value="${n}" ${parts.interval === n ? 'selected' : ''}>${n}</option>`)
        .join('')}</select><span class="ssot-dim">週</span>${wdBtns(parts.byday, true)}</div>`;
  const next = omNextOcc(x, 3);
  const nextHtml = next.length
    ? next
        .map(d => `<button type="button" class="om-next-d" data-om-next="${esc(d)}" title="在列內展開這一次" ${bind('click', () => omRhExpand(x.id, d))}>${esc(omMd(d))} ${esc(omWdShort(d))}</button>`)
        .join('<span class="ssot-dim"> · </span>')
    : `<span class="ssot-dim">${on ? '規則算不出下一次' : '已停用，不再產生新的一次'}</span>`;
  const owners = (x.ownerIds || []).slice();
  const timeField = can
    ? `<input type="text" class="om-in" maxlength="20" aria-label="時間" placeholder="—" value="${esc(x.timeOfDay || '')}" ${bind('change', (event, element) => {
        const v = element.value.trim();
        if (v && !/^\d{1,2}:\d{2}$/.test(v)) return toast('時間寫成 14:00 這樣');
        if (v !== (x.timeOfDay || '')) omRhSet(x, { timeOfDay: v }, '時間改為 ' + (v || '不設'));
      })}>`
    : esc(x.timeOfDay || '—');
  const startField = can
    ? `<input type="date" class="om-in" aria-label="開始" value="${esc(x.dtstart || '')}" ${bind('change', (event, element) => {
        if (omIso(element.value) && element.value !== x.dtstart) omRhSet(x, { dtstart: element.value }, '開始日改為 ' + omMd(element.value));
      })}>`
    : esc(x.dtstart || '—');
  const media = (x.expectMedia || []).join(',');
  const mediaField = `<select class="om-in" aria-label="每次記錄" ${can ? '' : 'disabled'} ${bind('change', (event, element) => {
    if (element.value === media) return;
    omRhSet(x, { expectMedia: element.value ? element.value.split(',') : [] }, '每次記錄改為 ' + (element.selectedOptions[0] || {}).textContent);
  })}>${[
    ['', '不用記'],
    ['note', '質性紀錄'],
    ['note,audio', '質性紀錄 ＋ 錄音']
  ]
    .map(([v, nm]) => `<option value="${v}" ${v === media ? 'selected' : ''}>${nm}</option>`)
    .join('')}</select>`;
  const menuKey = 'rh:' + x.id;
  // ⋯：只有刪除（推導的不能刪）。欄位都在檢查器裡，不放「開完整表單」這種重複入口（第 36 輪畫面驗證）
  const menuItems = can && (isOwner() || !omRhOthersLogged(x)) ? [['刪除節奏', () => omRhDelete(x, root.querySelector('[data-om-more="' + CSS.escape(menuKey) + '"]')), true, 'data-om-rh-delete']] : [];
  const stateLink = !can
    ? ''
    : on
      ? `<button class="om-full" type="button" data-om-rh-off ${bind('click', (event, element) => omRhDisable(x, element))}>停用…</button>`
      : `<button class="om-full" type="button" data-om-rh-on ${bind('click', () => omRhEnable(x))}>恢復啟用</button>`;
  return `<aside class="ssot-insp om-insp om-rhr" aria-label="節奏檢查器" data-om-insp="${esc(r.key)}" data-om-rh-rule="${esc(x.id)}">
    <div class="ssot-insp-crumb">${svg('refresh', 12)}<span class="om-crumbt">節奏 · ${x.scope === 'personal' ? '個人' : '公司'} · ${on ? '啟用中' : '已停用'}</span>${stateLink}${omCrumbMenu(menuKey, menuItems)}${omCloseInsp()}</div>${omMenuList(menuKey, menuItems)}
    <h4>${
      can
        ? `<input type="text" class="om-in om-h4in" maxlength="120" aria-label="名稱" value="${esc(x.title)}" ${bind('change', (event, element) => {
            const v = element.value.trim();
            if (v && v !== x.title) omRhSet(x, { title: v }, '名稱改為「' + v + '」');
          })}>`
        : esc(x.title)
    }${x.derivedFrom ? ` <span class="ssot-lock" title="${esc(x.derivedFrom)}">${svg('lock', 11)} ${esc(x.derivedFrom)}</span>` : ''}</h4>
    <dl class="ssot-kv om-kv2">
      ${omKv(
        '類型',
        omSeg(
          '類型',
          x.kind === 'admin' ? 'admin' : 'ritual',
          [
            ['ritual', '節奏（算履行率）', '會議或習慣：沒跑會算斷層，進履行率'],
            ['admin', '行政週期（不算）', '發薪、勞健保、報稅：進日曆與提醒，不算履行率']
          ],
          v => omRhSet(x, { kind: v }, '類型改為' + (v === 'admin' ? '行政週期' : '節奏')),
          can
        )
      )}
      ${omKv('歸屬', omSeg('歸屬', x.scope === 'personal' ? 'personal' : 'company', [['company', '公司'], ['personal', '個人']], v => omRhSet(x, { scope: v }, '歸屬改為' + (v === 'personal' ? '個人' : '公司')), can))}
      ${omKv('參與', omWhoPick('參與', owners, next => omRhSet(x, { ownerIds: next }, '參與改為 ' + next.map(person).join('、')), can))}
      ${omKv('重複', omSeg('重複', parts.freq, [['weekly', '每週'], ['monthly', '每月']], v => set(v === 'monthly' ? { freq: 'monthly', mode: 'nth' } : { freq: 'weekly', byday: [parts.nthDay] }), can, 'data-om-freq') + ruleRow, 'om-rule')}
      ${omKv('時間', timeField)}
      ${omKv('開始', startField)}
      ${omKv('每次記錄', mediaField)}
      ${omKv('提醒', omRemindSel(x.remind, can, v => omRhSet(x, { remind: v }, '提醒改為 ' + (v || '不提醒'))))}
      ${x.projectId || can ? omKv('專案', pmLinkField('rhythm', x.id)) : ''}
    </dl>
    <div class="om-next" data-om-next-list><span class="om-next-l">接下來</span><div>${nextHtml}<div class="ssot-dim">改規則只影響未來；已跑的紀錄不動</div></div></div>
    ${can ? '' : `<div class="ssot-dim om-rh-ro">${x.derivedFrom ? '由條文或法規推導：規則跟著來源，只能記每一次' : '只有參與者能改這個節奏的規則'}</div>`}
    ${ssotNotes({ parent: x.id }, { placeholder: '加備註…　@ 提及、/ 叫 AI' })}
  </aside>`;
}

/* ================================================================== */
/* O-09 節奏的每一次（總表列內展開）                                    */
/* ================================================================== */
function omRhExpand(id, date) {
  S.omRhExp = id;
  S.omRhAt = date || '';
  S.omOpen = false;
  S.omSel = 'rh:' + id;
  if (S.wb !== 'operating' || S.tab !== 0) return nav('operating', 0);
  render();
  setTimeout(() => {
    const el = root.querySelector('[data-om-rx="' + CSS.escape(id) + '"]');
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
    const box = root.querySelector('#omRxNote');
    if (box) box.focus();
  }, 0);
}
/** 標記這一次（參與者；與伺服器 applySession 同一條）。 */
function omCanMark(x) {
  return !!x && (isOwner() || !(x.ownerIds || []).length || (x.ownerIds || []).includes(DB.me));
}
/** 這個節奏的每一次：接下來 2 次＋過去 6 次（新到舊），帶紀錄。 */
function omRhList(x) {
  const items = spine(omAdd(TODAY, -400), omAdd(TODAY, 120), { refTypes: ['session'] })
    .filter(i => String(i.refId).split('|')[0] === x.id)
    .map(i => {
      const date = String(i.refId).split('|')[1] || i.date;
      return { date, shown: i.date, s: SESS(x.id, date), future: date > TODAY };
    });
  const seen = new Set();
  const uniq = items.filter(i => (seen.has(i.date) ? false : (seen.add(i.date), true)));
  const fut = uniq.filter(i => i.future).sort((a, b) => (a.date < b.date ? -1 : 1)).slice(0, 2).reverse();
  const past = uniq.filter(i => !i.future).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 6);
  return { fut, past };
}
const omRxState = i => (i.s ? i.s.state : i.future ? 'fut' : 'miss');
function omRxChip(i, admin) {
  const st = omRxState(i);
  if (st === 'done') return '<span class="ssot-chip ok">已跑</span>';
  if (st === 'skip') return '<span class="ssot-chip muted">跳過</span>';
  if (st === 'moved') return `<span class="ssot-chip muted">改期 → ${esc(omMd(i.s.movedTo))}</span>`;
  if (st === 'fut') return '<span class="ssot-chip muted">待跑</span>';
  return `<span class="ssot-chip danger">${admin ? '逾期' : '該跑沒跑'}</span>`;
}
function omRowAfter(r, span) {
  if (!r || r.kind !== 'session' || S.omRhExp !== r.id) return '';
  const x = RH(r.id);
  if (!x) return '';
  const admin = x.kind === 'admin';
  const { fut, past } = omRhList(x);
  const marked = past.filter(i => i.s && i.s.state !== 'moved');
  const ran = past.filter(i => i.s && i.s.state === 'done').length;
  const at = S.omRhAt && past.concat(fut).some(i => i.date === S.omRhAt) ? S.omRhAt : (past.find(i => !i.s) || {}).date || '';
  const canMark = omCanMark(x);
  const row = i => {
    const open = i.date === at && !i.future;
    const note = i.s && i.s.note ? String(i.s.note) : '';
    return `<div class="om-rx-i${open ? ' open' : ''}${omRxState(i) === 'miss' ? ' miss' : ''}" data-om-rx-d="${esc(i.date)}"><button type="button" class="om-rx-d" ${i.future ? 'disabled' : ''} ${
      i.future
        ? ''
        : bind('click', () => {
            S.omRhAt = open ? '' : i.date;
            render();
          })
    }><b>${esc(omMd(i.date))} ${esc(omWdShort(i.date))}</b>${omRxChip(i, admin)}</button>${note && !open ? `<span class="om-rx-n" title="${esc(note)}">${esc(note)}</span>` : ''}</div>${open ? omRxEditor(x, i, canMark) : ''}`;
  };
  return `<tr class="om-rx-tr"><td colspan="${span}"><div class="om-rx" data-om-rx="${esc(x.id)}">
    <div class="om-rx-h"><span>每一次</span><em>近 ${past.length} 次 · ${admin ? '行政週期不算履行率' : `履行 ${ran} / ${marked.length + past.filter(i => !i.s).length}`}</em><button type="button" class="btn sm" aria-label="收起" ${bind('click', () => {
      S.omRhExp = '';
      render();
    })}>${svg('chevronUp', 13)}</button></div>
    ${fut.map(row).join('')}${past.map(row).join('') || '<div class="ssot-dim">還沒有過去的紀錄</div>'}
    <div class="om-rx-f">Enter 存並跳到下一個沒標記的一次 · Esc 收起${canMark ? '' : ' · 你不是這個節奏的參與者，只能看'}</div>
  </div></td></tr>`;
}
function omRxKey(rid, date) {
  return rid + '|' + date;
}
function omRxEditor(x, i, can) {
  const k = omRxKey(x.id, i.date);
  const s = i.s;
  const mark = S.omRhMark[k] || (s ? s.state : 'done');
  const ai = S.omRhAi[k];
  const note = S.omRhNote[k] != null ? S.omRhNote[k] : s && s.note ? s.note : '';
  const wantsNote = (x.expectMedia || []).includes('note') || !!(s && s.note) || x.kind !== 'admin';
  const seg = omSeg(
    '這一次',
    mark,
    [
      ['done', '已跑'],
      ['skip', '跳過'],
      ['moved', '改期到…']
    ],
    v => {
      S.omRhMark[k] = v;
      render();
      setTimeout(() => {
        const el = root.querySelector(v === 'moved' ? '#omRxMove' : '#omRxNote');
        if (el) el.focus();
      }, 0);
    },
    can,
    'data-om-rx-mark'
  );
  const move =
    mark === 'moved'
      ? `<input type="date" id="omRxMove" class="om-in" aria-label="改到哪天" min="${esc(omAdd(i.date, 1))}" value="${esc((s && s.movedTo) || S.omRhMark[k + '@'] || '')}" ${can ? '' : 'disabled'} ${bind('change', (event, element) => (S.omRhMark[k + '@'] = element.value))}>`
      : '';
  const aiLine = !can
    ? ''
    : ai && ai.busy
      ? `<span class="om-rx-ai">${svg('sparkles', 12)} 讀日誌中…</span>`
      : ai && ai.source
        ? `<span class="om-rx-ai on" data-om-rx-src title="${esc(ai.source.quote || '')}">${svg('sparkles', 12)} AI 草稿 · 來源：${esc(ssotSourceLabel(ai.source))}${ai.mock ? '（示範）' : ''}<em>改過再存</em></span>`
        : ai && ai.empty
          ? `<span class="ssot-dim">${esc(omMd(i.date))} 參與者的圓展空間日誌沒有寫，沒有可帶入的草稿</span>`
          : `<button type="button" class="om-rx-ai" data-om-rx-draft ${bind('click', () => omRxDraft(x, i.date))}>${svg('sparkles', 12)} 從日誌 ${esc(omMd(i.date))} 帶入草稿</button>`;
  return `<div class="om-rx-ed" data-om-rx-ed="${esc(k)}">
    <div class="om-rx-mk">${seg}${move}<span class="ssot-dim">改期會在新日期多一次，原日標為改期</span></div>
    ${
      wantsNote
        ? `<div class="om-rx-box"><textarea id="omRxNote" class="om-rx-ta" rows="2" maxlength="2000" aria-label="質性紀錄" placeholder="質性紀錄：這次談了什麼、決定了什麼" ${can ? '' : 'disabled'} ${bind('input', (event, element) => (S.omRhNote[k] = element.value))} ${bind(
            'keydown',
            (event, element) => omRxKeydown(event, element, x, i.date)
          )}>${esc(note)}</textarea>${aiLine}</div>`
        : ''
    }
    <div class="om-rx-act"><button type="button" class="btn sm pri" data-om-rx-save ${can ? '' : 'disabled'} ${bind('click', () => omRxSave(x, i.date, true))}>存</button></div>
  </div>`;
}
function omRxKeydown(e, el, x, date) {
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    S.omRhExp = '';
    S.omRhAt = '';
    render();
    return;
  }
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    S.omRhNote[omRxKey(x.id, date)] = el.value;
    omRxSave(x, date, true);
  }
}
/** 存這一次：狀態＋紀錄。AI 草稿要人改過才存（預檢 36-3）。存完跳到下一個沒標記的。 */
function omRxSave(x, date, jump) {
  if (!omCanMark(x)) return deny();
  const k = omRxKey(x.id, date);
  const s = SESS(x.id, date);
  const mark = S.omRhMark[k] || (s ? s.state : 'done');
  const note = (S.omRhNote[k] != null ? S.omRhNote[k] : s && s.note ? s.note : '').trim();
  const ai = S.omRhAi[k];
  if (ai && ai.draft && note && note === ai.draft.trim()) return toast('這是 AI 帶入的草稿，改過（至少看過、修一下）再存');
  const movedTo = mark === 'moved' ? S.omRhMark[k + '@'] || (s && s.movedTo) || '' : '';
  if (mark === 'moved' && (!omIso(movedTo) || movedTo <= date)) return toast('改期要選一個之後的日期');
  if (s && s.state === mark && (s.note || '') === note && (s.movedTo || '') === movedTo) {
    if (jump) omRxNext(x, date);
    return;
  }
  const nm = mark === 'done' ? '已跑' : mark === 'skip' ? '跳過' : '改期到 ' + omMd(movedTo);
  commit('update', '節奏', `${x.title} ${omMd(date)} → ${nm}`, () => {
    // 只動這一次的狀態與紀錄；別人寫的錄音檔名等欄位原樣保留
    if (s) Object.assign(s, { state: mark, movedTo, note, author: s.author || DB.me });
    else DB.sessions.push({ id: nid('SE'), rhythmId: x.id, occurrenceDate: date, state: mark, movedTo, note, audio: '', author: DB.me });
    omChangeNote({ parent: x.id }, `${omMd(date)} 這一次標為「${nm}」${note ? '，寫了紀錄' : ''}`);
    return [`${esc(omMd(date))} ${esc(nm)}`, '履行率與日曆已更新'];
  });
  delete S.omRhNote[k];
  delete S.omRhMark[k];
  delete S.omRhMark[k + '@'];
  delete S.omRhAi[k];
  if (jump) omRxNext(x, date);
}
function omRxNext(x, date) {
  const { past } = omRhList(x);
  const next = past.filter(i => !i.s && i.date !== date).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  S.omRhAt = next ? next.date : '';
  render();
  if (next) setTimeout(() => (root.querySelector('#omRxNote') || {}).focus && root.querySelector('#omRxNote').focus(), 0);
}
/** AI 草稿：只讀參與者那一天的圓展空間日誌；放進紀錄框，不存（人改過按存才寫）。預覽模式用規則示範。 */
async function omRxDraft(x, date) {
  const k = omRxKey(x.id, date);
  if (S.omRhAi[k] && S.omRhAi[k].busy) return;
  S.omRhAi[k] = { busy: true };
  render();
  try {
    let out;
    if (initialState.dataSource !== 'database') out = omRxMockDraft(x, date);
    else {
      const res = await fetch('/api/company/operating/ai/session-draft', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rhythmId: x.id, date }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        S.omRhAi[k] = null;
        return toast(esc((body && body.error) || 'AI 沒有完成，請再試一次'));
      }
      out = body;
    }
    if (!out || !out.draft) {
      S.omRhAi[k] = { empty: true };
      return;
    }
    S.omRhAi[k] = { draft: out.draft, source: out.source || null, mock: !!out.mock };
    S.omRhNote[k] = out.draft;
  } catch {
    S.omRhAi[k] = null;
    toast('連不上伺服器，AI 沒有完成');
  } finally {
    render();
    setTimeout(() => {
      const el = root.querySelector('#omRxNote');
      if (el) el.focus();
    }, 0);
  }
}
/** 預覽模式：參與者那一天在圓展空間的日誌行（與伺服器同一套：提到名稱的優先）。 */
function omRxMockDraft(x, date) {
  const team = (typeof journals === 'object' && journals && journals.team) || {};
  const who = (x.ownerIds || []).length ? x.ownerIds : [DB.me];
  const lines = [];
  who.forEach(w => {
    let section = '';
    let n = 0;
    (((team[w] || {})[date] || {}).blocks || []).forEach((b, idx) => {
      const t = String(b.text || '').trim();
      if (/^h[123]$/.test(b.t || '')) {
        section = t;
        n = 0;
        return;
      }
      if (!t || b.t === 'divider' || b.t === 'obj') return;
      n++;
      lines.push({ day: date, author: w, line: idx + 1, section, sectionLine: n, text: t });
    });
  });
  if (!lines.length) return { draft: '', source: null, mock: true };
  const name = String(x.title || '');
  lines.sort((a, b) => (b.text.includes(name) ? 1 : 0) - (a.text.includes(name) ? 1 : 0));
  const picked = lines.slice(0, 2);
  const first = picked[0];
  return {
    draft: omMd(date) + '：' + picked.map(l => l.text.replace(/[。.\s]+$/, '')).join('；').slice(0, 120) + '。',
    source: { kind: 'journal', ref: first.author, day: date, line: first.line, ...(first.section ? { section: first.section, sectionLine: first.sectionLine } : {}), quote: first.text.slice(0, 80) },
    mock: true
  };
}
/** 來源的段落（Need Decision 第 1 行、Yesterday 第 2 行）。 */
const omSourceLabelR21 = ssotSourceLabel;
ssotSourceLabel = function (src) {
  if (src && src.kind === 'journal' && src.section) {
    const day = src.day ? ssotMd(src.day) : '';
    return '日誌 ' + day + (src.ref ? ' · ' + (DB.people[src.ref] ? person(src.ref) : src.ref) : '') + ' · ' + src.section + ' 第 ' + (src.sectionLine || src.line) + ' 行';
  }
  return omSourceLabelR21(src);
};

/* 總表列：節奏的展開鈕（列內展開每一次，O-09） */
const omCellR21 = ssotCell;
ssotCell = function (col, row, tableId) {
  const html = omCellR21(col, row, tableId);
  if (tableId !== 'opMaster' || !row || row.kind !== 'session' || col.k !== 'title') return html;
  const open = S.omRhExp === row.id;
  return `<div class="om-rx-cell"><button type="button" class="om-rx-tg${open ? ' on' : ''}" aria-expanded="${open}" aria-label="${open ? '收起每一次' : '展開每一次'}" title="${open ? '收起' : '列內展開每一次'}" data-om-rx-tg="${esc(row.id)}" ${bind('click', event => {
    event.stopPropagation();
    if (open) {
      S.omRhExp = '';
      render();
    } else omRhExpand(row.id, '');
  })}>${svg(open ? 'chevronDown' : 'chevronRight', 12)}</button>${html}</div>`;
};
/* Esc 收起展開列（焦點不在輸入框時）；委派在 root，不綁在會被換掉的元素上 */
listen('keydown', e => {
  if (e.key !== 'Escape' || !S.omRhExp) return;
  const t = e.target;
  if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || '')) return;
  if (getById('ssotPopWrap') && getById('ssotPopWrap').classList.contains('on')) return;
  S.omRhExp = '';
  S.omRhAt = '';
  render();
});

/* ================================================================== */
/* O-10 活動檢查器                                                      */
/* ================================================================== */
const OM_CAT_ALIAS = { 出差: '旅遊', 生日: '慶生', 拜訪: '企業參訪', 行政: '行政事務' };
const omCat = c => OM_CAT_ALIAS[c] || c || '公司活動';
function omOcSet(o, patch, label, ent) {
  if (!omCanOccasion(o)) return deny();
  commit('update', ent || '活動', o.title + ' · ' + label, () => {
    Object.assign(o, patch);
    omChangeNote({ parent: o.id }, label);
    return [esc(label)];
  });
}
function omOcInsp(r) {
  const o = OCC(r.id);
  if (!o) return '';
  const can = omCanOccasion(o);
  const derived = !!o.derivedFrom;
  const canBody = can && !derived;
  const end = o.endOn && o.endOn > o.onDate ? o.endOn : o.onDate;
  const over = !!end && end <= TODAY;
  const st = r.st || omStatus(r);
  const folder = o.folderId ? (DB.folders || []).find(f => f.id === o.folderId) : null;
  const proj = P(o.projectId);
  const projField = o.folderId
    ? `<span class="om-locked om-oc-lock" data-om-oc-lock title="${esc('資料夾所在專案：' + ((proj && proj.t) || '—'))}">${esc(((proj && proj.t) || '—') + ' · 會議資料夾在這個專案')}${svg('lock', 12)}</span>`
    : pmLinkField('occasion', o.id) || esc((proj && proj.t) || '—');
  const openFolder = o.folderId
    ? `<button class="om-full" type="button" data-om-oc-folder ${bind('click', () => {
        if (typeof pmdOpen === 'function' && o.projectId) {
          S.proj = o.projectId;
          if (folder) S.pmFolder = folder.id;
          return pmdOpen(o.projectId, 'files');
        }
        nav('project', 0);
      })}>開會議資料夾 ${svg('chevronRight', 12)}</button>`
    : '';
  const cats = OP_CATS.map(c => [c, c]);
  const dateField = canBody
    ? `<span class="om-oc-date"><input type="date" class="om-in" aria-label="日期" value="${esc(o.onDate || '')}" ${bind('change', (event, element) => {
        const v = element.value;
        if (!omIso(v) || v === o.onDate) return;
        const patch = { onDate: v };
        if (!o.endOn || o.endOn === o.onDate || o.endOn < v) patch.endOn = v;
        omOcSet(o, patch, '日期改為 ' + omMd(v));
      })}>${
        (o.endOn && o.endOn !== o.onDate) || S.omOcEnd === o.id
          ? `<span class="ssot-dim">到</span><input type="date" class="om-in" aria-label="到（跨日）" min="${esc(o.onDate || '')}" value="${esc(o.endOn && o.endOn !== o.onDate ? o.endOn : '')}" ${bind('change', (event, element) => {
              const v = element.value || o.onDate;
              if (v < o.onDate) return toast('結束日不能早於開始日');
              S.omOcEnd = '';
              if (v !== (o.endOn || o.onDate)) omOcSet(o, { endOn: v }, v === o.onDate ? '改為單日' : '到 ' + omMd(v));
            })}>`
          : `<span class="ssot-dim">${esc(omWd(o.onDate))} · 單日</span><button type="button" class="om-full om-oc-span" data-om-oc-span ${bind('click', () => {
              S.omOcEnd = o.id;
              render();
            })}>跨日…</button>`
      }</span>`
    : omLocked(o.onDate ? omMd(o.onDate) + '（' + omWd(o.onDate) + '）' + (o.endOn && o.endOn !== o.onDate ? ' ～ ' + omMd(o.endOn) : ' · 單日') : '—');
  const text = (k, label, ph) =>
    can
      ? `<input type="text" class="om-in om-wide" maxlength="${k === 'at' ? 40 : 200}" aria-label="${esc(label)}" placeholder="${esc(ph || '—')}" value="${esc(o[k] || '')}" ${bind('change', (event, element) => {
          const v = element.value.trim();
          if (v !== (o[k] || '')) omOcSet(o, { [k]: v }, label + (v ? '改為「' + v + '」' : '清空'));
        })}>`
      : esc(o[k] || '—');
  const recap = over
    ? `<textarea class="om-rx-ta om-oc-recap" rows="2" maxlength="2000" aria-label="事後回顧" placeholder="當天發生了什麼、哪裡可以更好…" ${can ? '' : 'disabled'} ${bind('change', (event, element) => {
        const v = element.value.trim();
        if (v !== (o.recap || '')) omOcSet(o, { recap: v }, v ? '寫了事後回顧' : '清空事後回顧');
      })}>${esc(o.recap || '')}</textarea>`
    : `<textarea class="om-rx-ta om-oc-recap" rows="2" aria-label="事後回顧" placeholder="當天發生了什麼、哪裡可以更好…" disabled title="活動結束後才會要你寫"></textarea>`;
  const menuKey = 'oc:' + o.id;
  const menuItems = [].concat(can && !derived
    ? [
        [
          '刪除活動',
          () =>
            ssotStatusPop(root.querySelector('[data-om-more="' + CSS.escape(menuKey) + '"]'), {
              title: '刪除活動',
              options: [
                { v: 'del', label: '刪除', tone: 'danger', hint: o.folderId ? '會議資料夾留在專案裡' : '日曆與甘特一起移除' },
                { v: '', label: '取消', tone: 'muted' }
              ],
              current: '',
              onPick: v => {
                if (v !== 'del' || !opGuard(o)) return;
                commit('delete', '活動', o.title, () => {
                  DB.occasions = DB.occasions.filter(x => x.id !== o.id);
                  return ['日曆移除該活動'];
                });
                S.omOpen = false;
                render();
              }
            }),
          true,
          'data-om-oc-delete'
        ]
      ]
    : []);
  return `<aside class="ssot-insp om-insp om-oci" aria-label="活動檢查器" data-om-insp="${esc(r.key)}" data-om-oc="${esc(o.id)}">
    <div class="ssot-insp-crumb">${svg('calendar', 12)}<span class="om-crumbt">活動 · ${esc(omCat(o.cat))} · ${esc(st.label)}</span>${openFolder}${omCrumbMenu(menuKey, menuItems)}${omCloseInsp()}</div>${omMenuList(menuKey, menuItems)}
    <h4>${
      canBody
        ? `<input type="text" class="om-in om-h4in" maxlength="120" aria-label="標題" value="${esc(o.title)}" ${bind('change', (event, element) => {
            const v = element.value.trim();
            if (v && v !== o.title) omOcSet(o, { title: v }, '標題改為「' + v + '」');
          })}>`
        : esc((o.star ? '★ ' : '') + o.title)
    }${derived ? ` <span class="ssot-lock" title="${esc(o.derivedFrom)}">${svg('lock', 11)} ${esc(o.derivedFrom)}</span>` : ''}</h4>
    <dl class="ssot-kv om-kv2">
      ${omKv('類別', omSeg('類別', omCat(o.cat), cats, v => omOcSet(o, { cat: v }, '類別改為' + v), canBody, 'data-om-oc-cat'), 'om-cats')}
      ${omKv('日期', dateField)}
      ${omKv('時間', text('at', '時間', '14:00–15:30'))}
      ${omKv('地點', text('place', '地點'))}
      ${omKv('參與', omWhoPick('參與', (o.actorIds || []).slice(), next => omOcSet(o, { actorIds: next }, '參與改為 ' + next.map(person).join('、')), can))}
      ${omKv(
        '重要',
        `<span class="om-star"><button type="button" class="om-star-b${o.star ? ' on' : ''}" aria-pressed="${!!o.star}" data-om-oc-star ${can ? bind('click', () => omOcSet(o, { star: !o.star }, o.star ? '取消關鍵' : '標為 ★ 關鍵')) : 'disabled'}>${svg('star', 12)} 關鍵</button><span class="ssot-dim">會進衝期檢查</span></span>`
      )}
      ${omKv('連結專案', projField)}
      ${omKv('提醒', omRemindSel(o.remind, can, v => omOcSet(o, { remind: v }, '提醒改為 ' + (v || '不提醒'))))}
    </dl>
    <div class="om-recap"><div class="om-recap-h"><b>事後回顧</b><span class="ssot-dim">${over ? (o.recap ? '寫好了；改了會更新' : '活動結束了，寫一下回顧') : '活動結束後才會要你寫'}</span></div>${recap}</div>
    ${ssotNotes({ parent: o.id }, { placeholder: '加備註…　@ 提及、/ 叫 AI（/待決）' })}
  </aside>`;
}

/* ================================================================== */
/* O-11 承諾檢查器                                                      */
/* ================================================================== */
/** 沒參與承諾所在的專案（也不是承諾的負責人）：只看名稱與狀態（預檢 36-5）。 */
function omCmHidden(c) {
  // 第 42 輪：伺服器對沒參與的成員只送名稱與狀態（limited），負責、週期、專案都不在列上
  if (c && c.limited) return true;
  if (!c || isOwner() || c.owner === DB.me || !c.projectId) return false;
  const p = P(c.projectId);
  return !p || !pmIsMember(p);
}
function omCmClause(c) {
  const doc = (DB.docs || []).find(d => d.id === c.doc);
  const cl = doc && (doc.clauses || []).find(x => x.id === c.clause);
  return { doc, cl };
}
const OM_CADENCE = ['每週', '每月', '每季', '月／季平均'];
function omCmSet(c, label, apply) {
  if (!omCanCommit(c) || omCmHidden(c)) return deny();
  commit('update', '承諾', c.id + ' · ' + label, () => {
    apply();
    c.st = c.st === '已完成' ? '已完成' : commitStatus(c);
    omChangeNote({ parent: c.id }, label);
    return [esc(label), '狀態 → ' + esc(commitStatus(c))];
  });
}
/** 近 8 週的履行格：那一週有沒做到的紀錄＝紅、有做到的＝綠、沒有紀錄＝灰。 */
function omCmWeeks(c) {
  const mon = omMonday(TODAY);
  return Array.from({ length: 8 }, (_, i) => {
    const w = omAdd(mon, -7 * (7 - i));
    const to = omAdd(w, 6);
    const logs = (c.logs || []).filter(l => l.d >= w && l.d <= to);
    const st = logs.some(l => l.ok === false) ? 'bad' : logs.length ? 'ok' : 'none';
    return { w, st, logs };
  });
}
function omCmInsp(r) {
  const c = CMT(r.id);
  if (!c) return '';
  const hidden = omCmHidden(c);
  const can = omCanCommit(c) && !hidden;
  const st = omStatus(r);
  const { doc, cl } = omCmClause(c);
  const clause =
    !hidden && cl
      ? `<div class="om-clause" data-om-clause title="${esc(cl.text || cl.t || '')}"><b>${esc((doc ? doc.t : '') + ' ' + (cl.ref || ''))}</b><q>${esc(cl.text || cl.t || '')}</q></div>`
      : '';
  const seeAll =
    !hidden && doc
      ? `<button class="om-full" type="button" data-om-cm-clause ${bind('click', () => {
          S.doc = c.doc || S.doc;
          S.clause = c.clause || S.clause;
          nav('commit', c.dir === '外部' ? 1 : 0);
        })}>看條文全文 ${svg('chevronRight', 12)}</button>`
      : '';
  const cadence = can
    ? `<select class="om-in" aria-label="週期" ${bind('change', (event, element) => {
        const v = element.value;
        if (v !== (c.due || '')) omCmSet(c, '週期改為 ' + v, () => (c.due = v));
      })}>${[...new Set([...(c.due && !omIso(c.due) ? [c.due] : []), ...OM_CADENCE])].map(v => `<option ${v === c.due ? 'selected' : ''}>${esc(v)}</option>`).join('')}${omIso(c.due) ? `<option selected value="${esc(c.due)}">${esc(omMd(c.due))} 一次</option>` : ''}</select>`
    : esc(omIso(c.due) ? omMd(c.due) : c.due || '—');
  const weeks = hidden ? [] : omCmWeeks(c);
  const grid = weeks.length
    ? `<span class="om-cmw" role="img" aria-label="近 8 週履行">${weeks
        .map(w => `<i class="${w.st}" title="${esc(`${omMd(w.w)} 那一週：${w.logs.length ? w.logs.map(l => (l.ok === false ? '✗ ' : '✓ ') + l.t).join('；') : '沒有紀錄'}`)}"></i>`)
        .join('')}</span><em class="ssot-dim">近 8 週</em>`
    : '';
  const logs = hidden
    ? ''
    : (c.logs || [])
        .slice(0, 6)
        .map((l, idx) => {
          const key = c.id + '#' + idx;
          return `<div class="om-cml ${l.ok === false ? 'bad' : 'ok'}" data-om-cml="${idx}">${svg(l.ok === false ? 'flag' : 'check', 13)}<b>${esc(omMd(l.d))}</b><span title="${esc(l.t || '')}">${esc(l.t || '')}</span><em>${esc(l.src || '')}</em>${
            can
              ? `<button type="button" class="om-cml-x" aria-label="刪除這筆紀錄" title="刪除這筆紀錄" data-om-cml-del="${idx}" ${bind('click', (event, element) =>
                  ssotStatusPop(element, {
                    title: '刪除這筆紀錄',
                    options: [
                      { v: 'del', label: '刪除', tone: 'danger', hint: '狀態會依剩下的紀錄重算' },
                      { v: '', label: '取消', tone: 'muted' }
                    ],
                    current: '',
                    onPick: v => {
                      if (v !== 'del') return;
                      const at = c.logs.indexOf(l);
                      if (at < 0) return;
                      omCmSet(c, `刪除 ${omMd(l.d)} 的紀錄`, () => c.logs.splice(at, 1));
                    }
                  })
                )}>${svg('x', 12)}</button>`
              : ''
          }</div>`;
        })
        .join('');
  const add = S.omCmAdd && S.omCmAdd.id === c.id ? S.omCmAdd : null;
  const addRow = !can
    ? ''
    : add
      ? `<div class="om-cma" data-om-cm-add><input type="date" class="om-in" id="omCmD" aria-label="日期" value="${esc(add.d)}" ${bind('change', (event, element) => (add.d = element.value))}>${omSeg(
          '有沒有做到',
          add.ok ? 'ok' : 'bad',
          [
            ['ok', '做到'],
            ['bad', '沒做到']
          ],
          v => {
            add.ok = v === 'ok';
            render();
          },
          true
        )}<input type="text" class="om-in om-wide" id="omCmT" maxlength="200" aria-label="說明" placeholder="說明（例如：本週完成 2 次）" value="${esc(add.t)}" ${bind('input', (event, element) => (add.t = element.value))} ${bind('keydown', (event, element) => {
          if (event.isComposing || event.keyCode === 229) return;
          if (event.key === 'Enter') {
            event.preventDefault();
            add.t = element.value;
            omCmAddSave(c);
          }
          if (event.key === 'Escape') {
            S.omCmAdd = null;
            render();
          }
        })}><button type="button" class="btn sm pri" data-om-cm-save ${bind('click', () => omCmAddSave(c))}>存</button><button type="button" class="btn sm" ${bind('click', () => {
          S.omCmAdd = null;
          render();
        })}>取消</button></div>`
      : `<button type="button" class="om-cma-b" data-om-cm-addb ${bind('click', () => {
          S.omCmAdd = { id: c.id, d: TODAY, ok: true, t: '' };
          render();
          setTimeout(() => (root.querySelector('#omCmT') || {}).focus && root.querySelector('#omCmT').focus(), 0);
        })}>${svg('plus', 13)} 補一筆紀錄（日期、有沒有做到、說明）</button>`;
  const proj = P(c.projectId);
  return `<aside class="ssot-insp om-insp om-cmi" aria-label="承諾檢查器" data-om-insp="${esc(r.key)}" data-om-cm="${esc(c.id)}">
    <div class="ssot-insp-crumb">${svg('link', 12)}<span class="om-crumbt">承諾 · ${esc(c.dir || '內部')} · ${esc(c.id)}</span>${seeAll}${omCloseInsp()}</div>
    <h4>${esc(c.t || r.title)}</h4>
    ${clause}
    <dl class="ssot-kv om-kv2">
      ${omKv('狀態', `<span class="ssot-st ${ssotTone(st.tone)}">${esc(st.label)}</span><span class="ssot-dim">${hidden ? '你沒有參與這個專案，只看得到狀態' : '由最近的紀錄算出'}</span>`)}
      ${omKv('負責', can ? omInlineOwner(r, c.owner || '') : ssotCell({ type: 'person', get: () => r.who }, r, 'opMaster'))}
      ${omKv('週期', cadence)}
      ${proj ? omKv('專案', esc(proj.t)) : ''}
      ${hidden ? '' : omKv('履行紀錄', grid || '<span class="ssot-dim">—</span>')}
    </dl>
    ${hidden ? '' : `<div class="om-cmls">${logs || '<div class="ssot-dim">還沒有紀錄</div>'}</div>${addRow}`}
    ${hidden ? '' : ssotNotes({ parent: c.id }, { placeholder: '加備註…　@ 提及、/ 叫 AI（/落後原因）' })}
  </aside>`;
}
function omCmAddSave(c) {
  const add = S.omCmAdd;
  if (!add || add.id !== c.id) return;
  const d = (root.querySelector('#omCmD') || {}).value || add.d;
  const t = ((root.querySelector('#omCmT') || {}).value || add.t || '').trim();
  if (!omIso(d)) return toast('選一個日期');
  if (d > TODAY) return toast('紀錄是記已經發生的事，日期不能在今天之後');
  if (!t) return toast('寫一句說明');
  S.omCmAdd = null;
  omCmSet(c, `補一筆紀錄 ${omMd(d)}「${add.ok ? '做到' : '沒做到'}」`, () => {
    c.logs = c.logs || [];
    c.logs.push({ d, t, src: '手動 · 營運總表 · ' + person(DB.me), ok: !!add.ok, author: DB.me, at: nowts() });
    c.logs.sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0));
  });
}

/* 備註串的「/」指令：活動多一個 /待決、承諾多一個 /落後原因（伺服器同一條：只對那一種物件開放） */
OM_SLASH.push(
  { k: 'decisions', slash: '/待決', ic: 'flag', hint: '從參與者日誌的 Need Decision 找待決事項', only: 'occasion' },
  { k: 'reason', slash: '/落後原因', ic: 'search', hint: '從負責人的日誌找落後原因', only: 'commitment' }
);
const omSlashListR21 = omSlashList;
omSlashList = function (q) {
  const el = root.querySelector('#ssotNoteIn');
  const parent = el ? omSlashTarget(el) : '';
  const kind = OCC(parent) ? 'occasion' : CMT(parent) ? 'commitment' : '';
  return omSlashListR21(q).filter(c => !c.only || c.only === kind);
};
const omMockCommandR21 = omMockCommand;
omMockCommand = function (parent, cmd) {
  if (cmd !== 'decisions' && cmd !== 'reason') return omMockCommandR21(parent, cmd);
  const team = (typeof journals === 'object' && journals && journals.team) || {};
  const o = OCC(parent);
  const c = CMT(parent);
  const who = o ? o.actorIds || [] : c ? [c.owner] : [];
  const lines = [];
  who.forEach(w =>
    Object.keys(team[w] || {}).forEach(day => {
      let section = '';
      let n = 0;
      (team[w][day].blocks || []).forEach((b, idx) => {
        const t = String(b.text || '').trim();
        if (/^h[123]$/.test(b.t || '')) {
          section = t;
          n = 0;
          return;
        }
        if (!t || b.t === 'divider' || b.t === 'obj') return;
        n++;
        lines.push({ day, author: w, line: idx + 1, section, sectionLine: n, text: t });
      });
    })
  );
  lines.sort((a, b) => (a.day < b.day ? 1 : -1));
  const src = l => ({ kind: 'journal', ref: l.author, day: l.day, line: l.line, ...(l.section ? { section: l.section, sectionLine: l.sectionLine } : {}), quote: l.text.slice(0, 80) });
  if (cmd === 'decisions') {
    const hit = lines.find(l => /need\s*decision|待決/i.test(l.section || ''));
    return hit
      ? { x: `${person(hit.author)}日誌把「${hit.text.slice(0, 40).replace(/[。.？?\s]+$/, '')}」列為待決定，建議會前決定。`, source: src(hit) }
      : { x: '參與者最近的日誌沒有把跟這個活動有關的事列為待決定。', source: null };
  }
  const hit = lines.find(l => /blocker|卡點|yesterday|昨天/i.test(l.section || '')) || lines[0];
  return hit ? { x: `日誌 ${omMd(hit.day)} 寫到：「${hit.text.slice(0, 50).replace(/[。.\s]+$/, '')}」，可能是落後的原因。`, source: src(hit) } : { x: '負責人最近的日誌沒有提到落後的原因。', source: null };
};

/* ================================================================== */
/* O-12 一句話快速新增                                                  */
/* ================================================================== */
const OM_QA_KINDS = [
  { k: 'task', nm: '任務', ic: 'check', key: 'T', def: '要做完的一件事（屬於專案）' },
  { k: 'milestone', nm: '里程碑', ic: 'flag', key: 'M', def: '對外交付的時間點' },
  { k: 'session', nm: '節奏', ic: 'refresh', key: 'R', def: '會重複的會議或義務' },
  { k: 'occasion', nm: '活動', ic: 'calendar', key: 'E', def: '一次性的會面、行政、活動' },
  { k: 'commitment', nm: '承諾', ic: 'link', key: 'C', def: '從條文來的約定（在專案條文建立）' }
];
/** 新增任務能選的專案：負責人全部；成員只有參與的（伺服器同一條）。 */
function omQaProjects(kind) {
  const open = (DB.projects || []).filter(p => p.status !== '已結案');
  if (isOwner()) return open;
  // 安全線 H2 畫面複驗 B3：任務、里程碑也只能掛到可以整理的專案（只能檢視的不算；伺服器 applyIssue／applyMilestone 同一條）
  if (kind === 'task' || kind === 'milestone') return open.filter(p => typeof pmCanLinkTo === 'function' ? pmCanLinkTo(p) : pmIsMember(p));
  return open.filter(p => typeof pmCanLinkTo === 'function' ? pmCanLinkTo(p) : pmIsMember(p));
}
/** 規則版看懂（與伺服器 quick-add.ts 的 parseQuickText 同一套）。 */
function omQaParse(text, kind) {
  const raw = String(text || '').slice(0, 200);
  let rest = raw;
  let date = '';
  const dm = raw.match(/(?:^|[^\d])(\d{1,2})\/(\d{1,2})(?![\d/])/);
  if (dm) {
    const mo = Number(dm[1]);
    const d = Number(dm[2]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      let y = Number(TODAY.slice(0, 4));
      const pad = n => String(n).padStart(2, '0');
      let iso = `${y}-${pad(mo)}-${pad(d)}`;
      if (Date.parse(iso + 'T00:00:00Z') < Date.parse(TODAY + 'T00:00:00Z') - 60 * 86400000) iso = `${y + 1}-${pad(mo)}-${pad(d)}`;
      if (new Date(iso + 'T00:00:00Z').getUTCMonth() + 1 === mo) date = iso;
      rest = rest.replace(/(\d{1,2})\/(\d{1,2})(?:\s*[（(][^）)]{1,3}[）)])?/, ' ');
    }
  }
  const tm = raw.match(/(\d{1,2}:\d{2})\s*(?:[-–—~～到至]\s*(\d{1,2}:\d{2}))?/);
  const time = tm ? (tm[2] ? tm[1] + '–' + tm[2] : tm[1]) : '';
  if (tm) rest = rest.replace(tm[0], ' ');
  const who = [];
  rest = rest.replace(/@([^\s@★]+)/g, (all, name) => {
    const k = Object.keys(DB.people || {}).find(p => person(p).toLowerCase() === name.toLowerCase() || p.toLowerCase() === name.toLowerCase());
    if (k && !who.includes(k)) who.push(k);
    return k ? ' ' : all;
  });
  const star = /[★☆]/.test(raw);
  rest = rest.replace(/[★☆]/g, ' ');
  let projectId = '';
  let best = '';
  omQaProjects(kind).forEach(p => {
    const name = String(p.t || '');
    [name, ...name.split(/[・·|｜/（）()\s,，]+/).filter(t => t.length >= 2)].forEach(t => {
      if (t.length > best.length && rest.includes(t)) {
        best = t;
        projectId = p.id;
      }
    });
  });
  if (best) rest = rest.replace(best, ' ');
  let rrule = '';
  if (kind === 'session') {
    const WD = { 一: 'MO', 二: 'TU', 三: 'WE', 四: 'TH', 五: 'FR', 六: 'SA', 日: 'SU', 天: 'SU' };
    const NTH = { 一: 1, 二: 2, 三: 3, 四: 4, 1: 1, 2: 2, 3: 3, 4: 4, 最後一: -1, 最後: -1 };
    const nth = raw.match(/每月(?:的)?第\s*([一二三四1-4]|最後一?)\s*個?\s*(?:星期|週|周|禮拜)([一二三四五六日天])/);
    const md = raw.match(/每月\s*(\d{1,2})\s*[號日]/);
    const wk = raw.match(/每(兩|2)?\s*(?:週|周|星期|禮拜)([一二三四五六日天、,]+)/);
    if (nth) rrule = `FREQ=MONTHLY;BYDAY=${NTH[nth[1]] > 0 ? '+' : ''}${NTH[nth[1]]}${WD[nth[2]]}`;
    else if (md && Number(md[1]) >= 1 && Number(md[1]) <= 31) rrule = `FREQ=MONTHLY;BYMONTHDAY=${Number(md[1])}`;
    else if (wk) {
      const days = [...new Set(wk[2].split('').map(ch => WD[ch]).filter(Boolean))];
      if (days.length) rrule = `FREQ=WEEKLY;INTERVAL=${wk[1] ? 2 : 1};BYDAY=${days.join(',')}`;
    }
    if (rrule) rest = rest.replace(/每(?:月(?:的)?第\s*(?:[一二三四1-4]|最後一?)\s*個?\s*(?:星期|週|周|禮拜)[一二三四五六日天]|月\s*\d{1,2}\s*[號日]|(?:兩|2)?\s*(?:週|周|星期|禮拜)[一二三四五六日天、,]+)/, ' ');
  }
  const title = rest.replace(/\s+/g, ' ').trim().slice(0, 120);
  const cat = kind === 'occasion' ? (/行政|繳|申報|報稅|勞健保/.test(raw) ? '行政事務' : /參訪/.test(raw) ? '企業參訪' : /旅遊|出遊/.test(raw) ? '旅遊' : /慶生|生日/.test(raw) ? '慶生' : projectId || /客戶|會面|拜訪/.test(raw) ? '客戶會議' : '公司活動') : '';
  return { title, date, time, projectId, who, star, cat, rrule };
}
/** 打開快速新增列（右上「新增」、日曆「在某天新增」都走這裡）。 */
function omQaOpen(kind, date) {
  const proj = S.omProj && P(S.omProj) ? S.omProj : '';
  // 今天的看法右側是實況：新增回到總表（目前的專案篩選照帶）
  if (S.omNode === 'today' && S.wb === 'operating' && S.tab === 0) {
    S.omNode = 'all';
    S.omSt = 'open';
    S.omDate = 'from';
  }
  S.omQa = { kind: kind || (S.omType && S.omType !== 'commitment' ? S.omType : 'occasion'), text: '', presetDate: date || '', presetProj: proj, edits: {}, ai: null, fixMs: false };
  S.omOpen = false;
  S.omPick = {};
  if (S.wb !== 'operating' || S.tab !== 0) {
    nav('operating', 0);
  } else render();
  setTimeout(() => {
    const el = root.querySelector('#omQaIn');
    if (el) el.focus();
  }, 0);
}
/* 「新增」一律開總表第一列的快速新增（O-12：右上新增、日曆與甘特工具列、日曆某天都走這裡；舊的選擇器表單不再當入口） */
const omOpNewR21 = opNew;
opNew = function (date) {
  omQaOpen('', typeof date === 'string' && omIso(date) ? date : '');
};
function omQaClose() {
  S.omQa = null;
  render();
}
/** 草稿：規則看懂 → AI 看懂（有的話）→ 人改過的欄位，後者蓋前者。目前篩選的專案自動帶入。 */
function omQaDraft() {
  const q = S.omQa;
  if (!q) return null;
  const base = omQaParse(q.text, q.kind);
  const ai = q.ai && q.ai.text === q.text ? q.ai.draft : null;
  const d = { ...base, ...(ai || {}) };
  if (!d.date && q.presetDate) d.date = q.presetDate;
  if (!d.projectId && q.presetProj) d.projectId = q.presetProj;
  if (!d.who || !d.who.length) d.who = [DB.me];
  Object.assign(d, q.edits || {});
  // 26h：任務、里程碑只能掛到可以整理的專案——篩選帶入的、AI 看懂的專案若是本人只能檢視的，就不帶（不要等送出才被拒）
  if ((q.kind === 'task' || q.kind === 'milestone') && d.projectId && !omQaProjects(q.kind).some(p => p.id === d.projectId)) d.projectId = '';
  if (!d.title) d.title = '';
  return d;
}
/** 相關項目提醒：同專案裡名稱相近、日期待補的里程碑（例如「2 小時教育訓練」）。 */
function omQaRelated(d) {
  if (!d || !d.title || !d.date || d.title.length < 2) return null;
  const key = d.title.replace(/\s+/g, '');
  const ms = (DB.milestones || []).find(m => !m.dueOn && m.state !== 'done' && (!d.projectId || m.projectId === d.projectId) && (String(m.title).replace(/\s+/g, '').includes(key) || key.includes(String(m.title).replace(/\s+/g, '').replace(/^M\d+/, ''))));
  if (!ms) return null;
  const row = omRowOf('ms:' + ms.id);
  if (!row || !omCanDate(row)) return null;
  return ms;
}
function omQaRow(span) {
  const q = S.omQa;
  if (!q) return '';
  const k = OM_QA_KINDS.find(x => x.k === q.kind) || OM_QA_KINDS[3];
  const d = omQaDraft();
  const chips = [];
  if (q.text.trim()) {
    if (d.date) chips.push(['日期', omMd(d.date) + '（' + omWdShort(d.date) + '）']);
    if (d.time) chips.push(['時間', d.time]);
    if (d.projectId && P(d.projectId)) chips.push(['專案', String(P(d.projectId).t).split(/[・·]/)[0]]);
    if (d.who && d.who.length) chips.push(['負責', d.who.map(person).join('、')]);
    if (d.star) chips.push(['', '★ 關鍵']);
    if (d.rrule) chips.push(['規則', opRuleText({ rrule: d.rrule, dtstart: d.date || TODAY })]);
  }
  return `<tr class="om-qa-tr"><td colspan="${span}"><div class="om-qa" data-om-qa>
    <div class="om-qa-r">${svg('plus', 14)}<button type="button" class="om-qa-k" aria-haspopup="listbox" data-om-qa-kind ${bind('click', (event, element) => omQaKindPop(element))}>${svg(k.ic, 13)} ${esc(k.nm)} ${svg('chevronDown', 11)}</button><input id="omQaIn" class="om-qa-in" type="text" maxlength="200" autocomplete="off" aria-label="一句話新增" placeholder="一句話：9/30 柏翰 2 小時教育訓練 @Lily ★" value="${esc(q.text)}" ${bind('input', (event, element) => omQaInput(element, event))} ${bind('compositionstart', () => (omQaComposing = true))} ${bind('compositionend', (event, element) => {
      omQaComposing = false;
      omQaInput(element);
    })} ${bind('keydown', (event, element) => omQaKey(event, element))}></div>
    <div class="om-qa-p">${
      chips.length
        ? `<span class="om-qa-ai">${svg('sparkles', 12)} ${q.ai && q.ai.busy ? 'AI 看懂中…' : q.ai && q.ai.text === q.text ? 'AI 看懂' : '看懂'}：</span>${chips.map(([l, v]) => `<span class="om-qa-c">${l ? esc(l) + ' ' : ''}${esc(v)}</span>`).join('')}`
        : '<span class="ssot-dim">打一句話，日期、專案、@人、★ 會自動帶進右側草稿</span>'
    }<span class="om-qa-h">Enter 建立 · Tab ${initialState.dataSource === 'database' ? '請 AI 看懂、' : ''}補欄位 · Esc 取消</span></div>
  </div></td></tr>`;
}
let omQaTimer = 0;
let omQaComposing = false;
/**
 * 打字時不整頁重畫（會吃掉輸入、打斷注音組字）：停 250ms、而且不在組字中，才重畫一次「看懂」與右側草稿，
 * 重畫後把焦點與游標放回原處。
 */
function omQaInput(el, e) {
  if (!S.omQa) return;
  S.omQa.text = el.value;
  if ((e && e.isComposing) || omQaComposing) return;
  clearTimeout(omQaTimer);
  omQaTimer = setTimeout(() => {
    const cur = root.querySelector('#omQaIn');
    if (!S.omQa || omQaComposing || (cur && cur.value !== S.omQa.text)) return;
    const pos = cur ? cur.selectionStart : null;
    const focused = !!cur && (root.activeElement === cur || doc.activeElement === cur);
    render();
    const again = root.querySelector('#omQaIn');
    if (again && focused) {
      again.focus();
      try {
        if (pos != null) again.setSelectionRange(pos, pos);
      } catch {
        /* 某些輸入法狀態下不能設 */
      }
    }
  }, 250);
}
function omQaKey(e, el) {
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    clearTimeout(omQaTimer);
    return omQaClose();
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    clearTimeout(omQaTimer);
    S.omQa.text = el.value;
    return omQaCreate();
  }
  if (e.key === 'Tab' && !e.shiftKey) {
    e.preventDefault();
    S.omQa.text = el.value;
    omQaAskAi();
    setTimeout(() => {
      const f = root.querySelector('[data-om-qa-draft] input, [data-om-qa-draft] select');
      if (f) f.focus();
    }, 0);
  }
}
function omQaKindPop(anchor) {
  ssotStatusPop(anchor, {
    title: '要新增什麼',
    letters: { t: 'task', m: 'milestone', r: 'session', e: 'occasion', c: 'commitment' },
    options: OM_QA_KINDS.map(x => ({ v: x.k, label: x.nm, tone: x.k === S.omQa.kind ? 'pri' : 'muted', hint: x.def + ' · ' + x.key })),
    current: S.omQa ? S.omQa.kind : '',
    onPick: v => omQaKind(v)
  });
}
/* 類型浮層的字母鍵（T／M／R／E／C） */
listen('keydown', e => {
  const cfg = SSOT.pop;
  if (!cfg || !cfg.letters || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
  const v = cfg.letters[String(e.key || '').toLowerCase()];
  if (!v) return;
  e.preventDefault();
  ssotPopClose();
  omQaKind(v);
});
function omQaKind(v) {
  if (!S.omQa) return;
  if (v === 'commitment') {
    // 承諾從專案條文建立（O-11、預檢 36-6）：導過去
    S.omQa = null;
    toast('承諾要從條文建立：到專案的條文頁，選一條「建立承諾」');
    return nav('commit', 0);
  }
  S.omQa.kind = v;
  S.omQa.ai = null;
  render();
  setTimeout(() => (root.querySelector('#omQaIn') || {}).focus && root.querySelector('#omQaIn').focus(), 0);
}
/** Tab：請 AI 看懂（只填右側草稿，不建立）。預覽模式沒有伺服器，用規則版。 */
async function omQaAskAi() {
  const q = S.omQa;
  if (!q || !q.text.trim() || initialState.dataSource !== 'database') return render();
  if (q.ai && (q.ai.busy || q.ai.text === q.text)) return render();
  const text = q.text;
  q.ai = { busy: true, text: '' };
  render();
  try {
    const res = await fetch('/api/company/operating/ai/quick-parse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, kind: q.kind }) });
    const body = await res.json().catch(() => ({}));
    if (S.omQa !== q) return;
    if (!res.ok || !body.draft) {
      q.ai = null;
      return toast(esc((body && body.error) || 'AI 沒有看懂，欄位照規則帶入'));
    }
    // 只收你看得到的專案與人（伺服器已過濾；這裡再擋一次）
    const dr = body.draft;
    const projOk = !dr.projectId || omQaProjects(q.kind).some(p => p.id === dr.projectId);
    q.ai = { text, draft: { ...dr, projectId: projOk ? dr.projectId : '', who: (dr.who || []).filter(k => DB.people[k]) }, mock: !!body.mock };
  } catch {
    if (S.omQa === q) q.ai = null;
    toast('連不上伺服器，欄位照規則帶入');
  } finally {
    render();
  }
}
function omQaEdit(k, v) {
  if (!S.omQa) return;
  S.omQa.edits[k] = v;
  render();
}
/** 右側草稿＝該類型的欄位；只有一個主按鈕「建立」。 */
function omQaSide() {
  const q = S.omQa;
  if (!q || !q.text.trim()) return '';
  const k = OM_QA_KINDS.find(x => x.k === q.kind) || OM_QA_KINDS[3];
  const d = omQaDraft();
  const projs = omQaProjects(q.kind);
  const projSel = (label, required) =>
    `<select class="om-in" aria-label="${esc(label)}" data-om-qa-f="projectId" ${bind('change', (event, element) => omQaEdit('projectId', element.value))}>${required ? '' : '<option value="">（無）</option>'}${
      required && !d.projectId ? '<option value="" selected>選一個專案…</option>' : ''
    }${projs.map(p => `<option value="${esc(p.id)}" ${p.id === d.projectId ? 'selected' : ''}>${esc(p.t)}</option>`).join('')}</select>`;
  const dateIn = (label, key) => `<input type="date" class="om-in" aria-label="${esc(label)}" data-om-qa-f="date" value="${esc(d.date || '')}" ${bind('change', (event, element) => omQaEdit(key || 'date', element.value))}>`;
  const who = omWhoPick('參與', d.who, next => omQaEdit('who', next), true);
  let fields = '';
  if (q.kind === 'task')
    fields =
      omKv('專案', projSel('專案', true)) +
      omKv('負責', `<select class="om-in" aria-label="負責" data-om-qa-f="owner" ${bind('change', (event, element) => omQaEdit('who', element.value ? [element.value] : []))}>${Object.keys(DB.people)
        .map(p => `<option value="${esc(p)}" ${p === d.who[0] ? 'selected' : ''}>${esc(person(p))}</option>`)
        .join('')}</select>`) +
      omKv('到期', dateIn('到期'));
  else if (q.kind === 'milestone') fields = omKv('專案', projSel('專案', true)) + omKv('目標日', dateIn('目標日'));
  else if (q.kind === 'session') {
    const rr = d.rrule || omRuleBuild(omRuleParts('', d.date || TODAY));
    fields =
      omKv('規則', `<span>${esc(opRuleText({ rrule: rr, dtstart: d.date || TODAY }))}</span><span class="ssot-dim">建立後可在檢查器改</span>`) +
      omKv('開始', dateIn('開始')) +
      omKv('時間', `<input type="text" class="om-in" maxlength="20" aria-label="時間" value="${esc(d.time || '')}" placeholder="14:00" ${bind('change', (event, element) => omQaEdit('time', element.value.trim()))}>`) +
      omKv('參與', who);
  } else
    fields =
      omKv('類別', omSeg('類別', d.cat || '公司活動', OP_CATS.map(c => [c, c]), v => omQaEdit('cat', v), true)) +
      omKv('日期', dateIn('日期')) +
      omKv('時間', `<input type="text" class="om-in" maxlength="40" aria-label="時間" value="${esc(d.time || '')}" placeholder="14:00–16:00" ${bind('change', (event, element) => omQaEdit('time', element.value.trim()))}>`) +
      omKv('連結專案', projSel('連結專案', false)) +
      omKv('參與', who) +
      omKv('重要', `<button type="button" class="om-star-b${d.star ? ' on' : ''}" aria-pressed="${!!d.star}" ${bind('click', () => omQaEdit('star', !d.star))}>${svg('star', 12)} 關鍵</button>`);
  const rel = q.kind === 'occasion' || q.kind === 'task' ? omQaRelated(d) : null;
  const relHtml = rel
    ? `<div class="om-qa-rel" data-om-qa-rel>${svg('sparkles', 13)}<div><b>提醒</b><span>${esc((P(rel.projectId) || {}).t ? String(P(rel.projectId).t).split(/[・·]/)[0].trim() : '')}有一筆里程碑「${esc(rel.title)}」日期待補，要不要同時把它設成 ${esc(omMd(d.date))}？</span><em class="ssot-dim">規則：同專案、名稱相近、日期待補</em></div></div>`
    : '';
  return `<aside class="ssot-insp om-insp om-qad" aria-label="新增草稿" data-om-qa-draft>
    <div class="ssot-insp-crumb">${svg(k.ic, 12)}<span class="om-crumbt">新${esc(k.nm)} · 草稿（還沒建立）</span><button class="btn sm" type="button" aria-label="取消新增" ${bind('click', () => omQaClose())}>${svg('x', 13)}</button></div>
    <h4><input type="text" class="om-in om-h4in" maxlength="120" aria-label="名稱" data-om-qa-f="title" value="${esc(d.title)}" placeholder="名稱" ${bind('change', (event, element) => omQaEdit('title', element.value.trim()))}></h4>
    <dl class="ssot-kv om-kv2">${fields}</dl>
    ${relHtml}
    <div class="om-qa-act"><button type="button" class="btn pri" data-om-qa-create ${bind('click', () => omQaCreate())}>建立${esc(k.nm)}</button>${
      rel
        ? `<button type="button" class="btn${q.fixMs ? ' on' : ''}" aria-pressed="${!!q.fixMs}" data-om-qa-fix ${bind('click', () => {
            q.fixMs = !q.fixMs;
            render();
          })}>${q.fixMs ? svg('check', 12) + ' ' : ''}同時補里程碑日期</button>`
        : ''
    }</div>
  </aside>`;
}
/** 建立：人按了才寫（走命令管線）；任務沿用專案權限。 */
function omQaCreate() {
  const q = S.omQa;
  if (!q) return;
  const d = omQaDraft();
  if (!d.title) return toast('寫一個名稱');
  const kind = q.kind;
  const projs = omQaProjects(kind);
  if ((kind === 'task' || kind === 'milestone') && !projs.some(p => p.id === d.projectId)) return toast(kind === 'task' ? '任務要屬於一個你參與的專案' : '里程碑要屬於一個你參與的專案');
  if (d.projectId && !projs.some(p => p.id === d.projectId)) return toast('只能連結你參與的專案');
  if (d.date && !omIso(d.date)) return toast('日期格式不對');
  const rel = q.fixMs ? omQaRelated(d) : null;
  const fix = () => {
    if (!rel || !d.date) return [];
    const row = omRowOf('ms:' + rel.id);
    const x = row ? omApplyDate(row, d.date) : '';
    return x ? [esc(x)] : [];
  };
  let id = '';
  if (kind === 'task') {
    // 26h：新增任務要能整理這個專案（只能檢視的不行；伺服器 applyIssue 同一條）
    if (!isOwner() && !(typeof pmCanLinkTo === 'function' ? pmCanLinkTo(P(d.projectId)) : pmIsMember(P(d.projectId)))) return deny();
    id = nid('ISS');
    commit('create', 'Issue', d.title, () => {
      DB.issues.push({ id, t: d.title, p: d.projectId, owner: d.who[0] || DB.me, size: 'M', pri: 2, st: 'Todo', created: TODAY, started: '', done: '', due: d.date || '', blocker: '', exp: '', ev: 0, rel: [], cf: {}, sub: [], author: DB.me, kind: 'TODO', msId: '' });
      return [`專案 <b>${esc((P(d.projectId) || {}).t || '')}</b> 多一件任務`, ...fix()];
    });
    S.omSel = 'tk:' + id;
  } else if (kind === 'milestone') {
    id = nid('MS');
    commit('create', '里程碑', d.title, () => {
      DB.milestones.push({ id, projectId: d.projectId, title: d.title, dueOn: d.date || '', accept: '', state: 'open', derivedFrom: '', remind: '前 3 日', author: DB.me });
      return [d.date ? `日曆 <b>${esc(omMd(d.date))}</b> 新增 ★ 里程碑` : '日期待補，填了才進日曆'];
    });
    S.omSel = 'ms:' + id;
  } else if (kind === 'session') {
    const start = d.date || TODAY;
    const rrule = d.rrule || omRuleBuild(omRuleParts('', start));
    id = nid('RH');
    commit('create', '節奏', d.title, () => {
      DB.rhythms.push({ id, title: d.title, kind: 'ritual', scope: 'company', ownerIds: d.who.length ? d.who : [DB.me], rrule, dtstart: start, until: null, timeOfDay: /^\d{1,2}:\d{2}/.test(d.time || '') ? d.time.slice(0, 5) : '', timezone: 'Asia/Taipei', expectMedia: ['note'], remind: '前 1 日', active: true, derivedFrom: '', projectId: d.projectId || '', author: DB.me });
      return [`規則 <b>${esc(opRuleText({ rrule, dtstart: start }))}</b>`];
    });
    S.omSel = 'rh:' + id;
  } else {
    const on = d.date || TODAY;
    id = nid('OC');
    commit('create', '活動', d.title, () => {
      DB.occasions.push({ id, title: d.title, cat: d.cat || '公司活動', onDate: on, endOn: on, at: d.time || '', place: '', actorIds: d.who.length ? d.who : [DB.me], projectId: d.projectId || '', star: !!d.star, recap: '', remind: '前 1 日', prep: [], media: [], derivedFrom: '', author: DB.me });
      return [`日曆 <b>${esc(omMd(on))}</b> 新增活動`, ...fix()];
    });
    S.omSel = 'oc:' + id;
  }
  S.omQa = null;
  S.omOpen = true;
  render();
}
/* 總表：第一列是快速新增；右側草稿取代檢查器（在 operating-master 的 omSideExtra／omRowAfter 掛點） */
function omSideExtra() {
  return S.omQa && S.omNode !== 'today' ? omQaSide() : '';
}
const omTableR21 = ssotTable;
ssotTable = function (cfg) {
  if (!cfg || cfg.id !== 'opMaster') return omTableR21(cfg);
  // 右側有草稿時表格跟檢查器開著一樣收成重點欄
  const compact = cfg.compact || !!(S.omQa && S.omQa.text.trim() && S.omNode !== 'today');
  const html = omTableR21({ ...cfg, compact, after: omRowAfter });
  if (!S.omQa) return html;
  const span = (cfg.cols || []).filter(c => !(compact && c.opt)).length + (cfg.pick ? 1 : 0);
  return html.replace('<tbody>', '<tbody>' + omQaRow(span));
};

/* ---------- 示範資料（只在 showcase 的純示範資料上補；不得含帳號、手機、email） ---------- */
/* 正式資料＋示例模式（dataSource＝database）不補：補的列會被自動保存送出去（check-journal-after S） */
if (initialState.mode === 'showcase' && initialState.dataSource !== 'database') {
  const rh = t => (DB.rhythms || []).find(r => r.title === t);
  const monthly = rh('月營運會議');
  // 月營運會議：每月第三個週五 14:00（after O-08；第 21 輪驗證要求補）
  if (monthly && !/BYDAY=\+3FR/.test(monthly.rrule || '')) Object.assign(monthly, { rrule: 'FREQ=MONTHLY;BYDAY=+3FR', timeOfDay: monthly.timeOfDay || '14:00' });
  if (monthly && !(monthly.ownerIds || []).length) monthly.ownerIds = ['yz', 'lily'];
  const pay = rh('發薪日');
  if (pay && !(pay.ownerIds || []).length) pay.ownerIds = ['yz'];
  // 公司學習日：每月第三個週二、半天（after O-09）；換掉第 21 輪照每週補的示範紀錄，改成每月的每一次
  const learn = rh('公司學習日');
  if (learn && !DB.__omR36Learn) {
    DB.__omR36Learn = true;
    Object.assign(learn, { rrule: 'FREQ=MONTHLY;BYDAY=+3TU', ownerIds: ['yz', 'lily'], dtstart: omAdd(TODAY, -120), expectMedia: ['note'] });
    DB.sessions = (DB.sessions || []).filter(x => x.rhythmId !== learn.id);
    const past = expandRule(learn.rrule, learn.dtstart, { from: learn.dtstart, to: omAdd(TODAY, -1) }, null);
    const memo = ['Workspace 管理後台練習', '試 AI 會議記錄工具，決定先用 Gemini'];
    past.forEach((d, k) => {
      // 最近一次留著沒標：示範「該跑沒跑」；更早的都跑了
      if (k === past.length - 1) return;
      DB.sessions.push({ id: 'SE-R36-L' + k, rhythmId: learn.id, occurrenceDate: d, state: 'done', movedTo: '', note: memo[k % memo.length], audio: '', author: 'yz' });
    });
    // 沒標的那一天，宇星的圓展空間日誌有寫到學習日：示範「從日誌帶入草稿」（journals 在載入後才建立，延到下一拍）
    const missed = past[past.length - 1];
    if (missed)
      setTimeout(() => {
        const book = journals && journals.team && journals.team.yz;
        if (!book || book[missed]) return;
        book[missed] = {
          title: missed.replace(/-/g, '') + ' · 戴宇星',
          blocks: [
            { id: 'b-r36-1', t: 'h3', ind: 0, text: 'Today' },
            { id: 'b-r36-2', t: 'p', ind: 0, text: '整理 9 月報價' },
            { id: 'b-r36-3', t: 'p', ind: 0, text: '下午公司學習日：Workspace 權限與共用雲端練習，決定下月練習匯出與備份' }
          ]
        };
      }, 0);
  }
  // 週一拍攝前確認（Lily 個人、每週一）：after O-08／O-09 的列
  if (!rh('週一拍攝前確認') && !DB.__omR36Shoot) {
    DB.__omR36Shoot = true;
    const id = 'RH-R36-SHOOT';
    DB.rhythms.push({ id, title: '週一拍攝前確認', kind: 'ritual', scope: 'personal', ownerIds: ['lily'], rrule: 'FREQ=WEEKLY;INTERVAL=1;BYDAY=MO', dtstart: omAdd(omMonday(TODAY), -56), until: null, timeOfDay: '09:30', timezone: 'Asia/Taipei', expectMedia: ['note'], remind: '前 1 日', active: true, derivedFrom: '', projectId: '', author: 'lily' });
    expandRule('FREQ=WEEKLY;INTERVAL=1;BYDAY=MO', omAdd(omMonday(TODAY), -56), { from: omAdd(TODAY, -60), to: omAdd(TODAY, -1) }, null).forEach((d, k) =>
      DB.sessions.push({ id: 'SE-R36-S' + k, rhythmId: id, occurrenceDate: d, state: 'done', movedTo: '', note: '', audio: '', author: 'lily' })
    );
  }
  const nhi = rh('勞健保繳費');
  if (nhi && nhi.active !== false) Object.assign(nhi, { active: false, until: TODAY });
  const notes = DB.objectComments || (DB.objectComments = []);
  const has = id => notes.some(n => n.id === id);
  if (monthly && !has('NOTE-R36-1')) notes.push({ id: 'NOTE-R36-1', parent: monthly.id, w: 'yz', x: '10 月起改到第三個週四？等 Lily 確認。', ts: '10:20:00', day: TODAY });
  // 掛在 Lily 沒參與的專案（會計 SSOT）的承諾：成員只看得到名稱與狀態（預檢 36-5），負責人看得到條文與紀錄
  const acc = (DB.projects || []).find(p => /會計 SSOT/.test(p.t || '') && p.owner !== 'lily');
  if (acc && !(DB.commitments || []).some(c => c.id === 'C-016'))
    DB.commitments.push({ id: 'C-016', doc: '', clause: '', dir: '外部', t: '會計 SSOT 月結對帳每月一次', owner: 'yz', st: '履行中', due: '每月', projectId: acc.id, logs: [{ d: omAdd(TODAY, -12), t: '8 月月結對帳完成', src: '手動 · 月度回顧', ok: true, author: 'yz' }] });
  const cowork = (DB.commitments || []).find(c => /cowork/.test(c.t || ''));
  if (cowork && !has('NOTE-R36-2'))
    notes.push(
      { id: 'NOTE-R36-2', parent: cowork.id, w: 'ai', x: '本週少一次是因為宇星在外跑一對一，不是忘記。', ts: '09:30:00', day: TODAY, aiNote: true, command: 'reason', source: { kind: 'journal', ref: 'yz', day: omAdd(TODAY, -3), line: 3, section: 'Yesterday', sectionLine: 2, quote: '下午在外面跑一對一' } },
      { id: 'NOTE-R36-3', parent: cowork.id, w: 'yz', x: '下週補三次。', ts: '09:40:00', day: TODAY }
    );
  // 會計 SSOT 會面（after O-10）：兩人、時間、地點，備註串有一則 /待決 的 AI 備註
  const meet = (DB.occasions || []).find(o => o.title === '會計 SSOT 會面') || (DB.occasions || []).find(o => o.title === '驗收前確認');
  if (meet && !has('NOTE-R36-4')) {
    // 參與只補負責人：Lily 沒參與「會計 SSOT」專案（專案詳情的檢查以此為準），示範不把她加進那個專案的會議
    if (!(meet.actorIds || []).length) meet.actorIds = ['yz'];
    if (!meet.at) meet.at = '14:00–15:30';
    if (!meet.place) meet.place = '會計師事務所（信義）';
    notes.push({ id: 'NOTE-R36-4', parent: meet.id, w: 'ai', x: '宇星日誌把「要不要帶價格表」列為待決定，建議會前決定。', ts: '11:05:00', day: TODAY, aiNote: true, command: 'decisions', source: { kind: 'journal', ref: 'yz', day: TODAY, line: 6, section: 'Need Decision', sectionLine: 1, quote: '要不要帶價格表' } });
  }
}

/* ---------- 承諾與來源文件的寫入權限（第 36 輪安全驗證：前端與伺服器同一條） ---------- */
/* 來源文件（條文）只有負責人維護；成員從條文建承諾時負責人只能是自己（伺服器 applyDocument／applyCommitment）。 */
const omFormSourceDocR36 = formSourceDoc;
formSourceDoc = function (dir) {
  if (!isOwner()) return toast('承諾的來源文件由負責人維護；需要新增請告訴負責人');
  return omFormSourceDocR36(dir);
};
const omFormCommitmentR36 = formCommitment;
formCommitment = function (docId, clauseId) {
  const out = omFormCommitmentR36(docId, clauseId);
  if (!isOwner()) {
    // 成員建的承諾負責人是自己（下拉預設換成自己）
    const sel = root.querySelector('#f_owner');
    if (sel) sel.value = DB.me;
  }
  return out;
};
