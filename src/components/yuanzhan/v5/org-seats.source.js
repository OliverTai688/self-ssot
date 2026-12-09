/* ── 成員與席位（PLN-077 第 32 輪 · G-09 ③、G-11 頁首 · Owner #30、#46）──────────────
   席位從環境變數搬到資料表 operating_seats（src/lib/services/yuanzhan-seat.service.ts）。
   這一層只畫「設定 › 組織 › 成員與席位」那一塊與「身分與可見性」頁首：
   - 負責人席位：新增成員（email＋顯示名）、停用／恢復、看最近登入；負責人那一列鎖住（保底）。
   - 共用帳號：可停用／恢復，但要確認兩次（伺服器也要求 confirmShared）。
   - 其他人（含共用帳號本身）只看得到表，沒有按鈕；伺服器同一條規則，畫面只是不給入口。
   - 介面示例（沒有登入）：列出席位種類，按鈕不出現。
   ───────────────────────────────────────────────────────────────────────────── */
let OS_ASK = null; // { id, op, step }：表格裡正在確認的那一列
let OS_BUSY = false;

function osSeats() {
  if (SETTINGS) return SETTINGS.seats || [];
  return Object.keys(DB.people).map(actor => ({ id: null, email: null, displayName: null, actor, role: actor === 'yz' ? 'owner' : 'member', canSwitchActor: false, status: 'ACTIVE', locked: actor === 'yz', lastSeenAt: null }));
}
function osEditable() { return !!(SETTINGS && SETTINGS.seatsEditable); }
function osWhen(iso) {
  if (!iso) return '還沒登入';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function osPerson(actor) { return DB.people[actor] || { n: actor, s: '?', cls: '' }; }
/* 工作台身分欄（第 26l 輪）：每位成員有自己的工作台身分（seat.key），名字用席位的顯示名稱，不再一律顯示 Lily。 */
function osIdentity(seat) {
  const key = seat.key || seat.actor;
  const base = osPerson(key);
  if (seat.role === 'owner' || !seat.displayName) return base;
  const n = String(seat.displayName);
  return { n, s: (Array.from(n)[0] || '?').toUpperCase(), cls: base.cls || 'av-lily' };
}
function osLogin(s) {
  if (!s.email) return s.role === 'owner' ? '負責人席位' : '成員席位';
  return s.email;
}
const OS_ACTION = { 'org.seat.added': '新增成員', 'org.seat.disabled': '停用', 'org.seat.restored': '恢復', 'org.seat.bootstrapped': '從環境變數匯入', 'org.seat.access_changed': '調整可見範圍' };

/* 第 26j 輪（Owner #85 成員身分分開）：每位成員預設只看得到自己的收據、收件、上傳；
   負責人可以替某位成員打開「看其他成員的…」。只放寬讀取，伺服器照 operating_seats.peer_access 放行（AUT-011）。 */
const OS_PEER = [
  { k: 'receipts', t: '收據與收件' },
  { k: 'uploads', t: '上傳的檔' },
];
function osPeerOn(seat) { return OS_PEER.filter(x => (seat.peerAccess || []).includes(x.k)); }
function osPeerSub(seat) {
  const on = osPeerOn(seat);
  return on.length ? `<em class="os-sub" data-os-peer-sub>可看其他成員的${esc(on.map(x => x.t).join('、'))}</em>` : '';
}
function osPeerEditable(seat) { return osEditable() && !!seat.id && seat.role !== 'owner' && !seat.canSwitchActor && seat.status !== 'DISABLED'; }
function osPeer(seat) {
  if (!osPeerEditable(seat)) return deny();
  const on = new Set(seat.peerAccess || []);
  openModal('可見範圍', `${esc(seat.displayName || seat.email)} 預設只看得到自己的。打開後只能看、不能改。`,
    `<div class="os-form">${OS_PEER.map(x => `<label class="os-chk"><input type="checkbox" data-os-peer-k="${x.k}"${on.has(x.k) ? ' checked' : ''}><span>看得到其他成員的${x.t}</span></label>`).join('')}
      <div class="os-err" id="osPeerErr" role="alert"></div></div>`,
    `<button class="btn" ${bind('click', () => closeModal())}>取消</button><button class="btn pri" id="osPeerGo" ${bind('click', () => osPeerSubmit(seat))}>儲存</button>`);
}
function osPeerSubmit(seat) {
  if (OS_BUSY) return;
  const picked = OS_PEER.map(x => x.k).filter(k => { const el = $(`[data-os-peer-k="${k}"]`); return !!(el && el.checked); });
  const err = $('#osPeerErr');
  const btn = $('#osPeerGo');
  OS_BUSY = true;
  if (btn) btn.disabled = true;
  osSend({ op: 'access', seatId: seat.id, peerAccess: picked })
    .then(() => {
      closeModal();
      toast(`已更新可見範圍：<b>${esc(seat.email)}</b>　已寫進稽核紀錄`);
    })
    .catch(e => { if (err) { err.textContent = e.message || '席位沒有存起來。'; err.classList.add('on'); } })
    .finally(() => { OS_BUSY = false; if (btn) btn.disabled = false; repaintSettings(); });
}

async function osSend(body) {
  const res = await fetch('/api/company/settings/seats', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload.error || '席位沒有存起來。');
  if (SETTINGS) {
    if (Array.isArray(payload.seats)) SETTINGS.seats = payload.seats;
    if (Array.isArray(payload.changes)) SETTINGS.orgChanges = payload.changes;
  }
  return payload;
}

async function osStatus(seat, op, confirmShared) {
  if (OS_BUSY) return;
  OS_BUSY = true;
  try {
    await osSend({ op, seatId: seat.id, confirmShared: !!confirmShared });
    OS_ASK = null;
    toast(`${op === 'disable' ? '已停用' : '已恢復'}：<b>${esc(seat.email)}</b>　已寫進稽核紀錄`);
  } catch (err) {
    toast(esc(err.message || '席位沒有存起來。'));
  } finally {
    OS_BUSY = false;
    repaintSettings();
  }
}

function osAsk(seat, op, anchor) {
  if (!osEditable() || !seat.id || seat.locked) return deny();
  // 一般成員恢復不必確認；停用、以及任何動到共用帳號的操作要先確認（共用帳號兩次）。
  if (op === 'restore' && !seat.canSwitchActor) return osStatus(seat, op, false);
  OS_ASK = { id: seat.id, op, step: 1 };
  // 第 25 輪 G-17：確認改成貼著按鈕的小浮層（共用元件 ifConfirm），不再接在表格下面。
  if (anchor && typeof ifConfirm === 'function') {
    const row = anchor.closest && anchor.closest('tr');
    if (row) row.classList.add('os-asking');
    return ifConfirm(anchor, osConfirmOpts(seat, OS_ASK));
  }
  repaintSettings();
}
/** 確認浮層的內容：共用帳號兩步（先說明、再確認），一般成員一步。文字與第 32 輪相同。 */
function osConfirmOpts(seat, a) {
  const verb = a.op === 'disable' ? '停用' : '恢復';
  const shared = seat.canSwitchActor;
  const done = () => { OS_ASK = null; repaintSettings(); };
  if (shared && a.step === 1) {
    return {
      cls: 'os-ask', danger: false, verb: '繼續', bodyHtml: true,
      title: `${verb}共用帳號？`,
      body: `<b>${esc(seat.email)}</b> 是共用帳號（可以切換公司／成員視角）。${a.op === 'disable' ? '停用後用這個帳號的人下一次操作就進不了工作台。' : '恢復後這個帳號又能看到公司全部資料。'}`,
      next: () => { OS_ASK = { ...a, step: 2 }; return osConfirmOpts(seat, OS_ASK); },
      onCancel: done
    };
  }
  if (shared) return { cls: 'os-ask', verb: `確認${verb}`, danger: a.op === 'disable', titleHtml: `再確認一次：${verb}共用帳號 <b>${esc(seat.email)}</b>？`, onConfirm: () => osStatus(seat, a.op, true), onCancel: done };
  return {
    cls: 'os-ask', verb: `確認${verb}`, danger: a.op === 'disable',
    title: `${verb}「${seat.email}」？`,
    body: a.op === 'disable' ? '停用後下一次操作就進不了工作台、也不能再登入；資料保留，可以隨時恢復。' : '恢復後可以再登入工作台。',
    onConfirm: () => osStatus(seat, a.op, false), onCancel: done
  };
}

function osAskRow(seat) {
  const a = OS_ASK;
  const verb = a.op === 'disable' ? '停用' : '恢復';
  const shared = seat.canSwitchActor;
  const text = shared && a.step === 1
    ? `<b>${esc(seat.email)}</b> 是共用帳號（可以切換公司／成員視角）。${a.op === 'disable' ? '停用後用這個帳號的人下一次操作就進不了工作台。' : '恢復後這個帳號又能看到公司全部資料。'}`
    : shared
      ? `再確認一次：${verb}共用帳號 <b>${esc(seat.email)}</b>？`
      : `停用後 <b>${esc(seat.email)}</b> 下一次操作就進不了工作台、也不能再登入；資料保留，可以隨時恢復。`;
  const go = shared && a.step === 1
    ? `<button class="btn sm pri" ${bind('click', () => { OS_ASK = { ...a, step: 2 }; repaintSettings(); })}>繼續</button>`
    : `<button class="btn sm pri" ${bind('click', () => osStatus(seat, a.op, shared))}>確認${verb}</button>`;
  // 確認放在表格下方而不是表格裡：窄螢幕表格會左右捲，放在列裡文字會被切掉。
  return `<div class="os-confirm os-ask" role="alertdialog" aria-label="確認${verb}席位">${svg('warn', 13)}<span>${text}</span>${go}<button class="btn sm" ${bind('click', () => { OS_ASK = null; repaintSettings(); })}>取消</button></div>`;
}

function osRow(seat, editable) {
  const p = osIdentity(seat);
  const off = seat.status === 'DISABLED';
  const owner = seat.role === 'owner';
  let act = '';
  if (seat.locked) act = `<span class="os-dim os-lock" title="負責人席位不能停用、降級或改 email">${svg('lock', 12)} 保底</span>`;
  else if (editable && seat.id) act = `${editable && osPeerEditable(seat) ? `<button class="btn sm" data-os-peer="${esc(seat.id)}" ${bind('click', () => osPeer(seat))}>可見範圍</button> ` : ''}<button class="btn sm" ${bind('click', (e, el) => osAsk(seat, off ? 'restore' : 'disable', el))}>${off ? '恢復' : '停用'}</button>`;
  const asking = OS_ASK && OS_ASK.id === seat.id;
  return `<tr class="${off ? 'os-off' : ''}${asking ? ' os-asking' : ''}" data-seat-row="${esc(seat.id || seat.actor)}">
   <td class="k">${esc(osLogin(seat))}${seat.displayName ? `<em class="os-sub">${esc(seat.displayName)}</em>` : ''}${osPeerSub(seat)}</td>
   <td><span class="av rq-av ${p.cls}">${p.s}</span> ${esc(p.n)}</td>
   <td><span class="chip ${owner ? 'c-p' : 'c-i'}">${owner ? '負責人' : '成員'}</span>${off ? ' <span class="chip c-n">已停用</span>' : ''}</td>
   <td>${seat.canSwitchActor ? '<span class="chip c-n">共用帳號</span>' : '<span class="os-dim">不可</span>'}</td>
   <td class="os-dim">${SETTINGS ? esc(osWhen(seat.lastSeenAt)) : '—'}</td>
   <td class="os-act">${act}</td></tr>`;
}

/* 新增成員用 #modalWrap（在設定抽屜之上）；表單視窗 #formModalWrap 的層級在抽屜之下，從抽屜開會被蓋住。 */
function osAdd() {
  if (!osEditable()) return deny();
  openModal('新增成員', '第一版只能新增成員；負責人維持一位。',
    `<div class="os-form">
      <label class="os-f"><span>Google 登入 email</span><input id="osEmail" type="email" autocomplete="off" spellcheck="false" maxlength="254"></label>
      <label class="os-f"><span>顯示名稱</span><input id="osName" type="text" autocomplete="off" maxlength="40"></label>
      <div class="os-dim">不寄邀請信：對方用這個 Google 帳號登入，系統依 email 對應。</div>
      <div class="os-err" id="osErr" role="alert"></div>
    </div>`,
    `<button class="btn" ${bind('click', () => closeModal())}>取消</button><button class="btn pri" id="osAddGo" ${bind('click', osAddSubmit)}>新增</button>`);
  setTimeout(() => { const el = $('#osEmail'); if (el) el.focus(); }, 0);
}

function osAddSubmit() {
  if (OS_BUSY) return;
  const email = String(($('#osEmail') || {}).value || '').trim();
  const name = String(($('#osName') || {}).value || '').trim();
  const err = $('#osErr');
  const fail = msg => { if (err) { err.textContent = msg; err.classList.add('on'); } };
  if (!email || !name) return fail(!email ? '「Google 登入 email」為必填' : '「顯示名稱」為必填');
  OS_BUSY = true;
  const btn = $('#osAddGo');
  if (btn) btn.disabled = true;
  osSend({ op: 'add', email, displayName: name })
    .then(() => {
      closeModal();
      toast(`已新增成員：<b>${esc(email.toLowerCase())}</b>　對方用自己的 Google 帳號登入即可`);
    })
    .catch(e => fail(e.message || '席位沒有存起來。'))
    .finally(() => { OS_BUSY = false; if (btn) btn.disabled = false; repaintSettings(); });
}

/* 成員與席位表（管理版）：成員與席位頁用。組織頁放下面的摘要。 */
function osSeatTable(manage) {
  const seats = osSeats();
  const editable = manage && osEditable();
  const head = manage
    ? '<tr><th>登入帳號</th><th>工作台身分</th><th>角色</th><th>可切換視角</th><th>最近登入</th><th></th></tr>'
    : '<tr><th>登入帳號</th><th>工作台身分</th><th>角色</th><th>可切換視角</th></tr>';
  const rows = seats.filter(x => manage || x.status !== 'DISABLED').map(x => manage ? osRow(x, editable) : osSummaryRow(x)).join('');
  const askSeat = manage && OS_ASK && seats.find(x => x.id === OS_ASK.id);
  return `<div class="tbl-wrap os-wrap"><table class="tbl os-tbl os-stack${manage ? ' os-manage' : ' os-sum'}"><thead>${head}</thead><tbody>${rows || `<tr><td colspan="${manage ? 6 : 4}">尚無席位</td></tr>`}</tbody></table></div>${askSeat && typeof ifConfirm !== 'function' ? osAskRow(askSeat) : ''}`;
}
function osSummaryRow(seat) {
  const p = osIdentity(seat), owner = seat.role === 'owner';
  return `<tr data-seat-sum="${esc(seat.id || seat.actor)}"><td class="k">${esc(osLogin(seat))}</td><td><span class="av rq-av ${p.cls}">${p.s}</span> ${esc(p.n)}</td><td><span class="chip ${owner ? 'c-p' : 'c-i'}">${owner ? '負責人' : '成員'}</span></td><td>${seat.canSwitchActor ? '<span class="chip c-n">共用帳號</span>' : '<span class="os-dim">不可</span>'}</td></tr>`;
}
function osSeatCount() { return osSeats().filter(x => x.status !== 'DISABLED').length; }

/* 成員與席位頁的表（管理版）。 */
function orgSeatsHtml() {
  if (SETTINGS && !SETTINGS.seats) return '<div class="os-dim">成員與席位只有負責人席位看得到。</div>';
  return osSeatTable(true);
}

/* ── 設定（G-09、G-11）：左樹＋內容＋右側面板 ─────────────────────────────────
   我的設定：基礎、個人、身分與可見性（每個人都有）。
   組織設定 · 負責人：組織、成員與席位、可見性規則、稽核紀錄（只對負責人出現，不是變灰）。
   右側：組織頁是「誰改過」（伺服器的 operating_org_events，只給負責人席位）；成員的身分頁是「怎麼看更多」。 */
const OS_PAGES = {
  basic: { t: '基礎', s: '這台工作台怎麼呈現。只影響你自己。' },
  personal: { t: '個人', s: '你的工作習慣。只影響你自己。' },
  identity: { t: '身分與可見性', s: '' },
  org: { t: '組織', s: '組織設定 · 全公司一份 · 只有負責人寫得動' },
  seats: { t: '成員與席位', s: '組織設定 · 登入帳號決定工作台身分' },
  visibility: { t: '可見性規則', s: '組織設定 · 成員看得到什麼、依據哪一條' },
  audit: { t: '稽核紀錄', s: '組織設定 · 誰在何時改了哪個組織設定（不能刪）' },
  diag: { t: '系統診斷', s: '組織設定 · 工作台現在讀的是什麼（唯讀）' },
};
let OS_DIAG = null, OS_DIAG_ERR = '', OS_DIAG_BUSY = false;
let OS_VIS_FILTER = 'all', OS_VIS_OPEN = '', OS_VIS_SEL = '';
function osManager() { return !!(SETTINGS && SETTINGS.seatsEditable); }
function osSections() {
  const mine = ['basic', 'personal', 'identity'];
  if (!canSeeOrgSettings()) return mine;
  return mine.concat(['org'], osManager() ? ['seats'] : [], ['visibility'], osManager() ? ['audit'] : [], ['diag']);
}
openSettings = function (sec) {
  closeAccountMenu();
  openDrawer('settings', osSections().includes(sec) ? sec : 'basic', true);
};
/* 帳號選單的「身分與可見性」改開設定裡的同一頁（不再是彈窗）。 */
openAccountCard = function () { openSettings('identity'); };

function osVisRows() { return (SETTINGS && SETTINGS.visibility) || []; }
function osBasisText(basis) { const r = osVisRows().find(x => x.basis === basis); return r ? r.basisText : ''; }
function osOwnerName() { return person('yz'); }
function osMemberName() { return person(Object.keys(DB.people).find(k => k !== 'yz') || 'lily'); }

function osTree(sec) {
  const item = (k, n) => `<button class="os-ti${k === sec ? ' on' : ''}" data-os-sec="${k}" ${bind('click', () => openSettings(k))}><span>${OS_PAGES[k].t}</span>${n != null ? `<em>${n}</em>` : ''}</button>`;
  const secs = osSections();
  const org = secs.filter(k => ['org', 'seats', 'visibility', 'audit', 'diag'].includes(k));
  return `<nav class="os-tree" aria-label="設定">
    <div class="os-tg">我的設定</div>${['basic', 'personal', 'identity'].map(k => item(k)).join('')}
    ${org.length ? `<div class="os-tg">組織設定 · 負責人</div>${org.map(k => item(k, k === 'seats' ? osSeatCount() : k === 'visibility' ? osVisRows().length : null)).join('')}` : ''}
  </nav>`;
}

/* 組織頁的設定列：§20.4 標「已套用到全公司」＋條文 hover；要重新整理的設定直接標出來。 */
function osOrgRow(field) {
  let html = settingRow(field);
  if (field.clause) {
    const text = osBasisText(field.clause);
    html = html.replace(`<span class="chip c-i">${esc(field.clause)}</span>`, `<span class="chip c-i os-clause" tabindex="0" title="${esc(text)}" aria-label="${esc(text)}">${esc(field.clause)}</span>`);
  }
  const extra = field.key === 'org.memberSeesOwnerCapacity' ? `<span class="os-applied" data-os-applied>${svg('check', 12)} 已套用到全公司</span>`
    : field.key === 'org.operatingModule' ? '<span class="os-note" data-os-reload>切換後重新整理才生效</span>'
    : field.key === 'org.dataMode' ? '<span class="os-note" data-os-reload>改了要重新整理才生效</span>' : '';
  return extra ? html.replace(`<b>${esc(field.label)}</b>`, `<b>${esc(field.label)}</b>${extra}`) : html;
}

function osWho(email) {
  if (!email) return '系統';
  const seat = (SETTINGS && SETTINGS.seats || []).find(x => x.email === email);
  return seat ? osIdentity(seat).n : email;
}
function osFmt(field, v) {
  if (v == null) return '—';
  if (!field) return String(v);
  if (field.kind === 'boolean') return v === true ? '開' : '關';
  if (field.kind === 'enum') { const o = (field.options || []).find(x => x.value === v); return o ? o.label : String(v); }
  return String(v) || '（空白）';
}
function osChangeText(c) {
  if (c.targetType === 'setting') {
    const field = settingField(c.ref);
    return `${c.label || c.ref}：${osFmt(field, c.before && c.before.value)} → ${osFmt(field, c.after && c.after.value)}`;
  }
  if (c.action === 'org.seat.bootstrapped') return `成員與席位：從環境變數匯入 ${c.after && c.after.count != null ? c.after.count + ' 列' : ''}`;
  if (c.action === 'org.seat.added') return `成員與席位：新增 ${c.label || ''}`;
  if (c.action === 'org.seat.disabled') return `成員與席位：${c.label || ''} 使用中 → 停用`;
  if (c.action === 'org.seat.restored') return `成員與席位：${c.label || ''} 停用 → 使用中`;
  if (c.action === 'org.seat.access_changed') {
    const list = v => (v && Array.isArray(v.peerAccess) && v.peerAccess.length ? v.peerAccess.join('、') : '只看自己的');
    return `可見範圍：${c.label || ''} ${list(c.before)} → ${list(c.after)}`;
  }
  return c.action;
}
function osChanges(limit) {
  const list = (SETTINGS && SETTINGS.orgChanges || []).slice(0, limit);
  if (!list.length) return '<div class="os-dim">還沒有人改過組織設定。</div>';
  return `<ol class="os-chg">${list.map(c => {
    const who = osWho(c.by), seat = (SETTINGS.seats || []).find(x => x.email === c.by), p = seat ? osIdentity(seat) : null;
    return `<li data-os-change="${esc(c.action)}">${p ? `<span class="av rq-av ${p.cls}">${p.s}</span>` : `<span class="av rq-av rq-av-x">${svg('clock', 10)}</span>`}<div><span class="os-dim">${esc(osWhen(c.at))} · ${esc(who)}</span><b>${esc(osChangeText(c))}</b></div></li>`;
  }).join('')}</ol>`;
}

function osVisTable(owner) {
  const rows = osVisRows();
  const seen = rows.filter(r => r.you).length;
  const list = rows.filter(r => OS_VIS_FILTER === 'all' || (OS_VIS_FILTER === 'yes' ? r.you : !r.you));
  const chip = (k, label, n) => `<button class="os-fc${OS_VIS_FILTER === k ? ' on' : ''}" data-os-filter="${k}" ${bind('click', () => { OS_VIS_FILTER = k; OS_VIS_OPEN = ''; repaintSettings(); })}>${label} ${n}</button>`;
  const yesNo = v => `<span class="chip ${v ? 'c-o' : 'c-n'}">${v ? '看得到' : '看不到'}</span>`;
  const memberCol = owner ? `<th>${esc(osMemberName())} 看不看得到</th>` : '';
  const body = list.map(r => {
    const open = OS_VIS_OPEN === r.key, sel = !owner && OS_VIS_SEL === r.key;
    return `<tr class="${sel ? 'os-sel' : ''}" data-os-vis="${esc(r.key)}" ${owner ? '' : bind('click', () => { OS_VIS_SEL = r.key; repaintSettings(); })}>
      <td class="k">${esc(r.data)}</td><td>${owner ? yesNo(true) : yesNo(r.you)}</td>${owner ? `<td>${yesNo(r.member && r.member.sees)}</td>` : ''}
      <td>${esc(owner ? (r.member ? r.member.why : '') : r.why)}</td>
      <td><button class="os-basis" title="${esc(r.basisText)}" aria-expanded="${open}" ${bind('click', e => { e.stopPropagation(); OS_VIS_OPEN = open ? '' : r.key; repaintSettings(); })}>${esc(r.basis)}</button></td></tr>
      ${open ? `<tr class="os-basis-row"><td colspan="${owner ? 5 : 4}">${esc(r.basisText)}</td></tr>` : ''}`;
  }).join('');
  return `<div class="os-filters">${chip('all', '全部', rows.length)}${owner ? '' : chip('yes', '看得到', seen) + chip('no', '看不到', rows.length - seen)}</div>
   <div class="tbl-wrap os-wrap"><table class="tbl os-vis"><thead><tr><th>資料</th><th>你</th>${memberCol}<th>為什麼</th><th>依據</th></tr></thead><tbody>${body || '<tr><td colspan="5">沒有符合的規則</td></tr>'}</tbody></table></div>`;
}
function osRulesTable() {
  const rows = osVisRows();
  const yesNo = v => `<span class="chip ${v ? 'c-o' : 'c-n'}">${v ? '看得到' : '看不到'}</span>`;
  return `<div class="tbl-wrap os-wrap"><table class="tbl os-vis os-rules"><thead><tr><th>資料</th><th>${esc(osMemberName())} 看不看得到</th><th>為什麼</th><th>依據</th></tr></thead><tbody>${rows.map(r => `<tr data-os-rule="${esc(r.key)}"><td class="k">${esc(r.data)}</td><td>${yesNo(r.member && r.member.sees)}</td><td>${esc(r.member ? r.member.why : '')}</td><td><span class="chip c-i os-clause" tabindex="0" title="${esc(r.basisText)}">${esc(r.basis)}</span></td></tr>`).join('')}</tbody></table></div>`;
}

/* 成員申請開放：走「請人回覆」，附上這一列（對象是負責人）。 */
function osAskOpen() {
  const row = osVisRows().find(r => r.key === OS_VIS_SEL) || osVisRows().find(r => !r.you);
  if (!row) return toast('目前沒有看不到的項目');
  const text = `請開放：${row.data}（${row.basis}，目前${row.you ? '看得到' : '看不到'}：${row.why}）`;
  const r = { id: nid('REQ'), from: DB.me, to: 'yz', day: TODAY, blockId: '', text, kind: 'ask', options: [], via: 'ask', sentAt: Date.now(), replies: [], nudges: [], pinged: {} };
  commit('create', '請求', text, () => {
    DB.requests.push(r);
    return [`已請 <b>${esc(osOwnerName())}</b> 回覆，24 小時內要回`, '附上這一列：' + esc(row.data), '訊號 › 詢問與回覆同步出現'];
  });
  toast(`已請 <b>${esc(osOwnerName())}</b> 回覆：${esc(row.data)}　訊號 › 詢問與回覆看得到進度`);
}

function osAside(sec) {
  if (sec === 'identity') {
    if (isOwner()) return `<aside class="os-aside"><div class="os-ah">可見性規則</div><p class="os-dim">成員看得到什麼由組織設定決定。</p><button class="os-link" data-os-goto="visibility" ${bind('click', () => openSettings('visibility'))}>${svg('arrowRight', 13)} 組織 › 可見性規則</button></aside>`;
    const row = osVisRows().find(r => r.key === OS_VIS_SEL) || osVisRows().find(r => !r.you);
    return `<aside class="os-aside"><div class="os-ah">怎麼看更多</div><p><b>想看更多？這不是你能自己打開的開關。</b></p><p class="os-dim">請負責人在 設定 › 組織 › 可見性規則 調整；調整會留下紀錄。</p>
      <button class="os-ask-btn" data-os-ask ${bind('click', osAskOpen)}>${svg('message', 13)} 請${esc(osOwnerName())}開放${row ? '：' + esc(row.data) : '…'}</button><p class="os-dim">會用「請人回覆」送出，附上這一列。</p></aside>`;
  }
  if (['org', 'seats', 'visibility'].includes(sec) && osManager()) return `<aside class="os-aside"><div class="os-ah">誰改過</div>${osChanges(8)}<p class="os-dim">每一次變更都寫進稽核紀錄（不能刪）</p></aside>`;
  return '';
}

function osBody(sec) {
  const fields = sec => settingsCatalog().filter(f => f.section === sec && !f.hidden);
  if (sec === 'basic' || sec === 'personal') return `<div class="setlist">${fields(sec).map(settingRow).join('')}</div>`;
  if (sec === 'identity') {
    if (!VIEWER) return '<div class="os-dim">介面示例沒有登入帳號。</div>';
    return osVisTable(isOwner());
  }
  if (sec === 'org') {
    const seatSum = osManager() ? `<div class="os-sec-h"><span>成員與席位 · ${osSeatCount()}</span><span class="sp"></span><button class="os-link" ${bind('click', osAdd)}>${svg('plus', 13)} 新增成員</button></div>${osSeatTable(false)}` : '';
    return `<div class="setlist">${fields('org').map(osOrgRow).join('')}</div>${seatSum}`;
  }
  if (sec === 'seats') return `<div class="os-sec-h"><span>${osSeatCount()} 個席位使用中</span><span class="sp"></span>${osEditable() ? `<button class="os-link" ${bind('click', osAdd)}>${svg('plus', 13)} 新增成員</button>` : ''}</div>${orgSeatsHtml()}`;
  if (sec === 'visibility') return osRulesTable();
  if (sec === 'diag') return osDiagBody();
  if (sec === 'audit') return `${osChanges(50)}<div class="os-sec-h"><span class="sp"></span><button class="os-link" ${bind('click', () => { closeDrawer(); openAudit(); })}>${svg('clock', 13)} 開啟稽核軌跡</button></div>`;
  return '';
}

/* 系統診斷：原本 設定 › 組織 底部的「公司資料來源」。資料走伺服器（只給負責人），打開這頁才讀。 */
function osLoadDiag() {
  if (OS_DIAG_BUSY || !SETTINGS) return;
  OS_DIAG_BUSY = true;
  fetch('/api/company/settings/diagnostics')
    .then(res => res.json().then(payload => ({ res, payload })).catch(() => ({ res, payload: {} })))
    .then(({ res, payload }) => { if (!res.ok) throw new Error(payload.error || '系統診斷讀取失敗。'); OS_DIAG = payload.report; OS_DIAG_ERR = ''; })
    .catch(err => { OS_DIAG_ERR = err.message || '系統診斷讀取失敗。'; })
    .finally(() => { OS_DIAG_BUSY = false; repaintSettings(); });
}
function osDiagBody() {
  if (!SETTINGS) return '<div class="os-dim">介面示例沒有登入帳號，沒有伺服器可以問。</div>';
  if (OS_DIAG_ERR) return `<div class="os-dim">${esc(OS_DIAG_ERR)}</div>`;
  if (!OS_DIAG) { osLoadDiag(); return '<div class="os-dim">讀取中…</div>'; }
  const d = OS_DIAG;
  return `<div class="setlist" data-os-diag>${[
    ['資料模式', `${d.mode} · 來源 ${d.dataSource}`],
    ['fixture 版本', d.fixtureVersion],
    ['契約與文件', `${d.docs} 份`],
    ['專案／工作／帳本', `${d.projects} ／ ${d.issues} ／ ${d.txns} 筆`],
    ['真假資料', d.synthetic ? '合成：這些營運資料目前仍是合成 fixtures，只活在這次瀏覽中；設定本身才是已經落 Postgres 的部分。' : '真實：營運資料讀自資料庫，工作台的變更都會寫回伺服器。'],
  ].map(([k, v]) => `<div class="setrow"><div class="setrow-k"><b>${esc(k)}</b></div><div class="setrow-v os-diag-v">${esc(v)}</div></div>`).join('')}</div>`;
}

DRAWERS.settings = section => {
  const sec = osSections().includes(section) ? section : 'basic';
  const page = OS_PAGES[sec];
  const warn = !SETTINGS ? `<div class="permbar">${svg('lock', 13)}<div>介面示例沒有登入帳號，這裡的設定只是唯讀展示。</div></div>`
    : SETTINGS.degraded ? `<div class="permbar">${svg('lock', 13)}<div>現在顯示的是預設值：設定資料表還沒建立或資料庫讀不到。</div></div>` : '';
  const aside = osAside(sec);
  let title = page.t, sub = page.s;
  if (sec === 'identity' && VIEWER) {
    title = `你是 ${esc(person(DB.me))} · ${isOwner() ? '負責人' : '成員'}`;
    sub = canSwitchActor() ? '共用帳號 · 可以切換視角' : '登入帳號已綁定 · 不能切換視角';
  }
  return {
    crumb: '設定', title, sub,
    body: `<div class="os-cq"><div class="os-set${aside ? ' has-aside' : ''}" data-os-page="${sec}">${osTree(sec)}<section class="os-main">${warn}${osBody(sec)}</section>${aside}</div></div>`,
    foot: '',
  };
};

/* 設定抽屜要寬：左樹、內容、右側面板三欄。別的抽屜維持原寬度。 */
const osBasePaintDrawer = paintDrawer;
paintDrawer = function () {
  osBasePaintDrawer();
  const d = $('#drawer');
  const top = S.stack[S.stack.length - 1];
  if (d) d.classList.toggle('os-set-on', !!top && top.type === 'settings');
};
